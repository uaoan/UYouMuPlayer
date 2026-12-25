package com.umovie.core

import okhttp3.Call
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

/** Optional local runtime. All downloads, processes and HTTP requests live off the UI thread. */
class LogVarRuntime(private val store: Store, private val platform: String) {
    companion object {
        const val DEPENDENCIES_URL = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/node-logvar.json"
        private const val LIMIT = 512L * 1024 * 1024
        private const val UNPACK_LIMIT = 2L * 1024 * 1024 * 1024
        private const val CONFIG = "logvar-config.json"
    }
    private val root = store.file("logvar-runtime")
    private val installed = File(root, "installed")
    private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "logvar-install").apply { isDaemon = true } }
    private val lock = Any()
    private val serviceLock = Any()
    @Volatile private var job: Call? = null
    @Volatile private var canceled = false
    @Volatile private var phase = "idle"
    @Volatile private var received = 0L
    @Volatile private var total = -1L
    @Volatile private var speed = 0L
    @Volatile private var lastDataAt = 0L
    @Volatile private var installActive = false
    @Volatile private var error = ""
    @Volatile private var starting = false
    @Volatile private var serviceError = ""
    @Volatile private var process: Process? = null
    @Volatile var androidNode: File? = null
    @Volatile var androidAbi: String = ""
    @Volatile var androidSdk: Int = 35
    @Volatile private var actualNodeVersion = ""
    private fun bundledNode() = platform == "android"
    private fun launcher(): File? = if (bundledNode()) androidNode?.takeIf { it.isFile } else downloadedNode()?.takeIf { it.isFile }
    @Volatile private var lastStartFailureAt = 0L
    @Volatile private var component = ""
    @Volatile private var componentIndex = 0
    private data class Artifact(val name: String, val version: String, val url: String, val sha: String)
    private fun abi(): String = if (platform == "android") androidAbi else if (System.getProperty("os.arch").lowercase() in listOf("amd64", "x86_64")) "x86-64" else ""
    private fun metadata(): List<Artifact> {
        val architecture = abi(); require(architecture.isNotEmpty()) { "不支持的设备架构" }
        val call = Http.client.newCall(Request.Builder().url(DEPENDENCIES_URL).header("Accept", "application/json").build())
        synchronized(lock) { checkCanceled(); job = call }
        val json = call.execute().use { response ->
            require(response.isSuccessful) { "依赖清单请求失败 HTTP ${response.code}" }
            val body = response.body ?: error("依赖清单为空")
            val data = body.byteStream().use { input ->
                val out = java.io.ByteArrayOutputStream(); val buf = ByteArray(8192)
                while (true) { checkCanceled(); val n = input.read(buf); if (n < 0) break; require(out.size()+n <= 1024*1024) { "依赖清单过大" }; out.write(buf,0,n) }; out.toByteArray()
            }
            JSONTokener(String(data, Charsets.UTF_8)).nextValue() as? JSONObject ?: error("依赖清单格式无效")
        }
        require(json.optInt("code") == 200) { "依赖清单返回失败" }
        val items = json.optJSONArray("data") ?: error("依赖清单没有 data")
        return listOf("node", "logvar").map { name ->
            val dep = (0 until items.length()).mapNotNull { items.optJSONObject(it) }.singleOrNull { it.optString("dependencyName").equals(name, true) } ?: error("清单缺少 $name")
            val artifacts = dep.optJSONArray("artifacts") ?: error("$name 缺少下载项")
            val a = (0 until artifacts.length()).mapNotNull { artifacts.optJSONObject(it) }.singleOrNull { it.optString("abiVersion") == architecture } ?: error("$name 不支持 $architecture")
            val url = a.optString("downloadUrl"); val uri = URI(url); val sha = a.optString("sha256").lowercase(); val version = dep.optString("version")
            require(uri.scheme == "https" && uri.host != null && uri.userInfo == null && sha.matches(Regex("[0-9a-f]{64}")) && version.isNotBlank()) { "$name 清单下载信息不合法" }
            Artifact(name, version, url, sha)
        }
    }
    private var stopRevision = 0L

    private fun config() = store.obj(CONFIG)
    fun settings(): JSONObject = synchronized(lock) {
        val c = config()
        JSONObject().put("enabled", c.optBoolean("enabled", true))
            .put("remote", c.optString("remote"))
            .put("token", c.optString("token"))
            .put("dual", c.optBoolean("dual", true))
            .put("sha256", c.optString("sha256"))
    }
    fun configure(p: JSONObject): JSONObject {
        val old = settings()
        val c = synchronized(lock) {
            val next = settings()
            for (key in listOf("enabled", "remote", "token", "dual", "sha256")) if (p.has(key)) next.put(key, p.get(key))
            val remote = next.optString("remote").trim().trimEnd('/')
            if (remote.isNotEmpty()) {
                val uri = URI(remote)
                require(uri.scheme in listOf("http", "https") && uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null) { "服务地址必须为 HTTP(S) 地址，不含账号、查询参数或片段" }
            }
            val token = next.optString("token").trim()
            require(token.length <= 256 && !token.contains('/') && token != "." && token != "..") { "TOKEN 无效" }
            val sha = next.optString("sha256").trim().lowercase()
            require(sha.isEmpty() || sha.matches(Regex("[0-9a-f]{64}"))) { "SHA-256 必须为 64 位十六进制字符" }
            next.put("remote", remote).put("token", token).put("sha256", sha)
            store.saveObj(CONFIG, next)
            next
        }
        if (!c.optBoolean("enabled") || old.optString("remote") != c.optString("remote")) stop()
        return c
    }
    private fun manifest(dir: File = installed): JSONObject? = runCatching { JSONTokener(File(dir,"manifest.json").readText()).nextValue() as JSONObject }.getOrNull()
    private fun entry(dir: File, key: String): File? = runCatching {
        val m = manifest(dir) ?: return null
        if (m.optString("abi") != abi()) return null
        val rel = m.optString(key); if (rel.isBlank()) return null
        File(dir, rel).takeIf { it.isFile && it.canonicalPath.startsWith(dir.canonicalPath + File.separator) }
    }.getOrNull()
    private fun script() = entry(installed, "script")
    private fun downloadedNode(): File? {
        val recorded = entry(installed, "node")
        if (platform != "android") return recorded
        if (recorded == null) return null
        // Earlier installations could record a PIE or another ELF instead of the shared runtime.
        // Reuse an already downloaded libnode.so, without requiring a reinstall if it exists.
        return recorded.takeIf { it.name == "libnode.so" && androidSharedLibrary(it) }
            ?: runCatching { locateNode(File(installed, "node")) }.getOrNull()
    }
    private fun nodeAvailable() = launcher() != null
    private fun ready() = script() != null && downloadedNode() != null
    private fun launchReady() = ready() && launcher() != null
    private fun portOpen(): Boolean = runCatching { Socket().use { it.connect(InetSocketAddress("127.0.0.1", 9321), 200) }; true }.getOrDefault(false)
    fun status(): JSONObject = JSONObject().put("installed", ready()).put("phase", phase).put("component", component).put("componentIndex", componentIndex).put("abi", abi()).put("nodeVersion", manifest()?.optString("nodeVersion") ?: "").put("bundledNodeVersion", if (bundledNode()) actualNodeVersion else "").put("usesBundledNode", bundledNode()).put("logvarVersion", manifest()?.optString("logvarVersion") ?: "")
        .put("received", received).put("total", total).put("speed", if (System.nanoTime()-lastDataAt > 1_500_000_000L) 0L else speed)
        .put("percent", if (total > 0) (received * 100.0 / total).coerceIn(0.0, 100.0) else JSONObject.NULL)
        .put("error", error).put("serviceError", serviceError).put("starting", starting)
        .put("running", portOpen()).put("nodeAvailable", nodeAvailable()).put("launchReady", launchReady()).put("platform", platform)
    fun download(): JSONObject = synchronized(lock) {
        if (installActive || phase in listOf("resolving", "downloading", "extracting", "canceling")) return@synchronized status()
        require(platform in listOf("android", "windows")) { "不支持的运行平台" }
        canceled = false; serviceError = ""; lastStartFailureAt = 0L; received = 0; total = -1; speed = 0; lastDataAt = System.nanoTime(); error = ""; phase = "resolving"; component = ""; componentIndex = 0; installActive = true
        worker.execute { install() }
        status()
    }
    fun cancel(): JSONObject = synchronized(lock) {
        if (phase in listOf("resolving", "downloading", "extracting")) { canceled = true; phase = "canceling"; job?.cancel() }
        status()
    }
    private fun checkCanceled() { if (canceled || Thread.currentThread().isInterrupted) error("已取消下载") }
    private fun unpack(artifact: Artifact, part: File, destination: File) {
        synchronized(lock) { checkCanceled(); component = artifact.name; phase = "downloading"; received = 0; total = -1; speed = 0 }
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            val client = Http.client.newBuilder().followSslRedirects(false).callTimeout(0, TimeUnit.SECONDS).build()
            val call = client.newCall(Request.Builder().url(artifact.url).header("Accept-Encoding", "identity").build())
            synchronized(lock) { checkCanceled(); job = call }
            call.execute().use { response ->
                require(response.isSuccessful) { "${artifact.name} 下载失败 HTTP ${response.code}" }
                val body = response.body ?: error("服务器返回空文件")
                total = body.contentLength(); require(total <= LIMIT) { "运行时压缩包超过 512 MB" }
                var tick = System.nanoTime(); var last = 0L
                body.byteStream().use { input -> part.outputStream().buffered().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        checkCanceled(); val n = input.read(buf); if (n < 0) break
                        lastDataAt = System.nanoTime(); received += n; require(received <= LIMIT) { "运行时压缩包超过 512 MB" }
                        digest.update(buf, 0, n); out.write(buf, 0, n)
                        val now = System.nanoTime(); if (now - tick >= 250_000_000L) { speed = ((received - last) * 1_000_000_000.0 / (now - tick)).toLong(); last = received; tick = now }
                    }
                } }
                require(total < 0 || total == received) { "文件下载不完整" }; total = received
            }
            val actualSha = digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
            require(actualSha == artifact.sha) { "${artifact.name} SHA-256 校验失败" }
            synchronized(lock) { checkCanceled(); phase = "extracting"; speed = 0 }
            destination.mkdirs(); var size = 0L; var count = 0
            ZipInputStream(part.inputStream().buffered()).use { zip ->
                while (true) {
                    checkCanceled(); val e = zip.nextEntry ?: break
                    require(++count <= 100000) { "ZIP 文件数过多" }
                    val name = e.name.replace('\\', '/').trimEnd('/')
                    if (name == "." || name.isEmpty()) { zip.closeEntry(); continue }
                    require(!name.startsWith('/') && ':' !in name && name.split('/').none { it == ".." }) { "ZIP 包含不安全路径" }
                    val target = File(destination, name)
                    require(target.canonicalPath.startsWith(destination.canonicalPath + File.separator)) { "ZIP 路径越界" }
                    if (e.isDirectory) target.mkdirs() else {
                        target.parentFile?.mkdirs()
                        target.outputStream().buffered().use { out ->
                            val buf = ByteArray(64 * 1024)
                            while (true) { checkCanceled(); val n = zip.read(buf); if (n < 0) break; size += n; require(size <= UNPACK_LIMIT) { "解压数据超过 2 GB" }; out.write(buf, 0, n) }
                        }
                    }; zip.closeEntry()
                }
            }
        } finally { part.delete() }
    }
    private fun files(dir: File) = dir.walkTopDown().filter { it.isFile && "node_modules" !in it.relativeTo(dir).invariantSeparatorsPath.split('/') }
    private fun locateScript(dir: File): File {
        val candidates = files(dir).filter { it.name in listOf("server.js", "start.js", "server.mjs", "start.mjs") }.toList()
        return candidates.sortedWith(compareBy<File> { when {
            it.parentFile.name == "danmu_api" && it.name == "server.js" -> 0
            it.name.startsWith("server.") -> 1
            else -> 2
        } }.thenBy { it.relativeTo(dir).invariantSeparatorsPath.count { ch -> ch == '/' } }).firstOrNull()
            ?: error("LogVar 压缩包未找到服务入口 danmu_api/server.js、server.js 或 start.js；目录：" + dir.list()?.take(8)?.joinToString())
    }
    /** The APK PIE calls dlopen; it needs a same-ABI ET_DYN shared library, not another executable. */
    private fun androidSharedLibrary(file: File): Boolean = runCatching {
        java.io.RandomAccessFile(file, "r").use { input ->
            val h = ByteArray(64); input.readFully(h)
            val is64 = abi() == "arm64-v8a"
            val b = java.nio.ByteBuffer.wrap(h).order(java.nio.ByteOrder.LITTLE_ENDIAN)
            if (b.getInt(0) != 0x464c457f || h[4].toInt() != (if (is64) 2 else 1) || h[5].toInt() != 1 ||
                b.getShort(16).toInt() != 3 || b.getShort(18).toInt() != (if (is64) 183 else 40)) return@use false
            val offset = if (is64) b.getLong(32) else b.getInt(28).toLong() and 0xffffffffL
            val size = b.getShort(if (is64) 54 else 42).toInt() and 0xffff
            val count = b.getShort(if (is64) 56 else 44).toInt() and 0xffff
            if (offset < 0 || size < (if (is64) 56 else 32) || count == 0 || offset > input.length() - size.toLong() * count) return@use false
            // PT_INTERP identifies an executable, which cannot be dlopened as libnode.so.
            for (i in 0 until count) { input.seek(offset + i.toLong() * size); if (Integer.reverseBytes(input.readInt()) == 3) return@use false }
            true
        }
    }.getOrDefault(false)
    private fun locateNode(dir: File): File {
        if (platform == "android") return files(dir).filter { it.name == "libnode.so" && androidSharedLibrary(it) }
            .minByOrNull { it.relativeTo(dir).invariantSeparatorsPath.count { ch -> ch == '/' } }
            ?: error("Node 压缩包未找到适合 ${abi()} 的 libnode.so 共享运行库，请检查依赖清单和压缩包")
        return files(dir).filter { it.name == "node.exe" }.filter { f ->
            runCatching { f.inputStream().use { it.read() == 77 && it.read() == 90 } }.getOrDefault(false)
        }.minByOrNull { it.relativeTo(dir).invariantSeparatorsPath.count { ch -> ch == '/' } }
            ?: error("Node 压缩包中未找到适合 $platform / ${abi()} 的可执行文件")
    }
    private fun install() {
        val part = File(root, "runtime.zip.part"); val stage = File(root, "staging-v2"); val backup = File(root, "installed-backup")
        try {
            root.mkdirs(); stage.deleteRecursively(); part.delete()
            val artifacts = metadata()
            for ((i, artifact) in artifacts.withIndex()) { componentIndex = i+1; unpack(artifact, part, File(stage, artifact.name)) }
            val start = locateScript(File(stage,"logvar")); val node = locateNode(File(stage,"node"))
            File(stage,"manifest.json").writeText(JSONObject().put("abi",abi()).put("script",start.relativeTo(stage).invariantSeparatorsPath).put("node",node.relativeTo(stage).invariantSeparatorsPath).put("nodeVersion",artifacts[0].version).put("logvarVersion",artifacts[1].version).toString())
            val previous = process
            stop()
            if (previous != null && previous.isAlive) { if (!previous.waitFor(3, TimeUnit.SECONDS)) previous.destroyForcibly().waitFor(3, TimeUnit.SECONDS) }
            synchronized(serviceLock) { synchronized(lock) {
                checkCanceled(); backup.deleteRecursively()
                require(!installed.exists() || installed.renameTo(backup)) { "无法备份旧运行时" }
                if (!stage.renameTo(installed)) { backup.renameTo(installed); error("无法完成运行时安装") }
                backup.deleteRecursively(); phase = "installed"; actualNodeVersion = ""; lastStartFailureAt = 0L; serviceError = ""
            } }
            if (settings().optBoolean("enabled") && settings().optString("remote").isEmpty()) runCatching { ensureStarted() }
        } catch (e: Exception) { synchronized(lock) { phase = if (canceled) "canceled" else "error"; error = if (canceled) "" else (e.message ?: "安装失败") } }
        finally { part.delete(); stage.deleteRecursively(); synchronized(lock) { job = null; speed = 0; installActive = false } }
    }
    fun ensureStarted(force: Boolean = false): Boolean {
        val c = settings()
        if (c.optString("remote").isNotEmpty()) return true
        return synchronized(serviceLock) {
            if (portOpen()) { serviceError = ""; lastStartFailureAt = 0L; return@synchronized true }
            if (!force && serviceError.isNotEmpty() && System.nanoTime()-lastStartFailureAt < 30_000_000_000L) error(serviceError)
            require(!installActive || phase == "installed") { "弹幕引擎正在自动准备，请稍候几秒" }
            starting = true; serviceError = ""
            val revision = synchronized(lock) { stopRevision }
            try {
                val start = script() ?: error("请先下载并安装 Node 和 LogVar 运行时")
                val node = launcher() ?: error(if (bundledNode()) "依赖文件已下载，但当前 APK 没有打包 Node 启动器（${abi()}）。请安装完整新版 APK；重复下载不会修复。" else "请重新安装 Node 和 LogVar 依赖")
                val downloaded = downloadedNode() ?: error("缺少 Node 运行库，请重新下载并安装依赖")
                // Only the supplied launcher is executable. libnode.so and its companion libraries
                // come from the verified runtime ZIP, not from a different bundled Node version.
                val runtimePaths = if (bundledNode()) {
                    val libraryDirs = files(File(installed, "node")).filter { it.name.endsWith(".so") || ".so." in it.name }
                        .filter { androidSharedLibrary(it) }.map { it.parentFile.absolutePath }.toList()
                    (listOf(downloaded.parentFile.absolutePath) + libraryDirs + node.parentFile.absolutePath).distinct().joinToString(File.pathSeparator)
                } else node.parentFile.absolutePath
                fun environment(pb: ProcessBuilder) {
                    pb.environment().apply {
                        put("HOST", "127.0.0.1"); put("PORT", "9321"); put("DANMU_API_PORT", "9321"); put("NO_BROWSER", "1"); put("HOME", root.absolutePath)
                        put("PATH", node.parentFile.absolutePath + File.pathSeparator + (get("PATH") ?: ""))
                        if (platform == "android") {
                            put("TMPDIR", File(root,"tmp").apply { mkdirs() }.absolutePath)
                            put("LOGVAR_NODE_LIB", downloaded.absolutePath)
                            put("LD_LIBRARY_PATH", runtimePaths)
                        }
                        if (c.optString("token").isNotEmpty()) put("TOKEN", c.optString("token"))
                    }
                }
                if (platform == "android" && actualNodeVersion.isBlank()) {
                    val probeLog = File(root, "node-version.log")
                    // The supplied C launcher treats node::Start returning 0 as a lookup failure.
                    // An explicit process.exit(0) exits within Node instead of returning to that fallback.
                    val probe = ProcessBuilder(node.absolutePath, "-e", "console.log(process.version); process.exit(0)").redirectErrorStream(true).redirectOutput(probeLog)
                    environment(probe)
                    val child = try { probe.start() } catch (e: Exception) { error("Node 启动失败（${abi()} / Android SDK $androidSdk）：${e.message}") }
                    try {
                        require(child.waitFor(8, TimeUnit.SECONDS)) { "APK Node 启动器运行检测超时" }
                        require(child.exitValue() == 0) { "Node 无法执行（退出码 ${child.exitValue()}）：" + probeLog.readText().takeLast(500).trim() }
                        actualNodeVersion = Regex("(?m)^v?(\\d+\\.\\d+\\.\\d+(?:[-+][^\\s]+)?)\\s*$").find(probeLog.readText())?.groupValues?.get(1) ?: error("无法识别启动器加载的 Node 实际版本")
                    } finally { if (child.isAlive) child.destroyForcibly() }
                }
                val pb = ProcessBuilder(node.absolutePath, start.absolutePath).directory(if (start.parentFile.name == "danmu_api") start.parentFile.parentFile else start.parentFile)
                environment(pb)
                pb.redirectErrorStream(true).redirectOutput(File(root, "service.log"))
                synchronized(lock) { require(revision == stopRevision && settings().optBoolean("enabled")) { "启动已取消" }; process = pb.start() }
                repeat(100) {
                    require(synchronized(lock) { revision == stopRevision }) { "启动已取消" }
                    if (portOpen()) { lastStartFailureAt = 0L; return@synchronized true }
                    if (process?.isAlive == false) error("LogVar 进程提前退出（退出码 ${process?.exitValue()}，Node ${actualNodeVersion.ifBlank { manifest()?.optString("nodeVersion").orEmpty() }}），请检查 service.log")
                    Thread.sleep(250)
                }
                error("LogVar 服务启动超时，请检查运行时兼容性及 service.log")
            } catch (e: Exception) { serviceError = e.message ?: "服务启动失败"; lastStartFailureAt = System.nanoTime(); process?.destroy(); process = null; throw e }
            finally { starting = false }
        }
    }
    fun stop(): Boolean = synchronized(lock) { stopRevision++; process?.destroy(); process = null; true }
    fun close() { cancel(); stop(); worker.shutdownNow() }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
    private val autoInstallLock = Any()
    private fun ensureReadyForQuery(): Boolean {
        if (portOpen()) return true
        if (settings().optString("remote").isNotEmpty()) { runCatching { ensureStarted(true) }; return true }
        synchronized(autoInstallLock) {
            if (portOpen()) return true
            if (!ready()) {
                runCatching { download() }
                val deadline = System.currentTimeMillis() + 115_000L
                var lastKick = System.currentTimeMillis()
                while (System.currentTimeMillis() < deadline) {
                    if (portOpen()) return true
                    if (ready() && !installActive) break
                    if (!installActive && phase == "idle" && !ready() && System.currentTimeMillis() - lastKick > 12_000L) {
                        lastKick = System.currentTimeMillis()
                        runCatching { download() }
                    }
                    Thread.sleep(800L)
                }
            }
            if (!ready()) error("弹幕服务首次自动准备超时，请稍后重试")
            if (!portOpen()) {
                runCatching { ensureStarted(true) }
                val d2 = System.currentTimeMillis() + 20_000L
                while (System.currentTimeMillis() < d2 && !portOpen()) Thread.sleep(500L)
            }
            return portOpen()
        }
    }

    private fun api(provider: String, path: String, timeout: Long = 75000): Any {
        require(provider in listOf("logvar", "dandan")) { "未知弹幕来源" }
        val c = settings()
        if (c.optString("remote").isBlank() && !portOpen()) {
            ensureReadyForQuery()
        }
        runCatching { ensureStarted() }
        val base = c.optString("remote").ifEmpty { "http://127.0.0.1:9321" }
        val token = c.optString("token").takeUnless { it == "87654321" }.orEmpty()
        val url = base + (if (token.isBlank()) "" else "/" + enc(token)) + path
        val r = try {
            Http.request("GET", url, mapOf("Accept" to "application/json"), null, timeout, false, 24L * 1024 * 1024)
        } catch (e: Throwable) {
            throw IllegalStateException("弹幕源连接超时，请稍后重试")
        }
        require(r.status in 200..299) { "弹幕接口暂时繁忙，请稍后重试" }
        val parsed = JSONTokener(String(r.body, Charsets.UTF_8)).nextValue()
        if (parsed is JSONObject) require(parsed.optBoolean("success", true)) { parsed.optString("errorMessage", "弹幕接口返回失败") }
        return parsed
    }
    fun search(p: JSONObject): JSONArray {
        val q = p.getString("keyword").trim(); require(q.isNotEmpty() && q.length <= 250) { "搜索词无效" }
        val provider = p.optString("provider", "logvar")
        val data = api(provider, "/api/v2/search/anime?keyword=" + enc(q)) as? JSONObject ?: error("搜索结果格式无效")
        val list = data.optJSONArray("animes") ?: JSONArray(); val out = JSONArray()
        for (i in 0 until minOf(list.length(), 300)) {
            val o = list.optJSONObject(i) ?: continue
            val id = o.optString("bangumiId").ifBlank { o.optString("animeId") }; if (id.isBlank() || id == "null") continue
            out.put(JSONObject().put("id", id).put("provider", provider).put("title", o.optString("animeTitle")).put("source", o.optString("source", o.optString("site"))).put("type", o.optString("typeDescription", o.optString("type"))).put("episodeCount", o.optInt("episodeCount")).put("imageUrl", imageUrl(o)))
        }; return out
    }
    private fun imageUrl(o: JSONObject): String = listOf("imageUrl", "coverUrl", "poster", "cover", "image").map { o.optString(it) }.firstOrNull { it.startsWith("https://", true) || it.startsWith("http://", true) || it.startsWith("//") }.orEmpty()
    private fun numeric(o: JSONObject?, vararg keys: String): Double? = keys.firstNotNullOfOrNull { k -> o?.opt(k)?.toString()?.toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0 } }
    fun episodes(p: JSONObject): JSONArray {
        val data = api(p.getString("provider"), "/api/v2/bangumi/" + enc(p.getString("id"))) as? JSONObject ?: error("剧集格式无效")
        val bangumi = data.optJSONObject("bangumi") ?: data
        val list = bangumi.optJSONArray("episodes") ?: JSONArray()
        for (i in 0 until list.length()) {
            val e = list.optJSONObject(i) ?: continue
            if (imageUrl(e).isBlank()) e.put("imageUrl", imageUrl(bangumi))
            metadataCount(e)?.let { e.put("commentCount", it) }
            metadataDuration(e)?.let { e.put("videoDuration", it) }
        }
        return list
    }
    // Accept explicit statistics from common nested response envelopes. A missing
    // duration is not inferred from the last comment (which may be far from the end).
    private fun metadataObjects(o: JSONObject?): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        fun visit(x: JSONObject?, depth: Int) {
            if (x == null || depth > 3) return
            out.add(x)
            for (key in listOf("data", "metadata", "meta", "statistics", "stats", "episode", "video")) visit(x.optJSONObject(key), depth + 1)
        }
        visit(o, 0); return out
    }
    private fun metadataCount(o: JSONObject?, commentResponse: Boolean = false): Double? {
        val objects = metadataObjects(o)
        return objects.firstNotNullOfOrNull { numeric(it, "commentCount", "danmakuCount", "danmuCount", "totalComments", "totalDanmaku") }
            ?: if (commentResponse) objects.firstNotNullOfOrNull { numeric(it, "totalCount", "count") } else null
    }
    private fun durationSeconds(o: JSONObject): Double? {
        for (key in listOf("videoDuration", "duration", "durationSeconds", "videoDurationSeconds")) {
            val raw = o.opt(key)?.toString()?.trim() ?: continue
            raw.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0 }?.let { return it }
            val parts = raw.split(':').map { it.toDoubleOrNull() }
            if (parts.size in 2..3 && parts.all { it != null && it.isFinite() && it >= 0 } && parts.drop(1).all { it!! < 60 }) {
                val sec = parts.fold(0.0) { acc, n -> acc * 60 + n!! }; if (sec > 0) return sec
            }
        }
        return numeric(o, "videoDurationMs", "durationMs", "durationMillis")?.takeIf { it > 0 }?.div(1000)
    }
    private fun metadataDuration(o: JSONObject?): Double? = metadataObjects(o).firstNotNullOfOrNull { durationSeconds(it) }
    private fun commentPayload(p: JSONObject, timeout: Long = 75000): Any {
        val provider = p.getString("provider")
        return api(provider, "/api/v2/comment/" + enc(p.getString("episodeId")) + if (provider == "dandan") "?withRelated=true&chConvert=0" else "?format=json&duration=true", timeout)
    }
    private fun actualCommentList(data: Any): JSONArray? = when (data) {
        is JSONArray -> data
        is JSONObject -> metadataObjects(data).firstNotNullOfOrNull { it.optJSONArray("comments") ?: it.optJSONArray("danmaku") ?: it.optJSONArray("danmus") ?: it.optJSONArray("data") }
        else -> null
    }
    private fun commentList(data: Any): JSONArray = actualCommentList(data) ?: JSONArray()
    fun episodeStats(p: JSONObject): JSONObject {
        val data = commentPayload(p, 15000)
        val obj = data as? JSONObject
        val count = metadataCount(obj, true) ?: actualCommentList(data)?.length()?.toDouble()
        val duration = metadataDuration(obj)
        return JSONObject().put("commentCount", count ?: JSONObject.NULL).put("videoDuration", duration ?: JSONObject.NULL)
    }
    fun comments(p: JSONObject): JSONArray {
        val list = commentList(commentPayload(p))
        val out = JSONArray()
        for (i in 0 until minOf(list.length(), 100000)) {
            val o = list.optJSONObject(i) ?: continue; val raw = o.opt("p"); val parts = (raw as? String)?.split(','); val obj = raw as? JSONObject
            val t = parts?.getOrNull(0)?.toDoubleOrNull() ?: obj?.optDouble("time", obj.optDouble("t", Double.NaN))?.takeIf { it.isFinite() } ?: o.optDouble("time", o.optDouble("t", Double.NaN))
            val text = o.optString("m", o.optString("text", o.optString("content"))).trim(); if (!t.isFinite() || t < 0 || text.isEmpty()) continue
            val mode = parts?.getOrNull(1)?.toIntOrNull() ?: obj?.optInt("mode", obj.optInt("m", 1)) ?: o.optInt("mode", 1)
            val color = parts?.getOrNull(2) ?: obj?.optString("color", obj.optString("c"))?.takeIf { it.isNotBlank() } ?: o.optString("color")
            val rgb = (color.toIntOrNull() ?: color.removePrefix("#").removePrefix("0x").toIntOrNull(16))?.takeIf { it in 0..0xffffff } ?: 0xffffff
            out.put(JSONObject().put("t", t).put("text", text).put("mode", mode).put("color", rgb))
        }; return out
    }
    fun match(p: JSONObject): Any = synchronized(lock) {
        val key = p.getString("key"); require(key.isNotBlank() && key.length <= 2048) { "影视标识无效" }
        val all = store.obj("logvar-matches.json")
        if (p.has("value")) {
            val value = p.optJSONObject("value")
            if (value == null) all.remove(key) else { require(value.toString().length <= 16000) { "匹配记录过大" }; all.put(key, value) }
            store.saveObj("logvar-matches.json", all)
        }; all.optJSONObject(key) ?: JSONObject.NULL
    }
}

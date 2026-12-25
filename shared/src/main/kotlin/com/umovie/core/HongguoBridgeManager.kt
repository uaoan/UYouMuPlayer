package com.umovie.core

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream

/**
 * Manages the exclusive UYouMu Hongguo bridge (Node runtime + openhongguo WASM + ffmpeg).
 * Windows: hidden background local process (wscript VBS windowStyle=0, never flashes a console).
 * Other platforms: connects to a user-configured bridge endpoint (e.g. a Windows host on LAN).
 */
class HongguoBridgeManager(
    private val store: Store,
    private val modules: ModuleStore,
    private val platformName: String,
    private val onEvent: (String, JSONObject) -> Unit
) {
    companion object {
        const val EXCLUSIVE = "UYouMu-YOU-MU-HG-V1"
        const val SERVER_VERSION = "youmu-hg-1.1.0"
        const val APP_TAG = "UYouMuPlayer"
        private const val NODE_ZIP_URL = "https://registry.npmmirror.com/-/binary/node/v22.14.0/node-v22.14.0-win-x64.zip"
        private const val FFMPEG_TGZ_URL = "https://registry.npmmirror.com/@ffmpeg-installer/win32-x64/-/win32-x64-4.1.0.tgz"

        @Volatile var global: HongguoBridgeManager? = null

        /** Used by HostApi.doFetch to attach the secret control header without ever exposing it to JS. */
        fun controlKeyForUrl(url: String): String? {
            val g = global ?: return null
            val base = g.currentBaseUrl()
            if (!url.startsWith(base)) return null
            return g.effectiveCtrlKey()
        }
        fun isBridgeHostUrl(url: String): Boolean {
            val g = global ?: return false
            return url.startsWith(g.currentBaseUrl())
        }
        fun localHealthJson(base: String, ctrlKey: String, timeoutMs: Int): JSONObject? {
            return runCatching {
                val conn = Compat.openConnection(base.trimEnd('/') + "/api/health", timeoutMs, timeoutMs, mapOf("X-Youmu-Key" to ctrlKey, "Connection" to "close"))
                try {
                    val code = conn.responseCode
                    if (code != 200) return null
                    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                    JSONObject(body)
                } finally { conn.disconnect() }
            }.getOrNull()
        }
        fun localHealthProbeStatic(base: String, ctrlKey: String, timeoutMs: Int): Boolean {
            val obj = localHealthJson(base, ctrlKey, timeoutMs) ?: return false
            return obj.optBoolean("ok", false) && obj.optString("exclusive") == EXCLUSIVE
        }
    }

    private val rootDir = File(store.dir, "hongguo-bridge")
    private val serverDir = File(rootDir, "server")
    private val runtimeDir = File(rootDir, "runtime")
    private val cacheDir = File(rootDir, "cache")
    private val logDir = File(rootDir, "logs")
    private val authFile = File(rootDir, "auth.json")
    private val stateFile = File(rootDir, "bridge-state.json")
    private val pidFile = File(rootDir, "bridge.pid")
    private val lock = Any()
    private val pool = Executors.newSingleThreadExecutor { r -> Thread(r, "hg-bridge-manager").apply { isDaemon = true } }

    @Volatile private var runningBase = ""
    @Volatile private var lastHealthyAt = 0L
    @Volatile private var lastHealthyBase = ""
    private val startFlightLock = Any()
    @Volatile private var startFlight: java.util.concurrent.CompletableFuture<String>? = null
    private val startExecutor = Executors.newCachedThreadPool { r -> Thread(r, "hg-bridge-starter").apply { isDaemon = true } }
    @Volatile private var cachedClientInfo: JSONObject? = null
    @Volatile private var cachedClientInfoAt = 0L
    @Volatile private var cachedAuth: JSONObject? = null
    @Volatile private var ffmpegBgTried = false
    @Volatile private var lastMessage = "本地服务未启动"
    @Volatile private var lastFailAt = 0L
    @Volatile private var lastFailMsg = ""
    @Volatile private var lastPid = -1L
    @Volatile private var starting = false
    @Volatile private var androidProc: Process? = null
    @Volatile private var androidNodeVerified = false
    @Volatile private var androidNodeVersion = ""
    var androidNodeResolver: (() -> File?)? = null
    var androidAbiResolver: (() -> String?)? = null

    init {
        rootDir.mkdirs()
        global = this
    }

    private fun isWindowsHost(): Boolean =
        platformName == "windows" && System.getProperty("os.name", "").lowercase().contains("win")

    private fun isAndroidHost(): Boolean = platformName == "android" && runCatching { Compat.sdkInt() >= 21 }.getOrDefault(true)

    fun canAutoStartLocal(): Boolean = isWindowsHost() || isAndroidHost()

    private fun preferRemoteService(): Boolean = store.settings().optBoolean("hongguoUseRemoteService", false)

    private fun effectiveCustomUrl(): String {
        val c = customBaseUrl()
        if (c.isBlank()) return ""
        if (isAndroidHost() && !preferRemoteService()) return ""
        return c
    }
    private fun hexRandom(n: Int): String {
        val b = ByteArray(n)
        SecureRandom().nextBytes(b)
        return b.joinToString("") { "%02x".format(it) }
    }

    fun auth(): JSONObject {
        cachedAuth?.let { return JSONObject(it.toString()) }
        return synchronized(lock) {
            cachedAuth?.let { return@synchronized JSONObject(it.toString()) }
            val exist = runCatching { if (authFile.isFile) JSONObject(authFile.readText(Charsets.UTF_8)) else null }.getOrNull()
            if (exist != null && exist.optString("ctrlKey").length >= 16 && exist.optString("mediaKey").length >= 8) {
                cachedAuth = exist
                return@synchronized JSONObject(exist.toString())
            }
            val obj = JSONObject().put("ctrlKey", hexRandom(20)).put("mediaKey", hexRandom(12))
            try { authFile.writeText(obj.toString(), Charsets.UTF_8) } catch (_: Throwable) {}
            cachedAuth = obj
            JSONObject(obj.toString())
        }
    }

    private fun customBaseUrl(): String = store.settings().optString("hongguoBridgeUrl", "").trim().trimEnd('/')

    fun effectiveCtrlKey(): String {
        val custom = effectiveCustomUrl()
        val customKey = store.settings().optString("hongguoBridgeKey", "").trim()
        return if (custom.isNotBlank() && customKey.isNotBlank()) customKey else auth().optString("ctrlKey")
    }

    fun currentBaseUrl(): String {
        val custom = effectiveCustomUrl()
        if (custom.isNotBlank()) return custom
        if (runningBase.isNotBlank()) return runningBase
        val savedPort = runCatching { JSONObject(stateFile.readText(Charsets.UTF_8)).optInt("port", 0) }.getOrDefault(0)
        val p = if (savedPort in 1024..65535) savedPort else 18877
        return "http://127.0.0.1:$p"
    }

    private fun emitState() {
        runCatching { onEvent("hongguoBridge", stateJson()) }
    }

    fun stateJson(): JSONObject {
        val base = currentBaseUrl()
        val custom = effectiveCustomUrl()
        val isLocal = custom.isBlank()
        val healthy = localHealthProbeStatic(base, if (isLocal) auth().optString("ctrlKey") else effectiveCtrlKey(), 900).let { ok -> if (!ok || !isLocal) ok else runCatching { localHealthJson(base, auth().optString("ctrlKey"), 800)?.optString("version") == SERVER_VERSION }.getOrDefault(false) }
        if (healthy) {
            runningBase = base
            lastHealthyAt = System.currentTimeMillis()
        }
        val port = runCatching { java.net.URI(base).port }.getOrDefault(0)
        val host = runCatching { java.net.URI(base).host }.getOrDefault("127.0.0.1")
        return JSONObject()
            .put("ok", true)
            .put("running", healthy)
            .put("baseUrl", base)
            .put("host", host)
            .put("port", port)
            .put("pid", lastPid)
            .put("starting", starting)
            .put("canAutoStart", canAutoStartLocal())
            .put("mode", if (!isLocal) "custom" else "local")
            .put("customUrl", customBaseUrl())
            .put("customKey", store.settings().optString("hongguoBridgeKey", ""))
            .put("lanEnabled", store.settings().optBoolean("hongguoBridgeLan", false))
            .put("lanIp", if (isLocal) localLanIp() else host)
            .put("localLanUrl", "http://" + localLanIp() + ":" + (if (port > 0) port else 18877))
            .put("message", if (healthy) "服务运行正常" else lastMessage)
    }

    fun pairingInfo(): JSONObject {
        val base = currentBaseUrl()
        val k = effectiveCtrlKey()
        val mk = auth().optString("mediaKey")
        return JSONObject().put("url", base).put("key", k).put("text", "$base\n$k").put("mediaKey", mk)
    }

    fun configureCustom(url: String, key: String, lanEnabled: Boolean) {
        val clean = url.trim().trimEnd('/')
        if (clean.isNotBlank() && !clean.startsWith("http://") && !clean.startsWith("https://")) {
            throw IllegalArgumentException("桥接地址需以 http:// 开头，例如 http://192.168.1.10:18877")
        }
        store.setSetting("hongguoBridgeUrl", clean)
        store.setSetting("hongguoBridgeKey", key.trim())
        store.setSetting("hongguoBridgeLan", lanEnabled)
        if (isAndroidHost()) store.setSetting("hongguoUseRemoteService", clean.isNotBlank())
        lastHealthyAt = 0L
        lastHealthyBase = ""
        cachedClientInfo = null
        cachedClientInfoAt = 0L
        lastMessage = if (clean.isBlank()) "已切回本机桥接服务" else "已配置自定义桥接地址"
        emitState()
    }

    fun startLocalAsync() {
        if (isAndroidHost()) store.setSetting("hongguoUseRemoteService", false)
        startAsync()
    }

    fun startAsync() {
        pool.execute {
            try {
                ensureReady()
            } catch (e: Throwable) {
                lastFailAt = System.currentTimeMillis()
                lastFailMsg = e.message ?: e.javaClass.simpleName
                lastMessage = "启动失败：" + lastFailMsg
                emitState()
            }
        }
        emitState()
    }

    fun ensureReady(): String {
        val now = System.currentTimeMillis()
        val hb = lastHealthyBase
        // Warm fast path: verified healthy within 60s -> pure memory return, no global lock, no HTTP probe.
        if (hb.isNotBlank() && now - lastHealthyAt < 60000L) return hb
        val f: java.util.concurrent.CompletableFuture<String>
        synchronized(startFlightLock) {
            val cur = startFlight
            if (cur != null && !cur.isDone) {
                f = cur
            } else {
                val nf = java.util.concurrent.CompletableFuture<String>()
                startFlight = nf
                f = nf
                startExecutor.execute {
                    try { nf.complete(ensureReadyWork()) }
                    catch (t: Throwable) { nf.completeExceptionally(t) }
                    finally { synchronized(startFlightLock) { if (startFlight === nf) startFlight = null } }
                }
            }
        }
        // Concurrent callers share ONE single-flight startup without holding the global lock.
        return try {
            f.get(if (effectiveCustomUrl().isNotBlank()) 8L else 60L, java.util.concurrent.TimeUnit.SECONDS)
        } catch (e: java.util.concurrent.ExecutionException) {
            throw (e.cause as? Exception) ?: RuntimeException(e.cause?.message ?: "桥接服务启动失败")
        } catch (e: java.util.concurrent.TimeoutException) {
            throw IllegalStateException("红果本地服务启动超时，请稍后重试")
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            throw IllegalStateException("桥接启动等待被中断")
        }
    }

    private fun ensureReadyWork(): String {
        val now0 = System.currentTimeMillis()
        val hb0 = lastHealthyBase
        if (hb0.isNotBlank() && now0 - lastHealthyAt < 60000L) return hb0
        val custom = effectiveCustomUrl()
        val ctrlKey = if (custom.isNotBlank()) effectiveCtrlKey() else auth().optString("ctrlKey")
        if (custom.isNotBlank()) {
            if (localHealthProbeStatic(custom, ctrlKey, 3500)) {
                runningBase = custom
                lastHealthyBase = custom
                lastHealthyAt = System.currentTimeMillis()
                lastMessage = "自定义桥接服务运行正常"
                return custom
            }
            throw IllegalStateException("桥接服务连接失败（" + custom + "），请检查服务是否启动及密钥是否正确")
        }
        // Local mode: adopt an already running instance on its saved port if healthy and version matches.
        val savedPort = runCatching { JSONObject(stateFile.readText(Charsets.UTF_8)).optInt("port", 0) }.getOrDefault(0)
        val localBase = "http://127.0.0.1:" + (if (savedPort in 1024..65535) savedPort else 18877)
        if (localHealthProbeStatic(localBase, ctrlKey, 1500)) {
            val ver = runCatching { localHealthJson(localBase, ctrlKey, 1200)?.optString("version", "") ?: "" }.getOrDefault("")
            if (ver == SERVER_VERSION) {
                runningBase = localBase
                lastHealthyBase = localBase
                lastHealthyAt = System.currentTimeMillis()
                lastMessage = "服务运行正常"
                return localBase
            }
            lastHealthyAt = 0L
            lastHealthyBase = ""
            cachedClientInfo = null
            cachedClientInfoAt = 0L
            lastPid = lastPid.takeIf { it > 0 } ?: -1L
            runCatching { stopLocal() }
            Thread.sleep(350)
        }
        if (!isWindowsHost() && !isAndroidHost()) {
            if (System.currentTimeMillis() - lastFailAt < 12000 && lastFailMsg.isNotBlank()) throw IllegalStateException(lastFailMsg)
            lastFailAt = System.currentTimeMillis()
            lastFailMsg = "当前设备不支持本机自动运行红果服务，请连接其他设备的桥接服务"
            throw IllegalStateException(lastFailMsg)
        }
        if (System.currentTimeMillis() - lastFailAt < 8000 && lastFailMsg.isNotBlank()) throw IllegalStateException(lastFailMsg)
        try {
            val base = if (isWindowsHost()) startWindowsLocalLocked(ctrlKey) else startAndroidLocalLocked(ctrlKey)
            lastHealthyBase = base
            lastFailMsg = ""
            return base
        } catch (e: Throwable) {
            lastFailAt = System.currentTimeMillis()
            lastFailMsg = e.message ?: "桥接服务启动失败"
            lastMessage = "启动失败：" + lastFailMsg
            emitState()
            throw e
        }
    }

    private fun ensureServerFiles() {
        serverDir.mkdirs()
        val idx = javaClass.getResourceAsStream("/hongguo-bridge-index.txt")
            ?: throw IllegalStateException("软件内缺少红果桥接资源索引")
        val rels = idx.bufferedReader(Charsets.UTF_8).use { it.readLines().map { s -> s.trim() }.filter { it.isNotEmpty() } }
        var copied = 0
        for (rel in rels) {
            val out = File(serverDir, rel)
            val ins = javaClass.getResourceAsStream("/hongguo-bridge/$rel") ?: continue
            ins.use { input ->
                val needCopy = !out.isFile || runCatching { out.length() != inputSizeEstimate(rel, out) }.getOrDefault(true)
                if (!out.isFile || rel.endsWith(".mjs") || rel.endsWith(".json")) {
                    // Always refresh scripts/config to match current app version; node_modules only if missing.
                    if (rel.startsWith("node_modules/") && out.isFile && out.length() > 1024 && !out.name.endsWith("package.json")) return@use
                    if (rel == "profile.json" && out.isFile && out.length() > 20) return@use
                    out.parentFile?.mkdirs()
                    out.writeBytes(input.readBytes())
                    copied++
                } else {
                    // Check binary/wasm size match against resource stream bytes
                    val bytes = input.readBytes()
                    if (!out.isFile || out.length() != bytes.size.toLong()) { out.parentFile?.mkdirs(); out.writeBytes(bytes); copied++ }
                }
            }
        }
    }

    private fun inputSizeEstimate(rel: String, f: File): Long = f.length()

    private fun findInPath(exeName: String): String {
        val pathEnv = System.getenv("PATH") ?: return ""
        for (dir in pathEnv.split(java.io.File.pathSeparator)) {
            if (dir.isBlank()) continue
            val f = File(dir.trim().trim('"'), exeName)
            if (f.isFile) return f.absolutePath
        }
        return ""
    }

    private fun resolveNode(): String {
        val envNode = System.getenv("YOUMU_NODE_EXE")?.trim()
        if (!envNode.isNullOrBlank() && File(envNode).isFile) return envNode
        val localNode = File(runtimeDir, "node/node.exe")
        if (localNode.isFile && localNode.length() > 1024 * 1024) return localNode.absolutePath
        val fromPath = findInPath("node.exe")
        if (fromPath.isNotBlank()) return fromPath
        val candidates = listOf(
            File(System.getenv("ProgramFiles") ?: "C:\\Program Files", "nodejs/node.exe"),
            File(System.getenv("ProgramFiles(x86)") ?: "C:\\Program Files (x86)", "nodejs/node.exe"),
            File(System.getenv("LOCALAPPDATA") ?: "", "Programs/nodejs/node.exe")
        )
        for (c in candidates) if (c.isFile) return c.absolutePath

        // Download portable Node runtime (only node.exe is extracted).
        runtimeDir.mkdirs()
        lastMessage = "正在下载运行环境组件…"
        starting = true
        emitState()
        val tmpZip = File(runtimeDir, "node-portable.zip")
        downloadWithProgress(NODE_ZIP_URL, tmpZip, "node")
        val extractDir = File(runtimeDir, "node")
        extractDir.mkdirs()
        ZipInputStream(tmpZip.inputStream()).use { z ->
            while (true) {
                val entry = z.nextEntry ?: break
                if (!entry.isDirectory && entry.name.replace('\\', '/').endsWith("/node.exe")) {
                    val out = File(extractDir, "node.exe")
                    out.writeBytes(z.readBytes())
                    break
                }
                z.closeEntry()
            }
        }
        tmpZip.delete()
        require(localNode.isFile && localNode.length() > 1024 * 1024) { "运行环境组件解压失败" }
        return localNode.absolutePath
    }

    private fun findFfmpeg(): String {
        val envF = System.getenv("YOUMU_FFMPEG_PATH")?.trim()
        if (!envF.isNullOrBlank() && File(envF).isFile) return envF
        val localF = File(runtimeDir, "ffmpeg/ffmpeg.exe")
        if (localF.isFile && localF.length() > 1024 * 1024) return localF.absolutePath
        val fromPath = findInPath("ffmpeg.exe")
        if (fromPath.isNotBlank()) return fromPath
        // Bundled inside already-installed plugin folder?
        val inModule = File(modules.dirOrDefault(), "hongguo/bridge/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe")
        if (inModule.isFile) return inModule.absolutePath
        val common = listOf("C:\\ffmpeg\\bin\\ffmpeg.exe", "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe")
        for (p in common) if (File(p).isFile) return p
        return ""
    }

    private fun ensureFfmpeg(nodeExe: String): String {
        val found = findFfmpeg()
        if (found.isNotBlank()) return found
        // Download ffmpeg binary package in background start (non-fatal for catalog browsing).
        runCatching {
            lastMessage = "正在准备视频解码组件（首次一次）…"
            emitState()
            val tgz = File(runtimeDir, "ffmpeg-win32-x64.tgz")
            downloadWithProgress(FFMPEG_TGZ_URL, tgz, "ffmpeg")
            val outDir = File(runtimeDir, "ffmpeg").apply { mkdirs() }
            val outFile = File(outDir, "ffmpeg.exe")
            val script = File(serverDir, "extract-tgz.mjs").absolutePath
            runHiddenNode(nodeExe, listOf(script, tgz.absolutePath, "package/ffmpeg.exe", outFile.absolutePath), serverDir, 90000)
            tgz.delete()
            if (outFile.isFile) return outFile.absolutePath
        }
        return ""
    }

    private fun waitProcessExit(p: Process, timeoutMs: Long): Boolean {
        val end = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < end) {
            try { p.exitValue(); return true } catch (_: IllegalThreadStateException) { Thread.sleep(150) }
        }
        try { p.exitValue(); return true } catch (_: IllegalThreadStateException) { return false }
    }

    private fun androidElfMachine(f: File): Int {
        return runCatching {
            f.inputStream().use { inp ->
                val h = ByteArray(20)
                var off = 0
                while (off < h.size) { val n = inp.read(h, off, h.size - off); if (n < 0) break; off += n }
                if (off < 20 || h[0].toInt() != 0x7F || h[1].toInt() != 69 || h[2].toInt() != 76 || h[3].toInt() != 70) return -1
                (h[18].toInt() and 0xFF) or ((h[19].toInt() and 0xFF) shl 8)
            }
        }.getOrDefault(-1)
    }

    private fun expectedMachineForAbi(abi: String): Int = when (abi) {
        "arm64-v8a" -> 183
        "armeabi-v7a" -> 40
        else -> 0
    }

    private fun findAndroidLibNode(abi: String, nodeDir: File): File {
        val target = File(nodeDir, "libnode.so")
        val expected = expectedMachineForAbi(abi)
        if (target.isFile && target.length() > 20L * 1024 * 1024 && (expected == 0 || androidElfMachine(target) == expected)) return target
        // Reuse libnode.so already downloaded by LogVar if architecture matches.
        val lvNodeRoot = File(store.dir, "logvar-runtime/installed")
        if (lvNodeRoot.isDirectory) {
            val cand = lvNodeRoot.walkTopDown().filter { it.isFile && it.name == "libnode.so" && it.length() > 20L * 1024 * 1024 }.firstOrNull { expected == 0 || androidElfMachine(it) == expected }
            if (cand != null) {
                nodeDir.mkdirs()
                val tmp = File(nodeDir, "libnode.so.tmp")
                cand.copyTo(tmp, overwrite = true)
                if (target.exists()) target.delete()
                tmp.renameTo(target)
                val parent = cand.parentFile
                parent?.listFiles()?.filter { it.isFile && it.name.endsWith(".so") && it.name != "libnode.so" }?.forEach { so ->
                    val out = File(nodeDir, so.name)
                    if (!out.exists()) runCatching { so.copyTo(out, overwrite = true) }
                }
                if (target.isFile && target.length() > 20L * 1024 * 1024) return target
            }
        }
        return File(nodeDir, "libnode.so")
    }

    private fun ensureAndroidLibNode(abiIn: String, launcher: File): Pair<File, String> {
        var abi = abiIn.trim()
        if (abi.isBlank()) {
            abi = when (androidElfMachine(launcher)) { 183 -> "arm64-v8a"; 40 -> "armeabi-v7a"; else -> "" }
        }
        require(abi in listOf("arm64-v8a", "armeabi-v7a")) { "手机处理器架构暂不支持本机红果服务：" + abi }
        val nodeDir = File(rootDir, "node-android/" + abi)
        nodeDir.mkdirs()
        var lib = findAndroidLibNode(abi, nodeDir)
        if (lib.isFile && lib.length() > 20L * 1024 * 1024 && androidElfMachine(lib) == expectedMachineForAbi(abi)) {
            return Pair(lib, abi)
        }
        lastMessage = "首次运行正在下载手机本地服务组件（约26MB）…"
        starting = true
        emitState()
        val nodeRoot = File(rootDir, "node-android")
        val zipFile = File(nodeRoot, "runtime-" + abi + ".zip")
        var url = "https://pan.stobox.qzz.io/file/uaoanlao/node-runtime-android-" + abi + ".zip"
        var expectedSha = ""
        runCatching {
            val req = okhttp3.Request.Builder().url("https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/node-logvar.json").header("Accept", "application/json").build()
            Http.client.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) {
                    val body = resp.body?.string().orEmpty()
                    val rootJson = org.json.JSONObject(body)
                    val arr = rootJson.optJSONArray("data") ?: org.json.JSONArray()
                    for (i in 0 until arr.length()) {
                        val dep = arr.optJSONObject(i) ?: continue
                        if (!dep.optString("dependencyName").equals("node", true)) continue
                        val arts = dep.optJSONArray("artifacts") ?: continue
                        for (j in 0 until arts.length()) {
                            val a = arts.optJSONObject(j) ?: continue
                            if (a.optString("abiVersion") == abi) {
                                val u = a.optString("downloadUrl")
                                val sh = a.optString("sha256").lowercase()
                                if (u.startsWith("https://")) { url = u; expectedSha = sh; break }
                            }
                        }
                    }
                }
            }
        }
        downloadWithProgress(url, zipFile, "node-runtime")
        if (expectedSha.length == 64) {
            val md = java.security.MessageDigest.getInstance("SHA-256")
            val actual = md.digest(zipFile.readBytes()).joinToString("") { "%02x".format(it) }
            if (actual != expectedSha) { zipFile.delete(); throw IllegalStateException("本地服务组件校验失败，请重试下载") }
        }
        lastMessage = "正在解压手机服务运行库…"
        emitState()
        val tmpLib = File(nodeDir, "libnode.so.unpack")
        var cxxBytes: ByteArray? = null
        ZipInputStream(zipFile.inputStream().buffered()).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                if (!e.isDirectory) {
                    val nm = e.name.replace('\\', '/').substringAfterLast('/')
                    if (nm == "libnode.so") {
                        tmpLib.outputStream().use { out -> val buf = ByteArray(65536); while (true) { val n = z.read(buf); if (n < 0) break; out.write(buf, 0, n) } }
                    } else if (nm == "libc++_shared.so") {
                        val bos = java.io.ByteArrayOutputStream()
                        val buf = ByteArray(16384); while (true) { val n = z.read(buf); if (n < 0) break; bos.write(buf, 0, n) }
                        cxxBytes = bos.toByteArray()
                    }
                }
                z.closeEntry()
            }
        }
        zipFile.delete()
        if (lib.exists()) lib.delete()
        if (!tmpLib.renameTo(lib)) { tmpLib.copyTo(lib, overwrite = true); tmpLib.delete() }
        val cxx = File(nodeDir, "libc++_shared.so")
        if (cxxBytes != null && cxxBytes!!.isNotEmpty()) cxx.writeBytes(cxxBytes!!)
        lib.setReadable(true, false)
        require(lib.isFile && lib.length() > 20L * 1024 * 1024 && androidElfMachine(lib) == expectedMachineForAbi(abi)) { "手机 Node 运行库解压校验失败" }
        return Pair(lib, abi)
    }

    private fun verifyAndroidNode(launcher: File, libnode: File, nodeDir: File, homeDir: File): String {
        if (androidNodeVerified && androidNodeVersion.isNotBlank()) return androidNodeVersion
        val probeLog = File(homeDir, "node-probe.log")
        val pb = ProcessBuilder(launcher.absolutePath, "-e", "console.log(process.version); process.exit(0)")
        pb.directory(homeDir)
        pb.environment()["LOGVAR_NODE_LIB"] = libnode.absolutePath
        pb.environment()["LD_LIBRARY_PATH"] = libnode.parentFile.absolutePath + ":" + (launcher.parentFile?.absolutePath ?: "")
        pb.environment()["TMPDIR"] = File(homeDir, "tmp").apply { mkdirs() }.absolutePath
        pb.environment()["HOME"] = homeDir.absolutePath
        pb.redirectErrorStream(true).redirectOutput(probeLog)
        val p = pb.start()
        val exited = waitProcessExit(p, 12000)
        if (!exited) { p.destroy(); throw IllegalStateException("手机本地 Node 运行器检测超时") }
        val txt = runCatching { probeLog.readText(Charsets.UTF_8).takeLast(500).trim() }.getOrDefault("")
        if (p.exitValue() != 0) throw IllegalStateException("手机本地运行器无法执行：" + (if (txt.isNotBlank()) txt else ("退出码 " + p.exitValue())))
        val m = Regex("(?m)^v?(\\d+\\.\\d+\\.\\d+(?:[-+][^\\s]+)?)\\s*$").find(txt)
        androidNodeVersion = m?.groupValues?.get(1) ?: "node"
        androidNodeVerified = true
        return androidNodeVersion
    }

    private fun startAndroidLocalLocked(ctrlKey: String): String {
        starting = true
        lastMessage = "正在准备手机本机红果服务…"
        emitState()
        try {
            ensureServerFiles()
            val launcher = androidNodeResolver?.invoke()?.takeIf { it.isFile } ?: throw IllegalStateException("当前安装包未内置手机运行器，请重新安装最新版安装包")
            val nodeDir = File(rootDir, "node-android")
            nodeDir.mkdirs()
            val tmpHome = File(rootDir, "tmp-home").apply { mkdirs() }
            val libnodePair = ensureAndroidLibNode(androidAbiResolver?.invoke() ?: "", launcher)
            val libnode = libnodePair.first
            val ndVer = verifyAndroidNode(launcher, libnode, libnode.parentFile, tmpHome)
            val ffFile = File(launcher.parentFile, "libffmpeg_exec.so")
            val ffmpegPath = if (ffFile.isFile) ffFile.absolutePath else ""
            val preferred = store.settings().optInt("hongguoBridgePort", 18877)
            var port = preferred
            for (delta in 0 until 40) {
                val candidate = preferred + delta
                try { val s = ServerSocket(candidate); s.close(); port = candidate; break } catch (_: Throwable) {}
            }
            // Clean any stale process recorded by our previous run.
            val stalePid = runCatching { pidFile.readText().trim().toLong() }.getOrDefault(-1L)
            if (stalePid > 0 && stalePid != androidPidCompat()) {
                runCatching { val kp = ProcessBuilder("kill", "-9", stalePid.toString()).start(); waitProcessExit(kp, 3000) }
            }
            if (pidFile.exists()) pidFile.delete()
            val tmpDir = File(rootDir, "tmp").apply { mkdirs() }
            cacheDir.mkdirs(); logDir.mkdirs()
            val pb = ProcessBuilder(launcher.absolutePath, File(serverDir, "launcher.mjs").absolutePath)
            pb.directory(serverDir)
            val env = pb.environment()
            env["LOGVAR_NODE_LIB"] = libnode.absolutePath
            val ldParts = LinkedHashSet<String>()
            ldParts.add(libnode.parentFile.absolutePath)
            launcher.parentFile?.let { ldParts.add(it.absolutePath) }
            env["LD_LIBRARY_PATH"] = ldParts.joinToString(":")
            env["HOME"] = rootDir.absolutePath
            env["TMPDIR"] = tmpDir.absolutePath
            env["XDG_CACHE_HOME"] = cacheDir.absolutePath
            env["PORT"] = port.toString()
            env["YOUMU_BRIDGE_KEY"] = ctrlKey
            env["YOUMU_MEDIA_KEY"] = auth().optString("mediaKey")
            env["YOUMU_CACHE_DIR"] = cacheDir.absolutePath
            env["YOUMU_LOG_DIR"] = logDir.absolutePath
            env["YOUMU_PID_FILE"] = pidFile.absolutePath
            env["YOUMU_MOBILE_COPY"] = "1"
            env["YOUMU_FFMPEG_THREADS"] = "2"
            if (ffmpegPath.isNotBlank()) env["YOUMU_FFMPEG_PATH"] = ffmpegPath
            val lanEnabled = store.settings().optBoolean("hongguoBridgeLan", false)
            env["YOUMU_BIND_HOST"] = if (lanEnabled) "0.0.0.0" else "127.0.0.1"
            val launcherLog = File(logDir, "android-launcher.log")
            pb.redirectErrorStream(true).redirectOutput(launcherLog)
            lastMessage = "正在启动手机本机红果服务…"
            emitState()
            val proc = pb.start()
            androidProc = proc
            val base = "http://127.0.0.1:" + port
            val deadline = System.currentTimeMillis() + 75000
            var earlyExit = -999
            while (System.currentTimeMillis() < deadline) {
                Thread.sleep(400)
                if (localHealthProbeStatic(base, ctrlKey, 1500)) {
                    val pid = runCatching { pidFile.readText().trim().toLong() }.getOrDefault(-1L)
                    lastPid = pid
                    runningBase = base
                    lastHealthyAt = System.currentTimeMillis()
                    lastMessage = "手机本机服务运行正常（内置 Node " + ndVer + "）"
                    store.setSetting("hongguoBridgePort", port)
                    runCatching { stateFile.writeText(JSONObject().put("port", port).put("baseUrl", base).put("pid", pid).toString(), Charsets.UTF_8) }
                    starting = false
                    emitState()
                    return base
                }
                try { earlyExit = proc.exitValue() } catch (_: IllegalThreadStateException) { earlyExit = -999 }
                if (earlyExit != -999) break
            }
            runCatching { proc.destroy() }
            if (androidProc === proc) androidProc = null
            val errLog: String = runCatching { File(logDir, "bridge.err.log").takeIf { it.isFile }?.readText(Charsets.UTF_8)?.takeLast(400)?.trim().orEmpty() }.getOrDefault("")
            val outLog: String = runCatching { launcherLog.takeIf { it.isFile }?.readText(Charsets.UTF_8)?.takeLast(400)?.trim().orEmpty() }.getOrDefault("")
            val detail = (if (earlyExit != -999) ("进程提前退出(" + earlyExit + ") ") else "启动超时 ") + listOf(outLog, errLog).filter { it.isNotBlank() }.joinToString(" | ")
            throw IllegalStateException(if (detail.isNotBlank()) detail.take(360) else "手机本机红果服务启动失败")
        } finally {
            starting = false
        }
    }

    private fun androidPidCompat(): Long = runCatching { android.os.Process.myPid().toLong() }.getOrDefault(-1L)

    private fun stopAndroidLocalProcess() {
        val proc = androidProc
        androidProc = null
        if (proc != null) runCatching { proc.destroy() }
        var pidStr = runCatching { pidFile.readText().trim() }.getOrDefault("")
        if (pidStr.isBlank()) pidStr = runCatching { JSONObject(stateFile.readText(Charsets.UTF_8)).optLong("pid", -1L).toString() }.getOrDefault("-1")
        val pidNum = pidStr.toLongOrNull() ?: -1L
        if (pidNum > 0 && pidNum != androidPidCompat()) {
            runCatching { val kp = ProcessBuilder("kill", "-9", pidNum.toString()).start(); waitProcessExit(kp, 5000) }
        }
        if (proc != null) runCatching { waitProcessExit(proc, 3000) }
    }
    fun shutdownBridge() {
        runCatching { stopLocal() }
    }

    private fun runHiddenNode(nodeExe: String, args: List<String>, cwd: File, timeoutMs: Long): Boolean {
        val vbsFile = File(rootDir, "run-hidden-tool.vbs")
        val vbsContent = """
Dim sh, cmd, i, r
Set sh = CreateObject("WScript.Shell")
cmd = Chr(34) & WScript.Arguments(0) & Chr(34)
For i = 1 To WScript.Arguments.Count - 1
  cmd = cmd & " " & Chr(34) & WScript.Arguments(i) & Chr(34)
Next
sh.CurrentDirectory = WScript.Arguments(WScript.Arguments.Count - 1)
r = sh.Run(cmd, 0, True)
WScript.Quit r
""".trimIndent()
        // Pass cwd via environment instead of last arg conflict
        val vbsFixed = """
Dim sh, cmd, i
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = sh.Environment("PROCESS")("HG_TOOL_CWD")
cmd = Chr(34) & WScript.Arguments(0) & Chr(34)
For i = 1 To WScript.Arguments.Count - 1
  cmd = cmd & " " & Chr(34) & WScript.Arguments(i) & Chr(34)
Next
WScript.Quit sh.Run(cmd, 0, True)
""".trimIndent()
        try {
            vbsFile.writeText(vbsFixed, Charsets.US_ASCII)
            val pb = ProcessBuilder(listOf("wscript.exe", vbsFile.absolutePath, nodeExe) + args)
            pb.directory(rootDir)
            pb.environment()["HG_TOOL_CWD"] = cwd.absolutePath
            val p = pb.start()
            val done = waitProcessExit(p, timeoutMs)
            if (!done) { p.destroy(); return false }
            return p.exitValue() == 0
        } catch (_: Throwable) { return false }
    }

    private fun startWindowsLocalLocked(ctrlKey: String): String {
        starting = true
        lastMessage = "正在准备本地服务…"
        emitState()
        try {
            ensureServerFiles()
            val nodeExe = resolveNode()
            val ffmpegPath = runCatching { findFfmpeg() }.getOrDefault("")

            // Choose a free local port (prefer 18877).
            val preferred = store.settings().optInt("hongguoBridgePort", 18877)
            var port = preferred
            val rng = 0 until 40
            for (delta in rng) {
                val candidate = preferred + delta
                try { val s = ServerSocket(candidate); s.close(); port = candidate; break } catch (_: Throwable) {}
            }

            val vbs = File(rootDir, "start-hidden-bridge.vbs")
            val vbsText = """
Dim sh, env, nodeExe, serverDir
Set sh = CreateObject("WScript.Shell")
Set env = sh.Environment("PROCESS")
nodeExe = env("HG_NODE_EXE")
serverDir = env("HG_SERVER_DIR")
sh.CurrentDirectory = serverDir
sh.Run Chr(34) & nodeExe & Chr(34) & " launcher.mjs", 0, False
""".trimIndent()
            vbs.writeText(vbsText, Charsets.US_ASCII)
            if (pidFile.exists()) pidFile.delete()

            val pb = ProcessBuilder("wscript.exe", vbs.absolutePath)
            pb.directory(rootDir)
            val env = pb.environment()
            env["HG_NODE_EXE"] = nodeExe
            env["HG_SERVER_DIR"] = serverDir.absolutePath
            env["YOUMU_PID_FILE"] = pidFile.absolutePath
            env["PORT"] = port.toString()
            env["YOUMU_BRIDGE_KEY"] = ctrlKey
            env["YOUMU_MEDIA_KEY"] = auth().optString("mediaKey")
            env["YOUMU_CACHE_DIR"] = cacheDir.absolutePath
            env["YOUMU_LOG_DIR"] = logDir.absolutePath
            if (ffmpegPath.isNotBlank()) env["YOUMU_FFMPEG_PATH"] = ffmpegPath
            val lanEnabled = store.settings().optBoolean("hongguoBridgeLan", false)
            env["YOUMU_BIND_HOST"] = if (lanEnabled) "0.0.0.0" else "127.0.0.1"

            lastMessage = "正在启动本地桥接服务…"
            emitState()
            pb.start()
            val base = "http://127.0.0.1:$port"
            val deadline = System.currentTimeMillis() + 45000
            while (System.currentTimeMillis() < deadline) {
                Thread.sleep(450)
                if (localHealthProbeStatic(base, ctrlKey, 1500)) {
                    val pid = runCatching { pidFile.readText().trim().toLong() }.getOrDefault(-1L)
                    lastPid = pid
                    runningBase = base
                    lastHealthyBase = base
                    lastHealthyAt = System.currentTimeMillis()
                    lastMessage = "本地服务运行正常"
                    runCatching { stateFile.writeText(JSONObject().put("port", port).put("baseUrl", base).put("pid", pid).toString(), Charsets.UTF_8) }
                    starting = false
                    emitState()
                    // Ensure ffmpeg exists in background for playback transcode; never blocks catalog startup.
                    if (ffmpegPath.isBlank() && !ffmpegBgTried) {
                        ffmpegBgTried = true
                        startExecutor.execute { runCatching { ensureFfmpeg(nodeExe) } }
                    }
                    return base
                }
            }
            throw IllegalStateException("本地桥接服务启动超时，请查看日志或重试启动")
        } finally {
            starting = false
        }
    }

    private fun downloadWithProgress(url: String, dest: File, tag: String) {
        dest.parentFile?.mkdirs()
        val conn = Compat.openConnection(url, 20000, 60000, mapOf("User-Agent" to "UYouMuPlayer-Bridge"))
        try {
            if (conn.responseCode !in 200..299) throw IllegalStateException("下载组件失败 HTTP " + conn.responseCode)
            val total = conn.contentLengthLong
            var readTotal = 0L
            conn.inputStream.use { inp ->
                val tmp = File(dest.parentFile, dest.name + ".tmp")
                tmp.outputStream().use { out ->
                    val buf = ByteArray(32768)
                    var lastEmit = 0L
                    while (true) {
                        val n = inp.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        readTotal += n
                        val now = System.currentTimeMillis()
                        if (now - lastEmit > 600) {
                            lastEmit = now
                            runCatching {
                                onEvent("hongguoBridge", stateJson().put("stage", tag).put("progress", if (total > 0) (readTotal * 100 / total).toInt() else -1))
                            }
                        }
                    }
                }
                if (dest.exists()) dest.delete()
                Compat.atomicMove(tmp, dest)
            }
        } finally { conn.disconnect() }
    }

    fun stopLocal(): JSONObject {
        var pid = runCatching { pidFile.readText().trim() }.getOrDefault("")
        if (pid.isBlank() || pid == "-1") {
            pid = runCatching { JSONObject(stateFile.readText(Charsets.UTF_8)).optLong("pid", -1L).toString() }.getOrDefault("-1")
        }
        if ((pid.isBlank() || pid == "-1") && lastPid > 0) pid = lastPid.toString()

        fun runTaskkill(targetPid: String) {
            val vbs = File(rootDir, "stop-hidden-bridge.vbs")
            val txt = """
Dim sh : Set sh = CreateObject("WScript.Shell")
sh.Run "taskkill /PID " & WScript.Arguments(0) & " /T /F", 0, True
""".trimIndent()
            runCatching {
                vbs.writeText(txt, Charsets.US_ASCII)
                val kp = ProcessBuilder("wscript.exe", vbs.absolutePath, targetPid).start()
                waitProcessExit(kp, 10000)
            }
        }

        val baseToCheck = if (effectiveCustomUrl().isBlank()) runningBase.ifBlank { currentBaseUrl() } else ""
        if (isAndroidHost()) {
            stopAndroidLocalProcess()
        } else if (isWindowsHost() && pid.isNotBlank() && pid != "-1" && pid != "0") {
            runTaskkill(pid)
            var waited = 0
            while (waited < 8000 && baseToCheck.isNotBlank() && localHealthProbeStatic(baseToCheck, auth().optString("ctrlKey"), 900)) {
                Thread.sleep(300); waited += 300
            }
            if (baseToCheck.isNotBlank() && localHealthProbeStatic(baseToCheck, auth().optString("ctrlKey"), 900)) {
                runTaskkill(pid)
                Thread.sleep(800)
            }
        }
        runningBase = ""
        lastHealthyAt = 0L
        lastHealthyBase = ""
        cachedClientInfo = null
        cachedClientInfoAt = 0L
        lastPid = -1L
        lastMessage = "本地服务已停止"
        runCatching { stateFile.delete(); pidFile.delete() }
        emitState()
        return stateJson()
    }
    /** Called from ModuleRuntime before invoking functions of the managed Hongguo plugin. */
    fun bridgeForModuleCall() {
        ensureReady()
    }

    fun clientInfoForModule(): JSONObject {
        val now = System.currentTimeMillis()
        cachedClientInfo?.let { if (now - cachedClientInfoAt < 30000L) return JSONObject(it.toString()) }
        val base = ensureReady()
        val custom = effectiveCustomUrl()
        val mk = if (custom.isNotBlank()) store.settings().optString("hongguoBridgeMediaKey", "").ifBlank { auth().optString("mediaKey") } else auth().optString("mediaKey")
        val obj = JSONObject()
            .put("app", APP_TAG)
            .put("host", APP_TAG)
            .put("exclusive", EXCLUSIVE)
            .put("baseUrl", base)
            .put("mediaKey", mk)
        cachedClientInfo = obj
        cachedClientInfoAt = now
        return JSONObject(obj.toString())
    }

    private fun localLanIp(): String {
        return runCatching {
            val en = java.net.NetworkInterface.getNetworkInterfaces()
            while (en.hasMoreElements()) {
                val ni = en.nextElement()
                if (!ni.isUp || ni.isLoopback) continue
                val addrs = ni.inetAddresses
                while (addrs.hasMoreElements()) {
                    val a = addrs.nextElement()
                    val h = a.hostAddress ?: continue
                    if (a is java.net.Inet4Address && !a.isLoopbackAddress && !h.startsWith("169.254.")) return h
                }
            }
            InetAddress.getLocalHost().hostAddress ?: "127.0.0.1"
        }.getOrDefault("127.0.0.1")
    }

    private fun ModuleStore.dirOrDefault(): String = File(store.dir, "modules").absolutePath
}

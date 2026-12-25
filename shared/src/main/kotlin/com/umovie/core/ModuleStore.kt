package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.zip.ZipInputStream

class ModuleStore(private val store: Store,
                  private val indexUrl: String = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/index.json") {
    private val modulesDir = File(store.dir, "modules")
    private val lock = Any()

    init {
        modulesDir.mkdirs()
        // Old on-disk index snapshots are no longer used. Installed modules are untouched.
        runCatching { store.file("index-cache-r2.json").delete() }
    }

    private fun meta(): JSONObject {
        val m = store.obj("modules-meta.json")
        if (!m.has("order")) m.put("order", JSONArray())
        if (!m.has("enabled")) m.put("enabled", JSONObject())
        if (!m.has("custom")) m.put("custom", JSONObject())
        return m
    }

    private fun saveMeta(m: JSONObject) = store.saveObj("modules-meta.json", m)

    private fun validId(id: String) = RepositoryIndexPolicy.validId(id)

    fun manifest(id: String): JSONObject? {
        if (!validId(id) || !File(modulesDir, "$id/main.js").isFile) return null
        val f = File(modulesDir, "$id/manifest.json")
        if (!f.exists()) return null
        return runCatching { JSONObject(f.readText(Charsets.UTF_8)) }.getOrNull()
    }

    fun mainJs(id: String): String? {
        if (!validId(id)) return null
        val f = File(modulesDir, "$id/main.js")
        return if (f.exists()) runCatching { f.readText(Charsets.UTF_8) }.getOrNull() else null
    }

    data class ModuleFiles(val manifest: JSONObject, val script: String, val catalogKey: String)
    fun readModule(id:String):ModuleFiles? = synchronized(lock) {
        val mf=manifest(id) ?: return@synchronized null
        val script=mainJs(id) ?: return@synchronized null
        val revision=File(modulesDir,"$id/.revision").takeIf{it.isFile}?.readText()?.trim()
        val key=if(revision!=null && revision.matches(Regex("[a-f0-9-]{36}"))) revision else
            java.security.MessageDigest.getInstance("SHA-256").digest((mf.toString()+"\u0000"+script).toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
        ModuleFiles(mf,script,"__catalog_snapshot_$key")
    }

    fun installed(): JSONArray {
        val m = meta()
        val order = m.optJSONArray("order") ?: JSONArray()
        val enabled = m.optJSONObject("enabled") ?: JSONObject()
        val custom = m.optJSONObject("custom") ?: JSONObject()
        val out = JSONArray()
        val seen = HashSet<String>()
        val ids = ArrayList<String>()
        for (i in 0 until order.length()) ids.add(order.optString(i))
        modulesDir.listFiles()?.filter { it.isDirectory }?.forEach { d ->
            if (!ids.contains(d.name)) ids.add(d.name)
        }
        for (id in ids) {
            if (id.isEmpty() || !seen.add(id)) continue
            val mf = manifest(id) ?: continue
            val item = JSONObject(mf.toString())
            item.put("id", id)
            item.put("enabled", enabled.optBoolean(id, true))
            item.put("installed", true)
            val c = custom.optJSONObject(id)
            if (c != null && c.has("name")) item.put("displayName", c.optString("name"))
            else item.put("displayName", mf.optString("name", id))
            out.put(item)
        }
        return out
    }

    fun isEnabled(id: String): Boolean = validId(id) && manifest(id) != null && (meta().optJSONObject("enabled")?.optBoolean(id, true) ?: true)

    fun enabledIds(): List<String> {
        val list = installed()
        val out = ArrayList<String>()
        for (i in 0 until list.length()) {
            val it = list.getJSONObject(i)
            if (it.optBoolean("enabled", true)) out.add(it.optString("id"))
        }
        return out
    }

    fun install(manifest: JSONObject, mainJs: String, extraFiles: Map<String, ByteArray> = emptyMap()): JSONObject {
        val id = manifest.optString("id").trim()
        require(validId(id)) { "模块 id 无效（小写字母/数字/_/-，≤64 字符，不允许系统保留名称）" }
        if (manifest.optInt("api", 1) != 1) throw IllegalArgumentException("仅支持 api 1 的模块")
        val runtime = manifest.optString("runtime", "js")
        require(runtime in listOf("js","quickjs")) { "仅支持 API-1 js / quickjs 模块" }
        if(runtime=="quickjs")require(QuickJsHost.available()){ "QuickJS 原生库加载失败，未安装模块" }
        if (manifest.optString("name").isEmpty()) throw IllegalArgumentException("模块缺少名称")
        if (manifest.optString("version").isBlank()) throw IllegalArgumentException("模块缺少版本")
        if (mainJs.toByteArray(Charsets.UTF_8).size > 8 * 1024 * 1024) throw IllegalArgumentException("规则超过 8MB")
        if (mainJs.isBlank()) throw IllegalArgumentException("main.js 为空")
        synchronized(lock) {
            val dir = File(modulesDir, id)
            val stage = Compat.createTempDir(modulesDir, ".install-")
            val backup = File(modulesDir, ".backup-$id")
            try {
                File(stage, "manifest.json").writeText(manifest.toString(2), Charsets.UTF_8)
                File(stage, "main.js").writeText(mainJs, Charsets.UTF_8)
                for ((rawRel, data) in extraFiles) {
                    val rel = rawRel.replace('\\', '/').removePrefix("/").removePrefix("./")
                    if (!rel.startsWith("bridge/") || rel.contains("..") || rel.contains(":")) continue
                    if (data.size > 64 * 1024 * 1024) continue
                    val dest = File(stage, rel)
                    dest.parentFile?.mkdirs()
                    dest.writeBytes(data)
                }
                File(stage, ".revision").writeText(java.util.UUID.randomUUID().toString())
                if (backup.exists()) backup.deleteRecursively()
                if (dir.exists() && !dir.renameTo(backup)) error("无法备份旧版本")
                if (!stage.renameTo(dir)) {
                    if (backup.exists()) backup.renameTo(dir)
                    error("无法提交安装文件")
                }
                backup.deleteRecursively()
            } finally { stage.deleteRecursively() }
            val m = meta()
            val order = m.getJSONArray("order")
            var found = false
            for (i in 0 until order.length()) if (order.optString(i) == id) found = true
            if (!found) order.put(id)
            saveMeta(m)
        }
        return JSONObject().put("id", id).put("name", manifest.optString("name")).put("version", manifest.optString("version"))
    }

    fun installZip(bytes: ByteArray): JSONObject {
        if (bytes.size > 96 * 1024 * 1024) throw IllegalArgumentException("插件包超过 96MB 安全限制")
        var manifestText: String? = null
        var mainText: String? = null
        var total = 0L
        val extras = HashMap<String, ByteArray>()
        ZipInputStream(bytes.inputStream()).use { zis ->
            while (true) {
                val entry = zis.nextEntry ?: break
                if (entry.isDirectory) { zis.closeEntry(); continue }
                val norm = entry.name.replace('\\', '/').removePrefix("/").removePrefix("./")
                val isRootManifest = norm == "manifest.json"
                val isRootMain = norm == "main.js"
                val isBridge = norm.startsWith("bridge/") && !norm.contains("..") && !norm.contains(":") && norm.length <= 500
                if (!isRootManifest && !isRootMain && !isBridge) { zis.closeEntry(); continue }
                val output = java.io.ByteArrayOutputStream()
                val buf = ByteArray(32768)
                while (true) {
                    val n = zis.read(buf)
                    if (n < 0) break
                    total += n
                    require(total <= 260L * 1024 * 1024) { "插件解压后总大小超过安全限制" }
                    output.write(buf, 0, n)
                }
                val data = output.toByteArray()
                when {
                    isRootManifest -> if (manifestText == null) manifestText = String(data, Charsets.UTF_8)
                    isRootMain -> if (mainText == null) mainText = String(data, Charsets.UTF_8)
                    isBridge -> extras[norm] = data
                }
                zis.closeEntry()
            }
        }
        val mf = manifestText ?: throw IllegalArgumentException("zip 中没有 manifest.json")
        val mj = mainText ?: throw IllegalArgumentException("zip 中没有 main.js")
        return install(JSONObject(mf), mj, extras)
    }

    /** Read manifest.json from a zip without installing it. */
    fun peekManifest(bytes: ByteArray): JSONObject? {
        ZipInputStream(bytes.inputStream()).use { zis ->
            while (true) {
                val entry = zis.nextEntry ?: break
                val norm = entry.name.replace('\\', '/').removePrefix("/").removePrefix("./")
                if (!entry.isDirectory && norm == "manifest.json") {
                    return runCatching { JSONObject(zis.readBytes().toString(Charsets.UTF_8)) }.getOrNull()
                }
                zis.closeEntry()
            }
        }
        return null
    }

    data class ExportBundle(val bytes: ByteArray, val fileName: String)

    fun exportZip(ids: List<String>): ByteArray = exportBundle(ids).bytes

    fun exportBundle(ids: List<String>): ExportBundle = synchronized(lock) {
        require(ids.isNotEmpty() && ids.size <= 500) { "请选择 1–500 个视频源" }
        val custom = meta().optJSONObject("custom") ?: JSONObject()
        val entries = ids.distinct().map { id ->
            val mf = manifest(id) ?: error("模块未安装：$id")
            val title = custom.optJSONObject(id)?.optString("name").orEmpty()
                .ifBlank { mf.optString("name", id).ifBlank { id } }
            Triple(id, mf, title)
        }
        val folders = ModuleExportNames.allocate(entries.map { (id, _, title) -> title to id })
        val out = java.io.ByteArrayOutputStream(); var uncompressed = 0L
        java.util.zip.ZipOutputStream(out).use { zip ->
            for ((i, entry) in entries.withIndex()) {
                val (id, mf, _) = entry
                val js = mainJs(id) ?: error("缺少规则：$id")
                val prefix = folders[i] + "/"
                for ((name, text) in listOf("manifest.json" to mf.toString(2), "main.js" to js)) {
                    val bytes=text.toByteArray(Charsets.UTF_8);uncompressed+=bytes.size;require(bytes.size<=8*1024*1024&&uncompressed<=64L*1024*1024){"模块文件大小超限"};zip.putNextEntry(java.util.zip.ZipEntry(prefix + name)); zip.write(bytes); zip.closeEntry()
                    require(out.size() <= MAX_BUNDLE) { "导出模块包超过 32MB" }
                }
            }
        }
        require(out.size() <= MAX_BUNDLE) { "导出模块包超过 32MB" }
        ExportBundle(out.toByteArray(), if (folders.size == 1) folders.single() + ".zip" else "优幕-视频源.zip")
    }

    fun importBundle(bytes: ByteArray): JSONObject {
        require(bytes.size <= MAX_BUNDLE) { "模块包超过 32MB" }
        val groups = linkedMapOf<String, MutableMap<String,String>>()
        var total = 0L; var count = 0
        ZipInputStream(bytes.inputStream()).use { zip ->
            while (true) {
                val e = zip.nextEntry ?: break
                require(++count <= 2000) { "ZIP 条目过多" }
                val path = e.name.replace('\\', '/')
                require(!path.startsWith('/') && path.split('/').none { it == ".." || it == "." }) { "ZIP 路径无效" }
                val name = path.substringAfterLast('/')
                val out = java.io.ByteArrayOutputStream(); val buf = ByteArray(8192)
                while (true) {
                    val n = zip.read(buf); if (n < 0) break
                    total += n; require(total <= 64L*1024*1024 && out.size()+n <= 8*1024*1024) { "解压大小超限" }
                    out.write(buf,0,n)
                }
                if (e.isDirectory || name !in listOf("manifest.json","main.js")) continue
                val group = groups.getOrPut(path.substringBeforeLast('/', "")) { linkedMapOf() }
                require(group.put(name, out.toString("UTF-8")) == null) { "重复模块文件：$path" }
            }
        }
        require(groups.isNotEmpty() && groups.size <= 500) { "没有有效模块或模块过多" }
        val parsed = groups.map { (path, pair) ->
            require(pair.size == 2) { "模块缺少 manifest.json 或 main.js：$path" }
            JSONObject(pair.getValue("manifest.json")) to pair.getValue("main.js")
        }
        require(parsed.map { it.first.optString("id") }.distinct().size == parsed.size) { "模块 ID 重复" }
        val installed = JSONArray(); val failed = JSONArray()
        for ((mf, js) in parsed) try { installed.put(install(mf, js)) } catch(e:Exception) {
            failed.put(JSONObject().put("id",mf.optString("id")).put("error",e.message ?: "安装失败"))
        }
        return JSONObject().put("installed", installed).put("failed", failed)
    }

    fun installUrl(rawUrl: String): JSONObject {
        var url = rawUrl.trim()
        if (url.isEmpty()) throw IllegalArgumentException("地址为空")
        if (!url.startsWith("http")) url = "https://$url"
        val uri = java.net.URI(url)
        require(uri.scheme in listOf("http","https") && !uri.host.isNullOrBlank()) { "仅支持 HTTP 或 HTTPS 安装地址" }
        val path = uri.path.orEmpty()
        if (path.endsWith(".zip", true)) {
            val r = Http.request("GET", url, emptyMap(), null, 30000, true)
            if (r.status !in 200..299) throw RuntimeException("下载失败 HTTP ${r.status}")
            return installZip(r.body)
        }
        if (path.endsWith(".json", true) && !path.substringAfterLast('/').equals("manifest.json", true)) {
            return installText(Http.getString(url, 30000))
        }
        val manifestLink=path.endsWith("/manifest.json",true)
        val mainLink=path.endsWith("/main.js",true)
        val base=if(manifestLink||mainLink)uri.resolve(".").toString() else url.trimEnd('/')+"/"
        val mfText=Http.getString(if(manifestLink)url else base+"manifest.json",20000)
        val mjText=Http.getString(if(mainLink)url else base+"main.js",20000)
        return install(JSONObject(mfText), mjText)
    }

    fun installText(text: String): JSONObject {
        val t = text.trim()
        if (t.isEmpty()) throw IllegalArgumentException("内容为空")
        if (t.startsWith("{")) {
            val o = JSONObject(t)
            if (HgPackage.matches(o)) {
                require(t.toByteArray().size <= 512*1024) { "HGhubX 包超限" }
                val (manifest, code) = HgPackage.convert(o)
                return install(manifest, code)
            }
            val mf = o.optJSONObject("manifest") ?: throw IllegalArgumentException("JSON 需包含 manifest 与内联 JS 字段")
            require(mf.optString("apiVersion", "1")=="1") { "独立包 API 版本不兼容" }
            val runtime = mf.opt("runtime")
            if (runtime is JSONObject) {
                val kind=runtime.optString("kind")
                require(kind in listOf("js","quickjs")) { "不支持此独立包运行时：$kind" }
                require(mf.opt("capabilities") !is JSONObject && validId(mf.optString("id"))) { "此独立包的清单与 API-1 宿主协议不同，不能仅替换 JS 引擎；未安装" }
                mf.put("runtime",kind)
            }
            val mj = listOf("main", "script", "code", "mainJs").mapNotNull { o.opt(it) as? String }.firstOrNull { it.isNotBlank() }
                ?: error("独立 JSON 包缺少可执行的内联 JS 规则")
            return install(mf, mj)
        }
        return installUrl(t)
    }

    fun installFiles(manifestText: String, mainText: String): JSONObject =
        install(JSONObject(manifestText), mainText)

    // ---- online index ----
    private val indexUrls = listOf(indexUrl)
    private var indexWarnings: List<String> = emptyList()

    private val indexLock = Any()
    private var sessionIndex: JSONArray? = null
    private var sessionIndexAt = 0L
    private val freshHeaders = mapOf("Cache-Control" to "no-cache, no-store, max-age=0", "Pragma" to "no-cache")

    fun index(force: Boolean): JSONArray = synchronized(indexLock) {
        // Reuse only a recent successful in-process snapshot for internal/bulk operations.
        // Opening the repository always passes force=true; never fall back to old disk data.
        if (!force && System.currentTimeMillis() - sessionIndexAt < 10 * 60 * 1000) {
            sessionIndex?.let { return@synchronized JSONArray(it.toString()) }
        }
        sessionIndex = null
        sessionIndexAt = 0L
        indexWarnings = emptyList()
        var lastError: Exception? = null
        for (url in indexUrls.flatMap { listOf(ModuleFilePolicy.freshUrl(it,java.util.UUID.randomUUID().toString()), it) }.distinct()) {
            try {
                val response = Http.request("GET", url, freshHeaders, null, 20000, true, 4L * 1024 * 1024)
                require(response.status in 200..299) { "HTTP ${response.status}" }
                val raw = response.body.toString(Charsets.UTF_8).trim().removePrefix("\uFEFF").trim()
                val data = try {
                    if (raw.startsWith("[")) JSONArray(raw) else {
                        val o = JSONObject(raw)
                        require(o.optInt("format", 1) == 1) { "不支持的仓库索引格式" }
                        o.optJSONArray("modules") ?: error("索引缺少 modules 数组")
                    }
                } catch (e: org.json.JSONException) {
                    // Keep strict parsing and the last successful-index policy unchanged.
                    // Report response metadata rather than displaying potentially sensitive index text.
                    val contentType = response.headers.entries.firstOrNull { it.key.equals("Content-Type", true) }
                        ?.value?.firstOrNull()?.take(80) ?: "unknown"
                    val parseLocation = Regex("(?:at|character|line)\\s+\\d+").findAll(e.message.orEmpty()).map { it.value }.take(3).joinToString(", ")
                    throw IllegalStateException("仓库索引 JSON 格式无效（HTTP ${response.status}，${response.body.size} 字节，$contentType${if (parseLocation.isNotEmpty()) "，$parseLocation" else ""}）。请检查服务器返回的完整、标准 JSON 文件。", e)
                }
                require(data.length() <= 10000) { "索引条目过多" }
                val candidates = (0 until data.length()).map { i ->
                    val item = data.optJSONObject(i)
                    // Only download identity determines a conflict. Display-name/description differences
                    // do not make duplicate entries point at different code.
                    val sha = item?.optJSONObject("sha256")
                    val fingerprint = JSONArray().put(item?.optString("repo").orEmpty())
                        .put(item?.optString("tag").orEmpty()).put(sha?.optString("manifest.json").orEmpty())
                        .put(sha?.optString("main.js").orEmpty()).toString()
                    RepositoryIndexPolicy.Candidate(i + 1, (item?.opt("id") as? String).orEmpty(),
                        (item?.opt("version") as? String).orEmpty(), fingerprint)
                }
                val result = RepositoryIndexPolicy.select(candidates)
                require(data.length() == 0 || result.rows.isNotEmpty()) { "仓库没有可用模块：${result.warnings.take(3).joinToString("；")}" }
                val clean = JSONArray()
                result.rows.forEach { clean.put(data.getJSONObject(it.position - 1)) }
                indexWarnings = result.warnings
                sessionIndex = JSONArray(clean.toString())
                sessionIndexAt = System.currentTimeMillis()
                return@synchronized clean
            } catch (e: Exception) { lastError = e }
        }
        throw IllegalStateException("无法获取最新模块索引（未使用旧缓存）: ${lastError?.message ?: "网络错误"}", lastError)
    }

    fun indexWithState(force: Boolean): JSONArray = synchronized(indexLock) {
        val data = index(force)
        val installedList = installed()
        val installedMap = HashMap<String, JSONObject>()
        for (i in 0 until installedList.length()) {
            val it = installedList.getJSONObject(i)
            installedMap[it.optString("id")] = it
        }
        val out = JSONArray()
        for (i in 0 until data.length()) {
            val it = JSONObject(data.getJSONObject(i).toString())
            val id = it.optString("id")
            val inst = installedMap[id]
            if (i == 0 && indexWarnings.isNotEmpty()) it.put("repositoryWarnings", JSONArray(indexWarnings.take(100)))
            it.put("installed", inst != null)
            if (inst != null) {
                it.put("installedVersion", inst.optString("version"))
                it.put("enabled", inst.optBoolean("enabled", true))
                val comparison = compareVersions(inst.optString("version"), it.optString("version"))
                it.put("hasUpdate", comparison < 0)
                it.put("versionMismatch", comparison != 0)
                it.put("needsDowngrade", comparison > 0)
            } else {
                it.put("hasUpdate", false)
            }
            out.put(it)
        }
        out
    }

    fun updates(): JSONArray {
        val data = index(false)
        val out = JSONArray()
        val installedList = installed()
        for (i in 0 until installedList.length()) {
            val inst = installedList.getJSONObject(i)
            val id = inst.optString("id")
            for (j in 0 until data.length()) {
                val remote = data.getJSONObject(j)
                if (remote.optString("id") != id) continue
                if (compareVersions(inst.optString("version"), remote.optString("version")) < 0) {
                    val u = JSONObject()
                    u.put("id", id)
                    u.put("name", inst.optString("displayName"))
                    u.put("current", inst.optString("version"))
                    u.put("latest", remote.optString("version"))
                    out.put(u)
                }
                break
            }
        }
        return out
    }

    fun update(id: String, force: Boolean = true, reinstall: Boolean = false, expectedVersion: String = ""): JSONObject {
        require(validId(id)) { "模块 ID 无效" }
        val data = index(force)
        var entry: JSONObject? = null
        for (i in 0 until data.length()) {
            if (data.getJSONObject(i).optString("id") == id) {
                entry = data.getJSONObject(i)
                break
            }
        }
        val e = entry ?: throw IllegalArgumentException("索引中没有该模块: $id")
        val indexVersion=e.optString("version")
        if(reinstall || expectedVersion.isNotBlank()) require(expectedVersion.isNotBlank() && ModuleFilePolicy.compareVersions(expectedVersion,indexVersion)==0) { "仓库版本已变化，请刷新列表后重新确认" }
        val nonce=java.util.UUID.randomUUID().toString()
        val sha = e.optJSONObject("sha256")
        val manifestRef = ModuleFilePolicy.parse(sha?.optString("manifest.json").orEmpty())
        val scriptRef = ModuleFilePolicy.parse(sha?.optString("main.js").orEmpty())
        val bases = ModuleFilePolicy.bases(e.optString("repo"),e.optString("tag"),listOf(manifestRef,scriptRef))
        // A direct URL is authoritative for its file. Cache it for this attempt only;
        // legacy CDN fallbacks must not accidentally substitute different direct content.
        val direct = HashMap<String,ByteArray>()
        fun fetch(ref:ModuleFilePolicy.Ref,name:String,base:String,max:Long):ByteArray {
            fun load(url:String):ByteArray {
                val r=Http.request("GET",ModuleFilePolicy.freshUrl(url,nonce),freshHeaders,null,20000,true,max)
                require(r.status in 200..299){"HTTP ${r.status}: $name"}
                return r.body
            }
            val bytes=if(ref.url!=null)direct.getOrPut(ref.url){load(ref.url)}else load(base+name)
            require(bytes.size.toLong()<=max){"$name 文件过大"}
            try { ModuleFilePolicy.verify(bytes,ref) } catch (e: IllegalArgumentException) { throw IllegalArgumentException("$name: ${e.message}", e) }
            return bytes
        }
        val failures = ArrayList<String>()
        for (base in bases) {
            try {
                val mfText = fetch(manifestRef,"manifest.json",base,1024L*1024).toString(Charsets.UTF_8).removePrefix("\uFEFF")
                val manifest = JSONObject(mfText)
                // Check identity before fetching the script. Never rename a different module.
                ModuleFilePolicy.validateManifest(id, indexVersion,
                    manifest.optString("id"), manifest.optString("version"), null)
                val mjText = fetch(scriptRef,"main.js",base,8L*1024*1024).toString(Charsets.UTF_8).removePrefix("\uFEFF")
                require(mjText.isNotBlank() && !mjText.trimStart().startsWith("<")) { "main.js 返回空内容或网页，而非 JS 规则" }
                // Serialize the downgrade check with the existing atomic install operation.
                return synchronized(lock) {
                    ModuleFilePolicy.validateManifest(id, indexVersion, manifest.optString("id"),
                        manifest.optString("version"), this.manifest(id)?.optString("version"), reinstall)
                    install(manifest, mjText).put("indexVersion", indexVersion)
                }
            } catch (err: Exception) {
                val origin = if (base.isEmpty()) "直链" else java.net.URI(base).host
                failures.add("$origin: ${err.message ?: err.javaClass.simpleName}")
            }
        }
        throw IllegalStateException("安装/更新 $id 失败：${failures.distinct().joinToString("；")}")
    }

    fun uninstall(id: String) {
        require(validId(id)) { "模块 ID 无效" }
        synchronized(lock) {
            File(modulesDir, id).deleteRecursively()
            val m = meta()
            val order = m.getJSONArray("order")
            val newOrder = JSONArray()
            for (i in 0 until order.length()) if (order.optString(i) != id) newOrder.put(order.optString(i))
            m.put("order", newOrder)
            m.getJSONObject("enabled").remove(id)
            m.getJSONObject("custom").remove(id)
            saveMeta(m)
        }
    }

    fun setEnabled(id: String, enabled: Boolean) {
        require(manifest(id) != null) { "模块未安装" }
        synchronized(lock) {
            val m = meta()
            m.getJSONObject("enabled").put(id, enabled)
            saveMeta(m)
        }
    }

    fun reorder(ids: JSONArray) {
        synchronized(lock) {
            val m = meta()
            m.put("order", ids)
            saveMeta(m)
        }
    }

    fun edit(id: String, name: String) {
        require(manifest(id) != null) { "模块未安装" }
        synchronized(lock) {
            val m = meta()
            val custom = m.getJSONObject("custom")
            val c = custom.optJSONObject(id) ?: JSONObject()
            if (name.isNotBlank()) c.put("name", name.trim()) else c.remove("name")
            custom.put(id, c)
            saveMeta(m)
        }
    }

    companion object {
        const val MAX_BUNDLE = 32*1024*1024
        fun compareVersions(a: String, b: String): Int = ModuleFilePolicy.compareVersions(a,b)
    }
}

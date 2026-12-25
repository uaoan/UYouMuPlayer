package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Plugin Center backend: remote catalog (youmu_plugin.json), resumable downloads with
 * pause/resume/cancel, version-based update detection, exclusive Hongguo merge-install,
 * local ZIP import, and active plugin (source takeover) management.
 * Never returns raw JSON/catalog URLs to the UI.
 */
class PluginCenterManager(
    private val store: Store,
    private val modules: ModuleStore,
    private val bridge: HongguoBridgeManager,
    private val onEvent: (String, JSONObject) -> Unit
) {
    companion object {
        const val CATALOG_URL = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/youmu_plugin.json"
    }

    private data class DownloadTask(
        val key: String,
        val title: String,
        val url: String,
        val remoteVersion: String,
        @Volatile var status: String = "queued", // queued, downloading, paused, cancelled, installing, done, error
        @Volatile var downloaded: Long = 0L,
        @Volatile var total: Long = -1L,
        @Volatile var speedBps: Double = 0.0,
        @Volatile var error: String = "",
        @Volatile var pauseRequested: Boolean = false,
        @Volatile var cancelRequested: Boolean = false,
        @Volatile var activeStream: java.io.InputStream? = null,
        @Volatile var autoActivate: Boolean = true
    ) {
        fun toJson(): JSONObject = JSONObject()
            .put("status", status).put("downloaded", downloaded).put("total", total)
            .put("speedBps", speedBps.toLong())
            .put("progress", if (total > 0) ((downloaded * 1000L / total) / 10.0) else -1.0)
            .put("error", error)
    }

    private val rootDir = File(store.dir, "plugin-center").apply { mkdirs() }
    private val dlDir = File(rootDir, "downloads").apply { mkdirs() }
    private val stateFile = File(rootDir, "state.json")
    private val catalogCacheFile = File(rootDir, "catalog-cache.json")
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "plugin-center-dl").apply { isDaemon = true } }
    private val lock = Any()
    private val tasks = ConcurrentHashMap<String, DownloadTask>()
    private val lastCatalog = ConcurrentHashMap<String, JSONObject>() // key -> raw catalog item (keeps url privately)

    private fun state(): JSONObject = runCatching { if (stateFile.isFile) JSONObject(stateFile.readText(Charsets.UTF_8)) else JSONObject() }.getOrDefault(JSONObject())
    private fun saveState(s: JSONObject) {
        try { stateFile.writeText(s.toString(), Charsets.UTF_8) } catch (_: Throwable) {}
    }

    private fun shaKey(text: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
        return bytes.take(12).joinToString("") { "%02x".format(it) }
    }

    private fun isHongguoItem(item: JSONObject): Boolean {
        val t = item.optString("title")
        val u = item.optString("url").lowercase()
        return t.contains("红果") || u.contains("hongguo")
    }

    private fun isEnabledModule(id: String): Boolean {
        return runCatching { store.obj("modules-meta.json").optJSONObject("enabled")?.optBoolean(id, true) ?: true }.getOrDefault(true)
    }

    private fun installedMapForKey(key: String, item: JSONObject): Pair<String, JSONObject?> {
        val st = state().optJSONObject("installedByKey")?.optJSONObject(key)
        val explicitMid = st?.optString("moduleId", "") ?: ""
        if (explicitMid.isNotBlank() && modules.manifest(explicitMid) != null) return explicitMid to st
        // Only recognise Hongguo modules that are our exclusive adapter (never legacy module-library scripts).
        if (isHongguoItem(item) && isExclusiveHongguoInstalled()) {
            val mf = modules.manifest("hongguo")!!
            return "hongguo" to JSONObject().put("moduleId", "hongguo").put("version", mf.optString("version", "1.0.0")).put("title", "红果短剧")
        }
        return "" to st
    }

    fun list(force: Boolean): JSONObject {
        var root: JSONObject? = null
        var offline = false
        var lastError = ""
        if (!force) {
            val cachedFile = runCatching { if (catalogCacheFile.isFile) JSONObject(catalogCacheFile.readText(Charsets.UTF_8)) else null }.getOrNull()
            // Only use disk cache when it is less than 30 minutes old.
            if (cachedFile != null && System.currentTimeMillis() - catalogCacheFile.lastModified() < 30 * 60 * 1000L) root = cachedFile
        }
        if (root == null) {
            try {
                val res = Http.request("GET", CATALOG_URL, mapOf("User-Agent" to "UYouMuPlayer/${AppTransfer.VERSION}"), null, 18000L, true, 8L * 1024 * 1024)
                if (res.status in 200..299) {
                    root = JSONObject(String(res.body, Charsets.UTF_8))
                    runCatching { catalogCacheFile.writeText(root.toString(), Charsets.UTF_8) }
                } else lastError = "插件目录加载失败 (HTTP ${res.status})"
            } catch (e: Throwable) {
                lastError = e.message ?: "网络连接失败"
            }
        }
        if (root == null) {
            root = runCatching { if (catalogCacheFile.isFile) JSONObject(catalogCacheFile.readText(Charsets.UTF_8)) else null }.getOrNull()
            offline = true
        }
        if (root == null) throw IllegalStateException(if (lastError.isNotBlank()) lastError else "无法获取插件中心数据")

        val rawList = root.optJSONArray("pluginList") ?: root.optJSONArray("plugins") ?: JSONArray()
        val arr = JSONArray()
        for (i in 0 until rawList.length()) {
            val raw = rawList.optJSONObject(i) ?: continue
            val url = raw.optString("url").trim()
            val title = raw.optString("title").ifBlank { "未命名插件" }
            val remoteVer = raw.optString("version").ifBlank { "1.0.0" }
            val key = shaKey(if (url.isNotBlank()) url else title)
            lastCatalog[key] = raw
            val (mid, rec) = installedMapForKey(key, raw)
            val installed = mid.isNotBlank() && modules.manifest(mid) != null
            val localVer = if (installed) {
                if (mid == "hongguo") modules.manifest(mid)?.optString("version", "1.0.0") ?: "1.0.0"
                else (rec?.optString("version", "")?.takeIf { it.isNotBlank() } ?: modules.manifest(mid)?.optString("version", "0")) ?: "0"
            } else "0"
            val hgAdapterStale = installed && mid == "hongguo" && !isExclusiveHongguoInstalled()
            val updateAvailable = installed && (compareVer(remoteVer, localVer) > 0 || hgAdapterStale)
            val card = JSONObject()
                .put("key", key)
                .put("title", title)
                .put("desc", raw.optString("desc").ifBlank { "优幕专属视频源插件" })
                .put("version", remoteVer)
                .put("localVersion", localVer)
                .put("installed", installed)
                .put("enabled", installed && isEnabledModule(mid))
                .put("active", installed && store.settings().optString("activePluginId", "") == mid)
                .put("moduleId", mid)
                .put("icon", raw.optString("icon").ifBlank { raw.optString("logo") })
                .put("updateAvailable", updateAvailable)
                .put("exclusive", isHongguoItem(raw))
            val task = tasks[key]
            card.put("task", task?.toJson() ?: JSONObject().put("status", "idle").put("downloaded", 0).put("total", -1).put("speedBps", 0).put("progress", -1.0).put("error", ""))
            arr.put(card)
        }
        return JSONObject()
            .put("title", root.optString("title").ifBlank { "插件中心" })
            .put("pluginSwitch", root.optBoolean("pluginSwitch", true))
            .put("offline", offline)
            .put("message", if (offline) "当前网络不可用，展示本地缓存目录" else "")
            .put("activePluginId", store.settings().optString("activePluginId", ""))
            .put("plugins", arr)
            .put("bridge", bridge.stateJson())
    }

    private fun compareVer(a: String, b: String): Int = runCatching { ModuleStore.compareVersions(a, b) }.getOrElse {
        val pa = a.filter { it.isDigit() || it == '.' }.split('.').map { it.toIntOrNull() ?: 0 }
        val pb = b.filter { it.isDigit() || it == '.' }.split('.').map { it.toIntOrNull() ?: 0 }
        val n = maxOf(pa.size, pb.size)
        for (i in 0 until n) { val d = (pa.getOrElse(i) { 0 }) - (pb.getOrElse(i) { 0 }); if (d != 0) return@getOrElse d }
        0
    }

    /** Return installed plugins that are older than the remote catalog version (for global update popup). */
    fun updates(): JSONObject {
        val data = list(false)
        val list = JSONArray()
        val arr = data.optJSONArray("plugins") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optBoolean("updateAvailable")) list.put(o)
        }
        return JSONObject().put("updates", list).put("activePluginId", data.optString("activePluginId"))
    }

    fun download(key: String, autoActivate: Boolean = true) {
        val raw = lastCatalog[key] ?: run {
            // Populate lastCatalog from a fresh fetch before starting download.
            list(true)
            lastCatalog[key] ?: throw IllegalStateException("插件信息不存在，请刷新插件中心后重试")
        }
        val url = raw.optString("url")
        require(url.isNotBlank()) { "该插件缺少下载地址" }
        val title = raw.optString("title").ifBlank { "插件" }
        val remoteVer = raw.optString("version").ifBlank { "1.0.0" }
        synchronized(lock) {
            val existing = tasks[key]
            if (existing != null && (existing.status == "downloading" || existing.status == "installing" || existing.status == "queued")) {
                return // already running
            }
            val part = File(dlDir, "$key.zip.part")
            if (existing != null && existing.status == "paused" && part.isFile) {
                existing.pauseRequested = false
                existing.cancelRequested = false
                existing.autoActivate = existing.autoActivate || autoActivate
                existing.status = "downloading"
                pool.execute { runDownload(existing, autoActivate = false, mergeCatalogRaw = raw) }
                return
            }
            val t = DownloadTask(key, title, url, remoteVer, status = "downloading", autoActivate = autoActivate)
            tasks[key] = t
            pool.execute { runDownload(t, autoActivate = autoActivate, mergeCatalogRaw = raw) }
        }
        emitTask(key)
    }

    fun pause(key: String) {
        val t = tasks[key] ?: return
        t.pauseRequested = true
        t.status = "paused"
        runCatching { t.activeStream?.close() }
        emitTask(key)
    }

    fun resume(key: String) {
        download(key, autoActivate = tasks[key]?.autoActivate ?: true)
    }

    fun cancel(key: String) {
        val t = tasks[key]
        if (t != null) {
            t.cancelRequested = true
            t.pauseRequested = false
            runCatching { t.activeStream?.close() }
            if (t.status != "done") t.status = "cancelled"
        }
        runCatching { File(dlDir, "$key.zip.part").delete() }
        emitTask(key)
    }

    fun clearTask(key: String) {
        tasks.remove(key)
        emitTask(key)
    }

    private fun emitTask(key: String) {
        val t = tasks[key]
        val obj = if (t != null) t.toJson() else JSONObject().put("status", "idle")
        obj.put("key", key)
        runCatching { onEvent("pluginDownload", obj) }
    }

    private fun runDownload(t: DownloadTask, autoActivate: Boolean, mergeCatalogRaw: JSONObject) {
        val part = File(dlDir, "${t.key}.zip.part")
        val finalZip = File(dlDir, "${t.key}.zip")
        var append = part.isFile && part.length() > 0L
        var conn: java.net.HttpURLConnection? = null
        try {
            var attempt = 0
            while (attempt < 2) {
                attempt++
                val startAt = if (append) part.length() else 0L
                t.downloaded = startAt
                t.status = "downloading"
                t.error = ""
                emitTask(t.key)
                conn = Compat.openConnection(t.url, 20000, 15000, mapOf(
                    "User-Agent" to "UYouMuPlayer/${AppTransfer.VERSION}",
                    "Accept-Encoding" to "identity",
                    "Range" to "bytes=$startAt-"
                ))
                val code = conn.responseCode
                if (code == 416) {
                    conn.disconnect()
                    if (part.isFile && part.length() > 0) break // already complete on disk
                    append = false
                    part.delete()
                    continue
                }
                if (code !in 200..299) throw IllegalStateException("下载失败 HTTP $code")
                val serverSupportsRange = (code == 206)
                if (startAt > 0 && !serverSupportsRange) {
                    append = false
                }
                val baseOffset = if (append) startAt else 0L
                val len = conn.contentLengthLong
                t.total = if (len > 0) baseOffset + len else -1L

                val modeAppend = append && startAt > 0
                conn.inputStream.use { input ->
                    t.activeStream = input
                    val raf = RandomAccessFile(part, "rw")
                    try {
                        raf.seek(if (modeAppend) startAt else 0L)
                        var count = if (modeAppend) startAt else 0L
                        val buf = ByteArray(16384)
                        var windowStart = System.currentTimeMillis()
                        var windowBytes = 0L
                        var lastEmit = windowStart
                        while (true) {
                            if (t.cancelRequested) throw DownloadCancelledException()
                            if (t.pauseRequested) throw DownloadPausedException()
                            val n = input.read(buf)
                            if (n < 0) break
                            raf.write(buf, 0, n)
                            count += n
                            windowBytes += n
                            t.downloaded = count
                            val now = System.currentTimeMillis()
                            val dt = now - windowStart
                            if (dt >= 400) {
                                val inst = windowBytes * 1000.0 / dt
                                t.speedBps = if (t.speedBps <= 0.0) inst else (t.speedBps * 0.45 + inst * 0.55)
                                windowStart = now; windowBytes = 0L
                            }
                            if (now - lastEmit >= 200) {
                                lastEmit = now
                                emitTask(t.key)
                            }
                        }
                    } finally {
                        runCatching { raf.close() }
                        t.activeStream = null
                    }
                }
                conn.disconnect(); conn = null
                break
            }

            if (t.cancelRequested) { t.status = "cancelled"; emitTask(t.key); return }
            t.status = "installing"
            t.speedBps = 0.0
            emitTask(t.key)
            val bytes = part.readBytes()
            if (finalZip.exists()) finalZip.delete()
            Compat.atomicMove(part, finalZip)
            val installed = installZipBytes(bytes, t.remoteVersion, t.key, mergeCatalogRaw, autoActivate || t.autoActivate)
            t.status = "done"
            t.downloaded = finalZip.length()
            t.total = finalZip.length()
            t.error = ""
            emitTask(t.key)
            onEvent("pluginInstalled", JSONObject().put("key", t.key).put("title", t.title).put("data", installed))
        } catch (_: DownloadPausedException) {
            t.status = "paused"
            t.speedBps = 0.0
            runCatching { conn?.disconnect() }
            emitTask(t.key)
        } catch (_: DownloadCancelledException) {
            t.status = "cancelled"
            t.speedBps = 0.0
            runCatching { part.delete() }
            runCatching { conn?.disconnect() }
            emitTask(t.key)
        } catch (e: Throwable) {
            runCatching { conn?.disconnect() }
            if (t.pauseRequested && !t.cancelRequested) {
                t.status = "paused"
                t.speedBps = 0.0
                emitTask(t.key)
            } else if (!t.cancelRequested) {
                t.status = "error"
                t.error = e.message ?: e.javaClass.simpleName
                t.speedBps = 0.0
                emitTask(t.key)
            }
        }
    }

    private class DownloadPausedException : Exception()
    private class DownloadCancelledException : Exception()

    fun installLocal(base64: String, name: String) {
        val bytes = try { Compat.b64Decode(base64) } catch (_: Throwable) { throw IllegalArgumentException("本地文件读取失败") }
        require(bytes.size in 64 until 96 * 1024 * 1024) { "请选择有效的插件 ZIP 包（小于 96MB）" }
        val mf = modules.peekManifest(bytes)
        val isHg = (mf != null && (mf.optString("id") == "hongguo" || mf.optBoolean("youmuExclusive", false) || mf.optString("title").contains("红果"))) || name.contains("红果")
        val key = shaKey("local:" + name + ":" + System.currentTimeMillis())
        val version = mf?.optString("version") ?: "1.0.0"
        val catalogRaw = JSONObject().put("title", mf?.optString("title")?.ifBlank { null } ?: "红果短剧").put("version", version).put("url", "local://$key")
        val result = installZipBytes(bytes, version, key, catalogRaw, true)
        onEvent("pluginInstalled", JSONObject().put("key", key).put("title", result.optString("title")).put("data", result))
    }

    private fun installZipBytes(bytes: ByteArray, remoteVersion: String, key: String, raw: JSONObject, autoActivate: Boolean): JSONObject {
        val peeked = modules.peekManifest(bytes)
        val isHg = peeked?.optString("id") == "hongguo" || peeked?.optBoolean("youmuExclusive", false) == true || raw.optString("title").contains("红果") || raw.optString("url").contains("hongguo", true)
        val installed: JSONObject
        val moduleId: String
        val savedVersion: String
        if (isHg) {
            // Always merge our embedded exclusive adapter + bridge runtime so online 24KB packages and local ZIPs are complete.
            val merged = buildHongguoBundleZip(remoteVersion, peeked)
            installed = modules.installZip(merged)
            moduleId = installed.optString("id", "hongguo").ifBlank { "hongguo" }
            savedVersion = remoteVersion.ifBlank { "1.0.0" }
            modules.setEnabled(moduleId, true)
            bridge.startAsync()
        } else {
            installed = modules.installZip(bytes)
            moduleId = installed.optString("id")
            require(moduleId.isNotBlank()) { "插件包未返回有效模块 ID" }
            modules.setEnabled(moduleId, true)
            savedVersion = peeked?.optString("version")?.ifBlank { remoteVersion } ?: remoteVersion
        }
        val st = state()
        val map = st.optJSONObject("installedByKey") ?: JSONObject()
        map.put(key, JSONObject()
            .put("moduleId", moduleId)
            .put("version", savedVersion)
            .put("title", raw.optString("title").ifBlank { "插件" })
            .put("url", raw.optString("url"))
            .put("updatedAt", System.currentTimeMillis()))
        st.put("installedByKey", map)
        saveState(st)

        if (autoActivate) activateModule(moduleId) else onEvent("pluginUpdatedList", JSONObject())
        return JSONObject().put("moduleId", moduleId).put("version", savedVersion).put("title", raw.optString("title")).put("active", autoActivate)
    }

    private fun loadEmbeddedBridgeExtras(): Map<String, ByteArray> {
        val out = HashMap<String, ByteArray>()
        val idx = javaClass.getResourceAsStream("/hongguo-bridge-index.txt")
        if (idx != null) {
            val rels = idx.bufferedReader(Charsets.UTF_8).use { it.readLines().map { s -> s.trim() }.filter { it.isNotEmpty() } }
            for (rel in rels) {
                val ins = javaClass.getResourceAsStream("/hongguo-bridge/$rel") ?: continue
                ins.use { out["bridge/" + rel] = it.readBytes() }
            }
        }
        return out
    }

    @Volatile private var cachedBridgeExtras: Map<String, ByteArray>? = null

    private fun buildHongguoBundleZip(remoteVersion: String, peeked: JSONObject?): ByteArray {
        val mfStream = javaClass.getResourceAsStream("/hongguo-plugin/manifest.json")
            ?: throw IllegalStateException("内置专属红果插件清单缺失")
        val mf = JSONObject(mfStream.bufferedReader(Charsets.UTF_8).use { it.readText() })
        mf.put("version", if (remoteVersion.isNotBlank()) remoteVersion else mf.optString("version", "1.0.0"))
        // Bump default version from peeked if local import has higher explicit version.
        val jsStream = javaClass.getResourceAsStream("/hongguo-plugin/main.js")
            ?: throw IllegalStateException("内置专属红果插件脚本缺失")
        val mainJs = jsStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        val extras = cachedBridgeExtras ?: loadEmbeddedBridgeExtras().also { cachedBridgeExtras = it }

        val bos = ByteArrayOutputStream()
        ZipOutputStream(bos).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write(mf.toString(2).toByteArray(Charsets.UTF_8)); zos.closeEntry()
            zos.putNextEntry(ZipEntry("main.js"))
            zos.write(mainJs.toByteArray(Charsets.UTF_8)); zos.closeEntry()
            val readme = javaClass.getResourceAsStream("/hongguo-plugin/README-优幕专属插件.md")?.use { it.readBytes() }
                ?: "# 红果短剧（优幕专属插件）\n".toByteArray(Charsets.UTF_8)
            zos.putNextEntry(ZipEntry("README-优幕专属插件.md")); zos.write(readme); zos.closeEntry()
            for ((rel, data) in extras) {
                zos.putNextEntry(ZipEntry(rel.replace('\\', '/')))
                zos.write(data)
                zos.closeEntry()
            }
        }
        return bos.toByteArray()
    }

    fun activate(moduleId: String) {
        activateModule(moduleId)
    }

    private fun isExclusiveHongguoInstalled(): Boolean {
        val mf = modules.manifest("hongguo") ?: return false
        val bridgeManaged = mf.optString("bridgeManaged") == "hongguo" || mf.optBoolean("bridgeManaged", false) || mf.optBoolean("youmuExclusive", false)
        if (!bridgeManaged) return false
        val mj = runCatching { modules.mainJs("hongguo") }.getOrDefault("")
        return mj?.contains("UYouMu-YOU-MU-HG-V1") == true && mj.contains("/api/seasons-bundle") && mj.contains("__hgBridgeInfoCache")
    }

    fun ensureExclusiveHongguoModule(): String {
        if (!isExclusiveHongguoInstalled()) {
            val mfStream = javaClass.getResourceAsStream("/hongguo-plugin/manifest.json")
                ?: throw IllegalStateException("内置专属红果插件清单缺失")
            val mf = JSONObject(mfStream.bufferedReader(Charsets.UTF_8).use { it.readText() })
            val merged = buildHongguoBundleZip(mf.optString("version", "1.1.0"), mf)
            modules.installZip(merged)
            // Persist mapping under the official Hongguo catalog item key so cards reflect installed state.
            val url = lastCatalog.values.firstOrNull { it.optString("title").contains("红果") }?.optString("url") ?: ""
            if (url.isNotBlank()) {
                val key = shaKey(url)
                val st = state()
                val map = st.optJSONObject("installedByKey") ?: JSONObject()
                map.put(key, JSONObject().put("moduleId", "hongguo").put("version", mf.optString("version", "1.1.0")).put("title", "红果短剧").put("url", url).put("updatedAt", System.currentTimeMillis()))
                st.put("installedByKey", map)
                saveState(st)
            }
        }
        modules.setEnabled("hongguo", true)
        return "hongguo"
    }

    /** Called on app startup: auto-restore active plugin source and auto-start local bridge service. */
    fun restoreActivePluginOnStartup() {
        val st = store.settings()
        val activeId = st.optString("activePluginId", "").trim()
        if (activeId.isBlank()) return
        try {
            var mid = activeId
            if (activeId == "hongguo" || modules.manifest(activeId)?.optString("bridgeManaged") == "hongguo") {
                mid = ensureExclusiveHongguoModule()
            }
            if (modules.manifest(mid) == null) return
            modules.setEnabled(mid, true)
            if (st.optString("currentSource", "") != mid) store.setSetting("currentSource", mid)
            if (mid == "hongguo") bridge.startAsync()
            onEvent("pluginActivated", JSONObject().put("moduleId", mid).put("autoRestored", true))
        } catch (e: Throwable) {
            if (activeId.isNotBlank()) {
                runCatching { bridge.startAsync() }
            }
        }
    }

    fun isPluginManagedSource(id: String): Boolean {
        if (id.isBlank()) return false
        if (id == "hongguo") return true
        if (modules.manifest(id)?.optString("bridgeManaged") == "hongguo") return true
        val map = state().optJSONObject("installedByKey")
        if (map != null) {
            val it = map.keys()
            while (it.hasNext()) {
                if (map.optJSONObject(it.next())?.optString("moduleId") == id) return true
            }
        }
        return false
    }

    private fun isValidRestoreCandidate(id: String, excludedIds: Set<String>): Boolean {
        if (id.isBlank() || id in excludedIds || isPluginManagedSource(id)) return false
        if (modules.manifest(id) != null) return true
        // TVBox sub-source ids are virtual and validated on the front-end.
        return Regex("^[A-Za-z0-9_.:-]{2,140}$").matches(id) && (id.contains(":") || id.startsWith("tvbox") || id.startsWith("tb"))
    }

    private fun activateModule(moduleId: String) {
        var mid = moduleId
        if (mid == "hongguo" || modules.manifest(mid)?.optString("bridgeManaged") == "hongguo") {
            mid = ensureExclusiveHongguoModule()
        }
        val mf = modules.manifest(mid) ?: throw IllegalStateException("插件未安装")
        val prev = store.settings().optString("currentSource", "")
        val curActive = store.settings().optString("activePluginId", "")
        if (prev.isNotBlank() && prev != mid && prev != curActive && !isPluginManagedSource(prev)) {
            store.setSetting("prevSourceBeforePlugin", prev)
            store.setSetting("lastNonPluginSource", prev)
        } else if (prev.isNotBlank() && !isPluginManagedSource(prev)) {
            store.setSetting("lastNonPluginSource", prev)
        }
        modules.setEnabled(mid, true)
        if (mid == "hongguo" || mf.optString("bridgeManaged") == "hongguo") {
            store.setSetting("hongguoUseRemoteService", false)
        }
        store.setSetting("activePluginId", mid)
        store.setSetting("currentSource", mid)
        if (mid == "hongguo" || mf.optString("bridgeManaged") == "hongguo") {
            bridge.startAsync()
        }
        onEvent("pluginActivated", JSONObject().put("moduleId", mid).put("title", mf.optString("title")))
    }

    fun deactivate(): JSONObject {
        val settings = store.settings()
        val activeId = settings.optString("activePluginId", "").trim()
        var pluginMid = activeId
        if (pluginMid.isBlank() && settings.optString("currentSource", "") != "") {
            val cs = settings.optString("currentSource", "")
            if (isPluginManagedSource(cs)) pluginMid = cs
        }
        if (pluginMid.isBlank() && isExclusiveHongguoInstalled() && (activeId == "hongguo" || settings.optString("currentSource", "") == "hongguo")) pluginMid = "hongguo"
        val excluded = setOf(activeId, pluginMid, "hongguo").filter { it.isNotBlank() }.toSet()
        val prev1 = settings.optString("prevSourceBeforePlugin", "").trim()
        val prev2 = settings.optString("lastNonPluginSource", "").trim()
        var prev = when {
            isValidRestoreCandidate(prev1, excluded) -> prev1
            isValidRestoreCandidate(prev2, excluded) -> prev2
            else -> ""
        }
        if (prev.isBlank()) {
            val list = modules.installed()
            for (i in 0 until list.length()) {
                val it = list.optJSONObject(i) ?: continue
                val id = it.optString("id")
                if (!it.optBoolean("enabled", true)) continue
                if (isValidRestoreCandidate(id, excluded)) { prev = id; break }
            }
        }
        if (prev.isBlank()) {
            val list = modules.installed()
            for (i in 0 until list.length()) {
                val it = list.optJSONObject(i) ?: continue
                val id = it.optString("id")
                if (isValidRestoreCandidate(id, excluded)) { prev = id; break }
            }
        }
        // Disable the plugin module so enabled-module lists (home/search/global) never fall back to it.
        val disableTargets = setOf(pluginMid, activeId).filter { it.isNotBlank() && modules.manifest(it) != null }
        for (d in disableTargets) runCatching { modules.setEnabled(d, false) }
        if (prev.isNotBlank() && modules.manifest(prev) != null) runCatching { modules.setEnabled(prev, true) }
        store.setSetting("activePluginId", "")
        store.setSetting("currentSource", prev)
        store.setSetting("prevSourceBeforePlugin", "")
        if (prev.isNotBlank()) store.setSetting("lastNonPluginSource", prev)
        store.setSetting("hongguoUseRemoteService", false)
        runCatching { bridge.stopLocal() }
        val result = JSONObject().put("ok", true).put("moduleId", "").put("restoredSource", prev)
        onEvent("pluginActivated", JSONObject(result.toString()))
        onEvent("modulesChanged", JSONObject())
        return result
    }

    fun uninstall(key: String, moduleIdHint: String = ""): JSONObject {
        val st = state()
        val map = st.optJSONObject("installedByKey")
        val rec = map?.optJSONObject(key)
        var mid = rec?.optString("moduleId", "") ?: ""
        if (mid.isBlank() && moduleIdHint.isNotBlank()) mid = moduleIdHint
        if (mid.isBlank() && key.isNotBlank()) {
            val knownMid = lastCatalog[key]?.let { it.optString("moduleId", "") } ?: ""
            if (knownMid.isNotBlank()) mid = knownMid
        }
        if (mid.isBlank() && isExclusiveHongguoInstalled() && key.length in 8..64) {
            // Only fallback for Hongguo when caller passed its catalog key and module exists.
            if (moduleIdHint == "hongguo" || rec != null) mid = "hongguo"
        }
        val wasActive = mid.isNotBlank() && (store.settings().optString("activePluginId", "") == mid || store.settings().optString("currentSource", "") == mid)
        if (mid.isNotBlank()) {
            if (wasActive || mid == "hongguo" && store.settings().optString("currentSource", "") == mid) {
                runCatching { deactivate() }
            } else if (mid == "hongguo") {
                runCatching { bridge.stopLocal() }
            }
            runCatching { modules.uninstall(mid) }
        }
        map?.remove(key)
        // Also remove any other mapping entries pointing to this moduleId.
        if (map != null) {
            val keysToRemove = ArrayList<String>()
            val it = map.keys()
            while (it.hasNext()) {
                val k = it.next()
                if (map.optJSONObject(k)?.optString("moduleId") == mid) keysToRemove.add(k)
            }
            for (k in keysToRemove) map.remove(k)
        }
        st.put("installedByKey", map ?: JSONObject())
        saveState(st)
        tasks.remove(key)
        val res = JSONObject().put("removed", mid.isNotBlank() && modules.manifest(mid) == null).put("moduleId", mid).put("restoredSource", store.settings().optString("currentSource", ""))
        onEvent("pluginUninstalled", res)
        onEvent("pluginUpdatedList", JSONObject())
        return res
    }

    fun close() {
        for ((_, t) in tasks) {
            if (t.status == "downloading") { t.pauseRequested = true; runCatching { t.activeStream?.close() } }
        }
    }
}

package com.umovie.desktop

import com.sun.jna.Callback
import com.sun.jna.Library
import com.sun.jna.Memory
import com.sun.jna.Native
import com.sun.jna.Pointer
import com.sun.jna.ptr.PointerByReference
import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject
import org.json.JSONArray
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.charset.StandardCharsets
import java.nio.charset.Charset
import java.util.zip.ZipFile
import java.util.Base64
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream
import javax.imageio.ImageIO

/**
 * Windows native playback cores (libVLC, mpv, VLC) rendered into an HTML <canvas>.
 *
 * Both libVLC and libmpv decode natively, while video frames are delivered over a loopback-only
 * chunked HTTP stream and painted inside the WebView DOM. No native video HWND is created above
 * WebView2, so danmaku, sheets, dialogs, and HTML overlays are never occluded.
 */
class WinNativePlayer(
    private val dataDir: String,
    private val logger: (String) -> Unit = {}
) {
    @Volatile private var closed = false

    private val libVlcApis = ConcurrentHashMap<String, LibVlcApi>()
    private val mpvApis = ConcurrentHashMap<String, MpvApi>()

    private val closeExecutor = Executors.newCachedThreadPool { r -> Thread(r, "win-native-close").apply { isDaemon = true } }
    private val lifecycleLock = Any()

    private val sessions = ConcurrentHashMap<Long, BaseSession>()
    private val channelTokens = ConcurrentHashMap<String, BaseSession>()
    @Volatile private var activeSession: BaseSession? = null
    @Volatile private var frameServer: FrameHttpServer? = null

    @Volatile private var busy = false

    /* ---------------- Native API interfaces ---------------- */

    private interface Kernel32Native : Library {
        fun LoadLibraryExW(path: CharArray, hFile: Pointer?, flags: Int): Pointer?
    }

    private interface LockCb : Callback { fun invoke(opaque: Pointer?, planes: Pointer?) }
    private interface UnLockCb : Callback { fun invoke(opaque: Pointer?, picture: Pointer?) }
    private interface DispCb : Callback { fun invoke(opaque: Pointer?, picture: Pointer?) }
    private interface FmtCb : Callback {
        fun invoke(opaque: Pointer?, chroma: Pointer?, width: Pointer?, height: Pointer?, pitches: Pointer?, lines: Pointer?): Int
    }
    private interface UpdCb : Callback { fun invoke(data: Pointer?) }

    private interface LibVlcApi : Library {
        fun libvlc_new(argc: Int, argv: Array<String>): Pointer?
        fun libvlc_release(inst: Pointer?)
        fun libvlc_errmsg(inst: Pointer?): String?
        fun libvlc_media_new_location(inst: Pointer?, uri: String): Pointer?
        fun libvlc_media_new_path(inst: Pointer?, path: String): Pointer?
        fun libvlc_media_add_option(media: Pointer?, option: String)
        fun libvlc_media_release(media: Pointer?)
        fun libvlc_media_player_new_from_media(media: Pointer?): Pointer?
        fun libvlc_media_player_release(mp: Pointer?)
        fun libvlc_media_player_play(mp: Pointer?): Int
        fun libvlc_media_player_stop(mp: Pointer?)
        fun libvlc_media_player_set_pause(mp: Pointer?, pause: Int)
        fun libvlc_media_player_is_playing(mp: Pointer?): Int
        fun libvlc_media_player_get_state(mp: Pointer?): Int
        fun libvlc_media_player_get_time(mp: Pointer?): Long
        fun libvlc_media_player_set_time(mp: Pointer?, timeMs: Long): Int
        fun libvlc_media_player_get_length(mp: Pointer?): Long
        fun libvlc_media_player_set_rate(mp: Pointer?, rate: Float): Int
        fun libvlc_media_player_get_rate(mp: Pointer?): Float
        fun libvlc_audio_set_volume(mp: Pointer?, volume: Int): Int
        fun libvlc_audio_equalizer_new(): Pointer?
        fun libvlc_audio_equalizer_release(eq: Pointer?)
        fun libvlc_audio_equalizer_set_preamp(eq: Pointer?, preamp: Float): Int
        fun libvlc_audio_equalizer_set_amp_at_index(eq: Pointer?, amp: Float, index: Int): Int
        fun libvlc_media_player_set_equalizer(mp: Pointer?, eq: Pointer?)
        fun libvlc_video_set_callbacks(mp: Pointer?, lock: LockCb?, unlock: UnLockCb?, disp: DispCb?, opaque: Pointer?)
        fun libvlc_video_set_format_callbacks(mp: Pointer?, format: FmtCb?, cleanup: Callback?)
    }

    private interface MpvApi : Library {
        fun mpv_create(): Pointer?
        fun mpv_initialize(h: Pointer?): Int
        fun mpv_terminate_destroy(h: Pointer?)
        fun mpv_set_option_string(h: Pointer?, name: String, value: String): Int
        fun mpv_set_property_string(h: Pointer?, name: String, value: String): Int
        fun mpv_get_property(h: Pointer?, name: String, format: Int, data: Pointer): Int
        fun mpv_command(h: Pointer?, args: Array<String>): Int
        fun mpv_wait_event(h: Pointer?, timeout: Double): Pointer?
        fun mpv_render_context_create(res: PointerByReference, h: Pointer?, params: Pointer): Int
        fun mpv_render_context_render(ctx: Pointer?, params: Pointer): Int
        fun mpv_render_context_set_update_callback(ctx: Pointer?, cb: UpdCb?, data: Pointer?)
        fun mpv_render_context_free(ctx: Pointer?)
    }

    /* ---------------- Runtime discovery (remote-downloaded & external only, no bundled runtime) ---------------- */

    private val kernelsRoot: File by lazy { File(dataDir, "player-kernels").apply { mkdirs() } }
    private val externalRegistryFile: File get() = File(kernelsRoot, "external-kernels.json")
    @Volatile private var externalCache: List<JSONObject>? = null

    private fun managedKernelRoot(id: String): File = File(kernelsRoot, id)

    private fun activeManagedDir(id: String): File? {
        val root = managedKernelRoot(id)
        val ptr = File(root, "active-dir.txt")
        if (ptr.isFile) {
            val p = runCatching { ptr.readLines(StandardCharsets.UTF_8).firstOrNull()?.trim() }.getOrNull()
            if (!p.isNullOrEmpty()) {
                val d = File(p)
                if (d.isDirectory) return d
            }
        }
        val def = File(root, "runtime")
        return if (def.isDirectory) def else null
    }

    private fun findVlcDirIn(root: File?): File? {
        if (root == null || !root.exists()) return null
        if (isValidVlcRuntime(root)) return root
        val subs = root.listFiles { f -> f.isDirectory }?.sortedBy { it.name }.orEmpty()
        for (s in subs) {
            if (isValidVlcRuntime(s)) return s
            val subs2 = s.listFiles { f -> f.isDirectory }?.sortedBy { it.name }.orEmpty()
            for (s2 in subs2) if (isValidVlcRuntime(s2)) return s2
        }
        return null
    }

    private fun findMpvDllIn(root: File?): File? {
        if (root == null || !root.exists()) return null
        val direct = File(root, "libmpv-2.dll")
        if (direct.isFile) return direct
        val subs = root.listFiles { f -> f.isDirectory }?.sortedBy { it.name }.orEmpty()
        for (s in subs) {
            val f = File(s, "libmpv-2.dll")
            if (f.isFile) return f
            val subs2 = s.listFiles { x -> x.isDirectory }?.sortedBy { it.name }.orEmpty()
            for (s2 in subs2) { val f2 = File(s2, "libmpv-2.dll"); if (f2.isFile) return f2 }
        }
        return null
    }

    private fun isValidVlcRuntime(dir: File): Boolean =
        File(dir, "libvlc.dll").isFile && File(dir, "libvlccore.dll").isFile && File(dir, "plugins").isDirectory

    private fun resolveManagedVlcDir(forVlcKernel: Boolean): File? =
        findVlcDirIn(activeManagedDir(if (forVlcKernel) "vlc" else "libvlc"))

    private fun resolveManagedMpvDll(): File? = findMpvDllIn(activeManagedDir("mpv"))

    private data class ExternalKernel(val id: String, val name: String, val engine: String, val path: String)

    @Synchronized
    private fun externalList(forceReload: Boolean = false): List<ExternalKernel> {
        if (!forceReload) externalCache?.let { cached ->
            return cached.map { ExternalKernel(it.getString("id"), it.getString("name"), it.getString("engine"), it.getString("path")) }
        }
        val out = ArrayList<ExternalKernel>()
        try {
            if (externalRegistryFile.isFile) {
                val js = JSONObject(externalRegistryFile.readText(StandardCharsets.UTF_8))
                val arr = js.optJSONArray("kernels") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val o = (arr.opt(i) as? JSONObject) ?: continue
                    val id = o.optString("id", ""); val path = o.optString("path", "")
                    val engine = o.optString("engine", "libvlc"); val name = o.optString("name", id)
                    if (id.isNotEmpty() && path.isNotEmpty()) out.add(ExternalKernel(id, name, engine, path))
                }
            }
        } catch (_: Throwable) {}
        externalCache = out.map { JSONObject().put("id", it.id).put("name", it.name).put("engine", it.engine).put("path", it.path) }
        return out
    }

    @Synchronized
    private fun saveExternal(list: List<ExternalKernel>) {
        kernelsRoot.mkdirs()
        val arr = JSONArray()
        list.forEach { arr.put(JSONObject().put("id", it.id).put("name", it.name).put("engine", it.engine).put("path", it.path).put("addedAt", System.currentTimeMillis())) }
        externalRegistryFile.writeText(JSONObject().put("kernels", arr).toString(), StandardCharsets.UTF_8)
        externalCache = null
    }

    private fun externalEntryById(id: String): ExternalKernel? = externalList().firstOrNull { it.id == id }

    private fun externalMpvDll(e: ExternalKernel): File? {
        val f = File(e.path)
        if (f.isFile && f.name.equals("libmpv-2.dll", true)) return f
        return findMpvDllIn(f)
    }

    private fun externalVlcDir(e: ExternalKernel): File? {
        val f = File(e.path)
        if (f.isFile && (f.name.equals("libvlc.dll", true) || f.name.equals("libvlccore.dll", true))) {
            return findVlcDirIn(f.parentFile) ?: (f.parentFile?.takeIf { isValidVlcRuntime(it) })
        }
        return findVlcDirIn(f)
    }

    private fun runtimeInUse(targetDir: File): Boolean {
        val canonTarget = runCatching { targetDir.canonicalPath }.getOrDefault(targetDir.absolutePath)
        return sessions.values.any { s ->
            if (s.closed) false else {
                when (s) {
                    is VlcCanvasSession -> s.runtimePath()?.let { runCatching { it.canonicalPath }.getOrDefault(it.absolutePath) == canonTarget } == true
                    is MpvCanvasSession -> s.dllDirPath()?.let { runCatching { it.canonicalPath }.getOrDefault(it.absolutePath) == canonTarget } == true
                    else -> false
                }
            }
        }
    }

    private fun loadVlcApi(dir: File): LibVlcApi = synchronized(libVlcApis) {
        libVlcApis[dir.absolutePath]?.let { return it }
        val k32 = Native.load("kernel32", Kernel32Native::class.java)
        val vlcCore = File(dir, "libvlccore.dll").absolutePath
        val vlcDll = File(dir, "libvlc.dll").absolutePath
        k32.LoadLibraryExW(vlcCore.toCharArray(), null, 0x08)
        k32.LoadLibraryExW(vlcDll.toCharArray(), null, 0x08)
        val api = Native.load(vlcDll, LibVlcApi::class.java)
        libVlcApis[dir.absolutePath] = api
        api
    }

    private fun loadMpvApi(dll: File): MpvApi = synchronized(mpvApis) {
        mpvApis[dll.absolutePath]?.let { return it }
        val api = Native.load(dll.absolutePath, MpvApi::class.java)
        mpvApis[dll.absolutePath] = api
        api
    }

    /* ---------------- Remote kernel catalog & download tasks ---------------- */

    private val remoteCatalogUrl = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/windows_player_kernel.json"
    @Volatile private var catalogCache: JSONObject? = null
    @Volatile private var catalogCacheAt: Long = 0L
    @Volatile private var catalogError: String = ""

    private val defaultKernelUrls = mapOf(
        "libvlc" to "https://pan.stobox.qzz.io/file/uaoanlao/libVLC-3.0.24-win64.zip",
        "mpv" to "https://pan.stobox.qzz.io/file/uaoanlao/mpv-0.42.0-win64-x86_64.zip",
        "vlc" to "https://pan.stobox.qzz.io/file/uaoanlao/VLC-3.0.24-win64.zip"
    )

    private fun canonicalFromKernelName(name: String): String {
        val l = name.lowercase()
        return when { l.contains("libvlc") -> "libvlc"; l.contains("mpv") -> "mpv"; else -> "vlc" }
    }

    private fun versionFromName(fileName: String): String {
        val m = Regex("(\\d+\\.\\d+(?:\\.\\d+)?)").find(fileName)
        return m?.groupValues?.get(1) ?: ""
    }

    private fun parseRemoteCatalog(js: JSONObject): ArrayList<JSONObject> {
        val out = ArrayList<JSONObject>()
        val title = js.optString("title", "Windows播放器内核")
        val arr = js.optJSONArray("windows_player_kernel") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val o = (arr.opt(i) as? JSONObject) ?: continue
            val kName = o.optString("kernel_name", "")
            val url = o.optString("download_url", "")
            if (url.isEmpty()) continue
            val id = canonicalFromKernelName(kName)
            if (out.any { it.getString("id") == id }) continue
            val fileName = runCatching { URL(url).path.substringAfterLast('/') }.getOrDefault("$id.zip")
            out.add(JSONObject().apply {
                put("id", id); put("kernel_name", kName); put("download_url", url)
                put("fileName", fileName); put("version", versionFromName(fileName))
                put("title", title)
            })
        }
        return out
    }

    private fun fallbackCatalog(): ArrayList<JSONObject> {
        val list = ArrayList<JSONObject>()
        defaultKernelUrls.forEach { (id, url) ->
            val kName = when (id) { "mpv" -> "MPV"; "vlc" -> "VLC"; else -> "libVLC" }
            val fn = url.substringAfterLast('/')
            list.add(JSONObject().apply {
                put("id", id); put("kernel_name", kName); put("download_url", url)
                put("fileName", fn); put("version", versionFromName(fn)); put("title", "Windows播放器内核")
            })
        }
        return list
    }

    private fun fetchCatalog(force: Boolean = false): Pair<ArrayList<JSONObject>, Boolean> {
        val now = System.currentTimeMillis()
        val cached = catalogCache
        if (!force && cached != null && now - catalogCacheAt < 300_000) {
            val list = ArrayList<JSONObject>()
            val arr = cached.optJSONArray("items") ?: JSONArray()
            for (i in 0 until arr.length()) (arr.opt(i) as? JSONObject)?.let { list.add(it) }
            if (list.size >= 3) return Pair(list, true)
        }
        return try {
            val conn = URL(remoteCatalogUrl).openConnection() as HttpURLConnection
            conn.connectTimeout = 8000; conn.readTimeout = 8000
            conn.setRequestProperty("Cache-Control", "no-cache")
            conn.setRequestProperty("User-Agent", "UMoviePlayer/1.0")
            try {
                if (conn.responseCode !in 200..299) throw IOException("HTTP ${conn.responseCode}")
                val text = conn.inputStream.bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
                val parsed = parseRemoteCatalog(JSONObject(text))
                if (parsed.size < 3) throw IOException("内核 JSON 列表不完整")
                catalogCache = JSONObject().put("title", parsed.firstOrNull()?.optString("title") ?: "Windows播放器内核").put("items", JSONArray().apply { parsed.forEach { put(it) } })
                catalogCacheAt = System.currentTimeMillis(); catalogError = ""
                Pair(parsed, true)
            } finally { conn.disconnect() }
        } catch (e: Throwable) {
            catalogError = e.message ?: "获取内核 JSON 失败"
            val c = catalogCache
            if (c != null) {
                val arr = c.optJSONArray("items") ?: JSONArray()
                val list = ArrayList<JSONObject>()
                for (i in 0 until arr.length()) (arr.opt(i) as? JSONObject)?.let { list.add(it) }
                if (list.isNotEmpty()) return Pair(list, true)
            }
            Pair(fallbackCatalog(), false)
        }
    }

    private class DlTask(val id: String, val url: String) {
        @Volatile var status: String = "connecting"
        @Volatile var bytes: Long = 0L
        @Volatile var total: Long = 0L
        @Volatile var speedBps: Double = 0.0
        @Volatile var error: String = ""
        @Volatile var activeConn: HttpURLConnection? = null
        val pauseFlag = AtomicBoolean(false)
        val cancelFlag = AtomicBoolean(false)
        @Volatile var worker: Thread? = null

        fun toJson(): JSONObject = JSONObject()
            .put("id", id).put("status", status).put("bytes", bytes).put("total", total)
            .put("speed", speedBps).put("error", error).put("url", url)
    }

    private val dlTasks = ConcurrentHashMap<String, DlTask>()
    private val dlPool = Executors.newCachedThreadPool { r -> Thread(r, "win-kernel-dl").apply { isDaemon = true } }
    private val dlTmpDir: File get() = File(kernelsRoot, ".tmp").apply { mkdirs() }

    private fun partFileFor(id: String) = File(dlTmpDir, "$id.zip.part")
    private fun metaFileFor(id: String) = File(dlTmpDir, "$id.meta")

    private fun openHttpWithRedirects(startUrl: String, rangeStart: Long): HttpURLConnection {
        var current = startUrl
        for (hop in 0..6) {
            val conn = URL(current).openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 15000; conn.readTimeout = 20000
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) UMoviePlayer")
            if (rangeStart > 0) conn.setRequestProperty("Range", "bytes=$rangeStart-")
            val code = conn.responseCode
            if (code in intArrayOf(301, 302, 303, 307, 308)) {
                val loc = conn.getHeaderField("Location")
                conn.disconnect()
                if (loc.isNullOrEmpty()) throw IOException("重定向缺少地址")
                current = URL(URL(current), loc).toExternalForm()
                continue
            }
            return conn
        }
        throw IOException("下载链接重定向次数过多")
    }

    private fun downloadTasksJson(): JSONArray {
        val arr = JSONArray()
        val order = listOf("libvlc", "mpv", "vlc")
        for (id in order) {
            val t = dlTasks[id]
            if (t != null) arr.put(t.toJson())
            else {
                val pf = partFileFor(id)
                if (pf.isFile && pf.length() > 0) {
                    arr.put(JSONObject().put("id", id).put("status", "paused").put("bytes", pf.length()).put("total", 0L).put("speed", 0.0).put("resumableDisk", true))
                }
            }
        }
        return arr
    }

    private fun startDownload(id: String, resumeOnly: Boolean = false): JSONObject {
        val canon = normalizeKernel(id)
        if (canon != id && id !in defaultKernelUrls.keys) return err("不支持的内核标识：$id")
        val existing = dlTasks[canon]
        if (existing != null && (existing.status == "downloading" || existing.status == "connecting" || existing.status == "extracting")) {
            return okObj().put("task", existing.toJson())
        }
        if (existing != null && existing.status == "paused" && resumeOnly == false) {
            // Already paused: resume directly
            return resumeDownload(canon)
        }
        val (items, _) = fetchCatalog(false)
        val meta = items.firstOrNull { it.getString("id") == canon }
        val url = meta?.optString("download_url", "")?.takeIf { it.isNotEmpty() } ?: defaultKernelUrls[canon] ?: return err("未找到该内核的下载地址")
        val t = DlTask(canon, url)
        t.bytes = partFileFor(canon).let { if (it.isFile) it.length() else 0L }
        dlTasks[canon] = t
        t.worker = Thread { runDownload(t, meta) }.apply { isDaemon = true; name = "kernel-dl-$canon"; start() }
        return okObj().put("task", t.toJson())
    }

    private fun pauseDownload(id: String): JSONObject {
        val canon = normalizeKernel(id)
        val t = dlTasks[canon]
        if (t == null) {
            val pf = partFileFor(canon)
            return if (pf.isFile && pf.length() > 0) okObj().put("task", JSONObject().put("id", canon).put("status", "paused").put("bytes", pf.length()).put("total", 0).put("speed", 0.0).put("resumableDisk", true))
            else err("当前没有正在下载的内核任务")
        }
        if (t.status == "downloading" || t.status == "connecting") {
            t.pauseFlag.set(true)
            t.speedBps = 0.0
            runCatching { t.activeConn?.disconnect() }
            if (t.status != "extracting") t.status = "paused"
        }
        return okObj().put("task", t.toJson())
    }

    private fun resumeDownload(id: String): JSONObject {
        val canon = normalizeKernel(id)
        val t = dlTasks[canon]
        if (t != null && (t.status == "downloading" || t.status == "connecting" || t.status == "extracting")) return okObj().put("task", t.toJson())
        val (items, _) = fetchCatalog(false)
        val url = t?.url ?: items.firstOrNull { it.getString("id") == canon }?.optString("download_url") ?: defaultKernelUrls[canon] ?: return err("未找到下载地址")
        val nt = DlTask(canon, url)
        nt.bytes = partFileFor(canon).let { if (it.isFile) it.length() else 0L }
        dlTasks[canon] = nt
        nt.worker = Thread { runDownload(nt, items.firstOrNull { it.getString("id") == canon }) }.apply { isDaemon = true; name = "kernel-dl-$canon"; start() }
        return okObj().put("task", nt.toJson())
    }

    private fun cancelDownload(id: String): JSONObject {
        val canon = normalizeKernel(id)
        val t = dlTasks[canon]
        if (t != null) {
            t.cancelFlag.set(true); t.pauseFlag.set(false); t.speedBps = 0.0
            runCatching { t.activeConn?.disconnect() }
            t.status = "cancelled"
        }
        dlTasks.remove(canon)
        runCatching { partFileFor(canon).delete() }
        runCatching { metaFileFor(canon).delete() }
        deletePartEventually(canon)
        return okObj().put("task", JSONObject().put("id", canon).put("status", "cancelled").put("bytes", 0L).put("total", 0L).put("speed", 0.0))
    }

    private fun retryDeleteDir(dir: File) {
        if (!dir.exists()) return
        runCatching { dir.deleteRecursively() }
        if (dir.exists()) {
            val moved = File(dir.parentFile, dir.name + ".old-" + System.currentTimeMillis())
            runCatching { dir.renameTo(moved) }
        }
    }

    private fun runDownload(t: DlTask, meta: JSONObject?) {
        val canon = t.id
        val part = partFileFor(canon)
        val metaF = metaFileFor(canon)
        try {
            kernelsRoot.mkdirs(); dlTmpDir.mkdirs()
            // If partial belongs to another URL, restart cleanly
            if (metaF.isFile && metaF.readText(StandardCharsets.UTF_8).trim() != t.url) {
                runCatching { part.delete() }
            }
            metaF.writeText(t.url, StandardCharsets.UTF_8)

            var netAttempts = 0
            while (true) {
                if (t.cancelFlag.get()) return finishCancelled(t)
                if (t.pauseFlag.get()) return finishPaused(t)
                var conn: HttpURLConnection? = null
                try {
                    val offset = if (part.isFile) part.length() else 0L
                    t.bytes = offset
                    t.status = "connecting"
                    val c = openHttpWithRedirects(t.url, offset)
                    conn = c; t.activeConn = c
                    var code = c.responseCode
                    var startOffset = offset
                    if (code == 200 && offset > 0) {
                        // Server ignored Range -> overwrite from scratch
                        startOffset = 0L
                        t.bytes = 0L
                    } else if (code == 416) {
                        // Partial file already complete
                        c.disconnect(); t.activeConn = null; startOffset = -1L; code = 206
                    }
                    if (startOffset >= 0L && code !in intArrayOf(200, 206)) throw IOException("服务器返回 HTTP $code")

                    var totalLen = t.total
                    if (startOffset >= 0L) {
                        val cr = c.getHeaderField("Content-Range")
                        val m = cr?.let { Regex("bytes\\s+\\d+-(\\d+)/(\\d+)").find(it) }
                        if (m != null) totalLen = m.groupValues[2].toLongOrNull() ?: 0L
                        else if (c.contentLengthLong > 0) totalLen = startOffset + c.contentLengthLong
                    } else {
                        totalLen = part.length(); t.bytes = totalLen
                    }
                    if (totalLen > 0) t.total = totalLen
                    t.status = "downloading"

                    if (startOffset >= 0L) {
                        val raf = RandomAccessFile(part, "rw")
                        try {
                            raf.seek(startOffset)
                            val input = c.inputStream
                            val buf = ByteArray(128 * 1024)
                            var winBytes = 0L
                            var winAt = System.currentTimeMillis()
                            while (true) {
                                if (t.cancelFlag.get()) throw DlCancelledException()
                                if (t.pauseFlag.get()) throw DlPausedException()
                                val n = input.read(buf)
                                if (n < 0) break
                                raf.write(buf, 0, n)
                                t.bytes += n; winBytes += n
                                val now = System.currentTimeMillis()
                                if (now - winAt >= 400) {
                                    val dt = (now - winAt) / 1000.0
                                    val inst = if (dt > 0) winBytes / dt else 0.0
                                    t.speedBps = if (t.speedBps <= 0) inst else (t.speedBps * 0.45 + inst * 0.55)
                                    winBytes = 0L; winAt = now
                                }
                            }
                            raf.fd.sync()
                        } finally { runCatching { raf.close() } }
                    }
                    runCatching { c.disconnect() }; t.activeConn = null
                    if (t.total > 0 && t.bytes < t.total - 4096) throw IOException("文件未下完 (${t.bytes}/${t.total})")
                    netAttempts = 0
                    break
                } catch (ioe: Throwable) {
                    runCatching { conn?.disconnect() }; t.activeConn = null
                    if (t.cancelFlag.get()) throw DlCancelledException()
                    if (t.pauseFlag.get()) throw DlPausedException()
                    netAttempts++
                    if (netAttempts > 5) throw IOException(ioe.message ?: "下载网络错误")
                    t.speedBps = 0.0
                    // Auto-resume from partial after transient failure
                    Thread.sleep(1500)
                }
            }

            t.status = "extracting"; t.speedBps = 0.0
            val stageRoot = File(dlTmpDir, "${canon}-stage-${System.currentTimeMillis()}")
            try {
                extractZipSafely(part, stageRoot)
                val runtimeSrc: File? = when (canon) {
                    "mpv" -> findMpvDllIn(stageRoot)?.parentFile
                    else -> findVlcDirIn(stageRoot)
                }
                if (runtimeSrc == null || !runtimeSrc.isDirectory) throw IOException("压缩包内未找到内核运行文件（libvlc.dll / libmpv-2.dll）")
                val finalDir = File(managedKernelRoot(canon), "runtime-${System.currentTimeMillis()}")
                managedKernelRoot(canon).mkdirs()
                if (!runtimeSrc.renameTo(finalDir)) {
                    runtimeSrc.copyRecursively(finalDir, overwrite = true)
                }
                // Write pointer file for active runtime
                File(managedKernelRoot(canon), "active-dir.txt").writeText(finalDir.absolutePath, StandardCharsets.UTF_8)
                // Clean older runtime folders not in use
                managedKernelRoot(canon).listFiles { f -> f.isDirectory && f.name.startsWith("runtime-") && f.absolutePath != finalDir.absolutePath }
                    ?.forEach { old -> if (!runtimeInUse(old)) retryDeleteDir(old) }
                runCatching { part.delete() }; runCatching { metaF.delete() }
                t.bytes = if (t.total > 0) t.total else t.bytes
                t.total = t.bytes
                t.status = "done"; t.speedBps = 0.0
                logger("Remote kernel $canon installed at ${finalDir.absolutePath}")
            } finally {
                retryDeleteDir(stageRoot)
            }
        } catch (ce: DlCancelledException) {
            finishCancelled(t)
        } catch (pe: DlPausedException) {
            finishPaused(t)
        } catch (t0: Throwable) {
            if (t.cancelFlag.get()) return finishCancelled(t)
            if (t.pauseFlag.get()) return finishPaused(t)
            t.status = "error"; t.error = t0.message ?: "下载或解压失败"; t.speedBps = 0.0
            logger("Remote kernel $canon failed: ${t0.message}")
        }
    }

    private fun finishPaused(t: DlTask) {
        t.status = "paused"; t.speedBps = 0.0
        runCatching { t.activeConn?.disconnect() }; t.activeConn = null
        t.bytes = partFileFor(t.id).let { if (it.isFile) it.length() else t.bytes }
    }

    private class DlCancelledException : IOException("cancelled")
    private class DlPausedException : IOException("paused")

    private fun deletePartEventually(canon: String) {
        Thread {
            for (i in 0 until 24) {
                val pf = partFileFor(canon)
                if (!pf.exists() || runCatching { pf.delete() }.getOrDefault(false)) break
                try { Thread.sleep(150) } catch (_: Throwable) {}
            }
            runCatching { metaFileFor(canon).delete() }
        }.apply { isDaemon = true; name = "kernel-part-clean-$canon"; start() }
    }

    private fun finishCancelled(t: DlTask) {
        t.status = "cancelled"; t.speedBps = 0.0
        runCatching { t.activeConn?.disconnect() }; t.activeConn = null
        runCatching { partFileFor(t.id).delete() }; runCatching { metaFileFor(t.id).delete() }
        deletePartEventually(t.id)
        dlTasks.remove(t.id, t)
    }

    private fun extractZipSafely(zipFile: File, destDir: File) {
        destDir.mkdirs()
        val destCanon = destDir.canonicalPath + File.separator
        val zip = try { ZipFile(zipFile, StandardCharsets.UTF_8) } catch (_: Throwable) { ZipFile(zipFile, Charset.forName("GBK")) }
        zip.use { z ->
            val entries = z.entries()
            while (entries.hasMoreElements()) {
                val e = entries.nextElement()
                val name = e.name.replace('\\', '/')
                if (name.startsWith("/") || name.contains("..")) continue
                val out = File(destDir, name)
                val outCanon = out.canonicalPath
                if (outCanon != destDir.canonicalPath && !outCanon.startsWith(destCanon)) continue
                if (e.isDirectory || name.endsWith("/")) out.mkdirs()
                else {
                    out.parentFile?.mkdirs()
                    z.getInputStream(e).use { inp -> out.outputStream().use { o -> inp.copyTo(o, 128 * 1024) } }
                }
            }
        }
    }

    private fun deleteManagedKernel(id: String): JSONObject {
        val canon = normalizeKernel(id)
        val root = managedKernelRoot(canon)
        if (runtimeInUse(root)) return err("该内核正在播放中，请先切换到其它内核后再删除")
        val active = activeSession
        if (active != null && !active.closed && active.kernelId == canon) return err("该内核正在播放中，请先切换到其它内核后再删除")
        dlTasks.remove(canon)
        runCatching { partFileFor(canon).delete() }; runCatching { metaFileFor(canon).delete() }
        // Remove pointer first so resolution immediately reports not installed, even if Windows locks a dll briefly.
        retryDeleteDir(root)
        val gone = activeManagedDir(canon) == null || (canon != "mpv" && resolveManagedVlcDir(canon == "vlc") == null) || (canon == "mpv" && resolveManagedMpvDll() == null)
        return okObj().put("deleted", true).put("installedRemoved", gone)
    }

    @Synchronized
    fun addExternalKernel(pathStr: String, customName: String = ""): JSONObject {
        val p = pathStr.trim()
        if (p.isEmpty()) return err("路径不能为空")
        val f = File(p)
        if (!f.exists()) return err("路径不存在：$p")
        val engine: String
        val normalizedPath: String
        val detectedDir: File?
        if (f.isFile) {
            val fn = f.name.lowercase()
            if (fn == "libmpv-2.dll") { engine = "mpv"; detectedDir = f.parentFile; normalizedPath = f.absolutePath }
            else if (fn == "libvlc.dll" || fn == "libvlccore.dll") {
                val vd = f.parentFile?.let { findVlcDirIn(it) } ?: return err("该目录缺少 libvlc.dll / libvlccore.dll / plugins 完整结构")
                engine = "libvlc"; detectedDir = vd; normalizedPath = f.absolutePath
            } else return err("请选择 libvlc.dll 或 libmpv-2.dll 文件")
        } else {
            val vd = findVlcDirIn(f)
            val md = findMpvDllIn(f)
            when {
                vd != null -> { engine = "libvlc"; normalizedPath = vd.absolutePath; detectedDir = vd }
                md != null -> { engine = "mpv"; normalizedPath = md.parentFile.absolutePath; detectedDir = md.parentFile }
                else -> return err("所选文件夹中未找到 libvlc.dll（含 plugins）或 libmpv-2.dll")
            }
        }
        val existingList = externalList().toMutableList()
        val dup = existingList.firstOrNull { runCatching { File(it.path).canonicalPath }.getOrDefault(it.path) == runCatching { File(normalizedPath).canonicalPath }.getOrDefault(normalizedPath) }
        if (dup != null) return okObj().put("kernel", JSONObject().put("id", dup.id).put("name", dup.name).put("engine", dup.engine).put("path", dup.path)).put("alreadyExists", true)
        val autoName = if (f.isFile) (detectedDir?.name ?: f.parentFile?.name ?: "外部内核") else f.name
        val finalName = customName.ifBlank { autoName.ifBlank { "外部内核" } }
        val id = "ext_" + java.lang.Long.toString(System.currentTimeMillis(), 36) + "_" + (100..999).random()
        val ek = ExternalKernel(id, finalName, engine, normalizedPath)
        existingList.add(ek)
        saveExternal(existingList)
        return okObj().put("kernel", JSONObject().put("id", ek.id).put("name", ek.name).put("engine", ek.engine).put("path", ek.path))
    }

    private fun removeExternalKernel(id: String): JSONObject {
        if (activeSession != null && !activeSession!!.closed && activeSession!!.kernelId == id) return err("该外部内核正在播放中，请先切换内核再移除")
        val list = externalList().toMutableList()
        val removed = list.removeAll { it.id == id }
        if (!removed) return err("外部内核不存在或已移除")
        saveExternal(list)
        return okObj().put("removed", true)
    }

    /* ---------------- Public bridge entry ---------------- */

    fun handle(method: String, p: JSONObject): JSONObject {
        if (closed && method != "winPlayer.engines") return err("原生播放器桥接已关闭")
        return try {
            when (method) {
                "winPlayer.engines" -> okObj().put("kernels", engineStatus()).put("downloads", downloadTasksJson())
                "winPlayer.open" -> openSession(p)
                "winPlayer.status" -> statusResult(p.optLong("session", 0))
                "winPlayer.close" -> { closeRequested(p.optLong("session", 0)); okObj() }
                "winPlayer.command" -> {
                    val r = command(p.optLong("session", 0), p.optString("action", ""), p)
                    if (r.optBoolean("ok", true)) r else r
                }
                "winPlayer.downloads" -> okObj().put("tasks", downloadTasksJson())
                "winPlayer.refreshCatalog" -> {
                    val (items, fromNet) = fetchCatalog(true)
                    okObj().put("fromNetwork", fromNet).put("catalogError", catalogError).put("remote", JSONArray().apply { items.forEach { put(it) } }).put("kernels", engineStatus())
                }
                "winPlayer.downloadKernel" -> startDownload(p.optString("id", ""), p.optBoolean("resumeOnly", false))
                "winPlayer.pauseKernelDownload" -> pauseDownload(p.optString("id", ""))
                "winPlayer.resumeKernelDownload" -> resumeDownload(p.optString("id", ""))
                "winPlayer.cancelKernelDownload" -> cancelDownload(p.optString("id", ""))
                "winPlayer.deleteKernel" -> deleteManagedKernel(p.optString("id", ""))
                "winPlayer.addExternalKernel" -> addExternalKernel(p.optString("path", ""), p.optString("name", ""))
                "winPlayer.removeExternalKernel" -> removeExternalKernel(p.optString("id", ""))
                else -> err("未知原生播放器方法：$method")
            }
        } catch (t: Throwable) {
            logger("WinNativePlayer error [$method]: ${t.message}")
            err(t.message ?: "原生内核调用失败")
        }
    }

    private fun okObj() = JSONObject().put("ok", true)
    private fun err(msg: String) = JSONObject().put("ok", false).put("error", msg)
    private fun JSONObject.putAllSafe(other: JSONObject): JSONObject {
        val keys = other.keys()
        while (keys.hasNext()) { val k = keys.next(); put(k, other.get(k)) }
        return this
    }

    private fun engineStatus(): JSONArray {
        val arr = JSONArray()
        val (items, fromNet) = fetchCatalog(false)
        val libDir = resolveManagedVlcDir(false)
        val mpvDll = resolveManagedMpvDll()
        val vlcDir = resolveManagedVlcDir(true)
        for (id in listOf("libvlc", "mpv", "vlc")) {
            val meta = items.firstOrNull { it.optString("id") == id }
            val kName = meta?.optString("kernel_name") ?: when (id) { "mpv" -> "MPV"; "vlc" -> "VLC"; else -> "libVLC" }
            val dlUrl = meta?.optString("download_url") ?: defaultKernelUrls[id].orEmpty()
            val ver = meta?.optString("version").orEmpty().ifBlank { versionFromName(dlUrl.substringAfterLast('/')) }
            val fn = meta?.optString("fileName") ?: dlUrl.substringAfterLast('/')
            val downloaded = when (id) { "mpv" -> mpvDll != null; "vlc" -> vlcDir != null; else -> libDir != null }
            val rPath = when (id) { "mpv" -> mpvDll?.parentFile?.absolutePath; "vlc" -> vlcDir?.absolutePath; else -> libDir?.absolutePath }.orEmpty()
            val desc = when (id) {
                "mpv" -> "FFmpeg 高性能解码内核 · 支持精细倍速与音频调节"
                "vlc" -> "完整官方 VLC 运行时 · 协议栈全面、复杂片源兼容"
                else -> "轻量官方 libVLC 解码内核 · 起播快、内存占用低"
            }
            arr.put(JSONObject().apply {
                put("id", id); put("name", kName); put("shortName", kName); put("kernelName", kName)
                put("downloaded", downloaded); put("available", downloaded); put("installed", downloaded)
                put("source", if (downloaded) "已下载安装（远程内核包）" else "未下载 · 点击可从远程下载")
                put("detail", desc); put("runtimePath", rPath)
                put("version", ver); put("fileName", fn); put("downloadUrl", dlUrl)
                put("packageSizeText", "zip 压缩包"); put("external", false); put("busy", false)
            })
        }
        externalList().forEach { e ->
            val ready = if (e.engine == "mpv") externalMpvDll(e) != null else externalVlcDir(e) != null
            arr.put(JSONObject().apply {
                put("id", e.id); put("name", e.name); put("shortName", e.name)
                put("kernelName", if (e.engine == "mpv") "mpv" else "libVLC")
                put("engine", e.engine); put("downloaded", ready); put("available", ready); put("installed", ready)
                put("source", "外部内核 · ${if (e.engine == "mpv") "libmpv" else "libVLC"}")
                put("detail", e.path); put("path", e.path); put("runtimePath", e.path)
                put("external", true); put("busy", false)
            })
        }
        return arr
    }

    /* ---------------- Session management ---------------- */

    private abstract inner class BaseSession(val id: Long, val kernel: String, val channel: FrameChannel) {
        var kernelId: String = kernel
        var token: String = UUID.randomUUID().toString().replace("-", "")
        @Volatile var closed = false
        @Volatile var width = 0
        @Volatile var height = 0
        @Volatile var positionSec = 0.0
        @Volatile var durationSec = 0.0
        @Volatile var playing = false
        @Volatile var paused = false
        @Volatile var buffering = true
        @Volatile var ended = false
        @Volatile var errorText = ""
        @Volatile var live = false
        @Volatile var rate = 1f
        @Volatile var volume = 0.8f
        @Volatile var aspect = "contain"
        @Volatile var framesPushed = 0L
        @Volatile var firstFrameAt = 0L
        @Volatile protected var lastPosForStall = 0.0
        @Volatile protected var lastFramesForStall = 0L
        @Volatile protected var lastPosChangeAt = System.currentTimeMillis()
        @Volatile protected var seekGraceUntil = 0L

        protected fun evalBuffering(rawBuf: Boolean): Boolean {
            val now = System.currentTimeMillis()
            // Only real playback-position progress counts; repeated frame pushes while network stalls must not reset stall timer.
            if (Math.abs(positionSec - lastPosForStall) > 0.05) {
                lastPosForStall = positionSec; lastFramesForStall = framesPushed; lastPosChangeAt = now
            }
            val nearEnd = durationSec > 1.0 && (durationSec - positionSec) < 1.5
            val stalled = !paused && !ended && !nearEnd && now >= seekGraceUntil && firstFrameAt > 0L && now - lastPosChangeAt > 900L
            val initialBuf = firstFrameAt == 0L && !paused
            buffering = rawBuf || stalled || initialBuf
            return buffering
        }
        @Volatile protected var lastPreview: Triple<Int, Int, Pair<ByteArray, Boolean>>? = null
        val createdAt = System.currentTimeMillis()

        abstract fun open(p: JSONObject): JSONObject
        abstract fun command(action: String, p: JSONObject): JSONObject
        abstract fun status(): JSONObject
        abstract fun closeSession()

        protected fun pushPixels(w: Int, h: Int, bytes: ByteArray, bgrInput: Boolean) {
            if (closed || w <= 0 || h <= 0 || bytes.size < w * h * 4) return
            channel.publish(w, h, bytes)
            framesPushed++
            if (firstFrameAt == 0L) firstFrameAt = System.currentTimeMillis()
            // Throttle preview snapshot copy to once every 250ms.
            val now = System.currentTimeMillis()
            val prev = lastPreview
            if (prev == null || now - lastPreviewStamp > 250) {
                lastPreviewStamp = now
                lastPreview = Triple(w, h, Pair(bytes.copyOf(w * h * 4), bgrInput))
            }
        }
        @Volatile private var lastPreviewStamp = 0L

        protected fun previewJpeg(): JSONObject {
            val cur = lastPreview ?: return okObj()
            val (w, h, pair) = cur
            val (bytes, bgr) = pair
            if (w <= 0 || h <= 0 || bytes.size < w * h * 4) return okObj()
            val tw = 224; val th = 126
            val img = BufferedImage(tw, th, BufferedImage.TYPE_INT_RGB)
            for (y in 0 until th) {
                val sy = (y * h / th).coerceIn(0, h - 1)
                for (x in 0 until tw) {
                    val sx = (x * w / tw).coerceIn(0, w - 1)
                    val o = (sy * w + sx) * 4
                    val c0 = bytes[o].toInt() and 255
                    val g = bytes[o + 1].toInt() and 255
                    val c2 = bytes[o + 2].toInt() and 255
                    val r = if (bgr) c2 else c0
                    val b = if (bgr) c0 else c2
                    img.setRGB(x, y, (r shl 16) or (g shl 8) or b)
                }
            }
            val out = ByteArrayOutputStream()
            ImageIO.write(img, "jpg", out)
            return okObj().put("jpeg", Base64.getEncoder().encodeToString(out.toByteArray()))
        }

        protected fun baseStatus(): JSONObject {
            val isBuf = evalBuffering(buffering)
            return JSONObject()
            .put("ok", true)
            .put("session", id).put("kernel", kernelId)
            .put("position", positionSec.coerceAtLeast(0.0))
            .put("duration", if (live) 0.0 else durationSec.coerceAtLeast(0.0))
            .put("paused", paused).put("playing", playing && !ended)
            .put("live", live)
            .put("buffering", isBuf)
            .put("buffered", if (durationSec > 0) (positionSec.coerceAtLeast(0.0) + 2.0).coerceAtMost(durationSec) else 0.0)
            .put("width", width).put("height", height)
            .put("rate", rate.toDouble()).put("aspect", aspect)
            .put("frames", framesPushed)
            .put("state", when {
                errorText.isNotEmpty() -> 1
                ended -> 4
                isBuf -> 2
                else -> 3
            })
            .apply { if (errorText.isNotEmpty()) put("error", errorText) }
        }
    }

    private fun openSession(p: JSONObject): JSONObject = synchronized(lifecycleLock) {
        val reqKernel = p.optString("kernel", "libvlc").trim().ifBlank { "libvlc" }
        val url = p.optString("url", "").trim()
        if (url.isEmpty()) return err("播放地址为空")
        runCatching { MpvBridge.stop() }
        closeCurrentInternal()
        if (!ensureFrameServer()) return err("本地帧流服务启动失败")

        var engineKind = "libvlc"
        var vDir: File? = null
        var mDll: File? = null
        if (reqKernel.startsWith("ext_")) {
            val ext = externalEntryById(reqKernel) ?: return err("外部内核不存在或已移除")
            engineKind = if (ext.engine == "mpv") "mpv" else ext.engine
            if (engineKind == "mpv") { mDll = externalMpvDll(ext); if (mDll == null) return err("外部 mpv 内核缺少 libmpv-2.dll") }
            else { vDir = externalVlcDir(ext); if (vDir == null) return err("外部内核目录缺少 libvlc.dll / plugins 运行文件") }
        } else {
            engineKind = normalizeKernel(reqKernel)
            if (engineKind == "mpv") { mDll = resolveManagedMpvDll(); if (mDll == null) return err("MPV 内核尚未下载，请先从远程下载").put("code", "kernel_missing") }
            else { vDir = resolveManagedVlcDir(engineKind == "vlc"); if (vDir == null) return err("所选内核尚未下载，请先从远程下载").put("code", "kernel_missing") }
        }

        val ch = FrameChannel()
        val id = System.nanoTime()
        val s: BaseSession = if (engineKind == "mpv") MpvCanvasSession(id, ch).apply { mpvDllOverride = mDll } else VlcCanvasSession(id, ch, engineKind, vDir)
        s.kernelId = reqKernel
        s.token = UUID.randomUUID().toString().replace("-", "")
        s.volume = p.optDouble("volume", 0.8).coerceIn(0.0, 1.0).toFloat()
        s.rate = p.optDouble("speed", 1.0).toFloat()
        s.aspect = p.optString("aspect", "contain")
        s.live = p.optBoolean("live", false)

        sessions[id] = s
        channelTokens[s.token] = s
        try {
            val openResult = s.open(p)
            if (!openResult.optBoolean("ok")) {
                cleanupSessionNow(s)
                return err(openResult.optString("error", "内核启动失败"))
            }
            activeSession = s
            val port = frameServer?.listeningPort ?: 0
            return okObj()
                .put("session", id)
                .put("kernel", reqKernel)
                .put("engine", engineKind)
                .put("streamUrl", "http://127.0.0.1:$port/frame/${s.token}")
                .put("pixelFormat", if (engineKind == "mpv") "rgba" else "bgra")
                .put("width", s.width).put("height", s.height)
        } catch (t: Throwable) {
            cleanupSessionNow(s)
            return err(t.message ?: "原生内核打开失败")
        }
    }

    private fun cleanupSessionNow(s: BaseSession) {
        if (activeSession?.id == s.id) activeSession = null
        sessions.remove(s.id)
        channelTokens.remove(s.token)
        s.channel.closeChannel()
        closeExecutor.execute { runCatching { s.closeSession() } }
    }

    private fun normalizeKernel(id: String): String = when (id.lowercase()) {
        "mpv", "libmpv" -> "mpv"
        "vlc", "vlc-full" -> "vlc"
        else -> "libvlc"
    }

    private fun statusResult(sessionId: Long): JSONObject {
        val s = (if (sessionId != 0L) sessions[sessionId] else activeSession)
            ?: return err("当前没有正在运行的原生内核会话")
        return s.status()
    }

    private fun closeRequested(sessionId: Long) {
        if (sessionId != 0L) {
            val s = sessions[sessionId]
            if (s != null) cleanupSessionNow(s)
            else if (activeSession?.id == sessionId) activeSession = null
        } else closeCurrentInternal()
    }

    private fun closeCurrentInternal() {
        val prev = activeSession
        activeSession = null
        if (prev != null) {
            sessions.remove(prev.id)
            prev.channel.closeChannel()
            // Already on a background nativeCorePool thread: release previous player before opening the next
            // so two native decoders never output audio or compete for CPU concurrently.
            runCatching { prev.closeSession() }
        }
        channelTokens.entries.removeIf { sessions[it.value.id] == null }
    }

    private fun command(sessionId: Long, action: String, p: JSONObject): JSONObject {
        val s = (if (sessionId != 0L) sessions[sessionId] else activeSession)
            ?: return if (action == "close" || action == "layout") okObj() else err("原生会话不存在")
        return s.command(action, p)
    }

    fun closeAll() {
        closed = true
        dlTasks.values.forEach { if (it.status == "downloading" || it.status == "connecting") { it.pauseFlag.set(true); runCatching { it.activeConn?.disconnect() } } }
        sessions.values.toList().forEach { s ->
            channelTokens.remove(s.token)
            s.channel.closeChannel()
            runCatching { s.closeSession() }
        }
        sessions.clear(); channelTokens.clear(); activeSession = null
        runCatching { frameServer?.stop() }
        frameServer = null
    }

    /* ---------------- libVLC session (libVLC & VLC kernels) ---------------- */

    private inner class VlcCanvasSession(
        id: Long,
        channel: FrameChannel,
        kernel: String,
        private val runtimeDir: File?
    ) : BaseSession(id, kernel, channel) {
        private var api: LibVlcApi? = null
        private var inst: Pointer? = null
        private var media: Pointer? = null
        private var mp: Pointer? = null
        private var lockCb: LockCb? = null
        private var unlockCb: UnLockCb? = null
        private var dispCb: DispCb? = null
        private var pendingStartMs = -1L
        private var playReadyAt = 0L
        private var seekHoldUntil = 0L
        private var seekTargetSec = 0.0
        private var srcW = 0
        private var srcH = 0
        private var outW = 0
        private var outH = 0
        private var scratchIn: ByteArray? = null
        private var scratchOut: ByteArray? = null
        private var xMap: IntArray? = null
        private var fmtCb: FmtCb? = null
        private var frameMem: Memory? = null
        private var equalizerPtr: Pointer? = null
        @Volatile private var desiredRate: Float = 1f

        fun runtimePath(): File? = runtimeDir

        override fun open(p: JSONObject): JSONObject {
            val dir = runtimeDir ?: return err("未找到 libVLC 运行目录，请先下载播放内核")
            val vlc = loadVlcApi(dir)
            api = vlc
            val opts = if (kernel == "vlc") {
                arrayOf("--no-video-title-show", "--no-osd", "--no-spu", "--vout=vmem", "--http-reconnect")
            } else {
                arrayOf("--no-plugins-cache", "--no-video-title-show", "--no-osd", "--no-spu", "--vout=vmem")
            }
            val instance = vlc.libvlc_new(opts.size, opts) ?: return err("libvlc_new 初始化失败")
            inst = instance

            val url = p.optString("url", "").trim()
            val m = when {
                Regex("^[a-zA-Z]:[\\\\/]").containsMatchIn(url) || url.startsWith("\\\\") -> vlc.libvlc_media_new_path(instance, url)
                url.startsWith("file:", true) -> {
                    val f = runCatching { File(URI(url)) }.getOrNull()
                    if (f != null) vlc.libvlc_media_new_path(instance, f.absolutePath) else vlc.libvlc_media_new_location(instance, url)
                }
                else -> vlc.libvlc_media_new_location(instance, url)
            } ?: return err("无法创建媒体对象")

            val ua = p.optString("userAgent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36")
            val ref = p.optString("referer", "")
            if (ua.isNotEmpty()) {
                vlc.libvlc_media_add_option(m, ":user-agent=$ua")
                vlc.libvlc_media_add_option(m, ":http-user-agent=$ua")
            }
            if (ref.isNotEmpty()) {
                vlc.libvlc_media_add_option(m, ":http-referrer=$ref")
                vlc.libvlc_media_add_option(m, ":http-referer=$ref")
            }
            val hwMode = p.optString("decoder", "auto")
            // CPU RV32 conversion via vmem is reliable for software decoding; explicit hardware uses DXVA2.
            vlc.libvlc_media_add_option(m, ":avcodec-hw=" + if (hwMode == "hardware") "dxva2" else "none")
            val liveFlag = p.optBoolean("live", false)
            vlc.libvlc_media_add_option(m, ":network-caching=" + if (liveFlag) "1200" else "2000")
            vlc.libvlc_media_add_option(m, ":file-caching=1000")
            val startSec = p.optDouble("positionSec", 0.0)
            pendingStartMs = if (startSec > 0.3 && !liveFlag) (startSec * 1000.0).toLong() else -1L

            val player = vlc.libvlc_media_player_new_from_media(m) ?: run {
                vlc.libvlc_media_release(m); return err("无法创建 libVLC 播放器")
            }
            media = m; mp = player

            lockCb = object : LockCb {
                override fun invoke(opaque: Pointer?, planes: Pointer?) {
                    val chosen = frameMem
                    if (chosen != null && planes != null) planes.setPointer(0, chosen)
                }
            }
            unlockCb = object : UnLockCb {
                override fun invoke(opaque: Pointer?, picture: Pointer?) {}
            }
            dispCb = object : DispCb {
                override fun invoke(opaque: Pointer?, picture: Pointer?) {
                    try {
                        if (closed) return
                        val mem = frameMem ?: return
                        val sw = srcW; val sh = srcH; val tw = outW; val th = outH
                        if (sw <= 0 || sh <= 0 || tw <= 0 || th <= 0) return
                        val sIn = scratchIn ?: return
                        val sOut = scratchOut ?: return
                        if (sIn.size < sw * sh * 4 || sOut.size < tw * th * 4) return
                        mem.read(0, sIn, 0, sw * sh * 4)
                        if (sw == tw && sh == th) {
                            System.arraycopy(sIn, 0, sOut, 0, tw * th * 4)
                        } else {
                            val xMap = xMap ?: return
                            // xMap maps each destination x to source byte offset within a row.
                            var dp = 0
                            for (y in 0 until th) {
                                val sy = (y.toLong() * sh.toLong() / th.toLong()).toInt()
                                val rowBase = sy * sw * 4
                                var xp = rowBase
                                for (x in 0 until tw) {
                                    sOut[dp] = sIn[xp]
                                    sOut[dp + 1] = sIn[xp + 1]
                                    sOut[dp + 2] = sIn[xp + 2]
                                    sOut[dp + 3] = -1
                                    dp += 4
                                    xp = rowBase + xMap[x]
                                }
                            }
                        }
                        pushPixels(tw, th, sOut, true)
                    } catch (_: Throwable) {}
                }
            }
            fmtCb = object : FmtCb {
                override fun invoke(opaque: Pointer?, chroma: Pointer?, wPtr: Pointer?, hPtr: Pointer?, pitches: Pointer?, lines: Pointer?): Int {
                    return try {
                        if (wPtr == null || hPtr == null || pitches == null || lines == null) return 0
                        val sw = wPtr.getInt(0).coerceAtLeast(16)
                        val sh = hPtr.getInt(0).coerceAtLeast(16)
                        val maxPixels = 1280.0 * 720.0
                        val scale = Math.min(1.0, Math.sqrt(maxPixels / (sw.toDouble() * sh.toDouble())))
                        val ow = Math.max(16.0, Math.floor(sw * scale / 2.0) * 2.0).toInt()
                        val oh = Math.max(16.0, Math.floor(sh * scale / 2.0) * 2.0).toInt()
                        // Never shrink vmem's declared dimensions: changing width/height forces a vmem scaler
                        // converter that fails on HEVC/network inputs. Keep source w/h and downsample in dispCb.
                        val need = (sw.toLong() * sh.toLong() * 4L + 64L)
                        val old = frameMem
                        if (old == null || old.size() < need) {
                            frameMem = Memory(need)
                        }
                        if (scratchIn == null || scratchIn!!.size < sw * sh * 4) scratchIn = ByteArray(sw * sh * 4)
                        if (scratchOut == null || scratchOut!!.size < ow * oh * 4) scratchOut = ByteArray(ow * oh * 4)
                        if (srcW != sw || outW != ow) {
                            xMap = IntArray(ow) { x -> (x.toLong() * sw.toLong() / ow.toLong()).toInt() * 4 }
                        }
                        srcW = sw; srcH = sh; outW = ow; outH = oh
                        width = ow; height = oh
                        if (chroma != null) {
                            chroma.setByte(0, 'R'.code.toByte()); chroma.setByte(1, 'V'.code.toByte())
                            chroma.setByte(2, '3'.code.toByte()); chroma.setByte(3, '2'.code.toByte())
                        }
                        pitches.setInt(0, sw * 4); lines.setInt(0, sh)
                        1
                    } catch (_: Throwable) { 0 }
                }
            }
            vlc.libvlc_video_set_format_callbacks(player, fmtCb, null)
            vlc.libvlc_video_set_callbacks(player, lockCb, unlockCb, dispCb, null)
            vlc.libvlc_audio_set_volume(player, (volume * 100).toInt().coerceIn(0, 100))
            desiredRate = rate
            val rc = vlc.libvlc_media_player_play(player)
            if (rc != 0) return err("libVLC 无法开始播放（代码 $rc）")
            paused = false; buffering = true
            return okObj().put("width", width).put("height", height)
        }

        override fun command(action: String, p: JSONObject): JSONObject {
            val vlc = api ?: return err("libVLC 未加载")
            val player = mp ?: return if (action == "close") okObj() else err("libVLC 会话已关闭")
            return try {
                when (action) {
                    "play" -> { vlc.libvlc_media_player_play(player); paused = false; ended = false; okObj() }
                    "pause" -> { vlc.libvlc_media_player_set_pause(player, 1); paused = true; playing = false; okObj() }
                    "toggle" -> { val tp = !paused; vlc.libvlc_media_player_set_pause(player, if (tp) 1 else 0); paused = tp; okObj() }
                    "seek" -> {
                        val sec = p.optDouble("value", positionSec).coerceAtLeast(0.0)
                        vlc.libvlc_media_player_set_time(player, (sec * 1000).toLong())
                        positionSec = sec; seekTargetSec = sec; seekHoldUntil = System.currentTimeMillis() + 700
                        seekGraceUntil = System.currentTimeMillis() + 1500; lastPosForStall = sec; lastPosChangeAt = System.currentTimeMillis()
                        ended = false; okObj()
                    }
                    "speed" -> {
                        val r = p.optDouble("value", 1.0).toFloat().coerceIn(0.25f, 4f)
                        desiredRate = r; rate = r
                        vlc.libvlc_media_player_set_rate(player, r)
                        okObj()
                    }
                    "volume" -> {
                        val v = p.optDouble("value", 0.8).coerceIn(0.0, 1.0).toFloat()
                        volume = v; vlc.libvlc_audio_set_volume(player, (v * 100).toInt()); okObj()
                    }
                    "aspect" -> { aspect = p.optString("value", aspect); okObj() }
                    "layout", "decoder" -> okObj()
                    "effects" -> { applyEffects(vlc, player, p.optJSONObject("values") ?: JSONObject()); okObj() }
                    "preview" -> previewJpeg()
                    else -> okObj()
                }
            } catch (_: Throwable) { okObj() }
        }

        private var lastEqSig = ""
        private fun applyEffects(vlc: LibVlcApi, player: Pointer, values: JSONObject) {
            val preset = values.optString("audioPreset", "off")
            val strength = values.optDouble("audioStrength", 50.0) / 100.0
            val bass = values.optDouble("audioBass", 0.0).toFloat()
            val voice = values.optDouble("audioVoice", 0.0).toFloat()
            val treble = values.optDouble("audioTreble", 0.0).toFloat()
            val gain = values.optDouble("audioGain", 0.0).toFloat()
            val sig = listOf(preset, strength, bass, voice, treble, gain).joinToString("|")
            if (sig == lastEqSig) return
            lastEqSig = sig
            runCatching {
                if (preset == "off" && bass == 0f && voice == 0f && treble == 0f && gain == 0f) {
                    vlc.libvlc_media_player_set_equalizer(player, null)
                    equalizerPtr?.let { vlc.libvlc_audio_equalizer_release(it) }
                    equalizerPtr = null
                    return
                }
                val eq = equalizerPtr ?: vlc.libvlc_audio_equalizer_new()?.also { equalizerPtr = it } ?: return
                val presetBoost = when (preset) { "bass" -> 5f * strength.toFloat(); "cinema" -> 2f * strength.toFloat(); "night" -> -3f * strength.toFloat(); else -> 0f }
                val amps = FloatArray(10)
                amps[0] = bass * 0.7f + presetBoost; amps[1] = bass + presetBoost * 0.6f
                amps[2] = bass * 0.3f - if (preset == "voice") 2f * strength.toFloat() else 0f
                amps[3] = voice * 0.3f
                amps[4] = voice + if (preset == "voice") 4f * strength.toFloat() else 0f
                amps[5] = voice + if (preset == "voice") 3f * strength.toFloat() else 0f
                amps[6] = treble * 0.8f
                amps[7] = treble + (if (preset == "cinema") 3f * strength.toFloat() else 0f)
                amps[8] = treble; amps[9] = treble * 0.6f
                for (i in 0 until 10) vlc.libvlc_audio_equalizer_set_amp_at_index(eq, amps[i].coerceIn(-15f, 15f), i)
                vlc.libvlc_audio_equalizer_set_preamp(eq, gain.coerceIn(-10f, 10f))
                vlc.libvlc_media_player_set_equalizer(player, eq)
            }
        }

        override fun status(): JSONObject {
            val vlc = api; val player = mp
            if (vlc != null && player != null) {
                try {
                    val lenMs = vlc.libvlc_media_player_get_length(player)
                    if (lenMs > 0) durationSec = lenMs / 1000.0
                    val tMs = vlc.libvlc_media_player_get_time(player)
                    if (System.currentTimeMillis() < seekHoldUntil) {
                        positionSec = seekTargetSec
                    } else if (tMs >= 0) {
                        positionSec = tMs / 1000.0
                    }
                    val st = vlc.libvlc_media_player_get_state(player)
                    val isPlaying = vlc.libvlc_media_player_is_playing(player) == 1
                    playing = isPlaying && !paused
                    if (st == 6) { ended = true; playing = false; paused = true } else if (st == 3) ended = false
                    val rawVlcBuf = (st == 1 || st == 2)
                    if (System.currentTimeMillis() < seekHoldUntil) seekGraceUntil = maxOf(seekGraceUntil, seekHoldUntil)
                    buffering = rawVlcBuf
                    if (st == 7 && framesPushed < 2 && System.currentTimeMillis() - createdAt > 5000) {
                        val msg = inst?.let { vlc.libvlc_errmsg(it) }.orEmpty().ifBlank { "libVLC 播放出错" }
                        errorText = msg
                    }
                    if (st == 3) {
                        val nowMs = System.currentTimeMillis()
                        if (playReadyAt == 0L) playReadyAt = nowMs
                        val sinceReady = nowMs - playReadyAt
                        if (pendingStartMs >= 0L && ((framesPushed >= 1 && sinceReady > 150) || sinceReady > 1200)) {
                            val targetMs = pendingStartMs
                            pendingStartMs = -1L
                            runCatching { vlc.libvlc_media_player_set_time(player, targetMs) }
                            seekTargetSec = targetMs / 1000.0
                            positionSec = seekTargetSec
                            seekHoldUntil = nowMs + 900
                        }
                    }
                    if (isPlaying && Math.abs(vlc.libvlc_media_player_get_rate(player) - desiredRate) > 0.01f) {
                        vlc.libvlc_media_player_set_rate(player, desiredRate)
                    }
                } catch (_: Throwable) {}
            }
            return baseStatus()
        }

        override fun closeSession() {
            if (closed) return
            closed = true
            playing = false; paused = true
            channel.closeChannel()
            val vlc = api; val player = mp
            mp = null
            runCatching {
                if (vlc != null && player != null) {
                    vlc.libvlc_video_set_callbacks(player, null, null, null, null)
                    vlc.libvlc_video_set_format_callbacks(player, null, null)
                    vlc.libvlc_media_player_stop(player)
                    vlc.libvlc_media_player_release(player)
                }
            }
            runCatching { media?.let { vlc?.libvlc_media_release(it) } }
            media = null
            runCatching { inst?.let { vlc?.libvlc_release(it) } }
            inst = null
            equalizerPtr?.let { eq -> runCatching { vlc?.libvlc_audio_equalizer_release(eq) } }
            equalizerPtr = null
            frameMem = null
            lockCb = null; unlockCb = null; dispCb = null; fmtCb = null
        }
    }

    /* ---------------- libmpv session (mpv kernel) ---------------- */

    private inner class MpvCanvasSession(
        id: Long,
        channel: FrameChannel
    ) : BaseSession(id, "mpv", channel) {
        private var api: MpvApi? = null
        private var handle: Pointer? = null
        private var renderCtx: Pointer? = null
        private var updCb: UpdCb? = null
        @Volatile private var renderRunning = false
        private var mpDllLoaded: File? = null
        var mpvDllOverride: File? = null
        fun dllDirPath(): File? = mpDllLoaded?.parentFile
        fun runtimePath(): File? = null
        private var renderThread: Thread? = null
        private var eventThread: Thread? = null
        private var dimThread: Thread? = null
        @Volatile private var targetW = 640
        @Volatile private var targetH = 360
        private val dirty = AtomicBoolean(true)
        private val updateLock = Object()
        @Volatile private var eofReached = false

        private fun mpDouble(m: MpvApi, h: Pointer, name: String): Double {
            val mem = Memory(8)
            return if (m.mpv_get_property(h, name, 5, mem) == 0) mem.getDouble(0) else -1.0
        }
        private fun mpLong(m: MpvApi, h: Pointer, name: String): Long {
            val mem = Memory(8)
            return if (m.mpv_get_property(h, name, 4, mem) == 0) mem.getLong(0) else -1L
        }
        private fun mpFlag(m: MpvApi, h: Pointer, name: String): Boolean {
            val mem = Memory(8)
            return m.mpv_get_property(h, name, 3, mem) == 0 && mem.getInt(0) != 0
        }

        private fun renderParams(entries: List<Pair<Int, Any?>>): Pair<Memory, List<Memory>> {
            val keep = ArrayList<Memory>()
            val arr = Memory((entries.size + 1L) * 16L); arr.clear()
            var i = 0
            for ((type, value) in entries) {
                var data: Pointer? = null
                when (value) {
                    is String -> {
                        val b = (value + "\u0000").toByteArray(StandardCharsets.UTF_8)
                        val mem = Memory(b.size.toLong()); mem.write(0, b, 0, b.size); keep.add(mem); data = mem
                    }
                    is IntArray -> {
                        val mem = Memory(8); mem.setInt(0, value[0]); mem.setInt(4, if (value.size > 1) value[1] else 0)
                        keep.add(mem); data = mem
                    }
                    is Long -> {
                        val mem = Memory(8); mem.setLong(0, value); keep.add(mem); data = mem
                    }
                    is Pointer -> data = value
                }
                arr.setInt(i * 16L, type)
                arr.setPointer(i * 16L + 8, data)
                i++
            }
            arr.setInt(i * 16L, 0)
            arr.setPointer(i * 16L + 8, null)
            return Pair(arr, keep)
        }

        override fun open(p: JSONObject): JSONObject {
            val dll = mpvDllOverride ?: resolveManagedMpvDll() ?: return err("MPV 内核尚未下载，请先从远程下载")
            mpDllLoaded = dll
            val m = loadMpvApi(dll)
            api = m
            val h = m.mpv_create() ?: return err("mpv_create 失败")
            handle = h
            val hwdec = when (p.optString("decoder", "auto")) {
                "software" -> "no"
                "hardware" -> "auto-copy"
                else -> "auto-safe"
            }
            val opts = mapOf(
                "vo" to "libmpv", "config" to "no", "terminal" to "no", "osc" to "no",
                "input-default-bindings" to "no", "input-vo-keyboard" to "no", "input-cursor" to "no",
                "idle" to "yes", "keep-open" to "yes", "hwdec" to hwdec, "sw-fast" to "yes",
                "ytdl" to "no", "cache" to "yes", "demuxer-max-bytes" to "64MiB", "demuxer-max-back-bytes" to "32MiB",
                "msg-level" to "all=warn", "volume" to ((volume * 100).toInt().coerceIn(0, 100)).toString()
            )
            for ((k, v) in opts) m.mpv_set_option_string(h, k, v)
            if (m.mpv_initialize(h) != 0) return err("libmpv 初始化失败")

            val (initParams, _) = renderParams(listOf(1 to "sw"))
            val ctxRef = PointerByReference()
            val crc = m.mpv_render_context_create(ctxRef, h, initParams)
            if (crc != 0 || ctxRef.getValue() == null) {
                m.mpv_terminate_destroy(h); return err("libmpv 软渲染上下文创建失败（$crc）")
            }
            renderCtx = ctxRef.getValue()

            updCb = object : UpdCb {
                override fun invoke(data: Pointer?) {
                    dirty.set(true); synchronized(updateLock) { updateLock.notifyAll() }
                }
            }
            m.mpv_render_context_set_update_callback(renderCtx, updCb, null)

            val ua = p.optString("userAgent", "")
            if (ua.isNotEmpty()) m.mpv_set_property_string(h, "user-agent", ua)
            m.mpv_set_property_string(h, "speed", rate.toString())
            m.mpv_set_property_string(h, "volume", (volume * 100).toString())
            val startSec = p.optDouble("positionSec", 0.0)
            if (startSec > 0.5) m.mpv_set_property_string(h, "start", startSec.toString())

            val url = p.optString("url", "")
            val rc = m.mpv_command(h, arrayOf("loadfile", url, "replace"))
            if (rc != 0) return err("mpv loadfile 失败（代码 $rc）")
            positionSec = if (startSec > 0.5) startSec else 0.0
            paused = false; buffering = true

            dimThread = Thread {
                while (renderRunning && !closed) {
                    try {
                        val hh = handle ?: break
                        val dw = mpLong(m, hh, "dwidth"); val ww = mpLong(m, hh, "width")
                        val dh = mpLong(m, hh, "dheight"); val wh = mpLong(m, hh, "height")
                        val sw = if (dw > 0) dw.toInt() else if (ww > 0) ww.toInt() else 0
                        val sh = if (dh > 0) dh.toInt() else if (wh > 0) wh.toInt() else 0
                        if (sw > 0 && sh > 0) {
                            val scale = Math.min(1.0, Math.sqrt((1280.0 * 720.0) / (sw.toDouble() * sh.toDouble())))
                            targetW = Math.max(16, ((sw * scale) / 2).toInt() * 2)
                            targetH = Math.max(16, ((sh * scale) / 2).toInt() * 2)
                        }
                    } catch (_: Throwable) {}
                    try { Thread.sleep(500) } catch (_: InterruptedException) { break }
                }
            }.apply { isDaemon = true; name = "mpv-dim-monitor"; start() }

            renderRunning = true
            renderThread = Thread {
                var lastW = 0; var lastH = 0
                var pixMem: Memory? = null; var pixOffset = 0L; var pixSize = 0
                var paramMem: Memory? = null
                var paramKeep: List<Memory> = emptyList()
                while (renderRunning && !closed && !Thread.currentThread().isInterrupted) {
                    try {
                        synchronized(updateLock) { if (!dirty.get() && !closed && renderRunning) updateLock.wait(80) }
                        dirty.set(false)
                        val ctx = renderCtx ?: break
                        val rw = targetW; val rh = targetH
                        if (rw != lastW || rh != lastH || pixMem == null || paramMem == null) {
                            val stride = rw * 4
                            val mem = Memory(stride.toLong() * rh + 64)
                            val base = Pointer.nativeValue(mem)
                            val off = (64L - (base and 63L)) and 63L
                            pixMem = mem; pixOffset = off; pixSize = stride * rh
                            val built = renderParams(listOf(
                                17 to intArrayOf(rw, rh), 18 to "rgb0", 19 to stride.toLong(), 20 to Pointer(base + off)
                            ))
                            paramMem = built.first; paramKeep = built.second
                            lastW = rw; lastH = rh
                        }
                        val pm = paramMem ?: continue
                        val rc2 = m.mpv_render_context_render(ctx, pm)
                        if (rc2 == 0) {
                            val pmMem = pixMem ?: continue
                            width = lastW; height = lastH
                            val arr = ByteArray(pixSize)
                            pmMem.read(pixOffset, arr, 0, pixSize)
                            pushPixels(lastW, lastH, arr, false)
                        }
                    } catch (_: InterruptedException) { break } catch (_: Throwable) {
                        if (!renderRunning) break
                        try { Thread.sleep(50) } catch (_: Throwable) {}
                    }
                }
            }.apply { isDaemon = true; name = "mpv-sw-render"; start() }

            eventThread = Thread {
                while (renderRunning && !closed) {
                    try {
                        val hh = handle ?: break
                        val ev = m.mpv_wait_event(hh, 0.5) ?: break
                        val eventId = ev.getInt(0)
                        if (eventId == 7) {
                            val data = ev.getPointer(16)
                            val reason = data?.getInt(0) ?: -1
                            if (reason == 0) eofReached = true
                            else if (reason == 4 && renderRunning && !closed) {
                                errorText = "mpv 解码失败（错误码 ${data?.getInt(4) ?: -1}）"
                            }
                        } else if (eventId == 8) {
                            dirty.set(true); synchronized(updateLock) { updateLock.notifyAll() }
                        } else if (eventId == 1) break
                    } catch (_: Throwable) { break }
                }
            }.apply { isDaemon = true; name = "mpv-event-pump"; start() }

            return okObj().put("width", width).put("height", height)
        }

        override fun command(action: String, p: JSONObject): JSONObject {
            val m = api ?: return err("mpv 未加载")
            val h = handle ?: return if (action == "close") okObj() else err("mpv 会话已关闭")
            return try {
                when (action) {
                    "play" -> { m.mpv_set_property_string(h, "pause", "no"); paused = false; ended = false; okObj() }
                    "pause" -> { m.mpv_set_property_string(h, "pause", "yes"); paused = true; playing = false; okObj() }
                    "toggle" -> { val np = !paused; m.mpv_set_property_string(h, "pause", if (np) "yes" else "no"); paused = np; okObj() }
                    "seek" -> {
                        val sec = p.optDouble("value", positionSec).coerceAtLeast(0.0)
                        m.mpv_command(h, arrayOf("seek", sec.toString(), "absolute+exact"))
                        positionSec = sec; eofReached = false; ended = false
                        seekGraceUntil = System.currentTimeMillis() + 1500; lastPosForStall = sec; lastPosChangeAt = System.currentTimeMillis()
                        dirty.set(true); synchronized(updateLock) { updateLock.notifyAll() }; okObj()
                    }
                    "speed" -> {
                        val r = p.optDouble("value", 1.0).toFloat().coerceIn(0.25f, 4f)
                        m.mpv_set_property_string(h, "speed", r.toString()); rate = r; okObj()
                    }
                    "volume" -> {
                        val v = p.optDouble("value", 0.8).coerceIn(0.0, 1.0).toFloat()
                        m.mpv_set_property_string(h, "volume", (v * 100).toString()); volume = v; okObj()
                    }
                    "aspect" -> { aspect = p.optString("value", aspect); okObj() }
                    "layout" -> okObj()
                    "effects" -> { applyMpvAudio(m, h, p.optJSONObject("values") ?: JSONObject()); okObj() }
                    "preview" -> previewJpeg()
                    else -> okObj()
                }
            } catch (_: Throwable) { okObj() }
        }

        private var lastAfSig = ""
        private fun applyMpvAudio(m: MpvApi, h: Pointer, values: JSONObject) {
            val preset = values.optString("audioPreset", "off")
            val strength = values.optDouble("audioStrength", 50.0)
            val bass = values.optDouble("audioBass", 0.0).coerceIn(-12.0, 12.0)
            val voice = values.optDouble("audioVoice", 0.0).coerceIn(-12.0, 12.0)
            val treble = values.optDouble("audioTreble", 0.0).coerceIn(-12.0, 12.0)
            val gain = values.optDouble("audioGain", 0.0).coerceIn(0.0, 6.0)
            val sig = listOf(preset, strength, bass, voice, treble, gain).joinToString("|")
            if (sig == lastAfSig) return
            lastAfSig = sig
            if (preset == "off" && bass == 0.0 && voice == 0.0 && treble == 0.0 && gain == 0.0) {
                m.mpv_set_property_string(h, "af", ""); return
            }
            val k = (strength / 100.0).coerceIn(0.0, 1.0)
            val pb = when (preset) { "bass" -> 7.0 * k; "voice" -> -2.0 * k; "cinema" -> 2.0 * k; "night" -> -4.0 * k; else -> 0.0 }
            val pv = when (preset) { "voice" -> 5.0 * k; "cinema" -> 1.5 * k; else -> 0.0 }
            val pt = when (preset) { "cinema" -> 2.5 * k; "bass" -> -2.0 * k; else -> 0.0 }
            val filters = ArrayList<String>()
            filters.add(String.format(Locale.US, "bass=g=%.1f", (pb + bass).coerceIn(-20.0, 20.0)))
            if (pv != 0.0 || voice != 0.0) filters.add(String.format(Locale.US, "equalizer=f=2200:t=q:w=1:g=%.1f", (pv + voice).coerceIn(-20.0, 20.0)))
            filters.add(String.format(Locale.US, "treble=g=%.1f", (pt + treble).coerceIn(-20.0, 20.0)))
            if (gain != 0.0) filters.add(String.format(Locale.US, "volume=%.1fdB", gain))
            m.mpv_set_property_string(h, "af", "lavfi=[" + filters.joinToString(",") + "]")
        }

        override fun status(): JSONObject {
            val m = api; val h = handle
            if (m != null && h != null) {
                try {
                    val d = mpDouble(m, h, "duration"); if (d > 0) durationSec = d
                    val t = mpDouble(m, h, "time-pos"); if (t >= 0) positionSec = t
                    val sp = mpDouble(m, h, "speed"); if (sp > 0) rate = sp.toFloat()
                    val pausedProp = mpFlag(m, h, "pause")
                    paused = pausedProp
                    val cachePause = mpFlag(m, h, "paused-for-cache")
                    buffering = cachePause || (firstFrameAt == 0L && System.currentTimeMillis() - createdAt < 25000)
                    val eof = mpFlag(m, h, "eof-reached") || eofReached
                    ended = eof && !live
                    playing = !paused && !eof && !cachePause && (firstFrameAt > 0L || t >= 0)
                    if (ended) paused = true
                } catch (_: Throwable) {}
            }
            return baseStatus()
        }

        override fun closeSession() {
            if (closed) return
            closed = true
            renderRunning = false
            synchronized(updateLock) { updateLock.notifyAll() }
            channel.closeChannel()
            try { renderThread?.join(1200) } catch (_: Throwable) {}
            renderThread = null
            val m = api; val h = handle; val ctx = renderCtx
            renderCtx = null; handle = null
            runCatching {
                if (m != null && ctx != null) {
                    m.mpv_render_context_set_update_callback(ctx, null, null)
                    m.mpv_render_context_free(ctx)
                }
            }
            runCatching { if (m != null && h != null) m.mpv_terminate_destroy(h) }
            try { eventThread?.join(1000) } catch (_: Throwable) {}
            try { dimThread?.join(800) } catch (_: Throwable) {}
            eventThread = null; dimThread = null
            updCb = null
        }
    }

    /* ---------------- Loopback frame stream server ---------------- */

    private fun ensureFrameServer(): Boolean {
        frameServer?.let { return true }
        return try {
            val srv = FrameHttpServer(0)
            srv.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true)
            frameServer = srv
            logger("Frame stream server started on 127.0.0.1:${srv.listeningPort}")
            true
        } catch (t: Throwable) {
            logger("Frame server failed: ${t.message}"); false
        }
    }

    inner class FrameChannel {
        private val queue = ArrayBlockingQueue<ByteArray>(4)
        private val pool = LinkedBlockingQueue<ByteArray>()
        private val alive = AtomicBoolean(true)

        fun publish(w: Int, h: Int, bytes: ByteArray) {
            if (!alive.get()) return
            val payload = w * h * 4
            if (bytes.size < payload || payload > 64 * 1024 * 1024) return
            val total = 16 + payload
            var arr = pool.poll()
            if (arr == null || arr.size < total) arr = ByteArray(total)
            writeIntLe(arr, 0, 1); writeIntLe(arr, 4, w); writeIntLe(arr, 8, h); writeIntLe(arr, 12, payload)
            System.arraycopy(bytes, 0, arr, 16, payload)
            if (queue.remainingCapacity() == 0) {
                val dropped = queue.poll()
                if (dropped != null && dropped.size >= 1024 && pool.size < 8) pool.offer(dropped)
            }
            queue.offer(arr)
        }

        private fun heartbeat(): ByteArray {
            val b = ByteArray(16)
            writeIntLe(b, 0, 2); writeIntLe(b, 12, 0)
            return b
        }

        fun closeChannel() {
            if (!alive.getAndSet(false)) return
            queue.offer(heartbeat())
        }

        val inputStream: InputStream = object : InputStream() {
            private var current: ByteArray? = null
            private var pos = 0

            override fun read(): Int {
                val one = ByteArray(1)
                val n = read(one, 0, 1)
                return if (n < 0) -1 else one[0].toInt() and 255
            }

            override fun read(b: ByteArray, off: Int, len: Int): Int {
                if (len == 0) return 0
                var emptyPolls = 0
                while (true) {
                    var c = current
                    if (c == null || pos >= c.size) {
                        c = queue.poll(2, TimeUnit.SECONDS)
                        if (c == null) {
                            if (!alive.get()) return -1
                            emptyPolls++
                            if (emptyPolls < 4) continue
                            c = heartbeat()
                            emptyPolls = 0
                        }
                        current = c; pos = 0
                    }
                    val n = Math.min(len, c.size - pos)
                    System.arraycopy(c, pos, b, off, n)
                    pos += n
                    if (pos >= c.size) {
                        if (c.size >= 1024 && pool.size < 8) pool.offer(c)
                        current = null
                    }
                    return n
                }
            }

            override fun close() { current = null }
        }

        private fun writeIntLe(buf: ByteArray, off: Int, v: Int) {
            buf[off] = (v and 0xFF).toByte()
            buf[off + 1] = ((v ushr 8) and 0xFF).toByte()
            buf[off + 2] = ((v ushr 16) and 0xFF).toByte()
            buf[off + 3] = ((v ushr 24) and 0xFF).toByte()
        }
    }

    private inner class FrameHttpServer(port: Int) : NanoHTTPD("127.0.0.1", port) {
        override fun serve(session: IHTTPSession): Response {
            val uri = session.uri ?: ""
            if (session.method == Method.OPTIONS) {
                val r = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NO_CONTENT, "text/plain", "")
                r.addHeader("Access-Control-Allow-Origin", "*")
                r.addHeader("Access-Control-Allow-Methods", "GET, OPTIONS")
                return r
            }
            val token = uri.substringAfter("/frame/", "").substringBefore('?')
            val s = if (token.isNotEmpty()) channelTokens[token] else null
            if (s == null || s.closed) {
                return NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NOT_FOUND, "text/plain", "Not found")
            }
            val resp = NanoHTTPD.newChunkedResponse(NanoHTTPD.Response.Status.OK, "application/octet-stream", s.channel.inputStream)
            resp.addHeader("Access-Control-Allow-Origin", "*")
            resp.addHeader("Cache-Control", "no-store")
            resp.addHeader("X-Content-Type-Options", "nosniff")
            return resp
        }
    }

}

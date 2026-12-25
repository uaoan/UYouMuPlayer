package com.umovie.desktop

import com.sun.jna.Library
import com.sun.jna.Native
import com.sun.jna.Pointer
import org.json.JSONArray
import org.json.JSONObject
import java.awt.*
import java.awt.event.*
import java.io.File
import java.util.Locale
import javax.swing.*
import javax.swing.border.EmptyBorder

/**
 * Windows native libmpv player bridge — aligned 1:1 with AVBox DesktopMpvKernel:
 * - mpv_set_option_string BEFORE mpv_initialize
 * - vo=gpu-next, gpu-context=d3d11, wid set before initialize (fallback vo=gpu)
 * - event pump (mpv_wait_event) + log messages request
 * - http-header-fields comma-joined, user-agent/referrer set explicitly
 * - mpv_command(char**) loadfile array (no command-string escaping bugs)
 */
object MpvBridge {
    @Volatile var embeddedMode: Boolean = false
    @Volatile var viewportProvider: (() -> java.awt.Component?)? = null
    @Volatile var scriptEval: ((String) -> Unit)? = null
    private var overlayPanel: JPanel? = null

    class NativeRect : com.sun.jna.Structure() {
        @JvmField var left: Int = 0
        @JvmField var top: Int = 0
        @JvmField var right: Int = 0
        @JvmField var bottom: Int = 0
        override fun getFieldOrder(): List<String> = listOf("left", "top", "right", "bottom")
    }
    class NativePoint : com.sun.jna.Structure() {
        @JvmField var x: Int = 0
        @JvmField var y: Int = 0
        override fun getFieldOrder(): List<String> = listOf("x", "y")
    }
    interface User32Lib : Library {
        fun SetParent(hWndChild: com.sun.jna.Pointer?, hWndNewParent: com.sun.jna.Pointer?): com.sun.jna.Pointer?
        fun SetWindowPos(hWnd: com.sun.jna.Pointer?, hWndInsertAfter: com.sun.jna.Pointer?, X: Int, Y: Int, cx: Int, cy: Int, uFlags: Int): Boolean
        fun ScreenToClient(hWnd: com.sun.jna.Pointer?, lpPoint: NativePoint): Boolean
        fun GetParent(hWnd: com.sun.jna.Pointer?): com.sun.jna.Pointer?
        fun IsWindowVisible(hWnd: com.sun.jna.Pointer?): Boolean
        fun ShowWindow(hWnd: com.sun.jna.Pointer?, nCmdShow: Int): Boolean
        fun FindWindowA(lpClassName: String?, lpWindowName: String?): com.sun.jna.Pointer?
        fun GetClientRect(hWnd: com.sun.jna.Pointer?, lpRect: NativeRect): Boolean
        fun SetThreadDpiAwarenessContext(dpiContext: com.sun.jna.Pointer?): com.sun.jna.Pointer?
    }
    private val user32: User32Lib? by lazy {
        runCatching { com.sun.jna.Native.load("user32", User32Lib::class.java) }.getOrNull()
    }
    @Volatile private var mpvHwnd: com.sun.jna.Pointer? = null
    @Volatile private var hwndAttachedOwner: com.sun.jna.Pointer? = null

    interface MpvLib : Library {
        fun mpv_create(): Pointer?
        fun mpv_initialize(ctx: Pointer?): Int
        fun mpv_set_option_string(ctx: Pointer?, name: String?, data: String?): Int
        fun mpv_set_property_string(ctx: Pointer?, name: String?, data: String?): Int
        fun mpv_get_property_string(ctx: Pointer?, name: String?): Pointer?
        fun mpv_command_string(ctx: Pointer?, args: String?): Int
        fun mpv_command(ctx: Pointer?, args: Array<String?>): Int
        fun mpv_request_log_messages(ctx: Pointer?, minLevel: String?): Int
        fun mpv_wait_event(ctx: Pointer?, timeout: Double): Pointer?
        fun mpv_terminate_destroy(ctx: Pointer?)
        fun mpv_free(data: Pointer?)
    }

    @Volatile private var lib: MpvLib? = null
    @Volatile private var loadError: String = ""
    private var handle: Pointer? = null
    private var frame: JFrame? = null
    private var canvas: Canvas? = null
    private var slider: JSlider? = null
    private var lblTime: JLabel? = null
    private var btnPlay: JButton? = null
    private var btnSpeed: JButton? = null
    private var lblHint: JLabel? = null
    private var progressThread: Thread? = null
    @Volatile private var actionFlag: String = ""
    @Volatile private var closedByUser = false
    @Volatile private var speed = 1.0
    private var episodeIndex = 0
    private var lastOpenError = ""
    private var lastLoadRc = 0

    @Volatile var onEpisodeChange: ((Int) -> Unit)? = null

    private fun findDll(): File? {
        val prop = System.getProperty("umovie.mpv.dll")
        if (!prop.isNullOrBlank() && File(prop).isFile) return File(prop)
        val codeDir = runCatching {
            File(MpvBridge::class.java.protectionDomain.codeSource.location.toURI()).let { if (it.isFile) it.parentFile else it }
        }.getOrNull()
        val candidates = arrayListOf<File>()
        if (codeDir != null) {
            candidates.add(File(codeDir, "runtime/mpv/libmpv-2.dll"))
            candidates.add(File(codeDir, "app/runtime/mpv/libmpv-2.dll"))
            candidates.add(File(codeDir.parentFile, "runtime/mpv/libmpv-2.dll"))
            candidates.add(File(codeDir.parentFile, "app/runtime/mpv/libmpv-2.dll"))
        }
        val cwd = System.getProperty("user.dir") ?: ""
        candidates.add(File(cwd, "runtime/mpv/libmpv-2.dll"))
        candidates.add(File(cwd, "app/runtime/mpv/libmpv-2.dll"))
        candidates.add(File("D:/Code---Project/Android/AVBox-release/win/AVBox/app/runtime/mpv/libmpv-2.dll"))
        return candidates.firstOrNull { it.isFile }
    }

    @Synchronized
    private fun ensureLib(): MpvLib? {
        lib?.let { return it }
        val f = findDll()
        if (f == null) { loadError = "未找到 libmpv-2.dll"; return null }
        return try {
            System.load(f.absolutePath)
            val l = Native.load(f.absolutePath, MpvLib::class.java)
            lib = l
            loadError = ""
            l
        } catch (t: Throwable) {
            loadError = t.message ?: t.javaClass.simpleName
            null
        }
    }

    private fun getStr(h: Pointer?, name: String): String {
        val l = lib ?: return ""
        if (h == null) return ""
        return try {
            val p = l.mpv_get_property_string(h, name) ?: return ""
            try { p.getString(0) } finally { l.mpv_free(p) }
        } catch (_: Throwable) { "" }
    }

    fun status(): JSONObject {
        val h = handle
        if (h == null) {
            val r = JSONObject().put("ok", true).put("running", false).put("closed", closedByUser)
            if (actionFlag.isNotEmpty()) { r.put("action", actionFlag); actionFlag = "" }
            if (lastOpenError.isNotEmpty()) r.put("error", lastOpenError)
            return r
        }
        val tp = getStr(h, "time-pos").toDoubleOrNull() ?: 0.0
        val dur = getStr(h, "duration").toDoubleOrNull() ?: 0.0
        val paused = getStr(h, "pause") == "yes"
        val eof = getStr(h, "eof-reached") == "yes"
        val idle = getStr(h, "core-idle") == "yes"
        val path = getStr(h, "path")
        val vo = getStr(h, "current-vo")
        val r = JSONObject()
            .put("ok", true)
            .put("running", true)
            .put("timePos", tp)
            .put("duration", dur)
            .put("paused", paused)
            .put("eof", eof)
            .put("idle", idle)
            .put("pathLoaded", path.isNotEmpty())
            .put("vo", vo)
            .put("loadRc", lastLoadRc)
            .put("episodeIndex", episodeIndex)
            .put("windowVisible", if (embeddedMode) (if (mpvHwnd != null) runCatching { user32?.IsWindowVisible(mpvHwnd) == true }.getOrDefault(false) else false) else frame?.isVisible == true)
            .put("closed", closedByUser)
        if (lastOpenError.isNotEmpty()) r.put("error", lastOpenError)
        if (actionFlag.isNotEmpty()) { r.put("action", actionFlag); actionFlag = "" }
        return r
    }

    @Synchronized
    fun stop(): JSONObject {
        val h = handle
        handle = null
        closedByUser = true
        if (h != null) {
            try { lib?.mpv_command_string(h, "stop") } catch (_: Throwable) {}
            try { lib?.mpv_terminate_destroy(h) } catch (_: Throwable) {}
        }
        try { progressThread?.interrupt() } catch (_: Throwable) {}
        progressThread = null
        embeddedMode = false
        val oldHwnd = mpvHwnd
        val oldOp = overlayPanel
        val oldCv = canvas
        val oldFrame = frame
        mpvHwnd = null; hwndAttachedOwner = null
        overlayPanel = null
        frame = null; canvas = null
        runCatching { if (oldHwnd != null) user32?.ShowWindow(oldHwnd, 0) }
        val cleanup = Runnable {
            try { if (oldFrame != null) oldFrame.dispose() } catch (_: Throwable) {}
            try {
                if (oldOp != null) {
                    try { oldCv?.let { cv -> if (cv.parent === oldOp) oldOp.remove(cv) } } catch (_: Throwable) {}
                    val lp = oldOp.parent
                    lp?.remove(oldOp)
                    lp?.revalidate(); lp?.repaint()
                } else if (oldCv != null) {
                    try { oldCv.parent?.remove(oldCv) } catch (_: Throwable) {}
                }
                Window.getWindows().forEach { w -> runCatching { w.repaint() } }
            } catch (_: Throwable) {}
        }
        try {
            if (SwingUtilities.isEventDispatchThread()) cleanup.run()
            else SwingUtilities.invokeAndWait(cleanup)
        } catch (_: Throwable) { SwingUtilities.invokeLater(cleanup) }
        return JSONObject().put("ok", true)
    }

    private fun syncOverlayRect(p: JSONObject): JSONObject {
        val cv = canvas ?: return JSONObject().put("ok", false).put("embedded", embeddedMode).put("error", "no canvas")
        if (!embeddedMode) return JSONObject().put("ok", true).put("embedded", false)
        var bx = 0; var by = 0; var bw = 0; var bh = 0
        SwingUtilities.invokeAndWait {
            try {
                val owner = Window.getWindows().filterIsInstance<JFrame>().firstOrNull { it.isVisible } ?: return@invokeAndWait
                val x = p.optDouble("x", 0.0); val y = p.optDouble("y", 0.0)
                val w = p.optDouble("w", 800.0); val h = p.optDouble("h", 450.0)
                val vw = p.optDouble("vw", w).coerceAtLeast(1.0); val vh = p.optDouble("vh", h).coerceAtLeast(1.0)
                val visible = p.optBoolean("visible", true)

                overlayPanel?.let { op -> op.layout = null }
                if (cv.isDisplayable) {
                    val cvH: com.sun.jna.Pointer? = runCatching { com.sun.jna.Native.getComponentPointer(cv) }.getOrNull()
                    val ownH: com.sun.jna.Pointer? = runCatching { com.sun.jna.Native.getComponentPointer(owner.contentPane) }.getOrNull()
                        ?: runCatching { user32?.FindWindowA(null, owner.title) }.getOrNull()
                    if (cvH != null && ownH != null) {
                        mpvHwnd = cvH
                        user32?.let { u ->
                            val oldCtx = u.SetThreadDpiAwarenessContext(com.sun.jna.Pointer(-4))
                            try {
                                if (u.GetParent(cvH) != ownH || hwndAttachedOwner != ownH) {
                                    u.SetParent(cvH, ownH)
                                    hwndAttachedOwner = ownH
                                }
                                val cr = NativeRect()
                                u.GetClientRect(ownH, cr)
                                val clientW = (cr.right - cr.left).coerceAtLeast(1)
                                val clientH = (cr.bottom - cr.top).coerceAtLeast(1)
                                val sx = clientW.toDouble() / vw
                                val sy = clientH.toDouble() / vh
                                bx = Math.round(x * sx).toInt().coerceIn(0, (clientW - 2).coerceAtLeast(0))
                                by = Math.round(y * sy).toInt().coerceIn(0, (clientH - 2).coerceAtLeast(0))
                                val rawBw = Math.round(w * sx).toInt()
                                val rawBh = Math.round(h * sy).toInt()
                                val effVisible = visible && rawBw >= 32 && rawBh >= 32
                                bw = rawBw.coerceAtMost(clientW - bx).coerceAtLeast(16)
                                bh = rawBh.coerceAtMost(clientH - by).coerceAtLeast(16)
                                if (effVisible) {
                                    if (!cv.isVisible) cv.isVisible = true
                                    if (overlayPanel != null && !overlayPanel!!.isVisible) overlayPanel!!.isVisible = true
                                    u.ShowWindow(cvH, 5) // SW_SHOW
                                    u.SetWindowPos(cvH, com.sun.jna.Pointer(0), bx, by, bw, bh, 0x0010 or 0x0040) // HWND_TOP, NOACTIVATE|SHOWWINDOW
                                } else {
                                    // Keep AWT component visibility flag in sync so Swing peer does not re-show cv on layout/paint
                                    cv.isVisible = false
                                    u.ShowWindow(cvH, 0) // SW_HIDE immediately
                                    u.SetWindowPos(cvH, com.sun.jna.Pointer(-1), bx, by, bw, bh, 0x0010 or 0x0040 or 0x0080) // HWND_BOTTOM, NOACTIVATE|NOREDRAW
                                    u.ShowWindow(cvH, 0)
                                }
                            } finally {
                                u.SetThreadDpiAwarenessContext(oldCtx)
                            }
                        }
                    }
                }
            } catch (_: Throwable) {}
        }
        return JSONObject().put("ok", true).put("embedded", true).put("x", bx).put("y", by).put("w", bw).put("h", bh)
    }

    private fun formatTime(sec: Double): String {
        val s = sec.coerceAtLeast(0.0).toLong()
        val hh = s / 3600; val mm = (s % 3600) / 60; val ss = s % 60
        return if (hh > 0) String.format(Locale.US, "%d:%02d:%02d", hh, mm, ss) else String.format(Locale.US, "%02d:%02d", mm, ss)
    }

    fun handle(method: String, p: JSONObject): JSONObject {
        when (method) {
            "winMpv.available" -> {
                val l = ensureLib()
                return JSONObject().put("ok", l != null).put("available", l != null).put("error", loadError)
            }
            "winMpv.open" -> return openPlayer(p)
            "winMpv.syncRect" -> return syncOverlayRect(p)
            "winMpv.status" -> return status()
            "winMpv.stop", "winMpv.close" -> return stop()
            "winMpv.pause" -> {
                handle?.let { hh -> runCatching { val want = if (p.has("value")) p.optBoolean("value") else (getStr(hh, "pause") != "yes"); lib?.mpv_set_property_string(hh, "pause", if (want) "yes" else "no") } }
                return JSONObject().put("ok", true)
            }
            "winMpv.command" -> {
                val cmd = p.optString("cmd")
                val h = handle
                if (h != null) {
                    when (cmd) {
                        "seek" -> runCatching { lseek(h, p.optDouble("value", 0.0), "absolute") }
                        "seekRel" -> runCatching { lseek(h, p.optDouble("value", 0.0), "relative") }
                        "speed" -> { speed = p.optDouble("value", 1.0); runCatching { lib?.mpv_set_property_string(h, "speed", speed.toString()) } }
                        "volume" -> runCatching { lib?.mpv_set_property_string(h, "volume", p.optDouble("value", 100.0).toInt().toString()) }
                        "focus" -> SwingUtilities.invokeLater { frame?.toFront(); frame?.requestFocus() }
                    }
                }
                return JSONObject().put("ok", true)
            }
        }
        return JSONObject().put("ok", false).put("error", "unknown winMpv method: $method")
    }

    private fun lseek(h: Pointer, pos: Double, flag: String) {
        lib?.mpv_command(h, arrayOf("seek", String.format(Locale.US, "%.3f", pos), flag))
    }

    private fun encodeHeaders(headersObj: JSONObject?): String {
        if (headersObj == null) return ""
        val list = ArrayList<String>()
        val it = headersObj.keys()
        while (it.hasNext()) {
            val k = it.next()
            val v = headersObj.optString(k)
            if (k.isNotBlank() && v.isNotBlank()) list.add(k.trim() + ": " + v.trim().replace(",", " "))
        }
        return list.joinToString(",")
    }

    private fun createMpvInstance(l: MpvLib, hwnd: Long): Pair<Pointer?, String> {
        val configs = listOf(
            listOf("vo" to "gpu-next", "gpu-context" to "d3d11"),
            listOf("vo" to "gpu"),
            listOf("vo" to "null")
        )
        for (extra in configs) {
            val h = l.mpv_create() ?: continue
            l.mpv_set_option_string(h, "config", "no")
            l.mpv_set_option_string(h, "terminal", "no")
            l.mpv_set_option_string(h, "osc", "no")
            l.mpv_set_option_string(h, "input-default-bindings", "yes")
            l.mpv_set_option_string(h, "input-vo-keyboard", "yes")
            l.mpv_set_option_string(h, "input-cursor", "yes")
            l.mpv_set_option_string(h, "wid", hwnd.toString())
            l.mpv_set_option_string(h, "idle", "yes")
            l.mpv_set_option_string(h, "keep-open", "yes")
            l.mpv_set_option_string(h, "hwdec", "auto-safe")
            l.mpv_set_option_string(h, "cache", "yes")
            l.mpv_set_option_string(h, "demuxer-max-bytes", "67108864")
            l.mpv_set_option_string(h, "demuxer-max-back-bytes", "33554432")
            l.mpv_set_option_string(h, "audio-fallback-to-null", "yes")
            l.mpv_set_option_string(h, "ytdl", "no")
            for ((k, v) in extra) l.mpv_set_option_string(h, k, v)
            runCatching {
                val logDir = System.getProperty("umovie.tvbox.files") ?: System.getProperty("java.io.tmpdir")
                l.mpv_set_option_string(h, "log-file", File(logDir, "umovie-mpv.log").absolutePath)
            }
            val rc = l.mpv_initialize(h)
            if (rc == 0) return Pair(h, extra.first { it.first == "vo" }.second)
            l.mpv_terminate_destroy(h)
        }
        return Pair(null, "mpv_initialize failed for all vo backends")
    }

    @Synchronized
    private fun openPlayer(p: JSONObject): JSONObject {
        val l = ensureLib() ?: return JSONObject().put("ok", false).put("error", "libmpv 加载失败: $loadError")
        val url = p.optString("url").trim()
        if (url.isEmpty()) return JSONObject().put("ok", false).put("error", "播放链接为空")
        val title = p.optString("title", "优幕 - MPV 原画内核")
        val epArr = p.optJSONArray("episodes") ?: JSONArray()
        episodeIndex = p.optInt("episodeIndex", 0)
        val posSec = p.optDouble("positionSec", 0.0)
        val headersObj = p.optJSONObject("headers")
        val ua = p.optString("userAgent").ifBlank { headersObj?.optString("User-Agent").orEmpty() }
        val referer = p.optString("referer").ifBlank { headersObj?.optString("Referer").orEmpty() }

        stop()
        closedByUser = false
        actionFlag = ""
        speed = 1.0
        lastOpenError = ""
        lastLoadRc = 0

        try {
            // 1. Build native window + controls first (independent of mpv handle)
            SwingUtilities.invokeAndWait {
                val embedded = p.optBoolean("embedded", true)
                val cv = Canvas()
                cv.background = Color.BLACK
                cv.setFocusable(true)

                val bar = JPanel(BorderLayout(8, 0))
                bar.background = Color(20, 22, 29)
                bar.border = EmptyBorder(5, 10, 5, 10)
                val left = JPanel(FlowLayout(FlowLayout.LEFT, 5, 0))
                left.isOpaque = false
                fun mkBtn(txt: String): JButton = JButton(txt).apply {
                    isFocusPainted = false
                    foreground = Color.WHITE
                    background = Color(46, 49, 62)
                    border = EmptyBorder(4, 10, 4, 10)
                    font = Font("Microsoft YaHei UI", Font.PLAIN, 12)
                    isContentAreaFilled = true
                    isFocusable = false
                }
                val bp = mkBtn("暂停").apply { background = Color(251, 114, 153) }
                val bw = mkBtn("-10s")
                val fw = mkBtn("+10s")
                val bs = mkBtn("1.0x")
                val bprev = mkBtn("上一集")
                val bnext = mkBtn("下一集")
                val bfull = mkBtn(if (embedded) "全屏" else "全屏")
                btnPlay = bp; btnSpeed = bs
                left.add(bp); left.add(bw); left.add(fw); left.add(bs); left.add(bprev); left.add(bnext); left.add(bfull)
                bar.add(left, BorderLayout.WEST)

                val sl = JSlider(0, 1000, 0)
                sl.isFocusable = false
                val right = JPanel(FlowLayout(FlowLayout.RIGHT, 8, 0))
                right.isOpaque = false
                val lt = JLabel("00:00 / 00:00").apply { foreground = Color(235, 235, 240); font = Font("Microsoft YaHei UI", Font.PLAIN, 12) }
                val hint = JLabel("原生内核").apply { foreground = Color(255, 190, 210); font = Font("Microsoft YaHei UI", Font.PLAIN, 11) }
                right.add(hint); right.add(lt)
                val center = JPanel(BorderLayout(6, 0))
                center.isOpaque = false
                center.add(sl, BorderLayout.CENTER)
                center.add(right, BorderLayout.EAST)
                bar.add(center, BorderLayout.CENTER)

                bp.addActionListener { handle?.let { hh -> runCatching { l.mpv_command_string(hh, "cycle pause") } }; bp.text = if (bp.text == "暂停") "播放" else "暂停" }
                bw.addActionListener { handle?.let { hh -> lseek(hh, -10.0, "relative") } }
                fw.addActionListener { handle?.let { hh -> lseek(hh, 10.0, "relative") } }
                bs.addActionListener {
                    speed = when { speed < 1.1 -> 1.25; speed < 1.3 -> 1.5; speed < 1.6 -> 2.0; speed < 2.1 -> 0.75; else -> 1.0 }
                    handle?.let { hh -> runCatching { l.mpv_set_property_string(hh, "speed", speed.toString()) } }
                                        bs.text = (if (speed % 1.0 == 0.0) speed.toInt().toString() else speed.toString()) + "x"
                }
                bprev.addActionListener { actionFlag = "prev" }
                bnext.addActionListener { actionFlag = "next" }
                bfull.addActionListener {
                    if (embeddedMode) {
                        val cb = scriptEval
                        if (cb != null) runCatching { cb.invoke("window.dispatchEvent(new CustomEvent('mpvfs_toggle'))") }
                    } else {
                        try {
                            val f = frame ?: return@addActionListener
                            val ge = GraphicsEnvironment.getLocalGraphicsEnvironment().defaultScreenDevice
                            if (ge.fullScreenWindow === f) { ge.fullScreenWindow = null } else { ge.fullScreenWindow = f }
                        } catch (_: Throwable) {
                            val f = frame ?: return@addActionListener
                            f.extendedState = if (f.extendedState and Frame.MAXIMIZED_BOTH != 0) Frame.NORMAL else Frame.MAXIMIZED_BOTH
                        }
                    }
                }
                sl.addChangeListener {
                    if (sl.valueIsAdjusting) {
                        val dur = getStr(handle, "duration").toDoubleOrNull() ?: 0.0
                        if (dur > 0) handle?.let { hh -> lseek(hh, dur * sl.value / 1000.0, "absolute") }
                    }
                }
                cv.addMouseListener(object : MouseAdapter() {
                    override fun mouseClicked(e: MouseEvent?) {
                        if (e?.clickCount == 2) bfull.doClick() else handle?.let { hh -> runCatching { l.mpv_command_string(hh, "cycle pause") } }
                    }
                })
                cv.addMouseWheelListener { e ->
                    val h0 = handle ?: return@addMouseWheelListener
                    val v = ((getStr(h0, "volume").toDoubleOrNull() ?: 100.0) - e.wheelRotation * 4.0).coerceIn(0.0, 200.0)
                    runCatching { l.mpv_set_property_string(h0, "volume", v.toInt().toString()) }
                }

                embeddedMode = embedded
                if (embedded) {
                    val owner = Window.getWindows().filterIsInstance<JFrame>().firstOrNull { it.isVisible && !it.isUndecorated } ?: Window.getWindows().filterIsInstance<JFrame>().firstOrNull { it.isVisible }
                    if (owner != null) {
                        val op = JPanel(BorderLayout())
                        op.layout = null
                        op.background = Color.BLACK
                        bar.isVisible = false
                        op.add(cv)
                        val lp = owner.rootPane.layeredPane
                        lp.add(op, JLayeredPane.POPUP_LAYER, 0)
                        op.bounds = java.awt.Rectangle(0, 0, 2, 2)
                        op.isOpaque = false
                        op.isVisible = true
                        lp.revalidate(); lp.repaint()
                        overlayPanel = op
                    } else {
                        bar.preferredSize = java.awt.Dimension(10, 46)
                        overlayPanel = null
                    }
                    lblHint = hint
                } else {
                    val f = JFrame(title)
                    f.defaultCloseOperation = WindowConstants.DO_NOTHING_ON_CLOSE
                    f.setSize(1280, 780)
                    f.setLocationRelativeTo(null)
                    f.background = Color.BLACK
                    f.layout = BorderLayout()
                    f.add(cv, BorderLayout.CENTER)
                    f.add(bar, BorderLayout.SOUTH)
                    lblHint = hint
                    f.addWindowListener(object : WindowAdapter() {
                        override fun windowClosing(e: WindowEvent?) { actionFlag = "close"; stop() }
                    })
                    f.isVisible = true
                    f.toFront()
                    frame = f
                }
                canvas = cv
                slider = sl
                lblTime = lt
            }

            val cv = canvas ?: return JSONObject().put("ok", false).put("error", "无法创建渲染窗口")
            runCatching { Thread.sleep(90L) }
            val hwnd = Native.getComponentID(cv)
            val (h, voUsedOrErr) = createMpvInstance(l, hwnd)
            if (h == null) { stop(); return JSONObject().put("ok", false).put("error", voUsedOrErr) }
            handle = h
            runCatching { l.mpv_request_log_messages(h, "warn") }

            // Event pump to drain libmpv internal queues (same role as AVBox startPump)
            val evH = h
            Thread({
                while (handle === evH) {
                    try {
                        val ev = l.mpv_wait_event(evH, 0.5)
                        if (ev == null) break
                    } catch (_: Throwable) { break }
                }
            }, "umovie-mpv-event-pump").apply { isDaemon = true }.start()

            // 2. Load stream with AVBox-style options & headers
            val hdrFields = encodeHeaders(headersObj)
            if (hdrFields.isNotBlank()) l.mpv_set_property_string(h, "http-header-fields", hdrFields)
            if (ua.isNotBlank()) l.mpv_set_property_string(h, "user-agent", ua)
            if (referer.isNotBlank()) l.mpv_set_property_string(h, "referrer", referer)
            l.mpv_set_property_string(h, "pause", "no")
            if (posSec > 1.0) l.mpv_set_property_string(h, "start", String.format(Locale.US, "%.3f", posSec)) else l.mpv_set_property_string(h, "start", "0")
            lastLoadRc = l.mpv_command(h, arrayOf("loadfile", url, "replace"))
            if (lastLoadRc < 0) {
                lastOpenError = "mpv loadfile 失败 code=$lastLoadRc"
                stop()
                return JSONObject().put("ok", false).put("error", lastOpenError)
            }
            SwingUtilities.invokeLater { lblHint?.text = "原生 MPV · vo=$voUsedOrErr" }

            val expectedHandle = h
            val th = Thread({
                while (handle === expectedHandle) {
                    try {
                        Thread.sleep(500L)
                        if (getStr(expectedHandle, "pause") == "yes") SwingUtilities.invokeLater { btnPlay?.text = "播放" }
                        val tp = getStr(expectedHandle, "time-pos").toDoubleOrNull() ?: 0.0
                        val dur = getStr(expectedHandle, "duration").toDoubleOrNull() ?: 0.0
                        SwingUtilities.invokeLater {
                            lblTime?.text = formatTime(tp) + " / " + formatTime(dur)
                            if (dur > 0 && slider?.valueIsAdjusting != true) slider?.value = ((tp / dur) * 1000).toInt().coerceIn(0, 1000)
                        }
                    } catch (_: Throwable) { break }
                }
            }, "mpv-progress-tick").apply { isDaemon = true }
            progressThread = th
            th.start()

            return JSONObject().put("ok", true).put("kernel", "mpv").put("embedded", embeddedMode).put("hwnd", hwnd).put("vo", voUsedOrErr)
        } catch (t: Throwable) {
            lastOpenError = t.message ?: t.javaClass.simpleName
            stop()
            return JSONObject().put("ok", false).put("error", lastOpenError)
        }
    }
}

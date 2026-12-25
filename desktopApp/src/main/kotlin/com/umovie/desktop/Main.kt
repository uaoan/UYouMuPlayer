package com.umovie.desktop

import com.umovie.core.Core
import com.umovie.core.AppTransfer
import java.util.concurrent.atomic.AtomicBoolean
import org.eclipse.swt.SWT
import org.eclipse.swt.awt.SWT_AWT
import org.eclipse.swt.browser.Browser
import org.eclipse.swt.browser.BrowserFunction
import org.eclipse.swt.browser.LocationAdapter
import org.eclipse.swt.browser.LocationEvent
import org.eclipse.swt.browser.ProgressAdapter
import org.eclipse.swt.browser.ProgressEvent
import org.eclipse.swt.layout.FillLayout
import org.eclipse.swt.internal.win32.OS
import org.eclipse.swt.internal.win32.RECT
import org.eclipse.swt.widgets.Display
import org.eclipse.swt.widgets.Shell
import java.awt.Canvas
import java.awt.BorderLayout
import java.awt.Color
import java.awt.event.ComponentAdapter
import java.awt.event.ComponentEvent
import java.awt.event.HierarchyEvent
import java.io.File
import javax.swing.JPanel
import javax.swing.JLabel
import javax.swing.JButton
import javax.swing.SwingUtilities
import javax.swing.Timer
import javax.swing.JComponent
import java.awt.Cursor
import java.awt.Font
import java.awt.Graphics2D
import java.awt.GradientPaint
import java.awt.RenderingHints
import java.awt.BasicStroke
import java.awt.geom.RoundRectangle2D
import java.awt.event.MouseAdapter
import java.awt.event.MouseEvent
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.concurrent.TimeUnit


/** Detects and installs Microsoft's official WebView2 Evergreen runtime on machines missing it. */
private object WebView2Runtime {
    private const val CLIENT_GUID = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    private const val BOOTSTRAPPER_URL = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"

    private fun versionDirFromFs(): File? {
        val roots = listOfNotNull(System.getenv("ProgramFiles(x86)"), System.getenv("ProgramFiles"), System.getenv("LOCALAPPDATA"))
        for (r in roots) {
            val rootDir = File(r, "Microsoft\\EdgeWebView\\Application")
            val kids = rootDir.listFiles { f -> f.isDirectory && f.name.firstOrNull()?.isDigit() == true } ?: continue
            val hit = kids.sortedByDescending { it.name }.firstOrNull { File(it, "msedgewebview2.exe").isFile }
            if (hit != null) return hit
        }
        return null
    }

    private fun installedViaRegistry(): Boolean {
        val keys = listOf(
            "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\${CLIENT_GUID}",
            "HKLM\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\${CLIENT_GUID}",
            "HKCU\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\${CLIENT_GUID}"
        )
        for (k in keys) {
            try {
                val p = ProcessBuilder("reg", "query", k, "/v", "pv").redirectErrorStream(true).start()
                val out = p.inputStream.bufferedReader().readText()
                val done = p.waitFor(4, TimeUnit.SECONDS)
                if (!done) p.destroyForcibly()
                if (done && p.exitValue() == 0 && out.contains("REG_SZ") && Regex("REG_SZ\\s+\\d+\\.").containsMatchIn(out)) return true
            } catch (_: Throwable) { }
        }
        return false
    }

    fun isInstalled(): Boolean = versionDirFromFs() != null || installedViaRegistry()

    private fun downloadBootstrapper(targetDir: File, progress: (String, Int) -> Unit): File {
        val finalFile = File(targetDir, "webview2-bootstrapper.exe")
        val partFile = File(targetDir, "webview2-bootstrapper.exe.part")
        partFile.delete()
        val req = HttpRequest.newBuilder(URI.create(BOOTSTRAPPER_URL)).timeout(Duration.ofSeconds(60)).GET().build()
        val client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).connectTimeout(Duration.ofSeconds(20)).build()
        val resp = client.send(req, HttpResponse.BodyHandlers.ofInputStream())
        try {
            if (resp.statusCode() !in 200..299) throw IllegalStateException("下载 WebView2 安装程序失败：HTTP ${resp.statusCode()}")
            val len = resp.headers().firstValueAsLong("content-length").orElse(0L)
            resp.body().use { input ->
                java.io.FileOutputStream(partFile).use { out ->
                    val buf = ByteArray(65536)
                    var total = 0L
                    var lastReport = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        total += n
                        if (System.currentTimeMillis() - lastReport > 200) {
                            lastReport = System.currentTimeMillis()
                            val kb = total / 1024.0
                            val text = if (kb >= 1024) "正在下载 WebView2 运行时安装包（%.2f MB）…".format(kb / 1024.0) else "正在下载 WebView2 运行时安装包（%.0f KB）…".format(kb)
                            val pct = if (len > 0) ((total * 100L) / len).toInt().coerceIn(1, 99) else -1
                            progress(text, pct)
                        }
                    }
                    out.fd.sync()
                    if (total < 100_000L) throw IllegalStateException("WebView2 安装包下载不完整（${total} 字节）")
                }
            }
        } finally { runCatching { resp.body()?.close() } }
        if (!partFile.renameTo(finalFile)) {
            partFile.copyTo(finalFile, overwrite = true)
            partFile.delete()
        }
        return finalFile
    }

    fun install(targetDir: File, logLine: (String) -> Unit, progress: (String, Int) -> Unit): Boolean {
        targetDir.mkdirs()
        val boot = downloadBootstrapper(targetDir, progress)
        progress("正在静默安装 WebView2 运行时，通常需要 30–90 秒…", -1)
        logLine("Running WebView2 bootstrapper: " + boot.absolutePath)
        runCatching {
            val proc = ProcessBuilder(boot.absolutePath, "/silent", "/install").redirectErrorStream(true).start()
            kotlin.concurrent.thread(isDaemon = true) {
                runCatching { proc.inputStream.bufferedReader().use { it.readText() } }
            }
            val finished = proc.waitFor(240, TimeUnit.SECONDS)
            if (!finished) {
                proc.destroy()
                logLine("WebView2 bootstrapper timed out after 240s; continuing to poll runtime presence")
            } else {
                logLine("WebView2 bootstrapper exited with code ${proc.exitValue()}")
            }
        }.onFailure { logLine("WebView2 bootstrapper launch error: ${it.stackTraceToString()}") }

        val deadline = System.currentTimeMillis() + 120_000L
        var round = 0
        while (System.currentTimeMillis() < deadline) {
            round++
            if (isInstalled()) {
                progress("WebView2 运行时安装完成，正在加载优幕界面…", 100)
                logLine("WebView2 runtime verified present after install (round ${round})")
                return true
            }
            val dots = ".".repeat(round % 4)
            progress("安装程序正在后台写入组件${dots}", (round % 8) * 12)
            Thread.sleep(2500L)
        }
        return isInstalled()
    }
}

/** Custom-drawn rounded pill button; zero native JButton look. */
private class EdgePaintButton(textRaw: String, private val primary: Boolean = false) : JComponent() {
    var text: String = textRaw
        set(v) { field = v; repaint() }
    var onAction: (() -> Unit)? = null
    private var hover = false
    private var pressed = false

    init {
        isOpaque = false
        cursor = Cursor.getPredefinedCursor(Cursor.HAND_CURSOR)
        font = Font("Microsoft YaHei UI", Font.BOLD, 13)
        addMouseListener(object : MouseAdapter() {
            override fun mouseEntered(e: MouseEvent) { hover = true; repaint() }
            override fun mouseExited(e: MouseEvent) { hover = false; pressed = false; repaint() }
            override fun mousePressed(e: MouseEvent) { if (isEnabled && e.button == MouseEvent.BUTTON1) { pressed = true; repaint() } }
            override fun mouseReleased(e: MouseEvent) {
                val was = pressed; pressed = false; repaint()
                if (was && isEnabled && contains(e.point) && e.button == MouseEvent.BUTTON1) onAction?.invoke()
            }
        })
    }

    override fun setEnabled(b: Boolean) { super.setEnabled(b); cursor = Cursor.getPredefinedCursor(if (b) Cursor.HAND_CURSOR else Cursor.DEFAULT_CURSOR); repaint() }

    override fun paintComponent(g0: java.awt.Graphics) {
        val g = g0.create() as Graphics2D
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON)
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON)
            val w = width.toFloat(); val h = height.toFloat()
            val rect = RoundRectangle2D.Float(0.5f, 0.5f, w - 1f, h - 1f, h, h)
            val alphaFactor = if (!isEnabled) 0.42f else if (pressed) 0.82f else 1f
            g.composite = java.awt.AlphaComposite.getInstance(java.awt.AlphaComposite.SRC_OVER, alphaFactor)
            if (primary) {
                val c1 = if (hover && isEnabled) Color(255, 128, 166) else Color(244, 98, 146)
                val c2 = if (hover && isEnabled) Color(138, 102, 255) else Color(116, 86, 235)
                g.paint = GradientPaint(0f, 0f, c1, w, h, c2)
                g.fill(rect)
            } else {
                g.color = Color(if (hover && isEnabled) 58 else 44, if (hover && isEnabled) 63 else 48, if (hover && isEnabled) 90 else 72)
                g.fill(rect)
                g.stroke = BasicStroke(1f)
                g.color = Color(92, 98, 135)
                g.draw(rect)
            }
            g.color = Color(255, 255, 255)
            val fm = g.fontMetrics
            val tx = ((width - fm.stringWidth(text)) / 2f).coerceAtLeast(4f)
            val ty = (height - fm.height) / 2f + fm.ascent
            g.drawString(text, tx, ty)
        } finally { g.dispose() }
    }
}

/** Heavyweight Panel overlay so native WebView2 HWND can never punch through while it is visible. */
private class EdgeStatusOverlay : java.awt.Panel() {
    var textProvider: () -> String = { "" }
    var titleText: String = "优幕 · 正在启动界面"
    var progress: Int = -2
    var busy: Boolean = false
    var buttons: List<EdgePaintButton> = emptyList()
    private val animTimer = Timer(50) { repaint() }.apply { isRepeats = true }

    init {
        background = Color(15, 17, 26)
        layout = null
    }

    override fun setVisible(v: Boolean) {
        super.setVisible(v)
        if (v && busy) animTimer.start() else animTimer.stop()
    }

    override fun removeNotify() { animTimer.stop(); super.removeNotify() }

    private fun cardRect(): FloatArray {
        val cw = minOf(580f, (width - 32).coerceAtLeast(220).toFloat())
        val ch = minOf(360f, (height - 20).coerceAtLeast(200).toFloat())
        val cx = (width - cw) / 2f
        val cy = (height - ch) / 2f
        return floatArrayOf(cx, cy, cw, ch)
    }

    override fun doLayout() {
        val (cx, cy, cw, ch) = cardRect()
        val n = buttons.size
        if (n > 0) {
            val gap = 12f
            val bw = ((cw - 56 - gap * (n - 1)) / n).coerceAtLeast(72f)
            val bh = 40f
            val totalW = bw * n + gap * (n - 1)
            val sx = cx + (cw - totalW) / 2f
            val by = cy + ch - bh - 24f
            buttons.forEachIndexed { i, b -> b.setBounds((sx + i * (bw + gap)).toInt(), by.toInt(), bw.toInt(), bh.toInt()) }
        }
    }

    override fun update(g: java.awt.Graphics) { paint(g) }

    override fun paint(g0: java.awt.Graphics) {
        val g = g0.create() as Graphics2D
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON)
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON)
            g.paint = GradientPaint(0f, 0f, Color(15, 17, 26), 0f, height.toFloat(), Color(28, 21, 42))
            g.fillRect(0, 0, width, height)

            val (cx, cy, cw, ch) = cardRect()
            val card = RoundRectangle2D.Float(cx, cy, cw, ch, 26f, 26f)
            g.color = Color(28, 31, 46)
            g.fill(card)
            g.stroke = BasicStroke(1.2f)
            g.color = Color(66, 64, 98)
            g.draw(card)

            val bx = cx + 28f; val by = cy + 28f
            g.paint = GradientPaint(bx, by, Color(251, 114, 153), bx + 44, by + 44, Color(122, 90, 248))
            g.fill(RoundRectangle2D.Float(bx, by, 44f, 44f, 14f, 14f))
            g.color = Color.WHITE
            g.font = Font("Microsoft YaHei UI", Font.BOLD, 24)
            val fmB = g.fontMetrics
            g.drawString("优", (bx + (44f - fmB.stringWidth("优")) / 2f), by + (44f + fmB.ascent - fmB.descent) / 2f - 1f)

            g.font = Font("Microsoft YaHei UI", Font.BOLD, 17)
            g.color = Color(242, 244, 252)
            g.drawString(titleText.take(28), (bx + 58f).toInt(), (by + 29f).toInt())
            g.font = Font("Microsoft YaHei UI", Font.PLAIN, 11)
            g.color = Color(146, 152, 178)
            g.drawString("优幕 UYouMuPlayer · WebView2 运行环境", (bx + 58f).toInt(), (by + 47f).toInt())

            g.font = Font("Microsoft YaHei UI", Font.PLAIN, 13)
            g.color = Color(196, 202, 222)
            val text = textProvider().ifBlank { "正在初始化界面，请稍候…" }
            val maxW = (cw - 56).toInt()
            val lineH = 23
            var startY = (by + 86f).toInt()
            var line = StringBuilder()
            var drawnLines = 0
            val fm = g.fontMetrics
            for (ch0 in text) {
                if (ch0 == '\n' || (fm.stringWidth(line.toString() + ch0) > maxW && line.isNotEmpty())) {
                    g.drawString(line.toString(), (cx + 28).toInt(), startY)
                    startY += lineH
                    drawnLines++
                    line = StringBuilder()
                    if (ch0 == '\n') continue
                }
                if (drawnLines >= 4) break
                line.append(ch0)
            }
            if (drawnLines < 4 && line.isNotEmpty()) g.drawString(line.toString(), (cx + 28).toInt(), startY)

            val barY = cy + ch - 104f
            val barW = cw - 56f
            if (progress != -2) {
                g.color = Color(46, 50, 72)
                g.fill(RoundRectangle2D.Float(cx + 28, barY, barW, 8f, 8f, 8f))
                if (progress in 0..100) {
                    val fw = (barW * (progress / 100.0)).toFloat().coerceAtLeast(if (progress > 0) 8f else 0f)
                    if (fw > 0.5f) {
                        g.paint = GradientPaint(cx + 28, barY, Color(251, 114, 153), cx + 28 + fw, barY, Color(122, 90, 248))
                        g.fill(RoundRectangle2D.Float(cx + 28, barY, fw, 8f, 8f, 8f))
                    }
                    g.color = Color(160, 166, 194)
                    g.font = Font("Microsoft YaHei UI", Font.PLAIN, 11)
                    g.drawString("下载与安装进度 ${progress}%", (cx + 28).toInt(), (barY - 8).toInt())
                } else {
                    val phase = (System.currentTimeMillis() % 1400L) / 1400.0
                    val sw = (barW * 0.38).toFloat()
                    val sx = cx + 28 + ((barW - sw) * phase).toFloat()
                    g.paint = GradientPaint(sx, barY, Color(122, 90, 248), sx + sw, barY, Color(251, 114, 153))
                    g.fill(RoundRectangle2D.Float(sx, barY, sw, 8f, 8f, 8f))
                }
            }
            for (b in buttons) {
                if (!b.isVisible) continue
                val cg = g.create(b.x, b.y, b.width, b.height)
                try { b.paint(cg) } finally { cg.dispose() }
            }
        } finally { g.dispose() }
    }
}

/** Start Edge only after the directly hosted AWT peer is visible. */
private class EdgePanel(private val core: Core, private val bridge: DesktopBridge, private val dataDir: File, private val standaloneOnly: Boolean, private val lifecycle: DesktopLifecycle) : JPanel(null as java.awt.LayoutManager?) {
    @Volatile private var forceInstallRequested = false
    @Volatile private var display: Display? = null
    @Volatile private var closed = false
    @Volatile private var ready = false
    @Volatile private var embedded: Shell? = null
    @Volatile private var browser: Browser? = null
    // Owned by Swing EDT. Only one SWT Display may be starting or running.
    private var edgeThread: Thread? = null
    private var attempted = false
    private val resizeQueued = AtomicBoolean(false)
    @Volatile private var resizeUntilNanos = 0L
    // Retry on the SWT thread while native AWT bounds are arriving, not only at
    // mouse-up. Never block Swing's drag timer waiting for the WebView thread.
    private val resizeFollowUp = object : Runnable {
        override fun run() {
            val d = display ?: return
            if (closed || d.isDisposed || standaloneMode) return
            embedded?.let { if (!it.isDisposed) fitNativeParent(it) }
            // A low-frequency health pass also catches late native commits, DPI changes and missed events.
            d.timerExec(if (System.nanoTime() < resizeUntilNanos) 16 else 750, this)
        }
    }
    @Volatile private var standaloneMode = false
    private val status = EdgeStatusOverlay()
    private val message = JLabel("优幕 ${AppTransfer.VERSION} · 正在准备界面…").apply { foreground = Color(232,234,237) }
    private val canvas = Canvas().apply { background = Color(14,16,19) }
    private val installRuntime = EdgePaintButton("安装运行时", primary = true)
    private val retry = EdgePaintButton("重试", primary = true)
    private val separate = EdgePaintButton("独立窗口")
    private val watchdog = Timer(18000) {
        if (!ready) updateStatus("界面加载超时。可重试或使用独立窗口；日志：startup.log")
    }.apply { isRepeats = false }

    init {
        background = Color(14,16,19)
        status.isVisible = false
        status.textProvider = { message.text }
        status.buttons = listOf(installRuntime, retry, separate)
        status.add(installRuntime)
        status.add(retry)
        status.add(separate)
        add(canvas)
        add(status)
        setComponentZOrder(status, 0)
        canvas.addHierarchyListener { event ->
            if ((event.changeFlags and HierarchyEvent.SHOWING_CHANGED.toLong()) != 0L) { startWhenVisible(); resizeEmbedded() }
        }
        canvas.addComponentListener(object : ComponentAdapter() {
            override fun componentShown(e: ComponentEvent) { startWhenVisible(); resizeEmbedded() }
            override fun componentResized(e: ComponentEvent) { startWhenVisible(); resizeEmbedded() }
            override fun componentMoved(e: ComponentEvent) { resizeEmbedded() }
        })
        canvas.addFocusListener(object : java.awt.event.FocusAdapter() {
            override fun focusGained(e: java.awt.event.FocusEvent) { refreshNativeFocus() }
        })
        installRuntime.onAction = {
            forceInstallRequested = true
            ready = false; updateStatus("准备下载并安装微软官方 WebView2 运行时…", -1, "正在安装 WebView2 运行环境", true, true); watchdog.restart()
            startWhenVisible(manual = true)
        }
        retry.onAction = {
            forceInstallRequested = false
            val d = display
            val b = browser
            if (d != null && !d.isDisposed && b != null && !b.isDisposed) {
                ready = false; updateStatus("正在重新加载界面…", -1, "正在重新连接界面", true, true); watchdog.restart()
                onEdge(d, "manual reload") { b.setUrl(core.proxy.uiUrl) }
            } else {
                if (d != null && !d.isDisposed) runCatching { d.dispose() }
                updateStatus("正在重新启动界面…", -1, "正在重新初始化 WebView2", true, true)
                startWhenVisible(manual = true)
            }
        }
        separate.onAction = {
            val d = display
            if (d != null && !d.isDisposed) onEdge(d, "open compatibility window") { openStandalone(d) }
            else updateStatus("WebView2 尚未初始化，可点击「安装运行时」自动安装，或点击「重试」。", -2, "WebView2 尚未就绪", false, true)
        }
        bridge.nativeOpen = { title, folders, multiple, accept, initial ->
            val d=display ?: error("文件选择器尚未就绪")
            var selected=emptyArray<File>()
            var failure:Throwable?=null
            d.syncExec {
                try {
                    val owner=browser?.takeUnless{it.isDisposed}?.shell ?: error("窗口已关闭")
                    selected=NativeOpenDialog.choose(owner,title,folders,multiple,accept,initial)
                } catch(e:Throwable){failure=e}
            }
            failure?.let{throw it}; selected
        }
        bridge.onWindowLayout = {
            val layoutNow = Runnable {
                if (!closed) {
                    // Lay out the heavyweight Canvas now, not on a later Swing validation pass.
                    SwingUtilities.getWindowAncestor(this)?.validate()
                    doLayout()
                    resizeEmbedded()
                }
            }
            if (SwingUtilities.isEventDispatchThread()) layoutNow.run() else SwingUtilities.invokeLater(layoutNow)
        }
        bridge.onUiReady = { json ->
            if (!closed) {
                val firstReady = !ready; ready = true; if(firstReady) log("UI ready: $json")
                SwingUtilities.invokeLater {
                    if (!closed && firstReady) { watchdog.stop(); status.isVisible = false; revalidate(); repaint(); resizeEmbedded() }
                }
            }
        }
        SwingUtilities.invokeLater { if (!closed) { watchdog.start(); startWhenVisible() } }
    }

    override fun doLayout() {
        canvas.setBounds(0, 0, width, height)
        status.setBounds(0, 0, width, height)
        if (status.isVisible) { status.doLayout(); status.repaint() }
    }

    private fun log(s: String) {
        System.err.println("UMovieStartup: $s")
        runCatching { synchronized(dataDir) {
            val f = File(dataDir, "startup.log")
            if (f.length() > 512 * 1024) f.delete()
            f.appendText("${java.time.Instant.now()} pid=${ProcessHandle.current().pid()} ${s.take(16000)}\n")
        } }
    }
    private fun updateStatus(s: String) = updateStatus(s, -2, "优幕 · 需要处理", false, true)
    private fun updateStatus(s: String, progress: Int, title: String = "优幕 · 正在启动界面", busy: Boolean = false, showPopup: Boolean = false) {
        log(s)
        SwingUtilities.invokeLater {
            if (!closed) {
                status.titleText = title; status.progress = progress; status.busy = busy
                message.text = s
                val targetVisible = showPopup && !ready
                if (status.isVisible != targetVisible) status.isVisible = targetVisible
                status.doLayout(); revalidate(); status.repaint(); repaint()
            }
        }
    }
    private fun onEdge(d: Display, label: String, action: () -> Unit) {
        if (closed || d.isDisposed) return
        try {
            d.asyncExec {
                if (!closed && !d.isDisposed) {
                    try { action() }
                    catch (e: RuntimeException) { log("SWT callback $label: ${e.stackTraceToString()}") }
                }
            }
        } catch (e: RuntimeException) { if (!closed) log("SWT enqueue $label: ${e.stackTraceToString()}") }
    }
    private fun startWhenVisible(manual: Boolean = false) {
        if (!SwingUtilities.isEventDispatchThread()) { SwingUtilities.invokeLater { startWhenVisible(manual) }; return }
        if (closed || (attempted && !manual) || !canvas.isShowing || canvas.width < 2 || canvas.height < 2) return
        if (edgeThread?.isAlive == true) {
            if (manual) Timer(500) { startWhenVisible(manual = true) }.apply { isRepeats = false; start() }
            return
        }
        attempted = true
        val forceInstall = forceInstallRequested
        forceInstallRequested = false
        ready = false; watchdog.restart()
        retry.isEnabled = false; separate.isEnabled = false; installRuntime.isEnabled = false
        updateStatus("正在检测 WebView2 运行环境…", -1, "优幕 · 正在启动界面", true)
        val worker = Thread({
            try {
                System.setProperty("org.eclipse.swt.internal.win32.Edge.userDataFolder", File(dataDir, "webview2-profile").apply { mkdirs() }.absolutePath)
                if (!WebView2Runtime.isInstalled() || forceInstall) {
                    log("WebView2 runtime auto-install trigger: force=${forceInstall}")
                    val ok = runCatching {
                        WebView2Runtime.install(dataDir, { line -> log(line) }, { msg, pct ->
                            updateStatus(msg.take(110), pct, "正在配置 WebView2 运行时", pct != 100, true)
                        })
                    }.getOrElse { ex ->
                        log("WebView2 runtime install threw: ${ex.stackTraceToString()}")
                        false
                    }
                    if (!ok) throw IllegalStateException("未检测到 WebView2 运行时，自动安装未完成。请点击下方「安装运行时」重试（需联网），或从微软官网手动安装 WebView2 Runtime 后点击「重试」。")
                    updateStatus("WebView2 运行时安装完成，正在启动界面…", 100, "WebView2 运行环境已就绪", true, true)
                }
                val d = Display(); display = d
                try {
                    if (!closed) {
                        if (standaloneOnly) openStandalone(d) else {
                            val originalListeners = canvas.componentListeners.toSet()
                            MpvBridge.viewportProvider = { canvas }
                            val shell = SWT_AWT.new_Shell(d, canvas)
                            // SWT 3.128 registers a synchronous ComponentListener that
                            // blocks the AWT EDT and rescales AWT coordinates again.
                            // Replace only that listener with our async native-pixel fit.
                            canvas.componentListeners.filter { it !in originalListeners && it.javaClass.name.startsWith("org.eclipse.swt.awt.SWT_AWT$") }.forEach { canvas.removeComponentListener(it) }
                            embedded = shell
                            // No FillLayout here: one physical-pixel sizing path owns both
                            // embedded HWNDs. The standalone shell still uses FillLayout.
                            fitNativeParent(shell)
                            try { installBrowser(d, shell) } catch (be: Throwable) {
                                val bmsg = be.message.orEmpty()
                                if (bmsg.contains("runtime not found", true) || bmsg.contains("WebView2 runtime", true)) {
                                    log("Browser creation reported missing WebView2 runtime; running one forced repair install")
                                    runCatching { if (!shell.isDisposed) shell.dispose() }
                                    val repaired = runCatching {
                                        WebView2Runtime.install(dataDir, { line -> log(line) }, { m, p -> updateStatus(m.take(110), p, "正在修复 WebView2 运行时", p != 100, true) })
                                    }.getOrDefault(false)
                                    if (!repaired) throw be
                                    val shell2 = SWT_AWT.new_Shell(d, canvas)
                                    embedded = shell2
                                    fitNativeParent(shell2)
                                    installBrowser(d, shell2)
                                    shell2.isVisible = true; fitNativeParent(shell2)
                                    d.timerExec(200) { if (!closed && !shell2.isDisposed) { fitNativeParent(shell2); navigate(shell2) } }
                                } else throw be
                            }
                            shell.isVisible = true; fitNativeParent(shell)
                            d.timerExec(200) { if (!closed && !shell.isDisposed) { fitNativeParent(shell); navigate(shell); d.timerExec(16, resizeFollowUp) } }
                        }
                        var firstError = 0L
                        var failures = 0
                        while (!closed && !d.isDisposed) {
                            try { if (!d.readAndDispatch()) d.sleep() }
                            catch (e: RuntimeException) {
                                if (closed || d.isDisposed) break
                                log("SWT event dispatch: ${e.stackTraceToString()}")
                                val now = System.nanoTime()
                                if (now - firstError > 5_000_000_000L) { firstError = now; failures = 0 }
                                // Stop a broken event loop rather than spinning or restarting the process.
                                if (++failures >= 3) throw e
                            }
                        }
                    }
                } finally {
                    bridge.sendScript = null
                    bridge.standaloneWindow = null; bridge.standaloneFullscreen = null
                    try { if (!d.isDisposed) d.dispose() }
                    finally { display = null; browser = null; embedded = null; resizeQueued.set(false) }
                }
            } catch (e: Throwable) {
                lifecycle.log("WebView2 worker terminated: ${e.stackTraceToString()}")
                log("WebView2 worker terminated: ${e.stackTraceToString()}")
                if (!closed) {
                    SwingUtilities.invokeLater { retry.isEnabled = true; separate.isEnabled = true; installRuntime.isEnabled = true }
                    val detail = e.message.orEmpty()
                    val runtimeRelated = detail.contains("WebView2", true) || detail.contains("runtime", true) || e is org.eclipse.swt.SWTError
                    val friendly = if (runtimeRelated) {
                        "当前电脑可能未正确安装 WebView2 运行时（${detail.take(48)}）。可点击「安装运行时」由软件自动联网下载并静默安装（约 1–2 分钟），安装完成后会自动进入软件。"
                    } else "界面加载遇到异常（${e.javaClass.simpleName}），请点击「重试」重新加载。"
                    updateStatus(friendly, -2, if (runtimeRelated) "需要配置 WebView2 运行环境" else "界面初始化未完成", false, true)
                }
            } finally {
                ready = false
                if (!closed) {
                    lifecycle.log("WebView2 worker stopped without application shutdown")
                    SwingUtilities.invokeLater {
                        if (!closed) { watchdog.stop(); retry.isEnabled = true; separate.isEnabled = true; installRuntime.isEnabled = true; revalidate(); repaint() }
                    }
                }
            }
        }, "webview2-ui").apply { isDaemon = true }
        edgeThread = worker; worker.start()
    }
    fun refreshNativeFocus() {
        if(closed||!canvas.isShowing)return
        resizeEmbedded()
        val d=display?:return
        onEdge(d,"window activated") {
            val shell=embedded
            if(shell!=null&&!shell.isDisposed){fitNativeParent(shell);browser?.let{b->if(!b.isDisposed){b.setFocus();b.redraw()}}}
        }
    }
    private fun resizeEmbedded() {
        val d = display ?: return
        if (closed || d.isDisposed || standaloneMode || !canvas.isShowing || canvas.width < 2 || canvas.height < 2) return
        resizeUntilNanos = System.nanoTime() + 1_200_000_000L
        if (!resizeQueued.compareAndSet(false, true)) return
        try {
            d.asyncExec {
                resizeQueued.set(false)
                if (!closed && !d.isDisposed) {
                    embedded?.let { shell -> if (!shell.isDisposed) {
                        fitNativeParent(shell)
                        // Coalesced live follow-up: check the HWNDs again next frame
                        // if AWT's native peer has not committed its new size yet.
                        d.timerExec(16, resizeFollowUp)
                    } }
                }
            }
        } catch (e: RuntimeException) { resizeQueued.set(false); if (!closed) log("Resize enqueue: ${e.stackTraceToString()}") }
    }
    private var lastControllerFit = 0L
    private fun fitNativeParent(shell: Shell) {
        if (shell.isDisposed || standaloneMode) return
        val parent = OS.GetParent(shell.handle)
        if (parent == 0L) return
        val b = browser?.takeIf { !it.isDisposed && it.parent == shell }
        val child = b?.handle
        var changed = false
        // SWT's browser Resize handler updates WebView2 controller bounds using
        // the Browser HWND client rectangle, so no extra redraw or CSS scaling.
        NativeViewportFit.sync(parent, shell.handle, child, ::clientPixels) { handle, size ->
            changed = true
            OS.SetWindowPos(handle, 0L, 0, 0, size.width, size.height, OS.SWP_NOZORDER or OS.SWP_NOACTIVATE)
        }
        // A matching HWND rect alone does not prove the WebView2 controller consumed
        // its resize. Re-notify SWT on a geometry change or a slow heartbeat.
        val now = System.nanoTime()
        if (b != null && clientPixels(parent)?.usable == true && (changed || now - lastControllerFit >= 2_000_000_000L)) {
            lastControllerFit = now
            b.notifyListeners(SWT.Move, org.eclipse.swt.widgets.Event())
            b.notifyListeners(SWT.Resize, org.eclipse.swt.widgets.Event())
            if (changed) log("Viewport fit: parent=${clientPixels(parent)} shell=${clientPixels(shell.handle)} browser=${clientPixels(b.handle)}")
        }
    }
    private fun clientPixels(handle: Long): ClientPixels? {
        val rect = RECT()
        return if (OS.GetClientRect(handle, rect)) ClientPixels(rect.right - rect.left, rect.bottom - rect.top) else null
    }
    private fun installBrowser(d: Display, shell: Shell) {
        val b = Browser(shell, SWT.EDGE)
        check(b.browserType.equals("edge", true)) { "需要 Microsoft Edge WebView2 Runtime" }
        browser = b
        b.addLocationListener(object : LocationAdapter() {
            override fun changing(event: LocationEvent) {
                if (event.top && event.location != core.proxy.uiUrl && event.location != "about:blank") event.doit = false
            }
        })
        object : BrowserFunction(b, "__nativePost") {
            override fun function(arguments: Array<out Any?>): Any? {
                if (closed || b.isDisposed || b.url != core.proxy.uiUrl || arguments.size != 3) return null
                val method = arguments[0] as? String ?: return null
                val params = arguments[1] as? String ?: return null
                val id = (arguments[2] as? Number)?.toInt() ?: return null
                bridge.post(method, params, id); return null
            }
        }
        bridge.sendScript = { js -> onEdge(d, "script reply") { if (!b.isDisposed && browser === b && b.url == core.proxy.uiUrl) b.execute(js) } }
        b.addListener(SWT.MouseDown) { event ->
            if (event.button == 4 || event.button == 5) {
                val button=event.button-1
                val ctrl=event.stateMask and SWT.CTRL != 0;val alt=event.stateMask and SWT.ALT != 0;val shift=event.stateMask and SWT.SHIFT != 0
                onEdge(d, "mouse side button") { if(!b.isDisposed&&browser===b&&b.url==core.proxy.uiUrl)b.execute("if(window.nativeMouseSide)nativeMouseSide($button,$ctrl,$alt,$shift);") }
            }
        }
        b.addProgressListener(object : ProgressAdapter() {
            override fun completed(event: ProgressEvent) {
                if (closed || b.isDisposed || browser !== b) return
                log("WebView2 page completed; local=${b.url == core.proxy.uiUrl}")
                if (b.url == core.proxy.uiUrl) {
                    if (!standaloneMode) fitNativeParent(shell)
                    b.execute("if(typeof startUi==='function'){startUi();} if(typeof boot==='function'){boot();}")
                }
            }
        })
        b.addDisposeListener {
            if (browser === b) {
                browser = null; bridge.sendScript = null; ready = false
                if (!closed) {
                    lifecycle.log("Browser disposed without application shutdown")
                    updateStatus("网页窗口已关闭。可以手动重试，不会自动退出软件。")
                    SwingUtilities.invokeLater { if (!closed) { retry.isEnabled = true; separate.isEnabled = true; installRuntime.isEnabled = true; watchdog.stop() } }
                }
            }
        }
    }
    private fun navigate(shell: Shell) {
        if (closed || shell.isDisposed) return
        val b = browser ?: return
        if (b.isDisposed || b.shell != shell) return
        log("navigate local UI; shell=${shell.size.x}x${shell.size.y}")
        b.setUrl(core.proxy.uiUrl)
        // The first navigation can be dropped while the native controller is starting.
        shell.display.timerExec(4500) {
            if (!closed && !ready && !b.isDisposed && browser === b && b.url != core.proxy.uiUrl) b.setUrl(core.proxy.uiUrl)
        }
    }
    private fun openStandalone(d: Display) {
        if (closed || (standaloneMode && browser?.isDisposed == false)) return
        val oldBrowser = browser
        val oldSend = bridge.sendScript
        val oldMode = standaloneMode
        val oldReady = ready
        val oldWindow = bridge.standaloneWindow
        val oldFullscreen = bridge.standaloneFullscreen
        var newShell: Shell? = null
        try {
            ready = false
            standaloneMode = true
            SwingUtilities.invokeLater { separate.isEnabled = false; retry.isEnabled = false }
            val shell = Shell(d).apply { text = "优幕 ${AppTransfer.VERSION} · 兼容窗口"; layout = FillLayout(); setSize(1280,820) }
            newShell = shell
            installBrowser(d, shell)
            bridge.standaloneWindow = { action -> if (!d.isDisposed) d.asyncExec { if (!shell.isDisposed) when(action){"minimize"->shell.minimized=true;"maximize"->shell.maximized=!shell.maximized;"close"->shell.close();else->Unit} } }
            bridge.standaloneFullscreen = { on -> if (!d.isDisposed) d.asyncExec { if (!shell.isDisposed) shell.fullScreen = on } }
            shell.addListener(SWT.Close) {
                bridge.standaloneFullscreen = null;bridge.standaloneWindow=null
                if (!closed) {
                    lifecycle.log("Compatibility window close requested")
                    if (standaloneOnly) SwingUtilities.invokeLater { if (!closed) bridge.requestExit() }
                    else {
                        standaloneMode = false
                        updateStatus("独立窗口已关闭。可重试嵌入式界面或重新打开独立窗口。")
                        SwingUtilities.invokeLater { retry.isEnabled = true; separate.isEnabled = true }
                    }
                }
            }
            val area = d.primaryMonitor.clientArea
            shell.setSize(minOf(1280,area.width),minOf(820,area.height))
            val size = shell.size
            shell.setLocation(area.x+(area.width-size.x)/2,area.y+(area.height-size.y)/2)
            shell.open(); shell.layout(true,true)
            oldBrowser?.let { if (!it.isDisposed) it.dispose() }
            d.timerExec(200) { if (!closed) navigate(shell) }
            updateStatus("已打开独立 WebView2 窗口；请在该窗口操作。", -1, "优幕 · 正在启动界面", false, false)
        } catch (e: Throwable) {
            log("Compatibility window creation: ${e.stackTraceToString()}")
            browser = oldBrowser?.takeUnless { it.isDisposed }; bridge.sendScript = if (browser != null) oldSend else null
            standaloneMode = oldMode; ready = oldReady && browser != null
            bridge.standaloneWindow = oldWindow; bridge.standaloneFullscreen = oldFullscreen
            newShell?.let { if (!it.isDisposed) runCatching { it.dispose() } }
            SwingUtilities.invokeLater { if (!closed) { separate.isEnabled = true; retry.isEnabled = true } }
            updateStatus("独立窗口失败，可手动重试。日志：startup.log")
        }
    }
    fun stopEdge(): Thread? {
        closed = true; watchdog.stop()
        try { bridge.close() }
        finally { display?.let { d -> if (!d.isDisposed) runCatching { d.asyncExec {} } } }
        return edgeThread
    }
}

fun main(args: Array<String>) {
    val standaloneOnly = args.contains("--standalone-webview")
    val dataDir = File(System.getenv("APPDATA") ?: System.getProperty("user.home"), "UMoviePlayer")
    dataDir.mkdirs()
    val journal = DesktopLifecycle(dataDir)
    journal.installCrashHandler()
    journal.appLog("APP", "process start pid=${ProcessHandle.current().pid()} java=${System.getProperty("java.version")} os=${System.getProperty("os.name")} ${System.getProperty("os.version")}")
    val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
        journal.crash(thread, error)
        journal.log("Uncaught [${thread.name}]: ${error.stackTraceToString()}")
        previousHandler?.uncaughtException(thread, error) ?: error.printStackTrace()
    }
    val instanceFile=java.io.RandomAccessFile(File(dataDir,"instance.lock"),"rw")
    val instanceLock=runCatching { instanceFile.channel.tryLock() }.getOrElse {
        journal.log("Instance lock unavailable: ${it.stackTraceToString()}")
        instanceFile.close(); return
    }
    val activateFile=File(dataDir,"activate.request")
    if(instanceLock==null){journal.log("Secondary launch: request existing window activation");runCatching{activateFile.writeText(java.util.UUID.randomUUID().toString())};instanceFile.close();return}
    activateFile.delete()
    journal.start()
    Runtime.getRuntime().addShutdownHook(Thread({
        // Retain the channel/lock strongly for the process lifetime; OS releases it on termination.
        journal.log("Instance lock held at JVM shutdown: ${instanceLock.isValid && instanceFile.channel.isOpen}")
    }, "instance-lock-log"))
    Runtime.getRuntime().addShutdownHook(Thread({ journal.log("JVM shutdown hook; explicit=${journal.isStopping}") }, "lifecycle-log"))
    val core = Core(dataDir, "windows")
    core.proxy.uiReader = { name -> object {}.javaClass.getResourceAsStream("/$name")?.use { it.readBytes() } }
    core.webSniffer = { url, headers, timeoutMs -> com.umovie.core.WebSniff.sniffWithChromium(File(dataDir, "sniff-profiles"), url, headers, timeoutMs) }
    core.tvboxEngine.context = android.app.Application()
    core.tvboxEngine.jarClassLoader = { jar -> TvboxJvmLoader.classLoader(jar) }
    System.setProperty("org.eclipse.swt.browser.EdgeArgs", "--autoplay-policy=no-user-gesture-required")
    System.setProperty("org.eclipse.swt.browser.EdgeAllowSingleSignOnUsingOSPrimaryAccount", "false")
    System.setProperty("org.eclipse.swt.browser.EdgeDataDir", File(dataDir, "webview2").absolutePath)
    var panel: EdgePanel? = null
    var trayIcon: java.awt.TrayIcon? = null
    var awt: java.awt.Frame? = null
    SwingUtilities.invokeLater {
        fun restoreWindow(){
            if (!SwingUtilities.isEventDispatchThread()) { SwingUtilities.invokeLater { restoreWindow() }; return }
            if (journal.isStopping) return
            awt?.let{frame->frame.isVisible=true;frame.extendedState=frame.extendedState and java.awt.Frame.ICONIFIED.inv();frame.toFront();frame.requestFocus();panel?.refreshNativeFocus()}
        }
        val activationTimer=javax.swing.Timer(300){if(activateFile.exists() && awt!=null){activateFile.delete();journal.log("Activating existing window");restoreWindow()}}.apply{start()}
        fun shutdown(reason: String){
            if (!SwingUtilities.isEventDispatchThread()) { SwingUtilities.invokeLater { shutdown(reason) }; return }
            if (!journal.beginShutdown(reason)) return
            trayIcon?.let{runCatching{java.awt.SystemTray.getSystemTray().remove(it)}};trayIcon=null
            activationTimer.stop()
            // Hide the top-level frame before the child WebView is disposed, avoiding a black flash.
            awt?.isVisible=false
            val stopResult = runCatching { panel?.stopEdge() }.onFailure { journal.log("WebView stop request: ${it.stackTraceToString()}") }
            awt?.isVisible=false
            val edge = stopResult.getOrNull()
            // Do not wait for SWT/AWT native teardown while blocking the Swing event thread.
            Thread({
                var clean = stopResult.isSuccess
                try {
                    edge?.join(5000)
                    if (edge?.isAlive == true) { clean = false; journal.log("WebView2 teardown timed out during explicit shutdown") }
                    core.close()
                } catch (e: Throwable) { clean = false; journal.log("Shutdown cleanup: ${e.stackTraceToString()}") }
                finally {
                    journal.completeShutdown(clean)
                    // Keep the instance lock until the actual process exits.
                    SwingUtilities.invokeLater { awt?.dispose(); kotlin.system.exitProcess(if(clean) 0 else 1) }
                }
            }, "desktop-shutdown").start()
        }
        fun closeWindow(reason: String){
            if (!SwingUtilities.isEventDispatchThread()) { SwingUtilities.invokeLater { closeWindow(reason) }; return }
            if (journal.isStopping) return
            journal.log("Window close requested: $reason")
            val frame=awt
            if(!standaloneOnly&&frame!=null&&core.store.settings().optBoolean("closeToTray")){
                if (!java.awt.SystemTray.isSupported()) {
                    journal.log("System tray unsupported; minimizing instead")
                    frame.extendedState=frame.extendedState or java.awt.Frame.ICONIFIED; return
                }
                if(trayIcon==null){
                    try {
                    val img=object {}.javaClass.getResourceAsStream("/youmu-icon.png")!!.use{javax.imageio.ImageIO.read(it)}
                    val icon=java.awt.TrayIcon(img,"优幕");icon.isImageAutoSize=true
                    icon.addActionListener{restoreWindow()}
                    icon.addMouseListener(object:java.awt.event.MouseAdapter(){
                        override fun mouseReleased(e:java.awt.event.MouseEvent){if(e.button!=java.awt.event.MouseEvent.BUTTON3)return
                            javax.swing.SwingUtilities.invokeLater {
                                val menu=javax.swing.JDialog(null as java.awt.Frame?,false);menu.isUndecorated=true;menu.isAlwaysOnTop=true
                                val content=javax.swing.JPanel(java.awt.GridLayout(2,1));val open=javax.swing.JButton("打开优幕");val quit=javax.swing.JButton("退出软件")
                                val font=java.awt.Font("Microsoft YaHei UI",java.awt.Font.PLAIN,14);open.font=font;quit.font=font
                                content.add(open);content.add(quit);menu.contentPane=content;menu.pack();menu.setSize(180,80)
                                val pos=java.awt.MouseInfo.getPointerInfo().location;val bounds=java.awt.GraphicsEnvironment.getLocalGraphicsEnvironment().maximumWindowBounds
                                menu.setLocation(pos.x.coerceIn(bounds.x,(bounds.x+bounds.width-menu.width).coerceAtLeast(bounds.x)),(pos.y-menu.height).coerceIn(bounds.y,(bounds.y+bounds.height-menu.height).coerceAtLeast(bounds.y)))
                                open.addActionListener{menu.dispose();restoreWindow()};quit.addActionListener{menu.dispose();shutdown("tray quit") }
                                menu.addWindowFocusListener(object:java.awt.event.WindowAdapter(){override fun windowLostFocus(e:java.awt.event.WindowEvent){menu.dispose()}});menu.isVisible=true;menu.requestFocus()
                            }
                        }
                    })
                    java.awt.SystemTray.getSystemTray().add(icon);trayIcon=icon
                    } catch(e: Exception) {journal.log("Tray registration failed; minimizing instead: ${e.stackTraceToString()}");frame.extendedState=frame.extendedState or java.awt.Frame.ICONIFIED;return}
                }
                frame.isVisible=false; journal.log("Window hidden to tray; process remains active")
            }else shutdown(reason)
        }
        val frame=javax.swing.JFrame("优幕 ${AppTransfer.VERSION}")
        awt=frame
        frame.isUndecorated=true
        frame.isResizable=true
        frame.defaultCloseOperation=javax.swing.WindowConstants.DO_NOTHING_ON_CLOSE
        frame.minimumSize=java.awt.Dimension(360,240)
        frame.background=Color(14,16,19)
        val bridge=DesktopBridge(core,{closeWindow("web window close")},frame,{shutdown("explicit force exit")},journal::log)
        core.eventSink = { e, j -> bridge.emit(e, j) }
        val edgePanel=EdgePanel(core,bridge,dataDir,standaloneOnly,journal)
        panel=edgePanel
        frame.contentPane=edgePanel
        frame.addWindowListener(object:java.awt.event.WindowAdapter(){
            override fun windowClosing(e:java.awt.event.WindowEvent){closeWindow("native window close")}
            override fun windowActivated(e:java.awt.event.WindowEvent){panel?.refreshNativeFocus();bridge.reportWindowState()}
            override fun windowDeiconified(e:java.awt.event.WindowEvent){panel?.refreshNativeFocus();bridge.reportWindowState()}
        })
        frame.addWindowStateListener{panel?.refreshNativeFocus();bridge.reportWindowState()}
        runCatching{frame.iconImage=object {}.javaClass.getResourceAsStream("/youmu-icon.png")!!.use{javax.imageio.ImageIO.read(it)}}
        val area=java.awt.GraphicsEnvironment.getLocalGraphicsEnvironment().maximumWindowBounds
        frame.setSize(minOf(1280,area.width),minOf(820,area.height))
        frame.setLocationRelativeTo(null)
        frame.isVisible=true
        frame.validate()
    }
}

package com.umovie.desktop

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.awt.SwingPanel
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Window
import androidx.compose.ui.window.WindowPosition
import androidx.compose.ui.Alignment
import androidx.compose.ui.window.application
import androidx.compose.ui.window.rememberWindowState
import com.umovie.core.Core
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

/** Keep the Compose window, but never start Edge before the AWT peer is visible. */
private class EdgePanel(private val core: Core, private val bridge: DesktopBridge, private val dataDir: File, private val standaloneOnly: Boolean) : JPanel(BorderLayout()) {
    @Volatile private var display: Display? = null
    @Volatile private var closed = false
    @Volatile private var ready = false
    @Volatile private var embedded: Shell? = null
    @Volatile private var browser: Browser? = null
    private var started = false
    @Volatile private var standaloneMode = false
    private val status = JPanel(BorderLayout()).apply { background = Color(22,25,31) }
    private val message = JLabel("优幕 1.0.2 · 正在等待窗口显示…").apply { foreground = Color(232,234,237) }
    private val canvas = Canvas().apply { background = Color(14,16,19) }
    private val retry = JButton("重试")
    private val separate = JButton("独立 WebView2 窗口")
    private val watchdog = Timer(18000) {
        if (!ready) updateStatus("界面尚未就绪。可重试或使用独立窗口；日志：startup.log")
    }.apply { isRepeats = false }

    init {
        background = Color(14,16,19)
        val actions = JPanel().apply { add(retry); add(separate) }
        status.add(message, BorderLayout.CENTER); status.add(actions, BorderLayout.EAST)
        add(status, BorderLayout.NORTH); add(canvas, BorderLayout.CENTER)
        canvas.addHierarchyListener { event ->
            if ((event.changeFlags and HierarchyEvent.SHOWING_CHANGED.toLong()) != 0L) startWhenVisible()
        }
        canvas.addComponentListener(object : ComponentAdapter() {
            override fun componentShown(e: ComponentEvent) { startWhenVisible() }
            override fun componentResized(e: ComponentEvent) { startWhenVisible(); resizeEmbedded() }
        })
        retry.addActionListener {
            ready = false; updateStatus("正在重新加载…"); watchdog.restart()
            val d = display
            if (d != null && !d.isDisposed) runCatching { d.asyncExec { browser?.let { if (!it.isDisposed) it.setUrl(core.proxy.uiUrl) } } }
            else { started = false; startWhenVisible() }
        }
        separate.addActionListener {
            val d = display
            if (d != null && !d.isDisposed) runCatching { d.asyncExec { openStandalone(d) } }
            else updateStatus("WebView2 未初始化。请确认 Runtime 已安装后重试。")
        }
        bridge.onWindowLayout = { revalidate(); doLayout(); canvas.invalidate(); resizeEmbedded() }
        bridge.onUiReady = { json ->
            ready = true; log("UI ready: $json")
            SwingUtilities.invokeLater { watchdog.stop(); status.isVisible = standaloneMode; if (standaloneMode) message.text = "独立窗口已就绪，请在独立窗口操作。"; revalidate(); repaint(); resizeEmbedded() }
        }
        SwingUtilities.invokeLater { startWhenVisible() }
    }

    private fun log(s: String) {
        System.err.println("UMovieStartup: $s")
        runCatching { synchronized(dataDir) {
            val f = File(dataDir, "startup.log")
            if (f.length() > 128 * 1024) f.delete()
            f.appendText("${System.currentTimeMillis()} ${s.take(600)}\n")
        } }
    }
    private fun updateStatus(s: String) {
        log(s)
        SwingUtilities.invokeLater { status.isVisible = true; message.text = s; revalidate(); repaint() }
    }
    private fun startWhenVisible() {
        if (closed || started || !canvas.isShowing || canvas.width < 2 || canvas.height < 2) return
        started = true; watchdog.restart()
        Thread({
            try {
                val d = Display(); display = d
                try {
                    if (!closed) {
                        if (standaloneOnly) openStandalone(d) else {
                            val shell = SWT_AWT.new_Shell(d, canvas)
                            embedded = shell; shell.layout = FillLayout(); fitNativeParent(shell)
                            installBrowser(d, shell)
                            shell.isVisible = true; fitNativeParent(shell); shell.layout(true, true)
                            // Let WebView2 finish its controller creation after the peer is shown.
                            d.timerExec(200) { if (!shell.isDisposed) { fitNativeParent(shell); navigate(shell) } }
                        }
                        while (!closed && !d.isDisposed) { if (!d.readAndDispatch()) d.sleep() }
                    }
                } finally { if (!d.isDisposed) d.dispose(); display = null; browser = null; embedded = null }
            } catch (e: Throwable) {
                updateStatus("WebView2 初始化失败：${e.javaClass.simpleName} ${e.message ?: ""}。请检查 Runtime。")
                SwingUtilities.invokeLater { watchdog.stop(); started = false }
            }
        }, "webview2-ui").apply { isDaemon = true; start() }
    }
    private fun resizeEmbedded() {
        val d = display ?: return
        val w = canvas.width; val h = canvas.height
        if (d.isDisposed || w < 2 || h < 2) return
        runCatching { d.asyncExec {
            embedded?.let { shell -> if (!shell.isDisposed) {
                fitNativeParent(shell)
                // SWT_AWT also schedules a resize; reapply native bounds after it.
                d.timerExec(100) { if (!shell.isDisposed) fitNativeParent(shell) }
            } }
        } }
    }
    private fun fitNativeParent(shell: Shell) {
        if (shell.isDisposed) return
        val parent = OS.GetParent(shell.handle)
        if (parent == 0L) return
        val bounds = RECT()
        if (OS.GetClientRect(parent, bounds)) {
            val width = bounds.right - bounds.left
            val height = bounds.bottom - bounds.top
            if (width > 1 && height > 1) {
                OS.SetWindowPos(shell.handle, 0L, 0, 0, width, height, OS.SWP_NOZORDER or OS.SWP_NOACTIVATE)
                shell.layout(true, true)
                browser?.let { if (!it.isDisposed && it.parent == shell) { it.setBounds(shell.clientArea); it.redraw() } }
            }
        }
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
                if (b.url != core.proxy.uiUrl || arguments.size != 3) return null
                val method = arguments[0] as? String ?: return null
                val params = arguments[1] as? String ?: return null
                val id = (arguments[2] as? Number)?.toInt() ?: return null
                bridge.post(method, params, id); return null
            }
        }
        bridge.sendScript = { js -> if (!d.isDisposed) runCatching { d.asyncExec { if (!b.isDisposed) b.execute(js) } } }
        b.addProgressListener(object : ProgressAdapter() {
            override fun completed(event: ProgressEvent) {
                log("WebView2 page completed; local=${b.url == core.proxy.uiUrl}")
                if (b.url == core.proxy.uiUrl) b.execute("if(typeof startUi==='function'){startUi();} if(typeof boot==='function'){boot();}")
            }
        })
        b.addDisposeListener { if (browser === b) browser = null }
    }
    private fun navigate(shell: Shell) {
        if (closed || shell.isDisposed) return
        val b = browser ?: return
        if (b.isDisposed || b.shell != shell) return
        log("navigate local UI; shell=${shell.size.x}x${shell.size.y}")
        b.setUrl(core.proxy.uiUrl)
        // The first navigation can be dropped while the native controller is starting.
        shell.display.timerExec(4500) {
            if (!closed && !ready && !b.isDisposed && b.url != core.proxy.uiUrl) b.setUrl(core.proxy.uiUrl)
        }
    }
    private fun openStandalone(d: Display) {
        if (closed) return
        try {
            browser?.let { if (!it.isDisposed) it.dispose() }
            ready = false
            standaloneMode = true
            SwingUtilities.invokeLater { separate.isEnabled = false; retry.isEnabled = false }
            val shell = Shell(d).apply { text = "优幕 1.0.2 · 兼容窗口"; layout = FillLayout(); setSize(1280,820) }
            installBrowser(d, shell)
            bridge.standaloneWindow = { action -> if (!d.isDisposed) d.asyncExec { if (!shell.isDisposed) when(action){"minimize"->shell.minimized=true;"maximize"->shell.maximized=!shell.maximized;"close"->shell.close();else->Unit} } }
            bridge.standaloneFullscreen = { on -> if (!d.isDisposed) d.asyncExec { if (!shell.isDisposed) shell.fullScreen = on } }
            shell.addListener(SWT.Close) {
                bridge.standaloneFullscreen = null;bridge.standaloneWindow=null
                if (!closed) SwingUtilities.invokeLater { bridge.requestExit() }
            }
            val area = d.primaryMonitor.clientArea
            shell.setSize(minOf(1280,area.width),minOf(820,area.height))
            val size = shell.size
            shell.setLocation(area.x+(area.width-size.x)/2,area.y+(area.height-size.y)/2)
            shell.open(); shell.layout(true,true)
            d.timerExec(200) { navigate(shell) }
            updateStatus("已打开独立 WebView2 窗口；请在该窗口操作。")
        } catch (e: Throwable) { standaloneMode = false; SwingUtilities.invokeLater { separate.isEnabled = true; retry.isEnabled = true }; updateStatus("独立窗口失败：${e.message}") }
    }
    fun stopEdge() {
        closed = true; watchdog.stop(); bridge.close()
        display?.let { d -> if (!d.isDisposed) runCatching { d.asyncExec {} } }
    }
}

fun main(args: Array<String>) {
    val standaloneOnly = args.contains("--standalone-webview")
    val dataDir = File(System.getenv("APPDATA") ?: System.getProperty("user.home"), "UMoviePlayer")
    dataDir.mkdirs()
    val instanceFile=java.io.RandomAccessFile(File(dataDir,"instance.lock"),"rw")
    val instanceLock=runCatching { instanceFile.channel.tryLock() }.getOrNull()
    val activateFile=File(dataDir,"activate.request")
    if(instanceLock==null){runCatching{activateFile.writeText(java.util.UUID.randomUUID().toString())};instanceFile.close();return}
    activateFile.delete()
    val core = Core(dataDir, "windows")
    core.proxy.uiReader = { name -> object {}.javaClass.getResourceAsStream("/$name")?.use { it.readBytes() } }
    System.setProperty("org.eclipse.swt.browser.EdgeArgs", "--autoplay-policy=no-user-gesture-required")
    System.setProperty("org.eclipse.swt.browser.EdgeAllowSingleSignOnUsingOSPrimaryAccount", "false")
    System.setProperty("org.eclipse.swt.browser.EdgeDataDir", File(dataDir, "webview2").absolutePath)
    var panel: EdgePanel? = null
    var trayIcon: java.awt.TrayIcon? = null
    var awt: java.awt.Frame? = null
    application {
        fun restoreWindow(){awt?.let{frame->frame.isVisible=true;frame.extendedState=frame.extendedState and java.awt.Frame.ICONIFIED.inv();frame.toFront();frame.requestFocus()}}
        val activationTimer=remember { javax.swing.Timer(300){if(activateFile.exists() && awt!=null){activateFile.delete();restoreWindow()}}.apply{start()} }
        fun shutdown(){trayIcon?.let{runCatching{java.awt.SystemTray.getSystemTray().remove(it)}};trayIcon=null;activationTimer.stop();panel?.stopEdge();core.close();runCatching{instanceLock.release();instanceFile.close()};exitApplication()}
        fun closeWindow(){
            val frame=awt
            if(!standaloneOnly&&frame!=null&&core.store.settings().optBoolean("closeToTray")&&java.awt.SystemTray.isSupported()){
                if(trayIcon==null){
                    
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
                                open.addActionListener{menu.dispose();restoreWindow()};quit.addActionListener{menu.dispose();shutdown()}
                                menu.addWindowFocusListener(object:java.awt.event.WindowAdapter(){override fun windowLostFocus(e:java.awt.event.WindowEvent){menu.dispose()}});menu.isVisible=true;menu.requestFocus()
                            }
                        }
                    })
                    try{java.awt.SystemTray.getSystemTray().add(icon);trayIcon=icon}catch(_:Throwable){shutdown();return}
                }
                frame.isVisible=false
            }else shutdown()
        }
        val state = rememberWindowState(position = WindowPosition(Alignment.Center), size = DpSize(1280.dp, 820.dp))
        Window(onCloseRequest = { closeWindow() }, state = state, title = "优幕 1.0.2", undecorated = !standaloneOnly) {
            val awtWindow = window
            awt=awtWindow
            runCatching { awtWindow.iconImage=object {}.javaClass.getResourceAsStream("/youmu-icon.png")!!.use{javax.imageio.ImageIO.read(it)} }
            SwingPanel(modifier = Modifier.fillMaxSize(), factory = {
                EdgePanel(core, DesktopBridge(core, { closeWindow() }, awtWindow, { shutdown() }), dataDir, standaloneOnly).also { panel = it }
            })
        }
    }
}

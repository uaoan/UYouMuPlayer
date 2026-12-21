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

/** Start Edge only after the directly hosted AWT peer is visible. */
private class EdgePanel(private val core: Core, private val bridge: DesktopBridge, private val dataDir: File, private val standaloneOnly: Boolean, private val lifecycle: DesktopLifecycle) : JPanel(BorderLayout()) {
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
    private val status = JPanel(BorderLayout()).apply { background = Color(22,25,31) }
    private val message = JLabel("优幕 ${AppTransfer.VERSION} · 正在等待窗口显示…").apply { foreground = Color(232,234,237) }
    private val canvas = Canvas().apply { background = Color(14,16,19) }
    private val retry = JButton("重试")
    private val separate = JButton("独立 WebView2 窗口")
    private val watchdog = Timer(18000) {
        if (!ready) updateStatus("界面加载超时。可重试或使用独立窗口；日志：startup.log")
    }.apply { isRepeats = false }

    init {
        background = Color(14,16,19)
        status.isVisible = false
        val actions = JPanel().apply { add(retry); add(separate) }
        status.add(message, BorderLayout.CENTER); status.add(actions, BorderLayout.EAST)
        add(status, BorderLayout.NORTH); add(canvas, BorderLayout.CENTER)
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
        retry.addActionListener {
            ready = false; updateStatus("正在重新加载…"); watchdog.restart()
            val d = display
            if (d != null && !d.isDisposed) onEdge(d, "manual reload") {
                val b = browser
                if (b != null && !b.isDisposed) {
                    log("Manual WebView2 reload requested")
                    b.setUrl(core.proxy.uiUrl)
                } else {
                    val shell = embedded
                    if (shell != null && !shell.isDisposed) {
                        standaloneMode = false
                        installBrowser(d, shell)
                        fitNativeParent(shell)
                        navigate(shell)
                    } else if (standaloneOnly) openStandalone(d)
                    else updateStatus("原网页窗口已关闭，请使用独立 WebView2 窗口。")
                }
            }
            else startWhenVisible(manual = true)
        }
        separate.addActionListener {
            val d = display
            if (d != null && !d.isDisposed) onEdge(d, "open compatibility window") { openStandalone(d) }
            else updateStatus("WebView2 未初始化。请确认 Runtime 已安装后重试。")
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
                    if (!closed && firstReady) { watchdog.stop(); status.isVisible = standaloneMode; if (standaloneMode) message.text = "独立窗口已就绪，请在独立窗口操作。"; revalidate(); repaint(); resizeEmbedded() }
                }
            }
        }
        SwingUtilities.invokeLater { if (!closed) { watchdog.start(); startWhenVisible() } }
    }

    private fun log(s: String) {
        System.err.println("UMovieStartup: $s")
        runCatching { synchronized(dataDir) {
            val f = File(dataDir, "startup.log")
            if (f.length() > 512 * 1024) f.delete()
            f.appendText("${java.time.Instant.now()} pid=${ProcessHandle.current().pid()} ${s.take(16000)}\n")
        } }
    }
    private fun updateStatus(s: String) {
        log(s)
        SwingUtilities.invokeLater { if (!closed) { status.isVisible = true; message.text = s; revalidate(); repaint() } }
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
        if (closed || edgeThread?.isAlive == true || (attempted && !manual) || !canvas.isShowing || canvas.width < 2 || canvas.height < 2) return
        attempted = true
        ready = false; watchdog.restart()
        val worker = Thread({
            try {
                val d = Display(); display = d
                try {
                    if (!closed) {
                        if (standaloneOnly) openStandalone(d) else {
                            val originalListeners = canvas.componentListeners.toSet()
                            val shell = SWT_AWT.new_Shell(d, canvas)
                            // SWT 3.128 registers a synchronous ComponentListener that
                            // blocks the AWT EDT and rescales AWT coordinates again.
                            // Replace only that listener with our async native-pixel fit.
                            canvas.componentListeners.filter { it !in originalListeners && it.javaClass.name.startsWith("org.eclipse.swt.awt.SWT_AWT$") }.forEach { canvas.removeComponentListener(it) }
                            embedded = shell
                            // No FillLayout here: one physical-pixel sizing path owns both
                            // embedded HWNDs. The standalone shell still uses FillLayout.
                            fitNativeParent(shell)
                            installBrowser(d, shell)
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
                if (!closed) updateStatus("WebView2 初始化或运行失败：${e.javaClass.simpleName}。可手动重试；日志：startup.log")
            } finally {
                ready = false
                if (!closed) {
                    lifecycle.log("WebView2 worker stopped without application shutdown")
                    SwingUtilities.invokeLater {
                        if (!closed) { watchdog.stop(); retry.isEnabled = true; separate.isEnabled = true; status.isVisible = true; revalidate(); repaint() }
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
                    SwingUtilities.invokeLater { if (!closed) { retry.isEnabled = true; separate.isEnabled = true; watchdog.stop() } }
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
            updateStatus("已打开独立 WebView2 窗口；请在该窗口操作。")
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

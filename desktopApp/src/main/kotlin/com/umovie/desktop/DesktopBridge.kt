package com.umovie.desktop

import com.umovie.core.Core
import org.json.JSONObject
import java.awt.FileDialog
import java.awt.Frame
import java.io.File
import java.util.Base64
import java.util.concurrent.Executors
import javax.swing.SwingUtilities

class DesktopBridge(
    private val core: Core,
    private val exit: () -> Unit,
    private val awtWindow: java.awt.Window,
    private val forceExit: () -> Unit = exit,
    private val diagnostic: (String) -> Unit = {}
) {
    @Volatile var onUiReady: ((String) -> Unit)? = null
    @Volatile var onWindowLayout: (() -> Unit)? = null
    @Volatile var nativeOpen: ((String,Boolean,Boolean,String,File?) -> Array<File>)? = null
    private val pickingNative = java.util.concurrent.atomic.AtomicBoolean(false)
    private fun openNative(title:String,folders:Boolean=false,multiple:Boolean=false,accept:String="*/*",initial:File?=null):Array<File> {
        check(pickingNative.compareAndSet(false,true)){"已有文件选择窗口打开"}
        try { return (nativeOpen ?: error("Windows 文件选择器尚未就绪"))(title,folders,multiple,accept,initial) }
        finally { pickingNative.set(false) }
    }
    private var fullscreenBounds: java.awt.Rectangle? = null
    private var fullscreenState = Frame.NORMAL
    private var fullscreenDevice:java.awt.GraphicsDevice?=null
    @Volatile var standaloneFullscreen: ((Boolean) -> Unit)? = null
    @Volatile var standaloneWindow: ((String) -> Unit)? = null
    private var stagedUpdate: File? = null
    private val updating = java.util.concurrent.atomic.AtomicBoolean(false)
    private var pipEnabled=false
    private var pipPlaying=false
    private var miniBounds:java.awt.Rectangle?=null
    private var miniState=Frame.NORMAL
    private val closed = java.util.concurrent.atomic.AtomicBoolean(false)
    private var dragOffset:java.awt.Point?=null
    private var maxDragOrigin:java.awt.Point?=null
    private var resizeEdge:String?=null
    private var resizeOrigin:java.awt.Point?=null
    private var resizeBounds:java.awt.Rectangle?=null
    private var normalBounds:java.awt.Rectangle?=null
    private fun maximized()=(awtWindow as? Frame)?.let{it.extendedState and Frame.MAXIMIZED_BOTH != 0}?:false
    private fun windowState()=JSONObject().put("maximized",maximized()).put("nativeDecorated",standaloneWindow!=null)
    fun reportWindowState(){if(!closed.get())emit("windowState",windowState().toString())}
    private fun workArea():java.awt.Rectangle {
        val gc=awtWindow.graphicsConfiguration;val r=java.awt.Rectangle(gc.bounds);val i=java.awt.Toolkit.getDefaultToolkit().getScreenInsets(gc)
        r.x+=i.left;r.y+=i.top;r.width-=i.left+i.right;r.height-=i.top+i.bottom;return r
    }
    private fun toggleMaximize(frame:Frame){
        stopDrag()
        if(maximized()){frame.extendedState=Frame.NORMAL;normalBounds?.let{frame.bounds=it}}
        else{normalBounds=frame.bounds;frame.maximizedBounds=workArea();frame.extendedState=Frame.MAXIMIZED_BOTH}
        reportWindowState()
    }
    private val dragTimer = javax.swing.Timer(16) {
        if (!closed.get()) try { moveDraggedWindow() } catch (e: RuntimeException) { diagnostic("Window drag: ${e.stackTraceToString()}"); stopDrag() }
    }.apply { isCoalesce = true }
    private val focusListener = object : java.awt.event.WindowAdapter() {
        override fun windowLostFocus(e: java.awt.event.WindowEvent) { stopDrag() }
    }
    init {
        // A lost pointer-up during focus changes must not leave the native drag timer running.
        SwingUtilities.invokeLater { if (!closed.get()) awtWindow.addWindowFocusListener(focusListener) }
    }
    private fun moveDraggedWindow() {
        if (!awtWindow.isShowing) { stopDrag(); return }
        val pos = java.awt.MouseInfo.getPointerInfo()?.location ?: return
        val edge=resizeEdge;val origin=resizeOrigin;val bounds=resizeBounds
        if(edge!=null&&origin!=null&&bounds!=null){
            if(maximized()||fullscreenBounds!=null){stopDrag();return}
            val r=WindowResize.bounds(bounds,edge,pos.x-origin.x,pos.y-origin.y,awtWindow.minimumSize)
            if (awtWindow.bounds != r) {
                awtWindow.bounds = r
                // Force the Swing/Canvas layout during each live drag tick.
                onWindowLayout?.invoke() ?: awtWindow.validate()
            }
            return
        }
        val frame = awtWindow as? Frame
        val start=maxDragOrigin
        if(frame!=null&&maximized()&&start!=null){
            if(start.distance(pos)<6)return
            val ratio=((start.x-frame.x).toDouble()/frame.width.coerceAtLeast(1)).coerceIn(0.0,1.0)
            val r=normalBounds?:java.awt.Rectangle(frame.x,frame.y,1024,720)
            frame.extendedState=Frame.NORMAL;frame.setBounds(pos.x-(r.width*ratio).toInt(),pos.y-16,r.width,r.height)
            maxDragOrigin=null;dragOffset=java.awt.Point(pos.x-frame.x,pos.y-frame.y);reportWindowState()
        }
        val off = dragOffset ?: return
        if (maximized()) return
        val x = pos.x - off.x; val y = pos.y - off.y
        if (awtWindow.x != x || awtWindow.y != y) awtWindow.setLocation(x, y)
    }
    private fun stopDrag() { dragTimer.stop(); dragOffset = null; maxDragOrigin=null; resizeEdge=null;resizeOrigin=null;resizeBounds=null }
    private fun restoreMini() {
        val bounds=miniBounds?:return; miniBounds=null; awtWindow.isAlwaysOnTop=false; awtWindow.bounds=bounds
        (awtWindow as? Frame)?.extendedState=miniState
        emit("pip",JSONObject().put("on",false).toString())
    }
    private fun minimize() {
        val frame=awtWindow as? Frame?:return
        if(pipEnabled&&pipPlaying&&miniBounds==null){
            miniBounds=frame.bounds;miniState=frame.extendedState;frame.extendedState=Frame.NORMAL
            val area=frame.graphicsConfiguration.bounds;val insets=java.awt.Toolkit.getDefaultToolkit().getScreenInsets(frame.graphicsConfiguration)
            val w=400;val h=257;frame.setBounds(area.x+area.width-insets.right-w-16,area.y+area.height-insets.bottom-h-16,w,h);frame.isAlwaysOnTop=true
            emit("pip",JSONObject().put("on",true).toString())
        }else if(miniBounds!=null){restoreMini()}else frame.extendedState=frame.extendedState or Frame.ICONIFIED
    }
    fun requestExit() { if (!closed.get()) exit() }
    @Volatile var sendScript: ((String) -> Unit)? = null
    private val pool = Executors.newFixedThreadPool(8) { r -> Thread(r, "desktop-bridge").apply { isDaemon = true } }
    private val sourcePool = Executors.newCachedThreadPool { r -> Thread(r, "source-bridge").apply { isDaemon = true } }
    private val playbackPool=Executors.newFixedThreadPool(3){r->Thread(r,"playback-resolve").apply{isDaemon=true}}
    private val nativeCorePool=Executors.newCachedThreadPool{ r -> Thread(r, "win-native-core").apply { isDaemon = true } }
    private val winNativePlayer by lazy { WinNativePlayer(core.store.dir.absolutePath, diagnostic) }
    fun close() {
        if (!closed.compareAndSet(false, true)) return
        val clearWindowHooks = Runnable { stopDrag(); fullscreenDevice?.let{if(it.fullScreenWindow===awtWindow)it.fullScreenWindow=null};fullscreenDevice=null;awtWindow.removeWindowFocusListener(focusListener) }
        if (SwingUtilities.isEventDispatchThread()) clearWindowHooks.run() else SwingUtilities.invokeLater(clearWindowHooks)
        sendScript = null; onUiReady = null; onWindowLayout = null; nativeOpen = null
        standaloneWindow = null; standaloneFullscreen = null
        runCatching { winNativePlayer.closeAll() }
        pool.shutdownNow(); sourcePool.shutdownNow(); playbackPool.shutdownNow(); nativeCorePool.shutdownNow()
    }

    private fun failed(id: Int, label: String, error: RuntimeException) {
        diagnostic("Bridge $label: ${error.stackTraceToString()}")
        if (!closed.get()) resolve(id, JSONObject().put("ok", false).put("error", "操作失败，请重试").toString())
    }

    private fun onEdt(id: Int, label: String, action: () -> Unit) {
        SwingUtilities.invokeLater {
            if (!closed.get()) try { action() } catch (e: RuntimeException) { failed(id, label, e) }
        }
    }

    fun post(method: String, params: String, id: Int) {
        if (closed.get()) return
        try {
            if (method.startsWith("device.")) {
                handleDevice(method, params, id)
                return
            }
            if (method.startsWith("winPlayer.")) {
                nativeCorePool.execute {
                    try {
                        val pj = runCatching { JSONObject(params) }.getOrDefault(JSONObject())
                        val r = if (method == "winPlayer.pickExternalKernel") {
                            val mode = pj.optString("mode", "dir")
                            val folders = mode != "dll"
                            val files = openNative(
                                if (folders) "选择外部播放内核文件夹（含 libvlc.dll 或 libmpv-2.dll）" else "选择内核库文件（libvlc.dll / libmpv-2.dll）",
                                folders = folders, accept = if (folders) "*/*" else ".dll"
                            )
                            val f = files.firstOrNull()
                            if (f == null) JSONObject().put("ok", true).put("cancelled", true)
                            else winNativePlayer.addExternalKernel(f.absolutePath, pj.optString("name", ""))
                        } else winNativePlayer.handle(method, pj)
                        if (r.optBoolean("ok", true)) ok(id, r) else resolve(id, r.toString())
                    } catch (t: Throwable) {
                        resolve(id, JSONObject().put("ok", false).put("error", t.message ?: "原生播放器调用失败").toString())
                    }
                }
                return
            }
            if (method.startsWith("winMpv.")) {
                MpvBridge.scriptEval = { code -> SwingUtilities.invokeLater { sendScript?.invoke(code) } }
                pool.execute {
                    try {
                        val pj = runCatching { JSONObject(params) }.getOrDefault(JSONObject())
                        val mj = MpvBridge.handle(method, pj)
                        if (mj.optBoolean("ok")) ok(id, mj) else resolve(id, mj.toString())
                    } catch (e: Throwable) {
                        resolve(id, JSONObject().put("ok", false).put("error", e.message ?: "mpv error").toString())
                    }
                }
                return
            }
            val targetPool = when {
                method == "source.resolve" || method == "proxy.prepare" || method == "downloads.play" -> playbackPool
                method == "source.catalog" || method == "source.categories" || method == "source.search" || method == "source.detail" || method.startsWith("tvbox.") -> sourcePool
                else -> pool
            }
            targetPool.execute {
                if (!closed.get()) try { resolve(id, core.dispatch(method, params)) }
                catch (e: RuntimeException) { failed(id, method, e) }
            }
        } catch (e: RuntimeException) { if (!closed.get()) failed(id, method, e) }
    }

    private fun resolve(id: Int, resultJson: String) {
        if (!closed.get()) sendScript?.invoke("window.__resolve($id, ${JSONObject.quote(resultJson)})")
    }

    private fun ok(id: Int, data: Any?) {
        resolve(id, JSONObject().put("ok", true).put("data", data ?: JSONObject.NULL).toString())
    }

    fun emit(event: String, json: String) {
        if (!closed.get()) sendScript?.invoke("window.__emit(${JSONObject.quote(event)}, ${JSONObject.quote(json)})")
    }

    private fun handleDevice(method: String, params: String, id: Int) {
        val p = runCatching { JSONObject(params) }.getOrElse { JSONObject() }
        when (method) {
            "device.savePoster" -> pool.execute {
                try { val raw=p.getString("png");require(raw.length<=12*1024*1024){"图片过大"};val bytes=java.util.Base64.getDecoder().decode(raw);require(bytes.size in 8..8*1024*1024 && bytes.take(8).map{it.toInt() and 255}==listOf(137,80,78,71,13,10,26,10)){"无效 PNG 图片"};val name=p.optString("name","影视封面").map{if(it.isLetterOrDigit()||it=='-'||it=='_'||it==' ')it else '_'}.joinToString("").take(80).ifBlank{"影视封面"}+".png";var selected:File?=null;SwingUtilities.invokeAndWait{val d=FileDialog(awtWindow as? Frame,"保存图片",FileDialog.SAVE);d.file=name;d.isVisible=true;if(d.directory!=null&&d.file!=null){val filename=d.file;selected=File(d.directory,if(filename.endsWith(".png",true))filename else filename+".png")};d.dispose()};val file=selected;if(file==null){ok(id,false)}else{file.writeBytes(bytes);ok(id,true);emit("posterSaved",JSONObject().put("ok",true).toString())} }catch(e:Throwable){resolve(id,JSONObject().put("ok",false).put("error",e.message?:"保存图片失败").toString())}
            }
            "device.saveBackup" -> {
                ok(id,true)
                pool.execute { try { var selected:File?=null;SwingUtilities.invokeAndWait { val d=FileDialog(awtWindow as? Frame,"导出优幕备份",FileDialog.SAVE);d.file=if(p.optString("kind")=="layout")"调整界面.json" else "优幕-观看记录-${System.currentTimeMillis()}.json";d.isVisible=true;if(d.directory!=null&&d.file!=null)selected=File(d.directory,d.file);d.dispose() };val f=selected;if(f==null)emit("backupSaved",JSONObject().put("cancelled",true).toString()) else { f.writeText(p.getString("text"),Charsets.UTF_8);emit("backupSaved",JSONObject().put("ok",true).put("path",f.absolutePath).toString()) } }
                    catch(e:Throwable){emit("backupSaved",JSONObject().put("error",e.message?:"保存失败").toString())} }
            }
            "device.openExternal" -> pool.execute {
                runCatching{val uri=java.net.URI(p.getString("url"));require(uri.scheme in listOf("https","http")&&uri.host!=null);java.awt.Desktop.getDesktop().browse(uri);ok(id,true)}.onFailure{resolve(id,JSONObject().put("ok",false).put("error","无法打开浏览器").toString())}
            }
            "device.webDialog" -> {
                try {
                    val u = p.optString("url").trim()
                    require(u.startsWith("http://") || u.startsWith("https://")) { "链接无效" }
                    Thread({ openDesktopWebAuth(u, p, id) }, "sw-view-auth-window").apply { isDaemon = true }.start()
                } catch (e: Throwable) {
                    resolve(id, JSONObject().put("ok", false).put("error", e.message ?: "无法打开网页").toString())
                }
            }
            "device.downloadUpdate" -> {
                if(!updating.compareAndSet(false,true)){resolve(id,JSONObject().put("ok",false).put("error","正在下载更新").toString());return}
                stagedUpdate=null;ok(id,true)
                pool.execute { try{val f=core.remoteApp.download{received,total->emit("updateProgress",JSONObject().put("received",received).put("total",total).toString())};stagedUpdate=f;emit("updateFinished",JSONObject().put("ok",true).put("path",f.name).toString())}catch(e:Throwable){emit("updateFinished",JSONObject().put("error",e.message?:"下载失败").toString())}finally{updating.set(false)} }
            }
            "device.installUpdate" -> pool.execute {
                try { val f=stagedUpdate?:error("请先下载更新")
                    val pb=ProcessBuilder("powershell.exe","-NoProfile","-NonInteractive","-Command","(Get-AuthenticodeSignature -LiteralPath \$env:YOUMU_UPDATE_FILE).Status.ToString()")
                    pb.environment()["YOUMU_UPDATE_FILE"]=f.absolutePath;pb.redirectErrorStream(true);val proc=pb.start();val finished=proc.waitFor(20,java.util.concurrent.TimeUnit.SECONDS);if(!finished)proc.destroyForcibly();val valid=finished&&proc.exitValue()==0&&proc.inputStream.bufferedReader().use{it.readText().trim()}=="Valid"
                    if(!valid){java.awt.Desktop.getDesktop().open(f.parentFile);error("安装包未通过 Windows 数字签名验证，已打开下载目录，不会自动执行")}
                    var agreed=false;SwingUtilities.invokeAndWait{agreed=javax.swing.JOptionPane.showConfirmDialog(awtWindow,"安装包已通过 Windows 数字签名验证。请确认发布者可信，是否启动安装程序？","优幕更新",javax.swing.JOptionPane.YES_NO_OPTION)==javax.swing.JOptionPane.YES_OPTION}
                    if(agreed)java.awt.Desktop.getDesktop().open(f);ok(id,agreed)
                }catch(e:Throwable){resolve(id,JSONObject().put("ok",false).put("error",e.message?:"无法启动安装程序").toString())}
            }
            "device.pipState" -> onEdt(id, method) {
                pipEnabled=p.optBoolean("enabled");pipPlaying=p.optBoolean("playing");if(!pipEnabled)restoreMini();ok(id,true)
            }
            "device.window" -> onEdt(id, method) {
                val a=p.optString("action");val stand=standaloneWindow
                if (a == "close") diagnostic("Explicit device.window close")
                if(stand!=null){if(a=="state")ok(id,JSONObject().put("nativeDecorated",true).put("maximized",false)) else {stand(a);ok(id,true)};return@onEdt}
                val frame=awtWindow as? Frame
                when(a){
                    "minimize" -> minimize()
                    "maximize" -> if(miniBounds!=null)restoreMini() else if(frame!=null&&fullscreenBounds==null)toggleMaximize(frame)
                    "close" -> {restoreMini();exit()}
                    "state" -> {ok(id,windowState());return@onEdt}
                    "resizeStart" -> {stopDrag();val edge=p.optString("edge");if(!maximized()&&fullscreenBounds==null&&edge in WindowResize.edges){resizeOrigin=java.awt.MouseInfo.getPointerInfo()?.location;resizeBounds=awtWindow.bounds;resizeEdge=edge;if(resizeOrigin!=null)dragTimer.start()}}
                    "dragStart" -> {stopDrag();val pos=java.awt.MouseInfo.getPointerInfo()?.location;if(pos!=null&&fullscreenBounds==null){
                        if(frame!=null&&maximized())maxDragOrigin=pos
                        dragOffset=java.awt.Point(pos.x-awtWindow.x,pos.y-awtWindow.y);dragTimer.start()
                    }}
                    "drag" -> Unit
                    "dragEnd" -> { moveDraggedWindow(); stopDrag() }
                }
                ok(id,true)
            }
            "device.uiReady" -> {
                if (p.optInt("width") > 1 && p.optInt("height") > 1) onUiReady?.invoke(p.toString())
                ok(id, true)
            }
            "device.chooseDownloadFolder" -> pool.execute {
                try {
                    val current = File(core.downloads.path())
                    val dir = openNative("选择视频下载文件夹（支持其他磁盘）",folders=true,initial=current).firstOrNull()
                    ok(id, if (dir == null) JSONObject.NULL else core.downloads.changePath(dir))
                } catch (e: Exception) {
                    resolve(id, JSONObject().put("ok",false).put("error","无法更改下载位置：${e.message ?: "请检查文件夹权限"}").toString())
                }
            }
            "device.openCacheFolder" -> onEdt(id, method) {
                runCatching { java.awt.Desktop.getDesktop().open(File(core.downloads.path()));ok(id,true) }.onFailure { resolve(id,JSONObject().put("ok",false).put("error","无法打开缓存目录：${it.message}").toString()) }
            }
            "device.copy" -> onEdt(id, method) {
                runCatching {
                    java.awt.Toolkit.getDefaultToolkit().systemClipboard.setContents(java.awt.datatransfer.StringSelection(p.optString("text")), null)
                    ok(id, true)
                }.onFailure { resolve(id, JSONObject().put("ok", false).put("error", "剪贴板暂时不可用").toString()) }
            }
            "device.brightness", "device.volume" -> ok(id, JSONObject().put("value", 1))
            "device.keepScreenOn", "device.orientation" -> ok(id, true)
            "device.fullscreen" -> {
                val on = p.optBoolean("on", false)
                val standalone = standaloneFullscreen
                if (standalone != null) { standalone(on); ok(id, true); return }
                onEdt(id, method) {
                    runCatching {
                        val frame = awtWindow as? Frame
                        if (on && fullscreenBounds == null) {
                            fullscreenBounds = awtWindow.bounds
                            fullscreenState = frame?.extendedState ?: Frame.NORMAL
                            frame?.extendedState = Frame.NORMAL
                            val device=awtWindow.graphicsConfiguration.device
                            fullscreenDevice=device;device.fullScreenWindow=awtWindow
                        } else if (!on) {
                            fullscreenDevice?.let{if(it.fullScreenWindow===awtWindow)it.fullScreenWindow=null};fullscreenDevice=null
                            fullscreenBounds?.let { awtWindow.bounds = it }
                            frame?.extendedState = fullscreenState
                            fullscreenBounds = null
                        }
                        awtWindow.validate(); awtWindow.repaint()
                        onWindowLayout?.invoke()
                        listOf(80,250,600).forEach { delay -> javax.swing.Timer(delay) { if (!closed.get()) onEdt(id, method) { onWindowLayout?.invoke(); emit("windowLayout", "{}") } }.apply { isRepeats=false; start() } }
                    }
                }
                ok(id, true)
            }
            "device.exportLiveSources" -> {
                ok(id,true)
                pool.execute { try {
                    val a=p.getJSONArray("ids");val ids=(0 until a.length()).map{a.getString(it)}
                    val bytes=core.liveSources.zip(ids.toSet());var dest:File?=null
                    SwingUtilities.invokeAndWait { val d=FileDialog(awtWindow as? Frame,"导出直播源",FileDialog.SAVE);d.file="优幕-直播源.zip";d.isVisible=true;if(d.directory!=null&&d.file!=null)dest=File(d.directory,if(d.file.endsWith(".zip",true))d.file else d.file+".zip");d.dispose() }
                    if(dest==null)emit("liveSourcesExported",JSONObject().put("cancelled",true).toString()) else {dest!!.writeBytes(bytes);emit("liveSourcesExported",JSONObject().put("ok",true).toString())}
                }catch(e:Throwable){emit("liveSourcesExported",JSONObject().put("error",e.message?:"导出失败").toString())} }
            }
            "device.exportThemeZip" -> {
                ok(id,true)
                pool.execute { try {
                    val bytes=java.util.Base64.getDecoder().decode(p.optString("base64"))
                    val rawName=p.optString("name").ifBlank{"优幕-主题.zip"}.replace(Regex("[\\\\/:*?\"<>|]"),"_")
                    val defName=if(rawName.endsWith(".zip",true))rawName else "$rawName.zip"
                    var dest:File?=null
                    SwingUtilities.invokeAndWait { val d=FileDialog(awtWindow as? Frame,"导出主题外观",FileDialog.SAVE);d.file=defName;d.isVisible=true;if(d.directory!=null&&d.file!=null)dest=File(d.directory,if(d.file.endsWith(".zip",true))d.file else d.file+".zip");d.dispose() }
                    if(dest==null)emit("themeExported",JSONObject().put("cancelled",true).toString()) else {dest!!.writeBytes(bytes);emit("themeExported",JSONObject().put("ok",true).put("path",dest!!.absolutePath).toString())}
                }catch(e:Throwable){emit("themeExported",JSONObject().put("error",e.message?:"导出失败").toString())} }
            }
            "device.exportModules" -> {
                ok(id,true)
                pool.execute { try {
                    val a=p.getJSONArray("ids");val ids=(0 until a.length()).map{a.getString(it)}
                    val bundle=core.modules.exportBundle(ids);val bytes=bundle.bytes;var dest:File?=null
                    SwingUtilities.invokeAndWait { val d=FileDialog(awtWindow as? Frame,"导出视频源",FileDialog.SAVE);d.file=bundle.fileName;d.isVisible=true;if(d.directory!=null&&d.file!=null)dest=File(d.directory,if(d.file.endsWith(".zip",true))d.file else d.file+".zip");d.dispose() }
                    if(dest==null)emit("moduleExported",JSONObject().put("cancelled",true).toString()) else {dest!!.writeBytes(bytes);emit("moduleExported",JSONObject().put("ok",true).toString())}
                }catch(e:Throwable){emit("moduleExported",JSONObject().put("error",e.message?:"导出失败").toString())} }
            }
            "device.importModuleFolders", "device.importModuleZips" -> {
                ok(id,true)
                pool.execute { try {
                    val folders=method.endsWith("Folders")
                    val selected=openNative(if(folders)"选择视频源文件夹" else "选择 ZIP 模块包",folders=folders,multiple=true,accept=if(folders)"*/*" else ".zip")
                    val result=org.json.JSONArray();var installed=0
                    for(f in selected)try{if(folders){val mf=File(f,"manifest.json");val js=File(f,"main.js");require(mf.isFile&&js.isFile&&mf.length()<=8*1024*1024&&js.length()<=8*1024*1024){"缺少模块文件或文件过大"};core.modules.installFiles(mf.readText(),js.readText());installed++}else{require(f.length()<=com.umovie.core.ModuleStore.MAX_BUNDLE){"ZIP 超过 32MB"};val r=core.modules.importBundle(f.readBytes());installed+=r.getJSONArray("installed").length();val failed=r.getJSONArray("failed");for(i in 0 until failed.length())result.put(failed.getJSONObject(i))}}catch(e:Exception){result.put(JSONObject().put("id",f.name).put("error",e.message?:"导入失败"))}
                    emit("moduleImported",JSONObject().put("cancelled",selected.isEmpty()).put("installed",installed).put("failed",result).toString())
                }catch(e:Throwable){emit("moduleImported",JSONObject().put("error",e.message?:"导入失败").toString())} }
            }
            "device.pickFile" -> {
                val accept = p.optString("accept", "*/*")
                ok(id, JSONObject().put("pending", true))
                pool.execute {
                    val selected=try { openNative("选择导入文件",multiple=p.optBoolean("multiple"),accept=accept) }
                    catch(e:Throwable){emit("filePicked",JSONObject().put("cancelled",true).put("error",e.message?:"无法打开文件选择器").toString());return@execute}
                    val chosen=selected.firstOrNull()
                    if(p.optBoolean("multiple")) {
                        try {
                            if(selected.isEmpty())emit("filePicked",JSONObject().put("cancelled",true).toString())
                            else {
                                require(selected.size==2){"请选择恰好两个文件"}
                                val files=org.json.JSONArray()
                                for(f in selected){require(f.length()<=8*1024*1024){"文件超过 8MB"};val bytes=f.readBytes();require(bytes.size<=8*1024*1024){"文件超过 8MB"};files.put(JSONObject().put("name",f.name).put("text",String(bytes,Charsets.UTF_8)))}
                                emit("filePicked",JSONObject().put("files",files).toString())
                            }
                        }catch(e:Throwable){emit("filePicked",JSONObject().put("cancelled",true).put("error",e.message?:"读取失败").toString())}
                        return@execute
                    }
                    val f = chosen
                    if (f == null) {
                        emit("filePicked", JSONObject().put("cancelled", true).toString())
                    } else {
                        try {
                            require(f.length() <= 8 * 1024 * 1024) { "文件超过 8MB" }
                            val bytes = f.readBytes()
                            if (bytes.size > 8 * 1024 * 1024) throw IllegalArgumentException("文件超过 8MB")
                            val o = JSONObject()
                            o.put("name", f.name)
                            o.put("base64", Base64.getEncoder().encodeToString(bytes))
                            o.put("text", String(bytes, Charsets.UTF_8))
                            emit("filePicked", o.toString())
                        } catch (e: Throwable) {
                            emit("filePicked", JSONObject().put("cancelled", true).put("error", e.message ?: "读取失败").toString())
                        }
                    }
                }
            }
            "device.exit" -> {
                ok(id, true)
                onEdt(id, method) {
                    diagnostic("Explicit device.exit; force=${p.optBoolean("force")}")
                    if(p.optBoolean("force")) forceExit() else exit()
                }
            }
            else -> ok(id, JSONObject().put("unsupported", true))
        }
    }

    private fun openDesktopWebAuth(startUrl: String, p: JSONObject, id: Int) {
        val result = java.util.concurrent.atomic.AtomicReference<JSONObject?>(null)
        try {
            System.setProperty("org.eclipse.swt.browser.DefaultType", "edge")
            val disp = org.eclipse.swt.widgets.Display()
            val shell = org.eclipse.swt.widgets.Shell(disp)
            shell.text = p.optString("title", "网页授权 - 扫码 / APP 登录")
            shell.setSize(1100, 820)
            shell.setLayout(org.eclipse.swt.layout.GridLayout(1, false))
            val top = org.eclipse.swt.widgets.Composite(shell, org.eclipse.swt.SWT.NONE)
            top.layoutData = org.eclipse.swt.layout.GridData(org.eclipse.swt.layout.GridData.FILL_HORIZONTAL)
            top.layout = org.eclipse.swt.layout.RowLayout()
            val hint = org.eclipse.swt.widgets.Label(top, org.eclipse.swt.SWT.NONE)
            hint.text = "  在网页中完成扫码或登录，检测到网盘 Cookie 后自动完成并保存  "
            val btnOk = org.eclipse.swt.widgets.Button(top, org.eclipse.swt.SWT.PUSH)
            btnOk.text = "完成授权"
            val btnExt = org.eclipse.swt.widgets.Button(top, org.eclipse.swt.SWT.PUSH)
            btnExt.text = "外部浏览器打开"
            val btnClose = org.eclipse.swt.widgets.Button(top, org.eclipse.swt.SWT.PUSH)
            btnClose.text = "取消"
            val browser = org.eclipse.swt.browser.Browser(shell, org.eclipse.swt.SWT.BORDER)
            browser.layoutData = org.eclipse.swt.layout.GridData(org.eclipse.swt.layout.GridData.FILL_BOTH)
            runCatching { shell.pack(); shell.setSize(1100, 820) }

            val done = java.util.concurrent.atomic.AtomicBoolean(false)
            val pan = p.optString("pan", "")
            val checkUrls = arrayListOf(startUrl)
            val cu = p.optJSONArray("checkUrls")
            if (cu != null) for (i in 0 until cu.length()) { val s = cu.optString(i); if (s.isNotBlank() && !checkUrls.contains(s)) checkUrls.add(s) }
            if (pan == "quark" || pan.isEmpty()) for (u in listOf("https://pan.quark.cn/", "https://uop.quark.cn/", "https://drive.uc.cn/")) if (!checkUrls.contains(u)) checkUrls.add(u)
            if (pan == "baidu" || pan.isEmpty()) for (u in listOf("https://pan.baidu.com/")) if (!checkUrls.contains(u)) checkUrls.add(u)

            val watchGroups = arrayListOf<Pair<String, List<String>>>()
            val wArr = p.optJSONArray("watch")
            if (wArr != null) {
                for (i in 0 until wArr.length()) {
                    val wo = wArr.optJSONObject(i) ?: continue
                    val wu = wo.optString("url").ifEmpty { startUrl }
                    val ks = arrayListOf<String>()
                    val ka = wo.optJSONArray("keys")
                    if (ka != null) for (j in 0 until ka.length()) { val k = ka.optString(j); if (k.isNotBlank()) ks.add(k) }
                    if (ks.isNotEmpty()) { watchGroups.add(Pair(wu, ks)); if (!checkUrls.contains(wu)) checkUrls.add(wu) }
                }
            }

            fun readAllCookies(): String {
                val map = LinkedHashMap<String, String>()
                for (u in checkUrls) {
                    val ck = runCatching { org.eclipse.swt.browser.Browser.getCookie(u, "") }.getOrNull().orEmpty()
                    for (part in ck.split(";")) { val t = part.trim(); val eq = t.indexOf('='); if (eq > 0) map[t.substring(0, eq).trim()] = t.substring(eq + 1).trim() }
                }
                runCatching { browser.evaluate("document.cookie") as? String }.getOrNull().orEmpty().let { ck ->
                    for (part in ck.split(";")) { val t = part.trim(); val eq = t.indexOf('='); if (eq > 0) map[t.substring(0, eq).trim()] = t.substring(eq + 1).trim() }
                }
                return map.entries.joinToString("; ") { it.key + "=" + it.value }
            }
            fun isLoggedInCk(ck: String): Boolean {
                if (ck.length < 10) return false
                return when (pan) {
                    "quark", "uc" -> ck.contains("kps=") || ck.contains("__kps=")
                    "baidu" -> ck.contains("BDUSS=")
                    "bili" -> ck.contains("SESSDATA=")
                    "ali" -> ck.contains("cookie_token=") || ck.contains("refresh_token=")
                    "pan123" -> ck.contains("token=")
                    else -> false
                }
            }
            fun finish(obj: JSONObject) {
                if (done.compareAndSet(false, true)) {
                    result.set(obj)
                    runCatching { disp.asyncExec { runCatching { shell.dispose() } } }
                }
            }
            val baselineWatch = HashMap<Pair<String, List<String>>, Map<String, String>>()
            var baselineMain: String? = null
            var baselineCaptured = false
            var ticks = 0

            btnOk.addListener(org.eclipse.swt.SWT.Selection) {
                val ck = readAllCookies()
                finish(JSONObject().put("ok", true).put("closed", false).put("loggedIn", isLoggedInCk(ck) || ck.length > 10).put("cookie", ck).put("pan", pan))
            }
            btnExt.addListener(org.eclipse.swt.SWT.Selection) {
                runCatching { java.awt.Desktop.getDesktop().browse(java.net.URI(startUrl)) }
            }
            btnClose.addListener(org.eclipse.swt.SWT.Selection) { runCatching { shell.dispose() } }
            shell.addListener(org.eclipse.swt.SWT.Close) { finish(JSONObject().put("ok", true).put("closed", true).put("cookie", result.get()?.optString("cookie").orEmpty())) }

            browser.setUrl(startUrl)
            shell.open()
            val deadline = System.currentTimeMillis() + 300_000L
            while (!shell.isDisposed && !done.get() && System.currentTimeMillis() < deadline) {
                if (!disp.readAndDispatch()) Thread.sleep(12)
                ticks++
                if (ticks % 85 == 0) {
                    try {
                        val ckNow = readAllCookies()
                        if (!baselineCaptured) {
                            baselineMain = ckNow
                            for (g in watchGroups) {
                                val vals = HashMap<String, String>()
                                val raw = runCatching { org.eclipse.swt.browser.Browser.getCookie(g.first, "") }.getOrNull().orEmpty()
                                for (part in raw.split(";")) { val t = part.trim(); val eq = t.indexOf('='); if (eq > 0) vals[t.substring(0, eq).trim()] = t.substring(eq + 1).trim() }
                                baselineWatch[g] = vals
                            }
                            baselineCaptured = true
                        } else {
                            val watchHit = watchGroups.any { g ->
                                val cur = HashMap<String, String>()
                                val raw = runCatching { org.eclipse.swt.browser.Browser.getCookie(g.first, "") }.getOrNull().orEmpty()
                                for (part in raw.split(";")) { val t = part.trim(); val eq = t.indexOf('='); if (eq > 0) cur[t.substring(0, eq).trim()] = t.substring(eq + 1).trim() }
                                val ini = baselineWatch[g] ?: emptyMap()
                                g.second.all { cur[it].orEmpty().isNotEmpty() } && g.second.any { cur[it].orEmpty() != ini[it].orEmpty() }
                            }
                            val bm = baselineMain
                            val panFresh = pan.isNotEmpty() && isLoggedInCk(ckNow) && (bm.isNullOrEmpty() || !isLoggedInCk(bm) || ckNow != bm)
                            if (watchHit || panFresh) {
                                hint.text = "  已检测到登录 Cookie，正在保存…  "
                                finish(JSONObject().put("ok", true).put("closed", false).put("loggedIn", true).put("cookie", ckNow).put("pan", pan))
                                break
                            }
                        }
                    } catch (_: Throwable) {}
                }
            }
            if (!shell.isDisposed) {
                val lastCk = runCatching { readAllCookies() }.getOrDefault("")
                if (result.get() == null && lastCk.length > 10 && (isLoggedInCk(lastCk) || panFreshAny(lastCk))) {
                    result.set(JSONObject().put("ok", true).put("closed", true).put("loggedIn", true).put("cookie", lastCk).put("pan", pan))
                }
                runCatching { shell.dispose() }
            }
            runCatching { disp.dispose() }
            val r = result.get() ?: JSONObject().put("ok", true).put("closed", true)
            resolve(id, r.toString())
        } catch (t: Throwable) {
            runCatching { java.awt.Desktop.getDesktop().browse(java.net.URI(startUrl)) }
            resolve(id, JSONObject().put("ok", true).put("closed", true).put("external", true).put("fallback", true).toString())
        }
    }

    private fun panFreshAny(ck: String): Boolean =
        ck.contains("kps=") || ck.contains("__kps=") || ck.contains("BDUSS=") || ck.contains("SESSDATA=")

    private fun exchangeServiceTicket(st: String, pan: String): String {
        val cid = if (pan == "uc") "381" else "532"
        val referer = if (pan == "uc") "https://drive.uc.cn/" else "https://pan.quark.cn/"
        val cookies = LinkedHashMap<String, String>()
        val client = okhttp3.OkHttpClient.Builder()
            .connectTimeout(12, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(12, java.util.concurrent.TimeUnit.SECONDS)
            .followRedirects(true)
            .cookieJar(object : okhttp3.CookieJar {
                override fun loadForRequest(url: okhttp3.HttpUrl): List<okhttp3.Cookie> = emptyList()
                override fun saveFromResponse(url: okhttp3.HttpUrl, cs: List<okhttp3.Cookie>) {
                    for (c in cs) cookies[c.name] = c.value
                }
            })
            .build()
        runCatching {
            client.newCall(okhttp3.Request.Builder()
                .url("https://uop.quark.cn/cas/ajax/loginByServiceTicket?client_id=$cid&service_ticket=" + java.net.URLEncoder.encode(st, "UTF-8") + "&uc_param_str=")
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
                .header("Referer", referer).get().build()).execute().use { it.body?.string() }
        }
        runCatching {
            client.newCall(okhttp3.Request.Builder().url(referer)
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
                .get().build()).execute().use { it.body?.string() }
        }
        return cookies.entries.joinToString("; ") { it.key + "=" + it.value }
    }
}

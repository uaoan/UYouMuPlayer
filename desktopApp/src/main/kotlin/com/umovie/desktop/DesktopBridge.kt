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
    private val forceExit: () -> Unit = exit
) {
    @Volatile var onUiReady: ((String) -> Unit)? = null
    @Volatile var onWindowLayout: (() -> Unit)? = null
    private var fullscreenBounds: java.awt.Rectangle? = null
    private var fullscreenState = Frame.NORMAL
    @Volatile var standaloneFullscreen: ((Boolean) -> Unit)? = null
    @Volatile var standaloneWindow: ((String) -> Unit)? = null
    private var stagedUpdate: File? = null
    private val updating = java.util.concurrent.atomic.AtomicBoolean(false)
    private var pipEnabled=false
    private var pipPlaying=false
    private var miniBounds:java.awt.Rectangle?=null
    private var miniState=Frame.NORMAL
    private var dragOffset:java.awt.Point?=null
    private val dragTimer = javax.swing.Timer(16) { moveDraggedWindow() }.apply { isCoalesce = true }
    private fun moveDraggedWindow() {
        val pos = java.awt.MouseInfo.getPointerInfo()?.location ?: return
        val off = dragOffset ?: return
        val frame = awtWindow as? Frame
        if (frame != null && frame.extendedState and Frame.MAXIMIZED_BOTH != 0) return
        val x = pos.x - off.x; val y = pos.y - off.y
        if (awtWindow.x != x || awtWindow.y != y) awtWindow.setLocation(x, y)
    }
    private fun stopDrag() { dragTimer.stop(); dragOffset = null }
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
    fun requestExit() = exit()
    @Volatile var sendScript: ((String) -> Unit)? = null
    private val pool = Executors.newFixedThreadPool(6) { r -> Thread(r, "desktop-bridge").apply { isDaemon = true } }
    private val playbackPool=Executors.newFixedThreadPool(3){r->Thread(r,"playback-resolve").apply{isDaemon=true}}
    fun close() { SwingUtilities.invokeLater { stopDrag() }; sendScript = null; pool.shutdownNow();playbackPool.shutdownNow() }

    fun post(method: String, params: String, id: Int) {
        if (method.startsWith("device.")) {
            handleDevice(method, params, id)
            return
        }
        (if(method=="source.resolve"||method=="proxy.prepare")playbackPool else pool).execute {
            val result = core.dispatch(method, params)
            resolve(id, result)
        }
    }

    private fun resolve(id: Int, resultJson: String) {
        sendScript?.invoke("window.__resolve($id, ${JSONObject.quote(resultJson)})")
    }

    private fun ok(id: Int, data: Any?) {
        resolve(id, JSONObject().put("ok", true).put("data", data ?: JSONObject.NULL).toString())
    }

    private fun emit(event: String, json: String) {
        sendScript?.invoke("window.__emit(${JSONObject.quote(event)}, ${JSONObject.quote(json)})")
    }

    private fun handleDevice(method: String, params: String, id: Int) {
        val p = runCatching { JSONObject(params) }.getOrElse { JSONObject() }
        when (method) {
            "device.saveBackup" -> {
                ok(id,true)
                pool.execute { try { var selected:File?=null;SwingUtilities.invokeAndWait { val d=FileDialog(awtWindow as? Frame,"导出优幕备份",FileDialog.SAVE);d.file="优幕-观看记录-${System.currentTimeMillis()}.json";d.isVisible=true;if(d.directory!=null&&d.file!=null)selected=File(d.directory,d.file);d.dispose() };val f=selected;if(f==null)emit("backupSaved",JSONObject().put("cancelled",true).toString()) else { f.writeText(p.getString("text"),Charsets.UTF_8);emit("backupSaved",JSONObject().put("ok",true).put("path",f.absolutePath).toString()) } }
                    catch(e:Throwable){emit("backupSaved",JSONObject().put("error",e.message?:"保存失败").toString())} }
            }
            "device.openExternal" -> pool.execute {
                runCatching{val uri=java.net.URI(p.getString("url"));require(uri.scheme in listOf("https","http")&&uri.host!=null);java.awt.Desktop.getDesktop().browse(uri);ok(id,true)}.onFailure{resolve(id,JSONObject().put("ok",false).put("error","无法打开浏览器").toString())}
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
            "device.pipState" -> SwingUtilities.invokeLater {
                pipEnabled=p.optBoolean("enabled");pipPlaying=p.optBoolean("playing");if(!pipEnabled)restoreMini();ok(id,true)
            }
            "device.window" -> SwingUtilities.invokeLater {
                val a=p.optString("action");val stand=standaloneWindow
                if(stand!=null){stand(a);ok(id,true);return@invokeLater}
                val frame=awtWindow as? Frame
                when(a){
                    "minimize" -> minimize()
                    "maximize" -> if(miniBounds!=null)restoreMini() else if(frame!=null) frame.extendedState=if(frame.extendedState and Frame.MAXIMIZED_BOTH!=0)Frame.NORMAL else Frame.MAXIMIZED_BOTH
                    "close" -> {restoreMini();exit()}
                    "dragStart" -> {val pos=java.awt.MouseInfo.getPointerInfo()?.location;dragOffset=pos?.let{java.awt.Point(it.x-awtWindow.x,it.y-awtWindow.y)};if(dragOffset!=null)dragTimer.start()}
                    "drag" -> Unit
                    "dragEnd" -> { moveDraggedWindow(); stopDrag() }
                }
                ok(id,true)
            }
            "device.uiReady" -> {
                if (p.optInt("width") > 1 && p.optInt("height") > 1) onUiReady?.invoke(p.toString())
                ok(id, true)
            }
            "device.openCacheFolder" -> SwingUtilities.invokeLater {
                runCatching { java.awt.Desktop.getDesktop().open(File(core.downloads.path()));ok(id,true) }.onFailure { resolve(id,JSONObject().put("ok",false).put("error","无法打开缓存目录：${it.message}").toString()) }
            }
            "device.copy" -> SwingUtilities.invokeLater {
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
                SwingUtilities.invokeLater {
                    runCatching {
                        val frame = awtWindow as? Frame
                        if (on && fullscreenBounds == null) {
                            fullscreenBounds = awtWindow.bounds
                            fullscreenState = frame?.extendedState ?: Frame.NORMAL
                            frame?.extendedState = Frame.NORMAL
                            awtWindow.bounds = awtWindow.graphicsConfiguration.bounds
                        } else if (!on) {
                            fullscreenBounds?.let { awtWindow.bounds = it }
                            frame?.extendedState = fullscreenState
                            fullscreenBounds = null
                        }
                        awtWindow.validate(); awtWindow.repaint()
                        onWindowLayout?.invoke()
                        listOf(80,250,600).forEach { delay -> javax.swing.Timer(delay) { onWindowLayout?.invoke(); emit("windowLayout", "{}") }.apply { isRepeats=false; start() } }
                    }
                }
                ok(id, true)
            }
            "device.pickFile" -> {
                val accept = p.optString("accept", "*/*")
                ok(id, JSONObject().put("pending", true))
                pool.execute {
                    var chosen: File? = null
                    var selected = emptyArray<File>()
                    SwingUtilities.invokeAndWait {
                        val frame = awtWindow as? Frame
                        val dlg = FileDialog(frame, "选择模块文件", FileDialog.LOAD)
                        dlg.isMultipleMode = p.optBoolean("multiple")
                        when {
                            accept.contains("zip") -> dlg.setFilenameFilter { _, n -> n.lowercase().endsWith(".zip") }
                            accept.contains("json") -> dlg.setFilenameFilter { _, n -> n.lowercase().endsWith(".json") }
                            accept.contains("js") -> dlg.setFilenameFilter { _, n -> n.lowercase().endsWith(".js") }
                        }
                        dlg.isVisible = true
                        selected = dlg.files
                        val dir = dlg.directory
                        val file = dlg.file
                        if (dir != null && file != null) chosen = File(dir, file)
                    }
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
                SwingUtilities.invokeLater { if(p.optBoolean("force")) forceExit() else exit() }
            }
            else -> ok(id, JSONObject().put("unsupported", true))
        }
    }
}
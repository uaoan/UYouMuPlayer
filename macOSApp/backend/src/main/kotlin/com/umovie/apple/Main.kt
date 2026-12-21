package com.umovie.apple

import com.umovie.core.Core
import com.umovie.core.AppTransfer
import org.json.JSONObject
import java.io.File
import java.io.PrintStream
import java.util.Base64
import java.util.concurrent.Executors

/** Native macOS Swift host uses a private stdin/stdout JSON-lines channel, never a public RPC port. */
fun main(args: Array<String>) {
    require(args.size == 2) { "data directory and UI resource directory required" }
    val wire = System.out
    System.setOut(PrintStream(System.err, true, "UTF-8"))
    val core = Core(File(args[0]), "macos")
    val ui = File(args[1]).canonicalFile
    core.proxy.uiReader = { name -> File(ui,name).canonicalFile.takeIf { it.isFile && it.toPath().startsWith(ui.toPath()) }?.readBytes() }
    val workers = Executors.newFixedThreadPool(8)
    fun send(value: JSONObject) { synchronized(wire) { wire.println(value.toString()); wire.flush() } }
    Runtime.getRuntime().addShutdownHook(Thread { workers.shutdownNow(); core.close() })
    send(JSONObject().put("ready",true).put("url",core.proxy.uiUrl))
    System.`in`.bufferedReader().useLines { lines -> lines.forEach { line ->
        val request = runCatching { JSONObject(line) }.getOrNull() ?: return@forEach
        workers.execute {
            val id=request.optInt("id")
            val result=try {
                val p=request.optJSONObject("params") ?: JSONObject()
                val method=request.getString("method")
                val value: Any? = when(method) {
                    "app.info" -> JSONObject(core.dispatch(method,p.toString())).getJSONObject("data").put("nativeWindowDecorations",true)
                    "apple.castDiscover" -> core.discoverAppleCast(p.getJSONArray("candidates"))
                    "cast.manual" -> core.manualAppleCast(p.getString("location"))
                    "apple.exportModules" -> core.modules.exportBundle(p.getJSONArray("ids").let { a -> (0 until a.length()).map{a.getString(it)} }).let { JSONObject().put("name",it.fileName).put("base64",Base64.getEncoder().encodeToString(it.bytes)) }
                    "apple.chooseDownloadFolder" -> core.downloads.changePath(File(p.getString("path")))
                    "apple.exportLiveSources" -> {
                        val ids = (0 until (p.optJSONArray("ids")?.length() ?: 0)).map { p.optJSONArray("ids")!!.getString(it) }.toSet()
                        val payload = core.liveSources.export(ids).toString().toByteArray(Charsets.UTF_8)
                        val bytes = java.io.ByteArrayOutputStream()
                        java.util.zip.ZipOutputStream(bytes).use { zip ->
                            zip.putNextEntry(java.util.zip.ZipEntry("live-sources.json"))
                            zip.write(payload)
                            zip.closeEntry()
                        }
                        JSONObject().put("name", "优幕-直播源.zip").put("base64", Base64.getEncoder().encodeToString(bytes.toByteArray()))
                    }
                    "logs.posterDiagnostics" -> {
                        val dir = File(core.store.dir.absolutePath)
                        val lines = mutableListOf<String>()
                        listOf(File(dir, "logs/app.log"), File(dir, "startup.log"), File(dir, "logs/crash.log")).forEach { f ->
                            if (f.isFile) runCatching { lines += f.readLines(Charsets.UTF_8).filter { it.contains(" poster ", true) }.takeLast(40) }
                        }
                        if (lines.isEmpty()) "暂无封面诊断" else lines.takeLast(60).joinToString("\n")
                    }
                    // Never offer a Windows EXE or Android APK to macOS, but keep remote notice + theme switching.
                    "app.remoteConfig" -> core.remoteApp.check().put("newer",false).put("direct",false).put("url","")
                    else -> null
                }
                if(value!=null) JSONObject().put("ok",true).put("data",value) else JSONObject(core.dispatch(method,p.toString()))
            } catch(e:Throwable) { JSONObject().put("ok",false).put("error",e.message?:"后台调用失败") }
            send(JSONObject().put("id",id).put("result",result))
        }
    } }
    workers.shutdownNow(); core.close()
}

package com.umovie.core

import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Download trusted browser engine archives to disk; expose only a selected browser build. */
internal class WindowsKernels(private val dir: File, private val proxy: ProxyServer) {
    companion object {
        const val INDEX = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/windows_player_kernel.json"
        private val names = linkedMapOf("dash" to "dash.js", "hls" to "hls.js", "shaka" to "Shaka-Player")
    }
    private data class Progress(val id:String="",val phase:String="idle",val bytes:Long=0,val total:Long=-1,val speed:Long=0,val error:String="") {
        fun json()=JSONObject().put("id",id).put("phase",phase).put("bytes",bytes).put("total",total).put("speed",speed).put("error",error)
    }
    @Volatile private var progress=Progress()
    private val installing=AtomicBoolean(false)
    fun status():JSONObject=progress.json().put("busy",installing.get())
    private fun file(id:String):File { require(id in names);return File(dir,"$id.js") }
    private fun catalog():Map<String,String> {
        val r=Http.request("GET",INDEX,emptyMap(),null,20000,true,2L*1024*1024)
        require(r.status in 200..299){"内核清单 HTTP ${r.status}"}
        val a=JSONObject(String(r.body,Charsets.UTF_8).removePrefix("\uFEFF")).getJSONArray("windows_player_kernel")
        return names.mapNotNull { (id,name) -> (0 until a.length()).map{a.getJSONObject(it)}.firstOrNull{it.optString("kernel_name").equals(name,true)}?.optString("download_url")?.takeIf{it.startsWith("https://")}?.let{id to it} }.toMap()
    }
    fun list():JSONArray=JSONArray().apply{names.forEach{(id,name)->put(JSONObject().put("id",id).put("name",name).put("installed",file(id).isFile))}}
    fun script(id:String):ByteArray?=if(id in names)file(id).takeIf{it.isFile&&it.length()<=KernelArchive.MAX_SCRIPT}?.readBytes() else null
    fun url(id:String):String {require(file(id).isFile){"请先下载内核"};return "${proxy.base}/kernel/${proxy.accessToken}/$id.js"}
    fun install(id:String):JSONObject {
        require(id in names);require(installing.compareAndSet(false,true)){"已有内核正在下载"}
        var temp:File?=null;var candidate:File?=null
        try {
            progress=Progress(id,"connecting")
            val link=catalog()[id]?:error("清单未提供此内核")
            dir.mkdirs();require(dir.isDirectory){"无法创建内核目录"}
            val archive=File.createTempFile("kernel-",".zip",dir);temp=archive
            val script=File.createTempFile("script-",".tmp",dir);candidate=script
            val client=Http.client.newBuilder().callTimeout(8,TimeUnit.MINUTES).readTimeout(45,TimeUnit.SECONDS).build()
            client.newCall(Request.Builder().url(link).header("User-Agent",Http.DEFAULT_UA).header("Accept-Encoding","identity").build()).execute().use { response ->
                require(response.isSuccessful&&response.request.url.isHttps){"下载失败 HTTP ${response.code}"}
                val body=response.body?:error("下载为空");val total=body.contentLength()
                require(total<=KernelArchive.MAX_DOWNLOAD){"压缩包超过 512 MB 安全限制"}
                progress=Progress(id,"downloading",0,total)
                var last=System.nanoTime();var lastBytes=0L;var rate=0L
                val bytes=body.byteStream().use{input->archive.outputStream().buffered().use{out->KernelArchive.copy(input,out,KernelArchive.MAX_DOWNLOAD){n->
                    val now=System.nanoTime();val elapsed=now-last
                    if(elapsed>=250_000_000L){rate=((n-lastBytes)*1_000_000_000.0/elapsed).toLong();last=now;lastBytes=n;progress=Progress(id,"downloading",n,total,rate)}
                }}}
                require(total<0||total==bytes){"下载不完整：$bytes / $total 字节"}
                progress=Progress(id,"extracting",bytes,if(total>0)total else bytes)
            }
            KernelArchive.extract(id,archive,script)
            java.nio.file.Files.move(script.toPath(),file(id).toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            progress=progress.copy(phase="done",speed=0)
            return JSONObject().put("id",id).put("installed",true).put("bytes",file(id).length())
        }catch(e:Throwable){progress=progress.copy(phase="error",speed=0,error=e.message?:e.javaClass.simpleName);throw e}
        finally{temp?.delete();candidate?.delete();installing.set(false)}
    }
}

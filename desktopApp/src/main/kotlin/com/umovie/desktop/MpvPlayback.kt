package com.umovie.desktop

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.Executors

/** Optional Windows native decoder. mpv owns a separate native video window; HTML owns the controls. */
internal class MpvPlayback(private val dataDir: File, private val proxyBase: String, private val event: (JSONObject)->Unit) {
    private val commands = Executors.newSingleThreadExecutor { r -> Thread(r,"mpv-commands").apply { isDaemon=true } }
    @Volatile private var session: Session? = null
    @Volatile private var closed=false
    private class Session(val generation: Long, val process: Process, val pipeName: String) {
        @Volatile var pipe: RandomAccessFile? = null
        @Volatile var closed = false
        val state = JSONObject().put("generation",generation).put("state",2).put("paused",false)
    }
    fun available(): Boolean = executable()!=null
    private fun executable(): File? {
        val bundled = System.getProperty("compose.application.resources.dir")?.let { File(it,"engines/mpv.exe") }
        val roots = listOfNotNull(bundled,File(System.getProperty("user.dir"),"desktopApp/bundled-resources/windows-x64/engines/mpv.exe"),File(System.getProperty("user.dir"),"bundled-resources/windows-x64/engines/mpv.exe"),File(dataDir,"engines/mpv.exe"),File(System.getProperty("user.dir"),"mpv.exe")) +
            (System.getenv("PATH") ?: "").split(File.pathSeparator).filter{it.isNotBlank()}.map{File(it.trim('"'),"mpv.exe")}
        return roots.firstOrNull{it.isFile}
    }
    fun dispatch(p:JSONObject, done:(Result<Any>)->Unit) {
        if(closed){done(Result.failure(IllegalStateException("mpv 已关闭")));return}
        runCatching { commands.execute { done(runCatching { handle(p) }) } }.onFailure { done(Result.failure(it)) }
    }
    private fun send(s:Session,vararg args:Any) {
        val pipe=s.pipe?:error("mpv 正在启动")
        val msg=JSONObject().put("command",JSONArray(args.toList())).toString()+"\n"
        synchronized(s){ require(!s.closed){"播放器已关闭"};pipe.write(msg.toByteArray(Charsets.UTF_8)) }
    }
    private fun handle(p:JSONObject):Any {
        when(p.optString("action")) {
            "available" -> return available()
            "close" -> { stop(); return true }
            "open" -> {
                stop(); val exe=executable()?:error("当前发行包缺少 mpv.exe，请使用包含原生内核的完整发行包")
                val url=p.getString("url");require(url.startsWith("$proxyBase/p")){"仅允许播放本地媒体代理地址"}
                val decoder=when(p.optString("decoder")){"hardware"->"auto";"software"->"no";else->"auto-safe"}
                val pipe="\\\\.\\pipe\\umovie-"+UUID.randomUUID()
                val proc=ProcessBuilder(exe.absolutePath,"--no-config","--no-terminal","--osc=no","--input-default-bindings=no","--force-window=yes","--keep-open=no","--idle=no","--hwdec=$decoder","--input-ipc-server=$pipe","--title=UMovie 原生播放","--",url).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start()
                val s=Session(p.getLong("generation"),proc,pipe);session=s
                if(closed){stop();error("mpv 已关闭")}
                Thread({read(s)},"mpv-events").apply{isDaemon=true;start()};return true
            }
        }
        val s=session?:return true
        when(p.optString("action")) {
            "play"->send(s,"set_property","pause",false)
            "pause"->send(s,"set_property","pause",true)
            "seek"->send(s,"seek",p.optDouble("value",0.0),"absolute+exact")
            "speed"->send(s,"set_property","speed",p.optDouble("value",1.0).coerceIn(.25,4.0))
            "volume"->send(s,"set_property","volume",p.optDouble("value",1.0).coerceIn(0.0,1.0)*100)
            "aspect"->send(s,"set_property","video-aspect-override",when(p.optString("value")){"169"->"16:9";"43"->"4:3";else->"no"})
            "fullscreen"->send(s,"set_property","fullscreen",p.optBoolean("on"))
            "effects"->effects(s,p.optJSONObject("values")?:JSONObject())
            "layout"->Unit // Independent native window; deliberately do not pretend to embed it.
        }
        return true
    }
    private fun effects(s:Session,v:JSONObject){
        fun value(k:String,def:Double,min:Double,max:Double)=v.optDouble(k,def).takeIf{it.isFinite()}?.coerceIn(min,max)?:def
        fun fmt(x:Double)=String.format(java.util.Locale.ROOT,"%.4f",x)
        send(s,"set_property","brightness",value("pictureBrightness",100.0,50.0,150.0)-100)
        send(s,"set_property","contrast",value("pictureContrast",100.0,50.0,150.0)-100)
        send(s,"set_property","saturation",value("pictureSaturation",100.0,0.0,200.0)-100)
        val temp=value("colorTemp",0.0,-100.0,100.0)/100
        val sharp=value("sharpen",0.0,0.0,100.0)/100
        val filters=mutableListOf<String>()
        if(temp!=0.0)filters.add("colorbalance=rs=${fmt(temp*.12)}:bs=${fmt(-temp*.12)}")
        if(sharp>0.0)filters.add("unsharp=5:5:${fmt(sharp*1.4)}:5:5:0")
        send(s,"vf","set",if(filters.isEmpty())"" else "lavfi=[${filters.joinToString(",")}]")
        val sr=value("superRes",0.0,0.0,3.0).toInt()
        val precision=v.optString("superPrecision","balanced")
        send(s,"set_property","scale",when{sr==0->"bilinear";precision=="smooth"->"bilinear";sr==1->"bicubic";sr==2->"spline36";else->"ewa_lanczossharp"})
        val mode=v.optString("audioPreset","off")
        if(mode=="off"||mode=="null"){send(s,"af","set","");return}
        val p=when(mode){"voice"->doubleArrayOf(-2.0,7.0,2.0);"bass"->doubleArrayOf(9.0,0.0,0.0);"cinema"->doubleArrayOf(5.0,2.0,4.0);"night"->doubleArrayOf(-4.0,4.0,-1.0);else->doubleArrayOf(0.0,0.0,0.0)}
        val amount=value("audioStrength",50.0,0.0,100.0)/100
        val bass=(p[0]+value("audioBass",0.0,-12.0,12.0))*amount
        val voice=(p[1]+value("audioVoice",0.0,-12.0,12.0))*amount
        val treble=(p[2]+value("audioTreble",0.0,-12.0,12.0))*amount
        val gain=value("audioGain",0.0,-12.0,6.0)*amount
        send(s,"af","set","lavfi=[bass=f=120:g=${fmt(bass)},equalizer=f=2200:t=q:w=0.9:g=${fmt(voice)},treble=f=5000:g=${fmt(treble)},volume=${fmt(gain)}dB]")
    }
    private fun emit(s:Session){if(session===s&&!s.closed)event(JSONObject(s.state.toString()))}
    private fun read(s:Session){
        try {
            for(i in 0 until 100){if(s.closed)return;if(!s.process.isAlive)error("mpv 启动失败");s.pipe=runCatching{RandomAccessFile(s.pipeName,"rw")}.getOrNull();if(s.pipe!=null)break;Thread.sleep(50)}
            val pipe=s.pipe?:error("无法连接 mpv IPC")
            if(s.closed)return
            val props=listOf("time-pos","duration","pause","paused-for-cache","video-params/w","video-params/h","demuxer-cache-time","hwdec-current")
            props.forEachIndexed{i,k->send(s,"observe_property",i+1,k)}
            while(!s.closed){val line=pipe.readLine()?:break;val j=runCatching{JSONObject(line)}.getOrNull()?:continue
                when(j.optString("event")){
                    "file-loaded"->{s.state.put("state",3).put("playing",!s.state.optBoolean("paused"));emit(s)}
                    "playback-restart"->{s.state.put("state",3).put("playing",!s.state.optBoolean("paused"));emit(s)}
                    "end-file"->{if(j.optString("reason")=="eof"){s.state.put("state",4).put("playing",false);emit(s);return}else if(j.optString("reason")=="error")error(j.optString("file_error","mpv 媒体错误"))}
                    "property-change"->{val v=j.opt("data");if(v==null||v==JSONObject.NULL)continue;when(j.optString("name")){
                        "time-pos"->s.state.put("position",v);"duration"->s.state.put("duration",v);"pause"->{s.state.put("paused",v);s.state.put("playing",v==false&&s.state.optInt("state")==3)};"paused-for-cache"->{s.state.put("state",if(v==true)2 else 3);s.state.put("playing",v==false&&!s.state.optBoolean("paused"))};"video-params/w"->s.state.put("width",v);"video-params/h"->s.state.put("height",v);"demuxer-cache-time"->s.state.put("buffered",v);"hwdec-current"->s.state.put("decoder",v)
                    };emit(s)}
                }
            }
            if(!s.closed&&s.state.optInt("state")!=4)error("mpv 播放窗口已关闭")
        }catch(e:Throwable){if(!s.closed){s.state.put("error",e.message?:"mpv 播放失败");emit(s)}}finally{runCatching{s.pipe?.close()};s.pipe=null;if(s.process.isAlive)s.process.destroy()}
    }
    private fun stop(){val s=session?:return;session=null;s.closed=true;s.process.destroy();runCatching{s.pipe?.close()}}
    fun close(){closed=true;stop();commands.shutdownNow()}
}

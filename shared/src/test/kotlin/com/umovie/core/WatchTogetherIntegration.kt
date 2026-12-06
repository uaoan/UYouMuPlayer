package com.umovie.core

import org.json.JSONObject
import java.net.DatagramSocket

/** Real native discovery, encrypted pairing and bidirectional room messages. Run :shared:watchTogetherIntegration. */
fun main(){
    val ad=kotlin.io.path.createTempDirectory("youmu-watch-a").toFile();val bd=kotlin.io.path.createTempDirectory("youmu-watch-b").toFile()
    val a=Store(ad);val b=Store(bd);val pa=ProxyServer();val pb=ProxyServer()
    pa.start();pb.start();val da=DownloadCenter(a,ModuleRuntime(a,ModuleStore(a)),pa);val db=DownloadCenter(b,ModuleRuntime(b,ModuleStore(b)),pb)
    fun port()=DatagramSocket(0).use{it.localPort}
    val p1=port();var p2=port();while(p2==p1)p2=port()
    val x=LanTransfer(a,da,"windows",p1,true,pa);val y=LanTransfer(b,db,"android",p2,true,pb)
    fun await(service:LanTransfer,vararg states:String):JSONObject{val end=System.nanoTime()+15_000_000_000L;while(System.nanoTime()<end){val s=service.status();if(s.optString("phase") in states&&(s.optString("phase") !in listOf("error","cancelled")||s.optBoolean("finished")))return s;Thread.sleep(30)};error("状态超时：${service.status()}")}
    fun next(service:LanTransfer):JSONObject{val end=System.nanoTime()+5_000_000_000L;while(System.nanoTime()<end){val a=service.watchPoll().getJSONArray("events");if(a.length()>0)return a.getJSONObject(0);Thread.sleep(30)};error("未收到房间消息")}
    try{
        x.start();val ip=y.start().getJSONArray("addresses").optString(0);require(ip.isNotBlank()){"测试需要私有 IPv4"}
        fun connect(accept:Boolean){val id=x.discover(ip,p2).getJSONObject(0).getString("id");x.send(JSONObject().put("peer",id).put("kind","watch"));val s=await(x,"verify");val t=await(y,"verify");check(s.getString("code")==t.getString("code"));check(runCatching{x.watchPublish(JSONObject().put("event",JSONObject().put("type","route")))}.isFailure);x.confirm(JSONObject().put("session",s.getString("session")).put("accept",true));y.confirm(JSONObject().put("session",t.getString("session")).put("accept",accept))}
        connect(false);await(x,"error","cancelled");await(y,"error","cancelled");println("PASS room rejection and pre-approval publish blocked")
        connect(true);await(x,"connected");await(y,"connected");println("PASS matching verified code connects watch room")
        val playback=JSONObject().put("type","player").put("revision",1).put("owner","fixture").put("player",JSONObject().put("position",42.0).put("speed",1.5))
        val route=JSONObject().put("type","route").put("revision",2).put("owner","other").put("route",JSONObject().put("page","settings"))
        x.watchPublish(JSONObject().put("event",playback));y.watchPublish(JSONObject().put("event",route));check(next(y).getJSONObject("player").getDouble("position")==42.0);check(next(x).getJSONObject("route").getString("page")=="settings");println("PASS full-duplex encrypted room events")
        check(runCatching{x.watchPublish(JSONObject().put("event",JSONObject().put("type","arbitraryBridge")))}.isFailure);println("PASS unsupported command rejected")
        // Fixture bytes exercise range transport, not codec decoding. Import a completed cache without a video source.
        val staged=java.io.File(ad,"watch-fixture").apply{mkdirs()};val bytes=ByteArray(1024){(it%251).toByte()};java.io.File(staged,"media.mp4").writeBytes(bytes)
        val metadata=JSONObject().put("type","mp4").put("key","watch-fixture").put("source","fixture").put("drama",JSONObject().put("id","fixture:1").put("title","缓存样本")).put("chapter",JSONObject().put("id","1").put("title","第1集"))
        check(da.lanImport(listOf(DownloadCenter.LanEntry(metadata,staged)))==1);val cacheId=da.list().getJSONObject(0).getString("id")
        x.watchPublish(JSONObject().put("event",JSONObject().put("type","player").put("player",JSONObject().put("cacheId",cacheId))))
        val grant=next(y).getJSONObject("player").getJSONObject("share");check(grant.getString("id")==cacheId)
        val local=y.watchMedia(grant).getString("url");val req=java.net.URL(local).openConnection() as java.net.HttpURLConnection;req.setRequestProperty("Range","bytes=32-63");req.connectTimeout=3000;req.readTimeout=3000
        check(req.responseCode==206);check(req.inputStream.use{it.readBytes()}.contentEquals(bytes.copyOfRange(32,64)));req.disconnect()
        check(runCatching{y.watchMedia(JSONObject(grant.toString()).put("url","http://127.0.0.1:80"))}.isFailure)
        y.watchPublish(JSONObject().put("event",JSONObject().put("type","player").put("player",JSONObject().put("share",grant).put("position",20))))
        val echo=next(x).getJSONObject("player");check(echo.getString("cacheId")==cacheId&&!echo.has("share"));println("PASS cache relay range bytes, altered grant rejected, shared control returns to owner")
        x.releaseMedia();check(runCatching{java.net.URL(grant.getString("url")).openConnection().apply{connectTimeout=1000;readTimeout=1000}.getInputStream().close()}.isFailure);println("PASS relay stops when media released")
        x.close();await(y,"error","cancelled");println("PASS peer disconnect ends room")
    }finally{x.close();y.close();da.close();db.close();pa.close();pb.close();ad.deleteRecursively();bd.deleteRecursively()}
}

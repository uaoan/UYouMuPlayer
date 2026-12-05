package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.DatagramSocket
import java.util.UUID

/** Headless end-to-end test with real Store/DownloadCenter/JSON and two native sockets on one LAN IP.
 * Run :shared:lanTransferIntegration with JDK 17 and resolved Gradle dependencies.
 * No real source/site, no actual video decoder required; only local byte fixtures. */
fun main(){
    val aDir=kotlin.io.path.createTempDirectory("youmu-lan-a").toFile();val bDir=kotlin.io.path.createTempDirectory("youmu-lan-b").toFile()
    val a=Store(aDir);val b=Store(bDir);val cover="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgS0AAAAASUVORK5CYII="
    val one=UUID.randomUUID().toString();val two=UUID.randomUUID().toString()
    val drama=JSONObject().put("id","test:fixture").put("title","局域网测试合集").put("description","离线详情").put("cover",cover)
    fun task(id:String,i:Int,type:String)=JSONObject().put("id",id).put("key","test|fixture|$i").put("source","test").put("drama",drama).put("chapter",JSONObject().put("id","test:$i").put("title","第 $i 集").put("currentEpisode",i)).put("index",i).put("type",type).put("status","completed").put("bytes",256).put("total",256)
    a.saveArr("downloads.json",JSONArray().put(task(one,1,"mp4")).put(task(two,2,"hls")))
    val media=ByteArray(512*1024){(it%251).toByte()};File(aDir,"downloads/$one").mkdirs();File(aDir,"downloads/$one/media.mp4").writeBytes(media)
    File(aDir,"downloads/$two").mkdirs();File(aDir,"downloads/$two/part-0.ts").writeBytes(media);File(aDir,"downloads/$two/index.m3u8").writeText("#EXTM3U\n#EXTINF:2,\npart-0.ts\n#EXT-X-ENDLIST\n")
    a.saveArr("history.json",JSONArray().put(JSONObject().put("dramaId","test:fixture").put("title","观看记录")))
    a.saveArr("favorites.json",JSONArray().put(JSONObject().put("dramaId","test:fixture")))
    a.progressSet("test:fixture|1",JSONObject().put("position",33.0).put("duration",100.0).put("updatedAt",1))
    val pa=ProxyServer();val pb=ProxyServer();val da=DownloadCenter(a,ModuleRuntime(a,ModuleStore(a)),pa);val db=DownloadCenter(b,ModuleRuntime(b,ModuleStore(b)),pb)
    fun port()=DatagramSocket(0).use{it.localPort}
    val portA=port();var portB=port();while(portB==portA)portB=port()
    val sender=LanTransfer(a,da,"windows",portA);val receiver=LanTransfer(b,db,"android",portB)
    fun await(service:LanTransfer,vararg phases:String):JSONObject{val end=System.nanoTime()+15_000_000_000L;while(System.nanoTime()<end){val s=service.status();if(s.optString("phase") in phases&&(s.optString("phase") !in listOf("done","error","cancelled")||s.optBoolean("finished")))return s;Thread.sleep(30)};error("等待超时：${service.status()}")}
    try{
        sender.start();val status=receiver.start();val ip=status.getJSONArray("addresses").optString(0);require(ip.isNotBlank()){"测试需要本机私有 IPv4"}
        fun peer():String=sender.discover(ip,portB).getJSONObject(0).getString("id")
        fun send(kind:String,ids:List<String> = emptyList(),move:Boolean=false,reject:Boolean=false){
            sender.send(JSONObject().put("peer",peer()).put("kind",kind).put("ids",JSONArray(ids)).put("migrate",move))
            val sa=await(sender,"verify");val sb=await(receiver,"verify");check(sa.getString("code")==sb.getString("code"));sender.confirm(JSONObject().put("session",sa.getString("session")).put("accept",true));receiver.confirm(JSONObject().put("session",sb.getString("session")).put("accept",!reject))
        }
        send("viewing");check(await(sender,"done","error").getString("phase")=="done");check(await(receiver,"done").getString("phase")=="done");check(b.arr("history.json").length()==1&&b.arr("favorites.json").length()==1&&b.progressGet("test:fixture|1")!!.optDouble("position")==33.0);println("PASS viewing data over real LAN service")
        send("cache",listOf(one),true,true);check(await(sender,"error","cancelled").getString("phase")!="done");await(receiver,"error","cancelled");check(da.list().length()==2&&db.list().length()==0);println("PASS rejected pairing leaves source unchanged")
        send("cache",listOf(one));check(await(sender,"done","error").getString("phase")=="done");await(receiver,"done");val copied=db.list().getJSONObject(0);check(File(bDir,"downloads/${copied.getString("id")}/media.mp4").readBytes().contentEquals(media));check(copied.getJSONObject("drama").optString("description")=="离线详情"&&copied.getJSONObject("drama").optString("localCover").isNotBlank());check(da.list().length()==2);println("PASS MP4 copy, cover, details and source retention")
        send("cache",listOf(one),true);await(sender,"error");await(receiver,"error");check(da.list().length()==2&&db.list().length()==1);println("PASS duplicate receiver item cannot delete sender")
        send("cache",listOf(two),true);check(await(sender,"done","error").getString("phase")=="done");await(receiver,"done");check(da.list().length()==1&&db.list().length()==2);check(!File(aDir,"downloads/$two").exists());val h=db.list().getJSONObject(1);check(File(bDir,"downloads/${h.getString("id")}/part-0.ts").readBytes().contentEquals(media));println("PASS HLS move only after receiver commit acknowledgment")
    }finally{sender.close();receiver.close();da.close();db.close();pa.close();pb.close();aDir.deleteRecursively();bDir.deleteRecursively()}
}

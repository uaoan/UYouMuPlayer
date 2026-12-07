package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/** Full DownloadCenter integration, for the project's Gradle/JDK 17 build environment. */
fun main() {
    val base=kotlin.io.path.createTempDirectory("youmu-migration-integration").toFile()
    val store=Store(File(base,"app"));val old=File(store.dir,"downloads").apply{mkdirs()}
    val dest=File(base,"D 影视").apply{mkdirs()};val next=File(base,"E 影视").apply{mkdirs()}
    val a=UUID.randomUUID().toString();val b=UUID.randomUUID().toString()
    val mp4=ByteArray(1024*1024){(it%251).toByte()};val segment=ByteArray(188*4){(it%127).toByte()}
    fun metadata(id:String,type:String)=JSONObject().put("id",id).put("key",id).put("source","fixture")
        .put("drama",JSONObject().put("id","fixture").put("title","测试合集"))
        .put("chapter",JSONObject().put("id",id)).put("type",type).put("status","completed")
    File(old,a).mkdir();File(old,"$a/media.mp4").writeBytes(mp4);File(old,"$a/validator.txt").writeText("")
    File(old,b).mkdir();File(old,"$b/index.m3u8").writeText("#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\npart-0.ts\n#EXT-X-ENDLIST\n");File(old,"$b/part-0.ts").writeBytes(segment)
    store.saveArr("downloads.json",JSONArray().put(metadata(a,"mp4")).put(metadata(b,"hls")))
    var proxy=ProxyServer().apply{start()};var dc=DownloadCenter(store,ModuleRuntime(store,ModuleStore(store)),proxy)
    fun waitFinished():JSONObject{val deadline=System.nanoTime()+15_000_000_000L;while(System.nanoTime()<deadline){val s=dc.migrationStatus();if(s.optBoolean("finished"))return s;Thread.sleep(20)};error("迁移超时")}
    try {
        dc.changePath(dest);check(dc.migrationStatus().getInt("remaining")==2)
        dc.migrationStart();val done=waitFinished();check(done.getString("phase")=="completed"){done.toString()};check(done.getInt("done")==2&&done.getLong("copied")==done.getLong("total"))
        check(!File(old,a).exists()&&!File(old,b).exists());check(File(dest,"$a/media.mp4").readBytes().contentEquals(mp4));check(File(dest,"$b/part-0.ts").readBytes().contentEquals(segment))
        val url=dc.play(a).getString("url");check(URL(url).readBytes().contentEquals(mp4));val r=URL(url).openConnection() as HttpURLConnection;r.setRequestProperty("Range","bytes=4-11");check(r.responseCode==206);check(r.inputStream.use{it.readBytes()}.contentEquals(mp4.copyOfRange(4,12)));r.disconnect()
        check(URL(dc.play(b).getString("url").substringBeforeLast('/')+"/part-0.ts").readBytes().contentEquals(segment))
        dc.close();proxy.close();proxy=ProxyServer().apply{start()};dc=DownloadCenter(store,ModuleRuntime(store,ModuleStore(store)),proxy)
        check(dc.path()==dest.canonicalPath&&dc.migrationStatus().getInt("remaining")==0);check(URL(dc.play(a).getString("url")).readBytes().contentEquals(mp4))
        dc.changePath(next);File(next,a).mkdir();File(next,"$a/media.mp4").writeText("never overwrite")
        dc.migrationStart();check(waitFinished().getString("phase")=="error");check(File(next,"$a/media.mp4").readText()=="never overwrite");check(File(dest,"$a/media.mp4").readBytes().contentEquals(mp4))
        println("PASS MP4/HLS migration, source cleanup, persisted roots, HTTP playback/range, existing-target protection")
    } finally {dc.close();proxy.close();base.deleteRecursively()}
}

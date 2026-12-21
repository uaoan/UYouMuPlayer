package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/** Offline fixture: destination persistence, legacy playback, import and deletion. */
fun main() {
    val base=kotlin.io.path.createTempDirectory("youmu-download-dir").toFile()
    val store=Store(File(base,"app"));val old=File(store.dir,"downloads").apply{mkdirs()}
    val other=File(base,"D 视频").apply{mkdirs()};val third=File(base,"E 视频").apply{mkdirs()}
    val legacy=UUID.randomUUID().toString();val contents=byteArrayOf(1,2,3,4)
    fun metadata(id:String,key:String)=JSONObject().put("id",id).put("key",key).put("source","fixture")
        .put("drama",JSONObject().put("id","fixture").put("title","测试"))
        .put("chapter",JSONObject().put("id",key)).put("type","mp4").put("status","completed")
    fun writeMedia(dir:File){dir.mkdirs();File(dir,"media.mp4").writeBytes(contents)}
    writeMedia(File(old,legacy));store.saveArr("downloads.json",JSONArray().put(metadata(legacy,"old")))
    var proxy=ProxyServer();var dc=DownloadCenter(store,ModuleRuntime(store,ModuleStore(store)),proxy)
    try {
        check(dc.path()==old.absolutePath);check(dc.changePath(other)==other.canonicalPath)
        check(runCatching{dc.changePath(File(base,"missing"))}.isFailure&&dc.path()==other.canonicalPath)
        val stage=File(base,"stage");writeMedia(stage)
        check(dc.lanImport(listOf(DownloadCenter.LanEntry(metadata("incoming","new"),stage)))==1)
        val newId=dc.list().getJSONObject(1).getString("id")
        check(File(other,"$newId/media.mp4").readBytes().contentEquals(contents))
        check(dc.changePath(third)==third.canonicalPath)
        dc.close();proxy.close()
        proxy=ProxyServer();dc=DownloadCenter(store,ModuleRuntime(store,ModuleStore(store)),proxy)
        check(dc.path()==third.canonicalPath)
        check(dc.lanSnapshot(listOf(legacy,newId)).map{it.directory.parentFile.canonicalPath}==listOf(old.canonicalPath,other.canonicalPath))
        check(dc.play(legacy).getString("url").isNotBlank()&&dc.play(newId).getString("url").isNotBlank())
        dc.action(JSONObject().put("action","delete").put("ids",JSONArray().put(newId)))
        check(!File(other,newId).exists()&&File(old,"$legacy/media.mp4").isFile)
        println("PASS destination validation, persistence, legacy playback, LAN import, original-directory deletion")
    } finally { dc.close();proxy.close();base.deleteRecursively() }
}

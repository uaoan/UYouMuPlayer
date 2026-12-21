package com.umovie.core

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Real disk, JSON and ZIP round-trip; no external network. */
fun main() {
    val dir = Files.createTempDirectory("youmu-live-test").toFile()
    try {
        val data = LiveSourceData(Store(dir.resolve("a")))
        val name = "示例频道"
        val url = "https://example.invalid/catalog.m3u"
        val first = data.save(JSONObject().put("name",name).put("url",url))
        val id = first.getJSONObject(0).getString("id")
        check(data.list().length()==1)
        check(runCatching { data.save(JSONObject().put("name","重复").put("url",url)) }.isFailure)
        check(runCatching { data.save(JSONObject().put("id","default:$url").put("name","默认").put("url",url)) }.isFailure)
        check(runCatching { data.delete(setOf("default:$url")) }.isFailure)
        val edited=data.save(JSONObject().put("id",id).put("name","修改后").put("url",url))
        check(edited.getJSONObject(0).getString("name")=="修改后")
        val second=data.save(JSONObject().put("name","本地频道").put("text","#EXTM3U\n#EXTINF:-1,测试\nhttps://example.invalid/live.m3u8"))
        val ids=(0 until second.length()).map{second.getJSONObject(it).getString("id")}.toSet()
        val reopened=LiveSourceData(Store(dir.resolve("a")))
        check(reopened.list().length()==2)
        val backup=reopened.zip(ids)
        val other=LiveSourceData(Store(dir.resolve("b")))
        check(other.importZip(backup).length()==2)
        check(other.importZip(backup).length()==2)
        check(other.importText(reopened.export(ids).toString()).length()==2)
        val malformed=ByteArrayOutputStream().also{out->ZipOutputStream(out).use{z->z.putNextEntry(ZipEntry("../bad.json"));z.write("{}".toByteArray());z.closeEntry()}}.toByteArray()
        check(runCatching{other.importZip(malformed)}.isFailure)
        check(other.list().length()==2)
        check(reopened.delete(ids).length()==0)
        println("PASS disk persistence, default protection, duplicate prevention, edit, ZIP/JSON round trip, invalid ZIP rejection, delete")
    } finally { dir.deleteRecursively() }
}

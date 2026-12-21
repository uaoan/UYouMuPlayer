package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URI
import java.util.UUID
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/** Data-only playlists. No module scripts are imported or executed. */
class LiveSourceData(private val store: Store) {
    companion object {
        const val MAX = 8 * 1024 * 1024
        private const val FILE = "live-sources.json"
        private val idPattern = Regex("user-[0-9a-f-]{36}")
    }
    private fun checked(raw: JSONObject, id: String): JSONObject {
        val name = raw.optString("name").trim()
        require(name.isNotEmpty() && name.length <= 160) { "请输入有效的直播源名称" }
        val url = raw.optString("url").trim()
        val text = raw.optString("text")
        require((url.isNotEmpty()) xor (text.isNotBlank())) { "请提供链接或直播源数据（二选一）" }
        if (url.isNotEmpty()) {
            val u = URI(url)
            require(u.scheme?.lowercase() in listOf("http", "https") && !u.host.isNullOrBlank() && u.userInfo == null && url.length <= 8192) { "仅支持 HTTP(S) 直播源链接" }
        }
        require(text.toByteArray(Charsets.UTF_8).size <= MAX) { "直播源数据超过 8 MB" }
        return JSONObject().put("id", id).put("name", name).put("url", url).put("text", text)
    }
    private fun fresh() = "user-" + UUID.randomUUID().toString()
    private fun rows() = store.arr(FILE).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
    private fun persist(rows: List<JSONObject>): JSONArray {
        val a = JSONArray(rows)
        require(rows.size <= 500 && a.toString().toByteArray(Charsets.UTF_8).size <= MAX - 1024) { "自定义直播源总量超过限制（500 个或 8 MB）" }
        store.saveArr(FILE, a); return a
    }
    // All instances share the same store monitor, including LAN transfers.
    fun list(): JSONArray = synchronized(store) { JSONArray(rows()) }
    fun save(p: JSONObject): JSONArray = synchronized(store) {
        val old = rows().toMutableList(); val id = p.optString("id")
        val index = if (id.isBlank()) -1 else old.indexOfFirst { it.optString("id") == id && idPattern.matches(id) }
        require(id.isBlank() || index >= 0) { "默认源或不存在的源不可编辑" }
        val item = checked(p, if (index < 0) fresh() else id)
        require(old.withIndex().none { (i,x) -> i != index && same(x,item) }) { "此直播源已存在" }
        if (index < 0) old.add(item) else old[index] = item
        persist(old)
    }
    fun delete(ids: Set<String>): JSONArray = synchronized(store) {
        require(ids.all { idPattern.matches(it) }) { "默认源不可删除" }
        persist(rows().filterNot { it.optString("id") in ids })
    }
    private fun same(a: JSONObject,b: JSONObject): Boolean = if (a.optString("url").isNotEmpty()) a.optString("url") == b.optString("url") else b.optString("url").isEmpty() && a.optString("text") == b.optString("text")
    /** All custom sources for cloud backup (may be empty). */
    fun exportAll(): JSONObject = synchronized(store) {
        JSONObject().put("format", "youmu-live-sources").put("schema", 1).put("sources", JSONArray(rows()))
    }
    /** Cloud restore: overwrite custom live sources with a validated backup. */
    fun overwriteText(text: String): JSONArray = synchronized(store) {
        require(text.toByteArray(Charsets.UTF_8).size <= MAX) { "直播源备份超过 8 MB" }
        val o = JSONObject(text.removePrefix("\uFEFF")); require(o.optString("format") == "youmu-live-sources" && o.optInt("schema") == 1) { "不是优幕直播源备份" }
        val a = o.getJSONArray("sources"); require(a.length() <= 500) { "自定义直播源总量超过限制" }
        val incoming = (0 until a.length()).map { i ->
            val raw = a.getJSONObject(i); val id = raw.optString("id").let { if (idPattern.matches(it)) it else fresh() }
            checked(raw, id)
        }
        require(incoming.map { it.optString("id") }.distinct().size == incoming.size) { "直播源 ID 重复" }
        persist(incoming)
    }
    fun export(ids: Set<String>): JSONObject = synchronized(store) {
        val selected = rows().filter { it.optString("id") in ids }; require(selected.isNotEmpty()) { "请选择自定义直播源" }
        JSONObject().put("format", "youmu-live-sources").put("schema",1).put("sources",JSONArray(selected))
    }
    fun importText(text: String): JSONArray = synchronized(store) {
        require(text.toByteArray(Charsets.UTF_8).size <= MAX) { "导入超过 8 MB" }
        val o = JSONObject(text.removePrefix("\uFEFF")); require(o.optString("format") == "youmu-live-sources" && o.optInt("schema") == 1) { "不是优幕直播源备份" }
        val a = o.getJSONArray("sources"); require(a.length() in 1..500)
        val incoming = (0 until a.length()).map { checked(a.getJSONObject(it),fresh()) }
        val old = rows().toMutableList(); incoming.forEach { item -> if (old.none { same(it,item) }) old.add(item) }; persist(old)
    }
    fun zip(ids: Set<String>): ByteArray {
        val out = ByteArrayOutputStream(); ZipOutputStream(out).use { z -> z.putNextEntry(ZipEntry("live-sources.json")); z.write(export(ids).toString().toByteArray(Charsets.UTF_8)); z.closeEntry() }; return out.toByteArray()
    }
    fun importZip(bytes: ByteArray): JSONArray {
        require(bytes.size <= MAX) { "ZIP 超过 8 MB" }; var text: String? = null
        ZipInputStream(bytes.inputStream()).use { z ->
            val e = z.nextEntry ?: error("空 ZIP")
            require(e.name == "live-sources.json" && !e.isDirectory) { "不是优幕直播源 ZIP" }
            val out = ByteArrayOutputStream(); val buf = ByteArray(8192)
            while (true) { val n=z.read(buf); if(n<0)break; require(out.size()+n<=MAX){"解压超过 8 MB"}; out.write(buf,0,n) }
            text=out.toString("UTF-8"); z.closeEntry(); require(z.nextEntry==null){"ZIP 含未知文件"}
        }; return importText(requireNotNull(text))
    }
}

package com.umovie.desktop

import com.sun.net.httpserver.HttpServer
import com.umovie.core.Core
import com.umovie.core.ModuleStore
import org.json.JSONArray
import org.json.JSONObject
import java.net.InetSocketAddress
import java.net.URL
import java.nio.file.Files

/** Deterministic tests. No real video website or account required. */
fun main() {
    val dir = Files.createTempDirectory("umovie-test-").toFile()
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    val playlist = "#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:4.5,\nseg.ts\n#EXT-X-ENDLIST\n"
    server.createContext("/media") { ex ->
        val bytes = playlist.toByteArray()
        ex.responseHeaders.add("Content-Type", "application/vnd.apple.mpegurl")
        ex.sendResponseHeaders(200, bytes.size.toLong())
        ex.responseBody.use { it.write(bytes) }
    }
    server.createContext("/seg.ts") { ex ->
        val data = byteArrayOf(1, 2, 3, 4)
        ex.responseHeaders.add("Content-Type", "video/mp2t")
        ex.sendResponseHeaders(200, data.size.toLong())
        ex.responseBody.use { it.write(data) }
    }
    server.start()
    val core = Core(dir, "test")
    fun request(method: String, params: JSONObject = JSONObject()): JSONObject = JSONObject(core.dispatch(method, params.toString()))
    fun ok(method: String, params: JSONObject = JSONObject()): Any {
        val response = request(method, params)
        check(response.optBoolean("ok")) { "$method: ${response.optString("error")}" }
        return response.get("data")
    }
    try {
        val url = "http://127.0.0.1:${server.address.port}/media"
        val manifest = JSONObject().put("id", "fixture").put("name", "离线测试").put("version", "1.0.0")
            .put("api", 1).put("runtime", "js").put("adult", false).put("hosts", JSONArray().put("127.0.0.1"))
            .put("capabilities", JSONArray().put("search").put("account").put("danmaku"))
        val js = """
            module.exports = {
              categories: function(){return [{id:'all', name:'全部'}];},
              catalogPage: function(page, category){return {items:[{id:host.dramaId('1'),sourceId:'1',title:'Fixture'}],hasMore:false};},
              search: function(page,q){return {items:[{id:host.dramaId('1'),title:q}],hasMore:false};},
              detail: function(id){return {drama:{id:host.dramaId(id),sourceId:id,title:'Fixture'},chapters:[{id:host.chapterId(id,'1'),title:'第1集',currentEpisode:1}]};},
              account: function(cmd,input){
                if(cmd==='login'){if(input.identifier!=='test')throw Error('invalid');host.saveState('session','ok');}
                if(cmd==='logout')host.saveState('session','');
                return {loggedIn:host.loadState('session')==='ok',name:'Fixture'};
              },
              resolveMedia: function(task){
                if(task.dramaTitle!=='Fixture' || task.index!==1 || task.downloadQuality!==0)throw Error('task fields');
                if(host.loadState('session')!=='ok'){var e=Error('登录');e.loginRequired=true;throw e;}
                host.cacheSet('object',{a:42},10000);
                if(host.cacheGet('object').a!==42)throw Error('cache');
                if(host.hexEncode(host.md5('abc'))!=='900150983cd24fb0d6963f7d28e17f72')throw Error('md5');
                var p=host.fetchPlaylist({url:${JSONObject.quote(url)}});
                if(!p.playlist || p.durationMs!==4500)throw Error('playlist');
                return {url:p.url,playlist:p.playlist,durationMs:p.durationMs,variants:[{url:p.url,quality:720}]};
              },
              danmakuIds: function(task){return {series:'a',video:'b'};},
              danmaku: function(series,video,start,duration){return [{timeMs:1000,text:'test',color:16777215}];}
            };
        """.trimIndent()
        ok("modules.installFiles", JSONObject().put("manifest", manifest.toString()).put("main", js))
        val source = JSONObject().put("source", "fixture")
        check((ok("source.categories", source) as JSONArray).length() == 1)
        check((ok("source.catalog", source) as JSONObject).getJSONArray("items").length() == 1)
        check((ok("source.search", JSONObject(source.toString()).put("query", "test")) as JSONObject).getJSONArray("items").length() == 1)
        val detail = ok("source.detail", JSONObject(source.toString()).put("sourceId", "1")) as JSONObject
        val chapter = detail.getJSONArray("chapters").getJSONObject(0)
        val task = JSONObject(source.toString()).put("dramaId", "fixture:1").put("dramaTitle", "Fixture").put("chapter", chapter)
        check(request("source.resolve", task).optBoolean("loginRequired"))
        check((ok("source.account", JSONObject(source.toString()).put("command", "login").put("input", JSONObject().put("identifier", "test"))) as JSONObject).getBoolean("loggedIn"))
        val media = ok("source.resolve", task) as JSONObject
        check(media.getLong("durationMs") == 4500L)
        val prepared = ok("proxy.prepare", JSONObject().put("url", url)) as JSONObject
        check(prepared.getBoolean("hls"))
        core.proxy.uiReader = { name -> if (name == "index.html") "fixture UI".toByteArray() else null }
        check(URL(core.proxy.uiUrl).readText() == "fixture UI")
        val proxyUrl = ok("proxy.url", media) as String
        val proxied = URL(proxyUrl).readText()
        check(proxied.contains("#EXTM3U"))
        val segment = proxied.lineSequence().first { it.startsWith("http") }
        check(URL(segment).readBytes().contentEquals(byteArrayOf(1,2,3,4)))
        check((ok("danmaku.fetch", JSONObject(task.toString()).put("durationMs",4500)) as JSONArray).length() == 1)
        val progressKey = "fixture:1|fixture:1:1"
        ok("progress.set", JSONObject().put("key", progressKey).put("value", JSONObject().put("position", 3)))
        check((ok("progress.get", JSONObject().put("key", progressKey)) as JSONObject).getInt("position") == 3)
        check(ModuleStore.compareVersions("v1.0.9", "1.0.10") < 0)
        ok("modules.enable", JSONObject().put("id", "fixture").put("enabled", false))
        check(!request("source.categories", source).optBoolean("ok"))
        ok("modules.enable", JSONObject().put("id", "fixture").put("enabled", true))
        ok("modules.uninstall", JSONObject().put("id", "fixture"))
        check(!request("source.categories", source).optBoolean("ok"))
        println("PASS: local module lifecycle, account, fetchPlaylist, HLS proxy, danmaku, progress, versions")
    } finally {
        core.proxy.close()
        server.stop(0)
        dir.deleteRecursively()
    }
}

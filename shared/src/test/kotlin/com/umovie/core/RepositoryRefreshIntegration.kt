package com.umovie.core

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.nio.file.Files
import org.json.JSONArray
import org.json.JSONObject

/** Local synthetic repository served over real HTTP. No external source execution. */
fun main() {
    val temp=Files.createTempDirectory("youmu-repository-test").toFile()
    val server=HttpServer.create(InetSocketAddress("127.0.0.1",0),0)
    val base="http://127.0.0.1:${server.address.port}/"
    var version="1.0.0";var actualVersion="1.0.1";var actualId="fixture";var fail=false;var hits=0;var mixed=false;var malformed=false
    fun entry()=JSONObject().put("id","fixture").put("name","Fixture").put("version",version).put("api",1)
        .put("sha256",JSONObject().put("manifest.json",base+"manifest.json").put("main.js",base+"main.js"))
    server.createContext("/"){ exchange ->
        val path=exchange.requestURI.path
        val status=if(path=="/index.json"&&fail)503 else 200
        val text=when(path){
            "/index.json"->{hits++;check(exchange.requestHeaders.getFirst("Cache-Control")?.contains("no-cache")==true);if(malformed) "{\"format\":1,\"modules\":[{\"name\":\"unfinished" else JSONObject().put("format",1).put("modules",JSONArray().put(entry()).apply {
                if(mixed) {
                    put(JSONObject().put("id","../invalid").put("version","1.0"))
                    put(entry().put("name","Alternate display label"))
                    put(entry().put("id","another"))
                    put(entry().put("id","conflict"))
                    put(entry().put("id","conflict").put("repo","different/repo"))
                }
            }).toString()}
            "/manifest.json"->JSONObject().put("id",actualId).put("name","Fixture").put("version",actualVersion).put("api",1).put("runtime","js").toString()
            else->"module.exports = {};"
        }
        val bytes=text.toByteArray(Charsets.UTF_8)
        exchange.sendResponseHeaders(status,bytes.size.toLong());exchange.responseBody.use{it.write(bytes)}
    }
    server.start()
    try {
        val store=Store(temp)
        store.saveObj("index-cache-r2.json",JSONObject().put("time",System.currentTimeMillis()).put("data",JSONArray()))
        val modules=ModuleStore(store,base+"index.json")
        check(!store.file("index-cache-r2.json").exists())
        check(modules.indexWithState(true).getJSONObject(0).getString("version")=="1.0.0")
        check(runCatching{modules.update("fixture",false)}.exceptionOrNull()!!.message!!.contains("版本不一致"))
        check(modules.manifest("fixture")==null)
        version="1.0.2";actualVersion="1.0.2"
        check(modules.indexWithState(true).getJSONObject(0).getString("version")=="1.0.2"&&hits==2)
        check(modules.update("fixture",false).getString("version")=="1.0.2")
        val oldKey=modules.readModule("fixture")!!.catalogKey
        version="1.0.0";actualVersion="1.0.0"
        check(modules.indexWithState(true).getJSONObject(0).getBoolean("needsDowngrade"))
        check(runCatching{modules.update("fixture",false)}.exceptionOrNull()!!.message!!.contains("低于已安装"))
        actualId="other"
        check(runCatching{modules.update("fixture",false)}.exceptionOrNull()!!.message!!.contains("ID 不一致"))
        actualId="fixture";actualVersion="1.0.2"
        check(runCatching{modules.update("fixture",true,true,"1.0.0")}.exceptionOrNull()!!.message!!.contains("版本不一致"))
        check(modules.manifest("fixture")!!.getString("version")=="1.0.2")
        actualVersion="1.0.0"
        check(modules.update("fixture",true,true,"1.0.0").getString("version")=="1.0.0")
        check(modules.readModule("fixture")!!.catalogKey!=oldKey)
        val key=modules.readModule("fixture")!!.catalogKey
        modules.update("fixture",true,true,"1.0.0")
        check(modules.readModule("fixture")!!.catalogKey!=key)
        fail=true
        check(runCatching{modules.indexWithState(true)}.isFailure)
        check(runCatching{modules.index(false)}.isFailure)
        check(hits==10&&!store.file("index-cache-r2.json").exists())
        fail=false;mixed=true
        val filtered=modules.indexWithState(true)
        check(filtered.length()==2 && filtered.getJSONObject(0).getString("id")=="fixture")
        check(filtered.getJSONObject(0).getJSONArray("repositoryWarnings").length()==3)
        check(filtered.getJSONObject(1).getString("id")=="another")
        malformed=true
        val invalid=runCatching{modules.indexWithState(true)}.exceptionOrNull()?.message.orEmpty()
        check(invalid.contains("JSON 格式无效") && invalid.contains("字节"))
        println("PASS real local HTTP repository refresh, offline failure without disk fallback, strict version, explicit downgrade and revision isolation")
    } finally {server.stop(0);temp.deleteRecursively()}
}

package com.umovie.core
import org.json.*
import okhttp3.Client
import java.io.*
import java.nio.file.Files
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.*
import java.security.MessageDigest
private fun zip(vararg entries:Pair<String,ByteArray>):ByteArray {val buf=ByteArrayOutputStream();ZipOutputStream(buf).use { z->for((n,b) in entries){z.putNextEntry(ZipEntry(n));z.write(b);z.closeEntry()} };return buf.toByteArray()}
private fun hash(b:ByteArray)=MessageDigest.getInstance("SHA-256").digest(b).joinToString(""){"%02x".format(it.toInt() and 255)}
private fun dep(name:String, abi:String, b:ByteArray, bad:Boolean=false):JSONObject {val url="https://fixture.invalid/$name/$abi";Client.responses[url]=b;return JSONObject().put("dependencyName",name).put("version","fixture-1").put("artifacts",JSONArray().put(JSONObject().put("abiVersion","other").put("downloadUrl","https://fixture.invalid/wrong").put("sha256",hash(b))).put(JSONObject().put("abiVersion",abi).put("downloadUrl",url).put("sha256",if(bad) "0".repeat(64) else hash(b))))}
private fun setup(abi:String,node:ByteArray,lv:ByteArray,bad:Boolean=false){Client.responses[LogVarRuntime.DEPENDENCIES_URL]=JSONObject().put("code",200).put("data",JSONArray().put(dep("logvar",abi,lv,bad)).put(dep("node",abi,node))).toString().toByteArray()}
private fun waitDone(r:LogVarRuntime):JSONObject {repeat(300){val s=r.status();if(s.optString("phase") in listOf("error","installed","canceled"))return s;Thread.sleep(20)};error("timeout")}
// Synthetic shared-object headers: no Android machine code is executed on the host.
private fun androidElf(abi:String, pie:Boolean=false):ByteArray {
    val is64=abi=="arm64-v8a";val data=ByteArray(256);val b=ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN)
    data[0]=127;data[1]=69;data[2]=76;data[3]=70;data[4]=if(is64) 2 else 1;data[5]=1;data[6]=1
    b.putShort(16,3);b.putShort(18,if(is64) 183 else 40)
    if(is64){b.putLong(32,64);b.putShort(54,56);b.putShort(56,1)}else{b.putInt(28,64);b.putShort(42,32);b.putShort(44,1)}
    b.putInt(64,if(pie) 3 else 1);return data
}
fun main(){val root=Files.createTempDirectory("logvar-fixture").toFile();try{
    val lv=zip("./" to byteArrayOf(),"wrapped/danmu_api/server.js" to "// fixture".toByteArray())
    val win=zip("node-runtime/bin/node.exe" to byteArrayOf(77,90,0,0))
    val r=LogVarRuntime(Store(File(root,"win")),"windows");setup("x86-64",win,lv);r.download();val done=waitDone(r);check(done.optBoolean("installed")){done.optString("error")};check(Client.visits.takeLast(2)==listOf("https://fixture.invalid/node/x86-64","https://fixture.invalid/logvar/x86-64"));check(File(root,"win/logvar-runtime/installed/logvar/wrapped/danmu_api/server.js").isFile);println("Windows x64: separate packages, nested server.js, architecture selection PASS")
    Thread.sleep(150);setup("x86-64",win,lv,true);r.download();val fail=waitDone(r);check(fail.optString("phase")=="error" && fail.optBoolean("installed") && fail.optString("error").contains("SHA-256"));r.close();println("SHA-256 mismatch, preserve previous installation PASS")
    check(LogVarRuntime.DEPENDENCIES_URL=="https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/node-logvar.json")
    for(abi in listOf("arm64-v8a","armeabi-v7a")){
        val n=zip("runtime/bin/node" to androidElf(abi,true),"runtime/lib/libnode.so" to androidElf(abi))
        val a=LogVarRuntime(Store(File(root,abi)),"android");a.androidAbi=abi;setup(abi,n,lv);a.download();val d=waitDone(a);check(d.optBoolean("installed")){d.optString("error")}
        check(!d.optBoolean("nodeAvailable") && !d.optBoolean("launchReady"));a.configure(JSONObject().put("enabled",true));val first=runCatching{a.ensureStarted()}.exceptionOrNull()?.message;check(first?.contains("APK") == true)
        val second=runCatching{a.ensureStarted()}.exceptionOrNull()?.message;check(first==second && !a.status().optBoolean("running"));a.close()
        val installed=File(root,"$abi/logvar-runtime/installed");val marker=File(installed,"manifest.json");val m=JSONTokener(marker.readText()).nextValue() as JSONObject;check(m.optString("node")=="node/runtime/lib/libnode.so")
        // Simulate an old manifest that recorded a PIE. The new runtime discovers libnode.so.
        marker.writeText(m.put("node","node/runtime/bin/node").toString());val migrated=LogVarRuntime(Store(File(root,abi)),"android");migrated.androidAbi=abi;check(migrated.status().optBoolean("installed"));migrated.close()
        println("Android $abi: libnode.so selected, old manifest migrated, missing APK launcher safely rejected PASS")
        for((kind,invalid) in listOf("pie" to androidElf(abi,true),"wrong-abi" to androidElf(if(abi=="arm64-v8a") "armeabi-v7a" else "arm64-v8a"))){
            val bad=LogVarRuntime(Store(File(root,"$abi-$kind")),"android");bad.androidAbi=abi;setup(abi,zip("libnode.so" to invalid),lv);bad.download();val f=waitDone(bad);check(f.optString("phase")=="error" && f.optString("error").contains("libnode.so"));bad.close()
        }
    }
    println("Android: wrong ABI and PIE masquerading as shared library rejected PASS")
    // Use a host shell launcher to assert the exact environment of both probe and service,
    // then exec a real host Node. This does not execute the ARM launchers or Android libraries.
    val actualNode = System.getenv("LOGVAR_TEST_NODE")?.let(::File) ?: System.getenv("PATH").split(File.pathSeparator).map { File(it,"node") }.firstOrNull { it.canExecute() }
    if (actualNode != null) {
        val script = "require('http').createServer((q,s)=>s.end('fixture')).listen(9321,'127.0.0.1');"
        val launcher=File(root,"liblogvar_node.so")
        launcher.writeText("""#!/bin/sh
            test -f "${'$'}LOGVAR_NODE_LIB" || exit 31
            case "${'$'}LOGVAR_NODE_LIB" in */node/runtime/lib/libnode.so) ;; *) exit 32 ;; esac
            case "${'$'}LD_LIBRARY_PATH" in "${'$'}{LOGVAR_NODE_LIB%/*}":*) ;; *) exit 33 ;; esac
            exec "${actualNode.absolutePath}" "${'$'}@"
        """.trimIndent()+"\n");launcher.setExecutable(true)
        val a=LogVarRuntime(Store(File(root,"mismatch")),"android");a.androidAbi="arm64-v8a";a.androidNode=launcher
        setup("arm64-v8a",zip("runtime/lib/libnode.so" to androidElf("arm64-v8a")),zip("danmu_api/server.js" to script.toByteArray()));a.download();val d=waitDone(a);check(d.optBoolean("installed") && d.optBoolean("nodeAvailable") && d.optString("bundledNodeVersion").isBlank());Thread.sleep(200)
        a.configure(JSONObject().put("enabled",true));check(a.ensureStarted());val st=a.status();check(st.optBoolean("running") && st.optString("bundledNodeVersion").isNotBlank() && st.optString("bundledNodeVersion")!=st.optString("nodeVersion"));a.close();println("Android policy: LOGVAR_NODE_LIB / LD_LIBRARY_PATH supplied to probe and service, real host Node reports version and starts fixture service PASS")
    } else error("Node required for runtime regression test")
    val stats=LogVarRuntime(Store(File(root,"stats")),"windows");stats.configure(JSONObject().put("enabled",true).put("remote","https://fixture.invalid"))
    Client.responses["https://fixture.invalid/api/v2/search/anime?keyword=show"]=JSONObject().put("animes",JSONArray().put(JSONObject().put("animeId","1").put("animeTitle","show").put("imageUrl","https://fixture.invalid/cover.png"))).toString().toByteArray()
    check(stats.search(JSONObject().put("keyword","show")).optJSONObject(0)?.optString("imageUrl")=="https://fixture.invalid/cover.png")
    val ep=JSONObject().put("episodeId","1").put("episodeTitle","Episode 1")
    Client.responses["https://fixture.invalid/api/v2/bangumi/1"]=JSONObject().put("bangumi",JSONObject().put("imageUrl","https://fixture.invalid/detail.png").put("episodes",JSONArray().put(ep))).toString().toByteArray()
    check(stats.episodes(JSONObject().put("provider","logvar").put("id","1")).optJSONObject(0)?.optString("imageUrl")=="https://fixture.invalid/detail.png")
    val url="https://fixture.invalid/api/v2/comment/1?format=json&duration=true";val req=JSONObject().put("provider","logvar").put("episodeId","1")
    Client.responses[url]=JSONObject().put("comments",JSONArray().put(JSONObject())).put("videoDuration",1420.0).toString().toByteArray()
    val meta=stats.episodeStats(req);check(meta.optDouble("commentCount")==1.0 && meta.optDouble("videoDuration")==1420.0)
    Client.responses[url]=JSONObject().put("comments",JSONArray()).toString().toByteArray();check(stats.episodeStats(req).opt("videoDuration")==JSONObject.NULL)
    Client.responses[url]=JSONObject().put("data",JSONObject().put("comments",JSONArray().put(JSONObject()).put(JSONObject())).put("metadata",JSONObject().put("videoDuration", "00:24:15"))).toString().toByteArray()
    val nested=stats.episodeStats(req);check(nested.optDouble("commentCount")==2.0 && nested.optDouble("videoDuration")==1455.0)
    Client.responses[url]=JSONObject().put("data",JSONObject().put("statistics",JSONObject().put("totalComments",0).put("durationMs",90000))).toString().toByteArray()
    val ms=stats.episodeStats(req);check(ms.optDouble("commentCount")==0.0 && ms.optDouble("videoDuration")==90.0)
    Client.responses[url]=JSONObject().put("data",JSONObject()).toString().toByteArray();check(stats.episodeStats(req).opt("commentCount")==JSONObject.NULL)
    println("Nested response metadata, zero count, HH:MM:SS, explicit milliseconds, absent count PASS")
    stats.close();println("API metadata: search/detail poster, count and explicit duration, missing duration PASS")
    val evil=zip("../escape.js" to byteArrayOf(1));val e=LogVarRuntime(Store(File(root,"unsafe")),"windows");setup("x86-64",win,evil);e.download();val f=waitDone(e);check(f.optString("phase")=="error" && !f.optBoolean("installed"));e.close();println("ZIP traversal rejected PASS")
}finally{root.deleteRecursively()}}

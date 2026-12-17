package com.umovie.desktop

import com.umovie.core.TvboxSpiderEngine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

fun main(args: Array<String>) {
    val jar = args.getOrNull(0) ?: "D:/Code---Project/Android/UYouMuPlayer/build/tbx/spider2.jar"
    val api = args.getOrNull(1) ?: "csp_XBPQ"
    val ext = args.getOrNull(2) ?: ""
    val action = args.getOrNull(3) ?: "home"
    val e = TvboxSpiderEngine(File("D:/Code---Project/Android/UYouMuPlayer/build/tbx/engine"))
    e.context = android.app.Application()
    e.jarClassLoader = { f -> TvboxJvmLoader.classLoader(f) }
    val extValue = if (ext.startsWith("@")) File(ext.substring(1)).readText(Charsets.UTF_8).trim() else ext
    val p = JSONObject().put("jarUrl", jar).put("api", api).put("ext", extValue).put("siteKey", "test").put("action", action)
        .put("args", JSONArray(args.drop(4)))
    val t = System.currentTimeMillis()
    try {
        val r = e.call(p)
        println("OK ${System.currentTimeMillis() - t}ms: " + r.toString().take(1500))
    } catch (ex: Throwable) {
        println("FAIL ${System.currentTimeMillis() - t}ms: " + ex)
        ex.printStackTrace()
    }
}
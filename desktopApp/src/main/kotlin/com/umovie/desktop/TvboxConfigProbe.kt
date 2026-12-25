package com.umovie.desktop

import com.umovie.core.ConfigDecoder
import com.umovie.core.Core
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.util.concurrent.TimeUnit

fun main(args: Array<String>) {
    val cfgUrl = args.getOrNull(0) ?: "https://cnb.cool/xiaomi666888/devcontainer/-/git/raw/main/gege.json"
    val filter = (args.getOrNull(1) ?: "").split(",").map { it.trim() }.filter { it.isNotEmpty() }
    val workDir = File(System.getProperty("java.io.tmpdir"), "umovie-config-probe").apply { mkdirs() }
    val core = Core(File(workDir, "core"), "windows")
    core.tvboxEngine.context = android.app.Application()
    core.tvboxEngine.jarClassLoader = { f -> TvboxJvmLoader.classLoader(f) }

    // Theme export/import RPC round-trip check
    try {
        val css = "body[data-design=\"__THEME_ID__\"], body.appearance-__THEME_ID__ { --bg: #101828; --surface: #1b2538; --primary: #6ea8ff; }"
        val ins = core.dispatch("themes.installCss", JSONObject().put("name", "ProbeTestTheme").put("css", css).toString())
        println("THEME_INSTALL: " + ins.toString().take(240))
        val id = JSONObject(ins).optJSONObject("data")?.optString("id") ?: ""
        val ex = core.dispatch("themes.export", JSONObject().put("id", id).toString())
        val exData = JSONObject(ex).optJSONObject("data") ?: JSONObject()
        println("THEME_EXPORT: name=" + exData.optString("name") + " b64len=" + exData.optString("base64").length + " ok=" + JSONObject(ex).optBoolean("ok"))
        val lst = core.dispatch("themes.list", "{}")
        println("THEME_LIST count: " + (JSONArray(JSONObject(lst).optJSONArray("data")?.toString() ?: "[]").length()))
    } catch (t: Throwable) {
        println("THEME_RPC_FAIL: " + t)
    }

    val client = okhttp3.OkHttpClient.Builder().connectTimeout(20, TimeUnit.SECONDS).readTimeout(40, TimeUnit.SECONDS).build()
    val raw = client.newCall(okhttp3.Request.Builder().url(cfgUrl).header("User-Agent", "Mozilla/5.0").build()).execute().use { it.body?.string() ?: "" }
    val decRes = JSONObject(core.dispatch("tvbox.decodeConfig", JSONObject().put("text", raw).toString()))
    val decData = decRes.opt("data")
    val decoded = if (decData is JSONObject) decData.optString("text", decData.toString()) else decData?.toString() ?: ""
    val cleanDecoded = if (decoded.trim().startsWith("{")) decoded else ConfigDecoder.decode(raw)
    val cfg = JSONObject(cleanDecoded)
    val rootSpider = joinUrl(cfgUrl, cfg.optString("spider"))
    val sites = cfg.optJSONArray("sites") ?: JSONArray()
    val chosen = ArrayList<JSONObject>()
    for (i in 0 until sites.length()) {
        val s = sites.optJSONObject(i) ?: continue
        val k = s.optString("key"); val n = s.optString("name"); val a = s.optString("api")
        if (filter.isEmpty()) {
            if (a.startsWith("csp_") && k !in listOf("config", "MyConfig", "Douban")) chosen.add(s)
        } else if (filter.any { f -> k.equals(f, true) || n.contains(f, true) || a.equals(f, true) }) chosen.add(s)
        if (chosen.size >= 5) break
    }
    println("CONFIG sites=${sites.length()} rootSpider=${rootSpider.take(90)} chosen=${chosen.size}")
    for (s in chosen) {
        val siteKey = s.optString("key").ifEmpty { s.optString("api") }
        val api = s.optString("api")
        val jarUrl = joinUrl(cfgUrl, s.optString("jar").ifBlank { rootSpider })
        val extAny = s.opt("ext")
        val ext = when (extAny) { null, JSONObject.NULL -> ""; is String -> extAny; else -> extAny.toString() }
        val baseP = JSONObject().put("jarUrl", jarUrl).put("spider", rootSpider).put("kind", "jar")
            .put("type", s.optInt("type", 3)).put("api", api).put("ext", ext).put("siteKey", siteKey).put("siteName", s.optString("name")).put("timeoutMs", 60000L)
        fun call(action: String, args: JSONArray): JSONObject {
            val t0 = System.currentTimeMillis()
            return try {
                val r = core.tvboxEngine.call(JSONObject(baseP.toString()).put("action", action).put("args", args))
                val obj = if (r is JSONObject) r else JSONObject().put("raw", r.toString())
                JSONObject().put("ok", true).put("ms", System.currentTimeMillis() - t0).put("preview", obj.toString().take(500))
            } catch (e: Throwable) {
                JSONObject().put("ok", false).put("ms", System.currentTimeMillis() - t0).put("err", "${e.javaClass.simpleName}: ${e.message}")
            }
        }
        println("SITE $siteKey | ${s.optString("name")} | api=$api")
        println("  home: " + call("home", JSONArray().put(false)).toString().take(420))
        val cat = call("category", JSONArray().put("1").put("1").put(true).put(JSONObject()))
        println("  cat1: " + cat.toString().take(300))
        if (cat.optBoolean("ok")) {
            // extract real vod_id from category via engine directly to run detail/play
            try {
                val rawCat = core.tvboxEngine.call(JSONObject(baseP.toString()).put("action", "category").put("args", JSONArray().put("1").put("1").put(true).put(JSONObject()))) as JSONObject
                val list = rawCat.optJSONArray("list")
                if (list != null && list.length() > 0) {
                    val vid = list.optJSONObject(0).optString("vod_id")
                    val vname = list.optJSONObject(0).optString("vod_name")
                    println("  detail: " + call("detail", JSONArray().put(vid)).toString().take(420))
                    println("  search: " + call("search", JSONArray().put(vname.take(3).ifEmpty { "斗罗" }).put(false).put("1")).toString().take(320))
                }
            } catch (e: Throwable) { println("  extra err " + e.message) }
        }
    }
    kotlin.system.exitProcess(0)
}

private fun joinUrl(base: String, rel: String): String {
    val r = rel.trim()
    if (r.isEmpty() || r.startsWith("http://", true) || r.startsWith("https://", true)) return r
    return runCatching { URL(URL(base), r).toString() }.getOrDefault(r)
}

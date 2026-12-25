package com.umovie.app

import android.app.Activity
import android.os.Bundle
import android.util.Log
import com.umovie.core.ConfigDecoder
import com.umovie.core.Core
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.util.Base64
import java.util.concurrent.TimeUnit

/** Debug-only RPC / TVBox source / action probe. Writes JSON to getExternalFilesDir("probes")/<name>.json and logcat UMovieProbe. */
class TvboxProbeActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val name = intent.getStringExtra("out") ?: "probe_${System.currentTimeMillis()}"
        val mode = intent.getStringExtra("mode") ?: "rpc"
        val method = intent.getStringExtra("method") ?: ""
        val paramsText = intent.getStringExtra("paramsB64")?.let {
            runCatching { String(Base64.getDecoder().decode(it), Charsets.UTF_8) }.getOrNull()
        } ?: (intent.getStringExtra("params") ?: "{}")
        val url = intent.getStringExtra("url") ?: ""
        val siteApi = intent.getStringExtra("api") ?: ""
        val siteKeyExtra = intent.getStringExtra("siteKey") ?: ""
        val extExtra = intent.getStringExtra("ext") ?: ""
        val jarExtra = intent.getStringExtra("jar") ?: ""
        val tidExtra = intent.getStringExtra("tid") ?: ""
        val keys = (intent.getStringExtra("keys") ?: "").split(',').map { it.trim() }.filter { it.isNotEmpty() }
        Thread {
            try {
                val core = AppCore.get(applicationContext)
                TvboxRuntimeInit.setup(applicationContext, core)
                val outDir = File(getExternalFilesDir(null), "probes").apply { mkdirs() }
                val text: String = when (mode) {
                    "rpc" -> core.dispatch(method, paramsText)
                    "action" -> runActionProbe(core, siteApi, siteKeyExtra, extExtra, jarExtra, tidExtra, paramsText, outDir, name)
                    else -> runSourceProbe(core, url, keys, outDir, name).toString()
                }
                File(outDir, "$name.json").writeText(text, Charsets.UTF_8)
                Log.i("UMovieProbe", "PROBE_DONE $name bytes=${text.length} preview=${text.take(500)}")
            } catch (t: Throwable) {
                val err = JSONObject().put("ok", false).put("error", t.stackTraceToString()).toString()
                try { File(File(getExternalFilesDir(null), "probes"), "$name.json").writeText(err, Charsets.UTF_8) } catch (_: Throwable) {}
                Log.e("UMovieProbe", "PROBE_FAIL $name", t)
            }
            runOnUiThread { finish() }
        }.start()
    }

    private fun joinUrl(base: String, rel: String): String {
        val r = rel.trim()
        if (r.isEmpty() || r.startsWith("http://", true) || r.startsWith("https://", true)) return r
        return runCatching { URL(URL(base), r).toString() }.getOrDefault(r)
    }

    private fun runActionProbe(core: Core, siteApi: String, siteKey: String, ext: String, jar: String, tid: String, paramsText: String, outDir: File, name: String): String {
        val p0 = JSONObject().put("jarUrl", jar).put("spider", jar).put("kind", "jar").put("type", 3)
            .put("api", siteApi).put("siteKey", siteKey.ifEmpty { siteApi }).put("ext", ext).put("siteName", siteKey).put("timeoutMs", 90000L)
        val home = (core.tvboxEngine.call(JSONObject(p0.toString()).put("action", "home").put("args", JSONArray().put(false))) as? JSONObject) ?: JSONObject()
        File(outDir, "${name}_home.json").writeText(home.toString(), Charsets.UTF_8)
        val catTid = tid.ifEmpty {
            val cls = (home.optJSONArray("class") ?: home.optJSONObject("home")?.optJSONArray("class"))
            if (cls != null && cls.length() > 0) cls.optJSONObject(0)?.optString("type_id", "") ?: "" else ""
        }
        val cat = if (catTid.isNotEmpty()) (core.tvboxEngine.call(JSONObject(p0.toString()).put("action", "category").put("args", JSONArray().put(catTid).put("1").put(true).put(JSONObject()))) as? JSONObject ?: JSONObject()) else JSONObject()
        File(outDir, "${name}_category.json").writeText(cat.toString(), Charsets.UTF_8)
        val list = cat.optJSONArray("list") ?: JSONArray()
        val out = JSONObject().put("siteKey", siteKey).put("api", siteApi).put("tid", catTid).put("catCount", list.length()).put("actions", JSONArray())
        val opts = runCatching { JSONObject(paramsText) }.getOrDefault(JSONObject())
        val maxActions = opts.optInt("maxActions", 10)
        val filter = opts.optString("filter", "")
        var done = 0
        for (i in 0 until list.length()) {
            val item = list.optJSONObject(i) ?: continue
            val act = item.optString("action", "")
            if (act.isEmpty()) continue
            val nm = item.optString("vod_name", item.optString("name", ""))
            if (filter.isNotEmpty() && !(act.contains(filter, true) || nm.contains(filter, true))) continue
            if (done >= maxActions) break
            done++
            val entry = JSONObject().put("name", nm).put("action", act).put("vod_id", item.optString("vod_id", ""))
            try {
                val r = core.tvboxEngine.call(JSONObject(p0.toString()).put("action", "action").put("args", JSONArray().put(act)))
                entry.put("ok", true).put("result", r)
            } catch (t: Throwable) {
                entry.put("ok", false).put("error", "${t.javaClass.simpleName}: ${t.message}")
            }
            out.getJSONArray("actions").put(entry)
        }
        return out.toString()
    }

    private fun runSourceProbe(core: Core, url: String, keys: List<String>, outDir: File, name: String): JSONObject {
        val okHttp = okhttp3.OkHttpClient.Builder().connectTimeout(20, TimeUnit.SECONDS).readTimeout(40, TimeUnit.SECONDS).followRedirects(true).build()
        val req = okhttp3.Request.Builder().url(url).header("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36").build()
        val rawText = okHttp.newCall(req).execute().use { resp -> resp.body?.string() ?: "" }
        val decoded = ConfigDecoder.decode(rawText)
        File(outDir, "$name.config.json").writeText(decoded, Charsets.UTF_8)
        val cfg = JSONObject(decoded)
        val baseUrl = url
        val rootSpider = joinUrl(baseUrl, cfg.optString("spider"))
        val sitesArr = cfg.optJSONArray("sites") ?: JSONArray()
        val allSites = ArrayList<JSONObject>()
        for (i in 0 until sitesArr.length()) sitesArr.optJSONObject(i)?.let { allSites.add(it) }
        val chosen = if (keys.isNotEmpty()) allSites.filter { s -> s.optString("key") in keys || keys.any { k -> s.optString("key").contains(k) || s.optString("name").contains(k) } }.take(keys.size + 4)
        else allSites.filter { s -> val a = s.optString("api"); a.startsWith("csp_") && s.optString("key") !in listOf("config", "MyConfig", "Douban") }.take(5)
        val report = JSONObject().put("url", url).put("decodedLength", decoded.length).put("siteCount", allSites.size)
            .put("spider", rootSpider).put("matchedSites", chosen.size).put("results", JSONArray())
        val results = report.getJSONArray("results")
        for (s in chosen) {
            val siteKey = s.optString("key").ifEmpty { s.optString("api") }
            val api = s.optString("api")
            val jarRaw = s.optString("jar").trim().ifEmpty { rootSpider }
            val jarUrl = joinUrl(baseUrl, jarRaw)
            val extAny = s.opt("ext")
            val ext = when (extAny) { null, JSONObject.NULL -> ""; is String -> extAny; else -> extAny.toString() }
            val siteReport = JSONObject().put("key", siteKey).put("name", s.optString("name")).put("api", api).put("jarUrl", jarUrl).put("steps", JSONObject())
            val steps = siteReport.getJSONObject("steps")
            val baseP = JSONObject().put("jarUrl", jarUrl).put("spider", rootSpider).put("kind", "jar")
                .put("type", s.optInt("type", 3)).put("api", api).put("ext", ext).put("siteKey", siteKey)
                .put("siteName", s.optString("name")).put("timeoutMs", 90000L)
            s.optJSONObject("header")?.let { baseP.put("header", it) }
            fun step(label: String, action: String, args: JSONArray): JSONObject {
                val started = System.currentTimeMillis()
                val r: JSONObject = try {
                    val p = JSONObject(baseP.toString()).put("action", action).put("args", args)
                    val raw = core.tvboxEngine.call(p)
                    when (raw) { is JSONObject -> raw else -> JSONObject().put("value", raw.toString()) }
                } catch (t: Throwable) {
                    JSONObject().put("__error", "${t.javaClass.simpleName}: ${t.message}")
                }
                File(outDir, "${name}_${siteKey}_${label}.json").writeText(r.toString(), Charsets.UTF_8)
                val summary = if (r.has("__error")) JSONObject().put("ok", false).put("ms", System.currentTimeMillis() - started).put("error", r.optString("__error"))
                else JSONObject().put("ok", true).put("ms", System.currentTimeMillis() - started).put("summary", summarize(action, r))
                steps.put(label, summary)
                return r
            }
            val homeR = step("home", "home", JSONArray().put(false))
            val homeInner = homeR.optJSONObject("home")
            val clsArr = homeR.optJSONArray("class") ?: homeInner?.optJSONArray("class")
            val tids = ArrayList<String>()
            if (clsArr != null) for (ci in 0 until minOf(clsArr.length(), 2)) {
                val t = clsArr.optJSONObject(ci)?.optString("type_id", "") ?: ""
                if (t.isNotEmpty()) tids.add(t)
            }
            val firstList = homeR.optJSONArray("list") ?: homeInner?.optJSONArray("list")
            var vodId = if (firstList != null && firstList.length() > 0) firstList.optJSONObject(0)?.optString("vod_id", "") ?: "" else ""
            var vodName = if (firstList != null && firstList.length() > 0) firstList.optJSONObject(0)?.optString("vod_name", "") ?: "" else ""
            if (tids.isNotEmpty()) {
                val catR = step("category", "category", JSONArray().put(tids[0]).put("1").put(true).put(JSONObject()))
                val l = catR.optJSONArray("list")
                if (vodId.isEmpty() && l != null && l.length() > 0) { vodId = l.optJSONObject(0)?.optString("vod_id", "") ?: ""; vodName = l.optJSONObject(0)?.optString("vod_name", "") ?: "" }
            }
            if (vodId.isNotEmpty()) {
                val detR = step("detail", "detail", JSONArray().put(vodId))
                val dl = detR.optJSONArray("list")
                val detVod = if (dl != null && dl.length() > 0) dl.optJSONObject(0) else null
                val from = detVod?.optString("vod_play_from", "") ?: ""
                val urls = detVod?.optString("vod_play_url", "") ?: ""
                if (from.isNotEmpty() && urls.isNotEmpty()) {
                    val flag = from.split("$$$")[0].trim()
                    val epGroup = urls.split("$$$")[0].split("#")[0]
                    val playId = if (epGroup.contains("$")) epGroup.substringAfter("$") else epGroup
                    step("play", "play", JSONArray().put(flag).put(playId).put(JSONArray()))
                }
                val kw = vodName.replace(Regex("[\\[【\\(（].*?[\\]】\\)）]"), "").trim().take(4).ifEmpty { "斗罗" }
                step("search", "search", JSONArray().put(kw).put(false).put("1"))
            }
            results.put(siteReport)
        }
        return report
    }

    private fun summarize(action: String, o: JSONObject): JSONObject {
        val out = JSONObject()
        when (action) {
            "home" -> {
                val inner = o.optJSONObject("home")
                out.put("class", (o.optJSONArray("class") ?: inner?.optJSONArray("class"))?.length() ?: 0)
                    .put("list", (o.optJSONArray("list") ?: inner?.optJSONArray("list"))?.length() ?: 0)
            }
            "category", "search" -> {
                out.put("list", o.optJSONArray("list")?.length() ?: 0)
                val l = o.optJSONArray("list")
                if (l != null && l.length() > 0) out.put("firstVod", l.optJSONObject(0)?.optString("vod_name"))
            }
            "detail" -> {
                val l = o.optJSONArray("list")
                val v = if (l != null && l.length() > 0) l.optJSONObject(0) else null
                out.put("name", v?.optString("vod_name")).put("playFrom", v?.optString("vod_play_from")?.take(100))
            }
            "play" -> {
                out.put("parse", o.optInt("parse", -1)).put("urlType", if (o.opt("url") is JSONArray) "array" else "string")
                    .put("url", o.optString("url").take(160)).put("msg", o.optString("msg").take(120))
            }
        }
        return out
    }
}

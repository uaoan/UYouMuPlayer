package com.umovie.core

import com.github.avbox.osc.bean.ParseBean
import com.github.avbox.osc.net.SuperParse
import com.github.avbox.osc.util.ConfigDefaults
import com.github.avbox.osc.util.HeaderGuard
import com.github.avbox.osc.util.net.Http
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

object PlayResultSupport {

    /** 1:1 from AVBox PlayLoader.normalizePlayerResult */
    fun normalizePlayerResult(result: JSONObject?): JSONObject? {
        if (result == null || result.length() == 0) return null
        val normalized = JSONObject(result.toString())
        val url = normalized.optString("url", "")
        val hObj = normalized.opt("header")
        if (hObj is String && hObj.trim().startsWith("{")) {
            runCatching { normalized.put("header", JSONObject(hObj.trim())) }
        }
        if (url.startsWith("proxy://")) {
            normalized.put("url", ConfigDefaults.checkReplaceProxy(url))
        } else if (url.startsWith("video://")) {
            normalized.put("url", url.substring(8))
            normalized.put("parse", 1)
        } else if (url.trimStart().startsWith("[")) {
            normalized.put("parse", 0)
        } else if (!normalized.has("parse") && !normalized.has("jx") && ConfigDefaults.isVideoFormat(url)) {
            normalized.put("parse", 0)
        }
        return normalized
    }

    /** 1:1 from AVBox PlayLoader.mergeSiteHeaders */
    fun mergeSiteHeaders(result: JSONObject?, siteHeader: Map<String, String>?): JSONObject? {
        if (result == null || siteHeader.isNullOrEmpty()) return result
        val merged = JSONObject()
        val keys = siteHeader.keys.toList()
        for (k in keys) merged.put(k, siteHeader[k])
        val existing = result.opt("header")
        if (existing is JSONObject) {
            for (k in existing.keys()) merged.put(k, existing.opt(k))
        } else if (existing is String && existing.trim().startsWith("{")) {
            try {
                val o = JSONObject(existing)
                for (k in o.keys()) merged.put(k, o.opt(k))
            } catch (_: Throwable) {}
        }
        val out = JSONObject(result.toString())
        out.put("header", merged)
        return out
    }

    fun appendJsonHeaders(target: HashMap<String, String>, value: Any?) {
        if (value == null || value === JSONObject.NULL) return
        if (value is JSONObject) {
            for (key in value.keys()) {
                val v = value.opt(key)
                if (v != null && v !== JSONObject.NULL && HeaderGuard.isSendable(key, v.toString())) {
                    target[key] = v.toString().trim()
                }
            }
        } else if (value is String && value.trim().startsWith("{")) {
            try { appendJsonHeaders(target, JSONObject(value.trim())) } catch (_: Throwable) {}
        }
    }

    fun extractPlayHeaders(playResult: JSONObject?): HashMap<String, String>? {
        if (playResult == null) return null
        val headers = HashMap<String, String>()
        appendJsonHeaders(headers, playResult.opt("header"))
        appendJsonHeaders(headers, playResult.opt("headers"))
        val ua = playResult.optString("user-agent", "").trim()
        if (ua.isNotEmpty()) headers["User-Agent"] = ua
        val referer = playResult.optString("referer", "").trim()
        if (referer.isNotEmpty()) headers["Referer"] = referer
        return headers
    }

    private fun putHeaders(target: JSONObject?, headers: HashMap<String, String>?) {
        if (target == null || headers == null) return
        for (key in headers.keys) target.put(key, headers[key])
    }

    /** 1:1 from AVBox PlayUrlResolver.jsonParse */
    fun jsonParse(input: String?, json: String): JSONObject? {
        val jsonPlayData = JSONObject(json)
        val playData = jsonPlayData.optJSONObject("data") ?: jsonPlayData
        var url = playData.optString("url", jsonPlayData.optString("url", ""))
        if (url.startsWith("//")) url = "http:$url"
        var parse = false
        if (url.startsWith("video://")) {
            url = url.substring(8)
            parse = true
        }
        url = ConfigDefaults.checkReplaceProxy(url)
        if (!url.startsWith("http") && !url.startsWith("data:application")) return null
        parse = parse || playData.optInt("parse", jsonPlayData.optInt("parse", 0)) == 1
        val headers = JSONObject()
        val headerMap = extractPlayHeaders(jsonPlayData)
        val dataHeaderMap = extractPlayHeaders(playData)
        putHeaders(headers, headerMap)
        putHeaders(headers, dataHeaderMap)
        val ua = playData.optString("user-agent", jsonPlayData.optString("user-agent", ""))
        if (ua.trim().isNotEmpty()) headers.put("User-Agent", " $ua")
        val referer = playData.optString("referer", jsonPlayData.optString("referer", ""))
        if (referer.trim().isNotEmpty()) headers.put("Referer", " $referer")
        return JSONObject().put("header", headers).put("url", url).put("parse", if (parse) 1 else 0)
    }

    private fun extractExtHeaders(ext: String?): HashMap<String, String> {
        val out = HashMap<String, String>()
        if (ext.isNullOrBlank()) return out
        try {
            val jsonObject = JSONObject(ext)
            val headerMap = extractPlayHeaders(jsonObject)
            if (headerMap != null) {
                for (key in headerMap.keys) {
                    val value = headerMap[key] ?: continue
                    if (HeaderGuard.isSendable(key, value)) out[key] = value
                }
            }
        } catch (_: Throwable) {}
        return out
    }

    private fun encodeUrl(url: String): String = try { URLEncoder.encode(url, "UTF-8") } catch (t: Throwable) { url }

    /**
     * 1:1 PlayUrlResolver.doParse for types 0/1/2/3/4 without Android WebView.
     * Returns {url, parse (0 direct / 1 needs web sniff), header, name?, ua?}.
     */
    fun parse(p: JSONObject): JSONObject {
        val webUrl = p.optString("webUrl").trim()
        require(webUrl.isNotEmpty()) { "缺少待解析地址 webUrl" }
        val parseFlag = p.optString("flag").ifEmpty { p.optString("siteKey") }
        val siteJar = p.optString("jarUrl").ifBlank { p.optString("jar") }.ifBlank { p.optString("spider") }
        val siteKey = p.optString("siteKey")
        // Ensure spider JAR is loaded so jsonExt/jsonExtMix classes are available in loaders[recent]/[main]
        if (siteKey.isNotEmpty() && siteJar.isNotEmpty()) {
            val api = p.optString("api").ifEmpty { TvboxProxyRouter.sources[siteKey]?.api.orEmpty() }
            if (api.isNotEmpty() && !api.contains(".js")) {
                runCatching { SpiderEngines.jarLoader.getSpider(siteKey, api, TvboxProxyRouter.sources[siteKey]?.ext ?: "", siteJar) }
            }
        }

        val parseArr = p.optJSONArray("parses") ?: JSONArray()
        val beans = ArrayList<ParseBean>()
        for (i in 0 until parseArr.length()) {
            val o = parseArr.optJSONObject(i) ?: continue
            val b = ParseBean()
            b.name = if (o.isNull("name")) null else o.optString("name")
            val u = o.optString("url")
            b.url = if (u.isEmpty()) null else u
            val e = o.optString("ext")
            b.ext = if (e.isEmpty()) null else e
            b.type = o.optInt("type", 0)
            b.isDefault = o.optBoolean("default", false)
            beans.add(b)
        }

        val targetName = p.optString("parseName").trim()
        val targetIndex = p.optInt("parseIndex", -1)
        val useSuper = p.optBoolean("isSuper", false)

        var pb: ParseBean? = null
        if (targetIndex in 0 until beans.size) pb = beans[targetIndex]
        else if (targetName.isNotEmpty()) pb = beans.firstOrNull { it.name == targetName || it.url == targetName }

        if (pb == null) {
            if (webUrl.startsWith("json:")) {
                pb = ParseBean().apply { type = 1; url = webUrl.substring(5) }
            } else if (webUrl.startsWith("parse:")) {
                val ref = webUrl.substring(6)
                pb = beans.firstOrNull { it.name == ref }
            } else {
                pb = beans.firstOrNull { it.isDefault && (it.type != 0 || it.url?.isNotBlank() == true) }
                    ?: beans.firstOrNull { it.type == 2 || it.type == 3 || it.type == 4 }
                    ?: beans.firstOrNull { it.type == 1 && !it.url.isNullOrBlank() }
            }
        }

        // 1. Try explicit selected parse bean or default chain
        if (pb != null) {
            val r = executeParse(pb, beans, parseFlag, webUrl, useSuper || pb.type == 4)
            if (r != null && r.optString("url", "").isNotEmpty() && r.optInt("parse", 0) != 1) return r
            if (r != null && (pb.type == 1 || pb.type == 2 || pb.type == 3) && r.optString("url", "").isNotEmpty()) {
                // AVBox treats parse==1 as WebView sniffing; return it so caller can sniff with real WebView/WebView2
                return r
            }
        }

        // 2. Iterate remaining parse beans (type 2/3/4 first like AVBox auto chain, then type 1)
        val ordered = beans.filter { it !== pb && !it.url.isNullOrBlank() && (it.type == 2 || it.type == 3 || it.type == 4 || it.type == 1) }
        for (bean in ordered) {
            try {
                val r = executeParse(bean, beans, parseFlag, webUrl, useSuper || bean.type == 4)
                if (r != null && r.optString("url", "").isNotEmpty() && r.optInt("parse", 0) != 1) {
                    r.put("parseName", bean.name ?: "")
                    return r
                }
            } catch (t: Throwable) {
                com.github.avbox.osc.util.AppLog.e("TvboxParse", "parse failed: " + bean.name, t)
            }
        }
        // All parse beans need WebView sniff or failed: return parse=1 with webUrl for WebView sniffing
        return JSONObject().put("url", webUrl).put("parse", 1).put("needSniff", true)
    }

    private fun executeParse(pb: ParseBean, beans: List<ParseBean>, parseFlag: String, webUrl: String, isSuper: Boolean): JSONObject? {
        val u = pb.url ?: return null
        return when (pb.type) {
            4 -> runParseMix(pb, beans, parseFlag, webUrl, true)
            3 -> runParseMix(pb, beans, parseFlag, webUrl, isSuper)
            2 -> {
                val jxs = LinkedHashMap<String, String>()
                for (p in beans) {
                    if (p.type == 1) {
                        val n = p.name
                        val mu = p.mixUrl()
                        if (n != null && mu != null) jxs[n] = mu
                    }
                }
                val rs = SpiderEngines.jarLoader.jsonExt(u, jxs, webUrl)
                if (rs != null && rs.has("url") && rs.optString("url").isNotEmpty()) normalizePlayerResult(rs) ?: rs else null
            }
            1 -> {
                if (u.isBlank()) return null
                val reqHeaders = extractExtHeaders(pb.ext)
                val requestUrl = u + encodeUrl(webUrl)
                val json = Http.getSync(requestUrl) { for ((k, v) in reqHeaders) headers(k, v) }.use { resp ->
                    if (!resp.isSuccessful) throw IllegalStateException("解析接口 HTTP " + resp.code)
                    resp.body?.string() ?: ""
                }
                jsonParse(webUrl, json)
            }
            else -> {
                // type 0: direct URL concat (WebView sniff target)
                JSONObject().put("url", ConfigDefaults.checkReplaceProxy(u + webUrl)).put("parse", 1)
            }
        }
    }

    private fun runParseMix(pb: ParseBean, beans: List<ParseBean>, parseFlag: String, webUrl: String, isSuper: Boolean): JSONObject? {
        val jxs = LinkedHashMap<String, HashMap<String, String>>()
        val jsonJxs = LinkedHashMap<String, String>()
        var extendName = ""
        for (p in beans) {
            val data = HashMap<String, String>()
            p.url?.let { data["url"] = it }
            if (p.url == pb.url) extendName = p.name ?: ""
            data["type"] = p.type.toString()
            p.ext?.let { data["ext"] = it }
            val name = p.name
            if (name != null) {
                jxs[name] = data
                if (p.type == 1) p.mixUrl()?.let { jsonJxs[name] = it }
            }
        }
        if (isSuper) {
            val parseTargets = SuperParse.buildTargets(jxs, parseFlag + "123")
            val rs = SuperParse.parse(jxs, parseFlag + "123", webUrl, parseTargets)
            if (!rs.has("url") || rs.optString("url").isEmpty()) return null
            if (rs.has("parse") && rs.optInt("parse", 0) == 1) {
                // AVBox falls back to SuperParse.doJsonJx(jsonJx) in parallel when parse==1
                val res = runCatching { SuperParse.doJsonJx(parseTargets.jsonJx, webUrl) }.getOrNull()
                if (res != null && res.has("url") && res.optString("url").isNotEmpty() && res.optInt("parse", 0) != 1) {
                    return res
                }
                val out = JSONObject(rs.toString())
                out.put("url", ConfigDefaults.checkReplaceProxy(out.optString("url", "")))
                return out
            }
            val out = JSONObject(rs.toString())
            out.put("url", ConfigDefaults.checkReplaceProxy(out.optString("url", "")))
            return out
        }
        val rs = SpiderEngines.jarLoader.jsonExtMix(parseFlag + "111", pb.url ?: "", extendName, jxs, webUrl)
        if (rs == null || !rs.has("url") || rs.optString("url").isEmpty()) return null
        val out = JSONObject(rs.toString())
        out.put("url", ConfigDefaults.checkReplaceProxy(out.optString("url", "")))
        return out
    }
}

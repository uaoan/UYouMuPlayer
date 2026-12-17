package com.umovie.desktop

import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Windows(JVM) 端部分爬虫 jar（如 vox.jar 中的 csp_Bili）会访问 B 站旧的
 * /x/web-interface/search/type 接口。该接口对 JVM 的 TLS 指纹会返回风控 HTML 页，
 * 导致 Gson 解析报 "Expected BEGIN_OBJECT but was STRING"。
 * 这里在返回 HTML 时自动改用可用的 /x/web-interface/search/all/v2 接口，
 * 并把其中的视频分组转换成原接口 search/type 的 JSON 结构。
 */
object TvboxBiliFix {
    private val cache = ConcurrentHashMap<String, Pair<Long, String>>()

    @JvmStatic
    fun maybeFix(url: String?, headers: java.util.HashMap<*, *>?, body: String?): String? {
        if (body == null) return null
        if (!body.trimStart().startsWith("<")) return body
        if (url == null || !url.contains("api.bilibili.com", ignoreCase = true)) return body
        val path = runCatching { url.toHttpUrlOrNull()?.encodedPath }.getOrNull() ?: return body
        if (!path.contains("/web-interface/search/type")) return body
        return runCatching { fix(url, headers) }.getOrNull() ?: body
    }

    private fun fix(url: String, headers: java.util.HashMap<*, *>?): String? {
        val httpUrl = url.toHttpUrlOrNull() ?: return null
        val target = httpUrl.newBuilder()
            .encodedPath("/x/web-interface/search/all/v2")
            .removeAllQueryParameters("search_type")
            .removeAllQueryParameters("order")
            .removeAllQueryParameters("duration")
            .removeAllQueryParameters("tids")
            .build()
        val key = target.toString()
        val now = System.currentTimeMillis()
        cache[key]?.let { if (now - it.first < 5 * 60 * 1000L) return it.second }

        val rb = Request.Builder().url(target).get()
        headers?.forEach { (k, v) ->
            val name = k?.toString()?.trim().orEmpty()
            val value = v?.toString().orEmpty()
            if (name.isNotEmpty() && !name.equals("content-length", true) && !name.equals("host", true)) {
                runCatching { rb.header(name, value) }
            }
        }
        val client = OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(18, TimeUnit.SECONDS)
            .callTimeout(25, TimeUnit.SECONDS)
            .build()
        val text = client.newCall(rb.build()).execute().use { resp ->
            if (!resp.isSuccessful) return null
            resp.body?.string() ?: return null
        }
        val root = JsonParser.parseString(text).asJsonObject
        val data = root.getAsJsonObject("data") ?: return null
        val result = data.getAsJsonArray("result") ?: return null
        val videos = JsonArray()
        for (el in result) {
            val group = el.takeIf { it.isJsonObject }?.asJsonObject ?: continue
            val type = group.get("result_type")?.takeIf { it.isJsonPrimitive }?.asString ?: ""
            if (type == "video") {
                val arr = group.get("data")?.takeIf { it.isJsonArray }?.asJsonArray ?: continue
                for (v in arr) videos.add(v)
            }
        }
        val newData = JsonObject()
        for (k in listOf("seid", "page", "pagesize", "numResults", "numPages", "suggest_keyword", "rqt_type")) {
            data.get(k)?.let { newData.add(k, it) }
        }
        newData.add("result", videos)
        val out = JsonObject()
        out.addProperty("code", root.get("code")?.takeIf { it.isJsonPrimitive }?.asInt ?: 0)
        out.addProperty("message", "OK")
        out.add("data", newData)
        val fixed = out.toString()
        if (cache.size >= 64) cache.clear()
        cache[key] = System.currentTimeMillis() to fixed
        return fixed
    }
}

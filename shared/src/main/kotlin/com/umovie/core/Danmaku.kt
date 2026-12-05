package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap

class Danmaku(
    private val runtime: ModuleRuntime,
    private val modules: ModuleStore,
    private val store: Store
) {
    private val cache = ConcurrentHashMap<String, Pair<Long, JSONArray>>()

    fun fetch(params: JSONObject): JSONArray {
        val source = params.optString("source")
        if (!modules.enabledIds().contains(source)) return JSONArray()
        val chapter = params.optJSONObject("chapter") ?: JSONObject()
        val chapterId = chapter.optString("id")
        val title = params.optString("title")
        val episode = params.optInt("episode", 1)
        val durationMs = params.optLong("durationMs", 0)
        val cacheKey = "$source|$chapterId|$title|$episode"
        cache[cacheKey]?.let { (time, data) ->
            if (System.currentTimeMillis() - time < 30 * 60 * 1000) return data
        }

        var result: JSONArray? = null
        val manifest = modules.manifest(source)
        val caps = manifest?.optJSONArray("capabilities")
        var hasDanmaku = false
        if (caps != null) for (i in 0 until caps.length()) if (caps.optString(i) == "danmaku") hasDanmaku = true

        if (hasDanmaku) {
            result = runCatching {
                val task = JSONObject()
                task.put("dramaId", params.optString("dramaId"))
                task.put("chapter", chapter)
                task.put("title", title)
                task.put("dramaTitle", title)
                task.put("source", source)
                task.put("index", episode)
                task.put("episode", episode)
                val ids = runtime.callResult(source, "danmakuIds", JSONArray().put(task)) as? JSONObject
                if (ids != null) {
                    val raw = runtime.callResult(
                        source, "danmaku",
                        JSONArray().put(ids.opt("series")).put(ids.opt("video")).put(0).put(durationMs)
                    )
                    normalizeModule(raw)
                } else null
            }.getOrNull()
        }

        if (result == null || result.length() == 0) {
            val fallback = store.settings().optBoolean("danmakuFallback", true)
            if (fallback && title.isNotBlank()) {
                result = runCatching { dandanplay(title, episode) }.getOrNull()
            }
        }
        val out = result ?: JSONArray()
        if (out.length() > 0) cache[cacheKey] = System.currentTimeMillis() to out
        return out
    }

    private fun normalizeModule(raw: Any?): JSONArray {
        val items = when (raw) {
            is JSONArray -> raw
            is JSONObject -> raw.optJSONArray("items") ?: raw.optJSONArray("comments") ?: JSONArray()
            else -> JSONArray()
        }
        val out = JSONArray()
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            val text = firstNonEmpty(it, "text", "content", "message", "m")
            if (text.isEmpty()) continue
            var t = it.optDouble("timeMs", Double.NaN)
            if (!t.isNaN()) t /= 1000.0
            else {
                t = it.optDouble("time", Double.NaN)
                if (t.isNaN()) t = it.optDouble("t", 0.0)
                if (t > 100000) t /= 1000.0
            }
            val o = JSONObject()
            o.put("t", t)
            o.put("text", text)
            val modeRaw = it.opt("mode")
            val mode = when {
                modeRaw is Number -> modeRaw.toInt()
                modeRaw == "top" -> 5
                modeRaw == "bottom" -> 4
                else -> 1
            }
            o.put("mode", mode)
            val color = it.opt("color")
            o.put("color", colorToInt(color))
            out.put(o)
        }
        return out
    }

    private fun colorToInt(color: Any?): Int = when (color) {
        is Number -> color.toInt()
        is String -> {
            val s = color.trim().removePrefix("#")
            s.toLongOrNull(16)?.toInt() ?: 16777215
        }
        else -> 16777215
    }

    private fun firstNonEmpty(o: JSONObject, vararg keys: String): String {
        for (k in keys) {
            val v = o.optString(k)
            if (v.isNotBlank()) return v
        }
        return ""
    }

    private fun dandanplay(title: String, episode: Int): JSONArray {
        val keyword = URLEncoder.encode(title, "UTF-8")
        val search = JSONObject(Http.getString("https://api.dandanplay.net/api/v2/search/anime?keyword=$keyword", 12000))
        val animes = search.optJSONArray("animes") ?: return JSONArray()
        if (animes.length() == 0) return JSONArray()
        var animeId = animes.getJSONObject(0).optLong("animeId")
        val cleanTitle = title.trim()
        for (i in 0 until animes.length()) {
            val a = animes.getJSONObject(i)
            val name = a.optString("animeTitle")
            if (name.contains(cleanTitle) || cleanTitle.contains(name)) {
                animeId = a.optLong("animeId")
                break
            }
        }
        val bangumi = JSONObject(Http.getString("https://api.dandanplay.net/api/v2/bangumi/$animeId", 12000))
        val episodes = bangumi.optJSONObject("bangumi")?.optJSONArray("episodes") ?: return JSONArray()
        var episodeId = 0L
        for (i in 0 until episodes.length()) {
            val e = episodes.getJSONObject(i)
            val num = e.optInt("episodeNumber", i + 1)
            if (num == episode) {
                episodeId = e.optLong("episodeId")
                break
            }
        }
        if (episodeId == 0L && episodes.length() >= episode && episode >= 1) {
            episodeId = episodes.getJSONObject(episode - 1).optLong("episodeId")
        }
        if (episodeId == 0L) return JSONArray()
        val commentsResp = JSONObject(
            Http.getString("https://api.dandanplay.net/api/v2/comment/$episodeId?withRelated=true", 15000)
        )
        val comments = commentsResp.optJSONArray("comments") ?: return JSONArray()
        val out = JSONArray()
        for (i in 0 until comments.length()) {
            val c = comments.getJSONObject(i)
            val p = c.optString("p").split(",")
            if (p.size < 3) continue
            val o = JSONObject()
            o.put("t", p[0].toDoubleOrNull() ?: 0.0)
            o.put("mode", p[1].toIntOrNull() ?: 1)
            o.put("color", p[2].toLongOrNull()?.toInt() ?: 16777215)
            o.put("text", c.optString("m"))
            out.put(o)
        }
        return out
    }
}
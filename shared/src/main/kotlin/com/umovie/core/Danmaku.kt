package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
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

        val out = result ?: JSONArray()
        if (out.length() > 0) synchronized(cache) {
            val now = System.currentTimeMillis()
            cache.entries.removeIf { now - it.value.first >= 30 * 60 * 1000 }
            if (cache.size >= 8 && !cache.containsKey(cacheKey)) {
                cache.entries.minByOrNull { it.value.first }?.let { cache.remove(it.key) }
            }
            cache[cacheKey] = now to out
        }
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
                modeRaw is String && modeRaw.toIntOrNull() != null -> modeRaw.toInt()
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

    private fun colorToInt(color: Any?): Int {
        val value = when (color) {
            is Number -> color.toLong()
            is String -> {
                val s = color.trim()
                when {
                    s.startsWith("#") && s.length == 4 -> s.drop(1).map { "$it$it" }.joinToString("").toLongOrNull(16)
                    s.startsWith("#") -> s.drop(1).toLongOrNull(16)
                    s.startsWith("0x", ignoreCase = true) -> s.drop(2).toLongOrNull(16)
                    s.all { it.isDigit() } -> s.toLongOrNull()
                    s.length == 6 -> s.toLongOrNull(16)
                    else -> null
                }
            }
            else -> null
        }
        return if (value != null && value in 0L..0xffffffL) value.toInt() else 16777215
    }

    private fun firstNonEmpty(o: JSONObject, vararg keys: String): String {
        for (k in keys) {
            val v = o.optString(k)
            if (v.isNotBlank()) return v
        }
        return ""
    }

}

package com.umovie.core

import com.github.avbox.osc.bean.ParseBean
import com.github.avbox.osc.net.StreamProxy
import com.github.avbox.osc.util.ConfigDefaults
import com.github.avbox.osc.util.KV
import com.github.avbox.osc.util.KVKeys
import com.github.catvod.crawler.SpiderReaper
import java.net.URLDecoder
import java.util.concurrent.ConcurrentHashMap

object TvboxProxyRouter {
    data class SiteInfo(
        val key: String,
        val name: String = "",
        val api: String = "",
        val ext: String = "",
        val type: Int = 3,
        val jar: String = "",
        val headers: Map<String, String> = emptyMap(),
    )

    val sources = ConcurrentHashMap<String, SiteInfo>()
    @Volatile var currentPlaySourceKey: String = ""
    @Volatile var currentProxySourceKey: String = ""
    @Volatile var globalParses: List<ParseBean> = emptyList()
    @Volatile var globalFlags: List<String> = emptyList()
    @Volatile var globalExtHeaders: Map<String, String> = emptyMap()

    fun register(info: SiteInfo) {
        if (info.key.isNotEmpty()) {
            sources[info.key] = info
            if (currentProxySourceKey.isEmpty()) currentProxySourceKey = info.key
        }
    }

    private fun currentSource(param: MutableMap<String, String>): SiteInfo? {
        val rawKey = param["siteKey"].orEmpty()
        if (rawKey.isNotEmpty() && sources.containsKey(rawKey)) return sources[rawKey]
        val doVal = param["do"].orEmpty().trim()
        if (doVal.isNotEmpty() && doVal !in setOf("js", "py", "live", "pushinfo", "danmu")) {
            sources[doVal]?.let { param["siteKey"] = it.key; return it }
            val matched = sources.values.firstOrNull { s ->
                val cls = s.api.removePrefix("csp_")
                val clsShort = cls.removeSuffix("Amns")
                doVal.equals(cls, ignoreCase = true) || doVal.equals(clsShort, ignoreCase = true) ||
                    (s.key.isNotEmpty() && doVal.equals(s.key.removePrefix("csp_"), ignoreCase = true))
            }
            if (matched != null) {
                param["siteKey"] = matched.key
                return matched
            }
        }
        if (rawKey.isNotEmpty()) return sources[rawKey] ?: sources.values.firstOrNull()
        val siteKey = currentPlaySourceKey.ifEmpty { currentProxySourceKey }
        if (siteKey.isNotEmpty()) param["siteKey"] = siteKey
        sources[siteKey]?.let { return it }
        sources[currentProxySourceKey]?.let { return it }
        return sources.values.firstOrNull()
    }

    fun proxyLocal(param: MutableMap<String, String>): Array<Any?>? {
        val source = currentSource(param)
        val siteKey = param["siteKey"].orEmpty()
        val action = param["do"].orEmpty()
        val isJs = action == "js"
        val isPy = action == "py"
        val isLive = KV.get(KVKeys.PLAYER_IS_LIVE, false)
        val api = source?.api ?: ""
        val isApiJs = api.contains(".js")
        val isApiPy = api.contains(".py")

        val canUseType3 = siteKey.isNotEmpty() && source != null && source.type == 3 && !isJs && !isPy && !isLive && !isApiJs && !isApiPy
        if (canUseType3 && source != null) {
            val spider = SpiderEngines.jarLoader.getSpider(siteKey, source.api, source.ext, source.jar.ifEmpty { param["jar"] })
            try {
                val res = SpiderReaper.track(spider) { spider.proxy(param) }
                if (res != null) return res
                val rLoc = SpiderReaper.track(spider) { spider.proxyLocal(param) }
                if (rLoc != null) return rLoc
            } catch (th: Throwable) {
                com.github.avbox.osc.util.AppLog.e("ProxyRouter", "spider.proxy failed", th)
            }
            try {
                val r2 = SpiderEngines.jarLoader.proxyInvoke(param)
                if (r2 != null) return r2
            } catch (th: Throwable) {
                com.github.avbox.osc.util.AppLog.e("ProxyRouter", "SpiderEngines.jarLoader.proxyInvoke failed", th)
            }
            return proxyDirect(param)
        }

        if (isJs || (source != null && isApiJs)) {
            val s = source
            if (s != null) {
                val spider = SpiderEngines.jsLoader.getSpider(s.key, s.api, s.ext, null)
                val res = SpiderReaper.track(spider) { spider.proxyLocal(param) }
                if (res != null) return res
            }
            val r = SpiderEngines.jsLoader.proxyInvoke(param)
            if (r != null) return r
        }
        if (isLive) {
            val r = if (api.contains(".js")) SpiderEngines.jsLoader.proxyInvoke(param) else SpiderEngines.jarLoader.proxyInvoke(param)
            if (r != null) return r
        }
        val r2 = SpiderEngines.jarLoader.proxyInvoke(param)
        if (r2 != null) return r2
        return proxyDirect(param)
    }

    private fun proxyDirect(param: Map<String, String>): Array<Any?>? {
        val raw = param["url"] ?: return null
        val url = try { URLDecoder.decode(raw, "UTF-8") } catch (t: Throwable) { raw }
        if (!url.startsWith("http")) return null
        if (ConfigDefaults.isVideoFormat(url) && url.contains(".m3u8")) {
            val p = HashMap(param)
            p["url"] = url
            p["go"] = "live"
            p["type"] = "m3u8"
            return StreamProxy.itv(p)
        }
        return null
    }
}

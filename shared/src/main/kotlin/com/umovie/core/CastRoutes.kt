package com.umovie.core

import java.net.URI
import java.util.UUID

/** Maps opaque per-session routes to already prepared loopback media URLs, never arbitrary LAN requests. */
internal class CastRoutes(private val proxyBase: String, private val proxyToken: String, private val address: String) {
    private val session = UUID.randomUUID().toString()
    private val routes = LinkedHashMap<String, String>()
    private val reverse = HashMap<String, String>()
    private var cacheScope: String? = null
    @Synchronized fun add(url: String): String {
        val parsed = URI(url)
        val base = URI(proxyBase)
        require(parsed.scheme == base.scheme && parsed.host == base.host && parsed.port == base.port && parsed.userInfo == null && parsed.fragment == null && (parsed.path == "/p" || parsed.path.startsWith("/p/"))) { "无效的本地投屏媒体地址" }
        if(parsed.path.startsWith("/p/cache/")) {
            val parts=parsed.path.split('/')
            require(parts.size==6 && parts[3]==proxyToken && parts[4].matches(Regex("[A-Za-z0-9_-]+")) && parts[5].matches(Regex("[A-Za-z0-9_.-]+")) && parts[5] !in listOf(".","..") && parsed.rawQuery==null) { "无效的缓存投屏地址" }
            val scope=parts[4];require(cacheScope==null||cacheScope==scope){"不能跨缓存任务投屏"};cacheScope=scope
        }else require(parsed.rawQuery.orEmpty().split('&').contains("t=$proxyToken")) { "投屏媒体不属于本地播放会话" }
        val key = reverse[url] ?: run {
            require(routes.size < 20000) { "投屏播放列表过大" }
            UUID.randomUUID().toString().also { routes[it] = url; reverse[url] = it }
        }
        val suffix = parsed.path.substringAfterLast('/').substringAfterLast('.', "").takeIf { it in listOf("m3u8", "mp4", "ts", "m4s") }
        return "$address/c/$session/$key" + (suffix?.let { ".$it" } ?: "")
    }
    @Synchronized fun lookup(path: String): String? {
        val parts = path.split('/')
        if (parts.size != 4 || parts[1] != "c" || parts[2] != session || path.contains('?')) return null
        return routes[parts[3].substringBefore('.')]
    }
    fun playlist(text: String, baseUrl: String? = null): String {
        fun route(raw:String):String = add(if(baseUrl==null)raw else URI(baseUrl).resolve(raw).toString())
        require(text.trimStart('\uFEFF',' ','\n','\r').startsWith("#EXTM3U")) { "无效的投屏播放清单" }
        // Ordinary HLS only. Do not change a protection scheme or export special keys.
        val attr = Regex("URI=\"([^\"]+)\"")
        return text.lineSequence().joinToString("\n") { line ->
            val trimmed = line.trim()
            if (trimmed.startsWith("#EXT-X-KEY:",true) || trimmed.startsWith("#EXT-X-SESSION-KEY:",true)) {
                require(Regex("(?:^|,)METHOD=(NONE|AES-128)(?:,|$)").containsMatchIn(trimmed.substringAfter(':')) && (!trimmed.contains("KEYFORMAT=",true) || trimmed.contains("KEYFORMAT=\"identity\"",true))) { "电视不支持该媒体保护协议" }
            }
            when {
                trimmed.isEmpty() -> line
                trimmed.startsWith('#') -> attr.replace(line) { match -> "URI=\"${route(match.groupValues[1])}\"" }
                else -> route(trimmed)
            }
        }
    }
}

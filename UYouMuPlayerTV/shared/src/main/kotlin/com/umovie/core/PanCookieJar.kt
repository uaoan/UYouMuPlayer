package com.umovie.core

import android.webkit.CookieManager
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import java.net.CookieHandler
import java.net.URI
import java.util.Collections

/**
 * Bridges OkHttp (HttpClients / catvod OkHttp / plugin OkHttp clients) and HttpURLConnection
 * to the shared WebView CookieManager so pan login cookies are automatically sent on plugin requests.
 */
object PanCookieJar : CookieJar {
    @Volatile private var installed = false

    @Synchronized
    fun install() {
        if (installed) return
        installed = true
        try {
            CookieHandler.setDefault(object : CookieHandler() {
                override fun get(uri: URI?, requestHeaders: MutableMap<String, List<String>>?): MutableMap<String, List<String>> {
                    val out = HashMap<String, List<String>>()
                    try {
                        if (uri != null) {
                            val ck = CookieManager.getInstance().getCookie(uri.toString())
                            if (!ck.isNullOrBlank()) out["Cookie"] = listOf(ck)
                        }
                    } catch (_: Throwable) {}
                    return out
                }

                override fun put(uri: URI?, responseHeaders: MutableMap<String, List<String>>?) {
                    try {
                        if (uri == null || responseHeaders == null) return
                        val cm = CookieManager.getInstance()
                        for ((k, values) in responseHeaders) {
                            if (k != null && k.equals("Set-Cookie", ignoreCase = true)) {
                                for (v in values ?: emptyList()) cm.setCookie(uri.toString(), v)
                            }
                        }
                        cm.flush()
                    } catch (_: Throwable) {}
                }
            })
        } catch (_: Throwable) {}
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val list = ArrayList<Cookie>()
        try {
            val raw = CookieManager.getInstance().getCookie(url.toString()) ?: return list
            for (part in raw.split(";")) {
                val s = part.trim()
                val eq = s.indexOf('=')
                if (eq <= 0) continue
                val name = s.substring(0, eq).trim()
                val value = s.substring(eq + 1).trim()
                if (name.isEmpty()) continue
                val c = Cookie.Builder().name(name).value(value).domain(url.host).path("/").build()
                list.add(c)
            }
        } catch (_: Throwable) {}
        return list
    }

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        try {
            val cm = CookieManager.getInstance()
            for (c in cookies) {
                val sb = StringBuilder()
                sb.append(c.name).append("=").append(c.value)
                sb.append("; Path=").append(c.path)
                if (c.domain != null) sb.append("; Domain=").append(c.domain)
                if (c.expiresAt > 0) sb.append("; Max-Age=").append(((c.expiresAt - System.currentTimeMillis()) / 1000L).coerceAtLeast(1L))
                cm.setCookie(url.toString(), sb.toString())
            }
            cm.flush()
        } catch (_: Throwable) {}
    }

    fun getAllPairs(domain: String): String {
        return try {
            val cm = CookieManager.getInstance()
            if (cm is android.webkit.CookieManager) {
                // Desktop helper or Android: fallback to getCookie on standard hosts
                val u = if (domain.startsWith("http")) domain else "https://$domain/"
                cm.getCookie(u) ?: ""
            } else ""
        } catch (_: Throwable) { "" }
    }
}

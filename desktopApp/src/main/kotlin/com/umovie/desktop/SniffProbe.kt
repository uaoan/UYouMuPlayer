package com.umovie.desktop

import com.umovie.core.WebSniff
import java.io.File

fun main(args: Array<String>) {
    val pageUrl = args.getOrNull(0) ?: "https://rebozj.pro/play/3973-2-1.html"
    val html = com.umovie.core.Http.request("GET", pageUrl, mapOf("User-Agent" to "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", "Referer" to "https://rebozj.pro/"), null, 15000, true).let { String(it.body, Charsets.UTF_8) }
    val m = Regex("player_aaaa\\s*=\\s*(\\{[\\s\\S]*?\\})\\s*</script>").find(html)
    println("has player=" + (m != null))
    if (m != null) {
        val j = org.json.JSONObject(m.groupValues[1])
        val raw = j.optString("url"); val from = j.optString("from")
        println("from=$from enc=${j.optInt("encrypt")} len=${raw.length} chars=${raw.take(20)}...${raw.takeLast(8)} valid=${raw.matches(Regex("^[\\w+/=%-]+$"))}")
        val target = "https://rebozj.pro/static/player/artplayer/?url=" + java.net.URLEncoder.encode(raw, "UTF-8")
        val t = System.currentTimeMillis()
        val r = WebSniff.sniffWithChromium(File("D:/Code---Project/Android/UYouMuPlayer/build/tbx/sniff-prof"), target, mapOf("Referer" to pageUrl), 25000)
        println("sniff ${System.currentTimeMillis() - t}ms => $r")
        if (r == null) {
            val r2 = WebSniff.sniffWithChromium(File("D:/Code---Project/Android/UYouMuPlayer/build/tbx/sniff-prof"), pageUrl, emptyMap(), 25000)
            println("sniff page direct => $r2")
        }
    }
}
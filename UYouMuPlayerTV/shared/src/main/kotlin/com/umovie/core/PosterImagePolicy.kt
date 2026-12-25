package com.umovie.core

import java.net.URI
import java.net.URLDecoder

/** Isolated Android poster compatibility. No change to Windows or playback requests. */
internal object PosterImagePolicy {
    const val SOURCE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    const val MAX_BYTES = 12L * 1024 * 1024
    // Legacy modules encode an image URL and the source referer inside a loopback descriptor.
    // Interpret it as data on Android; never require another process listening on :7788.
    data class Relay(val url: String, val referer: String?)
    fun relay(url: String, fallbackReferer: String?): Relay? {
        val outer = runCatching { URI(url) }.getOrNull() ?: return null
        if (outer.scheme != "http" || outer.host !in listOf("127.0.0.1", "localhost") || outer.port != 7788 || outer.path != "/img") return null
        val query = runCatching { outer.rawQuery.orEmpty().split('&').mapNotNull { part ->
            val i = part.indexOf('='); if (i <= 0) null else URLDecoder.decode(part.substring(0,i), "UTF-8") to URLDecoder.decode(part.substring(i+1), "UTF-8")
        }.toMap() }.getOrNull() ?: return null
        val ref = query["r"]?.takeIf { it.isNotBlank() } ?: fallbackReferer
        val raw = query["u"]?.trim()?.takeIf { it.isNotBlank() } ?: return null
        val resolved = runCatching { if (raw.startsWith("//")) URI("https:$raw") else URI(raw).let { if(it.isAbsolute) it else URI(ref ?: return null).resolve(it) } }.getOrNull() ?: return null
        if (resolved.scheme !in listOf("http", "https") || resolved.host.isNullOrBlank() || resolved.userInfo != null || resolved.host in listOf("127.0.0.1","localhost","::1","[::1]")) return null
        return Relay(resolved.toASCIIString(), ref)
    }
    fun mime(bytes: ByteArray): String? {
        fun at(offset: Int, text: String) = bytes.size >= offset + text.length &&
            String(bytes, offset, text.length, Charsets.US_ASCII) == text
        return when {
            bytes.size >= 3 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() && bytes[2] == 0xff.toByte() -> "image/jpeg"
            bytes.size >= 8 && bytes.copyOfRange(0,8).contentEquals(byteArrayOf(-119,80,78,71,13,10,26,10)) -> "image/png"
            at(0,"GIF87a") || at(0,"GIF89a") -> "image/gif"
            at(0,"RIFF") && at(8,"WEBP") -> "image/webp"
            at(4,"ftyp") && (at(8,"avif") || at(8,"avis")) -> "image/avif"
            at(4,"ftyp") && listOf("heic","heix","mif1","msf1","hevc","hevx").any { at(8,it) } -> "image/heif"
            at(0,"BM") -> "image/bmp"
            else -> null
        }
    }
    fun headers(referer: String?, forceJpeg: Boolean): Map<String,String> = buildMap {
        put("User-Agent", SOURCE_UA)
        put("Accept", if(forceJpeg) "image/jpeg,image/png,image/gif,image/webp;q=0.8,*/*;q=0.1" else "image/jpeg,image/png,image/webp,image/gif,image/*;q=0.8,*/*;q=0.1")
        if (!referer.isNullOrBlank()) put("Referer", referer)
    }
    fun fetch(rawUrl: String, referer: String?, forceJpeg: Boolean, transcode: ((ByteArray)->ByteArray?)?, windowsFirst: Boolean = false, decodeFirst: Boolean = false, trace: ((String) -> Unit)? = null): Pair<ByteArray,String>? {
        var cleanUrl = com.github.avbox.osc.util.ConfigDefaults.checkReplaceProxy(rawUrl.trim()) ?: rawUrl.trim()
        val picHeaders = LinkedHashMap<String, String>()
        com.github.avbox.osc.util.VodPicHeaders.parse(cleanUrl)?.let { pair -> cleanUrl = pair.first; picHeaders.putAll(pair.second) }
        val uri = runCatching { URI(cleanUrl) }.getOrNull() ?: return null
        val isLoopback = uri.host in listOf("localhost","127.0.0.1","::1","[::1]")
        if (uri.scheme !in listOf("http","https") || uri.host.isNullOrBlank() || uri.userInfo != null) return null
        if (isLoopback && !uri.path.orEmpty().startsWith("/proxy")) return null
        val ref = referer?.takeIf { runCatching { URI(it).scheme in listOf("http","https") }.getOrDefault(false) }
        // Try the declared referer first, then a CDN-origin referer and no referer on the alternate request.
        val cdn = "${uri.scheme}://${uri.rawAuthority}/"
        val refs = if(forceJpeg) listOf(ref ?: cdn, cdn, null).distinct() else listOf(ref ?: cdn).distinct()
        for (r in refs) {
            val requestHeaders = (if (windowsFirst) mapOf("User-Agent" to Http.DEFAULT_UA, "Accept" to "image/avif,image/webp,image/apng,image/*,*/*;q=0.8") + (r?.let { mapOf("Referer" to it) } ?: emptyMap()) else headers(r, forceJpeg)) + picHeaders
            val response = runCatching { Http.request("GET", cleanUrl, requestHeaders, null, 10000, true, MAX_BYTES) }.getOrElse { e ->
                trace?.invoke("poster network failure: ${e.javaClass.simpleName}")
                if (windowsFirst) java.util.logging.Logger.getLogger("UMoviePoster").info("poster network failure: ${e.javaClass.simpleName}")
                null
            } ?: continue
            trace?.invoke("poster upstream HTTP ${response.status}; referer=${r != null}; bytes=${response.body.size}")
            if (response.status !in 200..299) { if(windowsFirst) java.util.logging.Logger.getLogger("UMoviePoster").info("poster HTTP ${response.status}"); continue }
            val bytes = response.body
            val type = mime(bytes)
            if (decodeFirst) {
                val jpeg = runCatching { transcode?.invoke(bytes) }.getOrNull()
                if (jpeg != null && mime(jpeg) == "image/jpeg") { trace?.invoke("native bitmap decode: JPEG ${jpeg.size} bytes"); return jpeg to "image/jpeg" }
                trace?.invoke("native bitmap decode failed; signature=${type ?: "unknown"}")
            }
            if (type == null) { if(windowsFirst) java.util.logging.Logger.getLogger("UMoviePoster").info("poster response is not a supported image (${bytes.size} bytes)"); continue }
            if (!decodeFirst && (forceJpeg || type == "image/heif" || type == "image/avif" || type == "image/bmp")) {
                val jpeg = runCatching { transcode?.invoke(bytes) }.getOrNull()
                if (jpeg != null && mime(jpeg) == "image/jpeg") return jpeg to "image/jpeg"
            }
            if (type != "image/heif") return bytes to type
        }
        return null
    }
}

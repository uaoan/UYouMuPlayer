package com.umovie.core

import okhttp3.Request
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.BufferedInputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.URLDecoder
import java.util.Base64
import java.util.concurrent.Executors

class ProxyServer(private val androidPosterCompat: Boolean = false) {
    @Volatile var posterTranscoder: ((ByteArray) -> ByteArray?)? = null
    private var server: ServerSocket? = null
    private val pool = Executors.newFixedThreadPool(12) { work -> Thread(work, "media-request").apply { isDaemon = true } }
    private val ingress = Executors.newFixedThreadPool(8) { work -> Thread(work, "proxy-ingress").apply { isDaemon = true } }
    private val localPool = Executors.newFixedThreadPool(12) { work -> Thread(work, "local-media-request").apply { isDaemon = true } }
    private val imagePool = Executors.newFixedThreadPool(6) { work -> Thread(work, "image-request").apply { isDaemon = true } }
    private val imageClient = Http.client.newBuilder().connectTimeout(5, java.util.concurrent.TimeUnit.SECONDS).callTimeout(12, java.util.concurrent.TimeUnit.SECONDS).build()
    @Volatile var kernelReader: ((String) -> ByteArray?)? = null
    @Volatile var uiReader: ((String) -> ByteArray?)? = null
    val uiUrl: String get() = "$base/ui/$token/index.html"
    private val uiTypes = mapOf("index.html" to "text/html", "app.css" to "text/css", "liquid-glass.css" to "text/css", "vendor/dash.all.min.js" to "application/javascript", "core.js" to "application/javascript", "tvbox.js" to "application/javascript", "pages.js" to "application/javascript", "category.js" to "application/javascript", "live.js" to "application/javascript", "player.js" to "application/javascript", "music.js" to "application/javascript", "logvar.js" to "application/javascript", "cast.js" to "application/javascript", "data-app.js" to "application/javascript", "cloud-backup.js" to "application/javascript", "lan-transfer.js" to "application/javascript", "watch-together.js" to "application/javascript", "youmu.svg" to "image/svg+xml", "anime4k.js" to "application/javascript", "vendor/hls.min.js" to "application/javascript", "vendor/mpegts.min.js" to "application/javascript", "layout-editor.js" to "application/javascript", "enhance-wasm.js" to "application/javascript", "fast-enhance.js" to "application/javascript", "cover-default.svg" to "image/svg+xml", "wechat-pay.png" to "image/png", "alipay-pay.jpg" to "image/jpeg", "enhance.wasm" to "application/wasm", "ui-v3.css" to "text/css", "ui-v3.js" to "application/javascript")
    private val mediaClient = Http.client.newBuilder().readTimeout(60, java.util.concurrent.TimeUnit.SECONDS).callTimeout(0, java.util.concurrent.TimeUnit.MILLISECONDS).build()
    private val meter = PlaybackMeter()
    fun speed(id:String):Long? = meter.rate(id)
    // In-memory diagnostics deliberately contain no URLs, credentials or browsing titles.
    private val posterTrace = java.util.ArrayDeque<String>()
    private fun tracePoster(message: String) { if (androidPosterCompat) synchronized(posterTrace) {
        if (posterTrace.size >= 80) posterTrace.removeFirst()
        posterTrace.addLast("${System.currentTimeMillis()} $message")
    } }
    fun posterReport(): String = synchronized(posterTrace) { posterTrace.joinToString("\n") }
    // Native WebView fallback only for this instance's authenticated poster route.
    // No direct remote WebView navigation and no changes to Windows/media requests.
    private val nativePosterCache = object : java.util.LinkedHashMap<String, Pair<ByteArray,String>>(32, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Pair<ByteArray,String>>?): Boolean = size > 32
    }
    fun nativePoster(requestUrl: String): Pair<ByteArray,String>? {
        if (!androidPosterCompat) return null
        val req = requestUrl.toHttpUrlOrNull() ?: return null
        if (req.scheme != "http" || req.host != "127.0.0.1" || req.port != port || req.encodedPath != "/p" ||
            req.queryParameter("t") != token || req.queryParameter("img") != "1" || req.queryParameter("nativePoster") != "1") return null
        val url = req.queryParameter("u")?.let { runCatching { dec(it) }.getOrNull() } ?: return null
        val ref = req.queryParameter("r")?.let { runCatching { dec(it) }.getOrNull() }
        val relay = PosterImagePolicy.relay(url, ref)
        val key = (relay?.url ?: url) + "\n" + (relay?.referer ?: ref).orEmpty()
        synchronized(nativePosterCache) { nativePosterCache[key] }?.let { return it }
        return PosterImagePolicy.fetch(relay?.url ?: url, relay?.referer ?: ref, true, posterTranscoder, windowsFirst = true, decodeFirst = true, trace = ::tracePoster).also { result ->
            if (result != null && result.second == "image/jpeg" && result.first.size <= 512 * 1024) synchronized(nativePosterCache) { nativePosterCache[key] = result }
            tracePoster(if (result == null) "native WebView fallback: failed" else "native WebView fallback: ${result.second} ${result.first.size} bytes")
        }
    }
    private val token = java.util.UUID.randomUUID().toString()
    private data class Playlist(val text: String, val url: String, val referer: String?, val headers: Map<String, String>?, val created: Long)
    private val playlists = java.util.concurrent.ConcurrentHashMap<String, Playlist>()
    val accessToken: String get() = token
    @Volatile var cachedFile: ((String,String)->java.io.File?)? = null
    @Volatile var cachedOpen: ((String,String)->java.io.RandomAccessFile?)? = null
    fun cacheUrl(id:String,name:String):String = "$base/p/cache/$token/$id/$name"

    fun close() { server?.close(); ingress.shutdownNow(); imagePool.shutdownNow(); localPool.shutdownNow(); pool.shutdownNow(); playlists.clear() }
    var port: Int = 0
        private set

    val base: String get() = "http://127.0.0.1:$port"

    fun start() {
        if (server != null) return
        val s = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
        server = s
        port = s.localPort
        Thread {
            while (!s.isClosed) {
                try {
                    val socket = s.accept()
                    ingress.execute {
                        var handedOff = false
                        try {
                            socket.soTimeout = 5000
                            val input = BufferedInputStream(socket.getInputStream())
                            val line = readLine(input) ?: return@execute
                            val target = line.split(" ").getOrNull(1).orEmpty()
                            // Keep static UI on ingress and route images separately, so posters cannot occupy video workers.
                            if (target.startsWith("/ui/") || target.startsWith("/kernel/")) handle(socket, input, line)
                            else {
                                val executor = when {
                                    target.startsWith("/p/cache/") && LanCachePolicy.coverName.matches(target.substringBefore('?').substringAfterLast('/')) -> imagePool
                                    target.startsWith("/p/cache/") -> localPool
                                    target.substringAfter('?').split('&').contains("img=1") -> imagePool
                                    else -> pool
                                }
                                executor.execute { try { handle(socket, input, line) } catch (_: Throwable) {} finally { runCatching { socket.close() } } }
                                handedOff = true
                            }
                        } catch (_: Throwable) {} finally { if (!handedOff) runCatching { socket.close() } }
                    }
                } catch (_: Throwable) {
                    break
                }
            }
        }.apply { isDaemon = true; name = "media-proxy" }.start()
    }

    private fun enc(s: String): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(s.toByteArray(Charsets.UTF_8))

    private fun dec(s: String): String =
        String(Base64.getUrlDecoder().decode(s), Charsets.UTF_8)

    fun urlFor(url: String, referer: String?, headers: Map<String, String>?, playlist: String? = null, hls: Boolean = false, meterId:String? = null): String {
        val uri = url.toHttpUrlOrNull() ?: error("播放地址无效")
        require(uri.username.isEmpty() && uri.password.isEmpty()) { "播放地址不可包含用户名密码" }
        if (playlist != null && playlist.trimStart('\uFEFF', ' ', '\r', '\n').startsWith("#EXTM3U")) {
            require(playlist.length <= 4 * 1024 * 1024) { "播放列表过大" }
            val now = System.currentTimeMillis()
            playlists.entries.removeIf { now - it.value.created > 6 * 60 * 60 * 1000 }
            if (playlists.size >= 64) playlists.entries.minByOrNull { it.value.created }?.let { playlists.remove(it.key) }
            val id = java.util.UUID.randomUUID().toString()
            playlists[id] = Playlist(playlist, uri.toString(), referer, headers, now)
            return "$base/p/stream.m3u8?t=$token&list=$id" + (meterId?.let { "&meter=$it" } ?: "")
        }
        val ext = if (uri.encodedPath.endsWith(".mpd", true)) "/stream.mpd" else if (hls || uri.encodedPath.endsWith(".m3u8", true) || uri.encodedPath.endsWith(".hls", true)) "/stream.m3u8" else if (uri.encodedPath.endsWith(".mp4", true)) "/stream.mp4" else ""
        val sb = StringBuilder("$base/p$ext?t=$token&u=").append(enc(uri.toString()))
        if (!referer.isNullOrEmpty()) sb.append("&r=").append(enc(referer))
        if (!headers.isNullOrEmpty()) {
            val h = org.json.JSONObject(headers as Map<*, *>).toString()
            sb.append("&h=").append(enc(h))
        }
        if(meterId!=null)sb.append("&meter=").append(meterId)
        return sb.toString()
    }

    fun prepare(url: String, referer: String?, headers: Map<String, String>, playlist: String?, declaredHls: Boolean, measure:Boolean=false): org.json.JSONObject {
        var hls = declaredHls || !playlist.isNullOrBlank() || url.substringBefore('?').endsWith(".m3u8", true)
        var mime = ""
        if (!hls && !url.startsWith("magnet:", true) && !url.startsWith("ed2k:", true) && !url.startsWith("thunder:", true)) {
            val probe = Http.client.newBuilder().callTimeout(5, java.util.concurrent.TimeUnit.SECONDS).build()
            fun runProbe(withRange: Boolean): Int {
                val builder = Request.Builder().url(url).header("User-Agent", Http.DEFAULT_UA)
                if (withRange) builder.header("Range", "bytes=0-1023")
                if (!referer.isNullOrBlank()) builder.header("Referer", referer)
                headers.forEach { (k, v) -> if (!k.equals("Range", true)) builder.header(k, v) }
                try {
                    probe.newCall(builder.build()).execute().use { r ->
                        if (!r.isSuccessful) return if (withRange && (r.code == 400 || r.code == 405 || r.code == 416)) 1 else -1
                        val peek = r.peekBody(4096).bytes()
                        val txt = peek.toString(Charsets.UTF_8).removePrefix("﻿").trimStart()
                        mime = r.header("Content-Type").orEmpty()
                        val isMp4 = peek.size >= 12 && peek[4].toInt() == 0x66 && peek[5].toInt() == 0x74 && peek[6].toInt() == 0x79 && peek[7].toInt() == 0x70
                        val isMkv = peek.size >= 4 && (peek[0].toInt() and 0xFF) == 0x1A && (peek[1].toInt() and 0xFF) == 0x45 && (peek[2].toInt() and 0xFF) == 0xDF && (peek[3].toInt() and 0xFF) == 0xA3
                        val isFlv = peek.size >= 3 && peek[0].toInt() == 0x46 && peek[1].toInt() == 0x4C && peek[2].toInt() == 0x56
                        val isTs = peek.isNotEmpty() && (peek[0].toInt() and 0xFF) == 0x47
                        hls = mime.contains("mpegurl", true) || r.request.url.encodedPath.endsWith(".m3u8", true) || txt.startsWith("#EXTM3U")
                        val isMpd = txt.startsWith("<MPD") || mime.contains("dash+xml", true)
                        val looksVideo = hls || isMpd || isMp4 || isMkv || isFlv || isTs || mime.startsWith("video/") || mime.startsWith("audio/")
                        return if (looksVideo) 0 else if (withRange && mime.contains("text/html", true)) -1 else -1
                    }
                } catch (_: Throwable) { return -1 }
            }
            try { if (runProbe(true) == 1) runProbe(false) } catch (_: Throwable) {}
        }
        val id=if(measure)meter.open() else null
        return org.json.JSONObject().put("url", urlFor(url, referer, headers, playlist, hls,id)).put("hls", hls).put("mime", mime).put("meter",id)
    }

    private fun handle(socket: Socket, input: BufferedInputStream, requestLine: String) {
        socket.soTimeout = 60000
        socket.tcpNoDelay = true
        val parts = requestLine.split(" ")
        if (parts.size < 2) return
        val method = parts[0]
        val target = parts[1]
        val clientHeaders = HashMap<String, String>()
        while (true) {
            val line = readLine(input) ?: break
            if (line.isEmpty()) break
            val idx = line.indexOf(':')
            if (idx > 0) clientHeaders[line.substring(0, idx).trim().lowercase()] = line.substring(idx + 1).trim()
        }
        val out = socket.getOutputStream()
        if(target.startsWith("/kernel/$token/")) {
            val id=target.substringAfter("/kernel/$token/").substringBefore('?').removeSuffix(".js")
            val bytes=if(method in listOf("GET","HEAD")&&id in listOf("dash","hls","shaka"))kernelReader?.invoke(id) else null
            if(bytes==null){out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray());return}
            out.write("HTTP/1.1 200 OK\r\nContent-Type: application/javascript\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n".toByteArray());if(method=="GET")out.write(bytes);out.flush();return
        }
        if (target.startsWith("/ui/$token/")) {
            val name = target.substringAfter("/ui/$token/").substringBefore('?')
            val type = uiTypes[name] ?: (if (name.matches(Regex("^[A-Za-z0-9_][A-Za-z0-9_/.-]*$")) && !name.contains("..") && !name.startsWith("/")) {
                when (name.substringAfterLast('.', "").lowercase()) {
                    "css" -> "text/css"
                    "js" -> "application/javascript"
                    "svg" -> "image/svg+xml"
                    "png" -> "image/png"
                    "jpg", "jpeg" -> "image/jpeg"
                    "webp" -> "image/webp"
                    "json" -> "application/json"
                    else -> null
                }
            } else null)
            val bytes = if (type != null && method in listOf("GET", "HEAD")) uiReader?.invoke(name) else null
            if (bytes == null) { out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()); out.flush(); return }
            out.write("HTTP/1.1 200 OK\r\nContent-Type: $type; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; media-src 'self' blob: data: https: http:; connect-src 'self' https: http: blob:; worker-src 'self' blob:; frame-src 'self' about:; object-src 'none'; base-uri 'none'\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n".toByteArray())
            if (method == "GET") out.write(bytes)
            out.flush(); return
        }
        if (target.startsWith("/proxy?") || target.startsWith("/proxy/")) {
            handlePluginProxy(socket, method, target, clientHeaders)
            return
        }
        if (!target.startsWith("/p?") && !target.startsWith("/p/")) {
            out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
            out.flush()
            return
        }
        val params = HashMap<String, String>()
        for (kv in target.substringAfter('?', "").split("&")) {
            val idx = kv.indexOf('=')
            if (idx > 0) params[kv.substring(0, idx)] = URLDecoder.decode(kv.substring(idx + 1), "UTF-8")
        }
        fun emptyResponse(status: String) {
            out.write("HTTP/1.1 $status\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()); out.flush()
        }
        if(target.startsWith("/p/cache/")) {
            val path=target.substringBefore('?').split('/')
            if(path.size!=6||path[3]!=token||method !in listOf("GET","HEAD")){emptyResponse("403 Forbidden");return}
            val name=path[5]
            val open=cachedOpen
            val handle= (if(open!=null)open(path[4],name)else cachedFile?.invoke(path[4],name)?.let{runCatching{java.io.RandomAccessFile(it,"r")}.getOrNull()}) ?: run {emptyResponse("404 Not Found");return}
            handle.use { r ->
            if(name=="partial.m3u8") {
                val bytes=ByteArray(r.length().toInt());r.readFully(bytes);out.write("HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n".toByteArray());if(method=="GET")out.write(bytes);out.flush();return
            }
            val size=r.length();var start=0L;var end=size-1;var partial=false
            val range=clientHeaders["range"]
            if(range!=null){
                val match=Regex("bytes=(\\d*)-(\\d*)").matchEntire(range)
                if(match==null||size==0L){out.write("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */$size\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray());out.flush();return}
                val a=match.groupValues[1];val b=match.groupValues[2]
                if(a.isEmpty()){start=(size-(b.toLongOrNull()?:0)).coerceAtLeast(0)}else{start=a.toLongOrNull()?:size;if(b.isNotEmpty())end=minOf(end,b.toLongOrNull()?:-1)}
                if(start<0||start>end||start>=size){out.write("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */$size\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray());out.flush();return};partial=true
            }
            val len=(end-start+1).coerceAtLeast(0);val type=when(name.substringAfterLast('.')){"m3u8"->"application/vnd.apple.mpegurl";"ts"->"video/mp2t";"bin"->"application/octet-stream";"jpg"->"image/jpeg";"png"->"image/png";"webp"->"image/webp";"gif"->"image/gif";else->"video/mp4"}
            val cacheControl=if(name.endsWith(".m3u8")) "no-store" else "private, max-age=60"
            val h=StringBuilder(if(partial)"HTTP/1.1 206 Partial Content\r\n" else "HTTP/1.1 200 OK\r\n").append("Content-Type: $type\r\nContent-Length: $len\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nCache-Control: $cacheControl\r\nConnection: close\r\n")
            if(partial)h.append("Content-Range: bytes $start-$end/$size\r\n");out.write(h.append("\r\n").toString().toByteArray())
            if(method=="GET"){r.seek(start);var remaining=len;val b=ByteArray(256*1024);while(remaining>0){val n=r.read(b,0,minOf(remaining,b.size.toLong()).toInt());if(n<0)break;out.write(b,0,n);remaining-=n}}
            out.flush();return
            }
        }
        if (params["t"] != token) { emptyResponse("403 Forbidden"); return }
        if (method == "OPTIONS") {
            out.write("HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()); out.flush(); return
        }
        if (method != "GET" && method != "HEAD") { emptyResponse("405 Method Not Allowed"); return }
        params["list"]?.let { id ->
            val p = playlists[id] ?: run { emptyResponse("404 Not Found"); return }
            val extra = p.headers?.let { org.json.JSONObject(it as Map<*, *>) }
            val bytes = rewritePlaylist(p.text.removePrefix("\uFEFF"), p.url, p.referer, extra,params["meter"]).toByteArray(Charsets.UTF_8)
            out.write("HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nContent-Length: ${bytes.size}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".toByteArray())
            if (method == "GET") out.write(bytes)
            out.flush(); return
        }
        val url = params["u"]?.let { runCatching { dec(it) }.getOrNull() }
        if (url.isNullOrEmpty() || !url.startsWith("http")) {
            out.write("HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
            out.flush()
            return
        }
        val referer = params["r"]?.let { runCatching { dec(it) }.getOrNull() }
        val extraHeaders = params["h"]?.let { runCatching { org.json.JSONObject(dec(it)) }.getOrNull() }

        val legacyPoster = if (androidPosterCompat && params["img"] == "1") PosterImagePolicy.relay(url, referer) else null
        if (androidPosterCompat && params["img"] == "1" && (legacyPoster != null || params["posterCompat"] in listOf("1", "2"))) {
            // Both clients submit the original descriptor. Android resolves it natively with the normal Windows request headers first.
            val result = if (legacyPoster != null) PosterImagePolicy.fetch(legacyPoster.url, legacyPoster.referer, false, posterTranscoder, windowsFirst = true)
                else PosterImagePolicy.fetch(url, referer, params["posterCompat"] == "2", posterTranscoder, windowsFirst = params["nativePoster"] == "1")
            if (result == null) { tracePoster("compat image: HTTP 502"); emptyResponse("502 Bad Gateway"); return }
            val (bytes, mime) = result
            tracePoster("compat image: HTTP 200 $mime ${bytes.size} bytes")
            out.write("HTTP/1.1 200 OK\r\nContent-Type: $mime\r\nContent-Length: ${bytes.size}\r\nCache-Control: private, max-age=3600\r\nX-Content-Type-Options: nosniff\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n".toByteArray())
            if (method == "GET") out.write(bytes)
            out.flush(); return
        }
        val builder = Request.Builder().url(url)
        if (params["img"] == "1") builder.header("Accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8")
        builder.header("User-Agent", Http.DEFAULT_UA)
        if (!referer.isNullOrEmpty()) builder.header("Referer", referer)
        extraHeaders?.let { hs -> for (k in hs.keys()) builder.header(k, hs.optString(k)) }
        if(params.containsKey("captchaNonce")) builder.header("Cache-Control", "no-cache, no-store")
        clientHeaders["range"]?.let { builder.header("Range", it) }
        clientHeaders["if-range"]?.let { builder.header("If-Range",it) }
        if(clientHeaders["accept-encoding"]=="identity")builder.header("Accept-Encoding","identity")
        if (method == "HEAD") builder.head()

        val client = if (params["img"] == "1") imageClient else mediaClient

        try {
            client.newCall(builder.build()).execute().use { resp ->
                val finalUrl = resp.request.url.toString()
                var contentType = resp.header("Content-Type") ?: guessType(finalUrl)
                if (params["img"] == "1" && contentType.startsWith("application/octet-stream")) contentType = guessType(finalUrl)
                if (params["img"] != "1" && (contentType.isBlank() || contentType.contains("octet-stream", true))) {
                    val extGuess = guessType(finalUrl.substringBefore('?'))
                    contentType = when {
                        extGuess != contentType && extGuess.contains("video", true) -> extGuess
                        finalUrl.substringBefore('?').endsWith(".mkv", true) -> "video/x-matroska"
                        finalUrl.substringBefore('?').endsWith(".flv", true) -> "video/x-flv"
                        else -> contentType
                    }
                }
                if (params["img"] != "1" && resp.isSuccessful && method == "GET") {
                    val headBytes = runCatching { resp.peekBody(16).bytes() }.getOrNull()
                    if (headBytes != null && headBytes.size >= 3) {
                        val b0 = headBytes[0].toInt() and 0xFF
                        val b1 = headBytes[1].toInt() and 0xFF
                        val b2 = headBytes[2].toInt() and 0xFF
                        val b3 = if (headBytes.size > 3) headBytes[3].toInt() and 0xFF else 0
                        if (b0 == 0x1A && b1 == 0x45 && b2 == 0xDF && b3 == 0xA3) contentType = "video/x-matroska"
                        else if (b0 == 0x46 && b1 == 0x4C && b2 == 0x56) contentType = "video/x-flv"
                    }
                }
                if (androidPosterCompat && params["img"] == "1" && resp.isSuccessful && method == "GET") {
                    // Windows streams the real body even when the CDN omits/mislabels the MIME type.
                    // Android WebView is less forgiving, so advertise the detected image MIME.
                    val detected = runCatching { PosterImagePolicy.mime(resp.peekBody(64).bytes()) }.getOrNull()
                    if (detected != null) contentType = detected
                    else if (contentType.contains("html", true) || contentType.contains("javascript", true) || contentType.contains("svg", true)) {
                        tracePoster("normal image: blocked non-raster response"); emptyResponse("415 Unsupported Media Type"); return
                    }
                }
                val body = resp.body
                if (params["img"] == "1") tracePoster("normal image: HTTP ${resp.code} ${contentType.substringBefore(';').take(60)} length=${body?.contentLength() ?: -1} referer=${!referer.isNullOrEmpty()}")
                val isPlaylist = params["img"] != "1" && resp.isSuccessful && (contentType.contains("mpegurl", true) ||
                    contentType.contains("m3u8", true) ||
                    finalUrl.substringBefore('?').endsWith(".m3u8", true) ||
                    target.substringBefore('?').endsWith(".m3u8", true) ||
                    (method == "GET" && resp.peekBody(32).string().removePrefix("\uFEFF").trimStart().startsWith("#EXTM3U")))

                if (isPlaylist && body != null && method == "GET") {
                    val text = body.string().removePrefix("\uFEFF")
                    if (!text.trimStart().startsWith("#EXTM3U")) { emptyResponse("502 Bad Gateway"); return }
                    val rewritten = rewritePlaylist(text, finalUrl, referer, extraHeaders,params["meter"])
                    val bytes = rewritten.toByteArray(Charsets.UTF_8)
                    val head = StringBuilder("HTTP/1.1 ${resp.code} OK\r\n")
                    head.append("Content-Type: application/vnd.apple.mpegurl\r\n")
                    head.append("Content-Length: ${bytes.size}\r\n")
                    head.append("Access-Control-Allow-Origin: *\r\n")
                    head.append("Cache-Control: no-store\r\n")
                    head.append("Connection: close\r\n\r\n")
                    out.write(head.toString().toByteArray())
                    out.write(bytes)
                    out.flush()
                    return
                }

                val head = StringBuilder("HTTP/1.1 ${resp.code} ${reason(resp.code)}\r\n")
                head.append("Content-Type: $contentType\r\n")
                if (androidPosterCompat && (contentType.contains("html", true) || contentType.contains("javascript", true))) head.append("Content-Security-Policy: sandbox; default-src 'none'\r\nX-Content-Type-Options: nosniff\r\n")
                val len = body?.contentLength() ?: -1
                if (len >= 0) head.append("Content-Length: $len\r\n")
                resp.header("Content-Range")?.let { head.append("Content-Range: $it\r\n") }
                for(name in listOf("ETag","Last-Modified"))resp.header(name)?.let{head.append("$name: $it\r\n")}
                if (params.containsKey("captchaNonce")) head.append("Cache-Control: no-store\r\n")
                else if (params["img"] == "1" && resp.isSuccessful && contentType.startsWith("image/")) head.append("Cache-Control: private, max-age=86400\r\n")
                head.append("Accept-Ranges: bytes\r\n")
                head.append("Access-Control-Allow-Origin: *\r\n")
                head.append("Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n")
                head.append("Connection: close\r\n\r\n")
                out.write(head.toString().toByteArray())
                if (method != "HEAD" && body != null) {
                    val stream: InputStream = body.byteStream()
                    val buf = ByteArray(32768)
                    while (true) {
                        val n = stream.read(buf)
                        if (n < 0) break
                        meter.add(params["meter"],n)
                        out.write(buf, 0, n)
                        out.flush()
                    }
                }
                out.flush()
            }
        } catch (e: Throwable) {
            if (params["img"] == "1") tracePoster("normal image: ${e.javaClass.simpleName}")
            runCatching {
                out.write("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                out.flush()
            }
        }
    }

    private fun rewritePlaylist(text: String, baseUrl: String, referer: String?, extra: org.json.JSONObject?, meterId:String?=null): String {
        val headers = HashMap<String, String>()
        extra?.let { for (k in it.keys()) headers[k] = it.optString(k) }
        fun proxify(raw: String): String {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) return raw
            val absolute = if (trimmed.startsWith("http")) trimmed
            else baseUrl.toHttpUrlOrNull()?.resolve(trimmed)?.toString() ?: trimmed
            if (absolute.startsWith("data:")) return absolute
            val destination = runCatching { URI(absolute) }.getOrNull() ?: return raw
            if (destination.scheme !in listOf("http", "https")) return raw
            val original = URI(baseUrl)
            // Never propagate account-specific credentials to a different media host.
            val forwarded = if (destination.host.equals(original.host, true)) headers else headers.filterKeys {
                !it.equals("Authorization", true) && !it.equals("Cookie", true) && !it.equals("Proxy-Authorization", true)
            }
            return urlFor(absolute, referer, forwarded,meterId=meterId)
        }
        val uriPattern = Regex("URI=\"([^\"]+)\"")
        return text.lineSequence().joinToString("\n") { line ->
            val t = line.trim()
            when {
                t.startsWith("#") -> uriPattern.replace(line) { m -> "URI=\"${proxify(m.groupValues[1])}\"" }
                t.isEmpty() -> line
                else -> proxify(t)
            }
        }
    }

    private fun guessType(url: String): String {
        val p = url.substringBefore('?').lowercase()
        return when {
            p.endsWith(".m3u8") -> "application/vnd.apple.mpegurl"
            p.endsWith(".mp4") -> "video/mp4"
            p.endsWith(".ts") -> "video/mp2t"
            p.endsWith(".m4s") -> "video/mp4"
            p.endsWith(".jpg") || p.endsWith(".jpeg") -> "image/jpeg"
            p.endsWith(".png") -> "image/png"
            p.endsWith(".webp") -> "image/webp"
            p.endsWith(".gif") -> "image/gif"
            p.endsWith(".key") -> "application/octet-stream"
            else -> "application/octet-stream"
        }
    }

    private fun handlePluginProxy(socket: Socket, method: String, target: String, clientHeaders: Map<String, String>) {
        socket.soTimeout = 90000
        val out = java.io.BufferedOutputStream(socket.getOutputStream(), 65536)
        val params = HashMap<String, String>()
        for (kv in target.substringAfter('?', "").split("&")) {
            if (kv.isEmpty()) continue
            val idx = kv.indexOf('=')
            try {
                if (idx > 0) params[URLDecoder.decode(kv.substring(0, idx), "UTF-8")] = URLDecoder.decode(kv.substring(idx + 1), "UTF-8")
            } catch (_: Throwable) {}
        }
        fun writeHead(code: Int, mime: String, len: Long, extra: Map<String, String>) {
            val reasonTxt = when (code) { 200 -> "OK"; 206 -> "Partial Content"; 503 -> "Service Unavailable"; 416 -> "Range Not Satisfiable"; 404 -> "Not Found"; 403 -> "Forbidden"; 502 -> "Bad Gateway"; else -> "OK" }
            val sb = StringBuilder()
            sb.append("HTTP/1.1 ").append(code).append(' ').append(reasonTxt).append("\r\n")
            sb.append("Content-Type: ").append(mime).append("\r\n")
            sb.append("Access-Control-Allow-Origin: *\r\n")
            sb.append("Access-Control-Allow-Headers: Range,Content-Type,Authorization\r\n")
            sb.append("Access-Control-Allow-Methods: GET,HEAD,OPTIONS\r\n")
            sb.append("Accept-Ranges: bytes\r\n")
            sb.append("Cache-Control: no-store\r\n")
            sb.append("Connection: close\r\n")
            if (len >= 0) sb.append("Content-Length: ").append(len).append("\r\n")
            for ((k, v) in extra) if (k.isNotBlank() && !k.equals("Content-Length", true) && !k.equals("Connection", true) && !k.equals("Content-Type", true)) {
                sb.append(k).append(": ").append(v).append("\r\n")
            }
            sb.append("\r\n")
            out.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
            out.flush()
        }
        if (method == "OPTIONS") { writeHead(200, "text/plain", 0, emptyMap()); return }

        // 1:1 AVBox RemoteServer.handleProxy: merge HTTP headers (lowercase) then query params (query overrides)
        val pluginParams = HashMap<String, String>()
        for ((hk, hv) in clientHeaders) if (!pluginParams.containsKey(hk)) pluginParams[hk] = hv
        clientHeaders["range"]?.let { pluginParams["range"] = it; pluginParams["Range"] = it }
        clientHeaders["user-agent"]?.let { pluginParams["User-Agent"] = it }
        clientHeaders["referer"]?.let { pluginParams["Referer"] = it }
        clientHeaders["origin"]?.let { pluginParams["Origin"] = it }
        pluginParams.putAll(params)

        var rs: Array<Any?>? = null
        if (params.containsKey("do") && params["do"] != "js" && params["do"] != "py") {
            if (params["do"] == "check") { writeHead(200, "text/plain", 2, emptyMap()); if (method != "HEAD") { out.write(byteArrayOf(111, 107)); out.flush() }; return }
            try {
                val fut = java.util.concurrent.FutureTask { TvboxProxyRouter.proxyLocal(HashMap(pluginParams)) }
                Thread(fut, "plugin-proxy-call").apply { isDaemon = true }.start()
                rs = try { fut.get(14, java.util.concurrent.TimeUnit.SECONDS) } catch (t: Throwable) { fut.cancel(true); null }
            } catch (_: Throwable) { rs = null }
        } else if (params.containsKey("go")) {
            try {
                val fut = java.util.concurrent.FutureTask { com.github.avbox.osc.net.StreamProxy.proxy(pluginParams) }
                Thread(fut, "plugin-stream-proxy").apply { isDaemon = true }.start()
                rs = try { fut.get(14, java.util.concurrent.TimeUnit.SECONDS) } catch (t: Throwable) { fut.cancel(true); null }
            } catch (_: Throwable) { rs = null }
        }

        // Plugin returned valid proxy array [code, mime, InputStream|ByteArray, headers?]
        if (rs != null && rs.size >= 3 && rs[2] != null && rs[2] !is Int) {
            try {
                val code = (rs[0] as? Number)?.toInt() ?: 200
                val mime = (rs[1] as? String)?.ifBlank { null } ?: "video/mp4"
                val extra = HashMap<String, String>()
                var declaredLen = -1L
                if (rs.size >= 4 && rs[3] is Map<*, *>) {
                    for ((k, v) in (rs[3] as Map<*, *>)) {
                        val ks = k?.toString()?.trim() ?: continue
                        val vs = v?.toString() ?: continue
                        if (ks.isEmpty() || ks.equals("Connection", true) || ks.equals("Content-Type", true) || ks.equals("Transfer-Encoding", true)) continue
                        if (ks.equals("Content-Length", true)) { declaredLen = vs.toLongOrNull() ?: -1L; continue }
                        extra[ks] = vs
                    }
                }
                if (rs[2] is ByteArray) {
                    val b = rs[2] as ByteArray
                    writeHead(code, mime, if (declaredLen >= 0) declaredLen else b.size.toLong(), extra)
                    if (method != "HEAD") { out.write(b); out.flush() }
                } else if (rs[2] is java.io.InputStream) {
                    val rawIns = rs[2] as java.io.InputStream
                    val probe = java.io.PushbackInputStream(rawIns, 1)
                    val fb = try { probe.read() } catch (_: Throwable) { -1 }
                    val eff = com.github.avbox.osc.net.ProxyResponsePolicy.effectiveStatus(code, mime, fb)
                    if (eff != code || fb < 0 && code != 206 && declaredLen != 0L && code == 200 && mime.contains("mpegurl", true)) {
                        try { probe.close() } catch (_: Throwable) {}
                        writeHead(if (eff != code) eff else 503, "text/plain", 0, emptyMap())
                        return
                    }
                    if (fb >= 0) probe.unread(fb)
                    val respCode = if (code in listOf(200, 206)) code else code
                    writeHead(respCode, mime, declaredLen, extra)
                    if (method != "HEAD") {
                        probe.use { stream ->
                            val buf = ByteArray(65536)
                            var remaining = if (declaredLen >= 0) declaredLen else -1L
                            while (true) {
                                val want = if (remaining >= 0) minOf(buf.size.toLong(), remaining).toInt() else buf.size
                                if (want <= 0) break
                                val n = stream.read(buf, 0, want)
                                if (n <= 0) break
                                out.write(buf, 0, n)
                                out.flush()
                                if (remaining >= 0) remaining -= n
                            }
                            out.flush()
                        }
                    } else probe.close()
                } else {
                    // rs[2] could be Int sentinel in some proxies; fallback below
                    writeHead(code, mime, 0, extra)
                }
                return
            } catch (se: Throwable) {
                return
            }
        }

        // Fallback: direct OkHttp streaming of the target url with Range + plugin headers
        val rawUrl = params["url"] ?: ""
        if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
            try {
                val reqB = Request.Builder().url(rawUrl).header("User-Agent", Http.DEFAULT_UA)
                val hObj = params["header"]?.let { h ->
                    runCatching { org.json.JSONObject(h) }.getOrNull()
                }
                if (hObj != null) {
                    for (k in hObj.keys()) {
                        val v = hObj.optString(k)
                        if (v.isNotEmpty()) reqB.header(k, v)
                    }
                }
                if (params.containsKey("cookie")) reqB.header("Cookie", params["cookie"]!!)
                val range = clientHeaders["range"]
                if (!range.isNullOrBlank()) reqB.header("Range", range)
                val okClient = Http.client.newBuilder()
                    .connectTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
                    .readTimeout(30, java.util.concurrent.TimeUnit.SECONDS)
                    .build()
                okClient.newCall(reqB.build()).execute().use { resp ->
                    if (!resp.isSuccessful && resp.code != 206) { writeHead(if (resp.code == 416) 416 else 502, "text/plain", 0, emptyMap()); return }
                    val body = resp.body ?: run { writeHead(502, "text/plain", 0, emptyMap()); return }
                    val m = resp.header("Content-Type") ?: body.contentType()?.toString() ?: "video/mp4"
                    val len = resp.header("Content-Length")?.toLongOrNull() ?: body.contentLength()
                    val extra = HashMap<String, String>()
                    resp.header("Content-Range")?.let { extra["Content-Range"] = it }
                    if (!resp.header("Content-Disposition").isNullOrEmpty()) extra["Content-Disposition"] = resp.header("Content-Disposition")!!
                    val clientRange = clientHeaders["range"]
                    if (resp.code != 206 && !clientRange.isNullOrBlank() && !resp.header("Content-Type").orEmpty().lowercase().contains("text/html")) {
                        val mRange = Regex("bytes=(\\d*)-(\\d*)").find(clientRange.trim())
                        val reqStart = mRange?.groupValues?.getOrNull(1)?.toLongOrNull() ?: 0L
                        val reqEndArg = mRange?.groupValues?.getOrNull(2)?.toLongOrNull() ?: -1L
                        // Cache upstream body to disk with progressive (download-while-serving) exact 206 slices
                        try {
                            val cacheDir = java.io.File(System.getProperty("java.io.tmpdir") ?: ".", "umovie-proxy-cache").apply { mkdirs() }
                            val keyHex = Integer.toHexString(rawUrl.hashCode()) + "_" + rawUrl.length
                            val partFile = java.io.File(cacheDir, "pc_$keyHex.part")
                            val doneFile = java.io.File(cacheDir, "pc_$keyHex.done")
                            val metaFile = java.io.File(cacheDir, "pc_$keyHex.meta")
                            val state = proxyCacheState(keyHex, partFile, doneFile, metaFile, runCatching { body.contentLength() }.getOrDefault(-1L)) {
                                java.io.FileOutputStream(partFile, false).use { fos ->
                                    body.byteStream().use { st ->
                                        val b = ByteArray(32768)
                                        while (true) {
                                            val n = st.read(b)
                                            if (n < 0) break
                                            fos.write(b, 0, n)
                                        }
                                    }
                                    fos.flush()
                                }
                            }
                            val totalHint = state.total
                            val start = reqStart
                            var waited = 0L
                            while (waited < 45000L) {
                                val curLen = if (partFile.isFile) partFile.length() else 0L
                                val need = if (reqEndArg >= 0) reqEndArg + 1 else 4 * 1024 * 1024L
                                if (state.finished || curLen >= minOf(need, if (state.total > 0) state.total else need)) break
                                Thread.sleep(120)
                                waited += 120
                            }
                            if (partFile.isFile) {
                                val totalNow = when {
                                    state.finished && state.total > 0 -> state.total
                                    state.total > 0 -> state.total
                                    else -> partFile.length()
                                }
                                if (totalNow > 0) {
                                    val sPos = if (start in 0 until totalNow) start else 0L
                                    val ePos = if (reqEndArg in sPos until totalNow) reqEndArg else (totalNow - 1)
                                    val sendLen = ePos - sPos + 1
                                    if (sendLen > 0 && (state.finished || partFile.length() >= minOf(totalNow, sPos + 256 * 1024L))) {
                                        extra["Content-Range"] = "bytes $sPos-$ePos/$totalNow"
                                        extra["Accept-Ranges"] = "bytes"
                                        writeHead(206, m, sendLen, extra)
                                        if (method != "HEAD") {
                                            java.io.RandomAccessFile(partFile, "r").use { raf ->
                                                raf.seek(sPos)
                                                var remaining = sendLen
                                                val buf = ByteArray(65536)
                                                var idleRounds = 0
                                                while (remaining > 0) {
                                                    val avail = raf.length() - raf.filePointer
                                                    if (avail <= 0) {
                                                        if (state.finished || idleRounds > 200) break
                                                        Thread.sleep(80); idleRounds++; continue
                                                    }
                                                    idleRounds = 0
                                                    val n = raf.read(buf, 0, minOf(minOf(buf.size.toLong(), remaining), avail).toInt())
                                                    if (n <= 0) { Thread.sleep(40); continue }
                                                    out.write(buf, 0, n)
                                                    out.flush()
                                                    remaining -= n
                                                }
                                            }
                                            out.flush()
                                        }
                                        return
                                    }
                                }
                            }
                        } catch (ce: Throwable) {
                        }
                    }
                    writeHead(if (resp.code == 206) 206 else 200, m, len, extra)
                    if (method != "HEAD") {
                        val ins = body.byteStream()
                        val buf = ByteArray(65536)
                        var remaining = if (len >= 0) len else -1L
                        while (true) {
                            val want = if (remaining >= 0) minOf(buf.size.toLong(), remaining).toInt() else buf.size
                            if (want <= 0) break
                            val n = ins.read(buf, 0, want)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            if (remaining >= 0) { remaining -= n; if (remaining <= 0) break }
                        }
                        out.flush()
                    }
                    return
                }
            } catch (e: Throwable) {
                try { writeHead(502, "text/plain", 0, emptyMap()) } catch (_: Throwable) {}
                return
            }
        }
        writeHead(502, "text/plain", 0, emptyMap())
    }

    private fun reason(code: Int): String = when (code) {
        200 -> "OK"; 206 -> "Partial Content"; 301 -> "Moved Permanently"; 302 -> "Found"
        304 -> "Not Modified"; 400 -> "Bad Request"; 403 -> "Forbidden"; 404 -> "Not Found"
        416 -> "Range Not Satisfiable"; 500 -> "Internal Server Error"; else -> "Status"
    }

    private fun readLine(input: InputStream): String? {
        val sb = StringBuilder()
        var prev = -1
        while (true) {
            val b = input.read()
            if (b < 0) return if (sb.isEmpty()) null else sb.toString()
            if (b == '\n'.code) {
                if (prev == '\r'.code) sb.setLength(sb.length - 1)
                return sb.toString()
            }
            if (sb.length >= 65536) throw IllegalArgumentException("请求头过长")
            sb.append(b.toChar())
            prev = b
        }
    }
}

private class ProxyCacheDownloadState(
    val partFile: java.io.File,
    val doneFile: java.io.File,
    val metaFile: java.io.File,
    @Volatile var total: Long,
    @Volatile var finished: Boolean
)

private val proxyCacheStates = java.util.concurrent.ConcurrentHashMap<String, ProxyCacheDownloadState>()

private fun proxyCacheState(
    key: String,
    partFile: java.io.File,
    doneFile: java.io.File,
    metaFile: java.io.File,
    expectedLen: Long = -1L,
    download: () -> Unit
): ProxyCacheDownloadState {
    val totalFromMeta = runCatching { metaFile.readText().trim().toLongOrNull() }.getOrNull() ?: -1L
    val isDone = doneFile.isFile && partFile.isFile
    val existing = proxyCacheStates[key]
    if (existing != null && (existing.finished || !isDone)) {
        if (existing.finished && !isDone) {
            existing.doneFile.delete()
            proxyCacheStates.remove(key, existing)
        } else return existing
    }
    val initState = ProxyCacheDownloadState(partFile, doneFile, metaFile, if (isDone) totalFromMeta else expectedLen, isDone)
    val prev = proxyCacheStates.putIfAbsent(key, initState)
    val state = prev ?: initState
    if (prev == null && !isDone) {
        runCatching { partFile.delete() }
        Thread {
            try {
                download()
                val len = partFile.length()
                if (len > 0) {
                    state.total = len
                    metaFile.writeText(len.toString())
                    doneFile.writeText("1")
                }
            } catch (_: Throwable) {
            } finally {
                if (state.total <= 0) state.total = partFile.length()
                state.finished = true
            }
        }.apply { isDaemon = true; name = "umovie-proxy-cache"; start() }
    }
    return state
}

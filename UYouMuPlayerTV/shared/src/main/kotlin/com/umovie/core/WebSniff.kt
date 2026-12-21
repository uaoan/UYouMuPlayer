package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URI
import java.net.http.HttpClient
import java.net.http.WebSocket
import java.util.concurrent.CompletionStage
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Headless browser sniffing fallback for TVBOX play pages whose real media URL is decrypted by page JavaScript
 * (e.g. MacCMS artplayer / smartplay style players). Opens the page in a throw-away headless Edge/Chrome through
 * the DevTools protocol, watches requests/responses and returns the first real video stream URL.
 */
object WebSniff {
    private fun dbg(): Boolean = System.getProperty("umovie.sniff.debug") == "1"
    private val MEDIA = Regex("""\.(m3u8|mp4|flv|mkv|avi|mov|webm|ts|m4v|mp3|m4a|mpd)(?:[?#&]|$)""", RegexOption.IGNORE_CASE)
    private val EXCLUDE = Regex("""\.(js|css|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|map|html?|json|txt)(?:[?#&]|$)""", RegexOption.IGNORE_CASE)
    private val HINT = Regex("""mime_type(=|%3D)video|video_mp4|/playlist\.m3u8|[?&]type=(m3u8|mp4|flv)""", RegexOption.IGNORE_CASE)
    private val VIDEO_MIME = Regex("""^(video/|application/(x-mpegurl|vnd\.apple\.mpegurl|dash\+xml))""", RegexOption.IGNORE_CASE)

    fun isCandidate(url: String): Boolean {
        val u = url.trim()
        if (!u.startsWith("http://", true) && !u.startsWith("https://", true)) return false
        if (EXCLUDE.containsMatchIn(u)) return false
        return MEDIA.containsMatchIn(u) || HINT.containsMatchIn(u)
    }

    fun isVideoMime(mime: String?): Boolean = mime != null && VIDEO_MIME.containsMatchIn(mime.trim())

    private fun findBrowser(): File? {
        val roots = listOfNotNull(
            System.getenv("ProgramFiles(x86)"), System.getenv("ProgramFiles"),
            System.getenv("LOCALAPPDATA"), System.getenv("ProgramW6432")
        )
        val rel = listOf(
            "Microsoft\\Edge\\Application\\msedge.exe",
            "Google\\Chrome\\Application\\chrome.exe"
        )
        for (r in roots) for (p in rel) {
            val f = File(r, p)
            if (f.isFile) return f
        }
        return null
    }

    fun sniffWithChromium(profileRoot: File, url: String, headers: Map<String, String>, timeoutMs: Long): JSONObject? {
        val exe = findBrowser() ?: return null
        runCatching { profileRoot.mkdirs() }
        val dir = File(profileRoot, "sniff-" + System.nanoTime())
        if (!runCatching { dir.mkdirs() }.getOrDefault(false)) return null
        var proc: Process? = null
        try {
            val pb = ProcessBuilder(
                exe.absolutePath, "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + dir.absolutePath,
                "--no-first-run", "--disable-gpu", "--mute-audio",
                "--blink-settings=imagesEnabled=false", "--disable-renderer-backgrounding",
                "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows",
                "--disable-background-networking", "--disable-component-update",
                "--autoplay-policy=no-user-gesture-required", "about:blank"
            )
            pb.redirectOutput(ProcessBuilder.Redirect.DISCARD)
            pb.redirectError(ProcessBuilder.Redirect.DISCARD)
            proc = pb.start()
            val portFile = File(dir, "DevToolsActivePort")
            val waitPort = System.currentTimeMillis() + 8000
            while (!portFile.exists() && System.currentTimeMillis() < waitPort && proc.isAlive) Thread.sleep(80)
            if (!portFile.exists()) return null
            val port = portFile.readLines().firstOrNull()?.trim()?.toIntOrNull() ?: return null
            var wsUrl: String? = null
            val waitTarget = System.currentTimeMillis() + 4000
            while (wsUrl == null && System.currentTimeMillis() < waitTarget) {
                runCatching {
                    val r = Http.request("GET", "http://127.0.0.1:$port/json", hashMapOf("Accept" to "application/json"), null, 2000, false, 2L * 1024 * 1024, true)
                    if (r.status in 200..299) {
                        val arr = JSONArray(String(r.body, Charsets.UTF_8))
                        for (i in 0 until arr.length()) {
                            val o = arr.optJSONObject(i) ?: continue
                            if (o.optString("type") == "page" && o.optString("webSocketDebuggerUrl").isNotEmpty()) {
                                wsUrl = o.getString("webSocketDebuggerUrl"); break
                            }
                        }
                    }
                }
                if (wsUrl == null) Thread.sleep(120)
            }
            if (wsUrl == null) return null
            if (dbg()) System.err.println("[sniff] ws=" + wsUrl)
            val client = HttpClient.newBuilder()
                .connectTimeout(java.time.Duration.ofSeconds(3))
                .proxy(java.net.ProxySelector.of(null))
                .build()
            val inbox = LinkedBlockingQueue<String>()
            val ws = client.newWebSocketBuilder().buildAsync(URI.create(wsUrl), object : WebSocket.Listener {
                private val sb = StringBuilder()
                override fun onOpen(webSocket: WebSocket) { webSocket.request(1) }
                override fun onText(webSocket: WebSocket, data: CharSequence, last: Boolean): CompletionStage<*>? {
                    sb.append(data)
                    if (last) { inbox.offer(sb.toString()); sb.setLength(0) }
                    webSocket.request(1)
                    return null
                }
                override fun onClose(webSocket: WebSocket, statusCode: Int, reason: String): CompletionStage<*>? {
                    webSocket.request(1); return null
                }
                override fun onError(webSocket: WebSocket, error: Throwable) { inbox.offer("{\"__err\":true}") }
            }).get(5, TimeUnit.SECONDS)
            var seq = 0
            fun send(method: String, params: JSONObject, sessionId: String? = null): Int {
                val id = ++seq
                val payload = JSONObject().put("id", id).put("method", method).put("params", params)
                if (sessionId != null) payload.put("sessionId", sessionId)
                ws.sendText(payload.toString(), true).get(3, TimeUnit.SECONDS)
                return id
            }
            val netId = send("Network.enable", JSONObject())
            val ackEnd = System.currentTimeMillis() + 1500
            while (System.currentTimeMillis() < ackEnd) {
                val m = inbox.poll(50, TimeUnit.MILLISECONDS) ?: continue
                val jo = runCatching { JSONObject(m) }.getOrNull() ?: continue
                if (jo.optInt("id", -1) == netId) break
            }
            val hdr = JSONObject()
            hdr.put("Referer", url)
            hdr.put("Accept-Language", "zh-CN,zh;q=0.9")
            for ((k, v) in headers) {
                if (k.isNotBlank() && v.isNotBlank() && !k.equals("Host", true) && !k.equals("Content-Length", true)) hdr.put(k, v)
            }
            send("Runtime.enable", JSONObject())
            send("Page.enable", JSONObject())
            send("Network.setExtraHTTPHeaders", JSONObject().put("headers", hdr))
            // Child frame network events are enabled through auto-attach below.
            send("Page.navigate", JSONObject().put("url", url))
            var found: String? = null
            val end = System.currentTimeMillis() + maxOf(5000L, timeoutMs)
            while (System.currentTimeMillis() < end && found == null) {
                val m = inbox.poll(120, TimeUnit.MILLISECONDS) ?: continue
                val jo = runCatching { JSONObject(m) }.getOrNull() ?: continue
                val method = jo.optString("method")
                if (dbg()) System.err.println("[sniff] event " + method + " " + (jo.optJSONObject("params")?.let { pr -> (pr.optJSONObject("request")?.optString("url") ?: "") + " " + pr.optString("errorText") + " " + pr.optString("blockedReason") + " " + (pr.optJSONObject("response")?.optString("mimeType") ?: "") } ?: "").take(160))
                val params = jo.optJSONObject("params") ?: continue
                if (method == "Target.attachedToTarget") {
                    val sess = params.optString("sessionId")
                    if (sess.isNotEmpty()) {
                        runCatching { send("Network.enable", JSONObject(), sess) }
                        runCatching { send("Target.setAutoAttach", JSONObject().put("autoAttach", true).put("waitForDebuggerOnStart", false).put("flatten", true), sess) }
                    }
                    continue
                }
                if (method == "Network.requestWillBeSent") {
                    val u = params.optJSONObject("request")?.optString("url") ?: continue
                    if (u.isNotBlank() && u != url && isCandidate(u)) found = u
                } else if (method == "Network.responseReceived") {
                    val resp = params.optJSONObject("response") ?: continue
                    val u = resp.optString("url")
                    val mime = resp.optString("mimeType")
                    if (u.isNotBlank() && u != url && isVideoMime(mime) && !EXCLUDE.containsMatchIn(u)) found = u
                }
            }
            runCatching { ws.sendClose(WebSocket.NORMAL_CLOSURE, "done").get(500, TimeUnit.MILLISECONDS) }
            if (found == null) return null
            return JSONObject().put("url", found)
        } catch (_: Throwable) {
            return null
        } finally {
            runCatching { proc?.destroy() }
            runCatching { if (proc?.isAlive == true) { Thread.sleep(150); proc.destroyForcibly() } }
            runCatching { dir.deleteRecursively() }
        }
    }
}
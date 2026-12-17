package com.umovie.core

import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.util.concurrent.TimeUnit

data class HttpResult(
    val status: Int,
    val body: ByteArray,
    val headers: Map<String, List<String>>,
    val finalUrl: String
)

object Http {
    val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .retryOnConnectionFailure(true)
        .build()

    const val DEFAULT_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

    fun request(
        method: String,
        url: String,
        headers: Map<String, String>,
        body: ByteArray?,
        timeoutMs: Long,
        followRedirects: Boolean,
        maxBodyBytes: Long = 32L * 1024 * 1024,
        directLAN: Boolean = false
    ): HttpResult {
        var c = client
        if (timeoutMs > 0) {
            c = c.newBuilder()
                .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .connectTimeout(minOf(timeoutMs, 15000), TimeUnit.MILLISECONDS)
                .build()
        }
        if (!followRedirects) c = c.newBuilder().followRedirects(false).followSslRedirects(false).build()

        if (directLAN) c = c.newBuilder().proxy(java.net.Proxy.NO_PROXY).build()
        val builder = Request.Builder().url(url)
        var hasUA = false
        for ((k, v) in headers) {
            if (k.equals("User-Agent", true)) hasUA = true
            builder.header(k, v)
        }
        if (!hasUA) builder.header("User-Agent", DEFAULT_UA)

        val m = method.uppercase()
        if (body != null || m == "POST" || m == "PUT" || m == "PATCH") {
            val ct = headers.entries.firstOrNull { it.key.equals("Content-Type", true) }?.value
                ?: "application/octet-stream"
            builder.method(m, (body ?: ByteArray(0)).toRequestBody(ct.toMediaTypeOrNull()))
        } else {
            builder.method(m, null)
        }

        c.newCall(builder.build()).execute().use { resp: Response ->
            val bytes = resp.body?.let { body ->
                if (body.contentLength() > maxBodyBytes) throw IllegalArgumentException("响应过大")
                body.byteStream().use { input ->
                    val output = java.io.ByteArrayOutputStream()
                    val buf = ByteArray(8192)
                    var total = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > maxBodyBytes) throw IllegalArgumentException("响应过大")
                        output.write(buf, 0, n)
                    }
                    output.toByteArray()
                }
            } ?: ByteArray(0)
            val hs = HashMap<String, List<String>>()
            for (name in resp.headers.names()) hs[name] = resp.headers.values(name)
            return HttpResult(resp.code, bytes, hs, resp.request.url.toString())
        }
    }

    /** Decode a text response using BOM / Content-Type charset / meta charset, falling back from UTF-8 to GB18030 for legacy Chinese sites. */
    fun decodeText(r: HttpResult): String {
        val b = r.body
        if (b.isEmpty()) return ""
        if (b.size >= 3 && b[0] == 0xEF.toByte() && b[1] == 0xBB.toByte() && b[2] == 0xBF.toByte()) return String(b, 3, b.size - 3, Charsets.UTF_8)
        if (b.size >= 2 && b[0] == 0xFF.toByte() && b[1] == 0xFE.toByte()) return String(b, 2, b.size - 2, Charsets.UTF_16LE)
        if (b.size >= 2 && b[0] == 0xFE.toByte() && b[1] == 0xFF.toByte()) return String(b, 2, b.size - 2, Charsets.UTF_16BE)
        val ct = r.headers.entries.firstOrNull { it.key.equals("Content-Type", true) }?.value?.firstOrNull().orEmpty()
        val rx = Regex("charset\\s*=\\s*[\"']?([\\w-]+)", RegexOption.IGNORE_CASE)
        var cs = rx.find(ct)?.groupValues?.get(1)
        if (cs == null) {
            val head = String(b, 0, minOf(b.size, 4096), Charsets.ISO_8859_1)
            cs = rx.find(head)?.groupValues?.get(1)
        }
        val key = (cs ?: "").lowercase()
        val charset: java.nio.charset.Charset? = when (key) {
            "" -> null
            "gb2312", "gbk", "gb18030", "x-gbk" -> java.nio.charset.Charset.forName("GB18030")
            "utf8", "utf-8" -> Charsets.UTF_8
            else -> try { java.nio.charset.Charset.forName(cs!!) } catch (_: Exception) { null }
        }
        if (charset != null) return String(b, charset)
        return try {
            val dec = Charsets.UTF_8.newDecoder()
                .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
            dec.decode(java.nio.ByteBuffer.wrap(b)).toString()
        } catch (_: Exception) {
            String(b, java.nio.charset.Charset.forName("GB18030"))
        }
    }

    fun getString(url: String, timeoutMs: Long = 15000): String {
        val r = request("GET", url, emptyMap(), null, timeoutMs, true)
        if (r.status !in 200..299) throw RuntimeException("HTTP ${r.status}: $url")
        return String(r.body, Charsets.UTF_8)
    }
}
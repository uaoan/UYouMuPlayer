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

    fun getString(url: String, timeoutMs: Long = 15000): String {
        val r = request("GET", url, emptyMap(), null, timeoutMs, true)
        if (r.status !in 200..299) throw RuntimeException("HTTP ${r.status}: $url")
        return String(r.body, Charsets.UTF_8)
    }
}
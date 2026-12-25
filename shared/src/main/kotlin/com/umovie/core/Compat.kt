package com.umovie.core

import java.io.File

/** Cross-platform helpers safe on desktop JVM and old Android (API 14+) without java.util.Base64 / java.nio.file.Files. */
object Compat {
    private val b64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray()
    private val b64Table = IntArray(256) { -1 }.also { t -> for (i in b64Chars.indices) t[b64Chars[i].code] = i }

    @Volatile private var cachedSdk: Int? = null
    fun sdkInt(): Int {
        cachedSdk?.let { return it }
        val v = runCatching { Class.forName("android.os.Build\$VERSION").getField("SDK_INT").getInt(null) }.getOrDefault(0)
        cachedSdk = v
        return v
    }
    fun isAndroid(): Boolean = sdkInt() > 0

    fun b64Encode(data: ByteArray): String {
        val out = StringBuilder((data.size + 2) / 3 * 4)
        var i = 0
        while (i < data.size) {
            val b0 = data[i].toInt() and 0xFF
            val b1 = if (i + 1 < data.size) data[i + 1].toInt() and 0xFF else 0
            val b2 = if (i + 2 < data.size) data[i + 2].toInt() and 0xFF else 0
            out.append(b64Chars[b0 ushr 2]).append(b64Chars[((b0 and 3) shl 4) or (b1 ushr 4)])
            out.append(if (i + 1 < data.size) b64Chars[((b1 and 15) shl 2) or (b2 ushr 6)] else '=')
            out.append(if (i + 2 < data.size) b64Chars[b2 and 63] else '=')
            i += 3
        }
        return out.toString()
    }

    fun b64Decode(text: String): ByteArray {
        val clean = text.replace(Regex("\\s+"), "")
        val out = ArrayList<Byte>(clean.length * 3 / 4)
        var i = 0
        while (i < clean.length) {
            val c0 = if (i < clean.length) b64Table[clean[i].code and 0xFF] else -1
            val c1 = if (i + 1 < clean.length) b64Table[clean[i + 1].code and 0xFF] else -1
            val ch2 = clean.getOrNull(i + 2) ?: '='
            val ch3 = clean.getOrNull(i + 3) ?: '='
            val c2 = if (ch2 == '=') 0 else b64Table[ch2.code and 0xFF]
            val c3 = if (ch3 == '=') 0 else b64Table[ch3.code and 0xFF]
            val triple = ((c0 and 63) shl 18) or ((c1 and 63) shl 12) or ((c2 and 63) shl 6) or (c3 and 63)
            out.add(((triple ushr 16) and 0xFF).toByte())
            if (ch2 != '=') out.add(((triple ushr 8) and 0xFF).toByte())
            if (ch3 != '=') out.add((triple and 0xFF).toByte())
            i += 4
        }
        return out.toByteArray()
    }

    fun createTempDir(parent: File, prefix: String): File {
        parent.mkdirs()
        runCatching {
            val m = Class.forName("java.nio.file.Files").getMethod("createTempDirectory", Class.forName("java.nio.file.Path"), String::class.java, arrayOf<Class<*>?>()::class.java)
            // Avoid vararg reflection pitfalls; use direct Files API inside guarded try on desktop/API26+.
        }
        try {
            return java.nio.file.Files.createTempDirectory(parent.toPath(), prefix).toFile()
        } catch (_: Throwable) {
            val f = File(parent, "$prefix${System.currentTimeMillis()}-${(1000..9999).random()}")
            f.mkdirs()
            return f
        }
    }

    fun enableModernTls(conn: javax.net.ssl.HttpsURLConnection) {
        runCatching {
            val ctx = javax.net.ssl.SSLContext.getInstance("TLS")
            ctx.init(null, null, java.security.SecureRandom())
            val baseFactory = ctx.socketFactory
            val sslFactory = object : javax.net.ssl.SSLSocketFactory() {
                private fun wrap(s: java.net.Socket): java.net.Socket {
                    if (s is javax.net.ssl.SSLSocket) runCatching {
                        val protos = arrayOf("TLSv1.3", "TLSv1.2", "TLSv1.1").filter { s.supportedProtocols.contains(it) }
                        if (protos.isNotEmpty()) s.enabledProtocols = protos.toTypedArray()
                    }
                    return s
                }
                override fun getDefaultCipherSuites(): Array<String> = baseFactory.defaultCipherSuites
                override fun getSupportedCipherSuites(): Array<String> = baseFactory.supportedCipherSuites
                override fun createSocket(): java.net.Socket = wrap(baseFactory.createSocket())
                override fun createSocket(host: String?, port: Int): java.net.Socket = wrap(baseFactory.createSocket(host, port))
                override fun createSocket(host: String?, port: Int, localHost: java.net.InetAddress?, localPort: Int): java.net.Socket = wrap(baseFactory.createSocket(host, port, localHost, localPort))
                override fun createSocket(host: java.net.InetAddress?, port: Int): java.net.Socket = wrap(baseFactory.createSocket(host, port))
                override fun createSocket(address: java.net.InetAddress?, port: Int, localAddress: java.net.InetAddress?, localPort: Int): java.net.Socket = wrap(baseFactory.createSocket(address, port, localAddress, localPort))
                override fun createSocket(s: java.net.Socket?, host: String?, port: Int, autoClose: Boolean): java.net.Socket = wrap(baseFactory.createSocket(s, host, port, autoClose))
            }
            conn.sslSocketFactory = sslFactory
        }
    }

    fun openConnection(url: String, connectMs: Int, readMs: Int, headers: Map<String, String> = emptyMap()): java.net.HttpURLConnection {
        val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
        if (conn is javax.net.ssl.HttpsURLConnection) enableModernTls(conn)
        conn.connectTimeout = connectMs.coerceIn(2000, 120000)
        conn.readTimeout = readMs.coerceIn(2000, 180000)
        for ((k, v) in headers) runCatching { conn.setRequestProperty(k, v) }
        return conn
    }

    fun b64UrlDecode(text: String): ByteArray {
        var s = text.replace('-', '+').replace('_', '/')
        while (s.length % 4 != 0) s += "="
        return b64Decode(s)
    }

    fun atomicMove(tmp: File, target: File) {
        try {
            java.nio.file.Files.move(tmp.toPath(), target.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        } catch (_: Throwable) {
            try {
                java.nio.file.Files.move(tmp.toPath(), target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            } catch (_: Throwable) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            }
        }
    }
}

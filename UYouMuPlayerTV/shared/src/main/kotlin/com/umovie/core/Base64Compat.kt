package com.umovie.core

/** Base64 compatible with Android 4.0+ (no java.util.Base64 dependency on older Android). */
object Base64 {
    private const val FLAG_NO_WRAP = 2
    private const val FLAG_URL_SAFE = 8

    private val androidClass: Class<*>? by lazy {
        val cls = runCatching { Class.forName("android.util.Base64") }.getOrNull() ?: return@lazy null
        runCatching {
            val m = cls.getMethod("encodeToString", ByteArray::class.java, Int::class.javaPrimitiveType)
            if (m.invoke(null, byteArrayOf(65), FLAG_NO_WRAP) != "QQ") return@runCatching null
            cls
        }.getOrNull()
    }

    private val encodeMethod by lazy {
        androidClass?.getMethod("encodeToString", ByteArray::class.java, Int::class.javaPrimitiveType)
    }
    private val decodeStringMethod by lazy {
        androidClass?.getMethod("decode", String::class.java, Int::class.javaPrimitiveType)
    }

    private fun isRealAndroid(): Boolean = androidClass != null

    class Encoder internal constructor(private val urlSafe: Boolean, private val noPadding: Boolean) {
        fun withoutPadding(): Encoder = Encoder(urlSafe, true)
        fun encodeToString(bytes: ByteArray): String {
            if (isRealAndroid()) {
                val flags = FLAG_NO_WRAP or (if (urlSafe) FLAG_URL_SAFE else 0)
                val out = encodeMethod!!.invoke(null, bytes, flags) as String
                return if (noPadding) out.trimEnd('=') else out
            }
            return JvmBase64Fallback.encode(bytes, urlSafe, noPadding)
        }
    }

    class Decoder internal constructor(private val urlSafe: Boolean, private val mime: Boolean) {
        fun decode(input: String): ByteArray = decodeString(input)
        fun decode(input: ByteArray): ByteArray = decodeString(String(input, Charsets.ISO_8859_1))
        private fun decodeString(text: String): ByteArray {
            if (isRealAndroid()) {
                val flags = if (urlSafe) FLAG_URL_SAFE else 0
                return decodeStringMethod!!.invoke(null, text, flags) as ByteArray
            }
            return JvmBase64Fallback.decode(text, urlSafe, mime)
        }
    }

    fun getEncoder(): Encoder = Encoder(false, false)
    fun getUrlEncoder(): Encoder = Encoder(true, false)
    fun getDecoder(): Decoder = Decoder(false, false)
    fun getUrlDecoder(): Decoder = Decoder(true, false)
    fun getMimeDecoder(): Decoder = Decoder(false, true)
}

/** Isolated so Android 4 Dalvik never loads java.util.Base64 references. */
private object JvmBase64Fallback {
    fun encode(bytes: ByteArray, urlSafe: Boolean, noPadding: Boolean): String {
        val enc = if (urlSafe) java.util.Base64.getUrlEncoder() else java.util.Base64.getEncoder()
        return (if (noPadding) enc.withoutPadding() else enc).encodeToString(bytes)
    }
    fun decode(text: String, urlSafe: Boolean, mime: Boolean): ByteArray {
        return when {
            urlSafe -> java.util.Base64.getUrlDecoder().decode(text)
            mime -> java.util.Base64.getMimeDecoder().decode(text)
            else -> java.util.Base64.getMimeDecoder().decode(text)
        }
    }
}

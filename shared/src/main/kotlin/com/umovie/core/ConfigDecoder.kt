package com.umovie.core

import com.github.avbox.osc.util.AES
import com.github.avbox.osc.util.AppLog
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

object ConfigDecoder {
    private val PACKED_MARKER = Regex("[A-Za-z0-9]{8}\\*\\*")
    private val WHITESPACE = Regex("\\s+")

    fun decode(text: String): String {
        val trimmed = text.trim().trimStart('\uFEFF')
        val unpacked = unpackPacked(trimmed)
        return trimJson(unpacked)
    }

    fun unpackPacked(text: String): String {
        if (text.trimStart('\uFEFF', ' ', '\t', '\r', '\n').startsWith("{")) return text
        decodeImageCarrier(text)?.let { return it }
        decodeCipherCarrier(text)?.let { return it }
        return text
    }

    private fun decodeImageCarrier(text: String): String? {
        val marker = PACKED_MARKER.find(text) ?: return null
        return try {
            val payload = text.substring(marker.range.last + 1)
            String(Base64.getMimeDecoder().decode(payload), Charsets.UTF_8)
        } catch (th: Throwable) {
            AppLog.e("ConfigDecoder", "packed config decode failed", th)
            null
        }
    }

    private fun decodeCipherCarrier(text: String): String? {
        val content = WHITESPACE.replace(text, "")
        if (!content.startsWith("2423")) return null
        val dataMark = content.indexOf("2324")
        if (dataMark < 0 || content.length <= 26) return null
        return try {
            val data = content.substring(dataMark + 4, content.length - 26)
            val raw = String(AES.toBytes(content), Charsets.ISO_8859_1)
            val keyStart = raw.indexOf("\$#")
            val keyEnd = raw.indexOf("#\$")
            if (keyStart < 0 || keyEnd <= keyStart) return null
            val key = AES.rightPadding(raw.substring(keyStart + 2, keyEnd), "0", 16)
            val iv = AES.rightPadding(raw.substring(raw.length - 13), "0", 16)
            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                SecretKeySpec(key.toByteArray(Charsets.UTF_8), "AES"),
                IvParameterSpec(iv.toByteArray(Charsets.UTF_8)),
            )
            String(cipher.doFinal(AES.toBytes(data)), Charsets.UTF_8)
        } catch (th: Throwable) {
            AppLog.e("ConfigDecoder", "encrypted config decode failed", th)
            null
        }
    }

    /** Strip // and * comments outside strings and return the outer JSON object/array substring. */
    fun trimJson(raw: String): String {
        val s = raw.trim().trimStart('\uFEFF')
        val sb = StringBuilder(s.length)
        var inStr = false
        var quote = '\u0000'
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (inStr) {
                sb.append(c)
                if (c == '\\' && i + 1 < s.length) { sb.append(s[i + 1]); i += 2; continue }
                if (c == quote) inStr = false
                i++
                continue
            }
            if (c == '"' || c == '\'') { inStr = true; quote = c; sb.append(c); i++; continue }
            if (c == '/' && i + 1 < s.length && s[i + 1] == '/') {
                while (i < s.length && s[i] != '\n') i++
                continue
            }
            if (c == '/' && i + 1 < s.length && s[i + 1] == '*') {
                i += 2
                while (i + 1 < s.length && !(s[i] == '*' && s[i + 1] == '/')) i++
                i += 2
                continue
            }
            sb.append(c)
            i++
        }
        val out = sb.toString().trim()
        val objIdx = out.indexOf('{')
        val arrIdx = out.indexOf('[')
        val start = when {
            objIdx >= 0 && arrIdx >= 0 -> minOf(objIdx, arrIdx)
            objIdx >= 0 -> objIdx
            arrIdx >= 0 -> arrIdx
            else -> -1
        }
        if (start < 0) return out
        val open = out[start]
        val close = if (open == '{') '}' else ']'
        var depth = 0
        var q = false
        var qc = '\u0000'
        for (j in start until out.length) {
            val ch = out[j]
            if (q) {
                if (ch == '\\') { /* handled by loop skip below */ }
            }
            if (q) {
                if (ch == qc) q = false
                continue
            }
            if (ch == '"' || ch == '\'') { q = true; qc = ch; continue }
            if (ch == open) depth++
            else if (ch == close) {
                depth--
                if (depth == 0) return out.substring(start, j + 1)
            }
        }
        return out
    }
}

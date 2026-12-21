package com.umovie.core

import java.text.Normalizer
import java.util.Locale

internal object ModuleExportNames {
    private val reserved = Regex("(?i)^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\\$|CONOUT\\$)$")
    private val invalid = setOf('<', '>', ':', '"', '/', '\\', '|', '?', '*')
    private const val LIMIT = 120
    private fun fit(value: String, limit: Int): String {
        val result = StringBuilder(); var bytes = 0; var i = 0
        while (i < value.length) {
            val cp = value.codePointAt(i)
            val part = String(Character.toChars(cp))
            val n = part.toByteArray(Charsets.UTF_8).size
            if (bytes + n > limit) break
            result.append(part); bytes += n; i += Character.charCount(cp)
        }
        return result.toString().trim().trimEnd('.', ' ')
    }
    private fun base(title: String, fallback: String): String {
        val sanitized = Normalizer.normalize(title, Normalizer.Form.NFC).map {
            if (it in invalid || Character.isISOControl(it)) '_' else it
        }.joinToString("").trim().trimEnd('.', ' ')
        val name = sanitized.ifBlank { fallback }
        val safe = if (reserved.matches(name.substringBefore('.').trimEnd())) "_$name" else name
        return fit(safe, LIMIT).ifBlank { "视频源" }
    }
    fun allocate(titles: List<Pair<String, String>>): List<String> {
        val used = HashSet<String>()
        return titles.map { (title, id) ->
            val base = base(title, id); var name = base; var number = 2
            while (!used.add(name.lowercase(Locale.ROOT))) {
                val suffix = " ($number)"
                name = fit(base, LIMIT - suffix.length) + suffix; number++
            }
            name
        }
    }
}

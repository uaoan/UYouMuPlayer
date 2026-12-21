package com.umovie.core

import org.json.JSONObject

/**
 * Lenient reader for the hand-edited remote config hosted on object storage.
 * The strict parser used by org.json rejects harmless editing leftovers such as a
 * trailing comma before `}` or `]`; keep the sanitizer string-aware so commas and
 * brackets inside notice text and URLs are never touched.
 */
internal object RemoteConfigJson {
    fun parse(raw: String): JSONObject = JSONObject(sanitize(raw))

    internal fun sanitize(raw: String): String {
        val text = raw.trimStart('\uFEFF').trim()
        val out = StringBuilder(text.length)
        var inString = false
        var escaped = false
        var i = 0
        while (i < text.length) {
            val c = text[i]
            if (inString) {
                out.append(c)
                when {
                    escaped -> escaped = false
                    c == '\\' -> escaped = true
                    c == '"' -> inString = false
                }
                i++
                continue
            }
            when (c) {
                '"' -> {
                    inString = true
                    out.append(c)
                }
                ',' -> {
                    var j = i + 1
                    while (j < text.length && text[j].isWhitespace()) j++
                    if (j < text.length && (text[j] == '}' || text[j] == ']')) {
                        // Drop only a comma that directly precedes the closing token.
                        i++
                        continue
                    }
                    out.append(c)
                }
                else -> out.append(c)
            }
            i++
        }
        return out.toString()
    }
}
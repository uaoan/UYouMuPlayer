package com.umovie.core

/**
 * Rhino 1.8 语法兼容层。
 * Rhino 的 const/let 是函数级作用域：不支持 `for (const/let x of …)` 的词法声明迭代，
 * 且同一函数内兄弟块重复声明同名 const/let 会抛「重新声明常量」错误。
 * 站源模块普遍使用这些 ES6 写法，这里在代码层（跳过字符串/模板串/注释/正则）
 * 把 const/let 声明统一改写为 var —— 与 Rhino 实际的作用域语义最接近。
 */
object JsCompat {

    fun transform(src: String): String {
        val sb = StringBuilder(src.length)
        var i = 0
        val n = src.length
        while (i < n) {
            val c = src[i]
            if (c == '\'' || c == '"') {
                val end = skipString(src, i)
                sb.append(src, i, end); i = end; continue
            }
            if (c == '`') {
                val end = skipTemplate(src, i)
                sb.append(src, i, end); i = end; continue
            }
            if (c == '/' && i + 1 < n && src[i + 1] == '/') {
                var end = src.indexOf('\n', i); if (end < 0) end = n
                sb.append(src, i, end); i = end; continue
            }
            if (c == '/' && i + 1 < n && src[i + 1] == '*') {
                var end = src.indexOf("*/", i + 2); end = if (end < 0) n else end + 2
                sb.append(src, i, end); i = end; continue
            }
            if (c == '/' && regexAllowed(sb)) {
                val end = skipRegex(src, i)
                if (end > i) { sb.append(src, i, end); i = end; continue }
            }
            if ((c == 'c' && src.startsWith("const", i) && !isWord(at(src, i + 5))) ||
                (c == 'l' && src.startsWith("let", i) && !isWord(at(src, i + 3)))
            ) {
                val prev = if (i > 0) src[i - 1] else ' '
                if (!isWord(prev) && prev != '.') {
                    val kwLen = if (c == 'c') 5 else 3
                    var j = i + kwLen
                    while (j < n && src[j].isWhitespace()) j++
                    if (j < n && src[j] == ':') { sb.append(src, i, i + kwLen); i += kwLen; continue }
                    sb.append("var")
                    i += kwLen
                    continue
                }
            }
            sb.append(c); i++
        }
        return sb.toString()
    }

    private fun at(src: String, i: Int): Char = if (i < src.length) src[i] else ' '

    private fun isWord(c: Char): Boolean = c.isLetterOrDigit() || c == '_' || c == '$'

    /** 上一个有效字符决定 '/' 是否可能是正则开头 */
    private fun regexAllowed(sb: StringBuilder): Boolean {
        var i = sb.length - 1
        while (i >= 0 && sb[i].isWhitespace()) i--
        if (i < 0) return true
        val c = sb[i]
        return c in "(,=:[!&|?{};+-*%<>~^" || (c == 'n' && sb.endsWith("return"))
    }

    private fun skipString(src: String, start: Int): Int {
        val q = src[start]
        var i = start + 1
        while (i < src.length) {
            val c = src[i]
            if (c == '\\') { i += 2; continue }
            if (c == q) return i + 1
            if (c == '\n') return i
            i++
        }
        return src.length
    }

    private fun skipTemplate(src: String, start: Int): Int {
        var i = start + 1
        while (i < src.length) {
            val c = src[i]
            if (c == '\\') { i += 2; continue }
            if (c == '`') return i + 1
            if (c == '$' && i + 1 < src.length && src[i + 1] == '{') {
                i = skipBraces(src, i + 1)
                continue
            }
            i++
        }
        return src.length
    }

    private fun skipBraces(src: String, start: Int): Int {
        var depth = 0
        var i = start
        while (i < src.length) {
            val c = src[i]
            when {
                c == '\'' || c == '"' -> i = skipString(src, i)
                c == '`' -> i = skipTemplate(src, i)
                c == '{' -> { depth++; i++ }
                c == '}' -> { depth--; i++; if (depth == 0) return i }
                else -> i++
            }
        }
        return src.length
    }

    private fun skipRegex(src: String, start: Int): Int {
        var i = start + 1
        var inClass = false
        while (i < src.length) {
            val c = src[i]
            if (c == '\\') { i += 2; continue }
            if (c == '\n') return start
            if (c == '[') inClass = true
            else if (c == ']') inClass = false
            else if (c == '/' && !inClass) {
                i++
                while (i < src.length && isWord(src[i])) i++
                return i
            }
            i++
        }
        return start
    }
}
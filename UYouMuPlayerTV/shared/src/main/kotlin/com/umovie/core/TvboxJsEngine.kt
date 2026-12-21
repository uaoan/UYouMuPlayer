package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import org.jsoup.nodes.Element
import org.mozilla.javascript.BaseFunction
import org.mozilla.javascript.Context
import org.mozilla.javascript.NativeArray
import org.mozilla.javascript.Scriptable
import org.mozilla.javascript.ScriptableObject
import org.mozilla.javascript.Undefined
import org.mozilla.javascript.Wrapper
import java.io.File
import java.net.URLDecoder
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * TVBOX JS 爬虫引擎：使用 Rhino 在本地执行 drpy2 / live2vod 类 JS 爬虫。
 * 宿主提供 req / pdfh / pdfa / pd / local / print / log 等 CatVod JS 运行时接口。
 */
class TvboxJsEngine {
    private class Slot(
        val scope: Scriptable,
        val spider: Any,
        val drpy: Boolean,
        val legacy: Boolean,
        val extFile: String,
        val extText: String,
        val extUrl: String
    )

    private val slots = ConcurrentHashMap<String, Slot>()
    private val locals = ConcurrentHashMap<String, String>()

    fun call(p: JSONObject): JSONObject {
        val siteKey = p.optString("siteKey").trim().ifEmpty { "js" }
        val jsFile = p.optString("jsFile").trim()
        val coreFile = p.optString("coreFile").trim()
        val extFile = p.optString("extFile").trim()
        val extText = p.optString("extText")
        val extUrl = p.optString("extUrl").trim()
        val action = p.optString("action").trim().ifEmpty { "home" }
        val args = p.optJSONArray("args") ?: JSONArray()
        require(jsFile.isNotEmpty()) { "缺少 JS 引擎文件" }
        val jsPath = localPath(jsFile)
        val corePath = if (coreFile.isNotEmpty()) localPath(coreFile) else ""
        val cacheKey = siteKey + "|" + jsPath + "|" + corePath + "|" + extUrl
        var slot = slots[cacheKey]
        if (slot == null) {
            slot = synchronized(slots) {
                slots[cacheKey] ?: createSlot(siteKey, jsPath, corePath, extFile, extText, extUrl).also { slots[cacheKey] = it }
            }
        }
        synchronized(slot) {
            val cx = Context.enter()
            try {
                cx.languageVersion = Context.VERSION_ES6
                cx.optimizationLevel = -1
                val fn = getFunction(cx, slot.scope, slot.spider, action)
                    ?: throw RuntimeException("JS 爬虫未实现方法: $action")
                val jsArgs = arrayOfNulls<Any?>(args.length())
                for (i in 0 until args.length()) jsArgs[i] = toJsArg(cx, slot.scope, args.opt(i))
                val raw = fn.call(cx, slot.scope, slot.spider as? Scriptable ?: slot.scope, jsArgs)
                return normalizeResult(cx, slot.scope, action, raw)
            } catch (e: Throwable) {
                val msg = e.message ?: e.javaClass.simpleName
                throw RuntimeException("JS 爬虫执行失败: $msg")
            } finally {
                Context.exit()
            }
        }
    }

    private fun localPath(ref: String): String {
        val s = ref.trim()
        if (s.startsWith("file:")) return runCatching { File(java.net.URI(s.substringBefore('?').substringBefore('#'))).absolutePath }.getOrElse { s }
        return s
    }

    private fun createSlot(siteKey: String, jsPath: String, corePath: String, extFile: String, extText: String, extUrl: String): Slot {
        val jsFile = File(jsPath)
        require(jsFile.isFile) { "JS 引擎文件不存在: $jsPath" }
        val engineSrc = jsFile.readText(Charsets.UTF_8)
        val cx = Context.enter()
        try {
            cx.languageVersion = Context.VERSION_ES6
            cx.optimizationLevel = -1
            val scope = cx.initStandardObjects()
            installHost(cx, scope, siteKey)
            val isDrpy = engineSrc.contains("export default") || engineSrc.contains("drpy-core-lite") || engineSrc.contains("function DRPY")
            if (isDrpy) {
                if (corePath.isNotEmpty()) {
                    val coreFile = File(corePath)
                    require(coreFile.isFile) { "JS 依赖文件不存在: $corePath" }
                    val coreSrc = transformCoreExport(coreFile.readText(Charsets.UTF_8))
                    cx.evaluateString(scope, coreSrc, "drpy-core.js", 1, null)
                }
                val transformed = transformDrpyEngine(engineSrc)
                cx.evaluateString(scope, transformed, "drpy-engine.js", 1, null)
                val drpy = scope.get("__DRPY", scope)
                if (drpy == null || drpy === Scriptable.NOT_FOUND || drpy === Undefined.instance) throw RuntimeException("JS 引擎未导出 DRPY")
                val initFn = getFunction(cx, scope, drpy, "init")
                val q = extUrl.substringAfter('?', "")
                fun normalizeFileUri(raw: String): String {
                    if (!raw.startsWith("file:")) return raw
                    val plain = raw.substringBefore('?').substringBefore('#')
                    if (plain.startsWith("file:///")) return plain
                    return "file:///" + plain.removePrefix("file:").trimStart('/')
                }
                val extArg = when {
                    extFile.startsWith("file:") -> normalizeFileUri(extFile) + if (q.isNotEmpty()) "?" + q else ""
                    extFile.startsWith("http") -> extFile + if (q.isNotEmpty()) "?" + q else ""
                    extFile.isNotEmpty() && File(extFile).isFile -> {
                        val plain = File(extFile).absoluteFile.toURI().toString().let {
                            if (it.startsWith("file:///")) it else "file:///" + it.removePrefix("file:").trimStart('/')
                        }
                        plain + if (q.isNotEmpty()) "?" + q else ""
                    }
                    extText.isNotBlank() -> extText
                    else -> extFile
                }
                if (initFn != null) initFn.call(cx, scope, drpy as? Scriptable ?: scope, arrayOf(extArg))
                return Slot(scope, drpy, true, false, extFile, extText, extUrl)
            }
            cx.evaluateString(scope, applyRhinoCompat(engineSrc), "js-engine.js", 1, null)
            var spider = scope.get("__JS_SPIDER__", scope)
            if (spider == null || spider === Scriptable.NOT_FOUND || spider === Undefined.instance) {
                // Some JS spiders export a default object or global functions directly.
                spider = scope.get("__JS_SPIDER", scope)
            }
            if (spider == null || spider === Scriptable.NOT_FOUND || spider === Undefined.instance) {
                throw RuntimeException("JS 引擎未提供 __JS_SPIDER__")
            }
            val initFn = getFunction(cx, scope, spider, "init")
            if (initFn != null) {
                val extArg = if (extText.isNotBlank()) extText else extFile
                initFn.call(cx, scope, spider as? Scriptable ?: scope, arrayOf(extArg))
            }
            return Slot(scope, spider, false, true, extFile, extText, extUrl)
        } finally {
            Context.exit()
        }
    }

    private fun getFunction(cx: Context, scope: Scriptable, obj: Any?, name: String): org.mozilla.javascript.Function? {
        if (obj is Scriptable) {
            val v = ScriptableObject.getProperty(obj, name)
            if (v is org.mozilla.javascript.Function) return v
        }
        return null
    }

    private fun toJsArg(cx: Context, scope: Scriptable, v: Any?): Any? {
        return when (v) {
            null, JSONObject.NULL -> null
            is JSONObject, is JSONArray -> cx.evaluateString(scope, v.toString(), "arg", 1, null)
            else -> v
        }
    }

    private fun normalizeResult(cx: Context, scope: Scriptable, action: String, raw: Any?): JSONObject {
        var value = raw
        if (value is Wrapper) value = value.unwrap()
        if (value == null || value === Undefined.instance) return JSONObject()
        if (value is CharSequence) {
            val text = value.toString().trim()
            if (text.isEmpty() || text == "null" || text == "undefined") return JSONObject()
            return try {
                when {
                    text.startsWith("{") -> JSONObject(text)
                    text.startsWith("[") -> JSONObject().put("list", JSONArray(text))
                    else -> JSONObject().put("url", text)
                }
            } catch (e: Throwable) {
                JSONObject().put("url", text)
            }
        }
        val converted = toJson(value)
        return when (converted) {
            is JSONObject -> converted
            is JSONArray -> JSONObject().put("list", converted)
            else -> JSONObject().put("value", converted)
        }
    }

    private fun toJson(v: Any?): Any? {
        if (v is Wrapper) return toJson(v.unwrap())
        return when (v) {
            null, Undefined.instance -> JSONObject.NULL
            is String, is Number, is Boolean -> v
            is NativeArray -> {
                val arr = JSONArray()
                val len = v.length
                for (i in 0 until len) arr.put(toJson(v.get(i.toInt(), v)))
                arr
            }
            is Scriptable -> {
                val obj = JSONObject()
                for (id in v.ids) {
                    val key = id.toString()
                    val pv = try { v.get(key, v) } catch (_: Throwable) { continue }
                    if (pv is org.mozilla.javascript.Function) continue
                    obj.put(key, toJson(pv))
                }
                obj
            }
            else -> v.toString()
        }
    }

    private fun Scriptable.ids(): Array<Any> = getIds()

    private fun installHost(cx: Context, scope: Scriptable, siteKey: String) {
        val logTail = StringBuilder()
        fun logMsg(args: Array<out Any?>?) {
            val s = (args ?: emptyArray()).joinToString(" ") { Context.toString(it) }
            if (logTail.length > 4000) logTail.delete(0, logTail.length - 2000)
            logTail.append(s).append('\n')
            if (System.getenv("UMOVIE_JS_DEBUG") == "1") System.err.println("[JSLOG] $s")
        }
        fun put(name: String, fn: BaseFunction) { ScriptableObject.putProperty(scope, name, fn) }

        put("print", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? { logMsg(args); return Undefined.instance }
            override fun getFunctionName(): String = "print"
        })
        put("log", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? { logMsg(args); return Undefined.instance }
            override fun getFunctionName(): String = "log"
        })
        // console.*
        val console = cx.newObject(scope)
        for (name in listOf("log", "info", "warn", "error", "debug")) {
            val f = object : BaseFunction() {
                override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? { logMsg(args); return Undefined.instance }
                override fun getFunctionName(): String = "console.$name"
            }
            ScriptableObject.putProperty(console, name, f)
        }
        ScriptableObject.putProperty(scope, "console", console)

        put("req", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val url = args?.getOrNull(0)?.let { Context.toString(it) } ?: ""
                val opt = args?.getOrNull(1) as? Scriptable
                return hostReq(cx, scope, url, opt)
            }
            override fun getFunctionName(): String = "req"
        })
        ScriptableObject.putProperty(scope, "request", scope.get("req", scope))

        put("atob", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val s = Context.toString(args?.getOrNull(0) ?: "").trim()
                return try {
                    String(Base64.getDecoder().decode(s), Charsets.ISO_8859_1)
                } catch (e: Exception) {
                    val clean = s.replace(Regex("[^A-Za-z0-9+/=]"), "")
                    val padded = clean + "=".repeat((4 - clean.length % 4) % 4)
                    runCatching { String(Base64.getDecoder().decode(padded), Charsets.ISO_8859_1) }.getOrDefault("")
                }
            }
            override fun getFunctionName(): String = "atob"
        })
        put("btoa", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val s = Context.toString(args?.getOrNull(0) ?: "")
                return Base64.getEncoder().encodeToString(s.toByteArray(Charsets.ISO_8859_1))
            }
            override fun getFunctionName(): String = "btoa"
        })

        val local = cx.newObject(scope)
        fun putLocal(name: String, f: BaseFunction) { ScriptableObject.putProperty(local, name, f) }
        putLocal("get", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val k = Context.toString(args?.getOrNull(0) ?: "") + "\u0000" + Context.toString(args?.getOrNull(1) ?: "")
                return locals[k] ?: Undefined.instance
            }
        })
        putLocal("set", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val k = Context.toString(args?.getOrNull(0) ?: "") + "\u0000" + Context.toString(args?.getOrNull(1) ?: "")
                locals[k] = Context.toString(args?.getOrNull(2) ?: "")
                return Undefined.instance
            }
        })
        putLocal("delete", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val k = Context.toString(args?.getOrNull(0) ?: "") + "\u0000" + Context.toString(args?.getOrNull(1) ?: "")
                locals.remove(k)
                return Undefined.instance
            }
        })
        ScriptableObject.putProperty(scope, "local", local)

        val getProxy = object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? = "http://127.0.0.1:9978/proxy?do=js"
            override fun getFunctionName(): String = "getProxy"
        }
        put("getProxy", getProxy)
        put("getProxyUrl", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? = "http://127.0.0.1:9978/proxy?do=js"
            override fun getFunctionName(): String = "getProxyUrl"
        })
        put("joinUrl", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val from = Context.toString(args?.getOrNull(0) ?: "").trim()
                val to = Context.toString(args?.getOrNull(1) ?: "").trim()
                if (to.isEmpty()) return from
                if (to.startsWith("http://") || to.startsWith("https://") || to.startsWith("data:") ||
                    to.startsWith("magnet:") || to.startsWith("thunder:") || to.startsWith("ftp:")) return to
                if (from.isEmpty()) return to
                return try {
                    val base = java.net.URI(if (from.endsWith("/")) from else from + "/")
                    base.resolve(to).toString()
                } catch (_: Throwable) {
                    try { java.net.URL(java.net.URL(if (from.endsWith("/")) from else from + "/"), to).toString() } catch (_: Throwable) { to }
                }
            }
            override fun getFunctionName(): String = "joinUrl"
        })

        put("pdfh", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? =
                pdfh(Context.toString(args?.getOrNull(0) ?: ""), Context.toString(args?.getOrNull(1) ?: ""))
            override fun getFunctionName(): String = "pdfh"
        })
        put("pdfa", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val list = pdfa(Context.toString(args?.getOrNull(0) ?: ""), Context.toString(args?.getOrNull(1) ?: ""))
                val arr = cx.newArray(scope, list.size)
                list.forEachIndexed { i, s -> ScriptableObject.putProperty(arr, i, s) }
                return arr
            }
            override fun getFunctionName(): String = "pdfa"
        })
        put("pd", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? =
                pdfh(Context.toString(args?.getOrNull(0) ?: ""), Context.toString(args?.getOrNull(1) ?: ""))
            override fun getFunctionName(): String = "pd"
        })
        put("pdfl", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? {
                val html = Context.toString(args?.getOrNull(0) ?: "")
                val rule = Context.toString(args?.getOrNull(1) ?: "")
                val listText = Context.toString(args?.getOrNull(2) ?: "").ifBlank { "body&&Text" }
                val listUrl = Context.toString(args?.getOrNull(3) ?: "").ifBlank { "a&&href" }
                val base = Context.toString(args?.getOrNull(4) ?: "")
                val items = selectElements(html, rule)
                val arr = cx.newArray(scope, items.size)
                items.forEachIndexed { i, el ->
                    val one = el.outerHtml()
                    val name = pdfh(one, listText).trim()
                    var link = pdfh(one, listUrl).trim()
                    if (link.isNotEmpty() && base.isNotEmpty() &&
                        !link.startsWith("http://") && !link.startsWith("https://") &&
                        !link.startsWith("magnet:") && !link.startsWith("thunder:")
                    ) link = joinUrl(base, link)
                    ScriptableObject.putProperty(arr, i, name + "$" + link)
                }
                return arr
            }
            override fun getFunctionName(): String = "pdfl"
        })

        // globalThis + TextEncoder/TextDecoder minimal helpers
        ScriptableObject.putProperty(scope, "globalThis", scope)
        ScriptableObject.putProperty(scope, "self", scope)
        ScriptableObject.putProperty(scope, "setTimeout", object : BaseFunction() {
            override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable?, args: Array<out Any?>?): Any? = 0
        })
        ScriptableObject.putProperty(scope, "siteKey", siteKey)
    }

    private fun jsStr(obj: Scriptable?, key: String): String? {
        if (obj == null) return null
        val v = try { ScriptableObject.getProperty(obj, key) } catch (_: Throwable) { null }
        if (v == null || v === Scriptable.NOT_FOUND || v === Undefined.instance) return null
        return Context.toString(v)
    }

    private fun shouldSkip(key: String, obj: Scriptable?): Boolean {
        if (obj == null) return false
        val v = try { ScriptableObject.getProperty(obj, key) } catch (_: Throwable) { null }
        return v == null || v === Scriptable.NOT_FOUND || v === Undefined.instance
    }

    private fun hostReq(cx: Context, scope: Scriptable, rawUrl: String, opt: Scriptable?): Any {
        val url = rawUrl.trim()
        val result = cx.newObject(scope)
        val headersObj = cx.newObject(scope)
        ScriptableObject.putProperty(result, "headers", headersObj)
        if (url.startsWith("file:")) {
            val file = File(java.net.URI(url.substringBefore('?').substringBefore('#')))
            val text = if (file.isFile) file.readText(Charsets.UTF_8) else ""
            ScriptableObject.putProperty(result, "content", text)
            ScriptableObject.putProperty(result, "status", 200)
            ScriptableObject.putProperty(result, "statusCode", 200)
            return result
        }
        var method = (jsStr(opt, "method") ?: "GET").uppercase()
        val headers = LinkedHashMap<String, String>()
        val hObj = if (opt != null) try { ScriptableObject.getProperty(opt, "headers") } catch (_: Throwable) { null } else null
        if (hObj is Scriptable) {
            for (id in hObj.ids) {
                val k = id.toString()
                val v = try { ScriptableObject.getProperty(hObj, k) } catch (_: Throwable) { null }
                if (v != null && v !== Scriptable.NOT_FOUND && v !== Undefined.instance) headers[k] = Context.toString(v)
            }
        }
        var reqUrl = url
        val paramsObj = if (opt != null) try { ScriptableObject.getProperty(opt, "params") } catch (_: Throwable) { null } else null
        if (paramsObj is Scriptable && paramsObj !is CharSequence) {
            val pairs = ArrayList<String>()
            for (id in paramsObj.ids) {
                val k = id.toString()
                val v = try { ScriptableObject.getProperty(paramsObj, k) } catch (_: Throwable) { null }
                if (v != null && v !== Scriptable.NOT_FOUND && v !== Undefined.instance) pairs.add(k + "=" + java.net.URLEncoder.encode(Context.toString(v), "UTF-8"))
            }
            if (pairs.isNotEmpty()) reqUrl += (if (reqUrl.contains('?')) "&" else "?") + pairs.joinToString("&")
        }
        var bodyVal = if (opt != null) try { ScriptableObject.getProperty(opt, "body") } catch (_: Throwable) { null } else null
        if (bodyVal == null || bodyVal === Scriptable.NOT_FOUND || bodyVal === Undefined.instance) {
            bodyVal = if (opt != null) try { ScriptableObject.getProperty(opt, "data") } catch (_: Throwable) { null } else null
        }
        var bodyBytes: ByteArray? = null
        if (bodyVal != null && bodyVal !== Scriptable.NOT_FOUND && bodyVal !== Undefined.instance && bodyVal != null) {
            if (bodyVal is CharSequence) {
                bodyBytes = bodyVal.toString().toByteArray(Charsets.UTF_8)
            } else if (bodyVal is Scriptable) {
                val json = toJson(bodyVal)
                bodyBytes = (if (json is JSONObject || json is JSONArray) json.toString() else Context.toString(bodyVal)).toByteArray(Charsets.UTF_8)
                if (headers.keys.none { it.equals("Content-Type", true) }) headers["Content-Type"] = "application/json; charset=utf-8"
            } else {
                bodyBytes = Context.toString(bodyVal).toByteArray(Charsets.UTF_8)
            }
            if (opt != null && jsStr(opt, "method") == null) method = "POST"
        }
        if (opt != null) {
            val hb = try { ScriptableObject.getProperty(opt, "headers") } catch (_: Throwable) { null }
            val ct = headers.entries.firstOrNull { it.key.equals("Content-Type", true) }?.value
            if (ct != null && method == "GET" && bodyBytes != null) method = "POST"
        }
        val timeout = (jsStr(opt, "timeout")?.toLongOrNull() ?: 30000L).coerceIn(5000L, 90000L)
        return try {
            val r = Http.request(method, reqUrl, headers, bodyBytes, timeout, true, 32L * 1024 * 1024)
            val text = Http.decodeText(r)
            if (System.getenv("UMOVIE_JS_DEBUG") == "1") System.err.println("[JSREQ] $method $reqUrl -> ${r.status} len=${text.length}")
            ScriptableObject.putProperty(result, "content", text)
            ScriptableObject.putProperty(result, "status", r.status)
            ScriptableObject.putProperty(result, "statusCode", r.status)
            for ((hk, hv) in r.headers) {
                val arr = cx.newArray(scope, hv.size)
                hv.forEachIndexed { i, s -> ScriptableObject.putProperty(arr, i, s) }
                ScriptableObject.putProperty(headersObj, hk, arr)
            }
            result
        } catch (e: Throwable) {
            ScriptableObject.putProperty(result, "content", "")
            ScriptableObject.putProperty(result, "status", 0)
            ScriptableObject.putProperty(result, "statusCode", 0)
            ScriptableObject.putProperty(result, "error", e.message ?: e.javaClass.simpleName)
            result
        }
    }

    private fun joinUrl(from: String, to: String): String {
        val f = from.trim()
        val t = to.trim()
        if (t.isEmpty()) return f
        if (t.startsWith("http://") || t.startsWith("https://") || t.startsWith("data:") ||
            t.startsWith("magnet:") || t.startsWith("thunder:") || t.startsWith("ftp:")
        ) return t
        if (f.isEmpty()) return t
        return try {
            val base = java.net.URI(if (f.endsWith("/")) f else f + "/")
            base.resolve(t).toString()
        } catch (_: Throwable) {
            try { java.net.URL(java.net.URL(if (f.endsWith("/")) f else f + "/"), t).toString() } catch (_: Throwable) { t }
        }
    }

    private fun pdfa(html: String, ruleRaw: String): List<String> {
        val rule = ruleRaw.trim()
        if (html.isBlank() || rule.isEmpty()) return emptyList()
        if (rule.contains("&&")) {
            return selectElements(html, rule.substringBefore("&&")).mapNotNull { el ->
                val attr = rule.substringAfter("&&").trim()
                attrValue(el, attr)
            }
        }
        return selectElements(html, rule).map { it.outerHtml() }
    }

    private fun pdfh(html: String, ruleRaw: String): String {
        val rule = ruleRaw.trim()
        if (html.isBlank() || rule.isEmpty()) return ""
        // Try alternatives separated by || first.
        val alts = rule.split("||").map { it.trim() }.filter { it.isNotEmpty() }
        for (alt in alts) {
            val parts = alt.split(";").map { it.trim() }.filter { it.isNotEmpty() }
            var cur = html
            var last = ""
            var ok = true
            for ((pi, part) in parts.withIndex()) {
                val els = selectElements(cur, part.substringBefore("&&"))
                if (els.isEmpty()) { ok = false; break }
                val attr = if (part.contains("&&")) part.substringAfter("&&").trim() else "Text"
                if (pi < parts.size - 1) {
                    cur = els.first().outerHtml()
                } else {
                    last = attrValue(els.first(), attr) ?: ""
                }
            }
            if (ok && last.isNotEmpty()) return last
        }
        return ""
    }

    private fun attrValue(el: Element, attr: String): String? {
        val a = attr.trim()
        return when {
            a.isEmpty() || a.equals("Text", true) || a == "text" -> el.text().trim()
            a.equals("Html", true) || a == "html" -> el.html()
            else -> el.attr(a).takeIf { it.isNotEmpty() }
        }
    }

    private fun selectElements(html: String, selectorRaw: String): List<Element> {
        var selector = selectorRaw.trim()
        if (selector.isEmpty()) return emptyList()
        val doc = Jsoup.parse(html)
        val native = runCatching { doc.select(selector) }.getOrNull()
        if (native != null) return native.toList()
        // Fallback: strip jQuery-only positional pseudo selectors and apply manually.
        val tokens = ArrayList<Pair<String, Int?>>()
        val rx = Regex(""":(eq|lt|gt)\(\s*(-?\d+)\s*\)|:(first|last)""")
        selector = rx.replace(selector) { m ->
            val op = m.groupValues[1].ifEmpty { m.groupValues[3] }
            val n = m.groupValues[2].toIntOrNull()
            tokens.add(op to n)
            ""
        }
        var els = try {
            if (selector.isBlank()) doc.body().children().toList().ifEmpty { listOf(doc.body()) } else doc.select(selector).toList()
        } catch (_: Throwable) {
            return emptyList()
        }
        for ((op, n) in tokens) {
            els = when (op) {
                "first" -> els.take(1)
                "last" -> els.takeLast(1)
                "eq" -> { val idx = n ?: 0; val i = if (idx < 0) els.size + idx else idx; if (i in els.indices) listOf(els[i]) else emptyList() }
                "lt" -> { val idx = n ?: 0; els.filterIndexed { i, _ -> i < idx } }
                "gt" -> { val idx = n ?: 0; els.filterIndexed { i, _ -> i > idx } }
                else -> els
            }
        }
        return els
    }

    private fun transformCoreExport(src: String): String {
        val idx = src.lastIndexOf("export{")
        if (idx < 0) return src
        val end = src.indexOf('}', idx)
        if (end < 0) return src
        val inner = src.substring(idx + "export{".length, end)
        val asRx = Regex("\\s+as\\s+")
        val props = inner.split(',').mapNotNull { raw ->
            val t = raw.trim()
            if (t.isEmpty()) null else {
                val m = asRx.find(t)
                if (m != null) {
                    val local = t.substring(0, m.range.first).trim()
                    val exported = t.substring(m.range.last + 1).trim()
                    "$exported:$local"
                } else "$t:$t"
            }
        }.joinToString(",")
        return src.substring(0, idx) + "globalThis.__drpyCore={" + props + "};" + src.substring(end + 1)
    }

    private fun transformDrpyEngine(src: String): String {
        var s = src
        val importRx = Regex("""import\s*\{([^}]*)\}\s*from\s*["'][^"']+["']\s*;?""")
        s = importRx.replace(s) { m ->
            val asRx = Regex("\\s+as\\s+")
            val decls = m.groupValues[1].split(',').mapNotNull { raw ->
                val t = raw.trim()
                if (t.isEmpty()) null else {
                    val a = asRx.find(t)
                    if (a != null) {
                        val orig = t.substring(0, a.range.first).trim()
                        val alias = t.substring(a.range.last + 1).trim()
                        "$alias=globalThis.__drpyCore.$orig"
                    } else "$t=globalThis.__drpyCore.$t"
                }
            }.joinToString(",")
            "var $decls;"
        }
        val idx = s.lastIndexOf("export default")
        if (idx >= 0) s = s.substring(0, idx) + "globalThis.__DRPY =" + s.substring(idx + "export default".length)
        // Live JS runtime safety shims.
        val prelude = "if(typeof globalThis==='undefined'){var globalThis=this;}\n"
        return prelude + applyRhinoCompat(s)
    }

    private fun applyRhinoCompat(src: String): String {
        var s = src
        // Rhino 1.8 ES6 parser does not support for-of at all.
        var ofSeq = 0
        s = Regex("""for\s*\(\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s+of\s+([^\n]+)\)\s*\{""").replace(s) { m ->
            val n = ofSeq++
            val arrVar = "__umvOf${n}"
            val idxVar = "__umvOi${n}"
            "for (var $arrVar=(${m.groupValues[2].trim()}), $idxVar=0; $idxVar < $arrVar.length; $idxVar++) { var ${m.groupValues[1]} = $arrVar[$idxVar];"
        }
        // Rhino 1.8 ES6 parser does not accept const/let in for-in heads and treats
        // block-level const as function-scoped (redeclaration error in drpy2).
        s = Regex("""for\s*\(\s*(?:const|let)\s+([A-Za-z_$][\w$]*)\s+in\b""").replace(s) { m ->
            "for (var ${m.groupValues[1]} in"
        }
        s = Regex("""\b(?:const|let)\s+""").replace(s) { "var " }
        return s
    }
}
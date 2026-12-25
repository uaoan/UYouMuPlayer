package com.umovie.core

import android.content.Context
import com.github.avbox.osc.util.AppContextHolder
import com.github.catvod.crawler.Spider
import com.github.catvod.crawler.SpiderNull
import com.github.catvod.crawler.SpiderReaper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.URL
import java.net.URLDecoder
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * TVBox spider engine backed 1:1 by AVBox JarLoader / JsLoader / SpiderApi / Proxy / RemoteServer.
 */
class TvboxSpiderEngine(private val dir: File) {
    @Volatile
    var context: Any? = null
        set(value) {
            field = value
            (value as? Context)?.let { ctx ->
                AppContextHolder.install(ctx)
                runCatching { SpiderEngineBridge.ensureReady(ctx) }
            }
        }

    @Volatile
    var jarClassLoader: ((File) -> ClassLoader)? = null
        set(value) {
            field = value
            SpiderEngineBridge.jarClassLoaderFactory = value
        }

    private val exec = Executors.newCachedThreadPool { r -> Thread(r, "tvbox-avbox-engine").apply { isDaemon = true } }

    /**
     * Runs a blocking spider call on an isolated daemon thread and bounds wall-clock wait.
     * Plugin WangPan/GoProxy code uses SystemClock.sleep (which ignores Thread.interrupt), so the
     * outer caller thread must NEVER block past the budget even if the inner loop keeps sleeping.
     */
    private fun boundedCall(timeoutMs: Long, block: () -> Any?): Any? {
        val pool = Executors.newSingleThreadExecutor { r -> Thread(r, "tvbox-bounded-" + System.currentTimeMillis()).apply { isDaemon = true } }
        val future = pool.submit(Callable { block() })
        return try {
            future.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (e: java.util.concurrent.TimeoutException) {
            runCatching { future.cancel(true) }
            throw java.util.concurrent.TimeoutException("子任务超时")
        } catch (e: java.util.concurrent.ExecutionException) {
            val c = e.cause ?: e
            runCatching { android.util.Log.e("TvboxSpiderEngine", "boundedCall failed", c) }
            val msg = describeThrowableChain(c)
            throw IllegalStateException(msg, c)
        } finally {
            pool.shutdownNow()
        }
    }

        companion object {
            val pluginJarLocks = java.util.concurrent.ConcurrentHashMap<String, Any>()
        }

    fun clear() {
        runCatching { SpiderEngines.jarLoader.clear() }
        runCatching { SpiderEngines.jsLoader.clear() }
    }

    private fun requireAndroidContext(): Context {
        val c = (context as? Context) ?: AppContextHolder.context()
        require(c != null) { "TVBox Android Context 未初始化" }
        AppContextHolder.install(c)
        SpiderEngineBridge.ensureReady(c)
        return c
    }

    fun call(p: JSONObject): Any {
        val api = p.optString("api").trim()
        require(api.isNotEmpty()) { "缺少爬虫 API" }
        val extRaw = p.opt("ext")
        val ext = when (extRaw) {
            null, JSONObject.NULL -> ""
            is String -> extRaw
            else -> extRaw.toString()
        }
        val siteKey = p.optString("siteKey").trim().ifEmpty { p.optString("key").trim().ifEmpty { api } }
        val kind = p.optString("kind", p.optString("typeHint")).lowercase()
        val rootSpider = p.optString("spider").ifBlank { p.optString("rootSpider") }.trim()
        var jarUrl = p.optString("jarUrl").ifBlank { p.optString("jar") }.trim()
        // Prefer remote URL with ;md5; semantics over locally cached file:// path
        if ((jarUrl.startsWith("file://") || (jarUrl.startsWith("/") && File(jarUrl).exists())) && rootSpider.isNotEmpty()) {
            jarUrl = rootSpider
        } else if (jarUrl.isBlank()) {
            jarUrl = rootSpider
        }
        if (jarUrl.startsWith("file://")) {
            jarUrl = try { File(URL(jarUrl).toURI()).absolutePath } catch (t: Throwable) { jarUrl.removePrefix("file://") }
        }
        val isJs = kind == "js" || api.endsWith(".js", ignoreCase = true) || api.contains(".js?")
        val action = p.optString("action")
        val args = p.optJSONArray("args") ?: JSONArray()
        val timeout = p.optLong("timeoutMs", 60000L).coerceIn(5000L, 150000L)
        val type = p.optInt("type", 3)

        // Extract site header map if provided
        val siteHeaders = HashMap<String, String>()
        val hObj = p.optJSONObject("header") ?: p.optJSONObject("headers")
        if (hObj != null) for (k in hObj.keys()) siteHeaders[k] = hObj.optString(k)

        val task = Callable<Any?> {
            requireAndroidContext()
            if (isJs) {
                SpiderEngineBridge.ensureQuickJs()
                SpiderEngines.jsLoader.getSpider(siteKey, api, ext, if (jarUrl.endsWith(".jar") || jarUrl.contains(".jar?") || jarUrl.contains(";md5;")) jarUrl else null)
            } else SpiderEngines.jarLoader.getSpider(siteKey, api, ext, jarUrl)
        }

        val spider: Spider
        val loadFuture = exec.submit(task)
        try {
            val loaded = loadFuture.get(timeout, TimeUnit.MILLISECONDS)
            require(loaded is Spider && loaded !is SpiderNull) { "TVBox 插件未加载成功: " + (if (isJs) api else jarUrl) + (SpiderEngines.jarLoader.lastLoadError.let { if (it.isNotEmpty()) " | $it" else "" }) }
            spider = loaded
        } catch (e: java.util.concurrent.TimeoutException) {
            runCatching { loadFuture.cancel(true) }
            throw IllegalStateException("TVBox 插件加载超时（" + api + "）")
        } catch (e: java.util.concurrent.ExecutionException) {
            val c = e.cause ?: e
            throw IllegalStateException("TVBox 插件加载失败: " + (c.message ?: c.javaClass.simpleName))
        }

        // Register in local proxy router so http://127.0.0.1:<port>/proxy?do=...&siteKey=... routes back to this source
        val effectiveJar = jarUrl
        TvboxProxyRouter.register(
            TvboxProxyRouter.SiteInfo(
                key = siteKey,
                name = p.optString("siteName", siteKey),
                api = api,
                ext = ext,
                type = if (isJs) 3 else type,
                jar = effectiveJar,
                headers = siteHeaders,
            )
        )
        if (action == "play" || action == "detail") {
            TvboxProxyRouter.currentPlaySourceKey = siteKey
            TvboxProxyRouter.currentProxySourceKey = siteKey
        } else if (TvboxProxyRouter.currentProxySourceKey.isEmpty()) {
            TvboxProxyRouter.currentProxySourceKey = siteKey
        }

        // Match AVBox AppSourceRegistry: never lock on shared spider instance. Each call runs on its own thread,
        // and timeouts interrupt + cancel so slow WangPan/网盘 polling can never block subsequent list/detail calls.
        val callTask = Callable<Any?> {
            var preparedLooper = false
            try { if (android.os.Looper.myLooper() == null) { android.os.Looper.prepare(); preparedLooper = true } } catch (_: Throwable) {}
            try {
                return@Callable SpiderReaper.track(spider) {
                    invokeSpider(spider, action, args, p)
                }
            } finally {
                if (preparedLooper) {
                    try { val lp = android.os.Looper.myLooper(); if (lp != null) lp.javaClass.getMethod("quitSafely").invoke(lp) } catch (_: Throwable) {}
                }
            }
        }
        val callFuture = exec.submit(callTask)
        return try {
            callFuture.get(timeout, TimeUnit.MILLISECONDS) ?: JSONObject()
        } catch (e: java.util.concurrent.TimeoutException) {
            runCatching { callFuture.cancel(true) }
            runCatching { spider.cancelByTag() }
            throw IllegalStateException("爬虫执行超时（" + action + "）")
        } catch (e: java.util.concurrent.ExecutionException) {
            val c = e.cause ?: e
            runCatching { android.util.Log.e("TvboxSpiderEngine", "spider action=$action failed: " + describeThrowableChain(c), c) }
            throw IllegalStateException(describeThrowableChain(c), c)
        }
    }

    private fun describeThrowableChain(c: Throwable): String {
        val parts = ArrayList<String>()
        var cur: Throwable? = c
        var depth = 0
        while (cur != null && depth < 6) {
            val cn = cur.javaClass.name
            val m = cur.message?.trim().orEmpty()
            val tag = when {
                cur is ExceptionInInitializerError || cur is NoClassDefFoundError -> "插件类初始化异常(" + cn.substringAfterLast('.') + (if (m.isNotEmpty() && !m.startsWith("com.")) ": $m" else "") + ")"
                else -> (if (m.isNotEmpty()) m else cur.javaClass.simpleName.ifEmpty { cn })
            }
            if (parts.isEmpty() || parts.last() != tag) parts.add(tag)
            cur = cur.cause
            depth++
        }
        return parts.joinToString(" -> ")
    }

    private fun parseObj(text: String?): JSONObject {
        var t = text?.trim().orEmpty()
        if (t.isEmpty() || t == "null") return JSONObject()
        // Handle double-encoded JSON strings ("{\"list\":...}" or "\"https://...\"")
        if (t.length > 1 && t.startsWith("\"") && t.endsWith("\"")) {
            runCatching {
                val unq = org.json.JSONTokener(t).nextValue() as? String
                if (!unq.isNullOrBlank() && unq.trim() != t) t = unq.trim()
            }
        }
        if (t.startsWith("{")) {
            runCatching { return JSONObject(t) }
        }
        if (t.startsWith("[")) {
            runCatching { return JSONObject().put("list", JSONArray(t)) }
        }
        if (t.startsWith("<")) {
            val xml = parseXmlEnvelope(t)
            if (xml != null) return xml
        }
        return JSONObject().put("raw", t)
    }

    private fun parseXmlEnvelope(xmlText: String): JSONObject? {
        return runCatching {
            val factory = javax.xml.parsers.DocumentBuilderFactory.newInstance()
            runCatching { factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true) }
            val doc = factory.newDocumentBuilder().parse(org.xml.sax.InputSource(java.io.StringReader(xmlText)))
            val root = doc.documentElement ?: return null
            fun childrenText(el: org.w3c.dom.Element): JSONObject {
                val o = JSONObject()
                val kids = el.childNodes
                for (i in 0 until kids.length) {
                    val n = kids.item(i)
                    if (n is org.w3c.dom.Element) {
                        val key = n.tagName
                        val sub = n.getElementsByTagName("*").length
                        if (sub > 0 && (key == "list" || key == "rss" || key == "channels" || key == "channel" || key == "dd" || key == "dl")) {
                            // nested container: keep raw text for URLs too
                            val txt = n.textContent?.trim().orEmpty()
                            if (txt.isNotEmpty() && txt.startsWith("http")) o.put(key, txt)
                        } else {
                            o.put(key, n.textContent?.trim().orEmpty())
                        }
                    }
                }
                return o
            }
            val out = JSONObject().put("parse", 0)
            val videoTags = listOf("video", "item", "vod", "entry")
            var listArr: JSONArray? = null
            for (tag in videoTags) {
                val nl = root.getElementsByTagName(tag)
                if (nl.length == 0) continue
                val arr = JSONArray()
                for (i in 0 until nl.length) {
                    val el = nl.item(i) as? org.w3c.dom.Element ?: continue
                    val v = childrenText(el)
                    val id = v.optString("vod_id").ifBlank { v.optString("id") }
                    val name = v.optString("vod_name").ifBlank { v.optString("name") }
                    val pic = v.optString("vod_pic").ifBlank { v.optString("pic") }
                    val from = v.optString("vod_play_from").ifBlank { v.optString("play_from").ifBlank { v.optString("from") } }
                    val url = v.optString("vod_play_url").ifBlank { v.optString("play_url") }
                    if (id.isNotEmpty()) v.put("vod_id", id)
                    if (name.isNotEmpty()) v.put("vod_name", name)
                    if (pic.isNotEmpty()) v.put("vod_pic", pic)
                    if (from.isNotEmpty()) v.put("vod_play_from", from)
                    if (url.isNotEmpty()) v.put("vod_play_url", url)
                    // <dl><dd>link</dd><dd>link</dd></dl> style: collect links into $$$ separated groups
                    if (url.isEmpty()) {
                        val dls = el.getElementsByTagName("dd")
                        if (dls.length > 0) {
                            val eps = ArrayList<String>()
                            for (j in 0 until dls.length) {
                                val txt = dls.item(j)?.textContent?.trim().orEmpty()
                                val m = txt.split("$$")
                                if (m.size == 2) eps.add(m[1] + "$" + m[0]) else eps.add(txt)
                            }
                            v.put("vod_play_url", eps.joinToString("#"))
                        }
                    }
                    arr.put(v)
                }
                listArr = arr
                break
            }
            if (listArr != null) out.put("list", listArr)
            // classes <class><ty1 id="1">电影</ty1>...
            val cl = root.getElementsByTagName("ty1")
            if (cl.length > 0) {
                val classes = JSONArray()
                for (i in 0 until cl.length) {
                    val e = cl.item(i) as? org.w3c.dom.Element ?: continue
                    val id = e.getAttribute("id").ifBlank { e.getAttribute("type_id") }
                    classes.put(JSONObject().put("type_id", id).put("type_name", e.textContent?.trim().orEmpty()))
                }
                out.put("class", classes)
            }
            if (listArr == null && !out.has("class")) {
                val txt = root.textContent?.trim().orEmpty()
                if (txt.startsWith("http")) out.put("url", txt) else return null
            }
            out
        }.getOrNull()
    }

    private fun wrapVodList(o: JSONObject): JSONObject {
        if (!o.has("list") && (o.has("vod_id") || o.has("vod_name") || o.has("vod_play_url"))) {
            return JSONObject().put("list", JSONArray().put(o))
        }
        return o
    }

    private fun isEmptySearchReply(r: String?): Boolean {
        val t = r?.trim().orEmpty()
        if (t.isEmpty() || t == "null" || t == "{}" || t == "[]") return true
        return try {
            val o = JSONObject(t)
            val arr = o.optJSONArray("list")
            o.length() == 0 || (arr != null && arr.length() == 0)
        } catch (_: Throwable) { false }
    }

    private fun invokeSpider(spider: Spider, action: String, args: JSONArray, p: JSONObject): Any {
        return when (action) {
            "home" -> {
                val filter = args.optBoolean(0, true)
                val homeMs = p.optLong("timeoutMs", 30000L).coerceIn(12000L, 35000L)
                val home = runCatching { parseObj(boundedCall(homeMs) { spider.homeContent(filter) } as? String) }.getOrDefault(JSONObject())
                val hl = home.optJSONArray("list")
                val hv = if (hl == null || hl.length() == 0) {
                    runCatching { parseObj(boundedCall(6000L) { spider.homeVideoContent() } as? String) }.getOrDefault(JSONObject())
                } else JSONObject()
                val mergedHome = JSONObject(home.toString())
                val hvList = hv.optJSONArray("list")
                if ((hl == null || hl.length() == 0) && hvList != null && hvList.length() > 0) {
                    mergedHome.put("list", hvList)
                }
                val out = JSONObject(mergedHome.toString())
                out.put("home", mergedHome).put("homeVideo", hv)
                out
            }
            "category" -> {
                val tid = args.optString(0)
                val pg = args.optString(1, "1").ifBlank { "1" }
                val filter = args.optBoolean(2, true)
                val ex = HashMap<String, String>()
                val eo = args.optJSONObject(3)
                if (eo != null) for (k in eo.keys()) ex[k] = eo.optString(k)
                wrapVodList(parseObj(spider.categoryContent(tid, pg, filter, ex)))
            }
            "detail" -> {
                val ids = ArrayList<String>()
                val rawId = args.optString(0)
                if (rawId.trim().startsWith("[")) {
                    val arr = JSONArray(rawId)
                    for (i in 0 until arr.length()) ids.add(arr.optString(i))
                } else ids.add(rawId)
                wrapVodList(parseObj(spider.detailContent(ids)))
            }
            "search" -> {
                val key = args.optString(0)
                val quick = args.optBoolean(1, false)
                val pg = args.optString(2, "1").ifBlank { "1" }
                // Match AVBox which calls 2-arg searchContent(key, quick); fall back to 3-arg for 3-arg-only spiders.
                var raw = runCatching {
                    if (pg == "1") spider.searchContent(key, quick) else spider.searchContent(key, quick, pg)
                }.getOrNull()
                if (isEmptySearchReply(raw)) {
                    val alt = runCatching {
                        if (pg == "1") spider.searchContent(key, quick, pg) else spider.searchContent(key, quick)
                    }.getOrNull()
                    if (!isEmptySearchReply(alt)) raw = alt
                }
                wrapVodList(parseObj(raw))
            }
            "action" -> {
                val act = args.optString(0)
                val actMs = p.optLong("timeoutMs", 20000L).coerceIn(5000L, 45000L)
                val preparedLooper = try { if (android.os.Looper.myLooper() == null) { android.os.Looper.prepare(); true } else false } catch (_: Throwable) { false }
                val raw = try {
                    runCatching { (boundedCall(actMs) { spider.action(act) } as? String).orEmpty() }.getOrDefault("")
                } finally {
                    if (preparedLooper) runCatching {
                        val lp = android.os.Looper.myLooper()
                        if (lp != null) {
                            try { lp.javaClass.getMethod("quitSafely").invoke(lp) }
                            catch (_: Throwable) { android.os.Looper::class.java.getMethod("quit").invoke(null) }
                        }
                    }
                }
                val t = raw.trim()
                when {
                    t.startsWith("{") || t.startsWith("[") -> parseObj(t)
                    t.startsWith("http", ignoreCase = true) -> JSONObject().put("url", t).put("web", JSONObject().put("url", t))
                    t.isNotEmpty() -> JSONObject().put("raw", t).put("msg", if (t.length < 80) t else "")
                    else -> JSONObject()
                }
            }
            "play" -> {
                val flag = args.optString(0)
                val id = args.optString(1)
                val vip = ArrayList<String>()
                val va = args.optJSONArray(2) ?: p.optJSONArray("vipFlags")
                if (va != null) for (i in 0 until va.length()) vip.add(va.optString(i))
                else vip.addAll(TvboxProxyRouter.globalFlags)
                val json = spider.playerContent(flag, id, vip)
                val parsed = parseObj(json)
                if (!parsed.has("url") && !parsed.has("playUrl") && parsed.optString("raw").isNotBlank()) {
                    val rw = parsed.optString("raw")
                    if (!rw.startsWith("{")) parsed.put("url", rw)
                }
                val normalized = PlayResultSupport.normalizePlayerResult(parsed) ?: parsed
                PlayResultSupport.mergeSiteHeaders(normalized, TvboxProxyRouter.sources[p.optString("siteKey")]?.headers)
                    ?: normalized
            }
            "live" -> parseObj(spider.liveContent(args.optString(0)))
            else -> throw IllegalArgumentException("未知爬虫动作: " + action)
        }
    }

    private fun pluginPrefs(): android.content.SharedPreferences {
        val ctx = requireAndroidContext()
        return ctx.getSharedPreferences(ctx.packageName + "_preferences", Context.MODE_PRIVATE)
    }

    val panLoginManager: PanQrLoginManager by lazy(LazyThreadSafetyMode.SYNCHRONIZED) {
        PanQrLoginManager { runCatching { requireAndroidContext() }.getOrNull() }
    }

    fun cookieStatus(): JSONObject {
        val out = JSONObject()
        val vals = JSONObject()
        val lengths = JSONObject()
        val all = pluginPrefs().all
        if (all != null) {
            for ((k, v) in all) {
                if (v is String && v.isNotBlank() && v != "[]" && v != "{}") {
                    lengths.put(k, v.length)
                    vals.put(k, v)
                }
            }
        }
        return out.put("keys", lengths).put("values", vals)
    }

    fun spGet(p: JSONObject): JSONObject {
        val sp = pluginPrefs()
        val out = JSONObject()
        val keys = p.optJSONArray("keys")
        if (keys != null) {
            for (i in 0 until keys.length()) {
                val k = keys.optString(i)
                out.put(k, sp.getString(k, "") ?: "")
            }
        } else {
            sp.all?.forEach { (k, v) -> if (v is String) out.put(k, v) }
        }
        return out
    }

    fun spPut(p: JSONObject): JSONObject {
        val kv = p.optJSONObject("values") ?: JSONObject()
        val ed = pluginPrefs().edit()
        for (k in kv.keys()) {
            val v = kv.optString(k)
            if (v.isEmpty()) ed.remove(k) else ed.putString(k, v)
        }
        ed.apply()
        return JSONObject().put("saved", true)
    }

    fun jsCall(p: JSONObject): JSONObject {
        val copy = JSONObject(p.toString())
        if (copy.optString("api").isBlank()) {
            val jsUrl = copy.optString("jsUrl").ifBlank { copy.optString("jsFile") }
            copy.put("api", jsUrl)
        }
        if (copy.opt("ext") == null || copy.optString("ext").isBlank()) {
            copy.put("ext", copy.optString("extText"))
        }
        copy.put("kind", "js")
        return call(copy) as JSONObject
    }

    fun cacheSite(p: JSONObject, onEvent: ((JSONObject) -> Unit)? = null): JSONObject {
        val siteKey = p.optString("siteKey").trim().ifEmpty { p.optString("key", "site").trim() }
        val siteDir = File(File(dir, "sites"), md5(siteKey)).apply { mkdirs() }
        val out = JSONObject().put("siteKey", siteKey)
        val pid = p.optString("progressId").trim().ifEmpty { siteKey }

        fun emit(role: String, label: String, state: String, received: Long, total: Long, error: String = "") {
            val ev = JSONObject().put("id", pid).put("siteKey", siteKey).put("role", role).put("label", label)
                .put("state", state).put("received", received).put("total", total)
                .put("percent", if (total > 0) ((received * 100.0 / total).toInt().coerceIn(0, 100)) else -1)
            if (error.isNotEmpty()) ev.put("error", error)
            runCatching { onEvent?.invoke(ev) }
        }

        fun cleanUrl(raw: String): Pair<String, String> {
            val parts = raw.split(";md5;")
            return Pair(parts[0].trim(), if (parts.size > 1) parts[1].trim() else "")
        }

        fun download(role: String, label: String, rawUrl: String, suffix: String, maxBytes: Long): File {
            val (url, md5Expect) = cleanUrl(rawUrl)
            val finalUrl = if (url.startsWith("clan://localhost/")) url else if (url.startsWith("clan://")) {
                val sub = url.substring(7); val idx = sub.indexOf('/')
                if (idx > 0) "http://" + sub.substring(0, idx) + "/file/" + sub.substring(idx + 1) else url
            } else url
            val targetDir = if (role == "plugin") File(dir, "shared-plugins").apply { mkdirs() } else siteDir
            val file = File(targetDir, role + "-" + md5(url + md5Expect).take(16) + suffix)
            val lockObj = pluginJarLocks.getOrPut(targetDir.name + "/" + file.name) { Any() }
            synchronized(lockObj) {
            if (file.isFile && file.length() > 100) {
                if (md5Expect.length == 32) {
                    if (fileMd5(file).equals(md5Expect, ignoreCase = true)) return file
                } else if (role == "plugin" && System.currentTimeMillis() - file.lastModified() < 6L * 3600 * 1000) {
                    return file
                }
            }
            emit(role, label, "downloading", 0, -1)
            val conn = URL(finalUrl).openConnection() as java.net.HttpURLConnection
            conn.connectTimeout = 15000
            conn.readTimeout = 30000
            conn.setRequestProperty("User-Agent", "okhttp/3.15")
            conn.instanceFollowRedirects = true
            if (conn.responseCode !in 200..299) throw IllegalStateException("HTTP " + conn.responseCode)
            val tmp = File(siteDir, file.name + ".part")
            tmp.setWritable(true)
            conn.inputStream.use { ins ->
                FileOutputStream(tmp).use { fos -> ins.copyTo(fos) }
            }
            if (md5Expect.isNotEmpty() && md5Expect.length == 32) {
                val actual = fileMd5(tmp)
                if (!actual.equals(md5Expect, ignoreCase = true)) {
                    tmp.delete()
                    throw IllegalStateException("插件 MD5 校验失败: " + actual)
                }
            }
            if (file.exists()) file.setWritable(true)
            if (file.exists()) file.delete()
            tmp.renameTo(file)
            emit(role, label, "done", file.length(), file.length())
            return file
            }
        }

        val jarUrl = if (p.optBoolean("skipJarDownload", false)) "" else p.optString("jarUrl").trim()
        if (jarUrl.isNotEmpty()) {
            try {
                val jar = download("plugin", "JAR插件", jarUrl, ".jar", 64L * 1024 * 1024)
                out.put("jarFile", jar.toURI().toString()).put("jarPath", jar.absolutePath)
            } catch (e: Throwable) { out.put("jarError", e.message ?: e.javaClass.simpleName) }
        }
        val jsUrl = p.optString("jsUrl").trim()
        if (jsUrl.isNotEmpty()) {
            try {
                val js = download("engine", "JS引擎", jsUrl, ".js", 16L * 1024 * 1024)
                out.put("jsFile", js.toURI().toString()).put("jsPath", js.absolutePath)
            } catch (e: Throwable) { out.put("jsError", e.message ?: e.javaClass.simpleName) }
        }
        val extUrl = p.optString("extUrl").trim()
        if (extUrl.isNotEmpty() && extUrl.startsWith("http")) {
            try {
                val ext = download("ext", "规则", extUrl, ".txt", 8L * 1024 * 1024)
                out.put("extFile", ext.toURI().toString()).put("extPath", ext.absolutePath).put("extText", ext.readText(Charsets.UTF_8))
            } catch (e: Throwable) { out.put("extError", e.message ?: e.javaClass.simpleName) }
        }
        return out
    }

    private fun fileMd5(f: File): String {
        val md = java.security.MessageDigest.getInstance("MD5")
        f.inputStream().use { ins ->
            val buf = ByteArray(65536)
            var n: Int
            while (ins.read(buf).also { n = it } > 0) md.update(buf, 0, n)
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun md5(s: String): String = try {
        java.security.MessageDigest.getInstance("MD5").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    } catch (_: Throwable) { s.hashCode().toString() }
}



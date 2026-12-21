package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import okhttp3.Request
import java.io.File
import java.lang.reflect.Method
import java.lang.reflect.Modifier
import java.security.MessageDigest
import java.util.ArrayList
import java.util.HashMap
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * TVBOX / 影视仓 原生爬虫引擎。
 * 直接加载影视仓项目格式的爬虫 jar（dex / jvm），反射调用 com.github.catvod.spider.*。
 * Android 端使用 DexClassLoader，Windows(JVM) 端由 desktopApp 提供 dex2jar 类加载器。
 */
class TvboxSpiderEngine(private val dir: File) {
    /** 平台上下文：Android 为 Application Context；桌面端为 android.content.Context 桩对象。 */
    @Volatile var context: Any? = null
    /** 平台类加载器工厂：输入缓存好的爬虫 jar 文件，输出可加载其中类的 ClassLoader。 */
    @Volatile var jarClassLoader: ((File) -> ClassLoader)? = null

    private data class Slug(val api: String, val ext: String, val key: String) {
        val cacheKey: String get() = "$api|$ext|$key"
    }

    private inner class Slot(val loader: ClassLoader, val spider: Any, val slugKey: String)
    private val slots = ConcurrentHashMap<String, Slot>()
    private val jsEngine = TvboxJsEngine()

    fun jsCall(p: JSONObject): JSONObject = jsEngine.call(p)
    private val jars = ConcurrentHashMap<String, ClassLoader>()
    private val jarLocks = ConcurrentHashMap<String, Any>()
    private val exec = Executors.newCachedThreadPool { r -> Thread(r, "tvbox-spider").apply { isDaemon = true } }

    fun call(p: JSONObject): Any {
        val api = p.optString("api").trim()
        require(api.isNotEmpty()) { "缺少爬虫 API" }
        val extRaw = p.opt("ext")
        val ext = when (extRaw) {
            null, JSONObject.NULL -> ""
            is JSONObject -> extRaw.toString()
            is JSONArray -> extRaw.toString()
            else -> extRaw.toString()
        }
        val siteKey = p.optString("siteKey", api)
        val jarUrl = p.optString("jarUrl").trim()
        val action = p.optString("action")
        val args = p.optJSONArray("args") ?: JSONArray()
        val timeout = p.optLong("timeoutMs", 30000L).coerceIn(3000L, 90000L)
        val slot = obtainSlot(jarUrl, api, ext, siteKey)
        val task = Callable<Any?> {
            synchronized(slot) { invoke(slot, action, args) }
        }
        return try {
            val f = exec.submit(task)
            f.get(timeout, TimeUnit.MILLISECONDS) ?: JSONObject()
        } catch (e: java.util.concurrent.TimeoutException) {
            runCatching { slot.spider.javaClass.getMethod("cancelByTag").invoke(slot.spider) }
            throw IllegalStateException("爬虫执行超时（${action}）")
        } catch (e: java.util.concurrent.ExecutionException) {
            val c = e.cause ?: e
            throw IllegalStateException(c.message ?: c.javaClass.simpleName)
        }
    }

    fun clear() {
        slots.clear()
        jars.clear()
        jarLocks.clear()
    }

    private fun obtainSlot(jarUrl: String, api: String, ext: String, siteKey: String): Slot {
        val cacheKey = "$jarUrl|$api|$ext|$siteKey"
        slots[cacheKey]?.let { return it }
        val ldr = loadJar(jarUrl)
        val clsName = "com.github.catvod.spider." + className(api)
        val cls = try { ldr.loadClass(clsName) } catch (e: Throwable) {
            throw IllegalStateException("爬虫类 $clsName 加载失败: ${e.message ?: e.javaClass.simpleName}")
        }
        val spider = try { cls.getDeclaredConstructor().newInstance() } catch (e: Throwable) {
            throw IllegalStateException("爬虫 $clsName 初始化失败: ${e.message ?: e.javaClass.simpleName}")
        }
        runCatching {
            val f = cls.superclass?.getDeclaredField("siteKey") ?: cls.getField("siteKey")
            f.isAccessible = true; f.set(spider, siteKey)
        }
        runCatching { cls.getMethod("initApi", com.github.catvod.crawler.SpiderApi::class.java).invoke(spider, com.github.catvod.crawler.SpiderApi()) }
        val ctx = context ?: Any()
        val ok = runCatching {
            val init = cls.methods.firstOrNull { it.name == "init" && it.parameterCount == 2 && it.parameterTypes[0].isInstance(ctx) }
                ?: cls.methods.firstOrNull { it.name == "init" && it.parameterCount == 2 && it.parameterTypes[0].name == "android.content.Context" }
            if (init == null) false else {
                init.isAccessible = true
                init.invoke(spider, ctx, ext); true
            }
        }.getOrDefault(false)
        if (!ok) {
            try {
                val init1 = cls.methods.firstOrNull { it.name == "init" && it.parameterCount == 1 && it.parameterTypes[0].isInstance(ctx) }
                if (init1 != null) { init1.isAccessible = true; init1.invoke(spider, ctx) }
            } catch (_: Throwable) {
            }
        }
        val slot = Slot(ldr, spider, cacheKey)
        slots[cacheKey] = slot
        return slot
    }

    private fun className(api: String): String {
        val s = api.substringAfterLast('_', api)
        return s.ifEmpty { api }
    }

    private fun loadJar(jarUrl: String): ClassLoader {
        jars[jarUrl]?.let { return it }
        val lock = jarLocks.computeIfAbsent(jarUrl) { Any() }
        synchronized(lock) {
            jars[jarUrl]?.let { return it }
            val file = ensureJar(jarUrl)
            val factory = jarClassLoader ?: throw IllegalStateException("当前平台不支持加载 TVBOX 爬虫插件")
            val ldr = try { factory(file) } catch (e: Throwable) {
                throw IllegalStateException("爬虫插件加载失败: ${e.message ?: e.javaClass.simpleName}")
            }
            // 与影视仓一致：加载 jar 后先调用 com.github.catvod.spider.Init.init(context)
            val ctx = context
            if (ctx != null) {
                runCatching {
                    val initCls = ldr.loadClass("com.github.catvod.spider.Init")
                    invokeStaticInit(initCls, ctx)
                }
            }
            jars[jarUrl] = ldr
            return ldr
        }
    }

    private fun invokeStaticInit(cls: Class<*>, ctx: Any) {
        val methods = cls.methods
        val m1 = methods.firstOrNull { it.name == "init" && it.parameterCount == 1 && Modifier.isStatic(it.modifiers) && it.parameterTypes[0].isAssignableFrom(ctx.javaClass) }
        val m2 = methods.firstOrNull { it.name == "init" && !Modifier.isStatic(it.modifiers) && it.parameterCount == 1 && it.parameterTypes[0].isAssignableFrom(ctx.javaClass) }
        if (m1 != null) { m1.isAccessible = true; m1.invoke(null, ctx); return }
        if (m2 != null) { m2.isAccessible = true; val inst = cls.getDeclaredConstructor().newInstance(); m2.invoke(inst, ctx); return }
        val m0 = methods.firstOrNull { (it.name == "init" || it.name == "start") && it.parameterCount == 0 }
        if (m0 != null) { m0.isAccessible = true; if (Modifier.isStatic(m0.modifiers)) m0.invoke(null) else m0.invoke(cls.getDeclaredConstructor().newInstance()) }
    }

    private fun ensureJar(jarUrl: String): File {
        dir.mkdirs()
        val hash = md5(jarUrl)
        val file = File(dir, "$hash.jar")
        if (file.isFile && file.length() > 32) {
            if (!jarUrl.startsWith("file:")) return file
            val src = runCatching { File(java.net.URI(jarUrl)) }.getOrNull()
            if (src == null || !src.isFile || src.lastModified() <= file.lastModified()) return file
        }
        val tmp = File(dir, "$hash.tmp")
        val local = if (jarUrl.startsWith("file:")) File(java.net.URI(jarUrl)) else File(jarUrl)
        if (local.isFile && local.length() > 32) {
            local.copyTo(tmp, true)
        } else {
            val r = Http.request("GET", jarUrl, emptyMap(), null, 30000, true, 64L * 1024 * 1024)
            require(r.status in 200..299 && r.body.size > 32) { "爬虫插件下载失败 HTTP ${r.status}" }
            tmp.writeBytes(r.body)
        }
        if (file.exists()) file.delete()
        if (!tmp.renameTo(file)) { tmp.copyTo(file, true); tmp.delete() }
        return file
    }

    /**
     * 把某个子数据源需要的爬虫插件（jar）、JS 引擎/规则（js/ext）下载到它自己的本地目录，
     * 下载过程中通过 onEvent 推送每个文件的实时进度，之后切换到该数据源时直接使用本地文件解析。
     */
    fun cacheSite(p: JSONObject, onEvent: ((JSONObject) -> Unit)? = null): JSONObject {
        val siteKey = p.optString("siteKey").trim().ifEmpty { p.optString("key", "site").trim() }
        val siteDir = File(File(dir, "sites"), md5(siteKey)).apply { mkdirs() }
        val out = JSONObject().put("siteKey", siteKey)
        val pid = p.optString("progressId").trim().ifEmpty { siteKey }
        val jarUrl = p.optString("jarUrl").trim()
        val jsUrl = p.optString("jsUrl").trim()
        val extUrl = p.optString("extUrl").trim()
        fun emit(role: String, label: String, state: String, received: Long, total: Long, error: String = "") {
            val ev = JSONObject().put("id", pid).put("siteKey", siteKey).put("role", role).put("label", label)
                .put("state", state).put("received", received).put("total", total)
                .put("percent", if (total > 0) ((received * 100.0 / total).toInt().coerceIn(0, 100)) else -1)
            if (error.isNotEmpty()) ev.put("error", error)
            runCatching { onEvent?.invoke(ev) }
        }
        if (jarUrl.isNotEmpty()) {
            try {
                val jar = ensureSiteFile(siteDir, "plugin", jarUrl, ".jar", 32, 64L * 1024 * 1024, "jar", "JAR插件", pid, siteKey, onEvent)
                out.put("jarFile", jar.toURI().toString()).put("jarPath", jar.absolutePath)
            } catch (e: Throwable) {
                out.put("jarError", e.message ?: e.javaClass.simpleName)
            }
        }
        var coreUrl = ""
        if (jsUrl.isNotEmpty()) {
            try {
                val js = ensureSiteFile(siteDir, "engine", jsUrl, ".js", 16, 16L * 1024 * 1024, "js", "JS引擎", pid, siteKey, onEvent)
                out.put("jsFile", js.toURI().toString()).put("jsPath", js.absolutePath)
                val jsText = runCatching { js.readText(Charsets.UTF_8) }.getOrDefault("")
                val rel = Regex("""from\s*["'](\./[^"']+\.js)["']""").find(jsText)?.groupValues?.get(1).orEmpty()
                if (rel.isNotEmpty()) {
                    coreUrl = tbUrlResolve(jsUrl, rel)
                    val core = ensureSiteFile(siteDir, "core", coreUrl, ".js", 16, 32L * 1024 * 1024, "core", "JS依赖", pid, siteKey, onEvent)
                    out.put("coreFile", core.toURI().toString()).put("corePath", core.absolutePath)
                }
            } catch (e: Throwable) {
                out.put("jsError", e.message ?: e.javaClass.simpleName)
            }
        }
        if (extUrl.isNotEmpty()) {
            val extLabel = if (extSuffix(extUrl) == ".js") "JS规则" else "JS/规则"
            try {
                val ext = ensureSiteFile(siteDir, "ext", extUrl, extSuffix(extUrl), 1, 8L * 1024 * 1024, "ext", extLabel, pid, siteKey, onEvent)
                out.put("extFile", ext.toURI().toString()).put("extPath", ext.absolutePath).put("extText", ext.readText(Charsets.UTF_8))
            } catch (e: Throwable) {
                out.put("extError", e.message ?: e.javaClass.simpleName)
            }
        }
        runCatching {
            File(siteDir, "source.json").writeText(
                JSONObject().put("siteKey", siteKey).put("jarUrl", jarUrl).put("jsUrl", jsUrl)
                    .put("coreUrl", coreUrl).put("extUrl", extUrl).toString()
            )
        }
        return out
    }

    private fun tbUrlResolve(base: String, rel: String): String = try {
        java.net.URI(base).resolve(rel).toString()
    } catch (_: Throwable) {
        val i = base.lastIndexOf('/')
        if (i >= 0) base.substring(0, i + 1) + rel.removePrefix("./") else rel
    }

    private fun extSuffix(url: String): String {
        val name = url.substringBefore('?').substringBefore('#').substringAfterLast('/')
        val ext = if (name.contains('.')) name.substringAfterLast('.').lowercase() else "json"
        return when (ext) {
            "js" -> ".js"; "txt" -> ".txt"; "json" -> ".json"; else -> ".json"
        }
    }

    private fun ensureSiteFile(
        siteDir: File, prefix: String, url: String, suffix: String, minBytes: Int, maxBytes: Long,
        role: String, label: String, pid: String, siteKey: String, onEvent: ((JSONObject) -> Unit)?
    ): File {
        siteDir.mkdirs()
        val file = File(siteDir, prefix + "-" + md5(url).take(12) + suffix)
        val cachedOk = file.isFile && file.length() > minBytes
        fun emit(state: String, received: Long, total: Long, error: String = "") {
            val ev = JSONObject().put("id", pid).put("siteKey", siteKey).put("role", role).put("label", label).put("state", state)
                .put("received", received).put("total", total)
                .put("percent", if (total > 0) ((received * 100.0 / total).toInt().coerceIn(0, 100)) else -1)
            if (error.isNotEmpty()) ev.put("error", error)
            runCatching { onEvent?.invoke(ev) }
        }
        // 本地已存在且完整时直接复用：不发送任何下载进度事件，首页也不会弹出进度条。
        if (cachedOk) return file
        val tmp = File(siteDir, file.name + ".tmp")
        val local = if (url.startsWith("file:")) File(java.net.URI(url)) else File(url)
        try {
            if (local.isFile && local.length() > minBytes) {
                emit("start", 0, local.length())
                local.copyTo(tmp, true)
                emit("progress", local.length(), local.length())
            } else {
                val client = Http.client.newBuilder()
                    .connectTimeout(15, TimeUnit.SECONDS).readTimeout(45, TimeUnit.SECONDS).callTimeout(120, TimeUnit.SECONDS).build()
                val req = Request.Builder().url(url).header("User-Agent", Http.DEFAULT_UA).build()
                client.newCall(req).execute().use { resp ->
                    require(resp.isSuccessful) { "下载失败 HTTP ${resp.code}" }
                    val body = resp.body ?: error("下载内容为空")
                    val total = body.contentLength().let { if (it < 0) -1L else it }
                    if (total > maxBytes) error("文件过大")
                    emit("start", 0, total)
                    body.byteStream().use { input ->
                        tmp.outputStream().use { output ->
                            val buf = ByteArray(16 * 1024)
                            var received = 0L; var last = 0L
                            while (true) {
                                val n = input.read(buf)
                                if (n < 0) break
                                received += n
                                if (received > maxBytes) error("文件过大")
                                output.write(buf, 0, n)
                                val now = System.currentTimeMillis()
                                if (now - last >= 90) {
                                    last = now
                                    emit("progress", received, total)
                                }
                            }
                            emit("progress", received, if (total > 0) total else received)
                        }
                    }
                    require(tmp.length() > minBytes) { "下载内容不完整" }
                }
            }
            if (file.exists()) file.delete()
            if (!tmp.renameTo(file)) { tmp.copyTo(file, true); tmp.delete() }
            emit("done", file.length(), file.length())
            return file
        } catch (e: Throwable) {
            runCatching { if (tmp.exists()) tmp.delete() }
            emit("error", 0, -1, e.message ?: e.javaClass.simpleName)
            throw e
        }
    }

    private fun md5(s: String): String =
        MessageDigest.getInstance("MD5").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

    private fun invoke(slot: Slot, action: String, args: JSONArray): Any {
        val sp = slot.spider
        val cls = sp.javaClass
        fun pickMethod(name: String, count: Int): Method? =
            cls.methods.firstOrNull { it.name == name && it.parameterCount == count && !Modifier.isStatic(it.modifiers) }
                ?: cls.methods.firstOrNull { it.name == name && it.parameterCount == count }
        fun invokeM(m: Method?, vararg argv: Any?): String? {
            if (m == null) return null
            m.isAccessible = true
            val r = try {
                m.invoke(sp, *argv)
            } catch (e: java.lang.reflect.InvocationTargetException) {
                val t = e.targetException ?: e
                throw RuntimeException(t.message ?: t.toString())
            }
            return r?.toString()
        }
        fun parse(text: String?): JSONObject {
            val t = text?.trim().orEmpty()
            if (t.isEmpty()) return JSONObject()
            return try { JSONObject(t) } catch (_: Throwable) { JSONObject().put("raw", t) }
        }
        return when (action) {
            "home" -> {
                val filter = args.optBoolean(0, true)
                val home = parse(invokeM(pickMethod("homeContent", 1), filter))
                val hv = parse(runCatching { invokeM(pickMethod("homeVideoContent", 0)) }.getOrNull())
                JSONObject().put("home", home).put("homeVideo", hv)
            }
            "category" -> {
                val tid = args.optString(0)
                val pg = args.optString(1, "1")
                val filter = args.optBoolean(2, true)
                val ex = HashMap<String, String>()
                val eo = args.optJSONObject(3)
                if (eo != null) for (k in eo.keys()) ex[k] = eo.optString(k)
                parse(invokeM(pickMethod("categoryContent", 4) ?: pickMethod("categoryContent", 3), tid, pg, filter, ex))
            }
            "detail" -> {
                val ids = ArrayList<String>()
                ids.add(args.optString(0))
                parse(invokeM(pickMethod("detailContent", 1), ids))
            }
            "search" -> {
                val key = args.optString(0)
                val quick = args.optBoolean(1, false)
                val pg = args.optString(2, "")
                val m = if (pg.isNotEmpty()) pickMethod("searchContent", 3) else null
                val r = if (m != null) invokeM(m, key, quick, pg) else invokeM(pickMethod("searchContent", 2) ?: pickMethod("searchContent", 3), key, quick)
                parse(r)
            }
            "play" -> {
                val flag = args.optString(0)
                val id = args.optString(1)
                val vip = ArrayList<String>()
                val va = args.optJSONArray(2)
                if (va != null) for (i in 0 until va.length()) vip.add(va.optString(i))
                parse(invokeM(pickMethod("playerContent", 3) ?: pickMethod("playerContent", 2), flag, id, vip))
            }
            "live" -> parse(invokeM(pickMethod("liveContent", 1), args.optString(0)))
            else -> throw IllegalArgumentException("未知爬虫动作: $action")
        }
    }
}
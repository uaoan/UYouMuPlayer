package com.umovie.core

import android.content.Context
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.zip.CRC32
import java.util.zip.Deflater

/**
 * Host-owned QR login & pan cookie manager.
 * Never relies on plugin AlertDialog or Init.activity() hidden-API reflection (which crashed/flashed on Android 14/15).
 * Generates crisp QR PNGs locally via ZXing, polls official OAuth endpoints on background threads,
 * and persists cookies to SharedPreferences (<package>_preferences), WebView CookieManager, and plugin push channel.
 */
class PanQrLoginManager(private val contextProvider: () -> Context?) {
    companion object {
        private const val UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        val PAN_META: Map<String, Map<String, String>> = mapOf(
            "quark" to mapOf("name" to "夸克网盘", "app" to "夸克浏览器 / 夸克APP", "domain" to ".quark.cn", "pushType" to "quark"),
            "uc" to mapOf("name" to "UC网盘", "app" to "UC浏览器", "domain" to ".uc.cn", "pushType" to "uc"),
            "baidu" to mapOf("name" to "百度网盘", "app" to "百度网盘APP", "domain" to ".baidu.com", "pushType" to "baidu"),
            "guangya" to mapOf("name" to "光鸭云盘", "app" to "光鸭云盘APP", "domain" to ".guangyapan.com", "pushType" to "guangya"),
            "bili" to mapOf("name" to "哔哩哔哩", "app" to "哔哩哔哩APP", "domain" to ".bilibili.com", "pushType" to "bili"),
            "ali" to mapOf("name" to "阿里云盘", "app" to "阿里云盘APP", "domain" to ".aliyundrive.com", "pushType" to "ali"),
            "pan123" to mapOf("name" to "123云盘", "app" to "123云盘APP", "domain" to ".123pan.com", "pushType" to "pan123")
        )

        fun normalizePan(raw: String): String {
            val s = raw.lowercase()
            return when {
                s.contains("quark") || s.contains("夸克") -> "quark"
                s.contains("uc") && !s.contains("baidu") -> "uc"
                s.contains("baidu") || s.contains("百度") -> "baidu"
                s.contains("guang") || s.contains("光鸭") -> "guangya"
                s.contains("bili") || s.contains("哔哩") -> "bili"
                s.contains("ali") || s.contains("阿里") -> "ali"
                s.contains("123") -> "pan123"
                else -> s
            }
        }
    }

    /** In-memory cookie jar per QR session (captures all Set-Cookie from every exchange hop). */
    private class SessionCookieJar : CookieJar {
        private val store = ConcurrentHashMap<String, Cookie>()
        private val rawExtra = java.util.concurrent.ConcurrentHashMap<String, String>()
        fun absorbRaw(rawList: List<String>, bodyText: String = "") {
            for (line in rawList) {
                val first = line.substringBefore(";").trim()
                val eq = first.indexOf('=')
                if (eq > 0) {
                    val k = first.substring(0, eq).trim()
                    val v = first.substring(eq + 1).trim()
                    if (k.isNotEmpty() && !k.equals("Expires", true)) rawExtra[k] = v
                }
            }
            if (bodyText.contains("=") && bodyText.contains(";")) {
                runCatching {
                    val root = JSONObject(bodyText)
                    val dataObj = root.optJSONObject("data")
                    val cand = listOf(root.optString("cookies",""), root.optString("cookie",""), dataObj?.optString("cookies","") ?: "", dataObj?.optString("cookie","") ?: "")
                    for (cs in cand) if (cs.contains("=")) absorbCookieString(cs)
                }
            }
        }
        fun absorbCookieString(cs: String) {
            for (part in cs.split(";")) {
                val t = part.trim(); val eq = t.indexOf('=')
                if (eq > 0) rawExtra[t.substring(0, eq).trim()] = t.substring(eq + 1).trim()
            }
        }
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            for (c in cookies) {
                store[c.domain + "|" + c.path + "|" + c.name] = c
            }
        }
        private fun allCookies(): List<Cookie> {
            val now = System.currentTimeMillis()
            return store.values.filter { it.expiresAt >= now }
        }
        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            val now = System.currentTimeMillis()
            val out = ArrayList<Cookie>()
            val it = store.entries.iterator()
            while (it.hasNext()) {
                val c = it.next().value
                if (c.expiresAt < now) { it.remove(); continue }
                if (c.matches(url)) out.add(c)
            }
            return out
        }
        fun get(name: String): String {
            val rx = rawExtra[name]
            if (!rx.isNullOrEmpty()) return rx
            val direct = store.entries.firstOrNull { it.value.name == name }?.value?.value
            if (!direct.isNullOrEmpty()) return direct
            val alt = store.values.firstOrNull { it.name.trimStart('_') == name.trimStart('_') && it.value.isNotEmpty() }?.value
            if (!alt.isNullOrEmpty()) return alt
            val k = rawExtra.keys.firstOrNull { it.trimStart('_') == name.trimStart('_') }
            return if (k != null) rawExtra[k].orEmpty() else ""
        }
        fun has(name: String): Boolean = get(name).isNotEmpty()
        fun hasKps(): Boolean = get("kps").isNotEmpty() || get("__pus").isNotEmpty() || get("pus").isNotEmpty()
        fun mergedCookieString(): String {
            val m = LinkedHashMap<String, String>()
            for ((k, v) in rawExtra) if (k.isNotEmpty() && v.isNotEmpty()) m[k] = v
            for (c in allCookies()) if (!m.containsKey(c.name) && c.value.isNotEmpty()) m[c.name] = c.value
            return m.entries.joinToString("; ") { it.key + "=" + it.value }
        }
        fun all(): Map<String, String> = allCookies().associate { it.name to it.value }
        fun cookieString(domainSuffix: String): String {
            val ds = domainSuffix.trimStart('.').lowercase()
            val byName = LinkedHashMap<String, String>()
            for (c in allCookies()) {
                val cd = c.domain.trimStart('.').lowercase()
                if (cd == ds || cd.endsWith(".$ds") || ds.endsWith(".$cd")) byName[c.name] = c.value
            }
            return byName.entries.joinToString("; ") { it.key + "=" + it.value }
        }
    }

    private class Session(
        val id: String,
        val pan: String,
        @Volatile var status: String,
        @Volatile var message: String,
        @Volatile var qrContent: String = "",
        @Volatile var qrDataUrl: String = "",
        val startedAt: Long = System.currentTimeMillis(),
        @Volatile var cancelled: Boolean = false,
        @Volatile var confirmed: Boolean = false,
        @Volatile var lastTicket: String = "",
        @Volatile var ticketAttempts: Int = 0
    )

    private val sessions = ConcurrentHashMap<String, Session>()
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .writeTimeout(12, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private fun clientFor(jar: CookieJar): OkHttpClient = http.newBuilder().cookieJar(jar).build()

    private fun prefs(): android.content.SharedPreferences? {
        val ctx = contextProvider() ?: return null
        return ctx.getSharedPreferences(ctx.packageName + "_preferences", Context.MODE_PRIVATE)
    }

    private fun panCookieFileNames(pan: String): List<String> = when (pan) {
        "quark" -> listOf(".quark")
        "uc" -> listOf(".uc", ".ucweb")
        "baidu" -> listOf(".baidu", ".bduss")
        "bili" -> listOf(".bili", ".bilibili")
        "ali" -> listOf(".aliyun", ".alipan")
        "guangya" -> listOf(".guangya", ".gy")
        "pan123" -> listOf(".123pan", ".123")
        else -> listOf(".$pan")
    }

    private fun panDomains(pan: String): List<String> = when (pan) {
        "quark" -> listOf("pan.quark.cn", ".quark.cn")
        "uc" -> listOf("drive.uc.cn", ".uc.cn")
        "baidu" -> listOf("pan.baidu.com", ".baidu.com")
        "bili" -> listOf("www.bilibili.com", ".bilibili.com")
        "ali" -> listOf("www.aliyundrive.com", "www.alipan.com")
        "guangya" -> listOf("www.guangyapan.com")
        "pan123" -> listOf("www.123pan.com", ".123pan.com")
        else -> listOf(".$pan")
    }

    private fun readCookieFiles(pan: String): String {
        val ctx = contextProvider() ?: return ""
        val dirs = arrayListOf<java.io.File>(ctx.filesDir)
        runCatching { ctx.getExternalFilesDir(null)?.let { dirs.add(it) } }
        for (d in dirs) {
            for (fn in panCookieFileNames(pan)) {
                val f = java.io.File(d, fn)
                if (f.isFile) {
                    val t = runCatching { f.readText(Charsets.UTF_8).trim() }.getOrDefault("")
                    if (t.length > 6 && t.contains("=")) return t
                }
            }
        }
        return ""
    }

    private fun panSpKeys(pan: String): List<String> = when (pan) {
        "quark" -> listOf("mi.quark", ".quark", "quark", "quarkCookie", "quark_cookie")
        "uc" -> listOf("mi.uc", ".uc", "uc", "ucCookie")
        "baidu" -> listOf("mi.baidu", ".baidu", "baidu")
        "guangya" -> listOf("mi.guangya")
        "bili" -> listOf("mi.bili", ".bili")
        "ali" -> listOf("mi.ali", "aliyun_refresh_token")
        "pan123" -> listOf("mi.pan123", "mi.123")
        else -> listOf("mi.$pan")
    }

    private fun validForPan(pan: String, cookie: String): Boolean {
        if (cookie.length < 6) return false
        return when (pan) {
            "quark", "uc" -> findCookieField(cookie, "kps").isNotEmpty() || findCookieField(cookie, "__kps").isNotEmpty() || findCookieField(cookie, "__pus").isNotEmpty() || findCookieField(cookie, "__puus").isNotEmpty()
            "baidu" -> findCookieField(cookie, "BDUSS").isNotEmpty()
            "bili" -> findCookieField(cookie, "SESSDATA").isNotEmpty()
            else -> cookie.contains("=")
        }
    }

    fun panStatus(): JSONObject {
        val ctx = contextProvider()
        val sps = arrayListOf<android.content.SharedPreferences>()
        if (ctx != null) {
            for (nm in listOf(ctx.packageName + "_preferences", "tvbox", "merge")) {
                runCatching { sps.add(ctx.getSharedPreferences(nm, Context.MODE_PRIVATE)) }
            }
        }
        val out = JSONObject()
        val keysObj = JSONObject()
        for ((pan, meta) in PAN_META) {
            var found = readCookieFiles(pan)
            runCatching {
                for (sp in sps) {
                    for (k in panSpKeys(pan)) {
                        val v = sp.getString(k, "") ?: ""
                        if (validForPan(pan, v)) { found = v; break }
                    }
                    if (found.isNotEmpty()) break
                }
            }
            if (found.isEmpty()) {
                runCatching {
                    val cm = android.webkit.CookieManager.getInstance()
                    for (dm in panDomains(pan)) {
                        val bare = dm.trimStart('.')
                        val url = if (dm.startsWith(".")) "https://$bare/" else "https://$dm/"
                        val ck = cm.getCookie(url) ?: ""
                        if (validForPan(pan, ck)) { found = ck; break }
                    }
                }
            }
            val allKeys: List<String> = runCatching { val ks = LinkedHashSet<String>(); for (spItem in sps) { val m: Map<String, *>? = spItem.all; m?.keys?.forEach { if (it != null) ks.add(it) } }; ks.toList() }.getOrDefault(emptyList())
            for (k in allKeys) {
                if (k.contains(pan, true) || k.startsWith("mi.") || k.startsWith(".quark")) keysObj.put(k, 1)
            }
            out.put(pan, JSONObject()
                .put("configured", found.isNotBlank())
                .put("length", found.length)
                .put("preview", maskCookie(found))
                .put("name", meta["name"])
                .put("supportsQr", supportsQr(pan)))
        }
        return JSONObject().put("pans", out).put("spKeysSample", keysObj)
    }

    private fun maskCookie(c: String): String {
        if (c.isBlank()) return ""
        val head = c.take(18)
        return head + "…(" + c.length + "字符)"
    }

    fun supportsQr(pan: String): Boolean = pan in setOf("quark", "uc", "baidu", "bili")

    /** Entry point from Core.kt */
    fun handle(op: String, p: JSONObject): JSONObject {
        return when (op) {
            "start" -> startSession(p)
            "poll" -> pollSession(p.optString("sessionId"))
            "cancel" -> {
                val id = p.optString("sessionId")
                sessions[id]?.cancelled = true
                JSONObject().put("cancelled", true)
            }
            "save" -> {
                val pan = normalizePan(p.optString("pan"))
                val cookie = p.optString("cookie").trim()
                if (cookie.length < 4) return JSONObject().put("saved", false).put("error", "Cookie 内容为空")
                val savedCookie = normalizeManualCookie(pan, cookie)
                persistCookie(pan, savedCookie, p.optBoolean("pushToPlugin", true))
                JSONObject().put("saved", true).put("length", savedCookie.length).put("cookie", savedCookie)
            }
            "clear" -> {
                val pan = normalizePan(p.optString("pan"))
                clearPanCookie(pan)
                JSONObject().put("cleared", true)
            }
            "makeQr" -> {
                val text = p.optString("text", "")
                JSONObject().put("ok", text.isNotBlank()).put("qrDataUrl", if (text.isNotBlank()) qrPngDataUrl(text) else "")
            }
            "status" -> panStatus()
            else -> throw IllegalArgumentException("未知 panLogin 操作: " + op)
        }
    }

    private fun normalizeManualCookie(pan: String, raw: String): String {
        val s = raw.trim()
        return when (pan) {
            "baidu" -> if (!s.contains("=") && s.length >= 60) "BDUSS=$s" else s
            "ali" -> if (!s.contains("=") && s.length >= 20) s else s
            else -> s
        }
    }

    private fun clearPanCookie(pan: String) {
        val ctx = contextProvider() ?: return
        runCatching {
            for (nm in listOf(ctx.packageName + "_preferences", "tvbox", "merge")) {
                val ed = ctx.getSharedPreferences(nm, Context.MODE_PRIVATE).edit()
                for (k in panSpKeys(pan)) ed.remove(k)
                ed.apply()
            }
        }
        val dirs = arrayListOf<java.io.File>(ctx.filesDir)
        runCatching { ctx.getExternalFilesDir(null)?.let { dirs.add(it) } }
        for (d in dirs) for (fn in panCookieFileNames(pan)) runCatching { java.io.File(d, fn).delete() }
        runCatching {
            val cm = android.webkit.CookieManager.getInstance()
            for (dm in panDomains(pan)) {
                val nd = dm.trimStart('.')
                for (u in listOf("https://$nd/", "https://pan.$nd/", "https://drive.$nd/")) {
                    val ck = cm.getCookie(u).orEmpty()
                    for (part in ck.split(";")) {
                        val nm = part.trim().substringBefore("=")
                        if (nm.isNotEmpty()) cm.setCookie(u, "$nm=; Domain=.$nd; Path=/; Max-Age=0")
                    }
                }
            }
            cm.flush()
        }
    }

    fun persistCookie(pan: String, cookie: String, pushToPlugin: Boolean = true): Boolean {
        val ctx = contextProvider() ?: return false
        val clean = cookie.trim().replace("\u0000", "")
        // 1) Multiple SharedPreferences files and keys (some plugins read tvbox prefs directly)
        for (nm in listOf(ctx.packageName + "_preferences", "tvbox", "merge")) {
            runCatching {
                val ed = ctx.getSharedPreferences(nm, Context.MODE_PRIVATE).edit()
                for (k in panSpKeys(pan)) ed.putString(k, clean)
                ed.apply()
            }
        }
        // 2) Hidden cookie files read by merge/WangPan plugins (e.g. filesDir/.quark)
        runCatching {
            val dirs = arrayListOf<java.io.File>(ctx.filesDir)
            runCatching { ctx.getExternalFilesDir(null)?.let { dirs.add(it) } }
            runCatching { dirs.add(android.os.Environment.getExternalStorageDirectory()) }
            for (d in dirs) {
                d.mkdirs()
                for (fn in panCookieFileNames(pan)) {
                    val f = java.io.File(d, fn)
                    f.writeText(clean, Charsets.UTF_8)
                }
            }
        }
        // 3) Full CookieManager (ALL fields, including __kps/__kts/__uid, not a tiny whitelist)
        runCatching {
            com.umovie.core.PanCookieJar.install()
            val cm = android.webkit.CookieManager.getInstance()
            runCatching { cm.javaClass.getMethod("setAcceptCookie", Boolean::class.javaPrimitiveType).invoke(cm, true) }
            val domains = panDomains(pan)
            val primaryBare = domains.firstOrNull()?.trimStart('.') ?: ""
            val primaryDomain = if (domains.firstOrNull()?.startsWith(".") == true) domains.firstOrNull() else ".$primaryBare"
            for (kv in clean.split(";")) {
                val t = kv.trim()
                if (t.contains("=") && t.length < 8192) {
                    val name = t.substringBefore("=").trim()
                    if (name.isNotEmpty()) {
                        runCatching { cm.setCookie("https://$primaryBare/", "$t; Domain=$primaryDomain; Path=/") }
                        runCatching { cm.setCookie("https://$primaryDomain/".replace("https://..", "https://."), "$t; Path=/") }
                        for (dm in domains) {
                            val url = if (dm.startsWith(".")) "https://" + dm.trimStart('.') + "/" else "https://$dm/"
                            runCatching { cm.setCookie(url, "$t; Domain=${if (dm.startsWith('.')) dm else ".$dm"}; Path=/") }
                        }
                    }
                }
            }
            cm.flush()
        }
        // 4) Re-init cached spider instances in background so in-memory cookies are refreshed
        Thread({
            try { SpiderEngines.jarLoader.reinitCachedSpiders() } catch (_: Throwable) {}
        }, "spider-reinit-after-cookie-$pan").apply { isDaemon = true }.start()
        if (pushToPlugin) {
            Thread({
                try {
                    pushTypeFor(pan)?.let { pt ->
                        val param = mutableMapOf<String, String>(
                            "do" to "pushinfo", "type" to pt, "val" to cookie, "siteKey" to "config"
                        )
                        TvboxProxyRouter.proxyLocal(param)
                    }
                } catch (_: Throwable) {}
            }, "pan-pushinfo-$pan").apply { isDaemon = true }.start()
        }
        return true
    }

    private fun pushTypeFor(pan: String): String? = when (pan) {
        "quark" -> "quark"; "uc" -> "uc"; "bili" -> "bili"; "ali" -> "ali"; "pan123" -> "pan123"; "guangya" -> "guangya"; "baidu" -> "baidu"
        else -> null
    }

    fun startSession(p: JSONObject): JSONObject {
        val pan = normalizePan(p.optString("pan"))
        val meta = PAN_META[pan] ?: return JSONObject().put("ok", false).put("error", "不支持的网盘类型: $pan")
        // Cancel older sessions for same pan so they do not overwrite newer cookies
        for (s in sessions.values) if (s.pan == pan) s.cancelled = true
        val id = "qr_" + UUID.randomUUID().toString().replace("-", "").take(20)
        if (!supportsQr(pan)) {
            return JSONObject().put("ok", true).put("supportsQr", false).put("webAuth", true).put("sessionId", id)
                .put("pan", pan).put("name", meta["name"]).put("app", meta["app"])
                .put("message", meta["name"] + " 可使用网页扫码 / APP 授权一键登录，或直接粘贴 Cookie")
        }
        val s = Session(id, pan, "loading", "正在生成登录二维码…")
        sessions[id] = s
        val holder = HashMap<String, String>()
        Thread({
            try {
                val jar = SessionCookieJar()
                val client = clientFor(jar)
                when (pan) {
                    "quark", "uc" -> prepareUcSeries(s, client, pan)
                    "baidu" -> prepareBaidu(s, client)
                    "bili" -> prepareBili(s, client)
                }
                runUcBiliBaiduWorker(s, client, jar)
            } catch (t: Throwable) {
                if (!s.cancelled) { s.status = "error"; s.message = "二维码初始化失败：" + (t.message ?: t.javaClass.simpleName) }
            }
        }, "pan-qr-session-$id").apply { isDaemon = true }.start()

        // Wait up to 8 seconds for QR generation so UI gets real QR immediately on first call
        val deadline = System.currentTimeMillis() + 8000L
        while (System.currentTimeMillis() < deadline) {
            if (s.qrDataUrl.isNotEmpty() || s.status == "error") break
            Thread.sleep(120L)
        }
        return sessionJson(s).put("supportsQr", true).put("name", meta["name"]).put("app", meta["app"])
    }

    private fun sessionJson(s: Session): JSONObject {
        return JSONObject().put("ok", true).put("sessionId", s.id).put("pan", s.pan)
            .put("status", s.status).put("message", s.message)
            .put("qrContent", s.qrContent).put("qrDataUrl", s.qrDataUrl)
            .put("ticket", "")
    }

    fun pollSession(id: String): JSONObject {
        val s = sessions[id] ?: return JSONObject().put("ok", false).put("status", "notfound").put("message", "会话不存在")
        return sessionJson(s)
    }

    // ---------- Quark / UC ----------
    private fun prepareUcSeries(s: Session, client: OkHttpClient, pan: String) {
        val cid = if (pan == "uc") 381 else 532
        val reqId = UUID.randomUUID().toString().replace("-", "")
        val urlQ = "https://uop.quark.cn/cas/ajax/getTokenForQrcodeLogin?client_id=$cid&v=1.2&request_id=$reqId"
        val body = client.newCall(Request.Builder().url(urlQ).header("User-Agent", UA).header("Referer", if (pan == "uc") "https://drive.uc.cn/" else "https://pan.quark.cn/").get().build()).execute().use { it.body?.string().orEmpty() }
        val obj = JSONObject(body)
        val token = obj.optJSONObject("data")?.optJSONObject("members")?.optString("token").orEmpty()
        require(token.isNotEmpty()) { "未获取到登录 token: " + body.take(120) }
        s.qrContent = if (pan == "uc") {
            "https://su.uc.cn/1_n0ZCv?uc_param_str=dsdnfrpfbivesscpgimibtbmnijblauputogpintnwktprchmt&token=$token&client_id=381&uc_biz_str=S%3Acustom%7CC%3Atitlebar_fix"
        } else {
            "https://su.quark.cn/4_eMHBJ?token=$token&client_id=532&ssb=weblogin&uc_param_str=&uc_biz_str=S%3Acustom%7COPT%3ASAREA%400%7COPT%3AIMMERSIVE%401%7COPT%3ABACK_BTN_STYLE%400"
        }
        s.qrDataUrl = qrPngDataUrl(s.qrContent)
        s.status = "waiting"
        s.message = "请使用" + (PAN_META[pan]?.get("app") ?: "对应APP") + "扫码"
        sessionSecrets[s.id] = mutableMapOf("token" to token, "cid" to cid.toString(), "requestId" to reqId)
    }

    private val sessionSecrets = ConcurrentHashMap<String, MutableMap<String, String>>()

    // ---------- Baidu ----------
    private fun prepareBaidu(s: Session, client: OkHttpClient) {
        val gid = UUID.randomUUID().toString().uppercase()
        val u = "https://passport.baidu.com/v2/api/getqrcode?lp=pc&qrloginfrom=pc&tpl=netdisk&gid=$gid"
        val body = client.newCall(Request.Builder().url(u).header("User-Agent", UA).header("Referer", "https://passport.baidu.com/v2/?login").get().build()).execute().use { it.body?.string().orEmpty() }
        val obj = JSONObject(body)
        val sign = obj.optString("sign")
        require(sign.isNotEmpty()) { "百度未返回 sign: " + body.take(120) }
        s.qrContent = "https://wappass.baidu.com/wp/?qrlogin&t=${System.currentTimeMillis()}&error=0&sign=$sign&cmd=login&lp=pc&adapter=3&qrloginfrom=pc"
        s.qrDataUrl = qrPngDataUrl(s.qrContent)
        s.status = "waiting"
        s.message = "请使用百度网盘APP扫码"
        sessionSecrets[s.id] = mutableMapOf("sign" to sign, "gid" to gid)
    }

    // ---------- Bilibili ----------
    private fun prepareBili(s: Session, client: OkHttpClient) {
        val body = client.newCall(Request.Builder().url("https://passport.bilibili.com/x/passport-login/web/qrcode/generate").header("User-Agent", UA).get().build()).execute().use { it.body?.string().orEmpty() }
        val obj = JSONObject(body)
        val d = obj.optJSONObject("data") ?: throw IllegalStateException("B站返回异常")
        val url = d?.optString("url").orEmpty()
        val qk = d?.optString("qrcode_key").orEmpty()
        require(url.isNotEmpty() && qk.isNotEmpty()) { "B站二维码字段缺失" }
        s.qrContent = url
        s.qrDataUrl = qrPngDataUrl(url)
        s.status = "waiting"
        s.message = "请使用哔哩哔哩APP扫码"
        sessionSecrets[s.id] = mutableMapOf("qkey" to qk)
    }

    // ---------- Workers ----------
    private fun exchangeUcTicket(pan: String, dom: String, client: OkHttpClient, jar: SessionCookieJar, st: String): String? {
        if (st.isBlank()) return null
        val home = if (pan == "uc") "https://drive.uc.cn/" else "https://pan.quark.cn/"
        val infoUrl = (if (pan == "uc") "https://drive.uc.cn/account/info" else "https://pan.quark.cn/account/info") +
            "?st=" + enc(st) + "&lw=scan&fr=pc&platform=pc"
        try {
            val r = client.newCall(Request.Builder().url(infoUrl).header("User-Agent", UA).header("Referer", home).get().build()).execute()
            r.use { resp ->
                val lines = resp.headers("Set-Cookie")
                jar.absorbRaw(lines)
                try {
                    val cookies = Cookie.parseAll(resp.request.url, resp.headers)
                    if (cookies.isNotEmpty()) jar.saveFromResponse(resp.request.url, cookies)
                } catch (_: Throwable) {}
                val txt = resp.body?.string() ?: ""
                val j = runCatching { JSONObject(txt) }.getOrNull()
                val ckField = j?.optString("cookie") ?: ""
                if (!ckField.isNullOrBlank()) jar.absorbCookieString(ckField)
            }
        } catch (_: Throwable) {}
        try {
            val r2 = client.newCall(Request.Builder().url(home).header("User-Agent", UA).header("Referer", home).get().build()).execute()
            r2.use { resp ->
                jar.absorbRaw(resp.headers("Set-Cookie"))
                try { jar.saveFromResponse(resp.request.url, Cookie.parseAll(resp.request.url, resp.headers)) } catch (_: Throwable) {}
            }
        } catch (_: Throwable) {}
        val merged = LinkedHashMap<String, String>()
        for (src in listOf(jar.mergedCookieString(), jar.cookieString(dom))) {
            for (part in src.split(";")) {
                val t = part.trim(); val eq = t.indexOf('=')
                if (eq > 0) merged[t.substring(0, eq).trim()] = t.substring(eq + 1).trim()
            }
        }
        val out = merged.entries.joinToString("; ") { it.key + "=" + it.value }
        return if (validForPan(pan, out)) out else null
    }

    private fun runUcBiliBaiduWorker(s: Session, client: OkHttpClient, jar: SessionCookieJar) {
        val sec = sessionSecrets[s.id] ?: return
        val deadline = System.currentTimeMillis() + 180_000L
        while (!s.cancelled && System.currentTimeMillis() < deadline) {
            if (s.status == "success" || s.status == "expired" || s.status == "error") break
            try {
                when (s.pan) {
                    "quark", "uc" -> {
                        val cid = sec["cid"] ?: if (s.pan == "uc") "381" else "532"
                        val cidInt = cid.toIntOrNull() ?: 532
                        val reqId = sec["requestId"] ?: ""
                        val home = if (s.pan == "uc") "https://drive.uc.cn/" else "https://pan.quark.cn/"
                        val dom = if (s.pan == "uc") ".uc.cn" else ".quark.cn"
                        val pu = "https://uop.quark.cn/cas/ajax/getServiceTicketByQrcodeToken?client_id=$cidInt&v=1.2&token=${enc(sec["token"] ?: "")}&request_id=${enc(reqId)}"
                        val txt = client.newCall(Request.Builder().url(pu).header("User-Agent", UA).header("Referer", home).get().build()).execute().use { it.body?.string().orEmpty() }
                        val o = runCatching { JSONObject(txt) }.getOrNull()
                        val stCode = o?.optInt("status", -1) ?: -1
                        if (stCode == 2000000 || stCode == 200) {
                            val dObj = o?.optJSONObject("data")
                            val mObj = dObj?.optJSONObject("members")
                            val st = mObj?.optString("service_ticket").orEmpty().ifEmpty {
                                mObj?.optString("serviceTicket").orEmpty()
                            }.ifEmpty { dObj?.optString("service_ticket").orEmpty() }
                            if (st.isNotEmpty()) {
                                s.confirmed = true
                                s.status = "syncing"
                                s.message = "手机已确认，正在获取登录信息…"
                                s.ticketAttempts++
                                // Official exchange: GET pan.quark.cn/account/info?st=... sets __pus/__puus/kps via Set-Cookie
                                val infoUrl = if (s.pan == "uc") "https://drive.uc.cn/account/info?st=" else "https://pan.quark.cn/account/info?st="
                                val fullInfo = infoUrl + enc(st) + "&lw=scan&fr=pc&platform=pc"
                                runCatching {
                                    client.newCall(Request.Builder().url(fullInfo).header("User-Agent", UA).header("Referer", home).header("Accept", "*/*").get().build()).execute().use { r ->
                                        jar.absorbRaw(r.headers("Set-Cookie"), r.body?.string().orEmpty())
                                    }
                                }
                                if (!jar.hasKps()) {
                                    runCatching {
                                        val casU = "https://uop.quark.cn/cas/ajax/loginByServiceTicket?client_id=$cidInt&v=1.2&service_ticket=${enc(st)}&uc_param_str="
                                        client.newCall(Request.Builder().url(casU).header("User-Agent", UA).header("Referer", home).get().build()).execute().use { r ->
                                            jar.absorbRaw(r.headers("Set-Cookie"), r.body?.string().orEmpty())
                                        }
                                    }
                                }
                                if (!jar.hasKps()) {
                                    val authU = (if (s.pan == "uc") "https://drive.uc.cn/1/clouddrive/auth/login?pr=ucpro&fr=pc&service_ticket=" else "https://drive-pc.quark.cn/1/clouddrive/auth/login?pr=ucpro&fr=pc&service_ticket=") + enc(st)
                                    runCatching {
                                        client.newCall(Request.Builder().url(authU).header("User-Agent", UA).header("Referer", home).get().build()).execute().use { r ->
                                            jar.absorbRaw(r.headers("Set-Cookie"), r.body?.string().orEmpty())
                                        }
                                    }
                                }
                                runCatching {
                                    client.newCall(Request.Builder().url(home + "account/info?fr=pc&platform=pc").header("User-Agent", UA).header("Referer", home).get().build()).execute().use { r ->
                                        jar.absorbRaw(r.headers("Set-Cookie"), r.body?.string().orEmpty())
                                    }
                                }
                                val merged = mergeCookieStrings(jar.mergedCookieString(), jar.cookieString(dom))
                                if (validForPan(s.pan, merged)) {
                                    finishSuccess(s, merged)
                                    break
                                }
                                if (s.ticketAttempts >= 2) {
                                    s.status = "error"
                                    s.message = "换取 Cookie 未完成，请点击刷新二维码重试或改用「网页授权登录」"
                                    break
                                }
                                s.lastTicket = ""
                                Thread.sleep(1500L)
                            } else {
                                // Confirmed but empty ticket (token already consumed or transient)
                                val cmCk = readDomainCookieFromManager(s.pan)
                                if (validForPan(s.pan, cmCk)) { finishSuccess(s, cmCk); break }
                                if (!s.confirmed) { s.confirmed = true }
                                s.status = "syncing"
                                s.message = "手机已确认，正在同步登录状态…"
                                if (s.ticketAttempts >= 4) {
                                    s.status = "error"
                                    s.message = "同步超时，请点击刷新二维码重新扫码"
                                    break
                                }
                                s.ticketAttempts++
                                Thread.sleep(1500L)
                            }
                        } else if (stCode == 50004004) {
                            if (!s.confirmed) { s.status = "scanned"; s.message = "已扫码，请在手机上确认登录" }
                            Thread.sleep(1100L)
                        } else if (stCode == 50004001) {
                            if (!s.confirmed) { s.status = "waiting"; s.message = "请使用" + (PAN_META[s.pan]?.get("app") ?: "夸克APP") + "扫码" }
                            Thread.sleep(1100L)
                        } else if (stCode == 50004002) {
                            if (s.status != "expired") { s.status = "expired"; s.message = "二维码已过期，请点击刷新二维码" }
                            break
                        } else if (stCode == 50004003) {
                            s.status = "expired"; s.message = "已在手机上取消登录，请刷新二维码重试"
                            break
                        } else {
                            if (!s.confirmed) { s.status = "waiting"; s.message = "请使用" + (PAN_META[s.pan]?.get("app") ?: "对应APP") + "扫码" }
                            Thread.sleep(1200L)
                        }
                    }
                    "baidu" -> {
                        val sign = sec["sign"] ?: ""
                        val gid = sec["gid"] ?: ""
                        val bu = "https://passport.baidu.com/channel/unicast?channel_id=${enc(sign)}&gid=${enc(gid)}&tpl=netdisk&_sdkFrom=1&apiver=v3&tt=${System.currentTimeMillis()}"
                        val txt = client.newCall(Request.Builder().url(bu).header("User-Agent", UA).header("Referer", "https://passport.baidu.com/v2/?login").get().build()).execute().use { it.body?.string().orEmpty() }
                        val o = runCatching { JSONObject(txt) }.getOrNull()
                        val errno = o?.optInt("errno", -99) ?: -99
                        if (errno == 0) {
                            val cvRaw = o?.opt("channel_v")
                            val cv: JSONObject? = when (cvRaw) {
                                is JSONObject -> cvRaw
                                is String -> runCatching { JSONObject(cvRaw) }.getOrNull()
                                else -> null
                            }
                            val cvStatus = cv?.optString("status") ?: ""
                            if (cvStatus == "1") {
                                if (s.status != "scanned") { s.status = "scanned"; s.message = "已扫码，请在手机上点击确认登录" }
                            } else if (cvStatus == "0") {
                                val v = cv?.optString("v").orEmpty()
                                var uStr = cv?.optString("u").orEmpty()
                                uStr = runCatching { URLDecoder.decode(uStr, "UTF-8") }.getOrDefault(uStr)
                                if (v.isNotEmpty()) {
                                    val ck = exchangeBaiduBduss(client, v, uStr, jar)
                                    if (ck.isNotEmpty()) {
                                        finishSuccess(s, ck)
                                        break
                                    } else {
                                        // channel_v.v might itself already be BDUSS
                                        if (v.length >= 100 && !v.contains(" ")) {
                                            finishSuccess(s, "BDUSS=$v")
                                            break
                                        }
                                    }
                                }
                            }
                        } else if (errno == -1 || errno == 50000 || errno == 3) {
                            s.status = "expired"; s.message = "二维码已过期，请点击刷新二维码"
                            break
                        }
                    }
                    "bili" -> {
                        val qk = sec["qkey"] ?: ""
                        val pu = "https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=$qk"
                        val txt = client.newCall(Request.Builder().url(pu).header("User-Agent", UA).get().build()).execute().use { it.body?.string().orEmpty() }
                        val o = runCatching { JSONObject(txt) }.getOrNull()
                        val d = o?.optJSONObject("data")
                        val dc = d?.optInt("code", -1) ?: -1
                        when (dc) {
                            0 -> {
                                val url = d?.optString("url").orEmpty()
                                val qs = parseUrlQuery(url)
                                val sess = jar.get("SESSDATA").ifEmpty { qs["SESSDATA"].orEmpty() }
                                val jct = jar.get("bili_jct").ifEmpty { qs["bili_jct"].orEmpty() }
                                val uid = jar.get("DedeUserID").ifEmpty { qs["DedeUserID"].orEmpty() }
                                if (sess.isNotEmpty()) {
                                    val ck = "SESSDATA=$sess" + (if (jct.isNotEmpty()) "; bili_jct=$jct" else "") + (if (uid.isNotEmpty()) "; DedeUserID=$uid" else "")
                                    finishSuccess(s, ck)
                                } else { s.status = "error"; s.message = "登录成功但未取到 SESSDATA，可尝试手动粘贴 Cookie" }
                                break
                            }
                            86090 -> { s.status = "scanned"; s.message = "已扫码，请在手机上确认登录" }
                            86038, 86039 -> { s.status = "expired"; s.message = "二维码已过期，请点击刷新二维码"; break }
                        }
                    }
                }
            } catch (_: Throwable) {
                // transient network errors: continue polling
            }
            Thread.sleep(2000L)
        }
        if (!s.cancelled && s.status in listOf("waiting", "scanned")) {
            s.status = "expired"; s.message = "二维码已超时，请点击刷新二维码"
        }
        sessionSecrets.remove(s.id)
    }

    private fun findCookieField(cookieStr: String, key: String): String {
        for (kv in cookieStr.split(";")) {
            val t = kv.trim()
            if (t.startsWith("$key=")) return t.substringAfter("=")
        }
        return ""
    }

    private fun mergeCookieStrings(a: String, b: String): String {
        val map = LinkedHashMap<String, String>()
        for (src in listOf(a, b)) {
            for (part in src.split(";")) {
                val t = part.trim()
                val i = t.indexOf('=')
                if (i > 0) map[t.substring(0, i).trim()] = t.substring(i + 1).trim()
            }
        }
        return map.entries.joinToString("; ") { it.key + "=" + it.value }
    }

    private fun readDomainCookieFromManager(pan: String): String {
        return try {
            val cm = android.webkit.CookieManager.getInstance()
            val dom = PAN_META[pan]?.get("domain")?.trimStart('.') ?: return ""
            cm.getCookie("https://$dom/") ?: ""
        } catch (_: Throwable) { "" }
    }

    private fun exchangeQuarkTicket(client: OkHttpClient, cid: String, st: String, jar: SessionCookieJar, retry: Boolean = false) {
        val isUc = cid == "381"
        val referer = if (isUc) "https://drive.uc.cn/" else "https://pan.quark.cn/"
        fun execAbsorb(req: Request) {
            runCatching {
                client.newCall(req).execute().use { r ->
                    val txt = r.body?.string().orEmpty()
                    jar.absorbRaw(r.headers("Set-Cookie"), txt)
                }
            }
        }
        // Primary official CAS endpoint (GET with uc_param_str empty, matching official web client)
        execAbsorb(Request.Builder()
            .url("https://uop.quark.cn/cas/ajax/loginByServiceTicket?client_id=$cid&service_ticket=${enc(st)}&uc_param_str=")
            .header("User-Agent", UA).header("Referer", referer).header("Accept", "application/json, text/plain, */*").get().build())
        if (!jar.hasKps() || retry) {
            runCatching {
                val form = "client_id=$cid&service_ticket=${enc(st)}&uc_param_str=".toRequestBody("application/x-www-form-urlencoded".toMediaType())
                client.newCall(Request.Builder().url("https://uop.quark.cn/cas/ajax/loginByServiceTicket")
                    .header("User-Agent", UA).header("Referer", referer).post(form).build()).execute().use { it.body?.string() }
            }
        }
        // Visit pan web root to pick up supplemental domain cookies
        runCatching {
            client.newCall(Request.Builder().url(referer).header("User-Agent", UA).header("Referer", referer).get().build()).execute().use { it.body?.string() }
        }
        if (!jar.hasKps()) {
            val fallback = if (isUc) listOf(
                "https://drive.uc.cn/1/clouddrive/auth/login?pr=ucpro&fr=pc&service_ticket=${enc(st)}"
            ) else listOf(
                "https://drive-pc.quark.cn/1/clouddrive/auth/login?pr=ucpro&fr=pc&service_ticket=${enc(st)}"
            )
            for (u in fallback) {
                runCatching {
                    client.newCall(Request.Builder().url(u).header("User-Agent", UA).header("Referer", referer).get().build()).execute().use { it.body?.string() }
                }
            }
        }
    }

    private fun exchangeBaiduBduss(client: OkHttpClient, v: String, uStr: String, jar: SessionCookieJar): String {
        val ts = System.currentTimeMillis()
        val uEnc = enc(uStr)
        val candidates = listOf(
            "https://passport.baidu.com/v2/api/bdusslogin?callback=jsonp_${ts}&tt=$ts&bduss=${enc(v)}&u=$uEnc&qrcode=1&tpl=netdisk&loginVersion=v4",
            "https://passport.baidu.com/v3/login/main/qrbdusslogin?tt=$ts&loginVersion=v4&tpl=netdisk&bduss=${enc(v)}&u=$uEnc&qrcode=1"
        )
        for (u in candidates) {
            runCatching {
                client.newCall(Request.Builder().url(u).header("User-Agent", UA).header("Referer", "https://passport.baidu.com/v2/?login&tpl=netdisk").get().build()).execute().use { r ->
                    val txt = r.body?.string().orEmpty()
                    val bduss = jar.get("BDUSS")
                    if (bduss.isNotEmpty()) {
                        val st = jar.get("STOKEN")
                        val pt = jar.get("PTOKEN")
                        return "BDUSS=$bduss" + (if (st.isNotEmpty()) "; STOKEN=$st" else "") + (if (pt.isNotEmpty()) "; PTOKEN=$pt" else "")
                    }
                    if (txt.contains("\"errno\":1") || txt.contains("310005")) return ""
                }
            }
        }
        return if (v.length >= 80) "BDUSS=$v" else ""
    }

    private fun finishSuccess(s: Session, cookie: String) {
        persistCookie(s.pan, cookie, true)
        s.status = "success"
        s.message = "登录成功，Cookie 已自动保存"
    }

    private fun parseUrlQuery(url: String): Map<String, String> {
        val idx = url.indexOf('?')
        if (idx < 0) return emptyMap()
        val out = HashMap<String, String>()
        for (pair in url.substring(idx + 1).split("&")) {
            val i = pair.indexOf('=')
            if (i > 0) {
                val k = runCatching { URLDecoder.decode(pair.substring(0, i), "UTF-8") }.getOrDefault(pair.substring(0, i))
                val v = runCatching { URLDecoder.decode(pair.substring(i + 1), "UTF-8") }.getOrDefault(pair.substring(i + 1))
                out[k] = v
            }
        }
        return out
    }

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    // ---------- Pure-Kotlin QR PNG generation (works on Android, Windows JVM, and unit tests) ----------
    private val b64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

    private fun base64(bytes: ByteArray): String {
        val sb = StringBuilder((bytes.size + 2) / 3 * 4)
        var i = 0
        while (i < bytes.size) {
            val b0 = bytes[i].toInt() and 0xFF
            val b1 = if (i + 1 < bytes.size) bytes[i + 1].toInt() and 0xFF else 0
            val b2 = if (i + 2 < bytes.size) bytes[i + 2].toInt() and 0xFF else 0
            sb.append(b64Alphabet[b0 ushr 2])
            sb.append(b64Alphabet[((b0 and 0x03) shl 4) or (b1 ushr 4)])
            sb.append(if (i + 1 < bytes.size) b64Alphabet[((b1 and 0x0F) shl 2) or (b2 ushr 6)] else '=')
            sb.append(if (i + 2 < bytes.size) b64Alphabet[b2 and 0x3F] else '=')
            i += 3
        }
        return sb.toString()
    }

    fun qrPngDataUrl(content: String): String {
        val hints = hashMapOf<EncodeHintType, Any>(EncodeHintType.MARGIN to 2, EncodeHintType.CHARACTER_SET to "UTF-8")
        val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 512, 512, hints)
        val w = matrix.width
        val h = matrix.height
        // raw scanlines: filter byte (0) + RGB triplets (white background, near-black dark modules)
        val raw = ByteArray((w * 3 + 1) * h)
        var pos = 0
        for (y in 0 until h) {
            raw[pos++] = 0
            for (x in 0 until w) {
                val dark = matrix[x, y]
                raw[pos++] = (if (dark) 24 else 255).toByte()
                raw[pos++] = (if (dark) 26 else 255).toByte()
                raw[pos++] = (if (dark) 34 else 255).toByte()
            }
        }
        val deflater = Deflater(9)
        deflater.setInput(raw)
        deflater.finish()
        val comp = ByteArrayOutputStream()
        val buf = ByteArray(4096)
        while (!deflater.finished()) {
            val n = deflater.deflate(buf)
            comp.write(buf, 0, n)
        }
        deflater.end()
        val png = ByteArrayOutputStream()
        png.write(byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10))
        val ihdr = ByteArray(13)
        ByteBuffer.wrap(ihdr).putInt(w).putInt(h).put(8.toByte()).put(2.toByte()).put(0.toByte()).put(0.toByte()).put(0.toByte())
        writeChunk(png, "IHDR", ihdr)
        writeChunk(png, "IDAT", comp.toByteArray())
        writeChunk(png, "IEND", ByteArray(0))
        return "data:image/png;base64," + base64(png.toByteArray())
    }

    private fun writeChunk(out: ByteArrayOutputStream, type: String, data: ByteArray) {
        val lenB = ByteArray(4); ByteBuffer.wrap(lenB).putInt(data.size)
        out.write(lenB)
        val tb = type.toByteArray(Charsets.US_ASCII)
        out.write(tb)
        out.write(data)
        val crc = CRC32()
        crc.update(tb); crc.update(data)
        val cb = ByteArray(4); ByteBuffer.wrap(cb).putInt(crc.value.toInt())
        out.write(cb)
    }
}

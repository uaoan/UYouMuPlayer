package com.umovie.core

import okhttp3.FormBody
import okhttp3.Headers
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLDecoder
import java.util.concurrent.TimeUnit

/**
 * 蓝奏云（pc.woozooo.com）核心 API 的 Kotlin 版本，由用户提供的蓝奏云 API 移植而来。
 * 支持登录、文件夹/文件列表、创建/删除、上传、分享页解析与直链下载，自动处理 acw_sc__v2 人机校验。
 */
class LanzouClient(private val sessionFile: File) {
    companion object {
        private const val UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        private const val ORIGIN = "https://pc.woozooo.com"
        private const val DOUPLOAD_URL = "$ORIGIN/doupload.php"
        private const val MYDISK_URL = "$ORIGIN/mydisk.php?item=files&action=index"
        private const val LOGIN_URL = "https://up.woozooo.com/mlogin.php"
        private const val UPLOAD_URL = "$ORIGIN/html5up.php"
        private val POS = intArrayOf(15, 35, 29, 24, 33, 16, 1, 38, 10, 9, 19, 31, 40, 27, 22, 23, 25, 13, 6, 11,
            39, 18, 20, 8, 14, 21, 32, 26, 2, 30, 7, 4, 17, 5, 3, 28, 34, 37, 12, 36)
        private const val SEED = "3000176000856006061501533003690027800375"
        private val arg1Regex = Regex("arg1\\s*=\\s*'([0-9A-Fa-f]{10,})'")
        fun acwScV2(arg1: String): String {
            require(arg1.length >= 2) { "acw_sc__v2: arg1 无效" }
            val chars = arrayOfNulls<Char>(POS.size)
            for (i in arg1.indices) {
                val pos = POS.indexOf(i + 1).let { if (it == -1) POS.size - 1 else it }
                chars[pos] = arg1[i]
            }
            val scrambled = chars.joinToString("") { it?.toString() ?: "" }
            val sb = StringBuilder()
            val len = minOf(scrambled.length, SEED.length)
            var i = 0
            while (i + 1 < len) {
                val a = scrambled.substring(i, i + 2).toInt(16)
                val b = SEED.substring(i, i + 2).toInt(16)
                sb.append(String.format("%02x", a xor b))
                i += 2
            }
            return sb.toString()
        }
        fun extractArg1(text: String?): String? {
            if (text.isNullOrEmpty() || !text.contains("acw_sc__v2")) return null
            return arg1Regex.find(text)?.groupValues?.getOrNull(1)
        }
        private fun decodeEntities(s: String?): String = (s ?: "")
            .replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&#0?39;".toRegex(), "'").replace("&nbsp;", " ")
        private fun stripComments(html: String): String = html.replace(Regex("<!--[\\s\\S]*?-->"), "").replace(Regex("/\\*[\\s\\S]*?\\*/"), "")
        private fun sizeToBytes(text: String): Long {
            val m = text.replace(",", "").trim()
            val mm = Regex("^([\\d.]+)\\s*([BKMGTP]?)", RegexOption.IGNORE_CASE).find(m) ?: return 0
            val n = mm.groupValues[1].toDoubleOrNull() ?: return 0
            val pow = when (mm.groupValues[2].uppercase()) { "K" -> 1; "M" -> 2; "G" -> 3; "T" -> 4; "P" -> 5; else -> 0 }
            return Math.round(n * Math.pow(1024.0, pow.toDouble()))
        }
        private fun resolveUrl(base: String, rel: String): String {
            rel.trim().let { r ->
                if (r.startsWith("http://", true) || r.startsWith("https://", true)) return r
                if (r.startsWith("//")) return "https:$r"
            }
            return base.toHttpUrlOrNull()?.resolve(rel)?.toString() ?: rel
        }
        private fun sanitizeFolderName(name: String): String = name.replace(Regex("[\\\\/:*?\"<>|\\r\\n\\t]"), "").replace(Regex("\\s+"), "_").trim()
    }

    private val noRedirect: OkHttpClient = Http.client.newBuilder()
        .followRedirects(false).followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(25, TimeUnit.SECONDS).writeTimeout(25, TimeUnit.SECONDS).build()
    private val slow: OkHttpClient = Http.client.newBuilder()
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(150, TimeUnit.SECONDS).writeTimeout(150, TimeUnit.SECONDS).build()

    val cookies: MutableMap<String, String> = LinkedHashMap()
    var uid: String = ""; private set
    var vei: String = ""; private set
    var username: String = ""; private set
    var lastErrorCode: String = ""; private set

    init { loadSession() }

    fun isLoggedIn(): Boolean = !cookies["ylogin"].isNullOrEmpty() || !cookies["phpdisk_info"].isNullOrEmpty()

    private fun loadSession() {
        runCatching {
            if (!sessionFile.isFile) return
            val o = JSONObject(sessionFile.readText(Charsets.UTF_8))
            val c = o.optJSONObject("cookies") ?: JSONObject()
            for (k in c.keys()) cookies[k] = c.optString(k)
            uid = o.optString("uid", "")
            vei = o.optString("vei", "")
            username = o.optString("username", "")
        }
    }
    private fun saveSession() {
        runCatching {
            val c = JSONObject(); for ((k, v) in cookies) if (v.isNotEmpty()) c.put(k, v)
            val o = JSONObject().put("cookies", c).put("uid", uid).put("vei", vei).put("username", username)
            sessionFile.parentFile?.mkdirs(); sessionFile.writeText(o.toString(), Charsets.UTF_8)
        }
    }
    fun clearSession() {
        cookies.clear(); uid = ""; vei = ""; username = ""; lastErrorCode = ""
        runCatching { sessionFile.delete() }
    }
    private fun cookieHeader(extra: String? = null): String {
        val parts = ArrayList<String>()
        for ((k, v) in cookies) if (v.isNotEmpty()) parts.add("$k=$v")
        if (!extra.isNullOrEmpty()) parts.add(extra)
        return parts.joinToString("; ")
    }
    private fun absorb(res: Response) {
        val list = res.headers.values("Set-Cookie")
        if (list.isEmpty()) {
            val raw = res.header("Set-Cookie") ?: return
            absorbOne(raw); return
        }
        list.forEach { absorbOne(it) }
    }
    private fun absorbOne(raw: String) {
        val first = raw.substringBefore(';')
        val i = first.indexOf('=')
        if (i <= 0) return
        val name = first.substring(0, i).trim(); val value = first.substring(i + 1).trim()
        if (name.isNotEmpty()) cookies[name] = value
    }
    private data class RawResponse(val status: Int, val text: String, val bytes: ByteArray?, val headers: Headers, val finalUrl: String)

    private fun execute(url: String, method: String = "GET", headers: Map<String, String> = emptyMap(), form: Map<String, String>? = null,
                        bodyFactory: (() -> RequestBody)? = null, follow: Boolean = true, timeoutSlow: Boolean = false, maxBytes: Long = 64L * 1024 * 1024): RawResponse {
        val builder = Request.Builder().url(url)
        builder.header("User-Agent", UA)
        builder.header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
        for ((k, v) in headers) if (v.isNotEmpty()) builder.header(k, v)
        val requestBody: RequestBody? = when {
            bodyFactory != null -> bodyFactory()
            form != null -> {
                val fb = FormBody.Builder(); for ((k, v) in form) fb.add(k, v); fb.build()
            }
            method != "GET" && method != "HEAD" -> ByteArray(0).toRequestBody(null)
            else -> null
        }
        if (requestBody != null) builder.method(method, requestBody) else builder.method(method, null)
        val client = if (follow) (if (timeoutSlow) slow else Http.client) else noRedirect
        val res = client.newCall(builder.build()).execute()
        res.use { r ->
            absorb(r)
            val body = r.body
            val ct = r.header("Content-Type") ?: ""
            val binary = maxBytes > 0 && (ct.contains("octet-stream", true) || ct.contains("zip", true) || ct.contains("download", true))
            val bytes: ByteArray? = if (binary) {
                val b = body?.bytes() ?: ByteArray(0)
                require(b.size <= maxBytes) { "蓝奏云返回文件超过大小限制" }
                b
            } else null
            val text = bytes?.let { "" } ?: (body?.string() ?: "")
            require(text.length <= 16 * 1024 * 1024 || bytes != null) { "蓝奏云响应过大" }
            return RawResponse(r.code, text, bytes, r.headers, r.request.url.toString())
        }
    }

    private fun requestText(url: String, method: String = "GET", headers: Map<String, String> = emptyMap(), form: Map<String, String>? = null,
                            bodyFactory: (() -> RequestBody)? = null, follow: Boolean = true, sendSession: Boolean = true,
                            cookieOverride: String? = null, persistSession: Boolean = true, maxRetries: Int = 4, timeoutSlow: Boolean = false, handleWaf: Boolean = true): RawResponse {
        var lastMsg = "被蓝奏云人机校验拦截，请稍后重试"
        for (attempt in 0 until maxRetries) {
            val h = HashMap(headers)
            if (!h.containsKey("Referer")) h["Referer"] = "$ORIGIN/mydisk.php"
            val cookie = when {
                cookieOverride != null -> cookieOverride
                sendSession -> cookieHeader()
                else -> ""
            }
            if (cookie.isNotEmpty()) h["Cookie"] = cookie
            val res = try { execute(url, method, h, form, bodyFactory, follow, timeoutSlow) } catch (e: java.net.SocketTimeoutException) {
                throw IllegalStateException("请求蓝奏云超时，请检查网络后重试")
            } catch (e: java.io.IOException) {
                throw IllegalStateException("无法连接蓝奏云：${e.message ?: "网络错误"}")
            }
            val arg1 = extractArg1(res.text)
            if (arg1 != null && handleWaf) {
                cookies["acw_sc__v2"] = acwScV2(arg1)
                continue
            }
            if (isLoggedIn() && persistSession && cookieOverride == null) saveSession()
            return res
        }
        lastErrorCode = "WAF_BLOCKED"
        throw IllegalStateException(lastMsg)
    }
    private fun parseJson(text: String, label: String): JSONObject = try { JSONObject(text) } catch (e: Exception) {
        throw IllegalStateException("${label}返回了无法解析的内容：${text.take(120)}")
    }

    fun login(user: String, pass: String): JSONObject {
        val u = user.trim()
        require(u.isNotEmpty() && pass.isNotEmpty()) { "请输入蓝奏云账号和密码" }
        clearSession()
        val form = linkedMapOf("task" to "3", "uid" to u, "pwd" to pass, "setSessionId" to "", "setSig" to "", "setScene" to "", "setTocen" to "", "formhash" to "")
        val res = requestText(LOGIN_URL, "POST", mapOf("Origin" to ORIGIN, "Referer" to "$ORIGIN/"), form, follow = false, persistSession = false)
        val data = try { JSONObject(res.text) } catch (e: Exception) { throw IllegalStateException("登录接口返回异常，请稍后重试") }
        if (data.optInt("zt", -1) != 1) {
            val msg = data.optString("info").ifBlank { "账号或密码错误" }
            clearSession(); throw IllegalStateException(msg)
        }
        if (!isLoggedIn()) { clearSession(); throw IllegalStateException("登录响应中缺少会话凭证，请稍后重试") }
        uid = if (data.has("id") && !data.isNull("id")) data.optString("id") else ""
        username = data.optString("username").ifBlank { u }
        try { loadUidVei() } catch (e: Exception) {
            if (uid.isBlank()) uid = cookies["ylogin"] ?: ""
        }
        if (username.isBlank()) username = u
        saveSession()
        return JSONObject().put("loggedIn", true).put("username", username).put("uid", uid)
    }

    fun logout() {
        runCatching { requestText("$ORIGIN/account.php?action=logout", persistSession = false) }
        clearSession()
    }

    private fun loadUidVei() {
        val res = requestText(MYDISK_URL, follow = false, persistSession = false)
        if (res.status in 300..399) throw IllegalStateException("登录状态已失效，请重新登录")
        val html = stripComments(res.text)
        val map = jsMap(html)
        var u = map["uid"] ?: ""
        if (u.isBlank()) {
            val m = Regex("[?&]uid=(\\d+)").find(html) ?: Regex("\\buid\\s*[=:]\\s*['\"]?(\\d+)").find(html)
            if (m != null) u = m.groupValues[1]
        }
        if (u.isBlank() && !cookies["ylogin"].isNullOrEmpty()) u = cookies["ylogin"]!!
        val v = map["vei"] ?: ""
        if (u.isNotBlank()) uid = u
        if (v.isNotBlank()) vei = v
    }
    private fun jsMap(text: String): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        val re = Regex("(['\"])([A-Za-z_$][\\w$]*)\\1\\s*:\\s*(['\"])([^'\"]*)\\3")
        for (m in re.findAll(text)) out[m.groupValues[2]] = m.groupValues[4]
        return out
    }
    private fun ensureLogin() {
        if (!isLoggedIn()) {
            lastErrorCode = "NOT_LOGGED_IN"
            throw IllegalStateException("尚未登录蓝奏云，请先登录账号")
        }
    }
    private fun doupload(params: Map<String, String>): JSONObject {
        ensureLogin()
        val qs = ArrayList<String>()
        if (uid.isNotEmpty()) qs.add("uid=" + java.net.URLEncoder.encode(uid, "UTF-8"))
        if (vei.isNotEmpty()) qs.add("vei=" + java.net.URLEncoder.encode(vei, "UTF-8"))
        val url = if (qs.isEmpty()) DOUPLOAD_URL else "$DOUPLOAD_URL?${qs.joinToString("&")}"
        val res = requestText(url, "POST", mapOf("X-Requested-With" to "XMLHttpRequest", "Origin" to ORIGIN, "Referer" to "$ORIGIN/mydisk.php?item=files&action=index"), params)
        val data = parseJson(res.text, "doupload.php")
        if (data.optInt("zt", -1) == 9) { lastErrorCode = "AUTH_EXPIRED"; throw IllegalStateException("登录状态已失效，请重新登录") }
        return data
    }
    private fun folderList(folderId: String): List<JSONObject> {
        val data = doupload(mapOf("task" to "47", "folder_id" to folderId))
        val arr = data.optJSONArray("text") ?: JSONArray()
        val out = ArrayList<JSONObject>()
        for (i in 0 until arr.length()) {
            val raw = arr.optJSONObject(i) ?: continue
            if (raw.isNull("fol_id")) continue
            out.add(JSONObject().put("id", raw.optString("fol_id")).put("name", decodeEntities(raw.optString("name"))))
        }
        return out
    }
    private fun fileList(folderId: String): List<JSONObject> {
        val out = ArrayList<JSONObject>()
        var pg = 1
        for (guard in 0 until 60) {
            val data = doupload(mapOf("task" to "5", "folder_id" to folderId, "pg" to pg.toString()))
            val arr = data.optJSONArray("text") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val raw = arr.optJSONObject(i) ?: continue
                if (raw.isNull("id")) continue
                val name = decodeEntities(raw.optString("name_all").ifBlank { raw.optString("name") })
                val sizeText = raw.optString("size").replace(",", "").trim()
                out.add(JSONObject().put("id", raw.optString("id")).put("name", name).put("size", sizeText.ifBlank { "0 B" })
                    .put("sizeBytes", sizeToBytes(sizeText)).put("time", raw.optString("time")))
            }
            val more = data.optString("info") == "1" && arr.length() > 0
            if (!more) break
            pg++
        }
        return out
    }

    /** 自动找到或创建「优幕云备份」文件夹。 */
    fun ensureFolder(name: String): JSONObject {
        ensureLogin()
        val clean = sanitizeFolderName(name)
        val existing = folderList("-1").firstOrNull { it.optString("name") == clean }
        if (existing != null) return existing
        val data = doupload(mapOf("task" to "2", "parent_id" to "-1", "folder_name" to clean, "folder_description" to "优幕云备份中心"))
        if (data.optInt("zt", -1) != 1) throw IllegalStateException("创建云备份文件夹失败：${data.optString("info").ifBlank { data.optString("inf") }}")
        val text = data.optString("text")
        if (text.isNotBlank() && Regex("^\\d+$").matches(text)) return JSONObject().put("id", text).put("name", clean)
        val again = folderList("-1").firstOrNull { it.optString("name") == clean }
        if (again != null) return again
        throw IllegalStateException("已创建云备份文件夹，但未获取到文件夹 ID")
    }
    fun deleteFile(fileId: String) {
        val data = doupload(mapOf("task" to "6", "file_id" to fileId))
        if (data.optInt("zt", -1) != 1) throw IllegalStateException("删除云端旧备份失败：${data.optString("info").ifBlank { data.optString("inf") }}")
    }
    fun listFolder(folderId: String): JSONObject = JSONObject().put("id", folderId).put("files", JSONArray(fileList(folderId)))

    private fun uploadFile(folderId: String, fileName: String, bytes: ByteArray): JSONObject {
        ensureLogin()
        require(bytes.isNotEmpty()) { "文件内容为空" }
        val name = fileName.replace(Regex("[\\\\/:*?\"<>|\\r\\n]"), "_")
        val qs = ArrayList<String>()
        if (uid.isNotEmpty()) qs.add("uid=" + java.net.URLEncoder.encode(uid, "UTF-8"))
        if (vei.isNotEmpty()) qs.add("vei=" + java.net.URLEncoder.encode(vei, "UTF-8"))
        val url = if (qs.isEmpty()) UPLOAD_URL else "$UPLOAD_URL?${qs.joinToString("&")}"
        val factory: () -> RequestBody = {
            MultipartBody.Builder().setType(MultipartBody.FORM)
                .addFormDataPart("task", "1").addFormDataPart("vie", "2").addFormDataPart("ve", "2")
                .addFormDataPart("id", "WU_FILE_0").addFormDataPart("name", name)
                .addFormDataPart("folder_id_bb_n", folderId)
                .addFormDataPart("upload_file", name, bytes.toRequestBody("application/octet-stream".toMediaType()))
                .build()
        }
        val res = requestText(url, "POST", mapOf("Origin" to ORIGIN, "X-Requested-With" to "XMLHttpRequest", "Referer" to "$ORIGIN/mydisk.php?item=files&action=index"), bodyFactory = factory, persistSession = false, maxRetries = 3, timeoutSlow = true)
        val data = parseJson(res.text, "html5up.php")
        if (data.optInt("zt", -1) == 9) { lastErrorCode = "AUTH_EXPIRED"; throw IllegalStateException("登录状态已失效，请重新登录") }
        if (data.optInt("zt", -1) != 1) {
            val msg = data.optString("info").ifBlank { data.optString("inf").ifBlank { data.optString("text") } }
            throw IllegalStateException("上传到蓝奏云失败：${msg.ifBlank { "未知原因" }}")
        }
        val arr = data.optJSONArray("text")
        val raw = if (arr != null && arr.length() > 0) arr.optJSONObject(0) else null
        return JSONObject().put("id", raw?.optString("id") ?: "").put("name", raw?.optString("name_all")?.ifBlank { name } ?: name)
    }

    private fun shareInfo(fileId: String): String {
        val data = doupload(mapOf("task" to "22", "file_id" to fileId))
        val info = data.optJSONObject("info") ?: throw IllegalStateException("获取分享信息失败：文件不存在或已取消分享")
        val fId = info.optString("f_id")
        if (fId.isBlank() || fId == "i") throw IllegalStateException("获取分享信息失败：文件不存在或已取消分享")
        val base = info.optString("is_newd").ifBlank { info.optString("new_url") }.trimEnd('/')
        if (base.isBlank()) throw IllegalStateException("获取分享信息失败：未返回分享域名")
        return "$base/$fId"
    }
    private data class AjaxCall(val url: String, val data: Map<String, String>)
    private fun parseAjaxCall(src: String): AjaxCall? {
        if (src.isBlank()) return null
        val vars = HashMap<String, String>()
        val varRe = Regex("var\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:'([^']*)'|\"([^\"]*)\"|(-?\\d+(?:\\.\\d+)?))")
        for (m in varRe.findAll(src)) {
            val n = m.groupValues[1]; if (n in vars) continue
            vars[n] = m.groups[2]?.value ?: m.groups[3]?.value ?: m.groupValues[4]
        }
        val urlM = Regex("\\burl\\s*:\\s*['\"]([^'\"]*ajax[^'\"]*\\.php[^'\"]*)['\"]", RegexOption.IGNORE_CASE).find(src)
            ?: Regex("['\"]([^'\"]*\\/?ajax(?:files?|m)?\\.php\\?file=\\d+[^'\"]*)['\"]", RegexOption.IGNORE_CASE).find(src)
            ?: return null
        val dataM = Regex("\\bdata\\s*:\\s*\\{([\\s\\S]*?)\\}").find(src) ?: return null
        val data = LinkedHashMap<String, String>()
        val pairRe = Regex("(['\"]?)([A-Za-z_$][\\w$]*)\\1\\s*:\\s*(?:'([^']*)'|\"([^\"]*)\"|([A-Za-z_$][\\w$]*)|(-?\\d+(?:\\.\\d+)?))")
        for (m in pairRe.findAll(dataM.groupValues[1])) {
            val key = m.groupValues[2]
            val v = when {
                m.groups[3] != null && m.groupValues[3].isNotEmpty() -> m.groupValues[3]
                m.groups[4] != null && m.groupValues[4].isNotEmpty() -> m.groupValues[4]
                m.groups[6] != null && m.groupValues[6].isNotEmpty() -> m.groupValues[6]
                m.groups[5] != null && m.groupValues[5].isNotEmpty() -> vars[m.groupValues[5]] ?: ""
                else -> ""
            }
            data[key] = v
        }
        if (data.isEmpty()) return null
        return AjaxCall(urlM.groupValues[1], data)
    }
    private fun extractJsFunction(html: String, name: String): String {
        var idx = Regex("function\\s+$name\\b").find(html)?.range?.first ?: html.indexOf(name)
        if (idx == -1) return ""
        val brace = html.indexOf('{', idx); if (brace == -1) return ""
        var depth = 0
        for (i in brace until html.length) {
            val c = html[i]
            if (c == '{') depth++ else if (c == '}') { depth--; if (depth == 0) return html.substring(idx, i + 1) }
        }
        return ""
    }
    private fun parseAjaxJson(res: RawResponse): JSONObject = parseJson(res.text, "分享下载接口")
    private fun postShare(ajaxUrl: String, data: Map<String, String>, shareOrigin: String, referer: String): JSONObject {
        val res = requestText(ajaxUrl, "POST", mapOf("Origin" to shareOrigin, "X-Requested-With" to "XMLHttpRequest", "Referer" to referer), data, sendSession = false)
        return parseAjaxJson(res)
    }

    /** 解析文件下载直链（登录后按 fileId 查询分享信息）。 */
    fun resolveDownload(fileId: String): JSONObject {
        ensureLogin()
        val share = shareInfo(fileId)
        val shareOrigin = share.toHttpUrlOrNull()?.let { "${it.scheme}://${it.host}" } ?: throw IllegalStateException("分享链接格式不正确")
        val pageRes = requestText(share, sendSession = false)
        val page = stripComments(pageRes.text)
        if (Regex("取消分享|文件不存在|来晚了|已被删除").containsMatchIn(page) && !page.contains("pwdload") && !page.contains("passwddiv")) {
            throw IllegalStateException("分享链接已失效或文件不存在")
        }
        var linkInfo: JSONObject?
        val needsPwd = page.contains("pwdload") || page.contains("passwddiv")
        if (needsPwd) throw IllegalStateException("该文件设置了提取码，无法自动下载")
        val iframeM = Regex("<iframe[^>]*src=[\"']([^\"']+)[\"']", RegexOption.IGNORE_CASE).find(page)
            ?: throw IllegalStateException("分享页中未找到下载页参数，蓝奏云接口可能已改版")
        val iframeUrl = resolveUrl(share, iframeM.groupValues[1])
        val innerRes = requestText(iframeUrl, sendSession = false)
        val inner = stripComments(innerRes.text)
        val call = parseAjaxCall(inner)
        if (call != null) {
            val ajaxUrl = resolveUrl(iframeUrl, call.url)
            linkInfo = postShare(ajaxUrl, call.data, shareOrigin, iframeUrl)
        } else {
            val fnUrlM = Regex("var\\s+domain[12]\\s*=\\s*'([^']*(?:ajaxfile|ajaxm)\\.php\\?file=\\d+[^']*)'").find(inner)
            val signM = Regex("var\\s+wp_sign\\s*=\\s*'([^']*)'").find(inner)
            val ajaxdataM = Regex("var\\s+ajaxdata\\s*=\\s*'([^']*)'").find(inner)
            if (fnUrlM == null || signM == null || ajaxdataM == null) throw IllegalStateException("下载内页结构无法识别，蓝奏云接口可能已改版")
            val fnUrl = resolveUrl(shareOrigin, fnUrlM.groupValues[1])
            linkInfo = postShare(fnUrl, linkedMapOf("action" to "downprocess", "websignkey" to ajaxdataM.groupValues[1], "signs" to ajaxdataM.groupValues[1], "sign" to signM.groupValues[1], "websign" to "2", "kd" to "1", "ves" to "1"), shareOrigin, iframeUrl)
        }
        if (linkInfo.optInt("zt", 1) != 1) throw IllegalStateException("获取下载地址失败：${linkInfo.optString("inf").ifBlank { linkInfo.optString("info") }.ifBlank { "未知原因" }}")
        val direct = resolveDirectUrl(linkInfo.optString("dom"), linkInfo.optString("url"), share)
        return JSONObject().put("url", direct.first).put("fakeUrl", direct.second)
    }
    private fun resolveDirectUrl(dom: String, urlPart: String, referer: String): Pair<String, String> {
        val base = dom.trimEnd('/')
        require(base.isNotBlank() && urlPart.isNotBlank()) { "蓝奏云未返回有效的下载地址" }
        val fakeUrl = "$base/file/$urlPart"
        var acw = cookies["acw_sc__v2"] ?: ""
        for (attempt in 0 until 4) {
            val cookie = "down_ip=1" + if (acw.isNotEmpty()) "; acw_sc__v2=$acw" else ""
            val res = requestText(fakeUrl, headers = mapOf("Referer" to referer.ifBlank { "$ORIGIN/" }), follow = false, cookieOverride = cookie, persistSession = false, maxRetries = 1, handleWaf = false)
            if (res.status in listOf(301, 302, 303, 307, 308)) {
                val loc = res.headers.get("Location") ?: throw IllegalStateException("下载页重定向缺少 Location")
                return resolveUrl(fakeUrl, loc) to fakeUrl
            }
            val body = stripComments(res.text)
            val arg1 = extractArg1(body)
            if (arg1 != null) { acw = acwScV2(arg1); continue }
            val fileM = Regex("['\"]file['\"]\\s*:\\s*['\"]([^'\"]+)['\"]").find(body)
            val signM = Regex("['\"]sign['\"]\\s*:\\s*['\"]([^'\"]+)['\"]").find(body)
            if (fileM == null || signM == null) throw IllegalStateException("无法解析下载验证页，蓝奏云接口可能已改版")
            Thread.sleep(2000)
            val checkUrl = "$base/file/ajax.php"
            val vres = requestText(checkUrl, "POST", mapOf("Origin" to base, "X-Requested-With" to "XMLHttpRequest", "Referer" to fakeUrl), linkedMapOf("file" to fileM.groupValues[1], "el" to "2", "sign" to signM.groupValues[1]), follow = true, cookieOverride = cookie, persistSession = false, maxRetries = 1, handleWaf = false)
            val vtext = vres.text
            val varg1 = extractArg1(vtext)
            if (varg1 != null) { acw = acwScV2(varg1); continue }
            val vjson = parseJson(vtext, "下载验证接口")
            val direct = vjson.optString("url"); if (direct.isBlank()) throw IllegalStateException("下载验证未通过：${vjson.optString("inf").ifBlank { vjson.optString("msg") }.ifBlank { "未知原因" }}")
            return direct to fakeUrl
        }
        throw IllegalStateException("下载直链解析被人机校验拦截，请稍后重试")
    }

    /** 下载文件内容（自动解析直链并跟随重定向）。 */
    fun downloadBytes(fileId: String): ByteArray {
        val resolved = resolveDownload(fileId)
        val direct = resolved.getString("url"); val fakeUrl = resolved.optString("fakeUrl")
        val req = Request.Builder().url(direct).header("User-Agent", UA).header("Accept-Language", "zh-CN,zh;q=0.9").header("Referer", fakeUrl.ifBlank { "$ORIGIN/" }).build()
        try {
            slow.newCall(req).execute().use { res ->
                if (!res.isSuccessful) throw IllegalStateException("下载云端备份失败（HTTP ${res.code}）")
                val body = res.body ?: throw IllegalStateException("下载云端备份失败：响应为空")
                val len = body.contentLength()
                if (len > 64L * 1024 * 1024) throw IllegalStateException("云端备份文件超过 64MB")
                val bytes = body.bytes()
                if (bytes.size > 64 * 1024 * 1024) throw IllegalStateException("云端备份文件超过 64MB")
                return bytes
            }
        } catch (e: IllegalStateException) { throw e } catch (e: Exception) { throw IllegalStateException("下载云端备份失败：${e.message ?: "网络错误"}") }
    }
    fun upload(folderId: String, fileName: String, bytes: ByteArray): JSONObject = uploadFile(folderId, fileName, bytes)
}
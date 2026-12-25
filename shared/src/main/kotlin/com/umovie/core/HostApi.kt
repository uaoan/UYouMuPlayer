package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import org.jsoup.nodes.Element
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.math.BigInteger
import java.net.URI
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPrivateKeySpec
import java.security.spec.ECPublicKeySpec
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.locks.ReentrantLock
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

class HostApi(
    private val moduleId: String,
    private val manifest: JSONObject,
    private val store: Store,
    private val catalogMore: Boolean = false,
    private val knownIds: Set<String> = emptySet()
) {
    companion object {
        private val locks = ConcurrentHashMap<String, ReentrantLock>()
        private val caches = ConcurrentHashMap<String, ConcurrentHashMap<String, Pair<Long, String>>>()
        private val lastSites = ConcurrentHashMap<String, String>()
        private val random = SecureRandom()
    }

    private val hgCrypto=HgCrypto()

    private fun err(message: String, extra: JSONObject? = null): String {
        val o = JSONObject()
        o.put("__error", true)
        o.put("message", message)
        if (extra != null) for (k in extra.keys()) o.put(k, extra.get(k))
        return o.toString()
    }

    private fun bytesResult(b: ByteArray): String =
        JSONObject().put("__bytes", Compat.b64Encode(b)).toString()

    private fun toBytes(v: Any?): ByteArray = when (v) {
        null, JSONObject.NULL -> ByteArray(0)
        is String -> v.toByteArray(Charsets.UTF_8)
        is JSONArray -> ByteArray(v.length()) { i -> (v.optInt(i) and 0xFF).toByte() }
        is JSONObject -> {
            val b64 = v.optString("__bytes")
            if (b64.isNotEmpty()) Compat.b64Decode(b64) else ByteArray(0)
        }
        is Number -> byteArrayOf((v.toInt() and 0xFF).toByte())
        else -> ByteArray(0)
    }

    private fun hostAllowed(url: String): Boolean {
        if (manifest.optBoolean("youmuExclusive", false) && HongguoBridgeManager.isBridgeHostUrl(url)) return true
        val hosts = manifest.optJSONArray("hosts") ?: return true
        if (hosts.length() == 0) return true
        val hostname = runCatching { URI(url).host?.lowercase() ?: "" }.getOrDefault("")
        if (hostname.isEmpty()) return false
        for (i in 0 until hosts.length()) {
            var h = hosts.optString(i).lowercase().trim()
            if (h.isEmpty()) continue
            if (h.startsWith("*.")) h = h.substring(2)
            if (hostname == h || hostname.endsWith(".$h")) return true
        }
        return false
    }

    fun call(op: String, argsJson: String): String {
        return try {
            val args = JSONArray(argsJson)
            if (manifest.optString("dialect") == "hghubx-v1") {
                require(op in setOf("hgCrypto","hgFetch","hgStorageGet","hgStorageSet","hgHtml","hgMediaUrl","utf8Encode","utf8Decode","hexEncode","base64Encode","base64Decode","sha256","randomBytes","log")) { "HGhubX 宿主接口未实现: $op" }
                when(op) {
                    "hgCrypto" -> hgCryptoCall(args.getJSONObject(0))
                    "hgFetch" -> hgFetch(args.getJSONObject(0))
                    "hgStorageGet", "hgStorageSet" -> hgStorage(op,args)
                    "hgMediaUrl" -> {
                        val m=manifest.getJSONObject("hgManifest")
                        val allowed=HgPackage.origins(m,"mediaOrigins")+HgPackage.origins(m,"origins")
                        val raw=args.optString(0)
                        if(raw.isBlank()) JSONObject.quote("") else {
                            val base=HgPackage.origins(m,"origins").firstOrNull().orEmpty()+"/"
                            val resolved=URI(base).resolve(raw).toString()
                            require(HgPackage.origin(resolved) in allowed){"媒体地址未声明"}
                            JSONObject.quote(resolved)
                        }
                    }
                    "hgHtml" -> {
                        val html=args.getString(0); val selector=args.getString(1)
                        require(html.toByteArray().size<=2*1024*1024&&selector.toByteArray().size<=256){"HTML 查询超限"}
                        JSONArray(Jsoup.parse(html).select(selector).take(200).map { e -> JSONObject().put("text",e.text()).put("html",e.html()).put("attrs",JSONObject(e.attributes().asList().associate{it.key to it.value})) }).toString()
                    }
                    else -> dispatch(op,args)
                }
            } else dispatch(op, args)
        } catch (e: Throwable) {
            err(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun hgCryptoCall(r:JSONObject):String {
        fun decode(k:String)=HgCrypto.decode(r.getString(k))
        fun input(b64:String,text:String)=if(r.has(b64)&&!r.isNull(b64))decode(b64)else r.optString(text).toByteArray(Charsets.UTF_8)
        return when(r.getString("op")){
            "ecdhP256Create" -> hgCrypto.create().let{JSONObject().put("handle",it.handle).put("publicKeyB64",HgCrypto.b64(it.bytes)).put("publicKeyB64Url",HgCrypto.url(it.bytes)).toString()}
            "ecdhP256Derive" -> {val a=r.getJSONArray("infos");JSONArray(hgCrypto.derive(r.getInt("handle"),decode("peerPubB64Url"),decode("saltB64Url"),(0 until a.length()).map{a.getString(it)}).map{HgCrypto.b64(it)}).toString()}
            "hmacSha256" -> HgCrypto.hmac(decode("keyB64"),input("dataB64","dataUtf8")).let{JSONObject().put("b64",HgCrypto.b64(it)).put("hex",it.joinToString(""){b->"%02x".format(b.toInt() and 255)}).toString()}
            "aes256GcmEncrypt" -> HgCrypto.gcm(true,decode("keyB64"),decode("nonceB64"),input("plaintextB64","plaintextUtf8"),r.optString("aadUtf8").toByteArray()).let{JSONObject().put("ciphertextB64",HgCrypto.b64(it)).put("ciphertextB64Url",HgCrypto.url(it)).toString()}
            "aes256GcmDecrypt" -> HgCrypto.gcm(false,decode("keyB64"),decode("nonceB64"),decode(if(r.has("ciphertextB64")&&!r.isNull("ciphertextB64"))"ciphertextB64" else "ciphertextB64Url"),r.optString("aadUtf8").toByteArray()).let{JSONObject().put("plaintextB64",HgCrypto.b64(it)).put("plaintextUtf8",String(it,Charsets.UTF_8)).toString()}
            else -> error("未知 HGhubX crypto 接口")
        }
    }
    private fun hgStorage(op:String,args:JSONArray):String {
        val lock=locks.getOrPut(moduleId){ReentrantLock()}; lock.lock()
        try {
            val key=args.getString(0); require(key.isNotBlank()&&key.toByteArray().size<=128){"存储键无效"}
            val data=store.moduleStateGet(moduleId,"__hg_storage").let{if(it.isBlank())JSONObject() else JSONObject(it)}
            if(op=="hgStorageGet")return if(data.has(key))JSONObject.quote(data.getString(key))else "null"
            if(args.isNull(1))data.remove(key) else {
                val value=args.getString(1); require(value.toByteArray().size<=32*1024&&(data.has(key)||data.length()<64)){"HGhubX 存储超限"};data.put(key,value)
            }
            store.moduleStateSet(moduleId,"__hg_storage",data.toString());return "null"
        }finally{lock.unlock()}
    }
    private fun hgFetch(req:JSONObject):String {
        val allowed=HgPackage.origins(manifest.getJSONObject("hgManifest"),"origins")
        var url=req.getString("url");val first=HgPackage.origin(url);require(first in allowed){"业务地址未声明"}
        var method=req.optString("method","GET").uppercase();require(method in setOf("GET","POST","HEAD","PUT","DELETE")){"HTTP 方法不支持"}
        var body=if(req.has("body")&&!req.isNull("body"))req.getString("body").toByteArray()else null
        if(method=="GET"||method=="HEAD")body=null
        require((body?.size?:0)<=256*1024){"请求体过大"}
        val headers=LinkedHashMap<String,String>();val h=req.optJSONObject("headers")?:JSONObject()
        for(k in h.keys())if(k.lowercase() !in setOf("host","cookie","proxy-authorization","connection","content-length","transfer-encoding","keep-alive","upgrade"))headers[k]=h.getString(k)
        for(i in 0..5){
            require(HgPackage.origin(url) in allowed){"重定向地址未声明"}
            val result=Http.request(method,url,headers,body,req.optLong("timeoutMs",12000).coerceIn(1000,15000),false,2L*1024*1024)
            val location=result.headers.entries.firstOrNull{it.key.equals("Location",true)}?.value?.firstOrNull()
            if(result.status in listOf(301,302,303,307,308)&&location!=null){
                require(i<5){"重定向次数超限"};val next=URI(url).resolve(location).toString()
                require(HgPackage.origin(next)==first){"跨线路重定向需要重新授权"}
                if(result.status==303||result.status in listOf(301,302)&&method=="POST"){method="GET";body=null};url=next;continue
            }
            val responseHeaders=JSONObject();for((k,v)in result.headers)if(!k.equals("Set-Cookie",true))responseHeaders.put(k.lowercase(),v.joinToString(", "))
            return JSONObject().put("ok",result.status in 200..299).put("status",result.status).put("url",result.finalUrl).put("headers",responseHeaders).put("text",String(result.body,Charsets.UTF_8)).toString()
        };error("重定向次数超限")
    }

    private fun dispatch(op: String, args: JSONArray): String {
        when (op) {
            "youmuBridgeInfo" -> {
                require(manifest.optBoolean("youmuExclusive", false) && manifest.optString("bridgeManaged") == "hongguo") { "仅优幕专属红果插件可使用本地桥接信息接口" }
                val b = HongguoBridgeManager.global ?: throw IllegalStateException("桥接服务尚未初始化")
                return b.clientInfoForModule().toString()
            }
            "fetch" -> return doFetch(args.optJSONObject(0) ?: JSONObject())
            "fetchText" -> return doFetchText(args.optJSONObject(0) ?: JSONObject())
            "fetchPlaylist" -> return doFetchPlaylist(args.optJSONObject(0) ?: JSONObject())
            "resolveRedirects" -> {
                val urls=args.optJSONArray(0)?:JSONArray()
                val n=minOf(urls.length(),512)
                val pool=java.util.concurrent.Executors.newFixedThreadPool(minOf(8,maxOf(1,n)))
                try {
                    val client=Http.client.newBuilder().followRedirects(false).followSslRedirects(false).callTimeout(8,java.util.concurrent.TimeUnit.SECONDS).build()
                    val jobs=(0 until n).map{i->pool.submit<String>{
                        val raw=urls.optString(i)
                        if(!hostAllowed(raw))raw else runCatching{
                            val u=URI(raw);require(u.scheme in listOf("http","https")&&u.userInfo==null)
                            client.newCall(okhttp3.Request.Builder().url(raw).header("User-Agent",Http.DEFAULT_UA).head().build()).execute().use{r->
                                if(r.code in 300..399){val next=u.resolve(r.header("Location")?:return@use raw);if(next.scheme in listOf("http","https")&&next.userInfo==null&&next.host!=null)next.toString()else raw}else raw
                            }
                        }.getOrDefault(raw)
                    }}
                    return JSONArray(jobs.mapIndexed{i,j->runCatching{j.get()}.getOrDefault(urls.optString(i))}).toString()
                }finally{pool.shutdownNow()}
            }
            "reserve" -> return JSONObject().put("ticket", JSONObject.NULL).toString()
            "retries" -> return "3"
            "maxPages" -> return "500"
            "sleep" -> { Thread.sleep(args.optLong(0).coerceIn(0, 30000)); return "null" }
            "preferredSite" -> return JSONObject.quote(lastSites[moduleId] ?: "")
            "prepareWebMedia" -> {
                val media = args.optJSONObject(0) ?: JSONObject()
                media.put("sourceName", args.optString(1))
                return media.toString()
            }
            "finishMedia" -> return "null"
            "catalogContext" -> return JSONObject().put("more", catalogMore).put("background", false).toString()
            "isKnown" -> return knownIds.contains(args.optString(0)).toString()
            "reportProgress" -> return "null"
            "loadState" -> return JSONObject.quote(store.moduleStateGet(moduleId, args.optString(0)))
            "saveState" -> { store.moduleStateSet(moduleId, args.optString(0), args.optString(1)); return "null" }
            "cacheGet" -> {
                val c = caches[moduleId]
                val e = c?.get(args.optString(0))
                return if (e == null || (e.first > 0 && System.currentTimeMillis() > e.first)) "null"
                else e.second
            }
            "cacheSet" -> {
                val c = caches.getOrPut(moduleId) { ConcurrentHashMap() }
                val key = args.optString(0)
                val v = args.opt(1)
                if (v == null || v == JSONObject.NULL) c.remove(key)
                else {
                    val ttl = args.optLong(2)
                    val expiry = if (ttl > 0) System.currentTimeMillis() + ttl else 0L
                    c[key] = expiry to JSONArray().put(v).toString().let { it.substring(1, it.length - 1) }
                }
                return "null"
            }
            "lock" -> {
                val l = locks.getOrPut(moduleId) { ReentrantLock() }
                if (l.isHeldByCurrentThread) return err("host.exclusive 不可重入")
                l.lock()
                return "null"
            }
            "unlock" -> {
                val l = locks[moduleId]
                if (l != null && l.isHeldByCurrentThread) l.unlock()
                return "null"
            }
            "log" -> { println("[module:$moduleId] ${args.optString(0)}"); return "null" }
            "parseUrl" -> return parseUrl(args.optString(0))
            "resolveUrl" -> {
                val base = args.optString(0)
                val ref = args.optString(1)
                val resolved = runCatching { URI(base).resolve(ref).toString() }
                    .getOrElse { URI(base).resolve(ref.replace(" ", "%20")).toString() }
                return JSONObject.quote(resolved)
            }
            "parseHtml" -> return parseHtml(args.optString(0))
            "preserveIntegers" -> return JSONObject.quote(preserveIntegers(args.optString(0)))
            "utf8Encode" -> return bytesResult(args.optString(0).toByteArray(Charsets.UTF_8))
            "utf8Decode" -> return JSONObject.quote(String(toBytes(args.opt(0)), Charsets.UTF_8))
            "hexEncode" -> return JSONObject.quote(toBytes(args.opt(0)).joinToString("") { "%02x".format(it) })
            "hexDecode" -> {
                val s = args.optString(0).trim()
                if (s.length % 2 != 0) return err("hex 长度无效")
                val b = ByteArray(s.length / 2) { i ->
                    ((Character.digit(s[i * 2], 16) shl 4) + Character.digit(s[i * 2 + 1], 16)).toByte()
                }
                return bytesResult(b)
            }
            "base64Encode" -> return JSONObject.quote(Compat.b64Encode(toBytes(args.opt(0))))
            "base64Decode" -> {
                val s = args.optString(0).trim()
                val b = runCatching { Compat.b64Decode(s) }
                    .getOrElse { Compat.b64UrlDecode(s) }
                return bytesResult(b)
            }
            "md5" -> return bytesResult(MessageDigest.getInstance("MD5").digest(toBytes(args.opt(0))))
            "sha256" -> return bytesResult(MessageDigest.getInstance("SHA-256").digest(toBytes(args.opt(0))))
            "sha512" -> return bytesResult(MessageDigest.getInstance("SHA-512").digest(toBytes(args.opt(0))))
            "randomBytes" -> {
                val n = args.optInt(0).coerceIn(0, 1024 * 1024)
                val b = ByteArray(n); random.nextBytes(b)
                return bytesResult(b)
            }
            "aesCbcEncrypt", "aesCbcDecrypt" -> {
                val key = toBytes(args.opt(0)); val iv = toBytes(args.opt(1)); val data = toBytes(args.opt(2))
                val c = Cipher.getInstance("AES/CBC/NoPadding")
                c.init(
                    if (op == "aesCbcEncrypt") Cipher.ENCRYPT_MODE else Cipher.DECRYPT_MODE,
                    SecretKeySpec(key, "AES"), IvParameterSpec(iv)
                )
                return bytesResult(c.doFinal(data))
            }
            "aesGcmSeal", "aesGcmOpen" -> {
                val key = toBytes(args.opt(0)); val nonce = toBytes(args.opt(1)); val data = toBytes(args.opt(2))
                val aad = args.opt(3)
                val c = Cipher.getInstance("AES/GCM/NoPadding")
                c.init(
                    if (op == "aesGcmSeal") Cipher.ENCRYPT_MODE else Cipher.DECRYPT_MODE,
                    SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce)
                )
                if (aad != null && aad != JSONObject.NULL) c.updateAAD(toBytes(aad))
                return bytesResult(c.doFinal(data))
            }
            "ecdhP256KeyPair" -> {
                val gen = KeyPairGenerator.getInstance("EC")
                gen.initialize(ECGenParameterSpec("secp256r1"))
                val kp = gen.generateKeyPair()
                val priv = kp.private as java.security.interfaces.ECPrivateKey
                val pub = kp.public as java.security.interfaces.ECPublicKey
                val privBytes = bigIntTo32(priv.s)
                val pubBytes = ByteArray(65)
                pubBytes[0] = 0x04
                System.arraycopy(bigIntTo32(pub.w.affineX), 0, pubBytes, 1, 32)
                System.arraycopy(bigIntTo32(pub.w.affineY), 0, pubBytes, 33, 32)
                val o = JSONObject()
                o.put("privateKey", JSONObject().put("__bytes", Compat.b64Encode(privBytes)))
                o.put("publicKey", JSONObject().put("__bytes", Compat.b64Encode(pubBytes)))
                return o.toString()
            }
            "ecdhP256" -> {
                val privBytes = toBytes(args.opt(0)); val pubBytes = toBytes(args.opt(1))
                val params = java.security.AlgorithmParameters.getInstance("EC")
                params.init(ECGenParameterSpec("secp256r1"))
                val ecParams = params.getParameterSpec(java.security.spec.ECParameterSpec::class.java)
                val kf = KeyFactory.getInstance("EC")
                val priv = kf.generatePrivate(ECPrivateKeySpec(BigInteger(1, privBytes), ecParams))
                if (pubBytes.size != 65 || pubBytes[0].toInt() != 4) return err("公钥格式无效")
                val x = BigInteger(1, pubBytes.copyOfRange(1, 33))
                val y = BigInteger(1, pubBytes.copyOfRange(33, 65))
                val pub = kf.generatePublic(ECPublicKeySpec(ECPoint(x, y), ecParams))
                val ka = KeyAgreement.getInstance("ECDH")
                ka.init(priv); ka.doPhase(pub, true)
                return bytesResult(ka.generateSecret())
            }
            "hkdfSha256" -> {
                val secret = toBytes(args.opt(0)); val salt = toBytes(args.opt(1))
                val info = toBytes(args.opt(2)); val len = args.optInt(3).coerceIn(1, 8160)
                return bytesResult(hkdf(secret, salt, info, len))
            }
            "gzip" -> {
                val out = ByteArrayOutputStream()
                GZIPOutputStream(out).use { it.write(toBytes(args.opt(0))) }
                return bytesResult(out.toByteArray())
            }
            "gunzip" -> {
                val input = GZIPInputStream(ByteArrayInputStream(toBytes(args.opt(0))))
                val out = ByteArrayOutputStream()
                val buf = ByteArray(16384)
                var total = 0
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > 20 * 1024 * 1024) return err("解压结果过大", JSONObject().put("oversized", true))
                    out.write(buf, 0, n)
                }
                return bytesResult(out.toByteArray())
            }
            else -> return err("未知宿主接口: $op")
        }
    }

    private fun bigIntTo32(v: BigInteger): ByteArray {
        val raw = v.toByteArray()
        if (raw.size == 32) return raw
        val out = ByteArray(32)
        if (raw.size > 32) System.arraycopy(raw, raw.size - 32, out, 0, 32)
        else System.arraycopy(raw, 0, out, 32 - raw.size, raw.size)
        return out
    }

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(data)
    }

    private fun hkdf(secret: ByteArray, salt: ByteArray, info: ByteArray, len: Int): ByteArray {
        val prk = hmac(if (salt.isEmpty()) ByteArray(32) else salt, secret)
        val out = ByteArray(len)
        var t = ByteArray(0)
        var pos = 0
        var counter = 1
        while (pos < len) {
            val input = t + info + byteArrayOf(counter.toByte())
            t = hmac(prk, input)
            val n = minOf(t.size, len - pos)
            System.arraycopy(t, 0, out, pos, n)
            pos += n
            counter++
        }
        return out
    }

    private fun doFetch(req: JSONObject, media: Boolean = false): String {
        val url = req.optString("url")
        if (url.isEmpty()) return err("请求地址为空")
        if (!media && !hostAllowed(url)) return err(
            "请求域名未在清单声明: $url",
            JSONObject().put("blocked", true)
        )
        if (runCatching { URI(url).scheme?.lowercase() in listOf("http", "https") && URI(url).host != null && URI(url).userInfo == null }.getOrDefault(false).not()) return err("仅支持 HTTP(S) 地址")
        val method = req.optString("method", "GET").ifEmpty { "GET" }
        val headers = HashMap<String, String>()
        req.optJSONObject("headers")?.let { hs ->
            for (k in hs.keys()) headers[k] = hs.optString(k)
        }
        req.optString("referer").takeIf { it.isNotEmpty() }?.let { headers.putIfAbsent("Referer", it) }
        req.optString("userAgent").takeIf { it.isNotEmpty() }?.let { headers.putIfAbsent("User-Agent", it) }
        req.optString("cookie").takeIf { it.isNotEmpty() }?.let { headers.putIfAbsent("Cookie", it) }
        if(req.optBoolean("noCache"))headers.putIfAbsent("Cache-Control","no-cache")
        if(media){val credentials=req.optJSONObject("credentials")?:JSONObject();for((key,name) in listOf("userAgent" to "User-Agent","cookie" to "Cookie","origin" to "Origin","referer" to "Referer"))credentials.optString(key).takeIf{it.isNotBlank()}?.let{headers[name]=it}}
        val body = req.opt("body")?.takeIf { it != JSONObject.NULL }?.let { toBytes(it) }
        val timeout = req.optLong("timeoutMs", 15000)
        val follow = req.optBoolean("followRedirects", true)
        val limit = req.optLong("maxBodyBytes", req.optLong("limit", 10L * 1024 * 1024)).coerceIn(1, 32L * 1024 * 1024)
        val anyStatus = req.optBoolean("anyStatus", false)
        val acceptStatus = HashSet<Int>()
        req.optJSONArray("acceptStatus")?.let { a -> for (i in 0 until a.length()) acceptStatus.add(a.optInt(i)) }

        val result = try {
            Http.request(method, url, headers, body, timeout, follow, limit)
        } catch (e: Throwable) {
            return err("请求失败: ${e.message ?: e.javaClass.simpleName}", JSONObject().put("oversized", e.message == "响应过大"))
        }
        if (result.body.size > limit) {
            return err("响应过大", JSONObject().put("oversized", true).put("status", result.status))
        }
        if (result.status >= 400 && !anyStatus && !acceptStatus.contains(result.status)) {
            val text = String(result.body, Charsets.UTF_8)
            return err(
                "HTTP ${result.status}",
                JSONObject()
                    .put("status", result.status)
                    .put("body", if (text.length > 65536) text.substring(0, 65536) else text)
                    .put("blocked", result.status == 403 || result.status == 429)
                    .put("backoff", result.status == 429)
            )
        }
        runCatching { URI(result.finalUrl) }.getOrNull()?.let { u ->
            if (u.scheme != null && u.host != null) lastSites[moduleId] = "${u.scheme}://${u.host}"
        }
        val out = JSONObject()
        out.put("status", result.status)
        out.put("url", result.finalUrl)
        if (req.optBoolean("binary", false)) {
            out.put("body", JSONObject().put("__bytes", Compat.b64Encode(result.body)))
        } else {
            out.put("body", String(result.body, Charsets.UTF_8))
        }
        val hs = JSONObject()
        for ((k, v) in result.headers) {
            val arr=JSONArray(v);val canonical=k.lowercase().split('-').joinToString("-"){it.replaceFirstChar{c->c.uppercaseChar()}}
            hs.put(k,arr).put(k.lowercase(),arr).put(canonical,arr)
        }
        out.put("headers", hs).put("blocked",false).put("oversized",false)
        return out.toString()
    }

    private fun doFetchText(req: JSONObject): String {
        val mirrors = mutableListOf<String>()
        mirrors.add(req.optString("url"))
        req.optJSONArray("mirrors")?.let { a -> for (i in 0 until a.length()) mirrors.add(a.optString(i)) }
        var lastError = err("请求失败")
        for (url in mirrors) {
            if (url.isEmpty()) continue
            val single = JSONObject(req.toString())
            single.put("url", url)
            single.remove("mirrors")
            if(!single.has("method")&&single.has("body")&&!single.isNull("body")&&single.optString("body").isNotEmpty())single.put("method","POST")
            if(single.optString("body").isEmpty())single.remove("body")
            val r = doFetch(single)
            val o = JSONObject(r)
            if (!o.optBoolean("__error", false)) return r
            lastError = r
        }
        return lastError
    }

    // A media CDN can differ from the API host declared in the manifest.
    private fun doFetchPlaylist(req: JSONObject): String {
        val request = JSONObject(req.toString()).put("method", "GET").put("binary", false)
        val result = JSONObject(doFetch(request, media = true))
        if (result.optBoolean("__error")) return result.toString()
        val playlist = result.optString("body").removePrefix("\uFEFF")
        if (!playlist.trimStart().startsWith("#EXTM3U")) return err("媒体地址未返回有效 M3U8")
        val duration = playlist.lineSequence().mapNotNull { line ->
            if (line.trim().startsWith("#EXTINF:")) line.substringAfter(":").substringBefore(",").trim().toDoubleOrNull() else null
        }.filter { it.isFinite() && it >= 0 }.sum()
        return result.put("playlist", playlist).put("durationMs", (duration * 1000).toLong()).toString()
    }

    private fun parseUrl(raw: String): String {
        val u = try { URI(raw.trim()) } catch (e: Throwable) { return err("地址无效: $raw") }
        val o = JSONObject()
        o.put("scheme", u.scheme?.lowercase() ?: "")
        o.put("hostname", u.host?.lowercase() ?: "")
        o.put("host", (u.host ?: "") + if(u.port>=0) ":${u.port}" else "")
        o.put("port", if (u.port >= 0) u.port.toString() else "")
        o.put("path", u.rawPath ?: "")
        o.put("query", u.rawQuery ?: "")
        o.put("fragment", u.rawFragment ?: "")
        o.put("userInfo", u.rawUserInfo != null)
        o.put("href", raw.trim())
        return o.toString()
    }

    private fun parseHtml(text: String): String {
        val doc = Jsoup.parse(text)
        val body = doc
        var count = 0
        fun node(e: Element): JSONObject {
            count++
            val o = JSONObject()
            o.put("tag", e.tagName().lowercase())
            val attrs = JSONObject()
            for (a in e.attributes()) attrs.put(a.key.lowercase(), a.value)
            o.put("attrs", attrs)
            o.put("text", if (e.tagName() == "script" || e.tagName() == "style") e.data() else e.ownText())
            val children = JSONArray()
            if (count < 30000) {
                for (child in e.children()) children.put(node(child))
            }
            o.put("children", children)
            return o
        }
        return node(body).toString()
    }

    private fun preserveIntegers(text: String): String {
        val pattern = Regex("(?<=[:,\\[])(\\s*)(-?\\d{16,})(?=\\s*[,\\]}])")
        return pattern.replace(text) { m -> "${m.groupValues[1]}\"${m.groupValues[2]}\"" }
    }
}
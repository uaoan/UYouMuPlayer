package com.umovie.core

import org.json.JSONObject
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** Only explicit user-data exports; no account tokens, source rules or settings. */
object AppTransfer {
    const val VERSION = "1.0.9"
    const val CONFIG_URL = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/app-tv.json"
    const val FALLBACK_CONFIG_URL = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/app.json"
    const val MAX_BACKUP = 8 * 1024 * 1024
    const val MAX_UPDATE = 1024L * 1024 * 1024
    private val client = Http.client.newBuilder().followSslRedirects(false).build()
    private fun https(url: String) = url.toHttpUrlOrNull()?.takeIf { it.isHttps && it.username.isEmpty() && it.password.isEmpty() } ?: error("请输入有效的 HTTPS 地址")
    fun fetch(url: String, max: Int = MAX_BACKUP): String {
        val request = Request.Builder().url(https(url)).build()
        client.newBuilder().callTimeout(35, TimeUnit.SECONDS).build().newCall(request).execute().use { r ->
            require(r.isSuccessful) { "HTTP ${r.code}" }
            val b = r.body ?: error("响应为空")
            require(b.contentLength() <= max) { "响应过大" }
            return b.byteStream().use { input ->
                val out=java.io.ByteArrayOutputStream(); val buf=ByteArray(8192)
                while(true){val n=input.read(buf);if(n<0)break;require(out.size().toLong()+n<=max){"响应过大"};out.write(buf,0,n)}
                out.toString("UTF-8")
            }
        }
    }
    fun upload(url: String, text: String): String {
        val u=https(url);val bytes=text.toByteArray(Charsets.UTF_8);require(bytes.size<=MAX_BACKUP){"备份超过 8 MB"}
        val req=Request.Builder().url(u).put(bytes.toRequestBody("application/json; charset=utf-8".toMediaType())).build()
        client.newBuilder().followRedirects(false).callTimeout(45,TimeUnit.SECONDS).build().newCall(req).execute().use { require(it.isSuccessful){"服务器不接受 PUT 上传：HTTP ${it.code}"} }
        return u.toString()
    }
    fun compareVersions(a:String,b:String):Int = VersionPolicy.compare(a,b)
    fun isDirect(url:String,platform:String):Boolean = runCatching { https(url).encodedPath.endsWith(if(platform=="android") ".apk" else ".exe",true) }.getOrDefault(false)
}

class RemoteAppConfig(private val store:Store, private val platform:String) {
    @Volatile private var latest:JSONObject?=null
    private fun loadConfig(): JSONObject {
        val primary = runCatching { RemoteConfigJson.parse(AppTransfer.fetch(AppTransfer.CONFIG_URL, 512 * 1024)) }
        primary.getOrNull()?.let { return it }
        // app-tv.json is edited by hand and may briefly be malformed or unavailable;
        // fall back to the shared app.json so notices and updates remain reachable.
        val fallback = runCatching { RemoteConfigJson.parse(AppTransfer.fetch(AppTransfer.FALLBACK_CONFIG_URL, 512 * 1024)) }
        return fallback.getOrElse { throw primary.exceptionOrNull() ?: it }
    }
    fun check():JSONObject {
        val o=loadConfig()
        val notice=o.optJSONObject("notice")?:JSONObject()
        val update=o.optJSONObject("update")?:JSONObject()
        val newer=runCatching{AppTransfer.compareVersions(update.optString("version"),AppTransfer.VERSION)>0}.getOrDefault(false)
        val url=if(platform=="android") update.optString("androidtvUrl").ifBlank{update.optString("androidUrl")} else update.optString("windowsUrl")
        val valid=url.toHttpUrlOrNull()?.let{it.isHttps&&it.username.isEmpty()&&it.password.isEmpty()}==true
        val result=JSONObject().put("notice",notice).put("update",update).put("newer",newer&&valid).put("url",if(valid)url else "").put("direct",platform!="android"&&AppTransfer.isDirect(url,platform)).put("currentVersion",AppTransfer.VERSION)
        latest=result
        return result
    }
    /** Download only the platform-specific URL returned by the pinned configuration. */
    fun download(progress:(Long,Long)->Unit):File {
        require(platform!="android"){"安卓更新请通过发布渠道下载签名 APK"}
        val config=latest?:error("请先检查更新")
        require(config.optBoolean("newer")&&config.optBoolean("direct")){"此版本没有对应的安装包直链"}
        val url=config.getString("url");val update=config.getJSONObject("update")
        val ext=if(platform=="android")"apk" else "exe"
        val version=update.getString("version").replace(Regex("[^0-9.]"),"")
        val dir=store.file("updates").apply{mkdirs()};val file=File(dir,"youmu-$version.$ext");val tmp=File(dir,"youmu-$version.$ext.part")
        val expected=update.optString(if(platform=="android")"androidSha256" else "windowsSha256").trim()
        require(expected.isEmpty()||expected.matches(Regex("[0-9a-fA-F]{64}"))){"更新 SHA-256 格式错误"}
        try {
            Http.client.newBuilder().followSslRedirects(false).callTimeout(30,TimeUnit.MINUTES).build().newCall(Request.Builder().url(url).build()).execute().use { r ->
                require(r.isSuccessful&&r.request.url.isHttps){"安装包下载失败：HTTP ${r.code}"}
                val body=r.body?:error("安装包为空");val total=body.contentLength();require(total<=AppTransfer.MAX_UPDATE){"安装包超过 1 GB"}
                val digest=MessageDigest.getInstance("SHA-256");var count=0L;var last=0L
                body.byteStream().use { input -> tmp.outputStream().use { out -> val buf=ByteArray(65536);while(true){val n=input.read(buf);if(n<0)break;count+=n;require(count<=AppTransfer.MAX_UPDATE){"安装包超过 1 GB"};out.write(buf,0,n);digest.update(buf,0,n);val now=System.currentTimeMillis();if(now-last>300){last=now;progress(count,total)}} } }
                require(count>4&&(total<0||count==total)){"安装包下载不完整"}
                val sha=digest.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
                require(expected.isEmpty()||sha.equals(expected,true)){"安装包 SHA-256 校验失败"}
                tmp.inputStream().use { val a=it.read();val b=it.read();require(if(ext=="apk")a==80&&b==75 else a==77&&b==90){"服务器返回的不是 .$ext 安装包"} }
                java.nio.file.Files.move(tmp.toPath(),file.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING)
                progress(count,if(total<0)count else total)
                return file
            }
        }finally{tmp.delete()}
    }
}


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
    const val CONFIG_URL = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/app.json"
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

class RemoteAppConfig(private val store:Store, private val platform:String, private val themes:ThemeStore = ThemeStore(store)) {
    @Volatile private var latest:JSONObject?=null
    fun check():JSONObject {
        val o=JSONObject(AppTransfer.fetch(AppTransfer.CONFIG_URL,512*1024))
        val notice=o.optJSONObject("notice")?:JSONObject()
        val update=o.optJSONObject("update")?:JSONObject()
        val newer=runCatching{AppTransfer.compareVersions(update.optString("version"),AppTransfer.VERSION)>0}.getOrDefault(false)
        val url=update.optString(if(platform=="android") "androidUrl" else "windowsUrl")
        val valid=url.toHttpUrlOrNull()?.let{it.isHttps&&it.username.isEmpty()&&it.password.isEmpty()}==true
        val theme=runCatching{applyRemoteTheme(o.optJSONObject("theme"))}.getOrElse{JSONObject().put("applied",false).put("error",it.message?:"远程主题处理失败")}
        val result=JSONObject().put("notice",notice).put("update",update).put("newer",newer&&valid).put("url",if(valid)url else "").put("direct",platform!="android"&&AppTransfer.isDirect(url,platform)).put("currentVersion",AppTransfer.VERSION).put("theme",theme)
        latest=result
        return result
    }

    /**
     * Remote theme switching driven by app.json `theme`:
     *  - themeSwitch == true : download the theme package, persist settings (appearance + color),
     *    do not apply live — it takes effect after the app restarts.
     *  - themeSwitch == false: restore the appearance/color the user chose before the remote override.
     */
    internal fun applyRemoteTheme(cfg:JSONObject?):JSONObject {
        val out=JSONObject()
        if(cfg==null) return out
        for(k in listOf("title","themeSwitch","currentTheme","color","theme")) if(cfg.has(k)) out.put(k,cfg.opt(k))
        val switch=cfg.optBoolean("themeSwitch",false)
        val settings=store.settings()
        if(switch){
            out.put("applied",false)
            val id=ThemeStore.normalizeId(cfg.optString("currentTheme"))
            if(id==null){out.put("error","远程主题 ID 无效");return out}
            val pkg=cfg.optJSONObject("theme")?:JSONObject()
            val url=pkg.optString("download").trim()
            val name=pkg.optString("name").trim()
            var installed=themes.has(id)||(url.isEmpty()&&id in ThemeStore.BUILTIN_IDS)
            var targetId=id
            var errorMsg:String?=null
            if(url.isNotEmpty()){
                try{
                    val meta=themes.installFromUrl(url,id,name.ifEmpty{null})
                    targetId=ThemeStore.normalizeId(meta.optString("id"))?:id
                    installed=true
                }catch(e:Throwable){errorMsg=e.message?:"主题下载失败"}
            }
            out.put("installed",installed)
            if(errorMsg!=null)out.put("error",errorMsg)
            if(!installed)return out
            val color=ThemeStore.mapColor(cfg.optString("color"))
            val saved=store.updateSettings{s->
                if(!s.optBoolean("remoteThemeActive",false)){
                    s.put("remoteThemePrevAppearance",s.optString("appearance","studio"))
                    s.put("remoteThemePrevColor",s.optString("theme","system"))
                }
                s.put("appearance",targetId)
                if(color!=null)s.put("theme",color)
                s.put("remoteThemeActive",true)
                s.put("remoteThemeId",targetId)
                s.put("remoteThemeColor",cfg.optString("color"))
                s.put("remoteThemeAppliedColor",color?:s.optString("theme","system"))
            }
            out.put("applied",true)
            out.put("targetTheme",targetId)
            out.put("targetColor",color?:saved.optString("theme","system"))
        }else{
            if(settings.optBoolean("remoteThemeActive",false)){
                val prevAppearance=settings.optString("remoteThemePrevAppearance","studio")
                val prevColor=settings.optString("remoteThemePrevColor","system")
                store.updateSettings{s->
                    s.put("appearance",prevAppearance)
                    s.put("theme",prevColor)
                    s.put("remoteThemeActive",false)
                    s.remove("remoteThemeId")
                    s.remove("remoteThemeColor")
                    s.remove("remoteThemeAppliedColor")
                }
                out.put("restored",true)
                out.put("targetTheme",prevAppearance)
                out.put("targetColor",prevColor)
            }else out.put("restored",false)
        }
        return out
    }

    /** Keep the restore target in sync when the user personally changes theme settings. */
    fun noteUserThemeSetting(key:String,value:Any?){
        if(key!="appearance"&&key!="theme")return
        val s=store.settings()
        if(!s.optBoolean("remoteThemeActive",false))return
        if(key=="appearance"&&value is String&&value.isNotBlank()&&value!=s.optString("remoteThemeId")){
            store.setSetting("remoteThemePrevAppearance",value)
        }else if(key=="theme"&&value is String&&value!=s.optString("remoteThemeAppliedColor",s.optString("theme","system"))){
            store.setSetting("remoteThemePrevColor",value)
        }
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


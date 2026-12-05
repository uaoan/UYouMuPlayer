package com.umovie.core

import java.net.URI
import java.security.MessageDigest

/** The legacy sha256 entries may also be explicit HTTP(S) file URLs. Never treat a URL as a digest. */
internal object ModuleFilePolicy {
    data class Ref(val url:String?,val sha:String?)
    fun parse(value:String):Ref {
        val s=value.trim()
        if(s.isEmpty())return Ref(null,null)
        if(s.matches(Regex("[0-9a-fA-F]{64}")))return Ref(null,s)
        val u=runCatching{URI(s)}.getOrNull()
        require(u!=null&&u.scheme?.lowercase() in listOf("http","https")&&u.host!=null&&u.userInfo==null&&u.fragment==null){"文件地址或 SHA-256 格式无效"}
        return Ref(s,null)
    }
    fun bases(repo:String,tag:String,refs:List<Ref>):List<String> {
        if(refs.all{it.url!=null})return listOf("")
        require(Regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$").matches(repo)&&Regex("^[A-Za-z0-9_.-]+$").matches(tag)){"仓库地址无效"}
        return listOf("https://fastly.jsdelivr.net/gh/$repo@$tag/","https://raw.githubusercontent.com/$repo/$tag/","https://cdn.jsdelivr.net/gh/$repo@$tag/")
    }
    fun verify(bytes:ByteArray,ref:Ref){ref.sha?.let{expected->
        val actual=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}
        require(actual.equals(expected,true)){"sha256 校验失败"}
    }}
    fun compareVersions(a: String, b: String): Int {
        val pa=a.trim().removePrefix("v").split(".")
        val pb=b.trim().removePrefix("v").split(".")
        for(i in 0 until maxOf(pa.size,pb.size)) {
            val x=pa.getOrElse(i){"0"};val y=pb.getOrElse(i){"0"}
            val nx=x.toLongOrNull();val ny=y.toLongOrNull()
            val cmp=if(nx!=null&&ny!=null)nx.compareTo(ny) else x.compareTo(y)
            if(cmp!=0)return cmp
        }
        return 0
    }
    /** The index selects the release; never relabel different code as that release. */
    fun validateManifest(expectedId:String,indexVersion:String,actualId:String,actualVersion:String,
                         installedVersion:String?,allowDowngrade:Boolean=false) {
        require(expectedId==actualId) { "模块 ID 不一致：索引 $expectedId，清单 $actualId；请检查文件地址" }
        val versionPattern=Regex("v?[0-9]+(\\.[0-9]+)*")
        require(versionPattern.matches(actualVersion.trim())) { "清单版本无效：$actualVersion" }
        require(versionPattern.matches(indexVersion.trim())) { "索引版本无效：$indexVersion" }
        require(compareVersions(actualVersion,indexVersion)==0) {
            "版本不一致：索引 v$indexVersion，实际 manifest.json v$actualVersion；请修正服务器的清单和对应 main.js，未修改已安装模块"
        }
        if(!installedVersion.isNullOrBlank()&&!allowDowngrade)require(compareVersions(actualVersion,installedVersion)>=0) {
            "清单版本 $actualVersion 低于已安装 $installedVersion，请在在线仓库确认按索引重装"
        }
    }
    // Public R2 objects are mutable; use a unique query only for unsigned URLs with no existing query.
    fun freshUrl(url:String, nonce:String):String {
        val uri=URI(url)
        return if(uri.scheme=="https" && uri.host?.endsWith(".r2.dev",true)==true && uri.rawQuery==null && uri.rawFragment==null)
            "$url?_youmu_refresh=$nonce" else url
    }
}

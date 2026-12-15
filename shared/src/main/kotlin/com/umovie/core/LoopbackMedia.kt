package com.umovie.core

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONObject
import org.json.JSONArray

/** Compatibility with imported modules that describe an HTTP relay URL rather than a direct media URL.
 * No listener is opened on the legacy port. Only the exact relay contract is decoded.
 */
internal object LoopbackMedia {
    fun normalize(media:JSONObject):JSONObject {
        val raw=media.optString("url").toHttpUrlOrNull()
        if(raw!=null && raw.host in listOf("127.0.0.1","localhost") && raw.port==7788 && raw.encodedPath=="/hg") {
            val dest=raw.queryParameter("u")?.toHttpUrlOrNull()
            require(dest!=null&&dest.username.isEmpty()&&dest.password.isEmpty()&&dest.host !in listOf("localhost","127.0.0.1","::1")){"无效中继媒体地址"}
            val supplied=raw.queryParameter("h")?.let{JSONObject(it)}?:JSONObject()
            val headers=JSONObject(media.optJSONObject("headers")?.toString()?:"{}")
            supplied.keys().forEach{key-> if(key.matches(Regex("[A-Za-z0-9!#$%&'*+.^_`|~-]+"))&&!key.equals("Host",true)&&!key.equals("Connection",true)&&!key.equals("Content-Length",true)) headers.put(key,supplied.optString(key)) }
            media.put("url",dest.toString()).put("headers",headers).put("hls",true)
        }
        media.optJSONArray("variants")?.let{a->for(i in 0 until a.length()){val v=a.opt(i);if(v is JSONObject)normalize(v) else if(v is String)a.put(i,normalize(JSONObject().put("url",v)))}}
        return media
    }
}

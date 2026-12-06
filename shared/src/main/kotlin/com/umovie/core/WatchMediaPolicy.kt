package com.umovie.core

import java.net.URI

/** The only accepted remote cache URL is the opaque media route from the authenticated peer. */
internal object WatchMediaPolicy {
    private val uuid=Regex("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
    fun valid(url:String,id:String,origin:String,peer:String?):Boolean=runCatching {
        val u=URI(url);val parts=u.rawPath.split('/')
        uuid.matches(id)&&uuid.matches(origin)&&u.scheme=="http"&&u.host==peer&&peer!=null&&u.port in 1..65535&&u.userInfo==null&&u.rawQuery==null&&u.rawFragment==null&&parts.size==4&&parts[1]=="c"&&uuid.matches(parts[2])&&parts[3].substringAfterLast('.',"") in listOf("mp4","m3u8")&&uuid.matches(parts[3].substringBefore('.'))
    }.getOrDefault(false)
}

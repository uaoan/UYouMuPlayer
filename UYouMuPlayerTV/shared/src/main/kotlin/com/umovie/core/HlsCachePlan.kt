package com.umovie.core

import java.net.URI

/** Offline plan for finite HLS including ordinary authorized identity AES-128 with a self-contained audio/video rendition. */
internal object HlsCachePlan {
    data class Part(val url:String,val name:String,val start:Long?=null,val length:Long?=null,val seconds:Double=0.0,val key:Boolean=false)
    data class Plan(val lines:List<String>,val parts:List<Part>)
    data class Variant(val url:String,val bandwidth:Long)
    private fun attr(line:String,key:String):String? = Regex("(?:^|[:,])\\s*"+Regex.escape(key)+"=(?:\"([^\"]*)\"|([^,]*))").find(line)?.let { it.groups[1]?.value ?: it.groups[2]?.value?.trim() }
    private fun absolute(base:String,value:String):String = URI(base).resolve(value).toString().also { require(URI(it).scheme in listOf("http","https")){"无效 HLS 分片地址"} }
    fun variants(base:String,text:String):List<Variant> {
        val lines=text.removePrefix("\uFEFF").lines().map{it.trim()}
        val external=lines.filter{it.startsWith("#EXT-X-MEDIA:")&&attr(it,"TYPE")=="AUDIO"&&attr(it,"URI")!=null}.mapNotNull{attr(it,"GROUP-ID")}.toSet()
        return lines.mapIndexedNotNull{i,l->
            if(!l.startsWith("#EXT-X-STREAM-INF:"))return@mapIndexedNotNull null
            if(attr(l,"AUDIO") in external)return@mapIndexedNotNull null
            val u=lines.drop(i+1).firstOrNull{it.isNotBlank()}?.takeUnless{it.startsWith("#")}?:return@mapIndexedNotNull null
            Variant(absolute(base,u),attr(l,"AVERAGE-BANDWIDTH")?.toLongOrNull()?:attr(l,"BANDWIDTH")?.toLongOrNull()?:0)
        }.sortedByDescending{it.bandwidth}
    }
    fun parse(base:String,text:String):Plan {
        val lines=text.removePrefix("\uFEFF").lines().map{it.trim()}
        require(lines.firstOrNull{it.isNotBlank()}=="#EXTM3U"&&lines.contains("#EXT-X-ENDLIST")){"只支持有限时长 HLS 点播"}
        require(lines.none{it.startsWith("#EXT-X-STREAM-INF")||it.startsWith("#EXT-X-PART:")||it.startsWith("#EXT-X-SKIP:")||it.startsWith("#EXT-X-GAP")}){"暂不支持此 HLS 类型"}
        val out=ArrayList<String>();val parts=ArrayList<Part>();var pending:String?=null;var previousUrl="";var previousEnd:Long?=null;var duration=0.0;var hasMap=false
        fun range(spec:String?,url:String,implicit:Boolean):Pair<Long?,Long?> {
            if(spec==null)return null to null
            val items=spec.split('@');require(items.size in 1..2){"无效 HLS 字节范围"};val len=items[0].toLongOrNull()?:error("无效 HLS 字节长度")
            val start=if(items.size==2)items[1].toLongOrNull()?:error("无效 HLS 字节起点") else if(implicit&&previousUrl==url) previousEnd?:error("缺少前置字节范围") else error("缺少字节范围起点")
            require(len>0&&start>=0&&start<=Long.MAX_VALUE-len){"无效 HLS 字节范围"};return start to len
        }
        for(l in lines){when{
            l.startsWith("#EXT-X-KEY:")-> {
                val method=attr(l,"METHOD")
                if(method=="NONE")out.add(l) else {
                    require(method=="AES-128" && (attr(l,"KEYFORMAT")?:"identity")=="identity" && (attr(l,"KEYFORMATVERSIONS")?:"1")=="1"){"不支持 DRM、SAMPLE-AES 或专用密钥；需要官方离线授权"}
                    val raw=attr(l,"URI")?:error("AES-128 播放列表缺少密钥 URI")
                    val url=absolute(base,raw);val name="part-${parts.size}.bin"
                    val iv=attr(l,"IV");require(iv==null||Regex("0[xX][0-9a-fA-F]{32}").matches(iv)){"AES-128 IV 无效"}
                    parts.add(Part(url,name,length=16,key=true))
                    out.add("#EXT-X-KEY:METHOD=AES-128,URI=\"$name\""+(iv?.let{",IV=$it"}?:""))
                }
            }
            l.startsWith("#EXT-X-SESSION-KEY:")->error("此播放列表含会话密钥，请选择包含完整标准密钥标记的媒体线路")
            l.startsWith("#EXT-X-MAP:")-> {val url=absolute(base,attr(l,"URI")?:error("初始化段缺少 URI"));val (s,n)=range(attr(l,"BYTERANGE"),url,false);val name="part-${parts.size}.mp4";parts.add(Part(url,name,s,n));out.add("#EXT-X-MAP:URI=\"$name\"");hasMap=true}
            l.startsWith("#EXT-X-BYTERANGE:")-> {require(pending==null){"重复字节范围"};pending=l.substringAfter(':')}
            l.startsWith("#EXTINF:")-> {duration=l.substringAfter(':').substringBefore(',').toDoubleOrNull()?.takeIf{it.isFinite()&&it>=0}?:0.0;out.add(l)}
            l.isBlank()||l.startsWith("#")->out.add(l)
            else->{val url=absolute(base,l);val (s,n)=range(pending,url,true);val name="part-${parts.size}."+if(hasMap)"m4s" else "ts";parts.add(Part(url,name,s,n,duration));out.add(name);previousUrl=url;previousEnd=if(s!=null&&n!=null)s+n else null;pending=null;duration=0.0}
        }}
        require(pending==null&&parts.any{it.name.endsWith(".ts")||it.name.endsWith(".m4s")}&&parts.size<=30000){"无有效分片或分片过多"}
        return Plan(out,parts)
    }
}

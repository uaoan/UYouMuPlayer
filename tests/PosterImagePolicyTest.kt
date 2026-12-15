package com.umovie.core

// Standalone test double for Http; no external requests or Android SDK required.
internal object Http {
    const val DEFAULT_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    data class Response(val status:Int,val body:ByteArray)
    val calls=mutableListOf<Map<String,String>>()
    val results=java.util.ArrayDeque<Response>()
    fun request(method:String,url:String,headers:Map<String,String>,body:ByteArray?,timeout:Long,redirects:Boolean,max:Long):Response {
        check(method=="GET" && url.startsWith("https://") && body==null && timeout==10000L && redirects && max==PosterImagePolicy.MAX_BYTES)
        calls.add(headers);return results.removeFirst()
    }
}
fun main(){
    val jpeg=byteArrayOf(-1,-40,-1,1);val png=byteArrayOf(-119,80,78,71,13,10,26,10)
    val avif=byteArrayOf(0,0,0,20)+"ftypavif".toByteArray();val html="<html>error</html>".toByteArray()
    check(PosterImagePolicy.mime(jpeg)=="image/jpeg");check(PosterImagePolicy.mime(png)=="image/png");check(PosterImagePolicy.mime(avif)=="image/avif");check(PosterImagePolicy.mime(html)==null)
    val u="https://images.example.invalid/a.jpg?x=a+b";val ref="https://source.example.invalid/"
    Http.results.add(Http.Response(200,png));check(PosterImagePolicy.fetch(u,ref,false,null)?.second=="image/png")
    check(Http.calls.last()["Referer"]==ref);check(Http.calls.last()["User-Agent"]==PosterImagePolicy.SOURCE_UA);check(!Http.calls.last()["Accept"].orEmpty().contains("avif"))
    Http.results.add(Http.Response(403,html));Http.results.add(Http.Response(200,avif));val image=PosterImagePolicy.fetch(u,ref,true,{jpeg});check(image?.first?.contentEquals(jpeg)==true && image.second=="image/jpeg");check(Http.calls.takeLast(2).map{it["Referer"]}==listOf(ref,"https://images.example.invalid/"))
    Http.results.add(Http.Response(200,html));check(PosterImagePolicy.fetch(u,ref,false,null)==null)
    check(PosterImagePolicy.fetch("http://127.0.0.1:7788/img",ref,false,null)==null)
    val encode = { value:String -> java.net.URLEncoder.encode(value,"UTF-8") }
    val nested = "http://127.0.0.1:7788/img?u=${encode(u)}&r=${encode(ref)}"
    val relay = PosterImagePolicy.relay(nested,"https://wrong.example.invalid/")!!
    check(relay.url==u && relay.referer==ref)
    check(PosterImagePolicy.relay("http://localhost:7788/img?u=${encode("/cover/a.jpg")}&r=${encode(ref)}",null)?.url=="https://source.example.invalid/cover/a.jpg")
    check(PosterImagePolicy.relay("http://localhost:7788/img?u=${encode("http://localhost:7788/img")}",ref)==null)
    Http.results.add(Http.Response(200,png));check(PosterImagePolicy.fetch(relay.url,relay.referer,false,null,windowsFirst=true)?.second=="image/png")
    check(Http.calls.last()["User-Agent"]!!.contains("Chrome/126.0.0.0") && Http.calls.last()["Accept"]!!.contains("image/avif") && Http.calls.last()["Referer"]==ref)
    val traces=mutableListOf<String>();Http.results.add(Http.Response(200,png));check(PosterImagePolicy.fetch(relay.url,relay.referer,true,{jpeg},windowsFirst=true,decodeFirst=true,trace={traces.add(it)})?.second=="image/jpeg");check(traces.any{it.contains("HTTP 200")} && traces.any{it.contains("native bitmap decode")})
    println("PASS native-first decode callback and privacy-preserving diagnostics")
    println("PASS native loopback descriptor resolution, query preservation, relative URL, recursive loopback rejection and shared Windows-style request headers")
    println("PASS image signature detection, original referer/UA, alternate referer, AVIF transcode callback, HTML rejection, no legacy localhost request (mock Http)")
}

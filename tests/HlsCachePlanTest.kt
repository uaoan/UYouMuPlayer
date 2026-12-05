package com.umovie.core
import java.io.File
import java.net.URI

fun main(args:Array<String>){
    val root=File(args[0]);val source=File(root,"source");val output=File(root,"offline").apply{mkdirs()}
    val base="https://fixture.invalid/media/index.m3u8"
    val plan=HlsCachePlan.parse(base,File(source,"index.m3u8").readText())
    check(plan.parts.any{it.name.endsWith(".mp4")});check(plan.parts.any{it.name.endsWith(".m4s")});check(plan.parts.all{it.start!=null&&it.length!=null})
    check(plan.lines.none{it.startsWith("#EXT-X-BYTERANGE")});check(plan.lines.any{it.startsWith("#EXT-X-MAP:URI=\"part-")})
    for(p in plan.parts){val file=File(source,URI(p.url).path.substringAfterLast('/'));val bytes=file.readBytes();val offset=p.start!!.toInt();val len=p.length!!.toInt();File(output,p.name).writeBytes(bytes.copyOfRange(offset,offset+len))}
    File(output,"index.m3u8").writeText(plan.lines.joinToString("\n"));println("PASS actual fMP4 byte-range HLS reconstruction: ${plan.parts.size} files, ${plan.parts.sumOf{it.length!!}} bytes")
    val master="#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"sep\",NAME=\"English\",URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,AUDIO=\"sep\"\nexternal.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nplain.m3u8\n"
    check(HlsCachePlan.variants(base,master).single().url.endsWith("plain.m3u8"));println("PASS master variant with external audio excluded")
    val ts="#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\n#EXT-X-BYTERANGE:100@10\na.ts\n#EXTINF:2,\n#EXT-X-BYTERANGE:200\na.ts\n#EXT-X-ENDLIST\n"
    val t=HlsCachePlan.parse(base,ts);check(t.parts[1].start==110L&&t.parts[1].length==200L);println("PASS implicit range offset")
    check(runCatching{HlsCachePlan.parse(base,ts.replace("#EXT-X-ENDLIST","#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"key\"\n#EXT-X-ENDLIST"))}.isFailure);println("PASS protected media rejected")
}

package com.umovie.core
import java.io.File
import java.net.URI
fun main(args:Array<String>){
    val source=File(args[0],"source");val output=File(args[0],"offline").apply{mkdirs()}
    val list=File(source,"index.m3u8").readText();val plan=HlsCachePlan.parse("https://fixture.invalid/index.m3u8",list)
    check(plan.parts.any{it.key&&it.length==16L});check(plan.lines.any{it.startsWith("#EXT-X-KEY:METHOD=AES-128,URI=\"part-")})
    check(plan.lines.first{it.startsWith("#EXT-X-KEY:")}.substringAfter("IV=")==list.lines().first{it.startsWith("#EXT-X-KEY:")}.substringAfter("IV="))
    for(p in plan.parts){val f=File(source,URI(p.url).path.substringAfterLast('/'));val b=f.readBytes();check(!p.key||b.size==16);File(output,p.name).writeBytes(b)}
    File(output,"index.m3u8").writeText(plan.lines.joinToString("\n"));println("PASS standard AES-128 encrypted HLS offline plan preserves IV and encrypted segments")
    for(method in listOf("SAMPLE-AES","SAMPLE-AES-CTR"))check(runCatching{HlsCachePlan.parse("https://fixture.invalid/index.m3u8",list.replace("METHOD=AES-128","METHOD=$method"))}.isFailure)
    check(runCatching{HlsCachePlan.parse("https://fixture.invalid/index.m3u8",list.replace("METHOD=AES-128","METHOD=AES-128,KEYFORMAT=\"com.example.drm\""))}.isFailure)
    println("PASS DRM/sample encryption rejection")
}

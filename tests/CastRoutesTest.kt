package com.umovie.core

fun main() {
    val base="http://127.0.0.1:12345"; val address="http://192.168.0.5:8787"; val token="fixture"
    val map=CastRoutes(base,token,address)
    val original="$base/p/video.m3u8?t=$token&u=hidden"
    val published=map.add(original)
    check(published.startsWith("$address/c/"));check(!published.contains("hidden")&&!published.contains(token))
    check(map.lookup(published.removePrefix(address))==original)
    check(map.lookup(published.removePrefix(address)+"?u=another")==null)
    check(runCatching{map.add("https://example.invalid/p/segment.ts?t=$token")}.isFailure)
    check(runCatching{map.add("$base/index.html?t=$token")}.isFailure)
    check(runCatching{map.add("$base/p/segment.ts?t=wrong")}.isFailure)
    val playlist="#EXTM3U\n#EXT-X-MAP:URI=\"$base/p/init.m4s?t=$token\"\n#EXTINF:4,\n$base/p/segment.m4s?t=$token\n#EXT-X-ENDLIST"
    val output=map.playlist(playlist);check(!output.contains(base)&&!output.contains(token));check(output.contains("#EXT-X-ENDLIST"))
    check(runCatching{map.playlist("#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"$base/p/key?t=$token\"")}.isFailure)
    val cache=CastRoutes(base,token,address)
    val local="$base/p/cache/$token/episode-one/index.m3u8"
    val localPublished=cache.add(local)
    check(cache.lookup(localPublished.removePrefix(address))==local)
    val rewritten=cache.playlist("#EXTM3U\n#EXT-X-MAP:URI=\"part-0.mp4\"\n#EXTINF:4,\npart-1.m4s\n#EXT-X-ENDLIST",local)
    check(!rewritten.contains(token)&&!rewritten.contains("part-"))
    val segment=rewritten.lines().first{it.startsWith(address)}
    check(cache.lookup(segment.removePrefix(address))=="$base/p/cache/$token/episode-one/part-1.m4s")
    check(runCatching{cache.add("$base/p/cache/$token/episode-two/media.mp4")}.isFailure)
    check(runCatching{cache.add("$base/p/cache/wrong/episode-one/media.mp4")}.isFailure)
    println("PASS offline cached HLS relative paths, token and episode isolation")
    println("PASS opaque route lookup, HLS rewriting, token and origin isolation, unsupported protection rejection")
}

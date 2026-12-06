package com.umovie.core
fun main(){
    val a="12345678-1234-1234-1234-123456789abc";val b="87654321-4321-4321-4321-cba987654321"
    val peer="192.168.1.9";val prefix="http://$peer:34567/c/$a/$b"
    check(WatchMediaPolicy.valid("$prefix.mp4",a,b,peer));check(WatchMediaPolicy.valid("$prefix.m3u8",a,b,peer))
    listOf("http://127.0.0.1:34567/c/$a/$b.mp4","http://192.168.1.10:34567/c/$a/$b.mp4","$prefix.mp4?x=1","$prefix.mp4#x","http://user@$peer:34567/c/$a/$b.mp4","http://$peer:34567/p/cache/$a/media.mp4","$prefix.bin","https://$peer:34567/c/$a/$b.mp4").forEach{check(!WatchMediaPolicy.valid(it,a,b,peer))}
    check(!WatchMediaPolicy.valid("$prefix.mp4","../x",b,peer));println("PASS peer-bound MP4/HLS grant validation and 9 invalid URLs/IDs")
    val routes=CastRoutes("http://127.0.0.1:1234",a,"http://$peer:34567")
    val base="http://127.0.0.1:1234/p/cache/$a/$b/index.m3u8"
    val grant=routes.add(base);check(WatchMediaPolicy.valid(grant,a,b,peer));val playlist=routes.playlist("#EXTM3U\n#EXTINF:1,\npart-0.ts\n#EXT-X-ENDLIST",base)
    val seg=playlist.lineSequence().first{it.startsWith("http")};check(routes.lookup(java.net.URI(seg).path)==base.substringBeforeLast('/')+"/part-0.ts")
    check(runCatching{routes.add("http://127.0.0.1:1234/p/cache/$a/$a/media.mp4")}.isFailure);println("PASS HLS segment mapping and cross-cache scope rejection")
    val dir=kotlin.io.path.createTempDirectory("watch-cache").toFile();try{java.io.File(dir,"media.mp4").writeBytes(byteArrayOf(1,2,3));java.io.File(dir,"validator.txt").writeText("v");check(LanCachePolicy.validate("mp4",dir,true)==3L);check(runCatching{LanCachePolicy.validate("mp4",dir)}.isFailure);java.io.File(dir,"media.mp4").delete();java.io.File(dir,"validator.txt").delete();java.io.File(dir,"index.m3u8").writeText("#EXTM3U\n#EXTINF:1,\npart-0.ts\n#EXT-X-ENDLIST");java.io.File(dir,"part-0.ts").writeBytes(byteArrayOf(1));java.io.File(dir,"playlist-id.txt").writeText("x");java.io.File(dir,"partial.m3u8").writeText("partial");check(LanCachePolicy.validate("hls",dir,true)>0);java.io.File(dir,"index.m3u8").writeText("#EXTM3U\nhttp://example.com/a.ts\n#EXT-X-ENDLIST");check(runCatching{LanCachePolicy.validate("hls",dir,true)}.isFailure);println("PASS real local cache sidecars tolerated, external HLS references rejected")}finally{dir.deleteRecursively()}
}

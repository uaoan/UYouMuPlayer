package com.umovie.core
fun main(){
 val lines=listOf("#EXTM3U","#EXT-X-TARGETDURATION:4","#EXT-X-PLAYLIST-TYPE:VOD","#EXT-X-MEDIA-SEQUENCE:5","#EXT-X-MAP:URI=\"part-0.mp4\"","#EXTINF:4,","part-1.m4s","#EXTINF:4,","part-2.m4s","#EXT-X-ENDLIST")
 check(HlsPartialPlaylist.prefix(lines){false}==null)
 check(HlsPartialPlaylist.prefix(lines){it=="part-1.m4s"}==null)
 val a=HlsPartialPlaylist.prefix(lines){it!="part-2.m4s"}!!
 check(a.contains("#EXT-X-PLAYLIST-TYPE:EVENT")&&a.contains("part-1.m4s")&&!a.contains("part-2.m4s")&&!a.contains("#EXT-X-ENDLIST"))
 val b=HlsPartialPlaylist.prefix(lines){true}!!;check(b.contains("part-2.m4s")&&b.contains("#EXT-X-ENDLIST"))
 val key=listOf("#EXTM3U","#EXT-X-KEY:METHOD=AES-128,URI=\"part-0.bin\"","#EXTINF:4,","part-1.ts","#EXT-X-ENDLIST")
 check(HlsPartialPlaylist.prefix(key){it.endsWith("ts")}==null)
 println("PASS HLS partial playlist: missing map/key blocks playback; contiguous committed prefix; EVENT update; final ENDLIST")
}

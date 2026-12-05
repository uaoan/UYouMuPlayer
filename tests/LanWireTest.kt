package com.umovie.core

import java.io.*
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.security.MessageDigest
import kotlin.random.Random

fun main(){
    val payload=Random(42).nextBytes(3*1024*1024+19)
    val code=AtomicReference<String>();val pool=Executors.newSingleThreadExecutor()
    ServerSocket(0).use {server->
        val receiver=pool.submit<ByteArray>{server.accept().use{s->val c=LanWire.handshake(DataInputStream(s.getInputStream()),DataOutputStream(s.getOutputStream()),false);code.set(c.code);check(c.text()=="approved");c.text("approved");val size=c.text().toInt();val out=ByteArrayOutputStream();while(out.size()<size)out.write(c.receive());c.text("saved");out.toByteArray()}}
        Socket("127.0.0.1",server.localPort).use{s->val c=LanWire.handshake(DataInputStream(s.getInputStream()),DataOutputStream(s.getOutputStream()),true);c.text("approved");check(c.text()=="approved");check(c.code==code.get()&&c.code.length==8);c.text(payload.size.toString());payload.asList().chunked(128*1024).forEach{c.send(it.toByteArray())};check(c.text()=="saved")}
        check(MessageDigest.isEqual(receiver.get(10,TimeUnit.SECONDS),payload));println("PASS actual TCP encrypted 3 MiB transfer, matching pairing code and acknowledgment")
    };pool.shutdownNow()
    val key=ByteArray(32){it.toByte()};val output=ByteArrayOutputStream();val send=LanWire.Channel(DataInputStream(ByteArrayInputStream(byteArrayOf())),DataOutputStream(output),key,key,"00000000");send.text("test payload");val encrypted=output.toByteArray();check(!String(encrypted,Charsets.ISO_8859_1).contains("test payload"));encrypted[encrypted.lastIndex]=(encrypted.last().toInt() xor 1).toByte();val recv=LanWire.Channel(DataInputStream(ByteArrayInputStream(encrypted)),DataOutputStream(ByteArrayOutputStream()),key,key,"00000000");check(runCatching{recv.text()}.isFailure);println("PASS ciphertext tampering rejected")
    val oversized=ByteArrayOutputStream();DataOutputStream(oversized).writeInt(LanWire.MAX_FRAME+1);check(runCatching{LanWire.readRaw(DataInputStream(ByteArrayInputStream(oversized.toByteArray())))}.isFailure);println("PASS oversized frame rejected")
    val dir=kotlin.io.path.createTempDirectory("youmu-cache-policy").toFile();try{
        File(dir,"media.mp4").writeBytes(payload);check(LanCachePolicy.validate("mp4",dir)==payload.size.toLong());File(dir,"media.mp4").delete();File(dir,"part-0.bin").writeBytes(ByteArray(16));File(dir,"part-1.ts").writeBytes(byteArrayOf(1,2,3));val index=File(dir,"index.m3u8");val valid="#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"part-0.bin\"\n#EXTINF:1,\npart-1.ts\n#EXT-X-ENDLIST\n";index.writeText(valid);check(LanCachePolicy.validate("hls",dir)>0);println("PASS completed MP4 and self-contained HLS cache validation")
        index.writeText(valid.replace("part-1.ts","../secret.ts"));check(runCatching{LanCachePolicy.validate("hls",dir)}.isFailure);index.writeText(valid.replace("part-1.ts","https://example.com/seg.ts"));check(runCatching{LanCachePolicy.validate("hls",dir)}.isFailure);index.writeText(valid);File(dir,"part-1.ts").delete();check(runCatching{LanCachePolicy.validate("hls",dir)}.isFailure);check(!LanCachePolicy.allowed("../x"));println("PASS path traversal, external segment and missing segment rejection")
        check(LanCachePolicy.imageExt(byteArrayOf(-119,80,78,71,13,10,26,10))=="png");check(LanCachePolicy.imageExt("<html>".toByteArray())==null);println("PASS cover signature checks")
    }finally{dir.deleteRecursively()}
}

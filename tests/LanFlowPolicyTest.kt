package com.umovie.core

import java.io.*
import java.net.*
import java.util.concurrent.*
import java.util.concurrent.atomic.AtomicLong
import java.security.MessageDigest

private fun until(test:()->Boolean){val end=System.nanoTime()+5_000_000_000L;while(!test()){check(System.nanoTime()<end){"等待超时"};Thread.sleep(10)}}
private fun transfer(pauseSender:Boolean,cancel:Boolean=false){
    ServerSocket(0,8,InetAddress.getLoopbackAddress()).use{server->
        val data=ByteArray(LanFlow.CHUNK*24+19){(it%251).toByte()};val output=ByteArrayOutputStream();val sent=AtomicLong();val received=AtomicLong();val a=LanFlow();val b=LanFlow();val sockets=ArrayBlockingQueue<Socket>(1);val ex=Executors.newFixedThreadPool(2)
        try{
            val receiver=ex.submit {server.accept().use{s->s.soTimeout=10000;sockets.put(s);val c=LanWire.handshake(DataInputStream(s.getInputStream()),DataOutputStream(s.getOutputStream()),false);b.receive(c,output,data.size.toLong()){n->if(received.addAndGet(n)==LanFlow.CHUNK.toLong()&&!pauseSender)b.pause(true)}}}
            Socket(InetAddress.getLoopbackAddress(),server.localPort).use{s->s.soTimeout=10000;val sender=ex.submit{val c=LanWire.handshake(DataInputStream(s.getInputStream()),DataOutputStream(s.getOutputStream()),true);a.send(c,data.inputStream(),data.size.toLong()){n->if(sent.addAndGet(n)==LanFlow.CHUNK.toLong()&&pauseSender)a.pause(true)}}
                val target=if(pauseSender)a else b;val opposite=if(pauseSender)b else a
                until{target.paused&&opposite.remotePaused};val n=received.get();check(n==LanFlow.CHUNK.toLong());Thread.sleep(650);check(received.get()==n&&sent.get()==n)
                if(cancel){a.cancel();s.close();check(runCatching{sender.get(3,TimeUnit.SECONDS)}.isFailure);check(runCatching{receiver.get(3,TimeUnit.SECONDS)}.isFailure);check(received.get()<data.size);println("PASS cancel during pause closes socket and cannot complete transfer")}
                else {target.pause(false);sender.get(8,TimeUnit.SECONDS);receiver.get(8,TimeUnit.SECONDS);check(output.toByteArray().contentEquals(data));check(sent.get()==data.size.toLong()&&received.get()==data.size.toLong());println("PASS ${if(pauseSender)"sender" else "receiver"} pause / heartbeat / resume: ${data.size} bytes verified")}
            }
        }finally{ex.shutdownNow()}
    }
}
fun main(){
    transfer(true);transfer(false);transfer(true,true)
    val url="https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/%E7%94%B5%E5%BD%B1%E5%85%88%E7%94%9F/manifest.json"
    val direct=ModuleFilePolicy.parse(url);check(direct.url==url&&direct.sha==null);check(ModuleFilePolicy.bases("","",listOf(direct,direct))==listOf(""))
    val data="fixture".toByteArray();val sha=MessageDigest.getInstance("SHA-256").digest(data).joinToString(""){"%02x".format(it)};val hash=ModuleFilePolicy.parse(sha);check(hash.url==null&&hash.sha==sha);ModuleFilePolicy.verify(data,hash);check(runCatching{ModuleFilePolicy.verify("bad".toByteArray(),hash)}.isFailure);check(ModuleFilePolicy.bases("guoapp-modules/ikanbot","v1.0.0",listOf(direct,hash)).size==3);check(ModuleFilePolicy.parse("").sha==null)
    for(invalid in listOf("file:///etc/passwd","garbage","https://user:pass@example.com/a","https://example.com/a#bad"))check(runCatching{ModuleFilePolicy.parse(invalid)}.isFailure)
    println("PASS direct URL, legacy SHA-256, mixed references, missing digest and malformed reference rejection")
}

package com.umovie.core
import java.io.*
import java.net.*
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
fun main(){
    ServerSocket(0,1,InetAddress.getLoopbackAddress()).use { server ->
        val other=CompletableFuture.supplyAsync { server.accept().use { s ->
            s.soTimeout=5000
            val c=LanWire.handshake(DataInputStream(s.getInputStream()),DataOutputStream(s.getOutputStream()),false)
            c.text(c.code);check(c.text()=="approved");c.text("approved");check(c.text()=="player:42:1.5");c.text("route:settings");c.code
        }}
        Socket(InetAddress.getLoopbackAddress(),server.localPort).use { s ->
            s.soTimeout=5000;val c=LanWire.handshake(DataInputStream(s.getInputStream()),DataOutputStream(s.getOutputStream()),true)
            check(c.text()==c.code);c.text("approved");check(c.text()=="approved");c.text("player:42:1.5");check(c.text()=="route:settings");check(other.get(5,TimeUnit.SECONDS)==c.code)
            println("PASS actual TCP ECDH pairing code and AES-GCM bidirectional playback/route frames")
        }
    }
}

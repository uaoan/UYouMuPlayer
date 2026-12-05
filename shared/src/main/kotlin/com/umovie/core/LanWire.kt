package com.umovie.core

import java.io.DataInputStream
import java.io.DataOutputStream
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.KeyAgreement
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import java.nio.ByteBuffer

/** Authenticated chunks. Compare the displayed code on BOTH devices before approval.
 * Ephemeral keys are never persisted. Independent directional keys and counters prevent nonce reuse. */
internal object LanWire {
    const val MAX_FRAME=1024*1024
    fun keys():KeyPair=KeyPairGenerator.getInstance("EC").apply{initialize(ECGenParameterSpec("secp256r1"))}.generateKeyPair()
    private fun hash(vararg chunks:ByteArray):ByteArray=MessageDigest.getInstance("SHA-256").run{chunks.forEach{update(it)};digest()}
    fun writeRaw(out:DataOutputStream,b:ByteArray){require(b.size<=MAX_FRAME);out.writeInt(b.size);out.write(b);out.flush()}
    fun readRaw(input:DataInputStream,max:Int=MAX_FRAME):ByteArray {val n=input.readInt();require(n in 0..max){"局域网消息长度无效"};return ByteArray(n).also{input.readFully(it)}}
    fun handshake(input:DataInputStream,out:DataOutputStream,sender:Boolean):Channel {
        val pair=keys();val local=pair.public.encoded
        // Sender commits to its public key before receiving the receiver key. No secret in discovery.
        val remote=if(sender){writeRaw(out,local);readRaw(input,512)}else{val r=readRaw(input,512);writeRaw(out,local);r}
        val pub=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(remote))
        val secret=KeyAgreement.getInstance("ECDH").run{init(pair.private);doPhase(pub,true);generateSecret()}
        val transcript=if(sender)hash(local,remote)else hash(remote,local)
        val seed=hash("YouMu LAN v1".toByteArray(),secret,transcript)
        val a=hash(seed,"send".toByteArray());val b=hash(seed,"receive".toByteArray())
        val code=((ByteBuffer.wrap(hash(seed,"verify".toByteArray())).int.toLong() and 0xffffffffL)%100000000).toString().padStart(8,'0')
        return Channel(input,out,if(sender)a else b,if(sender)b else a,code)
    }
    class Channel(private val input:DataInputStream,private val out:DataOutputStream,private val writeKey:ByteArray,private val readKey:ByteArray,val code:String) {
        private var w=0L;private var r=0L
        private fun crypt(key:ByteArray,index:Long,mode:Int,data:ByteArray):ByteArray=Cipher.getInstance("AES/GCM/NoPadding").run{
            init(mode,SecretKeySpec(key,"AES"),GCMParameterSpec(128,ByteBuffer.allocate(12).putInt(0).putLong(index).array()));doFinal(data)
        }
        fun send(data:ByteArray){require(data.size<=MAX_FRAME-16);writeRaw(out,crypt(writeKey,w++,Cipher.ENCRYPT_MODE,data))}
        fun receive():ByteArray=crypt(readKey,r++,Cipher.DECRYPT_MODE,readRaw(input))
        fun text(value:String)=send(value.toByteArray(Charsets.UTF_8))
        fun text():String=receive().toString(Charsets.UTF_8)
    }
}

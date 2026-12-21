package com.umovie.core

import java.math.BigInteger
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyFactory
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Standard HGhubX v1 cryptographic primitives, scoped to a single script invocation. */
internal class HgCrypto {
    private val keys=HashMap<Int,KeyPair>()
    private var next=0
    data class PublicKey(val handle:Int,val bytes:ByteArray)
    fun create():PublicKey {
        require(next<16){"临时密钥数量超限"}
        val generator=KeyPairGenerator.getInstance("EC")
        generator.initialize(ECGenParameterSpec("secp256r1"))
        val pair=generator.generateKeyPair();val pub=pair.public as ECPublicKey
        val handle=++next;keys[handle]=pair
        fun coordinate(v:BigInteger):ByteArray { val b=v.toByteArray();return ByteArray(32).also{System.arraycopy(b,maxOf(0,b.size-32),it,maxOf(0,32-b.size),minOf(32,b.size))} }
        return PublicKey(handle,byteArrayOf(4)+coordinate(pub.w.affineX)+coordinate(pub.w.affineY))
    }
    fun derive(handle:Int,peer:ByteArray,salt:ByteArray,infos:List<String>):List<ByteArray> {
        require(infos.size in 1..8&&infos.all{it.toByteArray().size<=4096}&&salt.size<=4096){"HKDF 参数超限"}
        val pair=keys.remove(handle)?:error("ECDH handle 无效或已消费")
        require(peer.size==65&&peer[0]==4.toByte()){ "ECDH 公钥格式无效" }
        val point=ECPoint(BigInteger(1,peer.copyOfRange(1,33)),BigInteger(1,peer.copyOfRange(33,65)))
        val public=KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(point,(pair.public as ECPublicKey).params))
        val agreement=KeyAgreement.getInstance("ECDH");agreement.init(pair.private);agreement.doPhase(public,true)
        val shared=agreement.generateSecret();val prk=hmac(if(salt.isEmpty())ByteArray(32)else salt,shared)
        try{return infos.map{hmac(prk,it.toByteArray(Charsets.UTF_8)+byteArrayOf(1))}}finally{shared.fill(0);prk.fill(0)}
    }
    companion object {
        fun decode(s:String):ByteArray {require(s.length<=3*1024*1024){"Base64 输入超限"};return runCatching{Base64.getDecoder().decode(s)}.getOrElse{Base64.getUrlDecoder().decode(s)}}
        fun b64(b:ByteArray)=Base64.getEncoder().encodeToString(b)
        fun url(b:ByteArray)=Base64.getUrlEncoder().withoutPadding().encodeToString(b)
        fun hmac(key:ByteArray,data:ByteArray):ByteArray {require(key.size<=4096&&data.size<=2*1024*1024){"HMAC 输入超限"};val mac=Mac.getInstance("HmacSHA256");mac.init(SecretKeySpec(if(key.isEmpty())byteArrayOf(0)else key,"HmacSHA256"));return mac.doFinal(data)}
        fun gcm(encrypt:Boolean,key:ByteArray,nonce:ByteArray,data:ByteArray,aad:ByteArray):ByteArray {
            require(key.size==32&&nonce.size==12&&data.size<=2*1024*1024&&aad.size<=65536){"AES-GCM 参数无效"}
            val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(if(encrypt)Cipher.ENCRYPT_MODE else Cipher.DECRYPT_MODE,SecretKeySpec(key,"AES"),GCMParameterSpec(128,nonce));c.updateAAD(aad);return c.doFinal(data)
        }
    }
}

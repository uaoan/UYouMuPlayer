package com.umovie.core
fun main(){
 val a=HgCrypto();val b=HgCrypto();val x=a.create();val y=b.create();val salt=byteArrayOf(1,2,3);val labels=listOf("fixture-one","fixture-two")
 val ak=a.derive(x.handle,y.bytes,salt,labels);val bk=b.derive(y.handle,x.bytes,salt,labels)
 check(ak.zip(bk).all{it.first.contentEquals(it.second)});check(!ak[0].contentEquals(ak[1]));check(runCatching{a.derive(x.handle,y.bytes,salt,labels)}.isFailure)
 val nonce=ByteArray(12);val plain="Local generic fixture".toByteArray();val aad="fixture".toByteArray();val enc=HgCrypto.gcm(true,ak[0],nonce,plain,aad)
 check(HgCrypto.gcm(false,bk[0],nonce,enc,aad).contentEquals(plain));check(runCatching{HgCrypto.gcm(false,bk[0],nonce,enc,byteArrayOf(1))}.isFailure)
 check(HgCrypto.b64(HgCrypto.hmac("key".toByteArray(),"The quick brown fox jumps over the lazy dog".toByteArray()))=="97yD9DBThCSxMpjmqm+xQ+9NWaFJRhdZl0edvC0aPNg=")
 println("PASS generic HG crypto: ephemeral P256/HKDF agreement, single-use handles, AES-GCM and HMAC vector (local data only)")
}

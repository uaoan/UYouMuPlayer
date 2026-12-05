package com.umovie.core
import java.security.MessageDigest

fun main() {
    val bytes="synthetic module".toByteArray()
    val digest=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}
    val hash=ModuleFilePolicy.parse(digest)
    val url=ModuleFilePolicy.parse("https://example.test/path/manifest.json")
    val js=ModuleFilePolicy.parse("https://example.test/path/main.js")
    check(ModuleFilePolicy.bases("","",listOf(url,js))==listOf(""))
    check(ModuleFilePolicy.bases("fixture/repo","v1.0.0",listOf(url,hash)).size==3)
    ModuleFilePolicy.verify(bytes,hash)
    check(runCatching{ModuleFilePolicy.verify("changed".toByteArray(),hash)}.isFailure)
    fun validate(index:String,actual:String,installed:String?=null,reinstall:Boolean=false)=ModuleFilePolicy.validateManifest("fixture",index,"fixture",actual,installed,reinstall)
    validate("1.0.0","1.0.0")
    check(runCatching{validate("1.0.0","1.0.2")}.exceptionOrNull()!!.message!!.contains("版本不一致"))
    check(runCatching{validate("1.0.2","1.0.0",null,true)}.isFailure)
    check(runCatching{ModuleFilePolicy.validateManifest("fixture","1.0.0","other","1.0.0",null)}.exceptionOrNull()!!.message!!.contains("ID 不一致"))
    check(runCatching{validate("1.0.0","1.0.0","1.0.2")}.exceptionOrNull()!!.message!!.contains("低于已安装"))
    validate("1.0.0","1.0.0","1.0.2",true)
    check(runCatching{validate("1.0.0","1.0.2","1.0.2",true)}.isFailure)
    check(runCatching{validate("1.0.0","")}.isFailure)
    check(ModuleFilePolicy.compareVersions("v1.0.10","1.0.9")>0)
    val r2="https://example.r2.dev/a/manifest.json"
    check(ModuleFilePolicy.freshUrl(r2,"1")==r2+"?_youmu_refresh=1")
    check(ModuleFilePolicy.freshUrl(r2+"?signature=test","1")==r2+"?signature=test")
    check(ModuleFilePolicy.freshUrl("https://example.com/file","1")=="https://example.com/file")
    println("PASS: direct/mixed/hash references, digest mismatch, exact index version, ID mismatch, explicit downgrade, mismatch still refused during reinstall, R2 cache busting and signed URL preservation")
}

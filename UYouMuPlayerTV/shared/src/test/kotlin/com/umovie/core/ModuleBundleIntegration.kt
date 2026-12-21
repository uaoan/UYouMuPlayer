package com.umovie.core

import org.json.JSONObject
import java.nio.file.Files
import java.util.zip.ZipInputStream

fun main() {
    val a=Files.createTempDirectory("youmu-bundle-a").toFile()
    val b=Files.createTempDirectory("youmu-bundle-b").toFile()
    try {
        val first=ModuleStore(Store(a));val second=ModuleStore(Store(b))
        for(id in listOf("fixture_a","fixture_b"))first.install(JSONObject().put("id",id).put("name",id).put("version","1.0").put("api",1).put("adult",false),"module.exports = {};")
        first.edit("fixture_a", "普通影视 A")
        first.edit("fixture_b", "普通影视 A")
        val exported=first.exportBundle(listOf("fixture_a"))
        check(exported.fileName=="普通影视 A.zip")
        val single=exported.bytes
        ZipInputStream(single.inputStream()).use { check(it.nextEntry.name=="普通影视 A/manifest.json"); check(it.nextEntry.name=="普通影视 A/main.js") }
        check(second.importBundle(single).getJSONArray("installed").length()==1)
        val multi=first.exportZip(listOf("fixture_a","fixture_b"))
        ZipInputStream(multi.inputStream()).use { zip ->
            val paths=generateSequence{zip.nextEntry?.name}.toList()
            check(paths==listOf("普通影视 A/manifest.json","普通影视 A/main.js","普通影视 A (2)/manifest.json","普通影视 A (2)/main.js"))
        }
        first.install(JSONObject().put("id","restricted_fixture").put("name","fixture").put("version","1.0").put("adult",true),"module.exports = {};")
        first.install(JSONObject().put("id","unknown_fixture").put("name","fixture").put("version","1.0"),"module.exports = {};")
        val all = first.exportZip(listOf("fixture_a","restricted_fixture","unknown_fixture"))
        ZipInputStream(all.inputStream()).use { zip -> check(generateSequence { zip.nextEntry?.name }.count()==6) }
        val result=second.importBundle(multi)
        check(result.getJSONArray("installed").length()==2 && result.getJSONArray("failed").length()==0)
        check(second.manifest("fixture_b")!=null && second.mainJs("fixture_b")==first.mainJs("fixture_b"))
        check(runCatching { second.importBundle(byteArrayOf(1,2,3)) }.isFailure)
        println("PASS module bundle round trip")
    } finally { a.deleteRecursively();b.deleteRecursively() }
}

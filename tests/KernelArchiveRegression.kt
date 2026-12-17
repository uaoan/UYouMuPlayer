package com.umovie.core
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
fun main(){
    val dir=kotlin.io.path.createTempDirectory("kernel-regression").toFile()
    try{
        val zip=File(dir,"test.zip");val script=File(dir,"out.js")
        val good="/* fixture */\n"+"var player = 1;\n".repeat(200)
        for ((id,name) in listOf("dash" to "dash.all.umd.min.js","hls" to "hls.min.js","shaka" to "shaka-player.compiled.js")){
            ZipOutputStream(zip.outputStream()).use{z->
                z.putNextEntry(ZipEntry("docs/unrelated.bin"));val b=ByteArray(1024*1024);repeat(80){z.write(b)};z.closeEntry()
                z.putNextEntry(ZipEntry("../$name"));z.write("wrong".repeat(300).toByteArray());z.closeEntry()
                z.putNextEntry(ZipEntry("package/dist/$name"));z.write(good.toByteArray());z.closeEntry()
            }
            KernelArchive.extract(id,zip,script);check(script.readText()==good)
            println("PASS $id: archive expanded size >64MB, only valid script extracted")
        }
        check(runCatching{KernelArchive.copy(ByteArray(1025).inputStream(),java.io.ByteArrayOutputStream(),1024)}.isFailure)
        val counts=mutableListOf<Long>();val bytes=KernelArchive.copy(ByteArray(200000).inputStream(),java.io.ByteArrayOutputStream(),300000){counts.add(it)}
        check(bytes==200000L&&counts.last()==bytes&&counts.zipWithNext().all{it.first<it.second})
        println("PASS stream size guard and real byte progress")
    }finally{dir.deleteRecursively()}
}

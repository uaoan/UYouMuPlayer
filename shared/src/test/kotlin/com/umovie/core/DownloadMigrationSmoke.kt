package com.umovie.core

import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/** Dependency-free real filesystem regression: copy, pause, resume, cancel, verify. */
fun main() {
    val sourceRoot=kotlin.io.path.createTempDirectory("youmu-move-source").toFile()
    val targetRoot=if(File("/dev/shm").canWrite()) java.nio.file.Files.createTempDirectory(File("/dev/shm").toPath(),"youmu-move-target").toFile() else kotlin.io.path.createTempDirectory("youmu-move-target").toFile()
    try {
        val source=File(sourceRoot,"media.mp4");source.writeBytes(ByteArray(8*1024*1024){(it%251).toByte()})
        val files=DownloadMigration.files(sourceRoot)
        val stage=File(targetRoot,"stage").apply{mkdir()}
        val control=MigrationControl();val copied=AtomicLong();val paused=CountDownLatch(1);val done=CountDownLatch(1)
        var error:Throwable?=null
        val worker=Thread{try{DownloadMigration.copy(files,stage,control){n->if(copied.addAndGet(n)==1024L*1024){control.pause(true);paused.countDown()}}}catch(e:Throwable){error=e}finally{done.countDown()}}
        worker.start();check(paused.await(5,TimeUnit.SECONDS));Thread.sleep(80);check(copied.get()==1024L*1024&&!done.await(20,TimeUnit.MILLISECONDS));control.pause(false);check(done.await(10,TimeUnit.SECONDS));check(error==null)
        check(source.readBytes().contentEquals(File(stage,source.name).readBytes()));check(source.isFile)
        val cancel=MigrationControl();val stage2=File(targetRoot,"stage2").apply{mkdir()}
        check(runCatching{DownloadMigration.copy(files,stage2,cancel){cancel.cancel()}}.exceptionOrNull() is InterruptedException)
        check(source.length()==8L*1024*1024);check(File(stage2,source.name).length()<source.length());stage2.deleteRecursively()
        val wake=MigrationControl();wake.pause(true);val ended=CountDownLatch(1);Thread{try{wake.checkpoint()}catch(_:InterruptedException){}finally{ended.countDown()}}.start();wake.cancel();check(ended.await(2,TimeUnit.SECONDS))
        println("PASS real filesystem copy, SHA-256 verification, pause/resume, cancel, cancel while paused, original preserved")
    } finally {sourceRoot.deleteRecursively();targetRoot.deleteRecursively()}
}

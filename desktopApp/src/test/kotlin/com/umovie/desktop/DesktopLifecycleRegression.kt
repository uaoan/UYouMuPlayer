package com.umovie.desktop

import java.nio.file.Files
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicInteger

/** Pure JVM regression, no SWT/Windows or internet needed. */
fun main() {
    val dir = Files.createTempDirectory("youmu-lifecycle-test").toFile()
    try {
        val first = DesktopLifecycle(dir, 111)
        first.start()
        val marker = File(dir, "last-session.state")
        check(marker.readText().startsWith("running pid=111"))
        DesktopLifecycle(dir, 112).log("Secondary launch")
        check(marker.readText().startsWith("running pid=111"))
        val second = DesktopLifecycle(dir, 222)
        second.start()
        check(File(dir, "lifecycle.log").readText().contains("previous=running pid=111"))
        val start = CountDownLatch(1)
        val wins = AtomicInteger()
        val threads = List(24) { Thread { start.await(); if (second.beginShutdown("test")) wins.incrementAndGet() }.apply { start() } }
        start.countDown(); threads.forEach { it.join() }
        check(wins.get() == 1 && second.isStopping)
        check(marker.readText().startsWith("stopping pid=222"))
        second.completeShutdown(true)
        check(marker.readText().startsWith("clean pid=222"))
        val third = DesktopLifecycle(dir, 333)
        third.start()
        check(File(dir, "lifecycle.log").readText().contains("previous=clean pid=222"))
        check(third.beginShutdown("test failure")); third.completeShutdown(false)
        check(marker.readText().startsWith("shutdown-incomplete pid=333"))
        check(File(dir, "lifecycle.log").readText().contains("pid=333 Shutdown cleanup complete; clean=false"))
        println("PASS: process IDs, abnormal/clean session markers, concurrent shutdown gate, secondary launch isolation, incomplete cleanup")
    } finally { dir.deleteRecursively() }
}

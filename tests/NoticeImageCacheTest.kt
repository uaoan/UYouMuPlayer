package com.umovie.core

import java.nio.file.Files

fun main() {
    val dir = Files.createTempDirectory("notice-cache-test").toFile()
    try {
        val a = "https://example.invalid/first.png"
        val b = "https://example.invalid/new.png"
        val png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII="
        val cache = NoticeImageCache(dir)
        check(cache.read(0,a)==null)
        check(cache.write(0,a,png))
        check(NoticeImageCache(dir).read(0,a)==png)
        check(cache.read(0,b)==null)
        check(runCatching { cache.write(0,b,"invalid") }.isFailure)
        check(cache.read(0,a)==png)
        check(cache.write(0,b,png))
        check(NoticeImageCache(dir).read(0,a)==null)
        check(NoticeImageCache(dir).read(0,b)==png)
        check(cache.write(1,a,png) && cache.read(1,a)==png)
        check(runCatching { cache.write(16,a,png) }.isFailure)
        check(dir.listFiles()!!.size==2)
        println("PASS persistent cache: restart, URL match, changed URL replacement, invalid write preserves previous, separate slots, bounds")
    } finally { dir.deleteRecursively() }
}

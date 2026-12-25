package com.github.avbox.osc.util

import java.io.File

object AvPlatformFiles {
    private fun fallbackDir(sub: String): String {
        val f = File(System.getProperty("java.io.tmpdir"), "umovie_tvbox/" + sub)
        if (!f.exists()) f.mkdirs()
        return f.absolutePath
    }

    private val ctxCacheDir: String
        get() = try { AppContextHolder.context()?.cacheDir?.absolutePath ?: fallbackDir("cache") } catch (t: Throwable) { fallbackDir("cache") }

    val externalStorageRoot: String
        get() = try {
            val ctx = AppContextHolder.context()
            val ext = ctx?.getExternalFilesDir(null)
            if (ext != null) ext.parentFile?.parentFile?.absolutePath ?: ctx.filesDir.parentFile.absolutePath
            else fallbackDir("sdcard")
        } catch (t: Throwable) { fallbackDir("sdcard") }

    val cacheDir: String get() = ctxCacheDir
    val filesDir: String
        get() = try { AppContextHolder.context()?.filesDir?.absolutePath ?: ctxCacheDir } catch (t: Throwable) { ctxCacheDir }

    val externalCacheDir: String? get() = null
    val externalFilesDir: String? get() = null
}

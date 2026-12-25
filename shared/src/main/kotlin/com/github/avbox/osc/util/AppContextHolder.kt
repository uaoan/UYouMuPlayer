package com.github.avbox.osc.util

import android.app.Application
import android.content.Context

object AppContextHolder {
    @Volatile
    private var ctx: Context? = null

    @JvmStatic
    fun install(context: Context) {
        BootGuard.install()
        ctx = try { context.applicationContext ?: context } catch (t: Throwable) { context }
    }

    @JvmStatic
    fun context(): Context? = ctx

    @JvmStatic
    fun application(): Application? = ctx as? Application
}

package com.github.avbox.osc.util

import java.lang.reflect.Method
import java.util.concurrent.atomic.AtomicBoolean

object BootGuard {
    const val SCOPE_VOD = "vod"
    const val SCOPE_LIVE = "live"

    private val installed = AtomicBoolean(false)
    @Volatile private var previousHandler: Thread.UncaughtExceptionHandler? = null

    @JvmStatic fun isJarDisabled(path: String): Boolean { install(); return false }
    @JvmStatic fun onJarLoadStart(path: String, scope: String) { install() }
    @JvmStatic fun scheduleStableRunReset() {}

    private fun isAndroidRuntime(): Boolean {
        val rt = System.getProperty("java.runtime.name", "").lowercase()
        val vm = System.getProperty("java.vm.name", "").lowercase()
        return rt.contains("android") || vm.contains("dalvik")
    }

    private fun report(tag: String, msg: String, t: Throwable) {
        runCatching { AppLog.e(tag, msg, t) }
        runCatching { System.err.println(tag + ": " + msg + " -> " + t) }
    }

    @JvmStatic
    fun install() {
        if (installed.get()) return
        synchronized(installed) {
            if (installed.getAndSet(true)) return
            try {
                previousHandler = Thread.getDefaultUncaughtExceptionHandler()
                val prev = previousHandler
                Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
                    try {
                        val isAndroid = isAndroidRuntime()
                        val isMain = isAndroid && thread.name == "main"
                        report("BootGuard", "Intercepted uncaught on thread " + thread.name, throwable)
                        if (isMain) {
                            // Keep Android main Looper alive like AVBox/Cockroach instead of letting KillApplicationHandler exit the process.
                            try {
                                val loopMethod: Method = Class.forName("android.os.Looper").getMethod("loop")
                                while (true) {
                                    try {
                                        loopMethod.invoke(null)
                                        break
                                    } catch (loopErr: Throwable) {
                                        val cause = (loopErr as? java.lang.reflect.InvocationTargetException)?.targetException ?: loopErr
                                        report("BootGuard", "Main loop callback error (kept alive)", cause)
                                    }
                                }
                            } catch (fatal: Throwable) {
                                report("BootGuard", "Unable to restart main looper", fatal)
                            }
                        }
                        // Background threads: swallow (never delegate to Android KillApplicationHandler).
                    } catch (inner: Throwable) {
                        runCatching { System.err.println("BootGuard inner error: " + inner) }
                    }
                }
            } catch (t: Throwable) {
                report("BootGuard", "install failed", t)
            }
        }
    }
}

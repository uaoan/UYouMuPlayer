package com.umovie.app

import android.content.Context
import android.os.Build
import android.util.Log
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Persistent runtime and crash log writer shown by 关于 → 软件日志. */
object AppLog {
    private const val MAX_LOG_BYTES = 512L * 1024L
    private const val MAX_CRASH_FILES = 20
    private const val MAX_APP_LOG_BYTES = 1024L * 1024L
    @Volatile private var installed = false
    @Volatile private var appContext: Context? = null

    private fun logDir(ctx: Context): File = File(ctx.applicationContext.filesDir, "logs").also { runCatching { it.mkdirs() } }
    private fun time(): String = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US).format(Date())

    private fun rotate(file: File, maxBytes: Long) {
        runCatching {
            if (file.exists() && file.length() > maxBytes) {
                val backup = File(file.parentFile, file.name.removeSuffix(".log") + ".previous.log")
                if (backup.exists()) backup.delete()
                file.renameTo(backup)
            }
        }
    }

    private fun appendFile(ctx: Context, name: String, text: String, maxBytes: Long) {
        runCatching {
            val dir = logDir(ctx)
            val f = File(dir, name)
            rotate(f, maxBytes)
            f.appendText(text)
        }
    }

    fun install(context: Context) {
        appContext = context.applicationContext
        if (installed) return
        installed = true
        val ctx = context.applicationContext
        runCatching { logDir(ctx) }
        log("APP", "process start pid=${android.os.Process.myPid()} sdk=${Build.VERSION.SDK_INT} device=${Build.MANUFACTURER} ${Build.MODEL} abis=${Build.SUPPORTED_ABIS.joinToString(",")}")
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            try { crash(ctx, thread, throwable) } catch (_: Throwable) {}
            if (previous != null) previous.uncaughtException(thread, throwable)
        }
    }

    fun log(tag: String, message: String) {
        val ctx = appContext ?: return
        val clean = message.replace("\r", "").take(2000)
        appendFile(ctx, "app.log", "${time()} I/$tag $clean\n", MAX_LOG_BYTES)
    }

    fun error(tag: String, message: String, throwable: Throwable? = null) {
        val ctx = appContext ?: return
        val clean = message.replace("\r", "").take(2000)
        val stack = throwable?.let { "\n" + it.stackTraceToString().take(12000) } ?: ""
        appendFile(ctx, "app.log", "${time()} E/$tag $clean$stack\n", MAX_LOG_BYTES)
    }

    private fun crash(ctx: Context, thread: Thread, throwable: Throwable) {
        val sw = StringWriter()
        throwable.printStackTrace(PrintWriter(sw))
        val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
        val body = buildString {
            appendLine("==== 优幕 Android 崩溃日志 ====")
            appendLine("时间: ${time()}")
            appendLine("版本: ${runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName }.getOrDefault("?")}")
            appendLine("设备: ${Build.MANUFACTURER} ${Build.MODEL} / Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})")
            appendLine("ABI: ${Build.SUPPORTED_ABIS.joinToString(",")}")
            appendLine("线程: ${thread.name} (id=${thread.id})")
            appendLine("异常: ${throwable.javaClass.name}: ${throwable.message ?: ""}")
            appendLine("---- 堆栈 ----")
            append(sw.toString())
            appendLine()
        }
        appendFile(ctx, "crash-$stamp.log", body, MAX_APP_LOG_BYTES)
        appendFile(ctx, "app.log", "${time()} F/CRASH ${throwable.javaClass.name}: ${throwable.message ?: ""} (${thread.name})\n", MAX_LOG_BYTES)
        // Keep only the most recent crash files.
        runCatching {
            val crashes = logDir(ctx).listFiles { f -> f.isFile && f.name.startsWith("crash-") }?.sortedByDescending { it.name } ?: emptyList()
            crashes.drop(MAX_CRASH_FILES).forEach { it.delete() }
        }
        Log.e("UMovieCrash", body.take(4000))
    }
}

/** Umeng+ U-App analytics. Initialised once in Application.onCreate. */
object UmengStats {
    private const val APP_KEY = "6b28ef8c0d31d875f4fb85b6"
    private const val CHANNEL = "youmu"
    @Volatile private var ready = false
    private var currentPage = ""

    fun init(context: Context) {
        if (ready) return
        runCatching {
            val ctx = context.applicationContext
            com.umeng.commonsdk.UMConfigure.setLogEnabled(false)
            // The app shows its own privacy / terms notice; analytics is a core local feature here.
            com.umeng.commonsdk.UMConfigure.submitPolicyGrantResult(ctx, true)
            com.umeng.commonsdk.UMConfigure.preInit(ctx, APP_KEY, CHANNEL)
            com.umeng.commonsdk.UMConfigure.init(ctx, APP_KEY, CHANNEL, com.umeng.commonsdk.UMConfigure.DEVICE_TYPE_PHONE, null)
            com.umeng.analytics.MobclickAgent.setPageCollectionMode(com.umeng.analytics.MobclickAgent.PageMode.MANUAL)
            ready = true
            AppLog.log("UMENG", "Umeng analytics initialized")
        }.onFailure { AppLog.error("UMENG", "Umeng init failed", it) }
    }

    fun resume(context: Context) {
        if (!ready) init(context)
        runCatching { if (ready) com.umeng.analytics.MobclickAgent.onResume(context.applicationContext) }
    }

    fun pause(context: Context) {
        runCatching { if (ready) com.umeng.analytics.MobclickAgent.onPause(context.applicationContext) }
    }

    fun page(context: Context, name: String) {
        if (!ready) return
        val clean = name.trim().take(64)
        if (clean.isEmpty() || clean == currentPage) return
        val previous = currentPage
        currentPage = clean
        runCatching {
            if (previous.isNotEmpty()) com.umeng.analytics.MobclickAgent.onPageEnd(previous)
            com.umeng.analytics.MobclickAgent.onPageStart(clean)
        }
    }

    fun endPage() {
        if (!ready || currentPage.isEmpty()) return
        runCatching { com.umeng.analytics.MobclickAgent.onPageEnd(currentPage) }
    }
}
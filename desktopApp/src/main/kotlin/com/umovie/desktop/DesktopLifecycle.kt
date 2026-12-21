package com.umovie.desktop

import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.time.Instant
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.atomic.AtomicBoolean

/** Local diagnostics only. No automatic process restart or remote log reporting. */
internal class DesktopLifecycle(private val directory: File, private val pid: Long = ProcessHandle.current().pid()) {
    private val stopping = AtomicBoolean(false)
    private val marker = File(directory, "last-session.state")
    val isStopping: Boolean get() = stopping.get()

    private fun logsDir(): File = File(directory, "logs").also { runCatching { it.mkdirs() } }

    @Synchronized fun appLog(tag: String, message: String) {
        runCatching {
            val file = File(logsDir(), "app.log")
            if (file.length() > 512 * 1024) {
                val previous = File(logsDir(), "app.previous.log")
                previous.delete()
                if (!file.renameTo(previous)) file.delete()
            }
            file.appendText("${Instant.now()} I/$tag ${message.take(4000)}\n")
        }
    }

    @Synchronized fun crash(thread: Thread, error: Throwable) {
        runCatching {
            val sw = StringWriter()
            error.printStackTrace(PrintWriter(sw))
            val stamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss"))
            val body = buildString {
                appendLine("==== 优幕 Windows 崩溃日志 ====")
                appendLine("时间: ${Instant.now()}")
                appendLine("版本: ${runCatching { com.umovie.core.AppTransfer.VERSION }.getOrDefault("?")}")
                appendLine("系统: ${System.getProperty("os.name")} ${System.getProperty("os.version")} ${System.getProperty("os.arch")}")
                appendLine("Java: ${System.getProperty("java.version")} ${System.getProperty("java.vendor")}")
                appendLine("线程: ${thread.name} (id=${thread.id})")
                appendLine("异常: ${error.javaClass.name}: ${error.message ?: ""}")
                appendLine("---- 堆栈 ----")
                append(sw.toString())
                appendLine()
            }
            File(logsDir(), "crash-$stamp.log").writeText(body)
            appLog("CRASH", "${error.javaClass.name}: ${error.message ?: ""} (${thread.name})")
            crashes().drop(20).forEach { it.delete() }
        }
    }

    private fun crashes(): List<File> = logsDir().listFiles { f -> f.isFile && f.name.startsWith("crash-") }?.sortedByDescending { it.name } ?: emptyList()

    fun installCrashHandler() {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try { crash(thread, error) } catch (_: Throwable) {}
            previous?.uncaughtException(thread, error)
        }
    }

    @Synchronized fun log(message: String) {
        runCatching {
            val file = File(directory, "lifecycle.log")
            if (file.length() > 512 * 1024) {
                val previous = File(directory, "lifecycle.previous.log")
                previous.delete()
                if (!file.renameTo(previous)) file.delete()
            }
            file.appendText("${Instant.now()} pid=$pid ${message.take(16000)}\n")
        }
    }

    // Called only after acquiring the process lock. Secondary invocations never change the marker.
    @Synchronized fun start() {
        val prior = runCatching { if (marker.isFile) marker.readText().take(300) else "none" }.getOrDefault("unreadable")
        log("Primary process start; previous=$prior")
        writeState("running")
    }

    fun beginShutdown(reason: String): Boolean {
        if (!stopping.compareAndSet(false, true)) return false
        log("Explicit application shutdown: $reason")
        writeState("stopping")
        return true
    }

    fun completeShutdown(clean: Boolean) {
        log("Shutdown cleanup complete; clean=$clean")
        writeState(if (clean) "clean" else "shutdown-incomplete")
    }

    @Synchronized private fun writeState(state: String) {
        runCatching { marker.writeText("$state pid=$pid at=${Instant.now()}") }
    }
}

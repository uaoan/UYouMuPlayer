package com.umovie.desktop

import java.io.File
import java.time.Instant
import java.util.concurrent.atomic.AtomicBoolean

/** Local diagnostics only. No automatic process restart or remote log reporting. */
internal class DesktopLifecycle(private val directory: File, private val pid: Long = ProcessHandle.current().pid()) {
    private val stopping = AtomicBoolean(false)
    private val marker = File(directory, "last-session.state")
    val isStopping: Boolean get() = stopping.get()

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

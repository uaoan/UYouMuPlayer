package com.umovie.core

import java.io.File
import java.io.FileOutputStream
import java.nio.file.Files
import java.nio.file.LinkOption.NOFOLLOW_LINKS
import java.security.MessageDigest

/** Pausing is cooperative, at bounded chunks, including verification. */
internal class MigrationControl {
    private val monitor = Object()
    @Volatile var paused = false; private set
    @Volatile var cancelled = false; private set
    fun pause(value: Boolean) = synchronized(monitor) { if (!cancelled) paused = value; monitor.notifyAll() }
    fun cancel() = synchronized(monitor) { cancelled = true; paused = false; monitor.notifyAll() }
    fun checkpoint() = synchronized(monitor) {
        while (paused && !cancelled) monitor.wait()
        if (cancelled || Thread.currentThread().isInterrupted) throw InterruptedException("迁移已取消")
    }
}

internal object DownloadMigration {
    fun files(dir: File): List<File> {
        require(Files.isDirectory(dir.toPath(), NOFOLLOW_LINKS)) { "原缓存目录不存在或为链接：$dir" }
        return (dir.listFiles() ?: error("无法读取原目录：$dir")).sortedBy { it.name }.also { entries ->
            require(entries.isNotEmpty() && entries.all { Files.isRegularFile(it.toPath(), NOFOLLOW_LINKS) }) { "缓存包含非普通文件，已停止迁移" }
        }
    }

    /** Only stage verified bytes. Caller publishes and commits metadata before deleting source. */
    fun copy(files: List<File>, stage: File, control: MigrationControl, onBytes: (Long) -> Unit) {
        val buffer = ByteArray(1024 * 1024)
        for (source in files) {
            control.checkpoint()
            val size = source.length()
            val target = File(stage, source.name)
            val digest = MessageDigest.getInstance("SHA-256")
            var count = 0L
            source.inputStream().use { input -> FileOutputStream(target).use { out ->
                while (true) {
                    control.checkpoint()
                    val n = input.read(buffer); if (n < 0) break
                    out.write(buffer, 0, n); digest.update(buffer, 0, n); count += n; onBytes(n.toLong())
                }
                out.fd.sync()
            } }
            require(count == size && source.length() == size && target.length() == size) { "复制期间文件大小发生变化：${source.name}" }
            val verify = MessageDigest.getInstance("SHA-256")
            target.inputStream().use { input -> while (true) {
                control.checkpoint(); val n = input.read(buffer); if (n < 0) break; verify.update(buffer, 0, n)
            } }
            require(digest.digest().contentEquals(verify.digest())) { "文件校验失败：${source.name}" }
        }
        control.checkpoint()
    }
}

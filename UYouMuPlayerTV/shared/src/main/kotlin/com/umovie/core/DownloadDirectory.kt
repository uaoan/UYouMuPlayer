package com.umovie.core

import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** Filesystem operations for a user-selected download destination. */
internal object DownloadDirectory {
    fun validate(selected: File): File {
        val dir = selected.canonicalFile
        require(dir.isDirectory) { "请选择存在的文件夹" }
        // Probe actual write access; canWrite alone is not reliable on Windows ACLs.
        val probe = Files.createTempFile(dir.toPath(), ".youmu-write-", ".tmp")
        Files.delete(probe)
        return dir
    }

    /** Publish a complete LAN episode, even when source and target are on different disks. */
    fun publish(source: File, target: File) {
        require(!target.exists()) { "下载目标已存在" }
        // An atomic move is cheap on the same volume. Across volumes copy into a
        // private staging directory, then publish by rename on the destination volume.
        try {
            Files.move(source.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE)
            return
        } catch (_: java.io.IOException) { /* cross-volume / unsupported atomic move */ }
        val stage = Files.createTempDirectory(target.parentFile.toPath(), ".youmu-receive-").toFile()
        try {
            val files = source.listFiles() ?: error("无法读取接收文件")
            for (file in files) {
                require(file.isFile) { "无效接收文件" }
                Files.copy(file.toPath(), File(stage, file.name).toPath())
            }
            Files.move(stage.toPath(), target.toPath())
        } finally { stage.deleteRecursively() }
    }
}

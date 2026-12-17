package com.umovie.core

import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.zip.ZipFile

/** Select exactly one standalone browser build without inflating source maps, docs or tests. */
internal object KernelArchive {
    const val MAX_DOWNLOAD = 512L * 1024 * 1024
    const val MAX_SCRIPT = 32L * 1024 * 1024
    fun copy(input: InputStream, out: OutputStream, limit: Long, progress: (Long) -> Unit = {}): Long {
        val buf = ByteArray(64 * 1024); var total = 0L
        while (true) {
            val n = input.read(buf); if (n < 0) break
            total += n; require(total <= limit) { "文件超过安全大小限制（${limit / 1048576} MB）" }
            out.write(buf, 0, n); progress(total)
        }
        return total
    }
    private fun rank(id: String, name: String): Int = when (id) {
        "hls" -> when(name) { "hls.min.js" -> 3; "hls.js" -> 2; else -> 0 }
        "dash" -> when(name) { "dash.all.min.js", "dash.all.umd.min.js" -> 3; "dash.all.debug.js", "dash.all.js", "dash.all.umd.js" -> 2; else -> 0 }
        "shaka" -> when(name) { "shaka-player.compiled.js" -> 3; "shaka-player.ui.js" -> 2; else -> 0 }
        else -> 0
    }
    fun extract(id: String, archive: File, candidate: File) {
        ZipFile(archive).use { zip ->
            require(zip.size() <= 150000) { "压缩包文件数量超过安全限制" }
            val entry = zip.entries().asSequence().filter { !it.isDirectory }.mapNotNull { e ->
                val path = e.name.replace('\\', '/')
                val rank = rank(id, path.substringAfterLast('/').lowercase())
                if (rank == 0 || path.startsWith('/') || path.contains(':') || path.split('/').any { it == ".." } || e.size > MAX_SCRIPT || e.size in 0..1024) null
                else Triple(e, rank, if(path.split('/').any { it.equals("dist",true) }) 1 else 0)
            }.maxWithOrNull(compareBy<Triple<java.util.zip.ZipEntry,Int,Int>> { it.second }.thenBy { it.third })?.first
                ?: error("压缩包中没有受支持的浏览器完整版 JS 文件")
            zip.getInputStream(entry).use { input -> candidate.outputStream().use { out -> copy(input, out, MAX_SCRIPT) } }
        }
        require(candidate.length() > 1024) { "内核脚本为空或不完整" }
        val prefix = candidate.inputStream().use { String(it.readNBytes(1024), Charsets.UTF_8) }.trimStart('\uFEFF',' ','\n','\r','\t')
        require(!prefix.startsWith("<")) { "下载内容不是 JavaScript" }
    }
}

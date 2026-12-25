package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile

/**
 * Reads the on-disk runtime / crash logs written by the Android and Windows hosts.
 * Android keeps logs in <filesDir>/logs (Core data dir is <filesDir>/data) plus the legacy
 * <filesDir>/startup.log. Windows keeps logs in the shared data dir and its logs/ folder.
 */
object AppLogs {
    private const val MAX_FILES = 100
    private const val MAX_READ_CHARS = 180_000
    private const val MAX_SCAN_BYTES = 4L * 1024 * 1024

    private data class Root(val dir: File, val prefix: String)

    private fun roots(dataDir: File, platform: String): List<Root> {
        val out = ArrayList<Root>()
        val base = if (platform == "android" && dataDir.parentFile != null) dataDir.parentFile!! else dataDir
        out.add(Root(File(base, "logs"), "logs/"))
        if (platform == "android") {
            // some older builds wrote logs beside the data folder
            out.add(Root(File(dataDir, "logs"), "data/logs/"))
        }
        out.add(Root(base, ""))
        return out
    }

    private fun kindOf(name: String): String {
        val n = name.lowercase()
        return when {
            n.contains("crash") || n.contains("fatal") || n.contains("exception") -> "crash"
            n.contains("startup") -> "startup"
            n.contains("lifecycle") -> "lifecycle"
            else -> "runtime"
        }
    }

    private fun scan(dataDir: File, platform: String): List<Pair<String, File>> {
        val out = LinkedHashMap<String, File>()
        val base = if (platform == "android" && dataDir.parentFile != null) dataDir.parentFile!! else dataDir
        for (root in roots(dataDir, platform)) {
            if (!root.dir.isDirectory) continue
            val files = root.dir.listFiles() ?: continue
            for (f in files) {
                if (!f.isFile) continue
                val lower = f.name.lowercase()
                if (!lower.endsWith(".log") && !lower.endsWith(".txt")) continue
                if (f.length() <= 0L) continue
                val rel = if (root.prefix.isEmpty()) f.name else root.prefix + f.name
                if (!out.containsKey(rel)) out[rel] = f
                if (out.size >= MAX_FILES) break
            }
            if (out.size >= MAX_FILES) break
        }
        return out.entries.map { it.key to it.value }
    }

    private fun resolveLog(dataDir: File, platform: String, id: String): Pair<String, File>? {
        if (id.isBlank() || id.contains("..") || id.startsWith("/") || id.contains("\\")) return null
        return scan(dataDir, platform).firstOrNull { it.first == id }
    }

    private fun tailText(f: File, maxChars: Int): Pair<String, Boolean> {
        val len = f.length()
        if (len <= maxChars * 4L) {
            val raw = runCatching { f.readText(Charsets.UTF_8) }.getOrDefault("")
            if (raw.length <= maxChars) return raw to false
            return raw.takeLast(maxChars) to true
        }
        return runCatching {
            RandomAccessFile(f, "r").use { raf ->
                val bytes = minOf(len, maxChars.toLong() * 4L).toInt()
                raf.seek(len - bytes)
                val buf = ByteArray(bytes)
                raf.readFully(buf)
                val text = String(buf, Charsets.UTF_8)
                text.takeLast(maxChars) to true
            }
        }.getOrDefault("" to false)
    }

    fun list(dataDir: File, platform: String): JSONArray {
        val arr = JSONArray()
        val rows = scan(dataDir, platform).sortedByDescending { it.second.lastModified() }
        for ((id, f) in rows) {
            val o = JSONObject()
            o.put("id", id)
            o.put("name", f.name)
            o.put("kind", kindOf(f.name))
            o.put("size", f.length())
            o.put("mtime", f.lastModified())
            arr.put(o)
        }
        return arr
    }

    fun read(dataDir: File, platform: String, id: String): JSONObject {
        val (rel, f) = resolveLog(dataDir, platform, id) ?: throw IllegalArgumentException("日志文件不存在")
        require(f.length() <= MAX_SCAN_BYTES * 4) { "日志文件过大，无法在页面中打开" }
        val (text, truncated) = tailText(f, MAX_READ_CHARS)
        val o = JSONObject()
        o.put("id", rel)
        o.put("name", f.name)
        o.put("kind", kindOf(f.name))
        o.put("size", f.length())
        o.put("mtime", f.lastModified())
        o.put("text", text)
        o.put("truncated", truncated)
        return o
    }

    fun clear(dataDir: File, platform: String): JSONObject {
        var removed = 0
        for ((_, f) in scan(dataDir, platform)) {
            if (runCatching { f.delete() }.getOrDefault(false)) removed++
        }
        return JSONObject().put("removed", removed)
    }

    /** Append a line to the platform log directory. Used by host crash handlers. */
    fun append(dataDir: File, platform: String, fileName: String, text: String) {
        val base = if (platform == "android" && dataDir.parentFile != null) dataDir.parentFile!! else dataDir
        val dir = File(base, "logs")
        dir.mkdirs()
        val safe = fileName.replace(Regex("[^A-Za-z0-9_.-]"), "_")
        val f = File(dir, safe)
        runCatching { f.appendText(text) }
    }
}
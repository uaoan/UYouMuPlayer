package com.umovie.core

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream

/**
 * Installed appearance-theme packages ("theme packs").
 *
 * A package is a small ZIP archive containing:
 *   - theme.json  { format:"youmu-theme", schema:1, id, name, desc, version, entry:"theme.css" }
 *   - theme.css   theme rules scoped to `.appearance-<id>` / `body[data-design="<id>"]`
 *
 * Packages are stored in `<dataDir>/themes/<id>/{theme.json,theme.css}`. The shared web UI
 * loads them at boot through `themes.list` / `themes.css`, so downloaded themes show up on the
 * appearance page and can be previewed/applied like the built-in themes.
 */
class ThemeStore(private val store: Store) {
    private val root = File(store.dir, "themes")
    private val lock = Any()

    companion object {
        const val MAX_ZIP_BYTES = 8 * 1024 * 1024
        const val MAX_ENTRY_BYTES = 4 * 1024 * 1024
        const val MAX_TOTAL_BYTES = 16 * 1024 * 1024
        const val MAX_ENTRIES = 200
        val ID_PATTERN = Regex("[A-Za-z0-9_-]{1,48}")
        val BUILTIN_IDS = setOf(
            "studio", "classic", "glass", "bloom", "mono", "aurora", "paper", "noir",
            "retro", "tide", "silk", "orbit", "prism", "canvas", "zenith"
        )

        fun normalizeId(raw: String?): String? {
            val id = raw?.trim().orEmpty()
            return id.takeIf { ID_PATTERN.matches(it) }
        }

        /** Map the remote `color` label ("浅色" / "深色" / "跟随系统") onto the app's theme key. */
        fun mapColor(raw: String?): String? {
            val v = raw?.trim()?.lowercase().orEmpty()
            if (v.isEmpty()) return null
            return when {
                v.contains("浅") || v.contains("light") || v.contains("白") -> "light"
                v.contains("深") || v.contains("dark") || v.contains("黑") -> "dark"
                v.contains("系统") || v.contains("system") || v.contains("auto") || v.contains("自动") -> "system"
                else -> null
            }
        }
    }

    private fun themeDir(id: String): File = File(root, normalizeId(id) ?: error("主题 ID 无效"))

    fun has(id: String): Boolean {
        val safe = normalizeId(id) ?: return false
        val dir = File(root, safe)
        return File(dir, "theme.json").isFile && File(dir, "theme.css").isFile
    }

    /** Remove an imported theme package. Built-in designs are never deletable. */
    fun delete(rawId: String): Boolean = synchronized(lock) {
        val id = normalizeId(rawId) ?: error("主题 ID 无效")
        // 内置主题外观已从界面移除；此处仅管理磁盘上的已导入主题包，允许删除任何已安装目录。
        val dir = File(root, id)
        require(dir.isDirectory) { "主题未安装" }
        val ok = dir.deleteRecursively()
        require(ok && !dir.exists()) { "删除主题失败" }
        true
    }

    fun list(): JSONArray = synchronized(lock) {
        val out = JSONArray()
        val dirs = root.listFiles()?.filter { it.isDirectory } ?: emptyList()
        val items = ArrayList<Pair<String, JSONObject>>()
        for (dir in dirs) {
            val id = normalizeId(dir.name) ?: continue
            val metaFile = File(dir, "theme.json")
            val cssFile = File(dir, "theme.css")
            if (!metaFile.isFile || !cssFile.isFile) continue
            val meta = runCatching { JSONObject(metaFile.readText(Charsets.UTF_8)) }.getOrNull() ?: continue
            meta.put("id", id)
            meta.put("downloaded", true)
            items.add(id to meta)
        }
        // Built-in order first, then extra packages by installation time.
        val builtinOrder = BUILTIN_IDS.toList()
        items.sortWith(compareBy({ builtinOrder.indexOf(it.first).let { i -> if (i < 0) Int.MAX_VALUE else i } }, { it.second.optLong("installedAt", 0L) }, { it.first }))
        for ((_, meta) in items) out.put(meta)
        out
    }

    fun css(rawId: String): String = synchronized(lock) {
        val id = normalizeId(rawId) ?: error("主题 ID 无效")
        val f = File(File(root, id), "theme.css")
        require(f.isFile) { "主题未安装" }
        require(f.length() <= MAX_ENTRY_BYTES) { "主题样式过大" }
        f.readText(Charsets.UTF_8)
    }

    /** Install a theme package from raw ZIP bytes. */
    fun installZip(bytes: ByteArray, fallbackId: String?, fallbackName: String?, source: String = ""): JSONObject = synchronized(lock) {
        require(bytes.isNotEmpty()) { "主题包为空" }
        require(bytes.size <= MAX_ZIP_BYTES) { "主题包超过 8 MB" }
        val files = HashMap<String, ByteArray>()
        var total = 0
        var count = 0
        ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                count++
                require(count <= MAX_ENTRIES) { "主题包条目超限" }
                val name = entry.name.replace('\\', '/')
                val parts = name.split('/').filter { it.isNotEmpty() }
                require(!name.startsWith("/") && parts.none { it == ".." || it == "." }) { "主题包路径无效" }
                val base = parts.lastOrNull()
                if (entry.isDirectory || base == null || (base != "theme.json" && base != "theme.css")) continue
                require(files[base] == null) { "主题包存在重复文件" }
                val buf = ByteArrayOutputStream()
                val chunk = ByteArray(8192)
                while (true) {
                    val n = zip.read(chunk)
                    if (n < 0) break
                    total += n
                    require(total <= MAX_TOTAL_BYTES) { "主题包解压超限" }
                    require(buf.size() + n <= MAX_ENTRY_BYTES) { "主题包文件过大" }
                    buf.write(chunk, 0, n)
                }
                files[base] = buf.toByteArray()
            }
        }
        val cssBytes = files["theme.css"] ?: error("主题包缺少 theme.css")
        val cssText = String(cssBytes, Charsets.UTF_8)
        require(cssText.isNotBlank()) { "主题样式为空" }
        val manifest = files["theme.json"]?.let { runCatching { JSONObject(String(it, Charsets.UTF_8).removePrefix("\uFEFF")) }.getOrNull() } ?: JSONObject()
        val id = normalizeId(manifest.optString("id")) ?: normalizeId(fallbackId) ?: error("主题 ID 无效")
        val manifestName = manifest.optString("name").trim().take(60)
        val remoteName = fallbackName.orEmpty().trim().take(60)
        val displayName = when {
            remoteName.isNotEmpty() -> remoteName
            manifestName.isNotEmpty() -> manifestName
            else -> id
        }
        val desc = manifest.optString("desc").trim().takeIf { it.isNotEmpty() }?.take(200) ?: "已下载主题"
        val dir = File(root, id)
        dir.mkdirs()
        val meta = JSONObject()
        meta.put("format", "youmu-theme")
        meta.put("schema", 1)
        meta.put("id", id)
        meta.put("name", displayName)
        if (manifestName.isNotEmpty()) meta.put("packageName", manifestName)
        meta.put("desc", desc)
        meta.put("version", manifest.optString("version").ifBlank { AppTransfer.VERSION })
        meta.put("entry", "theme.css")
        meta.put("source", source)
        meta.put("installedAt", System.currentTimeMillis())
        meta.put("downloaded", true)
        val cssFile = File(dir, "theme.css")
        val cssTmp = File(dir, "theme.css.tmp")
        cssTmp.writeBytes(cssBytes)
        replaceFile(cssTmp, cssFile)
        val metaFile = File(dir, "theme.json")
        val metaTmp = File(dir, "theme.json.tmp")
        metaTmp.writeText(meta.toString(2), Charsets.UTF_8)
        replaceFile(metaTmp, metaFile)
        meta
    }

    private fun replaceFile(tmp: File, target: File) {
        try {
            java.nio.file.Files.move(tmp.toPath(), target.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        } catch (_: java.nio.file.AtomicMoveNotSupportedException) {
            java.nio.file.Files.move(tmp.toPath(), target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        } catch (_: Throwable) {
            target.delete()
            java.nio.file.Files.move(tmp.toPath(), target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        }
    }

    /** Build a complete theme ZIP from raw CSS (supports __THEME_ID__ placeholder). Returns (bytes, id). */
    fun buildThemeZip(nameRaw: String, cssRaw: String): Pair<ByteArray, String> = synchronized(lock) {
        val id = "th_" + java.util.UUID.randomUUID().toString().replace("-", "").take(12)
        val name = nameRaw.trim().take(60).ifBlank { "自定义外观主题" }
        val cssText = cssRaw.replace("__THEME_ID__", id).trim()
        require(cssText.isNotEmpty()) { "主题样式为空" }
        val meta = JSONObject().put("format", "youmu-theme").put("schema", 1).put("id", id)
            .put("name", name).put("desc", "优幕导出的主题包").put("version", AppTransfer.VERSION)
            .put("entry", "theme.css").put("installedAt", System.currentTimeMillis())
        Pair(encodeThemeZip(meta, cssText.toByteArray(Charsets.UTF_8)), id)
    }

    /** Export an installed theme package as a re-importable ZIP. Returns (bytes, suggestedFileName). */
    fun exportZip(rawId: String): Pair<ByteArray, String> = synchronized(lock) {
        val id = normalizeId(rawId) ?: error("主题 ID 无效")
        val dir = themeDir(id)
        val metaFile = File(dir, "theme.json")
        val cssFile = File(dir, "theme.css")
        require(metaFile.isFile && cssFile.isFile) { "主题未安装" }
        val meta = runCatching { JSONObject(metaFile.readText(Charsets.UTF_8)) }.getOrDefault(JSONObject()).apply {
            put("id", id); put("entry", "theme.css"); remove("installedAt"); remove("downloaded"); remove("palette")
        }
        val name = meta.optString("name").ifBlank { id }
        val safeName = ("优幕-" + name).replace(Regex("[\\\\/:*?\"<>|]"), "_").take(80) + ".zip"
        Pair(encodeThemeZip(meta, cssFile.readBytes()), safeName)
    }

    private fun encodeThemeZip(meta: JSONObject, cssBytes: ByteArray): ByteArray {
        require(cssBytes.size <= MAX_ENTRY_BYTES) { "主题样式过大" }
        val bos = ByteArrayOutputStream()
        java.util.zip.ZipOutputStream(bos).use { zos ->
            zos.putNextEntry(java.util.zip.ZipEntry("theme.json"))
            zos.write(meta.toString(2).toByteArray(Charsets.UTF_8))
            zos.closeEntry()
            zos.putNextEntry(java.util.zip.ZipEntry("theme.css"))
            zos.write(cssBytes)
            zos.closeEntry()
        }
        return bos.toByteArray()
    }

    /** Download an HTTPS theme package and install it. */
    fun installFromUrl(url: String, fallbackId: String?, fallbackName: String?): JSONObject {
        val u = url.trim().toHttpUrlOrNull()?.takeIf { it.isHttps && it.username.isEmpty() && it.password.isEmpty() }
            ?: error("主题下载地址无效")
        val request = Request.Builder().url(u).header("Accept", "application/zip, application/octet-stream, */*").build()
        val client = Http.client.newBuilder().followRedirects(true).followSslRedirects(true).callTimeout(60, TimeUnit.SECONDS).build()
        client.newCall(request).execute().use { r ->
            require(r.isSuccessful) { "主题下载失败：HTTP ${r.code}" }
            val body = r.body ?: error("主题下载失败：响应为空")
            require(body.contentLength() <= MAX_ZIP_BYTES) { "主题包超过 8 MB" }
            val out = ByteArrayOutputStream()
            body.byteStream().use { input ->
                val buf = ByteArray(8192)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    require(out.size() + n <= MAX_ZIP_BYTES) { "主题包超过 8 MB" }
                    out.write(buf, 0, n)
                }
            }
            return installZip(out.toByteArray(), fallbackId, fallbackName, u.toString())
        }
    }
}
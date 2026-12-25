package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.Base64
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/** 优幕云备份：使用蓝奏云保存视频源、直播源、历史与收藏，并在需要时覆盖恢复。 */
class CloudBackup(private val store: Store, private val modules: ModuleStore, private val live: LiveSourceData) {
    companion object {
        const val FOLDER_NAME = "优幕云备份"
        const val FILE_NAME = "优幕云备份.zip"
        const val LEGACY_FILE_NAME = "优幕云备份.json"
        const val BACKUP_ENTRY = "优幕云备份.json"
        const val FORMAT = "youmu-cloud-backup"
        const val SCHEMA = 1
        const val MAX_BACKUP = 64 * 1024 * 1024
    }
    private val client = LanzouClient(store.file("lanzou-session.json"))
    private val metaFile = store.file("cloud-backup-meta.json")
    private val lock = Any()

    private data class Captured(val payload: JSONObject, val parts: JSONObject, val summary: JSONObject)

    private fun meta(): JSONObject = runCatching { if (metaFile.isFile) JSONObject(metaFile.readText(Charsets.UTF_8)) else null }.getOrNull() ?: JSONObject()
    private fun saveMeta(o: JSONObject) { runCatching { metaFile.writeText(o.toString(), Charsets.UTF_8) } }
    private fun errorMessage(e: Throwable): String = when {
        e is IllegalStateException -> e.message ?: "蓝奏云操作失败"
        e is org.json.JSONException -> "云端备份格式无效"
        else -> e.message ?: e.javaClass.simpleName
    }
    private fun isAuthError(e: Throwable): Boolean {
        val msg = errorMessage(e)
        return client.lastErrorCode == "AUTH_EXPIRED" || client.lastErrorCode == "NOT_LOGGED_IN" ||
            Regex("登录状态已失效|尚未登录|请重新登录|已掉线").containsMatchIn(msg)
    }
    private fun <T> call(block: () -> T): T = try { block() } catch (e: Throwable) {
        if (client.lastErrorCode == "AUTH_EXPIRED" || client.lastErrorCode == "NOT_LOGGED_IN") {
            // 保留提示，由前端重新登录；不在这里自动删除会话，避免尚未展示错误就丢失账号。
            throw IllegalStateException(errorMessage(e))
        }
        throw IllegalStateException(errorMessage(e))
    }

    /** 备份内容在进入蓝奏云前统一压成 ZIP，避免蓝奏云拒绝 .json 文件。 */
    private fun zipBackup(jsonBytes: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            zip.putNextEntry(ZipEntry(BACKUP_ENTRY))
            zip.write(jsonBytes)
            zip.closeEntry()
        }
        return out.toByteArray()
    }

    /** 下载后先解压出备份 JSON；同时兼容旧版直接上传的原始 JSON。 */
    private fun unpackBackup(bytes: ByteArray): ByteArray {
        val isZip = bytes.size >= 2 && bytes[0] == 'P'.code.toByte() && bytes[1] == 'K'.code.toByte()
        if (!isZip) return bytes
        var named: ByteArray? = null
        var first: ByteArray? = null
        ZipInputStream(bytes.inputStream()).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.isDirectory || !entry.name.endsWith(".json", true)) continue
                val out = ByteArrayOutputStream()
                val buf = ByteArray(8192)
                var total = 0
                while (true) {
                    val n = zip.read(buf)
                    if (n <= 0) break
                    total += n
                    require(total <= MAX_BACKUP) { "云端备份解压后超过 64MB" }
                    out.write(buf, 0, n)
                }
                val data = out.toByteArray()
                if (entry.name == BACKUP_ENTRY) named = data else if (first == null) first = data
            }
        }
        return named ?: first ?: throw IllegalStateException("压缩包中没有找到备份数据")
    }

    private fun capturePayload(selected: JSONObject, base: JSONObject?): Captured {
        val src = selected.optBoolean("sources", false)
        val liveOn = selected.optBoolean("liveSources", false)
        val hist = selected.optBoolean("history", false)
        val fav = selected.optBoolean("favorites", false)
        require(src || liveOn || hist || fav) { "请至少选择一项要备份的内容" }
        val baseParts = base?.optJSONObject("parts")
        val keepSources = src || (base != null && (baseParts?.optBoolean("sources", false) == true || base.has("modulesBase64") || base.has("tvbox")))
        val keepLive = liveOn || (base != null && (baseParts?.optBoolean("liveSources", false) == true || base.optJSONObject("liveSources") != null))
        val parts = JSONObject()
        if (src || keepSources) parts.put("sources", true)
        if (liveOn || keepLive) parts.put("liveSources", true)
        if (hist) parts.put("history", true)
        if (fav) parts.put("favorites", true)

        val payload = JSONObject().put("format", FORMAT).put("schema", SCHEMA).put("exportedAt", System.currentTimeMillis())
            .put("appVersion", AppTransfer.VERSION).put("parts", parts)
        val summary = JSONObject()

        if (src) {
            val installed = modules.installed()
            val ids = ArrayList<String>()
            for (i in 0 until installed.length()) {
                val id = installed.optJSONObject(i)?.optString("id") ?: ""
                if (id.isNotBlank()) ids.add(id)
            }
            if (ids.isNotEmpty()) {
                val useIds = if (ids.size > 500) ids.take(500) else ids
                val zip = modules.exportZip(useIds)
                require(zip.size <= 32 * 1024 * 1024) { "视频源数据超过备份大小限制" }
                payload.put("modulesBase64", Base64.getEncoder().encodeToString(zip)).put("modulesCount", useIds.size)
                summary.put("modules", useIds.size)
            } else summary.put("modules", 0)
            val tv = store.settings().optJSONObject("tvboxV1")
            if (tv != null) {
                payload.put("tvbox", tv)
                summary.put("tvbox", tv.optJSONArray("customLinks")?.length() ?: 0)
            } else summary.put("tvbox", 0)
        } else if (keepSources && base != null) {
            // 局部备份时保留云端已有的视频源，避免自动备份把视频源覆盖丢掉。
            val mb = base.optString("modulesBase64")
            if (mb.isNotBlank() && mb.length <= 48 * 1024 * 1024) {
                payload.put("modulesBase64", mb).put("modulesCount", base.optInt("modulesCount", 0))
            }
            summary.put("modules", base.optInt("modulesCount", 0))
            val tv = base.optJSONObject("tvbox")
            if (tv != null) payload.put("tvbox", tv)
            summary.put("tvbox", tv?.optJSONArray("customLinks")?.length() ?: 0)
        }

        if (liveOn) {
            val lv = live.exportAll()
            payload.put("liveSources", lv)
            summary.put("liveSources", lv.optJSONArray("sources")?.length() ?: 0)
        } else if (keepLive && base != null) {
            val lv = base.optJSONObject("liveSources")
            if (lv != null) payload.put("liveSources", lv)
            summary.put("liveSources", lv?.optJSONArray("sources")?.length() ?: 0)
        }

        val baseViewing = base?.optJSONObject("viewing")
        if (hist || fav) {
            val data = store.exportViewingData()
            val viewing = JSONObject()
            if (hist) {
                viewing.put("history", data.getJSONArray("history")).put("progress", data.getJSONObject("progress"))
                summary.put("history", data.getJSONArray("history").length()).put("progress", data.getJSONObject("progress").length())
            } else if (baseViewing != null && baseViewing.has("history") && baseViewing.has("progress")) {
                // 本次只备份收藏时，保留云端已有的历史与续播进度。
                viewing.put("history", baseViewing.optJSONArray("history") ?: JSONArray()).put("progress", baseViewing.optJSONObject("progress") ?: JSONObject())
            }
            if (fav) {
                viewing.put("favorites", data.getJSONArray("favorites"))
                summary.put("favorites", data.getJSONArray("favorites").length())
            } else if (baseViewing != null && baseViewing.has("favorites")) {
                viewing.put("favorites", baseViewing.optJSONArray("favorites") ?: JSONArray())
            }
            if (viewing.length() > 0) payload.put("viewing", viewing)
        } else if (baseViewing != null) {
            payload.put("viewing", baseViewing)
            if (baseParts?.optBoolean("history", false) == true) parts.put("history", true)
            if (baseParts?.optBoolean("favorites", false) == true) parts.put("favorites", true)
        }
        return Captured(payload, parts, summary)
    }

    private fun uploadPayload(c: Captured, now: Long, overwrite: Boolean = true): JSONObject {
        val jsonBytes = c.payload.toString().toByteArray(Charsets.UTF_8)
        val bytes = zipBackup(jsonBytes)
        require(bytes.size <= MAX_BACKUP) { "备份内容超过 64MB，请减少视频源后再试" }
        val folder = client.ensureFolder(FOLDER_NAME)
        val folderId = folder.optString("id")
        val files = client.listFolder(folderId).optJSONArray("files") ?: JSONArray()
        val existingNames = HashSet<String>()
        val oldIds = ArrayList<String>()
        for (i in 0 until files.length()) {
            val f = files.optJSONObject(i) ?: continue
            val name = f.optString("name")
            if (name.isNotBlank()) existingNames.add(name)
            if (overwrite && (name == FILE_NAME || name == LEGACY_FILE_NAME)) oldIds.add(f.optString("id"))
        }
        val targetName: String
        if (overwrite) {
            targetName = FILE_NAME
            // 覆盖上次上传：先移除同名旧文件，再上传最新备份压缩包。
            for (id in oldIds) if (id.isNotBlank()) client.deleteFile(id)
        } else {
            // 不覆盖：在同一文件夹里生成带时间戳的新备份文件名。
            val stamp = java.text.SimpleDateFormat("yyyyMMdd-HHmmss", java.util.Locale.US).format(java.util.Date(now))
            var candidate = "优幕云备份-$stamp.zip"
            var seq = 2
            while (existingNames.contains(candidate)) {
                candidate = "优幕云备份-$stamp-$seq.zip"
                seq++
            }
            targetName = candidate
        }
        val uploaded = try { client.upload(folderId, targetName, bytes) } catch (e: Throwable) {
            throw IllegalStateException("上传备份失败：${errorMessage(e)}")
        }
        val m = meta()
        m.put("lastBackupAt", now).put("parts", c.parts).put("size", bytes.size.toLong())
            .put("remoteId", uploaded.optString("id")).put("name", targetName).put("folderId", folderId).put("username", client.username)
        saveMeta(m)
        return JSONObject().put("file", JSONObject().put("id", uploaded.optString("id")).put("name", targetName).put("sizeBytes", bytes.size.toLong()).put("time", ""))
            .put("lastBackupAt", now).put("parts", c.parts).put("summary", c.summary).put("folderId", folderId)
    }

    /** 读取云端最新备份作为合并基底；没有旧备份时返回 null。 */
    private fun loadLatestPayload(folderId: String): JSONObject? {
        val files = client.listFolder(folderId).optJSONArray("files") ?: JSONArray()
        var target: JSONObject? = null
        for (i in 0 until files.length()) {
            val f = files.optJSONObject(i) ?: continue
            if (f.optString("name") == FILE_NAME) { target = f; break }
            if (target == null && f.optString("name").endsWith(".zip", true)) target = f
        }
        if (target == null) for (i in 0 until files.length()) {
            val f = files.optJSONObject(i) ?: continue
            if (f.optString("name").endsWith(".json", true)) { target = f; break }
        }
        val t = target ?: return null
        return runCatching {
            val raw = unpackBackup(client.downloadBytes(t.optString("id")))
            val p = JSONObject(String(raw, Charsets.UTF_8).removePrefix("\uFEFF"))
            if (p.optString("format") == FORMAT && p.optInt("schema", 0) == SCHEMA) p else null
        }.getOrNull()
    }

    fun status(): JSONObject = synchronized(lock) {
        val m = meta()
        JSONObject().put("loggedIn", client.isLoggedIn()).put("username", client.username).put("uid", client.uid)
            .put("folderName", FOLDER_NAME).put("fileName", FILE_NAME)
            .put("lastBackupAt", m.optLong("lastBackupAt", 0)).put("lastSize", m.optLong("size", 0))
            .put("lastParts", m.optJSONObject("parts") ?: JSONObject())
            .put("autoBackup", m.optBoolean("autoBackup", false))
    }

    fun setAuto(enabled: Boolean): JSONObject = synchronized(lock) {
        val m = meta(); m.put("autoBackup", enabled); saveMeta(m)
        JSONObject().put("autoBackup", enabled)
    }

    fun login(username: String, password: String): JSONObject = synchronized(lock) { call {
        client.login(username, password)
        val folder = client.ensureFolder(FOLDER_NAME)
        val m = meta(); m.put("folderId", folder.optString("id")); m.put("username", client.username); saveMeta(m)
        status().put("folderId", folder.optString("id"))
    } }

    fun logout(): JSONObject = synchronized(lock) { call {
        client.logout()
        val m = meta(); m.put("autoBackup", false); saveMeta(m)
        status()
    } }

    fun list(): JSONObject = synchronized(lock) { call {
        require(client.isLoggedIn()) { "请先登录蓝奏云账号" }
        val folder = client.ensureFolder(FOLDER_NAME)
        val files = client.listFolder(folder.optString("id")).optJSONArray("files") ?: JSONArray()
        // 将上次备份排在最前面，其余按名称/时间展示
        val sorted = ArrayList<JSONObject>()
        for (i in 0 until files.length()) files.optJSONObject(i)?.let { sorted.add(it) }
        sorted.sortWith(compareByDescending<JSONObject> { it.optString("name") == FILE_NAME || it.optString("name") == LEGACY_FILE_NAME }.thenByDescending { it.optString("time") })
        val arr = JSONArray(); sorted.forEach { arr.put(it) }
        val m = meta()
        JSONObject().put("folder", JSONObject().put("id", folder.optString("id")).put("name", folder.optString("name")))
            .put("files", arr).put("lastBackupAt", m.optLong("lastBackupAt", 0)).put("lastParts", m.optJSONObject("parts") ?: JSONObject())
    } }

    fun backup(selected: JSONObject, overwrite: Boolean = true): JSONObject = synchronized(lock) { call {
        require(client.isLoggedIn()) { "请先登录蓝奏云账号" }
        val now = System.currentTimeMillis()
        val captured = capturePayload(selected, null)
        uploadPayload(captured, now, overwrite)
    } }

    /** 每次启动软件时调用：确认蓝奏云仍在线后，自动备份历史播放（含续播进度）与我的收藏。 */
    fun autoBackup(): JSONObject = synchronized(lock) {
        if (!meta().optBoolean("autoBackup", false)) return JSONObject().put("status", "disabled")
        if (!client.isLoggedIn()) return JSONObject().put("status", "offline").put("message", "蓝奏云已掉线，请重新登录")
        try {
            val folder = client.ensureFolder(FOLDER_NAME)
            val folderId = folder.optString("id")
            val base = loadLatestPayload(folderId)
            val captured = capturePayload(JSONObject().put("history", true).put("favorites", true), base)
            return uploadPayload(captured, System.currentTimeMillis()).put("status", "ok")
        } catch (e: Throwable) {
            if (isAuthError(e)) {
                // 会话确实失效：清掉旧登录缓存，让备份中心直接显示登录表单。
                client.clearSession()
                return JSONObject().put("status", "offline").put("message", "蓝奏云已掉线，请重新登录")
            }
            throw IllegalStateException("自动备份失败：${errorMessage(e)}")
        }
    }

    /** 删除云端备份文件（移入蓝奏云回收站）。仅允许删除“优幕云备份”文件夹内的文件，防止误删网盘其它数据。 */
    fun delete(fileId: String?): JSONObject = synchronized(lock) { call {
        require(client.isLoggedIn()) { "请先登录蓝奏云账号" }
        require(!fileId.isNullOrBlank()) { "缺少要删除的备份文件标识" }
        val folder = client.ensureFolder(FOLDER_NAME)
        val files = client.listFolder(folder.optString("id")).optJSONArray("files") ?: JSONArray()
        var target: JSONObject? = null
        for (i in 0 until files.length()) {
            val f = files.optJSONObject(i) ?: continue
            if (f.optString("id") == fileId) { target = f; break }
        }
        requireNotNull(target) { "云端文件夹里未找到该备份，可能已被删除" }
        client.deleteFile(fileId!!)
        JSONObject().put("ok", true).put("deleted", fileId).put("name", target!!.optString("name"))
    } }

    fun restore(fileId: String?): JSONObject = synchronized(lock) { call {
        require(client.isLoggedIn()) { "请先登录蓝奏云账号" }
        val folder = client.ensureFolder(FOLDER_NAME)
        val folderId = folder.optString("id")
        val files = client.listFolder(folderId).optJSONArray("files") ?: JSONArray()
        var target: JSONObject? = null
        if (!fileId.isNullOrBlank()) {
            for (i in 0 until files.length()) {
                val f = files.optJSONObject(i) ?: continue
                if (f.optString("id") == fileId) { target = f; break }
            }
        } else {
            for (i in 0 until files.length()) {
                val f = files.optJSONObject(i) ?: continue
                if (f.optString("name") == FILE_NAME) { target = f; break }
            }
            if (target == null) for (i in 0 until files.length()) {
                val f = files.optJSONObject(i) ?: continue
                if (f.optString("name").endsWith(".zip", true)) { target = f; break }
            }
            if (target == null) for (i in 0 until files.length()) {
                val f = files.optJSONObject(i) ?: continue
                if (f.optString("name").endsWith(".json", true)) { target = f; break }
            }
        }
        requireNotNull(target) { "云端文件夹里还没有可恢复的备份" }
        val downloaded = client.downloadBytes(target.optString("id"))
        require(downloaded.size <= MAX_BACKUP) { "云端备份超过 64MB" }
        val bytes = unpackBackup(downloaded)
        require(bytes.size <= MAX_BACKUP) { "云端备份解压后超过 64MB" }
        val payload = JSONObject(String(bytes, Charsets.UTF_8).removePrefix("\uFEFF"))
        require(payload.optString("format") == FORMAT && payload.optInt("schema", 0) == SCHEMA) { "不是受支持的优幕云备份文件" }
        // 先完整校验，再开始覆盖本地数据，避免恢复一半才发现格式错误。
        val modulesBytes: ByteArray? = payload.optString("modulesBase64").takeIf { it.isNotBlank() }?.let {
            val b = Base64.getDecoder().decode(it); require(b.size <= 32 * 1024 * 1024) { "视频源备份超过 32MB" }; b
        }
        val liveObj = payload.optJSONObject("liveSources")
        if (liveObj != null) require(liveObj.optString("format") == "youmu-live-sources" && liveObj.optInt("schema") == 1) { "直播源备份格式无效" }
        val tvObj = payload.optJSONObject("tvbox")
        val viewing = payload.optJSONObject("viewing")
        if (viewing != null) {
            if (viewing.has("history")) require(viewing.optJSONArray("history") != null) { "历史播放备份格式无效" }
            if (viewing.has("favorites")) require(viewing.optJSONArray("favorites") != null) { "收藏备份格式无效" }
            if (viewing.has("progress")) require(viewing.optJSONObject("progress") != null) { "播放进度备份格式无效" }
        }
        val result = JSONObject().put("restoredAt", System.currentTimeMillis())
        if (modulesBytes != null) {
            val r = modules.importBundle(modulesBytes)
            result.put("modules", r.optJSONArray("installed")?.length() ?: 0).put("modulesFailed", r.optJSONArray("failed")?.length() ?: 0)
        }
        if (tvObj != null) { store.setSetting("tvboxV1", tvObj); result.put("tvbox", tvObj.optJSONArray("customLinks")?.length() ?: 0) }
        if (liveObj != null) {
            val arr = live.overwriteText(liveObj.toString())
            result.put("liveSources", arr.length())
        }
        if (viewing != null) {
            // 只覆盖备份里包含的部分，其余观看数据保持不变。
            val cur = store.exportViewingData()
            val merged = JSONObject().put("format", "youmu-viewing-backup").put("schema", 1)
            merged.put("history", if (viewing.has("history")) viewing.getJSONArray("history") else cur.getJSONArray("history"))
            merged.put("favorites", if (viewing.has("favorites")) viewing.getJSONArray("favorites") else cur.getJSONArray("favorites"))
            merged.put("progress", if (viewing.has("progress")) viewing.getJSONObject("progress") else cur.getJSONObject("progress"))
            val r = store.importViewingData(merged.toString(), true)
            result.put("history", r.optInt("history", 0)).put("favorites", r.optInt("favorites", 0)).put("progress", r.optInt("progress", 0))
        }
        result.put("fileName", target.optString("name")).put("fileId", target.optString("id"))
    } }
}
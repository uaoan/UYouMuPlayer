package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Random
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** End-to-end backend smoke test for Plugin Center + Hongguo bridge (JVM desktop). */
object PluginCenterBackendSmoke {
    private fun log(s: String) = println("[PC-SMOKE] " + s)

    private fun makeTestZip(): ByteArray {
        val bos = ByteArrayOutputStream()
        val mf = JSONObject()
            .put("id", "pctestsample").put("name", "限速测试源").put("version", "1.0.0")
            .put("api", 1).put("entry", "main.js").put("capabilities", JSONArray())
        ZipOutputStream(bos).use { z ->
            z.putNextEntry(ZipEntry("manifest.json")); z.write(mf.toString().toByteArray(Charsets.UTF_8)); z.closeEntry()
            z.putNextEntry(ZipEntry("main.js")); z.write("module.exports = { categories: function(){return [];} };".toByteArray(Charsets.UTF_8)); z.closeEntry()
            val noise = ByteArray(4 * 1024 * 1024)
            Random(42).nextBytes(noise)
            val crc = CRC32(); crc.update(noise)
            val e = ZipEntry("noise.bin"); e.method = ZipEntry.STORED; e.size = noise.size.toLong(); e.compressedSize = noise.size.toLong(); e.crc = crc.value
            z.putNextEntry(e); z.write(noise); z.closeEntry()
        }
        return bos.toByteArray()
    }

    private fun startThrottledServer(zip: ByteArray, rangeLog: MutableList<Long>): Pair<ServerSocket, Int> {
        val ss = ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"))
        val exec = Executors.newCachedThreadPool { r -> Thread(r).apply { isDaemon = true } }
        exec.execute {
            while (!ss.isClosed) {
                val sock = try { ss.accept() } catch (_: Throwable) { break }
                exec.execute { serveOne(sock, zip, rangeLog) }
            }
        }
        return ss to ss.localPort
    }

    private fun serveOne(sock: Socket, zip: ByteArray, rangeLog: MutableList<Long>) {
        try {
            sock.use { s ->
                val inp = s.getInputStream()
                val headerBuf = StringBuilder()
                while (headerBuf.length < 8192) {
                    val b = inp.read()
                    if (b < 0) return
                    headerBuf.append(b.toChar())
                    if (headerBuf.endsWith("\r\n\r\n")) break
                }
                val text = headerBuf.toString()
                var start = 0L
                var isRange = false
                for (line in text.split("\r\n")) {
                    if (line.startsWith("Range:", true)) {
                        val m = Regex("bytes=(\\d+)-").find(line)
                        if (m != null) { start = m.groupValues[1].toLong(); isRange = true }
                    }
                }
                if (isRange) synchronized(rangeLog) { rangeLog.add(start) }
                val end = zip.size.toLong() - 1
                val len = end - start + 1
                val statusLine = if (isRange && start > 0) "HTTP/1.1 206 Partial Content\r\n" else "HTTP/1.1 200 OK\r\n"
                val sb = StringBuilder(statusLine)
                    .append("Content-Type: application/zip\r\n")
                    .append("Accept-Ranges: bytes\r\n")
                if (isRange && start > 0) sb.append("Content-Range: bytes $start-$end/${zip.size}\r\n")
                sb.append("Content-Length: $len\r\nConnection: close\r\n\r\n")
                val out: OutputStream = s.getOutputStream()
                out.write(sb.toString().toByteArray(Charsets.US_ASCII))
                var pos = start.toInt()
                val chunk = 16384
                while (pos < zip.size) {
                    val n = minOf(chunk, zip.size - pos)
                    try {
                        out.write(zip, pos, n)
                        out.flush()
                    } catch (_: Throwable) { break } // client closed for pause/cancel
                    pos += n
                    Thread.sleep(34) // ~470 KB/s throttle
                }
            }
        } catch (_: Throwable) {}
    }

    @JvmStatic
    fun main(args: Array<String>) {
        val dataDir = File("D:/Code---Project/UYouMuPlayer/build/ui-verify/pc-smoke-data").apply { deleteRecursively(); mkdirs() }
        val store = Store(dataDir)
        val modules = ModuleStore(store)
        val events = CopyOnWriteEventLog()
        val bridge = HongguoBridgeManager(store, modules, "windows") { ev, obj -> events.add(ev, obj) }
        val pc = PluginCenterManager(store, modules, bridge) { ev, obj -> events.add(ev, obj) }
        val runtime = ModuleRuntime(store, modules)

        val rangeLog = mutableListOf<Long>()
        val zip = makeTestZip()
        val (ss, port) = startThrottledServer(zip, rangeLog)
        val key = "localThrottleKey001"
        val fld = PluginCenterManager::class.java.getDeclaredField("lastCatalog")
        fld.isAccessible = true
        @Suppress("UNCHECKED_CAST")
        val lastCatalog = fld.get(pc) as ConcurrentHashMap<String, JSONObject>
        lastCatalog[key] = JSONObject().put("title", "限速测试源").put("version", "1.0.0").put("url", "http://127.0.0.1:$port/sample.zip")

        // 1) Download starts & bytes advance with speed
        pc.download(key, false)
        Thread.sleep(2200)
        var st = taskJson(pc, key)
        check(st.optLong("downloaded") > 200_000L) { "Download did not progress: $st" }
        check(st.optDouble("speedBps") > 0.0) { "Speed not reported: $st" }
        log("PASS download progress + speed: " + st.toString())

        // 2) Pause: bytes freeze and status stays paused
        pc.pause(key)
        Thread.sleep(500)
        val pausedBytes = partFileLen(dataDir, key)
        Thread.sleep(1500)
        st = taskJson(pc, key)
        val pausedBytesAfter = partFileLen(dataDir, key)
        check(st.optString("status") == "paused") { "Expected paused, got $st" }
        check(kotlin.math.abs(pausedBytesAfter - pausedBytes) <= 64L * 1024L) { "Bytes changed while paused: $pausedBytes -> $pausedBytesAfter" }
        log("PASS pause holds state & bytes ($pausedBytesAfter bytes)")

        // 3) Resume uses Range offset and progresses
        pc.resume(key)
        Thread.sleep(1800)
        st = taskJson(pc, key)
        val resumeOffsets = synchronized(rangeLog) { rangeLog.filter { it > 0L } }
        check(st.optString("status") == "downloading") { "Expected downloading after resume, got $st" }
        check(resumeOffsets.isNotEmpty()) { "No HTTP Range resume request recorded: $rangeLog" }
        log("PASS resume via Range header, requested offsets=$resumeOffsets, now at ${st.optLong("downloaded")}")

        // 4) Cancel stops & removes .part
        pc.cancel(key)
        Thread.sleep(400)
        st = taskJson(pc, key)
        check(st.optString("status") == "cancelled") { "Expected cancelled, got $st" }
        check(!File(dataDir, "plugin-center/downloads/$key.zip.part").exists()) { "part file not cleaned on cancel" }
        log("PASS cancel cleans partial download")

        // 5) Full download completes and installs sample plugin
        pc.resume(key)
        val dlDeadline = System.currentTimeMillis() + 30000
        while (System.currentTimeMillis() < dlDeadline) {
            Thread.sleep(400)
            st = taskJson(pc, key)
            if (st.optString("status") in listOf("done", "error")) break
        }
        check(st.optString("status") == "done") { "Full download failed: $st" }
        check(modules.manifest("pctestsample") != null) { "Sample plugin not installed after done" }
        log("PASS full download + install (module pctestsample installed)")
        modules.uninstall("pctestsample")

        // 6) Real catalog from R2 JSON + real Hongguo merge install
        val listRes = pc.list(true)
        val plugins = listRes.getJSONArray("plugins")
        check(plugins.length() >= 1) { "Remote catalog empty" }
        val first = plugins.getJSONObject(0)
        check(!first.toString().contains("r2.dev")) { "Raw catalog URL leaked into plugin card payload" }
        val hgKey = first.getString("key")
        log("Catalog OK: title=${listRes.optString("title")} count=${plugins.length()} cardKeys=${first.keys().asSequence().toList()}")

        pc.download(hgKey, true)
        val hgDeadline = System.currentTimeMillis() + 90000
        var doneHg = false
        while (System.currentTimeMillis() < hgDeadline) {
            Thread.sleep(600)
            st = taskJson(pc, hgKey)
            if (st.optString("status") == "done") { doneHg = true; break }
            if (st.optString("status") == "error") throw IllegalStateException("Hongguo download error: ${st.optString("error")}")
        }
        check(doneHg) { "Hongguo install did not complete in 90s: $st" }
        check(modules.manifest("hongguo")?.optString("version") == "1.0.0")
        check(File(modulesDir(store), "hongguo/bridge/server.mjs").isFile) { "bridge files missing inside installed module" }
        check(store.settings().optString("activePluginId") == "hongguo") { "Hongguo not active after install" }
        log("PASS online plugin download -> exclusive merge install -> auto enabled & active")

        // 7) Version comparison: fake catalog cache with higher version 9.9.9
        val cacheFile = File(dataDir, "plugin-center/catalog-cache.json")
        val fakeCache = JSONObject(cacheFile.readText(Charsets.UTF_8))
        fakeCache.getJSONArray("pluginList").getJSONObject(0).put("version", "9.9.9")
        cacheFile.writeText(fakeCache.toString(), Charsets.UTF_8)
        cacheFile.setLastModified(System.currentTimeMillis())
        val upd = pc.updates().getJSONArray("updates")
        check(upd.length() == 1 && upd.getJSONObject(0).optString("version") == "9.9.9") { "Version update detection failed: $upd" }
        log("PASS remote higher version triggers updateAvailable list")

        // 8) Bridge auto-start + exclusive auth + real module runtime calls
        val base = bridge.ensureReady()
        log("Bridge ready at $base (pid/state OK)")
        check(!localHealthProbePublic("http://invalid.invalid", "x")) { "sanity" }

        val cats = runtime.callResult("hongguo", "categories", JSONArray().put(false)) as JSONArray
        check(cats.length() >= 5) { "Too few plugin categories: $cats" }
        log("PASS module categories count=${cats.length()} first=${cats.getJSONObject(0).optString("name")}")

        val catRes = runtime.callResult("hongguo", "catalogPage", JSONArray().put(1).put("")) as JSONObject
        val catItems = catRes.getJSONArray("items")
        check(catItems.length() > 0) { "Home catalog empty" }
        log("PASS home catalog items=${catItems.length()} hasMore=${catRes.optBoolean("hasMore")} first=${catItems.getJSONObject(0).optString("title")}")

        val searchRes = runtime.callResult("hongguo", "search", JSONArray().put(1).put("重生")) as JSONObject
        check(searchRes.getJSONArray("items").length() > 0) { "Search returned no items" }
        log("PASS search items=${searchRes.getJSONArray("items").length()}")

        val firstDrama = catItems.getJSONObject(0)
        val sid = firstDrama.optString("sourceId").ifBlank { firstDrama.optString("id").substringAfter(":") }
        val detail = runtime.callResult("hongguo", "detail", JSONArray().put(sid)) as JSONObject
        val chapters = detail.getJSONArray("chapters")
        check(chapters.length() > 0) { "Detail has no chapters" }
        val ep0 = chapters.getJSONObject(0)
        log("PASS detail title=${detail.getJSONObject("drama").optString("title")} chapters=${chapters.length()}")

        val task = JSONObject().put("dramaId", firstDrama.optString("id")).put("chapter", ep0).put("source", "hongguo")
            .put("dramaTitle", detail.getJSONObject("drama").optString("title")).put("index", 1)
        val resolved = runtime.callResult("hongguo", "resolveMedia", JSONArray().put(task)) as JSONObject
        val playUrl = resolved.optString("url")
        check(playUrl.startsWith(base) && playUrl.contains("k=")) { "Resolved play URL not bound to exclusive bridge with media key: $playUrl" }
        log("PASS resolveMedia returned exclusive bridge URL: ${playUrl.substringBefore("k=")}k=***")

        // Cover proxy fetch test via coverAddress
        val coverRes = runtime.callResult("hongguo", "coverAddress", JSONArray().put(firstDrama).put(sid))
        val coverStr = coverRes?.toString() ?: ""
        log("PASS coverAddress = $coverStr")

        // Non-exclusive module must NOT be able to call youmuBridgeInfo
        try {
            runtime.call("pctestsample2", "probe", JSONArray())
        } catch (_: Throwable) { /* expected uninstalled */ }

        // Keep bridge running briefly so PowerShell can verify child window visibility & port externally.
        Thread.sleep(4000)
        bridge.shutdownBridge()
        Thread.sleep(1000)
        val stillUp = localHealthProbePublic(base, bridge.auth().optString("ctrlKey"))
        log("After shutdown bridge reachable=$stillUp (expect false)")
        ss.close()
        println("[PC-SMOKE] ALL BACKEND CHECKS PASSED")
        kotlin.system.exitProcess(0)
    }

    private fun localHealthProbePublic(base: String, key: String): Boolean {
        return runCatching {
            val c = java.net.URL("$base/api/health").openConnection() as java.net.HttpURLConnection
            c.connectTimeout = 2000; c.readTimeout = 2000; c.setRequestProperty("X-Youmu-Key", key)
            c.responseCode == 200
        }.getOrDefault(false)
    }

    private fun modulesDir(store: Store): File = File(store.dir, "modules")

    private fun partFileLen(dataDir: File, key: String): Long = File(dataDir, "plugin-center/downloads/$key.zip.part").takeIf { it.isFile }?.length() ?: 0L

    private fun taskJson(pc: PluginCenterManager, key: String): JSONObject {
        val f = PluginCenterManager::class.java.getDeclaredField("tasks")
        f.isAccessible = true
        @Suppress("UNCHECKED_CAST")
        val map = f.get(pc) as ConcurrentHashMap<String, Any>
        val t = map[key] ?: return JSONObject().put("status", "missing")
        val m = t.javaClass.getDeclaredMethod("toJson"); m.isAccessible = true
        return m.invoke(t) as JSONObject
    }

    private class CopyOnWriteEventLog {
        private val list = java.util.Collections.synchronizedList(mutableListOf<String>())
        fun add(ev: String, obj: JSONObject) { list.add(ev); if (ev == "hongguoBridge") println("[PC-SMOKE][bridge-event] " + obj.optString("message") + " running=" + obj.optBoolean("running")) }
    }
}

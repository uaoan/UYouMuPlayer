package com.umovie.installer

import org.eclipse.swt.SWT
import org.eclipse.swt.browser.Browser
import org.eclipse.swt.browser.BrowserFunction
import org.eclipse.swt.layout.FillLayout
import org.eclipse.swt.widgets.DirectoryDialog
import org.eclipse.swt.widgets.Display
import org.eclipse.swt.widgets.MessageBox
import org.eclipse.swt.widgets.Shell
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.zip.ZipFile
import kotlin.concurrent.thread

const val APP_NAME = "优幕"
const val APP_VERSION = "1.0.6"
const val APP_EXE = "优幕.exe"
const val UNINSTALL_KEY = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\优幕"

private val logFile = File(System.getProperty("java.io.tmpdir"), "youmu-installer.log")

private fun log(message: String) {
    runCatching {
        logFile.appendText("[${SimpleDateFormat("HH:mm:ss.SSS", Locale.US).format(Date())}] $message\n")
    }
}

fun main(args: Array<String>) {
    val display = Display()
    val sfxRoot = args.firstOrNull { it.startsWith("--sfx-temp=") }
        ?.substringAfter("--sfx-temp=")?.trim()?.trim('"')
        ?.takeIf { it.isNotBlank() }
    val payloadSource = args.firstOrNull { it.startsWith("--payload-dir=") }
        ?.substringAfter("--payload-dir=")?.trim()?.trim('"')
        ?.takeIf { it.isNotBlank() }
        ?.let { File(it) }
    try {
        val wizard = Wizard(display, payloadSource)
        val headless = args.firstOrNull { it.startsWith("--install-to=") }
        if (headless != null) {
            val dir = headless.substringAfter("--install-to=").trim().trim('"')
            val shortcuts = args.contains("--shortcuts")
            val ok = wizard.runHeadless(dir, shortcuts)
            kotlin.system.exitProcess(if (ok) 0 else 1)
        }
        wizard.run()
    } catch (t: Throwable) {
        log("fatal: ${t.stackTraceToString()}")
        MessageBox(Shell(display), SWT.ICON_ERROR or SWT.OK).apply {
            text = "优幕 安装向导"
            message = "安装向导启动失败：${t.message ?: t.javaClass.simpleName}"
        }.open()
    } finally {
        if (!display.isDisposed) display.dispose()
        // 单文件安装包把向导解压到临时目录，退出后自动清理
        if (sfxRoot != null) scheduleTempCleanup(sfxRoot)
    }
}

private fun scheduleTempCleanup(root: String) {
    runCatching {
        val dir = File(root)
        if (!dir.isDirectory) return
        val tempRoot = File(System.getProperty("java.io.tmpdir")).canonicalFile
        if (!dir.canonicalFile.path.startsWith(tempRoot.path, true)) return
        ProcessBuilder(
            "cmd.exe", "/c",
            "timeout /t 3 /nobreak >nul & rd /s /q \"${dir.absolutePath}\""
        ).redirectErrorStream(true).start()
    }
}

private class Wizard(private val display: Display, private val payloadDir: File? = null) {

    private lateinit var shell: Shell
    private lateinit var browser: Browser
    private var bridge: BrowserFunction? = null
    private var installing = false

    fun run() {
        val area = display.getPrimaryMonitor().clientArea
        val width = minOf(1060, area.width - 48)
        val height = minOf(680, area.height - 72)

        shell = Shell(display, SWT.NO_TRIM or SWT.CLOSE or SWT.MIN)
        shell.text = "$APP_NAME 安装向导"
        shell.layout = FillLayout()
        shell.setSize(width, height)
        shell.setLocation(
            area.x + (area.width - width) / 2,
            area.y + (area.height - height) / 2
        )
        shell.addListener(SWT.Close) { event ->
            if (installing) event.doit = false
        }

        browser = Browser(shell, SWT.EDGE)
        if (!browser.browserType.equals("edge", true)) {
            throw IllegalStateException("需要 Microsoft Edge WebView2 Runtime 才能显示安装界面")
        }
        browser.setText(readResource("installer/wizard.html"))

        bridge = object : BrowserFunction(browser, "__ym") {
            override fun function(args: Array<Any?>): Any? {
                val action = args.getOrNull(0)?.toString() ?: ""
                val payload = args.getOrNull(1)?.toString() ?: ""
                return runCatching { handle(action, payload) }
                    .onFailure { log("bridge '$action' failed: ${it.stackTraceToString()}") }
                    .getOrDefault("")
            }
        }

        shell.open()
        log("wizard opened ${width}x$height")
        while (!shell.isDisposed) {
            if (!display.readAndDispatch()) display.sleep()
        }
    }

    private fun handle(action: String, payload: String): String = when (action) {
        "ready" -> {
            thread(name = "ym-detect") { runCatching { buildInfo() }.onSuccess { push("__onInfo", it) } }
            ""
        }
        "pick" -> pickFolder(payload)
        "install" -> {
            beginInstall(payload)
            ""
        }
        "drag" -> {
            drag(payload)
            ""
        }
        "min" -> {
            display.syncExec { shell.setMinimized(true) }
            ""
        }
        "close" -> {
            display.syncExec { if (!installing) shell.close() }
            ""
        }
        "launch" -> {
            launchApp(payload)
            ""
        }
        "openFolder" -> {
            runCatching { ProcessBuilder("explorer.exe", payload).start() }
            ""
        }
        else -> ""
    }

    /** Silent install used for automated verification and unattended deployment. */
    fun runHeadless(dir: String, shortcuts: Boolean): Boolean {
        log("headless install -> $dir (shortcuts=$shortcuts)")
        return try {
            performInstall(File(dir), shortcuts, shortcuts)
            installing = false
            println("INSTALL_OK $dir")
            log("headless install done")
            true
        } catch (t: Throwable) {
            log("headless install failed: ${t.stackTraceToString()}")
            println("INSTALL_FAIL ${t.message ?: t.javaClass.simpleName}")
            false
        }
    }

    // ---------------------------------------------------------------- detection

    private fun buildInfo(): String {
        val detected = detectInstalled()
        val userHome = System.getenv("LOCALAPPDATA") ?: System.getProperty("user.home")
        val fallback = File(userHome, APP_NAME).absolutePath
        val preferred = detected.firstOrNull()?.second ?: fallback

        val list = org.json.JSONArray()
        detected.forEach { (version, path) ->
            list.put(JSONObject().put("version", version.ifBlank { "未知" }).put("path", path))
        }
        val probe = if (File(preferred).isDirectory) File(preferred) else File(userHome)
        val freeGb = runCatching {
            Math.round(probe.usableSpace / (1024.0 * 1024.0 * 1024.0) * 10.0) / 10.0
        }.getOrDefault(0.0)

        return JSONObject()
            .put("version", APP_VERSION)
            .put("defaultPath", preferred)
            .put("fallbackPath", fallback)
            .put("detected", list)
            .put("freeGb", freeGb)
            .toString()
    }

    /** Returns version to install-path pairs, newest first. */
    private fun detectInstalled(): List<Pair<String, String>> {
        val result = mutableListOf<Pair<String, String>>()
        runCatching {
            val out = File(System.getProperty("java.io.tmpdir"), "youmu-detect-${System.nanoTime()}.txt")
            val script = writeResourceScript("installer/detect.ps1")
            val process = ProcessBuilder(
                "powershell.exe", "-NoProfile", "-NonInteractive",
                "-ExecutionPolicy", "Bypass", "-File", script.absolutePath,
                "-Out", out.absolutePath
            ).redirectErrorStream(true).start()
            val finished = process.waitFor(25, TimeUnit.SECONDS)
            log("detect exit=$finished code=${process.exitValue()} out=${out.length()}B")
            if (finished && out.isFile) {
                out.readText(StandardCharsets.UTF_8).lines().forEach { line ->
                    val text = line.trim()
                    if (text.isEmpty() || '|' !in text) return@forEach
                    val path = text.substringBefore('|').trim()
                    val version = text.substringAfter('|').trim()
                    if (path.isNotEmpty() && File(path).isDirectory) result += version to path
                }
            }
            out.delete()
        }.onFailure { log("detect failed: ${it.message}") }

        val fallback = listOf(
            File(System.getenv("LOCALAPPDATA") ?: System.getProperty("user.home"), APP_NAME).absolutePath,
            "D:\\APP\\$APP_NAME"
        )
        fallback.forEach { path ->
            if (File(path).isDirectory && result.none { it.second.equals(path, true) }) result += "" to path
        }
        return result
    }

    // ---------------------------------------------------------------- ui actions

    private fun pickFolder(current: String): String {
        var result = ""
        display.syncExec {
            val dialog = DirectoryDialog(shell, SWT.OPEN)
            dialog.text = "选择 $APP_NAME 的安装位置"
            dialog.message = "选择父目录即可，向导会自动在其下创建“$APP_NAME”文件夹。"
            if (current.isNotBlank()) runCatching { dialog.filterPath = File(current).parent ?: current }
            result = dialog.open() ?: ""
        }
        if (result.isBlank()) return ""
        val picked = File(result)
        val leaf = picked.name
        // 用户选的是父目录（如 C:\APP），自动补上软件名 → C:\APP\优幕
        return if (leaf.isEmpty() || leaf.equals(APP_NAME, true)) result else File(picked, APP_NAME).absolutePath
    }

    private fun drag(payload: String) {
        val parts = payload.split(',')
        val dx = parts.getOrNull(0)?.toIntOrNull() ?: return
        val dy = parts.getOrNull(1)?.toIntOrNull() ?: return
        if (dx == 0 && dy == 0) return
        display.syncExec {
            val location = shell.location
            shell.setLocation(location.x + dx, location.y + dy)
        }
    }

    private fun launchApp(dir: String) {
        val exe = File(dir, APP_EXE)
        if (!exe.isFile) {
            log("launch skipped, missing ${exe.absolutePath}")
            return
        }
        runCatching {
            ProcessBuilder(exe.absolutePath).directory(File(dir)).start()
            log("launched ${exe.absolutePath}")
        }.onFailure { log("launch failed: ${it.message}") }
    }

    // ---------------------------------------------------------------- install

    private fun beginInstall(payload: String) {
        if (installing) return
        val json = runCatching { JSONObject(payload) }.getOrNull() ?: return
        val dir = json.optString("dir").trim()
        if (dir.isEmpty()) {
            push("__onError", JSONObject().put("message", "请先选择安装位置").toString())
            return
        }
        val desktopShortcut = json.optBoolean("desktop", true)
        val menuShortcut = json.optBoolean("menu", true)
        installing = true
        thread(name = "ym-install") {
            try {
                performInstall(File(dir), desktopShortcut, menuShortcut)
            } catch (t: Throwable) {
                log("install failed: ${t.stackTraceToString()}")
                installing = false
                push("__onError", JSONObject().put("message", t.message ?: t.javaClass.simpleName).toString())
            }
        }
    }

    private fun performInstall(target: File, desktopShortcut: Boolean, menuShortcut: Boolean) {
        progress(1, "准备安装", "校验安装目录")
        val started = System.currentTimeMillis()

        if (!target.exists()) target.mkdirs()
        if (!target.isDirectory) error("无法创建或访问安装目录：${target.absolutePath}")

        val freeSpace = target.usableSpace
        if (freeSpace in 1 until 500L * 1024 * 1024) {
            error("磁盘可用空间不足 500 MB，请更换安装位置")
        }

        progress(4, "准备安装", "正在关闭正在运行的 $APP_NAME")
        stopRunningApp()

        progress(8, "准备安装", "正在定位安装源")
        val directSource = payloadDir?.takeIf { it.isDirectory }
        if (directSource != null) {
            val sourceRoot = directSource.canonicalFile
            if (target.canonicalFile.path.startsWith(sourceRoot.path, true)) {
                error("安装目录不能与临时安装源重叠")
            }
            copyTree(sourceRoot, target)
        } else {
            extractEmbeddedPayload(target)
        }

        val exe = File(target, APP_EXE)
        if (!exe.isFile) error("安装不完整：未找到 $APP_EXE")

        writeUninstallScript(target)
        writeInstallManifest(target)

        progress(93, "正在配置", "写入系统卸载信息")
        applyShellIntegration(target, exe, desktopShortcut, menuShortcut)

        progress(99, "正在完成", "清理临时文件")
        log("install ok in ${System.currentTimeMillis() - started}ms -> ${target.absolutePath}")

        installing = false
        val done = JSONObject()
            .put("path", target.absolutePath)
            .put("version", APP_VERSION)
            .toString()
        push("__onDone", done)
    }

    /** 单文件安装包已把程序目录解压到临时目录，这里按文件逐个复制到目标目录。 */
    private fun copyTree(source: File, target: File) {
        val files = source.walkTopDown().filter { it.isFile }.toList()
        val totalBytes = files.sumOf { it.length() }.coerceAtLeast(1L)
        var written = 0L
        var lastPercent = -1

        progress(10, "正在复制文件", "共 ${files.size} 个文件")
        for (file in files) {
            val relative = file.relativeTo(source).path
            val out = File(target, relative)
            out.parentFile?.mkdirs()
            file.inputStream().use { input ->
                out.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        written += read
                        val percent = 10 + (written * 78 / totalBytes).toInt()
                        if (percent != lastPercent) {
                            lastPercent = percent
                            progress(percent, "正在复制文件", relative)
                        }
                        if (Thread.currentThread().isInterrupted) error("安装已取消")
                    }
                }
            }
        }
        progress(89, "正在配置", "写入桌面与开始菜单快捷方式")
    }

    /** 兼容老形态：向导 jar 内自带 payload.zip 时按条目解压。 */
    private fun extractEmbeddedPayload(target: File) {
        val payloadZip = materializePayload()
        try {
            val zip = ZipFile(payloadZip)
            try {
                val entries = zip.entries().asSequence().filter { !it.isDirectory }.toList()
                val totalBytes = entries.sumOf { it.size }.coerceAtLeast(1L)
                var written = 0L
                var lastPercent = -1

                progress(10, "正在复制文件", "共 ${entries.size} 个文件")
                val targetRoot = target.canonicalFile
                for (entry in entries) {
                    val out = File(target, entry.name)
                    val canonical = out.canonicalFile
                    if (!canonical.path.startsWith(targetRoot.path)) {
                        error("安装包内容异常：${entry.name}")
                    }
                    out.parentFile?.mkdirs()
                    zip.getInputStream(entry).use { input ->
                        out.outputStream().use { output ->
                            val buffer = ByteArray(64 * 1024)
                            while (true) {
                                val read = input.read(buffer)
                                if (read <= 0) break
                                output.write(buffer, 0, read)
                                written += read
                                val percent = 10 + (written * 78 / totalBytes).toInt()
                                if (percent != lastPercent) {
                                    lastPercent = percent
                                    progress(percent, "正在复制文件", entry.name)
                                }
                                if (Thread.currentThread().isInterrupted) error("安装已取消")
                            }
                        }
                    }
                }
                progress(89, "正在配置", "写入桌面与开始菜单快捷方式")
            } finally {
                runCatching { zip.close() }
            }
        } finally {
            payloadZip.delete()
        }
    }

    private fun stopRunningApp() {
        runCatching {
            val process = ProcessBuilder("taskkill.exe", "/F", "/IM", APP_EXE, "/T")
                .redirectErrorStream(true).start()
            process.waitFor(12, TimeUnit.SECONDS)
            Thread.sleep(1200)
        }.onFailure { log("taskkill failed: ${it.message}") }
    }

    private fun materializePayload(): File {
        val stream = javaClass.getResourceAsStream("/payload.zip")
            ?: error("内置安装包缺失，请重新编译安装向导")
        val temp = File(System.getProperty("java.io.tmpdir"), "youmu-payload-${System.nanoTime()}.zip")
        stream.use { input ->
            temp.outputStream().use { output -> input.copyTo(output) }
        }
        if (temp.length() < 1024) error("内置安装包损坏")
        return temp
    }

    private fun writeUninstallScript(target: File) {
        val script = readResource("installer/uninstall.cmd")
            .replace("{DIR}", target.absolutePath.replace("%", "%%"))
        // cmd.exe 按系统 ANSI 代码页解析批处理，中文 Windows 下必须写 GBK。
        val charset = runCatching { java.nio.charset.Charset.forName("GBK") }
            .getOrDefault(StandardCharsets.UTF_8)
        File(target, "卸载$APP_NAME.cmd").writeText(script, charset)
    }

    private fun writeInstallManifest(target: File) {
        val stamp = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(Date())
        val manifest = JSONObject()
            .put("name", APP_NAME)
            .put("version", APP_VERSION)
            .put("installDir", target.absolutePath)
            .put("installedAt", stamp)
            .put("installer", "优幕自定义安装向导")
        File(target, "install.json").writeText(manifest.toString(2), StandardCharsets.UTF_8)
    }

    private fun applyShellIntegration(target: File, exe: File, desktopShortcut: Boolean, menuShortcut: Boolean) {
        val script = writeResourceScript("installer/apply.ps1")
        val process = ProcessBuilder(
            "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
            "-File", script.absolutePath,
            "-Dir", target.absolutePath,
            "-Version", APP_VERSION,
            "-DesktopShortcut", if (desktopShortcut) "1" else "0",
            "-MenuShortcut", if (menuShortcut) "1" else "0"
        ).redirectErrorStream(true).start()
        val output = process.inputStream.readBytes().toString(StandardCharsets.UTF_8)
        val finished = process.waitFor(60, TimeUnit.SECONDS)
        log("apply exit=$finished code=${runCatching { process.exitValue() }.getOrDefault(-1)}\n$output")
        if (!finished) error("写入快捷方式超时，请重试")
        if (process.exitValue() != 0 || "APPLY_OK" !in output) {
            error("写入系统配置失败：${output.takeLast(300).trim()}")
        }
        if (!exe.isFile) error("安装后校验失败：${exe.absolutePath} 不存在")
    }

    // ---------------------------------------------------------------- helpers

    private fun progress(percent: Int, phase: String, detail: String) {
        val json = JSONObject()
            .put("percent", percent.coerceIn(0, 100))
            .put("phase", phase)
            .put("detail", detail.take(160))
            .toString()
        push("__onProgress", json)
    }

    private fun push(function: String, json: String) {
        if (!::browser.isInitialized || browser.isDisposed) return
        display.asyncExec {
            if (browser.isDisposed) return@asyncExec
            runCatching {
                browser.execute("window.$function&&window.$function(" + JSONObject.quote(json) + ");")
            }.onFailure { log("push '$function' failed: ${it.message}") }
        }
    }

    private fun readResource(path: String): String {
        val stream = javaClass.getResourceAsStream("/$path")
            ?: error("缺少资源：$path")
        return stream.use { it.readBytes().toString(StandardCharsets.UTF_8) }
    }

    private fun writeResourceScript(path: String): File {
        val name = path.substringAfterLast('/')
        val file = File(System.getProperty("java.io.tmpdir"), "youmu-$name")
        // Windows PowerShell 5.1 只有带 BOM 的 UTF-8 才按 UTF-8 解析，否则中文会乱码。
        file.writeText("\uFEFF" + readResource(path), StandardCharsets.UTF_8)
        return file
    }
}

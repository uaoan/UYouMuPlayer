package com.umovie.core

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Theme packages + remote themeSwitch settings flow; no external network. */
fun main() {
    val dir = Files.createTempDirectory("youmu-theme-test").toFile()
    try {
        val store = Store(dir.resolve("data"))
        val themes = ThemeStore(store)
        val pkgDir = File("Theme")
        check(pkgDir.isDirectory) { "missing Theme directory: ${pkgDir.absolutePath}" }
        val zips = pkgDir.listFiles { f -> f.isFile && f.name.endsWith(".zip") }!!.sortedBy { it.name }
        check(zips.size == 15) { "expected 15 theme zips, got ${zips.size}" }
        for (z in zips) {
            val meta = themes.installZip(z.readBytes(), null, null, z.name)
            val id = meta.getString("id")
            check(ThemeStore.BUILTIN_IDS.contains(id)) { "unexpected theme id $id" }
            check(meta.getString("name").isNotEmpty())
            val css = themes.css(id)
            check(css.length > 1000) { "css too small for $id" }
            check(css.contains("data-design=\"$id\"") || css.contains("appearance-$id")) { "css not scoped to $id" }
        }
        check(themes.list().length() == 15)
        check(themes.css("glass").contains("--bg:#101b2c"))

        // Invalid packages are rejected without leaving partial files.
        val bad = ByteArrayOutputStream().also { out ->
            ZipOutputStream(out).use { z ->
                z.putNextEntry(ZipEntry("../evil.txt")); z.write("x".toByteArray()); z.closeEntry()
            }
        }.toByteArray()
        check(runCatching { themes.installZip(bad, "evil", null) }.isFailure)
        val noCss = ByteArrayOutputStream().also { out ->
            ZipOutputStream(out).use { z ->
                z.putNextEntry(ZipEntry("theme.json")); z.write("{\"id\":\"evil\"}".toByteArray()); z.closeEntry()
            }
        }.toByteArray()
        check(runCatching { themes.installZip(noCss, "evil", null) }.isFailure)
        check(themes.list().length() == 15)

        // Remote switch: download URL empty but glass is installed -> persist settings + color, keep user backup.
        store.setSetting("appearance", "studio")
        store.setSetting("theme", "dark")
        val remote = RemoteAppConfig(store, "windows", themes)
        val on = JSONObject()
            .put("title", "主题设置").put("themeSwitch", true).put("currentTheme", "glass").put("color", "浅色")
            .put("theme", JSONObject().put("name", "清透玻璃").put("download", ""))
        val onRes = remote.applyRemoteTheme(on)
        check(onRes.optBoolean("applied")) { onRes.toString() }
        check(onRes.optString("targetTheme") == "glass" && onRes.optString("targetColor") == "light")
        var s = store.settings()
        check(s.optString("appearance") == "glass" && s.optString("theme") == "light")
        check(s.optBoolean("remoteThemeActive"))
        check(s.optString("remoteThemePrevAppearance") == "studio" && s.optString("remoteThemePrevColor") == "dark")
        // Re-checking must not overwrite the saved user settings with the remote theme.
        val again = remote.applyRemoteTheme(on)
        check(again.optBoolean("applied"))
        s = store.settings()
        check(s.optString("remoteThemePrevAppearance") == "studio" && s.optString("remoteThemePrevColor") == "dark")

        // User manually picks another theme while remote override is active.
        store.setSetting("appearance", "bloom")
        remote.noteUserThemeSetting("appearance", "bloom")
        store.setSetting("theme", "system")
        remote.noteUserThemeSetting("theme", "system")

        // themeSwitch=false restores what the user chose before the remote override.
        val offRes = remote.applyRemoteTheme(JSONObject().put("themeSwitch", false))
        check(offRes.optBoolean("restored")) { offRes.toString() }
        s = store.settings()
        check(s.optString("appearance") == "bloom" && s.optString("theme") == "system")
        check(!s.optBoolean("remoteThemeActive"))
        val offAgain = remote.applyRemoteTheme(JSONObject().put("themeSwitch", false))
        check(!offAgain.optBoolean("restored"))

        // Failed download leaves settings untouched and reports the error.
        val fail = JSONObject().put("themeSwitch", true).put("currentTheme", "newtheme").put("color", "深色")
            .put("theme", JSONObject().put("name", "新主题").put("download", "https://example.invalid/newtheme.zip"))
        val failRes = remote.applyRemoteTheme(fail)
        check(!failRes.optBoolean("applied") && !failRes.optString("error").isEmpty())
        s = store.settings()
        check(s.optString("appearance") == "bloom" && s.optString("theme") == "system")

        // Downloaded theme display name from remote app.json is preferred (清透玻璃), fallback id from app.json.
        val zipped = themes.installZip(File(pkgDir, "澄光 · Glass.zip").readBytes(), "glass", "清透玻璃", "test")
        check(zipped.getString("name") == "清透玻璃")
        val listed = themes.list()
        check((0 until listed.length()).any { listed.getJSONObject(it).getString("id") == "glass" && listed.getJSONObject(it).getString("name") == "清透玻璃" })

        println("PASS 15 theme packages install/list/css, invalid package rejection, remote themeSwitch on/off, color mapping, backup/restore, failed download guard")
    } finally { dir.deleteRecursively() }
}
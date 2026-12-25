package com.umovie.app

import android.content.Context
import android.os.Build
import android.util.Log
import com.github.avbox.osc.util.AppContextHolder
import com.umovie.core.Core
import com.umovie.core.SpiderEngineBridge
import java.io.File
import java.security.MessageDigest
import java.util.zip.ZipFile

/** Shared TVBox plugin runtime setup for MainActivity, CacheService and debug probes. */
object TvboxRuntimeInit {
    fun setup(context: Context, core: Core) {
        val app = context.applicationContext
        core.tvboxEngine.context = app
        AppContextHolder.install(app)
        val tvboxDexDir = File(app.cacheDir, "tvbox-dex").apply { mkdirs() }
        SpiderEngineBridge.dexClassLoaderFactory = { dexPath, optDir, libDir, parent ->
            val searchPath = buildLibrarySearchPath(app, File(dexPath), libDir)
            dalvik.system.DexClassLoader(dexPath, optDir.ifEmpty { tvboxDexDir.absolutePath }, searchPath, parent)
        }
        core.tvboxEngine.jarClassLoader = { jar ->
            val searchPath = buildLibrarySearchPath(app, jar, null)
            dalvik.system.DexClassLoader(jar.absolutePath, tvboxDexDir.absolutePath, searchPath, app.classLoader)
        }
    }

    private fun buildLibrarySearchPath(context: Context, jarFile: File, extraLibDir: String?): String {
        val paths = LinkedHashSet<String>()
        val nativeLibDir = context.applicationInfo.nativeLibraryDir
        if (!nativeLibDir.isNullOrEmpty()) paths.add(nativeLibDir)
        if (jarFile.isFile) {
            try {
                val tag = md5(jarFile.absolutePath).take(16)
                val outRoot = File(context.cacheDir, "tvbox-so/$tag")
                ZipFile(jarFile).use { zf ->
                    val entries = zf.entries()
                    while (entries.hasMoreElements()) {
                        val e = entries.nextElement()
                        if (e.isDirectory) continue
                        val name = e.name
                        if (!name.startsWith("lib/") || !name.endsWith(".so")) continue
                        val parts = name.split('/')
                        if (parts.size != 3) continue
                        val dir = File(outRoot, parts[1]).apply { mkdirs() }
                        val outFile = File(dir, parts[2])
                        if (!outFile.exists() || outFile.length() != e.size) {
                            runCatching {
                                zf.getInputStream(e).use { input -> outFile.outputStream().use { output -> input.copyTo(output) } }
                            }.onFailure { Log.w("TvboxRuntime", "extract so failed $name: ${it.message}") }
                        }
                    }
                }
                for (abi in runtimeAbiOrder()) {
                    val d = File(outRoot, abi)
                    if (d.isDirectory && d.list()?.isNotEmpty() == true) paths.add(d.absolutePath)
                }
            } catch (t: Throwable) {
                Log.w("TvboxRuntime", "scan native libs failed: ${t.message}")
            }
        }
        if (!extraLibDir.isNullOrEmpty()) {
            extraLibDir.split(':').filter { it.isNotBlank() }.forEach { paths.add(it) }
        }
        return paths.joinToString(":")
    }

    private fun runtimeAbiOrder(): List<String> {
        val sys = Build.SUPPORTED_ABIS?.toList() ?: emptyList()
        val ordered = ArrayList<String>(sys)
        for (fallback in listOf("arm64-v8a", "armeabi-v7a", "x86_64", "x86")) {
            if (fallback !in ordered) ordered.add(fallback)
        }
        return ordered
    }

    private fun md5(s: String): String =
        MessageDigest.getInstance("MD5").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}

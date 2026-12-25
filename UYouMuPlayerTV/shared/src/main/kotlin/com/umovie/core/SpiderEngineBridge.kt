package com.umovie.core

import android.content.Context
import com.github.avbox.osc.net.HttpClients
import com.github.avbox.osc.net.StreamProxy
import com.github.avbox.osc.net.SuperParse
import com.github.avbox.osc.server.ControlManager
import com.github.avbox.osc.server.LocalFileOpener
import com.github.avbox.osc.server.ServerQueryPort
import com.github.avbox.osc.server.ServerQueryPorts
import com.github.avbox.osc.util.AppContextHolder
import com.github.avbox.osc.util.AppLog
import com.github.avbox.osc.util.LocalAddress
import com.github.catvod.crawler.js.AppJsHost
import com.github.catvod.crawler.js.JsHosts
import okhttp3.OkHttpClient
import java.io.File
import java.io.FileOutputStream
import java.net.URLClassLoader
import java.util.concurrent.atomic.AtomicBoolean

object SpiderEngineBridge {
    @Volatile
    private var quickJsReady = false
    private val quickJsLock = Any()

    @Volatile
    var dexClassLoaderFactory: ((dexPath: String, optimizedDir: String, libSearchPath: String?, parent: ClassLoader) -> ClassLoader)? = null

    @Volatile
    var jarClassLoaderFactory: ((File) -> ClassLoader)? = null

    private val serverStarted = AtomicBoolean(false)

    fun isAndroidRuntime(): Boolean {
        val runtimeName = System.getProperty("java.runtime.name", "")
        val vmName = System.getProperty("java.vm.name", "")
        return runtimeName.contains("Android", ignoreCase = true) || vmName.equals("Dalvik", ignoreCase = true)
    }

    @JvmStatic
    fun ensureQuickJs() {
        if (quickJsReady) return
        synchronized(quickJsLock) {
            if (quickJsReady) return
            if (isAndroidRuntime()) {
                try {
                    val cls = Class.forName("com.whl.quickjs.android.QuickJSLoader")
                    cls.getMethod("init").invoke(null)
                } catch (t: Throwable) {
                    try { System.loadLibrary("quickjs-android-wrapper") } catch (t2: Throwable) { AppLog.e("QuickJS", "loadLibrary failed", t2) }
                }
            } else {
                val osName = System.getProperty("os.name", "").lowercase()
                if (osName.contains("win")) {
                    try {
                        System.loadLibrary("quickjs-android-wrapper")
                    } catch (ignored: Throwable) {
                        val res = SpiderEngineBridge::class.java.getResourceAsStream("/runtime/quickjs/quickjs-android-wrapper.dll")
                            ?: throw UnsatisfiedLinkError("quickjs-android-wrapper.dll resource missing")
                        val tmp = File.createTempFile("umovie-qjs-", ".dll")
                        tmp.deleteOnExit()
                        FileOutputStream(tmp).use { out -> res.use { input -> input.copyTo(out) } }
                        System.load(tmp.absolutePath)
                    }
                } else {
                    try { System.loadLibrary("quickjs-android-wrapper") } catch (t: Throwable) { AppLog.e("QuickJS", "unix quickjs load failed", t) }
                }
            }
            // Verify native registration actually works
            val c = com.whl.quickjs.wrapper.QuickJSContext.create()
            try { c.evaluate("1+1") } finally { try { c.destroy() } catch (_: Throwable) {} }
            quickJsReady = true
        }
    }

    fun createDexClassLoader(dexPath: String, optimizedDir: String, libSearchPath: String?, parent: ClassLoader): ClassLoader {
        dexClassLoaderFactory?.let {
            try { return it.invoke(dexPath, optimizedDir, libSearchPath.orEmpty(), parent) } catch (t: Throwable) { AppLog.e("DexLoader", "custom factory failed", t) }
        }
        if (isAndroidRuntime()) {
            try {
                val cls = Class.forName("dalvik.system.DexClassLoader")
                val ctor = cls.getConstructor(String::class.java, String::class.java, String::class.java, ClassLoader::class.java)
                return ctor.newInstance(dexPath, optimizedDir, libSearchPath.orEmpty(), parent) as ClassLoader
            } catch (t: Throwable) {
                AppLog.e("DexLoader", "DexClassLoader reflection failed", t)
            }
        }
        jarClassLoaderFactory?.let { return it.invoke(File(dexPath)) }
        return URLClassLoader(arrayOf(File(dexPath).toURI().toURL()), parent)
    }

    @Synchronized
    fun ensureReady(ctx: Context?) {
        if (ctx != null) AppContextHolder.install(ctx)
        val realCtx = AppContextHolder.context()
        runCatching { HttpClients.init() }.onFailure { AppLog.e("HttpClients", it) }
        runCatching { JsHosts.install(AppJsHost) }
        StreamProxy.superParseLoader = { flag, url -> SuperParse.loadHtml(flag, url) }
        ServerQueryPorts.ports = object : ServerQueryPort {
            override fun dashData(): String? = null
            override fun proxyLocal(params: MutableMap<String, String>): Array<Any?>? = TvboxProxyRouter.proxyLocal(params)
        }
        LocalFileOpener.provider = { path ->
            try {
                val candidates = listOf(
                    File(path),
                    File(if (path.startsWith("/")) path else "/$path"),
                    File(android.os.Environment.getExternalStorageDirectory(), path.removePrefix("/"))
                )
                candidates.firstOrNull { it.isFile }?.inputStream()
            } catch (t: Throwable) { null }
        }
        runCatching { ControlManager.init() }
        val addr = runCatching { ControlManager.get().getAddress(true) }.getOrDefault("")
        if (addr.isNotEmpty()) {
            val port = Regex(":([0-9]+)").find(addr)?.groupValues?.getOrNull(1)?.toIntOrNull()
            if (port != null && port > 0) {
                com.github.catvod.Proxy.set(port)
                serverStarted.set(true)
            }
        }
        if (!serverStarted.get()) {
            // Retry starting local proxy server on a background thread in case first bind was busy
            Thread {
                val a2 = runCatching { ControlManager.get().getAddress(true) }.getOrDefault("")
                val p2 = Regex(":([0-9]+)").find(a2)?.groupValues?.getOrNull(1)?.toIntOrNull()
                if (p2 != null && p2 > 0) {
                    com.github.catvod.Proxy.set(p2)
                    serverStarted.set(true)
                    LocalAddress.get()
                }
            }.start()
        }
        if (realCtx != null) AppContextHolder.install(realCtx)
    }
}

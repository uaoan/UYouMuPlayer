package com.umovie.app

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import android.provider.OpenableColumns
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebChromeClient
import android.webkit.ConsoleMessage
import android.webkit.WebResourceResponse
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Button
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.BackEventCompat
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.umovie.core.Core
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.cancel
import org.json.JSONObject
import java.io.File
import java.util.Base64

@androidx.media3.common.util.UnstableApi
class MainActivity : ComponentActivity() {
    companion object { private var lastRendererRecovery = 0L; private val processSession = java.util.UUID.randomUUID().toString() }
    private lateinit var core: Core
    private var webView: WebView? = null
    private var contentFrame: FrameLayout? = null
    private var immersivePlayback = false
    private var playerEdgeToEdge = false
    private var activityForeground = false
    private var themeBackground = 0xFF0E1013.toInt()
    private var lightStatusBars = false
    private var statusInsetDp = -1f
    private var pendingShortcut: String? = null
    private var exo: NativePlayback? = null
    private var pipEnabled = false
    private var pipPlaying = false
    private var startupPanel: LinearLayout? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pageReady = false
    private var startupGeneration = 0
    @Volatile private var checkpointEnabled = true
    // A route belongs to this Activity task, not to the next cold launch.
    @Volatile private var routeCheckpoint = ""
    @Volatile private var restoreCheckpoint = ""
    private var jsReady = false
    private val pickerEvents = ArrayDeque<Pair<String,String>>()
    private var fileRecovery = "{}"
    private var sourcePickerPending = false
    private val pickerEventNames = setOf("filePicked", "moduleImported", "moduleFolderSelection", "moduleExported", "liveSourcesExported", "backupSaved", "posterSaved")
    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString("processSession", processSession)
        outState.putBoolean("sourcePickerPending", sourcePickerPending)
        outState.putString("routeCheckpoint", routeCheckpoint)
        outState.putString("fileRecovery", fileRecovery)
        super.onSaveInstanceState(outState)
    }
    private fun startupLog(message: String) {
        Log.i("UMovieStartup", message.take(500))
        AppLog.log("STARTUP", message)
        runCatching {
            val f = File(filesDir, "startup.log")
            if (f.length() > 128 * 1024) f.delete()
            f.appendText("${System.currentTimeMillis()} ${message.take(500)}\n")
        }
    }
    private fun beginPageLoad() {
        pageReady = false
        jsReady = false
        val generation = ++startupGeneration
        startupPanel?.animate()?.cancel()
        startupPanel?.alpha = 1f
        startupPanel?.visibility = View.GONE
        startupLog("load start")
        webView?.loadUrl(core.proxy.uiUrl)
        mainHandler.postDelayed({
            if (generation == startupGeneration && !pageReady && !isFinishing) {
                startupPanel?.visibility = View.GONE
                startupLog("UI readiness timeout")
            }
        }, 16000)
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var audio: AudioManager? = null

    private val cachePicker=registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val uri=result.data?.data
        if(result.resultCode==RESULT_OK && uri!=null && uri.authority=="$packageName.cache.documents") {
            runCatching { startActivity(Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(uri,contentResolver.getType(uri)?:"video/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),"打开缓存文件")) }
        }
    }
    private var pendingPoster: ByteArray? = null
    private val posterPicker = registerForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri ->
        val bytes=pendingPoster;pendingPoster=null
        if(uri==null||bytes==null){emit("posterSaved",JSONObject().put("cancelled",true).toString());return@registerForActivityResult}
        scope.launch { try { contentResolver.openOutputStream(uri,"wt")?.use{it.write(bytes)} ?: error("无法写入图片");emit("posterSaved",JSONObject().put("ok",true).toString()) }catch(e:Throwable){emit("posterSaved",JSONObject().put("error",e.message?:"保存图片失败").toString())} }
    }
    private var pendingExport: String? = null
    private val savePicker = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val text = pendingExport; pendingExport = null
        if(uri==null||text==null){emit("backupSaved",JSONObject().put("cancelled",true).toString());return@registerForActivityResult}
        scope.launch { try { contentResolver.openOutputStream(uri,"wt")?.use{it.write(text.toByteArray(Charsets.UTF_8))} ?: error("无法写入文件");emit("backupSaved",JSONObject().put("ok",true).toString()) }
        catch(e:Throwable){emit("backupSaved",JSONObject().put("error",e.message?:"保存失败").toString())} }
    }
    private var pendingModuleZip: ByteArray? = null
    private var moduleExportEvent = "moduleExported"
    private val moduleSavePicker = registerForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        val bytes=pendingModuleZip;pendingModuleZip=null;val event=moduleExportEvent;moduleExportEvent="moduleExported"
        if(uri==null||bytes==null)emit(event,JSONObject().put("cancelled",true).toString()) else scope.launch { try { contentResolver.openOutputStream(uri,"wt")?.use{it.write(bytes)}?:error("无法写入 ZIP");emit(event,JSONObject().put("ok",true).toString()) }catch(e:Throwable){emit(event,JSONObject().put("error",e.message?:"导出失败").toString())} }
    }
    private fun moduleBytes(uri:Uri,max:Int):ByteArray = contentResolver.openInputStream(uri)?.use{input->val out=java.io.ByteArrayOutputStream();val buf=ByteArray(8192);while(true){val n=input.read(buf);if(n<0)break;require(out.size()+n<=max){"文件过大"};out.write(buf,0,n)};out.toByteArray()}?:error("无法读取文件")
    private val moduleZipPicker=registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()){uris ->
        scope.launch { val failed=org.json.JSONArray();var installed=0
            for(uri in uris)try{val r=core.modules.importBundle(moduleBytes(uri,com.umovie.core.ModuleStore.MAX_BUNDLE));installed+=r.getJSONArray("installed").length();val f=r.getJSONArray("failed");for(i in 0 until f.length())failed.put(f.getJSONObject(i))}catch(e:Throwable){failed.put(JSONObject().put("id",queryName(uri)).put("error",e.message?:"导入失败"))}
            emit("moduleImported",JSONObject().put("cancelled",uris.isEmpty()).put("installed",installed).put("failed",failed).toString())
        }
    }
    private data class SourceFolder(val id:String,val name:String,val manifest:Uri,val script:Uri)
    private var pendingFolderSelection: Pair<String, List<SourceFolder>>? = null

    private fun treeChildren(tree:Uri,id:String):List<Triple<String,String,String>> {
        val result=mutableListOf<Triple<String,String,String>>()
        contentResolver.query(android.provider.DocumentsContract.buildChildDocumentsUriUsingTree(tree,id),arrayOf(android.provider.DocumentsContract.Document.COLUMN_DOCUMENT_ID,android.provider.DocumentsContract.Document.COLUMN_DISPLAY_NAME,android.provider.DocumentsContract.Document.COLUMN_MIME_TYPE),null,null,null)?.use{c->while(c.moveToNext())result.add(Triple(c.getString(0),c.getString(1),c.getString(2)))}
        return result
    }
    private val moduleFolderPicker=registerForActivityResult(ActivityResultContracts.OpenDocumentTree()){tree ->
        if(tree==null)emit("moduleImported",JSONObject().put("cancelled",true).toString()) else scope.launch {
            try { val root=android.provider.DocumentsContract.getTreeDocumentId(tree);val children=treeChildren(tree,root);val dirs=listOf(Triple(root,"当前文件夹",android.provider.DocumentsContract.Document.MIME_TYPE_DIR))+children.filter{it.third==android.provider.DocumentsContract.Document.MIME_TYPE_DIR};val folders=dirs.mapNotNull{dir->val fs=if(dir.first==root)children else treeChildren(tree,dir.first);val mf=fs.find{it.second=="manifest.json"&&it.third!=android.provider.DocumentsContract.Document.MIME_TYPE_DIR};val js=fs.find{it.second=="main.js"&&it.third!=android.provider.DocumentsContract.Document.MIME_TYPE_DIR};if(mf==null||js==null)null else SourceFolder(dir.first,dir.second,android.provider.DocumentsContract.buildDocumentUriUsingTree(tree,mf.first),android.provider.DocumentsContract.buildDocumentUriUsingTree(tree,js.first))};require(folders.isNotEmpty()){ "当前目录及其直接子文件夹中没有完整模块" }
                runOnUiThread {
                    val token = java.util.UUID.randomUUID().toString()
                    pendingFolderSelection = token to folders
                    emit("moduleFolderSelection", JSONObject().put("token", token).put("folders", org.json.JSONArray(folders.map { it.name })).toString())
                }
            }catch(e:Throwable){emit("moduleImported",JSONObject().put("error",e.message?:"文件夹读取失败").toString())}
        }
    }

    private val filePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) {
            emit("filePicked", JSONObject().put("cancelled", true).toString())
            return@registerForActivityResult
        }
        scope.launch {
            try {
                val name = queryName(uri)
                val bytes = moduleBytes(uri,8*1024*1024)
                if (bytes.size > 8 * 1024 * 1024) throw IllegalArgumentException("文件超过 8MB")
                val o = JSONObject()
                o.put("name", name)
                // The source editors consume either ZIP bytes or UTF-8 text. Avoid shipping
                // both representations of a large file across the WebView bridge.
                if (name.endsWith(".zip", ignoreCase = true)) o.put("base64", Base64.getEncoder().encodeToString(bytes))
                else o.put("text", String(bytes, Charsets.UTF_8).removePrefix("\uFEFF"))
                emit("filePicked", o.toString())
            } catch (e: Throwable) {
                emit("filePicked", JSONObject().put("cancelled", true).put("error", e.message ?: "读取失败").toString())
            }
        }
    }

    private val pairPicker = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris: List<Uri> ->
        if (uris.isEmpty()) emit("filePicked", JSONObject().put("cancelled",true).toString())
        else scope.launch {
            try {
                require(uris.size==2){"请选择恰好两个文件"}
                val files=org.json.JSONArray()
                for(uri in uris){
                    val bytes=contentResolver.openInputStream(uri)?.use { input -> val out=java.io.ByteArrayOutputStream();val buf=ByteArray(8192);while(true){val n=input.read(buf);if(n<0)break;require(out.size()+n<=8*1024*1024){"文件超过 8MB"};out.write(buf,0,n)};out.toByteArray() } ?: error("无法读取文件")
                    files.put(JSONObject().put("name",queryName(uri)).put("text",String(bytes,Charsets.UTF_8)))
                }
                emit("filePicked",JSONObject().put("files",files).toString())
            } catch(e:Throwable){emit("filePicked",JSONObject().put("cancelled",true).put("error",e.message?:"读取失败").toString())}
        }
    }

    private fun queryName(uri: Uri): String {
        var name = "file"
        runCatching {
            contentResolver.query(uri, null, null, null, null)?.use { c ->
                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0 && c.moveToFirst()) name = c.getString(idx)
            }
        }
        return name
    }

    /** Headless WebView sniffer for TVBOX play pages whose real stream URL is produced by page JavaScript. */
    private fun sniffForMedia(url: String, headers: Map<String, String>, timeoutMs: Long): JSONObject? {
        val latch = CountDownLatch(1)
        val found = AtomicReference<String?>(null)
        val done = AtomicBoolean(false)
        val waitMs = maxOf(3000L, timeoutMs)
        runOnUiThread {
            try {
                val wv = WebView(this@MainActivity)
                wv.settings.javaScriptEnabled = true
                wv.settings.domStorageEnabled = true
                wv.settings.mediaPlaybackRequiresUserGesture = false
                wv.settings.javaScriptCanOpenWindowsAutomatically = true
                wv.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                val handler = Handler(Looper.getMainLooper())
                val finish = Runnable {
                    if (done.compareAndSet(false, true)) {
                        runCatching { wv.stopLoading(); wv.loadUrl("about:blank"); wv.destroy() }
                        latch.countDown()
                    }
                }
                wv.webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                        try {
                            if (request.isForMainFrame) return null
                            val u = request.url?.toString() ?: return null
                            if (u != url && com.umovie.core.WebSniff.isCandidate(u)) {
                                if (found.compareAndSet(null, u)) handler.postDelayed(finish, 120)
                            }
                        } catch (_: Throwable) {}
                        return null
                    }
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = false
                }
                if (headers.isNotEmpty()) {
                    val h = HashMap<String, String>()
                    for ((k, v) in headers) if (k.isNotBlank() && v.isNotBlank()) h[k] = v
                    wv.loadUrl(url, h)
                } else wv.loadUrl(url)
                handler.postDelayed(finish, waitMs)
            } catch (_: Throwable) {
                done.set(true)
                latch.countDown()
            }
        }
        try { latch.await(waitMs + 1500L, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) {}
        val u = found.get() ?: return null
        return JSONObject().put("url", u)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun statusBarTopPxCompat(): Int {
        val density = resources.displayMetrics.density
        val insets = contentFrame?.let { ViewCompat.getRootWindowInsets(it) }
        val sb = insets?.getInsets(WindowInsetsCompat.Type.statusBars())?.top ?: 0
        val cut = insets?.getInsets(WindowInsetsCompat.Type.displayCutout())?.top ?: 0
        val resId = resources.getIdentifier("status_bar_height", "dimen", "android")
        val fallback = if (resId > 0) resources.getDimensionPixelSize(resId) else (24 * density).toInt()
        return maxOf(sb, cut, fallback)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Activity recreation (including a document picker) may restore the current route.
        // A new launch without saved instance state must always start at home.
        sourcePickerPending = savedInstanceState?.getBoolean("sourcePickerPending") == true
        val resumeTask = savedInstanceState?.getString("processSession") == processSession || sourcePickerPending
        restoreCheckpoint = if (resumeTask) savedInstanceState?.getString("routeCheckpoint").orEmpty() else ""
        routeCheckpoint = restoreCheckpoint
        fileRecovery = if (sourcePickerPending) savedInstanceState?.getString("fileRecovery") ?: "{}" else "{}"
        getSharedPreferences("ui-checkpoint", MODE_PRIVATE).edit().clear().apply()
        WebView.setWebContentsDebuggingEnabled(true)
        pendingShortcut = shortcutPage(intent)
        core = AppCore.get(applicationContext)
        core.eventSink = { e, j -> emit(e, j) }
        core.webSniffer = { url, headers, timeoutMs -> sniffForMedia(url, headers, timeoutMs) }
        TvboxRuntimeInit.setup(applicationContext, core)
        com.github.avbox.osc.util.ActivityStack.getInstance().current = this
        startCacheServiceIfNeeded()
        audio = getSystemService(AUDIO_SERVICE) as AudioManager
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        if (android.os.Build.VERSION.SDK_INT >= 29) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        }
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackStarted(backEvent: BackEventCompat) {
                emit("backStarted", JSONObject().put("edge", backEvent.swipeEdge).put("progress", backEvent.progress).toString())
            }
            override fun handleOnBackProgressed(backEvent: BackEventCompat) {
                emit("backProgressed", JSONObject().put("edge", backEvent.swipeEdge).put("progress", backEvent.progress).toString())
            }
            override fun handleOnBackCancelled() { emit("backCancelled", "{}") }
            override fun handleOnBackPressed() {
                emit("back", "{}")
            }
        })

        val container = FrameLayout(this).apply { setBackgroundColor(0xFF0E1013.toInt()) }
        contentFrame = container
        ViewCompat.setOnApplyWindowInsetsListener(container) { v, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val left = if (immersivePlayback) 0 else safe.left
            // Transparent edge-to-edge status bar: WebView draws underneath it, headers apply var(--safe-t).
            val top = 0
            val statusTop = if (immersivePlayback) insets.getInsets(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout()).top else statusBarTopPxCompat()
            val cssTop = statusTop / resources.displayMetrics.density
            if(playerEdgeToEdge)emit("playerInsets", JSONObject().put("top",cssTop).toString())
            val webSafeTop = cssTop
            if(webSafeTop != statusInsetDp){
                statusInsetDp = webSafeTop
                emit("statusInset", JSONObject().put("top", webSafeTop).put("bottom", safe.bottom / resources.displayMetrics.density).toString())
            }
            val right = if (immersivePlayback) 0 else safe.right
            val bottom = if (immersivePlayback) 0 else maxOf(safe.bottom, ime.bottom)
            v.setPadding(left, top, right, bottom)
            insets
        }
        val browser = WebView(this).apply {
            webView = this
            // Hide the native horizontal indicator as well as the home CSS filter scrollbars.
            isHorizontalScrollBarEnabled = false
            settings.javaScriptEnabled = true
            // Keep the normal hardware-accelerated WebView; do not force a whole-view bitmap layer.
            setLayerType(View.LAYER_TYPE_NONE, null)
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.allowFileAccessFromFileURLs = false
            settings.allowUniversalAccessFromFileURLs = false
            settings.safeBrowsingEnabled = true
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = false
            setInitialScale(0)
            settings.textZoom = 100
            settings.userAgentString = settings.userAgentString + " UMovie/1.0"
            settings.setSupportZoom(false)
            overScrollMode = android.view.View.OVER_SCROLL_NEVER
            isLongClickable = false
            setBackgroundColor(0xFF0E1013.toInt())
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                        startupLog("JS ${message.lineNumber()}: ${message.message()}")
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    val uri = request.url
                    if (request.isForMainFrame || request.method != "GET" || !uri.isHierarchical ||
                        uri.scheme != "http" || uri.host != "127.0.0.1" || uri.port != core.proxy.port || uri.path != "/p" ||
                        uri.getQueryParameter("t") != core.proxy.accessToken || uri.getQueryParameter("img") != "1" || uri.getQueryParameter("nativePoster") != "1") return null
                    // WebView calls this on a worker thread. Deliver bounded, validated image bytes directly.
                    val result = runCatching { core.proxy.nativePoster(uri.toString()) }.getOrNull()
                    if (result == null) {
                        startupLog("poster native fallback: failed (see UMoviePoster log)")
                        return WebResourceResponse("text/plain", "UTF-8", 502, "Bad Gateway", mapOf("Cache-Control" to "no-store"), java.io.ByteArrayInputStream(byteArrayOf()))
                    }
                    val (bytes, mime) = result
                    startupLog("poster native fallback: $mime ${bytes.size} bytes")
                    return WebResourceResponse(mime, null, 200, "OK", mapOf("Cache-Control" to "private, max-age=3600", "X-Content-Type-Options" to "nosniff", "Access-Control-Allow-Origin" to "*"), java.io.ByteArrayInputStream(bytes))
                }
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    if(request.isForMainFrame) request.url.toString() != core.proxy.uiUrl
                    else request.url.toString() !in listOf("about:blank","about:srcdoc")
                override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                    val now=android.os.SystemClock.elapsedRealtime()
                    startupLog("WebView renderer terminated; crashed=${detail.didCrash()}")
                    runCatching { exo?.close() }; exo=null
                    (view.parent as? android.view.ViewGroup)?.removeView(view)
                    view.destroy(); webView=null; pageReady=false; jsReady=false
                    if(lastRendererRecovery==0L || now-lastRendererRecovery>30000L){lastRendererRecovery=now;recreate()} else finish()
                    return true
                }
                override fun onPageFinished(view: WebView, url: String) {
                    if (url != core.proxy.uiUrl) return
                    startupLog("page finished")
                    view.requestLayout()
                    view.invalidate()
                    view.evaluateJavascript("if(typeof startUi==='function'){startUi();} if(typeof boot==='function'){boot();}", null)
                }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                    if (!request.isForMainFrame && request.url.isHierarchical && request.url.getQueryParameter("img") == "1") startupLog("poster WebView error ${error.errorCode}")
                    if (request.isForMainFrame) {
                        startupLog("main frame error ${error.errorCode}: ${error.description}")
                        startupLog("本地页面加载失败：${error.description}（${error.errorCode}）")
                        pageReady = false
                        startupPanel?.animate()?.cancel()
                        startupPanel?.alpha = 1f
                        startupPanel?.visibility = View.VISIBLE
                    }
                }
                override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                    if (!request.isForMainFrame && request.url.isHierarchical && request.url.getQueryParameter("img") == "1") startupLog("poster proxy HTTP ${response.statusCode}")
                    if (request.isForMainFrame) {
                        startupLog("main frame HTTP ${response.statusCode}")
                        startupLog("本地页面 HTTP ${response.statusCode}")
                        pageReady = false
                        startupPanel?.animate()?.cancel()
                        startupPanel?.alpha = 1f
                        startupPanel?.visibility = View.VISIBLE
                    }
                }
            }
            addJavascriptInterface(Bridge(), "__bridge")
        }
        container.addView(browser, FrameLayout.LayoutParams(-1, -1))
        exo = NativePlayback(this, container, browser) { data -> emit("nativePlayback", data.toString()) }
        val recovery = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 36, 24, 24)
            setBackgroundColor(0xFF0E1013.toInt())
            visibility = View.GONE
            addView(TextView(this@MainActivity).apply { text = "本地页面加载失败"; setTextColor(0xFFFFFFFF.toInt()); textSize = 18f })
            addView(Button(this@MainActivity).apply { text = "重试"; setOnClickListener { beginPageLoad() } })
        }
        startupPanel = recovery
        container.addView(recovery, FrameLayout.LayoutParams(-1, -1))
        setContentView(container)
        registerPluginViewGuard()
        container.post { ViewCompat.requestApplyInsets(container); beginPageLoad() }
    }

    private fun shortcutPage(intent: Intent?): String? = when(intent?.action) {
        "com.umovie.app.SHORTCUT_SEARCH" -> "search"
        "com.umovie.app.SHORTCUT_DOWNLOADS" -> "downloads"
        else -> null
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val page = shortcutPage(intent) ?: return
        pendingShortcut = page
        // The JS side polls once startup is ready; a warm launch can consume immediately.
        if(pageReady) emit("shortcutAvailable", "{}")
    }

    fun emit(event: String, json: String) {
        runOnUiThread {
            if (event == "filePicked" || event == "moduleImported" || event == "moduleFolderSelection") sourcePickerPending = false
            val payload = if (event == "filePicked") {
                val result = JSONObject(json).put("recovery", JSONObject(fileRecovery))
                fileRecovery = "{}"
                result.toString()
            } else json
            if (event in pickerEventNames && !jsReady) {
                pickerEvents.addLast(event to payload)
            } else dispatchEvent(event, payload)
        }
    }

    private fun dispatchEvent(event: String, json: String) {
        webView?.evaluateJavascript("window.__emit(${JSONObject.quote(event)}, ${JSONObject.quote(json)})", null)
    }

    private fun resolve(id: Int, resultJson: String) {
        runOnUiThread {
            webView?.evaluateJavascript("window.__resolve($id, ${JSONObject.quote(resultJson)})", null)
        }
    }

    private fun ok(id: Int, data: Any?) {
        resolve(id, JSONObject().put("ok", true).put("data", data ?: JSONObject.NULL).toString())
    }

    private fun startCacheServiceIfNeeded(){
        if(!core.hasBackgroundWork())return
        runCatching { androidx.core.content.ContextCompat.startForegroundService(this,Intent(this,CacheService::class.java)) }
            .onFailure{startupLog("cache foreground service: "+it.message)}
    }

    private val foreignPluginViews = java.util.concurrent.CopyOnWriteArrayList<android.view.View>()

    private fun roundBg(color: Int, radiusPx: Float, strokeColor: Int = 0, strokePx: Int = 0): android.graphics.drawable.GradientDrawable {
        return android.graphics.drawable.GradientDrawable().apply {
            setColor(color)
            cornerRadius = radiusPx
            if (strokePx > 0) setStroke(strokePx, strokeColor)
        }
    }

    private fun styleForeignPluginView(rootV: android.view.View) {
        runCatching {
            val night = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES
            val cardColor = if (night) android.graphics.Color.rgb(28, 29, 36) else android.graphics.Color.WHITE
            val lineColor = if (night) android.graphics.Color.rgb(58, 60, 72) else android.graphics.Color.rgb(232, 234, 240)
            val textColor = if (night) android.graphics.Color.rgb(238, 239, 245) else android.graphics.Color.rgb(30, 33, 42)
            val subBg = if (night) android.graphics.Color.rgb(44, 46, 58) else android.graphics.Color.rgb(244, 245, 248)
            if (rootV is android.view.ViewGroup) {
                rootV.background = roundBg(cardColor, 24f * resources.displayMetrics.density, lineColor, 2)
                rootV.elevation = 18f * resources.displayMetrics.density
            }
            fun walk(v: android.view.View) {
                if (v is android.widget.Button) {
                    v.background = roundBg(android.graphics.Color.rgb(251, 114, 153), 14f * resources.displayMetrics.density)
                    v.setTextColor(android.graphics.Color.WHITE)
                    v.setPadding(28, 10, 28, 10)
                } else if (v is android.widget.EditText) {
                    v.background = roundBg(subBg, 12f * resources.displayMetrics.density)
                    v.setTextColor(textColor)
                    v.setHintTextColor(if (night) 0xFF9A9EAE.toInt() else 0xFF9A9EAE.toInt())
                    v.setPadding(22, 10, 22, 10)
                } else if (v is android.widget.TextView) {
                    v.setTextColor(textColor)
                }
                if (v is android.view.ViewGroup) {
                    for (i in 0 until v.childCount) walk(v.getChildAt(i))
                }
            }
            walk(rootV)
        }
    }

    private fun clearForeignPluginViews() {
        runOnUiThread {
            try {
                foreignPluginViews.forEach { v ->
                    try { (v.parent as? android.view.ViewGroup)?.removeView(v) } catch (_: Throwable) {}
                }
                foreignPluginViews.clear()
                com.github.avbox.osc.util.ActivityStack.getInstance().current = this
            } catch (_: Throwable) {}
        }
    }

    private fun registerPluginViewGuard() {
        runCatching {
            val content = findViewById<android.view.ViewGroup>(android.R.id.content) ?: return
            content.setOnHierarchyChangeListener(object : android.view.ViewGroup.OnHierarchyChangeListener {
                override fun onChildViewAdded(parent: android.view.View?, child: android.view.View?) {
                    try {
                        if (child != null && child.id != android.R.id.content && child !is android.webkit.WebView && child.javaClass.name.startsWith("com.umovie").not() && child.javaClass.name.startsWith("android.widget.FrameLayout").not()) {
                            foreignPluginViews.add(child)
                            styleForeignPluginView(child)
                        }
                    } catch (_: Throwable) {}
                }
                override fun onChildViewRemoved(parent: android.view.View?, child: android.view.View?) {
                    foreignPluginViews.remove(child)
                }
            })
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun readUiCheckpoint(): String = restoreCheckpoint.also { restoreCheckpoint = "" }
        @JavascriptInterface
        fun writeUiCheckpoint(value: String) {
            if(checkpointEnabled && value.length <= 32768) routeCheckpoint = value
        }

        @JavascriptInterface
        fun post(method: String, params: String, id: Int) {
            if (method.startsWith("device.")) {
                handleDevice(method, params, id)
                return
            }
            scope.launch {
                try {
                    var result = core.dispatch(method, params)
                    if(method=="app.info")result=runCatching { JSONObject(result).apply{optJSONObject("data")?.put("androidSdk",android.os.Build.VERSION.SDK_INT)}.toString() }.getOrDefault(result)
                    if(method=="downloads.add"||method=="downloads.action"||method=="lan.send"||method=="lan.confirm")runOnUiThread { runCatching { startCacheServiceIfNeeded() } }
                    resolve(id, result)
                } catch (t: Throwable) {
                    runCatching { resolve(id, JSONObject().put("ok", false).put("error", t.message ?: "内部处理异常").toString()) }
                }
            }
        }
    }

    private fun handleDevice(method: String, params: String, id: Int) {
        val p = runCatching { JSONObject(params) }.getOrElse { JSONObject() }
        when (method) {
            "device.posterDiagnostics" -> scope.launch {
                val logs = runCatching { File(filesDir, "startup.log").readLines().filter { it.contains(" poster ") }.takeLast(30).joinToString("\n") }.getOrDefault("")
                ok(id, "Android SDK ${android.os.Build.VERSION.SDK_INT}\n" + core.proxy.posterReport() + "\n" + logs)
            }
            "device.savePoster" -> {
                scope.launch { try { val raw=p.getString("png");require(raw.length<=12*1024*1024){"图片过大"};val bytes=android.util.Base64.decode(raw,android.util.Base64.DEFAULT);require(bytes.size in 8..8*1024*1024 && bytes.take(8).map{it.toInt() and 255}==listOf(137,80,78,71,13,10,26,10)){"无效 PNG 图片"};val name=p.optString("name","影视封面").map{if(it.isLetterOrDigit()||it=='-'||it=='_'||it==' ')it else '_'}.joinToString("").take(80).ifBlank{"影视封面"}+".png";runOnUiThread { if(pendingPoster!=null){resolve(id,JSONObject().put("ok",false).put("error","已有图片保存窗口").toString());return@runOnUiThread};pendingPoster=bytes;runCatching{posterPicker.launch(name);ok(id,true)}.onFailure{pendingPoster=null;resolve(id,JSONObject().put("ok",false).put("error","无法打开保存窗口").toString())} } }catch(e:Throwable){resolve(id,JSONObject().put("ok",false).put("error",e.message?:"保存失败").toString())} }
            }
            "device.saveBackup" -> runOnUiThread {
                if(pendingExport!=null){resolve(id,JSONObject().put("ok",false).put("error","已有保存窗口").toString());return@runOnUiThread}
                pendingExport=p.optString("text");runCatching{savePicker.launch(if(p.optString("kind")=="layout")"调整界面.json" else "优幕-观看记录-${System.currentTimeMillis()}.json");ok(id,true)}.onFailure{pendingExport=null;resolve(id,JSONObject().put("ok",false).put("error",it.message).toString())}
            }
                        "device.openPanApp" -> runOnUiThread {
                try {
                    val pan = p.optString("pan", "quark").lowercase()
                    val metaMap = mapOf(
                        "quark" to arrayOf("夸克", "com.quark.browser", "https://pan.quark.cn/"),
                        "uc" to arrayOf("UC网盘", "com.UCMobile", "https://drive.uc.cn/"),
                        "baidu" to arrayOf("百度网盘", "com.baidu.netdisk", "https://pan.baidu.com/wap/home"),
                        "ali" to arrayOf("阿里云盘", "com.alicloud.databox", "https://www.alipan.com/drive/home"),
                        "pan123" to arrayOf("123云盘", "com.mfcloudcalculate.networkdisk", "https://www.123pan.com/"),
                        "guangya" to arrayOf("光鸭云盘", "com.guangya.pan", "https://www.guangyapan.com/"),
                        "bili" to arrayOf("哔哩哔哩", "tv.danmaku.bili", "https://www.bilibili.com/")
                    )
                    val meta = metaMap[pan] ?: metaMap["quark"]!!
                    val appName = meta[0]; var targetPkg = meta[1]; val url = meta[2]
                    val pm = packageManager
                    var installed = false
                    runCatching { pm.getPackageInfo(targetPkg, 0)
                        installed = true
                    }
                    if (!installed) {
                        val alts = if (pan == "uc") listOf("com.UCMobile.intl") else if (pan == "pan123") listOf("com.pan123", "com.123pan") else emptyList()
                        for (alt in alts) {
                            runCatching { pm.getPackageInfo(alt, 0)
                                installed = true
                                targetPkg = alt
                            }
                            if (installed) break
                        }
                    }
                    var opened = false
                    if (installed) {
                        val customAuthUrl = p.optString("authUrl", "").trim()
                        val directUrls = ArrayList<String>()
                        if (customAuthUrl.startsWith("https://") && (pan == "quark" || pan == "uc")) directUrls.add(customAuthUrl)
                        // Official login/auth pages inside the APP (not just home)
                        if (pan == "quark") directUrls.add("https://pan.quark.cn/")
                        else if (pan == "uc") directUrls.add("https://drive.uc.cn/")
                        directUrls.add(url)
                        for (targetU in directUrls.distinct()) {
                            runCatching {
                                val itPkg = Intent(Intent.ACTION_VIEW, Uri.parse(targetU)).setPackage(targetPkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                if (itPkg.resolveActivity(pm) != null) { startActivity(itPkg); opened = true }
                            }
                            if (opened) break
                        }
                        if (!opened) {
                            runCatching {
                                val viewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(if (directUrls.size > 1) directUrls[directUrls.size - 1] else url)).addCategory(Intent.CATEGORY_BROWSABLE)
                                val res = pm.queryIntentActivities(viewIntent, 0)
                                val hit = res.firstOrNull { it.activityInfo?.packageName == targetPkg }
                                if (hit != null) {
                                    val it2 = Intent(Intent.ACTION_VIEW, viewIntent.data).setComponent(android.content.ComponentName(targetPkg, hit.activityInfo.name)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    startActivity(it2); opened = true
                                }
                            }
                        }
                        if (!opened) {
                            val launch = pm.getLaunchIntentForPackage(targetPkg)
                            if (launch != null) {
                                runCatching { launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(launch); opened = true }
                            }
                        }
                    }
                    ok(id, JSONObject().put("opened", opened).put("installed", installed).put("appName", appName).put("packageName", targetPkg))
                } catch (t: Throwable) {
                    ok(id, JSONObject().put("opened", false).put("installed", false).put("error", t.message ?: ""))
                }
            }
            "device.panWebExchange" -> {
                            val pan = p.optString("pan", "quark")
                            val st = p.optString("serviceTicket", "")
                            val cid = if (pan == "uc") "381" else "532"
                            runOnUiThread {
                                val handler = Handler(Looper.getMainLooper())
                                val cm = android.webkit.CookieManager.getInstance()
                                runCatching { cm.setAcceptCookie(true) }
                                val wv = WebView(this@MainActivity)
                                var done = false
                                var step = 0
                                fun collect(): String {
                                    val urls = if (pan == "uc") listOf("https://drive.uc.cn/", "https://uop.quark.cn/") else listOf("https://pan.quark.cn/", "https://uop.quark.cn/")
                                    val m = LinkedHashMap<String, String>()
                                    for (u in urls) {
                                        val ck = cm.getCookie(u).orEmpty()
                                        for (part in ck.split(";")) {
                                            val t = part.trim(); val eq = t.indexOf('=')
                                            if (eq > 0) m[t.substring(0, eq)] = t.substring(eq + 1)
                                        }
                                    }
                                    return m.entries.filter { it.value.isNotEmpty() }.joinToString("; ") { it.key + "=" + it.value }
                                }
                                val finishOk: (String) -> Unit = { ck ->
                                    if (!done) {
                                        done = true
                                        runCatching { handler.removeCallbacksAndMessages(null) }
                                        runCatching { contentFrame?.removeView(wv); wv.stopLoading(); wv.destroy() }
                                        runCatching { core.tvboxEngine.panLoginManager.persistCookie(pan, ck, true) }
                                        ok(id, JSONObject().put("saved", true).put("cookie", ck))
                                    }
                                }
                                val finishFail: (String) -> Unit = { msg ->
                                    if (!done) {
                                        done = true
                                        runCatching { handler.removeCallbacksAndMessages(null) }
                                        runCatching { contentFrame?.removeView(wv); wv.stopLoading(); wv.destroy() }
                                        ok(id, JSONObject().put("saved", false).put("error", msg))
                                    }
                                }
                                val homeUrl = if (pan == "uc") "https://drive.uc.cn/" else "https://pan.quark.cn/"
                                val exchangeUrl = (if (pan == "uc") "https://drive.uc.cn/account/info?st=" else "https://pan.quark.cn/account/info?st=") + java.net.URLEncoder.encode(st, "UTF-8") + "&lw=scan&fr=pc&platform=pc"
                                lateinit var tryHarvest: (Int) -> Unit
                                tryHarvest = { attempt ->
                                    if (!done) {
                                        val ck = collect()
                                        val valid = ck.contains("kps=") || ck.contains("__kps=") || ck.contains("__pus=") || ck.contains("__puus=")
                                        if (valid) finishOk(ck)
                                        else if (attempt >= 7) finishFail("WebView 兑换后暂未获取到登录 Cookie")
                                        else {
                                            if (st.isNotEmpty() && attempt == 1) {
                                                wv.loadUrl(exchangeUrl)
                                                handler.postDelayed({ if (!done) tryHarvest(attempt + 1) }, 2500)
                                            } else {
                                                wv.loadUrl(homeUrl)
                                                handler.postDelayed({ if (!done) tryHarvest(attempt + 1) }, 1800)
                                            }
                                        }
                                    }
                                }
                                wv.layoutParams = FrameLayout.LayoutParams(8, 8).apply { leftMargin = 2; topMargin = 2 }
                                wv.alpha = 1.0f
                                wv.settings.javaScriptEnabled = true
                                wv.settings.domStorageEnabled = true
                                wv.settings.databaseEnabled = true
                                runCatching { cm.setAcceptThirdPartyCookies(wv, true) }
                                wv.webViewClient = object : WebViewClient() {
                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        super.onPageFinished(view, url)
                                        if (step == 0) {
                                            step = 1
                                            view?.postDelayed({ if (!done) view.loadUrl(homeUrl) }, 900)
                                            view?.postDelayed({ if (!done) tryHarvest(1) }, 2800)
                                        }
                                    }
                                }
                                contentFrame?.addView(wv)
                                handler.postDelayed({ finishFail("网页兑换超时") }, 20000)
                                if (st.isNotEmpty()) {
                                    wv.loadUrl(exchangeUrl)
                                } else {
                                    step = 1
                                    wv.loadUrl(homeUrl)
                                    handler.postDelayed({ if (!done) tryHarvest(1) }, 2500)
                                }
                            }
                        }
                        "device.webDialog" -> runOnUiThread {
                try {
                    val url = p.optString("url").trim()
                    if (url.isEmpty()) { resolve(id, JSONObject().put("ok", false).put("error", "链接为空").toString()); return@runOnUiThread }
                    val act = this
                    val pan = p.optString("pan", "")
                    val checkUrls = arrayListOf(url)
                    val cu = p.optJSONArray("checkUrls")
                    if (cu != null) for (i in 0 until cu.length()) { val s = cu.optString(i); if (s.isNotBlank() && !checkUrls.contains(s)) checkUrls.add(s) }
                    if (pan == "quark" || pan == "uc" || pan.isEmpty()) {
                        for (u in listOf("https://pan.quark.cn/", "https://drive.uc.cn/", "https://uop.quark.cn/")) if (!checkUrls.contains(u)) checkUrls.add(u)
                    }
                    val dlg = android.app.Dialog(act, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
                    val rootLayout = android.widget.LinearLayout(act).apply {
                        orientation = android.widget.LinearLayout.VERTICAL
                        setBackgroundColor(android.graphics.Color.WHITE)
                    }
                    val bar = android.widget.LinearLayout(act).apply {
                        orientation = android.widget.LinearLayout.HORIZONTAL
                        gravity = android.view.Gravity.CENTER_VERTICAL
                        setPadding(28, 16, 28, 16)
                        setBackgroundColor(android.graphics.Color.rgb(248, 249, 252))
                    }
                    val titleView = android.widget.TextView(act).apply { text = p.optString("title", "网页授权"); textSize = 16f; setTextColor(android.graphics.Color.rgb(25,28,38)); typeface = android.graphics.Typeface.DEFAULT_BOLD }
                    bar.addView(titleView, android.widget.LinearLayout.LayoutParams(0, android.widget.LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                    val doneBtn = android.widget.Button(act).apply { text = "完成授权"; textSize = 14f; setTextColor(android.graphics.Color.WHITE); setBackgroundColor(android.graphics.Color.rgb(251, 114, 153)) }
                    bar.addView(doneBtn, android.widget.LinearLayout.LayoutParams(android.widget.LinearLayout.LayoutParams.WRAP_CONTENT, android.widget.LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginEnd = 16 })
                    val closeBtn = android.widget.Button(act).apply { text = "关闭"; textSize = 14f }
                    bar.addView(closeBtn)
                    rootLayout.addView(bar)
                    val wv = android.webkit.WebView(act)
                    wv.settings.javaScriptEnabled = true
                    wv.settings.domStorageEnabled = true
                    wv.settings.databaseEnabled = true
                    wv.settings.allowFileAccess = true
                    wv.settings.builtInZoomControls = true
                    wv.settings.displayZoomControls = false
                    try { wv.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW } catch (_: Throwable) {}
                    val cm = android.webkit.CookieManager.getInstance()
                    cm.setAcceptCookie(true)
                    try { cm.setAcceptThirdPartyCookies(wv, true) } catch (_: Throwable) {}
                    val cookieRaw = p.optString("cookie", "")
                    if (cookieRaw.isNotEmpty()) {
                        cookieRaw.split("\n", "; ").forEach { line -> if (line.isNotBlank()) runCatching { cm.setCookie(url, line.trim()) } }
                    }
                    val cookiesArr = p.optJSONArray("cookies")
                    if (cookiesArr != null) {
                        for (i in 0 until cookiesArr.length()) {
                            val item = cookiesArr.optJSONObject(i)
                            if (item != null) {
                                val cstr = item.optString("name") + "=" + item.optString("value") + "; domain=" + (item.optString("domain").ifEmpty { Uri.parse(url).host ?: "" }) + "; path=" + item.optString("path", "/")
                                runCatching { cm.setCookie(url, cstr) }
                            } else {
                                val cs = cookiesArr.optString(i)
                                if (cs.isNotEmpty()) runCatching { cm.setCookie(url, cs) }
                            }
                        }
                    }
                    rootLayout.addView(wv, android.widget.LinearLayout.LayoutParams(android.widget.LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
                    dlg.setContentView(rootLayout)
                    val done = java.util.concurrent.atomic.AtomicBoolean(false)
                    val handler = android.os.Handler(android.os.Looper.getMainLooper())

                    fun collectMergedCookie(): String {
                        val map = LinkedHashMap<String, String>()
                        for (u in checkUrls) {
                            val ck = runCatching { cm.getCookie(u) }.getOrNull() ?: continue
                            for (part in ck.split(";")) {
                                val t = part.trim(); val eq = t.indexOf('=')
                                if (eq > 0) map[t.substring(0, eq).trim()] = t.substring(eq + 1).trim()
                            }
                        }
                        return map.entries.joinToString("; ") { it.key + "=" + it.value }
                    }

                    fun isLoggedInCk(ck: String): Boolean {
                        if (ck.length < 6) return false
                        return when (pan) {
                            "quark", "uc" -> ck.contains("kps=") || ck.contains("__kps=") || ck.contains("__pus=") || ck.contains("__puus=")
                            "baidu" -> ck.contains("BDUSS=")
                            "bili" -> ck.contains("SESSDATA=")
                            "ali" -> ck.contains("cookie_token=") || ck.contains("refresh_token=")
                            else -> ck.contains("token=") || ck.contains("cookie_token=") || ck.length > 40
                        }
                    }

                    val finishCb: (String, Boolean) -> Unit = { ckStr, loggedIn ->
                        if (done.compareAndSet(false, true)) {
                            try { handler.removeCallbacksAndMessages(null) } catch (_: Throwable) {}
                            runCatching { cm.flush() }
                            runCatching { wv.stopLoading(); wv.destroy() }
                            try { resolve(id, JSONObject().put("ok", true).put("closed", !loggedIn).put("loggedIn", loggedIn).put("cookie", ckStr).toString()) } catch (_: Throwable) {}
                        }
                    }
                    val watchGroups = ArrayList<Pair<String, List<String>>>()
                    val wArr = p.optJSONArray("watch")
                    if (wArr != null) {
                        for (i in 0 until wArr.length()) {
                            val wo = wArr.optJSONObject(i) ?: continue
                            val wu = wo.optString("url").ifEmpty { url }
                            val ks = ArrayList<String>()
                            val ka = wo.optJSONArray("keys")
                            if (ka != null) for (j in 0 until ka.length()) { val k = ka.optString(j); if (k.isNotBlank()) ks.add(k) }
                            if (ks.isNotEmpty()) { watchGroups.add(Pair(wu, ks)); if (!checkUrls.contains(wu)) checkUrls.add(wu) }
                        }
                    }
                    fun readVals(u: String): Map<String, String> {
                        val m = LinkedHashMap<String, String>()
                        val ck = runCatching { cm.getCookie(u) }.getOrNull().orEmpty()
                        for (part in ck.split(";")) { val t = part.trim(); val eq = t.indexOf('='); if (eq > 0) m[t.substring(0, eq).trim()] = t.substring(eq + 1).trim() }
                        return m
                    }
                    var baselineWatch: Map<Pair<String, List<String>>, Map<String, String>>? = null
                    var baselineMainCk: String? = null
                    var ticks = 0
                    val pollTask = object : Runnable {
                        override fun run() {
                            if (done.get() || !dlg.isShowing) return
                            ticks++
                            if (baselineWatch == null && ticks >= 2) {
                                baselineWatch = watchGroups.associateWith { readVals(it.first) }
                                baselineMainCk = collectMergedCookie()
                            }
                            val ckStr = collectMergedCookie()
                            val baseM = baselineMainCk
                            val watchHit = watchGroups.isNotEmpty() && baselineWatch != null && watchGroups.any { g ->
                                val cur = readVals(g.first); val ini = baselineWatch!![g] ?: emptyMap()
                                g.second.all { cur[it].orEmpty().isNotEmpty() } && g.second.any { cur[it].orEmpty() != ini[it].orEmpty() }
                            }
                            val panFreshHit = pan.isNotEmpty() && isLoggedInCk(ckStr) && (baseM == null || !isLoggedInCk(baseM) || ckStr != baseM)
                            if (watchHit || panFreshHit) {
                                finishCb(ckStr, true)
                                runCatching { dlg.dismiss() }
                                return
                            }
                            handler.postDelayed(this, 1300L)
                        }
                    }
                    doneBtn.setOnClickListener {
                        val ckStr = collectMergedCookie()
                        finishCb(ckStr, isLoggedInCk(ckStr))
                        dlg.dismiss()
                    }
                    closeBtn.setOnClickListener { dlg.dismiss() }
                    dlg.setOnDismissListener { finishCb(collectMergedCookie(), false) }
                    wv.loadUrl(url)
                    dlg.window?.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(android.graphics.Color.WHITE))
                    val dm = resources.displayMetrics
                    dlg.show()
                    dlg.window?.setLayout(dm.widthPixels, (dm.heightPixels * 0.88).toInt())
                    handler.postDelayed(pollTask, 1400L)
                } catch (t: Throwable) {
                    resolve(id, JSONObject().put("ok", false).put("error", t.message ?: "无法打开网页").toString())
                }
            }
            "device.routeChanged" -> runOnUiThread {
                clearForeignPluginViews()
                ok(id, true)
            }
            "device.haptic" -> runOnUiThread {
                val kind = if(p.optString("kind")=="long") android.view.HapticFeedbackConstants.LONG_PRESS else android.view.HapticFeedbackConstants.CLOCK_TICK
                val performed=webView?.performHapticFeedback(kind)?:false
                ok(id,performed)
            }
            "device.nativePlayback" -> runOnUiThread {
                try { val result = exo?.command(p) ?: error("原生播放视图尚未就绪"); ok(id, result) }
                catch (e: Throwable) { resolve(id, JSONObject().put("ok", false).put("error", e.message ?: "原生播放失败").toString()) }
            }
            "device.pipState" -> runOnUiThread {
                pipEnabled = p.optBoolean("enabled"); pipPlaying = p.optBoolean("playing"); ok(id, true)
            }
            "device.uiReady" -> runOnUiThread {
                if (p.optInt("width") > 1 && p.optInt("height") > 1) {
                    val firstReady = !pageReady
                    pageReady = true
                    val uiPage = p.optString("page")
                    if (uiPage.isNotEmpty()) UmengStats.page(this@MainActivity, uiPage)
                    if (p.optBoolean("ready")) {
                        jsReady = true
                        while (pickerEvents.isNotEmpty()) {
                            val (event, payload) = pickerEvents.removeFirst()
                            dispatchEvent(event, payload)
                        }
                    }
                    // 页面切换时只更新就绪状态，不再每次路由都做启动图回调、延迟任务和文件日志，避免切页卡顿。
                    if (firstReady || startupPanel?.visibility == View.VISIBLE) {
                        val generation = startupGeneration
                        webView?.postVisualStateCallback(generation.toLong(), object : WebView.VisualStateCallback() {
                            override fun onComplete(requestId: Long) {
                                if (requestId == startupGeneration.toLong() && pageReady && !isFinishing) {
                                    startupPanel?.let { panel ->
                                        if(panel.visibility==View.VISIBLE)panel.animate().alpha(0f).setDuration(160).withEndAction {
                                            if(generation==startupGeneration&&pageReady){panel.visibility=View.GONE;panel.alpha=1f}
                                        }.start()
                                    }
                                    webView?.invalidate()
                                }
                            }
                        })
                        // If a vendor WebView misses the visual callback, do not cover the HTML indefinitely.
                        mainHandler.postDelayed({ if (generation == startupGeneration && pageReady) startupPanel?.visibility = View.GONE }, 1200)
                        startupLog("UI ${p.optString("version")} ${p.optString("page")} ${p.optInt("width")}x${p.optInt("height")} ready=${p.optBoolean("ready")}")
                    }
                }
                ok(id, true)
            }
            "device.openCacheFolder" -> runOnUiThread {
                runCatching { val intent=Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,android.provider.DocumentsContract.buildDocumentUri("$packageName.cache.documents","cache"))
                    cachePicker.launch(intent);ok(id,true)
                }.onFailure { resolve(id,JSONObject().put("ok",false).put("error","设备没有可用文件管理器").toString()) }
            }
            "device.openExternal" -> runOnUiThread {
                val url = p.optString("url").trim()
                if (url.isBlank()) { ok(id, false); return@runOnUiThread }
                runCatching {
                    val it = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(it)
                    ok(id, true)
                }.onFailure {
                    runCatching {
                        val raw = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(raw)
                        ok(id, true)
                    }.onFailure { e ->
                        resolve(id, JSONObject().put("ok", false).put("error", "无法打开浏览器：" + (e.message ?: "")).toString())
                    }
                }
            }
            "device.copy" -> runOnUiThread {
                val clipboard = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
                clipboard.setPrimaryClip(android.content.ClipData.newPlainText("播放链接", p.optString("text")))
                ok(id, true)
            }
            "device.brightness" -> {
                val v = p.optDouble("value", -1.0)
                runOnUiThread {
                    val lp = window.attributes
                    if (p.optBoolean("reset") || !activityForeground || !playerEdgeToEdge) {
                        restoreSystemBrightness()
                    } else if (v.isFinite() && v in 0.0..1.0) {
                        lp.screenBrightness = v.toFloat().coerceIn(0.01f, 1f)
                        window.attributes = lp
                    }
                    val current = window.attributes.screenBrightness
                    val cur = if (current < 0f) runCatching { android.provider.Settings.System.getInt(contentResolver, android.provider.Settings.System.SCREEN_BRIGHTNESS, 128).coerceIn(0,255) / 255.0 }.getOrDefault(0.5) else current.toDouble()
                    ok(id, JSONObject().put("value", cur))
                }
            }
            "device.volume" -> {
                val am = audio ?: return ok(id, JSONObject().put("value", 1))
                val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                val v = p.optDouble("value", -1.0)
                if (v >= 0) {
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, (v * max).toInt().coerceIn(0, max), 0)
                }
                val cur = am.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / max
                ok(id, JSONObject().put("value", cur))
            }
            "device.keepScreenOn" -> {
                val on = p.optBoolean("on", false)
                runOnUiThread {
                    if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
                ok(id, true)
            }
            "device.orientation" -> {
                val mode = p.optString("mode", "auto")
                runOnUiThread {
                    requestedOrientation = when (mode) {
                        "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                        else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                    }
                }
                ok(id, true)
            }
            "device.takeShortcut" -> runOnUiThread {
                val page = pendingShortcut; pendingShortcut = null; ok(id, page)
            }
            "device.playerInsets" -> runOnUiThread {
                playerEdgeToEdge = p.optBoolean("on",false)
                if(!playerEdgeToEdge)restoreSystemBrightness()
                window.statusBarColor = android.graphics.Color.TRANSPARENT
                window.navigationBarColor = android.graphics.Color.TRANSPARENT
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    window.isStatusBarContrastEnforced = false
                    window.isNavigationBarContrastEnforced = false
                }
                WindowInsetsControllerCompat(window,window.decorView).isAppearanceLightStatusBars = if (immersivePlayback) false else lightStatusBars
                applyPlaybackBackground()
                val inset = if (immersivePlayback) (contentFrame?.let { ViewCompat.getRootWindowInsets(it) }?.getInsets(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout())?.top ?: 0) else statusBarTopPxCompat()
                contentFrame?.let { ViewCompat.requestApplyInsets(it) }
                ok(id,JSONObject().put("top",inset/resources.displayMetrics.density).put("bottom", 0))
            }
            "device.statusInset" -> {
                val insets = contentFrame?.let { ViewCompat.getRootWindowInsets(it) }
                val top = (if (immersivePlayback) (insets?.getInsets(WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout())?.top ?: 0) else statusBarTopPxCompat()) / resources.displayMetrics.density
                val bottom = (insets?.getInsets(WindowInsetsCompat.Type.navigationBars())?.bottom ?: 0) / resources.displayMetrics.density
                val webTop = top
                if (webTop != statusInsetDp) statusInsetDp = webTop
                ok(id, JSONObject().put("top", webTop).put("bottom", bottom))
            }
            "device.systemBars" -> {
                val light = p.optBoolean("light", false)
                runOnUiThread {
                    val bg = runCatching { android.graphics.Color.parseColor(p.optString("background")) }.getOrElse { if (light) 0xFFF4F5F7.toInt() else 0xFF0E1013.toInt() }
                    lightStatusBars = light
                    themeBackground = bg
                    applyPlaybackBackground()
                    WindowInsetsControllerCompat(window, window.decorView).apply {
                        isAppearanceLightStatusBars = if (immersivePlayback) false else light
                        isAppearanceLightNavigationBars = light
                    }
                }
                ok(id, true)
            }
            "device.fullscreen" -> {
                val on = p.optBoolean("on", false)
                runOnUiThread {
                    immersivePlayback = on
                    applyPlaybackBackground()
                    if (android.os.Build.VERSION.SDK_INT >= 28) {
                        val attrs = window.attributes
                        attrs.layoutInDisplayCutoutMode = if (on && android.os.Build.VERSION.SDK_INT >= 30)
                            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                        else if (on) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                        else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                        window.attributes = attrs
                    }
                    if (on) contentFrame?.setPadding(0, 0, 0, 0)
                    val controller = WindowInsetsControllerCompat(window, window.decorView)
                    if (on) {
                        controller.hide(WindowInsetsCompat.Type.systemBars())
                        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    } else {
                        controller.show(WindowInsetsCompat.Type.systemBars())
                    }
                    contentFrame?.let { ViewCompat.requestApplyInsets(it) }
                }
                ok(id, true)
            }
            "device.exportLiveSources" -> {
                ok(id,true);scope.launch { try { val a=p.getJSONArray("ids");val bytes=core.liveSources.zip((0 until a.length()).map{a.getString(it)}.toSet());runOnUiThread { if(pendingModuleZip!=null){emit("liveSourcesExported",JSONObject().put("error","已有导出窗口").toString());return@runOnUiThread};try{pendingModuleZip=bytes;moduleExportEvent="liveSourcesExported";moduleSavePicker.launch("优幕-直播源.zip")}catch(e:Throwable){pendingModuleZip=null;moduleExportEvent="moduleExported";emit("liveSourcesExported",JSONObject().put("error",e.message?:"导出失败").toString())} } }catch(e:Throwable){emit("liveSourcesExported",JSONObject().put("error",e.message?:"导出失败").toString())} }
            }
            "device.exportThemeZip" -> {
                ok(id,true)
                val rawName=p.optString("name").ifBlank{"优幕-主题.zip"}.replace(Regex("[\\\\/:*?\"<>|]"),"_")
                val defName=if(rawName.endsWith(".zip",true))rawName else "$rawName.zip"
                runOnUiThread { try {
                    if(pendingModuleZip!=null){emit("themeExported",JSONObject().put("error","已有导出窗口").toString());return@runOnUiThread}
                    pendingModuleZip=android.util.Base64.decode(p.optString("base64"),android.util.Base64.DEFAULT)
                    moduleExportEvent="themeExported"
                    moduleSavePicker.launch(defName)
                }catch(e:Throwable){pendingModuleZip=null;emit("themeExported",JSONObject().put("error",e.message?:"导出失败").toString())} }
            }
            "device.exportModules" -> {
                ok(id,true);scope.launch { try { val a=p.getJSONArray("ids");val ids=(0 until a.length()).map{a.getString(it)};val bundle=core.modules.exportBundle(ids);val bytes=bundle.bytes;runOnUiThread{if(pendingModuleZip!=null){emit("moduleExported",JSONObject().put("error","已有导出窗口").toString());return@runOnUiThread};try{pendingModuleZip=bytes;moduleExportEvent="moduleExported";moduleSavePicker.launch(bundle.fileName)}catch(e:Throwable){pendingModuleZip=null;emit("moduleExported",JSONObject().put("error",e.message?:"导出失败").toString())}} }catch(e:Throwable){emit("moduleExported",JSONObject().put("error",e.message?:"导出失败").toString())} }
            }
            "device.selectModuleFolders" -> runOnUiThread {
                val pending = pendingFolderSelection
                if (pending == null || pending.first != p.optString("token")) {
                    resolve(id, JSONObject().put("ok",false).put("error","文件夹选择已失效，请重新选择").toString())
                } else {
                    pendingFolderSelection = null
                    val selected = p.optJSONArray("selected") ?: org.json.JSONArray()
                    val indices = (0 until selected.length()).map { selected.optInt(it,-1) }.filter { it in pending.second.indices }.distinct()
                    ok(id,true)
                    if (p.optBoolean("cancelled") || indices.isEmpty()) emit("moduleImported", JSONObject().put("cancelled",true).toString())
                    else scope.launch {
                        val failed=org.json.JSONArray();var n=0
                        for(i in indices){val f=pending.second[i];try {
                            core.modules.installFiles(String(moduleBytes(f.manifest,8*1024*1024),Charsets.UTF_8),String(moduleBytes(f.script,8*1024*1024),Charsets.UTF_8));n++
                        }catch(e:Throwable){failed.put(JSONObject().put("id",f.name).put("error",e.message?:"导入失败"))}}
                        emit("moduleImported",JSONObject().put("installed",n).put("failed",failed).toString())
                    }
                }
            }
            "device.importModuleZips", "device.importModuleFolders" -> {
                runOnUiThread {
                    if(sourcePickerPending){resolve(id,JSONObject().put("ok",false).put("error","已有文件选择窗口").toString());return@runOnUiThread}
                    sourcePickerPending=true
                    try {
                        if(method.endsWith("Folders"))moduleFolderPicker.launch(null) else moduleZipPicker.launch(arrayOf("application/zip","application/x-zip-compressed","application/octet-stream"))
                        ok(id,true)
                    } catch(e:Throwable){sourcePickerPending=false;resolve(id,JSONObject().put("ok",false).put("error",e.message?:"选择失败").toString())}
                }
            }
            "device.pickFile" -> {
                val accept = p.optString("accept", "*/*")
                val mimes = when {
                    accept.contains("zip") -> arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream")
                    accept.contains("json") -> arrayOf("application/json", "text/plain", "application/octet-stream")
                    accept.contains("js") -> arrayOf("text/javascript", "application/javascript", "text/plain", "application/octet-stream")
                    else -> arrayOf("*/*")
                }
                runOnUiThread {
                    if(sourcePickerPending){resolve(id,JSONObject().put("ok",false).put("error","已有文件选择窗口").toString());return@runOnUiThread}
                    sourcePickerPending = true
                    fileRecovery = (p.optJSONObject("recovery") ?: JSONObject()).toString().takeIf { it.length <= 8192 } ?: "{}"
                    try {
                        if(p.optBoolean("multiple"))pairPicker.launch(arrayOf("*/*")) else filePicker.launch(mimes)
                        ok(id, JSONObject().put("pending", true))
                    } catch(e:Throwable) {
                        sourcePickerPending=false;fileRecovery="{}"
                        resolve(id,JSONObject().put("ok",false).put("error",e.message?:"选择失败").toString())
                    }
                }
            }
            "device.exit" -> {
                checkpointEnabled=false
                routeCheckpoint="";restoreCheckpoint=""
                runOnUiThread { getSharedPreferences("ui-checkpoint", MODE_PRIVATE).edit().clear().apply(); finish() }
                ok(id, true)
            }
            else -> ok(id, JSONObject().put("unsupported", true))
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (pipEnabled && pipPlaying && packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
            runCatching { enterPictureInPictureMode(android.app.PictureInPictureParams.Builder().setAspectRatio(android.util.Rational(16,9)).build()) }
        }
    }
    override fun onPictureInPictureModeChanged(inPip: Boolean, config: android.content.res.Configuration) {
        super.onPictureInPictureModeChanged(inPip, config)
        emit("pip", JSONObject().put("on", inPip).toString())
    }
    private fun restoreSystemBrightness() {
        val attrs = window.attributes
        if(attrs.screenBrightness != WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE) {
            attrs.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            window.attributes = attrs
        }
    }
    private fun applyPlaybackBackground() {
        val bg = if(immersivePlayback) android.graphics.Color.BLACK else themeBackground
        contentFrame?.setBackgroundColor(bg)
        exo?.setOpaqueBackground(bg) ?: webView?.setBackgroundColor(bg)
    }
    override fun onResume() {
        com.github.avbox.osc.util.ActivityStack.getInstance().current = this
        super.onResume()
        activityForeground = true
        restoreSystemBrightness()
        UmengStats.resume(this)
        emit("appResumed", "{}")
    }
    override fun onPause() {
        activityForeground = false
        restoreSystemBrightness()
        UmengStats.pause(this)
        emit("appPaused", "{}")
        super.onPause()
    }

    override fun onDestroy() {
        if (com.github.avbox.osc.util.ActivityStack.getInstance().current === this) com.github.avbox.osc.util.ActivityStack.getInstance().current = null
        if(::core.isInitialized){core.stopLanUi();if(isFinishing)core.logvar.stop()}
        exo?.close(); exo = null
        startupGeneration++
        mainHandler.removeCallbacksAndMessages(null)
        scope.cancel()
        // Application-scoped cache tasks can continue in CacheService after the UI closes.
        super.onDestroy()
        webView?.let { v -> (v.parent as? android.view.ViewGroup)?.removeView(v); v.destroy() }
        webView = null
    }
}
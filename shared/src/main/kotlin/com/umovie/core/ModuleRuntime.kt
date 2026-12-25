package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.javascript.Context
import org.mozilla.javascript.JavaScriptException
import org.mozilla.javascript.Scriptable
import org.mozilla.javascript.Undefined

class ModuleRuntime(private val store: Store, private val modules: ModuleStore) {
    private val hgShim: String by lazy { javaClass.getResourceAsStream("/umovie/hg_host.js")!!.readBytes().toString(Charsets.UTF_8) }
    private val shim: String by lazy {
        javaClass.getResourceAsStream("/umovie/host_shim.js")!!.readBytes().toString(Charsets.UTF_8)
    }

    fun has(id: String): Boolean = modules.manifest(id) != null

    fun call(moduleId: String, fn: String, args: JSONArray, knownIds: Set<String> = emptySet()): String {
        require(modules.isEnabled(moduleId)) { "模块未安装或已停用: $moduleId" }
        val files = modules.readModule(moduleId) ?: throw IllegalArgumentException("模块未安装或缺少规则: $moduleId")
        val manifest = files.manifest
        if (moduleId == "hongguo" || manifest.optString("bridgeManaged") == "hongguo") {
            HongguoBridgeManager.global?.bridgeForModuleCall()
        }
        val raw = files.script
        val catalogKey = files.catalogKey
        val host = HostApi(moduleId, manifest, store, fn == "catalogPage" && args.optInt(0, 1) > 1, knownIds)

        if (manifest.optString("dialect") == "hghubx-v1") {
            val config = manifest.getJSONObject("hgManifest")
            return QuickJsHost.call(host,moduleId,"var __hgConfig="+config.toString()+";\n"+shim+"\n"+hgShim,raw+"\n;module.exports=__hgAdapt(module.exports);",fn,args,null,null)
        }
        if(manifest.optString("runtime","js")=="quickjs") {
            val caps=manifest.optJSONArray("capabilities")?:JSONArray()
            val keep=fn in listOf("categories","catalogPage")&&(0 until caps.length()).any{caps.optString(it)=="catalogState"}
            return QuickJsHost.call(host,moduleId,shim,raw,fn,args,
                if(keep)store.moduleStateGet(moduleId,catalogKey) else null,
                if(keep) { data -> store.moduleStateSet(moduleId,catalogKey,data); Unit } else null)
        }
        val ctx = Context.enter()
        try {
            ctx.languageVersion = Context.VERSION_ES6
            ctx.optimizationLevel = -1
            val scope = ctx.initSafeStandardObjects()
            ctx.setClassShutter { false }
            val native = object : org.mozilla.javascript.BaseFunction() {
                override fun call(cx: Context, scope: Scriptable, thisObj: Scriptable, args: Array<out Any>): Any {
                    return host.call(Context.toString(args.getOrNull(0)), Context.toString(args.getOrNull(1)))
                }
            }
            native.parentScope = scope
            native.prototype = org.mozilla.javascript.ScriptableObject.getFunctionPrototype(scope)
            scope.put("__native", scope, native)
            scope.put("__sourceId", scope, moduleId)
            ctx.evaluateString(scope, shim, "host_shim.js", 1, null)
            fun wrap(code: String) = "(function(){var module={exports:{}};var exports=module.exports;\n" + code + "\n;return module.exports;})()"
            val compiled = try { ctx.compileString(wrap(raw), "main.js", 1, null) }
            catch (_: org.mozilla.javascript.EvaluatorException) {
                try { ctx.compileString(wrap(JsCompat.transform(raw)), "main.js", 1, null) }
                catch (e: org.mozilla.javascript.EvaluatorException) {
                    if (!QuickJsHost.available()) throw e
                    val caps=manifest.optJSONArray("capabilities")?:JSONArray()
                    val keep=fn in listOf("categories","catalogPage")&&(0 until caps.length()).any{caps.optString(it)=="catalogState"}
                    return QuickJsHost.call(host,moduleId,shim,raw,fn,args,if(keep)store.moduleStateGet(moduleId,catalogKey)else null,if(keep){data->store.moduleStateSet(moduleId,catalogKey,data);Unit}else null)
                }
            }
            val exports = compiled.exec(ctx, scope)
            scope.put("__exports", scope, exports)
            val invocation = "JSON.stringify((function(){var f=__exports[" + JSONObject.quote(fn) + "];" +
                "if(typeof f!=='function')throw new Error('模块未导出 " + fn.replace("'", "") + "');" +
                "return f.apply(__exports," + args.toString() + ");})())"
            val caps=manifest.optJSONArray("capabilities")?:JSONArray()
            val keepCatalog=fn in listOf("categories","catalogPage") && (0 until caps.length()).any{caps.optString(it)=="catalogState"}
            if(keepCatalog){
                val saved=store.moduleStateGet(moduleId,catalogKey)
                if(saved.isNotBlank())runCatching{ctx.evaluateString(scope,"if(typeof __exports.restoreCatalogState==='function')__exports.restoreCatalogState(JSON.parse("+JSONObject.quote(saved)+"));","catalog-restore",1,null)}
            }
            val result = ctx.evaluateString(scope, invocation, "invoke", 1, null)
            if(keepCatalog)runCatching{
                val state=ctx.evaluateString(scope,"typeof __exports.catalogState==='function'?JSON.stringify(__exports.catalogState()):null","catalog-state",1,null)
                if(state!=null&&state !is Undefined){val json=Context.toString(state);if(json.length<=2*1024*1024)store.moduleStateSet(moduleId,catalogKey,json)}
            }
            return if (result == null || result is Undefined) "null" else Context.toString(result)
        } catch (e: JavaScriptException) {
            val v = e.value
            if (v is Scriptable) {
                val msg = org.mozilla.javascript.ScriptableObject.getProperty(v, "message")
                val login = org.mozilla.javascript.ScriptableObject.getProperty(v, "loginRequired")
                val message = if (msg != null && msg !is Undefined && msg !== Scriptable.NOT_FOUND) Context.toString(msg) else e.message ?: "模块执行出错"
                if (login == true || login == java.lang.Boolean.TRUE) {
                    throw ModuleLoginRequired(message)
                }
                throw RuntimeException(message)
            }
            throw RuntimeException(v?.toString() ?: "模块执行出错")
        } catch (e: org.mozilla.javascript.EcmaError) {
            throw RuntimeException(e.errorMessage ?: "模块脚本错误")
        } finally {
            Context.exit()
        }
    }

    fun callResult(moduleId: String, fn: String, args: JSONArray, knownIds: Set<String> = emptySet()): Any? {
        val text = call(moduleId, fn, args, knownIds)
        if (text == "null" || text.isBlank()) return null
        return when {
            text.trimStart().startsWith("{") -> JSONObject(text).let { if(fn=="resolveMedia") LoopbackMedia.normalize(it) else it }
            text.trimStart().startsWith("[") -> JSONArray(text)
            else -> org.json.JSONTokener(text).nextValue()
        }
    }
}

class ModuleLoginRequired(message: String) : RuntimeException(message)
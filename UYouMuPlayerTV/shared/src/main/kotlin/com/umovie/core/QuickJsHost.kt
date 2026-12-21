package com.umovie.core

import com.dokar.quickjs.quickJs
import com.dokar.quickjs.binding.function
import com.dokar.quickjs.evaluate
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

/** Experimental QuickJS backend for the existing API-1 CommonJS contract.
 * The JS VM gets a single narrow JSON bridge; no Java reflection or filesystem bindings.
 * Other products' manifest/host contracts are NOT automatically compatible.
 */
internal object QuickJsHost {
    fun available(): Boolean = runCatching {
        runBlocking { quickJs { evaluate<Int>("1+2") } } == 3
    }.getOrDefault(false)

    fun call(host: HostApi, source: String, shim: String, raw: String, fn: String, args: JSONArray,
             saved: String?, save: ((String)->Unit)?): String = runBlocking {
        quickJs {
            function("__native") { a -> host.call(a.getOrNull(0)?.toString().orEmpty(), a.getOrNull(1)?.toString().orEmpty()) }
            evaluate<Any?>("var __sourceId="+JSONObject.quote(source)+";\n"+shim)
            evaluate<Any?>("var __exports=(function(){var module={exports:{}};var exports=module.exports;\n"+raw+"\n;return module.exports;})();")
            if(!saved.isNullOrBlank()) runCatching { evaluate<Any?>("if(typeof __exports.restoreCatalogState==='function')__exports.restoreCatalogState(JSON.parse("+JSONObject.quote(saved)+"));") }
            val invoke = "(function(){try{var f=__exports["+JSONObject.quote(fn)+"];if(typeof f!=='function')throw new Error('模块未导出指定接口');var r=f.apply(__exports,"+args+");if(r&&typeof r.then==='function')throw new Error('此 API-1 适配暂不支持异步导出');return JSON.stringify({ok:true,value:r===undefined?null:r});}catch(e){return JSON.stringify({ok:false,error:String(e&&e.message||e),loginRequired:!!(e&&e.loginRequired)});}})()"
            val result=JSONObject(evaluate<String>(invoke))
            if(!result.optBoolean("ok")){val message=result.optString("error","QuickJS 执行失败");if(result.optBoolean("loginRequired"))throw ModuleLoginRequired(message);error(message)}
            if(save!=null)runCatching { val data=evaluate<String>("JSON.stringify(typeof __exports.catalogState==='function'?__exports.catalogState():null)");if(data.length<=2*1024*1024)save(data) }
            when(val value=result.opt("value")){is String->JSONObject.quote(value);null,JSONObject.NULL->"null";else->value.toString()}
        }
    }
}

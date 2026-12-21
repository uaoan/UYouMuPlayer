package com.umovie.core

import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** A bounded real GET sample. Catalog and HTTP reachability are independent observations. */
internal object SourceProbe {
    fun run(id:String, manifest:JSONObject, runtime:ModuleRuntime):JSONObject {
        val result=JSONObject().put("id",id)
        val hosts=manifest.optJSONArray("hosts")
        val url=manifest.optString("baseUrl").takeIf{it.startsWith("https://")||it.startsWith("http://")}
            ?: (0 until (hosts?.length()?:0)).map{hosts!!.optString(it)}.firstOrNull{it.contains('.')&&!it.startsWith("*.")&&!it.startsWith("127.")}?.let{"https://$it/"}
        if(url!=null) try {
            val start=System.nanoTime();val client=Http.client.newBuilder().callTimeout(10,TimeUnit.SECONDS).build()
            client.newCall(Request.Builder().url(url).header("Range","bytes=0-262143").header("User-Agent",Http.DEFAULT_UA).header("Accept-Encoding","identity").build()).execute().use{r->
                val header=System.nanoTime();result.put("latencyMs",(header-start)/1_000_000).put("http",r.code)
                var bytes=0;val buf=ByteArray(8192);val input=r.body?.byteStream()
                if(input!=null)while(bytes<262144){val n=input.read(buf,0,minOf(buf.size,262144-bytes));if(n<0)break;bytes+=n}
                val elapsed=(System.nanoTime()-header).coerceAtLeast(1_000_000)
                result.put("bytes",bytes).put("bytesPerSecond",(bytes*1_000_000_000.0/elapsed).toLong()).put("reachable",r.isSuccessful)
            }
        }catch(e:Exception){result.put("networkError",e.message?:"网络失败")}
        try {
            val start=System.nanoTime();val data=runtime.callResult(id,"categories",org.json.JSONArray().put(false))
            require(data is org.json.JSONArray){"分类接口未返回列表"}
            val category=(0 until data.length()).mapNotNull{data.optJSONObject(it)}.firstOrNull{it.has("id")}
            val page=runtime.callResult(id,"catalogPage",org.json.JSONArray().put(1).put(category?.optString("id")?:""))
            val items=when(page){is org.json.JSONArray->page;is JSONObject->page.optJSONArray("items");else->null}
            require(items!=null){"目录接口未返回影视列表"}
            result.put("catalogMs",(System.nanoTime()-start)/1_000_000).put("catalogOk",true).put("catalogCount",items.length())
        }catch(e:Exception){result.put("catalogOk",false).put("catalogError",e.message?:"模块执行失败")}
        return result
    }
}

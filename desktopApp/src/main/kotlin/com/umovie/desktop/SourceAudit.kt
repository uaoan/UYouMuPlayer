package com.umovie.desktop

import com.umovie.core.ModuleRuntime
import com.umovie.core.ModuleStore
import com.umovie.core.Store
import com.umovie.core.ModuleLoginRequired
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** User-initiated diagnostic, against the installed rules and real network on the user's machine.
 * Only categories and page one of up to 24 categories; does not open a video or print URLs, credentials, or items. */
fun main() {
    val dir=File(System.getenv("APPDATA") ?: System.getProperty("user.home"),"UMoviePlayer")
    val store=Store(dir); val modules=ModuleStore(store);val runtime=ModuleRuntime(store,modules)
    val list=modules.installed();val report=JSONArray()
    fun array(value:Any?):JSONArray=when(value){is JSONArray->value;is JSONObject->value.optJSONArray("items")?:error("invalid response shape");else->error("invalid response shape")}
    fun reason(e:Throwable):String=when(e){is ModuleLoginRequired->"login_required";else->{val m=e.message.orEmpty().lowercase();when{m.contains("quickjs")||e is LinkageError->"runtime";m.contains("timeout")||m.contains("timed out")->"timeout";m.contains("unknownhost")||m.contains("unable to resolve host")->"dns";m.contains("http")->"http_or_network";m.contains("未导出")||m.contains("未实现")->"missing_export";else->"script_or_response"}}}
    for(i in 0 until list.length()) {
        val m=list.getJSONObject(i);if(!m.optBoolean("enabled",true))continue
        val id=m.getString("id");val out=JSONObject().put("id",id).put("name",m.optString("name")).put("version",m.optString("version"));var cats:JSONArray?=null
        try { val result=array(runtime.callResult(id,"categories",JSONArray().put(true)));cats=result;out.put("categories", "ok").put("categoryCount",result.length()) }catch(e:Throwable){out.put("categories",reason(e))}
        if(cats!=null){
            val categories=cats;val rows=JSONArray();var ok=0;var failed=0;var count=0
            for(j in 0 until minOf(24,maxOf(1,categories.length()))){
                val category=categories.optJSONObject(j)?.optString("id").orEmpty();val row=JSONObject().put("index",j)
                try{val items=array(runtime.callResult(id,"catalogPage",JSONArray().put(1).put(category)));val n=items.length();row.put("status",if(n>0)"ok" else "empty").put("itemCount",n);ok++;count+=n}catch(e:Throwable){row.put("status",reason(e));failed++}
                rows.put(row)
            }
            out.put("catalog",if(failed==0)"ok" else if(ok>0)"partial" else "failed").put("itemCount",count).put("categoryResults",rows).put("skippedCategories",maxOf(0,categories.length()-24))
        }else out.put("catalog","not_run")
        report.put(out);println("$id: categories=${out.optString("categories")}, catalog=${out.optString("catalog")}")
    }
    val target=File(dir,"source-audit.json");target.writeText(report.toString(2));println("Report: ${target.absolutePath} (${report.length()} enabled modules; up to 24 categories, page 1 only)")
}

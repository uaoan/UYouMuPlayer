package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/** Native port of the supplied douban-api list/category endpoints; no Node server required. */
internal object CategoryCatalog {
    private val cache = LinkedHashMap<String,Pair<Long,String>>()
    private var last = 0L
    private fun enc(s:String)=URLEncoder.encode(s,"UTF-8")
    private fun query(vararg values:Pair<String,String>)=values.joinToString("&"){enc(it.first)+"="+enc(it.second)}
    @Synchronized private fun request(url:String,referer:String="",body:JSONObject?=null):JSONObject {
        val key=url+"\n"+(body?.toString()?:"");val now=System.currentTimeMillis();cache[key]?.let{if(now-it.first<90000)return JSONObject(it.second)}
        val wait=1200-(now-last);if(wait>0)Thread.sleep(wait);last=System.currentTimeMillis()
        val headers=mutableMapOf("Accept-Language" to "zh-CN,zh;q=0.9","Accept" to "application/json")
        if(referer.isNotEmpty())headers["Referer"]=referer
        if(body!=null)headers["Content-Type"]="application/json"
        val r=Http.request(if(body==null)"GET" else "POST",url,headers,body?.toString()?.toByteArray(Charsets.UTF_8),20000,true,4L*1024*1024)
        val text=r.body.toString(Charsets.UTF_8);require(r.status in 200..299){"分类接口 HTTP ${r.status}"};require(!text.contains("异常请求")){"豆瓣接口请求受限，请稍后重试"}
        val obj=JSONObject(text);if(cache.size>=100)cache.remove(cache.keys.first());cache[key]=System.currentTimeMillis() to obj.toString();return obj
    }
    private fun ani(path:String,body:JSONObject):JSONObject {val r=request("https://api.anifun.cn/ac/v1/wiki/anime/"+path,body=body);require(r.optInt("code",-1)==0){r.optString("msg","动画接口返回错误")};return r.optJSONObject("data")?:JSONObject()}
    fun filters():JSONObject=ani("search_category",JSONObject().put("type","anime"))
    private fun str(p:JSONObject,k:String)=p.optString(k).trim().take(100)
    private fun array(p:JSONObject,k:String)=JSONArray(str(p,k).split(',').filter{it.isNotBlank()&&it!="全部"})
    private val vendors=mapOf("腾讯视频" to "tencent","爱奇艺" to "iqiyi","优酷" to "youku","哔哩哔哩" to "bilibili","咪咕视频" to "migu_video")
    fun list(p:JSONObject):JSONObject {
        val page=p.optInt("page",1).coerceIn(1,200);val type=str(p,"type")
        if(type=="anime"){
            val sort=str(p,"sort").takeIf{it in listOf("updatedAt","releaseTime","compositeScore","compositePopularity")}?:"updatedAt"
            val body=JSONObject().put("type","anime").put("countries",array(p,"country")).put("styles",array(p,"style")).put("years",array(p,"year")).put("quarters",array(p,"quarter")).put("months",JSONArray()).put("progressStatuses",JSONArray(str(p,"status").split(',').mapNotNull{it.toIntOrNull()})).put("animeKinds",array(p,"kind")).put("keyword","").put("userFollow","全部").put("workCollect","").put("sort",sort).put("order","desc").put("page",JSONObject().put("num",page).put("size",28))
            val data=ani("search",body);val raw=data.optJSONArray("list")?:JSONArray();val items=JSONArray()
            for(i in 0 until raw.length()){val x=raw.optJSONObject(i)?:continue;items.put(JSONObject().put("id",x.optString("moduleId")+":"+x.optString("id")).put("title",x.optString("name")).put("cover",x.optString("thumbnail")).put("rate",x.opt("compositeScore")).put("subtitle",x.optString("animeKind")))}
            return JSONObject().put("items",items).put("hasMore",raw.length()==28).put("page",page)
        }
        require(type in listOf("movie","tv"));val sort=str(p,"sort").takeIf{it in listOf("S","U","T","R")}?:"S";val genre=str(p,"genre");val country=str(p,"country");val year=str(p,"year");val kind=str(p,"kind");val platform=str(p,"platform");val vendor=vendors[platform];require(platform.isBlank()||vendor!=null){"豆瓣没有该平台的筛选数据"}
        val tags=mutableListOf<String>();if(year.isNotEmpty()){val a=year.split(',');if(a.size==2){val y=a[0].toIntOrNull();if(y!=null)tags.add(if(a[0]==a[1])a[0] else if(y<1960)"更早" else if(y>=2000)"${y}年代" else "${y%100}年代")}};if(genre.isNotBlank())tags.add(genre);if(country.isNotBlank())tags.add(when(country){"香港"->"中国香港";"台湾"->"中国台湾";else->country});if(type=="tv"&&kind.isNotBlank())tags.add(kind);if(tags.isEmpty())tags.add(if(type=="tv")"电视剧" else "豆瓣高分")
        val size=if(vendor!=null)100 else 20;val start=(page-1)*size;val items=JSONArray()
        try {
            val r=request("https://m.douban.com/rexxar/api/v2/$type/recommend?"+query("start" to start.toString(),"count" to size.toString(),"sort" to sort,"tags" to tags.joinToString(","),"uncollect" to "false","score_range" to "0,10"),if(type=="tv")"https://movie.douban.com/tv/" else "https://movie.douban.com/explore")
            val raw=r.optJSONArray("items")?:error("豆瓣列表结构异常")
            for(i in 0 until raw.length()){val x=raw.optJSONObject(i)?:continue;if(x.optString("card")=="doulist")continue;if(vendor!=null){val icons=x.optJSONArray("vendor_icons")?:JSONArray();if((0 until icons.length()).none{icons.optString(it).substringAfterLast('/').removeSuffix(".png")==vendor})continue};val pic=x.optJSONObject("pic");items.put(JSONObject().put("id",x.optString("id")).put("title",x.optString("title")).put("cover",pic?.let{it.optString("large").ifBlank{it.optString("normal")}}?:"").put("rate",x.optJSONObject("rating")?.opt("value")).put("subtitle",x.optString("card_subtitle")))}
            return JSONObject().put("items",items).put("hasMore",raw.length()>0&&start+raw.length()<r.optInt("total",start+raw.length())).put("page",page)
        }catch(e:Exception){if(vendor!=null||e.message.orEmpty().contains("请求受限"))throw e}
        val r=request("https://movie.douban.com/j/new_search_subjects?"+query("sort" to sort,"range" to "0,10","tags" to if(type=="tv")kind.ifBlank{"电视剧"}else "电影","start" to ((page-1)*20).toString(),"genres" to genre,"countries" to country,"year_range" to year))
        val raw=r.optJSONArray("data")?:error("豆瓣列表结构异常")
        for(i in 0 until raw.length()){val x=raw.optJSONObject(i)?:continue;items.put(JSONObject().put("id",x.optString("id")).put("title",x.optString("title")).put("cover",x.optString("cover")).put("rate",x.opt("rate")))}
        return JSONObject().put("items",items).put("hasMore",raw.length()==20).put("page",page)
    }
}

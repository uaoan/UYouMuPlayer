package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class Store(val dir: File) {
    private val lock = Any()

    init {
        dir.mkdirs()
    }

    fun file(name: String) = File(dir, name)

    fun readText(name: String): String? {
        val f = file(name)
        return if (f.exists()) runCatching { f.readText(Charsets.UTF_8) }.getOrNull() else null
    }

    fun writeText(name: String, text: String) {
        synchronized(lock) {
            val f = file(name)
            f.parentFile?.mkdirs()
            val tmp = File(f.parentFile, f.name + ".tmp")
            tmp.writeText(text, Charsets.UTF_8)
            try {
                java.nio.file.Files.move(tmp.toPath(),f.toPath(),java.nio.file.StandardCopyOption.ATOMIC_MOVE,java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            } catch(_:java.nio.file.AtomicMoveNotSupportedException){
                java.nio.file.Files.move(tmp.toPath(),f.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING)
            }
        }
    }

    fun obj(name: String): JSONObject =
        runCatching { JSONObject(readText(name) ?: "{}") }.getOrElse { JSONObject() }

    fun arr(name: String): JSONArray =
        runCatching { JSONArray(readText(name) ?: "[]") }.getOrElse { JSONArray() }

    fun saveObj(name: String, value: JSONObject) = writeText(name, value.toString())
    fun saveArr(name: String, value: JSONArray) = writeText(name, value.toString())

    // ---- portable viewing data ----
    fun exportViewingData(): JSONObject = synchronized(lock) {
        JSONObject().put("format", "youmu-viewing-backup").put("schema", 1)
            .put("exportedAt", System.currentTimeMillis()).put("history", arr("history.json"))
            .put("favorites", arr("favorites.json")).put("progress", progressAll())
    }
    fun backupViewingData(): String = synchronized(lock) {
        var stamp=System.currentTimeMillis();while(file("backups/viewing-$stamp.json").exists())stamp++
        val name="backups/viewing-$stamp.json"
        saveObj(name, exportViewingData());file(name).absolutePath
    }
    fun importViewingData(text:String, replace:Boolean):JSONObject = synchronized(lock) {
        require(text.toByteArray(Charsets.UTF_8).size<=AppTransfer.MAX_BACKUP){"备份超过 8 MB"}
        val data=JSONObject(text.removePrefix("\uFEFF"))
        require(data.optString("format")=="youmu-viewing-backup"&&data.optInt("schema")==1){"不是受支持的优幕备份文件"}
        val h=data.getJSONArray("history");val f=data.getJSONArray("favorites");val p=data.getJSONObject("progress")
        fun validate(a:JSONArray){require(a.length()<=50000){"备份条目过多"};for(i in 0 until a.length()){val item=a.getJSONObject(i);require(item.optString("dramaId").isNotBlank()){ "影视记录缺少 ID" }}}
        validate(h);validate(f);require(p.length()<=100000){"播放记录过多"}
        for(k in p.keys()){require(k.isNotBlank());val v=p.getJSONObject(k);require(v.optDouble("position",0.0).isFinite()&&v.optDouble("position",0.0)>=0&&v.optDouble("duration",0.0).isFinite()&&v.optDouble("duration",0.0)>=0){ "播放进度无效" }}
        val old=exportViewingData();val path=backupViewingData()
        fun merge(a:JSONArray,b:JSONArray):JSONArray {val map=LinkedHashMap<String,JSONObject>();for(i in 0 until a.length()){val v=a.getJSONObject(i);map[v.getString("dramaId")]=v};for(i in 0 until b.length()){val v=b.getJSONObject(i);val id=v.getString("dramaId");val incoming=map[id];if(incoming==null||v.optLong("updatedAt",0)>incoming.optLong("updatedAt",0))map[id]=v};return JSONArray(map.values.toList())}
        val newH=if(replace)h else merge(h,old.getJSONArray("history"));val newF=if(replace)f else merge(f,old.getJSONArray("favorites"))
        val newP=if(replace)JSONObject() else JSONObject(old.getJSONObject("progress").toString())
        for(k in p.keys()){val v=p.getJSONObject(k);if(replace||v.optLong("updatedAt",0)>= (newP.optJSONObject(k)?.optLong("updatedAt",0)?:0))newP.put(k,v)}
        try{saveArr("history.json",newH);saveArr("favorites.json",newF);saveObj("progress.json",newP)}catch(e:Throwable){runCatching{saveArr("history.json",old.getJSONArray("history"));saveArr("favorites.json",old.getJSONArray("favorites"));saveObj("progress.json",old.getJSONObject("progress"))};throw e}
        JSONObject().put("history",newH.length()).put("favorites",newF.length()).put("progress",newP.length()).put("backupPath",path)
    }
    fun listViewingBackups(): JSONArray = synchronized(lock) {
        val result=JSONArray();file("backups").listFiles()?.filter{it.isFile&&it.name.matches(Regex("viewing-[0-9]+\\.json"))}?.sortedByDescending{it.lastModified()}?.take(100)?.forEach{result.put(JSONObject().put("name",it.name).put("time",it.lastModified()).put("size",it.length()))};result
    }
    fun readViewingBackup(name:String):String { require(name.matches(Regex("viewing-[0-9]+\\.json"))){"无效备份名称"};return readText("backups/$name")?:error("备份不存在") }

    // ---- portable UI layout (presentation only, no code or media data) ----
    fun exportLayout(): JSONObject = settings().optJSONObject("uiLayoutV1") ?: JSONObject().put("format","youmu-layout").put("schema",1).put("groups",JSONObject()).put("buttons",JSONObject())
    fun importLayout(text: String): Boolean {
        require(text.toByteArray(Charsets.UTF_8).size<=1024*1024){"布局备份过大"}
        val data=JSONObject(text);require(data.optString("format")=="youmu-layout"&&data.optInt("schema")==1){"布局格式无效"}
        val groups=data.getJSONObject("groups");val buttons=data.getJSONObject("buttons")
        fun validKey(k:String)=k.isNotBlank()&&k.length<=1500&&k !in listOf("__proto__","constructor","prototype")
        require(groups.length()<=1000&&buttons.length()<=2000){"布局组件过多"}
        for(k in groups.keys()){val a=groups.getJSONArray(k);require(validKey(k)&&a.length()<=1000);for(i in 0 until a.length())require(validKey(a.getString(i)))}
        for(k in buttons.keys()){val b=buttons.getJSONObject(k);require(validKey(k)&&b.getString("mode") in listOf("default","text","icon","both")&&b.getString("label").length<=40&&b.getString("icon").matches(Regex("[A-Za-z][A-Za-z0-9]{0,30}"))){"无效按钮样式"}}
        setSetting("uiLayoutV1",JSONObject().put("format","youmu-layout").put("schema",1).put("groups",groups).put("buttons",buttons));return true
    }
    fun backupLayout(): String = synchronized(lock){var stamp=System.currentTimeMillis();while(file("backups/layout-$stamp.json").exists())stamp++;val name="layout-$stamp.json";writeText("backups/$name",exportLayout().toString(2));name}
    fun listLayoutBackups(): JSONArray = JSONArray().apply{file("backups").listFiles()?.filter{it.isFile&&it.name.matches(Regex("layout-[0-9]+[.]json"))}?.sortedByDescending{it.lastModified()}?.take(100)?.forEach{put(it.name)}}
    fun restoreLayout(name:String): Boolean {require(name.matches(Regex("layout-[0-9]+[.]json"))){"备份名无效"};return importLayout(readText("backups/$name")?:error("备份不存在"))}

    // ---- settings ----
    fun settings(): JSONObject = obj("settings.json")

    fun setSetting(key: String, value: Any?) {
        synchronized(lock) {
            val s = settings()
            if (value == null) s.remove(key) else s.put(key, value)
            saveObj("settings.json", s)
        }
    }

    /** Atomically read-modify-write several settings keys (used by remote theme switching). */
    fun updateSettings(block: (JSONObject) -> Unit): JSONObject {
        synchronized(lock) {
            val s = settings()
            block(s)
            saveObj("settings.json", s)
            return s
        }
    }

    // ---- progress ----
    fun progressGet(key: String): JSONObject? {
        val p = obj("progress.json")
        return p.optJSONObject(key)
    }

    fun progressSet(key: String, value: JSONObject) {
        synchronized(lock) {
            val p = obj("progress.json")
            p.put(key, value)
            saveObj("progress.json", p)
        }
    }

    fun progressAll(): JSONObject = obj("progress.json")

    // ---- history / favorites ----
    fun list(name: String, query: String?): JSONArray {
        val items = arr(name)
        if (query.isNullOrBlank()) return items
        val q = query.trim().lowercase()
        val out = JSONArray()
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            val title = it.optString("title").lowercase()
            val sub = it.optString("sourceName").lowercase()
            if (title.contains(q) || sub.contains(q)) out.put(it)
        }
        return out
    }

    fun upsert(name: String, item: JSONObject, keyField: String, toFront: Boolean) {
        synchronized(lock) {
            val items = arr(name)
            val key = item.optString(keyField)
            val out = JSONArray()
            var old: JSONObject? = null
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                if (it.optString(keyField) == key) old = it else out.put(it)
            }
            if (old != null) {
                val keys = old.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    if (!item.has(k)) item.put(k, old.opt(k))
                }
            }
            if (toFront) {
                val front = JSONArray()
                front.put(item)
                for (i in 0 until out.length()) front.put(out.get(i))
                saveArr(name, front)
            } else {
                out.put(item)
                saveArr(name, out)
            }
        }
    }

    fun remove(name: String, ids: JSONArray, keyField: String) {
        synchronized(lock) {
            val set = HashSet<String>()
            for (i in 0 until ids.length()) set.add(ids.optString(i))
            val items = arr(name)
            val out = JSONArray()
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                if (!set.contains(it.optString(keyField))) out.put(it)
            }
            saveArr(name, out)
        }
    }

    fun clear(name: String) = saveArr(name, JSONArray())

    fun reorder(name: String, ids: JSONArray, keyField: String) {
        synchronized(lock) {
            val items = arr(name)
            val map = HashMap<String, JSONObject>()
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                map[it.optString(keyField)] = it
            }
            val out = JSONArray()
            val used = HashSet<String>()
            val ordered = ArrayList<JSONObject>()
            for (i in 0 until ids.length()) {
                val id = ids.optString(i)
                val it = map[id]
                if (it != null && used.add(id)) ordered.add(it)
            }
            var index = 0
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                if (used.contains(it.optString(keyField))) out.put(ordered[index++]) else out.put(it)
            }
            saveArr(name, out)
        }
    }

    fun contains(name: String, key: String, keyField: String): Boolean {
        val items = arr(name)
        for (i in 0 until items.length()) {
            if (items.optJSONObject(i)?.optString(keyField) == key) return true
        }
        return false
    }

    // ---- module persistent state (host.loadState / saveState) ----
    fun moduleStateGet(moduleId: String, stateName: String): String {
        val safe = stateName.replace(Regex("[^A-Za-z0-9_-]"), "_")
        return readText("module-state/$moduleId/$safe.txt") ?: ""
    }

    fun moduleStateSet(moduleId: String, stateName: String, value: String) {
        val safe = stateName.replace(Regex("[^A-Za-z0-9_-]"), "_")
        writeText("module-state/$moduleId/$safe.txt", value)
    }

    // ---- search history ----
    fun searchHistory(): JSONArray = arr("search-history.json")

    fun addSearchHistory(q: String) {
        synchronized(lock) {
            val items = arr("search-history.json")
            val out = JSONArray()
            out.put(q)
            for (i in 0 until items.length()) {
                val s = items.optString(i)
                if (s != q && out.length() < 30) out.put(s)
            }
            saveArr("search-history.json", out)
        }
    }

    fun removeSearchHistory(q: String) = synchronized(lock) {
        val items = arr("search-history.json")
        val out = JSONArray()
        for (i in 0 until items.length()) if (items.optString(i) != q) out.put(items.optString(i))
        saveArr("search-history.json", out)
    }

    fun clearSearchHistory() = saveArr("search-history.json", JSONArray())
}
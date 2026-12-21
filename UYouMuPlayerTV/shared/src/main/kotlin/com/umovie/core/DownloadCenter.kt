package com.umovie.core

import okhttp3.Call
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.net.URI
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** Persistent episode tasks. Ordinary MP4 and finite self-contained HLS; standard identity AES-128 uses server-provided keys, never DRM. */
class DownloadCenter(private val store: Store, private val runtime: ModuleRuntime, private val proxy: ProxyServer) {
    private val defaultRoot = File(store.dir, "downloads").apply { mkdirs() }.absoluteFile
    // Keep the destination independent of general settings/backup imports. Each task
    // remembers its own root so switching drives never moves or loses existing media.
    private var destination = store.readText("download-directory.txt")?.takeIf { it.isNotBlank() }
        ?.let { File(it) }?.takeIf { it.isAbsolute } ?: defaultRoot
    private fun taskRoot(t: JSONObject): File = t.optString("storageRoot").takeIf { it.isNotBlank() }
        ?.let { File(it) }?.takeIf { it.isAbsolute } ?: defaultRoot
    private fun taskFolder(id: String): File = File(tasks[id]?.let { taskRoot(it) } ?: defaultRoot, id)
    @Synchronized fun changePath(selected: File): String {
        require(!migrationActive()) { "请先结束当前迁移任务" }
        val dir = DownloadDirectory.validate(selected)
        require(tasks.keys.none { dir.toPath().startsWith(taskFolder(it).canonicalFile.toPath()) }) { "不能将下载位置设在已有剧集的内部文件夹" }
        store.writeText("download-directory.txt", dir.absolutePath)
        if(!sameRoot(destination,dir))migration=null
        destination = dir
        return dir.absolutePath
    }
    private var lastPersistNanos=0L
    private val tasks = LinkedHashMap<String, JSONObject>()
    private val running = HashSet<String>()
    private val calls = ConcurrentHashMap<String, Call>()
    private val executor = Executors.newFixedThreadPool(8) { r -> Thread(r,"video-cache").apply { isDaemon = true } }
    private val posterExecutor = Executors.newSingleThreadExecutor { r -> Thread(r,"offline-poster").apply { isDaemon = true } }
    private val posterPending = HashSet<String>()
    private val posterRetryAt = LinkedHashMap<String,Long>()
    @Volatile private var closed = false
    private val migrationExecutor = Executors.newSingleThreadExecutor { r -> Thread(r,"download-migration").apply { isDaemon=true } }
    private data class MoveEntry(val id:String,val source:File,val type:String,val title:String)
    private class MoveJob(val target:File,val entries:List<MoveEntry>) {
        val control=MigrationControl()
        val ids=entries.map{it.id}.toSet()
        @Volatile var phase="preparing"
        @Volatile var total=0L
        @Volatile var copied=0L
        @Volatile var done=0
        @Volatile var current=""
        @Volatile var error=""
        @Volatile var warnings=0
        @Volatile var warning=""
        @Volatile var finished=false
        fun snapshot():JSONObject=JSONObject().put("phase",if(finished)phase else if(control.cancelled)"cancelling" else if(control.paused)"paused" else phase)
            .put("target",target.absolutePath).put("total",total).put("copied",copied).put("done",done).put("count",entries.size)
            .put("current",current).put("error",error).put("warnings",warnings).put("warning",warning).put("finished",finished)
    }
    private var migration:MoveJob?=null
    @Synchronized fun migrationActive()=migration?.finished==false
    @Synchronized fun migrationStatus():JSONObject {
        val roots=HashMap<File,Boolean>()
        val remaining=tasks.values.count{it.optString("status")=="completed" && !roots.getOrPut(taskRoot(it)){sameRoot(taskRoot(it),destination)}}
        return (migration?.snapshot()?:JSONObject().put("phase","idle").put("finished",true)).put("remaining",remaining).put("destination",destination.absolutePath)
    }
    private fun sameRoot(a:File,b:File)=a.absoluteFile==b.absoluteFile || runCatching{a.canonicalFile==b.canonicalFile}.getOrDefault(false)
    @Synchronized fun migrationStart():JSONObject {
        require(!closed&&!migrationActive()){ "已有迁移正在进行" }
        val target=DownloadDirectory.validate(destination)
        val entries=tasks.values.filter{it.optString("status")=="completed"&&!sameRoot(taskRoot(it),target)}.map{t->
            val id=t.getString("id");MoveEntry(id,taskFolder(id),t.optString("type"),t.optJSONObject("drama")?.optString("title").orEmpty()+" · "+t.optJSONObject("chapter")?.optString("title").orEmpty())
        }
        require(entries.isNotEmpty()){ "没有需要迁移的已完成视频" }
        require(entries.none{target.toPath().startsWith(it.source.canonicalFile.toPath())}){"目标不能在待迁移剧集目录内部"}
        val job=MoveJob(target,entries);migration=job
        migrationExecutor.execute{runMigration(job)}
        return migrationStatus()
    }
    @Synchronized fun migrationAction(action:String):JSONObject {
        val job=migration?:error("没有迁移任务")
        if(!job.finished)when(action){"pause"->job.control.pause(true);"resume"->job.control.pause(false);"cancel"->job.control.cancel();else->error("未知迁移操作")}
        return migrationStatus()
    }
    private fun migrating(id:String)=migration?.let{!it.finished&&id in it.ids}==true
    private fun runMigration(job:MoveJob) {
        var committedBytes=0L
        try {
            val plans=job.entries.map{e->
                job.control.checkpoint()
                require(!File(job.target,e.id).exists()){"目标已存在，不会覆盖：${File(job.target,e.id)}"}
                val files=DownloadMigration.files(e.source)
                LanCachePolicy.validate(e.type,e.source,true)
                e to files
            }
            job.total=plans.sumOf{(_,files)->files.sumOf{it.length()}}
            require(job.target.usableSpace>=job.total){"目标磁盘剩余空间不足"}
            job.phase="copying"
            for((entry,files) in plans){
                job.control.checkpoint();job.current=entry.title
                val stage=java.nio.file.Files.createTempDirectory(job.target.toPath(),".youmu-migrate-").toFile()
                val target=File(job.target,entry.id)
                try {
                    DownloadMigration.copy(files,stage,job.control){n->job.copied+=n}
                    LanCachePolicy.validate(entry.type,stage,true)
                    // No checkpoint that waits while holding the task lock. A pause/cancel
                    // racing a commit is handled before the next episode.
                    while(true){
                        job.control.checkpoint()
                        val committed=synchronized(this){
                            if(job.control.paused||job.control.cancelled||closed) false else {
                                val t=tasks[entry.id]?:error("缓存任务不存在")
                                require(t.optString("status")=="completed"&&taskFolder(entry.id)==entry.source){"缓存任务已经变化"}
                                // Never replace an existing directory, even on the same disk.
                                java.nio.file.Files.move(stage.toPath(),target.toPath())
                                val old=t.opt("storageRoot")
                                t.put("storageRoot",job.target.absolutePath)
                                try{persist()}catch(e:Throwable){if(old==null)t.remove("storageRoot")else t.put("storageRoot",old);target.deleteRecursively();throw e}
                                true
                            }
                        }
                        if(committed)break
                        if(closed)throw InterruptedException("软件关闭")
                    }
                    committedBytes=job.copied;job.done++
                    // The new path is now durable. If Windows has an open handle,
                    // keep any undeletable original and report it, rather than risk data loss.
                    // Delete only the exact validated files, not unrelated content which
                    // might have been added to the directory by another application.
                    val removed=files.map{f->runCatching{java.nio.file.Files.deleteIfExists(f.toPath());true}.getOrDefault(false)}.all{it}
                    val emptyRemoved=runCatching{java.nio.file.Files.deleteIfExists(entry.source.toPath());true}.getOrDefault(false)
                    if(!removed||!emptyRemoved){
                        job.warnings++;job.warning="部分旧文件未能删除，请关闭占用文件的程序后检查：${entry.source.absolutePath}"
                    }
                }finally{if(stage.exists()&&!stage.deleteRecursively()){job.warnings++;job.warning="临时文件未能清理：${stage.absolutePath}"}}
            }
            job.phase="completed"
        }catch(e:Throwable){job.copied=committedBytes;job.phase=if(job.control.cancelled||e is InterruptedException)"cancelled" else "error";if(job.phase=="error")job.error=e.message?:"迁移失败"}
        finally{job.finished=true}
    }
    private val client = Http.client.newBuilder().readTimeout(60,java.util.concurrent.TimeUnit.SECONDS).callTimeout(0,java.util.concurrent.TimeUnit.SECONDS).build()
    init {
        val saved=store.readText("downloads.json")
        val parsed=runCatching { JSONArray(saved ?: "[]") }
        val data=parsed.getOrDefault(JSONArray())
        if(parsed.isFailure && saved!=null) store.writeText("downloads-recovery.json",saved)
        for(i in 0 until data.length()) data.optJSONObject(i)?.let { t ->
            val id=t.optString("id"); if(validId(id)) {
                val status=DownloadTaskPolicy.restoreStatus(t.optString("status"))
                if(status==null) File(taskRoot(t),id).deleteRecursively() else {
                    t.put("status",status).put("speed",0)
                    if(status=="completed" && taskRoot(t).isDirectory && !File(File(taskRoot(t),id),if(t.optString("type")=="hls")"index.m3u8" else "media.mp4").isFile) {
                        t.put("status","error").put("error","缓存文件已被清理，请重新下载").put("bytes",0).put("progress",0)
                    }
                    tasks[id]=t
                }
            }
        }
        if(parsed.isSuccess && saved!=null) defaultRoot.listFiles()?.filter { it.isDirectory && validId(it.name) && it.name !in tasks }?.forEach { it.deleteRecursively() }
        persist()
        proxy.cachedFile = { id, name -> fileFor(id,name) }
        proxy.cachedOpen = { id,name -> openCached(id,name) }
        pump()
    }
    private fun validId(id:String)=Regex("[a-f0-9-]{36}").matches(id)
    @Synchronized private fun folder(id:String):File {
        val t=tasks[id]?:error("缓存任务不存在")
        val base=taskRoot(t)
        require(base.isDirectory){"下载目录不可用，请重新连接磁盘：${base.absolutePath}"}
        return taskFolder(id).apply { require(isDirectory||mkdirs()){"无法创建下载文件夹：$absolutePath"} }
    }
    private fun outputFile(id:String,type:String)=File(taskFolder(id),if(type=="hls")"index.m3u8" else "media.mp4")
    @Synchronized private fun fileFor(id:String,name:String):File? {
        if(!validId(id)||!(LanCachePolicy.allowed(name)||name=="partial.m3u8"))return null
        val t=tasks[id]?:return null
        if(t.optString("status")=="deleted")return null
        if(t.optString("status")!="completed" && !(t.optString("type")=="hls"&&File(taskFolder(id),"partial.m3u8").isFile&&name!="index.m3u8"&&name!="media.mp4"))return null
        return File(taskFolder(id),name).takeIf { it.isFile }
    }
    @Synchronized private fun openCached(id:String,name:String):RandomAccessFile? = fileFor(id,name)?.let{runCatching{RandomAccessFile(it,"r")}.getOrNull()}
    @Synchronized private fun persist(){store.writeText("downloads.json", JSONArray(tasks.values.filter { DownloadTaskPolicy.blocksDuplicate(it.optString("status")) }.map { JSONObject(it.toString()) }).toString());lastPersistNanos=System.nanoTime()}
    @Synchronized fun path(): String = destination.absolutePath
    private fun posterKey(t:JSONObject):String {
        val d=t.optJSONObject("drama")?:JSONObject()
        return t.optString("source")+"|"+d.optString("sourceId").ifBlank{d.optString("id").ifBlank{d.optString("title",d.optString("name"))}}
    }
    private fun posterFile(id:String):File? {
        val dir=taskFolder(id)
        return listOf("jpg","png","webp","gif").asSequence().map{File(dir,"cover.$it")}.firstOrNull{it.isFile&&it.length()>0}
    }
    // Resolve at most three pending groups on a background worker; never wait for a network
    // poster in the synchronized downloads.list / local playback paths. Store one per group.
    private fun queuePoster(t:JSONObject,key:String) {
        if(closed||migrationActive()||posterPending.size>=3||key in posterPending||(posterRetryAt[key]?:0)>System.currentTimeMillis())return
        val id=t.getString("id");val task=JSONObject(t.toString());posterPending.add(key)
        posterExecutor.execute {
            try {
                val d=task.getJSONObject("drama");val fallback=d.optString("coverReferer").ifBlank{d.optString("referer")}
                fun fetch(v:Any?):Pair<String,ByteArray>?=runCatching {
                    val raw=when(v){is String->v;is JSONObject->v.optString("url").ifBlank{v.optString("address")};else->""}
                    require(raw.isNotBlank())
                    val ref=(v as? JSONObject)?.optString("referer")?.ifBlank{fallback}?:fallback
                    val max=8L*1024*1024
                    val bytes=if(raw.startsWith("data:image/",true)&&raw.substringBefore(',').endsWith(";base64",true)){
                        val payload=raw.substringAfter(',');require(payload.length<=max*2);java.util.Base64.getDecoder().decode(payload)
                    }else{
                        val url=if(raw.startsWith("//"))"https:$raw" else if(raw.startsWith("https://")||raw.startsWith("http://"))raw else URI(ref).resolve(raw).toString()
                        val uri=URI(url);require(uri.scheme in listOf("http","https")&&uri.host!=null&&uri.userInfo==null)
                        val r=Http.request("GET",url,if(ref.startsWith("http"))mapOf("Referer" to ref)else emptyMap(),null,12000,true,max)
                        require(r.status in 200..299);r.body
                    }
                    require(bytes.size.toLong()<=max);val ext=LanCachePolicy.imageExt(bytes)?:error("非图片响应");ext to bytes
                }.getOrNull()
                val result=listOf("cover","coverUrl","poster","pic").asSequence().mapNotNull{fetch(d.opt(it))}.firstOrNull()?:fetch(lanCover(task))
                if(result!=null)synchronized(this){
                    if(!closed&&!migrationActive()&&tasks[id]?.optString("status")=="completed"&&posterFile(id)==null){
                        val dir=taskFolder(id);if(dir.isDirectory){val dest=File(dir,"cover.${result.first}");try{dest.writeBytes(result.second)}catch(e:Throwable){dest.delete();throw e}}
                    }
                }
            }catch(_:Throwable){}finally{synchronized(this){posterPending.remove(key);posterRetryAt[key]=System.currentTimeMillis()+300000;while(posterRetryAt.size>4096)posterRetryAt.remove(posterRetryAt.keys.first())}}
        }
    }
    @Synchronized fun merge(p:JSONObject):JSONObject {
        val ids=p.getJSONArray("ids");val chosen=(0 until ids.length()).map{ids.getString(it)}.distinct()
        require(chosen.size>=2){"至少选择两集"}
        val entries=chosen.map{id->tasks[id]?.takeIf{it.optString("status")=="completed"&&!migrating(id)}?:error("只能合并已完成且未迁移的缓存")}
        val first=entries.first();val title=p.optString("title").trim().take(200).ifBlank{first.getJSONObject("drama").optString("title","影视合集")}
        val collection=UUID.randomUUID().toString();val before=entries.map{JSONObject(it.toString())}
        try{entries.forEachIndexed{i,t->t.put("collectionId",collection).put("collectionTitle",title).put("collectionOrder",i).put("collectionCoverId",first.getString("id"))};persist()}
        catch(e:Throwable){before.forEach{tasks[it.getString("id")]=it};throw e}
        return JSONObject().put("id",collection).put("count",entries.size)
    }
    @Synchronized fun list():JSONArray {
        val visible=tasks.values.filter { DownloadTaskPolicy.blocksDuplicate(it.optString("status")) }
        val covers=HashMap<String,String>();val completed=visible.filter{it.optString("status")=="completed"}.groupBy(::posterKey)
        for((key,group) in completed){
            for(t in group){val id=t.optString("id");val f=posterFile(id);if(f!=null){covers[key]=proxy.cacheUrl(id,f.name);break}}
            if(key !in covers)queuePoster(group.first(),key)
        }
        return JSONArray(visible.map { t ->
            val copy=JSONObject(t.toString());val id=t.optString("id")
            copy.put("storageRoot",taskRoot(t).absolutePath)
            copy.put("partialPlayable",t.optString("type")=="hls" && File(taskFolder(id),"partial.m3u8").isFile)
            copy.optJSONObject("drama")?.remove("localCover")
            covers[posterKey(t)]?.let{copy.optJSONObject("drama")?.put("localCover",it)}
            val cid=t.optString("collectionId")
            if(cid.isNotBlank()){
                val first=visible.firstOrNull{it.optString("id")==t.optString("collectionCoverId")}?:visible.filter{it.optString("collectionId")==cid}.minByOrNull{it.optInt("collectionOrder")}
                if(first!=null){val d=JSONObject(first.getJSONObject("drama").toString());d.remove("localCover");covers[posterKey(first)]?.let{d.put("localCover",it)};d.put("title",t.optString("collectionTitle"));copy.put("collectionDrama",d).put("collectionSource",first.optString("source"))}
            }
            copy
        })
    }
    internal data class LanEntry(val metadata:JSONObject,val directory:File)
    @Synchronized internal fun lanSnapshot(ids:List<String>):List<LanEntry>{
        require(ids.isNotEmpty()&&ids.size<=5000&&ids.distinct().size==ids.size){"请选择有效的已完成剧集（最多 5000 集）"}
        return ids.map{id->val t=tasks[id]?:error("缓存已不存在");require(t.optString("status")=="completed"){"只支持传输已完成缓存"}
            val d=taskFolder(id);require(outputFile(id,t.optString("type")).isFile){"缓存文件不存在"}
            val m=JSONObject(t.toString());m.optJSONObject("drama")?.remove("localCover");m.optJSONObject("chapter")?.remove("offlineCacheId");m.optJSONObject("chapter")?.remove("cachePreferredLine")
            m.remove("partialPlayable");m.remove("storageRoot");LanEntry(m,d)
        }
    }
    internal fun lanCover(task:JSONObject):Any?=runCatching{
        val d=task.getJSONObject("drama");val source=task.getString("source");val id=d.optString("sourceId").ifBlank{d.optString("id").substringAfter(':')}
        runtime.callResult(source,"coverAddress",JSONArray().put(d).put(id))
    }.getOrNull()
    /** Receive entire staged bundle before publishing records. Never overwrite existing task keys. */
    @Synchronized internal fun lanImport(entries:List<LanEntry>):Int{
        require(entries.isNotEmpty()&&entries.size<=5000)
        val seen=HashSet<String>();val prepared=entries.map{e->
            val t=JSONObject(e.metadata.toString());val type=t.getString("type");val key=t.getString("key")
            require(key.isNotBlank()&&key.length<=16384&&seen.add(key)){"缓存合集存在重复剧集"}
            require(tasks.values.none{DownloadTaskPolicy.blocksDuplicate(it.optString("status"))&&it.optString("key")==key}){"接收端已存在相同剧集，请取消选择或先清理重复项"}
            require(t.optString("source").isNotBlank()&&t.optJSONObject("drama")!=null&&t.optJSONObject("chapter")!=null){"剧集信息不完整"}
            val size=LanCachePolicy.validate(type,e.directory);val id=UUID.randomUUID().toString()
            t.optJSONObject("drama")?.remove("localCover");t.optJSONObject("chapter")?.remove("offlineCacheId");t.optJSONObject("chapter")?.remove("cachePreferredLine")
            t.put("storageRoot",destination.absolutePath).put("id",id).put("status","completed").put("bytes",size).put("total",size).put("totalEstimated",false).put("progress",100).put("speed",0);t.remove("error");t.remove("partialPlayable")
            Triple(id,t,e.directory)
        }
        val published=ArrayList<String>()
        try {
            require(destination.isDirectory){"下载目录不可用，请重新连接磁盘"}
            for((id,t,dir) in prepared){
                DownloadDirectory.publish(dir,File(taskRoot(t),id))
                published.add(id);tasks[id]=t
            };persist()
        } catch(e:Throwable){published.forEach{taskFolder(it).deleteRecursively();tasks.remove(it)};runCatching{persist()};throw e}
        return published.size
    }
    @Synchronized internal fun lanRemoveSent(ids:List<String>){
        val completed=ids.filter{tasks[it]?.optString("status")=="completed"};action(JSONObject().put("action","delete").put("ids",JSONArray(completed)))
    }
    @Synchronized fun hasActive():Boolean=tasks.values.any{it.optString("status") in listOf("queued","downloading")}
    @Synchronized fun pauseActive(){action(JSONObject().put("action","pause"))}
    @Synchronized fun add(p:JSONObject):JSONObject {
        val drama=p.optJSONObject("drama")?:error("缺少影视信息")
        val chapters=p.optJSONArray("chapters")?:error("缺少剧集")
        val source=p.getString("source")
        val added=JSONArray()
        val cid=p.optString("collectionId")
        val members=if(cid.isBlank()) emptyList() else tasks.values.filter{it.optString("collectionId")==cid&&it.optString("status")!="deleted"}
        val collection=members.firstOrNull{it.optString("source")==source && it.optJSONObject("drama")?.optString("id")==drama.optString("id")}
        require(cid.isBlank()||collection!=null){"原始影视不属于该合集"}
        var collectionOrder=(members.maxOfOrNull{it.optInt("collectionOrder")}?:-1)+1
        for(i in 0 until minOf(chapters.length(),500)) {
            val chapter=chapters.optJSONObject(i)?:continue
            val key=source+"|"+drama.optString("id").ifBlank{drama.optString("title")}+"|"+chapter.optString("id").ifBlank{chapter.optString("title").ifBlank{(i+1).toString()}}
            val existing=tasks.values.firstOrNull { DownloadTaskPolicy.blocksDuplicate(it.optString("status")) && it.optString("key")==key }
            if(existing!=null) {
                val oldId=existing.optString("id");val status=existing.optString("status")
                if(!migrating(oldId) && (status=="error" || status=="paused" || (status=="completed"&&!outputFile(oldId,existing.optString("type")).isFile))) {
                    existing.put("status","queued").put("speed",0).remove("error");added.put(oldId)
                }
                continue
            }
            require(destination.isDirectory){"下载目录不可用，请重新连接磁盘或更改下载位置"}
            val id=UUID.randomUUID().toString()
            val t=JSONObject().put("storageRoot",destination.absolutePath).put("id",id).put("key",key).put("source",source).put("drama",drama).put("chapter",chapter)
                .put("index",chapter.optInt("currentEpisode",i+1)).put("status","queued").put("bytes",0).put("total",0).put("speed",0).put("progress",0)
            collection?.let{t.put("collectionId",cid).put("collectionTitle",it.optString("collectionTitle")).put("collectionCoverId",it.optString("collectionCoverId")).put("collectionOrder",collectionOrder++)}
            tasks[id]=t;added.put(id)
        }
        persist();pump();return JSONObject().put("added",added.length())
    }
    @Synchronized fun action(p:JSONObject):Boolean {
        val ids=p.optJSONArray("ids")?.let{a->(0 until a.length()).map{a.optString(it)}}?:tasks.keys.toList()
        require(ids.none{migrating(it)&&p.optString("action")=="delete"}){"迁移期间无法删除相关缓存，请先结束迁移"}
        for(id in ids) { val t=tasks[id]?:continue
            when(p.optString("action")) {
                "pause" -> if(t.optString("status") in listOf("queued","downloading")){t.put("status","paused").put("speed",0);calls[id]?.cancel()}
                "resume" -> if(t.optString("status") in listOf("paused","error")){t.put("status","queued").remove("error")}
                "delete" -> { t.put("status","deleted");calls[id]?.cancel();if(id !in running){taskFolder(id).deleteRecursively();tasks.remove(id)} }
            }
        }
        persist();pump();return true
    }
    @Synchronized fun play(id:String):JSONObject {
        val t=tasks[id]?:error("缓存不存在")
        val hls=t.optString("type")=="hls"
        require(taskRoot(t).isDirectory){"下载目录不可用，请重新连接磁盘"}
        val complete=t.optString("status")=="completed"
        require(complete || (t.optString("status")!="deleted" && hls && File(taskFolder(id),"partial.m3u8").isFile)){"尚无完整可播放分片；MP4 需缓存完成"}
        require(!complete || outputFile(id,t.optString("type")).isFile){"缓存文件不存在，请重新下载"}
        return JSONObject().put("url",proxy.cacheUrl(id,if(!complete)"partial.m3u8" else if(hls)"index.m3u8" else "media.mp4")).put("hls",hls).put("partial",!complete)
    }
    @Synchronized fun pump(){
        if(closed)return
        val limit=store.settings().optInt("downloadThreads",2).coerceIn(1,8)
        for(t in tasks.values.toList()) {
            if(running.size>=limit)break
            val id=t.optString("id")
            if(t.optString("status")!="queued"||id in running)continue
            running.add(id);t.put("status","downloading");persist()
            executor.execute { runTask(id,JSONObject(t.toString())) }
        }
    }
    @Synchronized private fun active(id:String)=!closed&&tasks[id]?.optString("status")=="downloading"
    private fun check(id:String){if(!active(id))throw InterruptedException("已暂停")}
    @Synchronized private fun update(id:String, fields:JSONObject){
        val t=tasks[id]?:return
        if(t.optString("status")!="downloading")return
        for(k in fields.keys())t.put(k,fields.opt(k))
        // Keep live counters in memory; durable task state/type changes still flush immediately.
        // Rewriting the entire library for every 750ms progress tick blocks local range opens.
        if(fields.has("status")||fields.has("type")||System.nanoTime()-lastPersistNanos>=3_000_000_000L)persist()
    }
    private fun open(id:String,url:String,extra:Map<String,String> = emptyMap()):Response {
        check(id);val b=Request.Builder().url(url).header("Accept-Encoding","identity")
        extra.forEach{(k,v)->b.header(k,v)}
        val c=client.newCall(b.build());synchronized(this){check(id);calls[id]=c};return c.execute()
    }
    private fun resolve(t:JSONObject):JSONObject {
        val d=t.getJSONObject("drama");val c=JSONObject(t.getJSONObject("chapter").toString());val preferred=c.optJSONObject("cachePreferredLine");c.remove("cachePreferredLine");val source=t.getString("source")
        val task=JSONObject().put("source",source).put("dramaId",d.optString("id")).put("dramaTitle",d.optString("title",d.optString("name")))
            .put("chapter",c).put("index",c.optInt("currentEpisode",t.optInt("index",1))).put("downloadQuality",0)
        val base=runtime.callResult(source,"resolveMedia",JSONArray().put(task)) as? JSONObject?:error("解析未返回媒体")
        val raw=base.optJSONArray("variants")?.let { a -> (0 until a.length()).mapNotNull { i -> when(val v=a.opt(i)){is JSONObject->v;is String->JSONObject().put("url",v);else->null} } } ?: emptyList()
        val candidates=raw.map { variant ->
            val m=JSONObject(base.toString());val previous=base.optString("url");val next=variant.optString("url",previous)
            val sameOrigin=runCatching{val a=URI(previous);val b=URI(next);a.scheme==b.scheme&&a.host==b.host&&a.port==b.port&&a.host!=null}.getOrDefault(false)
            if(!sameOrigin)for(k in listOf("headers","cookie","credentials","cencKey","hlsKey"))m.remove(k)
            if(next!=previous)m.remove("playlist")
            for(k in variant.keys())m.put(k,variant.opt(k));m
        }.plus(base).filter { it.optString("url").isNotBlank() }.distinctBy { it.optString("url") }
            .sortedWith(compareByDescending<JSONObject>{ preferred!=null && it.optString("name")==preferred.optString("name") && it.optString("quality")==preferred.optString("quality") }.thenByDescending{it.optInt("quality",0)})
        var lastError="没有可用的下载线路"
        for(m in candidates){
            try{return prepareCandidate(m,c)}catch(e:Exception){lastError=e.message?:"线路解析失败"}
        }
        error(lastError)
    }
    private fun prepareCandidate(m:JSONObject,c:JSONObject):JSONObject {
        require(listOf("cencKey","hlsKey").none { !m.isNull(it) && m.optString(it).isNotBlank() }){"此缓存暂不支持专用媒体密钥"}
        val cdt=m.optJSONObject("credentials")?:JSONObject();val headers=HashMap<String,String>()
        m.optJSONObject("headers")?.let{h->for(k in h.keys())headers[k]=h.optString(k)}
        for((key,header) in listOf("userAgent" to "User-Agent","cookie" to "Cookie","origin" to "Origin")) cdt.optString(key,m.optString(key)).takeIf{it.isNotBlank()}?.let{headers[header]=it}
        require(cdt.optLong("expiresMs",0).let{it<=0 || it>System.currentTimeMillis()}){"媒体认证已过期，请重新解析"}
        val u=m.optString("url").let{if(it.startsWith("//"))"https:$it" else it}
        val referer=cdt.optString("referer",m.optString("referer",c.optString("referer")))
        return proxy.prepare(u,referer,headers,m.optString("playlist").takeIf{it.isNotBlank()},m.optBoolean("hls")||m.optString("type").contains("hls",true)||m.optString("type").contains("mpegurl",true)||m.optString("mimeType").contains("mpegurl",true)||u.substringBefore('?').endsWith(".hls",true))
    }
    private fun runTask(id:String,t:JSONObject){
        try{
            check(id);val m=resolve(t);check(id)
            val type=if(m.optBoolean("hls"))"hls" else "mp4"
            update(id,JSONObject().put("type",type))
            if(type=="hls")hls(id,m.getString("url")) else try{mp4(id,m.getString("url"))}catch(_:PlaylistDetected){update(id,JSONObject().put("type","hls"));hls(id,m.getString("url"))}
            update(id,JSONObject().put("status","completed").put("progress",100).put("speed",0))
        }catch(e:Throwable){if(active(id))update(id,JSONObject().put("status","error").put("error",e.message?:"下载失败").put("speed",0))}
        finally{calls.remove(id);synchronized(this){running.remove(id);if(tasks[id]?.optString("status")=="deleted"){taskFolder(id).deleteRecursively();tasks.remove(id)};persist();pump()}}
    }
    private class PlaylistDetected:RuntimeException()
    private fun mp4(id:String,url:String){
        val dir=folder(id);val f=File(dir,"media.mp4");val validator=File(dir,"validator.txt")
        var offset=f.length();val prev=validator.takeIf{it.isFile}?.readText().orEmpty()
        // Only append when the origin supplies a stable representation validator and a matching range.
        if(offset>0&&prev.isBlank()){f.delete();offset=0}
        val headers=if(offset>0)mapOf("Range" to "bytes=$offset-","If-Range" to prev)else emptyMap()
        open(id,url,headers).use { r ->
            require(r.isSuccessful){"下载 HTTP ${r.code}"};val b=r.body?:error("响应为空")
            val mime=r.header("Content-Type").orEmpty();if(mime.contains("mpegurl",true)||r.peekBody(32).string().removePrefix("\uFEFF").trimStart().startsWith("#EXTM3U")){if(offset==0L)throw PlaylistDetected();error("媒体类型已变化，请删除任务后重试")}
            require(!mime.contains("text/html",true)){"下载地址返回网页，请检查登录或线路"}
            val current=r.header("ETag")?.takeUnless{it.startsWith("W/")}?:r.header("Last-Modified").orEmpty()
            if(offset>0&&r.code==206){require(r.header("Content-Range").orEmpty().startsWith("bytes $offset-")&&current==prev){"续传文件已变化，请删除任务后重试"}}
            else {offset=0;f.delete()}
            validator.writeText(current)
            val total=if(r.code==206)r.header("Content-Range").orEmpty().substringAfterLast('/').toLongOrNull()?:0L else b.contentLength().coerceAtLeast(0)
            update(id,stats(offset,total,0).put("totalEstimated",false));var written=offset;var stamp=System.nanoTime();var last=written
            RandomAccessFile(f,"rw").use{out->out.seek(offset);b.byteStream().use{input->val buf=ByteArray(64*1024);while(true){check(id);val n=input.read(buf);if(n<0)break;out.write(buf,0,n);written+=n;val now=System.nanoTime();if(now-stamp>750_000_000){update(id,stats(written,total,((written-last)*1e9/(now-stamp)).toLong()));stamp=now;last=written}}};out.fd.sync()}
            require(total==0L||written==total){"文件下载未完整"};require(written>0){"空媒体文件"};update(id,stats(written,if(total>0)total else written,0))
        }
    }
    private fun stats(bytes:Long,total:Long,speed:Long)=JSONObject().put("bytes",bytes).put("total",total).put("speed",speed).put("progress",if(total>0) (bytes*100.0/total).coerceIn(0.0,100.0) else 0.0)
    private fun text(id:String,url:String):String=open(id,url).use{r->require(r.isSuccessful){"播放列表 HTTP ${r.code}"};val b=r.body?:error("播放列表为空");require(b.contentLength()<=4*1024*1024){"播放列表过大"};val bytes=b.byteStream().use{input->val out=java.io.ByteArrayOutputStream();val buf=ByteArray(8192);while(true){val n=input.read(buf);if(n<0)break;require(out.size()+n<=4*1024*1024){"播放列表过大"};out.write(buf,0,n)};out.toByteArray()};String(bytes,Charsets.UTF_8)}
    private fun hls(id:String,initial:String){
        var url=initial;var list=text(id,url).removePrefix("\uFEFF");var bandwidth=0L
        var depth=0
        while(list.contains("#EXT-X-STREAM-INF:")){
            require(++depth<=5){"HLS 主列表嵌套过深"}
            val variant=HlsCachePlan.variants(url,list).firstOrNull()?:error("没有可独立播放的 HLS 线路（分离音轨暂不支持）")
            bandwidth=variant.bandwidth;url=variant.url;list=text(id,url)
        }
        val plan=HlsCachePlan.parse(url,list);val dir=folder(id);val fingerprint=File(dir,"playlist-id.txt")
        fun upstream(u:String):String {val q=URI(u).rawQuery.orEmpty();val e=q.split('&').firstOrNull{it.startsWith("u=")}?.substringAfter('=');return e?.let{runCatching{String(java.util.Base64.getUrlDecoder().decode(it),Charsets.UTF_8)}.getOrNull()}?:u}
        val identity=plan.parts.joinToString("\n"){"${upstream(it.url)}|${it.start}|${it.length}|${it.seconds}|${it.name}"}+"\n"+plan.lines.joinToString("\n")
        val hash=MessageDigest.getInstance("SHA-256").digest(identity.toByteArray()).joinToString(""){"%02x".format(it)}
        if(!fingerprint.exists()||fingerprint.readText()!=hash){dir.listFiles()?.filter{it.name.startsWith("part-")||it.name=="index.m3u8"||it.name=="partial.m3u8"}?.forEach{it.delete()}}
        fingerprint.writeText(hash)
        val duration=plan.parts.sumOf{it.seconds};val fixed=plan.parts.all{it.length!=null}
        var bytes=plan.parts.sumOf{p->File(dir,p.name).takeIf{it.isFile}?.length()?:0L};var doneSeconds=0.0;var measured=0L;var lastTime=System.nanoTime();var lastBytes=bytes
        fun report(index:Int,partial:Long=0L){
            val total=when {fixed->plan.parts.sumOf{it.length?:0L};doneSeconds>0->(measured/doneSeconds*duration).toLong().coerceAtLeast(bytes+partial);bandwidth>0&&duration>0->(bandwidth/8.0*duration).toLong().coerceAtLeast(bytes+partial);else->0L}
            val now=System.nanoTime();val speed=((bytes+partial-lastBytes)*1e9/(now-lastTime).coerceAtLeast(1)).toLong().coerceAtLeast(0)
            update(id,stats(bytes+partial,total,speed).put("totalEstimated",!fixed&&total>0).put("progress",index*100.0/plan.parts.size));lastTime=now;lastBytes=bytes+partial
        }
        fun publishPartial(){
            val sizes=plan.parts.associate { it.name to it.length }
            val lines=HlsPartialPlaylist.prefix(plan.lines){name->val f=File(dir,name);f.isFile&&f.length()>0&&(sizes[name]==null||f.length()==sizes[name])}
            if(lines==null)return
            val target=File(dir,"partial.m3u8");val tmp=File(dir,"partial.m3u8.tmp");tmp.writeText(lines)
            try{java.nio.file.Files.move(tmp.toPath(),target.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING,java.nio.file.StandardCopyOption.ATOMIC_MOVE)}catch(_:java.nio.file.AtomicMoveNotSupportedException){java.nio.file.Files.move(tmp.toPath(),target.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING)}
        }
        report(0)
        publishPartial()
        plan.parts.forEachIndexed{index,p->
            check(id);val f=File(dir,p.name)
            if(!f.isFile||f.length()==0L||(p.length!=null&&f.length()!=p.length)){
                if(f.isFile){bytes-=f.length();f.delete()}
                val tmp=File(dir,p.name+".tmp");val extra=if(p.start!=null&&p.length!=null)mapOf("Range" to "bytes=${p.start}-${p.start+p.length-1}")else emptyMap()
                var attempt=0
                while(true){try{
                    open(id,p.url,extra).use{r->
                        require(r.isSuccessful){"分片 ${index+1} HTTP ${r.code}"};val body=r.body?:error("分片为空")
                        require(!r.header("Content-Type").orEmpty().contains("text/html",true)){"分片返回网页，请检查线路或登录"}
                        if(p.start!=null&&p.length!=null)require(r.code==206&&r.header("Content-Range").orEmpty().startsWith("bytes ${p.start}-${p.start+p.length-1}/")){"服务器未返回正确的分片范围"}
                        var count=0L;tmp.outputStream().use{o->body.byteStream().use{input->val buf=ByteArray(65536);while(true){check(id);val n=input.read(buf);if(n<0)break;o.write(buf,0,n);count+=n;if(System.nanoTime()-lastTime>750_000_000)report(index,count)}};o.fd.sync()}
                        require(count>0&&(body.contentLength()<0||count==body.contentLength())&&(p.length==null||count==p.length)){"分片未完整"}
                        require(tmp.renameTo(f)){"分片写入失败"}
                    };break
                }catch(e:Exception){tmp.delete();check(id);if(++attempt>=3)throw e;Thread.sleep(300L*attempt)}}
                bytes+=f.length()
            }
            if(p.seconds>0){doneSeconds+=p.seconds;measured+=f.length()};report(index+1);publishPartial()
        }
        val tmp=File(dir,"index.m3u8.tmp");tmp.writeText(plan.lines.joinToString("\n"));val output=File(dir,"index.m3u8");output.delete();require(tmp.renameTo(output)){"缓存列表写入失败"};update(id,stats(bytes,bytes,0).put("totalEstimated",false))
    }
    @Synchronized fun close(){closed=true;migration?.control?.cancel();migrationExecutor.shutdownNow();posterExecutor.shutdownNow();calls.values.forEach{it.cancel()};executor.shutdownNow();persist()}
}

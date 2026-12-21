package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.io.*
import java.net.*
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** User-initiated, short-lived LAN transfer. Discovery is active only while the transfer UI is open; confirmed cache jobs may outlive it.
 * UDP is discovery only; native TCP carries encrypted frames (not a general HTTP/JS bridge).
 * No automatic acceptance; both users verify the same code before any media or viewing records leave the device. */
internal class LanTransfer(private val store:Store,private val downloads:DownloadCenter,platform:String,private val discoveryPort:Int=DISCOVERY_PORT,private val watchOnly:Boolean=false,private val watchProxy:ProxyServer?=null,private val moduleStore:ModuleStore?=null):AutoCloseable {
    companion object {const val DISCOVERY_PORT=39452;private const val MAX_CACHE=1024L*1024*1024*1024;private const val MAX_COVER=8L*1024*1024;private const val MAGIC="YouMu-LAN-2"}
    private val magic=if(watchOnly) "YouMu-WATCH-1" else MAGIC
    private val deviceId=UUID.randomUUID().toString();private val deviceName="优幕 · ${if(platform=="android")"Android" else "Windows"} · ${deviceId.take(4)}"
    private data class Peer(val id:String,val name:String,val address:InetAddress,val port:Int,val time:Long)
    private val peers=ConcurrentHashMap<String,Peer>()
    @Volatile private var server:ServerSocket?=null;@Volatile private var udp:DatagramSocket?=null
    private class Job(val socket:Socket,val direction:String){
        val id=UUID.randomUUID().toString();val decision=CompletableFuture<Boolean>();@Volatile var replace=false;@Volatile var cancelled=false;@Volatile var finished=false;@Volatile var deleted=false
        var watchRelay:CastRelay?=null;var watchShared:JSONObject?=null;var watchRemote:JSONObject?=null
        @Synchronized fun closeWatchRelay(){watchRelay?.close();watchRelay=null;watchShared=null}
        val watchOut=java.util.concurrent.LinkedBlockingQueue<String>(128);val watchIn=java.util.concurrent.LinkedBlockingQueue<String>(128);val flow=LanFlow();private val meter=PlaybackMeter();private val meterId=meter.open()
        @Synchronized fun progress(n:Long,total:Long){meter.add(meterId,n.toInt());set("received" to total)}
        fun snapshot():JSONObject=JSONObject(state.toString()).put("paused",state.optString("phase")=="transfer"&&flow.paused).put("remotePaused",state.optString("phase")=="transfer"&&flow.remotePaused).put("speed",if(flow.paused||flow.remotePaused||state.optString("phase")!="transfer")0L else meter.rate(meterId)?:0L).put("finished",finished)
        @Volatile var state=JSONObject().put("phase","connecting").put("direction",direction).put("session",id)
        @Synchronized fun set(vararg items:Pair<String,Any>){val copy=JSONObject(state.toString());items.forEach{copy.put(it.first,it.second)};state=copy}
    }
    @Volatile private var job:Job?=null
    private val records=LinkedHashMap<String,Job>()
    init {if(!watchOnly){store.file("lan-send").deleteRecursively();store.file("lan-receive").deleteRecursively()}}
    private fun local(a:InetAddress)=a is Inet4Address&&(a.isSiteLocalAddress||a.isLinkLocalAddress)&&!a.isLoopbackAddress
    private fun thread(name:String,block:()->Unit)=Thread(block,name).apply{isDaemon=true;start()}
    @Synchronized fun start():JSONObject {
        if(server?.isClosed==false)return status()
        val s=ServerSocket().apply{reuseAddress=true;bind(InetSocketAddress("0.0.0.0",0),8)}
        val u=DatagramSocket(null)
        try{
            u.reuseAddress=false;u.broadcast=true;u.bind(InetSocketAddress(discoveryPort));server=s;udp=u
            thread("youmu-lan-discover") {val buf=ByteArray(4096);while(!u.isClosed){try{
                val p=DatagramPacket(buf,buf.size);u.receive(p);if(!local(p.address))continue
                val q=JSONObject(String(p.data,p.offset,p.length,Charsets.UTF_8));if(q.optString("magic")!=magic||q.optString("op")!="find"||q.optString("id")==deviceId)continue
                val response=JSONObject().put("magic",magic).put("op","device").put("id",deviceId).put("name",deviceName).put("port",s.localPort).toString().toByteArray()
                u.send(DatagramPacket(response,response.size,p.address,p.port))
            }catch(_:Exception){if(u.isClosed)break}}}
            thread("youmu-lan-accept") {while(!s.isClosed){try{val socket=s.accept();if(!local(socket.inetAddress)){socket.close();continue};val j=claim(socket,"receive");if(j==null){socket.close();continue};thread("youmu-lan-receive"){run(j){receive(j)}}}catch(_:Exception){if(s.isClosed)break}}}
        }catch(e:Throwable){u.close();s.close();throw e}
        return status()
    }
    @Synchronized private fun claim(socket:Socket,direction:String):Job?{
        if(server?.isClosed!=false||job?.finished==false)return null
        return Job(socket,direction).also{j->job=j;records[j.id]=j;while(records.size>100){records.remove(records.keys.first())}}
    }
    @Synchronized fun status():JSONObject=(job?.let{if(!it.deleted)it.snapshot()else if(!it.finished)JSONObject().put("phase","stopping").put("finished",false)else null}?:JSONObject().put("phase","idle")).put("listening",server?.isClosed==false).put("deviceName",deviceName).put("addresses",JSONArray(addresses())).put("tasks",JSONArray(records.values.filter{!it.deleted}.map{it.snapshot()}))
    private fun addresses():List<String> = runCatching{java.util.Collections.list(NetworkInterface.getNetworkInterfaces()).filter{it.isUp&&!it.isLoopback}.flatMap{java.util.Collections.list(it.inetAddresses)}.filter{local(it)}.mapNotNull{it.hostAddress}.distinct()}.getOrDefault(emptyList())
    fun discover(ip:String="",targetPort:Int=discoveryPort):JSONArray{
        start();val targets=LinkedHashSet<InetAddress>();if(ip.isNotBlank()){
            require(ip.matches(Regex("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))){"请输入设备的 IPv4 地址"};val a=InetAddress.getByName(ip);require(local(a)){"仅支持局域网 IP"};targets.add(a)
        }else{targets.add(InetAddress.getByName("255.255.255.255"));runCatching{java.util.Collections.list(NetworkInterface.getNetworkInterfaces()).filter{it.isUp&&!it.isLoopback}.flatMap{it.interfaceAddresses}.mapNotNull{it.broadcast}.forEach{targets.add(it)}}}
        val now=System.currentTimeMillis();peers.entries.removeIf{now-it.value.time>30_000}
        DatagramSocket().use{d->d.broadcast=true;d.soTimeout=250
            val q=JSONObject().put("magic",magic).put("op","find").put("id",deviceId).toString().toByteArray()
            repeat(2){targets.forEach{a->runCatching{d.send(DatagramPacket(q,q.size,a,targetPort))}};val until=System.nanoTime()+750_000_000L;while(System.nanoTime()<until){try{
                val p=DatagramPacket(ByteArray(4096),4096);d.receive(p);if(!local(p.address))continue
                val r=JSONObject(String(p.data,p.offset,p.length,Charsets.UTF_8));val id=r.optString("id");val port=r.optInt("port")
                if(r.optString("magic")==magic&&r.optString("op")=="device"&&id!=deviceId&&id.length==36&&port in 1024..65535)peers[id]=Peer(id,r.optString("name").take(80),p.address,port,System.currentTimeMillis())
            }catch(_:SocketTimeoutException){}catch(_:Exception){}}}
        }
        return JSONArray(peers.values.filter{System.currentTimeMillis()-it.time<30_000}.sortedBy{it.name}.map{JSONObject().put("id",it.id).put("name",it.name).put("address",it.address.hostAddress)})
    }
    fun send(p:JSONObject):JSONObject{
        start();val peer=peers[p.getString("peer")]?.takeIf{System.currentTimeMillis()-it.time<30_000}?:error("请重新搜索设备")
        val kind=p.getString("kind");require(if(watchOnly)kind=="watch" else kind in listOf("viewing","cache","layout","modules","liveSources"));val migrate=kind=="cache"&&p.optBoolean("migrate")
        val ids=p.optJSONArray("ids")?.let{a->(0 until a.length()).map{a.getString(it)}}?:emptyList()
        val entries=if(kind=="cache")downloads.lanSnapshot(ids)else emptyList()
        val data=when(kind){"viewing"->store.exportViewingData().toString().toByteArray(Charsets.UTF_8);"layout"->store.exportLayout().toString().toByteArray(Charsets.UTF_8);"modules"->requireNotNull(moduleStore).exportZip(ids);"liveSources"->LiveSourceData(store).export(ids.toSet()).toString().toByteArray(Charsets.UTF_8);else->ByteArray(0)}
        require(data.size<=(if(kind=="modules")ModuleStore.MAX_BUNDLE else AppTransfer.MAX_BACKUP)){"传输数据超过大小限制"}
        val socket=Socket();val j=claim(socket,"send")?:run{socket.close();error("已有传输正在进行")};j.set("peer" to peer.name,"kind" to kind,"migrate" to migrate)
        thread("youmu-lan-send"){run(j){socket.connect(InetSocketAddress(peer.address,peer.port),5000);if(kind=="watch")watchSend(j)else transmit(j,kind,entries,data,ids,migrate)}}
        return status()
    }
    fun confirm(p:JSONObject):Boolean{
        val j=job?:error("没有待确认的连接");require(j.id==p.getString("session")&&j.state.optString("phase")=="verify"){"连接已失效"}
        j.replace=p.optBoolean("replace");j.decision.complete(p.optBoolean("accept"));return true
    }
    private fun cancelJob(j:Job){if(j.finished||j.state.optString("phase") in listOf("done","error","cancelled"))return;j.cancelled=true;j.closeWatchRelay();j.flow.cancel();j.decision.complete(false);runCatching{j.socket.close()}}
    @Synchronized fun cancel(){job?.let{cancelJob(it)}}
    @Synchronized fun action(p:JSONObject):JSONObject {
        val all=p.optBoolean("all");val action=p.getString("action")
        require(action in listOf("pause","resume","stop","delete")){"未知传输操作"}
        val target=if(all)records.values.filter{it.state.optString("kind")=="cache"}else listOf(records[p.optString("session")]?:error("传输任务不存在"))
        for(j in target){when(action){
            "pause","resume" -> if(!j.finished&&j.state.optString("phase")=="transfer")j.flow.pause(action=="pause")
            "stop" -> cancelJob(j)
            "delete" -> {cancelJob(j);j.deleted=true;records.remove(j.id);if(job===j&&j.finished)job=null}
        }}
        return status()
    }
    @Synchronized fun detach(keepCache:Boolean){
        val j=job
        if(!keepCache || (j!=null && (j.state.optString("kind")!="cache" || !j.decision.isDone || j.decision.getNow(false)!=true))) cancel()
        // Closing the listening sockets does not close a connected TCP job.
        runCatching{server?.close()};runCatching{udp?.close()};server=null;udp=null;peers.clear()
    }
    @Synchronized fun cacheActive():Boolean=job?.let{!it.finished&&!it.cancelled&&it.state.optString("kind")=="cache"}==true
    @Synchronized override fun close(){detach(false)}
    private fun run(j:Job,fn:()->Unit){try{j.socket.use{it.soTimeout=120000;it.tcpNoDelay=true;fn()}}catch(e:Throwable){j.set("phase" to if(j.cancelled)"cancelled" else "error","message" to if(j.cancelled)"已停止；未确认迁移的原始文件不会删除" else (e.message?:"连接失败").take(400))}finally{j.finished=true;j.closeWatchRelay();synchronized(this){if(job===j&&j.deleted)job=null}}}
    private fun channel(j:Job,sender:Boolean)=LanWire.handshake(DataInputStream(BufferedInputStream(j.socket.getInputStream())),DataOutputStream(BufferedOutputStream(j.socket.getOutputStream())),sender)
    private fun approve(j:Job,c:LanWire.Channel){j.set("phase" to "verify","code" to c.code);val accepted=j.decision.get(115,TimeUnit.SECONDS);require(accepted&&!j.cancelled){"未确认配对"};j.set("phase" to "waiting")}
    private fun mediaFiles(e:DownloadCenter.LanEntry):List<File>{val files=e.directory.listFiles()?.filter{it.isFile&&LanCachePolicy.allowed(it.name)}?:error("缓存已被删除");require(files.isNotEmpty()&&files.size<=30004&&files.all{it.length()>0&&!java.nio.file.Files.isSymbolicLink(it.toPath())}){"缓存文件不完整"};return files}
    private fun cover(e:DownloadCenter.LanEntry,temp:File):File? {
        val d=e.metadata.getJSONObject("drama")
        fun fetch(raw:String,ref:String):File?=runCatching{
            val bytes=if(raw.startsWith("data:image/",true)&&raw.substringBefore(',').endsWith(";base64",true)){
                val payload=raw.substringAfter(',');require(payload.length<=MAX_COVER*2);java.util.Base64.getDecoder().decode(payload)
            }else{
                val url=if(raw.startsWith("//"))"https:$raw" else if(raw.startsWith("https://")||raw.startsWith("http://"))raw else URI(ref).resolve(raw).toString()
                val uri=URI(url);require(uri.scheme in listOf("http","https")&&uri.host!=null&&uri.userInfo==null)
                val r=Http.request("GET",url,if(ref.startsWith("http"))mapOf("Referer" to ref)else emptyMap(),null,12000,true,MAX_COVER)
                require(r.status in 200..299);r.body
            }
            require(bytes.size.toLong()<=MAX_COVER);val ext=LanCachePolicy.imageExt(bytes)?:error("非图片响应");File(temp,"cover.$ext").apply{writeBytes(bytes)}
        }.getOrNull()
        val fallback=d.optString("coverReferer").ifBlank{d.optString("referer")}
        for(key in listOf("cover","coverUrl","poster","pic")){
            val v=d.opt(key);val raw=when(v){is String->v;is JSONObject->v.optString("url").ifBlank{v.optString("address")};else->""}
            val ref=(v as? JSONObject)?.optString("referer")?.ifBlank{fallback}?:fallback
            if(raw.isNotBlank())fetch(raw,ref)?.let{return it}
        }
        val resolved=downloads.lanCover(e.metadata);return when(resolved){is String->fetch(resolved,fallback);is JSONObject->fetch(resolved.optString("url").ifBlank{resolved.optString("address")},resolved.optString("referer").ifBlank{fallback});else->null}
    }
    private fun transmit(j:Job,kind:String,entries:List<DownloadCenter.LanEntry>,data:ByteArray,ids:List<String>,migrate:Boolean){
        val files=entries.map{mediaFiles(it).toMutableList()};val initial=if(kind!="cache")data.size.toLong() else files.flatten().sumOf{it.length()};require(initial in 1..MAX_CACHE){"传输大小无效"}
        val c=channel(j,true);c.text(JSONObject().put("magic",magic).put("kind",kind).put("name",deviceName).put("count",entries.size).put("bytes",initial).put("migrate",migrate).toString())
        j.set("bytes" to initial,"count" to entries.size);approve(j,c);c.text("approved");require(c.text()=="approved"){"对方拒绝连接"};j.set("phase" to "preparing","received" to 0L)
        val temp=store.file("lan-send/${j.id}").apply{mkdirs()};var missing=0;var sent=0L
        try {
            // Resolve covers before announcing the final byte count. The receiver sees preparation heartbeats.
            if(kind=="cache")for(i in entries.indices){j.flow.check();c.text("prepare");val list=files[i];if(list.none{LanCachePolicy.coverName.matches(it.name)}){val dir=File(temp,i.toString()).apply{mkdirs()};val image=cover(entries[i],dir);if(image!=null)list.add(image)else missing++}}
            val total=if(kind!="cache")data.size.toLong()else files.flatten().sumOf{it.length()};require(total in 1..MAX_CACHE)
            c.text("ready:$total");j.set("phase" to "transfer","bytes" to total,"received" to 0L)
            fun progress(n:Long){j.flow.check();sent+=n;j.progress(n,sent)}
            if(kind!="cache")j.flow.send(c,data.inputStream(),data.size.toLong(),::progress) else for(i in entries.indices){
                j.flow.check();val e=entries[i];val list=files[i];c.text(e.metadata.toString());c.text(list.size.toString());for(f in list){j.flow.check();require(f.isFile&&f.length()>0);val length=f.length();c.text(JSONObject().put("name",f.name).put("size",length).toString());f.inputStream().use{j.flow.send(c,it,length,::progress)}};j.set("episodes" to (i+1))
            }
            require(sent==total){"文件大小已变化"};j.flow.check();j.set("phase" to "committing");c.text("finish");val ack=JSONObject(c.text());require(ack.optBoolean("ok")){ack.optString("error","接收端未确认保存")}
            // Serialize cancellation and deletion with task actions. Only a verified receiver ACK authorizes moving.
            synchronized(this){var moved=false;if(migrate&&!j.cancelled&&missing==0){downloads.lanRemoveSent(ids);moved=true};j.set("phase" to "done","received" to sent,"missingCovers" to missing,"message" to if(migrate&&!moved)"传输成功；部分封面未取得或操作已取消，保留发送端原文件" else if(moved)"接收端已确认保存，原缓存已提交删除" else "传输完成")}
        }finally{temp.deleteRecursively()}
    }
    // Watch rooms are isolated from backup transfer and use the same verified encrypted channel.
    fun watchPublish(p:JSONObject):Boolean {
        require(watchOnly);val j=job?:error("没有已连接的房间");require(j.state.optString("phase")=="connected"&&!j.finished&&!j.cancelled){"房间未连接"}
        val event=p.getJSONObject("event");require(event.optString("type") in listOf("route","player","setting","search","view","request")){"未知同步事件"}
        if(event.optString("type")=="player"){
            val player=event.getJSONObject("player");val id=player.optString("cacheId");player.remove("cacheId")
            synchronized(j){
                if(id.isNotBlank()){
                    require(watchProxy!=null){"当前宿主不支持缓存共享"}
                    if(j.watchShared?.optString("id")!=id){
                        val entry=downloads.lanSnapshot(listOf(id)).single();LanCachePolicy.validate(entry.metadata.optString("type"),entry.directory,true);val media=downloads.play(id);require(!media.optBoolean("partial"))
                        j.closeWatchRelay();val relay=CastRelay(watchProxy,j.socket.inetAddress)
                        try{j.watchShared=JSONObject().put("id",id).put("origin",deviceId).put("url",relay.publish(media.getString("url"))).put("hls",media.getBoolean("hls")).put("title",entry.metadata.optJSONObject("drama")?.optString("title")?.take(200).orEmpty()).put("chapterTitle",entry.metadata.optJSONObject("chapter")?.optString("title")?.take(150).orEmpty());j.watchRelay=relay}catch(e:Throwable){relay.close();throw e}
                    }
                    player.put("share",j.watchShared)
                }else if(player.has("share")){
                    require(sameWatchGrant(player.optJSONObject("share"),j.watchRemote)){"缓存共享授权已失效"}
                    player.put("share",j.watchRemote)
                }else j.closeWatchRelay()
            }
        }else if(event.optString("type")=="route")j.closeWatchRelay()
        val text=event.toString();require(text.toByteArray(Charsets.UTF_8).size<=16*1024){"同步消息过大"}
        require(j.watchOut.offer(text)){"同步消息队列已满"};return true
    }
    fun releaseMedia(){if(watchOnly)job?.closeWatchRelay()}
    private fun sameWatchGrant(a:JSONObject?,b:JSONObject?):Boolean=a!=null&&b!=null&&a.optString("url").isNotBlank()&&a.optString("url")==b.optString("url")&&a.optString("id")==b.optString("id")&&a.optString("origin")==b.optString("origin")
    private fun validWatchGrant(j:Job,s:JSONObject):Boolean=WatchMediaPolicy.valid(s.optString("url"),s.optString("id"),s.optString("origin"),j.socket.inetAddress.hostAddress)&&s.opt("hls") is Boolean
    fun watchMedia(p:JSONObject):JSONObject {
        require(watchOnly);val j=job?:error("没有已连接的房间");require(j.state.optString("phase")=="connected"&&!j.finished&&!j.cancelled){"房间未连接"}
        synchronized(j){val grant=j.watchRemote?:error("对方没有共享缓存");require(sameWatchGrant(p,grant)&&validWatchGrant(j,grant)){"缓存共享授权已失效"};val proxy=watchProxy?:error("当前宿主不支持缓存共享");val hls=grant.getBoolean("hls");return JSONObject().put("url",proxy.urlFor(grant.getString("url"),null,null,hls=hls)).put("hls",hls)}
    }
    private fun watchIncoming(j:Job,event:JSONObject):Boolean {
        if(event.optString("type")!="player")return true
        val player=event.optJSONObject("player")?:return false;player.remove("cacheId");val share=player.optJSONObject("share")
        synchronized(j){
            if(share==null){return !player.has("share")}
            if(share.optString("origin")==deviceId){if(!sameWatchGrant(share,j.watchShared))return false;player.remove("share");player.put("cacheId",share.getString("id"));return true}
            if(!validWatchGrant(j,share))return false
            j.watchRemote=JSONObject(share.toString());return true
        }
    }
    fun watchPoll():JSONObject {
        require(watchOnly);val j=job;val events=JSONArray();if(j!=null){repeat(64){val v=j.watchIn.poll()?:return@repeat;events.put(JSONObject(v))}}
        return status().put("events",events)
    }
    private fun watchSend(j:Job){
        val c=channel(j,true);c.text(JSONObject().put("magic",magic).put("kind","watch").put("name",deviceName).toString())
        approve(j,c);c.text("approved");require(c.text()=="approved"){"对方拒绝连接"};watchLoop(j,c)
    }
    private fun watchLoop(j:Job,c:LanWire.Channel){
        j.socket.soTimeout=20_000;j.set("phase" to "connected","message" to "已连接")
        val writer=thread("youmu-watch-writer") {try{while(!j.cancelled&&!j.finished&&!j.socket.isClosed){val msg=j.watchOut.poll(2,TimeUnit.SECONDS);c.text(msg?:"ping")}}catch(_:Throwable){runCatching{j.socket.close()}}}
        try{while(!j.cancelled&&!j.socket.isClosed){val msg=c.text();if(msg=="ping")continue;require(msg.toByteArray(Charsets.UTF_8).size<=16*1024);val event=JSONObject(msg);require(event.optString("type") in listOf("route","player","setting","search","view","request"));if(watchIncoming(j,event))require(j.watchIn.offer(event.toString())){"对方同步消息过多"}}}finally{writer.interrupt();runCatching{j.socket.close()}}
    }
    private fun receive(j:Job){
        val c=channel(j,false);val offer=JSONObject(c.text());require(offer.optString("magic")==magic)
        val kind=offer.getString("kind");if(watchOnly){require(kind=="watch");j.set("kind" to kind,"peer" to offer.optString("name").take(80));approve(j,c);require(c.text()=="approved");c.text("approved");watchLoop(j,c);return};val count=offer.optInt("count");val initial=offer.getLong("bytes");require(kind in listOf("viewing","cache","layout","modules","liveSources")&&initial>0&&if(kind!="cache")count==0&&initial<=(if(kind=="layout")1024L*1024 else if(kind=="modules")ModuleStore.MAX_BUNDLE.toLong() else AppTransfer.MAX_BACKUP.toLong()) else count in 1..5000&&initial<=MAX_CACHE){"传输类型或大小不受支持"}
        j.set("kind" to kind,"peer" to offer.optString("name").take(80),"bytes" to initial,"count" to count,"migrate" to offer.optBoolean("migrate"))
        approve(j,c);require(c.text()=="approved"){"发送方取消配对"};c.text("approved");j.set("phase" to "preparing","received" to 0L)
        var ready=c.text();var prep=0;while(ready=="prepare"){require(++prep<=count);ready=c.text()};require(ready.startsWith("ready:"));val total=ready.substringAfter(':').toLong();require(total>=initial&&total<=MAX_CACHE&&total-initial<=count*MAX_COVER){"传输大小不符"}
        j.set("phase" to "transfer","bytes" to total,"received" to 0L)
        var received=0L;fun progress(n:Long){j.flow.check();received+=n;require(received<=total){"实际大小超过声明"};j.progress(n,received)}
        val stage=if(kind=="cache") File(downloads.path(),".youmu-lan-${j.id}") else store.file("lan-receive/${j.id}");try{
            if(kind!="cache"){
                val output=ByteArrayOutputStream(total.toInt());j.flow.receive(c,output,total,::progress);require(c.text()=="finish")
                j.flow.check();j.set("phase" to "committing");when(kind){"layout"->store.importLayout(output.toString("UTF-8"));"liveSources"->LiveSourceData(store).importText(output.toString("UTF-8"));"modules"->{val result=requireNotNull(moduleStore).importBundle(output.toByteArray());require(result.getJSONArray("failed").length()==0){"部分模块安装失败："+result.getJSONArray("failed").toString()}};else->store.importViewingData(output.toString("UTF-8"),j.replace)}
            }else{
                require(stage.parentFile?.isDirectory==true){"下载目录不可用"};require(stage.mkdir()){"无法创建接收目录"};require(stage.usableSpace>=total){"接收端存储空间不足"};val entries=ArrayList<DownloadCenter.LanEntry>()
                for(i in 0 until count){val meta=JSONObject(c.text());val n=c.text().toInt();require(n in 1..30004);val dir=File(stage,i.toString()).apply{mkdirs()};val names=HashSet<String>()
                    repeat(n){val f=JSONObject(c.text());val name=f.getString("name");val size=f.getLong("size");require(LanCachePolicy.allowed(name)&&names.add(name)&&size>0&&size<=total-received&&size<=stage.usableSpace&&(!LanCachePolicy.coverName.matches(name)||size<=MAX_COVER)){"文件名、大小或存储空间无效"}
                        File(dir,name).outputStream().use{j.flow.receive(c,it,size,::progress);it.fd.sync()};if(LanCachePolicy.coverName.matches(name))require(LanCachePolicy.imageExt(File(dir,name).readBytes())==name.substringAfter('.')){"封面格式无效"}
                    };LanCachePolicy.validate(meta.getString("type"),dir);entries.add(DownloadCenter.LanEntry(meta,dir));j.set("episodes" to i+1)
                };require(received==total&&c.text()=="finish"){"传输未完成"};j.flow.check();j.set("phase" to "committing");downloads.lanImport(entries)
            }
            c.text(JSONObject().put("ok",true).toString());j.set("phase" to "done","received" to received,"message" to "已接收并保存到本机")
        }catch(e:Throwable){runCatching{c.text(JSONObject().put("ok",false).put("error",e.message?:"保存失败").toString())};throw e}finally{stage.deleteRecursively()}
    }
}

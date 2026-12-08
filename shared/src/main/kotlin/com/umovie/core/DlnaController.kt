package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import org.w3c.dom.Element
import java.io.StringReader
import org.xml.sax.InputSource
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.URI
import javax.xml.parsers.DocumentBuilderFactory

/** UPnP AVTransport/RenderingControl control point. Only discovered LAN renderers are contacted.
 * Media-only relay is scoped to the selected renderer; the app proxy remains loopback-only. */
class DlnaController(private val proxy:ProxyServer, private val directLAN:Boolean=false) {
    private data class Service(val type:String,val url:String)
    private data class Renderer(val id:String,val name:String,val av:Service,val rc:Service?)
    private val devices=LinkedHashMap<String,Renderer>()
    private var current:Renderer?=null
    private var title=""
    private var rate="1"
    private var relay:CastRelay?=null
    @Synchronized fun close(){relay?.close();relay=null;current=null}

    private fun xml(bytes:ByteArray):Element {
        require(bytes.size<=512*1024){"设备响应过大"}
        val text=String(bytes,Charsets.UTF_8)
        require(!text.contains('\u0000')&&!text.contains("<!DOCTYPE",true)&&!text.contains("<!ENTITY",true)){"不安全的设备描述"}
        val f=DocumentBuilderFactory.newInstance().apply {
            isNamespaceAware=true;isExpandEntityReferences=false
            runCatching{setFeature("http://apache.org/xml/features/disallow-doctype-decl",true)}
            runCatching{setFeature("http://xml.org/sax/features/external-general-entities",false)}
            runCatching{setFeature("http://xml.org/sax/features/external-parameter-entities",false)}
        }
        return f.newDocumentBuilder().parse(InputSource(StringReader(text))).documentElement
    }
    private fun elements(e:Element,key:String):List<Element> {
        val n=e.getElementsByTagNameNS("*",key)
        return (0 until n.length).mapNotNull{n.item(it) as? Element}
    }
    private fun field(e:Element,key:String):String=elements(e,key).firstOrNull()?.textContent?.trim().orEmpty()
    private fun localUrl(value:String,peer:InetAddress):String {
        val u=URI(value);val h=u.host?:error("设备地址无效")
        require(u.scheme=="http"&&u.userInfo==null&&peer.isSiteLocalAddress&&!peer.isLoopbackAddress&&h==peer.hostAddress){"只允许连接 SSDP 响应设备的局域网地址"}
        require(u.port==-1||u.port in 1..65535){"设备端口无效"};return u.toString()
    }
    private fun describe(location:String,peer:InetAddress):Renderer? {
        val url=localUrl(location,peer)
        val r=Http.request("GET",url,emptyMap(),null,3500,false,512L*1024,directLAN)
        if(r.status !in 200..299)return null
        val root=xml(r.body)
        // Services must belong to one renderer device, not arbitrary embedded services.
        val device=elements(root,"device").firstOrNull{field(it,"deviceType").contains(":MediaRenderer:")}?:return null
        val base=field(root,"URLBase").takeIf{it.isNotBlank()}?.let{localUrl(it,peer)}?:url
        val services=elements(device,"service").mapNotNull{el->
            val type=field(el,"serviceType");val control=field(el,"controlURL")
            if(!Regex("urn:schemas-upnp-org:service:(AVTransport|RenderingControl):[0-9]+").matches(type)||control.isBlank())null
            else Service(type,localUrl(URI(base).resolve(control).toString(),peer))
        }
        val av=services.firstOrNull{it.type.contains(":AVTransport:")}?:return null
        return Renderer(url,field(device,"friendlyName").ifBlank{peer.hostAddress},av,services.firstOrNull{it.type.contains(":RenderingControl:")})
    }
    @Synchronized fun discover():JSONArray {
        val locations=LinkedHashMap<String,InetAddress>()
        DatagramSocket().use{socket->
            socket.soTimeout=250
            val msg=("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n").toByteArray(Charsets.US_ASCII)
            socket.send(DatagramPacket(msg,msg.size,InetAddress.getByName("239.255.255.250"),1900))
            val deadline=System.nanoTime()+2_700_000_000L
            val buf=ByteArray(8192)
            while(System.nanoTime()<deadline&&locations.size<12){
                val packet=DatagramPacket(buf,buf.size)
                try{socket.receive(packet)}catch(_:java.net.SocketTimeoutException){continue}
                if(!packet.address.isSiteLocalAddress||packet.address.isLoopbackAddress)continue
                val response=String(packet.data,packet.offset,packet.length,Charsets.US_ASCII)
                if(!response.startsWith("HTTP/1.1 200",true))continue
                val location=response.lineSequence().firstOrNull{it.substringBefore(':').trim().equals("location",true)}?.substringAfter(':')?.trim()?:continue
                runCatching{locations[localUrl(location,packet.address)]=packet.address}
            }
        }
        devices.clear();current?.let{devices[it.id]=it}
        for((location,peer) in locations)runCatching{describe(location,peer)}.getOrNull()?.let{devices[it.id]=it}
        return JSONArray(devices.values.map{JSONObject().put("id",it.id).put("name",it.name).put("volume",it.rc!=null)})
    }
    /** macOS Swift host performs SSDP on each active IPv4 interface. Recheck peer URLs here. */
    @Synchronized fun discoverApple(candidates:JSONArray):JSONArray {
        devices.clear();current?.let{devices[it.id]=it}
        var failure:Throwable?=null
        val seen=HashSet<String>()
        for(i in 0 until minOf(candidates.length(),12)) {
            val c=candidates.optJSONObject(i)?:continue
            val peer=c.optString("peer")
            if(!peer.matches(Regex("[0-9]{1,3}(\\.[0-9]{1,3}){3}")))continue
            val addr=runCatching{InetAddress.getByName(peer)}.getOrNull()?:continue
            val url=runCatching{localUrl(c.optString("location"),addr)}.getOrNull()?:continue
            if(!seen.add(url))continue
            try{describe(url,addr)?.let{devices[it.id]=it}}catch(e:Exception){failure=e}
        }
        if(devices.isEmpty()&&failure!=null)error("发现局域网设备，但无法读取投屏服务。请确认优幕的本地网络权限后重试：${failure.message}")
        return JSONArray(devices.values.map{JSONObject().put("id",it.id).put("name",it.name).put("volume",it.rc!=null)})
    }
    @Synchronized fun manualApple(location:String):JSONArray {
        val peer=URI(location).host?:error("无效的设备描述地址")
        require(peer.matches(Regex("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))){"请输入电视的局域网 IPv4 设备描述地址"}
        val addr=InetAddress.getByName(peer)
        val d=describe(localUrl(location,addr),addr)?:error("该地址不是支持 DLNA 投屏的设备描述")
        devices[d.id]=d
        return JSONArray(listOf(JSONObject().put("id",d.id).put("name",d.name).put("volume",d.rc!=null)))
    }
    private fun esc(value:String)=value.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace("\"","&quot;").replace("'","&apos;")
    private fun soap(service:Service,action:String,args:Map<String,String>):Element {
        val fields=args.entries.joinToString(""){"<${it.key}>${esc(it.value)}</${it.key}>"}
        val body="""<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:$action xmlns:u="${service.type}">$fields</u:$action></s:Body></s:Envelope>"""
        val r=Http.request("POST",service.url,mapOf("Content-Type" to "text/xml; charset=utf-8","SOAPACTION" to "\"${service.type}#$action\""),body.toByteArray(Charsets.UTF_8),5000,false,512L*1024,directLAN)
        if(r.status !in 200..299){val code=runCatching{field(xml(r.body),"errorCode")}.getOrDefault("");error("设备不支持或拒绝 $action（HTTP ${r.status}${if(code.isNotBlank())" / UPnP $code" else ""}）")}
        return xml(r.body)
    }
    private fun av(d:Renderer,action:String,vararg args:Pair<String,String>)=soap(d.av,action,linkedMapOf("InstanceID" to "0",*args))
    private fun seconds(value:String):Double {val p=value.split(':');if(p.size!=3)return 0.0;return (p[0].toDoubleOrNull()?:0.0)*3600+(p[1].toDoubleOrNull()?:0.0)*60+(p[2].toDoubleOrNull()?:0.0)}
    private fun time(value:Double):String {val s=value.coerceIn(0.0,359999.0).toLong();return "%02d:%02d:%02d".format(java.util.Locale.US,s/3600,s%3600/60,s%60)}
    private fun directUrl(value:String):String {
        val u=URI(value);val host=u.host?:error("投屏地址无效")
        require(u.scheme in listOf("http","https")&&u.userInfo==null&&!host.equals("localhost",true)&&host!="127.0.0.1"&&host!="::1"&&u.fragment==null){"此线路不是电视可直接访问的媒体地址"}
        require(value.length<=8192){"播放地址过长"};return u.toString()
    }
    @Synchronized fun load(p:JSONObject):JSONObject {
        val d=devices[p.optString("device")]?:current?.takeIf{p.optString("device").isBlank()}?:error("请先选择投屏设备")
        val previousRelay=relay
        val newRelay=if(p.optString("localProxyUrl").isNotBlank())CastRelay(proxy,InetAddress.getByName(URI(d.id).host)) else null
        val url=try { if(newRelay!=null)newRelay.publish(p.getString("localProxyUrl")) else directUrl(p.getString("url")) }catch(e:Throwable){newRelay?.close();throw e}
        val newTitle=p.optString("title").take(300)
        val mime=if(p.optBoolean("hls"))"application/vnd.apple.mpegurl" else "video/mp4"
        val meta="""<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="1" parentID="0" restricted="1"><dc:title>${esc(newTitle)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:$mime:*">${esc(url)}</res></item></DIDL-Lite>"""
        try {
            av(d,"SetAVTransportURI","CurrentURI" to url,"CurrentURIMetaData" to meta)
            av(d,"Play","Speed" to "1")
        } catch(e:Throwable){newRelay?.close();throw e}
        previousRelay?.close();relay=newRelay;current=d;title=newTitle;rate="1"
        return JSONObject().put("active",true).put("device",d.name).put("deviceId",d.id).put("title",title).put("volumeSupported",d.rc!=null)
    }
    @Synchronized fun status():JSONObject {
        val d=current?:return JSONObject().put("active",false)
        val out=JSONObject().put("active",true).put("device",d.name).put("deviceId",d.id).put("title",title).put("rate",rate).put("volumeSupported",d.rc!=null)
        val pos=av(d,"GetPositionInfo");out.put("position",seconds(field(pos,"RelTime"))).put("duration",seconds(field(pos,"TrackDuration")))
        val state=av(d,"GetTransportInfo");out.put("state",field(state,"CurrentTransportState"));val speed=field(state,"CurrentSpeed");if(speed.isNotBlank())out.put("rate",speed)
        d.rc?.let{runCatching{val v=soap(it,"GetVolume",linkedMapOf("InstanceID" to "0","Channel" to "Master"));out.put("volume",field(v,"CurrentVolume").toIntOrNull()?:0)}}
        return out
    }
    @Synchronized fun command(p:JSONObject):Boolean {
        val d=current?:error("没有正在投屏的设备")
        when(p.optString("action")){
            "play"->av(d,"Play","Speed" to rate)
            "pause"->av(d,"Pause")
            "stop"->{try{av(d,"Stop")}finally{close();title="";rate="1"}}
            "seek"->av(d,"Seek","Unit" to "REL_TIME","Target" to time(p.optDouble("value",0.0)))
            "volume"->soap(d.rc?:error("设备不支持远程音量"),"SetVolume",linkedMapOf("InstanceID" to "0","Channel" to "Master","DesiredVolume" to p.optInt("value",50).coerceIn(0,100).toString()))
            "rate"->{val speed=p.optString("value");require(speed in listOf("1/2","3/4","1","5/4","3/2","2","3")){"无效倍速"};av(d,"Play","Speed" to speed);rate=speed}
            else->error("未知投屏操作")
        };return true
    }
}

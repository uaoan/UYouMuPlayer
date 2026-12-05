package com.umovie.core

import okhttp3.Request
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.io.BufferedInputStream
import java.util.concurrent.Executors
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/** Temporary media-only relay. The renderer IP and opaque URL capability are both required.
 * No module, UI, arbitrary URL, cookie, or application bridge is served to LAN clients. */
internal class CastRelay(private val proxy: ProxyServer, private val renderer: InetAddress) : AutoCloseable {
    private val local = DatagramSocket().use { socket -> socket.connect(renderer, 1900); socket.localAddress }
    private val server: ServerSocket
    private val pool = Executors.newFixedThreadPool(6) { r -> Thread(r,"cast-stream").apply { isDaemon=true } }
    private val connections = ConcurrentHashMap.newKeySet<Socket>()
    private val client = Http.client.newBuilder().followRedirects(false).followSslRedirects(false).callTimeout(0,TimeUnit.MILLISECONDS).readTimeout(60,TimeUnit.SECONDS).build()
    private val deadline = System.currentTimeMillis() + 6*60*60*1000L
    private val routes: CastRoutes
    init {
        require(renderer.isSiteLocalAddress && !renderer.isLoopbackAddress && local.isSiteLocalAddress && !local.isLoopbackAddress) { "无法确定同一局域网的投屏地址" }
        server = ServerSocket(0,16,local)
        routes = CastRoutes(proxy.base,proxy.accessToken,"http://${local.hostAddress}:${server.localPort}")
        Thread({ while(!server.isClosed) {
            try {
                val s=server.accept()
                if(s.inetAddress != renderer || System.currentTimeMillis()>deadline || connections.size>=12){s.close();continue}
                connections.add(s)
                try { pool.execute { try { serve(s) } catch(_:Exception) {} finally { connections.remove(s);runCatching{s.close()} } } }
                catch(_:Exception){connections.remove(s);s.close()}
            }catch(_:Exception){break}
        }},"cast-listener").apply { isDaemon=true }.start()
    }
    fun publish(url:String):String=routes.add(url)
    private fun line(input:BufferedInputStream):String? {
        val b=java.io.ByteArrayOutputStream()
        while(b.size()<8192){val n=input.read();if(n<0)return null;if(n==10)return b.toString("US-ASCII").trimEnd('\r');b.write(n)}
        error("请求头过长")
    }
    private fun serve(s:Socket) {
        s.soTimeout=15000
        val input=BufferedInputStream(s.getInputStream());val output=s.getOutputStream()
        fun empty(status:String){output.write("HTTP/1.1 $status\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray());output.flush()}
        val request=line(input)?.split(' ')?:return
        val method=request.getOrNull(0);val target=request.getOrNull(1)?:return
        if(method !in listOf("GET","HEAD")){empty("405 Method Not Allowed");return}
        val upstream=routes.lookup(target)?:run{empty("404 Not Found");return}
        var range:String?=null
        var ended=false
        for(i in 0 until 48){val h=line(input)?:return;if(h.isEmpty()){ended=true;break};if(h.substringBefore(':').equals("Range",true))range=h.substringAfter(':').trim()}
        if(!ended){empty("400 Bad Request");return}
        val req=Request.Builder().url(upstream).header("Accept-Encoding","identity")
        range?.takeIf{Regex("bytes=\\d*-\\d*").matches(it)}?.let{req.header("Range",it)}
        if(method=="HEAD")req.head()
        client.newCall(req.build()).execute().use{r->
            val type=r.header("Content-Type").orEmpty().substringBefore(';')
            if(r.isSuccessful&&type.contains("mpegurl",true)&&method=="GET"){
                val raw=r.peekBody(4L*1024*1024+1).bytes();if(raw.size>4*1024*1024){empty("502 Bad Gateway");return}
                val body=try{routes.playlist(raw.toString(Charsets.UTF_8),upstream).toByteArray()}catch(_:Exception){empty("415 Unsupported Media Type");return}
                output.write("HTTP/1.1 200 OK\r\nContent-Type: application/vnd.apple.mpegurl\r\nContent-Length: ${body.size}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n".toByteArray());output.write(body);output.flush();return
            }
            val h=StringBuilder("HTTP/1.1 ${r.code} ${if(r.isSuccessful) "OK" else "Upstream Error"}\r\n")
            for(name in listOf("Content-Type","Content-Length","Content-Range","Accept-Ranges"))r.header(name)?.let{h.append("$name: $it\r\n")}
            h.append("transferMode.dlna.org: Streaming\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");output.write(h.toString().toByteArray())
            if(method=="GET")r.body?.byteStream()?.use{it.copyTo(output,65536)}
            output.flush()
        }
    }
    override fun close(){runCatching{server.close()};connections.forEach{runCatching{it.close()}};pool.shutdownNow()}
}

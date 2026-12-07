package okhttp3
import java.io.InputStream
import java.util.concurrent.TimeUnit
class Request(val url:String) { class Builder { private var url="";fun url(s:String)=apply{url=s};fun header(k:String,v:String)=this;fun build()=Request(url) } }
class Call(private val request:Request) { @Volatile private var cancelled=false;fun cancel(){cancelled=true};fun execute():Response {check(!cancelled);Client.visits.add(request.url);return Response(Client.responses[request.url]?:error("Unexpected URL ${request.url}"))} }
class Response(bytes:ByteArray):java.io.Closeable {val isSuccessful=true;val code=200;val body:Body?=Body(bytes);override fun close(){} }
class Body(private val bytes:ByteArray) {fun contentLength()=bytes.size.toLong();fun byteStream():InputStream=java.io.ByteArrayInputStream(bytes)}
class Client {companion object {val responses=java.util.concurrent.ConcurrentHashMap<String,ByteArray>();val visits=java.util.Collections.synchronizedList(mutableListOf<String>())};fun newBuilder()=Builder();fun newCall(r:Request)=Call(r);class Builder {fun followSslRedirects(b:Boolean)=this;fun callTimeout(t:Long,u:TimeUnit)=this;fun build()=Client()}}

package com.umovie.core
import org.json.JSONObject
import java.io.File
class Store(private val root:File) {private val objects=mutableMapOf<String,JSONObject>();fun file(n:String)=File(root,n);fun obj(n:String)=objects[n]?:JSONObject();fun saveObj(n:String,v:JSONObject){objects[n]=v} }
object Http {val client=okhttp3.Client();fun request(m:String,u:String,h:Map<String,String>,b:ByteArray?,t:Long,f:Boolean,l:Long)=Result(okhttp3.Client.responses[u]?:byteArrayOf())}
class Result(val body:ByteArray) {val status=200}

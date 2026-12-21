package com.umovie.core

import java.io.InputStream
import java.io.OutputStream

/** v2 transfer frames: at most one unacknowledged chunk. Both peers may pause.
 * Keep-alive frames prevent socket read timeouts while either peer is paused. */
internal class LanFlow {
    companion object {const val CHUNK=128*1024;private const val ACK="ok";private const val WAIT="wait"}
    @Volatile var paused=false;private set
    @Volatile var remotePaused=false;private set
    @Volatile var cancelled=false;private set
    private val monitor=Object()
    fun pause(value:Boolean){synchronized(monitor){paused=value;monitor.notifyAll()}}
    fun cancel(){synchronized(monitor){cancelled=true;paused=false;monitor.notifyAll()}}
    fun check(){require(!cancelled){"已取消"}}
    private fun gate(heartbeat:()->Unit){
        while(paused){check();heartbeat();synchronized(monitor){if(paused&&!cancelled)monitor.wait(500)}}
        check()
    }
    fun send(c:LanWire.Channel,input:InputStream,length:Long,progress:(Long)->Unit){
        val buf=ByteArray(CHUNK);var left=length
        while(left>0){
            gate{c.send(ByteArray(0))};val n=input.read(buf,0,minOf(buf.size.toLong(),left).toInt());require(n>0){"文件已变化或读取失败"}
            c.send(buf.copyOf(n));while(true){check();when(c.text()){ACK->{remotePaused=false;break};WAIT->remotePaused=true;else->error("传输确认无效")}}
            left-=n;progress(n.toLong())
        };require(input.read()==-1){"文件长度已变化"}
    }
    fun receive(c:LanWire.Channel,out:OutputStream,length:Long,progress:(Long)->Unit){
        var left=length
        while(left>0){check();val b=c.receive();if(b.isEmpty()){remotePaused=true;continue};remotePaused=false
            require(b.size<=CHUNK&&b.size.toLong()<=left){"传输长度不符"};gate{c.text(WAIT)};out.write(b);left-=b.size;progress(b.size.toLong());c.text(ACK)
        }
    }
}

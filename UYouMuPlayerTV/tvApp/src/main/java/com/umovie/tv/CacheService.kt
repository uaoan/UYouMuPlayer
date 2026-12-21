package com.umovie.tv

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import com.umovie.core.Core
import java.io.File

object AppCore {
    @Volatile private var value: Core? = null
    @Synchronized fun get(context:Context):Core {
        value?.let{return it}
        val app=context.applicationContext
        return Core(File(app.filesDir,"data"),"android").also { c ->
            c.logvar.androidNode=File(app.applicationInfo.nativeLibraryDir,"liblogvar_node.so")
            c.logvar.androidNodeLib=File(app.applicationInfo.nativeLibraryDir,"libnode.so")
            c.logvar.androidSdk=android.os.Build.VERSION.SDK_INT
            c.logvar.androidAbi=runCatching {
                val node=c.logvar.androidNode ?: error("missing")
                node.inputStream().use { stream ->
                    val header=ByteArray(20); java.io.DataInputStream(stream).readFully(header)
                    require(header[0]==127.toByte() && header[1]==69.toByte() && header[2]==76.toByte() && header[3]==70.toByte())
                    when (header[18].toInt() and 255) { 183 -> "arm64-v8a"; 40 -> "armeabi-v7a"; else -> error("unsupported ELF") }
                }
            }.getOrElse { (if(android.os.Process.is64Bit()) android.os.Build.SUPPORTED_64_BIT_ABIS else android.os.Build.SUPPORTED_32_BIT_ABIS).firstOrNull().orEmpty() }
            c.proxy.posterTranscoder = { bytes -> AndroidPosterDecoder.jpeg(bytes) }
            c.proxy.uiReader={ name -> runCatching{app.assets.open(name).use{it.readBytes()}}.getOrNull() };value=c
        }
    }
}

/** A user-initiated data-sync foreground service, never a hidden forever-running process. */
class CacheService:Service(){
    private val handler=Handler(Looper.getMainLooper())
    private lateinit var core:Core
    private val tick=object:Runnable{
        override fun run(){if(core.hasBackgroundWork())handler.postDelayed(this,1500)else{stopForeground(STOP_FOREGROUND_REMOVE);stopSelf()}}
    }
    override fun onCreate(){super.onCreate();core=AppCore.get(this)
        val nm=getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("umovie-cache","视频缓存",NotificationManager.IMPORTANCE_LOW))
    }
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
        val open=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification=Notification.Builder(this,"umovie-cache").setContentTitle("优幕 视频缓存").setContentText("正在后台下载或传输剧集").setSmallIcon(android.R.drawable.stat_sys_download).setContentIntent(open).setOngoing(true).build()
        startForeground(105,notification);handler.removeCallbacks(tick);handler.post(tick);return START_NOT_STICKY
    }
    override fun onTimeout(startId:Int,fgsType:Int){core.downloads.pauseActive();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf()}
    override fun onDestroy(){handler.removeCallbacks(tick);super.onDestroy()}
    override fun onBind(intent:Intent?):IBinder?=null
}

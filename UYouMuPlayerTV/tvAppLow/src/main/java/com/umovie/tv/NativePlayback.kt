package com.umovie.tv

import android.app.Activity
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import android.os.Handler
import android.os.Looper
import android.view.TextureView
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import com.umovie.core.Http
import org.json.JSONObject

/** Media3 decoder, while all controls and gestures remain in HTML. */
@UnstableApi
class NativePlayback(private val activity: Activity, private val frame: FrameLayout, private val web: WebView, private val emit: (JSONObject) -> Unit) {
    private val handler = Handler(Looper.getMainLooper())
    private var opaqueBackground: Int = 0xFF0E1013.toInt()
    fun setOpaqueBackground(color: Int) {
        opaqueBackground = color or 0xFF000000.toInt()
        if (texture == null) web.setBackgroundColor(opaqueBackground)
    }
    private var texture: TextureView? = null
    private var player: ExoPlayer? = null
    private var generation = 0L
    private var lastError = ""
    private var recoveringLive = false
    private var equalizer: Equalizer? = null
    private var loudness: LoudnessEnhancer? = null
    private var effectSession = 0
    private var effectValues: JSONObject? = null
    private fun releaseAudioEffects(){runCatching{equalizer?.release()};runCatching{loudness?.release()};equalizer=null;loudness=null;effectSession=0}
    private fun effects(v:JSONObject){
        effectValues = JSONObject(v.toString())
        val brightness=v.optDouble("pictureBrightness",100.0).coerceIn(50.0,150.0)/100
        val contrast=v.optDouble("pictureContrast",100.0).coerceIn(50.0,150.0)/100
        val sat=v.optDouble("pictureSaturation",100.0).coerceIn(0.0,200.0)/100
        val temp=v.optDouble("colorTemp",0.0).coerceIn(-100.0,100.0)/100
        val cm=ColorMatrix().apply{setSaturation(sat.toFloat())}
        val f=(brightness*contrast).toFloat();val offset=(128*(1-contrast)).toFloat()
        cm.postConcat(ColorMatrix(floatArrayOf(f*(1+temp*.12).toFloat(),0f,0f,0f,offset,0f,f,0f,0f,offset,0f,0f,f*(1-temp*.12).toFloat(),0f,offset,0f,0f,0f,1f,0f)))
        val neutral = brightness==1.0 && contrast==1.0 && sat==1.0 && temp==0.0
        texture?.setLayerPaint(if(neutral) null else Paint().apply{colorFilter=ColorMatrixColorFilter(cm)})
        val sharp=v.optDouble("sharpen",0.0).coerceIn(0.0,100.0)/100.0
        if(android.os.Build.VERSION.SDK_INT>=33){
            val sr=v.optInt("superRes",0).coerceIn(0,3)
            if(sharp>0 || sr>0){
                val shader=android.graphics.RuntimeShader("""
                    uniform shader content;
                    uniform float strength;
                    uniform float detail;
                    uniform float radius;
                    half4 main(float2 p){
                        half4 c=content.eval(p);
                        half3 l=content.eval(p-float2(radius,0.0)).rgb,r=content.eval(p+float2(radius,0.0)).rgb;
                        half3 u=content.eval(p-float2(0.0,radius)).rgb,d=content.eval(p+float2(0.0,radius)).rgb;
                        half3 avg=(l+r+u+d)*0.25;
                        half3 delta=c.rgb-avg;
                        half edge=max(max(abs(delta.r),abs(delta.g)),abs(delta.b));
                        half weight=smoothstep(0.008,0.10,edge)*(1.0-smoothstep(0.24,0.55,edge));
                        half3 enhanced=c.rgb+delta*(half(strength)+half(detail)*weight);
                        return half4(clamp(enhanced,half3(0.0),half3(c.a)),c.a);
                    }
                """.trimIndent());shader.setFloatUniform("strength",(sharp*2.2).toFloat());shader.setFloatUniform("detail",sr*0.95f);shader.setFloatUniform("radius",when(v.optString("superPrecision")){"smooth"->1f;"quality"->1.8f;else->1.35f})
                texture?.setRenderEffect(android.graphics.RenderEffect.createRuntimeShaderEffect(shader,"content"))
            }else texture?.setRenderEffect(null)
        }
        val mode=v.optString("audioPreset","off");val amount=v.optDouble("audioStrength",50.0).coerceIn(0.0,100.0)/100
        val sid=player?.audioSessionId?:0
        if(sid<=0)return
        if(mode=="off"){releaseAudioEffects();return}
        if(effectSession!=sid){releaseAudioEffects();equalizer=runCatching{Equalizer(0,sid)}.getOrNull();loudness=runCatching{LoudnessEnhancer(sid)}.getOrNull();effectSession=sid}
        val profile=when(mode){"voice"->doubleArrayOf(-2.0,7.0,2.0);"bass"->doubleArrayOf(9.0,0.0,0.0);"cinema"->doubleArrayOf(5.0,2.0,4.0);"night"->doubleArrayOf(-4.0,4.0,-1.0);else->doubleArrayOf(0.0,0.0,0.0)}
        val keys=listOf("audioBass","audioVoice","audioTreble")
        equalizer?.let{eq-> val limits=eq.bandLevelRange;for(i in 0 until eq.numberOfBands.toInt()){val band=i.toShort();val hz=eq.getCenterFreq(band)/1000.0;val n=if(hz<250)0 else if(hz<4000)1 else 2;val gain=((profile[n]*1.45+v.optDouble(keys[n],0.0))*amount*100).toInt().coerceIn(limits[0].toInt(),limits[1].toInt());eq.setBandLevel(band,gain.toShort())};eq.setEnabled(true)}
        loudness?.let{it.setTargetGain(((v.optDouble("audioGain",0.0).coerceIn(0.0,6.0)+(if(mode=="night") 3.0 else 1.5))*amount*100).toInt());it.setEnabled(true)}
        if(equalizer==null&&loudness==null)error("设备未提供原生音效接口")
    }
    private val ticker = object : Runnable {
        override fun run() { snapshot(); if (player != null) handler.postDelayed(this, 250) }
    }
    private fun snapshot() {
        val p = player ?: return
        emit(JSONObject().put("generation", generation).put("position", p.currentPosition / 1000.0)
            .put("duration", if (p.duration == C.TIME_UNSET) 0 else p.duration / 1000.0)
            .put("live", !p.currentTimeline.isEmpty && p.isCurrentMediaItemLive)
            .put("timelineKnown", !p.currentTimeline.isEmpty)
            .put("buffered", p.bufferedPosition / 1000.0).put("playing", p.isPlaying)
            .put("paused", !p.playWhenReady).put("state", p.playbackState)
            .put("width", p.videoSize.width).put("height", p.videoSize.height)
            .put("recovering", recoveringLive).put("error", lastError))
    }
    private fun layout(p: JSONObject) {
        val t = texture ?: return
        val scale = web.width.toDouble() / p.optDouble("viewport", 1.0).coerceAtLeast(1.0)
        val x = (p.optDouble("x") * scale).toInt(); val y = (p.optDouble("y") * scale).toInt()
        val w = (p.optDouble("w") * scale).toInt().coerceAtLeast(1); val h = (p.optDouble("h") * scale).toInt().coerceAtLeast(1)
        t.layoutParams = FrameLayout.LayoutParams(w,h).apply { leftMargin=x; topMargin=y }
        val zoom = p.optDouble("zoom",1.0).coerceIn(.25,12.0).toFloat()
        val tx = (p.optDouble("zoomX",0.0)*scale).toFloat(); val ty = (p.optDouble("zoomY",0.0)*scale).toFloat()
        t.pivotX=w/2f; t.pivotY=h/2f; t.scaleX=zoom; t.scaleY=zoom; t.translationX=tx; t.translationY=ty
        if (p.has("clipW") && p.has("clipH")) {
            val left = p.optDouble("clipX")*scale; val top = p.optDouble("clipY")*scale
            val visualX=x + tx + (w-w*zoom)/2; val visualY=y + ty + (h-h*zoom)/2
            val l = kotlin.math.ceil((left-visualX)/zoom).toInt().coerceIn(0,w)
            val r = kotlin.math.floor((left+p.optDouble("clipW")*scale-visualX)/zoom).toInt().coerceIn(0,w)
            val a = kotlin.math.ceil((top-visualY)/zoom).toInt().coerceIn(0,h)
            val b = kotlin.math.floor((top+p.optDouble("clipH")*scale-visualY)/zoom).toInt().coerceIn(0,h)
            t.clipBounds=android.graphics.Rect(l,a,maxOf(l,r),maxOf(a,b))
        } else t.clipBounds=null
    }
    fun command(p: JSONObject): Any {
        when (p.optString("action")) {
            "open" -> {
                close(); generation = p.optLong("generation"); lastError = ""; recoveringLive = false
                val mode = p.optString("decoder", "auto")
                val selector = MediaCodecSelector { mime, secure, tunneling ->
                    val all = MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling)
                    // Decoder preference applies to video only. AAC/Opus and other audio
                    // codecs are often implemented in software even on hardware-decoding devices.
                    if (!MimeTypes.isVideo(mime)) all
                    else when (mode) {
                        "hardware" -> all.sortedByDescending { it.hardwareAccelerated }
                        "software" -> all.sortedByDescending { it.softwareOnly }
                        else -> all.sortedByDescending { it.hardwareAccelerated }
                    }
                }
                val renderer = DefaultRenderersFactory(activity).setMediaCodecSelector(selector).setEnableDecoderFallback(true)
                val source = DefaultMediaSourceFactory(OkHttpDataSource.Factory(Http.client))
                val exo = ExoPlayer.Builder(activity, renderer).setMediaSourceFactory(source)
                    .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(15000, 60000, 1000, 2500).build()).build()
                exo.setAudioAttributes(androidx.media3.common.AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
                player = exo
                val t = TextureView(activity); texture = t
                frame.addView(t, 0, FrameLayout.LayoutParams(1,1)); web.setBackgroundColor(Color.TRANSPARENT)
                layout(p); exo.setVideoTextureView(t)
                exo.addListener(object : Player.Listener {
                    private var liveKnown=false
                    private var retries=0
                    private var lastRetry=0L
                    override fun onPlaybackStateChanged(state: Int) { if(state==Player.STATE_READY){recoveringLive=false;liveKnown=exo.isCurrentMediaItemLive;effectValues?.let{runCatching{effects(it)}}};snapshot() }
                    override fun onIsPlayingChanged(isPlaying: Boolean) { snapshot() }
                    override fun onVideoSizeChanged(videoSize: VideoSize) { snapshot() }
                    override fun onPlayerError(error: PlaybackException) {
                        if(player!==exo)return
                        val now=android.os.SystemClock.elapsedRealtime()
                        if(now-lastRetry>60_000)retries=0
                        val recoverable=error.errorCode in listOf(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW)
                        if((liveKnown||exo.isCurrentMediaItemLive)&&recoverable&&retries<4){
                            retries++;lastRetry=now;recoveringLive=true;lastError="";snapshot()
                            handler.postDelayed({if(player===exo){if(error.errorCode==PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW)exo.seekToDefaultPosition();exo.prepare()}},(retries*1000L).coerceAtMost(4000L))
                        }else{recoveringLive=false;lastError=error.errorCodeName+": "+(error.message?:"");snapshot()}
                    }
                })
                val item = MediaItem.Builder().setUri(p.getString("url"))
                if (p.optBoolean("hls")) item.setMimeType(MimeTypes.APPLICATION_M3U8)
                if (p.optBoolean("dash")) item.setMimeType(MimeTypes.APPLICATION_MPD)
                exo.setMediaItem(item.build()); exo.playWhenReady = true; exo.prepare()
                handler.removeCallbacks(ticker); handler.post(ticker)
            }
            "preview" -> {
                // A real frame, only after the requested seek has reached the native decoder.
                val active = player ?: return JSONObject()
                val requested = p.optDouble("position", -1.0)
                if (p.optLong("generation") != generation || requested < 0 || active.playbackState != Player.STATE_READY || kotlin.math.abs(active.currentPosition / 1000.0 - requested) > 0.8) return JSONObject()
                val bmp = texture?.getBitmap(224, 126) ?: return JSONObject()
                try {
                    val output = java.io.ByteArrayOutputStream()
                    bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 78, output)
                    return JSONObject().put("jpeg", android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP))
                } finally { bmp.recycle() }
            }
            "effects" -> effects(p.optJSONObject("values")?:JSONObject())
            "layout" -> layout(p)
            "play" -> player?.play()
            "pause" -> player?.pause()
            "seek" -> player?.seekTo((p.optDouble("value",0.0).coerceAtLeast(0.0)*1000).toLong())
            "speed" -> player?.setPlaybackSpeed(p.optDouble("value",1.0).toFloat())
            "close" -> close()
            else -> error("未知原生播放指令")
        }
        return true
    }
    fun close() {
        handler.removeCallbacks(ticker); recoveringLive=false; releaseAudioEffects(); effectValues=null; val old = player; player = null; old?.release()
        texture?.let { frame.removeView(it) }; texture = null; web.setBackgroundColor(opaqueBackground)
    }
}

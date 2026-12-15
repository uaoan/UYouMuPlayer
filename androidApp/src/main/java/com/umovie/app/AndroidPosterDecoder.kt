package com.umovie.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.bumptech.glide.Glide
import com.bumptech.glide.load.engine.DiskCacheStrategy
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit

/** Called only on proxy / WebView worker threads, never on the Android UI thread. */
internal object AndroidPosterDecoder {
    fun glide(context: Context, bytes: ByteArray): ByteArray? {
        if (bytes.isEmpty() || bytes.size > 12 * 1024 * 1024) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth > 24000 || bounds.outHeight > 24000 ||
            bounds.outWidth.toLong() * bounds.outHeight.toLong() > 100_000_000L) return null
        val manager = Glide.with(context.applicationContext)
        val future = manager.asBitmap().load(bytes).diskCacheStrategy(DiskCacheStrategy.RESOURCE)
            .fitCenter().submit(960, 1440)
        return try {
            val bitmap = future.get(15, TimeUnit.SECONDS)
            ByteArrayOutputStream().use { out ->
                if (bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)) out.toByteArray() else null
            }
        } catch (_: Exception) { null }
        finally { manager.clear(future) }
    }
    fun jpeg(bytes: ByteArray): ByteArray? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outWidth > 24000 || bounds.outHeight > 24000 || bounds.outWidth.toLong()*bounds.outHeight > 100_000_000L) return null
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 1600) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample; inPreferredConfig = Bitmap.Config.ARGB_8888 }
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
        return try { ByteArrayOutputStream().use { out -> if (bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out)) out.toByteArray() else null } }
        finally { bitmap.recycle() }
    }
}

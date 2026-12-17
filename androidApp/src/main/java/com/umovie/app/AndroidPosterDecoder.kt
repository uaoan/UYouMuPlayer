package com.umovie.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream

/** Called only on proxy / WebView worker threads, never on the Android UI thread. */
internal object AndroidPosterDecoder {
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

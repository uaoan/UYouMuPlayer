package com.umovie.app

import android.database.Cursor
import android.database.MatrixCursor
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import org.json.JSONArray
import java.io.File
import java.io.FileNotFoundException

/** Read-only SAF view of completed cache files. Never exports keys, metadata or unfinished files. */
class CacheDocuments : DocumentsProvider() {
    private val rootDir: File get() = File(requireNotNull(context).filesDir, "data/downloads")
    private val rootColumns = arrayOf(Root.COLUMN_ROOT_ID, Root.COLUMN_DOCUMENT_ID, Root.COLUMN_TITLE, Root.COLUMN_FLAGS, Root.COLUMN_MIME_TYPES)
    private val docColumns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_FLAGS, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
    override fun onCreate() = true
    private fun complete(): Set<String> = runCatching {
        val a=JSONArray(File(rootDir.parentFile,"downloads.json").readText())
        (0 until a.length()).mapNotNull { i -> a.optJSONObject(i)?.takeIf { it.optString("status")=="completed" }?.optString("id") }.filter { Regex("[a-f0-9-]{36}").matches(it) }.toSet()
    }.getOrDefault(emptySet())
    private fun resolveFile(id: String): File {
        if(id=="cache")return rootDir
        val p=id.split('/'); if(p.size !in 2..3 || p[0]!="cache" || p[1] !in complete())throw FileNotFoundException()
        if(p.size==3 && !Regex("(?:media\\.mp4|index\\.m3u8|part-[0-9]+\\.(?:ts|m4s|mp4))").matches(p[2]))throw FileNotFoundException()
        val f=File(rootDir,p.drop(1).joinToString("/")).canonicalFile
        if(!f.path.startsWith(rootDir.canonicalPath+File.separator)||!f.exists())throw FileNotFoundException()
        return f
    }
    override fun queryRoots(projection: Array<out String>?): Cursor {
        val c=MatrixCursor(projection?:rootColumns);val r=c.newRow()
        r.add(Root.COLUMN_ROOT_ID,"cache").add(Root.COLUMN_DOCUMENT_ID,"cache").add(Root.COLUMN_TITLE,"优幕 视频缓存").add(Root.COLUMN_FLAGS,Root.FLAG_LOCAL_ONLY).add(Root.COLUMN_MIME_TYPES,"video/*\napplication/vnd.apple.mpegurl")
        return c
    }
    private fun add(c:MatrixCursor,id:String,f:File){
        val mime=if(f.isDirectory)Document.MIME_TYPE_DIR else when(f.extension){"m3u8"->"application/vnd.apple.mpegurl";"ts"->"video/mp2t";else->"video/mp4"}
        c.newRow().add(Document.COLUMN_DOCUMENT_ID,id).add(Document.COLUMN_DISPLAY_NAME,if(id=="cache")"优幕 视频缓存" else f.name).add(Document.COLUMN_MIME_TYPE,mime).add(Document.COLUMN_FLAGS,0).add(Document.COLUMN_SIZE,if(f.isDirectory)null else f.length()).add(Document.COLUMN_LAST_MODIFIED,f.lastModified())
    }
    override fun queryDocument(documentId:String,projection:Array<out String>?):Cursor=MatrixCursor(projection?:docColumns).also{add(it,documentId,resolveFile(documentId))}
    override fun queryChildDocuments(parentDocumentId:String,projection:Array<out String>?,sortOrder:String?):Cursor {
        val f=resolveFile(parentDocumentId);val c=MatrixCursor(projection?:docColumns)
        f.listFiles()?.sortedBy{it.name}?.forEach { child -> val id="$parentDocumentId/${child.name}";runCatching { add(c,id,resolveFile(id)) } }
        return c
    }
    override fun isChildDocument(parentDocumentId:String,documentId:String):Boolean=runCatching { resolveFile(parentDocumentId);resolveFile(documentId);documentId.startsWith("$parentDocumentId/") }.getOrDefault(false)
    override fun openDocument(documentId:String,mode:String,signal:CancellationSignal?):ParcelFileDescriptor {
        val f=resolveFile(documentId);if(mode!="r"||!f.isFile)throw FileNotFoundException()
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.MODE_READ_ONLY)
    }
}

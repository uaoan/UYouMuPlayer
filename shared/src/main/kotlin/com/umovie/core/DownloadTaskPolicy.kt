package com.umovie.core

/** A deleted job is a tombstone while its worker exits, never a live duplicate. */
internal object DownloadTaskPolicy {
    fun blocksDuplicate(status:String):Boolean = status != "deleted"
    fun restoreStatus(status:String):String? = when(status) {
        "deleted" -> null
        "downloading" -> "queued"
        else -> status
    }
}

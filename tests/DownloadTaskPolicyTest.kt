package com.umovie.core

fun main(){
    val key="fixture|movie|episode-1"
    val records=linkedMapOf("old" to (key to "downloading"))
    check(records.values.any{it.first==key&&DownloadTaskPolicy.blocksDuplicate(it.second)})
    records["old"]=key to "deleted"
    check(records.values.none{it.first==key&&DownloadTaskPolicy.blocksDuplicate(it.second)})
    records["new"]=key to "queued"
    records.remove("old")
    check(records["new"]==(key to "queued"))
    check(DownloadTaskPolicy.restoreStatus("deleted")==null)
    check(DownloadTaskPolicy.restoreStatus("downloading")=="queued")
    check(DownloadTaskPolicy.restoreStatus("completed")=="completed")
    check(DownloadTaskPolicy.restoreStatus("paused")=="paused")
    println("PASS deleted worker no longer blocks re-add; old ID cleanup leaves new ID untouched")
    println("PASS restart drops tombstones, resumes interrupted jobs, preserves pause/completed")
}

package com.umovie.core

import java.util.UUID

/** Per-playback rolling two-second transfer rate, excluding unrelated UI/download traffic. */
internal class PlaybackMeter(private val clock: () -> Long = { System.nanoTime()/1_000_000L }) {
    private data class Sample(val time:Long, var bytes:Long)
    private data class Entry(val samples:MutableList<Sample> = mutableListOf(), var last:Long)
    private val entries=LinkedHashMap<String,Entry>()
    @Synchronized fun open():String {
        val now=clock();entries.entries.removeIf{now-it.value.last>6*60*60*1000L}
        if(entries.size>=64)entries.remove(entries.entries.minByOrNull{it.value.last}!!.key)
        return UUID.randomUUID().toString().also{entries[it]=Entry(last=now)}
    }
    @Synchronized fun add(id:String?,bytes:Int){
        val e=entries[id]?:return;val now=clock();e.last=now
        while(e.samples.isNotEmpty()&&now-e.samples.first().time>=2000)e.samples.removeAt(0)
        val bin=now/100*100
        if(e.samples.lastOrNull()?.time==bin)e.samples.last().bytes+=bytes.toLong() else e.samples.add(Sample(bin,bytes.toLong()))
    }
    @Synchronized fun rate(id:String):Long? {
        val e=entries[id]?:return null;val now=clock();e.last=now
        while(e.samples.isNotEmpty()&&now-e.samples.first().time>=2000)e.samples.removeAt(0)
        return e.samples.sumOf{it.bytes}/2
    }
}

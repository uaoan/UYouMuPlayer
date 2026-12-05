package com.umovie.core
fun main(){var now=0L;val m=PlaybackMeter{now};val a=m.open();val b=m.open();m.add(a,4000);check(m.rate(a)==2000L);check(m.rate(b)==0L);now=1000;m.add(a,2000);check(m.rate(a)==3000L);now=2100;check(m.rate(a)==1000L);now=3100;check(m.rate(a)==0L);check(m.rate("unknown")==null);println("PASS isolated rolling two-second playback transfer meter")}

package com.umovie.core

object VersionPolicy {
    fun compare(a:String,b:String):Int {
        fun parts(v:String):List<Int> { val s=v.trim().removePrefix("v").removePrefix("V");require(s.matches(Regex("[0-9]+(\\.[0-9]+){0,5}"))){"版本格式错误"};return s.split('.').map{it.toInt()} }
        val x=parts(a);val y=parts(b)
        for(i in 0 until maxOf(x.size,y.size)){val c=x.getOrElse(i){0}.compareTo(y.getOrElse(i){0});if(c!=0)return c}
        return 0
    }
}

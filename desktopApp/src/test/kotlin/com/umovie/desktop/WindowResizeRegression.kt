package com.umovie.desktop

import java.awt.Dimension
import java.awt.Rectangle

fun main() {
    val r = Rectangle(-200, 100, 800, 600)
    val min = Dimension(360, 240)
    val expected = mapOf(
        "n" to Rectangle(-200,130,800,570), "s" to Rectangle(-200,100,800,630),
        "e" to Rectangle(-200,100,850,600), "w" to Rectangle(-150,100,750,600),
        "ne" to Rectangle(-200,130,850,570), "nw" to Rectangle(-150,130,750,570),
        "se" to Rectangle(-200,100,850,630), "sw" to Rectangle(-150,100,750,630)
    )
    for ((e, b) in expected) check(WindowResize.bounds(r,e,50,30,min)==b) { e }
    check(WindowResize.bounds(r,"nw",1000,1000,min)==Rectangle(240,460,360,240))
    check(WindowResize.bounds(r,"se",-1000,-1000,min)==Rectangle(-200,100,360,240))
    check(r==Rectangle(-200,100,800,600))
    println("PASS eight resize directions, minimum sizes, opposite-edge anchoring, negative monitor coordinates")
}

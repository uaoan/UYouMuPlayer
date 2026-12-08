package com.umovie.desktop

import java.awt.Dimension
import java.awt.Rectangle

/** AWT coordinates (logical pixels), independent of WebView2 and monitor DPI. */
internal object WindowResize {
    val edges = setOf("n", "s", "e", "w", "ne", "nw", "se", "sw")
    fun bounds(original: Rectangle, edge: String, dx: Int, dy: Int, minimum: Dimension): Rectangle {
        require(edge in edges)
        val r = Rectangle(original)
        if ('e' in edge) r.width = (original.width + dx).coerceAtLeast(minimum.width)
        if ('s' in edge) r.height = (original.height + dy).coerceAtLeast(minimum.height)
        if ('w' in edge) {
            r.width = (original.width - dx).coerceAtLeast(minimum.width)
            r.x = original.x + original.width - r.width
        }
        if ('n' in edge) {
            r.height = (original.height - dy).coerceAtLeast(minimum.height)
            r.y = original.y + original.height - r.height
        }
        return r
    }
}

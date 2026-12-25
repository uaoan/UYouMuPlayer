package com.github.avbox.osc.util

object Probe {
    @JvmStatic fun <T> call(name: String, block: () -> T): T = block()
    @JvmStatic fun <T> step(name: String, block: () -> T): T = block()
}

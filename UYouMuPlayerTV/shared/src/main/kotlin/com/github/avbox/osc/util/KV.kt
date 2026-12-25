package com.github.avbox.osc.util

import java.util.concurrent.ConcurrentHashMap

object KV {
    private val map = ConcurrentHashMap<String, String>()

    @JvmStatic fun get(key: String, defaultValue: String): String = map[key] ?: defaultValue
    @JvmStatic fun get(key: String, defaultValue: Boolean): Boolean = map[key]?.toBoolean() ?: defaultValue
    @JvmStatic fun get(key: String, defaultValue: Int): Int = map[key]?.toIntOrNull() ?: defaultValue
    @JvmStatic fun put(key: String, value: String?) { map[key] = value.orEmpty() }
    @JvmStatic fun put(key: String, value: Boolean) { map[key] = value.toString() }
    @JvmStatic fun put(key: String, value: Int) { map[key] = value.toString() }
    @JvmStatic fun delete(key: String) { map.remove(key) }
}

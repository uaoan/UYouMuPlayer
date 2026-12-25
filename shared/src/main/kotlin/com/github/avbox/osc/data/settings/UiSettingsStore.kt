package com.github.avbox.osc.data.settings

data class UiSettingsSnapshot(val dohIndex: Int = 0)

object UiSettingsStore {
    @Volatile
    var current: UiSettingsSnapshot = UiSettingsSnapshot()
        private set

    @JvmStatic
    fun setDohIndex(index: Int) {
        current = UiSettingsSnapshot(index)
    }
}

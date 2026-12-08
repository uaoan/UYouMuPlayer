package com.umovie.desktop

/** Native pixel dimensions only; never mix AWT/SWT logical units here. */
internal data class ClientPixels(val width: Int, val height: Int) {
    val usable get() = width > 1 && height > 1
}

/** One sizing pass. Called on SWT's UI thread; the next pass samples the latest native peer. */
internal object NativeViewportFit {
    fun sync(parent: Long, shell: Long, browser: Long?, read: (Long) -> ClientPixels?, resize: (Long, ClientPixels) -> Unit) {
        val target = read(parent)?.takeIf { it.usable } ?: return
        if (read(shell) != target) resize(shell, target)
        if (browser != null) {
            // Read the shell's committed client rect again, rather than a potentially
            // stale AWT event or a converted logical size. Retried next frame if delayed.
            val area = read(shell)?.takeIf { it.usable } ?: return
            if (read(browser) != area) resize(browser, area)
        }
    }
}

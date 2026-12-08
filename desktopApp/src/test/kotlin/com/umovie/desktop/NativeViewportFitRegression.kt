package com.umovie.desktop

/** Headless mock native HWND geometry; not a Windows/WebView2 integration test. */
fun main() {
    val parent = 1L
    val shell = 2L
    val browser = 3L
    val sizes = mutableMapOf(parent to ClientPixels(1200, 800), shell to ClientPixels(1200, 800), browser to ClientPixels(1200, 800))
    val changes = mutableListOf<Pair<Long, ClientPixels>>()
    fun sync() = NativeViewportFit.sync(parent, shell, browser, sizes::get) { hwnd, size ->
        changes += hwnd to size
        sizes[hwnd] = size
    }
    // Before release: multiple successive changes must fill both HWNDs immediately.
    for (target in listOf(ClientPixels(1260, 820), ClientPixels(1400, 960), ClientPixels(1920, 1080), ClientPixels(1100, 700))) {
        sizes[parent] = target
        changes.clear()
        sync()
        check(sizes[shell] == target && sizes[browser] == target)
        check(changes == listOf(shell to target, browser to target))
    }
    println("PASS simulated live grow/shrink fills shell and browser on every size sample")
    changes.clear(); sync(); check(changes.isEmpty())
    println("PASS unchanged native sizes cause no redundant resize")
    sizes[browser] = ClientPixels(900, 500); sync()
    check(changes == listOf(browser to sizes[parent]))
    println("PASS stale browser corrected even when shell already matches parent")
    // An async native peer commit is recovered on the next tick while still dragging.
    sizes[parent] = ClientPixels(1800, 1125)
    changes.clear()
    NativeViewportFit.sync(parent, shell, browser, sizes::get) { hwnd, size -> changes += hwnd to size }
    check(changes == listOf(shell to sizes[parent]))
    sizes[shell] = sizes.getValue(parent); changes.clear(); sync()
    check(sizes[browser] == sizes[parent] && changes == listOf(browser to sizes[parent]))
    println("PASS delayed native commit catches up on next sample")
    changes.clear(); sizes[parent] = ClientPixels(0, 0); sync(); check(changes.isEmpty())
    println("PASS minimized/zero client area skipped")
}

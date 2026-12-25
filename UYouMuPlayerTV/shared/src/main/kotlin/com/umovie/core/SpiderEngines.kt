package com.umovie.core

import com.github.catvod.crawler.JarLoader
import com.github.catvod.crawler.JsLoader

/** Mirrors AVBox SpiderLoader's single shared jarLoader / jsLoader instances. */
object SpiderEngines {
    val jarLoader: JarLoader by lazy { JarLoader() }
    val jsLoader: JsLoader by lazy { JsLoader() }
}

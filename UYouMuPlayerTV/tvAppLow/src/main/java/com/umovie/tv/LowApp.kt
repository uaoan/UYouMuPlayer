package com.umovie.tv

import android.app.Application
import android.content.Context
import androidx.multidex.MultiDex

class LowApp : Application() {
    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        MultiDex.install(base)
    }
}

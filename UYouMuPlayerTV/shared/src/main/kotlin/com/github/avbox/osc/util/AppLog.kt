package com.github.avbox.osc.util

object AppLog {
    @JvmStatic fun i(msg: String?) { log("I", msg, null) }
    @JvmStatic fun debugI(msg: String?) { log("D", msg, null) }
    @JvmStatic fun d(msg: String?) { log("D", msg, null) }
    @JvmStatic fun d(tag: String?, msg: String?) { log("D", (tag ?: "TVBox") + ": " + (msg ?: ""), null) }
    @JvmStatic fun e(msg: String?) { log("E", msg, null) }
    @JvmStatic fun e(tag: String?, tr: Throwable?) { log("E", tag, tr) }
    @JvmStatic fun e(tag: String?, msg: String?, tr: Throwable?) { log("E", (tag ?: "TVBox") + ": " + (msg ?: ""), tr) }
    @JvmStatic fun longI(prefix: String?, msg: String?) { log("I", (prefix ?: "") + " " + (msg ?: ""), null) }
    @JvmStatic fun longE(prefix: String?, msg: String?) { log("E", (prefix ?: "") + " " + (msg ?: ""), null) }

    private fun log(level: String, msg: String?, tr: Throwable?) {
        try {
            if (level == "E") android.util.Log.e("AVBox", msg ?: "", tr)
            else android.util.Log.i("AVBox", msg ?: "")
        } catch (ignored: Throwable) {
        }
        val suffix = if (tr != null) " | " + tr.javaClass.simpleName + ": " + tr.message else ""
        if (level == "E") System.err.println("[AVBox] " + (msg ?: "") + suffix) else println("[AVBox] " + (msg ?: "") + suffix)
    }
}

package com.github.avbox.osc.util

import android.app.Activity
import java.util.concurrent.CopyOnWriteArrayList

class ActivityStack private constructor() {
    @Volatile
    var current: Activity? = null

    private val stack = CopyOnWriteArrayList<Activity>()

    fun addActivity(activity: Activity) {
        if (!stack.contains(activity)) stack.add(activity)
        current = activity
    }

    fun isActivity(): Boolean = current != null || stack.isNotEmpty()

    fun currentActivity(): Activity? = current ?: stack.lastOrNull()

    fun removeActivity(activity: Activity) {
        stack.remove(activity)
        if (current === activity) current = stack.lastOrNull()
    }

    fun getActivity(cls: Class<*>): Activity? {
        val cur = currentActivity()
        if (cur != null && cur.javaClass == cls) return cur
        for (i in stack.size - 1 downTo 0) {
            val a = stack[i]
            if (a.javaClass == cls) return a
        }
        return null
    }

    fun finishActivity(activity: Activity) {
        removeActivity(activity)
        runCatching { activity.finish() }
    }

    fun finishAllActivity() {
        val copy = stack.toList()
        stack.clear()
        current = null
        for (a in copy) runCatching { a.finish() }
    }

    companion object {
        private val instance = ActivityStack()
        @JvmStatic fun getInstance(): ActivityStack = instance
    }
}

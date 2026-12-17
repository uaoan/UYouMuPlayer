package com.umovie.desktop

import java.io.File
import org.eclipse.swt.SWT
import org.eclipse.swt.widgets.DirectoryDialog
import org.eclipse.swt.widgets.FileDialog
import org.eclipse.swt.internal.ole.win32.COM
import org.eclipse.swt.internal.ole.win32.IFileDialog
import org.eclipse.swt.internal.ole.win32.IShellItem
import org.eclipse.swt.internal.ole.win32.IShellItemArray
import org.eclipse.swt.internal.win32.OS
import org.eclipse.swt.widgets.Display
import org.eclipse.swt.widgets.Shell

/** Called only on the SWT display thread. Uses Windows native Explorer dialogs, never Swing file choosers. */
internal object NativeOpenDialog {
    fun choose(owner:Shell,title:String,folders:Boolean,multiple:Boolean,accept:String,initial:File?):Array<File> {
        if (folders) {
            if (multiple) return chooseFolders(owner, title, initial)
            val dialog = DirectoryDialog(owner, SWT.APPLICATION_MODAL).apply {
                text = title
                message = "请选择文件夹"
                initial?.takeIf { it.isDirectory }?.let { filterPath = it.absolutePath }
            }
            return dialog.open()?.let { arrayOf(File(it)) } ?: emptyArray()
        }
        val extensions=linkedSetOf<String>()
        val lower=accept.lowercase()
        if("zip" in lower)extensions.add("*.zip")
        if("m3u" in lower){extensions.add("*.m3u");extensions.add("*.m3u8")}
        if("txt" in lower)extensions.add("*.txt")
        if("json" in lower)extensions.add("*.json")
        if("javascript" in lower||".js" in lower.replace(".json",""))extensions.add("*.js")
        val dialog=FileDialog(owner,SWT.OPEN or (if(multiple)SWT.MULTI else SWT.NONE)).apply {
            text=title
            if(extensions.isNotEmpty()){filterExtensions=arrayOf(extensions.joinToString(";"),"*.*");filterNames=arrayOf("支持的文件 (${extensions.joinToString(", ")})","所有文件 (*.*)")}
            else {filterExtensions=arrayOf("*.*");filterNames=arrayOf("所有文件 (*.*)")}
            if(initial?.isDirectory==true)filterPath=initial.absolutePath
        }
        val first=dialog.open() ?: return emptyArray()
        return if(multiple)dialog.fileNames.map{File(it).let { f -> if(f.isAbsolute) f else File(dialog.filterPath,it) }}.toTypedArray().ifEmpty{arrayOf(File(first))} else arrayOf(File(first))
    }

    // SWT's DirectoryDialog in 3.128 only exposes GetResult. Use the same native
    // Common Item Dialog with the folder and multi-selection options enabled together.
    private fun chooseFolders(owner: Shell, title: String, initial: File?): Array<File> {
        val ptr = LongArray(1)
        checkHr(COM.CoCreateInstance(COM.CLSID_FileOpenDialog, 0L, COM.CLSCTX_INPROC_SERVER, COM.IID_IFileOpenDialog, ptr), "创建文件夹选择窗口")
        val dialog = IFileDialog(ptr[0])
        try {
            val options = IntArray(1)
            checkHr(dialog.GetOptions(options), "读取选择窗口设置")
            checkHr(dialog.SetOptions(options[0] or OS.FOS_PICKFOLDERS or OS.FOS_ALLOWMULTISELECT or OS.FOS_FORCEFILESYSTEM or OS.FOS_NOCHANGEDIR), "启用文件夹多选")
            checkHr(dialog.SetTitle(("$title（Ctrl 多选 / Shift 连选 / Ctrl+A 全选）\u0000").toCharArray()), "设置选择窗口标题")
            initial?.takeIf { it.isDirectory }?.let { dir ->
                if (COM.SHCreateItemFromParsingName((dir.absolutePath + "\u0000").toCharArray(), 0L, COM.IID_IShellItem, ptr) == COM.S_OK) {
                    val item = IShellItem(ptr[0])
                    try { dialog.SetFolder(item) } finally { item.Release() }
                }
            }
            val display = owner.display
            // Match SWT FileDialog's external Windows event loop bookkeeping. This
            // field is package-private in the pinned SWT 3.128 Windows implementation.
            val loopField = Display::class.java.getDeclaredField("externalEventLoop").apply { isAccessible = true }
            val previous = loopField.getBoolean(display)
            val root = OS.GetAncestor(owner.handle, OS.GA_ROOT)
            val hr = try {
                loopField.setBoolean(display, true)
                display.sendPreExternalEventDispatchEvent()
                dialog.Show(if (root != 0L) root else owner.handle)
            } finally {
                loopField.setBoolean(display, previous)
                display.sendPostExternalEventDispatchEvent()
            }
            if (hr == OS.HRESULT_FROM_WIN32(OS.ERROR_CANCELED)) return emptyArray()
            checkHr(hr, "选择文件夹")
            checkHr(dialog.GetResults(ptr), "获取所选文件夹")
            val items = IShellItemArray(ptr[0])
            try {
                val count = IntArray(1)
                checkHr(items.GetCount(count), "获取文件夹数量")
                val paths = linkedSetOf<File>()
                for (i in 0 until count[0]) {
                    checkHr(items.GetItemAt(i, ptr), "读取第 ${i+1} 个文件夹")
                    val item = IShellItem(ptr[0])
                    try {
                        checkHr(item.GetDisplayName(OS.SIGDN_FILESYSPATH, ptr), "获取文件夹路径")
                        val address = ptr[0]
                        try {
                            val chars = CharArray(OS.wcslen(address))
                            OS.MoveMemory(chars, address, chars.size * 2)
                            paths.add(File(String(chars)))
                        } finally { OS.CoTaskMemFree(address) }
                    } finally { item.Release() }
                }
                return paths.toTypedArray()
            } finally { items.Release() }
        } finally { dialog.Release() }
    }

    private fun checkHr(hr: Int, action: String) {
        check(hr >= 0) { "$action 失败（0x${Integer.toHexString(hr)}）" }
    }

}

package com.umovie.desktop

import com.googlecode.d2j.dex.Dex2jar
import org.objectweb.asm.ClassReader
import org.objectweb.asm.ClassVisitor
import org.objectweb.asm.ClassWriter
import org.objectweb.asm.MethodVisitor
import org.objectweb.asm.Opcodes
import java.io.File
import java.net.URLClassLoader
import java.util.zip.ZipFile

/** 在 Windows(JVM) 端把 Android dex 爬虫插件转换为 JVM 字节码并加载。 */
object TvboxJvmLoader {
    private const val X_CLASS = "com.github.catvod.spider.merge.x.c"
    private const val X_INTERNAL = "com/github/catvod/spider/merge/x/c"
    private const val X_DESC = "(Ljava/lang/String;Ljava/util/HashMap;Ljava/util/Map;)Ljava/lang/String;"

    fun classLoader(jarFile: File): ClassLoader {
        val out = File(jarFile.parentFile, jarFile.nameWithoutExtension + ".jvm.jar")
        if (!out.isFile || out.length() < 64 || out.lastModified() < jarFile.lastModified()) {
            val dex = ZipFile(jarFile).use { z ->
                val e = z.getEntry("classes.dex") ?: z.getEntry("classes2.dex")
                    ?: throw IllegalStateException("插件内未找到 classes.dex")
                z.getInputStream(e).use { it.readBytes() }
            }
            val tmp = File(jarFile.parentFile, jarFile.nameWithoutExtension + ".jvm.tmp")
            Dex2jar.from(dex).to(tmp.toPath())
            if (out.exists()) out.delete()
            if (!tmp.renameTo(out)) { tmp.copyTo(out, true); tmp.delete() }
        }
        return object : URLClassLoader(arrayOf(out.toURI().toURL()), TvboxJvmLoader::class.java.classLoader) {
            override fun findClass(name: String): Class<*> {
                if (name == X_CLASS) {
                    val path = name.replace('.', '/') + ".class"
                    val raw = findResource(path)?.openStream()?.use { it.readBytes() }
                    if (raw != null) {
                        runCatching {
                            val fixed = transform(raw)
                            return defineClass(name, fixed, 0, fixed.size)
                        }
                    }
                }
                return super.findClass(name)
            }
        }
    }

    /** 给爬虫公共 HTTP 方法加一层兜底：B 站旧搜索接口在 JVM 被风控时自动改用 all/v2 并转换结构。 */
    private fun transform(raw: ByteArray): ByteArray {
        val cw = ClassWriter(ClassWriter.COMPUTE_MAXS)
        val cv = object : ClassVisitor(Opcodes.ASM9, cw) {
            override fun visitMethod(access: Int, name: String, desc: String, signature: String?, exceptions: Array<out String>?): MethodVisitor {
                val target = name == "x" && desc == X_DESC
                val mv = super.visitMethod(access, if (target) "x_orig" else name, desc, signature, exceptions)
                if (!target) return mv
                return object : MethodVisitor(Opcodes.ASM9, mv) {
                    override fun visitMethodInsn(opcode: Int, owner: String, n: String, d: String, itf: Boolean) {
                        val renamed = if (owner == X_INTERNAL && n == "x" && d == X_DESC) "x_orig" else n
                        super.visitMethodInsn(opcode, owner, renamed, d, itf)
                    }
                    override fun visitEnd() {
                        super.visitEnd()
                        // fn x(url, headers, params) { return TvboxBiliFix.maybeFix(url, headers, x_orig(url, headers, params)); }
                        val w = cw.visitMethod(access, "x", desc, signature, exceptions)
                        w.visitCode()
                        w.visitVarInsn(Opcodes.ALOAD, 0)
                        w.visitVarInsn(Opcodes.ALOAD, 1)
                        w.visitVarInsn(Opcodes.ALOAD, 2)
                        w.visitMethodInsn(Opcodes.INVOKESTATIC, X_INTERNAL, "x_orig", X_DESC, false)
                        w.visitVarInsn(Opcodes.ASTORE, 3)
                        w.visitVarInsn(Opcodes.ALOAD, 0)
                        w.visitVarInsn(Opcodes.ALOAD, 1)
                        w.visitVarInsn(Opcodes.ALOAD, 3)
                        w.visitMethodInsn(Opcodes.INVOKESTATIC, "com/umovie/desktop/TvboxBiliFix", "maybeFix", "(Ljava/lang/String;Ljava/util/HashMap;Ljava/lang/String;)Ljava/lang/String;", false)
                        w.visitInsn(Opcodes.ARETURN)
                        w.visitMaxs(0, 0)
                        w.visitEnd()
                    }
                }
            }
        }
        ClassReader(raw).accept(cv, 0)
        return cw.toByteArray()
    }
}

import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    kotlin("jvm")
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

/**
 * 安装向导现在是一个“瘦 jar”：不再自带 JRE、也不内置 payload。
 * 单文件安装包里的 payload 会解压出优幕本体（含 runtime/），
 * 向导直接用这份 runtime 启动，所以体积只比免安装版大一点点。
 */
dependencies {
    implementation("org.json:json:20240303")
    implementation("org.eclipse.platform:org.eclipse.swt.win32.win32.x86_64:3.128.0") {
        exclude(group = "org.eclipse.platform", module = "org.eclipse.swt")
    }
}

tasks.named<Jar>("jar") {
    archiveFileName.set("installer.jar")
    manifest {
        attributes["Main-Class"] = "com.umovie.installer.MainKt"
    }
}

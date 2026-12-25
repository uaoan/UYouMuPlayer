import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.compose.desktop.application.dsl.TargetFormat

plugins {
    kotlin("jvm")
    kotlin("plugin.compose")
    id("org.jetbrains.compose")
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

sourceSets {
    main {
        resources.srcDir(rootProject.file("ui"))
    }
}

dependencies {
    implementation(project(":shared"))
    implementation(files("libs/jna-5.19.1.jar"))
    implementation("wang.harlon.quickjs:wrapper-java:3.2.3")
    implementation("org.nanohttpd:nanohttpd:2.3.1")
    implementation("com.squareup.okhttp3:okhttp-dnsoverhttps:4.12.0")
    implementation("io.github.dokar3:quickjs-kt-jvm:1.0.0-alpha13")
    implementation(compose.desktop.currentOs)
    implementation("org.json:json:20240303")
    implementation("de.femtopedia.dex2jar:dex-tools:2.4.28")
    implementation("org.eclipse.platform:org.eclipse.swt.win32.win32.x86_64:3.128.0") {
        exclude(group = "org.eclipse.platform", module = "org.eclipse.swt")
    }
}

compose.desktop {
    application {
        mainClass = "com.umovie.desktop.MainKt"
        jvmArgs("-Xverify:none")
        nativeDistributions {
            targetFormats(TargetFormat.Exe, TargetFormat.AppImage)
            packageName = "优幕"
            packageVersion = "1.1.0"
            description = "优幕 - 影视播放器"
            vendor = "优幕"
            modules("java.datatransfer", "java.desktop", "java.instrument", "java.logging", "java.net.http", "java.prefs", "java.xml", "jdk.crypto.ec", "jdk.unsupported", "jdk.zipfs")
            windows {
                iconFile.set(project.file("src/main/resources/youmu.ico"))
                upgradeUuid = "5660defd-a51b-4c3b-ac10-58e227e7d647"
                console = false
                dirChooser = true
                perUserInstall = true
                shortcut = true
                menu = true
                menuGroup = "优幕"
            }
        }
    }
}

tasks.register<JavaExec>("moduleTest") {
    group = "verification"
    description = "Headless runtime self-test for the module engine"
    classpath = sourceSets["main"].runtimeClasspath
    mainClass.set("com.umovie.desktop.ModuleTestKt")
}

// Explicit network diagnostic; do not invoke at startup or during normal installation.
tasks.register<JavaExec>("sourceAudit") {
    group = "verification"
    description = "Check categories and first catalog page of locally enabled modules"
    classpath = sourceSets["main"].runtimeClasspath
    mainClass.set("com.umovie.desktop.SourceAuditKt")
}

tasks.register<JavaExec>("tvboxProbe") {
    classpath = sourceSets["main"].runtimeClasspath
    mainClass.set("com.umovie.desktop.TvboxProbeKt")
    jvmArgs("-Xverify:none")
    args = (project.findProperty("probeArgs") as String? ?: "").split("\u001f").filter { it.isNotEmpty() }
}

tasks.register<JavaExec>("tvboxConfigProbe") {
    classpath = sourceSets["main"].runtimeClasspath
    mainClass.set("com.umovie.desktop.TvboxConfigProbeKt")
    jvmArgs("-Xverify:none")
    args = (project.findProperty("probeCfgArgs") as String? ?: "").split("\u001f").filter { it.isNotEmpty() }
}

tasks.register<JavaExec>("sniffProbe") {
    classpath = sourceSets["main"].runtimeClasspath
    mainClass.set("com.umovie.desktop.SniffProbeKt")
}

// Windows playback kernels (libVLC / MPV / VLC) are downloaded on demand from remote JSON, not bundled.

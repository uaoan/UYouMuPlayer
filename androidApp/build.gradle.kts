import java.util.Properties

plugins {
    id("com.android.application")
    kotlin("android")
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) keystorePropsFile.inputStream().use { load(it) }
}

// The supplied launchers are source-controlled APK inputs; no network or Node ZIP is needed at build time.
val logvarLaunchers = project.file("src/main/jniLibs")
val logvarPython = providers.gradleProperty("logvarPython").orElse(if (System.getProperty("os.name").startsWith("Windows")) "python" else "python3")
check(!providers.gradleProperty("skipLogvarNode").orNull.toBoolean()) { "不允许跳过内置 Node 启动器。" }
val verifyLogvarLaunchers by tasks.registering(Exec::class) {
    commandLine(logvarPython.get(), rootProject.file("tools/prepare_logvar_android.py").absolutePath, "--source", logvarLaunchers.absolutePath)
    inputs.dir(logvarLaunchers)
    inputs.file(rootProject.file("tools/prepare_logvar_android.py"))
}

android {
    namespace = "com.umovie.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.umovie.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 24
        // Both Android ABIs published by the dependency server; never package a Windows PE.
        ndk { abiFilters += setOf("arm64-v8a", "armeabi-v7a") }
        versionName = "1.0.5"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    sourceSets["main"].assets.srcDirs(rootProject.file("ui"), "src/main/assets")

    packaging {
        jniLibs.useLegacyPackaging = true
        jniLibs.keepDebugSymbols += "**/liblogvar_node.so"
        resources.excludes += setOf(
            "/META-INF/{AL2.0,LGPL2.1}",
            "/META-INF/DEPENDENCIES",
            "/META-INF/INDEX.LIST",
            "META-INF/versions/9/OSGI-INF/MANIFEST.MF"
        )
    }

    signingConfigs {
        if (keystorePropsFile.exists()) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystorePropsFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
}

tasks.named("preBuild") { dependsOn(verifyLogvarLaunchers) }
// Check the supplied files before native-library merging, including incremental builds.
tasks.matching { it.name.startsWith("merge") && (it.name.endsWith("Assets") || it.name.endsWith("JniLibFolders") || it.name.endsWith("NativeLibs")) }.configureEach {
    dependsOn(verifyLogvarLaunchers)
}
// Reject incomplete APKs rather than shipping a player that cannot launch Node.
// The project produces universal ARM APKs (no ABI splits).
tasks.matching { it.name == "assembleDebug" || it.name == "assembleRelease" }.configureEach {
    doLast {
        val variant = name.removePrefix("assemble").lowercase()
        val apks = layout.buildDirectory.dir("outputs/apk/$variant").get().asFile.walkTopDown().filter { it.isFile && it.extension == "apk" }.toList()
        check(apks.isNotEmpty()) { "未找到 APK，无法校验 LogVar Node 打包结果" }
        apks.forEach { apk ->
            val result = ProcessBuilder(logvarPython.get(), rootProject.file("tools/prepare_logvar_android.py").absolutePath,
                "--source", logvarLaunchers.absolutePath, "--verify-apk", apk.absolutePath).inheritIO().start()
            check(result.waitFor() == 0) { "APK 内置 Node 校验失败：${apk.name}。请勿安装此 APK。" }
        }
    }
}

dependencies {
    implementation(project(":shared"))
    implementation("io.github.dokar3:quickjs-kt-android:1.0.0-alpha13")
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.5.1")
    implementation("androidx.media3:media3-datasource-okhttp:1.5.1")
    implementation("androidx.activity:activity:1.9.3")
    implementation("androidx.core:core:1.15.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
import java.util.Properties

plugins {
    id("com.android.application")
    kotlin("android")
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) keystorePropsFile.inputStream().use { load(it) }
}

android {
    namespace = "com.umovie.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.umovie.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 33
        // Both Android ABIs published by the dependency server; never package a Windows PE.
        ndk { abiFilters += setOf("arm64-v8a", "armeabi-v7a") }
        versionName = "1.1.0"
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

dependencies {
    implementation(project(":shared"))
    implementation("io.github.dokar3:quickjs-kt-android:1.0.0-alpha13")
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.5.1")
    implementation("androidx.media3:media3-exoplayer-dash:1.5.1")
    implementation("androidx.media3:media3-datasource-okhttp:1.5.1")
    implementation("wang.harlon.quickjs:wrapper-android:3.2.3")
    implementation("wang.harlon.quickjs:wrapper-java:3.2.3")
    // ijkplayer: Java API + modern 16 KB page-size compatible, trimmed ARM-only native libs in src/main/jniLibs.
    implementation(files("libs/ijkplayer-java-0.8.8.jar"))
    implementation(files("libs/librmtp-client.jar"))
    implementation("com.tencent:mmkv:2.4.3")
    implementation("androidx.activity:activity:1.9.3")
    implementation("androidx.core:core:1.15.0")
    // Umeng+ U-App analytics (APPID: 6b28ef8c0d31d875f4fb85b6)
    implementation("com.umeng.umsdk:common:10.0.2")
    implementation("com.umeng.umsdk:asms:1.8.7.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}



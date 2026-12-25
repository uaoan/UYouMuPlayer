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

dependencies {
    api("com.squareup.okhttp3:okhttp:4.12.0")
    api("org.mozilla:rhino:1.8.0")
    api("org.jsoup:jsoup:1.18.3")
    api("com.google.code.gson:gson:2.11.0")
    api("com.google.zxing:core:3.5.4")
    api("org.nanohttpd:nanohttpd:2.3.1")
    implementation("com.squareup.okhttp3:okhttp-dnsoverhttps:4.12.0")
    compileOnly("wang.harlon.quickjs:wrapper-java:3.2.3")
    api("org.apache.logging.log4j:log4j-api:2.24.3")
    compileOnly("io.github.dokar3:quickjs-kt-jvm:1.0.0-alpha13")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")
    compileOnly("org.json:json:20240303")
    compileOnly(files("libs/android-stubs.jar"))
    compileOnly(files("libs/thunder.jar"))
    api("com.thoughtworks.xstream:xstream:1.4.21")
    api("commons-io:commons-io:2.22.0")
    implementation("com.googlecode.juniversalchardet:juniversalchardet:1.0.3")
}
// Native LAN integration test; test-only JSON dependency, no extra app runtime dependency.
dependencies { testImplementation("org.json:json:20240303") }
tasks.register<JavaExec>("lanTransferIntegration") {
    group = "verification"
    description = "Headless LAN copy/move, pairing and viewing-data integration test"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.LanTransferIntegrationKt")
}

tasks.register<JavaExec>("repositoryRefreshIntegration") {
    group = "verification"
    description = "Real local HTTP repository refresh and install integration test"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.RepositoryRefreshIntegrationKt")
}

tasks.register<JavaExec>("watchTogetherIntegration") {
    group = "verification"
    description = "Real LAN watch-room pairing, bidirectional messages and disconnect integration test"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.WatchTogetherIntegrationKt")
}

 tasks.register<JavaExec>("moduleBundleIntegration") {
    group = "verification"
    description = "ZIP module bundle round-trip integration test"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.ModuleBundleIntegrationKt")
}

tasks.register<JavaExec>("downloadDirectoryIntegration") {
    group = "verification"
    description = "Persistent download destination, legacy tasks and cross-directory import regression"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.DownloadDirectoryIntegrationKt")
}

tasks.register<JavaExec>("downloadMigrationSmoke") {
    group = "verification"
    description = "Real filesystem migration copy, integrity, pause/resume/cancel"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.DownloadMigrationSmokeKt")
}
tasks.register<JavaExec>("downloadMigrationIntegration") {
    group = "verification"
    description = "DownloadCenter MP4/HLS migration, persistent paths and HTTP playback"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.DownloadMigrationIntegrationKt")
}

tasks.register<JavaExec>("liveSourceDataIntegration") {
    group = "verification"
    description = "Persistent custom live sources and bounded ZIP/JSON round-trip"
    dependsOn("testClasses")
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.LiveSourceDataIntegrationKt")
}

tasks.register<JavaExec>("themeSwitchIntegration") {
    group = "verification"
    description = "Theme package install/list/CSS and remote themeSwitch on/off backup-restore integration test"
    dependsOn("testClasses")
    workingDir = rootProject.projectDir
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("com.umovie.core.ThemeSwitchIntegrationKt")
}


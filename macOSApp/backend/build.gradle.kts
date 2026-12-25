plugins { kotlin("jvm") version "2.1.20"; application }
kotlin { jvmToolchain(17) }
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}
sourceSets {
    main {
        kotlin.srcDir("../../shared/src/main/kotlin")
        java.srcDir("../../desktopApp/src/main/java")
        resources.srcDir("../../shared/src/main/resources")
    }
}
dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:okhttp-dnsoverhttps:4.12.0")
    implementation("org.mozilla:rhino:1.8.0")
    implementation("org.jsoup:jsoup:1.18.3")
    implementation("com.google.code.gson:gson:2.11.0")
    implementation("com.google.zxing:core:3.5.4")
    implementation("org.apache.logging.log4j:log4j-api:2.24.3")
    implementation("com.thoughtworks.xstream:xstream:1.4.21")
    implementation("commons-io:commons-io:2.22.0")
    implementation("com.googlecode.juniversalchardet:juniversalchardet:1.0.3")
    implementation("wang.harlon.quickjs:wrapper-java:3.2.3")
    implementation("org.nanohttpd:nanohttpd:2.3.1")
    implementation("de.femtopedia.dex2jar:dex-tools:2.4.28")
    implementation("io.github.dokar3:quickjs-kt-jvm:1.0.0-alpha13")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")
    implementation("org.json:json:20240303")
    compileOnly(files("../../shared/libs/android-stubs.jar"))
    compileOnly(files("../../shared/libs/thunder.jar"))
}
application {
    mainClass.set("com.umovie.apple.MainKt")
    applicationDefaultJvmArgs = listOf("-Xverify:none", "-Xms64m", "-Xmx1536m")
}

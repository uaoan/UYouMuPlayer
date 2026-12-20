plugins { kotlin("jvm") version "2.1.20"; application }
// Run javac/kotlinc on the JDK that invoked Gradle (CI uses JDK 21, which also matches shared/libs/android-stubs.jar).
// Target bytecode stays at Java 17 so the bundled jlink runtime runs the same classes on macOS 12+.
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}
kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}
sourceSets {
    main {
        kotlin.srcDir("../../shared/src/main/kotlin")
        java.srcDir("../../shared/src/main/java")
        resources.srcDir("../../shared/src/main/resources")
    }
}
dependencies {
    compileOnly(files("../../shared/libs/android-stubs.jar"))
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.mozilla:rhino:1.8.0")
    implementation("org.jsoup:jsoup:1.18.3")
    implementation("io.github.dokar3:quickjs-kt-jvm:1.0.0-alpha13")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")
    implementation("org.json:json:20240303")
}
application { mainClass.set("com.umovie.apple.MainKt") }
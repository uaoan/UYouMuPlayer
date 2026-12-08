plugins { kotlin("jvm") version "2.1.20"; application }
kotlin { jvmToolchain(17) }
sourceSets { main { kotlin.srcDir("../../shared/src/main/kotlin"); resources.srcDir("../../shared/src/main/resources") } }
dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.mozilla:rhino:1.8.0")
    implementation("org.jsoup:jsoup:1.18.3")
    implementation("io.github.dokar3:quickjs-kt-jvm:1.0.0-alpha13")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0")
    implementation("org.json:json:20240303")
}
application { mainClass.set("com.umovie.apple.MainKt") }

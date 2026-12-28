plugins {
    java
}

val mindustryJarPath: String = (project.findProperty("mindustryJar") as String?)
    ?: "../runtime/jars/server-release.jar"

val mindustryJar = file(mindustryJarPath)

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    if (!mindustryJar.exists()) {
        throw GradleException(
            "找不到 Mindustry 依赖 JAR: ${mindustryJar.absolutePath}。请先将官方 v160.9 server-release.jar 放入 runtime/jars/ 或通过 -PmindustryJar=... 指定。"
        )
    }
    compileOnly(files(mindustryJar))
}

tasks.withType<JavaCompile>().configureEach {
    options.encoding = "UTF-8"
    options.release.set(17)
}

tasks.jar {
    archiveFileName.set("mindustry-mcp-bridge.jar")

    from(projectDir) {
        include("plugin.hjson")
    }
}

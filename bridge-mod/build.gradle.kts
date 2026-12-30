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
    testCompileOnly(files(mindustryJar))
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

val tmiSelfCheck = tasks.register<JavaExec>("tmiSelfCheck") {
    group = "verification"
    description = "运行 TMI 兼容性回归自检，不加载外部 TMI JAR。"
    dependsOn(tasks.named("testClasses"))
    classpath = sourceSets.named("test").get().runtimeClasspath + files(mindustryJar)
    mainClass.set("mindustrymcp.knowledge.TmiKnowledgeProviderSelfCheck")
}

val mineRoutingSelfCheck = tasks.register<JavaExec>("mineRoutingSelfCheck") {
    group = "verification"
    description = "运行梳状采矿路由状态、BuildPlan 门禁与静态方向合同自检。"
    dependsOn(tasks.named("testClasses"))
    classpath = sourceSets.named("test").get().runtimeClasspath + files(mindustryJar)
    mainClass.set("mindustrymcp.SmartPlannerHandlersSelfCheck")
}

val actionThrottleSelfCheck = tasks.register<JavaExec>("actionThrottleSelfCheck") {
    group = "verification"
    description = "运行联机操作节流器纯 Java 自检，不启动游戏或无头服务器。"
    dependsOn(tasks.named("testClasses"))
    classpath = sourceSets.named("test").get().runtimeClasspath + files(mindustryJar)
    mainClass.set("mindustrymcp.ActionThrottleSelfCheck")
}

val planningHandlersSelfCheck = tasks.register<JavaExec>("planningHandlersSelfCheck") {
    group = "verification"
    description = "运行 L2 规划 Bridge 的纯 DTO、四邻截断、过滤和桥链接自检。"
    dependsOn(tasks.named("testClasses"))
    classpath = sourceSets.named("test").get().runtimeClasspath + files(mindustryJar)
    mainClass.set("mindustrymcp.PlanningHandlersSelfCheck")
}

tasks.test {
    failOnNoDiscoveredTests = false
}

tasks.named("check") {
    dependsOn(tmiSelfCheck)
    dependsOn(mineRoutingSelfCheck)
    dependsOn(actionThrottleSelfCheck)
    dependsOn(planningHandlersSelfCheck)
}

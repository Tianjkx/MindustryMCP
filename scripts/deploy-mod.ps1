# 将构建好的 mindustry-mcp-bridge.jar 部署到隔离的服务端和/或客户端目录
param(
    [ValidateSet("all", "server", "client")]
    [string]$Target = "all"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$JarSrc = Join-Path $RepoRoot "bridge-mod\build\libs\mindustry-mcp-bridge.jar"

if (-not (Test-Path $JarSrc)) {
    throw "未找到构建产物: $JarSrc，请先编译 bridge-mod。"
}

if ($Target -in @("all", "server")) {
    $ServerMods = Join-Path $RepoRoot "runtime\server\config\mods"
    New-Item -ItemType Directory -Force -Path $ServerMods | Out-Null
    Copy-Item -Force $JarSrc (Join-Path $ServerMods "mindustry-mcp-bridge.jar")
    Write-Output "已部署到隔离服务端: $ServerMods\mindustry-mcp-bridge.jar"
}

if ($Target -in @("all", "client")) {
    $ClientMods = Join-Path $RepoRoot "runtime\client-data\Mindustry\mods"
    New-Item -ItemType Directory -Force -Path $ClientMods | Out-Null
    Copy-Item -Force $JarSrc (Join-Path $ClientMods "mindustry-mcp-bridge.jar")
    Write-Output "已部署到隔离客户端: $ClientMods\mindustry-mcp-bridge.jar"
}

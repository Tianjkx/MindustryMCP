# 启动纯净隔离的官方 Mindustry v160.9 无头服务端 (server-release.jar)
param(
    [switch]$GodMode
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ServerJar = Join-Path $RepoRoot "runtime\jars\server-release.jar"
$ServerDir = Join-Path $RepoRoot "runtime\server"
$BridgeFile = Join-Path $ServerDir "config\mindustry-mcp\bridge-info.json"

& (Join-Path $PSScriptRoot "deploy-mod.ps1") -Target server

if (-not (Test-Path $ServerJar)) {
    throw "未找到 server-release.jar: $ServerJar"
}

$env:MINDUSTRY_MCP_BRIDGE_FILE = $BridgeFile
$env:MINDUSTRY_MCP_GOD_MODE = if ($GodMode) { "true" } else { "false" }

Write-Output "启动隔离服务端 | 工作目录=$ServerDir | GodMode=$($env:MINDUSTRY_MCP_GOD_MODE)"
Push-Location $ServerDir
try {
    & java -jar $ServerJar
} finally {
    Pop-Location
}

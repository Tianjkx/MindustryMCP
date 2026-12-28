# 启动纯净隔离的官方 Mindustry v160.9 桌面客户端（独立 APPDATA，不触碰 Steam 存档和已有 Mod）
param(
    [switch]$GodMode
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ClientJar = Join-Path $RepoRoot "runtime\jars\Mindustry.jar"
$ClientData = Join-Path $RepoRoot "runtime\client-data"
$BridgeFile = Join-Path $ClientData "Mindustry\mindustry-mcp\bridge-info.json"

& (Join-Path $PSScriptRoot "deploy-mod.ps1") -Target client

if (-not (Test-Path $ClientJar)) {
    throw "未找到 Mindustry.jar: $ClientJar"
}

New-Item -ItemType Directory -Force -Path $ClientData | Out-Null
$env:APPDATA = $ClientData
$env:MINDUSTRY_MCP_BRIDGE_FILE = $BridgeFile
$env:MINDUSTRY_MCP_GOD_MODE = if ($GodMode) { "true" } else { "false" }

Write-Output "启动隔离客户端 | APPDATA=$ClientData | GodMode=$($env:MINDUSTRY_MCP_GOD_MODE)"
& java -jar $ClientJar

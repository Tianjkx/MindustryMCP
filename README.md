# MindustryMCP

面向 AI Agent 游玩 **Mindustry v8 (Build 160.9)** 的原版兼容 MCP 系统，采用 **「Java Bridge 插件 + TypeScript MCP Server」** 双层架构：

- **默认拟真模式**：限制在真实玩家语义下运行；仅在显式开启 `godMode` 时解锁调试/上帝模式工具。
- **纯净环境隔离**：基于官方 `v160.9` 的 `server-release.jar` 与 `Mindustry.jar`，独立存储于 `runtime/`，不会触碰本机 Steam 存档和已有第三方 Mod（后续可按需往隔离目录添加 Mod）。
- **零侵入 & 主线程安全**：Bridge 继承 `mindustry.mod.Plugin`（默认 `hidden: true`），所有世界读写经 `Core.app.post(...)` 调度回 Arc 主线程执行。

## 目录结构

```text
MindustryMCP/
├── bridge-mod/     # Java 17 Mindustry MCP Bridge 插件
├── mcp-server/     # TypeScript MCP Server (@modelcontextprotocol/sdk)
├── scripts/        # 部署、启动隔离服务端/客户端与端到端烟雾测试
└── runtime/        # (已 gitignore) 官方 jar 与隔离运行目录
```

## 当前已实现能力（Phase 0 ~ Phase 7，共 69 个 MCP 工具 + 2 个内置 Prompts）

- 运行时管理：`launch_server`、`launch_client`、`stop_runtime`、`get_runtime_logs`
- 连接与权限：`ping_bridge`、`get_server_info`、`set_god_mode`
- 状态、地图与战役：`get_status`、`get_game_state`、`get_resources`、`list_maps`、`load_map`、`list_sectors`、`play_sector`、`set_paused`
- 科技树与教学：`get_tech_tree`、`research_tech`、`dismiss_hints`（战役拟真模式严格拦截未解锁建造）
- 空间感知与百科：`get_map_overview`、`query_area`、`get_buildings`、`get_units`、`get_threats`、`get_content_info`
- 智能产线规划与自检：`route_conveyor`（A* 绕障 + 自动插 `junction`）、`auto_mine_vein`（4/4 满矿排钻头 + 自动拉线入核）、`inspect_logistics`（钻头悬空/断头带/空弹药炮台/缺电自检）
- 本地蓝图库工具（需用户自行准备蓝图文件）：`search_schematic_library`（支持按分类/尺寸/买得起/已解锁筛选）、`place_library_schematic`
- 拟真游玩与联机协作：`can_place`、`place_block`、`place_line`、`deconstruct_area`、`configure_block`、`write_logic`、`read_logic`、`link_logic`、`send_chat`、`get_chat_history`（含客户端 `ChatFragment` 系统广播读取）、`wait_ticks`
- AI 独立玩家账号客户端联机（可直连零 Mod 服务器/局域网房间）：`set_player_name`、`join_server`、`leave_server`、`player_status`、`player_move`、`player_mine`、`player_stop`、`get_build_plans`、`clear_build_plans`、`player_transfer_items`、`player_shoot_at`
- AI 虚拟化身（房主/服务端模式）：`avatar_spawn`、`avatar_status`、`avatar_move`、`avatar_mine`、`avatar_command`、`avatar_despawn`
- 蓝图 / RTS / 存档：`list_schematics`、`place_schematic`、`command_units`、`command_factory`、`save_game`、`load_save`、`list_saves`
- 视觉与视角（仅客户端窗口模式）：`capture_viewport`、`camera_look_at`
- 上帝/调试工具（需先开启 `godMode`）：`god_skip_wave`、`god_spawn_unit`、`god_set_items`
- 内置 MCP Prompts：`mindustry_serpulo_survival`、`mindustry_coop_mode`

## 本地蓝图库（可选）

干净检出不包含 `schematics-library/`。该目录由 `.gitignore` 排除，不会随仓库下载。要启用蓝图库，请将自己有权使用的 `.msch` 文件按来源放进本地源目录的第一层子目录，例如 `.local/schematic-sources/<来源名>/`；索引器会把第一层目录名记作来源。

使用 JDK 17 和与项目 Mindustry 版本匹配的 `runtime/jars/server-release.jar` 编译并运行索引器。下面的命令先把输出写入新的暂存目录，避免直接覆盖已有本地库：

```powershell
$serverJar = "runtime/jars/server-release.jar"
$classDir = ".local/schematic-indexer-classes"
New-Item -ItemType Directory -Force -Path ".local" | Out-Null
New-Item -ItemType Directory -Force -Path $classDir, ".local/schematic-sources" | Out-Null
if (-not (Test-Path $serverJar)) { throw "请先准备与项目 Mindustry 版本匹配的 server-release.jar。" }
$indexerOutput = Join-Path ".local" ("schematic-library-rebuild-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $indexerOutput | Out-Null

javac -cp $serverJar -d $classDir "scripts/SchematicIndexer.java"
if ($LASTEXITCODE -ne 0) { throw "javac 编译 SchematicIndexer 失败。" }
java -cp "$serverJar;$classDir" SchematicIndexer ".local/schematic-sources" $indexerOutput
if ($LASTEXITCODE -ne 0) { throw "SchematicIndexer 运行失败。" }
```

检查暂存目录生成的 `catalog.json` 和 `msch/` 后，再将它们安装到仓库根目录的 `schematics-library/`。如果已有本地库，先备份并人工合并；不要把现有 `schematics-library/` 直接作为索引器输出目录。索引器只负责解析和整理文件，不审核蓝图的版权或授权。即使没有蓝图库，普通 `place_schematic` 的 Base64 接口仍可用。

## 给任意模型提供实战经验（Skill）

项目内置了沉淀自真实对局复盘的 Agent Skill：[skills/mindustry-player/SKILL.md](skills/mindustry-player/SKILL.md)（同时已同步进 MCP Prompt `mindustry_serpulo_survival` 和 `agent-runner` 系统提示词），涵盖：
- 战役开局检查（`dismiss_hints`、`paused`、`player_status.hasUnit`）与科技树解锁顺序；
- 矿簇走廊密铺、逐台预留带钱与铜铅纯净分线；
- 严禁将钻头置于防线前侧敌军通道、优先围堵出生点或咽喉窄口并焊死左右翼；
- 本地蓝图库选型、物流自检与战斗容错纪律。

## 使用任意 AI 供应商（内置 `agent-runner/`）

MindustryMCP 本身是模型无关的标准 MCP Server。除了直接接入 Claude Desktop / Cursor / Cline / Codex 等客户端外，还可以直接用 `agent-runner/` 连接任意 **OpenAI 兼容 API**（DeepSeek、OpenRouter、Qwen、智谱 GLM、vLLM 或本地 Ollama）让 AI 自主进服陪玩：

```powershell
cd agent-runner
npm install
npm run build
copy .env.example .env   # 填入 OPENAI_BASE_URL / OPENAI_API_KEY / MODEL
npm start
```

支持通过环境变量或参数覆盖：`AGENT_MODE=coop|solo`、`TARGET_HOST`、`TARGET_PORT`、`PLAYER_NAME`、`MAX_STEPS`（`0` 为无限循环）。

## 人类与 AI 联机实测方法

1. 启动纯净隔离服务端：`pwsh -File scripts/start-server.ps1`（自动打开本机 `6567` 端口，插件为 `hidden: true`，人类玩家无需安装任何 Mod）。
2. 在支持 MCP 的 AI 客户端中配置本项目的 `mcp-server/dist/index.js`，让 AI 调用 `load_map`（如 `Ground Zero` 或 `Ancient Caldera`，模式 `survival`）。
3. 打开你的 Steam Mindustry 客户端（或运行 `scripts/start-client.ps1` 开启纯净测试号），进入 **多人游戏 → 添加服务器 → `127.0.0.1`**，即可与 AI 同图联机并打字协作！

## 快速运行

```powershell
# 1. 安装并编译 MCP Server
cd mcp-server
npm install
npm run build

# 2. 运行端到端烟雾测试（自动启动隔离服务端、校验权限门禁并清理进程）
cd ..
node scripts/smoke-test.mjs
```

### MCP 客户端配置示例

```json
{
  "mcpServers": {
    "mindustry": {
      "command": "node",
      "args": ["<path-to-MindustryMCP>/mcp-server/dist/index.js"]
    }
  }
}
```

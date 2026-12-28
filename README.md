# MindustryMCP

> 语言 / Language：[简体中文](README.md) | [English](README.en.md)
> 快速开始：[中文安装与配置教程](docs/guides/quickstart.md) | [English Quickstart Guide](docs/guides/quickstart.en.md)
> 许可与状态：`GPL-3.0-only`（见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）｜当前仅处于**本地开发阶段**，尚未正式开源发布。

面向 AI Agent 游玩 **Mindustry v8 (Build 160.9)** 的原版兼容 MCP 系统，采用 **「Java Bridge 插件 + TypeScript MCP Server」** 双层架构：

- **默认拟真模式**：限制在真实玩家语义下运行（默认 `godMode=false`）；仅在显式开启 `godMode` 时解锁调试/上帝模式工具。
- **纯净环境隔离**：基于官方 `v160.9` 的 `server-release.jar` 与 `Mindustry.jar`，独立存储于 `runtime/`，不会触碰本机 Steam 存档和已有第三方 Mod（后续可按需往隔离目录添加 Mod）。
- **零侵入、主线程安全与本地鉴权**：Bridge 继承 `mindustry.mod.Plugin`（默认 `hidden: true`），所有世界读写经 `BridgeDispatcher` / `Core.app.post(...)` 调度回 Arc 主线程执行；`BridgeServer` 默认仅绑定 `127.0.0.1` 并执行 Token 校验。
- **严格区分安全红线**：**严禁**将 `TooManyItems-3.3.jar` 放入服务端 `mods/`（已实测在无头服务端因 `uiIcon == null` 崩退）；**严禁**把 `.local/`、`bridge-info.json` 或官方游戏 JAR 提交进 Git。

## 目录结构

```text
MindustryMCP/
├── bridge-mod/     # Java 17 Mindustry MCP Bridge 插件（Gradle，compileOnly 官方 server-release.jar）
├── mcp-server/     # TypeScript MCP Server (@modelcontextprotocol/sdk, Node >= 20)
├── agent-runner/   # 模型无关的自主游玩循环示例（支持任意 OpenAI 兼容 API / 本地 Ollama）
├── schemas/        # 工具轨道分类与治理策略示例（含 tool-profiles.json）
├── skills/         # 沉淀自真实对局复盘的 Agent Skill（skills/mindustry-player/SKILL.md）
├── scripts/        # 部署、启动隔离服务端/客户端、蓝图索引与端到端烟雾测试
├── docs/           # 安装指南（docs/guides/）、协议规范、工程标准与开发计划
├── tools/          # 治理与文档同步校验脚本（Python >= 3.8）
└── runtime/        # (已 gitignore) 官方 jar 与隔离运行目录
```

## 当前已实现能力（主线 78 个 MCP 工具 + 2 个内置 Prompts）

> **工具数量与接线说明**：按权威分类契约 [schemas/tool-profiles.json](schemas/tool-profiles.json)，当前主线 `mcp-server/src/index.ts` 已注册 **78 个 MCP 工具**（互斥五集合：`cheatTools(4)` / `hostOnlyLifecycleTools(11)` / `atomicModelTools(37)` / `computedModelTools(15)` / `macroModelTools(11)`）及 **2 个内置 Prompts**。当前 Wave 7 阶段 A 正在把 5 个已落地的只读计算/预检模块（`compute_production_demand`、`evaluate_drill_layouts`、`preflight_blueprint`、`analyze_logistics_route`、`predict_defense_wave`）接入 `computedModelTools`，接线合入后工具总数将由 **78 增至 83**。评测时请严格区分 `atomic` / `computed` / `macro` 轨道。

- **运行时管理**：`launch_server`、`launch_client`、`stop_runtime`、`get_runtime_logs`
- **连接与权限**：`ping_bridge`、`get_server_info`、`set_god_mode`
- **状态、地图与战役**：`get_status`、`get_game_state`、`get_resources`、`list_maps`、`load_map`、`list_sectors`、`play_sector`、`set_paused`
- **科技树与教学**：`get_tech_tree`、`research_tech`、`dismiss_hints`（战役拟真模式严格拦截未解锁建造）
- **空间感知、监控诊断与百科**：`get_map_overview`、`query_area`、`get_buildings`、`get_units`、`get_threats`、`get_content_info`、`inspect_power_network`、`get_factories`、`get_defense_status`、`get_production_stats`、`get_production_chain`
- **智能产线规划与自检**：`route_conveyor`（A* 绕障 + 自动插 `junction`）、`auto_mine_vein`（4/4 满矿排钻头 + 自动拉线入核）、`inspect_logistics`（钻头悬空/断头带/空弹药炮台/缺电自检）
- **操作追踪与事件审计**：`get_operation`、`list_operations`、`get_event_history`、`batch_actions`
- **本地蓝图库工具（需用户自行准备蓝图文件）**：`search_schematic_library`（支持按分类/尺寸/买得起/已解锁筛选）、`place_library_schematic`
- **拟真游玩与联机协作**：`can_place`、`place_block`、`place_line`、`deconstruct_area`、`configure_block`、`write_logic`、`read_logic`、`link_logic`、`send_chat`、`get_chat_history`（含客户端 `ChatFragment` 系统广播读取）、`wait_ticks`
- **AI 独立玩家账号客户端联机（可直连零 Mod 服务器/局域网房间）**：`set_player_name`、`join_server`、`leave_server`、`player_status`、`player_move`、`player_mine`、`player_stop`、`get_build_plans`、`clear_build_plans`、`player_transfer_items`、`player_shoot_at`
- **AI 虚拟化身（房主/服务端模式）**：`avatar_spawn`、`avatar_status`、`avatar_move`、`avatar_mine`、`avatar_command`、`avatar_despawn`
- **蓝图 / RTS / 存档**：`list_schematics`、`place_schematic`、`command_units`、`command_factory`、`save_game`、`load_save`、`list_saves`
- **视觉与视角（仅客户端窗口模式）**：`capture_viewport`、`camera_look_at`
- **上帝/调试工具（需先开启 `godMode`）**：`god_skip_wave`、`god_spawn_unit`、`god_set_items`
- **内置 MCP Prompts**：`mindustry_serpulo_survival`、`mindustry_coop_mode`

## 本地蓝图库（可选）

干净检出**不包含** `schematics-library/`。该目录因外部蓝图包授权尚待核清，已通过 `.gitignore` 排除出 Git 历史。要启用蓝图库，请将自己有权使用的 `.msch` 文件按来源放进本地源目录的第一层子目录，例如 `.local/schematic-sources/<来源名>/`；索引器会把第一层目录名记作来源。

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

检查暂存目录生成的 `catalog.json` 和 `msch/` 后，再将它们安装到仓库根目录的 `schematics-library/`。如果已有本地库，先备份并人工合并；不要把现有 `schematics-library/` 直接作为索引器输出目录。索引器只负责解析和整理文件，不审核蓝图的版权或授权。即使没有蓝图库，普通 `place_schematic` 的 Base64 接口仍可用；`scripts/smoke-test.mjs` 也不依赖 `schematics-library/`。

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
Copy-Item .env.example .env   # 填入 OPENAI_BASE_URL / OPENAI_API_KEY / MODEL
npm start
```

支持通过环境变量或参数覆盖：`AGENT_MODE=coop|solo`、`TARGET_HOST`、`TARGET_PORT`、`PLAYER_NAME`、`MAX_STEPS`（`0` 为无限循环）。

## 人类与 AI 联机实测方法

1. 启动纯净隔离服务端：`pwsh -File scripts/start-server.ps1`（自动打开本机 `6567` 端口，插件为 `hidden: true`，人类玩家无需安装任何 Mod）。
2. 在支持 MCP 的 AI 客户端中配置本项目的 `mcp-server/dist/index.js`，让 AI 调用 `load_map`（如 `Ground Zero` 或 `Ancient Caldera`，模式 `survival`）。
3. 打开你的 Steam Mindustry 客户端（或运行 `pwsh -File scripts/start-client.ps1` 开启纯净测试号），进入 **多人游戏 → 添加服务器 → `127.0.0.1`**，即可与 AI 同图联机并打字协作！

## 快速运行

完整的环境要求、离线构建、安全红线、蓝图库替代方案与排障步骤请见 [docs/guides/quickstart.md](docs/guides/quickstart.md)。

```powershell
# 1. 编译 Java Bridge 插件（需已准备 runtime/jars/server-release.jar 与本机 Gradle）
gradle -p bridge-mod --offline check jar

# 2. 安装并编译 MCP Server 与 Agent Runner
cd mcp-server
npm install
npm run build
npm test

cd ..\agent-runner
npm install
npm run build
npm test

# 3. 运行端到端烟雾测试（自动启动隔离服务端、校验权限门禁并清理进程；使用独立端口避开 6567）
cd ..
$env:MINDUSTRY_GAME_PORT = "16567"
node scripts/smoke-test.mjs
```

### MCP 客户端配置示例

将 `<REPO_ROOT>` 替换为你本地克隆的仓库路径（切勿提交含本机绝对路径或密钥的配置文件）：

```json
{
  "mcpServers": {
    "mindustry": {
      "command": "node",
      "args": ["<REPO_ROOT>/mcp-server/dist/index.js"],
      "env": {
        "MINDUSTRY_GAME_PORT": "16567"
      }
    }
  }
}
```

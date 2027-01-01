# MindustryMCP

> 语言 / Language：[简体中文](README.md) | [English](README.en.md)
> 快速开始：[中文安装与配置教程](docs/guides/quickstart.md) | [English Quickstart Guide](docs/guides/quickstart.en.md)
> 许可与状态：`GPL-3.0-only`（见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）｜[公开源码](https://github.com/Tianjkx/MindustryMCP) · [开发计划与进度](docs/plans/README.md)

MindustryMCP 让 AI Agent 通过 MCP 读取 **Mindustry v8（Build 160.9）** 的地图和资源、规划产线、施工并与玩家联机协作。Java Bridge 插件负责在游戏主线程中读写世界，TypeScript MCP Server 负责向模型提供工具和提示词。

| 你想做什么 | 从这里开始 |
|---|---|
| 将游戏接入现有 MCP 客户端 | [快速运行](#快速运行) → [客户端配置](#mcp-客户端配置示例) |
| 让模型作为独立玩家加入房间 | [配置 Agent Runner](#agent-runner) |
| 在本机开服，与 AI 同图协作 | [人类与 AI 联机实测方法](#人类与-ai-联机实测方法) |
| 不启动游戏，排查铜线拥堵或发电机缺煤 | [工业规划实验室](#工业规划实验室) |

## 运行环境与安全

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
├── planning-core/  # 共享的时间、产率换算与采矿速率计算
├── industrial-lab/ # 离线工业方案复评 CLI 与只读 Web 对照工作台
├── MindustryAgent/ # 游戏内 Agent 的行为规范、战役进度、知识与经验
├── evaluation/     # 工业、防御和战略评测任务
├── schemas/        # 工具轨道分类与治理策略示例（含 tool-profiles.json）
├── skills/         # 沉淀自真实对局复盘的 Agent Skill（skills/mindustry-player/SKILL.md）
├── scripts/        # 部署、启动隔离服务端/客户端、蓝图索引与端到端烟雾测试
├── docs/           # 安装指南（docs/guides/）、协议规范、工程标准与开发计划
├── tools/          # 治理与文档同步校验脚本（Python >= 3.8）
└── runtime/        # (已 gitignore) 官方 jar 与隔离运行目录
```

## 工具与提示词

[MCP Server](mcp-server/src/index.ts) 注册了 **84 个工具和 2 个提示词**。Agent Runner 按 [工具分类契约](schemas/tool-profiles.json) 过滤模型可调用的工具，默认使用 `atomic`。下表按互不重复的集合计数，实际可用工具还受视觉开关、运行模式和权限限制。

| 工具集合 | 数量 | 用途 |
|---|---:|---|
| 原子操作 | 38 | `atomic` 提供基础观测与单步操作 |
| 计算与预检 | 20 | `computed` 在原子操作上增加分析、预测和预检 |
| 组合操作 | 11 | `macro` 进一步提供自动布线、批量建造等操作 |
| 宿主管理 | 11 | 由宿主负责启动、连接和切换地图等操作 |
| 调试与权限 | 4 | 包括模式切换和 3 个上帝模式工具 |

### 按任务查找工具

- **运行时管理**：`launch_server`、`launch_client`、`stop_runtime`、`get_runtime_logs`
- **连接与权限**：`ping_bridge`、`get_server_info`、`set_god_mode`
- **状态、地图与战役**：`get_status`、`get_game_state`、`get_resources`、`list_maps`、`load_map`、`list_sectors`、`play_sector`、`set_paused`
- **科技树与教学**：`get_tech_tree`、`research_tech`、`dismiss_hints`（战役拟真模式严格拦截未解锁建造）
- **空间感知、监控诊断与百科**：`get_map_overview`、`query_area`、`get_buildings`、`get_units`、`get_threats`、`get_content_info`、`inspect_power_network`、`get_factories`、`get_defense_status`、`get_production_stats`、`get_production_chain`
- **生产与防御预检**：`compute_production_demand`（生产需求）、`evaluate_drill_layouts`（钻头布局）、`preflight_blueprint`（蓝图预检）、`analyze_logistics_route`（物流路线）、`predict_defense_wave`（波次预测）
- **智能产线规划与自检**：`route_conveyor`（A* 绕障 + 自动插 `junction`）、`auto_mine_vein`（4/4 满矿排钻头 + 自动拉线入核）、`inspect_logistics`（钻头悬空/断头带/空弹药炮台/缺电自检）
- **操作追踪与事件审计**：`get_operation`、`list_operations`、`get_event_history`、`batch_actions`
- **本地蓝图库工具（需用户自行准备蓝图文件）**：`search_schematic_library`（支持按分类/尺寸/买得起/已解锁筛选）、`place_library_schematic`
- **拟真游玩与联机协作**：`can_place`、`place_block`、`place_line`、`deconstruct_area`、`configure_block`、`write_logic`、`read_logic`、`link_logic`、`send_chat`、`get_chat_history`（含客户端 `ChatFragment` 系统广播读取）、`wait_for_chat`（当前调用最多等待 30 秒，无法唤醒已结束的回合）、`wait_ticks`
- **AI 独立玩家账号客户端联机（可直连零 Mod 服务器/局域网房间）**：`set_player_name`、`join_server`、`leave_server`、`player_status`、`player_move`、`player_mine`、`player_stop`、`get_build_plans`、`clear_build_plans`、`player_transfer_items`、`player_shoot_at`
- **AI 虚拟化身（房主/服务端模式）**：`avatar_spawn`、`avatar_status`、`avatar_move`、`avatar_mine`、`avatar_command`、`avatar_despawn`
- **蓝图 / RTS / 存档**：`list_schematics`、`place_schematic`、`command_units`、`command_factory`、`save_game`、`load_save`、`list_saves`
- **视觉与视角（仅客户端窗口模式）**：`capture_viewport`、`camera_look_at`
- **上帝/调试工具（需先开启 `godMode`）**：`god_skip_wave`、`god_spawn_unit`、`god_set_items`
- **内置 MCP Prompts**：`mindustry_serpulo_survival`、`mindustry_coop_mode`

## 工业规划实验室

[离线 CLI](industrial-lab/README.md) 用四道固定样例检查铜线输送和硅产线供煤。比如，两台钻头各产出 3，目标为 5。独立送入核心时可交付 6，合流到容量为 4 的主干后就会缺 1。[只读 Web 工作台](industrial-lab/web/README.md) 可以并排查看两次尝试的布局和差异。

已安装 `mcp-server` 依赖后，在仓库根目录使用 Node.js 24.21.0 或更高版本运行演示：

```powershell
npm.cmd --prefix industrial-lab/web ci --ignore-scripts
npm.cmd --prefix industrial-lab/web run build
npm.cmd --prefix industrial-lab/web run demo
```

在本机打开终端给出的临时链接，链接含会话凭据，请勿分享。按 Ctrl+C 停止服务。四题全部命中代表程序正确识别了正例和反例。硅成品是否入核仍未知。验证实际产线时，还需在游戏中完成施工、持续运行并核对入库量。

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

## Agent Runner

MindustryMCP 本身是模型无关的标准 MCP Server。除了直接接入 Claude Desktop / Cursor / Cline / Codex 等客户端外，还可以直接用 `agent-runner/` 连接任意 **OpenAI 兼容 API**（DeepSeek、OpenRouter、Qwen、智谱 GLM、vLLM 或本地 Ollama）让 AI 自主进服陪玩：

```powershell
# 先完成下方快速运行中的构建，再从仓库根目录进入
Set-Location agent-runner
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# 编辑 .env，设置 OPENAI_BASE_URL、OPENAI_API_KEY、MODEL 和目标房间
# 可选：设置 TOOL_PROFILE 为 atomic、computed 或 macro
npm start
```

支持通过环境变量或参数覆盖：`AGENT_MODE=coop|solo`、`TARGET_HOST`、`TARGET_PORT`、`PLAYER_NAME`、`MAX_STEPS`（`0` 为无限循环）。

## 人类与 AI 联机实测方法

1. 完成构建后，在仓库根目录用 PowerShell 7 运行 `./scripts/start-server.ps1`。脚本会部署 Bridge 并启动隔离服务端。保持终端开启，人类玩家无需安装插件。
2. 在支持 MCP 的 AI 客户端中配置本项目的 `mcp-server/dist/index.js`，先调用 `ping_bridge` 确认连接，再用 `list_maps` 选择可用地图，调用 `load_map` 载入 `survival` 模式。
3. 打开你的 Steam Mindustry 客户端（或运行 `./scripts/start-client.ps1` 开启纯净测试号），进入 **多人游戏 → 添加服务器 → `127.0.0.1`**，即可与 AI 同图联机并打字协作！

## 快速运行

从仓库根目录使用 PowerShell 7。先准备 JDK 17、Gradle、Node.js 20+ 和官方 v160.9 服务端 JAR。启动图形客户端还需 `runtime/jars/Mindustry.jar`。完整的环境要求、离线构建、安全红线、蓝图库替代方案与排障步骤请见 [docs/guides/quickstart.md](docs/guides/quickstart.md)。

```powershell
# 1. 编译 Java Bridge 插件（需已准备 runtime/jars/server-release.jar 与本机 Gradle）
gradle -p bridge-mod --offline check jar

# 2. 安装并编译 MCP Server 与 Agent Runner
Set-Location mcp-server
npm ci
npm run build
npm test

Set-Location ../agent-runner
npm ci
npm run build
npm test

# 3. 运行端到端烟雾测试（自动启动隔离服务端、校验权限门禁并清理进程；使用独立端口避开 6567）
Set-Location ..
node scripts/smoke-test.mjs
```

### MCP 客户端配置示例

将 `<REPO_ROOT>` 替换为你本地克隆的仓库路径（切勿提交含本机绝对路径或密钥的配置文件）：

```json
{
  "mcpServers": {
    "mindustry": {
      "command": "node",
      "args": ["<REPO_ROOT>/mcp-server/dist/index.js"]
    }
  }
}
```

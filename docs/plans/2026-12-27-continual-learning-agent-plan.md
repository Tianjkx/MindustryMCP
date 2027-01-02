# MindustryMCP 本地持续学习型 Agent 架构搭建计划

> 类别：计划
> **状态**：规划草案（尚未修改现有代码）
> **制定日期**：2026-12-27
> **依据**：基于对 `MindustryMCP` 现有代码库（`bridge-mod/`、`mcp-server/`、`agent-runner/`、`skills/`）的实测审计，并融合外部设计建议制定。

---

## 一、目标与核心设计原则

**长期目标**：在不训练/微调模型权重、不引入复杂向量数据库或多 Agent 框架的前提下，为单模型 Agent（如 Gemini 4 Helium High 或任意 OpenAI 兼容模型）搭建一套**本地持久化、可验收、可跨会话复现**的持续学习架构，使其通过 **Serpulo（S 星）课程学习**逐步掌握工业建设、物流规划、塔防战术与战役战略。

**五条核心架构约束**：

1. **保留底层原子操作，区分「学习轨道」与「宏对照轨道」**：不在策略层硬编码高级布局，也不依赖高层宏工具掩盖模型规划短板。在评估和技能验证中显式记录 `toolProfile`（`atomic` / `computed` / `macro`）。
2. **文件即记忆，最小闭环优先（MVP）**：全部长期状态使用纯 Markdown + JSON 存储，不引入向量数据库、图数据库、自动蒸馏框架或多 Agent 编排器。
3. **事实唯一来源（Single Source of Truth）**：建筑属性、配方、产能、红圈半径（`rules.dropZoneRadiusTiles`）一律从 Mindustry v8 (160.9) 游戏引擎通过 MCP 实时查询获取，**严禁将未经实测的记忆数值写入公式或技能**。
4. **验收优先于总结**：只有通过客观指标验收（`VERIFIED`）的工程才允许被战略层视为可用资产；只有通过多场景与新会话盲测的经验才允许从「候选技能」升格为「正式技能」。
5. **双轨兼容**：架构同时支持两种运行方式：
   - **对话/导师轨**：直接由外部 MCP 客户端（T3 / Claude / Codex / Gemini 等）挂载 `mcp-server/` 并按 `MindustryAgent/AGENTS.md` 执行教学、复现与反思；
   - **自动化轨**：由扩展后的 `agent-runner/` 驱动单模型按 Learning Episode、检查点与评估指标自动运行（支持无人值守盲测）。

---

## 二、现状审计：建议方案 vs 当前仓库真实情况

### 2.1 MCP 工具层覆盖率审计

当前仓库已经实现了 **69 个 MCP 工具 + 2 个内置 Prompts + 721 张已校验原版蓝图库**（见 [README.md](../../README.md) 与 [index.ts](../../mcp-server/src/index.ts)），**比建议稿假设的完善得多**，多数 P0/P1 感知能力已可直接复用：

| 建议接口 | 建议优先级 | 仓库现状 | 对应现有工具 / 源码位置 | 实际缺口评估 |
| --- | --- | --- | --- | --- |
| `get_world_state` | P0 | **已覆盖** | `get_status`、`get_game_state`、`get_map_overview`、`get_resources`（[GameStateHandlers.java](../../bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java)、[SpatialHandlers.java](../../bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java)） | 可直接在 `agent-runner` 侧聚合为统一快照文件，无需新增同名工具 |
| `get_block_info` | P0 | **已覆盖** | `get_content_info(kind="block\|unit\|item\|liquid")`（[ContentHandlers.java](../../bridge-mod/src/main/java/mindustrymcp/ContentHandlers.java)） | 已返回 `requirements`、`drillTimeSeconds`、`craftTimeSeconds`、`inputItems`、`outputItems`、`powerConsumePerSec`、`powerProductionPerSec`、`conveyorDisplayedSpeed`、`rangeTiles`、`ammoTypes`；仅需补充**单格基础钻速换算**或由本地规划器计算 |
| `inspect_logistics` | P0 | **部分覆盖** | `inspect_logistics`（[SmartPlannerHandlers.java](../../bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java)） | 已检测 `DRILL_NO_OUTPUT`、`BELT_HEAD_ON`、`BELT_DEAD_END`、`TURRET_NO_AMMO`、`LOW_POWER`；**缺少**：工厂断料（`CRAFTER_STARVED`）、工厂出口堵塞（`CRAFTER_OUTPUT_BLOCKED`）、流体断联/错型、以及建筑落入刷怪红圈告警 |
| `inspect_power_network` | P0 | **部分覆盖** | `get_threats.allyDefenseSummary`（[SpatialHandlers.java](../../bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java)） | 仅返回全阵营电网总和；**缺少**按独立 `PowerGraph` ID 拆分的供需、蓄电池、发电/耗电建筑数及孤立未连网建筑列表 |
| `get_wave_status` | P0 | **已覆盖** | `get_status` + `get_threats(futureWaves)` | 已包含波次、倒计时、存活敌军、空军预警、未来 1~15 波预报与刷怪点方位 |
| `get_production_stats` | P0 | **缺失** | 无 | **真正核心缺口**：目前无法直接观测一段时间内的真实产出/消耗速率与工厂实际有效运行率，只能静态看建筑和库存快照 |
| `batch_actions` | P0 | **缺失** | 仅 `place_line` 与 `place_schematic` 支持批量 | **高价值缺口**：缺少由模型自主提交坐标列表的 `batch_place` / `batch_deconstruct` 原子批处理工具（严格走拟真校验/预算/科技树） |
| `get_defense_status` | P1 | **缺失（零散存在）** | 分散在 `get_threats`、`get_buildings`、`inspect_logistics` | 缺少聚合炮台弹药类型/余量、血量百分比、射界覆盖、损坏墙体清单（用于无 `mender` 时波间拆墙重造）的一站式接口 |
| `get_sector_status` | P1 | **已覆盖** | `list_sectors`（[GameStateHandlers.java](../../bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java)） | 已含 `sectorId`、`difficulty`、`captureWave`、`hasSave`、`isCaptured`、`isAttacked` |
| `get_research_tree` | P1 | **已覆盖** | `get_tech_tree` + `research_tech`（[TechHandlers.java](../../bridge-mod/src/main/java/mindustrymcp/TechHandlers.java)） | 已含父节点、前置条件、剩余材料、`affordable` 与真实扣费解锁 |
| `get_event_history` | P1 | **缺失** | 目前仅 `ActionHandlers` 缓存聊天/进出服 | **反思归因关键缺口**：缺少建筑损毁、建造完成、单位死亡、波次切换、科技解锁等游戏事件环形缓冲 |
| 跨区运输 / 星球战略原语 | P2 | **缺失** | 无 | 后期第 7~8 阶段需补齐发射台配置、跨区资源调度与星图邻接扇区查询 |

### 2.2 Agent 运行时与经验文档审计

1. **[agent-runner/src/index.ts](../../agent-runner/src/index.ts) 目前是无状态单循环**：
   - 使用 `trimMessages(messages, 24)` 硬截断上下文，无持久化记忆、无检查点、无工程验收状态机、无 `EMERGENCY_MODE`、无反思闭环、无 Token/耗时/工具错误率统计。
   - 默认 `ALLOWED_TOOLS` 混合了原子操作（`place_block`）与强高层宏（`auto_mine_vein`、`route_conveyor`、`place_library_schematic`），需要拆分 `toolProfile` 配置以防评估失真。
2. **[skills/mindustry-player/SKILL.md](../../skills/mindustry-player/SKILL.md) 目前是单一扁平手册**：
   - 已积累大量宝贵实战经验（`limitMapArea`、红圈半径差异、`2×2` 大墙漏斗诱导、`router` 禁贴 `graphite-press` 防止石墨倒流、科技树前线防抽干、无 `mender` 波间拆墙重造、双载体 `BuildPlan` 排队等），但全部混在一个文件里，且重复硬编码进 [mcp-server/src/index.ts](../../mcp-server/src/index.ts) 的 Prompt 和 `agent-runner/src/index.ts` 的 `buildSystemPrompt`。
3. **参数差异提醒（证明必须实时查引擎）**：
   - 建议稿的示例数值使用基础煤产率 `0.3333/s`（得出 11 台钻头）；
   - 仓库实战手册 [SKILL.md](../../skills/mindustry-player/SKILL.md) 记录的 v8 实测为 `mechanical-drill` 满覆 4/4 挖煤 `~0.343 coal/s`、`graphite-press` `2 coal / 1.5s = 1.333 coal/s`（4 台钻头供 1 台压缩机）、`combustion-generator` `1 coal / 2.0s = 0.5 coal/s`（3 台钻头供 2 台发电）。
   - **结论**：`knowledge/game-params/` 必须通过脚本调用 `get_content_info` 自动导出并标注游戏版本号 `v8-160.9`，杜绝人工抄错或依赖模型预训练记忆。
4. **版本管理注意**：当前 `MindustryMCP` 根目录**尚未初始化 `.git`**。后续实施前建议由用户确认是否执行 `git init`（用于追踪技能升格/降级 diff 与实验回滚）。

---

## 三、目标目录结构

在仓库根目录新增 `MindustryAgent/` 持久化记忆工作区（与现有 `mcp-server/`、`agent-runner/`、`bridge-mod/` 并列），并在 `agent-runner/` 中新增轻量化学习运行时模块：

```text
MindustryMCP/
├── bridge-mod/                        # [现有] Java Bridge 插件（Phase 2 按需增量补齐 P0/P1）
├── mcp-server/                        # [现有] TS MCP Server（同步注册新增工具与参数）
├── skills/mindustry-player/SKILL.md   # [保留兼容] 后续改为指向 MindustryAgent/ 的精简索引
├── docs/plans/
│   └── 2026-12-27-continual-learning-agent-plan.md
│
├── MindustryAgent/                    # [新增] 持久化持续学习大脑（纯 Markdown + JSON）
│   ├── AGENTS.md                      # Agent 核心行为规范（会话恢复、验收门禁、教学/测试规则）
│   ├── index.json                     # 轻量目录索引：技能标签/状态/适用域，供按需检索
│   ├── knowledge/                     # 【语义记忆】长期稳定、来源可溯的游戏事实
│   │   ├── game-params/               # 由 scripts/export-game-params.mjs 从 get_content_info 导出
│   │   │   ├── version.json           # 记录 Mindustry 版本号与导出时间
│   │   │   ├── blocks.json
│   │   │   ├── items.json
│   │   │   ├── liquids.json
│   │   │   └── units.json
│   │   ├── formulas/
│   │   │   └── capacity-planning.md   # 统一产能/吞吐/钻头数/余量计算规范
│   │   └── mechanics/                 # 引擎机制笔记（寻路权重、红圈秒杀、limitMapArea、倒流）
│   ├── skills/                        # 【程序性记忆】8 大技能领域，每项技能独立目录或 SKILL.md
│   │   ├── 01-mining/
│   │   │   └── MINING-001-comb-corridor.md
│   │   ├── 02-logistics/
│   │   │   └── LOGI-001-belt-routing-and-separation.md
│   │   ├── 03-industry/
│   │   │   └── IND-001-coal-to-graphite.md
│   │   ├── 04-power/
│   │   │   └── PWR-001-combustion-power-grid.md
│   │   ├── 05-fluid/
│   │   ├── 06-defense/
│   │   │   ├── DEF-001-dropzone-and-funnel-wall.md
│   │   │   └── DEF-002-anti-air-and-repair.md
│   │   ├── 07-military/
│   │   └── 08-campaign/
│   │       └── CAMP-001-tech-tree-timing.md
│   ├── experience/                    # 【情景记忆】按案例保存，严禁全量注入上下文
│   │   ├── successes/                 # 含环境背景、决策、指标、关键收获
│   │   ├── failures/                  # 含根因归因、人类纠正、修正措施、防再犯链接
│   │   └── index.jsonl                # 单行摘要索引，供按标签/扇区/技能 ID 过滤
│   ├── world_state/                   # 【工作记忆】当前活跃地区快照与工程清单（建议 gitignore）
│   │   ├── current-snapshot.json
│   │   └── engineering-registry.json  # 当前地区所有工程节点的状态机记录
│   ├── tasks/                         # 【工作记忆】当前任务队列、Learning Episode 与恢复检查点
│   │   ├── active-task.json
│   │   ├── active-episode.json
│   │   └── checkpoints/
│   ├── campaign/                      # 【战役长期状态】S 星扇区进度、科技策略、跨区资源规划
│   │   ├── serpulo-progress.json
│   │   ├── curriculum-state.json      # 当前学院阶段（1~8）及四种测试通关情况
│   │   └── strategy-notes.md
│   └── evaluation/                    # 【评估档案】跨会话测试报告与自动采集指标（jsonl + md）
│       ├── runs.jsonl                 # 每次运行一行客观指标
│       └── reports/                   # 人工或脚本汇总的阶段评分报告
│
├── agent-runner/src/                  # [扩展] 轻量化持续学习运行时（单模型，无外部 DB 依赖）
│   ├── index.ts                       # 接入生命周期钩子、toolProfile、指标采集与优雅退出
│   ├── memoryStore.ts                 # 读写 MindustryAgent/ JSON/MD + 按标签/阶段检索 Top-K 技能
│   ├── skillLifecycle.ts              # 技能解析、校验 frontmatter、升格/降级门禁逻辑
│   ├── projectStateMachine.ts         # PLANNED/BUILT/RUNNING/VERIFIED/DEGRADED/FAILED 状态机
│   ├── emergencyGuard.ts              # EMERGENCY_MODE 判定、抢占暂停与恢复原任务栈
│   ├── capacityPlanner.ts             # 基于 knowledge/game-params 的纯函数产能/钻头/带道计算器
│   ├── episodeManager.ts              # Learning Episode 感知→规划→执行→验收→反思→更新 状态管理
│   └── metricsLogger.ts               # Token、工具成功率、耗时、拆建率、干预次数自动记录
│
└── scripts/
    ├── export-game-params.mjs         # [新增] 通过 MCP/Bridge 导出真实 v160.9 参数到 knowledge/
    └── eval-report.mjs                # [新增] 汇总 evaluation/runs.jsonl 生成 7 维评分与趋势报告
```

> **版本控制建议**：`AGENTS.md`、`index.json`、`knowledge/`、`skills/`、`experience/`、`campaign/`、`evaluation/reports/` 纳入版本控制；`world_state/`、`tasks/checkpoints/` 和运行期临时日志可按需忽略或在每次独立测试结束后归档至 `evaluation/runs/`。

---

## 四、核心数据契约与运行机制

### 4.1 四层记忆检索协议（防上下文膨胀）

禁止无条件加载全部历史记录。每次任务/新会话启动时，上下文装配严格限定在以下预算内：

| 记忆层 | 存储位置 | 注入方式与上限 |
| --- | --- | --- |
| 工作记忆 | `world_state/` + `tasks/` | 始终注入精简摘要（当前扇区、波次、资源、红圈/边界、活跃任务、工程状态表） |
| 语义记忆 | `knowledge/` | 按任务关键词读取对应条目（如做煤炭产线时仅查 `mechanical-drill`、`graphite-press`、`combustion-generator`、`conveyor`），不塞全量 `blocks.json` |
| 程序性记忆 | `skills/` + `index.json` | 根据当前任务领域与意图检索 **最多 3~5 篇相关技能**，优先加载 `formal` / `verified`，其次 `candidate` |
| 情景记忆 | `experience/index.jsonl` | 仅在**同领域报错、验收失败或新任务规划**时按标签检索 **最多 2~3 个相关案例**（尤其失败案例），必要时再读详情文件 |

### 4.2 技能元数据与 5 态生命周期

每个技能文件使用 YAML Frontmatter + 固定 Markdown 章节（适配现有技能规范，方便人类审阅与程序校验）：

```yaml
---
id: MINING-001
name: 矿簇梳状集运
version: 1.0.0
status: candidate          # candidate | verified | formal | needs_revision | deprecated
category: 01-mining        # 01-mining .. 08-campaign
tool_profile: atomic       # 验证该技能时使用的工具级别：atomic | computed | macro
source:
  - groundZero
  - frozenForest
  - human-mentor
applicability:
  - 矿簇允许布置多个钻头且存在运输空地
  - 干线容量能承载预计总产出
verification:
  independent_repro: 0     # 独立复现成功次数
  novel_env_pass: 0        # 陌生环境通过次数
  cross_session_pass: 0    # 新会话盲测通过次数
  failure_count: 0         # 后续实践失败次数
related_failures: []
updated_at: "2026-12-27"
---
```

**生命周期门禁规则（由 `skillLifecycle.ts` 强制校验，模型不能口头升格）**：

| 状态流转 | 触发条件（全部满足） |
| --- | --- |
| `→ candidate` | 教学实践、人工指导或首次局部成功沉淀；必须含适用条件、执行原则、验收标准、常见错误 |
| `candidate → verified` | 在 **≥1 次无人类指导独立复现**中按验收标准全部达标（`VERIFIED`），且无作弊/宏绕过（符合 `tool_profile`） |
| `verified → formal` | 在 **≥2 个不同形状/地形的矿簇或地图**验证通过，且包含 **≥1 次新会话盲测通过（`cross_session_pass >= 1`）** |
| `formal/verified → needs_revision` | 后续独立实践中触发失败并归因为技能原则缺陷/未覆盖边界；必须关联 `experience/failures/` 反例 ID |
| `needs_revision → deprecated` | 已被新版替代或证实适用前提失效，保留文件并注明 `superseded_by` |

### 4.3 工程状态机与验收门禁

当前地区所有独立工程统一登记在 `MindustryAgent/world_state/engineering-registry.json`：

```json
{
  "id": "eng-coal-graphite-01",
  "type": "factory",
  "name": "冰冻森林西侧煤炭-石墨产线",
  "status": "BUILT",
  "skillId": "IND-001",
  "targetMetrics": {
    "outputItem": "graphite",
    "minOutputPerSec": 1.2,
    "drillCount": 8,
    "factoryCount": 2
  },
  "regionBounds": { "x1": 40, "y1": 50, "x2": 58, "y2": 62 },
  "lastCheckedTick": 12450,
  "evidence": {},
  "updatedAt": "2026-12-27T15:00:00Z"
}
```

**状态流转**：`PLANNED` → `BUILT` → `RUNNING` → `VERIFIED`；运行条件恶化或巡检失败时自动退回 `DEGRADED` 或 `FAILED`。

**7 类工程客观验收标准**：

| 工程类型 | 升格 `VERIFIED` 必须满足的证据（来自 MCP 工具实测） |
| --- | --- |
| `mining`（采矿） | 计划钻头均建成；`inspect_logistics` 无 `DRILL_NO_OUTPUT` / `BELT_DEAD_END` / `BELT_HEAD_ON`；`get_production_stats` 实测连续窗口内产出 > 0 且干线无持续拥堵 |
| `factory`（工厂） | 原料供给持续到位（无 `CRAFTER_STARVED`）；输出带畅通（无 `CRAFTER_OUTPUT_BLOCKED`）；需电工厂 `power.status >= 0.9`；实测目标产物有稳定增量 |
| `power`（发电） | 燃料供给持续到位；`inspect_power_network` 确认目标电网连接正常、功率净值 `netPerSec >= 0`（或有蓄电池冗余且无持续掉电） |
| `fluid`（流体） | 流体类型匹配（无 `FLUID_MISMATCH`）；管道/泵全连通（无 `LIQUID_DISCONNECTED`）；接收端液位或供给速率达标 |
| `turret`（炮塔） | `totalAmmo > 0`（或电力炮台供电稳定）；位于刷怪红圈安全外沿；射界覆盖主要威胁方向；若有冷却需求已接入 |
| `defense_line`（防线） | 无红圈误建告警；对未来波次（含 `hasFlying` 空军预警）具备对应炮台与持续补给；不存在孤立 `1×1` 小墙弱点（除非贴山补缝）；损坏墙体无严重濒危缺口 |
| `unit_factory`（单位工厂） | 原料与电力稳定；实际可产出单位；集结点/指令已正确下达 |

> **主动开波门禁**：Agent 主动跳过倒计时或结束筹备准备迎战前，相关 `turret` / `defense_line` 必须为 `VERIFIED`；**但不可假设自动波次倒计时会等待建设完成**，因此配合 `EMERGENCY_MODE`。

### 4.4 `EMERGENCY_MODE` 紧急状态抢占协议

在每步工具循环前置检查（由 `emergencyGuard.ts` 执行，避免模型沉迷扩建漏看敌人）：

- **触发条件（满足其一）**：
  1. 场上出现存活敌军逼近核心或关键产线（如 `nearestEnemies[0].distanceToCore < 阈值` 或正在攻击己方建筑）；
  2. 核心血量较上一次采样下降；
  3. 关键防线炮台出现 `TURRET_NO_AMMO` 或关键电网出现 `powerNetPerSec < 0` 且 `waveTimeSeconds < 20`。
- **抢占行为**：
  1. 将当前 `active-task.json` 压栈保存为 `paused_by_emergency` 检查点；
  2. 暂停一切非必要工业扩张与科研点击；
  3. 优先级切至：**补弹药/修电力 → 补破口/协防补刀 → 重新核验防线**；
  4. 当 `enemies == 0` 且核心/防线恢复稳定至少 N tick 后，恢复栈顶原任务并重新对比现场差异。

### 4.5 Learning Episode 反思节流规则

**严禁每次工具调用后写反思**。一次独立工程 = 一个 `Learning Episode`，仅在以下节点触发反思与更新：

1. 工程通过验收到达 `VERIFIED`；
2. 工程连续修复失败转入 `FAILED`，或触发 `EMERGENCY_MODE` 导致防线受损；
3. 人类导师给出了明确的纠偏指令；
4. 当前波次/扇区攻占或战败结束。

每个 Episode 的反思严格落盘为精简结构化记录（背景、原计划、实际结果、偏差原因、修正措施、是否产生候选技能/反例），避免无效长篇日记消耗 Token。

### 4.6 新会话恢复与实况校准（Reconciliation）

每次启动新会话严格按 6 步执行：
1. 读取 `MindustryAgent/AGENTS.md`；
2. 读取 `campaign/serpulo-progress.json`、`campaign/curriculum-state.json` 与 `tasks/active-task.json`；
3. 调用 MCP 查询游戏真实状态（`get_status`、`get_game_state`、`get_resources`、`get_threats`、`inspect_logistics`）；
4. **差异校准**：将 `world_state/engineering-registry.json` 与实况比对（建筑是否损毁、波次是否推进、资源是否变化、是否有教学弹窗/暂停/空气墙），失配项自动退回待验证；
5. 按当前任务检索相关 `skills/`（Top 3~5）与 `knowledge/`；
6. 恢复未完成任务，绝不假设旧快照仍准确。

### 4.7 定量产能规划器（`capacityPlanner.ts`）

基于 `MindustryAgent/knowledge/game-params/` 中由引擎导出的真实数值实现纯函数计算，不依赖模型心算：

- 单台工厂需求率：$R_{\text{input}} = q_{\text{input}} / t_{\text{cycle}}$
- 单台钻头实产率（考虑实际矿格覆盖率 $c / \text{size}^2$、液体加速倍率）：$R_{\text{drill}} = (\text{items} / t_{\text{drill}}) \times (c / \text{size}^2) \times \text{boost}$
- 所需上游供给数（含余量系数 $\text{margin}$）：$N_{\text{supplier}} = \lceil N_{\text{factory}} \times R_{\text{input}} \times (1 + \text{margin}) / R_{\text{supplier}} \rceil$
- 干线数量检查：$N_{\text{belts}} = \lceil R_{\text{total}} / R_{\text{belt\_cap}} \rceil$（避免把超过传送带上限的钻头强行挤入单带）
- 电网预算检查：总耗电 vs 发电量与燃料持续供给率。

---

## 五、8 大技能领域与现有实战经验迁移表

先将 [skills/mindustry-player/SKILL.md](../../skills/mindustry-player/SKILL.md) 中的真实复盘经验无损拆分为首批技能卡片（**初始状态统一设为 `candidate` 或待跨会话复现**，绝不直接标 `formal`）：

| 技能领域 | 首批初始技能 ID | 迁移自现有经验的内容 | 初始状态 | 下一项待验证目标 |
| --- | --- | --- | --- | --- |
| `01-mining` 采矿工程 | `MINING-001` 矿簇梳状集运 | 双排夹 1 格走廊、最大化 `coveredOreTiles`、铜铅纯净分线、预留钻头+带道预算、传送带桥降占格 | `candidate` | 不规则矿簇与跨会话独立复现 |
| `02-logistics` 物流工程 | `LOGI-001` 定向喂料与防堵 | `router` 禁贴 `graphite-press` 防倒流、分流避免单带过载、`2×2` 炮台对齐检查 | `candidate` | 多输入工厂汇流与堵塞诊断 |
| `03-industry` 工业工程 | `IND-001` 煤炭转石墨产线 | 煤不长期入核、按实测公式计算钻头与压机配比 | `candidate` | 结合 `capacityPlanner` 在冰冻森林独立复现 |
| `04-power` 能源工程 | `PWR-001` 火力发电与电网 | 煤发电配比、`power-node` 组网接入 `mender` 等耗电设施、断电恢复 | `candidate` | 发电与石墨争煤场景验证 |
| `05-fluid` 流体工程 | （预留，第 4 阶段创建） | 水/石油/冷冻液获取、管道、冷却与防混管 | — | 第 4 阶段课程教学实践 |
| `06-defense` 国防工程 | `DEF-001` 红圈规避与漏斗杀<br>`DEF-002` 防空与波间拆修 | `dropZoneRadiusTiles + 2` 禁建、2~3 层 `2×2` 大墙封次口 + 1 层大墙诱主杀阵、禁凸出孤立 `1×1` 小墙、钻头严禁前置；空军预警提前上 `scatter`、无 `mender` 波间拆墙重造 | `candidate` | 新扇区多通道与空地混合波独立复现 |
| `07-military` 军事行动 | （预留，第 6 阶段创建） | 单位工厂、编队控制、前线后勤、攻克敌核 | — | 第 6 阶段课程教学实践 |
| `08-campaign` 战役战略 | `CAMP-001` 科技树节奏与存档纪律 | 优先安全基地研究避免抽干前线库存、开新图前补科技、开局收弹窗与检查 `limitMapArea`、关键波/占领后安全落盘 | `candidate` | 新战役流程与跨区资源规划 |

---

## 六、MCP 层增量补齐清单（仅补真正缺失项）

> 第一阶段**无需改动任何 Java 代码**即可启动。以下增量集中在第二、四阶段按需实施：

| 优先级 | 工具/改动 | 位置 | 最小输出契约与价值 |
| --- | --- | --- | --- |
| **P0** | `get_production_stats` | `bridge-mod` 新增轻量采样器 + `mcp-server` 注册 | 按指定窗口（如最近 5~10s）采样核心各资源净入/出速率、钻头/工厂停机比例，为 `VERIFIED` 验收提供客观速率证据 |
| **P0** | `batch_actions` | `bridge-mod` `ActionHandlers.java` + `mcp-server` | 接收 `actions: Array<{type: "place"\|"deconstruct"\|"configure", x, y, block?, rotation?, value?}>`（限单批 ≤100），逐条走拟真校验与预算，返回逐项成功/失败原因；减少大规模原子建设的工具调用轮次 |
| **P0** | `inspect_power_network` | `bridge-mod` `SpatialHandlers.java` + `mcp-server` | 按独立 `PowerGraph` ID 返回：`producedPerSec`、`neededPerSec`、`netPerSec`、`batteryStored`、`batteryCapacity`、发电/耗电/电池建筑清单及孤立未连网建筑坐标 |
| **P0** | 扩展 `inspect_logistics` | `bridge-mod` `SmartPlannerHandlers.java` | 新增 `crafterStarved`（断料）、`crafterOutputBlocked`（出口满）、`liquidIssues`（断管/错型）、`defenseInDropZone`（红圈内危险建筑） |
| **P1** | `get_defense_status` | `bridge-mod` `SpatialHandlers.java` + `mcp-server` | 聚合炮台（坐标、弹种、弹量、供电、冷却、血量）、受损墙体列表（`health < maxHealth * 0.7`）、距刷怪圈最近距离告警 |
| **P1** | `get_event_history` | `bridge-mod` `ActionHandlers.java` 或新 `EventHandlers.java` | 监听 `BlockDestroyEvent`、`BlockBuildEndEvent`、`UnitDestroyEvent`、`WaveEvent`、`ResearchEvent` 存入环形缓冲（默认保留最近 200 条），支持按 `sinceTick` / `type` 查询 |
| **P2** | 战役跨区/发射台工具 | 后续阶段规划 | 支持查询扇区邻接关系、发射台配置与跨区资源调度（支撑第 7~8 阶段 S 星自主攻略） |

---

## 七、分阶段实施路线图（对应 16 项 MVP 清单）

### Phase 1：持久化记忆骨架、真实参数库与首批技能迁移（零 Java 改动）

**目标**：当天即可在本地立起 `MindustryAgent/` 大脑，并让现有 `agent-runner` 或外部模型按规范读取。

- [ ] **1.1 建立 `MindustryAgent/` 完整目录与 `AGENTS.md`**（含 10 条行为规范、红圈/空气墙/科技树/防堵/双载体规则、四层记忆与会话恢复协议）
- [ ] **1.2 建立技能库目录、`index.json` 与 `experience/`、`campaign/` 初始骨架**
- [ ] **1.3 编写 `scripts/export-game-params.mjs`**，连接隔离 Bridge 导出 `v8-160.9` 真实 `blocks.json` / `items.json` / `liquids.json` / `units.json` 到 `MindustryAgent/knowledge/game-params/`
- [ ] **1.4 编写 `knowledge/formulas/capacity-planning.md` 与 `agent-runner/src/capacityPlanner.ts`**（并配单元测试校验煤炭→石墨/发电配比与游戏实测一致）
- [ ] **1.5 将 `comb-corridor` 整理为第一个标准技能 `MINING-001`**，并将 `SKILL.md` 其余实战经验拆分迁移为 `LOGI-001`、`IND-001`、`PWR-001`、`DEF-001`、`DEF-002`、`CAMP-001`（全部标记 `candidate`）
- [ ] **1.6 记录零号地区与冰冻森林历史案例**到 `experience/`（含成功经验与「钻头前置被拆导致断弹」等真实失败反例）并写入 `index.jsonl`

**阶段验收**：
- 运行 `node scripts/export-game-params.mjs` 生成有效 JSON；
- `capacityPlanner` 测试通过且输出数值与 `get_content_info` 一致；
- 任意新会话读取 `MindustryAgent/AGENTS.md` + `index.json` 可正确检索相关技能，不再无条件加载全文历史。

---

### Phase 2：工程状态机、任务检查点、MCP P0 补齐与紧急状态

**目标**：让「建筑存在 ≠ 工程可用」在代码中硬性落地，并具备新会话断点恢复能力。

- [ ] **2.1 在 `bridge-mod/` + `mcp-server/` 实现 P0 增量**：`batch_actions`、`inspect_power_network`、`get_production_stats`，扩展 `inspect_logistics`（含工厂断料/堵塞/流体/红圈告警）
- [ ] **2.2 实现 `agent-runner/src/projectStateMachine.ts`**（`PLANNED`/`BUILT`/`RUNNING`/`VERIFIED`/`DEGRADED`/`FAILED` + 7 类工程验收核验函数）
- [ ] **2.3 实现战备验收规则与 `agent-runner/src/emergencyGuard.ts`**（`EMERGENCY_MODE` 触发、压栈暂停、解除后恢复）
- [ ] **2.4 实现 `agent-runner/src/memoryStore.ts` 与任务检查点**（读写 `world_state/`、`tasks/active-task.json`、`tasks/checkpoints/`）
- [ ] **2.5 支持新会话恢复与差异校准**（重启 `agent-runner` 后读取检查点并对比实时 MCP 状态，失配工程自动退回待验证）
- [ ] **2.6 补齐 `agent-runner` 的 `toolProfile` 开关**（`atomic` / `computed` / `macro`，隔离课程学习与宏基线）

**阶段验收**：
- 模拟构造「有钻头但无传送带」「有压缩机但 `router` 倒流堵死」「炮台在红圈内或 0 弹药」3 类缺陷，状态机必须拒绝升格为 `VERIFIED`；
- 中断进程并重启 `agent-runner`，能够加载 `tasks/active-task.json` 并识别环境变化后继续执行；
- 运行 `scripts/smoke-test.mjs` 与新增 Bridge 单测/集成测试全部通过。

---

### Phase 3：学习闭环、技能升格门禁、量化评估与跨会话盲测

**目标**：真正跑通「实践 → 验收 → 反思 → 更新 → 跨会话盲测升格」的学习闭环。

- [ ] **3.1 实现 `agent-runner/src/episodeManager.ts`**（仅在独立工程验收、失败、人工纠偏或波次/扇区结束时触发反思，严禁逐步写废话总结）
- [ ] **3.2 实现 `agent-runner/src/skillLifecycle.ts`**（强制校验 Frontmatter、证据字段及 `candidate → verified → formal → needs_revision → deprecated` 门禁）
- [ ] **3.3 补齐 MCP P1 接口**：`get_defense_status`、`get_event_history`（为失败归因与反思提供精确事件流）
- [ ] **3.4 实现 `agent-runner/src/metricsLogger.ts` 与 `scripts/eval-report.mjs`**，自动记录每次运行的客观指标（见第八节），生成 7 维加权报告
- [ ] **3.5 在冰冻森林及至少 1 张陌生地图执行跨会话独立测试**（`independent_repro`、`novel_env_pass`、`cross_session_pass`），验证 `MINING-001` 与 `IND-001` 是否真正带来行为改进

**阶段验收**：
- 对比「无 `MindustryAgent/` 记忆」vs「有 `MindustryAgent/` 记忆」两组全新会话盲测，在任务完成度、拆建返工率、无效工具调用率、Token 消耗等指标上形成可量化对比报告；
- `MINING-001` 或 `IND-001` 在满足硬条件前不能被脚本标记为 `formal`。

---

### Phase 4：S 星战略层与毕业考核（后期扩展）

**目标**：从单图工程能力升级为跨扇区、全战役自主规划。

- [ ] **4.1 建立科技树长期规划器**（结合 `CAMP-001`、安全基地研究策略与后续关卡前置需求）
- [ ] **4.2 补齐跨区运输/发射台/星图邻接扇区 MCP 原语**
- [ ] **4.3 完善 `campaign/serpulo-progress.json` 与长期资源调度规则**（维护后方工业基地、按需调拨）
- [ ] **4.4 执行无人类实时指导的全新 S 星战役毕业考核**（并保存完整评估档案与回放存档）

---

## 八、课程学习与量化评估体系

### 8.1 学院 8 阶段 × 4 种测试矩阵

遵循建议稿的课程学习路线（教学阶段非游戏强制顺序）：
1. **基础工业与塔防**（零号地区）—— 铜铅采矿、传送带、基础炮台、防线漏斗
2. **初级工业化**（冰冻森林）—— 煤炭、石墨、火力发电、电网、定量产能配比（**当前主攻阶段**）
3. **多原料生产体系**（陨石带 / 废墟等）—— 硅、玻璃、钛、多输入工厂与复杂物流
4. **重工业与能源升级**（绵延群山 / 盐碱荒滩等）—— 高级钻头、流体与冷却、规模化供电
5. **现代化综合防御** —— 高级弹药、维修投影、防空、护盾、冗余补给
6. **主动军事行动** —— 单位生产、编队控制、攻克敌核、前线后勤
7. **星球级战略** —— 自主科技、选区、跨区运输、后方维护
8. **毕业考核** —— 全新战役零人类指导通关

每个阶段必须记录四种测试结果（写入 `campaign/curriculum-state.json`）：
`teaching_practice`（允许指导）→ `independent_repro`（无指导）→ `novel_env`（无指导陌生图）→ `cross_session`（全新会话无指导，核心验证记忆有效性）。

### 8.2 自动采集指标与 7 维评分

**`evaluation/runs.jsonl` 每局自动记录字段**：
- 基础元数据：`runId`、`timestamp`、`model`、`toolProfile`（`atomic`/`computed`/`macro`）、`memoryMode`（`none`/`readonly`/`learning`）、`sector`、`testType`、`episodeCount`
- 客观结果：`captured`（通关布尔值）、`waveReached`、`humanInterventions`（人类干预次数）、`durationSec`
- 工程质量：`deconstructReworkRate`（拆除重建率）、`factoryActiveRatio`（工厂有效运行率）、`oreUtilizationRate`（矿格利用率）、`avgRecoverySec`（故障平均恢复时间）
- 成本效率：`toolCallsTotal`、`invalidToolCallRate`、`promptTokens`、`completionTokens`、`estimatedCost`、`skillsUsed`、`skillReproPassRate`

**7 维加权总分（满分 100）**：
任务完成度 (25%) + 军事防御能力 (20%) + 工业生产效率 (15%) + 物流可靠性 (10%) + 故障恢复能力 (10%) + 知识迁移能力 (10%) + 自主决策能力 (10%)。

---

## 九、关键风险与防偏机制

| 风险 | 具体表现 | 防护措施 |
| --- | --- | --- |
| **宏工具掩盖真实能力** | 评估时频繁调 `auto_mine_vein` / `place_library_schematic`，误判模型已学会布局 | 强制记录 `toolProfile`；课程独立复现/盲测默认走 `atomic` 模式（或仅开放基础原子+受控批处理） |
| **偶然成功污染正式技能** | 模型在单张友好矿图蒙对后立刻把坐标模板写进正式技能 | `skillLifecycle.ts` 强制门禁 + 技能模板禁止硬编码地图坐标，只存拓扑/算法/约束 |
| **上下文与 Token 爆炸** | 每次循环读取全部历史经验和原始日志 | 严格执行 Top-K 索引检索 + 仅在 Episode 边界写反思 + 自动记录每局 Token |
| **旧数值/幻觉配方** | 依赖预训练记忆算错 drill/crafter 配比 | `export-game-params.mjs` 强制从 `v8-160.9` 导出唯一参数源；`capacityPlanner.ts` 计算 |
| **存档与状态丢失** | 强制 kill 进程导致 `settings.bin` 与扇区状态未落盘 | 检查点与 `save_game` 绑定关键波/任务节点；退出时走正常收尾流程 |
| **仓库无 Git 难回溯** | 技能迭代或代码改造后无法快速 diff 与回滚 | 建议在 Phase 1 动手前先由用户决定是否在根目录执行 `git init` |

---

## 十、推荐的下一步行动

1. **确认实施范围与几个关键决策**（只需简短回复即可启动）：
   - 是否立即按本计划启动 **Phase 1（纯文件架构 + 真实参数导出脚本 + 产能计算器 + 首批技能迁移，不改 Java 代码）**？
   - 长期记忆目录名是否就用 `MindustryAgent/`？
   - 是否顺便在 `MindustryMCP` 初始化 Git 仓库以追踪技能迭代？
2. **Phase 1 完成后**：先在**冰冻森林**用 `atomic` 模式做一次带验收标准的「煤炭 → 石墨 + 火力发电」独立 Learning Episode 实战验证，再决定 Phase 2 中 `bridge-mod/` 的 P0 接口改造顺序。

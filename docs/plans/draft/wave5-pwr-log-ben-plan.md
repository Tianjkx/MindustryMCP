# Wave 5 实施与核销草案 v2（`PWR-01-02` / `LOG-01-03` / `BEN-01-01`）

> 类别：计划
> 阶段：草案（v3，已闭环 Act 2 Round 2 全部意见）
> 最后更新：2026-12-28
> 状态：待 Act 2 Round 3 增量复核与项目所有者签核门 2

本文覆盖三项整文件互斥任务。遵循不放宽门禁原则：**`PWR-01-02` 不再凭既有会话信封冒烟提前核销，而是待 `LOG-01-03` 独立脚本跑通 `inspect_power_network` 载荷与未供电/孤立电网断言后再核销，随后立刻解锁已过门 2 的 `BEN-01-03`（`projectStateMachine.ts` + 单测）。**

---

## 一、`PWR-01-02`：真实补测后再核销（解锁 `BEN-01-03`）

- **当前已验证事实（如实限定范围）**：
  - `mcp-server/src/index.ts:612-620` 已注册 `inspect_power_network`（使用 `callWithEnvelope`）。
  - `scripts/smoke-test.mjs:101-108, 303-306` 仅验证了工具出现在列表中（数量断言仅为 `>= 10`）以及返回信封含匹配的 `worldSessionId`；**尚未验证载荷结构语义，也未构造局部断电/未供电电网夹具**。
- **核销前置条件**：`LOG-01-03` 新增的隔离验证脚本实测通过 `inspect_power_network` 现有 API 字段契约校验（顶层 `team`、`graphCount`、`powerNetworks`、`unconnectedPowerBuildings`、`suspectedSplits`，以及 `powerNetworks[i]` 的 `graphId`、`powerProducedPerSec`、`powerNeededPerSec`、`powerNetPerSec`、`satisfaction`、`allCount`、`coordinates`）以及未供电/孤立节点夹具断言（exit `0`）。
- **核销涉及治理路径**（不参与代码实施并发）：`docs/plans/dispatch/PWR.json`、`docs/plans/README.md`。
- **解锁效果**：`PWR-01-02` 核销为 `DONE` 后，`BEN-01-03` 立即转为 `READY` 并可发车独立实施会话。

---

## 二、`LOG-01-03`：工业诊断回归夹具、独立电网补测与传送带计数交叉校验

### ExactWriteSet（整文件互斥，不修改 Java 源码）
- `New`: `scripts/verify-logistics-diagnostics.mjs`

### 隔离与运行约束
- 独立隔离 headless 服务端，`MINDUSTRY_GAME_PORT=16568`，`godMode=false`（拟真红线），不触碰用户 Steam 存档、`runtime/client-playtest-gz` 或运行中的桌面客户端窗口。
- `finally` 中必调 `stop_runtime({ target: "all" })`；断言失败必须以非零退出码结束。
- **不在本卡修复 Java 检测器**：若实测暴露真实 Bug 或统计偏差，脚本打印证据并以真实退出码失败，另开最小修复卡。

### 可复现夹具与精确断言（`Ancient Caldera` 新开生存局）
开局后先 `set_paused({ paused: true })` 静止仿真时钟，再通过 `get_map_overview` / `query_area` / `can_place` 动态选取核心周围**合法可建空地与铜/铅矿格**（不写死易撞墙的静态坐标），并按 `place_block` 建造并确认建筑落地（如无头服务端直接落格；若为 `QUEUED` 则推进少量 tick 等待或明确失败）：

1. **`DRILL_NO_OUTPUT`**：在合法矿格放置 1 台 `mechanical-drill`（四侧均无接收器），断言 `inspect_logistics` 诊断包含 `code="DRILL_NO_OUTPUT"` 且每条记录包含合法 `schemaVersion`、`confirmedFacts` 与 `suspectedCauses` 数组（不混淆事实与推测）。
2. **`BELT_DEAD_END` 与 `BELT_HEAD_ON`**：在可建空地放置 1 条前方空置的 `conveyor` 与 2 条迎面对顶的 `conveyor`，断言返回 `BELT_DEAD_END` 与 `BELT_HEAD_ON`。
3. **单快照 `LOW_POWER`（`GenericCrafter`）与 `inspect_power_network` 局部断电/未供电验证**：
   - 先用 `can_place`（同时校验地形、核心库存与**科技解锁状态**）探测 `graphite-press` 或 `combustion-generator` 是否合法可建；若因科技未解锁、资源不足或无合法空地无法放置，则跳过对应夹具断言并如实打印 `SKIPPED_CANNOT_PLACE:<reason>`，绝不开启 `godMode` 注入资源或伪报 PASS/DIAG_ERROR；
   - 若 `graphite-press` 合法可建，放置 1 台未连接任何电网的 `graphite-press`（及可选 1 台未连节点的 `combustion-generator`），验证：
     - `inspect_logistics`（以单快照语义记录，不声称持续故障）报告该 `GenericCrafter` 的 `LOW_POWER` 诊断（若引擎快照中 `power.status < 0.25`）；
     - `inspect_power_network` 严格按 `PowerNetworkInspector.java` 现有契约校验返回：顶层包含 `team`、`graphCount`、`powerNetworks`、`unconnectedPowerBuildings`、`suspectedSplits`；若已放置未连线耗电/发电建筑，则断言其出现在 `unconnectedPowerBuildings` 或独立 `powerNetworks[i]`（含 `graphId`、`powerProducedPerSec`、`powerNeededPerSec`、`powerNetPerSec`、`satisfaction`、`allCount`、`coordinates`）中，作为 **`PWR-01-02`** 的载荷与未供电/孤立夹具实测证据。
4. **传送带计数交叉校验**（回应实战截图线索）：
   - 在 `set_paused(true)` 静止状态下**顺序调用两次独立 RPC**（**不声称原子共享快照**，而是显式断言两者 `bridgeSession.worldSessionId` 相等、`bridgeSession.tick` 相等、`get_buildings.truncated === false` 且 `team` 参数完全一致）：
     - `inspect_logistics({ team })` → `summary.belts`
     - `get_buildings({ team, blockName: "conveyor", limit: 300 })` → `byType` 中精确筛选 `conveyor` 以及全部传送带类方块计数（区分精确键 `conveyor` 与子串匹配 `titanium-conveyor` 等）
   - 严格比对并在控制台打印差异明细；如完全一致则断言通过，如存在差异则输出两套数据源原始计数供主控定性。
5. **未构造项诚实声明**：本脚本在 `godMode=false` 开局无法稳定构造的 `MIXED_ITEMS`、`WRONG_LIQUID`、`BLOCKED_OUTPUT`、`MISSING_INPUT`、`DROP_ZONE` 项，必须显式输出 `SKIPPED_NOT_CONSTRUCTED` 列表，**不得伪报全 6 类已通过运行时回归**。

---

## 三、`BEN-01-01`：`toolProfile` 硬隔离（`atomic`/`computed`/`macro`）与 `godMode` 审计

### ExactWriteSet（整文件互斥）
- `New`: `schemas/tool-profiles.json`
- `New`: `agent-runner/src/toolProfiles.ts`
- `New`: `agent-runner/tests/toolProfiles.test.mjs`
- `Existing`: `agent-runner/src/index.ts`
- `Existing`: `MindustryAgent/AGENTS.md`（行 109）
- `Existing`: `docs/plans/2026-12-27-continual-learning-agent-plan.md`（全部 4 处：行 15、164、341、397）

### 唯一无歧义的工具分类与轨道契约（`schemas/tool-profiles.json`）
将 `mcp-server/src/index.ts` 全部 **78 个唯一 `server.tool(...)`** 划入 **5 个互斥集合**（并集 = 78，两两交集 = ∅，由单测严格断言）：

1. **`cheatTools`（4 个，正式评测 `allowCheatTools=false` 时一律硬禁）**：
   `set_god_mode`, `god_skip_wave`, `god_spawn_unit`, `god_set_items`
2. **`hostOnlyLifecycleTools`（11 个，仅供 Runner 宿主启动/切换/退出流程使用，永远不暴露给模型、模型调用一律拦截）**：
   `launch_server`, `launch_client`, `stop_runtime`, `get_runtime_logs`, `ping_bridge`, `load_map`, `play_sector`, `load_save`, `join_server`, `leave_server`, `set_player_name`
3. **`atomicModelTools`（37 个，单目标/单次操作/直接状态读数，含模型自主留档用的 `save_game` 与默认关闭视觉时隐藏的 `capture_viewport`）**：
   `get_status`, `get_resources`, `list_maps`, `list_sectors`, `research_tech`, `dismiss_hints`, `set_paused`, `get_server_info`, `get_event_history`, `get_operation`, `list_operations`, `get_content_info`, `place_block`, `configure_block`, `write_logic`, `read_logic`, `link_logic`, `send_chat`, `get_chat_history`, `wait_ticks`, `avatar_spawn`, `avatar_status`, `avatar_move`, `avatar_command`, `avatar_despawn`, `list_schematics`, `save_game`, `list_saves`, `capture_viewport`, `camera_look_at`, `player_status`, `player_move`, `player_stop`, `get_build_plans`, `player_transfer_items`, `player_shoot_at`, `command_factory`
4. **`computedModelTools`（15 个，只读聚合、推导、预检、依赖分析）**：
   `get_game_state`, `get_tech_tree`, `inspect_logistics`, `search_schematic_library`, `get_map_overview`, `query_area`, `get_buildings`, `get_units`, `get_threats`, `inspect_power_network`, `get_factories`, `get_defense_status`, `get_production_stats`, `get_production_chain`, `can_place`
5. **`macroModelTools`（11 个，自动规划、持续采集、批处理或多项世界变更）**：
   `route_conveyor`, `auto_mine_vein`, `place_library_schematic`, `batch_actions`, `place_line`, `deconstruct_area`, `avatar_mine`, `place_schematic`, `command_units`, `player_mine`, `clear_build_plans`

校验恒等式：`4 + 11 + 37 + 15 + 11 = 78`！

同时，**明确采用累加式运行轨道（`profiles` 显式声明，禁止隐式猜测）**：
- **`atomic` 轨道**：`atomicModelTools`（`capture_viewport` 仅当 `enableVision=true` 开放；共 36 个无视觉 / 37 个含视觉）
- **`computed` 轨道**：`atomicModelTools ∪ computedModelTools`（共 51 个无视觉 / 52 个含视觉）
- **`macro` 轨道**：`atomicModelTools ∪ computedModelTools ∪ macroModelTools`（共 62 个无视觉 / 63 个含视觉）

> `categories` 仍保留原互斥三分表（`atomic: 49` / `computed: 15` / `macro: 14`），用于统计与文档对齐；运行时授权**唯一依据**为上述 `profiles` + `cheatTools` + `hostOnlyLifecycleTools`！评测报告绝不混算不同 `toolProfile` 的成绩。

### 纯函数模块与安全修复
- **`agent-runner/src/toolProfiles.ts`（零入口副作用，可被单测直接导入 `../dist/toolProfiles.js`）**：
  - 导出：`loadToolProfileConfig`、`resolveProfileTools`、`isToolAllowed`、`normalizeMaxSteps`、`assertNoGodMode`。
  - `normalizeMaxSteps(raw)`：拒绝 `0`、负数、小数、NaN 与空串，要求正整数 `>= 1`。
  - `isToolAllowed(config, profile, toolName, { enableVision, allowCheatTools })`：拒绝一切 `hostOnlyLifecycleTools`；`allowCheatTools=false` 时拒绝一切 `cheatTools`；`capture_viewport` 仅 `enableVision=true` 放行；其余严格按 `profiles[profile]` 校验。
- **`agent-runner/src/index.ts`**：
  - 新增 `--tool-profile=atomic|computed|macro`（或环境变量 `TOOL_PROFILE`，默认 `atomic` 保证评测保守安全；如需兼容旧宏跑法须显式传 `--tool-profile=macro`）；
  - **二次白名单硬拦截**：模型返回 `tool_call` 后、调用 `mcp.callTool` 前必调 `isToolAllowed`；越权调用不发往 MCP Server，直接回传结构化拒绝文本并记录日志；
  - 调用 `normalizeMaxSteps` 修复 `MAX_STEPS=0` 无限循环；
  - 为 `callOpenAiChat` 增加 `AbortController` 超时（默认 `120_000 ms`，`LLM_TIMEOUT_MS` 可配）；
  - 默认 `godMode=false` 与 `allowCheatTools=false`，响应/状态出现 `godMode=true` 时立即标记受污染并抛出中止。
- **文档枚举统一**：将 `MindustryAgent/AGENTS.md:109` 与 `docs/plans/2026-12-27-continual-learning-agent-plan.md:15,164,341,397` 全部 **5 处** `hybrid` 统一更新为 `computed`（行 341、397 仅改枚举名，保留原有任务勾选与说明结构）。

### 验证命令顺序（明确先构建后测试）
- `agent-runner` 单测从 `../dist/toolProfiles.js` 导入，必须按顺序执行：
  `cd agent-runner && npm run build && npm test`
- 隔离 worktree 无 `node_modules/` 时不复制依赖、不安装依赖，仅跑 `node --check agent-runner/tests/toolProfiles.test.mjs`，完整 `build + test` 由主控合入 `main` 后实跑。

---

## 四、并发与写集互斥核查

| 任务 | 精确写集 | 与在途 `CAM-01-03` (`scripts/cam-01-regression.mjs`) 冲突？ | 相互冲突？ |
|---|---|---|---|
| `LOG-01-03` | `scripts/verify-logistics-diagnostics.mjs` | 无 | 无 |
| `BEN-01-01` | `schemas/tool-profiles.json`, `agent-runner/src/toolProfiles.ts`, `agent-runner/tests/toolProfiles.test.mjs`, `agent-runner/src/index.ts`, `MindustryAgent/AGENTS.md`, `docs/plans/2026-12-27-continual-learning-agent-plan.md` | 无 | 无 |
| `PWR-01-02`（待 `LOG-01-03` 实测后核销） | `docs/plans/dispatch/PWR.json`, `docs/plans/README.md` | 无 | 无 |
| `BEN-01-03`（`PWR-01-02` 核销后解锁） | `agent-runner/src/projectStateMachine.ts`, `agent-runner/tests/projectStateMachine.test.mjs` | 无 | 无 |

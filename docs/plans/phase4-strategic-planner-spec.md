# Phase 4 战略规划器规格草案（科技树长期规划、跨区运输原语与 Level 5 验收）

> 类别：计划
> 阶段：草案（Phase 4 战略规划规格，**尚未实施代码**）
> 最后更新：2026-12-28
> 关联任务卡：`BEN-02-04`（来源：[wave8-final-eval-gov-plan.md](draft/wave8-final-eval-gov-plan.md) v2）
> 配套验收清单：[level5-strategic-checklist.json](../../evaluation/tasks/level5-strategic-checklist.json)
> 上游架构计划：[2026-12-27-continual-learning-agent-plan.md](2026-12-27-continual-learning-agent-plan.md)（Phase 4）

---

## 一、诚实边界与现状基线

### 1.1 规划态声明

1. **本文档是纯战略规格与接口草案，不代表任何 Phase 4 新代码或新 MCP 工具已经实现。**
2. 配套的 Level 5 验收清单 [level5-strategic-checklist.json](../../evaluation/tasks/level5-strategic-checklist.json) 顶层状态固定为 `NOT_RUN_FUTURE_PHASE4`；在 Phase 4 原语落地且在隔离环境中由真实 LLM 零作弊完成端到端对局前，**严禁向 `evaluation/runs.jsonl` 写入任何占位或伪造的毕业分数**。
3. 本文引用 `server-release.jar` 内部星图/发射台对象（如邻接扇区、导出速率等）的能力边界时，由于本规格编写阶段尚未对 Phase 4 新增 Java API 进行实测，凡未在现有仓内代码证实的底层字段与方法签名均明确标注为「**待 Phase 4 立项时对 `server-release.jar` 实测确认**」，绝不虚构 API 签名。
4. 本文签核与归档**不**自动授予后续 Java / TypeScript 代码实施权限；Phase 4 每一项实现任务均须重新经过标准开发流程（Act 1 → 门 1 → Act 2 → 门 2 锁定 `ExactWriteSet`）。

### 1.2 现有 83 个已注册 MCP 工具基线

权威来源：[schemas/tool-profiles.json](../../schemas/tool-profiles.json) 与 [docs/reference/mcp-tools.md](../reference/mcp-tools.md)。五集合两两互斥且并集严格等于 83 个已注册工具：

| 互斥集合 | 数量 | 自治模型开放口径 | 与 Phase 4 战略层的关系 |
| --- | ---: | --- | --- |
| `cheatTools` | 4 | 默认硬拒（`allowCheatTools=false`） | 严禁用于任何 Level 5 考核（`set_god_mode` / `god_skip_wave` / `god_spawn_unit` / `god_set_items`） |
| `hostOnlyLifecycleTools` | 11 | 永远硬拒（`HOST_ONLY_LIFECYCLE_TOOL`） | 含 `play_sector`、`load_map`、`load_save` 等宿主机切图与进程控制，必须保留在宿主机侧 |
| `atomicModelTools` | 37 | `atomic` / `computed` / `macro` 开放（`capture_viewport` 受视觉门禁） | 提供 `research_tech`、`list_sectors`、`get_resources`、`save_game`、`get_event_history` 等基础读写 |
| `computedModelTools` | 20 | `computed` / `macro` 开放 | 提供 `get_tech_tree`、`get_game_state`、`inspect_logistics`、`inspect_power_network`、`get_production_stats`、`get_defense_status`、`predict_defense_wave` 等只读分析 |
| `macroModelTools` | 11 | 仅 `macro` 开放 | 提供 `batch_actions`、`command_units`、`place_schematic` 等批量/宏操作 |
| **合计** | **83** | — | 全部不含任何发射台配置、跨区导出调度或星图邻接查询工具 |

### 1.3 已具备原语 vs Phase 4 待实现原语边界矩阵

| 战略能力域 | 状态 | 对应工具 / 源码依据 | 当前真实能力与缺口 |
| --- | --- | --- | --- |
| 科技树节点查询 | **已具备（基础）** | `get_tech_tree`（`bridge-mod/src/main/java/mindustrymcp/TechHandlers.java`） | 返回 `name`、`contentType`、`parent`、`unlocked`、`parentUnlocked`、`objectivesComplete`、`canResearch`、`remainingRequirements`、`affordable`、`objectives`；**缺口**：仅暴露直接 `parent`，无完整 DAG 拓扑排序、子孙解锁价值评估、多阶段目标闭包或跨基地库存匹配建议 |
| 拟真科技解锁 | **已具备** | `research_tech`（`TechHandlers.java`） | 拟真下校验 `parentUnlocked`、`areObjectivesComplete(node)` 与当前默认核心库存；扣减 `finishedRequirements` 差额，调用 `node.save()`、`node.content.unlock()` 并触发 `EventType.ResearchEvent`；**注意**：会直接消耗当前活跃扇区核心库存，缺乏「安全基地研究守卫」 |
| 预设扇区列表 | **已具备（受限）** | `list_sectors`（`bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`） | 仅遍历 `Vars.content.sectors()` 返回预设扇区（`name`/`planet`/`difficulty`/`captureWave`/`sectorId`/`hasSave`/`isCaptured`/`isAttacked`）；**缺口**：不包含非预设普通数字扇区，不返回星图邻接边、相邻敌对威胁来源、跨区进出口速率或资源分布摘要 |
| 进入战役扇区 | **已具备（仅宿主）** | `play_sector`（`GameStateHandlers.java`） | 仅客户端模式可用，属 `hostOnlyLifecycleTools`（自治模型永远硬拒）；异步加载需轮询 `get_game_state`；带 `resetSave=true` 参数时存在删档风险，必须严格受宿主机与存档门禁约束 |
| 通用建筑配置 | **已具备（无发射台语义）** | `configure_block`（`bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`） | 仅支持 `item:`/`liquid:`/`int:`/`bool:`/`str:`/`clear` 等常规配置并回读校验；代码核验**零 `LaunchPad` 专用逻辑**，无法安全地绑定/校验发射台目标扇区 |
| 单扇区运行态与存档 | **已具备** | `get_status`、`get_game_state`、`get_resources`、`get_factories`、`get_production_stats`、`inspect_power_network`、`inspect_logistics`、`get_defense_status`、`get_event_history`、`save_game`、`list_saves` | 支撑单扇区工业/电力/防线验收与本地存档，尚无跨扇区聚合索引与多基地健康快照 |
| 战役记忆骨架 | **已具备（静态骨架）** | `MindustryAgent/campaign/serpulo-progress.json`、`curriculum-state.json`、`strategy-notes.md`、`MindustryAgent/skills/08-campaign/CAMP-001-tech-tree-timing.md` | 已有手工记录骨架与 `CAMP-001`（`status: candidate`）经验原则，尚无自动化战略调度器驱动更新 |
| 科技树长期规划器 | **待实现（Phase 4）** | 拟名 `plan_tech_roadmap` | 尚未立项与实现；见第二节 |
| 星图邻接与威胁图谱 | **待实现（Phase 4）** | 拟名 `get_sector_graph` | 尚未立项与实现；见第三节 |
| 跨区运输与发射台观测 | **待实现（Phase 4）** | 拟名 `get_intersector_logistics` | 尚未立项与实现；见第三节 |
| 战役推进路径规划 | **待实现（Phase 4）** | 拟名 `plan_campaign_route` | 尚未立项与实现；见第三节 |
| 发射台目标扇区配置 | **待实现（Phase 4）** | 拟名 `configure_launch_pad` | 尚未立项与实现；见第三节 |
| 后方导出配额/底线策略 | **待实现（Phase 4）** | 拟名 `set_sector_export_policy` | 尚未立项与实现；见第三节 |
| 受控跨区发射/切换编排 | **待实现（Phase 4）** | 拟名 `dispatch_sector_transition`（拟归宿主机） | 尚未立项与实现；见第三节 |

---

## 二、科技树长期规划器规格（规划态）

### 2.1 对现有 `TechHandlers.java` 契约的复用边界

长期规划器优先以只读计算层构建在既有 `get_tech_tree` 输出之上，**不篡改、不绕过 `research_tech` 的拟真扣费与前置校验**。既有接口已确认契约：

- `get_tech_tree`：参数 `planet`（默认当前对局行星）、`status`（`all` / `unlocked` / `available` / `locked`）、`query`、`limit`（`1..200`）。返回每个节点的 `name`、`contentType`、`parent`、`unlocked`、`parentUnlocked`、`objectivesComplete`、`canResearch`、`remainingRequirements`、`affordable` 与 `objectives[]`。
- `research_tech`：参数 `name`。拟真（`godMode=false`）下可能返回/抛出：
  - `alreadyUnlocked: true`：已解锁，无副作用；
  - `PARENT_LOCKED`：父节点未解锁；
  - `OBJECTIVES_INCOMPLETE`：扇区占领/生产等附加目标未完成；
  - `NO_CORE`：当前无核心库存；
  - `INSUFFICIENT_RESOURCES`：附带 `missingItems[]`（含 `item`/`required`/`have`/`missing`）；
  - 成功解锁：扣除 `remainingRequirements` 并写入 `finishedRequirements`、`node.save()`、`EventType.ResearchEvent`。

> **注意**：`get_tech_tree` 单次查询默认 `limit=60`、硬上限 `200`；若规划器需要全行星完整依赖图，必须校验 `truncated == false`，或在截断时按状态/分页/专用接口补齐，否则不得宣称「已覆盖全科技树」。

### 2.2 拟定工具契约：`plan_tech_roadmap`（`PLANNED_NOT_IMPLEMENTED`）

- **建议归属集合**：`computedModelTools`（纯只读，无世界副作用）。
- **定位**：基于科技树快照、阶段目标清单与多扇区库存/安全等级摘要，计算合法的长期研究顺序与研究地点建议；**不执行扣费解锁**。

**拟定输入参数**：

```json
{
  "planet": "serpulo",
  "targetNodes": ["graphite-press", "silicon-smelter", "launch-pad"],
  "currentSectorId": 64,
  "sectorContext": {
    "isSafeHub": false,
    "inEmergencyMode": false,
    "waveTimeSeconds": 45,
    "reserveFloors": { "copper": 150, "lead": 100 }
  },
  "safeHubCandidates": [
    {
      "sectorName": "groundZero",
      "sectorId": 15,
      "isCaptured": true,
      "isAttacked": false,
      "hasVerifiedDefense": true,
      "coreItems": { "copper": 1200, "lead": 900 }
    }
  ],
  "maxDepth": 32
}
```

**拟定输出结构**：

- `evidenceBasis`: 固定标注 `"tech-tree-snapshot"`（区分与实时引擎状态同步）。
- `truncatedWarning`: 若输入快照来自 `truncated: true` 的 `get_tech_tree`，必须显式置 `true` 并列明缺失风险。
- `orderedSteps[]`: 按前置拓扑与优先级排列的研究序列，每项包含：
  - `node`: 目标节点名；
  - `prerequisites[]`: 直接与间接未解锁前置；
  - `depth`: 依赖深度；
  - `status`: `"ready" | "blocked_parent" | "blocked_objective" | "blocked_resources" | "unlocked"`；
  - `remainingRequirements[]`: 扣除 `finishedRequirements` 后的真实缺口；
  - `recommendedSector`: 建议执行研究的扇区（优先安全后方基地）；
  - `allowResearchHereNow`: 布尔值，受安全基地研究守卫制约；
  - `blockingReasons[]`: 若禁止当前研究，给出确定原因码（如 `FRONTLINE_DRAIN_RISK`、`EMERGENCY_MODE_ACTIVE`、`RESERVE_FLOOR_BREACH`、`OBJECTIVES_INCOMPLETE`、`INSUFFICIENT_RESOURCES`）。
- `blockedByObjectives[]`: 无法仅靠资源解锁、必须先完成特定战役目标（如占领指定扇区/生产指定物品）的节点列表。
- `totalMissingItems`: 汇总整个目标闭包仍缺的材料总计（扣除已解锁节点与已完成份额）。

### 2.3 依赖排序算法约束

1. **有向无环图构建**：以 `parent` 指向子节点构建主树边，同时将可解析的 `objectives`（如「先研究某前置科技」或「先占领某扇区」）标为附加前置边；若检测到环路或未知节点名，立即返回确定性错误并中止，严禁死循环。
2. **目标闭包剪枝**：仅展开到达 `targetNodes` 所必需的未解锁祖先节点，避免把无关分支混入近期采购预算。
3. **优先级排序规则**（在满足拓扑前置前提下）：
   - 优先序 1：基础物流与生存前置（对齐 `CAMP-001` 早期路径：`conveyor` → `mechanical-drill` → `duo` → `copper-wall` / `copper-wall-large` → `junction` → `router` → `scatter`）；
   - 优先序 2：阻塞当前阶段新资源解锁的节点（如冰冻森林的 `graphite` 链）；
   - 优先序 3：单位成本低且同时为多个目标节点充当共享前置的节点（高扇出度优先）；
   - 优先序 4：后方基地已 `affordable` 且无前线抽干风险的节点。
4. **防幻觉约束**：节点材料成本一律取自实时 `get_tech_tree` 输出（`remainingRequirements`），严禁将模型记忆或过时文档数值硬编码为求解器事实源。

### 2.4 安全基地研究策略（对齐 `CAMP-001` 防抽干纪律）

实际调用 `research_tech` 前，上层战略守卫（规划在 `agent-runner` 或 Phase 4 策略模块）必须依次执行以下检查：

1. **紧急态硬禁**：`EmergencyGuard` 处于 `EMERGENCY_MODE` 或 `RECOVERING` 时，一律禁止发起 `research_tech`。
2. **波次临近硬禁**：当前为未占领/受攻击扇区且 `waveTimeSeconds < 20`（与现有 `waveImminentSeconds` 对齐）或场上存在存活敌军时，默认禁止消耗核心建材进行研究。
3. **核心储备底线（Reserve Floor）**：拟扣除的 `remainingRequirements` 若会使当前扇区任意防御/发电关键资源低于预设安全水位（如维持防线补墙、炮塔弹药与急救发电所需），拒绝在当前扇区研究，返回 `RESERVE_FLOOR_BREACH`。
4. **研究地点优先级**：
   - 第 1 优先级：`safe_industrial_hub`（已占领、无在攻/相邻威胁、`engineering-registry` 关键工程为 `VERIFIED`）；
   - 第 2 优先级：防线已 `VERIFIED` 且处于波间安全期的过渡扇区；
   - 第 3 优先级（例外放行）：开荒/前线扇区**仅当**「当前目标解锁被 `plan_tech_roadmap` 标记为推进必需（如解锁本图关键加工建筑）且扣费后不跌破 Reserve Floor 且不在 `EMERGENCY_MODE`」时允许研究。
5. **开新图前收尾窗口**：宿主机在发起下一次 `play_sector` 切入新扇区前，应先在当前安全基地检查 `get_tech_tree(status="available")`，尽可能消化盈余库存解锁无风险科技，随后执行 `save_game`。
6. **审计留痕**：每次成功或失败的 `research_tech` 调用后，必须借助 `get_event_history` 确认 `ResearchEvent` 并在关键节点落盘存档。

---

## 三、跨区运输、发射台与星图邻接扇区待补原语规格（规划态）

### 3.1 仓内已导出的原版发射相关方块事实（`release build 160.9`）

以下参数直接引自 `MindustryAgent/knowledge/game-params/blocks.json`（由隔离无头服务端 `get_content_info` 导出，导出时间记录见 `MindustryAgent/knowledge/game-params/version.json`），供 Phase 4 规划预算参考：

| 方块 ID | 尺寸 | 生命值 | `itemCapacity` | `liquidCapacity` | `powerConsumePerSec` | 建造材料 (`requirements`) | 其他已导出输入 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `launch-pad` | `3×3` | `360` | `100` | — | `240` | `copper: 350`, `lead: 200`, `titanium: 150`, `silicon: 140` | `hasItems: true`, `hasPower: true`, `hasLiquids: false` |
| `advanced-launch-pad` | `4×4` | `640` | `100` | `40` | `480` | `copper: 350`, `lead: 300`, `titanium: 200`, `silicon: 250` | `inputLiquids: oil 9/s` |
| `landing-pad` | `4×4` | `640` | `100` | `3000` | — | `copper: 200`, `graphite: 100`, `titanium: 100` | `hasPower: false`, 原始导出含 `inputLiquids: water 90000/s`（*） |
| `interplanetary-accelerator` | `7×7` | `3920` | `25000` | — | `600` | `copper: 16000`, `titanium: 12000`, `thorium: 13000`, `silicon: 11000`, `phase-fabric: 5000`, `surge-alloy: 6000` | `inputItems: copper 8000, lead 8000, thorium 4000, silicon 5000` |

> （*）**诚实核验提醒**：`landing-pad` 的原始导出值 `inputLiquids: water 90000/s` 与常规液体建筑语义明显不同（疑似特殊触发/缓存字段或序列化换算口径差异），`launch-pad` 实际发射周期与单次发射量亦未在当前 `blocks.json` 中体现。Phase 4 立项实施前**必须**对照 `release build 160.9` 的 `server-release.jar` 实测复核，严禁依据上述占位字段直接写死发射速率公式。

### 3.2 待补只读原语（拟归属 `computedModelTools`）

#### (1) `get_sector_graph`（星图邻接扇区与威胁图谱）

- **状态**：`PLANNED_NOT_IMPLEMENTED`。
- **弥补缺口**：现有 `list_sectors` 仅列出 `Vars.content.sectors()` 预设扇区，不含普通数字扇区与邻接关系。
- **拟定输入**：`planet`（默认当前行星）、`includeUnvisited`（布尔）、`originSectorId`（可选，局部 BFS 子图）、`maxHops`（可选，默认 `2`，防响应体过大）。
- **拟定输出**：
  - `nodes[]`：`sectorId`、`presetName`（可为空）、`planet`、`hasSave`、`isCaptured`、`isAttacked`、`enemyBasePresent`、`difficulty`/`threat`（若引擎提供）、`knownResources[]`（未探索扇区显式为 `null` 或 `unknown`，禁止全图透视作弊）。
  - `edges[]`：`fromSectorId`、`toSectorId`、`relation`（`adjacent`）。
  - `vulnerabilitySummary`：列出当前处于 `isAttacked=true` 或邻接未占领敌方基地的已占领扇区。
  - `dataAvailability`：标注各字段来自真实引擎读取或 `unavailable`。
- **底层待确认项**：`Sector` 类邻接查询与敌方基地判定在 `server-release.jar` 中的精确方法签名与 headless 兼容性（须在 Phase 4 M1 阶段实测确认）。

#### (2) `get_intersector_logistics`（跨区进出口与发射台状态快照）

- **状态**：`PLANNED_NOT_IMPLEMENTED`。
- **弥补缺口**：现有 `get_factories` / `get_production_stats` 仅观测当前活跃扇区内部，无法掌握发射台绑定目标与跨区供给。
- **拟定输入**：`planet`、`sectorId`（可选，默认汇总全部已知存档扇区）。
- **拟定输出**：
  - `currentSectorLaunchPads[]`：当前扇区每座 `launch-pad` / `advanced-launch-pad` / `landing-pad` 的坐标、供电健康、液体供给（如适用）、当前绑定目标扇区（若未配置则为 `null`）与缓冲物品。
  - `sectorFlows[]`：按扇区记录导出（`export`）与导入（`import`）物品速率，**必须严格区分** `observed`（实测）与 `estimated`（推算）口径，无数据时标 `unavailable`。
  - `anomalies[]`：例如 `LAUNCH_PAD_UNPOWERED`、`LAUNCH_PAD_NO_TARGET`、`LAUNCH_PAD_TARGET_LOCKED`、`EXPORT_EXCEEDS_NET_PRODUCTION`、`HUB_RESERVE_BREACH`。

#### (3) `plan_campaign_route`（战役推进与资源补给路径规划）

- **状态**：`PLANNED_NOT_IMPLEMENTED`。
- **定位**：纯只读求解器；结合 `get_sector_graph`、`plan_tech_roadmap` 与 `get_intersector_logistics`，输出候选下一扇区排序（考虑解锁关键新资源、难度、邻接敌基数量、所需科技前置与推荐后方导出源），不触发切图或发射。

### 3.3 待补写操作原语与宿主边界

#### (1) `configure_launch_pad`（发射台目标扇区配置）

- **状态**：`PLANNED_NOT_IMPLEMENTED`（建议立项时裁定归属 `atomicModelTools` 或并入增强后的 `configure_block`）。
- **拟定输入**：`x`、`y`、`targetSectorId`（整数，或 `null`/`"clear"` 解除绑定）。
- **拟真与校验要求**：
  - 校验目标格确实为己方 `launch-pad` / `advanced-launch-pad`；
  - 校验 `targetSectorId` 在目标行星上存在且合法可达（严禁绑定未解锁/不存在/跨行星非法目标）；
  - 沿用 `ACT-01-01` 操作状态机语义：分配 `operationId`，执行配置后读回校验，未读回一致时如实返回 `CONFIGURE_NOT_VERIFIED` 或 `CONFIGURE_OUTCOME_UNKNOWN`，**严禁将 `QUEUED` 伪报为 `COMPLETED`**；
  - 绑定 `bridgeSession.worldSessionId`，切图后旧操作记录失效。

#### (2) `set_sector_export_policy`（后方导出配额与底线保护策略）

- **状态**：`PLANNED_NOT_IMPLEMENTED`（待立项时确定是纯 `agent-runner` 策略层状态还是带 Bridge 逻辑联动）。
- **作用**：为每个 `safe_industrial_hub` / `export_feeder` 维护允许导出的物品清单、目标扇区与**不可侵占的 Reserve Floor 底线**；当库存跌破底线或触发 `LOW_POWER` 时，暂停自动发射建议或提醒关闭发射供料。

#### (3) `dispatch_sector_transition`（宿主机侧受控跨区发射/切区编排）

- **状态**：`PLANNED_NOT_IMPLEMENTED`。
- **硬边界**：**必须归属 `hostOnlyLifecycleTools`**（与现有 `play_sector`、`load_save` 同级，对自治模型永远硬拒 `HOST_ONLY_LIFECYCLE_TOOL`），由宿主机测试框架或人工授权控制面调用。
- **核心动作契约**：
  1. 校验源扇区已完成 `save_game` 且最近存档有效（`list_saves` 可见）；
  2. 默认**禁止** `resetSave=true`（除非人工/隔离测试夹具显式传入且限定在隔离 `runtime/`）；
  3. 仅允许携带原版规则允许的合法核心物资与已解锁建筑规格，严禁注入资源；
  4. 异步切换完成后轮询 `get_game_state` 确认 `worldSessionId` 变更、`inGame == true` 且 `primaryCore != null`；
  5. 触发旧会话缓存事件与未完成 `operationId` 自动失效（对齐 `BRG-01-02`）。

### 3.4 全局拟真与安全约束

1. **默认拟真**：所有 Phase 4 原语与 Level 5 评测默认 `godMode=false`、`allowCheatTools=false`，严禁调用 `god_skip_wave`、`god_set_items`、`god_spawn_unit` 或篡改波次/占领计数。
2. **严禁无中生有与全图作弊**：不得绕过科技树、建造材料、供电与液体前置凭空传输资源；未访问扇区的资源/布局在 `get_sector_graph` 中必须如实标记未知。
3. **会话与本地监听安全**：所有 Bridge 请求经 `BridgeDispatcher` 调度回 Arc 主线程；`BridgeServer` 默认仅绑定 `127.0.0.1` 与常量时间 Token 校验，禁止暴露无鉴权远程接口。
4. **存档与 Steam 隔离**：一切战略层调试与考核必须运行于隔离 `runtime/`（如隔离端口 `16568`），严禁读取、覆盖或删除用户 Steam 真实存档。
5. **运行轨道硬隔离**：向 `schemas/tool-profiles.json` 新增任何 Phase 4 工具时，必须同步更新集合分类、`docs/reference/mcp-tools.md` 与 `toolProfiles.test.mjs`，严禁在 `atomic` 评测中静默混入未登记的 `computed` 或 `macro` 工具。

---

## 四、后方工业基地维护规则与跨扇区风险隔离

### 4.1 扇区角色分类（扩展 `MindustryAgent/campaign/serpulo-progress.json` 草案）

未来在 Phase 4 将各已发现扇区纳入统一角色状态机管理（状态变更须以实测证据为据，不替代运行时 `list_sectors` / 未来 `get_sector_graph`）：

| 角色标签 | 准入条件 | 允许的战略行为 | 禁止的行为 |
| --- | --- | --- | --- |
| `safe_industrial_hub` | 已占领、`isAttacked == false`、无相邻未清除敌方基地威胁（待 `get_sector_graph` 支持）、核心工业/发电/防线工程均 `VERIFIED` | 作为首选科研枢纽与综合出口源、承接产能扩建 | 无保护地把发电燃料或防御建材抽干至 Reserve Floor 以下 |
| `export_feeder` | 已占领、专项矿产净产出稳定且电网正净功率、威胁等级低 | 按 `set_sector_export_policy` 向枢纽或前线定向导出单一/少量富余资源 | 承担高风险科研主节点或忽视邻接威胁告警 |
| `frontline_active` | 正在开荒或未占领、或仍存在持续波次压力 | 优先防御、本地基础自给、必要时接收后方导入 | 默认禁止非必需 `research_tech`（防抽干前线建材） |
| `under_attack_alert` | 原已占领扇区出现 `isAttacked == true` 或邻接敌方基地触发反击风险 | 立即冻结新导出配额、标为高优回防候选、触发战略告警 | 禁止再将其作为唯一科技/资源供给单点 |
| `degraded_hub` | 原枢纽出现 `LOW_POWER`、关键厂线 `DEGRADED`、或 `get_production_stats` 显示关键资源持续负净产出 | 暂停导出并派发修复任务，验收通过后方可恢复 `safe_industrial_hub` | 禁止继续无视亏空向外发射资源 |

### 4.2 后方基地维护检查清单（拟定定期巡检规则）

在每次切入新扇区前或关键阶段转换时，对活跃后方基地执行：

1. **电力冗余**：`inspect_power_network` 确认独立电网 `netPowerPerSec >= 0`，蓄电池未持续归零，发电燃料供应零 `UPSTREAM_INPUT_ABSENT`。
2. **物流与工厂健康**：`inspect_logistics` 确认零严重阻塞/混线/断料，`get_production_stats` 显示目标导出物品的净产出大于导出消耗。
3. **防御与红圈安全**：`get_defense_status` 确认若受波次/相邻威胁影响，防线弹药充足且无 `TURRET_NO_AMMO` 与红圈误建。
4. **Reserve Floor 保护**：每个导出物资均配置最小本地保留量（建议包含：重建核心防御墙/炮塔的基础铜铅、维持发电机的最低燃料缓冲、以及应急硅/钛余量）。
5. **可恢复存档**：维护核验通过后调用 `save_game`，记录槽位与 `worldSessionId` 摘要到战略索引。

### 4.3 跨扇区风险隔离矩阵

| 风险类型 | 隔离策略 | 失败兜底行为 |
| --- | --- | --- |
| **科研抽干前线** | 前线默认禁用 `research_tech`，研究尽量集中在 `safe_industrial_hub` | 仅当推进强依赖且不跌破 Reserve Floor、非 `EMERGENCY_MODE` 时特批 |
| **单一枢纽失守/断电** | 不允许全战役仅依赖单一扇区提供关键基础物资；出现 `under_attack_alert` 立即移出首选供给池 | 降级为 `degraded_hub` 或 `under_attack_alert`，暂停导出并切换备选源 |
| **跨区切图丢档** | `dispatch_sector_transition` 强制前置 `save_game` 校验，默认禁止 `resetSave=true` | 校验失败时拒绝切区并保留当前扇区运行态 |
| **会话状态串扰** | 绑定 `bridgeSession.worldSessionId`；切图后失效旧事件、旧队列与旧 `engineering-registry` 瞬时快照 | 新会话启动时强制执行 6 步实况校准（Reconciliation），不信旧快照 |
| **记忆污染** | `world_state/`（单扇区瞬时状态）与 `campaign/`（跨扇区战略汇总）严格分离，技能文件禁止硬编码地图坐标 | 发现跨图适用失败时由 `skillLifecycle.ts` 降级为 `needs_revision` 并关联失败反例 |
| **评测轨混用** | `Level 5` 记录必须标注真实 `toolProfile`、`memoryMode`、`model`、`godModeTainted=false` | 与 `compare-eval-runs.mjs` / `eval-report.mjs` 一致，违者拒绝合算 |

---

## 五、Phase 4 分阶段实施路线与门禁依赖

> 以下各里程碑均为**未来独立规划阶段**，实施前均须按仓库 SDD 流程完成 Act 1 草案、门 1 签核、Act 2 独立评审与门 2 `ExactWriteSet` 锁定。

1. **M1 — 引擎 API 实测盘点**：在隔离 `runtime/` 核验 `release build 160.9` 的 `server-release.jar` 中 `Sector` 邻接关系、`LaunchPad` / `AdvancedLaunchPad` / `LandingPad` 真实配置与发射周期、`SectorInfo` 导入/导出字段，消除本文第三节标注的待确认项。
2. **M2 — 只读战略原语实现**：增量实现 `get_sector_graph`、`get_intersector_logistics`、`plan_tech_roadmap` 与 `plan_campaign_route`（归属 `computedModelTools`），配单测与隔离烟雾测试。
3. **M3 — 受控发射台配置与导出策略**：实现 `configure_launch_pad`（遵循 `ACT-01-01` 读回核验）、`set_sector_export_policy` 与宿主机侧 `dispatch_sector_transition`（严格归属 `hostOnlyLifecycleTools`），同步 `schemas/tool-profiles.json`、`docs/reference/mcp-tools.md` 与 `toolProfiles.test.mjs`。
4. **M4 — 战略层运行时与记忆扩展**：扩展 `agent-runner/` 战略守卫（落实安全基地研究检查与 Reserve Floor 保护）及 `MindustryAgent/campaign/` 扇区角色/导出记录格式。
5. **M5 — Level 5 战役毕业考核**：对照 [level5-strategic-checklist.json](../../evaluation/tasks/level5-strategic-checklist.json) 在隔离环境中由真实 LLM 零作弊、零人类实时指导完成全新 Serpulo 战役毕业考核并归档真实指标报告。

---

## 六、与 Level 5 验收清单的对齐说明

- [level5-strategic-checklist.json](../../evaluation/tasks/level5-strategic-checklist.json) 采用 `schemaVersion: 1`，顶层与每条毕业验收项均固定标注 `executionStatus` / `status: "NOT_RUN_FUTURE_PHASE4"`。
- 清单显式分离 `implementedPrimitives[]`（当前 83 个已注册工具中与战略层直接相关的已实现项）与 `plannedPrimitives[]`（本文定义、尚未实现的 Phase 4 原语）。
- 只有当对应 `plannedPrimitives` 完成标准 SDD 实施并通过单测/烟雾测试，且在隔离环境（`godMode=false`、`allowSteamSaves=false`）由真实 LLM 产出了可验证的客观日志与回放存档后，才允许更新 `evaluation/tasks/level5-strategic-checklist.json` 的执行状态并将真实指标写入 `evaluation/runs.jsonl`。

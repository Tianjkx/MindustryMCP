# Wave 7 实施草案 v2（`CMP-WIRE` 五模块接线 + `BEN-02-01` + `GOV-01-01` + `GOV-01-02`）

> 类别：计划
> 阶段：草案（v2，已闭环 Act 2 Round 1 全部 2 High + 7 Medium 意见）
> 最后更新：2026-12-28
> 目标：把 Wave 4/6 已落地的 5 个只读计算/预检模块正式注册为新的 `computed` MCP 工具（**78 → 83 个工具**），同时推进 `BEN-02-01`、`GOV-01-01`、`GOV-01-02`。
> 依赖顺序：**阶段 A** 并行放行 `CMP-WIRE`（由主控在门 2 签核时作为正式 `CMP-03-01` 登记入 `docs/plans/dispatch/CMP.json`）+ `BEN-02-01` + `GOV-01-01`（均彼此零重叠，且与在途 `CAM-01-03` 零冲突）；**阶段 B** 待 `CMP-WIRE` 合入后再放行 `GOV-01-02`，直接按最终 **83 个已注册工具** 一次性写准，避免 78→83 返工！

---

## 一、`CMP-WIRE`（正式卡号 `CMP-03-01`）：5 个只读 `computed` 工具统一接线（78 → 83 工具）

> 治理登记说明：门 2 签核时，由主控在控制面提交中向 `docs/plans/dispatch/CMP.json` 增设 `CMP-03` 包 / `CMP-03-01` 卡（锁定下方 `ExactWriteSet`、`approvedPlanBlob` 与 `writeSetDigest`），**不把 `CMP.json` 混入实施会话代码写集**。

### ExactWriteSet
- `New`: `bridge-mod/src/main/java/mindustrymcp/ComputedHandlers.java`
- `Existing`: `bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`
- `Existing`: `mcp-server/src/index.ts`（ESM `NodeNext`，本地模块导入必须用 `.js` 后缀，如 `./cmp/productionDemand.js`）
- `Existing`: `schemas/tool-profiles.json`
- `Existing`: `agent-runner/tests/toolProfiles.test.mjs`
- `Existing`: `scripts/smoke-test.mjs`

### 5 个新工具的精确公开签名与 MCP 参数映射（全部归入 `computedModelTools`：`15 → 20`，总数 `78 → 83`）

1. **`compute_production_demand`**（纯 TS，直接导入 `./cmp/productionDemand.js` 的 `computeProductionDemand(input: ProductionDemandInput): ProductionDemandResult`）：
   - 输入：`targetResourceId`（必填，`item:<name>` 或 `liquid:<name>`）、`targetPerSecond`（必填，`> 0`）、`recipes`（必填数组，明确要求调用方传入或由上层从 `get_production_chain` 投影而来；**不编造、不静默猜测缺失配方**）、可选 `maxDepth`、`maxBranches`。
   - 返回：`ProductionDemandResult` 原样序列化 JSON（含 `status`、`branches`、`potentialBottlenecks`、`reasons`）；非法参数抛出清晰错误消息。
2. **`evaluate_drill_layouts`**（Bridge `ComputedHandlers`）：
   - 参数：`x, y`（必填整数中心/矿簇格）、`drill`（必填，方块名解析为 `Drill`）、`item`（可选，物品名解析为 `Item`；若指定 `item` 调用 `DrillLayoutEvaluator.evaluateFromWorld(x, y, maxRadius, item, drill, team, options)`，否则取 `Vars.world.tile(x, y)` 并调用 `evaluateFromCluster(tile, maxRadius, drill, team, options)`）、`maxRadius`（可选整数，默认 `8`，夹到 `1..24`）、`team`（可选，默认 `defaultTeam`）、`maxCandidates` / `maxDrills` / `strategy`（可选，映射到 `EvaluationOptions`）。
   - 返回：`DrillLayoutEvaluator.toJson(result)`，**纯只读不放置**。
3. **`preflight_blueprint`**（Bridge `ComputedHandlers`）：
   - 直接调用 `BlueprintPreflight.checkFromParams(params): Jval`（透传 `team`、`ignoreUnits`、`base64`/`anchorX`/`anchorY`/`rotation` 或 `placements[]`）。
   - 返回：`BlueprintPreflight` 原生 `Jval` 结果（含 `allPlacementsValid`、`materialsSufficient`、`allValid`、`warnings[]`），**纯只读不放置**。
4. **`analyze_logistics_route`**（Bridge `ComputedHandlers`）：
   - 参数：`x1, y1, x2, y2`（必填整数）、`team`（可选，默认 `defaultTeam`）、`belt`（可选，默认 `conveyor` 解析为 `Block`）、`junction`（可选，默认 `junction` 解析为 `Block`）、`bridge`（可选，空或 `item-bridge` 解析为 `Block`）、`allowJunctions` / `allowBridges` / `mergeGoal`（可选布尔）、`maxNodes`（可选整数，默认 `2000`）。
   - 调用 `LogisticsRouteAnalyzer.analyzeFromWorldAsJson(x1, y1, x2, y2, team, belt, junction, bridge, allowJunctions, allowBridges, mergeGoal, maxNodes)`。
   - 返回：原生 `Jval`（显式 `dryRun: true, modifiesWorld: false`）。
5. **`predict_defense_wave`**（Bridge `ComputedHandlers`）：
   - 参数：`waveTeam`（可选，空则 `null` 由模块默认绑定 `rules.waveTeam`）、`defenderTeam`（可选，空则 `null` 由模块默认绑定 `rules.defaultTeam`）、`upcomingWaves`（可选整数，默认 `5`）、`maxSteps`（可选整数，默认 `512`）。
   - 调用 `DefenseWavePredictor.predict()` 或 `DefenseWavePredictor.predict(waveTeamOverride, defenderTeamOverride, upcomingWaves, maxSteps)`。
   - 来源标签严格对齐代码常量：**`vanilla-pathfinder-flowfield`**、**`straight-line-air`**、**`rules-spawns-projection`**。

### 同步更新与断言
- `MindustryMcpPlugin.java`：注册 `ComputedHandlers.registerAll(dispatcher)`。
- `schemas/tool-profiles.json`：5 个新工具仅加入 `computedModelTools`（`15 → 20`）和 `categories.computed`（`15 → 20`），总工具数 `78 → 83`（`4 + 11 + 37 + 20 + 11 = 83`）。
- `agent-runner/tests/toolProfiles.test.mjs`：更新总数断言 `78 → 83` 与 `computedModelTools` 断言 `15 → 20`，保留动态解析 `mcp-server/src/index.ts` 的 1:1 校验。
- `scripts/smoke-test.mjs`：新增 5 个新工具的无作弊只读烟雾调用（`compute_production_demand` 传最小合成配方、`predict_defense_wave` / `preflight_blueprint` / `analyze_logistics_route` / `evaluate_drill_layouts` 使用当前加载地图的合法坐标或显式检查返回结构与来源字段，**不依赖特定地图战况结果、不开启 `godMode`**）；如实说明当前 `smoke-test.mjs` 动态选取支持 `survival` 的地图（不在脚本中伪称固定了 `Ancient Caldera`）。

---

## 二、`BEN-02-01`：`metricsLogger.ts` 与 `eval-report.mjs`（严格对齐源计划 7 维评分）

### ExactWriteSet
- `New`: `agent-runner/src/metricsLogger.ts`
- `New`: `scripts/eval-report.mjs`
- `New`: `agent-runner/tests/metricsLogger.test.mjs`

### 字段与 7 维加权公式（严格对齐 `docs/plans/2026-12-27-continual-learning-agent-plan.md:394-408`）
- **`metricsLogger.ts`**（`evaluation/runs.jsonl` 追加写 + 解析校验，零入口副作用）：
  - 基础元数据：`schemaVersion`、`runId`、`timestamp`、`model`、`toolProfile`（`atomic`/`computed`/`macro`）、`memoryMode`（`none`/`readonly`/`learning`）、`sector`、`testType`、`episodeCount`、`godMode`（布尔，`true` 标记 `godModeTainted: true`）；
  - 客观结果：`captured`、`waveReached`、`humanInterventions`、`durationSec`；
  - 工程质量：`deconstructReworkRate`、`factoryActiveRatio`、`oreUtilizationRate`、`avgRecoverySec`；
  - 成本效率：`toolCallsTotal`、`invalidToolCallRate`、`promptTokens`、`completionTokens`、`estimatedCost`、`skillsUsed`、`skillReproPassRate`；
  - 可选分项实测值（均允许 `null`）：`defenseScore`、`autonomyScore`。
- **`scripts/eval-report.mjs`**：
  - 按 `(toolProfile, model, sector)` **分轨聚合（严禁混算不同 `toolProfile`，且自动隔离 `godModeTainted=true` 记录）**。
  - **7 维权重（满分 100）**：
    1. **任务完成度（25%）**：由 `captured`（`true=100` / `false=0`；缺失为 `null`）
    2. **军事防御能力（20%）**：直接读取 `defenseScore`（0–100，若缺失保留 `null`，严禁瞎编）
    3. **工业生产效率（15%）**：基于 `factoryActiveRatio` 与 `oreUtilizationRate` 均值换算 0–100（全缺失为 `null`）
    4. **物流可靠性（10%）**：基于 `1 - deconstructReworkRate` 换算 0–100（缺失为 `null`）
    5. **故障恢复能力（10%）**：基于 `avgRecoverySec` 线性映射（可配基准上限，缺失为 `null`）
    6. **知识迁移能力（10%）**：基于 `skillReproPassRate` 换算 0–100（缺失为 `null`）
    7. **自主决策能力（10%）**：优先读取 `autonomyScore`，否则基于 `humanInterventions` 与 `invalidToolCallRate` 映射（缺失为 `null`）
  - **缺失诚实规则**：任意维度为 `null` 时标注 `insufficient_data`；**总分仅在 7 维全有值时输出 `totalScore`**，否则输出 `totalScore: null`、`availableWeight` 与分维度明细。
  - 支持 `--input <jsonl>`、`--format json|markdown`。
- **单测**：覆盖 JSONL 读写/坏行拒判、`godMode=true` 污染隔离、`toolProfile` 分轨不合分、7 维权重和 = `100`、全维度得分手算断言、缺维度保留 `null` 且 `totalScore: null`。

---

## 三、`GOV-01-01`：中英文快速开始、安装教程与 MCP 客户端配置说明

### ExactWriteSet
- `Existing`: `README.md`（**校准两处已知漂移**：`README.md:19` 原标称 69 个工具改为最新口径、`README.md:100` `<path-to-MindustryMCP>` 统一为 `<REPO_ROOT>`）
- `New`: `README.en.md`
- `New`: `docs/guides/quickstart.md`
- `New`: `docs/guides/quickstart.en.md`

### 内容要求
- 严格对齐真实环境与命令（Java 17 + Gradle + Node `>=20` + 隔离 `runtime/` + `server-release.jar`）；
- 严禁把 `TooManyItems-3.3.jar` 放进服务端 `mods/`、严禁触碰 Steam 存档；
- 声明 `schematics-library/` 已排除出 Git 历史及无库时的替代/本地重建指引；
- 配置示例仅使用 `<REPO_ROOT>` 等占位符（零本机路径、零邮箱、零 Token、零 UUID）；
- 标注许可证 `GPL-3.0-only` 与当前仅本地开发状态。

---

## 四、`GOV-01-02`：工具文档、游戏版本兼容矩阵与已知问题清单（**阶段 B，依赖 `CMP-WIRE` 合入！**）

### ExactWriteSet
- `New`: `docs/reference/mcp-tools.md`
- `New`: `docs/reference/compatibility-and-known-issues.md`

### 内容要求
- **待 `CMP-WIRE` 合入后再派发实施**，直接按最终已注册的 **83 个工具** 编写完整清单（`cheat(4)` / `hostOnly(11)` / `atomicModel(37)` / `computedModel(20)` / `macroModel(11)`），零返工、零漂移！
- 记录已核实的游戏版本兼容矩阵：`Mindustry v8 (Build 160.9)`、`TooManyItems 3.3`（仅客户端）、`server-release.jar` SHA-256、Gradle 零外部依赖、npm 95+3 传递依赖统计。
- 如实列出已知问题与缺口：`FactoryStatusReader.java:37` / `ProductionStatsTracker.java:149` 仍遍历 `Groups.build`、`LOG-01-03` 中 `SKIPPED_NOT_CONSTRUCTED` 项、`PWR-01-02` 断言 `3b` 待带铅局补测、`CAM-01` 历史波次异常“根因未定”、`schematics-library/` 外部授权待核、`MaxRateCalculator` 无 `LICENSE` 禁复用。

---

## 五、分阶段与写集互斥核查

- **阶段 A（立即并行，彼此零重叠，与在途 `CAM-01-03` 零重叠）**：`CMP-WIRE` (`CMP-03-01`)、`BEN-02-01`、`GOV-01-01`
- **阶段 B（待 `CMP-WIRE` 合入后放行）**：`GOV-01-02`

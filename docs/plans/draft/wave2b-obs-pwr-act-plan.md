# Wave 2B 实施草案（`OBS-01` + `PWR-01` + `ACT-01`）

> 类别：计划
> 阶段：草案
> 计划版本：1
> 最后更新：2026-12-28
> 说明：已纳入项目所有者亲决的 3 项关键口径（全部为 A）；待 `KNW-01-04` 合入释放 `MindustryMcpPlugin.java` 与 `mcp-server/src/index.ts` 后，按共享文件串行顺序登记门 2 锚点并实施。

## 一、已锁定决策

1. **`OBS-01`（选 A）**：仅对有直接精确计数证据的产出填 `measuredOutput`，其余返回 `null` 并注明覆盖率原因；`inventoryNetDelta` 独立保留。未完工 `BuildPlan` 单独放在 `pendingPlans` 列表，绝不混入已建成建筑。
2. **`PWR-01`（选 A）**：`suspectedSplits` 仅报告原生 `getPowerConnections()` 显示相连、但属于不同非空 `PowerGraph` ID 的端点对（按无序端点对去重）。每网成员坐标默认上限 `100`、硬上限 `200`，并返回 `coordinateCount` 与 `coordinatesTruncated`。
3. **`ACT-01`（选 A）**：切图/读档时，未开始或排队的旧操作记 `FAILED`（错误码 `WORLD_SESSION_CHANGED`），已进入 `RUNNING` 且结果不明的记 `UNKNOWN`，已证实完成的保留 `COMPLETED`。`placed`/`placedCount`/`removedCount` 仅表示已核实完成数量，另增 `acceptedCount` 与 `queuedCount`；前台 `QUEUED` 绝不再报 `placed: true`。

## 二、建议写集与共享文件串行安排

| 顺序 / 并行组 | 卡片 | 新增独立文件（零冲突） | 共享挂载文件（严格串行） |
|---|---|---|---|
| **组 A（并行）** | `OBS-01-01..04` | `FactoryStatusReader.java`、`EventHistoryTracker.java`、`EventHistoryHandlers.java`、`ProductionStatsTracker.java`、`ProductionStatsHandlers.java` | `SpatialHandlers.java`（与 `PWR-01-01` 串行）、`MindustryMcpPlugin.java`（`KNW-01-04` 后）、`mcp-server/src/index.ts` |
| **组 B（并行）** | `PWR-01-01..02` | `PowerNetworkInspector.java`（纯 `PowerGraph` 只读分析，避免与 `OBS-01-04` 撞 `SpatialHandlers.java`） | `SpatialHandlers.java`、`mcp-server/src/index.ts` |
| **组 C（并行）** | `ACT-01-01..03` | `OperationTracker.java` | `ActionHandlers.java`、`BridgeDispatcher.java`、`mcp-server/src/index.ts`、`scripts/smoke-test.mjs`、`scripts/verify-client.mjs`、`scripts/verify-coop-client.mjs` |

## 三、核心安全不变量与验收要点

1. **`OBS-01`**：全部事件环形缓冲与统计窗口严格按 `worldSessionId` 分桶/清空；暂停期间 game tick 窗口不推进；倍速下按 `GameState.tick` 归一化；严禁泄露 raw `config`。
2. **`PWR-01`**：绝不输出掩盖局部断电的全图平均满足率；无 producer 的独立负载网仍完整出现在 `powerNetworks`；无 `PowerGraph` 的电力建筑单独列为未连网清单；`satisfaction` 直接取原生 `PowerGraph.getSatisfaction()`。
3. **`ACT-01`**：`batch_actions` 单批硬上限 `100`（`101` 项整批拒止且零地图变化）；重复资源需求按顺序预算扣减并逐项返回失败原因；客户端 BuildPlan 队列须待实际 Tile 匹配后再转 `COMPLETED`。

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

## 二、逐卡 ExactWriteSet 与两阶段并行/串行安排

> **基线依赖**：以下 3 组的核心新类与 `KNW-01-04`（正在修改 `MindustryMcpPlugin.java` 与 `mcp-server/src/index.ts`）零重叠；涉及共享文件的挂载步骤必须待 `KNW-01-04` 合入 `main` 并核销后按序串行合入。

### 阶段 1：三路零冲突新类 / 独立模块（可并行）

| 卡片 | 动作 | ExactWriteSet（整文件互斥） | 依赖 |
|---|---|---|---|
| `OBS-01-01`（核心） | `New/create` | `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java` | `BRG-01-03` |
| `OBS-01-02`（核心） | `New/create` | `bridge-mod/src/main/java/mindustrymcp/EventHistoryTracker.java`<br>`bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java` | `BRG-01-03` |
| `OBS-01-03`（核心） | `New/create` | `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`<br>`bridge-mod/src/main/java/mindustrymcp/ProductionStatsHandlers.java` | `BRG-01-02`, `OBS-01-01` |
| `PWR-01-01`（核心） | `New/create` | `bridge-mod/src/main/java/mindustrymcp/PowerNetworkInspector.java` | `BRG-01-03` |
| `ACT-01-01`（核心） | `New/create` | `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java` | `BRG-01-02` |

### 阶段 2：共享文件接线与端到端测试（按文件严格串行）

1. **`SpatialHandlers.java`**：`PWR-01-01`（注册 `inspect_power_network` 调用 `PowerNetworkInspector`）→ `OBS-01-04`（新增 `get_defense_status` 并复用 `FactoryStatusReader` 语义）。
2. **`ActionHandlers.java` + `BridgeDispatcher.java`**：`ACT-01-01`（接入 `OperationTracker` 与切图失效回调）→ `ACT-01-02`（新增原子批处理 `batch_actions`，单批硬上限 `100`）。
3. **`MindustryMcpPlugin.java`**（须等 `KNW-01-04` 合入后）：一次性挂载 `EventHistoryHandlers` 与 `ProductionStatsHandlers`（与 `OBS-01-02/03` 收口）。
4. **`mcp-server/src/index.ts`**（须等 `KNW-01-04` 合入后）：统一顺序注册 `LIC-01-03` 缺库友好提示 + `OBS-01-01..04` + `PWR-01-02` + `ACT-01-03` 工具。
5. **端到端脚本**：`ACT-01-03` 更新 `scripts/smoke-test.mjs`、`scripts/verify-client.mjs`、`scripts/verify-coop-client.mjs`（同步 `placed`/`placedCount`/`removedCount` 仅表核实完成量的新语义）。

## 三、核心安全不变量与可证伪验收矩阵

1. **`OBS-01`**：
   - 全部事件环形缓冲与统计窗口严格按 `worldSessionId` 分桶/清空；暂停期间 game tick 窗口不推进；倍速（1x/2x）按 `GameState.tick` 归一化；严禁泄露 raw `config`。
   - 夹具覆盖：活跃/断电/缺料/禁用/输出堵塞工厂；未完工 `BuildPlan` 入 `pendingPlans` 且完工后移除；建造/毁坏/单位死亡/波次/研究 5 类事件顺序与 payload；四口径不互代填；切图/回档零旧记录串入；防御汇总与 `get_threats` 及引擎对象一致。
2. **`PWR-01`**：
   - 绝不输出掩盖局部断电的全图平均满足率；无 producer 的独立负载网仍完整出现在 `powerNetworks`；无 `PowerGraph` 的电力建筑单独列为未连网清单；`satisfaction` 直接取原生 `PowerGraph.getSatisfaction()`（含电池放电）。
   - 夹具覆盖：`PWR-ISO-01`（双独立网隔离，B 网无发电满足率 `0`）、`PWR-BAT-01`（电池放电前后满足率取原生值）、`PWR-SPLIT-01`（原生连接却不同 graph ID 报一次，真断开负例不报）、`PWR-ORPHAN-01`（无 `PowerGraph` 建筑归入未连网清单）、`PWR-DET-01`（排序稳定、截断标记与总数正确）。
3. **`ACT-01`**：
   - `batch_actions` 单批硬上限 `100`（`101` 项整批拒止且零地图变化）；重复资源需求按顺序预算扣减并逐项返回失败原因；客户端 BuildPlan 队列须待实际 Tile 匹配后再转 `COMPLETED`；前台 `QUEUED` 绝不再报 `placed: true`。
   - 夹具覆盖：headless 立即 `COMPLETED` 且扣料一次；前台 `QUEUED` 后机甲施工再转 `COMPLETED`；101 项整批拒止与局部失败隔离；切图后旧未开始/排队记 `FAILED(WORLD_SESSION_CHANGED)`、旧 `RUNNING` 结果不明记 `UNKNOWN`、已证实完成保留 `COMPLETED`；远程 `configure_block` 未读回确认前不标 `COMPLETED`。

## 四、实施前门禁

- 阶段 1 与阶段 2 的正式放行须经项目所有者确认上述 `ExactWriteSet` 后，由主控补写门 2 签核锚点并更新 `OBS.json`、`PWR.json`、`ACT.json` 后逐卡 `--claim`。

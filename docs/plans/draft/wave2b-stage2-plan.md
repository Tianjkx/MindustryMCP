# Wave 2B 阶段 2 实施计划（共享文件接线与端到端验收）

> 类别：计划
> 阶段：施行
> 最后更新：2026-12-28
> 裁决来源：项目所有者本人签核通过 Wave 2B 阶段 2 全部写集（先并行开 2A 与 2B 独立顶层会话，合入后再开 2C 注册与端到端验证）。

## 一、三批零冲突接线安排

### 批次 2A（`OBS-01-04`：观测与电网接线 + 2 项实测细节修正）
- `Existing/update`：
  - `bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java`
  - `bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`
  - `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
  - `bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java`
  - `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
- 内容：
  1. `SpatialHandlers.registerAll` 注册 `inspect_power_network`（调 `PowerNetworkInspector.inspect`）、`get_factories`（调 `FactoryStatusReader.readFactories` 与 `readPendingPlans`，二者分字段返回）、`get_defense_status`（复用真实炮台/墙/弹药/电网对象，与 `get_threats` 口径一致）。
  2. `MindustryMcpPlugin` 挂载 `EventHistoryHandlers.registerAll`、`ProductionStatsHandlers.registerAll`，在已有世界切换监听里调用 `ProductionStatsHandlers.resetForWorldSession(...)` 与 `EventHistoryTracker` 清空入口，并通过低开销 `Events.run(Trigger.update, ...)` 每 60 模拟 tick 触发一次主线程采样（暂停期间 `Vars.state.tick` 不前进故不采样）。
  3. 修正 `FactoryStatusReader` 中 `outputLiquid` / `outputLiquids` 理论速率为 **per-tick (`amount * 60f`)**（已由 `GenericCrafterBuild.updateTile()` 字节码证实）。
  4. `EventHistoryHandlers` 与 `ProductionStatsTracker` 在 Arc 主线程读取实时 `Vars.state.tick`（无对局返回 `null`）。

### 批次 2B（`ACT-01-02`：执行真实性、操作状态机与 `batch_actions` ≤100）
- `Existing/update`：
  - `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
  - `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`
- 内容：
  1. `BridgeDispatcher` 在 `invalidateWorldSession()` 内调用 `ActionHandlers.onWorldSessionInvalidated(oldSessionId)`（切图后未开始/排队记 `FAILED(WORLD_SESSION_CHANGED)`，运行中结果不明记 `UNKNOWN`，终态绝不追改）。
  2. `ActionHandlers` 接入 `OperationTracker`：注册 `get_operation`、`list_operations`、`batch_actions`（单批硬上限 `100`，`101` 项整批拒止且零地图变化；逐项拟真校验并按顺序预算扣减资源）。
  3. `place_block` / `place_line` / `deconstruct_area` 严格对齐所有者决策 A：`placed`/`placedCount`/`removedCount` 仅表示已核实完成数，另增 `acceptedCount`、`queuedCount`、`operationId`、`status`；前台 `QUEUED` 绝不再报 `placed: true`；`configure_block` 远程客户端未确认读回前不得假装 `verified: true`。

### 批次 2C（`PWR-01-02` + `ACT-01-03`：MCP 工具统一注册与端到端验收，须待 2A + 2B 合入后发车）
- `PWR-01-02` 仅做登记复用或合入 2C：统一写集如下：
  - `mcp-server/src/index.ts`（注册 `inspect_power_network`、`get_factories`、`get_defense_status`、`get_event_history`、`get_production_stats`、`get_operation`、`list_operations`、`batch_actions`）
  - `scripts/smoke-test.mjs`、`scripts/verify-client.mjs`、`scripts/verify-coop-client.mjs`（同步 `placed`/`placedCount`/`removedCount` 新语义，覆盖 `101` 项整批拒止、局部电网断电、暂停不推进窗口、`worldSessionId` 隔离）。

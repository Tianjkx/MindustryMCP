# BRG-02-01 · L2 一致快照与内部格网桥接实施方案

> 类别：计划
> 说明：实施计划
> 阶段：门 2 放行
> 核对基线：`ff022f2796f916d5225ad509abaf6c143eabfda9`
> 前置依赖：`CMP-04-01`（DONE）
> 规范依据：`docs/standards/l2-planning-evaluation.md`、`docs/plans/draft/l2-mining-best-of-plan.md`、`docs/plans/draft/cmp-04-01-planning-contracts-plan.md`

## 1. 目标与范围

为 L2 规划层提供只读、一致、不可变的内部 Bridge 快照与格网求值接口，并在 `mcp-server/src/planning/` 下提供复用现有 `BridgeClient` 的类型安全 adapter。**不注册或改动任何公开 MCP 工具、`mcp-server/src/index.ts` 或 `schemas/tool-profiles.json`**，不写入游戏世界，不修改现有 `DrillLayoutEvaluator`、`LogisticsRouteAnalyzer`、`BlueprintPreflight`、`SpatialHandlers`、`LogisticsInspector`、`BridgeServer` 或 `BridgeDispatcher`。

## 2. 七文件 ExactWriteSet

| 模式 | 路径 | 结果 |
|---|---|---|
| New | `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java` | create |
| Existing | `bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java` | update |
| New | `bridge-mod/src/test/java/mindustrymcp/PlanningHandlersSelfCheck.java` | create |
| Existing | `bridge-mod/build.gradle.kts` | update |
| New | `mcp-server/src/planning/bridgePlanningClient.ts` | create |
| New | `mcp-server/test/bridgePlanningClient.test.mjs` | create |
| New | `scripts/verify-l2-planning-bridge.mjs` | create |

规范化写集摘要（`tools/data/task_dispatch.py::writeset_digest`）：`01ed9307b308a005c8b9305d68c44ef5b6a4b566e3cbb9ba2c916ab1f7993e71`。

## 3. 已锁定设计与接口约束

1. **内部 RPC 方法（经 `MindustryMcpPlugin` 调用 `PlanningHandlers.registerAll(dispatcher)` 注册，默认主线程调度）**：
   - `l2_planning.get_snapshot`：同一次 Arc 主线程回调内完成有界范围扫描，输出不可变 DTO（禁止泄漏 live `Tile`/`Building`/`Block`/`Team`），并生成稳定排序的 `rulesFingerprint`、`contentDataDigest`、`mapFingerprint`、`snapshotId` 与 `bridgeInstanceId`。
   - `l2_planning.evaluate_drill_grid`：仅构造纯 `OreGrid` DTO 并调用 `DrillLayoutEvaluator.evaluateGrid(...)`。
   - `l2_planning.analyze_route_grid`：仅构造纯 `RouteGrid` DTO 并调用 `LogisticsRouteAnalyzer.analyzeGrid(...)`。
   - `l2_planning.check_placements`：调用 `BlueprintPreflight.checkPlacements(...)`，如实报告当前世界放置合法性、组内 overlap 与造价，不夸大为完整虚拟图/桥 config 校验。
2. **关键防坑不变量**：
   - **矿簇四邻 BFS**：`DrillLayoutEvaluator.evaluateFromCluster` 使用八邻且无截断标志；`PlanningHandlers` 必须自行做有界四邻 BFS，记录 `seed`、`bounds`、`scannedCount` 与 `truncated/scanComplete`，超限或范围截断时明确标 `UNKNOWN`（不得伪造完整覆盖率）。
   - **微修 B（未连桥语义）**：读取 `ItemBridgeBuild.link`，`-1` 显式序列化为 `null`；有效链接解码并校验队伍与 `linkValid`，不读 raw `config()`。
   - **微修 A（白名单语义）**：`acceptsItems == false` 判拒收；`acceptsItems == true` 且 `itemFilter` 为 `null`/空/全 `false` 视为无白名单（通用接收端）；至少一位 `true` 才是白名单。输出同时携带 `acceptsItems` 与 `filterMode`。
   - **诚实未知**：既有流量 `E`、未建模的旧桥/多路共享容量或核心共享接收门无法从原生 API 证明时，显式返回 `null` 与结构化原因码（如 `UNKNOWN` / `EXTERNAL_CAPACITY_UNKNOWN` / `UNSUPPORTED_FLOW_TOPOLOGY`），禁止编造 `0`。
   - **菜单态与过期判断**：菜单态 `tick == null` 返回 `NO_WORLD`/`UNKNOWN`，不填 `0`；快照新鲜度比较 `worldSessionId`、`sectorId`、`rules/content/map` 指纹，`tick` 仅作采样 provenance。
3. **TypeScript Adapter（`bridgePlanningClient.ts`）**：
   - 由 `BRG` 自有 `BridgePlanningSnapshot` wire DTO 承载区域事实与 `BridgeSessionEnvelope`/`sectorId`，**仅复用 `CMP-04-01` 的 `SnapshotRefSchema` 与 `type SnapshotRef`**（不改 `contracts.ts`）。
   - 依赖注入现有 `BridgeClient`，仅调用 `callWithEnvelope`，校验 `source.worldSessionId` 与 `sampledTick` 一致性，不持有凭据、不新建 TCP 连接、不导入 `CMP-04-02`。

## 4. 验收与回滚

1. **Gradle 构建与自检**：`gradle -p bridge-mod check jar`（`planningHandlersSelfCheck` 挂入 `check`，与 `tmiSelfCheck`、`mineRoutingSelfCheck`、`actionThrottleSelfCheck` 全部通过，退出码 `0`）。
2. **TypeScript 构建与测试**：`npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build && node --test mcp-server/test/bridgePlanningClient.test.mjs && npm --prefix mcp-server test`（退出码 `0`）。
3. **隔离 Bridge 集成验证**：使用独立临时目录与空闲端口运行 `node scripts/verify-l2-planning-bridge.mjs`（验证只读快照、指纹一致性、四邻截断、未连桥 `null`、全 `false` `itemFilter`、过期/会话切换拒绝与零世界写入，退出码 `0`；结束后清理自启进程与端口）。
4. **回滚**：先停用依赖本卡内部 RPC 的上层调用，按提交逆序定向回退 7 文件变更；无存档或数据迁移。

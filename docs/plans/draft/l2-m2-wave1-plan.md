# L2 M2 首批实施计划（`BRG-03-01` / `ACT-02-01` / `ACT-02-02` / `BEN-03-01`）

> 类别：计划
> 说明：实施计划
> 阶段：门 2 放行
> 核对基线：`41fe2d0`（L2 M1 全 7 卡 `DONE`，账本 `54/54 DONE`）
> 规范依据：`docs/standards/l2-planning-evaluation.md`、`docs/plans/draft/l2-mining-best-of-plan.md`、`AGENTS.md`

## 1. 项目所有者已锁定口径（2026-12-30）

1. **执行入口边界**：M2 首发保持内部 Bridge RPC + 本地执行 CLI，暂不新增或改动任何公开 MCP 宏工具、`mcp-server/src/index.ts` 或 `schemas/tool-profiles.json`。
2. **桥容量标定参数**：按方向/跨度分层记录，隔离桌面（`headless=false`、`godMode=false`、`infiniteResources=false`）预热 `600 tick` → 连续 `5 × 600 tick` 窗口 × `3` 次重复；轮内波动 `≤5%`、轮间差 `≤10%`，保守 `K` 取合格窗口最低值；既有流量 `E` 无独立证据时继续 `unknown`。
3. **未知容量门禁**：`CAPACITY_UNKNOWN` 作为 `solver-driven` 自动入队的硬阻断（手工校准流程独立执行）。

## 2. 四张零重叠并发卡与 ExactWriteSet

### `BRG-03-01` · Bridge 内部施工入口（原生预检 + `B2` 节流 + `BuildPlan` 入队 + 读回）
- 依赖：`BRG-02-01`、`CMP-01-03`（均 `DONE`）
- 写集：`Existing` `MindustryMcpPlugin.java`、`New` `PlanningExecutionHandlers.java`、`Existing` `PlanningHandlers.java`、`Existing` `PlanningHandlersSelfCheck.java`
- `writeSetDigest`：`41e8a364df2b8ae9e0578916e83edfeadbe59bf5815d0b20cf16369b9810f31a`
- 约束：复用新鲜快照校验、原生全组 preflight、类型化桥链接到 `Point2.pack(receiverX, receiverY)`、`B2` `ActionThrottle` 节流与队列读回；`CAPACITY_UNKNOWN` 硬阻断 `solver-driven` 入队；队列读回只报 `QUEUED`，严禁伪报 `COMPLETED`。

### `ACT-02-01` · 修复 `batch_actions` 停发文案与 `place_line` 失败计数
- 依赖：`ACT-01-02`（`DONE`）
- 写集：`Existing` `ActionHandlers.java`、`Existing` `ActionThrottleSelfCheck.java`
- `writeSetDigest`：`4f98de70c14a139bf0c2cd4b70dc3bc154f78e405280476b3fb251ed7c49f7eb`
- 约束：修正 `stopOnError=false` 遇节流停发时仍写死 `stopOnError=true` 的文案；统一 `place_line.skippedCount` 对位置拒绝/执行异常/读回失配的单点计数，不漏计不重复；保留节流立即停发语义。

### `ACT-02-02` · 为 `EXECUTION_PARTIAL` 补齐施工失败格根因明细
- 依赖：`ACT-01-02`、`LOG-02-01`（均 `DONE`）
- 写集：`Existing` `SmartPlannerHandlers.java`、`Existing` `SmartPlannerHandlersSelfCheck.java`
- `writeSetDigest`：`61cff3746947662535e6a344fd485512c5f1b9b2bdd2808f7f32d562266590cf`
- 约束：为 `auto_mine_vein` 钻头/带/交叉器/桥端/桥链接失败记录结构化 `phase`/设施/坐标/期望/实际/原因码，保持与既有计数字段兼容；`throttle` 保留 `retryAfterMs`，失败时不置真 `targetConnectedClaim`。

### `BEN-03-01` · 桌面桥容量采样规范与稳定窗口纯计算模块
- 依赖：`BRG-02-01`、`LOG-03-01`（均 `DONE`）
- 写集：`New` `docs/plans/draft/l2-m2-bridge-capacity-calibration.md`、`New` `mcp-server/src/planning/bridgeCapacityCalibration.ts`、`New` `mcp-server/test/bridgeCapacityCalibration.test.mjs`
- `writeSetDigest`：`a5f19f128cf6bdd99c6899d6f7f7b5b88c955ddf044dac4ab2254a7831ec272c`
- 约束：落地 A/B/C 三组拓扑采样规范与纯 TS 稳定窗口计算/判定函数（`ΔsinkItems × 60 / ΔgameTicks`、`5%`/`10%` 稳定性、保守 `K` 最小值、负值/缺证/饱和/版本不匹配拒收）；**本卡不填任何未经项目所有者实测的数值**。

## 3. 验证与后续依赖

- Java 三卡各自执行 `gradle -p bridge-mod -PmindustryJar=<server-release.jar> check jar`（退出码 `0`）并停留在各自任务分支交付提测步骤。
- `BEN-03-01` 执行 `npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build && node --test mcp-server/test/bridgeCapacityCalibration.test.mjs && npm --prefix mcp-server test`（退出码 `0`）。
- 后续第二波：`LOG-04-01`（实测审核后的桥 profile 注入）→ `CMP-05-01`（L2 候选 → 执行 RPC 适配 CLI）。

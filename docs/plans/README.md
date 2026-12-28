# 当前计划导航

> 类别：索引
> 阶段：现行
> 最后更新：2026-12-28
> 维护说明：维护任务派发看板入口与本地主控配置指引；下方 `task-dispatch` 受管区块由 `tools/data/task_dispatch.py` 自动生成，严禁手改。

## 一、目录布局

- `dispatch/`：11 域任务派发分片真源与 `dispatch.schema.json`。
- `2026-12-27-continual-learning-agent-plan.md`：既有持续学习型 Agent 草案（已在 `BEN.json` 登记为 `DRAFT` / `WAITING_GATE2`，待拆卡与门 1/门 2 签核）。

## 二、唯一权威主控回传配置（公私隔离）

- 公开仓库不登记任何私人 T3 `environmentId` 或 `threadId`。
- 本机唯一权威主控会话地址存放在被 `.gitignore` 忽略的 **`.local/dispatch-controller.json`**。
- 模型与号池策略同理：公开脱敏示例见 [schemas/docs/agent-model-policy.example.json](../../schemas/docs/agent-model-policy.example.json)，本机真实策略见 **`.local/agent-model-policy.md`**（由 `.local/agent-model-policy.json` 生成）。

## 三、任务派发看板（真源派生）

<!-- BEGIN GENERATED: task-dispatch -->
> 由 `tools/data/task_dispatch.py` 从 `docs/plans/dispatch/` 自动生成，严禁手改。

ACTIVE: 0 · WAITING_GATE2: 1 · BLOCKED_DEP: 0 · BLOCKED_BY_WRI: 0 · READY: 0 · DONE: 0

| TaskSet | 卡号 | 标题 | 派发状态 | 占用或阻塞 |
|---|---|---|---|---|
| BEN | BEN-01-01 | 待审议：持续学习型 Agent 草案拆卡与门 1/2 签核 | WAITING_GATE2 | 未过门 2 |
<!-- END GENERATED: task-dispatch -->

> 状态说明：`ACTIVE` 已领取 · `WAITING_GATE2` 待实施签核 · `BLOCKED_DEP` 前置阻塞 · `BLOCKED_BY_WRI` 写集/阻塞冻结 · `READY` 可领取 · `DONE` 已完成。详细规则见 [任务卡与派发协议](../protocols/tooling-task-card.md)。

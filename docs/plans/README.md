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

ACTIVE: 0 · WAITING_GATE2: 45 · BLOCKED_DEP: 0 · BLOCKED_BY_WRI: 0 · READY: 0 · DONE: 0

| TaskSet | 卡号 | 标题 | 派发状态 | 占用或阻塞 |
|---|---|---|---|---|
| ACT | ACT-01-01 | 统一操作状态机与异步操作 ID 查询（禁 QUEUED 伪报完成） | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-01-02 | 实现原子批处理 batch_actions（单批 ≤100 逐项拟真校验） | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-01-03 | mcp-server 注册与前台 BuildPlan 端到端测试 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-01-01 | toolProfile 硬隔离（atomic/computed/macro）与 godMode 审计 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-01-02 | memoryStore.ts、任务检查点与新会话实况校准 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-01-03 | projectStateMachine.ts 与 7 类工程客观验收 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-01-04 | emergencyGuard.ts（EMERGENCY_MODE 抢占压栈与恢复） | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-01-05 | episodeManager.ts 与 skillLifecycle.ts（反思节流与升格门禁） | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-02-01 | metricsLogger.ts 与 eval-report.mjs（7 维评分报告） | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-02-02 | 隔离基线存档与 Level 1-3 工业评测任务集 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-02-03 | Level 4 塔防评测与冰冻森林跨会话盲测对照 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-02-04 | 规划科技树长期规划器、跨区运输原语与 Level 5 验收 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-01-01 | Bridge 统一响应信封（worldSessionId/tick/sectorId/timestamp） | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-01-02 | 切图/读档/重开后自动失效旧会话异步任务与队列追踪 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-01-03 | bridgeClient.ts 透传会话信封、超时错误规范与单测 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-01-01 | 隔离复现并定性冰冻森林回档波次计数异常与误占领根因 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-01-02 | 针对已证实根因合法修复或告警隔离（禁篡改波次计数） | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-01-03 | 战役与回档全场景回归测试套件 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-01-01 | 确定性生产需求计算器（对接 KNW 配方图，只算不建） | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-01-02 | 矿簇多方案覆盖率评估器（只返候选方案不自动建） | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-01-03 | 建筑与蓝图全项合法性预检（含精确失败原因） | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-02-01 | 可选物流寻路与桥道容量分析（默认仅预览不放置） | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-02-02 | 复用原版寻路的敌人路径预测、炮塔覆盖与只读开波前检查 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-01-01 | 编写中英文快速开始、安装教程与 MCP 客户端配置说明 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-01-02 | 补齐工具文档、游戏版本兼容矩阵与已知问题清单 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-01-03 | 可复现构建说明与开源前最终隐私/提交树全量审计 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-01-01 | VanillaKnowledgeProvider 与统一配方数据契约 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-01-02 | 基础原料/初级/进阶动态分类、最低钻头等级与用途反查 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-01-03 | 上游生产依赖 DAG（多输入/副产物/替代配方/循环防爆） | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-01-04 | mcp-server 知识查询增强接口与 18 种核心资源交叉校验 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-02-01 | 只读调研 TooManyItems v8 API 生命周期与替代配方结构 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-02-02 | 实现 TmiKnowledgeProvider（纯运行时 API，禁 UI/OCR） | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-02-03 | 5 类 TMI 兼容性回归测试与安全降级验证 | WAITING_GATE2 | 未过门 2 |
| LIC | LIC-01-01 | 盘点 npm/gradle 锁定版本与传递依赖许可证树并更新 THIRD_PARTY_NOTICES.md | WAITING_GATE2 | 未过门 2 |
| LIC | LIC-01-02 | 补齐 9 个社区参考仓固定 commit SHA 与许可证原文核查记录 | WAITING_GATE2 | 未过门 2 |
| LIC | LIC-01-03 | 核查 schematics-library 来源并制定合法获取或本地重建指南 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-01-01 | 定义标准异常诊断信封（已确认 vs 推测原因分离） | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-01-02 | 扩展朝向错/断料/堵塞/混线/流体错型/红圈越界检测 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-01-03 | 工业诊断回归夹具与定位原因实测验证 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-01-01 | 工厂实时运行态观测（进度/效率/缓冲/液体/启停/未完工） | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-01-02 | get_event_history 游戏事件环形缓冲与查询 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-01-03 | get_production_stats 时间窗口产耗统计（四口径分离） | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-01-04 | 只读聚合防御状态接口 get_defense_status | WAITING_GATE2 | 未过门 2 |
| PWR | PWR-01-01 | 实现 Java 侧 inspect_power_network（按独立 PowerGraph） | WAITING_GATE2 | 未过门 2 |
| PWR | PWR-01-02 | mcp-server 注册 inspect_power_network 与局部断电验证 | WAITING_GATE2 | 未过门 2 |
<!-- END GENERATED: task-dispatch -->

> 状态说明：`ACTIVE` 已领取 · `WAITING_GATE2` 待实施签核 · `BLOCKED_DEP` 前置阻塞 · `BLOCKED_BY_WRI` 写集/阻塞冻结 · `READY` 可领取 · `DONE` 已完成。详细规则见 [任务卡与派发协议](../protocols/tooling-task-card.md)。

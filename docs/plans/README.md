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

ACTIVE: 7 · WAITING_GATE2: 0 · BLOCKED_DEP: 13 · BLOCKED_BY_WRI: 0 · READY: 0 · DONE: 78

| TaskSet | 卡号 | 标题 | 派发状态 | 占用或阻塞 |
|---|---|---|---|---|
| ACT | ACT-01-01 | 统一操作状态机与异步操作 ID 查询（禁 QUEUED 伪报完成） | DONE |  |
| ACT | ACT-01-02 | 实现原子批处理 batch_actions（单批 ≤100 逐项拟真校验） | DONE |  |
| ACT | ACT-01-03 | mcp-server 注册与前台 BuildPlan 端到端测试 | DONE |  |
| ACT | ACT-02-01 | 修复 batch 停发原因文案与 place_line 失败计数 | DONE |  |
| ACT | ACT-02-02 | 为 EXECUTION_PARTIAL 补齐施工失败格根因明细 | DONE |  |
| ACT | ACT-03-01 | 批次父子状态与逐项完工核验 | DONE |  |
| ACT | ACT-03-02 | 确认方案、分段施工与重试对账 | ACTIVE | t3/act-03-02-industrial-execution |
| ACT | ACT-04-01 | 多片方案重建、榜单确认与分段施工对账 | BLOCKED_DEP |  |
| ACT | ACT-04-02 | 公开三入口、四榜选择与游玩引导 | BLOCKED_DEP |  |
| ACT | ACT-05-01 | 本人方案只读诊断与重新规划建议 | BLOCKED_DEP |  |
| BEN | BEN-01-01 | toolProfile 硬隔离（atomic/computed/macro）与 godMode 审计 | DONE |  |
| BEN | BEN-01-02 | memoryStore.ts、任务检查点与新会话实况校准 | DONE |  |
| BEN | BEN-01-03 | projectStateMachine.ts 与 7 类工程客观验收 | DONE |  |
| BEN | BEN-01-04 | emergencyGuard.ts（EMERGENCY_MODE 抢占压栈与恢复） | DONE |  |
| BEN | BEN-01-05 | episodeManager.ts 与 skillLifecycle.ts（反思节流与升格门禁） | DONE |  |
| BEN | BEN-02-01 | metricsLogger.ts 与 eval-report.mjs（7 维评分报告） | DONE |  |
| BEN | BEN-02-02 | 隔离基线存档与 Level 1-3 工业评测任务集 | DONE |  |
| BEN | BEN-02-03 | Level 4 塔防评测与冰冻森林跨会话盲测对照 | DONE |  |
| BEN | BEN-02-04 | 规划科技树长期规划器、跨区运输原语与 Level 5 验收 | DONE |  |
| BEN | BEN-03-01 | 桌面桥容量采样规范与稳定窗口计算 | DONE |  |
| BEN | BEN-04-01 | 跨地形复测、四线联产与旧基准回归 | BLOCKED_DEP |  |
| BEN | BEN-05-01 | 工业规划实验室 · 铜与硅四题、隔离构建及离线复跑 | DONE |  |
| BEN | BEN-05-02 | 工业规划实验室 · 铅与石墨、旧 M1 回归及批次恢复 | DONE |  |
| BEN | BEN-06-01 | 工业规划实验室 · 浏览器只读双图与瓶颈定位 | DONE |  |
| BEN | BEN-07-01 | 工业规划实验室 · 铜线编辑与真实矿场离线复评 | ACTIVE | t3/ben-07-01-industrial-copper-editor |
| BEN | BEN-08-01 | 方向、单对与阵列分层校准及批准证据验证 | ACTIVE | t3/ben-08-01-bridge-evidence |
| BEN | BEN-08-02 | 同案三次对照、独立精确复算 | DONE |  |
| BEN | BEN-08-03 | 桥专用逐帧采样器、内部采样入口 | BLOCKED_DEP |  |
| BEN | BEN-08-04 | 完整版五片四榜实建与铜铅联产回归 | BLOCKED_DEP |  |
| BEN | BEN-09-01 | 工业实验室本地回放、定位与同条件比较 | BLOCKED_DEP |  |
| BEN | BEN-09-02 | 完整版玩法、显示和回放联合验收 | BLOCKED_DEP |  |
| BEN | BEN-25-01 | 工业规划实验室 · 四线联合评价与同额度算法对照 | ACTIVE | t3/ben-25-01-industrial-lab-joint |
| BRG | BRG-01-01 | Bridge 统一响应信封（worldSessionId/tick/sectorId/timestamp） | DONE |  |
| BRG | BRG-01-02 | 切图/读档/重开后自动失效旧会话异步任务与队列追踪 | DONE |  |
| BRG | BRG-01-03 | bridgeClient.ts 透传会话信封、超时错误规范与单测 | DONE |  |
| BRG | BRG-02-01 | L2 一致快照与格网求值内部桥接（只读） | DONE |  |
| BRG | BRG-03-01 | L2 候选原生预检、B2 节流与 BuildPlan 入队桥接 | DONE |  |
| BRG | BRG-04-01 | 工业快照、原生端口与施工预检 | DONE |  |
| BRG | BRG-05-01 | 远矿冻结采样与整组原生预检 | DONE |  |
| BRG | BRG-06-01 | 铜铅同帧冻结、桥与物理边预检 | DONE |  |
| BRG | BRG-07-01 | 同料五片联合冻结、矿格归属与预检 | ACTIVE | t3/brg-07-01-multi-cluster |
| BRG | BRG-08-01 | 单一 Bridge 采集仲裁、日常摘要与正式事实发布 | BLOCKED_DEP |  |
| BRG | BRG-08-02 | 有界深度记录与正式结果包导出 | BLOCKED_DEP |  |
| CAM | CAM-01-01 | 隔离复现并定性冰冻森林回档波次计数异常与误占领根因 | DONE |  |
| CAM | CAM-01-02 | 针对已证实根因合法修复或告警隔离（禁篡改波次计数） | DONE |  |
| CAM | CAM-01-03 | 战役与回档全场景回归测试套件 | DONE |  |
| CMP | CMP-01-01 | 确定性生产需求计算器（对接 KNW 配方图，只算不建） | DONE |  |
| CMP | CMP-01-02 | 矿簇多方案覆盖率评估器（只返候选方案不自动建） | DONE |  |
| CMP | CMP-01-03 | 建筑与蓝图全项合法性预检（含精确失败原因） | DONE |  |
| CMP | CMP-02-01 | 可选物流寻路与桥道容量分析（默认仅预览不放置） | DONE |  |
| CMP | CMP-02-02 | 复用原版寻路的敌人路径预测、炮塔覆盖与只读开波前检查 | DONE |  |
| CMP | CMP-03-01 | 统一注册 5 个只读 computed 工具并同步 tool-profiles 与 smoke-test | DONE |  |
| CMP | CMP-04-01 | L2 内部规划合同（输入、快照、评价、择优与基准结构） | DONE |  |
| CMP | CMP-04-02 | 多目标生产网络与统一速率适配 | DONE |  |
| CMP | CMP-04-03 | 矿簇钻位与空间候选组合 | DONE |  |
| CMP | CMP-04-04 | L2 六策略联合有界求解器、fixtures 与 CLI | DONE |  |
| CMP | CMP-05-01 | 工业目标、配方需求与验收合同 | DONE |  |
| CMP | CMP-05-02 | 多策略采矿与工厂真实入料口寻路 | DONE |  |
| CMP | CMP-05-03 | 四线联合试排、资源分配与成品回核 | DONE |  |
| CMP | CMP-06-01 | 原料整矿目标、矿簇归属与独立排名 | DONE |  |
| CMP | CMP-06-02 | 梳状选位、多接触出矿与独立增线 | ACTIVE | t3/cmp-06-02-mining-expansion |
| CMP | CMP-07-01 | 四倾向统一评分与跨片有效覆盖 | DONE |  |
| CMP | CMP-08-01 | MCP 多目标生产需求联算 | DONE |  |
| CMP | CMP-08-02 | MCP 满载配平与目标用量对照 | DONE |  |
| CMP | CMP-09-01 | 五片联合排布、六法同池与四榜比较 | BLOCKED_DEP |  |
| GOV | GOV-01-01 | 编写中英文快速开始、安装教程与 MCP 客户端配置说明 | DONE |  |
| GOV | GOV-01-02 | 补齐工具文档、游戏版本兼容矩阵与已知问题清单 | DONE |  |
| GOV | GOV-01-03 | 可复现构建说明与开源前最终隐私/提交树全量审计 | DONE |  |
| GOV | GOV-03-01 | 任务派发工作台 v0.1 正式账本只读浏览与建议复制 | ACTIVE | t3/gov-03-01-dispatch-view |
| KNW | KNW-01-01 | VanillaKnowledgeProvider 与统一配方数据契约 | DONE |  |
| KNW | KNW-01-02 | 基础原料/初级/进阶动态分类、最低钻头等级与用途反查 | DONE |  |
| KNW | KNW-01-03 | 上游生产依赖 DAG（多输入/副产物/替代配方/循环防爆） | DONE |  |
| KNW | KNW-01-04 | mcp-server 知识查询增强接口与 18 种核心资源交叉校验 | DONE |  |
| KNW | KNW-02-01 | 只读调研 TooManyItems v8 API 生命周期与替代配方结构 | DONE |  |
| KNW | KNW-02-02 | 实现 TmiKnowledgeProvider（纯运行时 API，禁 UI/OCR） | DONE |  |
| KNW | KNW-02-03 | 5 类 TMI 兼容性回归测试与安全降级验证 | DONE |  |
| KNW | KNW-03-01 | L2 知识配方时间、星球范围与不确定性语义保真 | DONE |  |
| LIC | LIC-01-01 | 盘点 npm/gradle 锁定版本与传递依赖许可证树并更新 THIRD_PARTY_NOTICES.md | DONE |  |
| LIC | LIC-01-02 | 补齐 9 个社区参考仓固定 commit SHA 与许可证原文核查记录 | DONE |  |
| LIC | LIC-01-03 | 核查 schematics-library 来源并制定合法获取或本地重建指南 | DONE |  |
| LOG | LOG-01-01 | 定义标准异常诊断信封（已确认 vs 推测原因分离） | DONE |  |
| LOG | LOG-01-02 | 扩展朝向错/断料/堵塞/混线/流体错型/红圈越界检测 | DONE |  |
| LOG | LOG-01-03 | 工业诊断回归夹具与定位原因实测验证 | DONE |  |
| LOG | LOG-02-01 | 梳状采矿连通与建造回执真实性 | DONE |  |
| LOG | LOG-03-01 | L2 采矿 Best-of 统一评价器与多线路有向物流候选 | DONE |  |
| OBS | OBS-01-01 | 工厂实时运行态观测（进度/效率/缓冲/液体/启停/未完工） | DONE |  |
| OBS | OBS-01-02 | get_event_history 游戏事件环形缓冲与查询 | DONE |  |
| OBS | OBS-01-03 | get_production_stats 时间窗口产耗统计（四口径分离） | DONE |  |
| OBS | OBS-01-04 | 只读聚合防御状态接口 get_defense_status | DONE |  |
| OBS | OBS-02-01 | 产线实测、精确窗口与库存对账 | DONE |  |
| OBS | OBS-03-01 | 出矿终点逐实体核验与满仓边界 | DONE |  |
| OBS | OBS-04-01 | 桥内在途只读探针 | DONE |  |
| OBS | OBS-04-02 | 多片矿源、桥内守恒和实际入核计量 | BLOCKED_DEP |  |
| OBS | OBS-05-01 | 观测事实、证据等级与跨端样例 | DONE |  |
| OBS | OBS-05-02 | 游戏内折叠面板、地图定位与本地录制控制 | BLOCKED_DEP |  |
| PWR | PWR-01-01 | 实现 Java 侧 inspect_power_network（按独立 PowerGraph） | DONE |  |
| PWR | PWR-01-02 | mcp-server 注册 inspect_power_network 与局部断电验证 | DONE |  |
| PWR | PWR-02-01 | 供电拓扑、满载余量与功率单位 | DONE |  |
<!-- END GENERATED: task-dispatch -->

> 状态说明：`ACTIVE` 已领取 · `WAITING_GATE2` 待实施签核 · `BLOCKED_DEP` 前置阻塞 · `BLOCKED_BY_WRI` 写集/阻塞冻结 · `READY` 可领取 · `DONE` 已完成。详细规则见 [任务卡与派发协议](../protocols/tooling-task-card.md)。

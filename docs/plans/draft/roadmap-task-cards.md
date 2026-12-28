# MindustryMCP 后续任务卡总拆解（TaskSet → Subset → TaskPkg → TaskCard）

> 类别：计划
> 阶段：草案
> 最后更新：2026-12-28
> 维护说明：本文件记录 Phase 1–5 后续任务的四层拆解基线；实时状态以 `docs/plans/dispatch/` 分片与 [计划首页](../README.md) 机生看板为准。所有卡片初始均为 `DRAFT` / `OPEN` / `WAITING_GATE2`，开工前须逐包过门 1、Act 2 与门 2。

## 一、总体规模

- **11 个 TaskSet** × **14 个 Subset** × **14 个 TaskPkg** × **45 张 TaskCard**
- 已扣除**已完成项**：Phase 0 治理/许可/派发体系，以及仓库既有的 `MindustryAgent/` 目录骨架、`scripts/export-game-params.mjs`、`agent-runner/src/capacityPlanner.ts` 及其单测。

## 二、逐域四层清单

| TaskSet | Subset | TaskPkg | TaskCard | 标题 | 直接前置 |
|---|---|---|---|---|---|
| `GOV` | `GOV-RELEASE` | `GOV-01` | `GOV-01-01` | 编写中英文快速开始、安装教程与 MCP 客户端配置说明 | `LIC-01-03` |
| `GOV` | `GOV-RELEASE` | `GOV-01` | `GOV-01-02` | 补齐工具文档、游戏版本兼容矩阵与已知问题清单 | `KNW-01-04`, `ACT-01-03`, `CMP-02-02` |
| `GOV` | `GOV-RELEASE` | `GOV-01` | `GOV-01-03` | 可复现构建说明与开源前最终隐私/提交树全量审计 | `GOV-01-01`, `GOV-01-02`, `LIC-01-01`, `LIC-01-02`, `BEN-02-03` |
| `LIC` | `LIC-AUDIT` | `LIC-01` | `LIC-01-01` | 盘点 npm/gradle 锁定版本与传递依赖许可证树并更新 THIRD_PARTY_NOTICES.md | 无 |
| `LIC` | `LIC-AUDIT` | `LIC-01` | `LIC-01-02` | 补齐 9 个社区参考仓固定 commit SHA 与许可证原文核查记录 | 无 |
| `LIC` | `LIC-AUDIT` | `LIC-01` | `LIC-01-03` | 核查 schematics-library 来源并制定合法获取或本地重建指南 | 无 |
| `BRG` | `BRG-SESSION` | `BRG-01` | `BRG-01-01` | Bridge 统一响应信封（worldSessionId/tick/sectorId/timestamp） | 无 |
| `BRG` | `BRG-SESSION` | `BRG-01` | `BRG-01-02` | 切图/读档/重开后自动失效旧会话异步任务与队列追踪 | `BRG-01-01` |
| `BRG` | `BRG-SESSION` | `BRG-01` | `BRG-01-03` | bridgeClient.ts 透传会话信封、超时错误规范与单测 | `BRG-01-01` |
| `KNW` | `KNW-CORE` | `KNW-01` | `KNW-01-01` | VanillaKnowledgeProvider 与统一配方数据契约 | 无 |
| `KNW` | `KNW-CORE` | `KNW-01` | `KNW-01-02` | 基础原料/初级/进阶动态分类、最低钻头等级与用途反查 | `KNW-01-01` |
| `KNW` | `KNW-CORE` | `KNW-01` | `KNW-01-03` | 上游生产依赖 DAG（多输入/副产物/替代配方/循环防爆） | `KNW-01-02` |
| `KNW` | `KNW-CORE` | `KNW-01` | `KNW-01-04` | mcp-server 知识查询增强接口与 18 种核心资源交叉校验 | `KNW-01-03`, `BRG-01-03` |
| `KNW` | `KNW-TMI` | `KNW-02` | `KNW-02-01` | 只读调研 TooManyItems v8 API 生命周期与替代配方结构 | `KNW-01-01` |
| `KNW` | `KNW-TMI` | `KNW-02` | `KNW-02-02` | 实现 TmiKnowledgeProvider（纯运行时 API，禁 UI/OCR） | `KNW-02-01`, `KNW-01-03` |
| `KNW` | `KNW-TMI` | `KNW-02` | `KNW-02-03` | 5 类 TMI 兼容性回归测试与安全降级验证 | `KNW-02-02` |
| `OBS` | `OBS-RUNTIME` | `OBS-01` | `OBS-01-01` | 工厂实时运行态观测（进度/效率/缓冲/液体/启停/未完工） | `BRG-01-03` |
| `OBS` | `OBS-RUNTIME` | `OBS-01` | `OBS-01-02` | get_event_history 游戏事件环形缓冲与查询 | `BRG-01-03` |
| `OBS` | `OBS-RUNTIME` | `OBS-01` | `OBS-01-03` | get_production_stats 时间窗口产耗统计（四口径分离） | `BRG-01-02`, `OBS-01-01` |
| `OBS` | `OBS-RUNTIME` | `OBS-01` | `OBS-01-04` | 只读聚合防御状态接口 get_defense_status | `BRG-01-03` |
| `LOG` | `LOG-DIAG` | `LOG-01` | `LOG-01-01` | 定义标准异常诊断信封（已确认 vs 推测原因分离） | `BRG-01-03` |
| `LOG` | `LOG-DIAG` | `LOG-01` | `LOG-01-02` | 扩展朝向错/断料/堵塞/混线/流体错型/红圈越界检测 | `LOG-01-01`, `OBS-01-01` |
| `LOG` | `LOG-DIAG` | `LOG-01` | `LOG-01-03` | 工业诊断回归夹具与定位原因实测验证 | `LOG-01-02` |
| `PWR` | `PWR-GRAPH` | `PWR-01` | `PWR-01-01` | 实现 Java 侧 inspect_power_network（按独立 PowerGraph） | `BRG-01-03` |
| `PWR` | `PWR-GRAPH` | `PWR-01` | `PWR-01-02` | mcp-server 注册 inspect_power_network 与局部断电验证 | `PWR-01-01` |
| `CMP` | `CMP-CALC` | `CMP-01` | `CMP-01-01` | 确定性生产需求计算器（对接 KNW 配方图，只算不建） | `KNW-01-04` |
| `CMP` | `CMP-CALC` | `CMP-01` | `CMP-01-02` | 矿簇多方案覆盖率评估器（只返候选方案不自动建） | `KNW-01-04` |
| `CMP` | `CMP-CALC` | `CMP-01` | `CMP-01-03` | 建筑与蓝图全项合法性预检（含精确失败原因） | `CMP-01-01`, `LOG-01-01`, `PWR-01-01` |
| `CMP` | `CMP-ROUTE` | `CMP-02` | `CMP-02-01` | 可选物流寻路与桥道容量分析（默认仅预览不放置） | `LOG-01-02` |
| `CMP` | `CMP-ROUTE` | `CMP-02` | `CMP-02-02` | 复用原版寻路的敌人路径预测、炮塔覆盖与只读开波前检查 | `OBS-01-04`, `PWR-01-02` |
| `ACT` | `ACT-EXEC` | `ACT-01` | `ACT-01-01` | 统一操作状态机与异步操作 ID 查询（禁 QUEUED 伪报完成） | `BRG-01-02` |
| `ACT` | `ACT-EXEC` | `ACT-01` | `ACT-01-02` | 实现原子批处理 batch_actions（单批 ≤100 逐项拟真校验） | `ACT-01-01` |
| `ACT` | `ACT-EXEC` | `ACT-01` | `ACT-01-03` | mcp-server 注册与前台 BuildPlan 端到端测试 | `ACT-01-02` |
| `CAM` | `CAM-FIDELITY` | `CAM-01` | `CAM-01-01` | 隔离复现并定性冰冻森林回档波次计数异常与误占领根因 | `BRG-01-02` |
| `CAM` | `CAM-FIDELITY` | `CAM-01` | `CAM-01-02` | 针对已证实根因合法修复或告警隔离（禁篡改波次计数） | `CAM-01-01` |
| `CAM` | `CAM-FIDELITY` | `CAM-01` | `CAM-01-03` | 战役与回档全场景回归测试套件 | `CAM-01-02`, `ACT-01-03` |
| `BEN` | `BEN-RUNTIME` | `BEN-01` | `BEN-01-01` | toolProfile 硬隔离（atomic/computed/macro）与 godMode 审计 | `ACT-01-03` |
| `BEN` | `BEN-RUNTIME` | `BEN-01` | `BEN-01-02` | memoryStore.ts、任务检查点与新会话实况校准 | `BRG-01-03`, `OBS-01-03` |
| `BEN` | `BEN-RUNTIME` | `BEN-01` | `BEN-01-03` | projectStateMachine.ts 与 7 类工程客观验收 | `OBS-01-03`, `LOG-01-02`, `PWR-01-02`, `OBS-01-04` |
| `BEN` | `BEN-RUNTIME` | `BEN-01` | `BEN-01-04` | emergencyGuard.ts（EMERGENCY_MODE 抢占压栈与恢复） | `OBS-01-04`, `BEN-01-02` |
| `BEN` | `BEN-RUNTIME` | `BEN-01` | `BEN-01-05` | episodeManager.ts 与 skillLifecycle.ts（反思节流与升格门禁） | `BEN-01-03`, `BEN-01-04`, `OBS-01-02` |
| `BEN` | `BEN-EVAL` | `BEN-02` | `BEN-02-01` | metricsLogger.ts 与 eval-report.mjs（7 维评分报告） | `BEN-01-01`, `BEN-01-05` |
| `BEN` | `BEN-EVAL` | `BEN-02` | `BEN-02-02` | 隔离基线存档与 Level 1-3 工业评测任务集 | `BEN-02-01`, `CMP-01-03` |
| `BEN` | `BEN-EVAL` | `BEN-02` | `BEN-02-03` | Level 4 塔防评测与冰冻森林跨会话盲测对照 | `BEN-02-02`, `CAM-01-03`, `CMP-02-02` |
| `BEN` | `BEN-EVAL` | `BEN-02` | `BEN-02-04` | 规划科技树长期规划器、跨区运输原语与 Level 5 验收 | `BEN-02-03` |

## 三、推荐并行起步的第一批

1. `BRG-01`（解锁 `OBS`/`LOG`/`PWR`/`ACT`/`CAM`）
2. `KNW-01`（解锁 `KNW-02`/`CMP-01`）
3. `LIC-01`（纯审计文档，零源码冲突）
4. `KNW-02-01`（纯只读调研 `TooManyItems`，可提前摸底）

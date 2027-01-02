# CMP-04-01 · L2 内部规划合同实施方案

> 类别：计划
> 说明：实施计划候选
> 阶段：门 2 审议
> 核对基线：`6349cc465dcdeca14623587bfc5d35f711979929`
> 规范：`docs/standards/l2-planning-evaluation.md`
> 计划仓库候选位置：`docs/plans/draft/cmp-04-01-planning-contracts-plan.md`

## 1. 目标与范围

为 MindustryMCP 的 L2 M1 提供内部 TypeScript 输入、快照、候选评价、择优和基准结果的版本化合同。首期覆盖单矿种、单矿簇、单指定核心和机械／气动干采的基本语义。已有的 `mcp-server` TypeScript、Zod 和 node:test 可承担运行时校验和正反例，无需更改 npm 包配置。

本卡交付结构、单位、枚举和输入校验。地图事实投影、寻路、有向流与反事实计算、J 求值、CLI、公开 MCP 工具和施工接线由各自后续卡负责。保持已有 KNW 配方结构和来源证据；需要真实知识投影的验证留给前置和 `CMP-04-02`。

## 2. 两文件写集

| 模式 | 路径 | 结果 |
|---|---|---|
| New | `mcp-server/src/planning/contracts.ts` | create |
| New | `mcp-server/test/planningContracts.test.mjs` | create |

按 `tools/data/task_dispatch.py::writeset_digest` 独立计算的规范写集摘要为 `8c18297d6cb7bc0e1de83b749668f98759da35a3146eb70dc76d1695066dca92`。两条路径均不存在，当前基线尚无索引暂存内容。这是候选摘要，待提交基线、计划 blob 与项目所有者授权齐备后用于门 2。

## 3. 设计约束

- `PlanningRequest` 版本化携带显式目标、策略或策略列表、约束和计算预算。单矿种、种子格、指定核心及目标速率由调用方给出。达标配置要求有限正目标速率。预算为非负有限值或显式 `unbounded`，0 表示约束为零，不等于缺失。硬预算内的已评审评分区间适用；超出未设限资源的正归一化参考值仍属后续 profile 决策，本卡只保留已有参考值及未评分状态的表达。
- `SnapshotRef` 必须有快照身份，保留来源、世界会话、采样 tick、规则／地图指纹、内容和游戏版本的空间。夹具与 Bridge 来源显式区分，跨会话或快照过期可用 `STALE` 表达。不接受 live 游戏对象做输入。
- `EvaluationResult` 负责物理结果与原因，受同一 `candidateId`、`algorithmId`、`flowModel` 和 `operatingCondition` 约束。保持 `Qout/Qconn/Qin`、成本向量、至少四种占地字段、结构化瓶颈与 unknown reasons 的既定语义。表示 `transport_capacity_relax_v1`、复用既有段、保留外部容量及保护标志。只校验字段、状态和已知数值范围；流量、成本与影响值由后续卡产生。
- `RankingResult` 单独关联 `evaluationId`，携带 profile ID、版本、目标预算参考、排序状态、score、计算项或未评分原因。可行且达标的物理结果可另有 `unscored/null` 排序。`BenchmarkRun` 保留任务终态、评分与物理统计的区别，仅 `valid && met` 允许进入达标率分子。计划运行的 `FEASIBLE/PARTIAL/INFEASIBLE/UNKNOWN/TIMEOUT/STALE` 与物理可行性、目标状态和择优状态独立。
- 速率为有限非负数并注明 `item/s`，面积用非负整数 tile。范围有自然上限的比例在 `[0,1]`，目标达成率和需求负载率允许超过 1。未知、不适用、截断各用结构化状态或原因；值为零和 `null` 可明确区分。测量窗口及库存净变化独立，不回填预计值。合同不得要求 Bridge 凭据、运行路径、实时会话对象或世界写操作。
- 原计划依赖 `KNW-03-01` 完成，不在这次签核中修改依赖。当前正式 KNW 账本未登记该卡。现有 TMI 空链相关修复虽已在源码基线出现，M1 草案仍记录待复核的知识时间字段和客户端／无头对照。前置关闭需要按原流程核销，或由项目所有者单独批准依赖变更。

## 4. 验收与回滚

1. `npm --prefix mcp-server run typecheck`、`npm --prefix mcp-server run build`、`node --test mcp-server/test/planningContracts.test.mjs`、`npm --prefix mcp-server test`。均在签核后的任务 worktree 执行，记录命令与退出码。定向测试依赖 build 产出的 `dist/planning/contracts.js`，使用现有 Node ESM 测试惯例。
2. 最小正例：干采规划请求、版本匹配的快照、有效且达标但排序为未评分的结果、超过 1 的目标达成率或需求负载率、未知指标及原因、结构化联合瓶颈和只读基准结果。输出须可 JSON 往返，且不含凭据和执行入口。
3. 最小负例：不支持的版本、缺少目标或达标 profile 目标为零、负数／非有限速率、把液体单位当作矿物单位、把未知值编码为零、用大于 1 的占地利用率、把非法或未知可行性记为基准达标。快照与执行结果状态不得互相覆盖。
4. 人工提测：项目所有者从任务 worktree 运行第 1 项定向命令，看正反例通过，再以 Node ESM 导入合同校验器，对照一个有效请求和一个问题输入，确认得到版本化接受结果或结构化错误。该卡验收为本地合同，没有游戏写入或运行时数值验收。
5. `git diff --name-only` 包含两文件变更及父基线核对，并另检查新建文件的未跟踪或暂存状态；提交前执行暂存文件清单、`git diff --cached --check` 和 blob 隐私检查，只暂存两文件。若需要撤回，先暂停依赖卡，定向回退本卡实现提交。无数据迁移。

## 5. 项目所有者签核和机器锚点

Helium High 已表决通过 L2 评价标准会话草案。具体两文件实施计划的审批记录、`planDoc` 所在 Git blob、决策提交及账本状态须按仓库流程另行锁定。本文件是审议材料，未设 `GATE2_APPROVED`，未生成领取记录。

签核时由项目所有者一次确认：两文件 ExactWriteSet、第四节验收和原 `KNW-03-01` 依赖；治理文档纳入仓库、暂存和本地提交的授权需按动作明确。完成后从计划所在的实际 Git 基线读取 `approvedPlanBlob`，在已获授权的决策文件填入包含 `CMP-04-01`、该 blob 和上方写集摘要的 Gate2 marker。`decisionRef` 指向决策提交的完整 SHA 和路径锚点，再由派发主控登记账本、按正式命令复核依赖与冲突。前置未闭环时不出现 `READY` 或 `ACTIVE`。

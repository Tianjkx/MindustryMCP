# CMP-04-04 · L2 六策略联合有界求解器、Fixtures、CLI 与公平基准实施计划

> 类别：计划
> 说明：实施计划
> 阶段：门 2 放行
> 核对基线：`c812fb3`
> 前置依赖：`CMP-04-02`（DONE）、`CMP-04-03`（DONE）、`LOG-03-01`（DONE）
> 规范依据：`docs/standards/l2-planning-evaluation.md`、`docs/plans/draft/l2-mining-best-of-plan.md`、`docs/plans/draft/l2-mining-best-of-checklist.md`

## 1. 目标与边界

串联已合入的 `contracts.ts`、`knowledgeProjection.ts`、`productionDemand.ts`（多目标共享上游）、`spatialCandidates.ts`（四邻矿簇/多相位/保护区）、`miningEvaluator.ts`（统一汇流树评价/反事实/排名）与 `logisticsCandidates.ts`（5 类有向路由 + 束搜索增量接口），交付 **L2 M1 端到端闭环求解器、4 个递进 fixture、本地 CLI 与三层公平基准引擎**。

**写权红线**：纯 TypeScript + Node CLI；零 LLM 调用、零世界写入；不修改 `mcp-server/src/index.ts`、`schemas/tool-profiles.json`、`package*.json`、任何 Java 文件或既有 `planning/*` 模块。

## 2. 精确八文件 ExactWriteSet

| 模式 | 路径 | 结果 |
|---|---|---|
| New | `mcp-server/src/planning/solver.ts` | create |
| New | `mcp-server/src/planning/cli.ts` | create |
| New | `mcp-server/test/planningSolver.test.mjs` | create |
| New | `mcp-server/test/fixtures/l2-m1/01-copper-mine-to-core.json` | create |
| New | `mcp-server/test/fixtures/l2-m1/02-graphite-press.json` | create |
| New | `mcp-server/test/fixtures/l2-m1/03-silicon-smelter.json` | create |
| New | `mcp-server/test/fixtures/l2-m1/04-metaglass-shared-upstream.json` | create |
| New | `scripts/run-l2-planner.mjs` | create |

规范化写集摘要：`0a41a5e611adac0934b4611849f36140b1fb7cd0c612a527ab67c199c4eb787a`。

## 3. 核心能力与项目所有者已锁定口径（2026-12-30）

1. **统一求解管线**：4 个递进场景全走同一 `projectKnowledgeResponse → computeMultiTargetProductionDemand → generateSpatialCandidates → generateLogisticsCandidates / joint_beam_search → evaluateMiningCandidate / rankMiningEvaluation` 链路；严禁按资源或方块名写特例分支。
2. **第 6 策略 `joint_beam_search`**：基于 `LOG-03-01` 纯状态增量接口实现，固定起始束宽 `8`，严禁用暂态灰带 `5` 作硬剪枝，部分布局只放 `partialBest` 诊断不进 `RankingResult`，束宽淘汰标截断不报 `INFEASIBLE`。
3. **双调度模式严格分离**：
   - `fair_benchmark`：分项预算静态均分（余数按固定策略注册顺序发放，回归 `61/5 -> [13,12,12,12,12]`），禁热启动与动态再分配，跨策略缓存隔离；计算每图最佳 `J`、可行率、物理达标率、唯一候选数与独有赢家（仅单一策略来源且等总预算移除后退化才计）。
   - `dynamic_best_of`：首轮保底 + 次轮倾斜，允许共享缓存，分开记录逻辑申请与物理调用；显式热启动标记来源与借用预算。
4. **排序配置边界**：首版 CLI 仅启用已审 `meet_target_balanced_v2`；`max_output_under_budget` 待后续单独冻结公式后再启用。
5. **CLI 入口**：`cli.ts` + `scripts/run-l2-planner.mjs` 支持固定 JSON fixture、策略集合、调度模式、分项预算与 `--benchmark` 三层对照；严格复现模式关闭墙钟早停，实际超时标 `truncatedBy=["WALL_TIME"]`；缺目标/非法输入返回非零退出码与结构化错误。

## 4. 验证与回滚

1. `npm --prefix mcp-server run typecheck`、`npm --prefix mcp-server run build`、`node --test mcp-server/test/planningSolver.test.mjs`、`npm --prefix mcp-server test`（退出码 `0`）。
2. `node scripts/run-l2-planner.mjs --fixture <01..04>.json` 与 `--benchmark` 模式均退出码 `0`，输出通过 `EvaluationResultSchema`/`RankingResultSchema`/`BenchmarkRunSchema` 严格校验且可 JSON 往返。
3. 回滚：纯新增 8 文件，定向回退本卡提交即可。

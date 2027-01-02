# LOG-03-01 · L2 采矿 Best-of 统一评价器与多线路有向物流候选实施计划

> 类别：计划
> 说明：实施计划
> 阶段：门 2 放行
> 核对基线：`6491b3a`
> 前置依赖：`BRG-02-01`（DONE）、`LOG-02-01`（DONE）
> 规范依据：`docs/standards/l2-planning-evaluation.md`、`docs/plans/draft/l2-mining-best-of-plan.md`、`docs/plans/draft/l2-mining-best-of-checklist.md`
> 复用契约：`mcp-server/src/planning/contracts.ts`、`mcp-server/src/planning/bridgePlanningClient.ts`

## 1. 目标与边界

交付 L2 M1 采矿 Best-of 的两个核心纯 TypeScript 模块（零世界写入、零 LLM 依赖、零公开 MCP 暴露）：
1. **`miningEvaluator.ts`**（单一写入者 `LOG-03-01`）：从不可变快照与规范化布局候选独立重建有向流图，执行汇流树硬不变量检查、共享物理容量键（普通/钛带格、桥对、交叉器轴、核心接收门）`K−E` 核算、`Qout/Qconn/Qin` 上行汇总与下行按可供量比例回分、`transport_capacity_relax_v1` 固定拓扑反事实与理论瓶颈 `B` 计算、材料成本/占地四指标、`meet_target_balanced_v2` 排名 `J`（含 `10⁻⁹ item/s` 精度边界），并输出经 `EvaluationResultSchema` 与 `RankingResultSchema` 严格校验的纯 JSON 结果。
2. **`logisticsCandidates.ts`**：在虚拟占位图上实现有向多线路候选生成引擎，覆盖 `l2-mining-best-of-plan.md` 第 3/5 节阶段 A/B/C 切片：
   - `independent_astar`（逐机独立方向感知 A*，固定钻位顺序重试与出口切换）；
   - `comb_layout`（沿预留单/双普通带走廊合法侧进/尾进接线并比较入核方向）；
   - `shared_trunk_dijkstra`（从核心接收面反向多源 Dijkstra，状态 `(x,y,entryDir,outDir,role)`，全后缀逐段校验 `minRemCap`，未知不视为余量，拒绝成环与破坏旧流）；
   - `partitioned_outlets`（边缘 1–3 出口组合先分组再布线、联合账本扣容）；
   - `bridge_lattice`（每路径 ≤1 桥跳、全候选 ≤8 对桥、同轴跨度 `2..min(3,range)`，类型化桥链接校验）；
   - 为 `joint_beam_search` 提供纯状态转移的线路增量试排与可证上界辅助接口（严禁用暂态灰带 `5` 做硬剪枝）。

**边界红线**：不修改 `contracts.ts`、`bridgePlanningClient.ts`、`index.ts`、`schemas/tool-profiles.json`、`package*.json` 或任何 Java 文件；不提前实现 `spatialCandidates.ts`（归 `CMP-04-03`）、`solver.ts`/`cli.ts`/`scripts/run-l2-planner.mjs`（归 `CMP-04-04`）。

## 2. 精确四文件 ExactWriteSet

| 模式 | 路径 | 结果 |
|---|---|---|
| New | `mcp-server/src/planning/miningEvaluator.ts` | create |
| New | `mcp-server/test/miningEvaluator.test.mjs` | create |
| New | `mcp-server/src/planning/logisticsCandidates.ts` | create |
| New | `mcp-server/test/planningLogisticsCandidates.test.mjs` | create |

规范化写集摘要（`tools/data/task_dispatch.py::writeset_digest`）：`ecd61c8e27df1417c4c73aea84ae13c94336e61ea70d6a01a803d885d5b27689`。

## 3. 项目所有者已锁定口径（2026-12-30）

1. **依赖与写集**：`dependsOn: ["BRG-02-01", "LOG-02-01"]`，锁定上述 4 文件精确写集。
2. **输入边界**：`CMP-04-03`（`spatialCandidates.ts`）未实施前，本卡直接接收调用方/夹具传入的「钻位候选 + 不可变快照 DTO」，不提前扩写集造 `spatialCandidates.ts`。
3. **桥容量保守口径**：首片 `bridge_lattice` 默认维持 `capacity=unknown`（仅输出拓扑候选、`Qin=null`、`target.status=unknown`、`RankingResult.status=unscored`、`score=null`），待隔离桌面完成桥吞吐实测标定后再入可评分集合。

## 4. 核心不变量与回归矩阵

1. **汇流树校验**：每台纳入钻头恰有 1 个声明 `outletPort`，沿用微修 A（全 `false` `itemFilter` 非白名单）与微修 B（未连桥 `link=-1 -> null`）；多路出料/反向/成环/不达指定核心拒绝，交叉共享无法编译为汇流树返回 `UNSUPPORTED_FLOW_TOPOLOGY`。
2. **共享容量与回分**：4 类物理容量键 `belt_tile`/`bridge_pair`/`crossing_axis`/`core_receive`；任一涉及 `K`/`E` 未知则受影响 `Qin`/`target`/`score` 均保持 `null`/`unknown`；按 `offer(i)=min(preLocalCapacitySupplyRate(i),U(i))` 汇总并按比例回分（分母 0 分 0）。
3. **固定拓扑反事实 `transport_capacity_relax_v1`**：含实际复用旧段（即使 `E=0` 仍标 `touchesProtectedExistingCapacity=true`），维持 `E`/供给/拓扑/占地不变，输出等效段放宽、`theoretical_all_capacity` 与 `B = max Δcore(S)`。
4. **排序 `meet_target_balanced_v2`**：比较精度 `10⁻⁹ item/s`；有效未达标 `J=2+(T−Qin)/T`；有效达标 `J=0.60c²+0.30a²`；必要评分输入缺失返回 `unscored`/`null`（仍计物理达标分子）；决胜序 `c → a → Qin → candidateId`。
5. **去重与预算**：按规范化实体与有向拓扑去重并保留多个 `sourceStrategies[]`；严格按分项预算硬上限扣费，超限标 `BUDGET_EXHAUSTED` 并保留当前有效最优候选，不报告穷尽无解；确定性重跑关闭墙钟早停。
6. **必须覆盖的回归值**：两路各 4 独立 5/共用 5 → `8/5`；供给 6/4 经 5 带入 5 门 → 回分 `25/9`、`20/9`；复用旧带 `K=10,E=6` 供 7 → `Qin=4, B=3`（下游 `E` 未知保持未知）；桥未知 → `Qin=null/unknown/unscored/null`；`T=4, Qin=4-1e-10` 判定达标；全部输出通过 `EvaluationResultSchema`/`RankingResultSchema` 校验且可 JSON 往返。

## 5. 验证与回滚

1. `npm --prefix mcp-server run typecheck`、`npm --prefix mcp-server run build`、`node --test mcp-server/test/miningEvaluator.test.mjs`、`node --test mcp-server/test/planningLogisticsCandidates.test.mjs`、`npm --prefix mcp-server test`（全部退出码 `0`）。
2. 项目所有者实测：在任务 worktree 复跑上述 build 与两份定向 ESM 测试并抽查手算断言。
3. 回滚：纯新增 4 文件，定向回退本卡提交即可。

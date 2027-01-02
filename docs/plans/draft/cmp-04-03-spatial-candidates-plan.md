# CMP-04-03 · 矿簇钻位与空间候选组合实施计划

> 类别：计划
> 说明：实施计划
> 阶段：门 2 放行
> 核对基线：`d52ec83`
> 前置依赖：`BRG-02-01`（DONE）、`LOG-02-01`（DONE）、`LOG-03-01`（DONE）（项目所有者 2026-12-30 亲决解除对 `CMP-04-02` 的前置，多级工厂厂址组合留后续扩展）
> 规范依据：`docs/standards/l2-planning-evaluation.md`、`docs/plans/draft/l2-mining-best-of-plan.md`、`docs/plans/draft/l2-m1-task-cards-draft.md`

## 1. 目标与接口衔接

交付纯 TypeScript 空间候选组合模块 `spatialCandidates.ts`（**不修改任何 Java 文件、`package*.json`、`contracts.ts` 或公开 MCP 工具**）：
- **上游消费**：`BRG-02-01` 的 `BridgePlanningSnapshot`（已含四邻 BFS、`scanComplete`、`truncated`、`scopeBoundary`、既有建筑 `protectedExisting: true`、`tiles`/`buildings`）与 `evaluate_drill_grid` 结果；
- **下游直连**：`LOG-03-01` 的 `logisticsCandidates.ts` 已导出的 `DrillPositionCandidate`、`EdgeOutletCandidate`、`BridgePairCandidate`、`LogisticsSnapshotDto`；
- **核心能力**：
  1. 严格校验 `scanComplete === true` 且无截断；若 `truncated`/`scopeBoundary`/缺矿格证据 → 返回 `UNKNOWN`/`SCAN_TRUNCATED`，严禁报 `FEASIBLE`；
  2. 校验钻头 footprint（如机械/气动 2×2）、旋转、矿种/硬度/钻头等级、可放置格、`protectedExisting` 保护区零覆盖；
  3. 枚举合法钻位与 `outletPorts`、边缘出口 `edgeOutlets`、梳状多相位（横向/纵向 × 相位偏移）、以及桥阵短桥几何候选对（跨度 `2..min(3,range)`，不伪造桥容量）；
  4. 将 `coveredOreTiles`（覆盖率）与出料可用性/干采预计供给速率（`60*n*m/(t+k*h)`）分开报告，输出可回溯、固定排序、可 JSON 往返的钻位组合候选；
  5. 仅输出候选与结构化阻塞原因，零世界写入。

## 2. 精确两文件 ExactWriteSet

| 模式 | 路径 | 结果 |
|---|---|---|
| New | `mcp-server/src/planning/spatialCandidates.ts` | create |
| New | `mcp-server/test/planningSpatialCandidates.test.mjs` | create |

规范化写集摘要：`a853e840ddf54e929b76a0652ed0d2d8d4d7e119f0d2fe4404e87dffff7499fe`。

## 3. 回归用例、验证与回滚

1. 覆盖规则长条/双排（横纵梳状多相位）、非规则/狭窄矿簇（出料口堵死保留阻塞原因）、已有占地与 `protectedExisting=true` 零覆盖、`truncated`/`scanComplete=false`/`scopeBoundary` 保守拒收、小例穷举 oracle 对照、直连 `logisticsCandidates.ts` 类型兼容与 JSON 往返。
2. 验证命令：`npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build && node --test mcp-server/test/planningSpatialCandidates.test.mjs && npm --prefix mcp-server test`（退出码 `0`）。
3. 回滚：纯新增 2 文件，定向回退本卡提交即可。

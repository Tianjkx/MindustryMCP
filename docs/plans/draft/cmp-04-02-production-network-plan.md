# CMP-04-02 · 多目标生产网络与统一速率适配实施计划

> 类别：计划
> 说明：实施计划
> 阶段：门 2 放行
> 核对基线：`d52ec83`
> 前置依赖：`CMP-04-01`（DONE）、`KNW-03-01`（DONE）
> 规范依据：`docs/standards/l2-planning-evaluation.md`、`docs/plans/draft/l2-m1-task-cards-draft.md`

## 1. 目标与核心设计

1. **极简零依赖共享包 `planning-core/`（解决 B1，免预构建 `dist/`）**：
   - 纯 ESM JS + `.d.ts` 声明文件（零第三方依赖、无需 `tsconfig.json` / `package-lock.json` / 预构建 `dist/`），通过 `"@mindustrymcp/planning-core": "file:../planning-core"` 接入 `mcp-server` 与 `agent-runner`。
   - 保留 `mcp-server` 与 `agent-runner` 原有 `build` / `test` 脚本不变；干净检出执行常规 `npm --prefix <pkg> ci --ignore-scripts` 即可直接导入。
   - 抽离最小纯函数：`RateSpec`、单位归一（`perCraft` ↔ `perSecond`、`ticks / 60`）、干采速率公式 `60 * n * m / (t + k * h)`，供 `capacityPlanner.ts`、`knowledgeProjection.ts` 与 `productionDemand.ts` 共同复用（禁止复制公式）。
2. **`knowledgeProjection.ts`（对齐最新 `Recipe.java` JSON）**：
   - 接收外层响应 `capabilities.source`（`tmi-3.3` / `vanilla-v8`）做单源完整性校验，检测并拒绝静默混源；
   - 保留 `producerClass`、`status`、`conditions`、`metadata`（含 `planetScope`）、`craftTime: {value, unit, basis}`、`craftTimeSeconds`、`optional`/`outputMode`、`weight`/`probability`/`exclusiveGroup`；
   - `buildCost` 严格与运行 `inputs` 分离；`power`/`heat` 作为独立效用需求或阻塞条件保留（不折叠为普通物品）。
3. **多目标 `productionDemand.ts`（保持既有单目标导出 100% 兼容）**：
   - 新增多目标输入与按资源聚合的总需求/共享上游汇总（同一上游不按分支重复算厂数或需求）；未知、循环、条件、概率/互斥输出、截断各自保持稳定状态与原因码。
4. **`capacityPlanner.ts`（保持既有导出形状 100% 兼容）**：
   - `calculateDrillRate` 改为复用 `@mindustrymcp/planning-core` 的干采速率纯函数；原有导出与测试保持兼容。

## 2. 精确十四文件 ExactWriteSet

| 模式 | 路径 | 结果 |
|---|---|---|
| New | `planning-core/package.json` | create |
| New | `planning-core/src/index.js` | create |
| New | `planning-core/src/index.d.ts` | create |
| New | `planning-core/test/rateSpec.test.mjs` | create |
| Existing | `mcp-server/package.json` | update |
| Existing | `mcp-server/package-lock.json` | update |
| Existing | `agent-runner/package.json` | update |
| Existing | `agent-runner/package-lock.json` | update |
| Existing | `mcp-server/src/cmp/productionDemand.ts` | update |
| Existing | `mcp-server/test/productionDemand.test.mjs` | update |
| New | `mcp-server/src/planning/knowledgeProjection.ts` | create |
| New | `mcp-server/test/knowledgeProjection.test.mjs` | create |
| Existing | `agent-runner/src/capacityPlanner.ts` | update |
| Existing | `agent-runner/tests/capacityPlanner.test.mjs` | update |

规范化写集摘要：`62de299e2d830eb1900b03e8e54a23fb474af875c69682f10c1f001c9293fdbe`。

## 3. 验证与回滚

1. `node --test planning-core/test/rateSpec.test.mjs`（退出码 `0`）
2. `npm --prefix mcp-server ci --ignore-scripts && npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build && npm --prefix mcp-server test`（退出码 `0`）
3. `npm --prefix agent-runner ci --ignore-scripts && npm --prefix agent-runner run build && npm --prefix agent-runner test`（退出码 `0`）
4. 回滚：先停用后续依赖，定向回退本卡提交及两包 `package*.json` 增量变更。

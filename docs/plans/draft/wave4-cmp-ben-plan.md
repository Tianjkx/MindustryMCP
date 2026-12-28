# Wave 4 实施计划（`CMP-01` 确定性计算与 `BEN-01` 评测闭环核心）

> 类别：计划
> 阶段：施行
> 最后更新：2026-12-28
> 裁决来源：项目所有者批准全部推荐项（`BEN` 三 `toolProfile` 分轨跑不合分、L5 先验收规划；`CMP` 多配方枚举、矿脉固定排序优先覆盖率；`CMP-01-02` 可直接复用已核 `GPL-3.0-only` 的 `AutoDrill-Reworked-` 无 UI 搜索/几何段）。

## 一、阶段 1：零冲突独立新模块（不触碰共享接线文件）

| 卡片 | ExactWriteSet（整文件互斥） |
|---|---|
| `CMP-01-01`（核心） | `New mcp-server/src/cmp/productionDemand.ts`<br>`New mcp-server/test/productionDemand.test.mjs` |
| `CMP-01-02`（核心） | `New bridge-mod/src/main/java/mindustrymcp/DrillLayoutEvaluator.java`<br>`Existing THIRD_PARTY_NOTICES.md` |
| `BEN-01-02` | `New agent-runner/src/memoryStore.ts`<br>`New agent-runner/tests/memoryStore.test.mjs` |
| `BEN-01-03` | `New agent-runner/src/projectStateMachine.ts`<br>`New agent-runner/tests/projectStateMachine.test.mjs` |
| `BEN-01-04` | `New agent-runner/src/emergencyGuard.ts`<br>`New agent-runner/tests/emergencyGuard.test.mjs` |

## 二、许可与红线边界

- **`MaxRateCalculator`**：经固定 SHA `909b731f020b59dd0216c5d22015b44fdb3a04c6` 核查仓库无 `LICENSE`，**严禁复用任何源码**。
- **`AutoDrill-Reworked-`**：固定 SHA `a01950b4140d22b5ea5f4e4baf68502e62191e00`（`GPL-3.0-only`，作者 `Pointifix, Daniil15DDD`），仅允许抽取 `OptimizationDrill.java` / `Util.java` / `BridgeDrill.java` 中无 UI 搜索/几何逻辑，剥离所有放置/玩家队列调用，保留 GPL 与原作者版权声明，并登记 `THIRD_PARTY_NOTICES.md`。
- **`BEN` 三分轨红线**：`atomic(49)` / `computed(15)` / `macro(14)`；所有正式评测强制排除 `set_god_mode`、`god_*`，`godMode=true` 立即中止计分。

## 三、阶段 2：共享文件接线（待阶段 1 与 Wave 3 收口后串行放行）

- `BEN-01-01`（`schemas/tool-profiles.json`、双侧 allowlist 强校验、`mcp-server/src/index.ts`、`agent-runner/src/index.ts`）
- `BEN-01-05`（`episodeManager.ts`、`skillLifecycle.ts`、`agent-runner/src/index.ts`）
- `CMP-01-03` / `CMP-02-01` / `CMP-02-02`（工具注册与只读预检接入）

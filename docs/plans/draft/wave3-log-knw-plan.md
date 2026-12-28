# Wave 3 实施计划（`LOG-01` 物流诊断 + `KNW-02` TMI 仅客户端适配）

> 类别：计划
> 阶段：施行
> 最后更新：2026-12-28
> 裁决来源：项目所有者签核全部采用推荐项（`LOG-AQ1=A`、`LOG-AQ2=A`、`KNW-AQ1=A`、`KNW-AQ2=A`），先以独立顶层会话并行推进零冲突核心新类。

## 一、已锁定决策

1. **`LOG-AQ1=A`**：红圈越界仅检测引擎 `Rules.dropZoneRadius` 明确给出的禁建区；炮台射程、力场半径、电力节点可达范围与钻头覆盖仅作为事实输出，不臆测玩家意图判错。
2. **`LOG-AQ2=A`**：`confirmedFacts` 仅记录当前引擎快照与可验证拓扑；单次读到空库存或低效率不写成持久故障，推测原因放入 `suspectedCauses` 并引用事实 ID。
3. **`KNW-AQ1=A`**：TMI 3.3 任意一条必需字段缺失时，**整个** TMI provider 回退到 `vanilla-v8`（来源统一、禁止半份 TMI 半份 vanilla）。
4. **`KNW-AQ2=A`**：TMI `getMaterialGroups()` 可互换输入组展开为独立 `Recipe` 分支（不改公共依赖图 schema；设展开分支上限，超限则整体降级）。

## 二、逐卡 ExactWriteSet（阶段 1 并行零冲突，阶段 2 串行收口）

### 并行 1A：`LOG-01-01`（标准异常诊断信封）
- `New/create`: `bridge-mod/src/main/java/mindustrymcp/DiagnosticEnvelope.java`

### 并行 1B：`KNW-02-02`（TMI 3.3 纯反射适配器与 `KnowledgeHandlers` 接线）
- `New/create`: `bridge-mod/src/main/java/mindustrymcp/knowledge/TmiKnowledgeProvider.java`
- `Existing/update`: `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`

### 后续接续（依赖满足后串行放行）
- **`KNW-02-03`（5 类兼容性回归自检）**：`New/create` `bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java`、`Existing/update` `bridge-mod/build.gradle.kts`
- **`LOG-01-02`（6 类物流异常检测与委派）**：`New/create` `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`、`Existing/update` `bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java`
- **`LOG-01-03`（MCP 描述更新与物流回归验收）**：`Existing/update` `mcp-server/src/index.ts`、`scripts/smoke-test.mjs`

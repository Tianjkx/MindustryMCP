# KNW-03-01 · 知识配方时间、星球范围与不确定性语义保真计划

> 类别：计划
> 说明：实施计划
> 阶段：门 2 放行
> 核对基线：`ff022f2796f916d5225ad509abaf6c143eabfda9`
> 前置依赖：`KNW-02-03`（DONE）
> 规范依据：`docs/plans/draft/l2-m1-task-cards-draft.md`、`docs/standards/l2-planning-evaluation.md`

## 1. 目标与背景

隔离桌面 TMI 3.3（703 条配方）与无头 Vanilla 实跑对比证实：此前煤/石墨空链现象在当前基线未复现，但存在三项实质语义缺口：
1. TMI 配方缺少 `planetScope`，导致 `serpulo` / `all` / `erekir` 查询返回完全相同的跨星球路线（例：`graphite` TMI `8/8/8` vs Vanilla `4/6/2`；`coal` TMI `7/7/7` vs Vanilla `5/7/2`）；
2. TMI 将 `status`/`conditions` 默认为 `verified`/空、`producerClass` 为空、输出硬编码 `CO_PRODUCT`、输入硬编码必选，丢失 `probability`/`exclusiveGroup`/可选性；
3. `tmi.recipe.Recipe.getCraftTime()` 对 `GenericCrafterParser` 族已由 `javap` 证实传入 `GenericCrafter.craftTime`（tick），但 getter 签名本身不声明单位；当前 Bridge 未保存/序列化原始时间与单位。

本卡完成上述语义保真修复，**不修改 `KnowledgeHandlers.java`、`ResourceClassifier.java`、`bridge-mod/build.gradle.kts`、`mcp-server/src/index.ts` 或公开工具清单**。

## 2. 五文件 ExactWriteSet

| 模式 | 路径 | 结果 |
|---|---|---|
| Existing | `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java` | update |
| Existing | `bridge-mod/src/main/java/mindustrymcp/knowledge/VanillaKnowledgeProvider.java` | update |
| Existing | `bridge-mod/src/main/java/mindustrymcp/knowledge/TmiKnowledgeProvider.java` | update |
| Existing | `bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java` | update |
| Existing | `scripts/verify-knowledge-contract.mjs` | update |

规范化写集摘要（`tools/data/task_dispatch.py::writeset_digest`）：`548b65e87504f3ba8d0c1f230517a68be1270e5f8e40cc693285fbfb62a83477`。

## 3. 项目所有者已锁定口径（2026-12-30）

1. **缺失 TMI `planetScope`**：优先由 `TmiKnowledgeProvider` 依据关联 `block`/内容推导可证实的星球范围（写入 `metadata.planetScope` 并保持与 `ResourceClassifier` 现有过滤兼容）；**推不出时显式标记 `unknown` 或触发整包降级至 `VanillaKnowledgeProvider`**（附非空 degraded reason），禁止把缺 scope 默认解释为全星球适用，禁止逐配方混源。
2. **时间字段规范形状**：在 `Recipe` 中保存带明确 `value`、`unit`、`basis` 的原始时间对象（并保持既有序列化兼容）：仅对已证实的 `GenericCrafter` 族标 `unit="ticks"` 并换算 `craftTimeSeconds`（`ticks / 60`）；其余未知单位的 recipe family 保持 `unit="unknown"`、`craftTimeSeconds=null`，不得猜测换算。`VanillaKnowledgeProvider` 同步对齐 `craftTimeTicks`、`drillTimeTicks` 与泵 `pumpAmount` 口径。
3. **无法证明的概率/互斥/可选性**：不再把未知 TMI 语义硬编码为 `verified`、`CO_PRODUCT` 或必需输入；能直接读取的字段原样保留，无法证明的标为 `unknown` / `conditional`；若完整性不足以支撑可信链路，则整包回退 Vanilla，不做逐配方混源。

## 4. 验收与回滚

1. `gradle -p bridge-mod check jar`（覆盖 `TmiKnowledgeProviderSelfCheck` 新增断言：煤/石墨、星球范围过滤与缺 scope 处理、时间单位/basis、未知概率/状态/输出模式、整包 fallback，退出码 `0`）。
2. `node scripts/verify-knowledge-contract.mjs` 在隔离无头 Vanilla 与支持时的 TMI 3.3 隔离桌面客户端对照通过（校验 `capabilities.source`、`tmiRecipeCount`、星球范围差异与降级口径，退出码 `0`）。
3. 交付隔离桌面 TMI 3.3 对比 `vanilla` 降级的可执行实测步骤与前后对比表（含 `graphite`/`coal`/`copper`/`lead`/`silicon`/`metaglass`）。
4. **回滚**：定向回退 5 文件提交即可，无存档或外部依赖变更。

# L2 M1 与 OBS 前置卡拆解提案

> 类别：计划
> 说明：开发计划 / TaskCard 草案提案
> 状态：DRAFT（Act 1/BQ 草案，尚未过门 1、Act 2 或门 2；不授权实现、派发、账本写入或提交）
> 日期：2026-12-29
> 关联计划：[`l2-planning-layer-plan.md`](l2-planning-layer-plan.md)
> 派发基线观察值：`46472ca2bfeb0eb89b2ea474931feaaa7f0d171f`；`LOG-02-01` 合入前不得据此生成正式 Gate2 锚点。

## 1. 范围与已确认边界

本提案只拆解 M1 `L2-00`～`L2-05` 和并行的 `OBS` 生产观测前置卡。它不登记派发账本，不改业务源码，不调整公开 MCP 工具清单，不含 M2 扩产执行适配或 M3 模型接线。

继续遵守以下既定决议：

- **L1 掌握事实，L2 追求效率，L3 决定方向。** 规划内核只接受明确目标、约束和评价准则，不设置战略目标，不写游戏世界。
- M1 的铜矿入核、石墨压缩机、硅冶炼厂、钢化玻璃/双厂共享上游是同一套知识图与求解器的递进 fixtures；不能按资源或方块写独立分支。
- 客户端尝试 TooManyItems 3.3；无头运行、版本不兼容或 TMI 反射失败时整套知识源回退到 `VanillaKnowledgeProvider`。不做逐配方混源回退。
- M1/M2 的无模型基准与隔离实测完成前，不增删 `schemas/tool-profiles.json` 中的公开工具，不更新 83 个 MCP 工具清单；M1 只提供内部模块、Bridge 内部请求、CLI 与 fixtures。
- `agent-runner/src/projectStateMachine.ts` 不进入纯求解内核；`capacityPlanner.ts` 只抽取最小共享纯函数，不引入 workspace 改造或第三方依赖。
- M1 对无法证明的配方、单位、概率、地形/矿簇条件和效用资源返回显式未知/阻塞原因；不把缺字段转换成 `verified` 或虚构产率。

## 2. 调研结果对设计的约束

### 2.1 KNW → CMP：输入契约目前不能直接接通

只读字段对照确认了以下阻断项：

1. `get_production_chain.producers[]` 中没有规范的 `craftTimeSeconds`。Vanilla 仅在少数 `metadata.craftTimeTicks` 字段里留有部分工艺时间；TMI 的 `readRecipeBranches` 读取 `getCraftTime()` 后没有保存。
2. TMI 当前未可靠设置配方 `status`/`conditions`，把输出固定成 `CO_PRODUCT`、把输入固定成必需项，概率与互斥语义可能被伪装成确定产出。
3. TS `ProductionRecipe` / `ProductionQuantity` 投影丢弃 `producerClass`、来源、建造成本、条件、元数据、单位、角色、basis 扩展、权重、概率、互斥组和可选性。`buildCost` 虽与运行输入分离，但在 L2 投影中消失。
4. `computeProductionDemand` 只有单目标树形展开，没有双厂共享上游聚合；`power:electricity` 和 `heat:heat` 被折叠成普通 `unknown`；钻头/泵没有类型化采集边和地点/覆盖条件。
5. `capabilities.source` 能说明本次完整响应使用 `tmi-3.3` 或 `vanilla-v8`，但该来源没有传到 CMP；`tmiRecipeCount` 目前被 `KnowledgeHandlers` 丢弃。

**设计结论：** 新联机复现发现 TMI 报告可用但煤/石墨知识链为空，是进入 M1 前的高优先级阻断项。它与字段对齐调研合并成 `KNW-03-01` 前置修缮卡；完整根因定位尚待只读回传，最终写集届时收窄/修订。该卡须让已知基础链路获得可信 TMI 数据，或将整个不可用 TMI provider 降级为 Vanilla；不做逐配方混源。`CMP-04-01` 随后只锁定 L2 内部 TS 合同；`CMP-04-02` 再做独立投影和多目标求解。`mcp-server/src/index.ts` 不属于 M1 写集；M1 不依赖公开工具 schema 改造。

### 2.2 OBS：没有合规的精确逐次产出或入核钩子

Mindustry v8 build 160.9 的只读字节码核对确认：

- 没有可由当前 Bridge 合法监听的工厂逐次产出或核心逐次入核事件，也没有公开的建筑级精确产量计数器。
- `Building.produced()` 只更新受战役、默认队、服务器端条件限制的 SectorInfo 聚合；其 `rawProduction` 是窗口平滑均值，不能说明物品最终送达或进入核心。
- `CoreBuild.handleItem` 会混合传送带、工厂、玩家等来源；核心满仓可焚烧物品；`handleStack` 与拆建返料走不同路径。`GameStats.coreItemCount` 也不是净入核量。
- `ItemModule` 流量 API 由 UI 选中建筑驱动，不能作 headless 后台全图统计源。

因此 OBS 卡采用这条推荐范围：

- `measuredOutput` 保持 `available=false, values=null`，保留 smoke-test 现有断言。
- 保留并清楚标注 `inventoryNetDelta`：它是所有核心物品首尾净变化，包含生产、消耗、运输、转移与核心变化，不是产量。
- 允许评估新增独立字段 `nativeProductionWindowMean`，来源限定为战役默认队的 `SectorInfo.rawProduction` 窗口均值，必须写清 `scope=campaign_default_team`、窗口/单位/来源与 client/headless 不可用原因；不得塞进 `measuredOutput`。先完成隔离实机核验，若均值窗口语义不可靠则不增加此字段。
- 禁止以 UI flow、进度差、库存净差或估算速率填补 `measuredOutput`。字节码注入、Mixin 或替换游戏建筑实现属于另一张高风险卡，须人类单独亲决，不纳入本提案。

## 3. 候选卡号与依赖 DAG

以下按现有 11 个 TaskSet 的下一顺位命名；全部是提案，不写入 `dispatch/*.json`。L2 标签保留为计划内的语义编号，真正 TaskCard ID 使用分片规则。

| 计划标签 | 提案 TaskCard | 分片 / 包 | 交付重点 | 依赖 |
|---|---|---|---|---|
| KNW 前置 | `KNW-03-01` | KNW / `KNW-03` | 修复 TMI 可用但煤/石墨链为空，并补齐 Recipe/Quantity 的可证实字段 | `KNW-02-03`（已 DONE） |
| L2-00 | `CMP-04-01` | CMP / `CMP-04` | L2 内部目标、知识投影、快照、结果与失败状态合同 | `KNW-03-01` |
| L2-01 | `BRG-02-01` | BRG / `BRG-02` | 一致只读快照、内部格网求值 RPC、会话指纹和虚拟占位边界 | `CMP-04-01` |
| L2-02 | `CMP-04-02` | CMP / `CMP-04` | 多目标生产网络、共享上游、速率/单位投影、最小共享纯函数 | `CMP-04-01` |
| L2-03 | `CMP-04-03` | CMP / `CMP-04` | 矿簇/厂址候选、端口与预留空间、合法 placement 组合 | `BRG-02-01`、`CMP-04-02`、`LOG-02-01` |
| L2-04 | `LOG-03-01` | LOG / `LOG-03` | 虚拟占位图上的多线路、有向物流和共享容量 | `BRG-02-01`、`LOG-02-01` |
| L2-05 | `CMP-04-04` | CMP / `CMP-04` | 联合有界搜索、排序、结构化失败原因、固定 fixtures 和 CLI | `CMP-04-02`、`CMP-04-03`、`LOG-03-01` |
| OBS 前置 | `OBS-02-01` | OBS / `OBS-02` | 保持 `measuredOutput` 诚实；核验并可选增加独立的原生窗口均值 | `OBS-01-03`（已 DONE）；不依赖 M1 |

`KNW-03-01` 是 M1 前置门，不计入 `L2-00`～`L2-05` 六张 CMP/BRG/LOG 主线卡；它留在现有 KNW 分片。除该明确前置外，其余 L2 主线卡按 CMP/BRG/LOG 路由，不新建分片。

```mermaid
flowchart LR
  KNW[KNW-03-01 前置修缮]
  CON[CMP-04-01 / L2-00]
  BRG[BRG-02-01 / L2-01]
  SUP[CMP-04-02 / L2-02]
  SPA[CMP-04-03 / L2-03]
  LOG[LOG-03-01 / L2-04]
  SOL[CMP-04-04 / L2-05]
  OLD[LOG-02-01 已在途]
  OBS[OBS-02-01 并行]
  KNW --> CON
  CON --> BRG
  CON --> SUP
  BRG --> SPA
  SUP --> SPA
  BRG --> LOG
  OLD --> SPA
  OLD --> LOG
  SUP --> SOL
  SPA --> SOL
  LOG --> SOL
  OBS
```

`L2-03` 和 `L2-04` 明确依赖 `LOG-02-01` 完成：先拿合入后的梳状矿道/回执契约刷新基线，再做写集冲突与 API 复核。`L2-05` 汇总集成依赖二者完成。OBS 卡可与 M1 并行，且不触碰 `build.gradle.kts`，避免与在途 LOG 卡写集相撞。

## 4. 各卡候选 ExactWriteSet 与验收

下列文件集是供 BQ/Act 2 收敛的路径级候选，不是门 2 锁定值。若实现前发现必须增加文件，须在 Gate2 前更新计划与哈希；门 2 后不得自行扩写集。

### `KNW-03-01`：L2 前置知识链路修缮

**职责：** 同时覆盖新复现的 TMI 空配方阻断与调研 A 的字段缺口。对 graphite/coal 等已知可生产/可采资源，TMI provider 若声明可用，就必须返回可信链；若无法满足 provider 完整性，则降级整套 TMI provider 到 Vanilla，并设置非空 degraded reason。不得按单条资源从 Vanilla 补齐 TMI。

**候选 ExactWriteSet：**

- Existing/update `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`
- Existing/update `bridge-mod/src/main/java/mindustrymcp/knowledge/VanillaKnowledgeProvider.java`
- Existing/update `bridge-mod/src/main/java/mindustrymcp/knowledge/TmiKnowledgeProvider.java`
- Existing/update `bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java`
- Existing/update `scripts/verify-knowledge-contract.mjs`

`ResourceClassifier.java` 与实际根因路径待在途只读根因定位返回后收窄；若查明还需其他文件，须在 Gate2 前更新候选写集。本次联机复现是高优先级回归例，不允许在主因未确认时把修复写成仅针对 graphite/coal 的特例。

**验收：**

- 重放 TMI 3.3 的 graphite / coal、kind=item、planet=all|serpulo|erekir 查询；逐项先用对应星球和版本的权威数据确定预期。应有结果的查询不得在报告 TMI 正常可用时错误返回空链；权威数据确认无适用配方时允许有来源说明的合法空结果。
- 对应当有结果的查询，要么由 TMI 提供正确的生产者、用途或图中相关数据，要么整体切换到 Vanilla 并解释 degraded reason；不可按资源逐项混用来源。不同资源的生产者与用途不要求全部非空。
- `Recipe` 输出保留 producer kind/class、source、时间值与 unit/basis、独立 buildCost、运行 inputs、条件、status、可选/概率/互斥语义。
- `getCraftTime()` 单位先有 API/字节码/fixture 证据；不确定则返回 unknown，不换算为秒。
- TMI 能读取的条件/输出模式/概率/互斥/optional 字段原样保留；未知时不默认为 `verified`、`CO_PRODUCT` 或必需输入。
- Vanilla 时间字段不混用；采集来源有机读 kind，未知矿格覆盖、地点或液冷加速条件不报可行产率。
- `capabilities.source` 与完整 fallback 结果在测试和 contract verifier 中可见。

### `CMP-04-01` / L2-00：L2 内部数据合同

**职责：** 锁定 L3 目标、L1 快照、KNW 投影、solver 结果、状态和失败原因的内部 TypeScript 合同。此卡不再修改 Java provider，也不注册新的公共 MCP 工具。

**候选 ExactWriteSet：**

- New/create `mcp-server/src/planning/contracts.ts`
- New/create `mcp-server/test/planningContracts.test.mjs`

**验收：**

- 合同明确携带 `schemaVersion`、provider source、world/session/tick/fingerprint、目标/评价准则、约束、搜索预算、候选指标、预测口径和失败证据。
- 状态区分 `FEASIBLE`、`PARTIAL`、`INFEASIBLE`、`UNKNOWN`、`TIMEOUT`、`STALE`；未知或截断不冒充不可行证明。
- 纯求解器不得接收 LLM、写世界 RPC 或隐式读取全局游戏状态。
- 仅内部模块与 CLI 使用，不改 `mcp-server/src/index.ts`、公开工具或 tool profile。

### `BRG-02-01` / L2-01：一致快照与内部格网桥接

MindustryMcpPlugin.java 仅新增内部 handler 注册，不注册公开 MCP 工具；按最新基线保留既有注册与历史行为。

**职责：** 通过一个内部 Bridge handler 提供一致只读快照，并以同一版本化边界复用现有 `evaluateGrid`、`analyzeGrid` 和 `BlueprintPreflight.checkPlacements`。它不是 MCP 工具，不修改 `index.ts`。

**候选 ExactWriteSet：**

- New/create `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- Existing/update `bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`
- New/create `bridge-mod/src/test/java/mindustrymcp/PlanningHandlersSelfCheck.java`
- New/create `mcp-server/src/planning/bridgePlanningClient.ts`
- New/create `mcp-server/test/bridgePlanningClient.test.mjs`
- New/create `scripts/verify-l2-planning-bridge.mjs`

**验收：**

- 世界对象只在 `BridgeDispatcher` 调度的 Arc 主线程投影；对外响应只含不可变 DTO，不泄漏 live `Building`/`Tile` 引用。
- 快照包含一致的 `worldSessionId/tick/sectorId`、有限区域网格、占地/旋转/配置、矿格与必要资源事实；以明确字段集建立指纹。
- 跨会话、玩家改地/改建筑或指纹变化会返回 `STALE` 或要求重取；读取不会改变游戏世界。
- 求解器的临时占位只存在 TS/纯数据结构；格网查询调用已有纯数据入口而不调用会隐式放置的宏。
- 调用仅由 M1 内部 client/CLI 使用；不改 MCP 公开工具、tool profiles、`mcp-server/src/index.ts`。

### `CMP-04-02` / L2-02：多目标生产网络与速率适配

**职责：** 以 L2-00 的 Recipe JSON 为单一输入契约，扩展 CMP 为多目标需求、共享上游汇总和明确效用约束；抽出一份容量速率纯函数供两个 npm 包使用。

**历史兼容（B2）：** 本卡 mcp-server/package.json 与 DONE 的 BRG-01-03 存在历史写集重叠。仅增量添加必要的本地依赖及构建接线，不引入 workspace，不删除或回退已有导出、脚本与依赖；如必须修改现有脚本，门 2 前说明差异并证明兼容。

**共享实现建议：** 新建极小的本地 `planning-core` 包，通过 `file:` 依赖共享纯 `RateSpec`/单位归一函数；不建 npm workspace，不加第三方依赖。两个现有包的 build/test 前置步骤编译该内部包。若这个路径无法满足锁文件与干净克隆构建要求，BQ 必须在 Gate2 前选另一种可复现方案，不能改为复制公式。

**候选 ExactWriteSet：**

- Existing/update `mcp-server/src/cmp/productionDemand.ts`
- Existing/update `mcp-server/test/productionDemand.test.mjs`
- New/create `mcp-server/src/planning/knowledgeProjection.ts`
- New/create `mcp-server/test/knowledgeProjection.test.mjs`
- Existing/update `agent-runner/src/capacityPlanner.ts`（原导出保持兼容）
- Existing/update `agent-runner/tests/capacityPlanner.test.mjs`
- Existing/update `mcp-server/package.json`
- Existing/update `mcp-server/package-lock.json`
- Existing/update `agent-runner/package.json`
- Existing/update `agent-runner/package-lock.json`
- New/create `planning-core/package.json`
- New/create `planning-core/package-lock.json`
- New/create `planning-core/tsconfig.json`
- New/create `planning-core/src/index.ts`
- New/create `planning-core/src/rateSpec.ts`
- New/create `planning-core/test/rateSpec.test.mjs`

**验收：**

- `ProductionQuantity` 保留或规范化 type/id/value/unit/basis/role/optional/outputMode/weight/probability/exclusiveGroup/conditions；建造成本仍与运行 inputs 分开。
- `ProductionRecipe` 保留来源、producer kind/class、条件、建造成本和工艺时间证据。多个 source 混入时可检测并拒绝静默混源。
- 新增多目标输入与按资源聚合后的总需求/共享上游结构；同一上游不按分支重复算厂数或需求。
- 规则限定为有证据的数据：确定的物品/液体配方可折算；电力/热量作为显式效用需求或阻塞条件，不折叠为普通物品。未知、循环、条件、截断各有稳定状态与原因。
- `capacityPlanner.ts` 原导出形状兼容；共享纯函数只有一份实现；新克隆可按文档命令构建，不要求 workspace 或未构建跨包 `dist`。

### `CMP-04-03` / L2-03：矿簇与厂址候选

**职责：** 把 DrillLayoutEvaluator 候选、建筑 footprint/占地、目的端口和上游供给需求组合成可回溯的有限候选；空间评分按可达有效产出与约束，不把覆盖率当唯一目标。

**候选 ExactWriteSet：**

- New/create `mcp-server/src/planning/spatialCandidates.ts`
- New/create `mcp-server/test/planningSpatialCandidates.test.mjs`

依赖 BRG 内部格网接口；复用现有 Java `evaluateGrid` 与 `BlueprintPreflight`。如果 Gate2 前证明这两个入口缺少必需的只读字段，必须将所需 Java 文件加入精确写集并重新做冲突检查；不得暗中复制 Java footprint/坐标规则。

**验收：**

- 规则、非规则、狭窄矿簇与已有占地 fixture 均返回可回溯候选；小例可与枚举 oracle 对照。
- 候选满足 block footprint、旋转、矿种/等级/覆盖、出料口、预留空间与预算约束；缺少地形/矿格证据时不能报 `FEASIBLE`。
- 候选的可运输/可入核量与矿格覆盖率分开；现有建筑与保护区域不得被虚拟放置覆盖。
- 仅输出候选和失败原因，不建造、不配置、不启动工程。

### `LOG-03-01` / L2-04：有向多线路候选

**职责：** 在虚拟图上迭代复用 `LogisticsRouteAnalyzer.analyzeGrid`，每条路径加入占位与共享容量后再搜索下一条；路径方向、桥接端点、分流/汇流与物料类型必须成为状态，不只算坐标最短路。

**候选 ExactWriteSet：**

- New/create `mcp-server/src/planning/logisticsCandidates.ts`
- New/create `mcp-server/test/planningLogisticsCandidates.test.mjs`

不修改 `SmartPlannerHandlers.java`、`mcp-server/src/index.ts` 或公开工具文档；优先只在新 planning 模块里组合现有 Java 纯格网入口。若必须修改 Java `LogisticsRouteAnalyzer.java`，须在 Gate2 前明确新增文件、证明现有 `analyzeGrid` 不足，并更新本卡写集。

**验收：**

- 多原料/多工厂路由 fixture 覆盖反向传送带、端口不通、桥道错误、混料/交叉、共用瓶颈和回溯替代路线。
- 任何输出路径边都符合有向传输；流量不超已知容量；对容量未知处显式降级或阻塞。
- 后续线路失败可回撤虚拟路径并重排；不改实际地图。
- 只复用 LOG-02-01 合入后的梳状走廊与回执边界，不覆盖它的文件。

### `CMP-04-04` / L2-05：联合求解、fixtures 与 CLI

**职责：** 串联生产网络、空间、物流、供电/预算检查，按输入目标与明确的词典序目标选择有限搜索结果；不把候选第一名宣称为全局最优。

**候选 ExactWriteSet：**

- New/create `mcp-server/src/planning/solver.ts`
- New/create `mcp-server/src/planning/cli.ts`
- New/create `mcp-server/test/planningSolver.test.mjs`
- New/create `mcp-server/test/fixtures/l2-m1/01-copper-mine-to-core.json`
- New/create `mcp-server/test/fixtures/l2-m1/02-graphite-press.json`
- New/create `mcp-server/test/fixtures/l2-m1/03-silicon-smelter.json`
- New/create `mcp-server/test/fixtures/l2-m1/04-metaglass-shared-upstream.json`
- New/create `scripts/run-l2-planner.mjs`

**验收：**

- 四个场景走同一 `KnowledgeProvider → ProductionDependencyGraph / computeProductionDemand → L2 solver` 链路；fixture 只给输入世界、配方数据与目标，不出现按产物分支的 solver 代码。
- 每个结果含目标、约束、source、候选排序指标、预测/未知标记、搜索预算、失败原因和 snapshot 绑定；没有目标或评价规则时返回结构化错误。
- 有界搜索固定排序可复现；小例与精确 oracle 一致；超时/上限结果标为 `TIMEOUT`/`UNKNOWN`/`PARTIAL`，不冒称最优。
- CLI 使用固定 JSON 输入，无 LLM、无游戏写入；M1 不增加 MCP 公共工具。

### `OBS-02-01`：真实产出与核心净变化的安全补充口径

**B4 透传方案：** 仅修改 Tracker，由验证脚本回读 ProductionStatsHandlers 原样返回的 readWindow 响应 JSON；处理器不在候选写集。端到端回读尚未执行，若必须修改处理器，先更新提案并由项目所有者在门 2 亲决。

**职责：** 做出并验证低风险统计补充；不以库存净差、`progress`、理论/效率估算或 UI flow 伪造 `measuredOutput`。

**候选 ExactWriteSet：**

- Existing/update `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
- New/create `bridge-mod/src/test/java/mindustrymcp/ProductionStatsTrackerSelfCheck.java`
- Existing/update `scripts/smoke-test.mjs`
- New/create `scripts/verify-production-stats.mjs`

**验收：**

- 三个 `readWindow()` 返回分支都继续提供 `measuredOutput.available=false` 与空值/原因；测试确认不把任何估算写入此字段。
- `inventoryNetDelta` 保持核心库存首尾净变化口径和明确说明，不称为实际入核产量。
- 若隔离实机验证通过，可新增独立 `nativeProductionWindowMean`：仅战役默认队、服务器权威采样能提供时可用；清晰标出 native campaign aggregate/window mean、实际秒窗口、单位、来源和限制。普通地图、`sector == null`、client 无权更新时返回 unavailable。
- 调研 10 项验证清单中至少确认：`SectorInfo.update()` 的节拍/暂停语义、mean 窗口单位、headless/client 可用范围、`produced()` 与入核差异、采样开销。不能证明时只保留字段不可用，不发布均值。
- Mixin/字节码注入/替换 Mindustry 类不进入本卡，不在 Java 桥接层绕过官方 API。

## 5. M1 与 OBS 验收矩阵

| 范畴 | 用例/证据 | 通过条件 | 失败时结果 |
|---|---|---|---|
| 知识来源 | 客户端 TMI 3.3、TMI 缺失/版本错/反射失败、无头 Vanilla | provider source 明确；全量 fallback；不逐配方混源 | 条件/字段不足时返回 unknown，不能默认为 verified |
| 速率与单位 | perCraft/perSecond、有效 craft time、液体、电力、热量、矿采、概率/互斥输出 | 仅支持的语义按规范归一；buildCost 与 inputs 分离 | unsupported/unknown 原因可定位，不伪造 rate |
| 共享上游 | 两个工厂共享煤/沙等资源 | 需求聚合一次，工厂数量与总量满足合计目标 | 有界组合超限显式 truncated/timeout |
| 空间 | 规则/不规则/狭窄矿簇、占地与保护区 | 合法 footprint、矿格和端口；小例 oracle 一致 | 返回结构化阻塞原因 |
| 物流 | 多线、方向、桥、容量、堵点与共享边 | 每条有向边合法、容量不超、失败可回溯 | `INFEASIBLE` 仅用于明确定义/穷尽有界域；否则 UNKNOWN |
| 联合求解 | 4 个递进 fixture，固定 JSON 输入 | 相同输入、相同固定搜索预算得到稳定候选；各 fixture 目标与约束被满足或明确解释不可行 | 不宣称大实例全局最优；超时标记状态 |
| 世界/执行边界 | 调用规划与 CLI、快照过期、会话切换 | 无任何游戏写操作；旧快照拒绝；无授权操作入口 | `STALE` 或结构化错误 |
| 工具隔离 | 对比 Gate2 ExactWriteSet | 不变更 tool profiles、83 工具列表和公开 MCP index | 发现需要公开工具即拆出后续卡，不纳入 M1 |
| OBS | 实测输出、入核差额、窗口均值 | `measuredOutput` 诚实 unavailable；可选原生均值与净变化名称/范围分离 | 无精确证据不填 measuredOutput；禁止用 client UI flow |

性能门槛先记录可复现 P50/P95、主线程采样耗时、内存与候选数；`3s` 只作待量测的起始预算，不作为无实测依据的承诺。M2 的稳定产能/实战达标阈值留待隔离运行和 OBS 数据收集后锁定。

## 6. task_dispatch JSON 提案（包级 delta）

OBS 候选 JSON 保持 Tracker 路径，不含 ProductionStatsHandlers；采用正文 B4 透传方案，JSON 回读实证仍 OPEN。

以下对象用于将来在对应分片追加 package；它们是 DRAFT 卡提案，不是完整分片 JSON，也不是可执行派发记录。正式写入前，派发主控须刷新基线、确认所有 `ExactWriteSet`、补全 Act 2/Gate2 锚点，并由主控串行运行 `task_dispatch.py`。

公共字段规则：各包 `subsetId` 暂为 `null`，`planDoc`/卡 `from` 均指本提案；`reviewDoc`、`owner`、`startedAt`、`evidence`、`blocker` 暂为 `null`；`gateStatus="DRAFT"`、`gate2=null`、卡 `state="OPEN"`。

```json
[
  {
    "setId": "KNW",
    "package": {
      "pkgId": "KNW-03",
      "subsetId": null,
      "planDoc": "docs/plans/draft/l2-m1-task-cards-draft.md",
      "reviewDoc": null,
      "goal": "L2 前置知识链路修缮：TMI 空链回归与 Recipe/Quantity 语义保真",
      "gateStatus": "DRAFT",
      "gate2": null,
      "cards": [
        {
          "cardId": "KNW-03-01",
          "title": "L2 知识配方时间与不确定性语义保真（空链修复已合入）",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "KNW-02-03"
          ],
          "exactWriteSet": [
            {
              "mode": "Existing",
              "ref": "bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "bridge-mod/src/main/java/mindustrymcp/knowledge/VanillaKnowledgeProvider.java",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "bridge-mod/src/main/java/mindustrymcp/knowledge/TmiKnowledgeProvider.java",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "scripts/verify-knowledge-contract.mjs",
              "result": "update"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        }
      ]
    }
  },
  {
    "setId": "BRG",
    "package": {
      "pkgId": "BRG-02",
      "subsetId": null,
      "planDoc": "docs/plans/draft/l2-m1-task-cards-draft.md",
      "reviewDoc": null,
      "goal": "L2 一致快照和内部格网桥接",
      "gateStatus": "DRAFT",
      "gate2": null,
      "cards": [
        {
          "cardId": "BRG-02-01",
          "title": "L2 一致快照与格网求值内部桥接（只读）",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "CMP-04-01"
          ],
          "exactWriteSet": [
            {
              "mode": "New",
              "ref": "bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java",
              "result": "create"
            },
            {
              "mode": "Existing",
              "ref": "bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java",
              "result": "update"
            },
            {
              "mode": "New",
              "ref": "bridge-mod/src/test/java/mindustrymcp/PlanningHandlersSelfCheck.java",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/src/planning/bridgePlanningClient.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/bridgePlanningClient.test.mjs",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "scripts/verify-l2-planning-bridge.mjs",
              "result": "create"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        }
      ]
    }
  },
  {
    "setId": "CMP",
    "package": {
      "pkgId": "CMP-04",
      "subsetId": null,
      "planDoc": "docs/plans/draft/l2-m1-task-cards-draft.md",
      "reviewDoc": null,
      "goal": "L2 M1 生产需求、空间与联合求解",
      "gateStatus": "DRAFT",
      "gate2": null,
      "cards": [
        {
          "cardId": "CMP-04-01",
          "title": "L2 内部数据合同（目标、快照、知识投影、结果状态）",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "KNW-03-01"
          ],
          "exactWriteSet": [
            {
              "mode": "New",
              "ref": "mcp-server/src/planning/contracts.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/planningContracts.test.mjs",
              "result": "create"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        },
        {
          "cardId": "CMP-04-02",
          "title": "多目标生产网络与统一速率适配",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "CMP-04-01"
          ],
          "exactWriteSet": [
            {
              "mode": "Existing",
              "ref": "mcp-server/src/cmp/productionDemand.ts",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "mcp-server/test/productionDemand.test.mjs",
              "result": "update"
            },
            {
              "mode": "New",
              "ref": "mcp-server/src/planning/knowledgeProjection.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/knowledgeProjection.test.mjs",
              "result": "create"
            },
            {
              "mode": "Existing",
              "ref": "agent-runner/src/capacityPlanner.ts",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "agent-runner/tests/capacityPlanner.test.mjs",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "mcp-server/package.json",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "mcp-server/package-lock.json",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "agent-runner/package.json",
              "result": "update"
            },
            {
              "mode": "Existing",
              "ref": "agent-runner/package-lock.json",
              "result": "update"
            },
            {
              "mode": "New",
              "ref": "planning-core/package.json",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "planning-core/package-lock.json",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "planning-core/tsconfig.json",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "planning-core/src/index.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "planning-core/src/rateSpec.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "planning-core/test/rateSpec.test.mjs",
              "result": "create"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        },
        {
          "cardId": "CMP-04-03",
          "title": "矿簇与厂址候选组合",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "BRG-02-01",
            "CMP-04-02",
            "LOG-02-01"
          ],
          "exactWriteSet": [
            {
              "mode": "New",
              "ref": "mcp-server/src/planning/spatialCandidates.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/planningSpatialCandidates.test.mjs",
              "result": "create"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        },
        {
          "cardId": "CMP-04-04",
          "title": "L2 联合有界求解器、fixtures 与 CLI",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "CMP-04-02",
            "CMP-04-03",
            "LOG-03-01"
          ],
          "exactWriteSet": [
            {
              "mode": "New",
              "ref": "mcp-server/src/planning/solver.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/src/planning/cli.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/planningSolver.test.mjs",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/fixtures/l2-m1/01-copper-mine-to-core.json",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/fixtures/l2-m1/02-graphite-press.json",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/fixtures/l2-m1/03-silicon-smelter.json",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/fixtures/l2-m1/04-metaglass-shared-upstream.json",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "scripts/run-l2-planner.mjs",
              "result": "create"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        }
      ]
    }
  },
  {
    "setId": "LOG",
    "package": {
      "pkgId": "LOG-03",
      "subsetId": null,
      "planDoc": "docs/plans/draft/l2-m1-task-cards-draft.md",
      "reviewDoc": null,
      "goal": "L2 内部多线路有向路由候选",
      "gateStatus": "DRAFT",
      "gate2": null,
      "cards": [
        {
          "cardId": "LOG-03-01",
          "title": "虚拟占位图上的多线路有向物流候选",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "BRG-02-01",
            "LOG-02-01"
          ],
          "exactWriteSet": [
            {
              "mode": "New",
              "ref": "mcp-server/src/planning/logisticsCandidates.ts",
              "result": "create"
            },
            {
              "mode": "New",
              "ref": "mcp-server/test/planningLogisticsCandidates.test.mjs",
              "result": "create"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        }
      ]
    }
  },
  {
    "setId": "OBS",
    "package": {
      "pkgId": "OBS-02",
      "subsetId": null,
      "planDoc": "docs/plans/draft/l2-m1-task-cards-draft.md",
      "reviewDoc": null,
      "goal": "为后续扩产验收建立诚实的生产观测口径",
      "gateStatus": "DRAFT",
      "gate2": null,
      "cards": [
        {
          "cardId": "OBS-02-01",
          "title": "生产观测补充口径（measuredOutput 保持诚实不可用）",
          "state": "OPEN",
          "from": "docs/plans/draft/l2-m1-task-cards-draft.md",
          "dependsOn": [
            "OBS-01-03"
          ],
          "exactWriteSet": [
            {
              "mode": "Existing",
              "ref": "bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java",
              "result": "update"
            },
            {
              "mode": "New",
              "ref": "bridge-mod/src/test/java/mindustrymcp/ProductionStatsTrackerSelfCheck.java",
              "result": "create"
            },
            {
              "mode": "Existing",
              "ref": "scripts/smoke-test.mjs",
              "result": "update"
            },
            {
              "mode": "New",
              "ref": "scripts/verify-production-stats.mjs",
              "result": "create"
            }
          ],
          "owner": null,
          "startedAt": null,
          "evidence": null,
          "blocker": null
        }
      ]
    }
  }
]
```

## 7. Act 1 AQ 收敛与 Gate1/BQ 锁定项

### 7.1 AQ 边界

以下 SRS 边界已由项目所有者确认，本提案不重复发问：工业规划 M1；三层职责；4 个递进 fixture；同一 KnowledgeProvider/依赖图/统一 solver；M1 无模型、无世界写入；M1/M2 基准和隔离实测前不扩展公开工具；跨包只抽最小纯函数；`projectStateMachine.ts` 留在规划内核外。OBS 的精确 `measuredOutput` 目前不可从官方 v8 API 证实，因此默认保持 unavailable。

### 7.2 AQ 已确认的需求取舍

1. **优化准则（2026-12-29 项目所有者选择 A）：** M1 实现输入明确选择的 `meet_target_min_cost`、`max_output_under_budget`、`meet_deadline` 等有限模式；不提供隐含权重或默认战略取舍。每个 fixture 必须带目标、硬约束与准则。
2. **OBS 附加值（2026-12-29 项目所有者选择 A）：** 保持精确实测不可用，允许独立的 `nativeProductionWindowMean` 作为后续扩产参考，但只在隔离验证充分时输出；该字段不代表逐次产出或核心净入库。无法证明时卡只强化现有不可用和净变化语义。
3. 稳定产能百分比、性能 P95 等实测门槛不在缺数据时拍值；由 M1 fixtures 和 M2 隔离基准先建立分布，再单独锁定数字。

**BQ 已确认：期限口径（2026-12-29 项目所有者选择 A）。** 调用方提供生产开始时间或准备耗时；仅计算有证据支持的生产、物流等耗时，准备耗时由调用方承担估计。结果明确假设及覆盖范围；缺少可信时间依据时返回 UNKNOWN，不保证实际达成。

**BQ 已确认：资源成本比较（2026-12-29 项目所有者选择 A）。** 调用方明确列出资源成本指标及优先级，依次比较，后续指标仅用于打破前项平局；不隐含资源汇率或权重。缺少必要排序或不可比较的证据时返回结构化输入错误或 UNKNOWN，具体状态与单位须在合同中锁定。

### 7.3 BQ 设计锁定项

1. **TMI 时间证据：** `getCraftTime()` 的单位与语义须在实现前以确证资料锁定；无法确证的记录不得转换为秒。
2. **不完整 TMI 字段：** 没有 status/condition/probability 等直接证据时，按显式 unknown/conditional 处理；不做逐配方 Vanilla 补齐。
3. **共享包构建：** 复核 `planning-core` 本地 `file:` 包与干净安装、lockfile、build 顺序；若不可复现，换成等价且不复制公式的最小方案后再锁写集。
4. **M1 支持域：** 缺少地形/覆盖/效用条件的数据不得进入可行解；概率、热量、普通泵和液冷加速只能在量纲与条件得到证实时覆盖。
5. **OBS 输出：** `SectorInfo.rawProduction` 的窗口单位/时序和 client/headless 可用边界必须由隔离实机确认；不确认就不增加窗口均值字段。
6. **写集基线：** `LOG-02-01` 合入后更新主草案基线 SHA；重新检查 API 变化和冲突，特别是 `L2-03`/`L2-04`。Act 2 与门 2 的 task_dispatch/ExactWriteSet 登记由派发主控串行完成。

### 7.4 BQ 验证入口和回滚草案（待审定，未执行）

| 候选卡 | 验证入口与证据 | 回滚边界 |
|---|---|---|
| KNW-03-01 | gradle -p bridge-mod --offline check jar；构建 MCP 后运行 node scripts/verify-knowledge-contract.mjs；真实 TMI 3.3 客户端与 fallback 隔离复现 | 独立工作树撤销本卡变更；已集成时由主控针对本卡提交制定回退，不覆盖并行改动 |
| CMP-04-01 | MCP 内运行 npm run typecheck、npm run build、npm test，覆盖合同正反例 | 按提交回退，先停用依赖该合同的后续卡 |
| BRG-02-01 | Java check jar、MCP 构建和测试；新增验证脚本、隔离会话与快照实测入口在 BQ 固定 | 先停用内部调用，按提交逆序回退；不清理共享 runtime 或用户数据 |
| CMP-04-02 | 两个 npm 包分别运行 npm run build、npm test，MCP 另运行 npm run typecheck；隔离干净检出核验共享包安装和构建顺序 | 先停用后续依赖，再回退本卡代码、依赖与锁文件，保留并行改动 |
| CMP-04-03、LOG-03-01 | MCP 构建与测试；分别覆盖候选 fixture、负例和小例 oracle，验证 LOG 合入后的 API | 依赖者先处理，按提交逆序回退；不改写在途 LOG 成果 |
| CMP-04-04 | MCP 构建与测试；CLI 验证四个 fixture、确定性与预算耗尽负例 | 先停用 CLI 与求解入口，再按本卡提交回退 |
| OBS-02-01 | Java check jar、新增验证脚本、隔离 node scripts/smoke-test.mjs；另记录战役服务端与客户端窗口口径实机证据 | 若新增字段，先停用消费端，再按提交回退；保留既有实测不可用与库存净变化口径 |

现有 check 包含不加载外部 TMI JAR 的 tmiSelfCheck，不能代替真实 TMI 客户端验证。新增脚本与 CLI 目前尚不存在，其参数、前提与预期退出码须在门 2 前明确。游戏验证使用隔离环境，失败、跳过与环境不可用如实报告。此处只描述回滚原则，实际 Git 操作须另有授权并先核对工作树。
## 8. 独立待办候选

联机聊天等待/唤醒需求与 5 项联机缺陷均不属于 L2 M1，也不进入上述 DAG。聊天等待候选见 [`brg-chat-wait-wakeup-candidate.md`](brg-chat-wait-wakeup-candidate.md)，问题 #2–#6 见 [`coop-client-bugs-candidates.md`](coop-client-bugs-candidates.md)。MCP `wait_for_chat` 与“回合结束后唤醒会话”分开评估；后者不假设 MCP 工具可以唤醒已结束 turn。公开工具新增候选须等 `LOG-02-01` 合入后再开始，因为 `mcp-server/src/index.ts` 与 `docs/reference/mcp-tools.md` 均在其写集中，并要同步 tool profiles、83 工具基线和 Runner 测试。



## 项目所有者实测与合入门禁

新功能的自动化测试、构建和隔离脚本仅为提测前提，不构成合入 main 或核销 DONE 的许可。开发自测后保留独立任务分支/worktree，提交可执行的项目所有者实测步骤、环境、预期结果与证据记录。必须由项目所有者本人实测通过并明确放行，派发主控才可合入 main 和核销 DONE；不得以代理测试代签。

**BQ 已确认（2026-12-29 项目所有者选择 A）：** 每张内部卡提供独立可执行演示、输入输出说明和验收步骤，由项目所有者亲自运行并明确放行；涉及游戏交互的卡另提供隔离游戏实测步骤。按现有逐卡依赖推进，不得将未实测卡提前合入 main。具体演示命令、输入、预期输出和证据记录方式须在门 2 前锁定；现阶段仅为草案。


候选演示覆盖：KNW 使用真实 TMI 客户端与回退对照；L2-00 检查合法和非法合同输入；L2-01 对照隔离世界快照与过期结果；L2-02 显示共享上游汇总和资源排序；L2-03/L2-04 显示候选与阻塞原因；L2-05 运行四个 fixture 并检查输出；OBS 展示不可用、净变化及可验证时的独立窗口均值。各演示必须给出可操作步骤与判定，不以自动化通过替代本人实测。


## 门 1 草案方向与范围签核记录

2026-12-29，项目所有者明确选择通过门 1，认可 L2 M1、KNW 前置和并行 OBS 草案方向与范围，授权派发主控协调 Act 2 独立只读评审。TMI 空链根因、LOG-02-01 合入后的基线和 API/写集复核、共享包干净构建方案，以及各卡实测/自动验证的具体命令仍是评审和门 2 前阻塞项。门 1 不授权实施、账本写入、Git 提交或扩大写集。各包 JSON 保持 DRAFT，gate2=null；项目所有者本人逐卡实测通过并明确放行仍是后续合入和核销条件。


## Act 2 Round 1 修订跟踪（REVISE，待原评审方复核）

B1：共享包建议构建 dist 和声明文件，通过包入口导入；file 依赖及干净检出 npm ci、构建和测试仍须实测。不能断言所有跨包导入必然触发 TS6059，实际取决于导入路径。

B2：CMP-04-02 的 package.json 与历史 DONE 卡重叠须在新基线上审查增量和兼容性；这不等于当前 ACTIVE 冲突。

B3：各卡本人实测命令、输入、输出、退出码和证据位置仍未锁定；新脚本尚不存在，必须在门 2 前补齐，不得虚构执行结果。

B4：ProductionStatsHandlers.java:32 直接返回 tracker 的 readWindow；建议沿已有返回值透传，必须以 JSON 回读实证。若须修改处理器，先更新写集并经门 2 人类签核。

B5：TMI provider 负责稳定资源类型映射及空快照降级；KnowledgeHandlers 保留诊断计数；ResourceClassifier 核实钻采分类；Recipe 与 Vanilla provider 核实时间语义；ProductionDependencyGraph 的修改必要性尚未证实，门 2 前收窄；现有测试与验证脚本覆盖回归。graphite/coal 各星球逐一依权威数据断言，合法空结果允许；真实 TMI 客户端验证仍待执行。

B6：门 2 前关闭清单：主控记录 LOG-02-01 本人实测放行、合入及新 SHA；规划方复核相关 API 和 KNW 写集；设计方提供共享包干净构建证据；各卡提供可执行本人演示及退出码；主控在新基线运行 python -B tools/data/task_dispatch.py --check --ready --conflicts 并保存输出和退出码。以上当前全部 OPEN。

A1：供电或热量证据不足返回 UNKNOWN/UNSUPPORTED，已证实预算约束仍需检查。A2：Gate1 写集时间更正为 Gate2。A3：LOG 是否使用 CMP-04-02 输出待接口核定，若使用则补显式依赖。A4/A5：内部 handler 不注册公开 MCP 工具，纯合同和 CLI 不持有 Bridge 凭据或暴露执行方法，增加负例。A6/A7：混源必须拒绝；单位、basis 与各星球 fixture 须据权威数据固定。A8：现有子集名称可供候选使用，但现有 null 的合法性及归属待主控确认，不擅改 JSON。A9：快照耗时预算超限应停止后续工作并返回 UNKNOWN，不能承诺同步步骤可抢占。A10：OBS 十项清单尚须完整核对原报告并落盘，不得把现有五项当成全部完成。

## Round 1 补充：可评审的演示合同及未决证据

以下全部为 PLANNED，不代表脚本或 fixture 已存在，也不代表已运行。实施前须核定命令参数与写集；建议命令均从仓库根目录执行，使用各任务独立 worktree，游戏操作使用该任务专属隔离 runtime，禁止 Steam 存档。每项成功预期退出码 0，失败或缺失环境非零并保留 stdout/stderr、命令、版本、时间、提交 SHA、输入和本人结论；保存至任务专属 worktree 外的项目所有者指定证据目录，避免提交私有信息。失败时停止提测、保留分支，恢复隔离运行环境并重试，不回滚或清理共享数据。

| 卡 | PLANNED 命令 / 输入 | 项目所有者核对结果 |
|---|---|---|
| KNW-03-01 | node scripts/verify-knowledge-contract.mjs；另在隔离 TMI 3.3 客户端与无头服务端按石墨/煤 all、serpulo、erekir 查询 | 依据版本权威数据核对适用和合法空结果、resourceId、来源、tmiRecipeCount、整体回退原因；真实客户端结果不由自检代替 |
| CMP-04-01 | node --test mcp-server/test/planningContracts.test.mjs；合同正例和缺目标/无效单位负例 | 正例成功，负例返回约定结构化错误，不含凭据和执行入口 |
| BRG-02-01 | node scripts/verify-l2-planning-bridge.mjs；隔离地图、原快照和改变后旧快照 | 快照来源一致、旧快照 STALE、地图未被改变 |
| CMP-04-02 | node --test mcp-server/test/knowledgeProjection.test.mjs mcp-server/test/productionDemand.test.mjs；混源与共享上游 fixture | 记录来源和单位、混源拒绝、共享煤/沙需求只汇总一次 |
| CMP-04-03 | node --test mcp-server/test/planningSpatialCandidates.test.mjs；规则、狭窄和被占用矿簇 fixture | 合法候选可追溯，非法占地或未知矿格不报可行 |
| LOG-03-01 | node --test mcp-server/test/planningLogisticsCandidates.test.mjs；反向、瓶颈和断路 fixture | 有向边和容量合法，未知或不可行原因可见 |
| CMP-04-04 | node scripts/run-l2-planner.mjs <fixture>；依次输入 mcp-server/test/fixtures/l2-m1 下四个拟建 JSON | 输出目标、来源、状态、预算与候选；相同输入确定性一致；预算耗尽不冒充最优 |
| OBS-02-01 | node scripts/verify-production-stats.mjs；另在专属隔离战役服务器与客户端采样 | measuredOutput unavailable；库存净变化独立；窗口均值只有口径验证成功才可用 |

这些命令只是拟定入口；脚本的选项、JSON 断言和各卡所需 fixture 是否需要新增路径仍须在门 2 前确认，不能通过扩大已签核写集解决。

### A3/A6：数据与构建合同候选

LOG-03-01 当前仅依赖 BRG 提供的网格与合同类型，不读取 CMP-04-02 的产量输出；若后续实现需读取，须在门 2 前补依赖并复审 DAG。planning-core 构建产物和声明先生成，再由消费者安装、构建；本地 file 依赖的干净安装和 lockfile 顺序为 PENDING_CLEAN_INSTALL，不假称已验证。

混源 fixture 将 source=tmi-3.3 与 source=vanilla-v8 的配方置于同一输入，期望返回可识别的 MIXED_SOURCE 错误且不输出可行解；单源对照可通过。basis 只接受有证据的 perCraft、perSecond；每次工艺数量除以已证实的正 craftTimeSeconds 得每秒速率，perSecond 不再除；unit/type 不匹配、未知时间、未知 basis 均返回 UNKNOWN，不把未知当零。液体和物品的单位与时间基准须由源数据证实；权重、概率、互斥条件不作确定产出。

### A8：subset 依据

tools/data/task_dispatch.py:263-280 允许 subsetId 为 null；非 null 必须在所属分片 subsets 中定义。当前候选 null 合法，故不为满足建议而强行修改 JSON。若主控希望填写，可分别提议 KNW-TMI、BRG-SESSION、CMP-CALC、LOG-DIAG、OBS-RUNTIME，并在门 2 前复核分片归属。

### A10：OBS 隔离实机验证十项（均 NOT_RUN）

来源为主控转发的 OBS 只读调研报告第六节；不是本会话的实机结论：
1. DepositEvent/WithdrawEvent 在无头、单人客户端、联机客户端的触发。
2. 隔离地图 rules.sector 是否为空及产出统计的影响。
3. SectorInfo.update 节拍、暂停语义、均值窗口和单位，用已知数量对照。
4. Net.client 下 update 返回后客户端均值是否陈旧。
5. coreItemCount 对传送带、手动存入、满仓焚烧、handleStack 和拆建返料的计数。
6. 拆建返料的核心库存变化、退款倍率与绕过 handleItem 的行为。
7. GenericCrafter 子类 scaleOutput、概率及累计输出路径，dump 失败时 produced 的含义。
8. BeamDrill 的 items.add、produced 顺序与容量限制，以及 Pump 液体统计。
9. 无 UI 选中时 ItemModule 流量与 PlacementFragment 更新的关系。
10. 现有 60 tick 全阵营扫描开销与新增读取的影响，禁止额外每 tick 全图扫描。

### B5 写集的证据边界

已核对 TmiKnowledgeProvider 的 getTypeTag 读取和空快照返回、KnowledgeHandlers 的计数过滤；TMI 类型字节码与分类缺口来自独立报告。现有八个候选路径中，ProductionDependencyGraph 的修改必要性未获证明；其余文件也须以精确补丁和测试接线证明必要性。尚不能声称最终写集已定稿，尤其不得把不能运行的自检当成通过；客户端 TMI 与无头 Vanilla 双路径均须验收。候选 JSON 暂不删改，等待证据后同步正文和 JSON，门 2 才锁定。
## Round 2 更新与待证边界

B2：正文补充历史写集兼容约束；B4：正文与 JSON 前说明 Tracker 透传方案，回读证据未执行。A4：内部注册仅限 handler，保留历史行为。A1/A7/A9：预算、逐星球权威期望值与主线程耗时阈值尚无可信实测数字，门 2 前据证据确定，不得编造；供电或耗时证据不足返回 UNKNOWN/UNSUPPORTED。

根据主控转发状态，LOG-02-01 隔离提测客户端已构建部署至 runtime/client-playtest-log0201/，bridge JAR SHA256 为 64F483FBCC15CDD4A4D0DE5F53E64623DA21951D44307C243EFFC6F7A32400D2；本会话未独立核验该产物。仍待项目所有者本人门 3 实测放行后合入 main，再刷新基线 SHA 与相关 API/写集。

Round 2 回传：A2、A8、A10 的文档缺口 CLOSED；A10 实机仍 NOT_RUN。A3、A5、A6 为 DESIGN_ONLY。B1 干净安装、B3 精确 CLI JSON/退出码、B5 并行 KNW 修复回传后收窄、B6 LOG 实测合入刷新仍 OPEN。B2/B4 文本已补充，是否关闭由原评审方复核；B4 回读未执行。
## 481a66e 基线刷新与 B5 剩余范围（待评审）

2026-12-29 主仓 HEAD 481a66e 已只读核验。Bug #1 空链修复合入 f65c6c1，涉及 TmiKnowledgeProvider、KnowledgeHandlers 与 TmiKnowledgeProviderSelfCheck；Bug #7 单矿格钻采速率修正合入 481a66e。主控报告 TMI 客户端和无头回退实测通过，本会话未独立重跑，具体范围以主控原始验收证据为准。LOG-02-01 仍待本人实测放行及合入，B6 OPEN；本 SHA 不是 LOG 合入后的门 2 锚点。

KNW-03-01 不再重复实现空链修复，保留其真实客户端/无头回归。剩余候选写集收窄为：Recipe.java（结构化时间与未知语义）、TmiKnowledgeProvider.java（时间来源及不确定性）、VanillaKnowledgeProvider.java（必要的时间证据投影）、TmiKnowledgeProviderSelfCheck.java（回归）、scripts/verify-knowledge-contract.mjs（响应契约）。ProductionDependencyGraph、ResourceClassifier、KnowledgeHandlers 本轮从候选 JSON 与列表移除；如采集分类或序列化验证证明仍需改动，须在门 2 前重新提出扩写集、说明原因并获人类签核。五文件是设计候选而非实施许可；各路径必要性及工艺时间单位仍须复核。

先前各节中将 Bug #1 称为未修复、TMI 根因待回传、或 46472ca 称为当前 HEAD 的内容均为历史记录，以本节为准；其它配方保真缺口不能因为空链修复通过而视为完成。Round 3 复核需核对新的依赖、这五项候选、B1 干净安装、B3 演示合同与 B6 LOG 条件，保持 OPEN 直到证据确立。
## 7d0b054 基线及派发状态刷新

2026-12-29 只读核验 HEAD 7d0b0541542408ce3d4ae5eaff4b29592117c805，LOG-02-01 的 560f48f 已为 HEAD 祖先；项目所有者放行及自动化结果来自主控回传，本会话未重跑。当前 dispatch/LOG.json 中 LOG-02-01 仍为 ACTIVE，因此与该卡写集的整文件派发冲突仍存在。须等主控核销 DONE、运行 task_dispatch --check --ready --conflicts 并刷新基线后复核；不得仅凭合入宣称 READY。此前描述“尚未合入”为历史状态，以本节为准。
# MindustryMCP L2 规划评价标准 v1

> 类别：规范
> 阶段：现行
> 最后更新：2026-12-29
> 维护说明：指标合同、计量口径、结果结构或择优配置的版本变化时更新。
> 说明：标准
> 评审：Gemini Helium High，Round 1 REVISE，Round 2 REVISE，Round 3 APPROVED
> 核对基线：`6349cc465dcdeca14623587bfc5d35f711979929`

## 1. 范围与统计基准

L1 在一致快照上提供原生事实，L2 评价给定候选，L3 选择目标和择优配置。评价结果依次提供硬约束、绝对数值、比例和结构化诊断。首个场景为 Serpulo 单矿簇、单物料、单指定核心、机械与气动钻头干采。直连 A* 和共享主干 Dijkstra 消费同一快照、使用同一个评价器。M1 产出只读候选。

- `targetBasis=planned_new_cluster_drills`。矿簇输出、连通输出、核心输入与目标速率只归属本次新增、纳入方案的钻头。既有钻头，包括同簇既有钻头，均属于施工前基线。首期只新增和兼容复用，保护既有设施、流路与负载。
- `externalOccupancyMode=conservative_reserved_E`。对标称容量 `K` 的物理资源，为既有流量保留可证明的上界 `E`，新方案使用 `U=max(0,K−E)`。只有已确认硬配额、既有来源的保守供给上界或无外部来源的证据可支持这个保留量。某一窗口的实测货量或带上瞬时空闲只作为观察。外部占用未知或复用端口无法证明非挤占时，受影响预测为未知。
- `timeBasis=steady_state_rate`，原生标称每秒 60 游戏 tick。速率为 `item/s`，足迹面积为 tile 计数。快照绑定会话、相关区域指纹和内容版本。核心稳态场景声明持续可接收假设，并应用已知入口容量、方向和外部保留。已知满仓又无持续腾空条件时，不应用持续接收假设。
- 矿簇由指定种子格的同目标矿种四邻连通格构成。矿区分母包括该簇内因地形或钻位而无法覆盖的格。采矿事实使用原生主导矿种与可采规则。非目标主导矿、同种有效矿格跨簇且不可归因的钻位不纳入首批。
- 机械和气动钻头干采关闭可选供水加速，保留其原生矿种倍率。供水场景需要独立工况与供液证据，新增泵、管道和相关占地一起计量。

## 2. 硬约束与目标

`feasibility.status = valid | invalid | unknown`。检查队伍、解锁、可采目标、足迹、放置、方向、导向指定核心、预算和占地上限。纳入的每台钻头必须有合法有向出路。违规项保存原因码、设施或坐标和证据；关键事实未知时保留未知状态。`target.status = met | unmet | unknown | not_applicable`，用同一归属口径的输入速率与目标比较。只有有效候选参加择优，达标是否为交付硬条件由请求指定。

## 3. 产能、矿区与运输字段

| 字段 | 定义 |
|---|---|
| `oreOutputRate`，`Qout` | 本方案钻头干采供给之和。单钻速率 `qᵢ = 60 × nᵢ × mᵢ / (tᵢ + kᵢ × h)`。`nᵢ` 为有效矿格数，`mᵢ` 为原生矿种倍率，`tᵢ` 为基础 tick，`kᵢ` 为每单位硬度的附加 tick，`h` 为硬度。 |
| `connectedOutputRate`，`Qconn` | 在候选有向图中可到指定核心的钻头供给之和。 |
| `coreInputRate`，`Qin` | 按物理容量、方向和流守恒计算，本方案新增钻头实际可供给指定核心的预计速率。 |
| `productionLossRate` | `Qout − Qin`。明细为断路损失 `Qout − Qconn`、限流损失 `Qconn − Qin`。 |
| `realizationRatio` / `targetAchievementRatio` | `Qin/Qout` / `Qin/T`。后者可超过 1。目标缺口为 `max(0,T−Qin)`。 |
| `oreTiles` / `coveredOreTiles` / `drillFootprintTiles` | 目标连通矿簇格数、钻头足迹下实际可采且归属该簇的目标矿格并集、钻头足迹并集。 |
| `coverageRatio` / `utilizationRatio` | `coveredOreTiles/oreTiles` / `coveredOreTiles/drillFootprintTiles`。扫描截断时保留扫描数和截断原因，整簇覆盖率为 `null`。 |
| `drillCounts` / `effectiveDrillRatio` | 总数、连通数、获得正向预计送达流量的数量。有效率为连通数除以总数。 |
| `transport.capacityResources[]` | 每个物理限容资源的 `K/E/U`、需求、分配和依据。共享带段、桥对或接收口在流图中只扣一次同一容量。 |
| `transport.averageLoadRatio` / `peakLoadRatio` | 在本方案参与设施内，分别为 `ΣF/ΣU` 和 `max(F/U)`。`F` 是容量约束后的预计分配流。 |
| `overloadedFacilityCount` | 有可证意图分配时，按 `Dintent>U` 的物理容量资源去重计数。 |

首批流图限定单矿种、每个来源唯一出货后缀的有向汇流树，可接虚拟目标节点。由上游向下游计算子路可供量与区段容量的最小值；再从核心向上按子路可供量比例回分已通过的流量。无可供量的支路分配为零。这个分配是预测，真实 T 汇流优先关系另行观察。分流和多路径可以另用有向容量流模型，合同字段保持相同并记录 `flowModel`。

一条区段区分三个量：

1. `intentDemandRate`：沿已声明后缀传播的、未经容量截断的意图需求 `Dintent`。需求负载率为 `Dintent/U`，可大于 1；没有意图分配时返回 `null`。
2. `preLocalCapacitySupplyRate`：上游各支路经已有瓶颈后，到本段限容前的可供总量。本段局部限流为 `max(0,preLocalCapacitySupplyRate−U)`。
3. `assignedRate`：结合下游容量、由终点回分后的预计分配，负载率为 `F/U`。

分母为零、场景不适用或事实未知时，相应字段为 `null` 并带原因。已证的实际零填写 0。预计、同归属口径的实测窗口和库存净变化独立记录。现有库存净变化不推导来源归属。

## 4. 瓶颈诊断

`bottlenecks[]` 每项至少携带 `type`、`reasonCode`、`affectedFacilityIds`、位置、`evidence` 和适用的速率。示例原因码有 `SHARED_SEGMENT_CAPACITY_EXCEEDED`、`BELT_DIRECTION_MISMATCH`、`DESTINATION_CAPACITY_EXCEEDED`、`JOINT_CAPACITY_LIMIT`。类型覆盖采矿、运输容量、运输连通、核心接收、空间、材料、电力。只有运输容量与核心接收参与本节的固定拓扑反事实；其它影响记录原因，缺少对应估算时为 `null`。

`counterfactualSpec=transport_capacity_relax_v1`，`relaxScope=include_reused_existing_segments`。比较原候选和放宽指定容量上限后的核心输入，`Δcore(S)=Qin(放宽 S)−Qin(原候选)`。

- 允许按等效段逐一放宽，以及 `theoretical_all_capacity` 联合放宽。范围是候选合法源汇图内用到的有限运输容量和已建模的有限核心接收容量，含实际复用段。既有流量保留、钻头供给、拓扑、占地以及其余非容量条件保持不变。
- 仅连续、同物理方块、同可用容量、同新建或复用归属、方向相容、外部保留行为相同且中途无分支、汇流或源汇插入的段可合并。结果保留底层设施 ID。
- 放宽涉及既有复用容量或受保护的核心接收能力时标 `touchesProtectedExistingCapacity=true`，复用旧带即使 `E=0` 仍标记。反事实只改变计算模型。可执行改造另列具体动作，走原生预检并重算新增成本和预计收益。
- `B=max Δcore(S)`。联合放宽结果是固定供给、拓扑和外部保护下的理论容量恢复上限。单路线且无其它非容量障碍时等于 `Qconn−Qin`。改一段的收益读单点记录。各反事实收益不可相加。若关键未知值可能改变最大收益，`B=null`；有独立证明时可另报下界。

旧共享带 `K=10`，既有保留 `E=6`，新来源供给 `7`。原 `Qin=4`，只放宽未限流新带增益为 `0`，放宽本方案复用的旧带并维持 `E=6` 后 `Qin=7`，`B=3`。

## 5. 成本和空间

以方块 ID、地图规则及原生预检成本计算逐资源向量。分别记录新增设施成本、替换建造成本、拆除成本、返还和复用数。首期新建与复用所需的预算由新增成本直接核对，后续若纳入施工顺序，使用逐材料所需的峰值新增需求，并只计证实先到账的返还。共享实体去重，既有复用的新增建造成本为 0。

| 字段 | 定义 |
|---|---|
| `facilityFootprintTiles` | 方案实际使用的设施足迹并集。包括实际使用的复用段，已有目标核心和无关旧网不进入建设范围。 |
| `newFacilityFootprintTiles` | 本次新建设施足迹并集。合同保留对后续获准替换设施的计量。 |
| `additionalFootprintTiles` | 施工后参与设施所占的、施工前为空的格。默认评分使用该值 `A`。 |
| `boundingAreaTiles` | 参与设施足迹最小轴对齐外接矩形的格数，`(maxX−minX+1)×(maxY−minY+1)`。 |

## 6. 择优和基准

评估结果与择优结果分别保存，可通过 `evaluationId` 绑定。`meet_target_balanced_v2` 要求 `T>0`，对 `T`、`Qin` 使用同一 `10⁻⁹ item/s` 比较精度。达标边界、缺口和排序共用该精度，界面独立取整。硬约束超限的候选排除；必要评分输入欠缺时 `RankingResult.status=unscored, score=null`。

- 有效但未达标：`J=2+(T−Qin)/T`。
- 有效且达标：`J=0.60c²+0.30a²`。`c=0.70max_R(u)+0.30mean_R(u)`。`R` 是场景固定的正预算材料集合，`u_r` 是该材料预算需求量除以预算；未耗用材料在集合内计零。`R` 为空且材料需求可证均为零时 `c=0`。零预算且有需求为非法。
- `a=A/Amax`。`Amax=0` 且 `A=0` 时 `a=0`，否则非法。硬预算、硬占地上限先校验，无需截断超限值。未设预算的资源为显式不设限。若评分所需的正归一化参考值缺失，`J=null`。耗用超出正参考值时的计分属于实施签核待定项。已评审的硬预算场景使用前述公式。
- `J` 同分时依次比更低 `c`、更低 `a`、更高 `Qin`、稳定候选 ID。瓶颈与产能损失只作诊断。固定预算追求入核最大值和达标最低成本各自可用独立择优配置。

基准锁定任务清单、快照、工况、规则、预算、算法版本、搜索额度和评分配置版本。可行率和达标率使用全任务分母。物理达标分子要求 `feasibility=valid && target=met`。合法且达标但无 `J` 的任务照常计入物理达标率，并单列 `unscoredValidCount`；同任务有其它可评分合法候选则取其最佳值。没有可评分合法候选时，单值报告按约定惩罚 `4`，保留 `valid_unscored`、无解、超时或未知等真实分类。分别报告全任务和成功任务的耗时。

## 7. 内部结果边界

| 对象 | 必备字段 |
|---|---|
| `EvaluationResult` | `evaluationId`、`evaluationVersion`（合同）、`evaluatorVersion`（实现）、`candidateId`、`algorithmId`、`flowModel`、`gameVersion`、`contentDataDigest`、`snapshotRef`、`operatingCondition`、可行性、目标、产能、矿区、运输、瓶颈、成本、空间、`unknownReasons[]`、独立的 `evaluationCost` 和算法 `plannerStats`。 |
| `RankingResult` | `evaluationId`、`profileId`、`profileVersion`、场景目标/预算引用、`status`、`score`、`components`、不可评分或排除原因。 |
| `BenchmarkRun` | 固定任务与算法标识、供比较的运行环境和预算、任务终态、最佳评价与择优引用、物理达标统计、未评分计数、耗时统计。 |

本地内部调用和 CLI 输出使用本合同。Bridge 在 Arc 主线程投影不可变事实，耗时求解只读 DTO。候选合法性来自同一快照下的原生预检和模型校验。旧世界或相关事实变化时重新取快照或返回 `STALE`。正式公开 MCP、施工接线、供水工况和桥阵容量实测属于独立演进。

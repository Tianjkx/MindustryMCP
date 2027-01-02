# 游戏端铜铅整矿规划、施工和联产验收

> 类别：计划
> 说明：实施计划草案
> 评审基线：`20a9f5ffb6952fd8fc7b63153e07af2fc81c5cf7`
> 阶段：门 1 已签核，独立评审第二轮通过。登记时为 DRAFT，实施以派发分片和后续门 2 的 Git 记录为准。

## 1. 目标与范围

游玩 AI 通过公开 MCP 选定矿区和核心，比较方案，确认具体版本并处理异常。后台完成逐格选址、布线、运力核算、分段施工和查验。首批覆盖铜、铅单线及同基地联产，机械钻头和气动钻头默认干采。优先可靠送达，再比有效覆盖与成本。允许普通传送带、合法交叉器、单对传送带桥跨障碍和已审核的桥阵集流。工厂保留按需和既有 J 评价，旧宏兼容。工业实验室与本计划独立推进。

沿用[采矿扩展](l2-mining-expansion-plan.md)、[四项工业样板](l2-four-pilots-plan.md)、[桥容量标定](l2-m2-bridge-capacity-calibration.md)、[双模式产线计量](../l2-four-pilots-frame-gate2.md)、[任务卡协议](../../protocols/tooling-task-card.md)和[实机验收](../../protocols/tooling-agent-workflow.md#25-工业布局与建造实机验收)。本计划只扩展铜铅专用路径，不放宽既有拒收条件，不代替四线联产验收。

首轮 7 项高、4 项中、1 项低风险意见均在第二轮关闭。评审通过限设计和下列写集。实施、隔离标定、证据审核、游戏施工及项目所有者亲测放行分别取得对应授权。不得以本文件推定任何实测值或先行合入。

## 2. 任务与前置

| 卡号 | 交付 | 文件数 | 必须已核销的前置卡 |
|---|---|---:|---|
| OBS-04-01 | 桥内在途只读探针 | 2 | 无新增依赖 |
| BEN-08-01 | 方向、单对与阵列分层校准及批准证据验证 | 6 | 无新增依赖 |
| BRG-06-01 | 铜铅同帧冻结、桥与物理边预检 | 8 | 无新增依赖 |
| BEN-08-02 | 同案三次对照、独立精确复算 | 4 | 无新增依赖 |
| BEN-08-03 | 桥专用逐帧采样器、内部采样入口 | 5 | OBS-04-01、BEN-08-01 |
| OBS-04-02 | 有桥线路闭合守恒计量 | 4 | OBS-04-01、BRG-06-01 |
| CMP-09-01 | 铜铅专用六策略与联合排布 | 8 | BRG-06-01、BEN-08-01、CMP-06-02 |
| ACT-04-01 | 同案重建、桥与施工对账 | 5 | CMP-09-01、OBS-04-02、ACT-03-02、BEN-08-03 |
| ACT-04-02 | 公开 MCP 与游玩引导 | 11 | ACT-04-01 |
| BEN-08-04 | 独占聚合自检与公开端到端验收 | 4 | ACT-04-02、BEN-08-02 |

首批可并行准备 OBS-04-01、BEN-08-01、BRG-06-01、BEN-08-02。CMP-06-02 分支 `d9d8835` 引入的 miningExpansion 源码和专测，以及 ACT-03-02 分支 `e016575` 占用的 PlanningExecutionHandlers 均须待各自合入并核销后才能领取涉及这些文件的任务。

## 3. 桥运量和在途核验

### 3.1 审核范围与共享瓶颈

保留旧 v1 精确算法和三种拓扑，v2 加 bridge_lattice 拓扑、bridge_network 目标。批准清单仅由独立审核流程离线产出，规划信任根为部署方固定只读允许清单中的已审核摘要，缺省空，拒绝调用方自带值、路径、测试标志或失配。每项含原生版本、内容、规则和采样地图指纹、物品、方块、额定工况、按入口为原点的有向端点和跨度、每源分支及共享接收端、落带方向、汇流和出口、端口与邻格占用的规范化拓扑、采样证据/复算摘要和审核适用范围。首版只允许明示审过的平移等价模板。地图指纹差异必须有明确跨图同工况审核，否则未知。旋转镜像、物料/方向/跨度变化、增加合流或支路分配超出证据范围均拒收。数值按物品每游戏秒记录。

分别核算每条支路、每对桥、共享接收端、出口带、整座桥阵、核心入口和库存池的容量。按唯一钻头分别累加各段的满负荷干采流量，受保护旧流上界 E 只在证明隔离无旧输入时为零，各自满足 `D + E ≤ K`（D 为全量供给，E 为旧流上界，K 为已核准的保守运量），未知不放行，整阵总 K 不重复分配给各对桥。保留各支路同时饱供实测的最小服务量向量与总量共同限制，每条支路都要证明能持续送达。同矿阵列才参与，铜铅独立物流、只允许明确分轴交叉及共享核心池。两种矿的逐物料空间、共享吞吐与建材均独立核实。桥和核心口不得拿同一总量兼证。普通带及交叉器也必须有绑定同版本/工况的保守承载证据，缺失显式未知。

### 3.2 实机标定

采样器在现有 afterGameUpdate 和世界重置中接入，与产线计量互斥，仅内部鉴权 start/get/stop、无建造能力。正式标定另批隔离桌面正常规则精确模式，保留原有合规版本和全部拒收条件，不新增 frame 标定。A 单对→B 两路同发端→C 桥落地入核→D 真实阵列，铜铅分开。

专用天然钻组和各自可证高容量供料路径为唯一采矿源，独立无消费大容量专仓，C 单一指定核心口，标定前清点所有支路空载、初库存及可证明余量。稳态准入前允许自然饱供启动，计入容量预算。开始时可用余量必须严格大于 `ceil(160 × Rmax)` 件加上当前全部上游可释放缓存和一次更新的裕量，Rmax 为每秒供给上界，另留启动期余量，不能移动物品腾仓。供给能力须比观测到的稳定输出至少高 20%，逐帧证明喂满、每路不断料、下游无反压、无旁流、拓扑和方向持续正确。对每路记录独立输入、缓存差、转发、落地、终点读数，无法独立归属或证明驱动/接收余量即拒收。多路同料汇流时，用汇入前的实际交接量与各节点的守恒数据验证每条支路的运量，不凭比例分配。无法独立观测测量目标时只报告该场景的端到端值。

真实原始 tick 先验证能取精确边界，满 600 tick 预热后连续测 3 轮，每轮 5 窗，每窗恰好 600 tick，保存每次更新号和原始位、实际库存和指纹、无跳帧。任一边界未取得精确读数时，整组作废重采，禁止取整或插值。轮内离散率 ≤ 5%、轮间离散率 ≤ 10%、以合格窗口中的最低运量作为保守值 K，审核前禁用。若现场不支持精确模式单独提案，不降门槛。

### 3.3 只读探针和物料守恒

OBS-04-01 先做只读探针，限经验证的官方内容、类和字节布局。在 Arc 同帧用有界内存 Writes 调 BufferedItemBridgeBuild.write（非 writeAll），Building.write 为空，按 `link:i`、`warmup:f`、`incoming` 数量（字节）和各位置（整数）、`wasMovedOrMoved:bool`、`index`（字节）、容量（字节）及容量对应的全部 `long` 槽位依次解码。布尔值是 `wasMoved || moved`，仅供格式校验或辅助记录，不代表本帧交接数量。对照实物 link、incoming、块 bufferCapacity、准确长度、合法 index/容量及物品，只累计前 index 个有效槽，以 TimeItem.item 解码，尾部残留不计。无反射、无 poll/remove/read、无时间/库存修改。陌生类/错长/未知物品/不支持版本拒收。官方内存对象做无探针同轨对照及同帧双读，比较内容、顺序、出入时刻、下一帧状态，覆盖空/半/满、尾部残留、接发同帧、多桥汇入、断链及错误物料。

OBS-04-02 逐更新核对守恒。毛产出等于核心净增+钻头、带、交叉器分轴、桥端普通库存及桥内有效槽各自增量，按实体/池去重，交接两侧对账。外来、不明搬运、掉帧、缺证一律拒收。旧计量路径继续拒收含桥线路，只有新路径证据完整时才允许计量。

## 4. 同帧规划与施工

### 4.1 联合冻结和策略选择

BRG 联合模式用一次 Arc 回调读取铜/铅各自单个完整矿簇与核心、原始帧 tickBits/updateId、实例/世界/阵营、规则内容、已有实物/成本/占用、端口与运输事实。冻结上限为 16384 格、1024 个设施、4096 条边和 32 MiB，清单上限为 2 MiB，每页最多 4096 格、8 MiB。每实例只保留一份冻结，时效 60 秒。采集与重验的工作预算各为 3 秒。不可变分页逐页验摘要、序号、覆盖和同一引用，换局/重冻/过期/缺页失效。后台负责生成候选、排序和计算大数据摘要。Arc 主线程仅在预算内读取、执行原生复查和操作，禁止嵌套等待。

铜铅规划沿用五种策略的候选生成机制，另加桥阵集流，旧工业五策略仍排除桥。将固定总预算均分给可用策略，余数按稳定顺序分配。缺少运量证据时，桥阵预算为零并说明原因。单矿普通跨桥和阵列均须提供已审核的证据。记录每法预算、尝试、排除/截断、预检是否运行/结果及可执行性。先验证完整路线、满供能力和逐矿门槛。按可证送达总率降序、有效矿格去重数降序、原整矿材料占地代价升序排列，以稳定摘要打破平局。不得在首次满足定额时提前结束整矿搜索。定额和工厂 J 不改。联合候选要同时核所有物理出边、共享瓶颈、已有流和总耗材。遇到瓶颈时尝试换位、换入口或增建独立线路。剩余钻位只预留，不施工、不计材料和产量。缺证时报告具体缺口。

### 4.2 预览转施工

冻结事实、候选和执行方案分别标明版本，统一 UTF8、键排序、有限数无舍入、ID/坐标确定序及有向路径保序，长整数十进制串、浮点时刻原位，SHA256 加类型版本域，拒重复键与非规范值。

冻结事实摘要绑定帧和完整原文。候选 candidateDigest 绑定冻结/目标/策略/评分/布局摘要/保护与预留/证据版本。layoutDigest 绑定绝对坐标、稳定设施标识、足迹、矿格、种类、方向、用途、实际所有边与端口、桥目标和落带、共享资源、复用实物编号、材料与额度。候选仅预览。

确认时按当前事实独立重建执行对象，完整施工投影规范字节和 layoutDigest 均须等同，重新验证全候选硬约束及原生整组预检零入队。executionDigest 另绑定候选、现场重查凭据、执行投影、依赖分段和限额。仅时间推进允许重验，涉及可行性或身份的变化作废，重算必重新确认。

执行上限为联合原始范围 4096 格、两簇合计扫描 2048 格、总计 256 个设施和 1024 条边、每段 32 项，保留其余既有限制。禁止裁剪后重新冻结、分矿拆单绕限或直接改写 V2 的不可执行标志。超过执行限仅预览。

### 4.3 分段施工与重试

ACT 使用独立账本。计划和执行归属绑定同实例/世界会话/阵营/核心/调用会话。Bridge 在主线程串行同局单活跃执行，冲突拒绝。确认请求先按会话+requestId 索引已存回执再看预览有效性，写前登记。推进按 executionId+segmentIndex+requestId 及版本载荷摘要去重，不同请求号也不得重复提交同段。confirm 只确认，advance 只推进指定下一段，reconcile 只对账，start_meter/stop_meter 核对独占所有者，inspect 只读。

超时先查操作、队列、实体和账本，无法判明时锁定为 `UNKNOWN`，禁止重发。未受理且有明确拒绝才可按节流重试。恢复时核对已完成前缀与剩余事实、未消耗资源、计划外干扰。已入队记录独立保留到完成对账，重启/换局无凭据拒绝继续，不能以过期自动释放并重发。禁止多客户端冲突、重载重放。

下游先建，接收端和出口验毕再配置发送端，按逆拓扑顺序逐对核验，最后建钻头。检查入队配置、实物 ID、阵营、位置、健康、方向、`Point2.pack` 目标、linkValid、实际 link/incoming 和落带闭合。自动反连、替换、外来接入、提前出料、失联、受损时立即停止并留证，不拆旧线。

## 5. 游玩 AI 的公开工具

| 入口 | 最低轨道 | 可执行操作 |
|---|---|---|
| `plan_mining` | computed | 只读规划，预检零入队 |
| `execute_mining_plan` | macro | 确认指定方案、推进下一段、对账、控制计量 |
| `inspect_mining_plan` | computed | 只查状态，不推进施工，不启动或停止计量 |

plan_mining 仅矿种、选簇依据、目标核心及预算，inspect_mining_plan 仅查本人计划或执行状态，两者 computed 和 macro 可见。execute_mining_plan 仅 macro 可见，参数严格判别动作及服务端标识、摘要、段号与请求号，禁止上传布局坐标、桥配置、运力或验收数据。atomic 默认不变。

更新 MCP 与 Runner 分级提示，未授权无施工提示，不自动退回旧宏或手排。旧宏合同不变。按评审基线，公开工具从 84 增至 87，模型集合 computed 为 22、macro 为 12，分类 macro 为 15。按集成时基线复算，检查五集合互斥、并集完整及旧名单兼容，复验两个烟测不泄露内部 RPC。planningStatus、constructionStatus、measurementStatus、deliveryVerdict 分开，原因码明确，建完且计量 COMPLETE 仍可未达标。

公开调用按规划/确认推进/查验/重试分组，后台另计 Bridge 次数、分段、重试、实际 tick、墙钟、节流和人工等待、矿格覆盖/预留和原因、理论与实送、材料/占地/复用、首错与恢复、重复施工和人工干预。旧宏、手排、无桥、新版同条件分栏，Tendrils 的 35/36 仅作参考，失败留存。

## 6. 两套地形的实测与对照

在开阔区、受限或混矿区各完成以下三次独立运行，至少六次。C 只开铜，L 只开铅，CL 同时开铜铅。桥标定、公开 MCP 自主盲测、故障恢复、旧宏和无桥对照另计。

每套地形均从同一建前存档复制三份，AI 通过公开只读规划一次选联合布局，验收宿主保存只读规范联合母案。由隔离验收专用离线投影器确定性派生 C/L/CL，禁止重新求解/手填/跨会话重用票据。

受测线保留全部位置、朝向、入口、桥、共享物。非受测线保留原运输骨架为空，唯一差异是省去其全部专用源钻头，保留原占位保护和足额材料预留，不允许旁带改接。省钻后若改变受测线、背景负载、出口或不能隔离则不可比。每次同档新会话重新核生效事实、同案重建、独立确认和原生检查，验收投影仅允许受信任隔离宿主夹具，公共入口不接受计划注入。联产另有 AI 全程公开自主盲测并核与母案一致，若不一致独立计，不能顶替三组。

每组留档指纹、规范布局和投影、源种、目标、版本、规则、各自实物 ID 映射。采用相同的空缓存起点、等价背景负荷、同初始库存且足额余量，差异仅允许可核实的施工成本和启动产出。

预热前核真实完工、队列清空、无外来消耗，联产时铜铅共用四个采样边界，原 exact/frame 事先固定，逐窗各矿净增≥ceil(D/60)，沿原时钟门禁，逐物料验证下式。

`20 × N 联 × D 单 ≥ 19 × N 单 × D 联`

N 为三窗核心净增总量，D 为相应实际游戏 tick 总时长。按原始时刻作精确交叉乘，证据不全或分母无效时拒收。禁止跨矿种或跨地图抵扣。等时单跑 300、联产 285 恰好达到 95%，284 拒收。联产多 1 tick 且仍为 285 时拒收。每窗 1800 tick，单线 40/40/40、联产 29/43/43 时，第一窗未达到 30，整组拒收。改线、污染、干预、失去可比性重取该地形全组三跑。

单跑与联产均按所选模式预热至少 1200 tick，连续三窗各满 1800 tick。恰好 1800 tick 每矿至少入库 30 件，frame 模式超出 1800 且不足 1806 时至少 31 件。单帧原始跨度超过 6 tick 时按原 frame 合同拒收。用同一组三窗逐矿分别核算，铜铅不能相互抵扣。记录各钻出口、末端送达、库存守恒和堵塞。断钻、断带、混料、饥饿、满仓、污染或不明搬运不得判通过。

## 7. 独占写集

以下共 57 个不同路径。新增为 New/create，修改为 Existing/update。已占用的文件按第 2 节前置处理，领取时重新核验基线和冲突。

### OBS-04-01 桥内在途只读探针

- 新增 `bridge-mod/src/main/java/mindustrymcp/BridgeTransitReader.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/BridgeTransitSelfCheck.java`

### BEN-08-01 方向、单对与阵列分层校准及批准证据验证

- 修改 `mcp-server/src/planning/bridgeCapacityCalibration.ts`
- 修改 `mcp-server/test/bridgeCapacityCalibration.test.mjs`
- 新增 `mcp-server/src/planning/miningBridgeEvidence.ts`
- 新增 `mcp-server/test/miningBridgeEvidence.test.mjs`
- 新增 `scripts/verify-mining-bridge-calibration.mjs`
- 新增 `docs/standards/mining-bridge-evidence.md`

### BRG-06-01 铜铅同帧冻结、桥与物理边预检

- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialOutletTrace.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/IndustrialMiningSnapshotSelfCheck.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/IndustrialSnapshotSelfCheck.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/IndustrialOutletSelfCheck.java`
- 新增 `mcp-server/src/planning/jointMiningSnapshot.ts`
- 新增 `mcp-server/test/jointMiningSnapshot.test.mjs`

### BEN-08-02 同案三次对照、独立精确复算

- 新增 `mcp-server/src/planning/miningDeliveryComparison.ts`
- 新增 `mcp-server/test/miningDeliveryComparison.test.mjs`
- 新增 `scripts/verify-mining-joint-acceptance.mjs`
- 新增 `docs/standards/mining-joint-acceptance.md`

### BEN-08-03 桥专用逐帧采样器、内部采样入口

- 新增 `bridge-mod/src/main/java/mindustrymcp/MiningBridgeSampler.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/MiningBridgeSamplerSelfCheck.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ProductionStatsHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
- 新增 `scripts/sample-mining-bridge.mjs`

### OBS-04-02 有桥线路闭合守恒计量

- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialLineMeter.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/IndustrialMeterSelfCheck.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/MiningLineSelfCheck.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/MiningLineProof.java`

### CMP-09-01 铜铅专用六策略与联合排布

- 修改 `mcp-server/src/planning/miningExpansion.ts`
- 修改 `mcp-server/test/miningExpansion.test.mjs`
- 新增 `mcp-server/src/planning/jointMiningPlan.ts`
- 新增 `mcp-server/test/jointMiningPlan.test.mjs`
- 新增 `mcp-server/src/planning/miningBridgeRoutes.ts`
- 新增 `mcp-server/test/miningBridgeRoutes.test.mjs`
- 新增 `mcp-server/src/planning/miningPlanProjection.ts`
- 新增 `mcp-server/test/miningPlanProjection.test.mjs`

### ACT-04-01 同案重建、桥与施工对账

- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningExecutionHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/MiningExecutionLedger.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/MiningExecutionSelfCheck.java`
- 新增 `mcp-server/src/planning/miningExecution.ts`
- 新增 `mcp-server/test/miningExecution.test.mjs`

### ACT-04-02 公开 MCP 与游玩引导

- 修改 `mcp-server/src/index.ts`
- 新增 `mcp-server/src/miningPlanService.ts`
- 修改 `agent-runner/src/index.ts`
- 修改 `schemas/tool-profiles.json`
- 修改 `agent-runner/tests/toolProfiles.test.mjs`
- 修改 `mcp-server/test/productionDemandMcp.test.mjs`
- 修改 `mcp-server/test/smartPlanningContract.test.mjs`
- 修改 `scripts/verify-l2-planning-bridge.mjs`
- 修改 `scripts/verify-mine-routing.mjs`
- 修改 `docs/reference/mcp-tools.md`
- 新增 `mcp-server/test/miningPlanMcp.test.mjs`

### BEN-08-04 独占聚合自检与公开端到端验收

- 新增 `scripts/verify-mining-selfchecks.mjs`
- 新增 `scripts/run-mining-acceptance.mjs`
- 新增 `mcp-server/test/miningEndToEnd.test.mjs`
- 新增 `evaluation/tasks/copper-lead-delivery.json`

## 8. 接线分工与验证

BEN-08-03 独占 Java 校准采样接线并复用探针，OBS-04-02 独占闭合含桥产线。BRG 使用 IndustrialMiningSnapshot.register 及独立 jointMiningSnapshot 客户端，避免工业实验室原封闭编译集反向引用新模块。CMP 独立调度层抽取现有五法与新桥模块，不改旧调度。ACT 复用旧能力但以新内部处理和独立账本执行铜铅，保留旧 V1 的限制。联产对照纯算法归 BEN-08-02，隔离宿主验收驱动归 BEN-08-04，投影执行采用 ACT-04-01 同一执行器在独立验收本地模式，以服务端核验的原生事实重建，绝不开放 MCP 任意施工。

在任务分支使用另获授权的正常入口按同一方案施工取证。缺实测证据或本人放行时保留分支，禁止合入。标定实验装置另获准后在 BEN-08-03 任务树实测、审核工况并向单独获批的本地只读部署提供资料。CMP 可先离线，涉及桥的放行须等待原生标定与审核。未授权改既有门禁，不提前启动实测。

### 8.1 各卡离线验证

- Java 使用 Java 17 与官方 160.9 依赖。执行 `gradle -p bridge-mod -PmindustryJar=<官方 JAR> check jar --offline --rerun-tasks`，再以 main、test 编译目录及官方 JAR 为类路径，逐个执行 `java -cp <类路径> mindustrymcp.<本卡清单中的自检类>`。每类保留独立 main 和固定用例 ID 清单，逐一核对每个 ID 恰好执行一次、总数非零、无跳过，失败须返回非零退出码。保存各自日志。
- BEN-08-04 用 `scripts/verify-mining-selfchecks.mjs` 聚合以上全部自检，核对清单与退出码。保留 BEN-04-01 已占用的 Gradle 和聚合入口。
- TypeScript 卡依次执行 `npm.cmd --prefix mcp-server run typecheck`、`npm.cmd --prefix mcp-server run build`、`npm.cmd --prefix mcp-server test`，再用 `node --test` 显式运行卡内各专测。权限卡另跑 `npm.cmd --prefix agent-runner run build` 和 `npm.cmd --prefix agent-runner test`，以真实 stdio 对照新旧工具及权限。
- 分别运行 `node scripts/verify-mining-bridge-calibration.mjs --selftest`、`node scripts/verify-mining-joint-acceptance.mjs --selftest`、`node scripts/run-mining-acceptance.mjs --selftest` 覆盖离线正反例。`node scripts/sample-mining-bridge.mjs --selftest` 必须验证缺授权时拒绝实采。
- 回归原工业五法、旧宏、定额与工厂 J、既有 exact 规则及 Industrial Lab 父包的隔离 prepare、verify 四题。权限卡保留 `verify-l2-planning-bridge.mjs`、`verify-mine-routing.mjs`。涉及启动或连接游戏的步骤一律另批，未跑项单列。
- 逐卡执行项目治理检查、全量差异自检、至多两轮有限修复、终验、暂存路径和实际 blob 隐私复核。任务分支提交后交付可复核的实测清单，未经本人明确放行不得合入或核销。

### 8.2 最低验收矩阵

| 环节 | 正例 | 必须拦截或单列的异常 |
|---|---|---|
| 联合冻结 | 双矿完整簇、同帧资源、分页重放 | 跨帧拼接、截断、过期、换局或实例变化 |
| 桥标定 | 单对、双路同发端、入核、阵列 | 错方向、跨度、拓扑或版本，饥饿、反压、满仓、缺窗 |
| 规划 | 独立增线、审核过的桥阵、共享口联合核算 | 运力或旧流未知、共享运力重复计入、无完整路线仍施工 |
| 方案转换 | 同案重建、整组预检零入队 | 篡改预览标志、桥目标和入口，超限拆单、混入预留钻位 |
| 施工 | 先下游后上游、逐段验证、实物与队列对账 | 丢回执、重复请求、节流、重载、战损、配置漂移 |
| 计量 | 桥内外库存与核心逐更新守恒 | 搬运、混料、重复计数、缓存不可读、断采、满仓 |
| 公开入口 | AI 在 macro 轨道自主规划、确认、查验 | atomic 越权、computed 施工、伪造方案、失败后自动退回或手排补救 |
| 对照 | 两套地形各自完成 C、L、CL | 改线沿用旧基准、跨地形平均、无效分母、保留率低于 95% |
| 兼容性 | 原五策略、旧宏、工厂与定额 J、精确时钟 | 新策略改变旧入口、测试减少、放宽旧门槛 |

正式实测使用另获授权的独占静音桌面生存环境，保持正常资源、波次和规则，不操作 Steam 存档。保留版本、方案、预检、实物方向与连接、完工队列、首件、预热、连续原始读数和失败现场。自动化通过不能代替实机施工、持续运行、实际入库和项目所有者本人放行。

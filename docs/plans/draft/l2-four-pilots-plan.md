# L2 工业样板｜铜、铅、石墨和硅

> 类别：计划
> 说明：实施计划
> 阶段：DRAFT，门 1 设计评审第二轮通过，待门 2 实施签核
> 核对基线：`a0fc7e08bec55b5ec629b12f57abe7303cdc4335`（2026-12-31）
> 约束来源：[工程契约](../../../AGENTS.md) · [派发协议](../../protocols/tooling-task-card.md) · [评价标准](../../standards/l2-planning-evaluation.md) · [采矿 Best-of](l2-mining-best-of-plan.md)

## 1. 交付目标

给定目标产物、每秒送达量和指定核心，后台计算完整布局。游玩 AI 审查并明确确认具体版本后，执行器分段施工，检查世界实体，最终用连续库存和生产记录验收。规划本身不得改变游戏世界。本批使用内部 Bridge 接口和本地 CLI，保留现有公开 MCP 工具和权限边界。

四项分别为天然铜矿入核、天然铅矿入核、煤进普通石墨压缩机并送石墨入核、煤沙分路进普通硅冶炼厂并送硅入核。硅线含独立煤电。机械、气动钻头默认干采。只许普通传送带和合法交叉器输送。废料加工、供水加速、高级替代配方、自动改造旧基地和桥运量标定另行处理。

本批范围以本计划为准。新测试集 `mcp-server/test/fixtures/l2-four-pilots/` 单独验收，保留 M1 原四例及含钢化玻璃的旧评测集作回归。旧草案中的第四例不替代铅。既往单线实测仅作设计证据，禁止拼成联产成绩。

## 2. 从采矿候选到整厂布局

### 2.1 输入、输出和分工

- 输入固定世界会话、地图和规则指纹、内容版本、相关区域快照、原生配方与端口、已建流路及负荷、材料库存和占地上限。每项目标含产物、指定核心、交付速率 T、允许钻头及成本限制。统一按 60 游戏 tick 每秒计算。缺失、负数、单位歧义和非有限值必须显式拒绝或报告未知。
- 从游戏实际配方读取每次消耗、产量和生产时间，记录知识来源、条件和倍率。按目标工况倒推厂数、矿量、供电和建材。采矿供给使用原生矿种、有效覆盖格、钻头速度与硬度。候选生成、选择和验收使用同一物料口径。不得硬编码固定钻头数量或矿点。
- 输出逐设施列出 ID、占地、坐标、方向、端口、物料、入出流量、所属电网、钻头来源和施工段。逐目标列需求、预计送达、差额、材料与占地、预留容量、预计供电余量、策略来源、预算消耗、拒绝理由及未知项。返回稳定版本摘要和可追溯的候选清单。无完整解时报告具体物料、设施或冲突坐标。

### 2.2 策略和联合评价

1. 六策略注册与原有六策略基准保持。样板运行排除 `bridge_lattice`，单列为规则排除、零预算。逐机直连、梳状、共享主干、分区出货、联合试排五种策略参加。固定对照将总预算按五种等分，余数按注册顺序分配，动态模式只在这五种之间调配。联合试排种子、生成、评价、复用旧段和下单均检查运输白名单，防止含桥或高级带方案绕过过滤。
2. 复用采矿 Best-of 的钻位、走廊和寻路能力，将可复用的终点判断抽为按物料和真实接收面选路的能力。原有核心入口保持兼容。工厂和发电机按真实足迹、物料和原生接收规则建模，不得伪装成核心。每个矿区按用途保留多个有差异的可行候选，联合尝试厂址、出口、回核和电力布局。不能仅拼接各自排第一的方案。
3. 铜、铅独立送核。压机收煤，硅炉煤沙分带，两台燃烧发电机各留独立煤源和供料带。不同用途可在同一煤簇分配不同钻头，禁止重计钻头、有效矿格或共用供煤干线。同用途可合流。逐钻保留真实出料邻格，逐跳检查转向、交叉器两轴、接收面与成品回核。普通带不能混料。
4. 从最终几何重算物理占地、流量、建材、核心入口和既有负载。共享容量只扣一次，保留旧线已用容量；无法证明可用余量则相关结论未知。候选电网按节点距离、遮挡、连接数和引擎规则构图。按组件纳入所有原有与新增峰值负荷，发电机按满载用煤预留，只计燃料足够的稳定发电。列明余量，缺电或未接通的布局不通过。
5. 每台计入的钻头必须有完整合法出路，逐项目标、供电、材料、空间同时达标后再按现行 `meet_target_balanced_v2` 的成本和面积原则对联合总账排序，稳定破同分。预算用尽时保留已验证候选并标注截断，不宣称全局最优或静态无路。无路先换布局或换矿，仍无完整可证方案时整组零下单。

## 3. 施工确认与故障恢复

- AI 确认应绑定项目 ID、世界会话、内容和规则版本、相关快照、标准化目标、布局和有序工序摘要。摘要覆盖全部实体、方向、用途、目标与预算，忽略展示性字段。未确认、版本不符、相关地图变化、关键数据未知时拒绝施工。所有世界访问经 BridgeDispatcher 在 Arc 主线程完成，耗时试排只读快照。
- 第一段前核验整组，逐段刷新快照并核对材料、方向、已建实体、队列、物流余量及电网。仅接受前段有凭据的预期建设变化。发现施工外的相关改动时暂停剩余工序，报告已发生的影响，重新规划和确认。不得自动拆除既有建筑。
- 分段键为世界会话、方案摘要和段序号。记录每项受理证据。回执丢失先查询操作、BuildPlan 和地图，已完成跳过，在途等待，证据不足返回 UNKNOWN 并阻止重复下单。节流后停止发新项并保留已受理明细。初始无解零下单与中途部分失败必须区别报告。
- 批次父状态从完整子集汇总。排队、施工、完成、失败、未知分别表达。不得从 RUNNING 违规退回 QUEUED。全体子项核验成功、目标实体的坐标、方块、阵营和方向匹配、对应队列清空后才报完成。已知失败列逐项原因和未执行项。会话改变、子记录遗失或超时且不能证明时转 UNKNOWN，不得永久 RUNNING。重载后先重新核实，禁止重放旧会话指令。

## 4. 产量、供电和验收条件

### 4.1 计量规则

同一帧读取世界状态和实际游戏 tick。预热至少 1200 tick 后取四个连续整数边界，形成三个各 1800 tick 的无缝窗口。保留原始时间和读数，不能用等待请求值、墙钟、四舍五入、插值或相互重叠的窗口代替。缺边界重新采完整链。逐项保存原始计数、计算依据和单位。

| 读数 | 计算与证据 | 拒收情形 |
| --- | --- | --- |
| 核心净增 | 同一指定库存池的期末件数减期初件数。每窗按物料独立计算 | 旧线混入、玩家搬运、消费、满仓损失、库存池归属不明 |
| 实际毛产出 | 优先使用有归属的原生逐件计数。对封闭成品链，也可按核心净增加厂内成品缓存变化及全部下游在途、存储变化逐件守恒核算，标明方法和边界 | 隐藏缓存、重复计数、交叉器内物品不可见、断采、旁路、输入或取用未排除 |
| 效率估算 | 依据原生配方与实际效率按时间加权，另列钻头、整厂速率覆盖范围 | 用额定值或净增伪造毛产出，无法解释的缺失字段 |
| 供电 | 分别记录额定设计值、实测功率、需求、同组件满足率和炉内 powerStatus。按原生单位及实际帧 delta 复算 | 缺电、孤网、漏计既有耗电、直接将已含帧系数的量乘 60 |

验收期逐更新检查其他来源、玩家和单位搬运、发射、建造消耗、满仓、改线、战损和多核心影响。保存测试线范围、全图基线、波次和战损。存在污染时该窗无效。无来源或无法闭合时维持 unavailable，禁止用估算填补。保留 IND-001、IND-002 原有门槛，包括硅线全图统计覆盖，任何必需证据缺失均不得升格。

### 4.2 固定验收矩阵

下表是新基准的测试输入，不限制用户指定更高的目标。每窗净增至少为 `ceil(30 × T)`，分数按有理数计算避免舍入误差。计划同时满足工况和交付要求。

| 样板 | 固定交付目标 T（件/秒） | 每窗核心净增 | 额外要求 |
| --- | ---: | ---: | --- |
| 天然铜矿入核 | 1 | ≥30 铜 | 无外来铜，逐钻有出口，不能让旧线或玩家代交 |
| 天然铅矿入核 | 1 | ≥30 铅 | 以本局主导矿种选址，混矿地形也要验证铅的归属 |
| 普通石墨压缩机 | 16/30 | ≥16 石墨 | 规划及每窗效率估算 ≥0.60 件/秒，供煤无回流，核对毛产出 |
| 普通硅冶炼厂 | 36/30 | ≥36 硅 | 规划及每窗效率估算 ≥原生理论率 90%，炉持续运行，powerStatus ≥0.9，独立煤电、煤沙不混料，核对毛产出 |
| 同基地联产 | 同时下达以上四项 | 同一组三窗逐项达标 | 四项同一世界、同一方案、同一电网核算，禁止跨局或跨时间拼接 |

每项至少两套独立地形或种子，包括开阔区和通道受限或混矿区。再单独做同基地四线联产。相同建前存档的不同排法只算成本对照。每次由后台读取本局事实并出完整方案，禁止手填成功布局代替规划。保存候选与拒绝原因、材料、实际出口、发电拓扑、施工回执、实体读回、队列归零、交付及生产明细。验收期不得有断钻、断带、对顶、堵口、缺料、混料或输出满仓，既有问题单列，按原技能的全图要求复核。

## 5. 实施卡与拟签核的完整文件范围

以下为 9 张卡的 50 个互斥路径。每张卡仅能更新标记为“修改”的既有文件或创建标记为“新增”的文件。派发分片、看板与后续签核记录由主控维护，不属于实施卡写集。各卡除下列专项验收外，须执行第 6 节的适用检查。

### CMP-05-01 · 工业目标、配方需求与验收合同

前置卡为 `CMP-04-04`。以同一组目标从实际配方展开煤、沙和成品需求，汇总共享来源。改变倍率或配方后需求随之改变。拒绝缺单位、非法目标与重复供给。保留旧配方回归。

- 新增 `mcp-server/src/planning/industrialContracts.ts`
- 新增 `mcp-server/src/planning/industrialDemand.ts`
- 新增 `mcp-server/test/industrialContracts.test.mjs`
- 修改 `mcp-server/src/planning/knowledgeProjection.ts`
- 修改 `mcp-server/src/cmp/productionDemand.ts`

写集摘要 `6ddf778e454f83d4a12e5d4fcd766f94072b3511e90de5e568f65da3cf7b954b`

### BRG-04-01 · 工业快照、原生端口与施工预检

前置卡为 `BRG-03-01`、`CMP-05-01`。核对本局矿种、钻位、建筑接收面、占地、库存和会话，确保快照完整。混矿以原生主导矿种和有效格数为准。目标矿种错误、归属不清、截断、占地冲突、过期、厂口不可接收均须阻断。快照只读，原生预检零入队。

- 新增 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/IndustrialSnapshotSelfCheck.java`
- 新增 `mcp-server/test/industrialSnapshot.test.mjs`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/BlueprintPreflight.java`
- 修改 `mcp-server/src/planning/bridgePlanningClient.ts`

写集摘要 `40dce9ce7d9b5aaac0109e7210a61b8ff0fcb55143e970fa8ab70cd569b3bdb0`

### PWR-02-01 · 供电拓扑、满载余量与功率单位

前置卡为 `PWR-01-02`、`CMP-05-01`。实测低帧率和正常帧率下同一已知负载，验证单位一致。新旧负荷同算。节点超距、遮挡、满连接、断网、燃料不足、低电压均不能误过。

- 新增 `mcp-server/src/planning/industrialPower.ts`
- 新增 `mcp-server/test/industrialPower.test.mjs`
- 新增 `bridge-mod/src/test/java/mindustrymcp/IndustrialPowerSelfCheck.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PowerNetworkInspector.java`

写集摘要 `ef2d5dc3761bffb99c439b402c0d634e6f74480c3db9134109a1541de4fefef4`

### OBS-02-01 · 产线实测、精确窗口与库存对账

前置卡为 `OBS-01-04`。以逐件可复算样例核对毛产出、估算、库存净增三列，含在途增加和减少。玩家搬运、漏读缓存、时间间隙、重载或旧线混入不能通过。监测有界并随会话清空。

- 新增 `bridge-mod/src/main/java/mindustrymcp/IndustrialLineMeter.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/IndustrialMeterSelfCheck.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ProductionStatsHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`

写集摘要 `c37d9251d453318b676aa0cdb3efe5a6b40d0e9809e791997761c580f408e63b`

### ACT-03-01 · 批次父子状态与逐项完工核验

前置卡为 `ACT-02-01`。通过真实分发入口复现子项完成而父项停留 RUNNING，验证成功、子失败、丢记录、节流和换局等终态。保持单项操作及既有失败语义。

- 新增 `bridge-mod/src/test/java/mindustrymcp/BatchReconciliationSelfCheck.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`

写集摘要 `b19d876d46afec70bc4f13a1cc9b33e701e3628f30dc0d6ee078f5af90ce5192`

### CMP-05-02 · 多策略采矿与工厂真实入料口寻路

前置卡为 `BRG-04-01`。同快照比较五策略，记录排桥原因及预算。单钻断线、错向、混料、交叉器轴冲突、假核心、含桥的联合候选均不得放行。旧六策略和核心评价保持兼容。

- 新增 `mcp-server/src/planning/industrialRoutes.ts`
- 新增 `mcp-server/test/industrialRoutes.test.mjs`
- 修改 `mcp-server/src/planning/miningEvaluator.ts`
- 修改 `mcp-server/src/planning/logisticsCandidates.ts`
- 修改 `mcp-server/src/planning/spatialCandidates.ts`
- 修改 `mcp-server/src/planning/solver.ts`

写集摘要 `1e7902c07be9abaa4dfe90ed94b7d09ba9e6aa1f0e99558c67f2e549c6c7f467`

### CMP-05-03 · 四线联合试排、资源分配与成品回核

前置卡为 `CMP-05-02`、`PWR-02-01`。同时输出厂址、原料和成品路径及电网。局部最优冲突时应能选用次优支路组合。验证一钻两用、共煤带、重复容量、缺电和材料不足反例。等产量对照须偏好更省的合格布局。

- 新增 `mcp-server/src/planning/industrialSolver.ts`
- 新增 `mcp-server/src/planning/industrialEvaluator.ts`
- 新增 `mcp-server/test/industrialSolver.test.mjs`

写集摘要 `b6e47919a3b50697317c391ae9a1ccbe62db5ac1470960c9e1a72f4e69c43bdc`

### ACT-03-02 · 确认方案、分段施工与重试对账

前置卡为 `ACT-03-01`、`CMP-05-03`、`OBS-02-01`。本地 CLI 串起预览、明确确认、分段执行和状态查询。模拟未授权、旧摘要、重复请求、丢回执、排队、节流、战损与重载，确认零误建、零重复、已完成段可对账。保留旧入口。

- 新增 `mcp-server/src/planning/industrialExecution.ts`
- 新增 `mcp-server/test/industrialExecution.test.mjs`
- 新增 `bridge-mod/src/main/java/mindustrymcp/IndustrialExecutionLedger.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/IndustrialExecutionSelfCheck.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningExecutionHandlers.java`
- 修改 `mcp-server/src/planning/cli.ts`
- 修改 `scripts/run-l2-planner.mjs`

写集摘要 `ba85be9c3ea92092e4a0b20b346e85893635bbce27c5c2b09fc042fbf5f6b953`

### BEN-04-01 · 跨地形复测、四线联产与旧基准回归

前置卡为 `ACT-03-02`。交付可重放的新五组输入、实机检查步骤、技能与测试入口，接入前述 Java 自检。验证四项各两套地形及同基地联产，分别记录失败、未知和通过，完整回归旧四例。

- 新增 `mcp-server/test/industrialPilots.test.mjs`
- 新增 `mcp-server/test/fixtures/l2-four-pilots/copper.json`
- 新增 `mcp-server/test/fixtures/l2-four-pilots/lead.json`
- 新增 `mcp-server/test/fixtures/l2-four-pilots/graphite.json`
- 新增 `mcp-server/test/fixtures/l2-four-pilots/silicon.json`
- 新增 `mcp-server/test/fixtures/l2-four-pilots/combined.json`
- 新增 `scripts/verify-l2-four-pilots.mjs`
- 新增 `docs/standards/l2-four-pilots-acceptance.md`
- 新增 `MindustryAgent/skills/03-industry/IND-004-four-pilots.md`
- 修改 `bridge-mod/build.gradle.kts`

写集摘要 `4fb2695966507aeebc902773e6ee3a5437f121bc1ef0a5ecf19080d189fd6c53`

## 6. 验证、派发与回退

- Java 17 使用匹配游戏版本的官方 JAR。运行 `gradle -p bridge-mod -PmindustryJar=<官方服务端JAR绝对路径> check jar`。新自检类提供 main，在接入 Gradle 前逐个执行 `java -cp "<主类目录><路径分隔符><测试类目录><路径分隔符><官方服务端JAR>" mindustrymcp.<自检类>`。末卡接入 check，核对各项实际运行及断言数，跳过不算成功。
- TypeScript 卡依次运行 `npm --prefix mcp-server run typecheck`、`npm --prefix mcp-server run build`、`npm --prefix mcp-server test`，再按卡运行 `node --test <该卡的测试文件>`。保留 CLI 旧调用和单矿直送基准。末卡运行 `node scripts/verify-l2-four-pilots.mjs`，默认离线，用显式测试授权和独立环境才可施工。
- 实机仅用静音隔离桌面生存局。启动前实际设置文件三项音量按整数 0 写入并读回，后台不停模拟。独享端口，headless、godMode、infiniteResources 均为 false，禁跳波、注入、真实存档及改写证据。记录环境指纹、版本和命令退出码，保留脱敏原始数据并清理独占实例。
- 门 2 前各包保持 DRAFT、各卡 OPEN，禁止领取。正式签核按计划 Git blob 和派发器计算的逐卡写集摘要登记。门 2 后按依赖与实际占用派发，独立工作树，整文件互斥。首批可准备 CMP-05-01、OBS-02-01、ACT-03-01。其中 ACT-03-01 与桥阵修复 F 共用 `ActionHandlers.java`，须先核对 F 已由主控完成整合或另获明确协调，未解除前禁止领取。不得偷偷带入其他待验收分支。新卡如需新增文件、放宽门槛或更改公开契约，须停下重新签核。
- 按卡保留修复前后的证据，执行完整差异复核、路径和隐私扫描，分支本地提交并交付本人验收清单。每卡须本人实测放行后方可合入和核销。失败时停发后续段，核查在途操作并保留已建结果。未合入时停留原分支，已合入的回退需另行授权并按依赖逆序处理，不重写历史或删除用户数据。

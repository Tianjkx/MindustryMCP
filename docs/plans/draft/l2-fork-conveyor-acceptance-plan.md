# Fork 普通带共干隔离验收衔接方案（路径乙）

> 类别：计划
> 阶段：施行
> 最后更新：2027-01-02
> 维护说明：Fork 普通带共干隔离联合验收基线、双阶段冻结等价、Anchor 失效边界、批准证据信任根 Schema 或 7 件隔离写集变更时更新。
> 评审结论：Act 2 独立只读盲审 Round 2 `VERDICT: APPROVED`（High 0 / Medium 0 / Low 0），已闭合全部 7 项补正并吸收 3 条工程落地提示。
> 衔接基础：[采矿扩展计划](l2-mining-expansion-plan.md) · [多矿区联合计划](l2-multi-cluster-mcp-plan.md) · [铜铅整矿计划](l2-copper-lead-mcp-plan.md)

## 一、目标、隔离定位与基线组装规范

1. **核心目的**：解开 `CMP-06-02`（`8fc915f`）、`OBS-04-02`（`ab47b68`）与 `ACT-04-01` 之间的验收互锁——在隔离联合验收分支上，仅限定「单簇铜、机械干采、全新普通带、唯一接收建筑、无桥、无交叉、无复用、无外来同料流」场景，打通从 `CMP-06-02` 规划到 V3 预检、安全分段施工再到 `OBS-04-02` 显式计量的离线与后续实机闭环。
2. **严格隔离与不代签红线**：
   - 本方案全部 **7 件隔离增量代码仅存在于独立隔离验收分支及由该分支打包的专用临时 JAR，永不合入 `main`**，不设任何生产开关，与正式 `ACT-04-01` 零合入冲突；
   - 不改 `CMP-06-02`、`OBS-04-02`、`BEN-08-*`、`CMP-09-01` 已签文件；不解锁桥能力、不代签或提前核销任何旧卡、不替代 `OBS-04-02` 含桥、`CMP-06-02` 多接触及原卡其余门槛。
3. **唯一隔离基线组装顺序与零增量回归门禁**：
   - 以最新 `main`（`>= 48266cd`）为唯一底座，确定性叠入 `CMP-06-02 @ 8fc915f` 的 8 个 TS 文件与 `OBS-04-02 @ ab47b68` 的 4 个 Java 文件（严禁在旧分支反向合入 `main`，严禁改动派发分片或看板）；
   - **提交 A（零增量组合基线）**：叠入完成后、编写路径乙代码前，必须先跑通全量 TS `typecheck / build / test`（含 `industrialExecution.test.mjs`、`jointMiningSnapshot.test.mjs`、`miningRankingProfiles.test.mjs`）与 Java 全部 SelfCheck（含 `MiningLineSelfCheck`、`IndustrialMeterSelfCheck`、`IndustrialExecutionSelfCheck`）。

## 二、建前证据、普通带/核心口 K 信任根与硬前置闸门

1. 每副本重取母档、实例/世界、队伍、内容/JAR、规则、科技、原始范围、完整矿簇、库存池全部成员、物料、预占与建造队列。既有 `displayedSpeed`、`acceptItem` 与工业估算上界均不得签发逐口能力 `K`。
2. **普通带 / 入核单口 / 多口并发池批准证据信任根 Schema 与硬前置闸门**：
   - 隔离宿主仅从本机受控只读清单文件（仓外配置路径注入，禁止由调用参数传入 `K`）加载批准证据；最小 Schema 含：`schemaVersion: 1`、`gameVersion`、`contentDigest`、`rulesDigest`、`itemId: "copper"`、`coreBlock`、`conveyorBlock`、`entries[]`。
   - 每条 `entry` 绑定：`scope`（`"conveyor_segment"` | `"core_single_inlet"` | `"core_pool_concurrent"`）、`portOffsets`（相对核心坐标与方向数组）、`concurrentPortCount`、`conservativeRate`（精确有理数 `{numerator, denominator, unit: "item/s"}`）、`nominalRate`、`evidenceDigest`、`reviewDigest`、`auditSource`。
   - 服务端按当前快照精确版本/内容/规则指纹校验加载；客户端 `evidenceRef` 字符串自身无签发权。向 `CMP-06-02` 浮点结构投影时若不可二进制精确表示，须向下取保守值，并在 `forkAcceptance.ts` 终审以 `BigInt` 交叉乘复核精确不等式 `D_exact <= K_exact`。
   - **实机施工硬前置闸门**：任一所需作用域缺证或指纹不匹配时，能力恒为 `UNKNOWN`——此时仅准离线自检与只读物理预检，**严禁放行 `confirm` 或实机施工**，严禁用 `displayedSpeed` 或待测线后验净增倒填。
3. **旧流隔离与 6624 tick 窗口库存核算**：
   - 全图核查同池建筑周界、全部既有输入、队列、搬运/消费、库存及缓存。仅当证实隔离时允许 `E = 0`；存在外来同料流污染时本次独立计量直接拒收。
   - `frame` 窗口按 `6624` tick 核算，逐钻上界 `ceil(6624 * 有效格 * 速度上界 / 周期) * 每周期件数`（650、1 倍、1 件例为 `21+41+41+41+11+41 = 196`）；合计严格小于实测铜余量（不预支施工扣料）。

## 三、暂停态双阶段冻结衔接、两阶段失效与安全执行

1. **暂停态同现场双阶段冻结衔接（不改 06、不伪造 V2）**：
   - **阶段 1（V2 算法规划冻结）**：在游戏显式暂停态（`get_status().paused === true`、`queuedCount === 0`）下先冻结原生 V2 快照，调用固定版本 `CMP-06-02 @ 8fc915f` 的 `planMiningExpansion` 生成服务端候选集与算法证据（由宿主按冻结会话保管，禁止客户端上传布局或按 `[7]/[2]` 下标选取），按**规范逻辑布局指纹**定位目标候选。
   - **阶段 2（V3 施工预检冻结与零步进物理等价校验）**：紧接同一暂停态、零步进、零施工变更下发起 V3 `multi_cluster_v1` 冻结（接受单槽缓存被 `clear()`）；宿主对 V2 与 V3 快照做全量物理等价交叉校验——必须精确比对 `freezeRef.updateId`、`freezeRef.tickBits`、`bridgeInstanceId`、`worldSessionId`、`sectorId` 全等且 `paused === true`，并核验 `team`、核心与库存池成员及铜存量、目标包围盒、矿格坐标/矿种、静态地形/建筑占用、合法钻位集及投影 `oreClaims` 100% 一致（任何一项漂移立即拒收）。
   - 等价校验通过后以 V3 冻结执行 `checkJointMiningPlacements`，`executionDigest` 同时绑定 V2 算法规划证据摘要、V3 冻结摘要、逻辑布局指纹与分段清单。
2. **同帧原子绑定与两阶段失效边界**：
   - `IndustrialMiningSnapshot.java` 提供包内只读复核入口，供 `ForkAcceptanceLedger` 在**同一次 Arc 主线程回调**内校验 `Vars.state.isPaused()`、`dispatcher.captureSessionContext().sessionGeneration()`、V3 冻结有效性及 `checkJointMiningPlacements`，并原子锁存 `Anchor`，杜绝跨 RPC TOCTOU。
   - **`confirm` 前**严格受 V3 冻结 `TTL_MS = 60000` 约束；**`confirm` 成功后**转为以持久 `Anchor`（全框静物/矿层/建筑 `guard`、同池成员基线、初始铜存量、初始 `Vars.state.stats.coreItemCount`、分段清单）逐段扣除前段已验新增设施重验世界，解除 60 秒缓存对多段施工期的死锁（`paused=true` 仅约束建前冻结与确认，不约束分段施工恢复运行阶段）。
3. **跨入口互斥、重载清理、调用者令牌与零其他支出扣费**：
   - 隔离验收分支的 `PlanningExecutionHandlers.java` 显式拒绝原有规划施工写路由（`queue_candidate`、`confirm_industrial`、`execute_industrial_segment` 均返回 `ISOLATED_FORK_ACCEPTANCE_ONLY`），保证隔离期间唯一规划写入口为 `ForkAcceptanceLedger`；其他途径变动由 `Anchor` 全框/全池 `guard` 检出并立即锁止停机。
   - `MindustryMcpPlugin.java` 在 `resetObservationStateForCurrentSession()` 中按 `dispatcher` 维度显式调用 `PlanningExecutionHandlers.resetForkAcceptance(dispatcher, sessionId)` 清空活跃态；`ForkAcceptanceLedger` 自身每次调用同步核验四元组 `(sessionGeneration, worldSessionId, Vars.world.tiles == anchorTiles, teamId)`。
   - `confirm` 创建执行单时由服务端签发密码学随机不透明令牌 `ownerToken`，后续各段执行、查询与中止须严格校验 `ownerToken` 及 `(ownerToken, requestId)` 幂等键。
   - 施工顺序为先下游、再支带、最后钻头，逐段核验原生花费、实体 ID/足迹/朝向/健康与前后队列；**隔离环境严禁任何其他支出（必须严格为 0）**，按 `实存 == 初存 - 已验新增项原生缩放扣费 + 已证入库增量（仅限已建成目标钻头投产后的铜 coreItemCount 增量）` 闭环，偏差即停。

## 四、显式计量与 Fork 三案定位

1. 受信宿主调用 `start_line_meter` / `get_line_meter` / `stop_line_meter`，绑定 `worldSessionId`、真实执行 `planDigest`、`meterId`、`frame`、`core`、`items: ["copper"]` 及全部非核心实体。
2. 显式 `outletPlan` 严格遵循 `IndustrialLineMeter.java:137-180` 顶层 8 键白名单，`exactTargetRate: { numerator: 1, denominator: 1, unit: "item/s" }` 嵌套在 `outletPlan.inventory[i]` 内部；`mining.oreTiles` 与 `mining.claims` 对齐 `MiningLineProof.java:46-63` 键集。TS 核验读取 `window.handoffs[].direction` 时遵循 `MiningLineProof.java:232, 244, 357-360`（钻头与普通带恒为 `-1`，仅交叉器为实际方向，不得当朝向使用）。
3. 预热 `>= 1200` tick，连续三窗各 `>= 1800` tick，步长 `<= 6`、无缺帧、每窗 `>= ceil(D / 60)` 件、逐钻持续正出货；污染、断链、堵塞、战损或证据不足即拒收。
4. **Fork 三案（跨局一律以规范逻辑布局指纹定位，下列短哈希仅为旧对照参照号）**：
   - **A 案**（旧对照 `964936ff8759`）：6 钻 19/23 格、45 带 117 铜、51 边，`(143,50)` 东需 `114/65` 件/秒；两处双钻共首格 `(127,45)`、`(131,42)` 且单钻单接触，验多钻共干汇流。
   - **B 案**（旧对照 `953f0a3eacd0`）：6 钻 19 格、91 带 163 铜、97 边，四口需求 `36/65`、`24/65`、`30/65`、`24/65` 件/秒；在原版 `core-shard` 无窄口实机下仅作**四口分线几何与多口共池计量对照**，不宣称验证“窄口迫使分线”；真窄口仅在离线/受控证据下界满足“任意少于 4 口合法并线均超可用单口余量”时验证。
   - **C 案**（旧对照 `ef887d55ff1c`）：7 钻 21 格、38 带 122 铜、47 边，`(130,43)` 与 `(130,45)` 双接触触发 `MiningLineProof.java:229` `AMBIGUOUS_HANDOFF`；建前拒计量资格，物理预检单列。

## 五、精确 7 件隔离写集（永不合入 `main`）与离线验收

1. **隔离验收分支精确 7 件写集**（相对提交 A 零增量组合基线）：
   - `New`：`mcp-server/src/planning/forkAcceptance.ts`
   - `New`：`mcp-server/test/forkAcceptance.test.mjs`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/PlanningExecutionHandlers.java`
   - `New`：`bridge-mod/src/main/java/mindustrymcp/ForkAcceptanceLedger.java`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`
   - `New`：`bridge-mod/src/test/java/mindustrymcp/ForkAcceptanceSelfCheck.java`
2. **离线验收清单**：
   - 提交 A 零增量组合基线跑通全量 TS `typecheck / build / test` 与 Java 全部 SelfCheck；
   - 提交 B 精确 7 件覆盖：`forkAcceptance.test.mjs`（V2↔V3 同帧等价正例与 `updateId`/`tickBits`/`paused`/地形/库存/矿格漂移拒收、信任根 Schema 校验与缺证 `UNKNOWN` 阻断、`BigInt` 精确 `D<=K` 不等式、B 案受控真窄口 vs 无窄口分线、`outletPlan` 嵌套层级与 `direction=-1` 处理、C 案建前计量拒收、跨端 `ownerToken` 与幂等）及 `ForkAcceptanceSelfCheck`（同帧原子复核与 `Anchor` 锁存、`confirm` 前 60s TTL 过期拒收 vs `confirm` 后越过 60s 持久 `Anchor` 续段成功、封禁旧写路由返回 `ISOLATED_FORK_ACCEPTANCE_ONLY`、按 `dispatcher` 维度重载瞬时作废、零其他支出扣费偏差锁止、外来改动 `guard` 停机）；
   - 本次仅授权隔离分支离线实施与本地提交，**严禁合入 `main`、严禁启动游戏、严禁修改派发账本、严禁提前核销旧卡、严禁 `git push`**。

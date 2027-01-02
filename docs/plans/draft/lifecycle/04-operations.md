# 防守、单位、战役与维护 · 任务卡入库稿

> 类别：计划
> 说明：计划 · 待办任务
> 阶段：DRAFT · 本批 21 个任务包，101 张任务卡
> 维护说明：工作项、前置、文件或验收变化时，先重查原始证据和受影响依赖。

[本批登记数据](04-operations.json) · [工作项原表](../l1-l2-lifecycle-coverage.md) · [最初拆分](../l1-l2-lifecycle-cards.md) · [派发规则](../../../protocols/tooling-task-card.md)

## 适用范围

本批处理规划层防御、单位、阵地、调度、战役与维护。每次只接受已指定目标、授权范围与停止条件。

仅处理游戏内的可见事实与建议。L3 决定战略，默认不开启任何自动执行。需要现场行为时由本人在获准环境实测，禁止跳波、改存档或注入物资。

内部计算卡须通过具名输入输出接到前置读面，测试直接调用生产函数。至少回放一份带版本与来源的上游真实样例，再只改一个要素构造反例。只有合成样例时保留离线结果，并把现场衔接列为未验。复用现有能力，不另写遇到特殊样例才成立的求解逻辑。

每张卡只解决本项列出的缺口。阶段验收须合看原计划全部工作项和必选环境。待选工况、可选机制与替代分支只在明确采用时才加入该次实施计划，不能用不相关星球或场景的缺测一并封锁基础路径。

原工作项所列 L1 事实是检查来源的范围。各卡须指明本次实际使用的字段、可见资格、缺测和时效，不能把表中全部引用都当作硬依赖。文件顺序只列原依赖不能保证互斥时补上的前置。

战斗与单位场景均指 Mindustry 游戏。验收遵循[规划层附录](../../l2-lifecycle-roadmap.md)的原生记录口径。正式测试须关闭上帝模式、无限资源和作弊工具。调试及沙盒记录独立留存，受上帝工具污染的记录标记 GOD_MODE_CONTAMINATED。防御覆盖接敌前、整波、波间和下一波，进攻覆盖出发至交回或完成。

建前存档、隔离副本及样例按现有私有路径规范保存。任何脚本自测不连接游戏，不接触用户存档。脚本只读复验已有证据，实测仍须本人在授权的隔离环境亲自完成。新增动作、更广授权或外部接口不在本批范围内。

基线 `59fd790044fd7de01e773b9734d2451a7ec3b345`。候选文件以本批的任务卡为单位核对。正式登记限定为 `DRAFT / OPEN`，`gate2=null`，未分配人员或工作树，派发器应返回 `WAITING_GATE2`。本稿无实施、合入、推送或外部发布效力。

## 每卡共用的约束

- 单卡仅交付标题所列的行为与回归。所有输入都要核来源、单位、版本、适用星球与时窗。原生读取在 Arc 主线程进行，跨线程只传冻结值。看不到、测不到或样本缺失必须保留未知，不能按零值处理。缺失的必要条件阻止相关承诺。
- 计划内的工作项引用和对照卡用于追溯。硬依赖仅取“前置”一栏。若发现已核销卡完整覆盖需求，提交对照证据，由主控缩减或撤回并重接依赖。不以重复实现或空核销消除依赖。
- 路径为整文件候选，新增文件须先确认不存在，引用未来文件时必须等首创卡合入。只在独立工作树执行签核范围内的修改。超出路径、改变公开接口、许可、存档或测试门槛时先停。未列对外工具不新增，内部模块不得自行发送游戏命令。
- 以下命令是实施后的检查清单，当前没有执行未来代码。从任务工作树根目录按顺序运行，失败即停。使用 MSI PowerShell 7、Node.js 20 以上，Java 任务使用 Java 17 和获准的隔离 v160.9 构件，MINDUSTRY_JAR 取绝对路径。脚本自测仅用隔离夹具。
- 本人验收时提供可执行演示、输入、期望、实际、错误原因和复测记录。涉及游戏的另附隔离实测步骤。工业卡按[实机验收](../../../protocols/tooling-agent-workflow.md#25-工业布局与建造实机验收)实建、持续运转、独立核实终点收货。不得把模拟、预检、排队或安装成功当交付。
- 门 2 前按本批实际获准范围冻结独立计划，重新核定包级文档与逐卡写集。部分签核时将不同计划分包，保留旧决议及引用，禁止改动已签计划。本人实测放行前不合入或核销。

## 任务包导航

| 任务包 | 交付范围 | 卡号 |
|---|---|---|
| `CMP-24` | 可见敌情、移动路径与保护约束 | [CMP-24-01](#cmp-24-01)、[CMP-24-02](#cmp-24-02)、[CMP-24-03](#cmp-24-03)、[CMP-24-04](#cmp-24-04) |
| `CMP-25` | 游戏炮塔射界、有效伤害与防线形状 | [CMP-25-01](#cmp-25-01)、[CMP-25-02](#cmp-25-02)、[CMP-25-03](#cmp-25-03)、[CMP-25-04](#cmp-25-04) |
| `KNW-08` | 防御机制的版本与适用对象 | [KNW-08-01](#knw-08-01)、[KNW-08-02](#knw-08-02)、[KNW-08-03](#knw-08-03)、[KNW-08-04](#knw-08-04)、[KNW-08-05](#knw-08-05) |
| `BEN-20` | 防守候选的隔离对照 | [BEN-20-01](#ben-20-01)、[BEN-20-02](#ben-20-02)、[BEN-20-03](#ben-20-03)、[BEN-20-04](#ben-20-04)、[BEN-20-05](#ben-20-05) |
| `CMP-26` | 建筑修复、单位治疗和支援效果 | [CMP-26-01](#cmp-26-01)、[CMP-26-02](#cmp-26-02)、[CMP-26-03](#cmp-26-03)、[CMP-26-04](#cmp-26-04)、[CMP-26-05](#cmp-26-05)、[CMP-26-06](#cmp-26-06) |
| `LOG-08` | 防线供给、储备与恢复 | [LOG-08-01](#log-08-01)、[LOG-08-02](#log-08-02)、[LOG-08-03](#log-08-03)、[LOG-08-04](#log-08-04)、[LOG-08-05](#log-08-05) |
| `CMP-27` | 波前工时、多波候选与逐波复核 | [CMP-27-01](#cmp-27-01)、[CMP-27-02](#cmp-27-02)、[CMP-27-03](#cmp-27-03)、[CMP-27-04](#cmp-27-04)、[CMP-27-05](#cmp-27-05) |
| `CMP-28` | 单位编制、生产与实际到达 | [CMP-28-01](#cmp-28-01)、[CMP-28-02](#cmp-28-02)、[CMP-28-03](#cmp-28-03)、[CMP-28-04](#cmp-28-04)、[CMP-28-05](#cmp-28-05)、[CMP-28-06](#cmp-28-06)、[CMP-28-07](#cmp-28-07)、[CMP-28-08](#cmp-28-08)、[CMP-28-09](#cmp-28-09)、[CMP-28-10](#cmp-28-10) |
| `LOG-09` | 升级输入、装配队列与运输 | [LOG-09-01](#log-09-01)、[LOG-09-02](#log-09-02) |
| `BEN-21` | 双星单位生产和补员实测 | [BEN-21-01](#ben-21-01)、[BEN-21-02](#ben-21-02)、[BEN-21-03](#ben-21-03) |
| `CMP-29` | 可见目标、前沿阵地与补给 | [CMP-29-01](#cmp-29-01)、[CMP-29-02](#cmp-29-02)、[CMP-29-03](#cmp-29-03)、[CMP-29-04](#cmp-29-04)、[CMP-29-05](#cmp-29-05)、[CMP-29-06](#cmp-29-06)、[CMP-29-07](#cmp-29-07) |
| `ACT-11` | 阵地推进的确认、停止与移交 | [ACT-11-01](#act-11-01)、[ACT-11-02](#act-11-02)、[ACT-11-03](#act-11-03) |
| `ACT-12` | 可控成员、编队移动与失联处理 | [ACT-12-01](#act-12-01)、[ACT-12-02](#act-12-02)、[ACT-12-03](#act-12-03) |
| `CMP-30` | 集结、协同与补员路线 | [CMP-30-01](#cmp-30-01)、[CMP-30-02](#cmp-30-02)、[CMP-30-03](#cmp-30-03)、[CMP-30-04](#cmp-30-04)、[CMP-30-05](#cmp-30-05)、[CMP-30-06](#cmp-30-06)、[CMP-30-07](#cmp-30-07)、[CMP-30-08](#cmp-30-08) |
| `BEN-22` | 编组和有限行动的现场证据 | [BEN-22-01](#ben-22-01)、[BEN-22-02](#ben-22-02)、[BEN-22-03](#ben-22-03)、[BEN-22-04](#ben-22-04) |
| `ACT-13` | 有限授权下的游戏动作与留守条件 | [ACT-13-01](#act-13-01)、[ACT-13-02](#act-13-02)、[ACT-13-03](#act-13-03)、[ACT-13-04](#act-13-04)、[ACT-13-05](#act-13-05) |
| `CAM-05` | 科技与跨区供给的计划依据 | [CAM-05-01](#cam-05-01)、[CAM-05-02](#cam-05-02)、[CAM-05-03](#cam-05-03)、[CAM-05-04](#cam-05-04)、[CAM-05-05](#cam-05-05)、[CAM-05-06](#cam-05-06) |
| `CMP-31` | 分期推进与战损恢复 | [CMP-31-01](#cmp-31-01)、[CMP-31-02](#cmp-31-02)、[CMP-31-03](#cmp-31-03)、[CMP-31-04](#cmp-31-04) |
| `BEN-24` | 全局衔接、受限运行与验收清单 | [BEN-24-01](#ben-24-01)、[BEN-24-02](#ben-24-02)、[BEN-24-03](#ben-24-03)、[BEN-24-04](#ben-24-04)、[BEN-24-06](#ben-24-06)、[BEN-24-05](#ben-24-05) |
| `BEN-23` | 历史回放、校准与退役验证 | [BEN-23-01](#ben-23-01)、[BEN-23-02](#ben-23-02)、[BEN-23-03](#ben-23-03)、[BEN-23-04](#ben-23-04) |
| `GOV-05` | 规划能力的交接和扩展约束 | [GOV-05-01](#gov-05-01)、[GOV-05-02](#gov-05-02) |

## 阶段衔接与整体验收

下表沿用计划原文。各卡可以先交付可独立验证的部分，整阶段验收仍须满足表中前提。涉及多选一路的场景时，须保留已选分支及其通过证据。未选分支无权借用该结论。

| 阶段 | 原计划前提 | 整体验收 |
|---|---|---|
| F1 敌情、波次和保护对象 | A2、A3 | 同图放置新墙后重算路线，用原生实际路径核对；不能把观测盲区当安全区。 |
| F2 炮塔选型、射界和有效伤害 | F1，实建需该星可用供料链 | 同预算比较集中火力和分散覆盖。空军绕行、快速穿越与重甲目标必须能改变评价。 |
| F3 墙体、通道和纵深 | F1、F2 | 比较厚墙、分层墙和刻意留口。若敌人改道直达电站或我方援军被堵，标出代价。 |
| F4 修理、再生与自动重建 | F3、对应电力或气体链 | 50 生命的墙先受 60 伤害再遇 20 修理仍已毁。受损单位仅靠建筑修理投影不得回血，送至合格维修设施后核实际血量变化。 |
| F5 超速、力场、反弹与拦截 | F2、F3、该星公用工程 | 同预算增加一座支援设施，对照普通弹、不可拦截攻击与过载间隙。禁止把互斥或不可叠加的效果相乘。 |
| F6 持续供弹、供液和战时供电 | F2，实建基础供弹用 C1 或 D2 的已验线路，按弹种补齐所需工艺，联合供给接 E1，支援另接 F4/F5 | 首波满弹能过、第二波断供的布局必须被识别，报告第一座停火炮、时间及证据。 |
| F7 自动布防与多波实战 | F3、F6，按场景接入 F4/F5 | 使用同建前档比较有无支援两案。保护对象先毁即失败，即使全歼也不得宣称守住。 |
| G1 单位能力与编制需求 | A2、A3 | 同一兵种在无水路、无出口和单位上限已满场景分别返回明确原因。 |
| G2 蓝星单位工厂与逐级重构 | G1、C1，按等级接入 C3–C5 | 一批低阶单位部分升级，升级输入不得同时列为前线可用兵力。验证海军实际出海。 |
| G3 红星制造、再制造与装配 | G1、D2，高阶需 D3–D5 | 比较原料足但缺一个载荷、装配口受阻与正常成品离厂，记录首个不能推进的环节。 |
| G4 编队交付、补员与前线基地 | G2 或 G3，另需 E1，前线保障接 F6 | 前线不断损失且工厂持续开工时，若补员赶不上仍需明确报告缺口，不能提前宣布集结。 |
| H1 可见敌情与进攻可达性 | F1，机动方案另接 G1 | 地形可通但不可施工、可造炮但目标不可攻击、未知威胁三类结果须分别表达。 |
| H2 远程炮位与阵地火力 | H1、F2、F6 | 几何上在射程内但原生不能索敌或总被拦截时，不得承诺能摧毁目标。 |
| H3 前沿工事、补给线与工程支援 | H1、F3、F6、E4 | 前方具备建造条件但施工期会抽空本部防御弹药时，拒绝原案并提出低耗替代。 |
| H4 阵地推进、目标复核与接管 | H2、H3，机动协同接 I2、I3 | 目标失效、阵地掉电、后方遇袭和任务完成各跑一例。不得擅自改攻其他目标或拆除旧线。 |
| I1 能力探测、选择与编组 | G1、A4 | 混选可控、不可控、失效及不支持命令的单位，只向有权且支持者发令，并逐项报告。 |
| I2 集结、路线与队形 | I1，敌区路线接 H1 | 混合快慢单位穿狭口，领队抵达不能代替整队抵达。堵塞后给出重集合点。 |
| I3 多组协同与交战意图 | I2、F2、G4 | 目标消失、某组未到、单位上限变化时按条件暂停或回报；不向未经许可的目标续发命令。 |
| I4 撤退、轮换与补员 | I2，补员接 G4，单位治疗接 F4 的单位维修部分 | 6 台中 1 台被玩家接管、另 1 台失联，可用仅 4 台。失联不判阵亡，重现后复核归属，补员以实际抵达为准。 |
| I5 有限授权下的攻防联动 | I3、I4、H4、F7 | 出击途中本部受到新波次威胁，检查预设留守底线和中止响应。未授权撤退动作时只停发和报告。 |
| J1 科技条件与阶段投资 | A2、A3，完整投资比较另接 E3 | 一项科技能降本但研究会耗尽首波储备，应明确报冲突，不触发研究。 |
| J2 跨区物流与多基地预算 | J1、E4，需原生区间事实 | 调出后原区跌破最低库存、目标区未收到、数据过期时不承诺供货；单区规划仍可独立运行。 |
| J3 整局演进、战损与接管 | E5、F7、G4，进攻场景接 I5 | 人为改线后重新观测，旧布局停止执行，玩家保留的线路不被覆盖，逐项核复产时间与损失。 |
| J4 模型校准、回归与退役 | A4 后即启动，随各篇扩充 | 改变一项配方或弹药行为，只让相关依赖失效。旧报告仍按历史版本解释，新版本未复验项报告未知。 |
| J5 整体验收、维护交接与扩展边界 | J3、J4、A5，跨区场景另接 J2 | 同一套任务分别在完整能力、缺关键读数和受限权限下运行，结果能指出哪些环节仍可信，哪些必须停在建议阶段。 |

## CMP-24　可见敌情、移动路径与保护约束

<a id="cmp-24-01"></a>

### CMP-24-01　按观察者和时间区分当前可见敌群与历史位置

`CMP → CMP-ROUTE → CMP-24 → CMP-24-01` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-F1-01](../l1-l2-lifecycle-coverage.md#l2-f1-01)

**前置**　[OBS-07-03](02-native.md#obs-07-03)、[CMP-17-03](03-production.md#cmp-17-03)、[KNW-07-01](03-production.md#knw-07-01)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 OBS-01-04、CMP-02-02 的可用范围。有聚合威胁与规则预测。补按己方视野的可见群、特性及失视撤销。

**本卡交付**　将可见实体关联到当版移动方式、速度、射程、护甲和特殊能力。当前分组与历史最后所见各自标时，明确观察边界。

**边界**　只读游戏内合法视野，无全图探测。未知特性保持缺项。

**通过条件**　同一对象多次出现只计一次。失视后退出当前可见组，重现时按实体代次重新核对，未知区域不可视作没有敌人。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/visibleThreats.ts`
- 新增 `mcp-server/test/visibleThreats.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/visibleThreats.test.mjs
```

**本人验收**　本人切换同一队伍可见范围，检查分组变化和上一观测时间。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-24-02"></a>

### CMP-24-02　将波次规则预测与实际可见的敌厂出兵分开

`CMP → CMP-ROUTE → CMP-24 → CMP-24-02` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-F1-02](../l1-l2-lifecycle-coverage.md#l2-f1-02)

**前置**　[CMP-24-01](#cmp-24-01)、[OBS-08-01](02-native.md#obs-08-01)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 CMP-02-02 的可用范围。流场覆盖地面、腿、海，空路近似。悬浮与可见敌厂持续出兵另验。

**本卡交付**　分别登记规则允许的波次区间和可见敌厂实际出厂事件，保留来源、可信时间范围和可能重复的身份。

**边界**　不干预自然波次或读取隐藏队列，预测不当实测。

**通过条件**　同一单位被重复观测不重复加算。仅看见工厂不推定下一台何时出厂。无规则读取时不编造波号。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/threatSources.ts`
- 新增 `mcp-server/test/threatSources.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/threatSources.test.mjs
```

**本人验收**　本人查看隔离场景中波次与工厂同时出现的记录，抽掉出厂事件后复核。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-24-03"></a>

### CMP-24-03　按移动域标注路径的可证范围

`CMP → CMP-ROUTE → CMP-24 → CMP-24-03` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-F1-02](../l1-l2-lifecycle-coverage.md#l2-f1-02)

**前置**　[CMP-24-01](#cmp-24-01)、[CMP-02-02](../../dispatch/CMP.json)、[CMP-16-02](01-foundation.md#cmp-16-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 CMP-02-02 的可用范围。流场覆盖地面、腿、海，空路近似。悬浮与可见敌厂持续出兵另验。

**本卡交付**　分别消费地面、腿式和海面原生路径，给悬浮与空路标出近似或缺证。按地图更新号绑定候选路线和未知区段。

**边界**　不可把直线距离当作原生已通行证明，不读取未授权敌方位置。

**通过条件**　同一水陆交界与新增墙体在不同移动域给出不同结果，路径不可证和确认不通分别返回。原路径跨更新不得继续使用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/movementDomains.ts`
- 新增 `mcp-server/test/movementDomains.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/movementDomains.test.mjs
```

**本人验收**　本人在同一地图放置一段新墙，对比各移动类型原生路径与规划近似。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-24-04"></a>

### CMP-24-04　逐对象核实守备范围、期限与可接受损失

`CMP → CMP-ROUTE → CMP-24 → CMP-24-04` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-F1-03](../l1-l2-lifecycle-coverage.md#l2-f1-03)

**前置**　[CMP-11-01](01-foundation.md#cmp-11-01)、[CMP-24-02](#cmp-24-02)、[CMP-17-02](03-production.md#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**复用与核对**　先核 BEN-02-03 的可用范围。缺明确的保护清单、各自守备期限和可接受损失。

**本卡交付**　从调用方明确的核心、工厂、电网、出兵口、走廊和存活清单生成约束，逐项定位保护期限、最低服务和损失上限。

**边界**　不自动指定保护目标或把守波目标改成清敌。

**通过条件**　对象不存在、期限缺失、重叠约束互相矛盾时分别返回理由。必须存活者被毁时其他指标不得冲抵。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/protectionObligations.ts`
- 新增 `mcp-server/test/protectionObligations.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/protectionObligations.test.mjs
```

**本人验收**　本人交换必须存活与允许损失的对象，对照同一段战况的结论。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-25　游戏炮塔射界、有效伤害与防线形状

<a id="cmp-25-01"></a>

### CMP-25-01　按目标经过时间核算炮塔可开火窗口

`CMP → CMP-CALC → CMP-25 → CMP-25-01` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-F2-01](../l1-l2-lifecycle-coverage.md#l2-f2-01)

**前置**　[CMP-24-03](#cmp-24-03)、[CMP-24-04](#cmp-24-04)、[OBS-07-04](02-native.md#obs-07-04)

**原工作项关联的 L1 事实**　[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 CMP-02-02、OBS-01-04 的可用范围。已有射程和就绪状态。补首发、转向、齐射与冷却形成的开火机会。

**本卡交付**　将可攻击类型、内外射程、当前朝向、转向时间、首次延迟、齐射节拍和冷却映射到目标经过区间。

**边界**　只算机会，不保证有弹、命中或造成伤害。

**通过条件**　同一路径慢目标能触发首发，快目标可能先离开。进入最小射程盲区和不支持的空中目标均无对应开火机会。

**对照**　同一敌人在两座塔的射界同时停留 2 秒，两塔各自有 2 秒窗口，行程停留仍为 2 秒。目标不可见或墙破改道时重新切分。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/turretFiringWindows.ts`
- 新增 `mcp-server/test/turretFiringWindows.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/turretFiringWindows.test.mjs
```

**本人验收**　本人用同一炮位变更速度和朝向，手算第一发时间及窗口内机会数。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-25-02"></a>

### CMP-25-02　按目标剩余生命核算有效伤害

`CMP → CMP-CALC → CMP-25 → CMP-25-02` · 内部计算 · 联合依赖第 23 层

**工作项**　[L2-F2-03](../l1-l2-lifecycle-coverage.md#l2-f2-03)

**前置**　[CMP-25-01](#cmp-25-01)、[KNW-08-01](#knw-08-01)、[OBS-08-03](02-native.md#obs-08-03)

**原工作项关联的 L1 事实**　[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**复用与核对**　先核 CMP-02-02 的可用范围。名义伤害与路径可复用。缺命中复算、共享目标去重和过杀扣除。

**本卡交付**　按时间和实体对齐实际命中样例与路径采样，基于原生护甲和伤害语义扣除无效命中、同一事件重复计数及过杀。

**边界**　估计与实测分列，缺原生作用规则时不外推击毁。

**通过条件**　剩余 20 生命的对象同窗承受两次有效 15，记入生命损失至多 20。多目标穿透逐个验资格，重甲与快速穿越结果可区分。

**对照**　单目标同一发只分给一个实体。溅射、穿透逐发列受影响集合。命中率无依据时只报上下界，盾、状态和链式反应分情景复算。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/effectiveHitEstimate.ts`
- 新增 `mcp-server/test/effectiveHitEstimate.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/effectiveHitEstimate.test.mjs
```

**本人验收**　本人抽查单体和共享目标的逐次明细，去掉命中来源后检查降级。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-25-03"></a>

### CMP-25-03　为墙、门和缺口保留己方通路

`CMP → CMP-CALC → CMP-25 → CMP-25-03` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-F3-01](../l1-l2-lifecycle-coverage.md#l2-f3-01)

**前置**　[CMP-25-02](#cmp-25-02)、[CMP-24-03](#cmp-24-03)、[CMP-16-02](01-foundation.md#cmp-16-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**复用与核对**　先核 CMP-01-03、CMP-02-02 的可用范围。补墙门组合、己方通路、维修通路和出口约束。

**本卡交付**　按大小墙、分层墙、门与留口生成占地约束，逐一核对己方单位、建造者、维修者和出兵口能否通过。

**边界**　只判占地和通行，不把友军通路当敌军寻路证据。

**通过条件**　一格门可放但特定单位无法通过时应拒绝该路线。阻断维修后路或出厂口须定位到具体墙段。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/defensePassages.ts`
- 新增 `mcp-server/test/defensePassages.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/defensePassages.test.mjs
```

**本人验收**　本人改变门和缺口位置，用不同单位对照真实可达性。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-25-04"></a>

### CMP-25-04　墙体变化后重算接敌顺序与第二防线

`CMP → CMP-CALC → CMP-25 → CMP-25-04` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-F3-03](../l1-l2-lifecycle-coverage.md#l2-f3-03)

**前置**　[CMP-25-03](#cmp-25-03)、[KNW-08-02](#knw-08-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**复用与核对**　先核 CMP-02-02 的可用范围。可读当前流场，不能替代改变阵形和破墙后的路径复算。

**本卡交付**　逐阵形计算当前路线、首处接触与指定墙段破坏后的候选新路径，标明直达电站、绕过防线或堵住己方援军的代价。

**边界**　不主动拆墙或改变真实世界。防守底线按调用方清单逐项复核。

**通过条件**　同图比较厚墙、分层墙、留口三案，破墙后不能继续引用旧路线。未经原生复核的改道保留近似标识。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/defenseBreachPaths.ts`
- 新增 `mcp-server/test/defenseBreachPaths.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/defenseBreachPaths.test.mjs
```

**本人验收**　本人比较三案的原生路径，并在自然破墙后核对改道位置。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## KNW-08　防御机制的版本与适用对象

<a id="knw-08-01"></a>

### KNW-08-01　按原生弹种核实伤害方式与合法目标

`KNW → KNW-CORE → KNW-08 → KNW-08-01` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-F2-02](../l1-l2-lifecycle-coverage.md#l2-f2-02)

**前置**　[KNW-07-01](03-production.md#knw-07-01)、[OBS-08-03](02-native.md#obs-08-03)、[OBS-07-04](02-native.md#obs-07-04)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 CMP-02-02 的可用范围。缺按弹种、状态、对空与反导的原生效果表。

**本卡交付**　按版本和弹种记录单体、穿透、范围、持续光束及状态持续行为，分别核对地面、空中和来袭物资格。

**边界**　从现有原生来源取值，未提供的效果列出所缺读面，不补静态数表。

**通过条件**　能打空中单位不推出可拦截导弹。更换弹种后目标资格与效果重新校验。缺作用依据只保留已验证部分。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/projectileApplicability.ts`
- 新增 `mcp-server/test/projectileApplicability.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/projectileApplicability.test.mjs
```

**本人验收**　本人查询同塔两种弹药和一个不兼容目标，沿来源核对作用条件。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="knw-08-02"></a>

### KNW-08-02　按墙型和弹种核验阻挡、吸收及反弹例外

`KNW → KNW-CORE → KNW-08 → KNW-08-02` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-F3-02](../l1-l2-lifecycle-coverage.md#l2-f3-02)、[L2-F5-03](../l1-l2-lifecycle-coverage.md#l2-f5-03)

**前置**　[KNW-08-01](#knw-08-01)、[CMP-25-03](#cmp-25-03)

**原工作项关联的 L1 事实**　[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　缺逐墙型防护、反弹和弹种例外的原生机制证据。

**本卡交付**　核实适用墙体、护盾墙与来袭物的原生接触行为，逐项区分阻挡、吸收、反弹和不适用。

**边界**　只核墙体本身。投影护盾和主动拦截另验。

**通过条件**　同墙普通弹与不可反弹弹种分别核实。有概率的反弹不计为必然免伤，反弹与吸收不能重复获益。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/wallResponseRules.ts`
- 新增 `mcp-server/test/wallResponseRules.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/wallResponseRules.test.mjs
```

**本人验收**　本人对照两个有原生来源的弹种，回查同一墙体的命中与生命变化。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="knw-08-03"></a>

### KNW-08-03　单独核实裂解对可拦截来袭物的作用

`KNW → KNW-CORE → KNW-08 → KNW-08-03` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-F5-03](../l1-l2-lifecycle-coverage.md#l2-f5-03)

**前置**　[KNW-08-01](#knw-08-01)、[CMP-25-04](#cmp-25-04)

**原工作项关联的 L1 事实**　[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　反弹、裂解和震爆分别测。“逆向投影”只保留为未决别名。

**本卡交付**　逐一核对裂解的允许来袭物、开火节拍、有效作用和未能拦截的例外，保留实际事件证据。

**边界**　保持“逆向投影”为待确认别名，不自动映射到具体方块。

**通过条件**　相同轨迹换为不可拦截类型后不得仍记为有效。已被墙体处理的同一事件不得重复抵扣。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/pointDefenseEligibility.ts`
- 新增 `mcp-server/test/pointDefenseEligibility.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/pointDefenseEligibility.test.mjs
```

**本人验收**　本人对比可拦截与不可拦截两类记录，核实来袭物身份和去向。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="knw-08-04"></a>

### KNW-08-04　单独核实震爆塔的作用时机与例外

`KNW → KNW-CORE → KNW-08 → KNW-08-04` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-F5-03](../l1-l2-lifecycle-coverage.md#l2-f5-03)

**前置**　[KNW-08-01](#knw-08-01)、[CMP-25-04](#cmp-25-04)

**原工作项关联的 L1 事实**　[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　反弹、裂解和震爆分别测。“逆向投影”只保留为未决别名。

**本卡交付**　按本版真实触发条件和范围核对震爆塔在同一时段对多枚来袭物的作用，列出未触发、冷却和作用例外。

**边界**　不倒推隐藏单位位置，不据未识别的别名启用设施。

**通过条件**　同一来袭物多帧出现只核一次。触发前后和超出范围的记录应有区别，禁止复制裂解的适用表。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/shockwaveEligibility.ts`
- 新增 `mcp-server/test/shockwaveEligibility.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/shockwaveEligibility.test.mjs
```

**本人验收**　本人按原生记录逐个核对同一波来袭物和实际触发时点。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="knw-08-05"></a>

### KNW-08-05　逐设施确认原生索敌与有效目标类型

`KNW → KNW-CORE → KNW-08 → KNW-08-05` · 内部计算 · 联合依赖第 23 层

**工作项**　[L2-H2-01](../l1-l2-lifecycle-coverage.md#l2-h2-01)

**前置**　[KNW-08-01](#knw-08-01)、[CMP-29-01](#cmp-29-01)、[CMP-25-01](#cmp-25-01)

**原工作项关联的 L1 事实**　[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 OBS-01-04 的可用范围。补双星远程设施对指定目标的索敌及命中条件。

**本卡交付**　从星球实际可用内容和原生目标规则核对蓝星浪涌、厄兆、红星创伤等设施，分别列建筑、单位及不支持类型的证据。

**边界**　展示名称只用于检查样本。以真实内容标识和能力为准，不主动开火。

**通过条件**　只有射程覆盖但原生不索敌时不得报告能攻击。跨星球同名、未解锁或版本不符须保留拒绝原因。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/siegeTargetRules.ts`
- 新增 `mcp-server/test/siegeTargetRules.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/siegeTargetRules.test.mjs
```

**本人验收**　本人按所选星球查两种目标，核对真实索敌、实际发射及命中记录。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## BEN-20　防守候选的隔离对照

<a id="ben-20-01"></a>

### BEN-20-01　同预算实测集中与分散防御的差别

`BEN → BEN-EVAL → BEN-20 → BEN-20-01` · 验证 · 联合依赖第 24 层

**工作项**　[L2-F1-02](../l1-l2-lifecycle-coverage.md#l2-f1-02)、[L2-F2-03](../l1-l2-lifecycle-coverage.md#l2-f2-03)

**前置**　[CMP-25-02](#cmp-25-02)、[CMP-24-03](#cmp-24-03)、[BEN-17-02](03-production.md#ben-17-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**适用条件**　按所选星球附合法供给链的实建记录。缺目标样本时保留未验。

**复用与核对**　先核 CMP-02-02 的可用范围。流场覆盖地面、腿、海，空路近似。悬浮与可见敌厂持续出兵另验。

**本卡交付**　按同一建前档、预算和合法供给比较集中火力与分散覆盖。分别整理空中绕行、快速经过、重甲目标的实际路径和有效损失。

**边界**　只核实战对照，不更改波次或刷出单位。

**通过条件**　变更墙体后重核原生路径。范围重叠不等同有效命中。任一目标样本缺失则该类不报已验证。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-turret-layout-comparison.mjs`
- 新增 `evaluation/fixtures/turret-layout-comparison.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-turret-layout-comparison.mjs --selftest
```

**本人验收**　本人在两个隔离副本正常施工并运行，对照自然出现的三类目标与实际受损记录。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-20-02"></a>

### BEN-20-02　同预算只增加一种支援设施的效果对照

`BEN → BEN-EVAL → BEN-20 → BEN-20-02` · 验证 · 联合依赖第 28 层

**工作项**　[L2-F5-01](../l1-l2-lifecycle-coverage.md#l2-f5-01)、[L2-F5-02](../l1-l2-lifecycle-coverage.md#l2-f5-02)、[L2-F5-03](../l1-l2-lifecycle-coverage.md#l2-f5-03)

**前置**　[CMP-26-05](#cmp-26-05)、[CMP-26-06](#cmp-26-06)、[KNW-08-02](#knw-08-02)、[KNW-08-03](#knw-08-03)、[KNW-08-04](#knw-08-04)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　先核 PWR-02-01 的可用范围。补超速适用对象、叠加规则、供弹和冷却峰值。

**本卡交付**　在共同预算和建前条件下分别比较反弹墙、增益、力场、裂解和震爆的适用样本，逐场只变化一个支援因素。

**边界**　这是支援设施横向复验，未采用支援的基础防御不依赖本卡。

**通过条件**　普通弹、不可拦截来袭物及过热空窗均需单独记录。互斥或不可叠加的效果不得乘算或重复计作减伤。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-support-effect-isolation.mjs`
- 新增 `evaluation/fixtures/support-effect-isolation.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-support-effect-isolation.mjs --selftest
```

**本人验收**　本人在已具备条件的副本逐项实建，按自然波次比较受击、剩余生命和材料代价。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-20-03"></a>

### BEN-20-03　先用一波实战核验每个保护对象

`BEN → BEN-EVAL → BEN-20 → BEN-20-03` · 验证 · 联合依赖第 30 层

**工作项**　[L2-F7-03](../l1-l2-lifecycle-coverage.md#l2-f7-03)、[L2-F6-01](../l1-l2-lifecycle-coverage.md#l2-f6-01)

**前置**　[CMP-27-03](#cmp-27-03)、[OBS-08-04](02-native.md#obs-08-04)、[OBS-09-02](02-native.md#obs-09-02)

**原工作项关联的 L1 事实**　[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)、[L1-10-02](../l1-l2-lifecycle-coverage.md#l1-10-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。

**复用与核对**　先核 BEN-02-03、BEN-01-04、OBS-01-04、KNW-01-02 的可用范围。真实守波未据此验证。单波先行，保留多波损失与波间只读建议。

**本卡交付**　对齐建前存档、本人获准施工记录、真实开波、首个受损对象和单波结束后的存活与剩余服务。

**边界**　仅验一波，不以局部结果替代整局通关。

**通过条件**　保护对象先毁即失败，即使清敌完成。观测缺失、局次变化或未自然结束时不得记成通过。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-single-wave-protection.mjs`
- 新增 `evaluation/fixtures/single-wave-protection.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-single-wave-protection.mjs --selftest
```

**本人验收**　本人在隔离档实际施工，保持正常波次运行，按时点核实保护目标和末端补给。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-20-04"></a>

### BEN-20-04　同一建前档逐波比较基础防线与支援防线

`BEN → BEN-EVAL → BEN-20 → BEN-20-04` · 验证 · 联合依赖第 31 层

**工作项**　[L2-F7-03](../l1-l2-lifecycle-coverage.md#l2-f7-03)、[L2-F6-03](../l1-l2-lifecycle-coverage.md#l2-f6-03)

**前置**　[BEN-20-03](#ben-20-03)、[CAM-03-04](02-native.md#cam-03-04)

**原工作项关联的 L1 事实**　[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)、[L1-10-02](../l1-l2-lifecycle-coverage.md#l1-10-02)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。 仅需实际选择的支援机制有证，横向全套复验不阻塞此对照。

**复用与核对**　先核 BEN-02-03、BEN-01-04、CMP-05-02、LOG-01-02 的可用范围。真实守波未据此验证。单波先行，保留多波损失与波间只读建议。

**本卡交付**　对齐两份独立副本的初始条件，逐波核首座停火炮、缺弹时间、累计损失及恢复，记录有无指定支援的差异与不可比项。

**边界**　仅在对照场景要求对应支援证据。复用获准副本，不覆盖原始存档。

**通过条件**　首波过关、次波断供须明确失败点。缺任一必要记录不能宣称支援有效，同名不同来源的存档不得配对。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-multi-wave-defense-evidence.mjs`
- 新增 `evaluation/fixtures/multi-wave-defense-evidence.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-multi-wave-defense-evidence.mjs --selftest
```

**本人验收**　本人从相同建前档分别施工，至少持续两个自然波次，检查保护对象和每波补给。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-20-05"></a>

### BEN-20-05　用可手算的六秒样例复核弹药与伤害上限

`BEN → BEN-EVAL → BEN-20 → BEN-20-05` · 验证 · 联合依赖第 26 层

**工作项**　[L2-F6-01](../l1-l2-lifecycle-coverage.md#l2-f6-01)、[L2-F6-03](../l1-l2-lifecycle-coverage.md#l2-f6-03)

**前置**　[LOG-08-03](#log-08-03)、[CMP-25-02](#cmp-25-02)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)

**复用与核对**　先核 OBS-01-04、KNW-01-02、CMP-05-02、LOG-01-02 的可用范围。用途和炮塔状态可复用。缺逐发消耗、末端缓冲、实装和间隔核算。

**本卡交付**　按计划附录的假设逐秒复算两炮、额外空仓炮、增加初始库存和独立末段四案，保留每次到货、发射、剩余库存与有效削减。

**边界**　固定参数仅作独立验算。不得当作原生射速、命中率或真实防御能力。

**通过条件**　每发扣 15，目标生命 170。四案发射上限依次为 10、10、12、12，伤害上限为 150、150、180、180，单目标有效削减不超过 170。第三案隔 3 秒再战仅 9 发、135。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-six-second-ammo-bound.mjs`
- 新增 `evaluation/fixtures/six-second-ammo-bound.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-six-second-ammo-bound.mjs --selftest
```

**本人验收**　本人重放每秒先补给后开火的明细，增加一座同型空仓炮，复核为何没有增加总弹量。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## CMP-26　建筑修复、单位治疗和支援效果

<a id="cmp-26-01"></a>

### CMP-26-01　按事件先后核算仍存活建筑的有效维修

`CMP → CMP-CALC → CMP-26 → CMP-26-01` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-F4-01](../l1-l2-lifecycle-coverage.md#l2-f4-01)、[L2-F4-02](../l1-l2-lifecycle-coverage.md#l2-f4-02)

**前置**　[CMP-25-04](#cmp-25-04)、[ACT-09-02](02-native.md#act-09-02)、[OBS-08-03](02-native.md#obs-08-03)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　先核 CMP-01-03、ACT-03-01、PWR-02-01 的可用范围。需按星球区分维修、拆除、重建及通行工时，不能自动覆写。

**本卡交付**　按建筑代次、当前生命和原生脉冲顺序处理蓝星修理器、修理投影与红星再生投影器，报告实际可修部分和摧毁时点。

**边界**　不复活已毁建筑，不向单位提供建筑维修。

**通过条件**　生命 50 先受 60 再修 20 仍为已毁。先修再受击须按生命上限重算。事件顺序缺失则不给确定存活。

**对照**　同一 tick 内也按原生事件次序处理。顺序无法证明且会改变生死时保留两种结果，重建沿用新实体身份。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/buildingRepairTimeline.ts`
- 新增 `mcp-server/test/buildingRepairTimeline.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/buildingRepairTimeline.test.mjs
```

**本人验收**　本人切换受击与维修顺序，逐帧核对最大生命、有效维修和摧毁读数。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-26-02"></a>

### CMP-26-02　核对维修覆盖、重叠与断供时的脉冲

`CMP → CMP-CALC → CMP-26 → CMP-26-02` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-F4-02](../l1-l2-lifecycle-coverage.md#l2-f4-02)

**前置**　[CMP-26-01](#cmp-26-01)、[PWR-03-01](01-foundation.md#pwr-03-01)、[LOG-05-01](02-native.md#log-05-01)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　先核 PWR-02-01 的可用范围。补脉冲、覆盖、叠加、介质增益与断供后有效治疗。

**本卡交付**　按实际范围形状、周期、材料或介质加成与供电状态重放两个维修源作用于同一建筑的脉冲。

**边界**　不自行指定供电或消耗上限。没有原生依据的加成标未证。

**通过条件**　边界内外、重叠、失电、复供各保留原生判据。无叠加证据不相乘，超出损伤的部分不计作有效治疗。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/repairPulseCoverage.ts`
- 新增 `mcp-server/test/repairPulseCoverage.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/repairPulseCoverage.test.mjs
```

**本人验收**　本人检查同一受损建筑在边缘、双重覆盖和断供三种条件下的变化。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-26-03"></a>

### CMP-26-03　建筑被毁后另算授权重建条件

`CMP → CMP-CALC → CMP-26 → CMP-26-03` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-F4-01](../l1-l2-lifecycle-coverage.md#l2-f4-01)

**前置**　[CMP-26-01](#cmp-26-01)、[ACT-09-03](02-native.md#act-09-03)、[CMP-17-02](03-production.md#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)

**复用与核对**　先核 CMP-01-03、ACT-03-01 的可用范围。需按星球区分维修、拆除、重建及通行工时，不能自动覆写。

**本卡交付**　只对已确认毁坏的对象检查建造塔或工程单位的资格、材料、到场通道、施工速度、原位占用和重建许可。

**边界**　仅预检重建，不继承原维修授权，不能自动拆除或施工。

**通过条件**　同格已被玩家改建时不得覆盖。无材料、无路、无授权分别报告。已毁对象不能沿用维修完成结论。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/recoveryBuildEligibility.ts`
- 新增 `mcp-server/test/recoveryBuildEligibility.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/recoveryBuildEligibility.test.mjs
```

**本人验收**　本人对比一座受损和一座已毁建筑，保留原位新建筑并查看阻止原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-26-04"></a>

### CMP-26-04　向编队只提供可核实的单位维修点与容量

`CMP → CMP-CALC → CMP-26 → CMP-26-04` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-F4-03](../l1-l2-lifecycle-coverage.md#l2-f4-03)

**前置**　[CMP-25-04](#cmp-25-04)、[OBS-08-03](02-native.md#obs-08-03)、[ACT-07-01](01-foundation.md#act-07-01)、[KNW-07-02](03-production.md#knw-07-02)

**原工作项关联的 L1 事实**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　缺按单位类型的治疗能力、位置及容量，I4 只用已证服务点。

**本卡交付**　按单位类型逐项核蓝星维修点、维修塔、红星单位维修塔和辅助兵种的适用对象、可达位置、剩余容量与必要电力或臭氧。

**边界**　供 I4 消费的点位仅含当前已证服务，候选与实测分列。

**通过条件**　建筑维修范围内的受伤单位无对应治疗证据时不加血。合格服务点以真实血量增长复核，失电、断气或满载时不得重复分配。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/unitRepairServices.ts`
- 新增 `mcp-server/test/unitRepairServices.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitRepairServices.test.mjs
```

**本人验收**　本人将同一受损单位分别置于建筑投影和有效维修点，核对单位生命值变化。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-26-05"></a>

### CMP-26-05　按设备适用范围复算超速带来的峰值

`CMP → CMP-CALC → CMP-26 → CMP-26-05` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-F5-01](../l1-l2-lifecycle-coverage.md#l2-f5-01)

**前置**　[CMP-25-04](#cmp-25-04)、[CMP-25-01](#cmp-25-01)、[KNW-07-02](03-production.md#knw-07-02)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　先核 PWR-02-01 的可用范围。补超速适用对象、叠加规则、供弹和冷却峰值。

**本卡交付**　核超速投影和穹顶的影响范围、适用设备、叠加规则，按可用工况重算峰值弹药、冷却和用电需求。

**边界**　只计算需求变化，不能据此宣布供应足够。

**通过条件**　两座投影覆盖同一设施时遵循原生规则。不能加速的设备保持原节拍，缺增强材料时不可沿用增强值。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/overdriveLoads.ts`
- 新增 `mcp-server/test/overdriveLoads.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/overdriveLoads.test.mjs
```

**本人验收**　本人对照无加速、单源、双源和缺料的开火与消耗样本。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-26-06"></a>

### CMP-26-06　核对力场几何、过热空窗与恢复

`CMP → CMP-CALC → CMP-26 → CMP-26-06` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-F5-02](../l1-l2-lifecycle-coverage.md#l2-f5-02)

**前置**　[CMP-25-04](#cmp-25-04)、[KNW-08-02](#knw-08-02)、[KNW-07-02](03-production.md#knw-07-02)

**原工作项关联的 L1 事实**　[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**适用条件**　按所选工况附电力、气体或其他公用工程证据。蓝星和红星分别核实，不共用参数。

**复用与核对**　补护盾形状、吸收、过热、恢复和制图专用限制。

**本卡交付**　按实际边界与来袭物资格逐时计算可吸收、过热、恢复和失效窗口，区分正常可建和仅制图可用设施。

**边界**　不给未经验证的投影设施补参数，不把几何覆盖当持续保护。

**通过条件**　边界内外命中分别判断。过热时的穿透不可算已防护，恢复后按新时间窗核实，制图专用设施不进入正常方案。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/shieldUptime.ts`
- 新增 `mcp-server/test/shieldUptime.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/shieldUptime.test.mjs
```

**本人验收**　本人查看真实受击和过热间隙，核对恢复之前与之后的结果。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## LOG-08　防线供给、储备与恢复

<a id="log-08-01"></a>

### LOG-08-01　从开火序列逐段核对装填与第一处缺弹

`LOG → LOG-DIAG → LOG-08 → LOG-08-01` · 内部计算 · 联合依赖第 23 层

**工作项**　[L2-F6-01](../l1-l2-lifecycle-coverage.md#l2-f6-01)

**前置**　[CMP-25-01](#cmp-25-01)、[KNW-08-01](#knw-08-01)、[OBS-07-04](02-native.md#obs-07-04)、[OBS-06-02](01-foundation.md#obs-06-02)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。

**复用与核对**　先核 OBS-01-04、KNW-01-02 的可用范围。用途和炮塔状态可复用。缺逐发消耗、末端缓冲、实装和间隔核算。

**本卡交付**　将实际射击消耗映射至对应弹种，分列首仓存量、末端缓存、实际装填、供给间隔和缺口时间。

**边界**　射击预测与原生实际射击分列，未装入的在途弹药不可提前消费。

**通过条件**　炮塔初始满仓可过首波但没有后续到货时，定位第一次因缺弹停火的设备和时点。没有可攻击目标时不误报缺弹。

**对照**　每个事件用期初加到货减消耗及退回或损失得到期末，逐次核容量。物品、弹药倍率、单次消耗、齐射弹丸各有单位。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/turretAmmoTimeline.ts`
- 新增 `mcp-server/test/turretAmmoTimeline.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/turretAmmoTimeline.test.mjs
```

**本人验收**　本人按同一炮位两波自然记录复算装填、首仓耗尽和首个停火窗口。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-08-02"></a>

### LOG-08-02　按同时开火时刻复算多种公用工程峰值

`LOG → LOG-DIAG → LOG-08 → LOG-08-02` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-F6-02](../l1-l2-lifecycle-coverage.md#l2-f6-02)

**前置**　[LOG-08-01](#log-08-01)、[PWR-03-01](01-foundation.md#pwr-03-01)、[LOG-05-01](02-native.md#log-05-01)、[OBS-08-05](02-native.md#obs-08-05)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。

**复用与核对**　先核 PWR-02-01 的可用范围。补同时开火下电、液、气与热量峰值，按炮种启用。

**本卡交付**　按实际炮种启用电力、冷却、水、气体与热量需求，在同一窗口和物理网络中计算峰值及受限设备。

**边界**　不把不同网络的余量混算。支援增益仅取已验证工况。

**通过条件**　同样总耗量下错峰可行、齐射越限。无适用机制时不凭空引入依赖，失去必要介质时按有证条件降级。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/salvoServicePeaks.ts`
- 新增 `mcp-server/test/salvoServicePeaks.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/salvoServicePeaks.test.mjs
```

**本人验收**　本人比较相同开火次数在错峰和齐射时的现场读数与首次受限位置。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-08-03"></a>

### LOG-08-03　对照串供、双路与局部缓存的断供恢复

`LOG → LOG-DIAG → LOG-08 → LOG-08-03` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-F6-03](../l1-l2-lifecycle-coverage.md#l2-f6-03)

**前置**　[LOG-08-01](#log-08-01)、[LOG-08-02](#log-08-02)、[CMP-17-02](03-production.md#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。

**复用与核对**　先核 CMP-05-02、LOG-01-02 的可用范围。补串供、双供、断供恢复及多项目抢料的联合约束。

**本卡交付**　用同一组需求和故障窗口核算不同供给布局的首个断点、可维持时间、恢复前提与恢复后余量。

**边界**　仅比较指定线路，不擅自抽用其他工程库存。

**通过条件**　双路共用同一上游时不能承诺独立冗余。首仓未耗尽不等于持续有货，恢复后需要真实装填证据。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/defenseResupplyOptions.ts`
- 新增 `mcp-server/test/defenseResupplyOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/defenseResupplyOptions.test.mjs
```

**本人验收**　本人按同一故障窗口对照三种布局，核对首处停火和复供后首发。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-08-04"></a>

### LOG-08-04　防线、工厂与单位线共同争料时只预订一次

`LOG → LOG-DIAG → LOG-08 → LOG-08-04` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-F6-03](../l1-l2-lifecycle-coverage.md#l2-f6-03)

**前置**　[LOG-08-03](#log-08-03)、[CMP-21-01](03-production.md#cmp-21-01)、[CMP-17-02](03-production.md#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。

**复用与核对**　先核 CMP-05-02、LOG-01-02 的可用范围。补串供、双供、断供恢复及多项目抢料的联合约束。

**本卡交付**　把守备需求接入统一供给与预订，按上层优先顺序逐物料列保护量、分到量与受影响生产项目。

**边界**　独立基础供弹无需联合分配。本卡仅适用于多项目争用。

**通过条件**　同池 10，守备需 6，工厂和单位各需 3，不得全部承诺。换优先级后重算余量并公开缺口，未给排序不代选。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/sharedDefenseAllocation.ts`
- 新增 `mcp-server/test/sharedDefenseAllocation.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/sharedDefenseAllocation.test.mjs
```

**本人验收**　本人调换工厂与单位项目的顺序，核对同一仓库的库存与分配。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-08-05"></a>

### LOG-08-05　比较远端供给与就地生产对本部的影响

`LOG → LOG-DIAG → LOG-08 → LOG-08-05` · 内部计算 · 联合依赖第 31 层

**工作项**　[L2-H3-02](../l1-l2-lifecycle-coverage.md#l2-h3-02)

**前置**　[CMP-29-06](#cmp-29-06)、[LOG-08-04](#log-08-04)、[CMP-23-04](03-production.md#cmp-23-04)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**复用与核对**　先核 CMP-05-03 的可用范围。工业供料需扩展到战时停供和维修材料，对比长线与就地生产。

**本卡交付**　分别核长线运输和附近生产的材料、电力、弹药、必要介质与维修支出，纳入本部最低服务和施工期间的峰值。

**边界**　不更改后方留守或自动借用库存。只比较已验证的工艺和供给路线。

**通过条件**　前沿可建却会用尽本部守备弹药时拒绝，列出经重算的低耗替代或明确无可证方案。距离缩短不能抵消产能不足。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/outpostServiceBudget.ts`
- 新增 `mcp-server/test/outpostServiceBudget.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/outpostServiceBudget.test.mjs
```

**本人验收**　本人复算本部预留和前线分配，移除一项耗材再看能否达标。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-27　波前工时、多波候选与逐波复核

<a id="cmp-27-01"></a>

### CMP-27-01　在同一保护清单下生成多种防线布局

`CMP → CMP-CALC → CMP-27 → CMP-27-01` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-F7-01](../l1-l2-lifecycle-coverage.md#l2-f7-01)

**前置**　[CMP-25-04](#cmp-25-04)、[LOG-08-03](#log-08-03)、[CMP-17-04](03-production.md#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。

**复用与核对**　先核 BEN-02-03 的可用范围。评测任务不能生成防线。需多阵形枚举和波前剩余工时约束。

**本卡交付**　用统一可见范围、占地和预算生成集中、纵深、分散防空、环防、混合候选，保留每案来源与失败的硬约束。

**边界**　仅生成建议，不能自行改变允许区域、建造或选择保护目标。

**通过条件**　同图切换保护对象后重算。缺关键电力、补给或己方通道时不能列为可用方案。保留因搜索截断未比较的模式。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/defenseCandidates.ts`
- 新增 `mcp-server/test/defenseCandidates.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/defenseCandidates.test.mjs
```

**本人验收**　本人改动一处保护区，逐个查看候选保留和拒绝的原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-27-02"></a>

### CMP-27-02　按建造者实际到场、排队和速度核波前工期

`CMP → CMP-CALC → CMP-27 → CMP-27-02` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-F7-01](../l1-l2-lifecycle-coverage.md#l2-f7-01)、[L2-F7-02](../l1-l2-lifecycle-coverage.md#l2-f7-02)

**前置**　[CMP-27-01](#cmp-27-01)、[CMP-11-03](01-foundation.md#cmp-11-03)、[ACT-07-01](01-foundation.md#act-07-01)、[ACT-06-03](01-foundation.md#act-06-03)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)

**复用与核对**　先核 BEN-02-03、CMP-02-02 的可用范围。评测任务不能生成防线。需多阵形枚举和波前剩余工时约束。

**本卡交付**　逐建造者核接近路径、已知工作量、排队、速度与依赖，结合明确开始时间或准备耗时计算是否赶上指定防守期限。

**边界**　不跳波、不猜缺失时间，不把预测作为真实完工。

**通过条件**　同一建造者不能同时在两地施工。波前只差一项关键建筑仍列未就绪。缺到场或准备时间依据返回 UNKNOWN。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/defenseBuildSchedule.ts`
- 新增 `mcp-server/test/defenseBuildSchedule.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/defenseBuildSchedule.test.mjs
```

**本人验收**　本人在隔离预演中增加一个排队项目，再对照真实建成时间和波次。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-27-03"></a>

### CMP-27-03　按漏敌、受损与恢复情况比较已排定的防线

`CMP → CMP-CALC → CMP-27 → CMP-27-03` · 内部计算 · 联合依赖第 29 层

**工作项**　[L2-F7-02](../l1-l2-lifecycle-coverage.md#l2-f7-02)

**前置**　[CMP-27-02](#cmp-27-02)、[CMP-25-02](#cmp-25-02)、[LOG-08-03](#log-08-03)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)

**适用条件**　涉及实建时，按当前星球采用 C1 或 D2 已验供料链，并补齐实际弹种所用的工艺。涉及维修、超速或护盾时分别核对相应 F4、F5 证据。 争料情景另核 LOG-08-04。

**复用与核对**　先核 CMP-02-02 的可用范围。缺建造单位到场、排队、通路和塔墙供应的联合评分。

**本卡交付**　逐候选联合核墙体、炮塔、通路和供给，按明确保护底线比较漏敌、实际可承受损失和恢复时间。

**边界**　不自创损失汇率或用额外击毁数量抵扣必须存活目标。

**通过条件**　总伤害高但电站先毁时目标失败。缺少维修证据不能按可完全修复计算，支援停供时重新核最低结果。

**对照**　先核硬目标，再按调用方提供的偏好比较。逐案列首次受威胁与失守、入侵数量、服务中断、耗材和恢复用时，记录圈外远射。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/defenseOutcomeComparison.ts`
- 新增 `mcp-server/test/defenseOutcomeComparison.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/defenseOutcomeComparison.test.mjs
```

**本人验收**　本人查看相同预算两案的逐对象损失、恢复和供弹缺口。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-27-04"></a>

### CMP-27-04　波间仅列补墙、补弹、换炮或后撤建议

`CMP → CMP-CALC → CMP-27 → CMP-27-04` · 内部计算 · 联合依赖第 30 层

**工作项**　[L2-F7-03](../l1-l2-lifecycle-coverage.md#l2-f7-03)

**前置**　[CMP-27-03](#cmp-27-03)、[OBS-08-04](02-native.md#obs-08-04)、[ACT-10-01](03-production.md#act-10-01)

**原工作项关联的 L1 事实**　[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)、[L1-10-02](../l1-l2-lifecycle-coverage.md#l1-10-02)

**复用与核对**　先核 BEN-02-03、BEN-01-04 的可用范围。真实守波未据此验证。单波先行，保留多波损失与波间只读建议。

**本卡交付**　根据上一波的失效位置和下波前的可用工时，列出仅限指定防区的恢复建议、触发条件和风险。

**边界**　不派发动作，后撤建议不等于获准移动。没有合法波次依据时不计算倒计时。

**通过条件**　缺弹与墙毁对应不同建议。未获授权或已切局时可执行列表为空。接管后不继续使用先前确认。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/waveIntermissionOptions.ts`
- 新增 `mcp-server/test/waveIntermissionOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/waveIntermissionOptions.test.mjs
```

**本人验收**　本人查看同一波结束后的清单，切换为玩家接管并核对实际投递始终为零。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-27-05"></a>

### CMP-27-05　用单项替换解释防线最早失守的原因

`CMP → CMP-CALC → CMP-27 → CMP-27-05` · 内部计算 · 联合依赖第 30 层

**工作项**　[L2-F7-02](../l1-l2-lifecycle-coverage.md#l2-f7-02)、[L2-F7-03](../l1-l2-lifecycle-coverage.md#l2-f7-03)

**前置**　[CMP-27-03](#cmp-27-03)、[BEN-20-05](#ben-20-05)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)、[L1-10-02](../l1-l2-lifecycle-coverage.md#l1-10-02)

**复用与核对**　先核 CMP-02-02、BEN-02-03、BEN-01-04 的可用范围。缺建造单位到场、排队、通路和塔墙供应的联合评分。

**本卡交付**　保持同一防线输入，分别只替换供弹、炮位或墙段，重算首次失守、服务中断时长和资源代价。保存约束、原因与复算证据。

**边界**　仅解释方案差异。不能由样本通过率推导未来胜率。

**通过条件**　敌人越过外墙与保护对象失守分列。单点改善不能直接相加。未完成反事实复算只标疑似原因，守至期限不能外推为永久安全。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/defenseCounterfactuals.ts`
- 新增 `mcp-server/test/defenseCounterfactuals.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/defenseCounterfactuals.test.mjs
```

**本人验收**　本人替换一个补给末段，比较首座停火炮出现时间与保护对象结果。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-28　单位编制、生产与实际到达

<a id="cmp-28-01"></a>

### CMP-28-01　按单位类型列出生产与移动能力

`CMP → CMP-CALC → CMP-28 → CMP-28-01` · 内部计算 · 联合依赖第 16 层

**工作项**　[L2-G1-01](../l1-l2-lifecycle-coverage.md#l2-g1-01)

**前置**　[KNW-07-01](03-production.md#knw-07-01)、[ACT-07-01](01-foundation.md#act-07-01)、[CMP-17-01](03-production.md#cmp-17-01)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 KNW-01-02 的可用范围。单位基础属性能查。补逐型命令、移动域、生产和运输条件。

**本卡交付**　把单位生产前置、移动域、碰撞尺寸、射程、合法目标、维修、运输与可接受命令绑定到同版原生类型，并分开实例控制资格。

**边界**　不重复实现已有逐员控制清单，类型能力不签发控制权。

**通过条件**　同兵种在不同科技条件下的生产资格应变化，属性不因暂时失去控制而改变。可运输不代表任一载荷都适用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/unitCapabilityCatalog.ts`
- 新增 `mcp-server/test/unitCapabilityCatalog.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitCapabilityCatalog.test.mjs
```

**本人验收**　本人选一个海军和一个地面单位，逐项回查原生来源及未证能力。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-02"></a>

### CMP-28-02　按数量、期限与留守要求校验编制需求

`CMP → CMP-CALC → CMP-28 → CMP-28-02` · 内部计算 · 联合依赖第 17 层

**工作项**　[L2-G1-02](../l1-l2-lifecycle-coverage.md#l2-g1-02)

**前置**　[CMP-28-01](#cmp-28-01)、[CMP-15-02](01-foundation.md#cmp-15-02)、[CMP-11-01](01-foundation.md#cmp-11-01)、[KNW-07-02](03-production.md#knw-07-02)

**原工作项关联的 L1 事实**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　补意图中的数量、替代、期限、留守和现场解锁筛选。

**本卡交付**　核对调用方要求的数量、角色、期限、允许替代、最低留守和当前解锁状态，输出已可用成员、可计入的替代和缺额。

**边界**　不替 L3 改变编制和用途。按现存编组建议对照，新增部分只算需求差。

**通过条件**　未列入允许名单的高阶兵种不能替代。保护对象、待维修与已分配单位不可二次计入。数量够但关键角色缺席仍不满足。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/rosterRequirements.ts`
- 新增 `mcp-server/test/rosterRequirements.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/rosterRequirements.test.mjs
```

**本人验收**　本人调整留守下限和允许替代名单，查看缺额及被排除原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-03"></a>

### CMP-28-03　在路径和单位上限内比较生产方案

`CMP → CMP-CALC → CMP-28 → CMP-28-03` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-G1-03](../l1-l2-lifecycle-coverage.md#l2-g1-03)

**前置**　[CMP-28-02](#cmp-28-02)、[CMP-12-03](01-foundation.md#cmp-12-03)、[CMP-17-03](03-production.md#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 CMP-04-02 的可用范围。配方核算可借，缺编制方案的上限、路径和生产期限比较。

**本卡交付**　给同一编制需求列短周期、低成本与允许的高阶方案，分列材料、工厂、实际出口、可达路径、上限和最早交付依据。

**边界**　只筛选方案。未提供目标与硬约束时不自动优选。

**通过条件**　同一兵种无水路、无可用出厂口、上限已满分别返回不同原因。缺生产设施不误报缺原料。期限无据不承诺。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/unitProductionOptions.ts`
- 新增 `mcp-server/test/unitProductionOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitProductionOptions.test.mjs
```

**本人验收**　本人逐一切换三类限制，对照可行集合和现场单位上限。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-04"></a>

### CMP-28-04　蓝星工厂从投料核到真实离厂

`CMP → CMP-CALC → CMP-28 → CMP-28-04` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-G2-01](../l1-l2-lifecycle-coverage.md#l2-g2-01)

**前置**　[CMP-28-03](#cmp-28-03)、[CMP-19-01](03-production.md#cmp-19-01)、[OBS-08-01](02-native.md#obs-08-01)、[ACT-08-07](02-native.md#act-08-07)

**原工作项关联的 L1 事实**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)

**适用条件**　按实际兵种附蓝星 C1 供给证明和必要科技，不强制所有机型同时可造。

**复用与核对**　有集结点设置和单位输入用途，补陆空海生产与实际出口。

**本卡交付**　按科技从一个合法兵种起步，分别核陆、空、海工厂的配置、输入、产出、出口和集结方向，记录首个受限步骤。

**边界**　不更改工厂设置，不用其他星球的升级规则。

**通过条件**　海军工厂有产出但通道未连到水域时不得记为已出海。集结已设置不等于出厂，空中机型不强套陆路限制。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/serpuloFactoryExit.ts`
- 新增 `mcp-server/test/serpuloFactoryExit.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/serpuloFactoryExit.test.mjs
```

**本人验收**　本人在蓝星副本实建可用工厂，逐一检查原料、生成位置和实体离厂。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-05"></a>

### CMP-28-05　按升级链复算首台时间和稳定出厂间隔

`CMP → CMP-CALC → CMP-28 → CMP-28-05` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-G2-02](../l1-l2-lifecycle-coverage.md#l2-g2-02)、[L2-G2-03](../l1-l2-lifecycle-coverage.md#l2-g2-03)

**前置**　[LOG-09-01](#log-09-01)、[PWR-04-03](03-production.md#pwr-04-03)、[CMP-17-01](03-production.md#cmp-17-01)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**适用条件**　按选定等级取 C3–C5 中实际需要的供能、供液与工艺条件。

**复用与核对**　蓝星重构需核前级、载荷、供电供液及出口。不能借红星规则。

**本卡交付**　按每级可用前身、并行工位、供液供电和出厂回执分别计算首台、连续生产间隔、已消耗前身及实际可出动数量。

**边界**　缺运行中任何必要时间证据均标未知。装入重构不等于已升级。

**通过条件**　前级较慢时不能按末级名义速率报交付，断液后按实际工况降级。只升两台时剩余单位和升级成品不得重复计数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/reconstructionCadence.ts`
- 新增 `mcp-server/test/reconstructionCadence.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/reconstructionCadence.test.mjs
```

**本人验收**　本人对照连续出厂时点及每台升级前后身份，核实可用总数。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-06"></a>

### CMP-28-06　按红星科技区分制造、再制造和装配前置

`CMP → CMP-CALC → CMP-28 → CMP-28-06` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-G3-01](../l1-l2-lifecycle-coverage.md#l2-g3-01)

**前置**　[CMP-28-03](#cmp-28-03)、[CMP-20-03](03-production.md#cmp-20-03)、[OBS-08-02](02-native.md#obs-08-02)、[KNW-07-02](03-production.md#knw-07-02)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　缺红星制造、重制与装配模块图及科技约束。

**本卡交付**　从可用科技与原生配方建立逐级制造、再制造和装配关系，逐节点列所需模块、前身和建筑载荷。

**边界**　基础制造只要求已证 D2 工况。高阶机制单独核验，不套蓝星重构参数。

**通过条件**　只有制造能力时不列高阶可用。相同单位缺模块与缺前身各自报告，未解锁不伪造替代路径。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/erekirUnitProcesses.ts`
- 新增 `mcp-server/test/erekirUnitProcesses.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/erekirUnitProcesses.test.mjs
```

**本人验收**　本人对照早期与后期科技清单，核查同一目标的首个缺项。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-07"></a>

### CMP-28-07　核验模块覆盖、装配净空和集结容量

`CMP → CMP-CALC → CMP-28 → CMP-28-07` · 内部计算 · 联合依赖第 30 层

**工作项**　[L2-G3-03](../l1-l2-lifecycle-coverage.md#l2-g3-03)

**前置**　[LOG-09-02](#log-09-02)、[CMP-20-11](03-production.md#cmp-20-11)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　先核 CMP-01-03 的可用范围。缺模块覆盖、装配区净空与集结、转移路径的容量证据。

**本卡交付**　沿用整厂出厂通道，补上装配模块实际覆盖、单位转移路径和集结区域可用容量检查。

**边界**　不重复实现载荷尺寸计算或按空地面积直接折算可容纳数。

**通过条件**　模块只有几何相邻却不生效时需拒绝。出口能通过但集结区已满须报告末端堵塞，正常离厂后再计实到。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/assemblyRallySpace.ts`
- 新增 `mcp-server/test/assemblyRallySpace.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/assemblyRallySpace.test.mjs
```

**本人验收**　本人调整一个模块与一个集结障碍，逐一核对原生生效条件和单位落位。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-08"></a>

### CMP-28-08　按真实身份记录从排队到分配的单位状态

`CMP → CMP-CALC → CMP-28 → CMP-28-08` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-G4-01](../l1-l2-lifecycle-coverage.md#l2-g4-01)

**前置**　[CMP-28-03](#cmp-28-03)、[OBS-08-02](02-native.md#obs-08-02)、[ACT-07-01](01-foundation.md#act-07-01)、[ACT-08-06](02-native.md#act-08-06)、[CMP-21-01](03-production.md#cmp-21-01)

**原工作项关联的 L1 事实**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**适用条件**　按上层选择的蓝星 G2 或红星 G3 工况，附相应出厂和到达证据。选择高级路线时才要求其附加条件。

**复用与核对**　先核 OBS-01-02 的可用范围。缺从排队到抵达、留守、受伤与损失的逐员互斥账本。

**本卡交付**　将排队、生成、离厂、到达作为互斥进度，另记分配、留守、受损、已证损失和失联。按局次和实体代次关联升级前后，独立计算可用数。

**边界**　只核实选定分支的实际证据。缺关键身份时不强行关联同名单位。

**通过条件**　同一单位可受损且留守，仍只占一个名额。两台已排队不抵实际兵力，离厂未到达不算集结，重复失联不计死亡。

**对照**　以明确可用集合逐次记进入与离开，同一人先送修再失联只移出一次。按实体、局次和事件核期末等于期初加进入减离开。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/unitDeliveryLedger.ts`
- 新增 `mcp-server/test/unitDeliveryLedger.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitDeliveryLedger.test.mjs
```

**本人验收**　本人从队列抽查一台升级单位直至抵达，查看不同分组没有重复累计。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-09"></a>

### CMP-28-09　按真实到达间隔比较后方与前线生产

`CMP → CMP-CALC → CMP-28 → CMP-28-09` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-G4-02](../l1-l2-lifecycle-coverage.md#l2-g4-02)

**前置**　[CMP-28-08](#cmp-28-08)、[CMP-24-03](#cmp-24-03)

**原工作项关联的 L1 事实**　[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)

**适用条件**　按上层选择的蓝星 G2 或红星 G3 工况，附相应出厂和到达证据。选择高级路线时才要求其附加条件。 比较前线保障时须有 LOG-08-04。只用后方到达数据时不声称已经完成前后方对照。

**复用与核对**　缺按实际到达间隔复算集中与前线补员的对照。

**本卡交付**　以实际到达而非投产时点计算补员间隔，比较后方集中与前线分散生产的运输占用、在途损失和关键角色等待。

**边界**　仅评调用方允许的两类基地，前线保障须有 F6 证据。

**通过条件**　相同工厂速率下绕行可延长实际间隔。一个成员被接管不计入新到达，缺测窗口不得当作全员损失。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/reinforcementIntervals.ts`
- 新增 `mcp-server/test/reinforcementIntervals.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/reinforcementIntervals.test.mjs
```

**本人验收**　本人核两份不同运输路线的连续到达记录，按角色复算缺额。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-28-10"></a>

### CMP-28-10　核对损失之后的补员缺口和恢复时界

`CMP → CMP-CALC → CMP-28 → CMP-28-10` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-G4-03](../l1-l2-lifecycle-coverage.md#l2-g4-03)

**前置**　[CMP-28-09](#cmp-28-09)、[CMP-17-02](03-production.md#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)

**适用条件**　按上层选择的蓝星 G2 或红星 G3 工况，附相应出厂和到达证据。选择高级路线时才要求其附加条件。

**复用与核对**　先核 BEN-02-03 的可用范围。补受防线耗材、电网和单位上限约束的战后恢复计时。

**本卡交付**　按指定一轮损失和持续损耗情景重算补员，同时核防线最低耗材、电力、单位上限与实际在途。

**边界**　只给可证恢复时间或持续缺口，不能自降编制目标。

**通过条件**　每窗损失 3、到达 2 时即便工厂满产也不能报恢复。上限释放未确认时不能提前安排新名额。

**对照**　同窗净补员率按可归队增援数减永久损失数再除以观察时长计算。仍须另验关键角色和最低留守。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/rosterRecoveryTime.ts`
- 新增 `mcp-server/test/rosterRecoveryTime.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/rosterRecoveryTime.test.mjs
```

**本人验收**　本人调整损失频率与最低防御预留，核首次恢复窗口和持续赤字。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## LOG-09　升级输入、装配队列与运输

<a id="log-09-01"></a>

### LOG-09-01　独立核验蓝星重构路径上的载荷交接

`LOG → LOG-DIAG → LOG-09 → LOG-09-01` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-G2-02](../l1-l2-lifecycle-coverage.md#l2-g2-02)

**前置**　[CMP-28-04](#cmp-28-04)、[LOG-05-02](02-native.md#log-05-02)、[OBS-08-02](02-native.md#obs-08-02)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　蓝星重构需核前级、载荷、供电供液及出口。不能借红星规则。

**本卡交付**　按蓝星原生载荷传送带、路由、前身尺寸、逐级重构入口和下游空位，给出实际转移顺序及受阻部位。

**边界**　复用通用载荷事实与占位算法，红星特有口型、供气及模块不是蓝星前置。

**通过条件**　低阶单位入机后不得继续作为自由成员。转向不符、下一机满载与出厂空位不足各有不同证据。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/reconstructorTransfer.ts`
- 新增 `mcp-server/test/reconstructorTransfer.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/reconstructorTransfer.test.mjs
```

**本人验收**　本人让同级单位一部分进入重构、另一部分直出，核真实转移记录与未升级余量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-09-02"></a>

### LOG-09-02　将红星装配载荷与气体排入同一队列

`LOG → LOG-DIAG → LOG-09 → LOG-09-02` · 内部计算 · 联合依赖第 29 层

**工作项**　[L2-G3-02](../l1-l2-lifecycle-coverage.md#l2-g3-02)

**前置**　[CMP-28-06](#cmp-28-06)、[LOG-07-06](03-production.md#log-07-06)、[CMP-20-06](03-production.md#cmp-20-06)、[CMP-17-02](03-production.md#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　补载荷、气体、建材和队列冲突联排。

**本卡交付**　按建筑载荷、单位前身、实际材料和相关气体的可用时点排转运与装配，追溯各工位的预订及等待。

**边界**　只检查已启用的高级工艺，不触发工厂、建筑或载荷操作。

**通过条件**　材料足但少一个载荷时指向具体对象。两台装配线争空位时不能同刻占用。断气后只影响真实依赖的步骤。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/assemblyQueue.ts`
- 新增 `mcp-server/test/assemblyQueue.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/assemblyQueue.test.mjs
```

**本人验收**　本人交换两批载荷顺序，核实等待、占位和首次实际出料。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## BEN-21　双星单位生产和补员实测

<a id="ben-21-01"></a>

### BEN-21-01　实测蓝星部分升级及海军出海

`BEN → BEN-EVAL → BEN-21 → BEN-21-01` · 验证 · 联合依赖第 22 层

**工作项**　[L2-G2-01](../l1-l2-lifecycle-coverage.md#l2-g2-01)、[L2-G2-02](../l1-l2-lifecycle-coverage.md#l2-g2-02)、[L2-G2-03](../l1-l2-lifecycle-coverage.md#l2-g2-03)

**前置**　[CMP-28-05](#cmp-28-05)、[BEN-19-01](03-production.md#ben-19-01)

**原工作项关联的 L1 事实**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　有集结点设置和单位输入用途，补陆空海生产与实际出口。

**本卡交付**　按独立案例核对陆空海工厂和一批低阶单位部分升级后的真实去向、首次成品时间和可用数量。

**边界**　只核相应样例，不能据一种单位外推所有机型。

**通过条件**　留在重构机中的单位不得计入前线。海军必须观察到真正进入连通水域，只有集结或生成事件时不通过。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-serpulo-unit-delivery.mjs`
- 新增 `evaluation/fixtures/serpulo-unit-delivery.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-serpulo-unit-delivery.mjs --selftest
```

**本人验收**　本人在隔离副本实建、供料、持续运行，核实每个出厂实体与海面可达证据。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-21-02"></a>

### BEN-21-02　对照红星缺载荷、出口受阻和正常离厂

`BEN → BEN-EVAL → BEN-21 → BEN-21-02` · 验证 · 联合依赖第 31 层

**工作项**　[L2-G3-01](../l1-l2-lifecycle-coverage.md#l2-g3-01)、[L2-G3-02](../l1-l2-lifecycle-coverage.md#l2-g3-02)、[L2-G3-03](../l1-l2-lifecycle-coverage.md#l2-g3-03)

**前置**　[CMP-28-07](#cmp-28-07)、[BEN-19-04](03-production.md#ben-19-04)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)

**复用与核对**　先核 CMP-01-03 的可用范围。缺红星制造、重制与装配模块图及科技约束。

**本卡交付**　同版同装配目标下分别核对缺一个载荷、出口受阻与完整生产的首个不能推进步骤和最终实体。

**边界**　仅验证红星相应等级与模块组合。缺相应原生条件保留未验。

**通过条件**　三例失败点及成功证据必须不同。只见材料扣除或装配进度 100% 而未见新实体，不能判交付。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-erekir-assembly-delivery.mjs`
- 新增 `evaluation/fixtures/erekir-assembly-delivery.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-erekir-assembly-delivery.mjs --selftest
```

**本人验收**　本人在合法隔离环境实建并持续供给，核对每例输入、卡点与成品离厂。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-21-03"></a>

### BEN-21-03　从真实工厂到集结地点逐员核验补员

`BEN → BEN-EVAL → BEN-21 → BEN-21-03` · 验证 · 联合依赖第 23 层

**工作项**　[L2-G4-01](../l1-l2-lifecycle-coverage.md#l2-g4-01)、[L2-G4-02](../l1-l2-lifecycle-coverage.md#l2-g4-02)、[L2-G4-03](../l1-l2-lifecycle-coverage.md#l2-g4-03)

**前置**　[CMP-28-10](#cmp-28-10)、[OBS-08-04](02-native.md#obs-08-04)

**原工作项关联的 L1 事实**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)

**适用条件**　按上层选择的蓝星 G2 或红星 G3 工况，附相应出厂和到达证据。选择高级路线时才要求其附加条件。

**复用与核对**　先核 OBS-01-02、BEN-02-03 的可用范围。缺从排队到抵达、留守、受伤与损失的逐员互斥账本。

**本卡交付**　按实际选择的生产链关联生成、离厂、途中、到达、留守和损失记录，对照预测与现场恢复情况。

**边界**　证据脚本不发出单位命令，不默认拥有任何出击授权。

**通过条件**　领队先到不等于集齐。前线持续损失且到达较慢时保留缺口。错局记录、同名旧实体和重复到达不能补数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-roster-arrival-reconciliation.mjs`
- 新增 `evaluation/fixtures/roster-arrival-reconciliation.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-roster-arrival-reconciliation.mjs --selftest
```

**本人验收**　本人选择一条已验证生产线持续运行，逐员核对到达、可用性与缺口。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## CMP-29　可见目标、前沿阵地与补给

<a id="cmp-29-01"></a>

### CMP-29-01　只对当前可见的游戏目标核对前沿范围

`CMP → CMP-ROUTE → CMP-29 → CMP-29-01` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-H1-01](../l1-l2-lifecycle-coverage.md#l2-h1-01)

**前置**　[CMP-24-01](#cmp-24-01)、[CMP-24-03](#cmp-24-03)、[CMP-17-03](03-production.md#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**复用与核对**　先核 OBS-01-04 的可用范围。缺敌阵地逐域可见性、历史情报时效和隐藏事实差分验收。

**本卡交付**　从己方可见且已获准的游戏目标生成威胁范围、可通行与可施工区、禁建区和补给距离，另记历史观测的更新时间和可信度。

**边界**　不读取当前视野外的原生对象，不自行选择或延续目标。

**通过条件**　两份输入仅在迷雾外隐藏事实不同，输出须一致。目标失视后撤回当前可攻击判断，不能把未知区当成安全区。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/visibleObjectiveArea.ts`
- 新增 `mcp-server/test/visibleObjectiveArea.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/visibleObjectiveArea.test.mjs
```

**本人验收**　本人对比两组可见内容相同的脱敏快照，切换目标可见性并核标记。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-29-02"></a>

### CMP-29-02　对指定目标分别核移动可达、能否施工与能否作用

`CMP → CMP-ROUTE → CMP-29 → CMP-29-02` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-H1-02](../l1-l2-lifecycle-coverage.md#l2-h1-02)

**前置**　[CMP-29-01](#cmp-29-01)、[CMP-24-03](#cmp-24-03)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**适用条件**　涉及机动时需 CMP-28-01 相应移动与目标能力。仅核固定位置不要求已有可出动编队。

**复用与核对**　先核 CMP-02-02 的可用范围。敌向流场不能替代己方三域进攻路线和远程压制的比较。

**本卡交付**　分别核对己方地面绕行、空中抵达、海路和原地远程候选，逐域标注已证路径、建设资格和目标适用性。

**边界**　仅核已指定的游戏目标。机制未证的候选不得转成可执行动作。

**通过条件**　可通行但不可施工、可造塔但不能作用于目标、威胁未知三例分别报告。不能逆用敌向流场作为己方路径证明。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/objectiveReachability.ts`
- 新增 `mcp-server/test/objectiveReachability.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/objectiveReachability.test.mjs
```

**本人验收**　本人用同一目标改变地形、禁建区和可选单位，核各域拒绝原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-29-03"></a>

### CMP-29-03　标出集结、接近、暴露与撤回的时间依据

`CMP → CMP-ROUTE → CMP-29 → CMP-29-03` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-H1-03](../l1-l2-lifecycle-coverage.md#l2-h1-03)

**前置**　[CMP-29-02](#cmp-29-02)、[CMP-11-03](01-foundation.md#cmp-11-03)

**原工作项关联的 L1 事实**　[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)

**复用与核对**　缺集结、暴露、撤离耗时和目标失效触发器。

**本卡交付**　按已选的合法路线和可信速度估算各段起止与暴露时段，列出失视、移动目标、路径改动或补给变化时的失效条件。

**边界**　不假定目标原地不动，不把预测当作行动授权。

**通过条件**　进路可达但返程阻断时不能报完整往返时间。只改速度时重算相应时界，缺必要时间依据返回 UNKNOWN。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/approachTimeBounds.ts`
- 新增 `mcp-server/test/approachTimeBounds.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/approachTimeBounds.test.mjs
```

**本人验收**　本人切换慢速成员、失视及封路三种记录，检查已知时段和重读原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-29-04"></a>

### CMP-29-04　逐炮位验证射程、弹道和有效供弹

`CMP → CMP-ROUTE → CMP-29 → CMP-29-04` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-H2-02](../l1-l2-lifecycle-coverage.md#l2-h2-02)

**前置**　[KNW-08-05](#knw-08-05)、[CMP-29-02](#cmp-29-02)、[CMP-25-02](#cmp-25-02)、[LOG-08-03](#log-08-03)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**复用与核对**　先核 CMP-01-03、CMP-02-02 的可用范围。缺合法炮位、最小射程、弹道、拦截和弹药组合验算。

**本卡交付**　先按合法地块、最小射程和原生目标资格筛位置，再按已知弹道、阻碍、拦截及实际弹药证明给出有效机会。

**边界**　只核游戏内已授权目标。无拦截证据时保留条件与未知。

**通过条件**　目标在环内但原生不索敌、持续被拦截、缺弹三种情况均不能承诺摧毁，分别指出失效环节。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/emplacementChecks.ts`
- 新增 `mcp-server/test/emplacementChecks.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/emplacementChecks.test.mjs
```

**本人验收**　本人抽查一个有效炮位和一个仅几何可达的点，核每项前提。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-29-05"></a>

### CMP-29-05　同口径比较从开工到首次有效命中的时间

`CMP → CMP-ROUTE → CMP-29 → CMP-29-05` · 内部计算 · 联合依赖第 29 层

**工作项**　[L2-H2-03](../l1-l2-lifecycle-coverage.md#l2-h2-03)

**前置**　[CMP-29-04](#cmp-29-04)、[CMP-29-03](#cmp-29-03)、[CMP-27-02](#cmp-27-02)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**适用条件**　机动替代另需对应 G1 能力和可用路线。未选择时保持固定阵地方案可独立运行。

**复用与核对**　缺开工到首次有效命中时间，时间依据不足返回未知。

**本卡交付**　对固定点、受保护阵地与已允许的机动替代，逐项列准备、施工、供给、转向、发射和首次有效命中的时间依据。

**边界**　机动比较只在有获准单位和能力时启用，超出范围不代选。

**通过条件**　发射被拦截不能当作有效命中。缺准备时间的候选标 UNKNOWN，不拿成品炮位与从零施工的时间直接比较。

**对照**　可并行的建设、供电、供弹和进入射程取最迟就绪时刻，串行部分累加，再核剩余瞄准、装填、飞行时间。目标先离开则重算。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/firstEffectiveHit.ts`
- 新增 `mcp-server/test/firstEffectiveHit.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/firstEffectiveHit.test.mjs
```

**本人验收**　本人对比一组同起点记录，核第一条有效命中与准备时间变化。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-29-06"></a>

### CMP-29-06　在前沿工事内保留建造和撤离通道

`CMP → CMP-ROUTE → CMP-29 → CMP-29-06` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-H3-01](../l1-l2-lifecycle-coverage.md#l2-h3-01)

**前置**　[CMP-29-02](#cmp-29-02)、[CMP-25-03](#cmp-25-03)、[CMP-23-01](03-production.md#cmp-23-01)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)

**适用条件**　实际采用维修时须具备相应 F4 证据，采用力场时须有 CMP-26-06。

**复用与核对**　先核 CMP-01-03 的可用范围。补前沿阵地组合、通道预留、撤离路径和可维修性。

**本卡交付**　在允许区域布置集结区、掩护墙、临时防空及选用的修理和力场设施，逐段验建造者、转运和撤离可达。

**边界**　仅按调用方要求选择可用设施。不得以临时工事名义拆旧线。

**通过条件**　全套建筑能放下但封死唯一退路时拒绝。缺维修或力场证据只限制相关候选，不扩展建设区。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/outpostFootprint.ts`
- 新增 `mcp-server/test/outpostFootprint.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/outpostFootprint.test.mjs
```

**本人验收**　本人改变一段墙和一处出口，核主要通道是否保持可用。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-29-07"></a>

### CMP-29-07　在指定目标范围内比较三种推进方案

`CMP → CMP-ROUTE → CMP-29 → CMP-29-07` · 内部计算 · 联合依赖第 33 层

**工作项**　[L2-H4-01](../l1-l2-lifecycle-coverage.md#l2-h4-01)

**前置**　[CMP-29-05](#cmp-29-05)、[ACT-11-01](#act-11-01)、[CMP-17-04](03-production.md#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)

**适用条件**　涉及机动协同时需对应 I2 到达和 I3 协同能力，纯阵地路线可单独核验。

**复用与核对**　缺授权目标内的阵地、机动和混合方案联合比较。

**本卡交付**　按获准目标和约束列出游戏内阵地分段前移、部队推进与混合方式的时间、损失、库存和未证假设。

**边界**　不选择新的进攻对象，不通过本卡移动部队或发起施工。

**通过条件**　只准阵地时不生成可发的机动步骤。组合方案中同一份电力、物料和单位不得重复预订，缺证时不承诺优胜。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/objectiveStageOptions.ts`
- 新增 `mcp-server/test/objectiveStageOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/objectiveStageOptions.test.mjs
```

**本人验收**　本人调整可用方式和最低库存，核对每案差异和不可用原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## ACT-11　阵地推进的确认、停止与移交

<a id="act-11-01"></a>

### ACT-11-01　为每段工事标出独立维持条件与停建点

`ACT → ACT-EXEC → ACT-11 → ACT-11-01` · 内部计算 · 联合依赖第 32 层

**工作项**　[L2-H3-03](../l1-l2-lifecycle-coverage.md#l2-h3-03)

**前置**　[LOG-08-05](#log-08-05)、[ACT-10-02](03-production.md#act-10-02)、[ACT-03-02](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**适用条件**　先验 ACT-03-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 ACT-03-02 的可用范围。分段施工可复用，需定义每段自持条件和失供停点。

**本卡交付**　沿用已有分段施工与原键对账依据，给每段明确供电、补给、建材、保护和退出条件，列出缺项时可保留的最后安全状态。

**边界**　只给预检和停点建议，不接管施工或授权拆除。

**通过条件**　中段断供后不能把后续完工当作当前保障。重复取得同一回执不重开该段，未确认投递时只核对原键。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/outpostStageChecks.ts`
- 新增 `mcp-server/test/outpostStageChecks.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/outpostStageChecks.test.mjs
```

**本人验收**　本人从同一工事分别抽掉供电和一份施工回执，核对停点与保留对象。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-11-02"></a>

### ACT-11-02　逐段重验目标、建设范围与后方状态

`ACT → ACT-EXEC → ACT-11 → ACT-11-02` · 内部计算 · 联合依赖第 34 层

**工作项**　[L2-H4-02](../l1-l2-lifecycle-coverage.md#l2-h4-02)

**前置**　[CMP-29-07](#cmp-29-07)、[ACT-10-01](03-production.md#act-10-01)、[OBS-08-04](02-native.md#obs-08-04)、[CMP-27-04](#cmp-27-04)

**原工作项关联的 L1 事实**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)

**复用与核对**　先核 BEN-01-04 的可用范围。需逐段核验后方底线、失视、授权失效和主动交回。

**本卡交付**　每段重新核对目标可见性、允许建设区域、未完工程量、当地供电和本部防守，按指定停止条件输出暂停或交回 L3 的理由。

**边界**　不擅自改攻其他目标，不用玩家未授权的移动或拆除处理异常。

**通过条件**　目标失效、阵地断电、后方遇袭、任务完成四例分别停止相应步骤，已发动作保留原键。重新发现目标不恢复旧授权。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/outpostHandover.ts`
- 新增 `mcp-server/test/outpostHandover.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/outpostHandover.test.mjs
```

**本人验收**　本人切换四种情景，核对停发范围、最后可靠观察与交回清单。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-11-03"></a>

### ACT-11-03　任务结束后列出守备与设施处置选项

`ACT → ACT-EXEC → ACT-11 → ACT-11-03` · 内部计算 · 联合依赖第 35 层

**工作项**　[L2-H4-03](../l1-l2-lifecycle-coverage.md#l2-h4-03)

**前置**　[ACT-11-02](#act-11-02)、[ACT-09-05](02-native.md#act-09-05)、[CMP-23-01](03-production.md#cmp-23-01)

**原工作项关联的 L1 事实**　[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**复用与核对**　补任务后恢复和拆留候选，拆除必须另核授权。

**本卡交付**　按真实目标结果清点临时建筑、原有线路和受损设施，列守备、恢复供电、接通物流、保留或另行申请拆除的影响。

**边界**　只列处置建议和待决项，后继方向由 L3 决定。

**通过条件**　未获拆除许可必须完整保留建筑。与旧线共用的节点列出受影响终点，不把目标完成当成授权续期。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/outpostDisposition.ts`
- 新增 `mcp-server/test/outpostDisposition.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/outpostDisposition.test.mjs
```

**本人验收**　本人核对临时设施与保留对象，确认处置清单不会修改世界。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## ACT-12　可控成员、编队移动与失联处理

<a id="act-12-01"></a>

### ACT-12-01　编组时核对控制代次、已有任务和成员资格

`ACT → ACT-EXEC → ACT-12 → ACT-12-01` · 内部计算 · 联合依赖第 17 层

**工作项**　[L2-I1-01](../l1-l2-lifecycle-coverage.md#l2-i1-01)、[L2-I1-02](../l1-l2-lifecycle-coverage.md#l2-i1-02)

**前置**　[CMP-28-01](#cmp-28-01)、[CMP-15-02](01-foundation.md#cmp-15-02)、[CMP-17-02](03-production.md#cmp-17-02)、[ACT-07-01](01-foundation.md#act-07-01)

**原工作项关联的 L1 事实**　[L1-00-02](../l1-l2-lifecycle-coverage.md#l1-00-02)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)

**复用与核对**　读取实体和阵营后仍须核控制器、任务、支持命令和控制代次。只读清单先覆盖现存己方单位。

**本卡交付**　将既有逐员建议与当前控制器、队伍、世界、控制代次、现有任务和预订关联，按原请求顺序输出每名成员的可选性。

**边界**　不重建前置筛选器。未证控制资格只返建议，绝不投递。

**通过条件**　同 ID 换代、临时接管、已分配、留守、维修、健康或速度缺失各自给出原因。输入顺序改变不能绕过互斥。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/rosterControlJoin.ts`
- 新增 `mcp-server/test/rosterControlJoin.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/rosterControlJoin.test.mjs
```

**本人验收**　本人按原名单重放接管前后记录，核对每项去留和两组争用同一成员的结果。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-12-02"></a>

### ACT-12-02　按原名单和关键角色回读集结进度

`ACT → ACT-EXEC → ACT-12 → ACT-12-02` · 内部计算 · 联合依赖第 23 层

**工作项**　[L2-I2-03](../l1-l2-lifecycle-coverage.md#l2-i2-03)

**前置**　[CMP-30-03](#cmp-30-03)、[ACT-08-06](02-native.md#act-08-06)、[OBS-08-03](02-native.md#obs-08-03)

**原工作项关联的 L1 事实**　[L1-04-01](../l1-l2-lifecycle-coverage.md#l1-04-01)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)

**复用与核对**　按派出名单逐个核对位置与控制权。领队先到不能代替整队到达。

**本卡交付**　固定派出名单和分母，逐个核抵达、迟到、受阻、接管、失联与已证损失，分别给出实际比例及必要角色是否齐备。

**边界**　不自行删去未到成员，不重发操作。

**通过条件**　领队先到不能替代全队。达到数量阈值但缺指定关键角色仍不就绪，失联不判损失。重复事件不改变分母。

**对照**　每个角色取满足最低人数的最后一名必要成员的有效到达时刻，整队取各角色中的最晚值。必要角色不足时不报就绪时间。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/rallyReceipts.ts`
- 新增 `mcp-server/test/rallyReceipts.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/rallyReceipts.test.mjs
```

**本人验收**　本人在慢成员受阻时查看集结结果，再让成员重新出现并核对身份。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-12-03"></a>

### ACT-12-03　节流、断连或接管后按原操作键停发对账

`ACT → ACT-EXEC → ACT-12 → ACT-12-03` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-I4-03](../l1-l2-lifecycle-coverage.md#l2-i4-03)

**前置**　[ACT-08-01](02-native.md#act-08-01)、[ACT-08-06](02-native.md#act-08-06)、[ACT-08-08](02-native.md#act-08-08)、[ACT-06-06](01-foundation.md#act-06-06)、[ACT-12-02](#act-12-02)、[ACT-03-02](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-04-05](../l1-l2-lifecycle-coverage.md#l1-04-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)

**适用条件**　先验 ACT-03-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BRG-01-02 的可用范围。可借节流和会话失效。仍要逐员对账，接管后不得用旧授权补发，失联不推定阵亡。

**本卡交付**　结合实际限流回执、重试时间和单位控制代次决定是否只读核查。将明确拒绝、可能已发、换局和冲突分开。

**边界**　只给出重试资格和时间，不新建自动重试循环或改动 L1 节流器。

**通过条件**　限流立即返回可重试时间，不静默入队。已发超时先核原键，失联、接管或换局不得沿用旧授权重发，未授权也不补发。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/unitReissuePolicy.ts`
- 新增 `mcp-server/test/unitReissuePolicy.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitReissuePolicy.test.mjs
```

**本人验收**　本人将原回执替换成明确拒绝与丢失两例，比较建议和实际发送次数。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-30　集结、协同与补员路线

<a id="cmp-30-01"></a>

### CMP-30-01　在可用名单内按实际移动条件编队

`CMP → CMP-ROUTE → CMP-30 → CMP-30-01` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-I1-02](../l1-l2-lifecycle-coverage.md#l2-i1-02)

**前置**　[ACT-12-01](#act-12-01)、[CMP-28-02](#cmp-28-02)

**原工作项关联的 L1 事实**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)

**复用与核对**　按域与留守条件先剔除不可派对象，名单不触发命令。速度和健康缺失应列原因。

**本卡交付**　按角色、移动域、尺寸、速度和健康要求生成互斥成员组，给出组内速度上限、最慢成员与未满足角色。

**边界**　不调用控制接口或改变编制需求。只对有资格的单位产生建议。

**通过条件**　快慢混合组不能按最快速度承诺同到，海陆不兼容时分别成组。去掉关键成员后显示空缺，不自动征用留守。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/compatibleUnitGroups.ts`
- 新增 `mcp-server/test/compatibleUnitGroups.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/compatibleUnitGroups.test.mjs
```

**本人验收**　本人复核不同速度与尺寸的分组，删除领队后查看剩余成员与角色。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-30-02"></a>

### CMP-30-02　为不同体积的单位核对可通行区与集结容量

`CMP → CMP-ROUTE → CMP-30 → CMP-30-02` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-I2-01](../l1-l2-lifecycle-coverage.md#l2-i2-01)

**前置**　[CMP-30-01](#cmp-30-01)、[CMP-24-03](#cmp-24-03)、[CMP-17-02](03-production.md#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)

**适用条件**　进入敌区时另核 CMP-29-01 和 CMP-29-02。基础友方集结不要求敌情。

**复用与核对**　先核 CMP-02-01 的可用范围。物流可达性不等于单位可通行。分移动域、净空和集结范围，缺路线则保留未知。

**本卡交付**　以成员脚印、移动方式、路径和空闲时段计算实际可用集结位置、预计到达区间及超时条件。

**边界**　不沿用物流通路代替单位可达性。涉及敌区必须先复核合法视野。

**通过条件**　窄口允许小单位通过而挡住大单位时分别处理。地点可达但容纳不足时不得报整队可集结。缺路径时返回未知。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/rallyCapacity.ts`
- 新增 `mcp-server/test/rallyCapacity.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/rallyCapacity.test.mjs
```

**本人验收**　本人改变一个障碍与集结区面积，复算可用槽位和受限成员。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-30-03"></a>

### CMP-30-03　分批通过窄口并在偏离后重算集合点

`CMP → CMP-ROUTE → CMP-30 → CMP-30-03` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-I2-02](../l1-l2-lifecycle-coverage.md#l2-i2-02)

**前置**　[CMP-30-02](#cmp-30-02)、[BEN-22-02](#ben-22-02)

**原工作项关联的 L1 事实**　[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)

**复用与核对**　已有单目标位置命令。先试一点到达，再验窄口分组、重集合和 AI 偏离。

**本卡交付**　在已证单点能力上生成路径点、队形槽位、窄口批次和重集合位置，明确哪些段可能被游戏原生 AI 改道。

**边界**　仅给路线与时序备选，不伪装成游戏保证执行的精确队形。

**通过条件**　快慢成员通过同一窄口不预订同一时段，首批堵塞后重算后续集合点。新集合点超出许可区域须停。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/formationWaypoints.ts`
- 新增 `mcp-server/test/formationWaypoints.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/formationWaypoints.test.mjs
```

**本人验收**　本人比较同一通道顺畅与堵塞时的分批顺序、偏离和重新集合点。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-30-04"></a>

### CMP-30-04　按分组到达差与实际就位状态重算协同

`CMP → CMP-ROUTE → CMP-30 → CMP-30-04` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-I3-03](../l1-l2-lifecycle-coverage.md#l2-i3-03)

**前置**　[ACT-13-02](#act-13-02)、[ACT-12-02](#act-12-02)、[CMP-28-10](#cmp-28-10)、[CMP-29-01](#cmp-29-01)

**原工作项关联的 L1 事实**　[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)

**复用与核对**　同一目标点不能证明时差可控。目标失视或归属改变时中断依赖该目标的组。

**本卡交付**　对获准分组核出发时差、前后排接触顺序和工程组到位条件，动态复核可见目标、作用资格和单位上限。

**边界**　不向未确认目标续发指令，不假定原生 AI 完全遵循时差。

**通过条件**　某组未到、目标消失、目标归属变化或上限变化时分别暂停受影响步骤。相同终点不证明可同步抵达。

**对照**　建议出发时刻按约定抵达时刻扣除该组实际路程时间。任何一组尚未就绪时重算整组时刻，不让已到成员代替未到者。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/groupTiming.ts`
- 新增 `mcp-server/test/groupTiming.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/groupTiming.test.mjs
```

**本人验收**　本人调整慢组到达时间和目标可见性，核对暂停范围、时序变化与交回理由。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-30-05"></a>

### CMP-30-05　到达指定阈值时重新核对撤回点和路径

`CMP → CMP-ROUTE → CMP-30 → CMP-30-05` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-I4-01](../l1-l2-lifecycle-coverage.md#l2-i4-01)

**前置**　[ACT-12-02](#act-12-02)、[CMP-24-04](#cmp-24-04)、[ACT-10-01](03-production.md#act-10-01)

**原工作项关联的 L1 事实**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**复用与核对**　先核 BEN-01-04 的可用范围。急停机制可复用，需逐组复算撤回条件、路径和后方状态。

**本卡交付**　以调用方给定的健康、损失、时间、弹药或本部告急条件判断何时停止当前任务，按真实成员尺寸重验撤回点、路线和容量。

**边界**　基础撤回无需维修设施和补员能力。未经许可不改道。

**通过条件**　恰好达阈值与尚差一步分开。原路被堵、目的地已满或未获撤回许可时只停发并报告，不自动移动。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/fallbackEligibility.ts`
- 新增 `mcp-server/test/fallbackEligibility.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/fallbackEligibility.test.mjs
```

**本人验收**　本人依次触发上限、封路和取消撤回授权，查看路径与停止原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-30-06"></a>

### CMP-30-06　送修与归队分别核点位、生命和实际位置

`CMP → CMP-ROUTE → CMP-30 → CMP-30-06` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-I4-02](../l1-l2-lifecycle-coverage.md#l2-i4-02)

**前置**　[CMP-30-05](#cmp-30-05)、[CMP-26-04](#cmp-26-04)、[ACT-12-01](#act-12-01)

**原工作项关联的 L1 事实**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**复用与核对**　基础撤退不依赖维修。送修要用实际健康、位置和控制权证实归队。

**本卡交付**　只为有合法路径和真实容量的维修点分配受损成员。独立核对修复后生命、可控资格和回到指定位置。

**边界**　送修是可选分支。不得以建筑维修代替单位治疗或提前计算返回。

**通过条件**　到维修点但未恢复、已恢复但被接管、恢复并真正归队分别处理。多个成员不得同时占同一末位。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/unitServiceReturn.ts`
- 新增 `mcp-server/test/unitServiceReturn.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitServiceReturn.test.mjs
```

**本人验收**　本人按受伤、到点、修复和回队四个时点核对成员记录。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-30-07"></a>

### CMP-30-07　按实际新到成员核算轮换与补员

`CMP → CMP-ROUTE → CMP-30 → CMP-30-07` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-I4-02](../l1-l2-lifecycle-coverage.md#l2-i4-02)、[L2-I4-03](../l1-l2-lifecycle-coverage.md#l2-i4-03)

**前置**　[CMP-30-05](#cmp-30-05)、[CMP-28-10](#cmp-28-10)、[ACT-12-02](#act-12-02)

**原工作项关联的 L1 事实**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-04-05](../l1-l2-lifecycle-coverage.md#l1-04-05)

**复用与核对**　先核 BRG-01-02 的可用范围。基础撤退不依赖维修。送修要用实际健康、位置和控制权证实归队。

**本卡交付**　固定原编制、原有成员与实际到达，分别登记退出、暂时不可用、已替换与复归，核最低留守和可用数。

**边界**　仅补员场景依赖 G4。送修返回时须附 CMP-30-06 证据。

**通过条件**　6 台中 1 台由玩家接管、1 台失联，仅 4 台可用。补员已造未到不加，失联重现须重验控制权，原人与替补不可占同一槽。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/replacementRoster.ts`
- 新增 `mcp-server/test/replacementRoster.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/replacementRoster.test.mjs
```

**本人验收**　本人重放六员样例，依次恢复一台和新增一台，检查名额、预订和实际可用数。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-30-08"></a>

### CMP-30-08　本部预警后重算留守、施工和补员余量

`CMP → CMP-ROUTE → CMP-30 → CMP-30-08` · 内部计算 · 联合依赖第 36 层

**工作项**　[L2-I5-02](../l1-l2-lifecycle-coverage.md#l2-i5-02)

**前置**　[ACT-13-03](#act-13-03)、[CMP-30-07](#cmp-30-07)、[LOG-08-05](#log-08-05)、[LOG-08-04](#log-08-04)、[CMP-17-03](03-production.md#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**复用与核对**　缺产线、前沿和留守共享预算的时序核算。预警后重验留守底线。

**本卡交付**　在同一时窗核成员、材料和电力预订，纳入补员到达、前沿施工和新波次事件，给出受影响计划与最低留守缺口。

**边界**　不自动调兵、挪料或发出撤退指令。

**通过条件**　出行中本部告急时重验预设底线。已被工程组使用的单位不得又计为留守。无撤回许可时仅冻结后续指令并报告。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/homeReserveResponse.ts`
- 新增 `mcp-server/test/homeReserveResponse.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/homeReserveResponse.test.mjs
```

**本人验收**　本人触发同一份本部预警记录，比较有无撤回许可时的余量、缺口和实际调用清单。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## BEN-22　编组和有限行动的现场证据

<a id="ben-22-01"></a>

### BEN-22-01　从建议名单核到原生逐员受理回执

`BEN → BEN-EVAL → BEN-22 → BEN-22-01` · 验证 · 联合依赖第 19 层

**工作项**　[L2-I1-03](../l1-l2-lifecycle-coverage.md#l2-i1-03)

**前置**　[CMP-30-01](#cmp-30-01)、[ACT-08-06](02-native.md#act-08-06)、[ACT-10-01](03-production.md#act-10-01)

**原工作项关联的 L1 事实**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)

**复用与核对**　现有命令返回总数。先交只读编组建议，逐员下发、接管与回读另拆，移动成功不能证明攻击。

**本卡交付**　对照规划名单、临发资格和 L1 逐员受理回执，覆盖可控、无权、临发消失、玩家接管和不支持所选命令的混选。

**边界**　仅验证已获准且已有的命令。脚本不发令，不为 macro 降低权限。

**通过条件**　逐项有唯一结果。全拒绝无实际投递。只能取回总数或缺临发保障时整组停在建议，不能用移动代替攻击。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-unit-order-boundary.mjs`
- 新增 `evaluation/fixtures/unit-order-boundary.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-unit-order-boundary.mjs --selftest
```

**本人验收**　本人在获准副本对混合队伍发一次允许的动作，核对实际成员、原键、拒绝原因和回读。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-22-02"></a>

### BEN-22-02　单点移动先核原生命令与真实抵达

`BEN → BEN-EVAL → BEN-22 → BEN-22-02` · 验证 · 联合依赖第 21 层

**工作项**　[L2-I2-02](../l1-l2-lifecycle-coverage.md#l2-i2-02)

**前置**　[CMP-30-02](#cmp-30-02)、[BEN-22-01](#ben-22-01)

**原工作项关联的 L1 事实**　[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)

**复用与核对**　已有单目标位置命令。先试一点到达，再验窄口分组、重集合和 AI 偏离。

**本卡交付**　用已获准单点移动的时间线分别核受理、实际路径、位置容差、到达时刻和未到原因，为后续路径点提供已证基准。

**边界**　脚本只验记录。先证单点，不以多段指令替代。

**通过条件**　目的地被占、途中改道与实际抵达分开。只有已受理回执时不能记为到达。规则给出的容差必须固定。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-unit-point-arrival.mjs`
- 新增 `evaluation/fixtures/unit-point-arrival.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-unit-point-arrival.mjs --selftest
```

**本人验收**　本人在隔离地图亲自指定一处空位和一处受阻位置，比对真实位置变化。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-22-03"></a>

### BEN-22-03　串联分组迟到、玩家接管与本部告急的隔离回放

`BEN → BEN-EVAL → BEN-22 → BEN-22-03` · 验证 · 联合依赖第 38 层

**工作项**　[L2-I3-03](../l1-l2-lifecycle-coverage.md#l2-i3-03)、[L2-I4-03](../l1-l2-lifecycle-coverage.md#l2-i4-03)、[L2-I5-03](../l1-l2-lifecycle-coverage.md#l2-i5-03)

**前置**　[ACT-13-05](#act-13-05)、[BEN-20-04](#ben-20-04)、[BEN-21-03](#ben-21-03)

**原工作项关联的 L1 事实**　[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-04-05](../l1-l2-lifecycle-coverage.md#l1-04-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)

**复用与核对**　先核 BRG-01-02、BEN-01-05、BEN-02-03 的可用范围。同一目标点不能证明时差可控。目标失视或归属改变时中断依赖该目标的组。

**本卡交付**　按同一局和原始命令序列，将建造、调度、补员、守备和实际停发逐项对齐，核对授权失效前后的调用边界。

**边界**　脚本只核获准记录。无可靠逐员执行证据时仅能通过建议模式检查。

**通过条件**　中途成员被接管、目标失视或本部告急分别复测。无撤回许可时后续写入为零。结果必须保留未到成员与待查动作。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-bounded-operation-handover.mjs`
- 新增 `evaluation/fixtures/bounded-operation-handover.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-bounded-operation-handover.mjs --selftest
```

**本人验收**　本人在隔离副本用已有受限命令核接管与预警，查看真实成员位置、保护对象和操作原键。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-22-04"></a>

### BEN-22-04　按实际游戏目标复核从选址到交回的全过程

`BEN → BEN-EVAL → BEN-22 → BEN-22-04` · 验证 · 联合依赖第 36 层

**工作项**　[L2-H1-01](../l1-l2-lifecycle-coverage.md#l2-h1-01)、[L2-H2-02](../l1-l2-lifecycle-coverage.md#l2-h2-02)、[L2-H3-03](../l1-l2-lifecycle-coverage.md#l2-h3-03)、[L2-H4-02](../l1-l2-lifecycle-coverage.md#l2-h4-02)

**前置**　[ACT-11-03](#act-11-03)、[BEN-20-01](#ben-20-01)、[OBS-08-04](02-native.md#obs-08-04)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)

**适用条件**　纯阵地场景单独核验。混合场景另需 ACT-12-02 和 CMP-30-04，不借用固定阵地结果。

**复用与核对**　先核 OBS-01-04、CMP-01-03、CMP-02-02、BEN-01-04 的可用范围。缺敌阵地逐域可见性、历史情报时效和隐藏事实差分验收。

**本卡交付**　只读复查同一已获准目标从视野确认、合法施工、实际供给到首次有效命中或停止的连续时间线，分别核后方服务和交回原因。

**边界**　仅消费本人获准的游戏记录，无自主选敌、发令、改波次或拆旧线。

**通过条件**　目标失效、阵地掉电、本部告急和目标完成四例均有终止记录。缺实际命中不得由射程推算成功，原目标终止后不向其他目标续发。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-outpost-objective-evidence.mjs`
- 新增 `evaluation/fixtures/outpost-objective-evidence.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-outpost-objective-evidence.mjs --selftest
```

**本人验收**　本人在隔离地图实建可行阵地，正常运行并复核目标消失或任务完成后的零续发记录。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## ACT-13　有限授权下的游戏动作与留守条件

<a id="act-13-01"></a>

### ACT-13-01　按指定目标与损失上限筛协同意图

`ACT → ACT-EXEC → ACT-13 → ACT-13-01` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-I3-01](../l1-l2-lifecycle-coverage.md#l2-i3-01)

**前置**　[ACT-12-02](#act-12-02)、[CMP-28-08](#cmp-28-08)、[CMP-25-02](#cmp-25-02)、[ACT-10-01](03-production.md#act-10-01)

**原工作项关联的 L1 事实**　[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)

**复用与核对**　缺跨组授权范围、兵力和损失上限的可行选项。未授权只列方案。

**本卡交付**　按 L3 限定的目标、区域、可用兵力、期限和损失上限，逐项核守点、护送、协同到达和集中行动的可选范围。

**边界**　只计算可选范围，不扩充原生指令或确认权限。

**通过条件**　缺失必要约束返回对应缺项。只允许护送时不得推演可执行的额外攻击，损失已达上限时冻结相关建议。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/cooperationIntent.ts`
- 新增 `mcp-server/test/cooperationIntent.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/cooperationIntent.test.mjs
```

**本人验收**　本人切换目标授权和损失上限，查看每个选项的具体依据。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-13-02"></a>

### ACT-13-02　分别核对原生目标、优先级与可中止性

`ACT → ACT-EXEC → ACT-13 → ACT-13-02` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-I3-02](../l1-l2-lifecycle-coverage.md#l2-i3-02)

**前置**　[ACT-13-01](#act-13-01)、[ACT-08-06](02-native.md#act-08-06)、[KNW-06-01](02-native.md#knw-06-01)

**原工作项关联的 L1 事实**　[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**复用与核对**　现有命令枚举未给出攻击指令。原生目标、停止、优先级逐一核准前只给建议。

**本卡交付**　核对当前 MCP 枚举、Bridge 可达入口和每个单位的原生能力，逐项报告目标指定、优先级和取消语义实际支持到哪一步。

**边界**　不增公开命令，不能调用未暴露的 Java 分支规避权限。新增语义另行审议。

**通过条件**　现有 command_units 只有移动、维修、重建、协助与采矿等已暴露选项。缺攻击或中止依据时只返回建议。移动到位置不等于命中。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/commandIntentSupport.ts`
- 新增 `mcp-server/test/commandIntentSupport.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/commandIntentSupport.test.mjs
```

**本人验收**　本人对照工具清单运行移动和指定攻击两种请求，检查后者保持建议且没有投递。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-13-03"></a>

### ACT-13-03　每个获准批次只处理当前确认的步骤

`ACT → ACT-EXEC → ACT-13 → ACT-13-03` · 内部计算 · 联合依赖第 35 层

**工作项**　[L2-I5-01](../l1-l2-lifecycle-coverage.md#l2-i5-01)

**前置**　[ACT-13-02](#act-13-02)、[ACT-12-03](#act-12-03)、[CMP-30-04](#cmp-30-04)、[CMP-30-05](#cmp-30-05)、[ACT-11-02](#act-11-02)、[CMP-27-04](#cmp-27-04)

**原工作项关联的 L1 事实**　[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)

**复用与核对**　先核 BEN-01-01、BEN-01-04 的可用范围。已有工具分级。联动每批重验动作、区域、窗口和控制权，接管即停发。

**本卡交付**　分开观察、试算、选案、获准的 macro 步骤、回读与重算。按方案摘要、动作、区域、成员和有效期逐步核对当前批次。

**边界**　仅生成内部批次清单，实际投递沿用已有获准入口。不得扩大工具权限或让求解器自行发令。

**通过条件**　原子只读模式无待发动作。接管、过期、目标改变或上一步未核实时停止后续部分并保留待对账项。重新选择必须重新确认。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/boundedCommandPlan.ts`
- 新增 `mcp-server/test/boundedCommandPlan.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/boundedCommandPlan.test.mjs
```

**本人验收**　本人核同一计划在未选案、已确认、过期和玩家接管四种状态下的步骤。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-13-04"></a>

### ACT-13-04　在已有执行适配器处落实逐批复核与停发

`ACT → ACT-EXEC → ACT-13 → ACT-13-04` · 内部实现 · 联合依赖第 36 层

**工作项**　[L2-I5-01](../l1-l2-lifecycle-coverage.md#l2-i5-01)

**前置**　[ACT-13-03](#act-13-03)、[GOV-02-02](01-foundation.md#gov-02-02)、[ACT-08-06](02-native.md#act-08-06)

**原工作项关联的 L1 事实**　[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)

**适用条件**　必须具备受限入口和可取回的逐员原始证据。若仅内部可见且无合法传递路径，保持建议模式，另列待审接口。

**复用与核对**　先核 BEN-01-01、BEN-01-04 的可用范围。已有工具分级。联动每批重验动作、区域、窗口和控制权，接管即停发。

**本卡交付**　用现有获准的调用接口消费逐批计划和最新 L1 资格，只转交已确认且实际支持的步骤，返回原请求键、回读与中止记录。

**边界**　仅限内部显式调用的适配器。不得接通默认自主循环，不绕过权限、不增加新动作。

**通过条件**　测试替身逐步记录实际调用。无权限、越区、超时或中途接管后后续调用数为零。缺逐员保障时不得降级成按总数成功。

**候选 ExactWriteSet**　2 个整文件

- 新增 `agent-runner/src/boundedUnitExecutor.ts`
- 新增 `agent-runner/tests/boundedUnitExecutor.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/boundedUnitExecutor.test.mjs
```

**本人验收**　本人运行可追踪的模拟调用并检查停发。在单独授权的副本以现有合法动作核一次接管后的真实回读。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-13-05"></a>

### ACT-13-05　用实际损失和保护对象状态交回任务结果

`ACT → ACT-EXEC → ACT-13 → ACT-13-05` · 内部计算 · 联合依赖第 37 层

**工作项**　[L2-I5-03](../l1-l2-lifecycle-coverage.md#l2-i5-03)

**前置**　[CMP-30-08](#cmp-30-08)、[ACT-13-04](#act-13-04)、[OBS-08-04](02-native.md#obs-08-04)、[ACT-11-03](#act-11-03)

**原工作项关联的 L1 事实**　[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)

**复用与核对**　先核 BEN-01-05、BEN-02-03 的可用范围。任务结果要含保护对象、真实损失和下一步选择。战略决定交还 L3。

**本卡交付**　按目标逐项列完成证据、成员去向、真实损失、保护对象、未确认动作和下一步可选建议，标明何时交回 L3。

**边界**　不代替自然胜负判定或自动续订授权。

**通过条件**　目标已达但保护对象先毁时不能全局通过。失联不写入已证损失，未核实动作保留原键。交回后无后继战略自动启动。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/operationHandover.ts`
- 新增 `mcp-server/test/operationHandover.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/operationHandover.test.mjs
```

**本人验收**　本人对照局部成功、目标失效和接管三组回执，核查交回范围。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CAM-05　科技与跨区供给的计划依据

<a id="cam-05-01"></a>

### CAM-05-01　按指定工程列出科技前置与当前可用替代

`CAM → CAM-FIDELITY → CAM-05 → CAM-05-01` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-J1-01](../l1-l2-lifecycle-coverage.md#l2-j1-01)

**前置**　[CAM-04-02](02-native.md#cam-04-02)、[KNW-07-02](03-production.md#knw-07-02)、[CMP-17-03](03-production.md#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-07-01](../l1-l2-lifecycle-coverage.md#l1-07-01)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 BEN-02-04 的可用范围。已有科技树节点和未来评测约定。仍需算机会成本与替代案，未运行的评测保留未运行。

**本卡交付**　对指定工程追溯已解锁和缺失的科技节点、研究消耗、现成替代与被占资源的其他用途，按同一库存池去重。

**边界**　只计算工程前置，不自动研究或选战略。

**通过条件**　两条分支共享一项前置只扣一次。没有科技读数时不推断可研究，明确当前可用替代和仍缺的对象。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/researchAlternatives.ts`
- 新增 `mcp-server/test/researchAlternatives.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/researchAlternatives.test.mjs
```

**本人验收**　本人拿同一工程查询两份不同科技快照，抽查公共节点和材料去向。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cam-05-02"></a>

### CAM-05-02　将研究资格、可支付、已解锁与现场可建分开

`CAM → CAM-FIDELITY → CAM-05 → CAM-05-02` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-J1-03](../l1-l2-lifecycle-coverage.md#l2-j1-03)

**前置**　[CAM-05-01](#cam-05-01)、[CAM-04-03](02-native.md#cam-04-03)、[CMP-24-04](#cmp-24-04)

**原工作项关联的 L1 事实**　[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 BEN-02-04 的可用范围。研究条件、可支付、已解锁、现场可建分别核对。保留防守库存，求解不触发研究。

**本卡交付**　以实际研究状态和现场规则分别判定四种条件，把首波保护储备和其他已承诺材料从可支付量扣除。

**边界**　不调用研究接口，不代替扣费回执，也不改变保护要求。

**通过条件**　总库存够但花费后保不住首波时列出冲突。已解锁但地图禁建不能显示为现场可用，历史研究回执须核当前版本。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/researchReserveCheck.ts`
- 新增 `mcp-server/test/researchReserveCheck.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/researchReserveCheck.test.mjs
```

**本人验收**　本人将首波预留调至刚好够和多一件，核资格、净可支付与零研究动作。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cam-05-03"></a>

### CAM-05-03　在同一交付条件下比较立即、分期与研究后开工

`CAM → CAM-FIDELITY → CAM-05 → CAM-05-03` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-J1-02](../l1-l2-lifecycle-coverage.md#l2-j1-02)

**前置**　[CAM-05-02](#cam-05-02)、[CMP-21-03](03-production.md#cmp-21-03)、[CMP-22-04](03-production.md#cmp-22-04)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 BEN-02-04、CMP-04-02 的可用范围。已有物料需求。需同一交付点对照立即、分期和研究后三条时间线。

**本卡交付**　保持目标、终点、预算和工期依据，分列立即建设、分期建设与先研究再建设的投资、机会成本、累计交付和延误。

**边界**　不默认选择最快或最高科技路线，未执行的评测留作待验。

**通过条件**　研究后单件更省但错过首个交付期时必须显示矛盾。研究耗时无据时期限留未知。未解锁路径标条件性。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/researchInvestmentOptions.ts`
- 新增 `mcp-server/test/researchInvestmentOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/researchInvestmentOptions.test.mjs
```

**本人验收**　本人对照三条时间线，删除一项研究耗时并检查仍可证明的部分。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cam-05-04"></a>

### CAM-05-04　在规则支持时逐批核对跨区物流事实

`CAM → CAM-FIDELITY → CAM-05 → CAM-05-04` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-J2-01](../l1-l2-lifecycle-coverage.md#l2-j2-01)

**前置**　[CAM-05-02](#cam-05-02)、[CAM-04-01](02-native.md#cam-04-01)、[CAM-04-06](02-native.md#cam-04-06)、[CMP-23-01](03-production.md#cmp-23-01)

**原工作项关联的 L1 事实**　[L1-07-01](../l1-l2-lifecycle-coverage.md#l1-07-01)、[L1-07-03](../l1-l2-lifecycle-coverage.md#l1-07-03)、[L1-07-04](../l1-l2-lifecycle-coverage.md#l1-07-04)

**复用与核对**　先核 BEN-02-04 的可用范围。区块信息不证明运输。补发射、在途、实际到达和收货端库存的同批证据。

**本卡交付**　按星球、区块、批次和时刻联结可用路线、已发、在途、到达与两地库存，只向当前规划提供有证区间。

**边界**　补足规划端消费，不改原生运输工具，无跨区事实时单区规划仍可用。

**通过条件**　只有发射设置或源端库存减少不构成到货。重复回执只认一次，同名异区不可混算。工具不支持时返回未支持。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/sectorTransferEvidence.ts`
- 新增 `mcp-server/test/sectorTransferEvidence.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/sectorTransferEvidence.test.mjs
```

**本人验收**　本人用两份隔离区块记录核对同一批货，移除到达记录查看缺口。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cam-05-05"></a>

### CAM-05-05　核发出地保护量后比较本地生产与调入

`CAM → CAM-FIDELITY → CAM-05 → CAM-05-05` · 内部计算 · 联合依赖第 31 层

**工作项**　[L2-J2-02](../l1-l2-lifecycle-coverage.md#l2-j2-02)

**前置**　[CAM-05-04](#cam-05-04)、[CMP-21-01](03-production.md#cmp-21-01)、[CMP-23-04](03-production.md#cmp-23-04)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-07-04](../l1-l2-lifecycle-coverage.md#l1-07-04)、[L1-07-05](../l1-l2-lifecycle-coverage.md#l1-07-05)

**复用与核对**　先核 BEN-02-04 的可用范围。按已允许路线和已有运输机制比较两地成本。未到货、超时或原区破底线不承诺供给。

**本卡交付**　在允许路线内按批量、实际发货间隔、运输时延和收货容量比较本地生产与调入，逐区保留必需库存。

**边界**　只评获准路线，不创建运输配置，不把后台估计计作真实货物。

**通过条件**　发出地跌破底线、收货地无空间、超时未到和批次过期均不得承诺可用。零库存与库存缺测分开。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/sectorSupplyOptions.ts`
- 新增 `mcp-server/test/sectorSupplyOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/sectorSupplyOptions.test.mjs
```

**本人验收**　本人调低原区库存和目的地容量，复核结论、瓶颈及本地路线可用性。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cam-05-06"></a>

### CAM-05-06　按区块区分活跃读数、后台估计与重载事实

`CAM → CAM-FIDELITY → CAM-05 → CAM-05-06` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-J2-03](../l1-l2-lifecycle-coverage.md#l2-j2-03)

**前置**　[CAM-05-04](#cam-05-04)、[CAM-04-07](02-native.md#cam-04-07)、[CAM-03-04](02-native.md#cam-03-04)

**原工作项关联的 L1 事实**　[L1-07-03](../l1-l2-lifecycle-coverage.md#l1-07-03)、[L1-07-05](../l1-l2-lifecycle-coverage.md#l1-07-05)、[L1-09-03](../l1-l2-lifecycle-coverage.md#l1-09-03)

**复用与核对**　先核 CAM-01-03、BEN-02-04 的可用范围。已有切区和读档的宿主边界。区分活跃与后台估算，跨星可达需独立证明。

**本卡交付**　给各区数据记录采样时点、活跃状态与来源，返回区块后以现场重算替换失效预测，列出差异及需要重新授权的动作。

**边界**　不发射、不切区、不加载存档，缺跨区能力不封锁本地计算。

**通过条件**　同一资源的后台估计和现场读数不能相加。没有跨星互运证据时不连边。切区或读档需要宿主决定，旧局权限无效。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/sectorFactValidity.ts`
- 新增 `mcp-server/test/sectorFactValidity.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/sectorFactValidity.test.mjs
```

**本人验收**　本人用离开前、后台和返回后的三组记录核对差异及无授权时的停点。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-31　分期推进与战损恢复

<a id="cmp-31-01"></a>

### CMP-31-01　恢复既有基地时逐设施核实可改范围

`CMP → CMP-CALC → CMP-31 → CMP-31-01` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-J3-01](../l1-l2-lifecycle-coverage.md#l2-j3-01)

**前置**　[CAM-03-05](02-native.md#cam-03-05)、[CAM-03-06](02-native.md#cam-03-06)、[CMP-23-01](03-production.md#cmp-23-01)、[CMP-28-08](#cmp-28-08)、[CMP-17-03](03-production.md#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-09-01](../l1-l2-lifecycle-coverage.md#l1-09-01)、[L1-09-04](../l1-l2-lifecycle-coverage.md#l1-09-04)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)

**复用与核对**　先核 CAM-01-03、BEN-01-02 的可用范围。首轮先约定差异样例和只读存档清单。既有工程、玩家资产和重载后实际可改范围仍须逐项复核。

**本卡交付**　绑定恢复后真实局次与玩家保留清单，分别重验产线、供电、库存和单位。逐项注明现存、缺测、已变更以及本次获准处理范围。

**边界**　只读恢复，历史存档和日志不授予当前写权。

**通过条件**　同名布局换了世界时旧确认无效。玩家新铺线路及归属不明设施不得当作可拆对象，失联单位不可注销。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/baseRecoverySnapshot.ts`
- 新增 `mcp-server/test/baseRecoverySnapshot.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/baseRecoverySnapshot.test.mjs
```

**本人验收**　本人从获准副本重载并手改一条线路，核对保留对象与可用计划。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-31-02"></a>

### CMP-31-02　按关键服务优先级比较灾后修复与临时保供

`CMP → CMP-CALC → CMP-31 → CMP-31-02` · 内部计算 · 联合依赖第 35 层

**工作项**　[L2-J3-02](../l1-l2-lifecycle-coverage.md#l2-j3-02)

**前置**　[CMP-31-01](#cmp-31-01)、[CMP-23-08](03-production.md#cmp-23-08)、[LOG-08-04](#log-08-04)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**适用条件**　仅使用已验证的对应星球公用工程和维修条件。未采用维修的分支列出缺证或其他可选路径。 选择建筑维修时需有 CMP-26-02。

**复用与核对**　先核 BEN-01-04 的可用范围。依据 L3 服务优先级排修复、保供和重建，显式计算停线时长与损失，未授权不拆旧线。

**本卡交付**　按调用方指定的关键服务逐项核实可修资产、临时供电、补防和材料抢占，给出服务恢复窗口与最低交付。

**边界**　只比较授权内修复和临时方案，不在本卡规划拆建。

**通过条件**　先保供和先补防时使用同一份库存。维修不可作用于已毁设施，供电临时恢复不能直接报产线复产。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/serviceRestorationOptions.ts`
- 新增 `mcp-server/test/serviceRestorationOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/serviceRestorationOptions.test.mjs
```

**本人验收**　本人调换服务顺序后核临时电源负载、两项最低服务和实际损失。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-31-03"></a>

### CMP-31-03　按重建许可和真实到货核算复产时间

`CMP → CMP-CALC → CMP-31 → CMP-31-03` · 内部计算 · 联合依赖第 36 层

**工作项**　[L2-J3-02](../l1-l2-lifecycle-coverage.md#l2-j3-02)

**前置**　[CMP-31-02](#cmp-31-02)、[ACT-10-02](03-production.md#act-10-02)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**适用条件**　重建时须有 CMP-26-03 的逐设施资格证据。没有重建资格时只核非拆改恢复，不解锁任何重建。

**复用与核对**　先核 BEN-01-04 的可用范围。依据 L3 服务优先级排修复、保供和重建，显式计算停线时长与损失，未授权不拆旧线。

**本卡交付**　对已毁对象逐项检查独立重建资格，排入施工、配置核实、重新供料和终点复产，计算停线时长与累计损失。

**边界**　不自动清除现有设施，不复用历史凭据或代行施工。

**通过条件**　建筑重现而末端没有收货时仍未复产。未获重建许可、原位置已被占用、工时无据分别给出状态。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/rebuildRecoveryTimeline.ts`
- 新增 `mcp-server/test/rebuildRecoveryTimeline.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/rebuildRecoveryTimeline.test.mjs
```

**本人验收**　本人检查从受损到恢复的整段记录，对照建成时刻和首次稳定交付。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-31-04"></a>

### CMP-31-04　按被修改的事实选择性失效缓存和旧计划

`CMP → CMP-CALC → CMP-31 → CMP-31-04` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-J4-03](../l1-l2-lifecycle-coverage.md#l2-j4-03)

**前置**　[KNW-06-03](02-native.md#knw-06-03)、[CMP-17-03](03-production.md#cmp-17-03)、[CMP-17-04](03-production.md#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)、[L1-11-03](../l1-l2-lifecycle-coverage.md#l1-11-03)、[L1-11-05](../l1-l2-lifecycle-coverage.md#l1-11-05)

**复用与核对**　先核 GOV-01-02 的可用范围。缺按内容、弹药和配方依赖选择性失效的维护机制。历史记录按原版本解释。

**本卡交付**　根据版本、配方、弹药和工况依赖，从 L1 已给的变化清单找出失效公式、容量证明及下游候选。历史回放仍绑定原版。

**边界**　只处理内部计划依赖，不重写旧证据、热替换游戏类或自动迁移用户数据。

**通过条件**　只改一种配方或弹种，仅相关派生值失效。无法证明依赖完整时扩大未知范围，未复验项不进入新方案。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/plannerDependencyValidity.ts`
- 新增 `mcp-server/test/plannerDependencyValidity.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/plannerDependencyValidity.test.mjs
```

**本人验收**　本人分别修改一条公式依据和一项无关配置，核失效对象和旧报告可读性。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## BEN-24　全局衔接、受限运行与验收清单

<a id="ben-24-01"></a>

### BEN-24-01　复核长局中重载、玩家改线与旧授权失效

`BEN → BEN-EVAL → BEN-24 → BEN-24-01` · 验证 · 联合依赖第 37 层

**工作项**　[L2-J3-03](../l1-l2-lifecycle-coverage.md#l2-j3-03)

**前置**　[CMP-31-03](#cmp-31-03)、[BEN-16-01](02-native.md#ben-16-01)、[BEN-13-03](01-foundation.md#ben-13-03)、[BEN-20-04](#ben-20-04)、[BEN-21-03](#ben-21-03)

**原工作项关联的 L1 事实**　[L1-04-06](../l1-l2-lifecycle-coverage.md#l1-04-06)、[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)、[L1-09-05](../l1-l2-lifecycle-coverage.md#l1-09-05)、[L1-09-06](../l1-l2-lifecycle-coverage.md#l1-09-06)

**适用条件**　如采用前沿或出击场景，另附 ACT-13-05、BEN-22-03 的有效记录。

**复用与核对**　先核 BEN-01-02、BEN-01-03、BRG-01-02 的可用范围。工程世界与证据自报预期会冲突。先修冻结身份判断，长期压力、灾后重算和跨局交接留待后续。

**本卡交付**　保留正常波次的长局轨迹，分段检查重载、人工插手、权限变化、资源压力和重算后的工程恢复，逐项定位停发与真实损失。

**边界**　不通过脚本改档、注入资源或强制切区。涉及进攻场景时再核 I5，守备和生产可独立验证。

**通过条件**　玩家改线后不得覆盖保留段。旧凭据在新局不能继续下发。资源紧张时低优先任务不得占用关键储备。断档不算连续运行。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-long-game-recovery.mjs`
- 新增 `evaluation/fixtures/long-game-recovery.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-long-game-recovery.mjs --selftest
```

**本人验收**　本人在隔离副本正常运行、手动改线与重载，核实际补给、恢复时间、授权变化及损失。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-24-02"></a>

### BEN-24-02　核验每个正式场景的脱敏证据索引

`BEN → BEN-EVAL → BEN-24 → BEN-24-02` · 验证 · 联合依赖第 22 层

**工作项**　[L2-J5-01](../l1-l2-lifecycle-coverage.md#l2-j5-01)

**前置**　[BEN-10-01](01-foundation.md#ben-10-01)、[BEN-17-02](03-production.md#ben-17-02)、[BEN-23-01](#ben-23-01)

**原工作项关联的 L1 事实**　[L1-00-05](../l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)、[L1-11-01](../l1-l2-lifecycle-coverage.md#l1-11-01)

**复用与核对**　先核 BEN-01-05、BEN-02-01、BEN-02-02 的可用范围。首轮沉淀隔离环境和第一条铜线证据。双星、实战、重载和长局仍需各自留样。

**本卡交付**　核版本、规则、初始地图摘要、目标、授权范围、原始记录索引、证据用途和复测条件，分列两星、出厂、守波、恢复和长局样例。

**边界**　只验本地脱敏清单，不读真实存档或把私有记录写进公开文档。

**通过条件**　缺初始条件、发现本机凭据或无法定位原始证据时拒绝复用。沙盒、无限资源、调试与正式记录分开，结论不得混用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-scenario-manifest.mjs`
- 新增 `evaluation/fixtures/planning-scenario-manifest.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-scenario-manifest.mjs --selftest
```

**本人验收**　本人检查一个合格样例，再用人造敏感占位符和缺项样例验证拒绝。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-24-03"></a>

### BEN-24-03　按能力、版本和工况区分估算、预检与实测

`BEN → BEN-EVAL → BEN-24 → BEN-24-03` · 验证 · 联合依赖第 30 层

**工作项**　[L2-J5-02](../l1-l2-lifecycle-coverage.md#l2-j5-02)

**前置**　[BEN-24-02](#ben-24-02)、[KNW-06-01](02-native.md#knw-06-01)、[CMP-31-04](#cmp-31-04)、[GOV-04-01](02-native.md#gov-04-01)

**原工作项关联的 L1 事实**　[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-00-06](../l1-l2-lifecycle-coverage.md#l1-00-06)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**复用与核对**　先核 OBS-05-01、GOV-01-02 的可用范围。先列能力与开销基线。区分估算、预检、可执行及已测边界，补取消、长稳与主线程预算。

**本卡交付**　以每项能力为单位，分别登记可估算、可预检、允许执行、实测范围、不支持和失效原因，追溯其依赖和必要权限。

**边界**　只报告能力和证据，不修改工具配置或批准新的执行权限。

**通过条件**　可执行但没有实测不得标验证通过。欠缺必要事实时仅保留有依据部分，授权不足关闭对应动作，恢复读权不自动复活写权。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-capability-levels.mjs`
- 新增 `evaluation/fixtures/planning-capability-levels.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-capability-levels.mjs --selftest
```

**本人验收**　本人选择同一能力在三个版本与权限组合下查表，核每项证据去向。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-24-04"></a>

### BEN-24-04　核对端到端耗时、内存与取消边界

`BEN → BEN-EVAL → BEN-24 → BEN-24-04` · 验证 · 联合依赖第 29 层

**工作项**　[L2-J5-02](../l1-l2-lifecycle-coverage.md#l2-j5-02)

**前置**　[BEN-10-02](01-foundation.md#ben-10-02)、[BEN-14-07](02-native.md#ben-14-07)、[BEN-14-08](02-native.md#ben-14-08)、[BEN-14-09](02-native.md#ben-14-09)、[CMP-17-04](03-production.md#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-00-06](../l1-l2-lifecycle-coverage.md#l1-00-06)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**复用与核对**　先核 OBS-05-01、GOV-01-02 的可用范围。先列能力与开销基线。区分估算、预检、可执行及已测边界，补取消、长稳与主线程预算。

**本卡交付**　对同样本比较原生采样、冻结、求解、回放分段耗时和内存，单列 Arc 主线程占用、取消生效及跨局残留。

**边界**　复用既有性能门槛和长稳报告，不另造宽松阈值。

**通过条件**　取消后迟到结果不得投入新局。未归还队列、缺少关键分位数或超出既有预算必须如实记录。空载与满载不可混比。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-runtime-budget.mjs`
- 新增 `evaluation/fixtures/planning-runtime-budget.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-runtime-budget.mjs --selftest
```

**本人验收**　本人用同一组负载查看各段耗时，并中途取消一次核真实释放和旧结果去向。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-24-06"></a>

### BEN-24-06　核对跨区实际到货与单区降级

`BEN → BEN-EVAL → BEN-24 → BEN-24-06` · 验证 · 联合依赖第 32 层

**工作项**　[L2-J2-01](../l1-l2-lifecycle-coverage.md#l2-j2-01)、[L2-J2-02](../l1-l2-lifecycle-coverage.md#l2-j2-02)、[L2-J2-03](../l1-l2-lifecycle-coverage.md#l2-j2-03)

**前置**　[CAM-05-05](#cam-05-05)、[CAM-05-06](#cam-05-06)、[CAM-04-06](02-native.md#cam-04-06)

**原工作项关联的 L1 事实**　[L1-07-01](../l1-l2-lifecycle-coverage.md#l1-07-01)、[L1-07-03](../l1-l2-lifecycle-coverage.md#l1-07-03)、[L1-07-04](../l1-l2-lifecycle-coverage.md#l1-07-04)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-07-05](../l1-l2-lifecycle-coverage.md#l1-07-05)、[L1-09-03](../l1-l2-lifecycle-coverage.md#l1-09-03)

**适用条件**　跨区场景专用。缺少合法路线时只保留单区回退验证，不宣称跨区通过。

**复用与核对**　先核 BEN-02-04、CAM-01-03 的可用范围。区块信息不证明运输。补发射、在途、实际到达和收货端库存的同批证据。

**本卡交付**　对同一批跨区物料串联原区保留量、实际发出、目的地区块收到和返回后的现场核对，分别记录在途及后台估算。

**边界**　仅在宿主和规则支持时复核真实货运，脚本不得触发发射、切图或加载。

**通过条件**　源区低于最低储备、目标区未收到与区块数据过期三例各自拒绝承诺。关闭跨区能力后原单区方案仍可复算。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-sector-delivery-reconciliation.mjs`
- 新增 `evaluation/fixtures/sector-delivery-reconciliation.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-sector-delivery-reconciliation.mjs --selftest
```

**本人验收**　本人对照一次合法运输前后两地库存和返回后的实际读数，撤掉目的地回执核对降级。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-24-05"></a>

### BEN-24-05　同一套场景核完整、缺测与受限三种运行结果

`BEN → BEN-EVAL → BEN-24 → BEN-24-05` · 验证 · 联合依赖第 38 层

**工作项**　[L2-J5-01](../l1-l2-lifecycle-coverage.md#l2-j5-01)、[L2-J5-02](../l1-l2-lifecycle-coverage.md#l2-j5-02)、[L2-J5-03](../l1-l2-lifecycle-coverage.md#l2-j5-03)

**前置**　[BEN-24-01](#ben-24-01)、[BEN-24-03](#ben-24-03)、[BEN-24-04](#ben-24-04)、[GOV-05-02](#gov-05-02)、[BEN-17-03](03-production.md#ben-17-03)、[BEN-23-04](#ben-23-04)、[CMP-27-05](#cmp-27-05)

**原工作项关联的 L1 事实**　[L1-00-05](../l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)、[L1-11-01](../l1-l2-lifecycle-coverage.md#l1-11-01)、[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-00-06](../l1-l2-lifecycle-coverage.md#l1-00-06)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)、[L1-11-03](../l1-l2-lifecycle-coverage.md#l1-11-03)、[L1-11-05](../l1-l2-lifecycle-coverage.md#l1-11-05)、[L1-11-06](../l1-l2-lifecycle-coverage.md#l1-11-06)

**适用条件**　完整结论核两星各自的工艺、实建与实收记录。涉及跨区时另需 CAM-05-04 至 CAM-05-06，含机动联动时另需 BEN-22-03。 跨区和前沿实战分别取 BEN-24-06、BEN-22-04 的对应记录。

**复用与核对**　核对双星完整结论前尤其检查实际产出、真实离厂和到达证据。按适用情况引用 BEN-19-01、BEN-19-04、BEN-19-05、BEN-21-01、BEN-21-02 和 BEN-21-03。

**本卡交付**　按双星各自的已验场景分别保持任务目标不变，对照完整能力、去掉关键读数、限制动作权限三种情况，串起观测、求解、确认、回读和交接。

**边界**　整体验收不能代签或越过各专项。单星可独立交付，双星结论须两边实证齐全。

**通过条件**　每例逐步标出仍可信结论和首个必须停止的位置。没有供给证据不承诺交付，缺写权保留只读建议。缺任何星球的必测项不得声明双星完整。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-lifecycle-acceptance-matrix.mjs`
- 新增 `evaluation/fixtures/lifecycle-acceptance-matrix.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-lifecycle-acceptance-matrix.mjs --selftest
```

**本人验收**　本人各选一条蓝星与红星完整记录，分三档运行，检查失证和限权时无新增写动作及对应可追溯结果。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## BEN-23　历史回放、校准与退役验证

<a id="ben-23-01"></a>

### BEN-23-01　隔离调试、固定回归和独立保留地图

`BEN → BEN-EVAL → BEN-23 → BEN-23-01` · 验证 · 联合依赖第 21 层

**工作项**　[L2-J4-01](../l1-l2-lifecycle-coverage.md#l2-j4-01)

**前置**　[BEN-17-02](03-production.md#ben-17-02)、[BEN-05-01](../../dispatch/BEN.json)、[BEN-05-02](../../dispatch/BEN.json)、[BEN-04-01](../../dispatch/BEN.json)

**原工作项关联的 L1 事实**　[L1-00-05](../l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-00-06](../l1-l2-lifecycle-coverage.md#l1-00-06)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**适用条件**　BEN-05-02 已于 f26a074 核销，复用原有离线题集、回归与续跑。另核 BEN-04-01 最终证据。完整覆盖则撤回，部分覆盖仅补本卡缺口。

**复用与核对**　先核 BEN-05-01 的可用范围。已有工业样例和评测任务。分离调参集、回归集和保留集，冻结预算，记录失败和收益来源。

**本卡交付**　按地图来源与派生关系登记样本分组、版本、预算和用途。锁定评估前所用集合，报告跨组污染和未执行项。

**边界**　只核脱敏索引，不复制用户存档。既有实验室样本和已签门槛继续生效。

**通过条件**　同一底图的旋转、重命名和重存不能一份调参一份保留。无独立样本不得宣称泛化改进，失败用例不得被丢弃。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-corpus-split.mjs`
- 新增 `evaluation/fixtures/planning-corpus-split.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-corpus-split.mjs --selftest
```

**本人验收**　本人将同源图分别置入两个用途组，检查拒绝理由，再用真正独立样本复核。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-23-02"></a>

### BEN-23-02　用等预算对照分辨算法的独有收益

`BEN → BEN-EVAL → BEN-23 → BEN-23-02` · 验证 · 联合依赖第 22 层

**工作项**　[L2-J4-01](../l1-l2-lifecycle-coverage.md#l2-j4-01)

**前置**　[BEN-23-01](#ben-23-01)、[CMP-17-04](03-production.md#cmp-17-04)、[BEN-05-02](../../dispatch/BEN.json)、[BEN-04-01](../../dispatch/BEN.json)

**原工作项关联的 L1 事实**　[L1-00-05](../l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-00-06](../l1-l2-lifecycle-coverage.md#l1-00-06)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**适用条件**　BEN-05-02 已于 f26a074 核销，复用原有离线题集、回归与续跑。另核 BEN-04-01 最终证据。完整覆盖则撤回，部分覆盖仅补本卡缺口。

**复用与核对**　先核 BEN-05-01 的可用范围。已有工业样例和评测任务。分离调参集、回归集和保留集，冻结预算，记录失败和收益来源。

**本卡交付**　在固定目标、约束、样本、种子和预算下分别启停单一方法，核有效候选、首解成本、独有改善、失败反例与截断范围。

**边界**　不以调试集成绩更改正式评价标准或生产策略。

**通过条件**　重复候选不计独有收益。只有预算变大才改善时比较无效。按失败样本和未完成运行分别列数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-method-ablation.mjs`
- 新增 `evaluation/fixtures/planning-method-ablation.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-method-ablation.mjs --selftest
```

**本人验收**　本人选择一个方法，在同图同额下启停各一次，查看独有候选和相同失败。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-23-03"></a>

### BEN-23-03　按星球、版本和工况配对预测与实收

`BEN → BEN-EVAL → BEN-23 → BEN-23-03` · 验证 · 联合依赖第 22 层

**工作项**　[L2-J4-02](../l1-l2-lifecycle-coverage.md#l2-j4-02)

**前置**　[BEN-23-01](#ben-23-01)、[OBS-06-02](01-foundation.md#obs-06-02)、[BEN-17-02](03-production.md#ben-17-02)、[BEN-08-01](../../dispatch/BEN.json)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**适用条件**　先验 BEN-08-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BEN-03-01、BEN-08-02 的可用范围。双料复算只覆盖原验收工况。跨星球、装备、地形及工况校准还须独立保留集。

**本卡交付**　按机制、版本、星球、设备、地形、终点、实际窗口和启用条件配对预测与观测，分别记录覆盖、偏差和不可比原因。

**边界**　复用现行专项阈值。误差只在同口径样本上计算，不可被当作选优结论。

**通过条件**　旧桥对记录不可验证整阵。缺任一必需窗口、改变工况、试验污染或异局混配须拒收。真实零产量和缺测分开。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-estimate-pairs.mjs`
- 新增 `evaluation/fixtures/planning-estimate-pairs.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-estimate-pairs.mjs --selftest
```

**本人验收**　本人对照一组原始预测和实收，删去一个窗口再查排除项。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-23-04"></a>

### BEN-23-04　在独立保留集核校准与换案收益

`BEN → BEN-EVAL → BEN-23 → BEN-23-04` · 验证 · 联合依赖第 23 层

**工作项**　[L2-J4-02](../l1-l2-lifecycle-coverage.md#l2-j4-02)

**前置**　[BEN-23-02](#ben-23-02)、[BEN-23-03](#ben-23-03)、[BEN-08-01](../../dispatch/BEN.json)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**适用条件**　先验 BEN-08-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BEN-03-01、BEN-08-02 的可用范围。双料复算只覆盖原验收工况。跨星球、装备、地形及工况校准还须独立保留集。

**本卡交付**　固定校准前后版本，在未参与调参的样本对照预测误差。只有同条件实测另一候选才另算选案改善，同时列负收益。

**边界**　不修改模型参数、验收阈值或历史结果。

**通过条件**　预测更准但原选案不变时不能报增产。没有另一候选实测时选案差距标未知。保留集泄漏或样本不足时不作放行结论。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-calibration-holdout.mjs`
- 新增 `evaluation/fixtures/planning-calibration-holdout.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-calibration-holdout.mjs --selftest
```

**本人验收**　本人切换保留样本与调参样本，核查误差、推荐变更及实收三栏。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## GOV-05　规划能力的交接和扩展约束

<a id="gov-05-01"></a>

### GOV-05-01　逐版核对规划历史回放与迁移说明

`GOV → GOV-RELEASE → GOV-05 → GOV-05-01` · 验证 · 联合依赖第 30 层

**工作项**　[L2-J4-03](../l1-l2-lifecycle-coverage.md#l2-j4-03)

**前置**　[CMP-31-04](#cmp-31-04)、[GOV-04-01](02-native.md#gov-04-01)

**原工作项关联的 L1 事实**　[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)、[L1-11-03](../l1-l2-lifecycle-coverage.md#l1-11-03)、[L1-11-05](../l1-l2-lifecycle-coverage.md#l1-11-05)

**复用与核对**　先核 GOV-01-02 的可用范围。缺按内容、弹药和配方依赖选择性失效的维护机制。历史记录按原版本解释。

**本卡交付**　按旧报告的内容集、版本和公式编号复核历史回放，列出兼容项、替代路径、缺失解释及迁移后需重验的能力。

**边界**　不自动转换数据，不删除旧报告或停用仍被引用的能力。

**通过条件**　旧报告仍能按旧规则解释。只有新版本参数时不得悄悄复算成旧结果，缺兼容器须明确保留历史只读。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-replay-compatibility.mjs`
- 新增 `evaluation/fixtures/planning-replay-compatibility.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-replay-compatibility.mjs --selftest
```

**本人验收**　本人在新旧样例间切换，核历史结果、迁移提示与失效清单。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="gov-05-02"></a>

### GOV-05-02　按复验结果逐项恢复能力并隔离新增机制

`GOV → GOV-RELEASE → GOV-05 → GOV-05-02` · 验证 · 联合依赖第 31 层

**工作项**　[L2-J5-03](../l1-l2-lifecycle-coverage.md#l2-j5-03)

**前置**　[GOV-05-01](#gov-05-01)、[BEN-24-03](#ben-24-03)、[GOV-04-02](02-native.md#gov-04-02)、[LIC-02-01](01-foundation.md#lic-02-01)

**原工作项关联的 L1 事实**　[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)、[L1-11-03](../l1-l2-lifecycle-coverage.md#l1-11-03)、[L1-11-05](../l1-l2-lifecycle-coverage.md#l1-11-05)、[L1-11-06](../l1-l2-lifecycle-coverage.md#l1-11-06)

**复用与核对**　先核 GOV-01-02、LIC-01-02 的可用范围。版本切换按能力逐项恢复，未重测的写能力关闭。新机制先核身份、授权和证据。

**本卡交付**　对新版本、新星球、Mod 或新增机制分别登记身份、许可、来源、适用条件和可复用求解器，输出允许恢复的范围与待复测项。

**边界**　只列维护建议，不安装组件、不改许可、不实际启用任何工具。

**通过条件**　一个机制通过不恢复其他未测写能力。缺许可或事实依据时阻断该适配，旧版只读证据仍可追溯。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-extension-readiness.mjs`
- 新增 `evaluation/fixtures/planning-extension-readiness.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-extension-readiness.mjs --selftest
```

**本人验收**　本人输入一个已验证版本和一个缺依据的新机制，检查支持、受限、待复验三种输出。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

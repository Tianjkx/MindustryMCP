# 规划输入、生产和扩建 · 任务卡入库稿

> 类别：计划
> 说明：计划 · 待办任务
> 阶段：DRAFT · 本批 16 个任务包，88 张任务卡
> 维护说明：工作项、前置、文件或验收变化时，先重查原始证据和受影响依赖。

[本批登记数据](03-production.json) · [工作项原表](../l1-l2-lifecycle-coverage.md) · [最初拆分](../l1-l2-lifecycle-cards.md) · [派发规则](../../../protocols/tooling-task-card.md)

## 适用范围

本批处理 L2 基础、生产、增量改造及对照测量。特定星球或工况只绑定实际用到的依赖，其他分支保留条件。

对多种方案始终保持目标、版本、地图、输入证据和搜索预算一致。判据以源计划的阶段验收为上限，单项通过不代表完整阶段已证。

内部计算卡须通过具名输入输出接到前置读面，测试直接调用生产函数。至少回放一份带版本与来源的上游真实样例，再只改一个要素构造反例。只有合成样例时保留离线结果，并把现场衔接列为未验。复用现有能力，不另写遇到特殊样例才成立的求解逻辑。

每张卡只解决本项列出的缺口。阶段验收须合看原计划全部工作项和必选环境。待选工况、可选机制与替代分支只在明确采用时才加入该次实施计划，不能用不相关星球或场景的缺测一并封锁基础路径。

原工作项所列 L1 事实是检查来源的范围。各卡须指明本次实际使用的字段、可见资格、缺测和时效，不能把表中全部引用都当作硬依赖。文件顺序只列原依赖不能保证互斥时补上的前置。

工业实验室网页相关检查使用 Node.js 24.21.0 或更高版本，并沿用该包已有的浏览器测试环境。其他包依各自的版本要求。涉及游戏实收时在各自独立的隔离副本运行。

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
| `ACT-10` | 规划请求、执行确认和接管边界 | [ACT-10-01](#act-10-01)、[ACT-10-02](#act-10-02) |
| `BEN-17` | 预览、履约与复盘证据 | [BEN-17-01](#ben-17-01)、[BEN-17-02](#ben-17-02)、[BEN-17-03](#ben-17-03) |
| `KNW-07` | 双星内容与原生规则的可用性 | [KNW-07-01](#knw-07-01)、[KNW-07-02](#knw-07-02) |
| `CMP-17` | 多类资源与可用性预订 | [CMP-17-01](#cmp-17-01)、[CMP-17-02](#cmp-17-02)、[CMP-17-03](#cmp-17-03)、[CMP-17-04](#cmp-17-04) |
| `OBS-10` | 把同一份现场证据交给预览和回放 | [OBS-10-01](#obs-10-01)、[OBS-10-02](#obs-10-02)、[OBS-10-03](#obs-10-03)、[OBS-10-04](#obs-10-04)、[OBS-10-05](#obs-10-05)、[OBS-10-06](#obs-10-06) |
| `BEN-18` | 多矿策略与交付的独立验证 | [BEN-18-01](#ben-18-01)、[BEN-18-02](#ben-18-02)、[BEN-18-03](#ben-18-03)、[BEN-18-04](#ben-18-04)、[BEN-18-05](#ben-18-05)、[BEN-18-06](#ben-18-06)、[BEN-18-07](#ben-18-07) |
| `CMP-18` | 可见矿区组合与公平比较 | [CMP-18-01](#cmp-18-01)、[CMP-18-02](#cmp-18-02)、[CMP-18-03](#cmp-18-03)、[CMP-18-04](#cmp-18-04) |
| `CMP-19` | 蓝星供液与高级工艺 | [CMP-19-01](#cmp-19-01)、[CMP-19-02](#cmp-19-02)、[CMP-19-03](#cmp-19-03)、[CMP-19-04](#cmp-19-04)、[CMP-19-05](#cmp-19-05)、[CMP-19-06](#cmp-19-06)、[CMP-19-07](#cmp-19-07)、[CMP-19-08](#cmp-19-08)、[CMP-19-09](#cmp-19-09) |
| `BEN-19` | 真实供给、扩建与交付对照 | [BEN-19-01](#ben-19-01)、[BEN-19-02](#ben-19-02)、[BEN-19-03](#ben-19-03)、[BEN-19-04](#ben-19-04)、[BEN-19-05](#ben-19-05)、[BEN-19-06](#ben-19-06)、[BEN-19-07](#ben-19-07) |
| `LOG-06` | 蓝星物流通路与缓存核算 | [LOG-06-01](#log-06-01)、[LOG-06-02](#log-06-02)、[LOG-06-03](#log-06-03)、[LOG-06-04](#log-06-04) |
| `PWR-04` | 多源供电、初始启动和故障恢复 | [PWR-04-01](#pwr-04-01)、[PWR-04-02](#pwr-04-02)、[PWR-04-03](#pwr-04-03)、[PWR-04-04](#pwr-04-04) |
| `CMP-20` | 红星开局、热量与产线配平 | [CMP-20-01](#cmp-20-01)、[CMP-20-02](#cmp-20-02)、[CMP-20-03](#cmp-20-03)、[CMP-20-04](#cmp-20-04)、[CMP-20-05](#cmp-20-05)、[CMP-20-06](#cmp-20-06)、[CMP-20-07](#cmp-20-07)、[CMP-20-08](#cmp-20-08)、[CMP-20-09](#cmp-20-09)、[CMP-20-10](#cmp-20-10)、[CMP-20-11](#cmp-20-11) |
| `LOG-07` | 红星物料、气体与载荷通道 | [LOG-07-01](#log-07-01)、[LOG-07-02](#log-07-02)、[LOG-07-03](#log-07-03)、[LOG-07-04](#log-07-04)、[LOG-07-05](#log-07-05)、[LOG-07-06](#log-07-06) |
| `CMP-21` | 双星可复用的生产网络与全厂比较 | [CMP-21-01](#cmp-21-01)、[CMP-21-02](#cmp-21-02)、[CMP-21-03](#cmp-21-03)、[CMP-21-04](#cmp-21-04)、[CMP-21-05](#cmp-21-05)、[CMP-21-06](#cmp-21-06)、[CMP-21-07](#cmp-21-07) |
| `CMP-22` | 瓶颈和可行边界诊断 | [CMP-22-01](#cmp-22-01)、[CMP-22-02](#cmp-22-02)、[CMP-22-03](#cmp-22-03)、[CMP-22-04](#cmp-22-04) |
| `CMP-23` | 存量基地切换、韧性与预留 | [CMP-23-01](#cmp-23-01)、[CMP-23-02](#cmp-23-02)、[CMP-23-03](#cmp-23-03)、[CMP-23-04](#cmp-23-04)、[CMP-23-05](#cmp-23-05)、[CMP-23-06](#cmp-23-06)、[CMP-23-07](#cmp-23-07)、[CMP-23-08](#cmp-23-08) |

## 阶段衔接与整体验收

下表沿用计划原文。各卡可以先交付可独立验证的部分，整阶段验收仍须满足表中前提。涉及多选一路的场景时，须保留已选分支及其通过证据。未选分支无权借用该结论。

| 阶段 | 原计划前提 | 整体验收 |
|---|---|---|
| A1 划定 L1、L2、L3 与玩家的权限 | 可直接开始 | 只读请求零入队。L3 确认版本后若玩家接管，立即停止受影响动作的后续下发，对账已发命令，旧授权不得复用。 |
| A2 双星内容与规则清单 | A1 | 同一布局在早期科技、全科技和另一星球分别预检，不合法对象带原生原因。 |
| A3 统一空间、时间与资源账本 | A1、A2 | 两条线同时争一个入口、同一单位被两组预订、快照中途换局，分别暴露冲突。 |
| A4 统一求解、执行与复核 | A3 | 对同一段重复提交、截断搜索和建成未产出三种输入，不重建、不误判无解、不误报达标。 |
| A5 规划预览、现场观测与复盘 | A4 | 故意阻断一段物流并恢复，回放能标出开始、传播、恢复以及缺测时段。预览不能造成世界变化。 |
| B1 单簇采矿与端口证明 | A3 | 两源各 4 经独立容量 5 的线路应送达 8，改共用末段 5 后仅送达 5。 |
| B2 六种布局策略与搜索预算 | B1 | 小图与穷举对照，双叶矿检验独立出口，密集矿检验桥阵。每法报告真实扩展、有效候选与截断原因。 |
| B3 桥阵与高级运输机制 | B1、A4 | 有桥对证据但缺整阵证据时，允许解释几何结果，拒绝给整阵核准运力。下游堵塞后核缓存守恒。 |
| B4 同料多矿、四榜与实建 | B2、B3、A4 | 四次运行的候选池摘要一致，各榜独立确认、实建、预热和连续三窗核验。总体增量不能掩盖一片停采。 |
| B5 从指定矿区走向自动组合选址 | B4 | 近小矿、远富矿、共用窄口三类场景对照。明确指定五片的任务不得擅自删片；自动组合只在另行请求时启用。 |
| C1 开局自举与四条基础线 | A4、B1 | 从没有石墨的合法开局自举，临建与稳态分账。断开煤电后硅线不可持续，恢复后核供电与硅实际入库。 |
| C2 蓝星多等级物流与仓储 | C1、B3 | 满仓后恢复、错误路由、批量脉冲各复测一次。不能把第一批缓存出货算成长时产量。 |
| C3 电网、发电与储能 | C1 | 给出稳态有余电但空库存无法点火的反例，找出可建的启动顺序或明确缺口。 |
| C4 液体、供水与高级采矿 | C1、C3 | 给一条已满的带提高钻速，若到核无增长不得宣称增产；扩充出口后再量增益。 |
| C5 高级材料与能源循环 | C2、C3、C4 | 固定交付量替换配方，核原料净流、成品入库、废料去向和失去冷却后的可维持条件。 |
| D1 地形依赖与第一批资源 | A3、A4 | 同一位置转向或遮挡照射面时复测真实采集与入库。仅地表读数不能证明无壁矿，起始铍或供电不足须指出缺口。 |
| D2 导管物流与基础冶炼 | D1 | 使用同一矿源旋转一段导管，能定位断供位置，修正后复测终点实收。 |
| D3 喷口、公用工程与气体 | D1、D2 | 限制一个出口并测另一路交付变化，断供恢复后检查启动依赖与余量。 |
| D4 热量、化工与高级能源 | D2、D3 | 同一热源总量只改传热布局，要求能说明单厂效率变化；同时验证一个失供反例。 |
| D5 载荷、装卸与大型设施净空 | D2、D4 | 装配输入齐全但出口被占时不得报告成军；释放空间后按真实产出逐件核对。 |
| E1 生产网络求解与配方选择 | A3，另需 C1 或 D2 | 两台工厂争用同一批煤，不能重复承诺。给出缺煤、缺电与运输不足三种不同证据。 |
| E2 工厂级 Best-of 与多网联合布局 | E1，选用已验证的 C 或 D 工况 | 同图使用两种布局产同量成品。任何一种物料超产都不能抵消另一种短缺。 |
| E3 约束诊断与可行边界 | E2 | 有墙阻路与额度过小两例给出不同结论；同时放宽两处的收益不可把单点结果相加。 |
| E4 存量基地扩建与切换 | E2、E3 | 两案最终产能相同，复测切换中最低交付与累计损失。未授权时仅列改造建议。 |
| E5 鲁棒性、预留与二期验证 | E4 | 预留空间够但第二座厂抢走旧线电力时判扩建受限；修正后两阶段均独立达标。 |

## ACT-10　规划请求、执行确认和接管边界

<a id="act-10-01"></a>

### ACT-10-01　校验确认版本并在接管时撤回未发步骤

`ACT → ACT-EXEC → ACT-10 → ACT-10-01` · 内部计算 · 联合依赖第 14 层

**工作项**　[L2-A1-02](../l1-l2-lifecycle-coverage.md#l2-a1-02)

**前置**　[CMP-11-01](01-foundation.md#cmp-11-01)、[GOV-02-02](01-foundation.md#gov-02-02)、[ACT-06-06](01-foundation.md#act-06-06)、[BRG-09-04](01-foundation.md#brg-09-04)

**原工作项关联的 L1 事实**　[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L1-00-02](../l1-l2-lifecycle-coverage.md#l1-00-02)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)

**复用与核对**　先核 BEN-01-01、BRG-03-01 的可用范围。工具分级已接。权限函数 45 例通过。补到原生投递计数、具体对象授权、接管与旧授权拒绝。

**本卡交付**　对照请求模式、确认的方案摘要、当前世界和玩家接管范围，输出每步可继续、停止或仅对账及理由。

**边界**　只产生决策依据，不发命令或签发权限。恢复须重新确认。

**通过条件**　只读意图不产生可发步骤。确认后改一格使摘要过期，已发保留原键，未发冻结。局部接管不重发其他已完成步骤。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/planConsent.ts`
- 新增 `mcp-server/test/planConsent.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planConsent.test.mjs
```

**本人验收**　在可执行演示中切换只读、已确认和接管，查看待发列表与原始回执。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="act-10-02"></a>

### ACT-10-02　逐个切换点核拆改授权和失败后的安全状态

`ACT → ACT-EXEC → ACT-10 → ACT-10-02` · 内部计算 · 联合依赖第 31 层

**工作项**　[L2-E4-03](../l1-l2-lifecycle-coverage.md#l2-e4-03)

**前置**　[CMP-23-04](#cmp-23-04)、[ACT-10-01](#act-10-01)、[ACT-09-04](02-native.md#act-09-04)、[ACT-09-05](02-native.md#act-09-05)、[ACT-03-02](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**适用条件**　先验 ACT-03-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　缺先建后切的中间态、损失上界、授权与安全停点。

**本卡交付**　对每个不可逆切换点检查预检版本、操作范围、授权和旧线可保留状态，给出允许预览、需重新确认或只可对账。

**边界**　只生成停点与核查清单，不运行切换，不保证无损回滚。

**通过条件**　未授权只显示建议。新段未验收不建议切旧段，回执丢失或玩家接管后禁止续发，原有拆除权限不能借给重建。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/changeoverGuards.ts`
- 新增 `mcp-server/test/changeoverGuards.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/changeoverGuards.test.mjs
```

**本人验收**　本人模拟缺确认、已接管及已拆未建，核对建议、保留旧线条件和待查步骤。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## BEN-17　预览、履约与复盘证据

<a id="ben-17-01"></a>

### BEN-17-01　四类意图跨权限模式均不得越权投递

`BEN → BEN-EVAL → BEN-17 → BEN-17-01` · 验证 · 联合依赖第 15 层

**工作项**　[L2-A1-03](../l1-l2-lifecycle-coverage.md#l2-a1-03)

**前置**　[CMP-11-01](01-foundation.md#cmp-11-01)、[ACT-10-01](#act-10-01)

**原工作项关联的 L1 事实**　[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)

**复用与核对**　沿用 CMP-11-01 的四种样例。本卡只验模式和确认版本交叉后的拒绝结果。

**本卡交付**　将 CMP-11-01 已验的四份输入交给确认检查，交叉核对采矿、守波、生产小队和前推阵地在各权限模式下的可发范围。

**边界**　只验请求、拒绝与只读性，不验四种策略均已实现。

**通过条件**　各意图换成只读、过期确认、越区或已接管时，受影响的可发步骤均为空。尚无求解器时明确未支持，不回退为采矿。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-planning-intent-examples.mjs`
- 新增 `evaluation/fixtures/planning-intent-examples.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-planning-intent-examples.mjs --selftest
```

**本人验收**　本人改动守波保护对象及生产上限，检查其他意图不受影响且投递计数为零。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-17-02"></a>

### BEN-17-02　区分穷举、回放、预检、实建和实收

`BEN → BEN-EVAL → BEN-17 → BEN-17-02` · 验证 · 联合依赖第 20 层

**工作项**　[L2-A4-03](../l1-l2-lifecycle-coverage.md#l2-a4-03)

**前置**　[CMP-17-04](#cmp-17-04)、[BEN-12-01](01-foundation.md#ben-12-01)、[BEN-10-04](01-foundation.md#ben-10-04)

**原工作项关联的 L1 事实**　[L1-00-05](../l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)

**复用与核对**　先核 CMP-04-04 的可用范围。已有离线和个案实测。缺同案五级证据、多人中断和各场景闭环。

**本卡交付**　为同一方案逐级匹配小图穷举、离线回放、只读预检、隔离桌面实建和实收的证据，报告缺级和跨局失配。

**边界**　不替代门 3 本人实测。证据等级与战役通关等级分列。

**通过条件**　五级逐一抽掉记录。建成但没有终点记录不得显示实收，异局同名工程不得补齐。实测零与无样本区分。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-plan-evidence-levels.mjs`
- 新增 `evaluation/fixtures/plan-evidence-levels.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-plan-evidence-levels.mjs --selftest
```

**本人验收**　本人用一份已隔离实建并量产的铜线记录复核，再移走末窗核对降级原因。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-17-03"></a>

### BEN-17-03　同一工程从预览跟到故障恢复回放

`BEN → BEN-EVAL → BEN-17 → BEN-17-03` · 验证 · 联合依赖第 25 层

**工作项**　[L2-A5-01](../l1-l2-lifecycle-coverage.md#l2-a5-01)、[L2-A5-02](../l1-l2-lifecycle-coverage.md#l2-a5-02)、[L2-A5-03](../l1-l2-lifecycle-coverage.md#l2-a5-03)

**前置**　[OBS-10-02](#obs-10-02)、[OBS-10-05](#obs-10-05)、[BEN-09-02](../../dispatch/BEN.json)、[BEN-17-02](#ben-17-02)、[BEN-07-01](../../dispatch/BEN.json)、[OBS-05-02](../../dispatch/OBS.json)、[BRG-08-01](../../dispatch/BRG.json)、[ACT-05-01](../../dispatch/ACT.json)、[BRG-08-02](../../dispatch/BRG.json)、[BEN-09-01](../../dispatch/BEN.json)、[OBS-10-06](#obs-10-06)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-02-06](../l1-l2-lifecycle-coverage.md#l1-02-06)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-04-02](../l1-l2-lifecycle-coverage.md#l1-04-02)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-04-01](../l1-l2-lifecycle-coverage.md#l1-04-01)、[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**适用条件**　先验 BEN-07-01、OBS-05-02、BRG-08-01、ACT-05-01、BRG-08-02、BEN-09-01、BEN-09-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BEN-06-01、OBS-05-01、BEN-09-02 的可用范围。离线双图与编辑器只涵盖部分铜线，补现场叠加、旧线、火力与单位图层。

**本卡交付**　按一次隔离实建的计划摘要串起现场预览、运行读数、故障和恢复定位，检查图层与回放一致性。

**边界**　只核跨端衔接。脚本不发施工、拆除或阻断命令。

**通过条件**　零入队预览后另经授权施工。单段中断应能定位开始、传播、恢复和缺测。抽掉故障时窗不得解释为从未中断。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-plan-preview-to-replay.mjs`
- 新增 `evaluation/fixtures/plan-preview-to-replay.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-plan-preview-to-replay.mjs --selftest
```

**本人验收**　本人在隔离副本按清单实建并运行，亲自切断再恢复一段，核末端实收和回放时间。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## KNW-07　双星内容与原生规则的可用性

<a id="knw-07-01"></a>

### KNW-07-01　按版本建立规划可用内容清单

`KNW → KNW-CORE → KNW-07 → KNW-07-01` · 内部计算 · 联合依赖第 12 层

**工作项**　[L2-A2-01](../l1-l2-lifecycle-coverage.md#l2-a2-01)、[L2-A2-02](../l1-l2-lifecycle-coverage.md#l2-a2-02)

**前置**　[BRG-09-06](01-foundation.md#brg-09-06)、[KNW-04-02](01-foundation.md#knw-04-02)、[KNW-06-01](02-native.md#knw-06-01)

**原工作项关联的 L1 事实**　[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)

**复用与核对**　先核 KNW-01-01、KNW-01-04、KNW-03-01、BRG-04-01 的可用范围。内容、科技和配方能读。缺两星球规则、弹药与来源的同版本登记。

**本卡交付**　按内容集、星球、规则和原生标识汇入方块、弹药、单位、配方、状态、科技与地图规则，逐条关联 L1 查询依据及不可用原因。

**边界**　不复制静态工艺卡，不加载新组件，不作解锁操作。

**通过条件**　同名跨星球对象不合并。移除一种可选来源仅影响其条目，换版本后不沿用旧证据。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/planningCatalog.ts`
- 新增 `mcp-server/test/planningCatalog.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningCatalog.test.mjs
```

**本人验收**　本人比较同名对象在两种内容集下的来源，再删去一条读面看缺口。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="knw-07-02"></a>

### KNW-07-02　在具体局规下重验对象可用性

`KNW → KNW-CORE → KNW-07 → KNW-07-02` · 内部计算 · 联合依赖第 16 层

**工作项**　[L2-A2-02](../l1-l2-lifecycle-coverage.md#l2-a2-02)、[L2-A2-03](../l1-l2-lifecycle-coverage.md#l2-a2-03)

**前置**　[KNW-07-01](#knw-07-01)、[CAM-04-02](02-native.md#cam-04-02)、[CMP-16-02](01-foundation.md#cmp-16-02)

**原工作项关联的 L1 事实**　[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-00-04](../l1-l2-lifecycle-coverage.md#l1-00-04)、[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)

**复用与核对**　先核 KNW-01-04、BRG-04-01、KNW-03-01、CMP-04-02 的可用范围。补按机制列出可读、可检、可执行、可量测及缺证原因。

**本卡交付**　对同一份布局逐对象列已知、已解锁、允许建造、环境适配与当前可用的不同结论，保留原生拒绝原因。

**边界**　不修改科技进度或规则。原生预检没有覆盖的条件留空并标未知。

**通过条件**　按早期、全科技、另一星球复算，禁建、缺环境、未解锁、仅作可选助推和未知分别归因。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/scenarioEligibility.ts`
- 新增 `mcp-server/test/scenarioEligibility.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/scenarioEligibility.test.mjs
```

**本人验收**　本人在三组同版快照上对照布局预检，抽查一个被拒对象的原始原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-17　多类资源与可用性预订

<a id="cmp-17-01"></a>

### CMP-17-01　给每一类资源标明计量口径

`CMP → CMP-CALC → CMP-17 → CMP-17-01` · 内部计算 · 联合依赖第 13 层

**工作项**　[L2-A3-02](../l1-l2-lifecycle-coverage.md#l2-a3-02)

**前置**　[CMP-11-01](01-foundation.md#cmp-11-01)、[OBS-06-02](01-foundation.md#obs-06-02)、[KNW-07-01](#knw-07-01)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　先核 CMP-04-02、PWR-02-01、OBS-02-01 的可用范围。已有物品、电网及窗口。补液、热、载荷、单位、工时分账及跨目标去重。

**本卡交付**　将物品、液体、热量、电力、载荷、单位和建造工作量按物理池、时窗及量纲分栏，显式区分库存、速率、占位和供能条件。

**边界**　只做计量和来源核验，实测与上界分列，不替上层决定分配。

**通过条件**　10 件库存与每秒 2 件不能直接相加。持续 5 秒的供给须有独立证据。相同热源的多个观测不得复制热量，离散单位不得折半。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/resourceAccounts.ts`
- 新增 `mcp-server/test/resourceAccounts.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/resourceAccounts.test.mjs
```

**本人验收**　本人更换时窗与资源单位，按输入逐栏复算并验证错单位被拒。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-17-02"></a>

### CMP-17-02　对同一资源同一时段的预订做互斥核算

`CMP → CMP-CALC → CMP-17 → CMP-17-02` · 内部计算 · 联合依赖第 16 层

**工作项**　[L2-A3-03](../l1-l2-lifecycle-coverage.md#l2-a3-03)

**前置**　[CMP-17-01](#cmp-17-01)、[CMP-13-02](01-foundation.md#cmp-13-02)、[BRG-10-02](01-foundation.md#brg-10-02)、[ACT-07-01](01-foundation.md#act-07-01)

**原工作项关联的 L1 事实**　[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)

**复用与核对**　先核 BRG-01-02、BRG-05-01 的可用范围。单冻结可过期。跨任务预订、换队、接管及共享仓外接旧流未统一。

**本卡交付**　以局次、物理对象、服务时间和任务号维护内部预订，冲突时给出持有者与剩余能力。相同请求幂等。

**边界**　不持久化及修改世界，不更改玩家所有权。未确认已释放时不可再用。

**通过条件**　两线争同口、两队争同一单位、两工程同占一格均只承诺一次。前一时段已释放后下一段可用，撤销重复到达不增加余额。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/reservationLedger.ts`
- 新增 `mcp-server/test/reservationLedger.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/reservationLedger.test.mjs
```

**本人验收**　本人逐个交换任务顺序和时段，核相同物理池的剩余量与持有者。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-17-03"></a>

### CMP-17-03　局部失效后只重读受影响的预订

`CMP → CMP-CALC → CMP-17 → CMP-17-03` · 内部计算 · 联合依赖第 17 层

**工作项**　[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-A3-03](../l1-l2-lifecycle-coverage.md#l2-a3-03)

**前置**　[CMP-17-02](#cmp-17-02)、[CMP-10-02](01-foundation.md#cmp-10-02)、[OBS-07-02](02-native.md#obs-07-02)

**原工作项关联的 L1 事实**　[L1-00-02](../l1-l2-lifecycle-coverage.md#l1-00-02)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)、[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)

**复用与核对**　先核 BRG-02-01、BRG-04-01、BRG-05-01、BRG-06-01、BRG-01-02 的可用范围。铜铅同帧冻结已合入。模拟未知格仍可能被选中，需原生按主体过滤、入口拒绝无资格快照并逐项失效。

**本卡交付**　建立从读数到预订及其下游计划的依赖索引。按版本漂移、缺页、视野改变、切局或超龄列出待重读范围。

**边界**　不主动开图或绕开可见资格。原局痕迹只留审计。

**通过条件**　无关格变化不作全图失效，入口改变立即冻结相关承诺，切局清空旧局可用资格。截断重读不能恢复。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/reservationRefresh.ts`
- 新增 `mcp-server/test/reservationRefresh.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/reservationRefresh.test.mjs
```

**本人验收**　本人修改矿外一格和共用口各一次，再切局重放，检查重读范围。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-17-04"></a>

### CMP-17-04　为同一候选输出可回放的约束检查结果

`CMP → CMP-CALC → CMP-17 → CMP-17-04` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-A4-01](../l1-l2-lifecycle-coverage.md#l2-a4-01)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[CMP-17-03](#cmp-17-03)、[CMP-11-02](01-foundation.md#cmp-11-02)、[CMP-11-03](01-foundation.md#cmp-11-03)、[CMP-11-04](01-foundation.md#cmp-11-04)、[ACT-10-01](#act-10-01)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-01-04](../l1-l2-lifecycle-coverage.md#l1-01-04)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-04-05](../l1-l2-lifecycle-coverage.md#l1-04-05)、[L1-10-03](../l1-l2-lifecycle-coverage.md#l1-10-03)

**复用与核对**　先核 CMP-04-01、CMP-04-04、CMP-05-03、ACT-03-01、BRG-03-01、BEN-01-03 的可用范围。有界求解可复算。旧夹具附加三种意图时请求和择优均不变。补独立入口、拒绝理由与额度。

**本卡交付**　按方案摘要绑定目标、版本、种子、额度、约束逐项判定、成本、拒绝原因与备选来源，保留已提交步骤的原键。

**边界**　无副作用。沿用三类调用方目标，不另定偏好或混算进度。

**通过条件**　相同输入同一摘要。改变预算或版本后旧确认无效。重复段已完成不重建，截断只标搜索有限，建成而未收货不标达标。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/candidateEvidence.ts`
- 新增 `mcp-server/test/candidateEvidence.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/candidateEvidence.test.mjs
```

**本人验收**　本人重放同一请求，依次修改版本、额度与收货证据，定位变化。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## OBS-10　把同一份现场证据交给预览和回放

<a id="obs-10-01"></a>

### OBS-10-01　按已知坐标叠加施工预览与旧线冲突

`OBS → OBS-RUNTIME → OBS-10 → OBS-10-01` · 内部实现 · 联合依赖第 19 层

**工作项**　[L2-A5-01](../l1-l2-lifecycle-coverage.md#l2-a5-01)

**前置**　[CMP-17-04](#cmp-17-04)、[CMP-16-02](01-foundation.md#cmp-16-02)、[BEN-07-01](../../dispatch/BEN.json)、[OBS-05-02](../../dispatch/OBS.json)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-02-06](../l1-l2-lifecycle-coverage.md#l1-02-06)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)

**适用条件**　先验 BEN-07-01、OBS-05-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BEN-06-01、BEN-07-01、OBS-05-02 的可用范围。离线双图与编辑器只涵盖部分铜线，补现场叠加、旧线、火力与单位图层。

**本卡交付**　将已有只读预览投影到现场，逐格区分足迹、朝向箭头、桥配对、冲突及受影响的旧线，支持关闭叠加。

**边界**　只消费已可见的计划与事实。无合法数据通路时列出缺口，不增远程服务。

**通过条件**　旋转非对称布局后箭头与端口仍对齐。旧线交叉处有明确标记。预览前后建造队列、配置及世界更新来源不变。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialObservationOverlay.java`　由 [OBS-05-02](../../dispatch/OBS.json) 先创建
- 新增 `bridge-mod/src/main/java/mindustrymcp/PlanPreviewOverlay.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PlanPreviewOverlaySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PlanPreviewOverlaySelfCheck
```

**本人验收**　本人在隔离桌面开关预览、缩放并转向，核对同一冲突格及无投递记录。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-10-02"></a>

### OBS-10-02　独立控制火力、路径与集结图层

`OBS → OBS-RUNTIME → OBS-10 → OBS-10-02` · 内部实现 · 联合依赖第 20 层

**工作项**　[L2-A5-01](../l1-l2-lifecycle-coverage.md#l2-a5-01)

**前置**　[OBS-10-01](#obs-10-01)、[OBS-07-03](02-native.md#obs-07-03)、[OBS-07-04](02-native.md#obs-07-04)、[ACT-07-01](01-foundation.md#act-07-01)、[BEN-07-01](../../dispatch/BEN.json)、[OBS-05-02](../../dispatch/OBS.json)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-02-06](../l1-l2-lifecycle-coverage.md#l1-02-06)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)

**适用条件**　先验 BEN-07-01、OBS-05-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BEN-06-01 的可用范围。离线双图与编辑器只涵盖部分铜线，补现场叠加、旧线、火力与单位图层。

**本卡交付**　对已给出的可见火力范围、路线与集结区域分别绘制和切换，标出来源和已失效部分。

**边界**　不计算攻击目标，不自行发出移动或集结命令。

**通过条件**　同格三层分别启停，底图冲突仍可查。失视后不沿用敌方实时位置。退出世界后旧层消失。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialObservationOverlay.java`　由 [OBS-05-02](../../dispatch/OBS.json) 先创建
- 新增 `bridge-mod/src/main/java/mindustrymcp/TacticalPreviewLayers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TacticalPreviewLayersSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TacticalPreviewLayersSelfCheck
```

**本人验收**　本人在同一视角分层切换，改变视野后检查隐藏对象和旧标记。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-10-03"></a>

### OBS-10-03　把计划步骤绑定到运行中的真实建筑与物流

`OBS → OBS-RUNTIME → OBS-10 → OBS-10-03` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-A5-02](../l1-l2-lifecycle-coverage.md#l2-a5-02)

**前置**　[CMP-17-04](#cmp-17-04)、[OBS-06-03](01-foundation.md#obs-06-03)、[ACT-06-03](01-foundation.md#act-06-03)、[BRG-08-01](../../dispatch/BRG.json)、[OBS-05-02](../../dispatch/OBS.json)、[ACT-05-01](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-04-02](../l1-l2-lifecycle-coverage.md#l1-04-02)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**适用条件**　先验 BRG-08-01、OBS-05-02、ACT-05-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 OBS-05-01、BRG-08-01 的可用范围。工业事实合同待全链消费，战损和命令尚无统一对齐。

**本卡交付**　按局次、工程、格位、建筑代次和时窗将计划段关联到真实建筑、在途、队列与库存。分别输出预估、瞬时读数、窗口实测。

**边界**　只消费同源摘要。不新增第二套采样，不估算精确产出。

**通过条件**　同格拆后重建不得沿用旧流。缺一个窗口时保留计划值及缺测标识，库存减少不得自动解释成出货。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/planObservationJoin.ts`
- 新增 `mcp-server/test/planObservationJoin.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planObservationJoin.test.mjs
```

**本人验收**　本人对照单线堵口前后两窗及一次重建，抽查在途与已收货的差别。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="obs-10-04"></a>

### OBS-10-04　为同一计划段对齐命令、战损和修复

`OBS → OBS-RUNTIME → OBS-10 → OBS-10-04` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-A5-02](../l1-l2-lifecycle-coverage.md#l2-a5-02)

**前置**　[OBS-10-03](#obs-10-03)、[ACT-08-06](02-native.md#act-08-06)、[OBS-08-03](02-native.md#obs-08-03)、[BRG-08-01](../../dispatch/BRG.json)、[OBS-05-02](../../dispatch/OBS.json)、[ACT-05-01](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-04-02](../l1-l2-lifecycle-coverage.md#l1-04-02)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**适用条件**　先验 BRG-08-01、OBS-05-02、ACT-05-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 OBS-05-01 的可用范围。工业事实合同待全链消费，战损和命令尚无统一对齐。

**本卡交付**　按实体与事件序号把受理、实际执行、损伤和修复分别对齐到计划段，保留来源和不确定的事件顺序。

**边界**　不推断命令导致全部战损，不改变命令、队列或战损读数。

**通过条件**　乱序重放与重复推送不重复扣血。命令受理未执行的成员保持未确认，跨局同号命令不关联。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/planEventJoin.ts`
- 新增 `mcp-server/test/planEventJoin.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planEventJoin.test.mjs
```

**本人验收**　本人选中一条命令核实成员列表、损伤时间和修复时间，删除一条证据后检查缺口。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="obs-10-05"></a>

### OBS-10-05　复盘抽样保留故障边界与丢失区间

`OBS → OBS-RUNTIME → OBS-10 → OBS-10-05` · 内部实现 · 联合依赖第 23 层

**工作项**　[L2-A5-03](../l1-l2-lifecycle-coverage.md#l2-a5-03)

**前置**　[OBS-10-03](#obs-10-03)、[OBS-10-04](#obs-10-04)、[BRG-08-02](../../dispatch/BRG.json)、[BEN-09-01](../../dispatch/BEN.json)、[BEN-09-02](../../dispatch/BEN.json)

**原工作项关联的 L1 事实**　[L1-04-01](../l1-l2-lifecycle-coverage.md#l1-04-01)、[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**适用条件**　先验 BRG-08-02、BEN-09-01、BEN-09-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BRG-08-02、BEN-09-01 的可用范围。缺深度记录、降采样缺口、定位和恢复回放的一致验收。

**本卡交付**　按记录预算保留首末、阻断、传播、恢复与关键差异，复用现有回放索引，列明省略区间、粒度和证据来源。

**边界**　仅处理本地脱敏记录与回放视图数据，不读取游戏进程或静默增加采样量。

**通过条件**　压缩前后可定位同一故障。越过缺测区间不得插值成连续正常。预算不足以保留关键帧时标明记录不完整。

**候选 ExactWriteSet**　3 个整文件

- 修改 `industrial-lab/web/src/replay.mjs`　由 [BEN-09-01](../../dispatch/BEN.json) 先创建
- 新增 `industrial-lab/web/src/replayIntervals.mjs`
- 新增 `industrial-lab/web/test/replayIntervals.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix industrial-lab/web run build
node --test industrial-lab/web/test/replayIntervals.test.mjs industrial-lab/web/test/replay.test.mjs
```

**本人验收**　本人原速和降采样各回放一次，点选故障首尾并核对缺失区间。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-10-06"></a>

### OBS-10-06　让回放面板直接显示计划段与失证区间

`OBS → OBS-RUNTIME → OBS-10 → OBS-10-06` · 回放界面 · 联合依赖第 24 层

**工作项**　[L2-A5-02](../l1-l2-lifecycle-coverage.md#l2-a5-02)、[L2-A5-03](../l1-l2-lifecycle-coverage.md#l2-a5-03)

**前置**　[OBS-10-05](#obs-10-05)、[BEN-09-01](../../dispatch/BEN.json)、[BRG-08-01](../../dispatch/BRG.json)、[OBS-05-02](../../dispatch/OBS.json)、[ACT-05-01](../../dispatch/ACT.json)、[BRG-08-02](../../dispatch/BRG.json)、[BEN-09-02](../../dispatch/BEN.json)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-04-02](../l1-l2-lifecycle-coverage.md#l1-04-02)、[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)、[L1-04-01](../l1-l2-lifecycle-coverage.md#l1-04-01)、[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)、[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**适用条件**　先验 BRG-08-01、OBS-05-02、ACT-05-01、BRG-08-02、BEN-09-01、BEN-09-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 OBS-05-01、BEN-09-01 的可用范围。工业事实合同待全链消费，战损和命令尚无统一对齐。

**本卡交付**　消费已有本地回放记录与计划段对齐结果，将计划、瞬时、实测值及缺失区间分栏呈现。选中一段可定位到原始帧。

**边界**　只读展现已存在的事实，不新增实时采集、上传或游戏操作。

**通过条件**　已知读数为零时显示零，空窗显示缺测。跨局同名工程不得串线。时间轴缩放后标记仍指向同一事件。

**候选 ExactWriteSet**　4 个整文件

- 修改 `industrial-lab/web/src/panels/replay.jsx`　由 [BEN-09-01](../../dispatch/BEN.json) 先创建
- 新增 `industrial-lab/web/src/planTimeline.mjs`
- 新增 `industrial-lab/web/test/planTimeline.test.mjs`
- 新增 `industrial-lab/web/test/planTimeline.browser.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix industrial-lab/web run build
node --test industrial-lab/web/test/planTimeline.test.mjs
node industrial-lab/web/test/planTimeline.browser.mjs
```

**本人验收**　本人在本地回放打开同一脱敏记录，选中堵塞前后窗口，核对原帧与缺测显示。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## BEN-18　多矿策略与交付的独立验证

<a id="ben-18-01"></a>

### BEN-18-01　按固定矿格清单复算跨片钻头归属

`BEN → BEN-EVAL → BEN-18 → BEN-18-01` · 验证 · 联合依赖第 11 层

**工作项**　[L2-B1-01](../l1-l2-lifecycle-coverage.md#l2-b1-01)、[L2-B4-01](../l1-l2-lifecycle-coverage.md#l2-b4-01)

**前置**　[BRG-07-01](../../dispatch/BRG.json)、[CMP-10-04](01-foundation.md#cmp-10-04)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)

**适用条件**　仅在前置卡未给出本项可重复对照时保留。若已有完整证据则引用并撤回，不再建同一能力。

**复用与核对**　先核 CMP-01-02、CMP-04-03、CMP-06-01、BRG-05-01、BRG-06-01、BRG-07-01 的可用范围。单簇矿格与钻位可验。跨片归属和不可覆盖分母交联合冻结复核。

**本卡交付**　对同一矿区逐格重放主导矿、混矿、硬度、边缘、跨片与不可覆盖判断，列出钻头归属分摊。

**边界**　只核给定矿区。红星壁矿不并入地表矿，不能按几何重叠重复记产。

**通过条件**　同一钻跨两片只算一台，分片贡献之和等于整台有效贡献。边界禁建或不可覆盖矿格仍列在原始分母，未知区域不伪造矿量。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-frozen-ore-accounting.mjs`
- 新增 `evaluation/fixtures/frozen-ore-accounting.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-frozen-ore-accounting.mjs --selftest
```

**本人验收**　本人抽查一台跨界钻和一格不能覆盖的已知矿，复算两份清单。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-18-02"></a>

### BEN-18-02　对照独立出口与共享瓶颈的逐钻预测

`BEN → BEN-EVAL → BEN-18 → BEN-18-02` · 验证 · 联合依赖第 13 层

**工作项**　[L2-B1-02](../l1-l2-lifecycle-coverage.md#l2-b1-02)、[L2-B1-03](../l1-l2-lifecycle-coverage.md#l2-b1-03)

**前置**　[CMP-06-02](../../dispatch/CMP.json)、[CMP-14-03](01-foundation.md#cmp-14-03)、[CMP-13-01](01-foundation.md#cmp-13-01)、[CMP-13-02](01-foundation.md#cmp-13-02)、[BEN-18-01](#ben-18-01)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)

**适用条件**　仅在前置卡未给出本项可重复对照时保留。若已有完整证据则引用并撤回，不再建同一能力。

**复用与核对**　先核 BRG-05-01、OBS-03-01、CMP-06-02、BRG-06-01、CMP-02-01、LOG-03-01、CMP-07-01 的可用范围。有受限终点实机证据。多接触、隐藏邻格及完整物理出口待分支实测。

**本卡交付**　用独立小图计算每个出料接触、真实接收面、旧线保留量、材料、占地和逐钻可交付量，核对求解器输出。

**边界**　逐钻回分是预测。不得用合计实收反推每台真实贡献。

**通过条件**　两源各 4、两路各 5 得 8，改共段 5 得 5。共段另占旧流 2 时新增至多 3，回路、侧漏和隐邻缺证须暴露。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-drill-flow-attribution.mjs`
- 新增 `evaluation/fixtures/drill-flow-attribution.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-drill-flow-attribution.mjs --selftest
```

**本人验收**　本人切换出口共享和旧流占用，手算三组上限并核端口明细。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-18-03"></a>

### BEN-18-03　核实六种搜索的首解与截断记录

`BEN → BEN-EVAL → BEN-18 → BEN-18-03` · 验证 · 联合依赖第 19 层

**工作项**　[L2-B2-01](../l1-l2-lifecycle-coverage.md#l2-b2-01)、[L2-B2-02](../l1-l2-lifecycle-coverage.md#l2-b2-02)

**前置**　[BEN-18-02](#ben-18-02)、[CMP-18-01](#cmp-18-01)、[CMP-09-01](../../dispatch/CMP.json)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)

**适用条件**　仅在前置卡未给出本项可重复对照时保留。若已有完整证据则引用并撤回，不再建同一能力。

**复用与核对**　先核 CMP-04-04、CMP-09-01、CMP-05-03 的可用范围。梳状分支补钻跳过合流。新六法同池待前置，允许补钻合流另属未签增量。

**本卡交付**　同图分别运行逐机直连、梳状布线、桥阵、反向主干、分区出货和联合试排，统计真实扩展、首可行、首达标、候选数及被淘汰原因。

**边界**　仅做方法对照，不能将离线赢家直接作为生产调度策略。

**通过条件**　极小图对穷举，双叶图看独立出口，密集图看桥阵。压低束宽应记录淘汰和首达标缺失，不把计划额度当实际用量。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-mining-strategy-trace.mjs`
- 新增 `evaluation/fixtures/mining-strategy-trace.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-mining-strategy-trace.mjs --selftest
```

**本人验收**　本人选择相同随机种子运行高低预算，抽查首解所在步和截断原因。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-18-04"></a>

### BEN-18-04　复算同一候选池的四榜与并列规则

`BEN → BEN-EVAL → BEN-18 → BEN-18-04` · 验证 · 联合依赖第 20 层

**工作项**　[L2-B2-03](../l1-l2-lifecycle-coverage.md#l2-b2-03)、[L2-B4-02](../l1-l2-lifecycle-coverage.md#l2-b4-02)

**前置**　[CMP-07-01](../../dispatch/CMP.json)、[CMP-09-01](../../dispatch/CMP.json)、[BEN-18-03](#ben-18-03)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)

**适用条件**　仅在前置卡未给出本项可重复对照时保留。若已有完整证据则引用并撤回，不再建同一能力。

**复用与核对**　先核 CMP-07-01、CMP-09-01 的可用范围。评分已合入，仍需接入全池去重、策略来源、公平预算与截断标记。

**本卡交付**　独立检查固定预算对照与正常调度分开记录，先统一去重并保留全部策略来源，再复算目标、产能、成本和利用四榜。

**边界**　复用已签四榜定义。不得更改评分偏好、权重或策略范围。

**通过条件**　核对逐片 fᵢ、Q*、尺度、保留线、并列及不可评分理由。两法同案仅保留一案，缺尺度不填零，先各留一名的缩水池须失败。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-mining-pool-rankings.mjs`
- 新增 `evaluation/fixtures/mining-pool-rankings.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-mining-pool-rankings.mjs --selftest
```

**本人验收**　本人重放旧小图和联合全池，打乱来源顺序后检查分数和排名不变。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-18-05"></a>

### BEN-18-05　核对桥对、双汇和整阵各自的证据范围

`BEN → BEN-EVAL → BEN-18 → BEN-18-05` · 验证 · 联合依赖第 10 层

**工作项**　[L2-B3-01](../l1-l2-lifecycle-coverage.md#l2-b3-01)、[L2-B3-02](../l1-l2-lifecycle-coverage.md#l2-b3-02)

**前置**　[CMP-13-01](01-foundation.md#cmp-13-01)、[BEN-08-01](../../dispatch/BEN.json)、[BEN-08-03](../../dispatch/BEN.json)、[OBS-04-02](../../dispatch/OBS.json)、[OBS-06-04](01-foundation.md#obs-06-04)

**原工作项关联的 L1 事实**　[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)

**适用条件**　仅在前置卡未给出本项可重复对照时保留。若已有完整证据则引用并撤回，不再建同一能力。

**复用与核对**　先核 OBS-04-01、BEN-03-01、BEN-08-01、BEN-08-03、OBS-04-02、BRG-06-01 的可用范围。单桥在途已测，缺分方向、双汇、落口与整阵的独立核准运量。

**本卡交付**　按方向、落口、阵列规模区分单桥、双汇、入核与多源整阵读数，并重放反连、回堵与出口被占。

**边界**　只比较分层证据。原校准器继续唯一负责测量与核准。

**通过条件**　只有桥对证据时几何可解释，阵列运力未核准。堵后在途与缓存差可复算，反向工况不得借正向结论。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-bridge-array-coverage.mjs`
- 新增 `evaluation/fixtures/bridge-array-coverage.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-bridge-array-coverage.mjs --selftest
```

**本人验收**　本人在隔离实建上检查两种方向和一次堵塞恢复，再移除整阵样本重放。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-18-06"></a>

### BEN-18-06　核同料多片四跑与逐片持续实收

`BEN → BEN-EVAL → BEN-18 → BEN-18-06` · 验证 · 联合依赖第 21 层

**工作项**　[L2-B4-01](../l1-l2-lifecycle-coverage.md#l2-b4-01)、[L2-B4-02](../l1-l2-lifecycle-coverage.md#l2-b4-02)、[L2-B4-03](../l1-l2-lifecycle-coverage.md#l2-b4-03)

**前置**　[BEN-18-01](#ben-18-01)、[BEN-18-04](#ben-18-04)、[BEN-18-05](#ben-18-05)、[ACT-04-01](../../dispatch/ACT.json)、[ACT-04-02](../../dispatch/ACT.json)、[BEN-08-04](../../dispatch/BEN.json)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-04-06](../l1-l2-lifecycle-coverage.md#l1-04-06)

**适用条件**　仅在前置卡未给出本项可重复对照时保留。若已有完整证据则引用并撤回，不再建同一能力。

**复用与核对**　先核 BRG-06-01、CMP-07-01、ACT-04-01、ACT-04-02、BEN-08-02、BEN-08-04 的可用范围。双料每种一种子未覆盖同料 1–5 片，跨片主矿、归属和去重待验。

**本卡交付**　按公开勘测、规划、查询和获准执行的回执核同一候选池的四次独立选择。逐片匹配预热和连续三窗的送达。

**边界**　复核原专项已要求的记录，只补未覆盖的反例。无实建不判交付。

**通过条件**　同案上两榜仍各自确认。只要一片停采，即使总量上升也不得全片通过。铜铅联产、桥阵的独立记录不能冲抵四跑。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-mining-four-run-evidence.mjs`
- 新增 `evaluation/fixtures/mining-four-run-evidence.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-mining-four-run-evidence.mjs --selftest
```

**本人验收**　本人查四个方案摘要、施工记录和每片三窗，抽掉一片末窗或替换异局记录重放。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-18-07"></a>

### BEN-18-07　按同一允许范围复核选中利用率与区域兑现量

`BEN → BEN-EVAL → BEN-18 → BEN-18-07` · 验证 · 联合依赖第 23 层

**工作项**　[L2-B5-03](../l1-l2-lifecycle-coverage.md#l2-b5-03)

**前置**　[CMP-18-04](#cmp-18-04)、[BEN-18-06](#ben-18-06)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)

**复用与核对**　先核 CMP-07-01 的可用范围。补固定区域分母、短名单兑现量和只选小矿反例。

**本卡交付**　固定可见区域与原始候选资源清单，分别比较选中矿簇的利用率、区域总兑现量和目标缺口，标注测量与估算。

**边界**　不修改 L3 目标，不用方案选择结果反定义资源范围。

**通过条件**　仅选小矿即使内部利用率 100% 也不能改写区域分母。近小矿、远富矿、共用窄口三例中变更范围须另起对照。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-ore-region-denominator.mjs`
- 新增 `evaluation/fixtures/ore-region-denominator.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-ore-region-denominator.mjs --selftest
```

**本人验收**　本人在隔离环境按相同区域实建两种短名单，持续核实各片出货和核心实收。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## CMP-18　可见矿区组合与公平比较

<a id="cmp-18-01"></a>

### CMP-18-01　仅复用入口、出口与剩余容量等价的路径

`CMP → CMP-ROUTE → CMP-18 → CMP-18-01` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-B2-02](../l1-l2-lifecycle-coverage.md#l2-b2-02)

**前置**　[CMP-14-03](01-foundation.md#cmp-14-03)、[CMP-09-01](../../dispatch/CMP.json)、[CMP-17-03](#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)

**适用条件**　仅在前置卡未给出本项可重复对照时保留。若已有完整证据则引用并撤回，不再建同一能力。

**复用与核对**　先核 CMP-04-04、CMP-05-03 的可用范围。有预算与束搜索，需首解、首达标、缓存等价及出口爆炸的可复算证据。

**本卡交付**　给出路径缓存的等价键和失效理由。将可用邻格、方向、接触集合、剩余容量、占地和版本纳入比较。

**边界**　局限单次求解。不能证明等价时走正常搜索，不跨世界复用。

**通过条件**　等价路径命中后与禁用缓存的可行集、成本一致。只改共段余量、一个禁建格或出口方向时不得沿用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/miningPathEquivalence.ts`
- 新增 `mcp-server/test/miningPathEquivalence.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/miningPathEquivalence.test.mjs
```

**本人验收**　本人对同一张双叶小图开关缓存，比较候选并手改共段余量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-18-02"></a>

### CMP-18-02　在明确允许区域内枚举可见矿簇及界限

`CMP → CMP-ROUTE → CMP-18 → CMP-18-02` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-B5-01](../l1-l2-lifecycle-coverage.md#l2-b5-01)

**前置**　[CMP-10-04](01-foundation.md#cmp-10-04)、[CMP-17-03](#cmp-17-03)、[BRG-07-01](../../dispatch/BRG.json)、[BEN-18-01](#ben-18-01)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)

**适用条件**　先验 BRG-07-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 CMP-06-01、BRG-07-01 的可用范围。入口仍用指定矿。缺按允许范围自动列矿及可见上下界。

**本卡交付**　仅当调用方显式允许自动选矿时，依据可见区域、矿种、禁入区和目标，输出合法矿位上界、最短运距下界、可用入口与证据范围。

**边界**　仅列候选，不选定开发方向。估算上界不得当作实际产出。

**通过条件**　近小矿与远富矿同时入表。加禁入带后距离下界不能虚减。指定五片时不自动增删，视野外没有可证明上界时明确未知。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/visibleOreOptions.ts`
- 新增 `mcp-server/test/visibleOreOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/visibleOreOptions.test.mjs
```

**本人验收**　本人切换固定五片与自动范围两种请求，遮去一个边缘区核空缺。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-18-03"></a>

### CMP-18-03　给定搜索预算生成可追溯的矿簇组合短名单

`CMP → CMP-ROUTE → CMP-18 → CMP-18-03` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-B5-02](../l1-l2-lifecycle-coverage.md#l2-b5-02)

**前置**　[CMP-18-02](#cmp-18-02)、[BEN-18-04](#ben-18-04)、[CMP-09-01](../../dispatch/CMP.json)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)

**适用条件**　先验 CMP-09-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 CMP-04-04 的可用范围。已有布局搜索，未覆盖跨矿组合短名单与共享入口联合重算。

**本卡交付**　在固定矿区清单上按调用方目标生成组合，用可证界剪枝，记录淘汰依据、预算、种子与未搜索部分。

**边界**　不代替六种布局策略。未知不可作为剪枝证明。

**通过条件**　小规模与穷举一致，缩小额度后只报告已知候选和截断原因。近小矿不可仅凭距离淘汰远富矿。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/oreCombinationSearch.ts`
- 新增 `mcp-server/test/oreCombinationSearch.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/oreCombinationSearch.test.mjs
```

**本人验收**　本人给同一矿区两档额度，复核一个被剪组合的上下界与保留项。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-18-04"></a>

### CMP-18-04　逐组合重排六种布局并重新核共享入口

`CMP → CMP-ROUTE → CMP-18 → CMP-18-04` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-B5-02](../l1-l2-lifecycle-coverage.md#l2-b5-02)

**前置**　[CMP-18-03](#cmp-18-03)、[CMP-09-01](../../dispatch/CMP.json)、[BEN-18-02](#ben-18-02)、[BEN-18-05](#ben-18-05)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)

**适用条件**　先验 CMP-09-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 CMP-04-04、CMP-09-01 的可用范围。已有布局搜索，未覆盖跨矿组合短名单与共享入口联合重算。

**本卡交付**　将短名单的每个组合交给原联合规划入口，按同一可见图重算主干、地块、核心余量和逐片出货，输出每组可比结果。

**边界**　仅重算，保持指定矿和自动选择两个入口语义独立。

**通过条件**　两片单算各可出 4，若同占容量 5 的窄口则联合不得报 8。候选越界、个别片丢失或占用冲突逐项拒绝。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/jointOreReplan.ts`
- 新增 `mcp-server/test/jointOreReplan.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/jointOreReplan.test.mjs
```

**本人验收**　本人把宽口改成共用窄口，比较各组的逐片贡献与总量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-19　蓝星供液与高级工艺

<a id="cmp-19-01"></a>

### CMP-19-01　每步施工前按实际到货扣除守备预留

`CMP → CMP-CALC → CMP-19 → CMP-19-01` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-C1-03](../l1-l2-lifecycle-coverage.md#l2-c1-03)

**前置**　[CMP-12-02](01-foundation.md#cmp-12-02)、[CMP-12-04](01-foundation.md#cmp-12-04)、[CMP-17-02](#cmp-17-02)、[ACT-06-03](01-foundation.md#act-06-03)

**原工作项关联的 L1 事实**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)

**复用与核对**　先核 OBS-02-01、OBS-03-01 的可用范围。有单项石墨实收和分支复检。补按阶段守备预留、实到后解锁与全套复测。

**本卡交付**　根据同局实到、已占用、启动建材和调用方指定的最低防守储备，对下一阶段列出可用量、缺项与释放条件。

**边界**　只判断下一步物资前提，不发送建造指令或自定守备比例。

**通过条件**　库存 12，守备留 5，下一步需 8 时暂缓。实际新增 1 后方可放行。计划到货、运输途中或其他工程预订不能抵扣。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/constructionRelease.ts`
- 新增 `mcp-server/test/constructionRelease.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/constructionRelease.test.mjs
```

**本人验收**　本人调换实到与在途状态，抽查同一阶段是否得到正确结论。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-02"></a>

### CMP-19-02　按介质检查泵到储液终点的完整通路

`CMP → CMP-CALC → CMP-19 → CMP-19-02` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-C4-01](../l1-l2-lifecycle-coverage.md#l2-c4-01)

**前置**　[LOG-05-01](02-native.md#log-05-01)、[PWR-04-03](#pwr-04-03)、[CMP-17-03](#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 LOG-01-02、OBS-01-01 的可用范围。可诊断错液，缺按介质隔离的泵站、管网、储罐全链。

**本卡交付**　逐段核地面可抽取条件、泵、管线、路由与储罐的接收方向和已存介质，列出有效流量边界及首处冲突。

**边界**　只在原生证据支持的连接上传播。禁止推测混合后仍可输送。

**通过条件**　以水、油、矿渣和冷冻液各验一条兼容通路。改一处为异液残留、反向或无可用源时只阻断受影响路径。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/liquidSupplyPath.ts`
- 新增 `mcp-server/test/liquidSupplyPath.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/liquidSupplyPath.test.mjs
```

**本人验收**　本人在有记录的现场切换空罐和异液残留，检查每段流向与实际到液。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-03"></a>

### CMP-19-03　同矿逐种核对干采、助推与高阶钻头

`CMP → CMP-CALC → CMP-19 → CMP-19-03` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-C4-02](../l1-l2-lifecycle-coverage.md#l2-c4-02)

**前置**　[CMP-19-02](#cmp-19-02)、[KNW-07-02](#knw-07-02)、[BEN-18-02](#ben-18-02)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 CMP-06-01、KNW-01-02 的可用范围。现有主链限干采。助推与高阶钻机按工况复测，不能套干采速率。

**本卡交付**　按当前科技、矿种、硬度、电力和供液条件比较机械、气动及可用的激光、爆破类钻头，分列基础速率和有证助推增益。

**边界**　仅核采集端，产能变化本身不证明核心增收。

**通过条件**　同一矿区关闭助推后回到该机型真实工况，未解锁或不适用的机型不可参选。缺证不能套用另一机型的干采值。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/drillOperatingEnvelope.ts`
- 新增 `mcp-server/test/drillOperatingEnvelope.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/drillOperatingEnvelope.test.mjs
```

**本人验收**　本人选一块兼容矿地，核干采、助推、断液三组实测以及一台不合条件的钻。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-04"></a>

### CMP-19-04　核算助推带来的终点净增量

`CMP → CMP-CALC → CMP-19 → CMP-19-04` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-C4-03](../l1-l2-lifecycle-coverage.md#l2-c4-03)

**前置**　[CMP-19-03](#cmp-19-03)、[PWR-04-04](#pwr-04-04)、[LOG-06-04](#log-06-04)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 PWR-02-01 的可用范围。缺泵站电耗、加压占地与断水降速的联算。

**本卡交付**　将泵电耗、管线占地、增压条件与原有物流一起重算，输出供水中断前后净交付变化及受限位置。

**边界**　不自动拆带、增加泵或放宽预算。只比较获准区域内的方案。

**通过条件**　原带已满时提高钻速但净增量为零。放宽出口后才有增益。断水回落须重算其他负载，缺测不填零。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/boostDeliveryDelta.ts`
- 新增 `mcp-server/test/boostDeliveryDelta.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/boostDeliveryDelta.test.mjs
```

**本人验收**　本人在隔离地图先固定满带，再扩出口并断水复测，核实三段终点增量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-05"></a>

### CMP-19-05　按固定成品需求比较石墨和硅的替代工艺

`CMP → CMP-CALC → CMP-19 → CMP-19-05` · 内部计算 · 联合依赖第 23 层

**工作项**　[L2-C5-01](../l1-l2-lifecycle-coverage.md#l2-c5-01)

**前置**　[CMP-12-03](01-foundation.md#cmp-12-03)、[CMP-19-04](#cmp-19-04)、[LOG-06-04](#log-06-04)、[KNW-07-02](#knw-07-02)

**原工作项关联的 L1 事实**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 KNW-01-03、CMP-04-02、CMP-08-01 的可用范围。能列替代路径。高级产品逐工艺准入，不能套用原版四线预检。

**本卡交付**　依运行时配方来源枚举相同交付量的候选，逐条核主料、额外介质、机台和电力，解释为何某条替代路线不可用。

**边界**　使用统一需求图，不为石墨、硅建立特殊求解分支。

**通过条件**　替换配方后固定终点、产量和时窗，重算所有净流与建材。缺工况、工时或解锁依据的路线不得承诺达标。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/alternateProcessRoutes.ts`
- 新增 `mcp-server/test/alternateProcessRoutes.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/alternateProcessRoutes.test.mjs
```

**本人验收**　本人对比两条有明确来源的生产路径，再移去一种必要介质重算。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-06"></a>

### CMP-19-06　逐工艺核实蓝星高级成品准入条件

`CMP → CMP-CALC → CMP-19 → CMP-19-06` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-C5-01](../l1-l2-lifecycle-coverage.md#l2-c5-01)

**前置**　[CMP-19-05](#cmp-19-05)、[KNW-04-05](01-foundation.md#knw-04-05)

**原工作项关联的 L1 事实**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 KNW-01-03、CMP-04-02、CMP-08-01 的可用范围。能列替代路径。高级产品逐工艺准入，不能套用原版四线预检。

**本卡交付**　为钢化玻璃、孢子、硫化物、爆炸混合物、塑钢、相织布和巨浪合金分别记录实际配方标识、必要输入和工况准入，沿用同一检查入口。

**边界**　只给出准入依据。成品列表是验证样本，不成为内部白名单或统一放行依据。

**通过条件**　每种成品逐项展示已证或具体缺项。删去一项必需条件只影响依赖它的路径。缺配方时不得编造原料表。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/advancedProcessEligibility.ts`
- 新增 `mcp-server/test/advancedProcessEligibility.test.mjs`
- 新增 `evaluation/fixtures/advanced-serpulo-processes.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/advancedProcessEligibility.test.mjs
```

**本人验收**　本人逐个运行七组输入，任选一组比对原生工艺和失败原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-07"></a>

### CMP-19-07　分离工艺逐项核对废料与不确定副产

`CMP → CMP-CALC → CMP-19 → CMP-19-07` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-C5-02](../l1-l2-lifecycle-coverage.md#l2-c5-02)

**前置**　[CMP-19-05](#cmp-19-05)、[KNW-04-05](01-foundation.md#knw-04-05)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　先核 KNW-03-01、CMP-08-02 的可用范围。可表达条件与副产。补失供传播、油路及反应堆安全依赖，概率不作保底。

**本卡交付**　按同一批投入跟踪废料分离和副产去向，分列确定产物、互斥结果、可用期望及阻塞出口。

**边界**　不反推游戏概率或伪造精确工厂产出。

**通过条件**　同一次抽取不能同时兑现所有互斥结果。概率未知不得计算期望，不确定结果不得计为保底。出口满仓按实测条件处理。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/separatorBalance.ts`
- 新增 `mcp-server/test/separatorBalance.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/separatorBalance.test.mjs
```

**本人验收**　本人重放分离线两种不同出口状态，对照总投入和保底量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-08"></a>

### CMP-19-08　追踪供油和冷却中断的下游影响

`CMP → CMP-CALC → CMP-19 → CMP-19-08` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-C5-02](../l1-l2-lifecycle-coverage.md#l2-c5-02)

**前置**　[CMP-19-02](#cmp-19-02)、[CMP-19-06](#cmp-19-06)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　先核 KNW-03-01、CMP-08-02 的可用范围。可表达条件与副产。补失供传播、油路及反应堆安全依赖，概率不作保底。

**本卡交付**　从已验证的油料或冷却回路追踪受影响设备，输出缓冲耗尽时界、降速、停止和未知条件，包含原生反应堆的依赖条件。

**边界**　只读故障推演，绝不在运行中的危险设施上主动制造失冷。

**通过条件**　分别中断油路和冷却，未受影响的分支保持原结论。储罐有余量不代表持续安全，缺可靠停机依据直接暂停建议。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/processSupplyLoss.ts`
- 新增 `mcp-server/test/processSupplyLoss.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/processSupplyLoss.test.mjs
```

**本人验收**　本人用离线失供样例核对第一受影响设备，危险工况只复核已有安全记录。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-19-09"></a>

### CMP-19-09　按地形与稀缺输入重排厂区并标安全停点

`CMP → CMP-CALC → CMP-19 → CMP-19-09` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-C5-03](../l1-l2-lifecycle-coverage.md#l2-c5-03)

**前置**　[CMP-19-06](#cmp-19-06)、[CMP-19-07](#cmp-19-07)、[CMP-19-08](#cmp-19-08)、[CMP-17-04](#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)

**复用与核对**　先核 CMP-01-03 的可用范围。缺科技、稀缺输入与危险工况下的整厂重排和停点。

**本卡交付**　在明确可用科技、地形和资源预算内重排已准入的工艺区，输出保护区域、隔离要求及无法安全继续的步骤。

**边界**　不操作真实设备，不允许上层目标越过保护边界。

**通过条件**　受限科技不能调用未解锁设备。同一稀缺液源不可重复分配。隔离条件无依据时相关方案停止，其余可独立验算。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/constrainedPlantPlacement.ts`
- 新增 `mcp-server/test/constrainedPlantPlacement.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/constrainedPlantPlacement.test.mjs
```

**本人验收**　本人对同一目标依次收紧地形、输入和安全约束，逐个检查被拒方案的证据。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## BEN-19　真实供给、扩建与交付对照

<a id="ben-19-01"></a>

### BEN-19-01　从零石墨开局核对临建与稳态硅交付

`BEN → BEN-EVAL → BEN-19 → BEN-19-01` · 验证 · 联合依赖第 19 层

**工作项**　[L2-C1-01](../l1-l2-lifecycle-coverage.md#l2-c1-01)、[L2-C1-02](../l1-l2-lifecycle-coverage.md#l2-c1-02)、[L2-C1-03](../l1-l2-lifecycle-coverage.md#l2-c1-03)

**前置**　[CMP-19-01](#cmp-19-01)、[OBS-06-03](01-foundation.md#obs-06-03)、[BEN-04-01](../../dispatch/BEN.json)、[ACT-03-02](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)

**适用条件**　逐项对照 BEN-04-01 已批准记录，完整覆盖则撤回。

**复用与核对**　先核 KNW-01-03、CMP-04-02、CMP-05-01、CMP-05-02、CMP-05-03、PWR-02-01、BEN-04-01、ACT-03-02、OBS-02-01、OBS-03-01 的可用范围。可展开基础配方。补初始建材自举、依赖自身产物的闭环与先后顺序。

**本卡交付**　串联合法初始库存、铜铅、首批石墨、独立煤电和硅线收货记录，逐阶段分开临建成本、燃料与冶炼用煤。

**边界**　只核未被前置四线联产覆盖的开局与恢复证据，保留旧线约束。

**通过条件**　不得偷用尚未产出的石墨。断煤电后硅线失去持续能力，复供后经预热重测硅入库。供电和供厂禁止借用同一份煤。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-serpulo-bootstrap-delivery.mjs`
- 新增 `evaluation/fixtures/serpulo-bootstrap-delivery.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-serpulo-bootstrap-delivery.mjs --selftest
```

**本人验收**　本人在无初始石墨的隔离地图从头施工，复核首次到货、断煤前后和恢复后的终点实收。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-19-02"></a>

### BEN-19-02　用同一终点实测满仓、错路与成批脉冲

`BEN → BEN-EVAL → BEN-19 → BEN-19-02` · 验证 · 联合依赖第 22 层

**工作项**　[L2-C2-01](../l1-l2-lifecycle-coverage.md#l2-c2-01)、[L2-C2-02](../l1-l2-lifecycle-coverage.md#l2-c2-02)、[L2-C2-03](../l1-l2-lifecycle-coverage.md#l2-c2-03)

**前置**　[LOG-06-02](#log-06-02)、[LOG-06-03](#log-06-03)、[LOG-06-04](#log-06-04)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)

**复用与核对**　先核 LOG-01-02、CMP-05-02、OBS-04-01、CMP-05-03 的可用范围。普通带、交叉器已有。钛、装甲、塑钢、分类和溢流接收规则待证。

**本卡交付**　对比同一交付需求下的独立线路记录，区分缓存清空、错误路由与恢复后的持续产出。

**边界**　不发游戏指令，不以数据缺失表示通过。

**通过条件**　满仓再释放、改错一个接收面和首批高峰后等待三例均能从逐段证据解释终点变化。未覆盖完整周期不报稳态。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-solid-route-transients.mjs`
- 新增 `evaluation/fixtures/solid-route-transients.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-solid-route-transients.mjs --selftest
```

**本人验收**　本人在隔离地图实建，改变单一条件并核实通路修正后目标仓持续收货。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-19-03"></a>

### BEN-19-03　同量交付下复核改工艺前后的真实收支

`BEN → BEN-EVAL → BEN-19 → BEN-19-03` · 验证 · 联合依赖第 27 层

**工作项**　[L2-C5-01](../l1-l2-lifecycle-coverage.md#l2-c5-01)、[L2-C5-02](../l1-l2-lifecycle-coverage.md#l2-c5-02)、[L2-C5-03](../l1-l2-lifecycle-coverage.md#l2-c5-03)

**前置**　[CMP-19-09](#cmp-19-09)、[BEN-19-01](#ben-19-01)、[BEN-19-02](#ben-19-02)

**原工作项关联的 L1 事实**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 KNW-01-03、CMP-04-02、CMP-08-01、KNW-03-01、CMP-08-02、CMP-01-03 的可用范围。能列替代路径。高级产品逐工艺准入，不能套用原版四线预检。

**本卡交付**　同一目标下核原料净流、废料、成品实际入库和持续工况，将缺失冷却时的可维持性单列。

**边界**　对危险失供应使用离线记录。不得用模拟填充现场实收。

**通过条件**　一次换工艺须有两套独立稳态窗，不能把缓存出货当成增产。未知废料去向与缺冷却证据分别呈现。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-process-substitution-receipts.mjs`
- 新增 `evaluation/fixtures/process-substitution-receipts.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-process-substitution-receipts.mjs --selftest
```

**本人验收**　本人实建两条安全工艺线并持续核终点，危险条件只验停点和历史证据。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-19-04"></a>

### BEN-19-04　实测壁矿方向与真实采集量的变化

`BEN → BEN-EVAL → BEN-19 → BEN-19-04` · 验证 · 联合依赖第 20 层

**工作项**　[L2-D1-01](../l1-l2-lifecycle-coverage.md#l2-d1-01)、[L2-D1-02](../l1-l2-lifecycle-coverage.md#l2-d1-02)、[L2-D1-03](../l1-l2-lifecycle-coverage.md#l2-d1-03)

**前置**　[CMP-20-02](#cmp-20-02)、[OBS-06-02](01-foundation.md#obs-06-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 BRG-02-01、KNW-01-02、CMP-01-03、PWR-02-01、CMP-05-01 的可用范围。缺坐标级 wallDrop、steam 与 sand。地表掉落或条件配方不能证明壁矿存在或缺失。

**本卡交付**　同一墙面保存原生投影、实际机器朝向、供电和终点收货分窗记录，复核等离子钻与墙壁粉碎机各自的有效面。

**边界**　验证合法开局下的采集链。钨、钍须另有对应科技和机型的记录才列为已证。

**通过条件**　只改朝向或遮住有效面，需读到实际影响。地表无矿不表示没有壁矿，缺采集口读数不得补造产量。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-erekir-wall-harvest.mjs`
- 新增 `evaluation/fixtures/erekir-wall-harvest.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-erekir-wall-harvest.mjs --selftest
```

**本人验收**　本人实建两类设备，分别旋转、复位并持续记录终点石墨与沙。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-19-05"></a>

### BEN-19-05　同图两套厂区按逐物料实收比较

`BEN → BEN-EVAL → BEN-19 → BEN-19-05` · 验证 · 联合依赖第 25 层

**工作项**　[L2-E2-01](../l1-l2-lifecycle-coverage.md#l2-e2-01)、[L2-E2-02](../l1-l2-lifecycle-coverage.md#l2-e2-02)、[L2-E2-03](../l1-l2-lifecycle-coverage.md#l2-e2-03)

**前置**　[CMP-21-06](#cmp-21-06)、[BEN-17-02](#ben-17-02)、[CMP-21-07](#cmp-21-07)

**原工作项关联的 L1 事实**　[L1-02-05](../l1-l2-lifecycle-coverage.md#l1-02-05)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)

**适用条件**　按本次输入任选已验证的蓝星 C1（BEN-19-01 等）或红星 D2（LOG-07-03 等）分支。使用哪一支就附哪一支的通过证据，未选分支不作共同门槛。

**复用与核对**　先核 CMP-05-03、PWR-02-01、CMP-05-02 的可用范围。已有四线组合搜索，需通用沿线、双侧、总线与模块的同需求比较。

**本卡交付**　在同一版本、目标、合法起始状态下并列两套布局的输入、持续运行窗口和各终点交付，保留失败与缺测项。

**边界**　同一所选星球内部对照，不要求跨星球复用相同对象。

**通过条件**　故意让一种成品超额、另一种短缺时不得合计通过。版本、时窗或目标不一致的两个记录不得配对。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-plant-layout-comparison.mjs`
- 新增 `evaluation/fixtures/plant-layout-comparison.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-plant-layout-comparison.mjs --selftest
```

**本人验收**　本人在独立副本实建两种布局，持续运行并核对每个终点和瓶颈。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-19-06"></a>

### BEN-19-06　实测两种切换顺序的最低交付与累计损失

`BEN → BEN-EVAL → BEN-19 → BEN-19-06` · 验证 · 联合依赖第 32 层

**工作项**　[L2-E4-03](../l1-l2-lifecycle-coverage.md#l2-e4-03)

**前置**　[ACT-10-02](#act-10-02)、[BEN-19-05](#ben-19-05)、[ACT-03-02](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**适用条件**　先验 ACT-03-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　缺先建后切的中间态、损失上界、授权与安全停点。

**本卡交付**　复核两套终态产能相同的获准隔离工程，按统一时钟和同一服务底线比较切换中的真实最低交付、累计损失与恢复点。

**边界**　证据工具不操纵游戏或自动执行预案。

**通过条件**　停产一窗与连续欠供两窗可区分。缺测区间不能当零损失，若本人未授权切换则只保留预览结果。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-plant-changeover-receipts.mjs`
- 新增 `evaluation/fixtures/plant-changeover-receipts.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-plant-changeover-receipts.mjs --selftest
```

**本人验收**　本人在隔离副本亲自完成两种已批准顺序，持续记录旧线、新线终点并复算欠交。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-19-07"></a>

### BEN-19-07　按同一二期工程独立验收扩建前后实收

`BEN → BEN-EVAL → BEN-19 → BEN-19-07` · 验证 · 联合依赖第 35 层

**工作项**　[L2-E5-03](../l1-l2-lifecycle-coverage.md#l2-e5-03)

**前置**　[CMP-23-08](#cmp-23-08)、[BEN-19-06](#ben-19-06)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**复用与核对**　先核 BEN-05-01 的可用范围。实验室可复用回放。需同一二期真实试排，不能按空地量认定可扩。

**本卡交付**　核一期、切换和二期稳定后各自的终点实收，比较紧凑和预留两案的现场证据。对未获准或不可施工的方案保留明确原因。

**边界**　不要求执行已被判定不安全的方案，未实测者保留未验标识。

**通过条件**　二期达标但旧线低于底线时整体验收失败。仅试排或只有末窗时不得报两期实测。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-two-stage-plant-delivery.mjs`
- 新增 `evaluation/fixtures/two-stage-plant-delivery.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-two-stage-plant-delivery.mjs --selftest
```

**本人验收**　本人在独立副本实建可行方案，预热后核两期连续交付，复查供电修正前后的差异。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## LOG-06　蓝星物流通路与缓存核算

<a id="log-06-01"></a>

### LOG-06-01　按入口方向和批次比较蓝星固体线路

`LOG → LOG-DIAG → LOG-06 → LOG-06-01` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-C2-01](../l1-l2-lifecycle-coverage.md#l2-c2-01)、[L2-B3-03](../l1-l2-lifecycle-coverage.md#l2-b3-03)

**前置**　[LOG-04-01](01-foundation.md#log-04-01)、[LOG-05-04](02-native.md#log-05-04)、[CMP-14-04](01-foundation.md#cmp-14-04)、[CMP-19-01](#cmp-19-01)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)

**复用与核对**　先核 LOG-01-02、CMP-05-02、LOG-03-01 的可用范围。普通带、交叉器已有。钛、装甲、塑钢、分类和溢流接收规则待证。

**本卡交付**　根据原生接收证据建立普通、钛、装甲与塑钢四类线路的进入条件，在交叉、溢流、分类与优先分流处核对实际去向。

**边界**　复用接收面读数。未经验证的合分流图不套用汇流树算法。

**通过条件**　相同布线只换输送类型或旋转侧向入口，记录允许、拒绝、分批和未知。优先出口被堵后不得仍按固定平分计算。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/beltTransferRules.ts`
- 新增 `mcp-server/test/beltTransferRules.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/beltTransferRules.test.mjs
```

**本人验收**　本人重放相同输入的四种线路，隔离实建两种方向并对照端口与终点。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-06-02"></a>

### LOG-06-02　核对仓储回流与卸载造成的重复计量

`LOG → LOG-DIAG → LOG-06 → LOG-06-02` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-C2-02](../l1-l2-lifecycle-coverage.md#l2-c2-02)、[L2-B3-03](../l1-l2-lifecycle-coverage.md#l2-b3-03)

**前置**　[LOG-06-01](#log-06-01)、[OBS-06-04](01-foundation.md#obs-06-04)、[LOG-05-04](02-native.md#log-05-04)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)

**复用与核对**　先核 LOG-01-02、OBS-04-01、LOG-03-01 的可用范围。缺仓卸、质量驱动器批量和回流的可复算缓存状态。

**本卡交付**　将容器、仓库和卸载器组成的回路按实际共享池去重，逐窗列流入、流出、初末缓存和可确认的净交付。

**边界**　不把库存差额直接归为工厂产量，不混记战役原生均值。

**通过条件**　满仓后停收，释放后恢复。一批货绕回源池不得再记交付，错料和隐藏支路分别拒绝或标未知。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/storageRecirculation.ts`
- 新增 `mcp-server/test/storageRecirculation.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/storageRecirculation.test.mjs
```

**本人验收**　本人检查一次满仓、释放及回流，手算缓存守恒。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-06-03"></a>

### LOG-06-03　用完整运输周期核对质量驱动器的有效送达

`LOG → LOG-DIAG → LOG-06 → LOG-06-03` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-C2-02](../l1-l2-lifecycle-coverage.md#l2-c2-02)、[L2-B3-03](../l1-l2-lifecycle-coverage.md#l2-b3-03)

**前置**　[LOG-05-03](02-native.md#log-05-03)、[LOG-06-02](#log-06-02)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)

**复用与核对**　先核 LOG-01-02、OBS-04-01、LOG-03-01 的可用范围。缺仓卸、质量驱动器批量和回流的可复算缓存状态。

**本卡交付**　对齐发射批次、在途、接收缓存和实际卸出，给出有证时间段的有效运输率和缺失原因。

**边界**　只处理已核实的成批传输连接，不把发射频率等同出口吞吐。

**通过条件**　缓存预装货首批冲高不计长时稳态。接收满仓、缺一批回执和错向各自报告，不将未抵达批次记入终点。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/massDriverCycle.ts`
- 新增 `mcp-server/test/massDriverCycle.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/massDriverCycle.test.mjs
```

**本人验收**　本人比对一批突发量和多个完整周期，检查被阻批次的去向。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-06-04"></a>

### LOG-06-04　在相同交付条件下比较产地加工与集中加工

`LOG → LOG-DIAG → LOG-06 → LOG-06-04` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-C2-03](../l1-l2-lifecycle-coverage.md#l2-c2-03)

**前置**　[LOG-06-01](#log-06-01)、[CMP-17-04](#cmp-17-04)、[CMP-14-04](01-foundation.md#cmp-14-04)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)

**适用条件**　采用仓卸或成批路线时分别要求 LOG-06-02 或 LOG-06-03 同工况证据。

**复用与核对**　先核 CMP-05-02、CMP-05-03 的可用范围。基础工厂路径可用。补同需求下近端、集中、双汇的有证比较。

**本卡交付**　在同一组输入、目标与禁建条件下生成近矿加工、远端集中和双路汇入候选，列出占地、材料与终端到货差异。

**边界**　仅按已确认的运输模型比选。涉及仓储或质量驱动器时另核相应条件。

**通过条件**　长运原料和长运成品使用各自流量。双路共享出口需联合限流。目标不同或终点不同的比较被拒绝。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/processingLocationOptions.ts`
- 新增 `mcp-server/test/processingLocationOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/processingLocationOptions.test.mjs
```

**本人验收**　本人将一段线路改成窄口，核对三案共同终点的可交付量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## PWR-04　多源供电、初始启动和故障恢复

<a id="pwr-04-01"></a>

### PWR-04-01　按真实节点与连接余量划分电网

`PWR → PWR-GRAPH → PWR-04 → PWR-04-01` · 内部计算 · 联合依赖第 17 层

**工作项**　[L2-C3-01](../l1-l2-lifecycle-coverage.md#l2-c3-01)

**前置**　[PWR-03-01](01-foundation.md#pwr-03-01)、[CMP-12-04](01-foundation.md#cmp-12-04)、[CMP-17-02](#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)

**复用与核对**　先核 PWR-01-01、PWR-02-01、CMP-05-03 的可用范围。已有独立电网、节点和负荷，需多源燃料输送与真实合拆网联测。

**本卡交付**　逐节点核对连接对象、范围、剩余槽位和网号，输出可分配负载与不可达线路。合网或分网后重新计算。

**边界**　只核拓扑与负载归属。不默认可跨空地接通。

**通过条件**　两网各自供需不相抵。节点距离刚好在边界与多一格、最后一个槽位与超额各能区分，重复边不增供电。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/powerIslands.ts`
- 新增 `mcp-server/test/powerIslands.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/powerIslands.test.mjs
```

**本人验收**　本人在隔离现场接通再断开两网，复查网号、负载与连接余量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="pwr-04-02"></a>

### PWR-04-02　按实际燃料与介质到达限制多源发电

`PWR → PWR-GRAPH → PWR-04 → PWR-04-02` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-C3-01](../l1-l2-lifecycle-coverage.md#l2-c3-01)、[L2-C3-02](../l1-l2-lifecycle-coverage.md#l2-c3-02)

**前置**　[PWR-04-01](#pwr-04-01)、[CMP-14-02](01-foundation.md#cmp-14-02)、[LOG-05-01](02-native.md#log-05-01)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 PWR-01-01、PWR-02-01、CMP-05-03 的可用范围。已有独立电网、节点和负荷，需多源燃料输送与真实合拆网联测。

**本卡交付**　将燃烧、蒸汽、地热、太阳等来源逐一关联本地工况和依赖，按各自到料、环境及窗口给出可持续供电区间。

**边界**　按已有证据逐类启用。对没有可靠环境读数的来源保留未知。

**通过条件**　缺水的蒸汽和缺煤的燃烧不得按铭牌供电。更改地热地块或光照仅影响相关来源，同一批燃料不得重复使用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/generatorInputs.ts`
- 新增 `mcp-server/test/generatorInputs.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/generatorInputs.test.mjs
```

**本人验收**　本人用四组同版输入分别移除必要条件，对照独立电网的实际读数。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="pwr-04-03"></a>

### PWR-04-03　把启动、稳态与短时峰值分开核算

`PWR → PWR-GRAPH → PWR-04 → PWR-04-03` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-C3-02](../l1-l2-lifecycle-coverage.md#l2-c3-02)

**前置**　[PWR-04-02](#pwr-04-02)、[CMP-19-01](#cmp-19-01)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 PWR-02-01 的可用范围。已有煤电样板，不覆盖蒸汽、太阳、地热和储能启动及峰值。

**本卡交付**　依据初始储能、发电前置负载和启动顺序，给出从冷启动到持续供电的时间线、峰值缺口与可用储能。

**边界**　不猜初始储能、日照或持续时长，不注入游戏资源。

**通过条件**　稳态富余但空库存无法先启动泵或供煤时明确首个缺口。加入有证初始储能后可启动，放电后不得持续计为发电。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/powerStartupWindow.ts`
- 新增 `mcp-server/test/powerStartupWindow.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/powerStartupWindow.test.mjs
```

**本人验收**　本人把同一电网的初始电量改为零及刚够启动两档，复算峰值。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="pwr-04-04"></a>

### PWR-04-04　断供恢复按指定的保电顺序核对

`PWR → PWR-GRAPH → PWR-04 → PWR-04-04` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-C3-03](../l1-l2-lifecycle-coverage.md#l2-c3-03)

**前置**　[PWR-04-03](#pwr-04-03)、[CMP-17-04](#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)

**复用与核对**　先核 PWR-01-02、BEN-01-04 的可用范围。补断供、再启动与关键负载优先。全图余电不能覆盖断网。

**本卡交付**　针对断支线、断燃料和重启，按明确给定的关键防线与生产负载顺序列出可保障窗口、受限负载和复供步骤。

**边界**　不自行切断设备或重定防守优先级。没有保电顺序就返回缺项。

**通过条件**　相同缺电量下调换保护对象时保留项随之变化。燃料恢复但启动电仍不足时不得报告已复供。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/powerRestoration.ts`
- 新增 `mcp-server/test/powerRestoration.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/powerRestoration.test.mjs
```

**本人验收**　本人在隔离现场按清单断供、重接并检查关键设施与终点恢复时间。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-20　红星开局、热量与产线配平

<a id="cmp-20-01"></a>

### CMP-20-01　逐方向核对红星激光供电连接

`CMP → CMP-CALC → CMP-20 → CMP-20-01` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-D1-03](../l1-l2-lifecycle-coverage.md#l2-d1-03)、[L2-D3-01](../l1-l2-lifecycle-coverage.md#l2-d3-01)

**前置**　[CMP-15-03](01-foundation.md#cmp-15-03)、[PWR-03-01](01-foundation.md#pwr-03-01)、[CMP-17-03](#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 PWR-02-01、CMP-05-01 的可用范围。需正交激光遮挡、起始铍、壁矿石墨和产沙启动顺序。

**本卡交付**　从已验证的节点或塔的覆盖范围出发，按四个正交方向分别定位真实接点和遮挡，保留内置储能与当前可达负载。

**边界**　不套用蓝星普通节点或射线穿透假设，不自动放置节点。

**通过条件**　同距离的直线、斜向、前方遮挡和移除遮挡四种布局可区分。移除中间节点后重算连通，不把储能当持续发电。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/beamPowerLinks.ts`
- 新增 `mcp-server/test/beamPowerLinks.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/beamPowerLinks.test.mjs
```

**本人验收**　本人旋转或遮挡隔离现场的供电路径，比较连通清单和用电端实际状态。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-02"></a>

### CMP-20-02　从起始铍和首套电力核对壁矿到沙的建造顺序

`CMP → CMP-CALC → CMP-20 → CMP-20-02` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-D1-01](../l1-l2-lifecycle-coverage.md#l2-d1-01)、[L2-D1-02](../l1-l2-lifecycle-coverage.md#l2-d1-02)、[L2-D1-03](../l1-l2-lifecycle-coverage.md#l2-d1-03)

**前置**　[CMP-20-01](#cmp-20-01)、[CMP-15-01](01-foundation.md#cmp-15-01)、[CMP-15-03](01-foundation.md#cmp-15-03)、[KNW-07-02](#knw-07-02)、[CMP-17-04](#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 BRG-02-01、KNW-01-02、CMP-01-03、PWR-02-01、CMP-05-01 的可用范围。缺坐标级 wallDrop、steam 与 sand。地表掉落或条件配方不能证明壁矿存在或缺失。

**本卡交付**　按真实起始库存与已解锁设施确定铍、壁矿石墨和墙壁粉碎机产沙的可建顺序，逐步扣掉建材和用电，标注钨、钍的后续准入。

**边界**　原生首面与地表读数分开，科技不可用时不代为研究。

**通过条件**　无壁矿证据时停止相应选址，起始铍不足与供电不足分开报告。后续冲击、爆裂类采集设施不得提前借用未取得资源。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/erekirBootstrap.ts`
- 新增 `mcp-server/test/erekirBootstrap.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/erekirBootstrap.test.mjs
```

**本人验收**　本人从同一合法初始库存复算首个可建步骤，改变壁面与起始电量核拒绝原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-03"></a>

### CMP-20-03　分开核对电弧硅炉建材和每批消耗

`CMP → CMP-CALC → CMP-20 → CMP-20-03` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-D2-02](../l1-l2-lifecycle-coverage.md#l2-d2-02)

**前置**　[CMP-20-02](#cmp-20-02)、[LOG-07-01](#log-07-01)、[CMP-12-03](01-foundation.md#cmp-12-03)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)

**复用与核对**　先核 KNW-01-03、CMP-04-02 的可用范围。需原生复核建材、每批石墨和沙、用电及出料，现有四线限蓝星。

**本卡交付**　从运行时知识源分别取得墙壁粉碎机、电弧硅炉建造成本、加工周期、用电和出料，计算每批持续供给与首次启动缺口。

**边界**　样本用作核对，禁止固化配方或借用蓝星硅炉结论。

**通过条件**　计划样本每批 1 石墨与 4 沙须先与当前版本逐项一致。版本不符给出差异。建材铍与石墨只扣一次，后续耗料按实际批次算。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/arcSmelterSupply.ts`
- 新增 `mcp-server/test/arcSmelterSupply.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/arcSmelterSupply.test.mjs
```

**本人验收**　本人对照原生配方计算首批和第二批余量，再切掉沙或供电。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-04"></a>

### CMP-20-04　按完整喷口占地核算水与电的启动条件

`CMP → CMP-CALC → CMP-20 → CMP-20-04` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-D3-01](../l1-l2-lifecycle-coverage.md#l2-d3-01)

**前置**　[CMP-15-04](01-foundation.md#cmp-15-04)、[CMP-20-01](#cmp-20-01)、[CMP-20-03](#cmp-20-03)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 PWR-02-01 的可用范围。补全足迹喷口属性、互斥预订和两种原生门槛，再核激光与储能。

**本卡交付**　分别按原生取水和发电所需的属性门槛，校验整片占地、互斥预订、启动电量与稳定供给。

**边界**　不把中心格有喷口直接认作整座合格，也不默认两种设施门槛相同。

**通过条件**　逐种检验门槛下、恰好、超过三档。共用同一落点不可计两次。仅够短时启动时不得报稳态富余。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/ventStartup.ts`
- 新增 `mcp-server/test/ventStartup.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/ventStartup.test.mjs
```

**本人验收**　本人对照两组设施真实门槛和完整足迹，移一格再核水量、电力及冲突格。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-05"></a>

### CMP-20-05　按电解批次联算双出口与副产去向

`CMP → CMP-CALC → CMP-20 → CMP-20-05` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-D3-02](../l1-l2-lifecycle-coverage.md#l2-d3-02)

**前置**　[LOG-07-04](#log-07-04)、[CMP-12-03](01-foundation.md#cmp-12-03)、[OBS-08-05](02-native.md#obs-08-05)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　先核 KNW-01-03、LOG-01-02 的可用范围。缺电解多出口、气体口型与介质守恒，单一产物不可证明全配方。

**本卡交付**　把耗水、耗电、氢气与臭氧置于同一工艺时间窗，分别核对两个出口的剩余容量、缓冲与原生阻塞语义。

**边界**　只核有证电解工况，不把氮气视作电解产物。

**通过条件**　限制一个出口并实测另一路。按同一批次复算输入输出，无法证明丢弃或阻塞行为时返回未知，不默认两路独立。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/coupledElectrolysis.ts`
- 新增 `mcp-server/test/coupledElectrolysis.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/coupledElectrolysis.test.mjs
```

**本人验收**　本人分别限制两个出口，对照预热后实收与恢复时间。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-06"></a>

### CMP-20-06　在供气和发电之间分配同源资源

`CMP → CMP-CALC → CMP-20 → CMP-20-06` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-D3-03](../l1-l2-lifecycle-coverage.md#l2-d3-03)

**前置**　[CMP-20-05](#cmp-20-05)、[CMP-20-04](#cmp-20-04)、[CMP-17-02](#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 PWR-02-01 的可用范围。需联合分配供气与供电、设优先级并测同源竞争。

**本卡交付**　按调用方指定的分区和优先级，对独立制氮、双出口电解与发电的用水、用电和供气做互斥分配，给出首个缺口及恢复前置。

**边界**　不自行猜测关键设备或改变供气配置。

**通过条件**　交换优先级可解释哪个设备先受限。中断共享来源后不能沿用旧余量，恢复时重验启动条件和输送上限。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/gasPowerAllocation.ts`
- 新增 `mcp-server/test/gasPowerAllocation.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/gasPowerAllocation.test.mjs
```

**本人验收**　本人固定水源并先后调整保电、保气优先级，核实共源去向与持续可用量。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-07"></a>

### CMP-20-07　按方向和邻接关系计算实际受热面

`CMP → CMP-CALC → CMP-20 → CMP-20-07` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-D4-01](../l1-l2-lifecycle-coverage.md#l2-d4-01)

**前置**　[OBS-08-05](02-native.md#obs-08-05)、[CMP-20-06](#cmp-20-06)、[CMP-17-01](#cmp-17-01)

**原工作项关联的 L1 事实**　[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　先核 CMP-04-02 的可用范围。热量有类型，缺传热方向、分配、邻面和受热计算。

**本卡交付**　将热源、定向传热、分配和接收面组成独立关系图，按原生热量语义给出逐面贡献、重复来源和未证路径。

**边界**　热量不套物品流量或普通管道守恒。只采用对应版本已验证的传递规则。

**通过条件**　同一热源总量只改变方向或分配布局，逐厂有效热量随接触改变。回路不重复放大，缺方向不得估为满热。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/heatContactGraph.ts`
- 新增 `mcp-server/test/heatContactGraph.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/heatContactGraph.test.mjs
```

**本人验收**　本人旋转传热部件，对照同一厂前后受热面和实际热读数。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-08"></a>

### CMP-20-08　逐工艺核对受热与实际效率变化

`CMP → CMP-CALC → CMP-20 → CMP-20-08` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-D4-02](../l1-l2-lifecycle-coverage.md#l2-d4-02)

**前置**　[CMP-20-07](#cmp-20-07)、[CMP-12-01](01-foundation.md#cmp-12-01)、[KNW-07-02](#knw-07-02)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　先核 KNW-01-03、OBS-01-01 的可用范围。缺逐工艺热量与实际效率对照及有效工况清单。

**本卡交付**　依据红星氧化物、碳化物、相织布、巨浪合金的实际配方逐个判断热量需求和其他限制，列出效率适用范围。

**边界**　不按产品名称硬编码效率，未校准的工况单列。

**通过条件**　保持原料和电力不变，仅改变布局，逐厂比较热量、实际效率与成品实收。无热依赖的工艺不得强行套热倍率。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/heatedProcessRates.ts`
- 新增 `mcp-server/test/heatedProcessRates.test.mjs`
- 新增 `evaluation/fixtures/erekir-heat-cases.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/heatedProcessRates.test.mjs
```

**本人验收**　本人逐一查看四种工艺的原生字段和实测，移除必要热源观察失供反例。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-09"></a>

### CMP-20-09　逐工序追踪氰气与热解的副产限制

`CMP → CMP-CALC → CMP-20 → CMP-20-09` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-D4-03](../l1-l2-lifecycle-coverage.md#l2-d4-03)

**前置**　[CMP-20-08](#cmp-20-08)、[LOG-07-04](#log-07-04)、[CMP-20-05](#cmp-20-05)

**原工作项关联的 L1 事实**　[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　补氰气、热解、反应堆副产和安全停机边界。

**本卡交付**　按运行时工序检查热解输入、产物与副产去向，独立核实氰气生产和消耗条件，输出受限出口和停产传播范围。

**边界**　不假设两工艺必然相连。只做只读推演和安全样例回放。

**通过条件**　移除一条副产去路后，沿真实依赖报告降效、停产或未证。互不依赖的工序不连带停产。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/advancedGasConditions.ts`
- 新增 `mcp-server/test/advancedGasConditions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/advancedGasConditions.test.mjs
```

**本人验收**　本人选一条有证工艺逐出口检查，删除一条读数后核未知传播。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-10"></a>

### CMP-20-10　单列高级反应堆的启动和停止条件

`CMP → CMP-CALC → CMP-20 → CMP-20-10` · 内部计算 · 联合依赖第 29 层

**工作项**　[L2-D4-03](../l1-l2-lifecycle-coverage.md#l2-d4-03)

**前置**　[CMP-20-09](#cmp-20-09)、[CMP-20-06](#cmp-20-06)

**原工作项关联的 L1 事实**　[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　补氰气、热解、反应堆副产和安全停机边界。

**本卡交付**　按具体游戏设备的已知供给、输出处置和冷却条件，列出允许的运行范围与必须暂停的建议，保留风险依据。

**边界**　只读。无启动、停机、改造或危险环境操作，不自动尝试故障。

**通过条件**　输入完整且条件合规时可核对，缺冷却、关键端口失证或没有安全停点时不得推荐继续。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/reactorOperatingBounds.ts`
- 新增 `mcp-server/test/reactorOperatingBounds.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/reactorOperatingBounds.test.mjs
```

**本人验收**　本人复算已有正常记录和离线缺失样例，检查停止原因与未授权动作数为零。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-20-11"></a>

### CMP-20-11　为大型装配区保留出厂通道与净空

`CMP → CMP-CALC → CMP-20 → CMP-20-11` · 内部计算 · 联合依赖第 29 层

**工作项**　[L2-D5-03](../l1-l2-lifecycle-coverage.md#l2-d5-03)

**前置**　[LOG-07-06](#log-07-06)、[CMP-16-02](01-foundation.md#cmp-16-02)、[OBS-08-02](02-native.md#obs-08-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　先核 CMP-01-03 的可用范围。常规占地检测不能证明装配净空和单位出厂通道。

**本卡交付**　在厂区布局中逐个检查装配范围、材料入口、单位实际生成位置和离开路径，返回受阻位置及预留范围。

**边界**　仅检验装配和出厂能力。集结命令、编组和作战另验。

**通过条件**　材料齐全但出口占用时不得报成军。释放出口后按真实新实体逐件核对，重复观测不重复计数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/assemblyExitEnvelope.ts`
- 新增 `mcp-server/test/assemblyExitEnvelope.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/assemblyExitEnvelope.test.mjs
```

**本人验收**　本人隔离实建并运行装配区，先留一处出口阻挡再释放，核对实体、实际离厂和材料去向。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## LOG-07　红星物料、气体与载荷通道

<a id="log-07-01"></a>

### LOG-07-01　用红星接收证据判断导管与路由衔接

`LOG → LOG-DIAG → LOG-07 → LOG-07-01` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-D2-01](../l1-l2-lifecycle-coverage.md#l2-d2-01)

**前置**　[CMP-20-02](#cmp-20-02)、[LOG-04-01](01-foundation.md#log-04-01)、[LOG-05-04](02-native.md#log-05-04)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)

**复用与核对**　先核 LOG-01-02 的可用范围。导管接收面、路由、桥和卸载须独立测，禁套传送带速率。

**本卡交付**　对物品导管与路由的每个接触面记录方向、物料、入边、出边和拒收理由，定位第一处断供。

**边界**　只核导管和路由，不借用任何桥或卸载器的传输假设。

**通过条件**　同一供料旋转一段，首处错误应随之改变。蓝星传送带的吞吐率不得作为红星参数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/ductAcceptance.ts`
- 新增 `mcp-server/test/ductAcceptance.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/ductAcceptance.test.mjs
```

**本人验收**　本人旋转同一输送段再修复，核对首个拒收面与最终实收。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-07-02"></a>

### LOG-07-02　核对导管桥的配对与装卸方向

`LOG → LOG-DIAG → LOG-07 → LOG-07-02` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-D2-01](../l1-l2-lifecycle-coverage.md#l2-d2-01)

**前置**　[LOG-07-01](#log-07-01)、[LOG-05-03](02-native.md#log-05-03)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)

**复用与核对**　先核 LOG-01-02 的可用范围。导管接收面、路由、桥和卸载须独立测，禁套传送带速率。

**本卡交付**　将已确认的导管接触延伸至桥端和装卸口，按工况核方向、有效跨度、落点和实际下游接收资格。

**边界**　不把普通物品桥或液体桥校准值套到导管桥。

**通过条件**　极限距离与超一格分开，反接、落点被占和末端满载给出不同证据。缺对应原生读数时不可用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/ductTransferEnds.ts`
- 新增 `mcp-server/test/ductTransferEnds.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/ductTransferEnds.test.mjs
```

**本人验收**　本人对比直连与跨障碍线路，再更换一个装卸方向，检查实际落点。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-07-03"></a>

### LOG-07-03　在同一窄廊比较单线、分流与独立供料

`LOG → LOG-DIAG → LOG-07 → LOG-07-03` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-D2-03](../l1-l2-lifecycle-coverage.md#l2-d2-03)

**前置**　[LOG-07-02](#log-07-02)、[CMP-20-03](#cmp-20-03)、[CMP-17-02](#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)

**复用与核对**　先核 LOG-01-02 的可用范围。缺红星窄廊分流对照，错料、阻塞、入口冲突须分别拒绝。

**本卡交付**　按一致目标和可用宽度试排三种红星供料方案，分别返回错料、阻塞、入口抢占和实际可交付量。

**边界**　不把一条物料成功通过当成整条线达标。

**通过条件**　两物料争用单入口时不能各占满额。旋转一段使其断供后定位该段，修正后预检通过仍需核实终点。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/ductCorridorOptions.ts`
- 新增 `mcp-server/test/ductCorridorOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/ductCorridorOptions.test.mjs
```

**本人验收**　本人在同一隔离矿场依次实建可行方案，旋转并恢复导管，按两种输入与硅实收核对。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-07-04"></a>

### LOG-07-04　逐端核对增强管道的介质与容量

`LOG → LOG-DIAG → LOG-07 → LOG-07-04` · 内部计算 · 联合依赖第 23 层

**工作项**　[L2-D3-02](../l1-l2-lifecycle-coverage.md#l2-d3-02)

**前置**　[LOG-05-01](02-native.md#log-05-01)、[CMP-20-04](#cmp-20-04)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**复用与核对**　先核 KNW-01-03、LOG-01-02 的可用范围。缺电解多出口、气体口型与介质守恒，单一产物不可证明全配方。

**本卡交付**　按实际设施和方向为水、氢气、臭氧、氮气核接收面、可用容量与介质隔离，输出单一路径的流量边界。

**边界**　不计算生产比例，不自行改接管路。

**通过条件**　错误介质、被占出口、无连接和容量不足各自定位。未经验证的气体不得使用水的参数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/reinforcedConduitFlow.ts`
- 新增 `mcp-server/test/reinforcedConduitFlow.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/reinforcedConduitFlow.test.mjs
```

**本人验收**　本人查看两种介质的不同方向记录，再构造残留异质工况核拒收。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-07-05"></a>

### LOG-07-05　按载荷尺寸和口型检验转运通道

`LOG → LOG-DIAG → LOG-07 → LOG-07-05` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-D5-01](../l1-l2-lifecycle-coverage.md#l2-d5-01)

**前置**　[LOG-05-02](02-native.md#log-05-02)、[OBS-08-02](02-native.md#obs-08-02)、[CMP-20-07](#cmp-20-07)

**原工作项关联的 L1 事实**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　缺载荷尺寸、方向、装卸端口和缓存位证据。

**本卡交付**　以实际载荷类型、朝向、尺寸和空闲位校验装载、运输、转向、卸下各段，输出第一处不通或证据缺失。

**边界**　不套普通物品带宽，不把已装入当作完成交付。

**通过条件**　同一通道对小载荷可过、大载荷被拒。换方向、占用末端缓存或禁止卸下均给出具体位置。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/payloadClearance.ts`
- 新增 `mcp-server/test/payloadClearance.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/payloadClearance.test.mjs
```

**本人验收**　本人通过两种尺寸各重放一次，核对首个不相容的格位与方向。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="log-07-06"></a>

### LOG-07-06　用占位时段识别载荷相互等待

`LOG → LOG-DIAG → LOG-07 → LOG-07-06` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-D5-02](../l1-l2-lifecycle-coverage.md#l2-d5-02)

**前置**　[LOG-07-05](#log-07-05)、[CMP-17-02](#cmp-17-02)

**原工作项关联的 L1 事实**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**复用与核对**　补载荷占位时间和相互等待循环检测，集结配置不证明出厂。

**本卡交付**　把制造、转运、装配与出厂的占位及释放条件关联为等待关系，区分暂时拥堵、可解除等待和有证闭环。

**边界**　不自动清空缓存、回收单位或强制传送。

**通过条件**　两个载荷各等对方释放且没有出口时给出闭环，释放一个缓冲位后可推进。缺占用时长不宣告永久死锁。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/payloadWaitGraph.ts`
- 新增 `mcp-server/test/payloadWaitGraph.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/payloadWaitGraph.test.mjs
```

**本人验收**　本人将末端空位从零改成一，检查等待链、可释放点和剩余未知。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-21　双星可复用的生产网络与全厂比较

<a id="cmp-21-01"></a>

### CMP-21-01　分开核对共享中间品的持续供给与一次性库存

`CMP → CMP-CALC → CMP-21 → CMP-21-01` · 内部计算 · 联合依赖第 18 层

**工作项**　[L2-E1-01](../l1-l2-lifecycle-coverage.md#l2-e1-01)

**前置**　[CMP-12-03](01-foundation.md#cmp-12-03)、[CMP-17-03](#cmp-17-03)、[KNW-07-02](#knw-07-02)

**原工作项关联的 L1 事实**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)

**适用条件**　按本次输入任选已验证的蓝星 C1（BEN-19-01 等）或红星 D2（LOG-07-03 等）分支。使用哪一支就附哪一支的通过证据，未选分支不作共同门槛。

**复用与核对**　先核 CMP-01-01、CMP-04-02、CMP-08-01、CMP-08-02 的可用范围。多目标联算已合入。补稳定供给、库存和真实缺口，避免重复承诺。

**本卡交付**　沿已有多目标需求图按物料、物理池和时窗抵扣有证的持续供给，记录一次性库存能支撑多久及净缺口。

**边界**　不重建已有需求图，不把铭牌速率当持续交付。

**通过条件**　两厂争同批煤时合计承诺不超过可用量。分别只减少到料、电力或入口容量，报告三个不同瓶颈。库存未耗尽不能掩盖持续赤字。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/netDemandBalance.ts`
- 新增 `mcp-server/test/netDemandBalance.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/netDemandBalance.test.mjs
```

**本人验收**　本人用同一批煤的双厂样例换三种约束，逐项复算缺口。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-21-02"></a>

### CMP-21-02　按损耗和互斥副产核算整数机台

`CMP → CMP-CALC → CMP-21 → CMP-21-02` · 内部计算 · 联合依赖第 19 层

**工作项**　[L2-E1-02](../l1-l2-lifecycle-coverage.md#l2-e1-02)

**前置**　[CMP-21-01](#cmp-21-01)、[KNW-04-05](01-foundation.md#knw-04-05)、[CMP-12-01](01-foundation.md#cmp-12-01)

**原工作项关联的 L1 事实**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)

**复用与核对**　先核 KNW-01-03、KNW-03-01、CMP-08-02 的可用范围。已有分支与整数配平，补损耗、概率与互斥副产的可行规模。

**本卡交付**　在已有分支与整数配平结果上核算各工序节拍、可证损耗、互斥副产和重复使用的中间品，输出可保底与仅期望的规模。

**边界**　不设默认折损率。未确定的副产不得填补最低交付。

**通过条件**　只差一小部分能力时仍需整台设备。两种互斥副产不同时兑现，未知损耗保留边界，循环回流不凭空增加可用量。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/integerProcessBalance.ts`
- 新增 `mcp-server/test/integerProcessBalance.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/integerProcessBalance.test.mjs
```

**本人验收**　本人将固定配方替换成含互斥分支的配方，核对进料、机台和保证值。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-21-03"></a>

### CMP-21-03　核自举循环和分期建材回补

`CMP → CMP-CALC → CMP-21 → CMP-21-03` · 内部计算 · 联合依赖第 20 层

**工作项**　[L2-E1-02](../l1-l2-lifecycle-coverage.md#l2-e1-02)、[L2-E1-03](../l1-l2-lifecycle-coverage.md#l2-e1-03)

**前置**　[CMP-21-02](#cmp-21-02)、[CMP-17-04](#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)

**复用与核对**　先核 KNW-01-03、KNW-03-01、CMP-08-02、CMP-05-03 的可用范围。已有分支与整数配平，补损耗、概率与互斥副产的可行规模。

**本卡交付**　在整数配平方案上识别先有设备才有建材的环路，按真实可得量给出理论下限、现可建规模、增量投资和每期可开启步骤。

**边界**　不假定可借款、购入资源或跳过科技。每期重新核验，预测不能触发执行。

**通过条件**　存在自举环且无首批材料时指出断点。补足首批才解锁后续。先消耗后生产的同批建材不可提前借用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/stagedInvestment.ts`
- 新增 `mcp-server/test/stagedInvestment.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/stagedInvestment.test.mjs
```

**本人验收**　本人比较同一目标在首批材料缺一件与恰好够用时的投资表。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-21-04"></a>

### CMP-21-04　按相同成品组合生成可比较的整厂骨架

`CMP → CMP-CALC → CMP-21 → CMP-21-04` · 内部计算 · 联合依赖第 21 层

**工作项**　[L2-E2-01](../l1-l2-lifecycle-coverage.md#l2-e2-01)

**前置**　[CMP-21-03](#cmp-21-03)、[CMP-16-02](01-foundation.md#cmp-16-02)

**原工作项关联的 L1 事实**　[L1-02-05](../l1-l2-lifecycle-coverage.md#l1-02-05)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)

**适用条件**　按本次输入任选已验证的蓝星 C1（BEN-19-01 等）或红星 D2（LOG-07-03 等）分支。使用哪一支就附哪一支的通过证据，未选分支不作共同门槛。

**复用与核对**　先核 CMP-05-03 的可用范围。已有四线组合搜索，需通用沿线、双侧、总线与模块的同需求比较。

**本卡交付**　把沿线、双侧、总线、模块拼接、矿旁与集中模式置于同一输入和搜索额度下，标明布局来源、实际占地、保留出口与不可用模式。

**边界**　只产出布局候选，不认定多网已连通。

**通过条件**　同一物料组合、同一地图比较两种以上合法布局。加入禁建带后不合规者逐案列因，不因缺一种模式更改交付向量。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/plantLayoutFamilies.ts`
- 新增 `mcp-server/test/plantLayoutFamilies.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/plantLayoutFamilies.test.mjs
```

**本人验收**　本人切换同图两种布局并核投影，查看被拒模式的具体冲突格。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-21-05"></a>

### CMP-21-05　单网冲突时联动回退厂址与所有受影响的预订

`CMP → CMP-CALC → CMP-21 → CMP-21-05` · 内部计算 · 联合依赖第 22 层

**工作项**　[L2-E2-02](../l1-l2-lifecycle-coverage.md#l2-e2-02)

**前置**　[CMP-21-04](#cmp-21-04)、[CMP-17-03](#cmp-17-03)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)、[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**适用条件**　只接入已验证的网络。蓝星按实际需要取 LOG-06-04、PWR-04-03、CMP-19-02，红星取 LOG-07-03、CMP-20-06、CMP-20-07、CMP-20-11 中适用项。

**复用与核对**　先核 CMP-05-03、PWR-02-01 的可用范围。有四线与电网计算，缺液体、载荷多网同步回退与重排。

**本卡交付**　将已选工况的电网、物品、流体和载荷约束按实际需要接入同一候选。移动厂址、出口或节点后撤回过期预订并在预算内重排。

**边界**　不强制无载荷工厂接入载荷求解器。缺必要原生证据时不得只算其余网络即报成功。

**通过条件**　管线通过但占用装配通道时必须回退。回退后旧预订余额不泄漏，预算耗尽保留已验证方案并报告截断。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/coupledNetworkBacktrack.ts`
- 新增 `mcp-server/test/coupledNetworkBacktrack.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/coupledNetworkBacktrack.test.mjs
```

**本人验收**　本人制造一个跨网冲突并收紧搜索额度，检查回退前后的占用清单。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-21-06"></a>

### CMP-21-06　对每个交付终点独立结算并执行明确优先级

`CMP → CMP-CALC → CMP-21 → CMP-21-06` · 内部计算 · 联合依赖第 23 层

**工作项**　[L2-E2-03](../l1-l2-lifecycle-coverage.md#l2-e2-03)

**前置**　[CMP-21-05](#cmp-21-05)、[CMP-21-01](#cmp-21-01)、[ACT-06-03](01-foundation.md#act-06-03)

**原工作项关联的 L1 事实**　[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)

**复用与核对**　先核 CMP-05-02、CMP-05-03 的可用范围。逐项目验交付。跨用途同料分流待另审，旧四线禁止共用煤带。

**本卡交付**　按物料、用途、终点和交付窗核有证的实际接收与计划差额。冲突时只按调用方指定的次序分配，列出未满足项。

**边界**　不得放宽旧四线的分带约束。跨用途同料共线须另经核准。

**通过条件**　硅超产不能抵石墨不足。交换优先级应使分配随之改变，未给必要排序时拒绝擅自选择。共仓净增无法分摊时保留未知。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/deliveryByDestination.ts`
- 新增 `mcp-server/test/deliveryByDestination.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/deliveryByDestination.test.mjs
```

**本人验收**　本人对照两个终点实际收货，调换优先级和其中一项的原料供给后重算。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-21-07"></a>

### CMP-21-07　打通一份真实原生快照到逐终点方案的内部演示

`CMP → CMP-CALC → CMP-21 → CMP-21-07` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-A1-01](../l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-E1-01](../l1-l2-lifecycle-coverage.md#l2-e1-01)、[L2-E2-03](../l1-l2-lifecycle-coverage.md#l2-e2-03)

**前置**　[CMP-21-06](#cmp-21-06)、[CMP-17-04](#cmp-17-04)、[CMP-10-01](01-foundation.md#cmp-10-01)、[KNW-07-02](#knw-07-02)

**原工作项关联的 L1 事实**　[L1-00-02](../l1-l2-lifecycle-coverage.md#l1-00-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-10-01](../l1-l2-lifecycle-coverage.md#l1-10-01)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)

**适用条件**　按选定星球附 C1 或 D2 的有效证据，另一个星球可独立补测。

**复用与核对**　先核 CMP-04-01、CMP-05-01、BRG-02-01、BRG-04-01、BRG-05-01、BRG-06-01、CMP-01-01、CMP-04-02、CMP-08-01、CMP-08-02、CMP-05-02、CMP-05-03 的可用范围。现有稳态评分不能代替通用显式目标。补资源优先级、预算内增产及有依据的期限预测。

**本卡交付**　由独立内部命令接收脱敏 L1 快照、调用方目标与约束、可用工况和对应原生配方。直接串接预订、净需求、候选比较与终点核对，返回从输入字段到方案或拒绝理由的定位。

**边界**　以已验星球中的任一分支跑通链路，不改公开 MCP 工具。没有可比真实快照时只允许自测，不声称已接通。

**通过条件**　同一输入可复现。仅替换观察者、删除配方来源、删除目标或换局均停止对应求解。不得由夹具直接提供最终结果或人工补写读数。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/plantPlanReplay.ts`
- 新增 `mcp-server/test/plantPlanReplay.test.mjs`
- 新增 `evaluation/fixtures/plant-plan-replay.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/plantPlanReplay.test.mjs
node mcp-server/dist/planning/plantPlanReplay.js --input evaluation/fixtures/plant-plan-replay.json
```

**本人验收**　本人直接运行有来源的样例和缺项反例，追查一条缺煤结论到原生输入字段。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-22　瓶颈和可行边界诊断

<a id="cmp-22-01"></a>

### CMP-22-01　逐项区分缺证、截断、局部失败和已证不可行

`CMP → CMP-CALC → CMP-22 → CMP-22-01` · 内部计算 · 联合依赖第 24 层

**工作项**　[L2-E3-01](../l1-l2-lifecycle-coverage.md#l2-e3-01)

**前置**　[CMP-21-06](#cmp-21-06)、[CMP-17-04](#cmp-17-04)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)

**复用与核对**　先核 CMP-04-01、CMP-04-04、CMP-05-03 的可用范围。有截断与未知标志，补依赖未知时禁止误报全局无解的统一验收。

**本卡交付**　对每个目标记录失败事实、搜索覆盖范围与证明依据。仅当必要事实完整且有可复核的界或穷举证明时给出不可行。

**边界**　不自动放宽条件。局部无解的适用域须明确。

**通过条件**　已知墙体完全封闭、搜索额度太小、墙后未知、单一路径碰壁分别返回对应原因。缺证时不得推全局无解。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/feasibilityEvidence.ts`
- 新增 `mcp-server/test/feasibilityEvidence.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/feasibilityEvidence.test.mjs
```

**本人验收**　本人切换同一地图的完整视野与有限视野，并调整搜索次数核四种结论。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-22-02"></a>

### CMP-22-02　固定拓扑估算解除单个容量限制的收益

`CMP → CMP-CALC → CMP-22 → CMP-22-02` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-E3-02](../l1-l2-lifecycle-coverage.md#l2-e3-02)

**前置**　[CMP-22-01](#cmp-22-01)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 LOG-03-01、CMP-04-01 的可用范围。拓扑限流检查可复用，缺预算、用地、科技、入口分项放宽并重算。

**本卡交付**　保持地块、路径和设备不动，只替换一个容量上界，报告可恢复量、下一个约束和原始证据。

**边界**　只作理论对照，不给真实升级承诺。

**通过条件**　串联容量 3 与 5 的两段，放宽第一段至 8 时总量至多 5。另一段限制不变，不得报告恢复 5 的增量。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/fixedNetworkSensitivity.ts`
- 新增 `mcp-server/test/fixedNetworkSensitivity.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/fixedNetworkSensitivity.test.mjs
```

**本人验收**　本人修改一个上界并核对流量差、未动的拓扑和下一个限制点。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-22-03"></a>

### CMP-22-03　按指定放宽项重排并单独重算组合收益

`CMP → CMP-CALC → CMP-22 → CMP-22-03` · 内部计算 · 联合依赖第 26 层

**工作项**　[L2-E3-02](../l1-l2-lifecycle-coverage.md#l2-e3-02)

**前置**　[CMP-22-02](#cmp-22-02)、[CMP-21-05](#cmp-21-05)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**复用与核对**　先核 LOG-03-01、CMP-04-01 的可用范围。拓扑限流检查可复用，缺预算、用地、科技、入口分项放宽并重算。

**本卡交付**　对获准比较的预算、占地、科技或入口逐一做假设重排。多项同时放宽时独立求解，逐次保留变化及成本。

**边界**　只生成反事实方案，不改变真实限制或解锁科技。

**通过条件**　单点解除各无收益而联合解除有效时必须识别。相反，两处影响同一瓶颈时也不得相加。未允许变更的保护区保持不动。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/constraintRelaxationTrials.ts`
- 新增 `mcp-server/test/constraintRelaxationTrials.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/constraintRelaxationTrials.test.mjs
```

**本人验收**　本人查看两次单项与一次组合重算，核原条件、调整量和每次结果。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-22-04"></a>

### CMP-22-04　列出不被支配的备选与最小已知调整

`CMP → CMP-CALC → CMP-22 → CMP-22-04` · 内部计算 · 联合依赖第 27 层

**工作项**　[L2-E3-03](../l1-l2-lifecycle-coverage.md#l2-e3-03)

**前置**　[CMP-22-03](#cmp-22-03)、[CMP-11-02](01-foundation.md#cmp-11-02)

**原工作项关联的 L1 事实**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)

**复用与核对**　先核 CMP-04-04、CMP-07-01 的可用范围。同池评分不等同非支配解。补最小已知变更与可证界说明。

**本卡交付**　按明确成本顺序和可比较维度筛除被支配项，列出少量备选、最小已知改动、可证上下界及未覆盖范围。

**边界**　不暗设资源汇率。不为 L3 自动选择取舍。

**通过条件**　一项全优时剔除较差案。铜省铅多时保留权衡，改变资源顺序只调整排序。搜索截断时不标全局最优。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/boundedAlternatives.ts`
- 新增 `mcp-server/test/boundedAlternatives.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/boundedAlternatives.test.mjs
```

**本人验收**　本人给出两个不同的资源顺序，抽查被淘汰项、并列项和界限依据。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

## CMP-23　存量基地切换、韧性与预留

<a id="cmp-23-01"></a>

### CMP-23-01　冻结旧线能持续提供的服务底线

`CMP → CMP-CALC → CMP-23 → CMP-23-01` · 内部计算 · 联合依赖第 25 层

**工作项**　[L2-E4-01](../l1-l2-lifecycle-coverage.md#l2-e4-01)

**前置**　[CMP-21-06](#cmp-21-06)、[CMP-22-01](#cmp-22-01)、[OBS-06-04](01-foundation.md#obs-06-04)

**原工作项关联的 L1 事实**　[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L1-08-06](../l1-l2-lifecycle-coverage.md#l1-08-06)

**复用与核对**　先核 BRG-04-01、OBS-02-01 的可用范围。已有库存和部分旧流诊断。未证老厂基线、共享池持续服务时不得承诺余量。

**本卡交付**　按工程、终点与物理池冻结改造前窗口，区分必须保留的服务、真实剩余、闲置机台和禁改区。

**边界**　只读，未经调用方指定不降低旧线底线。

**通过条件**　一段库存释放造成的瞬时增长不得算作余量。与其他线共享的空机或入口无明确可用证据时不得重复预订。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/existingPlantBaseline.ts`
- 新增 `mcp-server/test/existingPlantBaseline.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/existingPlantBaseline.test.mjs
```

**本人验收**　本人查看旧厂稳定期和缓存释放期的差异，核对保护区和闲置机台。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-23-02"></a>

### CMP-23-02　先给出可复用旧设施的局部改造选择

`CMP → CMP-CALC → CMP-23 → CMP-23-02` · 内部计算 · 联合依赖第 28 层

**工作项**　[L2-E4-02](../l1-l2-lifecycle-coverage.md#l2-e4-02)

**前置**　[CMP-23-01](#cmp-23-01)、[CMP-22-04](#cmp-22-04)、[ACT-05-01](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**适用条件**　先验 ACT-05-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 ACT-05-01 的可用范围。已签卡限只读诊断，修堵、换带、旁路及拆改方案需独立设计。

**本卡交付**　消费旧线只读诊断，按修堵、复用、补钻、旁路及换带逐项核验证据与可施工范围，保留失败理由。

**边界**　仅提出改造方案，不扩大现有诊断工具的写权限。

**通过条件**　无需拆除即可恢复时先展示低扰动候选。换带触及禁改区域时拒绝，补钻有产量但出口无余量时净增为零。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/localRetrofitOptions.ts`
- 新增 `mcp-server/test/localRetrofitOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/localRetrofitOptions.test.mjs
```

**本人验收**　本人逐步解除阻断与地块限制，比较保留了哪些旧设施和哪些操作需要授权。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-23-03"></a>

### CMP-23-03　局部调整不足时比较重排与新矿供给

`CMP → CMP-CALC → CMP-23 → CMP-23-03` · 内部计算 · 联合依赖第 29 层

**工作项**　[L2-E4-02](../l1-l2-lifecycle-coverage.md#l2-e4-02)

**前置**　[CMP-23-02](#cmp-23-02)、[CMP-21-05](#cmp-21-05)、[ACT-05-01](../../dispatch/ACT.json)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**适用条件**　仅采用已验证来源。蓝星自动选矿另需 CMP-18-04，固定矿区不要求自动选矿。 先验 ACT-05-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　已签卡限只读诊断，修堵、换带、旁路及拆改方案需独立设计。

**本卡交付**　针对局部候选仍未解决的缺口，在允许范围内试排厂区重排与新增来源，记录对现有服务的影响和不可复用设备。

**边界**　不触发扩地、拆除或预订真实资源。

**通过条件**　仅当指定范围含新矿且存在有证来源时考虑外扩。未获自动选矿权限不得擅增矿区。拆改项单列且不可直接执行。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/retrofitExpansionOptions.ts`
- 新增 `mcp-server/test/retrofitExpansionOptions.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/retrofitExpansionOptions.test.mjs
```

**本人验收**　本人比较只允许原区、允许指定新矿两种请求，核对范围与影响清单。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-23-04"></a>

### CMP-23-04　按先建后切模拟每一步的最低服务与损失

`CMP → CMP-CALC → CMP-23 → CMP-23-04` · 内部计算 · 联合依赖第 30 层

**工作项**　[L2-E4-03](../l1-l2-lifecycle-coverage.md#l2-e4-03)

**前置**　[CMP-23-03](#cmp-23-03)、[ACT-03-02](../../dispatch/ACT.json)、[CMP-21-03](#cmp-21-03)

**原工作项关联的 L1 事实**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**适用条件**　先验 ACT-03-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 ACT-03-02 的可用范围。缺先建后切的中间态、损失上界、授权与安全停点。

**本卡交付**　按施工和切换顺序逐段预检，记录增量材料、峰值占用、原线最低服务、累计欠交量及首个越界时段。

**边界**　仅模拟，不触发拆建或恢复。准备耗时须由调用方给出。

**通过条件**　最终能力相同的两案若切换停产长度不同，累计损失须有区别。时间证据不足保留区间或未知，不编造切换耗时。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/changeoverTimeline.ts`
- 新增 `mcp-server/test/changeoverTimeline.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/changeoverTimeline.test.mjs
```

**本人验收**　本人交换建新段与切旧段的次序，复算最差窗口、峰值和累计损失。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-23-05"></a>

### CMP-23-05　以同一组失效情景复算最低服务

`CMP → CMP-CALC → CMP-23 → CMP-23-05` · 内部计算 · 联合依赖第 31 层

**工作项**　[L2-E5-01](../l1-l2-lifecycle-coverage.md#l2-e5-01)

**前置**　[CMP-23-04](#cmp-23-04)、[CMP-23-01](#cmp-23-01)

**原工作项关联的 L1 事实**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**复用与核对**　先核 PWR-02-01、LOG-01-02 的可用范围。需同组失效情景和服务底线复算，单点诊断未覆盖组合。

**本卡交付**　仅按上层指定情景和时间窗，在可比输入下复算断带、低电、失冷、堵口和原料抢占对逐目标服务的影响。

**边界**　仅离线或已有记录回放，不在危险设施上主动断供。

**通过条件**　改变一个故障发生时点，只影响有关窗口。缺少必要故障模型时标未评，不给无依据的可靠性分数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/plantStressScenarios.ts`
- 新增 `mcp-server/test/plantStressScenarios.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/plantStressScenarios.test.mjs
```

**本人验收**　本人固定同一组场景对比两案，逐个检查服务底线和缺证项。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-23-06"></a>

### CMP-23-06　定位使服务跌破底线的单个失效点

`CMP → CMP-CALC → CMP-23 → CMP-23-06` · 内部计算 · 联合依赖第 32 层

**工作项**　[L2-E5-02](../l1-l2-lifecycle-coverage.md#l2-e5-02)

**前置**　[CMP-23-05](#cmp-23-05)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)

**复用与核对**　缺单点故障、缓冲、冗余及隔离代价联合比较。

**本卡交付**　按每个候选部件依次移除其可用能力，标出受损终点、可用替代路径、首个违约时窗和未检范围。

**边界**　只解释可复核故障，不把测试范围外的部件宣告可靠。

**通过条件**　两条线路表面独立却共用同一末段时识别共用点。只有两点同时失败才损失的情形不得报为单点。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/criticalServiceCuts.ts`
- 新增 `mcp-server/test/criticalServiceCuts.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/criticalServiceCuts.test.mjs
```

**本人验收**　本人查看共享出口和真正独立双路的对照，核单点清单。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-23-07"></a>

### CMP-23-07　比较库存缓冲、冗余通路与负载隔离的代价

`CMP → CMP-CALC → CMP-23 → CMP-23-07` · 内部计算 · 联合依赖第 33 层

**工作项**　[L2-E5-02](../l1-l2-lifecycle-coverage.md#l2-e5-02)

**前置**　[CMP-23-06](#cmp-23-06)、[CMP-22-04](#cmp-22-04)

**原工作项关联的 L1 事实**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)

**复用与核对**　缺单点故障、缓冲、冗余及隔离代价联合比较。

**本卡交付**　在相同故障集上逐案重算缓冲能撑多久、备用路径的有效容量和隔离所需的新增投入，保留防护后的剩余缺口。

**边界**　仅按指定优先级展示备选，不自动囤货或切负载。

**通过条件**　临时库存无法永久替代断供。两条同源备线不能消除同源失效。隔离后牺牲的非关键服务必须可见。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/plantProtectionCosts.ts`
- 新增 `mcp-server/test/plantProtectionCosts.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/plantProtectionCosts.test.mjs
```

**本人验收**　本人给同一失效点三种保护措施，复算增加材料与实际保住的服务时长。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="cmp-23-08"></a>

### CMP-23-08　将同一个二期任务实际排入紧凑与预留布局

`CMP → CMP-CALC → CMP-23 → CMP-23-08` · 内部计算 · 联合依赖第 34 层

**工作项**　[L2-E5-03](../l1-l2-lifecycle-coverage.md#l2-e5-03)

**前置**　[CMP-23-07](#cmp-23-07)、[CMP-21-05](#cmp-21-05)、[ACT-10-02](#act-10-02)

**原工作项关联的 L1 事实**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**复用与核对**　先核 BEN-05-01 的可用范围。实验室可复用回放。需同一二期真实试排，不能按空地量认定可扩。

**本卡交付**　在两套一期方案上冻结相同二期需求，重新试排占地、入口、电力及必要管网，核对两阶段各自的最低服务与成本。

**边界**　试排不能替代实建。不得缩小二期或偷偷解除旧线保护。

**通过条件**　空地足够但第二座厂抢走旧线电力时必须受限。调整节点并重新核两期后才可列为可扩。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/secondStageFit.ts`
- 新增 `mcp-server/test/secondStageFit.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/secondStageFit.test.mjs
```

**本人验收**　本人对照两套布局的二期占地、入口和供电变化，复查受限原因。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

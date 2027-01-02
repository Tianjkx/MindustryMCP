# 首批候选按职责细分 · 任务卡入库稿

> 类别：计划
> 说明：计划 · 待办任务
> 阶段：DRAFT · 本批 26 个任务包，74 张任务卡
> 维护说明：工作项、前置、文件或验收变化时，先重查原始证据和受影响依赖。

[本批登记数据](01-foundation.json) · [工作项原表](../l1-l2-lifecycle-coverage.md) · [最初拆分](../l1-l2-lifecycle-cards.md) · [派发规则](../../../protocols/tooling-task-card.md)

## 适用范围

本批承接此前 45 张候选。旧编号在下表中只作来源。遇到同号，以本稿的收窄范围为准，旧 JSON 不再用于登记。

原先按获批范围登记的安排调整为先把拆细后的任务放入待办库，再按实际签核范围冻结实施计划。原有五卡的 25 个用例分配到对应子任务，每例只归一张卡。拆细不产生任何实施权限。

原有两份有条件的周界和运力提案及布局增量仍须先比对已签任务结果。确认重复时先由主控处理撤回及依赖重接，禁止通过空任务核销。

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
| `GOV-02` | 三侧入口和权限差集 | [GOV-02-01](#gov-02-01)、[GOV-02-02](#gov-02-02) |
| `BRG-09` | 绑定观察者与世界代次、实例版本与能力清单、隔离可选提供器故障、七种局态的只读判定、只定义重载与终局交接样例 | [BRG-09-01](#brg-09-01)、[BRG-09-02](#brg-09-02)、[BRG-09-06](#brg-09-06)、[BRG-09-03](#brg-09-03)、[BRG-09-04](#brg-09-04)、[BRG-09-05](#brg-09-05)、[BRG-09-07](#brg-09-07) |
| `LIC-02` | 七项可选组件的分版准入 | [LIC-02-01](#lic-02-01) |
| `CMP-11` | 每次显式指定目标与硬约束、达标省料与预算内增产、按交付终点预测期限 | [CMP-11-01](#cmp-11-01)、[CMP-11-02](#cmp-11-02)、[CMP-11-04](#cmp-11-04)、[CMP-11-03](#cmp-11-03) |
| `BEN-13` | Runner 以工程绑定的世界验收 | [BEN-13-01](#ben-13-01)、[BEN-13-02](#ben-13-02)、[BEN-13-03](#ben-13-03) |
| `OBS-06` | 观测样例与旧读数对照、同窗九类读数与残差核验、石墨与硅的进料、供电及实收 | [OBS-06-01](#obs-06-01)、[OBS-06-02](#obs-06-02)、[OBS-06-04](#obs-06-04)、[OBS-06-03](#obs-06-03) |
| `BEN-10` | 可复核的隔离环境清单、分段性能与空载基准、停发与恢复的独立验收、变更共享合同前的兼容基线 | [BEN-10-01](#ben-10-01)、[BEN-10-04](#ben-10-04)、[BEN-10-02](#ben-10-02)、[BEN-10-03](#ben-10-03)、[BEN-10-05](#ben-10-05) |
| `CAM-02` | 隔离主备存档只读清单 | [CAM-02-01](#cam-02-01) |
| `PWR-03` | 逐网供电与恢复读数 | [PWR-03-01](#pwr-03-01) |
| `BRG-10` | 授权视野与快照拒绝、按实际依赖重验局部变化 | [BRG-10-01](#brg-10-01)、[BRG-10-03](#brg-10-03)、[BRG-10-02](#brg-10-02) |
| `BRG-13` | X 启动与会话边界 | [BRG-13-01](#brg-13-01) |
| `KNW-04` | 分版确认 TMI 原始读取、身份、条件与原始栈一致 | [KNW-04-01](#knw-04-01)、[KNW-04-03](#knw-04-03)、[KNW-04-04](#knw-04-04)、[KNW-04-02](#knw-04-02)、[KNW-04-05](#knw-04-05) |
| `KNW-05` | 隔离蓝图来源只读枚举 | [KNW-05-01](#knw-05-01) |
| `CMP-10` | 规划端校验快照资格、阻止绕开客户端的离线求解 | [CMP-10-01](#cmp-10-01)、[CMP-10-03](#cmp-10-03)、[CMP-10-02](#cmp-10-02)、[CMP-10-04](#cmp-10-04) |
| `LOG-04` | 运输端口和阻塞证据 | [LOG-04-01](#log-04-01)、[LOG-04-02](#log-04-02) |
| `ACT-06` | 统一原生建造成功判据、通用请求的超时与对账、规划编排按原键恢复与停发 | [ACT-06-01](#act-06-01)、[ACT-06-04](#act-06-04)、[ACT-06-05](#act-06-05)、[ACT-06-02](#act-06-02)、[ACT-06-06](#act-06-06)、[ACT-06-07](#act-06-07)、[ACT-06-03](#act-06-03)、[ACT-06-08](#act-06-08) |
| `BRG-11` | 联合冻结补全核心池周界 | [BRG-11-01](#brg-11-01) |
| `BRG-12` | 按格声明壁矿、沙与喷口 | [BRG-12-01](#brg-12-01)、[BRG-12-02](#brg-12-02) |
| `CMP-12` | 从真实提供器投影到需求、先自举再定额供厂 | [CMP-12-01](#cmp-12-01)、[CMP-12-03](#cmp-12-03)、[CMP-12-02](#cmp-12-02)、[CMP-12-04](#cmp-12-04) |
| `CMP-13` | 逐物理口与共享池运力验证 | [CMP-13-01](#cmp-13-01)、[CMP-13-02](#cmp-13-02) |
| `CMP-16` | 把授权模板投影到冲突坐标 | [CMP-16-01](#cmp-16-01)、[CMP-16-02](#cmp-16-02) |
| `CMP-14` | 补钻与出货路线交叉试排、同料分流与供厂隔离 | [CMP-14-01](#cmp-14-01)、[CMP-14-03](#cmp-14-03)、[CMP-14-02](#cmp-14-02)、[CMP-14-04](#cmp-14-04) |
| `CMP-15` | 红星采集选址与拒绝原因、可解释的现有单位编组建议 | [CMP-15-01](#cmp-15-01)、[CMP-15-03](#cmp-15-03)、[CMP-15-04](#cmp-15-04)、[CMP-15-02](#cmp-15-02) |
| `ACT-07` | 逐员控制权的只读清单 | [ACT-07-01](#act-07-01) |
| `BEN-12` | 首条铜线的跨层现场证据 | [BEN-12-01](#ben-12-01) |
| `BEN-11` | 手绘与规划实收对照 | [BEN-11-01](#ben-11-01) |

## 旧候选与本批任务卡

| 原候选 | 原范围 | 本批卡号 |
|---|---|---|
| [GOV-02-01](../l1-l2-lifecycle-cards.md#gov-02-01) | 三侧入口和权限差集 | [GOV-02-01](#gov-02-01)、[GOV-02-02](#gov-02-02) |
| [BRG-09-01](../l1-l2-lifecycle-cards.md#brg-09-01) | 绑定观察者与世界代次 | [BRG-09-01](#brg-09-01) |
| [LIC-02-01](../l1-l2-lifecycle-cards.md#lic-02-01) | 七项可选组件的分版准入 | [LIC-02-01](#lic-02-01) |
| [CMP-11-01](../l1-l2-lifecycle-cards.md#cmp-11-01) | 每次显式指定目标与硬约束 | [CMP-11-01](#cmp-11-01) |
| [BEN-13-01](../l1-l2-lifecycle-cards.md#ben-13-01) | Runner 以工程绑定的世界验收 | [BEN-13-01](#ben-13-01)、[BEN-13-02](#ben-13-02)、[BEN-13-03](#ben-13-03) |
| [BRG-09-02](../l1-l2-lifecycle-cards.md#brg-09-02) | 实例版本与能力清单 | [BRG-09-02](#brg-09-02)、[BRG-09-06](#brg-09-06) |
| [OBS-06-01](../l1-l2-lifecycle-cards.md#obs-06-01) | 观测样例与旧读数对照 | [OBS-06-01](#obs-06-01) |
| [BEN-10-01](../l1-l2-lifecycle-cards.md#ben-10-01) | 可复核的隔离环境清单 | [BEN-10-01](#ben-10-01) |
| [BEN-10-04](../l1-l2-lifecycle-cards.md#ben-10-04) | 变更共享合同前的兼容基线 | [BEN-10-04](#ben-10-04) |
| [BRG-09-03](../l1-l2-lifecycle-cards.md#brg-09-03) | 隔离可选提供器故障 | [BRG-09-03](#brg-09-03) |
| [BRG-09-04](../l1-l2-lifecycle-cards.md#brg-09-04) | 七种局态的只读判定 | [BRG-09-04](#brg-09-04) |
| [CAM-02-01](../l1-l2-lifecycle-cards.md#cam-02-01) | 隔离主备存档只读清单 | [CAM-02-01](#cam-02-01) |
| [PWR-03-01](../l1-l2-lifecycle-cards.md#pwr-03-01) | 逐网供电与恢复读数 | [PWR-03-01](#pwr-03-01) |
| [BEN-10-02](../l1-l2-lifecycle-cards.md#ben-10-02) | 分段性能与空载基准 | [BEN-10-02](#ben-10-02) |
| [BRG-09-05](../l1-l2-lifecycle-cards.md#brg-09-05) | 只定义重载与终局交接样例 | [BRG-09-05](#brg-09-05)、[BRG-09-07](#brg-09-07) |
| [BRG-10-01](../l1-l2-lifecycle-cards.md#brg-10-01) | 授权视野与快照拒绝 | [BRG-10-01](#brg-10-01)、[BRG-10-03](#brg-10-03) |
| [BRG-13-01](../l1-l2-lifecycle-cards.md#brg-13-01) | X 启动与会话边界 | [BRG-13-01](#brg-13-01) |
| [KNW-04-01](../l1-l2-lifecycle-cards.md#knw-04-01) | 分版确认 TMI 原始读取 | [KNW-04-01](#knw-04-01)、[KNW-04-03](#knw-04-03)、[KNW-04-04](#knw-04-04) |
| [KNW-05-01](../l1-l2-lifecycle-cards.md#knw-05-01) | 隔离蓝图来源只读枚举 | [KNW-05-01](#knw-05-01) |
| [OBS-06-02](../l1-l2-lifecycle-cards.md#obs-06-02) | 同窗九类读数与残差核验 | [OBS-06-02](#obs-06-02)、[OBS-06-04](#obs-06-04) |
| [BRG-10-02](../l1-l2-lifecycle-cards.md#brg-10-02) | 按实际依赖重验局部变化 | [BRG-10-02](#brg-10-02) |
| [CMP-10-01](../l1-l2-lifecycle-cards.md#cmp-10-01) | 规划端校验快照资格 | [CMP-10-01](#cmp-10-01)、[CMP-10-03](#cmp-10-03) |
| [KNW-04-02](../l1-l2-lifecycle-cards.md#knw-04-02) | 身份、条件与原始栈一致 | [KNW-04-02](#knw-04-02)、[KNW-04-05](#knw-04-05) |
| [LOG-04-01](../l1-l2-lifecycle-cards.md#log-04-01) | 运输端口和阻塞证据 | [LOG-04-01](#log-04-01)、[LOG-04-02](#log-04-02) |
| [OBS-06-03](../l1-l2-lifecycle-cards.md#obs-06-03) | 石墨与硅的进料、供电及实收 | [OBS-06-03](#obs-06-03) |
| [ACT-06-01](../l1-l2-lifecycle-cards.md#act-06-01) | 统一原生建造成功判据 | [ACT-06-01](#act-06-01)、[ACT-06-04](#act-06-04)、[ACT-06-05](#act-06-05) |
| [BRG-11-01](../l1-l2-lifecycle-cards.md#brg-11-01) | 联合冻结补全核心池周界 | [BRG-11-01](#brg-11-01) |
| [BRG-12-01](../l1-l2-lifecycle-cards.md#brg-12-01) | 按格声明壁矿、沙与喷口 | [BRG-12-01](#brg-12-01)、[BRG-12-02](#brg-12-02) |
| [CMP-10-02](../l1-l2-lifecycle-cards.md#cmp-10-02) | 阻止绕开客户端的离线求解 | [CMP-10-02](#cmp-10-02)、[CMP-10-04](#cmp-10-04) |
| [CMP-12-01](../l1-l2-lifecycle-cards.md#cmp-12-01) | 从真实提供器投影到需求 | [CMP-12-01](#cmp-12-01)、[CMP-12-03](#cmp-12-03) |
| [CMP-13-01](../l1-l2-lifecycle-cards.md#cmp-13-01) | 逐物理口与共享池运力验证 | [CMP-13-01](#cmp-13-01)、[CMP-13-02](#cmp-13-02) |
| [CMP-16-01](../l1-l2-lifecycle-cards.md#cmp-16-01) | 把授权模板投影到冲突坐标 | [CMP-16-01](#cmp-16-01)、[CMP-16-02](#cmp-16-02) |
| [ACT-06-02](../l1-l2-lifecycle-cards.md#act-06-02) | 通用请求的超时与对账 | [ACT-06-02](#act-06-02)、[ACT-06-06](#act-06-06)、[ACT-06-07](#act-06-07) |
| [CMP-11-02](../l1-l2-lifecycle-cards.md#cmp-11-02) | 达标省料与预算内增产 | [CMP-11-02](#cmp-11-02)、[CMP-11-04](#cmp-11-04) |
| [CMP-14-01](../l1-l2-lifecycle-cards.md#cmp-14-01) | 补钻与出货路线交叉试排 | [CMP-14-01](#cmp-14-01)、[CMP-14-03](#cmp-14-03) |
| [CMP-15-01](../l1-l2-lifecycle-cards.md#cmp-15-01) | 红星采集选址与拒绝原因 | [CMP-15-01](#cmp-15-01)、[CMP-15-03](#cmp-15-03)、[CMP-15-04](#cmp-15-04) |
| [ACT-07-01](../l1-l2-lifecycle-cards.md#act-07-01) | 逐员控制权的只读清单 | [ACT-07-01](#act-07-01) |
| [BEN-10-03](../l1-l2-lifecycle-cards.md#ben-10-03) | 停发与恢复的独立验收 | [BEN-10-03](#ben-10-03)、[BEN-10-05](#ben-10-05) |
| [CMP-11-03](../l1-l2-lifecycle-cards.md#cmp-11-03) | 按交付终点预测期限 | [CMP-11-03](#cmp-11-03) |
| [ACT-06-03](../l1-l2-lifecycle-cards.md#act-06-03) | 规划编排按原键恢复与停发 | [ACT-06-03](#act-06-03)、[ACT-06-08](#act-06-08) |
| [CMP-12-02](../l1-l2-lifecycle-cards.md#cmp-12-02) | 先自举再定额供厂 | [CMP-12-02](#cmp-12-02)、[CMP-12-04](#cmp-12-04) |
| [CMP-15-02](../l1-l2-lifecycle-cards.md#cmp-15-02) | 可解释的现有单位编组建议 | [CMP-15-02](#cmp-15-02) |
| [BEN-12-01](../l1-l2-lifecycle-cards.md#ben-12-01) | 首条铜线的跨层现场证据 | [BEN-12-01](#ben-12-01) |
| [CMP-14-02](../l1-l2-lifecycle-cards.md#cmp-14-02) | 同料分流与供厂隔离 | [CMP-14-02](#cmp-14-02)、[CMP-14-04](#cmp-14-04) |
| [BEN-11-01](../l1-l2-lifecycle-cards.md#ben-11-01) | 手绘与规划实收对照 | [BEN-11-01](#ben-11-01) |

## 七项跨层核对

- R01 雾区里的一格能不能铺传送带　[BRG-10-01](#brg-10-01)、[BRG-10-03](#brg-10-03)、[CMP-10-01](#cmp-10-01)、[CMP-10-03](#cmp-10-03)、[CMP-10-02](#cmp-10-02)、[CMP-10-04](#cmp-10-04)
- R02 红星地表矿、壁矿、沙与喷口　[BRG-12-01](#brg-12-01)、[BRG-12-02](#brg-12-02)、[CMP-15-01](#cmp-15-01)、[CMP-15-03](#cmp-15-03)、[CMP-15-04](#cmp-15-04)
- R03 核心现在能收，整窗能否接得住　[BRG-11-01](#brg-11-01)、[CMP-13-01](#cmp-13-01)、[CMP-13-02](#cmp-13-02)
- R04 TMI 能回退、能读到、能用于求解　[LIC-02-01](#lic-02-01)、[KNW-04-01](#knw-04-01)、[KNW-04-03](#knw-04-03)、[KNW-04-04](#knw-04-04)、[KNW-04-02](#knw-04-02)、[KNW-04-05](#knw-04-05)、[CMP-12-01](#cmp-12-01)、[CMP-12-03](#cmp-12-03)
- R05 小队命令要逐员核实　[ACT-07-01](#act-07-01)、[CMP-15-02](#cmp-15-02)
- R06 三种通用规划目标　[CMP-11-01](#cmp-11-01)、[CMP-11-02](#cmp-11-02)、[CMP-11-04](#cmp-11-04)、[CMP-11-03](#cmp-11-03)
- R07 目标满足、动作完成、实际交付分别判　[BEN-13-01](#ben-13-01)、[BEN-13-02](#ben-13-02)、[BEN-13-03](#ben-13-03)、[ACT-06-01](#act-06-01)、[ACT-06-04](#act-06-04)、[ACT-06-05](#act-06-05)、[ACT-06-02](#act-06-02)、[ACT-06-06](#act-06-06)、[ACT-06-07](#act-06-07)、[BEN-10-03](#ben-10-03)、[BEN-10-05](#ben-10-05)、[ACT-06-03](#act-06-03)、[ACT-06-08](#act-06-08)

## GOV-02　三侧入口和权限差集

<a id="gov-02-01"></a>

### GOV-02-01　逐项解释 Java、MCP 与 Runner 的入口差异

`GOV → GOV-RELEASE → GOV-02 → GOV-02-01` · 验证 · 联合依赖第 1 层

**工作项**　[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L2-A1-02](../l1-l2-lifecycle-coverage.md#l2-a1-02)

**前置**　[BEN-01-01](../../dispatch/BEN.json)、[CMP-03-01](../../dispatch/CMP.json)、[GOV-01-02](../../dispatch/GOV.json)

**本卡交付**　读受管注册表和五个配置集合。按实际方法名、别名和包装入口列出读写、副作用、执行线程、超时与回执等级，输出脱敏清单。

**边界**　只产出清单。可见性不证明有权执行，拒绝计数另验。

**通过条件**　本版 93 个 Java、84 个 MCP、75 个同名。解释 18 个内部方法和 9 个非同名入口。重复、虚构别名、无法解释的动态注册均不得返回成功。

| 原用例 | 操作 | 判定 |
|---|---|---|
| G1 | 对比 Java、MCP、Runner 五集合。另放一个同名重复项和一个虚构别名。 | 当前静态基线为 Java 93 个、MCP 84 个、同名 75 个。内部 18 个含 ping 与 17 个 l2_planning 方法。另核 9 个包装或计算入口。负例均被明确列出，未解释项不能通过。 |

**候选 ExactWriteSet**　1 个整文件

- 新增 `scripts/audit-tool-surface.mjs`

**拟验证命令**　按单卡执行

```powershell
node scripts/audit-tool-surface.mjs --selftest
node scripts/audit-tool-surface.mjs
```

**本人验收**　抽查 wait_for_chat、ping_bridge、compute_production_demand 和内部规划方法，再加一项冲突样例。

**停止与回退**　保留原权限表，拒绝未解释差异。

<a id="gov-02-02"></a>

### GOV-02-02　逐轨验证调用前拒绝与实际投递边界

`GOV → GOV-RELEASE → GOV-02 → GOV-02-02` · 验证 · 联合依赖第 2 层

**工作项**　[L1-00-01](../l1-l2-lifecycle-coverage.md#l1-00-01)、[L2-A1-02](../l1-l2-lifecycle-coverage.md#l2-a1-02)

**前置**　[GOV-02-01](#gov-02-01)

**本卡交付**　复用 checkToolAccess 和已有可见开关。用模拟 MCP 客户端观察调用前最后一次权限判定，现场投递只采获准的既有观测点。

**边界**　不复制权限规则、不更改配置或公开入口。禁止真实宿主或作弊动作。原生计数不可证就记阻塞。

**通过条件**　3 轨各拦 11 个宿主和 4 个作弊入口，45 次传输均为 0。允许普通读时计数为 1。列出工具可见后权限撤回的对照。

| 原用例 | 操作 | 判定 |
|---|---|---|
| G2 | 三条轨道分别尝试 11 个宿主入口和 4 个作弊入口，禁用作弊。 | 45/45 明确拒绝，调用既有 checkToolAccess 并向模拟 MCP Client 计数，拒绝分支传输为 0。当前轨道允许的普通读正例调用模拟边界一次。不改 index.ts，不复制权限规则，不据此宣称原生投递已测。 |
| G3 | 视觉开关关闭与开启各跑一次。构造工具可见但在实际调用前失去权限的情形。 | 可见与可执行分别记录。调用前复核必须阻止越权调用。无法触达生产入口时将这一层列为未验，不用重写一套权限判断代替原函数。 |
| G4 | 用获准的隔离观测链重放拒绝样例，比较入口前和原生投递计数。 | 原生投递增量 0，另有正常只读正对照。若现有观测点不能证明计数，标为阻塞，向后续验证卡交接，不在本卡扩大写集。 |

**候选 ExactWriteSet**　1 个整文件

- 新增 `agent-runner/tests/toolSurfaceAudit.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/toolProfiles.test.mjs agent-runner/tests/toolSurfaceAudit.test.mjs
```

**本人验收**　分别核对静态集合、模拟传输和现场计数，不用模拟值替代原生证据。

**停止与回退**　保留原权限表，拒绝未解释差异。

## BRG-09　绑定观察者与世界代次、实例版本与能力清单、隔离可选提供器故障、七种局态的只读判定、只定义重载与终局交接样例

<a id="brg-09-01"></a>

### BRG-09-01　绑定观察者与世界代次

`BRG → BRG-SESSION → BRG-09 → BRG-09-01` · 实现 · 联合依赖第 1 层

**工作项**　[L1-00-02](../l1-l2-lifecycle-coverage.md#l1-00-02)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)

**前置**　[BRG-01-01](../../dispatch/BRG.json)、[BRG-01-02](../../dispatch/BRG.json)

**本卡交付**　在已有主线程调度与会话代次上绑定实际角色、队伍和观察来源，不从默认队推断授权。

**边界**　只确定当前观察者及其有效期。逐格视野交 BRG-10-01，不改对外信封。

**输入**　在既有主线程读取点捕获本地实例标识、连接角色、worldSessionId、会话代次、观察主体、队伍、授权来源和采样时刻。令牌、地址、个人账号不进入输出。无头进程没有本地玩家时只认已验证的显式观察队。

**输出**　形成内部不可变观察上下文及重新校验结果。只有同一实例、世界、角色、队伍和授权仍有效时可供下游引用。证据缺失说明原因，加载中、旧代次和无权主体不颁发资格。建议用独立观察者版本处理同局主体切换。

**通过条件**　同图重开、跨服、换队各 1 次。角色未就绪不签发资格，旧代次引用命中 0。

**对照**　从甲队转到乙队又切回甲队，旧版本仍应失效。若两次读取之间的换队不可证，撤销旧资格。

| 原用例 | 操作 | 判定 |
|---|---|---|
| B1 | 同一实例重复读取，时钟前进且主体不变。 | 身份保持一致，新时刻单独记录。Arc 主线程以外不访问世界对象，异步处理只用冻结值。 |
| B2 | 同图重开、切到另一台服务器、同局换队各一次。换队后再切回。 | 每次旧引用有效数为 0，重新生成上下文后只同一有效主体可通过。切回同队也不能复用第一次的授权。 |
| B3 | 菜单、加载中、玩家未就绪、暂停、无头缺观察队和无 Bridge 远端。 | 按实际可证范围返回缺失或只读。暂停与无会话分开，无 Bridge 时不得声称服务端确认。 |
| B4 | 请求入队后、真正读取前更换会话，旧请求随后完成。 | 结果不挂到新局，不返回旧事实。新局新请求可读，旧请求不能自动续发。 |

**验收边界**　若当前入口无法可靠捕获两次读取之间的换队事件，应报告未能保证切回失效，旧资格不得继续使用。新增监听点超出三文件时回到设计审议。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ObserverContext.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ObserverContextSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ObserverContextSelfCheck
```

**本人验收**　本人先运行 SelfCheck 查看同局、重开、换队、切回和跨服逐案结果。获准隔离原版客户端、可控主机和无 Bridge 远端分别通过已有只读请求观测。用调试器在捕获点和二次校验点核对上下文，记录变更前后对照，禁止将仅客户端读数写为服务端确认。

**停止与回退**　撤销旧观察资格，未知保持只读，不自动切服。

<a id="brg-09-02"></a>

### BRG-09-02　按实例读出原生版本与加载阶段

`BRG → BRG-SESSION → BRG-09 → BRG-09-02` · 实现 · 联合依赖第 3 层

**工作项**　[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-11-01](../l1-l2-lifecycle-coverage.md#l1-11-01)、[L2-A2-01](../l1-l2-lifecycle-coverage.md#l2-a2-01)

**前置**　[GOV-02-02](#gov-02-02)、[BRG-09-01](#brg-09-01)

**本卡交付**　在主线程冻结桥实例、构件指纹、加载顺序和能力状态。分开安装、加载、就绪与已调用。

**边界**　只返回脱敏的内部能力值，不增加工具或声明客户端已验证。

**通过条件**　同时启动两个隔离实例。重复版本、安装未加载及初始化中不得就绪，重启不得匹配旧身份。

**候选 ExactWriteSet**　3 个整文件

- 新增 `bridge-mod/src/main/java/mindustrymcp/RuntimeCapabilities.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/RuntimeCapabilitiesSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.RuntimeCapabilitiesSelfCheck
```

**本人验收**　按双实例与重启前后对照实际版本及加载阶段，检查无令牌和本地路径。

**停止与回退**　停用相关能力，不选另一台实例代答。

<a id="brg-09-06"></a>

### BRG-09-06　消费端拒绝身份不符的能力清单

`BRG → BRG-SESSION → BRG-09 → BRG-09-06` · 实现 · 联合依赖第 4 层

**工作项**　[L1-00-03](../l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-11-01](../l1-l2-lifecycle-coverage.md#l1-11-01)、[L2-A2-01](../l1-l2-lifecycle-coverage.md#l2-a2-01)

**前置**　[BRG-09-02](#brg-09-02)

**本卡交付**　将原生清单与本机已验证的实例及版本比对，给出明确的可用性判断。区分不可达、未就绪和不支持。

**边界**　只校验发现结果，不自动启服、换服或重试写入。

**通过条件**　在消费端适配器与模拟投递探针中覆盖错端口、错误凭据、版本不符、重启旧身份。错配不得放行业务写入。正确实例普通只读可用。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/runtimeCapabilities.ts`
- 新增 `mcp-server/test/runtimeCapabilities.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/runtimeCapabilities.test.mjs
```

**本人验收**　交换两份隔离清单，核对拒绝原因和模拟投递计数。真实双实例另在现场验证，不用未接入模块证明现有入口已拦截。

**停止与回退**　停用相关能力，不选另一台实例代答。

<a id="brg-09-03"></a>

### BRG-09-03　隔离可选提供器故障

`BRG → BRG-SESSION → BRG-09 → BRG-09-03` · 实现 · 联合依赖第 4 层

**工作项**　[L1-00-04](../l1-l2-lifecycle-coverage.md#l1-00-04)、[L1-02-01](../l1-l2-lifecycle-coverage.md#l1-02-01)、[L2-A2-02](../l1-l2-lifecycle-coverage.md#l2-a2-02)

**前置**　[BRG-09-02](#brg-09-02)、[KNW-02-03](../../dispatch/KNW.json)

**适用条件**　未核准的可选提供器只测模拟故障，不启用真实构件。实际准入另看 LIC-02-01。

**本卡交付**　按能力隔离提供器，沿用原版读取。本卡不集成新 Mod。

**边界**　只处理可选能力探测的失败隔离，不接入新提供器或调整配方。

**通过条件**　缺类、缺成员、抛错、错单位、空结果下原版状态与预检均 5/5。单一异常不拖垮全局。

**对照**　同一运行期让一项抛异常，其他原版查询与预检继续正常，失败项不得显示已就绪。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/RuntimeCapabilities.java`　由 [BRG-09-02](#brg-09-02) 先创建
- 新增 `bridge-mod/src/main/java/mindustrymcp/OptionalProviderProbe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/OptionalProviderProbeSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.OptionalProviderProbeSelfCheck
```

**本人验收**　用已获准组合展示单项降级和原版查询，列真实来源。

**停止与回退**　关闭异常适配，保留原版与失败原因。

<a id="brg-09-04"></a>

### BRG-09-04　七种局态的只读判定

`BRG → BRG-SESSION → BRG-09 → BRG-09-04` · 实现 · 联合依赖第 4 层

**工作项**　[L1-10-01](../l1-l2-lifecycle-coverage.md#l1-10-01)、[L2-A1-02](../l1-l2-lifecycle-coverage.md#l2-a1-02)、[L2-A3-03](../l1-l2-lifecycle-coverage.md#l2-a3-03)

**前置**　[BRG-09-01](#brg-09-01)、[OBS-01-02](../../dispatch/OBS.json)、[BRG-09-02](#brg-09-02)

**本卡交付**　复用当前观察者和已有事件读面，分未连接、加载、等待角色、活动、暂停、切换和离开。事件游标在 B 批后另联调。

**边界**　只产生当前局态的只读判断，不保存事件、执行业务或推断终局。

**通过条件**　地图已见但等待角色、暂停、重连和换队不报可操作。菜单、波次变化不算终局。

**对照**　菜单切到加载、地图可见但角色未就绪、暂停后断开分别采样，不能沿用上一帧可写资格。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SessionReadiness.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SessionReadinessSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SessionReadinessSelfCheck
```

**本人验收**　本人在隔离现场看角色和授权变化，限制期间验证角色动作拒绝或受限。

**停止与回退**　状态不明收回动作资格，保留证据，不主动离服。

<a id="brg-09-05"></a>

### BRG-09-05　重载差异的只读样例

`BRG → BRG-SESSION → BRG-09 → BRG-09-05` · 验证 · 联合依赖第 5 层

**工作项**　[L1-09-04](../l1-l2-lifecycle-coverage.md#l1-09-04)、[L2-J3-01](../l1-l2-lifecycle-coverage.md#l2-j3-01)

**前置**　[BRG-09-04](#brg-09-04)、[OBS-06-01](#obs-06-01)、[CAM-02-01](#cam-02-01)

**适用条件**　真实重载与回读另卡验证。

**本卡交付**　在共用夹具与脚本中先交重载部分，比较旧检查点、新世界、研究、规则和布局。

**边界**　只定义输入输出，不执行读档、写档或修复。

**通过条件**　同波不同布局、早期档、缺模组分别给出确证差异或缺证。相同世界对照不虚报丢失。

**候选 ExactWriteSet**　2 个整文件

- 新增 `evaluation/fixtures/reload-and-final-evidence.json`
- 新增 `scripts/verify-lifecycle-examples.mjs`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-lifecycle-examples.mjs --selftest
```

**本人验收**　对照三份样例，逐项核对差异依据。

**停止与回退**　丢弃过期授权，不由旧检查点重建事实。

<a id="brg-09-07"></a>

### BRG-09-07　终局打断时的窗口样例

`BRG → BRG-SESSION → BRG-09 → BRG-09-07` · 验证 · 联合依赖第 6 层

**工作项**　[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)、[L2-J5-01](../l1-l2-lifecycle-coverage.md#l2-j5-01)

**前置**　[BRG-09-05](#brg-09-05)

**适用条件**　真实封存需另接终局观测。

**本卡交付**　在同一夹具另加终局记录，以事件和窗口边界核对可靠数量。

**边界**　只制定样例，不负责真实终局收集、持久化或结算。

**通过条件**　B2 后被打断只认两窗，补齐 B3 的对照才有三窗，重复终局事件计一次。

**候选 ExactWriteSet**　2 个整文件

- 修改 `evaluation/fixtures/reload-and-final-evidence.json`　由 [BRG-09-05](#brg-09-05) 先创建
- 修改 `scripts/verify-lifecycle-examples.mjs`　由 [BRG-09-05](#brg-09-05) 先创建

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-lifecycle-examples.mjs --selftest
```

**本人验收**　比较两窗、三窗和重复终局三份结果。

**停止与回退**　丢弃过期授权，不由旧检查点重建事实。

## LIC-02　七项可选组件的分版准入

<a id="lic-02-01"></a>

### LIC-02-01　七项可选组件的分版准入

`LIC → LIC-AUDIT → LIC-02 → LIC-02-01` · 核查 · 联合依赖第 1 层

**工作项**　[L1-02-01](../l1-l2-lifecycle-coverage.md#l1-02-01)、[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-04](../l1-l2-lifecycle-coverage.md#l1-02-04)、[L1-02-06](../l1-l2-lifecycle-coverage.md#l1-02-06)、[L1-11-06](../l1-l2-lifecycle-coverage.md#l1-11-06)

**前置**　[LIC-01-01](../../dispatch/LIC.json)、[LIC-01-02](../../dispatch/LIC.json)、[LIC-01-03](../../dispatch/LIC.json)

**本卡交付**　核作者、上游、固定版本、构件摘要、许可原文、SPDX、可调用 API 及隔离边界。不引入第三方包。

**边界**　只建立一份按版本与用途可分别撤销的准入表。不得安装、复制、打包或变更许可。

**输入**　清单按 X（MindustryX Loader 2026.12.22.B518）、T31（TMI 3.1a）、T33（TMI 3.3）、S（Schematic Browser 1.2）、HDR（Borderless HDR 1.1.2）、ATRI（Original Soundtrack 0.1）、W（OBS Copper Witness 1.0）逐项建行。表格使用 HDR、ATRI，分别对应 L1 §6.1 的组合代号 H、A。

**输出**　每行列原作者、上游地址、固定版本或提交、构件摘要、许可原文定位、SPDX 或未判定、接口及拟用方式、允许范围、不得使用部分、待补证据和复验条件。缺来源或版本不能按已核准处理。应能只撤回一个构件的资格。

**通过条件**　X、T31、T33、S、HDR、ATRI、W 各自判定。未知不放行，蓝图内容授权另核。

**对照**　TMI 3.1a 与 3.3 逐一核据。可加载插件不能证明有权使用所含蓝图，任一行缺依据仅阻塞该行相关用途。

| 原用例 | 操作 | 判定 |
|---|---|---|
| L1 | 按代号筛选准入表。 | 7 个唯一代号各一条。X 新旧版本、T31/T33 和 S 的程序/数据分别判定，不能从历史仓库名继承结论。 |
| L2 | 把构件摘要换为未知值，或去掉许可来源。 | 该组合回到未核，受影响用途阻塞。V0 及其他核准组合独立保留。不得仅因文件可下载判定允许使用。 |
| L3 | 尝试用黑盒共存记录申请代码复用、用插件许可证明蓝图数据、用 W 替代正式验收。 | 三类均拒绝。未决材料留明细，报告可形成，未核准的依赖不解锁。 |

**验收边界**　先直接读取两个工作区文件检查缺失、行尾空白和合并标记，包含尚未跟踪的新文件。git diff 只补查已跟踪文件。表格首列用纯文本代号，集合与数量都通过后仍需逐项核证。未核或受限的构件不得解锁用途，引入材料、改变许可和新增依赖须独立决定。

**候选 ExactWriteSet**　2 个整文件

- 修改 `THIRD_PARTY_NOTICES.md`
- 新增 `docs/audits/l1-provider-eligibility.md`

**拟验证命令**　按单卡执行

```powershell
$auditFiles = @('THIRD_PARTY_NOTICES.md', 'docs/audits/l1-provider-eligibility.md')
foreach ($file in $auditFiles) { if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file" } }
$bad = Select-String -LiteralPath $auditFiles -Pattern '[ \t]+$|^(?:<{7}|={7}|>{7})(?:\s|$)' -ErrorAction Stop
if ($bad) { $bad.Line; throw 'Whitespace or unresolved merge markers' }
git diff --check HEAD -- THIRD_PARTY_NOTICES.md
python -B tools/data/doc_sync_common.py --selftest
$entries = Select-String -LiteralPath 'docs/audits/l1-provider-eligibility.md' -Pattern '^\|\s*(X|T31|T33|S|HDR|ATRI|W)\s*\|'
$entries.Line
if ($entries.Count -ne 7 -or @($entries | ForEach-Object { $_.Matches[0].Groups[1].Value } | Sort-Object -Unique).Count -ne 7) { throw 'Expected seven distinct component rows' }
```

**本人验收**　本人按代号逐行打开来源与允许用途，抽查一组 TMI 版本差异、一个未核样例与蓝图数据边界。命令只校验表格完整性，许可结论须逐项复核。

**停止与回退**　撤回该版本适配资格，原版独立运行。

## CMP-11　每次显式指定目标与硬约束、达标省料与预算内增产、按交付终点预测期限

<a id="cmp-11-01"></a>

### CMP-11-01　每次显式指定目标与硬约束

`CMP → CMP-CALC → CMP-11 → CMP-11-01` · 实现 · 联合依赖第 1 层

**工作项**　[L2-A1-01](../l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A1-03](../l1-l2-lifecycle-coverage.md#l2-a1-03)、[L2-A4-01](../l1-l2-lifecycle-coverage.md#l2-a4-01)

**前置**　[CMP-04-01](../../dispatch/CMP.json)、[CMP-04-04](../../dispatch/CMP.json)、[CMP-07-01](../../dispatch/CMP.json)

**本卡交付**　以独立内部入口接收目标、交付终点、硬约束、允许域、停止条件与模式。保留旧 J 与四榜，禁止默认战略。

**边界**　所有场景共用一份输入与错误合同，仅校验请求。排序、工期计算、执行授权分别下放。

**输入**　内部合同建议以请求版本、场景、目标对象和单位、交付点、模式、硬约束、允许区域、保护对象、停止条件、搜索限额为必需信息。允许明确声明某项不受限，禁止缺字段、空目标、未经解释的空约束和未知枚举。材料预算与搜索限额分开。

**输出**　CLI 按夹具逐例输出规范化输入或字段级拒绝原因，原始件数、速率、游戏时间均带单位。区分输入不合法与依据暂缺。期限的开始时刻或准备耗时由调用方提供，时间口径须一致，依据不足返回 UNKNOWN，不替调用方补零。

**通过条件**　三种模式和四类场景使用同一合同。缺模式、缺目标、缺约束、未知字段均明确拒绝。时间依据不足返回 UNKNOWN。非工业样例只校验输入。

**对照**　连续提交两次请求，第二次不能沿用第一次的范围和资源顺序。省料缺序、预算为负、时间冲突均拒绝，时间依据缺失为 UNKNOWN。

| 原用例 | 操作 | 判定 |
|---|---|---|
| C1 | 采矿、守波、生产小队、推进阵地各给一份正常输入。删模式、目标、约束，另试拼错字段和沿用上一请求。 | 四类正常输入结构可读。缺失和未知路径均被指出，连续两次调用互不继承。非工业样例仅返回输入判断，零指令。 |
| C2 | 达标后省资源。目标含交付下限，分别传铜优先、铅优先，再给重复或缺失资源顺序。 | 按调用者顺序无损保留，重复或缺序拒绝，不暗设铜铅汇率。用 (3,8) 与 (5,4) 验赢家变化归 CMP-11-02。 |
| C3 | 预算内增产。指定目标物、终点及材料上限 10 或 12。再把上限换为负值，或仅传搜索节点数。 | 约束保留数值和单位。负值或缺材料预算拒绝，搜索量不得充当材料上限。实际产量选择归后续。 |
| C4 | 期限 40 秒，分别给可信开始时刻、准备耗时、相互矛盾的两者、缺失时间依据。 | 前两种不重复计准备时间。冲突输入拒绝，缺少可信时间依据只返回 UNKNOWN 或待证状态。预测不得当成实收。 |
| C5 | 新夹具校验后再跑旧求解与四榜测试。 | 旧入口输出、排序和分母不变。新入口没有外部工具注册、文件写入或施工副作用。 |

**验收边界**　--fixture 是拟议的内部演示参数。夹具内含正常和故意失败的输入及各自预期，批量演示仅在所有返回与预期一致时退出 0。示意数字不构成性能承诺。演示环境按 mcp-server/package.json 使用 Node.js 20 或更新版本，命令中的 && 需 PowerShell 7。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/planningIntent.ts`
- 新增 `mcp-server/src/planning/intentCli.ts`
- 新增 `mcp-server/test/planningIntent.test.mjs`
- 新增 `evaluation/fixtures/planning-intent.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningIntent.test.mjs mcp-server/test/planningSolver.test.mjs mcp-server/test/miningRankingProfiles.test.mjs
node mcp-server/dist/planning/intentCli.js --fixture evaluation/fixtures/planning-intent.json
```

**本人验收**　本人运行夹具，查看四类场景输入与三个模式。对同一目标交换资源优先级，再逐项移除目标、硬约束、准备依据。确认拒绝与 UNKNOWN 可区分，旧榜照常可用。

**停止与回退**　停用新入口，不降级为另一种目标。

<a id="cmp-11-02"></a>

### CMP-11-02　达标方案按调用方指定的资源顺序择优

`CMP → CMP-CALC → CMP-11 → CMP-11-02` · 实现 · 联合依赖第 11 层

**工作项**　[L2-A1-01](../l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A4-01](../l1-l2-lifecycle-coverage.md#l2-a4-01)、[L2-B2-03](../l1-l2-lifecycle-coverage.md#l2-b2-03)

**前置**　[CMP-11-01](#cmp-11-01)、[CMP-05-03](../../dispatch/CMP.json)、[CMP-10-04](#cmp-10-04)

**本卡交付**　先过滤交付未达标的候选，再按资源优先序逐项比较原始成本，保持旧评分和四榜不变。

**边界**　不设置铜铅汇率，不同时比较预算内增产。

**通过条件**　两案铜铅用量 (3,8) 与 (5,4)。铜先选第一案，铅先选第二案。缺序拒绝，截断仅报告已见最好。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/intentRanking.ts`
- 修改 `mcp-server/src/planning/intentCli.ts`　由 [CMP-11-01](#cmp-11-01) 先创建
- 修改 `mcp-server/src/planning/solver.ts`
- 新增 `mcp-server/test/intentRanking.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/intentRanking.test.mjs
```

**本人验收**　同池同限额只交换优先序，核赢家、淘汰理由和未达标样例。

**停止与回退**　不可比给出证据缺口，不填汇率，不换成旧 J。

<a id="cmp-11-04"></a>

### CMP-11-04　预算内按指定终点的可交付量择优

`CMP → CMP-CALC → CMP-11 → CMP-11-04` · 实现 · 联合依赖第 12 层

**工作项**　[L2-A1-01](../l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A4-01](../l1-l2-lifecycle-coverage.md#l2-a4-01)、[L2-B2-03](../l1-l2-lifecycle-coverage.md#l2-b2-03)

**前置**　[CMP-11-02](#cmp-11-02)

**本卡交付**　逐种核材料上限后，在可行方案中比较指定物料到目标的交付量。单位与有理数计算和搜索限额与省料模式一致。

**边界**　不改变省料排序和旧榜，不计算交期。

**通过条件**　产量 6/8、材料 10/12，上限 10 选 6、上限 12 选 8。缺预算不得用节点数替代。截断不报全局最优。

**候选 ExactWriteSet**　4 个整文件

- 修改 `mcp-server/src/planning/intentRanking.ts`　由 [CMP-11-02](#cmp-11-02) 先创建
- 修改 `mcp-server/src/planning/intentCli.ts`　由 [CMP-11-01](#cmp-11-01) 先创建
- 修改 `mcp-server/src/planning/solver.ts`
- 修改 `mcp-server/test/intentRanking.test.mjs`　由 [CMP-11-02](#cmp-11-02) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/intentRanking.test.mjs
```

**本人验收**　切换材料上限并保留搜索额度，逐项复算，确认旧场景回归。

**停止与回退**　不可比给出证据缺口，不填汇率，不换成旧 J。

<a id="cmp-11-03"></a>

### CMP-11-03　按交付终点预测期限

`CMP → CMP-CALC → CMP-11 → CMP-11-03` · 实现 · 联合依赖第 13 层

**工作项**　[L2-A1-01](../l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A4-01](../l1-l2-lifecycle-coverage.md#l2-a4-01)、[L2-C1-03](../l1-l2-lifecycle-coverage.md#l2-c1-03)

**前置**　[CMP-11-04](#cmp-11-04)

**适用条件**　只计算有依据的生产、运输和等待时间，调用方给出准备耗时或生产起点。并行工序不得重复相加。

**本卡交付**　调用方给生产起点或准备耗时，保留时间基准、首件、运输与并行假设。预测与实收分开。

**边界**　只做时间依据齐全时的预测，不代替实收和工序解锁。

**通过条件**　已证串行样例，生产 30 秒、运输 5 秒、准备 5/6 秒，期限 40 秒分别达标/超期。缺准备依据、吞吐或物流依据 UNKNOWN。

**对照**　准备 5、生产 30、运输 5 秒恰好达标；准备加 1 秒即超期，缺可信起点和准备耗时为 UNKNOWN，汇合并行分支不得求和。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/deadlineForecast.ts`
- 修改 `mcp-server/src/planning/intentCli.ts`　由 [CMP-11-01](#cmp-11-01) 先创建
- 新增 `mcp-server/test/deadlineForecast.test.mjs`
- 新增 `evaluation/fixtures/deadline-evidence.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/deadlineForecast.test.mjs
```

**本人验收**　本人切换起点与准备耗时，复算分支汇合与物流延时，确认未把准备默认为零。

**停止与回退**　无可靠时间便不判达期，不把预测写入观测。

## BEN-13　Runner 以工程绑定的世界验收

<a id="ben-13-01"></a>

### BEN-13-01　验收时以工程绑定的世界为准

`BEN → BEN-RUNTIME → BEN-13 → BEN-13-01` · 实现 · 联合依赖第 1 层

**工作项**　[L1-09-05](../l1-l2-lifecycle-coverage.md#l1-09-05)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[BEN-01-03](../../dispatch/BEN.json)、[BEN-01-02](../../dispatch/BEN.json)

**本卡交付**　冻结工程预期世界，以回执中的实际世界核对。保留旧纯函数调用的兼容性，不允许回执在本次验收重绑工程。

**边界**　不改采矿产量判定、恢复入口、快照格式或动作权限。

**通过条件**　同局可过。工程为 map1 时，实况 map2 即使自报预期 map2 也须失败。缺实况保留 VERIFYING。

| 原用例 | 操作 | 判定 |
|---|---|---|
| R1 | 每例用新工程绑定 map1，依次进入 PRECHECKED、BUILDING、VERIFYING。放置数和预期各 1，无在途、无诊断、路径连通，实际 map1，实测正值。 | 同局正例通过。对照现有合法跃迁、终态保护和七类验收测试，原基准不得放宽。 |
| R2 | 仅改实际为 map2，再将实际与回执自带预期同时设为 map2。另测实际为 map1 但自报预期 map2。 | 均不能进入 ACCEPTED。明确错局报告 WORLD_SESSION_MISMATCH，原工程身份保持 map1，验收参数不得借机更新绑定。 |
| R3 | 删除实际世界或给空串，其他字段保持正常。另测工程未绑定时试图用回执自证。 | 已绑定场景报告证据不足，保持 VERIFYING。未绑定不能凭回执宣称同局通过，独立纯函数的历史调用须另外做兼容对照。 |

**候选 ExactWriteSet**　2 个整文件

- 修改 `agent-runner/src/projectStateMachine.ts`
- 修改 `agent-runner/tests/projectStateMachine.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/projectStateMachine.test.mjs
npm --prefix agent-runner test
```

**本人验收**　重跑同局、实际冲突、自报预期冲突和无实况样例，核对工程身份没有被改写。

**停止与回退**　无法验证就保持待核或挂起，保留原检查点，不自动恢复施工。

<a id="ben-13-02"></a>

### BEN-13-02　采矿验收区分实测零与缺测

`BEN → BEN-RUNTIME → BEN-13 → BEN-13-02` · 实现 · 联合依赖第 2 层

**工作项**　[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)、[L1-09-05](../l1-l2-lifecycle-coverage.md#l1-09-05)

**前置**　[BEN-13-01](#ben-13-01)

**本卡交付**　只改同局采矿的证据优先级。保留局部通过与终点交付两种结论。

**边界**　不补采集器，不改交付账。是否解锁实际交付由 ACT-06-03 独立核。

**通过条件**　已落格且连通、估算为正，实测零仍 failed。缺实测只有连通或正估算仅局部可过，产速为正也不证明到核。

| 原用例 | 操作 | 判定 |
|---|---|---|
| R4a | 沿用 R1 已落格、同局与无在途的条件。给出 measuredOutputRatePerSec=0、outputPathConnected=true，再叠加正估算。 | 两次均应为 failed，reasonCodes 含 MINING_OUTPUT_UNCONFIRMED。零实测优先，不能回退到估算或连通。 |
| R4b | 在 R1 的同局、已落格样例中删除实测。产出证据分两次只给正估算或只给连通为真。 | 局部 verifyMining 均为 accepted，reasonCodes 为空。只证明估算或结构，终点实收仍未证，不能解锁依赖实收的动作。 |
| R4c | 分别用 pendingPlanCount=1 且尚未落格的入队样例、已落格但三种产出字段均缺的样例。 | 前者 failed 且含 PENDING_PLANS_REMAINING，后者 unknown 且含 MISSING_REQUIRED_EVIDENCE。均不得称为已收货。 |
| R4d | 对照同局、落格、零挂起且实测产速为正的样例。另备可独立核算的同窗到核记录。 | 本卡局部判断 accepted、reasonCodes 为空。仅有产速并不证明到核。由 ACT-06-03 另验原始终点、来源与同窗交付量，不要求给本结果新增交付字段。 |

**候选 ExactWriteSet**　2 个整文件

- 修改 `agent-runner/src/projectStateMachine.ts`
- 修改 `agent-runner/tests/projectStateMachine.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/projectStateMachine.test.mjs
npm --prefix agent-runner test
```

**本人验收**　分别查看在途、全缺、实测为零、正速率与只有估算，逐条对照原因码。

**停止与回退**　无法验证就保持待核或挂起，保留原检查点，不自动恢复施工。

<a id="ben-13-03"></a>

### BEN-13-03　恢复工程时重验世界并隔离旧写权限

`BEN → BEN-RUNTIME → BEN-13 → BEN-13-03` · 实现 · 联合依赖第 3 层

**工作项**　[L1-09-05](../l1-l2-lifecycle-coverage.md#l1-09-05)、[L1-09-06](../l1-l2-lifecycle-coverage.md#l1-09-06)、[L2-J3-03](../l1-l2-lifecycle-coverage.md#l2-j3-03)

**前置**　[BEN-13-02](#ben-13-02)

**本卡交付**　对人工接管和普通挂起执行同一恢复校验。以挂起世界优先，缺失时仅回看原工程绑定。

**边界**　不以挂起文本推断授权，不恢复旧令牌，不自动发出建造命令。

**通过条件**　缺实况或缺绑定保持 SUSPENDED，异局报 WORLD_SESSION_CHANGED。匹配仅恢复状态，摘要变化重新校准。

| 原用例 | 操作 | 判定 |
|---|---|---|
| R5a | 人工接管与普通紧急暂停均经 JSON 往返。分别传 resume({})、空串、只有旧摘要，再测没有任何可信绑定的历史快照。 | 所有原因统一要求显式实况。缺实况或缺可对照绑定时均保留 SUSPENDED，ok=false、errorCode=INSUFFICIENT_EVIDENCE、needsRecalibration=true。保留挂起记录，不依据自由文本 suspendReason 推断权限。 |
| R5b | 从挂起的 map1 工程显式传 map2、匹配的 map1、匹配但摘要变化的 map1。以 suspendedWorldSessionId 为准，空时只回看工程绑定。 | 异局保持 SUSPENDED，报 WORLD_SESSION_CHANGED 且要求重校。匹配才允许恢复原状态，摘要变化另报 state_summary_changed。状态恢复不授予写权，接管后没有新授权仍禁止投递。 |

**候选 ExactWriteSet**　2 个整文件

- 修改 `agent-runner/src/projectStateMachine.ts`
- 修改 `agent-runner/tests/projectStateMachine.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/projectStateMachine.test.mjs
npm --prefix agent-runner test
```

**本人验收**　对照序列化前后，分别传空、异局、同局、同局但摘要改变的输入，检查重校标志和状态。

**停止与回退**　无法验证就保持待核或挂起，保留原检查点，不自动恢复施工。

## OBS-06　观测样例与旧读数对照、同窗九类读数与残差核验、石墨与硅的进料、供电及实收

<a id="obs-06-01"></a>

### OBS-06-01　观测样例与旧读数对照

`OBS → OBS-RUNTIME → OBS-06 → OBS-06-01` · 验证 · 联合依赖第 2 层

**工作项**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L2-A3-02](../l1-l2-lifecycle-coverage.md#l2-a3-02)

**前置**　[OBS-05-01](../../dispatch/OBS.json)、[BRG-09-01](#brg-09-01)、[OBS-01-03](../../dispatch/OBS.json)、[OBS-02-01](../../dispatch/OBS.json)

**本卡交付**　只比已发布读数、单位、世界与边界。沿用 OBS-05-01，显示和采集仍交原卡。

**边界**　只核原有样本和字段，实时三端对照另接新增验证卡。

**通过条件**　缺失、实测零和估计互异。理论、净差、交付不互填。既有三钻样本不得算连续生产。

**对照**　同一物料用缺值、实测 0、正估算三个样例。任一显示端把三者合并都应报告差异。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-observation-consumers.mjs`
- 新增 `evaluation/fixtures/observation-compatibility.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-observation-consumers.mjs --selftest
```

**本人验收**　本人核对既有可用读面。等 BRG-08-01、OBS-05-02 就绪再核三端版本，不伪造面板结果。

**停止与回退**　仅保留能证明的字段，无直接证据时 measuredOutput 仍不可用。

<a id="obs-06-02"></a>

### OBS-06-02　单线九类窗口读数守恒

`OBS → OBS-RUNTIME → OBS-06 → OBS-06-02` · 验证 · 联合依赖第 6 层

**工作项**　[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L2-A3-02](../l1-l2-lifecycle-coverage.md#l2-a3-02)

**前置**　[OBS-06-01](#obs-06-01)、[OBS-03-01](../../dispatch/OBS.json)、[BEN-10-04](#ben-10-04)

**适用条件**　先用脱敏单线样例。真实读数逐字段说明证据上限。

**本卡交付**　按物料与起止帧分列理论、估计、生产、消费、交接、实收、净差、在途变化、残差。

**边界**　不新增采集器，不为不可测的真实产量补零。

**通过条件**　生产 480、缓冲增 60、交付 420、核心耗 300、净增 120 可闭合。改动 1 件或错开 1 帧即失配，缺边界标未知。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-window-balance.mjs`
- 新增 `evaluation/fixtures/window-balance.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-window-balance.mjs --selftest
```

**本人验收**　手算正例和差一件反例，确认库存变化与终点交付独立。

**停止与回退**　退回有来源的原始读数，不作唯一归因。

<a id="obs-06-04"></a>

### OBS-06-04　共线与共享池的整组守恒

`OBS → OBS-RUNTIME → OBS-06 → OBS-06-04` · 验证 · 联合依赖第 7 层

**工作项**　[L1-03-02](../l1-l2-lifecycle-coverage.md#l1-03-02)、[L2-B3-02](../l1-l2-lifecycle-coverage.md#l2-b3-02)

**前置**　[OBS-06-02](#obs-06-02)、[OBS-04-02](../../dispatch/OBS.json)、[BRG-08-01](../../dispatch/BRG.json)

**适用条件**　联产须等 OBS-04-02 和 BRG-08-01 真正完成后复测。

**本卡交付**　复用同窗核算，以物理边和共享库存身份去重。不能唯一归因时只认整组。

**边界**　不改上游采样，不从组总量倒推一座厂的实收。

**通过条件**　双源共带、桥内有货、同池多核心、满仓、外来搬运逐一核算。整组可闭合但来源多解时不得均摊。

**候选 ExactWriteSet**　2 个整文件

- 修改 `scripts/verify-window-balance.mjs`　由 [OBS-06-02](#obs-06-02) 先创建
- 修改 `evaluation/fixtures/window-balance.json`　由 [OBS-06-02](#obs-06-02) 先创建

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-window-balance.mjs --selftest
```

**本人验收**　比对单源与同池双源的桥槽和终点增量，遮掉一个外来输入后重算。

**停止与回退**　退回有来源的原始读数，不作唯一归因。

<a id="obs-06-03"></a>

### OBS-06-03　石墨与硅的进料、供电及实收

`OBS → OBS-RUNTIME → OBS-06 → OBS-06-03` · 实现 · 联合依赖第 7 层

**工作项**　[L1-03-04](../l1-l2-lifecycle-coverage.md#l1-03-04)、[L2-C1-02](../l1-l2-lifecycle-coverage.md#l2-c1-02)、[L2-C1-03](../l1-l2-lifecycle-coverage.md#l2-c1-03)

**前置**　[OBS-06-02](#obs-06-02)、[KNW-04-01](#knw-04-01)、[PWR-03-01](#pwr-03-01)、[BEN-04-01](../../dispatch/BEN.json)

**本卡交付**　消费既有读面，工厂缓冲、电网和终点同窗对齐。保留石墨和硅各工况差异，不承诺逐次产出。

**边界**　只对齐工厂缓冲、电网与终点窗口，缺直接证据时精确产出仍不可用。

**通过条件**　两厂×正常、缺料、失电、出口满。复用逐网证据，断电和恢复逐窗记录。全局余电不得掩盖断网。

**对照**　同一石墨机与硅炉分别断一条输入、切断本地电网、堵住末端。加正常对照共八组，不可用全图余电或工厂进度推定实收。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/FactoryWindowEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/FactoryWindowEvidenceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.FactoryWindowEvidenceSelfCheck
```

**本人验收**　本人验证煤电、炉煤分别到位，核正常实收、断电停产及恢复。逐次产出无直接证据时 available=false、values=null。

**停止与回退**　无法关联证据时回到单项事实，不发布虚构毛产量。

## BEN-10　可复核的隔离环境清单、分段性能与空载基准、停发与恢复的独立验收、变更共享合同前的兼容基线

<a id="ben-10-01"></a>

### BEN-10-01　可复核的隔离环境清单

`BEN → BEN-EVAL → BEN-10 → BEN-10-01` · 验证 · 联合依赖第 5 层

**工作项**　[L1-00-05](../l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-11-01](../l1-l2-lifecycle-coverage.md#l1-11-01)、[L2-J5-01](../l1-l2-lifecycle-coverage.md#l2-j5-01)

**前置**　[GOV-02-02](#gov-02-02)、[BRG-09-06](#brg-09-06)、[LIC-02-01](#lic-02-01)

**本卡交付**　消费版本清单，生成 12 组预期、实载、差异与阻塞记录。禁止自动安装、联网或覆盖。

**边界**　仅核构件组合与实际加载。不得自动安装，联机动作另验。

**通过条件**　V0/X/S、T31/T33、XT31/XT33、D31/D33、F31/F33、H0 完整。旧 JAR 与错组合拒收，W 独列禁用。

**对照**　分别交换两版 TMI 的构件摘要，至少一项明确不匹配。W 不能作为正常验收环境。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-environment-matrix.mjs`
- 新增 `evaluation/fixtures/environment-matrix.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-environment-matrix.mjs --selftest
```

**本人验收**　本人核准的隔离实例逐项比对。无许可和缺件列阻塞，另测 6 组联机。

**停止与回退**　只保留脱敏失败表，不触碰用户环境。

<a id="ben-10-04"></a>

### BEN-10-04　变更共享合同前的兼容基线

`BEN → BEN-EVAL → BEN-10 → BEN-10-04` · 验证 · 联合依赖第 5 层

**工作项**　[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)、[L1-11-01](../l1-l2-lifecycle-coverage.md#l1-11-01)、[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L2-A4-03](../l1-l2-lifecycle-coverage.md#l2-a4-03)

**前置**　[BRG-09-06](#brg-09-06)、[OBS-06-01](#obs-06-01)

**适用条件**　共享格式、字段或单位有变更时须提前做兼容验证。首批五卡禁止改变公共协议。

**本卡交付**　复用脱敏输入与发布合同。A 批先测受影响的 2×2 组合，完整发布回归仍在 E 批。

**边界**　只针对受影响的共享字段建早期兼容对照，不替代发布前整套回归。

**通过条件**　新旧提供端各配新旧消费端，逐测可选字段、未知枚举、必填缺失和单位改变。缺资格不得写，兼容路径保留可读。

**对照**　固定旧消费者，改变必填字段或单位。只有来源与换算可证时才保留可读，写权限保持关闭。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/check-provider-compat.mjs`
- 新增 `evaluation/fixtures/provider-compat.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/check-provider-compat.mjs --selftest
```

**本人验收**　本人切换两套本地例子，核四组合可读、失效及禁止写入范围。

**停止与回退**　停用无法安全解释的新能力，保留旧只读基准。

<a id="ben-10-02"></a>

### BEN-10-02　分段性能与空载基准

`BEN → BEN-EVAL → BEN-10 → BEN-10-02` · 验证 · 联合依赖第 6 层

**工作项**　[L1-00-06](../l1-l2-lifecycle-coverage.md#l1-00-06)、[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)、[L2-J5-02](../l1-l2-lifecycle-coverage.md#l2-j5-02)

**前置**　[BEN-10-01](#ben-10-01)

**本卡交付**　建立分位数、采集时长、分配和体积基线。完整长稳留到 11-04。

**边界**　限短时配对基线，长稳与升级压测另卡。

**通过条件**　同负载至少 3 轮，缺分母或丢样拒收。后续继承日常 P95≤0.5ms 且退化≤5%，正式和深度增量≤1ms 且退化≤10%。

**对照**　给相同总量但不同尾延迟的两份记录，必须能定位主线程或排队差异，分母不同拒绝比较。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-bridge-baseline.mjs`
- 新增 `evaluation/fixtures/bridge-baseline.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-bridge-baseline.mjs --selftest
```

**本人验收**　本人核查隔离原版和常用组合的同工况原始分布，报告缺测。

**停止与回退**　关闭新增探测，保留同负载对照和异常。

<a id="ben-10-03"></a>

### BEN-10-03　停发与恢复的逐项只读复算

`BEN → BEN-EVAL → BEN-10 → BEN-10-03` · 验证 · 联合依赖第 15 层

**工作项**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[ACT-06-07](#act-06-07)、[ACT-03-02](../../dispatch/ACT.json)

**本卡交付**　复算已获准的单线原始账本，以原请求键和实况对齐已完成、在途、失败及未发送。

**边界**　不新增账本，不以单线结果核销多片验收。

**通过条件**　第 6 项前停发，共 12 项。3 完成、1 在途、1 失败、7 未投递。缺证在途改未知，恢复不得重发已完成项。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-stop-and-reconcile.mjs`
- 新增 `evaluation/fixtures/stop-and-reconcile.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-stop-and-reconcile.mjs --selftest
```

**本人验收**　对照停止、取消和恢复，检查前 5 项单独回读，后 7 项写入数为 0。

**停止与回退**　失证保留未知，拒绝自动续动，回到既有对账。

<a id="ben-10-05"></a>

### BEN-10-05　槽位和双时钟限流边界复算

`BEN → BEN-EVAL → BEN-10 → BEN-10-05` · 验证 · 联合依赖第 16 层

**工作项**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L2-A4-03](../l1-l2-lifecycle-coverage.md#l2-a4-03)

**前置**　[BEN-10-03](#ben-10-03)

**本卡交付**　复用单线账本样例，分别检查 499、500、501 个槽位与两种计时模式的到期边界。

**边界**　只复算记录，不改节流算法或延长排队。

**通过条件**　到期前、正好、超过分别对照新旧限流。一次状态刷新不能消除未知或静默重发。

**候选 ExactWriteSet**　2 个整文件

- 修改 `scripts/verify-stop-and-reconcile.mjs`　由 [BEN-10-03](#ben-10-03) 先创建
- 修改 `evaluation/fixtures/stop-and-reconcile.json`　由 [BEN-10-03](#ben-10-03) 先创建

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-stop-and-reconcile.mjs --selftest
```

**本人验收**　逐例查看重试时刻、槽位和实际投递计数。

**停止与回退**　失证保留未知，拒绝自动续动，回到既有对账。

## CAM-02　隔离主备存档只读清单

<a id="cam-02-01"></a>

### CAM-02-01　隔离主备存档只读清单

`CAM → CAM-FIDELITY → CAM-02 → CAM-02-01` · 实现 · 联合依赖第 3 层

**工作项**　[L1-09-01](../l1-l2-lifecycle-coverage.md#l1-09-01)、[L2-J3-03](../l1-l2-lifecycle-coverage.md#l2-j3-03)

**前置**　[BRG-09-01](#brg-09-01)、[OBS-06-01](#obs-06-01)、[CAM-01-03](../../dispatch/CAM.json)

**本卡交付**　复用 list_saves 与扇区冲突保护，仅读白名单元数据与脱敏标识。不保存、不加载。

**边界**　只列授权隔离副本的可见元数据。保存、切区、加载与恢复另卡处理。

**通过条件**　主档、备份、缺档、损坏、同名异区、受限均可区分，加载和写入为零。

**对照**　准备两个同名但扇区不同的副本和一份坏档，列表须区分三者。对照前后目录与游戏世界不变。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SaveInventory.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SaveInventorySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SaveInventorySelfCheck
```

**本人验收**　本人对照隔离副本，确认不强载、不重置、不返回私人路径。

**停止与回退**　身份不明停止比对，原副本不变。

## PWR-03　逐网供电与恢复读数

<a id="pwr-03-01"></a>

### PWR-03-01　逐网供电与恢复读数

`PWR → PWR-GRAPH → PWR-03 → PWR-03-01` · 实现 · 联合依赖第 3 层

**工作项**　[L1-03-05](../l1-l2-lifecycle-coverage.md#l1-03-05)、[L2-C1-02](../l1-l2-lifecycle-coverage.md#l2-c1-02)、[L2-C3-03](../l1-l2-lifecycle-coverage.md#l2-c3-03)

**前置**　[PWR-01-01](../../dispatch/PWR.json)、[PWR-01-02](../../dispatch/PWR.json)、[PWR-02-01](../../dispatch/PWR.json)、[OBS-06-01](#obs-06-01)

**本卡交付**　复用逐网拆解，按网与采样时刻区分功率、储能与供给资格。不建立另一套电力规划器。

**边界**　只按电网记录时窗。断电后的工厂动作和电源布局不在本卡。

**通过条件**　两独立网、一侧缺电、合网、拆网、蓄电耗尽及恢复。全局正值不可证明断网有效。

**对照**　A 网余电与 B 网断电同时发生，B 网应独立判欠供。储能未耗尽和已耗尽分列。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/PowerNetworkInspector.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PowerWindowEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PowerWindowEvidenceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PowerWindowEvidenceSelfCheck
```

**本人验收**　本人对照同一硅线断网前后与实际复产，记录缺测，不能补写历史跳过项。

**停止与回退**　退回单网原始数据，拓扑变动后拒绝旧供电证明。

## BRG-10　授权视野与快照拒绝、按实际依赖重验局部变化

<a id="brg-10-01"></a>

### BRG-10-01　工业快照先核当前观察范围

`BRG → BRG-SESSION → BRG-10 → BRG-10-01` · 实现 · 联合依赖第 6 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)

**前置**　[BRG-09-01](#brg-09-01)、[OBS-06-01](#obs-06-01)、[BRG-02-01](../../dispatch/BRG.json)、[BRG-04-01](../../dispatch/BRG.json)、[BRG-07-01](../../dispatch/BRG.json)、[BEN-10-04](#ben-10-04)

**本卡交付**　用原生主体、边界、逐格当前视野校验工业区。任何依赖格不能证明可见，就在读出事实前拒绝整请求。

**边界**　不处理采矿分页，不生成部分遮罩，不扩大视野或扫描上限。

**通过条件**　扫描上限 N 的前一格、等值与后一格。静态雾、动态雾、失视和未同步必须拒绝。只改隐藏建筑或矿物不改变公开错误。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PlanningVisibility.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PlanningVisibilitySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PlanningVisibilitySelfCheck
```

**本人验收**　在可信主机与客户端比对无雾完整正例、隐藏区差分和无头缺主体拒绝。

**停止与回退**　关停不能证明可见的路径并返回原因。保留旧版可读场景，不把失视填为零。

<a id="brg-10-03"></a>

### BRG-10-03　采矿快照逐页重验可见资格

`BRG → BRG-SESSION → BRG-10 → BRG-10-03` · 实现 · 联合依赖第 7 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-B1-01](../l1-l2-lifecycle-coverage.md#l2-b1-01)

**前置**　[BRG-10-01](#brg-10-01)

**本卡交付**　复用工业视野校验，应用至采矿区域、联矿分页及依赖周界。

**边界**　仅处理采矿快照，不能改变矿格归属与现有预检门槛。

**通过条件**　新页同主体同帧通过。换队后旧页、失视、跨局续页、隐区仅桥位变化均无事实载荷，坐标或计数不可泄漏。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningVisibility.java`　由 [BRG-10-01](#brg-10-01) 先创建
- 修改 `bridge-mod/src/test/java/mindustrymcp/PlanningVisibilitySelfCheck.java`　由 [BRG-10-01](#brg-10-01) 先创建

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PlanningVisibilitySelfCheck
```

**本人验收**　切换观察队并重用旧页游标，核对失效与一次全新成功读取。

**停止与回退**　关停不能证明可见的路径并返回原因。保留旧版可读场景，不把失视填为零。

<a id="brg-10-02"></a>

### BRG-10-02　按实际依赖重验局部变化

`BRG → BRG-SESSION → BRG-10 → BRG-10-02` · 实现 · 联合依赖第 8 层

**工作项**　[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L2-A3-03](../l1-l2-lifecycle-coverage.md#l2-a3-03)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[BRG-10-03](#brg-10-03)、[BRG-09-04](#brg-09-04)、[BRG-05-01](../../dispatch/BRG.json)

**本卡交付**　用局部足迹、实体、朝向、配置、预算、规则和授权判定过期。不削弱已签冻结复采。

**边界**　只核缓存及候选依赖是否仍然有效。旧几何可复用也必须另查施工权限。

**通过条件**　远端无关变化可复用几何候选，原地同型重建、转向、预算不足、换队和规则变化均禁止旧授权施工。

**对照**　同一地块上同型替换与远处无关变化作一对，只允许后者复用几何，预算改变不得沿用施工授权。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PlanningDependencies.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PlanningDependenciesSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PlanningDependenciesSelfCheck
```

**本人验收**　本人比同一局和同图重开，观察新鲜度、复核时刻与拒绝理由。

**停止与回退**　证据不足使相关候选失效，重新采集再确认。

## BRG-13　X 启动与会话边界

<a id="brg-13-01"></a>

### BRG-13-01　X 启动与会话边界

`BRG → BRG-SESSION → BRG-13 → BRG-13-01` · 实现 · 联合依赖第 6 层

**工作项**　[L1-02-01](../l1-l2-lifecycle-coverage.md#l1-02-01)、[L1-02-06](../l1-l2-lifecycle-coverage.md#l1-02-06)

**前置**　[BRG-09-03](#brg-09-03)、[LIC-02-01](#lic-02-01)、[BEN-10-01](#ben-10-01)、[OBS-01-02](../../dispatch/OBS.json)

**本卡交付**　沿用本机玩家与事件读取，核对 X B518 实际加载、输入、事件和结构化能力，增强客户端不扩大视野。

**边界**　只核 X 的装载与会话事件，不能扩大可视范围，不接入生产配方。

**通过条件**　V0 与 X 固定同图，连续重连 3 次，零旧消息、零重复通知。增强未加载仍可用原版。

**对照**　固定玩家与房间，连续三次断开重连。每次只收一条本局事件，关闭增强仍可使用原版。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ClientPlayerHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LoaderReadiness.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LoaderReadinessSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LoaderReadinessSelfCheck
```

**本人验收**　本人比 V0、X、D31/D33 同条件事件，主体和版本错配不能宣称支持。

**停止与回退**　隔离失效能力，保留原版，不改玩家配置。

## KNW-04　分版确认 TMI 原始读取、身份、条件与原始栈一致

<a id="knw-04-01"></a>

### KNW-04-01　核实 TMI 3.3 的原始周期与来源

`KNW → KNW-TMI → KNW-04 → KNW-04-01` · 实现 · 联合依赖第 6 层

**工作项**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L2-A2-01](../l1-l2-lifecycle-coverage.md#l2-a2-01)、[L2-A2-03](../l1-l2-lifecycle-coverage.md#l2-a2-03)

**前置**　[LIC-02-01](#lic-02-01)、[BRG-09-03](#brg-09-03)、[KNW-02-02](../../dispatch/KNW.json)、[KNW-02-03](../../dispatch/KNW.json)、[KNW-03-01](../../dispatch/KNW.json)、[BEN-10-01](#ben-10-01)、[BEN-10-04](#ben-10-04)

**适用条件**　缺 3.3 构件或用途许可时，只做离线反例，现场标阻塞。

**本卡交付**　仅对准入后的 3.3 保留真实原始读取、周期、单位、星球、实载指纹及回退原因。

**边界**　不从静态工艺图填数，不借原版回退声称 TMI 就绪。无头只读原版。

**通过条件**　V0、T33、D33 各 18 例。每个可用 3.3 组合要有真实读取及原生可比对照。空图和异常回退不得计成功。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/TmiKnowledgeProvider.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.knowledge.TmiKnowledgeProviderSelfCheck
```

**本人验收**　逐个检查煤、石墨的原始读取，切换星球和异常空图。

**停止与回退**　关掉该版本适配，保留诚实原版回退。

<a id="knw-04-03"></a>

### KNW-04-03　单独验证 TMI 3.1a 读取及错版拒绝

`KNW → KNW-TMI → KNW-04 → KNW-04-03` · 实现 · 联合依赖第 7 层

**工作项**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L2-A2-01](../l1-l2-lifecycle-coverage.md#l2-a2-01)、[L2-A2-03](../l1-l2-lifecycle-coverage.md#l2-a2-03)

**前置**　[KNW-04-01](#knw-04-01)

**适用条件**　3.1a 准入独立判定，上游代码已合并不表示具备其现场条件。

**本卡交付**　仅在批准的 3.1a 组合识别该版本的签名、原始值和降级原因。保留 3.3 的既有读面。

**边界**　不把 3.3 的接口或许可套给旧版。不得以安装状态作为读取证据。

**通过条件**　T31、D31 各 18 例。真实原始读取与原生对照各至少一个。错版仅降级，3.3 的既有样例不退化。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/TmiKnowledgeProvider.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.knowledge.TmiKnowledgeProviderSelfCheck
```

**本人验收**　逐版本换构件，对比来源、单位及回退，复查一条 3.3 旧样例。

**停止与回退**　关掉该版本适配，保留诚实原版回退。

<a id="knw-04-04"></a>

### KNW-04-04　复核五种环境的配方读取证据

`KNW → KNW-TMI → KNW-04 → KNW-04-04` · 验证 · 联合依赖第 8 层

**工作项**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L2-A2-03](../l1-l2-lifecycle-coverage.md#l2-a2-03)

**前置**　[KNW-04-03](#knw-04-03)

**适用条件**　本卡新增只读 --selftest 样例入口。真实验证另在明确许可的隔离组合执行。

**本卡交付**　沿用知识校验脚本逐版接收获准隔离实例的响应，校验场景和来源，不增加知识入口。

**边界**　仅比对原始层，不确认概率与求解可用性。

**通过条件**　V0/T31/T33/D31/D33 各 18，共 90。将一组合错标为相邻版本，或把回退当实读，均须拒绝。

**候选 ExactWriteSet**　1 个整文件

- 修改 `scripts/verify-knowledge-contract.mjs`

**拟验证命令**　按单卡执行

```powershell
node --check scripts/verify-knowledge-contract.mjs
node scripts/verify-knowledge-contract.mjs --selftest
```

**本人验收**　核 90 行环境和读取来源，缺组合单列，不得以其他版本补齐。

**停止与回退**　关掉该版本适配，保留诚实原版回退。

<a id="knw-04-02"></a>

### KNW-04-02　按来源与内容集区分配方身份

`KNW → KNW-TMI → KNW-04 → KNW-04-02` · 实现 · 联合依赖第 9 层

**工作项**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-A2-01](../l1-l2-lifecycle-coverage.md#l2-a2-01)

**前置**　[KNW-04-04](#knw-04-04)、[KNW-01-04](../../dispatch/KNW.json)

**本卡交付**　以版本、来源、类型、内部名和内容集为键对齐图节点，保留同名冲突及原始出处。

**边界**　不根据名称猜概率或成品类别；本卡不进行需求展开。

**通过条件**　同名异源、同一物品多个合法生产者、引用成环各一例。误合并为零，循环保留说明且遍历可终止。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/ProductionDependencyGraph.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/knowledge/RecipeIdentitySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.knowledge.RecipeIdentitySelfCheck
```

**本人验收**　切换原版和两版 TMI 的同名物料，核对节点计数、来源和环。

**停止与回退**　停用冲突项，保留原值与限制。

<a id="knw-04-05"></a>

### KNW-04-05　保留配方可选项和不确定产物

`KNW → KNW-TMI → KNW-04 → KNW-04-05` · 实现 · 联合依赖第 10 层

**工作项**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-E1-02](../l1-l2-lifecycle-coverage.md#l2-e1-02)

**前置**　[KNW-04-02](#knw-04-02)

**本卡交付**　保留原版与上游实读的适用条件、原始栈、可选输入、概率与互斥组。对缺少来源的字段保留未知。

**边界**　不反推 TMI 没有提供的条件，不把参考图片当配方表。

**通过条件**　同一配方各给必需料、可选加速、概率副产和未知消耗器。确定产量不得包含概率保底，未知字段可追溯。

**候选 ExactWriteSet**　5 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/ProductionDependencyGraph.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/VanillaKnowledgeProvider.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/knowledge/RecipeIdentitySelfCheck.java`　由 [KNW-04-02](#knw-04-02) 先创建

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.knowledge.RecipeIdentitySelfCheck
```

**本人验收**　对照原始输入输出数量和条件，删除概率来源后观察确定承诺被撤回。

**停止与回退**　停用冲突项，保留原值与限制。

## KNW-05　隔离蓝图来源只读枚举

<a id="knw-05-01"></a>

### KNW-05-01　隔离蓝图来源只读枚举

`KNW → KNW-05 → KNW-05-01` · 实现 · 联合依赖第 6 层

**工作项**　[L1-02-04](../l1-l2-lifecycle-coverage.md#l1-02-04)、[L1-02-06](../l1-l2-lifecycle-coverage.md#l1-02-06)

**前置**　[LIC-02-01](#lic-02-01)、[BRG-09-03](#brg-09-03)、[BEN-10-01](#ben-10-01)

**本卡交付**　提供独立内部只读入口，仅在获许可的隔离目录核已导入与可解码缓存副本，按真实路径限定范围，保留多来源。严禁读真实用户目录和自动联网、下载、导入。

**边界**　只枚举许可范围内的离线来源，不下载、安装、执行或解释逻辑代码。

**通过条件**　已导入、仅缓存、重复、损坏、仅远程索引。越界链接和目录联接均拒绝，网络请求、世界写和导入增量都是 0。

**对照**　同一模板从缓存与已导入清单出现两次，只计一份内容并保留两个来源。越界联接只能得到拒绝。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ContentHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TemplateInventory.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TemplateInventorySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TemplateInventorySelfCheck
```

**本人验收**　本人用授权测试模板核来源、链接、只读数量不变，缺正文只给限制，禁用越界内容。

**停止与回退**　关闭缓存路径，保留安全的已导入列表。

## CMP-10　规划端校验快照资格、阻止绕开客户端的离线求解

<a id="cmp-10-01"></a>

### CMP-10-01　工业入口拒绝缺失视野证明

`CMP → CMP-CALC → CMP-10 → CMP-10-01` · 实现 · 联合依赖第 7 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)

**前置**　[BRG-10-01](#brg-10-01)、[CMP-04-03](../../dispatch/CMP.json)、[CMP-09-01](../../dispatch/CMP.json)

**本卡交付**　对工业快照校验版本、观察者、采样世界、范围、截断和有效时刻，产出可供求解的已证范围。

**边界**　只验证工业客户端入口，不授权真实下单。

**通过条件**　工业样例 (12,6) 未证时整份依赖区不得下发候选。完整可见正例可求解，已知墙与未知要有不同拒绝原因。

**候选 ExactWriteSet**　3 个整文件

- 修改 `mcp-server/src/planning/bridgePlanningClient.ts`
- 新增 `mcp-server/src/planning/visibilityGuard.ts`
- 新增 `mcp-server/test/planningVisibility.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningVisibility.test.mjs
```

**本人验收**　运行同一格可见、未知和实墙三例，核对拒绝位置与零入队。

**停止与回退**　撤下新资格，未证明视野的输入不发可施工方案。

<a id="cmp-10-03"></a>

### CMP-10-03　单矿与联合采矿拒绝混页

`CMP → CMP-CALC → CMP-10 → CMP-10-03` · 实现 · 联合依赖第 8 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-B1-02](../l1-l2-lifecycle-coverage.md#l2-b1-02)

**前置**　[CMP-10-01](#cmp-10-01)、[BRG-10-03](#brg-10-03)

**本卡交付**　复用视野检查，按边界、观察者和帧检查单矿及联矿分页。

**边界**　仅验证采矿数据装配，不调整评分或改变原生分页。

**通过条件**　普通矿格 (11,21) 未知时不得放钻。缺页、重页、换队、跨局混拼拒绝，同局完整页正例保留。

**候选 ExactWriteSet**　4 个整文件

- 修改 `mcp-server/src/planning/jointMiningSnapshot.ts`
- 修改 `mcp-server/src/planning/miningSnapshot.ts`
- 修改 `mcp-server/src/planning/visibilityGuard.ts`　由 [CMP-10-01](#cmp-10-01) 先创建
- 修改 `mcp-server/test/planningVisibility.test.mjs`　由 [CMP-10-01](#cmp-10-01) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningVisibility.test.mjs
```

**本人验收**　在同一数据集重排页序、移除一页并改变主体，核对缺证和真实冲突分别报告。

**停止与回退**　撤下新资格，未证明视野的输入不发可施工方案。

<a id="cmp-10-02"></a>

### CMP-10-02　工业内存求解拒绝隐区依赖

`CMP → CMP-CALC → CMP-10 → CMP-10-02` · 实现 · 联合依赖第 9 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)

**前置**　[CMP-10-03](#cmp-10-03)、[CMP-06-02](../../dispatch/CMP.json)

**本卡交付**　工业评估和路线入口复用同一资格检查，区分合成回放、真实快照和缺少当前可见性的输入。

**边界**　不改采矿搜索和调用方权限。

**通过条件**　同一路线直调、离线回放与拼接旧帧逐一测试。隐藏格不可选，明示模拟仍可复算但不可执行。

**候选 ExactWriteSet**　3 个整文件

- 修改 `mcp-server/src/planning/industrialEvaluator.ts`
- 修改 `mcp-server/src/planning/industrialRoutes.ts`
- 修改 `mcp-server/test/planningVisibility.test.mjs`　由 [CMP-10-01](#cmp-10-01) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningVisibility.test.mjs
```

**本人验收**　仅修改隐藏区域内容，对比工业候选与拒绝响应，不能由差分推出隐区。

**停止与回退**　禁用缺证求解，保留旧基准独立回放。

<a id="cmp-10-04"></a>

### CMP-10-04　采矿候选生成前核验快照资格

`CMP → CMP-CALC → CMP-10 → CMP-10-04` · 实现 · 联合依赖第 10 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-B2-01](../l1-l2-lifecycle-coverage.md#l2-b2-01)

**前置**　[CMP-10-02](#cmp-10-02)

**本卡交付**　为直调求解和候选生成入口补齐同一资格检查，合成矿图仅供明示模拟。

**边界**　不改变候选评分与生产端读数。

**通过条件**　可见正例可复算。缺证明、重复页或跨局数据不能进入可执行候选池，历史输入保持模拟标记。

**候选 ExactWriteSet**　3 个整文件

- 修改 `mcp-server/src/planning/spatialCandidates.ts`
- 修改 `mcp-server/src/planning/solver.ts`
- 修改 `mcp-server/test/planningVisibility.test.mjs`　由 [CMP-10-01](#cmp-10-01) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningVisibility.test.mjs
```

**本人验收**　同例分别走 CLI 和内存入口，观察无授权候选、无实际写入。

**停止与回退**　禁用缺证求解，保留旧基准独立回放。

## LOG-04　运输端口和阻塞证据

<a id="log-04-01"></a>

### LOG-04-01　核对运输设施的接收面与方向

`LOG → LOG-DIAG → LOG-04 → LOG-04-01` · 实现 · 联合依赖第 7 层

**工作项**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L2-C2-01](../l1-l2-lifecycle-coverage.md#l2-c2-01)、[L2-B3-03](../l1-l2-lifecycle-coverage.md#l2-b3-03)

**前置**　[OBS-06-02](#obs-06-02)、[BRG-08-01](../../dispatch/BRG.json)、[BRG-07-01](../../dispatch/BRG.json)、[LOG-01-01](../../dispatch/LOG.json)、[LOG-01-02](../../dispatch/LOG.json)、[LOG-01-03](../../dispatch/LOG.json)、[LOG-02-01](../../dispatch/LOG.json)

**本卡交付**　沿用拓扑，逐端口给普通带、交叉器、分类器、桥和卸载器的接收规则及真实断点。

**边界**　只核端口合法性，不从单帧满槽判断持续堵塞。

**通过条件**　五类各测正确与反向连接。端口相邻但不接收不得判通，桥尾少落点不得凭图形连线通过。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TransportWindowEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TransportWindowEvidenceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TransportWindowEvidenceSelfCheck
```

**本人验收**　搭建五类最小回路，对比正反向和可接收侧的读取。

**停止与回退**　撤回未经证实的诊断，回显原端口与缺证原因。

<a id="log-04-02"></a>

### LOG-04-02　以连续双窗判断运输阻塞

`LOG → LOG-DIAG → LOG-04 → LOG-04-02` · 实现 · 联合依赖第 8 层

**工作项**　[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L2-C2-02](../l1-l2-lifecycle-coverage.md#l2-c2-02)、[L2-B3-03](../l1-l2-lifecycle-coverage.md#l2-b3-03)

**前置**　[LOG-04-01](#log-04-01)

**本卡交付**　按同一工作段、物料和核准容量 K 对照连续两个窗口，分开错向、瞬时满槽与持续饱和。

**边界**　不调整布局和路由，不把短脉冲当稳态。

**通过条件**　五类正常与阻塞对照。双窗各至少 600 tick，其他条件相同且满足时，540/600 可达占用门槛，539/600 不达。缺 K 记未知。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialOutletTrace.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/TransportWindowEvidence.java`　由 [LOG-04-01](#log-04-01) 先创建
- 修改 `bridge-mod/src/test/java/mindustrymcp/TransportWindowEvidenceSelfCheck.java`　由 [LOG-04-01](#log-04-01) 先创建

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TransportWindowEvidenceSelfCheck
```

**本人验收**　实建错向、满仓、脉冲与恢复，核对连续两窗的停送及终点接收。

**停止与回退**　撤回未经证实的诊断，回显原端口与缺证原因。

## ACT-06　统一原生建造成功判据、通用请求的超时与对账、规划编排按原键恢复与停发

<a id="act-06-01"></a>

### ACT-06-01　单块和批次共享落格匹配规则

`ACT → ACT-EXEC → ACT-06 → ACT-06-01` · 实现 · 联合依赖第 9 层

**工作项**　[L1-01-04](../l1-l2-lifecycle-coverage.md#l1-01-04)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[BRG-10-02](#brg-10-02)、[ACT-03-01](../../dispatch/ACT.json)、[CMP-01-03](../../dispatch/CMP.json)、[BEN-10-01](#ben-10-01)、[CAM-02-01](#cam-02-01)

**本卡交付**　统一单块及批次的队伍、真实锚点、方向、设施编号和实体归属。区分已有、入队、在建与实地核验。

**边界**　不处理蓝图汇总和远端独立配置，不抵扣后续联机用例。

**通过条件**　V0、D31、D33 各做 16+8 组配置 × 3 轮，共 216 次。方向、队伍、锚点、配置、同型替换误过均为零。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/BuildMatch.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/BuildMatchSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.BuildMatchSelfCheck
```

**本人验收**　按原配置矩阵实际放置分类器、桥及传送带，逐实体对照回执，核无建造能力与限流尾项。

**停止与回退**　不确定只回未证实，保留现场，不拆玩家建筑。

<a id="act-06-04"></a>

### ACT-06-04　蓝图按真实成员核验建造成果

`ACT → ACT-EXEC → ACT-06 → ACT-06-04` · 实现 · 联合依赖第 10 层

**工作项**　[L1-01-04](../l1-l2-lifecycle-coverage.md#l1-01-04)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[ACT-06-01](#act-06-01)

**本卡交付**　复用单块匹配，映射蓝图成员与实际入队、在建、完工、失效，按输入顺序返回未决原因。

**边界**　不改蓝图解码或真实施工权限。蓝图实发另经授权。

**通过条件**　三成员中一处已有、一处入队、一处位置冲突，完成数不得由 placedCount 复制。完工后被毁必须保留前后状态。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/BuildMatch.java`　由 [ACT-06-01](#act-06-01) 先创建
- 修改 `bridge-mod/src/test/java/mindustrymcp/BuildMatchSelfCheck.java`　由 [ACT-06-01](#act-06-01) 先创建

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.BuildMatchSelfCheck
```

**本人验收**　在隔离小图比对局部占用、错锚和整图落格，记录实际目标与本次操作归属。

**停止与回退**　不确定只回未证实，保留现场，不拆玩家建筑。

<a id="act-06-05"></a>

### ACT-06-05　联机配置回读与操作归属

`ACT → ACT-EXEC → ACT-06 → ACT-06-05` · 实现 · 联合依赖第 11 层

**工作项**　[L1-04-06](../l1-l2-lifecycle-coverage.md#l1-04-06)、[L1-01-04](../l1-l2-lifecycle-coverage.md#l1-01-04)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[ACT-06-04](#act-06-04)

**本卡交付**　分开检查目标匹配、本次请求和实际配置生效。保留队友修改和服务端拒绝，迟到结果只回原请求。

**边界**　不增加联机控制范围，不沿用旧局凭据。

**通过条件**　队友先建、改配置、占地、抢料、服务器拒绝、断线后完成六例。再测配置正确、错误、迟到和无回读。误判归属及重发均为零。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/BuildMatch.java`　由 [ACT-06-01](#act-06-01) 先创建
- 修改 `bridge-mod/src/test/java/mindustrymcp/BuildMatchSelfCheck.java`　由 [ACT-06-01](#act-06-01) 先创建

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.BuildMatchSelfCheck
```

**本人验收**　双端查看同一目标的原始请求与最终配置，断线后只读重查，独立于 216 次基线。

**停止与回退**　不确定只回未证实，保留现场，不拆玩家建筑。

<a id="act-06-02"></a>

### ACT-06-02　在原生投递点区分取消和结果未确认

`ACT → ACT-EXEC → ACT-06 → ACT-06-02` · 实现 · 联合依赖第 12 层

**工作项**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[ACT-06-05](#act-06-05)、[BRG-01-03](../../dispatch/BRG.json)、[ACT-03-02](../../dispatch/ACT.json)

**本卡交付**　在主线程入口核查操作键、实例、开始点和内容。明确区分执行前取消与执行后未确认。

**边界**　只处理执行边界，不在客户端重发。

**通过条件**　入队前中断为零副作用。已经开始的迟到结果不能撤销已发生的写入。并发同键只允许一次，同键异文拒绝。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/OperationReconcileSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.OperationReconcileSelfCheck
```

**本人验收**　隔离注入响应丢失，核对原生开始计数及扣费、入队和配置各自的增量。

**停止与回退**　遇未知停发，保留旧请求供查证。禁止用新键补发。

<a id="act-06-06"></a>

### ACT-06-06　按原操作键对账未确认动作

`ACT → ACT-EXEC → ACT-06 → ACT-06-06` · 实现 · 联合依赖第 13 层

**工作项**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[ACT-06-02](#act-06-02)

**本卡交付**　保留首次请求稳定键及内容关联，即使首包丢失、缺操作 UUID 仍能只读查询。

**边界**　不引入持久化新账本和重放队列，不给新局迁移老请求。

**通过条件**　尚未开始、刚入队和已完工三个时点各断响应。并发、重启、迟到、内容冲突，重复副作用均为零，重启失证为未知。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/OperationReconcileSelfCheck.java`　由 [ACT-06-02](#act-06-02) 先创建

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.OperationReconcileSelfCheck
```

**本人验收**　逐次对比键、原请求、目标和计数。失去证明时检查不会自动补发。

**停止与回退**　遇未知停发，保留旧请求供查证。禁止用新键补发。

<a id="act-06-07"></a>

### ACT-06-07　客户端按原请求键只读查询超时结果

`ACT → ACT-EXEC → ACT-06 → ACT-06-07` · 实现 · 联合依赖第 14 层

**工作项**　[L1-01-05](../l1-l2-lifecycle-coverage.md#l1-01-05)、[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)

**前置**　[ACT-06-06](#act-06-06)

**本卡交付**　消费原生对账结果，保留已取消、未确认、可查询及无法判定的差异。

**边界**　不改变公开 MCP 工具或写入授权，不吞掉限流原因。

**通过条件**　取消前、响应丢失后、重启后分别模拟。业务写只发一次，后续只读查询原键，缺键或内容不符不得重试。

**候选 ExactWriteSet**　2 个整文件

- 修改 `mcp-server/src/bridgeClient.ts`
- 修改 `mcp-server/test/bridgeClient.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/bridgeClient.test.mjs
```

**本人验收**　用假传输记录一次写和后续只读调用；在获准隔离环境独立核实真实计数。

**停止与回退**　遇未知停发，保留旧请求供查证。禁止用新键补发。

<a id="act-06-03"></a>

### ACT-06-03　分开工程目标、操作归属与终点实收

`ACT → ACT-EXEC → ACT-06 → ACT-06-03` · 实现 · 联合依赖第 17 层

**工作项**　[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)、[L1-04-06](../l1-l2-lifecycle-coverage.md#l1-04-06)

**前置**　[ACT-06-07](#act-06-07)、[BEN-10-05](#ben-10-05)、[CMP-10-04](#cmp-10-04)、[BEN-13-03](#ben-13-03)

**本卡交付**　在内部消费原生同一套凭据，按世界、原键、实体和接收窗口核对状态，逐层列出缺失。

**边界**　不改原生账本，不新增对外写入或放宽既有四线判定。

**通过条件**　队友先建或同型替换不能归为本人完成。连通、估算或正产速均不可代替原始终点、来源和同窗交付。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/executionReceipt.ts`
- 新增 `mcp-server/test/requestReconciliation.test.mjs`
- 新增 `evaluation/fixtures/reconciliation-evidence.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/requestReconciliation.test.mjs
```

**本人验收**　实查已完成、目标相同但归属不明、实际到核三案，交付证据不足不得放行依赖步骤。

**停止与回退**　停发后续，保留已发核对入口，不自动续建。

<a id="act-06-08"></a>

### ACT-06-08　按原键恢复工程并在失证时停止投递

`ACT → ACT-EXEC → ACT-06 → ACT-06-08` · 实现 · 联合依赖第 18 层

**工作项**　[L2-A4-02](../l1-l2-lifecycle-coverage.md#l2-a4-02)、[L2-J3-03](../l1-l2-lifecycle-coverage.md#l2-j3-03)、[L1-04-06](../l1-l2-lifecycle-coverage.md#l1-04-06)

**前置**　[ACT-06-03](#act-06-03)

**本卡交付**　对跨层恢复路径先只读查原键。根据世界、接管、限流及在途状态决定停止或要求重新授权。

**边界**　不创建第二套账本，不在恢复动作中重新授权。

**通过条件**　丢包、切图、迟到与人工接管不得解锁下一步。旧授权实发 0，已完成项重发 0，缺实况始终待核。

**候选 ExactWriteSet**　4 个整文件

- 修改 `mcp-server/src/planning/executionReceipt.ts`　由 [ACT-06-03](#act-06-03) 先创建
- 新增 `mcp-server/src/planning/requestReconciliation.ts`
- 修改 `mcp-server/test/requestReconciliation.test.mjs`　由 [ACT-06-03](#act-06-03) 先创建
- 修改 `evaluation/fixtures/reconciliation-evidence.json`　由 [ACT-06-03](#act-06-03) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/requestReconciliation.test.mjs
```

**本人验收**　分别跑挂起恢复与进程恢复，检查首个世界操作只读，人工接管在途保留，核查真实投递计数。

**停止与回退**　停发后续，保留已发核对入口，不自动续建。

## BRG-11　联合冻结补全核心池周界

<a id="brg-11-01"></a>

### BRG-11-01　联合冻结补全核心池周界

`BRG → BRG-SESSION → BRG-11 → BRG-11-01` · 实现 · 联合依赖第 9 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-03](../l1-l2-lifecycle-coverage.md#l1-03-03)、[L2-B1-02](../l1-l2-lifecycle-coverage.md#l2-b1-02)、[L2-B1-03](../l1-l2-lifecycle-coverage.md#l2-b1-03)

**前置**　[BRG-07-01](../../dispatch/BRG.json)、[BRG-10-02](#brg-10-02)

**适用条件**　先核 BRG-07-01 的真实周界与旧流。已满足时撤销本提案，记录复用及受影响依赖。

**本卡交付**　仅在既有 BRG-07-01 交接仍缺原生事实时提审。核每成员完整周界、可接入点与方向、缓存、外部干预及失效。不自授运力 K。

**边界**　只补核心池外圈可接触的事实，不授予吞吐常数。正式前置覆盖即取消并重接依赖。

**通过条件**　共享仓足迹在框内但外圈缺一格、空带后接入、隐藏口、同格换仓，均不得默认为零旧流。封闭可见正例逐物理口去重。

**对照**　仓库主体在框内、外圈少一格和实际完整的同一座仓库分别测，未知不得计为无旧流。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/CorePerimeterEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/CorePerimeterEvidenceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.CorePerimeterEvidenceSelfCheck
```

**本人验收**　本人在隔离同图变更外圈一路，观察快照失效、原因和重验，预检不入队。

**停止与回退**　未覆盖的口或池保持 UNKNOWN。既有卡已供足则撤销本提案。

## BRG-12　按格声明壁矿、沙与喷口

<a id="brg-12-01"></a>

### BRG-12-01　分开地表矿、壁矿与沙的逐格证据

`BRG → BRG-SESSION → BRG-12 → BRG-12-01` · 实现 · 联合依赖第 11 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-D1-01](../l1-l2-lifecycle-coverage.md#l2-d1-01)

**前置**　[BRG-10-02](#brg-10-02)、[KNW-04-05](#knw-04-05)

**本卡交付**　在同一可信范围内分别读取地表、首面墙体和沙地属性，保留多层同物和原生来源。

**边界**　不推算矿机射程、初始成本或供能。

**通过条件**　地面与墙体同物不可合并两层。地表无掉落且墙面有矿时必须仍可见壁矿，已知无与未测不同。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TerrainEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TerrainEvidenceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TerrainEvidenceSelfCheck
```

**本人验收**　同图转向、换墙后比对来源层与失效，新旧格不能混读。

**停止与回退**　退回已证地表读数。依赖壁矿或喷口的规划暂停。

<a id="brg-12-02"></a>

### BRG-12-02　按完整占地读取喷口与可建条件

`BRG → BRG-SESSION → BRG-12 → BRG-12-02` · 实现 · 联合依赖第 12 层

**工作项**　[L1-01-02](../l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](../l1-l2-lifecycle-coverage.md#l1-01-03)、[L2-D3-01](../l1-l2-lifecycle-coverage.md#l2-d3-01)

**前置**　[BRG-12-01](#brg-12-01)

**本卡交付**　复用坐标资格，冻结九格实际属性、互斥占用与原生可建性。

**边界**　仅提供事实，不规划喷口共享、气体或电网。

**通过条件**　九格完整、部分覆盖、九格为零、少一格分别报告。少一格不得按零补齐，也不能从配方推定可建。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/TerrainEvidence.java`　由 [BRG-12-01](#brg-12-01) 先创建
- 修改 `bridge-mod/src/test/java/mindustrymcp/TerrainEvidenceSelfCheck.java`　由 [BRG-12-01](#brg-12-01) 先创建

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TerrainEvidenceSelfCheck
```

**本人验收**　在同一位置遮挡或移除一格后重采，验证旧证据失效。

**停止与回退**　退回已证地表读数。依赖壁矿或喷口的规划暂停。

## CMP-12　从真实提供器投影到需求、先自举再定额供厂

<a id="cmp-12-01"></a>

### CMP-12-01　投影时保留配方来源和速率单位

`CMP → CMP-CALC → CMP-12 → CMP-12-01` · 实现 · 联合依赖第 11 层

**工作项**　[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-A2-03](../l1-l2-lifecycle-coverage.md#l2-a2-03)、[L2-E1-02](../l1-l2-lifecycle-coverage.md#l2-e1-02)

**前置**　[KNW-04-05](#knw-04-05)、[CMP-04-02](../../dispatch/CMP.json)

**本卡交付**　从实际原版和两版 TMI 响应生成有来源的配方投影。区分 tick、周期、每秒以及采集边。

**边界**　不分配机器，不把概率产出充作确定值。

**通过条件**　0.05 件/tick × 120 tick 应为 6 件/周期。时间基准为 60 tick/秒时等于 3 件/秒。外层来源冲突、错量纲均拒绝。

**候选 ExactWriteSet**　2 个整文件

- 修改 `mcp-server/src/planning/knowledgeProjection.ts`
- 修改 `mcp-server/test/knowledgeProjection.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/knowledgeProjection.test.mjs
```

**本人验收**　逐版本检查真实响应的一条输入和输出，删单位后必须留下未决原因。

**停止与回退**　回到已证原版路径，未知来源禁止自动配比。

<a id="cmp-12-03"></a>

### CMP-12-03　同源多目标需求防止重复承诺

`CMP → CMP-CALC → CMP-12 → CMP-12-03` · 实现 · 联合依赖第 12 层

**工作项**　[L1-02-03](../l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-A2-03](../l1-l2-lifecycle-coverage.md#l2-a2-03)、[L2-E1-01](../l1-l2-lifecycle-coverage.md#l2-e1-01)、[L2-E1-02](../l1-l2-lifecycle-coverage.md#l2-e1-02)

**前置**　[CMP-12-01](#cmp-12-01)

**本卡交付**　只用通过校验的配方投影展开多目标需求，将建材、原料、共享煤和已占资源分账。保留四线原版约束。

**边界**　不做空间布局与启动顺序，不改对外工具结构。

**通过条件**　同版合法多生产者可选。未选中旁支混源也要阻断确定承诺。两厂同笔煤不能各算全额，四线拒绝 TMI。

**候选 ExactWriteSet**　3 个整文件

- 修改 `mcp-server/src/cmp/productionDemand.ts`
- 修改 `mcp-server/src/planning/industrialDemand.ts`
- 修改 `mcp-server/test/productionDemand.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/productionDemand.test.mjs
```

**本人验收**　用同一份煤输入分别打开单目标与双厂，核对合计消耗和不足量。

**停止与回退**　回到已证原版路径，未知来源禁止自动配比。

<a id="cmp-12-02"></a>

### CMP-12-02　按初始材料生成蓝星自举顺序

`CMP → CMP-CALC → CMP-12 → CMP-12-02` · 实现 · 联合依赖第 14 层

**工作项**　[L2-C1-01](../l1-l2-lifecycle-coverage.md#l2-c1-01)、[L2-C1-03](../l1-l2-lifecycle-coverage.md#l2-c1-03)、[L2-E1-03](../l1-l2-lifecycle-coverage.md#l2-e1-03)

**前置**　[CMP-12-03](#cmp-12-03)、[CMP-11-03](#cmp-11-03)、[OBS-06-03](#obs-06-03)、[LOG-04-02](#log-04-02)、[CMP-05-03](../../dispatch/CMP.json)

**适用条件**　本卡只实现蓝星自举样例，dependsOn 中供厂与物流前置按该范围保留。扩展 E1 时以已验 C1 或 D2 任选适用工况，不把两星同时完成列作通用条件。若改走红星，在该批提审前重新选择最小前置，不自动跨用蓝星读数。

**本卡交付**　分期核算临建与正式建材，以当前真实到货解锁下一阶段，保留守备储备。

**边界**　保留原版四线对照，不扩展到红星，不替代配方图。

**通过条件**　零石墨能用合法的铜铅线起步。依赖自产材料的循环、缺初始资源、预支未来库存均应拒绝。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/bootstrapPlan.ts`
- 修改 `mcp-server/src/planning/industrialSolver.ts`
- 新增 `mcp-server/test/bootstrapPlan.test.mjs`
- 新增 `evaluation/fixtures/factory-startup.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/bootstrapPlan.test.mjs
```

**本人验收**　按铜铅、石墨、硅顺序逐阶段核对开工前余额、首件和到库。

**停止与回退**　到货未证实即停在当前阶段，后续不下发。

<a id="cmp-12-04"></a>

### CMP-12-04　核对蓝星煤电与供厂的各自到货

`CMP → CMP-CALC → CMP-12 → CMP-12-04` · 实现 · 联合依赖第 15 层

**工作项**　[L2-C1-02](../l1-l2-lifecycle-coverage.md#l2-c1-02)、[L2-C1-03](../l1-l2-lifecycle-coverage.md#l2-c1-03)、[L2-E1-01](../l1-l2-lifecycle-coverage.md#l2-e1-01)

**前置**　[CMP-12-02](#cmp-12-02)

**适用条件**　本卡只实现蓝星自举样例，dependsOn 中供厂与物流前置按该范围保留。扩展 E1 时以已验 C1 或 D2 任选适用工况，不把两星同时完成列作通用条件。若改走红星，在该批提审前重新选择最小前置，不自动跨用蓝星读数。

**本卡交付**　以自举阶段和现场供给为输入，逐路核煤电、炉煤、沙与稳态供给。

**边界**　只验蓝星样例。E1 泛化时选已验 C1 或 D2，不将双星设为共同前置。

**通过条件**　同一份煤不能同时承诺给发电与冶炼。缺煤、无电或运量不足逐项拒绝，恢复后重新验证。

**候选 ExactWriteSet**　5 个整文件

- 修改 `mcp-server/src/planning/bootstrapPlan.ts`　由 [CMP-12-02](#cmp-12-02) 先创建
- 修改 `mcp-server/src/planning/industrialSolver.ts`
- 修改 `mcp-server/src/planning/industrialPower.ts`
- 修改 `mcp-server/test/bootstrapPlan.test.mjs`　由 [CMP-12-02](#cmp-12-02) 先创建
- 修改 `evaluation/fixtures/factory-startup.json`　由 [CMP-12-02](#cmp-12-02) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/bootstrapPlan.test.mjs
```

**本人验收**　两厂逐段查输入、持续生产和入核，断电、恢复并复核两类煤的用途。

**停止与回退**　到货未证实即停在当前阶段，后续不下发。

## CMP-13　逐物理口与共享池运力验证

<a id="cmp-13-01"></a>

### CMP-13-01　校验逐物理口的运力证明

`CMP → CMP-CALC → CMP-13 → CMP-13-01` · 实现 · 联合依赖第 9 层

**工作项**　[L2-B1-03](../l1-l2-lifecycle-coverage.md#l2-b1-03)、[L2-B3-01](../l1-l2-lifecycle-coverage.md#l2-b3-01)

**前置**　[CMP-09-01](../../dispatch/CMP.json)、[BEN-08-01](../../dispatch/BEN.json)、[CMP-10-03](#cmp-10-03)

**适用条件**　先核 CMP-09-01 的逐口、共享池和旧流上界证明。覆盖则撤销，部分覆盖则缩小范围。

**本卡交付**　只核准同局同工况的端口容量证书、旧流和窗口长度，区分瞬时速率与整窗上界。

**边界**　若现有 CMP-09-01 覆盖，先复用并退回重复范围。不得注入经验常数。

**通过条件**　计划需求 D 加旧流 E 等于 K 可过，超 1 不可。缺 K 或窗短一 tick 报未知。按物料余量 100 时 99 过、100 与 101 拒。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/coreCapacityProof.ts`
- 新增 `mcp-server/test/coreCapacityProof.test.mjs`
- 新增 `evaluation/fixtures/core-capacity.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/coreCapacityProof.test.mjs
```

**本人验收**　围绕同一端口容量改变旧流，复算上界并核实同窗实收。

**停止与回退**　原卡已完整消费则撤销。若缺 BRG-11-01 的新事实，先改提案依赖再审。未证实不发施工。

<a id="cmp-13-02"></a>

### CMP-13-02　共享库存池只承诺一次总余量

`CMP → CMP-CALC → CMP-13 → CMP-13-02` · 实现 · 联合依赖第 10 层

**工作项**　[L2-B1-03](../l1-l2-lifecycle-coverage.md#l2-b1-03)、[L2-B4-01](../l1-l2-lifecycle-coverage.md#l2-b4-01)、[L2-A3-03](../l1-l2-lifecycle-coverage.md#l2-a3-03)

**前置**　[CMP-13-01](#cmp-13-01)

**适用条件**　仅有未覆盖的独立缺口才保留。需补充周界时先接 BRG-11-01，已覆盖则直接使用原成果。

**本卡交付**　按共享池身份去重，将逐口上界汇入同一时窗，核隐藏外接、旧缓存和其他预订。

**边界**　先核 CMP-09-01 余量证明，不重复建账。原生不足才使用 BRG-11-01。

**通过条件**　两口分别可行但总和超池时拒绝。完整周界和独立池为正例，隐藏口或池容量缺失记未知。

**候选 ExactWriteSet**　4 个整文件

- 修改 `mcp-server/src/planning/coreCapacityProof.ts`　由 [CMP-13-01](#cmp-13-01) 先创建
- 修改 `mcp-server/src/planning/jointMiningPlan.ts`　由 [CMP-09-01](../../dispatch/CMP.json) 先创建
- 修改 `mcp-server/test/coreCapacityProof.test.mjs`　由 [CMP-13-01](#cmp-13-01) 先创建
- 修改 `evaluation/fixtures/core-capacity.json`　由 [CMP-13-01](#cmp-13-01) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/coreCapacityProof.test.mjs
```

**本人验收**　同仓双口和独立双仓对照，核单口与池级余额，以及同料不同来源的扣减。

**停止与回退**　原卡已完整消费则撤销。若缺 BRG-11-01 的新事实，先改提案依赖再审。未证实不发施工。

## CMP-16　把授权模板投影到冲突坐标

<a id="cmp-16-01"></a>

### CMP-16-01　原生预检输出蓝图旋转和配置

`CMP → CMP-CALC → CMP-16 → CMP-16-01` · 实现 · 联合依赖第 9 层

**工作项**　[L1-02-05](../l1-l2-lifecycle-coverage.md#l1-02-05)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)

**前置**　[KNW-05-01](#knw-05-01)、[BRG-10-02](#brg-10-02)、[CMP-01-03](../../dispatch/CMP.json)

**本卡交付**　在隔离授权模板中复用现有预检，按原始锚点给出多格坐标、方向、桥链接、分类器配置和电力节点。

**边界**　只计算原生投影，不执行逻辑或放置蓝图。

**通过条件**　至少 4 张模板 × 4 向，逐格核对并四转还原。未知逻辑配置列出限制，模板原件和世界均不变。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BlueprintPreflight.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TemplateProjection.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TemplateProjectionSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TemplateProjectionSelfCheck
```

**本人验收**　逐方向对照模板和原生预检，复查四转后的锚点与链接。

**停止与回退**　只列可解释结构，不返回自动施工资格。

<a id="cmp-16-02"></a>

### CMP-16-02　规划端定位蓝图占地冲突

`CMP → CMP-CALC → CMP-16 → CMP-16-02` · 实现 · 联合依赖第 10 层

**工作项**　[L1-02-05](../l1-l2-lifecycle-coverage.md#l1-02-05)、[L2-A3-01](../l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-A4-01](../l1-l2-lifecycle-coverage.md#l2-a4-01)

**前置**　[CMP-16-01](#cmp-16-01)

**本卡交付**　读取原生投影，映射相对坐标与世界格，区分既有占用、未知地形和配置缺失。

**边界**　不恢复未知配置，不发出建造请求。

**通过条件**　同一模板在一个冲突格被占和清空时得到相反结果，缺依赖不得变成可施工。保留 4×4 对照。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/templateProjection.ts`
- 新增 `mcp-server/test/templateProjection.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/templateProjection.test.mjs
```

**本人验收**　查看四向矢量和原始冲突格，确认世界写入为零。

**停止与回退**　只列可解释结构，不返回自动施工资格。

## CMP-14　补钻与出货路线交叉试排、同料分流与供厂隔离

<a id="cmp-14-01"></a>

### CMP-14-01　逐个补钻候选重算合法接触与成本

`CMP → CMP-ROUTE → CMP-14 → CMP-14-01` · 实现 · 联合依赖第 11 层

**工作项**　[L2-B2-01](../l1-l2-lifecycle-coverage.md#l2-b2-01)、[L2-B2-02](../l1-l2-lifecycle-coverage.md#l2-b2-02)、[L2-B2-03](../l1-l2-lifecycle-coverage.md#l2-b2-03)

**前置**　[CMP-06-02](../../dispatch/CMP.json)、[CMP-09-01](../../dispatch/CMP.json)、[CMP-07-01](../../dispatch/CMP.json)、[CMP-10-04](#cmp-10-04)

**适用条件**　仅在现有多片与补钻实测留下布局缺口时提审，先保留原策略对照组。

**本卡交付**　在原有补钻候选中保留多接触来源，按实际可达性、占用和成本作独立增线对照。

**边界**　仅保留单独路线基线，不在此时合流。若当前 CMP-06-02 已覆盖则复用。

**通过条件**　对照可穷举小图、双叶矿和窄口，不漏合法接触。去重保留策略来源，删冗余不可断线或降低交付量。

**候选 ExactWriteSet**　4 个整文件

- 修改 `mcp-server/src/planning/miningExpansion.ts`　由 [CMP-06-02](../../dispatch/CMP.json) 先创建
- 新增 `mcp-server/src/planning/capacityAwareMining.ts`
- 修改 `mcp-server/test/miningExpansion.test.mjs`　由 [CMP-06-02](../../dispatch/CMP.json) 先创建
- 新增 `mcp-server/test/capacityAwareMining.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/miningExpansion.test.mjs mcp-server/test/capacityAwareMining.test.mjs
```

**本人验收**　同矿同预算查看每个补钻的候选、代价和真实落格。

**停止与回退**　还原经签的独立增线基准。未签增量不改变旧默认。

<a id="cmp-14-03"></a>

### CMP-14-03　补钻出货与既有路线交叉试排

`CMP → CMP-ROUTE → CMP-14 → CMP-14-03` · 实现 · 联合依赖第 12 层

**工作项**　[L2-B2-01](../l1-l2-lifecycle-coverage.md#l2-b2-01)、[L2-B2-02](../l1-l2-lifecycle-coverage.md#l2-b2-02)、[L2-B1-03](../l1-l2-lifecycle-coverage.md#l2-b1-03)

**前置**　[CMP-14-01](#cmp-14-01)

**适用条件**　前置补钻和运力证明经实测仍有缺口才保留。需要独立运力补差时先接 CMP-13-02。

**本卡交付**　在独立对照之上比较改线与同料合流，依赖逐段容量和共用出口。

**边界**　不替换原独立增线基准，不允许异料混厂。

**通过条件**　两路各 4、独立各容 5 送达 8，共段容 5 至多送达 5。未知容量不推荐，窄口和桥阵分别留例。

**候选 ExactWriteSet**　4 个整文件

- 修改 `mcp-server/src/planning/miningExpansion.ts`　由 [CMP-06-02](../../dispatch/CMP.json) 先创建
- 修改 `mcp-server/src/planning/capacityAwareMining.ts`　由 [CMP-14-01](#cmp-14-01) 先创建
- 修改 `mcp-server/src/planning/industrialRoutes.ts`
- 修改 `mcp-server/test/miningExpansion.test.mjs`　由 [CMP-06-02](../../dispatch/CMP.json) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/miningExpansion.test.mjs
```

**本人验收**　实建独立与共段布局，按同窗接收量核对瓶颈，保留手绘、旧法和新法证据。

**停止与回退**　还原经签的独立增线基准。未签增量不改变旧默认。

<a id="cmp-14-02"></a>

### CMP-14-02　同一物料在供厂、供电与回核间分账

`CMP → CMP-ROUTE → CMP-14 → CMP-14-02` · 实现 · 联合依赖第 16 层

**工作项**　[L2-B3-03](../l1-l2-lifecycle-coverage.md#l2-b3-03)、[L2-E1-01](../l1-l2-lifecycle-coverage.md#l2-e1-01)、[L2-C1-02](../l1-l2-lifecycle-coverage.md#l2-c1-02)

**前置**　[CMP-14-03](#cmp-14-03)、[LOG-04-02](#log-04-02)、[CMP-12-04](#cmp-12-04)

**适用条件**　仅先验证同料，分流不旁路不同物料的专用供厂与回核约束。

**本卡交付**　用同一来源、共用边和目的地对齐供给，将分流绑定独立实收需求。

**边界**　只处理同料分流，不调整混料判据。

**通过条件**　同一笔煤给两用途不能各记全额。总需求超过带宽时输出瓶颈，不得双订；断供与恢复需重算。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/materialFlow.ts`
- 修改 `mcp-server/src/planning/industrialSolver.ts`
- 新增 `mcp-server/test/materialFlow.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/materialFlow.test.mjs
```

**本人验收**　用既有四线和独立联产作对照，核同一份煤的去向与接收总和。

**停止与回退**　关闭增量，退回独立物料线，分流不明停止依赖工序。

<a id="cmp-14-04"></a>

### CMP-14-04　验证异料专用线路与回核限制

`CMP → CMP-ROUTE → CMP-14 → CMP-14-04` · 实现 · 联合依赖第 17 层

**工作项**　[L2-C2-03](../l1-l2-lifecycle-coverage.md#l2-c2-03)、[L2-B3-03](../l1-l2-lifecycle-coverage.md#l2-b3-03)

**前置**　[CMP-14-02](#cmp-14-02)

**适用条件**　仅当同料分流验证后仍需独立对照时开展。不授权混料施工。

**本卡交付**　检查沿途接收端、分拣、回堵与缓存，分开纯回核和供厂用途的资格。

**边界**　原版供厂仍需分带，不启用混料变体，不借样例改变既有基准。

**通过条件**　向纯回核线分别加取料口、分拣器和满仓阻塞，均取消混料候选。异料供厂和缺证一律拒绝。

**候选 ExactWriteSet**　3 个整文件

- 修改 `mcp-server/src/planning/materialFlow.ts`　由 [CMP-14-02](#cmp-14-02) 先创建
- 修改 `mcp-server/src/planning/industrialRoutes.ts`
- 修改 `mcp-server/test/industrialRoutes.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/industrialRoutes.test.mjs
```

**本人验收**　逐次比较原专线、纯回核候选和加入限制后的拒绝结果及实际去向。

**停止与回退**　关闭增量，退回独立物料线，分流不明停止依赖工序。

## CMP-15　红星采集选址与拒绝原因、可解释的现有单位编组建议

<a id="cmp-15-01"></a>

### CMP-15-01　保留壁矿首面与地表的不同投影

`CMP → CMP-CALC → CMP-15 → CMP-15-01` · 实现 · 联合依赖第 13 层

**工作项**　[L2-D1-01](../l1-l2-lifecycle-coverage.md#l2-d1-01)、[L2-D1-02](../l1-l2-lifecycle-coverage.md#l2-d1-02)

**前置**　[BRG-12-02](#brg-12-02)、[CMP-10-04](#cmp-10-04)

**本卡交付**　按实际来源将壁矿、地面矿、沙和未知投影到同一坐标，保留首个墙面、层级、遮挡与原生可建性。

**边界**　不以静态工艺表生成地图，不决定选址。

**通过条件**　近墙挡住远矿不可直穿，转向后重新取首面。地表空、墙面可采、缺测要有三种结果。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/terrainProjection.ts`
- 新增 `mcp-server/test/erekirSiting.test.mjs`
- 新增 `evaluation/fixtures/erekir-siting.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/erekirSiting.test.mjs
```

**本人验收**　逐束查看首面和遮挡，改变朝向后重读一次。

**停止与回退**　收回无法支持的选址，不改写地面为已知无矿。

<a id="cmp-15-03"></a>

### CMP-15-03　按光束方向和启动条件筛选红星矿机

`CMP → CMP-CALC → CMP-15 → CMP-15-03` · 实现 · 联合依赖第 14 层

**工作项**　[L2-D1-02](../l1-l2-lifecycle-coverage.md#l2-d1-02)、[L2-D1-03](../l1-l2-lifecycle-coverage.md#l2-d1-03)

**前置**　[CMP-15-01](#cmp-15-01)

**本卡交付**　消费实际壁矿投影，核射程、能力等级、激光遮挡以及首批铍和电力是否足够。

**边界**　只做候选判断，不代替冶炼、供电或整厂开工。

**通过条件**　同矿转向、等级不符、正交遮挡和初始铍不足各有独立理由。物料不足不得预支未来产出。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/erekirSiting.ts`
- 修改 `mcp-server/test/erekirSiting.test.mjs`　由 [CMP-15-01](#cmp-15-01) 先创建
- 修改 `evaluation/fixtures/erekir-siting.json`　由 [CMP-15-01](#cmp-15-01) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/erekirSiting.test.mjs
```

**本人验收**　在同位置转向并核对实际采集与到库。

**停止与回退**　收回无法支持的选址，不改写地面为已知无矿。

<a id="cmp-15-04"></a>

### CMP-15-04　分配喷口占地并验证互斥预订

`CMP → CMP-CALC → CMP-15 → CMP-15-04` · 实现 · 联合依赖第 15 层

**工作项**　[L2-D3-01](../l1-l2-lifecycle-coverage.md#l2-d3-01)、[L2-D1-01](../l1-l2-lifecycle-coverage.md#l2-d1-01)

**前置**　[CMP-15-03](#cmp-15-03)

**本卡交付**　输入原生九格读数和已占位置，按两种设施的原生门槛判定可用并预订整足迹。

**边界**　不生成气网，不据此承诺稳定电量。

**通过条件**　同一喷口被两设施相争只可分配一次。少一格或门槛未知不得放行，条件不足与未测分开。

**候选 ExactWriteSet**　4 个整文件

- 修改 `mcp-server/src/planning/terrainProjection.ts`　由 [CMP-15-01](#cmp-15-01) 先创建
- 修改 `mcp-server/src/planning/erekirSiting.ts`　由 [CMP-15-03](#cmp-15-03) 先创建
- 修改 `mcp-server/test/erekirSiting.test.mjs`　由 [CMP-15-01](#cmp-15-01) 先创建
- 修改 `evaluation/fixtures/erekir-siting.json`　由 [CMP-15-01](#cmp-15-01) 先创建

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/erekirSiting.test.mjs
```

**本人验收**　用同图同位验证缺格、重复占用、合法冷凝和实收。

**停止与回退**　收回无法支持的选址，不改写地面为已知无矿。

<a id="cmp-15-02"></a>

### CMP-15-02　可解释的现有单位编组建议

`CMP → CMP-CALC → CMP-15 → CMP-15-02` · 实现 · 联合依赖第 16 层

**工作项**　[L2-I1-01](../l1-l2-lifecycle-coverage.md#l2-i1-01)、[L2-I1-02](../l1-l2-lifecycle-coverage.md#l2-i1-02)、[L2-I1-03](../l1-l2-lifecycle-coverage.md#l2-i1-03)、[L2-G1-02](../l1-l2-lifecycle-coverage.md#l2-g1-02)

**前置**　[ACT-07-01](#act-07-01)、[CMP-11-01](#cmp-11-01)

**适用条件**　已有单位先按 G1、A4 的已证场景只读演示。完整 I1 要求逐员下发与回读，待另拆执行部分。

**本卡交付**　按移动域、角色、速度、留守、维修、预订与实际控制清单筛选。仅为建议。05-05 整包仍等 05-01 和 05-04，工厂不提前发令。

**边界**　只输出已有单位的只读建议，工厂设置、出厂与逐员执行分别处理。

**通过条件**　混选 5 员逐一回报，另测不支持、临发接管、新旧 ID 与全拒绝。atomic 工厂命令不能代 macro 单位命令。

**对照**　混选五员，中途接管一员后它应从可派名单移入剔除报告。速度、生命或控制权缺失不得隐式假定可用。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/unitGrouping.ts`
- 新增 `mcp-server/test/unitGrouping.test.mjs`
- 新增 `evaluation/fixtures/unit-control.json`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitGrouping.test.mjs
```

**本人验收**　本人确认只读建议零指令。后续实发另测接受、抵达、归队与工厂设置、生成、部署。

**停止与回退**　无法证明控制权则移出建议，禁止借工厂入口绕权。

## ACT-07　逐员控制权的只读清单

<a id="act-07-01"></a>

### ACT-07-01　逐员控制权的只读清单

`ACT → ACT-EXEC → ACT-07 → ACT-07-01` · 实现 · 联合依赖第 15 层

**工作项**　[L1-05-01](../l1-l2-lifecycle-coverage.md#l1-05-01)、[L2-I1-01](../l1-l2-lifecycle-coverage.md#l2-i1-01)、[L2-G1-01](../l1-l2-lifecycle-coverage.md#l2-g1-01)

**前置**　[BRG-09-01](#brg-09-01)、[BRG-10-02](#brg-10-02)、[ACT-06-07](#act-06-07)、[CAM-02-01](#cam-02-01)

**适用条件**　仅对已有单位核控制事实。L1-05-05 完整验收仍依赖 05-04，不能以此跳过单位生产。

**本卡交付**　复用现存单位查询，按请求 ID 保留已消失、无权、被接管与命令不支持原因。本卡只读，不授予命令权。

**边界**　只读核对现有单位，不发命令，不推断工厂出兵或目标已抵达。

**通过条件**　未出生、已出生、换单位、失权、换队逐一验。3 可控+1 消失+1 无权返回 5 项。同队不等于可控。

**对照**　三个可控、一个已消失和一个无权，对应五个原请求项。切换控制器后原单位即使同队也不得沿用旧资格。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/UnitControlFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/UnitControlFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.UnitControlFactsSelfCheck
```

**本人验收**　本人隔离切换控制器和角色，核旧代次命中 0，拒绝对象目标无变化。

**停止与回退**　缺主体、原任务或权限则仅列建议，不改目标。

## BEN-12　首条铜线的跨层现场证据

<a id="ben-12-01"></a>

### BEN-12-01　首条铜线的跨层现场证据

`BEN → BEN-EVAL → BEN-12 → BEN-12-01` · 验证 · 联合依赖第 19 层

**工作项**　[L1-01-06](../l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-02-01](../l1-l2-lifecycle-coverage.md#l1-02-01)、[L1-02-02](../l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-04](../l1-l2-lifecycle-coverage.md#l1-02-04)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)、[L2-B1-03](../l1-l2-lifecycle-coverage.md#l2-b1-03)、[L2-A4-03](../l1-l2-lifecycle-coverage.md#l2-a4-03)

**前置**　[BEN-10-05](#ben-10-05)、[ACT-06-08](#act-06-08)、[BRG-13-01](#brg-13-01)、[KNW-04-04](#knw-04-04)、[KNW-05-01](#knw-05-01)、[OBS-06-02](#obs-06-02)、[BEN-10-02](#ben-10-02)

**适用条件**　所有真实组合按授权分列。只读样例和验收脚本通过不构成实机铜线通过。

**本卡交付**　沿用既有验收和计量，只汇总同案分步证据。单线先行，不靠多片、外部探针或再次建立采集器。

**边界**　只将既有授权的铜线证据按同一局和起点汇总，不新增采集器，不把一次单线核成多片。

**通过条件**　同一地图及起点，验证许可、来源与只读、预检占格、确认施工、位置朝向和首件、三窗、错向/缺料/满仓和切图失效。

**对照**　输入同起点完整三窗应能复核。删除 B2、换一个接收目标、跨图拼接或以 TMI 回退充当实读，必须逐项拒绝。

**候选 ExactWriteSet**　3 个整文件

- 新增 `scripts/verify-first-copper-journey.mjs`
- 新增 `evaluation/fixtures/first-copper-journey.json`
- 新增 `docs/audits/first-copper-journey.md`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-first-copper-journey.mjs --selftest
```

**本人验收**　本人分别在 V0、D31、D33 实建，保留 B0–B3 和实际接收。缺组合、回退、未实收单列，不能用单线核销联产。

**停止与回退**　首个不可信步骤停止，保留本局原始证据，不替换不合格窗口。

## BEN-11　手绘与规划实收对照

<a id="ben-11-01"></a>

### BEN-11-01　手绘与规划实收对照

`BEN → BEN-EVAL → BEN-11 → BEN-11-01` · 验证 · 联合依赖第 18 层

**工作项**　[L2-B2-02](../l1-l2-lifecycle-coverage.md#l2-b2-02)、[L2-B4-03](../l1-l2-lifecycle-coverage.md#l2-b4-03)、[L2-C2-03](../l1-l2-lifecycle-coverage.md#l2-c2-03)、[L2-A4-03](../l1-l2-lifecycle-coverage.md#l2-a4-03)

**前置**　[CMP-14-04](#cmp-14-04)、[BEN-08-04](../../dispatch/BEN.json)、[BEN-04-01](../../dispatch/BEN.json)、[BEN-08-02](../../dispatch/BEN.json)

**适用条件**　布局提案获准后再比较，盲评与既有四榜门槛并行保留。

**本卡交付**　沿用现有离线复评和独立复算。固定同一地形、候选范围与负载，对手绘、旧法、新法分组，单列几何、工料、实收。

**边界**　只在同起点同负载下比较三类布局，不改变现有榜单，也不由评分推断实收。

**通过条件**　盲换布局顺序结果不变。缺一窗、错起点或把库存释放充作稳态均拒绝。记录各法扩展量、去重及停搜原因。

**对照**　交换盲评顺序，结果应等价。缺一窗、混用初始库存或起点不一致均拒绝比较。

**候选 ExactWriteSet**　3 个整文件

- 新增 `scripts/verify-layout-comparison.mjs`
- 新增 `evaluation/fixtures/layout-comparison.json`
- 新增 `industrial-lab/test/layout-comparison.test.mjs`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-layout-comparison.mjs --selftest
node --test industrial-lab/test/layout-comparison.test.mjs
```

**本人验收**　本人在隔离副本同起点逐案施工，三窗核产、保留现场与原始读数。不得用评分代交付。

**停止与回退**　停用不等价比较，不替换既有四线和独立铜铅证据。

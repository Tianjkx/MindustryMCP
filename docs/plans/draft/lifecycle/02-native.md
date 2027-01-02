# 原生层后续能力与验收 · 任务卡入库稿

> 类别：计划
> 说明：计划 · 待办任务
> 阶段：DRAFT · 本批 15 个任务包，67 张任务卡
> 维护说明：工作项、前置、文件或验收变化时，先重查原始证据和受影响依赖。

[本批登记数据](02-native.json) · [工作项原表](../l1-l2-lifecycle-coverage.md) · [最初拆分](../l1-l2-lifecycle-cards.md) · [派发规则](../../../protocols/tooling-task-card.md)

## 适用范围

本批处理原生层缺口与既有能力复验。只补当前实现未覆盖的切面。事件、操作、事实、事后验收分开，已有读面优先复用。

涉及保存、发射、换区、部署及游戏操作时只在获准的隔离目标执行。只读核查不能升级为真实操作。

引用 [第一批](01-foundation.md) 中拆细后的编号。章节中的额外文件顺序只防止多个任务同时改写同一个文件。终局、保存、角色和战役的样例与实机结果分别留存，核查记录不自动触发任何游戏动作。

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
| `LOG-05` | 液体边界、载荷及长距运输事实 | [LOG-05-01](#log-05-01)、[LOG-05-02](#log-05-02)、[LOG-05-03](#log-05-03)、[LOG-05-04](#log-05-04) |
| `OBS-07` | 局内事件、增量快照和可见战况 | [OBS-07-01](#obs-07-01)、[OBS-07-02](#obs-07-02)、[OBS-07-03](#obs-07-03)、[OBS-07-04](#obs-07-04) |
| `BRG-14` | 条件等待、会话与退出 | [BRG-14-01](#brg-14-01)、[BRG-14-02](#brg-14-02)、[BRG-14-03](#brg-14-03)、[BRG-14-04](#brg-14-04)、[BRG-14-05](#brg-14-05)、[BRG-14-06](#brg-14-06)、[BRG-14-07](#brg-14-07) |
| `ACT-08` | 多人投递与角色回读 | [ACT-08-01](#act-08-01)、[ACT-08-02](#act-08-02)、[ACT-08-03](#act-08-03)、[ACT-08-04](#act-08-04)、[ACT-08-05](#act-08-05)、[ACT-08-06](#act-08-06)、[ACT-08-07](#act-08-07)、[ACT-08-08](#act-08-08) |
| `BEN-14` | 原生环境与分层验收 | [BEN-14-01](#ben-14-01)、[BEN-14-02](#ben-14-02)、[BEN-14-03](#ben-14-03)、[BEN-14-04](#ben-14-04)、[BEN-14-05](#ben-14-05)、[BEN-14-06](#ben-14-06)、[BEN-14-07](#ben-14-07)、[BEN-14-08](#ben-14-08)、[BEN-14-09](#ben-14-09) |
| `OBS-08` | 单位生产与战损 | [OBS-08-01](#obs-08-01)、[OBS-08-02](#obs-08-02)、[OBS-08-03](#obs-08-03)、[OBS-08-04](#obs-08-04)、[OBS-08-05](#obs-08-05) |
| `ACT-09` | 射击、维修和改造确认 | [ACT-09-01](#act-09-01)、[ACT-09-02](#act-09-02)、[ACT-09-03](#act-09-03)、[ACT-09-04](#act-09-04)、[ACT-09-05](#act-09-05) |
| `CAM-04` | 战役区块与收发 | [CAM-04-01](#cam-04-01)、[CAM-04-02](#cam-04-02)、[CAM-04-03](#cam-04-03)、[CAM-04-04](#cam-04-04)、[CAM-04-05](#cam-04-05)、[CAM-04-06](#cam-04-06)、[CAM-04-07](#cam-04-07) |
| `KNW-06` | 机制适用范围和版本变化 | [KNW-06-01](#knw-06-01)、[KNW-06-02](#knw-06-02)、[KNW-06-03](#knw-06-03) |
| `CAM-03` | 存档身份和跨进程恢复 | [CAM-03-01](#cam-03-01)、[CAM-03-02](#cam-03-02)、[CAM-03-03](#cam-03-03)、[CAM-03-04](#cam-03-04)、[CAM-03-05](#cam-03-05)、[CAM-03-06](#cam-03-06) |
| `BEN-16` | 工程恢复的独立验收 | [BEN-16-01](#ben-16-01)、[BEN-16-02](#ben-16-02) |
| `OBS-09` | 终局截断与不可见事实 | [OBS-09-01](#obs-09-01)、[OBS-09-02](#obs-09-02) |
| `BEN-15` | 终局与连续性复验 | [BEN-15-01](#ben-15-01)、[BEN-15-02](#ben-15-02) |
| `BRG-15` | 游戏与本地调用的授权隔离 | [BRG-15-01](#brg-15-01) |
| `GOV-04` | 版本兼容、退役与交接 | [GOV-04-01](#gov-04-01)、[GOV-04-02](#gov-04-02) |

## LOG-05　液体边界、载荷及长距运输事实

<a id="log-05-01"></a>

### LOG-05-01　按液体和方向核对跨边读数

`LOG → LOG-DIAG → LOG-05 → LOG-05-01` · 内部实现 · 联合依赖第 9 层

**工作项**　[L1-03-06](../l1-l2-lifecycle-coverage.md#l1-03-06)

**前置**　[OBS-06-02](01-foundation.md#obs-06-02)、[LOG-01-02](../../dispatch/LOG.json)、[OBS-01-01](../../dispatch/OBS.json)、[LOG-04-02](01-foundation.md#log-04-02)、[OBS-06-03](01-foundation.md#obs-06-03)

**其中仅为文件顺序**　[LOG-04-02](01-foundation.md#log-04-02)、[OBS-06-03](01-foundation.md#obs-06-03)

**复用与核对**　先核 LOG-01-02、OBS-01-01 的可用范围。已有错液与状态读取。补泵管桥罐跨边事实、流向及误差预算，液位只作库存。

**本卡交付**　把泵、管、液桥、储罐、工厂的每个交接面绑定到同一时窗，列方向、介质、容量、实测来源和误差区间。

**边界**　不建液网求解器，不套用固体整数残差。

**通过条件**　断供、错液、满罐、恢复四种实况须分开。只有罐内净增时交接量未知，原生精度和容差未核时不得宣称闭合。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LiquidBoundary.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LiquidBoundarySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LiquidBoundarySelfCheck
```

**本人验收**　本人断开和接回最小水线，向另一支路接错料，比较罐量、端口读数与限制。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="log-05-02"></a>

### LOG-05-02　按实体核对载荷的装入、等待与卸下

`LOG → LOG-DIAG → LOG-05 → LOG-05-02` · 内部实现 · 联合依赖第 13 层

**工作项**　[L1-08-03](../l1-l2-lifecycle-coverage.md#l1-08-03)

**前置**　[KNW-06-01](#knw-06-01)、[OBS-08-02](#obs-08-02)

**复用与核对**　有单位指令不代表可追踪载荷。补拾取、搬运、卸下、毁损与去重。

**本卡交付**　在可见范围绑定载体和载荷身份，区分装载、运输、缓存、卸载、落地和失证。

**边界**　不控制运输，不猜测损毁后不可追踪的去向。

**通过条件**　正常转移、满出口和载体被毁。载荷内单位不重复算作场上单位，接收缺证不能写成落地。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PayloadTransitFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PayloadTransitFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PayloadTransitFactsSelfCheck
```

**本人验收**　本人跟随同一载荷，逐步对照可见实体与缓存，断链后检查最后可信位置。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="log-05-03"></a>

### LOG-05-03　长距桥与质量驱动器分段核对交付

`LOG → LOG-DIAG → LOG-05 → LOG-05-03` · 内部实现 · 联合依赖第 14 层

**工作项**　[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)

**前置**　[LOG-04-02](01-foundation.md#log-04-02)、[KNW-06-01](#knw-06-01)、[OBS-04-01](../../dispatch/OBS.json)、[LOG-05-02](#log-05-02)

**其中仅为文件顺序**　[LOG-05-02](#log-05-02)

**复用与核对**　先核 LOG-01-02、OBS-04-01 的可用范围。单桥与部分链接诊断可用。缺批量驱动器、长桥、卸载及阻塞交接边界。

**本卡交付**　按设备类型和批次区分已链接、已发射、空中或桥内在途、接收和拒收。

**边界**　不拿短桥校准值替代其他设备，不规划运输路线。

**通过条件**　两类设备各测正常与目标拒收。存在链接但未发送时交付量不能为正，未知缓存使守恒结论不可用。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeTransitReader.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/BatchTransportFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/BatchTransportFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.BatchTransportFactsSelfCheck
```

**本人验收**　本人逐批检查源、在途、目的端，在拒收时保留未决量。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="log-05-04"></a>

### LOG-05-04　核对特殊分流与卸载的接收条件

`LOG → LOG-DIAG → LOG-05 → LOG-05-04` · 内部实现 · 联合依赖第 15 层

**工作项**　[L1-08-04](../l1-l2-lifecycle-coverage.md#l1-08-04)、[L2-C2-01](../l1-l2-lifecycle-coverage.md#l2-c2-01)

**前置**　[LOG-04-02](01-foundation.md#log-04-02)、[KNW-06-01](#knw-06-01)、[LOG-05-03](#log-05-03)

**其中仅为文件顺序**　[LOG-05-03](#log-05-03)

**复用与核对**　先核 LOG-01-02、OBS-04-01、CMP-05-02 的可用范围。单桥与部分链接诊断可用。缺批量驱动器、长桥、卸载及阻塞交接边界。

**本卡交付**　记录分流、溢流、卸载的物料约束、候选出口、当前阻塞与实际接收端。

**边界**　不以邻接关系宣称均分，不改动配置。

**通过条件**　每种设备各测正常与拒收。堵住首选端时要有原生回读才能认定改道，未测缓存不得用于守恒。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/DistributionFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/DistributionFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.DistributionFactsSelfCheck
```

**本人验收**　本人比较正常、满仓和恢复后的接收端变化，逐料核对。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## OBS-07　局内事件、增量快照和可见战况

<a id="obs-07-01"></a>

### OBS-07-01　发现事件覆盖、游标过期和切图断点

`OBS → OBS-RUNTIME → OBS-07 → OBS-07-01` · 内部实现 · 联合依赖第 2 层

**工作项**　[L1-04-01](../l1-l2-lifecycle-coverage.md#l1-04-01)

**前置**　[BRG-09-01](01-foundation.md#brg-09-01)、[OBS-01-02](../../dispatch/OBS.json)、[BRG-01-02](../../dispatch/BRG.json)

**复用与核对**　先核 OBS-01-02、BRG-01-02 的可用范围。已有本局序列查询。补旧游标、覆盖丢失、截断与换局的显式缺口。

**本卡交付**　在现有有界历史上给出世界、单调序号、首尾可读位置和不可恢复区间。

**边界**　限内部读面，不扩大事件记录范围，不保存真实聊天内容。

**通过条件**　容量 C 下写 C−1、C、C+1 条。有效游标无重漏，超限显式缺口，切图旧游标绝不能续进新局。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/EventCursor.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/EventCursorSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.EventCursorSelfCheck
```

**本人验收**　本人对照满缓冲前后的返回首尾序号，切图复用旧游标查看拒绝。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-07-02"></a>

### OBS-07-02　用局部增量准确重建末态快照

`OBS → OBS-RUNTIME → OBS-07 → OBS-07-02` · 内部实现 · 联合依赖第 13 层

**工作项**　[L1-04-03](../l1-l2-lifecycle-coverage.md#l1-04-03)

**前置**　[OBS-07-01](#obs-07-01)、[BRG-10-03](01-foundation.md#brg-10-03)、[BRG-12-02](01-foundation.md#brg-12-02)

**其中仅为文件顺序**　[BRG-12-02](01-foundation.md#brg-12-02)

**复用与核对**　先核 OBS-01-02、BRG-02-01 的可用范围。快照与事件尚缺同版增量重建，漏事件须要求补全快照。

**本卡交付**　比较同一已授权范围的基线、事件和末态，逐项记录新增、移除、方向与配置变化以及网络失效。

**边界**　不自动补全不可见事实，不把历史合并当成新鲜授权。

**通过条件**　固定脚本重建应逐格等于末态快照。漏一条事件、主体变更或一格失视就要求补快照，不泄露未知格。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LayoutDelta.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LayoutDeltaSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LayoutDeltaSelfCheck
```

**本人验收**　本人对比重建与重新读取，单独移除一条事件后核对拒绝原因。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-07-03"></a>

### OBS-07-03　按视野区分波次、失视和实体死亡

`OBS → OBS-RUNTIME → OBS-07 → OBS-07-03` · 内部实现 · 联合依赖第 14 层

**工作项**　[L1-06-01](../l1-l2-lifecycle-coverage.md#l1-06-01)

**前置**　[OBS-07-01](#obs-07-01)、[BRG-10-01](01-foundation.md#brg-10-01)、[OBS-01-04](../../dispatch/OBS.json)、[OBS-07-02](#obs-07-02)

**其中仅为文件顺序**　[OBS-07-02](#obs-07-02)

**复用与核对**　先核 OBS-01-02、OBS-01-04、CMP-02-02 的可用范围。波次与部分路线可用。补可见威胁、失视和真实死亡区分。

**本卡交付**　记录实际波次、合法可见的目标标识与最后可见时刻。分开规则预告、现场事件与历史记忆。

**边界**　只输出己方合法观测，不显示隐藏单位现况。

**通过条件**　进入视野、失视、重现、确认死亡四步逐一记录。仅失视不能算击杀，预测波次不得写成事件。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/VisibleWaveFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/VisibleWaveFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.VisibleWaveFactsSelfCheck
```

**本人验收**　本人在雾区边界观察一次消失与重现，再查有独立证据的死亡。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-07-04"></a>

### OBS-07-04　核实炮塔是否具备射击条件

`OBS → OBS-RUNTIME → OBS-07 → OBS-07-04` · 内部实现 · 联合依赖第 15 层

**工作项**　[L1-06-02](../l1-l2-lifecycle-coverage.md#l1-06-02)

**前置**　[OBS-07-03](#obs-07-03)、[PWR-03-01](01-foundation.md#pwr-03-01)

**复用与核对**　先核 OBS-01-04、PWR-02-01 的可用范围。覆盖与估算 DPS 可用。补逐塔弹药、转向、冷却及实际发射。

**本卡交付**　按真实实体记录弹药、朝向、距离、冷却、功率与损伤。将覆盖范围、可开火条件和实际射击证据分开。

**边界**　不推算实际命中。若无可观察的开火来源，发射记未知。

**通过条件**　有弹、无弹、断网、缺可选冷却、超距、受损逐例核对。可选加速缺失不等于强制停火，射程重合也不等于发射。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/DefenseWavePredictor.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TurretReadiness.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TurretReadinessSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TurretReadinessSelfCheck
```

**本人验收**　本人对比同一塔断电与复电，逐时核对射击事件和状态。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## BRG-14　条件等待、会话与退出

<a id="brg-14-01"></a>

### BRG-14-01　有界等待以单一终态完成

`BRG → BRG-SESSION → BRG-14 → BRG-14-01` · 内部适配 · 联合依赖第 3 层

**工作项**　[L1-04-02](../l1-l2-lifecycle-coverage.md#l1-04-02)

**前置**　[OBS-07-01](#obs-07-01)

**复用与核对**　先核 OBS-01-02 的可用范围。聊天有界轮询可借鉴。完工、库存、波次联合等候和取消尚无统一合同。

**本卡交付**　对冻结读数和事件游标实现可取消的内部等待器。把完工、库存、波次条件与单调时间终止判据分开。

**边界**　使用注入的只读轮询入口，不能在主线程睡眠或唤醒已结束的模型回合。

**通过条件**　成功、取消、暂停中墙钟超时、切图和并发命中各验证。一个等待最多结算一次，终态后订阅数为零。

**候选 ExactWriteSet**　2 个整文件

- 新增 `mcp-server/src/planning/observationWait.ts`
- 新增 `mcp-server/test/observationWait.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/observationWait.test.mjs
```

**本人验收**　本人运行可控时钟夹具，观察并发取消与条件同时满足，无残留轮询。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="brg-14-02"></a>

### BRG-14-02　对接现有事件读取并中止旧局等待

`BRG → BRG-SESSION → BRG-14 → BRG-14-02` · 内部适配 · 联合依赖第 5 层

**工作项**　[L1-04-02](../l1-l2-lifecycle-coverage.md#l1-04-02)

**前置**　[BRG-14-01](#brg-14-01)、[BRG-09-04](01-foundation.md#brg-09-04)

**复用与核对**　先核 OBS-01-02 的可用范围。聊天有界轮询可借鉴。完工、库存、波次联合等候和取消尚无统一合同。

**本卡交付**　将已有只读查询、会话和等待器连通。游标中断时报告补读需要，切图和退出要解除全部挂起。

**边界**　不新增 MCP 工具，不替调用方设无限等待，不触发游戏动作。

**通过条件**　完工、库存、波次可各自触发。并发时只读一次终态，暂停后超时正常结束，缺实际事件证据不得声称命中。

**候选 ExactWriteSet**　3 个整文件

- 修改 `mcp-server/src/planning/observationWait.ts`　由 [BRG-14-01](#brg-14-01) 先创建
- 新增 `mcp-server/src/planning/eventWaitAdapter.ts`
- 新增 `mcp-server/test/eventWaitAdapter.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/eventWaitAdapter.test.mjs
```

**本人验收**　本人隔离实测三个条件，等待中切图和取消，核对结束后的请求数不再增长。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="brg-14-03"></a>

### BRG-14-03　区分聊天发送者、会话和系统提示

`BRG → BRG-SESSION → BRG-14 → BRG-14-03` · 内部实现 · 联合依赖第 14 层

**工作项**　[L1-04-04](../l1-l2-lifecycle-coverage.md#l1-04-04)

**前置**　[BRG-14-02](#brg-14-02)、[BRG-13-01](01-foundation.md#brg-13-01)、[ACT-06-06](01-foundation.md#act-06-06)

**其中仅为文件顺序**　[ACT-06-06](01-foundation.md#act-06-06)

**复用与核对**　先核 BRG-01-02 的可用范围。聊天等待及伴随循环可用。补身份、切房、防重和唤醒授权，不推定回合外调度权限。

**本卡交付**　把可证明的消息来源、玩家身份和对局游标绑定，保留身份缺失和重复记录标志。

**边界**　不根据昵称猜房主，不新增消息推送、写权限或外部发送。

**通过条件**　同名不同人、格式码、模拟系统文本、切房旧消息、重复投递逐一对照。身份缺证不能合并或授权。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryTracker.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ChatProvenance.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ChatProvenanceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ChatProvenanceSelfCheck
```

**本人验收**　本人在许可房间用两名同名玩家发言，重连后确认旧消息和伪提示不能得到授权。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="brg-14-04"></a>

### BRG-14-04　聊天轮询去重并隔离回合唤醒

`BRG → BRG-SESSION → BRG-14 → BRG-14-04` · 内部实现 · 联合依赖第 15 层

**工作项**　[L1-04-04](../l1-l2-lifecycle-coverage.md#l1-04-04)

**前置**　[BRG-14-03](#brg-14-03)、[GOV-02-02](01-foundation.md#gov-02-02)

**适用条件**　用内部模拟传输和隔离测试数据。外部请求必须为零，禁止启用真实供应商。

**复用与核对**　先核 BRG-01-02 的可用范围。聊天等待及伴随循环可用。补身份、切房、防重和唤醒授权，不推定回合外调度权限。

**本卡交付**　沿用现有聊天循环，只处理当前会话的未处理游标。分别记录收到消息、循环收到通知与模型是否实际运行。

**边界**　不新增 T3 API 或外发渠道，不改变外发许可和 30 秒单次等待上限。

**通过条件**　重复两次只消费一次，自身发言和跨房重放不触发，超时空列表为正常。停掉循环或无调度 API 时只报不可唤醒。

**候选 ExactWriteSet**　2 个整文件

- 修改 `scripts/chat-companion-loop.mjs`
- 修改 `scripts/test-chat-companion-loop.mjs`

**拟验证命令**　按单卡执行

```powershell
node --check scripts/chat-companion-loop.mjs
node --test scripts/test-chat-companion-loop.mjs
```

**本人验收**　本人用脱敏假客户端查看消费与调用次数，不连接真实房间或供应商。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="brg-14-05"></a>

### BRG-14-05　终局同帧截止新写入并保留在途项

`BRG → BRG-SESSION → BRG-14 → BRG-14-05` · 内部实现 · 联合依赖第 20 层

**工作项**　[L1-10-03](../l1-l2-lifecycle-coverage.md#l1-10-03)

**前置**　[BRG-09-04](01-foundation.md#brg-09-04)、[ACT-06-08](01-foundation.md#act-06-08)、[BEN-10-05](01-foundation.md#ben-10-05)、[ACT-08-08](#act-08-08)

**其中仅为文件顺序**　[ACT-08-08](#act-08-08)

**复用与核对**　先核 BRG-01-02、ACT-03-01 的可用范围。已有旧局作废。补终局同帧截止、在途对账与取消等待。

**本卡交付**　在实际执行点重验代次和截止时刻，隔离已开始请求与尚未投递项，留可查询的原键及未决原因。

**边界**　不撤销已发生的世界动作，不从迟到结果自动发起补偿。

**通过条件**　终局与提交同帧、退出时在建、断线后迟到。截止后原代次新增投递 0，未确认仍为 UNKNOWN。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SessionCutoff.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SessionCutoffSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SessionCutoffSelfCheck
```

**本人验收**　本人观察截止前后投递计数，确认排队未开始和仍在途的状态不同。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="brg-14-06"></a>

### BRG-14-06　终局取消旧等待并关闭订阅

`BRG → BRG-SESSION → BRG-14 → BRG-14-06` · 内部适配 · 联合依赖第 21 层

**工作项**　[L1-10-03](../l1-l2-lifecycle-coverage.md#l1-10-03)

**前置**　[BRG-14-02](#brg-14-02)、[BRG-14-05](#brg-14-05)

**复用与核对**　先核 BRG-01-02、ACT-03-01 的可用范围。已有旧局作废。补终局同帧截止、在途对账与取消等待。

**本卡交付**　用终局或代次变化触发统一取消，完成中的读取只归原等待，不把结果发布到新局。

**边界**　不操作游戏继续或退出，不通过模型回合唤醒规避等待取消。

**通过条件**　切图、终局与条件同时满足三例。每次只结束一次，旧订阅及挂起数归零，新局正常读取不受影响。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/waitCutoff.ts`
- 修改 `mcp-server/src/planning/eventWaitAdapter.ts`　由 [BRG-14-02](#brg-14-02) 先创建
- 修改 `mcp-server/src/planning/observationWait.ts`　由 [BRG-14-01](#brg-14-01) 先创建
- 新增 `mcp-server/test/waitCutoff.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/waitCutoff.test.mjs
```

**本人验收**　本人检查旧请求返回与新订阅，空等到超时的样例单独记录。

**停止与回退**　撤回受影响候选及其派生承诺，保留原方案和逐项原因，不自动换目标。

<a id="brg-14-07"></a>

### BRG-14-07　同名地图快速重开仍生成新代次

`BRG → BRG-SESSION → BRG-14 → BRG-14-07` · 内部实现 · 联合依赖第 27 层

**工作项**　[L1-10-06](../l1-l2-lifecycle-coverage.md#l1-10-06)

**前置**　[BEN-15-01](#ben-15-01)、[BRG-14-05](#brg-14-05)、[BRG-14-06](#brg-14-06)、[OBS-05-02](../../dispatch/OBS.json)

**其中仅为文件顺序**　[OBS-05-02](../../dispatch/OBS.json)

**复用与核对**　先核 BRG-01-02 的可用范围。已有去抖和换局。补 1499/1500/1501 ms 与同名快速重开全链验证。

**本卡交付**　结合原生会话边界去除同一次加载的重复通知，真正重开即使时间接近也保留不同代次。

**边界**　只核身份变化，不替宿主触发重开，不能仅靠间隔推断新局。

**通过条件**　间隔 1499、1500、1501 ms 各给重复事件与真正重开样例。旧订阅、计量、授权与队列误归新局均为 0。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ReloadGeneration.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ReloadGenerationSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ReloadGenerationSelfCheck
```

**本人验收**　本人明确触发隔离同图快速重开，查新旧身份和各一条延迟请求。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## ACT-08　多人投递与角色回读

<a id="act-08-01"></a>

### ACT-08-01　单块、批次与配置共享实际投递额度

`ACT → ACT-EXEC → ACT-08 → ACT-08-01` · 内部实现 · 联合依赖第 15 层

**工作项**　[L1-04-05](../l1-l2-lifecycle-coverage.md#l1-04-05)

**前置**　[ACT-06-07](01-foundation.md#act-06-07)、[ACT-02-01](../../dispatch/ACT.json)、[ACT-02-02](../../dispatch/ACT.json)、[BRG-03-01](../../dispatch/BRG.json)、[BRG-14-03](#brg-14-03)

**其中仅为文件顺序**　[BRG-14-03](#brg-14-03)

**复用与核对**　先核 ACT-02-01、ACT-02-02、BRG-03-01 的可用范围。已有共享节流设施，按真实投递点补全单项、配置、蓝图和各宏边界。

**本卡交付**　在最终发包前复核当前会话和额度，同一类操作共用上限，区分部分投递与未投递。

**边界**　不更改额度策略，禁止自动等待后悄悄补发。

**通过条件**　Q−1、Q、Q+1 分别测单项、批次、配置交错。超过上限立即返回剩余项与可重试时刻，停止后排队增量零。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionThrottle.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/ActionThrottleSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ActionThrottleSelfCheck
```

**本人验收**　本人在隔离主机对照准入、拒绝和最终发包次数，缺服务端证据时标明边界。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-08-02"></a>

### ACT-08-02　验证铺线、宏与蓝图没有绕过额度

`ACT → ACT-EXEC → ACT-08 → ACT-08-02` · 内部实现 · 联合依赖第 16 层

**工作项**　[L1-04-05](../l1-l2-lifecycle-coverage.md#l1-04-05)

**前置**　[ACT-08-01](#act-08-01)、[ACT-03-02](../../dispatch/ACT.json)、[ACT-04-01](../../dispatch/ACT.json)、[ACT-07-01](01-foundation.md#act-07-01)

**其中仅为文件顺序**　[ACT-07-01](01-foundation.md#act-07-01)

**复用与核对**　先核 ACT-02-01、ACT-02-02、BRG-03-01 的可用范围。已有共享节流设施，按真实投递点补全单项、配置、蓝图和各宏边界。

**本卡交付**　使用同一节流器检查宏、铺线、蓝图及分段放置的真实提交点，保留未发尾项位置。

**边界**　复用已有 ActionThrottle，不新增节流实现。只核真实投递点，不覆盖工业账本或变更宏权限。

**通过条件**　放置数与配置数分开测 Q−1、Q、Q+1。超额时零尾项提交，单项与宏交错不出现两份额度。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningExecutionHandlers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/MacroThrottleSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.MacroThrottleSelfCheck
```

**本人验收**　本人交错发出各类获准请求，核对最后一条已发和第一条未发、拒绝时间和真实队列。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-08-03"></a>

### ACT-08-03　移动以实际抵达和停止回读为准

`ACT → ACT-EXEC → ACT-08 → ACT-08-03` · 内部实现 · 联合依赖第 16 层

**工作项**　[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)

**前置**　[ACT-07-01](01-foundation.md#act-07-01)、[ACT-06-07](01-foundation.md#act-06-07)、[BRG-13-01](01-foundation.md#brg-13-01)

**其中仅为文件顺序**　[BRG-13-01](01-foundation.md#brg-13-01)

**复用与核对**　有移动、采矿、停止入口。补真实到达、背包增长、路径受阻与停发回读。

**本卡交付**　在既有移动或停止请求上绑定控制代次、目标点、容差和真实位置，区分已请求、到达、障碍和中止。

**边界**　不修改寻路算法，不把导航返回成功写成到达。

**通过条件**　可达、障碍、超距、途中接管分别验收。只有有效代次且实际进入容差才可记到达，停止后不发新目标。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ClientPlayerHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ArrivalReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ArrivalReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ArrivalReceiptSelfCheck
```

**本人验收**　本人记录起点、终点、容差和实际位置，在途中手动停止后检查控制权。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-08-04"></a>

### ACT-08-04　按目标矿种和背包增量核验采矿

`ACT → ACT-EXEC → ACT-08 → ACT-08-04` · 内部实现 · 联合依赖第 17 层

**工作项**　[L1-05-02](../l1-l2-lifecycle-coverage.md#l1-05-02)

**前置**　[ACT-08-03](#act-08-03)

**复用与核对**　有移动、采矿、停止入口。补真实到达、背包增长、路径受阻与停发回读。

**本卡交付**　核对当前受控角色、开采距离、可采等级、实际矿种及背包变化，单列其他来源。

**边界**　不将携带量当终点实收，不自动丢弃或搬运。

**通过条件**　可采、超距、等级不足、满包、途中停止。相同时间有外部交接时不能把全部增量归为采矿。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ClientPlayerHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/MiningReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/MiningReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.MiningReceiptSelfCheck
```

**本人验收**　本人核对同矿获取和异矿干扰，满包后确认不会继续虚报所得。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-08-05"></a>

### ACT-08-05　逐次核对取货、交付和剩余携带量

`ACT → ACT-EXEC → ACT-08 → ACT-08-05` · 内部实现 · 联合依赖第 18 层

**工作项**　[L1-05-03](../l1-l2-lifecycle-coverage.md#l1-05-03)

**前置**　[ACT-07-01](01-foundation.md#act-07-01)、[OBS-06-02](01-foundation.md#obs-06-02)、[ACT-08-04](#act-08-04)

**其中仅为文件顺序**　[ACT-08-04](#act-08-04)

**复用与核对**　先核 OBS-02-01 的可用范围。已有转交请求。补独立交接、部分接收和外来干扰归属。

**本卡交付**　将同一操作的来源库存、实际携带量与接收上限绑定，允许部分接收，单列无法确定归属的量。

**边界**　不自动清空背包，不用两端净差冒充逐次交接。

**通过条件**　请求与携带各 30、接收端余量 12，交付 12、余 18。并发取货且无独立交接记录时不得虚构精确归属。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ClientPlayerHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TransferReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TransferReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TransferReceiptSelfCheck
```

**本人验收**　本人对照满仓、部分接收、队友同时取货和无权四例，检查三方记录。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-08-06"></a>

### ACT-08-06　现存单位命令按成员返回受理状态

`ACT → ACT-EXEC → ACT-08 → ACT-08-06` · 内部实现 · 联合依赖第 17 层

**工作项**　[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)、[L2-I1-03](../l1-l2-lifecycle-coverage.md#l2-i1-03)

**前置**　[ACT-07-01](01-foundation.md#act-07-01)、[OBS-08-02](#obs-08-02)、[ACT-08-02](#act-08-02)

**复用与核对**　现有两入口只有汇总或设置结果。分现存单位与工厂集结验收，整包仍依赖生产跟踪。

**本卡交付**　复用现有单位入口，在发出游戏命令前重查成员控制权，按原请求索引核对可控、消失、拒绝及后续回读。

**边界**　沿用 macro 权限，不改为 atomic。内部先保留明细，公开回包变化另审。

**通过条件**　5 员中 3 可控、1 消失、1 无权须解释 5 项。全拒绝零发令。1 员实际抵达不把全队写成抵达。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/UnitOrderReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/UnitOrderReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.UnitOrderReceiptSelfCheck
```

**本人验收**　本人看逐员列表和实际位置，临发接管一员后核对其收到的新命令数为零。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-08-07"></a>

### ACT-08-07　工厂集结设置与出厂结果分开核对

`ACT → ACT-EXEC → ACT-08 → ACT-08-07` · 内部实现 · 联合依赖第 18 层

**工作项**　[L1-05-05](../l1-l2-lifecycle-coverage.md#l1-05-05)

**前置**　[ACT-08-06](#act-08-06)、[OBS-08-02](#obs-08-02)

**复用与核对**　现有两入口只有汇总或设置结果。分现存单位与工厂集结验收，整包仍依赖生产跟踪。

**本卡交付**　核对工厂设置的接收、读取、生成、部署与集结点抵达，保留工厂目标和实际单位身份。

**边界**　不以工厂配置替代现有单位的批量发令。

**通过条件**　改设集结点、出口受阻、旧单位路过、配置被覆盖四例。只改设置时不得回报已有单位到达。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/RallyReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/RallyReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.RallyReceiptSelfCheck
```

**本人验收**　本人先查设置再等实际新实体出厂，逐步对照集结与抵达证据。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-08-08"></a>

### ACT-08-08　控制权变化后冻结旧动作并核对货物

`ACT → ACT-EXEC → ACT-08 → ACT-08-08` · 内部实现 · 联合依赖第 19 层

**工作项**　[L1-05-06](../l1-l2-lifecycle-coverage.md#l1-05-06)

**前置**　[ACT-08-04](#act-08-04)、[ACT-08-05](#act-08-05)、[BEN-14-01](#ben-14-01)、[ACT-08-06](#act-08-06)、[ACT-03-02](../../dispatch/ACT.json)

**适用条件**　先验 ACT-03-02 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 BRG-01-02 的可用范围。角色变更后原动作与货物缺统一对账。另验 RTS 接管后的停发，不借用采矿结论。

**本卡交付**　对原角色与控制代次建立停发边界，盘点背包与未结请求，重新授权前只读。

**边界**　不接替人工控制，不把失联物料报成丢失。

**通过条件**　采矿、搬运、施工各对照人工接管、死亡重生、撤权，形成 9 例。RTS 换控另验，未授权恢复投递 0。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ClientPlayerHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ControlHandoff.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ControlHandoffSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ControlHandoffSelfCheck
```

**本人验收**　本人中断三种操作并查最后已知位置、背包和写入计数，恢复前旧目标不得继续。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## BEN-14　原生环境与分层验收

<a id="ben-14-01"></a>

### BEN-14-01　用双端记录复核六种联机归属争议

`BEN → BEN-EVAL → BEN-14 → BEN-14-01` · 验证 · 联合依赖第 17 层

**工作项**　[L1-04-06](../l1-l2-lifecycle-coverage.md#l1-04-06)

**前置**　[ACT-08-02](#act-08-02)、[ACT-06-05](01-foundation.md#act-06-05)、[BEN-10-05](01-foundation.md#ben-10-05)、[BEN-10-01](01-foundation.md#ben-10-01)

**复用与核对**　先核 ACT-03-01 的可用范围。补客户端与服务端对照。队友先建、争抢材料、断线后完成需分开证明动作归属。

**本卡交付**　按请求键、玩家、世界和目标对齐客户端与服务端记录，把目标达成和实际发起者分开。

**边界**　只复核既有回执。没有主机证据时保留客户端观测限制。

**通过条件**　队友先建、改配置、抢占地、抢材料、服务端拒绝、断线后完成各一例。未授权覆盖与重复投递均为 0。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-multiplayer-attribution.mjs`
- 新增 `evaluation/fixtures/multiplayer-attribution.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-multiplayer-attribution.mjs --selftest
```

**本人验收**　本人用许可双端同局对照，逐次核对操作归属和最终交付，未授权组合标阻塞。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-02"></a>

### BEN-14-02　同版本核对 Bridge、MCP 与显示端读数

`BEN → BEN-EVAL → BEN-14 → BEN-14-02` · 验证 · 联合依赖第 3 层

**工作项**　[L1-01-01](../l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](../l1-l2-lifecycle-coverage.md#l1-03-01)

**前置**　[OBS-06-01](01-foundation.md#obs-06-01)、[BRG-08-01](../../dispatch/BRG.json)、[OBS-05-02](../../dispatch/OBS.json)

**复用与核对**　先核 OBS-05-01、BRG-08-01、OBS-05-02、OBS-01-01、OBS-01-03、OBS-02-01、OBS-03-01 的可用范围。读数规范放行，三钻与 47 铜只核现场。未做本局连续测产，仍须核三端同版和缺值语义。

**本卡交付**　将同一观测记录在三端按世界、时窗、物料和证据等级逐字段比对，单列缺字段和过期原因。

**边界**　不修改采集和显示实现，不把快照中钻头数量视为测产。

**通过条件**　缺失、0、估算三类不可合并，错单位或错世界拒收。截取单次库存不能冒充连续生产。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-published-readings.mjs`
- 新增 `evaluation/fixtures/published-readings.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-published-readings.mjs --selftest
```

**本人验收**　本人同一帧核对三端原始值、来源和缺口显示。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-03"></a>

### BEN-14-03　检查常用组件共存时的五个画面

`BEN → BEN-EVAL → BEN-14 → BEN-14-03` · 验证 · 联合依赖第 7 层

**工作项**　[L1-02-06](../l1-l2-lifecycle-coverage.md#l1-02-06)

**前置**　[BRG-13-01](01-foundation.md#brg-13-01)、[KNW-05-01](01-foundation.md#knw-05-01)、[BEN-10-01](01-foundation.md#ben-10-01)、[LIC-02-01](01-foundation.md#lic-02-01)

**复用与核对**　已签显示与联验仅覆盖工业。三辅助及 HDR、ATRI 共存需独立留证。

**本卡交付**　逐组合核对菜单、局内、蓝图库、TMI 和重连后的视口、坐标与遮挡。保存实际缩放、音量和画面证据编号。

**边界**　不安装组件，不调用户缩放或音量。HDR 与音轨仅限获准黑盒共存。

**通过条件**　五处逐项检查，故意对错一个窗口坐标应报错。缺组件、没有获准或缺画面须列阻塞。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-client-ui-coexistence.mjs`
- 新增 `evaluation/fixtures/client-ui-coexistence.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-client-ui-coexistence.mjs --selftest
```

**本人验收**　本人对照原版和准入组合的五个实际画面，核对视口与鼠标落点。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-04"></a>

### BEN-14-04　核对联机六种组合及实例错配

`BEN → BEN-EVAL → BEN-14 → BEN-14-04` · 验证 · 联合依赖第 7 层

**工作项**　[L1-00-05](../l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-11-01](../l1-l2-lifecycle-coverage.md#l1-11-01)

**前置**　[BRG-09-06](01-foundation.md#brg-09-06)、[BEN-10-01](01-foundation.md#ben-10-01)、[BRG-13-01](01-foundation.md#brg-13-01)

**复用与核对**　先核 BEN-02-02、LIC-01-02、BRG-01-01、GOV-01-02 的可用范围。样本和启动流程尚未形成 12 组带构件摘要的矩阵。共存探针另列。

**本卡交付**　对 V0、D31、D33 分别连接获准无 Bridge 主机和 H0。另设两个本机实例的错配对照，区分可观测端与实际服务端。

**边界**　不得扫描非授权主机，不记录真实令牌和地址。脚本仅核已采证据。

**通过条件**　六种基础组合独立留证。错误端口、错误凭据、版本变化、重启时错误目标写入 0。无服务端不能声称服务端确认。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-session-routing-matrix.mjs`
- 新增 `evaluation/fixtures/session-routing-matrix.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-session-routing-matrix.mjs --selftest
```

**本人验收**　本人对照六组连接角色与双实例计数，未批准或未装组合保持阻塞。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-05"></a>

### BEN-14-05　新旧提供端和消费端做 48 组兼容复验

`BEN → BEN-EVAL → BEN-14 → BEN-14-05` · 验证 · 联合依赖第 8 层

**工作项**　[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)

**前置**　[BEN-10-04](01-foundation.md#ben-10-04)、[BEN-14-02](#ben-14-02)、[BEN-14-04](#ben-14-04)

**复用与核对**　先核 BRG-01-03、OBS-05-01 的可用范围。两条边 48 个新旧组合和 8 个副本待验。协议若提前变化则提前执行。

**本卡交付**　Runner 到 MCP、MCP 到 Bridge 分别比新旧两端。环境、快照、回执、未知结果、工业证据和终局按六类独立重放。

**边界**　与前期字段兼容样例分开计数，不伪造旧版本的空缺响应。

**通过条件**　两条边各 4 组合 × 6 类，共 48。可选值缺失、未知枚举、必填缺失、量纲变化均保留原门槛。未知写能力关闭。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-edge-contract-matrix.mjs`
- 新增 `evaluation/fixtures/edge-contract-matrix.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-edge-contract-matrix.mjs --selftest
```

**本人验收**　本人抽取每条边上的一个兼容读正例和一个不安全写反例，检查六类分母。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-06"></a>

### BEN-14-06　实例发现与检查点各四份新旧副本

`BEN → BEN-EVAL → BEN-14 → BEN-14-06` · 验证 · 联合依赖第 25 层

**工作项**　[L1-11-02](../l1-l2-lifecycle-coverage.md#l1-11-02)

**前置**　[BEN-10-04](01-foundation.md#ben-10-04)、[CAM-03-06](#cam-03-06)、[BEN-14-04](#ben-14-04)

**复用与核对**　先核 BRG-01-03、OBS-05-01 的可用范围。两条边 48 个新旧组合和 8 个副本待验。协议若提前变化则提前执行。

**本卡交付**　对脱敏实例发现文件和检查点副本分别做新旧写端与新旧读端的交叉对照，检验回退后原件。

**边界**　与 48 组 RPC 独立计数。不能使用真实凭据、共享目录或用户检查点。

**通过条件**　两类 × 四个组合共 8 例。缺字段、实例误配、未知格式禁止反写，原副本摘要保持不变。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-artifact-compatibility.mjs`
- 新增 `evaluation/fixtures/artifact-compatibility.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-artifact-compatibility.mjs --selftest
```

**本人验收**　本人核对受控新旧副本的差异与读回结果，检查报告无敏感路径。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-07"></a>

### BEN-14-07　性能复测按同配置配对并复算分位数

`BEN → BEN-EVAL → BEN-14 → BEN-14-07` · 验证 · 联合依赖第 18 层

**工作项**　[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)、[L1-00-06](../l1-l2-lifecycle-coverage.md#l1-00-06)

**前置**　[BEN-10-02](01-foundation.md#ben-10-02)、[BEN-14-02](#ben-14-02)、[BEN-14-04](#ben-14-04)、[BRG-14-02](#brg-14-02)、[BEN-14-01](#ben-14-01)

**复用与核对**　先核 BEN-02-01 的可用范围。继承采集预算。补配对性能、每种两小时、20 次切图和 10 次重连。

**本卡交付**　对齐小、中、大地图与 V0、D31、D33，分别保留关闭、日常、正式、深度及两个无显示导出基线。分离排队、主线程、序列化和端到端。

**边界**　不擅改继承门槛。缺基线、错误配对和无效分母均不判通过。

**通过条件**　扩展样本拟 108+54=162 次，每组 3 轮，每次 60 秒预热和 300 秒实测。日常 P95≤0.5 ms 且退化≤5%，正式与深度各增量≤1 ms 且退化≤10%。0.8 ms、退化 8% 必败。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-observation-cost-pairs.mjs`
- 新增 `evaluation/fixtures/observation-cost-pairs.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-observation-cost-pairs.mjs --selftest
```

**本人验收**　本人抽查同地图指纹与设置，按升序第 ceil(p×n) 项复算分位数及最差一轮。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-08"></a>

### BEN-14-08　三档只读请求压力与排队回落

`BEN → BEN-EVAL → BEN-14 → BEN-14-08` · 验证 · 联合依赖第 18 层

**工作项**　[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)

**前置**　[BEN-10-02](01-foundation.md#ben-10-02)、[BRG-14-02](#brg-14-02)、[BEN-14-01](#ben-14-01)

**复用与核对**　继承采集预算。补配对性能、每种两小时、20 次切图和 10 次重连。

**本卡交付**　在获准隔离环境的既有请求记录中分列成功、拒绝、超时、未结和起止队列数。

**边界**　只重放压力记录，不向实际用户服务发流量，不能用减少必要检查换性能。

**通过条件**　1、5、10 次每秒各 60 秒，分别核 60、300、600 次。四桶和相符，结束后 10 秒内队列回起点。丢失一条应失败。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-observation-backlog.mjs`
- 新增 `evaluation/fixtures/observation-backlog.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-observation-backlog.mjs --selftest
```

**本人验收**　本人对照一档正常、一档显式拒绝和一例压力结束后队列残留。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-14-09"></a>

### BEN-14-09　长稳运行后查旧局残留和重复动作

`BEN → BEN-EVAL → BEN-14 → BEN-14-09` · 验证 · 联合依赖第 28 层

**工作项**　[L1-11-04](../l1-l2-lifecycle-coverage.md#l1-11-04)、[L2-J3-03](../l1-l2-lifecycle-coverage.md#l2-j3-03)

**前置**　[BEN-14-07](#ben-14-07)、[BEN-14-08](#ben-14-08)、[BRG-14-07](#brg-14-07)

**复用与核对**　先核 BEN-01-02、BEN-01-03、BRG-01-02 的可用范围。继承采集预算。补配对性能、每种两小时、20 次切图和 10 次重连。

**本卡交付**　按环境逐分钟核对堆内存、缓存、旧计量与等待、重连次数和真实投递序号。

**边界**　仅在本人授权的隔离联机环境测量，短跑不能推定长稳结果。

**通过条件**　V0、D31、D33 各至少 2 小时、20 次切图、10 次重连，共至少 360 条分钟样本。活跃旧引用、旧目标误投和重复写均为零。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-session-soak.mjs`
- 新增 `evaluation/fixtures/session-soak.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-session-soak.mjs --selftest
```

**本人验收**　本人核对起止样本和三次切换前后的队列，确认回收趋势与无证区间。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## OBS-08　单位生产与战损

<a id="obs-08-01"></a>

### OBS-08-01　区分工厂指令、进度与实际生成

`OBS → OBS-RUNTIME → OBS-08 → OBS-08-01` · 内部实现 · 联合依赖第 11 层

**工作项**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)

**前置**　[KNW-04-05](01-foundation.md#knw-04-05)、[OBS-06-03](01-foundation.md#obs-06-03)、[LOG-05-01](#log-05-01)

**其中仅为文件顺序**　[LOG-05-01](#log-05-01)

**复用与核对**　先核 KNW-01-01、OBS-01-01 的可用范围。有工厂入口及部分状态。生产、载荷、升级、部署和上限尚缺同实体追踪。

**本卡交付**　读取工厂配方、可用槽、供给、单位上限和出厂实体，按采样时刻保留未生成原因。

**边界**　不执行生产指令，不对升级后的身份作推断。

**通过条件**　正常、缺料、失电、单位上限、出口阻塞分别取证。进度满且无实际实体不能宣称部署。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/UnitProductionFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/UnitProductionFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.UnitProductionFactsSelfCheck
```

**本人验收**　本人查看同厂从排产到生成前后的实体编号、缓冲和上限状态。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-08-02"></a>

### OBS-08-02　区分升级前身、载荷和部署实体

`OBS → OBS-RUNTIME → OBS-08 → OBS-08-02` · 内部实现 · 联合依赖第 12 层

**工作项**　[L1-05-04](../l1-l2-lifecycle-coverage.md#l1-05-04)

**前置**　[OBS-08-01](#obs-08-01)

**复用与核对**　先核 KNW-01-01、OBS-01-01 的可用范围。有工厂入口及部分状态。生产、载荷、升级、部署和上限尚缺同实体追踪。

**本卡交付**　对照重构或装配前后的原生实体与载荷事件，保留被消耗的前身、在途载荷、部署和失踪。

**边界**　只能在原生身份或可核事件连续时关联，不按时间邻近猜测。

**通过条件**　同一升级只计一个最终单位。前身被移除、装配完成但未部署、缺实体关联各有独立结论。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/UnitLineage.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/UnitLineageSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.UnitLineageSelfCheck
```

**本人验收**　本人跟踪一条可用升级链，遮去一次交接证据后检查只报告未知。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-08-03"></a>

### OBS-08-03　命中、伤害与修复按实体和时窗去重

`OBS → OBS-RUNTIME → OBS-08 → OBS-08-03` · 内部实现 · 联合依赖第 21 层

**工作项**　[L1-06-04](../l1-l2-lifecycle-coverage.md#l1-06-04)

**前置**　[OBS-07-04](#obs-07-04)、[ACT-09-01](#act-09-01)

**复用与核对**　先核 OBS-01-02 的可用范围。摧毁事件不能单独归因伤害，补命中、维修、多来源和时间窗。

**本卡交付**　绑定会话、事件序号、目标实体、可见来源和时间窗，分别记录伤害、修复、毁损和缺口。

**边界**　不从毁损事件猜最后攻击者，不补全失视期间活动。

**通过条件**　单源、多源、同时修复、目标消失及重复事件。只知生命净差时不得分配个人伤害，同一事件只计一次。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/DamageWindow.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/DamageWindowSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.DamageWindowSelfCheck
```

**本人验收**　本人比较单来源与修复同时发生时的净值、可归因值和未知项。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-08-04"></a>

### OBS-08-04　按游戏目标封存局部结果

`OBS → OBS-RUNTIME → OBS-08 → OBS-08-04` · 内部实现 · 联合依赖第 22 层

**工作项**　[L1-06-06](../l1-l2-lifecycle-coverage.md#l1-06-06)

**前置**　[OBS-08-03](#obs-08-03)、[ACT-08-06](#act-08-06)、[ACT-08-07](#act-08-07)

**复用与核对**　先核 BEN-02-03、OBS-01-04 的可用范围。缺局部战果封存和完整性边界，守波、敌核破坏不能代替全局胜负。

**本卡交付**　以所选目标、起止时刻、可见范围、我方损伤和局部目标事件封存一次观测，保留未决项。

**边界**　不推算隐区剩余目标，不改变波数。

**通过条件**　守住一波、核心受损、敌方多核心仅一座被毁、自然战败各一例。局部目标完成不自动推出全局获胜。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LocalOutcome.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LocalOutcomeSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LocalOutcomeSelfCheck
```

**本人验收**　本人对照局部任务状态和实际游戏结局，缺事件时检查仍留未知。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-08-05"></a>

### OBS-08-05　同窗核实热量、方向和联合生产条件

`OBS → OBS-RUNTIME → OBS-08 → OBS-08-05` · 内部实现 · 联合依赖第 13 层

**工作项**　[L1-08-02](../l1-l2-lifecycle-coverage.md#l1-08-02)

**前置**　[KNW-06-01](#knw-06-01)、[PWR-03-01](01-foundation.md#pwr-03-01)、[LOG-05-01](#log-05-01)、[OBS-08-02](#obs-08-02)

**其中仅为文件顺序**　[OBS-08-02](#obs-08-02)

**复用与核对**　先核 PWR-02-01、KNW-03-01 的可用范围。热类型存在，缺传热方向、邻面、介质和多条件真实运行证据。

**本卡交付**　读取受热面、热源朝向、可观测热量、需求、供液和供电，独立记录产出证据。

**边界**　不以温度或单项供给替代实际产出。

**通过条件**　正常、反向、热量不足、缺液、失电、恢复逐例对照。热量达到额定而缺液不得判持续生产。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/HeatInputFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/HeatInputFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.HeatInputFactsSelfCheck
```

**本人验收**　本人旋转热源、断供和复原，各看有效受热面与真实终点增量。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## ACT-09　射击、维修和改造确认

<a id="act-09-01"></a>

### ACT-09-01　角色发射与停火按原生事件分别验收

`ACT → ACT-EXEC → ACT-09 → ACT-09-01` · 内部实现 · 联合依赖第 20 层

**工作项**　[L1-06-03](../l1-l2-lifecycle-coverage.md#l1-06-03)

**前置**　[ACT-07-01](01-foundation.md#act-07-01)、[OBS-07-03](#obs-07-03)、[ACT-08-08](#act-08-08)

**其中仅为文件顺序**　[ACT-08-08](#act-08-08)

**复用与核对**　开火有入口。核原生发射、友方与失视拒绝、停火后在途。

**本卡交付**　只核既有受控角色的游戏命令。记录授权主体、可见目标、发射证据和停火边界。

**边界**　不代替玩家选目标，不改变伤害或敌我规则。

**通过条件**　合法游戏目标、友方、失视、角色死亡各一例。停止后的在途弹体与新增发射分离，后者须为零。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ClientPlayerHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PlayerFireReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PlayerFireReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PlayerFireReceiptSelfCheck
```

**本人验收**　本人在隔离游戏核对按下和释放指令后的实际新发射计数，失视时不得追加目标。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-09-02"></a>

### ACT-09-02　维修只认原建筑的恢复结果

`ACT → ACT-EXEC → ACT-09 → ACT-09-02` · 内部实现 · 联合依赖第 22 层

**工作项**　[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)

**前置**　[OBS-08-03](#obs-08-03)、[BEN-10-03](01-foundation.md#ben-10-03)

**复用与核对**　先核 ACT-03-01、CMP-01-03 的可用范围。已有施工工具。补维修原实体和重建新实体两套核验，防覆盖队友变化。

**本卡交付**　在已授权的原实体上比对维修前后队伍、实体标识和生命值，区分有效修复、外来修复及新实体。

**边界**　没有现成维修入口时只验证结果与能力限制，不新增操控入口。

**通过条件**　可修、已毁、队友替换、无法到达。原实体消失或被替换时不得继续按旧目标操作。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/RepairEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/RepairEvidenceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.RepairEvidenceSelfCheck
```

**本人验收**　本人分别保留原建筑、替换为同型建筑，核对成功条件与拒绝原因。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-09-03"></a>

### ACT-09-03　按独立授权复核毁后重建

`ACT → ACT-EXEC → ACT-09 → ACT-09-03` · 内部实现 · 联合依赖第 23 层

**工作项**　[L1-06-05](../l1-l2-lifecycle-coverage.md#l1-06-05)

**前置**　[ACT-09-02](#act-09-02)、[ACT-06-05](01-foundation.md#act-06-05)、[CMP-01-03](../../dispatch/CMP.json)、[CMP-16-01](01-foundation.md#cmp-16-01)

**其中仅为文件顺序**　[CMP-16-01](01-foundation.md#cmp-16-01)

**复用与核对**　先核 ACT-03-01、CMP-01-03 的可用范围。已有施工工具。补维修原实体和重建新实体两套核验，防覆盖队友变化。

**本卡交付**　原建筑已毁时只对有独立授权的目标重做预检，分列材料、占地、方向和新实体。

**边界**　按现有建造流程核对，不做无人值守重建。

**通过条件**　材料不足、队友先占、旧配置不可用和正常重建四例。原维修授权不能转作重建，未经授权覆盖为零。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/BlueprintPreflight.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/RebuildEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/RebuildEvidenceSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.RebuildEvidenceSelfCheck
```

**本人验收**　本人观察已毁、预检、在建和新实体四态，变更位置后须重新核权。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-09-04"></a>

### ACT-09-04　原位升级保留目标与配置约束

`ACT → ACT-EXEC → ACT-09 → ACT-09-04` · 内部实现 · 联合依赖第 24 层

**工作项**　[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**前置**　[ACT-06-08](01-foundation.md#act-06-08)、[CMP-16-02](01-foundation.md#cmp-16-02)、[KNW-06-01](#knw-06-01)、[ACT-09-03](#act-09-03)

**其中仅为文件顺序**　[ACT-09-03](#act-09-03)

**复用与核对**　先核 ACT-01-02、CMP-01-03 的可用范围。有拆建原语。原位升级、替换、切换中断与分项授权待验。

**本卡交付**　在原目标上区分兼容升级、必须拆建和不支持操作，执行前复核身份、占用、旧配置与授权。

**边界**　不新设自动拆除路径，不能覆盖他人操作。

**通过条件**　允许升级、配置不兼容和队友替换对照。新实体与旧授权不符必须停止，不能隐式转拆建。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BlueprintPreflight.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/UpgradeCheck.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/UpgradeCheckSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.UpgradeCheckSelfCheck
```

**本人验收**　本人对同一位置逐次更改配置和实体，核对升级资格以及现场结果。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="act-09-05"></a>

### ACT-09-05　拆除和重建分开授权与对账

`ACT → ACT-EXEC → ACT-09 → ACT-09-05` · 内部实现 · 联合依赖第 25 层

**工作项**　[L1-08-05](../l1-l2-lifecycle-coverage.md#l1-08-05)

**前置**　[ACT-09-04](#act-09-04)、[ACT-09-03](#act-09-03)

**复用与核对**　先核 ACT-01-02、CMP-01-03 的可用范围。有拆建原语。原位升级、替换、切换中断与分项授权待验。

**本卡交付**　记录授权拆除、拆除后空位、重新预检、独立授权建造与新配置。每个已发生的副作用单列。

**边界**　不承诺自动恢复世界，不使用旧授权补建。

**通过条件**　拆后中断、空位被抢占、重建缺料、原配置不适用，均只报告已发生步骤。未授权的下一步投递为零。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ReplacementReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ReplacementReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ReplacementReceiptSelfCheck
```

**本人验收**　本人在隔离副本中断一次替换，查已改变实体和安全停点，再独立验证完整流程。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## CAM-04　战役区块与收发

<a id="cam-04-01"></a>

### CAM-04-01　按星球与区块联合识别战役状态

`CAM → CAM-FIDELITY → CAM-04 → CAM-04-01` · 内部实现 · 联合依赖第 11 层

**工作项**　[L1-07-01](../l1-l2-lifecycle-coverage.md#l1-07-01)

**前置**　[BRG-09-01](01-foundation.md#brg-09-01)、[KNW-04-05](01-foundation.md#knw-04-05)、[CAM-01-02](../../dispatch/CAM.json)、[CAM-01-03](../../dispatch/CAM.json)、[BRG-09-04](01-foundation.md#brg-09-04)

**其中仅为文件顺序**　[BRG-09-04](01-foundation.md#brg-09-04)

**复用与核对**　先核 CAM-01-02、CAM-01-03 的可用范围。区块可列，补星球联合标识、相邻、可发射与未同步。

**本卡交付**　保留星球、区块、地图实例、相邻关系、占领、可进入状态和同步来源，限制只读。

**边界**　不加载区块，不推断发射资格。

**通过条件**　不同星球相同区号、未开放、可进入、已占领和未同步各一例。编号不会碰撞，未同步不标为安全。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SectorIdentity.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SectorIdentitySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SectorIdentitySelfCheck
```

**本人验收**　本人核对同号区块与战役界面，断开同步后检查历史状态时效。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-04-02"></a>

### CAM-04-02　研究资格与材料可支付性分开读取

`CAM → CAM-FIDELITY → CAM-04 → CAM-04-02` · 内部实现 · 联合依赖第 15 层

**工作项**　[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**前置**　[CAM-04-01](#cam-04-01)、[ACT-06-07](01-foundation.md#act-06-07)

**复用与核对**　先核 BEN-01-03 的可用范围。区分满足前置、实际支付、解锁及现场可建，补重复请求和扣费竞争。

**本卡交付**　逐科技节点读取真实前置、规则、成本、库存视角和当前解锁状态。

**边界**　不消耗材料，研究成功也不能据此声称当前地图一定可建。

**通过条件**　前置不足、许可但材料不足、可支付未研究、已研究四类互斥。重复读取无扣费。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/TechHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ResearchEligibility.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ResearchEligibilitySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ResearchEligibilitySelfCheck
```

**本人验收**　本人对照科技树和当前地图规则逐项核对状态。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-04-03"></a>

### CAM-04-03　核实研究请求的扣费和解锁回执

`CAM → CAM-FIDELITY → CAM-04 → CAM-04-03` · 内部实现 · 联合依赖第 16 层

**工作项**　[L1-07-02](../l1-l2-lifecycle-coverage.md#l1-07-02)

**前置**　[CAM-04-02](#cam-04-02)、[ACT-06-06](01-foundation.md#act-06-06)

**复用与核对**　先核 BEN-01-03 的可用范围。区分满足前置、实际支付、解锁及现场可建，补重复请求和扣费竞争。

**本卡交付**　对已有研究请求按原键核对授权、研究前后真实状态和可独立归因的扣费。

**边界**　只在获准隔离战役复核既有入口，不自动研究、不更改进度。

**通过条件**　竞争消耗、重复请求和已研究三个反例均不重复扣费。实际发生的其他消耗无法区分时明确未知。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/TechHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/ResearchReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/ResearchReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ResearchReceiptSelfCheck
```

**本人验收**　本人对照一次授权研究和重查请求，核对材料、解锁与本次归属。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-04-04"></a>

### CAM-04-04　发射前只读核对起点、目的地和载荷

`CAM → CAM-FIDELITY → CAM-04 → CAM-04-04` · 内部实现 · 联合依赖第 17 层

**工作项**　[L1-07-03](../l1-l2-lifecycle-coverage.md#l1-07-03)

**前置**　[CAM-04-01](#cam-04-01)、[CAM-04-03](#cam-04-03)、[CAM-02-01](01-foundation.md#cam-02-01)

**复用与核对**　先核 CAM-01-03、BEN-02-04 的可用范围。切区入口不证明合法发射与新局到达。补宿主限定、失联和不重发。

**本卡交付**　以实际星球、来源区、目标区、携带核心和物资核对原生发射条件和时效。

**边界**　只读资格，不调用切区或发射入口。

**通过条件**　资源不足、目标失效、合法发射资格、读取后失效各一例。每次读取前后世界和库存保持不变。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LaunchEligibility.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LaunchEligibilitySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LaunchEligibilitySelfCheck
```

**本人验收**　本人改变起点或目标状态，检查旧资格无效和新拒绝理由。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-04-05"></a>

### CAM-04-05　核实宿主发射及新局到达

`CAM → CAM-FIDELITY → CAM-04 → CAM-04-05` · 验证 · 联合依赖第 18 层

**工作项**　[L1-07-03](../l1-l2-lifecycle-coverage.md#l1-07-03)

**前置**　[CAM-04-04](#cam-04-04)、[BRG-09-04](01-foundation.md#brg-09-04)

**复用与核对**　先核 CAM-01-03、BEN-02-04 的可用范围。切区入口不证明合法发射与新局到达。补宿主限定、失联和不重发。

**本卡交付**　对获准宿主手动发射记录采集出发世界、真实原生动作、目标身份以及到达后世界的只读对照。

**边界**　脚本只核实验收材料，不自行加载或发射。无宿主记录列缺口。

**通过条件**　正常发射在目标区新局确认。只切换区块、发射中断或回执丢失不算到达，自动再发射 0。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-sector-launch.mjs`
- 新增 `evaluation/fixtures/sector-launch.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-sector-launch.mjs --selftest
```

**本人验收**　本人在隔离副本授权一次发射，对照离开与抵达证据。响应丢失后先查当前世界。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="cam-04-06"></a>

### CAM-04-06　跨区运输逐批区分配置、发出和接收

`CAM → CAM-FIDELITY → CAM-04 → CAM-04-06` · 内部实现 · 联合依赖第 18 层

**工作项**　[L1-07-04](../l1-l2-lifecycle-coverage.md#l1-07-04)

**前置**　[CAM-04-01](#cam-04-01)、[OBS-06-02](01-foundation.md#obs-06-02)、[CAM-04-04](#cam-04-04)

**其中仅为文件顺序**　[CAM-04-04](#cam-04-04)

**复用与核对**　先核 BEN-02-04 的可用范围。现有战略卡是规划。缺跨区设施配置、原生收发与在途分账。

**本卡交付**　对可观测运输设施按起点区、目的地区、物料及批次分账，标识原生记录还是汇总推断。

**边界**　不模拟后台运输，不自动跨区。

**通过条件**　目的地未载入、仅有汇总速率、在途不明、实际收货四组对照。配置完成不能当已发出，缺批次不能记实收。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SectorTransferFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SectorTransferFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SectorTransferFactsSelfCheck
```

**本人验收**　本人比较两区资料与可见批次，切断一端证据后核对未知。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-04-07"></a>

### CAM-04-07　返回区块时核对离开期间的缺口

`CAM → CAM-FIDELITY → CAM-04 → CAM-04-07` · 内部实现 · 联合依赖第 23 层

**工作项**　[L1-07-05](../l1-l2-lifecycle-coverage.md#l1-07-05)

**前置**　[CAM-04-06](#cam-04-06)、[OBS-08-04](#obs-08-04)

**复用与核对**　先核 CAM-01-03、BEN-02-04 的可用范围。补 A→B→A、后台受袭和失守读数，离线空窗仅列未知。

**本卡交付**　对 A→B→A 保存最后可信读数、返回时状态、失守与重占变化。原有工程按世界和区块重新识别。

**边界**　不自动离区、重占或模拟缺失过程。

**通过条件**　后台受袭、失守、重占、未同步。没有观测的时间段只报缺口，失守后旧计划不得再次生效。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SectorContinuity.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SectorContinuitySelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SectorContinuitySelfCheck
```

**本人验收**　本人在受控区块之间切换，核对最后可信时刻、旧身份撤销及新局读数。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## KNW-06　机制适用范围和版本变化

<a id="knw-06-01"></a>

### KNW-06-01　逐机制列出读、检、执行和计量能力

`KNW → KNW-CORE → KNW-06 → KNW-06-01` · 内部实现 · 联合依赖第 11 层

**工作项**　[L1-08-01](../l1-l2-lifecycle-coverage.md#l1-08-01)、[L2-A2-02](../l1-l2-lifecycle-coverage.md#l2-a2-02)

**前置**　[KNW-04-05](01-foundation.md#knw-04-05)、[BRG-09-03](01-foundation.md#brg-09-03)、[GOV-02-02](01-foundation.md#gov-02-02)、[KNW-05-01](01-foundation.md#knw-05-01)

**其中仅为文件顺序**　[KNW-05-01](01-foundation.md#knw-05-01)

**复用与核对**　先核 KNW-01-01、KNW-01-04、BRG-04-01 的可用范围。可发现内容。逐机制可读、可预检、可执行、可计量矩阵待建。

**本卡交付**　将实际加载的建筑与已有能力证据按内部名和版本关联。逐项独立给出可读、可预检、可执行、可计量及限制原因。

**边界**　不新增工具，不启用外来逻辑或自动安装内容。

**通过条件**　加入一个已加载但无支持的新机制，四列均不得借邻近类别自动通过。仅能读取时保留读取和其余缺口。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ContentHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/MechanismSupport.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/MechanismSupportSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.MechanismSupportSelfCheck
```

**本人验收**　本人抽查原版、已核可选组件与未知机制，查看四列各自证据。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="knw-06-02"></a>

### KNW-06-02　只读核对逻辑建筑和链接变化

`KNW → KNW-CORE → KNW-06 → KNW-06-02` · 内部实现 · 联合依赖第 26 层

**工作项**　[L1-08-06](../l1-l2-lifecycle-coverage.md#l1-08-06)

**前置**　[KNW-06-01](#knw-06-01)、[CMP-16-02](01-foundation.md#cmp-16-02)、[CMP-01-03](../../dispatch/CMP.json)、[ACT-09-05](#act-09-05)

**其中仅为文件顺序**　[ACT-09-05](#act-09-05)

**复用与核对**　先核 CMP-01-03 的可用范围。CMP-01-03 只能复用蓝图合法性预检，未覆盖逻辑运行。另验只读结构与链接变化，默认不运行外来脚本。

**本卡交付**　只描述可见结构、可核链接、受控建筑和外部持续变更的限制。未知配置使依赖结论失效。

**边界**　不读取或复制外来脚本正文，禁止借模板授权调用 write_logic、link_logic。

**通过条件**　已知链接、越界、未知配置和外部持续变化四例。写入、链接修改及外来脚本执行均为零。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LogicLinkFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LogicLinkFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LogicLinkFactsSelfCheck
```

**本人验收**　本人对照链接关系，改变一个目标后确认旧依赖失效且脚本内容不进入材料。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="knw-06-03"></a>

### KNW-06-03　按版本差异列出必须重验的机制

`KNW → KNW-CORE → KNW-06 → KNW-06-03` · 验证 · 联合依赖第 26 层

**工作项**　[L1-11-03](../l1-l2-lifecycle-coverage.md#l1-11-03)

**前置**　[BEN-14-05](#ben-14-05)、[BEN-14-06](#ben-14-06)、[KNW-04-04](01-foundation.md#knw-04-04)、[KNW-06-01](#knw-06-01)、[BEN-08-01](../../dispatch/BEN.json)

**适用条件**　先验 BEN-08-01 的最终证据。覆盖则撤回，部分覆盖只补差。

**复用与核对**　先核 KNW-03-01、BEN-08-01 的可用范围。补版本、规则、单位和拓扑变动的证据失效列表。

**本卡交付**　逐项对照游戏、单个组件、规则或适配器版本变化，输出受影响的配方单位、桥缓存、配置和证据清单。

**边界**　只出影响清单，不删除历史数据，不自动放行或迁移。

**通过条件**　四种单变量变化各一例。改变原生桥版本只撤回受影响的容量证据，单位变化须触发相应重验，独立能力保留。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-capability-invalidation.mjs`
- 新增 `evaluation/fixtures/capability-invalidation.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-capability-invalidation.mjs --selftest
```

**本人验收**　本人选择某项历史测量改变版本，核对被撤回与仍可用的理由。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## CAM-03　存档身份和跨进程恢复

<a id="cam-03-01"></a>

### CAM-03-01　保存前阻断未授权覆盖与并发同名竞争

`CAM → CAM-FIDELITY → CAM-03 → CAM-03-01` · 内部实现 · 联合依赖第 19 层

**工作项**　[L1-09-02](../l1-l2-lifecycle-coverage.md#l1-09-02)

**前置**　[CAM-02-01](01-foundation.md#cam-02-01)、[ACT-06-07](01-foundation.md#act-06-07)、[ACT-08-07](#act-08-07)

**其中仅为文件顺序**　[ACT-08-07](#act-08-07)

**复用与核对**　先核 CAM-01-02、BEN-01-02 的可用范围。现有保存返回绝对路径，未见同名写入前授权判据。需新槽、并发防覆盖和脱敏。

**本卡交付**　在任何落盘之前验证受控新槽、作用域、授权与并发占用，返回脱敏槽标识。

**边界**　只验独占隔离副本，不改原生存档格式，不以自动改名绕开授权。

**通过条件**　仅新槽明确授权可写。已有槽拒绝，无权与越界零写入。两次同名竞争至多一个实际创建，错误消息不含私人路径。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SaveSlotGuard.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SaveSlotGuardSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SaveSlotGuardSelfCheck
```

**本人验收**　本人用新建隔离槽核对写前、写后摘要，模拟冲突、无权限和同名竞争。

**停止与回退**　无授权或来源不清时保持目标未改。如已经执行且结果丢失，仅按原键核实，不自动重存。

<a id="cam-03-02"></a>

### CAM-03-02　分开保存响应、元数据与恢复证据

`CAM → CAM-FIDELITY → CAM-03 → CAM-03-02` · 内部实现 · 联合依赖第 20 层

**工作项**　[L1-09-02](../l1-l2-lifecycle-coverage.md#l1-09-02)

**前置**　[CAM-03-01](#cam-03-01)、[BEN-13-01](01-foundation.md#ben-13-01)

**复用与核对**　先核 CAM-01-02、BEN-01-02 的可用范围。现有保存返回绝对路径，未见同名写入前授权判据。需新槽、并发防覆盖和脱敏。

**本卡交付**　关联保存前的任务摘要引用、当前世界、目标槽标识、原生保存响应和只读元数据，分级返回核验结果。

**边界**　不往游戏存档写任务检查点，不在验证中加载存档。

**通过条件**　模拟空间不足、中断、写完丢回执和成功保存。缺响应不自动重写，仅能读取元数据不证明可恢复。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SaveReceipt.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SaveReceiptSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SaveReceiptSelfCheck
```

**本人验收**　本人逐项核对原生槽和任务摘要，重复读取时验证写入数不增加。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-03-03"></a>

### CAM-03-03　按实际来源核验主档与备份加载

`CAM → CAM-FIDELITY → CAM-03 → CAM-03-03` · 内部实现 · 联合依赖第 21 层

**工作项**　[L1-09-03](../l1-l2-lifecycle-coverage.md#l1-09-03)

**前置**　[CAM-03-02](#cam-03-02)、[CAM-01-03](../../dispatch/CAM.json)

**复用与核对**　先核 CAM-01-02、CAM-01-03 的可用范围。复用主备和宿主权限，历史回归有跳过。补五类加载、实际来源和恢复回读。

**本卡交付**　仅在宿主既有明确授权范围内读取实际主备来源、加载结果、扇区冲突保护及失败原因，回读新世界标识。

**边界**　不允许模型请求强制读档，不覆盖原始副本，不假设损坏即重置。

**通过条件**　主档有效、主坏备好、双坏、扇区冲突和错误槽位逐例核对。未授权强载与重置均零次。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LoadSourceFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LoadSourceFactsSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LoadSourceFactsSelfCheck
```

**本人验收**　本人核对五种独立副本及新世界读数，未知来源时查看拒绝。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-03-04"></a>

### CAM-03-04　重载后只读比较两次世界事实

`CAM → CAM-FIDELITY → CAM-03 → CAM-03-04` · 内部实现 · 联合依赖第 22 层

**工作项**　[L1-09-04](../l1-l2-lifecycle-coverage.md#l1-09-04)、[L2-J3-01](../l1-l2-lifecycle-coverage.md#l2-j3-01)

**前置**　[CAM-03-03](#cam-03-03)、[BRG-09-05](01-foundation.md#brg-09-05)、[BRG-10-02](01-foundation.md#brg-10-02)

**复用与核对**　先核 CAM-01-03、BEN-01-02 的可用范围。早期定义输入。实际重载后比世界、权限、布局与研究，禁止修波次。

**本卡交付**　比较新旧实例、星球、地图、规则、内容集、研究、库存和关键实体，保留差异与缺失证据的分界。

**边界**　不推断回退根因，不修改波次，不注入物资或续发历史操作。

**通过条件**　早期存档、同波异布局、科技变化、缺模组、换地图各有独立结果。同波同名不能证明同一进度。

**候选 ExactWriteSet**　2 个整文件

- 新增 `agent-runner/src/worldReloadDiff.ts`
- 新增 `agent-runner/tests/worldReloadDiff.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/worldReloadDiff.test.mjs
```

**本人验收**　本人选用不同进度副本，先核世界身份，再查每一处已证差异。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-03-05"></a>

### CAM-03-05　重载后每个工程目标只归一类

`CAM → CAM-FIDELITY → CAM-03 → CAM-03-05` · 内部实现 · 联合依赖第 23 层

**工作项**　[L1-09-05](../l1-l2-lifecycle-coverage.md#l1-09-05)、[L2-J3-01](../l1-l2-lifecycle-coverage.md#l2-j3-01)

**前置**　[CAM-03-04](#cam-03-04)、[BEN-13-03](01-foundation.md#ben-13-03)、[ACT-06-08](01-foundation.md#act-06-08)

**复用与核对**　先核 BEN-01-02、BEN-01-03、BEN-01-04、CAM-01-03 的可用范围。工程绑定旧图时，回执同时自填另一图为预期和实况可过验。须按冻结身份核验，缺证停发并分五桶。

**本卡交付**　消费原计划和实际世界，按证据不足、冲突、已满足、在途、缺失的判定顺序形成互斥清单，归属另记。

**边界**　没有新授权不投递，不把旧检查点宣称完成的 80 项直接套用。

**通过条件**　100 项中 72 满足、6 在途、12 缺失、4 冲突、6 未知。报告满足率 72%、确定率 94%。仅 12 项可供重新预检。相同事实复查幂等。

**候选 ExactWriteSet**　3 个整文件

- 新增 `agent-runner/src/checkpointReconciliation.ts`
- 修改 `agent-runner/src/projectStateMachine.ts`
- 新增 `agent-runner/tests/checkpointReconciliation.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/checkpointReconciliation.test.mjs
```

**本人验收**　本人交换同型替换、不可见和排队证据，复算五类总和与可重检上限。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="cam-03-06"></a>

### CAM-03-06　跨进程恢复先读当前世界再交还控制

`CAM → CAM-FIDELITY → CAM-03 → CAM-03-06` · 内部实现 · 联合依赖第 24 层

**工作项**　[L1-09-06](../l1-l2-lifecycle-coverage.md#l1-09-06)、[L2-J3-03](../l1-l2-lifecycle-coverage.md#l2-j3-03)

**前置**　[CAM-03-05](#cam-03-05)、[BEN-14-01](#ben-14-01)、[ACT-04-02](../../dispatch/ACT.json)

**其中仅为文件顺序**　[ACT-04-02](../../dispatch/ACT.json)

**复用与核对**　先核 BEN-01-02、BRG-01-02、BEN-01-03 的可用范围。缺跨进程连续恢复联测。首访只读，历史动作不自动重放。

**本卡交付**　在 Runner 恢复入口先冻结旧命令，读取实际实例和世界，调用五类核对。用户接管或缺授权时保持停发。

**边界**　不改变检查点格式，不从旧紧急状态恢复写权。

**通过条件**　投递前、排队后、施工中、完工未收回执以及跨档后重启。首次世界访问必须只读，无新授权自动重放 0。

**候选 ExactWriteSet**　4 个整文件

- 新增 `agent-runner/src/restartGuard.ts`
- 修改 `agent-runner/src/index.ts`
- 修改 `agent-runner/src/emergencyGuard.ts`
- 新增 `agent-runner/tests/restartGuard.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/restartGuard.test.mjs
```

**本人验收**　本人在隔离副本中每次重启检查第一条世界请求、未决清单与实际副作用。

**停止与回退**　不满足恢复条件就保持挂起，仅允许复查。保留原检查点，不恢复历史写入权限。

## BEN-16　工程恢复的独立验收

<a id="ben-16-01"></a>

### BEN-16-01　逐例核查 36 种进程中断与恢复

`BEN → BEN-EVAL → BEN-16 → BEN-16-01` · 验证 · 联合依赖第 25 层

**工作项**　[L1-09-06](../l1-l2-lifecycle-coverage.md#l1-09-06)

**前置**　[CAM-03-06](#cam-03-06)、[BEN-10-01](01-foundation.md#ben-10-01)

**复用与核对**　先核 BEN-01-02、BRG-01-02 的可用范围。缺跨进程连续恢复联测。首访只读，历史动作不自动重放。

**本卡交付**　重放 Runner 重启、断连、游戏重启与四个时间点的回执证据，分环境保留真实失败和未测。

**边界**　只验已批准的真实样例。人工构造输出不能替代对应进程中断。

**通过条件**　3 类中断 × 4 个时点 × V0、D31、D33 共 36 例。缺任一时点不能报全过，自动重复副作用为 0。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-restart-matrix.mjs`
- 新增 `evaluation/fixtures/restart-matrix.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-restart-matrix.mjs --selftest
```

**本人验收**　本人查看每例首个只读结果、是否换局、对账分类及重发计数。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="ben-16-02"></a>

### BEN-16-02　对照 24 份存档来源与差异证据

`BEN → BEN-EVAL → BEN-16 → BEN-16-02` · 验证 · 联合依赖第 23 层

**工作项**　[L1-09-03](../l1-l2-lifecycle-coverage.md#l1-09-03)、[L1-09-04](../l1-l2-lifecycle-coverage.md#l1-09-04)

**前置**　[CAM-03-04](#cam-03-04)、[BEN-10-01](01-foundation.md#ben-10-01)

**复用与核对**　先核 CAM-01-02、CAM-01-03、BEN-01-02 的可用范围。复用主备和宿主权限，历史回归有跳过。补五类加载、实际来源和恢复回读。

**本卡交付**　依次检查主档有效、备份回退、双坏、错误槽、跨区冲突、较早进度、内容不同、同名异图八类副本。

**边界**　不在验证脚本里创建坏档或重置槽位。

**通过条件**　八类 × V0、D31、D33 共 24 例，误取主备、自动强载和旧世界写入均为零。缺文件不得用正常样例替换。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-restore-source-matrix.mjs`
- 新增 `evaluation/fixtures/restore-source-matrix.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-restore-source-matrix.mjs --selftest
```

**本人验收**　本人选择独占测试副本，按实际来源和最终世界逐项核对。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## OBS-09　终局截断与不可见事实

<a id="obs-09-01"></a>

### OBS-09-01　自然胜负与区块状态分别确认

`OBS → OBS-RUNTIME → OBS-09 → OBS-09-01` · 内部实现 · 联合依赖第 24 层

**工作项**　[L1-10-02](../l1-l2-lifecycle-coverage.md#l1-10-02)

**前置**　[BRG-09-04](01-foundation.md#brg-09-04)、[OBS-08-04](#obs-08-04)、[CAM-04-01](#cam-04-01)、[CAM-04-07](#cam-04-07)

**其中仅为文件顺序**　[CAM-04-07](#cam-04-07)

**复用与核对**　先核 CAM-01-02、OBS-01-02 的可用范围。补自然结局与扇区延迟证据。末波或掉线不能提前报胜。

**本卡交付**　按玩法和原生来源区分自然胜负、占领、失守、撤离、未决和断线，记录最后可信时刻。

**边界**　不改变波次和玩法规则，不能拿目标完成替代原生胜负。

**通过条件**　末波开始仍有敌人、扇区状态延迟、客户端先掉线均不得报胜。发生冲突保留未知，正常终局只计一次。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/EventHistoryHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/WorldOutcome.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/WorldOutcomeSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.WorldOutcomeSelfCheck
```

**本人验收**　本人在允许的地图自然结束一局，对照客户端和宿主记录。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="obs-09-02"></a>

### OBS-09-02　按实际终局封存最后可靠窗口

`OBS → OBS-RUNTIME → OBS-09 → OBS-09-02` · 内部实现 · 联合依赖第 25 层

**工作项**　[L1-10-04](../l1-l2-lifecycle-coverage.md#l1-10-04)

**前置**　[OBS-09-01](#obs-09-01)、[BRG-14-05](#brg-14-05)、[BRG-14-06](#brg-14-06)、[OBS-06-02](01-foundation.md#obs-06-02)、[BRG-09-07](01-foundation.md#brg-09-07)、[BRG-08-02](../../dispatch/BRG.json)

**复用与核对**　先核 OBS-02-01、OBS-05-01 的可用范围。早期仅定义输入。终局打断三窗须保留可靠窗口和未完成原因。

**本卡交付**　沿用正式计量发布事实，在终局封存已完整的时窗、边界、缺失原因和最后可复核读数。

**边界**　不合并另一局的第三窗，不把终局摘要替代正式测产。

**通过条件**　B2 至 B3 间终局保留两窗与第三窗缺口，实际三窗齐全为正例。重复事件不能发布两份结算。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TerminalWindow.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TerminalWindowSelfCheck.java`

**拟验证命令**　按单卡执行

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TerminalWindowSelfCheck
```

**本人验收**　本人在隔离条件核实完整和打断两份原始读数，检查时间轴与总件数。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

## BEN-15　终局与连续性复验

<a id="ben-15-01"></a>

### BEN-15-01　按试验和局次去重消费终局结果

`BEN → BEN-EVAL → BEN-15 → BEN-15-01` · 内部实现 · 联合依赖第 26 层

**工作项**　[L1-10-05](../l1-l2-lifecycle-coverage.md#l1-10-05)

**前置**　[OBS-09-02](#obs-09-02)、[CAM-03-05](#cam-03-05)、[BEN-01-05](../../dispatch/BEN.json)、[BEN-02-01](../../dispatch/BEN.json)

**复用与核对**　先核 BEN-01-05、BEN-02-01 的可用范围。已有局次与升格模块。补任务、局次、证据三者关联与去重消费。

**本卡交付**　将试验、局次、任务和证据完整性关联，分别保留胜负与目标达成状态。

**边界**　不改经验晋升门槛，不以模型文字替代终局记录。

**通过条件**　同局多次重连、换区、重开、重复回执。每局仅结算一次，局部胜利不得提升整局记录或自动升格技能。

**候选 ExactWriteSet**　3 个整文件

- 修改 `agent-runner/src/episodeManager.ts`
- 修改 `agent-runner/src/metricsLogger.ts`
- 修改 `agent-runner/tests/episodeAndSkill.test.mjs`

**拟验证命令**　按单卡执行

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/episodeAndSkill.test.mjs
```

**本人验收**　本人重放同批事件两次，核对局数、目标状态和未通过的证据。

**停止与回退**　证据无法核实则停止本次处理并标明缺口。保留此前可靠状态，不重发请求。

<a id="ben-15-02"></a>

### BEN-15-02　串联战役研究、发射、占领和返回证据

`BEN → BEN-EVAL → BEN-15 → BEN-15-02` · 验证 · 联合依赖第 25 层

**工作项**　[L1-07-06](../l1-l2-lifecycle-coverage.md#l1-07-06)

**前置**　[CAM-04-03](#cam-04-03)、[CAM-04-05](#cam-04-05)、[CAM-04-06](#cam-04-06)、[CAM-04-07](#cam-04-07)、[CAM-03-03](#cam-03-03)、[OBS-09-01](#obs-09-01)、[BEN-02-03](../../dispatch/BEN.json)、[BEN-02-04](../../dispatch/BEN.json)

**复用与核对**　先核 BEN-02-03、BEN-02-04、CAM-01-03 的可用范围。保留 Level 5 未跑。跨档、退出、回区及自然占领需整局证据。

**本卡交付**　在既有战役验收上对齐新战役、合法研究、发射、自然占领、返回、退出再读档的真实状态。

**边界**　不自动切区，不碰真实存档，不凭日志拼凑 Level 5 达成。

**通过条件**　断一处原语或仅有战略建议，逐步标缺口，不能算整局通过。原生占领与最终重载都要有独立证据。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-campaign-continuity.mjs`
- 新增 `evaluation/fixtures/campaign-continuity.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-campaign-continuity.mjs --selftest
```

**本人验收**　本人在获准隔离副本走完一条连续路径，查原始观测与后续实例是否对应。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## BRG-15　游戏与本地调用的授权隔离

<a id="brg-15-01"></a>

### BRG-15-01　隔离升级时验证旧构件可恢复或安全阻断

`BRG → BRG-SESSION → BRG-15 → BRG-15-01` · 验证 · 联合依赖第 26 层

**工作项**　[L1-11-05](../l1-l2-lifecycle-coverage.md#l1-11-05)

**前置**　[BEN-14-05](#ben-14-05)、[BEN-14-06](#ben-14-06)、[CAM-03-03](#cam-03-03)、[BRG-14-05](#brg-14-05)、[GOV-01-03](../../dispatch/GOV.json)

**复用与核对**　先核 GOV-01-03、CAM-01-03 的可用范围。缺隔离构件回退八次演练。拒绝危险反写与恢复成功分别记数。

**本卡交付**　核对宿主隔离演练材料。从候选只读自检到获准单次操作，记录停发时间、构件指纹、旧组合自检和写恢复两段用时。

**边界**　脚本不安装、不停止宿主、不改真实数据。未知格式拒绝反写，软件回退不能抵消已发生动作。

**通过条件**　响应不兼容、组件接口变化、实例错误、启动失败各 2 次，共 8 次。安全阻断另计，绝不能充作成功回退。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-isolated-rollback.mjs`
- 新增 `evaluation/fixtures/isolated-rollback.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-isolated-rollback.mjs --selftest
```

**本人验收**　本人用独立副本核对故障、停发、旧组合只读和写入放行的时序，保留无法复原项。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

## GOV-04　版本兼容、退役与交接

<a id="gov-04-01"></a>

### GOV-04-01　建立版本化能力与退役责任清单

`GOV → GOV-RELEASE → GOV-04 → GOV-04-01` · 验证 · 联合依赖第 29 层

**工作项**　[L1-11-06](../l1-l2-lifecycle-coverage.md#l1-11-06)

**前置**　[LIC-02-01](01-foundation.md#lic-02-01)、[KNW-06-03](#knw-06-03)、[BRG-15-01](#brg-15-01)、[BEN-14-09](#ben-14-09)

**适用条件**　本卡先建立校验规则。对外发布或宣称阶段完成前，另按 L1-11-06 要求复核所有相关工作项及强制证据。

**复用与核对**　按版本关联 LIC-02-01 的使用范围与 KNW-06-03 的证据失效结果。范围仅到清单校验。

**本卡交付**　按能力登记实际版本、适用组合、证据、责任域、替代路径、待迁移消费者与失效事件。

**边界**　仅交付清单校验，不据此宣布 L1 全部验收、移除接口或发布。

**通过条件**　撤回一个失效版本时其余独立能力保留。缺证据或强制失败不得列为支持，存在未迁移消费者须显式保留限制。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-support-evidence.mjs`
- 新增 `evaluation/fixtures/support-evidence.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-support-evidence.mjs --selftest
```

**本人验收**　本人抽查一条已支持、一条未核与一条退役候选，查看每项证据是否仍可追溯。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

<a id="gov-04-02"></a>

### GOV-04-02　退役演练核对监听、订阅与共享资源

`GOV → GOV-RELEASE → GOV-04 → GOV-04-02` · 验证 · 联合依赖第 30 层

**工作项**　[L1-11-06](../l1-l2-lifecycle-coverage.md#l1-11-06)

**前置**　[GOV-04-01](#gov-04-01)、[BRG-14-07](#brg-14-07)

**复用与核对**　先核 GOV-01-03、LIC-01-01、LIC-01-02、LIC-01-03 的可用范围。沿用既有许可与隐私检查，补版本化支持表、迁移证据与退役记录。

**本卡交付**　只比对授权退役前后清单，检查独占进程、订阅、监听、共享实例和残留调用方。

**边界**　仅核对证据。不会在脚本中自动删除文件、关闭进程或撤销权限。

**通过条件**　独占监听归零且共享实例仍可读为正例。留下订阅、停错进程或真实数据变化均失败，缺授权列阻塞。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-retirement-boundary.mjs`
- 新增 `evaluation/fixtures/retirement-boundary.json`

**拟验证命令**　按单卡执行

```powershell
node scripts/verify-retirement-boundary.mjs --selftest
```

**本人验收**　本人查看授权范围与演练结果，核对保留的存档、配置和未迁移调用方。

**停止与回退**　缺任一必要对照时标出缺口，保留原始记录与旧基线，不据此解锁后续能力。

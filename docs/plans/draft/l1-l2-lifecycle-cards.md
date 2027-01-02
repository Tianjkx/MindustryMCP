# L1 与 L2 全生命周期任务卡审议稿

> 类别：计划
> 说明：任务创建 · 联合拆卡提案
> 阶段：Act 1 / DRAFT · 2027-01-01 · 仅供审议，未登记、未派发
> 维护说明：工作项、候选号、接口、写集、验收范围或正式前置变动时重做差异检查。

[首批五张](#first) · [全部 26 个任务包](#packages) · [依赖次序](#order) · [交接问题](#issues) · [整文件互斥](#files) · [222 项对照](l1-l2-lifecycle-coverage.md) · [JSON 提案](l1-l2-lifecycle-proposals.json)

## 本次审议范围

建议先审五个独立切口。其余 40 张只确定拟议范围、候选路径、前置和验收方向，随实际验收结果重查。45 张候选关联 81 个工作项，不能据此宣布任何阶段完成。余下 141 项已列在对照表中。

正式快照为本地 `main` `59fd790044fd7de01e773b9734d2451a7ec3b345`。11 个任务集、69 个正式任务包、97 张正式卡，其中 77 张已核销、6 张进行中、13 张等前置、1 张可派。[BRG-06-01](../dispatch/BRG.json) 和 [BEN-08-02](../dispatch/BEN.json) 已核销，[BRG-07-01](../dispatch/BRG.json) 领取后沿用原写集。新增的 [GOV-03-01](../dispatch/GOV.json) 属于派发工作台，已核对与全部候选编号及文件无重叠。派发时重新运行 [派发器](../../../tools/data/task_dispatch.py) 的只读检查。

两份全生命周期计划已完成各自的设计评审。本稿的候选号不占号。正式任务集、可选子集、任务包和任务卡按[派发协议](../../protocols/tooling-task-card.md)办理。候选包均为 `DRAFT`，`gate2=null`，卡片为 `OPEN`，无领取者、证据或开工时间。套用正式规则时均为 `WAITING_GATE2`。

<a id="first"></a>

## 首批五张可以并行审议

本批 13 个直接前置均为 `DONE`，13 个候选写入文件互不重叠，也不占用当前进行中或等待中的正式卡文件。先审内容不等于可以领取。五张都只审本卡列出的切口。

| 候选卡 | 审议重点 | 原有前置 | 候选文件 |
|---|---|---|---:|
| [GOV-02-01](#gov-02-01) | 对照 Java、MCP、Runner 三侧的权限与真实投递边界 | [BEN-01-01](../dispatch/BEN.json)、[CMP-03-01](../dispatch/CMP.json)、[GOV-01-02](../dispatch/GOV.json) | 2 |
| [BRG-09-01](#brg-09-01) | 让同图重开、跨服和换队立即使旧观察身份失效 | [BRG-01-01](../dispatch/BRG.json)、[BRG-01-02](../dispatch/BRG.json) | 3 |
| [LIC-02-01](#lic-02-01) | 逐版本核对七个可选构件的来源、授权和禁用范围 | [LIC-01-01](../dispatch/LIC.json)、[LIC-01-02](../dispatch/LIC.json)、[LIC-01-03](../dispatch/LIC.json) | 2 |
| [CMP-11-01](#cmp-11-01) | 只接收调用方明示的目标与约束，保护旧 J 与四榜 | [CMP-04-01](../dispatch/CMP.json)、[CMP-04-04](../dispatch/CMP.json)、[CMP-07-01](../dispatch/CMP.json) | 4 |
| [BEN-13-01](#ben-13-01) | 阻止工程用异局或缺失的实际世界证据过验 | [BEN-01-03](../dispatch/BEN.json)、[BEN-01-02](../dispatch/BEN.json) | 2 |

**审议时需要分开的三个决定**

1. 以现有入口和授权为上限。原生侧只增加内部观察身份，通用规划意图只走内部 CLI，Runner 先堵住异局验收。没有新增公开工具或游戏写权限。
2. 现有证据能证明到哪一层，就审到哪一层。工具权限的模拟拒绝、主线程现场计数、实际施工实收分别留证。未知构件只允许输出核查缺口。
3. **逐批冻结已批范围。** 共 11 个多卡包，含 BRG-09 的 5 张和 CMP-11 的 3 张。`planDoc`、`gateStatus`、`approvedPlanBlob` 都在包上。逐卡签核时，主控先为获批范围固化独立的 `planDoc`，只登记已批的卡。未批卡留在草案，不随包入账。后续范围若要改动文本，另包独立签核并重查候选号、引用和依赖。不得修改前批冻结文本。

### 各卡共用的验收和停止条件

- 每条命令均为未来实施完成后的验收建议。新文件、CLI 参数和夹具尚未实现。命令从独立工作树根目录依次执行，失败立即停止并保留输出。Windows 使用项目指定的 MSI PowerShell 7，Java 17，`MINDUSTRY_JAR` 由已核准的隔离 v160.9 构件提供绝对路径。
- 提交审议前记录基线、计划版本、实际改动、命令与退出码、失败反例及复测证据。内部模块提供可运行输入、预期、实际和拒绝原因。涉及游戏的卡另交隔离实机检查单，保留拟真模式和人工接管。
- 工业布局或施工按[实机验收](../../protocols/tooling-agent-workflow.md#25-工业布局与建造实机验收)实际建成、持续运行、核实终点交付。把预检、入队、完工与实收分别记账。游戏效果不可通过切回代码自动撤销。
- 超出候选文件、需要公共协议调整、依赖或许可证变化、写入受保护资源、改变验收口径时暂停相关范围。缺前置先重核，旧卡已覆盖则缩减或撤销。最终由项目所有者本人实测放行，主控统一处理正式账本。

<a id="gov-02-01"></a>

### GOV-02-01　三侧入口和权限差集

`GOV → GOV-RELEASE → GOV-02 → GOV-02-01` · 第 1 层 · 审议稿

**工作项**　[L1-00-01](l1-l2-lifecycle-coverage.md#l1-00-01)、[L2-A1-02](l1-l2-lifecycle-coverage.md#l2-a1-02)

**直接前置**　[BEN-01-01](../dispatch/BEN.json)、[CMP-03-01](../dispatch/CMP.json)、[GOV-01-02](../dispatch/GOV.json)

**为什么先做**　先说明每个入口在哪一层开放、谁能调、最终落到哪里。后续能力清单与隔离环境复测才能区分缺失能力和正常的内部封装。

**现有依据**　从 MindustryMcpPlugin.init 的 registerAll、BridgeDispatcher 的四种注册方式、MCP server.tool、Runner 的两次过滤和 tool-profiles 五集合出发。合入 BRG-06-01 后新增四个 l2_planning 联合采矿方法，原先 89 个 Java 直注册的快照已过时。

**范围**　比 Java 注册、TS 暴露和 Runner 五集合，解释别名、内部及宿主包装。不增工具。

**输入**　读取主仓受管源码和配置。以工具名、所处层级和实际映射为键，逐条报告读写、副作用、最低轨道、可见开关、执行线程、超时语义、回执等级、定位依据和差异原因。动态绑定无法解析时列为待核。

**交付**　建议默认输出脱敏差异清单，--selftest 只跑内存样例。无未分类差异输出成功，漏报、重复或未知映射以非零退出。报告区分静态映射、权限判定、模拟传输和原生端实测四种证据。

**排除项**　只加审计脚本和测试，保持 84 个 MCP 工具和现有配置不变。禁止向真实宿主、作弊或调试入口发请求。静态清单和模拟零调用均不能代替真实桥接计数。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/audit-tool-surface.mjs`　生成入口和权限差异清单，内置正反样例。
- 新增 `agent-runner/tests/toolSurfaceAudit.test.mjs`　验证映射完整性、三轨拒绝和可观测调用次数。

本版候选写集摘要 `078c7aade1918f4c42a351d5e051688e52b7098f938f89ae44c1c3e50324274c`。仅供核对，未获签核。

**通过条件**　核 84 个 MCP 入口和 93 个 Java 直注册方法的映射，补动态别名与失配负例。三轨 45 项均拒绝，逐层核投递为 0。

| 用例 | 操作或输入 | 预期与失败判据 |
|---|---|---|
| G1 | 对比 Java、MCP、Runner 五集合。另放一个同名重复项和一个虚构别名。 | 当前静态基线为 Java 93 个、MCP 84 个、同名 75 个。内部 18 个含 ping 与 17 个 l2_planning 方法。另核 9 个包装或计算入口。负例均被明确列出，未解释项不能通过。 |
| G2 | 三条轨道分别尝试 11 个宿主入口和 4 个作弊入口，禁用作弊。 | 45/45 明确拒绝，调用既有 checkToolAccess 并向模拟 MCP Client 计数，拒绝分支传输为 0。当前轨道允许的普通读正例调用模拟边界一次。不改 index.ts，不复制权限规则，不据此宣称原生投递已测。 |
| G3 | 视觉开关关闭与开启各跑一次。构造工具可见但在实际调用前失去权限的情形。 | 可见与可执行分别记录。调用前复核必须阻止越权调用。无法触达生产入口时将这一层列为未验，不用重写一套权限判断代替原函数。 |
| G4 | 用获准的隔离观测链重放拒绝样例，比较入口前和原生投递计数。 | 原生投递增量 0，另有正常只读正对照。若现有观测点不能证明计数，标为阻塞，向后续验证卡交接，不在本卡扩大写集。 |

**拟验证命令**

```powershell
npm --prefix agent-runner run build
node scripts/audit-tool-surface.mjs --selftest
node scripts/audit-tool-surface.mjs
node --test agent-runner/tests/toolProfiles.test.mjs agent-runner/tests/toolSurfaceAudit.test.mjs
```

**本人验收**　本人查看 wait_for_chat、ping_bridge、compute_production_demand 和一个内部规划方法的解释，再看 45 项拒绝和允许正例。对比静态、模拟、现场三份计数，能指出哪一层未验证。

**验收边界**　9 项逐一核对 launch_server、launch_client、stop_runtime、get_runtime_logs、ping_bridge、search_schematic_library、place_library_schematic、compute_production_demand、wait_for_chat。84 和 93 是本版对照值，新增或改名必须重新生成差异。

**停止与回退**　保留原权限表，拒绝未解释差异。

直接后续　[BRG-09-02](#brg-09-02)、[BEN-10-01](#ben-10-01) · [依赖表](#order)

<a id="brg-09-01"></a>

### BRG-09-01　绑定观察者与世界代次

`BRG → BRG-SESSION → BRG-09 → BRG-09-01` · 第 1 层 · 审议稿

**工作项**　[L1-00-02](l1-l2-lifecycle-coverage.md#l1-00-02)、[L2-A3-01](l1-l2-lifecycle-coverage.md#l2-a3-01)

**直接前置**　[BRG-01-01](../dispatch/BRG.json)、[BRG-01-02](../dispatch/BRG.json)

**为什么先做**　让 L2 知道拿到的是哪一局、哪个观察者有权看到的事实。同图重开或换队后，旧引用必须失效。

**现有依据**　复用 BridgeDispatcher 的 SessionContext、sessionGeneration、isSessionCurrent 和 Arc 主线程调度。当前世界代次能隔开重开，仍需检验同局换队和控制者变化。

**范围**　在已有主线程调度与会话代次上绑定实际角色、队伍和观察来源，不从默认队推断授权。

**输入**　在既有主线程读取点捕获本地实例标识、连接角色、worldSessionId、会话代次、观察主体、队伍、授权来源和采样时刻。令牌、地址、个人账号不进入输出。无头进程没有本地玩家时只认已验证的显式观察队。

**交付**　形成内部不可变观察上下文及重新校验结果。只有同一实例、世界、角色、队伍和授权仍有效时可供下游引用。证据缺失说明原因，加载中、旧代次和无权主体不颁发资格。建议用独立观察者版本处理同局主体切换。

**排除项**　不改公共 Bridge 信封、MCP 名单和存档，不提供全图读取，不绑定默认队。逐格可见性与拒绝泄露由 BRG-10-01 承接，权限与资格分开验证。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`　在已有主线程入口捕获并重验观察上下文。
- 新增 `bridge-mod/src/main/java/mindustrymcp/ObserverContext.java`　定义不可变的主体、代次、角色与拒绝原因。
- 新增 `bridge-mod/src/test/java/mindustrymcp/ObserverContextSelfCheck.java`　复测同局、换队、切回、重开与晚到请求。

本版候选写集摘要 `21f3bc1477f594c9d14d9661169378a3941e61f8fc4fdaedf42e28cb01d75fea`。仅供核对，未获签核。

**通过条件**　同图重开、跨服、换队各 1 次。角色未就绪不签发资格，旧代次引用命中 0。

| 用例 | 操作或输入 | 预期与失败判据 |
|---|---|---|
| B1 | 同一实例重复读取，时钟前进且主体不变。 | 身份保持一致，新时刻单独记录。Arc 主线程以外不访问世界对象，异步处理只用冻结值。 |
| B2 | 同图重开、切到另一台服务器、同局换队各一次。换队后再切回。 | 每次旧引用有效数为 0，重新生成上下文后只同一有效主体可通过。切回同队也不能复用第一次的授权。 |
| B3 | 菜单、加载中、玩家未就绪、暂停、无头缺观察队和无 Bridge 远端。 | 按实际可证范围返回缺失或只读。暂停与无会话分开，无 Bridge 时不得声称服务端确认。 |
| B4 | 请求入队后、真正读取前更换会话，旧请求随后完成。 | 结果不挂到新局，不返回旧事实。新局新请求可读，旧请求不能自动续发。 |

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.ObserverContextSelfCheck
```

**本人验收**　本人先运行 SelfCheck 查看同局、重开、换队、切回和跨服逐案结果。获准隔离原版客户端、可控主机和无 Bridge 远端分别通过已有只读请求观测。用调试器在捕获点和二次校验点核对上下文，记录变更前后对照，禁止将仅客户端读数写为服务端确认。

**验收边界**　若当前入口无法可靠捕获两次读取之间的换队事件，应报告未能保证切回失效，旧资格不得继续使用。新增监听点超出三文件时回到设计审议。

**停止与回退**　撤销旧观察资格，未知保持只读，不自动切服。

直接后续　[BRG-09-02](#brg-09-02)、[OBS-06-01](#obs-06-01)、[BRG-09-04](#brg-09-04)、[CAM-02-01](#cam-02-01)、[BRG-10-01](#brg-10-01)、[ACT-07-01](#act-07-01) · [依赖表](#order) · [重叠文件](#files)

<a id="lic-02-01"></a>

### LIC-02-01　七项可选组件的分版准入

`LIC → LIC-AUDIT → LIC-02 → LIC-02-01` · 第 1 层 · 审议稿

**工作项**　[L1-02-01](l1-l2-lifecycle-coverage.md#l1-02-01)、[L1-02-02](l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-04](l1-l2-lifecycle-coverage.md#l1-02-04)、[L1-02-06](l1-l2-lifecycle-coverage.md#l1-02-06)、[L1-11-06](l1-l2-lifecycle-coverage.md#l1-11-06)

**直接前置**　[LIC-01-01](../dispatch/LIC.json)、[LIC-01-02](../dispatch/LIC.json)、[LIC-01-03](../dispatch/LIC.json)

**为什么先做**　把允许做黑盒兼容测试、可以依赖公开接口、可复制或再分发材料分开记录，避免把旧版本的许可判断套到新构件。

**现有依据**　THIRD_PARTY_NOTICES.md 已记录历史对照项目。L1 计划 §6 的具体构件与拟用方式需要分别核证。只读写核查材料，不预判许可证结论。

**范围**　核作者、上游、固定版本、构件摘要、许可原文、SPDX、可调用 API 及隔离边界。不引入第三方包。

**输入**　清单按 X（MindustryX Loader 2026.12.22.B518）、T31（TMI 3.1a）、T33（TMI 3.3）、S（Schematic Browser 1.2）、HDR（Borderless HDR 1.1.2）、ATRI（Original Soundtrack 0.1）、W（OBS Copper Witness 1.0）逐项建行。表格使用 HDR、ATRI，分别对应 L1 §6.1 的组合代号 H、A。

**交付**　每行列原作者、上游地址、固定版本或提交、构件摘要、许可原文定位、SPDX 或未判定、接口及拟用方式、允许范围、不得使用部分、待补证据和复验条件。缺来源或版本不能按已核准处理。应能只撤回一个构件的资格。

**排除项**　不安装、不打包、不复制代码或资产，不读 Steam、共享蓝图库或私人目录。HDR 和 ATRI 仅讨论黑盒共存。W 只作独立对照候选，未核独立性不能作证。蓝图数据权利独立于 S 的程序许可。

**候选 ExactWriteSet**　2 个整文件

- 修改 `THIRD_PARTY_NOTICES.md`　补入核实后的来源和使用边界，保留历史适用版本。
- 新增 `docs/audits/l1-provider-eligibility.md`　保存七行逐版本清单、证据和未决事项。

本版候选写集摘要 `6f26d92f13c1989f88a2233883d0771778777df91fe6f5d8037c430855abc34f`。仅供核对，未获签核。

**通过条件**　X、T31、T33、S、HDR、ATRI、W 各自判定。未知不放行，蓝图内容授权另核。

| 用例 | 操作或输入 | 预期与失败判据 |
|---|---|---|
| L1 | 按代号筛选准入表。 | 7 个唯一代号各一条。X 新旧版本、T31/T33 和 S 的程序/数据分别判定，不能从历史仓库名继承结论。 |
| L2 | 把构件摘要换为未知值，或去掉许可来源。 | 该组合回到未核，受影响用途阻塞。V0 及其他核准组合独立保留。不得仅因文件可下载判定允许使用。 |
| L3 | 尝试用黑盒共存记录申请代码复用、用插件许可证明蓝图数据、用 W 替代正式验收。 | 三类均拒绝。未决材料留明细，报告可形成，未核准的依赖不解锁。 |

**拟验证命令**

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

**验收边界**　先直接读取两个工作区文件检查缺失、行尾空白和合并标记，包含尚未跟踪的新文件。git diff 只补查已跟踪文件。表格首列用纯文本代号，集合与数量都通过后仍需逐项核证。未核或受限的构件不得解锁用途，引入材料、改变许可和新增依赖须独立决定。

**停止与回退**　撤回该版本适配资格，原版独立运行。

直接后续　[BEN-10-01](#ben-10-01)、[BRG-13-01](#brg-13-01)、[KNW-04-01](#knw-04-01)、[KNW-05-01](#knw-05-01) · 交接　[R04](#r04) · [依赖表](#order)

<a id="cmp-11-01"></a>

### CMP-11-01　每次显式指定目标与硬约束

`CMP → CMP-CALC → CMP-11 → CMP-11-01` · 第 1 层 · 审议稿

**工作项**　[L2-A1-01](l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A1-03](l1-l2-lifecycle-coverage.md#l2-a1-03)、[L2-A4-01](l1-l2-lifecycle-coverage.md#l2-a4-01)

**直接前置**　[CMP-04-01](../dispatch/CMP.json)、[CMP-04-04](../dispatch/CMP.json)、[CMP-07-01](../dispatch/CMP.json)

**为什么先做**　把战略选择留给调用方。新规划请求每次带目标、交付终点与硬约束，拒绝沿用上一次目标。调用者可以比较不同方案，但任何规划输入都不产生动作授权。

**现有依据**　当前 J 和四榜只在既有任务范围内排序。上一轮在旧夹具追加 objective 没有改变旧选择，把新模式当作旧榜名又会被拒绝。新输入独立校验，后续 CMP-11-02 决定排序，CMP-11-03 计算交期。

**范围**　以独立内部入口接收目标、交付终点、硬约束、允许域、停止条件与模式。保留旧 J 与四榜，禁止默认战略。

**输入**　内部合同建议以请求版本、场景、目标对象和单位、交付点、模式、硬约束、允许区域、保护对象、停止条件、搜索限额为必需信息。允许明确声明某项不受限，禁止缺字段、空目标、未经解释的空约束和未知枚举。材料预算与搜索限额分开。

**交付**　CLI 按夹具逐例输出规范化输入或字段级拒绝原因，原始件数、速率、游戏时间均带单位。区分输入不合法与依据暂缺。期限的开始时刻或准备耗时由调用方提供，时间口径须一致，依据不足返回 UNKNOWN，不替调用方补零。

**排除项**　首卡仅定义输入、错误路径和演示数据，不实现新的选优或工期求解，不改变旧 CLI、旧 J、四榜、公共 MCP、工具配置或 Runner 执行层。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/planningIntent.ts`　校验受支持的意图字段与单位，区分冲突和时间证据缺失。
- 新增 `mcp-server/src/planning/intentCli.ts`　只读演示，对照每个输入的实际判断与预期。
- 新增 `mcp-server/test/planningIntent.test.mjs`　验证显式输入、拒绝与旧接口回归。
- 新增 `evaluation/fixtures/planning-intent.json`　四类场景和三种模式的正反例。

本版候选写集摘要 `690b65e5490a7011755b5440ff112fc65a0c06d600b0d769ebbd9cbdc98c9315`。仅供核对，未获签核。

**通过条件**　三种模式和四类场景使用同一合同。缺模式、缺目标、缺约束、未知字段均明确拒绝。时间依据不足返回 UNKNOWN。非工业样例只校验输入。

| 用例 | 操作或输入 | 预期与失败判据 |
|---|---|---|
| C1 | 采矿、守波、生产小队、推进阵地各给一份正常输入。删模式、目标、约束，另试拼错字段和沿用上一请求。 | 四类正常输入结构可读。缺失和未知路径均被指出，连续两次调用互不继承。非工业样例仅返回输入判断，零指令。 |
| C2 | 达标后省资源。目标含交付下限，分别传铜优先、铅优先，再给重复或缺失资源顺序。 | 按调用者顺序无损保留，重复或缺序拒绝，不暗设铜铅汇率。用 (3,8) 与 (5,4) 验赢家变化归 CMP-11-02。 |
| C3 | 预算内增产。指定目标物、终点及材料上限 10 或 12。再把上限换为负值，或仅传搜索节点数。 | 约束保留数值和单位。负值或缺材料预算拒绝，搜索量不得充当材料上限。实际产量选择归后续。 |
| C4 | 期限 40 秒，分别给可信开始时刻、准备耗时、相互矛盾的两者、缺失时间依据。 | 前两种不重复计准备时间。冲突输入拒绝，缺少可信时间依据只返回 UNKNOWN 或待证状态。预测不得当成实收。 |
| C5 | 新夹具校验后再跑旧求解与四榜测试。 | 旧入口输出、排序和分母不变。新入口没有外部工具注册、文件写入或施工副作用。 |

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningIntent.test.mjs mcp-server/test/planningSolver.test.mjs mcp-server/test/miningRankingProfiles.test.mjs
node mcp-server/dist/planning/intentCli.js --fixture evaluation/fixtures/planning-intent.json
```

**本人验收**　本人运行夹具，查看四类场景输入与三个模式。对同一目标交换资源优先级，再逐项移除目标、硬约束、准备依据。确认拒绝与 UNKNOWN 可区分，旧榜照常可用。

**验收边界**　--fixture 是拟议的内部演示参数。夹具内含正常和故意失败的输入及各自预期，批量演示仅在所有返回与预期一致时退出 0。示意数字不构成性能承诺。演示环境按 mcp-server/package.json 使用 Node.js 20 或更新版本，命令中的 && 需 PowerShell 7。

**停止与回退**　停用新入口，不降级为另一种目标。

直接后续　[CMP-11-02](#cmp-11-02)、[CMP-15-02](#cmp-15-02) · 交接　[R06](#r06) · [依赖表](#order) · [重叠文件](#files)

<a id="ben-13-01"></a>

### BEN-13-01　Runner 以工程绑定的世界验收

`BEN → BEN-RUNTIME → BEN-13 → BEN-13-01` · 第 1 层 · 审议稿

**工作项**　[L1-09-05](l1-l2-lifecycle-coverage.md#l1-09-05)、[L1-09-06](l1-l2-lifecycle-coverage.md#l1-09-06)、[L2-A4-02](l1-l2-lifecycle-coverage.md#l2-a4-02)、[L2-J3-03](l1-l2-lifecycle-coverage.md#l2-j3-03)

**直接前置**　[BEN-01-03](../dispatch/BEN.json)、[BEN-01-02](../dispatch/BEN.json)

**为什么先做**　防止一份回执同时声明自己属于哪个世界和应当属于哪个世界，绕过工程已经冻结的身份。避免把路径连通误写为交付已验。

**现有依据**　projectStateMachine.ts 的 verifyAndAdvance 会优先使用证据自带的 expectedWorldSessionId。collectSessionCheck 只在预期和实际均存在时比较。离线复现过工程 map1 接受 map2 自报预期、实际世界缺失也可通过。这里没有跨图实发的现场结论。

**范围**　按已绑定工程核验实际世界，回执不得覆盖预期。实况缺失不得升级。只改状态机判断与恢复，投递链由 ACT-06-03 联验。

**输入**　复用 ProjectStateMachine、verifyProjectEvidence、挂起与检查点解析。以已绑定工程为预期来源，回执只说明实际世界。额外传入的预期与冻结身份矛盾时拒绝，不能在同一次验收中重绑工程。保存类区分当前世界与存档的目标世界。

**交付**　使用已有 failed、unknown、accepted 与原因记录。已知错局报告失败并要求重校，缺必要证据留在 VERIFYING，不填假世界。保持旧检查点可读。验收不得自行触发操作、授权或重试。

**排除项**　只改状态机与原测试文件，保持 VerificationResult 和快照格式不变。缺实测速率时保留原有连通性或估算的局部判断。实测为零是明确信息，不能被连通或估算覆盖。ACT-06-03 另核动作归属与终点实收，不修改工业执行账本。

**候选 ExactWriteSet**　2 个整文件

- 修改 `agent-runner/src/projectStateMachine.ts`　核对固定工程世界、实际会话与恢复条件。
- 修改 `agent-runner/tests/projectStateMachine.test.mjs`　补齐冲突、缺失、回读与正例回归。

本版候选写集摘要 `7b5a0fd1677621fec52d1c9d1d5db9a5d2adb56b4167f8ef5e68f87539ae6395`。仅供核对，未获签核。

**通过条件**　map1→map1 正例。map1→map2、同时自报 expected=map2、缺实况均不得过。连通但实测零、仅有估算不得作实收。接管后序列化恢复不能恢复旧写权限。

| 用例 | 操作或输入 | 预期与失败判据 |
|---|---|---|
| R1 | 每例用新工程绑定 map1，依次进入 PRECHECKED、BUILDING、VERIFYING。放置数和预期各 1，无在途、无诊断、路径连通，实际 map1，实测正值。 | 同局正例通过。对照现有合法跃迁、终态保护和七类验收测试，原基准不得放宽。 |
| R2 | 仅改实际为 map2，再将实际与回执自带预期同时设为 map2。另测实际为 map1 但自报预期 map2。 | 均不能进入 ACCEPTED。明确错局报告 WORLD_SESSION_MISMATCH，原工程身份保持 map1，验收参数不得借机更新绑定。 |
| R3 | 删除实际世界或给空串，其他字段保持正常。另测工程未绑定时试图用回执自证。 | 已绑定场景报告证据不足，保持 VERIFYING。未绑定不能凭回执宣称同局通过，独立纯函数的历史调用须另外做兼容对照。 |
| R4a | 沿用 R1 已落格、同局与无在途的条件。给出 measuredOutputRatePerSec=0、outputPathConnected=true，再叠加正估算。 | 两次均应为 failed，reasonCodes 含 MINING_OUTPUT_UNCONFIRMED。零实测优先，不能回退到估算或连通。 |
| R4b | 在 R1 的同局、已落格样例中删除实测。产出证据分两次只给正估算或只给连通为真。 | 局部 verifyMining 均为 accepted，reasonCodes 为空。只证明估算或结构，终点实收仍未证，不能解锁依赖实收的动作。 |
| R4c | 分别用 pendingPlanCount=1 且尚未落格的入队样例、已落格但三种产出字段均缺的样例。 | 前者 failed 且含 PENDING_PLANS_REMAINING，后者 unknown 且含 MISSING_REQUIRED_EVIDENCE。均不得称为已收货。 |
| R4d | 对照同局、落格、零挂起且实测产速为正的样例。另备可独立核算的同窗到核记录。 | 本卡局部判断 accepted、reasonCodes 为空。仅有产速并不证明到核。由 ACT-06-03 另验原始终点、来源与同窗交付量，不要求给本结果新增交付字段。 |
| R5a | 人工接管与普通紧急暂停均经 JSON 往返。分别传 resume({})、空串、只有旧摘要，再测没有任何可信绑定的历史快照。 | 所有原因统一要求显式实况。缺实况或缺可对照绑定时均保留 SUSPENDED，ok=false、errorCode=INSUFFICIENT_EVIDENCE、needsRecalibration=true。保留挂起记录，不依据自由文本 suspendReason 推断权限。 |
| R5b | 从挂起的 map1 工程显式传 map2、匹配的 map1、匹配但摘要变化的 map1。以 suspendedWorldSessionId 为准，空时只回看工程绑定。 | 异局保持 SUSPENDED，报 WORLD_SESSION_CHANGED 且要求重校。匹配才允许恢复原状态，摘要变化另报 state_summary_changed。状态恢复不授予写权，接管后没有新授权仍禁止投递。 |

**拟验证命令**

```powershell
npm --prefix agent-runner run build
node --test agent-runner/tests/projectStateMachine.test.mjs
npm --prefix agent-runner test
```

**本人验收**　本人运行 R1 至 R5b，逐例核对工程绑定、实际世界、局部状态、原因码与重校标记。核对零实测、缺实测和零在途的差异。整条链路还要由 ACT-06-03 核实接管后旧授权投递数为 0。

**验收边界**　采矿验收分局部状态和真实交付两层。保存核验沿用 savedWorldSessionId 及已有严格条件。恢复时不从旧回执或挂起原因猜本次世界，不新增枚举和快照字段。若必须修改其他调用方或持久化格式，先单列缺口再审议。

**停止与回退**　无法验证就保持待核或挂起，保留原检查点，不自动恢复施工。

直接后续　[ACT-06-03](#act-06-03) · 交接　[R07](#r07) · [依赖表](#order)

<a id="packages"></a>

## 26 个候选任务包

子集沿用 11 个领域分片中已有的名称。KNW-05 不指定子集。GOV-02 限于发布前接口审计和测试，独立的派发工具开发不在此处占号。

| 任务集 | 可选子集 | 任务包 | 拟解决的问题 | 任务卡 |
|---|---|---|---|
| ACT | ACT-EXEC | `ACT-06` | 统一原生建造成功判据、通用请求的超时与对账、规划编排按原键恢复与停发 | [ACT-06-01](#act-06-01)、[ACT-06-02](#act-06-02)、[ACT-06-03](#act-06-03) |
| ACT | ACT-EXEC | `ACT-07` | 逐员控制权的只读清单 | [ACT-07-01](#act-07-01) |
| BEN | BEN-EVAL | `BEN-10` | 可复核的隔离环境清单、分段性能与空载基准、停发与恢复的独立验收、变更共享合同前的兼容基线 | [BEN-10-01](#ben-10-01)、[BEN-10-02](#ben-10-02)、[BEN-10-03](#ben-10-03)、[BEN-10-04](#ben-10-04) |
| BEN | BEN-EVAL | `BEN-11` | 手绘与规划实收对照 | [BEN-11-01](#ben-11-01) |
| BEN | BEN-EVAL | `BEN-12` | 首条铜线的跨层现场证据 | [BEN-12-01](#ben-12-01) |
| BEN | BEN-RUNTIME | `BEN-13` | Runner 以工程绑定的世界验收 | [BEN-13-01](#ben-13-01) |
| BRG | BRG-SESSION | `BRG-09` | 绑定观察者与世界代次、实例版本与能力清单、隔离可选提供器故障、七种局态的只读判定、只定义重载与终局交接样例 | [BRG-09-01](#brg-09-01)、[BRG-09-02](#brg-09-02)、[BRG-09-03](#brg-09-03)、[BRG-09-04](#brg-09-04)、[BRG-09-05](#brg-09-05) |
| BRG | BRG-SESSION | `BRG-10` | 授权视野与快照拒绝、按实际依赖重验局部变化 | [BRG-10-01](#brg-10-01)、[BRG-10-02](#brg-10-02) |
| BRG | BRG-SESSION | `BRG-11` | 联合冻结补全核心池周界 | [BRG-11-01](#brg-11-01) |
| BRG | BRG-SESSION | `BRG-12` | 按格声明壁矿、沙与喷口 | [BRG-12-01](#brg-12-01) |
| BRG | BRG-SESSION | `BRG-13` | X 启动与会话边界 | [BRG-13-01](#brg-13-01) |
| CAM | CAM-FIDELITY | `CAM-02` | 隔离主备存档只读清单 | [CAM-02-01](#cam-02-01) |
| CMP | CMP-CALC | `CMP-10` | 规划端校验快照资格、阻止绕开客户端的离线求解 | [CMP-10-01](#cmp-10-01)、[CMP-10-02](#cmp-10-02) |
| CMP | CMP-CALC | `CMP-11` | 每次显式指定目标与硬约束、达标省料与预算内增产、按交付终点预测期限 | [CMP-11-01](#cmp-11-01)、[CMP-11-02](#cmp-11-02)、[CMP-11-03](#cmp-11-03) |
| CMP | CMP-CALC | `CMP-12` | 从真实提供器投影到需求、先自举再定额供厂 | [CMP-12-01](#cmp-12-01)、[CMP-12-02](#cmp-12-02) |
| CMP | CMP-CALC | `CMP-13` | 逐物理口与共享池运力验证 | [CMP-13-01](#cmp-13-01) |
| CMP | CMP-ROUTE | `CMP-14` | 补钻与出货路线交叉试排、同料分流与供厂隔离 | [CMP-14-01](#cmp-14-01)、[CMP-14-02](#cmp-14-02) |
| CMP | CMP-CALC | `CMP-15` | 红星采集选址与拒绝原因、可解释的现有单位编组建议 | [CMP-15-01](#cmp-15-01)、[CMP-15-02](#cmp-15-02) |
| CMP | CMP-CALC | `CMP-16` | 把授权模板投影到冲突坐标 | [CMP-16-01](#cmp-16-01) |
| GOV | GOV-RELEASE | `GOV-02` | 三侧入口和权限差集 | [GOV-02-01](#gov-02-01) |
| KNW | KNW-TMI | `KNW-04` | 分版确认 TMI 原始读取、身份、条件与原始栈一致 | [KNW-04-01](#knw-04-01)、[KNW-04-02](#knw-04-02) |
| KNW | — | `KNW-05` | 隔离蓝图来源只读枚举 | [KNW-05-01](#knw-05-01) |
| LIC | LIC-AUDIT | `LIC-02` | 七项可选组件的分版准入 | [LIC-02-01](#lic-02-01) |
| LOG | LOG-DIAG | `LOG-04` | 运输端口和阻塞证据 | [LOG-04-01](#log-04-01) |
| OBS | OBS-RUNTIME | `OBS-06` | 观测样例与旧读数对照、同窗九类读数与残差核验、石墨与硅的进料、供电及实收 | [OBS-06-01](#obs-06-01)、[OBS-06-02](#obs-06-02)、[OBS-06-03](#obs-06-03) |
| PWR | PWR-GRAPH | `PWR-03` | 逐网供电与恢复读数 | [PWR-03-01](#pwr-03-01) |

<a id="order"></a>

## 候选依赖与后续顺序

层数按直接候选前置的最大层数加一计算，没有候选前置的卡排第 1 层。层数用于阅读，不能替代已核销的正式前置或项目所有者签核。同层不要求同一天开工。没有反向依赖的卡可独立准备。

| 依赖层 | 张数 | 本层候选 | 尚有正式前置未核销的张数 |
|---|---:|---|---:|
| 1 | 5 | [GOV-02-01](#gov-02-01)、[BRG-09-01](#brg-09-01)、[LIC-02-01](#lic-02-01)、[CMP-11-01](#cmp-11-01)、[BEN-13-01](#ben-13-01) | 0 |
| 2 | 2 | [BRG-09-02](#brg-09-02)、[OBS-06-01](#obs-06-01) | 0 |
| 3 | 6 | [BEN-10-01](#ben-10-01)、[BEN-10-04](#ben-10-04)、[BRG-09-03](#brg-09-03)、[BRG-09-04](#brg-09-04)、[CAM-02-01](#cam-02-01)、[PWR-03-01](#pwr-03-01) | 0 |
| 4 | 7 | [BEN-10-02](#ben-10-02)、[BRG-09-05](#brg-09-05)、[BRG-10-01](#brg-10-01)、[BRG-13-01](#brg-13-01)、[KNW-04-01](#knw-04-01)、[KNW-05-01](#knw-05-01)、[OBS-06-02](#obs-06-02) | 1 |
| 5 | 5 | [BRG-10-02](#brg-10-02)、[CMP-10-01](#cmp-10-01)、[KNW-04-02](#knw-04-02)、[LOG-04-01](#log-04-01)、[OBS-06-03](#obs-06-03) | 4 |
| 6 | 7 | [ACT-06-01](#act-06-01)、[BRG-11-01](#brg-11-01)、[BRG-12-01](#brg-12-01)、[CMP-10-02](#cmp-10-02)、[CMP-12-01](#cmp-12-01)、[CMP-13-01](#cmp-13-01)、[CMP-16-01](#cmp-16-01) | 6 |
| 7 | 4 | [ACT-06-02](#act-06-02)、[CMP-11-02](#cmp-11-02)、[CMP-14-01](#cmp-14-01)、[CMP-15-01](#cmp-15-01) | 4 |
| 8 | 3 | [ACT-07-01](#act-07-01)、[BEN-10-03](#ben-10-03)、[CMP-11-03](#cmp-11-03) | 3 |
| 9 | 3 | [ACT-06-03](#act-06-03)、[CMP-12-02](#cmp-12-02)、[CMP-15-02](#cmp-15-02) | 3 |
| 10 | 2 | [BEN-12-01](#ben-12-01)、[CMP-14-02](#cmp-14-02) | 2 |
| 11 | 1 | [BEN-11-01](#ben-11-01) | 1 |

共 24 张候选存在尚未核销的直接或间接正式前置。其余仍须按候选依赖与门禁推进。正式任务的读数与声明范围以分片和原签核证据为准。

**分批复核点**

- 第 1–3 层先确认 [BRG-09-01](#brg-09-01) 与 [GOV-02-01](#gov-02-01) 的观察主体、权限差集和隔离环境。改动任何共享字段之前，先执行 [BEN-10-04](#ben-10-04) 的受影响组合。
- 第 4–6 层分别验证可见性、原始配方、观察窗口、目标归属。[BRG-11-01](#brg-11-01) 与 [CMP-13-01](#cmp-13-01) 是两张条件卡，等现有多片卡交付后先查是否仍有缺口。
- 第 7–9 层用接管、切图、旧回执和未知时间依据复核。[CMP-15-02](#cmp-15-02) 只做编组建议。[CMP-14-01](#cmp-14-01)、[CMP-14-02](#cmp-14-02)、[BEN-11-01](#ben-11-01) 仍需单独审议布局变化。
- 第 10–11 层分别交付首条铜线证据与对照试验。首条线用 V0、D31、D33 各验环境 → 真实配方及模板 → 占格预检 → 授权施工 → 首件与三窗 → 错向、缺料、满仓及切图 → 判定原版回退或真实集成。不能以离线复评代替实收。

<a id="issues"></a>

## 七组跨层交接

以下是拆分时的审计依据，保留取证条件。分支反例只代表所查版本。各卡的工作项映射记录本轮拟交付范围，问题还可能影响更广的上游和下游。

<a id="r01"></a>

### R01　雾区里的一格能不能铺传送带

静态检查和离线反例 · [L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](l1-l2-lifecycle-coverage.md#l1-01-03)、[L2-A3-01](l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-B1-01](l1-l2-lifecycle-coverage.md#l2-b1-01)、[L2-H1-01](l1-l2-lifecycle-coverage.md#l2-h1-01)

原生快照记录了迷雾规则，现有规划入口缺少逐格当前可见证明。给工业样例 (12,6) 加 visible=false 和 visibility=unknown，仍返回 FEASIBLE 并穿过该格。换成实墙才绕行，缺格会拒绝。旧网格的 (11,21) 也会选中未识别的未知标记。

- **L1**　先核边界、观察主体与队伍。已探索不等于当前可见。无头须可信绑定观察队。无法证明则无载荷拒绝，不暴露隐区摘要。
- **L2**　验快照、分页和回放的世界、观察者、视野、失效条件。未知格不当空地，也不擅自当实墙。旧输入仅在明确模拟范围回放。
- **联验**　无雾正例、动态雾、已探索后失视、隐藏区域内容差分、换队旧页。只改隐区时不得改变返回的可见事实。尚未实机证明出现越权读取。
- **候选**　[BRG-10-01](#brg-10-01)、[CMP-10-01](#cmp-10-01)、[CMP-10-02](#cmp-10-02)

<a id="r02"></a>

### R02　红星地表矿、壁矿、沙与喷口

源码与原生接口复核 · [L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-02-03](l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-D1-01](l1-l2-lifecycle-coverage.md#l2-d1-01)、[L2-D1-02](l1-l2-lifecycle-coverage.md#l2-d1-02)、[L2-D3-01](l1-l2-lifecycle-coverage.md#l2-d3-01)

配方描述采集设施需要什么条件。当前地表读数无法证明具体坐标有无壁矿。喷口和沙的属性也要按位置读取。

- **L1**　按格区分 drop、wallDrop、steam、sand 和可建性。已知无与未测分开。
- **L2**　D1 按方向、首面遮挡、等级、射程、供电和真实入库判定。D3 比较整座冷凝器的足迹。
- **联验**　同位转向、近墙遮挡、喷口九格、少一格、非喷口、失视。未知暂停该选址，不阻塞无关区域。
- **候选**　[BRG-12-01](#brg-12-01)、[CMP-15-01](#cmp-15-01)

<a id="r03"></a>

### R03　核心现在能收，整窗能否接得住

分支代码和离线反例 · [L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-02](l1-l2-lifecycle-coverage.md#l1-03-02)、[L1-03-03](l1-l2-lifecycle-coverage.md#l1-03-03)、[L2-B1-02](l1-l2-lifecycle-coverage.md#l2-b1-02)、[L2-B1-03](l1-l2-lifecycle-coverage.md#l2-b1-03)、[L2-B3-01](l1-l2-lifecycle-coverage.md#l2-b3-01)、[L2-B4-01](l1-l2-lifecycle-coverage.md#l2-b4-01)

联合冻结有物理口、余量及即时接收检查。独立扩矿样例由外部传入 K 和旧流上界，未见多片全量真实供证。缺证时已可返回 CORE_RECEIVE_UNKNOWN。

- **L1**　证明共享仓成员的完整周界、外接输入、缓冲释放、实体及同窗有效性。使用同工况批准运力，桥对不能证明整阵或核心池。
- **L2**　逐物理口与共享池各验 ΣD+E≤K。分矿验旧输入件数上界+计划上界＜余量。E 是流率，整窗上界还须包含潜在库存释放。
- **联验**　余量 100 时测 99/100/101。测单口均合格却超池、仓外圈缺格、空带后进料、短一 tick。先复核 BRG-07-01 与 CMP-09-01，既有覆盖则撤销对应条件提案。
- **候选**　[BRG-11-01](#brg-11-01)、[CMP-13-01](#cmp-13-01)

<a id="r04"></a>

### R04　TMI 能回退、能读到、能用于求解

源码与内存模拟输入 · [L1-02-02](l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-A2-03](l1-l2-lifecycle-coverage.md#l2-a2-03)、[L2-E1-01](l1-l2-lifecycle-coverage.md#l2-e1-01)、[L2-E1-02](l1-l2-lifecycle-coverage.md#l2-e1-02)

3.3 与原版有投影，3.1a 当前回退。模拟通用 3.1a 被拒。外层来源冲突时只读 source。原版四线旁项混入 3.3 报 MIXED_SOURCE，换成未知的 3.1a 旁项仍返回 90 ticks。未见真实四线用了 TMI 的证据。

- **L1**　分版确认许可、加载、探测、真实来源与单位。原版回退只计降级成功。无头保留原版。
- **L2**　核全部来源、星球和工况，条件未知不保底。通用投影和四线分别验，四线保持单一原版。
- **联验**　V0/T31/T33/D31/D33 各 18 条。0.05 件/tick × 120 tick = 6 件/周期 = 3 件/模拟秒。缺来源或周期不自动配比。
- **候选**　[LIC-02-01](#lic-02-01)、[KNW-04-01](#knw-04-01)、[KNW-04-02](#knw-04-02)、[CMP-12-01](#cmp-12-01)

<a id="r05"></a>

### R05　小队命令要逐员核实

源码与原生接口复核 · [L1-05-01](l1-l2-lifecycle-coverage.md#l1-05-01)、[L1-05-04](l1-l2-lifecycle-coverage.md#l1-05-04)、[L1-05-05](l1-l2-lifecycle-coverage.md#l1-05-05)、[L2-G1-01](l1-l2-lifecycle-coverage.md#l2-g1-01)、[L2-I1-01](l1-l2-lifecycle-coverage.md#l2-i1-01)、[L2-I1-03](l1-l2-lifecycle-coverage.md#l2-i1-03)

现有命令在场单位筛选可能漏掉已消失的请求 ID，不支持的原生命令也可能被汇总计数。缺少逐员结果，不能从总数推断抵达。

- **L1**　核阵营、控制器、授权代次、支持命令和当前任务，按请求 ID 保留消失与拒绝原因，玩家接管即停。
- **L2**　先用已有单位提供只读建议。05-05 整体仍等 05-01、05-04。工厂设置、生成、部署、归队分验。atomic 工厂不可替代 macro 单位。
- **联验**　3 名可控、1 名消失、1 名无权限，另测同队无权、不支持、接管。拒绝成员命令和目标均不得变化。
- **候选**　[ACT-07-01](#act-07-01)、[CMP-15-02](#cmp-15-02)

<a id="r06"></a>

### R06　三种通用规划目标

两次独立离线复现 · [L2-A1-01](l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A1-03](l1-l2-lifecycle-coverage.md#l2-a1-03)、[L2-A4-01](l1-l2-lifecycle-coverage.md#l2-a4-01)、[L2-B2-03](l1-l2-lifecycle-coverage.md#l2-b2-03)

同一铜矿夹具旧 J 正常。将三种模式当作旧 CLI 评分名均返回码 2 和 UNSUPPORTED_RANKING_PROFILE。作为额外 objective 逐个附给旧夹具，请求与优选不变。旧入口有明确范围。

- **L1**　提供材料、产速、物流和时间证据。无需再实现一份目标选择器。
- **L2**　另设内部通用入口，每次明示目标与硬约束。省料按调用者顺序比较。增产区分材料预算与搜索额度。期限由调用方给开始时刻或准备耗时。
- **联验**　交换铜铅优先序换赢家。限额收紧淘汰高产贵案。同速率不同准备时间一达一迟。缺依据 UNKNOWN，截断只报已知最好。保留旧 J 与四榜。
- **候选**　[CMP-11-01](#cmp-11-01)、[CMP-11-02](#cmp-11-02)、[CMP-11-03](#cmp-11-03)

<a id="r07"></a>

### R07　目标满足、动作完成、实际交付分别判

Runner 离线复现及原生侧静态风险 · [L1-01-04](l1-l2-lifecycle-coverage.md#l1-01-04)、[L1-01-05](l1-l2-lifecycle-coverage.md#l1-01-05)、[L1-01-06](l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-04-06](l1-l2-lifecycle-coverage.md#l1-04-06)、[L2-A4-02](l1-l2-lifecycle-coverage.md#l2-a4-02)、[L2-J3-03](l1-l2-lifecycle-coverage.md#l2-j3-03)

单项离队后检查类型和队伍，批次还验方向与配置。另在 Runner 复现 map1 工程遇 map2 本应拒绝，但同时自填预期 map2 或省略实际会话可过验。没有跨局实发证据。

- **L1**　蓝图 placedCount 不证明入队。远端配置须核终态。两种 TIMEOUT 都要按原键查归属。执行前确认取消可判 0 次，执行后丢回执先核对。
- **L2**　按冻结身份复验，不能由回执改写期望世界，挂起恢复不自动恢复写权限。未知、同型替换、接管、旧世界或迟到不能自动解锁下一步，已建成也须查终点。
- **联验**　24 例 × 3 轮 × 3 环境。第 6 项前停发时只复核前 5 项，后 7 项零投递。丢回复最多一次原生副作用。
- **候选**　[ACT-06-01](#act-06-01)、[ACT-06-02](#act-06-02)、[BEN-10-03](#ben-10-03)、[ACT-06-03](#act-06-03)、[BEN-13-01](#ben-13-01)

### 两组重点反例的证据边界

- **异局验收**　主线 `cb2f719` 的 Runner 只在内存中运行。map1 工程实况 map2 时被拒，但证据自报预期 map2 或缺失实况时可能通过。BEN-13-01 必须保留同局正对照。接管恢复试验仅证明状态跳转，不能据此推断发生过跨图施工。
- **超时后读到旧限流回执**　ACT-03-02 分支 `e016575` 的模拟连接在写入前后读到同一 THROTTLED 回执时可能报告已对账，后续显式调用能再次发出模拟请求。另测旧 CONFIRMED、status 回读和 retryAllowed。该反例已交原卡核实，不重复立卡。没有真实重复扣料、自动重试或施工结论。

## 第 2 至第 11 层的 40 张后续候选

这些卡保留可核对的拆分边界，待前置结果明确后再细化。标为修改的文件若尚不存在，必须有创建该文件的上游。明确的创建方和跨包顺序见各卡。

<a id="brg-09-02"></a>

### BRG-09-02　实例版本与能力清单

`BRG → BRG-SESSION → BRG-09 → BRG-09-02` · 第 2 层 · 先行 · 待细化

**工作项**　[L1-00-03](l1-l2-lifecycle-coverage.md#l1-00-03)、[L1-11-01](l1-l2-lifecycle-coverage.md#l1-11-01)、[L2-A2-01](l1-l2-lifecycle-coverage.md#l2-a2-01)

**直接前置**　[GOV-02-01](#gov-02-01)、[BRG-09-01](#brg-09-01)

**范围**　复用本地发现和只读内部查询，返回版本、指纹、加载、就绪及调用状态。不回传凭据或路径。

**候选 ExactWriteSet**　5 个整文件

- 新增 `bridge-mod/src/main/java/mindustrymcp/RuntimeCapabilities.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/RuntimeCapabilitiesSelfCheck.java`
- 新增 `mcp-server/src/planning/runtimeCapabilities.ts`
- 新增 `mcp-server/test/runtimeCapabilities.test.mjs`

**通过条件**　并行两实例，错端口、Token、版本、重启均零错误投递。重复、未加载、初始化中不得就绪。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.RuntimeCapabilitiesSelfCheck
node --test mcp-server/test/runtimeCapabilities.test.mjs
```

**本人验收**　本人比两套隔离构件及错配提示，确认未知能力不被用于写入。

**停止与回退**　停用相关能力，不选另一台实例代答。

直接后续　[BEN-10-01](#ben-10-01)、[BEN-10-04](#ben-10-04)、[BRG-09-03](#brg-09-03)、[BRG-09-04](#brg-09-04) · [依赖表](#order) · [重叠文件](#files)

<a id="obs-06-01"></a>

### OBS-06-01　观测样例与旧读数对照

`OBS → OBS-RUNTIME → OBS-06 → OBS-06-01` · 第 2 层 · 先行 · 待细化

**工作项**　[L1-01-01](l1-l2-lifecycle-coverage.md#l1-01-01)、[L1-03-01](l1-l2-lifecycle-coverage.md#l1-03-01)、[L2-A3-02](l1-l2-lifecycle-coverage.md#l2-a3-02)

**直接前置**　[OBS-05-01](../dispatch/OBS.json)、[BRG-09-01](#brg-09-01)、[OBS-01-03](../dispatch/OBS.json)、[OBS-02-01](../dispatch/OBS.json)

**范围**　只比已发布读数、单位、世界与边界。沿用 OBS-05-01，显示和采集仍交原卡。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-observation-consumers.mjs`
- 新增 `evaluation/fixtures/observation-compatibility.json`

**通过条件**　缺失、实测零和估计互异。理论、净差、交付不互填。既有三钻样本不得算连续生产。

**拟验证命令**

```powershell
node scripts/verify-observation-consumers.mjs --selftest
```

**本人验收**　本人核对既有可用读面。等 BRG-08-01、OBS-05-02 就绪再核三端版本，不伪造面板结果。

**停止与回退**　仅保留能证明的字段，无直接证据时 measuredOutput 仍不可用。

直接后续　[BEN-10-04](#ben-10-04)、[CAM-02-01](#cam-02-01)、[PWR-03-01](#pwr-03-01)、[BRG-09-05](#brg-09-05)、[BRG-10-01](#brg-10-01)、[OBS-06-02](#obs-06-02) · [依赖表](#order)

<a id="ben-10-01"></a>

### BEN-10-01　可复核的隔离环境清单

`BEN → BEN-EVAL → BEN-10 → BEN-10-01` · 第 3 层 · 先行 · 待细化

**工作项**　[L1-00-05](l1-l2-lifecycle-coverage.md#l1-00-05)、[L1-11-01](l1-l2-lifecycle-coverage.md#l1-11-01)、[L2-J5-01](l1-l2-lifecycle-coverage.md#l2-j5-01)

**直接前置**　[GOV-02-01](#gov-02-01)、[BRG-09-02](#brg-09-02)、[LIC-02-01](#lic-02-01)

**范围**　消费版本清单，生成 12 组预期、实载、差异与阻塞记录。禁止自动安装、联网或覆盖。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-environment-matrix.mjs`
- 新增 `evaluation/fixtures/environment-matrix.json`

**通过条件**　V0/X/S、T31/T33、XT31/XT33、D31/D33、F31/F33、H0 完整。旧 JAR 与错组合拒收，W 独列禁用。

**拟验证命令**

```powershell
node scripts/verify-environment-matrix.mjs --selftest
```

**本人验收**　本人核准的隔离实例逐项比对。无许可和缺件列阻塞，另测 6 组联机。

**停止与回退**　只保留脱敏失败表，不触碰用户环境。

直接后续　[BEN-10-02](#ben-10-02)、[BRG-13-01](#brg-13-01)、[KNW-04-01](#knw-04-01)、[KNW-05-01](#knw-05-01)、[ACT-06-01](#act-06-01) · [依赖表](#order)

<a id="ben-10-04"></a>

### BEN-10-04　变更共享合同前的兼容基线

`BEN → BEN-EVAL → BEN-10 → BEN-10-04` · 第 3 层 · 先行 · 待细化

**工作项**　[L1-11-02](l1-l2-lifecycle-coverage.md#l1-11-02)、[L1-11-01](l1-l2-lifecycle-coverage.md#l1-11-01)、[L1-01-01](l1-l2-lifecycle-coverage.md#l1-01-01)、[L2-A4-03](l1-l2-lifecycle-coverage.md#l2-a4-03)

**直接前置**　[BRG-09-02](#brg-09-02)、[OBS-06-01](#obs-06-01)

**适用条件**　共享格式、字段或单位有变更时须提前做兼容验证。首批五卡禁止改变公共协议。

**范围**　复用脱敏输入与发布合同。A 批先测受影响的 2×2 组合，完整发布回归仍在 E 批。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/check-provider-compat.mjs`
- 新增 `evaluation/fixtures/provider-compat.json`

**通过条件**　新旧提供端各配新旧消费端，逐测可选字段、未知枚举、必填缺失和单位改变。缺资格不得写，兼容路径保留可读。

**拟验证命令**

```powershell
node scripts/check-provider-compat.mjs --selftest
```

**本人验收**　本人切换两套本地例子，核四组合可读、失效及禁止写入范围。

**停止与回退**　停用无法安全解释的新能力，保留旧只读基准。

直接后续　[BRG-10-01](#brg-10-01)、[KNW-04-01](#knw-04-01)、[OBS-06-02](#obs-06-02) · [依赖表](#order)

<a id="brg-09-03"></a>

### BRG-09-03　隔离可选提供器故障

`BRG → BRG-SESSION → BRG-09 → BRG-09-03` · 第 3 层 · 先行 · 待细化

**工作项**　[L1-00-04](l1-l2-lifecycle-coverage.md#l1-00-04)、[L1-02-01](l1-l2-lifecycle-coverage.md#l1-02-01)、[L2-A2-02](l1-l2-lifecycle-coverage.md#l2-a2-02)

**直接前置**　[BRG-09-02](#brg-09-02)、[KNW-02-03](../dispatch/KNW.json)

**适用条件**　未核准的可选提供器只测模拟故障，不启用真实构件。实际准入另看 LIC-02-01。

**范围**　按能力隔离提供器，沿用原版读取。本卡不集成新 Mod。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/RuntimeCapabilities.java`　须由 [BRG-09-02](#brg-09-02) 先创建。
- 新增 `bridge-mod/src/main/java/mindustrymcp/OptionalProviderProbe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/OptionalProviderProbeSelfCheck.java`

**通过条件**　缺类、缺成员、抛错、错单位、空结果下原版状态与预检均 5/5。单一异常不拖垮全局。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.OptionalProviderProbeSelfCheck
```

**本人验收**　用已获准组合展示单项降级和原版查询，列真实来源。

**停止与回退**　关闭异常适配，保留原版与失败原因。

直接后续　[BRG-13-01](#brg-13-01)、[KNW-04-01](#knw-04-01)、[KNW-05-01](#knw-05-01) · [依赖表](#order) · [重叠文件](#files)

<a id="brg-09-04"></a>

### BRG-09-04　七种局态的只读判定

`BRG → BRG-SESSION → BRG-09 → BRG-09-04` · 第 3 层 · 先行 · 待细化

**工作项**　[L1-10-01](l1-l2-lifecycle-coverage.md#l1-10-01)、[L2-A1-02](l1-l2-lifecycle-coverage.md#l2-a1-02)、[L2-A3-03](l1-l2-lifecycle-coverage.md#l2-a3-03)

**直接前置**　[BRG-09-01](#brg-09-01)、[OBS-01-02](../dispatch/OBS.json)、[BRG-09-02](#brg-09-02)

**范围**　复用当前观察者和已有事件读面，分未连接、加载、等待角色、活动、暂停、切换和离开。事件游标在 B 批后另联调。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SessionReadiness.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SessionReadinessSelfCheck.java`

**通过条件**　地图已见但等待角色、暂停、重连和换队不报可操作。菜单、波次变化不算终局。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SessionReadinessSelfCheck
```

**本人验收**　本人在隔离现场看角色和授权变化，限制期间验证角色动作拒绝或受限。

**停止与回退**　状态不明收回动作资格，保留证据，不主动离服。

直接后续　[BRG-09-05](#brg-09-05)、[BRG-10-02](#brg-10-02) · [依赖表](#order) · [重叠文件](#files)

<a id="cam-02-01"></a>

### CAM-02-01　隔离主备存档只读清单

`CAM → CAM-FIDELITY → CAM-02 → CAM-02-01` · 第 3 层 · 先行 · 待细化

**工作项**　[L1-09-01](l1-l2-lifecycle-coverage.md#l1-09-01)、[L2-J3-03](l1-l2-lifecycle-coverage.md#l2-j3-03)

**直接前置**　[BRG-09-01](#brg-09-01)、[OBS-06-01](#obs-06-01)、[CAM-01-03](../dispatch/CAM.json)

**范围**　复用 list_saves 与扇区冲突保护，仅读白名单元数据与脱敏标识。不保存、不加载。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/SaveInventory.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/SaveInventorySelfCheck.java`

**通过条件**　主档、备份、缺档、损坏、同名异区、受限均可区分，加载和写入为零。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.SaveInventorySelfCheck
```

**本人验收**　本人对照隔离副本，确认不强载、不重置、不返回私人路径。

**停止与回退**　身份不明停止比对，原副本不变。

直接后续　[BRG-09-05](#brg-09-05)、[ACT-06-01](#act-06-01)、[ACT-07-01](#act-07-01) · [依赖表](#order) · [重叠文件](#files)

<a id="pwr-03-01"></a>

### PWR-03-01　逐网供电与恢复读数

`PWR → PWR-GRAPH → PWR-03 → PWR-03-01` · 第 3 层 · 知识与供厂 · 待细化

**工作项**　[L1-03-05](l1-l2-lifecycle-coverage.md#l1-03-05)、[L2-C1-02](l1-l2-lifecycle-coverage.md#l2-c1-02)、[L2-C3-03](l1-l2-lifecycle-coverage.md#l2-c3-03)

**直接前置**　[PWR-01-01](../dispatch/PWR.json)、[PWR-01-02](../dispatch/PWR.json)、[PWR-02-01](../dispatch/PWR.json)、[OBS-06-01](#obs-06-01)

**范围**　复用逐网拆解，按网与采样时刻区分功率、储能与供给资格。不建立另一套电力规划器。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/PowerNetworkInspector.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PowerWindowEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PowerWindowEvidenceSelfCheck.java`

**通过条件**　两独立网、一侧缺电、合网、拆网、蓄电耗尽及恢复。全局正值不可证明断网有效。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PowerWindowEvidenceSelfCheck
```

**本人验收**　本人对照同一硅线断网前后与实际复产，记录缺测，不能补写历史跳过项。

**停止与回退**　退回单网原始数据，拓扑变动后拒绝旧供电证明。

直接后续　[OBS-06-03](#obs-06-03) · [依赖表](#order)

<a id="ben-10-02"></a>

### BEN-10-02　分段性能与空载基准

`BEN → BEN-EVAL → BEN-10 → BEN-10-02` · 第 4 层 · 先行 · 待细化

**工作项**　[L1-00-06](l1-l2-lifecycle-coverage.md#l1-00-06)、[L1-11-04](l1-l2-lifecycle-coverage.md#l1-11-04)、[L2-J5-02](l1-l2-lifecycle-coverage.md#l2-j5-02)

**直接前置**　[BEN-10-01](#ben-10-01)

**范围**　建立分位数、采集时长、分配和体积基线。完整长稳留到 11-04。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-bridge-baseline.mjs`
- 新增 `evaluation/fixtures/bridge-baseline.json`

**通过条件**　同负载至少 3 轮，缺分母或丢样拒收。后续继承日常 P95≤0.5ms 且退化≤5%，正式和深度增量≤1ms 且退化≤10%。

**拟验证命令**

```powershell
node scripts/verify-bridge-baseline.mjs --selftest
```

**本人验收**　本人核查隔离原版和常用组合的同工况原始分布，报告缺测。

**停止与回退**　关闭新增探测，保留同负载对照和异常。

直接后续　[BEN-12-01](#ben-12-01) · [依赖表](#order)

<a id="brg-09-05"></a>

### BRG-09-05　只定义重载与终局交接样例

`BRG → BRG-SESSION → BRG-09 → BRG-09-05` · 第 4 层 · 先行 · 待细化

**工作项**　[L1-09-04](l1-l2-lifecycle-coverage.md#l1-09-04)、[L1-10-04](l1-l2-lifecycle-coverage.md#l1-10-04)、[L2-J3-01](l1-l2-lifecycle-coverage.md#l2-j3-01)、[L2-J5-01](l1-l2-lifecycle-coverage.md#l2-j5-01)

**直接前置**　[BRG-09-04](#brg-09-04)、[OBS-06-01](#obs-06-01)、[CAM-02-01](#cam-02-01)

**适用条件**　只提前写输入输出。09-04 按 C 批做实际对账，10-04 按 D 批做实际封存。

**范围**　仅规定新局事实、旧检查点、规则/内容差异、末次可靠窗口和缺口的输入输出。不执行加载、持久化或封存。

**候选 ExactWriteSet**　2 个整文件

- 新增 `evaluation/fixtures/reload-and-final-evidence.json`
- 新增 `scripts/verify-lifecycle-examples.mjs`

**通过条件**　同波异布局、缺 Mod、早档分开。B2 后终局只留两窗且第三窗缺失。重复终局不重计，不作正式达标。

**拟验证命令**

```powershell
node scripts/verify-lifecycle-examples.mjs --selftest
```

**本人验收**　本人看两份样例的差异与不可判定项。真实重载归 C 批、实际封存归 D 批。

**停止与回退**　丢弃过期授权，不由旧检查点重建事实。

[依赖表](#order)

<a id="brg-10-01"></a>

### BRG-10-01　授权视野与快照拒绝

`BRG → BRG-SESSION → BRG-10 → BRG-10-01` · 第 4 层 · 先行 · 待细化

**工作项**　[L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-B1-01](l1-l2-lifecycle-coverage.md#l2-b1-01)

**直接前置**　[BRG-09-01](#brg-09-01)、[OBS-06-01](#obs-06-01)、[BRG-02-01](../dispatch/BRG.json)、[BRG-04-01](../dispatch/BRG.json)、[BRG-07-01](../dispatch/BRG.json)、[BEN-10-04](#ben-10-04)

**未核销的正式前置**　[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**范围**　沿用原扫描上限与同帧冻结。先验边界、观察主体、阵营及当前可见性。不能证明范围可见则整请求无事实载荷拒绝。不引入部分掩码或改公开工具。

**候选 ExactWriteSet**　5 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PlanningVisibility.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PlanningVisibilitySelfCheck.java`

**通过条件**　N−1/N/N+1 分开测。已探索但失视、雾未同步、换队旧页、无头主体未绑定均失败。只改变隐区矿物、建筑和桥，返回不得泄漏差异。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PlanningVisibilitySelfCheck
```

**本人验收**　本人比客户端和可信宿主的无雾、动态、静态雾。可见正例完整，失视不得产生坐标、数量或可反推的摘要。

**停止与回退**　关停不能证明可见的路径并返回原因。保留旧版可读场景，不把失视填为零。

直接后续　[BRG-10-02](#brg-10-02)、[CMP-10-01](#cmp-10-01) · 交接　[R01](#r01) · [依赖表](#order) · [重叠文件](#files)

<a id="brg-13-01"></a>

### BRG-13-01　X 启动与会话边界

`BRG → BRG-SESSION → BRG-13 → BRG-13-01` · 第 4 层 · 首条铜线 · 待细化

**工作项**　[L1-02-01](l1-l2-lifecycle-coverage.md#l1-02-01)、[L1-02-06](l1-l2-lifecycle-coverage.md#l1-02-06)

**直接前置**　[BRG-09-03](#brg-09-03)、[LIC-02-01](#lic-02-01)、[BEN-10-01](#ben-10-01)、[OBS-01-02](../dispatch/OBS.json)

**范围**　沿用本机玩家与事件读取，核对 X B518 实际加载、输入、事件和结构化能力，增强客户端不扩大视野。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ClientPlayerHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/LoaderReadiness.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/LoaderReadinessSelfCheck.java`

**通过条件**　V0 与 X 固定同图，连续重连 3 次，零旧消息、零重复通知。增强未加载仍可用原版。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.LoaderReadinessSelfCheck
```

**本人验收**　本人比 V0、X、D31/D33 同条件事件，主体和版本错配不能宣称支持。

**停止与回退**　隔离失效能力，保留原版，不改玩家配置。

直接后续　[BEN-12-01](#ben-12-01) · [依赖表](#order)

<a id="knw-04-01"></a>

### KNW-04-01　分版确认 TMI 原始读取

`KNW → KNW-TMI → KNW-04 → KNW-04-01` · 第 4 层 · 知识与供厂 · 待细化

**工作项**　[L1-02-02](l1-l2-lifecycle-coverage.md#l1-02-02)、[L2-A2-01](l1-l2-lifecycle-coverage.md#l2-a2-01)、[L2-A2-03](l1-l2-lifecycle-coverage.md#l2-a2-03)

**直接前置**　[LIC-02-01](#lic-02-01)、[BRG-09-03](#brg-09-03)、[KNW-02-02](../dispatch/KNW.json)、[KNW-02-03](../dispatch/KNW.json)、[KNW-03-01](../dispatch/KNW.json)、[BEN-10-01](#ben-10-01)、[BEN-10-04](#ben-10-04)

**适用条件**　命令先验 Java。既有知识校验脚本另按其接入条件在独立环境运行，须保留各版本原始来源。

**范围**　经本版本许可准入后分探 3.1a 与 3.3，记录实载、原值、单位、周期及降级原因。无头只用原版。

**候选 ExactWriteSet**　5 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/TmiKnowledgeProvider.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 修改 `bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java`
- 修改 `scripts/verify-knowledge-contract.mjs`

**通过条件**　V0/T31/T33/D31/D33 各 18，共 90。每版至少一条原生可比、一次实际原始读取。空、异常、错版只许回退，不得标支持。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.knowledge.TmiKnowledgeProviderSelfCheck
```

**本人验收**　本人逐版查石墨与煤、星球和原始来源。无许可或构件缺失保持阻塞，不拿 3.3 代测。

**停止与回退**　关掉该版本适配，保留诚实原版回退。

直接后续　[KNW-04-02](#knw-04-02)、[OBS-06-03](#obs-06-03)、[BEN-12-01](#ben-12-01) · 交接　[R04](#r04) · [依赖表](#order) · [重叠文件](#files)

<a id="knw-05-01"></a>

### KNW-05-01　隔离蓝图来源只读枚举

`KNW → KNW-05 → KNW-05-01` · 第 4 层 · 首条铜线 · 待细化

**工作项**　[L1-02-04](l1-l2-lifecycle-coverage.md#l1-02-04)、[L1-02-06](l1-l2-lifecycle-coverage.md#l1-02-06)

**直接前置**　[LIC-02-01](#lic-02-01)、[BRG-09-03](#brg-09-03)、[BEN-10-01](#ben-10-01)

**范围**　提供独立内部只读入口，仅在获许可的隔离目录核已导入与可解码缓存副本，按真实路径限定范围，保留多来源。严禁读真实用户目录和自动联网、下载、导入。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ContentHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TemplateInventory.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TemplateInventorySelfCheck.java`

**通过条件**　已导入、仅缓存、重复、损坏、仅远程索引。越界链接和目录联接均拒绝，网络请求、世界写和导入增量都是 0。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TemplateInventorySelfCheck
```

**本人验收**　本人用授权测试模板核来源、链接、只读数量不变，缺正文只给限制，禁用越界内容。

**停止与回退**　关闭缓存路径，保留安全的已导入列表。

直接后续　[CMP-16-01](#cmp-16-01)、[BEN-12-01](#ben-12-01) · [依赖表](#order)

<a id="obs-06-02"></a>

### OBS-06-02　同窗九类读数与残差核验

`OBS → OBS-RUNTIME → OBS-06 → OBS-06-02` · 第 4 层 · 知识与供厂 · 待细化

**工作项**　[L1-03-01](l1-l2-lifecycle-coverage.md#l1-03-01)、[L1-03-02](l1-l2-lifecycle-coverage.md#l1-03-02)、[L2-A3-02](l1-l2-lifecycle-coverage.md#l2-a3-02)、[L2-B3-02](l1-l2-lifecycle-coverage.md#l2-b3-02)

**直接前置**　[OBS-06-01](#obs-06-01)、[OBS-03-01](../dispatch/OBS.json)、[BEN-10-04](#ben-10-04)

**适用条件**　先验脱敏样例与守恒。多源实收和正式发布分别等 OBS-04-02、BRG-08-01，未覆盖部分不得承诺。

**范围**　先验单线，联产另等 OBS-04-02 和 BRG-08-01。按物料对理论、估算、生产、消耗、交接、实收、净差、在途变化、残差独立复算，不另起采集器。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-window-balance.mjs`
- 新增 `evaluation/fixtures/window-balance.json`

**通过条件**　生产480、库存增60、交付420、核耗300、净增120。多源只知总和不得均分。1 件残差、缺边界、跨局均不可闭合。

**拟验证命令**

```powershell
node scripts/verify-window-balance.mjs --selftest
```

**本人验收**　本人从已获准实测包核对桥槽、共享仓和同一窗口，未知量不填零。

**停止与回退**　退回有来源的原始读数，不作唯一归因。

直接后续　[LOG-04-01](#log-04-01)、[OBS-06-03](#obs-06-03)、[BEN-12-01](#ben-12-01) · [依赖表](#order)

<a id="brg-10-02"></a>

### BRG-10-02　按实际依赖重验局部变化

`BRG → BRG-SESSION → BRG-10 → BRG-10-02` · 第 5 层 · 先行 · 待细化

**工作项**　[L1-01-03](l1-l2-lifecycle-coverage.md#l1-01-03)、[L2-A3-03](l1-l2-lifecycle-coverage.md#l2-a3-03)、[L2-A4-02](l1-l2-lifecycle-coverage.md#l2-a4-02)

**直接前置**　[BRG-10-01](#brg-10-01)、[BRG-09-04](#brg-09-04)、[BRG-05-01](../dispatch/BRG.json)

**未核销的正式前置**　[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**范围**　用局部足迹、实体、朝向、配置、预算、规则和授权判定过期。不削弱已签冻结复采。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/PlanningDependencies.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/PlanningDependenciesSelfCheck.java`

**通过条件**　远端无关变化可复用几何候选，原地同型重建、转向、预算不足、换队和规则变化均禁止旧授权施工。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.PlanningDependenciesSelfCheck
```

**本人验收**　本人比同一局和同图重开，观察新鲜度、复核时刻与拒绝理由。

**停止与回退**　证据不足使相关候选失效，重新采集再确认。

直接后续　[ACT-06-01](#act-06-01)、[BRG-11-01](#brg-11-01)、[BRG-12-01](#brg-12-01)、[CMP-16-01](#cmp-16-01)、[ACT-07-01](#act-07-01) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-10-01"></a>

### CMP-10-01　规划端校验快照资格

`CMP → CMP-CALC → CMP-10 → CMP-10-01` · 第 5 层 · 先行 · 待细化

**工作项**　[L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-B1-02](l1-l2-lifecycle-coverage.md#l2-b1-02)

**直接前置**　[BRG-10-01](#brg-10-01)、[CMP-04-03](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**范围**　在入口、分页与重放核版本、范围、当前视野及主体，区分未知与截断。只读不施工。

**候选 ExactWriteSet**　5 个整文件

- 修改 `mcp-server/src/planning/bridgePlanningClient.ts`
- 修改 `mcp-server/src/planning/jointMiningSnapshot.ts`
- 修改 `mcp-server/src/planning/miningSnapshot.ts`
- 新增 `mcp-server/src/planning/visibilityGuard.ts`
- 新增 `mcp-server/test/planningVisibility.test.mjs`

**通过条件**　工业 (12,6) 未证实不得穿带，普通 (11,21) 未知不得放钻。缺格、同局换队、旧版无证明拒绝，合法实墙可绕路。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningVisibility.test.mjs
```

**本人验收**　本人运行可见、失视、缺页和旧版回放，核原因及零入队。同案实建按工业门禁。

**停止与回退**　撤下新资格，未证明视野的输入不发可施工方案。

直接后续　[CMP-10-02](#cmp-10-02)、[CMP-13-01](#cmp-13-01) · 交接　[R01](#r01) · [依赖表](#order) · [重叠文件](#files)

<a id="knw-04-02"></a>

### KNW-04-02　身份、条件与原始栈一致

`KNW → KNW-TMI → KNW-04 → KNW-04-02` · 第 5 层 · 知识与供厂 · 待细化

**工作项**　[L1-02-03](l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-A2-01](l1-l2-lifecycle-coverage.md#l2-a2-01)、[L2-E1-02](l1-l2-lifecycle-coverage.md#l2-e1-02)

**直接前置**　[KNW-04-01](#knw-04-01)、[KNW-01-04](../dispatch/KNW.json)

**范围**　以来源、类型、内部名、版本和内容集识别配方。保留适用条件、可选、概率和未知字段，不把静态工艺图当数据。

**候选 ExactWriteSet**　5 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/ProductionDependencyGraph.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/knowledge/VanillaKnowledgeProvider.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/knowledge/RecipeIdentitySelfCheck.java`

**通过条件**　同名异源、可选输入、概率产出、未知消耗器、循环各 1 例，误合并 0。未知不得报确定产量。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.knowledge.RecipeIdentitySelfCheck
```

**本人验收**　本人比较两版和原版同资源，核原始单位与冲突保留，不能用概率副产保底。

**停止与回退**　停用冲突项，保留原值与限制。

直接后续　[BRG-12-01](#brg-12-01)、[CMP-12-01](#cmp-12-01) · 交接　[R04](#r04) · [依赖表](#order) · [重叠文件](#files)

<a id="log-04-01"></a>

### LOG-04-01　运输端口和阻塞证据

`LOG → LOG-DIAG → LOG-04 → LOG-04-01` · 第 5 层 · 知识与供厂 · 待细化

**工作项**　[L1-03-03](l1-l2-lifecycle-coverage.md#l1-03-03)、[L2-B3-03](l1-l2-lifecycle-coverage.md#l2-b3-03)、[L2-C2-01](l1-l2-lifecycle-coverage.md#l2-c2-01)、[L2-C2-02](l1-l2-lifecycle-coverage.md#l2-c2-02)

**直接前置**　[OBS-06-02](#obs-06-02)、[BRG-08-01](../dispatch/BRG.json)、[BRG-07-01](../dispatch/BRG.json)、[LOG-01-01](../dispatch/LOG.json)、[LOG-01-02](../dispatch/LOG.json)、[LOG-01-03](../dispatch/LOG.json)、[LOG-02-01](../dispatch/LOG.json)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BEN-08-03](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[BRG-08-01](../dispatch/BRG.json)、[OBS-04-02](../dispatch/OBS.json)，含间接依赖。

**范围**　复用拓扑和观测窗口，验证普通带、交叉器、分类器、桥与卸载器各接收面。高级运输按后续章节独立复测。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialOutletTrace.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TransportWindowEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TransportWindowEvidenceSelfCheck.java`

**通过条件**　5 类各正常/阻塞。双窗各≥600 tick，540/600 与 539/600 结果相反。只见满槽或缺审核 K 不得报持续饱和。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TransportWindowEvidenceSelfCheck
```

**本人验收**　本人实建错向、满仓、脉冲、恢复，对照拓扑和实收。断点与推测分开。

**停止与回退**　撤回未经证实的诊断，回显原端口与缺证原因。

直接后续　[CMP-12-02](#cmp-12-02)、[CMP-14-02](#cmp-14-02) · [依赖表](#order) · [重叠文件](#files)

<a id="obs-06-03"></a>

### OBS-06-03　石墨与硅的进料、供电及实收

`OBS → OBS-RUNTIME → OBS-06 → OBS-06-03` · 第 5 层 · 知识与供厂 · 待细化

**工作项**　[L1-03-04](l1-l2-lifecycle-coverage.md#l1-03-04)、[L2-C1-02](l1-l2-lifecycle-coverage.md#l2-c1-02)、[L2-C1-03](l1-l2-lifecycle-coverage.md#l2-c1-03)

**直接前置**　[OBS-06-02](#obs-06-02)、[KNW-04-01](#knw-04-01)、[PWR-03-01](#pwr-03-01)、[BEN-04-01](../dispatch/BEN.json)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BEN-04-01](../dispatch/BEN.json)，含间接依赖。

**范围**　消费既有读面，工厂缓冲、电网和终点同窗对齐。保留石墨和硅各工况差异，不承诺逐次产出。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/FactoryWindowEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/FactoryWindowEvidenceSelfCheck.java`

**通过条件**　两厂×正常、缺料、失电、出口满。复用逐网证据，断电和恢复逐窗记录。全局余电不得掩盖断网。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.FactoryWindowEvidenceSelfCheck
```

**本人验收**　本人验证煤电、炉煤分别到位，核正常实收、断电停产及恢复。逐次产出无直接证据时 available=false、values=null。

**停止与回退**　无法关联证据时回到单项事实，不发布虚构毛产量。

直接后续　[CMP-12-02](#cmp-12-02) · [依赖表](#order)

<a id="act-06-01"></a>

### ACT-06-01　统一原生建造成功判据

`ACT → ACT-EXEC → ACT-06 → ACT-06-01` · 第 6 层 · 先行 · 待细化

**工作项**　[L1-01-04](l1-l2-lifecycle-coverage.md#l1-01-04)、[L1-04-06](l1-l2-lifecycle-coverage.md#l1-04-06)、[L2-A4-02](l1-l2-lifecycle-coverage.md#l2-a4-02)

**直接前置**　[BRG-10-02](#brg-10-02)、[ACT-03-01](../dispatch/ACT.json)、[CMP-01-03](../dispatch/CMP.json)、[BEN-10-01](#ben-10-01)、[CAM-02-01](#cam-02-01)

**未核销的正式前置**　[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**范围**　提取单块、批次、蓝图的目标一致性与归属判据。区分已存在、已排队、在建、实际核验和后续被毁。

**候选 ExactWriteSet**　5 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/BuildMatch.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/BuildMatchSelfCheck.java`

**通过条件**　单块与批次 16+8 配置，共 24×3 轮×3 环境=216 次。正例全过，错向、错队、错锚、同型替换、错配置误报 0。另验无建造能力、限流尾项、队友先建和远端独立配置的正误、迟到、无回读。不抵扣 216 次。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.BuildMatchSelfCheck
```

**本人验收**　本人在 V0、D31、D33 用有方向传送带、分类器、桥链接对照实际实体及操作归属。蓝图实发另获授权，placedCount、实际入队、完工分列。

**停止与回退**　不确定只回未证实，保留现场，不拆玩家建筑。

直接后续　[ACT-06-02](#act-06-02) · 交接　[R07](#r07) · [依赖表](#order) · [重叠文件](#files)

<a id="brg-11-01"></a>

### BRG-11-01　联合冻结补全核心池周界

`BRG → BRG-SESSION → BRG-11 → BRG-11-01` · 第 6 层 · 条件补差 · 待细化

**工作项**　[L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-03-03](l1-l2-lifecycle-coverage.md#l1-03-03)、[L2-B1-02](l1-l2-lifecycle-coverage.md#l2-b1-02)、[L2-B1-03](l1-l2-lifecycle-coverage.md#l2-b1-03)

**直接前置**　[BRG-07-01](../dispatch/BRG.json)、[BRG-10-02](#brg-10-02)

**未核销的正式前置**　[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**适用条件**　先核 BRG-07-01 的真实周界与旧流。已满足时撤销本提案，记录复用及受影响依赖。

**范围**　仅在既有 BRG-07-01 交接仍缺原生事实时提审。核每成员完整周界、可接入点与方向、缓存、外部干预及失效。不自授运力 K。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/CorePerimeterEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/CorePerimeterEvidenceSelfCheck.java`

**通过条件**　共享仓足迹在框内但外圈缺一格、空带后接入、隐藏口、同格换仓，均不得默认为零旧流。封闭可见正例逐物理口去重。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.CorePerimeterEvidenceSelfCheck
```

**本人验收**　本人在隔离同图变更外圈一路，观察快照失效、原因和重验，预检不入队。

**停止与回退**　未覆盖的口或池保持 UNKNOWN。既有卡已供足则撤销本提案。

交接　[R03](#r03) · [依赖表](#order) · [重叠文件](#files)

<a id="brg-12-01"></a>

### BRG-12-01　按格声明壁矿、沙与喷口

`BRG → BRG-SESSION → BRG-12 → BRG-12-01` · 第 6 层 · 红星与单位 · 待细化

**工作项**　[L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L1-01-03](l1-l2-lifecycle-coverage.md#l1-01-03)、[L1-02-03](l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-D1-01](l1-l2-lifecycle-coverage.md#l2-d1-01)、[L2-D3-01](l1-l2-lifecycle-coverage.md#l2-d3-01)

**直接前置**　[BRG-10-02](#brg-10-02)、[KNW-04-02](#knw-04-02)

**未核销的正式前置**　[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**范围**　在已授权同帧范围内分开地表 drop、wallDrop、sand、steam 及可建性。提供器只给规则，不推断坐标。

**候选 ExactWriteSet**　4 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TerrainEvidence.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TerrainEvidenceSelfCheck.java`

**通过条件**　地表、壁矿、同物叠层、已知无、未测各一例。完整喷口九格、部分覆盖、零值、缺一格分别返回。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TerrainEvidenceSelfCheck
```

**本人验收**　本人核同图同格原生属性和雾区拒绝，换墙、转向和缺格会使旧结果失效。

**停止与回退**　退回已证地表读数。依赖壁矿或喷口的规划暂停。

直接后续　[CMP-15-01](#cmp-15-01) · 交接　[R02](#r02) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-10-02"></a>

### CMP-10-02　阻止绕开客户端的离线求解

`CMP → CMP-CALC → CMP-10 → CMP-10-02` · 第 6 层 · 先行 · 待细化

**工作项**　[L1-01-02](l1-l2-lifecycle-coverage.md#l1-01-02)、[L2-A3-01](l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-B2-01](l1-l2-lifecycle-coverage.md#l2-b2-01)

**直接前置**　[CMP-10-01](#cmp-10-01)、[CMP-06-02](../dispatch/CMP.json)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**范围**　复用资格校验，对直接快照、导入、离线夹具分开标注。历史合成夹具允许在明确模拟域回归，不能换取执行权。

**候选 ExactWriteSet**　5 个整文件

- 修改 `mcp-server/src/planning/industrialEvaluator.ts`
- 修改 `mcp-server/src/planning/industrialRoutes.ts`
- 修改 `mcp-server/src/planning/spatialCandidates.ts`
- 修改 `mcp-server/src/planning/solver.ts`
- 修改 `mcp-server/test/planningVisibility.test.mjs`　须由 [CMP-10-01](#cmp-10-01) 先创建。

**通过条件**　直调、回放、重复分页与跨局混拼各一对。未证明依赖区时 UNKNOWN 或明确拒绝，有效可见对照可行，模拟标记不可提升。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/planningVisibility.test.mjs
```

**本人验收**　本人以同一隐藏格分别走 CLI 与内存重放，核无候选泄漏、无可执行资格。

**停止与回退**　禁用缺证求解，保留旧基准独立回放。

直接后续　[CMP-11-02](#cmp-11-02)、[CMP-14-01](#cmp-14-01)、[CMP-15-01](#cmp-15-01)、[ACT-06-03](#act-06-03) · 交接　[R01](#r01) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-12-01"></a>

### CMP-12-01　从真实提供器投影到需求

`CMP → CMP-CALC → CMP-12 → CMP-12-01` · 第 6 层 · 知识与供厂 · 待细化

**工作项**　[L1-02-02](l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-03](l1-l2-lifecycle-coverage.md#l1-02-03)、[L2-A2-03](l1-l2-lifecycle-coverage.md#l2-a2-03)、[L2-E1-01](l1-l2-lifecycle-coverage.md#l2-e1-01)、[L2-E1-02](l1-l2-lifecycle-coverage.md#l2-e1-02)

**直接前置**　[KNW-04-02](#knw-04-02)、[CMP-04-02](../dispatch/CMP.json)

**范围**　实际经投影和需求计算校验内外来源、分版单位和同物多目标。四线只认原版，同版合法多生产者不得误拒。

**候选 ExactWriteSet**　5 个整文件

- 修改 `mcp-server/src/planning/knowledgeProjection.ts`
- 修改 `mcp-server/src/cmp/productionDemand.ts`
- 修改 `mcp-server/src/planning/industrialDemand.ts`
- 修改 `mcp-server/test/knowledgeProjection.test.mjs`
- 修改 `mcp-server/test/productionDemand.test.mjs`

**通过条件**　0.05 件/tick×120=6 件/周期=3 件/秒。外层冲突、未选中混源、错误单位、共享煤双订都拒绝确定承诺。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/knowledgeProjection.test.mjs mcp-server/test/productionDemand.test.mjs
```

**本人验收**　本人把两版真实查询喂至需求端，核建造与消耗分账，四线负例仍拒 TMI。

**停止与回退**　回到已证原版路径，未知来源禁止自动配比。

直接后续　[CMP-12-02](#cmp-12-02) · 交接　[R04](#r04) · [依赖表](#order)

<a id="cmp-13-01"></a>

### CMP-13-01　逐物理口与共享池运力验证

`CMP → CMP-CALC → CMP-13 → CMP-13-01` · 第 6 层 · 条件补差 · 待细化

**工作项**　[L2-B1-03](l1-l2-lifecycle-coverage.md#l2-b1-03)、[L2-B3-01](l1-l2-lifecycle-coverage.md#l2-b3-01)、[L2-B4-01](l1-l2-lifecycle-coverage.md#l2-b4-01)、[L2-A3-03](l1-l2-lifecycle-coverage.md#l2-a3-03)

**直接前置**　[CMP-09-01](../dispatch/CMP.json)、[BEN-08-01](../dispatch/BEN.json)、[CMP-10-01](#cmp-10-01)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**适用条件**　先核 CMP-09-01 的逐口、共享池和旧流上界证明。覆盖则撤销，部分覆盖则缩小范围。

**范围**　先让 CMP-09-01 在已签范围内履约。仅在存在独立扩展需求时提审。用真实证书校验工况及同一局，旧流速率与整窗件数上界分开。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/coreCapacityProof.ts`
- 修改 `mcp-server/src/planning/jointMiningPlan.ts`　须由 [CMP-09-01](../dispatch/CMP.json) 先创建。
- 新增 `mcp-server/test/coreCapacityProof.test.mjs`
- 新增 `evaluation/fixtures/core-capacity.json`

**通过条件**　逐口和池验 ΣD+E≤K。逐料验旧上界+计划上界＜余量，余量 100 时 99/100/101 为过/拒/拒。缺周界、缺池 K、窗短 1 tick 只报未知。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/coreCapacityProof.test.mjs
```

**本人验收**　若源头采用 BRG-11-01，先完成该补差再验。本人对照两口分别可行但总量超池、隐藏旧缓存、共仓去重和独立正例。需同条件批准证据，不能用注入常数。

**停止与回退**　原卡已完整消费则撤销。若缺 BRG-11-01 的新事实，先改提案依赖再审。未证实不发施工。

交接　[R03](#r03) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-16-01"></a>

### CMP-16-01　把授权模板投影到冲突坐标

`CMP → CMP-CALC → CMP-16 → CMP-16-01` · 第 6 层 · 首条铜线 · 待细化

**工作项**　[L1-02-05](l1-l2-lifecycle-coverage.md#l1-02-05)、[L2-A3-01](l1-l2-lifecycle-coverage.md#l2-a3-01)、[L2-A4-01](l1-l2-lifecycle-coverage.md#l2-a4-01)

**直接前置**　[KNW-05-01](#knw-05-01)、[BRG-10-02](#brg-10-02)、[CMP-01-03](../dispatch/CMP.json)

**未核销的正式前置**　[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**范围**　复用原生预检，输出相对坐标、占地、朝向、配置与冲突反馈。未知逻辑配置只列限制，不授权施工。

**候选 ExactWriteSet**　5 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BlueprintPreflight.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/TemplateProjection.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/TemplateProjectionSelfCheck.java`
- 新增 `mcp-server/src/planning/templateProjection.ts`
- 新增 `mcp-server/test/templateProjection.test.mjs`

**通过条件**　至少 4 张模板×4 个方向。逐向对坐标、桥、分类器、节点和多格锚点，四转复原。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.TemplateProjectionSelfCheck
node --test mcp-server/test/templateProjection.test.mjs
```

**本人验收**　本人对一格占用前后定位冲突，检查世界和模板均未变化。

**停止与回退**　只列可解释结构，不返回自动施工资格。

[依赖表](#order)

<a id="act-06-02"></a>

### ACT-06-02　通用请求的超时与对账

`ACT → ACT-EXEC → ACT-06 → ACT-06-02` · 第 7 层 · 先行 · 待细化

**工作项**　[L1-01-05](l1-l2-lifecycle-coverage.md#l1-01-05)、[L2-A4-02](l1-l2-lifecycle-coverage.md#l2-a4-02)

**直接前置**　[ACT-06-01](#act-06-01)、[BRG-01-03](../dispatch/BRG.json)、[ACT-03-02](../dispatch/ACT.json)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**范围**　复用工业丢回执语义，区分未开始取消和已开始未确认。绑定原键、内容、实例及迟到响应。不自动重放。

**候选 ExactWriteSet**　5 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/OperationTracker.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`
- 修改 `mcp-server/src/bridgeClient.ts`
- 新增 `bridge-mod/src/test/java/mindustrymcp/OperationReconcileSelfCheck.java`

**通过条件**　同键并发两次，提交前、入队后、完工后分别断响应。未开始 0 副作用，其余≤1。首包丢失拿不到操作 UUID 仍按稳定键查。同键异文、重启、迟到保留理由，分查扣费、入队与配置次数。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.OperationReconcileSelfCheck
```

**本人验收**　本人模拟隔离故障，核原生写入计数、账本、未知分支和恢复后的目标归属。

**停止与回退**　遇未知停发，保留旧请求供查证。禁止用新键补发。

直接后续　[ACT-07-01](#act-07-01)、[BEN-10-03](#ben-10-03)、[ACT-06-03](#act-06-03) · 交接　[R07](#r07) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-11-02"></a>

### CMP-11-02　达标省料与预算内增产

`CMP → CMP-CALC → CMP-11 → CMP-11-02` · 第 7 层 · 通用目标 · 待细化

**工作项**　[L2-A1-01](l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A4-01](l1-l2-lifecycle-coverage.md#l2-a4-01)、[L2-B2-03](l1-l2-lifecycle-coverage.md#l2-b2-03)

**直接前置**　[CMP-11-01](#cmp-11-01)、[CMP-05-03](../dispatch/CMP.json)、[CMP-10-02](#cmp-10-02)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**范围**　复用原有可行候选和有理数。省料先达标再按调用方顺序比较。增产先过材料上限。计算额度另计，不改四榜定义。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/intentRanking.ts`
- 修改 `mcp-server/src/planning/intentCli.ts`　须由 [CMP-11-01](#cmp-11-01) 先创建。
- 修改 `mcp-server/src/planning/solver.ts`
- 新增 `mcp-server/test/intentRanking.test.mjs`

**通过条件**　两可行案铜铅成本 (3,8)/(5,4)，倒换优先序应换赢家。产量 6/8 成本 10/12，材料上限 10→12 选 6→8。截断只报已知最好。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/intentRanking.test.mjs
```

**本人验收**　本人固定输入和搜索预算，只改资源顺序、材料上限各一次，核所有淘汰理由。

**停止与回退**　不可比给出证据缺口，不填汇率，不换成旧 J。

直接后续　[CMP-11-03](#cmp-11-03) · 交接　[R06](#r06) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-14-01"></a>

### CMP-14-01　补钻与出货路线交叉试排

`CMP → CMP-ROUTE → CMP-14 → CMP-14-01` · 第 7 层 · 布局增量 · 待细化

**工作项**　[L2-B2-01](l1-l2-lifecycle-coverage.md#l2-b2-01)、[L2-B2-02](l1-l2-lifecycle-coverage.md#l2-b2-02)、[L2-B2-03](l1-l2-lifecycle-coverage.md#l2-b2-03)、[L2-B1-03](l1-l2-lifecycle-coverage.md#l2-b1-03)

**直接前置**　[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)、[CMP-07-01](../dispatch/CMP.json)、[CMP-10-02](#cmp-10-02)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**适用条件**　仅在现有多片与补钻实测留下布局缺口时提审，先保留原策略对照组。

**范围**　按 L2 Act 1 待议范围，在独立入口把钻位与运输交叉试排，同料满足容量才可合流。保留原独立增线基准、六法同池与旧四榜。

**候选 ExactWriteSet**　5 个整文件

- 修改 `mcp-server/src/planning/miningExpansion.ts`　须由 [CMP-06-02](../dispatch/CMP.json) 先创建。
- 新增 `mcp-server/src/planning/capacityAwareMining.ts`
- 修改 `mcp-server/src/planning/industrialRoutes.ts`
- 修改 `mcp-server/test/miningExpansion.test.mjs`　须由 [CMP-06-02](../dispatch/CMP.json) 先创建。
- 新增 `mcp-server/test/capacityAwareMining.test.mjs`

**通过条件**　两路各 4、独立各容 5 可达 8，共用 5 只能给 5。穷举小图、双叶矿、窄口和桥阵对照。删冗余不减送达、不破连接、去重保留来源。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/miningExpansion.test.mjs mcp-server/test/capacityAwareMining.test.mjs
```

**本人验收**　本人以同矿同预算核对手绘、旧法与新法，逐钻看接触、路径、成本和真实交付。无可核运量不推荐。

**停止与回退**　还原经签的独立增线基准。未签增量不改变旧默认。

直接后续　[CMP-14-02](#cmp-14-02) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-15-01"></a>

### CMP-15-01　红星采集选址与拒绝原因

`CMP → CMP-CALC → CMP-15 → CMP-15-01` · 第 7 层 · 红星与单位 · 待细化

**工作项**　[L2-D1-01](l1-l2-lifecycle-coverage.md#l2-d1-01)、[L2-D1-02](l1-l2-lifecycle-coverage.md#l2-d1-02)、[L2-D1-03](l1-l2-lifecycle-coverage.md#l2-d1-03)、[L2-D3-01](l1-l2-lifecycle-coverage.md#l2-d3-01)

**直接前置**　[BRG-12-01](#brg-12-01)、[CMP-10-02](#cmp-10-02)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**范围**　消费真实坐标，分开方向、首面、射程、等级、能量、地面与整足迹。只交选址，完整供能和气体网络仍归 D2/D3。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/terrainProjection.ts`
- 新增 `mcp-server/src/planning/erekirSiting.ts`
- 新增 `mcp-server/test/erekirSiting.test.mjs`
- 新增 `evaluation/fixtures/erekir-siting.json`

**通过条件**　转向、近墙遮挡、错等级、首批铍不足、喷口少一格。已知无与缺测不得同判，未知暂停受影响候选。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/erekirSiting.test.mjs
```

**本人验收**　本人按同图同位转向、遮挡并复测实际采集、冷凝与入库。

**停止与回退**　收回无法支持的选址，不改写地面为已知无矿。

交接　[R02](#r02) · [依赖表](#order)

<a id="act-07-01"></a>

### ACT-07-01　逐员控制权的只读清单

`ACT → ACT-EXEC → ACT-07 → ACT-07-01` · 第 8 层 · 红星与单位 · 待细化

**工作项**　[L1-05-01](l1-l2-lifecycle-coverage.md#l1-05-01)、[L2-I1-01](l1-l2-lifecycle-coverage.md#l2-i1-01)、[L2-G1-01](l1-l2-lifecycle-coverage.md#l2-g1-01)

**直接前置**　[BRG-09-01](#brg-09-01)、[BRG-10-02](#brg-10-02)、[ACT-06-02](#act-06-02)、[CAM-02-01](#cam-02-01)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**适用条件**　仅对已有单位核控制事实。L1-05-05 完整验收仍依赖 05-04，不能以此跳过单位生产。

**范围**　复用现存单位查询，按请求 ID 保留已消失、无权、被接管与命令不支持原因。本卡只读，不授予命令权。

**候选 ExactWriteSet**　3 个整文件

- 修改 `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- 新增 `bridge-mod/src/main/java/mindustrymcp/UnitControlFacts.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/UnitControlFactsSelfCheck.java`

**通过条件**　未出生、已出生、换单位、失权、换队逐一验。3 可控+1 消失+1 无权返回 5 项。同队不等于可控。

**拟验证命令**

```powershell
gradle -p bridge-mod testClasses "-PmindustryJar=$env:MINDUSTRY_JAR"
java -cp "bridge-mod/build/classes/java/main;bridge-mod/build/classes/java/test;$env:MINDUSTRY_JAR" mindustrymcp.UnitControlFactsSelfCheck
```

**本人验收**　本人隔离切换控制器和角色，核旧代次命中 0，拒绝对象目标无变化。

**停止与回退**　缺主体、原任务或权限则仅列建议，不改目标。

直接后续　[CMP-15-02](#cmp-15-02) · 交接　[R05](#r05) · [依赖表](#order) · [重叠文件](#files)

<a id="ben-10-03"></a>

### BEN-10-03　停发与恢复的独立验收

`BEN → BEN-EVAL → BEN-10 → BEN-10-03` · 第 8 层 · 先行 · 待细化

**工作项**　[L1-01-06](l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-01-05](l1-l2-lifecycle-coverage.md#l1-01-05)、[L2-A4-02](l1-l2-lifecycle-coverage.md#l2-a4-02)、[L2-A4-03](l1-l2-lifecycle-coverage.md#l2-a4-03)

**直接前置**　[ACT-06-02](#act-06-02)、[ACT-03-02](../dispatch/ACT.json)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**范围**　只重放现有单线对账，不再实现执行账本。多片回归另等 ACT-04-01，不提前承认。

**候选 ExactWriteSet**　2 个整文件

- 新增 `scripts/verify-stop-and-reconcile.mjs`
- 新增 `evaluation/fixtures/stop-and-reconcile.json`

**通过条件**　12 项第 6 项前停止，3 完成、1 在途、1 失败、7 未投递。在途失证转未知。499/500/501 槽、两时钟前/等/后各验。

**拟验证命令**

```powershell
node scripts/verify-stop-and-reconcile.mjs --selftest
```

**本人验收**　本人逐项看已发 5 项、停发 7 项和取消恢复。对比新限流/旧限流，单次状态回读不能自行解除未知。复发已完成项为 0，父项不冒报完成。

**停止与回退**　失证保留未知，拒绝自动续动，回到既有对账。

直接后续　[ACT-06-03](#act-06-03)、[BEN-12-01](#ben-12-01) · 交接　[R07](#r07) · [依赖表](#order)

<a id="cmp-11-03"></a>

### CMP-11-03　按交付终点预测期限

`CMP → CMP-CALC → CMP-11 → CMP-11-03` · 第 8 层 · 通用目标 · 待细化

**工作项**　[L2-A1-01](l1-l2-lifecycle-coverage.md#l2-a1-01)、[L2-A4-01](l1-l2-lifecycle-coverage.md#l2-a4-01)、[L2-C1-03](l1-l2-lifecycle-coverage.md#l2-c1-03)

**直接前置**　[CMP-11-02](#cmp-11-02)

**未核销的正式前置**　[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**适用条件**　只计算有依据的生产、运输和等待时间，调用方给出准备耗时或生产起点。并行工序不得重复相加。

**范围**　调用方给生产起点或准备耗时，保留时间基准、首件、运输与并行假设。预测与实收分开。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/deadlineForecast.ts`
- 修改 `mcp-server/src/planning/intentCli.ts`　须由 [CMP-11-01](#cmp-11-01) 先创建。
- 新增 `mcp-server/test/deadlineForecast.test.mjs`
- 新增 `evaluation/fixtures/deadline-evidence.json`

**通过条件**　已证串行样例，生产 30 秒、运输 5 秒、准备 5/6 秒，期限 40 秒分别达标/超期。缺准备依据、吞吐或物流依据 UNKNOWN。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/deadlineForecast.test.mjs
```

**本人验收**　本人切换起点与准备耗时，复算分支汇合与物流延时，确认未把准备默认为零。

**停止与回退**　无可靠时间便不判达期，不把预测写入观测。

直接后续　[CMP-12-02](#cmp-12-02) · 交接　[R06](#r06) · [依赖表](#order) · [重叠文件](#files)

<a id="act-06-03"></a>

### ACT-06-03　规划编排按原键恢复与停发

`ACT → ACT-EXEC → ACT-06 → ACT-06-03` · 第 9 层 · 先行 · 待细化

**工作项**　[L2-A4-02](l1-l2-lifecycle-coverage.md#l2-a4-02)、[L2-J3-03](l1-l2-lifecycle-coverage.md#l2-j3-03)、[L1-04-06](l1-l2-lifecycle-coverage.md#l1-04-06)

**直接前置**　[ACT-06-02](#act-06-02)、[BEN-10-03](#ben-10-03)、[CMP-10-02](#cmp-10-02)、[BEN-13-01](#ben-13-01)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**范围**　消费原生同一套凭据，内部编排按授权、目标、操作和实收分级，不另设原生账本或改既有四线账本。

**候选 ExactWriteSet**　4 个整文件

- 新增 `mcp-server/src/planning/executionReceipt.ts`
- 新增 `mcp-server/src/planning/requestReconciliation.ts`
- 新增 `mcp-server/test/requestReconciliation.test.mjs`
- 新增 `evaluation/fixtures/reconciliation-evidence.json`

**通过条件**　同型替换、队友先建和执行中断只证明目标时不能归为本次完成。丢回复读原键。失证、接管、迟到及切图不解锁下一步。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/requestReconciliation.test.mjs
```

**本人验收**　本人核两条恢复路径，确认只读重查、无新建重复动作、旧凭据失效。

**停止与回退**　停发后续，保留已发核对入口，不自动续建。

直接后续　[BEN-12-01](#ben-12-01) · 交接　[R07](#r07) · [依赖表](#order)

<a id="cmp-12-02"></a>

### CMP-12-02　先自举再定额供厂

`CMP → CMP-CALC → CMP-12 → CMP-12-02` · 第 9 层 · 知识与供厂 · 待细化

**工作项**　[L2-C1-01](l1-l2-lifecycle-coverage.md#l2-c1-01)、[L2-C1-02](l1-l2-lifecycle-coverage.md#l2-c1-02)、[L2-C1-03](l1-l2-lifecycle-coverage.md#l2-c1-03)、[L2-E1-01](l1-l2-lifecycle-coverage.md#l2-e1-01)、[L2-E1-03](l1-l2-lifecycle-coverage.md#l2-e1-03)

**直接前置**　[CMP-12-01](#cmp-12-01)、[CMP-11-03](#cmp-11-03)、[OBS-06-03](#obs-06-03)、[LOG-04-01](#log-04-01)、[CMP-05-03](../dispatch/CMP.json)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BEN-04-01](../dispatch/BEN.json)、[BEN-08-01](../dispatch/BEN.json)、[BEN-08-03](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[BRG-08-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)、[OBS-04-02](../dispatch/OBS.json)，含间接依赖。

**适用条件**　本卡只实现蓝星自举样例，dependsOn 中供厂与物流前置按该范围保留。扩展 E1 时以已验 C1 或 D2 任选适用工况，不把两星同时完成列作通用条件。若改走红星，在该批提审前重新选择最小前置，不自动跨用蓝星读数。

**范围**　复用四线与共享需求，用真实到货解锁工序。分开临建、稳态、防守储备、煤电和冶炼。保持原版四线独立基准。

**候选 ExactWriteSet**　5 个整文件

- 新增 `mcp-server/src/planning/bootstrapPlan.ts`
- 修改 `mcp-server/src/planning/industrialSolver.ts`
- 修改 `mcp-server/src/planning/industrialPower.ts`
- 新增 `mcp-server/test/bootstrapPlan.test.mjs`
- 新增 `evaluation/fixtures/factory-startup.json`

**通过条件**　零石墨合法开局可自举。同一份煤不得双订。缺煤、缺电、运量不足、先耗未来到货分别阻断。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/bootstrapPlan.test.mjs
```

**本人验收**　本人实建铜铅→石墨→硅，逐段看队列清空、首件、稳定与入核，断电后复测。

**停止与回退**　到货未证实即停在当前阶段，后续不下发。

直接后续　[CMP-14-02](#cmp-14-02) · [依赖表](#order) · [重叠文件](#files)

<a id="cmp-15-02"></a>

### CMP-15-02　可解释的现有单位编组建议

`CMP → CMP-CALC → CMP-15 → CMP-15-02` · 第 9 层 · 红星与单位 · 待细化

**工作项**　[L2-I1-01](l1-l2-lifecycle-coverage.md#l2-i1-01)、[L2-I1-02](l1-l2-lifecycle-coverage.md#l2-i1-02)、[L2-I1-03](l1-l2-lifecycle-coverage.md#l2-i1-03)、[L2-G1-02](l1-l2-lifecycle-coverage.md#l2-g1-02)

**直接前置**　[ACT-07-01](#act-07-01)、[CMP-11-01](#cmp-11-01)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BRG-07-01](../dispatch/BRG.json)，含间接依赖。

**适用条件**　已有单位先按 G1、A4 的已证场景只读演示。完整 I1 要求逐员下发与回读，待另拆执行部分。

**范围**　按移动域、角色、速度、留守、维修、预订与实际控制清单筛选。仅为建议。05-05 整包仍等 05-01 和 05-04，工厂不提前发令。

**候选 ExactWriteSet**　3 个整文件

- 新增 `mcp-server/src/planning/unitGrouping.ts`
- 新增 `mcp-server/test/unitGrouping.test.mjs`
- 新增 `evaluation/fixtures/unit-control.json`

**通过条件**　混选 5 员逐一回报，另测不支持、临发接管、新旧 ID 与全拒绝。atomic 工厂命令不能代 macro 单位命令。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/unitGrouping.test.mjs
```

**本人验收**　本人确认只读建议零指令。后续实发另测接受、抵达、归队与工厂设置、生成、部署。

**停止与回退**　无法证明控制权则移出建议，禁止借工厂入口绕权。

交接　[R05](#r05) · [依赖表](#order)

<a id="ben-12-01"></a>

### BEN-12-01　首条铜线的跨层现场证据

`BEN → BEN-EVAL → BEN-12 → BEN-12-01` · 第 10 层 · 首条铜线 · 待细化

**工作项**　[L1-01-06](l1-l2-lifecycle-coverage.md#l1-01-06)、[L1-02-01](l1-l2-lifecycle-coverage.md#l1-02-01)、[L1-02-02](l1-l2-lifecycle-coverage.md#l1-02-02)、[L1-02-04](l1-l2-lifecycle-coverage.md#l1-02-04)、[L1-03-01](l1-l2-lifecycle-coverage.md#l1-03-01)、[L2-B1-03](l1-l2-lifecycle-coverage.md#l2-b1-03)、[L2-A4-03](l1-l2-lifecycle-coverage.md#l2-a4-03)

**直接前置**　[BEN-10-03](#ben-10-03)、[ACT-06-03](#act-06-03)、[BRG-13-01](#brg-13-01)、[KNW-04-01](#knw-04-01)、[KNW-05-01](#knw-05-01)、[OBS-06-02](#obs-06-02)、[BEN-10-02](#ben-10-02)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BEN-08-01](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)，含间接依赖。

**适用条件**　所有真实组合按授权分列。只读样例和验收脚本通过不构成实机铜线通过。

**范围**　沿用既有验收和计量，只汇总同案分步证据。单线先行，不靠多片、外部探针或再次建立采集器。

**候选 ExactWriteSet**　3 个整文件

- 新增 `scripts/verify-first-copper-journey.mjs`
- 新增 `evaluation/fixtures/first-copper-journey.json`
- 新增 `docs/audits/first-copper-journey.md`

**通过条件**　同一地图及起点，验证许可、来源与只读、预检占格、确认施工、位置朝向和首件、三窗、错向/缺料/满仓和切图失效。

**拟验证命令**

```powershell
node scripts/verify-first-copper-journey.mjs --selftest
```

**本人验收**　本人分别在 V0、D31、D33 实建，保留 B0–B3 和实际接收。缺组合、回退、未实收单列，不能用单线核销联产。

**停止与回退**　首个不可信步骤停止，保留本局原始证据，不替换不合格窗口。

[依赖表](#order)

<a id="cmp-14-02"></a>

### CMP-14-02　同料分流与供厂隔离

`CMP → CMP-ROUTE → CMP-14 → CMP-14-02` · 第 10 层 · 布局增量 · 待细化

**工作项**　[L2-B3-03](l1-l2-lifecycle-coverage.md#l2-b3-03)、[L2-C2-03](l1-l2-lifecycle-coverage.md#l2-c2-03)、[L2-E1-01](l1-l2-lifecycle-coverage.md#l2-e1-01)、[L2-C1-02](l1-l2-lifecycle-coverage.md#l2-c1-02)

**直接前置**　[CMP-14-01](#cmp-14-01)、[LOG-04-01](#log-04-01)、[CMP-12-02](#cmp-12-02)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[BEN-04-01](../dispatch/BEN.json)、[BEN-08-01](../dispatch/BEN.json)、[BEN-08-03](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[BRG-08-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)、[OBS-04-02](../dispatch/OBS.json)，含间接依赖。

**适用条件**　仅先验证同料，分流不旁路不同物料的专用供厂与回核约束。

**范围**　新场景允许同料在供厂、煤电和回核间分配。异料进厂禁混带。纯回核只讨论无中途取料、无分拣且证实不堵的独立变体。

**候选 ExactWriteSet**　5 个整文件

- 新增 `mcp-server/src/planning/materialFlow.ts`
- 修改 `mcp-server/src/planning/industrialRoutes.ts`
- 修改 `mcp-server/src/planning/industrialSolver.ts`
- 新增 `mcp-server/test/materialFlow.test.mjs`
- 修改 `mcp-server/test/industrialRoutes.test.mjs`

**通过条件**　同煤供应两用途不双计。在异料回核线上加一个取料口、分拣器或任一路满仓即拒。异料供厂和证据缺失均不得启用。

**拟验证命令**

```powershell
npm --prefix mcp-server run typecheck && npm --prefix mcp-server run build
node --test mcp-server/test/materialFlow.test.mjs mcp-server/test/industrialRoutes.test.mjs
```

**本人验收**　本人对照原四线和铜铅独立联产，核断料、满仓与恢复。混料变体不充当既有基准。

**停止与回退**　关闭增量，退回独立物料线，分流不明停止依赖工序。

直接后续　[BEN-11-01](#ben-11-01) · [依赖表](#order) · [重叠文件](#files)

<a id="ben-11-01"></a>

### BEN-11-01　手绘与规划实收对照

`BEN → BEN-EVAL → BEN-11 → BEN-11-01` · 第 11 层 · 布局增量 · 待细化

**工作项**　[L2-B2-02](l1-l2-lifecycle-coverage.md#l2-b2-02)、[L2-B4-03](l1-l2-lifecycle-coverage.md#l2-b4-03)、[L2-C2-03](l1-l2-lifecycle-coverage.md#l2-c2-03)、[L2-A4-03](l1-l2-lifecycle-coverage.md#l2-a4-03)

**直接前置**　[CMP-14-02](#cmp-14-02)、[BEN-08-04](../dispatch/BEN.json)、[BEN-04-01](../dispatch/BEN.json)、[BEN-08-02](../dispatch/BEN.json)

**未核销的正式前置**　[ACT-03-02](../dispatch/ACT.json)、[ACT-04-01](../dispatch/ACT.json)、[ACT-04-02](../dispatch/ACT.json)、[BEN-04-01](../dispatch/BEN.json)、[BEN-08-01](../dispatch/BEN.json)、[BEN-08-03](../dispatch/BEN.json)、[BEN-08-04](../dispatch/BEN.json)、[BRG-07-01](../dispatch/BRG.json)、[BRG-08-01](../dispatch/BRG.json)、[CMP-06-02](../dispatch/CMP.json)、[CMP-09-01](../dispatch/CMP.json)、[OBS-04-02](../dispatch/OBS.json)，含间接依赖。

**适用条件**　布局提案获准后再比较，盲评与既有四榜门槛并行保留。

**范围**　沿用现有离线复评和独立复算。固定同一地形、候选范围与负载，对手绘、旧法、新法分组，单列几何、工料、实收。

**候选 ExactWriteSet**　3 个整文件

- 新增 `scripts/verify-layout-comparison.mjs`
- 新增 `evaluation/fixtures/layout-comparison.json`
- 新增 `industrial-lab/test/layout-comparison.test.mjs`

**通过条件**　盲换布局顺序结果不变。缺一窗、错起点或把库存释放充作稳态均拒绝。记录各法扩展量、去重及停搜原因。

**拟验证命令**

```powershell
node scripts/verify-layout-comparison.mjs --selftest
node --test industrial-lab/test/layout-comparison.test.mjs
```

**本人验收**　本人在隔离副本同起点逐案施工，三窗核产、保留现场与原始读数。不得用评分代交付。

**停止与回退**　停用不等价比较，不替换既有四线和独立铜铅证据。

[依赖表](#order)

<a id="files"></a>

## 整文件重叠与串行次序

按大小写不敏感、Unicode NFC 和整文件规则复核。候选与未核销正式卡有 11 对重叠，候选之间 24 对。以下每一对均存在直接或间接依赖，左列须先完成。只读引用不占写集。

| 先完成 | 后处理 | 共同涉及的仓库相对路径 |
|---|---|---|
| [ACT-06-01](#act-06-01) | [ACT-06-02](#act-06-02) | `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java`<br>`bridge-mod/src/main/java/mindustrymcp/OperationTracker.java` |
| [ACT-06-01](#act-06-01) | [ACT-07-01](#act-07-01) | `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java` |
| [BRG-07-01](../dispatch/BRG.json) | [BRG-10-01](#brg-10-01) | `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`<br>`bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java` |
| [BRG-07-01](../dispatch/BRG.json) | [BRG-10-02](#brg-10-02) | `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java` |
| [BRG-07-01](../dispatch/BRG.json) | [BRG-11-01](#brg-11-01) | `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`<br>`bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java` |
| [BRG-07-01](../dispatch/BRG.json) | [CMP-10-01](#cmp-10-01) | `mcp-server/src/planning/jointMiningSnapshot.ts` |
| [BRG-07-01](../dispatch/BRG.json) | [LOG-04-01](#log-04-01) | `bridge-mod/src/main/java/mindustrymcp/IndustrialOutletTrace.java` |
| [BRG-09-01](#brg-09-01) | [ACT-06-02](#act-06-02) | `bridge-mod/src/main/java/mindustrymcp/BridgeDispatcher.java` |
| [BRG-09-02](#brg-09-02) | [BRG-09-03](#brg-09-03) | `bridge-mod/src/main/java/mindustrymcp/RuntimeCapabilities.java` |
| [BRG-09-02](#brg-09-02) | [BRG-09-04](#brg-09-04) | `bridge-mod/src/main/java/mindustrymcp/GameStateHandlers.java` |
| [BRG-09-03](#brg-09-03) | [KNW-04-01](#knw-04-01) | `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java` |
| [BRG-09-03](#brg-09-03) | [KNW-04-02](#knw-04-02) | `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java` |
| [BRG-10-01](#brg-10-01) | [BRG-10-02](#brg-10-02) | `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java`<br>`bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java` |
| [BRG-10-01](#brg-10-01) | [BRG-11-01](#brg-11-01) | `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java`<br>`bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java` |
| [BRG-10-01](#brg-10-01) | [BRG-12-01](#brg-12-01) | `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java` |
| [BRG-10-02](#brg-10-02) | [BRG-11-01](#brg-11-01) | `bridge-mod/src/main/java/mindustrymcp/IndustrialPlanningSnapshot.java` |
| [BRG-10-02](#brg-10-02) | [BRG-12-01](#brg-12-01) | `bridge-mod/src/main/java/mindustrymcp/PlanningHandlers.java` |
| [CAM-02-01](#cam-02-01) | [ACT-06-01](#act-06-01) | `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java` |
| [CAM-02-01](#cam-02-01) | [ACT-07-01](#act-07-01) | `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java` |
| [CMP-06-02](../dispatch/CMP.json) | [CMP-10-02](#cmp-10-02) | `mcp-server/src/planning/industrialRoutes.ts`<br>`mcp-server/src/planning/spatialCandidates.ts`<br>`mcp-server/src/planning/solver.ts` |
| [CMP-06-02](../dispatch/CMP.json) | [CMP-11-02](#cmp-11-02) | `mcp-server/src/planning/solver.ts` |
| [CMP-06-02](../dispatch/CMP.json) | [CMP-14-01](#cmp-14-01) | `mcp-server/src/planning/miningExpansion.ts`<br>`mcp-server/src/planning/industrialRoutes.ts`<br>`mcp-server/test/miningExpansion.test.mjs` |
| [CMP-06-02](../dispatch/CMP.json) | [CMP-14-02](#cmp-14-02) | `mcp-server/src/planning/industrialRoutes.ts`<br>`mcp-server/test/industrialRoutes.test.mjs` |
| [CMP-09-01](../dispatch/CMP.json) | [CMP-13-01](#cmp-13-01) | `mcp-server/src/planning/jointMiningPlan.ts` |
| [CMP-09-01](../dispatch/CMP.json) | [CMP-14-01](#cmp-14-01) | `mcp-server/src/planning/miningExpansion.ts`<br>`mcp-server/test/miningExpansion.test.mjs` |
| [CMP-10-01](#cmp-10-01) | [CMP-10-02](#cmp-10-02) | `mcp-server/test/planningVisibility.test.mjs` |
| [CMP-10-02](#cmp-10-02) | [CMP-11-02](#cmp-11-02) | `mcp-server/src/planning/solver.ts` |
| [CMP-10-02](#cmp-10-02) | [CMP-14-01](#cmp-14-01) | `mcp-server/src/planning/industrialRoutes.ts` |
| [CMP-10-02](#cmp-10-02) | [CMP-14-02](#cmp-14-02) | `mcp-server/src/planning/industrialRoutes.ts` |
| [CMP-11-01](#cmp-11-01) | [CMP-11-02](#cmp-11-02) | `mcp-server/src/planning/intentCli.ts` |
| [CMP-11-01](#cmp-11-01) | [CMP-11-03](#cmp-11-03) | `mcp-server/src/planning/intentCli.ts` |
| [CMP-11-02](#cmp-11-02) | [CMP-11-03](#cmp-11-03) | `mcp-server/src/planning/intentCli.ts` |
| [CMP-12-02](#cmp-12-02) | [CMP-14-02](#cmp-14-02) | `mcp-server/src/planning/industrialSolver.ts` |
| [CMP-14-01](#cmp-14-01) | [CMP-14-02](#cmp-14-02) | `mcp-server/src/planning/industrialRoutes.ts` |
| [KNW-04-01](#knw-04-01) | [KNW-04-02](#knw-04-02) | `bridge-mod/src/main/java/mindustrymcp/knowledge/Recipe.java`<br>`bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java` |

### 提交审议前和派发前复核

- 将 [JSON](l1-l2-lifecycle-proposals.json) 中的 `packages` 仅在内存里按域叠加到相同快照的正式分片。任务包和卡片保持正式字段，扩展说明独立存放在 `cardDetails`。不得以整个文件覆盖分片。
- 工作项和候选卡双向校验。检查缺失引用、环、重复编号、未批准入口、同路径大小写变体、未来文件创建方和并行写集。对比叠加前后正式卡的派生状态，45 张草案都应为 WAITING_GATE2。
- 本稿与 JSON 里的 `planDoc`、`from` 只作草案定位。在正式登记前改指向该批冻结计划，逐卡重算写集摘要并验证决议、包级 Git blob 和每条 `approvals`。仅更新原包中的 `approvals` 不能隔离共用计划的修改，后者会导致既有锚点失效。不得以这份可变的汇总稿直接签核多批。
- 未执行的新测试、新命令和新增文件路径均为提案。后续交付必须同时列出未跑、失败与受限组合。未核实的逐次产出保留不可用，不以战役均值、估算或库存净差代替。

# Industrial Lab 四线建前同案核验补充设计（BQ-107）

> 类别：计划
> 说明：计划草案
> 阶段：门 1 独立只读评审稿
> 最后更新：2027-01-01
> 维护说明：仅在四线建前输入、冻结入口、同案判据、写集或实机衔接变化时更新。本稿单独签核，不覆盖原计划。

## 1. 已确认事项与问题

项目所有者已确认 BEN-25-01 分支 `09eb190` 的 J09 离线亲测通过。新批十二题全部命中预期，九次搜索四次达标，固定整案一题及两处断带命中，石墨反例复跑同判。保留冻结构建、原批和子批，个人路径与现场原件留仓外。未授权门 3。BQ-107 门 1 仅授权本稿新增、修订、同步和独立只读评审，不许改源码、登记、提交、启动游戏或施工。

- 以主线 `103bce4`、实验室 `09eb190`、四样板 `aa00b94` 分别核对。沿用[原合同 J01～J10](industrial-lab-joint.md#7-验收与回退)、[项目流程](../../protocols/tooling-agent-workflow.md)和已批准的首轮补签。三者分别以对应提交中的文件为准。预检和施工由 ACT 负责，原件复算与九组样板由 BEN-04-01 负责，实验室负责建前冻结复算与同案证明。仅四线联产组有机会共用现场。
- `industrial-lab/src/joint.mjs` 的 contextFor 将运行条件绑定到教学样本，要求 dry 标识、持续收货、没有核心容量的两类运输配置。单独替换工况标识、持续收货开关或加入 core 均可在内存复现拒绝。正式 [industrialExecution.ts](../../../mcp-server/src/planning/industrialExecution.ts) 的 planningContext 使用 evidenceId、非持续收货、实际端口和同池空余库容，凭原生运力和同帧电网评估。改写工况会改变需求及候选或评价身份。
- runIndustrialAction 的离线 preview 返回只读 review，故意不能生成可执行票。实验室布局摘要覆盖候选的 IndustrialPlan，ACT 票摘要还覆盖实例、目标、限额、分段、物理流量、供电等。只比坐标或把两个摘要直接作等号都不成立。目标是保留原件并复算同一份方案，查明缺项时尽早停在施工之前。

**补签生效条件。** 门 2 须由项目所有者明确签核以下替代关系并由主控写入签核记录。完成 K01～K06 含 D 本人离线复核后，仅原 J10 的建前冻结构建从 C 调整为核验通过的 D，正式 ACT 输入采用本稿 v2。原 C 的 J01～J09 证据、原批次和结论不变，D 独立完成规定回归。未获明确补签或尚未通过全部 K 项时，D 无替代资格，J10 保持待验。现场实际施工、实体核验、持续运行、逐窗入库及本人门 3 放行条件全部保留。

## 2. 拟实施范围与归属

建议由主控核对原卡、已用修复轮数、并行整文件占用及合入依赖，门 2 另签 BEN-25-01 原分支的独立补充增量。不得借补充计划自动重置原修复计数。以 `09eb190` 为增量基点，以下六个既有文件均为 Modify，前五个在原卡范围，最后一个是明确新增写权。主控的计划、签核记录、分片及看板另列在门 2，未获授权不得写。若正式模块已被占用或签核不覆盖，停报协调，不绕过账本。

| 文件 | 唯一职责 |
| --- | --- |
| `industrial-lab/src/build.mjs` | entries 加正式工业执行模块的两个导出，冻结传递依赖，核验模块图 |
| `industrial-lab/src/joint.mjs` | 保留 v1，新增 v2 受信数据读取、需求约束、离线比对与诊断 |
| `industrial-lab/test/joint.test.mjs` | 沿用独立入口，合成预览、回执、完整正反例和隔离检查 |
| `industrial-lab/test/build.test.mjs` | 冻结闭包、缺件、篡改和历史副本能力回归 |
| `industrial-lab/README.md` | 两版输入、输出含义、演练命令、现场交接和回退 |
| `mcp-server/src/planning/industrialExecution.ts` | 只新增一个内部只读核对导出，调用文件内既有校验及组票函数。不改现有动作行为、求解或公共协议 |

不新增 CLI 命令、MCP 工具、action、依赖、固定样本或报告字段。不改原评分、Bridge、计量器、正式样板、账本及其他实验室文件。新导出不经对外入口再导出，不接受连接、transport、执行动作或 live 参数。仅由受控冻结代码调用。无需新增监听、模拟联机、连接探测或 Java 进程。

## 3. 输入与来源

1. 保留 `node industrial-lab/test/joint.test.mjs --local-data <仓外绝对路径> --build <D>`。沿用显式构建和原数据根，普通文件、16 MiB 上限、链接与路径检查、只读、纯数据、深度和集合上限、有限数及危险键拒绝。只接受受信本机独立 JSON，拒绝脚本、路径引用、未识别包装和多余顶层字段。先核版本后分派，v2 失败绝不改走 v1。v1 原命令和旧构建按原合同复跑，历史合成结果不算本次同案。
2. v2 顶层恰为 `{schemaVersion:2,windowMode,before,job,preview}`。windowMode 为预选 exact 或另批 frame。before 恰含 snapshotId、replayDigest、sampledTick、evidenceDigest。前三项逐项等于 review.snapshot 同名值并与快照引用交叉核对。最后一项为建前原件逐字节 SHA-256 小写十六进制，实际原件由现场另存并在交接时独立复核。实验室仅能检查引用格式与关联，输出标明原件未由本入口核验。另记整份输入原始字节摘要和规范 JSON 摘要，区分文件与对象。禁止修改原回包去凑格式。
3. job 为现场原始 ACT preview 请求，按 jobSchema 严验，不带 snapshot、动作、确认摘要、环境变量、路径或票。preview 为该次成功原生预览的完整 result，恰含 plan、planDigest、receipt、executionSession、review、executable、readOnly、queuedCount。仅接 PREVIEW、executable=true、readOnly=true、queuedCount=0。完整 review.snapshot 连同 executionFacts 为唯一现场事实源，不能另传 capacity、power 或拼入另一帧。保留原始 job、回包外层与建前证据的对应关系，敏感连接信息不进输入或仓库。
4. 首批取原四项目标，顺序铜、铅、石墨、硅，分别对应 item:copper、item:lead、item:graphite、item:silicon，id 同 resourceId，核心 core，钻种及顺序与原题一致，精确分数 1/1、1/1、16/30、36/30（item/s）。用 `fixture().facts.request.targets` 做精确对照。显式 job.search 取 fair_benchmark、budget 25600、beamWidth 4、siteLimit 8、maxEvaluations 32，segmentSize 沿 ACT 合法值或原默认。材料、占地、项目版本、范围、种子按原 job。任何现场不一致保留原案并标本批不可比，不改 ID、分数、顺序、参数或另选候选。BEN-04 自身可按其合同独立验收。
5. 正式快照须 CURRENT、只读、无世界写入、零入队、无截断及既有预约。核对局、队伍、核心池、规则、库存、接收口、钻位和原生配方。要求 executionFacts 的完整证据、独立核心池和与硅匹配的电网，运输配置按 ACT 严校并拒绝重复 block。真实可用带速必需，不臆造交叉器端口或速率。核对同一 snapshotRef、worldSessionId、采样 tick、绝缘覆盖。会话回执 tick 可晚于快照，不得用后采读数替换规划输入。缺证据、额外权限或不支持的取值立即失败。

## 4. 复算与交叉核验

1. 从独占临时数据根 prepare 新构建 D。通过现有 entries、sourceNames、隔离编译、probe、guardImports、openBuild 及内容清单纳入 industrialExecution 的 runIndustrialAction 和拟增 `verifyIndustrialPreviewRecord`，核准 bridgeClient 等实际传递依赖。模块可导入不代表允许建连。测试入口只从显式构建加载 localEvidence、verifyJoint 和正式模块，查验能力、文件摘要及实际模块图。缺能力列出版本差异，严禁工作区 dist、上级模块或新构建回落。沿用旧入口处理旧格式，禁止将 v2 交给旧函数后降格判通过。
2. 第一条路径从原 job 的副本和 `preview.review.snapshot` 调用 `runIndustrialAction("preview", {...job, snapshot}, {live:false})`，不传 transport。从正式 replayIndustrialSnapshot 校验全量回放摘要与原生事实，再按正式 planningContext 求解。只接受 executable=false、readOnly=true、queuedCount=0 且有最佳案的离线结果。与现场 review 做规范 JSON 全字段比对，至少覆盖 snapshot、需求、搜索与策略、状态、问题、截断、候选列表、最佳方案及其布局和评分。保留数组顺序，不剔除未知差异。若存在不可复算项，明确字段停报。比较时按 JSON 传输语义处理未序列化的可选字段。
3. 第二条路径使用新增的模块内纯校验函数。输入只取原 job 与完整 preview 数据，严格解析 jobSchema，拒绝内嵌 snapshot。通过 replayIndustrialSnapshot、executionFacts、planningContext 还原唯一 ctx，复用 solveIndustrialPlan、buildPlan、readTicket、checkedExecution，不另写库容、物理分流、供电或回执算法。以记录的 instanceDigest 为关联值，在内存以复算结果重建期望票，完整规范化 plan 和摘要必须与原票相同。必须验证原始未裁掉字段的对象与原票解析结果一致，拒绝通过多字段或改写摘要蒙混。原 executionSession 和 receipt 分别作为 checkedExecution 的 session 和 result，禁止 allowWrite。核实世界、队伍、区块、核心、预览身份、明确只读、零新增与接受、零在队及队列清空、无错误、无结果未知，不接受已确认或已执行、部分或失败回执。在此函数内额外独立校验预检语义。逐项用同一建前快照的 blockFacts 唯一匹配回执实体 blockId，原生 size 必须精确一致。本批四线有待建供电设施，必须 receipt.power === null，拟建供电仅按 executionFacts.grid、复算 ctx 与重建票 plan.power 核对，实建电网读数留给完工验收。输出给冻结调用方限 ctx、求解结果及核对标识，不输出新票，不调 connect 或任何动作，不修改原 job、快照、原票和回执。生产 preview 与其他动作原样保留。
4. 将第二条路径的原始求解结果与第一条 review 对应内容核对，使用相同 ctx 和实际求解参数，调用 evaluateIndustrialPlan 复评最佳案的 plan。套用原 verifyJoint 的 required=true 路径，requestDigest 按原 invokeJoint 的 `[ctx, options]` 生成，options 取原固定四线求解四项额度及 mode，ACT 的 segmentSize 仅用于分段。核对原四目标、七供料、两返回、逐机燃煤、供电余量、费用与占地、零入队和有效评分；沿用既有非固定案规则，不套用固定教学案 72 铜或 83 格。比较 candidateId、evaluationId、分段对应的同布局 placements 和 links、完整候选 plan 与执行票。两条路径共享同一正式算法，另以独立预期和负控发现共同错误，不声称独立最优性证明。
5. 各路径输入调用前后摘要一致。成功输出单份本机 JSON，至少含 D 构建号、版本、windowMode、before、原件核验状态、输入与 job 摘要、正式求解请求摘要、snapshotId、replayDigest、采样 tick、worldSessionId、核心池、instanceDigest、evidenceId、candidateId、evaluationId、候选 plan 及布局、labPlanDigest、actPlanDigest、库存和端口形成的核心容量、同帧供电、复评及零入队。固定 readOnly=true、executable=false，状态仅为“离线同案一致，待实机核验”。不生成施工命令、确认摘要参数或整张票。输入来源、实例真实性、建前存档及实建结果均需外部证据。失败非零退出，给出阶段、字段和原因，不能输出成功标志，不泄露原始敏感数据。缺案、计划变更或现场算法与 D 不同且无法证明同版均记待验，不换案。
6. 建议以两次求解换取正式离线入口与执行票复核的交叉证据。任何一条路径无法严格重放，保留差异并终止；若需要放宽原参数、写集、校验或改变正式接口，另行报批。

## 5. 离线验收与回退

以下检查仅在门 2 后的原任务树内执行，使用已具备的依赖、专用数据根和隔离产物。无读写现场、网络或服务操作。

| 项 | 可复核证据 |
| --- | --- |
| K01 | 在旧 C 显式提交同一合成 v2 文件，记录拒绝，再证明 D 实际支持。核对 manifest.sources 中 src/planning/industrialExecution.ts 的摘要、manifest.files 和 graph 中的产物 JS、桥客户端及实际依赖边。显式 D 加载后分别断言两个导出的函数类型和调用能力，冻结产物不得携带正式 TS 源文件。删除或篡改独占副本的执行模块、清单、上级回落均拒绝。旧 v1 正例、非法输入照旧 |
| K02 | 复用 joint 合成事实手工构造独立建前样本，补齐完整 executionFacts、实际可接收池、合法原生钻速和同帧电网，按正式规则生成回放摘要。用原正式离线 preview 得到 review，按既有 ACT 测试数据形状在测试内独立构造核对用票和 PREVIEW 回执，固定预期布局特征、目标、库容和功率并人工复算，不可用待测校验函数生成或动态改写预期。真实 spawn 独立 --local-data，核对两种摘要各自来源，原件不变，零网络、零建连、零入队。合成结果始终标测试证据 |
| K03 | 分开验证端口限速与库容限速，独立核对 min(去重端口数 × 带速，四项剩余库容之和 × 60 / 6624)。满仓、无有效端口、伪持续收货、变工况、混帧电网均不通过。无绝缘建筑且派生格为空为合法正例。删除建筑必需的 insulated 并重算 replayDigest，由正式快照校验拒绝。另以自洽的绝缘建筑占地阻断原供电连接，独立核对 ctx 派生绝缘格与原生足迹，要求正式供电复评拒绝或无法复现同一达标案，不能拿入口报错充数。优先在数据自洽处重算外层摘要，保证测到内层校验 |
| K04 | 分别篡改 job 目标或参数、核心池、前置引用、世界、候选、评价号、朝向、连边、源速率、物理流量、分段、电力、票摘要、回执及队列。另做两项仅改变回执且不改票与摘要的独立负控。一项将同类多格设施 size 全部一致缩小，另一项给待建四线 PREVIEW 填入结构合法的非空供电实测对象，分别断言命中新增尺寸和预检供电语义检查。至少一例同步重算错误票和回执引用，确保能被重建票比对拦截。无解、仅局部案、错模式、拼接快照、缺证据、超限、链接、脚本和外部引用均拒绝。核对异常退出和不回退 |
| K05 | 在独占编译副本跑正式 TypeScript 类型检查、构建、既有 industrialExecution.test.mjs 离线项，明确列出未运行的 Java 实机相关项。用原八份实验室测试显式运行，全部通过零跳过。实际执行 smoke、full、joint，核四题、十二题、十二题与 24 路回执，按原 J01～J09 复核历史能力、旧报告字节、原 J09 批与定向复跑，不触碰原件。不把 D 的成绩移给 C，任何基线偏差列出并停报 |
| K06 | 按 AGENTS 执行四条治理命令、全量 diff 自检、实际暂存清单、--check 和提交前后 blob 隐私与禁路核验。门 2 若获准才作原任务分支本地提交，列明六文件、真实命令、退出码和未验项。本人用 D 和合成 v2 单独核对一次同案及错票拒绝。原 J09 结论仅归原版 |

## 6. 实机交接，另行授权

- 建前先锁定版本、内容/规则、真实地形和存档摘要、模式、同局同池、job、完整成功预览、原生预检和零队列。比对现场编译来源与 D 的正式算法、依赖和版本证据，复核建前文件原始字节与 before，核实现场实例。以本入口先验证同一预览，再由原流程按原 ACT 票核对、确认和施工。票、现场、候选或条件变化须重新预检、重新建前核对；事后复算可作诊断，不能替代缺失的建前步骤。未经独立现场授权本稿止于 K06。
- 保存逐段回执、完工实体身份和方向、连接、零队列、首件、全图物流与库存基线。同一计量器保留启动编号和 start 原件、完整 get/stop 回包。按 BEN-04-01 的 `docs/standards/l2-four-pilots-acceptance.md` 及 `scripts/verify-l2-four-pilots.mjs --replay combined <模式> <启动编号> <原件>` 独立核验，复核原票摘要、布局、实体、逐源/入口/在途、耗用、末端和同池净增以及持续供电。outletPlanMatched=false 时仅按实际实体回查，不能宣称出口绑定。
- 预热至少 1200 tick，默认 exact 连续 3 × 1800 tick，每窗铜、铅、石墨、硅分别至少 30、30、16、36。仅事先授权 frame 可用原生相邻更新首跨证据及真实时长 D，按精确 ceil(nD/(60d)) 逐项复算。保留十二项、逐窗效率和干扰核查。按两合同分别判定，不挑窗、不切模式、不拼单线。联产只占九组中的一组。任何现场缺口保持待验。
- 回退时停用 v2，保留 D 和所有失败证据，旧构建继续按原能力复跑。不得改写原档、降低实机门槛或沿用错案结果。J10 和本人明确门 3 前不得合入、核销、推送或清理任务树。

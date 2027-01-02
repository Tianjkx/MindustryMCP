# MCP 满载配平与资源紧张时的目标用量对照

> 类别：计划
> 说明：实施计划草案
> 日期：2027-01-01
> 阶段：AQ-66 A、BQ-102 A 已获门 1 签核，首轮独立只读评审 REVISE，修订后待增量复核。按所有者后续决定，日常以满载配平为主，资源紧张才考虑按目标供料。
> 本轮只允许新增与修订本页、同步主控、只读评审。未授权登记、改代码、安装依赖、暂存、提交或实施。门 2 另报。

## 1. 业务目标

承接[多目标生产需求联算](mcp-shared-production-demand.md)与 CMP-08-01。游玩 Agent 根据单个或多个产量目标决定末端设备台数，优先保证这些设备满载。每层合并同种原料需求后，在选定配方与单台产率固定的前提下，找出能支撑下游满载的最少整数台数，列出多出的供应能力、理论负载率以及少配设备的缺口。上游也按所配整数设备满载向更上游要料。供给能力超过消耗的部分是可用余量，不代表实际浪费，也不保证每台都能持续运转。

资源紧张才参考按目标产量连续折算的下限。即使下限能少用设备，也不能自动采用、降低发电燃料预留，或据此削减电网峰值需求。两种口径同次可查，常规建议只取满载结果。首版不猜测资源紧张程度，不设固定冗余百分比，不混用不同配方拼一组，不给跨组合全局最优结论。无地图、实际供给、库存、成本、选址、分流、供电拓扑、施工或游戏达产判定。后续接入真实规划另议。工业实验室不在写集内。

## 2. 现有调用和结果契约

基线为本地 main 合入提交 `0ecca95161c359746dd7e789b88e2434b43dee0b`。行号均指该版本。复用 [MCP 入口](../../../mcp-server/src/index.ts#L786) 和 [联算](../../../mcp-server/src/cmp/productionDemand.ts#L305)。不增工具、依赖、权限或世界读写。默认 atomic 继续不可见，computed、macro 沿用原权限。

- 现有 `compute_production_demand` 增加可选严格布尔 `balance`。省略或 false 时先摘除该键，旧单目标、旧联算的参数上限、结果形状、排序、诊断与数值保持不变。false 不侵占原有效载荷预算。拒绝 null、数字和字符串。原有单目标与联算在未请求配平时均不增结果字段。
- true 时统一使用联算分支，即使只有 primary 也返回 `mode="multi"` 和 `balancePolicy="fullLoad"`。省略 additionalTargets 即单目标，显式传空数组仍拒绝。沿用 1～8 个目标、64 配方、每配方输入输出各 4 项、深度默认和上限 4、分支默认和上限 8、投影输入 64 KiB（含 true）、完整响应含新增字段美化 JSON 2 MiB 等联算限制。校验与错误恢复同原入口。文档要求先核对 tools/list 中的 balance，再核对响应标记和逐组合字段，旧端可能忽略未知参数。
- 配平沿用 [第 756～771 行的 MCP 公开配方投影](../../../mcp-server/src/index.ts#L756)，不扩展配方 Schema。optional、conditions、probability 等额外字段在公开入口被剔除，不能作为该入口的判断依据。调用者先选定工况和可选消耗，未核实工况显式传 status=conditional，概率或互斥产出用 outputMode 表达。
- 在核心 `ProductionMultiTargetInput` 加可选 balance，同一计算按组合在 `branches[i].balance` 返回 `{status, reasons, rows}`。顶层 balancePolicy 由 MCP 添加。保留原始 roots、resources、utilities、issues 与全局状态。原资源行与电热行始终是满载口径。原单目标函数、L2 调用者默认路径不变。调用者核对组合状态与诊断后才可使用明细。
- 每个可分析组合的 rows 与 resources 逐资源同序，带 resourceId 和 targetIds。单位为件或液体单位/秒，以下符号定义新字段。物料和液体按各自资源分列，禁止跨行合计台数、余量或跨组合相加。例子见第 5 节。

| 明细字段 | 算法与意义 |
|---|---|
| fullLoadRequiredPerSecond、fullLoadCount | D、N，直接复用现有资源汇总的 requiredPerSecond、ceilCount。N 是默认配置数。每台产率 p 取原 outputPerFactoryPerSecond |
| fullLoadCapacityPerSecond、fullLoadSparePerSecond、fullLoadUtilization | C=N×p，余量 C−D，满足满载供料要求所需的理论利用率 D/C（0 至 1）。末端行 D 是用户目标，下游索料按末端整数台满载计算 |
| targetRequiredPerSecond、targetCount | T，按实际目标连续折算的理论用量。M=ceil(T/p)，仅作紧缺对照，M 不再用于推导上游的 T |
| targetSparePerSecond、fullLoadShortfallAtTargetCountPerSecond | 分别为 M×p−T、max(0,D−M×p)。二者都以目标配置 M 为基准。若 M=N，第二项应为 0。没有实际设备清单，不得称为现场缺口 |

## 3. 计算与失效规则

1. 复用 [aggregateSelectedRoutes](../../../mcp-server/src/cmp/productionDemand.ts#L867) 既有选路、资源去重、拓扑顺序和第 1012～1139 行满载汇总。按开关附加一份独立目标需求表，和 D 一样先逐笔累加显式根目标，包括同种物料的多笔预留。复用已选配方及第 610、689 行的产出和消耗速率，逐资源收齐 T 后，把每笔物品或液体的单台输入速率乘 T/p 传至上游，重复输入均累计。根目标也可能是别的目标的原料。每笔预留只算一次。禁止叠加各根的整数台数或把根树上的 idealRequiredPerSecond 跨层直接相加。禁止再次枚举路线、改分支预算或在工具入口另写算法。
2. 发电燃料由调用者给出尚未计入配方的额外目标，两表同量。电、热仅保留原 utilities 的满载需求，不按利用率缩减，不推断发电量、燃料是否足够或供电已通过。燃料预留不产生负的电力需求。
3. balance.status 取 complete、external 或 unavailable。只对无截断、配方已验证、确定性、无冲突的组合出明细。未知生产者是唯一允许保留明细的缺证情形，且必须确实没有该资源生产配方。此时为 external，保留 D、T 与来源，缺配方行所有依赖 p 的字段均为 null，已知行照算，原 unknown 和 UNKNOWN_PRODUCER 不变。全部可算为 complete。reasons 为稳定去重排序的原因码，完整时为空。
4. 截断（含全局 branchLimitReached，所有组合均停发配平明细）、环、共享配方冲突、条件或未知配方、未显式 verified、概率或互斥或未知产出、可选条件、未知电热等均为 unavailable，rows 为空，保留原诊断，按组合隔离。可选条件按入口实际可见的字段判定。核心直调另检查未投影的可选输入 optional=true 和非空 conditions，分别用 OPTIONAL_INPUT_CONDITION、CONDITIONAL_RECIPE。检查实际选中的配方，不受未选配方干扰。一个配方同时用于多种不同的已需求产物时不做拆分或副产物抵扣，标 unavailable。reasons 沿用已有原因码，缺验证状态补 UNVERIFIED_RECIPE，同配方跨资源补 SHARED_OUTPUT_UNSUPPORTED，其他无法证明情形补 INCOMPLETE_EVIDENCE。任何原本须整次报错的情况（含 MULTI_INCOMPLETE_DEMAND、MULTI_NUMERIC_RANGE）仍整次拒绝，不得以 unavailable 绕过。
5. 以下新增数值检查仅用于 balance=true。旧调用及原始满载行不改。先验证原始比值 r（含已选根树各正需求节点、合并后的 D/p 与 T/p），再接受第 756 行 ceilCountSafe 的取整结果，不能先减容差再判安全。已知正需求、正单台产率下，r 必须是有限正数且 Math.ceil(r) 为正的安全整数。对每个 r，令 k=Math.floor(r)，允许贴边的台数误差 e=min(4×Number.EPSILON×r, 1e-9)。仅 k≥1 且 r−k≤e 时以 k 为校核值，否则以 Math.ceil(r) 为校核值。精确整数不得扣减。已有台数或目标表用同一旧函数得到的台数与校核值不符时，配平整次报 MULTI_NUMERIC_RANGE，不改单行继续，也不发布少配建议。此检查在容量贴边、截断或缺证降级之前执行。
   - 仅在上述检查通过后，校核 T≤D、M≤N、N×p≥D、M×p≥T。两个速率 a、b 的贴边误差为 4×Number.EPSILON×max(|a|,|b|)，已知 p 时还须取与 1e-9×p 的较小值。仅在此限内将正负近零差额显示为 0、近满利用率贴为 1，不把需求本身归零。超界矛盾整次报错。零消耗不产生额外台数或 0/0。正数乘除下溢变零、非有限中间值、合计溢出和不安全取整均整次 MULTI_NUMERIC_RANGE，含资源与位置。原计算若已把数值异常折为 null，须在有异常的步骤识别，不把它当作未知生产者。序列化前检查所有新字段。
6. 保持纯同步只读和每次调用局部状态。保留旧错误优先级，新增计算不能遮蔽原本必报的数值或缺证错误。关掉开关无附加计算。只使用项目代码、现有 SDK 和 Node 测试工具。

## 4. 拟定 ExactWriteSet

| 操作 | 路径 | 职责 |
|---|---|---|
| M | mcp-server/src/cmp/productionDemand.ts | 类型、在已有拓扑汇总中追加按目标传播、逐组合明细和守卫 |
| M | mcp-server/src/index.ts | 工具 Schema 和说明、开关分派、错误及响应上限 |
| M | mcp-server/test/productionDemandMcp.test.mjs | 复用真实 stdio 客户端、基准配方和现有断言，增加核心直调与独立期望 |
| M | docs/reference/mcp-tools.md | 更新第 4.4.1 节附近的能力探测、两种口径、完整正反例与限制 |

不动原有测试标准、协议文件、锁文件、规划器、Runner、Bridge、分类名单或实验室。门 2 前主控复核上述四文件基线和整文件占用，若变化先核差异。门 2 的计划、签核、派发分片与看板等主控登记范围单独报批。

## 5. 可证伪验收

从 [现有 stdio 测试](../../../mcp-server/test/productionDemandMcp.test.mjs#L1) 启动独立构建并走 listTools、callTool。新测试先对旧构建确认缺少新能力，再对新构建核对。可比成功例移除 mode 与 balancePolicy 后与相同 MCP 公开投影、相同有效预算的核心直调经 JSON 往返深等，再核下表独立预期。正常量误差 ≤1e-9，极小量按相对误差且必须非零，整数、标记、错误码、来源和 null 精确核对。下列是待跑断言。

| 编号 | 试题与预期 |
|---|---|
| P1 兼容 | 原 9 项全部保留。工具仍 84 个，新增可选布尔。旧单题与多题省略、false 等价无配平字段。true 单题石墨 0.6，无附加目标也返回 multi、fullLoad，压机 1，利用率 0.9，煤 D=4/3、T=1.2。空附加、非布尔、超预算拒绝，后续正常调用成功 |
| P2 满载优先 | 沿用石墨 0.6、硅 1.2 和两笔煤各 0.5。煤 D=23/6、T=3.4，沙 D=3、T=2.4，电 30。去掉预留后煤 D=17/6、T=2.4。无煤沙配方时 external、两行台数及余量为 null，不能丢原 unknown。硅炉利用率 0.8 |
| P3 资源紧张 | 在带两笔预留的 P2 补每台每秒产煤 3.5、产沙 4 的 verified 无输入测试配方。complete，煤 N=2、C=7、余量 19/6、利用率 23/42。M=1，按一台算目标余量 0.1、满载缺口 1/3。改煤源为 23/6 时 N=1、余量与缺口为 0。沙 N=M=1。均为假设产率，不宣称真实钻头表现 |
| P4 多层共享 | 两个末端目标各 0.4/s，每台产 1/s、耗同一中间品 1/s。中间厂产 1.5/s、耗原料 3/s。中间品 D=2、N=2、T=0.8、M=1，原料 D=6、T=1.6。再把中间品自身显式追加 0.2/s，D=2.2、T=1，原料 D=6、T=2。调换目标次序后按资源核数值。重复输入、液体和多来源均验不漏不重 |
| P5 分支 | 沿用原 T5 的 complete 两厂、沙源及两个不同编号的煤源，不带两笔发电预留。完整 4 组合中 2 组 complete 各算各的、2 组 SHARED_RECIPE_CONFLICT 为 unavailable。另测 maxBranches=1、2 及带两笔发电预留的 16 组合（上限 8），检查 branchLimitReached=true，返回的 1、2、8 组全部 unavailable、rows 为空。深度截断、组合截断、环、条件、缺验证、未知电热、概率产出与同配方跨资源不得给可用建议。分别检查原因。缺硅煤输入 value 或 basis 仍报 MULTI_INCOMPLETE_DEMAND，恢复后同连接重试通过 |
| P5a 公开投影 | 保留旧 T4。balance=true 时公开请求额外携带 optional、conditions、probability 与删除这些字段后深等，显式 conditional、probabilistic、exclusive 分别按原因停发。核心直调另用 verified 配方分别加入 optional=true 输入、非空 conditions，各验 unavailable 和对应原因，不拿未投影对象与 MCP 做深等 |
| P6 临界与错误 | 每台 0.1、需求 0.1+0.2 的整数邻域为 3 台，需求 0.300000001 为 4 台，极小正需求不能抹零。复测旧数值反例，另用目标 1e-200、单台产 1/s、耗原料 1e-200/s 验 T 上游传播下溢。核验新增字段计入响应上限、超限明确拒绝、同连接恢复。并发不同预留及不同开关不串数 |
| P6a 大数台数 | 用 verified、无输入、co_product、每秒产 1 的单目标配方。balance=true 下 2^50（旧值少 1 台）、2^53（原始取整不安全）、2^48+0.125（旧容差吃掉可表示的小数）分别整次 MULTI_NUMERIC_RANGE，拒绝后同连接正常重试。另测 2^40 精确整数成功、台数相等、无缺口。开关省略和 false 与旧调用一致。保留 P6 小数临界断言 |

门 2 后在独立工作树根用已核验依赖逐条执行。不得自动安装。

```powershell
npm.cmd --prefix mcp-server run typecheck
npm.cmd --prefix mcp-server run build
node --test mcp-server/test/productionDemandMcp.test.mjs mcp-server/test/productionDemand.test.mjs
npm.cmd --prefix mcp-server test
npm.cmd --prefix agent-runner run build
node --test agent-runner/tests/toolProfiles.test.mjs
git diff --check
```

命令全部退出 0，无失败、漏执行或跳过。核对三轨权限、全量 diff、写集和隐私门禁。实施分支本地提交后提供隔离 MCP 亲测入口，按 P2、P3、P4 展示常规满载方案在前、紧缺对照在后，修改煤源产率看台数切换。门 3 须本人明确放行，未放行留在分支。异常停用开关并保留原入口与失败证据，合入后撤销另行授权。不启动游戏，不改变用户数据或日常 MCP 配置。

## 6. 独立评审修订记录

首轮 REVISE。M1 在第 3 节第 5 项和 P6a 加入原始比值、整数与大数非整数校核，保留旧调用，配平遇到失真的台数整次拒绝。M2 在第 2、3、5 节区分公开投影与核心可见的条件，分开验证。L1 在 P5 隔离四个完整组合与截断场景。四文件范围与满载优先原则不变。本页只规定待实施行为，尚无新版运行结果。

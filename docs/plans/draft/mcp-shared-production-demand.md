# MCP 多目标生产需求联算实施草案

> 类别：计划
> 阶段：AQ-65 A、BQ-101 A，门 1 已签核，独立只读评审第一轮 REVISE，已修订待复核
> 日期：2027-01-01
> 本页只记录方案和本轮评审修订。门 1 不授权改代码、登记实施、安装、暂存、提交或启动游戏。实施另报门 2。

## 1. 交付范围

游玩 Agent 给出石墨、硅等产量目标、配方和明确的燃料预留，一次调用现有 `compute_production_demand`，按候选配方组合获得共享原料需求、来源目标、整数设备数及电力和热量需求。兼容只求一个目标的现有调用。首版只算显式供需，不替用户猜燃料消耗，不查地图、分配矿区、验证实际供电和运输、操作游戏或承诺交付。供料预留是额外目标，调用者只应提供尚未计入配方的消耗。

独立于 Industrial Lab 和四线施工卡。保留现有 84 个工具及 [权限表](../../../schemas/tool-profiles.json)，默认 atomic 不开放该工具，computed 和 macro 沿用原权限。没有新增依赖、工具、工作进程、存档格式或 Bridge RPC。

## 2. 接口与复用

基线 `432d2f9cd171c206669d1edc840892b67bfaee06`。沿用 [工具入口](../../../mcp-server/src/index.ts) 第 749～776 行的主目标 `targetResourceId`、`targetPerSecond`、显式 `recipes` 和可选深度、分支参数。使用仓内现有 Zod、MCP SDK、[生产需求模块](../../../mcp-server/src/cmp/productionDemand.ts) 及 Node 测试运行器。

1. 仅增加可选的 `additionalTargets`。省略该字段时原参数原样进入 `computeProductionDemand`（第 250 行），维持原默认值、错误语义及完整单目标响应，不加 mode、包装层或新限制。传 null、空数组或不合规附加目标不得回落成单目标。
2. 显式传 1～7 项时，以 `{id:"primary", resourceId:targetResourceId, targetPerSecond}` 为首项，按传入顺序追加 `{id, resourceId, targetPerSecond}`。附加项严格校验这三个字段。id 为 1～64 个 ASCII 字母、数字、下划线或短横线，区分大小写，全组唯一且不得占用 primary。所有目标须为有非空名称的 item: 或 liquid: 标识，无空白，速率为有限正数。同种物料允许不同 id，预留与产线原料相加。配方沿用已公开的投影字段，不能假定额外传入的原生字段会生效。工具说明、参考文档与示例须说明 optional、conditions、probability 不在公开投影中。调用者先选定工况，再决定是否纳入可选消耗。条件未核实须显式传 `status:"conditional"`，概率、互斥产物保留 outputMode。不得依赖原生 optional 字段自动免除或标记一笔消耗。
3. 只读联算仅调用一次内部 `computeMultiTargetProductionDemand`（第 305 行），参数为上述 targets、原公开投影 recipes 和联算的有效深度、分支上限。复用第 867 行起的分支聚合逻辑。禁止在适配层重新实现配方展开、发电换算、材料取整或评分。原料按每台下游设备满载消耗计算，共享资源在同一组合内合并后确定上游台数，不能将各目标的整数台数相加。不同组合之间不累加。不同资源的联产副产物抵扣不在本次范围，不能将分资源的台数当作已去重的实建总数。
4. 联算成功返回 `{mode:"multi", ...原ProductionMultiTargetResult}`，沿用 `wrapTool`、`jsonResult` 的 text JSON，无 Bridge 会话。包含 status、maxDepth、maxBranches、branchLimitReached、targets、branches、issues。逐组合读 `resources` 的 targetIds、requiredPerSecond、factoryCount、ceilCount、producedPerSecond、status 和 reasonCodes，另读 utilities 与 issues。roots 是各目标展开依据，不能把其中的独立台数代替组合账。目标、组合与全局状态分别保留。缺煤矿配方时保留已知煤需求和 UNKNOWN_PRODUCER，上游台数为 null。缺证、条件、循环、冲突和截断不得提升为确定结论。请求格式错误走 SDK 或原有工具错误通道。客户端先由 tools/list 确认有附加字段，且必须验证返回 mode 为 multi，避免旧端忽略新参数造成误用。
5. 为限制同步展开成本，以下为仅联算适用的拟议保护值。默认 maxDepth=4、maxBranches=8，分别允许 0～4、1～8。最多 64 个配方，每个最多 4 个输入、4 个输出。校验后投影输入的紧凑 JSON 不超过 64 KiB。超限明确报错并指出边界，不裁掉目标或静默改值。在调用求解器前检查上述限制，说明 depth 是上游递归深度，branches 同时限制单目标分支和组合。合法调用内部达到预算时保留原截断原因。联算返回前检查不可序列化的非有限数，避免其变成无解释的 null。按现有缩进序列化后的 UTF-8 超过 2 MiB 返回可诊断的工具错误，提示缩小目标、深度或分支数。联算输入中的单个标识及名称限制在 128 个 UTF-16 码元内，避免长字符串随树反复复制。对超大树可先用有界遍历计算序列化字节数下界并提前报超限，禁止截断 JSON。参数限制与求解截断须分清。只用调用内局部数据，不增加全局缓存或共享状态。

### 2.1 联算结果可以发布的条件

以下检查仅在传入 additionalTargets 时生效，限于入口的参数及返回值一致性检查，不修改生产需求模块，不修补、猜填或删除某个组合。下列拒绝均走现有工具错误通道（isError 为 true，error 消息以稳定原因码开头，指出有关资源及可定位的目标或路径），不返回部分成功账或回落单目标。多组同时出错时优先报告数值异常。成功结果仍与原模块同输入输出一致。

1. **数值异常**。输入校验通过后，按物料 ID 累加显式主目标和附加目标，仅作有限性检查。和非有限即报 `MULTI_NUMERIC_RANGE`，不得等到核心将和折成 null 后才检查。求解后、JSON 序列化前检查返回树中的非有限数及原始 NUMERIC_OVERFLOW 原因（含 issues 与 reasonCodes）。遍历每一组合的 resources 和 roots 下各级生产节点。若 requiredPerSecond 与 outputPerFactoryPerSecond 均为有限正数，则 factoryCount 和 producedPerSecond 须为有限正数，ceilCount 须为正安全整数。任何违反均报同一数值错误。无已知正产率时不按此规则否决未知生产者，合法零消耗也不因本规则被拒。
2. **需求缺证**。逐组合检查原始 issues，不能只读全局状态。若有 UNKNOWN_RATE 或 INVALID_RESOURCE_TYPE，且同组合存在该物料仍给出正需求或正台数的资源汇总，整次拒绝并报 `MULTI_INCOMPLETE_DEMAND`，附原原因码及该条 issue 的 resourceId、targetIds 和 path。无法标识实际消耗物料的缺证物品或液体输入（例如输入 resourceId 为 null、空或无效，已有非零或未知消耗）同样拒绝。power、heat 走独立 utilities 语义，不套用物料 ID 检查。用原结果的物料输入节点、原因码和路径识别，不匹配自然语言。不可把仅已知部分当作完整总量。其余含未知、条件、冲突、循环或截断的返回仅可作为有条件或不完整的诊断，不能凭某一资源行认定整厂供给充分。
3. **保留已知需求**。正确区分消耗缺证与没有生产配方。仅缺上游生产配方时 UNKNOWN_PRODUCER 不触发上述拒绝。T2 的 17/6、23/6 和 null 台数均须保留。说明拒绝某个组合导致整次无可用账的取舍，提示补齐消耗证据或缩小请求后重试。拒绝路径与成功路径都须保持同一连接可再用。

## 3. 拟议 ExactWriteSet

| 模式 | 路径 | 职责 |
| --- | --- | --- |
| Existing/update | `mcp-server/src/index.ts` | 补参数与说明、联算校验、调用现成模块并区分返回结构。旧入口保持兼容 |
| New/create | `mcp-server/test/productionDemandMcp.test.mjs` | 通过真实 stdio MCP 入口执行下列正反例和兼容性测试 |
| Existing/update | `docs/reference/mcp-tools.md` | 同步第 4.4 节工具说明、模式、限制、未知语义、可复制请求与判读示例 |

按 [派发器](../../../tools/data/task_dispatch.py) 计算的摘要为 `a8a5dee69a16e1c820645f6d7791a48a39a9e9cbd26094db2d0d0051956033c6`。本页及主控签核记录不属于实施写集。基线有 5 张未完成卡，交叉路径为 0。门 2 与实际领取前重查工作树、父模块接口、测试文件不存在及派发冲突。若必须改核心算法、权限表、共享脚本或增加文件，先报告并另取授权。

## 4. 验收合同

仿照 [现有 stdio 合同测试](../../../mcp-server/test/smartPlanningContract.test.mjs) 启动本次构建的 `mcp-server/dist/index.js`，用 SDK Client 的 listTools、callTool 验证实际公开入口，结束时关闭客户端及所属传输。无游戏、无真实存档、无外部配方下载。原模块直调是保真对照，另用以下独立预期防止两边同错。有限速率用绝对误差 ≤1e-9，整数、归属、状态、原因码和 null 精确核对。

| 编号 | 操作与预期 |
| --- | --- |
| T1 单目标 | 检查工具名唯一、84 项、原必填项和新增字段可选。旧合法请求序列化解析后与单目标直调深等，仍有 branches[].root，无 mode。旧缺配方与错误参数行为保留 |
| T2 联算 | 按下方基准先算两工厂，再加两笔显式预留。每组收到 multi。剔除 mode 后与相同投影、相同有效预算的多目标直调经 JSON 往返后的值深等。核对煤只有一个汇总行，来源分别为 2 或 4 个目标。沙和电不被重复计算 |
| T3 取整 | 加入每秒产煤 3、产沙 4 的两条独立无输入测试配方。两目标各自单算煤源台数均为 1，联算为 1，加两笔预留后为 2。测试供给单元只证明取整，不代表真实钻头。无上游配方时仍按 T2 的未知语义。另从无额外预留的完整配方基准分别将硅配方煤输入的 value、basis 之一改为 null。两次均须报 MULTI_INCOMPLETE_DEMAND，诊断指向硅目标和 item:coal，禁止返回仅含石墨用煤 4/3 和 1 台的成功账。恢复输入后原请求通过 |
| T4 输入 | 附加项 7 个可用，0、8、null、非法或重复 id、primary 冲突、空物料、非法前缀、非正速率、超限深度或分支、超限配方或载荷均拒绝。区分协议错误和工具错误，不能收到单目标成功结果。错误后同一连接可再正常计算。投影对照用硅煤输入额外传 optional=true，与删掉该额外字段的结果相同。再将硅配方显式置为 conditional，检查 CONDITIONAL_RECIPE 及对应配方，不要求全局状态固定为 conditional |
| T5 分支 | 共享煤源提供两种不同 id 的可选配方，以 T3 两个工厂目标、不加机组预留为基准。完整预算下共 4 个组合，2 个一致、2 个有 SHARED_RECIPE_CONFLICT，不能将组合间需求相加。maxBranches=1 时只返回 1 组，核对石墨和硅各自的 BRANCH_LIMIT_REACHED，不能误报组合截断。maxBranches=2 时各目标均保留 2 个候选，只返回 2 个组合，须有 resourceId 为 multi-target 的组合级 BRANCH_LIMIT_REACHED，无目标级截断。两次均核对 branchLimitReached=true。另用 maxDepth=0 核对 DEPTH_LIMIT_REACHED。重复请求输出稳定 |
| T6 边界 | 三组均须返回 MULTI_NUMERIC_RANGE 并在同连接重试正常算例成功。前两组主目标煤配无输入、verified、perSecond、co_product 单一产出配方，附加普通沙目标及正常沙源。主目标速率和单台产率依次为 (1e300, 1e-100) 与 (1e-300, 1e100)，分别检验非有限比值和有限零台数下溢。第三组无生产配方，两个不同 id 煤目标各为 1e308，检验同物料求和溢出。用 8 个不同 id 目标共用同一末端产物，每层有 4 笔同种上游输入，连续 5 层不同物料且不成环，按默认深度展开以触发响应体上限，验证明确报错和后续正常调用。并行发送不同预留的请求，核对不串数。测试不得靠放宽限制或略过失败项通过 |

### 可复算基准

沿用 [工业算例](../../../mcp-server/test/industrialSolver.test.mjs) 第 17～43 行的配方数值并投影为公开字段。主目标石墨 0.6 件/秒，硅 1.2 件/秒。石墨每 1.5 秒耗煤 2 产石墨 1，硅每 40/60 秒耗煤 1、沙 2 产硅 1，另耗电 30 单位/秒。物料按 perCraft、电力按 perSecond，产物均为 co_product，配方 verified。两厂各 1 台。满载煤为 4/3 + 3/2 = 17/6 件/秒，沙为 3 件/秒，电力需求 30 单位/秒。附加 gen1 与 gen2 两个 item:coal 目标，各 0.5 件/秒后为 23/6 件煤/秒。无煤沙生产配方时总状态 unknown，煤沙需求可知、两者上游台数未知。电力需求不能证明供电已满足。

### 实施阶段命令与放行

以下命令均从独立任务工作树根执行，需门 2 后使用已核验依赖，缺件明确报告，不自动安装。逐条核对退出码、执行数与跳过数。

```powershell
npm.cmd --prefix mcp-server run typecheck
npm.cmd --prefix mcp-server run build
node --test mcp-server/test/productionDemandMcp.test.mjs mcp-server/test/productionDemand.test.mjs
npm.cmd --prefix mcp-server test
npm.cmd --prefix agent-runner run build
node --test agent-runner/tests/toolProfiles.test.mjs
```

全部退出 0、目标断言执行且无失败、无漏项或跳过。核对旧单目标结果、工具集合与三轨权限不变。实施按[项目流程](../../protocols/tooling-agent-workflow.md)完成全量差异核查、临时产物清理及授权范围内分支本地提交，向本人提供临时 MCP 客户端连接本分支的步骤、可直接调用的 T2 两份输入和 T4 反例。本人核对煤从 17/6 增至 23/6、旧调用不变、重复编号报错后明确放行。仅纯配方计算，不交付工业布局或施工。若扩展到布局或建造则另行签核并执行相应实机门禁。未放行不得合入。异常先停在分支，继续使用原 MCP，保留失败证据，合入后撤销另获授权，不改实验历史和用户数据。

## 5. 评审修订记录

第一轮独立只读评审结论为 REVISE。四项均采纳。H1 在第 2.1 节和 T3 禁止发布漏算其他目标的共享账。M1 在第 2.1 节和 T6 区分除法上溢、下溢与同物料求和溢出。L1 在 T5 分开验证目标与组合截断。L2 在第 2 节和 T4 明确可选消耗的公开投影边界。三文件写集及权限不变。这些是待实施的断言，尚无新 MCP 接口验收结果。

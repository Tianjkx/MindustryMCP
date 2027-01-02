# 铜铅同案联产离线对照 v1

> 类别：规范
> 阶段：草案
> 最后更新：2027-01-01
> 维护说明：同案对照的证据合同、计时口径或复算判据变化时更新。
> 说明：验收标准
> 备注：任务分支离线提测
> 依据：[铜铅计划第 6、8 节](../plans/draft/l2-copper-lead-mcp-plan.md)、[双模式时钟](../plans/l2-four-pilots-frame-gate2.md)

## 调用与证据边界

BEN-08-04 的受信任隔离宿主可在构建后从 `mcp-server/dist/planning/miningDeliveryComparison.js` 导入 `compareMiningDelivery(input)`。对应的 TypeScript 类型为 `MiningJointEvidence`。输入来自本地归档，禁止把此合同作为公开施工或 MCP 参数。下面的命令在仓库根目录执行。

```powershell
npm.cmd --prefix mcp-server run build
node scripts/verify-mining-joint-acceptance.mjs --selftest
node scripts/verify-mining-joint-acceptance.mjs --example | node scripts/verify-mining-joint-acceptance.mjs -
node scripts/verify-mining-joint-acceptance.mjs evidence.json
```

`--example` 输出一份完整合成 JSON。脚本也导出 `example("exact")` 和 `example("frame")` 供测试。CLI 接受 UTF-8 文件或标准输入，拒绝重复键。退出码 0 表示复算通过，1 表示合同或对照拒收，2 表示读取、参数或 JSON 失败。报告可直接 JSON 序列化。先看顶层 `passed`，再查 `open` 和 `constrained` 各自的错误码或逐矿布尔值、C/L/CL 三窗明细和合计。结构缺证或跨场复用在全局拒收。时长以约分后的分子、分母字符串表示，件数用十进制串，单跑未测矿不参与裁决。

复算器不访问存档、游戏、网络或凭据，不替宿主证明归档真实性。宿主须保存只读母案、每次独立重建与确认、原生预检、完工实物、队列、首件、逐更新检查及首错原文，按回执摘要逐一核实来源。摘要采用计划第 4.2 节带类型版本域的 SHA-256 小写十六进制。复算器比较固定事实摘要、专用源清单及数字见证，不解析原生二进制归档。不得为缺证项填真、默认补零或把样例认作实测。

## 六场输入

- 根对象仅含 `schema="mining-joint-v1"`、开阔区 `open`、受限或混矿区 `constrained`。每组仅含 `identity`、`mother`、`C`、`L`、`CL`。各场必须使用独立会话及独立原生、观测回执。
- 地图指纹相同时，按两份母案受测钻头的绝对坐标 `(x,y)` 集合去重。集合相同即拒收，改变材料预留、保护、排序或编号仍算重复。同图不同钻区、异图相同坐标可分别验收。宿主仍须核实地形类别和实物钻位，坐标集合不同本身不能证明地形不同。
- `identity` 在母案和各跑分别实取。包含建前存档、地图、规则、内容摘要 `save/map/rules/content`，版本、阵营、核心稳定编号 `version/team/core`，背景负载摘要 `background`，建前同池库存 `initial` 和预先锁定的 `windowMode`。同组逐项一致。所有物料对均为 `{copper, lead}` 非负安全整数，单位件。
- `mother` 和各跑 `projection` 使用同一规范顺序。固定设施数组 `transport` 每项保存稳定 `id` 和 `facts` 摘要，含核心及共享物、绝对位置、种类、足迹、朝向、用途、复用与桥配置。`edges` 绑定全部非源有向边、端口、桥目标、落带和共享资源。`protection/reservedMaterials` 绑定原占位保护、材料和额度。专用源数组 `sources` 每项含稳定编号、矿种、钻型、绝对坐标、朝向、接收设施编号 `outlet` 和 `footprint` 摘要，后者同时绑定矿格、足迹及专用出边详情。C 仅滤掉铅源，L 仅滤掉铜源，CL 原样保留。宿主根据现场重建结果填投影，禁止复制期望值充当实物。
- 每跑另含 `session/meter` 字符串、全部保留设施和源的稳定编号到实物编号字符串的一一映射 `entities`、原生与计量归档摘要 `nativeReceipt/observationReceipt`、`checks`、`start` 和恰好四个 `boundaries`。两矿共用同一组点，每点重复会话和计量编号。
- `checks` 的每个字段都必须有对应原始依据。重建、独立确认、原生检查、真实完工与空队列对应 `rebuilt/confirmed/preflight/completed/queueEmpty`。空缓存、余量、非受测线隔离、施工成本与启动产出对账对应 `emptyStart/sufficientSpace/inactiveIsolated/costsVerified`。全程运行、逐更新守恒、无堵塞、无污染或外来消耗、无人为干预对应 `running/balancedEveryUpdate/unblocked/uncontaminated/noIntervention`。断钻、断带、混料、饥饿、满仓、失联或未知搬运均须拒收并留现场。

## 时钟与库存复算

每跑的 `spent` 记录施工实际扣除的铜铅件数，`startupDelivered` 记录建前至 B0 的实际入库量。按矿核对 B0 核心库存等于建前库存减实耗加启动入库。非受测矿启动入库为零。B0 的累计交付、产出和出口计数归零，库存快照保留实值。

`start`、边界的 `time` 及段见证均使用原始 `rawGameTickText`、16 位小写 binary64 `rawGameTickBits` 和十进制串 `updateId`。每段 `segment` 含紧邻前帧 `previousFrame`、最大步长两端 `maxFrameStart/maxFrameEnd`、实查更新数 `checkedUpdates`、连续及引擎步长核验 `continuous/engineStepVerified`。宿主从启动起留逐更新证据，包括原始时刻、模拟步长、更新号和异常。旧回包不足以恢复这些值时须补采，禁止从展示值反推。

按原始位精确相减。exact 在预热至少 1200 tick 后取四个整数边界，间隔严格为 1800，错过时整链重采。frame 从启动或上一实际边界起取首次达到 1200、1800、1800、1800 的更新，前帧未到、最大单步在 (0,6]，总上限 72000 tick 和 120000 次更新。预热不计入三窗分母。

每点的 `core/cache` 分别是核心库存与全部去重缓存快照，后者含钻内、带、分轴交叉器、桥端和有效槽。`delivered/produced` 是从 B0 起的累计末端交付和毛产出。`outlets` 按钻头编号记录累计出口 `sent`、累计毛产出 `produced` 和当时钻内库存 `stored`。逐窗核对逐钻毛产出等于出口加钻内库存变化，总毛产出等于核心净增加全缓存变化，末端交付等于核心净增。非受测线须空载、无增量。

每矿每窗净增至少为 `ceil(D/60)`。三窗分别求和后逐矿判断 `20 × N联 × D单 ≥ 19 × N单 × D联`。等时 300 对 285 通过，284 或 285 多耗 1 tick 拒收。29/43/43 首窗不足，即使总率足够仍拒收。两个地形都通过才算离线对照通过。

## 门 3

另批隔离正常规则环境后，项目所有者在每种地形用同一建前档的三份副本执行同案 C/L/CL。逐次检查实际施工、接线、持续运行和核心入库，保存预热和三窗原始证据再复算。改线、污染或干预时重取该地形全组。公开自主盲测、故障恢复、无桥和旧宏对照独立留档。本人明确放行前保留任务分支。

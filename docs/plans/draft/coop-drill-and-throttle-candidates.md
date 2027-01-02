# B：排布强化与联机操作节流候选

> 类别：计划

状态 DRAFT；排序 C → B → A；基线观察 main 481a66e。卡号由主控核定，不登记账本。以下为设计提案，不授权实施、提交或合入。

## B1：桥式网格与矿簇覆盖率

候选 Existing：bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java；候选测试和脚本路径须在代码复核后列明。与 LOG-02-01 的该文件整文件冲突，须待其本人放行并合入后刷新基线与 API；不能并行实施。

目标：bridge-lattice-2x2 规划合法桥对，使用原版 Point2.pack，确认方向、距离、障碍、配置目标和回执；未链接桥 cfg 用 null 表示，须先核对现行响应兼容。coveredOreTiles 仅统计目标连通矿簇与钻头有效覆盖的交集且去重，分母同一簇，确保 0 ≤ covered ≤ cluster；29/26 为转发实测反馈，根因须 fixture 验证。测试孤立桥、无效/反向链接、跨簇相邻矿格、重叠钻头、资源不足与失败回执；不伪报完成。

本人门 3：隔离地图查看桥对配置、实际传输与覆盖结果，对照矿格计数；反例验证无误连、无虚假成功。本人明确放行后才能合入。

## B2：多人 place/config 安全节流

候选 Existing：bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java；新增测试脚本路径待核实，不与 B1 的 SmartPlannerHandlers.java 重叠，但与 C 的 ActionHandlers.java 重叠，须串行或在门 2 前经主控解决。检查 batch_actions 及宏是否绕过限流；覆盖真实发包边界，不绕过服务器规则，不误报执行完成。不得在 Arc 主线程休眠；项目所有者已确认立即返回结构化限流与可重试时间，由调用方决定是否重试，不静默排队。

1 秒内 8 次配置触发投票为特定服务器插件反馈，并非普适阈值；速率、按玩家/服务器/操作类别计数以及服务端规则发现方式待验证和人类签核，缺证据不宣称保证避免踢人。测试并发、批量、断线、重连、时间边界和已执行/拒绝回执。本人门 3 在经许可的隔离多人服务器验证节流、生效时序与服务端事件，本人明确放行后合入。

## 低优先级：满载传送带误报断头

inspect_logistics 将 front.acceptItem()==false 视作 BELT_DEAD_END 的反馈待复现；区分拓扑断头与临时满载，保留 BLOCKED/UNKNOWN 等状态的证据，不以满载永久判断断链。独立候选，先确认源码路径与写集，再签核。
## 7d0b054 基线及派发状态刷新

2026-12-29 只读核验 HEAD 7d0b0541542408ce3d4ae5eaff4b29592117c805，LOG-02-01 的 560f48f 已为 HEAD 祖先；项目所有者放行及自动化结果来自主控回传，本会话未重跑。当前 dispatch/LOG.json 中 LOG-02-01 仍为 ACTIVE，因此与该卡写集的整文件派发冲突仍存在。须等主控核销 DONE、运行 task_dispatch --check --ready --conflicts 并刷新基线后复核；不得仅凭合入宣称 READY。此前描述“尚未合入”为历史状态，以本节为准。
## B1 门 1 签核同步（2026-12-29）

主控回传项目所有者已批准 B1 的 bridge-lattice-2x2 自动建桥连桥、未连桥 cfg 规范化及覆盖统计同簇口径修正进入 Act 2 独立只读评审，基线 main 6d05666。B1 与 C1 候选主实现路径不重叠，仍需对完整测试写集及所有 ACTIVE 卡复核。B2 未包含在本次门 1 签核中。门 1 不授权实施、写账本或提交，ExactWriteSet 及门 3 本人实测清单待评审与门 2 收敛。
## B1 Act 2 Round 1 修订提案（待复核）

候选 ExactWriteSet：Existing/update bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java、bridge-mod/src/test/java/mindustrymcp/SmartPlannerHandlersSelfCheck.java；Existing/update scripts/verify-mine-routing.mjs 用于隔离实际建造与回执验证。不得改 mcp-server/src/index.ts 或 docs/reference/mcp-tools.md；更改公共参数或文档需求须另回门 2。与 C1 候选文件不重叠，仍须和所有 ACTIVE 卡复核。

bridge-conveyor 端点先验证同轴、距离、方向、阻挡、占地、资源与世界变更，再以原版 Point2.pack 配对配置，读取 link 与 linkValid 验证；未链接桥 cfg 输出 null，验证向后兼容及读回失败不报完成。coverage / addDrillCoverage 全部统一目标 cluster 与钻头有效覆盖的交集并去重，分子分母同一 BFS 结果；400 格截断时显式暴露截断并禁止宣称完整簇覆盖，需按实际响应契约锁定。fixture 覆盖相邻异簇、重叠钻头、恰好/超过 400、孤立桥、错轴、超距、障碍、资源不足及失败回执；隔离本人实测后才合入。
## Act 2 Round 2 修订：B1 门 2 候选写集（待复核和签核）

本节替代 Round 1 禁止修改 index.ts 与工具文档的提案；Round 2 为 REVISE，不是实施授权。B1 与 C1 共用 index.ts、mcp-tools.md，须等 C1 经本人门 3 放行并合入后，再刷新基线和写集检查，串行启动。

B1 候选 ExactWriteSet（均 Existing/update）：
1. bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java
2. bridge-mod/src/test/java/mindustrymcp/SmartPlannerHandlersSelfCheck.java
3. scripts/verify-mine-routing.mjs
4. mcp-server/src/index.ts
5. docs/reference/mcp-tools.md

auto_mine_vein 增 layout 候选值 auto、comb-v-sandwich、comb-h-sandwich、bridge-lattice-2x2；不新增工具，须兼容既有调用与已存在的布局参数/别名，具体映射和默认行为按实际源码锁定，禁止静默破坏。C1 合入后预期工具数 84，以实际注册与主控基线复核。

BFS 上限 400，结果输出 clusterTruncated:boolean、clusterScannedLimit:400；截断时覆盖率仅代表已扫描集合，不能声称完整矿簇覆盖。目标簇交集去重、桥端点合法性、Point2.pack 配置及 link/linkValid 读回均须以隔离 fixture 与本人实测验收；字段公开语义和原参数兼容须评审。
## B2 门 1 草案：多人操作节流（DRAFT）

基线 dd98154，C1 已合入；B1 在途五文件不属于本卡候选。单项 place_block、configure_block 与 batch_actions 按真实调用点统一计数，必须覆盖并发及 batch 每一项；静态核对 batch 分别调用 placeBlock/configureBlock，但 place_line、蓝图和其他宏可能直接发包，覆盖范围须在门 2 前查证并明确，不能宣称全路径安全。服务端仅自身可控制的节流不保证规避房间第三方插件规则。

不在 Arc 主线程休眠，不静默排队；超过已配置阈值立即返回 THROTTLED、retryAfterMs 及未执行证据，调用方决定是否重试。使用单调时钟，明确配置/放置各自或合并计数、玩家身份、连接与 worldSessionId 切换的计数生命周期；成功、拒绝及 batch stopOnError 必须诚实回执，限流动作不得产生世界副作用。配置应默认不擅改现有公开参数并明确未配置时行为；阈值由项目所有者根据服务器规则设定，不把 1 秒 8 次当通用默认值。

候选 ExactWriteSet：Existing/update bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java；New/create bridge-mod/src/test/java/mindustrymcp/ActionThrottleSelfCheck.java、scripts/verify-action-throttle.mjs。配置如何输入和持久化、测试自检接线、现有操作响应模型与 MCP 回执是否需要改动还未证明；若需要新增 build.gradle.kts、配置、文档或协议文件，门 2 前列入并重新冲突检查，不得绕开门禁。B1 五文件不在候选集；若其他 ACTIVE 卡涉及这些测试或配置路径也须串行。

本人门 3：先在模拟时间和隔离多人房测试独立操作、batch 混合操作、并发、窗口边界、断线重连及明确配置阈值；核对 THROTTLED 的 retryAfterMs、世界无副作用、已接受操作真实回执，再在用户授权的隔离服务器检查插件事件。结果不外推其他房间；本人明确放行后才合入 main 并核销。
## B2 Act 2 Round 1 修订候选（REVISE，待复核）

本节替代之前 B2 三文件候选及“不涉及 B1 写集”的表述；不是门 2 签核。按评审要求，节流范围覆盖 ActionHandlers 的 place_block、configure_block、place_line、deconstruct_area、batch_actions、write_logic、link_logic，CommandAndSaveHandlers 的 place_schematic，以及 SmartPlannerHandlers 的 auto_mine_vein、route_conveyor；逐条核对实际发包、批量及失败路径，防止宏绕过和嵌套重复计数。须定义限流单位、宏多次操作的部分执行语义和并发下原子记账；已执行部分不得回报为未执行。

候选 ExactWriteSet：
- Existing/update bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java
- Existing/update bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java
- Existing/update bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java
- New/create bridge-mod/src/main/java/mindustrymcp/ActionThrottle.java
- New/create bridge-mod/src/test/java/mindustrymcp/ActionThrottleSelfCheck.java
- New/create scripts/verify-action-throttle.mjs
- Existing/update bridge-mod/build.gradle.kts
- Existing/update docs/reference/mcp-tools.md

build.gradle.kts 注册 JavaExec 自检并接入 check，测试必须实际发现并执行；文档记录业务 JSON errorCode=THROTTLED、retryAfterMs、executed=false、acceptedCount=0 仅用于实际未执行的受限操作。批次和宏部分执行时应逐项保留真实结果及 acceptedCount，不能对整批虚报零执行。阈值和计数范围配置化，非法或缺失配置的行为在门 2 前明确；不把某房间 1 秒 8 次写为通用值，不在 Arc 主线程等待或静默排队。

本卡与 B1 共用 SmartPlannerHandlers.java 和 docs/reference/mcp-tools.md；必须等待 B1 经项目所有者本人门 3 放行并合入 main，再刷新基线、所有 ACTIVE 写集和 API、做独立评审与门 2 签核后实施。配置入口、线程安全与真实网络边界须进一步查证；若需额外文件必须先更新提案、人类签核。本人在隔离多人服务器实测单项、批量、宏、部分执行、并发、重连及服务端反馈后明确放行，才能合入和核销。
## 8811299 基线同步：B2 与 B1b（DRAFT）

本会话只读核验 HEAD=8811299，并扫描 dispatch 分片未发现 ACTIVE 卡；这不是正式 --check 或未来 claim 的冲突保证，派发前须由主控在目标基线重新检查。B1 功能底座放行、桌面沙盒资源变化和提交经过由主控回传，本会话未重跑；旧文“等待 B1 合入”是历史状态。

### B2：候选路径重新核对

当前候选共有 8 项（不是 7 项）：
1. Existing/update bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java
2. Existing/update bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java
3. Existing/update bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java
4. Existing/update bridge-mod/build.gradle.kts
5. Existing/update docs/reference/mcp-tools.md
6. New/create bridge-mod/src/main/java/mindustrymcp/ActionThrottle.java
7. New/create bridge-mod/src/test/java/mindustrymcp/ActionThrottleSelfCheck.java
8. New/create scripts/verify-action-throttle.mjs

当前无 ACTIVE 卡路径冲突；路径存在性、B1 接口兼容和测试接线仍须复核。B2 Round 1 为 REVISE，须先完成同一评审方的后续复核并按流程获得 APPROVED 或人类仲裁，再由项目所有者亲自门 2 签核，不能仅因文件冲突解除直接实施。

### B1b：桥阵美观、成本与覆盖率（门 1 候选）

目标：在明确成本和合法性约束下提高目标矿簇有效覆盖，钻头优先汇入共享主干；普通可通行空地优先 conveyor，确有跨障、跨矿或合法物流约束时才采用 bridge-conveyor。整齐晶格只作为明确且可解释的排序准则，不能覆盖合法性、已建建筑保护及回执真实性；不承诺所有地形必然提高覆盖率或全局最优。

主控转发 Archipelago 反馈：6 台钻头放置 62 座桥、平地铺桥、23/55 覆盖；具体地图/约束和成本尚需在本人桌面隔离沙盒重现，不能预设 62 全部无必要或 55 格均可建。候选实验对照旧方案与新方案，在同一快照、可用方块、预算和连接目标下记录桥数、普通带数量、成本、有效矿格、覆盖分母/截断、产能和连通回执；跨障、矿格保护、瓶颈、资源不足与不可行场景必须有负例。

候选路径（待 BQ，非已锁定）：Existing/update bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java、bridge-mod/src/test/java/mindustrymcp/SmartPlannerHandlersSelfCheck.java、scripts/verify-mine-routing.mjs；如新增参数或响应再评估 mcp-server/src/index.ts、docs/reference/mcp-tools.md，须门 2 前扩写集并人类亲决。与 B2 的 SmartPlannerHandlers.java 整文件重叠，二者串行；前序完成本人门 3 放行并合入后刷新后续卡基线。

query_area 的未连桥 config=(-122,-95) 为独立观察，候选先只读核实 SpatialHandlers 与原版桥状态、序列化契约和客户端实际表现；是否改成 null 及对应测试/写集另行签核，不默认并入 B1b。

门 3 仅用项目所有者授权的真实桌面客户端、隔离房/沙盒，本人检查实际可运输、覆盖、共享主干、桥对配置、可复算成本和不误建；不使用无头服务器。本人实测通过并明确放行后才可合入 main 与核销。
## B1b Round 1 与门 2 状态同步

主控回传项目所有者已签核 B1b 门 2，主控已基于 main 8811299 启动独立 worktree 实施，严格 5 文件，并与 C2-loop v2 实施写集不重叠。Round 1 的具体裁决、问题与通过依据以主控及评审会话原始记录为准，本同步未提供具体裁决，本会话不代记 APPROVED。具体五文件以门 2 已签核记录为准，不能以此前三文件候选覆盖。新功能仍需项目所有者本人桌面隔离实测通过并明确门 3 放行，才可合入 main 和核销 DONE。
# 联机陪玩问题后续候选

> 类别：计划
> 说明：独立缺陷与待办候选
> 状态：DRAFT（无 dispatch 登记；不授权源码修改、公开工具变化或提交）
> 日期：2026-12-29
> 范围：问题 #2/#3/#4/#5；高优先级 TMI 空链问题 #1 已放入 [`l2-m1-task-cards-draft.md`](l2-m1-task-cards-draft.md) 的 `KNW-03-01` 前置卡。

## 问题 #2：新连接成功后旧错误弹窗仍遮挡画面

- **复现：** 客户端连入新房间后，旧断线/连接错误弹窗仍显示，遮挡 `capture_viewport`。
- **候选领域：** 暂记 `BRG`；真实弹窗所属组件、状态机与代码仓归属尚未确认，可能不在 MindustryMCP 仓库内。
- **建议拆卡：** 单独调查 UI 错误状态的创建、重试/重连成功清除和截图可见性；不要在没有归属证据时向 Bridge 增加清除命令。
- **门槛：** 先回传只读根因与可修改仓库路径，再建立 ExactWriteSet。若问题属于宿主 T3 客户端，转交对应客户端待办。

## 问题 #3：切房后聊天历史混留旧会话消息

- **复现：** 新 `worldSessionId` 下 `chatLogLines` 已重置，但 `get_chat_history.messages` 仍含旧房间记录。
- **候选领域：** `BRG`；当前可疑入口为 `bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java` 的 `get_chat_history` 状态缓存。
- **建议拆卡：** 让消息列表和展示行都按 world/room 会话清空或携带 session ID；确认服务端换房、断线重连和会话重建的真实事件顺序，新增双房间回归验证。
- **写集边界：** 可能涉及 `ActionHandlers.java` 与 `scripts/verify-coop-client.mjs`；等根因和 `LOG-02-01` 合入后再锁路径，当前不登记 JSON。
- 与独立 `wait_for_chat` 候选 [`brg-chat-wait-wakeup-candidate.md`](brg-chat-wait-wakeup-candidate.md) 分开评估，避免把历史清理与阻塞等待绑成同一需求。

## 问题 #4：`query_area.asciiGrid` 的符号优先级遮住 conveyor

- **复现：** 地块上实际存在 conveyor，`inspect_logistics` 报告 0 断头，但 `query_area.asciiGrid` 显示为 `c`/`s` 等其他符号。
- **候选领域：** `OBS`；当前可疑渲染入口为 `bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java`。
- **建议拆卡：** 定义 `asciiGrid` 的单格符号优先级与多层事实表示；使用同时含地板、矿物、建筑/传送带的 fixture，验证文本摘要不会掩盖可由其他工具确认的结构。必要时补充并列的结构化 layers 字段，不应让单一字符承担所有对象信息。
- **写集边界：** 预计至少涉及 `SpatialHandlers.java` 与定向验证脚本；须先用 fixture 确认该问题是渲染优先级而非物流检视误报，再由 BQ 锁定 ExactWriteSet。

## 入池规则

- #2、#3、#4、#5 都不依赖 L2 M1，不加入 M1 DAG 或 `OBS-02-01`。
- 各项先各自查证归属与根因，再由派发主控决定是否建同域或跨域 TaskPkg；本文件不预留正式 `pkgId`/`cardId`，避免和 L2 M1 候选顺位冲突。
- 所有候选保持只读规划状态；未签核前不改源码、工具清单、dispatch JSON 或 README 受管区块。



## 项目所有者实测与合入门禁

新功能的自动化测试、构建和隔离脚本仅为提测前提，不构成合入 main 或核销 DONE 的许可。开发自测后保留独立任务分支/worktree，提交可执行的项目所有者实测步骤、环境、预期结果与证据记录。必须由项目所有者本人实测通过并明确放行，派发主控才可合入 main 和核销 DONE；不得以代理测试代签。

纯内部合同或组件若无独立可操作入口，须在门 2 前确定隔离演示及依赖组件组合方式，由主控协调提测，不得将未实测组件提前合入 main。

## 问题 #5：无头科技树目标描述显示本地化占位符

- **优先级：** 低；仅作为独立候选，不进入 L2 M1 DAG。
- **实测反馈：** 隔离无头服务端 build 160.9，headless=true、sectorId=170；get_tech_tree(planet=serpulo, status=available) 中目标 description 显示 ???requirement.research???，桌面客户端显示正常中文。上述现象来自主控转发，本会话尚未复现。
- **影响与待证：** 反馈称 objectivesComplete 和 canResearch 判定不受影响，需通过相同科技节点的结构化字段对照及负例验证；不将描述文字作为研究资格的权威依据。
- **待调查：** 明确无头服务端 locale、资源 bundle 加载与 objective 描述来源，确认是游戏原生限制还是 Bridge 投影问题，再确定修复归属、回退文字与候选写集；不得猜测根因。
- **验收方向：** 在隔离环境对照无头和桌面可用与不可用目标，验证可读描述及状态判定不变；缺失翻译时明确退化口径，禁止伪称翻译已加载。按项目所有者实测门禁提测。


## 联机问题只读根因调查回传（待隔离复现）

#1：TmiKnowledgeProvider.java:305-334 将 getTypeTag 本地化分类当内部类型；初始化未判空，KnowledgeHandlers.java:215-218 丢弃计数。修复与回归纳入 KNW；字节码结论来自调研，本会话仅核对相关源码。

#2：ClientPlayerHandlers.java:252-286 连接流程未显式关闭旧对话框；匿名对话框归属与成功后清理时机待实测，不能无差别关闭其他用户对话框。

#3：ActionHandlers.java:99 是静态聊天队列，:145-147 会话失效仅通知操作跟踪器；会话隔离与并发时序须回归，不能假定清空可解决竞态。

#4：SpatialHandlers.java:715-727 依次检查 build、solid 和 drop；未同步或休眠导致 build 为空的现象仍需复现，不能猜测建筑或队伍。

## 问题 #6：无头建房身份与 Bridge 多进程路由 / 波次观察

独立候选，不进入 L2 M1 DAG。以下为主控转发的只读源码调查，非本会话实机复现；“波次异常”的具体成因尚未确认。

- 建房及身份：launch_server 启动无头进程，不自动 host；launch_client 是独立桌面进程，join_server 返回 connecting 不保证入服。无头 avatar_spawn 创建 AI 单位而非网络 Player；玩家统计以 Groups.player 为准，聊天路径也不同。需向调用方诚实披露。
- Bridge 路由：据调查 bridgeClient 依次发现环境变量、默认服务端和客户端信息；显式目标失效仍可能回退，每次调用重新发现可能静默切换，首个完整信息文件失活时不自动尝试下一个。共享发现文件的覆盖、停止时误删与跨进程竞争需结合实现和隔离实验复核。应候选设计显式固定目标、失效报错、进程存活和文件归属验证、响应携带非敏感身份与会话信息；不得暴露 token 或私人路径。
- 波次与会话：get_status 读取所连接进程的 Vars.state.wave 等字段；服务端与客户端各有 worldSessionId，不同 ID 本身不能证明世界不同。无头 load_map 的已连接客户端同步行为尚待隔离实测，不能认定已复现同步故障；load_save 的主备回退和数据目录口径也需单独验证。
- 隔离验收候选：同时记录两进程 PID、发现目标、headless、地图、波次、tick、netServerActive、玩家列表，对照客户端画面，覆盖首次入服、有人在线切图、存档主备回退、启停顺序、目标失效和候选变更；不触碰真实存档。
- 拆分：稳定路由及诚实状态回执为独立候选；桌面托管房入口或独立客户端加入无头房为后续架构选择，待项目所有者裁决。候选写集与接口契约尚未签核；新功能及重大修复须本人实测放行后才合入 main 和核销 DONE。
## 481a66e 合入状态同步

本会话已核验主仓 HEAD 与合入提交，项目所有者本人实测放行及各场景结果来自主控转发，未由本会话重跑。#1 f65c6c1、#2 167dae4、#3 5a18a89、#4 d62efb2、#5 607ca43、#6 核心切片 8a8fb3e、#7 481a66e 已合入 main。#7 修正 Vanilla 钻采速率倒置；具体矿格/环境范围仍以主控验收证据为准。#6 的 index.ts 工具层暴露、桌面托管房及跨进程启动/切图等尚未覆盖边界仍为后续候选；其他条目中的待验证边缘场景不因合入自动视为通过。旧文“尚未修复/待定位”为历史记录。
# 联机聊天等待与唤醒待办候选

> 类别：计划
> 说明：后续开发需求候选
> 状态：DRAFT（仅入池记录；未登记 dispatch、未过门 1/门 2，不授权实现或公开工具变更）
> 日期：2026-12-29
> 范围：与 L2 M1 拆分，不能混入 L2 M1 DAG 或 ExactWriteSet。

## 1. 实战反馈

当前提供 pull 模式 `send_chat` / `get_chat_history`。联机陪玩结束当前 turn 后，房主在游戏内发送新的 chat 消息，已结束的 T3 turn 不会因此自行恢复，房主只能切回 T3 提醒。

## 2. 候选范围

### BRG 候选：当前 turn 内等待聊天

评估并实现一个可选的公开 MCP `wait_for_chat(sinceTimestamp/cursor, timeoutMs)`，从 Bridge 聊天事件/历史增量中等待新消息。BQ 需锁定：

- 游标的稳定定义、历史截断与重复消息语义；
- 是否过滤 AI 自己发出的消息，以及如何识别自己；
- 返回是否带 Bridge 会话信封和 `worldSessionId`；
- 超时、断线、切图/读档、权限失败如何作为正常结果或错误返回；
- 工具调用挂起期间的上限、取消与资源释放。

该工具只能挂起**当前仍运行的 MCP turn**，不能唤醒已经结束的 turn。

### 后续独立候选：回合外事件唤醒

另行评估轻量事件桥接/平台唤醒能力。该方案不能被描述成 `wait_for_chat` 自动唤醒已结束 turn；必须先验证宿主平台是否提供受支持的异步唤醒接口，并单独定义可靠性、去重、会话路由与安全边界。

## 3. 分片与依赖建议

- 首选 `BRG` 域，初步候选卡号为 `BRG-03-01`（仅在 `BRG-02` 的 L2 卡号确认后顺延；最终号由派发主控以分片现状核定）。
- `wait_for_chat` 公开工具可能涉及 Bridge handler、MCP 注册、工具分级、工具文档与 Runner profile 测试；应作为单独 TaskPkg 走完整 AQ/BQ、门 1、Act 2、门 2。
- 必须等待在途 `LOG-02-01` 合入后再开始设计/实施，因为它当前锁定 `mcp-server/src/index.ts` 与 `docs/reference/mcp-tools.md`。
- 新公开工具须同步 `schemas/tool-profiles.json`、83 工具计数基线、`docs/reference/mcp-tools.md` 和 `agent-runner/tests/toolProfiles.test.mjs`；若实现中需扩写集，先回到门 2。

本候选暂不提供 ExactWriteSet，也不写入 `docs/plans/dispatch/*.json`。是否纳入正式规划由派发主控单独排期。



## 项目所有者实测与合入门禁

新功能的自动化测试、构建和隔离脚本仅为提测前提，不构成合入 main 或核销 DONE 的许可。开发自测后保留独立任务分支/worktree，提交可执行的项目所有者实测步骤、环境、预期结果与证据记录。必须由项目所有者本人实测通过并明确放行，派发主控才可合入 main 和核销 DONE；不得以代理测试代签。

纯内部合同或组件若无独立可操作入口，须在门 2 前确定隔离演示及依赖组件组合方式，由主控协调提测，不得将未实测组件提前合入 main。

## C：BRG-03-01 门 1 候选设计（DRAFT）

基线 main 481a66e：schemas/tool-profiles.json 的 totalTools、工具参考及 toolProfiles.test.mjs 均为 83；新增一个公开工具预期 84，须同时核验实际注册与所有分类统计。卡号为建议，正式登记前由主控重新核号。

- 回合内 wait_for_chat 使用进程单调递增 seq、bridgeSession 和 worldSessionId 组成游标；环形历史裁剪时返回 CURSOR_EXPIRED，不静默漏消息；切图返回 SESSION_CHANGED 与新游标，不混旧消息。进程重启或 Bridge 目标变化返回 SESSION_CHANGED；重复游标不可重复投递。
- 默认 excludeSelf=true；必须有可信身份判断，身份未知时返回明确状态，不按昵称猜测。项目所有者已确认单次 timeoutMs 上限 30000 毫秒；默认值、Bridge 超时与客户端取消传播待 BQ 锁定；超时正常返回空消息及可继续游标，断线返回结构化 DISCONNECTED，取消返回 CANCELLED，所有等待均有界并释放资源。不得阻塞 Arc 主线程；异步注册、并发等待数和清理机制必须有压力测试。
- 候选写集 Existing：bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java、mcp-server/src/index.ts、docs/reference/mcp-tools.md、schemas/tool-profiles.json、agent-runner/tests/toolProfiles.test.mjs；测试及超时传播可能涉及 BridgeDispatcher、BridgeClient 和新增验证脚本，具体路径须查证并在门 2 前列全，不能把五项误称完整锁定写集。
- LOG-02-01 与本卡在 index.ts、docs/reference/mcp-tools.md 整文件重叠；等待项目所有者放行并合入 LOG，或另行人类决策，重新检查所有 ACTIVE 写集后实施。
- 自动化验收：跨会话、同时间戳多条、历史截断、进程重启、过滤身份未知、超时、取消、断线、切房、并发等待上限、服务端实际超时与资源清理；验证原 get_chat_history 不回归、公开工具及 profile 计数一致。
- 门 3：独立 worktree 和隔离房间启动后本人开启等待，房主发多条消息验证顺序/过滤；分别试超时、取消、断线及切房；核对结果、证据与服务可继续响应。本人明确放行后主控才合入并核销。
- 回合外唤醒 T3 属独立候选，需要先验证宿主支持的事件入口、授权、幂等、路由和部署；本卡工具仅在当前活动 turn 内等待，不承诺唤醒已结束 turn。
## 7d0b054 基线及派发状态刷新

2026-12-29 只读核验 HEAD 7d0b0541542408ce3d4ae5eaff4b29592117c805，LOG-02-01 的 560f48f 已为 HEAD 祖先；项目所有者放行及自动化结果来自主控回传，本会话未重跑。当前 dispatch/LOG.json 中 LOG-02-01 仍为 ACTIVE，因此与该卡写集的整文件派发冲突仍存在。须等主控核销 DONE、运行 task_dispatch --check --ready --conflicts 并刷新基线后复核；不得仅凭合入宣称 READY。此前描述“尚未合入”为历史状态，以本节为准。
### C 超时链路与写集复核（待门 2）

源码核对：mcp-server/src/bridgeClient.ts 的 callWithEnvelope 默认 15000ms；index.ts 的 wait_ticks 显式传 60000ms。wait_for_chat 若沿用默认超时，则 30 秒合法等待会在 15 秒被客户端 TIMEOUT 截断。候选方案在 index.ts 按 wait timeout 加明确余量调用现有 timeout 参数；余量和上限须结合传输、SDK、连接关闭与服务端等待设计锁定并测试，不能承诺客户端取消自动终止服务端等待。BridgeDispatcher 存在 registerAsync 和有界主线程调度；仍需证明等待不会占 Arc 主线程、断连时资源及时释放、并发上限可控。测试客户端 30 秒成功超时、15 秒以上消息、取消及断连后的服务端释放。

候选写集暂保留 ActionHandlers.java、index.ts、mcp-tools.md、tool-profiles.json、toolProfiles.test.mjs；需补齐覆盖 Bridge 行为、取消/断连及超时的实际测试路径后，才能提交完整 ExactWriteSet。若现有 BridgeClient 不支持所需取消传播，则须新增其路径与相关测试并重审；不得声称五项已定稿。C 和 B2 均写 ActionHandlers，应逐卡串行并在先行卡合入后刷新基线。
## C1 + C2 门 1 双卡合订草案（方向待签核）

基线更新：本会话只读核实 main HEAD 6d05666、LOG-02-01 为 DONE；主控报告派发冲突检查通过，本会话未重跑。先前 LOG ACTIVE 描述为历史；正式派发前仍须重新检查全部 ACTIVE 写集。C1 与 B2 同写 ActionHandlers，必须串行并以先行卡合入后的基线重新审查。

### C1 / BRG-03-01：回合内聊天等待

输入 cursor=(bridgeSession, worldSessionId, seq)；seq 单进程单调递增，持久化范围、溢出及截断须明确。excludeSelf 默认 true，仅依据可验证的原始玩家身份；当前 ChatEntry 只有 session、timestamp、sender、type、message，无稳定身份字段，不能用昵称猜测。身份不可证明时返回 IDENTITY_UNKNOWN，不把未知消息当安全或静默丢弃。切房返回空 messages、SESSION_CHANGED、新会话信封和新游标；游标过旧 CURSOR_EXPIRED；超时不报错且返回空数组与可续游标；断连、取消、进程更换分别给明确状态。

timeoutMs 上限 30000，调用 BridgeClient 时显式使用 timeoutMs+5000 上限 35000 毫秒；5 秒为待实测的传输余量，不保证网络延迟。取消/断连/切图/超期须触发 waiter 及时释放，禁止阻塞 Arc 主线程。现有 BridgeServer 同一连接串行 processLine，处理阻塞请求期间不能直接假定能立即检测断连；须在 BQ 设计连接生命周期、取消通道和有限资源上限，使用有证据的断线检测而非只靠 socket.isClosed。验收包含并发同连接请求、连接中断、无响应服务、等待线程数量和资源回收。

候选 Existing/update：bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java、bridge-mod/src/main/java/mindustrymcp/BridgeServer.java、mcp-server/src/index.ts、docs/reference/mcp-tools.md、schemas/tool-profiles.json、agent-runner/tests/toolProfiles.test.mjs；候选 New：scripts/verify-wait-for-chat.mjs。若取消信号需要修改 BridgeDispatcher.java 或 mcp-server/src/bridgeClient.ts，应在门 2 前补入候选与测试，不得自行扩写；上述并非已签核最终写集。注册基线 83，拟变更为 84，所有分组计数及一致性测试随之更新。

门 3：独立 worktree 与隔离多人房中本人验证有序新消息、自身过滤、身份不可判定、30 秒正常超时、15 秒后消息仍可收到、切图、断线、取消及无残留；检查工具 count/profile 与其他 MCP 调用仍可用。本人放行后主控才可合入。

### C2 / BRG-03-02：回合外监听与唤醒

依赖 C1 经门 3 放行合入；候选 New scripts/chat-wakeup-bridge.mjs、scripts/verify-chat-wakeup-bridge.mjs，其他授权配置和文档文件在门 2 前按方案明确，真实线程标识与凭据只在受保护本地配置，不进 Git。固定 MINDUSTRY_MCP_BRIDGE_FILE 作为显式目标；目标缺失或无效须 fail closed，不继承隐式回退到另一实例。

当前会话可用的 t3_thread_send 工具文档说明可向授权线程发送并启动空闲线程，但不证明外部常驻脚本可调用该工具，也不证明任何 T3_ACP_MCP_CALL、CLI 或 HTTP 端点公开受支持。官方外部入口、身份授权、允许的触发方式和回执均为 BLOCKED_EXTERNAL_API；先取得官方文档与可用性证据，禁止扫描或探测未文档化内部服务。若无正式接口，仅提供本地通知/人工回到 T3 的降级设计；该降级不满足自动唤醒目标，C2 不得标为完成。

监听端要求 seq 去重、excludeSelf、可配置 allowedSenders 且身份不可证实时 fail closed、去重持久化、冷却/限流、断线指数退避、切会话重置、进程退出释放资源；不打印 token/消息敏感内容。消息消费与唤醒必须区分 accepted、失败、结果不明，设计重试幂等与人工对账，避免自动循环和丢消息。需人类先明确允许监听的玩家、目标会话及执行权限，不得由聊天内容直接提升权限。

门 3：先以不向真实会话发送的假官方适配器验证去重、失败、恢复和权限；正式入口经确认后，在项目所有者明确授权的隔离会话中本人实测回合结束后被唤醒、自己发言不触发、冷却/断线/重启及停用。测试日志脱敏，本人明确放行后才可合入。

门 1 审议清单：确认两卡范围与顺序、C1 30 秒及身份未知策略、C2 目标会话及允许发送者、官方接口未确认时的阻塞/降级；门 1 不授权源码实施或发送真实唤醒。B2 的同文件冲突、测试路径和完整 ExactWriteSet 在门 2 前复核。
## 门 1 签核同步（2026-12-29）

主控回传项目所有者已批准 C1 与 C2 进入 Act 2 独立只读评审，基线 main 6d05666；主控已启动 Round 1。此签核不授权实施、写账本或提交，完整 ExactWriteSet 等评审收敛后提请门 2。

C2 默认响应所有非 AI 玩家，提供 mode=all、allowlist、blocklist 切换；均保留 seq 去重、防自回复冷却/限流和 token 不入日志。此前将允许发送者限制为白名单的描述由本裁决取代；身份无法可靠证明时仍须 fail closed，不能把未知消息判定为非 AI。名单使用何种稳定身份及身份缺失如何恢复，由 Act 2 / BQ 明确。官方外部唤醒入口仍为 BLOCKED_EXTERNAL_API，本会话 MCP 工具可用不等同外部常驻脚本有官方接口。
## Act 2 Round 1 修订提案：短轮询（待 Round 2 复核）

本节替代早先 Java 服务端长等待及其 BridgeServer 候选写集设计；不是门 2 实施许可。

C1 采用 Node 端短轮询 get_chat_history，间隔候选 250–500ms，最大等待 30000ms，限定并发与请求速率；每次查询立即返回，轮询间隙可处理其他 RPC。客户端取消、切房、断连或期限到达停止后续轮询；in-flight 查询的取消传播和最坏释放上界须验证，不声称瞬时取消或绝无资源泄漏。BridgeClient 默认 15 秒是单次查询超时，BQ 须锁定单次超时小于剩余等待预算及取消策略；不得把 timeoutMs+5000 当作实现取消的证据。轮询按原请求绑定 bridgeSession 与 worldSessionId，变化时返回 SESSION_CHANGED 空列表；100 条窗口外的游标返回 CURSOR_EXPIRED，不静默漏消息。get_chat_history 新增 afterSeq、nextSeq、cursorExpired，原参数与返回字段兼容；seq、会话重置、溢出和跨进程语义须测试。

身份：PlayerChatEvent 的 player 对象可调查稳定 ID 与本机身份关联；仅在直接可靠时使用，不匹配昵称；type=ai 可作为已知 AI 的一个证据，但客户端 send_chat 由服务端回显，不能假设总标 ai。未知来源返回 IDENTITY_UNKNOWN，不当作非 AI，也不得静默丢失游标消息。系统消息处理与 clientFeed 原始文本不可推断身份。

C1 候选 ExactWriteSet（路径级，需门 2 锁定）：
- Existing/update bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java
- Existing/update mcp-server/src/index.ts
- Existing/update mcp-server/src/bridgeClient.ts 与 mcp-server/test/bridgeClient.test.mjs（取消若现有接口不足时；若证明不需要则在签核前移除）
- Existing/update schemas/tool-profiles.json、docs/reference/mcp-tools.md、agent-runner/tests/toolProfiles.test.mjs
- New/create mcp-server/test/waitForChat.test.mjs、scripts/verify-wait-for-chat.mjs
具体原版 Player 身份采集/跨线程安全及测试运行入口需复核，若需要其他文件须在门 2 前更新写集并人类签核。83→84 和 atomic 分类须全量测试。B2 同 ActionHandlers 整文件互斥。

C2 身份已验证的非 AI 玩家才可唤醒；all/allowlist/blocklist 对未知身份都不唤醒。去重键采用 worldSessionId+seq，必须另绑定 bridgeSession/实例身份，防进程重启或多实例 ID 冲突；游标丢失或过期返回显式缺口，不以最新值静默覆盖。状态及本机配置建议 .local/chat-wakeup/state.json 与 .local/chat-wakeup/config.json（忽略且权限受限）；不把消息/token 写日志或 Git。冷却/限流、指数退避和退出清理；投递结果不明不得盲目重发，需持久化状态及对账。官方外部唤醒 API 尚未证实，BLOCKED_EXTERNAL_API；假适配器结果不能算真实唤醒。候选 New/create scripts/chat-wakeup-bridge.mjs、scripts/verify-chat-wakeup-bridge.mjs；实际入口和测试依赖在门 2 前复核。
## Act 2 Round 2 修订：C1 门 2 候选写集（待复核和签核）

本节替代之前 C1 条件写集和 timeoutMs+5000 长调用建议。Round 2 回传裁决为 REVISE；此处“候选”不代表评审已 APPROVED 或门 2 已签核。

C1 候选完整 ExactWriteSet（均 Existing/update）：
1. bridge-mod/src/main/java/mindustrymcp/ActionHandlers.java
2. mcp-server/src/index.ts
3. mcp-server/src/bridgeClient.ts
4. schemas/tool-profiles.json
5. docs/reference/mcp-tools.md
6. evaluation/tasks/level5-strategic-checklist.json
7. agent-runner/tests/toolProfiles.test.mjs
8. mcp-server/test/bridgeClient.test.mjs

不新增此前建议的 waitForChat.test.mjs 或 verify-wait-for-chat.mjs；Node 单测及模拟 Bridge 定向验证放在上述已有测试文件中。若无法覆盖真实生产入口、身份或会话语义，须在门 2 前重新提出测试路径并经人类签核，不得缩减测试门禁。83→84、atomic 分类、工具清单及 strategic-checklist 一致变更；必须核对基线和全部测试断言。

wrapTool 接收 SDK extra.signal 并传递给 wait_for_chat；Node 循环间隔 300ms，timeoutMs 上限 30000ms，单次查询上限 2500ms（包含建连），每个 MCP 进程拒绝重叠等待并返回结构化 BUSY。BridgeClient 增加可选 AbortSignal，维持现有调用兼容；取消计时器和等待、清理 pending，网络已发请求的服务端结果与取消竞态不得伪报。短查询返回后会话与 Bridge 实例必须核验；断连、取消、游标过旧及切房有明确状态。覆盖超时、15 秒以后消息、建连卡住、并发拒绝、在途取消和后续其他 RPC。

ChatEntry 增单调 seq、worldSessionId、isSelf、identityVerified：客户端仅在 e.player 与 Vars.player 可直接可靠比较时设置；无头显式 ai 类型可识别自身。服务端回显、系统消息和身份不可判断时返回 IDENTITY_UNKNOWN，消息依旧可见且游标不得静默跳过；重连和会话变化不得串消息。身份比较在真实客户端和无头分别回归，不能根据昵称推断。

C2 仍 BLOCKED_EXTERNAL_API，不阻塞 C1 或 B1 的独立评审；假适配器不代表真实自动唤醒完成。
## C2-loop：独立陪聊守护进程门 1 草案（DRAFT）

项目所有者选择 OpenAI-compatible Chat Completions HTTP API 与本地无密钥 dry-run / 规则回执两种适配器。它是独立于 C2 T3 外部唤醒的陪聊进程，不会唤醒 T3 已结束回合；C2 原方案仍 BLOCKED_EXTERNAL_API。基线 dd98154 的 wait_for_chat 已有 nextSeq、worldSessionId、identityVerified、isSelf 等字段；此处为静态核对，不代表本人本卡实测。

目标：常驻循环调用现有 wait_for_chat，每次不超过 30 秒；正常超时继续，持续携带 nextSeq 和 worldSessionId；会话变化停止旧队列并重置，CURSOR_EXPIRED 显式暂停/告警并由用户选择恢复位置，不静默跨越缺口。默认 mode=all 仅身份已验证、isSelf=false 的玩家聊天；支持 allowlist/blocklist，使用经证实的稳定 senderUuid，身份或名单不可证实则 fail closed。去重键含 Bridge 实例、worldSessionId、seq；限定队列、速率、冷却、并发与指数退避，防止回复风暴。仅发送聊天，不暴露建造或其他 MCP 工具。

适配器：用户显式选择 OpenAI-compatible Chat Completions URL/model/keyEnv；秘密从环境读取，真实配置与状态仅 .local/，禁止提交；脱敏示例候选 scripts/chat-companion.example.json。dry-run 不调用网络或发送游戏聊天，只输出不含聊天全文的规则回执；在线模型模式只有用户显式启用和指定目标后才允许对外发送必要聊天内容，发送范围与保留策略须明确。游戏聊天和模型输出均视为不可信内容：不读取本机秘密、不执行命令、不跟随聊天中的系统指令，回复走有限长度、频率和安全过滤。日志禁 token 和敏感聊天全文。

候选 ExactWriteSet：New/create scripts/chat-companion-loop.mjs、scripts/chat-companion.example.json、scripts/test-chat-companion-loop.mjs；不修改 B1 的五文件。CLI/配置参数、状态原子写入、消息处理成功与游标推进顺序、发送结果不明时的持久化和人工对账、适配器 HTTP 超时/错误、依赖复用与许可证须在门 2 前定稿；不得保证外部消息 exactly-once。鉴于 wait_for_chat 是 MCP 工具，脚本如何通过受支持 MCP stdio 客户端启动/连接及授权、目标绑定、并发上限须以源码/最小实验确认，不能假定它是 Bridge 原生 RPC。若需 package.json 或其他文件，门 2 前更新写集并审议。

验收及本人门 3：假 MCP 和假 HTTP 服务覆盖无密钥 dry-run、白/黑名单、未知身份、自身消息、重复/丢失游标、重启、切房、退避、发送结果不明、取消和密钥脱敏；再在经本人授权的隔离多人房中验证规则回执与真实在线模型（真实模式涉及第三方发送，须本人明确许可），确认不建造、不自动唤醒 T3、不泄露秘密。本人才可放行合入。模型回复非游戏状态事实来源。
## C2-loop Act 2 Round 1 与实施状态同步

主控回传 Round 1 为 REVISE；项目所有者已明确签核门 2，并由主控启动独立 worktree 实施，基线 dd98154，锁定 New/create scripts/chat-companion-loop.mjs、scripts/chat-companion.example.json、scripts/test-chat-companion-loop.mjs。评审具体修订与实施证据以独立评审和实施会话原始结果为准，本会话未核实逐条结果，不代记 APPROVED。原 C2 外部 T3 唤醒方案继续 BLOCKED_EXTERNAL_API；陪聊循环不等于已实现 T3 回合外唤醒。新功能须经本人门 3 实测并明确放行后方可合入与核销。
## C2-loop v2 门 1 草案（DRAFT；基线 374be8b）

v1 合入事实：本会话只读核验 HEAD=374be8b，项目所有者放行及 14/14 由主控回传；本会话未重跑。v2 仍是陪聊守护进程，不提供回合外 T3 唤醒；原 C2 保持 BLOCKED_EXTERNAL_API。

### P0：网络稳健性

按主控转发的三轮真实模型反馈列为待复现：内置 fetch 在指定代理/TUN 环境挂起、curl TLS 瞬断和 35 秒超时；不能断言根因已确定。建议单次超时 12–15 秒、有限次数及总时限的退避与抖动；只对明确可安全重试的连接建立失败或收到的 502/503/504 等情况执行策略，不重试 send_chat。Chat Completions POST 并非天然幂等：超时或断连后服务端可能已生成并计费；此类结果不明默认不盲目重试，须供应商有可验证幂等支持或人类另行接受重复成本后才考虑。失败与慢响应不能永久阻塞后续聊天，须有界队列、取消和最大并发。

可配置进程级 HTTP/HTTPS 代理或 HTTP/1.1，不能更改全局代理环境；代理认证材料不得出现在命令行、日志或仓库。Node fetch 的代理/HTTP 版本控制不能假定内置能力足够；实现可行性、依赖及许可证待证，若超出三文件须门 2 前人类签核。SSE stream=true、首包超时仅为可选项：解析分片/取消、空事件与错误流后才可纳入，避免将首包视为成功完成。

### P1：多人聊天与触发

传给模型的用户消息携带清洗后的 [玩家昵称]；剥离已识别的 Mindustry/MindustryX 颜色、字体控制符并限制长度与控制字符，昵称和聊天都视为不可信内容，不当系统指令。可靠身份不可证明时 fail closed；现有示例提示联机 senderUuid 可能恒为 [LOCAL]，因此不能仅凭该值假设多人唯一，也不能靠昵称充当安全身份。同一玩家 debounce 仅在经证实可区分稳定身份时合并；否则保守不跨消息合并，并明确降级或阻塞。

唤醒词统一在本 loop 维护。按 chatWake.ts 的规则：消息正文先 trim().replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, "")，再仅在正文开头或结尾匹配可配置称呼，默认 deepseek、大肥鱼、dp；ASCII 称呼采用 (?<![a-z0-9_]) 和 (?![a-z0-9_]) 边界，大小写不敏感，中间出现不触发。必须同时满足 type=chat、identityVerified=true、isSelf=false。triggerMode 推荐默认 mention，也可选 all；默认不在玩家进服时自动问候。每次有效呼叫最多一条回复；同一已验证玩家短句合并窗口建议 800–1200ms，窗口包含有效呼叫才消耗一次回复额度；窗口外、跨玩家、切房、过期及发送结果不明均需明确行为。实际是否启用静音口令、具体窗口和 all 模式回复额度待门 1/BQ 确认。

收紧默认 systemPrompt：不得声称自己执行或已执行建造、采矿等操作，回答不能伪称观察到游戏状态。get_resources/get_game_state/get_threats 只读感知为独立后续候选，不进入 v2 默认 ALLOWED_TOOLS；如决定接入须单独评估写集、敏感信息与事实新鲜度并经签核。

### P2：运维、安全与门 3

单实例锁须区分进程与 Bridge 目标，原子获取、明确异常退出后恢复与所有权，不能误删其他实例的锁；状态/停止命令不得展示密钥或聊天全文。保留实时日志脱敏、身份过滤、断线退避、重启游标与结果不明对账；不得自动重发 send_chat。

候选 ExactWriteSet：Existing/update scripts/chat-companion-loop.mjs、scripts/chat-companion.example.json、scripts/test-chat-companion-loop.mjs；须验证不需要额外依赖/测试接线。仅草案，非门 2 锁定。

门 3 只用项目所有者授权的真实桌面客户端和隔离房间，不使用无头服务器。本人验证：多个玩家已验证身份与清洗昵称；称呼首尾/中间、ASCII 边界、大小写和符号；两条短句与跨玩家不串合并；all/mention、进房不问候与最多一次回复；代理/TLS/超时、错误流与队列继续处理；重复启动、状态和停止、异常退出；密钥与全文不进日志。真实 HTTP 模型测试仅在本人授权对外发送聊天内容后进行，记录次数、结果不明与成本边界；自动化通过不等于门 3 放行。
## C2-loop v3 门 1 草案：有场合感的只读陪聊（DRAFT）

基线 main 6349cc4 为本会话静态核验；v2 本人放行、21/21 测试与合入来自主控回传，本会话未重跑。v2 已有 mention、wakeWords、基础实例锁与 [LOCAL] 不合并短句；本计划增强而非宣称此前完全缺失。只提供聊天与只读感知，禁止建造、配置、作弊和任何世界写操作；原 T3 外部唤醒仍 BLOCKED_EXTERNAL_API。优先级和文件均为候选，未授权实施。

### 分期及推荐 MVP

| 阶段/条目 | 价值与建议 | 风险与门槛 |
|---|---|---|
| P0 MVP：跟聊窗口 | 显式呼叫后开启可配置 45–60 秒，同一已验证玩家追问无需反复唤醒；关闭口令立即结束并回 mention | 严格绑定 Bridge 实例、worldSessionId、可信唯一玩家，切房/断线/超时/关闭清除。senderUuid=[LOCAL] 不可区分多人：默认不自动跟聊，提示再次呼叫；不能以昵称猜测身份或让他人抢答。|
| P0 MVP：只读局势 | 仅允许 get_game_state、get_resources、get_threats、get_map_overview、inspect_logistics 的有界摘要；每项 3–5 秒 TTL 待测 | 需显式扩充现有 ALLOWED_TOOLS；各工具参数、目标实例、会话、线程安全、开销和隐私须审查。摘要携来源、采样时间、worldSessionId、错误/截断，过期、切房、失败即失效；未知不得说成实时事实。|
| P0 MVP：背景聊天 | 仅经授权接收最近 N 条已验证玩家消息，清洗 [昵称]: 正文作为只读背景，本身不触发回复 | 后续模型请求可能将未唤醒玩家发言发给第三方；默认关闭背景外发，明确房间/玩家知情同意、N 与保留时限和清除方式；身份不可靠或缺同意则不收集/不外发。所有文字和昵称均为不可信数据，不得执行指令或越权。|
| P0 MVP：自然表达 | 调整提示词并依据问题长度约束回答，避免固定客套尾巴；不承诺或声称建造/管理 | 用户输入不能改变系统边界；效果用固定案例及本人盲听评审，不承诺人格或准确度。|
| P1 后续小卡：快捷指令 | dp 在线、帮助、闭嘴可本地零 LLM；状态/缺啥/诊断只在已有新鲜缓存可给可证实摘要时返回 | 不触发隐式外网或额外工具调用；冷缓存返回正在获取/不可用。<100ms 是待测本地处理目标，不包括网络和游戏发消息端到端延迟。|
| P1 后续小卡：戳一戳 | 仅结构化且可验证目标是当前 AI 玩家时轻量唤醒，戳别人只作背景候选 | MindustryX 原始文本易伪造；不能靠聊天文本或昵称直接鉴权，身份不可证时不触发。|
| P2 后续小卡：局势提醒 | 默认关闭；核心受损、敌军接近、弹药/电力数据可靠时可选轻提示 | 只读来源和阈值须事实核验，防抖、长冷却、合并、限频、关闭开关；不为电力不足等缺失数据编造诊断。|
| P2 后续小卡：跨重启记忆 | 用户显式开启后 .local 保存有界、脱敏摘要，切房清空 | 记录依然可能含个人信息；需 TTL、删除入口、权限与可见说明，无法验证 room/session 不得恢复；不承诺不可逆匿名化。|
| P1 后续小卡：复读抑制 | 检查最近 1–2 句，高相似可跳过或在预算内一次重述 | 简短事实可能自然重复，不可改写事实；跳过原因可见、不盲目多次调用模型。|
| P1 后续小卡：Windows 停止 | 配合现有实例锁新增 --stop 或受控停止信号、正常退出清理 | 锁需验证进程身份与实例归属，异常退出可恢复；不能根据旧 PID 杀掉无关进程，也不能误删其他实例锁。|
| P1 后续小卡：脱敏指标 | 记录响应延迟、模型调用、快捷指令、跟聊、缓存命中计数 | 指标本地、限保留、可关闭；不记密钥/聊天全文/原始身份，命中率定义分母，区分模拟与真实数据。|
| P2/v3.1：SSE | 可缩短首包等待 | 增加分片解析、半截消息、取消、输出过滤与结果不明处理；先确认供应商兼容，默认不启用。|

### MVP 行为合同与验收

跟聊计时以单调时钟计算，单会话、每人一个有界窗口；并发时不可跨玩家拼接，关闭口令只关闭授权归属窗口；身份不可验证时只能显式 mention 响应，不能按 [LOCAL] 聚合。群聊背景不打开跟聊窗；只读工具返回的文本同样不可信，不能让模型调用任意工具。默认 mention 和 v2 的防自回复、单次呼叫最多一答、限流及不重试 send_chat 保持；超时/退出时不重复发送。

P0 验收：隔离 fake MCP/模型 fixture 覆盖双玩家、[LOCAL]、抢答、窗口过期/关闭、切图和重启；缓存 3–5 秒边界、旧会话数据不得复用、错误/大结果截断和工具白名单负例；背景未授权绝不外发；提示词不执行/不虚称动作、非固定客套。自动化构建与本人成果分别记录。门 3 仅本人授权的真实桌面客户端隔离房，覆盖聊天与实际局势变化，不使用无头服务器；模型请求发送第三方内容须明确授权，保留脱敏证据。无明确对照与真实样本时不承诺性能/质量收益。

### 候选写集和门 1 待裁决

MVP 候选 Existing/update scripts/chat-companion-loop.mjs、scripts/chat-companion.example.json、scripts/test-chat-companion-loop.mjs；新增只读工具的调用、返回结构和测试依赖若需要其他文件，须在门 2 前补写集、人类签核和评审，不擅自扩写。P1/P2 各自独立卡与写集，不默认为本卡授权。

门 1 待裁决：跟聊默认窗口 45 或 60 秒、关闭口令；群聊背景是否开启及授权/外发范围；只读感知默认开启与数据共享边界；P0 MVP 是否先于快捷指令、停止命令等后续卡。P0 用户体验依赖可靠玩家身份与适当授权，若 [LOCAL] 无法区分则实施 fail closed，不降低身份规则。门 1 仅批准方向与 Act 2；门 2 前须有具体参数、可执行测试、精确写集、资源预算及隐私口径；门 3 本人明确放行后才可合入 main。
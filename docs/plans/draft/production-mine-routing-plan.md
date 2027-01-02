# 生产规划首批：梳状采矿与出矿连通（评审通过草案 v3）

> 类别：计划
> 阶段：草案

状态：Act 2 Round 3 APPROVED；门 2 尚未签核。此稿位于临时目录，不是仓内任务卡。基线 542cae51186868bcc47e845f32a6e2f168884cfa；实施前重检 HEAD、工作树和冲突。

## 目标和已裁决需求
- 对要求连接指定目标的自动采矿，计入方案的每台钻头必须有可证明的有向出矿路径，满足此条件后最大化有效矿格覆盖。无法证明完整路径时整组不执行，原因明确。
- 保留现有工具。对预览、排队、已建成、已知失败（含部分失败）与结果未知如实区分，不以排队冒充完成。世界已发生变化后不承诺回滚。
- 范围：auto_mine_vein、route_conveyor、必要的工具说明、矿区技能及相关验证。工厂配比、多源多汇及宏级跨调用操作追踪为后续阶段。

## 工程契约
1. 所有世界读取、预检和修改通过 BridgeDispatcher 在 Arc 主线程执行。仅以当前世界快照对各候选建立包含钻头出口、收集带、已有设施及指定目标的有向图，核查方块、阵营、方向、静态接收关系、解锁、禁令、占位和预算；满载状态不等于永久不可接收。不能证明则拒绝或报告 UNKNOWN；不把相邻当连通。所有 legacy、小矿簇、回退及方块未解锁路径不得绕过同一门槛。
2. 前台已有任何 BuildPlan（建造或拆除）时，自动布线及要求连接目标的采矿宏在本次修改前返回 FAILED/PREEXISTING_BUILD_QUEUE、partial=false、新增数零；无法可靠读取队列返回 UNKNOWN、无新增。前台队列冲突/非冲突都保持原样。后续在执行期的环境变化可能造成部分或未知，必须诚实返回。
3. A* 区分 FOUND、UNREACHABLE（仅搜索空间耗尽）、BUDGET_EXHAUSTED。前台排队与后端写入前要求完整预检；目标直接相邻须确认方向及原版接收关系。connectToCore=false 不声称连接目标，报告局部事实。
4. route_conveyor(dryRun=true) 才支持 PREVIEW；auto_mine_vein 不新增预览参数。返回 PREVIEW、QUEUED、COMPLETED、FAILED、UNKNOWN，部分已知失败以 FAILED + partial=true 表示。COMPLETED 仅指同世界会话全部预期实体和方向读回符合，无失败，不等于连续输送已经证明。宏不伪造 operationId 或 get_operation 自动转态；排队后由调用方用现有只读工具核验。
5. 保留 ok/routed，但 PREVIEW 的 true 仅表示方案可行，QUEUED 的 true 仅表示受理；已知失败及 UNKNOWN 均为 false。placedDrills/placedBelts/placedJunctions 只计本次同会话读回确认的实体；计划数、入队数、验证数、跳过数分开；规划覆盖、已确认覆盖及原有覆盖分开并说明 coveredOreTiles 的迁移语义。工具文档必须说明旧调用方适配。
6. MCP prompt 删除 schema 没有的 layout='comb' 调用示例，保留后端默认。不引入外部代码、依赖或不兼容许可内容；不修改模型、存档格式及既有安全边界。

## 验收矩阵
- 真实 Bridge/MCP 入口：正常通路及无路零写入、直接接收与非接收目标、已有带反向/断头、受阻目标、搜索预算耗尽、带道未解锁、材料不足、既有冲突和非冲突 BuildPlan、执行期失败、前台仅排队、世界会话变化、目标满载、connectToCore=false。检查真实实体/朝向/库存/队列和回执；保留旧实现红、新实现绿与正常正控，不以 mock 字段断言代替真实路径。
- 记录新增自检精确测试数及退出码；执行 gradle -p bridge-mod --offline check jar、mcp-server 的 npm run typecheck、npm run build、npm test，以及新增定向端到端脚本。未执行或跳过单列，不能报全通过。
- 使用任务专有 runtime 子目录、JAR 副本、Bridge 文件、端口与存档。直接启动 Java 服务端并向其 stdin 发送 config port <独占端口>，在 host 之前验证实际监听/归属；专用 MCP 通过环境变量连接该 Bridge，禁止调用操作共享 runtime/server 的 launch_server。godMode=false，禁止游戏运行时注入资源或跳波。地图/资源用可复现隔离测试地图或合法自然所得；不能构造则报告阻塞。
- 前台客户端单独隔离 APPDATA、端口、Bridge、JAR、存档和进程；验收排队、实体读回及会话变化。客户端无法验证时 NOT_RUN，整批不得宣称完整验收。清理仅任务独占且核验路径和进程归属的产物。
- 实测产量 measuredOutput 不可用；仅报告结构与可观察物流证据，不将理论速率或库存净变化伪报为实际产量。

## 候选 ExactWriteSet（待门 2 锁定）
Existing/update: bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java
Existing/update: bridge-mod/build.gradle.kts
Existing/update: mcp-server/src/index.ts
Existing/update: docs/reference/mcp-tools.md
Existing/update: MindustryAgent/skills/01-mining/MINING-001-comb-corridor.md
New/create: bridge-mod/src/test/java/mindustrymcp/SmartPlannerHandlersSelfCheck.java
New/create: mcp-server/test/smartPlanningContract.test.mjs
New/create: scripts/verify-mine-routing.mjs
遇到必须扩写集、无法可靠实现或无法验证时停止，不擅自扩大或降低门禁。

## 治理与授权顺序
治理文件不属于上述实施写集。经单独授权后将该计划写入 docs/plans/draft/production-mine-routing-plan.md，将 LOG-02-01 以 OPEN、DRAFT、gate2=null 登记于 docs/plans/dispatch/LOG.json，通过既有生成器更新受管看板 docs/plans/README.md；进行定向审查并获得相应授权后本地提交。人类门 2 签核后，按授权在 docs/plans/production-mine-routing-gate2.md 写入含计划 blob 和规范化写集 digest 的 marker 并本地提交；然后按授权更新 LOG.json 为 GATE2_APPROVED、记录该提交的 decisionRef 与 digest，重新生成看板并本地提交。运行派发校验确认锚点、状态与冲突；claim、实施、本地提交各依权限执行。未经明确授权不推送或发布。

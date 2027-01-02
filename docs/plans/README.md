# 当前计划导航

> 类别：索引
> 阶段：现行
> 最后更新：2026-12-28
> 维护说明：维护任务派发看板入口与本地主控配置指引；下方 `task-dispatch` 受管区块由 `tools/data/task_dispatch.py` 自动生成，严禁手改。

## 一、目录布局

- `dispatch/`：11 域任务派发分片真源与 `dispatch.schema.json`。
- `2026-12-27-continual-learning-agent-plan.md`：既有持续学习型 Agent 草案（已在 `BEN.json` 登记为 `DRAFT` / `WAITING_GATE2`，待拆卡与门 1/门 2 签核）。

## 二、唯一权威主控回传配置（公私隔离）

- 公开仓库不登记任何私人 T3 `environmentId` 或 `threadId`。
- 本机唯一权威主控会话地址存放在被 `.gitignore` 忽略的 **`.local/dispatch-controller.json`**。
- 模型与号池策略同理：公开脱敏示例见 [schemas/docs/agent-model-policy.example.json](../../schemas/docs/agent-model-policy.example.json)，本机真实策略见 **`.local/agent-model-policy.md`**（由 `.local/agent-model-policy.json` 生成）。

## 三、任务派发看板（真源派生）

<!-- BEGIN GENERATED: task-dispatch -->
> 由 `devkit dispatch` 从 `docs/plans/dispatch/` 自动生成（项目 `MindustryMCP`），严禁手改。

ACTIVE: 10 · WAITING_GATE2: 331 · BLOCKED_DEP: 10 · BLOCKED_BY_WRI: 0 · READY: 0 · DONE: 80

| TaskSet | 卡号 | 标题 | 派发状态 | 占用或阻塞 |
|---|---|---|---|---|
| ACT | ACT-01-01 | 统一操作状态机与异步操作 ID 查询（禁 QUEUED 伪报完成） | DONE |  |
| ACT | ACT-01-02 | 实现原子批处理 batch_actions（单批 ≤100 逐项拟真校验） | DONE |  |
| ACT | ACT-01-03 | mcp-server 注册与前台 BuildPlan 端到端测试 | DONE |  |
| ACT | ACT-02-01 | 修复 batch 停发原因文案与 place_line 失败计数 | DONE |  |
| ACT | ACT-02-02 | 为 EXECUTION_PARTIAL 补齐施工失败格根因明细 | DONE |  |
| ACT | ACT-03-01 | 批次父子状态与逐项完工核验 | DONE |  |
| ACT | ACT-03-02 | 确认方案、分段施工与重试对账 | DONE |  |
| ACT | ACT-04-01 | 多片方案重建、榜单确认与分段施工对账 | BLOCKED_DEP |  |
| ACT | ACT-04-02 | 公开三入口、四榜选择与游玩引导 | BLOCKED_DEP |  |
| ACT | ACT-05-01 | 本人方案只读诊断与重新规划建议 | BLOCKED_DEP |  |
| ACT | ACT-06-01 | 单块和批次共享落格匹配规则 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-06-02 | 在原生投递点区分取消和结果未确认 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-06-03 | 分开工程目标、操作归属与终点实收 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-06-04 | 蓝图按真实成员核验建造成果 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-06-05 | 联机配置回读与操作归属 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-06-06 | 按原操作键对账未确认动作 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-06-07 | 客户端按原请求键只读查询超时结果 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-06-08 | 按原键恢复工程并在失证时停止投递 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-07-01 | 逐员控制权的只读清单 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-01 | 单块、批次与配置共享实际投递额度 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-02 | 验证铺线、宏与蓝图没有绕过额度 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-03 | 移动以实际抵达和停止回读为准 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-04 | 按目标矿种和背包增量核验采矿 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-05 | 逐次核对取货、交付和剩余携带量 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-06 | 现存单位命令按成员返回受理状态 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-07 | 工厂集结设置与出厂结果分开核对 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-08-08 | 控制权变化后冻结旧动作并核对货物 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-09-01 | 角色发射与停火按原生事件分别验收 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-09-02 | 维修只认原建筑的恢复结果 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-09-03 | 按独立授权复核毁后重建 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-09-04 | 原位升级保留目标与配置约束 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-09-05 | 拆除和重建分开授权与对账 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-10-01 | 校验确认版本并在接管时撤回未发步骤 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-10-02 | 逐个切换点核拆改授权和失败后的安全状态 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-11-01 | 为每段工事标出独立维持条件与停建点 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-11-02 | 逐段重验目标、建设范围与后方状态 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-11-03 | 任务结束后列出守备与设施处置选项 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-12-01 | 编组时核对控制代次、已有任务和成员资格 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-12-02 | 按原名单和关键角色回读集结进度 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-12-03 | 节流、断连或接管后按原操作键停发对账 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-13-01 | 按指定目标与损失上限筛协同意图 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-13-02 | 分别核对原生目标、优先级与可中止性 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-13-03 | 每个获准批次只处理当前确认的步骤 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-13-04 | 在已有执行适配器处落实逐批复核与停发 | WAITING_GATE2 | 未过门 2 |
| ACT | ACT-13-05 | 用实际损失和保护对象状态交回任务结果 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-01-01 | toolProfile 硬隔离（atomic/computed/macro）与 godMode 审计 | DONE |  |
| BEN | BEN-01-02 | memoryStore.ts、任务检查点与新会话实况校准 | DONE |  |
| BEN | BEN-01-03 | projectStateMachine.ts 与 7 类工程客观验收 | DONE |  |
| BEN | BEN-01-04 | emergencyGuard.ts（EMERGENCY_MODE 抢占压栈与恢复） | DONE |  |
| BEN | BEN-01-05 | episodeManager.ts 与 skillLifecycle.ts（反思节流与升格门禁） | DONE |  |
| BEN | BEN-02-01 | metricsLogger.ts 与 eval-report.mjs（7 维评分报告） | DONE |  |
| BEN | BEN-02-02 | 隔离基线存档与 Level 1-3 工业评测任务集 | DONE |  |
| BEN | BEN-02-03 | Level 4 塔防评测与冰冻森林跨会话盲测对照 | DONE |  |
| BEN | BEN-02-04 | 规划科技树长期规划器、跨区运输原语与 Level 5 验收 | DONE |  |
| BEN | BEN-03-01 | 桌面桥容量采样规范与稳定窗口计算 | DONE |  |
| BEN | BEN-04-01 | 跨地形复测、四线联产与旧基准回归 | ACTIVE | t3/ben-04-01-four-pilots |
| BEN | BEN-05-01 | 工业规划实验室 · 铜与硅四题、隔离构建及离线复跑 | DONE |  |
| BEN | BEN-05-02 | 工业规划实验室 · 铅与石墨、旧 M1 回归及批次恢复 | DONE |  |
| BEN | BEN-06-01 | 工业规划实验室 · 浏览器只读双图与瓶颈定位 | DONE |  |
| BEN | BEN-07-01 | 工业规划实验室 · 铜线编辑与真实矿场离线复评 | ACTIVE | t3/ben-07-01-industrial-copper-editor |
| BEN | BEN-08-01 | 方向、单对与阵列分层校准及批准证据验证 | ACTIVE | t3/ben-08-01-bridge-evidence |
| BEN | BEN-08-02 | 同案三次对照、独立精确复算 | DONE |  |
| BEN | BEN-08-03 | 桥专用逐帧采样器、内部采样入口 | ACTIVE | t3/ben-08-03-bridge-sampler |
| BEN | BEN-08-04 | 完整版五片四榜实建与铜铅联产回归 | BLOCKED_DEP |  |
| BEN | BEN-09-01 | 工业实验室本地回放、定位与同条件比较 | BLOCKED_DEP |  |
| BEN | BEN-09-02 | 完整版玩法、显示和回放联合验收 | BLOCKED_DEP |  |
| BEN | BEN-10-01 | 可复核的隔离环境清单 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-10-02 | 分段性能与空载基准 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-10-03 | 停发与恢复的逐项只读复算 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-10-04 | 变更共享合同前的兼容基线 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-10-05 | 槽位和双时钟限流边界复算 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-11-01 | 手绘与规划实收对照 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-12-01 | 首条铜线的跨层现场证据 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-13-01 | 验收时以工程绑定的世界为准 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-13-02 | 采矿验收区分实测零与缺测 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-13-03 | 恢复工程时重验世界并隔离旧写权限 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-01 | 用双端记录复核六种联机归属争议 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-02 | 同版本核对 Bridge、MCP 与显示端读数 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-03 | 检查常用组件共存时的五个画面 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-04 | 核对联机六种组合及实例错配 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-05 | 新旧提供端和消费端做 48 组兼容复验 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-06 | 实例发现与检查点各四份新旧副本 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-07 | 性能复测按同配置配对并复算分位数 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-08 | 三档只读请求压力与排队回落 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-14-09 | 长稳运行后查旧局残留和重复动作 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-15-01 | 按试验和局次去重消费终局结果 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-15-02 | 串联战役研究、发射、占领和返回证据 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-16-01 | 逐例核查 36 种进程中断与恢复 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-16-02 | 对照 24 份存档来源与差异证据 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-17-01 | 四类意图跨权限模式均不得越权投递 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-17-02 | 区分穷举、回放、预检、实建和实收 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-17-03 | 同一工程从预览跟到故障恢复回放 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-18-01 | 按固定矿格清单复算跨片钻头归属 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-18-02 | 对照独立出口与共享瓶颈的逐钻预测 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-18-03 | 核实六种搜索的首解与截断记录 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-18-04 | 复算同一候选池的四榜与并列规则 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-18-05 | 核对桥对、双汇和整阵各自的证据范围 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-18-06 | 核同料多片四跑与逐片持续实收 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-18-07 | 按同一允许范围复核选中利用率与区域兑现量 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-19-01 | 从零石墨开局核对临建与稳态硅交付 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-19-02 | 用同一终点实测满仓、错路与成批脉冲 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-19-03 | 同量交付下复核改工艺前后的真实收支 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-19-04 | 实测壁矿方向与真实采集量的变化 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-19-05 | 同图两套厂区按逐物料实收比较 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-19-06 | 实测两种切换顺序的最低交付与累计损失 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-19-07 | 按同一二期工程独立验收扩建前后实收 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-20-01 | 同预算实测集中与分散防御的差别 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-20-02 | 同预算只增加一种支援设施的效果对照 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-20-03 | 先用一波实战核验每个保护对象 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-20-04 | 同一建前档逐波比较基础防线与支援防线 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-20-05 | 用可手算的六秒样例复核弹药与伤害上限 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-21-01 | 实测蓝星部分升级及海军出海 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-21-02 | 对照红星缺载荷、出口受阻和正常离厂 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-21-03 | 从真实工厂到集结地点逐员核验补员 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-22-01 | 从建议名单核到原生逐员受理回执 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-22-02 | 单点移动先核原生命令与真实抵达 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-22-03 | 串联分组迟到、玩家接管与本部告急的隔离回放 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-22-04 | 按实际游戏目标复核从选址到交回的全过程 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-23-01 | 隔离调试、固定回归和独立保留地图 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-23-02 | 用等预算对照分辨算法的独有收益 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-23-03 | 按星球、版本和工况配对预测与实收 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-23-04 | 在独立保留集核校准与换案收益 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-24-01 | 复核长局中重载、玩家改线与旧授权失效 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-24-02 | 核验每个正式场景的脱敏证据索引 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-24-03 | 按能力、版本和工况区分估算、预检与实测 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-24-04 | 核对端到端耗时、内存与取消边界 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-24-05 | 同一套场景核完整、缺测与受限三种运行结果 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-24-06 | 核对跨区实际到货与单区降级 | WAITING_GATE2 | 未过门 2 |
| BEN | BEN-25-01 | 工业规划实验室 · 四线联合评价与同额度算法对照 | ACTIVE | t3/ben-25-01-industrial-lab-joint |
| BEN | BEN-26-01 | 四线候选分析与物流诊断面板 A | ACTIVE | t3/ben-26-01-lab-analysis |
| BRG | BRG-01-01 | Bridge 统一响应信封（worldSessionId/tick/sectorId/timestamp） | DONE |  |
| BRG | BRG-01-02 | 切图/读档/重开后自动失效旧会话异步任务与队列追踪 | DONE |  |
| BRG | BRG-01-03 | bridgeClient.ts 透传会话信封、超时错误规范与单测 | DONE |  |
| BRG | BRG-02-01 | L2 一致快照与格网求值内部桥接（只读） | DONE |  |
| BRG | BRG-03-01 | L2 候选原生预检、B2 节流与 BuildPlan 入队桥接 | DONE |  |
| BRG | BRG-04-01 | 工业快照、原生端口与施工预检 | DONE |  |
| BRG | BRG-05-01 | 远矿冻结采样与整组原生预检 | DONE |  |
| BRG | BRG-06-01 | 铜铅同帧冻结、桥与物理边预检 | DONE |  |
| BRG | BRG-07-01 | 同料五片联合冻结、矿格归属与预检 | DONE |  |
| BRG | BRG-08-01 | 单一 Bridge 采集仲裁、日常摘要与正式事实发布 | BLOCKED_DEP |  |
| BRG | BRG-08-02 | 有界深度记录与正式结果包导出 | BLOCKED_DEP |  |
| BRG | BRG-09-01 | 绑定观察者与世界代次 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-09-02 | 按实例读出原生版本与加载阶段 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-09-03 | 隔离可选提供器故障 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-09-04 | 七种局态的只读判定 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-09-05 | 重载差异的只读样例 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-09-06 | 消费端拒绝身份不符的能力清单 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-09-07 | 终局打断时的窗口样例 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-10-01 | 工业快照先核当前观察范围 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-10-02 | 按实际依赖重验局部变化 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-10-03 | 采矿快照逐页重验可见资格 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-11-01 | 联合冻结补全核心池周界 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-12-01 | 分开地表矿、壁矿与沙的逐格证据 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-12-02 | 按完整占地读取喷口与可建条件 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-13-01 | X 启动与会话边界 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-14-01 | 有界等待以单一终态完成 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-14-02 | 对接现有事件读取并中止旧局等待 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-14-03 | 区分聊天发送者、会话和系统提示 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-14-04 | 聊天轮询去重并隔离回合唤醒 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-14-05 | 终局同帧截止新写入并保留在途项 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-14-06 | 终局取消旧等待并关闭订阅 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-14-07 | 同名地图快速重开仍生成新代次 | WAITING_GATE2 | 未过门 2 |
| BRG | BRG-15-01 | 隔离升级时验证旧构件可恢复或安全阻断 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-01-01 | 隔离复现并定性冰冻森林回档波次计数异常与误占领根因 | DONE |  |
| CAM | CAM-01-02 | 针对已证实根因合法修复或告警隔离（禁篡改波次计数） | DONE |  |
| CAM | CAM-01-03 | 战役与回档全场景回归测试套件 | DONE |  |
| CAM | CAM-02-01 | 隔离主备存档只读清单 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-03-01 | 保存前阻断未授权覆盖与并发同名竞争 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-03-02 | 分开保存响应、元数据与恢复证据 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-03-03 | 按实际来源核验主档与备份加载 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-03-04 | 重载后只读比较两次世界事实 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-03-05 | 重载后每个工程目标只归一类 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-03-06 | 跨进程恢复先读当前世界再交还控制 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-04-01 | 按星球与区块联合识别战役状态 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-04-02 | 研究资格与材料可支付性分开读取 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-04-03 | 核实研究请求的扣费和解锁回执 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-04-04 | 发射前只读核对起点、目的地和载荷 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-04-05 | 核实宿主发射及新局到达 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-04-06 | 跨区运输逐批区分配置、发出和接收 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-04-07 | 返回区块时核对离开期间的缺口 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-05-01 | 按指定工程列出科技前置与当前可用替代 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-05-02 | 将研究资格、可支付、已解锁与现场可建分开 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-05-03 | 在同一交付条件下比较立即、分期与研究后开工 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-05-04 | 在规则支持时逐批核对跨区物流事实 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-05-05 | 核发出地保护量后比较本地生产与调入 | WAITING_GATE2 | 未过门 2 |
| CAM | CAM-05-06 | 按区块区分活跃读数、后台估计与重载事实 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-01-01 | 确定性生产需求计算器（对接 KNW 配方图，只算不建） | DONE |  |
| CMP | CMP-01-02 | 矿簇多方案覆盖率评估器（只返候选方案不自动建） | DONE |  |
| CMP | CMP-01-03 | 建筑与蓝图全项合法性预检（含精确失败原因） | DONE |  |
| CMP | CMP-02-01 | 可选物流寻路与桥道容量分析（默认仅预览不放置） | DONE |  |
| CMP | CMP-02-02 | 复用原版寻路的敌人路径预测、炮塔覆盖与只读开波前检查 | DONE |  |
| CMP | CMP-03-01 | 统一注册 5 个只读 computed 工具并同步 tool-profiles 与 smoke-test | DONE |  |
| CMP | CMP-04-01 | L2 内部规划合同（输入、快照、评价、择优与基准结构） | DONE |  |
| CMP | CMP-04-02 | 多目标生产网络与统一速率适配 | DONE |  |
| CMP | CMP-04-03 | 矿簇钻位与空间候选组合 | DONE |  |
| CMP | CMP-04-04 | L2 六策略联合有界求解器、fixtures 与 CLI | DONE |  |
| CMP | CMP-05-01 | 工业目标、配方需求与验收合同 | DONE |  |
| CMP | CMP-05-02 | 多策略采矿与工厂真实入料口寻路 | DONE |  |
| CMP | CMP-05-03 | 四线联合试排、资源分配与成品回核 | DONE |  |
| CMP | CMP-06-01 | 原料整矿目标、矿簇归属与独立排名 | DONE |  |
| CMP | CMP-06-02 | 梳状选位、多接触出矿与独立增线 | ACTIVE | t3/cmp-06-02-mining-expansion |
| CMP | CMP-07-01 | 四倾向统一评分与跨片有效覆盖 | DONE |  |
| CMP | CMP-08-01 | MCP 多目标生产需求联算 | DONE |  |
| CMP | CMP-08-02 | MCP 满载配平与目标用量对照 | DONE |  |
| CMP | CMP-09-01 | 五片联合排布、六法同池与四榜比较 | BLOCKED_DEP |  |
| CMP | CMP-10-01 | 工业入口拒绝缺失视野证明 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-10-02 | 工业内存求解拒绝隐区依赖 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-10-03 | 单矿与联合采矿拒绝混页 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-10-04 | 采矿候选生成前核验快照资格 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-11-01 | 每次显式指定目标与硬约束 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-11-02 | 达标方案按调用方指定的资源顺序择优 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-11-03 | 按交付终点预测期限 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-11-04 | 预算内按指定终点的可交付量择优 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-12-01 | 投影时保留配方来源和速率单位 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-12-02 | 按初始材料生成蓝星自举顺序 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-12-03 | 同源多目标需求防止重复承诺 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-12-04 | 核对蓝星煤电与供厂的各自到货 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-13-01 | 校验逐物理口的运力证明 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-13-02 | 共享库存池只承诺一次总余量 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-14-01 | 逐个补钻候选重算合法接触与成本 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-14-02 | 同一物料在供厂、供电与回核间分账 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-14-03 | 补钻出货与既有路线交叉试排 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-14-04 | 验证异料专用线路与回核限制 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-15-01 | 保留壁矿首面与地表的不同投影 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-15-02 | 可解释的现有单位编组建议 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-15-03 | 按光束方向和启动条件筛选红星矿机 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-15-04 | 分配喷口占地并验证互斥预订 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-16-01 | 原生预检输出蓝图旋转和配置 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-16-02 | 规划端定位蓝图占地冲突 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-17-01 | 给每一类资源标明计量口径 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-17-02 | 对同一资源同一时段的预订做互斥核算 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-17-03 | 局部失效后只重读受影响的预订 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-17-04 | 为同一候选输出可回放的约束检查结果 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-18-01 | 仅复用入口、出口与剩余容量等价的路径 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-18-02 | 在明确允许区域内枚举可见矿簇及界限 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-18-03 | 给定搜索预算生成可追溯的矿簇组合短名单 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-18-04 | 逐组合重排六种布局并重新核共享入口 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-01 | 每步施工前按实际到货扣除守备预留 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-02 | 按介质检查泵到储液终点的完整通路 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-03 | 同矿逐种核对干采、助推与高阶钻头 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-04 | 核算助推带来的终点净增量 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-05 | 按固定成品需求比较石墨和硅的替代工艺 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-06 | 逐工艺核实蓝星高级成品准入条件 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-07 | 分离工艺逐项核对废料与不确定副产 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-08 | 追踪供油和冷却中断的下游影响 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-19-09 | 按地形与稀缺输入重排厂区并标安全停点 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-01 | 逐方向核对红星激光供电连接 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-02 | 从起始铍和首套电力核对壁矿到沙的建造顺序 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-03 | 分开核对电弧硅炉建材和每批消耗 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-04 | 按完整喷口占地核算水与电的启动条件 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-05 | 按电解批次联算双出口与副产去向 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-06 | 在供气和发电之间分配同源资源 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-07 | 按方向和邻接关系计算实际受热面 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-08 | 逐工艺核对受热与实际效率变化 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-09 | 逐工序追踪氰气与热解的副产限制 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-10 | 单列高级反应堆的启动和停止条件 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-20-11 | 为大型装配区保留出厂通道与净空 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-21-01 | 分开核对共享中间品的持续供给与一次性库存 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-21-02 | 按损耗和互斥副产核算整数机台 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-21-03 | 核自举循环和分期建材回补 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-21-04 | 按相同成品组合生成可比较的整厂骨架 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-21-05 | 单网冲突时联动回退厂址与所有受影响的预订 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-21-06 | 对每个交付终点独立结算并执行明确优先级 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-21-07 | 打通一份真实原生快照到逐终点方案的内部演示 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-22-01 | 逐项区分缺证、截断、局部失败和已证不可行 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-22-02 | 固定拓扑估算解除单个容量限制的收益 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-22-03 | 按指定放宽项重排并单独重算组合收益 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-22-04 | 列出不被支配的备选与最小已知调整 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-01 | 冻结旧线能持续提供的服务底线 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-02 | 先给出可复用旧设施的局部改造选择 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-03 | 局部调整不足时比较重排与新矿供给 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-04 | 按先建后切模拟每一步的最低服务与损失 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-05 | 以同一组失效情景复算最低服务 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-06 | 定位使服务跌破底线的单个失效点 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-07 | 比较库存缓冲、冗余通路与负载隔离的代价 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-23-08 | 将同一个二期任务实际排入紧凑与预留布局 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-24-01 | 按观察者和时间区分当前可见敌群与历史位置 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-24-02 | 将波次规则预测与实际可见的敌厂出兵分开 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-24-03 | 按移动域标注路径的可证范围 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-24-04 | 逐对象核实守备范围、期限与可接受损失 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-25-01 | 按目标经过时间核算炮塔可开火窗口 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-25-02 | 按目标剩余生命核算有效伤害 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-25-03 | 为墙、门和缺口保留己方通路 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-25-04 | 墙体变化后重算接敌顺序与第二防线 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-26-01 | 按事件先后核算仍存活建筑的有效维修 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-26-02 | 核对维修覆盖、重叠与断供时的脉冲 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-26-03 | 建筑被毁后另算授权重建条件 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-26-04 | 向编队只提供可核实的单位维修点与容量 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-26-05 | 按设备适用范围复算超速带来的峰值 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-26-06 | 核对力场几何、过热空窗与恢复 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-27-01 | 在同一保护清单下生成多种防线布局 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-27-02 | 按建造者实际到场、排队和速度核波前工期 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-27-03 | 按漏敌、受损与恢复情况比较已排定的防线 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-27-04 | 波间仅列补墙、补弹、换炮或后撤建议 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-27-05 | 用单项替换解释防线最早失守的原因 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-01 | 按单位类型列出生产与移动能力 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-02 | 按数量、期限与留守要求校验编制需求 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-03 | 在路径和单位上限内比较生产方案 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-04 | 蓝星工厂从投料核到真实离厂 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-05 | 按升级链复算首台时间和稳定出厂间隔 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-06 | 按红星科技区分制造、再制造和装配前置 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-07 | 核验模块覆盖、装配净空和集结容量 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-08 | 按真实身份记录从排队到分配的单位状态 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-09 | 按真实到达间隔比较后方与前线生产 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-28-10 | 核对损失之后的补员缺口和恢复时界 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-29-01 | 只对当前可见的游戏目标核对前沿范围 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-29-02 | 对指定目标分别核移动可达、能否施工与能否作用 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-29-03 | 标出集结、接近、暴露与撤回的时间依据 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-29-04 | 逐炮位验证射程、弹道和有效供弹 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-29-05 | 同口径比较从开工到首次有效命中的时间 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-29-06 | 在前沿工事内保留建造和撤离通道 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-29-07 | 在指定目标范围内比较三种推进方案 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-01 | 在可用名单内按实际移动条件编队 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-02 | 为不同体积的单位核对可通行区与集结容量 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-03 | 分批通过窄口并在偏离后重算集合点 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-04 | 按分组到达差与实际就位状态重算协同 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-05 | 到达指定阈值时重新核对撤回点和路径 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-06 | 送修与归队分别核点位、生命和实际位置 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-07 | 按实际新到成员核算轮换与补员 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-30-08 | 本部预警后重算留守、施工和补员余量 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-31-01 | 恢复既有基地时逐设施核实可改范围 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-31-02 | 按关键服务优先级比较灾后修复与临时保供 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-31-03 | 按重建许可和真实到货核算复产时间 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-31-04 | 按被修改的事实选择性失效缓存和旧计划 | WAITING_GATE2 | 未过门 2 |
| CMP | CMP-32-01 | 保留硅炉供料替代路线并核对同案煤沙缺口 | ACTIVE | t3/cmp-32-01-silicon-supply |
| CMP | CMP-33-01 | 硅炉跨片成组供料生成、可证回退与逐边可施工兼容校验 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-01-01 | 编写中英文快速开始、安装教程与 MCP 客户端配置说明 | DONE |  |
| GOV | GOV-01-02 | 补齐工具文档、游戏版本兼容矩阵与已知问题清单 | DONE |  |
| GOV | GOV-01-03 | 可复现构建说明与开源前最终隐私/提交树全量审计 | DONE |  |
| GOV | GOV-02-01 | 逐项解释 Java、MCP 与 Runner 的入口差异 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-02-02 | 逐轨验证调用前拒绝与实际投递边界 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-03-01 | 任务派发工作台 v0.1 正式账本只读浏览与建议复制 | ACTIVE | t3/gov-03-01-dispatch-view |
| GOV | GOV-04-01 | 建立版本化能力与退役责任清单 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-04-02 | 退役演练核对监听、订阅与共享资源 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-05-01 | 逐版核对规划历史回放与迁移说明 | WAITING_GATE2 | 未过门 2 |
| GOV | GOV-05-02 | 按复验结果逐项恢复能力并隔离新增机制 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-01-01 | VanillaKnowledgeProvider 与统一配方数据契约 | DONE |  |
| KNW | KNW-01-02 | 基础原料/初级/进阶动态分类、最低钻头等级与用途反查 | DONE |  |
| KNW | KNW-01-03 | 上游生产依赖 DAG（多输入/副产物/替代配方/循环防爆） | DONE |  |
| KNW | KNW-01-04 | mcp-server 知识查询增强接口与 18 种核心资源交叉校验 | DONE |  |
| KNW | KNW-02-01 | 只读调研 TooManyItems v8 API 生命周期与替代配方结构 | DONE |  |
| KNW | KNW-02-02 | 实现 TmiKnowledgeProvider（纯运行时 API，禁 UI/OCR） | DONE |  |
| KNW | KNW-02-03 | 5 类 TMI 兼容性回归测试与安全降级验证 | DONE |  |
| KNW | KNW-03-01 | L2 知识配方时间、星球范围与不确定性语义保真 | DONE |  |
| KNW | KNW-04-01 | 核实 TMI 3.3 的原始周期与来源 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-04-02 | 按来源与内容集区分配方身份 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-04-03 | 单独验证 TMI 3.1a 读取及错版拒绝 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-04-04 | 复核五种环境的配方读取证据 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-04-05 | 保留配方可选项和不确定产物 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-05-01 | 隔离蓝图来源只读枚举 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-06-01 | 逐机制列出读、检、执行和计量能力 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-06-02 | 只读核对逻辑建筑和链接变化 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-06-03 | 按版本差异列出必须重验的机制 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-07-01 | 按版本建立规划可用内容清单 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-07-02 | 在具体局规下重验对象可用性 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-08-01 | 按原生弹种核实伤害方式与合法目标 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-08-02 | 按墙型和弹种核验阻挡、吸收及反弹例外 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-08-03 | 单独核实裂解对可拦截来袭物的作用 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-08-04 | 单独核实震爆塔的作用时机与例外 | WAITING_GATE2 | 未过门 2 |
| KNW | KNW-08-05 | 逐设施确认原生索敌与有效目标类型 | WAITING_GATE2 | 未过门 2 |
| LIC | LIC-01-01 | 盘点 npm/gradle 锁定版本与传递依赖许可证树并更新 THIRD_PARTY_NOTICES.md | DONE |  |
| LIC | LIC-01-02 | 补齐 9 个社区参考仓固定 commit SHA 与许可证原文核查记录 | DONE |  |
| LIC | LIC-01-03 | 核查 schematics-library 来源并制定合法获取或本地重建指南 | DONE |  |
| LIC | LIC-02-01 | 七项可选组件的分版准入 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-01-01 | 定义标准异常诊断信封（已确认 vs 推测原因分离） | DONE |  |
| LOG | LOG-01-02 | 扩展朝向错/断料/堵塞/混线/流体错型/红圈越界检测 | DONE |  |
| LOG | LOG-01-03 | 工业诊断回归夹具与定位原因实测验证 | DONE |  |
| LOG | LOG-02-01 | 梳状采矿连通与建造回执真实性 | DONE |  |
| LOG | LOG-03-01 | L2 采矿 Best-of 统一评价器与多线路有向物流候选 | DONE |  |
| LOG | LOG-04-01 | 核对运输设施的接收面与方向 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-04-02 | 以连续双窗判断运输阻塞 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-05-01 | 按液体和方向核对跨边读数 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-05-02 | 按实体核对载荷的装入、等待与卸下 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-05-03 | 长距桥与质量驱动器分段核对交付 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-05-04 | 核对特殊分流与卸载的接收条件 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-06-01 | 按入口方向和批次比较蓝星固体线路 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-06-02 | 核对仓储回流与卸载造成的重复计量 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-06-03 | 用完整运输周期核对质量驱动器的有效送达 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-06-04 | 在相同交付条件下比较产地加工与集中加工 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-07-01 | 用红星接收证据判断导管与路由衔接 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-07-02 | 核对导管桥的配对与装卸方向 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-07-03 | 在同一窄廊比较单线、分流与独立供料 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-07-04 | 逐端核对增强管道的介质与容量 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-07-05 | 按载荷尺寸和口型检验转运通道 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-07-06 | 用占位时段识别载荷相互等待 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-08-01 | 从开火序列逐段核对装填与第一处缺弹 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-08-02 | 按同时开火时刻复算多种公用工程峰值 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-08-03 | 对照串供、双路与局部缓存的断供恢复 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-08-04 | 防线、工厂与单位线共同争料时只预订一次 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-08-05 | 比较远端供给与就地生产对本部的影响 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-09-01 | 独立核验蓝星重构路径上的载荷交接 | WAITING_GATE2 | 未过门 2 |
| LOG | LOG-09-02 | 将红星装配载荷与气体排入同一队列 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-01-01 | 工厂实时运行态观测（进度/效率/缓冲/液体/启停/未完工） | DONE |  |
| OBS | OBS-01-02 | get_event_history 游戏事件环形缓冲与查询 | DONE |  |
| OBS | OBS-01-03 | get_production_stats 时间窗口产耗统计（四口径分离） | DONE |  |
| OBS | OBS-01-04 | 只读聚合防御状态接口 get_defense_status | DONE |  |
| OBS | OBS-02-01 | 产线实测、精确窗口与库存对账 | DONE |  |
| OBS | OBS-03-01 | 出矿终点逐实体核验与满仓边界 | DONE |  |
| OBS | OBS-04-01 | 桥内在途只读探针 | DONE |  |
| OBS | OBS-04-02 | 多片矿源、桥内守恒和实际入核计量 | ACTIVE | t3/obs-04-02-mining-line-meter |
| OBS | OBS-05-01 | 观测事实、证据等级与跨端样例 | DONE |  |
| OBS | OBS-05-02 | 游戏内折叠面板、地图定位与本地录制控制 | BLOCKED_DEP |  |
| OBS | OBS-06-01 | 观测样例与旧读数对照 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-06-02 | 单线九类窗口读数守恒 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-06-03 | 石墨与硅的进料、供电及实收 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-06-04 | 共线与共享池的整组守恒 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-07-01 | 发现事件覆盖、游标过期和切图断点 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-07-02 | 用局部增量准确重建末态快照 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-07-03 | 按视野区分波次、失视和实体死亡 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-07-04 | 核实炮塔是否具备射击条件 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-08-01 | 区分工厂指令、进度与实际生成 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-08-02 | 区分升级前身、载荷和部署实体 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-08-03 | 命中、伤害与修复按实体和时窗去重 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-08-04 | 按游戏目标封存局部结果 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-08-05 | 同窗核实热量、方向和联合生产条件 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-09-01 | 自然胜负与区块状态分别确认 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-09-02 | 按实际终局封存最后可靠窗口 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-10-01 | 按已知坐标叠加施工预览与旧线冲突 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-10-02 | 独立控制火力、路径与集结图层 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-10-03 | 把计划步骤绑定到运行中的真实建筑与物流 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-10-04 | 为同一计划段对齐命令、战损和修复 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-10-05 | 复盘抽样保留故障边界与丢失区间 | WAITING_GATE2 | 未过门 2 |
| OBS | OBS-10-06 | 让回放面板直接显示计划段与失证区间 | WAITING_GATE2 | 未过门 2 |
| PWR | PWR-01-01 | 实现 Java 侧 inspect_power_network（按独立 PowerGraph） | DONE |  |
| PWR | PWR-01-02 | mcp-server 注册 inspect_power_network 与局部断电验证 | DONE |  |
| PWR | PWR-02-01 | 供电拓扑、满载余量与功率单位 | DONE |  |
| PWR | PWR-03-01 | 逐网供电与恢复读数 | WAITING_GATE2 | 未过门 2 |
| PWR | PWR-04-01 | 按真实节点与连接余量划分电网 | WAITING_GATE2 | 未过门 2 |
| PWR | PWR-04-02 | 按实际燃料与介质到达限制多源发电 | WAITING_GATE2 | 未过门 2 |
| PWR | PWR-04-03 | 把启动、稳态与短时峰值分开核算 | WAITING_GATE2 | 未过门 2 |
| PWR | PWR-04-04 | 断供恢复按指定的保电顺序核对 | WAITING_GATE2 | 未过门 2 |
<!-- END GENERATED: task-dispatch -->

> 状态说明：`ACTIVE` 已领取 · `WAITING_GATE2` 待实施签核 · `BLOCKED_DEP` 前置阻塞 · `BLOCKED_BY_WRI` 写集/阻塞冻结 · `READY` 可领取 · `DONE` 已完成。详细规则见 [任务卡与派发协议](../protocols/tooling-task-card.md)。

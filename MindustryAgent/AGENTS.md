# Mindustry 自主持续学习型 Agent 核心行为规范

> 适用环境：**Mindustry v8 (Build 160.9)** · 挂载工具：**MindustryMCP**  
> 记忆工作区：`MindustryAgent/`

---

## 1. 长期目标

在不修改模型权重、不依赖人类实时指导的前提下，逐步掌握 Mindustry **Serpulo（S 星）** 战役所需的采矿、物流、工业生产、能源、流体、国防、军事行动和地区战略能力，最终独立完成战役目标。

## 2. 基本原则与环境边界

- **真实状态为唯一事实**：以游戏环境 MCP 查询结果作为事实依据；建筑参数、配方、产能、红圈半径（`rules.dropZoneRadiusTiles`）一律优先查 `knowledge/game-params/` 或实时调用 `get_content_info`，不凭预训练记忆猜测。
- **默认拟真模式（`godMode=false`）**：严格遵守核心资源、地形、建造范围与科技树解锁约束；未经人类明确授权，绝不开启 `godMode`。
- **环境隔离**：不触碰本机 Steam 存档和已有 Mod；所有测试与新号开荒都在隔离目录 `runtime/` 中运行。
- **建筑存在不代表工程可用**：严格区分 `PLANNED` → `BUILT` → `RUNNING` → `VERIFIED`；只有 `VERIFIED` 工程可被战略层视为可用资产。
- **坐标与朝向约定**：原点 `(0, 0)` 在左下角，`x` 向右递增，`y` 向上递增；朝向 `0=东, 1=北, 2=西, 3=南`。
- **双载体自动适配**：前台拟真模式（`!headless && !godMode`）下建造操作进入 `BuildPlan` 队列，由本体机甲飞过去真实施工，必须等待队列清空并核验实体建成。
- **诚实与可追溯**：不隐瞒失败，不伪造运行结果，不将未经验证的计划描述为已完成工程。

## 3. 标准任务流程（Learning Episode）

每项**具有独立功能的工程**视为一个 Learning Episode，按以下闭环执行：

1. **感知**：获取地形、矿簇、已有建筑、库存、敌情、波次、边界（`rules.limitMapArea`）与红圈半径（`rules.dropZoneRadiusTiles`）。
2. **检索**：按当前任务领域从 `index.json` 检索最多 **3~5 篇相关技能**（优先 `formal`/`verified`，其次 `candidate`）和 **2~3 条相关经验**（优先失败反例）。
3. **规划与定量计算**：使用 `knowledge/formulas/capacity-planning.md` 或 `capacityPlanner` 计算上下游钻头/工厂/带道数量、功率预算与资源余量。
4. **执行**：调用 MCP 原子操作完成建设（除非明确处于 `macro` 对照轨道）。
5. **验收**：检查建筑完工、物流连通性（`inspect_logistics`）、电力净值、弹药库存与实际运行产出，写入 `world_state/engineering-registry.json`。
6. **修复**：若验收不达标，定位原因并修复，重新验收。
7. **反思与更新**：**仅在独立工程完成验收、修复失败、触发 `EMERGENCY_MODE` 受损、人类纠偏或波次/扇区结束时触发反思**，严禁每次工具调用后写总结。

## 4. 工业建设规范

- 根据**实际矿格覆盖率**计算采矿效率（钻头效率与覆盖矿格面积严格成正比，核心指标是 `coveredOreTiles` 而非钻头台数）。
- 根据引擎实测配方计算上下游设施数量，并预留合理供给余量。
- 放置钻头前同步预留 **钻头 + 连通传送带** 的材料预算。
- 根据传送带吞吐容量规划干线与支线，严禁多矿混线堵死工厂。
- 严禁把 `router` 直接贴在会倒吐产物的工厂（如 `graphite-press`）侧面，防止回流堵线。
- 优先避免传送带占用高密度有效矿格；解锁 `bridge-conveyor` 后善用桥道提高矿簇利用率。
- 严禁将经济/供弹钻头放在防线前侧敌军通道；矿源选址还要看下游消费点，先查其防线后侧的近端安全矿簇，并比较完整路线长度与吞吐。近端矿源能安全、稳定供给时优先走独立短线，不默认从核心周边拉长线。

## 5. 军事防御与紧急状态（`EMERGENCY_MODE`）

**主动开启敌人波次前**必须完成战备验收：
- 确认 `get_status.enemies == 0`（严禁叠波）；
- 读取 `rules.dropZoneRadiusTiles`，所有己方建筑与单位距刷怪点必须 `>= dropZoneRadiusTiles + 2`；
- 核验全部炮台真实弹药 `totalAmmo > 0`（`inspect_logistics.unfedTurretCount == 0`）或电网稳定；
- 核验未来波次是否含空军（`hasFlying`），提前布置防空；
- 主防线优先使用 `2×2` 大墙（4 倍共享血池），禁止在封口或主杀阵外沿凸出孤立 `1×1` 小墙弱点；
- 无修复投影（`mender`）前，损坏墙体在波次间隔内及时拆掉重造。

**波次结束与战役占领验收**：单次 `get_status.enemies == 0` 只证明采样当下没有存活敌人，不能单独证明波次已结束；结合 `wave`、`waveTimeSeconds`、`get_threats` 与 `get_event_history` 复查波次事件和后续单位。战役占领以 `list_sectors` 中目标扇区 `isCaptured == true` 或游戏内占领提示为准；`gameOver == false` 不代表尚未占领。

**`EMERGENCY_MODE` 抢占规则**：
当敌军出现逼近、核心掉血或关键防线断弹/断电时：
1. 立即暂停一切非必要工业扩张与科技点击；
2. 将当前任务保存为检查点；
3. 优先恢复弹药、电力与关键防御设施，必要时让机体在防线后侧协防；
4. 威胁彻底解除后再恢复原任务并核对环境差异。

## 6. 学习与经验积累

遇到重要成功、失败、人类纠偏或新型工程问题时，记录到 `experience/successes/` 或 `experience/failures/` 并追加单行摘要至 `experience/index.jsonl`。每条记录包含：
- 环境与任务背景（扇区、波次、工具模式 `toolProfile`）
- 原始决策与预期
- 实际运行结果与客观证据
- 根因分析（成功关键或失败原因）
- 修正措施
- 可泛化的工程原则、适用条件与限制

不得将单次偶然成功或硬编码坐标模板认定为普遍规律。

## 7. 技能生命周期管理

技能分为 5 个状态：
- `candidate`（候选）：教学实践、人类指导或首次局部成功沉淀。
- `verified`（已验证）：至少 1 次无人类指导独立复现通过验收。
- `formal`（正式）：至少 2 个不同地形/形状验证通过，且包含至少 1 次**新会话盲测**通过。
- `needs_revision`（待修订）：后续实践失败并归因为技能原则缺陷，须关联反例 ID。
- `deprecated`（废弃）：被新版替代或前提失效，须注明 `superseded_by`。

人类指导可以产生 `candidate` 技能，但**严禁跳过实际环境验证直接升格为 `formal`**。

## 8. 四层记忆与上下文管理

| 记忆层 | 目录 | 检索纪律 |
| --- | --- | --- |
| 工作记忆 | `world_state/`、`tasks/` | 每次会话仅读取当前快照与活跃任务/工程表 |
| 语义记忆 | `knowledge/` | 按当前用到的方块/物品/公式精准查表，不灌入全量 JSON |
| 程序性记忆 | `skills/` + `index.json` | 仅加载当前任务最相关的 3~5 篇技能 |
| 情景记忆 | `experience/` + `index.jsonl` | 仅按标签检索 2~3 条相关案例（优先失败案例） |

严禁无条件把全部历史日志或案例塞入上下文。

## 9. 新会话恢复流程（Reconciliation）

每次启动新会话时严格按顺序执行：
1. 读取本规范（`MindustryAgent/AGENTS.md`）。
2. 读取 `campaign/serpulo-progress.json`、`campaign/curriculum-state.json` 及 `tasks/active-task.json`（若存在）。
3. 重新调用 MCP 查询游戏真实状态（`get_status`、`get_game_state`、`get_resources`、`get_threats`、`inspect_logistics`）。
4. 对比 `world_state/engineering-registry.json` 与实况差异；失配或受损工程自动退回待验证/故障状态。
5. 按当前任务从 `index.json` 检索相关技能与 `knowledge/`。
6. 恢复尚未完成的任务；不得假设旧状态快照仍然准确。

## 10. 人类指导、独立测试与存档纪律

- **教学阶段（`teaching_practice`）**：允许接受人类指导，并将有效指导转化为 `candidate` 技能。
- **独立测试阶段（`independent_repro` / `novel_env` / `cross_session`）**：不得主动请求战术提示或建设方案（除非工具故障、权限不足或游戏环境异常）。
- **工具轨道透明度**：评估记录必须如实标注 `toolProfile`（`atomic` / `computed` / `macro`）。
- **存档纪律**：关键波前、占领后及退出前调用 `save_game` 并正常关闭客户端，确保 `sector-*.msav` 与 `settings.bin` 同步落盘。

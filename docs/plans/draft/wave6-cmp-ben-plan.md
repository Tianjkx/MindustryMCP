# Wave 6 实施草案 v2（`CMP-01-03` / `CMP-02-01` / `CMP-02-02` / `BEN-01-05` 独立新模块）

> 类别：计划
> 阶段：草案（v2，已闭环 Act 2 Round 1 全部 2 High + 8 Medium 意见）
> 最后更新：2026-12-28
> 前置确认：4 张卡的全部 DAG 前置均已 `DONE`（`BEN-01-03/04`、`OBS-01-02/04`、`CMP-01-01`、`LOG-01-01/02`、`PWR-01-01/02`）。
> 边界原则：本波**全部为纯新增独立核心模块**（不触碰 `MindustryMcpPlugin.java`、`mcp-server/src/index.ts`、`agent-runner/src/index.ts`、`schemas/tool-profiles.json` 等共享接线文件），确保 4 路完全并行零冲突；统一 MCP 工具注册与 `tool-profiles.json` 同步留待下一简洁接线波次。

---

## 一、`BEN-01-05`：`episodeManager.ts` 与 `skillLifecycle.ts`（反思节流与技能升格门禁）

### ExactWriteSet
- `New`: `agent-runner/src/episodeManager.ts`
- `New`: `agent-runner/src/skillLifecycle.ts`
- `New`: `agent-runner/tests/episodeAndSkill.test.mjs`

### 核心契约（零入口副作用，ESM `.js` 导入后缀，可被 `node --test` 导入 `../dist/*.js`）
- **`episodeManager.ts`**：
  - 遵循 `MindustryAgent/AGENTS.md`：Episode 仅在**客观验收、失败、紧急事件、人类纠偏、波次/扇区结束** 5 类触发原因下记录反思，普通步进一律节流拒绝；支持每局/每类冷却间隔或最大反思数上限；
  - 记录结构包含 `schemaVersion`、`episodeId`、`worldSessionId`、`toolProfile`（`atomic`/`computed`/`macro`）、`trigger`、`summary`、`linkedGoalId`、`createdAt`，支持原子快照序列化与校验。
- **`skillLifecycle.ts`（严格对齐 `MindustryAgent/AGENTS.md` 第 7 节）**：
  - **5 个标准状态**：`candidate`（候选）、`verified`（已验证）、`formal`（正式）、`needs_revision`（待修订，须关联 `counterexampleId`）、`deprecated`（废弃，须注明 `supersededBy`）。
  - **严格升格门禁**：
    - `candidate` → `verified`：**至少 1 次**无人类指导、同一 `toolProfile`、客观 `ACCEPTED` 的独立复现证据（`source="independent_repro"`，且 `godMode !== true`）；
    - `verified` → `formal`：**至少 2 个**不同地形/形状（不同 `mapKey` / `topologyKey`）的同一 `toolProfile` 验证通过证据，且**至少包含 1 次新会话盲测**（`source="cross_session"`，不同 `worldSessionId` / `sessionId`，且 `godMode !== true`）；
    - 严禁跨 `toolProfile` 混算证据、严禁人类指导直接跳过验证升格为 `formal`、严禁用 `godMode=true` 证据升格。
  - 支持反序列化校验与合法/非法状态跃迁拒绝（含 `needs_revision` 必须带反例 ID、`deprecated` 必须带 `supersededBy`）。
- **单测（`agent-runner/tests/episodeAndSkill.test.mjs`）**：覆盖 5 类合法触发、普通步进节流拦截、冷却上限、5 状态完整跃迁、`candidate→verified`（1 次独立复现）、`verified→formal`（2 不同地形 + 1 新会话盲测）、跨 `toolProfile` 混算拒绝、缺盲测拒升 `formal`、`godMode=true` 拒绝、`needs_revision`/`deprecated` 必填字段校验与快照往返。
- **验证命令**：`cd agent-runner && npm run build && npm test`（先 build 后 test）。

---

## 二、`CMP-01-03`：建筑与蓝图全项合法性预检（只算不建）

### ExactWriteSet
- `New`: `bridge-mod/src/main/java/mindustrymcp/BlueprintPreflight.java`

### 核心契约（包 `mindustrymcp`，纯只读，严禁修改世界或入队 `BuildPlan`）
- **双输入入口**：
  1. 显式待建项列表（`blockName, x, y, rotation`）；
  2. Base64 蓝图字符串 + 锚点坐标（复用 `Schematics.readBase64`，解码失败返回清晰 `INVALID_SCHEMATIC` 错误结构）。明确约定蓝图锚点与旋转坐标变换：每个 `Schematic.Stile` 的最终中心格为 `(anchorX + tile.x, anchorY + tile.y)`（支持可选蓝图整体旋转 `0..3` 按原版 `Placement` 约定变换相对坐标与子块朝向并明确输出变换后坐标）。
- **占格偏移公式（对齐 `Build.validPlaceIgnoreUnits` 字节码）**：
  - 使用 Java 整数截断偏移：`int offset = -(block.size - 1) / 2;`
  - 闭区间足迹为 `[x + offset, x + offset + block.size - 1] × [y + offset, y + offset + block.size - 1]`（例如 `size=2` → `offset=0`，占 `[x, x+1]`；`size=3` → `offset=-1`，占 `[x-1, x+1]`）。
- **逐项全量检查（绝不遇错跳过剩余项）**：
  - 地图边界检查、方块存在性检查；
  - 科技树解锁检查（遵循当前游戏模式与 `Rules`）；
  - **原版硬校验**：`Rules.isBanned(block)`（禁用方块硬失败）；`Build.validPlace(block, team, x, y, rotation)` 并明确支持 `ignoreUnits` 参数开关（默认 `ignoreUnits=false` 并如实标注结果受当前动态单位占位影响；`ignoreUnits=true` 时调用 `Build.validPlaceIgnoreUnits`）；
  - **刷怪点邻近风险提示（非硬门禁！）**：`Rules.dropZoneRadius`（按 `Vars.tilesize` 换算格单位）在原版 `Build.validPlace` 中**不是**硬性禁建条件，因此仅写入 **`warnings[]`（`DROP_ZONE_RISK`）建议项**，不计入 `failureCodes[]` 或阻断 `placementValid`；
  - **组内占位重叠检查**：使用上述精确闭区间足迹判定任意两项拟建方块相交，报 `INTRA_BLUEPRINT_OVERLAP`。
- **汇总材料校验（对齐 `ConstructBuild` 倍率公式）**：
  - 每种材料按 `Math.round(stack.amount * rules.buildCostMultiplier)`（或 `javap` 核实的 `ConstructBuild` / `Block.requirements` 取整规则）逐项计算单件建造成本；
  - 明确区分：`infiniteResources` 模式（`rules.infiniteResources == true`）下标记 `costCheckSkipped: "infinite_resources"` 且不判缺料；
  - 默认**仅将通过放置合法性校验的项计入 `totalCost`**（另输出 `totalCostIncludingInvalid` 供参考）；
  - 明确区分 **`allPlacementsValid`**（全部单项合法且无组内重叠）、**`materialsSufficient`**（资源充足或无限资源）与 **`allValid = allPlacementsValid && materialsSufficient`**。
- **纯几何无世界依赖入口**：提供按引擎偏移公式计算足迹、组内重叠与倍率成本汇总的纯静态方法。

---

## 三、`CMP-02-01`：可选物流寻路与桥道容量分析（默认仅预览不放置）

### ExactWriteSet
- `New`: `bridge-mod/src/main/java/mindustrymcp/LogisticsRouteAnalyzer.java`

### 核心契约（包 `mindustrymcp`，纯只读，严禁放置或修改世界）
- **双入口**：
  1. 纯网格离线入口（传入宽高、障碍/已占格、可选已有传送带朝向、起终点与速率参数），便于无头 JVM 确定性单测；
  2. 真实世界只读入口（从 `Vars.world` 采样地形、同阵营已有建筑与方块参数）。
- **寻路与桥道预览约束**：
  - A* 搜索（带转向惩罚、防迎面对顶、障碍绕行、最大扩展节点上限保护）；
  - **桥道同轴合法性（对齐 `ItemBridge.positionsValid`）**：仅允许**同一行或同一列**且端点距离 `<= bridge.range` 的桥接跳跃；预览路径输出中**保留桥道起/终点步（`isBridge=true`）并在 `bridgeSpans[]` 中记录跨障起止格与中间跨越格数，不将桥间地下/空中跨度展开成普通传送带占位格**。
  - 返回 `steps[]`、`bridgeSpans[]`、`pathLength`、`turnCount`、`bridgeCount`、`junctionCount`、`truncated`/`reachable` 标记。
- **吞吐量与瓶颈公式（按真实方块类型分流，须 `javap` 复核 `server-release.jar`）**：
  - 普通 `Conveyor`（如 `conveyor`、`titanium-conveyor`、`armored-conveyor`）：读取 **`displayedSpeed`**（严禁把原始 `speed` 当成 `items/sec`！）；若不可用保留 `null` 并标 `basis: "unknown"`；
  - `StackConveyor`（如 `plastanium-conveyor`）：按 **`itemCapacity * speed * 60`**（每 tick 推进换算为每秒批容量，由 `javap` 核实字段）；
  - `ItemBridge`：按 **`60f / transportTime`**（`transportTime` 单位为 tick；`<= 0` 或不可用时保留 `null` 并标 `basis: "unknown"`）；
  - 无法确认的跨 Mod/特殊方块保留 JSON `null` 并注明 `basis: "unknown"`；
  - 汇总整线 `bottleneck`（最低已知 `itemsPerSec` 节点，若存在 `unknown` 节点则同时标注 `hasUnknownSegment: true`）。
  - **显式标记 `dryRun: true, modifiesWorld: false`**。

---

## 四、`CMP-02-02`：复用原版寻路的敌人路径预测、炮塔覆盖与只读开波前检查

### ExactWriteSet
- `New`: `bridge-mod/src/main/java/mindustrymcp/DefenseWavePredictor.java`

### 核心契约（包 `mindustrymcp`，纯只读，明确区分“预测”与“实测”）
- **原版寻路复用与缓存/未就绪保护**：
  - `Vars.pathfinder.getField(waveTeam, costType, Pathfinder.fieldCore)` 的队伍参数**明确绑定波次攻击方（`Vars.state.rules.waveTeam`）**，而非随意由调用方猜填（支持可选显式覆盖参数供多阵营测试，但默认锁定 `rules.waveTeam`）；
  - 注意 `getField` 会触发异步路径场计算与缓存更新：**若当前目标场尚未就绪或 `getTargetTile(cur, field)` 原样返回当前 `tile` 且未抵达核心**，必须立即终止步进并将该路线标记为 `pathStatus: "field_not_ready"`（而非伪报已抵达核心或死循环！）；
  - 设最大步数上限与已访问 `IntSet` 环路保护；覆盖 `costGround` / `costLegs` / `costNaval`；空军波次单独输出 `airStraightLine`（`predictionBasis: "straight-line-air"`）。
- **炮塔覆盖与状态分析（读取 `Building` / `TurretBuild` 实例！）**：
  - 射程优先调用 **`TurretBuild.range()`**（考虑当前弹药加成），而非只读静态 `Turret.range`；
  - 空弹判断区分类型：对 `ItemTurretBuild` 检查 `totalAmmo <= 0` 与 `hasAmmo()`；对 `PowerTurretBuild`（其 `hasAmmo()` 可能恒为 `true`）结合电力网络状态（`power.status` / `PowerNetworkInspector`）共同判定是否可开火，不把无电激光炮误报为就绪！
  - 输出每条路径的 `coverageRatio`、`uncoveredSegments[]` 与每格重叠火力统计（区分对地/对空能力）。
- **只读开波前检查清单（`preWaveCheck`）**：
  - 复用 `PowerNetworkInspector.inspect(defenderTeam, 0)`；
  - 刷怪点来自 `Vars.spawner.getSpawns()`；
  - **波次倒计时与未来波次构成**：明确从 **`Vars.state.wavetime` / `Vars.state.wave`** 与 **`Vars.state.rules.spawns`** 计算（`WaveSpawner` 不提供直接倒计时或未来构成 API），并注明 `predictionBasis: "rules-spawns-projection"` 与当前实测（`snapshot-observation`）严格分离。
- **验证方式**：Gradle `compileJava jar` + `check`（退出码 `0`）+ 临时无头几何/公式校验（完成后清理临时文件）。

---

## 五、写集互斥核查

| 卡片 | 精确写集 | 彼此重叠？ | 与在途 `CAM-01-03` (`scripts/cam-01-regression.mjs`) 重叠？ |
|---|---|---|---|
| `BEN-01-05` | `agent-runner/src/episodeManager.ts`, `agent-runner/src/skillLifecycle.ts`, `agent-runner/tests/episodeAndSkill.test.mjs` | 无 | 无 |
| `CMP-01-03` | `bridge-mod/src/main/java/mindustrymcp/BlueprintPreflight.java` | 无 | 无 |
| `CMP-02-01` | `bridge-mod/src/main/java/mindustrymcp/LogisticsRouteAnalyzer.java` | 无 | 无 |
| `CMP-02-02` | `bridge-mod/src/main/java/mindustrymcp/DefenseWavePredictor.java` | 无 | 无 |

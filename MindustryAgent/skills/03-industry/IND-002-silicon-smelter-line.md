---
id: IND-002
name: 硅炉双原料独立供给线
version: 1.0.0
status: candidate
category: 03-industry
tool_profile: atomic
source:
  - knowledge/game-params
  - LOGI-001
applicability:
  - Serpulo 已解锁 silicon-smelter，拥有可安全取得的 coal 与 sand
  - 需要无混料地向 silicon-smelter 稳定供给两种固体原料
verification:
  independent_repro: 0
  novel_env_pass: 0
  cross_session_pass: 0
  failure_count: 0
related_failures: []
updated_at: "2026-12-30"
---

# 硅炉双原料独立供给线

## 目标

用专属 `coal` 带和 `sand` 带给 `silicon-smelter` 喂料，稳定生产 `silicon`，并经单向出口送入核心。

## 适用条件

- 已解锁 `silicon-smelter`、`mechanical-drill` / `pneumatic-drill`、`conveyor`、`power-node`。
- 有安全可开采的 `coal` 与 `sand` 矿格，建筑不在威胁区或关键通道内。
- 游戏版本与知识参数版本已核对，且电网有稳定余量。

## 执行原则

1. **先读参数**：从 `knowledge/game-params/blocks.json` / `items.json` 或 `get_content_info` 查询真实 recipe、`craftTimeSeconds`、`powerConsumePerSec`、钻头等级、硬度与带速；不凭记忆写速率。
2. **定量计算**：每台 `silicon-smelter` 消耗 `coal 1 + sand 2`，每 `0.67` 秒生产 `silicon 1`；理论 `coal 1.4925/s`、`sand 2.9851/s`、`silicon 1.4925/s`、耗电 `30/s`。用 `capacityPlanner` 按硬度、有效矿格覆盖和 `50 ticks`/硬度惩罚计算支路；干采与加水加速分开核算。
3. **两料独立**：`coal`、`sand` 从各自矿组走独立 `conveyor`，进入 2×2 工厂不同侧面。不同物料严禁共用 `router` 或未过滤 `belt`（`router` 不是过滤器）。交叉处仅用经验证的 `junction` 正交交叉或独立桥端，建后检查真实物料流。
4. **煤与发电分账**：给硅炉煤线明确配额，不与 `combustion-generator` 煤线共用未核算 `router`；若源头必须共享，须连续验证工厂和每台发电机均不饥饿。
5. **单向出口**：从工厂另一侧将 `silicon` 送入核心/接收端。严禁 `router` 直贴输出侧；带头不得悬空或迎面对顶。
6. **电网验收**：通过 `power-node` 接通实际电源；`inspect_power_network` 确认硅炉与电源同一连通组件且产电充足；`get_factories` 的 `powerStatus >= 0.9`。
7. **运行态验收**：`BuildPlan` 清空后联合检查 `inspect_logistics`、`get_factories`、`get_buildings(includeItems=true)`、`get_production_stats`；理论产率不得写成 `measuredOutput`。

## 隔离实测门禁

1. **隔离启动静音**：启动前将隔离 `settings.bin` 的 `musicvol`、`sfxvol`、`ambientvol` 写为整数 `0`，从最终落盘文件读回并核对整数类型和值；`0.0` 不合格，且 `backgroundpause=false`。
2. **自定义地图准入**：自定义 `survival` 地图以 `can_place.canPlace`、`hasResources` 和真实库存判断准入；`get_tech_tree` 的战役解锁状态仅供参考，不能单独判定不可建。`CANNOT_PLACE_ON_TERRAIN` 等地形拒绝单独记录。
3. **建前供需**：放置硅炉或批量蓝图前，按每台钻机实际覆盖矿格分别汇总有效 `coal/s` 与 `sand/s`，并逐料对照每台硅炉 `coal 1.4925/s`、`sand 2.9851/s` 的理论需求；任何一料供给不足都阻断目标产能，先增矿、减产或换点。
4. **钻机出口证伪**：`reservedOutput` 只是规划通道提示，不代表引擎真实出料口；逐台核实真实出口侧/朝向、相邻带格的 `can_place` 与实体预检、到接收端的路径，未证实者不计入可交付供给。
5. **异步施工验收**：`batch_actions` 返回 `QUEUED` 或操作表仍为 `RUNNING` 时，不得判成功或开始采样。逐坐标读回目标方块、阵营和朝向，并确认机甲 `BuildPlan` 数量为 `0`。
6. **物流基线与战损分离**：开测前保存 `inspect_logistics` 全图基线、测试线坐标和建筑 ID；按 `code + 坐标/建筑 ID` 对照，只将测试线范围内新增问题记为本线问题，并与地图既有问题、敌波战损分开记录；另记波次、核心 HP 和建筑变化。
7. **采样窗口连续性**：每窗记录真实整数 `startGameTick`、`endGameTick`；只有 `startGameTick === previousEndTick` 才称连续窗口，有间隔则逐段标注，不得拼作连续。若做桥容量标定，窗口链必须严格无缝且每窗恰为 `600` 整数 tick。

## 验收标准

- `silicon-smelter` 建成且处于 `RUNNING`，`powerStatus >= 0.9`。
- `coal` / `sand` 输入带各自只出现指定物料；`mixedItemFlowCount == 0`、`missingInputCount == 0`。
- `BELT_DEAD_END`、`BELT_HEAD_ON`、`DRILL_NO_OUTPUT` 与输出满仓均为 `0`。
- 预热 `1200 tick` 后记录 3 个各 `1800 tick` 的窗口及真实整数 `startGameTick/endGameTick`；各窗按效率估算率 `>=` 理论硅产率 `90%`、核心 `silicon` 净增 `>= 36` 件逐窗核对（期间不建造、取用或转移 `silicon`）。仅当每窗首尾严格相接时才称连续 3 段，有间隔须逐段报告、不得拼称连续。
- 记录地图、版本、矿格覆盖、坐标、实物流向、电网与生产统计；任何字段 `unavailable` 不得判通过。

## 常见错误

- 把煤和沙送入同一未过滤 `router`，误以为 `router` 会按配方分拣。
- 忽略 2×2 占地或只接通一条输入带，靠缓冲误判正常。
- 一台 `combustion-generator`（`60/s`）与硅炉 + 窑炉合计 `66/s` 并网导致欠电。
- `router` 紧贴工厂产品出口造成回流堵死。

## 验证记录

- 已按 `v8-160.9` 参数库核对配比与防混料规范；尚未完成隔离桌面实测。
- 独立复现、跨会话盲测：待验证。

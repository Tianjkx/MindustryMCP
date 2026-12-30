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

## 验收标准

- `silicon-smelter` 建成且处于 `RUNNING`，`powerStatus >= 0.9`。
- `coal` / `sand` 输入带各自只出现指定物料；`mixedItemFlowCount == 0`、`missingInputCount == 0`。
- `BELT_DEAD_END`、`BELT_HEAD_ON`、`DRILL_NO_OUTPUT` 与输出满仓均为 `0`。
- 预热 `1200 tick` 后，连续 3 段各 `1800 tick` 窗口中效率估算率 `>=` 理论硅产率 `90%`，每段核心 `silicon` 净增 `>= 36` 件（期间不建造、取用或转移 `silicon`）。
- 记录地图、版本、矿格覆盖、坐标、实物流向、电网与生产统计；任何字段 `unavailable` 不得判通过。

## 常见错误

- 把煤和沙送入同一未过滤 `router`，误以为 `router` 会按配方分拣。
- 忽略 2×2 占地或只接通一条输入带，靠缓冲误判正常。
- 一台 `combustion-generator`（`60/s`）与硅炉 + 窑炉合计 `66/s` 并网导致欠电。
- `router` 紧贴工厂产品出口造成回流堵死。

## 验证记录

- 已按 `v8-160.9` 参数库核对配比与防混料规范；尚未完成隔离桌面实测。
- 独立复现、跨会话盲测：待验证。

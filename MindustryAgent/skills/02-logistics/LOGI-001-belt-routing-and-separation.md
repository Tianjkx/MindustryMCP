---
id: LOGI-001
name: 定向喂料、分流与防堵
version: 1.0.0
status: candidate
category: 02-logistics
tool_profile: atomic
source:
  - groundZero
  - frozenForest
  - human-mentor
applicability:
  - 需要将矿物或产物分配给多台工厂/炮台
  - 使用 router / junction / conveyor 进行多输入或多输出布线
verification:
  independent_repro: 0
  novel_env_pass: 0
  cross_session_pass: 0
  failure_count: 0
related_failures: []
updated_at: "2026-12-28"
---

# 定向喂料、分流与防堵

## 目标

保证原料精准、单向、纯净且不超载地送达目标工厂或炮台，防止产物倒流堵塞、异矿混线与 `2×2` 建筑坐标错位漏接。

## 适用条件

- 产线涉及 `router` 分流、`junction` 交叉、多台下游消费建筑或 `2×2` 及以上尺寸的接收建筑。

## 执行原则

1. **严禁把 `router` 直接贴在会向外输出产物的工厂侧面**（例如 `graphite-press`）：工厂可能把产物倒吐回 `router`，瞬间堵死整条原料线。必须采用：`router → 1 格定向 conveyor → 工厂`，并从另一侧单独拉出输出带。
2. 只消耗不输出物品的建筑（如 `combustion-generator`、纯弹药炮台）允许 `router` 紧贴分料。
3. **纯净分线**：不同矿物/物品严禁共用未过滤传送带；穿越正交带道时优先使用 `junction`。
4. **容量拆分**：根据 `knowledge/game-params/blocks.json` 查询当前传送带吞吐速度，超过上限时拆分为多条干线。
5. **多格建筑锚点核验**：`2×2` 建筑（如 `scatter`）的左下角与中心占用范围要通过 `query_area` 确认，防止分配器与建筑之间空出 1 格断联。
6. 每次布线后必跑 `inspect_logistics` 核验断头带、对顶带与空炮台。前台拟真模式还要等 `BuildPlan` 清空，再用 `get_buildings(includeItems=true)` 检查关键拐点/交叉点的朝向和实时物品，并确认铜、铅分别到达预期目标；结构检查通过不能替代物品流向验收。

## 验收标准

- `inspect_logistics` 中 `deadEndBeltCount == 0`、`drillNoOutputCount == 0`。
- 不存在产物混入原料带或 `router` 堵塞现象。
- 目标下游建筑在运行窗口内持续收到正确物品。

## 常见错误

- `router` 直贴 `graphite-press` 导致石墨回流堵死煤矿带。
- 忽视 `2×2` 炮台/工厂占地边界，留下 1 格空气缝隙导致长期 0 弹药或 0 原料。
- 把多台高产钻头并入单条低速 `conveyor`。
- 只看布线请求成功或物流检查无断头，就认定每个拐点和分流口方向正确、物料已到对的目标。

## 验证记录

- 零号地区 / 冰冻森林：初步应用并整理防堵铁律。
- 零号地区（2026-12-28）：建造队列清空后的传送带朝向与实际物品流复核见 `EXP-SUCC-002`；属于人类指导实战。
- 多输入工厂（如硅冶炼厂）迁移：待验证。
- 跨会话独立复现：待验证。

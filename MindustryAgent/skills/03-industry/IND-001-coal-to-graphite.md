---
id: IND-001
name: 煤炭转石墨基础产线
version: 1.0.0
status: candidate
category: 03-industry
tool_profile: atomic
source:
  - frozenForest
  - human-mentor
applicability:
  - 地图存在安全煤矿簇且已解锁 graphite-press
  - 需要稳定产出 graphite 供核心建造与后续科技
verification:
  independent_repro: 0
  novel_env_pass: 0
  cross_session_pass: 0
  failure_count: 0
related_failures: []
updated_at: "2026-12-27"
---

# 煤炭转石墨基础产线

## 目标

按游戏引擎实测配方精确计算煤矿钻头与 `graphite-press` 的配比，建立无回流、稳定入核的石墨基础工业线。

## 适用条件

- 己方已解锁 `graphite-press`。
- 存在可安全开采的 `coal` 矿簇。

## 执行原则

1. **煤用途原则**：煤炭长期直接挖进核心没有直接建造用途（仅解锁相关前置时可短暂入核少量）；常驻煤矿线应直接接入 `graphite-press` 或 `combustion-generator`。
2. **定量配比（严禁凭感觉拍脑袋）**：
   - 必须从 `knowledge/game-params/blocks.json` 或 `get_content_info` 读取当前版本 `mechanical-drill`、`graphite-press`、`conveyor` 的真实参数；
   - 使用 `capacityPlanner` 按**实际矿格覆盖率**计算需要多少台钻头（及多少条干线）供给目标数量的 `graphite-press`。
   - 结合 `v8-160.9` 实测参考：未加水加速时 `4` 台满覆（4/4）`mechanical-drill` 约供满 `1` 台 `graphite-press`（以导出 JSON 计算为准）。
3. **防堵布线**：遵循 `LOGI-001`，每台 `graphite-press` 输入侧使用定向 `conveyor` 喂煤，禁止 `router` 直贴压机侧面；输出侧单独汇流直入核心。
4. 预留供电与扩建空间，避免后续扩建火力发电或升级科技时推倒重建。

## 验收标准

- 所有计划钻头与 `graphite-press` 均已建成。
- 煤矿持续稳定送达每台压缩机，无 `router` 倒流堵死。
- 核心 `graphite` 库存持续增长，无长时间停机。

## 常见错误

- 忘记查询实际配方或忽视矿格覆盖率，导致钻头严重不足或浪费。
- 把 `router` 直接贴在 `graphite-press` 上导致石墨倒流堵煤。
- 把煤矿长期直接拉进核心而没有经过压缩机转化。

## 验证记录

- 冰冻森林：已完成教学实践与配方校准。
- 结合 `capacityPlanner` 的 `atomic` 模式独立复现：待验证。
- 跨会话盲测：待验证。

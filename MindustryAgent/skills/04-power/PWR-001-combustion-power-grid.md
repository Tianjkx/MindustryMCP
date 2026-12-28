---
id: PWR-001
name: 火力发电与基础电网
version: 1.0.0
status: candidate
category: 04-power
tool_profile: atomic
source:
  - frozenForest
  - human-mentor
applicability:
  - 已解锁 combustion-generator 与 power-node
  - 需要为 mender、高级工厂或电力设施提供稳定基础电力
verification:
  independent_repro: 0
  novel_env_pass: 0
  cross_session_pass: 0
  failure_count: 0
related_failures: []
updated_at: "2026-12-27"
---

# 火力发电与基础电网

## 目标

基于真实燃料消耗率建设火力发电阵列并通过 `power-node` 组网，确保与石墨产线隔离预算、电力持续盈余。

## 适用条件

- 拥有安全煤源，且已解锁 `combustion-generator`、`power-node`。

## 执行原则

1. 从 `knowledge/game-params/` 或 `get_content_info` 获取 `combustion-generator` 的真实燃料消耗率与发电功率。
2. **与石墨产线分开核算煤量**：严禁共用同一条未核算容量的煤带导致争煤停电或停产（参考 `v8-160.9` 实测：`3` 台满覆机械钻头约供满 `2` 台 `combustion-generator`；以 `capacityPlanner` 计算结果为准）。
3. `combustion-generator` 只发电不输出物品，可使用 `router` 紧贴分煤。
4. 建成后立刻布置 `power-node` 将发电区连接至目标耗电建筑（如 `mender` 或后期工厂）。
5. 建议在电力净值接近零前预留冗余或尽快补充蓄电池。

## 验收标准

- 所有发电机有持续煤料供应。
- 电网连接完整，目标耗电建筑均处于同一连通电网（非孤立）。
- 电网功率净值 `producedPerSec >= neededPerSec` 且运行稳定。

## 常见错误

- 建好发电机但忘记放 `power-node` 组网。
- 与石墨压机争抢同一批不足量的钻头，导致战斗中 `mender` 断电。
- 扩容耗电建筑前不核算功率预算。

## 验证记录

- 冰冻森林：完成基础配比整理。
- 独立复现与电网争煤压测：待验证。
- 跨会话盲测：待验证。

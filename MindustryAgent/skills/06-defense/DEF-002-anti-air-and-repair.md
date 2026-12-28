---
id: DEF-002
name: 防空预警、弹药验收与波间拆修
version: 1.0.0
status: candidate
category: 06-defense
tool_profile: atomic
source:
  - groundZero
  - frozenForest
  - human-mentor
applicability:
  - 生存/战役波次防御，尤其存在空军（hasFlying）或尚未解锁修复投影（mender）阶段
verification:
  independent_repro: 0
  novel_env_pass: 0
  cross_session_pass: 0
  failure_count: 0
related_failures:
  - EXP-FAIL-001
updated_at: "2026-12-28"
---

# 防空预警、弹药验收与波间拆修

## 目标

在主动开波前完成弹药与空军战备核验，并在缺乏 `mender` 时通过波间拆墙重造避免防线累计损伤溃破。

## 适用条件

- 即将迎来含空军波次或重装波次；
- 或当前防线墙体已受损。

## 执行原则

1. **提前查空军预警**：调用 `get_threats(futureWaves=5)` 查看 `hasFlying`；一旦预报空军（如 `flare`），尽早开发铅矿并建造防空炮台（如 `scatter`）+ 独立铅弹线。
2. **波次状态要连续复查**：推进下一波前必须确认 `get_status.enemies == 0`；但单次零敌人只是当前快照。结合 `wave`、`waveTimeSeconds`、`get_threats` 和 `get_event_history` 复查分批出现的单位与波次事件，确认没有后续威胁再报告清波。
3. **开波前弹药硬验收**：调用 `inspect_logistics` 确认 `unfedTurretCount == 0`（核验真实 `totalAmmo > 0`），绝不拿半排空炮台迎战。
4. **无 `mender` 时的波间拆修**：在解锁并建好供电充足的 `mender` 之前，趁波次间隔把血量明显受损的前线墙体（尤其是 `2×2` 大墙）拆掉重造，直接满血复位，防止伤害累计后下波秒破。
5. **炮台覆盖按射程和敌军路线验收**：用 `get_content_info` 查炮台射程，并结合刷怪点和敌军接近路线布置 Scatter 与 Duo；Scatter 分散覆盖预期空军通道，地面火力覆盖漏斗入口，不套用固定炮台数量。`get_defense_status` 能证明炮台数量和弹药状态，不能证明射界覆盖；用 `get_buildings(category="turret")` 与 `capture_viewport` 核对位置，并在实战后查看摧毁事件、补回损失建筑再验弹药。
6. **协防与重生容错**：敌军逼近时可令玩家飞船在防线后侧安全位置协防补刀；收到 `NO_PLAYER_UNIT` 说明正在核心重生，等待恢复即可，不要中断防守流程。

## 验收标准

- 所有防线炮台 `totalAmmo > 0`（电力炮台供电稳定）。
- 空军预报波次已配备对空炮台与弹药。
- 防线不存在低血濒危墙体缺口。
- 波次状态已按第 2 条连续复查，确认没有后续威胁。

## 常见错误

- 忽视 `hasFlying` 预警，地面炮台打不到空军导致核心被偷。
- 只看炮台建好了就开波，未核验 `totalAmmo > 0`。
- 只按炮台总数判断防线覆盖，或只采样一次零敌人就宣布整波结束。
- 舍不得拆修受损大墙，下一波被重装瞬间破口。

## 验证记录

- 零号地区：完成防空与波间拆修复盘。
- 零号地区（2026-12-28）：人类指导的前台拟真实战达到第 10 波并通过扇区占领状态验收；3 座 Scatter、9 座 Duo，12/12 有弹，核心满血。详见 `EXP-SUCC-002`；此记录不计为独立复现。
- 陌生扇区独立复现：待验证。
- 跨会话盲测：待验证。

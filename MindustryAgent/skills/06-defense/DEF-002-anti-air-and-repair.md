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
updated_at: "2026-12-27"
---

# 防空预警、弹药验收与波间拆修

## 目标

在主动开波前完成弹药与空军战备核验，并在缺乏 `mender` 时通过波间拆墙重造避免防线累计损伤溃破。

## 适用条件

- 即将迎来含空军波次或重装波次；
- 或当前防线墙体已受损。

## 执行原则

1. **提前查空军预警**：调用 `get_threats(futureWaves=5)` 查看 `hasFlying`；一旦预报空军（如 `flare`），尽早开发铅矿并建造防空炮台（如 `scatter`）+ 独立铅弹线。
2. **严禁叠波**：推进下一波前确认 `get_status.enemies == 0`。
3. **开波前弹药硬验收**：调用 `inspect_logistics` 确认 `unfedTurretCount == 0`（核验真实 `totalAmmo > 0`），绝不拿半排空炮台迎战。
4. **无 `mender` 时的波间拆修**：在解锁并建好供电充足的 `mender` 之前，趁波次间隔把血量明显受损的前线墙体（尤其是 `2×2` 大墙）拆掉重造，直接满血复位，防止伤害累计后下波秒破。
5. **协防与重生容错**：敌军逼近时可令玩家飞船在防线后侧安全位置协防补刀；收到 `NO_PLAYER_UNIT` 说明正在核心重生，等待恢复即可，不要中断防守流程。

## 验收标准

- 所有防线炮台 `totalAmmo > 0`（电力炮台供电稳定）。
- 空军预报波次已配备对空炮台与弹药。
- 防线不存在低血濒危墙体缺口。
- `enemies == 0` 后方可主动开波。

## 常见错误

- 忽视 `hasFlying` 预警，地面炮台打不到空军导致核心被偷。
- 只看炮台建好了就开波，未核验 `totalAmmo > 0`。
- 舍不得拆修受损大墙，下一波被重装瞬间破口。

## 验证记录

- 零号地区：完成防空与波间拆修复盘。
- 陌生扇区独立复现：待验证。
- 跨会话盲测：待验证。

---
id: CAMP-001
name: 开局检查、科技树节奏与安全落盘
version: 1.0.0
status: candidate
category: 08-campaign
tool_profile: atomic
source:
  - groundZero
  - frozenForest
  - human-mentor
applicability:
  - 进入新的战役扇区或从存档恢复游玩
  - 需要规划科技研究顺序或保存/退出客户端
verification:
  independent_repro: 0
  novel_env_pass: 0
  cross_session_pass: 0
  failure_count: 0
related_failures: []
updated_at: "2026-12-28"
---

# 开局检查、科技树节奏与安全落盘

## 目标

避免开局弹窗/暂停/空气墙误判、避免前线研究抽干建材库存，并确保扇区存档与科技状态可靠落盘。

## 适用条件

- 任何 Serpulo 战役扇区开局、科技研究决策、关键波留档及退出收尾。

## 执行原则

1. **异步加载等待**：客户端调用 `load_map` / `play_sector` 后，轮询 `get_game_state` 直到 `inGame && primaryCore != null`。
2. **清理教学阻塞**：战役模式先调用 `dismiss_hints` 收起弹窗，检查 `get_status.paused`（必要时 `set_paused(false)`），等待 `player_status.hasUnit == true` 再开始采矿/移动。
3. **检查教学空气墙**：关注 `get_game_state.rules.limitMapArea`；若为 `true`，说明活动与建造受限，须先完成早期目标（如铜/铅入核）等待限制解除后再向全图扩张。
4. **科技树节奏**：
   - 研究前先用 `get_tech_tree(status="available")` 查询解锁条件与差额。
   - 早期推荐顺序：`conveyor → mechanical-drill → duo → copper-wall / copper-wall-large → junction → router → scatter`。
   - **前线防抽干原则**：科研会优先消耗当前地图核心库存。尽量在**安全已占领基地**统一爬科技、并在**开新图前**把能解锁的科技尽量点完；避免在交战/开荒前线点研究，除非本局急需使用该图解锁的新资源（如冰冻森林解锁 `graphite`）。
5. **关键节点安全落盘**：关键波次前、占领扇区后及准备退出时调用 `save_game(slot)`，并走正常退出流程确保 `sector-*.msav` 与 `settings.bin` 同步落盘，禁止无故强杀进程。
6. **战役占领硬验收**：到达 `list_sectors` 给出的 `captureWave` 或完成该扇区目标后，再按 `sectorId`/名称复查目标行的 `isCaptured == true`，并核对游戏内占领提示。波数已到、敌人数暂时为零或 `gameOver == false` 都不能单独判定占领结果。

## 验收标准

- 游戏成功进入 `playing` 状态且无教学弹窗阻塞。
- 关键科技按前置与资源预算合规解锁，未造成前线断材。
- 目标扇区已通过 `isCaptured == true` 或游戏内占领提示确认。
- 关键波与占领后存档文件有效且可回读。

## 常见错误

- 核心着陆动画未完成就调用 `player_mine` 导致失败。
- 忽略 `rules.limitMapArea`，反复尝试在空气墙外建造。
- 激烈交战中乱点科技抽干铜铅，无法补墙与造炮。
- 只看波数到达目标或 `gameOver` 状态判定占领，未复查对应扇区的捕获标记。
- 强杀客户端进程导致 `SectorInfo` / 科技解锁丢失。

## 验证记录

- 零号地区 / 冰冻森林：已实践基础流程。
- 零号地区（2026-12-28）：人类指导实战占领验收见 `EXP-SUCC-002`；独立复现仍待验证。
- 全新战役多扇区衔接独立复现：待验证。

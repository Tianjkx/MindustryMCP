# `CAM-01` 冰冻森林回档取证与修复计划

> 类别：计划
> 阶段：施行
> 最后更新：2026-12-28
> 裁决来源：项目所有者本人批准全部推荐项（冲突阻断并说明 + 顺手修复脚本传参/误报缺陷 + 历史异常以“根因未定”结案仅修已证实 bug）。

## 一、`CAM-01-01` 只读取证结论

1. **历史波次异常结论**：**根因未定**（缺当时调用序列、日志与 `settings.bin`）。现存 5 个冰冻森林（Serpulo #64）`.msav` 文件头均完整可读（格式版本 13、build 160、`winWave: 15`）：`ff-victory`（wave 15）、`sector-serpulo-64`（wave 15）、`sector-serpulo-64-backup`（wave 15）、`mcp-checkpoint`（wave 14）、`mcp-checkpoint-backup`（wave 11）。
2. **静态与字节码已证实的 3 个真实代码缺陷**：
   - **读档覆盖隐患**：`CommandAndSaveHandlers.load_save` 在 `SaveIO.load(file)` 后又调用 `Vars.logic.play()`；本机 JAR 字节码确认 `Logic.play()` 会重置读回的 `wavetime` 与 `GameStats`，特定条件下还会清空核心物品并重新装入初始物资。
   - **脚本错传参数**：`polish-and-win-ff.mjs`、`fix-dropzone-and-win-ff.mjs`、`spawncamp-ff-win.mjs`、`build-ff-fort.mjs` 调用 `save_game` 均错传 `{ name }` 而非服务端读取的 `slot`，导致悄悄写进默认 `mcp-checkpoint` 槽。
   - **脚本提前误报占领**：前 3 个脚本以 `ff?.isCaptured || (cur.wave >= 15 && cur.enemies === 0)` 判胜，漏掉 `spawner.isSpawning()`，可能提前误报 `CAPTURED`。
3. **红线声明**：严禁篡改波次计数、跳波或注入资源伪造通关。

## 二、`CAM-01-02` 精确写集（5 个既有文件）

- `bridge-mod/src/main/java/mindustrymcp/CommandAndSaveHandlers.java`
- `scripts/polish-and-win-ff.mjs`
- `scripts/fix-dropzone-and-win-ff.mjs`
- `scripts/spawncamp-ff-win.mjs`
- `scripts/build-ff-fort.mjs`

## 三、修复要点

1. `CommandAndSaveHandlers.java`：
   - 核实 `SaveIO.load(file)` 与原版恢复路径（对照 `javap -c` 确认 `Control.playSector` / `SaveSlot.load` / `SaveIO.load`），**消除 `load_save` 后无条件调用 `Vars.logic.play()` 重置 `wavetime`/统计/核心物品的缺陷**（仅置 `State.PLAYING` 或按安全原版路径恢复，且不得破坏非战役地图 `load_save` 语义）；
   - 当手动旧快照与当前战役扇区存在**可证实冲突**时，默认阻断并给出明确中文错误说明（例如 `SAVE_SECTOR_CONFLICT`，可选参数允许显式知情覆盖）；
   - 在 `list_saves` / `load_save` 响应中如实区分主文件与备份文件选用情况。
2. 4 个脚本：
   - 全部将 `save_game` 参数 `{ name: ... }` 修正为 `{ slot: ... }`，并去掉无声吞掉失败的空 `catch`（改为打印真实告警）；
   - 前 3 个脚本的胜利日志与退出判断**仅以引擎确认的 `ff?.isCaptured === true` 为依据**（不得仅凭 `wave >= 15 && enemies === 0` 提前打印 `CAPTURED`）。

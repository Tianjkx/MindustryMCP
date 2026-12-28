# 第三方参考仓库与复用评估索引

> 类别：索引
> 阶段：现行
> 最后更新：2026-12-28
> 关联规范：[THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)
> 项目许可证：`GPL-3.0-only`

本文按「**游戏 Mod / 外部工具与编译器 / AI 评测与自动建造框架 / 同类 MCP 项目**」四类归档全部候选仓库，供后续阶段评估吸收与复用。

---

## 一、代码复用原则（项目所有者于 2026-12-28 明确）

1. **兼容许可允许直接复用**：对于许可证已核清、且与本项目 **`GPL-3.0-only`** 兼容的第三方仓库（如 `MIT`、`BSD-*`、`Apache-2.0`、`GPL-3.0` 等——引入 `GPL-3.0` 代码前须核对具体版本与 `-only` / `-or-later` 条款，避免额外限制），**可直接适当复用或移植其源码融入本项目，不必全部手动重写**。
2. **随变更履行署名义务**：每次直接复用第三方代码文件时，须在对应提交中同步补全：
   - 原作者版权声明与许可证全文 / SPDX 标识；
   - 来源仓库 URL 与固定 commit SHA；
   - 相比上游的修改说明（并同步登记进 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)）。
3. **三条硬红线（零例外）**：
   - 严禁向 `GPL-3.0-only` 主仓库复制 **`LicenseRef-MITNC-1.0`**、**`CC-BY-NC-SA-4.0`**、无许可证或权属不明的代码；
   - 严禁破坏原子 MCP 原则（不把「一键自动通关/整基地宏」混入 `atomic` 基础工具模式）；
   - 严禁将仅支持客户端的 Mod（如 `TooManyItems-3.3.jar`）放入 headless 服务端 `mods/`。

---

## 二、游戏 Mod（`.jar`，原用于 Mindustry `mods/`）

| 仓库 | URL | 许可证 | SHA 核验状态 | 核心能力与对 AI 的价值 | 建议吸收方式 / 运行位置 |
|---|---|---|---|---|---|
| **TooManyItems (TMI)** | https://github.com/EB-wilson/TooManyItems | `GPL-3.0` | 已核（`3e24ed55eed48821a55b6ccc5d9e3271c66762e5`，tag `3.3`） | 运行时配方、替代配方与多 Mod 配方兼容 | **仅客户端 `mods/`** 反射读取（headless 会因 `uiIcon == null` 硬崩） |
| **MindustryToolMod** | https://github.com/MindustryTool/MindustryToolMod | `MIT` | 已核（`096632b854e9458ed21e9a63242de661bc4c9dd1`） | Smart Drills、Smart Upgrade（整链升级）、寻路可视化、HUD 统计 | **可直接复用无 UI 算法/模块**（剔除 UI、社交与云服务；保留 MIT 版权声明） |
| **MaxRateCalculator** | https://github.com/L0615T1C5-216AC-9437/MaxRateCalculator | `GPL-3.0` *(初筛)* | 待核实固定 SHA 与许可全文 | 框选区理论上限速率（Max Rate）vs 实际运行速率（Real Rate）、瓶颈与增压计算 | **核清许可后可复用计算核心**（不装进游戏；服务 `CMP-01` 与 `LOG-01`） |
| **AutoDrill-Reworked-** | https://github.com/Daniil15DDD/AutoDrill-Reworked- | `GPL-3.0` *(初筛)* | 待核实固定 SHA 与许可全文 | 矿脉自动排钻头、水泵、电塔、桥传送带（已适配 v8） | **核清许可后可借鉴/复用几何布局模块**（放 `computed` 规划建议，不混入 `atomic` 模式） |
| **MindustryX** | https://github.com/TinyLake/MindustryX | `GPL-3.0` | 已核（`84fbcfa1fbfad8233bd8a5545ca6ff6bba6f4fd1`） | 增强客户端/服务端与扩展 API | 当前仅作横向对照；隔离客户端已装非必需 |
| **LogicSugar** | https://github.com/LogicSugar/LogicSugar | 待核实 | 待核实 | 游戏内高级逻辑处理器编辑器 | 偏人类玩家交互，优先级低 |

> 注：`MI2-Utilities-Java` 主要服务人类玩家快捷 HUD 且按钮与 TMI 重合，已于 2026-12-28 从隔离客户端 `mods/` 移除。

---

## 三、外部工具与编译器（非 Mod，独立 CLI 或外挂计算器）

| 仓库 | URL | 许可证 | SHA 核验状态 | 核心能力与对 AI 的价值 | 建议吸收方式 |
|---|---|---|---|---|---|
| **mindcode** | https://github.com/cardillan/mindcode | `MIT` | 已核（`8e34d55c4d2c8143602150941b1d41f501144c49`） | 高级语言 → 原版 `mlog` 逻辑汇编编译器 | 按需作为外部工具/适配器接入（降低 AI 手搓 `mlog` 跳行错误） |
| **mlogjs** | https://github.com/mlogjs/mlogjs | `MIT` *(初筛)* | 待核实固定 SHA 与许可全文 | JS 风格语法 → 原版 `mlog` 编译器 | 核清后可与 `mindcode` 择一接入（JS 语法对大模型更友好） |
| **Mindustry-Logic-Compiler** | https://github.com/Pasu4/Mindustry-Logic-Compiler | 待核实 | 待核实 | HLmlog → 原版 `mlog` 编译器 | 备选调研 |
| **vektah/mindustry-calc** | https://github.com/vektah/mindustry-calc | 待核实 | 待核实 | 外部纯数学产线配比平衡计算器 | 核清后可作 `CMP-01` 公式交叉验证或算法参考 |

---

## 四、AI 评测 / 训练 / 自动建造参考框架

| 仓库 | URL | 许可证 | SHA 核验状态 | 核心能力与对 AI 的价值 | 许可边界与建议 |
|---|---|---|---|---|---|
| **mindustry-ai** | https://github.com/yamakajump/mindustry-ai | `GPL-3.0` | 已核（`f0a7c6a0df0c97af8cda52566fc6f1fe098ffa9c`） | Headless 服务端状态暴露、Gymnasium 训练与静态网页回放器 | 核清 `-only` / `-or-later` 后可参考或复用无害回放/评测组件；**不把本项目改成 RL 训练框架** |
| **mindustry-ai-arena** | https://github.com/rt334/mindustry-ai-arena | **`LicenseRef-MITNC-1.0`** | 已核（`4da561c2b4e8fd8d5584f5542c07d225fd5f791c`） | 多 AI 对战服务端、回放解析 | **红线：禁止复制源码**（含 Excluded Party 排除与传递条款），仅洁净室看设计思路 |
| **Mindustry-Autobuild** | https://github.com/Parallelopiped/Mindustry-Autobuild | **`CC-BY-NC-SA-4.0`** | 已核（`01ced86bb278d20d827229d030dac67f5d5d2670`） | 自动建造规划算法 | **红线：禁止复制源码**（非商业 + 相同方式共享），仅洁净室看算法思想 |

---

## 五、同类 Mindustry MCP 项目（横向对照）

| 仓库 | URL | 许可证 | SHA 核验状态 | 备注 |
|---|---|---|---|---|
| **Mindustry-MCP** | https://github.com/DeterMination-Wind/Mindustry-MCP | `MIT` | 已核（`1f894e5c36803af360e8ffa87b8f5fdcfbf4a2d9`） | 可按 `MIT` 协议在保留版权声明前提下按需参考或局部复用 |
| **mindustry-mcp** | https://github.com/zxsrxt-kebab-case/mindustry-mcp | `MIT` | 已核（`27c6566f69ee2f8c16ba33387d6fb5795d0cc4be`） | 同上，可按需对比其工具设计与兼容实现 |

---

## 六、后续讨论清单（待决定优先吸收项）

1. **`CMP-01` 确定性计算**：优先核实 `MaxRateCalculator`（`GPL-3.0`）的固定 SHA 与许可全文，评估是否直接移植其速率与瓶颈计算核心。
2. **`auto_mine_vein` 升级**：优先核实 `AutoDrill-Reworked-`（`GPL-3.0`）与 `MindustryToolMod`（`MIT`）Smart Drills / Smart Upgrade 的无 UI 模块，评估放进 `computed` 规划工具。
3. **`mlog` 高级编写能力**：比较 `mindcode`（`MIT`）与 `mlogjs`（`MIT`），决定是否封装一个外部编译辅助工具。
4. **`BEN` 评测回放**：评估是否吸收 `mindustry-ai`（`GPL-3.0`）的静态回放格式或播放器思路。

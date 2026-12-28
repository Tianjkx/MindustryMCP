# 第三方来源、依赖与许可声明（THIRD_PARTY_NOTICES）

> 类别：规范
> 阶段：现行
> 最后更新：2026-12-28
> 项目许可证：`GPL-3.0-only`（完整全文见根目录 [LICENSE](LICENSE)，官方来源 `https://www.gnu.org/licenses/gpl-3.0.txt`）

本文如实区分**直接依赖**、**项目所有者自有授权迁入**、**仅设计/算法参考（禁合源码）**、**仅调研对照**以及**已从 Git 历史排除的外部资产**。

---

## 一、直接运行时与开发依赖

| 组件 | 仓库 / 来源 | 声明版本 | 许可证 / SPDX | 使用方式 | 分发说明 |
|---|---|---|---|---|---|
| Mindustry (`server-release.jar` / `Mindustry.jar`) | https://github.com/Anuken/Mindustry | `v8 (Build 160.9)` | `GPL-3.0` | `bridge-mod` `compileOnly` 依赖及本地隔离运行时 | 不提交游戏 jar 入库；注意官方美术/音频/品牌资产单独受限，本项目不搬运 |
| `@modelcontextprotocol/sdk` | npm (`mcp-server/package.json`, `agent-runner/package.json`) | `^1.12.1` | `MIT`（已核实 `package-lock.json` 与 `node_modules`） | 依赖调用 | 两个包全量传递依赖（各 95 个 runtime + 3 个 dev）均为宽松许可，零缺失、零与 `GPL-3.0-only` 冲突 |
| `zod` | npm (`mcp-server/package.json`) | `^3.25.0` | `MIT`（已核实） | 依赖调用 | 与 `GPL-3.0-only` 兼容 |
| `typescript` / `@types/node` | npm `devDependencies` | `^5.8.3` / `^22.15.0` | `Apache-2.0` / `MIT`（已核实） | 仅开发构建期使用 | 与 `GPL-3.0-only` 兼容 |

> **npm 传递依赖审计实测统计（2026-12-28）**：`mcp-server` 与 `agent-runner` 的 `package-lock.json` + `node_modules` 各包含 **95 个 runtime 包**（`MIT`: 85、`ISC`: 7、`BSD-3-Clause`: 2、`BSD-2-Clause`: 1）与 **3 个 dev 包**（`MIT`: 2、`Apache-2.0`: 1），**零缺漏许可、零不兼容许可**。Phase 5 正式开源发布前仍须复核发布构建产物中的第三方声明汇总。

---

## 二、项目所有者自有仓库授权迁入

| 来源 | 授权依据 | 迁入范围 | 隔离要求 |
|---|---|---|---|
| `FogMirror`（私有项目，项目所有者本人控制） | 2026-12-28 项目所有者明确声明：FogMirror 通用工程机制与脚本由本人拥有版权，授权以 `GPL-3.0-only` 迁入/改写进 MindustryMCP | 通用协作协议与契约（`AGENTS.md`、`docs/protocols/*`、`docs/standards/*`）、模型策略 Schema 与生成器（`schemas/docs/*`、`tools/data/gen_agent_model_policy.py`、`tools/data/doc_sync_common.py`）及精简去耦后的单文件任务派发器（`tools/data/task_dispatch.py`） | 严禁带入 FogMirror 游戏代码、剧情、美术资产、C++ 规则、私人账号、邮箱、会话 UUID 或本机绝对路径 |

---

## 三、社区参考仓库核查矩阵（严格区分复用方式与红线）

| 项目 | 仓库 URL | 核查到的许可证 / SPDX | 核查日期 | 固定提交 SHA | 复用方式 | 备注与合规边界 |
|---|---|---|---|---|---|---|
| TooManyItems（TMI） | https://github.com/EB-wilson/TooManyItems | `GPL-3.0` | 2026-12-28 | `3e24ed55eed48821a55b6ccc5d9e3271c66762e5`（tag `3.3`） | 计划 Phase 1 作为可选 Java API / 运行时对象提供器 | **已实测**：v3.3 在 headless 服务端因 `uiIcon == null` 硬崩（`EXIT=1`），仅限 `!Vars.headless` 客户端 `ClientLoadEvent` 后反射读取；严禁放入服务端 mods，禁止 UI/OCR 读取；`RecipeItemStack.amount` 为 per-tick 量纲 |
| MindustryToolMod | https://github.com/MindustryTool/MindustryToolMod | `MIT` | 2026-12-28 | 待直连核查补齐 | 计划 Phase 2–3 按需参考/局部复用 | 剔除 UI/社交/云服务；若直接复用须保留原作者版权与 MIT 声明 |
| mindcode | https://github.com/cardillan/mindcode | `MIT` | 2026-12-28 | 待直连核查补齐 | P2 暂缓按需评估（外部工具/适配器） | 未经明确需求不全面集成 |
| mindustry-ai | https://github.com/yamakajump/mindustry-ai | `GPL-3.0` | 2026-12-28 | 待直连核查补齐 | P2 仅参考 Headless 评测与回放设计 | 不将本项目改造成 RL 框架 |
| mindustry-ai-arena | https://github.com/rt334/mindustry-ai-arena | **`LicenseRef-MITNC-1.0`（含 No Claude 附加限制）** | 2026-12-28 | 待直连核查补齐 | **仅洁净室设计/接口语义参考（零复制源码）** | **不兼容 `GPL-3.0-only`**：附加限制违反 GPL 反附加限制条款，严禁直接合并源码 |
| Mindustry-Autobuild | https://github.com/Parallelopiped/Mindustry-Autobuild | **`CC BY-NC-SA 4.0`（README 声明）** | 2026-12-28 | 待直连核查补齐 | **仅洁净室算法思想参考（零复制源码）** | **不兼容 `GPL-3.0-only`**：非商业条款限制，严禁未经额外许可并入源码 |
| Mindustry-MCP（横向对照） | https://github.com/DeterMination-Wind/Mindustry-MCP | `MIT` | 2026-12-28 | 待直连核查补齐 | 仅调研对比 | 不直接复制源码 |
| MindustryX（横向对照） | https://github.com/TinyLake/MindustryX | `GPL-3.0` | 2026-12-28 | 待直连核查补齐 | 仅调研对比 | 不直接复制源码 |
| mindustry-mcp（横向对照） | https://github.com/zxsrxt-kebab-case/mindustry-mcp | 待核实 | 2026-12-28 | 待直连核查补齐 | 仅调研对比 | 未核清许可前严禁复制任何代码 |

---

## 四、已从 Git 历史排除的外部资产（干净检出缺口声明）

- **`schematics-library/`（722 个文件，清单记录 `totalValid=721`）**：本地清单标注来源包含 `550w`（22）、`cmdpack`（641）、`pixecoz`（58）三个外部蓝图包。因授权来源尚未逐一核清，已自首次基线提交起通过 `.gitignore` **完全排除出 Git 历史**（本地文件保留）。
- **干净检出影响**（已逐行核实）：
  - `mcp-server/src/index.ts`：`search_schematic_library`（L285、L300）、`place_library_schematic`（L381、L390、L401）直接读取 `schematics-library/`，Prompt 参考（L1005）；
  - `scripts/verify-smart-and-library.mjs`（L81–126）依赖上述两个工具，干净检出下会失败；
  - `scripts/smoke-test.mjs` 零引用，**不受影响**。
- **后续事项**：正式开源发布前，须核清这三个蓝图包的原始授权，或提供合法的外部获取与使用 `scripts/SchematicIndexer.java` 本地重建说明。

---

## 五、不兼容许可与零复制承诺

- 未经额外书面授权，本项目绝不向 `GPL-3.0-only` 主仓库并入任何 `CC BY-NC-SA`、`LicenseRef-MITNC-1.0`、无许可证或权属不明的代码与资源。
- 如未来确需直接引入任何第三方代码文件，必须在该次变更中同步补全原作者版权声明、许可证全文/SPDX 标识、修改说明及来源 commit SHA。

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
>
> **Gradle / Java 依赖审计实测（2026-12-28）**：`gradle -p bridge-mod --offline dependencies --configuration compileClasspath` 与 `runtimeClasspath` 均返回 **`No dependencies`**（零外部 Maven 传递依赖，仅使用 Gradle 内置 `java` 插件与本地 `compileOnly(files(mindustryJar))`）。本地官方 `runtime/jars/server-release.jar` 实测元信息：`version.properties` 为 `number=8 / build=160.9 / modifier=release / type=official`，SHA-256 为 `426719062D280A3C5CEF02A203EA37D708B829873EA8055877932E10A651839D`。该 JAR 内部包含 Mindustry 上游自带的 `lz4-java`、`jline` 等库（`META-INF/maven/`），**本项目不分发 `server-release.jar`**，由用户在本地按需放入隔离 `runtime/jars/`。

---

## 二、项目所有者自有仓库授权迁入

| 来源 | 授权依据 | 迁入范围 | 隔离要求 |
|---|---|---|---|
| `FogMirror`（私有项目，项目所有者本人控制） | 2026-12-28 项目所有者明确声明：FogMirror 通用工程机制与脚本由本人拥有版权，授权以 `GPL-3.0-only` 迁入/改写进 MindustryMCP | 通用协作协议与契约（`AGENTS.md`、`docs/protocols/*`、`docs/standards/*`）、模型策略 Schema 与生成器（`schemas/docs/*`、`tools/data/gen_agent_model_policy.py`、`tools/data/doc_sync_common.py`）及精简去耦后的单文件任务派发器（`tools/data/task_dispatch.py`） | 严禁带入 FogMirror 游戏代码、剧情、美术资产、C++ 规则、私人账号、邮箱、会话 UUID 或本机绝对路径 |

---

## 三、社区参考仓库核查矩阵（严格区分复用方式与红线）

| 项目 | 仓库 URL | 核查到的许可证 / SPDX | 核查日期 | 固定提交 SHA | 复用方式 | 备注与合规边界 |
|---|---|---|---|---|---|---|
| TooManyItems（TMI） | https://github.com/EB-wilson/TooManyItems | [`GPL-3.0`](https://github.com/EB-wilson/TooManyItems/blob/3e24ed55eed48821a55b6ccc5d9e3271c66762e5/LICENSE) | 2026-12-28 | `3e24ed55eed48821a55b6ccc5d9e3271c66762e5`（tag `3.3`，与 HEAD 相同） | 计划 Phase 1 作为可选 Java API / 运行时对象提供器 | **已实测**：v3.3 在 headless 服务端因 `uiIcon == null` 硬崩（`EXIT=1`），仅限 `!Vars.headless` 客户端 `ClientLoadEvent` 后反射读取；严禁放入服务端 mods，禁止 UI/OCR 读取；`RecipeItemStack.amount` 为 per-tick 量纲 |
| MindustryToolMod | https://github.com/MindustryTool/MindustryToolMod | [`MIT`](https://github.com/MindustryTool/MindustryToolMod/blob/096632b854e9458ed21e9a63242de661bc4c9dd1/LICENSE) | 2026-12-28 | `096632b854e9458ed21e9a63242de661bc4c9dd1`（`main`） | 计划 Phase 2–3 按需参考/局部复用 | 剔除 UI/社交/云服务；若直接复用须保留原作者版权与 MIT 声明 |
| mindcode | https://github.com/cardillan/mindcode | [`MIT`](https://github.com/cardillan/mindcode/blob/8e34d55c4d2c8143602150941b1d41f501144c49/LICENSE) | 2026-12-28 | `8e34d55c4d2c8143602150941b1d41f501144c49`（`main`） | P2 暂缓按需评估（外部工具/适配器） | 未经明确需求不全面集成 |
| mindustry-ai | https://github.com/yamakajump/mindustry-ai | [`GPL-3.0`](https://github.com/yamakajump/mindustry-ai/blob/f0a7c6a0df0c97af8cda52566fc6f1fe098ffa9c/LICENSE) | 2026-12-28 | `f0a7c6a0df0c97af8cda52566fc6f1fe098ffa9c`（`main`） | P2 仅参考 Headless 评测与回放设计 | 不将本项目改造成 RL 框架 |
| mindustry-ai-arena | https://github.com/rt334/mindustry-ai-arena | [`LicenseRef-MITNC-1.0`（MIT + No Claude）](https://github.com/rt334/mindustry-ai-arena/blob/4da561c2b4e8fd8d5584f5542c07d225fd5f791c/LICENSE) | 2026-12-28 | `4da561c2b4e8fd8d5584f5542c07d225fd5f791c`（`main`） | **仅洁净室设计/接口语义参考（零复制源码）** | **不兼容 `GPL-3.0-only`**：已核对原文，明确对 Excluded Party（含 Anthropic/Claude）零授权且要求衍生作品继续保留排除条款 |
| Mindustry-Autobuild | https://github.com/Parallelopiped/Mindustry-Autobuild | [`CC-BY-NC-SA-4.0`](https://github.com/Parallelopiped/Mindustry-Autobuild/blob/01ced86bb278d20d827229d030dac67f5d5d2670/LICENSE) | 2026-12-28 | `01ced86bb278d20d827229d030dac67f5d5d2670`（`main`） | **仅洁净室算法思想参考（零复制源码）** | **不兼容 `GPL-3.0-only`**：已核对原文，含署名、非商业限制与相同方式共享要求，严禁未经额外许可并入源码 |
| Mindustry-MCP（横向对照） | https://github.com/DeterMination-Wind/Mindustry-MCP | [`MIT`](https://github.com/DeterMination-Wind/Mindustry-MCP/blob/1f894e5c36803af360e8ffa87b8f5fdcfbf4a2d9/LICENSE) | 2026-12-28 | `1f894e5c36803af360e8ffa87b8f5fdcfbf4a2d9`（`main`） | 仅调研对比 | 不直接复制源码 |
| MindustryX（横向对照） | https://github.com/TinyLake/MindustryX | [`GPL-3.0`](https://github.com/TinyLake/MindustryX/blob/84fbcfa1fbfad8233bd8a5545ca6ff6bba6f4fd1/LICENSE) | 2026-12-28 | `84fbcfa1fbfad8233bd8a5545ca6ff6bba6f4fd1`（`main`） | 仅调研对比 | 不直接复制源码 |
| mindustry-mcp（横向对照） | https://github.com/zxsrxt-kebab-case/mindustry-mcp | [`MIT`](https://github.com/zxsrxt-kebab-case/mindustry-mcp/blob/27c6566f69ee2f8c16ba33387d6fb5795d0cc4be/LICENSE) | 2026-12-28 | `27c6566f69ee2f8c16ba33387d6fb5795d0cc4be`（`master`） | 仅调研对比 | 已核实根目录存在 MIT LICENSE；不直接复制源码 |
| AutoDrill-Reworked- | https://github.com/Daniil15DDD/AutoDrill-Reworked- | [`GPL-3.0`](https://github.com/Daniil15DDD/AutoDrill-Reworked-/blob/a01950b4140d22b5ea5f4e4baf68502e62191e00/LICENSE)（与本项目 `GPL-3.0-only` 兼容） | 2026-12-28 | `a01950b4140d22b5ea5f4e4baf68502e62191e00` | **已局部复用并改写（`bridge-mod/src/main/java/mindustrymcp/DrillLayoutEvaluator.java`）** | 原作者 `Pointifix, Daniil15DDD`（据 `mod.hjson`）。仅复用并改写 `src/autodrill/filler/OptimizationDrill.java`（`recursiveMaxSearch`）、`Util.java`（`getConnectedTiles`、`expandArea`、`getBlockRect`、`countOre`）与 `BridgeDrill.java`（`isDrillTile`、`isBridgeTile`）的无 UI 搜索与几何算法段；已彻底剥离全部 UI、HUD、`Core.settings`、`bundle`、`BuildPlan` 自动放置与 `player` 调用，保留版权与 `GPL-3.0-only` 声明及修改说明 |

---

## 四、已从 Git 历史排除的外部资产（干净检出缺口声明）

- **`schematics-library/`（722 个文件，清单记录 `totalValid=721`）**：本地清单标注来源包含 `550w`（22）、`cmdpack`（641）、`pixecoz`（58）三个外部蓝图包。因授权来源尚未逐一核清，已自首次基线提交起通过 `.gitignore` **完全排除出 Git 历史**（本地文件保留）。
- **干净检出影响**（已逐行复核，含 `BRG-01` 合入后行号）：
  - `mcp-server/src/index.ts`：`search_schematic_library` 读取 `catalog.json`（L338–339）、`place_library_schematic` 读取 `catalog.json` 与 `.msch`（L436–437、L447–448）；
  - `scripts/verify-smart-and-library.mjs`（L81–126）依赖上述两个工具，干净检出下会失败；
  - `scripts/smoke-test.mjs` 零引用，**不受影响**；
  - 用户自有合法 `.msch` 可通过 `scripts/SchematicIndexer.java` 本地重建（先确认拥有使用权，输出目录仍被 `.gitignore` 排除）；无蓝图库时普通 `place_schematic`（Base64）仍可使用。
- **后续事项**：正式开源发布前，须核清这三个蓝图包的原始授权，或提供合法的外部获取与使用 `scripts/SchematicIndexer.java` 本地重建说明。

---

## 五、不兼容许可与零复制承诺

- 未经额外书面授权，本项目绝不向 `GPL-3.0-only` 主仓库并入任何 `CC BY-NC-SA`、`LicenseRef-MITNC-1.0`、无许可证或权属不明的代码与资源。
- 如未来确需直接引入任何第三方代码文件，必须在该次变更中同步补全原作者版权声明、许可证全文/SPDX 标识、修改说明及来源 commit SHA。

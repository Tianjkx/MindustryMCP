# 游戏版本兼容矩阵与已知问题清单

> 类别：参考
> 阶段：现行
> 最后更新：2026-12-28
> 关联文档：[THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)、[docs/indexes/third-party-reference-repos.md](../indexes/third-party-reference-repos.md)、[docs/plans/pwr-01-02-gate2.md](../plans/pwr-01-02-gate2.md)、[docs/plans/draft/cam-01-forensics.md](../plans/draft/cam-01-forensics.md)

本文记录 MindustryMCP 已实测核验的软件/依赖兼容矩阵，并如实列出当前全部已知问题、未测缺口与第三方许可禁复用红线。所有路径均采用仓库相对路径或 `<REPO_ROOT>` 占位符。

---

## 一、已核实版本与依赖兼容矩阵

| 组件 | 版本 / 固定引用 | 许可证 | 运行位置 / 约束 | 核验状态与证据 |
| --- | --- | --- | --- | --- |
| **Mindustry** (`server-release.jar` / `Mindustry.jar`) | `v8 (Build 160.9)`（`version.properties`: `number=8 / build=160.9 / modifier=release / type=official`） | `GPL-3.0` | `bridge-mod` `compileOnly` 依赖及本地隔离 `runtime/jars/`；本项目不分发官方 JAR 与美术/音频资源 | **已实测**：`server-release.jar` SHA-256 为 `426719062D280A3C5CEF02A203EA37D708B829873EA8055877932E10A651839D`（内部含上游自带的 `lz4-java`、`jline` 等库） |
| **TooManyItems（TMI）** | `3.3`（固定 SHA `3e24ed55eed48821a55b6ccc5d9e3271c66762e5`） | `GPL-3.0` | **仅 `!Vars.headless` 客户端 `mods/`**，在 `ClientLoadEvent` 后反射读取；**服务端禁装** | **已实测**：在 headless 服务端因 `uiIcon == null` 硬崩（`EXIT=1`）；禁止 UI/OCR 读取；`RecipeItemStack.amount` 为 per-tick 量纲 |
| **Java / Gradle (`bridge-mod`)** | Java `17` + Gradle `9.8.0` | 构建工具 | `bridge-mod/build.gradle.kts` 仅启用内置 `java` 插件与 `compileOnly(files(mindustryJar))` | **已实测**：`compileClasspath` 与 `runtimeClasspath` 均返回 `No dependencies`（**零外部 Maven 传递依赖**） |
| **Node.js** | `>=20` | — | `mcp-server/package.json` 与 `agent-runner/package.json` 的 `engines.node` 约束 | **已核验**：注备选编译器 `mlogjs` 要求 Node `>=22`，当前未接入 |
| **`mcp-server` 传递依赖** | `@modelcontextprotocol/sdk ^1.12.1`、`zod ^3.25.0`、`typescript ^5.8.3`、`@types/node ^22.15.0` | `MIT` / `Apache-2.0` | npm 本地运行与构建 | **已实测审计（2026-12-28）**：`95` runtime 包（`MIT`: 85、`ISC`: 7、`BSD-3-Clause`: 2、`BSD-2-Clause`: 1）+ `3` dev 包（`MIT`: 2、`Apache-2.0`: 1），零缺失、零与 `GPL-3.0-only` 冲突 |
| **`agent-runner` 传递依赖** | `@modelcontextprotocol/sdk ^1.12.1`、`typescript ^5.8.3` | `MIT` / `Apache-2.0` | npm 本地运行与构建 | **已实测审计（2026-12-28）**：`95` runtime 包（`MIT`: 85、`ISC`: 7、`BSD-3-Clause`: 2、`BSD-2-Clause`: 1）+ `3` dev 包（`MIT`: 2、`Apache-2.0`: 1），零缺失、零与 `GPL-3.0-only` 冲突 |
| **`BridgeServer` 网络与隔离边界** | 随主仓 `GPL-3.0-only` | `GPL-3.0-only` | 默认仅绑定 `127.0.0.1` + 常量时间 Token 校验；默认 `godMode=false` 与隔离 `runtime/` | 禁止暴露无鉴权远程接口；测试与开荒严禁触碰用户 Steam 存档 |

---

## 二、已知问题与未测缺口清单

### 2.1 `FactoryStatusReader.java:37` 与 `ProductionStatsTracker.java:149` 仍遍历 `Groups.build`

- **状态**：已知缺陷（待复核修复）。
- **事实依据**：
  - `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java:37` 使用 `for (Building building : Groups.build)` 收集工厂/钻头/生产建筑；
  - `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java:149` 使用 `for (Building building : Groups.build)` 扫描核心（`CoreBlock.CoreBuild`）统计库存；
  - 作为对照，`bridge-mod/src/main/java/mindustrymcp/SpatialHandlers.java` 中的 `getBuildings`（约 L272 起）**已修复改用 `TeamData.buildings`**。
- **影响**：Mindustry 会将空闲休眠的建筑（如传送带等）移出 `Groups.build`，直接遍历可能导致部分休眠建筑漏计。后续需核实生产建筑与核心是否受相同休眠机制影响，并评估统一迁移至 `TeamData.buildings`。

### 2.2 `LOG-01-03` 工业诊断实测中的 5 类 `SKIPPED_NOT_CONSTRUCTED` 缺口

- **状态**：未测缺口（已如实声明跳过，未伪报通过）。
- **事实依据**：在 `scripts/verify-logistics-diagnostics.mjs:17-23`（`godMode=false` 新开 `Ancient Caldera` 生存局）中，以下 5 类诊断因无法稳定构造夹具而显式标记为 **`SKIPPED_NOT_CONSTRUCTED`**：
  1. `MIXED_ITEMS`（混杂物品）
  2. `WRONG_LIQUID`（错误液体）
  3. `BLOCKED_OUTPUT`（输出堵塞）
  4. `MISSING_INPUT`（缺少输入）
  5. `DROP_ZONE`（落点禁建区）
- **后续动作**：需另行设计可控且不违背 `godMode=false` 契约的专用测试存档或分场景夹具以补齐运行时回归。

### 2.3 `PWR-01-02` 断言 `3b` 因零铅开局跳过

- **状态**：部分实测（已按如实边界签核核销，见 [docs/plans/pwr-01-02-gate2.md](../plans/pwr-01-02-gate2.md)）。
- **已实测通过**：`inspect_power_network` 工具注册、会话信封校验，以及 `scripts/verify-logistics-diagnostics.mjs` 断言 `3a`（真实载荷契约 `team/graphCount/powerNetworks/unconnectedPowerBuildings/suspectedSplits`，exit `0`）。
- **未测缺口**：断言 `3b`（在隔离地图中放置未连线电力建筑）因 `Ancient Caldera` 开局零铅跳过（`SKIPPED_CANNOT_PLACE:INSUFFICIENT_RESOURCES`），待带铅测试存档补测。

### 2.4 `CAM-01` 历史波次异常以“根因未定”结案

- **状态**：历史异常**根因未定**；已证实的 3 个代码缺陷已修复。
- **事实依据**：见 [docs/plans/draft/cam-01-forensics.md](../plans/draft/cam-01-forensics.md)。因缺少当时调用序列、日志与 `settings.bin`，无法复原历史上冰冻森林（Serpulo `#64`）的波次异常原因。现存 5 个 `.msav` 文件头均完整可读（格式版本 `13`、build `160`、`winWave: 15`）：`ff-victory`（wave 15）、`sector-serpulo-64`（wave 15）、`sector-serpulo-64-backup`（wave 15）、`mcp-checkpoint`（wave 14）、`mcp-checkpoint-backup`（wave 11）。
- **已证实并修复的 3 个缺陷**：
  1. `CommandAndSaveHandlers.load_save` 原先在 `SaveIO.load(file)` 后无条件调用 `Vars.logic.play()`，字节码确认可能重置 `wavetime`、`GameStats` 与核心初始物资；
  2. 4 个战役脚本曾误传 `{ name }` 而非服务端读取的 `{ slot }` 参数，导致写入默认槽位；
  3. 3 个脚本判胜漏查 `spawner.isSpawning()`，存在提前误报 `CAPTURED` 风险。
- **红线重申**：严禁篡改波次计数、强跳波次或注入资源伪造通关。

### 2.5 `schematics-library/` 外部授权未核清（已排除出 Git 历史）

- **状态**：已物理隔离于 `.gitignore`，干净检出下缺失（本地文件保留）。
- **规模与来源**：共 **722 个文件**，本地清单记录 `totalValid=721`，标注来源包含 `550w`（22）、`cmdpack`（641）、`pixecoz`（58）三个外部蓝图包。
- **干净检出影响**：
  - `search_schematic_library` 与 `place_library_schematic` 会读取 `schematics-library/catalog.json` 与 `.msch` 文件，缺库时会返回明确错误与重建指引；
  - `scripts/verify-smart-and-library.mjs` 依赖上述两个工具，在干净检出下会失败；
  - `scripts/smoke-test.mjs` 对蓝图库零引用，**不受影响**；
  - 无蓝图库时，普通 `place_schematic`（Base64 字符串模式）仍可正常使用。
- **本地重建**：确认拥有合法使用权后，可将自有 `.msch` 按来源放入 `.local/schematic-sources/<来源名>/`，配合 JDK 17 与匹配版本的 `runtime/jars/server-release.jar` 运行 `scripts/SchematicIndexer.java` 重建到新目录（输出目录仍由 `.gitignore` 排除，索引器不负责版权审核）。

### 2.6 第三方许可红线与禁复用清单

| 仓库 | 固定 SHA / 许可证 | 处置红线 |
| --- | --- | --- |
| **MaxRateCalculator** | SHA `909b731f020b59dd0216c5d22015b44fdb3a04c6`（**固定树缺 `LICENSE`**） | 许可未核清（此前“GPL-3.0 初筛”已证伪），**严禁复制或复用任何源码** |
| **mindustry-ai-arena** | SHA `4da561c2b4e8fd8d5584f5542c07d225fd5f791c`（**`LicenseRef-MITNC-1.0`**） | 含对 Excluded Party（含 Anthropic/Claude）零授权与传递排除条款，与 `GPL-3.0-only` 不兼容，**严禁复制源码**，仅允许洁净室设计/接口语义参考 |
| **Mindustry-Autobuild** | SHA `01ced86bb278d20d827229d030dac67f5d5d2670`（**`CC-BY-NC-SA-4.0`**） | 含署名、非商业限制与相同方式共享条款，与 `GPL-3.0-only` 不兼容，**严禁复制源码**，仅允许洁净室算法思想参考 |

> 注：兼容许可仓库（如已局部复用并改写无 UI 几何/搜索算法的 `AutoDrill-Reworked-`，`GPL-3.0-only`，SHA `a01950b4140d22b5ea5f4e4baf68502e62191e00`）的完整署名与修改范围统一见 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)。

---

## 三、发布前待复核事项

1. 正式开源发布前，复核 `mcp-server` 与 `agent-runner` 发布产物中的第三方许可证声明汇总；
2. 逐一核清 `schematics-library/` 中三个外部蓝图包的原始授权，或提供合法的外部获取与本地重建流程；
3. 补齐 `FactoryStatusReader` / `ProductionStatsTracker` 休眠建筑核查、`LOG-01-03` 的 5 类未构造夹具及 `PWR-01-02` 断言 `3b` 的带铅测试存档验证。

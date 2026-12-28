# 可复现构建与干净检出验证说明

> 类别：指南
> 阶段：现行
> 最后更新：2026-12-28
> 许可状态：`GPL-3.0-only`（见 [LICENSE](../../LICENSE) 与 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)）
> 关联文档：[快速开始](quickstart.md) ｜ [兼容矩阵与已知问题](../reference/compatibility-and-known-issues.md) ｜ [开源前最终审计报告](../audits/pre-release-audit.md)

本文提供 MindustryMCP 从**干净 Git 检出**开始的固定工具链要求、确定性构建与验证命令、以及已知干净检出缺口说明。所有命令示例均使用仓库根目录 `<REPO_ROOT>` 占位符，不含任何本机绝对路径或凭据。

---

## 一、固定工具链与外部依赖要求

| 组件 | 固定 / 最低版本 | 用途 | 校验依据与说明 |
| --- | --- | --- | --- |
| **Java JDK** | **Java 17** | 编译 `bridge-mod/` 与 `scripts/SchematicIndexer.java` | `bridge-mod/build.gradle.kts` 固定 `sourceCompatibility`、`targetCompatibility` 与 `options.release = 17` |
| **Gradle** | **Gradle `9.8.0`**（本机 `PATH` 安装） | 构建与自检 `bridge-mod/` | 仓库**未内置 `gradlew` wrapper**；仅启用内置 `java` 插件，`compileClasspath` 与 `runtimeClasspath` 均无外部 Maven 传递依赖 |
| **Node.js / npm** | **Node `>=20`** | 安装、编译、运行与测试 `mcp-server/` 与 `agent-runner/` | 两者 `package.json` 均声明 `"engines": { "node": ">=20" }`；锁定依赖见各自 `package-lock.json` |
| **Python** | **Python `>=3.8`** | 运行 `tools/data/*.py` 治理、模型策略与文档同步自检 | 仅使用 Python 标准库（本机验证版本为 `3.8.10`） |
| **PowerShell（Windows）** | **PowerShell 7（`pwsh`）** | 运行 `scripts/deploy-mod.ps1`、`scripts/start-server.ps1`、`scripts/start-client.ps1` | 须使用 PowerShell 7（`Core`）；不兼容 Windows PowerShell 5.1 |
| **官方 Mindustry 服务端 JAR** | **`v8 (Build 160.9)`** | `bridge-mod` `compileOnly` / `testCompileOnly` 编译依赖及本地隔离无头运行时 | **本项目不分发**。请自行从官方发布页（[Anuken/Mindustry](https://github.com/Anuken/Mindustry)）获取并放入 `<REPO_ROOT>/runtime/jars/server-release.jar` |
| **官方 Mindustry 客户端 JAR（可选）** | **`v8 (Build 160.9)`** | 可视化桌面客户端、独立测试账号与 `capture_viewport` 回归 | **本项目不分发**。放入 `<REPO_ROOT>/runtime/jars/Mindustry.jar` |

### `server-release.jar` 参考校验信息

据 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) 与 [兼容矩阵](../reference/compatibility-and-known-issues.md) 实测记录，构建期基准 JAR 信息如下：

- `version.properties`：`number=8 / build=160.9 / modifier=release / type=official`
- **SHA-256**：`426719062D280A3C5CEF02A203EA37D708B829873EA8055877932E10A651839D`
- `bridge-mod/plugin.hjson` 声明：`version: "0.1.0"`、`minGameVersion: 160.3`、`java: true`、`hidden: true`

可在 PowerShell 7 中自行校验：

```powershell
Get-FileHash -Algorithm SHA256 runtime/jars/server-release.jar
```

或在 POSIX Shell 中校验：

```bash
sha256sum runtime/jars/server-release.jar
```

可通过环境变量或 Gradle 属性覆盖默认路径：

- `-PmindustryJar=<JAR_PATH>`：覆盖 `bridge-mod` Gradle 编译依赖路径；
- `MINDUSTRY_SERVER_JAR`：覆盖 `mcp-server` 启动隔离服务端时的 JAR 路径；
- `MINDUSTRY_CLIENT_JAR`：覆盖 `mcp-server` 启动隔离客户端时的 JAR 路径。

---

## 二、干净检出完整构建与验证流程

> **隔离与拟真红线**：严禁触碰用户 Steam 存档或已有第三方 Mod；默认保持 `godMode=false`；**严禁**将 `TooManyItems-3.3.jar` 放入服务端 `mods/`（已实测在 headless 服务端因 `uiIcon == null` 硬崩）。

### 1. 构建并校验 Java Bridge 插件（`bridge-mod/`）

前提：已准备好 `runtime/jars/server-release.jar` 且本机 `PATH` 可用 `gradle`（推荐 `9.8.0`）。

```powershell
# 离线构建 + TMI 兼容性回归自检（check 任务自动依赖 tmiSelfCheck，不加载外部 TMI JAR）
gradle -p bridge-mod --offline check jar
```

- 首次在无 Gradle 缓存的干净环境中运行，可先去掉 `--offline` 执行 `gradle -p bridge-mod check jar`。
- 如需指定自定义 JAR 路径：`gradle -p bridge-mod --offline -PmindustryJar=<JAR_PATH> check jar`。
- 构建产物：`<REPO_ROOT>/bridge-mod/build/libs/mindustry-mcp-bridge.jar`
- 部署至隔离运行目录（可选）：

```powershell
pwsh -NoLogo -NoProfile -File scripts/deploy-mod.ps1 -Target all   # 可选：all | server | client
```

### 2. 安装、编译与测试 MCP Server（`mcp-server/`）

```powershell
cd mcp-server
npm ci                  # 使用 package-lock.json 锁定版本进行可复现安装（或 npm install）
npm run typecheck       # TypeScript 类型检查（tsc --noEmit -p tsconfig.json）
npm run build           # 编译产物至 mcp-server/dist/index.js
npm test                # 运行单元测试（node --test test/*.test.mjs）
cd ..
```

- 依赖范围：`@modelcontextprotocol/sdk ^1.12.1`、`zod ^3.25.0`、`typescript ^5.8.3`、`@types/node ^22.15.0`。
- 入口产物：`<REPO_ROOT>/mcp-server/dist/index.js`。

### 3. 安装、编译与测试 Agent Runner（`agent-runner/`）

```powershell
cd agent-runner
npm ci                  # 使用 package-lock.json 锁定版本进行可复现安装（或 npm install）
npm run build           # 编译产物至 agent-runner/dist/index.js
npm test                # 运行单元测试（node --test tests/*.test.mjs）
cd ..
```

- 依赖范围：`@modelcontextprotocol/sdk ^1.12.1`、`typescript ^5.8.3`。
- 若需连接外部 OpenAI 兼容 API 或本地 Ollama，仅复制模板生成被 `.gitignore` 忽略的本地配置：

```powershell
Copy-Item agent-runner/.env.example agent-runner/.env
```

### 4. 治理与文档同步工具自测（`tools/data/`）

无需 `runtime/` 或 `node_modules/`，可在任意干净检出直接运行：

```powershell
python -B tools/data/doc_sync_common.py --selftest
python -B tools/data/gen_agent_model_policy.py --selftest --check
python -B tools/data/task_dispatch.py --selftest
python -B tools/data/task_dispatch.py --check --ready --conflicts
```

四条命令均应返回退出码 `0`。

### 5. 隔离端到端验证与评测脚本

前提：已完成第 1–2 步构建并备好 `runtime/jars/server-release.jar`。

#### 5.1 核心端到端烟雾测试（不依赖 `schematics-library/`）

```powershell
$env:MINDUSTRY_GAME_PORT = "16567"
node scripts/smoke-test.mjs
```

POSIX Shell：

```bash
MINDUSTRY_GAME_PORT=16567 node scripts/smoke-test.mjs
```

说明：通过 stdio 拉起 `mcp-server/dist/index.js`，使用隔离无头服务端验证 `godMode=false`、权限门禁、感知/建造/切图/存档闭环，并自动清理临时存档与进程；**零引用 `schematics-library/`**。

#### 5.2 评测任务集干跑与对照校验（不需外部 LLM API）

```powershell
node scripts/run-eval-suite.mjs --suite evaluation/tasks/level1-3-industrial.json --mode dry-run --profile atomic
```

`scripts/compare-eval-runs.mjs` 仅接受 JSON/JSONL 输入（拒绝 Markdown），强制校验 `toolProfile`、`model`、`sector` 一致且零 `godModeTainted=true`。

#### 5.3 其他专项隔离脚本（按需）

- `scripts/verify-logistics-diagnostics.mjs`：物流与电网诊断回归（含 5 类 `SKIPPED_NOT_CONSTRUCTED` 与 `PWR-01-02` 断言 `3b` 已知缺口，详见 [兼容矩阵](../reference/compatibility-and-known-issues.md)）；
- `scripts/verify-knowledge-contract.mjs`：知识契约核验；
- `scripts/verify-agent-runner.mjs`：`agent-runner` 联调验证；
- `scripts/verify-client.mjs` / `scripts/verify-coop-client.mjs`：需备好 `runtime/jars/Mindustry.jar` 的隔离客户端验证；
- `scripts/verify-smart-and-library.mjs`：**依赖本地 `schematics-library/`**（干净检出下会失败，见第三节）。

---

## 三、干净检出已知缺口：`schematics-library/` 排除与重建

### 1. 排除原因

`schematics-library/`（本地 722 个文件，清单记录 `totalValid=721`，标注来源 `550w` 22 / `cmdpack` 641 / `pixecoz` 58）因外部蓝图包原始授权尚未逐一核清，已自首次基线提交起通过 `.gitignore` **完全排除出 Git 历史**，本地开发机保留副本，干净检出不包含该目录。

### 2. 对干净检出的实际影响

| 组件 / 脚本 | 干净检出行为 |
| --- | --- |
| `mcp-server/src/index.ts`：`search_schematic_library`（L361 起） | 读取 `schematics-library/catalog.json`（L20、L45）；缺库时抛明确错误并附重建指引 |
| `mcp-server/src/index.ts`：`place_library_schematic`（L463 起） | 读取 `catalog.json` 及对应 `.msch`；缺库时抛明确错误并附重建指引 |
| `scripts/verify-smart-and-library.mjs`（L81–126） | 依赖上述两个工具，**干净检出下会失败** |
| `scripts/smoke-test.mjs` | 对 `schematics-library/` **零引用，不受影响** |
| `place_schematic`（Base64 接口） | **不受影响**，无需蓝图库即可直接传入 Base64 蓝图字符串放置 |

### 3. 本地重建方法（仅限用户自有合法 `.msch`）

先确认你对目标 `.msch` 文件拥有合法使用权，按来源名放入 `.local/schematic-sources/<来源名>/`（第一层目录名会被写入来源字段），使用 JDK 17 与匹配版本的 `runtime/jars/server-release.jar` 输出至新的暂存目录：

```powershell
$serverJar = "runtime/jars/server-release.jar"
$classDir = ".local/schematic-indexer-classes"
New-Item -ItemType Directory -Force -Path ".local", $classDir, ".local/schematic-sources" | Out-Null
if (-not (Test-Path $serverJar)) { throw "请先准备与项目 Mindustry 版本匹配的 server-release.jar。" }

$indexerOutput = Join-Path ".local" ("schematic-library-rebuild-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $indexerOutput | Out-Null

javac -cp $serverJar -d $classDir "scripts/SchematicIndexer.java"
if ($LASTEXITCODE -ne 0) { throw "javac 编译 SchematicIndexer 失败。" }
java -cp "$serverJar;$classDir" SchematicIndexer ".local/schematic-sources" $indexerOutput
if ($LASTEXITCODE -ne 0) { throw "SchematicIndexer 运行失败。" }
```

检查暂存目录生成的 `catalog.json` 与 `msch/` 后，再手动安装到 `<REPO_ROOT>/schematics-library/`。不要直接将现有 `schematics-library/` 作为输出目录覆盖；`scripts/SchematicIndexer.java` 仅负责解析与索引，不审核版权或授权。

---

## 四、干净检出验证边界说明

- **可仅凭 Git 仓库直接验证**：`tools/data/*.py` 全部治理自测、Git 历史隐私/路径/合规审计。
- **需联网执行 `npm ci` 后验证**：`mcp-server` 与 `agent-runner` 的编译与单元测试（隔离 worktree 不含 `node_modules/`）。
- **需本地准备 `runtime/jars/server-release.jar` 与 `gradle` 后验证**：`bridge-mod` 构建、`tmiSelfCheck` 以及 `scripts/smoke-test.mjs` 等端到端脚本。
- **本次终审收尾环境（干净隔离 worktree）实测记录**：详见 [docs/audits/pre-release-audit.md](../audits/pre-release-audit.md) 的终态构建与自测章节，未在当前工作树执行的构建项均按实标注原因与历史实测来源，严禁伪报重新执行。

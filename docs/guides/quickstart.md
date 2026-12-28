# 快速开始、安装教程与 MCP 客户端配置说明

> 类别：指南
> 阶段：现行
> 最后更新：2026-12-28
> 语言 / Language：[简体中文](quickstart.md) | [English](quickstart.en.md)
> 返回入口：[README.md](../../README.md) ｜ 许可声明：[LICENSE](../../LICENSE) · [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)

本文面向**本地开发者与测试用户**，提供 MindustryMCP 的完整环境准备、隔离运行时初始化、构建验证、蓝图库缺省处理、MCP 客户端配置与常见问题排查指南。

> **重要说明**：项目当前仅处于**本地开发阶段**（许可证为 `GPL-3.0-only`），尚未正式开源发布。所有示例均使用 `<REPO_ROOT>` 作为仓库根目录占位符，请替换为你的本地克隆路径，切勿将本机绝对路径、私人邮箱、Token、密钥或真实会话 UUID 写入仓库。

---

## 一、环境要求

| 组件 | 版本要求 | 说明 |
|---|---|---|
| **Java JDK** | Java 17 | 编译 `bridge-mod/`（`sourceCompatibility` / `targetCompatibility` / `options.release = 17`）及 `scripts/SchematicIndexer.java` |
| **Gradle** | 本机已安装 `gradle` | 仓库未内置 `gradlew` wrapper；`bridge-mod/` 仅使用内置 `java` 插件，**零外部 Maven 传递依赖** |
| **Node.js & npm** | Node `>=20` | 用于构建和运行 `mcp-server/` 与 `agent-runner/`（两者 `package.json` 均声明 `"engines": { "node": ">=20" }`） |
| **Python（可选）** | Python `>=3.8` | 仅用于运行 `tools/data/*.py` 治理与文档同步自检脚本 |
| **PowerShell（Windows）** | PowerShell 7（`pwsh`） | 运行 `scripts/deploy-mod.ps1`、`scripts/start-server.ps1`、`scripts/start-client.ps1` 等辅助脚本 |
| **官方 Mindustry JAR** | **v8 (Build 160.9)** | 必选 `runtime/jars/server-release.jar`；如需可视化桌面客户端，另准备 `runtime/jars/Mindustry.jar` |

### 准备官方隔离 JAR（本项目不分发）

MindustryMCP **不会**随仓库分发任何官方游戏 JAR。请自行从官方发布页（[Anuken/Mindustry](https://github.com/Anuken/Mindustry)）获取 **v8 Build 160.9**，并放入隔离目录：

```text
<REPO_ROOT>/runtime/jars/server-release.jar   # 必选：无头服务端与编译期 compileOnly 依赖
<REPO_ROOT>/runtime/jars/Mindustry.jar        # 可选：桌面客户端（视觉截图/独立测试号）
```

> 参考校验值（据 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) 实测记录）：
> - `version.properties`：`number=8 / build=160.9 / modifier=release / type=official`
> - `server-release.jar` SHA-256：`426719062D280A3C5CEF02A203EA37D708B829873EA8055877932E10A651839D`
> - `bridge-mod/plugin.hjson` 声明 `minGameVersion: 160.3`。

也可以通过环境变量或 Gradle 属性覆盖默认 JAR 路径：
- `MINDUSTRY_SERVER_JAR`：覆盖 `mcp-server` 启动的服务端 JAR 路径
- `MINDUSTRY_CLIENT_JAR`：覆盖 `mcp-server` 启动的客户端 JAR 路径
- `-PmindustryJar=<path>`：覆盖 `bridge-mod` Gradle 编译期依赖路径

---

## 二、隔离与安全红线（必读）

1. **严禁触碰 Steam 存档与用户 Mod**：
   - 所有开发、联机与测试一律在仓库内已 gitignore 的 `runtime/` 目录下进行：
     - 服务端工作目录：`<REPO_ROOT>/runtime/server/`
     - 客户端隔离 `APPDATA`：`<REPO_ROOT>/runtime/client-data/`
     - Bridge 自动发现文件：`runtime/server/config/mindustry-mcp/bridge-info.json` 与 `runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json`
2. **默认拟真模式（`godMode=false`）**：
   - `BridgeServer`、`scripts/start-server.ps1`、`scripts/start-client.ps1` 与 `launch_server` / `launch_client` 默认均为 `godMode=false`。
   - 仅在调试或单测验证权限门禁时显式开启 `godMode=true`；禁止将开启作弊/跳波/注入资源的对局混入拟真评测结果。
3. **严禁将 `TooManyItems-3.3.jar` 放进服务端 `mods/`**：
   - 实测 `TooManyItems 3.3` 在 headless 服务端会因 `uiIcon == null` 直接崩退（`EXIT=1`）。TMI 仅限 `!Vars.headless` 的隔离桌面客户端使用。
4. **本地监听与凭据保密**：
   - `BridgeServer` 默认仅绑定 `127.0.0.1` 并生成随机鉴权 Token 写入 `bridge-info.json`；禁止暴露无鉴权远程接口，禁止提交 `.local/`、`agent-runner/.env` 或 `bridge-info.json`。
5. **评测轨道隔离**：
   - 权威工具分类见 [schemas/tool-profiles.json](../../schemas/tool-profiles.json)；评测时请严格区分 `atomic` / `computed` / `macro` 三轨，禁止混算。

---

## 三、构建与验证命令

以下命令在 `<REPO_ROOT>` 下执行，均对齐仓库当前实际脚本与配置。

### 1. 构建并校验 Java Bridge 插件（`bridge-mod/`）

```powershell
# 离线构建 + 自检（check 任务自动包含 tmiSelfCheck，验证不依赖外部 TMI JAR 的兼容性回归）
gradle -p bridge-mod --offline check jar
```

- 构建产物：`<REPO_ROOT>/bridge-mod/build/libs/mindustry-mcp-bridge.jar`
- 如果本机 Gradle 缓存尚未初始化，可去掉 `--offline` 执行一次 `gradle -p bridge-mod check jar`。
- 如需自定义 `server-release.jar` 位置：`gradle -p bridge-mod --offline -PmindustryJar=<JAR_PATH> check jar`。
- 部署到隔离目录（可选；`mcp-server` 的 `launch_server`/`launch_client` 与 `scripts/start-*.ps1` 也会自动同步拷贝）：

```powershell
pwsh -File scripts/deploy-mod.ps1 -Target all     # 可选：all | server | client
```

### 2. 安装、编译与测试 TypeScript MCP Server（`mcp-server/`）

```powershell
cd mcp-server
npm install
npm run typecheck
npm run build
npm test
cd ..
```

- 入口产物：`<REPO_ROOT>/mcp-server/dist/index.js`

### 3. 安装、编译与测试 Agent Runner（`agent-runner/`，可选）

```powershell
cd agent-runner
npm install
npm run build
npm test
cd ..
```

如需直接用任意 OpenAI 兼容 API（DeepSeek、OpenRouter、Qwen、vLLM 或本地 Ollama）驱动 AI 进服：

```powershell
cd agent-runner
Copy-Item .env.example .env   # 编辑填入 OPENAI_BASE_URL / OPENAI_API_KEY / MODEL
npm start
```

### 4. 运行端到端烟雾测试（`scripts/smoke-test.mjs`）

`smoke-test.mjs` 会通过 stdio 拉起 `mcp-server/dist/index.js`，自动启动隔离无头服务端、校验 `godMode=false` 隔离与权限门禁、动态选取一张支持 `survival` 的默认地图验证感知/建造/切图/存档闭环，并在结束时自动清理临时存档与进程。

建议通过 `MINDUSTRY_GAME_PORT=16567` 指定独立游戏端口，避免与本机默认 `6567` 端口（例如正在运行的 Steam 客户端或常驻服务端）冲突：

**PowerShell 7（Windows）：**

```powershell
$env:MINDUSTRY_GAME_PORT = "16567"
node scripts/smoke-test.mjs
```

**POSIX Shell（macOS / Linux / Git Bash）：**

```bash
MINDUSTRY_GAME_PORT=16567 node scripts/smoke-test.mjs
```

> 注：`smoke-test.mjs` 不依赖 `schematics-library/`，干净检出下即可运行。

### 5. 治理与文档门禁自检（可选）

```powershell
python -B tools/data/doc_sync_common.py --selftest
python -B tools/data/gen_agent_model_policy.py --selftest --check
python -B tools/data/task_dispatch.py --selftest
python -B tools/data/task_dispatch.py --check --ready --conflicts
```

---

## 四、`schematics-library/` 缺省说明与本地重建

干净检出**不包含** `schematics-library/`。原因：本地历史蓝图包包含多个外部来源，授权尚未逐一核清，因此已自首次基线提交起通过 `.gitignore` 排除出 Git 历史（详见 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)）。

### 缺省影响

- `search_schematic_library`、`place_library_schematic` 会提示缺少 `catalog.json` 并附带重建指引；
- `scripts/verify-smart-and-library.mjs` 依赖上述两个工具，在缺库时会失败；
- **`scripts/smoke-test.mjs` 零引用，不受影响**；
- **替代用法**：无需蓝图库也可直接调用普通 **`place_schematic`** 工具传入 Base64 蓝图字符串。

### 使用自有合法蓝图本地重建

先确认你对目标 `.msch` 文件拥有合法使用权，然后按来源名放入 `.local/schematic-sources/<来源名>/`（第一层子目录名会被记录为来源字段），使用 JDK 17 与 `runtime/jars/server-release.jar` 输出到新的暂存目录：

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

检查暂存目录生成的 `catalog.json` 与 `msch/` 后，再手动安装到 `<REPO_ROOT>/schematics-library/`。不要直接将现有 `schematics-library/` 作为输出目录覆盖。`SchematicIndexer.java` 仅负责解析与索引，不审核版权或授权。

---

## 五、通用 MCP 客户端配置示例

MindustryMCP 使用标准 **stdio MCP** 传输协议，适用于 Claude Desktop、Cursor、Cline、Codex 等任意支持 MCP 的客户端。以下示例仅使用 `<REPO_ROOT>` 占位符——配置到本机客户端时请替换为你的本地仓库路径：

### 基础配置（推荐默认拟真模式）

```json
{
  "mcpServers": {
    "mindustry": {
      "command": "node",
      "args": ["<REPO_ROOT>/mcp-server/dist/index.js"]
    }
  }
}
```

### 进阶配置（自定义端口与环境变量）

```json
{
  "mcpServers": {
    "mindustry": {
      "command": "node",
      "args": ["<REPO_ROOT>/mcp-server/dist/index.js"],
      "env": {
        "MINDUSTRY_GAME_PORT": "16567",
        "MINDUSTRY_SERVER_JAR": "<REPO_ROOT>/runtime/jars/server-release.jar",
        "MINDUSTRY_CLIENT_JAR": "<REPO_ROOT>/runtime/jars/Mindustry.jar"
      }
    }
  }
}
```

常用可选环境变量：

| 变量 | 默认值 / 行为 | 说明 |
|---|---|---|
| `MINDUSTRY_GAME_PORT` | 服务端默认 `6567` | 覆盖 `launch_server` 托管的游戏端口（如 `16567`），防止端口冲突 |
| `MINDUSTRY_SERVER_JAR` | `<REPO_ROOT>/runtime/jars/server-release.jar` | 自定义无头服务端 JAR 路径 |
| `MINDUSTRY_CLIENT_JAR` | `<REPO_ROOT>/runtime/jars/Mindustry.jar` | 自定义桌面客户端 JAR 路径 |
| `MINDUSTRY_MCP_BRIDGE_FILE` | 自动扫描 `runtime/server/...` 与 `runtime/client-data/...` | 显式指定要连接的 `bridge-info.json` 路径 |
| `MINDUSTRY_MCP_PORT` | `0`（随机空闲端口） | 指定 Bridge 本地 TCP 监听端口（仍仅绑定 `127.0.0.1`） |
| `MINDUSTRY_MCP_GOD_MODE` | `false` | 控制手动启动脚本时的初始 `godMode`（评测与正常游玩保持 `false`） |
| `JAVA_HOME` | 使用 `PATH` 中的 `java` | 指定 JDK 17 目录 |

> **提示**：配置前请确保已运行 `npm run build` 生成 `<REPO_ROOT>/mcp-server/dist/index.js` 以及 `gradle -p bridge-mod --offline check jar` 生成 `<REPO_ROOT>/bridge-mod/build/libs/mindustry-mcp-bridge.jar`。

---

## 六、人类与 AI 联机实测步骤

1. 启动纯净隔离无头服务端（默认监听 `6567`，插件 `hidden: true`，人类客户端无需安装 Mod）：
   ```powershell
   pwsh -File scripts/start-server.ps1
   ```
2. 在已配置 MindustryMCP 的 AI 客户端中，调用 `ping_bridge` 确认连通，再调用 `load_map`（例如 `Ground Zero` 或 `Ancient Caldera`，`mode: "survival"`）。
3. 打开你的 Steam Mindustry 客户端，或另启隔离测试客户端：
   ```powershell
   pwsh -File scripts/start-client.ps1
   ```
4. 在游戏中选择 **多人游戏 → 添加服务器 → `127.0.0.1`**，进入后即可与 AI 同图联机并通过聊天协作。

---

## 七、常见问题排查

- **找不到 `server-release.jar`**：确认官方 v8 Build 160.9 的 `server-release.jar` 已放在 `<REPO_ROOT>/runtime/jars/`，或已通过 `-PmindustryJar=...` / `MINDUSTRY_SERVER_JAR` 正确指定。
- **`gradle` 命令不存在**：仓库未内置 `gradlew`，请先安装 Gradle 并确保其位于 `PATH`；若离线环境缺缓存，请联网执行一次无 `--offline` 的 `gradle -p bridge-mod check jar`。
- **端口 `6567` 被占用**：关闭已有 Mindustry 服务端/主机，或在测试与 MCP 配置中设置 `MINDUSTRY_GAME_PORT=16567`。
- **服务端启动即崩退（`EXIT=1`）**：检查 `<REPO_ROOT>/runtime/server/config/mods/`，确认**未放入** `TooManyItems-3.3.jar` 或其他依赖客户端 UI 的 Mod；用 `get_runtime_logs` 查看最近日志。
- **提示 `catalog.json` 不存在**：属于干净检出的预期行为（`schematics-library/` 未入库）；请改用 `place_schematic`（Base64）或按第四节使用自有合法 `.msch` 本地重建。
- **MCP 无法连接 Bridge**：检查 `runtime/server/config/mindustry-mcp/bridge-info.json`（或客户端对应路径）是否存在且进程仍在运行；确认未通过 `MINDUSTRY_MCP_BRIDGE_FILE` 指向过期文件。

---

## 八、许可与发布说明

- 本项目遵循 **`GPL-3.0-only`**（完整文本见 [LICENSE](../../LICENSE)）。
- 第三方依赖、上游参考边界与洁净室红线见 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)。
- 当前版本仍处于**本地开发阶段**，尚未正式发布；如需参与协作，请先阅读根目录 [AGENTS.md](../../AGENTS.md)。

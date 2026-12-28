# Quickstart, Installation & MCP Client Configuration

> Category: Guide
> Stage: Active
> Last Updated: 2026-12-28
> Language / 语言：[English](quickstart.en.md) | [简体中文](quickstart.md)
> Back to Overview: [README.en.md](../../README.en.md) | License: [LICENSE](../../LICENSE) · [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)

This guide covers prerequisites, isolated runtime setup, build and verification commands, optional schematic library handling, generic MCP client configuration, and troubleshooting for **MindustryMCP**.

> **Status notice**: MindustryMCP is licensed under **`GPL-3.0-only`** and is currently in **local development only** (not yet formally released). Every example uses `<REPO_ROOT>` as a placeholder for your local checkout path. Never commit personal absolute paths, private email addresses, tokens, API keys, or real session UUIDs.

---

## 1. Prerequisites

| Component | Requirement | Notes |
|---|---|---|
| **Java JDK** | Java 17 | Required to compile `bridge-mod/` (`options.release = 17`) and `scripts/SchematicIndexer.java` |
| **Gradle** | Local `gradle` binary | No `gradlew` wrapper is bundled; `bridge-mod/` uses only the built-in `java` plugin (**zero external Maven transitive dependencies**) |
| **Node.js & npm** | Node `>=20` | Required for `mcp-server/` and `agent-runner/` (`"engines": { "node": ">=20" }`) |
| **Python (optional)** | Python `>=3.8` | Only needed for governance and doc-sync self-checks under `tools/data/` |
| **PowerShell (Windows)** | PowerShell 7 (`pwsh`) | Required for helper scripts (`deploy-mod.ps1`, `start-server.ps1`, `start-client.ps1`) |
| **Official Mindustry JARs** | **v8 (Build 160.9)** | `runtime/jars/server-release.jar` is required; `runtime/jars/Mindustry.jar` is optional (desktop client / viewport capture) |

### Placing the Official Isolated JARs (Not Distributed)

MindustryMCP does **not** redistribute official Mindustry JARs. Download **v8 Build 160.9** directly from [Anuken/Mindustry](https://github.com/Anuken/Mindustry) and place it into the gitignored `runtime/jars/` folder:

```text
<REPO_ROOT>/runtime/jars/server-release.jar   # Required: headless server & compileOnly dependency
<REPO_ROOT>/runtime/jars/Mindustry.jar        # Optional: desktop client (visual capture / test account)
```

> Verified metadata recorded in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md):
> - `version.properties`: `number=8 / build=160.9 / modifier=release / type=official`
> - `server-release.jar` SHA-256: `426719062D280A3C5CEF02A203EA37D708B829873EA8055877932E10A651839D`
> - `bridge-mod/plugin.hjson` declares `minGameVersion: 160.3`.

You can override the default JAR paths with `MINDUSTRY_SERVER_JAR`, `MINDUSTRY_CLIENT_JAR`, or Gradle property `-PmindustryJar=<JAR_PATH>`.

---

## 2. Isolation & Safety Rules (Read First)

1. **Never touch Steam saves or user mod folders**:
   - All development, co-op tests, and smoke tests run inside the gitignored `runtime/` directory:
     - Server working directory: `<REPO_ROOT>/runtime/server/`
     - Client isolated `APPDATA`: `<REPO_ROOT>/runtime/client-data/`
     - Bridge discovery files: `runtime/server/config/mindustry-mcp/bridge-info.json` and `runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json`
2. **Realistic mode by default (`godMode=false`)**:
   - `BridgeServer`, `scripts/start-server.ps1`, `scripts/start-client.ps1`, and `launch_server` / `launch_client` all default to `godMode=false`.
   - Enable `godMode=true` only when explicitly debugging or checking permission gates. Never mix `godMode`-tainted runs into realistic benchmark results.
3. **Never put `TooManyItems-3.3.jar` inside a server `mods/` directory**:
   - Verified behavior: TMI `3.3` crashes headless servers on startup (`EXIT=1`, `uiIcon == null`). It may only be used on non-headless (`!Vars.headless`) isolated desktop clients.
4. **Localhost binding and secrets**:
   - `BridgeServer` binds strictly to `127.0.0.1` and writes a random auth token to `bridge-info.json`. Do not expose unauthenticated remote endpoints, and never commit `.local/`, `agent-runner/.env`, or `bridge-info.json`.
5. **Strict evaluation track separation**:
   - Keep `atomic`, `computed`, and `macro` runs separated according to [schemas/tool-profiles.json](../../schemas/tool-profiles.json).

---

## 3. Build & Verification Commands

Run the following commands from `<REPO_ROOT>`.

### 1. Build and Check the Java Bridge Plugin (`bridge-mod/`)

```powershell
# Offline check + JAR build (`check` includes `tmiSelfCheck` without loading an external TMI JAR)
gradle -p bridge-mod --offline check jar
```

- Output JAR: `<REPO_ROOT>/bridge-mod/build/libs/mindustry-mcp-bridge.jar`
- If your local Gradle cache has not been populated yet, drop `--offline` once.
- To specify a custom server JAR: `gradle -p bridge-mod --offline -PmindustryJar=<JAR_PATH> check jar`.
- Optional manual deploy (`launch_server`, `launch_client`, and `start-*.ps1` also copy the JAR automatically):

```powershell
pwsh -File scripts/deploy-mod.ps1 -Target all     # all | server | client
```

### 2. Install, Build & Test the TypeScript MCP Server (`mcp-server/`)

```powershell
cd mcp-server
npm install
npm run typecheck
npm run build
npm test
cd ..
```

- Entrypoint: `<REPO_ROOT>/mcp-server/dist/index.js`

### 3. Install, Build & Test the Agent Runner (`agent-runner/`, Optional)

```powershell
cd agent-runner
npm install
npm run build
npm test
cd ..
```

To drive an autonomous player with any OpenAI-compatible API (DeepSeek, OpenRouter, Qwen, vLLM, or local Ollama):

```powershell
cd agent-runner
Copy-Item .env.example .env   # Fill in OPENAI_BASE_URL / OPENAI_API_KEY / MODEL
npm start
```

### 4. Run the End-to-End Smoke Test (`scripts/smoke-test.mjs`)

`smoke-test.mjs` launches `mcp-server/dist/index.js` over stdio, starts an isolated headless server with `godMode=false`, verifies environment isolation and cheat-mode gates, dynamically picks a default map that supports `survival` to test sensing/building/switching/saving, and cleans up temporary saves and processes on exit.

Use `MINDUSTRY_GAME_PORT=16567` to avoid colliding with the default port `6567` (e.g., an active Steam client or local server):

**PowerShell 7 (Windows):**

```powershell
$env:MINDUSTRY_GAME_PORT = "16567"
node scripts/smoke-test.mjs
```

**POSIX Shell (macOS / Linux / Git Bash):**

```bash
MINDUSTRY_GAME_PORT=16567 node scripts/smoke-test.mjs
```

> Note: `smoke-test.mjs` does **not** depend on `schematics-library/` and runs cleanly on a fresh checkout.

### 5. Governance & Doc-Sync Self-Checks (Optional)

```powershell
python -B tools/data/doc_sync_common.py --selftest
python -B tools/data/gen_agent_model_policy.py --selftest --check
python -B tools/data/task_dispatch.py --selftest
python -B tools/data/task_dispatch.py --check --ready --conflicts
```

---

## 4. Missing `schematics-library/` & Local Rebuild

A clean checkout does **not** contain `schematics-library/`. Third-party schematic packs previously stored locally have not yet had every license individually verified, so the directory is excluded from Git history via `.gitignore` (see [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)).

### Impact on a Clean Checkout

- `search_schematic_library` and `place_library_schematic` report a missing `catalog.json` with rebuild guidance.
- `scripts/verify-smart-and-library.mjs` depends on those two tools and will fail without a local library.
- **`scripts/smoke-test.mjs` does not reference it and is unaffected.**
- **Fallback without a library**: use `place_schematic` with a Base64 schematic string directly.

### Rebuilding Locally from Schematics You Have Rights to Use

Place `.msch` files you are legally permitted to use inside first-level source subdirectories under `.local/schematic-sources/<source-name>/`. Compile and run `scripts/SchematicIndexer.java` with JDK 17 and `runtime/jars/server-release.jar`, writing into a **new staging directory** first:

```powershell
$serverJar = "runtime/jars/server-release.jar"
$classDir = ".local/schematic-indexer-classes"
New-Item -ItemType Directory -Force -Path ".local", $classDir, ".local/schematic-sources" | Out-Null
if (-not (Test-Path $serverJar)) { throw "Place the matching server-release.jar in runtime/jars/ first." }

$indexerOutput = Join-Path ".local" ("schematic-library-rebuild-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $indexerOutput | Out-Null

javac -cp $serverJar -d $classDir "scripts/SchematicIndexer.java"
if ($LASTEXITCODE -ne 0) { throw "Failed to compile SchematicIndexer." }
java -cp "$serverJar;$classDir" SchematicIndexer ".local/schematic-sources" $indexerOutput
if ($LASTEXITCODE -ne 0) { throw "SchematicIndexer execution failed." }
```

Inspect the generated `catalog.json` and `msch/` folder before installing them into `<REPO_ROOT>/schematics-library/`. Do not point the indexer directly at an existing `schematics-library/` directory. The indexer parses and indexes files only; it does not audit copyright or licensing.

---

## 5. Generic MCP Client Configuration

MindustryMCP speaks standard **stdio MCP** and works with Claude Desktop, Cursor, Cline, Codex, and any other compatible MCP host. Replace `<REPO_ROOT>` with your local checkout path (do not commit personal absolute paths or secrets):

### Minimal Config (Default Realistic Mode)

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

### Config with Custom Port & JAR Overrides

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

Key optional environment variables:

| Variable | Default / Behavior | Purpose |
|---|---|---|
| `MINDUSTRY_GAME_PORT` | Server default `6567` | Overrides game port used by `launch_server` (e.g., `16567`) |
| `MINDUSTRY_SERVER_JAR` | `<REPO_ROOT>/runtime/jars/server-release.jar` | Custom headless server JAR path |
| `MINDUSTRY_CLIENT_JAR` | `<REPO_ROOT>/runtime/jars/Mindustry.jar` | Custom desktop client JAR path |
| `MINDUSTRY_MCP_BRIDGE_FILE` | Auto-discovers `runtime/server/...` then `runtime/client-data/...` | Explicit path to `bridge-info.json` |
| `MINDUSTRY_MCP_PORT` | `0` (random free port) | Fixed TCP port for Bridge (still bound only to `127.0.0.1`) |
| `MINDUSTRY_MCP_GOD_MODE` | `false` | Initial `godMode` for manual launcher scripts |
| `JAVA_HOME` | Uses `java` from `PATH` | Explicit JDK 17 installation directory |

> Make sure you have already run `npm run build` in `mcp-server/` and `gradle -p bridge-mod --offline check jar` in the repo root before starting your MCP client.

---

## 6. Co-op Testing with a Human Player

1. Start the clean isolated headless server (port `6567`, plugin marked `hidden: true`, no mod needed for the human client):
   ```powershell
   pwsh -File scripts/start-server.ps1
   ```
2. From your MCP client, call `ping_bridge`, then call `load_map` (for example `Ground Zero` or `Ancient Caldera` with `mode: "survival"`).
3. Launch your Steam Mindustry client or an isolated test client:
   ```powershell
   pwsh -File scripts/start-client.ps1
   ```
4. Open **Play → Join Game → Add Server → `127.0.0.1`** to play and chat alongside the AI agent.

---

## 7. Troubleshooting

- **Missing `server-release.jar`**: Verify the official v8 Build 160.9 JAR is placed at `<REPO_ROOT>/runtime/jars/server-release.jar`, or pass `-PmindustryJar=...` / `MINDUSTRY_SERVER_JAR`.
- **`gradle` not found**: The repo does not bundle `gradlew`. Install Gradle and add it to `PATH`. Run once without `--offline` if the local cache is empty.
- **Port `6567` already in use**: Close any existing Mindustry server/host, or set `MINDUSTRY_GAME_PORT=16567`.
- **Headless server exits immediately (`EXIT=1`)**: Ensure `TooManyItems-3.3.jar` (or any client-UI mod) is **not** inside `<REPO_ROOT>/runtime/server/config/mods/`. Check `get_runtime_logs`.
- **Missing `catalog.json` error**: Expected on a clean checkout (`schematics-library/` is gitignored). Use `place_schematic` (Base64) or rebuild locally per Section 4.
- **MCP cannot connect to Bridge**: Confirm the server/client is running, check whether `bridge-info.json` exists under `runtime/`, and verify `MINDUSTRY_MCP_BRIDGE_FILE` does not point to a stale file.

---

## 8. License & Release Status

- Licensed under **`GPL-3.0-only`** (full text in [LICENSE](../../LICENSE)).
- Third-party dependencies, upstream reference boundaries, and clean-room rules are documented in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).
- Currently in **local development** (not yet formally released). For contributor workflow rules, see [AGENTS.md](../../AGENTS.md).

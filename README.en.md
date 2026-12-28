# MindustryMCP

> Language / 语言：[English](README.en.md) | [简体中文](README.md)
> Quickstart: [English Installation & MCP Setup Guide](docs/guides/quickstart.en.md) | [中文快速开始](docs/guides/quickstart.md)
> License & Status: `GPL-3.0-only` (see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)) | **Local development only** — not yet formally released as a public repository.

A vanilla-compatible MCP system for AI agents playing **Mindustry v8 (Build 160.9)**, built on a **two-layer architecture: Java Bridge plugin + TypeScript MCP Server**.

- **Realistic Player Mode by Default**: Runs under authentic player rules (`godMode=false` by default). Debug/cheat tools stay locked unless `godMode` is explicitly enabled.
- **Clean Runtime Isolation**: Uses official `v160.9` `server-release.jar` and `Mindustry.jar` inside an ignored `runtime/` directory. Your Steam saves and existing third-party mods remain untouched.
- **Non-Intrusive, Main-Thread Safe & Localhost Only**: The Bridge extends `mindustry.mod.Plugin` (`hidden: true`), dispatches all world reads/writes back to the Arc main thread via `BridgeDispatcher` / `Core.app.post(...)`, and binds `BridgeServer` strictly to `127.0.0.1` with token authentication.
- **Hard Safety Boundaries**: **Never** place `TooManyItems-3.3.jar` inside a headless server `mods/` folder (verified crash `EXIT=1` due to `uiIcon == null`). **Never** commit `.local/`, `bridge-info.json`, or official game JARs to Git.

## Repository Layout

```text
MindustryMCP/
├── bridge-mod/     # Java 17 Mindustry MCP Bridge plugin (Gradle, compileOnly server-release.jar)
├── mcp-server/     # TypeScript MCP Server (@modelcontextprotocol/sdk, Node >= 20)
├── agent-runner/   # Model-agnostic autonomous player loop (OpenAI-compatible APIs / Ollama)
├── schemas/        # Tool profile classification and policy examples (tool-profiles.json)
├── skills/         # Gameplay skill distilled from real matches (skills/mindustry-player/SKILL.md)
├── scripts/        # Deployment, isolated server/client launchers, schematic indexer, smoke tests
├── docs/           # Guides (docs/guides/), protocols, engineering standards, and plans
├── tools/          # Governance and document-sync verification scripts (Python >= 3.8)
└── runtime/        # (gitignored) Official game JARs and isolated runtime directories
```

## Implemented Capabilities (78 MCP Tools + 2 Built-in Prompts)

Per [schemas/tool-profiles.json](schemas/tool-profiles.json), the current mainline `mcp-server/src/index.ts` registers **78 MCP tools** across five mutually exclusive sets:
- `cheatTools` (**4**): `set_god_mode`, `god_skip_wave`, `god_spawn_unit`, `god_set_items`
- `hostOnlyLifecycleTools` (**11**): runtime launch/stop/logs, map/sector/save loading, multiplayer connect/disconnect, player name
- `atomicModelTools` (**37**): low-level observations, single-block placement, logic I/O, chat, avatar/player controls, save/list, viewport capture
- `computedModelTools` (**15**): map overview, area/building/unit/threat queries, power/factory/defense/production diagnostics, logistics inspection, schematic search, `can_place`
- `macroModelTools` (**11**): `route_conveyor`, `auto_mine_vein`, `place_library_schematic`, `batch_actions`, `place_line`, `deconstruct_area`, `avatar_mine`, `place_schematic`, `command_units`, `player_mine`, `clear_build_plans`

Built-in MCP prompts: `mindustry_serpulo_survival`, `mindustry_coop_mode`.

> **Ongoing Wave 7 Stage A wiring**: Five already-implemented read-only computed/preflight modules (`compute_production_demand`, `evaluate_drill_layouts`, `preflight_blueprint`, `analyze_logistics_route`, `predict_defense_wave`) are currently being registered into `computedModelTools`, bringing the total from **78 to 83** once merged. Always keep evaluation tracks separated (`atomic` / `computed` / `macro`).

## Optional Local Schematic Library (`schematics-library/`)

A clean checkout does **not** include `schematics-library/`. It is excluded from Git history via `.gitignore` because third-party schematic pack permissions have not yet been individually cleared.

- Without it, `search_schematic_library`, `place_library_schematic`, and `scripts/verify-smart-and-library.mjs` will fail, while `scripts/smoke-test.mjs` is unaffected.
- Standard `place_schematic` using Base64 schematics remains fully usable without any local library.
- If you have `.msch` files you are licensed to use, you can build a local index with `scripts/SchematicIndexer.java` into a fresh staging directory under `.local/`. See [docs/guides/quickstart.en.md](docs/guides/quickstart.en.md) for exact commands.

## Built-in `agent-runner/` & Gameplay Skill

- **Gameplay Skill**: [skills/mindustry-player/SKILL.md](skills/mindustry-player/SKILL.md) (mirrored in `mindustry_serpulo_survival` and `agent-runner`).
- **Model-Agnostic Runner**: Use `agent-runner/` to connect any OpenAI-compatible API (DeepSeek, OpenRouter, Qwen, vLLM, or local Ollama):

```powershell
cd agent-runner
npm install
npm run build
Copy-Item .env.example .env   # Configure OPENAI_BASE_URL / OPENAI_API_KEY / MODEL
npm start
```

## Quick Start

For complete prerequisites, offline Gradle build flags, safety rules, troubleshooting, and co-op walkthroughs, see [docs/guides/quickstart.en.md](docs/guides/quickstart.en.md).

```powershell
# 1. Build the Java Bridge plugin (requires runtime/jars/server-release.jar and Gradle)
gradle -p bridge-mod --offline check jar

# 2. Install, build, and test MCP Server & Agent Runner
cd mcp-server
npm install && npm run build && npm test

cd ..\agent-runner
npm install && npm run build && npm test

# 3. Run the end-to-end smoke test (isolated server on port 16567, auto-cleaned)
cd ..
$env:MINDUSTRY_GAME_PORT = "16567"
node scripts/smoke-test.mjs
```

### Generic MCP Client Configuration

Replace `<REPO_ROOT>` with your local checkout path (never commit personal absolute paths or secrets):

```json
{
  "mcpServers": {
    "mindustry": {
      "command": "node",
      "args": ["<REPO_ROOT>/mcp-server/dist/index.js"],
      "env": {
        "MINDUSTRY_GAME_PORT": "16567"
      }
    }
  }
}
```

## License & Third-Party Notices

This repository is licensed under **`GPL-3.0-only`** — see [LICENSE](LICENSE). Dependency licenses, upstream reference boundaries, and excluded asset notes are tracked in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). MindustryMCP is currently in **local development** and has not been formally published yet.

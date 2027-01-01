# MindustryMCP

[English](README.en.md) · [简体中文](README.md) · [Installation and setup](docs/guides/quickstart.en.md) · [中文快速开始](docs/guides/quickstart.md)

[Public repository](https://github.com/Tianjkx/MindustryMCP) · [Development plans (Chinese)](docs/plans/README.md) · [GPL-3.0-only](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

MindustryMCP lets AI agents inspect maps and resources, plan production lines, build structures, and play alongside humans in **Mindustry v8 (Build 160.9)**. A Java plugin reads and updates the world on the game's main thread. A TypeScript MCP server exposes tools and prompts to the agent.

| Goal | Where to start |
|---|---|
| Connect an MCP client | [Quick start](#quick-start) and [client configuration](#mcp-client-configuration) |
| Have an AI join a game as a separate player | [Agent Runner](#agent-runner) |
| Host a local game and work with an AI | [Co-op play](#co-op-play) |
| Diagnose a copper bottleneck or a coal shortage offline | [Industrial planning lab](#industrial-planning-lab) |

## Runtime and safety

- Normal player rules apply by default (`godMode=false`). The three cheat actions require explicit activation.
- Keep the official v160.9 JARs and game data in the isolated `runtime/` directory, separate from Steam saves and mods.
- The Bridge plugin runs with `hidden: true`. It routes world access through `BridgeDispatcher` and `Core.app.post(...)`. By default, `BridgeServer` listens on `127.0.0.1` and checks an authentication token.
- Keep `TooManyItems-3.3.jar` out of the headless server's `mods/` directory. It causes a startup crash when `uiIcon == null`. Never commit `.local/`, `bridge-info.json`, or official game JARs.

## Repository Layout

```text
MindustryMCP/
├── bridge-mod/     # Java 17 Mindustry MCP Bridge plugin (Gradle, compileOnly server-release.jar)
├── mcp-server/     # TypeScript MCP Server (@modelcontextprotocol/sdk, Node >= 20)
├── agent-runner/   # Model-agnostic autonomous player loop (OpenAI-compatible APIs / Ollama)
├── planning-core/  # Shared time, production rate, and mining calculations
├── industrial-lab/ # Offline evaluation CLI and read-only web comparison viewer
├── MindustryAgent/ # Gameplay rules, campaign progress, knowledge, and match notes
├── evaluation/     # Industry, defense, and strategy tasks
├── schemas/        # Tool profile classification and policy examples (tool-profiles.json)
├── skills/         # Gameplay skill distilled from real matches (skills/mindustry-player/SKILL.md)
├── scripts/        # Deployment, isolated server/client launchers, schematic indexer, smoke tests
├── docs/           # Guides (docs/guides/), protocols, engineering standards, and plans
├── tools/          # Governance and document-sync verification scripts (Python >= 3.8)
└── runtime/        # (gitignored) Official game JARs and isolated runtime directories
```

## Tools and prompts

The [MCP server](mcp-server/src/index.ts) registers **84 tools and 2 prompts**. Agent Runner filters tools using the [profile definitions](schemas/tool-profiles.json). The counts below cover distinct sets. Vision settings, runtime mode, and permissions can further limit access.

| Tool set | Count | Access |
|---|---:|---|
| Atomic | 38 | The default `atomic` profile supports observations and individual actions. |
| Computed | 20 | `computed` adds analysis, forecasts, and preflight checks to `atomic`. |
| Macro | 11 | `macro` adds routing and batch operations to `computed`. |
| Host lifecycle | 11 | The host manages processes, connections, and map changes. |
| Debug and permissions | 4 | One mode switch and three cheat actions. |

### Find a tool by task

| Task | Tools |
|---|---|
| Runtime management | `launch_server`, `launch_client`, `stop_runtime`, `get_runtime_logs` |
| Connections and permissions | `ping_bridge`, `get_server_info`, `set_god_mode` |
| World state, maps, and campaigns | `get_status`, `get_game_state`, `get_resources`, `list_maps`, `load_map`, `list_sectors`, `play_sector`, `set_paused` |
| Research and tutorials | `get_tech_tree`, `research_tech`, `dismiss_hints` |
| Map queries, diagnostics, and content | `get_map_overview`, `query_area`, `get_buildings`, `get_units`, `get_threats`, `get_content_info`, `inspect_power_network`, `get_factories`, `get_defense_status`, `get_production_stats`, `get_production_chain` |
| Production planning and defense forecasts | `compute_production_demand`, `evaluate_drill_layouts`, `preflight_blueprint`, `analyze_logistics_route`, `predict_defense_wave` |
| Routing, mining, and logistics checks | `route_conveyor`, `auto_mine_vein`, `inspect_logistics` |
| Operations and event history | `get_operation`, `list_operations`, `get_event_history`, `batch_actions` |
| Local schematic library | `search_schematic_library`, `place_library_schematic` |
| Building, logic, chat, and timing | `can_place`, `place_block`, `place_line`, `deconstruct_area`, `configure_block`, `write_logic`, `read_logic`, `link_logic`, `send_chat`, `get_chat_history`, `wait_for_chat`, `wait_ticks` |
| Independent multiplayer client | `set_player_name`, `join_server`, `leave_server`, `player_status`, `player_move`, `player_mine`, `player_stop`, `get_build_plans`, `clear_build_plans`, `player_transfer_items`, `player_shoot_at` |
| Server-side avatar | `avatar_spawn`, `avatar_status`, `avatar_move`, `avatar_mine`, `avatar_command`, `avatar_despawn` |
| Schematics, unit commands, and saves | `list_schematics`, `place_schematic`, `command_units`, `command_factory`, `save_game`, `load_save`, `list_saves` |
| Camera and capture (windowed client only) | `capture_viewport`, `camera_look_at` |
| Cheat actions | `god_skip_wave`, `god_spawn_unit`, `god_set_items` |

The built-in prompts are `mindustry_serpulo_survival` and `mindustry_coop_mode`. In co-op, `wait_for_chat` waits up to 30 seconds within the current call. It cannot wake an agent after its turn has ended.

## Industrial planning lab

The [offline CLI](industrial-lab/README.md) checks four fixed cases covering copper delivery and coal supply for silicon production. For example, two drills each produce 3 units against a target of 5. Separate routes deliver 6 to the core. Merge both routes onto a belt with capacity 4 and delivery falls short by 1.

The [read-only web viewer](industrial-lab/web/README.md) compares two attempts side by side. After installing the MCP server dependencies, run the demo from the repository root with Node.js 24.21.0 or later.

```powershell
npm.cmd --prefix industrial-lab/web ci --ignore-scripts
npm.cmd --prefix industrial-lab/web run build
npm.cmd --prefix industrial-lab/web run demo
```

Open the temporary link locally and keep it private. It contains a session credential. Press Ctrl+C to stop the server. Four matches mean the evaluator recognized both successful and failing cases. The silicon cases leave final delivery to the core unknown. To verify a live production line, build it in game, let it run, and check what reaches the core.

## Optional local schematic library

A clean checkout excludes `schematics-library/` because permissions for third-party packs remain unresolved. You can still use Base64 input with `place_schematic` and run the smoke test. Library search, placement, and `scripts/verify-smart-and-library.mjs` require a local library.

Put authorized `.msch` files under `.local/schematic-sources/<source-name>/`. The indexer uses each first-level folder name as the source. With JDK 17 and the matching server JAR, run the following from the repository root.

```powershell
$serverJar = "runtime/jars/server-release.jar"
$classDir = ".local/schematic-indexer-classes"
New-Item -ItemType Directory -Force -Path ".local" | Out-Null
New-Item -ItemType Directory -Force -Path $classDir, ".local/schematic-sources" | Out-Null
if (-not (Test-Path $serverJar)) { throw "Supply the matching server-release.jar first." }
$indexerOutput = Join-Path ".local" ("schematic-library-rebuild-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $indexerOutput | Out-Null

javac -cp $serverJar -d $classDir "scripts/SchematicIndexer.java"
if ($LASTEXITCODE -ne 0) { throw "Failed to compile SchematicIndexer." }
java -cp "$serverJar;$classDir" SchematicIndexer ".local/schematic-sources" $indexerOutput
if ($LASTEXITCODE -ne 0) { throw "SchematicIndexer failed." }
```

Inspect `catalog.json` and `msch/` in the staging directory before installing them under `schematics-library/`. Back up and merge an existing library manually. Never point the indexer at the live library. It does not check license rights.

## Gameplay skill

The [gameplay skill](skills/mindustry-player/SKILL.md) covers campaign startup checks, research order, drill spacing, separate copper and lead lines, defensive chokepoints, and logistics checks. The survival prompt and Agent Runner also include guidance from this skill.

## Agent Runner

Use an OpenAI-compatible endpoint such as DeepSeek, OpenRouter, Qwen, vLLM, or local Ollama. Complete the builds in [Quick start](#quick-start) first, then run these commands from the repository root.

```powershell
Set-Location agent-runner
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Edit .env to set OPENAI_BASE_URL, OPENAI_API_KEY, MODEL, and the target server.
# Optionally set TOOL_PROFILE to atomic, computed, or macro.
npm start
```

Choose `AGENT_MODE=coop` or `AGENT_MODE=solo`. For multiplayer, set `TARGET_HOST`, `TARGET_PORT`, and `PLAYER_NAME`. Set `MAX_STEPS` to a positive integer (default 40).

## Co-op play

1. After building, run `./scripts/start-server.ps1` from the repository root in PowerShell 7. Keep the terminal open. The script deploys the Bridge and starts the isolated server.
2. [Configure your MCP client](#mcp-client-configuration). Call `ping_bridge`, choose a map from `list_maps`, then call `load_map` in `survival` mode.
3. Open Mindustry through Steam or run `./scripts/start-client.ps1` in a separate terminal. Choose **Multiplayer → Add Server** and enter `127.0.0.1`. Human players can join without installing the plugin.

## Quick start

Start in the repository root with PowerShell 7, JDK 17, Gradle, Node.js 20+, and the official v160.9 server JAR at `runtime/jars/server-release.jar`. The graphical client also needs `runtime/jars/Mindustry.jar`. See the [setup guide](docs/guides/quickstart.en.md) for prerequisites and troubleshooting.

```powershell
gradle -p bridge-mod --offline check jar

Set-Location mcp-server
npm ci
npm run build
npm test

Set-Location ../agent-runner
npm ci
npm run build
npm test

Set-Location ..
node scripts/smoke-test.mjs
```

The smoke test starts an isolated server on port 16567 by default and shuts it down afterward.

### MCP client configuration

Replace `<REPO_ROOT>` with your checkout path. Keep machine-specific paths and secrets out of Git.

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

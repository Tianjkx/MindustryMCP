import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");

function parseToolJson(res) {
  return JSON.parse(res.content?.[0]?.text ?? "{}");
}

async function main() {
  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-mcp-verify-smart", version: "0.1.0" });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    console.log(`[PASS] MCP 工具总数: ${tools.tools.length}`);

    await client.callTool({ name: "launch_server", arguments: { godMode: true } });
    await client.callTool({ name: "load_map", arguments: { mapName: "Ancient Caldera", mode: "survival" } });
    const state = parseToolJson(await client.callTool({ name: "get_game_state", arguments: {} }));
    const core = state.primaryCore;
    assert.ok(core, "未找到主核心");

    // 1. 测试 auto_mine_vein：自动挑 4/4 满矿钻头位并 A* 拉传送带直通核心
    const autoMine = parseToolJson(
      await client.callTool({
        name: "auto_mine_vein",
        arguments: { ore: "copper", maxDrills: 2, connectToCore: true },
      }),
    );
    assert.equal(autoMine.ok, true, `auto_mine_vein 失败: ${JSON.stringify(autoMine)}`);
    assert.ok(autoMine.placedDrills >= 1, "未放置任何钻头");
    console.log(
      `[PASS] auto_mine_vein 成功: drills=${autoMine.placedDrills} ${JSON.stringify(autoMine.drills)} routes=${JSON.stringify(autoMine.routes)}`,
    );

    // 2. 测试 route_conveyor 绕障 + 自动插 junction 穿越垂直传送带
    const crossX = core.x + 12;
    const crossY = core.y;
    await client.callTool({
      name: "place_line",
      arguments: { block: "conveyor", x1: crossX, y1: crossY - 4, x2: crossX, y2: crossY + 4, rotation: 1 },
    });
    const routed = parseToolJson(
      await client.callTool({
        name: "route_conveyor",
        arguments: { x1: crossX - 5, y1: crossY, x2: crossX + 5, y2: crossY, allowJunction: true },
      }),
    );
    assert.equal(routed.routed, true, `route_conveyor 失败: ${JSON.stringify(routed)}`);
    console.log(
      `[PASS] route_conveyor 智能布线通过: len=${routed.pathLength} belts=${routed.placedBelts} junctions=${routed.placedJunctions}`,
    );

    // 3. 测试 inspect_logistics 精准检出断头传送带和 0 弹药 duo
    await client.callTool({
      name: "place_block",
      arguments: { block: "conveyor", x: core.x - 10, y: core.y - 10, rotation: 0 },
    });
    await client.callTool({
      name: "place_block",
      arguments: { block: "duo", x: core.x - 10, y: core.y - 6, rotation: 1 },
    });
    const logi = parseToolJson(await client.callTool({ name: "inspect_logistics", arguments: {} }));
    assert.equal(logi.healthy, false, "应当检出故意制造的断头带和空弹药 duo");
    assert.ok(logi.summary.deadEndBeltCount >= 1, "未检出断头传送带");
    assert.ok(logi.summary.unfedTurretCount >= 1, "未检出 0 弹药 duo");
    console.log(`[PASS] inspect_logistics 自检通过: summary=${JSON.stringify(logi.summary)}`);

    // 4. 测试 search_schematic_library 与 place_library_schematic
    const graphLib = parseToolJson(
      await client.callTool({
        name: "search_schematic_library",
        arguments: { category: "graphite", maxWidth: 10, maxHeight: 10, limit: 5 },
      }),
    );
    assert.ok(graphLib.matchedCount > 0, "未检索到石墨厂蓝图");
    const chosen = graphLib.items[0];
    console.log(
      `[PASS] search_schematic_library total=${graphLib.totalCatalog} graphiteMatched=${graphLib.matchedCount} picked="${chosen.name}" (${chosen.width}x${chosen.height})`,
    );

    // 动态在核心周边找一块无障碍平地放置蓝图
    let schemX = core.x + 8;
    let schemY = core.y + 8;
    const offsets = [
      [15, 6],
      [-15, 6],
      [6, 15],
      [-6, 15],
      [18, -6],
      [-18, -6],
    ];
    for (const [ox, oy] of offsets) {
      const cx = Math.max(0, core.x + ox);
      const cy = Math.max(0, core.y + oy);
      const area = parseToolJson(
        await client.callTool({ name: "query_area", arguments: { x: cx, y: cy, width: chosen.width, height: chosen.height } }),
      );
      if (area.buildableEmptyTiles >= chosen.width * chosen.height) {
        schemX = cx;
        schemY = cy;
        break;
      }
    }

    const placedSchem = parseToolJson(
      await client.callTool({
        name: "place_library_schematic",
        arguments: { id: chosen.id, x: schemX, y: schemY },
      }),
    );
    assert.ok(placedSchem.placedCount > 0, `放置蓝图失败: ${JSON.stringify(placedSchem)}`);
    console.log(
      `[PASS] place_library_schematic 成功放置 "${placedSchem.name}": placed=${placedSchem.placedCount}/${placedSchem.totalTiles}`,
    );

    console.log("\n=== 智能布线 / 自动排钻 / 物流自检 / 721张蓝图库 全部验收通过 ===");
  } finally {
    await client.callTool({ name: "stop_runtime", arguments: { target: "all" } }).catch(() => {});
    await client.close();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

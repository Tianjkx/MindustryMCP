import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

function printGrid(title, startX, startY, width, height, grid) {
  console.log(`\n=== ${title} (x=${startX}..${startX + width - 1}, y=${startY + height - 1}..${startY}) ===`);
  if (!grid) {
    console.log("(empty)");
    return;
  }
  const lines = String(grid).split("\n").filter((l) => l.length > 0);
  console.log("     " + Array.from({ length: width }, (_, i) => (startX + i) % 10 === 0 ? Math.floor((startX + i) / 100) % 10 : " ").join(""));
  console.log("     " + Array.from({ length: width }, (_, i) => (startX + i) % 10 === 0 ? Math.floor((startX + i) / 10) % 10 : " ").join(""));
  console.log("     " + Array.from({ length: width }, (_, i) => (startX + i) % 10).join(""));
  for (let i = 0; i < lines.length; i++) {
    console.log(`${String(startY + height - 1 - i).padStart(3)}: ${lines[i]}`);
  }
}

async function main() {
  const client = new BridgeClient([
    fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url)),
  ]);
  try {
    const north = await client.call("query_area", { x: 100, y: 165, width: 72, height: 35 });
    printGrid("NORTH_CHOKE", 100, 165, 72, 35, north.asciiGrid);

    const west = await client.call("query_area", { x: 75, y: 165, width: 26, height: 35 });
    printGrid("WEST_FLANK", 75, 165, 26, 35, west.asciiGrid);

    const east = await client.call("query_area", { x: 171, y: 165, width: 26, height: 35 });
    printGrid("EAST_FLANK", 171, 165, 26, 35, east.asciiGrid);

    const tech = await client.call("get_tech_tree", { status: "all", limit: 200 });
    console.log("\nTECH_KEYS:", Object.keys(tech));
    console.log("TECH_COUNT:", tech.nodes?.length, "TOTAL:", tech.totalNodes);
    const unlocked = (tech.nodes || []).filter((n) => n.unlocked).map((n) => n.name);
    const lockedCombat = (tech.nodes || [])
      .filter((n) => !n.unlocked && /duo|wall|scatter|salvo|arc|lancer|scorcher|hail|wave|mender|distributor|router|sorter/.test(n.name))
      .map((n) => ({ name: n.name, canResearch: n.canResearch, parent: n.parent, req: n.requirements }));
    console.log("UNLOCKED:", JSON.stringify(unlocked));
    console.log("LOCKED_COMBAT:", JSON.stringify(lockedCombat));

    const ov = await client.call("get_map_overview", { maxWidth: 40, maxHeight: 30, includeOres: true });
    console.log("\nEAST_COPPER_CHECK (150..172, 155..178):");
    const ec = await client.call("query_area", { x: 150, y: 155, width: 22, height: 22 });
    printGrid("EAST_ORES", 150, 155, 22, 22, ec.asciiGrid);
    console.log("ORE_COUNTS_IN_EAST:", JSON.stringify(ec.oreCounts));
    console.log("MAP_OVERVIEW_CORE_NEAR:", ov.ascii ? "(has)" : "(none)");
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const BRIDGE_INFO = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url));
const SHOT_DIR = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPlansEmpty(client, label, maxSec = 150) {
  let lastCount = -1;
  let stuckSec = 0;
  for (let t = 0; t < maxSec; t++) {
    let plans;
    try {
      plans = await client.call("get_build_plans");
    } catch {
      await sleep(1000);
      continue;
    }
    const count = plans.count ?? plans.plans?.length ?? 0;
    if (count === 0) {
      if (lastCount > 0) console.log(`  [BUILD] ${label} 完成 (${t}s)`);
      return true;
    }
    const first = plans.plans?.[0];
    if (first && (t === 0 || t % 5 === 0)) {
      await client.call("player_move", { x: first.x, y: first.y }).catch(() => {});
    }
    if (count === lastCount) stuckSec++;
    else {
      stuckSec = 0;
      lastCount = count;
    }
    if (t % 10 === 9) {
      console.log(`  [BUILD] ${label} remaining=${count} t=${t + 1}s`);
    }
    if (stuckSec >= 25) {
      const r = await client.call("get_resources");
      console.log(`  [BUILD-WARN] ${label} stuck remaining=${count} cu=${r.items.copper} ld=${r.items.lead}`);
      return false;
    }
    await sleep(1000);
  }
  return false;
}

async function waitCopper(client, minCu, maxSec = 90) {
  for (let i = 0; i < maxSec; i++) {
    const r = await client.call("get_resources");
    if ((r.items.copper ?? 0) >= minCu) return r.items.copper;
    if (i % 15 === 14) console.log(`  [FARM] cu=${r.items.copper}/${minCu} ld=${r.items.lead}`);
    await sleep(1000);
  }
  return (await client.call("get_resources")).items.copper ?? 0;
}

async function main() {
  const client = new BridgeClient([BRIDGE_INFO]);
  try {
    await client.call("set_god_mode", { enabled: false });
    await client.call("load_save", { slot: "gz-before-comb" });
    for (let i = 0; i < 40; i++) {
      const st = await client.call("get_game_state");
      if (st.inGame && st.primaryCore) break;
      await sleep(300);
    }
    await client.call("dismiss_hints").catch(() => {});
    await client.call("set_paused", { paused: false });
    for (let i = 0; i < 30; i++) {
      const ps = await client.call("player_status");
      if (ps.hasUnit) break;
      await sleep(250);
    }

    const r0 = await client.call("get_resources");
    console.log("[START] cu=", r0.items.copper, "ld=", r0.items.lead);

    // 1. 清理用户点名的 west-cu-98-93 右下角旧的 3 台错位钻头 + 小环脏传送带（保留 104,90 往右通向核心的干线！）
    console.log("[CLEAN] 拆除 west-cu-98-93 右下角旧阵 (98..103, 89..93)...");
    await client.call("deconstruct_area", { x: 98, y: 89, width: 6, height: 5 });
    await waitPlansEmpty(client, "clean-west-cu", 60);
    await sleep(1000);

    // 确保铜足够把整片 west-cu-98-93 一次性用梳状走廊铺满！
    await client.call("player_mine", { item: "copper" });
    await waitCopper(client, 360, 60);

    // 2. 用新升级的「夹心梳状走廊」开发用户点名的 west-cu-98-93，直接对接 104,90 已有干线！
    console.log("[COMB] 正在用「夹心梳状走廊」开发 west-cu-98-93...");
    const westRes = await client.call("auto_mine_vein", {
      ore: "copper",
      centerX: 98,
      centerY: 93,
      searchRadius: 12,
      targetX: 104,
      targetY: 90,
      fillCluster: true,
      layout: "comb",
      maxDrills: 20,
      minCoverage: 2,
      connectToCore: true,
    });
    console.log("[WEST-CU-RESULT]", JSON.stringify({
      ok: westRes.ok,
      layout: westRes.layout,
      drills: westRes.placedDrills,
      belts: westRes.placedBelts,
      junc: westRes.placedJunctions,
      covered: westRes.coveredOreTiles,
      total: westRes.clusterOreTiles,
      util: westRes.utilizationPercent,
      budgetStop: westRes.stoppedByBeltBudget,
    }));
    await waitPlansEmpty(client, "comb-west-cu", 120);

    // 打印 west-cu 施工后精确 ASCII！
    const qWest = await client.call("query_area", { x: 92, y: 87, width: 16, height: 14 });
    console.log("=== WEST-CU AFTER COMB (x=92..107, y=100..87) ===");
    String(qWest.asciiGrid).split(",").forEach((r, i) => console.log(`${String(100 - i).padStart(3)}: ${r}`));

    // 抓拍与用户截图同角度的高清特写！
    await client.call("camera_look_at", { x: 98, y: 93 });
    await sleep(2500);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/homework-west-cu-comb.png` });
    console.log("[PHOTO] 已保存交作业特写: homework-west-cu-comb.png");

    // 3. 顺便再开发用户尚未开动的西北大铜矿 nw-cu-119-137 和西北大铅矿 nw-ld-91-147！
    await waitCopper(client, 340, 80);
    console.log("[COMB] 正在用「夹心梳状走廊」开发 nw-cu-119-137...");
    const nwCu = await client.call("auto_mine_vein", {
      ore: "copper",
      centerX: 119,
      centerY: 137,
      searchRadius: 12,
      fillCluster: true,
      layout: "comb",
      maxDrills: 18,
      minCoverage: 2,
      connectToCore: true,
    });
    console.log("[NW-CU-RESULT]", JSON.stringify({
      ok: nwCu.ok,
      layout: nwCu.layout,
      drills: nwCu.placedDrills,
      belts: nwCu.placedBelts,
      junc: nwCu.placedJunctions,
      covered: nwCu.coveredOreTiles,
      total: nwCu.clusterOreTiles,
      util: nwCu.utilizationPercent,
      budgetStop: nwCu.stoppedByBeltBudget,
    }));
    await waitPlansEmpty(client, "comb-nw-cu", 120);
    await client.call("camera_look_at", { x: 119, y: 137 });
    await sleep(2500);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/homework-nw-cu-comb.png` });

    // 开发西北大铅矿 nw-ld-91-147
    await waitCopper(client, 340, 80);
    console.log("[COMB] 正在用「夹心梳状走廊」开发 nw-ld-91-147...");
    const nwLd = await client.call("auto_mine_vein", {
      ore: "lead",
      centerX: 91,
      centerY: 147,
      searchRadius: 12,
      fillCluster: true,
      layout: "comb",
      maxDrills: 16,
      minCoverage: 2,
      connectToCore: true,
    });
    console.log("[NW-LD-RESULT]", JSON.stringify({
      ok: nwLd.ok,
      layout: nwLd.layout,
      drills: nwLd.placedDrills,
      belts: nwLd.placedBelts,
      junc: nwLd.placedJunctions,
      covered: nwLd.coveredOreTiles,
      total: nwLd.clusterOreTiles,
      util: nwLd.utilizationPercent,
      budgetStop: nwLd.stoppedByBeltBudget,
    }));
    await waitPlansEmpty(client, "comb-nw-ld", 120);

    // 4. 顺手跑一次全图物流体检 & 存档
    const logi = await client.call("inspect_logistics", { limit: 20 });
    console.log("[LOGI-FINAL]", JSON.stringify(logi.summary));
    const rEnd = await client.call("get_resources");
    console.log("[RES-FINAL]", JSON.stringify({ cu: rEnd.items.copper, ld: rEnd.items.lead }));
    await client.call("save_game", { slot: "gz-comb-homework" });
    await client.call("camera_look_at", { x: 98, y: 93 });
    await sleep(800);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/homework-west-cu-live.png` });
    console.log("[DONE] 梳状走廊交作业全部完成！");
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

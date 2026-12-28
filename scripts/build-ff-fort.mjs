import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const BRIDGE_INFO = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url));
const SHOT_DIR = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPlans(client, label, maxSec = 120) {
  let lastCount = -1;
  let stuck = 0;
  for (let t = 0; t < maxSec; t++) {
    const p = await client.call("get_build_plans").catch(() => ({ count: 0 }));
    const c = p.count ?? p.plans?.length ?? 0;
    if (c === 0) {
      if (lastCount > 0) console.log(`  [BUILD] ${label} 完成 (${t}s)`);
      return true;
    }
    const f = p.plans?.[0];
    if (f && (t === 0 || t % 4 === 0)) {
      await client.call("player_move", { x: f.x, y: f.y }).catch(() => {});
    }
    if (c === lastCount) stuck++;
    else { stuck = 0; lastCount = c; }
    if (t % 10 === 9) console.log(`  [BUILD] ${label} rem=${c} t=${t + 1}s`);
    if (stuck >= 20) {
      console.log(`  [BUILD-WARN] ${label} stuck rem=${c}`);
      return false;
    }
    await sleep(1000);
  }
  return false;
}

async function placeSafe(client, block, x, y, rotation = 0) {
  try {
    return await client.call("place_block", { block, x, y, rotation });
  } catch (e) {
    console.log(`  [SKIP] ${block}@(${x},${y}): ${e.message}`);
    return null;
  }
}

async function main() {
  const client = new BridgeClient([BRIDGE_INFO]);
  try {
    await client.call("dismiss_hints").catch(() => {});
    await client.call("set_paused", { paused: false }).catch(() => {});

    // 1. 先检查并封死西北窄口 (x=36..47, y=106..110) 2 层 2x2 大铜墙，防绕后偷家
    console.log("[1/5] 封死西北窄口 (2x2 大铜墙双层错缝)...");
    for (const y of [108, 106]) {
      const xs = y === 108 ? [35, 37, 39, 41, 43, 45, 47] : [36, 38, 40, 42, 44, 46];
      for (const x of xs) await placeSafe(client, "copper-wall-large", x, y, 0);
    }
    await waitPlans(client, "nw-seal", 60);

    // 2. 构筑东北唯一峡谷主防线 (x=102..116, y=114 & y=112 全 2x2 大铜墙错缝焊死到山壁)
    console.log("[2/5] 构筑主峡谷双层 2x2 大铜墙防线...");
    for (const x of [103, 105, 107, 109, 111, 113]) {
      await placeSafe(client, "copper-wall-large", x, 114, 0);
    }
    for (const x of [102, 104, 106, 108, 110, 112, 114, 116]) {
      await placeSafe(client, "copper-wall-large", x, 112, 0);
    }
    await waitPlans(client, "canyon-walls", 60);

    // 3. 在防线后方安全空地部署 4 座 arc（电弧） + 2 座 mender（修复投影） + 2 座 battery（电力缓冲）
    console.log("[3/5] 部署前线电弧(arc) + 修复投影(mender) + 蓄电池(battery)...");
    for (const x of [104, 107, 110, 113]) {
      await placeSafe(client, "arc", x, 109, 1);
    }
    await placeSafe(client, "mender", 106, 110, 0);
    await placeSafe(client, "mender", 112, 110, 0);
    await placeSafe(client, "battery", 108, 108, 0);
    await placeSafe(client, "battery", 110, 108, 0);
    await placeSafe(client, "power-node", 105, 108, 0);
    await placeSafe(client, "power-node", 109, 109, 0);
    await placeSafe(client, "power-node", 113, 108, 0);
    await waitPlans(client, "frontline-electric", 60);

    // 4. 在防线后方部署 10 座 duo 双管炮 (y=106) + 从后方安全铜矿拉一条独立供弹线，同时给电弧/修复接上火力发电网！
    console.log("[4/5] 部署 10 座 duo + 后方供弹线 + 东侧 3:2 火力发电站(coal@104,57)...");
    // 放 8 座 duo (x=104..115 隔开留 router)，或者两排 4+4 共享一条 router 总线
    const duoCoords = [
      [104, 106], [106, 106], [108, 106], [110, 106], [112, 106], [114, 106],
    ];
    for (const [x, y] of duoCoords) await placeSafe(client, "duo", x, y, 1);
    // y=105 交替放 router 与 conveyor 统一供弹，且 104..114 朝北贴死 duo 底边
    for (let x = 104; x <= 114; x++) {
      await placeSafe(client, x % 2 === 0 ? "router" : "conveyor", x, 105, 0);
    }
    // 补 4 座靠后 duo (y=104 贴在 router 下面吃弹！)
    for (const x of [104, 106, 108, 110]) {
      await placeSafe(client, "duo", x, 104, 1);
    }
    await waitPlans(client, "duo-battery", 60);

    // 在东南煤区 (104,57) 建前线专用 3:2 火力发电站 (1.03 coal/s -> 2 combustion-generator = +120/s)！
    const coalSE = await client.call("query_area", { x: 100, y: 53, width: 10, height: 10 });
    console.log("SE_COAL:\n" + coalSE.asciiGrid.map((r, i) => `y${62 - i}:${r}`).join("\n"));
    const seMine = await client.call("auto_mine_vein", {
      ore: "coal", centerX: 104, centerY: 57, drill: "mechanical-drill",
      targetX: 109, targetY: 57, fillCluster: true, layout: "comb", connectToCore: false,
    }).catch((e) => ({ err: e.message }));
    console.log("SE_COAL_MINE:", JSON.stringify({ ok: seMine.ok, drills: seMine.placedDrills, belts: seMine.placedBelts, err: seMine.err }));
    await waitPlans(client, "se-coal-drills", 60);
    // 在 (109,57) 末端摆 2 台 combustion-generator + power-node + router（无视空位小误差）
    await placeSafe(client, "router", 109, 57, 0);
    await placeSafe(client, "combustion-generator", 110, 57, 0);
    await placeSafe(client, "combustion-generator", 109, 58, 0);
    await placeSafe(client, "combustion-generator", 109, 56, 0);
    await placeSafe(client, "power-node", 110, 58, 0);
    // 沿 x=109..110 每隔 6 格拉一串 power-node 接通主峡谷防线 (y=64 -> y=108)！
    for (let y = 64; y <= 104; y += 6) {
      await placeSafe(client, "power-node", 111, y, 0);
    }
    await placeSafe(client, "power-node", 112, 106, 0);
    await waitPlans(client, "power-line-to-canyon", 90);

    // 用 A* route_conveyor 从安全铜矿 EE(117,94) — 或如果太小直接从东侧大铜矿 CU2(77,70) 拉铜线到 router@(114,105)！
    // 先把 CU2 最上方或东侧空闲铜矿 (78,62) 附近或新开 (117,94) 查一下
    const cuPatch = await client.call("query_area", { x: 114, y: 90, width: 10, height: 10 });
    console.log("EE_COPPER:\n" + cuPatch.asciiGrid.map((r, i) => `y${99 - i}:${r}`).join("\n"));
    // 直接从安全后方 CU1/CU2 主铜带旁分流（或者在 (74,73) 放一个 router? 别动核心主线，直接用 (77,73) -> 扫 (72..82, 67..75) 空铜格放 2 台新钻头供弹！）
    // 先在 (73,70) 查空铜或直接用 router 分 CU2 (77,72)! 最稳：先放 2 台钻头在 (117,94) 附近？看只有 4 格铜，还是从东侧铜矿 (79,68) / (80,62) 或 (72,62) 拉！
    const cuEdge = await client.call("query_area", { x: 64, y: 58, width: 19, height: 19 });
    console.log("EAST_CU_FOR_AMMO:\n" + cuEdge.asciiGrid.map((r, i) => `y${76 - i}:${r}`).join("\n"));
    // 用 1 个 router 温和分流东侧 CU2 传送带 (72,72)? 先查 (70,72)
    await placeSafe(client, "router", 75, 72, 0);
    await placeSafe(client, "conveyor", 75, 73, 1);
    const ammoRoute = await client.call("route_conveyor", { x1: 75, y1: 73, x2: 114, y2: 105, block: "conveyor", allowJunction: true });
    console.log("AMMO_ROUTE:", JSON.stringify({ ok: ammoRoute.ok, placed: ammoRoute.placedBelts, junc: ammoRoute.placedJunctions, err: ammoRoute.error }));
    await waitPlans(client, "ammo-line", 120);

    // 5. 等待 15 秒检查炮台弹药与电力！
    await sleep(15000);
    const log = await client.call("inspect_logistics");
    const res = await client.call("get_resources");
    console.log("RES_AFTER_FORT:", JSON.stringify(res.nonZeroItems));
    console.log("LOG_SUMMARY:", JSON.stringify(log.summary));
    console.log("UNFED_TURRETS:", JSON.stringify(log.unfedTurrets));
    console.log("POWER_STARVED:", JSON.stringify(log.powerStarvedBuildings));
    const duos = await client.call("get_buildings", { x: 109, y: 105, radius: 8 });
    console.log("DUO_AMMO:", duos.buildings.filter((b) => b.block === "duo").map((b) => `${b.x},${b.y}:${b.totalAmmo ?? 0}`).join(" "));

    await client.call("save_game", { slot: "ff-fort-ready" }).catch((e) => console.warn(`[WARN] save_game 失败: ${e?.message ?? e} (slot=ff-fort-ready)`));
    await client.call("camera_look_at", { x: 109, y: 109 });
    await sleep(800);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/ff-fort.png` });
    console.log("[DONE] ff-fort.png saved");
  } finally {
    client.disconnect();
  }
}

main().catch((e) => { console.error("[FAIL]", e); process.exit(1); });

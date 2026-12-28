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
    if (t % 12 === 11) console.log(`  [BUILD] ${label} rem=${c} t=${t + 1}s`);
    if (stuck >= 22) {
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
  } catch {
    return null;
  }
}

/** 波次间隔检查并拆掉重建受损 2x2 大墙，防止伤害累计后被打穿！ */
async function replaceDamagedWalls(client, minX, minY, maxX, maxY) {
  const blds = await client.call("get_buildings", { x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2), radius: 28 });
  const damaged = (blds.buildings ?? []).filter(
    (b) => (b.block === "copper-wall-large" || b.block === "copper-wall") && b.maxHealth > 0 && b.health < b.maxHealth * 0.85
  );
  if (damaged.length === 0) return 0;
  console.log(`  [WALL-REPAIR] 发现 ${damaged.length} 块受损墙体，波次间隔拆掉重造！`);
  for (const w of damaged) {
    const size = w.block === "copper-wall-large" ? 2 : 1;
    await client.call("deconstruct_area", { x: w.x, y: w.y, width: size, height: size }).catch(() => {});
  }
  await waitPlans(client, "decon-damaged", 30);
  for (const w of damaged) {
    await placeSafe(client, w.block, w.x, w.y, 0);
  }
  await waitPlans(client, "rebuild-damaged", 30);
  return damaged.length;
}

async function waitEnemiesZero(client, maxSec = 180) {
  for (let t = 0; t < maxSec; t++) {
    await sleep(1000);
    const cur = await client.call("get_status");
    if (cur.gameOver) throw new Error(`第 ${cur.wave} 波核心失守！`);
    if (cur.enemies === 0) {
      await client.call("player_shoot_at", { enabled: false }).catch(() => {});
      return { wave: cur.wave, coreHP: cur.primaryCore?.health, elapsed: t + 1 };
    }
    const th = await client.call("get_threats", { futureWaves: 1 });
    const nearest = th.nearestEnemies?.[0];
    if (nearest) {
      const tx = Math.round(nearest.x);
      const ty = Math.round(nearest.y);
      const safeX = Math.max(106, Math.min(122, tx));
      const safeY = Math.max(122, Math.min(130, ty - 7));
      await client.call("player_move", { x: safeX, y: safeY }).catch(() => {});
      await client.call("player_shoot_at", { x: tx, y: ty, enabled: true }).catch(() => {});
    }
  }
  throw new Error("清怪等待超时！");
}

async function main() {
  const client = new BridgeClient([BRIDGE_INFO]);
  try {
    await client.call("dismiss_hints").catch(() => {});
    await client.call("set_paused", { paused: false }).catch(() => {});
    await client.call("clear_build_plans").catch(() => {});

    // 1. 封死刷怪点西侧紫线 (x=70..106, y=150 & y=152) —— 双层错缝全 2x2 大铜墙！
    console.log("[1/6] 封死刷怪点西侧紫线 (2 层全 2x2 大铜墙错缝)...");
    for (let x = 70; x <= 104; x += 2) {
      await placeSafe(client, "copper-wall-large", x, 152, 0);
    }
    for (let x = 69; x <= 105; x += 2) {
      await placeSafe(client, "copper-wall-large", x, 150, 0);
    }
    await placeSafe(client, "copper-wall-large", 68, 150, 0);
    await waitPlans(client, "west-spawncamp-seal", 120);

    // 2. 构筑刷怪点东侧紫线主杀阵 (x=106..126, y=134) —— 故意留 1 层 2x2 大铜墙诱敌！
    console.log("[2/6] 构筑刷怪点东侧紫线漏斗杀阵 (1 层大铜墙诱敌)...");
    for (let x = 106; x <= 126; x += 2) {
      await placeSafe(client, "copper-wall-large", x, 134, 0);
    }
    // 右侧斜坡山壁 (126..127, 132..133) 错开压缝，不留单格小墙弱点！
    await placeSafe(client, "copper-wall-large", 125, 132, 0);
    await placeSafe(client, "copper-wall-large", 123, 132, 0);
    await waitPlans(client, "east-doorway-wall", 60);

    // 3. 在主杀阵后方部署 6 座 arc（电弧）+ 3 座 mender（修复投影）+ 3 座 battery（电力缓冲）+ power-node
    console.log("[3/6] 部署 6×arc + 3×mender + 3×battery 前线电网...");
    for (const x of [108, 110, 112, 114, 116, 118]) {
      await placeSafe(client, "arc", x, 131, 1);
    }
    await placeSafe(client, "mender", 109, 132, 0);
    await placeSafe(client, "mender", 114, 132, 0);
    await placeSafe(client, "mender", 119, 132, 0);
    await placeSafe(client, "battery", 111, 129, 0);
    await placeSafe(client, "battery", 113, 129, 0);
    await placeSafe(client, "battery", 115, 129, 0);
    for (const [x, y] of [[109, 130], [114, 130], [119, 130], [116, 128]]) {
      await placeSafe(client, "power-node", x, y, 0);
    }
    await waitPlans(client, "doorway-electric-defense", 90);

    // 4. 在东南安全煤矿 (104,57) 建前线专用 3:2 火力发电站，沿 x=112..116 拉 power-node 直连主杀阵！
    console.log("[4/6] 建造东南 3:2 火力发电站并连电到刷怪点前线...");
    const seCoal = await client.call("auto_mine_vein", {
      ore: "coal", centerX: 104, centerY: 57, drill: "mechanical-drill",
      targetX: 109, targetY: 57, fillCluster: true, layout: "comb", connectToCore: false,
    }).catch((e) => ({ err: e.message }));
    console.log("  SE_COAL:", JSON.stringify({ ok: seCoal.ok, drills: seCoal.placedDrills, belts: seCoal.placedBelts }));
    await waitPlans(client, "se-coal-mine", 90);
    await placeSafe(client, "router", 109, 57, 0);
    await placeSafe(client, "combustion-generator", 110, 57, 0);
    await placeSafe(client, "combustion-generator", 109, 58, 0);
    await placeSafe(client, "combustion-generator", 109, 56, 0);
    await placeSafe(client, "power-node", 110, 58, 0);
    for (let y = 64; y <= 124; y += 6) {
      await placeSafe(client, "power-node", 112, y, 0);
    }
    await placeSafe(client, "power-node", 112, 127, 0);
    // 再从主基地发电厂 (51,73) 沿 y=73 向东并入同一张电网！(+120 + +120 = +240 power/s!)
    for (let x = 57; x <= 105; x += 6) {
      await placeSafe(client, "power-node", x, 73, 0);
    }
    await placeSafe(client, "power-node", 109, 70, 0);
    await placeSafe(client, "power-node", 111, 64, 0);
    await waitPlans(client, "grid-link-full", 120);

    // 5. 也放 8 座 duo（双管炮）在 y=126..127 后排 + 从东侧安全铜矿分流供弹
    console.log("[5/6] 部署后排 6 座 duo 并核验供电与弹药...");
    for (const x of [107, 109, 111, 113, 115, 117]) {
      await placeSafe(client, "duo", x, 126, 1);
    }
    for (let x = 107; x <= 117; x++) {
      await placeSafe(client, x % 2 === 1 ? "router" : "conveyor", x, 125, 0);
    }
    // 借道安全铜线：在 (75,72) 分出铜带直连 (107,125)
    await placeSafe(client, "router", 75, 72, 0);
    const rt = await client.call("route_conveyor", { x1: 75, y1: 73, x2: 107, y2: 125, block: "conveyor", allowJunction: true }).catch((e) => ({ err: e.message }));
    console.log("  AMMO_ROUTE:", JSON.stringify({ ok: rt.ok, belts: rt.placedBelts, junc: rt.placedJunctions, err: rt.err }));
    await waitPlans(client, "duo-and-ammo", 120);

    await sleep(12000);
    const log = await client.call("inspect_logistics");
    console.log("  LOG_SUMMARY:", JSON.stringify(log.summary));
    console.log("  POWER_STARVED:", JSON.stringify(log.powerStarvedBuildings));
    await client.call("save_game", { slot: "ff-spawncamp-ready" }).catch((e) => console.warn(`[WARN] save_game 失败: ${e?.message ?? e} (slot=ff-spawncamp-ready)`));
    await client.call("camera_look_at", { x: 112, y: 135 });
    await sleep(800);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/ff-spawncamp-fort.png` });
    console.log("  [PHOTO] ff-spawncamp-fort.png saved");

    // 6. 零叠波打穿冰冻森林全部 15 波！
    console.log("[6/6] 开始零叠波推进冰冻森林全部 15 波...");
    let battleShot = false;
    while (true) {
      const cur = await client.call("get_status");
      if (cur.gameOver) throw new Error(`第 ${cur.wave} 波核心失守！`);
      const secs = await client.call("list_sectors", { planet: "serpulo" });
      const ff = secs.sectors.find((s) => s.name === "frozenForest");
      if (ff?.isCaptured === true) {
        console.log(`=== FROZEN FOREST CAPTURED/CLEARED wave=${cur.wave} isCaptured=${ff?.isCaptured} ===`);
        break;
      }
      if (cur.wave >= 15 && cur.enemies === 0) {
        console.log(`[WAIT] 第 ${cur.wave} 波已清除，等待引擎确认冰冻森林占领...`);
        await sleep(1000);
        continue;
      }
      if (cur.enemies > 0) {
        await waitEnemiesZero(client, 180);
        await replaceDamagedWalls(client, 68, 128, 128, 155);
        continue;
      }
      if (cur.wave === 7 || cur.wave === 11 || cur.wave === 14) {
        await client.call("save_game", { slot: `ff-pre-w${cur.wave + 1}` }).catch((e) => console.warn(`[WARN] save_game 失败: ${e?.message ?? e} (slot=ff-pre-w${cur.wave + 1})`));
      }
      const skip = await client.call("skip_wave");
      console.log(`  [WAVE -> ${skip.wave}] 敌人来袭...`);
      if (!battleShot && skip.wave >= 5) {
        battleShot = true;
        await sleep(5000);
        await client.call("camera_look_at", { x: 113, y: 133 });
        await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/ff-battle.png` });
        console.log("  [PHOTO] ff-battle.png saved");
      }
      const cl = await waitEnemiesZero(client, 180);
      console.log(`  [CLEARED] wave=${cl.wave} coreHP=${cl.coreHP} (${cl.elapsed}s)`);
      await replaceDamagedWalls(client, 68, 128, 128, 155);
    }

    await client.call("player_shoot_at", { enabled: false }).catch(() => {});
    await sleep(2500);
    await client.call("save_game", { slot: "ff-victory" }).catch((e) => console.warn(`[WARN] save_game 失败: ${e?.message ?? e} (slot=ff-victory)`));
    const stEnd = await client.call("get_status");
    const rEnd = await client.call("get_resources");
    const secEnd = await client.call("list_sectors", { planet: "serpulo" });
    console.log("FINAL_STATUS:", JSON.stringify({ wave: stEnd.wave, enemies: stEnd.enemies, coreHP: stEnd.primaryCore?.health }));
    console.log("FINAL_RES:", JSON.stringify(rEnd.nonZeroItems));
    console.log("FF_SECTOR:", JSON.stringify(secEnd.sectors.find((s) => s.name === "frozenForest")));
    await client.call("camera_look_at", { x: 113, y: 134 });
    await sleep(800);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/ff-victory.png` });
    console.log("[DONE] ff-victory.png saved");
  } finally {
    client.disconnect();
  }
}

main().catch((e) => { console.error("[FAIL]", e); process.exit(1); });

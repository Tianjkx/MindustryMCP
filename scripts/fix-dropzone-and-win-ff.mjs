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

async function replaceDamagedWalls(client, minX, minY, maxX, maxY) {
  const blds = await client.call("get_buildings", { x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2), radius: 36 });
  const damaged = (blds.buildings ?? []).filter(
    (b) => (b.block === "copper-wall-large" || b.block === "copper-wall") && b.maxHealth > 0 && b.health < b.maxHealth * 0.85
  );
  if (damaged.length === 0) return 0;
  console.log(`  [WALL-REPAIR] 波次间隔拆掉重建 ${damaged.length} 块受损墙体！`);
  for (const w of damaged) {
    const size = w.block === "copper-wall-large" ? 2 : 1;
    await client.call("deconstruct_area", { x: w.x, y: w.y, width: size, height: size }).catch(() => {});
  }
  await waitPlans(client, "decon-damaged", 30);
  for (const w of damaged) await placeSafe(client, w.block, w.x, w.y, 0);
  await waitPlans(client, "rebuild-damaged", 30);
  return damaged.length;
}

async function waitEnemiesZero(client, spawnX, spawnY, dropR, maxSec = 180) {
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
      let safeX = Math.max(106, Math.min(122, tx));
      let safeY = Math.max(122, Math.min(130, ty - 7));
      // 严禁飞船进入刷怪点保护红圈内！
      if (Math.hypot(safeX - spawnX, safeY - spawnY) < dropR + 4) {
        safeY = Math.min(safeY, 128);
      }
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

    const gs = await client.call("get_game_state");
    const th0 = await client.call("get_threats", { futureWaves: 1 });
    const spawn = th0.spawns?.[0] ?? { x: 118, y: 172 };
    const dropR = gs.rules?.dropZoneRadiusTiles ?? 30;
    console.log(`[INIT] spawn=(${spawn.x},${spawn.y}) dropZoneRadiusTiles=${dropR} safeMinDist=${dropR + 2}`);

    // 1. 拆除之前误入红圈的西侧旧墙 (x=68..107, y=149..154)
    console.log("[1/5] 拆除误入红圈的西侧墙段 (x=68..107, y=149..154)...");
    await client.call("deconstruct_area", { x: 68, y: 149, width: 40, height: 6 });
    await waitPlans(client, "decon-redzone-west", 120);

    // 2. 在红圈外安全距离重建西侧厚实双层 2x2 大铜墙封口 (y=141 & y=139, x=58..100, minDist=35.8 > 30!)
    console.log("[2/5] 在红圈外安全位置重建西侧双层 2x2 大铜墙 (y=141 & y=139, x=58..100)...");
    for (let x = 58; x <= 100; x += 2) {
      await placeSafe(client, "copper-wall-large", x, 141, 0);
    }
    for (let x = 57; x <= 101; x += 2) {
      await placeSafe(client, "copper-wall-large", x, 139, 0);
    }
    await waitPlans(client, "safe-west-seal", 150);

    // 门禁核验：确认红圈 (dropR + 1.5) 内绝对 0 个己方建筑！
    const allBlds = await client.call("get_buildings", { limit: 1500 });
    const insideRed = (allBlds.buildings ?? []).filter((b) => Math.hypot(b.x - spawn.x, b.y - spawn.y) < dropR + 1.5);
    console.log(`[GATE] 红圈(<${dropR + 1.5}格)内建筑数 = ${insideRed.length}`);
    if (insideRed.length > 0) {
      console.log("  [GATE-WARN] 清理残余红圈建筑:", insideRed.map((b) => `${b.block}@(${b.x},${b.y})`).join(", "));
      for (const b of insideRed) {
        const sz = b.block === "copper-wall-large" ? 2 : 1;
        await client.call("deconstruct_area", { x: b.x, y: b.y, width: sz, height: sz }).catch(() => {});
      }
      await waitPlans(client, "gate-cleanup", 60);
    }

    // 3. 补齐东南 3:2 火力发电站 + 将主基地(+120/s)与东南电站(+120/s)用 power-node 并网到东口主杀阵！
    console.log("[3/5] 并网两座 3:2 火力发电站到主杀阵 (6×arc + 3×mender)...");
    await placeSafe(client, "router", 109, 57, 0);
    await placeSafe(client, "combustion-generator", 110, 57, 0);
    await placeSafe(client, "combustion-generator", 109, 58, 0);
    await placeSafe(client, "combustion-generator", 109, 56, 0);
    await placeSafe(client, "power-node", 110, 58, 0);
    for (let y = 64; y <= 124; y += 6) {
      await placeSafe(client, "power-node", 112, y, 0);
    }
    await placeSafe(client, "power-node", 112, 128, 0);
    for (let x = 57; x <= 105; x += 6) {
      await placeSafe(client, "power-node", x, 73, 0);
    }
    await placeSafe(client, "power-node", 109, 70, 0);
    await placeSafe(client, "power-node", 111, 64, 0);
    await waitPlans(client, "power-grid-link", 120);

    // 4. 在 y=126 部署后排 6 座 duo + 从东侧安全铜矿 (75,72) 拉铜弹线
    console.log("[4/5] 部署 6 座后排 duo + 安全供弹线...");
    for (const x of [107, 109, 111, 113, 115, 117]) {
      await placeSafe(client, "duo", x, 126, 1);
    }
    for (let x = 107; x <= 117; x++) {
      await placeSafe(client, x % 2 === 1 ? "router" : "conveyor", x, 125, 0);
    }
    await placeSafe(client, "router", 75, 72, 0);
    const rt = await client.call("route_conveyor", { x1: 75, y1: 73, x2: 107, y2: 125, block: "conveyor", allowJunction: true }).catch((e) => ({ err: e.message }));
    console.log("  AMMO_ROUTE:", JSON.stringify({ ok: rt.ok, belts: rt.placedBelts, junc: rt.placedJunctions, err: rt.err }));
    await waitPlans(client, "duo-ammo", 120);

    await sleep(10000);
    const log = await client.call("inspect_logistics");
    console.log("  LOG_SUMMARY:", JSON.stringify(log.summary));
    console.log("  POWER_STARVED:", JSON.stringify(log.powerStarvedBuildings));
    await client.call("save_game", { slot: "ff-safe-spawncamp-ready" }).catch((e) => console.warn(`[WARN] save_game 失败: ${e?.message ?? e} (slot=ff-safe-spawncamp-ready)`));
    await client.call("camera_look_at", { x: 112, y: 134 });
    await sleep(800);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/ff-safe-fort.png` });
    console.log("  [PHOTO] ff-safe-fort.png saved");

    // 5. 零叠波打穿冰冻森林全部 15 波！
    console.log("[5/5] 开始零叠波打穿冰冻森林全部 15 波...");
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
        await waitEnemiesZero(client, spawn.x, spawn.y, dropR, 180);
        await replaceDamagedWalls(client, 56, 126, 128, 144);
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
      const cl = await waitEnemiesZero(client, spawn.x, spawn.y, dropR, 180);
      console.log(`  [CLEARED] wave=${cl.wave} coreHP=${cl.coreHP} (${cl.elapsed}s)`);
      await replaceDamagedWalls(client, 56, 126, 128, 144);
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

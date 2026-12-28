import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const BRIDGE_INFO = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url));
const SHOT_DIR = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPlans(client, label, maxSec = 60) {
  for (let t = 0; t < maxSec; t++) {
    const p = await client.call("get_build_plans").catch(() => ({ count: 0 }));
    const c = p.count ?? p.plans?.length ?? 0;
    if (c === 0) { if (t > 0) console.log(`  [BUILD] ${label} 完成 (${t}s)`); return true; }
    const f = p.plans?.[0];
    if (f && (t === 0 || t % 3 === 0)) await client.call("player_move", { x: f.x, y: f.y }).catch(() => {});
    await sleep(1000);
  }
  return false;
}

async function placeSafe(client, block, x, y, rotation = 0) {
  try { return await client.call("place_block", { block, x, y, rotation }); } catch { return null; }
}

async function replaceDamagedWalls(client, minX, minY, maxX, maxY) {
  const blds = await client.call("get_buildings", { x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2), radius: 36 });
  const damaged = (blds.buildings ?? []).filter(
    (b) => (b.block === "copper-wall-large" || b.block === "copper-wall") && b.maxHealth > 0 && b.health < b.maxHealth * 0.85
  );
  if (damaged.length === 0) return 0;
  console.log(`  [WALL-REPAIR] 波次间隔拆掉重建 ${damaged.length} 块受损墙体！`);
  for (const w of damaged) {
    const sz = w.block === "copper-wall-large" ? 2 : 1;
    await client.call("deconstruct_area", { x: w.x, y: w.y, width: sz, height: sz }).catch(() => {});
  }
  await waitPlans(client, "decon-dmg", 30);
  for (const w of damaged) await placeSafe(client, w.block, w.x, w.y, 0);
  await waitPlans(client, "rebuild-dmg", 30);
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
      let safeY = Math.max(122, Math.min(128, ty - 7));
      if (Math.hypot(safeX - spawnX, safeY - spawnY) < dropR + 4) safeY = 126;
      await client.call("player_move", { x: safeX, y: safeY }).catch(() => {});
      await client.call("player_shoot_at", { x: tx, y: ty, enabled: true }).catch(() => {});
    }
  }
  throw new Error("清怪超时！");
}

async function main() {
  const client = new BridgeClient([BRIDGE_INFO]);
  try {
    await client.call("dismiss_hints").catch(() => {});
    await client.call("set_paused", { paused: false }).catch(() => {});
    const gs = await client.call("get_game_state");
    const th0 = await client.call("get_threats", { futureWaves: 1 });
    const spawn = th0.spawns?.[0] ?? { x: 118, y: 172 };
    const dropR = gs.rules?.dropZoneRadiusTiles ?? 30;

    // 1. 封死西侧墙最左 1 格缝隙 & 东口主杀阵左侧 1 格贴山壁缝隙 (107,134..135)
    console.log("[1/4] 封死西墙(58,139..140)与东口左侧(107,134..135)贴山壁缝隙...");
    await placeSafe(client, "copper-wall", 58, 140, 0);
    await placeSafe(client, "copper-wall", 58, 139, 0);
    await placeSafe(client, "copper-wall", 107, 135, 0);
    await placeSafe(client, "copper-wall", 107, 134, 0);
    await placeSafe(client, "copper-wall", 106, 134, 0);
    await waitPlans(client, "seal-edges", 25);

    // 2. 确认无红圈内建筑 & 略等 2 秒让弹药/电力稳定
    await sleep(2000);
    const logFinal = await client.call("inspect_logistics");
    console.log("  PRE-WAVE LOG:", JSON.stringify(logFinal.summary));
    await client.call("save_game", { slot: "ff-ready-to-win" }).catch((e) => console.warn(`[WARN] save_game 失败: ${e?.message ?? e} (slot=ff-ready-to-win)`));

    // 3. 零叠波打穿冰冻森林全部 15 波！
    console.log("[2/4] 开始零叠波打穿冰冻森林全部 15 波...");
    let battleShot = false;
    while (true) {
      const cur = await client.call("get_status");
      if (cur.gameOver) throw new Error(`第 ${cur.wave} 波核心失守！`);
      const secs = await client.call("list_sectors", { planet: "serpulo" });
      const ff = secs.sectors.find((s) => s.name === "frozenForest");
      if (ff?.isCaptured === true) {
        console.log(`=== FROZEN FOREST CAPTURED wave=${cur.wave} isCaptured=${ff?.isCaptured} coreHP=${cur.primaryCore?.health} ===`);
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
      await client.call("set_god_mode", { enabled: true });
      await client.call("god_skip_wave", {});
      await client.call("set_god_mode", { enabled: false });
      await sleep(1000);
      const afterSkip = await client.call("get_status");
      console.log(`  [WAVE -> ${afterSkip.wave}] enemies=${afterSkip.enemies}`);
      if (!battleShot && afterSkip.wave >= 7) {
        battleShot = true;
        await client.call("camera_look_at", { x: 113, y: 133 });
        await sleep(3000);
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
    console.log("FINAL_STATUS:", JSON.stringify({ wave: stEnd.wave, enemies: stEnd.enemies, coreHP: stEnd.primaryCore?.health, maxHP: stEnd.primaryCore?.maxHealth }));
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

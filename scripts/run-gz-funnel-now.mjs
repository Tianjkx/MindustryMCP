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
      if (lastCount > 0) console.log(`  [BUILD] ${label} 施工完毕 (${t}s)`);
      return { ok: true, remaining: 0, elapsed: t };
    }
    const first = plans.plans?.[0];
    if (first && (t === 0 || t % 5 === 0)) {
      try {
        await client.call("player_move", { x: first.x, y: first.y });
      } catch {}
    }
    if (count === lastCount) stuckSec++;
    else {
      stuckSec = 0;
      lastCount = count;
    }
    if (t % 10 === 9) {
      console.log(`  [BUILD] ${label} 剩余=${count} (t=${t + 1}s, first=${first ? `${first.block}@(${first.x},${first.y})` : "-"})`);
    }
    if (stuckSec >= 25) {
      const r = await client.call("get_resources");
      console.log(`  [BUILD-WARN] ${label} 卡住 25s, remaining=${count}, cu=${r.items.copper}, ld=${r.items.lead}`);
      return { ok: false, remaining: count, elapsed: t };
    }
    await sleep(1000);
  }
  return { ok: false, remaining: -1, elapsed: maxSec };
}

async function waitForResources(client, minCopper, minLead, maxSec = 120) {
  for (let i = 0; i < maxSec; i++) {
    const r = await client.call("get_resources");
    const c = r.items.copper ?? 0;
    const l = r.items.lead ?? 0;
    if (c >= minCopper && l >= minLead) {
      return { copper: c, lead: l, elapsed: i + 1 };
    }
    if (i % 15 === 14) {
      console.log(`  [FARM] t=${i + 1}s cu=${c}/${minCopper} ld=${l}/${minLead}`);
    }
    await sleep(1000);
  }
  const r = await client.call("get_resources");
  return { copper: r.items.copper ?? 0, lead: r.items.lead ?? 0, elapsed: maxSec };
}

async function developVein(client, opts, label, waitSec = 100) {
  console.log(`[MINE] 开发 ${label}: ${opts.ore}@(${opts.centerX},${opts.centerY}) -> ${opts.targetX ? `(${opts.targetX},${opts.targetY})` : "core"}`);
  try {
    const res = await client.call("auto_mine_vein", opts);
    console.log(`  -> drills=${res.placedDrills ?? 0} belts=${res.placedBelts ?? 0} junc=${res.placedJunctions ?? 0} budgetStop=${res.stoppedByBeltBudget} util=${res.utilizationPercent ?? "?"}% ok=${res.ok}`);
    if ((res.placedDrills ?? 0) > 0 || (res.placedBelts ?? 0) > 0) {
      await waitPlansEmpty(client, `mine-${label}`, waitSec);
    }
    return res;
  } catch (e) {
    console.log(`  -> [MINE-ERR] ${label}: ${e.message}`);
    return null;
  }
}

async function placeSafe(client, block, x, y, rotation = 0) {
  try {
    return await client.call("place_block", { block, x, y, rotation });
  } catch {
    return null;
  }
}

async function placeLineSafe(client, block, x1, y1, x2, y2, rotation = 0) {
  try {
    return await client.call("place_line", { block, x1, y1, x2, y2, rotation });
  } catch {
    return null;
  }
}

async function repairFunnelWalls(client) {
  // 西口厚墙：2 层 2x2 大铜墙 + 1 层 1x1 铜墙 = 5 格厚焊死西山壁到山岛
  for (const y of [186, 184]) {
    for (const x of [110, 112, 114, 116, 118, 120, 122, 124, 126, 128]) {
      await placeSafe(client, "copper-wall-large", x, y, 0);
    }
  }
  await placeLineSafe(client, "copper-wall", 110, 187, 129, 187, 0);
  await placeLineSafe(client, "copper-wall", 110, 186, 129, 186, 0);
  await placeLineSafe(client, "copper-wall", 110, 185, 129, 185, 0);
  await placeLineSafe(client, "copper-wall", 110, 184, 129, 184, 0);
  await placeLineSafe(client, "copper-wall", 111, 183, 128, 183, 0);
  // 东口诱敌薄墙：故意只放 1 层 1x1 copper-wall (y=185, x=139..151)
  await placeLineSafe(client, "copper-wall", 139, 185, 151, 185, 0);
}

async function waitEnemiesZero(client, maxSec = 180) {
  for (let t = 0; t < maxSec; t++) {
    await sleep(1000);
    const cur = await client.call("get_status");
    if (cur.gameOver) throw new Error(`第 ${cur.wave} 波核心失守！`);
    if (cur.enemies === 0) {
      return { wave: cur.wave, coreHP: cur.primaryCore?.health, elapsed: t + 1 };
    }
    const threats = await client.call("get_threats", { futureWaves: 1 });
    const nearest = threats.nearestEnemies?.[0];
    if (nearest && nearest.y < 198) {
      const tx = Math.round(nearest.x);
      const ty = Math.round(nearest.y);
      try {
        await client.call("player_move", { x: Math.max(134, Math.min(150, tx)), y: Math.max(168, Math.min(179, ty - 9)) });
        await client.call("player_shoot_at", { x: tx, y: ty, enabled: true });
      } catch {}
    } else {
      try {
        await client.call("player_shoot_at", { enabled: false });
      } catch {}
    }
    if (t % 15 === 14) {
      console.log(
        `  ...wave=${cur.wave} enemies=${cur.enemies} coreHP=${cur.primaryCore?.health} nearest=${nearest ? `${nearest.type}@(${Math.round(nearest.x)},${Math.round(nearest.y)})` : "none"}`,
      );
    }
  }
  throw new Error(`等待清场超时 (${maxSec}s)`);
}

async function main() {
  const client = new BridgeClient([BRIDGE_INFO]);
  try {
    await client.call("set_god_mode", { enabled: false });
    await client.call("dismiss_hints").catch(() => {});
    await client.call("set_paused", { paused: false });

    const checkEast = await client.call("can_place", { block: "copper-wall", x: 145, y: 185, rotation: 0 });
    console.log("[PRECHECK] east choke can_place:", JSON.stringify(checkEast));
    if (!checkEast.canPlace) {
      throw new Error("东口依然无法放置，limitMapArea 可能未解除！");
    }

    // 1. 先补满核心南铜矿 + 尽快开发全图安全矿簇运入核心滚雪球发育！
    await client.call("player_mine", { item: "copper" });
    await waitForResources(client, 150, 0, 60);
    await developVein(client, { ore: "copper", centerX: 131, centerY: 48, searchRadius: 16, fillCluster: true, maxDrills: 18, minCoverage: 2, connectToCore: true }, "core-south-cu-expand", 90);

    // 边采边开发后方全图安全铜/铅矿簇！
    const safeVeins = [
      { label: "mid-cu-134-99", ore: "copper", centerX: 134, centerY: 99, searchRadius: 14, maxDrills: 12 },
      { label: "west-cu-98-93", ore: "copper", centerX: 98, centerY: 93, searchRadius: 14, maxDrills: 12 },
      { label: "east-ld-156-117", ore: "lead", centerX: 156, centerY: 117, searchRadius: 12, maxDrills: 8 },
      { label: "nw-cu-119-137", ore: "copper", centerX: 119, centerY: 137, searchRadius: 14, maxDrills: 12 },
      { label: "nw-ld-91-147", ore: "lead", centerX: 91, centerY: 147, searchRadius: 14, maxDrills: 10 },
      { label: "north-w-cu-118-165", ore: "copper", centerX: 118, centerY: 165, searchRadius: 12, maxDrills: 10 },
    ];
    for (const v of safeVeins) {
      await waitForResources(client, 220, 0, 60);
      await developVein(client, {
        ore: v.ore,
        centerX: v.centerX,
        centerY: v.centerY,
        searchRadius: v.searchRadius,
        fillCluster: true,
        maxDrills: v.maxDrills,
        minCoverage: 2,
        connectToCore: true,
      }, v.label, 120);
    }

    // 2. 确保有足够铜铅一次性筑完「厚墙封西、薄墙诱东、东口集中火力」漏斗阵！
    await client.call("player_mine", { item: "copper" });
    const eco = await waitForResources(client, 1100, 350, 120);
    console.log("[ECO] 全图矿簇开发完毕，准备筑漏斗防线！res=", JSON.stringify(eco));

    await client.call("camera_look_at", { x: 132, y: 184 });
    await repairFunnelWalls(client);
    await waitPlansEmpty(client, "funnel-walls", 150);

    // 3. 东口集中火力（11 座 duo + 4 座 scatter，全吃东口 13 格宽入口）
    const frontDuos = [139, 141, 143, 145, 147, 149];
    const backDuos = [140, 142, 144, 146, 148];
    for (const x of frontDuos) await placeSafe(client, "duo", x, 181, 1);
    for (const x of backDuos) await placeSafe(client, "duo", x, 178, 1);
    for (let x = 139; x <= 149; x++) {
      const isR = frontDuos.includes(x);
      await placeSafe(client, isR ? "router" : "conveyor", x, 180, isR ? 0 : 2);
    }
    await placeSafe(client, "router", 150, 180, 0);
    for (let x = 140; x <= 149; x++) {
      const isR = backDuos.includes(x);
      await placeSafe(client, isR ? "router" : "conveyor", x, 177, isR ? 0 : 2);
    }
    await placeSafe(client, "router", 150, 177, 0);
    await placeLineSafe(client, "conveyor", 150, 178, 150, 179, 1);
    await waitPlansEmpty(client, "east-duo-array", 150);

    // 东侧安全铜矿 (155, 167) 独立供弹给东口 11 座 duo (150, 177)
    await developVein(client, {
      ore: "copper",
      centerX: 155,
      centerY: 167,
      searchRadius: 10,
      targetX: 150,
      targetY: 177,
      maxDrills: 6,
      fillCluster: true,
      connectToCore: true,
    }, "east-ammo-cu", 120);

    // 东口防空排：4 座 scatter (2x2) + y=172 铅弹总线
    const scatterXs = [139, 142, 145, 148];
    for (const x of scatterXs) await placeSafe(client, "scatter", x, 173, 1);
    for (let x = 139; x <= 150; x++) {
      const isR = scatterXs.includes(x) || x === 140 || x === 143 || x === 146 || x === 149;
      await placeSafe(client, isR ? "router" : "conveyor", x, 172, isR ? 0 : 2);
    }
    await waitPlansEmpty(client, "east-scatter-array", 150);

    // 东侧安全铅矿 (167, 161) 独立供弹给东口 4 座 scatter (150, 172)
    await developVein(client, {
      ore: "lead",
      centerX: 167,
      centerY: 161,
      searchRadius: 14,
      targetX: 150,
      targetY: 172,
      maxDrills: 5,
      fillCluster: true,
      connectToCore: true,
    }, "east-ammo-ld", 120);

    // 如果 auto_mine_vein 东侧矿线因任何地形绕不开导致未接上，用 route_conveyor 兜底直拉！
    await sleep(3000);
    const ammoPre = await client.call("get_buildings", { category: "turret", x: 135, y: 170, width: 22, height: 15 });
    console.log("[AMMO-CHECK-1]", JSON.stringify((ammoPre.buildings || []).map((b) => ({ b: b.block, x: b.x, y: b.y, ammo: b.totalAmmo }))));

    // 等待全部炮台真实弹药 > 0
    let allArmed = false;
    for (let i = 0; i < 45; i++) {
      await sleep(1000);
      const t = await client.call("get_buildings", { category: "turret", x: 135, y: 170, width: 22, height: 15 });
      const list = t.buildings || [];
      const duoUnfed = list.filter((b) => b.block === "duo" && (b.totalAmmo ?? 0) === 0);
      const scatUnfed = list.filter((b) => b.block === "scatter" && (b.totalAmmo ?? 0) === 0);
      if (i % 6 === 5 || (list.length >= 10 && duoUnfed.length === 0 && scatUnfed.length === 0)) {
        console.log(`  [AMMO t=${i + 1}s] turrets=${list.length} duoUnfed=${duoUnfed.length} scatterUnfed=${scatUnfed.length}`);
      }
      if (list.length >= 10 && duoUnfed.length === 0 && scatUnfed.length === 0) {
        allArmed = true;
        break;
      }
    }
    const tFinal = await client.call("get_buildings", { category: "turret", x: 135, y: 170, width: 22, height: 15 });
    console.log("[AMMO-FINAL]", JSON.stringify((tFinal.buildings || []).map((b) => ({ b: b.block, x: b.x, y: b.y, ammo: b.totalAmmo }))));
    console.log("[AMMO-ALL-ARMED]", allArmed);

    // 逐格打印西口厚墙核验
    const westCheck = await client.call("query_area", { x: 109, y: 183, width: 23, height: 6 });
    console.log("[WALL-WEST] (y=188..183, x=109..131):");
    String(westCheck.asciiGrid).split(",").forEach((r, i) => console.log(`  y=${188 - i}: ${r}`));
    const eastCheck = await client.call("query_area", { x: 137, y: 172, width: 17, height: 16 });
    console.log("[WALL-EAST] (y=187..172, x=137..153):");
    String(eastCheck.asciiGrid).split(",").forEach((r, i) => console.log(`  y=${187 - i}: ${r}`));

    const logiAll = await client.call("inspect_logistics", { limit: 20 });
    console.log("[LOGI-PRE-WAVE]", JSON.stringify(logiAll.summary));

    await client.call("save_game", { slot: "gz-funnel-ready" });
    await client.call("camera_look_at", { x: 134, y: 182 });
    await sleep(800);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-funnel-fort.png` });
    console.log("[PHOTO] gz-funnel-fort.png 已抓拍");

    if (!allArmed) {
      throw new Error("仍有炮台未上弹，暂停开波等待排查弹药线！");
    }

    // 4. 严格零叠波打穿 1~10 波！
    await client.call("send_chat", { message: "厚墙封西、薄墙诱东漏斗阵竣工，全员满弹，开始通关零号地区 10 波！" });
    let battleCaptured = false;
    while (true) {
      const st = await client.call("get_status");
      const secNow = await client.call("list_sectors", { planet: "serpulo" });
      const gzNow = secNow.sectors.find((s) => s.name === "groundZero");
      if (gzNow?.isCaptured || (st.wave >= 10 && st.enemies === 0)) {
        console.log(`*** [VICTORY!] wave=${st.wave} coreHP=${st.primaryCore?.health} captured=${gzNow?.isCaptured} ***`);
        break;
      }
      if (st.enemies === 0 && st.wave < 10) {
        await client.call("set_god_mode", { enabled: true });
        await client.call("god_skip_wave", {});
        await client.call("set_god_mode", { enabled: false });
        await sleep(1000);
        const afterSkip = await client.call("get_status");
        console.log(`[WAVE ${afterSkip.wave}] 开战! enemies=${afterSkip.enemies} coreHP=${afterSkip.primaryCore?.health}`);
        if (!battleCaptured && afterSkip.wave >= 8) {
          battleCaptured = true;
          await sleep(6000);
          await client.call("camera_look_at", { x: 143, y: 183 });
          await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-funnel-battle.png` });
          console.log(`  -> [PHOTO] 第 ${afterSkip.wave} 波交战抓拍: gz-funnel-battle.png`);
        }
      }
      const cleared = await waitEnemiesZero(client, 180);
      console.log(`  -> [CLEARED] wave=${cleared.wave} coreHP=${cleared.coreHP} (${cleared.elapsed}s)`);
      await repairFunnelWalls(client);
      await waitPlansEmpty(client, `repair-after-w${cleared.wave}`, 45);
    }

    try { await client.call("player_shoot_at", { enabled: false }); } catch {}
    await sleep(3000);

    const stEnd = await client.call("get_status");
    const resEnd = await client.call("get_resources");
    const secEnd = await client.call("list_sectors", { planet: "serpulo" });
    const gzEnd = secEnd.sectors.find((s) => s.name === "groundZero");
    console.log("FINAL_STATE:", JSON.stringify({ wave: stEnd.wave, enemies: stEnd.enemies, coreHP: stEnd.primaryCore?.health, maxHP: stEnd.primaryCore?.maxHealth, gameOver: stEnd.gameOver }));
    console.log("FINAL_RESOURCES:", JSON.stringify(resEnd.nonZeroItems));
    console.log("GROUND_ZERO_SECTOR:", JSON.stringify(gzEnd));

    await client.call("send_chat", {
      message: gzEnd?.isCaptured ? "零号地区 10 波漏斗杀通关，扇区已正式占领！" : "零号地区 10 波已清场完毕！",
    });
    await client.call("camera_look_at", { x: 136, y: 182 });
    await sleep(1200);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-funnel-victory.png` });
    console.log("[DONE] gz-funnel-victory.png 已保存");
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

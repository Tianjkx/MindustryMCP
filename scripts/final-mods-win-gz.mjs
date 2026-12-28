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
  // 西口厚墙：3 层 2x2 大铜墙（1280 HP × 3 共享血池，6 格厚焊死西山壁到山岛），小墙仅作贴山壁 1 格收边补缝
  for (const y of [186, 184, 182]) {
    for (const x of [110, 112, 114, 116, 118, 120, 122, 124, 126, 128]) {
      await placeSafe(client, "copper-wall-large", x, y, 0);
    }
  }
  await placeLineSafe(client, "copper-wall", 110, 187, 129, 187, 0);
  await placeLineSafe(client, "copper-wall", 110, 186, 129, 186, 0);
  await placeLineSafe(client, "copper-wall", 110, 185, 129, 185, 0);
  await placeLineSafe(client, "copper-wall", 110, 184, 129, 184, 0);
  // 东口诱敌薄墙：优先用 1 层 2x2 大铜墙（1280 HP 共享血池，抗集火不秒破，且仍比西口 3 层薄 3 倍），小墙仅作贴山壁补缝
  for (const x of [139, 141, 143, 145, 147, 149]) {
    await placeSafe(client, "copper-wall-large", x, 185, 0);
  }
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
    console.log("=== [5-Mod 满配环境] 加载 gz-comb-homework 并以漏斗杀打穿零号地区 10 波 ===");
    await client.call("set_god_mode", { enabled: false });
    await client.call("load_save", { slot: "gz-comb-homework" });
    for (let i = 0; i < 40; i++) {
      const s = await client.call("get_game_state");
      if (s.inGame && s.primaryCore) break;
      await sleep(300);
    }
    await client.call("dismiss_hints").catch(() => {});
    await client.call("set_paused", { paused: false });
    for (let i = 0; i < 30; i++) {
      const ps = await client.call("player_status");
      if (ps.hasUnit) break;
      await sleep(250);
    }

    // 拍 5 Mod 满配画面
    await client.call("camera_look_at", { x: 120, y: 55 });
    await sleep(1500);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/mods-5-loaded.png` });
    console.log("[PHOTO] 已抓拍 5 Mod 满配画面: mods-5-loaded.png");

    // 76 台钻头全速爆矿，等攒够一次性筑完漏斗防线！
    await client.call("player_mine", { item: "copper" });
    const eco = await waitForResources(client, 1050, 360, 120);
    console.log("[ECO] 资源就绪:", JSON.stringify(eco));

    // 1. 筑「厚墙封西、薄墙诱东」漏斗墙
    await client.call("camera_look_at", { x: 132, y: 184 });
    await repairFunnelWalls(client);
    await waitPlansEmpty(client, "funnel-walls", 150);

    // 2. 东口集中火力：11 座 duo + 双排 router/conveyor 总线（入口 150,177 & 150,180）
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

    // 东侧安全铜矿 (155, 167) 梳状走廊独立供弹 11 座 duo！
    const eCu = await client.call("auto_mine_vein", {
      ore: "copper",
      centerX: 155,
      centerY: 167,
      searchRadius: 10,
      targetX: 150,
      targetY: 177,
      maxDrills: 6,
      fillCluster: true,
      layout: "comb",
      connectToCore: true,
    });
    console.log("[AMMO-CU]", JSON.stringify({ ok: eCu.ok, layout: eCu.layout, drills: eCu.placedDrills, belts: eCu.placedBelts, util: eCu.utilizationPercent }));
    await waitPlansEmpty(client, "east-ammo-cu", 120);

    // 3. 东口防空排：4 座 scatter (2x2) + y=172 铅弹总线（入口 150,172）
    const scatterXs = [139, 142, 145, 148];
    for (const x of scatterXs) await placeSafe(client, "scatter", x, 173, 1);
    for (let x = 139; x <= 150; x++) {
      const isR = scatterXs.includes(x) || x === 140 || x === 143 || x === 146 || x === 149;
      await placeSafe(client, isR ? "router" : "conveyor", x, 172, isR ? 0 : 2);
    }
    await waitPlansEmpty(client, "east-scatter-array", 150);

    // 东侧安全铅矿 (167, 161) 梳状走廊独立供弹 4 座 scatter！
    const eLd = await client.call("auto_mine_vein", {
      ore: "lead",
      centerX: 167,
      centerY: 161,
      searchRadius: 14,
      targetX: 150,
      targetY: 172,
      maxDrills: 5,
      fillCluster: true,
      layout: "comb",
      connectToCore: true,
    });
    console.log("[AMMO-LD]", JSON.stringify({ ok: eLd.ok, layout: eLd.layout, drills: eLd.placedDrills, belts: eLd.placedBelts, util: eLd.utilizationPercent }));
    await waitPlansEmpty(client, "east-ammo-ld", 120);

    // 4. 等全炮台满弹门禁（强制核验 totalAmmo > 0！）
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

    await client.call("save_game", { slot: "gz-mods5-funnel-ready" });
    await client.call("camera_look_at", { x: 136, y: 182 });
    await sleep(800);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-mods5-fort.png` });
    console.log("[PHOTO] gz-mods5-fort.png 已保存");

    if (!allArmed) {
      // 打印东口网格方便诊断
      const qE = await client.call("query_area", { x: 138, y: 170, width: 22, height: 16 });
      console.log("[EAST-DIAG]:");
      String(qE.asciiGrid).split(",").forEach((r, i) => console.log(`  y=${185 - i}: ${r}`));
      throw new Error("仍有炮台 0 弹药，暂停开波！");
    }

    // 5. 零叠波打穿 1~10 波！
    await client.call("send_chat", { message: "5 Mod 满配兼容 + 76 钻头梳状经济 + 厚墙封西诱东漏斗阵竣工，开始打穿 10 波！" });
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
          await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-mods5-battle.png` });
          console.log(`  -> [PHOTO] 第 ${afterSkip.wave} 波交战抓拍: gz-mods5-battle.png`);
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
      message: gzEnd?.isCaptured ? "零号地区 10 波漏斗杀正式占领通关！（5 Mod 满配兼容实测通过）" : "零号地区 10 波清场完毕！",
    });
    await client.call("camera_look_at", { x: 136, y: 182 });
    await sleep(1200);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-mods5-victory.png` });
    console.log("[DONE] gz-mods5-victory.png 已保存");
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

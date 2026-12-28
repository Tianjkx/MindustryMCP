import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const BRIDGE_INFO = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url));
const SHOT_DIR = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPlansEmpty(client, label, maxSec = 120) {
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
    else { stuckSec = 0; lastCount = count; }
    if (t % 10 === 9) console.log(`  [BUILD] ${label} remaining=${count} t=${t + 1}s`);
    if (stuckSec >= 25) return false;
    await sleep(1000);
  }
  return false;
}

async function placeSafe(client, block, x, y, rotation = 0) {
  try { return await client.call("place_block", { block, x, y, rotation }); } catch { return null; }
}

async function placeLineSafe(client, block, x1, y1, x2, y2, rotation = 0) {
  try { return await client.call("place_line", { block, x1, y1, x2, y2, rotation }); } catch { return null; }
}

async function upgradeToLargeWalls(client) {
  // 西口：3 层 2x2 大铜墙（y=186..187, 184..185, 182..183，总 6 格厚，3840 HP 共享血池！）
  for (const y of [186, 184, 182]) {
    for (const x of [110, 112, 114, 116, 118, 120, 122, 124, 126, 128]) {
      await placeSafe(client, "copper-wall-large", x, y, 0);
    }
  }
  // 东口：拆掉 1x1 小铜墙，换成 1 层 2x2 大铜墙（y=185..186，1280 HP 共享血池，仍比西口薄 3 倍！）
  for (const x of [139, 141, 143, 145, 147, 149]) {
    await placeSafe(client, "copper-wall-large", x, 185, 0);
  }
  await placeSafe(client, "copper-wall", 151, 185, 0);
  await placeSafe(client, "copper-wall", 151, 186, 0);
}

async function repairLargeWalls(client) {
  for (const y of [186, 184, 182]) {
    for (const x of [110, 112, 114, 116, 118, 120, 122, 124, 126, 128]) {
      await placeSafe(client, "copper-wall-large", x, y, 0);
    }
  }
  for (const x of [139, 141, 143, 145, 147, 149]) {
    await placeSafe(client, "copper-wall-large", x, 185, 0);
  }
  await placeSafe(client, "copper-wall", 151, 185, 0);
  await placeSafe(client, "copper-wall", 151, 186, 0);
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
      try { await client.call("player_shoot_at", { enabled: false }); } catch {}
    }
    if (t % 15 === 14) {
      console.log(`  ...wave=${cur.wave} enemies=${cur.enemies} coreHP=${cur.primaryCore?.health} nearest=${nearest ? `${nearest.type}@(${Math.round(nearest.x)},${Math.round(nearest.y)})` : "none"}`);
    }
  }
  throw new Error(`等待清场超时 (${maxSec}s)`);
}

async function main() {
  const client = new BridgeClient([BRIDGE_INFO]);
  try {
    await client.call("set_god_mode", { enabled: false });
    await client.call("set_paused", { paused: false });

    // 1. 修复那 1 格传送带朝向：(150,176) rot=1 朝北直插 router@(150,177)！
    //    并把 (150,178..179) 也确认朝北直插 router@(150,180)！
    console.log("[FIX] 修正 (150,176) 传送带朝北直插东口 duo 总线 router@(150,177)...");
    await placeSafe(client, "conveyor", 150, 176, 1);
    await placeLineSafe(client, "conveyor", 150, 178, 150, 179, 1);
    await waitPlansEmpty(client, "fix-ammo-belt", 30);

    // 2. 将东口小铜墙替换为 1 层 2x2 大铜墙，西口加厚到 3 层 2x2 大铜墙！
    console.log("[WALL] 升级主防线为全大铜墙（西 3 层 large / 东 1 层 large）...");
    await client.call("deconstruct_area", { x: 139, y: 185, width: 13, height: 1 });
    await waitPlansEmpty(client, "decon-east-small-wall", 40);
    await upgradeToLargeWalls(client);
    await waitPlansEmpty(client, "build-large-walls", 90);

    // 3. 等全部 11 duo + 4 scatter 满弹门禁！
    let allArmed = false;
    for (let i = 0; i < 45; i++) {
      await sleep(1000);
      const t = await client.call("get_buildings", { category: "turret", x: 135, y: 170, width: 22, height: 15 });
      const list = t.buildings || [];
      const duoUnfed = list.filter((b) => b.block === "duo" && (b.totalAmmo ?? 0) === 0);
      const scatUnfed = list.filter((b) => b.block === "scatter" && (b.totalAmmo ?? 0) === 0);
      if (i % 5 === 4 || (list.length >= 15 && duoUnfed.length === 0 && scatUnfed.length === 0)) {
        console.log(`  [AMMO t=${i + 1}s] turrets=${list.length} duoUnfed=${duoUnfed.length} scatterUnfed=${scatUnfed.length}`);
      }
      if (list.length >= 15 && duoUnfed.length === 0 && scatUnfed.length === 0) {
        allArmed = true;
        break;
      }
    }
    const tFinal = await client.call("get_buildings", { category: "turret", x: 135, y: 170, width: 22, height: 15 });
    console.log("[AMMO-FINAL]", JSON.stringify((tFinal.buildings || []).map((b) => ({ b: b.block, x: b.x, y: b.y, ammo: b.totalAmmo }))));
    if (!allArmed) throw new Error("仍有炮台 0 弹药！");

    await client.call("save_game", { slot: "gz-mods5-large-ready" });
    await client.call("player_move", { x: 136, y: 180 }).catch(() => {});
    await sleep(1500);
    await client.call("camera_look_at", { x: 136, y: 182 });
    await sleep(600);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-mods5-fort-ready.png` });
    console.log("[PHOTO] gz-mods5-fort-ready.png 已保存");

    // 4. 严格零叠波打穿 1~10 波！
    await client.call("send_chat", { message: "全大铜墙漏斗阵（西 3 层 large 焊死 / 东 1 层 large 诱敌）+ 15 座满弹炮台，开战！" });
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
      await repairLargeWalls(client);
      await waitPlansEmpty(client, `repair-after-w${cleared.wave}`, 40);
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
      message: gzEnd?.isCaptured ? "零号地区 10 波无伤漏斗杀正式占领通关！（5 Mod 满配兼容 + 全大铜墙 + 梳状经济）" : "零号地区 10 波清场完毕！",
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

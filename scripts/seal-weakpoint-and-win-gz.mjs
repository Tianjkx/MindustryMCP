import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const BRIDGE_INFO = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url));
const SHOT_DIR = fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPlansEmpty(client, label, maxSec = 60) {
  for (let t = 0; t < maxSec; t++) {
    const p = await client.call("get_build_plans").catch(() => ({ count: 0 }));
    const c = p.count ?? p.plans?.length ?? 0;
    if (c === 0) return true;
    const f = p.plans?.[0];
    if (f && (t === 0 || t % 4 === 0)) await client.call("player_move", { x: f.x, y: f.y }).catch(() => {});
    await sleep(1000);
  }
  return false;
}

async function placeSafe(client, block, x, y, rotation = 0) {
  try { return await client.call("place_block", { block, x, y, rotation }); } catch { return null; }
}

async function repairLargeWalls(client) {
  // 西口 3 层齐平 2x2 大铜墙，不再在外沿放凸出 1x1 小墙诱饵！
  for (const y of [186, 184, 182]) {
    for (const x of [112, 114, 116, 118, 120, 122, 124, 126, 128]) {
      await placeSafe(client, "copper-wall-large", x, y, 0);
    }
  }
  // 东口 1 层 2x2 大铜墙诱敌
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
      try { await client.call("player_shoot_at", { enabled: false }); } catch {}
      return { wave: cur.wave, coreHP: cur.primaryCore?.health, elapsed: t + 1 };
    }
    const threats = await client.call("get_threats", { futureWaves: 1 });
    const nearest = threats.nearestEnemies?.[0];
    if (nearest && nearest.y < 198) {
      const tx = Math.round(nearest.x);
      const ty = Math.round(nearest.y);
      try {
        // 根据真实敌人位置飞到防线后侧安全距离补刀（不锁死东口 x 范围）
        const safeX = Math.max(112, Math.min(150, tx));
        const safeY = Math.max(168, Math.min(179, ty - 8));
        await client.call("player_move", { x: safeX, y: safeY });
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

    // 1. 先检查并加固西口最左那列 (x=109..113, y=184..188)，消灭凸出单格小墙弱点！
    const qW = await client.call("query_area", { x: 109, y: 184, width: 6, height: 5 });
    console.log("[WEST-CORNER-BEFORE]:");
    String(qW.asciiGrid).split(",").forEach((r, i) => console.log(`  y=${188 - i}: ${r}`));

    // 在 (110,187) 的斜角紧贴山壁位置补上 2x2 大铜墙或直接加厚南侧 2 层，消除“单格小墙弱点”
    // 并先飞去西口墙后秒掉啃墙的 dagger！
    await client.call("deconstruct_area", { x: 110, y: 187, width: 1, height: 1 });
    await waitPlansEmpty(client, "remove-weak-corner-wall", 20);
    // 尝试用厚墙齐平贴紧山壁 (x=110,111)：在 y=186,184 尝试 large，并在 y=187 填实
    await placeSafe(client, "copper-wall-large", 111, 186, 0);
    await placeSafe(client, "copper-wall", 111, 187, 0);
    await placeSafe(client, "copper-wall", 111, 186, 0);
    await placeSafe(client, "copper-wall", 111, 185, 0);
    await placeSafe(client, "copper-wall", 111, 184, 0);
    await waitPlansEmpty(client, "seal-west-corner", 25);

    const qW2 = await client.call("query_area", { x: 109, y: 184, width: 6, height: 5 });
    console.log("[WEST-CORNER-AFTER]:");
    String(qW2.asciiGrid).split(",").forEach((r, i) => console.log(`  y=${188 - i}: ${r}`));

    // 2. 清完当前波次残敌，并零叠波打穿剩余全部波次至第 10 波占领！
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
          await client.call("camera_look_at", { x: 136, y: 184 });
          await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-mods5-battle.png` });
          console.log(`  -> [PHOTO] 第 ${afterSkip.wave} 波交战抓拍: gz-mods5-battle.png`);
        }
      }
      const cleared = await waitEnemiesZero(client, 180);
      console.log(`  -> [CLEARED] wave=${cleared.wave} coreHP=${cleared.coreHP} (${cleared.elapsed}s)`);
      await repairLargeWalls(client);
      await waitPlansEmpty(client, `repair-after-w${cleared.wave}`, 30);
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
      message: gzEnd?.isCaptured ? "零号地区 10 波漏斗杀正式占领通关！（全大墙 + 梳状经济 + 5 Mod 满配兼容）" : "零号地区 10 波已清场！",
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

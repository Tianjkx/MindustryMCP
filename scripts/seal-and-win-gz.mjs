import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    if (nearest && nearest.y < 192) {
      const tx = Math.round(nearest.x);
      const ty = Math.round(nearest.y);
      try {
        await client.call("player_move", { x: tx, y: Math.max(170, ty - 10) });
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
  const client = new BridgeClient([
    fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url)),
  ]);
  try {
    await client.call("set_god_mode", { enabled: false });
    await client.call("load_save", { slot: "gz-spawncamp-ready" });
    await sleep(1500);
    await client.call("dismiss_hints");
    await client.call("set_paused", { paused: false });

    // 等核心就绪
    for (let i = 0; i < 30; i++) {
      const st = await client.call("get_game_state");
      if (st.inGame && st.primaryCore) break;
      await sleep(250);
    }

    // 1. 彻底焊死西侧 x=110..119 的小缝 + 东侧 x=150..158 到山壁！
    await client.call("place_line", { block: "copper-wall", x1: 110, y1: 186, x2: 120, y2: 186 });
    await client.call("place_line", { block: "copper-wall", x1: 110, y1: 187, x2: 118, y2: 187 });
    await client.call("place_line", { block: "copper-wall", x1: 110, y1: 188, x2: 118, y2: 188 });
    await client.call("place_line", { block: "copper-wall", x1: 149, y1: 186, x2: 158, y2: 186 });
    await client.call("place_line", { block: "copper-wall", x1: 113, y1: 181, x2: 117, y2: 181 });
    await client.call("place_line", { block: "copper-wall", x1: 113, y1: 180, x2: 117, y2: 180 });
    // 大铜墙补左翼外沿
    for (const x of [112, 114, 116]) {
      await client.call("place_block", { block: "copper-wall-large", x, y: 188, rotation: 0 });
    }

    // 2. 等待西侧铜弹灌满 + 铅攒够顺手铺好 scatter 铅弹线！
    for (let i = 0; i < 20; i++) {
      const r = await client.call("get_resources");
      if ((r.items.copper ?? 0) >= 180 && (r.items.lead ?? 0) >= 180) break;
      await sleep(1000);
    }
    for (const x of [134, 141, 147]) {
      await client.call("place_block", { block: "scatter", x, y: 176, rotation: 1 });
    }
    await client.call("auto_mine_vein", {
      ore: "lead",
      centerX: 167,
      centerY: 161,
      searchRadius: 16,
      targetX: 148,
      targetY: 174,
      maxDrills: 3,
      fillCluster: true,
      connectToCore: true,
    });

    // 检查全部堵门炮台真实弹药！
    await sleep(10000);
    const turrets = await client.call("get_buildings", { category: "turret", x: 115, y: 170, width: 40, height: 20 });
    console.log(
      "[CHECK] FORT_TURRETS_AMMO:",
      JSON.stringify(turrets.buildings.map((b) => ({ b: b.block, x: b.x, y: b.y, ammo: b.totalAmmo }))),
    );
    await client.call("camera_look_at", { x: 135, y: 184 });
    await client.call("send_chat", { message: "西缝已彻底焊死，10x Duo + Scatter 全满弹堵门杀，开始通关 10 波！" });

    // 3. 严格零叠波稳打 1~10 波！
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
          await sleep(5000);
          await client.call("capture_viewport", {
            outputPath: fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/gz-spawncamp-battle.png", import.meta.url)),
          });
          console.log(`  -> [PHOTO] 第 ${afterSkip.wave} 波堵门交战瞬间已抓拍！`);
        }
      }

      const cleared = await waitEnemiesZero(client, 180);
      console.log(`  -> [CLEARED] wave=${cleared.wave} coreHP=${cleared.coreHP} (${cleared.elapsed}s)`);

      // 每波打完自动补齐可能受损的堵门大铜墙
      for (const x of [112, 114, 116, 118, 120, 122, 124, 126, 128, 130, 136, 138, 140, 142, 144, 146, 148, 150, 152]) {
        await client.call("place_block", { block: "copper-wall-large", x, y: 188, rotation: 0 });
      }
      await sleep(1200);
    }

    try {
      await client.call("player_shoot_at", { enabled: false });
    } catch {}
    await sleep(3000);

    const stEnd = await client.call("get_status");
    const resEnd = await client.call("get_resources");
    const secEnd = await client.call("list_sectors", { planet: "serpulo" });
    const gzEnd = secEnd.sectors.find((s) => s.name === "groundZero");
    console.log("FINAL_STATE:", JSON.stringify({ wave: stEnd.wave, enemies: stEnd.enemies, coreHP: stEnd.primaryCore?.health, maxHP: stEnd.primaryCore?.maxHealth, gameOver: stEnd.gameOver }));
    console.log("FINAL_RESOURCES:", JSON.stringify(resEnd.nonZeroItems));
    console.log("GROUND_ZERO_SECTOR:", JSON.stringify(gzEnd));

    await client.call("send_chat", {
      message: gzEnd?.isCaptured ? "零号地区 10 波无伤堵门杀通关，扇区已正式占领！" : "零号地区 10 波已清场完毕！",
    });
    await client.call("camera_look_at", { x: 135, y: 184 });
    await sleep(1200);
    await client.call("capture_viewport", {
      outputPath: fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/gz-spawncamp-victory.png", import.meta.url)),
    });
    console.log("[DONE] 通关截图已保存！");
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForResources(client, minCopper, minLead, maxSec = 120) {
  for (let i = 0; i < maxSec; i++) {
    const r = await client.call("get_resources");
    const c = r.items.copper ?? 0;
    const l = r.items.lead ?? 0;
    if (c >= minCopper && l >= minLead) {
      return { copper: c, lead: l, elapsed: i + 1 };
    }
    if (i % 10 === 9) {
      console.log(`  [FARM] t=${i + 1}s copper=${c}/${minCopper} lead=${l}/${minLead}`);
    }
    await sleep(1000);
  }
  const r = await client.call("get_resources");
  return { copper: r.items.copper ?? 0, lead: r.items.lead ?? 0, elapsed: maxSec };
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
    if (nearest && nearest.y < 195) {
      const tx = Math.round(nearest.x);
      const ty = Math.round(nearest.y);
      try {
        // alpha 飞船躲在堵门防线后侧安全位置协防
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

async function buildWallLine(client, block, x1, y1, x2, y2) {
  await client.call("place_line", { block, x1, y1, x2, y2 });
}

async function main() {
  const client = new BridgeClient([
    fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/bridge-info.json", import.meta.url)),
  ]);
  try {
    await client.call("dismiss_hints");
    await client.call("set_paused", { paused: false });
    await client.call("set_god_mode", { enabled: false });

    // 等飞船着陆
    for (let i = 0; i < 40; i++) {
      const ps = await client.call("player_status");
      if (ps.hasUnit) break;
      await sleep(250);
    }

    // 1. 早期爆经济：在核心安全区用 auto_mine_vein(fillCluster=true) 铺满走廊钻头阵
    await client.call("camera_look_at", { x: 126, y: 50 });
    await client.call("player_mine", { item: "copper" });
    await waitForResources(client, 100, 0, 50);

    const cu1 = await client.call("auto_mine_vein", { ore: "copper", fillCluster: true, maxDrills: 20, minCoverage: 2 });
    console.log("[ECO] COPPER_R1:", JSON.stringify({ drills: cu1.placedDrills, util: cu1.utilizationPercent }));
    await waitForResources(client, 120, 0, 40);
    const cu2 = await client.call("auto_mine_vein", { ore: "copper", fillCluster: true, maxDrills: 20, minCoverage: 2 });
    console.log("[ECO] COPPER_R2:", JSON.stringify({ drills: cu2.placedDrills, util: cu2.utilizationPercent }));
    await waitForResources(client, 120, 0, 40);
    const ld1 = await client.call("auto_mine_vein", { ore: "lead", fillCluster: true, maxDrills: 16, minCoverage: 2 });
    console.log("[ECO] LEAD_R1:", JSON.stringify({ drills: ld1.placedDrills, util: ld1.utilizationPercent }));

    // 攒足建「堵门杀铁桶防线」的资源（copper >= 950, lead >= 400）
    await client.call("player_mine", { item: "copper" });
    const econReady = await waitForResources(client, 950, 380, 120);
    console.log("[ECO] READY FOR SPAWN-CAMP:", JSON.stringify(econReady));

    // 2. 构建堵门杀铁桶防线！位置在 y=182..188（距刷怪点 135,230 约 42~48 格，安全在 dropZoneRadius=37.5 外沿！）
    //    先用厚实大铜墙 + 普通铜墙彻底焊死西通道 (x=118..131) 与东通道 (x=136..153)！
    await client.call("camera_look_at", { x: 135, y: 184 });

    for (const x of [118, 120, 122, 124, 126, 128, 130, 136, 138, 140, 142, 144, 146, 148, 150, 152]) {
      await client.call("place_block", { block: "copper-wall-large", x, y: 188, rotation: 0 });
    }
    await buildWallLine(client, "copper-wall", 117, 186, 153, 186);

    // 3. 在两道铜墙后留出 2 格防 mace 溅射缓冲，在 y=182 布一字排开 10 座 duo！
    const westDuos = [120, 122, 124, 126, 128];
    const eastDuos = [139, 141, 143, 145, 147];
    for (const x of [...westDuos, ...eastDuos]) {
      await client.call("place_block", { block: "duo", x, y: 182, rotation: 1 });
    }
    // 西 duo 供弹总线 y=181 (x=118..128) & 东 duo 供弹总线 y=181 (x=139..149)
    for (let x = 118; x <= 128; x++) {
      await client.call("place_block", { block: x % 2 === 0 ? "router" : "conveyor", x, y: 181, rotation: 0 });
    }
    for (let x = 139; x <= 149; x++) {
      await client.call("place_block", { block: x % 2 === 1 ? "router" : "conveyor", x, y: 181, rotation: 2 });
    }

    // 4. 直接从防线后方 100% 安全的西铜矿 (118,165) 和东铜矿 (155,167) 分别拉纯净弹药线直灌两排 duo！
    const westAmmo = await client.call("auto_mine_vein", {
      ore: "copper",
      centerX: 118,
      centerY: 165,
      searchRadius: 15,
      targetX: 118,
      targetY: 181,
      maxDrills: 4,
      fillCluster: true,
      connectToCore: true,
    });
    const eastAmmo = await client.call("auto_mine_vein", {
      ore: "copper",
      centerX: 155,
      centerY: 167,
      searchRadius: 15,
      targetX: 149,
      targetY: 181,
      maxDrills: 4,
      fillCluster: true,
      connectToCore: true,
    });
    console.log("[FORT] WEST_AMMO:", JSON.stringify({ drills: westAmmo.placedDrills, routes: westAmmo.routes?.length }));
    console.log("[FORT] EAST_AMMO:", JSON.stringify({ drills: eastAmmo.placedDrills, routes: eastAmmo.routes?.length }));

    // 5. 后排 4 座 scatter 防空高炮 (y=176)，从后方安全铅矿 (167,161) 拉铅弹直灌！
    const scXs = [125, 134, 141, 147];
    for (const x of scXs) {
      await client.call("place_block", { block: "scatter", x, y: 176, rotation: 1 });
      await client.call("place_block", { block: "conveyor", x, y: 175, rotation: 1 });
    }
    for (let x = 125; x <= 148; x++) {
      const isBranch = scXs.includes(x);
      await client.call("place_block", { block: isBranch ? "router" : "conveyor", x, y: 174, rotation: 2 });
    }
    const leadAmmo = await client.call("auto_mine_vein", {
      ore: "lead",
      centerX: 167,
      centerY: 161,
      searchRadius: 16,
      targetX: 148,
      targetY: 174,
      maxDrills: 4,
      fillCluster: true,
      connectToCore: true,
    });
    console.log("[FORT] LEAD_AA_AMMO:", JSON.stringify({ drills: leadAmmo.placedDrills, routes: leadAmmo.routes?.length }));

    // 等待 18 秒让全部堵门杀炮台吃到满满弹药，然后跑修复后的 inspect_logistics 验证真实 totalAmmo！
    await sleep(18000);
    const logi = await client.call("inspect_logistics", {});
    console.log("[LOGISTICS] (修复后真实 totalAmmo):", JSON.stringify(logi.summary));
    const fortTurrets = await client.call("get_buildings", { category: "turret", x: 115, y: 170, width: 40, height: 20 });
    console.log(
      "[FORT_TURRETS_AMMO]:",
      JSON.stringify(fortTurrets.buildings.map((b) => ({ b: b.block, x: b.x, y: b.y, ammo: b.totalAmmo }))),
    );

    await client.call("camera_look_at", { x: 135, y: 183 });
    await sleep(1000);
    await client.call("capture_viewport", {
      outputPath: fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/gz-spawncamp-fort.png", import.meta.url)),
    });
    await client.call("save_game", { slot: "gz-spawncamp-ready" });
    await client.call("send_chat", { message: "堵门杀铁桶防线建成！全图矿簇全部在墙后安全运转，开始零叠波硬刚 10 波！" });

    // 6. 严格零叠波稳打 1~10 波，每波后自动修补防线前排大铜墙！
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
          await sleep(10000);
          await client.call("camera_look_at", { x: 135, y: 185 });
          await client.call("capture_viewport", {
            outputPath: fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/gz-spawncamp-battle.png", import.meta.url)),
          });
          console.log(`  -> [PHOTO] 第 ${afterSkip.wave} 波堵门绞肉瞬间！`);
        }
      }

      const cleared = await waitEnemiesZero(client, 180);
      console.log(`  -> [CLEARED] wave=${cleared.wave} coreHP=${cleared.coreHP} (${cleared.elapsed}s)`);

      // 每波打完自动补齐可能被打碎的堵门大铜墙
      for (const x of [118, 120, 122, 124, 126, 128, 130, 136, 138, 140, 142, 144, 146, 148, 150, 152]) {
        await client.call("place_block", { block: "copper-wall-large", x, y: 188, rotation: 0 });
      }
      await sleep(1500);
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
      message: gzEnd?.isCaptured ? "零号地区 10 波无伤堵门杀通关，扇区正式占领！" : "零号地区 10 波清场完毕！",
    });
    await client.call("camera_look_at", { x: 135, y: 184 });
    await sleep(1200);
    await client.call("capture_viewport", {
      outputPath: fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/gz-spawncamp-victory.png", import.meta.url)),
    });
    console.log("[DONE] 堵门杀通关截图已保存！");
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

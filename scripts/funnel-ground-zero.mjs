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
      console.log(`  [BUILD-WARN] ${label} 卡住 25s, remaining=${count}, copper=${r.items.copper}, lead=${r.items.lead}`);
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
      console.log(`  [FARM] t=${i + 1}s copper=${c}/${minCopper} lead=${l}/${minLead}`);
    }
    await sleep(1000);
  }
  const r = await client.call("get_resources");
  return { copper: r.items.copper ?? 0, lead: r.items.lead ?? 0, elapsed: maxSec };
}

async function developVein(client, opts, label, waitSec = 100) {
  console.log(`[MINE] 开发矿簇 ${label}: ${opts.ore}@(${opts.centerX},${opts.centerY})`);
  try {
    const res = await client.call("auto_mine_vein", opts);
    console.log(`  -> queued drills=${res.placedDrills ?? 0} belts=${res.placedBelts ?? 0} junc=${res.placedJunctions ?? 0} budgetStop=${res.stoppedByBeltBudget} util=${res.utilizationPercent ?? "?"}% ok=${res.ok}`);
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
  } catch (e) {
    console.log(`  [LINE-WARN] ${block} (${x1},${y1})->(${x2},${y2}): ${e.message}`);
    return null;
  }
}

async function repairFunnelWalls(client) {
  // 西口厚墙 2 层 2x2 大铜墙 (y=184..187, x=110..129) + 1 层 1x1 铜墙 (y=183, x=111..128)
  for (const y of [186, 184]) {
    for (const x of [110, 112, 114, 116, 118, 120, 122, 124, 126, 128]) {
      await placeSafe(client, "copper-wall-large", x, y, 0);
    }
  }
  await placeLineSafe(client, "copper-wall", 111, 183, 128, 183, 0);
  // 东口诱导薄墙：故意只放 1 层 1x1 copper-wall (y=185, x=139..151)
  await placeLineSafe(client, "copper-wall", 139, 185, 151, 185, 0);
}

async function ensureMapUnlocked(client) {
  // 零号地区原版教学关可能开启 limitMapArea（如 y<=78）
  let st = await client.call("get_game_state");
  console.log("[TUTORIAL] 初始 limitMapArea:", st.rules?.limitMapArea, JSON.stringify(st.rules?.limitBounds || null));
  if (!st.rules?.limitMapArea) return true;

  // 若仍受限：检查 lead 是否入库、尝试放 1 座临时 duo/copper-wall 推进教学，并持续收起提示气泡
  for (let round = 0; round < 6; round++) {
    await client.call("dismiss_hints").catch(() => {});
    const canFar = await client.call("can_place", { block: "conveyor", x: 134, y: 120, rotation: 0 });
    st = await client.call("get_game_state");
    if (canFar.canPlace && !st.rules?.limitMapArea) {
      console.log("[TUTORIAL] 全图边界已解除！");
      return true;
    }
    const r = await client.call("get_resources");
    console.log(`  [TUTORIAL r=${round + 1}] limit=${st.rules?.limitMapArea} bounds=${JSON.stringify(st.rules?.limitBounds || null)} copper=${r.items.copper} lead=${r.items.lead}`);
    if ((r.items.lead ?? 0) === 0) {
      await client.call("player_mine", { item: "lead" });
      await waitForResources(client, 0, 20, 30);
    }
    // 尝试补建核心北侧 1 座 duo，促进教学推进
    if (round === 1) {
      await placeSafe(client, "duo", 129, 60, 1);
      await waitPlansEmpty(client, "tutorial-duo", 20);
    }
    await sleep(3000);
  }
  const finalCan = await client.call("can_place", { block: "conveyor", x: 134, y: 120, rotation: 0 });
  return finalCan.canPlace;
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
    console.log("=== 启动零号地区「修复版智能布线 + 厚墙封西诱东漏斗杀 + 全图安全矿簇开发」前台拟真实测 ===");
    await client.call("set_god_mode", { enabled: false });
    await client.call("play_sector", { planet: "serpulo", sector: "groundZero", resetSave: true });
    for (let i = 0; i < 60; i++) {
      const s = await client.call("get_game_state");
      if (s.inGame && s.primaryCore) break;
      await sleep(300);
    }
    await client.call("dismiss_hints");
    await client.call("set_paused", { paused: false });
    for (let i = 0; i < 40; i++) {
      const ps = await client.call("player_status");
      if (ps.hasUnit) break;
      await sleep(250);
    }

    // -------------------------------------------------------------
    // 阶段 1：核心周边爆经济（严格验证修复后的 auto_mine_vein 零断头零对顶！）
    // -------------------------------------------------------------
    await client.call("camera_look_at", { x: 123, y: 47 });
    await client.call("player_mine", { item: "copper" });
    await waitForResources(client, 100, 0, 50);

    await developVein(client, { ore: "copper", centerX: 131, centerY: 48, searchRadius: 16, fillCluster: true, maxDrills: 16, minCoverage: 2, connectToCore: true }, "core-south-cu", 90);
    await client.call("player_mine", { item: "copper" });
    await waitForResources(client, 140, 0, 45);
    await developVein(client, { ore: "copper", centerX: 131, centerY: 48, searchRadius: 16, fillCluster: true, maxDrills: 16, minCoverage: 2, connectToCore: true }, "core-south-cu-r2", 90);

    await waitForResources(client, 160, 0, 45);
    await developVein(client, { ore: "lead", centerX: 111, centerY: 44, searchRadius: 16, fillCluster: true, maxDrills: 14, minCoverage: 2, connectToCore: true }, "core-sw-ld", 90);

    // 物流自检 + 抓拍修复后的矿阵图！
    await sleep(6000);
    const logiCore = await client.call("inspect_logistics", { limit: 20 });
    console.log("[LOGI-CORE]", JSON.stringify(logiCore.summary));
    await client.call("camera_look_at", { x: 118, y: 48 });
    await sleep(600);
    await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-fixed-core-veins.png` });
    console.log("[PHOTO] 已抓拍修复后核心矿阵图: gz-fixed-core-veins.png");

    // 确认核心铜铅均已入库并检查是否解除教学地图边界
    const unlockedMap = await ensureMapUnlocked(client);
    const rAfterTut = await client.call("get_resources");
    console.log("[POST-TUTORIAL] unlockedMap=", unlockedMap, "res=", JSON.stringify({ cu: rAfterTut.items.copper, ld: rAfterTut.items.lead }));

    // -------------------------------------------------------------
    // 阶段 2：先构筑「厚墙封西、薄墙诱东、东口集中火力」漏斗杀防线！
    //         若全图尚未解除空气墙，先在北界外沿能到的地方做临时防线并等待解锁。
    // -------------------------------------------------------------
    if (unlockedMap) {
      // 全图已开放！按用户建议尽快开发全图安全矿簇运入核心滚雪球发育！
      const extraSafeVeins = [
        { label: "mid-cu-134-99", ore: "copper", centerX: 134, centerY: 99, searchRadius: 14, maxDrills: 10 },
        { label: "west-cu-98-93", ore: "copper", centerX: 98, centerY: 93, searchRadius: 14, maxDrills: 10 },
        { label: "east-ld-156-117", ore: "lead", centerX: 156, centerY: 117, searchRadius: 12, maxDrills: 8 },
        { label: "nw-cu-119-137", ore: "copper", centerX: 119, centerY: 137, searchRadius: 14, maxDrills: 10 },
        { label: "nw-ld-91-147", ore: "lead", centerX: 91, centerY: 147, searchRadius: 14, maxDrills: 8 },
        { label: "north-w-cu-118-165", ore: "copper", centerX: 118, centerY: 165, searchRadius: 12, maxDrills: 8 },
      ];
      for (const v of extraSafeVeins) {
        await waitForResources(client, 220, 0, 40);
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

      const rEco = await client.call("get_resources");
      console.log("[ECO] 全图安全矿簇开发完毕！当前核心库存:", JSON.stringify({ copper: rEco.items.copper, lead: rEco.items.lead }));
      if ((rEco.items.copper ?? 0) < 950 || (rEco.items.lead ?? 0) < 350) {
        await client.call("player_mine", { item: (rEco.items.copper ?? 0) < 950 ? "copper" : "lead" });
        await waitForResources(client, 950, 350, 120);
      }

      console.log("[FORT] 本体机甲施工「厚墙封西、薄墙诱东」漏斗防线...");
      await client.call("camera_look_at", { x: 132, y: 184 });

      await repairFunnelWalls(client);
      await placeLineSafe(client, "copper-wall", 110, 187, 129, 187, 0);
      await placeLineSafe(client, "copper-wall", 110, 186, 129, 186, 0);
      await placeLineSafe(client, "copper-wall", 110, 185, 129, 185, 0);
      await placeLineSafe(client, "copper-wall", 110, 184, 129, 184, 0);
      await waitPlansEmpty(client, "funnel-walls", 150);

      // 东口集中 11 座 duo (x=139..149)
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

      // 东侧安全铜矿 (155,167) 专供 11 座 duo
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

      // 东口防空阵：4 座 scatter (2x2) + 铅弹总线 y=172
      const scatterXs = [139, 142, 145, 148];
      for (const x of scatterXs) await placeSafe(client, "scatter", x, 173, 1);
      for (let x = 139; x <= 150; x++) {
        const isR = scatterXs.includes(x) || x === 140 || x === 143 || x === 146 || x === 149;
        await placeSafe(client, isR ? "router" : "conveyor", x, 172, isR ? 0 : 2);
      }
      await waitPlansEmpty(client, "east-scatter-array", 150);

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

      // 等炮台全员上弹
      let allArmed = false;
      for (let i = 0; i < 40; i++) {
        await sleep(1000);
        const t = await client.call("get_buildings", { category: "turret", x: 135, y: 170, width: 22, height: 15 });
        const list = t.buildings || [];
        const duoUnfed = list.filter((b) => b.block === "duo" && (b.totalAmmo ?? 0) === 0);
        const scatUnfed = list.filter((b) => b.block === "scatter" && (b.totalAmmo ?? 0) === 0);
        if (i % 5 === 4 || (list.length >= 10 && duoUnfed.length === 0 && scatUnfed.length === 0)) {
          console.log(`  [AMMO t=${i + 1}s] turrets=${list.length} duoUnfed=${duoUnfed.length} scatterUnfed=${scatUnfed.length}`);
        }
        if (list.length >= 10 && duoUnfed.length === 0 && scatUnfed.length === 0) {
          allArmed = true;
          break;
        }
      }
      const tFinal = await client.call("get_buildings", { category: "turret", x: 135, y: 170, width: 22, height: 15 });
      console.log("[AMMO-REPORT]", JSON.stringify((tFinal.buildings || []).map((b) => ({ b: b.block, x: b.x, y: b.y, ammo: b.totalAmmo }))));
      console.log("[AMMO-ALL-ARMED]", allArmed);

      await client.call("save_game", { slot: "gz-funnel-ready" });
      await client.call("camera_look_at", { x: 135, y: 182 });
      await sleep(800);
      await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-funnel-fort.png` });
      console.log("[PHOTO] 已抓拍漏斗阵地完成图: gz-funnel-fort.png");

      // 阶段 3：零叠波打穿 1~10 波！
      await client.call("send_chat", { message: "漏斗杀阵地竣工（厚墙封西、薄墙诱东），全图安全矿簇已接通，开始守完 10 波！" });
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
            await client.call("camera_look_at", { x: 143, y: 184 });
            await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-funnel-battle.png` });
            console.log(`  -> [PHOTO] 第 ${afterSkip.wave} 波漏斗交战抓拍: gz-funnel-battle.png`);
          }
        }
        const cleared = await waitEnemiesZero(client, 180);
        console.log(`  -> [CLEARED] wave=${cleared.wave} coreHP=${cleared.coreHP} (${cleared.elapsed}s)`);
        await repairFunnelWalls(client);
        await waitPlansEmpty(client, `repair-after-w${cleared.wave}`, 45);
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
        message: gzEnd?.isCaptured ? "零号地区 10 波漏斗杀通关，扇区已正式占领！" : "零号地区 10 波已清场完毕！",
      });
      await client.call("camera_look_at", { x: 135, y: 182 });
      await sleep(1200);
      await client.call("capture_viewport", { outputPath: `${SHOT_DIR}/gz-funnel-victory.png` });
      console.log("[DONE] 通关截图已保存: gz-funnel-victory.png");
    } else {
      console.log("[BLOCKED] 零号地区仍处于教学边界锁定中（limitMapArea=true），请查看状态日志。");
    }
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

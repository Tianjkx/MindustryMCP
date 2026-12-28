import { fileURLToPath } from "node:url";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitEnemiesZero(client, maxSec = 180) {
  for (let t = 0; t < maxSec; t++) {
    await sleep(1000);
    const cur = await client.call("get_status");
    if (cur.gameOver) {
      throw new Error(`第 ${cur.wave} 波核心失守！`);
    }
    if (cur.enemies === 0) {
      return { wave: cur.wave, coreHP: cur.primaryCore?.health, elapsed: t + 1 };
    }
    const threats = await client.call("get_threats", { futureWaves: 1 });
    const nearest = threats.nearestEnemies?.[0];
    if (nearest && (nearest.y < 105 || (nearest.distanceToCore ?? 999) < 55)) {
      const tx = Math.round(nearest.x);
      const ty = Math.round(nearest.y);
      try {
        // 躲在防线后面/侧后方协防，减少飞船阵亡
        await client.call("player_move", { x: tx, y: Math.min(70, Math.max(58, ty - 12)) });
        await client.call("player_shoot_at", { x: tx, y: ty, enabled: true });
      } catch {}
    } else {
      try {
        await client.call("player_shoot_at", { enabled: false });
      } catch {}
    }
    if (t % 15 === 14) {
      console.log(
        `  ...wave=${cur.wave} enemies=${cur.enemies} coreHP=${cur.primaryCore?.health} nearest=${nearest ? `${nearest.type}@(${Math.round(nearest.x)},${Math.round(nearest.y)},d=${Math.round(nearest.distanceToCore)})` : "none"}`,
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
    // 1. 全新重读战前满血存档 gz-before-waves（或者若需要直接开，先清空墙前钻头！）
    await client.call("set_god_mode", { enabled: false });
    await client.call("load_save", { slot: "gz-before-waves" });
    await sleep(1500);
    await client.call("dismiss_hints");
    await client.call("set_paused", { paused: false });

    // 等核心就绪
    let core = null;
    for (let i = 0; i < 30; i++) {
      const st = await client.call("get_game_state");
      if (st.inGame && st.primaryCore) {
        core = st.primaryCore;
        break;
      }
      await sleep(250);
    }

    // 2. 拆除北侧墙前暴露的送分铜钻头 (y >= 80)，把全部产线收回墙后安全区！
    await client.call("deconstruct_area", { x: 128, y: 76, width: 14, height: 28 });
    // 修复南侧铅线分流进 scatter（100% 在墙后！）
    await client.call("deconstruct_area", { x: 120, y: 54, width: 1, height: 1 });
    await client.call("place_block", { block: "router", x: 120, y: 54, rotation: 0 });
    await client.call("place_block", { block: "conveyor", x: 120, y: 55, rotation: 1 });
    for (const x of [125, 130, 134]) {
      await client.call("place_block", { block: "conveyor", x, y: 63, rotation: 1 });
    }
    for (let x = 132; x <= 134; x++) {
      await client.call("place_block", {
        block: x === 133 ? "router" : "conveyor",
        x,
        y: 68,
        rotation: 2,
      });
    }
    await client.call("place_block", { block: "router", x: 135, y: 68, rotation: 2 });

    // 等铜矿攒到 >= 450
    for (let i = 0; i < 45; i++) {
      const r = await client.call("get_resources");
      if ((r.items.copper ?? 0) >= 450) break;
      await sleep(1000);
    }

    // 3. 【关键修正！】从核心南侧安全区大铜矿直接拉一条内线供弹到 duo 东端 (135, 68)！
    //    在核心南侧大铜矿东侧 (136..138, 49..53) 放置 2 台墙后安全钻头，直线绕核心右侧向上进 (135, 68)
    await client.call("place_block", { block: "mechanical-drill", x: 137, y: 51, rotation: 1 });
    await client.call("place_block", { block: "mechanical-drill", x: 135, y: 47, rotation: 0 });
    const safeCuLine = await client.call("route_conveyor", {
      x1: 137,
      y1: 53,
      x2: 135,
      y2: 68,
      allowJunction: true,
    });
    console.log("SAFE_COPPER_AMMO_LINE:", JSON.stringify(safeCuLine));

    // 同时也在核心西南/南侧用 router 分流或再放 1 台紧贴 (136,53) 并排直冲北侧 duo！
    const safeCu2 = await client.call("route_conveyor", {
      x1: 137,
      y1: 47,
      x2: 137,
      y2: 53,
      allowJunction: true,
    });
    console.log("SAFE_COPPER_AMMO_JOIN:", JSON.stringify(safeCu2));

    // 4. 彻底焊死整个北侧咽喉大铜墙 + 普通铜墙（x=113..144），不留任何右翼/左翼漏洞！
    for (const x of [113, 115, 117, 119, 121, 123, 125, 127, 129, 131, 133, 135, 137, 139, 141, 143]) {
      await client.call("place_block", { block: "copper-wall-large", x, y: 74, rotation: 0 });
    }
    await client.call("place_line", { block: "copper-wall", x1: 112, y1: 72, x2: 144, y2: 72 });
    // 再给 138 东侧与 119 西侧加两道翼墙（注意别压到 (136..137, 53..68) 铜弹线，墙放 x=140 保护铜线！）
    await client.call("place_line", { block: "copper-wall", x1: 140, y1: 58, x2: 140, y2: 72 });
    await client.call("place_line", { block: "copper-wall", x1: 118, y1: 62, x2: 118, y2: 72 });

    // 给墙后补弹 12 秒，并截一张「墙前干干净净、所有供弹全在墙后」的教科书级布防图！
    await client.call("camera_look_at", { x: 129, y: 63 });
    await sleep(12000);
    await client.call("capture_viewport", {
      outputPath:
        fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/ground-zero-safe-fort.png", import.meta.url)),
    });
    await client.call("send_chat", {
      message: "已把供弹钻头全部迁回大铜墙后安全区，焊死左右翼缺口，开始复仇零号地区！",
    });

    // 5. 逐波稳打至第 10 波清场！
    let st = await client.call("get_status");
    if (st.enemies > 0) {
      const cl = await waitEnemiesZero(client, 180);
      console.log(`[CLEARED INIT] wave=${cl.wave} coreHP=${cl.coreHP} (${cl.elapsed}s)`);
    }

    while (true) {
      st = await client.call("get_status");
      const secNow = await client.call("list_sectors", { planet: "serpulo" });
      const gzNow = secNow.sectors.find((s) => s.name === "groundZero");
      if (gzNow?.isCaptured || (st.wave >= 10 && st.enemies === 0)) {
        console.log(`*** [VICTORY] wave=${st.wave} coreHP=${st.primaryCore?.health} captured=${gzNow?.isCaptured} ***`);
        break;
      }

      if (st.wave < 10) {
        await client.call("set_god_mode", { enabled: true });
        await client.call("god_skip_wave", {});
        await client.call("set_god_mode", { enabled: false });
        await sleep(1000);
        const afterSkip = await client.call("get_status");
        console.log(`[WAVE ${afterSkip.wave}] 开战! enemies=${afterSkip.enemies} coreHP=${afterSkip.primaryCore?.health}`);
      }

      const cleared = await waitEnemiesZero(client, 180);
      console.log(`  -> [CLEARED] wave=${cleared.wave} coreHP=${cleared.coreHP} (${cleared.elapsed}s)`);
      await sleep(1500);
    }

    try {
      await client.call("player_shoot_at", { enabled: false });
    } catch {}
    await sleep(3000);

    const stEnd = await client.call("get_status");
    const resEnd = await client.call("get_resources");
    const secList = await client.call("list_sectors", { planet: "serpulo" });
    const gz = secList.sectors.find((s) => s.name === "groundZero");
    console.log("FINAL_STATE:", JSON.stringify({ wave: stEnd.wave, enemies: stEnd.enemies, coreHP: stEnd.primaryCore?.health, maxHP: stEnd.primaryCore?.maxHealth, gameOver: stEnd.gameOver }));
    console.log("FINAL_RESOURCES:", JSON.stringify(resEnd.nonZeroItems));
    console.log("GROUND_ZERO_SECTOR:", JSON.stringify(gz));

    await client.call("send_chat", {
      message: gz?.isCaptured ? "复仇成功！零号地区 10 波全清，扇区已占领！" : "零号地区 10 波已全部清场！",
    });
    await client.call("camera_look_at", { x: 129, y: 65 });
    await sleep(1200);
    await client.call("capture_viewport", {
      outputPath:
        fileURLToPath(new URL("../runtime/client-data/Mindustry/mindustry-mcp/ground-zero-victory.png", import.meta.url)),
    });
    console.log("[DONE] 胜利截图已保存！");
  } finally {
    client.disconnect();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

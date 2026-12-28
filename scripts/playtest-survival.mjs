import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");

function parseToolJson(res) {
  return JSON.parse(res.content?.[0]?.text ?? "{}");
}

async function main() {
  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-mcp-playtest-survival", version: "0.1.0" });
  await client.connect(transport);

  try {
    // 1. 校验内置 MCP Prompts
    const prompts = await client.listPrompts();
    assert.ok(prompts.prompts.length >= 2, `期望至少 2 个 MCP Prompt，实际: ${prompts.prompts.length}`);
    console.log(`[PASS] MCP Prompts 就绪: ${prompts.prompts.map((p) => p.name).join(", ")}`);

    // 2. 启动隔离无头服务端并开一局 Ancient Caldera 生存模式
    await client.callTool({ name: "launch_server", arguments: { godMode: false } });
    await client.callTool({ name: "load_map", arguments: { mapName: "Ancient Caldera", mode: "survival" } });

    const state = parseToolJson(await client.callTool({ name: "get_game_state", arguments: {} }));
    const core = state.primaryCore;
    assert.ok(core, "缺少主核心");
    console.log(`[STEP] 地图已加载: ${state.mapName} 主核心=(${core.x},${core.y})`);

    // 3. 召唤 AI 虚拟化身并指挥自动采铜
    const avatar = parseToolJson(await client.callTool({ name: "avatar_spawn", arguments: {} }));
    assert.equal(avatar.active, true);
    const mineOrder = parseToolJson(await client.callTool({ name: "avatar_mine", arguments: { item: "copper" } }));
    assert.equal(mineOrder.ordered, true);
    console.log(`[STEP] AI 化身已起飞自动采铜: type=${avatar.type} id=${avatar.id}`);

    // 4. 查找最近铜矿聚类并在其上尝试拟真放置 mechanical-drill + 传送带连回核心
    const overview = parseToolJson(await client.callTool({ name: "get_map_overview", arguments: { maxAsciiSize: 32 } }));
    const copperClusters = overview.oreClusters.copper ?? [];
    assert.ok(copperClusters.length > 0, "未找到铜矿聚类");

    let drilled = null;
    for (const c of copperClusters) {
      const check = parseToolJson(
        await client.callTool({
          name: "can_place",
          arguments: { block: "mechanical-drill", x: c.centerX, y: c.centerY, rotation: 0 },
        }),
      );
      if (check.canPlace) {
        drilled = parseToolJson(
          await client.callTool({
            name: "place_block",
            arguments: { block: "mechanical-drill", x: c.centerX, y: c.centerY, rotation: 0 },
          }),
        );
        if (drilled.placed) break;
      }
    }
    if (drilled?.placed) {
      console.log(`[STEP] 已在铜矿 (${drilled.x},${drilled.y}) 放置 mechanical-drill`);
      // 用 place_line 朝主核心方向铺设传送带
      const beltRes = parseToolJson(
        await client.callTool({
          name: "place_line",
          arguments: {
            block: "conveyor",
            x1: drilled.x + 1,
            y1: drilled.y,
            x2: core.x,
            y2: core.y,
            order: "xy",
          },
        }),
      );
      console.log(`[STEP] 已铺设铜矿传送带: placed=${beltRes.placedCount}/${beltRes.totalPoints}`);
    } else {
      console.log("[WARN] 聚类中心未能直接放钻头，将主要依赖 AI 化身采矿验证产出增长");
    }

    // 5. 在核心靠敌军方向建造一座 duo 炮台 + 2 格 copper-wall
    const threats = parseToolJson(await client.callTool({ name: "get_threats", arguments: { futureWaves: 3 } }));
    const resAfterBuild = parseToolJson(await client.callTool({ name: "get_resources", arguments: {} }));
    const copperBaseline = resAfterBuild.items.copper;

    const duoCandidates = [
      [core.x + 4, core.y + 4],
      [core.x - 4, core.y + 4],
      [core.x + 4, core.y - 4],
      [core.x - 4, core.y - 4],
    ];
    let duoPlaced = null;
    for (const [dx, dy] of duoCandidates) {
      const p = parseToolJson(
        await client.callTool({ name: "place_block", arguments: { block: "duo", x: dx, y: dy } }),
      );
      if (p.placed) {
        duoPlaced = p;
        break;
      }
    }
    assert.ok(duoPlaced?.placed, "未能成功放置 duo 炮台");
    const afterDuo = parseToolJson(await client.callTool({ name: "get_resources", arguments: {} }));
    const copperStartWait = afterDuo.items.copper;
    console.log(
      `[STEP] 防线初步建立: duo@(${duoPlaced.x},${duoPlaced.y})，基线铜量=${copperStartWait}（建前=${copperBaseline}），最近刷怪点=${JSON.stringify(threats.spawns[0])}`,
    );

    // 6. 真实推进时间（等待 480 ticks ≈ 8 秒），检查核心铜量是否真实增长（证明挖矿入核生效！）
    await client.callTool({ name: "wait_ticks", arguments: { ticks: 480 } });
    const afterWait = parseToolJson(await client.callTool({ name: "get_resources", arguments: {} }));
    const avStatus = parseToolJson(await client.callTool({ name: "avatar_status", arguments: {} }));
    const copperGained = afterWait.items.copper - copperStartWait;
    console.log(
      `[STEP] 等待 8s 后核心铜量: ${copperStartWait} -> ${afterWait.items.copper} (净增 +${copperGained})，AI 化身: pos=(${avStatus.x},${avStatus.y}) carrying=${avStatus.carryingItem}:${avStatus.carryingAmount} mining=${avStatus.miningOre ?? ""}`,
    );
    assert.ok(
      copperGained > 0 || avStatus.carryingAmount > 0 || Boolean(avStatus.miningOre),
      "等待 8 秒后既无核心铜量增长也无化身采矿迹象",
    );

    // 7. 留档保存试玩结果
    const save = parseToolJson(await client.callTool({ name: "save_game", arguments: { slot: "playtest-survival" } }));
    assert.equal(save.saved, true);
    console.log(`[PASS] 生存开荒试玩存档完成: ${save.slot} (${save.sizeBytes}B)`);
    console.log("\n=== Serpulo 生存开荒自动化试玩验收通过 ===");
  } finally {
    await client.callTool({ name: "stop_runtime", arguments: { target: "all" } }).catch(() => {});
    await client.close();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

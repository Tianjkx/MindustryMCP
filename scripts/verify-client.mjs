import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");
const screenshotOut = path.join(repoRoot, "runtime", "client-data", "Mindustry", "mindustry-mcp", "verify-viewport.png");

function parseToolJson(res) {
  return JSON.parse(res.content?.[0]?.text ?? "{}");
}

async function main() {
  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-mcp-verify-client", version: "0.1.0" });
  await client.connect(transport);

  try {
    // 1. 拉起完全隔离的纯净官方 Mindustry.jar 前台窗口（不碰 Steam 存档/进程）
    const launchRes = await client.callTool({ name: "launch_client", arguments: { godMode: false } });
    assert.ok(!launchRes.isError, `launch_client 失败: ${launchRes.content?.[0]?.text}`);
    const launchData = parseToolJson(launchRes);
    console.log(`[PASS] launch_client 前台隔离窗口已启动 PID=${launchData.pid} port=${launchData.bridgeInfo.port}`);

    // 2. 验证 headless=false 且数据目录完全隔离在 runtime/client-data
    const ping = parseToolJson(await client.callTool({ name: "ping_bridge", arguments: {} }));
    assert.equal(ping.pong, true);
    assert.equal(ping.headless, false, "期望客户端模式 headless=false");
    const info = parseToolJson(await client.callTool({ name: "get_server_info", arguments: {} }));
    assert.ok(info.dataDir.toLowerCase().includes("runtime"), `客户端数据目录未隔离: ${info.dataDir}`);
    assert.equal(info.mods.length, 1, `期望仅加载 Bridge 插件，实际: ${info.mods.map((m) => m.name).join(",")}`);
    console.log(`[PASS] 客户端环境隔离确认: dataDir=${info.dataDir}, mods=${info.mods.map((m) => m.name).join(",")}`);

    // 3. 在前台窗口中加载 Ancient Caldera 生存模式并等待异步加载完成
    const loaded = parseToolJson(
      await client.callTool({ name: "load_map", arguments: { mapName: "Ancient Caldera", mode: "survival" } }),
    );
    assert.equal(loaded.loaded, true);

    let state = null;
    const waitStart = Date.now();
    while (Date.now() - waitStart < 15_000) {
      state = parseToolJson(await client.callTool({ name: "get_game_state", arguments: {} }));
      if (state.inGame && state.primaryCore) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const core = state?.primaryCore;
    assert.ok(core, `客户端加载后未找到主核心，最后状态: ${JSON.stringify(state)}`);
    console.log(`[PASS] 客户端地图已加载: ${state.mapName} 主核心=(${core.x},${core.y})`);

    // 等待核心着陆、alpha 机甲就绪
    let ps = null;
    const unitWait = Date.now();
    while (Date.now() - unitWait < 10_000) {
      ps = parseToolJson(await client.callTool({ name: "player_status", arguments: {} }));
      if (ps.hasUnit) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(ps?.hasUnit, `玩家机甲未就绪: ${JSON.stringify(ps)}`);

    // 放置 duo：前台拟真模式必须进入 BuildPlan 建造队列，由本体机甲飞过去发射蓝色激光建造！
    const placed = parseToolJson(
      await client.callTool({ name: "place_block", arguments: { block: "duo", x: core.x + 4, y: core.y } }),
    );
    console.log(`[INFO] 客户端放置 duo: ${JSON.stringify(placed)}`);
    assert.equal(placed.queued, true, "前台拟真模式必须走机甲 BuildPlan 建造队列！");
    assert.equal(placed.placed, false, "BuildPlan 入队不代表建筑已经完成");
    assert.equal(placed.status, "QUEUED");
    assert.equal(placed.acceptedCount, 1);
    assert.equal(placed.queuedCount, 1);
    assert.equal(placed.completedCount, 0);
    assert.equal(placed.failedCount, 0);
    assert.equal(typeof placed.operationId, "string");

    // 等待机甲完成实际施工，再读取该操作的最终验收状态。
    await client.callTool({ name: "camera_look_at", arguments: { x: core.x + 2, y: core.y } });
    const buildWaitStart = Date.now();
    let plansAfter = null;
    while (Date.now() - buildWaitStart < 20_000) {
      plansAfter = parseToolJson(await client.callTool({ name: "get_build_plans", arguments: {} }));
      if (plansAfter.count === 0) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    console.log(`[PASS] 机甲飞行激光施工完毕，剩余建造计划数=${plansAfter.count}`);
    assert.equal(plansAfter.count, 0, "预期 duo 已由本体机甲施工完成");
    const completedOperation = parseToolJson(
      await client.callTool({ name: "get_operation", arguments: { operationId: placed.operationId } }),
    );
    assert.equal(completedOperation.found, true, `未找到建造操作: ${JSON.stringify(completedOperation)}`);
    assert.equal(completedOperation.operation.status, "COMPLETED");
    assert.equal(completedOperation.operation.verified, true);
    console.log(`[PASS] get_operation 已核实机甲施工完成: ${placed.operationId}`);

    // 4. 截取前台窗口画面
    const capRes = await client.callTool({
      name: "capture_viewport",
      arguments: { outputPath: screenshotOut, returnImage: true },
    });
    assert.ok(!capRes.isError, `capture_viewport 失败: ${capRes.content?.[0]?.text}`);
    const meta = JSON.parse(capRes.content[0].text);
    const stat = await fs.stat(meta.path);
    assert.ok(stat.size > 1000, `截图文件过小: ${stat.size}B`);
    assert.equal(capRes.content[1]?.type, "image", "期望返回 image/png 内容块");
    console.log(`[PASS] capture_viewport 成功: ${meta.path} (${meta.width}x${meta.height}, ${meta.sizeBytes}B)`);

    console.log("\n=== 前台隔离窗口模式 (launch_client) 验收全部通过 ===");
  } finally {
    await client.callTool({ name: "stop_runtime", arguments: { target: "client" } }).catch(() => {});
    await client.close();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

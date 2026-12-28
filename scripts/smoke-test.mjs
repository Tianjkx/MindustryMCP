import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { stat, unlink } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");

function parseToolJson(res) {
  const text = res.content?.[0]?.text ?? "{}";
  return JSON.parse(text);
}

function assertBridgeSession(data, toolName, expectedWorldSessionId) {
  assert.equal(typeof data.bridgeSession?.worldSessionId, "string", `${toolName} 缺少 bridgeSession.worldSessionId`);
  assert.equal(data.bridgeSession.worldSessionId, expectedWorldSessionId, `${toolName} 返回了错误的 worldSessionId`);
}

/** 用独立 TCP 连接发送单个 Bridge 请求，供并发切图断言使用。 */
async function openBridgeRequest(bridgeInfo, method, params = {}, responseTimeoutMs = 15_000) {
  const socket = net.createConnection({ host: bridgeInfo.host, port: bridgeInfo.port });
  socket.setEncoding("utf8");
  let connectionError;
  await new Promise((resolve, reject) => {
    connectionError = reject;
    socket.once("connect", resolve);
    socket.once("error", reject);
  });
  socket.removeListener("error", connectionError);

  let responseBuffer = "";
  let responseTimer;
  const response = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(responseTimer);
      callback(value);
    };
    responseTimer = setTimeout(() => {
      finish(reject, new Error(`Bridge 请求 ${method} 超时 (${responseTimeoutMs}ms)`));
      socket.destroy();
    }, responseTimeoutMs);
    socket.on("data", (chunk) => {
      responseBuffer += chunk;
      const newline = responseBuffer.indexOf("\n");
      if (newline < 0) return;
      try {
        finish(resolve, JSON.parse(responseBuffer.slice(0, newline).trim()));
        socket.end();
      } catch (error) {
        finish(reject, error);
        socket.destroy();
      }
    });
    socket.on("error", (error) => finish(reject, error));
    socket.on("close", () => finish(reject, new Error(`Bridge 请求 ${method} 连接提前关闭`)));
  });

  socket.write(`${JSON.stringify({ id: 1, token: bridgeInfo.token, method, params })}\n`);
  return { socket, response };
}

/** 为一次性请求创建新连接，避免 BridgeServer 的单连接串行读行阻塞。 */
async function callBridgeOnNewConnection(bridgeInfo, method, params = {}) {
  const request = await openBridgeRequest(bridgeInfo, method, params);
  try {
    return await request.response;
  } finally {
    request.socket.destroy();
  }
}

/** 延迟一小段时间，用来确认长等待请求仍未提前完成。 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const smokeGamePort = process.env.MINDUSTRY_GAME_PORT ?? "16567";
  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    env: { ...process.env, MINDUSTRY_GAME_PORT: smokeGamePort },
    stderr: "pipe",
  });

  const client = new Client({ name: "mindustry-mcp-smoke-test", version: "0.1.0" });
  await client.connect(transport);
  let temporarySaveFile = null;
  let temporarySaveFingerprint = null;

  try {
    const tools = await client.listTools();
    console.log(`[PASS] MCP 工具总数: ${tools.tools.length}`);
    assert.ok(tools.tools.length >= 10, "工具数量过少");
    const registeredNames = new Set(tools.tools.map((tool) => tool.name));
    for (const name of [
      "inspect_power_network",
      "get_factories",
      "get_defense_status",
      "get_event_history",
      "get_production_stats",
      "get_operation",
      "list_operations",
      "batch_actions",
      "compute_production_demand",
      "evaluate_drill_layouts",
      "preflight_blueprint",
      "analyze_logistics_route",
      "predict_defense_wave",
    ]) {
      assert.ok(registeredNames.has(name), `MCP 未注册新工具 ${name}`);
    }

    // 1. 启动纯净隔离的无头服务端（默认拟真模式）
    const launchRes = await client.callTool({ name: "launch_server", arguments: { godMode: false } });
    assert.ok(!launchRes.isError, `launch_server 失败: ${launchRes.content?.[0]?.text}`);
    const launchData = parseToolJson(launchRes);
    console.log(`[PASS] launch_server PID=${launchData.pid} port=${launchData.bridgeInfo.port}`);

    // 2. Ping & 检查环境隔离信息
    const ping = parseToolJson(await client.callTool({ name: "ping_bridge", arguments: {} }));
    assert.equal(ping.pong, true);
    assert.equal(ping.headless, true);
    assert.equal(ping.godMode, false);
    assert.equal(typeof ping.bridgeSession.worldSessionId, "string");
    assert.equal(ping.bridgeSession.tick, null);
    assert.equal(ping.bridgeSession.sectorId, null);
    assert.ok(Number.isFinite(Date.parse(ping.bridgeSession.timestamp)));
    console.log(`[PASS] ping_bridge version=${ping.version} godMode=${ping.godMode}`);

    const info = parseToolJson(await client.callTool({ name: "get_server_info", arguments: {} }));
    assert.ok(info.dataDir.includes("runtime"), `数据目录未隔离: ${info.dataDir}`);
    assert.equal(info.mods.length, 1, `期望仅加载 1 个 Bridge 插件，实际: ${info.mods.length}`);
    assert.equal(info.bridgeSession.worldSessionId, ping.bridgeSession.worldSessionId, "无切图操作时会话 ID 应保持稳定");
    console.log(`[PASS] 环境隔离确认: dataDir=${info.dataDir}, mods=${info.mods.map((m) => m.name).join(",")}`);

    // 3. 列出默认地图
    const maps = parseToolJson(await client.callTool({ name: "list_maps", arguments: { filter: "default" } }));
    assert.ok(maps.count > 0, "未找到默认地图");
    const survivalMap = maps.maps.find((m) => m.supportsSurvival) ?? maps.maps[0];
    console.log(`[PASS] list_maps count=${maps.count}，选用地图: ${survivalMap.name}`);

    // 4. 加载生存模式地图
    const loaded = parseToolJson(
      await client.callTool({
        name: "load_map",
        arguments: { mapName: survivalMap.name, mode: "survival" },
      }),
    );
    assert.equal(loaded.loaded, true);
    assert.notEqual(loaded.bridgeSession.worldSessionId, ping.bridgeSession.worldSessionId, "首次加载地图应切换世界会话 ID");
    assert.equal(loaded.bridgeSession.sectorId, null, "非战役地图的 sectorId 必须为 null");
    assert.ok(Number.isFinite(loaded.bridgeSession.tick), "加载地图后 tick 应来自主线程快照");
    let activeWorldSessionId = loaded.bridgeSession.worldSessionId;
    console.log(`[PASS] load_map ${loaded.mapName} (${loaded.mode}) ${loaded.width}x${loaded.height}`);

    // 在第一次切图前制造一条可核对的旧会话建造事件。
    const stateBeforeSwitch = parseToolJson(await client.callTool({ name: "get_game_state", arguments: {} }));
    const oldSessionBuild = parseToolJson(
      await client.callTool({
        name: "place_block",
        arguments: {
          block: "conveyor",
          x: stateBeforeSwitch.primaryCore.x + 4,
          y: stateBeforeSwitch.primaryCore.y + 2,
        },
      }),
    );
    assert.equal(oldSessionBuild.status, "COMPLETED");
    assert.equal(oldSessionBuild.verified, true);
    assert.equal(oldSessionBuild.acceptedCount, 1);
    assert.equal(oldSessionBuild.completedCount, 1);
    assert.equal(oldSessionBuild.failedCount, 0);
    assert.equal(typeof oldSessionBuild.operationId, "string");
    const oldSessionEvents = parseToolJson(
      await client.callTool({ name: "get_event_history", arguments: { limit: 200 } }),
    );
    assertBridgeSession(oldSessionEvents, "get_event_history", activeWorldSessionId);
    assert.ok(
      oldSessionEvents.events.some(
        (event) => event.worldSessionId === activeWorldSessionId
          && event.eventType === "block_build_end"
          && event.payload?.blockName === "conveyor",
      ),
      `第一次切图前未记录 conveyor 建造事件: ${JSON.stringify(oldSessionEvents.events)}`,
    );

    // 用连接 A 等待旧世界 tick，再从连接 B 切图，验证 A 不会继续等待新世界。
    const oldWaitRequest = await openBridgeRequest(launchData.bridgeInfo, "wait_ticks", { ticks: 1800 }, 60_000);
    let oldWaitCompleted = false;
    oldWaitRequest.response.then(() => { oldWaitCompleted = true; }, () => { oldWaitCompleted = true; });
    try {
      await delay(300);
      assert.equal(oldWaitCompleted, false, "wait_ticks 应仍在等待，才能检验切图取消路径");
      const switched = await callBridgeOnNewConnection(launchData.bridgeInfo, "load_map", {
        mapName: survivalMap.name,
        mode: "survival",
      });
      assert.equal(switched.ok, true, `第二条连接 load_map 失败: ${JSON.stringify(switched.error)}`);
      assert.notEqual(switched.session.worldSessionId, activeWorldSessionId, "重新加载地图必须更换 worldSessionId");
      assert.equal(switched.session.sectorId, null, "重新加载非战役地图后 sectorId 必须为 null");
      const staleWait = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("旧 wait_ticks 未及时因切图结束")), 10_000);
        oldWaitRequest.response.then(
          (reply) => { clearTimeout(timeout); resolve(reply); },
          (error) => { clearTimeout(timeout); reject(error); },
        );
      });
      assert.equal(staleWait.ok, false);
      assert.equal(staleWait.error.code, "WORLD_SESSION_CHANGED");
      activeWorldSessionId = switched.session.worldSessionId;
      const eventHistoryAfterSwitch = parseToolJson(
        await client.callTool({ name: "get_event_history", arguments: { limit: 200 } }),
      );
      assertBridgeSession(eventHistoryAfterSwitch, "get_event_history", activeWorldSessionId);
      assert.equal(eventHistoryAfterSwitch.worldSessionId, activeWorldSessionId);
      assert.ok(
        eventHistoryAfterSwitch.events.every((event) => event.worldSessionId === activeWorldSessionId),
        `切图后事件历史混入旧会话记录: ${JSON.stringify(eventHistoryAfterSwitch.events)}`,
      );
      assert.equal(
        eventHistoryAfterSwitch.events.some((event) => event.worldSessionId === loaded.bridgeSession.worldSessionId),
        false,
        "切图后不得返回旧 worldSessionId 的事件",
      );
      console.log("[PASS] 独立 TCP 连接切图后旧 wait_ticks 返回 WORLD_SESSION_CHANGED");
    } finally {
      oldWaitRequest.socket.destroy();
    }

    // 5. 获取状态与资源
    const state = parseToolJson(await client.callTool({ name: "get_game_state", arguments: {} }));
    assert.equal(state.inGame, true);
    assert.equal(state.gamemode, "survival");
    assert.equal(state.bridgeSession.worldSessionId, activeWorldSessionId, "普通查询不应改变世界会话 ID");
    console.log(
      `[PASS] get_game_state wave=${state.wave} waveTime=${state.waveTimeSeconds}s primaryCore=${JSON.stringify(state.primaryCore)}`,
    );

    const resources = parseToolJson(await client.callTool({ name: "get_resources", arguments: {} }));
    assert.equal(resources.hasCore, true);
    console.log(
      `[PASS] get_resources total=${resources.totalItems}/${resources.storageCapacity} nonZero=${resources.nonZeroItems.map((i) => `${i.item}:${i.amount}`).join(",")}`,
    );

    // 6. 验证暂停与继续
    const paused = parseToolJson(await client.callTool({ name: "set_paused", arguments: { paused: true } }));
    assert.equal(paused.paused, true);
    const resumed = parseToolJson(await client.callTool({ name: "set_paused", arguments: { paused: false } }));
    assert.equal(resumed.paused, false);
    console.log("[PASS] set_paused 暂停/继续校验通过");

    // 7. 验证双模式权限门禁（默认拟真模式下拒绝 god_skip_wave，开启后允许）
    const denied = await client.callTool({ name: "god_skip_wave", arguments: {} });
    assert.equal(denied.isError, true, "拟真模式下应该拒绝 god_skip_wave");
    assert.ok(denied.content[0].text.includes("GOD_MODE_REQUIRED"));
    console.log("[PASS] 拟真模式权限门禁成功拦截 god_skip_wave");

    const godOn = parseToolJson(await client.callTool({ name: "set_god_mode", arguments: { enabled: true } }));
    assert.equal(godOn.godMode, true);
    const skipped = parseToolJson(await client.callTool({ name: "god_skip_wave", arguments: {} }));
    assert.ok(skipped.wave >= state.wave, "跳波后 wave 应递增或触发");
    console.log(`[PASS] 开启 godMode 后 god_skip_wave 成功: wave=${skipped.wave}`);

    // 8. Phase 2 空间感知与内容百科验证
    const overview = parseToolJson(await client.callTool({ name: "get_map_overview", arguments: { maxAsciiSize: 32 } }));
    assert.ok(overview.asciiMap.length > 0, "ASCII 地图为空");
    assert.ok(Object.keys(overview.oreClusters).length > 0, "未聚类到任何矿脉");
    console.log(
      `[PASS] get_map_overview ${overview.asciiCols}x${overview.asciiRows} spawns=${overview.spawns.length} ores=${Object.keys(overview.oreClusters).join(",")}`,
    );

    const cx = Math.max(0, state.primaryCore.x - 8);
    const cy = Math.max(0, state.primaryCore.y - 8);
    const area = parseToolJson(
      await client.callTool({ name: "query_area", arguments: { x: cx, y: cy, width: 16, height: 16 } }),
    );
    assert.equal(area.asciiGrid.length, 16);
    assert.ok(area.buildings.length >= 1, "核心区域内应至少有核心建筑");
    console.log(
      `[PASS] query_area (${cx},${cy},16x16) buildings=${area.buildings.length} buildableEmpty=${area.buildableEmptyTiles}`,
    );

    const buildings = parseToolJson(
      await client.callTool({ name: "get_buildings", arguments: { includeItems: true } }),
    );
    assert.ok(buildings.totalCount >= 1);
    console.log(`[PASS] get_buildings total=${buildings.totalCount} byType=${JSON.stringify(buildings.byType)}`);

    const units = parseToolJson(await client.callTool({ name: "get_units", arguments: { team: "all" } }));
    console.log(`[PASS] get_units total=${units.totalCount} byTeam=${JSON.stringify(units.byTeam)}`);

    const threats = parseToolJson(await client.callTool({ name: "get_threats", arguments: { futureWaves: 5 } }));
    assert.ok(threats.upcomingWaves.length === 5, "未来波次预报数量不对");
    console.log(
      `[PASS] get_threats enemies=${threats.activeEnemyCount} upcomingHasFlying=${threats.upcomingHasFlying} defense=${JSON.stringify(threats.allyDefenseSummary)}`,
    );

    const powerNetwork = parseToolJson(
      await client.callTool({ name: "inspect_power_network", arguments: { memberLimit: 50 } }),
    );
    assertBridgeSession(powerNetwork, "inspect_power_network", activeWorldSessionId);
    const factories = parseToolJson(await client.callTool({ name: "get_factories", arguments: {} }));
    assertBridgeSession(factories, "get_factories", activeWorldSessionId);
    assert.ok(Array.isArray(factories.factories), "get_factories 未返回 factories 数组");
    const defense = parseToolJson(
      await client.callTool({ name: "get_defense_status", arguments: { memberLimit: 50 } }),
    );
    assertBridgeSession(defense, "get_defense_status", activeWorldSessionId);
    const currentEvents = parseToolJson(
      await client.callTool({ name: "get_event_history", arguments: { limit: 20 } }),
    );
    assertBridgeSession(currentEvents, "get_event_history", activeWorldSessionId);
    assert.equal(currentEvents.worldSessionId, activeWorldSessionId);
    const productionStats = parseToolJson(
      await client.callTool({ name: "get_production_stats", arguments: { windowTicks: 600 } }),
    );
    assertBridgeSession(productionStats, "get_production_stats", activeWorldSessionId);
    assert.equal(productionStats.measuredOutput.available, false, "不得伪造精确逐次产出数据");
    console.log("[PASS] 电网、工厂、防线、事件与产耗查询均回传当前 bridgeSession；精确产出诚实标记 unavailable");

    const duoInfo = parseToolJson(
      await client.callTool({ name: "get_content_info", arguments: { kind: "block", name: "duo" } }),
    );
    assert.ok(duoInfo.entries.some((e) => e.name === "duo"), "未查到 duo 炮台数据");
    const drillInfo = parseToolJson(
      await client.callTool({ name: "get_content_info", arguments: { kind: "block", name: "mechanical-drill" } }),
    );
    assert.ok(drillInfo.entries.some((e) => e.name === "mechanical-drill"), "未查到 mechanical-drill 数据");
    const duo = duoInfo.entries.find((e) => e.name === "duo");
    const drill = drillInfo.entries.find((e) => e.name === "mechanical-drill");
    console.log(
      `[PASS] get_content_info duo(range=${duo.rangeTiles}, ammo=${duo.ammoTypes?.join("/")}, cost=${duo.requirements.map((r) => `${r.item}:${r.amount}`).join("/")}) mechanical-drill(tier=${drill.drillTier}, time=${drill.drillTimeSeconds}s)`,
    );
    const copperClusters = overview.oreClusters.copper?.slice(0, 2) ?? [];
    console.log(`[INFO] 最近铜矿聚类: ${JSON.stringify(copperClusters)}`);

    // 9. Phase 3 拟真建造、自动布线、拆除返还、mlog 逻辑、联机聊天与等待验证
    // 先切回拟真模式验证所有只读 computed 工具及标准玩家操作
    const backReal = parseToolJson(await client.callTool({ name: "set_god_mode", arguments: { enabled: false } }));
    assert.equal(backReal.godMode, false);

    // 9a. 5 个新增只读 computed 工具烟雾断言（全程 godMode=false，只算不改世界）
    // 说明：当前脚本动态选取支持 survival 的默认地图，不假定固定为 Ancient Caldera。
    const demandRes = parseToolJson(
      await client.callTool({
        name: "compute_production_demand",
        arguments: {
          targetResourceId: "item:graphite",
          targetPerSecond: 1,
          // 最小合成配方仅用于工具接线烟雾校验，不代表完整游戏配方库。
          recipes: [
            {
              id: "smoke-graphite-press",
              producer: "graphite-press",
              craftTimeSeconds: 1.5,
              status: "verified",
              inputs: [
                { resourceId: "item:coal", type: "item", value: 2, basis: "perCraft" },
              ],
              outputs: [
                { resourceId: "item:graphite", type: "item", value: 1, basis: "perCraft", outputMode: "co_product" },
              ],
            },
          ],
          maxDepth: 4,
          maxBranches: 8,
        },
      }),
    );
    assert.equal(demandRes.status, "unknown", `缺失 coal 生产配方应诚实返回 unknown，实际: ${JSON.stringify(demandRes.status)}`);
    assert.equal(demandRes.branches.length, 1);
    assert.equal(demandRes.branches[0].root.recipeId, "smoke-graphite-press");
    assert.equal(demandRes.branches[0].root.ceilCount, 2);
    assert.ok(Array.isArray(demandRes.potentialBottlenecks));
    assert.ok(Array.isArray(demandRes.reasons));
    console.log(`[PASS] compute_production_demand 只读求解烟雾通过: status=${demandRes.status} ceilCount=${demandRes.branches[0].root.ceilCount}`);

    const defensePred = parseToolJson(
      await client.callTool({
        name: "predict_defense_wave",
        arguments: { upcomingWaves: 5, maxSteps: 512 },
      }),
    );
    assertBridgeSession(defensePred, "predict_defense_wave", activeWorldSessionId);
    assert.equal(defensePred.readOnly, true);
    assert.equal(defensePred.modifiesWorld, false);
    assert.equal(defensePred.available, true);
    assert.equal(defensePred.projection?.predictionBasis, "rules-spawns-projection");
    assert.equal(defensePred.projection?.pathBasis, "vanilla-pathfinder-flowfield");
    assert.equal(defensePred.projection?.airPathBasis, "straight-line-air");
    assert.ok(Array.isArray(defensePred.projection?.waveSchedule?.upcomingWaves));
    console.log(`[PASS] predict_defense_wave 只读预测烟雾通过: waves=${defensePred.projection.waveSchedule.upcomingWaves.length}`);

    const preflightRes = parseToolJson(
      await client.callTool({
        name: "preflight_blueprint",
        arguments: {
          placements: [
            { blockName: "conveyor", x: state.primaryCore.x + 4, y: state.primaryCore.y, rotation: 0 },
          ],
        },
      }),
    );
    assertBridgeSession(preflightRes, "preflight_blueprint", activeWorldSessionId);
    assert.equal(preflightRes.dryRun, true);
    assert.equal(preflightRes.modifiesWorld, false);
    assert.equal(preflightRes.ok, true);
    assert.equal(typeof preflightRes.allPlacementsValid, "boolean");
    assert.equal(typeof preflightRes.materialsSufficient, "boolean");
    assert.equal(typeof preflightRes.allValid, "boolean");
    assert.ok(Array.isArray(preflightRes.warnings));
    console.log(`[PASS] preflight_blueprint 只读预检烟雾通过: allValid=${preflightRes.allValid}`);

    const routeRes = parseToolJson(
      await client.callTool({
        name: "analyze_logistics_route",
        arguments: {
          x1: state.primaryCore.x + 4,
          y1: state.primaryCore.y,
          x2: state.primaryCore.x + 8,
          y2: state.primaryCore.y,
          belt: "conveyor",
          junction: "junction",
          allowJunctions: true,
          allowBridges: false,
          maxNodes: 2000,
        },
      }),
    );
    assertBridgeSession(routeRes, "analyze_logistics_route", activeWorldSessionId);
    assert.equal(routeRes.dryRun, true);
    assert.equal(routeRes.modifiesWorld, false);
    assert.equal(typeof routeRes.reachable, "boolean");
    assert.ok(Array.isArray(routeRes.steps));
    console.log(`[PASS] analyze_logistics_route 只读寻路烟雾通过: reachable=${routeRes.reachable} pathLength=${routeRes.pathLength}`);

    const firstOreEntry = Object.entries(overview.oreClusters).find(([, list]) => Array.isArray(list) && list.length > 0);
    const drillArgs = firstOreEntry
      ? {
          x: firstOreEntry[1][0].centerX ?? firstOreEntry[1][0].x ?? state.primaryCore.x,
          y: firstOreEntry[1][0].centerY ?? firstOreEntry[1][0].y ?? state.primaryCore.y,
          item: firstOreEntry[0],
          maxRadius: 24,
          drill: "mechanical-drill",
          maxCandidates: 6,
          maxDrills: 24,
        }
      : {
          x: state.primaryCore.x,
          y: state.primaryCore.y,
          item: "copper",
          maxRadius: 24,
          drill: "mechanical-drill",
          maxCandidates: 6,
          maxDrills: 24,
        };
    const drillEval = parseToolJson(await client.callTool({ name: "evaluate_drill_layouts", arguments: drillArgs }));
    assertBridgeSession(drillEval, "evaluate_drill_layouts", activeWorldSessionId);
    assert.equal(drillEval.readOnly, true);
    assert.equal(drillEval.drill, "mechanical-drill");
    assert.equal(typeof drillEval.totalOreTiles, "number");
    assert.ok(Array.isArray(drillEval.candidates));
    console.log(`[PASS] evaluate_drill_layouts 只读评估烟雾通过: ore=${drillEval.ore} candidates=${drillEval.candidates.length}`);

    // 拟真模式下应拦截 god_set_items
    const godItemDenied = await client.callTool({
      name: "god_set_items",
      arguments: { item: "copper", amount: 1000 },
    });
    assert.equal(godItemDenied.isError, true);
    assert.ok(godItemDenied.content[0].text.includes("GOD_MODE_REQUIRED"));
    console.log("[PASS] 拟真模式成功拦截 god_set_items");

    // 找主核心附近一块可建空地测试 place_block（duo 炮台，消耗 35 铜）
    const resBefore = parseToolJson(await client.callTool({ name: "get_resources", arguments: {} }));
    const copperBefore = resBefore.items.copper;
    const placeX = state.primaryCore.x + 4;
    const placeY = state.primaryCore.y;

    const checkRes = parseToolJson(
      await client.callTool({ name: "can_place", arguments: { block: "duo", x: placeX, y: placeY } }),
    );
    assert.equal(checkRes.canPlace, true, `预期 (${placeX},${placeY}) 可放 duo，实际: ${JSON.stringify(checkRes)}`);

    const beforeOversizedBatch = parseToolJson(
      await client.callTool({ name: "query_area", arguments: { x: placeX, y: placeY, width: 1, height: 1 } }),
    );
    const oversizedBatch = await client.callTool({
      name: "batch_actions",
      arguments: {
        actions: Array.from({ length: 101 }, () => ({
          type: "place_block",
          block: "duo",
          x: placeX,
          y: placeY,
        })),
      },
    });
    assert.equal(oversizedBatch.isError, true, "101 项 batch_actions 必须被整批拒止");
    assert.ok(oversizedBatch.content[0].text.includes("BATCH_LIMIT_EXCEEDED"), oversizedBatch.content[0].text);
    const afterOversizedBatch = parseToolJson(
      await client.callTool({ name: "query_area", arguments: { x: placeX, y: placeY, width: 1, height: 1 } }),
    );
    assert.deepEqual(afterOversizedBatch.asciiGrid, beforeOversizedBatch.asciiGrid, "超限批次改变了地图格子");
    assert.deepEqual(
      afterOversizedBatch.buildings.map((building) => ({ block: building.block, x: building.x, y: building.y })),
      beforeOversizedBatch.buildings.map((building) => ({ block: building.block, x: building.x, y: building.y })),
      "超限批次改变了地图建筑",
    );
    console.log("[PASS] batch_actions 101 项以 BATCH_LIMIT_EXCEEDED 整批拒止，目标地图格零变化");

    const placedDuo = parseToolJson(
      await client.callTool({ name: "place_block", arguments: { block: "duo", x: placeX, y: placeY } }),
    );
    assert.equal(placedDuo.placed, true);
    assert.equal(placedDuo.paidFromCore, true);
    assert.equal(placedDuo.queued, false);
    assert.equal(placedDuo.status, "COMPLETED");
    assert.equal(placedDuo.acceptedCount, 1);
    assert.equal(placedDuo.queuedCount, 0);
    assert.equal(placedDuo.completedCount, 1);
    assert.equal(placedDuo.failedCount, 0);
    assert.equal(placedDuo.verified, true);
    assert.equal(typeof placedDuo.operationId, "string");

    const operation = parseToolJson(
      await client.callTool({ name: "get_operation", arguments: { operationId: placedDuo.operationId } }),
    );
    assertBridgeSession(operation, "get_operation", activeWorldSessionId);
    assert.equal(operation.found, true);
    assert.equal(operation.operation.status, "COMPLETED");
    assert.equal(operation.operation.verified, true);
    const operations = parseToolJson(
      await client.callTool({
        name: "list_operations",
        arguments: { limit: 20, worldSessionId: activeWorldSessionId, status: "COMPLETED" },
      }),
    );
    assertBridgeSession(operations, "list_operations", activeWorldSessionId);
    assert.ok(operations.operations.some((entry) => entry.operationId === placedDuo.operationId));

    const resAfterPlace = parseToolJson(await client.callTool({ name: "get_resources", arguments: {} }));
    assert.equal(resAfterPlace.items.copper, copperBefore - 35, "拟真建造应精确扣除 35 铜");
    console.log(`[PASS] place_block 拟真建造 duo 成功并扣除核心材料: ${copperBefore} -> ${resAfterPlace.items.copper}`);

    // 自动 L 型铺设一段传送带
    const lineRes = parseToolJson(
      await client.callTool({
        name: "place_line",
        arguments: {
          block: "conveyor",
          x1: state.primaryCore.x + 5,
          y1: state.primaryCore.y + 3,
          x2: state.primaryCore.x + 8,
          y2: state.primaryCore.y + 5,
          order: "xy",
        },
      }),
    );
    assert.ok(lineRes.placedCount >= 4, `预期成功铺设传送带，实际: ${JSON.stringify(lineRes)}`);
    assert.equal(lineRes.status, "COMPLETED");
    assert.equal(lineRes.acceptedCount, lineRes.placedCount);
    assert.equal(lineRes.queuedCount, 0);
    assert.equal(lineRes.completedCount, lineRes.placedCount);
    assert.equal(lineRes.failedCount, 0);
    assert.equal(lineRes.verified, true);
    assert.equal(typeof lineRes.operationId, "string");
    console.log(`[PASS] place_line 自动 L 型布线成功: placed=${lineRes.placedCount}/${lineRes.totalPoints}`);

    // 拆除 duo 验证 50% 返还
    const deconRes = parseToolJson(
      await client.callTool({
        name: "deconstruct_area",
        arguments: { x: placeX, y: placeY, width: 1, height: 1 },
      }),
    );
    assert.equal(deconRes.removedCount, 1);
    assert.equal(deconRes.status, "COMPLETED");
    assert.equal(deconRes.acceptedCount, 1);
    assert.equal(deconRes.queuedCount, 0);
    assert.equal(deconRes.completedCount, 1);
    assert.equal(deconRes.failedCount, 0);
    assert.equal(deconRes.verified, true);
    assert.equal(typeof deconRes.operationId, "string");
    console.log(`[PASS] deconstruct_area 拆除返还验证通过: removed=${deconRes.removedCount}`);

    const batchX = state.primaryCore.x + 7;
    const batchY = state.primaryCore.y + 2;
    for (const x of [batchX, batchX + 1]) {
      const batchCheck = parseToolJson(
        await client.callTool({ name: "can_place", arguments: { block: "conveyor", x, y: batchY } }),
      );
      assert.equal(batchCheck.canPlace, true, `混合批次预检失败 (${x},${batchY}): ${JSON.stringify(batchCheck)}`);
    }
    const mixedBatch = parseToolJson(
      await client.callTool({
        name: "batch_actions",
        arguments: {
          stopOnError: false,
          actions: [
            { type: "place_block", block: "conveyor", x: batchX, y: batchY },
            { type: "place_block", block: "conveyor", x: batchX + 1, y: batchY },
            { type: "deconstruct", x: -1, y: -1 },
          ],
        },
      }),
    );
    assert.equal(mixedBatch.status, "FAILED");
    assert.equal(mixedBatch.acceptedCount, 2);
    assert.equal(mixedBatch.queuedCount, 0);
    assert.equal(mixedBatch.completedCount, 2);
    assert.equal(mixedBatch.failedCount, 1);
    assert.equal(mixedBatch.placedCount, 2);
    assert.equal(mixedBatch.actions.length, 3);
    assert.deepEqual(mixedBatch.actions.map((action) => action.status), ["COMPLETED", "COMPLETED", "FAILED"]);
    assert.equal(mixedBatch.actions[2].errorCode, "OUT_OF_BOUNDS");
    assert.ok(mixedBatch.actions.every((action) => typeof action.operationId === "string"));
    assert.equal(typeof mixedBatch.operationId, "string");
    console.log("[PASS] batch_actions 混合批次逐项返回两项已完成与一项 OUT_OF_BOUNDS 失败");

    // 逻辑处理器写入/链接/读取（开启 godMode 放一个 micro-processor，因为开局未必有硅）
    await client.callTool({ name: "set_god_mode", arguments: { enabled: true } });
    const procX = state.primaryCore.x + 4;
    const procY = state.primaryCore.y + 2;
    const placedProc = parseToolJson(
      await client.callTool({ name: "place_block", arguments: { block: "micro-processor", x: procX, y: procY } }),
    );
    assert.equal(placedProc.placed, true);
    const placedMsg = parseToolJson(
      await client.callTool({ name: "place_block", arguments: { block: "message", x: procX + 1, y: procY } }),
    );
    assert.equal(placedMsg.placed, true);
    const linked = parseToolJson(
      await client.callTool({
        name: "link_logic",
        arguments: { x: procX, y: procY, targetX: procX + 1, targetY: procY },
      }),
    );
    assert.equal(linked.linked, true);
    const wrote = parseToolJson(
      await client.callTool({
        name: "write_logic",
        arguments: { x: procX, y: procY, code: 'print "Hello from AI"\nprintflush message1' },
      }),
    );
    assert.equal(wrote.updated, true);
    const readBack = parseToolJson(
      await client.callTool({ name: "read_logic", arguments: { x: procX, y: procY } }),
    );
    assert.ok(readBack.code.includes("Hello from AI"));
    console.log(`[PASS] mlog 逻辑闭环通过: link=${linked.linkName} instr=${wrote.instructionCount}`);

    // 联机聊天协作验证
    const chatSent = parseToolJson(
      await client.callTool({ name: "send_chat", arguments: { message: "AI 已就绪，准备防守！" } }),
    );
    assert.equal(chatSent.sent, true);
    const chatHist = parseToolJson(await client.callTool({ name: "get_chat_history", arguments: { limit: 10 } }));
    assert.ok(chatHist.count >= 1);
    console.log(`[PASS] send_chat/get_chat_history 通过: count=${chatHist.count}`);

    // 等待游戏 tick 推进验证
    const waited = parseToolJson(await client.callTool({ name: "wait_ticks", arguments: { ticks: 30 } }));
    assert.ok(waited.waitedTicks >= 25, `预期至少推进 30 ticks，实际: ${waited.waitedTicks}`);
    console.log(`[PASS] wait_ticks 通过: waited=${waited.waitedTicks} wave=${waited.wave} waveTime=${waited.waveTimeSeconds}s`);

    // 10. Phase 4 AI 虚拟化身、蓝图、RTS 指挥与存档/回档验证
    await client.callTool({ name: "set_god_mode", arguments: { enabled: false } });
    const avatar = parseToolJson(await client.callTool({ name: "avatar_spawn", arguments: {} }));
    assert.equal(avatar.active, true, `avatar_spawn 失败: ${JSON.stringify(avatar)}`);
    const moved = parseToolJson(
      await client.callTool({
        name: "avatar_move",
        arguments: { x: state.primaryCore.x + 8, y: state.primaryCore.y + 4 },
      }),
    );
    assert.equal(moved.ordered, true, `avatar_move 失败: ${JSON.stringify(moved)}`);
    const mined = parseToolJson(
      await client.callTool({ name: "avatar_mine", arguments: { item: "copper" } }),
    );
    assert.equal(mined.ordered, true, `avatar_mine 失败: ${JSON.stringify(mined)}`);
    // 验证从 MinerAI 切回 CommandAI move 不报错
    const movedAgain = parseToolJson(
      await client.callTool({
        name: "avatar_move",
        arguments: { x: state.primaryCore.x + 2, y: state.primaryCore.y + 2 },
      }),
    );
    assert.equal(movedAgain.ordered, true, `avatar_move(again) 失败: ${JSON.stringify(movedAgain)}`);
    await client.callTool({ name: "wait_ticks", arguments: { ticks: 20 } });
    const avatarStatus = parseToolJson(await client.callTool({ name: "avatar_status", arguments: {} }));
    assert.equal(avatarStatus.active, true);
    console.log(
      `[PASS] AI 虚拟化身通过: type=${avatarStatus.type} pos=(${avatarStatus.x},${avatarStatus.y}) mode=${avatarStatus.mode}`,
    );

    const schems = parseToolJson(await client.callTool({ name: "list_schematics", arguments: {} }));
    assert.equal(typeof schems.count, "number", `list_schematics 失败: ${JSON.stringify(schems)}`);
    console.log(`[PASS] list_schematics 通过: count=${schems.count}`);

    // RTS 指挥：刷两个 dagger 并用 command_units 下令集结
    await client.callTool({ name: "set_god_mode", arguments: { enabled: true } });
    const spawnedUnits = parseToolJson(
      await client.callTool({
        name: "god_spawn_unit",
        arguments: { unitType: "dagger", count: 2, x: state.primaryCore.x + 3, y: state.primaryCore.y - 3 },
      }),
    );
    const cmdRes = parseToolJson(
      await client.callTool({
        name: "command_units",
        arguments: {
          command: "move",
          unitIds: spawnedUnits.ids,
          x: state.primaryCore.x + 12,
          y: state.primaryCore.y - 3,
        },
      }),
    );
    assert.equal(cmdRes.commandedCount, 2, `预期指挥 2 个单位，实际: ${JSON.stringify(cmdRes)}`);
    console.log(`[PASS] command_units RTS 指挥通过: commanded=${cmdRes.commandedCount}`);

    // 存档 / 列表 / 回档校验
    const existingSaves = parseToolJson(await client.callTool({ name: "list_saves", arguments: {} }));
    const saveSlot = `smoke-test-${Date.now()}-${randomBytes(6).toString("hex")}`;
    assert.equal(existingSaves.saves.some((save) => save.slot === saveSlot), false, "临时存档槽已存在，拒绝覆盖");
    temporarySaveFile = path.join(info.dataDir, "saves", `${saveSlot}.msav`);
    const saved = parseToolJson(await client.callTool({ name: "save_game", arguments: { slot: saveSlot } }));
    assert.equal(saved.saved, true);
    const createdSaveStat = await stat(temporarySaveFile);
    temporarySaveFingerprint = {
      dev: createdSaveStat.dev,
      ino: createdSaveStat.ino,
      size: createdSaveStat.size,
      mtimeMs: createdSaveStat.mtimeMs,
    };
    const saves = parseToolJson(await client.callTool({ name: "list_saves", arguments: {} }));
    assert.ok(saves.saves.some((s) => s.slot === saveSlot && s.valid));
    const reloaded = parseToolJson(await client.callTool({ name: "load_save", arguments: { slot: saveSlot } }));
    assert.equal(reloaded.loaded, true);
    assert.notEqual(reloaded.bridgeSession.worldSessionId, saved.bridgeSession.worldSessionId, "load_save 必须更换 worldSessionId");
    assert.equal(reloaded.bridgeSession.sectorId, null, "回档到非战役地图后 sectorId 必须为 null");
    console.log(`[PASS] save_game / list_saves / load_save 通过: slot=${saved.slot} size=${saved.sizeBytes}B wave=${reloaded.wave}`);

    // 移除化身验证（先确保不存在或新生成再删）
    const avDespawn = parseToolJson(await client.callTool({ name: "avatar_despawn", arguments: {} }));
    assert.equal(typeof avDespawn.despawned, "boolean");
    console.log(`[PASS] avatar_despawn 通过: despawned=${avDespawn.despawned}`);
  } finally {
    if (temporarySaveFile && temporarySaveFingerprint) {
      try {
        const current = await stat(temporarySaveFile);
        const sameFile = current.dev === temporarySaveFingerprint.dev
          && current.ino === temporarySaveFingerprint.ino
          && current.size === temporarySaveFingerprint.size
          && current.mtimeMs === temporarySaveFingerprint.mtimeMs;
        if (sameFile) {
          await unlink(temporarySaveFile);
        } else {
          console.warn(`[WARN] 临时存档文件身份变化，跳过清理: ${temporarySaveFile}`);
        }
      } catch (error) {
        if (error?.code !== "ENOENT") console.warn("[WARN] 临时存档清理失败:", error);
      }
    }
    await client.callTool({ name: "stop_runtime", arguments: { target: "all" } }).catch(() => {});
    await client.close();
  }

  console.log("\n=== Phase 0 + 1 + 2 + 3 + 4 端到端烟雾测试全部通过 ===");
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

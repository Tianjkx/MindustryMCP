import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");

const TARGET_MAP = "Ancient Caldera";
const TARGET_MODE = "survival";
const DEFAULT_GAME_PORT = "16568";

// 无法在 godMode=false 新开生存局中稳定构造的诊断类型，必须诚实声明跳过
const SKIPPED_NOT_CONSTRUCTED = [
  "MIXED_ITEMS",
  "WRONG_LIQUID",
  "BLOCKED_OUTPUT",
  "MISSING_INPUT",
  "DROP_ZONE",
];

// 与 LogisticsInspector 中 instanceof Conveyor 一致的原版传送带类方块名集合
// 注意：bridge-conveyor、phase-conveyor 等属于 ItemBridge，会被 get_buildings(blockName="conveyor") 子串命中，但不计入 summary.belts
const CONVEYOR_CLASS_BLOCKS = new Set([
  "conveyor",
  "titanium-conveyor",
  "armored-conveyor",
  "plastanium-conveyor",
]);

function parseToolJson(res, toolName) {
  const text = res.content?.[0]?.text ?? "{}";
  if (res.isError) {
    throw new Error(`${toolName} 返回错误: ${text}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${toolName} 返回非法 JSON: ${text}`, { cause: error });
  }
}

async function callToolJson(client, name, args = {}) {
  const res = await client.callTool({ name, arguments: args });
  return parseToolJson(res, name);
}

function tileKey(x, y) {
  return `${x},${y}`;
}

function isDeepFloor(floorName) {
  if (!floorName) return false;
  return floorName.startsWith("deep-") || floorName === "tar" || floorName === "slag" || floorName === "arkycite-floor";
}

function isTileClear(tile) {
  if (!tile) return false;
  return !tile.wall && !tile.building && !isDeepFloor(tile.floor);
}

function buildTileMap(area) {
  const map = new Map();
  for (const tile of area.tiles ?? []) {
    map.set(tileKey(tile.x, tile.y), tile);
  }
  return map;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function isInsideDropZone(x, y, size, spawns, dropZoneRadiusTiles) {
  if (!Number.isFinite(dropZoneRadiusTiles) || dropZoneRadiusTiles <= 0 || !Array.isArray(spawns)) {
    return false;
  }
  const half = size / 2;
  for (const sp of spawns) {
    const dx = Math.max(0, Math.abs(x - sp.x) - half);
    const dy = Math.max(0, Math.abs(y - sp.y) - half);
    if (dx * dx + dy * dy <= (dropZoneRadiusTiles + 1) * (dropZoneRadiusTiles + 1)) {
      return true;
    }
  }
  return false;
}

function markReservedRect(reservedKeys, x, y, width, height, pad = 1) {
  for (let ty = y - pad; ty < y + height + pad; ty++) {
    for (let tx = x - pad; tx < x + width + pad; tx++) {
      reservedKeys.add(tileKey(tx, ty));
    }
  }
}

function isFootprintIsolated(tileMap, x, y, width, height, pad, reservedKeys, requireNoWallsInPad = false) {
  for (let ty = y - pad; ty < y + height + pad; ty++) {
    for (let tx = x - pad; tx < x + width + pad; tx++) {
      const key = tileKey(tx, ty);
      if (reservedKeys.has(key)) return false;
      const tile = tileMap.get(key);
      if (!tile) return false;
      if (tile.building) return false;
      const inBody = tx >= x && tx < x + width && ty >= y && ty < y + height;
      if (inBody) {
        if (!isTileClear(tile)) return false;
      } else if (requireNoWallsInPad && !isTileClear(tile)) {
        return false;
      }
    }
  }
  return true;
}

async function queryFullArea(client, centerX, centerY, span, mapWidth, mapHeight) {
  const safeSpan = clamp(span, 8, 40);
  const x = clamp(Math.floor(centerX - safeSpan / 2), 0, Math.max(0, mapWidth - safeSpan));
  const y = clamp(Math.floor(centerY - safeSpan / 2), 0, Math.max(0, mapHeight - safeSpan));
  const width = Math.min(safeSpan, mapWidth - x);
  const height = Math.min(safeSpan, mapHeight - y);
  const area = await callToolJson(client, "query_area", {
    x,
    y,
    width,
    height,
    detailLevel: "full",
  });
  return { area, tileMap: buildTileMap(area), bounds: { x, y, width, height } };
}

function distSq(ax, ay, bx, by) {
  return (ax - bx) ** 2 + (ay - by) ** 2;
}

/** 扫描并校验单个合法的 mechanical-drill（2x2）矿格，要求四周无任何建筑接收器。 */
async function findIsolatedDrillSite(client, overview, core, team, dropZoneRadiusTiles, reservedKeys) {
  const candidatesCenters = [];
  for (const ore of ["copper", "lead"]) {
    const clusters = overview.oreClusters?.[ore] ?? [];
    for (const cluster of clusters.slice(0, 5)) {
      candidatesCenters.push({ x: cluster.centerX, y: cluster.centerY, ore });
    }
  }
  candidatesCenters.push({ x: core.x, y: core.y, ore: "core-fallback" });

  for (const center of candidatesCenters) {
    const { tileMap, bounds } = await queryFullArea(
      client,
      center.x,
      center.y,
      36,
      overview.width,
      overview.height,
    );
    const matches = [];
    for (let y = bounds.y + 1; y < bounds.y + bounds.height - 2; y++) {
      for (let x = bounds.x + 1; x < bounds.x + bounds.width - 2; x++) {
        if (!isFootprintIsolated(tileMap, x, y, 2, 2, 1, reservedKeys, false)) continue;
        if (isInsideDropZone(x, y, 2, overview.spawns, dropZoneRadiusTiles)) continue;
        let oreCount = 0;
        const oreTypes = new Set();
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const tile = tileMap.get(tileKey(x + dx, y + dy));
            if (tile?.ore === "copper" || tile?.ore === "lead") {
              oreCount++;
              oreTypes.add(tile.ore);
            }
          }
        }
        if (oreCount > 0) {
          matches.push({ x, y, oreCount, oreTypes: [...oreTypes], dist: distSq(x, y, core.x, core.y) });
        }
      }
    }
    matches.sort((a, b) => (b.oreCount - a.oreCount) || (a.dist - b.dist));
    for (const candidate of matches.slice(0, 12)) {
      const check = await callToolJson(client, "can_place", {
        block: "mechanical-drill",
        x: candidate.x,
        y: candidate.y,
        rotation: 0,
        team,
      });
      if (check.canPlace === true) {
        markReservedRect(reservedKeys, candidate.x, candidate.y, 2, 2, 1);
        return { ...candidate, canPlace: check };
      }
    }
  }
  throw new Error("未能在核心或矿簇附近找到四周无接收器的合法 mechanical-drill 矿格。");
}

/** 从核心周边空地寻找互相隔离的前方空置传送带位与迎面对顶传送带位。 */
async function findBeltFixtureSites(client, overview, core, team, dropZoneRadiusTiles, reservedKeys) {
  const { tileMap, bounds } = await queryFullArea(
    client,
    core.x,
    core.y,
    40,
    overview.width,
    overview.height,
  );
  const orderedCoords = [];
  for (let y = bounds.y + 1; y < bounds.y + bounds.height - 1; y++) {
    for (let x = bounds.x + 1; x < bounds.x + bounds.width - 2; x++) {
      orderedCoords.push({ x, y, dist: distSq(x, y, core.x, core.y) });
    }
  }
  orderedCoords.sort((a, b) => a.dist - b.dist);

  let deadEndSite = null;
  for (const coord of orderedCoords) {
    if (isInsideDropZone(coord.x, coord.y, 1, overview.spawns, dropZoneRadiusTiles)) continue;
    // 确保前方 (x+1, y) 也是空地且无建筑，并留出隔离带
    if (!isFootprintIsolated(tileMap, coord.x, coord.y, 1, 1, 1, reservedKeys, true)) continue;
    const check = await callToolJson(client, "can_place", {
      block: "conveyor",
      x: coord.x,
      y: coord.y,
      rotation: 0,
      team,
    });
    if (check.canPlace === true) {
      deadEndSite = { x: coord.x, y: coord.y, rotation: 0 };
      markReservedRect(reservedKeys, coord.x, coord.y, 2, 1, 1);
      break;
    }
  }
  if (!deadEndSite) {
    throw new Error("未能找到合法的前方空置 conveyor 放置位置。");
  }

  let headOnSite = null;
  for (const coord of orderedCoords) {
    if (isInsideDropZone(coord.x, coord.y, 2, overview.spawns, dropZoneRadiusTiles)) continue;
    if (!isFootprintIsolated(tileMap, coord.x, coord.y, 2, 1, 1, reservedKeys, true)) continue;
    const checkA = await callToolJson(client, "can_place", {
      block: "conveyor",
      x: coord.x,
      y: coord.y,
      rotation: 0,
      team,
    });
    const checkB = await callToolJson(client, "can_place", {
      block: "conveyor",
      x: coord.x + 1,
      y: coord.y,
      rotation: 2,
      team,
    });
    if (checkA.canPlace === true && checkB.canPlace === true) {
      headOnSite = {
        a: { x: coord.x, y: coord.y, rotation: 0 },
        b: { x: coord.x + 1, y: coord.y, rotation: 2 },
      };
      markReservedRect(reservedKeys, coord.x, coord.y, 2, 1, 1);
      break;
    }
  }
  if (!headOnSite) {
    throw new Error("未能找到合法的迎面对顶 conveyor 放置位置。");
  }

  return { deadEndSite, headOnSite, tileMap, bounds };
}

// 属于全局不可建的原因（无需继续换格子探测）
const GLOBAL_CANNOT_PLACE_REASONS = new Set([
  "BLOCK_LOCKED",
  "BLOCK_BANNED",
  "MISSING_ITEMS",
  "INSUFFICIENT_RESOURCES",
  "NO_CORE",
  "BLOCK_NOT_FOUND",
]);

/** 探测某个电力建筑是否可合法建造（同时受地形、库存、科技解锁约束）。 */
async function probePowerBuildingSite(client, blockName, size, overview, core, team, dropZoneRadiusTiles, tileMap, bounds, reservedKeys) {
  const candidates = [];
  for (let y = bounds.y + 1; y < bounds.y + bounds.height - size; y++) {
    for (let x = bounds.x + 1; x < bounds.x + bounds.width - size; x++) {
      if (!isFootprintIsolated(tileMap, x, y, size, size, 1, reservedKeys, false)) continue;
      if (isInsideDropZone(x, y, size, overview.spawns, dropZoneRadiusTiles)) continue;
      candidates.push({ x, y, dist: distSq(x, y, core.x, core.y) });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist);

  let lastFailure = null;
  for (const candidate of candidates.slice(0, 10)) {
    const check = await callToolJson(client, "can_place", {
      block: blockName,
      x: candidate.x,
      y: candidate.y,
      rotation: 0,
      team,
    });
    if (check.canPlace === true) {
      markReservedRect(reservedKeys, candidate.x, candidate.y, size, size, 1);
      return { canPlace: true, site: candidate, check };
    }
    lastFailure = check;
    const reason = String(check.reason ?? "UNKNOWN");
    if (GLOBAL_CANNOT_PLACE_REASONS.has(reason)) {
      return { canPlace: false, reason, check };
    }
  }

  return {
    canPlace: false,
    reason: String(lastFailure?.reason ?? "NO_VALID_SITE"),
    check: lastFailure,
  };
}

/** 放置方块并确认真实落地；若返回 QUEUED 则短时推进等待核销，绝不把 QUEUED 伪报为 COMPLETED。 */
async function placeAndConfirm(client, params) {
  const placed = await callToolJson(client, "place_block", params);
  if (placed.placed === true && placed.queued === false && placed.status === "COMPLETED") {
    return placed;
  }
  if (placed.queued === true || placed.status === "QUEUED") {
    const operationId = placed.operationId;
    if (typeof operationId !== "string" || operationId.length === 0) {
      throw new Error(`place_block 返回 QUEUED 但缺少 operationId: ${JSON.stringify(placed)}`);
    }
    let lastOp = null;
    try {
      await callToolJson(client, "set_paused", { paused: false });
      for (let attempt = 0; attempt < 6; attempt++) {
        await callToolJson(client, "wait_ticks", { ticks: 60 });
        lastOp = await callToolJson(client, "get_operation", { operationId });
        if (lastOp.found && lastOp.operation?.status === "COMPLETED") {
          return { ...placed, confirmedOperation: lastOp.operation };
        }
      }
    } finally {
      await callToolJson(client, "set_paused", { paused: true });
    }
    throw new Error(
      `place_block 长时间停留在 QUEUED 未落地 (${params.block} @ ${params.x},${params.y}): ${JSON.stringify(lastOp ?? placed)}`,
    );
  }
  throw new Error(`place_block 未成功落地 (${params.block} @ ${params.x},${params.y}): ${JSON.stringify(placed)}`);
}

/** 校验 DiagnosticEnvelope 必选结构字段，确保区分事实与推测。 */
function validateDiagnosticEnvelope(diag, contextLabel) {
  const problems = [];
  if (typeof diag?.schemaVersion !== "number" || !Number.isInteger(diag.schemaVersion) || diag.schemaVersion < 1) {
    problems.push(`${contextLabel}: schemaVersion 非法 (${JSON.stringify(diag?.schemaVersion)})`);
  }
  if (!Array.isArray(diag?.confirmedFacts)) {
    problems.push(`${contextLabel}: confirmedFacts 不是数组`);
  }
  if (!Array.isArray(diag?.suspectedCauses)) {
    problems.push(`${contextLabel}: suspectedCauses 不是数组`);
  }
  return problems;
}

/** 严格按 PowerNetworkInspector.java 契约校验 inspect_power_network 返回载荷。 */
function validatePowerNetworkSchema(powerRes) {
  const problems = [];
  if (typeof powerRes?.team !== "string" || powerRes.team.length === 0) {
    problems.push(`team 非法: ${JSON.stringify(powerRes?.team)}`);
  }
  if (typeof powerRes?.graphCount !== "number" || !Number.isInteger(powerRes.graphCount) || powerRes.graphCount < 0) {
    problems.push(`graphCount 非法: ${JSON.stringify(powerRes?.graphCount)}`);
  }
  if (!Array.isArray(powerRes?.powerNetworks)) {
    problems.push("powerNetworks 不是数组");
  }
  if (!Array.isArray(powerRes?.unconnectedPowerBuildings)) {
    problems.push("unconnectedPowerBuildings 不是数组");
  }
  if (!Array.isArray(powerRes?.suspectedSplits)) {
    problems.push("suspectedSplits 不是数组");
  }
  if (Array.isArray(powerRes?.powerNetworks)) {
    powerRes.powerNetworks.forEach((net, idx) => {
      for (const field of ["graphId", "powerProducedPerSec", "powerNeededPerSec", "powerNetPerSec", "satisfaction", "allCount"]) {
        if (typeof net?.[field] !== "number" || !Number.isFinite(net[field])) {
          problems.push(`powerNetworks[${idx}].${field} 不是有限数字: ${JSON.stringify(net?.[field])}`);
        }
      }
      if (!Array.isArray(net?.coordinates)) {
        problems.push(`powerNetworks[${idx}].coordinates 不是数组`);
      }
    });
  }
  return problems;
}

function powerNetworkContainsBuilding(powerRes, x, y, blockName) {
  const match = (entry) => entry?.x === x && entry?.y === y && entry?.block === blockName;
  if ((powerRes.unconnectedPowerBuildings ?? []).some(match)) {
    return { found: true, location: "unconnectedPowerBuildings" };
  }
  for (const net of powerRes.powerNetworks ?? []) {
    if ((net.coordinates ?? []).some(match)) {
      return { found: true, location: `powerNetworks[graphId=${net.graphId}]` };
    }
  }
  return { found: false, location: null };
}

async function main() {
  const gamePort = process.env.MINDUSTRY_GAME_PORT ?? DEFAULT_GAME_PORT;
  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    env: { ...process.env, MINDUSTRY_GAME_PORT: gamePort },
    stderr: "pipe",
  });

  const client = new Client({ name: "mindustry-mcp-verify-logistics", version: "0.1.0" });
  await client.connect(transport);

  const failures = [];
  const skippedCannotPlace = [];
  const recordFailure = (label, message, evidence) => {
    console.error(`[FAIL] ${label}: ${message}`);
    if (evidence !== undefined) {
      console.error(`[EVIDENCE] ${label}: ${JSON.stringify(evidence)}`);
    }
    failures.push({ label, message });
  };

  try {
    // 1. 启动纯净隔离无头服务端（严格拟真模式 godMode=false）
    const launchData = await callToolJson(client, "launch_server", { godMode: false });
    console.log(`[INFO] launch_server PID=${launchData.pid} gamePort=${gamePort} bridgePort=${launchData.bridgeInfo?.port}`);

    const ping = await callToolJson(client, "ping_bridge", {});
    assert.equal(ping.pong, true, "ping_bridge 未返回 pong=true");
    assert.equal(ping.headless, true, "必须运行在 headless 隔离服务端");
    assert.equal(ping.godMode, false, "红线要求 godMode 必须为 false");

    const info = await callToolJson(client, "get_server_info", {});
    assert.ok(String(info.dataDir ?? "").includes("runtime"), `数据目录未隔离: ${info.dataDir}`);
    console.log(`[INFO] 隔离环境确认: dataDir=${info.dataDir} godMode=${ping.godMode}`);

    // 2. 加载 Ancient Caldera 生存局并立即暂停静止时钟
    const loaded = await callToolJson(client, "load_map", { mapName: TARGET_MAP, mode: TARGET_MODE });
    assert.equal(loaded.loaded, true, `load_map(${TARGET_MAP}) 失败`);
    const pausedInitial = await callToolJson(client, "set_paused", { paused: true });
    assert.equal(pausedInitial.paused, true, "开局未能进入 paused=true 静止状态");
    console.log(`[INFO] 已加载 ${loaded.mapName} (${loaded.mode}) ${loaded.width}x${loaded.height} 并暂停时钟`);

    const state = await callToolJson(client, "get_game_state", {});
    const team = state.defaultTeam ?? state.rules?.defaultTeam ?? state.primaryCore?.team;
    assert.equal(typeof team, "string", `无法确定 defaultTeam: ${JSON.stringify(state)}`);
    assert.ok(state.primaryCore, "当前地图缺少 primaryCore");
    const dropZoneRadiusTiles = Number(state.rules?.dropZoneRadiusTiles ?? 0);

    const overview = await callToolJson(client, "get_map_overview", { maxAsciiSize: 32 });
    const reservedKeys = new Set();

    // 3. 动态寻找合法矿格与空地（绝不写死坐标）
    const drillSite = await findIsolatedDrillSite(client, overview, state.primaryCore, team, dropZoneRadiusTiles, reservedKeys);
    const { deadEndSite, headOnSite, tileMap, bounds } = await findBeltFixtureSites(
      client,
      overview,
      state.primaryCore,
      team,
      dropZoneRadiusTiles,
      reservedKeys,
    );
    console.log(
      `[INFO] 动态选点完成: drill=(${drillSite.x},${drillSite.y},ores=${drillSite.oreTypes.join("/")},cov=${drillSite.oreCount}) `
      + `deadEnd=(${deadEndSite.x},${deadEndSite.y}) `
      + `headOn=(${headOnSite.a.x},${headOnSite.a.y}<->${headOnSite.b.x},${headOnSite.b.y})`,
    );

    // 4. 放置钻头与传送带夹具并确认真实落地
    await placeAndConfirm(client, {
      block: "mechanical-drill",
      x: drillSite.x,
      y: drillSite.y,
      rotation: 0,
      team,
    });
    await placeAndConfirm(client, {
      block: "conveyor",
      x: deadEndSite.x,
      y: deadEndSite.y,
      rotation: deadEndSite.rotation,
      team,
    });
    await placeAndConfirm(client, {
      block: "conveyor",
      x: headOnSite.a.x,
      y: headOnSite.a.y,
      rotation: headOnSite.a.rotation,
      team,
    });
    await placeAndConfirm(client, {
      block: "conveyor",
      x: headOnSite.b.x,
      y: headOnSite.b.y,
      rotation: headOnSite.b.rotation,
      team,
    });

    // 5. 探测并按合法性放置未连线电力夹具（供单快照 LOW_POWER 与 PWR-01-02 补测）
    const placedPowerFixtures = [];
    const lookupBlockHasPower = async (blockName) => {
      const infoRes = await callToolJson(client, "get_content_info", { kind: "block", name: blockName });
      const entry = (infoRes.entries ?? []).find((e) => e.name === blockName);
      return entry?.hasPower;
    };

    const graphiteProbe = await probePowerBuildingSite(
      client,
      "graphite-press",
      2,
      overview,
      state.primaryCore,
      team,
      dropZoneRadiusTiles,
      tileMap,
      bounds,
      reservedKeys,
    );
    let graphiteSite = null;
    if (graphiteProbe.canPlace) {
      graphiteSite = graphiteProbe.site;
      const graphiteHasPower = await lookupBlockHasPower("graphite-press");
      await placeAndConfirm(client, {
        block: "graphite-press",
        x: graphiteSite.x,
        y: graphiteSite.y,
        rotation: 0,
        team,
      });
      placedPowerFixtures.push({ block: "graphite-press", x: graphiteSite.x, y: graphiteSite.y, hasPower: graphiteHasPower });
      console.log(`[INFO] 已放置未连线 graphite-press @ (${graphiteSite.x},${graphiteSite.y}) hasPower=${graphiteHasPower}`);
    } else {
      const tag = `SKIPPED_CANNOT_PLACE:${graphiteProbe.reason}`;
      skippedCannotPlace.push({ block: "graphite-press", tag, detail: graphiteProbe.check });
      console.log(`[SKIP] graphite-press -> ${tag}`);
    }

    const generatorProbe = await probePowerBuildingSite(
      client,
      "combustion-generator",
      1,
      overview,
      state.primaryCore,
      team,
      dropZoneRadiusTiles,
      tileMap,
      bounds,
      reservedKeys,
    );
    if (generatorProbe.canPlace) {
      const generatorHasPower = await lookupBlockHasPower("combustion-generator");
      await placeAndConfirm(client, {
        block: "combustion-generator",
        x: generatorProbe.site.x,
        y: generatorProbe.site.y,
        rotation: 0,
        team,
      });
      placedPowerFixtures.push({
        block: "combustion-generator",
        x: generatorProbe.site.x,
        y: generatorProbe.site.y,
        hasPower: generatorHasPower,
      });
      console.log(`[INFO] 已放置未连线 combustion-generator @ (${generatorProbe.site.x},${generatorProbe.site.y}) hasPower=${generatorHasPower}`);
    } else {
      const tag = `SKIPPED_CANNOT_PLACE:${generatorProbe.reason}`;
      skippedCannotPlace.push({ block: "combustion-generator", tag, detail: generatorProbe.check });
      console.log(`[SKIP] combustion-generator -> ${tag}`);
    }

    // 6. 短时推进 tick 让孤立钻头实际采出矿产并进入 noOutput 积压状态，随后立即重新暂停
    const drillInfo = await callToolJson(client, "get_content_info", { kind: "block", name: "mechanical-drill" });
    const drillEntry = drillInfo.entries?.find((e) => e.name === "mechanical-drill");
    console.log(`[INFO] mechanical-drill 参考周期: ${drillEntry?.drillTimeSeconds ?? "unknown"}s`);

    let logisticsDuringRun = await callToolJson(client, "inspect_logistics", { team, limit: 200 });
    const hasTargetDrillNoOutput = (snapshot) => (snapshot.diagnostics ?? []).some(
      (d) => d.code === "DRILL_NO_OUTPUT" && d.x === drillSite.x && d.y === drillSite.y,
    );
    if (!hasTargetDrillNoOutput(logisticsDuringRun)) {
      console.log("[INFO] 钻头尚未进入 noOutput 积压，短暂恢复时钟等待开采完成...");
      try {
        await callToolJson(client, "set_paused", { paused: false });
        // mechanical-drill 挖满 itemCapacity=10（铅矿周期约 10.8s/4 个）需约 32s（~1950 tick），留足余量至 20*180=3600 tick
        for (let step = 0; step < 20; step++) {
          const waited = await callToolJson(client, "wait_ticks", { ticks: 180 });
          logisticsDuringRun = await callToolJson(client, "inspect_logistics", { team, limit: 200 });
          if (hasTargetDrillNoOutput(logisticsDuringRun)) {
            console.log(`[INFO] 在第 ${step + 1} 轮等待后观察到钻头 DRILL_NO_OUTPUT (tick=${waited.tick ?? "unknown"})`);
            break;
          }
        }
      } finally {
        const repaused = await callToolJson(client, "set_paused", { paused: true });
        assert.equal(repaused.paused, true, "等待钻头后未能恢复 paused=true");
      }
    }

    // 7. 静止状态下执行断言 1 / 2 / 3 / 4
    // 断言 4 要求在 set_paused(true) 静止状态下顺序调用两次独立 RPC，不声称原子共享快照
    const logisticsSnapshot = await callToolJson(client, "inspect_logistics", { team, limit: 200 });
    const buildingsSnapshot = await callToolJson(client, "get_buildings", {
      team,
      blockName: "conveyor",
      limit: 300,
    });
    const powerSnapshot = await callToolJson(client, "inspect_power_network", {
      team,
      memberLimit: 200,
    });

    const diagnostics = logisticsSnapshot.diagnostics ?? [];

    // 公共信封校验：确保全部诊断含合法 schemaVersion、confirmedFacts、suspectedCauses 数组
    const envelopeProblems = [];
    diagnostics.forEach((diag, index) => {
      envelopeProblems.push(...validateDiagnosticEnvelope(diag, `diagnostics[${index}](${diag?.code})`));
    });
    if (envelopeProblems.length > 0) {
      recordFailure("DIAGNOSTIC_ENVELOPE", "存在诊断信封结构不合法", envelopeProblems);
    } else {
      console.log(`[PASS] DiagnosticEnvelope 结构校验通过 (${diagnostics.length} 条诊断)`);
    }

    // 断言 1：DRILL_NO_OUTPUT
    const drillDiags = diagnostics.filter(
      (d) => d.code === "DRILL_NO_OUTPUT" && d.x === drillSite.x && d.y === drillSite.y,
    );
    if (drillDiags.length > 0) {
      console.log(`[PASS] 断言 1 DRILL_NO_OUTPUT 命中 (${drillSite.x},${drillSite.y})`);
    } else {
      const anyDrillDiags = diagnostics.filter((d) => d.code === "DRILL_NO_OUTPUT");
      recordFailure(
        "ASSERT_1_DRILL_NO_OUTPUT",
        `未在 (${drillSite.x},${drillSite.y}) 检测到 DRILL_NO_OUTPUT`,
        { anyDrillDiags, totalDiagnostics: diagnostics.length, diagnostics },
      );
    }

    // 断言 2：BELT_DEAD_END 与 BELT_HEAD_ON
    const deadEndDiags = diagnostics.filter(
      (d) => d.code === "BELT_DEAD_END" && d.x === deadEndSite.x && d.y === deadEndSite.y,
    );
    if (deadEndDiags.length > 0) {
      console.log(`[PASS] 断言 2a BELT_DEAD_END 命中 (${deadEndSite.x},${deadEndSite.y})`);
    } else {
      recordFailure(
        "ASSERT_2A_BELT_DEAD_END",
        `未在 (${deadEndSite.x},${deadEndSite.y}) 检测到 BELT_DEAD_END`,
        { deadEndBelts: logisticsSnapshot.deadEndBelts ?? [], diagnostics },
      );
    }

    const headOnDiags = diagnostics.filter(
      (d) => d.code === "BELT_HEAD_ON"
        && ((d.x === headOnSite.a.x && d.y === headOnSite.a.y) || (d.x === headOnSite.b.x && d.y === headOnSite.b.y)),
    );
    if (headOnDiags.length > 0) {
      console.log(`[PASS] 断言 2b BELT_HEAD_ON 命中 (${headOnDiags.map((d) => `${d.x},${d.y}`).join(" / ")})`);
    } else {
      recordFailure(
        "ASSERT_2B_BELT_HEAD_ON",
        `未在迎面对顶传送带 (${headOnSite.a.x},${headOnSite.a.y}) / (${headOnSite.b.x},${headOnSite.b.y}) 检测到 BELT_HEAD_ON`,
        {
          hint: "请核查 LogisticsInspector.detectOrientation 对空传送带迎面对顶的早退条件",
          orientationIssues: logisticsSnapshot.orientationIssues ?? [],
          deadEndBelts: logisticsSnapshot.deadEndBelts ?? [],
        },
      );
    }

    // 断言 3：inspect_power_network 真实契约与单快照 LOW_POWER 补测（供 PWR-01-02 核销）
    const powerSchemaProblems = validatePowerNetworkSchema(powerSnapshot);
    if (powerSchemaProblems.length > 0) {
      recordFailure("ASSERT_3_POWER_SCHEMA", "inspect_power_network 字段契约校验失败", {
        problems: powerSchemaProblems,
        powerSnapshot,
      });
    } else {
      console.log(
        `[PASS] 断言 3a inspect_power_network 契约校验通过: team=${powerSnapshot.team} `
        + `graphCount=${powerSnapshot.graphCount} unconnected=${powerSnapshot.unconnectedPowerBuildings.length} `
        + `suspectedSplits=${powerSnapshot.suspectedSplits.length}`,
      );
    }

    const poweredFixtures = placedPowerFixtures.filter((pb) => pb.hasPower !== false);
    if (poweredFixtures.length === 0) {
      console.log("[SKIP] 断言 3b 当前无 hasPower=true 的已放置电力建筑夹具，仅完成契约校验");
    } else {
      for (const pb of placedPowerFixtures) {
        if (pb.hasPower === false) {
          console.log(`[SKIP] 断言 3b ${pb.block} @ (${pb.x},${pb.y}) 自身 hasPower=false，不计入电网拓扑`);
          continue;
        }
        const located = powerNetworkContainsBuilding(powerSnapshot, pb.x, pb.y, pb.block);
        if (located.found) {
          console.log(`[PASS] 断言 3b 电力建筑 ${pb.block} @ (${pb.x},${pb.y}) 已出现在 ${located.location}`);
        } else {
          recordFailure(
            "ASSERT_3B_POWER_BUILDING_PRESENT",
            `已放置电力建筑 ${pb.block} @ (${pb.x},${pb.y}) 未出现在 unconnectedPowerBuildings 或 powerNetworks`,
            powerSnapshot,
          );
        }
      }
    }

    if (graphiteSite) {
      const crafterArea = await callToolJson(client, "query_area", {
        x: graphiteSite.x,
        y: graphiteSite.y,
        width: 2,
        height: 2,
      });
      const crafterBuilding = (crafterArea.buildings ?? []).find(
        (b) => b.block === "graphite-press" && b.x === graphiteSite.x && b.y === graphiteSite.y,
      );
      const powerStatus = crafterBuilding?.powerStatus;
      const lowPowerDiags = diagnostics.filter(
        (d) => d.code === "LOW_POWER" && d.x === graphiteSite.x && d.y === graphiteSite.y,
      );
      if (typeof powerStatus === "number" && powerStatus < 0.25) {
        if (lowPowerDiags.length > 0) {
          console.log(`[PASS] 断言 3c 单快照 LOW_POWER 命中 graphite-press @ (${graphiteSite.x},${graphiteSite.y}) powerStatus=${powerStatus}`);
        } else {
          recordFailure(
            "ASSERT_3C_LOW_POWER",
            `graphite-press 快照 powerStatus=${powerStatus} (< 0.25) 但未报告 LOW_POWER`,
            { crafterBuilding, powerStarvedBuildings: logisticsSnapshot.powerStarvedBuildings ?? [] },
          );
        }
      } else {
        console.log(
          `[SKIP] 断言 3c graphite-press 当前快照 powerStatus=${JSON.stringify(powerStatus)}，`
          + `未满足 < 0.25 阈值（若其自身不耗电或尚未采样请核查方块定义）`,
        );
      }
    }

    // 断言 4：传送带计数交叉校验（静止状态下两次独立顺序 RPC，不声称原子共享快照）
    const logSession = logisticsSnapshot.bridgeSession;
    const bldSession = buildingsSnapshot.bridgeSession;
    const crossCheckProblems = [];
    if (typeof logSession?.worldSessionId !== "string" || logSession.worldSessionId !== bldSession?.worldSessionId) {
      crossCheckProblems.push(`worldSessionId 不一致: logistics=${logSession?.worldSessionId} vs buildings=${bldSession?.worldSessionId}`);
    }
    if (!Number.isFinite(logSession?.tick) || logSession.tick !== bldSession?.tick) {
      crossCheckProblems.push(`tick 不一致: logistics=${logSession?.tick} vs buildings=${bldSession?.tick}`);
    }
    if (buildingsSnapshot.truncated !== false) {
      crossCheckProblems.push(`get_buildings 结果被截断: truncated=${buildingsSnapshot.truncated} totalCount=${buildingsSnapshot.totalCount}`);
    }
    if (logisticsSnapshot.team !== team || buildingsSnapshot.teamFilter !== team) {
      crossCheckProblems.push(`team 参数不一致: requested=${team} logistics.team=${logisticsSnapshot.team} buildings.teamFilter=${buildingsSnapshot.teamFilter}`);
    }

    const logisticsBelts = logisticsSnapshot.summary?.belts;
    const byType = buildingsSnapshot.byType ?? {};
    const exactConveyorCount = byType.conveyor ?? 0;
    let substringConveyorTotal = 0;
    let conveyorClassTotal = 0;
    const nonConveyorClassHits = {};
    for (const [blockName, count] of Object.entries(byType)) {
      const numeric = Number(count);
      substringConveyorTotal += numeric;
      if (CONVEYOR_CLASS_BLOCKS.has(blockName)) {
        conveyorClassTotal += numeric;
      } else {
        nonConveyorClassHits[blockName] = numeric;
      }
    }

    console.log(
      `[INFO] 断言 4 传送带计数原始对比 (tick=${logSession?.tick}, worldSessionId=${logSession?.worldSessionId}): `
      + `inspect_logistics.summary.belts=${logisticsBelts} | `
      + `get_buildings.byType.conveyor=${exactConveyorCount} | `
      + `conveyorClassTotal=${conveyorClassTotal} | `
      + `substringTotal=${substringConveyorTotal} | `
      + `byType=${JSON.stringify(byType)}`,
    );

    if (crossCheckProblems.length > 0) {
      recordFailure("ASSERT_4_SESSION_ALIGNMENT", "两次独立顺序 RPC 快照未对齐或发生截断", crossCheckProblems);
    } else if (logisticsBelts !== exactConveyorCount || logisticsBelts !== conveyorClassTotal) {
      recordFailure("ASSERT_4_BELT_COUNT_MISMATCH", "传送带计数交叉校验不一致", {
        logisticsBelts,
        exactConveyorCount,
        conveyorClassTotal,
        substringConveyorTotal,
        nonConveyorClassHits,
        byType,
      });
    } else {
      console.log(
        `[PASS] 断言 4 传送带计数交叉校验一致: belts=${logisticsBelts} == byType.conveyor=${exactConveyorCount} `
        + `(桥接/非 Conveyor 子串命中=${JSON.stringify(nonConveyorClassHits)})`,
      );
    }

    // 8. 诚实输出跳过清单
    console.log(`[INFO] SKIPPED_NOT_CONSTRUCTED: ${JSON.stringify(SKIPPED_NOT_CONSTRUCTED)}`);
    if (skippedCannotPlace.length > 0) {
      console.log(`[INFO] SKIPPED_CANNOT_PLACE_SUMMARY: ${JSON.stringify(skippedCannotPlace)}`);
    }

    if (failures.length > 0) {
      throw new Error(`LOG-01-03 回归存在 ${failures.length} 项失败: ${failures.map((f) => f.label).join(", ")}`);
    }
    console.log("\n=== LOG-01-03 工业诊断、独立电网与传送带计数交叉校验全部通过 ===");
  } finally {
    await client.callTool({ name: "stop_runtime", arguments: { target: "all" } }).catch((err) => {
      console.warn("[WARN] stop_runtime 清理失败:", err);
    });
    await client.close();
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

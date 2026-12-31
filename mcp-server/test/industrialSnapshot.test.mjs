import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BridgePlanningClient, BridgePlanningError, replayIndustrialSnapshot } from "../dist/planning/bridgePlanningClient.js";
import { computeIndustrialDemand } from "../dist/planning/industrialDemand.js";

const bounds = { x: 0, y: 0, width: 16, height: 12 };
const core = { x: 12, y: 5 };
const request = () => ({ bounds, core, products: ["item:lead"] });

test("工业快照只走带信封的内部 RPC，菜单态不能给出可规划事实", async () => {
  const calls = [];
  const client = new BridgePlanningClient({
    async callWithEnvelope(method, params) {
      calls.push({ method, params });
      return { session: null, result: { status: "NO_WORLD", reasonCodes: ["NO_WORLD"] } };
    },
  });
  await assert.rejects(() => client.getIndustrialSnapshot(request()),
    (error) => error instanceof BridgePlanningError && error.code === "NO_WORLD");
  assert.deepEqual(calls, [{ method: "l2_planning.get_industrial_snapshot", params: request() }]);
});

function snapshotId(ref, sectorId) {
  return createHash("sha256").update(["industrial-v1", ref.source.bridgeInstanceId, ref.source.worldSessionId,
    JSON.stringify(sectorId), ref.sampledTick, ref.gameVersion, ref.rulesFingerprint,
    ref.contentDataDigest, ref.mapFingerprint].join("|")).digest("hex");
}

const session = { worldSessionId: "world", sectorId: null, tick: 80, timestamp: "offline" };
const receipt = (result) => ({ session: { ...session, tick: result.sampledTick ?? 80 }, result });
const includesCode = (code) => (error) => error instanceof BridgePlanningError && error.code === code;
const belt = { facilityId: "belt", blockId: "conveyor", position: { x: 2, y: 1 }, rotation: 0 };
const leadLine = () => ({
  placements: [
    { facilityId: "source", blockId: "mechanical-drill", position: { x: 0, y: 1 }, rotation: 0, resourceId: "item:lead" },
    structuredClone(belt),
  ],
  links: [
    { fromFacilityId: "source", toFacilityId: "belt", resourceId: "item:lead" },
    { fromFacilityId: "belt", toFacilityId: "core", resourceId: "item:lead" },
  ],
});

function facts(products = ["item:lead"]) {
  const scope = { x: 0, y: 0, width: 7, height: 5 };
  const home = { x: 4, y: 2 };
  const source = { bridgeInstanceId: "bridge", worldSessionId: "world" };
  const snapshotRef = {
    schemaVersion: 1, status: "CURRENT", reasonCodes: [], source: { kind: "bridge", ...source },
    sampledTick: 80, gameVersion: "160.9", rulesFingerprint: "rules", mapFingerprint: "map", contentDataDigest: "content",
  };
  snapshotRef.snapshotId = snapshotId(snapshotRef, null);
  const footprint = { minX: 3, minY: 1, maxX: 5, maxY: 3, size: 3, offset: -1 };
  const building = { ...home, team: "sharded", block: "core-shard", size: 3, rotation: 0 };
  const tiles = Array.from({ length: 35 }, (_, i) => {
    const x = i % 7, y = Math.floor(i / 7);
    const oreName = x <= 1 && (y === 1 || y === 2) ? (x === 0 ? "lead" : "copper") : null;
    return {
      x, y, floor: "stone", overlay: oreName ? "ore-" + oreName : "air",
      terrainBlock: x >= 3 && x <= 5 && y >= 1 && y <= 3 ? "core-shard" : "air",
      oreName, oreHardness: oreName ? 1 : null, staticObstacle: false, solid: false, deepFloor: false,
      building: x >= 3 && x <= 5 && y >= 1 && y <= 3 ? { ...building } : null,
    };
  });
  const blockFacts = ["mechanical-drill", "pneumatic-drill", "conveyor", "junction", "graphite-press",
    "silicon-smelter", "combustion-generator", "power-node"].map((blockId) => ({
    blockId, allowed: true, size: /drill|press|smelter/.test(blockId) ? 2 : 1, baseCost: { "item:copper": 1 },
    hasPower: /generator|smelter|node/.test(blockId), connectedPower: true, insulated: false, itemCapacity: 10,
    limit: 0, built: 0, reservedForLimit: 0,
    ...(blockId === "conveyor" ? { speed: 0.035 } : {}),
    ...(blockId === "junction" ? { speed: 26, capacity: 6 } : {}),
    ...(blockId === "power-node" ? { laserRange: 6, maxNodes: 10 } : {}),
    ...(/press|smelter|generator/.test(blockId) ? {
      timeScale: 1, receivePorts: [{ x: -1, y: 0, rotation: 0,
        resourceIds: blockId === "silicon-smelter" ? ["item:coal", "item:sand"] : ["item:coal"] }],
    } : {}),
  }));
  const unknown = (reasonCode) => ({ state: "unknown", value: null, unit: "item/s", reasonCode });
  const result = {
    schemaVersion: 1, status: "CURRENT", snapshotRef, source, sampledTick: 80, sectorId: null, reasonCodes: [],
    readOnly: true, modifiesWorld: false, queuedCount: 0, worldWidth: 7, worldHeight: 5,
    bounds: { ...scope, requested: { ...scope }, clipped: false, maxTiles: 4096 },
    regionScannedCount: 35, regionTruncated: false,
    existingFlowE: unknown("EXTERNAL_CAPACITY_UNKNOWN"), sharedCapacity: unknown("UNSUPPORTED_FLOW_TOPOLOGY"),
    coreReceiveCapacity: unknown("CORE_RECEIVE_UNKNOWN"),
    scan: { seed: null, status: "NOT_REQUESTED", maxTiles: 2048, scanComplete: true, truncated: false,
      bounds: { ...scope, requested: { ...scope }, clipped: false, maxTiles: 4096 },
      reasonCodes: [], coverageRatio: null, oreHardness: null,
      oreName: null, scannedCount: 0, oreTiles: [] },
    rulesFingerprint: "rules", mapFingerprint: "map", contentDataDigest: "content",
    rules: { team: "sharded", teamId: 1, env: 1, infiniteResources: false, buildCostMultiplier: 1, coreIncinerates: false,
      buildSpeed: 1, blockWhitelist: false, enemyCoreBuildRadius: 400, polygonCoreProtection: false, placeRangeCheck: false,
      borderDarkness: true, waves: false, derelictRepair: false, allowEnvironmentDeconstruct: false, instantBuild: false,
      fog: false, staticFog: false, limitMapArea: false, limitX: 0, limitY: 0, limitWidth: 7, limitHeight: 5 },
    products: [...products], buildCostMultiplier: 1, blockFacts, tiles, reservations: [],
    buildings: [{ ...building, id: 42, core: true, footprint: { ...footprint }, enabled: true, protectedExisting: true,
      hasPower: false, timeScale: 1, insulated: false }],
    core: { ...home, id: 42, facilityId: "core", blockId: "core-shard", team: "sharded", storageCapacity: 4000,
      poolMembers: [42], inventoryItemCount: 4, inventory: { "item:lead": 50, "item:copper": 70, "item:silicon": 0, "item:graphite": 0 },
      footprint, receivePorts: [{ x: 2, y: 1, rotation: 0, resourceIds: [...products] }] },
    drillSiteCount: 1, drillSites: [{ x: 0, y: 1, drillBlockId: "mechanical-drill", resourceId: "item:lead",
      footprint: { minX: 0, minY: 1, maxX: 1, maxY: 2, size: 2, offset: 0 },
      effectiveOreCount: 2, effectiveOreTiles: [{ x: 0, y: 1 }, { x: 0, y: 2 }], outletTiles: [{ x: 2, y: 1 }],
      baseTicks: 600, hardness: 1, hardnessTicksPerHardness: 50, nativeMultiplier: 1, nativeDrillTicks: 650 }],
    recipeEvidence: [], fuelEvidence: null, coalFuel: null, powerProduction: null, generatorPower: null,
  };
  return { request: { bounds: scope, core: home, products }, result };
}

function admission(snapshot, candidate = leadLine()) {
  const { source, sectorId, snapshotRef } = snapshot;
  const now = { ...snapshotRef, sampledTick: 81 };
  now.snapshotId = snapshotId(now, sectorId);
  const items = candidate.placements.map((p, index) => ({
    index, blockName: p.blockId, ...p.position, rotation: p.rotation, banned: false,
    placeValidVanilla: true, placementValid: true, intraBlueprintOverlap: false, techUnlocked: true, failureCodes: [],
  }));
  return {
    schemaVersion: 1, source, snapshotRef: now, status: "CURRENT", reasonCodes: [], sampledTick: 81, sectorId,
    readOnly: true, modifiesWorld: false, queuedCount: 0, canPlace: true, checkedSnapshotId: snapshotRef.snapshotId,
    proofScope: "industrial_placement_ore_ports_cost_only", checkedLayout: structuredClone(candidate),
    preflight: { dryRun: true, modifiesWorld: false, ok: true, ignoreUnits: false, allValid: true,
      failureCodes: [], totalCost: { copper: 2 }, cost: { buildCostMultiplier: 1, infiniteResources: false,
        costCheckSkipped: null, materialsSufficient: true, totalCost: { copper: 2 }, missingItems: [],
        items: [{ item: "copper", required: 2, available: 70, deficit: 0, sufficient: true }] },
      team: snapshot.core.team, allPlacementsValid: true, materialsSufficient: true,
      costCheckSkipped: null, hasOverlap: false, itemCount: items.length, validPlacementCount: items.length,
      invalidPlacementCount: 0, items },
  };
}

function fake(read) {
  const calls = [];
  const client = new BridgePlanningClient({ async callWithEnvelope(method, params, timeoutMs) {
    calls.push({ method, params, timeoutMs });
    return read(method, params);
  } }, 1234);
  return { calls, client };
}

test("旧版仍只接受 4096 格、256 个设施和 1024 条边，超限不分批提交", async () => {
  const { request, result } = facts();
  const { client, calls } = fake(() => receipt(result));
  const snapshot = await client.getIndustrialSnapshot(request);
  await assert.rejects(client.getIndustrialSnapshot({ ...request, bounds: { x: 0, y: 0, width: 4097, height: 1 } }));
  for (const [key, size] of [["placements", 257], ["links", 1025]]) {
    const layout = leadLine();
    layout[key] = Array(size).fill(layout[key][0]);
    await assert.rejects(client.checkIndustrialPlacements(snapshot, layout));
  }
  assert.equal(calls.length, 1);
});

test("同一采样可离线 JSON 重放，正常推进一 tick 仍须原生逐项预检，禁止覆盖上下文", async () => {
  const { request, result } = facts();
  const { calls, client } = fake((method) => receipt(method.endsWith("_snapshot") ? result : admission(result)));
  const snapshot = await client.getIndustrialSnapshot(request);
  const copy = JSON.parse(JSON.stringify(snapshot));
  assert.deepEqual(replayIndustrialSnapshot(copy), snapshot);
  assert.equal(snapshot.drillSites[0].effectiveOreTiles.length, 2);
  assert.deepEqual(snapshot.recipeFacts, []);
  const checked = await client.checkIndustrialPlacements(copy, leadLine());
  assert.equal(checked.canPlace, true);
  assert.equal(checked.queuedCount, 0);
  assert.equal(checked.sampledTick, 81);
  assert.deepEqual(calls.map((r) => r.method), ["l2_planning.get_industrial_snapshot", "l2_planning.check_industrial_placements"]);
  assert.deepEqual(calls[1].params, { ...request, snapshotRef: result.snapshotRef, sectorId: null, ...leadLine() });
  assert.ok(calls.every((r) => r.timeoutMs === 1234));
  for (const extra of [{ ignoreUnits: true }, { snapshotRef: {} }, { team: "other" }, { bounds: {} }]) {
    await assert.rejects(() => client.checkIndustrialPlacements(snapshot, { ...leadLine(), ...extra }));
  }
  copy.core.inventory["item:copper"]++;
  assert.throws(() => replayIndustrialSnapshot(copy), includesCode("INVALID_INDUSTRIAL_SNAPSHOT"));
  await assert.rejects(() => client.checkIndustrialPlacements(copy, leadLine()), includesCode("INVALID_INDUSTRIAL_SNAPSHOT"));
  assert.equal(calls.length, 2);
});

test("区域、足迹、库存池、矿格或方向缺证不能产生可用快照", async () => {
  const mutations = [
    (s) => { s.status = "UNKNOWN"; }, (s) => { s.snapshotRef.snapshotId = "stale"; },
    (s) => { s.source.bridgeInstanceId = "changed"; }, (s) => { s.regionTruncated = true; },
    (s) => { s.bounds.clipped = true; }, (s) => { s.scan.truncated = true; }, (s) => { s.scan.scanComplete = false; },
    (s) => { s.tiles.pop(); }, (s) => { s.tiles[0] = s.tiles[1]; }, (s) => { s.tiles[10].building = null; },
    (s) => { s.core.x++; }, (s) => { s.core.poolMembers.push(42); }, (s) => { s.core.team = "other"; },
    (s) => { s.core.inventory["item:lead"] = 4000; }, (s) => { delete s.core.inventory["item:lead"]; },
    (s) => { delete s.core.inventory["item:graphite"]; }, (s) => { s.drillSites.pop(); },
    (s) => { s.core.receivePorts[0].rotation = 2; }, (s) => { s.core.receivePorts[0].y = 0; },
    (s) => { s.rules.buildCostMultiplier = 2; }, (s) => { s.rules.infiniteResources = true; },
    (s) => { s.drillSites[0].resourceId = "item:copper"; },
    (s) => { s.drillSites[0].effectiveOreTiles.pop(); },
    (s) => { s.drillSites[0].effectiveOreTiles.pop(); s.drillSites[0].effectiveOreCount--; },
    (s) => { s.drillSites[0].nativeDrillTicks = 100; },
    (s) => { s.tiles[8].staticObstacle = true; },
    (s) => { s.reservations.push({ owner: "team", x: 1, y: 1, blockId: "conveyor", rotation: 0, size: 1, breaking: false }); },
    (s) => { s.existingFlowE = { state: "known", value: 0, unit: "item/s" }; },
    (s) => { s.drillSites[0].effectiveOreTiles[0].x = 1; },
    (s) => { s.drillSites[0].outletTiles[0].x = 4; },
    (s) => { s.drillSites.push(s.drillSites[0]); }, (s) => { s.drillSites[0].baseTicks = Infinity; },
    (s) => { s.blockFacts.pop(); }, (s) => { s.queuedCount = 1; }, (s) => { s.modifiesWorld = true; },
  ];
  for (const mutate of mutations) {
    const { request, result } = facts();
    mutate(result);
    await assert.rejects(() => fake(() => receipt(result)).client.getIndustrialSnapshot(request),
      includesCode("INVALID_INDUSTRIAL_SNAPSHOT"), String(mutate));
  }
});

test("会话、区块、旧内容和预检回执拒绝漂移，失败不得转向任何写接口", async () => {
  const { request, result } = facts();
  const snapshot = await fake(() => receipt(result)).client.getIndustrialSnapshot(request);
  for (const [mutate, code] of [
    [(r) => { r.session.worldSessionId = "other"; }, "WORLD_SESSION_CHANGED"],
    [(r) => { r.session.sectorId = 4; }, "SECTOR_MISMATCH"],
    [(r) => { r.session.tick = 82; }, "SAMPLED_TICK_MISMATCH"],
    [(r) => { r.result.snapshotRef.contentDataDigest = "changed"; }, "STALE"],
    [(r) => { r.result.snapshotRef.mapFingerprint = "changed"; }, "STALE"],
    [(r) => { r.result.snapshotRef.rulesFingerprint = "changed"; }, "STALE"],
    [(r) => { r.result.checkedSnapshotId = "old"; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.checkedLayout = { ...leadLine(), links: [] }; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.preflight.failureCodes = ["BANNED_BLOCK"]; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.preflight.totalCost = { copper: 1 }; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.preflight.cost.items[0].available = 900; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.queuedCount = 1; }, "INVALID_INDUSTRIAL_SNAPSHOT"],
    [(r) => { r.result.preflight.materialsSufficient = false; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.preflight.items[1].rotation = 2; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.preflight.items[0].placeValidVanilla = false; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.preflight.items.pop(); }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.preflight.ignoreUnits = true; }, "INVALID_PREFLIGHT"],
    [(r) => { r.result.canPlace = false; r.result.reasonCodes = ["PORT_REJECTED"]; }, "PREFLIGHT_REJECTED"],
  ]) {
    const { client, calls } = fake(() => {
      const reply = receipt(admission(result));
      mutate(reply);
      return reply;
    });
    await assert.rejects(() => client.checkIndustrialPlacements(snapshot, leadLine()), includesCode(code), String(mutate));
    assert.equal(calls.length, code === "SAMPLED_TICK_MISMATCH" ? 3 : 1);
    assert.ok(calls.every((r) => r.method === "l2_planning.check_industrial_placements"));
  }
});

function demand(snapshot) {
  const { snapshotRef, buildCostMultiplier, recipeFacts, coalFuel, generatorPower } = snapshot;
  return computeIndustrialDemand({
    schemaVersion: 1, requestId: "replay", snapshotRef, buildCostMultiplier, recipeFacts, coalFuel, generatorPower,
    targets: snapshot.products.map((resourceId) => ({
      id: resourceId, resourceId, coreFacilityId: snapshot.core.facilityId, allowedDrillBlockIds: ["mechanical-drill"],
      targetRate: { numerator: 1, denominator: 1, unit: "item/s" },
    })),
    operatingCondition: { id: "dry", miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E", continuousCoreAcceptance: true },
    materialBudgets: [], maxAdditionalFootprintTiles: { kind: "unbounded" },
    rankingProfile: { profileId: "meet_target_balanced_v2", profileVersion: "2" },
  });
}

// 使用不同于原版的显示值与额定值，确保适配器不会碰巧借用正确数字。
function silicon() {
  const { request, result } = facts(["item:silicon"]);
  const id = result.snapshotRef.snapshotId;
  const coal = { resourceId: "item:coal", type: "item", value: 1, unit: "item", basis: "perCraft",
    role: "recipe_input", optional: false };
  const fuel = { ...coal, resourceId: null, value: null, role: "fuel_or_ammo", basis: "perFuelCycle" };
  const power = { ...coal, resourceId: "power:electricity", type: "power", unit: "power/second", basis: "perSecond", value: 30 };
  const responses = {};
  for (const blockId of ["silicon-smelter", "combustion-generator"]) {
    const generator = blockId === "combustion-generator";
    const output = generator ? { ...power, value: 999 } : { ...coal, resourceId: "item:silicon" };
    const producer = {
      id: "block:" + blockId + (generator ? "/generate-power" : "/craft"), producer: blockId,
      producerClass: "", status: generator ? "conditional" : "verified", conditions: generator ? ["需煤"] : [],
      metadata: { block: blockId, planetScope: "serpulo", ...(generator
        ? { source: "consumeGenerator", itemDurationTicks: "120.0" } : { source: "recipe", craftTimeTicks: "40" }) },
      craftTime: generator ? null : { value: 40, unit: "ticks", basis: "perCraft" },
      craftTimeSeconds: generator ? null : 40 / 60,
      inputs: generator ? [fuel, { ...fuel }] : [coal, { ...coal, resourceId: "item:sand", value: 2 }, power],
      outputs: [{ ...output, role: null, outputMode: "co_product" }],
      buildCost: [{ ...coal, resourceId: "item:copper", role: "build_cost", basis: "perStructure" }],
    };
    result.recipeEvidence.push({ blockId, producer, timeScale: 1, evidenceRef: id + "#recipe/" + blockId });
    responses[output.resourceId] = receipt({ capabilities: { provider: "vanilla-v8", source: "vanilla-v8" },
      resource: { id: output.resourceId }, planetScope: "serpulo", producers: [structuredClone(producer)] });
  }
  result.fuelEvidence = { consumed: 1, itemDurationTicks: 120, durationMultiplier: 1, efficiencyMultiplier: 1,
    checks: [
      { consumer: "ConsumeItemFlammable", filterItem: true, matchesCoal: true, consumed: 1 },
      { consumer: "ConsumeItemExplode", filterItem: false, matchesCoal: false, consumed: 0 },
    ] };
  const recipeId = "block:combustion-generator/generate-power";
  result.coalFuel = { recipeId, unit: "item", value: 1, basis: "perFuelCycle", resourceId: "item:coal",
    conditionsVerified: true, evidenceRef: id + "#fuelEvidence" };
  result.powerProduction = 1.25;
  result.generatorPower = { recipeId, source: "PowerGenerator.powerProduction", unit: "power/tick", value: 1.25,
    snapshotId: id, evidenceRef: id + "#powerProduction" };
  const { client, calls } = fake((method, params) => method === "get_production_chain" ? responses[params.name] : receipt(result));
  return { request, result, responses, calls, client, read: () => client.getIndustrialSnapshot(request) };
}

test("动态检查逐项核对，额定值取 power/tick，煤和功率独立缺证均保留未知", async () => {
  const sample = silicon();
  const snapshot = await sample.read();
  assert.deepEqual(sample.calls.map((c) => c.method), ["get_production_chain", "get_production_chain",
    "l2_planning.get_industrial_snapshot"]);
  assert.deepEqual(sample.calls.slice(0, 2).map((c) => c.params), ["item:silicon", "power:electricity"]
    .map((name) => ({ name, planet: "serpulo", maxDepth: 0 })));
  const computed = demand(replayIndustrialSnapshot(JSON.parse(JSON.stringify(snapshot))));
  assert.equal(computed.status, "ok");
  assert.deepEqual(computed.facilities.filter((f) => f.blockId === "combustion-generator")
    .map((f) => f.nominalPowerOutput.value), [75, 75]);
  assert.deepEqual(computed.sourceDemands.filter((r) => r.consumerId.startsWith("generator-"))
    .map((r) => r.requiredRate.value), [0.5, 0.5]);
  for (const [key, evidence] of [["coalFuel", "fuelEvidence"], ["generatorPower", "powerProduction"]]) {
    const missing = silicon();
    missing.result[key] = missing.result[evidence] = null;
    const partial = await missing.read();
    const value = demand(partial);
    assert.equal(value.status, "unknown");
    assert.equal(value[key], null);
    assert.ok(value[key === "coalFuel" ? "generatorPower" : "coalFuel"]);
    await assert.rejects(() => missing.client.checkIndustrialPlacements(partial, leadLine()), includesCode("PREFLIGHT_REJECTED"));
    assert.equal(missing.calls.length, 3);
  }
});

test("拒绝相同外形的伪煤证据、错周期、错来源、旧缓存、跨会话及显示值冒充", async () => {
  for (const mutate of [
    (s) => { s.fuelEvidence.checks[1].filterItem = true; },
    (s) => { s.fuelEvidence.checks[1].matchesCoal = true; },
    (s) => { s.fuelEvidence.checks[1].consumed = 1; },
    (s) => { s.fuelEvidence.checks.pop(); },
    (s) => { s.fuelEvidence.durationMultiplier = 2; },
    (s) => { s.fuelEvidence.itemDurationTicks = 1; },
    (s) => { s.coalFuel.value = 2; }, (s) => { s.generatorPower.value = 999; },
    (s) => { s.generatorPower.unit = "power/s"; }, (s) => { s.generatorPower.snapshotId = "other"; },
    (s) => { s.recipeEvidence[0].timeScale = 2; }, (s) => { s.recipeEvidence[0].evidenceRef = "other"; },
    (s) => { s.recipeEvidence[0].producer.inputs[0].value = 3; },
    (s) => { s.blockFacts.find((b) => b.blockId === "silicon-smelter").baseCost["item:copper"] = 5; },
    (s) => { s.blockFacts.find((b) => b.blockId === "silicon-smelter").receivePorts[0].resourceIds.pop(); },
  ]) {
    const sample = silicon();
    mutate(sample.result);
    await assert.rejects(sample.read, includesCode("INVALID_INDUSTRIAL_SNAPSHOT"), String(mutate));
  }
  const switched = silicon();
  switched.responses["item:silicon"].session.worldSessionId = "old";
  await assert.rejects(switched.read, includesCode("WORLD_SESSION_CHANGED"));
  const mixed = silicon();
  mixed.responses["power:electricity"].result.capabilities.source = "tmi-3.3";
  await assert.rejects(mixed.read, { code: "MIXED_SOURCE" });
});

// 可选的跨语言回放只读取显式管道，不搜索本机实例、依赖目录或存档。
if (process.argv.includes("--native")) {
  test("官方 JAR 内存采样经真实知识回包、需求计算和预检回执往返", async () => {
    const data = JSON.parse(readFileSync(0, "utf8").trim());
    const replies = [...data.replies, data.lead, data.preflight, data.replies[1], data.replies[2],
      data.silicon, data.siliconPreflight];
    const { client } = fake((method, params) => {
      const reply = replies.shift();
      assert.equal(reply.ok, true);
      if (method === "get_production_chain") assert.equal(reply.result.resource.id, params.name);
      return reply;
    });
    const snapshot = replayIndustrialSnapshot(JSON.parse(JSON.stringify(await client.getIndustrialSnapshot(data.request))));
    assert.equal(demand(snapshot).status, "ok");
    assert.equal(snapshot.fuelEvidence.checks.length, 2);
    const lead = await client.getIndustrialSnapshot({ ...data.request, products: ["item:lead"] });
    const checked = await client.checkIndustrialPlacements(lead, data.layout);
    assert.equal(checked.canPlace, true);
    assert.deepEqual(checked.preflight.totalCost, { copper: 19 });
    assert.equal(checked.queuedCount, 0);
    const silicon = await client.getIndustrialSnapshot(data.siliconRequest);
    assert.equal(silicon.scan.scannedCount, 4);
    assert.deepEqual(demand(silicon).facilities.filter((f) => f.blockId === "combustion-generator")
      .map((f) => f.nominalPowerOutput.value), [60, 60]);
    const complete = await client.checkIndustrialPlacements(silicon, data.siliconLayout);
    assert.equal(complete.queuedCount, 0);
    assert.deepEqual(complete.checkedLayout, data.siliconLayout);
    assert.equal(replies.length, 0);
    // 相同硅线用一份 V2 冻结提供 CMP 所需煤耗、原生配方和额定功率，不能另查知识缓存。
    const mining = data.mining;
    const batch = fake((method) => {
      if (method === "l2_planning.freeze_mining_snapshot") return mining.frozen;
      if (method === "l2_planning.get_mining_snapshot_page") return mining.pages[0];
      assert.equal(method, "l2_planning.check_mining_placements");
      return mining.checked;
    });
    const frozen = await batch.client.getMiningSnapshot(mining.request);
    assert.notEqual(frozen.snapshotRef.snapshotId, silicon.snapshotRef.snapshotId);
    assert.deepEqual(demand(frozen).facilities, demand(silicon).facilities.map((f) => ({
      ...f, evidenceRef: frozen.snapshotRef.snapshotId + "#recipe/" + f.blockId,
    })));
    const proof = await batch.client.checkMiningPlacements(frozen, data.siliconLayout);
    assert.deepEqual(proof.preflight.totalCost, complete.preflight.totalCost);
    assert.deepEqual(proof.outlets.filter((o) => o.sourceId.startsWith("fuel")).map((o) => o.terminalId),
      ["generator0", "generator1"]);
    assert.equal(batch.calls.length, 3);
  });
}

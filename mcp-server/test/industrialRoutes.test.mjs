import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { BridgePlanningClient } from "../dist/planning/bridgePlanningClient.js";
import { assessIndustrialSupply, computeIndustrialDemand } from "../dist/planning/industrialDemand.js";
import { IndustrialPowerEvidenceSchema } from "../dist/planning/industrialPower.js";
import { checkIndustrialRouteSet, evaluateIndustrialRoute, planIndustrialRoutes } from "../dist/planning/industrialRoutes.js";
import { RankingResultSchema } from "../dist/planning/contracts.js";
import { distributeStaticBudget, STRATEGY_REGISTRATION_ORDER } from "../dist/planning/solver.js";

test("工业固定对照保留桥阵零行，余数只轮到注册顺序中的五种可用策略", () => {
  const strategies = [...STRATEGY_REGISTRATION_ORDER].reverse();
  assert.deepEqual(distributeStaticBudget(13, strategies, "industrial"), {
    independent_astar: 3, comb_layout: 3, bridge_lattice: 0, shared_trunk_dijkstra: 3,
    partitioned_outlets: 2, joint_beam_search: 2,
  });
  assert.deepEqual(Object.values(distributeStaticBudget(3, strategies, "industrial")), [1, 1, 0, 1, 0, 0]);
  assert.deepEqual(Object.values(distributeStaticBudget(13, strategies)), [3, 2, 2, 2, 2, 2]);
});

const point = (x, y) => ({ x, y });
const placement = (facilityId, blockId, x, y, rotation = 0) => ({ facilityId, blockId, position: point(x, y), rotation });
const port = (x, y, rotation, ...resourceIds) => ({ x, y, rotation, resourceIds });
const coal = "item:coal", sand = "item:sand", copper = "item:copper", lead = "item:lead";
const mechanical = "mechanical-drill", pneumatic = "pneumatic-drill";
const press = "graphite-press", smelter = "silicon-smelter", generator = "combustion-generator";
const blocks = [mechanical, pneumatic, "conveyor", "junction", press, smelter, generator, "power-node"];
const products = [copper, lead, "item:graphite", "item:silicon"];
const bounded = (value) => ({ kind: "bounded", value });
const cargo = (resourceId, value = 1) => ({
  resourceId, type: "item", value, unit: "item", basis: "perCraft", role: "recipe_input", optional: false,
});

function recipe(blockId) {
  const fuel = blockId === generator;
  const ticks = blockId === press ? 90 : 40;
  const power = { ...cargo("power:electricity", 30), type: "power", unit: "power/s", basis: "perSecond" };
  const output = fuel ? power : cargo(blockId === press ? "item:graphite" : "item:silicon");
  return {
    id: "block:" + blockId + (fuel ? "/generate-power" : "/craft"), producer: blockId, producerClass: "",
    conditions: fuel ? ["需煤"] : [], status: fuel ? "conditional" : "verified",
    metadata: { block: blockId, planetScope: "serpulo", ...(fuel
      ? { source: "consumeGenerator", itemDurationTicks: "120" } : { source: "recipe", craftTimeTicks: String(ticks) }) },
    craftTime: fuel ? null : { value: ticks, unit: "ticks", basis: "perCraft" },
    craftTimeSeconds: fuel ? null : ticks / 60,
    inputs: fuel ? [{ ...cargo(null, null), role: "fuel_or_ammo", basis: "perFuelCycle" }]
      : blockId === press ? [cargo(coal, 2)] : [cargo(coal), cargo(sand, 2), power],
    outputs: [{ ...output, role: null, outputMode: "co_product" }],
    buildCost: [{ ...cargo(copper, 3), role: "build_cost", basis: "perStructure" }],
  };
}

function footprint(x, y, size) {
  const offset = -Math.floor((size - 1) / 2);
  return { minX: x + offset, minY: y + offset, maxX: x + offset + size - 1, maxY: y + offset + size - 1, size, offset };
}

function addBuilding(s, block, x, y, size, extra = {}) {
  const b = { block, x, y, size, rotation: 0, team: "sharded", ...extra };
  const f = footprint(x, y, size);
  s.buildings.push({ ...b, id: 10 + s.buildings.length, footprint: f, core: false, enabled: true,
    protectedExisting: true, hasPower: false, insulated: false, timeScale: 1, ...extra });
  for (const tile of s.tiles) {
    if (tile.x >= f.minX && tile.x <= f.maxX && tile.y >= f.minY && tile.y <= f.maxY) {
      tile.building = b;
      tile.terrainBlock = block;
    }
  }
}

// 通过正式的只读适配器取得可重放快照。钻位和接收格只列原生允许的子集。
function world(items = [copper]) {
  const source = { bridgeInstanceId: "offline", worldSessionId: "map" };
  const snapshotRef = { schemaVersion: 1, status: "CURRENT", reasonCodes: [], source: { kind: "bridge", ...source },
    sampledTick: 80, gameVersion: "160.9", rulesFingerprint: "rules", mapFingerprint: "terrain", contentDataDigest: "content" };
  const id = snapshotRef.snapshotId = createHash("sha256").update(
    ["industrial-v1", "offline", "map", "null", 80, "160.9", "rules", "content", "terrain"].join("|")).digest("hex");
  const requested = { x: 0, y: 0, width: 19, height: 15 };
  const bounds = { ...requested, requested, clipped: false, maxTiles: 4096 };
  const unknown = (reasonCode) => ({ state: "unknown", value: null, unit: "item/s", reasonCode });
  const s = {
    ...snapshotRef, snapshotRef, source, sectorId: null, readOnly: true, modifiesWorld: false, queuedCount: 0,
    worldWidth: 19, worldHeight: 15, bounds, products: items, regionScannedCount: 285, regionTruncated: false,
    existingFlowE: unknown("EXTERNAL_CAPACITY_UNKNOWN"), sharedCapacity: unknown("UNSUPPORTED_FLOW_TOPOLOGY"),
    coreReceiveCapacity: unknown("CORE_RECEIVE_UNKNOWN"),
    scan: { seed: null, status: "NOT_REQUESTED", bounds, maxTiles: 2048, truncated: false, scanComplete: true,
      coverageRatio: null, reasonCodes: [], oreName: null, oreHardness: null, oreTiles: [], scannedCount: 0 },
    tiles: Array.from({ length: 285 }, (_, n) => ({ x: n % 19, y: Math.floor(n / 19), terrainBlock: "air",
      floor: "stone", overlay: "air", building: null, staticObstacle: false, solid: false, deepFloor: false,
      oreName: null, oreHardness: null })),
    buildCostMultiplier: 1, rules: { team: "sharded", teamId: 1, env: 1, infiniteResources: false, buildCostMultiplier: 1,
      coreIncinerates: false, buildSpeed: 1, blockWhitelist: false, enemyCoreBuildRadius: 400, polygonCoreProtection: false,
      placeRangeCheck: false, borderDarkness: true, waves: false, derelictRepair: false, allowEnvironmentDeconstruct: false,
      instantBuild: false, fog: false, staticFog: false, limitMapArea: false, limitX: 0, limitY: 0, limitWidth: 19, limitHeight: 15 },
    core: { x: 16, y: 7, id: 10, team: "sharded", blockId: "core-shard", facilityId: "core", footprint: footprint(16, 7, 3),
      storageCapacity: 4000, inventoryItemCount: 4, inventory: { [copper]: 800, [lead]: 800, "item:graphite": 0, "item:silicon": 0 },
      poolMembers: [10], receivePorts: [port(14, 6, 0, ...items), port(14, 8, 0, ...items)] },
    buildings: [], reservations: [], drillSites: [], drillSiteCount: 0,
    blockFacts: blocks.map((blockId) => ({
      blockId, allowed: true, size: [mechanical, pneumatic, press, smelter].includes(blockId) ? 2 : 1,
      limit: 0, built: 0, reservedForLimit: 0, hasPower: false, connectedPower: true, insulated: false,
      itemCapacity: 10, baseCost: { [copper]: [press, smelter, generator].includes(blockId) ? 3 : blockId === pneumatic ? 5 : 1 },
      ...(blockId === "conveyor" && { speed: 0.035 }), ...(blockId === "junction" && { speed: 26, capacity: 6 }),
      ...(blockId === "power-node" && { laserRange: 6, maxNodes: 10 }),
      ...([press, smelter, generator].includes(blockId) && { timeScale: 1,
        receivePorts: blockId === smelter ? [port(-1, 0, 0, coal), port(1, -1, 1, sand)] : [port(-1, 0, 0, coal)] }),
    })),
    recipeEvidence: [], fuelEvidence: null, coalFuel: null, generatorPower: null, powerProduction: null,
  };
  addBuilding(s, "core-shard", 16, 7, 3, { core: true });
  const plants = [...(items.includes("item:graphite") ? [press] : []), ...(items.includes("item:silicon") ? [smelter, generator] : [])];
  s.recipeEvidence = plants.map((blockId) => ({ blockId, producer: recipe(blockId), timeScale: 1, evidenceRef: id + "#recipe/" + blockId }));
  if (plants.includes(generator)) {
    const recipeId = "block:combustion-generator/generate-power";
    s.fuelEvidence = { consumed: 1, itemDurationTicks: 120, durationMultiplier: 1, efficiencyMultiplier: 1,
      checks: [{ consumer: "ConsumeItemFlammable", filterItem: true, matchesCoal: true, consumed: 1 }] };
    s.coalFuel = { recipeId, resourceId: coal, value: 1, unit: "item", basis: "perFuelCycle",
      conditionsVerified: true, evidenceRef: id + "#fuelEvidence" };
    s.powerProduction = 1;
    s.generatorPower = { recipeId, snapshotId: id, value: 1, unit: "power/tick",
      source: "PowerGenerator.powerProduction", evidenceRef: id + "#powerProduction" };
  }
  return s;
}

function addSite(s, resourceId, x, y, drillBlockId = mechanical, rate = 1, outletTiles = [point(x + 2, y)]) {
  const effectiveOreTiles = [point(x, y), point(x + 1, y)];
  for (const p of effectiveOreTiles) Object.assign(s.tiles[p.y * 19 + p.x], { oreName: resourceId.slice(5), oreHardness: 1 });
  const ticks = 120 / rate;
  s.drillSites.push({ x, y, drillBlockId, resourceId, footprint: footprint(x, y, 2), effectiveOreTiles,
    effectiveOreCount: 2, outletTiles, baseTicks: ticks - 5, nativeMultiplier: 1, hardness: 1,
    hardnessTicksPerHardness: 5, nativeDrillTicks: ticks });
  s.drillSiteCount++;
}

async function context(s, edit = () => {}) {
  const client = new BridgePlanningClient({ async callWithEnvelope(method, params) {
    let result = s;
    if (method === "get_production_chain") {
      const { producer } = s.recipeEvidence.find((r) => r.producer.outputs[0].resourceId === params.name);
      result = { capabilities: { source: "vanilla-v8", provider: "vanilla-v8" },
        resource: { id: params.name }, planetScope: "serpulo", producers: [producer] };
    } else assert.equal(method, "l2_planning.get_industrial_snapshot");
    return { result, session: { worldSessionId: "map", sectorId: null, tick: 80, timestamp: "offline" } };
  } });
  const snapshot = await client.getIndustrialSnapshot({ bounds: s.bounds.requested, core: point(16, 7), products: s.products });
  const { snapshotRef, buildCostMultiplier, recipeFacts, coalFuel, generatorPower } = snapshot;
  const request = {
    schemaVersion: 1, requestId: "ore", snapshotRef, buildCostMultiplier, recipeFacts, coalFuel, generatorPower,
    targets: s.products.map((resourceId) => ({
      id: resourceId, resourceId, coreFacilityId: "core", allowedDrillBlockIds: [mechanical, pneumatic],
      targetRate: { numerator: 1, denominator: 1, unit: "item/s",
        ...(resourceId === "item:graphite" && { numerator: 16, denominator: 30 }),
        ...(resourceId === "item:silicon" && { numerator: 36, denominator: 30 }) },
    })),
    operatingCondition: { id: "dry", miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E", continuousCoreAcceptance: true },
    materialBudgets: [copper, lead].map((materialId) => ({ materialId, limit: bounded(200) })),
    maxAdditionalFootprintTiles: bounded(200), rankingProfile: { profileId: "meet_target_balanced_v2", profileVersion: "2" },
  };
  edit(request);
  return { snapshot, demand: computeIndustrialDemand(request),
    capacity: { snapshotId: snapshotRef.snapshotId, profiles: [
      { block: "conveyor", basis: "conveyor-displayedSpeed", itemsPerSec: 4, evidenceRef: "analysis/step/0" },
      { block: "junction", basis: "junction-displayedSpeed", itemsPerSec: 6, independentAxes: true, evidenceRef: "analysis/step/1" },
    ] } };
}

test("同份 BRG 回包经正式需求展开保留四项原料用途、双机煤耗及机械和气动混矿归属", async () => {
  const s = world(products);
  addSite(s, lead, 2, 6, pneumatic);
  Object.assign(s.tiles[7 * 19 + 2], { oreName: "copper", oreHardness: 1 });
  const ctx = await context(s);
  const { snapshot, demand } = ctx;
  assert.equal(snapshot.drillSites[0].effectiveOreCount, 2);
  assert.equal(demand.sourceDemands.length, 7);
  assert.deepEqual(demand.sourceDemands.filter((d) => d.consumerId.startsWith("generator")).map((d) => d.requiredRate.value), [0.5, 0.5]);
  const c = planIndustrialRoutes({ ...ctx, demandId: "lead-core" }).bestCandidate;
  assert.equal(c.drills[0].resourceId, lead);
  assert.deepEqual(c.drills[0].effectiveOreTiles, [point(2, 6), point(3, 6)]);
  assert.equal(planIndustrialRoutes({ ...ctx, demandId: "copper-core" }).meetsDemand, false);
});

const link = (fromFacilityId, toFacilityId, resourceId = copper) => ({ fromFacilityId, toFacilityId, resourceId });

function straight(resourceId = copper, receiver = null, y = 6, x = 9, end = 14) {
  const d = { ...placement("source", mechanical, x, y), resourceId };
  const placements = [d];
  const links = [];
  for (let i = x + 2; i <= end; i++) {
    const belt = placement("b" + i, "conveyor", i, y);
    links.push(link(placements.at(-1).facilityId, belt.facilityId, resourceId));
    placements.push(belt);
  }
  links.push(link(placements.at(-1).facilityId, receiver?.facilityId ?? "core", resourceId));
  if (receiver) placements.push(receiver);
  return { placements, links };
}

function rejectsRoute(result, code) {
  assert.equal(result.status, "invalid");
  assert.equal(result.candidate, null);
  assert.ok(result.issues.some((i) => i.code === code), JSON.stringify(result.issues));
}

test("从真实核心外邻格收铜，按最终实体计算材料、面积、干采和旧 J，查出单钻断线及错误方向", async () => {
  const s = world();
  addSite(s, copper, 9, 6);
  addSite(s, copper, 9, 9);
  const input = { ...await context(s), demandId: "copper-core" };
  const result = evaluateIndustrialRoute(input, straight());
  assert.equal(result.status, "valid");
  const c = result.candidate;
  assert.equal(c.destination.kind, "core");
  assert.equal(c.paths[0].receiverId, "core");
  assert.deepEqual(c.paths[0].outlet, point(11, 6));
  assert.deepEqual(c.paths[0].receiveTile, point(14, 6));
  assert.equal(c.deliveredRate.value, 1);
  assert.equal(c.targetStatus, "met");
  assert.equal(c.additionalFootprintTiles, 8);
  assert.deepEqual(c.newConstruction, [{ materialId: copper, amount: 5, unit: "item" }]);
  const ranking = RankingResultSchema.parse(c.ranking);
  assert.ok(Math.abs(ranking.score - (0.6 * (0.85 * 5 / 200) ** 2 + 0.3 * (8 / 200) ** 2)) < 1e-12);
  for (const [code, mutate] of [
    ["DRILL_DISCONNECTED", (r) => r.placements.push({ ...placement("orphan", mechanical, 9, 9), resourceId: copper })],
    ["DRILL_DISCONNECTED", (r) => r.links.shift()],
    ["BELT_DIRECTION_MISMATCH", (r) => { r.placements[2].rotation = 2; }],
    ["BELT_DIRECTION_MISMATCH", (r) => { r.placements.at(-1).rotation = 1; }],
    ["BELT_MATERIAL_MISMATCH", (r) => { r.links[1].resourceId = lead; }],
    ["SPATIAL_CONFLICT", (r) => { r.placements[1].position = point(10, 6); }],
    ["SPATIAL_CONFLICT", (r) => { r.placements[2].position = point(11, 6); }],
    ["ORE_MISMATCH", (r) => { r.placements[0].resourceId = lead; }],
    ["PORT_REJECTED", (r) => { r.links.at(-1).toFacilityId = "fake-core"; }],
    ["DUPLICATE_LINK", (r) => r.links.push(r.links[0])],
    ["TRANSPORT_NOT_ALLOWED", (r) => { r.placements[1].blockId = "bridge-conveyor"; }],
    ["TRANSPORT_NOT_ALLOWED", (r) => { r.placements[1].blockId = "titanium-conveyor"; }],
    ["REUSED_PLACEMENT_MISMATCH", (r) => { r.placements[1].reusedExisting = true; }],
  ]) {
    const r = straight();
    mutate(r);
    rejectsRoute(evaluateIndustrialRoute(input, r), code);
  }
});

test("工厂按相对接收格平移，已有压机只用绝对接收格，假核心、错口、非原生出口均拒绝", async () => {
  const s = world(["item:graphite"]);
  addSite(s, coal, 6, 6, mechanical, 2);
  const receiver = placement("press", press, 12, 6);
  const input = { ...await context(s), demandId: "press-coal", receiver };
  const r = straight(coal, receiver, 6, 6, 11);
  const { candidate } = evaluateIndustrialRoute(input, r);
  assert.equal(candidate.destination.kind, "plant");
  assert.equal(candidate.destination.blockId, press);
  assert.equal(candidate.paths[0].receiverId, "press");
  assert.deepEqual(candidate.paths[0].receiveTile, point(11, 6));
  assert.equal(candidate.targetRate.value, 4 / 3);
  assert.equal(candidate.deliveredRate.value, 4 / 3);
  assert.equal(candidate.drills[0].demandId, "press-coal");
  const fake = structuredClone(r);
  fake.links.at(-1).toFacilityId = "core";
  rejectsRoute(evaluateIndustrialRoute(input, fake), "PORT_REJECTED");
  const wrong = structuredClone(r);
  wrong.placements.at(-1).position.y--;
  rejectsRoute(evaluateIndustrialRoute(input, wrong), "RECEIVER_MISMATCH");
  const wrongPort = { ...receiver, position: point(12, 5) };
  rejectsRoute(evaluateIndustrialRoute({ ...input, receiver: wrongPort }, straight(coal, wrongPort, 6, 6, 11)), "PORT_REJECTED");
  const blocked = world(["item:graphite"]);
  addSite(blocked, coal, 6, 6, mechanical, 2, [point(8, 7)]);
  rejectsRoute(evaluateIndustrialRoute({ ...input, ...await context(blocked) }, r), "DRILL_OUTLET_MISMATCH");
  addBuilding(s, press, 12, 6, 2, { receivePorts: [port(11, 7, 0, coal)] });
  const old = { ...receiver, reusedExisting: true };
  const reused = { ...input, ...await context(s), receiver: old };
  rejectsRoute(evaluateIndustrialRoute(reused, straight(coal, old, 6, 6, 11)), "PORT_REJECTED");
});

test("两钻共用一段只扣一次容量，限流后按支路回分，未知 K、未知 E、无连续收料均不算达标", async () => {
  const s = world();
  addSite(s, copper, 9, 6, mechanical, 3);
  addSite(s, copper, 12, 9, pneumatic, 3, [point(12, 8)]);
  const input = { ...await context(s, (r) => { r.targets[0].targetRate.numerator = 5; }), demandId: "copper-core" };
  const r = straight();
  r.placements.push({ ...placement("other", pneumatic, 12, 9), resourceId: copper },
    placement("drop", "conveyor", 12, 8, 3), placement("turn", "conveyor", 12, 7, 3));
  r.links.push(link("other", "drop"), link("drop", "turn"), link("turn", "b12"));
  const c = evaluateIndustrialRoute(input, r).candidate;
  assert.deepEqual([c.supplyRate.value, c.deliveredRate.value, c.gapRate.value, c.targetStatus], [6, 4, 1, "unmet"]);
  assert.deepEqual(c.paths.map((p) => p.assignedRate.value), [2, 2]);
  assert.equal(c.capacityResources.length, 6);
  assert.equal(c.capacityResources.find((b) => b.key.position.x === 12 && b.key.position.y === 6).intentDemandRate.value, 6);
  assert.equal(c.ranking.score, 2.2);
  const selected = checkIndustrialRouteSet(input, [c.fragment]);
  assert.equal(selected.status, "valid");
  assert.equal(selected.allSelectedMet, false);
  const axis = structuredClone(r);
  axis.placements[2].blockId = "junction";
  rejectsRoute(evaluateIndustrialRoute(input, axis), "JUNCTION_AXIS_MISMATCH");
  const missing = evaluateIndustrialRoute({ ...input, capacity: undefined }, r);
  assert.equal(missing.status, "unknown");
  assert.deepEqual([missing.candidate.deliveredRate.value, missing.candidate.targetStatus, missing.candidate.ranking.score],
    [null, "unknown", null]);
  const uncertain = await context(s, (v) => { v.operatingCondition.continuousCoreAcceptance = false; });
  assert.equal(evaluateIndustrialRoute({ ...uncertain, demandId: input.demandId }, r).status, "unknown");
  addBuilding(s, "conveyor", 13, 6, 1, { cargo: [], minItemPosition: 1 });
  const reused = { ...input, ...await context(s) };
  r.placements[3].reusedExisting = true;
  assert.equal(evaluateIndustrialRoute(reused, r).status, "unknown");
  reused.capacity.protectedLoads = [{ position: point(13, 6), rotation: 0, resourceId: copper, demandId: "copper-core",
    reservedRate: 3.5, unit: "item/s", nonDisplacing: true, evidenceRef: "existing/supply-bound" }];
  const limited = evaluateIndustrialRoute(reused, r).candidate;
  assert.equal(limited.deliveredRate.value, 0.5);
  assert.equal(limited.additionalFootprintTiles, 13);
  assert.equal(limited.capacityResources.find((b) => b.reusedExistingSegment).externalReservedRate.value, 3.5);
});

test("硬材料和占地不足、已有方块或队列占格不可借用，缺评分参考保留单路达标", async () => {
  const s = world();
  addSite(s, copper, 9, 6);
  const evaluate = async (change) => evaluateIndustrialRoute({ ...await context(s, change), demandId: "copper-core" }, straight());
  rejectsRoute(await evaluate((r) => { r.materialBudgets[0].limit = bounded(0); }), "MATERIAL_BUDGET_EXCEEDED");
  rejectsRoute(await evaluate((r) => { r.maxAdditionalFootprintTiles = bounded(7); }), "SPATIAL_CONFLICT");
  const free = await evaluate((r) => { r.materialBudgets = []; });
  assert.equal(free.candidate.targetStatus, "met");
  assert.deepEqual([free.candidate.ranking.status, free.candidate.ranking.score], ["unscored", null]);
  s.reservations.push({ owner: "team", blockId: "conveyor", x: 13, y: 6, size: 1, rotation: 1, breaking: false });
  rejectsRoute(await evaluate(), "SPATIAL_CONFLICT");
  s.reservations = [];
  addBuilding(s, "titanium-conveyor", 13, 6, 1);
  const bad = straight();
  bad.placements[3].reusedExisting = true;
  rejectsRoute(evaluateIndustrialRoute({ ...await context(s), demandId: "copper-core" }, bad), "REUSED_PLACEMENT_MISMATCH");
});

test("一份 BRG 快照上的五种策略逐一接通七种用途，保留桥阵排除行，规划零预检、零写入", async () => {
  const s = world(products);
  addSite(s, copper, 9, 6);
  addSite(s, lead, 9, 8, pneumatic);
  addSite(s, coal, 1, 2, mechanical, 2);
  addSite(s, coal, 1, 10, pneumatic, 1.5);
  addSite(s, sand, 10, 3, pneumatic, 3, [point(10, 5)]);
  const ctx = await context(s);
  const before = JSON.stringify(ctx);
  const furnace = placement("smelter", smelter, 9, 10);
  for (const [demandId, receiver, tile] of [
    ["copper-core", undefined, point(14, 6)], ["lead-core", undefined, point(14, 8)],
    ["press-coal", placement("press", press, 9, 2), point(8, 2)],
    ["smelter-coal", furnace, point(8, 10)], ["smelter-sand", furnace, point(10, 9)],
    ["generator-1-coal", placement("generator-1", generator, 9, 4), point(8, 4)],
    ["generator-2-coal", placement("generator-2", generator, 9, 12), point(8, 12)],
  ]) {
    const input = { ...ctx, demandId, receiver };
    const result = planIndustrialRoutes(input, { budget: 123 });
    assert.equal(result.snapshotId, ctx.snapshot.snapshotRef.snapshotId);
    assert.equal(result.mode, "fair_benchmark");
    assert.equal(result.scope, "mining_routes_only");
    assert.equal(result.meetsDemand, true, demandId);
    assert.deepEqual(result.strategyStats.map((v) => v.strategy), STRATEGY_REGISTRATION_ORDER);
    assert.deepEqual(result.strategyStats.map((v) => v.allocatedBudget), [25, 25, 0, 25, 24, 24]);
    for (const stats of result.strategyStats) {
      assert.equal(stats.usage.preflightCalls, 0);
      if (stats.strategy === "bridge_lattice") {
        assert.equal(stats.status, "RULE_EXCLUDED");
        assert.ok(stats.reasonCodes.includes("TRANSPORT_NOT_ALLOWED"));
        assert.ok(Object.values(stats.usage).every((n) => n === 0));
      } else {
        assert.ok(stats.metCount > 0, demandId + JSON.stringify(stats));
        assert.ok(stats.usage.routeQueries > 0 && stats.usage.graphNodeExpansions > 0);
        assert.ok(stats.strategy !== "joint_beam_search" || stats.usage.beamStatesExpanded > 0);
      }
    }
    const c = result.bestCandidate;
    assert.deepEqual(c.paths[0].receiveTile, tile);
    assert.equal(c.drills[0].demandId, demandId);
    assert.equal(c.fragment.layout.placements.some((p) => p.blockId.startsWith("core-")), false);
    if (demandId.endsWith("-coal")) assert.deepEqual(c.coalRoute.beltTiles.at(-1), tile);
    for (const candidate of result.alternatives) {
      assert.equal(evaluateIndustrialRoute(input, candidate.fragment.layout).status, "valid");
      assert.ok(candidate.fragment.layout.placements.every((p) => blocks.includes(p.blockId)));
      assert.ok(!candidate.sourceStrategies.includes("bridge_lattice"));
    }
  }
  assert.equal(JSON.stringify(ctx), before);
});

test("保留不同矿位并处理共享后缀，动态只分给五种，截断与已证无矿明确分开", async () => {
  const s = world();
  s.core.receivePorts.length = 1;
  addSite(s, copper, 3, 6, mechanical, 0.75);
  addSite(s, copper, 7, 9, pneumatic, 0.75, [point(7, 8)]);
  addSite(s, copper, 10, 2, mechanical, 0.75, [point(10, 4)]);
  const req = { ...await context(s), demandId: "copper-core" };
  const result = planIndustrialRoutes(req, { budget: 150, mode: "dynamic_best_of" });
  assert.deepEqual(result, planIndustrialRoutes(req, { budget: 150, mode: "dynamic_best_of" }));
  assert.equal(result.meetsDemand, true);
  assert.ok(result.alternatives.filter((c) => c.targetStatus === "met").length >= 2);
  assert.ok(result.alternatives.some((c) => c.sourceStrategies.includes("shared_trunk_dijkstra") && c.paths.length >= 2));
  assert.equal(new Set(result.alternatives.map((c) => c.candidateId)).size, result.alternatives.length);
  assert.equal(result.strategyStats.reduce((sum, r) => sum + r.allocatedBudget, 0), 150);
  assert.ok(result.strategyStats.some((r) => r.allocatedBudget > r.initialBudget));
  for (const r of result.strategyStats) {
    assert.ok(Object.entries(r.usage).every(([k, value]) => value <= r.limits[k]));
    if (r.strategy === "bridge_lattice") assert.equal(r.allocatedBudget, 0);
  }
  const cut = planIndustrialRoutes(req, { budget: 1 });
  assert.equal(cut.status, "BUDGET_EXHAUSTED");
  assert.ok(cut.alternatives.length > 0);
  assert.equal(planIndustrialRoutes(req, { budget: 0 }).alternatives.length, 0);
  const noOre = planIndustrialRoutes({ ...await context(world()), demandId: "copper-core" });
  assert.equal(noOre.status, "INFEASIBLE");
  assert.ok(noOre.issues.some((i) => i.code === "NO_DRILL_SITE"));
  const noProfile = planIndustrialRoutes({ ...req, capacity: undefined });
  assert.equal(noProfile.meetsDemand, false);
  assert.equal(noProfile.bestCandidate, null);
  assert.ok(noProfile.unknownCandidates.length > 0 && noProfile.unknownCandidates.every((c) => c.ranking.score === null));
});

test("联合种子、终态复核和旧线复用都拦截桥及高级带，不可借另一个用途或快照绕过", async () => {
  const s = world();
  addSite(s, copper, 9, 6);
  const input = { ...await context(s), demandId: "copper-core" };
  const original = evaluateIndustrialRoute(input, straight()).candidate.fragment;
  for (const block of ["bridge-conveyor", "phase-conveyor", "titanium-conveyor", "armored-conveyor"]) {
    const seed = structuredClone(original);
    seed.layout.placements[1].blockId = block;
    const plan = planIndustrialRoutes(input, { mode: "dynamic_best_of", jointSeeds: [seed] });
    assert.ok(plan.issues.some((r) => r.code === "TRANSPORT_NOT_ALLOWED"));
    assert.ok(plan.alternatives.every((c) => !c.fragment.layout.placements.some((p) => p.blockId === block)));
    assert.equal(checkIndustrialRouteSet(input, [seed]).status, "invalid");
  }
  assert.equal(checkIndustrialRouteSet(input, [{ ...original, snapshotId: "another" }]).status, "invalid");
  assert.equal(checkIndustrialRouteSet(input, [{ ...original, demandId: "lead-core" }]).status, "invalid");
  const fake = structuredClone(input);
  fake.demand.targets[0].coreFacilityId = "press";
  assert.throws(() => planIndustrialRoutes(fake));
  const wrong = structuredClone(input);
  wrong.snapshot.drillSites[0].nativeMultiplier = 2;
  assert.throws(() => planIndustrialRoutes(wrong), { code: "INVALID_INDUSTRIAL_SNAPSHOT" });
  const stale = structuredClone(input);
  stale.capacity.snapshotId = "old";
  assert.throws(() => planIndustrialRoutes(stale));
  const wrongUnit = structuredClone(input);
  wrongUnit.capacity.profiles[0].basis = "speed";
  assert.throws(() => planIndustrialRoutes(wrongUnit));
});

test("同煤簇可分钻给两台机组，不得重计相同钻头、矿格或同一条供煤带", async () => {
  const s = world(["item:silicon"]);
  addSite(s, coal, 1, 4);
  addSite(s, coal, 1, 6);
  for (const y of [4, 5, 6]) Object.assign(s.tiles[19 * y], { oreName: "coal", oreHardness: 1 });
  const ctx = await context(s);
  const first = { ...ctx, demandId: "generator-1-coal", receiver: placement("generator-1", generator, 10, 4) };
  const second = { ...ctx, demandId: "generator-2-coal", receiver: placement("generator-2", generator, 10, 6) };
  const a = planIndustrialRoutes(first).bestCandidate;
  const b = planIndustrialRoutes({ ...second, reserved: [a.fragment] }).bestCandidate;
  assert.notEqual(b.drills[0].drillId, a.drills[0].drillId);
  assert.equal(checkIndustrialRouteSet(ctx, [a.fragment, b.fragment]).status, "valid");
  const conflict = planIndustrialRoutes(second).alternatives.find((c) => c.drills[0].drillId === a.drills[0].drillId);
  assert.ok(conflict);
  const invalid = checkIndustrialRouteSet(ctx, [a.fragment, conflict.fragment]);
  assert.equal(invalid.status, "invalid");
  assert.ok(invalid.issues.some((i) => ["DRILL_ALREADY_USED", "SPATIAL_CONFLICT", "SHARED_COAL_BELT"].includes(i.code)));
  assert.equal(checkIndustrialRouteSet(ctx, [a.fragment, a.fragment]).status, "invalid");
});

test("正交入料可以共用交叉器实体，轴容量分开，普通带重叠和同轴输入拒绝", async () => {
  const s = world([copper, "item:silicon"]);
  addSite(s, copper, 1, 6);
  addSite(s, sand, 10, 1, pneumatic, 3, [point(10, 3)]);
  const ctx = await context(s);
  const junctionTiles = [point(10, 6)];
  const cu = { ...ctx, demandId: "copper-core" };
  const si = { ...ctx, demandId: "smelter-sand", receiver: placement("smelter", smelter, 9, 10) };
  const crossing = (c, axis) => c.capacityResources.some((r) => r.key.kind === "crossing_axis" && r.key.axis === axis);
  const a = planIndustrialRoutes({ ...cu, junctionTiles }).alternatives.find((c) => crossing(c, "horizontal"));
  assert.ok(a);
  const b = planIndustrialRoutes({ ...si, reserved: [a.fragment] }).alternatives.find((c) => crossing(c, "vertical"));
  assert.ok(b);
  const checked = checkIndustrialRouteSet(ctx, [a.fragment, b.fragment]);
  assert.equal(checked.status, "valid");
  assert.equal(checked.layout.placements.filter((p) => p.blockId === "junction").length, 1);
  const aBelt = planIndustrialRoutes(cu).bestCandidate;
  const bBelt = planIndustrialRoutes(si).bestCandidate;
  assert.equal(checkIndustrialRouteSet(ctx, [aBelt.fragment, bBelt.fragment]).status, "invalid");
  const unproven = structuredClone(ctx);
  unproven.capacity.profiles[1].independentAxes = false;
  assert.equal(checkIndustrialRouteSet(unproven, [a.fragment, b.fragment]).status, "unknown");
});

test("无路必须有完整的隔断证据，不能把搜索没跑完当作静态无路", async () => {
  const s = world();
  addSite(s, copper, 2, 6);
  for (const tile of s.tiles.filter((p) => p.x === 10)) tile.staticObstacle = true;
  const req = { ...await context(s), demandId: "copper-core" };
  const blocked = planIndustrialRoutes(req, { budget: 300 });
  assert.equal(blocked.status, "INFEASIBLE");
  assert.ok(blocked.issues.some((r) => r.code === "DISCONNECTED_REGION"));
  assert.equal(blocked.meetsDemand, false);
  assert.equal(planIndustrialRoutes(req, { budget: 0 }).status, "BUDGET_EXHAUSTED");
  s.tiles[10].staticObstacle = false;
  const detour = planIndustrialRoutes({ ...req, ...await context(s) }, { budget: 300 });
  assert.ok(detour.alternatives.some((c) => c.fragment.layout.placements.some((p) => p.position.y === 0)));
});

test("不同真入口各留备选，旧带外流未知或满载时另走新路，已有桥不改向也不复用", async () => {
  const s = world();
  addSite(s, copper, 3, 6);
  const base = { ...await context(s), demandId: "copper-core" };
  const open = planIndustrialRoutes(base);
  assert.deepEqual([...new Set(open.alternatives.map((c) => c.paths[0].receiveTile.y))].sort(), [6, 8]);
  s.core.receivePorts.length = 1;
  addBuilding(s, "conveyor", 9, 6, 1, { cargo: [], minItemPosition: 1 });
  const old = { ...await context(s), demandId: "copper-core" };
  const alternate = planIndustrialRoutes(old);
  assert.ok(alternate.meetsDemand);
  assert.ok(alternate.bestCandidate.fragment.layout.placements.every((p) => !p.reusedExisting));
  old.capacity.protectedLoads = [{ position: point(9, 6), rotation: 0, resourceId: copper, demandId: "copper-core",
    reservedRate: 4, unit: "item/s", nonDisplacing: true, evidenceRef: "old/max" }];
  assert.ok(planIndustrialRoutes(old).meetsDemand);
  const bridge = world();
  addSite(bridge, copper, 3, 6);
  addBuilding(bridge, "bridge-conveyor", 9, 6, 1);
  const over = planIndustrialRoutes({ ...await context(bridge), demandId: "copper-core" });
  assert.ok(over.meetsDemand);
  assert.ok(over.alternatives.every((c) => c.fragment.layout.placements.every((p) => p.position.x !== 9 || p.position.y !== 6)));
});

test("两条煤路即使声明完全不同，第二台钻头也不能侧漏给第一条带", async () => {
  const s = world(["item:silicon"]);
  addSite(s, coal, 1, 4);
  addSite(s, coal, 6, 5);
  const ctx = await context(s);
  const a = placement("generator-1", generator, 10, 4);
  const b = placement("generator-2", generator, 10, 5);
  const line = (receiver, x) => {
    const r = straight(coal, receiver, receiver.position.y, x, 9);
    for (const p of r.placements.slice(0, -1)) {
      const old = p.facilityId;
      p.facilityId += "-" + receiver.facilityId;
      for (const edge of r.links) {
        if (edge.fromFacilityId === old) edge.fromFacilityId = p.facilityId;
        if (edge.toFacilityId === old) edge.toFacilityId = p.facilityId;
      }
    }
    return evaluateIndustrialRoute({ ...ctx, demandId: receiver.facilityId + "-coal", receiver }, r).candidate.fragment;
  };
  const checked = checkIndustrialRouteSet(ctx, [line(a, 1), line(b, 6)]);
  assert.equal(checked.status, "invalid");
  assert.ok(checked.issues.some((r) => r.code === "UNDECLARED_DRILL_OUTLET"));
});

test("联合试排动态种子必须重新验通，不能直接把未变化种子计作新发现；固定实验不借种子", async () => {
  const s = world();
  s.core.receivePorts.length = 1;
  addSite(s, copper, 9, 6);
  // 只留这一条物理通道。能否找到别的合法走向另测。
  const blockedTiles = s.tiles.filter((p) => p.x === 12 && p.y !== 6).map(({ x, y }) => point(x, y));
  const input = { ...await context(s), demandId: "copper-core", blockedTiles };
  const seed = evaluateIndustrialRoute(input, straight()).candidate;
  const opts = { jointSeeds: [seed.fragment] };
  assert.throws(() => planIndustrialRoutes(input, opts));
  const dynamic = planIndustrialRoutes(input, { ...opts, mode: "dynamic_best_of" });
  const joint = dynamic.strategyStats.find((r) => r.strategy === "joint_beam_search");
  assert.deepEqual(joint.seedIds, [seed.candidateId]);
  assert.equal(joint.seedChecks, 1);
  assert.ok(joint.usage.candidateChecks >= joint.seedChecks);
  assert.equal(joint.validCount, 0);
  assert.equal(dynamic.alternatives.find((c) => c.candidateId === seed.candidateId).sourceStrategies.includes(joint.strategy), false);
});

test("反向核心收料上限在多端口和多个用途之间只算一次，硬占地与库存按最终实体重算", async () => {
  const s = world([copper, lead]);
  addSite(s, copper, 9, 6);
  addSite(s, lead, 9, 8);
  const ctx = await context(s);
  ctx.capacity.core = { nominalRate: 2, reservedRate: 0.5, unit: "item/s", evidenceRef: "core/gate" };
  const one = planIndustrialRoutes({ ...ctx, demandId: "copper-core" }).bestCandidate;
  const two = planIndustrialRoutes({ ...ctx, demandId: "lead-core" }).bestCandidate;
  const checked = checkIndustrialRouteSet(ctx, [one.fragment, two.fragment]);
  assert.equal(checked.status, "invalid");
  assert.ok(checked.issues.some((r) => r.code === "JOINT_CAPACITY_LIMIT"));
  ctx.capacity.core.reservedRate = 0;
  assert.equal(checkIndustrialRouteSet(ctx, [one.fragment, two.fragment]).status, "valid");
  const combined = await context(s, (r) => { r.materialBudgets[0].limit = bounded(9); });
  assert.equal(checkIndustrialRouteSet(combined, [one.fragment, two.fragment]).status, "invalid");
});

test("八个原生出口不能耗光首层，有限束宽内还需组合足够的钻头并保留不同厂口", async () => {
  const s = world();
  for (const [x, y] of [[1, 6], [5, 6], [9, 6], [1, 10], [5, 10], [9, 10]]) {
    addSite(s, copper, x, y, mechanical, 0.4, [
      point(x - 1, y), point(x - 1, y + 1), point(x, y - 1), point(x + 1, y - 1),
      point(x, y + 2), point(x + 1, y + 2), point(x + 2, y), point(x + 2, y + 1),
    ]);
  }
  const result = planIndustrialRoutes({ ...await context(s), demandId: "copper-core" }, { budget: 300 });
  const joint = result.strategyStats.find((p) => p.strategy === "joint_beam_search");
  assert.ok(joint.metCount > 0);
  assert.ok(joint.beamWidthTruncated);
  assert.ok(result.alternatives.some((c) => c.sourceStrategies.includes(joint.strategy)
    && c.paths.length === 3 && c.paths.every((p) => p.assignedRate.value > 0)));
  const single = world();
  addSite(single, copper, 5, 6);
  const subset = planIndustrialRoutes({ ...await context(single), demandId: "copper-core" });
  assert.deepEqual(subset.alternatives.filter((c) => c.sourceStrategies.includes("partitioned_outlets"))
    .map((c) => c.paths[0].receiveTile.y).sort(), [6, 8]);
});

test("同一产物扩产按两台分别分配，逐线占地上限覆盖两个原料片段，错厂址可换址继续", async () => {
  const s = world(["item:graphite"]);
  addSite(s, coal, 2, 4, mechanical, 2);
  addSite(s, coal, 2, 9, pneumatic, 2);
  const ctx = await context(s, (r) => {
    r.targets[0].targetRate = { numerator: 1, denominator: 1, unit: "item/s" };
    r.targets[0].costLimits = { materialBudgets: [], maxAdditionalFootprintTiles: bounded(20) };
  });
  assert.equal(ctx.demand.facilities[0].count, 2);
  const input = { ...ctx, demandId: "press-coal" };
  const a = planIndustrialRoutes({ ...input, receiver: placement("press-1", press, 10, 4) }).bestCandidate;
  const b = planIndustrialRoutes({ ...input, consumerIndex: 1, receiver: placement("press-2", press, 10, 9) }).bestCandidate;
  assert.equal(a.targetRate.value, ctx.demand.sourceDemands[0].perConsumerRate.value);
  assert.equal(a.deliveredRate.value, a.targetRate.value);
  assert.equal(b.deliveredRate.value, a.targetRate.value);
  const check = checkIndustrialRouteSet(ctx, [a.fragment, b.fragment]);
  assert.equal(check.status, "invalid");
  assert.ok(check.issues.some((i) => i.code === "SPATIAL_CONFLICT"));
  const conflict = planIndustrialRoutes({ ...input, receiver: placement("press-1", press, 16, 7) });
  assert.equal(conflict.status, "INFEASIBLE");
  assert.equal(conflict.alternatives.length, 0);
  assert.ok(conflict.issues.some((i) => i.code === "SPATIAL_CONFLICT"));
  const spoof = planIndustrialRoutes({ ...input, receiver: placement("core", press, 10, 4) });
  assert.equal(spoof.status, "INVALID");
  assert.ok(spoof.issues.some((i) => i.code === "RECEIVER_MISMATCH"));
});

test("同帧七条原料支路可共存，煤路交给现行电力合同、钻位交给需求合同复核", async () => {
  const s = world(products);
  addSite(s, copper, 9, 6);
  addSite(s, lead, 9, 8, pneumatic);
  for (const y of [2, 5, 8, 11]) addSite(s, coal, 1, y, mechanical, 2);
  addSite(s, sand, 13, 2, pneumatic, 3, [point(13, 4)]);
  const ctx = await context(s);
  const junctionTiles = [point(13, 6), point(13, 8)];
  const furnace = placement("smelter", smelter, 12, 11);
  const reserved = [];
  for (const [demandId, receiver] of [
    ["copper-core"], ["lead-core"], ["press-coal", placement("press", press, 9, 2)],
    ["generator-1-coal", placement("generator-1", generator, 7, 5)],
    ["generator-2-coal", placement("generator-2", generator, 7, 8)],
    ["smelter-coal", furnace], ["smelter-sand", furnace],
  ]) {
    const result = planIndustrialRoutes({ ...ctx, demandId, receiver, junctionTiles, reserved }, { budget: 120 });
    assert.equal(result.bestCandidate?.targetStatus, "met", demandId);
    reserved.push(result.bestCandidate.fragment);
  }
  const result = checkIndustrialRouteSet(ctx, reserved);
  assert.equal(result.status, "valid");
  assert.equal(result.allSelectedMet, true);
  const { placements } = result.layout;
  assert.equal(placements.filter((p) => p.blockId === smelter).length, 1);
  assert.equal(placements.filter((p) => p.blockId === "junction").length, 2);
  const drills = result.candidates.flatMap((c) => c.drills);
  const coalRoutes = result.candidates.map((c) => c.coalRoute).filter(Boolean);
  assert.equal(coalRoutes.length, 4);
  IndustrialPowerEvidenceSchema.pick({ drills: true, coalRoutes: true }).parse({ drills, coalRoutes });
  assert.ok(assessIndustrialSupply(ctx.demand, drills).every((d) => d.status === "met"));
  assert.ok(result.candidates.every((c) => c.targetStatus === "met"));
});

test("旧支路的保护流量随物流到达公共后缀，不得在新建汇流格丢失或重复扣减", async () => {
  const s = world();
  addSite(s, copper, 9, 6, mechanical, 3);
  addSite(s, copper, 12, 9, pneumatic, 3, [point(12, 8)]);
  addBuilding(s, "conveyor", 12, 7, 1, { rotation: 3, cargo: [], minItemPosition: 1 });
  const input = { ...await context(s), demandId: "copper-core" };
  const r = straight();
  r.placements.push({ ...placement("other", pneumatic, 12, 9), resourceId: copper },
    placement("drop", "conveyor", 12, 8, 3), { ...placement("turn", "conveyor", 12, 7, 3), reusedExisting: true });
  r.links.push(link("other", "drop"), link("drop", "turn"), link("turn", "b12"));
  const load = { position: point(12, 7), rotation: 3, resourceId: copper, demandId: "copper-core",
    reservedRate: 3.5, unit: "item/s", nonDisplacing: true, evidenceRef: "old/side" };
  input.capacity.protectedLoads = [load, { ...load, position: point(13, 6), rotation: 0, evidenceRef: "old/suffix" }];
  const c = evaluateIndustrialRoute(input, r).candidate;
  assert.equal(c.deliveredRate.value, 0.5);
  for (const v of c.capacityResources.filter((v) => v.key.position.y === 6 && v.key.position.x >= 12)) {
    assert.equal(v.externalReservedRate.value, 3.5);
  }
  input.capacity.protectedLoads = [load];
  const single = evaluateIndustrialRoute(input, r).candidate;
  assert.equal(single.deliveredRate.value, 0.5);
  assert.equal(single.targetStatus, "unmet");
});

test("新压机的另一入口已有来料时，外流未经证明不能按全部产能计入本路", async () => {
  const s = world(["item:graphite"]);
  addSite(s, coal, 6, 6, mechanical, 2);
  const receiver = placement("press", press, 12, 6);
  s.blockFacts.find((p) => p.blockId === press).receivePorts.push(port(-1, 1, 0, coal));
  addBuilding(s, "conveyor", 11, 7, 1, { cargo: [coal], minItemPosition: 0.75 });
  const input = { ...await context(s), demandId: "press-coal", receiver };
  const r = straight(coal, receiver, 6, 6, 11);
  const unknown = evaluateIndustrialRoute(input, r);
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.candidate.targetStatus, "unknown");
  input.capacity.protectedLoads = [{ position: receiver.position, rotation: 0, resourceId: coal,
    demandId: input.demandId, reservedRate: 0.5, unit: "item/s", nonDisplacing: true, evidenceRef: "plant/load" }];
  const limited = evaluateIndustrialRoute(input, r);
  assert.equal(limited.candidate.targetStatus, "unmet");
  assert.equal(limited.candidate.deliveredRate.value, 4 / 3 - 0.5);
});

test("普通带的侧漏、绕圈、错轴和吞吐不明均不能成为可用原料供应", async () => {
  const s = world();
  addSite(s, copper, 9, 6);
  const input = { ...await context(s), demandId: "copper-core" };
  const cycle = straight();
  cycle.placements[2].rotation = 1;
  cycle.placements.splice(3, 2, placement("up", "conveyor", 12, 7, 2), placement("left", "conveyor", 11, 7, 3));
  cycle.links.splice(2, 3, link("b12", "up"), link("up", "left"), link("left", "b11"));
  rejectsRoute(evaluateIndustrialRoute(input, cycle), "ROUTE_CYCLE");
  const crossing = straight();
  crossing.placements[2].blockId = "junction";
  assert.equal(evaluateIndustrialRoute(input, crossing).status, "valid");
  const bent = structuredClone(crossing);
  bent.placements.splice(3, 2, placement("v1", "conveyor", 12, 7, 1), placement("v2", "conveyor", 12, 8),
    placement("h", "conveyor", 13, 8), placement("end", "conveyor", 14, 8));
  bent.links.splice(2, 3, link("b12", "v1"), link("v1", "v2"), link("v2", "h"), link("h", "end"), link("end", "core"));
  rejectsRoute(evaluateIndustrialRoute(input, bent), "JUNCTION_AXIS_MISMATCH");
  addBuilding(s, "router", 9, 5, 1, { acceptsItems: true, filterMode: "unrestricted" });
  const spill = { ...await context(s), demandId: input.demandId };
  assert.equal(planIndustrialRoutes(spill).meetsDemand, false);
  rejectsRoute(evaluateIndustrialRoute(spill, straight()), "UNDECLARED_DRILL_OUTLET");
});

test("在旧带已知货物与新矿种冲突时，料流声明不能覆盖快照里的异矿", async () => {
  const s = world();
  addSite(s, copper, 9, 6);
  addBuilding(s, "conveyor", 12, 7, 1, { rotation: 3, cargo: [lead], minItemPosition: 0.9 });
  const input = { ...await context(s), demandId: "copper-core" };
  input.capacity.protectedLoads = [{ position: point(12, 6), rotation: 0, resourceId: copper, demandId: input.demandId,
    reservedRate: 0, nonDisplacing: true, unit: "item/s", evidenceRef: "old/inconsistent" }];
  rejectsRoute(evaluateIndustrialRoute(input, straight()), "BELT_MATERIAL_MISMATCH");
  const plan = planIndustrialRoutes(input);
  assert.ok(plan.meetsDemand && plan.bestCandidate.fragment.layout.placements.every((p) =>
    p.position.x !== 12 || ![6, 7].includes(p.position.y)));
});

test("同矿位多种干采钻头按旧 J 选低耗，并核实单位、成本倍率、库存和建造上限", async () => {
  const s = world();
  addSite(s, copper, 9, 6, pneumatic, 1.5);
  addSite(s, copper, 9, 6, mechanical, 1);
  s.rules.buildCostMultiplier = s.buildCostMultiplier = 1.5;
  const input = { ...await context(s), demandId: "copper-core" };
  const plan = planIndustrialRoutes(input);
  assert.equal(plan.bestCandidate.drills[0].drillBlockId, mechanical);
  assert.equal(plan.bestCandidate.newConstruction[0].amount, 10);
  assert.ok(plan.alternatives.every((c) => c.drills.length === 1));
  const costlier = plan.alternatives.find((c) => c.drills[0].drillBlockId === pneumatic);
  assert.ok(costlier.ranking.score > plan.bestCandidate.ranking.score);
  const restricted = { ...await context(s, (r) => { r.targets[0].allowedDrillBlockIds = [pneumatic]; }), demandId: input.demandId };
  assert.equal(planIndustrialRoutes(restricted).bestCandidate.drills[0].drillBlockId, pneumatic);
  rejectsRoute(evaluateIndustrialRoute(restricted, straight()), "ORE_MISMATCH");
  const rate = structuredClone(input);
  rate.capacity.profiles[0].itemsPerSec = 1 - 1e-10;
  assert.equal(evaluateIndustrialRoute(rate, straight()).candidate.targetStatus, "met");
  rate.capacity.profiles[0].itemsPerSec = 1 - 1e-8;
  assert.equal(evaluateIndustrialRoute(rate, straight()).candidate.targetStatus, "unmet");
  for (const value of [-1, Infinity, NaN]) {
    rate.capacity.profiles[0].itemsPerSec = value;
    assert.throws(() => planIndustrialRoutes(rate));
  }
  s.core.inventory[copper] = 9;
  rejectsRoute(evaluateIndustrialRoute({ ...input, ...await context(s) }, straight()), "MATERIAL_BUDGET_EXCEEDED");
  s.core.inventory[copper] = 10;
  const drill = s.blockFacts.find((b) => b.blockId === mechanical);
  drill.limit = 2;
  drill.built = drill.reservedForLimit = 1;
  rejectsRoute(evaluateIndustrialRoute({ ...input, ...await context(s) }, straight()), "BLOCK_LIMIT_EXCEEDED");
});

test("同一台钻同一真实接收格保留绕行，预留直路中间格时仍可供后续试排选择", async () => {
  const s = world();
  s.core.receivePorts.length = 1;
  addSite(s, copper, 9, 6);
  const req = { ...await context(s), demandId: "copper-core" };
  const r = planIndustrialRoutes(req);
  const booked = { ...req, blockedTiles: [point(13, 6)] };
  assert.equal(evaluateIndustrialRoute(booked, r.bestCandidate.fragment.layout).status, "invalid");
  const detour = r.alternatives.find((c) => evaluateIndustrialRoute(booked, c.fragment.layout).status === "valid");
  assert.ok(detour && detour.targetStatus === "met");
  assert.ok(detour.additionalFootprintTiles > r.bestCandidate.additionalFootprintTiles);
  assert.ok(detour.ranking.score > r.bestCandidate.ranking.score);
});

test("不能把按普通带探测的新厂入口换成交叉器冒充原生接收证据", async () => {
  const s = world(["item:graphite"]);
  addSite(s, coal, 6, 6, mechanical, 2);
  const receiver = placement("press", press, 12, 6);
  const input = { ...await context(s), demandId: "press-coal", receiver };
  const path = straight(coal, receiver, 6, 6, 11);
  path.placements.at(-2).blockId = "junction";
  rejectsRoute(evaluateIndustrialRoute(input, path), "PORT_REJECTED");
  assert.equal(planIndustrialRoutes({ ...input, junctionTiles: [point(11, 6)] }).meetsDemand, false);
});

test("快照边缘不同于地图尽头，钻头侧面和压机外邻格未采样时不得冒报封闭供料", async () => {
  const s = world();
  addSite(s, copper, 9, 13);
  assert.equal(planIndustrialRoutes({ ...await context(s), demandId: "copper-core" }).meetsDemand, true);
  s.worldHeight = 17;
  const result = planIndustrialRoutes({ ...await context(s), demandId: "copper-core" });
  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.meetsDemand, false);
  assert.ok(result.unknownCandidates.length && result.unknownCandidates.every((c) =>
    c.deliveredRate.value === null && c.targetStatus === "unknown" && c.ranking.score === null));
  const industrial = world(["item:graphite"]);
  industrial.worldHeight = 17;
  addSite(industrial, coal, 6, 10, mechanical, 2);
  const ctx = await context(industrial);
  const input = { ...ctx, demandId: "press-coal", receiver: placement("press", press, 12, 13) };
  assert.equal(planIndustrialRoutes(input).meetsDemand, false);
  input.receiver.position.y = 12;
  assert.equal(planIndustrialRoutes(input).meetsDemand, true);
  input.receiver.position.x = Number.MAX_SAFE_INTEGER;
  assert.equal(planIndustrialRoutes(input).status, "INFEASIBLE");
});

test("动态追加预算完成后区分首轮暂停与最终截断，未评分路线不能成为最佳计分记录", async () => {
  const s = world();
  addSite(s, copper, 9, 6);
  const req = { ...await context(s), demandId: "copper-core" };
  const result = planIndustrialRoutes(req, { mode: "dynamic_best_of", budget: 20 });
  assert.equal(result.status, "FEASIBLE");
  assert.ok(result.strategyStats.some((r) => r.firstRoundTruncatedBy.length && r.allocatedBudget > r.initialBudget));
  assert.ok(result.strategyStats.every((r) => !r.truncatedBy.length));
  const unscored = planIndustrialRoutes({ ...req, ...await context(s, (r) => { r.materialBudgets = []; }) });
  assert.ok(unscored.meetsDemand);
  assert.equal(unscored.bestCandidate, null);
  assert.ok(unscored.strategyStats.every((r) => r.unscoredValidCount === r.validCount && r.bestCandidateId === null));
});

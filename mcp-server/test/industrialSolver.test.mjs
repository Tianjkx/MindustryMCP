import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { BridgePlanningClient } from "../dist/planning/bridgePlanningClient.js";
import { computeIndustrialDemand } from "../dist/planning/industrialDemand.js";
import { evaluateIndustrialPlan } from "../dist/planning/industrialEvaluator.js";
import { checkIndustrialRouteSet, planIndustrialRoutes } from "../dist/planning/industrialRoutes.js";
import { solveIndustrialPlan } from "../dist/planning/industrialSolver.js";
import { footprintCells, industrialFootprint } from "../dist/planning/spatialCandidates.js";
import { STRATEGY_REGISTRATION_ORDER } from "../dist/planning/solver.js";

const graphite = "item:graphite", silicon = "item:silicon", node = "power-node";
const point = (x, y) => ({ x, y });
const placement = (facilityId, blockId, x, y, rotation = 0) => ({ facilityId, blockId, position: point(x, y), rotation });
const port = (x, y, rotation, ...resourceIds) => ({ x, y, rotation, resourceIds });
const coal = "item:coal", sand = "item:sand", copper = "item:copper", lead = "item:lead";
const mechanical = "mechanical-drill", pneumatic = "pneumatic-drill";
const press = "graphite-press", smelter = "silicon-smelter", generator = "combustion-generator";
const blocks = [mechanical, pneumatic, "conveyor", "junction", press, smelter, generator, "power-node"];
const products = [copper, lead, graphite, silicon];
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

const footprint = (x, y, size) => industrialFootprint({ x, y }, size);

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
      poolMembers: [10], receivePorts: [port(14, 6, 0, ...items), port(14, 8, 0, ...items),
        port(16, 5, 1, ...items), port(16, 9, 3, ...items)] },
    buildings: [], reservations: [], drillSites: [], drillSiteCount: 0,
    blockFacts: blocks.map((blockId) => ({
      blockId, allowed: true, size: [mechanical, pneumatic, press, smelter].includes(blockId) ? 2 : 1,
      limit: 0, built: 0, reservedForLimit: 0,
      hasPower: [generator, smelter, node].includes(blockId), connectedPower: true, insulated: false,
      itemCapacity: 10, baseCost: { [copper]: [press, smelter, generator].includes(blockId) ? 3 : blockId === pneumatic ? 5 : 1 },
      ...(blockId === "conveyor" && { speed: 0.035 }), ...(blockId === "junction" && { speed: 26, capacity: 6 }),
      ...(blockId === node && { laserRange: 7, maxNodes: 10 }),
      ...(blockId === smelter && { usagePerTick: 0.5 }),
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
  return { snapshot, demand: computeIndustrialDemand(request), power: s.products.includes(silicon) ? power(snapshot) : null,
    capacity: { snapshotId: snapshotRef.snapshotId, profiles: [
      { block: "conveyor", basis: "conveyor-displayedSpeed", itemsPerSec: 4, evidenceRef: "analysis/step/0" },
      { block: "junction", basis: "junction-displayedSpeed", itemsPerSec: 6, independentAxes: true, evidenceRef: "analysis/step/1" },
    ] } };
}

function power(snapshot) {
  const { snapshotRef, rules: { team } } = snapshot;
  const powerBlocks = snapshot.blockFacts.filter((b) => b.hasPower).map((b) => ({
    block: b.blockId, size: b.size, connectedPower: true, insulated: false, conductivePower: false,
    consumesPower: b.blockId === smelter, outputsPower: b.blockId === generator,
    node: b.blockId === node ? { laserRange: b.laserRange, maxNodes: b.maxNodes,
      sameBlockConnection: false, autolink: true, linksUsed: 0 } : null,
    ...(b.blockId === smelter && { powerUsagePerTick: b.usagePerTick }),
    ...(b.blockId === generator && { coalEfficiency: 1 }),
  }));
  return {
    snapshotRef, team, session: { worldSessionId: "map", tick: 80 },
    grid: { sampledTick: 80, team, scanComplete: true, graphCount: 0, powerBlocks, powerNetworks: [],
      unconnectedPowerBuildings: [], suspectedSplits: [] },
    insulation: { complete: true, tiles: [] },
  };
}

// 只给矿、可通行地形和真实接收面，布局由求解器自己找。
function combined(items = products) {
  const s = world(items);
  if (items.includes(copper)) addSite(s, copper, 9, 6);
  if (items.includes(lead)) addSite(s, lead, 9, 8, pneumatic);
  if (items.includes(graphite)) addSite(s, coal, 1, 2, mechanical, 2);
  if (items.includes(silicon)) {
    for (const y of [5, 8, 11]) addSite(s, coal, 1, y, mechanical, 2);
    addSite(s, sand, 8, 10, pneumatic, 3, [point(10, 10), point(10, 11)]);
  }
  return s;
}
const at = (s, p) => s.tiles[p.y * s.worldWidth + p.x];
const key = ({ x, y }) => x + "," + y;
const issue = (result, code) => assert.ok(result.issues.some((i) => i.code === code),
  code + " " + JSON.stringify(result.issues.slice(0, 10)));
const success = (result) => {
  assert.equal(result.queuedCount, 0);
  assert.equal(result.readOnly, true);
  assert.equal(result.meetsDemand, true, JSON.stringify(result.issues.slice(0, 12)));
  assert.ok(result.bestCandidate);
  return result.bestCandidate;
};

test("先证明仅有压机原料并不代表成品能越过全高焦油带", async () => {
  const s = combined([graphite]);
  for (const tile of s.tiles.filter((p) => p.x === 12)) Object.assign(tile, { deepFloor: true, floor: "tar" });
  const ctx = await context(s);
  const raw = planIndustrialRoutes({ ...ctx, demandId: "press-coal", receiver: placement("press", press, 8, 2) });
  assert.equal(raw.meetsDemand, true);
  assert.equal(checkIndustrialRouteSet(ctx, [raw.bestCandidate.fragment]).allSelectedMet, true);
  assert.ok(raw.bestCandidate.fragment.layout.links.every((e) => e.resourceId === coal));
});

test("封死成品回核走廊时整组停工，不能把原料达标当作整厂达标", async () => {
  const s = combined([graphite]);
  for (const tile of s.tiles.filter((p) => p.x === 12)) Object.assign(tile, { deepFloor: true, floor: "tar" });
  const ctx = await context(s);
  const result = solveIndustrialPlan(ctx);
  assert.equal(result.meetsDemand, false);
  assert.equal(result.bestCandidate, null);
  assert.equal(result.queuedCount, 0);
  issue(result, "NO_PRODUCT_ROUTE");
});

test("焦油深地形只留一处缺口，石墨出厂必须经过缺口再从真实接收面入核", async () => {
  const s = combined([graphite]);
  for (const tile of s.tiles.filter((p) => p.x === 12 && p.y !== 1)) Object.assign(tile, { deepFloor: true, floor: "tar" });
  const ctx = await context(s);
  const c = success(solveIndustrialPlan(ctx));
  const [route] = c.plan.returns;
  assert.equal(route.producerId, "press");
  assert.ok(route.path.some((p) => p.x === 12 && p.y === 1));
  for (const p of c.layout.placements) {
    const size = s.blockFacts.find((b) => b.blockId === p.blockId).size;
    assert.ok(footprintCells(industrialFootprint(p.position, size)).every((t) => !at(s, t).deepFloor));
  }
  const end = route.path.at(-1);
  assert.ok(s.core.receivePorts.some((p) => key(p) === key(end) && p.rotation === end.rotation && p.resourceIds.includes(graphite)));
  assert.equal(c.targets[0].achievedRate.value, 2 / 3);
  assert.equal(c.targets[0].minOperatingRate.value, 0.6);
  assert.equal(c.power.status, "not_applicable");
});

test("同一份快照一次排齐四线、七条原料、两个成品和独立煤电，可原样重验", async () => {
  const ctx = await context(combined());
  const before = JSON.stringify(ctx);
  const result = solveIndustrialPlan(ctx);
  const c = success(result);
  assert.equal(JSON.stringify(ctx), before);
  assert.deepEqual(c.targets.map((t) => t.resourceId), products);
  assert.deepEqual(c.targets.map((t) => t.achievedRate.value), [1, 1, 2 / 3, 1.5]);
  assert.equal(c.plan.fragments.length, 7);
  assert.equal(c.plan.returns.length, 2);
  assert.equal(c.power.status, "met");
  assert.equal(c.power.components.length, 1);
  assert.equal(c.power.components[0].margin, 90);
  assert.equal(c.power.generators.length, 2);
  assert.equal(c.power.generators.every((g) => g.requiredCoalPerSec === 0.5), true);
  assert.ok(c.layout.placements.some((p) => p.blockId === node));
  assert.equal(c.layout.placements.filter((p) => p.blockId === smelter).length, 1);
  assert.equal(c.layout.placements.filter((p) => p.blockId === generator).length, 2);
  assert.equal(new Set(c.layout.links.filter((e) => e.toFacilityId === "core").map((e) => e.resourceId)).size, 4);
  assert.equal(c.facilities.length, c.layout.placements.length);
  assert.ok(c.facilities.every((f) => f.stage && f.footprint && f.drillIds && f.inputs && f.outputs));
  assert.equal(c.routes.length, 7);
  assert.equal(new Set(c.routes.flatMap((r) => r.drills.map((d) => d.drillId))).size, 7);
  assert.equal(checkIndustrialRouteSet(ctx, c.plan.fragments).allSelectedMet, true);
  assert.deepEqual(result.strategyStats.map((s) => s.strategy), STRATEGY_REGISTRATION_ORDER);
  const bridge = result.strategyStats.find((s) => s.strategy === "bridge_lattice");
  assert.equal(bridge.allocatedBudget, 0);
  assert.equal(bridge.status, "RULE_EXCLUDED");
  assert.ok(c.sourceStrategies.length && !c.sourceStrategies.includes("bridge_lattice"));
  assert.equal(c.ranking.profileId, "meet_target_balanced_v2");
  assert.match(c.candidateId, /^industrial-[0-9a-f]{64}$/);
  const again = evaluateIndustrialPlan(ctx, JSON.parse(JSON.stringify(c.plan)));
  assert.equal(again.status, "valid", JSON.stringify(again.issues));
  assert.deepEqual(again.candidate.layout, c.layout);
  assert.equal(again.candidate.candidateId, c.candidateId);
  assert.deepEqual(again.candidate.ranking, c.ranking);
  // 仅验证下游适配器能按原合同序列化。传输替身在收到参数后中断，绝不生成原生通过凭据。
  const sent = [];
  const client = new BridgePlanningClient({ async callWithEnvelope(method, params) {
    sent.push({ method, params });
    throw new Error("离线参数检查到此为止");
  } });
  await assert.rejects(client.checkIndustrialPlacements(ctx.snapshot, c.layout));
  assert.deepEqual(sent, [{ method: "l2_planning.check_industrial_placements", params: {
    ...ctx.snapshot.request, snapshotRef: ctx.snapshot.snapshotRef, sectorId: ctx.snapshot.sectorId, ...c.layout,
  } }]);
});

test("唯一沙钻出口紧贴铅钻时不能把未声明旁路算为供料", async () => {
  const s = combined();
  s.drillSites.find((d) => d.resourceId === sand).outletTiles = [point(10, 10)];
  const result = solveIndustrialPlan(await context(s));
  assert.equal(result.meetsDemand, false);
  assert.equal(result.queuedCount, 0);
  issue(result, "NO_DRILL_SITE");
});

test("铜铅局部第一名争同一入口，联合试排给其中一条换用次优接收面", async () => {
  const s = world([copper, lead]);
  s.core.receivePorts = [port(14, 6, 0, copper, lead), port(18, 7, 2, copper)];
  addSite(s, copper, 7, 3);
  addSite(s, lead, 7, 8, pneumatic);
  const ctx = await context(s);
  const singles = ["copper-core", "lead-core"].map((demandId) => planIndustrialRoutes({ ...ctx, demandId }));
  assert.deepEqual(singles.map((r) => r.bestCandidate.paths[0].receiveTile), [point(14, 6), point(14, 6)]);
  assert.equal(checkIndustrialRouteSet(ctx, singles.map((r) => r.bestCandidate.fragment)).status, "invalid");
  const result = solveIndustrialPlan(ctx);
  const c = success(result);
  const cu = c.routes.find((r) => r.fragment.demandId === "copper-core");
  assert.deepEqual(cu.paths[0].receiveTile, point(18, 7));
  assert.notEqual(cu.candidateId, singles[0].bestCandidate.candidateId);
  assert.deepEqual(c.targets.map((t) => t.status), ["met", "met"]);
});

test("等产量按整套去重建材与新增占地计算旧 J，满额、零预算和缺参考分开", async () => {
  const s = world();
  addSite(s, copper, 9, 6, mechanical);
  addSite(s, copper, 9, 6, pneumatic);
  const ctx = await context(s);
  const result = solveIndustrialPlan(ctx);
  const c = success(result);
  assert.equal(c.routes[0].drills[0].drillBlockId, mechanical);
  assert.equal(c.additionalFootprintTiles, 8);
  assert.deepEqual(c.newConstruction, [{ materialId: copper, amount: 5, unit: "item" }]);
  const expected = 0.60 * (0.85 * 5 / 200) ** 2 + 0.30 * (8 / 200) ** 2;
  assert.ok(Math.abs(c.ranking.score - expected) < 1e-12);
  const expensive = result.alternatives.find((a) => a.routes[0].drills[0].drillBlockId === pneumatic);
  assert.ok(expensive && expensive.ranking.score > c.ranking.score);
  for (const [limit, status] of [[5, "valid"], [0, "invalid"], [4, "invalid"]]) {
    const next = await context(s, (r) => { r.materialBudgets[0].limit = bounded(limit); });
    assert.equal(evaluateIndustrialPlan(next, c.plan).status, status);
  }
  const noRef = await context(s, (r) => { r.maxAdditionalFootprintTiles = { kind: "unbounded" }; });
  const uncertain = solveIndustrialPlan(noRef);
  assert.equal(uncertain.meetsDemand, true);
  assert.equal(uncertain.bestCandidate, null);
  assert.ok(uncertain.alternatives.length > 0);
  assert.equal(uncertain.alternatives[0].ranking.status, "unscored");
  assert.equal(uncertain.alternatives[0].ranking.score, null);
  assert.notEqual(uncertain.alternatives[0].candidateId, c.candidateId);
});

test("评级保留单项不足的缺口 J，联合时高产铜不能抵扣缺铅，缺运量证据也不能升格", async () => {
  const s = world([lead]);
  addSite(s, lead, 9, 8, pneumatic, 0.75);
  const result = solveIndustrialPlan(await context(s));
  assert.equal(result.meetsDemand, false);
  assert.equal(result.bestCandidate, null);
  assert.equal(result.partialCandidates[0].targets[0].gapRate.value, 0.25);
  assert.equal(result.partialCandidates[0].ranking.score, 2.25);
  s.products.push(copper);
  for (const p of s.core.receivePorts) p.resourceIds.push(copper);
  addSite(s, copper, 9, 6, mechanical, 2);
  const ctx = await context(s);
  const failed = solveIndustrialPlan(ctx);
  assert.equal(failed.meetsDemand, false);
  assert.equal(failed.queuedCount, 0);
  assert.equal(failed.partialCandidates[0].ranking.score, null);
  assert.deepEqual(failed.partialCandidates[0].targets.map((t) => t.status), ["met", "unmet"]);
  const missing = solveIndustrialPlan({ ...ctx, capacity: undefined });
  assert.equal(missing.meetsDemand, false);
  issue(missing, "NO_CAPACITY_PROFILE");
});

test("原料全够仍要把成品计入同一核心余量，复核时不采信被篡改的带向、交叉轴和出口", async () => {
  const s = combined([copper, graphite]);
  const ctx = await context(s);
  ctx.capacity.core = { nominalRate: 3, reservedRate: 1, unit: "item/s", evidenceRef: "shared" };
  const c = success(solveIndustrialPlan(ctx));
  assert.equal(c.coreCapacity.usableRate, 2);
  assert.ok(Math.abs(c.coreCapacity.assignedRate - 5 / 3) < 1e-9);
  assert.equal(c.coreCapacity.reservedRate, 1);
  const limit = structuredClone(ctx);
  limit.capacity.core.reservedRate = 1.5;
  const limited = evaluateIndustrialPlan(limit, c.plan);
  assert.equal(limited.status, "invalid");
  issue(limited, "JOINT_CAPACITY_LIMIT");
  for (const change of [
    (p) => { p.returns[0].path[0].rotation = (p.returns[0].path[0].rotation + 2) % 4; },
    (p) => { p.returns[0].path.pop(); },
    (p) => { p.returns[0].path[0].blockId = "titanium-conveyor"; },
    (p) => { p.returns[0].path[0].blockId = "bridge-conveyor"; },
    (p) => { p.returns[0].producerId = "core"; },
    (p) => { p.returns.push(structuredClone(p.returns[0])); },
    (p) => { p.fragments.pop(); },
    (p) => { p.fragments[0].snapshotId = "stale"; },
    (p) => { p.fragments[0].layout.links.pop(); },
    (p) => { p.fragments[0].blockedTiles = "invalid"; },
    (p) => { p.fragments[0].junctionTiles = []; },
    (p) => { p.nodes.push(point(14, 6)); },
  ]) {
    const plan = structuredClone(c.plan);
    change(plan);
    const rejected = evaluateIndustrialPlan(ctx, plan);
    assert.equal(rejected.status, "invalid", String(change));
    assert.equal(rejected.candidate, null);
  }
});

test("总库存、逐线面积包含出货带，压机和两种硅炉原料不会重复扣厂房", async () => {
  const s = combined([graphite]);
  const ctx = await context(s);
  const c = success(solveIndustrialPlan(ctx));
  const raw = c.routes[0];
  assert.equal(c.additionalFootprintTiles, raw.additionalFootprintTiles + c.plan.returns[0].path.length);
  assert.equal(c.newConstruction[0].amount, raw.newConstruction[0].amount + c.plan.returns[0].path.length);
  const constrained = await context(s, (r) => {
    r.targets[0].costLimits = { materialBudgets: [], maxAdditionalFootprintTiles: bounded(raw.additionalFootprintTiles) };
  });
  issue(evaluateIndustrialPlan(constrained, c.plan), "SPATIAL_CONFLICT");
  s.core.inventory[copper] = raw.newConstruction[0].amount;
  const low = solveIndustrialPlan(await context(s));
  assert.equal(low.meetsDemand, false);
  issue(low, "MATERIAL_BUDGET_EXCEEDED");
});

test("同煤簇分钻给硅炉和两台机组，抢钻或复用一条煤带时拒绝整组", async () => {
  const s = combined([silicon]);
  const ctx = await context(s);
  const c = success(solveIndustrialPlan(ctx));
  const coalRoutes = c.routes.filter((r) => r.coalRoute);
  assert.equal(coalRoutes.length, 3);
  assert.equal(new Set(coalRoutes.flatMap((r) => r.coalRoute.drillIds)).size, 3);
  const belts = coalRoutes.flatMap((r) => r.coalRoute.beltTiles.map(key));
  assert.equal(new Set(belts).size, belts.length);
  const first = c.plan.fragments.find((f) => f.demandId === "generator-1-coal");
  const second = c.plan.fragments.find((f) => f.demandId === "generator-2-coal");
  const conflict = planIndustrialRoutes({ ...ctx, demandId: second.demandId, receiver: second.receiver })
    .alternatives.find((a) => a.drills[0].drillId === first.layout.placements.find((p) => p.resourceId)?.facilityId);
  assert.ok(conflict);
  const invalid = evaluateIndustrialPlan(ctx, { ...c.plan, fragments: [first, conflict.fragment] });
  assert.equal(invalid.status, "invalid");
  assert.ok(invalid.issues.some((i) => ["DRILL_ALREADY_USED", "SHARED_COAL_BELT", "SPATIAL_CONFLICT"].includes(i.code)));
  s.drillSites.splice(0, 1);
  s.drillSiteCount--;
  const shortage = solveIndustrialPlan(await context(s));
  assert.equal(shortage.meetsDemand, false);
  assert.equal(shortage.queuedCount, 0);
});

test("缺证、非同帧、错网、断电或煤效率不足不会因几何接通而达标", async () => {
  const ctx = await context(combined([silicon]));
  const c = success(solveIndustrialPlan(ctx));
  for (const [code, change] of [
    ["EVIDENCE_UNKNOWN", (v) => { v.power = null; }],
    ["SNAPSHOT_MISMATCH", (v) => { v.power.grid.sampledTick++; }],
    ["SNAPSHOT_MISMATCH", (v) => { v.power.team = v.power.grid.team = "crux"; }],
    ["INCOMPLETE_GRID", (v) => { v.power.grid.scanComplete = false; }],
    ["BLOCK_PROFILE_UNKNOWN", (v) => { v.power.grid.powerBlocks.find((p) => p.block === generator).outputsPower = false; }],
    ["BLOCK_PROFILE_UNKNOWN", (v) => { v.power.grid.powerBlocks.find((p) => p.block === smelter).consumesPower = false; }],
    ["POWER_BUDGET_EXCEEDED", (v) => { v.power.grid.powerBlocks.find((p) => p.block === generator).coalEfficiency = 0.1; }],
  ]) {
    const broken = structuredClone(ctx);
    change(broken);
    const result = evaluateIndustrialPlan(broken, c.plan);
    assert.notEqual(result.status, "valid");
    issue(result, code);
  }
  const isolated = structuredClone(c.plan);
  isolated.nodes = [];
  isolated.powerLinks = [];
  const result = evaluateIndustrialPlan(ctx, isolated);
  assert.notEqual(result.status, "valid");
  issue(result, "DISCONNECTED");
});

test("固定与动态预算都排除桥阵，耗尽时保留已证候选，零额度不谎报无路", async () => {
  const ctx = await context(combined([copper]));
  const empty = solveIndustrialPlan(ctx, { budget: 0 });
  assert.equal(empty.status, "BUDGET_EXHAUSTED");
  assert.equal(empty.meetsDemand, false);
  assert.equal(empty.queuedCount, 0);
  const limited = solveIndustrialPlan(ctx, { budget: 103, maxEvaluations: 1 });
  success(limited);
  assert.ok(limited.truncatedBy.length > 0);
  assert.deepEqual(limited.strategyStats.map((r) => r.allocatedBudget), [21, 21, 0, 21, 20, 20]);
  const dynamic = solveIndustrialPlan(ctx, { mode: "dynamic_best_of", budget: 103 });
  const a = success(dynamic), b = success(solveIndustrialPlan(ctx, { mode: "dynamic_best_of", budget: 103 }));
  assert.deepEqual(a.plan, b.plan);
  assert.equal(a.candidateId, b.candidateId);
  assert.equal(dynamic.strategyStats[2].allocatedBudget, 0);
  assert.equal(dynamic.strategyStats.reduce((sum, r) => sum + r.allocatedBudget, 0), 103);
  assert.throws(() => solveIndustrialPlan(ctx, { budget: -1 }));
  assert.throws(() => solveIndustrialPlan(ctx, { mode: "replay" }));
});

test("独立复核从原料片段和逐格出货方向重算，不能用跨格直连、拐弯交叉器或断带代替", async () => {
  const s = world([graphite]);
  addSite(s, coal, 4, 6, mechanical, 2);
  const ctx = await context(s);
  const receiver = placement("press", press, 10, 6);
  const { bestCandidate: raw } = planIndustrialRoutes({ ...ctx, demandId: "press-coal", receiver });
  assert.ok(raw);
  const path = [12, 13, 14].map((x) => ({ x, y: 6, rotation: 0, blockId: "conveyor" }));
  const plan = { fragments: [raw.fragment], returns: [{ producerId: "press", path }], nodes: [], powerLinks: [] };
  const result = evaluateIndustrialPlan(ctx, plan);
  assert.equal(result.status, "valid", JSON.stringify(result.issues));
  assert.equal(result.candidate.meetsDemand, true);
  assert.equal(result.candidate.layout.links.filter((e) => e.resourceId === graphite).length, 4);
  assert.equal(result.candidate.targets[0].achievedRate.value, 2 / 3);
  assert.equal(result.candidate.additionalFootprintTiles, raw.additionalFootprintTiles + 3);
  assert.equal(result.candidate.capacityResources.length, raw.capacityResources.length + 3);
  path.splice(1, 1);
  issue(evaluateIndustrialPlan(ctx, plan), "ROUTE_DISCONNECTED");
  path.splice(1, 0, { x: 13, y: 6, rotation: 1, blockId: "junction" });
  issue(evaluateIndustrialPlan(ctx, plan), "JUNCTION_AXIS_MISMATCH");
  path[1].rotation = 0;
  const crossed = evaluateIndustrialPlan(ctx, plan);
  assert.equal(crossed.status, "valid");
  ctx.capacity.profiles[1].independentAxes = false;
  assert.equal(evaluateIndustrialPlan(ctx, plan).status, "unknown");
});

async function loadedGrid(peak) {
  const s = combined([silicon]);
  const data = { hasPower: true, connectedPower: true, graphId: 3, graphMemberCount: 2, powerLinks: [] };
  addBuilding(s, node, 5, 11, 1, { ...data, laserRange: 7, maxNodes: 10, powerLinks: [point(5, 13)] });
  addBuilding(s, "lamp", 5, 13, 1, { ...data, usagePerTick: peak / 60, powerLinks: [point(5, 11)] });
  const ctx = await context(s);
  const grid = ctx.power.grid;
  const template = grid.powerBlocks.find((p) => p.block === node);
  const coordinates = s.buildings.filter((b) => b.hasPower).map((b, index) => ({
    ...template, block: b.block, x: b.x, y: b.y, buildingId: b.id, enabled: true, timeScale: 1, buildingDelta: 1,
    powerStatus: 1, peakPowerNeededPerSec: index ? peak : 0, consumerIndex: index ? 0 : null,
    consumesPower: index === 1, node: index ? null : { ...template.node, linksUsed: 1 },
    ...(index && { powerUsagePerTick: peak / 60 }),
  }));
  grid.graphCount = 1;
  grid.powerNetworks.push({
    graphId: 3, allCount: 2, coordinateCount: 2, coordinatesTruncated: false, producerCount: 0, consumerCount: 1,
    batteryCount: 0, coordinates, topologyVerified: true, powerUnit: "power/s", peakPowerNeededPerSec: peak,
    satisfaction: 1, powerFrame: { unit: "power/frame", deltaTicks: 1, produced: 0, needed: 0 },
    powerProducedPerSec: 0, powerNeededPerSec: 0, powerNetPerSec: 0,
  });
  return ctx;
}

test("原网当前帧零耗电仍需预留整网峰值，漏成员、伪空网和超额负荷均阻断", async () => {
  const ctx = await loadedGrid(60);
  const c = success(solveIndustrialPlan(ctx, { siteLimit: 3 }));
  const [grid] = c.power.components;
  assert.deepEqual(grid.graphIds, [3]);
  assert.deepEqual([grid.stablePower, grid.existingPeak, grid.newPeak, grid.margin], [120, 60, 30, 30]);
  ctx.power.grid.powerNetworks[0].coordinates.pop();
  issue(evaluateIndustrialPlan(ctx, c.plan), "EXISTING_LOAD_UNKNOWN");
  ctx.power.grid.graphCount = 0;
  ctx.power.grid.powerNetworks = [];
  assert.equal(evaluateIndustrialPlan(ctx, c.plan).status, "unknown");
  const exhausted = solveIndustrialPlan(await loadedGrid(120), { siteLimit: 3 });
  assert.equal(exhausted.meetsDemand, false);
  assert.equal(exhausted.bestCandidate, null);
  issue(exhausted, "POWER_BUDGET_EXCEEDED");
});

function crossing(items) {
  const s = world(items);
  s.core.receivePorts = [port(14, 6, 0, copper), port(16, 9, 3, items[1])];
  for (const x of [0, 1, 2, 18]) Object.assign(at(s, point(x, 6)), { staticObstacle: true, terrainBlock: "stone-wall" });
  addSite(s, copper, 3, 6);
  if (items[1] === graphite) addSite(s, coal, 1, 1, mechanical, 2);
  else addSite(s, lead, 10, 1, mechanical, 1, [point(10, 3)]);
  return s;
}

test("原料交原料、成品交原料均须走独立轴，只付一个交叉器，撤掉轴凭据不得沿用旧分数", async () => {
  for (const other of [lead, graphite]) {
    const s = crossing([copper, other]);
    s.blockFacts.find((b) => b.blockId === "junction").baseCost[copper] = 7;
    const ctx = await context(s);
    const c = success(solveIndustrialPlan(ctx));
    const junctions = c.facilities.filter((f) => f.blockId === "junction");
    assert.equal(junctions.length, 1);
    assert.equal(junctions[0].inputs.length, 2);
    assert.equal(junctions[0].outputs.length, 2);
    const axes = c.capacityResources.filter((r) => r.key.kind === "crossing_axis");
    assert.deepEqual(axes.map((r) => r.key.axis).sort(), ["horizontal", "vertical"]);
    assert.equal(new Set(axes.map((r) => key(r.key.position))).size, 1);
    assert.equal(c.newConstruction[0].amount, c.targets.reduce((n, t) => n + t.newConstruction[0].amount, 0) - 7);
    assert.equal(c.additionalFootprintTiles, c.targets.reduce((n, t) => n + t.additionalFootprintTiles, 0) - 1);
    const repeated = structuredClone(c.plan);
    repeated.fragments.reverse();
    assert.equal(evaluateIndustrialPlan(ctx, repeated).candidate.candidateId, c.candidateId);
    if (other === graphite) {
      repeated.returns[0].path.find((p) => p.blockId === "junction").rotation = 0;
      issue(evaluateIndustrialPlan(ctx, repeated), "JUNCTION_AXIS_MISMATCH");
    }
    ctx.capacity.profiles[1].independentAxes = false;
    const unknown = evaluateIndustrialPlan(ctx, c.plan);
    assert.equal(unknown.status, "unknown");
    assert.equal(unknown.candidate, null);
  }
});

test("复用普通带按已证的旧负荷上界保留，沿途不重复扣减，旧实体不重付", async () => {
  const s = world([copper]);
  s.core.receivePorts = [port(14, 6, 0, copper)];
  addSite(s, copper, 9, 6, mechanical, 2);
  addBuilding(s, "conveyor", 12, 6, 1, { rotation: 0, cargo: [], minItemPosition: 0 });
  const ctx = await context(s);
  ctx.capacity.core = { nominalRate: 4, reservedRate: 2, unit: "item/s", evidenceRef: "gate" };
  ctx.capacity.protectedLoads = [12, 13].map((x) => ({ position: point(x, 6), rotation: 0, resourceId: copper,
    demandId: "copper-core", reservedRate: 3, unit: "item/s", nonDisplacing: true, evidenceRef: "flow" }));
  const c = success(solveIndustrialPlan(ctx, { budget: 100 }));
  assert.equal(c.coreCapacity.reservedRate, 3);
  assert.equal(c.coreCapacity.assignedRate, 1);
  assert.equal(c.facilityFootprintTiles, 8);
  assert.equal(c.additionalFootprintTiles, 7);
  assert.equal(c.newConstruction[0].amount, 4);
  assert.equal(c.facilities.filter((p) => p.stage === "existing").length, 1);
  delete ctx.capacity.protectedLoads;
  const unknown = evaluateIndustrialPlan(ctx, c.plan);
  assert.equal(unknown.status, "unknown");
  issue(unknown, "EXTERNAL_CAPACITY_UNKNOWN");
});

test("提高目标得到两座压机，同一出货后缀按一次容量汇流，瓶颈反映在每台的分配上", async () => {
  const s = world([graphite]);
  s.core.receivePorts = [port(14, 6, 0, graphite)];
  addSite(s, coal, 1, 3, mechanical, 2);
  addSite(s, coal, 1, 10, mechanical, 2);
  const ctx = await context(s, (r) => { r.targets[0].targetRate = { numerator: 1, denominator: 1, unit: "item/s" }; });
  const c = success(solveIndustrialPlan(ctx, { siteLimit: 3 }));
  assert.deepEqual(c.plan.returns.map((r) => r.producerId), ["press-1", "press-2"]);
  const end = c.capacityResources.filter((r) => key(r.key.position) === "14,6");
  assert.equal(end.length, 1);
  assert.equal(end[0].assignedRate.value, 4 / 3);
  assert.equal(c.targets[0].achievedRate.value, 4 / 3);
  const main = c.facilities.find((p) => key(p.position) === "14,6");
  assert.equal(main.outputs[0].assignedRate.value, 4 / 3);
  assert.equal(main.drillIds.length, 2);
  ctx.capacity.profiles[0].itemsPerSec = 0.9;
  const limited = evaluateIndustrialPlan(ctx, c.plan);
  assert.equal(limited.candidate.meetsDemand, false);
  assert.equal(limited.candidate.targets[0].achievedRate.value, 0.9);
  assert.equal(limited.candidate.ranking.score, 2.1);
  issue(limited, "INPUT_RATE_UNMET");
  assert.equal(limited.candidate.facilities.filter((p) => p.blockId === press)
    .every((p) => p.outputs[0].assignedRate.value === 0.45), true);
});

test("不同煤钻各自合法也不许抢同一格普通煤带，返回具体冲突格", async () => {
  const s = world([silicon]);
  addSite(s, coal, 1, 5);
  addSite(s, coal, 5, 1, mechanical, 1, [point(5, 3)]);
  const ctx = await context(s);
  const route = (id, x, y, outlet) => planIndustrialRoutes({
    ...ctx, demandId: id + "-coal", receiver: placement(id, generator, x, y),
  }).alternatives.find((c) => key(c.paths[0].outlet) === outlet && c.paths[0].transportIds.includes("conveyor@5,5"));
  const a = route("generator-1", 10, 5, "3,5"), b = route("generator-2", 6, 9, "5,3");
  assert.notEqual(a.drills[0].drillId, b.drills[0].drillId);
  const result = evaluateIndustrialPlan(ctx, {
    fragments: [a.fragment, b.fragment], returns: [], nodes: [], powerLinks: [],
  });
  assert.equal(result.status, "invalid");
  issue(result, "SHARED_COAL_BELT");
  assert.deepEqual(result.issues[0].position, point(5, 5));
});

test("石墨出货虽过交付线，低于压机最低工况仍不得入选", async () => {
  const s = world([graphite]);
  addSite(s, coal, 4, 6, mechanical, 2);
  const ctx = await context(s);
  const receiver = placement("press", press, 10, 6);
  const { bestCandidate: raw } = planIndustrialRoutes({ ...ctx, demandId: "press-coal", receiver });
  const path = [12, 13, 14].map((x) => ({ x, y: 6, rotation: 0, blockId: x === 13 ? "junction" : "conveyor" }));
  const plan = { fragments: [raw.fragment], returns: [{ producerId: "press", path }], nodes: [], powerLinks: [] };
  ctx.capacity.profiles[1].itemsPerSec = 0.57;
  const result = evaluateIndustrialPlan(ctx, plan);
  issue(result, "OPERATING_RATE_UNMET");
  assert.equal(result.candidate.targets[0].status, "met");
  assert.equal(result.candidate.targets[0].operatingMet, false);
  assert.equal(result.candidate.meetsDemand, false);
  assert.equal(result.candidate.ranking.score, null);
  ctx.capacity.profiles[1].itemsPerSec = 0.6;
  assert.equal(evaluateIndustrialPlan(ctx, plan).candidate.meetsDemand, true);
});

test("额度有限时给后续工序预留搜索机会，不把所有额度耗在第一处厂址", async () => {
  const ctx = await context(combined([silicon]));
  const bounded = solveIndustrialPlan(ctx, { budget: 500 });
  const ids = [...new Set(bounded.search.calls.map((c) => c.demandId))];
  assert.deepEqual(ids, ["smelter-sand", "smelter-coal", "generator-1-coal", "generator-2-coal"]);
  assert.equal(success(bounded).power.status, "met");
  assert.equal(bounded.status, "BUDGET_EXHAUSTED");
  assert.deepEqual(bounded.strategyStats.map((r) => r.allocatedBudget), [100, 100, 0, 100, 100, 100]);
  assert.equal(bounded.usedBudget, 500);
  assert.equal(bounded.usedBudget, bounded.strategyStats.reduce((n, r) => n + r.allocatedBudget, 0));
  assert.ok(bounded.truncatedBy.length > 0);
  assert.equal(bounded.queuedCount, 0);
});

test("快照事实和需求必须同源，未知的核心承载或遗漏的工厂耗电不能由调用者补猜", async () => {
  const ctx = await context(combined([copper]));
  const stale = structuredClone(ctx);
  stale.snapshot.tiles[0].deepFloor = true;
  assert.throws(() => solveIndustrialPlan(stale), /replayDigest/);
  ctx.demand.sourceDemands[0].requiredRate.value = 0.1;
  assert.throws(() => solveIndustrialPlan(ctx), /快照/);
  const noGate = await context(combined([copper]), (r) => { r.operatingCondition.continuousCoreAcceptance = false; });
  const unknown = solveIndustrialPlan(noGate, { budget: 100 });
  assert.equal(unknown.meetsDemand, false);
  issue(unknown, "CORE_RECEIVE_UNKNOWN");
  const s = combined([graphite]);
  Object.assign(s.blockFacts.find((b) => b.blockId === press), { hasPower: true, usagePerTick: 1 });
  const unsupported = solveIndustrialPlan(await context(s));
  assert.equal(unsupported.meetsDemand, false);
  issue(unsupported, "UNACCOUNTED_POWER");
});

test("同分时稳定破同分，目标边界使用既有 1e-9 精度，材料参考缺失不打零分", async () => {
  const s = world([copper]);
  addSite(s, copper, 9, 6, mechanical, 1 - 0.5e-9);
  addSite(s, copper, 9, 8, mechanical, 1);
  const result = solveIndustrialPlan(await context(s));
  const c = success(result);
  const tied = result.alternatives.filter((a) => a.ranking.score === c.ranking.score);
  assert.ok(tied.length >= 2);
  assert.equal(c.candidateId, tied.map((r) => r.candidateId).sort()[0]);
  const unscored = solveIndustrialPlan(await context(s, (r) => { r.materialBudgets.shift(); }));
  assert.equal(unscored.meetsDemand, true);
  assert.equal(unscored.bestCandidate, null);
  assert.ok(unscored.alternatives.every((a) => a.ranking.status === "unscored" && a.ranking.score === null));
  const forbidden = solveIndustrialPlan(await context(s, (r) => { r.maxAdditionalFootprintTiles = bounded(0); }));
  assert.equal(forbidden.meetsDemand, false);
  issue(forbidden, "SPATIAL_CONFLICT");
});

test("压机紧贴核心还可能直接出货，不能声称所有成品都只走一条声明带", async () => {
  const s = world([graphite]);
  addSite(s, coal, 4, 6, mechanical, 2);
  const ctx = await context(s);
  const receiver = placement("press", press, 13, 6);
  const raw = planIndustrialRoutes({ ...ctx, demandId: "press-coal", receiver }).bestCandidate;
  const path = [{ x: 14, y: 8, blockId: "conveyor", rotation: 0 }];
  const result = evaluateIndustrialPlan(ctx, {
    fragments: [raw.fragment], returns: [{ producerId: "press", path }], nodes: [], powerLinks: [],
  });
  assert.equal(result.status, "invalid");
  issue(result, "UNDECLARED_PLANT_OUTPUT");
});

test("不能让短带在整厂评价前挤掉等产量但大幅省料的方案", async () => {
  const s = world([copper]);
  s.blockFacts.find((b) => b.blockId === pneumatic).baseCost[copper] = 80;
  addSite(s, copper, 2, 5);
  addSite(s, copper, 9, 6, pneumatic);
  const ctx = await context(s);
  const local = planIndustrialRoutes({ ...ctx, demandId: "copper-core" });
  const short = local.alternatives.find((r) => r.drills[0].drillBlockId === pneumatic);
  assert.ok(short.additionalFootprintTiles < local.bestCandidate.additionalFootprintTiles);
  assert.equal(short.newConstruction[0].amount, 84);
  assert.equal(local.bestCandidate.newConstruction[0].amount, 13);
  const winner = success(solveIndustrialPlan(ctx));
  assert.equal(winner.newConstruction[0].amount, 13);
  assert.equal(winner.ranking.score, local.bestCandidate.ranking.score);
  s.products.push(lead);
  for (const p of s.core.receivePorts) p.resourceIds.push(lead);
  addSite(s, lead, 9, 9);
  const joint = success(solveIndustrialPlan(await context(s)));
  assert.equal(joint.newConstruction[0].amount, 19);
  assert.deepEqual(joint.targets.map((t) => t.achievedRate.value), [1, 1]);
});

test("近煤与核心隔着焦油时先保留同侧可出货的远矿，再核算真实路线", async () => {
  const s = world([graphite]);
  for (const tile of s.tiles.filter((t) => t.x === 11)) Object.assign(tile, { deepFloor: true, floor: "tar" });
  addSite(s, coal, 6, 6, mechanical, 2);
  addSite(s, coal, 15, 12, mechanical, 2);
  const ctx = await context(s);
  const near = planIndustrialRoutes({ ...ctx, demandId: "press-coal", receiver: placement("press", press, 9, 6) });
  assert.equal(near.meetsDemand, true);
  assert.deepEqual(near.bestCandidate.paths[0].outlet, point(8, 6));
  const c = success(solveIndustrialPlan(ctx));
  assert.deepEqual(c.routes[0].paths[0].outlet, point(17, 12));
  assert.ok(c.layout.placements.every((p) => p.position.x > 11));
  assert.equal(c.targets[0].achievedRate.value, 2 / 3);
});

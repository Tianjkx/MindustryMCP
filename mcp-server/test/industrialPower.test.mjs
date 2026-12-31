import assert from "node:assert/strict";
import test from "node:test";
import { computeIndustrialDemand } from "../dist/planning/industrialDemand.js";
import { assessIndustrialPower } from "../dist/planning/industrialPower.js";

const generator = "combustion-generator";
const smelter = "silicon-smelter";
const node = "power-node";
const recipeId = "block:combustion-generator/generate-power";
const known = (value) => ({ state: "known", value, unit: "item/s", reasonCodes: [] });

function recipe(block) {
  const fuel = block === generator;
  const item = (name, value, role = "recipe_input") => ({
    resourceId: name === null ? null : "item:" + name, type: "item", value, unit: "item",
    basis: role === "build_cost" ? "perStructure" : role === "fuel_or_ammo" ? "perFuelCycle" : "perCraft",
    role, optional: false,
  });
  const power = { resourceId: "power:electricity", type: "power", value: 30, unit: "power/s",
    basis: "perSecond", role: "recipe_input", optional: false };
  // 保留两项原生动态检查，以及不能当作额定功率的显示值。
  const output = fuel ? { ...power, value: 1 } : item("silicon", 1);
  return {
    capabilities: { source: "vanilla-v8" }, resource: { id: output.resourceId }, planetScope: "serpulo",
    producers: [{
      id: fuel ? recipeId : "block:silicon-smelter/craft", producer: block,
      producerClass: fuel ? "ConsumeGenerator" : "GenericCrafter", status: fuel ? "conditional" : "verified",
      conditions: fuel ? ["燃料与效率"] : [], metadata: {
        source: fuel ? "consumeGenerator" : "recipe", block, planetScope: "serpulo",
        ...(fuel ? { itemDurationTicks: "120" } : { craftTimeTicks: "40" }),
      },
      craftTime: fuel ? null : { value: 40, unit: "ticks", basis: "perCraft" }, craftTimeSeconds: fuel ? null : 40 / 60,
      inputs: fuel ? [item(null, null, "fuel_or_ammo"), item(null, null, "fuel_or_ammo")]
        : [item("coal", 1), item("sand", 2), power],
      outputs: [{ ...output, role: null, outputMode: "co_product" }], buildCost: [item("copper", 25, "build_cost")],
    }],
  };
}

function request() {
  return {
    schemaVersion: 1, requestId: "silicon",
    snapshotRef: {
      schemaVersion: 1, snapshotId: "grid", status: "CURRENT", reasonCodes: [],
      source: { kind: "fixture", fixtureId: "power", fixtureVersion: "1" }, sampledTick: 20,
      mapFingerprint: "map", rulesFingerprint: "rules", gameVersion: "160.9", contentDataDigest: "content",
    },
    operatingCondition: {
      id: "dry", miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E",
      continuousCoreAcceptance: true,
    },
    targets: [{
      id: "target", resourceId: "item:silicon", coreFacilityId: "core",
      targetRate: { numerator: 36, denominator: 30, unit: "item/s" }, allowedDrillBlockIds: ["mechanical-drill"],
    }],
    materialBudgets: [], maxAdditionalFootprintTiles: { kind: "bounded", value: 200 }, buildCostMultiplier: 1,
    rankingProfile: { profileId: "meet_target_balanced_v2", profileVersion: "2" },
    recipeFacts: [smelter, generator].map((blockId) => ({
      blockId, response: recipe(blockId), timeScale: 1, evidenceRef: "native/" + blockId,
    })),
    coalFuel: { recipeId, resourceId: "item:coal", value: 1, unit: "item", basis: "perFuelCycle",
      conditionsVerified: true, evidenceRef: "coal" },
    generatorPower: { recipeId, snapshotId: "grid", source: "PowerGenerator.powerProduction",
      value: 1, unit: "power/tick", evidenceRef: "native/rated" },
  };
}

const profile = (block) => ({
  block, size: block === smelter ? 2 : 1, connectedPower: true, insulated: false, conductivePower: false,
  consumesPower: block === smelter, outputsPower: block === generator,
  node: block === node ? { laserRange: 6, maxNodes: 3, sameBlockConnection: false, autolink: true, linksUsed: 0 } : null,
  ...(block === smelter ? { powerUsagePerTick: 0.5 } : {}),
  ...(block === generator ? { coalEfficiency: 1 } : {}),
});

function planned(demand) {
  const placements = [
    { id: "generator-1", block: generator, x: 4, y: 10 },
    { id: "generator-2", block: generator, x: 15, y: 10 },
    { id: "furnace", block: smelter, x: 10, y: 15 },
    { id: "node", block: node, x: 10, y: 10 },
  ];
  const routes = ["generator-1-coal", "generator-2-coal", "smelter-coal"].map((demandId, i) => ({
    demandId, drillIds: ["drill-" + i], beltTiles: [{ x: placements[i].x, y: placements[i].y - 1 }],
    deliveredRate: known(i === 2 ? 1.5 : 0.5), evidenceRef: "route/" + i,
  }));
  return {
    mode: "planned", team: "sharded", snapshotRef: structuredClone(demand.snapshotRef),
    grid: {
      sampledTick: 20, team: "sharded", scanComplete: true, graphCount: 0,
      powerBlocks: [generator, smelter, node].map(profile), powerNetworks: [],
      unconnectedPowerBuildings: [], suspectedSplits: [],
    },
    placements, links: placements.slice(0, 3).map(({ id }) => ({ from: "node", to: id })),
    insulation: { complete: true, tiles: [] },
    coalRoutes: routes, drills: routes.map(({ demandId, drillIds }, i) => ({
      drillId: drillIds[0], drillBlockId: "mechanical-drill", demandId, resourceId: "item:coal",
      effectiveOreTiles: [{ x: 20 + i, y: 5 }], nativeMultiplier: 1, baseTicks: i === 2 ? 40 : 120,
      hardnessTicksPerHardness: 0, hardness: 1,
    })),
  };
}

test("对接 CMP 的双重燃料检查，独立煤电和硅炉峰值逐项计算，规划结论与实测分开", () => {
  const demand = computeIndustrialDemand(request());
  const evidence = planned(demand);
  const result = assessIndustrialPower(demand, evidence);
  assert.equal(result.status, "met", JSON.stringify(result.issues));
  assert.equal(result.mode, "planned");
  assert.deepEqual(result.generators.map((g) => [g.id, g.requiredCoalPerSec, g.stablePowerPerSec]),
    [["generator-1", 0.5, 60], ["generator-2", 0.5, 60]]);
  const [component] = result.components;
  assert.equal(component.powerUnit, "power/s");
  assert.deepEqual([component.ratedPower, component.stablePower, component.existingPeak, component.newPeak,
    component.margin, component.observed], [120, 120, 0, 30, 90, null]);
});

const demand = computeIndustrialDemand(request());
const byId = (evidence, id) => evidence.placements.find((p) => p.id === id);
const graph = (evidence) => evidence.grid.powerNetworks[0];
const physical = (evidence, id) => graph(evidence).coordinates.find((p) => p.buildingId === byId(evidence, id).buildingId);

function frame(produced, needed, deltaTicks = 3) {
  return {
    powerUnit: "power/s", powerFrame: {
      unit: "power/frame", deltaTicks, produced: produced * deltaTicks / 60, needed: needed * deltaTicks / 60,
    },
    powerProducedPerSec: produced, powerNeededPerSec: needed, powerNetPerSec: produced - needed,
  };
}

function member(block, x, y, buildingId, peak = 0) {
  return {
    ...profile(block), x, y, buildingId, enabled: true, timeScale: 1, buildingDelta: 3,
    powerStatus: peak > 0 ? 1 : 0, peakPowerNeededPerSec: peak,
    consumerIndex: null,
    ...(peak > 0 ? { consumesPower: true, powerUsagePerTick: peak / 60 } : {}),
    ...(block === "solar" ? { outputsPower: true } : {}),
    ...(block === generator ? {
      productionEfficiency: 1, powerProducedPerSec: 60, generateTime: 0.5, coalStored: 0, otherFuelStored: 0,
    } : {}),
  };
}

function network(graphId, coordinates, produced, needed) {
  const consumers = coordinates.filter((m) => m.consumesPower);
  consumers.forEach((m, i) => { m.consumerIndex = i; });
  return {
    graphId, ...frame(produced, needed), topologyVerified: true, satisfaction: 1,
    consumerCount: consumers.length, producerCount: coordinates.filter((m) => m.outputsPower).length, batteryCount: 0,
    peakPowerNeededPerSec: coordinates.reduce((sum, m) => sum + m.peakPowerNeededPerSec, 0),
    allCount: coordinates.length, coordinateCount: coordinates.length, coordinatesTruncated: false, coordinates,
  };
}

function observed() {
  const evidence = planned(demand);
  evidence.mode = "observed";
  evidence.links = [];
  if (process.env.INDUSTRIAL_POWER_SAMPLE) {
    // 可直接接收 IndustrialPowerSelfCheck --sample 的原始 JSON，默认单跑不依赖 Java 构建目录。
    evidence.grid = JSON.parse(process.env.INDUSTRIAL_POWER_SAMPLE);
  } else {
    const members = evidence.placements.map((p, i) => member(p.block, p.x, p.y, 10 + i, p.block === smelter ? 30 : 0));
    members[3].node = { ...members[3].node, maxNodes: 10, linksUsed: 4 };
    members.push(member(smelter, 10, 5, 20, 30));
    evidence.grid.graphCount = 1;
    evidence.grid.powerNetworks = [network(0, members, 120, 30)];
  }
  for (const p of evidence.placements) {
    p.buildingId = graph(evidence).coordinates.find((m) => m.x === p.x && m.y === p.y).buildingId;
  }
  return evidence;
}

function expectIssue(evidence, code, status = "unmet", plan = demand) {
  const result = assessIndustrialPower(plan, evidence);
  assert.equal(result.status, status, JSON.stringify(result));
  assert.ok(result.issues.some((issue) => issue.code === code), JSON.stringify(result.issues));
  return result;
}

test("同图实物只扣一次已有和新增负载，保留帧电量与同网电压，不改输入", () => {
  const input = observed();
  const before = structuredClone(input);
  const result = assessIndustrialPower(demand, input);
  assert.equal(result.status, "met", JSON.stringify(result.issues));
  const [c] = result.components;
  assert.deepEqual(c.graphIds, [graph(input).graphId]);
  assert.deepEqual([c.ratedPower, c.stablePower, c.existingPeak, c.newPeak, c.margin], [120, 120, 30, 30, 60]);
  assert.deepEqual(c.observed, {
    frame: graph(input).powerFrame, produced: 120, needed: 30, satisfaction: 1,
    smelters: [{ id: "furnace", powerStatus: 1 }],
  });
  assert.deepEqual(input, before);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});

test("同一台设备在四个帧步长下实际功率不变，拒绝直接把帧电量乘 60", () => {
  for (const delta of [0.5, 1, 2, 3]) {
    const e = observed();
    Object.assign(graph(e), frame(120, 30, delta));
    for (const m of graph(e).coordinates) m.buildingDelta = delta;
    const result = assessIndustrialPower(demand, e);
    assert.equal(result.status, "met");
    assert.equal(result.components[0].margin, 60);
    if (delta !== 1) {
      graph(e).powerProducedPerSec *= delta;
      expectIssue(e, "POWER_READING_UNKNOWN", "unknown");
    }
  }
});

test("预排可按选址自动连接，指定断线则不自动补图", () => {
  const e = planned(demand);
  e.links = "auto";
  const result = assessIndustrialPower(demand, e);
  assert.equal(result.status, "met");
  assert.equal(result.links.length, 3);
  e.links = result.links.slice(1);
  const split = expectIssue(e, "DISCONNECTED");
  assert.equal(split.components.length, 2);
  e.links = "auto";
  byId(e, "generator-1").x = 1;
  e.coalRoutes[0].beltTiles[0].x = 1;
  expectIssue(e, "AUTO_LINK_INCOMPLETE", "unknown");
});

test("偶数占地、相切和超距按激光圆与建筑碰撞盒判定", () => {
  const e = planned(demand);
  // x=4 的 2×2 炉右边距节点 4.5 格，不能按锚点距离 6 格拒收。
  Object.assign(byId(e, "furnace"), { x: 4, y: 9 });
  const limits = e.grid.powerBlocks.find((b) => b.block === node).node;
  byId(e, "generator-1").x = 6;
  byId(e, "generator-2").x = 14;
  e.coalRoutes[0].beltTiles[0].x = 6;
  e.coalRoutes[1].beltTiles[0].x = 14;
  limits.laserRange = 4.6;
  assert.equal(assessIndustrialPower(demand, e).status, "met");
  limits.laserRange = 4.5;
  expectIssue(e, "OUT_OF_RANGE");
  const far = planned(demand);
  byId(far, "generator-1").x = 3;
  expectIssue(far, "OUT_OF_RANGE");
});

test("绝缘墙按原生逐格射线判定，缺遮挡证据不放行", () => {
  const e = planned(demand);
  e.insulation.tiles.push({ x: 10, y: 13 });
  expectIssue(e, "INSULATED");
  e.insulation.tiles[0].x++;
  assert.equal(assessIndustrialPower(demand, e).status, "met");
  e.insulation.complete = false;
  expectIssue(e, "INSULATION_UNKNOWN", "unknown");
});

test("源节点、目标节点都扣槽，已有连接占用和重复边不能忽略", () => {
  const e = planned(demand);
  e.grid.powerBlocks.find((b) => b.block === node).node.maxNodes = 2;
  expectIssue(e, "NODE_FULL");
  const duplicate = planned(demand);
  duplicate.links.push(duplicate.links[0]);
  expectIssue(duplicate, "INVALID_LINK");
  const existing = planned(demand);
  const old = member(node, 10, 6, 8);
  old.node.linksUsed = old.node.maxNodes;
  existing.grid.graphCount = 1;
  existing.grid.powerNetworks.push(network(8, [old], 0, 0));
  existing.grid.powerBlocks.find((b) => b.block === node).node.maxNodes = 4;
  existing.links.push({ from: "node", to: "existing:8" });
  expectIssue(existing, "NODE_FULL");
});

test("两个节点可按目标节点的较长射程接线，仍受发起端同类限制", () => {
  const e = planned(demand);
  const large = { ...profile(node), block: "power-node-large", size: 2 };
  large.node.laserRange = 15;
  e.grid.powerBlocks.push(large);
  e.placements.push({ id: "large", block: large.block, x: 21, y: 10 });
  e.links[1].from = "large";
  e.links.push({ from: "node", to: "large" });
  assert.equal(assessIndustrialPower(demand, e).status, "met");
  e.grid.powerBlocks.find((b) => b.block === node).node.sameBlockConnection = true;
  expectIssue(e, "INVALID_LINK");
});

test("邻接导电不占用激光槽，两个普通硅炉不能互相转供", () => {
  const req = request();
  req.targets[0].targetRate.numerator = 60;
  const two = computeIndustrialDemand(req);
  assert.equal(two.facilities.find((f) => f.id === "smelter").count, 2);
  const e = planned(two);
  e.placements.push({ id: "furnace-2", block: smelter, x: 12, y: 15 });
  expectIssue(e, "DISCONNECTED", "unmet", two);
  Object.assign(byId(e, "furnace-2"), { x: 16, y: 10 });
  const result = assessIndustrialPower(two, e);
  assert.equal(result.status, "met");
  assert.deepEqual([result.components[0].newPeak, result.components[0].margin], [60, 60]);
});

test("预排接入原生旧网按组件去重，包含远端停机负荷，不借用别网发电", () => {
  const e = planned(demand);
  const load = member("old", 2, 4, 3, 91);
  const old = network(7, [member(node, 4, 11, 1), member(node, 15, 11, 2), load], 0, 0);
  e.grid.powerNetworks.push(old, network(8, [member("solar", 35, 0, 4)], 600, 0));
  e.grid.graphCount = 2;
  const result = expectIssue(e, "POWER_BUDGET_EXCEEDED");
  assert.deepEqual(result.components[0].graphIds, [7]);
  assert.deepEqual([result.components[0].existingPeak, result.components[0].margin], [91, -1]);
  load.peakPowerNeededPerSec = old.peakPowerNeededPerSec = 90;
  load.powerUsagePerTick = 1.5;
  const exact = assessIndustrialPower(demand, e);
  assert.equal(exact.status, "met");
  assert.equal(exact.components[0].margin, 0);
  old.peakPowerNeededPerSec = null;
  const unknown = expectIssue(e, "EXISTING_LOAD_UNKNOWN", "unknown");
  assert.equal(unknown.components[0].margin, null);
  assert.equal(unknown.components[0].existingPeak, null);
});

test("原生图 ID 相同也要核实连通，实物断网不能借另一网的结余", () => {
  const e = observed();
  graph(e).topologyVerified = false;
  expectIssue(e, "UNVERIFIED_TOPOLOGY", "unknown");
  const other = observed();
  const gen = physical(other, "generator-2");
  const first = graph(other);
  first.coordinates = first.coordinates.filter((p) => p !== gen);
  first.allCount = first.coordinateCount = first.coordinates.length;
  first.producerCount--;
  Object.assign(first, frame(60, 30));
  other.grid.graphCount++;
  other.grid.powerNetworks.push(network(9, [gen], 60, 0));
  const result = expectIssue(other, "DISCONNECTED");
  assert.equal(result.components.length, 2);
  assert.deepEqual(result.components.map((c) => c.stablePower), [60, 60]);
  other.links.push({ from: "node", to: "generator-2" });
  expectIssue(other, "VIRTUAL_OBSERVED_LINK");
});

test("供煤必须逐机满足满载，钻速与送达能力取较低者，盈余不能跨机借用", () => {
  for (const useDrill of [true, false]) {
    const e = planned(demand);
    e.drills[0].baseTicks = 30;
    e.coalRoutes[0].deliveredRate = known(2);
    if (useDrill) e.drills[1].baseTicks = 121;
    else e.coalRoutes[1].deliveredRate = known(0.5 - 1e-12);
    const result = expectIssue(e, "INSUFFICIENT_COAL");
    assert.equal(result.generators[1].stablePowerPerSec, 0);
  }
});

test("一钻两用、有效矿格重计、冒认供煤钻头和共用生产煤带均不通过", () => {
  const e = planned(demand);
  e.drills[0].drillId = e.drills[1].drillId;
  expectIssue(e, "INVALID_DRILL_ALLOCATION");
  const sameOre = planned(demand);
  sameOre.drills[0].effectiveOreTiles = sameOre.drills[2].effectiveOreTiles;
  expectIssue(sameOre, "INVALID_DRILL_ALLOCATION");
  const wrong = planned(demand);
  wrong.coalRoutes[0].drillIds = wrong.coalRoutes[1].drillIds;
  expectIssue(wrong, "COAL_ROUTE_UNVERIFIED", "unknown");
  for (const other of [1, 2]) {
    const shared = planned(demand);
    shared.coalRoutes[0].beltTiles.push(shared.coalRoutes[other].beltTiles[0]);
    expectIssue(shared, "SHARED_COAL_BELT");
  }
});

test("缺任何一台供料路线、缺用途证据或送达量未知都不能仅凭额定功率放行", () => {
  for (let i = 0; i < 3; i++) {
    const e = planned(demand);
    e.coalRoutes.splice(i, 1);
    expectIssue(e, "COAL_ROUTE_UNVERIFIED", "unknown");
  }
  const e = planned(demand);
  e.coalRoutes[0].deliveredRate = { state: "unknown", value: null, unit: "item/s", reasonCodes: ["ROUTE_UNKNOWN"] };
  expectIssue(e, "COAL_RATE_UNKNOWN", "unknown");
  for (const missing of ["coalFuel", "generatorPower"]) {
    const req = request();
    req[missing] = null;
    const incomplete = computeIndustrialDemand(req);
    expectIssue(planned(incomplete), "GENERATOR_EVIDENCE_UNKNOWN", "unknown", incomplete);
  }
});

test("原生额定值、燃烧周期和倍率动态传递，煤效率只降低出力，不折减满载预留", () => {
  const req = request();
  req.recipeFacts[1].timeScale = 2;
  req.recipeFacts[1].response.producers[0].metadata.itemDurationTicks = "240";
  req.generatorPower.value = 0.75;
  const scaled = computeIndustrialDemand(req);
  const e = planned(scaled);
  e.grid.powerBlocks[0].coalEfficiency = 0.5;
  const result = assessIndustrialPower(scaled, e);
  assert.equal(result.status, "met");
  assert.deepEqual(result.generators.map((g) => [g.ratedPowerPerSec, g.requiredCoalPerSec, g.stablePowerPerSec]),
    [[90, 0.5, 45], [90, 0.5, 45]]);
  delete e.grid.powerBlocks[0].coalEfficiency;
  expectIssue(e, "GENERATOR_EVIDENCE_UNKNOWN", "unknown", scaled);
});

test("停机、无燃料、混料、零效率均不能用另一台的富余补过", () => {
  for (const change of [{ enabled: false }, { generateTime: 0 }, { otherFuelStored: 1 },
    { productionEfficiency: 0 }, { powerProducedPerSec: 0 }]) {
    const e = observed();
    Object.assign(physical(e, "generator-1"), change);
    expectIssue(e, "GENERATOR_INACTIVE");
  }
  const e = observed();
  delete physical(e, "generator-1").productionEfficiency;
  expectIssue(e, "GENERATOR_STATE_UNKNOWN", "unknown");
});

test("只计入已验证的发电下界，低效率、低输出和电池垫付均可能不足", () => {
  const e = observed();
  physical(e, "generator-1").productionEfficiency = 0.25;
  physical(e, "generator-2").powerProducedPerSec = 30;
  const result = expectIssue(e, "POWER_BUDGET_EXCEEDED");
  assert.deepEqual([result.components[0].ratedPower, result.components[0].stablePower, result.components[0].margin],
    [120, 45, -15]);
  const battery = observed();
  Object.assign(graph(battery), frame(15, 30), { batteryStored: 30000, satisfaction: 1 });
  expectIssue(battery, "SUPPLY_BELOW_DEMAND");
});

test("炉内电压和电网满足率独立检查，原生 0.9f 小于精确 9/10", () => {
  for (const value of [0, 0.5, Math.fround(0.9), 0.9]) {
    const e = observed();
    physical(e, "furnace").powerStatus = value;
    expectIssue(e, "LOW_VOLTAGE");
  }
  const next = observed();
  physical(next, "furnace").powerStatus = Math.fround(0.9) + 2 ** -24;
  assert.equal(assessIndustrialPower(demand, next).status, "met");
  const low = observed();
  graph(low).satisfaction = 0.6;
  expectIssue(low, "LOW_SATISFACTION");
  const missing = observed();
  physical(missing, "furnace").powerStatus = null;
  expectIssue(missing, "VOLTAGE_UNKNOWN", "unknown");
});

test("拒绝旧接口缺证、截断、重复成员、断网和未核实的旧负载", () => {
  for (const [mutate, expected] of [
    [(e) => { delete graph(e).powerFrame; }, "EVIDENCE_UNKNOWN"],
    [(e) => { graph(e).coordinateCount++; }, "INCOMPLETE_MEMBERS"],
    [(e) => { graph(e).coordinatesTruncated = true; }, "INCOMPLETE_MEMBERS"],
    [(e) => { graph(e).coordinates[1] = graph(e).coordinates[0]; }, "DUPLICATE_MEMBER"],
    [(e) => { e.grid.graphCount++; }, "INCOMPLETE_GRID"],
    [(e) => { e.grid.scanComplete = false; }, "INCOMPLETE_GRID"],
    [(e) => { e.grid.unconnectedPowerBuildings.push({ x: 0, y: 0 }); }, "INCOMPLETE_GRID"],
    [(e) => { e.grid.suspectedSplits.push({}); }, "INCOMPLETE_GRID"],
    [(e) => { graph(e).peakPowerNeededPerSec = 30; }, "EXISTING_LOAD_UNKNOWN"],
    [(e) => { graph(e).coordinates.find((p) => p.y === 5).peakPowerNeededPerSec = null; }, "EXISTING_LOAD_UNKNOWN"],
    [(e) => { physical(e, "furnace").timeScale = 2; }, "SMELTER_PEAK_MISMATCH"],
    [(e) => { byId(e, "furnace").x++; }, "UNBOUND_MEMBER"],
    [(e) => { delete byId(e, "furnace").buildingId; }, "UNBOUND_MEMBER"],
  ]) {
    const e = observed();
    mutate(e);
    expectIssue(e, expected, "unknown");
  }
});

test("负数、非有限数、错误单位、帧时间或同一快照身份不符时均拒绝推算", () => {
  for (const value of [-1, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
    const e = observed();
    graph(e).powerFrame.deltaTicks = value;
    expectIssue(e, "EVIDENCE_UNKNOWN", "unknown");
  }
  for (const mutate of [
    (e) => { graph(e).powerFrame.unit = "power/tick"; },
    (e) => { graph(e).powerUnit = "power/frame"; },
    (e) => { e.coalRoutes[0].deliveredRate.unit = "item/tick"; },
    (e) => { graph(e).powerProducedPerSec = Infinity; },
    (e) => { graph(e).powerNeededPerSec = -2; },
  ]) {
    const e = observed();
    mutate(e);
    expectIssue(e, "EVIDENCE_UNKNOWN", "unknown");
  }
  for (const mutate of [
    (e) => { e.snapshotRef.snapshotId = "another"; },
    (e) => { e.snapshotRef.mapFingerprint += "x"; },
    (e) => { e.grid.sampledTick++; },
    (e) => { e.grid.team = "crux"; },
  ]) {
    const e = observed();
    mutate(e);
    expectIssue(e, "SNAPSHOT_MISMATCH", "unknown");
  }
});

test("Bridge 来源同时核实快照、信封 tick 和会话，不能混用其他局的供电证据", () => {
  const req = request();
  req.snapshotRef.source = { kind: "bridge", bridgeInstanceId: "fixture", worldSessionId: "A" };
  const live = computeIndustrialDemand(req);
  const e = planned(live);
  expectIssue(e, "SNAPSHOT_MISMATCH", "unknown", live);
  e.session = { worldSessionId: "B", tick: 20 };
  expectIssue(e, "SNAPSHOT_MISMATCH", "unknown", live);
  e.session = { worldSessionId: "A", tick: 19 };
  expectIssue(e, "SNAPSHOT_MISMATCH", "unknown", live);
  e.session.tick++;
  assert.equal(assessIndustrialPower(live, e).status, "met");
});

test("无电力需求的干采保持不适用，硅线缺证不能按零负荷处理", () => {
  const req = request();
  req.targets[0].resourceId = "item:copper";
  req.coalFuel = req.generatorPower = null;
  req.recipeFacts = [];
  assert.equal(assessIndustrialPower(computeIndustrialDemand(req), null).status, "not_applicable");
  expectIssue(null, "EVIDENCE_UNKNOWN", "unknown");
  const missing = structuredClone(demand);
  delete missing.peakPowerDemand;
  expectIssue(planned(missing), "DEMAND_UNKNOWN", "unknown", missing);
});

test("远端供煤带或错接对方机组不能证明供煤，不能只相信需求 ID", () => {
  const e = planned(demand);
  e.coalRoutes[0].beltTiles = [{ x: 15, y: 11 }];
  expectIssue(e, "COAL_DESTINATION_MISMATCH");
  const other = observed();
  other.coalRoutes[1].beltTiles = [{ x: 20, y: 10 }];
  expectIssue(other, "COAL_DESTINATION_MISMATCH");
});

test("旧网可能自动接入时不能漏算负载，明确接入后按峰值核算", () => {
  const e = planned(demand);
  const old = member(node, 4, 6, 1);
  const load = member("old", 4, 5, 2, 100);
  e.grid.powerNetworks.push(network(3, [old, load], 0, 0));
  e.grid.graphCount = 1;
  expectIssue(e, "AUTO_LINK_UNCERTAIN", "unknown");
  e.insulation.tiles.push({ x: 4, y: 8 });
  assert.equal(assessIndustrialPower(demand, e).status, "met");
  e.insulation.tiles = [];
  e.links.push({ from: "existing:1", to: "generator-1" });
  expectIssue(e, "POWER_BUDGET_EXCEEDED");
});

test("新增需求需与本局原生硅炉用电吻合，既有名册不能小于实测负荷", () => {
  const altered = structuredClone(demand);
  altered.peakPowerDemand.value = 1;
  expectIssue(planned(altered), "SMELTER_PEAK_MISMATCH", "unknown", altered);
  const e = observed();
  Object.assign(graph(e), frame(120, 100));
  expectIssue(e, "EXISTING_LOAD_UNKNOWN", "unknown");
  const overloaded = observed();
  const limits = physical(overloaded, "node").node;
  limits.linksUsed = limits.maxNodes + 1;
  expectIssue(overloaded, "NODE_FULL");
});

test("三炉 47 FPS 按原生消费顺序复算单精度帧电量，保留未取整的实测值和设计峰值", () => {
  const e = observed();
  const delta = Math.fround(60 / 47);
  const needed = Math.fround(1.5 * delta);
  if (process.env.INDUSTRIAL_POWER_FRACTIONAL) {
    e.grid = JSON.parse(process.env.INDUSTRIAL_POWER_FRACTIONAL);
    for (const p of e.placements) {
      p.buildingId = graph(e).coordinates.find((m) => m.x === p.x && m.y === p.y).buildingId;
    }
  } else {
    const g = graph(e);
    g.coordinates.push({ ...member(smelter, 6, 14, 29, 30), consumerIndex: 2 });
    g.allCount = g.coordinateCount = g.coordinates.length;
    g.consumerCount++;
    g.peakPowerNeededPerSec = 90;
    for (const m of g.coordinates) m.buildingDelta = delta;
    g.powerFrame = { unit: "power/frame", deltaTicks: delta, produced: 2 * delta, needed };
    g.powerNeededPerSec = needed * 60 / delta;
    g.powerNetPerSec = 120 - g.powerNeededPerSec;
  }
  const result = assessIndustrialPower(demand, e);
  assert.equal(result.status, "met", JSON.stringify(result.issues));
  const [c] = result.components;
  assert.deepEqual([c.existingPeak, c.newPeak, c.margin], [60, 30, 30]);
  assert.equal(c.observed.needed, needed * 60 / delta);
  assert.ok(c.observed.needed > 90);
  // 仅增加一个原生 float 步长，已超过这份名册允许的帧电量。
  graph(e).powerFrame.needed += 2 ** -23;
  graph(e).powerNeededPerSec = graph(e).powerFrame.needed * 60 / delta;
  graph(e).powerNetPerSec = 120 - graph(e).powerNeededPerSec;
  expectIssue(e, "EXISTING_LOAD_UNKNOWN", "unknown");
});

test("旧炉假零峰值、分类计数错误、重复消费序号均不得证明余量", () => {
  for (const change of [
    (g, old) => { old.peakPowerNeededPerSec = 0; g.peakPowerNeededPerSec = 30; },
    (g, old) => { old.consumerIndex = g.coordinates.find((p) => p.y === 15).consumerIndex; },
    (g) => { g.producerCount--; },
    (g) => { g.consumerCount--; },
  ]) {
    const e = observed();
    change(graph(e), graph(e).coordinates.find((m) => m.y === 5));
    expectIssue(e, "EXISTING_LOAD_UNKNOWN", "unknown");
  }
});

test("机组煤带中途经过目标但终点另有所属，不能当作独立交付", () => {
  const e = planned(demand);
  e.coalRoutes[0].beltTiles.push({ x: 4, y: 8 });
  expectIssue(e, "COAL_DESTINATION_MISMATCH");
});

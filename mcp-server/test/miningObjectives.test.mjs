import assert from "node:assert/strict";
import test from "node:test";
import { RankingResultSchema } from "../dist/planning/contracts.js";
import { resolveMiningObjective } from "../dist/planning/industrialDemand.js";
import { compareMiningScores, rankMiningEvaluation } from "../dist/planning/miningEvaluator.js";
import { rankWholeClusterCandidates, selectMiningCluster } from "../dist/planning/miningObjectives.js";

const resourceId = "item:coal";
const coreFacilityId = "core-west";
const poolId = "pool-west";
const snapshotId = "frozen-map";
const freezeId = "frame-12";
const requestId = "coal-store";
const xy = (x, y) => ({ x, y });
const bounded = (value) => ({ kind: "bounded", value });
const known = (value) => ({ state: "known", value, unit: "item/s", reasonCodes: [] });
const capacity = (nominalRate, reservedRate = 0) => ({
  nominalRate, reservedRate, unit: "item/s", evidenceRef: "native/capacity",
});
const forecast = (upperBound, coveredTicks = 6600) => ({ upperBound, coveredTicks, evidenceRef: "estimate/upper" });
const quota = { numerator: 3, denominator: 1, unit: "item/s" };

function request() {
  return {
    schemaVersion: 1, requestId, purpose: "core", coreFacilityId, resourceId, seedTile: xy(2, 2),
    allowedDrillBlockIds: ["mechanical-drill", "pneumatic-drill"],
    snapshotRef: {
      schemaVersion: 1, snapshotId, source: { kind: "fixture", fixtureId: "mine", fixtureVersion: "1" },
      status: "CURRENT", sampledTick: 12, rulesFingerprint: "rules", mapFingerprint: "map",
      contentDataDigest: "content", gameVersion: "v8-160.9", reasonCodes: [],
    },
    operatingCondition: {
      id: "dry", miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E",
      continuousCoreAcceptance: true,
    },
    materialBudgets: ["item:copper", "item:lead"].map((materialId) => ({ materialId, limit: bounded(100) })),
    maxAdditionalFootprintTiles: bounded(100),
  };
}

// 左侧 9 格，右上 12 格仅与 (8,2) 斜接，左上还有一格断开的煤。甲钻足迹内混入一格铅。
function view() {
  const width = 14, height = 9;
  const tiles = Array.from({ length: width * height }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    const coal = (y === 2 && x >= 2 && x <= 8) || (y === 3 && [2, 4].includes(x))
      || (x >= 9 && x <= 11 && y >= 3 && y <= 6) || (x === 0 && y === 6);
    const oreName = coal ? "coal" : x === 3 && y === 3 ? "lead" : null;
    return { x, y, oreName, oreHardness: oreName ? 1 : null };
  });
  function site(drillId, x, y, baseTicks = 60, ore = "coal") {
    const effectiveOreTiles = tiles.filter((t) => t.x >= x && t.x <= x + 1 && t.y >= y && t.y <= y + 1
      && t.oreName === ore).map((p) => xy(p.x, p.y));
    return {
      drillId, x, y, size: 2, drillBlockId: baseTicks === 60 ? "mechanical-drill" : "pneumatic-drill",
      native: {
        resourceId: "item:" + ore, effectiveOreTiles, effectiveOreCount: effectiveOreTiles.length, nativeMultiplier: 1,
        hardness: 1, baseTicks, hardnessTicksPerHardness: 0, evidenceRef: "native/" + drillId,
      },
    };
  }
  return {
    snapshotRef: request().snapshotRef, freezeId, worldWidth: width, worldHeight: height,
    bounds: { x: 0, y: 0, width, height }, regionTruncated: false, tiles,
    drillSites: [
      site("a", 2, 2), site("b", 4, 2), site("c", 6, 2, 40),
      site("across", 8, 2), site("rich", 9, 3), site("far", 0, 6),
      site("wrong", 3, 3, 40, "lead"), { ...site("unproven", 3, 2), native: null },
    ],
  };
}

function candidate(candidateId, drillIds = ["a"], amount = 10, area = 8) {
  return {
    candidateId, requestId, snapshotId, freezeId, drillIds,
    legality: { status: "valid", evidenceRef: "layout/" + candidateId },
    newConstruction: [{ materialId: "item:copper", amount, unit: "item" }], additionalFootprintTiles: area,
    transport: {
      candidateId, snapshotId, freezeId, basis: "joint_capacity_after_reservations",
      coreFacilityId, resourceId, poolId, evidenceRef: "joint/" + candidateId,
      sources: drillIds.map((drillId) => ({ drillId, receivePortId: "north", deliveredRate: known(3) })),
    },
    plannedInbound: forecast(330 * drillIds.length),
  };
}

function round(...candidates) {
  return {
    core: {
      snapshotId, freezeId, coreFacilityId, poolId, resourceId, storageCapacity: 1000,
      inventory: { [resourceId]: 100, "item:copper": 200, "item:lead": 20 },
      receivePorts: [{ receivePortId: "north", capacity: capacity(8, 2) }, { receivePortId: "east", capacity: capacity(3) }],
      capacity: capacity(7, 1), existingInbound: forecast(0),
    },
    candidates, search: { stopReason: "budget_exhausted" }, reservations: [], assignedDrillIds: [],
  };
}

const rank = (batch, input = request(), snapshot = view()) => rankWholeClusterCandidates(input, snapshot, batch);
const row = (report, id) => report.evaluations.find((r) => r.candidateId === id);
const ids = (report) => report.ranked.map((key) => key.candidateId);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

// 在 y=4 用一行煤连接上下两组气动钻位。每台钻占 2×2，单格矿紧邻连接带。
function pneumaticMine(lines, order) {
  const input = request();
  input.seedTile = xy(2, 4);
  input.materialBudgets.push({ materialId: "item:graphite", limit: bounded(100) });
  const width = 4 + 2 * lines[0].counts.length, height = 9;
  const tiles = Array.from({ length: width * height }, (_, i) => ({
    x: i % width, y: Math.floor(i / width), oreName: null, oreHardness: null,
  }));
  const coal = ({ x, y }) => Object.assign(tiles[y * width + x], { oreName: "coal", oreHardness: 2 });
  for (let x = 2; x < width - 2; x++) coal(xy(x, 4));
  const drillSites = [];
  const candidates = lines.map(({ id, counts, copper, area, inbound }, line) => {
    const drills = counts.map((count, i) => {
      const x = 2 + 2 * i, y = line ? 5 : 2;
      const effectiveOreTiles = count === 1 ? [xy(x, line ? 5 : 3)]
        : [xy(x, y), xy(x + 1, y), xy(x, y + 1), xy(x + 1, y + 1)];
      effectiveOreTiles.forEach(coal);
      const drillId = id + "-" + (order?.[i] ?? i);
      drillSites.push({
        drillId, x, y, size: 2, drillBlockId: "pneumatic-drill",
        native: { resourceId, effectiveOreTiles, effectiveOreCount: count, nativeMultiplier: 1,
          hardness: 2, baseTicks: 400, hardnessTicksPerHardness: 50, evidenceRef: "native/" + drillId },
      });
      return drillId;
    });
    const c = candidate(id, drills, copper, area);
    c.newConstruction.push({ materialId: "item:graphite", amount: 40, unit: "item" });
    c.transport.sources.forEach((s, i) => { s.deliveredRate = known(counts[i] * 0.12); });
    c.plannedInbound = forecast(inbound);
    return c;
  });
  const batch = round(...candidates);
  batch.core.inventory["item:graphite"] = 100;
  const snapshot = { snapshotRef: input.snapshotRef, freezeId, worldWidth: width, worldHeight: height,
    bounds: { x: 0, y: 0, width, height }, regionTruncated: false, tiles, drillSites };
  return { batch, evaluate: () => rank(batch, input, snapshot) };
}

const tenDrills = () => pneumaticMine([{ id: "ten", counts: Array(10).fill(4), copper: 100, area: 50, inbound: 528 }]);

test("十钻各 0.48，入口净余 4.8、共池净余 6、整窗上界 528 可恰好满供", () => {
  const { batch, evaluate } = tenDrills();
  for (const [port, pool] of [[capacity(4.8), capacity(6)], [capacity(5), capacity(6)], [capacity(5, 0.2), capacity(6, 1.2)]]) {
    batch.core.receivePorts[0].capacity = port;
    batch.core.capacity = pool;
    const report = evaluate();
    const { physical } = row(report, "ten");
    assert.deepEqual(physical.reasonCodes, []);
    assert.deepEqual([report.bestCandidateId, physical.supplyRate, physical.fullSupplyRate], ["ten", 4.8, 4.8]);
    assert.deepEqual([physical.inventory.requiredTicks, physical.inventory.remaining, physical.inventory.inboundUpperBound],
      [6600, 900, 528]);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  }
});

test("十钻分口仍须扣旧线并合计共池，微超、上界 527 或入库恰满均拒绝", () => {
  const { batch, evaluate } = tenDrills();
  const [c] = batch.candidates;
  c.transport.sources.slice(5).forEach((s) => { s.receivePortId = "east"; });
  batch.core.receivePorts[0].capacity = capacity(2.5, 0.1);
  batch.core.receivePorts[1].capacity = capacity(3, 0.6);
  batch.core.capacity = capacity(5, 0.2);
  batch.core.existingInbound = forecast(371);
  assert.equal(evaluate().bestCandidateId, "ten");
  const reject = (reason) => {
    const report = evaluate();
    assert.equal(report.bestCandidateId, null);
    assert.deepEqual(row(report, "ten").physical.reasonCodes, [reason]);
  };
  c.transport.sources.forEach((s) => { s.receivePortId = "north"; });
  batch.core.receivePorts[0].capacity = capacity(4.79);
  reject("DESTINATION_CAPACITY_EXCEEDED");
  c.transport.sources.slice(5).forEach((s) => { s.receivePortId = "east"; });
  batch.core.receivePorts[0].capacity = capacity(2.4, 1e-17);
  reject("DESTINATION_CAPACITY_EXCEEDED");
  batch.core.receivePorts[0].capacity = capacity(2.4);
  for (const limit of [capacity(4.79), capacity(4.799999999999999), capacity(5, 0.20000000000000004)]) {
    batch.core.capacity = limit;
    reject("DESTINATION_CAPACITY_EXCEEDED");
  }
  batch.core.capacity = capacity(4.8);
  c.plannedInbound = forecast(527);
  reject("INBOUND_BOUND_INCONSISTENT");
  c.plannedInbound = forecast(528);
  batch.core.existingInbound = forecast(372);
  reject("INVENTORY_MARGIN_INSUFFICIENT");
});

test("同簇四钻十格均为 1.2，换钻 ID 和候选顺序后仍优先省铜省地", () => {
  for (const order of [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2]]) {
    const { batch, evaluate } = pneumaticMine([
      { id: "saving", counts: [1, 1, 4, 4], copper: 80, area: 24, inbound: 134 },
      { id: "costly", counts: [1, 4, 4, 1], copper: 90, area: 34, inbound: 134 },
    ], order);
    const report = evaluate();
    assert.deepEqual(ids(report), ["saving", "costly"]);
    assert.deepEqual(report.ranked.map((k) => [k.fullSupplyRate, k.coveredOreTiles]), [[1.2, 10], [1.2, 10]]);
    assert.ok(report.ranked[0].cost < report.ranked[1].cost);
    batch.candidates.reverse();
    for (const c of batch.candidates) {
      c.drillIds.reverse();
      c.transport.sources.reverse();
    }
    assert.deepEqual(evaluate().ranked, report.ranked);
  }
});

test("小数倍率按原生因子精算整窗和入口，邻近值不能替代原单钻回包", () => {
  const snapshot = view();
  Object.assign(snapshot.drillSites[0].native, { nativeMultiplier: 0.55, baseTicks: 990 });
  const batch = round(candidate("decimal"));
  const [c] = batch.candidates;
  const single = 60 * 3 * 0.55 / 990;
  const selected = selectMiningCluster(request(), snapshot);
  assert.equal(selected.eligibleDrills[0].supplyRate, single);
  c.transport.sources[0].deliveredRate = known(single);
  c.plannedInbound = forecast(11);
  batch.core.receivePorts[0].capacity = capacity(0.3, 0.2);
  assert.equal(rank(batch, request(), snapshot).bestCandidateId, "decimal");
  c.transport.sources[0].deliveredRate = known(0.1);
  assert.deepEqual(row(rank(batch, request(), snapshot), "decimal").physical.reasonCodes, ["FULL_SUPPLY_MISMATCH"]);
});

test("循环小数 1/3 与 2/3 合计恰为 1，整窗按 tick 向上取整，不能凭尾差挤占旧线", () => {
  const snapshot = view();
  snapshot.drillSites[0].native.baseTicks = 540;
  snapshot.drillSites[1].native.baseTicks = 270;
  const c = candidate("thirds", ["a", "b"]);
  const batch = round(c);
  c.transport.sources[0].deliveredRate = known(1 / 3);
  c.transport.sources[1].deliveredRate = known(2 / 3);
  batch.core.existingInbound = forecast(0, 6624);
  const evaluate = (windowMode) => row(rank(batch, { ...request(), windowMode }, snapshot), "thirds").physical;
  batch.core.capacity = capacity(1);
  c.plannedInbound = forecast(110, 6624);
  assert.equal(evaluate("exact").fullSupplyRate, 1);
  assert.deepEqual(evaluate("frame").reasonCodes, ["INBOUND_BOUND_INCONSISTENT"]);
  c.plannedInbound = forecast(111, 6624);
  assert.equal(evaluate("frame").fullSupplyRate, 1);
  batch.core.capacity = capacity(1, 5e-17);
  assert.deepEqual(evaluate("frame").reasonCodes, ["DESTINATION_CAPACITY_EXCEEDED"]);
});

test("合计展示值相同仍按真实微增量排序，超过运力或整窗上界一丝也拒绝", () => {
  const snapshot = view();
  snapshot.drillSites[1].native.nativeMultiplier = 1e-20;
  snapshot.drillSites[2].native.nativeMultiplier = 2e-20;
  const batch = round(candidate("base"), candidate("low", ["a", "b"]), candidate("high", ["a", "c"]));
  const selected = selectMiningCluster(request(), snapshot);
  for (const c of batch.candidates) {
    for (const s of c.transport.sources) {
      s.deliveredRate = known(selected.eligibleDrills.find((d) => d.drillId === s.drillId).supplyRate);
    }
  }
  const evaluate = () => rank(batch, request(), snapshot);
  const report = evaluate();
  assert.deepEqual(report.ranked.map((k) => k.fullSupplyRate), [3, 3, 3]);
  assert.deepEqual(ids(report), ["high", "low", "base"]);
  batch.candidates.reverse();
  batch.core.capacity = capacity(3);
  assert.deepEqual(ids(evaluate()), ["base"]);
  batch.core.capacity = capacity(6);
  batch.candidates.forEach((c) => { c.plannedInbound = forecast(330); });
  const limited = evaluate();
  assert.deepEqual(ids(limited), ["base"]);
  assert.deepEqual(row(limited, "high").physical.reasonCodes, ["INBOUND_BOUND_INCONSISTENT"]);
});

test("四邻只认种子簇，按原生主导矿及足迹内全部有效格归属，邻矿再富也不能挪用", () => {
  const snapshot = view();
  const cluster = selectMiningCluster(request(), snapshot);
  assert.equal(cluster.oreTiles.length, 9);
  assert.deepEqual(cluster.eligibleDrills.map((d) => [d.drillId, d.supplyRate, d.effectiveOreTiles.length]),
    [["a", 3, 3], ["b", 3, 3], ["c", 3, 2]]);
  assert.deepEqual(cluster.rejectedDrills.map((d) => [d.drillId, d.reasonCode]), [
    ["across", "OUTSIDE_CLUSTER"], ["far", "OUTSIDE_CLUSTER"], ["rich", "OUTSIDE_CLUSTER"],
    ["unproven", "NATIVE_ORE_UNKNOWN"], ["wrong", "ORE_MISMATCH"],
  ]);
  assert.equal(selectMiningCluster({ ...request(), seedTile: xy(10, 4) }, snapshot).oreTiles.length, 12);
  assert.equal(selectMiningCluster({ ...request(), seedTile: xy(0, 6) }, snapshot).oreTiles.length, 1);
  const restricted = { ...request(), allowedDrillBlockIds: ["mechanical-drill"] };
  assert.deepEqual(selectMiningCluster(restricted, snapshot).eligibleDrills.map((d) => d.drillId), ["a", "b"]);
  const result = rank(round(candidate("borrow", ["rich"]), candidate("cross", ["across"]), candidate("ok")));
  assert.deepEqual(ids(result), ["ok"]);
  assert.equal(row(result, "borrow").physical.status, "invalid");
  snapshot.tiles.reverse();
  snapshot.drillSites.reverse();
  assert.deepEqual(selectMiningCluster(request(), snapshot), cluster);
});

test("裁剪边、缺格、重复、错种子、跨快照与非纯数据拒收，世界真边界保留", () => {
  for (const change of [
    (v) => { v.regionTruncated = true; }, (v) => { v.tiles.pop(); }, (v) => { v.tiles[0] = v.tiles[1]; },
    (v) => { v.tiles[0].x = 14; }, (v) => { v.snapshotRef.snapshotId = "stale"; },
    (v) => { v.snapshotRef.mapFingerprint = "different"; }, (v) => { v.drillSites.push(v.drillSites[0]); },
    (v) => { v.tiles[0] = Object.assign(new (class Tile {})(), v.tiles[0]); },
    (v) => { v.bounds.width = 9; v.tiles = v.tiles.filter((t) => t.x < 9); },
  ]) {
    const snapshot = view();
    change(snapshot);
    assert.throws(() => selectMiningCluster(request(), snapshot), undefined, String(change));
  }
  for (const seedTile of [xy(0, 0), xy(3, 3), xy(14, 0)]) {
    assert.throws(() => selectMiningCluster({ ...request(), seedTile }, view()));
  }
  const edge = view();
  edge.worldWidth = edge.bounds.width = 9;
  edge.tiles = edge.tiles.filter((t) => t.x < 9);
  edge.drillSites = edge.drillSites.filter((d) => d.x <= 7);
  assert.equal(selectMiningCluster(request(), edge).oreTiles.length, 9);
});

test("漏格、重复矿格、错硬度、少报跨簇格、钻位缺外邻均不能证明归属", () => {
  for (const change of [
    (s) => { s.effectiveOreTiles.pop(); }, (s) => { s.effectiveOreTiles.pop(); s.effectiveOreCount--; },
    (s) => { s.effectiveOreTiles[0] = s.effectiveOreTiles[1]; }, (s) => { s.hardness++; },
    (s) => { s.effectiveOreTiles[0] = xy(4, 2); },
  ]) {
    const snapshot = view();
    change(snapshot.drillSites[0].native);
    assert.ok(!selectMiningCluster(request(), snapshot).eligibleDrills.some((d) => d.drillId === "a"));
  }
  const snapshot = view();
  snapshot.drillSites[3].native.effectiveOreTiles.pop();
  snapshot.drillSites[3].native.effectiveOreCount--;
  assert.ok(!selectMiningCluster(request(), snapshot).eligibleDrills.some((d) => d.drillId === "across"));
  snapshot.bounds.height = 5;
  snapshot.tiles = snapshot.tiles.filter((t) => t.y < 5);
  snapshot.drillSites.push({ ...snapshot.drillSites[0], y: 3, drillId: "edge",
    native: { ...snapshot.drillSites[0].native, effectiveOreTiles: [xy(2, 3)], effectiveOreCount: 1 } });
  assert.ok(!selectMiningCluster(request(), snapshot).eligibleDrills.some((d) => d.drillId === "edge"));
});

test("同快照旧 J 选达标低耗，整矿优先满供增产，旧榜、新榜和候选预算互不混用", () => {
  const batch = round(candidate("small"), candidate("large", ["a", "b"], 70, 18));
  const before = structuredClone(batch);
  const report = rank(batch);
  assert.deepEqual(ids(report), ["large", "small"]);
  assert.equal(report.bestCandidateId, "large");
  assert.deepEqual(batch, before);
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  const fixed = { ...request(), targetRate: quota };
  const objective = resolveMiningObjective(fixed);
  const scored = batch.candidates.map(({ candidateId, newConstruction, additionalFootprintTiles, drillIds }) => {
    const deliveredRate = known(drillIds.length * 3);
    const ranking = rankMiningEvaluation({
      evaluationId: candidateId, feasibility: { status: "valid", reasonCodes: [], affectedFacilityIds: [] },
      unknownReasons: [], production: { Qin: deliveredRate }, costs: { newConstruction },
      space: { additionalFootprintTiles: { state: "known", value: additionalFootprintTiles, unit: "tile", reasonCodes: [] } },
    }, objective.ranking);
    assert.equal(ranking.score, row(report, candidateId).ranking.cost);
    return { candidateId, deliveredRate, ranking };
  });
  assert.equal(scored.sort(compareMiningScores)[0].candidateId, "small");
  assert.equal(RankingResultSchema.safeParse(row(report, "small").ranking).success, false);
  assert.throws(() => rank(batch, fixed));
  assert.throws(() => rank(round({ ...candidate("mixed"), ranking: scored[0].ranking })));
  assert.throws(() => rank(round({ ...candidate("budget"), materialBudgets: [] })));
  assert.throws(() => rank(round(candidate("dup"), candidate("dup"))));
});

test("整矿按满供速率、覆盖并集、综合代价、稳定 ID 逐级破同分，固定预算包含未用材料", () => {
  const batch = round(
    candidate("z", ["a"], 20, 10), candidate("a", ["b"], 20, 10),
    candidate("cheap", ["a"], 10, 9), candidate("less-ore", ["c"], 1, 5),
    candidate("more", ["c", "b"], 100, 100),
  );
  const result = rank(batch);
  assert.deepEqual(ids(result), ["more", "cheap", "a", "z", "less-ore"]);
  const first = result.ranked[0];
  assert.deepEqual([first.fullSupplyRate, first.coveredOreTiles], [6, 5]);
  const { materialCostComponent, areaComponent, cost } = row(result, "a").ranking;
  near(materialCostComponent, 0.7 * 0.2 + 0.3 * 0.1);
  near(areaComponent, 0.1);
  near(cost, 0.6 * 0.17 ** 2 + 0.3 * 0.1 ** 2);
  batch.candidates.reverse();
  assert.deepEqual(rank(batch).ranked, result.ranked);
});

test("缺任一已耗材料的正参照或统一面积参照只标未评分，缺实物证据则物理未知", () => {
  const two = candidate("two");
  two.newConstruction.push({ materialId: "item:lead", amount: 8, unit: "item" });
  for (const change of [
    (r) => { r.materialBudgets = []; }, (r) => { r.materialBudgets.pop(); },
    (r) => { r.materialBudgets[1].limit = { kind: "unbounded" }; },
    (r) => { r.maxAdditionalFootprintTiles = { kind: "unbounded" }; },
  ]) {
    const input = request();
    change(input);
    const result = rank(round(two), input);
    const { physical, ranking } = row(result, "two");
    assert.equal(physical.status, "valid");
    assert.equal(physical.fullSupplyRate, 3);
    assert.deepEqual([ranking.status, ranking.cost, ranking.key, result.bestCandidateId], ["unscored", null, null, null]);
    assert.ok(ranking.reasonCodes.length);
  }
  const missing = round(two);
  delete missing.core.inventory["item:lead"];
  assert.equal(row(rank(missing), "two").physical.status, "unknown");
  for (const patch of [{ newConstruction: null }, { additionalFootprintTiles: null }]) {
    assert.equal(row(rank(round({ ...two, ...patch })), "two").physical.status, "unknown");
  }
  const zero = request();
  zero.materialBudgets = [];
  const free = { ...candidate("free"), newConstruction: [] };
  assert.equal(row(rank(round(free), zero), "free").ranking.materialCostComponent, 0);
});

test("真实建材库存和硬预算逐项先验，非法布局、超限和重复账目不会混入可评分候选", () => {
  for (const change of [
    (r, b) => { r.materialBudgets[0].limit.value = 0; }, (r, b) => { r.materialBudgets[0].limit.value = 9; },
    (r, b) => { r.maxAdditionalFootprintTiles.value = 7; }, (r, b) => { b.core.inventory["item:copper"] = 9; },
    (r, b) => { b.candidates[0].legality.status = "invalid"; },
  ]) {
    const input = request(), batch = round(candidate("bad"));
    change(input, batch);
    const result = rank(batch, input);
    assert.deepEqual(ids(result), []);
    assert.equal(row(result, "bad").physical.status, "invalid");
  }
  const bad = candidate("dup");
  bad.newConstruction.push(bad.newConstruction[0]);
  assert.throws(() => rank(round(bad)));
});

test("一个供给只计一次，不给跨用途复用、重名或重叠足迹补产量", () => {
  const batch = round(candidate("taken"), candidate("good", ["b"]), candidate("dup", ["b", "b"]));
  batch.assignedDrillIds = ["a"];
  const result = rank(batch);
  assert.deepEqual(ids(result), ["good"]);
  assert.equal(row(result, "taken").physical.status, "invalid");
  assert.equal(row(result, "dup").physical.status, "invalid");
  const snapshot = view();
  snapshot.drillSites.push({ ...snapshot.drillSites[0], drillId: "alias", drillBlockId: "pneumatic-drill" });
  const conflict = rank(round(candidate("overlap", ["a", "alias"])), request(), snapshot);
  assert.equal(row(conflict, "overlap").physical.status, "invalid");
  assert.equal(row(conflict, "overlap").physical.supplyRate, null);
  assert.equal(row(conflict, "overlap").physical.coveredOreTiles, 3);
  const reused = round(candidate("alias", ["alias"]));
  reused.assignedDrillIds = ["a"];
  assert.deepEqual(ids(rank(reused, request(), snapshot)), []);
});

test("限流后各有正数、共享入口不足或同池合计超限都不是满供，独立口只增加真实余量", () => {
  const batch = round(candidate("both", ["a", "b"]));
  const [a, b] = batch.candidates[0].transport.sources;
  a.deliveredRate = b.deliveredRate = known(2);
  assert.equal(row(rank(batch), "both").physical.status, "invalid");
  a.deliveredRate = known(4);
  assert.deepEqual(ids(rank(batch)), []);
  a.deliveredRate = b.deliveredRate = known(3);
  batch.core.receivePorts[0].capacity = capacity(5, 1);
  assert.deepEqual(ids(rank(batch)), []);
  b.receivePortId = "east";
  assert.deepEqual(ids(rank(batch)), ["both"]);
  batch.core.capacity = capacity(6, 1);
  assert.deepEqual(ids(rank(batch)), []);
  batch.core.capacity = capacity(6 - 1e-10);
  assert.deepEqual(ids(rank(batch)), []);
});

test("原生归属、合法性、联合运力、入口或池容量未证单列未知，持续接收开关不能兜底", () => {
  for (const change of [
    (b, c) => { c.legality.status = "unknown"; }, (b, c) => { c.legality = null; }, (b, c) => { c.transport = null; },
    (b, c) => { c.transport.sources[0].deliveredRate = {
      state: "unknown", value: null, unit: "item/s", reasonCodes: ["CAPACITY_UNKNOWN"],
    }; },
    (b, c) => { c.drillIds[0] = c.transport.sources[0].drillId = "unproven"; },
    (b) => { b.core.capacity = null; }, (b) => { b.core.receivePorts[0].capacity = null; },
  ]) {
    const batch = round(candidate("uncertain"));
    change(batch, batch.candidates[0]);
    const result = rank(batch);
    const { physical, ranking } = row(result, "uncertain");
    assert.equal(physical.status, "unknown", String(change));
    assert.ok(physical.reasonCodes.length);
    assert.deepEqual([physical.fullSupplyRate, ranking.key, result.bestCandidateId], [null, null, null]);
  }
});

test("用途、冻结、实例终点、入口、池或唯一源不符时拒绝拼证据", () => {
  for (const change of [
    (c) => { c.requestId = "other"; }, (c) => { c.freezeId = "late"; }, (c) => { c.snapshotId = "other"; },
    (c) => { c.transport.resourceId = "item:lead"; }, (c) => { c.transport.poolId = "elsewhere"; },
    (c) => { c.transport.coreFacilityId = "other"; }, (c) => { c.transport.sources[0].receivePortId = "missing"; },
    (c) => { c.transport.sources[0].drillId = "c"; }, (c) => { c.transport.sources.pop(); },
    (c) => { c.transport.sources[1] = c.transport.sources[0]; },
  ]) {
    const c = candidate("bad", ["a", "b"]);
    change(c);
    assert.equal(row(rank(round(c)), "bad").physical.status, "invalid", String(change));
  }
  const batch = round(candidate("bad"));
  batch.core.freezeId = "next";
  assert.throws(() => rank(batch));
});

test("整窗预计入库含旧线且须严格小于剩余量，等于 100、超出、未知和提前满仓均不承诺", () => {
  const batch = round(candidate("one"));
  const snapshot = view();
  snapshot.drillSites[0].native.baseTicks = 200;
  batch.candidates[0].transport.sources[0].deliveredRate = known(0.9);
  batch.core.inventory[resourceId] = 900;
  const evaluate = () => row(rank(batch, request(), snapshot), "one").physical;
  for (const [planned, existing, expected] of [
    [99, 0, "valid"], [100, 0, "invalid"], [101, 0, "invalid"], [99, 1, "invalid"],
    [null, 0, "unknown"], [99, null, "unknown"],
  ]) {
    batch.candidates[0].plannedInbound = planned === null ? null : forecast(planned);
    batch.core.existingInbound = existing === null ? null : forecast(existing);
    const physical = evaluate();
    assert.equal(physical.inventory.status, expected);
    assert.equal(physical.status, expected);
    assert.equal(physical.fullSupplyRate, expected === "valid" ? 0.9 : null);
  }
  batch.core.inventory[resourceId] = 1000;
  assert.equal(evaluate().status, "invalid");
});

test("预热加三窗均须覆盖，实机另计四次跨帧余量，低于干采预期的上界不能放行", () => {
  const batch = round(candidate("one"));
  const check = (windowMode) => row(rank(batch, { ...request(), windowMode }), "one").physical;
  batch.candidates[0].plannedInbound = forecast(330, 5400);
  assert.equal(check("exact").status, "unknown");
  batch.candidates[0].plannedInbound = forecast(330);
  assert.equal(check("exact").inventory.requiredTicks, 6600);
  assert.equal(check("exact").status, "valid");
  assert.equal(check("frame").inventory.requiredTicks, 6624);
  assert.equal(check("frame").status, "unknown");
  batch.core.existingInbound = forecast(0, 6624);
  batch.candidates[0].plannedInbound = forecast(330, 6624);
  assert.notEqual(check("frame").status, "valid");
  batch.candidates[0].plannedInbound = forecast(332, 6624);
  assert.equal(check("frame").status, "valid");
});

test("搜索耗尽与预留理由独立，建议的高产钻不计入有效覆盖、成本或送达", () => {
  const batch = round(candidate("a"));
  const before = rank(batch);
  batch.reservations.push({ position: xy(4, 2), reason: "budget_exhausted", potentialRate: known(300) });
  const report = rank(batch);
  assert.equal(report.search.stopReason, "budget_exhausted");
  assert.deepEqual(report.reservations, batch.reservations);
  assert.deepEqual(report.evaluations, before.evaluations);
  assert.deepEqual(report.ranked, before.ranked);
  assert.deepEqual([report.ranked[0].fullSupplyRate, report.ranked[0].coveredOreTiles], [3, 3]);
  assert.equal(rank(round()).bestCandidateId, null);
});

test("同一原生钻位换名、同一方块尺寸矛盾、非数据分配集合及已分配越界均拒收", () => {
  const duplicate = view();
  duplicate.drillSites.push({ ...duplicate.drillSites[0], drillId: "alias" });
  assert.throws(() => selectMiningCluster(request(), duplicate));
  const inconsistent = view();
  inconsistent.drillSites[0].size = 1;
  assert.throws(() => selectMiningCluster(request(), inconsistent));
  assert.throws(() => selectMiningCluster(request(), view(), new Set(["a"])));
  assert.throws(() => selectMiningCluster(request(), view(), ["a", "a"]));
  assert.throws(() => selectMiningCluster(request(), view(), ["ghost"]));
  const outside = view();
  outside.drillSites[0].x = outside.worldWidth;
  assert.throws(() => selectMiningCluster(request(), outside, ["a"]));
  assert.equal(row(rank(round(candidate("too-small", ["a"], 10, 3))), "too-small").physical.status, "invalid");
});

test("相同钻源和出口也不能借用另一个候选的运输证明，保留本轮可核查的证据", () => {
  const a = candidate("a"), b = candidate("b");
  b.transport = structuredClone(a.transport);
  const result = rank(round(a, b));
  assert.deepEqual(ids(result), ["a"]);
  assert.ok(row(result, "b").physical.reasonCodes.includes("DELIVERY_MISMATCH"));
  assert.deepEqual(row(result, "a").evidence, a);
  assert.equal(result.core.poolId, poolId);
  for (const field of ["snapshotId", "freezeId"]) {
    const c = candidate("stale");
    c.transport[field] = "old";
    assert.deepEqual(ids(rank(round(c))), []);
  }
  assert.throws(() => rank(round({ ...a, legality: "valid" })), { name: "ZodError" });
  assert.throws(() => rank(round({ ...a, transport: { ...a.transport, basis: "individual" } })), { name: "ZodError" });
});

test("预留坐标不能既在获选钻位内又列为未采用，也不允许重复或越出视图", () => {
  const choice = round(candidate("chosen"));
  const item = { position: xy(2, 2), reason: "hard_constraint", potentialRate: known(1) };
  for (const reservations of [[item], [{ ...item, position: xy(14, 0) }],
    [4, 4].map((x) => ({ ...item, position: xy(x, 2) }))]) {
    assert.throws(() => rank({ ...choice, reservations }));
  }
});

test("非零全局原点的 150 格矿簇跨越多段坐标仍连通，受限域拒收漏边或超限", () => {
  const snapshot = view();
  const input = request();
  input.seedTile = xy(51, 41);
  const x = 50, y = 40, width = 4096, height = 4;
  Object.assign(snapshot, {
    worldWidth: 5000, worldHeight: 100, bounds: { x, y, width, height }, drillSites: [],
    tiles: Array.from({ length: width * height }, (_, i) => {
      const coal = i > width && i <= width + 150;
      return { x: x + i % width, y: y + Math.floor(i / width),
        oreName: coal ? "coal" : null, oreHardness: coal ? 1 : null };
    }),
  });
  assert.equal(selectMiningCluster(input, snapshot).oreTiles.length, 150);
  snapshot.tiles.push({ x: 4146, y, oreName: null, oreHardness: null });
  assert.throws(() => selectMiningCluster(input, snapshot), { name: "ZodError" });
  snapshot.bounds.width = 151;
  snapshot.tiles = snapshot.tiles.filter((p) => p.x < x + 151);
  assert.throws(() => selectMiningCluster(input, snapshot), /截断/);
});

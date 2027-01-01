import test from "node:test";
import assert from "node:assert/strict";
import { rankMiningProfiles, miningScoreParts } from "../dist/planning/miningRankingProfiles.js";

const xy = (x, y) => ({ x, y });
const target = (numerator, denominator = 1) => ({ numerator, denominator, unit: "item/s" });
const bounded = value => ({ kind: "bounded", value });
const copper = "item:copper", lead = "item:lead";
const all = ["target", "throughput", "economy", "utilization"];
const close = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-12, `${a} != ${b}`);

function scenario() {
  const snapshotRef = { schemaVersion: 1, snapshotId: "frame", source: { kind: "fixture", fixtureId: "mine",
    fixtureVersion: "1" }, status: "CURRENT", sampledTick: 1, rulesFingerprint: "rules", mapFingerprint: "map",
    contentDataDigest: "content", gameVersion: "v8-160.9", reasonCodes: [] };
  const request = {
    schemaVersion: 1, requestId: "mine", purpose: "core", coreFacilityId: "core", resourceId: copper,
    seedTile: xy(1, 1), allowedDrillBlockIds: ["mechanical-drill", "pneumatic-drill"], snapshotRef,
    operatingCondition: { id: "dry", miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E",
      continuousCoreAcceptance: true },
    materialBudgets: [{ materialId: copper, limit: bounded(100) }], maxAdditionalFootprintTiles: bounded(10),
  };
  const tiles = Array.from({ length: 25 }, (_, i) => {
    const oreName = [6, 12, 13].includes(i) ? "copper" : i === 7 ? "lead" : null;
    return { ...xy(i % 5, Math.floor(i / 5)), oreName, oreHardness: oreName ? 1 : null };
  });
  const view = { snapshotRef, freezeId: "local", worldWidth: 5, worldHeight: 5, regionTruncated: false,
    bounds: { x: 0, y: 0, width: 5, height: 5 }, tiles,
    drillSites: [{ drillId: "d", drillBlockId: "mechanical-drill", ...xy(1, 1), size: 2,
      native: { effectiveOreTiles: [xy(1, 1), xy(2, 2)], effectiveOreCount: 2, resourceId: copper,
        nativeMultiplier: 1, baseTicks: 6, hardness: 1, hardnessTicksPerHardness: 0, evidenceRef: "ore" } }] };
  return { request, view, additionalSeeds: [xy(3, 2)], materials: [copper], scenarioDigest: "scenario",
    search: { budget: 100, truncated: false, timedOut: false, evidenceRef: "trace" } };
}

function candidate(id, f = 20, cost = 10) {
  return { id, layoutKey: "layout-" + id, evaluationId: "eval-" + id, sources: ["direct"], hard: "valid",
    reasons: [], drills: [{ id: "d", delivered: f }], edges: [{ id: "port", from: "d", to: "core" }],
    entities: [{ id: "d", reused: false, materials: { [copper]: cost }, area: 4 }] };
}
const run = (pool, options = {}, context = scenario()) => rankMiningProfiles(context, pool, options);

test("规范四榜算术及取舍", () => {
  const rows = [
    [20, .80, .85, .70, .5805, .5805, .627, .13075],
    [18, .72, .40, .45, .15675, 2.10, .14825, .092765],
    [15, .60, .25, .35, .07425, 2.25, 2 + 2/17, .148375],
    [19, .90, .70, .60, .402, 2.05, .428, .0755],
  ];
  all.forEach((profile, i) => {
    const scores = rows.map(([q, D, c, a, ...expected]) => {
      const parts = miningScoreParts(profile, [15, 20, 17, null][i], q, D, c, a);
      close(parts.score, expected[i]);
      return parts.score;
    });
    assert.equal(scores.indexOf(Math.min(...scores)), [2, 0, 1, 3][i]);
  });
});

test("对角同矿四邻接分两片，共钻、共边、共实体只计一次，未覆盖格计入 M", () => {
  const c = candidate("A", 10);
  for (const list of [c.drills, c.entities, c.edges]) list.push({ ...list[0] });
  const { pool: [p], boards } = run([c]);
  assert.deepEqual([p.M, p.H, p.Dcoverage, p.Qin, p.demandRate, p.area, p.costs[copper]], [3, 2/3, 1/3, 10, 20, 4, 10]);
  assert.deepEqual(p.slices.map(s => [s.M, s.n, s.q, s.f]), [[1, 1, 10, 5], [2, 1, 10, 5]]);
  assert.equal(boards[0].profileId, "utilization");
  const full = run([candidate("B")]).pool[0];
  assert.equal(full.Dcoverage, full.H);
});

test("单榜与多榜校验，目标采用整组有理数，缺省不创建目标榜", () => {
  assert.equal(run([], { target: target(3, 2) }).boards[0].threshold, 1.5);
  for (const options of [{ profiles: [] }, { profiles: ["economy", "economy"] }, { profile: "other" },
    { profile: "target" }, { profiles: all }, { rho: .8 }, { target: target(1, 2) }, { target: target(2, 0) },
    { profile: "economy", profiles: all }, { profiles: ["target"], target: target(5), rho: 1 },
    ...[0, -1, 1.1, Infinity, NaN].map(rho => ({ profile: "economy", rho }))]) {
    assert.throws(() => run([], options));
  }
  assert.throws(() => run([], { profile: "throughput", target: target(5) }), /INVALID_PROFILE_TARGET_COMBINATION/);
  const { boards } = run([candidate("A"), candidate("B", 18, 1), candidate("C", 15, 0)],
    { profiles: all, target: target(15) });
  const by = Object.fromEntries(boards.map(b => [b.profileId, b]));
  assert.deepEqual(all.map(id => by[id].recommendation), ["C", "A", "B", "A"]);
  assert.equal(by.economy.threshold, 17);
  assert.equal(by.target.rho, null);
  assert.equal(by.economy.target, null);
});

test("漏格、错矿、未选同料、错片、重叠与断路均不能进入物理池", () => {
  for (const mutate of [
    s => s.additionalSeeds.pop(),
    s => s.view.drillSites[0].native.resourceId = lead,
    s => s.view.drillSites[0].native.effectiveOreTiles.pop(),
    s => s.view.drillSites[0].native.effectiveOreTiles[1] = xy(3, 2),
    (_, c) => c.edges.length = 0,
    (_, c) => c.drills.push({ id: "d", delivered: 1 }),
    (_, c) => c.entities[0].reused = true,
    (_, c) => c.drills[0].delivered = 21,
  ]) {
    const s = scenario(), c = candidate("A");
    mutate(s, c);
    const r = run([c], {}, s);
    assert.equal(r.qStar, null);
    assert.equal(r.pool[0].hard, "invalid");
  }
  for (const mutate of [
    s => s.additionalSeeds.push(xy(2, 2)),
    s => s.additionalSeeds.push(xy(2, 1)),
    s => s.view.regionTruncated = true,
    s => s.view.tiles.pop(),
    s => s.additionalSeeds = Array(5).fill(xy(1, 1)),
  ]) {
    const s = scenario();
    mutate(s);
    assert.throws(() => run([], {}, s));
  }
});

test("一片已出货也不能掩盖另一片零流量，未知分配保留 H", () => {
  const s = scenario(), c = candidate("A", 10);
  const d = s.view.drillSites[0];
  d.size = 1;
  d.native.effectiveOreTiles.pop();
  d.native.effectiveOreCount = 1;
  const e = structuredClone(d);
  Object.assign(e, { drillId: "e", ...xy(2, 2) });
  e.native.effectiveOreTiles = [xy(2, 2)];
  s.view.drillSites.push(e);
  c.entities.push({ ...c.entities[0], id: "e" });
  c.edges.push({ id: "other", from: "e", to: "core" });
  c.drills.push({ id: "e", delivered: 0 });
  const missing = run([c], {}, s);
  assert.equal(missing.pool[0].Qin, 10);
  assert.equal(missing.qStar, null);
  assert.ok(missing.pool[0].reasons.includes("MISSING_POSITIVE_SLICE"));
  c.drills[1].delivered = null;
  const unknown = run([c], {}, s);
  assert.equal(unknown.state, "unknown_only");
  assert.equal(unknown.pool[0].Dcoverage, null);
  assert.equal(unknown.pool[0].H, 2/3);
  assert.equal(unknown.unknownCount, 1);
  c.drills[1].delivered = 8;
  assert.equal(run([c], {}, s).qStar, 18);
});

test("全池先锁 Q*，未预检、缺造价的最高值不被低值替代，缺口保留", () => {
  const high = candidate("high", 20);
  high.entities[0].materials = null;
  const result = run([high, candidate("low", 15)], { profiles: ["throughput", "economy"] });
  assert.equal(result.qStar, 20);
  assert.deepEqual(result.qStarSources, ["high"]);
  for (const b of result.boards) {
    assert.equal(b.recommendation, null);
    assert.equal(b.rows[0].score, null);
    assert.equal(b.rows[1].gap, b.threshold - 15);
    assert.ok(b.partial);
  }
  assert.throws(() => run([{ ...high, preflight: "passed" }]));
  assert.equal(run([candidate("low", 12)], { target: target(15) }).boards[0].recommendation, null);
});

test("固定门槛精度、极小保留线和无产出分类", () => {
  const b = run([candidate("A"), candidate("B", 20 - 5e-10, 1), candidate("C", 20 - 2e-9, 0)],
    { profile: "throughput" }).boards[0];
  assert.equal(b.recommendation, "B");
  assert.ok(b.rows[2].score > 2);
  const tiny = candidate("A", 5e-10);
  const small = run([tiny, candidate("B", 2e-9)], { profile: "economy", rho: .1 }).boards[0];
  assert.equal(small.rows[0].reason, "NO_EFFECTIVE_OUTPUT_AT_PRECISION");
  assert.equal(small.recommendation, "B");
  assert.equal(run([]).state, "empty");
  assert.equal(run([candidate("invalid", 0)]).state, "infeasible");
  assert.equal(run([tiny]).state, "zero");
  assert.equal(run([tiny, candidate("unknown", null)]).state, "zero_partial");
  const s = scenario();
  s.search.truncated = true;
  assert.equal(run([tiny], {}, s).state, "zero_partial");
  s.search.timedOut = true;
  assert.ok(run([candidate("A")], {}, s).boards[0].partial);
});

test("统一有界参考、未耗材料和整榜尺度检查先于缺口分段", () => {
  const s = scenario();
  s.materials.push(lead);
  s.references = { [copper]: 100, area: 7 };
  s.scenarioReferences = { version: "scene-v1", values: { [lead]: 100, [copper]: 10 } };
  const a = candidate("A", 20, 80), b = candidate("B", 20, 50);
  b.entities[0].materials[lead] = 200;
  for (const c of [a, b]) c.entities[0].area = 3;
  const [economy, fixed] = run([a, b], { profiles: ["economy", "target"], target: target(30) }, s).boards;
  close(economy.rows[0].c, 17/45);
  close(economy.rows[1].c, 37/60);
  close(economy.rows[0].a, .3);
  assert.equal(economy.recommendation, "A");
  assert.equal(fixed.rows[0].gap, 10);
  assert.equal(fixed.status, "unscored");
  delete s.scenarioReferences;
  s.materials.push("item:titanium", "item:graphite");
  for (const board of run([a], { profiles: all, target: target(30) }, s).boards) {
    assert.equal(board.scale.missing.length, 3);
    assert.equal(board.rows[0].score, null);
    assert.equal(board.rows[0].c, null);
  }
  s.references.area = 0;
  assert.throws(() => run([a], {}, s));
});

test("零硬上限、恒零材料、复用不重计", () => {
  const s = scenario(), c = candidate("A", 20, 0);
  s.request.materialBudgets[0].limit = bounded(0);
  s.request.maxAdditionalFootprintTiles = bounded(0);
  assert.equal(run([c], {}, s).qStar, null);
  c.entities[0].area = 0;
  c.entities.push({ id: "existing", reused: true, area: 5, materials: { [copper]: 50 } });
  const row = run([c], {}, s).boards[0].rows[0];
  assert.equal(row.a, 0);
  assert.equal(row.c, 0);
  c.entities[0].materials[copper] = 1;
  assert.equal(run([c], {}, s).qStar, null);
});

test("严格同分、未知裁决项、布局来源合并与证据稳定性", () => {
  const a = candidate("A"), b = candidate("B"), other = { ...a, sources: ["comb"] };
  const first = run([b, a, other]);
  assert.deepEqual(first, run([other, b, a]));
  assert.deepEqual(first.qStarSources, ["A", "B"]);
  assert.deepEqual(first.pool[0].sources, ["comb", "direct"]);
  assert.equal(first.boards[0].recommendation, "A");
  assert.throws(() => run([a, candidate("A", 19)]), /CONFLICTING_LAYOUT/);
  const changed = run([a, b]);
  assert.notEqual(changed.comparisonPoolDigest, first.comparisonPoolDigest);
  b.entities[0].materials = null;
  const tied = run([b, a], { target: target(30) }).boards[0];
  assert.deepEqual(tied.ties, [["A", "B"]]);
  assert.equal(tied.recommendation, null);
});

test("混钻取舍与满载后继续铺设的反例", () => {
  const s = scenario();
  const fast = structuredClone(s.view.drillSites[0]);
  fast.drillId = "fast";
  fast.drillBlockId = "pneumatic-drill";
  fast.native.baseTicks = 4;
  s.view.drillSites.push(fast);
  const b = candidate("fast", 25);
  b.drills[0].id = b.entities[0].id = b.edges[0].from = "fast";
  const r = run([candidate("slow"), b], { profiles: ["throughput", "utilization"] }, s);
  assert.deepEqual(r.boards.map(board => board.recommendation), ["fast", "slow"]);
  close(miningScoreParts("utilization", null, 20, .8, .5, .5).score, .0715);
  close(miningScoreParts("utilization", null, 20, .8, .55, .55).score, .079375);
});

test("缺面积与缺材料的处理一致，最高产能仍保留，场景比较不混入当局标识", () => {
  const a = candidate("A");
  a.entities[0].area = null;
  const x = run([a], { profile: "throughput" });
  assert.equal(x.qStar, 20);
  assert.equal(x.boards[0].recommendation, null);
  const s = scenario();
  s.view.freezeId = "next";
  s.request.snapshotRef.snapshotId = "replay";
  s.request.requestId = "another";
  const y = run([a], { profile: "throughput" }, s);
  assert.equal(x.comparisonPoolDigest, y.comparisonPoolDigest);
  assert.notEqual(x.freezeId, y.freezeId);
});

test("同布局的不同来源 ID 合并，保留稳定代表和全部原始评价依据", () => {
  const a = candidate("A"), b = candidate("B");
  b.layoutKey = a.layoutKey;
  b.sources = ["comb"];
  const r = run([b, a]);
  assert.deepEqual(r, run([a, b]));
  assert.deepEqual(r.qStarSources, ["A"]);
  assert.deepEqual(r.pool[0].origins.map(o => o.evaluationId), ["eval-A", "eval-B"]);
});

test("五片按绝对坐标排序，不能减片补分", () => {
  const s = scenario(), c = candidate("A", 2);
  const points = [xy(0, 0), xy(0, 4), xy(2, 2), xy(4, 0), xy(4, 4)];
  s.request.seedTile = points[4];
  s.additionalSeeds = points.slice(0, 4).reverse();
  for (const t of s.view.tiles) {
    t.oreName = points.some(p => p.x === t.x && p.y === t.y) ? "copper" : null;
    t.oreHardness = t.oreName ? 1 : null;
  }
  const site = s.view.drillSites[0];
  s.view.drillSites = points.map((p, i) => ({ ...site, ...p, size: 1, drillId: String(i),
    native: { ...site.native, effectiveOreTiles: [p], effectiveOreCount: 1 } }));
  c.drills = points.map((_, i) => ({ id: String(i), delivered: 2 }));
  c.entities = c.drills.map(({ id }) => ({ id, reused: false, area: 1, materials: {} }));
  c.edges = c.drills.map(({ id }) => ({ id, from: id, to: "core" }));
  const r = run([c], {}, s);
  assert.equal(r.qStar, 10);
  assert.deepEqual(r.pool[0].slices.map(v => v.anchor), points);
  c.drills.pop();
  assert.equal(run([c], {}, s).qStar, null);
});

test("目标榜面积无上限时不能用缺口分支绕过，其他榜仍可使用参考", () => {
  const s = scenario();
  s.request.maxAdditionalFootprintTiles = { kind: "unbounded" };
  s.references = { area: 4 };
  const [fixed, throughput] = run([candidate("A")], { profiles: ["target", "throughput"], target: target(30) }, s).boards;
  assert.deepEqual(fixed.scale.missing, ["area"]);
  assert.equal(fixed.rows[0].score, null);
  assert.equal(throughput.recommendation, "A");
  close(throughput.rows[0].a, .5);
  close(throughput.rows[0].c, 10/110);
});

test("冲突重复记录反序仍给出相同诊断，未知资格不压低合法池最高值", () => {
  const c = candidate("bad");
  c.drills.push({ id: "d", delivered: 1 });
  const unknown = { ...candidate("pending"), hard: "unknown", reasons: ["CAPACITY_UNKNOWN"] };
  const r = run([c, unknown, candidate("legal", 16)]);
  c.drills.reverse();
  assert.deepEqual(r, run([c, unknown, candidate("legal", 16)]));
  assert.equal(r.qStar, 16);
  assert.ok(r.partial);
});

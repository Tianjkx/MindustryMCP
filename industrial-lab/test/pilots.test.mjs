import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { digest, loadOfficial, prepare } from "../src/build.mjs";
import { auditCoverage, fullDocument, normalize, templateFor } from "../src/scenario.mjs";
import { evaluate } from "../src/adapter.mjs";
import { direct, smokeSuite, verifyPair } from "../src/verify.mjs";

const home = mkdtempSync(join(tmpdir(), "lab-pilots-"));
const suite = smokeSuite();
let api, build;
const fixtures = {};
const copy = structuredClone;
const byDemand = (result, id) => result.routes.candidates.find(c => c.fragment.demandId === id);

before(async () => {
  build = prepare(home);
  api = await loadOfficial(build.root);
  for (const task of suite.tasks) {
    const scenario = await normalize(api, task.document);
    const a = await direct(build.root, copy(scenario));
    const b = await evaluate(build.root, copy(scenario));
    fixtures[task.id] = { task, scenario, a, b };
  }
});
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));

async function siliconDoc() {
  return fullDocument(api, templateFor("silicon"), "silicon-positive");
}

async function assess(doc) {
  const scenario = await normalize(api, doc);
  const a = await direct(build.root, copy(scenario));
  const b = await evaluate(build.root, copy(scenario));
  assert.deepEqual(a, b);
  return { scenario, result: a };
}

test("四道固定题的输入、原始正式评价和独立预期分别核对，支路分数不冒充整厂评分", () => {
  assert.deepEqual(suite.tasks.map(t => t.id), ["copper-positive", "copper-negative", "silicon-positive", "silicon-negative"]);
  for (const { task, scenario, a, b } of Object.values(fixtures)) {
    assert.deepEqual(verifyPair(a, b, task.expected), { hit: true, differences: [] });
    assert.notEqual(a, b);
    assert.equal(scenario.source.kind, "synthetic");
    assert.deepEqual(scenario.source.patch, []);
    assert.deepEqual(a.demand.snapshotRef, scenario.input.snapshot.snapshotRef);
    assert.deepEqual(api.replayIndustrialSnapshot(scenario.input.snapshot), scenario.input.snapshot);
    assert.equal(a.demand.ranking.status, "unscored");
    assert.ok(a.routes.candidates.every(c => c.ranking.status === "scored" && c.additionalFootprintTiles > 0));
    assert.equal(a.checks.legality, "valid");
    assert.equal(a.checks.search.status, "not_run");
    assert.ok(a.checks.unconnected.some(s => s.includes("联产")));
  }
});

test("铜正反例只改汇流路径，限流段逐格回查并按两钻分账，合法且未达标仍有诊断", () => {
  const positive = fixtures["copper-positive"], negative = fixtures["copper-negative"];
  assert.deepEqual(positive.scenario.input.snapshot, negative.scenario.input.snapshot);
  assert.deepEqual(positive.scenario.input.request, negative.scenario.input.request);
  assert.deepEqual(positive.a.routes.candidates[0].paths.map(p => p.receiveTile.y).sort(), [6, 8]);
  const c = negative.a.routes.candidates[0];
  assert.deepEqual(c.paths.map(p => p.assignedRate.value), [2, 2]);
  assert.deepEqual([c.targetRate.value, c.supplyRate.value, c.deliveredRate.value, c.gapRate.value], [5, 6, 4, 1]);
  assert.equal(c.ranking.score, 2.2);
  assert.equal(negative.a.checks.inputs, "unmet");
  assert.equal(negative.a.power.status, "not_applicable");
  assert.deepEqual(c.bottlenecks.map(b => b.position.x).sort(), [12, 13, 14]);
  assert.ok(c.bottlenecks.every(b => b.position.y === 6 && b.reasonCode === "SHARED_SEGMENT_CAPACITY_EXCEEDED"));
});

test("硅炉四路按用途、物料及实际端口核实，同一候选送达与供电重算，逐机盈余不抵扣", () => {
  const good = fixtures["silicon-positive"].a, bad = fixtures["silicon-negative"].a;
  assert.deepEqual(good.power.generators.map(g => [g.availableCoalPerSec, g.stablePowerPerSec]), [[0.5, 60], [0.5, 60]]);
  assert.equal(good.power.components[0].margin, 90);
  for (const r of [good, bad]) {
    assert.equal(r.coverage.complete, true);
    assert.equal(r.coverage.matched.length, 4);
    assert.deepEqual(r.coverage.slots.map(s => s.demandId).sort(),
      ["generator-1-coal", "generator-2-coal", "smelter-coal", "smelter-sand"]);
    assert.deepEqual(byDemand(r, "smelter-sand").destination.position, byDemand(r, "smelter-coal").destination.position);
    assert.equal(byDemand(r, "smelter-sand").deliveredRate.value, 3);
    assert.equal(byDemand(r, "smelter-coal").deliveredRate.value, 1.5);
    assert.deepEqual(r.powerEvidence.drills, r.routes.candidates.flatMap(c => c.drills));
    assert.deepEqual(r.powerEvidence.coalRoutes, r.routes.candidates.map(c => c.coalRoute).filter(Boolean));
    assert.equal(r.deliveries[0].gapRate.value, null);
    assert.equal(r.checks.delivery, "unknown");
  }
  const gens = ["generator-1-coal", "generator-2-coal"];
  assert.deepEqual(gens.map(k => byDemand(bad, k).supplyRate.value), [0.7, 0.3]);
  assert.deepEqual(gens.map(k => byDemand(bad, k).deliveredRate.value), [0.5, 0.3]);
  assert.equal(byDemand(bad, gens[0]).receiveLimit.nominalCapacityRate.value, 0.5);
  assert.deepEqual(bad.power.issues, [{ code: "INSUFFICIENT_COAL", subject: gens[1], status: "unmet" }]);
  const second = bad.power.generators.find(g => g.id === "generator-2");
  assert.deepEqual([second.requiredCoalPerSec, second.availableCoalPerSec, second.stablePowerPerSec], [0.5, 0.3, 0]);
  assert.ok(Math.abs(second.requiredCoalPerSec - second.availableCoalPerSec - 0.2) < 1e-9);
});

test("普通、手绘来源与外部完整 JSON 同题同分，缺沙时三路全绿仍不能通过", async () => {
  for (const missingSand of [false, true]) {
    const doc = await siliconDoc();
    if (missingSand) doc.input.routes = doc.input.routes.filter(r => r.demandId !== "smelter-sand");
    let baseline;
    for (const origin of ["candidate", "hand-drawn", "external"]) {
      const { result, scenario } = await assess(JSON.parse(JSON.stringify({ ...doc, origin })));
      assert.equal(scenario.source.origin, origin);
      assert.equal(result.routes.allSelectedMet, true);
      assert.equal(result.coverage.complete, !missingSand);
      assert.deepEqual(result.coverage.missing, missingSand ? ["smelter-sand"] : []);
      assert.equal(result.checks.inputs, missingSand ? "unknown" : "met");
      if (baseline) {
        assert.deepEqual(result, baseline.result);
        assert.equal(scenario.inputDigest, baseline.scenario.inputDigest);
      } else baseline = { result, scenario };
    }
    if (!missingSand) {
      assert.deepEqual(baseline.result, fixtures["silicon-positive"].a);
      assert.deepEqual(baseline.scenario.input, fixtures["silicon-positive"].scenario.input);
    } else {
      const wrong = copy(baseline.result);
      wrong.coverage.complete = true;
      wrong.coverage.missing = [];
      wrong.checks.inputs = "met";
      const pair = verifyPair(wrong, copy(wrong), fixtures["silicon-positive"].task.expected);
      assert.equal(pair.hit, false);
      assert.ok(pair.differences.some(d => d.path.includes("smelter-sand")));
    }
  }
});

test("重复、额外、归属错误、错口和未知分列，按设施数量展开后不能用同一实例顶替", async () => {
  const { input } = await siliconDoc();
  const original = fixtures["silicon-positive"].a;
  const fragments = copy(input.routes);
  fragments.push(copy(fragments[0]), { ...copy(fragments[2]), demandId: "unknown-purpose" });
  fragments[1].receiver.position.x++;
  const routes = copy(original.routes);
  routes.candidates.find(c => c.fragment.demandId === "generator-1-coal").paths[0].receiveTile.x++;
  routes.candidates.find(c => c.fragment.demandId === "generator-2-coal").targetStatus = "unknown";
  const coverage = auditCoverage(original.demand, input.snapshot, fragments, routes);
  assert.deepEqual(coverage.duplicate, ["smelter-coal"]);
  assert.deepEqual(coverage.extra, ["unknown-purpose@0"]);
  assert.deepEqual(coverage.misassigned, ["smelter-sand", "generator-1-coal"]);
  assert.deepEqual(coverage.unknown, ["generator-2-coal"]);
  const larger = await siliconDoc();
  larger.input.request.targets[0].targetRate.numerator = 72;
  const { result } = await assess(larger);
  assert.equal(result.coverage.slots.length, 6);
  assert.equal(result.coverage.complete, false);
  assert.ok(result.coverage.missing.includes("smelter-sand@1"));
  assert.ok(result.coverage.misassigned.includes("smelter-coal@0"));
  assert.notEqual(result.checks.inputs, "met");
});

test("原始回包旧摘要拒绝，重算摘要不能冒充原件，改矿或手填数字均作假设", async () => {
  const doc = await siliconDoc();
  const snap = doc.input.snapshot;
  const original = copy(snap);
  snap.tiles[0].floor = "sand";
  await assert.rejects(normalize(api, doc), /replayDigest/);
  const { replayDigest, ...data } = snap;
  snap.replayDigest = digest(data);
  assert.notEqual(snap.replayDigest, replayDigest);
  await assert.rejects(normalize(api, doc), /重算摘要/);
  const edited = await siliconDoc();
  edited.terrainEdits = [{ x: 1, y: 3, oreName: "lead", oreHardness: 1 }];
  const terrain = await assess(edited);
  assert.equal(terrain.scenario.source.kind, "hypothesis");
  assert.equal(terrain.result.checks.inputs, "unknown");
  assert.deepEqual(terrain.result.coverage.unknown, ["generator-1-coal"]);
  assert.equal(terrain.result.coverage.matched.length, 3);
  assert.equal(terrain.result.supply.find(r => r.id === "generator-1-coal").status, "unknown");
  assert.equal(terrain.result.supply.find(r => r.id === "generator-2-coal").status, "met");
  assert.equal(terrain.result.power.status, "unknown");
  assert.equal(terrain.result.powerEvidence, null);
  assert.deepEqual(terrain.scenario.input.snapshot, original);
  assert.ok(terrain.result.checks.missing.some(s => s.includes("主导矿种") && s.includes("运输证据")));
  const full = await siliconDoc();
  full.input.upstream = [0.7, 0.3];
  const assumption = await assess(full);
  assert.equal(assumption.scenario.source.kind, "hypothesis");
  assert.equal(assumption.result.checks.inputs, "unknown");
  assert.deepEqual(assumption.result.power.generators.map(g => g.availableCoalPerSec), [0.5, 0.5]);
});

test("缺同帧配方、运量、电网、供煤或电力证据不能完整达标，异址机组不得借用", async () => {
  const broken = copy(templateFor("silicon"));
  broken.recipes.pop();
  const task = copy(fixtures["silicon-positive"].task);
  const original = await siliconDoc();
  original.input.snapshot.recipeFacts.pop();
  await assert.rejects(normalize(api, original), /replayDigest/);
  task.document.template.version = "unregistered";
  await assert.rejects(normalize(api, task.document), /版本/);
  await assert.rejects(fullDocument(api, broken, task.id), /同快照配方/);
  for (const mutate of [
    input => { input.capacity = null; },
    input => { input.power = null; },
    input => { input.power.session.tick++; },
    input => { input.power.placements[0].x++; },
    input => { Object.assign(input.power.placements[3], { x: 6, y: 7 }); },
    input => { input.power.placements[3].x = Number.MAX_VALUE; },
    input => { Object.assign(input.power.placements[3], { x: 15, y: 7 }); },
    input => { input.routes = input.routes.filter(f => f.demandId !== "generator-2-coal"); },
    input => { input.power.grid.powerBlocks[0].coalEfficiency = null; },
  ]) {
    const doc = await siliconDoc();
    mutate(doc.input);
    const { result } = await assess(doc);
    assert.notEqual(result.checks.inputs, "met");
    assert.notEqual(result.power.status, "met");
  }
  const spoof = await siliconDoc();
  spoof.input.power.coalRoutes = [];
  await assert.rejects(normalize(api, spoof), /禁止代填/);
});

test("独立预期拒绝适配器缺字段、双路同错、缺证据、错误对象及无关拒绝，保留对照路径和原值", () => {
  const { a, b, task } = fixtures["silicon-negative"];
  for (const [mutate, both, path] of [
    [r => { delete r.power.generators[1].availableCoalPerSec; }, false, "availableCoalPerSec"],
    [r => { r.power.status = "met"; r.checks.inputs = "met"; }, true, "power"],
    [r => { r.powerEvidence = null; }, true, "evidence"],
    [r => { r.power.issues[0].subject = "generator-1-coal"; }, true, "subject"],
    [r => { r.power.issues[0].code = "DISCONNECTED"; }, true, "code"],
    [r => { r.power.generators[1].stablePowerPerSec = 60; }, true, "stablePowerPerSec"],
    [r => { r.power.generators[1].stablePowerPerSec = 1e-12; }, true, "stablePowerPerSec"],
    [r => { delete r.checks.legality; }, true, "evidence"],
    [r => { delete r.coverage.slots; }, true, "evidence"],
    [r => { delete r.deliveryEvidence; }, true, "evidence"],
    [r => { r.powerEvidence.coalRoutes[2].drillIds = ["fuel-1"]; }, true, "evidence"],
    [r => { r.coverage.matched[3].receiverId = "generator-1"; }, true, "evidence"],
    [r => { r.routes.candidates[0].deliveredRate.unit = "item/tick"; }, true, "evidence"],
    [r => { r.routes.candidates[0].ranking.score = null; }, true, "evidence"],
    [r => { r.routes.status = "invalid"; }, true, "evidence"],
  ]) {
    const left = copy(a), right = copy(b);
    mutate(right);
    if (both) mutate(left);
    const checked = verifyPair(left, right, task.expected);
    assert.equal(checked.hit, false, String(mutate));
    assert.ok(checked.differences.some(d => d.path.includes(path) && ["direct", "adapter", "expected"].every(k => k in d)));
  }
  const reordered = copy(b);
  reordered.routes.candidates.reverse();
  reordered.power.generators.reverse();
  assert.equal(verifyPair(a, reordered, task.expected).hit, true);
});

test("保留未舍入判定、未知交付和指定核心约束，错误核心、断带与额外脚本都不授予通过", async () => {
  const doc = await siliconDoc();
  doc.input.routes[0].layout.placements[1].rotation = 2;
  const { result } = await assess(doc);
  assert.equal(result.checks.legality, "invalid");
  assert.ok(result.routes.issues.some(i => i.code === "BELT_DIRECTION_MISMATCH"));
  assert.equal(result.deliveries[0].status, "unknown");
  const fake = await siliconDoc();
  fake.input.deliveries.push({
    reading: { targetId: "item:silicon", resourceId: "item:silicon", coreFacilityId: "wrong",
      achievedCoreInputRate: { state: "known", value: 1.2, unit: "item/s", reasonCodes: [] } },
    evidence: { id: "reading", version: "1", source: "synthetic", unit: "item/s", snapshotId: fake.input.snapshot.snapshotId },
  });
  await assert.rejects(assess(fake), /归属不符/);
  await assert.rejects(normalize(api, { ...doc, script: "module.mjs" }), /未知字段/);
  const close = await siliconDoc();
  close.input.capacity.profiles[0].itemsPerSec = 3 - 1e-10;
  assert.equal((await assess(close)).result.checks.inputs, "met");
  close.input.capacity.profiles[0].itemsPerSec = 3 - 1e-8;
  assert.equal((await assess(close)).result.checks.inputs, "unmet");
});

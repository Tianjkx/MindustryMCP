import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { digest, loadOfficial, openBuild, repo } from "../src/build.mjs";
import { loadAttempt, loadBatch } from "../src/report.mjs";
import { verifyPair } from "../src/verify.mjs";
import { options } from "../src/m1.mjs";

const home = mkdtempSync(join(tmpdir(), "lab-m1-"));
const cli = join(repo, "industrial-lab/src/cli.mjs");
function command(...args) {
  const p = spawnSync(process.execPath, [cli, ...args], { env: { ...process.env, INDUSTRIAL_LAB_HOME: home },
    encoding: "utf8", windowsHide: true });
  assert.equal(p.status, 0, p.stdout + p.stderr);
  return JSON.parse(p.stdout.trim().split("\n").at(-1));
}
let records, result, api;
before(async () => {
  const id = command("prepare").build;
  api = await loadOfficial(openBuild(home, id).root);
  result = command("verify", "--suite", "full", "--build", id);
  const { dir, state } = loadBatch(home, result.batch);
  records = state.tasks.map((row, i) => loadAttempt(dir, row, i));
});
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));

test("新八旧四分账，旧题固定配置、六策略、截断与达标共存，旧题定向复跑", () => {
  assert.deepEqual([result.total, result.mechanisms.hits, result.m1.hits], [12, 8, 4]);
  for (const r of records.slice(8)) {
    assert.deepEqual(r.scenario.input.options, options);
    assert.equal(r.calls.adapter.inputDigest, r.calls.direct.inputDigest);
    const s = r.calls.direct.result.solution;
    assert.equal(s.bestOf.strategyStats.length, 6);
    assert.equal(s.bestOf.bestCandidate.evaluation.target.status, "met");
    assert.equal(r.regression.failed, false);
    const bad = structuredClone(r.calls.direct.result);
    bad.solution.bestOf.strategyStats.pop();
    assert.equal(verifyPair(bad, bad, r.expected).hit, false);
  }
  assert.ok(records.slice(8).some(r => r.calls.direct.result.solution.bestOf.truncatedBy.length));
  const replay = command("replay", "--batch", result.batch, "--case", records[9].id);
  assert.equal(replay.hits, 1);
  assert.notEqual(replay.batch, result.batch);
  assert.match(readFileSync(result.report, "utf8"), /旧 M1 采矿回归.*4\/4/);
});

test("三层消融独立计时，不计入固定分母", t => {
  for (const r of records.slice(8)) {
    const start = performance.now();
    const { layers } = api.runThreeLayerBenchmark(r.scenario.input.fixture, options);
    t.diagnostic(r.id + " 三层开销 ms " + (performance.now() - start));
    assert.deepEqual(layers.map(l => l.layerId), ["fixed_drills", "end_to_end", "fixed_total_budget_best_of_ablation"]);
    assert.equal(layers[2].ablations.length, 6);
    assert.ok(layers.every(l => l.runs.length));
  }
});

test("铅误选真实存在的铜钻，非预期原因或两路同错均拒绝", () => {
  const [good, bad] = records.slice(4);
  assert.equal(digest(good.scenario.input.snapshot), digest(bad.scenario.input.snapshot));
  const site = bad.scenario.input.snapshot.drillSites.find(d => d.x === 12 && d.y === 10);
  assert.equal(site.resourceId, "item:copper");
  const result = structuredClone(bad.calls.direct.result);
  assert.deepEqual(result.routes.issues, [bad.expected.issue]);
  result.routes.issues[0].code = "OTHER";
  assert.equal(verifyPair(result, result, bad.expected).hit, false);
});

test("石墨只改变有来源的读数，缺读数未知、错误核心拒绝，缺口无法证明断点", () => {
  const [good, bad] = records.slice(6);
  const { deliveries, ...fixed } = good.scenario.input;
  const { deliveries: negative, ...other } = bad.scenario.input;
  assert.deepEqual(other, fixed);
  assert.equal(deliveries[0].reading.achievedCoreInputRate.value, 16 / 30);
  assert.equal(negative[0].reading.achievedCoreInputRate.value, 15 / 30);
  const actual = bad.calls.direct.result;
  assert.ok(Math.abs(actual.deliveries[0].gapRate.value - 1 / 30) < 1e-9);
  const [absent] = api.assessIndustrialDeliveries(actual.demand, []);
  assert.equal(absent.status, "unknown");
  assert.equal(absent.gapRate.value, null);
  assert.throws(() => api.assessIndustrialDeliveries(actual.demand, [{ ...negative[0].reading, coreFacilityId: "other" }]));
  const missing = structuredClone(actual);
  missing.deliveryEvidence = [];
  assert.equal(verifyPair(actual, missing, bad.expected).hit, false);
  assert.equal(verifyPair(missing, missing, bad.expected).hit, false);
});

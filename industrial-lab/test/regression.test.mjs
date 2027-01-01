import test from "node:test";
import assert from "node:assert/strict";
import { baselineCheck, regression } from "../src/regression.mjs";

const sample = (metrics, met = true, environment = "A") => ({ identity: "same", metrics, met, environment });
test("同题硬退化和缺证据阻断，软指标默认告警，环境和变题分列", () => {
  const base = sample({ tiles: 4, J: 0.1, elapsedMs: 30 });
  const next = sample({ tiles: 5, J: 0.2, elapsedMs: 40 });
  assert.equal(regression(base, next).changes.length, 3);
  assert.equal(regression(base, next).failed, false);
  assert.ok(regression(base, next, { tiles: 0 }).failed);
  assert.ok(regression(base, { ...next, met: false }, { tiles: 99 }).failed);
  assert.ok(regression(base, sample({ J: 0.1, elapsedMs: 30 })).failed);
  assert.equal(regression(base, { ...next, environment: "B" }, { elapsedMs: 0 }).failed, false);
  assert.ok(regression(base, { ...next, identity: "other" }).changedInput);
  assert.throws(() => regression(base, next, { tiles: -1 }));
});

test("完整清单的材料并集双向比较，新增和消失按零计，未知值不能按零计", () => {
  const a = sample({ tiles: 4, "item:copper": 3 });
  const b = sample({ ...a.metrics, "item:lead": 7 });
  for (const [before, after, x, y] of [[a, b, 0, 7], [b, a, 7, 0]]) {
    const r = regression(before, after);
    assert.equal(r.failed, false);
    assert.deepEqual(r.changes.map(c => [c.key, c.before, c.after]), [["item:lead", x, y]]);
  }
  assert.ok(regression(a, b, { "item:lead": 6 }).failed);
  assert.ok(regression(b, sample({ ...a.metrics, "item:lead": null })).failed);
  const candidate = { fragment: { demandId: "lead", consumerIndex: 0 }, ranking: {}, additionalFootprintTiles: 4 };
  const check = row => baselineCheck({ scenario: {}, calls: { adapter: { elapsedMs: 1, result: { checks: {},
    routes: { candidates: [row] } } } } }, {});
  assert.throws(() => check(candidate), /建材/);
  assert.throws(() => check({ ...candidate, newConstruction: [], additionalFootprintTiles: null }), /占地/);
  const empty = check({ ...candidate, newConstruction: [] });
  const lead = check({ ...candidate, newConstruction: [{ materialId: "item:lead", amount: 7 }] });
  assert.equal(regression(lead, empty).changes[0].after, 0);
});

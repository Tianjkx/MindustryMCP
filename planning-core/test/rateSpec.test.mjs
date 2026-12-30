import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateDryMiningRate,
  convertRateSpec,
  normalizeCraftTimeSeconds,
  normalizeRateSpec,
  ticksToSeconds,
} from "../src/index.js";

test("RateSpec normalizes perCraft and perSecond in both directions", () => {
  const perCraft = { value: 6, unit: "item", basis: "perCraft" };
  assert.deepEqual(normalizeRateSpec(perCraft, 3), { value: 2, unit: "item", basis: "perSecond" });
  assert.deepEqual(
    convertRateSpec({ value: 2, unit: "item", basis: "perSecond" }, "perCraft", 3),
    { value: 6, unit: "item", basis: "perCraft" },
  );
  assert.deepEqual(
    normalizeRateSpec({ value: 2, unit: "item", basis: "perSecond" }, null),
    { value: 2, unit: "item", basis: "perSecond" },
  );
});

test("craft time converts ticks at 60 ticks per second and prefers an explicit seconds value", () => {
  assert.equal(ticksToSeconds(90), 1.5);
  assert.equal(normalizeCraftTimeSeconds({ value: 90, unit: "ticks", basis: "perCraft" }), 1.5);
  assert.equal(normalizeCraftTimeSeconds({ value: 90, unit: "ticks" }, 2), 2);
  assert.equal(normalizeCraftTimeSeconds({ value: 1, unit: "unknown" }), null);
});

test("unknown duration and malformed values remain unknown", () => {
  assert.equal(normalizeRateSpec({ value: 2, unit: "item", basis: "perCraft" }).value, null);
  assert.equal(normalizeRateSpec({ value: Number.POSITIVE_INFINITY, unit: "item", basis: "perSecond" }).value, null);
  assert.equal(ticksToSeconds(-1), null);
});

test("dry mining rate uses the shared 60 * n * m / (t + k * h) formula", () => {
  assert.equal(calculateDryMiningRate(4, 1, 100, 50, 2), 60 * 4 / 200);
  assert.equal(calculateDryMiningRate(2, 1.5, 120, 50, 1), 180 / 170);
  assert.equal(calculateDryMiningRate(4, 1, 0, 50, 2), null);
});

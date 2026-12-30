import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  calculateDrillRate,
  loadGameParams,
  planFactorySupply,
  planPowerFuelSupply,
} from "../dist/capacityPlanner.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const paramsDir = path.resolve(__dirname, "..", "..", "MindustryAgent", "knowledge", "game-params");

test("loadGameParams loads exported v8-160.9 params", async () => {
  const params = await loadGameParams(paramsDir);
  assert.match(params.version, /160\.9/);
  assert.ok(params.blocks.size >= 250);
  assert.ok(params.items.size >= 20);
  assert.equal(params.blocks.get("graphite-press")?.craftTimeSeconds, 1.5);
  assert.equal(params.items.get("coal")?.hardness, 2);
});

test("calculateDrillRate matches Mindustry v8 coal rate (~0.343 coal/s for 4/4 mechanical-drill)", async () => {
  const params = await loadGameParams(paramsDir);
  const full = calculateDrillRate(params, {
    drillName: "mechanical-drill",
    itemName: "coal",
    coveredTiles: 4,
  });
  assert.ok(Math.abs(full.itemsPerSec - 0.3429) < 0.001, `got ${full.itemsPerSec}`);

  const half = calculateDrillRate(params, {
    drillName: "mechanical-drill",
    itemName: "coal",
    coveredTiles: 2,
  });
  assert.ok(Math.abs(half.itemsPerSec - full.itemsPerSec / 2) < 0.001);
});

test("calculateDrillRate keeps its public result shape and applies native liquid boost after dry rate", async () => {
  const params = await loadGameParams(paramsDir);
  const dry = calculateDrillRate(params, {
    drillName: "pneumatic-drill",
    itemName: "copper",
  });
  const boosted = calculateDrillRate(params, {
    drillName: "pneumatic-drill",
    itemName: "copper",
    liquidBoosted: true,
  });
  assert.deepEqual(Object.keys(dry), [
    "drill", "item", "coveredTiles", "maxTiles", "coverageRatio", "effectiveDrillTimeSec", "itemsPerSec", "boosted",
  ]);
  assert.equal(dry.boosted, false);
  assert.equal(boosted.boosted, true);
  assert.ok(boosted.itemsPerSec > dry.itemsPerSec);
});

test("calculateDrillRate rejects drill tier below ore hardness", async () => {
  const params = await loadGameParams(paramsDir);
  assert.throws(
    () =>
      calculateDrillRate(params, {
        drillName: "mechanical-drill",
        itemName: "titanium",
      }),
    /钻头等级不足/,
  );
});

test("planFactorySupply computes Frozen Forest 2x graphite-press coal supply", async () => {
  const params = await loadGameParams(paramsDir);
  const plan = planFactorySupply(params, {
    factoryName: "graphite-press",
    factoryCount: 2,
  });
  assert.equal(plan.inputs.length, 1);
  assert.equal(plan.inputs[0].item, "coal");
  assert.ok(Math.abs(plan.inputs[0].requiredPerSec - 2.6667) < 0.001);
  assert.equal(plan.inputs[0].drillsNeeded, 8);
  assert.equal(plan.inputs[0].beltsNeeded, 1);
  assert.ok(Math.abs(plan.outputs[0].producedPerSec - 1.3333) < 0.001);
  assert.equal(plan.powerConsumeTotalPerSec, 0);
});

test("planFactorySupply scales drills up with partial coverage and margin", async () => {
  const params = await loadGameParams(paramsDir);
  const plan = planFactorySupply(params, {
    factoryName: "graphite-press",
    factoryCount: 1,
    coveredTilesPerDrill: 2,
    marginRatio: 0.1,
  });
  // 单台满覆需 4 台，半覆需 8 台，加 10% 余量需 ceil(1.3333*1.1 / 0.1714) = 9 台
  assert.equal(plan.inputs[0].drillsNeeded, 9);
});

test("planPowerFuelSupply computes Frozen Forest 2x combustion-generator coal supply", async () => {
  const params = await loadGameParams(paramsDir);
  const plan = planPowerFuelSupply(params, {
    generatorName: "combustion-generator",
    generatorCount: 2,
    fuelItemName: "coal",
  });
  assert.equal(plan.fuelDurationSource, "vanilla-v8-fallback");
  assert.equal(plan.fuelRequiredPerSec, 1);
  assert.equal(plan.drillsNeeded, 3);
  assert.equal(plan.beltsNeeded, 1);
  assert.equal(plan.powerProducedTotalPerSec, 120);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { projectIndustrialRecipe, projectKnowledgeResponse } from "../dist/planning/knowledgeProjection.js";
import { RankingResultSchema } from "../dist/planning/contracts.js";
import { rankMiningEvaluation } from "../dist/planning/miningEvaluator.js";
import { solveFixture } from "../dist/planning/solver.js";
import { computeMultiTargetProductionDemand } from "../dist/cmp/productionDemand.js";
import {
  IndustrialDemandRequestSchema,
  industrialWindowMinimum,
  validateIndustrialWindowChain,
} from "../dist/planning/industrialContracts.js";
import {
  assessIndustrialDeliveries,
  assessIndustrialSupply,
  computeIndustrialDemand,
  resolveMiningObjective,
} from "../dist/planning/industrialDemand.js";

const item = (name, value, role = "recipe_input") => ({
  resourceId: `item:${name}`, type: "item", value, unit: "item",
  basis: role === "build_cost" ? "perStructure" : "perCraft", role, optional: false,
});
const power = (value) => ({
  resourceId: "power:electricity", type: "power", value, unit: "power/second",
  basis: "perSecond", role: "recipe_input", optional: false,
});
const output = (quantity) => ({ ...quantity, role: null, outputMode: "co_product" });

// 依照 VanillaKnowledgeProvider 的序列化形状造离线样例，数值可独立变更。
function nativeRecipe(block) {
  const generator = block === "combustion-generator";
  const press = block === "graphite-press";
  const ticks = press ? 90 : 40;
  const product = generator ? power(60) : item(press ? "graphite" : "silicon", 1);
  const recipe = {
    id: `block:${block}/${generator ? "generate-power" : "craft"}`,
    producer: block,
    producerClass: generator ? "ConsumeGenerator" : "GenericCrafter",
    status: generator ? "conditional" : "verified",
    conditions: generator ? ["需核实动态燃料与效率"] : [],
    metadata: {
      source: generator ? "consumeGenerator" : "recipe", block, planetScope: "serpulo",
      ...(generator ? { itemDurationTicks: "120.0" } : { craftTimeTicks: String(ticks) }),
    },
    craftTime: generator ? null : { value: ticks, unit: "ticks", basis: "perCraft" },
    craftTimeSeconds: generator ? null : ticks / 60,
    inputs: generator
      ? [{ ...item("coal", null, "fuel_or_ammo"), resourceId: null, basis: "perFuelCycle" }]
      : press ? [item("coal", 2)] : [item("coal", 1), item("sand", 2), power(30)],
    outputs: [output(product)],
    buildCost: [
      item("copper", generator ? 25 : press ? 75 : 30, "build_cost"),
      item("lead", generator ? 15 : press ? 30 : 25, "build_cost"),
    ],
  };
  return {
    capabilities: { source: "vanilla-v8" }, resource: { id: product.resourceId },
    planetScope: "serpulo", producers: [recipe],
  };
}

test("原版工厂与动态发电配方区分知识来源和原生配方类型，仍拒绝混源和冒用标记", () => {
  for (const block of ["graphite-press", "silicon-smelter", "combustion-generator"]) {
    const response = nativeRecipe(block);
    const [recipe] = projectKnowledgeResponse(response).recipes;
    assert.equal(recipe.source, "vanilla-v8");
    assert.equal(recipe.metadata.source, response.producers[0].metadata.source);
    response.producers[0].id = "other";
    assert.throws(() => projectKnowledgeResponse(response), { code: "MIXED_SOURCE" });
    const mixed = nativeRecipe(block);
    mixed.producers[0].metadata.source = "tmi-3.3";
    assert.throws(() => projectKnowledgeResponse(mixed), { code: "MIXED_SOURCE" });
  }
});

test("旧求解器仍可接收只有基准的配方，外部矿源未知不虚构采矿配方", () => {
  const result = computeMultiTargetProductionDemand({
    targets: [{ id: "legacy", resourceId: "item:plate", targetPerSecond: 1 }],
    recipes: [{
      id: "old", craftTimeSeconds: 2,
      outputs: [{ resourceId: "item:plate", type: "item", value: 2, basis: "perCraft", outputMode: "co_product" }],
      inputs: [{ resourceId: "item:coal", type: "item", value: 3, basis: "perCraft" }],
    }],
  });
  const coal = result.branches[0].resources.find((resource) => resource.resourceId === "item:coal");
  assert.deepEqual([coal.requiredPerSecond, coal.recipeId, coal.status], [1.5, null, "unknown"]);
});

const known = (value) => ({ state: "known", value, unit: "item/s", reasonCodes: [] });
const target = (name, numerator, denominator = 1) => ({
  id: name, resourceId: `item:${name}`, coreFacilityId: "core",
  targetRate: { numerator, denominator, unit: "item/s" },
  allowedDrillBlockIds: ["mechanical-drill", "pneumatic-drill"],
});
const pilots = () => [
  target("copper", 1), target("lead", 1), target("graphite", 16, 30), target("silicon", 36, 30),
];

function request(targets = pilots()) {
  const blocks = [];
  if (targets.some((t) => t.resourceId === "item:graphite")) blocks.push("graphite-press");
  if (targets.some((t) => t.resourceId === "item:silicon")) blocks.push("silicon-smelter", "combustion-generator");
  return {
    schemaVersion: 1, requestId: "pilots",
    snapshotRef: {
      schemaVersion: 1, snapshotId: "snapshot", status: "CURRENT", reasonCodes: [],
      source: { kind: "fixture", fixtureId: "industrial", fixtureVersion: "1" },
      sampledTick: 20, mapFingerprint: "map", rulesFingerprint: "rules",
      gameVersion: "v8-160.9", contentDataDigest: "content",
    },
    operatingCondition: {
      id: "dry", miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E",
      continuousCoreAcceptance: true,
    },
    targets, buildCostMultiplier: 1,
    materialBudgets: ["copper", "lead", "graphite"].map((name) =>
      ({ materialId: `item:${name}`, limit: { kind: "bounded", value: 500 } })),
    maxAdditionalFootprintTiles: { kind: "bounded", value: 300 },
    rankingProfile: { profileId: "meet_target_balanced_v2", profileVersion: "2" },
    recipeFacts: blocks.map((blockId) => ({
      blockId, response: nativeRecipe(blockId), timeScale: 1, evidenceRef: `native/${blockId}`,
    })),
    coalFuel: blocks.includes("combustion-generator") ? {
      recipeId: "block:combustion-generator/generate-power",
      resourceId: "item:coal", value: 1, unit: "item", basis: "perFuelCycle",
      conditionsVerified: true, evidenceRef: "native/coal-cycle",
    } : null,
    generatorPower: blocks.includes("combustion-generator") ? {
      recipeId: "block:combustion-generator/generate-power", snapshotId: "snapshot",
      source: "PowerGenerator.powerProduction", value: 1, unit: "power/tick", evidenceRef: "native/powerProduction",
    } : null,
  };
}

const byId = (rows, id) => rows.find((row) => row.id === id);
const raw = (result, name) => result.rawTotals.find((row) => row.resourceId === `item:${name}`);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

function rawCore() {
  const { schemaVersion, requestId, snapshotRef, operatingCondition, materialBudgets, maxAdditionalFootprintTiles } = request();
  return {
    schemaVersion, requestId, snapshotRef, operatingCondition, materialBudgets, maxAdditionalFootprintTiles,
    purpose: "core", resourceId: "item:coal", coreFacilityId: "home", seedTile: { x: 0, y: 1 },
    allowedDrillBlockIds: ["mechanical-drill", "pneumatic-drill"],
  };
}

test("新入口仅无定额原矿入库默认整矿，显式定额与旧样板仍需正的有理数", () => {
  for (const resourceId of ["item:copper", "item:lead", "item:coal", "item:sand"]) {
    const input = { ...rawCore(), resourceId };
    const before = structuredClone(input);
    const whole = resolveMiningObjective(input);
    assert.equal(whole.kind, "whole_cluster");
    assert.equal(whole.ranking.profileId, "whole_cluster_full_supply_v1");
    assert.deepEqual([whole.coreFacilityId, whole.resourceId, whole.seedTile], ["home", resourceId, input.seedTile]);
    assert.equal("targetRate" in whole || "targetRate" in whole.ranking, false);
    assert.deepEqual(JSON.parse(JSON.stringify(whole)), whole);
    assert.deepEqual(input, before);
    const targetRate = target("coal", 4, 3).targetRate;
    const quota = resolveMiningObjective({ ...input, targetRate });
    assert.equal(quota.kind, "meet_target");
    assert.equal(quota.ranking.profileId, "meet_target_balanced_v2");
    assert.equal(quota.ranking.targetRate, 4 / 3);
    assert.deepEqual(quota.exactTargetRate, targetRate);
  }
  const legacy = request([target("copper", 1)]);
  delete legacy.targets[0].targetRate;
  assert.throws(() => computeIndustrialDemand(legacy));
  assert.throws(() => resolveMiningObjective(request()));
});

test("供厂从同一份工业请求按用途和实体展开，满载耗量不以定额或整簇产量代替", () => {
  const industrialRequest = request([target("graphite", 1), target("silicon", 36, 30)]);
  const before = structuredClone(industrialRequest);
  const factory = (demandId, consumerIndex = 0) => ({
    purpose: "factory", industrialRequest, demandId, consumerIndex, seedTile: { x: 3, y: 6 },
  });
  const rows = computeIndustrialDemand(industrialRequest).sourceDemands;
  for (const [id, index, consumerId, rate] of [
    ["press-coal", 0, "press-1", 4 / 3], ["press-coal", 1, "press-2", 4 / 3],
    ["smelter-coal", 0, "smelter", 1.5], ["smelter-sand", 0, "smelter", 3],
    ["generator-1-coal", 0, "generator-1", 0.5], ["generator-2-coal", 0, "generator-2", 0.5],
  ]) {
    const objective = resolveMiningObjective(factory(id, index));
    assert.equal(objective.kind, "meet_target");
    assert.equal(objective.consumerId, consumerId);
    assert.equal(objective.ranking.profileId, "meet_target_balanced_v2");
    assert.equal(objective.ranking.targetRate, rate);
    assert.deepEqual(objective.sourceDemand, byId(rows, id));
    assert.deepEqual(objective.ranking.materialBudgets, industrialRequest.materialBudgets);
    assert.deepEqual(JSON.parse(JSON.stringify(objective)), objective);
  }
  assert.deepEqual(industrialRequest, before);
  for (const invalid of [
    factory("press-coal", 2), factory("missing"), factory("smelter-coal", -1),
    { ...factory("press-coal"), targetRate: target("coal", 1).targetRate },
    { ...factory("copper-core"), industrialRequest: request() },
  ]) assert.throws(() => resolveMiningObjective(invalid));
  industrialRequest.coalFuel = null;
  assert.throws(() => resolveMiningObjective(factory("generator-1-coal")), /供料|煤耗|需求/);
});

test("缺种子、错矿、断档快照、非纯数据或显式非法定额均不得回退为整矿", () => {
  const rate = target("coal", 1).targetRate;
  for (const patch of [
    { seedTile: undefined }, { seedTile: { x: -1, y: 0 } }, { seedTile: { x: 0.5, y: 0 } },
    { resourceId: "item:graphite" }, { resourceId: "item:silicon" }, { coreFacilityId: " " },
    { allowedDrillBlockIds: ["laser-drill"] }, { purpose: "factory" },
    { targetRate: null }, { targetRate: undefined }, { targetRate: { ...rate, numerator: 0 } },
    { targetRate: { ...rate, denominator: 0 } }, { targetRate: { ...rate, unit: "item/tick" } },
    { targetRate: { ...rate, numerator: Infinity } }, { rankingProfile: request().rankingProfile },
    { snapshotRef: { ...request().snapshotRef, status: "STALE", reasonCodes: ["SNAPSHOT_EXPIRED"] } },
    { seedTile: new (class Point { x = 0; y = 1; })() },
  ]) assert.throws(() => resolveMiningObjective({ ...rawCore(), ...patch }), { name: "ZodError" });
  const missing = rawCore();
  delete missing.seedTile;
  assert.throws(() => resolveMiningObjective(missing), { name: "ZodError" });
});

// 桌面版和服务端 160.9 的 getProductionChain(power:electricity, serpulo) 原始回包节选。
// 保留完整的燃烧发电机条目，包括匿名类名、重复条件、空值和有歧义的功率标注。
function generatorResponse1609() {
  const fields = { outputMode: null, weight: null, probability: null, exclusiveGroup: null, optional: false };
  const check = {
    resourceId: null, type: "item", value: null, unit: "item", basis: "perFuelCycle", role: "fuel_or_ammo", ...fields,
  };
  return {
    capabilities: { provider: "vanilla-v8", source: "vanilla-v8" },
    resource: { id: "power:electricity" }, planetScope: "serpulo",
    producers: [{
      id: "block:combustion-generator/generate-power", producer: "combustion-generator",
      producerClass: "", status: "conditional",
      outputs: [{ ...fields, ...output(power(1)) }],
      inputs: [{ ...check }, { ...check }],
      buildCost: [{ ...fields, ...item("copper", 25, "build_cost") }, { ...fields, ...item("lead", 15, "build_cost") }],
      conditions: [
        "发电依赖可用燃料和设备效率；itemDuration 不代表未指定燃料的固定材料数量",
        "ConsumeItemFilter 的动态物品集合与精确材料量未静态给出",
        "ConsumeItemFilter 的动态物品集合与精确材料量未静态给出",
        "发电燃料由 ConsumeGenerator 动态过滤器决定；未伪造固定输入数量",
      ],
      metadata: {
        block: "combustion-generator", blockClass: "", planetScope: "serpulo",
        source: "consumeGenerator", itemDurationTicks: "120.0",
      },
      craftTime: null, craftTimeSeconds: null,
    }],
  };
}

test("160.9 两个动态检查保留原貌，空槽不证明煤耗，错误秒标注不进入工业计算", () => {
  const input = request();
  const response = generatorResponse1609();
  input.recipeFacts[2].response = response;
  input.coalFuel = null;
  delete input.generatorPower;
  const { recipe, production } = projectIndustrialRecipe(response, "combustion-generator");
  assert.deepEqual(recipe.inputs, response.producers[0].inputs);
  assert.equal(recipe.outputs[0].value, null);
  assert.equal(production.outputs[0].value, null);
  assert.equal(projectKnowledgeResponse(response).recipes[0].outputs[0].value, 1);
  const result = computeIndustrialDemand(input);
  assert.equal(result.status, "unknown");
  assert.equal(raw(result, "coal").requiredRate.state, "unknown");
  for (const id of ["generator-1", "generator-2"]) {
    assert.equal(byId(result.sourceDemands, `${id}-coal`).requiredRate.value, null);
    assert.deepEqual(byId(result.facilities, id).nominalPowerOutput, {
      state: "unknown", value: null, unit: "power/s", reasonCodes: ["MEASUREMENT_NOT_AVAILABLE"],
    });
  }
  assert.deepEqual(response, generatorResponse1609());
});

test("160.9 仅凭独立煤证据可算两台满载煤耗，功率未知时不放行硅线", () => {
  const input = request();
  input.recipeFacts[2].response = generatorResponse1609();
  input.generatorPower = null;
  const result = computeIndustrialDemand(input);
  assert.equal(result.status, "unknown");
  assert.deepEqual(result.peakPowerDemand, { value: 30, unit: "power/s" });
  assert.deepEqual(raw(result, "sand").requiredRate, known(3));
  near(raw(result, "coal").requiredRate.value, 4 / 3 + 1.5 + 0.5 + 0.5);
  for (const id of ["generator-1", "generator-2"]) {
    assert.deepEqual(byId(result.sourceDemands, `${id}-coal`).requiredRate, known(0.5));
    assert.equal(byId(result.facilities, id).nominalPowerOutput.state, "unknown");
  }
  const deliveries = input.targets.map(({ id, resourceId, coreFacilityId }) =>
    ({ targetId: id, resourceId, coreFacilityId, achievedCoreInputRate: known(2) }));
  const rows = assessIndustrialDeliveries(result, deliveries);
  assert.deepEqual(rows.map((r) => r.status), ["met", "met", "met", "unknown"]);
  assert.equal(byId(rows, "silicon").gapRate.value, null);
  assert.deepEqual([result.ranking.status, result.ranking.score], ["unscored", null]);
});

test("额定发电只从同快照原生每刻功率换算一次，单槽或双检查都不能按回包数字猜单位", () => {
  for (const response of [nativeRecipe("combustion-generator"), generatorResponse1609()]) {
    const input = request([target("silicon", 36, 30)]);
    const fact = input.recipeFacts[1];
    fact.response = response;
    const evidence = input.generatorPower;
    delete input.generatorPower;
    for (const value of [1, 60, 2.75, null]) {
      response.producers[0].outputs[0].value = value;
      const result = computeIndustrialDemand(input);
      assert.equal(byId(result.facilities, "generator-1").nominalPowerOutput.value, null);
      assert.equal(raw(result, "coal").requiredRate.value, 2.5);
    }
    input.generatorPower = evidence;
    response.producers[0].outputs[0].value = 1;
    const rated = computeIndustrialDemand(input);
    assert.equal(rated.status, "ok");
    assert.deepEqual(rated.generatorPower, evidence);
    assert.deepEqual(rated.facilities.slice(1).map((f) => f.nominalPowerOutput.value), [60, 60]);
    input.generatorPower.value = 0.75;
    fact.timeScale = 1.5;
    input.coalFuel = null;
    const changed = computeIndustrialDemand(input);
    assert.equal(changed.status, "unknown");
    assert.equal(raw(changed, "coal").requiredRate.value, null);
    assert.equal(byId(changed.facilities, "generator-2").nominalPowerOutput.value, 67.5);
  }
});

test("动态检查必须逐项核实形状，拒绝多余、缺失、静态耗料和冲突检查", () => {
  for (const change of [
    (a) => { a.length = 0; }, (a) => { a.push({ ...a[0] }); },
    (a) => { delete a[1].value; }, (a) => { delete a[0].resourceId; },
    (a) => { a[1].resourceId = "item:coal"; }, (a) => { a[1].resourceId = 0; },
    (a) => { a[1].value = 1; }, (a) => { a[0].basis = "perCraft"; },
    (a) => { a[1].type = "liquid"; }, (a) => { a[1].unit = null; },
    (a) => { a[1].role = "recipe_input"; }, (a) => { a[1].optional = true; },
    (a) => { a[1].probability = 0.1; }, (a) => { a[1].filterItem = true; },
  ]) {
    const input = request();
    input.recipeFacts[2].response = generatorResponse1609();
    change(input.recipeFacts[2].response.producers[0].inputs);
    assert.throws(() => computeIndustrialDemand(input), { code: "INVALID_RECIPE" }, String(change));
  }
});

test("额定证据拒绝错配快照、配方、显示值、帧值、无单位和非正或溢出的功率", () => {
  for (const change of [
    (p) => { p.snapshotId = "other"; }, (p) => { p.recipeId = "other"; },
    (p) => { p.source = "getDisplayedPowerProduction"; }, (p) => { p.source = "PowerGraph.getLastPowerProduced"; },
    (p) => { p.unit = "power/second"; }, (p) => { delete p.unit; }, (p) => { p.evidenceRef = ""; },
    (p) => { p.value = 0; }, (p) => { p.value = Infinity; }, (p) => { p.value = Number.MAX_VALUE; },
  ]) {
    const input = request();
    change(input.generatorPower);
    assert.throws(() => computeIndustrialDemand(input), undefined, String(change));
  }
  const copper = request([target("copper", 1)]);
  copper.generatorPower = request().generatorPower;
  assert.throws(() => computeIndustrialDemand(copper));
});

test("四个交付目标分别保留有理数、整厂额定值和三窗验收门槛", () => {
  const input = request();
  const before = structuredClone(input);
  const result = computeIndustrialDemand(input);
  assert.deepEqual(input, before);
  assert.equal(result.status, "ok");
  assert.deepEqual(result.targets.map((t) => t.acceptance.minCoreNetItems), [30, 30, 16, 36]);
  assert.deepEqual(result.targets.map((t) => t.targetRate.value), [1, 1, 16 / 30, 36 / 30]);
  const graphite = byId(result.targets, "graphite");
  const silicon = byId(result.targets, "silicon");
  assert.equal(graphite.acceptance.minEfficiencyOutputRate.value, 0.6);
  assert.equal(graphite.acceptance.requireGrossOutput, true);
  assert.equal(graphite.nominalOutputRate.value, 2 / 3);
  assert.equal(silicon.acceptance.minEfficiencyOutputRate.value, 1.35);
  assert.equal(silicon.acceptance.minPowerStatus, 0.9);
  assert.equal(silicon.acceptance.requireFullMapCoverage, true);
  assert.equal(silicon.nominalOutputRate.value, 1.5);
  assert.equal(result.acceptance.warmupTicks, 1200);
  assert.equal(result.acceptance.windowTicks, 1800);
  assert.equal(result.acceptance.windowCount, 3);
  assert.equal(result.acceptance.ticksPerSecond, 60);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});

test("铜铅直送不生成工厂或电煤，天然矿需求和实际供给分开", () => {
  const result = computeIndustrialDemand(request(pilots().slice(0, 2)));
  assert.deepEqual(result.facilities, []);
  assert.deepEqual(result.plantConstruction, []);
  assert.deepEqual(result.rawTotals.map((r) => [r.resourceId, r.requiredRate]), [
    ["item:copper", known(1)], ["item:lead", known(1)],
  ]);
  assert.ok(result.targets.every((t) => t.nominalOutputRate === null && !t.acceptance.requireGrossOutput));
  assert.ok(assessIndustrialDeliveries(result, []).every((t) => t.status === "unknown" && t.gapRate.value === null));
});

test("四个煤用途独立预留，按物料汇总一次，建材与运行量分账", () => {
  const result = computeIndustrialDemand(request());
  assert.equal(result.sourceDemands.length, 7);
  const coal = raw(result, "coal");
  assert.deepEqual(coal.demandIds, ["generator-1-coal", "generator-2-coal", "press-coal", "smelter-coal"]);
  assert.deepEqual(coal.demandIds.map((id) => byId(result.sourceDemands, id).requiredRate.value), [0.5, 0.5, 4 / 3, 1.5]);
  near(coal.requiredRate.value, 4 / 3 + 1.5 + 2 * 0.5);
  assert.deepEqual(raw(result, "sand").requiredRate, known(3));
  assert.deepEqual(raw(result, "copper").requiredRate, known(1));
  assert.deepEqual(result.plantConstruction, [
    { materialId: "item:copper", amount: 155, unit: "item" }, { materialId: "item:lead", amount: 85, unit: "item" },
  ]);
  assert.deepEqual(result.peakPowerDemand, { value: 30, unit: "power/s" });
  const generators = result.facilities.filter((f) => f.blockId === "combustion-generator");
  assert.deepEqual(generators.map((f) => f.id), ["generator-1", "generator-2"]);
  assert.ok(generators.every((f) => f.count === 1 && f.nominalPowerOutput.value === 60));
  assert.ok(generators.every((f) => f.source === "vanilla-v8" && f.conditions.length === 1));
  assert.equal(result.coalFuel.evidenceRef, "native/coal-cycle");
  assert.equal(byId(result.facilities, "smelter").recipeId, "block:silicon-smelter/craft");
});

test("配方产耗、时间倍率、满载燃烧周期和逐座建造倍率随输入变化", () => {
  const input = request();
  const [press, smelter, generator] = input.recipeFacts;
  press.response.producers[0].outputs[0].value = 2;
  press.response.producers[0].inputs[0].value = 3;
  press.timeScale = 0.5;
  smelter.timeScale = 2;
  smelter.response.producers[0].inputs[1] = { ...item("sand", 4), basis: "perSecond", unit: "item/second" };
  generator.response.producers[0].metadata.itemDurationTicks = "180";
  generator.timeScale = 1.5;
  input.coalFuel.value = 2;
  input.buildCostMultiplier = 0.5;
  const result = computeIndustrialDemand(input);
  assert.equal(byId(result.sourceDemands, "press-coal").requiredRate.value, 1);
  assert.equal(byId(result.targets, "graphite").nominalOutputRate.value, 2 / 3);
  assert.equal(byId(result.targets, "silicon").nominalOutputRate.value, 3);
  assert.equal(byId(result.targets, "silicon").acceptance.minEfficiencyOutputRate.value, 2.7);
  assert.equal(raw(result, "sand").requiredRate.value, 8);
  assert.equal(raw(result, "coal").requiredRate.value, 1 + 3 + 2);
  assert.equal(result.peakPowerDemand.value, 60);
  assert.equal(byId(result.facilities, "generator-1").nominalPowerOutput.value, 90);
  assert.deepEqual(result.plantConstruction.map((r) => r.amount), [38 + 15 + 2 * 13, 15 + 13 + 2 * 8]);
});

test("工厂数按较高目标与工况向上取整，两台发电机仍分别按满载计煤", () => {
  const input = request([target("graphite", 1, 10), target("silicon", 31, 10)]);
  const press = input.recipeFacts[0].response.producers[0];
  press.craftTime.value = 120;
  press.craftTimeSeconds = 2;
  press.metadata.craftTimeTicks = "120";
  const result = computeIndustrialDemand(input);
  assert.equal(byId(result.facilities, "press").count, 2);
  assert.equal(byId(result.facilities, "smelter").count, 3);
  assert.equal(raw(result, "coal").requiredRate.value, 2 + 4.5 + 1);
  assert.equal(raw(result, "sand").requiredRate.value, 9);
  assert.equal(result.peakPowerDemand.value, 90);
  near(byId(result.targets, "silicon").acceptance.minEfficiencyOutputRate.value, 4.05);
  assert.equal(byId(result.targets, "silicon").acceptance.minCoreNetItems, 93);
});

test("动态燃料缺核实依据时煤总量未知，不能将已知部分或额定发电冒充可用供给", () => {
  const input = request();
  input.coalFuel = null;
  const result = computeIndustrialDemand(input);
  assert.equal(result.status, "unknown");
  assert.equal(raw(result, "coal").requiredRate.state, "unknown");
  assert.equal(raw(result, "coal").requiredRate.value, null);
  assert.equal(raw(result, "sand").requiredRate.value, 3);
  assert.equal(byId(result.sourceDemands, "generator-1-coal").requiredRate.value, null);
  assert.equal(byId(result.sourceDemands, "generator-2-coal").requiredRate.value, null);
  assert.equal(result.ranking.status, "unscored");
  assert.equal(result.ranking.score, null);
  const rows = assessIndustrialDeliveries(result, ["copper", "silicon"].map((name) => ({
    targetId: name, resourceId: `item:${name}`, coreFacilityId: "core", achievedCoreInputRate: known(1.5),
  })));
  assert.equal(byId(rows, "copper").status, "met");
  assert.equal(byId(rows, "silicon").status, "unknown");
  assert.equal(byId(rows, "silicon").gapRate.value, null);
});

test("验收按精确分数上取整，仅接受预热后四个相邻的真实整数边界", () => {
  assert.equal(industrialWindowMinimum(target("graphite", 31, 30).targetRate), 31);
  assert.equal(industrialWindowMinimum(target("lead", 1, 7).targetRate), 5);
  assert.equal(industrialWindowMinimum(target("lead", 300000000000001, 300000000000000).targetRate), 31);
  assert.equal(validateIndustrialWindowChain(100, [1300, 3100, 4900, 6700]), true);
  const missingEnd = [1300, 3100, 4900];
  missingEnd.length = 4;
  assert.equal(validateIndustrialWindowChain(100, missingEnd), false);
  for (const ticks of [[1299, 3099, 4899, 6699], [1300, 3100, 4900], [1300, 3101, 4900, 6700],
    [1300, 3099, 4900, 6700], [1300.5, 3100.5, 4900.5, 6700.5]]) {
    assert.equal(validateIndustrialWindowChain(100, ticks), false);
  }
});

test("缺单位、非法目标、重复目标、过期快照与矛盾预算在合同入口拒绝", () => {
  for (const change of [
    (r) => { r.targets = []; },
    (r) => { r.targets[0].resourceId = "item:metaglass"; },
    (r) => { r.targets[1].id = "copper"; },
    (r) => { r.targets[1].resourceId = "item:copper"; },
    (r) => { r.targets[1].coreFacilityId = " "; },
    (r) => { r.targets[0].allowedDrillBlockIds = ["laser-drill"]; },
    (r) => { delete r.targets[0].targetRate.unit; },
    (r) => { r.targets[0].targetRate.unit = "item/tick"; },
    (r) => { r.targets[0].targetRate.numerator = NaN; },
    (r) => { r.targets[0].targetRate.denominator = 0; },
    (r) => { r.targets[0].targetRate.numerator = -1; },
    (r) => { r.targets[0].targetRate.numerator = 0; },
    (r) => { r.targets[0].targetRate.numerator = Number.MAX_SAFE_INTEGER; },
    (r) => { r.materialBudgets.push(r.materialBudgets[0]); },
    (r) => { r.maxAdditionalFootprintTiles.value = -1; },
    (r) => { r.operatingCondition.waterBoost = true; },
    (r) => { r.recipeFacts[0].timeScale = Infinity; },
    (r) => { r.recipeFacts.push(r.recipeFacts[0]); },
    (r) => { r.coalFuel.unit = "coal/s"; },
    (r) => { r.snapshotRef.status = "STALE"; r.snapshotRef.reasonCodes.push("SNAPSHOT_EXPIRED"); },
    (r) => { r.rankingProfile.profileId = "other"; },
  ]) {
    const input = request();
    change(input);
    assert.equal(IndustrialDemandRequestSchema.safeParse(input).success, false, String(change));
  }
});

test("缺失或矛盾的原生事实不得猜数或静默换用其它压机、配方、发电燃料", () => {
  for (const change of [
    (p) => { delete p.inputs[0].unit; },
    (p) => { p.inputs[0].unit = "item/s"; },
    (p) => { p.inputs[0].value = null; },
    (p) => { p.inputs[0].type = "liquid"; },
    (p) => { p.inputs[0].optional = true; },
    (p) => { p.inputs.push(p.inputs[0]); },
    (p) => { p.outputs[0].outputMode = "probabilistic"; },
    (p) => { p.outputs[0].value = 0; },
    (p) => { p.outputs[0].resourceId = "item:silicon"; },
    (p) => { p.status = "conditional"; },
    (p) => { p.conditions.push("需要未知的环境"); },
    (p) => { p.craftTime.unit = null; },
    (p) => { p.craftTimeSeconds = 0.67; },
    (p) => { p.metadata.craftTimeTicks = "60"; },
    (p) => { p.buildCost[0].basis = "perCraft"; },
    (p) => { p.producer = "multi-press"; },
    (p, s) => { s.inputs.splice(1, 1); },
    (p, s) => { s.inputs[2].unit = "power/tick"; },
    (p, s, g) => { g.metadata.itemDurationTicks = "120 ticks"; },
    (p, s, g) => { g.inputs[0].resourceId = "item:pyratite"; },
    (p, s, g, r) => { r.recipeFacts[0].response.producers.push(p); },
    (p, s, g, r) => { r.coalFuel.recipeId = "other"; },
  ]) {
    const input = request();
    change(...input.recipeFacts.map((fact) => fact.response.producers[0]), input);
    assert.throws(() => computeIndustrialDemand(input), undefined, String(change));
  }
});

test("不同矿格可来自同一矿簇，同用途合流，跨用途余量不得抵扣", () => {
  const result = computeIndustrialDemand(request());
  const drill = (id, x, demandId) => ({
    drillId: id, drillBlockId: "mechanical-drill", demandId, resourceId: "item:coal",
    effectiveOreTiles: [{ x, y: 0 }], nativeMultiplier: 1, baseTicks: 60,
    hardnessTicksPerHardness: 0, hardness: 2,
  });
  const first = drill("a", 1, "press-coal");
  const second = drill("b", 2, "press-coal");
  const supplies = [first, second, drill("c", 3, "smelter-coal")];
  const rows = assessIndustrialSupply(result, supplies);
  assert.equal(byId(rows, "press-coal").status, "met");
  assert.equal(byId(rows, "smelter-coal").status, "unmet");
  assert.equal(byId(rows, "smelter-coal").gapRate.value, 0.5);
  assert.equal(byId(rows, "generator-1-coal").status, "unknown");
  for (const duplicate of [
    first, drill("a", 4, "generator-1-coal"), drill("d", 1, "generator-2-coal"),
    drill("d", 4, "smelter-sand"), drill("d", 4, "missing"),
    drill("d", -1, "press-coal"),
    { ...second, effectiveOreTiles: [{ x: 2, y: 0 }, { x: 2, y: 0 }] },
  ]) assert.throws(() => assessIndustrialSupply(result, [first, duplicate]));
});

test("同一响应允许其它真实生产者并排，不得隐藏同方块冲突或混入其它来源", () => {
  const input = request([target("graphite", 16, 30)]);
  const response = input.recipeFacts[0].response;
  const alternative = structuredClone(response.producers[0]);
  alternative.id = "block:multi-press/craft";
  alternative.producer = alternative.metadata.block = "multi-press";
  alternative.outputs[0].value = 99;
  response.producers.unshift(alternative);
  const result = computeIndustrialDemand(input);
  assert.equal(result.targets[0].nominalOutputRate.value, 2 / 3);
  assert.equal(raw(result, "coal").requiredRate.value, 4 / 3);
  alternative.metadata.source = "tmi-3.3";
  assert.throws(() => computeIndustrialDemand(input), { code: "MIXED_SOURCE" });
  alternative.metadata.source = "recipe";
  alternative.metadata.block = "graphite-press";
  assert.throws(() => computeIndustrialDemand(input), { code: "INVALID_RECIPE" });
});

test("发电燃料和建材必须是确定用量，不能把带概率的数量当成确定输入", () => {
  for (const field of ["inputs", "buildCost"]) {
    const input = request([target("silicon", 36, 30)]);
    input.recipeFacts[1].response.producers[0][field][0].probability = 0.8;
    assert.throws(() => computeIndustrialDemand(input), { code: "INVALID_RECIPE" });
  }
});

test("整数厂数、成品出口和独立料路可逐台复算，调换响应或目标顺序不改变需求", () => {
  const input = request([target("silicon", 3), target("graphite", 1)]);
  const result = computeIndustrialDemand(input);
  input.recipeFacts.reverse();
  input.targets.reverse();
  for (const fact of input.recipeFacts) fact.response.producers[0].inputs.reverse();
  assert.deepEqual(computeIndustrialDemand(input), result);
  const silicon = byId(result.targets, "silicon");
  assert.equal(silicon.producerId, "smelter");
  assert.equal(silicon.outputPerFactoryRate.value, 1.5);
  assert.equal(silicon.nominalOutputRate.value, 3);
  assert.equal(byId(result.sourceDemands, "smelter-sand").perConsumerRate.value, 3);
  assert.equal(byId(result.sourceDemands, "smelter-sand").requiredRate.value, 6);
  assert.equal(byId(result.targets, "graphite").minOperatingRate.value, 1);
  assert.equal(byId(result.facilities, "press").count, 2);
});

test("逐项目标沿用 1e-9 精度，未知送达、不同物料和错误核心不得补差，联合预算只引用一份", () => {
  const input = request();
  input.maxAdditionalFootprintTiles = { kind: "unbounded" };
  const result = computeIndustrialDemand(input);
  const delivery = (name, value) => ({
    targetId: name, resourceId: `item:${name}`, coreFacilityId: "core", achievedCoreInputRate: known(value),
  });
  const copper = delivery("copper", 5);
  const rows = assessIndustrialDeliveries(result, [
    copper, delivery("lead", 1 - 2e-9), delivery("graphite", 16 / 30 - 5e-10),
    { ...delivery("silicon", 2), achievedCoreInputRate: {
      state: "unknown", value: null, unit: "item/s", reasonCodes: ["CAPACITY_UNKNOWN"],
    } },
  ]);
  assert.deepEqual(rows.map((row) => row.status), ["met", "unmet", "met", "unknown"]);
  near(rows[1].gapRate.value, 2e-9);
  assert.equal(rows[2].gapRate.value, 0);
  assert.deepEqual(rows[3].gapRate.reasonCodes, ["CAPACITY_UNKNOWN"]);
  assert.equal(result.ranking.profileId, "meet_target_balanced_v2");
  assert.equal(result.ranking.status, "unscored");
  assert.equal(result.ranking.score, null);
  assert.deepEqual(result.ranking.materialBudgets, input.materialBudgets);
  assert.deepEqual(result.ranking.maxAdditionalFootprintTiles, { kind: "unbounded" });
  assert.throws(() => assessIndustrialDeliveries(result, [copper, copper]));
  assert.throws(() => assessIndustrialDeliveries(result, [{ ...copper, resourceId: "item:lead" }]));
  assert.throws(() => assessIndustrialDeliveries(result, [{ ...copper, coreFacilityId: "other" }]));
});

test("四项速率和预算可直接放入旧 RankingResult，精确分数仍可复算窗口", () => {
  const result = computeIndustrialDemand(request());
  const { materialBudgets, maxAdditionalFootprintTiles, ...ranking } = result.ranking;
  for (const row of result.targets) {
    const ref = { targetRate: row.targetRate, materialBudgets, maxAdditionalFootprintTiles };
    const parsed = RankingResultSchema.parse({
      ...ranking, schemaVersion: 1, rankingId: `pending-${row.id}`, evaluationId: row.id, targetBudgetReference: ref,
    });
    assert.equal(parsed.score, null);
    assert.equal(industrialWindowMinimum(row.exactTargetRate), row.acceptance.minCoreNetItems);
  }
});

test("用旧单矿实际候选核对工业目标和预算参照可复现旧 J，缺面积参照仍未评分", async () => {
  const file = new URL("./fixtures/l2-m1/01-copper-mine-to-core.json", import.meta.url);
  const { request: old, bestOf } = solveFixture(JSON.parse(await readFile(file, "utf8")));
  const input = request([target("copper", 35, 100)]);
  input.snapshotRef = old.snapshotRef;
  input.operatingCondition = old.operatingCondition;
  input.materialBudgets = old.materialBudgets;
  input.maxAdditionalFootprintTiles = old.maxAdditionalFootprintTiles;
  input.rankingProfile = old.rankingProfile;
  const { evaluation, ranking } = bestOf.bestCandidate;
  function rank() {
    const result = computeIndustrialDemand(input);
    assert.deepEqual(result.targets[0].targetRate, old.target.targetRate);
    return rankMiningEvaluation(evaluation, {
      targetRate: result.targets[0].targetRate.value, profileVersion: result.ranking.profileVersion,
      materialBudgets: result.ranking.materialBudgets, maxAdditionalFootprintTiles: result.ranking.maxAdditionalFootprintTiles,
    });
  }
  const scored = rank();
  assert.equal(scored.status, "scored");
  assert.equal(scored.score, ranking.score);
  input.maxAdditionalFootprintTiles = { kind: "unbounded" };
  const unscored = rank();
  assert.deepEqual([unscored.status, unscored.score], ["unscored", null]);
  assert.equal(evaluation.target.status, "met");
});

test("任意非空样板组合按来源逐项守恒，机组只随硅线出现", () => {
  for (let mask = 1; mask < 16; mask++) {
    const targets = pilots().filter((_, i) => mask & (1 << i));
    const result = computeIndustrialDemand(request(targets));
    assert.equal(result.targets.length, targets.length);
    assert.equal(result.facilities.filter((f) => f.blockId === "combustion-generator").length, mask & 8 ? 2 : 0);
    assert.ok(result.facilities.every((f) => f.buildCost.every((q) => q.unit === "item")));
    const ids = result.rawTotals.flatMap((r) => r.demandIds);
    assert.equal(new Set(ids).size, result.sourceDemands.length);
    for (const total of result.rawTotals) {
      const rows = total.demandIds.map((id) => byId(result.sourceDemands, id));
      assert.ok(rows.every((r) => r.resourceId === total.resourceId));
      near(total.requiredRate.value, rows.reduce((sum, r) => sum + r.requiredRate.value, 0));
    }
  }
});

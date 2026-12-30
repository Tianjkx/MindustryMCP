import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";
import {
  BenchmarkRunSchema,
  EvaluationResultSchema,
  RankingResultSchema,
} from "../dist/planning/contracts.js";
import { runPlannerCli } from "../dist/planning/cli.js";
import {
  distributeStaticBudget,
  isUniqueWinner,
  PlannerInputError,
  runJointBeamSearch,
  runThreeLayerBenchmark,
  solveFixture,
  STRATEGY_REGISTRATION_ORDER,
} from "../dist/planning/solver.js";

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const fixtureDirectory = path.join(testDirectory, "fixtures", "l2-m1");
const repositoryRoot = path.resolve(testDirectory, "..", "..");
const fixtureIds = [
  "01-copper-mine-to-core",
  "02-graphite-press",
  "03-silicon-smelter",
  "04-metaglass-shared-upstream",
];

async function loadFixture(id) {
  return JSON.parse(await readFile(path.join(fixtureDirectory, `${id}.json`), "utf8"));
}

function p(x, y = 0) {
  return { x, y };
}

function makeJointInput({ channelBlocked = false, blockIds = ["belt", "titanium-belt"] } = {}) {
  const drills = channelBlocked
    ? [{ id: "d1", x: 0, y: 0, supply: 4 }, { id: "d2", x: 0, y: 2, supply: 4 }, { id: "d3", x: 3, y: 1, supply: 0 }]
    : [{ id: "d1", x: 0, y: 0, supply: 4 }, { id: "d2", x: 0, y: 2, supply: 4 }];
  const core = p(4, 1);
  const allowed = new Set([
    "0,0", "1,0", "2,0", "3,0",
    "0,2", "1,2", "2,2", "3,2",
    "3,1", "4,1",
  ]);
  const blockedTiles = [];
  for (let x = 0; x <= 4; x += 1) {
    for (let y = 0; y <= 2; y += 1) {
      if (!allowed.has(`${x},${y}`)) blockedTiles.push(p(x, y));
    }
  }
  if (channelBlocked) blockedTiles.push(p(3, 1));
  const snapshotRef = {
    schemaVersion: 1,
    snapshotId: "joint-channel-snapshot",
    source: { kind: "fixture", fixtureId: "joint-channel", fixtureVersion: "1" },
    status: "CURRENT",
    sampledTick: 1,
    rulesFingerprint: "rules-joint",
    mapFingerprint: "map-joint",
    contentDataDigest: "content-joint",
    gameVersion: "v8-160.9",
    reasonCodes: [],
  };
  const blockFacts = {
    drill: {
      role: "drill",
      ports: [{ id: "out", role: "output" }],
      acceptsItems: false,
      footprintOffsets: [p(0)],
      constructionCost: {},
    },
    belt: {
      role: "belt",
      ports: [{ id: "in", role: "input" }, { id: "out", role: "output" }],
      acceptsItems: true,
      itemFilter: {},
      footprintOffsets: [p(0)],
      constructionCost: { "item:copper": 1 },
      nominalCapacityRate: { state: "known", value: 5 },
      externalReservedRate: { state: "known", value: 0 },
    },
    "titanium-belt": {
      role: "belt",
      ports: [{ id: "in", role: "input" }, { id: "out", role: "output" }],
      acceptsItems: true,
      itemFilter: {},
      footprintOffsets: [p(0)],
      constructionCost: { "item:copper": 2 },
      nominalCapacityRate: { state: "known", value: 8 },
      externalReservedRate: { state: "known", value: 0 },
    },
    core: {
      role: "core",
      ports: [{ id: "in", role: "input" }],
      acceptsItems: true,
      itemFilter: {},
      footprintOffsets: [p(0)],
      constructionCost: {},
    },
  };
  const miningSnapshot = {
    snapshotRef,
    operatingCondition: {
      id: "dry-steady-v1",
      miningMode: "dry",
      waterBoost: false,
      timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills",
      externalOccupancyMode: "conservative_reserved_E",
      continuousCoreAcceptance: true,
    },
    targetOreResourceId: "item:copper",
    targetRate: { state: "known", value: 8 },
    targetCoreFacilityId: "core",
    oreTiles: drills.length,
    blockFacts,
    drills: drills.map((drill) => ({ facilityId: drill.id, supplyRate: { state: "known", value: drill.supply }, coveredOreTiles: [p(drill.x, drill.y)] })),
    capacities: [],
    existingOccupiedTiles: [],
    materialBudgets: [{ materialId: "item:copper", limit: { kind: "bounded", value: 100 } }],
    maxAdditionalFootprintTiles: { kind: "bounded", value: 100 },
    rankingProfileVersion: "2",
    gameVersion: "v8-160.9",
    contentDataDigest: "content-joint",
  };
  return {
    miningSnapshot,
    bounds: { minX: 0, maxX: 4, minY: 0, maxY: 2 },
    blockedTiles,
    drillPositions: drills.map((drill) => ({
      facilityId: drill.id,
      blockId: "drill",
      position: p(drill.x, drill.y),
      outletPorts: [{ portId: "out", direction: "east" }],
    })),
    coreReceives: [{ facilityId: "core", blockId: "core", position: core, portId: "in", approachDirections: ["east"] }],
    transportBlockIds: blockIds,
  };
}

function jointBudget(overrides = {}) {
  return {
    graphNodeExpansions: 5000,
    beamStatesExpanded: 8,
    routeQueries: 1000,
    candidateChecks: 100,
    preflightCalls: 100,
    candidateCount: 32,
    memoryBytes: 4_000_000,
    wallTimeMs: 10_000,
    ...overrides,
  };
}

test("四个递进 fixture 都走共用管线，重复求解保持字节级确定性", async () => {
  for (const fixtureId of fixtureIds) {
    const fixture = await loadFixture(fixtureId);
    const first = solveFixture(fixture, { budget: 36 });
    const second = solveFixture(fixture, { budget: 36 });
    assert.equal(first.fixtureId, fixtureId);
    assert.equal(first.spatial.status, "FEASIBLE");
    assert.ok(first.productionDemand.branches.length > 0);
    assert.equal(first.request.target.targetRate.unit, "item/s");
    assert.equal(first.bestOf.strategyStats.length, STRATEGY_REGISTRATION_ORDER.length);
    assert.equal(JSON.stringify(first), JSON.stringify(second));
    for (const candidate of first.bestOf.alternatives) {
      if (candidate.evaluation) EvaluationResultSchema.parse(JSON.parse(JSON.stringify(candidate.evaluation)));
      if (candidate.ranking) RankingResultSchema.parse(JSON.parse(JSON.stringify(candidate.ranking)));
    }
  }
});
test("fair_benchmark 静态均分按固定注册顺序发放余数", () => {
  const five = STRATEGY_REGISTRATION_ORDER.slice(0, 5);
  assert.deepEqual(Object.values(distributeStaticBudget(61, five)), [13, 12, 12, 12, 12]);
  assert.deepEqual(distributeStaticBudget(61, five), {
    independent_astar: 13,
    comb_layout: 12,
    bridge_lattice: 12,
    shared_trunk_dijkstra: 12,
    partitioned_outlets: 12,
  });
});

test("固定钻位层让所有策略使用同一组钻头坐标", async () => {
  const fixture = await loadFixture("02-graphite-press");
  const independent = solveFixture(fixture, {
    strategies: ["independent_astar"],
    budget: 24,
    spatialMode: "fixed_drills",
  });
  const comb = solveFixture(fixture, {
    strategies: ["comb_layout"],
    budget: 24,
    spatialMode: "fixed_drills",
  });
  const drillPoints = (result) => result.bestOf.bestCandidate.candidate.placements
    .filter((placement) => placement.blockId === fixture.drill.blockId)
    .map((placement) => `${placement.position.x},${placement.position.y}`)
    .sort();
  assert.ok(independent.bestOf.bestCandidate);
  assert.ok(comb.bestOf.bestCandidate);
  assert.deepEqual(drillPoints(independent), drillPoints(comb));
});

test("joint beam 会挪开唯一通道钻位并保留 T=8 的可升级完整候选", () => {
  const open = makeJointInput();
  const blocked = makeJointInput({ channelBlocked: true });
  const result = runJointBeamSearch([
    { variantId: "channel-occupied", input: blocked },
    { variantId: "channel-open-after-drill-move", input: open },
  ], { targetRate: 8, budget: jointBudget(), deterministic: true });
  const best = result.candidates.find((candidate) => candidate.evaluation?.target.status === "met");
  assert.ok(best, "移动钻位后应能共享已允许的升级通道");
  assert.equal(best.evaluation.production.Qin.value, 8);
  assert.equal(best.candidate.algorithmId, "joint_beam_search");
  assert.equal(result.beamWidth, 8);
  assert.equal(result.beamWidthTruncated, false);
});

test("束宽淘汰只报 PARTIAL 诊断，不将未探索布局报成 INFEASIBLE", () => {
  const blocked = makeJointInput({ channelBlocked: true });
  const variants = Array.from({ length: 9 }, (_, index) => ({ variantId: `blocked-${index}`, input: blocked }));
  const result = runJointBeamSearch(variants, { targetRate: 8, budget: jointBudget(), deterministic: true });
  assert.equal(result.beamWidthTruncated, true);
  assert.equal(result.status, "PARTIAL");
  assert.ok(result.partialBest);
  assert.equal(result.candidates.length, 0);
});

test("预算或墙钟截断时保留已得到的最佳候选并标明 WALL_TIME", () => {
  const open = makeJointInput();
  const blocked = makeJointInput({ channelBlocked: true });
  const budgetCut = runJointBeamSearch([
    { variantId: "a-channel-open", input: open },
    { variantId: "z-channel-blocked", input: blocked },
  ], { targetRate: 8, budget: jointBudget({ beamStatesExpanded: 1 }), deterministic: true });
  assert.equal(budgetCut.status, "BUDGET_EXHAUSTED");
  assert.ok(budgetCut.candidates.some((candidate) => candidate.evaluation?.feasibility.status === "valid"));

  const wallCut = runJointBeamSearch([
    { variantId: "a-channel-open", input: open },
    { variantId: "z-channel-blocked", input: blocked },
  ], { targetRate: 8, budget: jointBudget({ wallTimeMs: 0 }), deterministic: false });
  assert.equal(wallCut.status, "BUDGET_EXHAUSTED");
  assert.equal(wallCut.wallTimeExceeded, true);
  assert.ok(wallCut.candidates.some((candidate) => candidate.evaluation?.feasibility.status === "valid"));
});

test("dynamic_best_of 保留总预算上限并区分逻辑申请与重复执行的物理调用", async () => {
  const fixture = await loadFixture("01-copper-mine-to-core");
  const result = solveFixture(fixture, {
    strategies: ["independent_astar", "joint_beam_search"],
    mode: "dynamic_best_of",
    budget: 20,
    deterministic: true,
  });
  assert.equal(result.bestOf.mode, "dynamic_best_of");
  assert.equal(result.bestOf.sharedCacheEnabled, true);
  assert.equal(Object.values(result.bestOf.budgetAllocatedByStrategy).reduce((sum, value) => sum + value, 0), 20);
  assert.ok(result.bestOf.strategyStats.every((stat) => stat.logicalCalls >= 1 && stat.physicalCalls >= 0));
  assert.ok(result.bestOf.warmStartTransfers.every((entry) => entry.borrowedBudget >= 0));
});

test("solver 在真实墙钟截断时保留赢家并在 EvaluationResult 与 BestOfResult 标记 WALL_TIME", async () => {
  const fixture = await loadFixture("01-copper-mine-to-core");
  const result = solveFixture(fixture, {
    strategies: ["joint_beam_search"],
    mode: "fair_benchmark",
    budget: 24,
    deterministic: false,
    wallTimeMs: 0,
  });
  assert.ok(result.bestOf.bestCandidate);
  assert.ok(result.bestOf.truncatedBy.includes("WALL_TIME"));
  assert.deepEqual(result.bestOf.bestCandidate.evaluation.plannerStats.truncatedBy, ["WALL_TIME"]);
});

test("只有单一来源且移除后等总预算结果退化才计独有赢家", () => {
  assert.equal(isUniqueWinner({
    sourceStrategies: ["joint_beam_search", "independent_astar"],
    winnerScore: 0.2,
    winnerPhysicalMet: true,
    removedBestScore: 3,
    removedPhysicalMet: false,
  }), false);
  assert.equal(isUniqueWinner({
    sourceStrategies: ["joint_beam_search"],
    winnerScore: 0.2,
    winnerPhysicalMet: true,
    removedBestScore: 0.2,
    removedPhysicalMet: true,
  }), false);
  assert.equal(isUniqueWinner({
    sourceStrategies: ["joint_beam_search"],
    winnerScore: 0.2,
    winnerPhysicalMet: true,
    removedBestScore: 0.4,
    removedPhysicalMet: true,
  }), true);
  assert.equal(isUniqueWinner({
    sourceStrategies: ["joint_beam_search"],
    winnerScore: 0.2,
    winnerPhysicalMet: true,
    removedBestScore: 0.2,
    removedPhysicalMet: false,
  }), true);
});

test("基准只把经等总预算消融确认的赢家计为独有赢家", async () => {
  const fixture = await loadFixture("02-graphite-press");
  const benchmark = runThreeLayerBenchmark(fixture, { budget: 60 });
  const fixedDrills = benchmark.layers.find((layer) => layer.layerId === "fixed_drills");
  const endToEnd = benchmark.layers.find((layer) => layer.layerId === "end_to_end");
  const ablationLayer = benchmark.layers.find((layer) => layer.layerId === "fixed_total_budget_best_of_ablation");
  assert.deepEqual(fixedDrills.uniqueWinnerStrategies, []);
  assert.deepEqual(endToEnd.uniqueWinnerStrategies, ablationLayer.uniqueWinnerStrategies);
  for (const strategy of endToEnd.uniqueWinnerStrategies) {
    const ablation = ablationLayer.ablations.find((entry) => entry.removedStrategy === strategy);
    assert.ok(ablation);
    assert.ok(!ablation.physicalMet || ablation.bestScore === null || ablation.bestScore > endToEnd.bestScore + 1e-9);
  }
});

test("三层公平基准严格通过 BenchmarkRunSchema，valid && met 与未评分独立统计", async () => {
  const source = await loadFixture("01-copper-mine-to-core");
  const fixture = { ...source, miningSnapshot: { ...source.miningSnapshot, materialBudgets: [] } };
  const benchmark = runThreeLayerBenchmark(fixture, {
    strategies: ["independent_astar", "joint_beam_search"],
    budget: 24,
    deterministic: true,
  });
  assert.deepEqual(benchmark.layers.map((layer) => layer.layerId), ["fixed_drills", "end_to_end", "fixed_total_budget_best_of_ablation"]);
  for (const layer of benchmark.layers) {
    for (const run of layer.runs) {
      const parsed = BenchmarkRunSchema.parse(JSON.parse(JSON.stringify(run)));
      const met = parsed.tasks.filter((task) => task.physicalFeasibility === "valid" && task.targetStatus === "met").length;
      assert.equal(parsed.summary.physicalMetCount, met);
      assert.equal(parsed.summary.unscoredValidCount, parsed.tasks.filter((task) => task.physicalFeasibility === "valid" && task.targetStatus === "met" && task.rankingStatus === "unscored").length);
    }
  }
  assert.ok(benchmark.layers[1].runs.some((run) => run.summary.physicalMetCount === 1 && run.summary.unscoredValidCount === 1));
});

test("CLI 正例返回严格 JSON；非法参数返回结构化错误和非零退出码", async () => {
  const positive = await runPlannerCli([
    "--fixture", "mcp-server/test/fixtures/l2-m1/01-copper-mine-to-core.json",
    "--strategies", "independent_astar",
    "--mode", "fair_benchmark",
    "--budget", "24",
  ], repositoryRoot);
  assert.equal(positive.exitCode, 0);
  assert.equal(positive.output.ok, true);
  const negative = await runPlannerCli(["--fixture", "missing.json", "--mode", "invalid"], repositoryRoot);
  assert.equal(negative.exitCode, 2);
  assert.equal(negative.output.ok, false);
  assert.equal(negative.output.error.code, "INVALID_MODE");
  const fixture = await loadFixture("01-copper-mine-to-core");
  assert.throws(() => solveFixture({ ...fixture, productionTargets: [] }), (error) => {
    assert.ok(error instanceof PlannerInputError);
    assert.equal(error.code, "MISSING_TARGET");
    return true;
  });
});

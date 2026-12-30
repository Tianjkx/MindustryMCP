import assert from "node:assert/strict";
import test from "node:test";
import {
  BudgetLimitSchema,
  BenchmarkRunSchema,
  EvaluationResultSchema,
  PlanRunStatusSchema,
  PlanningRequestSchema,
  RankingResultSchema,
  SnapshotRefSchema,
} from "../dist/planning/contracts.js";

const bounded = (value) => ({ kind: "bounded", value });
const knownRate = (value) => ({ state: "known", value, unit: "item/s", reasonCodes: [] });
const knownRatio = (value) => ({ state: "known", value, unit: "ratio", reasonCodes: [] });
const unknownRatio = (reasonCode = "SCAN_TRUNCATED") => ({
  state: "unknown",
  value: null,
  unit: "ratio",
  reasonCodes: [reasonCode],
});
const knownTiles = (value) => ({ state: "known", value, unit: "tile", reasonCodes: [] });

function snapshotRef(overrides = {}) {
  return {
    schemaVersion: 1,
    snapshotId: "snap-fixture-01",
    source: { kind: "fixture", fixtureId: "serpulo-small-vein", fixtureVersion: "1" },
    status: "CURRENT",
    sampledTick: 600,
    rulesFingerprint: "rules-sha256:rules-01",
    mapFingerprint: "map-sha256:map-01",
    contentDataDigest: "content-sha256:content-01",
    gameVersion: "v8-160.9",
    reasonCodes: [],
    ...overrides,
  };
}

function operatingCondition() {
  return {
    id: "serpulo-dry-steady-v1",
    miningMode: "dry",
    waterBoost: false,
    timeBasis: "steady_state_rate",
    targetBasis: "planned_new_cluster_drills",
    externalOccupancyMode: "conservative_reserved_E",
    continuousCoreAcceptance: true,
  };
}

function budgetVector() {
  return {
    graphNodeExpansions: bounded(1000),
    beamStatesExpanded: bounded(128),
    routeQueries: bounded(256),
    candidateChecks: bounded(64),
    preflightCalls: bounded(64),
    candidateCount: bounded(16),
    memoryBytes: bounded(64_000_000),
    wallTimeMs: bounded(5000),
  };
}

function planningRequest(overrides = {}) {
  return {
    schemaVersion: 1,
    requestId: "request-01",
    snapshotRef: snapshotRef(),
    target: {
      oreResourceId: "item:copper-ore",
      seedTile: { x: 12, y: 8 },
      coreFacilityId: "core-alpha",
      targetRate: { value: 4, unit: "item/s" },
    },
    operatingCondition: operatingCondition(),
    flowModel: "directed_merge_tree_v1",
    strategies: ["independent_astar", "comb_layout"],
    allowedDrillBlockIds: ["mechanical-drill", "pneumatic-drill"],
    allowedTransportBlockIds: ["conveyor", "titanium-conveyor", "bridge-conveyor"],
    materialBudgets: [{ materialId: "item:copper", limit: bounded(100) }],
    maxAdditionalFootprintTiles: bounded(80),
    requireTarget: true,
    rankingProfile: { profileId: "meet_target_balanced_v2", profileVersion: "2" },
    budget: budgetVector(),
    ...overrides,
  };
}

function evaluationResult(overrides = {}) {
  const snapshot = snapshotRef();
  const beltKey = { kind: "belt_tile", position: { x: 14, y: 8 } };
  return {
    schemaVersion: 1,
    evaluationId: "eval-01",
    evaluationVersion: 1,
    evaluatorVersion: "l2-evaluator-dev-01",
    candidateId: "candidate-01",
    algorithmId: "independent_astar",
    flowModel: "directed_merge_tree_v1",
    gameVersion: snapshot.gameVersion,
    contentDataDigest: snapshot.contentDataDigest,
    snapshotRef: snapshot,
    operatingCondition: operatingCondition(),
    flowTopology: {
      topologyId: "topology-01",
      topologyDigest: "topology-sha256:topology-01",
      sourceOutlets: [{
        drillFacilityId: "drill-01",
        outletPortId: "drill-01-out",
        outletEdgeId: "edge-drill-to-belt",
      }],
      destination: { coreFacilityId: "core-alpha", coreReceivePortId: "core-alpha-in-01" },
      segmentIds: ["segment-belt-01", "segment-core-01"],
      support: { status: "supported" },
    },
    feasibility: { status: "valid", reasonCodes: [], affectedFacilityIds: [] },
    target: {
      status: "met",
      targetRate: knownRate(4),
      achievedCoreInputRate: knownRate(5.6),
      targetAchievementRatio: {
        state: "known",
        value: 1.4,
        unit: "ratio",
        reasonCodes: [],
      },
      gapRate: knownRate(0),
    },
    production: {
      Qout: knownRate(6),
      Qconn: knownRate(5.8),
      Qin: knownRate(5.6),
      productionLossRate: knownRate(0.4),
      realizationRatio: knownRatio(5.6 / 6),
      drillCounts: { total: 2, connected: 2, effective: 2, effectiveRatio: knownRatio(1) },
    },
    transport: {
      capacityResources: [{
        resourceId: "capacity-belt-14-8",
        key: beltKey,
        nominalCapacityRate: knownRate(10),
        externalReservedRate: knownRate(2),
        usableCapacityRate: knownRate(8),
        intentDemandRate: knownRate(12),
        preLocalCapacitySupplyRate: knownRate(8),
        assignedRate: knownRate(8),
        demandLoadRatio: {
          state: "known",
          value: 1.5,
          unit: "ratio",
          reasonCodes: [],
        },
        assignedLoadRatio: knownRatio(1),
        reusedExistingSegment: true,
        externalCapacityReserved: true,
        touchesProtectedExistingCapacity: true,
        evidenceRefs: ["evidence-capacity-01", "evidence-external-flow-01"],
      }],
      averageLoadRatio: knownRatio(1),
      peakLoadRatio: knownRatio(1),
      overloadedFacilityCount: 1,
    },
    bottlenecks: [{
      type: "transport_capacity",
      reasonCode: "JOINT_CAPACITY_LIMIT",
      affectedFacilityIds: ["belt-14-8", "core-alpha"],
      position: { x: 14, y: 8 },
      evidenceRefs: ["evidence-capacity-01"],
      affectedRate: knownRate(2),
    }],
    counterfactuals: {
      spec: "transport_capacity_relax_v1",
      relaxScope: "include_reused_existing_segments",
      maxRecoverableCoreInputRate: knownRate(3),
      results: [
        {
          scope: { kind: "capacity_resource", capacityResourceId: "capacity-belt-14-8", key: beltKey },
          coreInputAfterRelax: knownRate(7),
          deltaCoreInputRate: knownRate(1.4),
          touchesProtectedExistingCapacity: true,
          affectedFacilityIds: ["belt-14-8"],
        },
        {
          scope: { kind: "theoretical_all_capacity" },
          coreInputAfterRelax: knownRate(8.6),
          deltaCoreInputRate: knownRate(3),
          touchesProtectedExistingCapacity: true,
          affectedFacilityIds: ["belt-14-8", "core-alpha"],
        },
      ],
    },
    costs: {
      newConstruction: [{ materialId: "item:copper", amount: 30, unit: "item" }],
      replacementConstruction: [],
      demolition: [],
      refund: [],
      reusedFacilityCount: 1,
    },
    space: {
      oreTiles: knownTiles(12),
      coveredOreTiles: knownTiles(6),
      drillFootprintTiles: knownTiles(8),
      facilityFootprintTiles: knownTiles(18),
      newFacilityFootprintTiles: knownTiles(14),
      additionalFootprintTiles: knownTiles(12),
      boundingAreaTiles: knownTiles(24),
      coverageRatio: knownRatio(6 / 12),
      utilizationRatio: knownRatio(6 / 8),
    },
    unknownReasons: [],
    observations: {
      measuredCoreInput: { windowTicks: 120, rate: knownRate(5.2), basis: "observed" },
      inventoryNetChange: {
        state: "known",
        windowTicks: 60,
        materialId: "item:copper-ore",
        amount: 5.2,
        unit: "item",
        basis: "inventory_net_change",
        reasonCodes: [],
      },
    },
    evaluationCost: { elapsedMs: 14.5, evaluatorNodeVisits: 48, counterfactualEvaluations: 2 },
    plannerStats: {
      graphNodeExpansions: 120,
      beamStatesExpanded: 0,
      routeQueries: 2,
      candidateChecks: 1,
      preflightCalls: 2,
      candidatesProduced: 1,
      truncatedBy: [],
    },
    ...overrides,
  };
}

function rankingResult(overrides = {}) {
  return {
    schemaVersion: 1,
    rankingId: "rank-01",
    evaluationId: "eval-01",
    profileId: "meet_target_balanced_v2",
    profileVersion: "2",
    targetBudgetReference: {
      targetRate: { value: 4, unit: "item/s" },
      materialBudgets: [{ materialId: "item:copper", limit: bounded(100) }],
      maxAdditionalFootprintTiles: bounded(80),
    },
    status: "unscored",
    score: null,
    components: { materialCostComponent: null, areaComponent: null },
    reasonCodes: ["NO_CAPACITY_PROFILE"],
    ...overrides,
  };
}

function benchmarkRun(overrides = {}) {
  const tasks = [
    {
      taskId: "task-valid-met-unscored",
      snapshotRef: snapshotRef(),
      terminalStatus: "FEASIBLE",
      physicalFeasibility: "valid",
      targetStatus: "met",
      rankingStatus: "unscored",
      bestEvaluationId: "eval-01",
      bestRankingId: "rank-01",
      elapsedMs: 10,
    },
    {
      taskId: "task-unknown-met",
      snapshotRef: snapshotRef({ snapshotId: "snap-unknown-02" }),
      terminalStatus: "UNKNOWN",
      physicalFeasibility: "unknown",
      targetStatus: "met",
      rankingStatus: "unscored",
      bestEvaluationId: null,
      bestRankingId: null,
      elapsedMs: 20,
    },
    {
      taskId: "task-invalid-met",
      snapshotRef: snapshotRef({ snapshotId: "snap-invalid-03" }),
      terminalStatus: "INFEASIBLE",
      physicalFeasibility: "invalid",
      targetStatus: "met",
      rankingStatus: "excluded",
      bestEvaluationId: null,
      bestRankingId: null,
      elapsedMs: 30,
    },
    {
      taskId: "task-valid-unmet-scored",
      snapshotRef: snapshotRef({ snapshotId: "snap-unmet-04" }),
      terminalStatus: "FEASIBLE",
      physicalFeasibility: "valid",
      targetStatus: "unmet",
      rankingStatus: "scored",
      bestEvaluationId: "eval-04",
      bestRankingId: "rank-04",
      elapsedMs: 40,
    },
  ];
  return {
    schemaVersion: 1,
    benchmarkRunId: "benchmark-run-01",
    suiteId: "serpulo-dry-fixtures",
    suiteVersion: "1",
    lockedTaskSetDigest: "tasks-sha256:taskset-01",
    algorithmId: "independent_astar",
    operatingCondition: operatingCondition(),
    flowModel: "directed_merge_tree_v1",
    rankingProfileId: "meet_target_balanced_v2",
    rankingProfileVersion: "2",
    budget: budgetVector(),
    runStatus: "COMPLETED",
    tasks,
    summary: {
      totalTaskCount: 4,
      validTaskCount: 2,
      invalidTaskCount: 1,
      unknownTaskCount: 1,
      physicalMetCount: 1,
      physicalMetRate: knownRatio(0.25),
      unscoredValidCount: 1,
      allTaskElapsedMs: 100,
      successfulTaskElapsedMs: 10,
    },
    ...overrides,
  };
}

test("接受干采 PlanningRequest、版本化 fixture/bridge 快照与显式预算", () => {
  assert.equal(PlanningRequestSchema.parse(planningRequest()).target.targetRate.unit, "item/s");
  assert.deepEqual(PlanningRequestSchema.parse(planningRequest()).budget.routeQueries, bounded(256));
  const zeroBudget = PlanningRequestSchema.parse(planningRequest({
    budget: { ...budgetVector(), candidateChecks: bounded(0) },
    materialBudgets: [{ materialId: "item:copper", limit: bounded(0) }],
  }));
  assert.equal(zeroBudget.budget.candidateChecks.value, 0);
  assert.equal(zeroBudget.materialBudgets[0].limit.value, 0);
  assert.equal(SnapshotRefSchema.parse(snapshotRef()).source.kind, "fixture");
  assert.equal(SnapshotRefSchema.parse(snapshotRef({
    source: { kind: "bridge", bridgeInstanceId: "bridge-local-01", worldSessionId: "world-session-01" },
  })).source.kind, "bridge");
  assert.equal(SnapshotRefSchema.parse(snapshotRef({
    status: "STALE",
    reasonCodes: ["SNAPSHOT_EXPIRED"],
  })).status, "STALE");
  assert.deepEqual(BudgetLimitSchema.parse({ kind: "unbounded" }), { kind: "unbounded" });
});

test("合法且达标的物理评价可以独立关联 unscored/null 排序", () => {
  const evaluation = EvaluationResultSchema.parse(evaluationResult());
  const ranking = RankingResultSchema.parse(rankingResult({ evaluationId: evaluation.evaluationId }));
  assert.equal(evaluation.feasibility.status, "valid");
  assert.equal(evaluation.target.status, "met");
  assert.equal(evaluation.target.targetAchievementRatio.value, 1.4);
  assert.equal(ranking.evaluationId, evaluation.evaluationId);
  assert.equal(ranking.status, "unscored");
  assert.equal(ranking.score, null);
});

test("未知指标与结构化联合瓶颈保留原因，意图需求负载率允许超过 1", () => {
  const input = evaluationResult();
  input.space.coverageRatio = unknownRatio();
  input.unknownReasons = [{ code: "SCAN_TRUNCATED", fieldPath: "space.coverageRatio", evidenceRefs: ["scan-01"] }];
  const evaluation = EvaluationResultSchema.parse(input);
  assert.equal(evaluation.space.coverageRatio.value, null);
  assert.deepEqual(evaluation.space.coverageRatio.reasonCodes, ["SCAN_TRUNCATED"]);
  assert.equal(evaluation.transport.capacityResources[0].demandLoadRatio.value, 1.5);
  assert.equal(evaluation.bottlenecks[0].reasonCode, "JOINT_CAPACITY_LIMIT");
  assert.equal(evaluation.counterfactuals.spec, "transport_capacity_relax_v1");
  assert.equal(evaluation.transport.capacityResources[0].reusedExistingSegment, true);
  assert.equal(evaluation.transport.capacityResources[0].touchesProtectedExistingCapacity, true);
});

test("BenchmarkRun 只将 valid && met 任务计入全任务达标率分子", () => {
  const benchmark = BenchmarkRunSchema.parse(benchmarkRun());
  assert.equal(benchmark.summary.totalTaskCount, 4);
  assert.equal(benchmark.summary.physicalMetCount, 1);
  assert.equal(benchmark.summary.physicalMetRate.value, 0.25);
  assert.equal(benchmark.summary.unscoredValidCount, 1);
  assert.equal(benchmark.summary.allTaskElapsedMs, 100);
  assert.equal(benchmark.summary.successfulTaskElapsedMs, 10);
});

test("JSON 往返保留合同数据，且合同不接收凭据、路径或世界写入口", () => {
  const values = [
    [PlanningRequestSchema, planningRequest()],
    [SnapshotRefSchema, snapshotRef()],
    [EvaluationResultSchema, evaluationResult()],
    [RankingResultSchema, rankingResult()],
    [BenchmarkRunSchema, benchmarkRun()],
    [PlanRunStatusSchema, {
      schemaVersion: 1,
      runId: "run-01",
      requestId: "request-01",
      snapshotRef: snapshotRef(),
      status: "FEASIBLE",
      physicalFeasibility: "valid",
      targetStatus: "met",
      rankingStatus: "unscored",
      reasonCodes: ["NO_CAPACITY_PROFILE"],
    }],
  ];
  for (const [schema, value] of values) {
    const parsed = schema.parse(value);
    assert.deepEqual(schema.parse(JSON.parse(JSON.stringify(parsed))), parsed);
    const serialized = JSON.stringify(parsed);
    assert.equal(/bridgeCredentials|runtimePath|worldWrite|sessionObject/i.test(serialized), false);
  }

  class LiveFixtureReference {
    kind = "fixture";
    fixtureId = "serpulo-small-vein";
    fixtureVersion = "1";
  }
  const liveObjectRequest = planningRequest();
  liveObjectRequest.snapshotRef.source = new LiveFixtureReference();
  assert.equal(PlanningRequestSchema.safeParse(liveObjectRequest).success, false);
  assert.equal(SnapshotRefSchema.safeParse({ ...snapshotRef(), runtimePath: "private-path-marker" }).success, false);
});

test("拒绝错误版本、缺目标/零目标、负数和非有限速率以及液体矿种", () => {
  assert.equal(PlanningRequestSchema.safeParse(planningRequest({ schemaVersion: 2 })).success, false);
  const missingTarget = planningRequest();
  delete missingTarget.target;
  assert.equal(PlanningRequestSchema.safeParse(missingTarget).success, false);
  const zeroTarget = planningRequest();
  zeroTarget.target.targetRate.value = 0;
  assert.equal(PlanningRequestSchema.safeParse(zeroTarget).success, false);
  const negativeRate = evaluationResult();
  negativeRate.production.Qout = knownRate(-1);
  assert.equal(EvaluationResultSchema.safeParse(negativeRate).success, false);
  const infiniteRate = evaluationResult();
  infiniteRate.production.Qin = knownRate(Infinity);
  assert.equal(EvaluationResultSchema.safeParse(infiniteRate).success, false);
  const liquidTarget = planningRequest();
  liquidTarget.target.oreResourceId = "liquid:water";
  assert.equal(PlanningRequestSchema.safeParse(liquidTarget).success, false);
});

test("拒绝将 unknown 编成零、超过 1 的占地利用率和错误物理达标计数", () => {
  const unknownAsZero = evaluationResult();
  unknownAsZero.space.coverageRatio = {
    state: "unknown",
    value: 0,
    unit: "ratio",
    reasonCodes: ["SCAN_TRUNCATED"],
  };
  assert.equal(EvaluationResultSchema.safeParse(unknownAsZero).success, false);
  const excessiveUtilization = evaluationResult();
  excessiveUtilization.space.utilizationRatio = knownRatio(1.01);
  assert.equal(EvaluationResultSchema.safeParse(excessiveUtilization).success, false);

  const invalidAndUnknownCounted = benchmarkRun();
  invalidAndUnknownCounted.summary.physicalMetCount = 3;
  invalidAndUnknownCounted.summary.physicalMetRate = knownRatio(0.75);
  assert.equal(BenchmarkRunSchema.safeParse(invalidAndUnknownCounted).success, false);
});

test("快照状态、运行终态、物理可行性、目标与排序状态各自保留", () => {
  const staleSnapshot = snapshotRef({ status: "STALE", reasonCodes: ["MAP_FACT_CHANGED"] });
  const stale = SnapshotRefSchema.parse(staleSnapshot);
  const timedOutRun = PlanRunStatusSchema.parse({
    schemaVersion: 1,
    runId: "run-timeout-01",
    requestId: "request-01",
    snapshotRef: stale,
    status: "TIMEOUT",
    physicalFeasibility: "valid",
    targetStatus: "met",
    rankingStatus: "unscored",
    reasonCodes: ["WALL_TIME"],
  });
  assert.equal(timedOutRun.snapshotRef.status, "STALE");
  assert.equal(timedOutRun.status, "TIMEOUT");
  assert.equal(timedOutRun.physicalFeasibility, "valid");
  assert.equal(timedOutRun.targetStatus, "met");
  assert.equal(timedOutRun.rankingStatus, "unscored");
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  EvaluationResultSchema,
  RankingResultSchema,
} from "../dist/planning/contracts.js";
import {
  compareMiningRankedCandidates,
  evaluateMiningCandidate,
  rankMiningEvaluation,
} from "../dist/planning/miningEvaluator.js";

const known = (value) => ({ state: "known", value });
const unknown = (reasonCode = "CAPACITY_UNKNOWN") => ({ state: "unknown", reasonCode });
const p = (x, y = 0) => ({ x, y });

function blockFacts(overrides = {}) {
  return {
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
    },
    bridge: {
      role: "bridge",
      ports: [{ id: "in", role: "input" }, { id: "out", role: "output" }],
      acceptsItems: true,
      itemFilter: {},
      footprintOffsets: [p(0)],
      constructionCost: { "item:copper": 2 },
      bridgeRange: 3,
    },
    core: {
      role: "core",
      ports: ["in", "in2", "receive"].map((id) => ({ id, role: "input" })),
      acceptsItems: true,
      itemFilter: {},
      footprintOffsets: [p(0)],
      constructionCost: {},
    },
    ...overrides,
  };
}

function snapshot({ drills = [{ id: "d1", supply: 7 }], capacities = [], overrides = {} } = {}) {
  return {
    snapshotRef: {
      schemaVersion: 1,
      snapshotId: "snap-mining-01",
      source: { kind: "fixture", fixtureId: "mining-eval", fixtureVersion: "1" },
      status: "CURRENT",
      sampledTick: 10,
      rulesFingerprint: "rules-01",
      mapFingerprint: "map-01",
      contentDataDigest: "content-01",
      gameVersion: "v8-160.9",
      reasonCodes: [],
    },
    operatingCondition: {
      id: "dry-steady-v1",
      miningMode: "dry",
      waterBoost: false,
      timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills",
      externalOccupancyMode: "conservative_reserved_E",
      continuousCoreAcceptance: true,
    },
    targetOreResourceId: "item:copper-ore",
    targetRate: known(4),
    targetCoreFacilityId: "core",
    oreTiles: 12,
    blockFacts: blockFacts(),
    drills: drills.map(({ id, supply }) => ({ facilityId: id, supplyRate: known(supply), coveredOreTiles: [p(Number(id.slice(1)))] })),
    capacities,
    existingOccupiedTiles: [p(10)],
    materialBudgets: [{ materialId: "item:copper", limit: { kind: "bounded", value: 100 } }],
    maxAdditionalFootprintTiles: { kind: "bounded", value: 40 },
    rankingProfileVersion: "2",
    gameVersion: "v8-160.9",
    contentDataDigest: "content-01",
    ...overrides,
  };
}

function cap(position, k, e = 0, reusedExistingSegment = false) {
  return {
    key: { kind: "belt_tile", position },
    nominalCapacityRate: typeof k === "number" ? known(k) : k,
    externalReservedRate: typeof e === "number" ? known(e) : e,
    reusedExistingSegment,
    evidenceRefs: ["fixture-capacity"],
  };
}

function oneRoute({ id = "candidate-01", supply = 7, capacity = cap(p(1), 10), reused = false, beltFilter, bridge = false } = {}) {
  const sn = snapshot({ drills: [{ id: "d1", supply }], capacities: bridge ? [capacity] : [capacity] });
  if (beltFilter !== undefined) sn.blockFacts.belt.itemFilter = beltFilter;
  if (bridge) {
    sn.blockFacts = blockFacts();
    sn.bridgeLinks = [];
  }
  const transportBlock = bridge ? "bridge" : "belt";
  return {
    snapshot: sn,
    candidate: {
      candidateId: id,
      algorithmId: bridge ? "bridge_lattice" : "independent_astar",
      placements: [
        { facilityId: "d1", blockId: "drill", position: p(0), rotation: 0, reusedExisting: false },
        { facilityId: "b1", blockId: transportBlock, position: p(1), rotation: 0, reusedExisting: reused, ...(bridge ? { linkTargetFacilityId: "b2" } : {}) },
        ...(bridge ? [{ facilityId: "b2", blockId: "bridge", position: p(3), rotation: 0, reusedExisting: false }] : []),
        { facilityId: "core", blockId: "core", position: p(bridge ? 4 : 2), rotation: 0, reusedExisting: true },
      ],
      edges: [
        { edgeId: "e-d1-b1", fromFacilityId: "d1", fromPortId: "out", toFacilityId: "b1", toPortId: "in" },
        ...(bridge
          ? [
            { edgeId: "e-b1-b2", fromFacilityId: "b1", fromPortId: "out", toFacilityId: "b2", toPortId: "in" },
            { edgeId: "e-b2-core", fromFacilityId: "b2", fromPortId: "out", toFacilityId: "core", toPortId: "in" },
          ]
          : [{ edgeId: "e-b1-core", fromFacilityId: "b1", fromPortId: "out", toFacilityId: "core", toPortId: "in" }]),
      ],
      outlets: [{ drillFacilityId: "d1", outletPortId: "out", outletEdgeId: "e-d1-b1" }],
      destination: { coreFacilityId: "core", coreReceivePortId: "in" },
      evidenceRefs: ["fixture-candidate"],
    },
  };
}

function rankOptions(overrides = {}) {
  return {
    profileVersion: "2",
    targetRate: 4,
    materialBudgets: [{ materialId: "item:copper", limit: { kind: "bounded", value: 10 } }],
    maxAdditionalFootprintTiles: { kind: "bounded", value: 10 },
    ...overrides,
  };
}

test("独立两路各 4 经各自 5 带得到 8，共用 5 带得到 5", () => {
  const drills = [{ id: "d1", supply: 4 }, { id: "d2", supply: 4 }];
  const independentSnapshot = snapshot({ drills, capacities: [cap(p(1), 5), cap(p(2), 5), cap(p(1, 2), 5), cap(p(2, 2), 5)] });
  const independentCandidate = {
    candidateId: "independent",
    algorithmId: "independent_astar",
    placements: [
      { facilityId: "d1", blockId: "drill", position: p(0), rotation: 0, reusedExisting: false },
      { facilityId: "b1", blockId: "belt", position: p(1), rotation: 0, reusedExisting: false },
      { facilityId: "b1a", blockId: "belt", position: p(2), rotation: 0, reusedExisting: false },
      { facilityId: "d2", blockId: "drill", position: p(0, 2), rotation: 0, reusedExisting: false },
      { facilityId: "b2", blockId: "belt", position: p(1, 2), rotation: 0, reusedExisting: false },
      { facilityId: "b2a", blockId: "belt", position: p(2, 2), rotation: 0, reusedExisting: false },
      { facilityId: "core", blockId: "core", position: p(2, 1), rotation: 0, reusedExisting: true },
    ],
    edges: [
      { edgeId: "d1-b1", fromFacilityId: "d1", fromPortId: "out", toFacilityId: "b1", toPortId: "in" },
      { edgeId: "b1-b1a", fromFacilityId: "b1", fromPortId: "out", toFacilityId: "b1a", toPortId: "in" },
      { edgeId: "b1a-core", fromFacilityId: "b1a", fromPortId: "out", toFacilityId: "core", toPortId: "in" },
      { edgeId: "d2-b2", fromFacilityId: "d2", fromPortId: "out", toFacilityId: "b2", toPortId: "in" },
      { edgeId: "b2-b2a", fromFacilityId: "b2", fromPortId: "out", toFacilityId: "b2a", toPortId: "in" },
      { edgeId: "b2a-core", fromFacilityId: "b2a", fromPortId: "out", toFacilityId: "core", toPortId: "in2" },
    ],
    outlets: [{ drillFacilityId: "d1", outletPortId: "out", outletEdgeId: "d1-b1" }, { drillFacilityId: "d2", outletPortId: "out", outletEdgeId: "d2-b2" }],
    destination: { coreFacilityId: "core", coreReceivePortId: "in" },
  };
  const independent = evaluateMiningCandidate(independentSnapshot, independentCandidate);
  assert.equal(independent.production.Qin.value, 8);

  const sharedCoreSnapshot = JSON.parse(JSON.stringify(independentSnapshot));
  sharedCoreSnapshot.capacities.push({
    key: { kind: "core_receive", coreFacilityId: "core", receivePortId: "in" },
    nominalCapacityRate: known(5),
    externalReservedRate: known(0),
    reusedExistingSegment: false,
    evidenceRefs: ["fixture-core-gate"],
  });
  const sharedCoreCandidate = JSON.parse(JSON.stringify(independentCandidate));
  sharedCoreCandidate.edges.find((edge) => edge.edgeId === "b2a-core").toPortId = "in";
  const sharedCore = evaluateMiningCandidate(sharedCoreSnapshot, sharedCoreCandidate);
  assert.equal(sharedCore.production.Qin.value, 5);
  assert.equal(sharedCore.transport.capacityResources.find((resource) => resource.key.kind === "core_receive").assignedRate.value, 5);

  const sharedSnapshot = snapshot({ drills, capacities: [cap(p(1), 10), cap(p(1, 2), 10), cap(p(1, 1), 5)] });
  const sharedCandidate = {
    candidateId: "shared",
    algorithmId: "shared_trunk_dijkstra",
    placements: [
      { facilityId: "d1", blockId: "drill", position: p(0), rotation: 0, reusedExisting: false },
      { facilityId: "d2", blockId: "drill", position: p(0, 2), rotation: 0, reusedExisting: false },
      { facilityId: "b1", blockId: "belt", position: p(1, 1), rotation: 0, reusedExisting: false },
      { facilityId: "leaf1", blockId: "belt", position: p(1), rotation: 0, reusedExisting: false },
      { facilityId: "leaf2", blockId: "belt", position: p(1, 2), rotation: 0, reusedExisting: false },
      { facilityId: "core", blockId: "core", position: p(2, 1), rotation: 0, reusedExisting: true },
    ],
    edges: [
      { edgeId: "d1-leaf1", fromFacilityId: "d1", fromPortId: "out", toFacilityId: "leaf1", toPortId: "in" },
      { edgeId: "d2-leaf2", fromFacilityId: "d2", fromPortId: "out", toFacilityId: "leaf2", toPortId: "in" },
      { edgeId: "leaf1-trunk", fromFacilityId: "leaf1", fromPortId: "out", toFacilityId: "b1", toPortId: "in" },
      { edgeId: "leaf2-trunk", fromFacilityId: "leaf2", fromPortId: "out", toFacilityId: "b1", toPortId: "in" },
      { edgeId: "b1-core", fromFacilityId: "b1", fromPortId: "out", toFacilityId: "core", toPortId: "in" },
    ],
    outlets: [{ drillFacilityId: "d1", outletPortId: "out", outletEdgeId: "d1-leaf1" }, { drillFacilityId: "d2", outletPortId: "out", outletEdgeId: "d2-leaf2" }],
    destination: { coreFacilityId: "core", coreReceivePortId: "in" },
  };
  const shared = evaluateMiningCandidate(sharedSnapshot, sharedCandidate);
  assert.equal(shared.production.Qin.value, 5);
});

test("供给 6/4 经两条 5 带进入共用 5 门，回分为 25/9 与 20/9", () => {
  const sn = snapshot({ drills: [{ id: "d1", supply: 6 }, { id: "d2", supply: 4 }], capacities: [cap(p(1), 5), cap(p(1, 2), 5), cap(p(1, 1), 5)] });
  const candidate = {
    candidateId: "share-ratio",
    algorithmId: "shared_trunk_dijkstra",
    placements: [
      { facilityId: "d1", blockId: "drill", position: p(0), rotation: 0, reusedExisting: false },
      { facilityId: "d2", blockId: "drill", position: p(0, 2), rotation: 0, reusedExisting: false },
      { facilityId: "b1", blockId: "belt", position: p(1), rotation: 0, reusedExisting: false },
      { facilityId: "b2", blockId: "belt", position: p(1, 2), rotation: 0, reusedExisting: false },
      { facilityId: "trunk", blockId: "belt", position: p(1, 1), rotation: 0, reusedExisting: false },
      { facilityId: "core", blockId: "core", position: p(2, 1), rotation: 0, reusedExisting: true },
    ],
    edges: [
      { edgeId: "d1-b1", fromFacilityId: "d1", fromPortId: "out", toFacilityId: "b1", toPortId: "in" },
      { edgeId: "d2-b2", fromFacilityId: "d2", fromPortId: "out", toFacilityId: "b2", toPortId: "in" },
      { edgeId: "b1-trunk", fromFacilityId: "b1", fromPortId: "out", toFacilityId: "trunk", toPortId: "in" },
      { edgeId: "b2-trunk", fromFacilityId: "b2", fromPortId: "out", toFacilityId: "trunk", toPortId: "in" },
      { edgeId: "trunk-core", fromFacilityId: "trunk", fromPortId: "out", toFacilityId: "core", toPortId: "in" },
    ],
    outlets: [{ drillFacilityId: "d1", outletPortId: "out", outletEdgeId: "d1-b1" }, { drillFacilityId: "d2", outletPortId: "out", outletEdgeId: "d2-b2" }],
    destination: { coreFacilityId: "core", coreReceivePortId: "in" },
  };
  const result = evaluateMiningCandidate(sn, candidate);
  assert.equal(result.production.Qin.value, 5);
  const assignedAt = (position) => result.transport.capacityResources.find((resource) => resource.key.kind === "belt_tile" && resource.key.position.x === position.x && resource.key.position.y === position.y)?.assignedRate.value;
  assert.ok(Math.abs(assignedAt(p(1)) - 25 / 9) < 1e-12);
  assert.ok(Math.abs(assignedAt(p(1, 2)) - 20 / 9) < 1e-12);
});

test("交叉器按旋转后的实际出货轴使用独立 crossing_axis 容量", () => {
  const item = oneRoute();
  item.snapshot.blockFacts.crossing = {
    role: "crossing",
    ports: [
      { id: "in-west", role: "input", dx: -1, dy: 0 },
      { id: "out-east", role: "output", dx: 1, dy: 0 },
    ],
    acceptsItems: true,
    itemFilter: {},
    footprintOffsets: [p(0)],
    constructionCost: {},
  };
  item.candidate.placements.find((placement) => placement.facilityId === "b1").blockId = "crossing";
  item.candidate.edges[0].toPortId = "in-west";
  item.candidate.edges[1].fromPortId = "out-east";
  item.snapshot.capacities = [{
    key: { kind: "crossing_axis", position: p(1), axis: "horizontal" },
    nominalCapacityRate: known(5),
    externalReservedRate: known(0),
    reusedExistingSegment: false,
    evidenceRefs: [],
  }];
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(result.production.Qin.value, 5);
  assert.equal(result.transport.capacityResources[0].key.kind, "crossing_axis");
  assert.equal(result.transport.capacityResources[0].key.axis, "horizontal");
});

test("复用旧带 K=10、E=6、供给 7 得 Qin=4、B=3，并标记受保护容量", () => {
  const item = oneRoute({ capacity: cap(p(1), 10, 6, true), reused: true });
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(result.production.Qin.value, 4);
  assert.equal(result.counterfactuals.maxRecoverableCoreInputRate.value, 3);
  const oldBelt = result.transport.capacityResources.find((resource) => resource.key.kind === "belt_tile");
  assert.equal(oldBelt.touchesProtectedExistingCapacity, true);
});

test("下游旧带 E 未知时 Qin、target 与 B 均保留未知", () => {
  const item = oneRoute({ capacity: cap(p(1), 10, 0) });
  item.candidate.placements.splice(2, 0, { facilityId: "b2", blockId: "belt", position: p(2), rotation: 0, reusedExisting: true });
  item.candidate.edges[1].toFacilityId = "b2";
  item.candidate.edges[1].toPortId = "in";
  item.candidate.edges.push({ edgeId: "e-b2-core", fromFacilityId: "b2", fromPortId: "out", toFacilityId: "core", toPortId: "in" });
  item.snapshot.capacities.push(cap(p(2), 10, unknown("EXTERNAL_CAPACITY_UNKNOWN"), true));
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(result.production.Qin.state, "unknown");
  assert.equal(result.target.status, "unknown");
  assert.equal(result.counterfactuals.maxRecoverableCoreInputRate.state, "unknown");
});

test("桥容量未知保持 Qin=null、target unknown、unscored 与 score=null", () => {
  const item = oneRoute({ bridge: true, capacity: {
    key: { kind: "bridge_pair", source: p(1), destination: p(3) },
    nominalCapacityRate: unknown("NO_CAPACITY_PROFILE"),
    externalReservedRate: known(0),
    reusedExistingSegment: false,
    evidenceRefs: [],
  } });
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(result.production.Qin.state, "unknown");
  assert.equal(result.target.status, "unknown");
  const ranking = rankMiningEvaluation(result, rankOptions());
  assert.equal(ranking.status, "unscored");
  assert.equal(ranking.score, null);
});

test("全 false itemFilter 视为无白名单；反向带端口拒绝", () => {
  const item = oneRoute({ beltFilter: { "item:copper-ore": false, "item:lead-ore": false } });
  const valid = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(valid.feasibility.status, "valid");
  item.candidate.edges[1].fromPortId = "in";
  const reversed = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(reversed.feasibility.status, "invalid");
  assert.ok(reversed.feasibility.reasonCodes.includes("BELT_DIRECTION_MISMATCH"));
});

test("评价器独立核验实际端口朝向与相邻足迹", () => {
  const item = oneRoute();
  item.snapshot.blockFacts.drill.ports = [{ id: "out", role: "output", dx: 1, dy: 0 }];
  item.snapshot.blockFacts.belt.ports = [
    { id: "in-west", role: "input", dx: -1, dy: 0 },
    { id: "out-east", role: "output", dx: 1, dy: 0 },
  ];
  item.snapshot.blockFacts.core.ports = [{ id: "in-west", role: "input", dx: -1, dy: 0 }];
  item.candidate.edges[0].toPortId = "in-west";
  item.candidate.edges[1].fromPortId = "out-east";
  item.candidate.edges[1].toPortId = "in-west";
  item.candidate.destination.coreReceivePortId = "in-west";
  assert.equal(evaluateMiningCandidate(item.snapshot, item.candidate).feasibility.status, "valid");

  item.candidate.placements.find((placement) => placement.facilityId === "b1").rotation = 2;
  const reversed = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(reversed.feasibility.status, "invalid");
  assert.ok(reversed.feasibility.reasonCodes.includes("BELT_DIRECTION_MISMATCH"));

  const disconnected = oneRoute();
  disconnected.candidate.placements.find((placement) => placement.facilityId === "core").position = p(4);
  const falseConnection = evaluateMiningCandidate(disconnected.snapshot, disconnected.candidate);
  assert.equal(falseConnection.feasibility.status, "invalid");
  assert.ok(falseConnection.feasibility.reasonCodes.includes("NO_ROUTE_TO_CORE"));
});

test("相向成环的出料声明作为不支持拓扑拒绝", () => {
  const item = oneRoute();
  item.candidate.placements.push({ facilityId: "b2", blockId: "belt", position: p(2), rotation: 0, reusedExisting: false });
  item.candidate.placements.find((placement) => placement.facilityId === "core").position = p(3);
  item.candidate.edges = [
    { edgeId: "e-d1-b1", fromFacilityId: "d1", fromPortId: "out", toFacilityId: "b1", toPortId: "in" },
    { edgeId: "e-b1-b2", fromFacilityId: "b1", fromPortId: "out", toFacilityId: "b2", toPortId: "in" },
    { edgeId: "e-b2-b1", fromFacilityId: "b2", fromPortId: "out", toFacilityId: "b1", toPortId: "in" },
  ];
  item.candidate.outlets[0].outletEdgeId = "e-d1-b1";
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(result.feasibility.status, "invalid");
  assert.ok(result.feasibility.reasonCodes.includes("UNSUPPORTED_FLOW_TOPOLOGY"));
});

test("未连桥 link=-1 被视为 null 并拒绝候选", () => {
  const item = oneRoute({ bridge: true, capacity: {
    key: { kind: "bridge_pair", source: p(1), destination: p(3) },
    nominalCapacityRate: known(10),
    externalReservedRate: known(0),
    reusedExistingSegment: true,
    evidenceRefs: [],
  } });
  item.candidate.placements.find((placement) => placement.facilityId === "b1").reusedExisting = true;
  item.snapshot.bridgeLinks.push({ sourceFacilityId: "b1", configuredLink: -1, destinationFacilityId: null, directionVerified: true });
  item.snapshot.bridgeLinks[0].configuredLink = -1;
  item.snapshot.bridgeLinks[0].destinationFacilityId = null;
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(result.feasibility.status, "invalid");
  assert.ok(result.feasibility.reasonCodes.includes("BELT_DIRECTION_MISMATCH") || result.feasibility.reasonCodes.includes("NO_ROUTE_TO_CORE"));
});

test("T=4 且 Qin=4-1e-10 按 1e-9 精度判达标并计算 J", () => {
  const item = oneRoute({ supply: 4 - 1e-10, capacity: cap(p(1), 10) });
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.equal(result.target.status, "met");
  const ranking = rankMiningEvaluation(result, rankOptions());
  assert.equal(ranking.status, "scored");
  assert.ok(Math.abs(ranking.score - 0.018) < 1e-12);
});

test("结果可 JSON 往返且再经严格 Schema 校验", () => {
  const item = oneRoute({ capacity: cap(p(1), 10) });
  const result = evaluateMiningCandidate(item.snapshot, item.candidate);
  assert.deepEqual(EvaluationResultSchema.parse(JSON.parse(JSON.stringify(result))), result);
  const ranking = rankMiningEvaluation(result, rankOptions());
  assert.deepEqual(RankingResultSchema.parse(JSON.parse(JSON.stringify(ranking))), ranking);
});

test("评分同分按 c、a、Qin 精度后以 candidateId 决胜", () => {
  const itemA = oneRoute({ id: "a", supply: 4, capacity: cap(p(1), 10) });
  const itemB = oneRoute({ id: "b", supply: 4 - 5e-10, capacity: cap(p(1), 10) });
  const evaluationA = evaluateMiningCandidate(itemA.snapshot, itemA.candidate);
  const evaluationB = evaluateMiningCandidate(itemB.snapshot, itemB.candidate);
  const rankingA = rankMiningEvaluation(evaluationA, rankOptions());
  const rankingB = rankMiningEvaluation(evaluationB, rankOptions());
  assert.equal(compareMiningRankedCandidates({ evaluation: evaluationA, ranking: rankingA }, { evaluation: evaluationB, ranking: rankingB }), -1);
});

test("显式无限预算不当作缺失评分输入；没有正预算且存在材料需求时不评分", () => {
  const item = oneRoute({ capacity: cap(p(1), 10) });
  item.snapshot.blockFacts.belt.constructionCost["item:lead"] = 2;
  const evaluation = evaluateMiningCandidate(item.snapshot, item.candidate);
  const mixed = rankMiningEvaluation(evaluation, rankOptions({ materialBudgets: [
    { materialId: "item:copper", limit: { kind: "bounded", value: 10 } },
    { materialId: "item:lead", limit: { kind: "unbounded" } },
  ] }));
  assert.equal(mixed.status, "scored");
  assert.ok(Math.abs(mixed.components.materialCostComponent - 0.1) < 1e-12);

  const noReference = rankMiningEvaluation(evaluation, rankOptions({ materialBudgets: [
    { materialId: "item:copper", limit: { kind: "unbounded" } },
    { materialId: "item:lead", limit: { kind: "unbounded" } },
  ] }));
  assert.equal(noReference.status, "unscored");
  assert.equal(noReference.score, null);
});

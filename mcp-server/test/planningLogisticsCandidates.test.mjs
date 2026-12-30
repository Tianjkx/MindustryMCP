import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMiningCandidate } from "../dist/planning/miningEvaluator.js";
import {
  generateBridgeLattice,
  generateIndependentAstar,
  generateLogisticsCandidates,
  generatePartitionedOutlets,
  generateSharedTrunkDijkstra,
  minRemainingCapacity,
  provenDeliveryUpperBound,
  tryRouteIncrement,
} from "../dist/planning/logisticsCandidates.js";

const known = (value) => ({ state: "known", value });
const unknown = (reasonCode = "CAPACITY_UNKNOWN") => ({ state: "unknown", reasonCode });
const p = (x, y = 0) => ({ x, y });

function makeInput({
  drills = [{ id: "d1", x: 0, y: 0, supply: 4 }],
  core = p(4, 0),
  coreReceives = [{ portId: "in", approachDirections: ["east"] }],
  blockedTiles = [],
  edgeOutlets,
  capacities = [],
  bridges = [],
  bounds = { minX: 0, maxX: 6, minY: 0, maxY: 4 },
} = {}) {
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
      itemFilter: { "item:copper-ore": false, "item:lead-ore": false },
      footprintOffsets: [p(0)],
      constructionCost: { "item:copper": 1 },
      nominalCapacityRate: known(5),
      externalReservedRate: known(0),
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
      ports: ["in", "in-top", "in-bottom"].map((id) => ({ id, role: "input" })),
      acceptsItems: true,
      itemFilter: {},
      footprintOffsets: [p(0)],
      constructionCost: {},
    },
  };
  const coreFacilityId = "core";
  const miningSnapshot = {
    snapshotRef: {
      schemaVersion: 1,
      snapshotId: "snap-logistics-01",
      source: { kind: "fixture", fixtureId: "logistics-candidates", fixtureVersion: "1" },
      status: "CURRENT",
      sampledTick: 20,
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
    targetCoreFacilityId: coreFacilityId,
    oreTiles: 20,
    blockFacts,
    drills: drills.map((drill) => ({ facilityId: drill.id, supplyRate: known(drill.supply), coveredOreTiles: [p(drill.x, drill.y)] })),
    capacities,
    existingOccupiedTiles: [],
    materialBudgets: [{ materialId: "item:copper", limit: { kind: "bounded", value: 100 } }],
    maxAdditionalFootprintTiles: { kind: "bounded", value: 100 },
    rankingProfileVersion: "2",
    gameVersion: "v8-160.9",
    contentDataDigest: "content-01",
  };
  const logisticsSnapshot = {
    miningSnapshot,
    bounds,
    blockedTiles,
    drillPositions: drills.map((drill) => ({
      facilityId: drill.id,
      blockId: "drill",
      position: p(drill.x, drill.y),
      outletPorts: [{ portId: "out", direction: drill.outletDirection ?? "east" }],
    })),
    coreReceives: coreReceives.map((receive) => ({ facilityId: coreFacilityId, blockId: "core", position: core, portId: receive.portId, approachDirections: receive.approachDirections })),
    transportBlockIds: ["belt"],
    ...(edgeOutlets === undefined ? {} : { edgeOutlets }),
    bridgePairs: bridges,
  };
  return logisticsSnapshot;
}

function budget(overrides = {}) {
  return {
    graphNodeExpansions: 10000,
    beamStatesExpanded: 1000,
    routeQueries: 1000,
    candidateChecks: 100,
    preflightCalls: 100,
    candidateCount: 32,
    memoryBytes: 4_000_000,
    wallTimeMs: 10000,
    ...overrides,
  };
}

function corridorInput(firstCapacity) {
  const allowed = new Set(["0,0", "1,0", "2,0", "3,0", "0,2", "1,2", "2,2", "3,2", "3,1", "4,1"]);
  const blockedTiles = [];
  for (let x = 0; x <= 4; x += 1) for (let y = 0; y <= 2; y += 1) if (!allowed.has(`${x},${y}`)) blockedTiles.push(p(x, y));
  const input = makeInput({
    drills: [{ id: "d1", x: 0, y: 0, supply: 5 }, { id: "d2", x: 0, y: 2, supply: 4 }],
    core: p(4, 1),
    coreReceives: [{ portId: "in", approachDirections: ["east"] }],
    blockedTiles,
    bounds: { minX: 0, maxX: 4, minY: 0, maxY: 2 },
  });
  input.miningSnapshot.capacities.push({
    key: { kind: "belt_tile", position: p(3, 1) },
    nominalCapacityRate: firstCapacity.nominal,
    externalReservedRate: firstCapacity.reserved,
    reusedExistingSegment: firstCapacity.reused ?? false,
    evidenceRefs: ["suffix-fixture"],
  });
  return input;
}

test("shared_trunk_dijkstra uses a reverse multi-source directed route and exports a complete layout", () => {
  const input = makeInput({ drills: [{ id: "d1", x: 0, y: 0, supply: 4 }], core: p(4, 0) });
  const result = generateSharedTrunkDijkstra(input, budget());
  assert.equal(result.status, "COMPLETED");
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].candidate.algorithmId, "shared_trunk_dijkstra");
  assert.equal(result.candidates[0].evaluation.feasibility.status, "valid");
  assert.equal(result.candidates[0].evaluation.production.Qin.value, 4);
});

test("shared_trunk_dijkstra rejects an unknown full suffix instead of skipping it", () => {
  const input = corridorInput({ nominal: known(10), reserved: unknown("EXTERNAL_CAPACITY_UNKNOWN"), reused: true });
  const result = generateSharedTrunkDijkstra(input, budget());
  assert.equal(result.candidates.length, 0);
  assert.equal(result.strategyOutcomes[0].status, "NO_COMPLETE_CANDIDATE");
});

test("shared_trunk_dijkstra rejects a saturated shared suffix", () => {
  const input = corridorInput({ nominal: known(5), reserved: known(0), reused: true });
  const result = generateSharedTrunkDijkstra(input, budget());
  assert.equal(result.candidates.length, 0);
});

test("shared_trunk_dijkstra accepts a positive suffix and re-evaluates the common trunk", () => {
  const input = corridorInput({ nominal: known(10), reserved: known(0), reused: true });
  const result = generateSharedTrunkDijkstra(input, budget());
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].evaluation.production.Qin.value, 9);
});

test("partitioned_outlets keeps two leaves on independent 5-capacity exits for Qin=8", () => {
  const input = makeInput({
    drills: [{ id: "d1", x: 0, y: 0, supply: 4 }, { id: "d2", x: 0, y: 2, supply: 4 }],
    core: p(4, 1),
    coreReceives: [
      { portId: "in-top", approachDirections: ["south"] },
      { portId: "in-bottom", approachDirections: ["north"] },
    ],
    edgeOutlets: [
      { outletId: "top", position: p(4, 0) },
      { outletId: "bottom", position: p(4, 2) },
    ],
    bounds: { minX: 0, maxX: 4, minY: 0, maxY: 2 },
  });
  const result = generatePartitionedOutlets(input, budget());
  const split = result.candidates.find((entry) => entry.evaluation?.production.Qin.state === "known" && entry.evaluation.production.Qin.value === 8);
  assert.ok(split);
  const common = result.candidates.find((entry) => entry.evaluation?.production.Qin.state === "known" && entry.evaluation.production.Qin.value === 5);
  assert.ok(common);
});

test("bridge_lattice creates no more than one valid short bridge hop and remains unscored by default", () => {
  const bridge = {
    pairId: "short-bridge-01",
    blockId: "bridge",
    source: p(1, 0),
    destination: p(4, 0),
    range: 3,
    configuredLink: "planned-destination",
    directionVerified: true,
  };
  const input = makeInput({
    drills: [{ id: "d1", x: 0, y: 0, supply: 7 }],
    core: p(6, 0),
    bridges: [bridge],
    bounds: { minX: 0, maxX: 6, minY: 0, maxY: 0 },
  });
  const result = generateBridgeLattice(input, budget());
  assert.equal(result.candidates.length, 1, JSON.stringify({ outcomes: result.strategyOutcomes, usage: result.usage }));
  const candidate = result.candidates[0];
  const bridgeEdges = candidate.candidate.edges.filter((edge) => edge.fromFacilityId.startsWith("bridge-source-"));
  assert.equal(bridgeEdges.length, 1);
  assert.equal(candidate.evaluation.production.Qin.state, "unknown");
  assert.equal(candidate.evaluation.target.status, "unknown");
  assert.equal(candidate.ranking.status, "unscored");
  assert.equal(candidate.ranking.score, null);
});

test("bridge_lattice rejects link=-1 and an out-of-range or diagonal pair", () => {
  const base = {
    pairId: "bad-bridge",
    blockId: "bridge",
    source: p(1, 0),
    destination: p(4, 0),
    range: 3,
    configuredLink: -1,
    directionVerified: true,
  };
  const input = makeInput({ drills: [{ id: "d1", x: 0, y: 0, supply: 4 }], core: p(6), bridges: [base], bounds: { minX: 0, maxX: 6, minY: 0, maxY: 2 } });
  assert.equal(generateBridgeLattice(input, budget()).candidates.length, 0);
  input.bridgePairs[0].configuredLink = "planned";
  input.bridgePairs[0].destination = p(4, 1);
  assert.equal(generateBridgeLattice(input, budget()).candidates.length, 0);
});

test("candidate layouts preserve deterministic reruns and mark component budget exhaustion", () => {
  const input = makeInput({ drills: [{ id: "d1", x: 0, y: 0, supply: 4 }], core: p(4, 0) });
  const limits = budget({ candidateChecks: 1 });
  const first = generateLogisticsCandidates(input, { strategies: ["independent_astar", "comb_layout"], budget: limits, deterministic: true });
  const second = generateLogisticsCandidates(input, { strategies: ["independent_astar", "comb_layout"], budget: limits, deterministic: true });
  assert.equal(first.status, "BUDGET_EXHAUSTED");
  assert.equal(first.reasonCodes[0], "BUDGET_EXHAUSTED");
  assert.equal(first.candidates.length, 1);
  assert.ok(first.bestCandidate);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(second)));
});

test("minRemainingCapacity propagates unknown and detects zero suffix capacity", () => {
  const zeroAssigned = { nominalCapacityRate: known(5), externalReservedRate: known(0), assignedRate: known(5) };
  assert.deepEqual(minRemainingCapacity([zeroAssigned]), known(0));
  const unknownTail = { nominalCapacityRate: known(10), externalReservedRate: unknown("EXTERNAL_CAPACITY_UNKNOWN"), assignedRate: known(0) };
  assert.deepEqual(minRemainingCapacity([zeroAssigned, unknownTail]), unknown("EXTERNAL_CAPACITY_UNKNOWN"));
});

test("route increment is pure and refuses a directed cycle", () => {
  const state = {
    edges: [{ edgeId: "a-b", fromFacilityId: "a", fromPortId: "out", toFacilityId: "b", toPortId: "in" }],
    occupiedPositions: [p(1)],
    attachedDrillFacilityIds: ["a"],
  };
  const before = JSON.stringify(state);
  const result = tryRouteIncrement(state, {
    drillFacilityId: "c",
    edges: [{ edgeId: "b-a", fromFacilityId: "b", fromPortId: "out", toFacilityId: "a", toPortId: "in" }],
    occupiedPositions: [p(2)],
    minRemainingCapacity: known(1),
  });
  assert.equal(result.accepted, false);
  assert.equal(result.reasonCode, "UNSUPPORTED_FLOW_TOPOLOGY");
  assert.equal(JSON.stringify(state), before);
});

test("proven delivery upper bound ignores no unknown fact and does not use a temporary 5-rate lane", () => {
  assert.equal(provenDeliveryUpperBound({
    currentDeliveredRate: known(5),
    remainingDrillSupplyRate: known(8),
    coreRemainingCapacityRate: known(12),
    openOutletCapacityRates: [known(5), known(5)],
    permittedRouteCapacityRates: [known(12)],
  }), 10);
  assert.equal(provenDeliveryUpperBound({
    currentDeliveredRate: known(5),
    remainingDrillSupplyRate: known(3),
    coreRemainingCapacityRate: known(12),
    openOutletCapacityRates: [known(5), unknown()],
    permittedRouteCapacityRates: [known(12)],
  }), null);
});

test("independent_astar emits a directed candidate and respects itemFilter all-false semantics", () => {
  const input = makeInput({ drills: [{ id: "d1", x: 0, y: 0, supply: 4 }], core: p(4, 0) });
  const result = generateIndependentAstar(input, budget());
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].evaluation.feasibility.status, "valid");
  assert.equal(result.candidates[0].evaluation.production.Qin.value, 4);
});

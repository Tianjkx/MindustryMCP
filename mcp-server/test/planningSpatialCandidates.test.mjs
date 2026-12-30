import assert from "node:assert/strict";
import test from "node:test";
import { generateLogisticsCandidates } from "../dist/planning/logisticsCandidates.js";
import {
  generateSpatialCandidates,
  toLogisticsSnapshotDto,
} from "../dist/planning/spatialCandidates.js";

const p = (x, y) => ({ x, y });

function makeSnapshot({
  width = 8,
  height = 6,
  originX = 10,
  originY = 20,
  ore = [],
  buildings = [],
  scanOverrides = {},
  snapshotOverrides = {},
} = {}) {
  const oreSet = new Set(ore.map(([x, y]) => `${x},${y}`));
  const buildingAt = new Map();
  for (const building of buildings) {
    const offset = -Math.floor((building.size - 1) / 2);
    for (let dy = 0; dy < building.size; dy += 1) {
      for (let dx = 0; dx < building.size; dx += 1) {
        buildingAt.set(`${building.x + offset + dx},${building.y + offset + dy}`, building);
      }
    }
  }
  const tiles = [];
  for (let y = originY; y < originY + height; y += 1) {
    for (let x = originX; x < originX + width; x += 1) {
      const building = buildingAt.get(`${x},${y}`) ?? null;
      tiles.push({
        x,
        y,
        oreName: oreSet.has(`${x},${y}`) ? "copper" : null,
        oreHardness: oreSet.has(`${x},${y}`) ? 1 : null,
        solid: false,
        staticObstacle: false,
        deepFloor: false,
        building: building === null ? null : {
          block: building.block,
          x: building.x,
          y: building.y,
          size: building.size,
          protectedExisting: building.protectedExisting ?? true,
        },
      });
    }
  }
  const bounds = { x: originX, y: originY, width, height, requested: { x: originX, y: originY, width, height }, clipped: false, maxTiles: width * height };
  const scan = {
    bounds,
    seed: ore.length > 0 ? p(...ore[0]) : null,
    oreName: ore.length > 0 ? "copper" : null,
    oreHardness: ore.length > 0 ? 1 : null,
    oreTiles: ore.map(([x, y]) => p(x, y)).sort((a, b) => a.x - b.x || a.y - b.y),
    scannedCount: ore.length,
    maxTiles: width * height,
    truncated: false,
    scanComplete: true,
    scopeBoundary: false,
    coverageRatio: null,
    status: ore.length > 0 ? "COMPLETE" : "UNKNOWN",
    reasonCodes: [],
    ...scanOverrides,
  };
  return {
    schemaVersion: 1,
    status: "CURRENT",
    snapshotRef: {
      schemaVersion: 1,
      snapshotId: "spatial-snapshot-01",
      source: { kind: "fixture", fixtureId: "spatial", fixtureVersion: "1" },
      status: "CURRENT",
      sampledTick: 7,
      rulesFingerprint: "rules-01",
      mapFingerprint: "map-01",
      contentDataDigest: "content-01",
      gameVersion: "v8-160.9",
      reasonCodes: [],
    },
    source: { bridgeInstanceId: "fixture", worldSessionId: "fixture-session" },
    sectorId: 1,
    sampledTick: 7,
    reasonCodes: [],
    bounds,
    regionScannedCount: width * height,
    regionTruncated: false,
    scan,
    rulesFingerprint: "rules-01",
    contentDataDigest: "content-01",
    mapFingerprint: "map-01",
    worldWidth: width + originX,
    worldHeight: height + originY,
    tiles,
    buildings,
    existingFlowE: { state: "unknown", value: null, unit: "item/s", reasonCode: "EXTERNAL_CAPACITY_UNKNOWN" },
    sharedCapacity: { state: "unknown", value: null, unit: "item/s", reasonCode: "UNSUPPORTED_FLOW_TOPOLOGY" },
    coreReceiveCapacity: { state: "unknown", value: null, unit: "item/s", reasonCode: "CORE_RECEIVE_UNKNOWN" },
    ...snapshotOverrides,
  };
}

function blockFact(size, overrides = {}) {
  const footprintOffsets = [];
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) footprintOffsets.push(p(x, y));
  return {
    role: "drill",
    ports: [{ id: "out", role: "output" }],
    acceptsItems: false,
    footprintOffsets,
    constructionCost: {},
    ...overrides,
  };
}

function makeMiningSnapshot({ size = 2, bridgeRange = 3, oreTiles = 1 } = {}) {
  return {
    snapshotRef: {
      schemaVersion: 1,
      snapshotId: "mining-snapshot-01",
      source: { kind: "fixture", fixtureId: "mining", fixtureVersion: "1" },
      status: "CURRENT",
      sampledTick: 7,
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
    targetOreResourceId: "item:copper",
    targetRate: { state: "known", value: 4 },
    targetCoreFacilityId: "core",
    oreTiles,
    blockFacts: {
      drill: blockFact(size),
      belt: {
        role: "belt",
        ports: [{ id: "in", role: "input" }, { id: "out", role: "output" }],
        acceptsItems: true,
        itemFilter: {},
        footprintOffsets: [p(0, 0)],
        constructionCost: {},
        nominalCapacityRate: { state: "known", value: 5 },
        externalReservedRate: { state: "known", value: 0 },
      },
      bridge: {
        role: "bridge",
        ports: [{ id: "in", role: "input" }, { id: "out", role: "output" }],
        acceptsItems: true,
        itemFilter: {},
        footprintOffsets: [p(0, 0)],
        constructionCost: {},
        bridgeRange,
      },
      core: {
        role: "core",
        ports: [{ id: "in", role: "input" }],
        acceptsItems: true,
        footprintOffsets: [p(0, 0)],
        constructionCost: {},
      },
    },
    drills: [],
    capacities: [],
    existingOccupiedTiles: [],
    materialBudgets: [{ materialId: "item:copper", limit: { kind: "bounded", value: 100 } }],
    maxAdditionalFootprintTiles: { kind: "bounded", value: 100 },
    rankingProfileVersion: "2",
    gameVersion: "v8-160.9",
    contentDataDigest: "content-01",
  };
}

function makeInput(snapshot, { size = 2, miningSnapshot = makeMiningSnapshot({ size, oreTiles: snapshot.scan.oreTiles.length }), drill = {}, options } = {}) {
  return {
    snapshot,
    miningSnapshot,
    drill: {
      blockId: "drill",
      size,
      tier: 3,
      drillTimeTicks: 60,
      hardnessDrillMultiplier: 2,
      oreDrillMultiplier: 1,
      ...drill,
    },
    ...(options === undefined ? {} : { options }),
  };
}

test("规则长条矿簇输出横纵梳状多相位，并保留单独的覆盖与供给指标", () => {
  const ore = [];
  for (let y = 21; y < 27; y += 1) for (let x = 11; x < 19; x += 1) ore.push([x, y]);
  const result = generateSpatialCandidates(makeInput(makeSnapshot({ width: 10, height: 8, ore })));
  assert.equal(result.status, "FEASIBLE");
  const combs = result.candidates.filter((candidate) => candidate.strategy === "comb_layout");
  assert.deepEqual(new Set(combs.map((candidate) => candidate.axis)), new Set(["horizontal", "vertical"]));
  for (const axis of ["horizontal", "vertical"]) {
    assert.deepEqual(new Set(combs.filter((candidate) => candidate.axis === axis).map((candidate) => candidate.phaseOffset)), new Set([0, 1, 2]));
  }
  const site = result.drillPositions.find((candidate) => candidate.coveredOreTiles.length > 0 && candidate.outletAvailable);
  assert.ok(site);
  assert.equal(site.outletAvailable, true);
  assert.equal(site.estimatedSupplyRate, 60 * site.coveredOreTiles.length / 62);
  const layout = result.candidates.find((candidate) => candidate.strategy === "independent_astar");
  assert.ok(layout);
  assert.equal(layout.metrics.coverageRatio, layout.metrics.coveredOreTiles / layout.metrics.oreTiles);
  assert.equal(layout.metrics.estimatedOreOutputRate, layout.drills.reduce((sum, drill) => sum + drill.estimatedSupplyRate, 0));
});

test("狭窄矿簇出料口被堵时保留原因，供给估计与出料可用性分离", () => {
  const ore = [[10, 20], [11, 20], [10, 21], [11, 21]];
  const result = generateSpatialCandidates(makeInput(makeSnapshot({ width: 2, height: 2, ore })));
  assert.equal(result.status, "INFEASIBLE");
  assert.equal(result.candidates.length, 0);
  assert.equal(result.drillPositions.length, 1);
  assert.equal(result.drillPositions[0].estimatedSupplyRate, 60 * 4 / 62);
  assert.equal(result.drillPositions[0].outletAvailable, false);
  assert.ok(result.drillPositions[0].blockingReasons.includes("NO_OPEN_OUTLET_PORT"));
});

test("已有受保护占地不会计入覆盖或出现在合法钻位足迹", () => {
  const buildings = [{ block: "core", x: 12, y: 21, size: 2, protectedExisting: true }];
  const ore = [];
  for (let y = 20; y < 25; y += 1) for (let x = 10; x < 16; x += 1) ore.push([x, y]);
  const result = generateSpatialCandidates(makeInput(makeSnapshot({ width: 8, height: 6, ore, buildings })));
  const protectedKeys = new Set(["12,21", "13,21", "12,22", "13,22"]);
  assert.equal(result.protectedExistingOverlapCount, 0);
  assert.ok(result.blockedPlacements.some((placement) => placement.reasonCodes.includes("PROTECTED_EXISTING")));
  for (const site of result.drillPositions) {
    assert.ok(site.footprintTiles.every((point) => !protectedKeys.has(`${point.x},${point.y}`)));
    assert.ok(site.coveredOreTiles.every((point) => !protectedKeys.has(`${point.x},${point.y}`)));
  }
});

test("截断、扫描未完成、scopeBoundary 和缺矿格证据都保守返回 UNKNOWN", () => {
  const ore = [[11, 21], [12, 21]];
  const cases = [
    makeSnapshot({ width: 4, height: 4, ore, scanOverrides: { truncated: true, scanComplete: false } }),
    makeSnapshot({ width: 4, height: 4, ore, scanOverrides: { scanComplete: false } }),
    makeSnapshot({ width: 4, height: 4, ore, scanOverrides: { scopeBoundary: true } }),
  ];
  const missingBoundary = makeSnapshot({ width: 4, height: 4, ore });
  delete missingBoundary.scan.scopeBoundary;
  cases.push(missingBoundary);
  for (const snapshot of cases) {
    const result = generateSpatialCandidates(makeInput(snapshot));
    assert.equal(result.status, "UNKNOWN");
    assert.deepEqual(result.reasonCodes, ["SCAN_TRUNCATED"]);
    assert.equal(result.candidates.length, 0);
  }
  const missingTile = makeSnapshot({ width: 4, height: 4, ore });
  missingTile.tiles = missingTile.tiles.filter((tile) => tile.x !== 11 || tile.y !== 21);
  const missingResult = generateSpatialCandidates(makeInput(missingTile));
  assert.equal(missingResult.status, "UNKNOWN");
  assert.deepEqual(missingResult.reasonCodes, ["SCAN_TRUNCATED"]);
});

test("小矿簇的独立候选覆盖与穷举非重叠 oracle 一致", () => {
  const ore = [[11, 21], [12, 21], [13, 21], [11, 22], [12, 22], [13, 22]];
  const result = generateSpatialCandidates(makeInput(makeSnapshot({ width: 5, height: 4, ore }), {
    options: { maxDrills: 2, maxSearchNodes: 100_000, maxSearchSites: 128 },
  }));
  const sites = result.drillPositions.filter((site) => site.outletAvailable);
  let oracle = 0;
  for (let left = 0; left < sites.length; left += 1) {
    oracle = Math.max(oracle, sites[left].coveredOreTiles.length);
    for (let right = left + 1; right < sites.length; right += 1) {
      const footprint = new Set(sites[left].footprintTiles.map((point) => `${point.x},${point.y}`));
      if (sites[right].footprintTiles.some((point) => footprint.has(`${point.x},${point.y}`))) continue;
      oracle = Math.max(oracle, new Set([...sites[left].coveredOreTiles, ...sites[right].coveredOreTiles].map((point) => `${point.x},${point.y}`)).size);
    }
  }
  const independent = result.candidates.find((candidate) => candidate.strategy === "independent_astar");
  assert.ok(independent);
  assert.equal(result.layoutSearch.complete, true);
  assert.equal(independent.metrics.coveredOreTiles, oracle);
});

test("桥对只输出同轴短桥几何，符合 2..min(3, range) 且不添加容量", () => {
  const ore = [[11, 21], [12, 21], [13, 21]];
  const result = generateSpatialCandidates(makeInput(makeSnapshot({ width: 8, height: 6, ore })));
  assert.ok(result.bridgePairs.length > 0);
  for (const pair of result.bridgePairs) {
    const dx = Math.abs(pair.source.x - pair.destination.x);
    const dy = Math.abs(pair.source.y - pair.destination.y);
    assert.ok(dx === 0 || dy === 0);
    assert.ok(dx + dy >= 2 && dx + dy <= Math.min(3, pair.range));
    assert.equal(pair.directionVerified, true);
    assert.equal(pair.existing, false);
    assert.equal("capacityRate" in pair, false);
    assert.equal(pair.configuredLink, pair.destinationFacilityId);
  }
});

test("evaluate_drill_grid 元数据与快照一致时可追溯；不一致时不产生 FEASIBLE", () => {
  const snapshot = makeSnapshot({ width: 4, height: 4, originX: 30, originY: 40, ore: [[31, 41], [32, 41]] });
  const drillGrid = {
    status: "CURRENT",
    readOnly: true,
    modifiesWorld: false,
    coordinateOrigin: p(30, 40),
    reasonCodes: [],
    evaluation: {
      ore: "copper",
      drill: "drill",
      drillSize: 2,
      drillTier: 3,
      oreHardness: 1,
      totalOreTiles: 2,
      candidates: [{ id: "grid-candidate-1", drills: [{ x: 1, y: 1, block: "drill", size: 2 }] }],
    },
  };
  const valid = generateSpatialCandidates({ ...makeInput(snapshot), drillGrid });
  assert.equal(valid.status, "FEASIBLE");
  assert.equal(valid.evidence.snapshotId, "spatial-snapshot-01");
  assert.deepEqual(valid.evidence.drillGridCandidateIds, ["grid-candidate-1"]);
  const mismatch = generateSpatialCandidates({ ...makeInput(snapshot), drillGrid: { ...drillGrid, coordinateOrigin: p(0, 0) } });
  assert.equal(mismatch.status, "UNKNOWN");
  assert.deepEqual(mismatch.reasonCodes, ["MAP_FACT_CHANGED"]);
});

test("钻头硬度等级、footprint 和旋转方向都按事实校验", () => {
  const snapshot = makeSnapshot({ width: 5, height: 5, ore: [[12, 22]] });
  const lowTier = generateSpatialCandidates(makeInput(snapshot, { size: 1, drill: { tier: 0 } }));
  assert.equal(lowTier.status, "INFEASIBLE");
  assert.ok(lowTier.reasonCodes.includes("DRILL_TIER_TOO_LOW"));

  const badFootprint = generateSpatialCandidates(makeInput(snapshot, { size: 2, miningSnapshot: makeMiningSnapshot({ size: 1 }) }));
  assert.equal(badFootprint.status, "UNKNOWN");
  assert.ok(badFootprint.reasonCodes.includes("PLACEMENT_UNKNOWN"));

  const miningSnapshot = makeMiningSnapshot({ size: 1 });
  miningSnapshot.blockFacts.drill.ports = [{ id: "north-output", role: "output", dx: 0, dy: -1 }];
  const rotated = generateSpatialCandidates(makeInput(snapshot, {
    size: 1,
    miningSnapshot,
    drill: { allowedRotations: [0, 1, 2, 3] },
  }));
  const variants = rotated.drillPositions.filter((site) => site.position.x === 12 && site.position.y === 22);
  assert.deepEqual(variants.map((site) => site.rotation), [0, 1, 2, 3]);
  assert.deepEqual(variants.map((site) => site.outletPorts[0]?.direction), ["north", "east", "south", "west"]);
});

test("空间候选可 JSON 往返并组成 LogisticsSnapshotDto 交给现有物流搜索", () => {
  const ore = [[1, 1]];
  const snapshot = makeSnapshot({ width: 7, height: 4, originX: 0, originY: 0, ore });
  const miningSnapshot = makeMiningSnapshot({ size: 1, oreTiles: 1 });
  miningSnapshot.blockFacts.drill = blockFact(1);
  const spatial = generateSpatialCandidates(makeInput(snapshot, { size: 1, miningSnapshot }));
  const layout = spatial.candidates.find((candidate) => candidate.strategy === "independent_astar");
  assert.ok(layout);
  const base = {
    miningSnapshot,
    bounds: { minX: 0, maxX: 6, minY: 0, maxY: 3 },
    blockedTiles: [],
    coreReceives: [{ facilityId: "core", blockId: "core", position: p(5, 1), portId: "in", approachDirections: ["east"] }],
    transportBlockIds: ["belt"],
  };
  const logistics = toLogisticsSnapshotDto(base, spatial, layout);
  assert.equal(logistics.drillPositions.length, layout.drills.length);
  assert.equal(logistics.miningSnapshot.drills.length, layout.drills.length);
  assert.deepEqual(JSON.parse(JSON.stringify(logistics)), logistics);
  const generated = generateLogisticsCandidates(logistics, {
    strategies: ["independent_astar"],
    budget: {
      graphNodeExpansions: 2_000,
      beamStatesExpanded: 200,
      routeQueries: 100,
      candidateChecks: 50,
      preflightCalls: 20,
      candidateCount: 20,
      memoryBytes: 1_000_000,
      wallTimeMs: 10_000,
    },
  });
  assert.equal(generated.status, "COMPLETED");
  assert.ok(generated.candidates.length > 0);
});

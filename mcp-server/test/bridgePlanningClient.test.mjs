import assert from "node:assert/strict";
import test from "node:test";
import { BridgePlanningClient, BridgePlanningError } from "../dist/planning/bridgePlanningClient.js";

const baseRef = (overrides = {}) => ({
  schemaVersion: 1,
  snapshotId: "snapshot-1",
  source: { kind: "bridge", bridgeInstanceId: "bridge-1", worldSessionId: "world-1" },
  status: "CURRENT",
  sampledTick: 10,
  rulesFingerprint: "rules-a",
  mapFingerprint: "map-a",
  contentDataDigest: "content-a",
  gameVersion: "v160.9",
  reasonCodes: [],
  ...overrides,
});

const baseSnapshot = (overrides = {}) => ({
  schemaVersion: 1,
  status: "CURRENT",
  snapshotRef: baseRef(),
  source: { bridgeInstanceId: "bridge-1", worldSessionId: "world-1" },
  sectorId: 2,
  sampledTick: 10,
  reasonCodes: [],
  bounds: {
    x: 10,
    y: 20,
    width: 24,
    height: 24,
    requested: { x: 10, y: 20, width: 24, height: 24 },
    clipped: false,
    maxTiles: 4096,
  },
  regionScannedCount: 576,
  regionTruncated: false,
  scan: {
    bounds: {}, seed: { x: 12, y: 22 }, oreName: "copper", oreHardness: 0,
    oreTiles: [{ x: 12, y: 22 }], scannedCount: 1, maxTiles: 2048,
    truncated: false, scanComplete: true, coverageRatio: null, status: "COMPLETE", reasonCodes: [],
  },
  rulesFingerprint: "rules-a",
  contentDataDigest: "content-a",
  mapFingerprint: "map-a",
  worldWidth: 100,
  worldHeight: 100,
  tiles: [],
  buildings: [],
  existingFlowE: { state: "unknown", value: null, unit: "item/s", reasonCode: "EXTERNAL_CAPACITY_UNKNOWN" },
  sharedCapacity: { state: "unknown", value: null, unit: "item/s", reasonCode: "UNSUPPORTED_FLOW_TOPOLOGY" },
  coreReceiveCapacity: { state: "unknown", value: null, unit: "item/s", reasonCode: "CORE_RECEIVE_UNKNOWN" },
  ...overrides,
});

function response(snapshotRef = baseRef({ sampledTick: 11 }), overrides = {}) {
  return {
    schemaVersion: 1,
    status: "CURRENT",
    snapshotRef,
    source: { bridgeInstanceId: "bridge-1", worldSessionId: "world-1" },
    sectorId: 2,
    sampledTick: 11,
    reasonCodes: [],
    readOnly: true,
    modifiesWorld: false,
    ...overrides,
  };
}

function fakeBridge(handler) {
  const calls = [];
  return {
    calls,
    client: {
      async callWithEnvelope(method, params, timeoutMs) {
        calls.push({ method, params, timeoutMs });
        return handler(method, params);
      },
    },
  };
}

test("只通过 callWithEnvelope 调用四个内部 RPC，正常 tick 推进不使快照过期", async () => {
  const { client, calls } = fakeBridge((method) => ({
    result: response(undefined, { method }),
    session: { worldSessionId: "world-1", tick: 11, sectorId: 2, timestamp: "now" },
  }));
  const planning = new BridgePlanningClient(client, 1234);
  const snapshot = baseSnapshot();
  await planning.evaluateDrillGrid(snapshot, { drillBlock: "mechanical-drill" });
  await planning.analyzeRouteGrid(snapshot, { start: { x: 15, y: 25 }, goal: { x: 20, y: 25 } });
  await planning.checkPlacements(snapshot, { placements: [{ blockName: "conveyor", x: 22, y: 25, rotation: 0 }] });

  assert.deepEqual(calls.map((call) => call.method), [
    "l2_planning.evaluate_drill_grid",
    "l2_planning.analyze_route_grid",
    "l2_planning.check_placements",
  ]);
  assert.ok(calls.every((call) => call.timeoutMs === 1234));
  assert.equal(calls[0].params.snapshotRef.snapshotId, "snapshot-1");
  assert.deepEqual(calls[0].params.bounds, { x: 10, y: 20, width: 24, height: 24 });
  assert.deepEqual(calls[0].params.seed, { x: 12, y: 22 });
});

test("Envelope 的会话身份必须与 SnapshotRef 一致", async () => {
  const { client } = fakeBridge(() => ({
    result: response(baseRef({ source: { kind: "bridge", bridgeInstanceId: "bridge-1", worldSessionId: "other-world" } })),
    session: { worldSessionId: "world-1", tick: 11, sectorId: 2, timestamp: "now" },
  }));
  const planning = new BridgePlanningClient(client);
  await assert.rejects(
    () => planning.getSnapshot({ bounds: { x: 0, y: 0, width: 8, height: 8 } }),
    (error) => error instanceof BridgePlanningError && error.code === "WORLD_SESSION_CHANGED",
  );
});

test("菜单态 tick=null 映射为 NO_WORLD", async () => {
  const { client } = fakeBridge(() => ({
    result: {
      schemaVersion: 1, status: "NO_WORLD", snapshotRef: null,
      source: { bridgeInstanceId: "bridge-1", worldSessionId: "world-1" },
      sectorId: null, sampledTick: null, reasonCodes: ["NO_WORLD", "UNKNOWN_REASON"],
    },
    session: { worldSessionId: "world-1", tick: null, sectorId: null, timestamp: "menu" },
  }));
  const planning = new BridgePlanningClient(client);
  await assert.rejects(
    () => planning.getSnapshot({ bounds: { x: 0, y: 0, width: 8, height: 8 } }),
    (error) => error instanceof BridgePlanningError && error.code === "NO_WORLD",
  );
});

test("返回的 sector 或静态指纹变化会拒绝旧快照", async () => {
  const changedRef = baseRef({ sampledTick: 11, mapFingerprint: "map-b" });
  const { client } = fakeBridge(() => ({
    result: response(changedRef),
    session: { worldSessionId: "world-1", tick: 11, sectorId: 2, timestamp: "now" },
  }));
  const planning = new BridgePlanningClient(client);
  await assert.rejects(
    () => planning.checkPlacements(baseSnapshot(), { placements: [{ blockName: "conveyor", x: 1, y: 1, rotation: 0 }] }),
    (error) => error instanceof BridgePlanningError && error.code === "STALE",
  );
});

test("Bridge envelope tick 必须等于返回 SnapshotRef sampledTick", async () => {
  const { client } = fakeBridge(() => ({
    result: response(baseRef({ sampledTick: 12 })),
    session: { worldSessionId: "world-1", tick: 11, sectorId: 2, timestamp: "now" },
  }));
  const planning = new BridgePlanningClient(client);
  await assert.rejects(
    () => planning.getSnapshot({ bounds: { x: 0, y: 0, width: 8, height: 8 } }),
    (error) => error instanceof BridgePlanningError && error.code === "SAMPLED_TICK_MISMATCH",
  );
});

test("主线程采样与外层 envelope 跨 tick 时最多重读并只接受一致结果", async () => {
  let count = 0;
  const { client } = fakeBridge(() => {
    count += 1;
    if (count === 1) {
      return {
        result: response(baseRef({ sampledTick: 10 }), { sampledTick: 10 }),
        session: { worldSessionId: "world-1", tick: 11, sectorId: 2, timestamp: "first" },
      };
    }
    return {
      result: response(baseRef({ sampledTick: 11 })),
      session: { worldSessionId: "world-1", tick: 11, sectorId: 2, timestamp: "second" },
    };
  });
  const planning = new BridgePlanningClient(client);
  const snapshot = await planning.getSnapshot({ bounds: { x: 0, y: 0, width: 8, height: 8 } });
  assert.equal(count, 2);
  assert.equal(snapshot.snapshotRef.sampledTick, 11);
});

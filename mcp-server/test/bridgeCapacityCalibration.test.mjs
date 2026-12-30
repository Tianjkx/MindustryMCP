import assert from "node:assert/strict";
import test from "node:test";
import {
  BRIDGE_CALIBRATION_REASON_CODES,
  calculateBridgeWindowRate,
  evaluateBridgeCapacityCalibration,
} from "../dist/planning/bridgeCapacityCalibration.js";

// 以下输入和数值仅为纯函数合成测试样本，不是游戏实测容量或 profile。
const environment = {
  gameVersion: "v8-test",
  contentDataDigest: "content-sha256-test",
  rulesFingerprint: "rules-test",
  mapFingerprint: "map-test",
  headless: false,
  godMode: false,
  infiniteResources: false,
};

const expectedEnvironment = {
  gameVersion: environment.gameVersion,
  contentDataDigest: environment.contentDataDigest,
  rulesFingerprint: environment.rulesFingerprint,
  mapFingerprint: environment.mapFingerprint,
};

function makeWindow(repeatIndex, windowIndex, deltaItems) {
  const sequenceIndex = ((repeatIndex - 1) * 5) + (windowIndex - 1);
  const startGameTick = 1600 + (sequenceIndex * 600);
  const sinkItemsStart = (sequenceIndex + 1) * 1000;
  return {
    windowIndex,
    startGameTick,
    endGameTick: startGameTick + 600,
    sinkItemsStart,
    sinkItemsEnd: sinkItemsStart + deltaItems,
    sourceStarved: false,
    sinkSaturated: false,
    otherInputsPresent: false,
    bridgeLinkVerified: true,
    observedEnvironment: { ...environment },
    evidenceRefs: ["local://capture/r" + repeatIndex + "-w" + windowIndex],
  };
}

function makeStratum({
  stratumId = "a-east-span-4",
  topology = "single_bridge_direct",
  target = {
    kind: "bridge_pair",
    sourcePosition: { x: 10, y: 12 },
    destinationPosition: { x: 14, y: 12 },
  },
  rates = [
    [97, 99, 101, 100, 98],
    [99, 101, 103, 102, 100],
    [97, 99, 101, 100, 98],
  ],
} = {}) {
  return {
    stratumId,
    topology,
    itemId: "copper",
    bridgeBlockId: "bridge-conveyor",
    direction: "east_to_west",
    spanTiles: 4,
    measurementTarget: target,
    warmup: { startGameTick: 1000, endGameTick: 1600 },
    evidenceRefs: ["local://layout/" + stratumId],
    repeats: rates.map((repeatRates, repeatOffset) => ({
      repeatIndex: repeatOffset + 1,
      windows: repeatRates.map((rate, windowOffset) => (
        makeWindow(repeatOffset + 1, windowOffset + 1, rate)
      )),
    })),
  };
}

function makeInput(strata = [makeStratum()]) {
  return {
    schemaVersion: 1,
    calibrationId: "desktop-calibration-test",
    expectedEnvironment: { ...expectedEnvironment },
    strata,
  };
}

function firstWindow(input, repeatIndex = 0, windowIndex = 0) {
  return input.strata[0].repeats[repeatIndex].windows[windowIndex];
}

function assertRejected(input, expectedCode) {
  const result = evaluateBridgeCapacityCalibration(input);
  assert.equal(result.accepted, false);
  assert.ok(result.reasonCodes.includes(expectedCode), expectedCode + " missing from " + result.reasonCodes);
  assert.equal(result.strata[0].conservativeKItemsPerSecond, null);
  return result;
}

test("calculates item/s from inventory delta and game ticks", () => {
  assert.equal(calculateBridgeWindowRate(100, 600), 10);
  assert.equal(calculateBridgeWindowRate(0, 600), 0);
  assert.equal(calculateBridgeWindowRate(-1, 600), null);
  assert.equal(calculateBridgeWindowRate(10, 0), null);
});

test("accepts stable A, B, and C strata and preserves bridge/core K separately", () => {
  const bridgeA = makeStratum({ stratumId: "A-single-bridge" });
  const bridgeB = makeStratum({
    stratumId: "B-two-inputs-one-bridge",
    topology: "two_inputs_one_bridge",
  });
  const bridgeC = makeStratum({
    stratumId: "C-bridge-pair",
    topology: "bridge_to_core",
  });
  const coreC = makeStratum({
    stratumId: "C-core-receive",
    topology: "bridge_to_core",
    rates: [
      [197, 199, 201, 200, 198],
      [199, 201, 203, 202, 200],
      [197, 199, 201, 200, 198],
    ],
    target: {
      kind: "core_receive",
      coreBlockId: "core-shard",
      coreFacilityId: "core-1",
      receivePortId: "east",
      corePosition: { x: 30, y: 12 },
    },
  });

  const result = evaluateBridgeCapacityCalibration(makeInput([bridgeA, bridgeB, bridgeC, coreC]));

  assert.equal(result.accepted, true);
  assert.deepEqual(result.reasonCodes, []);
  assert.equal(result.strata.length, 4);
  assert.equal(result.strata[0].conservativeKItemsPerSecond, 9.7);
  assert.equal(result.strata[0].repeats[0].windows[0].rateItemsPerSecond, 9.7);
  assert.equal(result.strata[1].stratum.topology, "two_inputs_one_bridge");
  assert.equal(result.strata[2].stratum.measurementTarget.kind, "bridge_pair");
  assert.equal(result.strata[3].stratum.measurementTarget.kind, "core_receive");
  assert.equal(result.strata[3].conservativeKItemsPerSecond, 19.7);
  assert.notEqual(result.strata[2].conservativeKItemsPerSecond, result.strata[3].conservativeKItemsPerSecond);
  assert.ok(result.strata[0].evidenceRefs.includes("local://layout/A-single-bridge"));
  assert.equal(result.evidenceRefs.length, 19);
});

test("rejects a run whose five-window spread exceeds five percent", () => {
  const input = makeInput();
  input.strata[0].repeats[0].windows.forEach((window, index) => {
    const rates = [40, 60, 100, 140, 160];
    window.sinkItemsEnd = window.sinkItemsStart + rates[index];
  });

  const result = assertRejected(input, "INTRA_REPEAT_VARIANCE_EXCEEDED");
  assert.ok(result.strata[0].repeats[0].spreadRatio > 0.05);
});

test("rejects repeat medians whose spread exceeds ten percent", () => {
  const input = makeInput([makeStratum({
    rates: [
      [100, 100, 100, 100, 100],
      [120, 120, 120, 120, 120],
      [140, 140, 140, 140, 140],
    ],
  })]);

  const result = assertRejected(input, "INTER_REPEAT_VARIANCE_EXCEEDED");
  assert.ok(result.strata[0].interRepeatSpreadRatio > 0.10);
});

test("rejects wrong-sized or discontinuous tick windows and warmup", () => {
  const wrongWindow = makeInput();
  firstWindow(wrongWindow).endGameTick += 1;
  assertRejected(wrongWindow, "TICK_WINDOW_MISMATCH");

  const gap = makeInput();
  gap.strata[0].repeats[0].windows[1].startGameTick += 1;
  assertRejected(gap, "TICK_WINDOW_MISMATCH");

  const wrongWarmup = makeInput();
  wrongWarmup.strata[0].warmup.endGameTick += 1;
  assertRejected(wrongWarmup, "TICK_WINDOW_MISMATCH");
});

test("rejects negative inventory deltas and zero throughput", () => {
  const negative = makeInput();
  firstWindow(negative).sinkItemsEnd = firstWindow(negative).sinkItemsStart - 1;
  assertRejected(negative, "NEGATIVE_INVENTORY_DELTA");

  const zero = makeInput();
  firstWindow(zero).sinkItemsEnd = firstWindow(zero).sinkItemsStart;
  assertRejected(zero, "NON_POSITIVE_THROUGHPUT");
});

test("rejects starvation, saturated sink, extra input, and unverified bridge link", () => {
  const starving = makeInput();
  firstWindow(starving).sourceStarved = true;
  assertRejected(starving, "SOURCE_STARVATION");

  const unobservedSource = makeInput();
  delete firstWindow(unobservedSource).sourceStarved;
  assertRejected(unobservedSource, "SOURCE_STARVATION");

  const saturated = makeInput();
  firstWindow(saturated).sinkSaturated = true;
  assertRejected(saturated, "SINK_SATURATED");

  const mixed = makeInput();
  firstWindow(mixed).otherInputsPresent = true;
  assertRejected(mixed, "OTHER_INPUT_PRESENT");

  const unlinked = makeInput();
  firstWindow(unlinked).bridgeLinkVerified = false;
  assertRejected(unlinked, "BRIDGE_LINK_UNVERIFIED");
});

test("rejects missing evidence and retains all available evidence references", () => {
  const input = makeInput();
  firstWindow(input).evidenceRefs = [];
  input.strata[0].evidenceRefs = [];

  const result = assertRejected(input, "EVIDENCE_MISSING");
  assert.equal(result.evidenceRefs.includes("local://layout/a-east-span-4"), false);
  assert.ok(result.evidenceRefs.includes("local://capture/r1-w2"));
  assert.equal(result.strata[0].repeats[0].windows[0].sample.evidenceRefs.length, 0);
});

test("rejects game, content, rules, map, and runtime-mode mismatches", () => {
  const gameMismatch = makeInput();
  firstWindow(gameMismatch).observedEnvironment.gameVersion = "different-game";
  assertRejected(gameMismatch, "GAME_VERSION_MISMATCH");

  const contentMismatch = makeInput();
  firstWindow(contentMismatch).observedEnvironment.contentDataDigest = "different-content";
  assertRejected(contentMismatch, "CONTENT_DIGEST_MISMATCH");

  const rulesMismatch = makeInput();
  firstWindow(rulesMismatch).observedEnvironment.rulesFingerprint = "different-rules";
  assertRejected(rulesMismatch, "RULES_FINGERPRINT_MISMATCH");

  const mapMismatch = makeInput();
  firstWindow(mapMismatch).observedEnvironment.mapFingerprint = "different-map";
  assertRejected(mapMismatch, "MAP_FINGERPRINT_MISMATCH");

  const wrongRuntime = makeInput();
  firstWindow(wrongRuntime).observedEnvironment.headless = true;
  assertRejected(wrongRuntime, "INVALID_RUNTIME_MODE");
});

test("rejects incomplete sample counts and a core target outside the bridge-to-core topology", () => {
  const incomplete = makeInput();
  incomplete.strata[0].repeats[0].windows.pop();
  assertRejected(incomplete, "INCOMPLETE_SAMPLING");

  const wrongTarget = makeInput([makeStratum({
    target: {
      kind: "core_receive",
      coreBlockId: "core-shard",
      coreFacilityId: "core-1",
      receivePortId: "east",
      corePosition: { x: 30, y: 12 },
    },
  })]);
  assertRejected(wrongTarget, "INVALID_INPUT");
});

test("retains complete raw strata, calculated results, and evidence through JSON round-trip", () => {
  const input = makeInput();
  const result = evaluateBridgeCapacityCalibration(input);
  const decoded = JSON.parse(JSON.stringify(result));
  assert.deepEqual(decoded, result);
  assert.deepEqual(decoded.strata[0].stratum, input.strata[0]);
  assert.equal(decoded.strata[0].repeats[2].windows[4].sample.endGameTick, 10600);
  assert.ok(decoded.evidenceRefs.length > 0);
});

test("exports the complete set of structured rejection codes", () => {
  assert.deepEqual(
    [...BRIDGE_CALIBRATION_REASON_CODES].sort(),
    [
      "BRIDGE_LINK_UNVERIFIED",
      "CONTENT_DIGEST_MISMATCH",
      "EVIDENCE_MISSING",
      "GAME_VERSION_MISMATCH",
      "INCOMPLETE_SAMPLING",
      "INTER_REPEAT_VARIANCE_EXCEEDED",
      "INTRA_REPEAT_VARIANCE_EXCEEDED",
      "INVALID_INPUT",
      "INVALID_RUNTIME_MODE",
      "MAP_FINGERPRINT_MISMATCH",
      "NEGATIVE_INVENTORY_DELTA",
      "NON_POSITIVE_THROUGHPUT",
      "OTHER_INPUT_PRESENT",
      "RULES_FINGERPRINT_MISMATCH",
      "SINK_SATURATED",
      "SOURCE_STARVATION",
      "TICK_WINDOW_MISMATCH",
    ].sort(),
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  PROJECT_STATE_MACHINE_SCHEMA_VERSION,
  ProjectStateMachine,
  parseProjectStateSnapshot,
  verifyCheckpoint,
  verifyCrafting,
  verifyDefense,
  verifyLogistics,
  verifyMining,
  verifyPower,
  verifyProjectEvidence,
  verifyResearch,
} from "../dist/projectStateMachine.js";

function createMachine(category = "mining", overrides = {}) {
  return new ProjectStateMachine({
    projectId: `proj-${category}-01`,
    category,
    goal: {
      id: `goal-${category}`,
      description: `验收 ${category} 工程`,
      status: "in_progress",
    },
    worldSessionId: "session-alpha",
    stateSummaryHash: "a".repeat(64),
    tick: 100,
    ...overrides,
  });
}

function advanceToVerifying(machine) {
  assert.equal(machine.transition("PRECHECKED", { tick: 101 }).ok, true);
  assert.equal(machine.transition("BUILDING", { tick: 102 }).ok, true);
  assert.equal(machine.transition("VERIFYING", { tick: 103 }).ok, true);
  assert.equal(machine.getState(), "VERIFYING");
}

test("合法生命周期跃迁通过，非法跃迁与绕过验收直接 ACCEPTED 被拒绝", () => {
  const machine = createMachine("mining");
  assert.equal(machine.getState(), "PLANNED");

  // 禁止跳步
  const skipToBuild = machine.transition("BUILDING");
  assert.equal(skipToBuild.ok, false);
  assert.equal(skipToBuild.errorCode, "INVALID_TRANSITION");
  assert.equal(machine.getState(), "PLANNED");

  // 禁止直接进入 ACCEPTED
  const bypassAccept = machine.transition("ACCEPTED");
  assert.equal(bypassAccept.ok, false);
  assert.equal(bypassAccept.errorCode, "INVALID_TRANSITION");

  advanceToVerifying(machine);
  const bypassInVerifying = machine.transition("ACCEPTED");
  assert.equal(bypassInVerifying.ok, false);
  assert.equal(bypassInVerifying.errorCode, "INVALID_TRANSITION");

  // 通过真实客观验收进入 ACCEPTED
  const accepted = machine.verifyAndAdvance({
    worldSessionId: "session-alpha",
    tick: 104,
    placedBuildingCount: 4,
    expectedBuildingCount: 4,
    pendingPlanCount: 0,
    diagnostics: [],
    outputPathConnected: true,
    measuredOutputRatePerSec: 1.2,
  });
  assert.equal(accepted.ok, true);
  assert.equal(machine.getState(), "ACCEPTED");
  assert.equal(machine.isTerminal(), true);

  // 终态不可被静默覆盖或挂起
  const overrideToFailed = machine.transition("FAILED");
  assert.equal(overrideToFailed.ok, false);
  assert.equal(overrideToFailed.errorCode, "TERMINAL_STATE_IMMUTABLE");
  const suspendTerminal = machine.suspend("EMERGENCY_MODE");
  assert.equal(suspendTerminal.ok, false);
  assert.equal(suspendTerminal.errorCode, "TERMINAL_STATE_IMMUTABLE");
  const reVerify = machine.verifyAndAdvance({
    placedBuildingCount: 0,
    pendingPlanCount: 1,
    diagnostics: [{ code: "DRILL_NO_OUTPUT" }],
  });
  assert.equal(reVerify.ok, false);
  assert.equal(reVerify.errorCode, "TERMINAL_STATE_IMMUTABLE");
  assert.equal(machine.getState(), "ACCEPTED");
});

test("EMERGENCY_MODE 挂起与恢复保留原状态，worldSessionId 失配时拒绝直接恢复", () => {
  const machine = createMachine("crafting");
  assert.equal(machine.transition("PRECHECKED", { tick: 10 }).ok, true);
  assert.equal(machine.transition("BUILDING", { tick: 11 }).ok, true);

  const suspended = machine.suspend("EMERGENCY_MODE", { tick: 12 });
  assert.equal(suspended.ok, true);
  assert.equal(machine.getState(), "SUSPENDED");

  // 重复挂起应被拒绝
  const doubleSuspend = machine.suspend("EMERGENCY_MODE", { tick: 13 });
  assert.equal(doubleSuspend.ok, false);
  assert.equal(doubleSuspend.errorCode, "ALREADY_SUSPENDED");

  // 世界会话变更时拒绝直接恢复并要求重新校准
  const mismatchResume = machine.resume({ worldSessionId: "session-beta", tick: 14 });
  assert.equal(mismatchResume.ok, false);
  assert.equal(mismatchResume.errorCode, "WORLD_SESSION_CHANGED");
  assert.equal(mismatchResume.needsRecalibration, true);
  assert.deepEqual(mismatchResume.recalibrationReasons, ["world_session_changed"]);
  assert.equal(machine.getState(), "SUSPENDED");

  // 同会话恢复应回到 BUILDING
  const resumed = machine.resume({
    worldSessionId: "session-alpha",
    stateSummaryHash: "b".repeat(64),
    tick: 15,
  });
  assert.equal(resumed.ok, true);
  assert.equal(machine.getState(), "BUILDING");
  assert.equal(resumed.needsRecalibration, true);
  assert.deepEqual(resumed.recalibrationReasons, ["state_summary_changed"]);
});

test("1. 采矿工程验收：通过、DRILL_NO_OUTPUT/pendingPlans 失败与缺证拒绝", () => {
  const pass = verifyMining({
    worldSessionId: "session-alpha",
    expectedBuildingCount: 2,
    placedBuildingCount: 2,
    pendingPlanCount: 0,
    diagnostics: [],
    outputPathConnected: true,
    measuredOutputRatePerSec: 0.68,
  });
  assert.equal(pass.status, "accepted");
  assert.equal(pass.accepted, true);

  const fail = verifyMining({
    expectedBuildingCount: 2,
    placedBuildingCount: 1,
    pendingPlanCount: 1,
    diagnostics: [{ code: "DRILL_NO_OUTPUT", x: 10, y: 12 }],
    outputPathConnected: false,
  });
  assert.equal(fail.status, "failed");
  assert.equal(fail.accepted, false);
  assert.ok(fail.reasonCodes.includes("MINING_BUILDING_NOT_PLACED"));
  assert.ok(fail.reasonCodes.includes("PENDING_PLANS_REMAINING"));
  assert.ok(fail.reasonCodes.includes("DRILL_NO_OUTPUT"));
  assert.ok(fail.reasonCodes.includes("MINING_OUTPUT_UNCONFIRMED"));

  const missing = verifyMining({
    placedBuildingCount: 2,
    pendingPlanCount: 0,
  });
  assert.equal(missing.status, "unknown");
  assert.equal(missing.accepted, false);
  assert.ok(missing.missingEvidence.includes("diagnostics"));
});

test("2. 运输物流验收：通过、四类诊断与数量不符失败及缺证拒绝", () => {
  const pass = verifyLogistics({
    expectedBeltCount: 12,
    beltCount: 12,
    connected: true,
    diagnostics: [],
  });
  assert.equal(pass.status, "accepted");

  const fail = verifyLogistics({
    expectedBeltCount: 12,
    beltCount: 10,
    connected: false,
    diagnostics: [
      { code: "BELT_DEAD_END" },
      { code: "BELT_HEAD_ON" },
      { code: "BRIDGE_LINK_INVALID" },
      { code: "ITEM_MIXED_FLOW" },
    ],
  });
  assert.equal(fail.status, "failed");
  for (const code of [
    "BELT_COUNT_MISMATCH",
    "BELT_DISCONNECTED",
    "BELT_DEAD_END",
    "BELT_HEAD_ON",
    "BRIDGE_LINK_INVALID",
    "ITEM_MIXED_FLOW",
  ]) {
    assert.ok(fail.reasonCodes.includes(code), `应包含 ${code}`);
  }

  const missing = verifyLogistics({ beltCount: 12 });
  assert.equal(missing.status, "unknown");
  assert.ok(missing.missingEvidence.includes("connected"));
  assert.ok(missing.missingEvidence.includes("diagnostics"));
});

test("3. 加工制造验收：通过、断料堵塞低电失败及禁止仅靠库存净变化通过", () => {
  const pass = verifyCrafting({
    factoryBuilt: true,
    pendingPlanCount: 0,
    diagnostics: [],
    running: true,
    effectiveOutputRatePerSec: 0.66,
    powerSatisfaction: 1,
  });
  assert.equal(pass.status, "accepted");

  const fail = verifyCrafting({
    factoryBuilt: true,
    pendingPlanCount: 0,
    diagnostics: [
      { code: "REQUIRED_INPUT_EMPTY" },
      { code: "OUTPUT_BLOCKED" },
      { code: "LOW_POWER" },
    ],
    running: false,
    measuredOutputRatePerSec: 0,
  });
  assert.equal(fail.status, "failed");
  assert.ok(fail.reasonCodes.includes("REQUIRED_INPUT_EMPTY"));
  assert.ok(fail.reasonCodes.includes("OUTPUT_BLOCKED"));
  assert.ok(fail.reasonCodes.includes("LOW_POWER"));
  assert.ok(fail.reasonCodes.includes("CRAFTER_NOT_RUNNING"));

  const onlyInventoryDelta = verifyCrafting({
    factoryBuilt: true,
    pendingPlanCount: 0,
    diagnostics: [],
    inventoryNetDeltaAvailable: true,
  });
  assert.equal(onlyInventoryDelta.status, "unknown");
  assert.equal(onlyInventoryDelta.accepted, false);
  assert.ok(
    onlyInventoryDelta.missingEvidence.includes(
      "running|effectiveOutputRatePerSec|measuredOutputRatePerSec",
    ),
  );
});

test("4. 电力网络验收：按独立 PowerGraph 核对净功率、满足率、未连网与分裂", () => {
  const pass = verifyPower({
    targetGraphId: 7,
    powerNetworks: [{ graphId: 7, powerNetPerSec: 18, satisfaction: 1 }],
    unconnectedPowerBuildings: [{ x: 99, y: 99 }],
    suspectedSplits: [{ endpointA: { graphId: 3 }, endpointB: { graphId: 4 } }],
    targetBuildings: [{ x: 10, y: 20 }],
  });
  assert.equal(pass.status, "accepted");

  const fail = verifyPower({
    targetGraphId: 7,
    powerNetworks: [{ graphId: 7, powerNetPerSec: -12, satisfaction: 0.5 }],
    unconnectedPowerBuildings: [{ x: 10, y: 20 }],
    suspectedSplits: [{ endpointA: { graphId: 7, x: 10, y: 20 }, endpointB: { graphId: 8, x: 11, y: 20 } }],
    targetBuildings: [{ x: 10, y: 20 }],
  });
  assert.equal(fail.status, "failed");
  assert.ok(fail.reasonCodes.includes("POWER_NET_NEGATIVE"));
  assert.ok(fail.reasonCodes.includes("POWER_SATISFACTION_LOW"));
  assert.ok(fail.reasonCodes.includes("TARGET_BUILDING_UNCONNECTED_POWER"));
  assert.ok(fail.reasonCodes.includes("POWER_GRAPH_SUSPECTED_SPLIT"));

  const missing = verifyPower({
    powerNetworks: [
      { graphId: 1, powerNetPerSec: 10, satisfaction: 1 },
      { graphId: 2, powerNetPerSec: 10, satisfaction: 1 },
    ],
    unconnectedPowerBuildings: [],
    suspectedSplits: [],
  });
  assert.equal(missing.status, "unknown");
  assert.ok(missing.missingEvidence.includes("targetGraphId"));
});

test("5. 炮塔防线验收：通过、缺弹/无冷却/红圈告警失败与缺证拒绝", () => {
  const pass = verifyDefense({
    turretsBuilt: true,
    wallsBuilt: true,
    ammoReady: true,
    powerReady: true,
    coolingReady: true,
    diagnostics: [],
  });
  assert.equal(pass.status, "accepted");

  const fail = verifyDefense({
    turretsBuilt: true,
    wallsBuilt: false,
    ammoReady: false,
    powerReady: false,
    coolingReady: false,
    dropZoneViolationCount: 1,
    diagnostics: [{ code: "TURRET_NO_AMMO" }],
  });
  assert.equal(fail.status, "failed");
  assert.ok(fail.reasonCodes.includes("WALL_NOT_BUILT"));
  assert.ok(fail.reasonCodes.includes("TURRET_NO_AMMO"));
  assert.ok(fail.reasonCodes.includes("DEFENSE_POWER_NOT_READY"));
  assert.ok(fail.reasonCodes.includes("DEFENSE_COOLING_NOT_READY"));
  assert.ok(fail.reasonCodes.includes("DEFENSE_IN_DROP_ZONE"));

  const missing = verifyDefense({ turretsBuilt: true, wallsBuilt: true });
  assert.equal(missing.status, "unknown");
  assert.ok(missing.missingEvidence.includes("ammoReady|turretAmmoCounts"));
});

test("6. 科技研究验收：通过、未解锁失败与缺证拒绝", () => {
  const pass = verifyResearch({
    targetTech: "graphite-press",
    nodes: [
      { name: "conveyor", unlocked: true },
      { name: "graphite-press", unlocked: true },
    ],
  });
  assert.equal(pass.status, "accepted");

  const fail = verifyResearch({
    targetTech: "silicon-smelter",
    unlockedList: ["conveyor", "graphite-press"],
  });
  assert.equal(fail.status, "failed");
  assert.ok(fail.reasonCodes.includes("TECH_NOT_UNLOCKED"));

  const missing = verifyResearch({ targetTech: "graphite-press" });
  assert.equal(missing.status, "unknown");
  assert.ok(missing.missingEvidence.includes("unlockedList|nodes"));
});

test("7. 存档留档验收：通过、QUEUED/会话波次失配/假通关失败与缺证拒绝", () => {
  const pass = verifyCheckpoint({
    slot: "save-wave-5",
    savedFileExists: true,
    operationStatus: "COMPLETED",
    verified: true,
    expectedWorldSessionId: "session-alpha",
    savedWorldSessionId: "session-alpha",
    expectedWave: 5,
    savedWave: 5,
  });
  assert.equal(pass.status, "accepted");

  const queuedFail = verifyCheckpoint({
    slot: "save-wave-5",
    operationStatus: "QUEUED",
    verified: false,
    expectedWorldSessionId: "session-alpha",
    savedWorldSessionId: "session-beta",
    expectedWave: 5,
    savedWave: 4,
    isFakeCompletion: true,
  });
  assert.equal(queuedFail.status, "failed");
  assert.ok(queuedFail.reasonCodes.includes("CHECKPOINT_STILL_QUEUED"));
  assert.ok(queuedFail.reasonCodes.includes("CHECKPOINT_NOT_VERIFIED"));
  assert.ok(queuedFail.reasonCodes.includes("WORLD_SESSION_MISMATCH"));
  assert.ok(queuedFail.reasonCodes.includes("CHECKPOINT_WAVE_MISMATCH"));
  assert.ok(queuedFail.reasonCodes.includes("CHECKPOINT_FAKE_COMPLETION"));
  assert.equal(queuedFail.needsRecalibration, true);

  const missing = verifyCheckpoint({ slot: "save-wave-5" });
  assert.equal(missing.status, "unknown");
  assert.ok(missing.missingEvidence.includes("operationStatus"));
  assert.ok(missing.missingEvidence.includes("expectedWave"));
});

test("verifyAndAdvance 缺证时保持 VERIFYING，失败时落入 FAILED 终态", () => {
  const missingMachine = createMachine("research");
  advanceToVerifying(missingMachine);
  const missingOutcome = missingMachine.verifyAndAdvance({ targetTech: "graphite-press" });
  assert.equal(missingOutcome.ok, false);
  assert.equal(missingOutcome.errorCode, "INSUFFICIENT_EVIDENCE");
  assert.equal(missingMachine.getState(), "VERIFYING");

  const failMachine = createMachine("research");
  advanceToVerifying(failMachine);
  const failOutcome = failMachine.verifyAndAdvance({
    targetTech: "graphite-press",
    unlockedList: ["conveyor"],
  });
  assert.equal(failOutcome.ok, false);
  assert.equal(failOutcome.errorCode, "VERIFICATION_FAILED");
  assert.equal(failMachine.getState(), "FAILED");
  assert.equal(failMachine.isTerminal(), true);

  // 分派器辅助函数覆盖
  assert.equal(
    verifyProjectEvidence("research", {
      targetTech: "graphite-press",
      unlockedList: ["graphite-press"],
    }).status,
    "accepted",
  );
});

test("快照往返序列化保持一致，拒绝非法结构并检测 worldSessionId 失配", () => {
  const machine = createMachine("power");
  machine.transition("PRECHECKED", { tick: 20 });
  machine.suspend("EMERGENCY_MODE", { tick: 21 });

  const snapshot = machine.toSnapshot();
  assert.equal(snapshot.schemaVersion, PROJECT_STATE_MACHINE_SCHEMA_VERSION);
  assert.equal(snapshot.state, "SUSPENDED");
  assert.equal(snapshot.suspendedFrom, "PRECHECKED");

  const restored = ProjectStateMachine.fromSnapshot(JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(restored.toSnapshot(), snapshot);

  const recalibration = restored.checkRecalibration({ worldSessionId: "session-beta" });
  assert.equal(recalibration.needsRecalibration, true);
  assert.deepEqual(recalibration.recalibrationReasons, ["world_session_changed"]);

  // 非法 schemaVersion 与结构拒绝
  assert.equal(parseProjectStateSnapshot({ ...snapshot, schemaVersion: 99 }).ok, false);
  assert.equal(parseProjectStateSnapshot({ ...snapshot, state: "BOGUS" }).ok, false);
  assert.equal(parseProjectStateSnapshot({ ...snapshot, suspendedFrom: null }).ok, false);
  assert.equal(
    parseProjectStateSnapshot({
      ...snapshot,
      state: "PLANNED",
      suspendedFrom: "PRECHECKED",
    }).ok,
    false,
  );
  assert.throws(
    () => ProjectStateMachine.fromSnapshot({ ...snapshot, projectId: "" }),
    /无法恢复工程状态快照/,
  );
});

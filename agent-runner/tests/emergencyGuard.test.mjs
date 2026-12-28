import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_EMERGENCY_GUARD_CONFIG,
  EMERGENCY_GUARD_SCHEMA_VERSION,
  EmergencyGuard,
  evaluateThreat,
  parseEmergencyGuardSnapshot,
} from "../dist/emergencyGuard.js";

function calmSnapshot(overrides = {}) {
  return {
    worldSessionId: "world-session-alpha",
    tick: 100,
    coreHpRatio: 1,
    coreRecentDamage: 0,
    nearestEnemyDistanceToCore: null,
    enemiesNearCoreCount: 0,
    powerGridBalance: 20,
    powerSatisfactionRatio: 1,
    criticalDefenseOffline: false,
    offlineDefenseCount: 0,
    waveCountdownSeconds: 60,
    activeTurretCount: 4,
    stateSummaryHash: "a".repeat(64),
    ...overrides,
  };
}

function sampleTask(overrides = {}) {
  return {
    taskId: "task-expand-coal-1",
    goal: {
      id: "goal-coal",
      description: "扩展煤炭供应并连接发电机",
      status: "in_progress",
    },
    step: "place_drill_line",
    worldSessionId: "world-session-alpha",
    stateSummaryHash: "a".repeat(64),
    metadata: { sectorId: 64, retryCount: 0 },
    ...overrides,
  };
}

test("正常无威胁采样保持 NORMAL 模式且不压栈", () => {
  const guard = new EmergencyGuard();
  const evaluation = evaluateThreat(calmSnapshot());
  assert.equal(evaluation.severity, "none");
  assert.equal(evaluation.shouldPreempt, false);
  assert.deepEqual(evaluation.reasonCodes, []);

  const result = guard.step(calmSnapshot(), sampleTask());
  assert.equal(result.mode, "NORMAL");
  assert.equal(result.action, "stay_normal");
  assert.equal(result.stackDepth, 0);
  assert.equal(result.activeEmergency, null);
  assert.equal(result.restoredTask, null);
  assert.equal(result.recalibrationRequired, false);
});

test("核心受损、敌军逼近、关键防线断电与波次无炮塔均触发抢占压栈", () => {
  const cases = [
    {
      name: "核心血量跌破致命线",
      patch: { coreHpRatio: 0.3 },
      expectedSeverity: "critical",
      expectedCode: "core_hp_critical",
      expectedStep: "protect_core",
    },
    {
      name: "核心最近受损",
      patch: { coreRecentDamage: 25 },
      expectedSeverity: "high",
      expectedCode: "core_recently_damaged",
      expectedStep: "protect_core",
    },
    {
      name: "敌军逼近核心",
      patch: { nearestEnemyDistanceToCore: 10, enemiesNearCoreCount: 3 },
      expectedSeverity: "critical",
      expectedCode: "enemies_near_core_critical",
      expectedStep: "intercept_enemies_near_core",
    },
    {
      name: "严重断电导致关键防线掉线",
      patch: { powerGridBalance: -80, powerSatisfactionRatio: 0.2, criticalDefenseOffline: true },
      expectedSeverity: "critical",
      expectedCode: "power_outage_critical_defense",
      expectedStep: "restore_defense_power",
    },
    {
      name: "波次逼近且无有效炮塔",
      patch: { waveCountdownSeconds: 12, activeTurretCount: 0 },
      expectedSeverity: "high",
      expectedCode: "wave_imminent_no_turrets",
      expectedStep: "build_emergency_turrets",
    },
  ];

  for (const item of cases) {
    const guard = new EmergencyGuard();
    const task = sampleTask();
    const result = guard.step(calmSnapshot(item.patch), task);
    assert.equal(result.mode, "EMERGENCY_MODE", item.name);
    assert.equal(result.action, "entered_emergency", item.name);
    assert.equal(result.evaluation.severity, item.expectedSeverity, item.name);
    assert.ok(result.evaluation.reasonCodes.includes(item.expectedCode), item.name);
    assert.equal(result.stackDepth, 1, item.name);
    assert.equal(result.activeEmergency?.step, item.expectedStep, item.name);

    const [frame] = guard.getSuspendedStack();
    assert.equal(frame.taskId, task.taskId, item.name);
    assert.equal(frame.step, task.step, item.name);
    assert.equal(frame.stateSummaryHash, task.stateSummaryHash, item.name);
  }
});

test("单纯电力缺口无防御掉线仅上报 warning，不抢占任务", () => {
  const guard = new EmergencyGuard();
  const result = guard.step(
    calmSnapshot({ powerGridBalance: -15, powerSatisfactionRatio: 0.8, criticalDefenseOffline: false }),
    sampleTask(),
  );
  assert.equal(result.evaluation.severity, "warning");
  assert.equal(result.evaluation.shouldPreempt, false);
  assert.deepEqual(result.evaluation.reasonCodes, ["power_deficit_warning"]);
  assert.equal(result.mode, "NORMAL");
  assert.equal(result.stackDepth, 0);
});

test("同源重复威胁去重不重复压栈，更高严重度可继续压栈", () => {
  const guard = new EmergencyGuard();
  const first = guard.step(
    calmSnapshot({ tick: 101, nearestEnemyDistanceToCore: 20, enemiesNearCoreCount: 2 }),
    sampleTask(),
  );
  assert.equal(first.action, "entered_emergency");
  assert.equal(first.stackDepth, 1);

  const duplicate = guard.step(
    calmSnapshot({ tick: 102, nearestEnemyDistanceToCore: 19, enemiesNearCoreCount: 2 }),
    sampleTask(),
  );
  assert.equal(duplicate.action, "emergency_deduped");
  assert.equal(duplicate.stackDepth, 1);

  const escalated = guard.step(
    calmSnapshot({ tick: 103, coreHpRatio: 0.25, nearestEnemyDistanceToCore: 8, enemiesNearCoreCount: 6 }),
  );
  assert.equal(escalated.action, "escalated_emergency");
  assert.equal(escalated.stackDepth, 2);
  assert.equal(escalated.activeEmergency?.severity, "critical");
});

test("威胁单次消失不立即恢复，经连续确认后才安全出栈；中途复发重置防抖", () => {
  const guard = new EmergencyGuard({ recoveryConfirmTicks: 3 });
  const task = sampleTask();
  guard.step(calmSnapshot({ tick: 10, coreRecentDamage: 30 }), task);
  assert.equal(guard.getMode(), "EMERGENCY_MODE");

  const clear1 = guard.step(calmSnapshot({ tick: 11 }));
  assert.equal(clear1.mode, "RECOVERING");
  assert.equal(clear1.action, "recovering");
  assert.equal(clear1.recoveryStableCount, 1);
  assert.equal(clear1.restoredTask, null);
  assert.equal(clear1.stackDepth, 1);

  // 相同 tick 重复采样不得推进稳定确认计数
  const duplicateTick = guard.step(calmSnapshot({ tick: 11 }));
  assert.equal(duplicateTick.mode, "RECOVERING");
  assert.equal(duplicateTick.recoveryStableCount, 1);

  // 中途威胁复发，立即退回 EMERGENCY_MODE 并清空计数
  const relapse = guard.step(calmSnapshot({ tick: 12, coreRecentDamage: 12 }));
  assert.equal(relapse.mode, "EMERGENCY_MODE");
  assert.equal(relapse.action, "recovery_aborted");
  assert.equal(relapse.recoveryStableCount, 0);

  // 再次连续 3 次无威胁采样后安全出栈恢复
  const r1 = guard.step(calmSnapshot({ tick: 13 }));
  const r2 = guard.step(calmSnapshot({ tick: 14 }));
  assert.equal(r1.mode, "RECOVERING");
  assert.equal(r2.mode, "RECOVERING");
  assert.equal(r2.recoveryStableCount, 2);

  const r3 = guard.step(calmSnapshot({ tick: 15 }));
  assert.equal(r3.mode, "NORMAL");
  assert.equal(r3.action, "recovered_to_normal");
  assert.equal(r3.stackDepth, 0);
  assert.equal(r3.restoredTask?.taskId, task.taskId);
  assert.equal(r3.needsRecalibration, false);
  assert.equal(r3.reason, null);
});

test("恢复时 stateSummaryHash 变化保留恢复帧并显式标记需要重新校准", () => {
  const guard = new EmergencyGuard({ recoveryConfirmTicks: 2 });
  const task = sampleTask({ stateSummaryHash: "a".repeat(64) });
  guard.step(calmSnapshot({ tick: 20, coreHpRatio: 0.6 }), task);

  guard.step(calmSnapshot({ tick: 21, stateSummaryHash: "b".repeat(64) }));
  const recovered = guard.step(calmSnapshot({ tick: 22, stateSummaryHash: "b".repeat(64) }));

  assert.equal(recovered.action, "recovered_to_normal");
  assert.equal(recovered.mode, "NORMAL");
  assert.equal(recovered.restoredTask?.taskId, task.taskId);
  assert.equal(recovered.needsRecalibration, true);
  assert.equal(recovered.recalibrationRequired, true);
  assert.equal(recovered.reason, "state_summary_changed");
  assert.deepEqual(recovered.recalibrationReasons, ["state_summary_changed"]);
});

test("worldSessionId 切换立即清空旧挂起栈并阻止跨图恢复", () => {
  const guard = new EmergencyGuard({ recoveryConfirmTicks: 2 });
  guard.step(calmSnapshot({ tick: 1, coreHpRatio: 0.5 }), sampleTask());
  assert.equal(guard.getStackDepth(), 1);

  const switched = guard.step(
    calmSnapshot({
      worldSessionId: "world-session-beta",
      tick: 1,
      stateSummaryHash: "c".repeat(64),
    }),
  );
  assert.equal(switched.mode, "NORMAL");
  assert.equal(switched.action, "session_reset");
  assert.equal(switched.stackDepth, 0);
  assert.equal(switched.restoredTask, null);
  assert.equal(switched.clearedSuspendedCount, 1);
  assert.equal(switched.recalibrationRequired, true);
  assert.equal(switched.reason, "world_session_changed");
  assert.deepEqual(switched.recalibrationReasons, ["world_session_changed"]);
  assert.equal(guard.getWorldSessionId(), "world-session-beta");

  // 即使新会话本身处于高危状态，旧会话挂起帧也必须被清空且不得混入新会话栈中
  guard.step(calmSnapshot({ worldSessionId: "world-session-beta", tick: 2, coreHpRatio: 0.5 }), sampleTask({
    taskId: "beta-task",
    worldSessionId: "world-session-beta",
  }));
  const switchedHot = guard.step(
    calmSnapshot({
      worldSessionId: "world-session-gamma",
      tick: 1,
      coreHpRatio: 0.3,
    }),
  );
  assert.equal(switchedHot.mode, "EMERGENCY_MODE");
  assert.equal(switchedHot.clearedSuspendedCount, 1);
  assert.equal(switchedHot.stackDepth, 0);
  assert.equal(switchedHot.recalibrationRequired, true);
  assert.equal(switchedHot.reason, "world_session_changed");
});

test("快照往返序列化保持一致并拒绝版本不匹配或非法结构", () => {
  const guard = new EmergencyGuard({ recoveryConfirmTicks: 3 });
  guard.step(calmSnapshot({ tick: 50, coreRecentDamage: 18 }), sampleTask());
  guard.step(calmSnapshot({ tick: 51 }));

  const snapshot = guard.toSnapshot();
  assert.equal(snapshot.schemaVersion, EMERGENCY_GUARD_SCHEMA_VERSION);
  assert.equal(snapshot.mode, "RECOVERING");
  assert.equal(snapshot.recoveryStableCount, 1);

  const restored = EmergencyGuard.fromSnapshot(JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(restored.toSnapshot(), snapshot);

  const next = restored.step(calmSnapshot({ tick: 52 }));
  assert.equal(next.recoveryStableCount, 2);
  const done = restored.step(calmSnapshot({ tick: 53 }));
  assert.equal(done.action, "recovered_to_normal");
  assert.equal(done.restoredTask?.taskId, "task-expand-coal-1");

  const badVersion = parseEmergencyGuardSnapshot({ ...snapshot, schemaVersion: 99 });
  assert.equal(badVersion.ok, false);

  const badMode = parseEmergencyGuardSnapshot({ ...snapshot, mode: "UNKNOWN" });
  assert.equal(badMode.ok, false);

  const crossSession = parseEmergencyGuardSnapshot({
    ...snapshot,
    worldSessionId: "world-session-other",
  });
  assert.equal(crossSession.ok, false);

  assert.throws(
    () => EmergencyGuard.fromSnapshot({ ...snapshot, activeEmergency: null }),
    /无法恢复守卫快照/,
  );
});

test("挂起栈深度受 maxStackDepth 上限保护并淘汰最旧帧", () => {
  assert.ok(DEFAULT_EMERGENCY_GUARD_CONFIG.maxStackDepth >= 1);

  // 设置 triggerMinSeverity=warning 与 maxStackDepth=2，经 warning -> high -> critical 三级抢占触发淘汰
  const guard = new EmergencyGuard({
    triggerMinSeverity: "warning",
    maxStackDepth: 2,
  });

  const r1 = guard.step(
    calmSnapshot({ tick: 1, powerGridBalance: -15, powerSatisfactionRatio: 0.8 }),
    sampleTask({ taskId: "task-1" }),
  );
  assert.equal(r1.action, "entered_emergency");
  assert.equal(r1.stackDepth, 1);
  assert.equal(r1.stackEvicted, false);

  const r2 = guard.step(
    calmSnapshot({ tick: 2, coreRecentDamage: 10 }),
    sampleTask({ taskId: "task-2" }),
  );
  assert.equal(r2.action, "escalated_emergency");
  assert.equal(r2.stackDepth, 2);
  assert.equal(r2.stackEvicted, false);

  const r3 = guard.step(
    calmSnapshot({ tick: 3, coreHpRatio: 0.2 }),
    sampleTask({ taskId: "task-3" }),
  );
  assert.equal(r3.action, "escalated_emergency");
  assert.equal(r3.stackDepth, 2);
  assert.equal(r3.stackEvicted, true);
  assert.equal(guard.getEvictedFrameCount(), 1);
  assert.deepEqual(
    guard.getSuspendedStack().map((frame) => frame.taskId),
    ["task-2", "task-3"],
  );
});

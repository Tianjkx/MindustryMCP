import assert from "node:assert/strict";
import test from "node:test";
import {
  EPISODE_MANAGER_SCHEMA_VERSION,
  EPISODE_TRIGGERS,
  EpisodeManager,
  isValidEpisodeTrigger,
  parseEpisodeManagerSnapshot,
} from "../dist/episodeManager.js";
import {
  SKILL_LIFECYCLE_SCHEMA_VERSION,
  SKILL_STATES,
  SkillLifecycleManager,
  evaluateFormalPromotion,
  evaluateVerifiedPromotion,
  isValidSkillState,
  parseSkillLifecycleSnapshot,
} from "../dist/skillLifecycle.js";

function makeEvidence(overrides = {}) {
  return {
    evidenceId: "ev-1",
    source: "independent_repro",
    toolProfile: "atomic",
    outcome: "ACCEPTED",
    humanGuided: false,
    godMode: false,
    mapKey: "groundZero",
    worldSessionId: "world-s1",
    recordedAt: "2026-12-28T10:00:00.000Z",
    ...overrides,
  };
}

// ============================================================
// EpisodeManager 测试
// ============================================================

test("EpisodeManager 接受全部 5 类合法触发原因并生成完整记录字段", () => {
  assert.deepEqual([...EPISODE_TRIGGERS], [
    "objective_acceptance",
    "failure",
    "emergency_event",
    "human_correction",
    "wave_or_sector_end",
  ]);

  const manager = new EpisodeManager({ defaultCooldownMs: 1_000, maxEpisodesPerSession: 10 });
  const baseMs = 1_700_000_000_000;

  for (let i = 0; i < EPISODE_TRIGGERS.length; i++) {
    const trigger = EPISODE_TRIGGERS[i];
    assert.equal(isValidEpisodeTrigger(trigger), true);

    const res = manager.recordReflection({
      worldSessionId: "ws-01",
      toolProfile: i === 0 ? "atomic" : i === 1 ? "computed" : "macro",
      trigger,
      summary: `触发测试：${trigger}`,
      linkedGoalId: i % 2 === 0 ? `goal-${i}` : null,
      nowMs: baseMs + i * 100,
    });
    assert.equal(res.accepted, true);
    assert.equal(res.reasonCode, null);
    assert.equal(res.retryAfterMs, 0);
    assert.equal(res.record.schemaVersion, EPISODE_MANAGER_SCHEMA_VERSION);
    assert.equal(res.record.episodeId, `ep-${String(i + 1).padStart(4, "0")}`);
    assert.equal(res.record.worldSessionId, "ws-01");
    assert.equal(res.record.trigger, trigger);
    assert.equal(res.record.summary, `触发测试：${trigger}`);
    assert.equal(res.record.linkedGoalId, i % 2 === 0 ? `goal-${i}` : null);
    assert.ok(res.record.createdAt.length > 0);
  }

  assert.equal(manager.getCount("ws-01"), 5);
});

test("EpisodeManager 节流拒绝普通步进及非法触发，且不推进序号", () => {
  const manager = new EpisodeManager({ defaultCooldownMs: 0 });
  const invalidTriggers = ["step", "routine_step", "tool_call", "heartbeat", "", "unknown"];

  for (const trigger of invalidTriggers) {
    assert.equal(isValidEpisodeTrigger(trigger), false);
    const res = manager.recordReflection({
      worldSessionId: "ws-01",
      toolProfile: "atomic",
      trigger,
      summary: "普通步进不应触发反思",
      nowMs: 1_000,
    });
    assert.equal(res.accepted, false);
    assert.equal(res.record, null);
    assert.equal(res.reasonCode, "INVALID_TRIGGER");
  }

  assert.equal(manager.getCount(), 0);
  const valid = manager.recordReflection({
    worldSessionId: "ws-01",
    toolProfile: "atomic",
    trigger: "failure",
    summary: "首次合法记录应仍为 ep-0001",
    nowMs: 2_000,
  });
  assert.equal(valid.accepted, true);
  assert.equal(valid.record.episodeId, "ep-0001");
});

test("EpisodeManager 严格执行每类冷却间隔、时钟回拨保护、单局上限与单类上限", () => {
  const manager = new EpisodeManager({
    maxEpisodesPerSession: 4,
    cooldownMsByTrigger: {
      failure: 5_000,
      emergency_event: 2_000,
      human_correction: 0,
    },
    maxPerTrigger: {
      emergency_event: 1,
    },
  });

  // 首次 failure 通过
  assert.equal(
    manager.recordReflection({
      worldSessionId: "ws-a",
      toolProfile: "atomic",
      trigger: "failure",
      summary: "钻头无输出",
      nowMs: 10_000,
    }).accepted,
    true,
  );

  // 冷却未过拒绝（同会话同类别）
  const cooling = manager.recordReflection({
    worldSessionId: "ws-a",
    toolProfile: "atomic",
    trigger: "failure",
    summary: "再次失败",
    nowMs: 13_000,
  });
  assert.equal(cooling.accepted, false);
  assert.equal(cooling.reasonCode, "COOLDOWN_ACTIVE");
  assert.equal(cooling.retryAfterMs, 2_000);

  // 时钟回拨亦视为冷却中，防绕过
  const rollback = manager.recordReflection({
    worldSessionId: "ws-a",
    toolProfile: "atomic",
    trigger: "failure",
    summary: "时钟回拨测试",
    nowMs: 8_000,
  });
  assert.equal(rollback.accepted, false);
  assert.equal(rollback.reasonCode, "COOLDOWN_ACTIVE");
  assert.equal(rollback.retryAfterMs, 5_000);

  // 不同会话不受 ws-a 冷却影响
  assert.equal(
    manager.recordReflection({
      worldSessionId: "ws-b",
      toolProfile: "atomic",
      trigger: "failure",
      summary: "独立会话失败",
      nowMs: 11_000,
    }).accepted,
    true,
  );

  // emergency_event 单类上限为 1
  assert.equal(
    manager.recordReflection({
      worldSessionId: "ws-a",
      toolProfile: "atomic",
      trigger: "emergency_event",
      summary: "第 1 次紧急事件",
      nowMs: 10_500,
    }).accepted,
    true,
  );
  const triggerCap = manager.recordReflection({
    worldSessionId: "ws-a",
    toolProfile: "atomic",
    trigger: "emergency_event",
    summary: "第 2 次紧急事件",
    nowMs: 20_000,
  });
  assert.equal(triggerCap.accepted, false);
  assert.equal(triggerCap.reasonCode, "TRIGGER_LIMIT_REACHED");

  // 冷却过后 failure 允许写入（ws-a 第 3 条）
  assert.equal(
    manager.recordReflection({
      worldSessionId: "ws-a",
      toolProfile: "atomic",
      trigger: "failure",
      summary: "冷却后失败",
      nowMs: 15_000,
    }).accepted,
    true,
  );

  // human_correction 无冷却（ws-a 第 4 条，达到全局上限）
  assert.equal(
    manager.recordReflection({
      worldSessionId: "ws-a",
      toolProfile: "atomic",
      trigger: "human_correction",
      summary: "人类纠偏",
      nowMs: 15_000,
    }).accepted,
    true,
  );

  // 第 5 条触发全局上限
  const sessionCap = manager.recordReflection({
    worldSessionId: "ws-a",
    toolProfile: "atomic",
    trigger: "human_correction",
    summary: "超出单局上限",
    nowMs: 15_100,
  });
  assert.equal(sessionCap.accepted, false);
  assert.equal(sessionCap.reasonCode, "SESSION_LIMIT_REACHED");
});

test("EpisodeManager 快照序列化与反序列化保留记录、序号与冷却状态", () => {
  const original = new EpisodeManager({
    maxEpisodesPerSession: 5,
    cooldownMsByTrigger: { objective_acceptance: 10_000 },
  });
  const first = original.recordReflection({
    worldSessionId: "ws-snap",
    toolProfile: "computed",
    trigger: "objective_acceptance",
    summary: "完成采矿工程验收",
    linkedGoalId: "goal-mine-1",
    nowMs: 50_000,
  });
  assert.equal(first.accepted, true);

  const snapshotJson = JSON.stringify(original.toSnapshot());
  const parsedObj = JSON.parse(snapshotJson);
  assert.equal(parseEpisodeManagerSnapshot(parsedObj).ok, true);

  const restored = EpisodeManager.fromSnapshot(parsedObj);
  assert.equal(restored.getCount("ws-snap"), 1);
  assert.deepEqual(restored.getEpisodes("ws-snap"), original.getEpisodes("ws-snap"));

  // 恢复后冷却期仍生效
  const blocked = restored.recordReflection({
    worldSessionId: "ws-snap",
    toolProfile: "computed",
    trigger: "objective_acceptance",
    summary: "恢复后冷却期内重试",
    nowMs: 55_000,
  });
  assert.equal(blocked.accepted, false);
  assert.equal(blocked.reasonCode, "COOLDOWN_ACTIVE");

  // 冷却过后序号继续顺延为 ep-0002
  const second = restored.recordReflection({
    worldSessionId: "ws-snap",
    toolProfile: "computed",
    trigger: "objective_acceptance",
    summary: "恢复后冷却期满",
    nowMs: 60_000,
  });
  assert.equal(second.accepted, true);
  assert.equal(second.record.episodeId, "ep-0002");

  // 非法快照校验拒绝
  assert.equal(parseEpisodeManagerSnapshot({ schemaVersion: 99 }).ok, false);
  assert.equal(
    parseEpisodeManagerSnapshot({
      ...parsedObj,
      episodes: [{ ...parsedObj.episodes[0], trigger: "step" }],
    }).ok,
    false,
  );
  assert.throws(() => EpisodeManager.fromSnapshot({ bad: true }), /INVALID_EPISODE_SNAPSHOT/);
});

// ============================================================
// SkillLifecycleManager 测试
// ============================================================

test("SkillLifecycleManager 覆盖 5 标准状态完整闭环跃迁与修订周期重置", () => {
  assert.deepEqual([...SKILL_STATES], [
    "candidate",
    "verified",
    "formal",
    "needs_revision",
    "deprecated",
  ]);
  for (const s of SKILL_STATES) {
    assert.equal(isValidSkillState(s), true);
  }
  assert.equal(isValidSkillState("draft"), false);

  const manager = new SkillLifecycleManager();
  const reg = manager.registerSkill({
    skillId: "MINING-001",
    title: "双排夹走廊梳状采矿",
    toolProfile: "atomic",
    originSessionId: "session-origin",
    createdAt: "2026-12-28T09:00:00.000Z",
  });
  assert.equal(reg.ok, true);
  assert.equal(reg.skill.state, "candidate");

  // 1 次无人类指导、同 toolProfile、客观 ACCEPTED 独立复现 -> verified
  assert.equal(
    manager.recordEvidence(
      "MINING-001",
      makeEvidence({
        evidenceId: "ev-repro-1",
        source: "independent_repro",
        mapKey: "groundZero",
        topologyKey: "narrow-ridge",
        worldSessionId: "session-1",
      }),
    ).ok,
    true,
  );
  const toVerified = manager.transition("MINING-001", "verified", {
    reason: "首次独立复现通过",
    at: "2026-12-28T09:30:00.000Z",
  });
  assert.equal(toVerified.ok, true);
  assert.equal(toVerified.skill.state, "verified");

  // 第 2 个不同地形（同地图不同拓扑形状）+ 新会话盲测 -> formal
  assert.equal(
    manager.recordEvidence(
      "MINING-001",
      makeEvidence({
        evidenceId: "ev-cross-1",
        source: "cross_session",
        mapKey: "groundZero",
        topologyKey: "open-basin",
        worldSessionId: "session-2",
        recordedAt: "2026-12-28T10:30:00.000Z",
      }),
    ).ok,
    true,
  );
  const toFormal = manager.transition("MINING-001", "formal", {
    reason: "两地形及新会话盲测通过",
    at: "2026-12-28T11:00:00.000Z",
  });
  assert.equal(toFormal.ok, true);
  assert.equal(toFormal.skill.state, "formal");

  // formal -> needs_revision（缺 counterexampleId 必拒）
  const revMissing = manager.transition("MINING-001", "needs_revision", {
    reason: "发现反例",
  });
  assert.equal(revMissing.ok, false);
  assert.equal(revMissing.errorCode, "COUNTEREXAMPLE_REQUIRED");

  const toRevision = manager.transition("MINING-001", "needs_revision", {
    counterexampleId: "EXP-FAIL-001",
    reason: "供弹钻头建在防线外",
    at: "2026-12-28T12:00:00.000Z",
  });
  assert.equal(toRevision.ok, true);
  assert.equal(toRevision.skill.state, "needs_revision");
  assert.equal(toRevision.skill.counterexampleId, "EXP-FAIL-001");

  // needs_revision 严禁直跳 verified 或 formal
  assert.equal(manager.transition("MINING-001", "verified").errorCode, "INVALID_TRANSITION");
  assert.equal(manager.transition("MINING-001", "formal").errorCode, "INVALID_TRANSITION");

  // needs_revision -> candidate 后开启新验证周期，旧证据不能直接躺赢升格
  const backToCandidate = manager.transition("MINING-001", "candidate", {
    reason: "修订完成，等待新周期复现",
    at: "2026-12-28T13:00:00.000Z",
  });
  assert.equal(backToCandidate.ok, true);
  assert.equal(backToCandidate.skill.state, "candidate");
  assert.equal(backToCandidate.skill.evidenceEpochStart, 2);

  const reuseOld = manager.transition("MINING-001", "verified");
  assert.equal(reuseOld.ok, false);
  assert.equal(reuseOld.errorCode, "MISSING_INDEPENDENT_REPRO");

  // 新周期重新复现 -> verified -> deprecated（缺 supersededBy 必拒）
  assert.equal(
    manager.recordEvidence(
      "MINING-001",
      makeEvidence({
        evidenceId: "ev-repro-2",
        source: "independent_repro",
        mapKey: "frozenForest",
        worldSessionId: "session-3",
        recordedAt: "2026-12-28T14:00:00.000Z",
      }),
    ).ok,
    true,
  );
  assert.equal(manager.transition("MINING-001", "verified").ok, true);

  const depMissing = manager.transition("MINING-001", "deprecated", { reason: "升级新版" });
  assert.equal(depMissing.ok, false);
  assert.equal(depMissing.errorCode, "SUPERSEDED_BY_REQUIRED");

  const toDeprecated = manager.transition("MINING-001", "deprecated", {
    supersededBy: "MINING-002",
    reason: "由新版替代",
    at: "2026-12-28T15:00:00.000Z",
  });
  assert.equal(toDeprecated.ok, true);
  assert.equal(toDeprecated.skill.state, "deprecated");
  assert.equal(toDeprecated.skill.supersededBy, "MINING-002");

  // deprecated 为终态，不可逆转
  const revive = manager.transition("MINING-001", "candidate");
  assert.equal(revive.ok, false);
  assert.equal(revive.errorCode, "TERMINAL_STATE_IMMUTABLE");
});

test("SkillLifecycleManager 严禁人类指导跳级、跨 toolProfile 混算与 godMode=true 证据", () => {
  const manager = new SkillLifecycleManager();
  manager.registerSkill({
    skillId: "DEF-001",
    title: "漏斗墙与防线选址",
    toolProfile: "atomic",
    originSessionId: "teach-01",
  });

  // 教学/人类指导证据允许存档记录，但不能升 verified 也不能跳级 formal
  assert.equal(
    manager.recordEvidence(
      "DEF-001",
      makeEvidence({
        evidenceId: "ev-teach",
        source: "teaching_practice",
        humanGuided: true,
        mapKey: "groundZero",
        worldSessionId: "teach-01",
      }),
    ).ok,
    true,
  );
  assert.equal(manager.transition("DEF-001", "verified").errorCode, "MISSING_INDEPENDENT_REPRO");
  assert.equal(manager.transition("DEF-001", "formal").errorCode, "INVALID_TRANSITION");

  // godMode=true 证据硬拒绝
  const godRes = manager.recordEvidence(
    "DEF-001",
    makeEvidence({
      evidenceId: "ev-god",
      source: "independent_repro",
      godMode: true,
      mapKey: "groundZero",
      worldSessionId: "s-god",
    }),
  );
  assert.equal(godRes.ok, false);
  assert.equal(godRes.errorCode, "GOD_MODE_EVIDENCE_FORBIDDEN");

  // 跨 toolProfile 混算硬拒绝
  const crossProfile = manager.recordEvidence(
    "DEF-001",
    makeEvidence({
      evidenceId: "ev-macro",
      source: "independent_repro",
      toolProfile: "macro",
      mapKey: "groundZero",
      worldSessionId: "s-macro",
    }),
  );
  assert.equal(crossProfile.ok, false);
  assert.equal(crossProfile.errorCode, "TOOL_PROFILE_MISMATCH");

  // 纯函数二次硬过滤同样拒绝 godMode / 跨 toolProfile / humanGuided / 非 ACCEPTED 证据
  const dirtySet = [
    makeEvidence({ evidenceId: "d1", godMode: true }),
    makeEvidence({ evidenceId: "d2", toolProfile: "computed" }),
    makeEvidence({ evidenceId: "d3", humanGuided: true }),
    makeEvidence({ evidenceId: "d4", outcome: "FAILED" }),
  ];
  assert.equal(evaluateVerifiedPromotion(dirtySet, "atomic").eligible, false);
  assert.equal(
    evaluateFormalPromotion(
      [
        ...dirtySet,
        makeEvidence({
          evidenceId: "d5",
          source: "cross_session",
          mapKey: "frozenForest",
          worldSessionId: "s-new",
          godMode: true,
        }),
      ],
      "atomic",
    ).eligible,
    false,
  );
});

test("SkillLifecycleManager 缺新会话盲测、同会话伪盲测或仅单地形时拒升 formal", () => {
  // 场景 A：2 个不同地形，但缺乏 cross_session 盲测
  const m1 = new SkillLifecycleManager();
  m1.registerSkill({ skillId: "S-A", title: "技能 A", toolProfile: "computed" });
  m1.recordEvidence(
    "S-A",
    makeEvidence({
      evidenceId: "a1",
      toolProfile: "computed",
      source: "independent_repro",
      mapKey: "groundZero",
      worldSessionId: "w1",
    }),
  );
  assert.equal(m1.transition("S-A", "verified").ok, true);
  m1.recordEvidence(
    "S-A",
    makeEvidence({
      evidenceId: "a2",
      toolProfile: "computed",
      source: "novel_env",
      mapKey: "frozenForest",
      worldSessionId: "w2",
    }),
  );
  const noBlind = m1.transition("S-A", "formal");
  assert.equal(noBlind.ok, false);
  assert.equal(noBlind.errorCode, "MISSING_CROSS_SESSION_BLIND_TEST");

  // 场景 B：2 个不同地形 + cross_session，但与已有会话和创建会话均相同（伪造盲测）
  const m2 = new SkillLifecycleManager();
  m2.registerSkill({
    skillId: "S-B",
    title: "技能 B",
    toolProfile: "atomic",
    originSessionId: "same-session",
  });
  m2.recordEvidence(
    "S-B",
    makeEvidence({
      evidenceId: "b1",
      source: "independent_repro",
      mapKey: "groundZero",
      worldSessionId: "same-session",
    }),
  );
  assert.equal(m2.transition("S-B", "verified").ok, true);
  m2.recordEvidence(
    "S-B",
    makeEvidence({
      evidenceId: "b2",
      source: "cross_session",
      mapKey: "frozenForest",
      worldSessionId: "same-session",
    }),
  );
  const sameSession = m2.transition("S-B", "formal");
  assert.equal(sameSession.ok, false);
  assert.equal(sameSession.errorCode, "CROSS_SESSION_SAME_SESSION");

  // 场景 C：有新会话盲测但只有 1 个地形/形状
  const m3 = new SkillLifecycleManager();
  m3.registerSkill({ skillId: "S-C", title: "技能 C", toolProfile: "atomic" });
  m3.recordEvidence(
    "S-C",
    makeEvidence({
      evidenceId: "c1",
      source: "independent_repro",
      mapKey: "groundZero",
      worldSessionId: "s1",
    }),
  );
  assert.equal(m3.transition("S-C", "verified").ok, true);
  m3.recordEvidence(
    "S-C",
    makeEvidence({
      evidenceId: "c2",
      source: "cross_session",
      mapKey: "groundZero",
      worldSessionId: "s2",
    }),
  );
  const singleTerrain = m3.transition("S-C", "formal");
  assert.equal(singleTerrain.ok, false);
  assert.equal(singleTerrain.errorCode, "INSUFFICIENT_DISTINCT_TERRAINS");
});

test("SkillLifecycleManager 快照往返与防篡改门禁复核", () => {
  const manager = new SkillLifecycleManager();
  manager.registerSkill({
    skillId: "PWR-001",
    title: "燃烧发电网",
    toolProfile: "atomic",
    originSessionId: "s-origin",
  });
  manager.recordEvidence(
    "PWR-001",
    makeEvidence({
      evidenceId: "p1",
      source: "independent_repro",
      mapKey: "groundZero",
      worldSessionId: "s1",
    }),
  );
  assert.equal(manager.transition("PWR-001", "verified").ok, true);
  manager.recordEvidence(
    "PWR-001",
    makeEvidence({
      evidenceId: "p2",
      source: "cross_session",
      mapKey: "frozenForest",
      worldSessionId: "s1",
      sessionId: "run-2",
    }),
  );
  assert.equal(manager.transition("PWR-001", "formal").ok, true);

  const raw = JSON.parse(JSON.stringify(manager.toSnapshot()));
  assert.equal(raw.schemaVersion, SKILL_LIFECYCLE_SCHEMA_VERSION);
  assert.equal(parseSkillLifecycleSnapshot(raw).ok, true);

  const restored = SkillLifecycleManager.fromSnapshot(raw);
  assert.deepEqual(restored.getSkill("PWR-001"), manager.getSkill("PWR-001"));

  // 篡改快照试图伪造 formal（去掉盲测证据）-> 拒绝
  const forgedFormal = structuredClone(raw);
  forgedFormal.skills[0].evidences = [forgedFormal.skills[0].evidences[0]];
  assert.equal(parseSkillLifecycleSnapshot(forgedFormal).ok, false);

  // 篡改快照伪造 needs_revision 但缺少 counterexampleId -> 拒绝
  const forgedRevision = structuredClone(raw);
  forgedRevision.skills[0].state = "needs_revision";
  forgedRevision.skills[0].counterexampleId = null;
  assert.equal(parseSkillLifecycleSnapshot(forgedRevision).ok, false);

  // 篡改快照伪造 deprecated 但缺少 supersededBy -> 拒绝
  const forgedDeprecated = structuredClone(raw);
  forgedDeprecated.skills[0].state = "deprecated";
  forgedDeprecated.skills[0].supersededBy = null;
  assert.equal(parseSkillLifecycleSnapshot(forgedDeprecated).ok, false);

  assert.throws(
    () => SkillLifecycleManager.fromSnapshot(forgedFormal),
    /INVALID_SKILL_LIFECYCLE_SNAPSHOT/,
  );
});

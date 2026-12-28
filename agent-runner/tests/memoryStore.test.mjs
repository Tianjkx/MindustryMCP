import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { MemoryStore, hashStateSummary } from "../dist/memoryStore.js";

async function createTempStore() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "mindustry-memory-store-"));
  const filePath = path.join(directory, "checkpoint.json");
  return {
    directory,
    filePath,
    store: new MemoryStore(filePath),
  };
}

function checkpointInput() {
  return {
    worldSessionId: "world-session-a",
    stateSummary: { sectorId: 64, wave: 7, inventory: { copper: 120 } },
    goals: [{ id: "goal-1", description: "恢复煤炭供应", status: "in_progress" }],
    recentEventSummaries: ["机械钻头已放置并完成核验"],
    verifiedMemories: [
      {
        content: "当前煤矿区域有两台机械钻头正常运行",
        source: "现场状态核验",
        verifiedAt: "2026-12-28T00:00:00.000Z",
      },
    ],
  };
}

test("保存后由新实例完整恢复检查点", async () => {
  const fixture = await createTempStore();
  try {
    const input = checkpointInput();
    const saved = await fixture.store.saveCheckpoint(input);
    const restored = await new MemoryStore(fixture.filePath).loadCheckpoint({
      worldSessionId: input.worldSessionId,
      stateSummary: input.stateSummary,
    });

    assert.equal(restored.status, "ok");
    if (restored.status !== "ok") return;
    assert.equal(restored.needsRecalibration, false);
    assert.equal(restored.checkpoint.schemaVersion, 1);
    assert.equal(restored.checkpoint.worldSessionId, input.worldSessionId);
    assert.equal(restored.checkpoint.stateSummaryHash, hashStateSummary(input.stateSummary));
    assert.deepEqual(restored.checkpoint.goals, input.goals);
    assert.deepEqual(restored.checkpoint.recentEventSummaries, input.recentEventSummaries);
    assert.deepEqual(restored.checkpoint.verifiedMemories, input.verifiedMemories);
    assert.match(saved.integritySha256, /^[a-f0-9]{64}$/);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("坏 JSON 与被篡改的完整性摘要都拒绝恢复", async () => {
  const fixture = await createTempStore();
  try {
    await writeFile(fixture.filePath, "{坏 JSON", "utf8");
    const malformed = await fixture.store.loadCheckpoint();
    assert.equal(malformed.status, "invalid");
    assert.equal(malformed.checkpoint, null);

    await fixture.store.saveCheckpoint(checkpointInput());
    const parsed = JSON.parse(await readFile(fixture.filePath, "utf8"));
    parsed.integritySha256 = "0".repeat(64);
    await writeFile(fixture.filePath, `${JSON.stringify(parsed)}\n`, "utf8");
    const tampered = await fixture.store.loadCheckpoint();
    assert.equal(tampered.status, "invalid");
    assert.equal(tampered.checkpoint, null);
    if (tampered.status === "invalid") assert.match(tampered.reason, /完整性摘要不匹配/);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("世界会话或状态摘要变化时显式要求重新校准", async () => {
  const fixture = await createTempStore();
  try {
    const input = checkpointInput();
    await fixture.store.saveCheckpoint(input);

    const changedSession = await fixture.store.loadCheckpoint({
      worldSessionId: "world-session-b",
      stateSummary: input.stateSummary,
    });
    assert.equal(changedSession.status, "ok");
    if (changedSession.status === "ok") {
      assert.equal(changedSession.needsRecalibration, true);
      assert.deepEqual(changedSession.recalibrationReasons, ["world_session_changed"]);
    }

    const changedState = await fixture.store.loadCheckpoint({
      worldSessionId: input.worldSessionId,
      stateSummary: { sectorId: 64, wave: 8, inventory: { copper: 120 } },
    });
    assert.equal(changedState.status, "ok");
    if (changedState.status === "ok") {
      assert.equal(changedState.needsRecalibration, true);
      assert.deepEqual(changedState.recalibrationReasons, ["state_summary_changed"]);
    }
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("追加已验证记忆并可清理单个检查点", async () => {
  const fixture = await createTempStore();
  try {
    const input = checkpointInput();
    await fixture.store.saveCheckpoint(input);
    const appended = await fixture.store.appendFact(
      {
        content: "核心库存包含 120 铜",
        source: "核心库存读数",
        verifiedAt: "2026-12-28T00:01:00.000Z",
      },
      { worldSessionId: input.worldSessionId, stateSummary: input.stateSummary },
    );
    assert.equal(appended.status, "appended");
    if (appended.status === "appended") assert.equal(appended.checkpoint.verifiedMemories.length, 2);

    await fixture.store.clearForTest();
    const cleared = await new MemoryStore(fixture.filePath).loadCheckpoint();
    assert.equal(cleared.status, "missing");
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

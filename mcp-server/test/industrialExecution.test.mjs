import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { BridgeRpcError } from "../dist/bridgeClient.js";
import { reachedIndustrialBoundary, runIndustrialAction } from "../dist/planning/industrialExecution.js";
import { fileURLToPath } from "node:url";
import test from "node:test";

const cliPath = fileURLToPath(new URL("../../scripts/run-l2-planner.mjs", import.meta.url));
const rate = (numerator, denominator = 1) => ({ numerator, denominator, unit: "item/s" });
const cases = (a, b) => [rate(1), rate(1), rate(16, 30), rate(36, 30), rate(300239975158033)]
  .map(exactTargetRate => ({ start: a, end: b, exactTargetRate }));

function cli(action, input, ...args) {
  const result = spawnSync(process.execPath, [cliPath, "--industrial", action, "--fixture", "-", ...args],
    { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, MINDUSTRY_MCP_BRIDGE_FILE: "" } });
  assert.equal(result.stderr, "");
  return { status: result.status, ...JSON.parse(result.stdout) };
}

test("实际 CLI 按 binary64 原值和有理数计算，跨安全整数仍保留十进制字符串", () => {
  const response = cli("thresholds", [...cases(1200.25, 3000.25), ...cases(0, 1802), ...cases(1200.3, 3000.3)]);
  assert.equal(response.status, 0, JSON.stringify(response.error));
  assert.deepEqual(response.result.slice(0, 10), ["30", "30", "16", "36", "9007199254740990",
    "31", "31", "17", "37", "9017207253912925"]);
  assert.deepEqual(response.result.slice(10, 14), ["31", "31", "17", "37"]);
});

test("实际 CLI 拒绝略短窗、超长窗和不安全的数值型分子", () => {
  for (const input of [cases(1200.2, 3000.2), cases(0, 1806),
    [{ start: 0, end: 1800, exactTargetRate: rate(2 ** 53) }]]) {
    const result = cli("thresholds", input);
    assert.equal(result.status, 2);
    assert.equal(result.error.code, "INVALID_WINDOW");
  }
});

test("工业入口默认离线，缺明确授权、旧预检或预留钻位均不能发送", () => {
  for (const action of ["confirm", "execute", "start-meter", "stop-meter"]) {
    const result = cli(action, { schemaVersion: 2, canPlace: true, previewOnly: true, executable: false });
    assert.equal(result.status, 2);
    assert.equal(result.error.code, "LIVE_AUTHORIZATION_REQUIRED");
  }
  const result = cli("preview", { schemaVersion: 2, reservedDrills: [{}], canPlace: true, executable: false });
  assert.equal(result.status, 2);
  assert.equal(result.error.code, "INVALID_INDUSTRIAL_INPUT");
});

test("比较器按两个端点的精确差独立判定四条共享向量", () => {
  assert.equal(reachedIndustrialBoundary(0.1, 1200.1, 1200), false);
  assert.equal(reachedIndustrialBoundary(1200.2, 3000.2, 1800), false);
  assert.equal(reachedIndustrialBoundary(1200.3, 3000.3, 1800), true);
  assert.equal(reachedIndustrialBoundary(1200.25, 3000.25, 1800), true);
});

const bounded = value => ({ kind: "bounded", value });
const copperJob = {
  projectId: "native-copper", planVersion: 1, bounds: { x: 0, y: 0, width: 16, height: 12 }, core: { x: 12, y: 5 },
  targets: [{ id: "copper", resourceId: "item:copper", targetRate: rate(1, 2), coreFacilityId: "core",
    allowedDrillBlockIds: ["pneumatic-drill"] }],
  maxAdditionalFootprintTiles: bounded(80),
  materialBudgets: ["item:copper", "item:graphite"].map(materialId => ({ materialId, limit: bounded(100) })),
};
const info = { path: "private-path", info: { host: "127.0.0.1", port: 9123, token: "private-value",
  headless: false, godMode: false, pid: 42, version: "release build 160.9", number: 8, build: 160, startedAt: "test",
  dataDir: "private-directory" } };
const live = { live: true };
const reason = code => e => e.code === code;

test("CLI 帮助的输入示例可解析，非法参数、重复授权与离线 V2 不能发现 Bridge", () => {
  const help = spawnSync(process.execPath, [cliPath, "--industrial", "help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  const { example, commands, notes } = JSON.parse(help.stdout).result;
  assert.ok(commands.length >= 9);
  assert.ok(notes.some(note => note.includes("最新完整回包") && note.includes("status") && note.includes("retryAllowed=false")));
  assert.equal(cli("preview", example, "--live").error.code, "EXPLICIT_BRIDGE_REQUIRED");
  for (const flags of [["--live", "--live"], ["--segment", "1"], ["--confirm", "0"], ["--benchmark"]]) {
    assert.equal(cli("preview", example, ...flags).error.code, "INVALID_ARGUMENT");
  }
  assert.equal(cli("preview", { ...example, snapshot: { schemaVersion: 2 } }, "--live").error.code,
    "OFFLINE_INPUT_FORBIDDEN");
  for (const action of ["execute", "confirm"]) {
    const d = readyJoint();
    const args = action === "execute" ? ["--segment", "0"] : [];
    const wrong = cli(action, d, "--live", "--confirm", "f".repeat(64), ...args);
    assert.equal(wrong.error.code, "CONFIRMATION_REQUIRED");
  }
});

test("非回环、非拟真、无会话、身份漂移及含路径的错误全部拒收且无凭据输出", async () => {
  for (const fault of ["host", "godMode", "headless", "session", "changed", "failure"]) {
    const identity = structuredClone(info);
    if (["host", "godMode", "headless"].includes(fault)) identity.info[fault] = fault === "host" ? "example.invalid" : true;
    let calls = 0;
    const transport = {
      async discoverBridgeInfo() { return identity; },
      async callWithEnvelope() {
        calls++;
        if (fault === "changed") identity.info.pid++;
        if (fault === "failure") throw new BridgeRpcError("BRIDGE_NOT_FOUND", "private-value private-path");
        return { result: {}, session: fault === "session" ? null
          : { worldSessionId: "fixture", tick: 0, sectorId: null, timestamp: "time" } };
      },
    };
    await assert.rejects(runIndustrialAction("preview", copperJob, live, transport), e => {
      assert.doesNotMatch(String(e), /private-/);
      return ["UNSAFE_BRIDGE", "BRIDGE_IDENTITY_CHANGED", "INVALID_SESSION", "BRIDGE_NOT_FOUND"].includes(e.code);
    });
    assert.equal(calls, ["host", "godMode", "headless"].includes(fault) ? 0 : 1);
  }
});

// 指定已编译自检的 classpath 时，连通官方原生格子、实际 Java 分发器和生产 TS 入口。无网络或磁盘存档。
if (process.env.MINDUSTRY_EXECUTION_TEST_CP) test("原生跨语言回执、丢包对账、已建段重查和双模式计量", async () => {
  const child = spawn("java", ["-cp", process.env.MINDUSTRY_EXECUTION_TEST_CP,
    "mindustrymcp.IndustrialExecutionSelfCheck", "--wire"], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let drop = false;
  const calls = [];
  const bridge = {
    async discoverBridgeInfo() { return info; },
    async callWithEnvelope(method, params) {
      calls.push(method);
      child.stdin.write(JSON.stringify({ method, params }) + "\n");
      const line = await lines.next();
      assert.ok(!line.done, "Java 自检进程提前退出");
      const reply = JSON.parse(line.value);
      assert.ok(reply.ok, JSON.stringify(reply.error));
      if (drop && method === "l2_planning.execute_industrial_segment") {
        drop = false;
        throw new BridgeRpcError("CONNECTION_LOST", "lost");
      }
      return reply;
    },
  };
  try {
    const run = (action, input, options = {}) => runIndustrialAction(action, input, { ...live, ...options }, bridge);
    const benchmark = structuredClone(copperJob);
    benchmark.targets[0].targetRate = rate(1);
    const impossible = structuredClone(benchmark);
    impossible.targets[0].targetRate = rate(2);
    const noPlan = await run("preview", impossible);
    assert.equal(noPlan.executable, false);
    assert.equal(noPlan.queuedCount, 0);
    assert.ok(!calls.includes("l2_planning.preview_industrial"));
    const preview = await run("preview", benchmark);
    assert.ok(preview.executable, JSON.stringify(preview.review.issues));
    for (const [i, link] of preview.plan.layout.links.entries()) {
      const source = preview.plan.sources.find(s => s.facilityId === link.fromFacilityId);
      if (source) assert.ok(preview.plan.flowRates[i] <= source.dominantItems * 60 / source.cycleTicks);
    }
    const offline = await runIndustrialAction("preview", { ...benchmark, snapshot: preview.review.snapshot });
    assert.equal(offline.executable, false);
    assert.equal(offline.review.bestCandidate.candidateId, preview.plan.candidateId);
    assert.equal(offline.planDigest, undefined);
    assert.equal(preview.receipt.status, "PREVIEW");
    assert.doesNotMatch(JSON.stringify(preview), /private-/);
    const signed = { confirmationDigest: preview.planDigest };
    await assert.rejects(run("confirm", preview), reason("CONFIRMATION_REQUIRED"));
    await assert.rejects(run("execute", preview, { ...signed, segment: 0 }), reason("CONFIRMATION_REQUIRED"));
    assert.ok(!calls.includes("l2_planning.execute_industrial_segment"));
    const confirmed = await run("confirm", JSON.parse(JSON.stringify(preview)), signed);
    assert.equal(confirmed.receipt.status, "CONFIRMED");
    for (const mutate of [
      p => p.planVersion++, p => p.layout.placements[0].rotation++, p => p.budget.search.budget++,
      p => p.snapshotRef.rulesFingerprint += "1", p => p.segments.reverse(),
      p => p.targets[0].exactTargetRate.numerator++, p => p.layout.links[0].resourceId = "item:lead",
    ]) {
      const stale = structuredClone(preview);
      mutate(stale.plan);
      await assert.rejects(run("execute", stale, { ...signed, segment: 0 }));
    }
    drop = true;
    const first = await run("execute", preview, { ...signed, segment: 0 });
    assert.equal(first.reconciledAfterLoss, true);
    assert.equal(first.receipt.status, "QUEUED");
    assert.equal(first.receipt.verified, false);
    assert.equal((await run("execute", preview, { ...signed, segment: 0 })).receipt.status, "QUEUED");
    await assert.rejects(run("start-meter", preview), reason("CONSTRUCTION_UNVERIFIED"));
    await bridge.callWithEnvelope("fixture.finish", {});
    assert.equal((await run("execute", preview, { ...signed, segment: 0 })).receipt.nextSegment, 1);
    assert.equal(calls.filter(m => m === "l2_planning.execute_industrial_segment").length, 1);
    for (let i = 1; i < preview.plan.segments.length; i++) {
      await run("execute", preview, { ...signed, segment: i });
      await bridge.callWithEnvelope("fixture.finish", {});
    }
    const done = await run("status", preview);
    assert.equal(done.receipt.status, "COMPLETED");
    assert.equal(done.receipt.queueSize, 0);
    assert.equal(done.receipt.items.every(i => i.verified && i.buildingId != null), true);
    for (const windowMode of ["exact", "frame"]) {
      const start = await run("start-meter", done, { windowMode });
      assert.equal(start.assessment.status, "PENDING", JSON.stringify(start.report.failure));
      const identity = { meterId: start.report.meterId, windowMode };
      await bridge.callWithEnvelope("fixture.advance", { windowMode });
      const observed = await run("get-meter", done, identity);
      assert.equal(observed.assessment.status, "PASSED", JSON.stringify(observed.assessment));
      assert.equal(observed.assessment.deliveries.length, 3);
      const required = windowMode === "frame" ? 31 : 30;
      if (windowMode === "frame") {
        assert.ok(observed.report.boundaries.every(b => !Number.isInteger(b.rawGameTick)));
        assert.ok(observed.report.windows.every(w => Number(w.durationExactTicks) > 1800 && w.updates < 1000));
      }
      assert.ok(observed.assessment.deliveries.every(r => r.minCoreNetItems === String(required) && r.coreNetItems >= required));
      assert.deepEqual((await runIndustrialAction("verify-meter", observed, identity)).assessment, observed.assessment);
      const stopped = await run("stop-meter", done, identity);
      assert.equal(stopped.report.stopped, true);
      assert.equal(stopped.assessment.status, "PASSED");
      console.log("NATIVE_COPPER", windowMode, stopped.assessment.deliveries.map(row => row.coreNetItems));
    }
    await bridge.callWithEnvelope("fixture.graphite", {});
    const graphite = structuredClone(copperJob);
    graphite.projectId = "native-graphite";
    graphite.materialBudgets = ["item:copper", "item:graphite", "item:lead"]
      .map(materialId => ({ materialId, limit: bounded(500) }));
    graphite.targets[0] = { ...graphite.targets[0], id: "graphite", resourceId: "item:graphite", targetRate: rate(16, 30) };
    graphite.search = { budget: 1800, beamWidth: 5, siteLimit: 10 };
    const planned = await run("preview", graphite);
    assert.ok(planned.executable, JSON.stringify(planned.review.issues.slice(0, 5)));
    assert.equal(planned.receipt.status, "PREVIEW");
    assert.ok(planned.plan.sources.some(s => s.item === "graphite" && !s.dominantItems));
    assert.equal(planned.receipt.queuedCount, 0);
    const graphiteKey = { confirmationDigest: planned.planDigest };
    let previous = await run("confirm", planned, graphiteKey);
    for (const segment of planned.plan.segments) {
      const pending = await run("execute", previous, { ...graphiteKey, segment: segment.index });
      assert.equal(pending.receipt.queuedCount, segment.facilityIds.length);
      assert.equal(pending.receipt.verified, false);
      await bridge.callWithEnvelope("fixture.finish", {});
      previous = await run("status", pending);
      assert.equal(previous.receipt.segments[segment.index].status, "COMPLETED");
    }
    assert.equal(previous.receipt.status, "COMPLETED");
    assert.equal(previous.receipt.completedCount, planned.plan.layout.placements.length);
    console.log("NATIVE_GRAPHITE_BUILD", previous.receipt.completedCount, previous.receipt.queueSize);
  } finally {
    const exit = once(child, "exit");
    child.stdin.end();
    assert.equal((await exit)[0], 0);
  }
});

const digestOf = value => createHash("sha256").update(JSON.stringify(value, (_, row) =>
  row && typeof row === "object" && !Array.isArray(row)
    ? Object.fromEntries(Object.keys(row).sort().map(k => [k, row[k]])) : row)).digest("hex");
const bitsOf = (v, size = 8) => {
  const bytes = Buffer.alloc(size);
  if (size === 8) bytes.writeDoubleBE(v);
  else bytes.writeFloatBE(v);
  return bytes.toString("hex");
};
const products = ["copper", "lead", "graphite", "silicon"];
const modes = { frame: { meterId: "7", windowMode: "frame" }, exact: { meterId: "8", windowMode: "exact" } };
const sourceId = name => "item:" + name;

// 只用于篡改回执负控的合成四线。没有快照签发记录，不能作为施工输入。
function jointFixture(mode = "frame", span = 1802) {
  const frame = mode === "frame", h = "e".repeat(64);
  const worldSessionId = "offline-joint", core = { id: 1, x: 32, y: 20, blockId: "core-shard",
    poolMembers: [1, 2], storageCapacity: 4000, rotation: 0 };
  const snapshotRef = { schemaVersion: 1, snapshotId: h, status: "CURRENT", sampledTick: 10, reasonCodes: [],
    mapFingerprint: h, rulesFingerprint: h, contentDataDigest: h, gameVersion: info.info.version,
    source: { kind: "bridge", bridgeInstanceId: "fixture", worldSessionId } };
  const targets = products.map((id, i) => ({ id, resourceId: sourceId(id), coreFacilityId: "core",
    exactTargetRate: [rate(1), rate(1), rate(16, 30), rate(36, 30)][i], allowedDrillBlockIds: ["pneumatic-drill"] }));
  const placements = [], segments = [], links = [], sources = [], flowRates = [], feeds = [];
  const add = (facilityId, blockId, x, y, ore) => {
    placements.push({ facilityId, blockId, position: { x, y }, rotation: 0, ...(ore && { resourceId: sourceId(ore) }) });
    return facilityId;
  };
  const connect = (fromFacilityId, toFacilityId, resourceId, amount) => {
    links.push({ fromFacilityId, toFacilityId, resourceId: sourceId(resourceId) });
    flowRates.push(amount);
  };
  const drill = (id, ore, dest, x, y) => {
    add(id, "pneumatic-drill", x, y, ore);
    const belt = add(id + "-belt", "conveyor", x + 2, y);
    sources.push({ facilityId: id, item: ore, cycleTicks: 450, dominantItems: 4, amountPerCycle: 1 });
    connect(id, belt, ore, 240 / 450);
    connect(belt, dest, ore, 240 / 450);
    if (ore === "coal") feeds.push([id, dest]);
  };
  for (const item of ["copper", "lead"]) for (let i = 0; i < 2; i++) {
    drill(item + i, item, "core", 28, (item === "copper" ? 14 : 23) + i * 3);
  }
  for (const [i, item] of ["graphite", "silicon"].entries()) {
    const block = i ? "silicon-smelter" : "graphite-press";
    const id = add(item, block, 24, 8 + i * 5);
    const cycleTicks = i ? 40 : 90;
    sources.push({ facilityId: id, item, cycleTicks, dominantItems: 0, amountPerCycle: 1 });
    const outlet = add(id + "-out", "conveyor", 26, 8 + i * 5);
    connect(id, outlet, item, 60 / cycleTicks);
    connect(outlet, "core", item, 60 / cycleTicks);
    for (let n = 0; n < 3; n++) drill(item + "-coal" + n, "coal", id, 4 + n * 4, 8 + i * 5);
    if (i) for (let n = 0; n < 6; n++) drill("sand" + n, "sand", id, 4 + n * 4, 16);
  }
  for (const i of [1, 2]) {
    add("gen" + i, "combustion-generator", 20, 22 + i * 4);
    drill("fuel" + i, "coal", "gen" + i, 16, 22 + i * 4);
  }
  add("node", "power-node", 21, 19);
  const power = { links: ["gen1", "gen2", "silicon"].map(to => ({ from: "node", to })), existingMembers: [3],
    ratedPower: 120, existingPeak: 6, newPeak: 30 };
  const stages = ["transport", "production", "power", "mining"];
  for (const [index, stage] of stages.entries()) {
    const facilityIds = placements.filter(f => index === (f.resourceId ? 3 : f.blockId === "conveyor" ? 0
      : f.blockId === "power-node" ? 2 : 1)).map(f => f.facilityId);
    segments.push({ index, stage, facilityIds });
  }
  const { host, port, pid, version, number, build, startedAt } = info.info;
  const plan = { schemaVersion: 1, projectId: "synthetic", planVersion: 2, snapshotRef, core, targets, team: "sharded",
    sectorId: null, request: { bounds: { x: 0, y: 0, width: 42, height: 40 }, core: { x: core.x, y: core.y },
      products: targets.map(t => t.resourceId) },
    instanceDigest: digestOf({ host, port, pid, version, number, build, startedAt }),
    replayDigest: h, evidenceId: h, candidateId: "industrial-" + h, evaluationId: "factory-" + h,
    layout: { placements, links }, segments, sources, flowRates, power,
    budget: { materialBudgets: copperJob.materialBudgets, maxAdditionalFootprintTiles: bounded(500),
      rankingProfile: { profileId: "meet_target_balanced_v2", profileVersion: "2" },
      search: { mode: "dynamic_best_of", segmentSize: 32, budget: 3000, usedBudget: 300, siteLimit: 8,
        maxEvaluations: 32, beamWidth: 4 } } };
  const planDigest = digestOf(plan);
  const items = placements.map((p, i) => ({ facilityId: p.facilityId, blockId: p.blockId, ...p.position,
    size: p.resourceId || ["graphite-press", "silicon-smelter"].includes(p.blockId) ? 2 : 1,
    rotation: p.rotation, team: plan.team, buildingId: i + 10, status: "COMPLETED", operationId: "op" + i, health: 90,
    accepted: true, inQueue: false, verified: true, errorCode: null, reusedExisting: false,
    segment: segments.findIndex(s => s.facilityIds.includes(p.facilityId)) }));
  const entity = id => items.find(i => i.facilityId === id);
  const identity = { graphId: 4, ratedGenerationPerSecond: 120, ratedDemandPerSecond: 36 };
  const grid = { ...identity, producers: 2, consumers: 2, existingPeak: 6, newPeak: 30, ratedPower: 120,
    memberIds: [3, ...["gen1", "gen2", "silicon", "node"].map(id => entity(id).buildingId)] };
  const receipt = { schemaVersion: 1, projectId: plan.projectId, planVersion: plan.planVersion, team: plan.team,
    snapshotRef, core, worldSessionId, sectorId: null, planDigest, confirmationDigest: planDigest,
    status: "COMPLETED", verified: true, readOnly: true, modifiesWorld: false, outcomeUnknown: false,
    acceptedCount: items.length, newAcceptedCount: 0, completedCount: items.length,
    queuedCount: 0, queueSize: 0, remainingCount: 0, nextSegment: null, errorCode: null, retryAfterMs: null,
    partial: false, items, power: grid, segments: segments.map(s => ({ index: s.index,
      key: [worldSessionId, planDigest, s.index].join("/"), status: "COMPLETED",
      operationIds: s.facilityIds.map(id => entity(id).operationId) })) };
  const session = { worldSessionId, sectorId: null, tick: 7200, timestamp: "time" };
  const members = items.map(({ buildingId: id, blockId: block, x, y, rotation, health }) => ({ id, block, x, y, rotation, health }));
  const checks = n => {
    const counts = { checkedUpdates: n, expectedUpdates: n, pollutionFreeUpdates: n, gapCount: 0, pollutionCount: 0 };
    return { ...counts, continuous: true, fullCoverageUpdates: n, powerCheckedUpdates: n, inventoryReconciliations: n,
      members: members.map(m => {
        const active = !["conveyor", "power-node"].includes(m.block), needed = m.block === "silicon-smelter";
        return { ...counts, buildingId: m.id, completeCoverage: true, runningRequired: active,
          ...(active && { runningUpdates: n, continuousRunning: true, powerRequired: needed, powerSatisfiedUpdates: n,
            inputsSatisfiedUpdates: n }), ...(needed && { minPowerStatus: 1, minPowerStatusBits: bitsOf(1, 4) }) };
      }) };
  };
  const baseline = { buildingCount: items.length + 3, wave: 1, coreHealth: 1100, issues: [], completeCoverage: true,
    worldFactoryCount: sources.length, resolvedFactoryCount: sources.length, worldDrillCount: sources.length - 2,
    resolvedDrillCount: sources.length - 2, summary: { drills: sources.length - 2, belts: segments[0].facilityIds.length,
      turrets: 0, crafters: 2, orientationIssueCount: 0, missingInputCount: 0, blockedOutputCount: 0, mixedItemFlowCount: 0,
      wrongLiquidTypeCount: 0, dropZoneViolationCount: 0, drillNoOutputCount: 0, deadEndBeltCount: 0,
      unfedTurretCount: 0, powerStarvedCount: 0 } };
  const boundaries = [], windows = [];
  let time = frame ? 20.25 : 20, update = frame ? 9007199254741000n : 100n;
  const initial = update;
  const stamp = (rawGameTick, id, deltaTicks) => ({ rawGameTick, rawGameTickBits: bitsOf(rawGameTick),
    rawGameTickText: String(rawGameTick), updateId: id.toString(), deltaTicks });
  const delivered = [30, 30, 16, 36].map(n => span > 1800 ? n + 1 : n);
  const readings = i => products.map((item, j) => ({ item, core: 100 + i * delivered[j],
    coreItemCount: 50 + i * delivered[j], producerBuffer: 1, conveyor: 1, junction: 0 }));
  const start = { ...stamp(time, update, 1), items: readings(-1) };
  const powerRead = { ...identity, consumers: 2, producers: 2, producedThisFrame: 6, neededThisFrame: 1.8, deltaTicks: 3,
    powerStatus: 1, powerStatusBits: bitsOf(1, 4), satisfaction: 1, satisfactionBits: bitsOf(1, 4) };
  for (let i = 0; i < 4; i++) {
    const duration = i ? span : 1200;
    const n = frame ? Math.ceil((duration - 6) / 3) + 1 : duration / 3;
    const delta = frame ? duration - 3 : duration;
    time += duration;
    update += BigInt(n);
    const b = stamp(time, update, 3), prev = stamp(time - 6, update - 1n, duration % 3 || 3);
    const segment = { minimumTicks: i ? 1800 : 1200, durationExactTicks: String(duration), checkedUpdates: n,
      simulationDeltaTicks: delta, maxFrameTicks: 6, maxFrameExactTicks: "6", maxFrameStart: prev,
      maxFrameEnd: b, continuous: true };
    boundaries.push({ wave: 1, coreHealth: 1100, logistics: baseline, items: readings(i), power: powerRead,
      ...(frame ? { ...b, previousFrame: prev, segment, ...(i ? {} : { admission: checks(1) }) }
        : { gameTick: time, rawGameTick: time, updateId: Number(update) }) });
    if (!i) continue;
    const sourceRates = sources.map(s => {
      const { facilityId, ...facts } = s, nominal = 60 * (s.dominantItems || 1) / s.cycleTicks;
      return { ...facts, buildingId: entity(facilityId).buildingId, efficiencyTicks: delta,
        theoreticalRateTimesTicks: nominal * duration, estimatedRateTimesDelta: nominal * delta,
        theoreticalRate: nominal * duration / duration, efficiencyEstimatedRate: nominal * delta / duration };
    });
    const measured = products.map((item, j) => {
      const rows = sourceRates.filter(s => s.item === item);
      const theory = rows.reduce((n, s) => n + s.theoreticalRateTimesTicks, 0);
      const estimate = rows.reduce((n, s) => n + s.estimatedRateTimesDelta, 0);
      return { item, producerCount: rows.length, method: "closed_chain_conservation", measuredOutput: delivered[j],
        inventoryNetDelta: delivered[j], producerBufferDelta: 0, conveyorDelta: 0, junctionDelta: 0,
        theoreticalRateTimesTicks: theory, estimatedRateTimesDelta: estimate,
        theoreticalRate: theory / duration, efficiencyEstimatedRate: estimate / duration };
    });
    const produced = 2 * delta, needed = 0.6 * delta;
    windows.push({ ...(frame ? { startBoundary: i - 1, endBoundary: i, durationExactTicks: String(duration),
      checks: checks(n) } : { startGameTick: time - duration, endGameTick: time }),
    updates: n, simulationDeltaTicks: delta, maxFrameTicks: frame ? 6 : 3, items: measured, sourceRates,
    power: { ...identity, basis: "power", amountUnit: "power", simulationRateUnit: "power/60_simulation_ticks",
      gameRateUnit: "power/60_game_ticks", simulationDeltaTicks: delta, produced, needed, producedPerSecond: produced * 60 / delta,
      producedPerGameSecond: produced * 60 / duration, neededPerSecond: needed * 60 / delta,
      neededPerGameSecond: needed * 60 / duration, minPowerStatus: 1, minPowerStatusBits: bitsOf(1, 4),
      minSatisfaction: 1, minSatisfactionBits: bitsOf(1, 4) } });
  }
  const report = { ...modes[mode], planDigest, worldSessionId, modifiesWorld: false, available: true, status: "COMPLETE",
    reason: null, failure: null, startRawGameTick: start.rawGameTick, lastRawGameTick: time, updates: Number(update - initial),
    lastUpdateId: frame ? String(update) : Number(update), wave: 1, waveAtStart: 1, warmupTicks: 1200, windowTicks: 1800,
    maxTicks: 72000, maxUpdates: 120000, missedBoundaries: 0, lastMiss: null, expectedNextTick: null, discardedWindows: 0,
    coreId: core.id, coreCapacity: core.storageCapacity, coreX: core.x, coreY: core.y, team: plan.team,
    items: products, members, boundaries, windows, baseline, basis: "raw", rateBasis: "raw", countUnit: "items",
    rateUnit: "items/60_game_ticks", ...(frame && { reportVersion: 1, start, maxAllowedFrameTicks: 6,
      coalFeeds: feeds.map(([a, b]) => ({ drillId: entity(a).buildingId, destinationId: entity(b).buildingId })) }) };
  return JSON.parse(JSON.stringify({ plan, planDigest, receipt, report, meterSession: session, executionSession: session }));
}

const verify = (data, opts = modes.frame) => runIndustrialAction("verify-meter", data, opts);
test("合成四线两种模式各验三窗，CLI 按实际时间返回 12 个整数门槛", async () => {
  for (const [mode, d] of [["exact", 1800], ["frame", 1800], ["frame", 1802]]) {
    const data = jointFixture(mode, d), options = modes[mode];
    const result = await verify(data, options);
    assert.equal(result.assessment.status, "PASSED");
    assert.equal(result.offline, true);
    const expected = d === 1800 ? ["30", "30", "16", "36"] : ["31", "31", "17", "37"];
    assert.deepEqual(result.assessment.deliveries.map(x => x.minCoreNetItems), [...expected, ...expected, ...expected]);
    assert.ok(result.assessment.deliveries.every(x => x.method === "closed_chain_balance" && x.rateUnit === "item/s"));
    const roundtrip = cli("verify-meter", data, "--window-mode", mode, "--meter-id", options.meterId);
    assert.equal(roundtrip.status, 0, JSON.stringify(roundtrip.error));
    assert.deepEqual(roundtrip.result, result);
  }
});

test("完整三窗只要有一项少一件即失败，不能用其他窗或其他物料补齐", async () => {
  for (const [mode, d] of [["exact", 1800], ["frame", 1802]]) {
    const data = jointFixture(mode, d);
    const line = data.report.windows[2].items[1], final = data.report.boundaries[3].items[1];
    line.inventoryNetDelta--;
    line.measuredOutput--;
    final.core--;
    final.coreItemCount--;
    const { assessment } = await verify(data, modes[mode]);
    assert.equal(assessment.status, "FAILED");
    const short = assessment.deliveries.filter(r => !r.passed);
    assert.equal(short.length, 1);
    assert.equal(short[0].window, 2);
    assert.equal(short[0].resourceId, "item:lead");
    assert.equal(short[0].coreNetItems, d === 1800 ? 29 : 30);
  }
});

test("每窗独立判断石墨 0.60 和硅的 90% 工况，达成库存目标不能掩盖降速", async () => {
  for (const item of ["graphite", "silicon"]) for (const delta of [-0.0001, 0.0001]) {
    const data = jointFixture(), w = data.report.windows[1];
    const s = w.sourceRates.find(r => r.item === item);
    const weighted = (item === "graphite" ? 0.6 * 1802 : 0.9 * s.theoreticalRateTimesTicks) + delta;
    s.efficiencyTicks = weighted * s.cycleTicks / 60;
    for (const row of [s, w.items.find(r => r.item === item)]) {
      row.estimatedRateTimesDelta = weighted;
      row.efficiencyEstimatedRate = weighted / 1802;
    }
    const { assessment } = await verify(data);
    assert.equal(assessment.status, delta > 0 ? "PASSED" : "FAILED");
    assert.equal(assessment.deliveries.filter(r => !r.operatingMet).length, delta > 0 ? 0 : 1);
  }
});

async function rejectMutations(mutations, mode = "frame") {
  const data = jointFixture(mode, mode === "frame" ? 1802 : 1800);
  assert.equal((await verify(data, modes[mode])).assessment.status, "PASSED");
  for (const mutate of mutations) {
    const copy = structuredClone(data);
    mutate(copy.report, copy.receipt, copy);
    await assert.rejects(verify(copy, modes[mode]), err => !!err.code, String(mutate));
  }
}

test("拒绝跨模式、插值、拼窗、非首帧、超六步长、超限更新号和时钟证据缺项", async () => {
  await assert.rejects(verify(jointFixture(), modes.exact));
  await assert.rejects(verify(jointFixture("exact", 1800), modes.frame));
  await rejectMutations([
    r => delete r.windowMode, r => delete r.reportVersion, r => r.reportVersion++,
    r => r.windowMode = "exact", r => r.windows[1].startGameTick = 3000, r => r.boundaries[2].gameTick = 4800,
    r => r.start.rawGameTickBits = bitsOf(20), r => r.start.rawGameTickText = "20.26",
    r => r.start.rawGameTick = -0, r => r.start.updateId = 9007199254740992,
    r => r.start.updateId = "9223372036854775808", r => r.start.updateId = "03", r => r.updates = 120001,
    r => r.boundaries[2].previousFrame.updateId = r.boundaries[2].updateId,
    r => r.boundaries[2].previousFrame.rawGameTickBits = "0".repeat(16),
    r => r.boundaries[2].previousFrame.rawGameTickText = "0",
    r => r.boundaries[2].segment.continuous = false, r => r.boundaries[1].segment.checkedUpdates--,
    r => r.boundaries[0].segment.durationExactTicks = "1200.000000000000001",
    r => r.boundaries[1].segment.maxFrameTicks = 5.99,
    r => r.windows[0].durationExactTicks = "1800", r => r.windows[2].startBoundary = 1,
    r => r.windows[0].endBoundary = 0, r => r.windows.reverse(), r => r.windows.pop(),
    r => r.boundaries.push(r.boundaries[0]), r => r.windows[0].updates--,
    r => r.lastUpdateId = "7", r => r.lastRawGameTick++, r => r.missedBoundaries++,
    r => {
      const b = r.boundaries[1], v = b.rawGameTick - 6.25;
      const prev = { ...b.previousFrame, rawGameTick: v, rawGameTickBits: bitsOf(v), rawGameTickText: String(v) };
      b.previousFrame = b.segment.maxFrameStart = prev;
      b.segment.maxFrameTicks = r.windows[0].maxFrameTicks = 6.25;
      b.segment.maxFrameExactTicks = "6.25";
    },
    r => {
      const b = r.boundaries[1], v = b.rawGameTick - 2;
      const prev = { ...b.previousFrame, rawGameTick: v, rawGameTickBits: bitsOf(v), rawGameTickText: String(v) };
      b.previousFrame = b.segment.maxFrameStart = prev;
      b.segment.maxFrameTicks = r.windows[0].maxFrameTicks = 2;
      b.segment.maxFrameExactTicks = "2";
    },
  ]);
  await rejectMutations([
    r => delete r.windowMode, r => r.reportVersion = 1, r => r.boundaries[1].rawGameTick += 0.25,
    r => r.windows[2].startGameTick++, r => r.boundaries[1].gameTick--, r => r.boundaries[1].segment = {},
    r => r.windows[0].checks = {}, r => r.boundaries[2].updateId++, r => r.windows[1].startBoundary = 1,
  ], "exact");
});

test("拒绝错核、旧会话、回执版本、队列残留、成员漂移与未知操作", async () => {
  await rejectMutations([
    r => r.coreId++, r => r.coreX++, r => r.coreCapacity++, r => r.team = "other", r => r.planDigest = "a".repeat(64),
    r => r.worldSessionId = "other", r => r.meterId = "8", r => r.members.pop(), r => r.members.push(r.members[0]),
    r => r.members[0].block = "conveyor", r => r.members[0].rotation++, r => r.members[1].x++,
    r => r.members[0].health--, r => r.members[1].id++, r => r.boundaries[1].coreHealth--,
    (_, s) => s.planVersion++, (_, s) => s.confirmationDigest = null, (_, s) => s.snapshotRef.rulesFingerprint = "new",
    (_, s) => s.snapshotRef.contentDataDigest = "stale", (_, s) => s.core.poolMembers.pop(),
    (_, s) => s.status = "QUEUED", (_, s) => s.status = "UNKNOWN", (_, s) => s.verified = false,
    (_, s) => s.queueSize++, (_, s) => s.retryAfterMs = 1, (_, s) => s.items[0].inQueue = true, (_, s) => s.items[0].team = "other",
    (_, s) => s.items[1].operationId = s.items[0].operationId, (_, s) => s.segments[0].operationIds.pop(),
    (_, s) => s.items[1].status = "RUNNING", (_, s) => s.items[0].buildingId = s.core.id,
    (_, s) => delete s.items[0].size, (_, s) => s.items[0].size = 3,
    (_, s) => s.power.existingPeak++, (_, s) => s.power.memberIds.pop(), (_, s) => s.power.graphId++,
    (_, s) => s.power.ratedGenerationPerSecond++, (_, s) => s.segments[0].key = "old",
    (_, s, d) => d.executionSession.tick = 5, (_, s, d) => d.meterSession.worldSessionId = "",
    (_, s, d) => d.meterSession.sectorId = 1, (_, s, d) => d.meterSession = null,
    (_, s, d) => d.plan.targets[0].exactTargetRate.denominator++, (_, s, d) => d.plan.evidenceId = "a".repeat(64),
  ]);
});

test("拒绝不守恒、来源或物料集合不一致、覆盖缺口、已经恢复的瞬时缺料、混料与污染", async () => {
  await rejectMutations([
    r => r.items.pop(), r => r.items[1] = "copper", r => r.items.push("coal"),
    r => r.windows[1].items[0].item = "lead", r => r.windows[1].items.push(r.windows[1].items[0]),
    r => r.boundaries[1].items.pop(), r => r.boundaries[2].items[0].coreItemCount++,
    r => r.boundaries[0].items[1].producerBuffer++, r => r.boundaries[1].items[1].conveyor++,
    r => r.boundaries[1].items[1].junction++, r => r.windows[1].items[1].measuredOutput++,
    r => r.windows[0].items[0].method = "closed_chain_balance", r => r.rateUnit = "items/tick",
    r => r.windows[1].sourceRates.pop(), r => r.windows[1].sourceRates[0].cycleTicks++,
    r => r.windows[0].sourceRates[2].dominantItems--, r => r.windows[2].sourceRates[0].item = "sand",
    r => r.windows[1].sourceRates[0].efficiencyTicks = 0, r => r.windows[1].items[0].producerCount++,
    r => r.windows[1].items[3].theoreticalRate = 2, r => r.windows[2].items[3].efficiencyEstimatedRate = 5,
    r => r.windows[1].items[3].estimatedRateTimesDelta = 2 ** 53, r => r.boundaries[3].items[0].core = 2 ** 53,
    r => r.boundaries[1].logistics.completeCoverage = false, r => r.boundaries[1].logistics.resolvedDrillCount--,
    r => r.boundaries[2].logistics.firstUnresolvedId = 7, r => r.baseline.summary.drills = 0,
    r => r.boundaries[2].logistics.summary.mixedItemFlowCount++, r => r.boundaries[2].logistics.summary.deadEndBeltCount++,
    r => r.boundaries[0].admission.members[0].inputsSatisfiedUpdates = 0,
    r => delete r.boundaries[0].admission, r => r.windows[1].checks.fullCoverageUpdates--,
    r => r.windows[1].checks.powerCheckedUpdates--, r => r.windows[1].checks.inventoryReconciliations--,
    r => r.windows[1].checks.pollutionCount++, r => r.windows[1].checks.members[0].runningUpdates--,
    r => r.windows[1].checks.members[0].inputsSatisfiedUpdates--, r => r.windows[0].checks.members[1].gapCount++,
    r => r.windows[2].checks.members[0].powerSatisfiedUpdates--, r => r.windows[1].checks.members.pop(),
    r => r.windows[1].checks.members[1].pollutionFreeUpdates--, r => r.windows[0].checks.members[0].completeCoverage = false,
    r => r.coalFeeds.pop(), r => r.coalFeeds[0].drillId++, r => r.coalFeeds.at(-1).destinationId--,
  ]);
});

test("0.9f 低于 9/10，下一 binary32 只过供电单项，RUNNING 仍有更严要求", async () => {
  for (const [v, accepted] of [[Math.fround(.9), false], [Math.fround(.90000004), true]]) {
    const data = jointFixture(), power = data.report.windows[0].power;
    power.minSatisfaction = v;
    power.minSatisfactionBits = bitsOf(v, 4);
    if (accepted) assert.equal((await verify(data)).assessment.status, "PASSED");
    else await assert.rejects(verify(data), reason("POWER_STARVED"));
    power.minSatisfaction = 1;
    power.minSatisfactionBits = bitsOf(1, 4);
    power.minPowerStatus = v;
    power.minPowerStatusBits = bitsOf(v, 4);
    const smelter = data.report.windows[0].checks.members.find(m => m.powerRequired);
    smelter.minPowerStatus = v;
    smelter.minPowerStatusBits = bitsOf(v, 4);
    await assert.rejects(verify(data), reason("POWER_STARVED"));
  }
  await rejectMutations([
    r => r.windows[1].power.minSatisfactionBits = bitsOf(.9, 4), r => r.windows[2].power.graphId++,
    r => r.windows[0].power.producedPerGameSecond = r.windows[0].power.producedPerSecond,
    r => r.windows[1].power.neededPerSecond = r.windows[1].power.neededPerGameSecond,
    r => r.windows[2].power.simulationRateUnit = "power/60_game_ticks",
    r => r.boundaries[1].power.neededThisFrame = 7, r => r.boundaries[1].power.producers++,
    r => r.windows[1].power.ratedDemandPerSecond--, r => r.windows[2].power.simulationDeltaTicks++,
    r => delete r.windows[0].power, r => delete r.boundaries[0].power,
  ]);
});

function mockTransport(data, fn) {
  const calls = [];
  let discoveries = 0;
  return {
    calls, discoveries: () => discoveries,
    async discoverBridgeInfo() { discoveries++; return structuredClone(info); },
    async callWithEnvelope(method, params) {
      calls.push(method);
      const session = structuredClone(data.executionSession);
      if (fn) {
        const custom = fn(method, params, calls.length);
        if (custom) return custom;
      }
      const result = method.endsWith("get_industrial_status") ? data.receipt : data.report;
      return { result: structuredClone(result), session };
    },
  };
}

function readyJoint() {
  const data = jointFixture(), r = data.receipt;
  Object.assign(r, { status: "CONFIRMED", verified: false, acceptedCount: 0, completedCount: 0, power: null,
    nextSegment: 0, remainingCount: r.items.length });
  for (const row of r.items) Object.assign(row, { status: "NOT_EXECUTED", accepted: false, verified: false,
    operationId: null, buildingId: null, health: null });
  for (const row of r.segments) Object.assign(row, { status: "NOT_EXECUTED", operationIds: [] });
  return data;
}

function throttle(r) {
  Object.assign(r, { status: "THROTTLED", retryAfterMs: 123, errorCode: "THROTTLED" });
  r.segments[r.nextSegment].status = "THROTTLED";
}

const statusMethod = "l2_planning.get_industrial_status";
const executeMethod = "l2_planning.execute_industrial_segment";
const confirmMethod = "l2_planning.confirm_industrial";

for (const source of ["client", "bridge"]) for (const before of ["THROTTLED", "CONFIRMED", "PREVIEW"]) {
  test(`丢回执 ${source} TIMEOUT 后旧 ${before} 跨多次 status 仍须阻止重发`, async () => {
    const data = readyJoint(), confirming = before === "PREVIEW";
    if (before === "THROTTLED") throttle(data.receipt);
    if (confirming) Object.assign(data.receipt, { status: before, confirmationDigest: null });
    const transport = mockTransport(data, method => {
      if (method !== statusMethod) throw new BridgeRpcError("TIMEOUT", "private-value", source);
    });
    const options = { ...live, confirmationDigest: data.planDigest, ...(!confirming && { segment: 0 }) };
    const write = input => runIndustrialAction(confirming ? "confirm" : "execute", input, options, transport);
    const method = confirming ? confirmMethod : executeMethod;
    let result = await write(data);
    assert.deepEqual(transport.calls, [statusMethod, method, statusMethod]);
    const counts = [1];
    for (let i = 0; i <= 3; i++) {
      // 和 CLI 一样只传上次完整 JSON。更新信封时间或等待时间，均不产生新的操作凭据。
      if (i) {
        if (i >= 2) data.executionSession.tick++;
        if (i === 3 && before === "THROTTLED") data.receipt.retryAfterMs++;
        result = await runIndustrialAction("status", JSON.parse(JSON.stringify({ ok: true, result })), live, transport);
      }
      const code = await write(result).then(() => "RESENT", error => error.code);
      counts.push(transport.calls.filter(m => m === method).length);
      assert.deepEqual(
        { status: result.status, reconciled: result.reconciledAfterLoss,
          unknown: result.outcomeUnknown, retry: result.retryAllowed, code, counts },
        { status: "UNKNOWN", reconciled: false, unknown: true, retry: false, code: "RECONCILIATION_REQUIRED",
          counts: Array(i + 2).fill(1) });
      assert.equal(result.lastKnownReceipt.status, before);
    }
    assert.deepEqual(transport.calls, [statusMethod, method, ...Array(4).fill(statusMethod)]);
  });
}

test("丢回执的旧版未决结果经 CLI 往返仍拦截确认和施工，不能用较早的查询解锁", async () => {
  const data = readyJoint(), options = { ...live, segment: 0, confirmationDigest: data.planDigest };
  const b = mockTransport(data, method => {
    if (method === executeMethod) throw new BridgeRpcError("TIMEOUT", "lost", "bridge");
  });
  const legacy = await runIndustrialAction("execute", data, options, b);
  delete legacy.pendingWrite;
  data.executionSession.tick += 10;
  const locked = await runIndustrialAction("status", legacy, live, b);
  assert.equal(locked.retryAllowed, false);
  for (const action of ["confirm", "execute"]) {
    const args = action === "execute" ? ["--segment", "0"] : [];
    const denied = cli(action, { ok: true, result: locked }, "--live", "--confirm", data.planDigest, ...args);
    assert.equal(denied.status, 2);
    assert.equal(denied.error.code, "RECONCILIATION_REQUIRED");
  }
  throttle(data.receipt);
  data.executionSession.tick--;
  const older = await runIndustrialAction("status", locked, live, b);
  assert.equal(older.retryAllowed, false);
  data.executionSession.tick++;
  assert.equal((await runIndustrialAction("status", older, live, b)).reconciledAfterLoss, true);
  assert.deepEqual(b.calls.filter(m => m !== statusMethod), [executeMethod]);
});

test("执行回执丢失或主线程执行途中超时都先查询，二次失联锁为未知", async () => {
  for (const source of ["client", "bridge"]) for (const lost of [true, false]) {
    const data = readyJoint();
    const transport = mockTransport(data, (method, _, i) => {
      if (i === 2) {
        assert.equal(method, "l2_planning.execute_industrial_segment");
        if (!lost) throttle(data.receipt);
        throw new BridgeRpcError("TIMEOUT", "private-value", source);
      }
      if (i === 3 && lost) throw new BridgeRpcError("CONNECTION_LOST", "private-value");
    });
    const result = await runIndustrialAction("execute", data,
      { ...live, segment: 0, confirmationDigest: data.planDigest }, transport);
    assert.deepEqual(transport.calls, ["l2_planning.get_industrial_status", "l2_planning.execute_industrial_segment",
      "l2_planning.get_industrial_status"]);
    assert.equal(transport.discoveries(), 7);
    assert.equal(result.reconciledAfterLoss, !lost);
    if (lost) {
      assert.equal(result.status, "UNKNOWN");
      assert.equal(result.retryAllowed, false);
    } else assert.equal(result.receipt.status, "THROTTLED");
    assert.doesNotMatch(JSON.stringify(result), /private-/);
  }
});

test("丢回执后新节流可恢复，直接写回包即使再次同值节流也可核实", async () => {
  const data = readyJoint(), options = { ...live, segment: 0, confirmationDigest: data.planDigest };
  const b = mockTransport(data, (method, _, i) => {
    if (method !== executeMethod) return;
    if (i === 2) throw new BridgeRpcError("TIMEOUT", "lost");
    return { result: { ...data.receipt, readOnly: false }, session: data.executionSession };
  });
  const lost = await runIndustrialAction("execute", data, options, b);
  assert.equal(lost.retryAllowed, false);
  throttle(data.receipt);
  const fresh = await runIndustrialAction("status", lost, live, b);
  assert.equal(fresh.reconciledAfterLoss, true);
  assert.equal(fresh.receipt.status, "THROTTLED");
  const direct = await runIndustrialAction("execute", fresh, options, b);
  assert.equal(direct.receipt.status, "THROTTLED");
  assert.equal(direct.receipt.readOnly, false);
  assert.deepEqual(b.calls, [statusMethod, executeMethod, statusMethod, statusMethod, statusMethod, executeMethod]);
});

test("确认丢回执后只有读到已绑定的确认才恢复，重复确认只读", async () => {
  for (const delayed of [true, false]) {
    const data = readyJoint(), confirmed = data.receipt;
    data.receipt = { ...confirmed, status: "PREVIEW", confirmationDigest: null };
    const options = { ...live, confirmationDigest: data.planDigest };
    const b = mockTransport(data, method => {
      if (method !== confirmMethod) return;
      if (!delayed) data.receipt = confirmed;
      throw new BridgeRpcError("TIMEOUT", "lost", "bridge");
    });
    let result = await runIndustrialAction("confirm", data, options, b);
    if (delayed) {
      assert.equal(result.retryAllowed, false);
      data.receipt = confirmed;
      result = await runIndustrialAction("status", result, live, b);
    }
    assert.equal(result.reconciledAfterLoss, true);
    assert.equal(result.receipt.confirmationDigest, data.planDigest);
    assert.equal((await runIndustrialAction("confirm", result, options, b)).receipt.status, "CONFIRMED");
    assert.deepEqual(b.calls.filter(m => m !== statusMethod), [confirmMethod]);
  }
});

test("权威未投递或明确拒绝不自动重试，恢复后允许显式执行", async () => {
  for (const [source, code] of [["client", "CONNECT_FAILED"], ["bridge", "OTHER_PROJECT_IN_FLIGHT"]]) {
    const data = readyJoint(), options = { ...live, segment: 0, confirmationDigest: data.planDigest };
    const b = mockTransport(data, (method, _, i) => {
      if (method !== executeMethod) return;
      if (i === 2) throw new BridgeRpcError(code, "private-value", source, method);
      throttle(data.receipt);
      return { result: { ...data.receipt, readOnly: false }, session: data.executionSession };
    });
    await assert.rejects(runIndustrialAction("execute", data, options, b), reason(code));
    assert.deepEqual(b.calls, [statusMethod, executeMethod]);
    assert.equal((await runIndustrialAction("execute", data, options, b)).receipt.status, "THROTTLED");
    assert.deepEqual(b.calls, [statusMethod, executeMethod, statusMethod, executeMethod]);
  }
});

test("丢回执后拒绝跨段操作和失联，保留写前凭据直至本段在途或完成", async () => {
  const data = jointFixture(), done = data.receipt, index = done.segments.length - 1;
  const options = { ...live, segment: index, confirmationDigest: data.planDigest };
  const pending = structuredClone(done), segment = pending.segments[index];
  const rows = pending.items.filter(i => i.segment === index);
  // 末段已有一项完工并遭节流。读到相同的旧操作号，不足以断定新请求的结果。
  for (const row of rows.slice(1)) Object.assign(row, { accepted: false, verified: false, status: "NOT_EXECUTED",
    operationId: null, buildingId: null, health: null });
  segment.operationIds = segment.operationIds.slice(0, 1);
  const count = done.acceptedCount - rows.length + 1;
  Object.assign(pending, { nextSegment: index, verified: false, partial: true, acceptedCount: count,
    completedCount: count, remainingCount: rows.length - 1 });
  throttle(pending);
  data.receipt = pending;
  let offline = false;
  const b = mockTransport(data, method => {
    if (method === executeMethod) throw new BridgeRpcError("CONNECTION_CLOSED", "lost");
    if (offline) throw new BridgeRpcError("PLAN_NOT_FOUND", "missing", "bridge");
  });
  const lost = await runIndustrialAction("execute", data, options, b);
  assert.equal(lost.retryAllowed, false);
  offline = true;
  const absent = await runIndustrialAction("status", lost, live, b);
  assert.deepEqual(absent.lastKnownReceipt, pending);
  offline = false;
  const stale = await runIndustrialAction("status", absent, live, b);
  assert.equal(stale.retryAllowed, false);
  data.receipt = structuredClone(done);
  const wrong = data.receipt.items.find(i => i.segment === 0);
  const other = data.receipt.segments[0].operationIds;
  other[other.indexOf(wrong.operationId)] = "other-operation";
  wrong.operationId = "other-operation";
  const drift = await runIndustrialAction("status", stale, live, b);
  assert.equal(drift.retryAllowed, false);
  assert.deepEqual(drift.lastKnownReceipt, pending);
  Object.assign(rows[1], { accepted: true, inQueue: true, status: "QUEUED",
    operationId: done.segments[index].operationIds[1] });
  segment.operationIds.push(rows[1].operationId);
  Object.assign(pending, { acceptedCount: count + 1, remainingCount: rows.length - 2, queuedCount: 1, queueSize: 1 });
  data.receipt = pending;
  const queued = await runIndustrialAction("status", drift, live, b);
  assert.equal(queued.reconciledAfterLoss, true);
  assert.equal(queued.receipt.status, "THROTTLED");
  assert.equal(queued.receipt.verified, false);
  assert.equal((await runIndustrialAction("execute", queued, options, b)).receipt.queuedCount, 1);
  rows[1].status = "RUNNING";
  assert.equal((await runIndustrialAction("execute", queued, options, b)).receipt.items
    .find(row => row.facilityId === rows[1].facilityId).status, "RUNNING");
  // 另一种读回时机是本次提交已建完末段，队列全空。
  data.receipt = done;
  const complete = await runIndustrialAction("status", lost, live, b);
  assert.equal(complete.receipt.verified, true);
  assert.equal(complete.receipt.queueSize, 0);
  assert.equal(complete.reconciledAfterLoss, true);
  assert.equal((await runIndustrialAction("execute", complete, options, b)).receipt.status, "COMPLETED");
  assert.deepEqual(b.calls.filter(m => m !== statusMethod), [executeMethod]);
});

test("前置查账拒绝伪造的阶段、受理、队列与确认关系，不得触发写入", async () => {
  for (const mutate of [
    r => r.status = "PREVIEW", r => r.status = "RUNNING", r => r.status = "QUEUED",
    r => r.items[0].status = "QUEUED", r => r.items[0].status = "FAILED", r => r.items[0].errorCode = "FAILED",
    r => r.queueSize++, r => r.segments[0].status = "RUNNING", r => r.segments[1].status = "THROTTLED",
    r => r.retryAfterMs = 1, r => r.errorCode = "THROTTLED",
  ]) {
    const data = readyJoint(), transport = mockTransport(data);
    mutate(data.receipt);
    await assert.rejects(runIndustrialAction("execute", data,
      { ...live, segment: 0, confirmationDigest: data.planDigest }, transport), err => !!err.code, String(mutate));
    assert.deepEqual(transport.calls, ["l2_planning.get_industrial_status"], String(mutate));
  }
});

test("无效写回包只允许查一次原账，查不到本段受理证据时禁止重试", async () => {
  for (const fault of ["malformed", "mismatch", "timeout", "no-session", "empty"]) {
    const data = readyJoint();
    const transport = mockTransport(data, (_, __, i) => {
      if (i !== 2) return;
      if (fault === "timeout") throw new BridgeRpcError("TIMEOUT", "lost", "bridge");
      const result = { ...data.receipt, readOnly: false };
      if (fault === "malformed") delete result.items;
      if (fault === "mismatch") result.planVersion++;
      return { result, session: fault === "no-session" ? null : data.executionSession };
    });
    const options = { ...live, segment: 0, confirmationDigest: data.planDigest };
    const outcome = await runIndustrialAction("execute", data, options, transport);
    assert.equal(outcome.status, "UNKNOWN", fault);
    assert.equal(outcome.retryAllowed, false);
    await assert.rejects(runIndustrialAction("execute", outcome, options, transport), reason("RECONCILIATION_REQUIRED"));
    assert.deepEqual(transport.calls, ["l2_planning.get_industrial_status", "l2_planning.execute_industrial_segment",
      "l2_planning.get_industrial_status"], fault);
  }
});

test("新查到的原账若遗漏上次受理的操作，即使摘要相同也不允许补建", async () => {
  for (const status of ["COMPLETED", "RUNNING", "UNKNOWN"]) {
    const last = jointFixture(), empty = readyJoint();
    if (status === "RUNNING") {
      last.receipt = structuredClone(empty.receipt);
      const r = last.receipt, segment = r.segments[0];
      for (const member of r.items.filter(i => i.segment === 0)) {
        Object.assign(member, { operationId: "op/" + member.facilityId, accepted: true, inQueue: true, status });
      }
      segment.status = status;
      segment.operationIds = last.plan.segments[0].facilityIds.map(id => "op/" + id);
      const count = segment.operationIds.length;
      Object.assign(r, { status, partial: true, queueSize: count, queuedCount: count, acceptedCount: count,
        remainingCount: r.items.length - count });
    } else if (status === "UNKNOWN") {
      Object.assign(last.receipt, { status, errorCode: "BUILDER_CHANGED", outcomeUnknown: true, verified: false, partial: true });
    }
    const b = mockTransport(empty);
    const result = await runIndustrialAction("execute", last,
      { ...live, confirmationDigest: last.planDigest, segment: 0 }, b);
    assert.deepEqual(b.calls, ["l2_planning.get_industrial_status"], status);
    assert.equal(result.status, "UNKNOWN");
    assert.equal(result.retryAllowed, false);
    assert.equal(result.lastKnownReceipt.acceptedCount, last.receipt.acceptedCount);
    const again = await runIndustrialAction("status", result, live, b);
    assert.equal(again.retryAllowed, false);
    assert.equal(again.status, "UNKNOWN");
  }
});

test("计量预热中也要核查已实测更新数、六 tick 上限和当前时钟状态", async () => {
  for (const mode of ["frame", "exact"]) {
    const d = jointFixture(mode, 1800), r = d.report;
    Object.assign(r, { updates: 1, windows: [], boundaries: [], status: "WARMING_UP", available: false,
      lastUpdateId: mode === "frame" ? String(BigInt(r.start.updateId) + 1n) : 101,
      lastRawGameTick: r.startRawGameTick + 6 });
    assert.equal((await verify(d, modes[mode])).assessment.status, "PENDING");
    if (mode === "frame") r.lastRawGameTick += 0.25;
    else r.status = "WAITING_BOUNDARY";
    await assert.rejects(verify(d, modes[mode]));
  }
});

test("旧世界、无原账和含 V2 预览信号的伪装请求都不能执行或重试", async () => {
  const data = readyJoint();
  const options = { ...live, segment: 0, confirmationDigest: data.planDigest };
  for (const code of ["WORLD_SESSION_CHANGED", "PLAN_NOT_FOUND"]) {
    const b = mockTransport(data, () => { throw new BridgeRpcError(code, "not current", "bridge"); });
    const result = await runIndustrialAction("execute", data, options, b);
    assert.equal(result.status, "UNKNOWN");
    assert.equal(result.retryAllowed, false);
    assert.deepEqual(b.calls, ["l2_planning.get_industrial_status"]);
  }
  for (const flags of [{ schemaVersion: 2 }, { previewOnly: true }, { reservedDrills: [] }, { executable: false },
    { freezeRef: {} }, { conditional: true }, { reservedDrillSites: [] }]) {
    const b = mockTransport(data);
    await assert.rejects(runIndustrialAction("execute", { ...data, ...flags }, options, b));
    assert.equal(b.discoveries(), 0);
  }
  const b = mockTransport(data);
  await assert.rejects(runIndustrialAction("unregistered", data, { ...live, segment: 0 }, b));
  assert.equal(b.calls.length, 0);
});

test("计量的开始、读取、停止均需独立核实身份及前后施工回执，不能代停其他方案", async () => {
  for (const action of ["start-meter", "get-meter", "stop-meter"]) {
    const data = jointFixture();
    const opts = { ...live, windowMode: "frame", ...(action !== "start-meter" && { meterId: "7" }) };
    const good = mockTransport(data, (method, params) => {
      if (!method.endsWith("_line_meter")) return;
      assert.equal(params.windowMode, "frame");
      assert.equal(params.worldSessionId, data.receipt.worldSessionId);
      if (method.endsWith("start_line_meter")) {
        assert.deepEqual(params.buildingIds, data.receipt.items.map(i => i.buildingId));
        assert.deepEqual(params.items, products);
        assert.equal(params.planDigest, data.planDigest);
      } else assert.equal(params.meterId, "7");
      if (method.endsWith("stop_line_meter")) return { session: data.meterSession, result: { ...data.report, stopped: true } };
    });
    assert.equal((await runIndustrialAction(action, data, opts, good)).assessment.status, "PASSED");
    assert.equal(good.discoveries(), good.calls.length * 2 + 1);
    for (const change of ["missing", "wrong", "team", "damage", "unstopped", "invalid"]) {
      if (change === "unstopped" && action !== "stop-meter") continue;
      const b = mockTransport(data, (method, _, count) => {
        if (count === 1) return;
        if (method.endsWith("get_industrial_status")) {
          if (change === "damage") return { result: { ...data.receipt, queueSize: 1 }, session: data.executionSession };
          return;
        }
        const result = structuredClone(data.report);
        if (change === "missing") return { result, session: null };
        if (change === "wrong") result.planDigest = "b".repeat(64);
        if (change === "team") result.team = "other";
        if (change === "invalid") result.reportVersion = 3;
        if (method.endsWith("stop_line_meter") && change !== "unstopped") result.stopped = true;
        return { result, session: data.meterSession };
      });
      await assert.rejects(runIndustrialAction(action, data, opts, b));
      if (["missing", "wrong", "team", "invalid"].includes(change)) {
        assert.ok(!b.calls.includes("l2_planning.stop_line_meter"));
      }
    }
  }
});

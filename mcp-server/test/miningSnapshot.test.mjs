import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { BridgeRpcError } from "../dist/bridgeClient.js";
import {
  BridgePlanningClient, MiningLayoutSchema, replayIndustrialSnapshot, replayMiningSnapshot,
} from "../dist/planning/bridgePlanningClient.js";
import { MINING_LIMITS, readMiningPages } from "../dist/planning/miningSnapshot.js";

const request = {
  bounds: { x: 0, y: 0, width: 256, height: 64 }, core: { x: 196, y: 24 },
  seed: { x: 63, y: 23, resourceId: "item:copper" }, products: ["item:copper"],
};

test("冻结只走一次只读入口，拒绝超界和缺失会话", async () => {
  const calls = [];
  const client = new BridgePlanningClient({ async callWithEnvelope(method, params) {
    calls.push({ method, params });
    return { session: null, result: {} };
  } });
  await assert.rejects(client.getMiningSnapshot({ ...request, bounds: { x: 0, y: 0, width: 16385, height: 1 } }));
  await assert.rejects(client.getMiningSnapshot({ ...request, ignoreUnits: true }));
  await assert.rejects(client.getMiningSnapshot(request), { code: "NO_WORLD" });
  assert.deepEqual(calls, [{ method: "l2_planning.freeze_mining_snapshot", params: request }]);
});

const hash = (s) => createHash("sha256").update(s).digest("hex");

function transport(wire) {
  const calls = [];
  const bridge = { async callWithEnvelope(method, params) {
    calls.push({ method, params });
    if (method === "l2_planning.freeze_mining_snapshot") return wire.frozen;
    assert.deepEqual(params.freezeRef, wire.frozen.result.freezeRef);
    if (method === "l2_planning.get_mining_snapshot_page") return wire.pages[params.pageIndex];
    assert.equal(method, "l2_planning.check_mining_placements");
    const row = wire.checked;
    if (row.ok === false) throw new BridgeRpcError(row.error.code, row.error.message, "bridge", method, undefined, row.session);
    return row;
  } };
  return { bridge, calls, client: new BridgePlanningClient(bridge) };
}

// 重算摘要后仍须拒绝坐标、边界和实体归属错误，不能只依靠篡改检测通过负例。
function seal(wire, manifest) {
  const header = wire.frozen.result;
  header.manifest = JSON.stringify(manifest);
  header.freezeRef.globalDigest = hash(header.manifest);
  for (const page of wire.pages) page.result.freezeRef = structuredClone(header.freezeRef);
}

function replacePage(wire, index, mutate) {
  const manifest = JSON.parse(wire.frozen.result.manifest);
  const r = wire.pages[index].result;
  const data = JSON.parse(r.payload);
  mutate(data, manifest);
  r.payload = JSON.stringify(data);
  const descriptor = manifest.pages[index];
  descriptor.digest = hash(r.payload);
  manifest.pageBytes += Buffer.byteLength(r.payload) - descriptor.bytes;
  descriptor.bytes = Buffer.byteLength(r.payload);
  seal(wire, manifest);
}

/** 纯分页夹具故意使用非零原点、跨列分割和不满一页的尾块。完整工业事实另跑原生回放。 */
function pagesFixture() {
  const frame = { updateId: "9007199254740993", tickBits: "4054100000000000", sampledTick: 80 };
  const ref = { ...frame, freezeId: "a", bridgeInstanceId: "bridge", worldSessionId: "map", sectorId: 3 };
  const body = { schemaVersion: 2, readOnly: true, modifiesWorld: false, queuedCount: 0, status: "CURRENT", reasonCodes: [] };
  const session = { worldSessionId: "map", sectorId: 3, tick: 80 };
  const input = { ...request, bounds: { x: 17, y: 9, width: 180, height: 25 } };
  const result = { ...body, freezeRef: ref };
  const wire = { request: input, frozen: { session, result }, pages: [] };
  const manifest = { schemaVersion: 2, freezeId: "a", frame, request: input, ttlMs: 60000,
    facts: { scan: {} }, pages: [], pageBytes: 0 };
  for (const pageIndex of [0, 1]) {
    const offset = 4096 * pageIndex, count = Math.min(4096, 4500 - offset);
    const tiles = Array.from({ length: count }, (_, i) => ({
      x: 17 + Math.floor((offset + i) / 25), y: 9 + (offset + i) % 25,
    }));
    const payload = JSON.stringify({ freezeId: "a", pageIndex, offset, tiles, buildings: [], drillSites: [], oreTiles: [] });
    const bytes = Buffer.byteLength(payload);
    manifest.pageBytes += bytes;
    manifest.pages.push({ pageIndex, offset, count, bytes, digest: hash(payload) });
    wire.pages.push({ session: { ...session, tick: 81 + pageIndex }, result: { ...body, pageIndex, payload } });
  }
  seal(wire, manifest);
  return wire;
}

const collect = (wire) => readMiningPages(transport(wire).bridge, 1234, wire.request);

test("非零原点按全局坐标收齐后才交出空间事实，分页信封可随局推进", async () => {
  const wire = pagesFixture();
  const result = await collect(wire);
  assert.equal(result.tiles.length, 4500);
  assert.deepEqual(result.tiles[4095], { x: 180, y: 29 });
  assert.deepEqual(result.tiles[4096], { x: 180, y: 30 });
  assert.equal(result.freezeRef.updateId, "9007199254740993");
  assert.equal(result.freezeRef.sampledTick, 80);
});

test("缺块、重块、乱序、超限、跨冻结或同整数 tick 的异帧均不得拼入", async () => {
  for (const mutate of [
    (w) => w.pages.pop(), (w) => { w.pages[1] = w.pages[0]; }, (w) => w.pages.reverse(),
    (w) => { w.frozen.result.manifest += " "; }, (w) => { w.pages[1].result.payload += " "; },
    (w) => { w.pages[1].result.freezeRef.freezeId = "b"; }, (w) => { w.pages[0].result.freezeRef.updateId = "9007199254740992"; },
    (w) => { w.pages[0].result.freezeRef.tickBits = "4054200000000000"; },
    (w) => { w.pages[1].session.worldSessionId = "different"; }, (w) => { w.pages[1].session.tick = 80; },
    (w) => { w.pages[0].session.sectorId = 4; }, (w) => { w.pages[0].result.queuedCount = 1; },
    (w) => { w.pages[0].result.modifiesWorld = true; }, (w) => { w.pages[1].result.freezeRef.updateId = "abc"; },
  ]) {
    const w = pagesFixture();
    mutate(w);
    await assert.rejects(collect(w), (e) => e.name === "MiningSnapshotError" || e.name === "ZodError", String(mutate));
  }
  for (const mutate of [
    (m) => m.pages.pop(), (m) => m.pages.push(m.pages[0]), (m) => m.pages.reverse(), (m) => { m.pages[1].offset--; },
    (m) => { m.pages[0].count++; }, (m) => { m.pages[1].bytes = MINING_LIMITS.pageBytes + 1; },
    (m) => { m.pageBytes = MINING_LIMITS.bytes + 1; }, (m) => { m.request.seed.x++; },
    (m) => { m.frame.updateId = "9007199254740992"; }, (m) => { m.facts.tiles = []; },
  ]) {
    const w = pagesFixture();
    const m = JSON.parse(w.frozen.result.manifest);
    mutate(m);
    seal(w, m);
    await assert.rejects(collect(w), String(mutate));
  }
});

test("即便重算全部摘要，越界、漏格、重格、错页建筑和钻位也会被拒绝", async () => {
  for (const mutate of [
    (p) => { p.tiles[1] = p.tiles[0]; }, (p) => { p.tiles[0].y = 34; }, (p) => p.tiles.pop(),
    (p) => { p.tiles[0] = { x: 17, y: 9 }; }, (p) => { p.pageIndex = 0; }, (p) => { p.freezeId = "b"; },
    (p) => p.buildings.push({ x: 180, y: 29 }), (p) => p.drillSites.push({ x: 17, y: 9 }),
    (p) => p.oreTiles.push({ x: 180, y: 28 }),
  ]) {
    const w = pagesFixture();
    replacePage(w, 1, mutate);
    await assert.rejects(collect(w), { code: "INVALID_PAGE" }, String(mutate));
  }
});

test("整组结构上限含等号，上限加一不得拆分，复用必须带实物编号", async () => {
  const placements = Array.from({ length: 1024 }, (_, x) => ({
    facilityId: "belt-" + x, blockId: "conveyor", position: { x, y: 1 }, rotation: 0,
  }));
  const links = Array.from({ length: 4096 }, () => ({
    fromFacilityId: "belt-0", toFacilityId: "core", resourceId: "item:copper",
  }));
  assert.ok(MiningLayoutSchema.safeParse({ placements, links }).success);
  const { calls, client } = transport({});
  for (const layout of [
    { placements: [...placements, { ...placements[0], facilityId: "extra" }], links },
    { placements, links: [...links, links[0]] }, { placements, links, ignoreUnits: true },
    { placements: [{ ...placements[0], reusedExisting: true }], links: [links[0]] },
    { placements: [{ ...placements[0], buildingId: 21 }], links: [links[0]] },
  ]) await assert.rejects(client.checkMiningPlacements({}, layout), { name: "ZodError" });
  assert.equal(calls.length, 0);
});

// 原生回放仅接收显式标准输入。测试期间不发现、连接或启动游戏。
if (process.argv.includes("--native")) {
  const wire = JSON.parse(readFileSync(0, "utf8").trim());
  test("区域和布局均在旧限制以内，2049 格连通矿仍然只准预览", async () => {
    const { dense } = wire;
    const { client, calls } = transport(dense);
    const frozen = await client.getMiningSnapshot(dense.request);
    assert.equal(frozen.scan.scannedCount, 2049);
    assert.ok(frozen.tiles.length < 4096 && dense.layout.placements.length < 256 && dense.layout.links.length < 1024);
    const receipt = await client.checkMiningPlacements(frozen, dense.layout);
    assert.equal(receipt.previewOnly, true);
    assert.equal(receipt.executable, false);
    assert.equal(calls.length, 3);
  });

  test("官方 160.9 双线各 130 格跨块冻结与一次整组预检", async () => {
    const { client, calls } = transport(wire);
    const frozen = await client.getMiningSnapshot(wire.request);
    assert.match(frozen.snapshotRef.gameVersion, /160\.9/);
    assert.equal(frozen.schemaVersion, 2);
    assert.equal(frozen.freezeRef.updateId, "9007199254740993");
    assert.equal(frozen.bounds.maxTiles, 16384);
    assert.equal(frozen.tiles.length, 16384);
    assert.equal(frozen.scan.oreTiles.length, 150);
    assert.equal(frozen.storage.freeByProduct["item:copper"], 10000);
    assert.equal(frozen.coreReceiveCapacity.value, null);
    assert.deepEqual(frozen.transportProfiles.map((p) => p.basis), ["conveyor-displayedSpeed", "junction-displayedSpeed"]);
    assert.ok(frozen.transportProfiles.every((p) => p.itemsPerSec > 0 && p.evidenceRef.startsWith(frozen.snapshotRef.snapshotId)));
    assert.equal(frozen.transportProfiles[1].independentAxes, true);
    assert.equal(frozen.tiles.filter((t) => t.building?.x === 127).length, 4);
    assert.equal(frozen.drillSites.filter((s) => s.x === 63 && s.y === 22 && s.effectiveOreCount === 4).length, 2);
    assert.throws(() => replayIndustrialSnapshot(frozen));
    const checked = await client.checkMiningPlacements(frozen, wire.layout);
    assert.equal(checked.preflight.itemCount, 262);
    assert.deepEqual(checked.preflight.totalCost, { copper: 284 });
    assert.equal(checked.previewOnly, true);
    assert.equal(checked.executable, false);
    assert.equal(checked.queuedCount, 0);
    assert.equal(checked.sameFrame, true);
    assert.deepEqual(calls.at(-1).params, { freezeRef: wire.frozen.result.freezeRef, ...wire.layout });
    assert.equal(calls.length, 6);
    const later = await transport({ ...wire, checked: wire.later }).client.checkMiningPlacements(frozen, wire.layout);
    assert.equal(later.sameFrame, false);
    assert.equal(later.checkedFrame.updateId, "9007199254740994");
    assert.equal(later.checkedFrame.sampledTick, frozen.sampledTick);
    assert.notEqual(later.checkedFrame.tickBits, frozen.freezeRef.tickBits);
    assert.notEqual(later.checkedFrame.updateId, frozen.freezeRef.updateId);
    const rejected = transport({ ...wire, checked: wire.rejected });
    await assert.rejects(rejected.client.checkMiningPlacements(frozen, wire.overlap), { code: "INTRA_BLUEPRINT_OVERLAP" });
    assert.equal(rejected.calls.length, 1);
    // 逐项都能放下，漏报中间连接仍使整组失败。保留原生拒因，不得拆单重试。
    const incomplete = transport({ ...wire, checked: wire.incomplete });
    const partial = wire.incomplete.result;
    assert.equal(partial.preflight.allPlacementsValid, true);
    assert.equal(partial.queuedCount, 0);
    await assert.rejects(incomplete.client.checkMiningPlacements(frozen, partial.checkedLayout),
      (e) => e.code === "PREFLIGHT_REJECTED" && e.reasonCodes.includes("OUTLET_LINK_MISMATCH"));
    assert.equal(incomplete.calls.length, 1);
  });

  test("原生三钻五格多接触只计一次，单次冻结提供压机配方和成品回核证据", async () => {
    const { plant } = wire;
    const { client, calls } = transport(plant);
    const frozen = await client.getMiningSnapshot(plant.request);
    const replay = JSON.parse(JSON.stringify(frozen));
    assert.deepEqual(replayMiningSnapshot(replay), frozen);
    assert.equal(Object.isFrozen(frozen), true);
    assert.throws(() => { frozen.tiles[0].unitOccupied = true; }, TypeError);
    assert.throws(() => { frozen.freezeRef.freezeId = "other"; }, TypeError);
    assert.equal(Object.isFrozen(replay.recipeFacts[0].response.producers), false);
    assert.equal(frozen.recipeFacts.length, 1);
    assert.equal(frozen.recipeFacts[0].blockId, "graphite-press");
    const result = await client.checkMiningPlacements(replay, plant.layout);
    assert.deepEqual(result.outlets.map((o) => o.contactIds.length), [2, 2, 1, 1]);
    assert.deepEqual(result.outlets.map((o) => o.terminalId), ["press", "press", "press", "core"]);
    assert.equal(result.previewOnly, false);
    assert.equal(result.executable, false);
    replay.tiles[0].unitOccupied = !replay.tiles[0].unitOccupied;
    await assert.rejects(client.checkMiningPlacements(replay, plant.layout), { code: "INVALID_INDUSTRIAL_SNAPSHOT" });
    await assert.rejects(client.checkIndustrialPlacements(frozen, plant.layout));
    assert.equal(calls.length, 3);
  });

  test("原生回包重新签摘要后仍拒绝跨块错归属、裁剪、假邻接和漏有效格", async () => {
    for (const [page, mutate] of [
      [1, (p) => { p.tiles.find((t) => t.x === 127 && t.y === 35).building = null; }],
      [2, (p) => { p.tiles.find((t) => t.x === 128 && t.y === 35).building.x++; }],
      [2, (p) => { p.tiles.find((t) => t.x === 128 && t.y === 35).building.acceptedItems = ["lead"]; }],
      [1, (p) => { p.buildings[0].neighborIds.push(123); }],
      [0, (p) => { p.drillSites.find((d) => d.x === 63 && d.y === 22).effectiveOreTiles.pop(); }],
      [0, (p) => { p.oreTiles.pop(); }],
      [1, (p, m) => { m.facts.scan.scannedCount--; p.oreTiles.pop(); }],
      [0, (p, m) => { m.facts.storage.freeByProduct["item:copper"]++; }],
      [0, (p, m) => { m.facts.transportProfiles[0].itemsPerSec = null; }],
      [0, (p, m) => { m.facts.snapshotRef.gameVersion = "old"; }],
    ]) {
      const w = structuredClone({ request: wire.request, frozen: wire.frozen, pages: wire.pages });
      replacePage(w, page, mutate);
      await assert.rejects(transport(w).client.getMiningSnapshot(w.request),
        (e) => ["INVALID_INDUSTRIAL_SNAPSHOT", "INVALID_MINING_SNAPSHOT", "FREEZE_MISMATCH"].includes(e.code), String(mutate));
    }
  });

  test("整组回执逐项校验，拒绝错帧、换终点、漏接触、改成本及伪造施工能力", async () => {
    const { plant } = wire;
    const frozen = await transport(plant).client.getMiningSnapshot(plant.request);
    for (const mutate of [
      (r) => { r.freezeRef.updateId = "888"; }, (r) => { r.checkedFrame.updateId = "888"; },
      (r) => { r.checkedFrame.tickBits = "4054100000000000"; }, (r) => { r.checkedSnapshotId = "a".repeat(64); },
      (r) => { r.executable = true; }, (r) => { r.queuedCount = 1; }, (r) => { r.modifiesWorld = true; },
      (r) => { r.outlets[0].terminalId = "other"; }, (r) => { r.outlets[0].contactIds.pop(); },
      (r) => { r.outlets[0].terminalId = "feed25"; }, (r) => { r.outlets[0].contactIds.reverse(); },
      (r) => { r.outlets[0].terminalId = "core"; r.outlets[0].terminalBuildingId = frozen.core.id; },
      (r) => { r.outlets[0].terminalBuildingId = 44; }, (r) => { r.outlets.pop(); },
      (r) => { r.checkedLayout.links.pop(); }, (r) => { r.preflight.items.pop(); },
      (r) => { r.preflight.totalCost.copper = 0; }, (r) => { r.preflight.ignoreUnits = true; },
    ]) {
      const w = structuredClone(plant);
      mutate(w.checked.result);
      const { client, calls } = transport(w);
      await assert.rejects(client.checkMiningPlacements(frozen, w.layout), String(mutate));
      assert.equal(calls.length, 1);
    }
  });
}

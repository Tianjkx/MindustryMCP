import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { freezeJointMiningSnapshot, checkJointMiningPlacements, JointMiningLayoutSchema, JointMiningRequestSchema } from "../dist/planning/jointMiningSnapshot.js";

const request = {
  bounds: { x: 0, y: 0, width: 256, height: 64 }, core: { x: 196, y: 24 },
  seeds: [{ x: 182, y: 23, resourceId: "item:copper" }, { x: 182, y: 25, resourceId: "item:lead" }],
  products: ["item:copper", "item:lead"],
};

test("联合入口在 RPC 前拒绝拆错种子、越界及注入字段", async () => {
  let calls = 0;
  const bridge = { async callWithEnvelope() { calls++; } };
  for (const bad of [{ products: ["item:copper"] }, { seeds: request.seeds.toReversed() },
    { bounds: { ...request.bounds, width: 257 } }, { executable: true }]) {
    await assert.rejects(freezeJointMiningSnapshot(bridge, { ...request, ...bad }));
  }
  assert.equal(calls, 0);
  await assert.rejects(freezeJointMiningSnapshot(bridge, request));
  assert.equal(calls, 1);
});

test("布局拒绝超限、伪造桥及预留项", () => {
  const p = { facilityId: "belt", blockId: "conveyor", position: { x: 1, y: 2 }, rotation: 0 };
  const l = { fromFacilityId: "belt", toFacilityId: "core", resourceId: "item:lead" };
  for (const placements of [[{ ...p, bridgeTargetId: "core" }], [{ ...p, reserved: true }], Array(1025).fill(p)]) {
    assert.throws(() => JointMiningLayoutSchema.parse({ placements, links: [l] }));
  }
  assert.throws(() => JointMiningLayoutSchema.parse({ placements: [p], links: Array(4097).fill(l) }));
});

test("同料入口只接受一至五个不同坐标且保持旧模式约束", () => {
  const seeds = Array.from({ length: 5 }, (_, x) => ({ ...request.seeds[0], x }));
  const multi = { ...request, mode: "multi_cluster_v1", products: ["item:copper"], seeds };
  for (let n = 1; n <= 5; n++) JointMiningRequestSchema.parse({ ...multi, seeds: seeds.slice(0, n) });
  for (const bad of [[], [...seeds, request.seeds[0]], request.seeds, [seeds[0], seeds[0]]])
    assert.throws(() => JointMiningRequestSchema.parse({ ...multi, seeds: bad }));
  assert.throws(() => JointMiningRequestSchema.parse({ ...multi, mode: undefined }));
});

function transport(w) {
  return { async callWithEnvelope(method, params) {
    switch (method) {
      case "l2_planning.freeze_joint_mining_snapshot":
        assert.deepEqual(params, w.request);
        return w.start;
      case "l2_planning.get_joint_mining_manifest":
        assert.deepEqual(params, { freezeId: w.start.result.freezeId });
        return w.frozen;
      case "l2_planning.get_joint_mining_page":
        assert.deepEqual(params.freezeRef, w.frozen.result.freezeRef);
        return w.pages[params.pageIndex];
      case "l2_planning.check_joint_mining_placements":
        assert.deepEqual(params, { freezeRef: w.frozen.result.freezeRef, ...w.layout });
        return w.checked;
      default: assert.fail(method);
    }
  } };
}

// 只消费离线自检导出的真实回包，不发现或连接游戏。
function reseal(w, raw, index = 2) {
  const hash = (kind, text) => createHash("sha256").update("joint-mining-" + kind + "-v3\n" + text).digest("hex");
  const h = w.frozen.result, m = JSON.parse(h.manifest), d = m.pages[index];
  w.pages[index].result.payload = raw;
  m.pageBytes += Buffer.byteLength(raw) - d.bytes;
  d.bytes = Buffer.byteLength(raw);
  d.digest = hash("page", raw);
  h.manifest = JSON.stringify(m);
  h.freezeRef.globalDigest = hash("manifest", h.manifest);
  for (const p of w.pages) p.result.freezeRef = h.freezeRef;
}

for (const [path, block, size] of [
  [process.env.MULTI_MINING_WIRE, "core-shard", 3],
  [process.env.MULTI_FOUNDATION_WIRE, "core-foundation", 4],
]) {
  if (!path) continue;
  const wire = JSON.parse(readFileSync(path, "utf8"));
  const read = w => freezeJointMiningSnapshot(transport(w), w.request);
  test(block + " 原生足迹、下界和整案预检", async () => {
    const s = await read(wire);
    assert.equal(s.core.blockId, block);
    assert.deepEqual(s.core.footprint, { minX: 195, minY: 23, maxX: 194 + size, maxY: 22 + size, size, offset: -1 });
    assert.deepEqual(s.scan.minimumBounds, { x: 181, y: 19, width: 15 + size, height: 9 });
    const result = await checkJointMiningPlacements(transport(wire), s, wire.layout);
    assert.ok(result.canPlace && !result.executable && result.queuedCount === 0);
  });
  test(block + " 重算摘要后仍拒绝伪造核心和下界", async () => {
    const changes = [
      f => f.core.footprint.offset--, f => f.core.x++, f => f.core.footprint.minY++,
      f => f.core.footprint.maxX--, f => f.scan.minimumBounds.width--, f => f.scan.minimumBounds.y++,
      f => f.core.blockId = "core-bastion",
    ];
    if (size === 4) changes.unshift(f => {
      const fp = f.core.footprint;
      fp.size--;
      fp.maxX--;
      fp.maxY--;
      f.scan.minimumBounds.width--;
    });
    for (const change of changes) {
      const w = structuredClone(wire);
      const m = JSON.parse(w.frozen.result.manifest);
      change(m.facts);
      w.frozen.result.manifest = JSON.stringify(m);
      reseal(w, w.pages[2].result.payload);
      await assert.rejects(read(w), { code: "INVALID_JOINT_SNAPSHOT" }, String(change));
    }
  });
  test(block + " 实体和逐格占地须与核心一致", async () => {
    for (const change of [b => b.size++, b => b.footprint.maxY--, b => b.block = "core-bastion",
      (b, t) => t.building.x++, (b, t) => t.building = null, (b, t, outside) => outside.building = t.building]) {
      const w = structuredClone(wire);
      const page = JSON.parse(w.pages[3].result.payload);
      const at = (x, y) => page.tiles.find(t => t.x === x && t.y === y);
      change(page.buildings.find(b => b.core), at(194 + size, 22 + size), at(200, 24));
      reseal(w, JSON.stringify(page), 3);
      await assert.rejects(read(w), { code: "INVALID_JOINT_SNAPSHOT" }, String(change));
    }
  });
}

if (process.env.MULTI_MINING_WIRE) {
  const wire = JSON.parse(readFileSync(process.env.MULTI_MINING_WIRE, "utf8"));
  const read = w => freezeJointMiningSnapshot(transport(w), w.request);
  test("同料五片乱序种子按绝对坐标编号，跨片混矿只认有效格", async () => {
    const s = await read(wire);
    assert.deepEqual(s.scan.clusters.map(c => c.seed.x), [182, 183, 186, 187, 196]);
    assert.deepEqual(s.scan.previewReasons, ["ORIGINAL_SCOPE_LIMIT"]);
    assert.deepEqual(s.scan.minimumBounds, { x: 181, y: 19, width: 18, height: 9 });
    assert.equal(s.scan.scannedCount, 5);
    const r = await checkJointMiningPlacements(transport(wire), s, wire.layout);
    assert.ok(r.canPlace && r.previewOnly && !r.executable && r.queuedCount === 0);
    assert.deepEqual(r.outlets.map(o => o.oreClaims.map(t => t.clusterId)), [[0, 1], [2, 3], [4]]);
    assert.ok(Object.isFrozen(r.outlets[0].oreClaims[0]));
    for (const change of [v => v.oreClaims.pop(), v => v.oreClaims[0].clusterId++,
      v => v.oreClaims[0] = v.oreClaims[1], v => v.oreClaims[0].y++]) {
      const w = structuredClone(wire);
      change(w.checked.result.outlets[0]);
      await assert.rejects(checkJointMiningPlacements(transport(w), s, w.layout), /归属|冒领/);
    }
    const w = structuredClone(wire);
    w.checked.result.previewOnly = false;
    await assert.rejects(checkJointMiningPlacements(transport(w), s, w.layout), /范围/);
  });
  test("重算摘要也拒绝跨片冒领、截断、伪造扫描及下界", async () => {
    for (const change of [p => p.oreTiles.pop(), p => p.oreTiles[0].clusterId++, p => p.oreTiles.reverse().fill(p.oreTiles[0])]) {
      const w = structuredClone(wire);
      const p = JSON.parse(w.pages[2].result.payload);
      change(p);
      reseal(w, JSON.stringify(p));
      await assert.rejects(read(w), /矿格|扫描/);
    }
    for (const change of [s => s.scannedCount--, s => s.clusters.reverse(), s => s.minimumBounds.width--,
      s => s.previewReasons.pop()]) {
      const w = structuredClone(wire);
      const m = JSON.parse(w.frozen.result.manifest);
      change(m.facts.scan);
      w.frozen.result.manifest = JSON.stringify(m);
      reseal(w, w.pages[2].result.payload);
      await assert.rejects(read(w), /扫描|片号|下界/);
    }
  });
}

if (process.env.JOINT_MINING_MIXED_WIRE) {
  const mixed = JSON.parse(readFileSync(process.env.JOINT_MINING_MIXED_WIRE, "utf8"));
  const read = w => freezeJointMiningSnapshot(transport(w), request);
  for (const kind of ["mechanical-drill", "pneumatic-drill"]) {
    const siteAt = (rows, x, y) => rows.find(s => s.drillBlockId === kind && s.x === x && s.y === y);
    test(kind + " 原生混矿、完整铅矿和未选铜矿均有效", async () => {
      const s = await read(mixed);
      assert.deepEqual(s.scan.clusters.map(c => c.scannedCount), [36, 12]);
      assert.equal(siteAt(s.drillSites, 182, 25).effectiveOreCount, 4);
      assert.equal(siteAt(s.drillSites, 182, 24).resourceId, "item:lead");
      assert.equal(siteAt(s.drillSites, 63, 23).resourceId, "item:copper");
      assert.ok(!s.scan.oreTiles.some(p => p.x === 63));
    });
    for (const y of [25, 24]) {
      test(kind + (y === 25 ? " 拒绝删格同步减数" : " 拒绝平局换矿并替换有效格"), async () => {
        const w = structuredClone(mixed);
        const page = JSON.parse(w.pages[2].result.payload);
        const site = siteAt(page.drillSites, 182, y);
        assert.equal(site.resourceId, "item:lead");
        assert.equal(site.effectiveOreCount, y === 25 ? 4 : 2);
        if (y === 25) {
          site.effectiveOreTiles.pop();
          site.effectiveOreCount--;
        } else {
          site.resourceId = "item:copper";
          for (const p of site.effectiveOreTiles) p.y = 24;
        }
        reseal(w, JSON.stringify(page));
        await assert.rejects(read(w), /钻位主矿或有效格不符/);
      });
    }
  }
}

if (process.env.JOINT_MINING_WIRE) {
  const wire = JSON.parse(readFileSync(process.env.JOINT_MINING_WIRE, "utf8"));
  const read = w => freezeJointMiningSnapshot(transport(w), request);
  test("官方双矿回包保留原始帧、物理终点与总成本", async () => {
    const s = await read(wire);
    assert.equal(s.freezeRef.updateId, "9007199254740993");
    assert.equal(s.tiles.length, 16384);
    assert.equal(s.scan.oreTiles.length, 2);
    assert.throws(() => { s.tiles[0].x++; });
    const result = await checkJointMiningPlacements(transport(wire), s, wire.layout);
    assert.equal(result.canPlace, true);
    assert.equal(result.executable, false);
    assert.deepEqual(result.preflight.totalCost, { copper: 62, lead: 24 });
    for (const change of [r => r.executable = true, r => r.previewOnly = false, r => r.queuedCount++,
      r => r.preflight.totalCost.copper++, r => r.outlets[0].contactIds.pop(),
      r => r.outlets[0].terminalBuildingId++, r => r.checkedLayout.placements[2].bridgeTargetId = "lead188"]) {
      const w = structuredClone(wire);
      change(w.checked.result);
      await assert.rejects(checkJointMiningPlacements(transport(w), s, w.layout));
    }
  });
  test("拒绝拼页、换局、缺页、异帧与摘要失配", async () => {
    for (const change of [w => w.pages.pop(), w => w.pages[0].session.worldSessionId += "x",
      w => w.pages[0].result.freezeRef.bridgeInstanceId += "x", w => w.pages[0].result.pageIndex++,
      w => w.start.result.updateId = "1", w => w.pages[0].result.payload += " "]) {
      const w = structuredClone(wire);
      change(w);
      await assert.rejects(read(w));
    }
  });
  test("重签摘要也不能漏格、漏矿或重复键", async () => {
    for (const change of [s => s.replace('"oreTiles":[', '"oreTiles":[],"oreTiles":['),
      s => s.replace('"x":128', '"x":129'), s => s.replace('"resourceId":"item:lead"', '"resourceId":"item:coal"')]) {
      const w = structuredClone(wire), page = w.pages[2].result;
      const raw = change(page.payload);
      assert.notEqual(raw, page.payload);
      reseal(w, raw);
      await assert.rejects(read(w));
    }
  });
}

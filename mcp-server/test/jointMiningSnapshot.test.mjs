import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { freezeJointMiningSnapshot, checkJointMiningPlacements, JointMiningLayoutSchema } from "../dist/planning/jointMiningSnapshot.js";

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
    const hash = (kind, raw) => createHash("sha256").update("joint-mining-" + kind + "-v3\n" + raw).digest("hex");
    for (const change of [s => s.replace('"oreTiles":[', '"oreTiles":[],"oreTiles":['),
      s => s.replace('"x":128', '"x":129'), s => s.replace('"resourceId":"item:lead"', '"resourceId":"item:coal"')]) {
      const w = structuredClone(wire), h = w.frozen.result, m = JSON.parse(h.manifest), page = w.pages[2].result;
      const raw = change(page.payload);
      assert.notEqual(raw, page.payload);
      page.payload = raw;
      const d = m.pages[2];
      m.pageBytes += Buffer.byteLength(raw) - d.bytes;
      d.bytes = Buffer.byteLength(raw);
      d.digest = hash("page", raw);
      h.manifest = JSON.stringify(m);
      h.freezeRef.globalDigest = hash("manifest", h.manifest);
      for (const p of w.pages) p.result.freezeRef = h.freezeRef;
      await assert.rejects(read(w));
    }
  });
}

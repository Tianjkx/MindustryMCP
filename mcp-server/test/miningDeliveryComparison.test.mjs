import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compareMiningDelivery as compare } from "../dist/planning/miningDeliveryComparison.js";
import { example, parseEvidence, stamp } from "../../scripts/verify-mining-joint-acceptance.mjs";

function setFlow(run, ore, windows) {
  let sum = 0;
  const drill = run.projection.sources.find(s => s.ore === ore);
  windows.forEach((n, i) => {
    const b = run.boundaries[i + 1];
    sum += n;
    b.core[ore] = 2900 + sum;
    b.produced[ore] = b.delivered[ore] = sum;
    b.outlets[drill.id] = { sent: sum, produced: sum, stored: 0 };
  });
}

function lastStep(run, step) {
  const b = run.boundaries[3];
  b.time = stamp(6599 + step, 6600);
  b.segment.maxFrameStart = b.segment.previousFrame;
  b.segment.maxFrameEnd = b.time;
}

function useMap(group, map) {
  for (const entry of [group, group.C, group.L, group.CL]) entry.identity.map = map;
}

for (const mode of ["exact", "frame"]) {
  test(mode + " 同图不同钻区可分别验收", () => {
    const data = example(mode);
    useMap(data.constrained, data.open.identity.map);
    assert.equal(compare(data).passed, true);
  });

  for (const change of ["预留", "保护", "排序", "重命名"]) {
    test(mode + " 同钻位仅改" + change + "，异图通过、同图拒收", () => {
      const data = example(mode);
      const { open, constrained: other } = data;
      other.mother = structuredClone(open.mother);
      for (const role of ["C", "L", "CL"]) {
        other[role].projection = structuredClone(open[role].projection);
      }
      for (const layout of [other.mother, other.C.projection, other.L.projection, other.CL.projection]) {
        if (change === "预留") layout.reservedMaterials = "a".repeat(64);
        if (change === "保护") layout.protection = "b".repeat(64);
        if (change === "排序") layout.sources.reverse();
        if (change === "重命名") {
          for (const source of layout.sources) source.id = "new-" + source.id;
        }
      }
      if (change === "重命名") {
        for (const run of [other.C, other.L, other.CL]) {
          for (const { id } of run.projection.sources) {
            for (const record of [run.entities, ...run.boundaries.map(b => b.outlets)]) {
              record[id] = record[id.slice(4)];
              delete record[id.slice(4)];
            }
          }
        }
      }
      assert.equal(compare(data).passed, true);
      useMap(other, open.identity.map);
      assert.deepEqual(compare(data), { passed: false, error: "REUSED_EVIDENCE" });
    });
  }

  test(mode + " 两地形、两矿 300/285 恰好通过，284 拒收且另一地形独立", () => {
    const data = example(mode);
    assert.equal(compare(data).passed, true);
    setFlow(data.constrained.CL, "lead", [95, 95, 94]);
    setFlow(data.constrained.CL, "copper", [120, 120, 120]);
    const result = compare(data);
    assert.equal(result.passed, false);
    assert.equal(result.open.passed, true);
    assert.equal(result.constrained.copper, true);
    assert.equal(result.constrained.lead, false);
  });

  test(mode + " 三窗总率足够也不能抵扣首窗 29", () => {
    const data = example(mode);
    setFlow(data.open.C, "copper", [40, 40, 40]);
    setFlow(data.open.CL, "copper", [29, 43, 43]);
    assert.equal(compare(data).open.error, "CL.copper.WINDOW_1");
    setFlow(data.open.CL, "copper", [30, 42, 43]);
    assert.equal(compare(data).passed, true);
  });
}

test("联产多一 tick 时 285 拒收，单跑同样延长后分别复算", () => {
  const data = example();
  lastStep(data.open.CL, 2);
  const result = compare(data);
  assert.equal(result.open.copper, false);
  assert.equal(result.open.lead, false);
  assert.deepEqual(result.open.CL.totalTicks, { numerator: "5401", denominator: "1" });
  lastStep(data.open.C, 2);
  assert.equal(compare(data).open.copper, true);
  assert.equal(compare(data).open.lead, false);
  lastStep(data.open.L, 2);
  assert.equal(compare(data).passed, true);
});

test("单帧 6 可用，超出拒收，超窗最低 31", () => {
  const data = example();
  lastStep(data.open.CL, 6);
  setFlow(data.open.CL, "copper", [130, 130, 30]);
  setFlow(data.open.CL, "lead", [100, 100, 100]);
  assert.equal(compare(data).open.error, "CL.copper.WINDOW_3");
  setFlow(data.open.CL, "copper", [130, 130, 31]);
  assert.equal(compare(data).passed, true);
  lastStep(data.open.CL, 6.00000001);
  assert.equal(compare(data).passed, false);
});

test("浮点减法显示 1800 的两侧，按原始位判断", () => {
  for (const fraction of [0.2, 0.25, 0.3]) {
    const data = example();
    const [b0, b1] = data.open.CL.boundaries;
    for (const [b, t] of [[b0, 1200], [b1, 3000]]) {
      b.time = stamp(t + fraction, t);
      b.segment.maxFrameStart = b.segment.previousFrame;
      b.segment.maxFrameEnd = b.time;
    }
    // 第二窗改为略长，避免后续窗口因平移而短缺。
    for (const [i, t] of [[2, 4800], [3, 6600]]) {
      const b = data.open.CL.boundaries[i];
      b.time = stamp(t + 0.5, t);
      b.segment.maxFrameStart = b.segment.previousFrame;
      b.segment.maxFrameEnd = b.time;
    }
    setFlow(data.open.CL, "copper", [30, 130, 130]);
    setFlow(data.open.CL, "lead", [100, 100, 100]);
    const result = compare(data);
    if (fraction === 0.25) assert.equal(result.passed, true);
    else assert.equal(result.open.error, fraction === 0.2 ? "BOUNDARY" : "CL.copper.WINDOW_1");
  }
});

for (const [name, mutate] of Object.entries({
  "跨图": (g, h) => { g.C.identity.map = h.identity.map; },
  "同图换档": (g, h) => { g.L.identity.save = h.identity.save; },
  "改运输骨架": g => { g.C.projection.transport.pop(); },
  "改接": g => { g.L.projection.edges = g.mother.protection; },
  "改朝向": g => { g.CL.projection.sources[0].rotation++; },
  "改预留": g => { g.C.projection.reservedMaterials = g.mother.edges; },
  "漏删专用源": g => { g.C.projection = g.mother; },
  "误删受测源": g => { g.CL.projection.sources.pop(); },
  "重用实物": g => { g.C.entities.d0 = g.C.entities.core; },
  "重用会话": g => { g.C.session = g.L.session; },
  "拼窗": g => { g.CL.boundaries[1] = g.C.boundaries[1]; },
  "原始位不符": g => { g.C.start.rawGameTickText = "0.1"; },
  "无效分母": g => { g.C.boundaries[2].time = g.C.boundaries[1].time; },
  "注入分母": g => { g.C.totalTicks = 5401; },
  "断采": g => { g.C.boundaries[1].segment.checkedUpdates--; },
  "缺预热": g => { g.C.start = stamp(1, 1); },
  "非首帧": g => { g.C.boundaries[1].segment.previousFrame = stamp(3000, 2999); },
  "跨模式": g => { g.L.identity.windowMode = "exact"; },
  "缺证": g => { delete g.C.checks.running; },
  "污染": g => { g.CL.checks.uncontaminated = false; },
  "满仓": g => { g.CL.checks.sufficientSpace = false; },
  "旁流": g => { g.C.boundaries[2].core.lead++; },
  "施工与启动库存不符": g => { g.C.spent.lead--; },
  "首点混入累计出口": g => { g.CL.boundaries[0].outlets.d0.sent++; },
  "守恒失配": g => { g.CL.boundaries[2].cache.lead++; },
  "末端失配": g => { g.L.boundaries[2].delivered.lead++; },
  "出口缺失": g => { delete g.CL.boundaries[3].outlets.d0; },
  "总量正确但单钻出口不平": g => { g.CL.boundaries[2].outlets.d0.sent--; },
  "不安全整数": g => { g.C.boundaries[2].core.copper = 2 ** 53; },
  "缺地形": (_g, _h, data) => { delete data.constrained; },
})) {
  test("拒收 " + name, () => {
    const data = example();
    mutate(data.open, data.constrained, data);
    assert.equal(compare(data).passed, false);
  });
}

test("exact 禁止 frame 超窗和分数边界", () => {
  const data = example("exact");
  lastStep(data.open.CL, 1.5);
  assert.equal(compare(data).open.error, "BOUNDARY");
  lastStep(data.open.CL, 2);
  assert.equal(compare(data).open.error, "BOUNDARY");
});

test("CLI 样例往返、错误退出与转义重复键", () => {
  const cli = fileURLToPath(new URL("../../scripts/verify-mining-joint-acceptance.mjs", import.meta.url));
  const call = (arg, input) => spawnSync(process.execPath, [cli, arg], { input, encoding: "utf8" });
  const sample = call("--example");
  assert.equal(sample.status, 0);
  const result = call("-", sample.stdout);
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).open.CL.copper, "285");
  assert.equal(call("-", "{}").status, 1);
  const duplicate = String.raw`{"open":1,"\u006fpen":2}`;
  assert.throws(() => parseEvidence(duplicate), /DUPLICATE_KEY/);
  assert.equal(call("-", duplicate).status, 2);
});

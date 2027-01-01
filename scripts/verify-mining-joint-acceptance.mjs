import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { compareMiningDelivery } from "../mcp-server/dist/planning/miningDeliveryComparison.js";

const digest = text => createHash("sha256").update(text).digest("hex");

export function stamp(tick, update) {
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleBE(tick);
  return { rawGameTickText: String(tick), rawGameTickBits: bytes.toString("hex"), updateId: String(update) };
}

// 仅为合同示例生成合成读数。实际驱动须从受信任回执独立提取所有字段。
export function example(windowMode = "frame") {
  function terrain(name, x) {
    const identity = {
      save: digest(name), map: digest(name + "-map"), rules: digest("rules"), content: digest("content"),
      version: "160.9", team: "blue", core: "core", background: digest("background"),
      initial: { copper: 3000, lead: 3000 }, windowMode,
    };
    const mother = {
      transport: ["core", "beltC", "beltL"].map(id => ({ id, facts: digest(name + id) })),
      edges: digest(name + "-edges"), protection: digest(name + "-protection"),
      reservedMaterials: digest("reserve"),
      sources: ["copper", "lead"].map((ore, i) => ({
        id: "d" + i, ore, block: "pneumatic-drill", x, y: 4 + i * 4, rotation: 0,
        outlet: i ? "beltL" : "beltC", footprint: digest(name + ore),
      })),
    };
    function run(role) {
      const session = name + "-" + role, meter = session + "-meter";
      const projection = structuredClone(mother);
      if (role !== "CL") projection.sources.splice(role === "C" ? 1 : 0, 1);
      const entities = Object.fromEntries([...projection.transport, ...projection.sources]
        .map(({ id }, i) => [id, String(100 + i)]));
      const boundaries = [0, 1, 2, 3].map(i => {
        const t = 1200 + i * 1800;
        const delivered = { copper: role === "L" ? 0 : i * (role === "C" ? 100 : 95),
          lead: role === "C" ? 0 : i * (role === "L" ? 100 : 95) };
        return {
          session, meter, time: stamp(t, t),
          segment: { previousFrame: stamp(t - 1, t - 1), maxFrameStart: stamp(t - 2, t - 2),
            maxFrameEnd: stamp(t - 1, t - 1), checkedUpdates: i ? 1800 : 1200,
            continuous: true, engineStepVerified: true },
          core: { copper: 2900 + delivered.copper, lead: 2900 + delivered.lead },
          cache: { copper: 0, lead: 0 }, delivered, produced: { ...delivered },
          outlets: Object.fromEntries(projection.sources.map(s => [s.id,
            { sent: delivered[s.ore], produced: delivered[s.ore], stored: 0 }])),
        };
      });
      return { session, meter, projection, entities, identity: structuredClone(identity),
        spent: { copper: 100, lead: 100 }, startupDelivered: { copper: 0, lead: 0 },
        nativeReceipt: digest(session + "-native"), observationReceipt: digest(session + "-obs"),
        checks: { rebuilt: true, confirmed: true, preflight: true, completed: true, queueEmpty: true,
          emptyStart: true, sufficientSpace: true, inactiveIsolated: true, costsVerified: true,
          running: true, balancedEveryUpdate: true, unblocked: true, uncontaminated: true, noIntervention: true },
        start: stamp(0, 0), boundaries };
    }
    return { identity, mother, C: run("C"), L: run("L"), CL: run("CL") };
  }
  return { schema: "mining-joint-v1", open: terrain("open", 10), constrained: terrain("constrained", 20) };
}

// 先校验 JSON 语法，再逐级检查解码后的键，避免同名字段被静默覆盖。
export function parseEvidence(text) {
  const value = JSON.parse(text);
  const stack = [];
  let last;
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}:]/g)) {
    if (token === "{") stack.push(new Set());
    else if (token === "}") stack.pop();
    else if (token === ":") {
      const keys = stack.at(-1);
      if (keys.has(last)) throw new Error("DUPLICATE_KEY");
      keys.add(last);
    } else last = JSON.parse(token);
  }
  return value;
}

function main(args) {
  if (args.length !== 1) throw new Error("EXPECTED_FILE_OR_OPTION");
  if (args[0] === "--example") return console.log(JSON.stringify(example()));
  if (args[0] === "--selftest") {
    for (const mode of ["exact", "frame"]) {
      const data = parseEvidence(JSON.stringify(example(mode)));
      assert.equal(compareMiningDelivery(data).passed, true);
      data.open.CL.projection.edges = digest("rerouted");
      assert.equal(compareMiningDelivery(data).passed, false);
    }
    console.log("PASS offline exact/frame, 2 accepted + 2 rejected");
    return;
  }
  const result = compareMiningDelivery(parseEvidence(readFileSync(args[0] === "-" ? 0 : args[0], "utf8")));
  console.log(JSON.stringify(result));
  if (!result.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error(JSON.stringify({ passed: false, error: error.message === "DUPLICATE_KEY" ? error.message : "INPUT" }));
    process.exitCode = 2;
  }
}

import { z } from "zod";
import { isDeepStrictEqual } from "node:util";

const key = z.string().min(1).refine(s => s.trim() === s && !["__proto__", "constructor", "prototype"].includes(s));
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const count = z.number().int().safe().nonnegative();
const pair = z.object({ copper: count, lead: count }).strict();
const mode = z.enum(["exact", "frame"]);
const identity = z.object({
  save: hash, map: hash, rules: hash, content: hash, version: key, team: key, core: key,
  background: hash, initial: pair, windowMode: mode,
}).strict();
const drill = z.object({
  id: key, ore: z.enum(["copper", "lead"]), block: z.enum(["mechanical-drill", "pneumatic-drill"]),
  x: count, y: count, rotation: count.max(3), outlet: key, footprint: hash,
}).strict();
// 固定部分包含所有非源设施、边和端口。源钻的专用出边随钻记录，保护与预留始终保留。
const layout = z.object({
  transport: z.array(z.object({ id: key, facts: hash }).strict()).min(1).max(256),
  edges: hash, protection: hash, reservedMaterials: hash, sources: z.array(drill).min(1).max(256),
}).strict();
const stamp = z.object({
  rawGameTickText: z.string().max(32).regex(/^(0|[1-9]\d*)(\.\d+)?([Ee][+-]?\d+)?$/),
  rawGameTickBits: z.string().regex(/^[0-9a-f]{16}$/),
  updateId: z.string().regex(/^(0|[1-9]\d{0,18})$/),
}).strict();
const segment = z.object({
  previousFrame: stamp, maxFrameStart: stamp, maxFrameEnd: stamp,
  checkedUpdates: count.positive(), continuous: z.literal(true), engineStepVerified: z.literal(true),
}).strict();
const point = z.object({
  session: key, meter: key, time: stamp, segment, core: pair, cache: pair,
  delivered: pair, produced: pair,
  outlets: z.record(key, z.object({ sent: count, produced: count, stored: count }).strict()),
}).strict();
const run = z.object({
  identity, session: key, meter: key, projection: layout, entities: z.record(key, key),
  nativeReceipt: hash, observationReceipt: hash, spent: pair, startupDelivered: pair,
  checks: z.object({
    rebuilt: z.literal(true), confirmed: z.literal(true), preflight: z.literal(true),
    completed: z.literal(true), queueEmpty: z.literal(true), emptyStart: z.literal(true),
    sufficientSpace: z.literal(true), inactiveIsolated: z.literal(true), costsVerified: z.literal(true),
    running: z.literal(true), balancedEveryUpdate: z.literal(true), unblocked: z.literal(true),
    uncontaminated: z.literal(true), noIntervention: z.literal(true),
  }).strict(),
  start: stamp, boundaries: z.array(point).length(4),
}).strict();
const group = z.object({
  identity, mother: layout, C: run, L: run, CL: run,
}).strict();
const suite = z.object({
  schema: z.literal("mining-joint-v1"), open: group, constrained: group,
}).strict();
export type MiningJointEvidence = z.infer<typeof suite>;
type Group = MiningJointEvidence["open"];
type Run = Group["C"];
type Role = "C" | "L" | "CL";
type Ore = "copper" | "lead";
const roles = ["C", "L", "CL"] as const;
const ores = ["copper", "lead"] as const;

function requireFact(ok: boolean, code: string) {
  if (!ok) throw new Error(code);
}

// binary64 的最小单位为 2^-1074 tick，统一分母后所有差值、上取整和比率只用整数。
const unit = 1n << 1074n;
function decode(s: z.infer<typeof stamp>) {
  const bits = BigInt("0x" + s.rawGameTickBits);
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, bits);
  const raw = view.getFloat64(0);
  const id = BigInt(s.updateId);
  requireFact(raw >= 0 && raw < 2 ** 53 - 72000 && Object.is(raw, Number(s.rawGameTickText))
    && id <= 0x7fffffffffffffffn, "RAW_STAMP");
  const exponent = bits >> 52n;
  const fraction = bits & ((1n << 52n) - 1n);
  const tick = exponent === 0n ? fraction : ((1n << 52n) + fraction) << (exponent - 1n);
  return { tick, id };
}

function duration(ticks: bigint) {
  let denominator = unit;
  while (denominator > 1n && ticks % 2n === 0n) {
    ticks /= 2n;
    denominator /= 2n;
  }
  return { numerator: String(ticks), denominator: String(denominator) };
}

function verifyClock(r: Run) {
  const start = decode(r.start);
  let a = start;
  const frame = r.identity.windowMode === "frame";
  return r.boundaries.map(({ time, segment: s }, index) => {
    const b = decode(time), p = decode(s.previousFrame);
    const left = decode(s.maxFrameStart), right = decode(s.maxFrameEnd);
    const d = b.tick - a.tick, max = right.tick - left.tick;
    const minimum = (index ? 1800n : 1200n) * unit;
    requireFact(b.id - start.id <= 120000n && b.tick - start.tick <= 72000n * unit
      && b.id - a.id === BigInt(s.checkedUpdates) && p.id + 1n === b.id
      && right.id === left.id + 1n && max > 0n, "CLOCK_GAP");
    // 相同更新号必须对应同一原始时刻，任意两个见证点之间都不能超过声明的最大步长。
    requireFact(left.id >= a.id && right.id <= b.id, "CLOCK_RANGE");
    const ordered = right.id === b.id ? [a, left, p, right, b] : [a, left, right, p, b];
    for (let i = 1; i < ordered.length; i++) {
      const steps = ordered[i].id - ordered[i - 1].id;
      const span = ordered[i].tick - ordered[i - 1].tick;
      requireFact(steps === 0n ? span === 0n : steps > 0n && span > 0n && span <= steps * max,
        "CLOCK_WITNESS");
    }
    requireFact(d >= minimum && (frame
      ? max <= 6n * unit && p.tick - a.tick < minimum && d < minimum + 6n * unit
      : b.tick % unit === 0n && (!index || d === minimum)), "BOUNDARY");
    a = b;
    return d;
  });
}

function sameKeys(values: Record<string, unknown>, ids: string[]) {
  return isDeepStrictEqual(Object.keys(values).sort(), [...ids].sort());
}

function measure(g: Group, role: Role) {
  const r = g[role];
  const sources = g.mother.sources.filter(s => role === "CL" || role === (s.ore === "copper" ? "C" : "L"));
  const fixed = g.mother.transport.map(t => t.id);
  const ids = [...fixed, ...sources.map(s => s.id)];
  requireFact(isDeepStrictEqual(r.identity, g.identity), "CONTEXT");
  requireFact(isDeepStrictEqual(r.projection, { ...g.mother, sources }), "PROJECTION");
  requireFact(ids.length <= 256 && sameKeys(r.entities, ids)
    && new Set(Object.values(r.entities)).size === ids.length, "ENTITY_MAP");
  const spans = verifyClock(r);
  const totals = { copper: 0n, lead: 0n };
  const windows = [];
  for (const [i, b] of r.boundaries.entries()) {
    requireFact(b.session === r.session && b.meter === r.meter
      && sameKeys(b.outlets, sources.map(s => s.id)), "SAMPLE_SCOPE");
    const a = r.boundaries[i - 1];
    const minimum = (spans[i] + 60n * unit - 1n) / (60n * unit);
    const net: Partial<Record<Ore, string>> = {};
    for (const ore of ores) {
      const active = sources.filter(s => s.ore === ore);
      if (!a) {
        requireFact(r.spent[ore] <= g.identity.initial[ore]
          && BigInt(b.core[ore]) === BigInt(g.identity.initial[ore]) - BigInt(r.spent[ore])
            + BigInt(r.startupDelivered[ore])
          && !b.delivered[ore] && !b.produced[ore], "START_BALANCE");
      }
      if (!active.length) {
        requireFact(!r.startupDelivered[ore] && !b.cache[ore] && !b.delivered[ore] && !b.produced[ore]
          && (!a || a.core[ore] === b.core[ore]), "INACTIVE_FLOW");
        continue;
      }
      let stored = 0n, produced = 0n;
      for (const { id } of active) {
        const current = b.outlets[id];
        requireFact(!!a || current.sent === 0, "OUTLET_BASELINE");
        stored += BigInt(current.stored);
        produced += BigInt(current.produced);
        if (a) {
          const prior = a.outlets[id];
          requireFact(current.sent > prior.sent && current.produced > prior.produced
            && BigInt(current.produced) - BigInt(prior.produced) === BigInt(current.sent)
              - BigInt(prior.sent) + BigInt(current.stored) - BigInt(prior.stored), "DRILL_OUTLET");
        }
      }
      requireFact(stored <= BigInt(b.cache[ore]) && produced === BigInt(b.produced[ore]), "DRILL_TOTAL");
      if (!a) continue;
      const delta = BigInt(b.core[ore]) - BigInt(a.core[ore]);
      const gross = BigInt(b.produced[ore]) - BigInt(a.produced[ore]);
      requireFact(delta === BigInt(b.delivered[ore]) - BigInt(a.delivered[ore])
        && gross === delta + BigInt(b.cache[ore]) - BigInt(a.cache[ore]), "CONSERVATION");
      requireFact(delta >= minimum, role + "." + ore + ".WINDOW_" + i);
      totals[ore] += delta;
      net[ore] = String(delta);
    }
    if (i) windows.push({ ticks: duration(spans[i]), minimum: String(minimum), net });
  }
  const ticks = spans[1] + spans[2] + spans[3];
  return { totals, ticks, report: { windows, totalTicks: duration(ticks),
    copper: String(totals.copper), lead: String(totals.lead) } };
}

function compare(g: Group) {
  const { transport, sources } = g.mother;
  requireFact(transport.some(t => t.id === g.identity.core)
    && sources.every(s => transport.some(t => t.id === s.outlet))
    && ores.every(ore => sources.some(s => s.ore === ore)), "MOTHER");
  const C = measure(g, "C"), L = measure(g, "L"), CL = measure(g, "CL");
  function retains(ore: Ore, single: typeof C) {
    return 20n * CL.totals[ore] * single.ticks >= 19n * single.totals[ore] * CL.ticks;
  }
  const copper = retains("copper", C), lead = retains("lead", L);
  return { passed: copper && lead, copper, lead, C: C.report, L: L.report, CL: CL.report };
}

// 同图按实际受测钻位集合去重，忽略编号、排列及预留等非位置事实。
function drillPositions(group: Group) {
  return new Set(group.mother.sources.map(({ x, y }) => `${x},${y}`));
}

export function compareMiningDelivery(input: unknown) {
  const parsed = suite.safeParse(input);
  if (!parsed.success) return { passed: false, error: "SCHEMA", path: parsed.error.issues[0].path };
  const { open, constrained } = parsed.data;
  const runs = [open, constrained].flatMap(g => roles.map(role => g[role]));
  if ((open.identity.map === constrained.identity.map && isDeepStrictEqual(drillPositions(open), drillPositions(constrained)))
    || new Set(runs.map(r => r.session)).size !== 6
    || new Set(runs.map(r => r.nativeReceipt)).size !== 6
    || new Set(runs.map(r => r.observationReceipt)).size !== 6) {
    return { passed: false, error: "REUSED_EVIDENCE" };
  }
  function evaluate(g: Group) {
    try { return compare(g); }
    catch (error) { return { passed: false, error: (error as Error).message }; }
  }
  const first = evaluate(open), second = evaluate(constrained);
  return { passed: first.passed && second.passed, open: first, constrained: second };
}

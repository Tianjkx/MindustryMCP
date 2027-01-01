import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { BridgeClient, BridgeRpcError, type BridgeRpcReply } from "../bridgeClient.js";
import {
  BridgePlanningClient, BridgePlanningError, replayIndustrialSnapshot, type IndustrialPlanningSnapshot,
  type IndustrialSnapshotRequest,
} from "./bridgePlanningClient.js";
import { BudgetLimitSchema, SnapshotRefSchema, TileBudgetLimitSchema } from "./contracts.js";
import {
  IndustrialDemandRequestSchema, IndustrialOreSchema, IndustrialProductSchema,
  IndustrialTargetRateSchema, IndustrialTargetSchema,
} from "./industrialContracts.js";
import { computeIndustrialDemand } from "./industrialDemand.js";
import { evaluateIndustrialPlan, type IndustrialCandidate, type IndustrialPlanningContext } from "./industrialEvaluator.js";
import { IndustrialPowerEvidenceSchema } from "./industrialPower.js";
import { solveIndustrialPlan, type IndustrialSolveResult } from "./industrialSolver.js";
import { footprintCells, inboundRotation, industrialFootprint } from "./spatialCandidates.js";
import { PlannerInputError } from "./solver.js";

function requireFact(condition: unknown, code: string): asserts condition {
  if (!condition) throw new PlannerInputError(code, "工业执行证据不完整或不一致，禁止继续下单。", "--industrial");
}

type Rate = z.infer<typeof IndustrialTargetRateSchema>;
const word = new DataView(new ArrayBuffer(8));
const tickUnit = 1n << 1074n;
const tickLimit = 2 ** 53 - 72_000;

// 每一个有限非负 binary64 都是 2^-1074 的整数倍，包括非正规数。先解码再求差。
function units(value: number): bigint {
  requireFact(Number.isFinite(value) && value >= 0 && !Object.is(value, -0), "INVALID_NUMBER");
  word.setFloat64(0, value);
  const bits = word.getBigUint64(0);
  const exponent = bits >> 52n;
  const fraction = bits & ((1n << 52n) - 1n);
  return exponent === 0n ? fraction : ((1n << 52n) | fraction) << (exponent - 1n);
}

function tick(value: number) {
  requireFact(value < tickLimit, "INVALID_TICK");
  return units(value);
}

export function reachedIndustrialBoundary(start: number, end: number, minimum: 1200 | 1800): boolean {
  return tick(end) - tick(start) >= BigInt(minimum) * tickUnit;
}

function minimumItems(rate: Rate, duration: bigint): string {
  const n = BigInt(rate.numerator) * duration;
  const d = BigInt(rate.denominator) * 60n * tickUnit;
  return ((n + d - 1n) / d).toString();
}

const threshold = z.object({
  start: z.number().nonnegative().lt(tickLimit), end: z.number().nonnegative().lt(tickLimit),
  exactTargetRate: IndustrialTargetRateSchema,
}).strict();

/** 单独复算门槛只用于核查计量单位，不产生施工许可或验收成绩。 */
export function industrialWindowThreshold(input: z.infer<typeof threshold>): string {
  const row = threshold.safeParse(input);
  requireFact(row.success, "INVALID_WINDOW");
  const duration = tick(row.data.end) - tick(row.data.start);
  requireFact(duration >= 1800n * tickUnit && duration < 1806n * tickUnit, "INVALID_WINDOW");
  return minimumItems(row.data.exactTargetRate, duration);
}

const actions = ["thresholds", "preview", "confirm", "execute", "status",
  "start-meter", "get-meter", "stop-meter", "verify-meter"] as const;
export type IndustrialAction = typeof actions[number];

export interface IndustrialOptions {
  live?: boolean;
  confirmationDigest?: string;
  segment?: number;
  windowMode?: "exact" | "frame";
  meterId?: string;
}

type Transport = Pick<BridgeClient, "discoverBridgeInfo" | "callWithEnvelope">;

const int = z.number().int().safe();
const nat = int.nonnegative();
const pos = nat.positive();
const amount = z.number().finite().nonnegative();
const name = z.string().min(1).refine(s => s.trim() === s);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const point = z.object({ x: nat.max(2_147_483_647), y: nat.max(2_147_483_647) }).strict();
const direction = nat.max(3);
const product = z.enum(["copper", "lead", "graphite", "silicon"]);
const item = z.union([IndustrialProductSchema, IndustrialOreSchema]);
const stages = ["transport", "production", "power", "mining"] as const;
const profile = { profileId: "meet_target_balanced_v2", profileVersion: "2" } as const;
const search = z.object({
  mode: z.enum(["fair_benchmark", "dynamic_best_of"]), budget: pos.max(2_147_483_647),
  beamWidth: pos, siteLimit: pos, maxEvaluations: pos, segmentSize: pos.max(32),
}).strict();
const limits = {
  materialBudgets: z.array(z.object({
    materialId: z.string().regex(/^item:[^\s:]+$/), limit: BudgetLimitSchema,
  }).strict()), maxAdditionalFootprintTiles: TileBudgetLimitSchema,
};
const scope = {
  bounds: point.extend({ width: pos, height: pos }), core: point,
  seed: point.extend({ resourceId: IndustrialOreSchema }).optional(), maxScanTiles: pos.max(2048).optional(),
};
const identity = { projectId: name.refine(s => s.length <= 128), planVersion: pos.max(2_147_483_647) };
const jobSchema = z.object({
  ...identity, ...scope, ...limits, targets: z.array(IndustrialTargetSchema).min(1).max(4),
  search: search.partial().optional(), snapshot: z.unknown().optional(),
}).strict();
type Job = z.infer<typeof jobSchema>;
const coreIdentity = point.extend({
  id: nat, blockId: name, rotation: direction, storageCapacity: pos, poolMembers: z.array(nat).min(1),
});
const capacityProfile = z.object({ itemsPerSec: amount.positive(), evidenceRef: name }).strict();
const executionFacts = z.object({
  scope: z.literal("industrial_execution_v1"), evidenceId: hash, core: coreIdentity, isolatedPool: z.literal(true),
  profiles: z.array(z.union([
    capacityProfile.extend({ block: z.literal("conveyor"), basis: z.literal("conveyor-displayedSpeed") }),
    capacityProfile.extend({ block: z.literal("junction"), basis: z.literal("junction-displayedSpeed"),
      independentAxes: z.literal(true) }),
  ])).min(1).max(2), grid: IndustrialPowerEvidenceSchema.shape.grid.nullable(),
}).strict();
type Facts = z.infer<typeof executionFacts>;
const planSchema = z.object({
  schemaVersion: z.literal(1), ...identity, instanceDigest: hash, snapshotRef: SnapshotRefSchema,
  sectorId: int.nullable(), team: name, request: z.object({ ...scope, products: z.array(IndustrialProductSchema) }).strict(),
  core: coreIdentity, replayDigest: hash, evidenceId: hash, candidateId: z.string().regex(/^industrial-[0-9a-f]{64}$/),
  evaluationId: z.string().regex(/^factory-[0-9a-f]{64}$/),
  targets: z.array(IndustrialTargetSchema.omit({ targetRate: true }).extend({
    exactTargetRate: IndustrialTargetRateSchema,
  })).min(1).max(4),
  budget: z.object({ ...limits, rankingProfile: z.object({
    profileId: z.literal(profile.profileId), profileVersion: z.literal(profile.profileVersion),
  }).strict(), search: search.extend({ usedBudget: pos }) }).strict(),
  layout: z.object({
    placements: z.array(z.object({
      facilityId: name, blockId: z.enum(["mechanical-drill", "pneumatic-drill", "conveyor", "junction",
        "graphite-press", "silicon-smelter", "combustion-generator", "power-node"]),
      position: point, rotation: direction, reusedExisting: z.boolean().optional(), resourceId: IndustrialOreSchema.optional(),
    }).strict()).min(1).max(256),
    links: z.array(z.object({ fromFacilityId: name, toFacilityId: name, resourceId: item }).strict()).min(1).max(1024),
  }).strict(),
  segments: z.array(z.object({ index: nat, stage: z.enum(stages), facilityIds: z.array(name).min(1).max(32) }).strict())
    .min(1).max(256),
  flowRates: z.array(amount.positive()),
  sources: z.array(z.object({
    facilityId: name, item: z.enum([...product.options, "coal", "sand"]), cycleTicks: amount.positive(),
    dominantItems: nat, amountPerCycle: pos,
  }).strict()).min(1).max(256),
  power: z.object({ links: z.array(z.object({ from: name, to: name }).strict()),
    existingMembers: z.array(nat), ratedPower: amount.positive(), existingPeak: amount, newPeak: amount.positive(),
  }).strict().nullable(),
}).strict();
type Plan = z.infer<typeof planSchema>;
type Ticket = { plan: Plan; planDigest: string };
type Json = Record<string, unknown>;

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}
const digest = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");

function sameMembers<T>(actual: T[], expected: T[], code: string) {
  const keys = new Set(actual);
  requireFact(keys.size === actual.length && expected.length === actual.length
    && new Set(expected).size === expected.length && expected.every(k => keys.has(k)), code);
}

function world(p: Plan) {
  const ref = p.snapshotRef;
  requireFact(ref.status === "CURRENT" && ref.source.kind === "bridge", "INVALID_SNAPSHOT");
  return ref.source.worldSessionId;
}

const envelope = z.object({ worldSessionId: name, sectorId: int.nullable(), tick: nat, timestamp: name }).strict();
type Session = z.infer<typeof envelope>;
function readSession(value: unknown, plan?: Plan, previous?: Session) {
  const parsed = envelope.safeParse(value);
  requireFact(parsed.success, "INVALID_SESSION");
  const s = parsed.data;
  if (previous) requireFact(s.worldSessionId === previous.worldSessionId && s.sectorId === previous.sectorId
    && s.tick >= previous.tick, "WORLD_SESSION_CHANGED");
  if (plan) requireFact(s.worldSessionId === world(plan) && s.sectorId === plan.sectorId
    && s.tick >= plan.snapshotRef.sampledTick, "WORLD_SESSION_CHANGED");
  return s;
}

// BridgeClient 在实际建连和自动重连前还会自行发现一次，不能在这一步切换到别的目标。
class IndustrialBridge extends BridgeClient {
  private pinned?: Awaited<ReturnType<BridgeClient["discoverBridgeInfo"]>>;

  override async discoverBridgeInfo() {
    const target = await super.discoverBridgeInfo();
    this.pinned ??= structuredClone(target);
    requireFact(isDeepStrictEqual(target, this.pinned), "BRIDGE_IDENTITY_CHANGED");
    return target;
  }
}

// 凭据和路径只在进程内比较。跨调用只持有公开实例字段的摘要以及快照里的 Bridge 实例号。
async function connect(bridge: Transport, plan?: Plan) {
  const pinned = structuredClone(await bridge.discoverBridgeInfo());
  const { host, port, pid, version, number, build, startedAt, headless, godMode, token } = pinned.info;
  requireFact(host === "127.0.0.1" && pos.max(65535).safeParse(port).success && pos.safeParse(pid).success
    && int.safeParse(number).success && int.safeParse(build).success && headless === false && godMode === false
    && [pinned.path, token, version, startedAt].every(v => name.safeParse(v).success), "UNSAFE_BRIDGE");
  const instanceDigest = digest({ host, port, pid, version, number, build, startedAt });
  if (plan) requireFact(plan.instanceDigest === instanceDigest && plan.snapshotRef.gameVersion === version,
    "BRIDGE_IDENTITY_CHANGED");
  let last: Session | undefined;
  const check = async () => requireFact(isDeepStrictEqual(await bridge.discoverBridgeInfo(), pinned), "BRIDGE_IDENTITY_CHANGED");
  async function callWithEnvelope<T = unknown>(method: string, params: Json = {}, timeout?: number): Promise<BridgeRpcReply<T>> {
    await check();
    const target = method === "l2_planning.get_industrial_snapshot"
      ? "l2_planning.get_industrial_execution_snapshot" : method;
    let reply: BridgeRpcReply<T>;
    try {
      reply = await bridge.callWithEnvelope<T>(target, params, timeout);
    } finally {
      await check();
    }
    last = readSession(reply.session, plan, last);
    return { session: last, result: reply.result };
  }
  return { instanceDigest, version, callWithEnvelope };
}
type Connection = Awaited<ReturnType<typeof connect>>;

function planningContext(s: IndustrialPlanningSnapshot, job: Job, facts: Facts): IndustrialPlanningContext {
  const { core, snapshotRef, source, buildCostMultiplier, recipeFacts, coalFuel, generatorPower } = s;
  const { x, y, blockId, id, storageCapacity, poolMembers } = core;
  const rotation = s.buildings.find(b => b.id === id && b.core)?.rotation;
  requireFact(isDeepStrictEqual(facts.core, { x, y, blockId, id, storageCapacity, poolMembers, rotation })
    && s.reservations.length === 0 && core.team === s.rules.team && !s.rules.instantBuild
    && facts.profiles.every(p => p.evidenceRef === snapshotRef.snapshotId + "#transport/" + p.block),
  "EXECUTION_FACTS_MISMATCH");
  const { targets, materialBudgets, maxAdditionalFootprintTiles } = job;
  const demand = computeIndustrialDemand(IndustrialDemandRequestSchema.parse({
    schemaVersion: 1, requestId: job.projectId, snapshotRef, targets, buildCostMultiplier,
    recipeFacts, coalFuel, generatorPower, materialBudgets, maxAdditionalFootprintTiles, rankingProfile: profile,
    operatingCondition: { id: facts.evidenceId, miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E",
      continuousCoreAcceptance: false },
  }));
  // 只使用已查过整个库存池周界的原生端口。联合上界按各物料可用库容和独立端口两者取小。
  // 整组预检还会按具体物料、具体端口和实际输送路径复核，绝不把 V1 的未知容量改写为已知。
  const belt = facts.profiles.find(p => p.block === "conveyor");
  const ports = new Set(core.receivePorts.map(p => p.x + "/" + p.y));
  const freeItems = targets.reduce((n, t) => n + storageCapacity - core.inventory[t.resourceId], 0);
  requireFact(belt && ports.size && freeItems > 0 && s.products.every(item =>
    core.receivePorts.some(p => p.resourceIds.includes(item))), "CORE_RECEIVE_UNKNOWN");
  const nominalRate = Math.min(ports.size * belt.itemsPerSec, freeItems * 60 / (1206 + 3 * 1806));
  const capacity = { snapshotId: snapshotRef.snapshotId, profiles: facts.profiles,
    core: { nominalRate, reservedRate: 0, unit: "item/s" as const, evidenceRef: facts.evidenceId } };
  requireFact(!!facts.grid === s.products.includes("item:silicon"), "GRID_UNKNOWN");
  const power = facts.grid && { team: s.rules.team, snapshotRef, grid: facts.grid,
    session: { worldSessionId: source.worldSessionId, tick: s.sampledTick },
    insulation: { complete: true, tiles: s.buildings.filter(b => b.insulated).flatMap(b => footprintCells(b.footprint)) } };
  return { snapshot: s, demand, capacity, power };
}

function planPower(c: IndustrialCandidate, grid: Facts["grid"]): Plan["power"] {
  if (!grid) {
    requireFact(c.power.status === "not_applicable", "GRID_UNKNOWN");
    return null;
  }
  const [component] = c.power.components;
  requireFact(c.power.status === "met" && c.power.components.length === 1 && c.power.generators.length === 2
    && component.existingPeak !== null && component.margin !== null && component.margin >= 0, "GRID_UNKNOWN");
  const existingMembers = grid.powerNetworks.filter(n => component.graphIds.includes(n.graphId))
    .flatMap(n => n.coordinates.map(b => b.buildingId)).sort((a, b) => a - b);
  const { ratedPower, existingPeak, newPeak } = component;
  return { links: c.plan.powerLinks === "auto" ? c.power.links : c.plan.powerLinks,
    existingMembers, ratedPower, existingPeak, newPeak };
}

// 联合评分中的合流回分值并非单钻的物理供给证明。保持相同的布局、终点和交付量，
// 按每条实际路径的原生供给重新分配，公共后缀逐边累加，附着到确认摘要供 Bridge 独立验算。
function physicalFlows(c: IndustrialCandidate, sources: Plan["sources"], facts: Facts) {
  const members = new Map(c.facilities.map(f => [f.facilityId, f]));
  const rates = c.layout.links.map(() => 0);
  const used = new Set<string>();
  function allocate(paths: string[][], requested: number) {
    const offers = paths.map(([id]) => {
      const s = sources.find(row => row.facilityId === id);
      requireFact(s && !used.has(id), "UNBOUND_SOURCE");
      used.add(id);
      return 60 * (s.dominantItems || s.amountPerCycle) / s.cycleTicks;
    });
    const total = offers.reduce((a, b) => a + b, 0);
    const factor = Math.min(1, requested / total);
    for (const [i, path] of paths.entries()) {
      const resource = "item:" + sources.find(s => s.facilityId === path[0])!.item;
      for (let j = 1; j < path.length; j++) {
        const k = c.layout.links.findIndex(l => l.resourceId === resource && l.fromFacilityId === path[j - 1]
          && l.toFacilityId === path[j]);
        requireFact(k >= 0, "OUTLET_LINK_MISMATCH");
        rates[k] += offers[i] * factor;
      }
    }
  }
  for (const r of c.routes) {
    requireFact(r.deliveredRate.state === "known" && r.externalArrival.state === "known"
      && r.externalArrival.value === 0, "INVALID_FLOW");
    allocate(r.paths.map(p => [p.drillId, ...p.transportIds, p.receiverId]), r.deliveredRate.value);
  }
  for (const t of c.targets) {
    const rows = c.plan.returns.filter(r => sources.some(s => s.facilityId === r.producerId
      && "item:" + s.item === t.resourceId));
    if (!rows.length) continue;
    requireFact(t.achievedRate.state === "known", "INVALID_FLOW");
    allocate(rows.map(r => [r.producerId, ...r.path.map(step => {
      const f = c.facilities.find(b => b.blockId === step.blockId && b.position.x === step.x && b.position.y === step.y);
      requireFact(f, "OUTLET_LINK_MISMATCH");
      return f.facilityId;
    }), t.coreFacilityId]), t.achievedRate.value);
  }
  requireFact(used.size === sources.length, "UNBOUND_SOURCE");
  for (const [k, l] of c.layout.links.entries()) {
    const from = members.get(l.fromFacilityId)!;
    const profile = facts.profiles.find(p => p.block === from.blockId);
    requireFact(rates[k] > 0 && (from.stage !== "transport" || profile && rates[k] <= profile.itemsPerSec),
      "TRANSPORT_CAPACITY_UNPROVEN");
  }
  return rates;
}

function buildPlan(job: Job, ctx: IndustrialPlanningContext, facts: Facts, solved: IndustrialSolveResult,
  instanceDigest: string): Plan {
  const { snapshot: s, demand } = ctx;
  const selected = solved.bestCandidate!;
  const checked = evaluateIndustrialPlan(ctx, selected.plan);
  const c = checked.candidate;
  requireFact(checked.status === "valid" && !checked.issues.length && c?.meetsDemand && c.allInputsMet
    && c.ranking.status === "scored" && c.candidateId === selected.candidateId && c.evaluationId === selected.evaluationId
    && isDeepStrictEqual(c.layout, selected.layout) && c.coreCapacity.reservedRate === 0
    && c.coreCapacity.usableRate !== null, "UNPROVEN_CANDIDATE");
  const { beamWidth, siteLimit, maxEvaluations } = solved.search;
  const segmentSize = job.search?.segmentSize ?? 32;
  const segments: Plan["segments"] = [];
  for (const stage of stages) {
    const ids = c.facilities.filter(f => f.stage === stage).map(f => f.facilityId);
    for (let i = 0; i < ids.length; i += segmentSize) {
      segments.push({ index: segments.length, stage, facilityIds: ids.slice(i, i + segmentSize) });
    }
  }
  const sources: Plan["sources"] = [];
  for (const { facilityId, blockId, position, resourceId } of c.facilities) {
    if (resourceId) {
      const site = s.drillSites.find(d => d.x === position.x && d.y === position.y
        && d.drillBlockId === blockId && d.resourceId === resourceId);
      requireFact(site, "DRILL_EVIDENCE_UNKNOWN");
      sources.push({ facilityId, item: IndustrialOreSchema.parse(resourceId).slice(5) as "coal" | "sand" | "copper" | "lead",
        cycleTicks: site.nativeDrillTicks, dominantItems: site.effectiveOreCount, amountPerCycle: 1 });
    } else if (blockId === "graphite-press" || blockId === "silicon-smelter") {
      const producer = s.recipeEvidence.find(e => e.blockId === blockId)?.producer;
      const recipe = demand.facilities.find(f => f.blockId === blockId);
      const [output] = z.array(z.object({ value: pos, resourceId: IndustrialProductSchema })).length(1).parse(producer?.outputs);
      requireFact(recipe && recipe.timeScale === 1, "RECIPE_UNKNOWN");
      sources.push({ facilityId, item: product.parse(output.resourceId.slice(5)), cycleTicks: recipe.cycleTicks,
        dominantItems: 0, amountPerCycle: output.value });
    }
  }
  const flowRates = physicalFlows(c, sources, facts);
  const { projectId, planVersion, materialBudgets, maxAdditionalFootprintTiles } = job;
  return planSchema.parse({
    schemaVersion: 1, projectId, planVersion, instanceDigest, request: s.request, snapshotRef: s.snapshotRef,
    sectorId: s.sectorId, team: s.rules.team, core: facts.core, replayDigest: s.replayDigest, evidenceId: facts.evidenceId,
    candidateId: c.candidateId, evaluationId: c.evaluationId,
    targets: job.targets.map(({ targetRate: exactTargetRate, ...target }) => ({ ...target, exactTargetRate })),
    budget: { materialBudgets, maxAdditionalFootprintTiles, rankingProfile: profile,
      search: { mode: solved.mode, budget: solved.budget, usedBudget: solved.usedBudget,
        beamWidth, siteLimit, maxEvaluations, segmentSize } },
    layout: c.layout, segments, sources, flowRates, power: planPower(c, facts.grid),
  });
}

async function preview(job: Job, connection?: Connection) {
  const { bounds, core, seed, maxScanTiles } = job;
  const request: IndustrialSnapshotRequest = { bounds, core, products: job.targets.map(t => t.resourceId),
    ...(seed && { seed }), ...(maxScanTiles !== undefined && { maxScanTiles }) };
  const s = connection ? await new BridgePlanningClient(connection).getIndustrialSnapshot(request)
    : replayIndustrialSnapshot(job.snapshot);
  requireFact(isDeepStrictEqual(request, s.request) && (!connection || s.snapshotRef.gameVersion === connection.version),
    "SNAPSHOT_MISMATCH");
  const facts = executionFacts.parse(s.executionFacts);
  const ctx = planningContext(s, job, facts);
  const solved = solveIndustrialPlan(ctx, job.search);
  const { bestCandidate, status, issues, truncatedBy, strategyStats, alternatives, partialCandidates } = solved;
  const review = { status, issues, truncatedBy, strategyStats, search: solved.search,
    alternatives: alternatives.map(c => c.candidateId), partialCandidates: partialCandidates.map(c => c.candidateId),
    bestCandidate, snapshot: s, demand: solved.demand };
  if (!connection || !bestCandidate) return { executable: false, readOnly: true, queuedCount: 0, review };
  const plan = buildPlan(job, ctx, facts, solved, connection.instanceDigest);
  const ticket = readTicket({ plan, planDigest: digest(plan) });
  const reply = await connection.callWithEnvelope("l2_planning.preview_industrial",
    { planJson: canonical(plan), planDigest: ticket.planDigest });
  const result = checkedExecution(ticket, reply);
  return { ...result, review, executable: result.receipt.status === "PREVIEW", readOnly: true, queuedCount: 0 };
}

function readTicket(input: unknown): Ticket {
  const wrapper = z.record(z.unknown()).parse(input);
  requireFact(!["freezeRef", "reservedDrills", "reservedDrillSites", "previewOnly", "conditional"]
    .some(key => Object.hasOwn(wrapper, key)) && wrapper.executable !== false && wrapper.schemaVersion !== 2,
  "NON_EXECUTABLE_PREVIEW");
  const { plan: p, planDigest } = z.object({ plan: planSchema, planDigest: hash }).parse(input);
  requireFact(digest(p) === planDigest, "PLAN_DIGEST_MISMATCH");
  world(p);
  const { placements, links } = p.layout;
  const members = new Map(placements.map(f => [f.facilityId, f]));
  const products = p.targets.map(t => t.resourceId);
  sameMembers(products, p.request.products, "PRODUCT_MISMATCH");
  requireFact(new Set(p.targets.map(t => t.id)).size === products.length && p.targets.every(t => t.coreFacilityId === "core")
    && p.core.x === p.request.core.x && p.core.y === p.request.core.y && p.core.poolMembers[0] === p.core.id
    && new Set(p.core.poolMembers).size === p.core.poolMembers.length && !!p.power === products.includes("item:silicon")
    && p.budget.search.usedBudget <= p.budget.search.budget && members.size === placements.length && !members.has("core")
    && p.flowRates.length === links.length && links.every(l => members.has(l.fromFacilityId)
      && l.fromFacilityId !== l.toFacilityId && (members.has(l.toFacilityId) || l.toFacilityId === "core")),
  "PLAN_MISMATCH");
  sameMembers(p.segments.flatMap(s => s.facilityIds), placements.filter(f => !f.reusedExisting).map(f => f.facilityId),
    "SEGMENT_MISMATCH");
  let stage = -1;
  for (const [i, s] of p.segments.entries()) {
    requireFact(i === s.index && s.facilityIds.length <= p.budget.search.segmentSize && stages.indexOf(s.stage) >= stage
      && s.facilityIds.every(id => {
        const f = members.get(id)!;
        const expected = f.blockId.endsWith("-drill") ? "mining" : f.blockId === "power-node" ? "power"
          : ["conveyor", "junction"].includes(f.blockId) ? "transport" : "production";
        return expected === s.stage;
      }), "SEGMENT_MISMATCH");
    stage = stages.indexOf(s.stage);
  }
  sameMembers(p.sources.map(s => s.facilityId), placements.filter(f => f.blockId.endsWith("-drill")
    || f.blockId === "graphite-press" || f.blockId === "silicon-smelter").map(f => f.facilityId), "SOURCE_MISMATCH");
  for (const s of p.sources) {
    const f = members.get(s.facilityId)!;
    requireFact(f.blockId.endsWith("-drill") ? f.resourceId === "item:" + s.item && s.dominantItems > 0
      && s.amountPerCycle === 1 : s.dominantItems === 0 && s.item === (f.blockId === "graphite-press" ? "graphite" : "silicon"),
    "SOURCE_MISMATCH");
  }
  for (const t of p.targets) requireFact(p.sources.some(s => "item:" + s.item === t.resourceId)
    && links.some(l => l.toFacilityId === "core" && l.resourceId === t.resourceId), "SOURCE_MISMATCH");
  return { plan: p, planDigest };
}

const progress = z.enum(["NOT_EXECUTED", "QUEUED", "RUNNING", "FAILED", "UNKNOWN", "COMPLETED", "THROTTLED"]);
const receiptShape = z.object({
  schemaVersion: z.literal(1), ...identity, worldSessionId: name, planDigest: hash, confirmationDigest: hash.nullable(),
  snapshotRef: SnapshotRefSchema, sectorId: int.nullable(), team: name, core: coreIdentity,
  status: z.enum(["PREVIEW", "CONFIRMED", "QUEUED", "RUNNING", "THROTTLED", "FAILED", "UNKNOWN", "COMPLETED"]),
  errorCode: name.nullable(), readOnly: z.boolean(), modifiesWorld: z.boolean(), outcomeUnknown: z.boolean(),
  verified: z.boolean(), partial: z.boolean(), acceptedCount: nat, newAcceptedCount: nat,
  completedCount: nat, queuedCount: nat, queueSize: nat, remainingCount: nat,
  nextSegment: nat.nullable(), retryAfterMs: nat.nullable(),
  items: z.array(point.extend({
    facilityId: name, blockId: name, size: pos, team: name, rotation: direction, segment: int, reusedExisting: z.boolean(),
    status: progress, operationId: name.nullable(), accepted: z.boolean(), inQueue: z.boolean(), verified: z.boolean(),
    buildingId: nat.nullable(), health: amount.positive().nullable(), errorCode: name.nullable(),
  })),
  segments: z.array(z.object({ index: nat, key: name, status: progress, operationIds: z.array(name) }).strict()),
  power: z.object({
    memberIds: z.array(nat), graphId: nat, producers: nat, consumers: nat, existingPeak: amount,
    newPeak: amount.positive(), ratedPower: amount.positive(), ratedGenerationPerSecond: amount,
    ratedDemandPerSecond: amount,
  }).strict().nullable(),
}).strict();
type Receipt = z.infer<typeof receiptShape>;
type Execution = ReturnType<typeof checkedExecution>;

function checkGrid(p: Plan, receipt: Receipt) {
  const { power } = receipt;
  if (!p.power) return requireFact(power === null, "UNEXPECTED_POWER");
  const powered = receipt.items.filter(b => ["silicon-smelter", "combustion-generator", "power-node"].includes(b.blockId));
  requireFact(power && powered.every(f => f.verified) && power.producers >= 2 && power.consumers >= 1
    && power.existingPeak === p.power.existingPeak && power.newPeak === p.power.newPeak
    && power.ratedPower === p.power.ratedPower && power.ratedPower >= power.existingPeak + power.newPeak
    && power.ratedGenerationPerSecond >= power.ratedPower && power.ratedDemandPerSecond <= power.ratedPower,
  "GRID_MISMATCH");
  sameMembers(power.memberIds, [...powered.map(f => f.buildingId!), ...p.power.existingMembers], "GRID_MISMATCH");
}

// 独立从子项归纳段和父状态。失败单可以保留在途项和外部队列，但绝不能获准继续施工。
function checkProgress(r: Receipt, p: Plan, items: Map<string, Receipt["items"][number]>) {
  const stopped = r.status === "FAILED" || r.status === "UNKNOWN";
  const throttled = r.status === "THROTTLED";
  for (const row of r.items) {
    if (row.errorCode) {
      requireFact(stopped && row.status === r.status && !row.verified, "ITEM_STATUS_MISMATCH");
    } else if (!row.verified) {
      requireFact(!row.reusedExisting && row.buildingId === null && row.health === null
        && (row.operationId ? row.accepted && row.inQueue && (row.status === "QUEUED" || row.status === "RUNNING")
          : row.status === "NOT_EXECUTED"), "ITEM_STATUS_MISMATCH");
    }
  }
  for (const s of r.segments) {
    const rows = p.segments[s.index].facilityIds.map(id => items.get(id)!);
    const status = rows.every(i => i.verified) ? "COMPLETED"
      : rows.some(i => i.errorCode) ? r.status
      : throttled && s.index === r.nextSegment ? "THROTTLED"
      : rows.some(i => i.verified || i.status === "RUNNING") ? "RUNNING"
      : rows.some(i => i.inQueue) ? "QUEUED" : "NOT_EXECUTED";
    requireFact(s.status === status && (stopped || r.nextSegment === null
      || s.index <= r.nextSegment || !s.operationIds.length), "SEGMENT_STATUS_MISMATCH");
  }
  if (stopped) return requireFact(r.errorCode, "MISSING_FAILURE");
  const status = !r.confirmationDigest ? "PREVIEW"
    : r.nextSegment === null ? "COMPLETED"
    : r.retryAfterMs !== null ? "THROTTLED"
    : !r.acceptedCount ? "CONFIRMED"
    : r.completedCount ? "RUNNING" : r.segments[r.nextSegment].status;
  requireFact(r.status === status && r.queueSize === r.queuedCount
    && (throttled ? r.errorCode === "THROTTLED" && !!r.retryAfterMs : !r.errorCode && r.retryAfterMs === null),
  "PARENT_STATUS_MISMATCH");
}

function checkedExecution(ticket: Ticket, reply: BridgeRpcReply<unknown>, allowWrite = false) {
  const { plan: p, planDigest } = ticket;
  const session = readSession(reply.session, p);
  const r = receiptShape.parse(reply.result);
  requireFact(r.projectId === p.projectId && r.planVersion === p.planVersion && r.planDigest === planDigest
    && r.worldSessionId === world(p) && r.sectorId === p.sectorId && r.team === p.team
    && isDeepStrictEqual(r.snapshotRef, p.snapshotRef) && isDeepStrictEqual(r.core, p.core)
    && (r.confirmationDigest === planDigest || r.confirmationDigest === null && !r.acceptedCount
      && ["PREVIEW", "FAILED", "UNKNOWN"].includes(r.status))
    && r.readOnly === !allowWrite && r.modifiesWorld === (r.newAcceptedCount > 0)
    && (allowWrite || !r.modifiesWorld) && r.newAcceptedCount <= r.acceptedCount
    && r.outcomeUnknown === (r.status === "UNKNOWN"), "RECEIPT_MISMATCH");
  const items = new Map(r.items.map(i => [i.facilityId, i]));
  const ids = new Set(p.core.poolMembers), ops = new Set<string>();
  const sizes = new Map<string, number>(), occupied = new Set([p.core.x + "/" + p.core.y]);
  const { bounds } = p.request;
  requireFact(bounds.width * bounds.height <= 4096, "INVALID_BOUNDS");
  const { placements } = p.layout;
  requireFact(placements.length === r.items.length && items.size === r.items.length, "MEMBERS_MISMATCH");
  for (const f of placements) {
    const i = items.get(f.facilityId);
    requireFact(i && i.x === f.position.x && i.y === f.position.y && i.blockId === f.blockId && i.team === p.team
      && i.rotation === f.rotation && i.reusedExisting === !!f.reusedExisting
      && i.segment === p.segments.findIndex(s => s.facilityIds.includes(i.facilityId))
      && (!i.accepted || !i.reusedExisting && i.operationId !== null) && (!i.inQueue || i.operationId !== null)
      && i.verified === (i.status === "COMPLETED")
      && (!i.verified || !i.inQueue && !i.errorCode && i.buildingId !== null && i.health !== null
        && (i.reusedExisting ? !i.accepted && !i.operationId : i.accepted)), "ENTITY_MISMATCH");
    const fp = industrialFootprint(i, i.size);
    requireFact((sizes.get(i.blockId) ?? i.size) === i.size
      && fp.minX >= bounds.x && fp.maxX < bounds.x + bounds.width
      && fp.minY >= bounds.y && fp.maxY < bounds.y + bounds.height, "FOOTPRINT_MISMATCH");
    sizes.set(i.blockId, i.size);
    for (const cell of footprintCells(fp)) {
      const key = cell.x + "/" + cell.y;
      requireFact(!occupied.has(key), "FOOTPRINT_MISMATCH");
      occupied.add(key);
    }
    if (i.operationId !== null) {
      requireFact(!ops.has(i.operationId), "DUPLICATE_OPERATION");
      ops.add(i.operationId);
    }
    if (i.buildingId !== null) {
      requireFact(!ids.has(i.buildingId), "DUPLICATE_ENTITY");
      ids.add(i.buildingId);
    }
  }
  requireFact(r.segments.length === p.segments.length, "SEGMENT_MISMATCH");
  for (const [i, segment] of p.segments.entries()) {
    const s = r.segments[i], rows = segment.facilityIds.map(id => items.get(id)!);
    requireFact(s.index === i && s.key === [world(p), planDigest, i].join("/")
      && (s.status === "COMPLETED") === rows.every(row => row.verified)
      && isDeepStrictEqual(s.operationIds, rows.flatMap(row => row.operationId ? [row.operationId] : [])),
    "SEGMENT_MISMATCH");
  }
  const next = r.segments.find(s => s.status !== "COMPLETED");
  requireFact(r.nextSegment === (next?.index ?? null) && r.acceptedCount === r.items.filter(i => i.accepted).length
    && r.completedCount === r.items.filter(i => !i.reusedExisting && i.verified).length
    && r.queuedCount === r.items.filter(i => i.inQueue).length && r.queuedCount <= r.queueSize
    && r.remainingCount === r.items.filter(i => !i.reusedExisting && i.operationId === null).length
    && r.partial === (r.status !== "COMPLETED" && r.acceptedCount > 0)
    && r.verified === (r.status === "COMPLETED"), "RECEIPT_COUNTS_MISMATCH");
  checkProgress(r, p, items);
  if (r.verified) {
    requireFact(!next && !r.errorCode && !r.queueSize && !r.remainingCount && r.acceptedCount === r.completedCount
      && r.items.every(i => i.verified) && r.confirmationDigest === planDigest, "CONSTRUCTION_UNVERIFIED");
    checkGrid(p, r);
  }
  return { ...ticket, receipt: r, executionSession: session };
}

// 已受理或已完工的证据只能延续。对端在同一摘要下退回空账、换操作号或换实体都不能成为补单依据。
function follows(previous: Execution, current: Execution): boolean {
  const a = previous.receipt, b = current.receipt;
  if (current.executionSession.tick < previous.executionSession.tick) return false;
  if (b.status === "FAILED" || b.status === "UNKNOWN") return true;
  if (a.status === "UNKNOWN" || a.status === "FAILED" || a.confirmationDigest && !b.confirmationDigest) return false;
  const items = new Map(b.items.map(i => [i.facilityId, i]));
  return a.items.every(i => {
    const now = items.get(i.facilityId)!;
    return i.size === now.size && (!i.operationId || now.operationId === i.operationId) && (!i.accepted || now.accepted)
      && (i.status !== "RUNNING" || now.status !== "QUEUED")
      && (!i.verified || now.verified && i.buildingId === now.buildingId);
  });
}

// 写前只有 PREVIEW 能发确认，已确认且无在途项时只能发 nextSegment。
// 首次回包和之后每次对账都以同一份写前账目为准，不能把一次只读查询当成写入证据。
function checkedWriteOutcome(before: Execution, result: Execution) {
  requireFact(follows(before, result), "OPERATION_DRIFT");
  const r = before.receipt, after = result.receipt;
  if (after.status === "FAILED" || after.status === "UNKNOWN") return result;
  requireFact(after.confirmationDigest === before.planDigest, "CONFIRMATION_UNPROVEN");
  if (r.status === "PREVIEW") return result;

  const index = r.nextSegment;
  requireFact(index !== null && !r.items.some(i => i.operationId && !i.verified), "SEGMENT_UNPROVEN");
  for (const [i, s] of r.segments.entries()) {
    const ids = after.segments[i].operationIds;
    requireFact(s.operationIds.every((id, j) => ids[j] === id)
      && (i === index || ids.length === s.operationIds.length), "OPERATION_DRIFT");
  }
  const added = after.segments[index].operationIds.length - r.segments[index].operationIds.length;
  // 直接写回包与请求对应。查账时只有本段新增操作号或新进入节流可作证，等待时长不作证。
  const throttle = after.status === "THROTTLED" && after.nextSegment === index
    && (!after.readOnly || r.status !== "THROTTLED");
  requireFact((added > 0 || throttle) && added >= after.newAcceptedCount, "SEGMENT_UNPROVEN");
  return result;
}

async function execute(action: IndustrialAction, ticket: Ticket, options: IndustrialOptions, connection: Connection, input: Json) {
  const { plan: p, planDigest } = ticket;
  const key = { projectId: p.projectId, planVersion: p.planVersion, planDigest, worldSessionId: world(p) };
  const read = async () => checkedExecution(ticket,
    await connection.callWithEnvelope("l2_planning.get_industrial_status", key));
  const unknown = (errorCode: string, previous?: Execution) => ({ ...ticket, status: "UNKNOWN", errorCode,
    outcomeUnknown: true, reconciledAfterLoss: false, retryAllowed: false,
    ...(previous && { lastKnownReceipt: previous.receipt, lastKnownSession: previous.executionSession }) });
  const pending = (code: string, before: Execution, lastObservedTick = before.executionSession.tick) =>
    ({ ...unknown(code, before), pendingWrite: { lastObservedTick } });
  async function reconcile(before: Execution, lastObservedTick = before.executionSession.tick) {
    try {
      const current = await read();
      // 新的查询时间只能防止后续查询倒退，不能代替本段的受理凭据。
      requireFact(current.executionSession.tick >= lastObservedTick, "OPERATION_DRIFT");
      lastObservedTick = current.executionSession.tick;
      const result = checkedWriteOutcome(before, current);
      if (result.receipt.outcomeUnknown) return pending(result.receipt.errorCode!, result);
      return { ...result, reconciledAfterLoss: true };
    } catch {
      return pending("RECONCILIATION_FAILED", before, lastObservedTick);
    }
  }
  // 旧版的丢回执结果只有 RECONCILIATION_FAILED。未决请求允许反复只读查账，原始凭据不可被旧状态覆盖。
  if (input.pendingWrite !== undefined || input.errorCode === "RECONCILIATION_FAILED") {
    requireFact(action === "status" && input.retryAllowed === false, "RECONCILIATION_REQUIRED");
    const progress = z.object({ lastObservedTick: nat }).strict().optional().parse(input.pendingWrite);
    const before = checkedExecution(ticket, {
      result: input.lastKnownReceipt, session: envelope.parse(input.lastKnownSession),
    });
    return reconcile(before, progress?.lastObservedTick);
  }
  let current: Execution;
  try {
    current = await read();
  } catch (error) {
    if ((error instanceof BridgeRpcError || error instanceof PlannerInputError)
      && ["WORLD_SESSION_CHANGED", "PLAN_NOT_FOUND", "NO_WORLD"].includes(error.code)) return unknown(error.code);
    throw error;
  }
  const saved = input.receipt ?? input.lastKnownReceipt;
  const session = input.executionSession ?? input.lastKnownSession;
  if (saved !== undefined || session !== undefined) {
    const previous = checkedExecution(ticket, { result: saved, session: envelope.parse(session) }, (saved as Json)?.readOnly === false);
    if (!follows(previous, current)) return unknown("OPERATION_DRIFT", previous);
  }
  if (action === "status") return current;
  const r = current.receipt;
  if (action === "start-meter" || action === "get-meter" || action === "stop-meter") {
    requireFact(r.verified, "CONSTRUCTION_UNVERIFIED");
    return meterAction(action, current, options, connection, read, input.report);
  }
  if (r.status === "UNKNOWN" || r.status === "FAILED") return current;
  const confirm = action === "confirm";
  if (confirm && r.confirmationDigest) return current;
  if (!confirm) {
    requireFact(r.confirmationDigest === planDigest, "CONFIRMATION_REQUIRED");
    const index = options.segment!;
    if (r.nextSegment === null || index < r.nextSegment || r.items.some(i => i.operationId && !i.verified)) return current;
    requireFact(index === r.nextSegment, "SEGMENT_OUT_OF_ORDER");
  }
  // 只有确认过、无在途项、且轮到本段时才发一次写请求。丢回执后永远只读，不在本次调用补单。
  const method = confirm ? "l2_planning.confirm_industrial" : "l2_planning.execute_industrial_segment";
  try {
    const reply = await connection.callWithEnvelope(method,
      { ...key, confirmationDigest: planDigest, ...(!confirm && { segment: options.segment }) });
    return checkedWriteOutcome(current, checkedExecution(ticket, reply, !confirm));
  } catch (error) {
    if (error instanceof PlannerInputError && ["WORLD_SESSION_CHANGED", "BRIDGE_IDENTITY_CHANGED"].includes(error.code)) {
      return pending(error.code, current);
    }
    // BridgeClient 在建立连接失败时尚未发送该请求。超时、断线和写失败均无此保证。
    if (error instanceof BridgeRpcError && error.source === "client" && error.method === method
      && error.code === "CONNECT_FAILED") throw error;
    if (error instanceof BridgeRpcError && error.source === "bridge") {
      if (["WORLD_SESSION_CHANGED", "PLAN_NOT_FOUND", "NO_WORLD"].includes(error.code)) return pending(error.code, current);
      // 主线程已开始执行后同样可能返回 TIMEOUT，不能据此认定零受理。
      if (error.code !== "TIMEOUT" && error.code !== "INTERNAL_ERROR") throw error;
    }
    return reconcile(current);
  }
}

function resultInput(input: unknown) {
  if (input && typeof input === "object" && "ok" in input && input.ok === true && "result" in input) return input.result;
  return input;
}

/** CLI 与离线自检共用同一入口。显式 live 以外的路径永远不实例化 Bridge。 */
export async function runIndustrialAction(action: IndustrialAction, input: unknown, options: IndustrialOptions = {},
  transport?: Transport): Promise<unknown> {
  requireFact(actions.includes(action), "INVALID_ARGUMENT");
  if (action === "thresholds") {
    requireFact(Array.isArray(input) && input.length > 0, "INVALID_WINDOW");
    return input.map(industrialWindowThreshold);
  }
  requireFact(options.live === true || action === "preview" || action === "verify-meter", "LIVE_AUTHORIZATION_REQUIRED");
  requireFact(options.live === undefined || typeof options.live === "boolean", "INVALID_ARGUMENT");
  let owned: BridgeClient | undefined;
  try {
    const value = resultInput(input);
    const job = action === "preview" ? jobSchema.parse(value) : undefined;
    if (job) {
      requireFact(job.targets.every(t => t.coreFacilityId === "core")
        && new Set(job.targets.map(t => t.resourceId)).size === job.targets.length
        && new Set(job.targets.map(t => t.id)).size === job.targets.length, "INVALID_TARGET");
      if (!options.live) return await preview(job);
      requireFact(job.snapshot === undefined, "OFFLINE_INPUT_FORBIDDEN");
    }
    const ticket = !job ? readTicket(value) : undefined;
    if (ticket && (action === "execute" || action === "confirm")) {
      requireFact((value as Json).retryAllowed !== false, "RECONCILIATION_REQUIRED");
      requireFact(options.confirmationDigest === ticket.planDigest, "CONFIRMATION_REQUIRED");
      if (action === "execute") requireFact(nat.safeParse(options.segment).success
        && options.segment! < ticket.plan.segments.length, "INVALID_SEGMENT");
    }
    if (action.endsWith("-meter")) {
      requireFact(options.windowMode === undefined || options.windowMode === "frame" || options.windowMode === "exact",
        "INVALID_WINDOW_MODE");
      requireFact(action === "start-meter" || name.safeParse(options.meterId).success, "METER_ID_REQUIRED");
      if (action === "verify-meter") return verifyRecordedMeter(ticket!, value, options);
    }
    requireFact(transport || process.env.MINDUSTRY_MCP_BRIDGE_FILE?.trim(), "EXPLICIT_BRIDGE_REQUIRED");
    const connection = await connect(transport ?? (owned = new IndustrialBridge([])), ticket?.plan);
    return job ? await preview(job, connection) : await execute(action, ticket!, options, connection, value as Json);
  } catch (error) {
    if (error instanceof PlannerInputError) throw error;
    // 连接异常可能包含路径、凭据和原始请求，仅允许稳定的机器码出现在 CLI 输出。
    const code = (error instanceof BridgeRpcError || error instanceof BridgePlanningError) && /^[A-Z][A-Z0-9_]{1,64}$/.test(error.code)
      ? error.code : "INVALID_INDUSTRIAL_INPUT";
    throw new PlannerInputError(code, "工业请求未通过，请核对方案和观测凭据。", "--industrial");
  } finally {
    owned?.disconnect();
  }
}

const memberShape = point.extend({ id: nat, block: name, rotation: direction, health: amount.positive() });
const legacyMeter = z.object({
  worldSessionId: name, planDigest: hash, meterId: z.string().regex(/^[1-9][0-9]{0,18}$/),
  windowMode: z.enum(["frame", "exact"]), reportVersion: z.literal(1).optional(), stopped: z.literal(true).optional(),
  modifiesWorld: z.literal(false), available: z.boolean(),
  status: z.enum(["UNAVAILABLE", "COMPLETE", "MEASURING", "WARMING_UP", "WAITING_BOUNDARY"]),
  reason: name.nullable(), failure: z.record(z.unknown()).nullable(),
  startRawGameTick: amount, lastRawGameTick: amount, lastUpdateId: z.union([nat, name]),
  updates: nat.max(120000), waveAtStart: nat, wave: nat, warmupTicks: z.literal(1200), windowTicks: z.literal(1800),
  expectedNextTick: nat.nullable(), missedBoundaries: nat, lastMiss: z.record(z.unknown()).nullable(), discardedWindows: nat,
  coreX: nat, coreY: nat, coreId: nat, coreCapacity: pos, team: name, items: z.array(product).min(1).max(4),
  maxUpdates: z.literal(120000), maxTicks: z.literal(72000), members: z.array(memberShape),
  countUnit: z.literal("items"), rateUnit: z.literal("items/60_game_ticks"),
  baseline: z.record(z.unknown()), basis: name, rateBasis: name,
  boundaries: z.array(z.record(z.unknown())).max(4), windows: z.array(z.record(z.unknown())).max(3),
  maxAllowedFrameTicks: z.literal(6).optional(), start: z.record(z.unknown()).optional(),
  coalFeeds: z.array(z.object({ drillId: nat, destinationId: nat }).strict()).optional(),
}).strict();
// 两代报文沿用相同的 windowMode 和 reportVersion。按整组结构判别，禁止逐字段降级。
const tracedMember = memberShape.extend({
  team: name, facilityId: name,
  footprint: z.object({ minX: nat, minY: nat, maxX: nat, maxY: nat, size: pos, offset: int }).strict(),
});
const outlet = z.object({
  sourceId: name, resourceId: item, contactIds: z.array(name).min(1).max(8), terminalId: name, terminalBuildingId: nat,
}).strict();
const inventory = z.object({
  poolId: name, resourceId: IndustrialProductSchema, inventory: nat, remaining: pos, requiredTicks: pos,
  initialBuffer: nat, nativeUpperBound: pos, consumptionCredit: z.literal(0), longTermProven: z.literal(false),
  plannedUpperBound: pos, existingUpperBound: nat, inboundUpperBound: pos,
}).strict();
const evidenceRef = z.string().max(128).refine(s => s.trim().length > 0);
const inventoryRows = z.array(z.union([inventory, inventory.extend({
  plannedEvidence: evidenceRef, existingEvidence: evidenceRef, coveredTicks: pos.max(2_147_483_647),
})])).max(4);
const tracedMeter = legacyMeter.extend({
  members: z.array(tracedMember).max(256), outletPlanMatched: z.boolean(), outlets: z.array(outlet).max(256),
  poolId: name, poolMembers: z.array(nat).min(1).max(8192), inventoryWindows: inventoryRows,
  deliveryBasis: z.literal("按终点实体与物料逐更新核对出货、在途变化和收货。合流后不分摊终点件数，采集完整不代表达标。"),
});
type TracedReport = z.infer<typeof tracedMeter>;
const meterShape = z.union([tracedMeter, legacyMeter]);
type Report = z.infer<typeof meterShape>;

// 限于本卡原版方块。即使施工回执和计量回包一起改小占地，也不能把多格建筑当成一格。
const nativeSizes = new Map([
  ["mechanical-drill", 2], ["pneumatic-drill", 2], ["graphite-press", 2], ["silicon-smelter", 2],
  ["conveyor", 1], ["junction", 1], ["combustion-generator", 1], ["power-node", 1],
  ["core-shard", 3], ["core-foundation", 4], ["core-nucleus", 5],
  ["core-bastion", 4], ["core-citadel", 5], ["core-acropolis", 6],
]);

function meterIdentity(ex: Execution, value: unknown, options: IndustrialOptions, stopping?: boolean): Report {
  const { plan: p, planDigest, receipt: r } = ex;
  const report = meterShape.parse(value);
  const mode = options.windowMode ?? "exact";
  requireFact(r.verified && report.worldSessionId === world(p) && report.planDigest === planDigest
    && (!options.meterId || report.meterId === options.meterId) && report.windowMode === mode
    && (stopping === undefined || !!report.stopped === stopping)
    && report.coreId === p.core.id && report.coreX === p.core.x && report.coreY === p.core.y
    && report.coreCapacity === p.core.storageCapacity && report.team === p.team, "METER_MISMATCH");
  const frame = mode === "frame";
  requireFact(frame === !!report.start && frame === (report.reportVersion === 1)
    && frame === (report.maxAllowedFrameTicks === 6) && frame === (typeof report.lastUpdateId === "string")
    && ((frame || "outletPlanMatched" in report) && !!p.power) === !!report.coalFeeds, "METER_MODE_MISMATCH");
  sameMembers(report.items, p.targets.map(t => product.parse(t.resourceId.slice(5))), "PRODUCT_MISMATCH");
  sameMembers(report.members.map(m => m.id), r.items.map(i => i.buildingId!), "MEMBERS_MISMATCH");
  const entities = new Map(r.items.map(i => [i.buildingId, i]));
  for (const m of report.members) {
    const i = entities.get(m.id)!;
    requireFact(m.x === i.x && m.y === i.y && m.block === i.blockId && m.rotation === i.rotation
      && m.health === i.health && i.size === nativeSizes.get(i.blockId), "ENTITY_MISMATCH");
  }
  if ("outletPlanMatched" in report) {
    for (const m of report.members) {
      const i = entities.get(m.id)!;
      requireFact(m.team === i.team && m.facilityId === (report.outletPlanMatched ? i.facilityId : "building-" + m.id),
        "ENTITY_MISMATCH");
      // 原生整型 offset 为 0，JS 计算一格或两格宽的占地时可能得到 -0。
      requireFact(canonical(m.footprint) === canonical(industrialFootprint(i, i.size)), "FOOTPRINT_MISMATCH");
    }
    requireFact(report.poolId === world(p) + "/core/" + p.core.id && report.poolMembers[0] === p.core.id,
      "CORE_POOL_MISMATCH");
    sameMembers(report.poolMembers, p.core.poolMembers, "CORE_POOL_MISMATCH");
  }
  return report;
}

function checkMeterProgress(previous: Report, next: Report) {
  // 同一计量器的方案绑定、库存原点与实物身份不可在读取或停止时切换。
  const origin = (r: Report) => [r.startRawGameTick, r.start, r.waveAtStart, r.baseline, r.members, r.coalFeeds,
    "outletPlanMatched" in r && [r.outletPlanMatched, r.outlets, r.poolId, r.poolMembers, r.inventoryWindows]];
  requireFact(isDeepStrictEqual(origin(previous), origin(next)) && next.updates >= previous.updates
    && next.lastRawGameTick >= previous.lastRawGameTick && next.missedBoundaries >= previous.missedBoundaries
    && (!previous.available || next.available),
  "METER_MISMATCH");
  if (next.status === "UNAVAILABLE") return;
  requireFact(previous.status !== "UNAVAILABLE" && BigInt(next.lastUpdateId) - BigInt(previous.lastUpdateId)
    === BigInt(next.updates - previous.updates), "UPDATE_COUNT_MISMATCH");
  if (next.missedBoundaries === previous.missedBoundaries) {
    requireFact(previous.boundaries.every((b, i) => isDeepStrictEqual(b, next.boundaries[i]))
      && previous.windows.every((w, i) => isDeepStrictEqual(w, next.windows[i])), "WINDOW_CHAIN_MISMATCH");
  }
}

async function meterAction(action: IndustrialAction, before: Execution, options: IndustrialOptions, connection: Connection,
  read: () => Promise<Execution>, saved: unknown) {
  const { plan: p, planDigest, receipt: r } = before;
  const key = { worldSessionId: world(p), windowMode: options.windowMode ?? "exact" };
  const query = { ...key, meterId: options.meterId };
  const method = action === "start-meter" ? "start" : action === "get-meter" ? "get" : "stop";
  let previous = method !== "start" && saved !== undefined ? meterIdentity(before, saved, options, false) : undefined;
  if (previous) assessReport(before, previous);
  let lastSession = before.executionSession;
  // 停止会释放唯一计量器，必须先以只读调用核实归属，不能仅凭编号停止别人的观测。
  if (method === "stop") {
    const check = await connection.callWithEnvelope("l2_planning.get_line_meter", query);
    lastSession = readSession(check.session, p, lastSession);
    const current = meterIdentity(before, check.result, options, false);
    if (previous) checkMeterProgress(previous, current);
    assessReport(before, current);
    previous = current;
  }
  const params = method === "start" ? { ...key, planDigest, core: { x: p.core.x, y: p.core.y },
    items: p.targets.map(t => product.parse(t.resourceId.slice(5))), buildingIds: r.items.map(i => i.buildingId) } : query;
  const response = await connection.callWithEnvelope("l2_planning." + method + "_line_meter", params);
  const meterSession = readSession(response.session, p, lastSession);
  const after = await read();
  readSession(after.executionSession, p, meterSession);
  requireFact(after.receipt.verified && isDeepStrictEqual(after.receipt, before.receipt), "CONSTRUCTION_CHANGED");
  const report = meterIdentity(after, response.result, options, method === "stop");
  if (previous) checkMeterProgress(previous, report);
  return { ...after, meterSession, report, assessment: assessReport(after, report), offline: false };
}

function verifyRecordedMeter(ticket: Ticket, value: unknown, options: IndustrialOptions) {
  const data = z.object({ receipt: z.unknown(), executionSession: envelope, meterSession: envelope,
    report: z.unknown() }).parse(value);
  readSession(data.meterSession, ticket.plan);
  readSession(data.executionSession, ticket.plan, data.meterSession);
  const ex = checkedExecution(ticket, { result: data.receipt, session: data.executionSession });
  const report = meterIdentity(ex, data.report, options);
  return { offline: true, planDigest: ticket.planDigest, meterId: report.meterId, windowMode: report.windowMode,
    assessment: assessReport(ex, report) };
}

function assessReport(ex: Execution, report: Report) {
  if (report.status === "UNAVAILABLE") {
    requireFact(report.reason && report.failure?.reason === report.reason && !report.available
      && !report.windows.length, "INVALID_METER_FAILURE");
    return { status: "UNAVAILABLE", reason: report.reason, deliveries: [] };
  }
  const complete = report.status === "COMPLETE";
  requireFact(!report.failure && !report.reason && report.available === complete && complete === (report.windows.length === 3)
    && report.boundaries.length === (report.status === "MEASURING" || complete ? report.windows.length + 1 : 0),
  "INCOMPLETE_METER");
  const points = boundaries(report);
  checkLogistics(report, points);
  if (ex.plan.power) verifyCoalFeeds(ex, report);
  let previous = report.start ? startStamp.parse(report.start).items : undefined;
  if (previous) checkReadings(report, previous);
  for (const b of points) {
    checkReadings(report, b.items, previous);
    previous = b.items;
    const minimum = "admission" in b && b.admission ? checkContinuity(report, b.admission, 1) : undefined;
    if (ex.receipt.power) verifyPowerPoint(ex.receipt.power, b, minimum);
    else requireFact(!b.power, "UNEXPECTED_POWER");
  }
  const check = (w: MeterWindow, i: number) => deliveries(ex, report, points, i, w);
  const frame = report.windowMode === "frame";
  let rows;
  if ("outletPlanMatched" in report) {
    const routes = verifyOutlets(ex, report);
    verifyInventory(ex.plan, report, points);
    const windows = report.windows.map(w => (frame ? tracedFrameWindow : tracedExactWindow).parse(w));
    rows = windows.flatMap(check);
    verifyShipments(ex.plan, report, routes, points, windows);
  } else {
    rows = report.windows.flatMap((w, i) => check((frame ? frameWindow : exactWindow).parse(w), i));
  }
  const status = complete ? rows.every(row => row.passed) ? "PASSED" : "FAILED" : "PENDING";
  return { status, deliveries: rows,
    ...("outletPlanMatched" in report && { outletPlanMatched: report.outletPlanMatched }) };
}

const rawId = z.string().regex(/^(?:0|[1-9]\d{0,18})$/).refine(v => BigInt(v) <= 9223372036854775807n);
const stamp = z.object({
  rawGameTick: amount, rawGameTickText: z.string().max(32).regex(/^(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/),
  rawGameTickBits: z.string().regex(/^[0-9a-f]{16}$/), updateId: rawId, deltaTicks: amount,
}).strict();
type Stamp = z.infer<typeof stamp>;
const frameSegment = z.object({
  minimumTicks: pos, durationExactTicks: name, checkedUpdates: pos.max(120000), simulationDeltaTicks: amount.positive(),
  maxFrameTicks: amount.positive(), maxFrameExactTicks: name, maxFrameStart: stamp, maxFrameEnd: stamp, continuous: z.literal(true),
}).strict();
const reading = z.object({
  item: product, core: nat, coreItemCount: nat, producerBuffer: nat, conveyor: nat, junction: nat,
}).strict();
const startStamp = stamp.extend({ items: z.array(reading) });
const pointFields = {
  items: z.array(reading), wave: nat, coreHealth: amount.positive(), logistics: z.record(z.unknown()),
  power: z.record(z.unknown()).optional(),
};
const framePoint = stamp.extend({
  ...pointFields, previousFrame: stamp, segment: frameSegment, admission: z.record(z.unknown()).optional(),
});
const exactPoint = z.object({ ...pointFields, rawGameTick: nat, gameTick: nat, updateId: nat,
  inventoryWindows: inventoryRows.optional() }).strict();
type Boundary = z.infer<typeof framePoint> | z.infer<typeof exactPoint>;
const segmentDuration = (a: { rawGameTick: number }, b: { rawGameTick: number }) => tick(b.rawGameTick) - tick(a.rawGameTick);

function verifyStamp(s: Stamp, initial = false) {
  tick(s.rawGameTick);
  word.setFloat64(0, s.rawGameTick);
  requireFact(word.getBigUint64(0).toString(16).padStart(16, "0") === s.rawGameTickBits
    && Object.is(Number(s.rawGameTickText), s.rawGameTick) && (initial || s.deltaTicks > 0)
    && Math.fround(s.deltaTicks) === s.deltaTicks, "RAW_STAMP_MISMATCH");
}

// 十进制原文仅作交叉校验。决策分子始终取位串核实过的两个原始端点的整数差。
function checkDecimal(raw: string, span: bigint) {
  requireFact(raw.length <= 1100 && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw), "INVALID_DECIMAL_SPAN");
  const [whole, fraction = ""] = raw.split(".");
  requireFact(BigInt(whole + fraction) * tickUnit === span * (10n ** BigInt(fraction.length)), "SPAN_MISMATCH");
}

function frameProof(a: Stamp, b: z.infer<typeof framePoint>, minimum: 1200 | 1800) {
  const { previousFrame: prev, segment: s } = b;
  const duration = segmentDuration(a, b), largest = segmentDuration(s.maxFrameStart, s.maxFrameEnd);
  const n = BigInt(s.checkedUpdates), limit = BigInt(minimum) * tickUnit;
  requireFact(s.minimumTicks === minimum && duration >= limit && duration < limit + 6n * tickUnit
    && segmentDuration(a, prev) < limit && BigInt(prev.updateId) + 1n === BigInt(b.updateId)
    && BigInt(b.updateId) - BigInt(a.updateId) === n
    && BigInt(s.maxFrameEnd.updateId) === BigInt(s.maxFrameStart.updateId) + 1n
    && largest > 0n && largest <= 6n * tickUnit && largest <= duration && duration <= largest * n,
  "FRAME_BOUNDARY_UNPROVEN");
  checkDecimal(s.durationExactTicks, duration);
  checkDecimal(s.maxFrameExactTicks, largest);
  requireFact(s.maxFrameTicks === Number(s.maxFrameExactTicks), "MAX_FRAME_MISMATCH");
  // 最大帧有可能就是最后一帧或第一帧，重复出现的锚点必须完全一致。
  const points = [a, prev, b, s.maxFrameStart, s.maxFrameEnd];
  for (const [i, point] of points.entries()) {
    verifyStamp(point, point.updateId === a.updateId && minimum === 1200);
    const id = BigInt(point.updateId);
    requireFact(id >= BigInt(a.updateId) && id <= BigInt(b.updateId), "FRAME_OUTSIDE_SEGMENT");
    for (const earlier of points.slice(0, i)) {
      const diff = id - BigInt(earlier.updateId), span = segmentDuration(earlier, point);
      requireFact(diff === 0n ? span === 0n && earlier.deltaTicks === point.deltaTicks
        : diff > 0n ? span > 0n && span <= diff * largest : span < 0n && span >= diff * largest,
      "FRAME_STEP_MISMATCH");
    }
  }
  requireFact(s.simulationDeltaTicks >= b.deltaTicks && s.simulationDeltaTicks >= s.maxFrameEnd.deltaTicks,
    "INVALID_SIMULATION_DELTA");
}

function boundaries(r: Report): Boundary[] {
  const frame = r.windowMode === "frame", first = tick(r.startRawGameTick), last = tick(r.lastRawGameTick);
  const id = BigInt(frame ? rawId.parse(r.lastUpdateId) : nat.parse(r.lastUpdateId));
  requireFact(id >= BigInt(r.updates) && last >= first && last - first <= 72000n * tickUnit
    && (r.updates === 0) === (last === first) && r.wave >= r.waveAtStart, "INVALID_TIMELINE");
  let points: Boundary[];
  if (frame) {
    const start = startStamp.parse(r.start);
    verifyStamp(start, true);
    requireFact(r.startRawGameTick === start.rawGameTick && BigInt(start.updateId) + BigInt(r.updates) === id
      && last - first <= BigInt(r.updates) * 6n * tickUnit
      && !r.missedBoundaries && !r.discardedWindows && !r.lastMiss && r.expectedNextTick === null
      && r.status !== "WAITING_BOUNDARY", "FRAME_CLOCK_MISMATCH");
    const series = r.boundaries.map(b => framePoint.parse(b));
    for (const [i, b] of series.entries()) {
      requireFact(!!b.admission === (i === 0), "INVALID_ADMISSION");
      frameProof(series[i - 1] ?? start, b, i === 0 ? 1200 : 1800);
    }
    points = series;
    const anchor = series.at(-1) ?? start;
    if (!r.available) requireFact(last - tick(anchor.rawGameTick) < (series.length ? 1800n : 1200n) * tickUnit,
      "MISSING_BOUNDARY");
  } else {
    const series = r.boundaries.map(b => exactPoint.parse(b));
    if (!series.length) requireFact((r.status === "WARMING_UP") === (last - first < 1200n * tickUnit),
      "EXACT_BOUNDARY_MISMATCH");
    for (const [i, b] of series.entries()) {
      const recheck = "outletPlanMatched" in r && i === 0 && tick(b.rawGameTick) - first > 1200n * tickUnit;
      requireFact(recheck === !!b.inventoryWindows, "INVENTORY_WINDOW_MISMATCH");
      requireFact(b.rawGameTick === b.gameTick && (i ? b.gameTick - series[i - 1].gameTick === 1800
        && b.updateId > series[i - 1].updateId : tick(b.gameTick) - first >= 1200n * tickUnit
          && BigInt(b.updateId) > id - BigInt(r.updates)), "EXACT_BOUNDARY_MISMATCH");
    }
    if (r.missedBoundaries) {
      const miss = z.object({ expected: nat, observed: amount, updateId: nat }).strict().parse(r.lastMiss);
      requireFact(miss.observed > miss.expected && miss.observed <= (series[0]?.gameTick ?? r.lastRawGameTick)
        && miss.updateId <= (series[0]?.updateId ?? Number(id)) && r.discardedWindows <= r.missedBoundaries * 2,
      "INVALID_BOUNDARY_RESTART");
    } else requireFact(!r.discardedWindows && !r.lastMiss, "INVALID_BOUNDARY_RESTART");
    const expected = !r.available && series.length ? series.at(-1)!.gameTick + 1800 : null;
    requireFact(r.expectedNextTick === expected && (expected === null || r.lastRawGameTick < expected),
      "EXACT_BOUNDARY_MISMATCH");
    points = series;
  }
  const end = points.at(-1);
  if (end) {
    const passed = last - tick(end.rawGameTick), count = id - BigInt(end.updateId);
    requireFact(passed >= 0n && count >= 0n && (passed === 0n) === (count === 0n)
      && (!frame || passed <= count * 6n * tickUnit) && (!r.available || count === 0n), "WINDOW_CHAIN_MISMATCH");
  }
  return points;
}

const floatBits = z.string().regex(/^[0-9a-f]{8}$/);
function checkPowerFraction(value: number, bits: string, running: boolean) {
  word.setFloat32(0, value);
  requireFact(value === word.getFloat32(0) && word.getUint32(0).toString(16).padStart(8, "0") === bits
    && value <= 1 && units(value) * 10n >= 9n * tickUnit
    && (!running || value >= Math.fround(1 - Math.fround(0.0001))), "POWER_STARVED");
}

const counts = { checkedUpdates: pos, expectedUpdates: pos, pollutionFreeUpdates: pos,
  pollutionCount: z.literal(0), gapCount: z.literal(0) };
const checksSchema = z.object({
  ...counts, inventoryReconciliations: pos, continuous: z.literal(true),
  fullCoverageUpdates: pos.optional(), powerCheckedUpdates: pos.optional(),
  members: z.array(z.object({
    ...counts, buildingId: nat, completeCoverage: z.literal(true), runningRequired: z.boolean(),
    runningUpdates: pos.optional(), continuousRunning: z.literal(true).optional(),
    powerRequired: z.boolean().optional(), inputsSatisfiedUpdates: pos.optional(), powerSatisfiedUpdates: pos.optional(),
    minPowerStatus: amount.optional(), minPowerStatusBits: floatBits.optional(),
  }).strict()),
}).strict();

function checkContinuity(report: Report, value: unknown, expected: number) {
  const checks = checksSchema.parse(value);
  const sufficient = (r: z.infer<typeof checksSchema> | z.infer<typeof checksSchema>["members"][number]) =>
    r.expectedUpdates === expected && r.checkedUpdates === expected && r.pollutionFreeUpdates === expected;
  const powered = report.items.includes("silicon");
  requireFact(sufficient(checks) && checks.inventoryReconciliations === expected
    && checks.powerCheckedUpdates === (powered ? expected : undefined)
    && checks.fullCoverageUpdates === (powered ? expected : undefined), "EVIDENCE_GAP");
  sameMembers(checks.members.map(m => m.buildingId), report.members.map(m => m.id), "MEMBERS_MISMATCH");
  let minimum = 1;
  for (const m of checks.members) {
    const { block } = report.members.find(b => b.id === m.buildingId)!;
    const active = !["power-node", "conveyor", "junction"].includes(block);
    const power = block === "silicon-smelter";
    requireFact(sufficient(m) && m.runningRequired === active && m.runningUpdates === (active ? expected : undefined)
      && m.continuousRunning === (active ? true : undefined) && m.inputsSatisfiedUpdates === (active ? expected : undefined)
      && m.powerRequired === (active ? power : undefined) && m.powerSatisfiedUpdates === (active ? expected : undefined)
      && power === (m.minPowerStatus !== undefined) && power === !!m.minPowerStatusBits, "MEMBER_CHECK_GAP");
    if (power) {
      checkPowerFraction(m.minPowerStatus!, m.minPowerStatusBits!, true);
      minimum = Math.min(minimum, m.minPowerStatus!);
    }
  }
  return minimum;
}

type Site = Pick<z.infer<typeof tracedMember>, "id" | "block" | "x" | "y" | "rotation" | "facilityId" | "footprint">;
type Route = { sourceId: string; resourceId: string; terminal: Site; inlet: number };
const steps = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const inputs = new Map<string, Record<string, number>>([
  ["graphite-press", { "item:coal": 2 }], ["silicon-smelter", { "item:coal": 1, "item:sand": 2 }],
  ["combustion-generator", { "item:coal": 1 }],
]);
const isTransport = (site: Site) => site.block === "conveyor" || site.block === "junction";
const portKey = (id: number, resource: string) => id + "/" + resource;

// 从已验明的原生占地重走每条出料线。合流时按最后一个入口记账，交叉器沿来向直穿。
function verifyOutlets({ plan: p, receipt }: Execution, r: TracedReport) {
  const size = nativeSizes.get(p.core.blockId);
  requireFact(size && p.core.blockId.startsWith("core-"), "CORE_POOL_MISMATCH");
  const core: Site = { ...p.core, facilityId: "core", block: p.core.blockId, footprint: industrialFootprint(p.core, size) };
  const cells = new Map<string, Site>();
  const ids = new Map(receipt.items.map(i => [i.facilityId, i.buildingId!]));
  ids.set("core", core.id);
  for (const site of [...r.members, core]) {
    for (const tile of footprintCells(site.footprint)) {
      const key = tile.x + "/" + tile.y;
      requireFact(!cells.has(key), "FOOTPRINT_MISMATCH");
      cells.set(key, site);
    }
  }
  const routes = new Map<number, Route>(), lanes = new Map<string, string>();
  const used = new Set<number>(), edges = new Set<string>(), ports = new Set<string>();
  const edge = (from: number, to: number, resource: string) => from + "/" + portKey(to, resource);
  const outlets = new Map(r.outlets.map(o => [o.sourceId, o]));
  requireFact(outlets.size === r.outlets.length && outlets.size === p.sources.length, "OUTLET_MISMATCH");
  for (const source of p.sources) {
    const origin = r.members.find(m => m.id === ids.get(source.facilityId))!;
    const o = outlets.get(origin.facilityId);
    requireFact(o && o.resourceId === "item:" + source.item, "OUTLET_MISMATCH");
    const fp = origin.footprint, contacts = new Map<Site, number>();
    for (let x = fp.minX - 1; x <= fp.maxX + 1; x++) for (let y = fp.minY - 1; y <= fp.maxY + 1; y++) {
      const inbound = inboundRotation({ x, y }, fp), next = cells.get(x + "/" + y);
      if (inbound < 0 || !next) continue;
      if (next === core || next.block === "junction" || next.block === "conveyor" && next.rotation !== inbound
        || inputs.get(next.block)?.[o.resourceId]) contacts.set(next, (inbound + 2) & 3);
    }
    const sites = [...contacts.keys()];
    sameMembers(o.contactIds, sites.map(s => s.facilityId), "OUTLET_MISMATCH");
    if (sites.length > 1) {
      const rotation = sites[0].rotation, [dx, dy] = steps[rotation];
      // 本卡只允许两格宽的钻机，双出口须落在同一条连续、同向的传送带上。
      requireFact(origin.block.endsWith("-drill") && sites.length === 2
        && sites.every(s => s.block === "conveyor" && s.rotation === rotation)
        && Math.abs(sites[0].x - sites[1].x) === Math.abs(dx)
        && Math.abs(sites[0].y - sites[1].y) === Math.abs(dy), "AMBIGUOUS_OUTLET");
    }
    for (const [contact, incoming] of contacts) {
      let from: Site = origin, to = contact, direction = incoming;
      const seen = new Set<string>();
      while (isTransport(to)) {
        edges.add(edge(from.id, to.id, o.resourceId));
        used.add(to.id);
        if (to.block === "conveyor") {
          requireFact(to.rotation !== ((direction + 2) & 3), "BELT_DIRECTION_MISMATCH");
          direction = to.rotation;
        }
        const lane = to.id + "/" + (to.block === "junction" ? direction & 1 : 0);
        const flow = direction + "/" + o.resourceId;
        requireFact(!seen.has(lane) && (!lanes.has(lane) || lanes.get(lane) === flow), "MIXED_PATH");
        seen.add(lane);
        lanes.set(lane, flow);
        const [dx, dy] = steps[direction];
        const next = cells.get((to.x + dx) + "/" + (to.y + dy));
        requireFact(next, "OPEN_OUTPUT_PATH");
        from = to;
        to = next;
      }
      edges.add(edge(from.id, to.id, o.resourceId));
      requireFact(to.id === o.terminalBuildingId && to.facilityId === o.terminalId
        && (to === core ? p.request.products.some(id => id === o.resourceId) : inputs.get(to.block)?.[o.resourceId])
        && (!routes.has(origin.id) || routes.get(origin.id)!.inlet === from.id), "TERMINAL_MISMATCH");
      routes.set(origin.id, { sourceId: o.sourceId, resourceId: o.resourceId, terminal: to, inlet: from.id });
      ports.add(portKey(to.id, o.resourceId));
    }
  }
  sameMembers([...edges], p.layout.links.map(l => edge(ids.get(l.fromFacilityId)!, ids.get(l.toFacilityId)!, l.resourceId)),
    "OUTLET_LINK_MISMATCH");
  for (const site of r.members) {
    if (isTransport(site)) requireFact(used.has(site.id), "UNBOUND_ROUTE");
    for (const resource of Object.keys(inputs.get(site.block) ?? {})) {
      requireFact(ports.has(portKey(site.id, resource)), "MISSING_FEED");
    }
  }
  return routes;
}

// 从确认布局逐跳追到各个煤耗终点。交叉器必须直穿，不能把另一轴的煤算给这条线。
function verifyCoalFeeds({ plan: p, receipt }: Execution, report: Report) {
  const facilities = new Map(receipt.items.map(i => [i.facilityId, i]));
  const selected = receipt.items.filter(i => i.blockId === "combustion-generator");
  requireFact(selected.length === 2, "GENERATOR_COUNT_MISMATCH");
  const expected = new Set<string>(), fed = new Set<number>();
  const incoming = new Map<string, Set<string>>();
  for (const source of p.sources.filter(s => s.item === "coal")) {
    const origin = facilities.get(source.facilityId)!;
    const destinations = new Set<string>();
    const seen = new Set<string>(), finished = new Set<string>();
    const visit = (id: string, direction?: number) => {
      const from = facilities.get(id)!;
      const key = id + "/" + direction;
      if (finished.has(key)) return;
      requireFact(!seen.has(key), "CYCLIC_COAL_ROUTE");
      seen.add(key);
      const outgoing = p.layout.links.filter(l => l.fromFacilityId === id && l.resourceId === "item:coal");
      let used = 0;
      for (const edge of outgoing) {
        const to = facilities.get(edge.toFacilityId);
        requireFact(to, "UNBOUND_COAL_ROUTE");
        let rotation: number | undefined;
        if (from.blockId === "junction") {
          rotation = inboundRotation(from, industrialFootprint(to, to.size));
          if (rotation !== direction) continue;
        } else if (to.blockId === "junction") {
          const inbound = inboundRotation(to, industrialFootprint(from, from.size));
          requireFact(inbound >= 0, "INVALID_COAL_PORT");
          rotation = (inbound + 2) & 3;
        }
        used++;
        if (to.blockId === "conveyor" || to.blockId === "junction") visit(to.facilityId, rotation);
        else {
          requireFact(["graphite-press", "silicon-smelter", "combustion-generator"].includes(to.blockId),
            "INVALID_COAL_DESTINATION");
          destinations.add(to.facilityId);
          const supplies = incoming.get(to.facilityId) ?? new Set<string>();
          supplies.add(source.facilityId);
          incoming.set(to.facilityId, supplies);
          expected.add(origin.buildingId + "/" + to.buildingId);
          fed.add(to.buildingId!);
        }
      }
      requireFact(used === 1 || used > 1 && from.blockId.endsWith("-drill"), "UNBOUND_COAL_ROUTE");
      seen.delete(key);
      finished.add(key);
    };
    visit(origin.facilityId);
    const blocks = new Set([...destinations].map(id => facilities.get(id)!.blockId));
    requireFact(blocks.size === 1 && (!blocks.has("combustion-generator") || destinations.size === 1), "SHARED_COAL_SOURCE");
  }
  requireFact(selected.every(b => fed.has(b.buildingId!)) && receipt.items.filter(b =>
    b.blockId === "graphite-press" || b.blockId === "silicon-smelter").every(b => incoming.has(b.facilityId)),
  "MISSING_COAL_FEED");
  // 旧版仅 frame 含明细，新版两种模式均须提供。meterIdentity 已按版本检查其存在性。
  if (report.coalFeeds) sameMembers(report.coalFeeds.map(f => f.drillId + "/" + f.destinationId),
    [...expected], "COAL_FEED_MISMATCH");
}

const powerIdentity = {
  graphId: nat, ratedGenerationPerSecond: amount.positive(), ratedDemandPerSecond: amount.positive(),
};
const powerPoint = z.object({
  ...powerIdentity, producers: pos, consumers: pos, producedThisFrame: amount, neededThisFrame: amount.positive(),
  deltaTicks: amount.positive(), powerStatus: amount, powerStatusBits: floatBits, satisfaction: amount,
  satisfactionBits: floatBits,
}).strict();
const powerWindow = z.object({
  ...powerIdentity, basis: name, amountUnit: z.literal("power"), simulationRateUnit: z.literal("power/60_simulation_ticks"),
  gameRateUnit: z.literal("power/60_game_ticks"), simulationDeltaTicks: amount.positive(),
  produced: amount, needed: amount.positive(), producedPerSecond: amount, neededPerSecond: amount,
  producedPerGameSecond: amount, neededPerGameSecond: amount, minPowerStatus: amount, minPowerStatusBits: floatBits,
  minSatisfaction: amount, minSatisfactionBits: floatBits,
}).strict();
type Grid = NonNullable<Receipt["power"]>;

function verifyGrid(g: Grid, evidence: z.infer<typeof powerPoint> | z.infer<typeof powerWindow>) {
  requireFact(evidence.graphId === g.graphId && evidence.ratedGenerationPerSecond === g.ratedGenerationPerSecond
    && evidence.ratedDemandPerSecond === g.ratedDemandPerSecond, "GRID_MISMATCH");
}
function verifyPowerPoint(grid: Grid, b: Boundary, minimum?: number) {
  const p = powerPoint.parse(b.power);
  verifyGrid(grid, p);
  requireFact(p.producers === grid.producers && p.consumers === grid.consumers && p.producedThisFrame >= p.neededThisFrame
    && (!("deltaTicks" in b) || p.deltaTicks === b.deltaTicks)
    && (minimum === undefined || minimum === p.powerStatus), "POWER_MISMATCH");
  checkPowerFraction(p.powerStatus, p.powerStatusBits, "deltaTicks" in b);
  checkPowerFraction(p.satisfaction, p.satisfactionBits, false);
}
function verifyPowerWindow(grid: Grid, value: unknown, duration: number, delta: number, end: Boundary, minimum?: number) {
  const w = powerWindow.parse(value), b = powerPoint.parse(end.power);
  verifyGrid(grid, w);
  requireFact(w.simulationDeltaTicks === delta && w.produced >= w.needed
    && w.produced >= b.producedThisFrame && w.needed >= b.neededThisFrame
    && w.producedPerSecond === w.produced * 60 / delta && w.neededPerSecond === w.needed * 60 / delta
    && w.producedPerGameSecond === w.produced * 60 / duration && w.neededPerGameSecond === w.needed * 60 / duration
    && w.minPowerStatus <= b.powerStatus && w.minSatisfaction <= b.satisfaction
    && (minimum === undefined || minimum === w.minPowerStatus), "POWER_MISMATCH");
  checkPowerFraction(w.minPowerStatus, w.minPowerStatusBits, "deltaTicks" in end);
  checkPowerFraction(w.minSatisfaction, w.minSatisfactionBits, false);
}

const logistics = z.object({
  summary: z.object({
    drills: nat, belts: nat, turrets: nat, crafters: nat, orientationIssueCount: nat, missingInputCount: nat,
    blockedOutputCount: nat, mixedItemFlowCount: nat, wrongLiquidTypeCount: nat, dropZoneViolationCount: nat,
    drillNoOutputCount: nat, deadEndBeltCount: nat, unfedTurretCount: nat, powerStarvedCount: nat,
  }).strict(),
  coreHealth: amount.positive(), wave: nat, buildingCount: pos.max(8192),
  issues: z.array(point.extend({ code: name })), worldFactoryCount: nat, resolvedFactoryCount: nat,
  worldDrillCount: nat, resolvedDrillCount: nat, completeCoverage: z.boolean(), firstUnresolvedId: int.optional(),
}).strict();

function checkLogistics(report: Report, points: Boundary[]) {
  const base = logistics.parse(report.baseline);
  const powered = report.items.includes("silicon");
  const selected = new Set(report.members.map(m => m.x + "/" + m.y));
  selected.add(report.coreX + "/" + report.coreY);
  const known = new Set(base.issues.map(row => canonical(row)));
  const drills = report.members.filter(m => m.block.endsWith("-drill")).length;
  const belts = report.members.filter(m => m.block === "conveyor").length;
  const factories = report.members.filter(m => m.block.endsWith("-drill")
    || ["graphite-press", "silicon-smelter"].includes(m.block)).length;
  const coverage = (q: z.infer<typeof logistics>) => {
    requireFact(q.buildingCount >= selected.size && q.worldDrillCount >= drills && q.worldFactoryCount >= factories
      && q.summary.drills >= drills && q.summary.belts >= belts && q.summary.crafters >= factories - drills
      && q.worldFactoryCount >= q.worldDrillCount && q.resolvedFactoryCount >= q.resolvedDrillCount
      && q.worldFactoryCount - q.resolvedFactoryCount >= q.worldDrillCount - q.resolvedDrillCount
      && q.resolvedFactoryCount <= q.worldFactoryCount && q.resolvedDrillCount <= q.worldDrillCount
      && q.completeCoverage === (q.resolvedFactoryCount === q.worldFactoryCount)
      && q.completeCoverage === (q.firstUnresolvedId === undefined)
      && (!powered || q.completeCoverage && q.worldDrillCount === q.resolvedDrillCount), "GLOBAL_RATE_COVERAGE_INCOMPLETE");
  };
  coverage(base);
  let wave = report.waveAtStart;
  requireFact(base.wave === wave, "BASELINE_MISMATCH");
  for (const b of points) {
    const q = logistics.parse(b.logistics);
    coverage(q);
    requireFact(q.buildingCount === base.buildingCount && q.worldFactoryCount === base.worldFactoryCount
      && q.worldDrillCount === base.worldDrillCount && b.coreHealth === q.coreHealth && q.coreHealth >= base.coreHealth
      && b.wave === q.wave && b.wave >= wave && b.wave <= report.wave, "WORLD_CHANGED");
    wave = b.wave;
    for (const key of ["orientationIssueCount", "missingInputCount", "blockedOutputCount", "mixedItemFlowCount",
      "drillNoOutputCount", "deadEndBeltCount", "powerStarvedCount"] as const) {
      requireFact(q.summary[key] <= (powered ? 0 : base.summary[key]), "LOGISTICS_FAULT");
    }
    for (const issue of q.issues) requireFact(known.has(canonical(issue)) && !selected.has(issue.x + "/" + issue.y),
      "LOGISTICS_FAULT");
  }
  if (report.available) requireFact(wave === report.wave, "WAVE_MISMATCH");
}

const measures = {
  theoreticalRateTimesTicks: amount.positive(), estimatedRateTimesDelta: amount.positive(),
  theoreticalRate: amount.positive(), efficiencyEstimatedRate: amount.positive(),
};
const productWindow = z.object({
  ...measures, item: product, producerCount: pos, inventoryNetDelta: nat, measuredOutput: nat,
  producerBufferDelta: int, conveyorDelta: int, junctionDelta: int, method: z.literal("closed_chain_conservation"),
}).strict();
const sourceWindow = z.object({
  ...measures, buildingId: nat, item: name, cycleTicks: amount.positive(), dominantItems: nat, amountPerCycle: pos,
  efficiencyTicks: amount.positive(),
}).strict();
const commonWindow = z.object({
  updates: pos.max(120000), simulationDeltaTicks: amount.positive(), maxFrameTicks: amount.positive(),
  items: z.array(productWindow), sourceRates: z.array(sourceWindow), power: powerWindow.optional(),
}).strict();
const frameWindow = commonWindow.extend({ startBoundary: nat, endBoundary: nat, durationExactTicks: name,
  checks: z.record(z.unknown()) });
const exactWindow = commonWindow.extend({ startGameTick: nat, endGameTick: nat });
type Window = z.infer<typeof commonWindow>;
type MeterWindow = z.infer<typeof frameWindow> | z.infer<typeof exactWindow>;
const shippedSource = sourceWindow.extend({
  sourceId: name, inletBuildingId: nat, terminalBuildingId: nat, bufferStart: nat, bufferEnd: nat, shipped: pos,
});
const transit = { shipped: pos, inTransitStart: nat, inTransitEnd: nat, delivered: pos };
const terminalDelivery = z.object({
  ...transit, terminalBuildingId: nat, terminalBlock: name, purpose: z.enum(["core", "factory", "generator"]),
  resourceId: item, sourceCount: pos, stockStart: nat, stockEnd: nat, consumed: nat,
  inlets: z.array(z.object({ ...transit, fromBuildingId: nat }).strict()).min(1).max(256),
}).strict();
const tracedFields = {
  items: z.array(z.union([productWindow, productWindow.extend({ exactTargetRate: IndustrialTargetRateSchema,
    minimumDeliveryItems: z.string().regex(/^[1-9][0-9]*$/) })])).max(4),
  sourceRates: z.array(shippedSource).max(256), terminalDeliveries: z.array(terminalDelivery).min(1).max(256),
};
const tracedFrameWindow = frameWindow.extend(tracedFields);
const tracedExactWindow = exactWindow.extend(tracedFields);
type TracedWindow = z.infer<typeof tracedFrameWindow> | z.infer<typeof tracedExactWindow>;

function checkReadings(r: Report, rows: z.infer<typeof reading>[], previous?: z.infer<typeof reading>[]) {
  sameMembers(rows.map(row => row.item), r.items, "PRODUCT_MISMATCH");
  for (const row of rows) {
    requireFact(row.core < r.coreCapacity, "CORE_FULL");
    const before = previous?.find(v => v.item === row.item);
    if (before) requireFact(row.core >= before.core && row.core - before.core === row.coreItemCount - before.coreItemCount,
      "INVENTORY_MISMATCH");
  }
}

// 施工账只认可 timeScale 为 1 的原版设施。按每台设备的原始周期分别向上取整。
function nativeInbound(p: Plan, resource: string, horizon: number) {
  let total = 0n;
  for (const s of p.sources) if ("item:" + s.item === resource) {
    const span = BigInt(horizon) * BigInt(Math.max(1, s.dominantItems)) * tickUnit;
    const cycle = units(s.cycleTicks);
    const pieces = ((span + cycle - 1n) / cycle) * BigInt(s.amountPerCycle);
    total += pieces > 2147483647n ? 2147483647n : pieces;
  }
  return total;
}

const backlog = (v: z.infer<typeof reading>) => BigInt(v.producerBuffer) + BigInt(v.conveyor) + BigInt(v.junction);

function verifyInventory(p: Plan, r: TracedReport, points: Boundary[]) {
  const first = points[0], start = r.start && startStamp.parse(r.start).items;
  const restart = first && "inventoryWindows" in first ? first.inventoryWindows : undefined;
  const products = p.targets.map(t => t.resourceId);
  sameMembers(r.inventoryWindows.map(row => row.resourceId), products, "INVENTORY_WINDOW_MISMATCH");
  if (restart) sameMembers(restart.map(row => row.resourceId), products, "INVENTORY_WINDOW_MISMATCH");
  for (const initial of r.inventoryWindows) {
    const resource = initial.resourceId;
    const find = (rows: z.infer<typeof reading>[]) => rows.find(v => "item:" + v.item === resource)!;
    const current = restart?.find(row => row.resourceId === resource);
    const records: z.infer<typeof inventoryRows> = current ? [initial, current] : [initial];
    for (const row of records) {
      const horizon = row === current ? 5400 : start ? 6624 : 6600;
      requireFact(row.poolId === r.poolId && row.requiredTicks === horizon
        && row.remaining === r.coreCapacity - row.inventory && row.inboundUpperBound < row.remaining
        && row.inboundUpperBound === row.plannedUpperBound + row.existingUpperBound
        && BigInt(row.nativeUpperBound) === nativeInbound(p, resource, horizon)
        && row.plannedUpperBound >= row.nativeUpperBound && row.existingUpperBound >= row.initialBuffer,
      "INVENTORY_WINDOW_MISMATCH");
      const anchor = row === current ? first.items : start;
      if (anchor) requireFact(row.inventory === find(anchor).core && BigInt(row.initialBuffer) === backlog(find(anchor)),
        "INVENTORY_MISMATCH");
      if ("coveredTicks" in row) {
        const elapsed = row === current ? tick(first.rawGameTick) - tick(r.startRawGameTick) : 0n;
        requireFact(r.outletPlanMatched && "coveredTicks" in initial && row.coveredTicks === initial.coveredTicks
          && row.plannedEvidence === initial.plannedEvidence && row.existingEvidence === initial.existingEvidence
          && BigInt(row.coveredTicks - horizon) * tickUnit >= elapsed
          && row.existingUpperBound - row.initialBuffer === initial.existingUpperBound - initial.initialBuffer
          && row.inboundUpperBound + row.inventory === initial.inboundUpperBound + initial.inventory,
        "INBOUND_BOUND_INCONSISTENT");
      } else requireFact(!r.outletPlanMatched && row.plannedUpperBound === row.nativeUpperBound
        && row.existingUpperBound === row.initialBuffer, "INBOUND_BOUND_INCONSISTENT");
    }
    // exact 迟到或重采时从新 B0 另核 5400 tick。原起点只作守恒下界，不把过期额度续给新窗。
    const active = current ?? initial;
    let total = BigInt(initial.inventory) + BigInt(initial.initialBuffer);
    for (const point of points) {
      const v = find(point.items), now = BigInt(v.core) + backlog(v);
      requireFact(v.core >= initial.inventory && now >= total
        && now <= BigInt(active.inventory) + BigInt(active.initialBuffer) + BigInt(active.plannedUpperBound),
      "INBOUND_BOUND_INCONSISTENT");
      total = now;
    }
  }
}

function verifyRates(window: Window, ex: Execution, duration: number) {
  const { plan: p, receipt } = ex;
  const sourceIds = new Map(p.sources.map(s => [receipt.items.find(i => i.facilityId === s.facilityId)!.buildingId!, s]));
  sameMembers(window.sourceRates.map(s => s.buildingId), [...sourceIds.keys()], "SOURCE_MISMATCH");
  for (const row of [...window.sourceRates, ...window.items]) {
    requireFact(row.theoreticalRateTimesTicks / duration === row.theoreticalRate
      && row.estimatedRateTimesDelta / duration === row.efficiencyEstimatedRate, "RATE_UNIT_MISMATCH");
  }
  for (const row of window.sourceRates) {
    const source = sourceIds.get(row.buildingId)!;
    requireFact(row.item === source.item && row.dominantItems === source.dominantItems
      && row.cycleTicks === source.cycleTicks && row.amountPerCycle === source.amountPerCycle, "SOURCE_MISMATCH");
    const nominal = 60 * (source.dominantItems || source.amountPerCycle) / source.cycleTicks;
    // 这里只校核 Java 逐帧浮点累加的单位与来源。交付、功率、效率门槛及时间证明全部独立精确比较。
    const errorBound = 4 * (window.updates + 2) * Number.EPSILON;
    const ideal = nominal * duration, estimated = nominal * row.efficiencyTicks;
    requireFact(Number.isFinite(ideal) && Number.isFinite(estimated)
      && Math.abs(row.theoreticalRateTimesTicks - ideal) <= ideal * errorBound
      && row.efficiencyTicks <= window.simulationDeltaTicks * (1 + errorBound)
      && row.estimatedRateTimesDelta <= estimated * (1 + errorBound)
      && (source.dominantItems > 0 || Math.abs(row.estimatedRateTimesDelta - estimated) <= estimated * errorBound),
    "SOURCE_RATE_MISMATCH");
  }
  for (const row of window.items) {
    const sources = window.sourceRates.filter(s => s.item === row.item);
    requireFact(sources.length === row.producerCount
      && row.theoreticalRateTimesTicks === sources.reduce((v, s) => v + s.theoreticalRateTimesTicks, 0)
      && row.estimatedRateTimesDelta === sources.reduce((v, s) => v + s.estimatedRateTimesDelta, 0), "RATE_TOTAL_MISMATCH");
  }
}

type Shipment = z.infer<typeof shippedSource>;
type Delivery = z.infer<typeof terminalDelivery>;
const produced = (s: Shipment) => BigInt(s.shipped) + BigInt(s.bufferEnd) - BigInt(s.bufferStart);
const deliveryKey = (d: Delivery) => portKey(d.terminalBuildingId, d.resourceId);

function verifyInlets(d: Delivery, previous: Delivery | undefined, sources: Shipment[]) {
  sameMembers(d.inlets.map(i => i.fromBuildingId), [...new Set(sources.map(s => s.inletBuildingId))], "INLET_MISMATCH");
  for (const inlet of d.inlets) {
    const before = previous?.inlets.find(i => i.fromBuildingId === inlet.fromBuildingId);
    const sent = sources.filter(s => s.inletBuildingId === inlet.fromBuildingId)
      .reduce((n, s) => n + BigInt(s.shipped), 0n);
    requireFact((!previous || before?.inTransitEnd === inlet.inTransitStart) && BigInt(inlet.shipped) === sent
      && sent + BigInt(inlet.inTransitStart) === BigInt(inlet.delivered) + BigInt(inlet.inTransitEnd), "INLET_MISMATCH");
  }
  for (const key of ["shipped", "inTransitStart", "inTransitEnd", "delivered"] as const) {
    requireFact(d.inlets.reduce((n, i) => n + BigInt(i[key]), 0n) === BigInt(d[key]), "INLET_MISMATCH");
  }
}

function verifyCoreDelivery(d: Delivery, sources: Shipment[], a: Boundary, b: Boundary, w: TracedWindow) {
  const find = (v: Boundary) => v.items.find(row => "item:" + row.item === d.resourceId)!;
  const first = find(a), last = find(b), product = w.items.find(row => row.item === first.item)!;
  requireFact(d.purpose === "core" && d.consumed === 0 && d.stockStart === first.core && d.stockEnd === last.core
    && d.delivered === product.inventoryNetDelta && d.sourceCount === product.producerCount
    && BigInt(d.inTransitStart) === BigInt(first.conveyor) + BigInt(first.junction)
    && BigInt(d.inTransitEnd) === BigInt(last.conveyor) + BigInt(last.junction)
    && BigInt(first.producerBuffer) === sources.reduce((n, s) => n + BigInt(s.bufferStart), 0n)
    && BigInt(last.producerBuffer) === sources.reduce((n, s) => n + BigInt(s.bufferEnd), 0n)
    && BigInt(product.measuredOutput) === sources.reduce((n, s) => n + produced(s), 0n), "CORE_RECEIPT_MISMATCH");
}

function verifyShipments(p: Plan, r: TracedReport, routes: Map<number, Route>, points: Boundary[], windows: TracedWindow[]) {
  const ports = new Map([...routes.values()].map(t => [portKey(t.terminal.id, t.resourceId), t.terminal]));
  const targets = new Map(p.targets.map(t => [t.resourceId.slice(5), t.exactTargetRate]));
  for (const [index, w] of windows.entries()) {
    const a = points[index], b = points[index + 1], previous = windows[index - 1];
    for (const row of w.items) {
      // 原生 outletPlan 可只声明出料和库存。若附带定额，两字段须成对并贯穿全程。
      const last = previous?.items.find(v => v.item === row.item);
      const rate = targets.get(row.item)!;
      requireFact(!last || ("exactTargetRate" in last) === ("exactTargetRate" in row), "TARGET_MISMATCH");
      if ("exactTargetRate" in row) requireFact(r.outletPlanMatched && isDeepStrictEqual(rate, row.exactTargetRate)
        && row.minimumDeliveryItems === minimumItems(rate, segmentDuration(a, b)), "TARGET_MISMATCH");
    }
    for (const s of w.sourceRates) {
      const route = routes.get(s.buildingId)!;
      const before = previous?.sourceRates.find(row => row.buildingId === s.buildingId);
      const made = produced(s), batch = BigInt(s.amountPerCycle);
      requireFact(s.sourceId === route.sourceId && s.inletBuildingId === route.inlet
        && s.terminalBuildingId === route.terminal.id && (!previous || before?.bufferEnd === s.bufferStart)
        && made > 0n && made % batch === 0n && made <= BigInt(w.updates) * batch, "SOURCE_SHIPMENT_MISMATCH");
    }
    sameMembers(w.terminalDeliveries.map(deliveryKey), [...ports.keys()], "TERMINAL_MISMATCH");
    for (const d of w.terminalDeliveries) {
      const terminal = ports.get(deliveryKey(d))!, before = previous?.terminalDeliveries.find(v => deliveryKey(v) === deliveryKey(d));
      const sources = w.sourceRates.filter(s => s.terminalBuildingId === terminal.id && "item:" + s.item === d.resourceId);
      requireFact(d.terminalBlock === terminal.block && d.sourceCount === sources.length
        && (!previous || before?.stockEnd === d.stockStart && before.inTransitEnd === d.inTransitStart)
        && BigInt(d.stockEnd) + BigInt(d.consumed) === BigInt(d.stockStart) + BigInt(d.delivered), "TERMINAL_MISMATCH");
      verifyInlets(d, before, sources);
      if (terminal.id === p.core.id) verifyCoreDelivery(d, sources, a, b, w);
      else if (terminal.block === "combustion-generator") {
        requireFact(d.purpose === "generator" && d.consumed <= w.updates, "FUEL_MISMATCH");
      } else {
        const factory = w.sourceRates.find(s => s.buildingId === terminal.id)!;
        const cycles = produced(factory) / BigInt(factory.amountPerCycle);
        requireFact(d.purpose === "factory" && BigInt(d.consumed) === cycles * BigInt(inputs.get(terminal.block)![d.resourceId]),
          "CONSUMPTION_MISMATCH");
      }
    }
  }
}

function deliveries(ex: Execution, r: Report, points: Boundary[], index: number, window: MeterWindow) {
  const a = points[index], b = points[index + 1];
  const span = segmentDuration(a, b);
  const duration = "segment" in b ? Number(b.segment.durationExactTicks) : 1800;
  const delta = window.simulationDeltaTicks;
  requireFact(BigInt(window.updates) === BigInt(b.updateId) - BigInt(a.updateId), "UPDATE_COUNT_MISMATCH");
  let minimum: number | undefined;
  if ("startBoundary" in window) {
    requireFact("segment" in b && window.startBoundary === index && window.endBoundary === index + 1
      && window.durationExactTicks === b.segment.durationExactTicks && window.maxFrameTicks === b.segment.maxFrameTicks
      && window.updates === b.segment.checkedUpdates && delta === b.segment.simulationDeltaTicks, "WINDOW_REF_MISMATCH");
    minimum = checkContinuity(r, window.checks, window.updates);
  } else {
    requireFact(window.startGameTick === a.rawGameTick && window.endGameTick === b.rawGameTick
      && window.maxFrameTicks <= 1800 && window.maxFrameTicks * window.updates >= 1800, "WINDOW_REF_MISMATCH");
  }
  if (ex.receipt.power) verifyPowerWindow(ex.receipt.power, window.power, duration, delta, b, minimum);
  else requireFact(!window.power, "UNEXPECTED_POWER");
  sameMembers(window.items.map(row => row.item), r.items, "PRODUCT_MISMATCH");
  verifyRates(window, ex, duration);
  return ex.plan.targets.map(target => {
    const id = product.parse(target.resourceId.slice(5));
    const row = window.items.find(v => v.item === id)!;
    const from = a.items.find(v => v.item === id)!, to = b.items.find(v => v.item === id)!;
    const net = BigInt(to.core) - BigInt(from.core);
    let gross = net;
    for (const key of ["producerBuffer", "conveyor", "junction"] as const) {
      const change = BigInt(to[key]) - BigInt(from[key]);
      requireFact(BigInt(row[(key + "Delta") as "producerBufferDelta" | "conveyorDelta" | "junctionDelta"]) === change,
        "BUFFER_MISMATCH");
      gross += change;
    }
    requireFact(net === BigInt(row.inventoryNetDelta) && gross === BigInt(row.measuredOutput), "MASS_BALANCE_MISMATCH");
    const minCoreNetItems = minimumItems(target.exactTargetRate, span);
    const estimated = units(row.estimatedRateTimesDelta);
    const operatingMet = id === "graphite" ? estimated * 5n >= span * 3n
      : id !== "silicon" || estimated * 10n >= units(row.theoreticalRateTimesTicks) * 9n;
    const deliveryMet = net >= BigInt(minCoreNetItems);
    return { window: index, targetId: target.id, resourceId: target.resourceId, exactTargetRate: target.exactTargetRate,
      durationExactTicks: "segment" in b ? b.segment.durationExactTicks : "1800",
      minCoreNetItems, coreNetItems: row.inventoryNetDelta, grossItems: row.measuredOutput,
      method: "closed_chain_balance", countUnit: "items", theoreticalRate: row.theoreticalRate,
      efficiencyEstimatedRate: row.efficiencyEstimatedRate, rateUnit: "item/s", operatingMet, deliveryMet,
      passed: operatingMet && deliveryMet };
  });
}

import { createHash } from "node:crypto";
import { calculateDryMiningRate } from "@mindustrymcp/planning-core";
import { z } from "zod";
import { IndustrialTargetRateSchema, miningDataSchema, WholeClusterRequestSchema } from "./industrialContracts.js";
import { selectMiningCluster, type MiningClusterView } from "./miningObjectives.js";
import { footprintCells, industrialFootprint } from "./spatialCandidates.js";

const epsilon = 1e-9;
const text = z.string().min(1).refine(s => s.trim() === s);
const material = z.string().regex(/^item:[^\s:]+$/);
const count = z.number().int().safe().nonnegative();
const rate = z.number().finite().nonnegative();
const profile = z.enum(["target", "throughput", "economy", "utilization"]);
type Profile = z.infer<typeof profile>;
const distinct = (ids: string[]) => new Set(ids).size === ids.length;
const optionsSchema = miningDataSchema(z.object({
  profile: profile.optional(),
  profiles: z.array(profile).min(1).refine(distinct).optional(),
  target: IndustrialTargetRateSchema.refine(t => t.numerator >= t.denominator).optional(),
  rho: rate.positive().max(1).optional(),
}).strict());
type Options = z.infer<typeof optionsSchema>;

export function resolveMiningProfiles(input: Options = {}) {
  const { profile, profiles, target, rho } = optionsSchema.parse(input);
  if (profile && profiles) throw new RangeError("AMBIGUOUS_PROFILES");
  const selected: Profile[] = profiles ?? [profile ?? (target ? "target" : "utilization")];
  if (selected.includes("target") !== !!target) throw new RangeError("INVALID_PROFILE_TARGET_COMBINATION");
  if (rho !== undefined && !selected.includes("economy")) throw new RangeError("INVALID_PROFILE_RHO_COMBINATION");
  return { profiles: selected.sort(), target: target ?? null, rho: selected.includes("economy") ? rho ?? .85 : null };
}

const refs = z.record(z.union([material, z.literal("area")]), rate.positive());
const contextSchema = z.object({
  request: WholeClusterRequestSchema,
  additionalSeeds: z.array(z.object({ x: count, y: count }).strict()).max(4),
  // 上游从可新建设施清单导出，含未使用维度，排除已证恒零项。
  materials: z.array(material).refine(distinct),
  references: refs.optional(),
  scenarioReferences: z.object({ version: text, values: refs }).strict().optional(),
  scenarioDigest: text,
  search: z.object({ budget: count, truncated: z.boolean(), timedOut: z.boolean(), evidenceRef: text }).strict(),
}).strict();
type Context = z.infer<typeof contextSchema>;

// 仅接收同帧完整布局。实体、物理端口、布局键及分配量由联合评价器核实。
// area 为该实体独占的新增格数，复用不收费。预留、预检和计量不进入此投影。
const candidateSchema = z.object({
  id: text, layoutKey: text, evaluationId: text, sources: z.array(text).min(1),
  hard: z.enum(["valid", "invalid", "unknown"]), reasons: z.array(text),
  drills: z.array(z.object({ id: text, delivered: rate.nullable() }).strict()),
  edges: z.array(z.object({ id: text, from: text, to: text }).strict()),
  entities: z.array(z.object({
    id: text, reused: z.boolean(), materials: z.record(material, count).nullable(), area: count.nullable(),
  }).strict()),
}).strict();
export type MiningProfileCandidate = z.infer<typeof candidateSchema>;
type Point = { x: number; y: number };
const key = (p: Point) => `${p.x},${p.y}`;
const byPoint = (a: Point, b: Point) => a.x - b.x || a.y - b.y;
const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const unique = (ids: string[]) => [...new Set(ids)].sort();

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}
function digest(domain: string, value: unknown) {
  return createHash("sha256").update(canonical([domain, 1, value])).digest("hex");
}

function dimensions(ctx: Context, target: boolean) {
  const limits = new Map(ctx.request.materialBudgets.map(b => [b.materialId, b.limit]));
  limits.set("area", ctx.request.maxAdditionalFootprintTiles);
  const ids = target ? unique([...limits].filter(([, l]) => l.kind === "bounded").map(([id]) => id)
    .concat(ctx.materials, "area")) : [...ctx.materials, "area"];
  const linear = target || ids.every(id => limits.get(id)?.kind === "bounded");
  const dimensions = ids.map(id => {
    const limit = limits.get(id);
    const cap = limit?.kind === "bounded" ? limit.value : null;
    if (cap === 0) return { id, ref: 0, source: "constant_zero" };
    if (!linear && ctx.references?.[id]) return { id, ref: ctx.references[id], source: "task" };
    if (!linear && ctx.scenarioReferences?.values[id]) {
      return { id, ref: ctx.scenarioReferences.values[id], source: ctx.scenarioReferences.version };
    }
    return { id, ref: cap, source: cap === null ? "missing" : "budget" };
  });
  return { mode: target ? "meet_target_balanced_v2" : linear ? "linear_budget_v1" : "bounded_ref_v1",
    dimensions, missing: dimensions.filter(d => d.ref === null).map(d => d.id) };
}

function prepare(ctx: Context, view: MiningClusterView) {
  const { request } = ctx;
  if (canonical(request.snapshotRef) !== canonical(view.snapshotRef)) throw new RangeError("SNAPSHOT_MISMATCH");
  const clusters = [request.seedTile, ...ctx.additionalSeeds].map(seedTile =>
    selectMiningCluster({ ...request, seedTile }, view).oreTiles.sort(byPoint)).sort((a, b) => byPoint(a[0], b[0]));
  const owner = new Map<string, number>();
  clusters.forEach((cluster, i) => {
    for (const p of cluster) {
      if (owner.has(key(p))) throw new RangeError("DUPLICATE_CLUSTER");
      owner.set(key(p), i);
    }
  });
  const tiles = new Map(view.tiles.map(t => [key(t), t]));
  const sites = new Map(view.drillSites.map(d => [d.drillId, d]));
  return { clusters, owner, tiles, sites, view };
}

function reachable(edges: MiningProfileCandidate["edges"], core: string) {
  const incoming = new Map<string, string[]>();
  for (const { from, to } of edges) {
    const list = incoming.get(to) ?? [];
    list.push(from);
    incoming.set(to, list);
  }
  const seen = new Set([core]);
  for (const id of seen) for (const source of incoming.get(id) ?? []) seen.add(source);
  return seen;
}

type Prepared = ReturnType<typeof prepare>;
function evaluate(ctx: Context, frame: Prepared, candidate: MiningProfileCandidate) {
  const { owner, sites, clusters, tiles, view } = frame;
  const { request } = ctx;
  const reasons = [...candidate.reasons];
  let hard = candidate.hard;
  function reject(reason: string, unknown = false) {
    reasons.push(reason);
    if (!unknown) hard = "invalid";
    else if (hard === "valid") hard = "unknown";
  }
  function dedup<T extends { id: string }>(rows: T[]) {
    const found = new Map<string, T>();
    for (const row of rows) {
      const existing = found.get(row.id);
      if (existing && canonical(existing) !== canonical(row)) {
        reject("CONFLICTING_PHYSICAL_ID");
        // 冲突案只供诊断，按固定次序展示，不能随遍历顺序改变池摘要。
        if (canonical(existing) < canonical(row)) continue;
      }
      found.set(row.id, row);
    }
    return [...found.values()].sort((a, b) => byId(a.id, b.id));
  }
  const drills = dedup(candidate.drills), edges = dedup(candidate.edges), entities = dedup(candidate.entities);
  const ids = new Set(entities.map(e => e.id));
  const added = new Set(entities.filter(e => !e.reused).map(e => e.id));
  const assigned = new Set(drills.map(d => d.id));
  if (entities.some(e => !e.reused && sites.has(e.id) && !assigned.has(e.id))) reject("UNASSIGNED_DRILL");
  const core = request.coreFacilityId;
  const connected = reachable(edges, core);
  if (ids.has(core) || edges.some(e => !ids.has(e.from) || (e.to !== core && !ids.has(e.to)))) reject("INVALID_EDGE");
  const costs: Record<string, number> = {};
  let area = 0, costsKnown = true, areaKnown = true;
  for (const e of entities) {
    if (e.reused) continue;
    if (e.area === null) areaKnown = false;
    else area += e.area;
    if (e.materials === null) costsKnown = false;
    for (const [id, amount] of Object.entries(e.materials ?? {})) {
      if (amount && !ctx.materials.includes(id)) reject("UNDECLARED_MATERIAL");
      costs[id] = (costs[id] ?? 0) + amount;
      if (!Number.isSafeInteger(costs[id])) reject("COST_OVERFLOW");
    }
  }
  if (!Number.isSafeInteger(area)) reject("AREA_OVERFLOW");
  const areaLimit = request.maxAdditionalFootprintTiles;
  if (areaLimit.kind === "bounded" && area > areaLimit.value) reject("AREA_LIMIT");
  // hard 来自联合评价器。已证硬资格不因评分明细缺失降级，未证上限须由上游标 unknown。
  if (!areaKnown) reasons.push("AREA_UNKNOWN");
  for (const { materialId, limit } of request.materialBudgets) {
    if (limit.kind === "bounded" && (costs[materialId] ?? 0) > limit.value) reject("MATERIAL_LIMIT");
  }
  if (!costsKnown) reasons.push("COST_UNKNOWN");

  const slices = clusters.map(c => ({ anchor: c[0], M: c.length, n: 0, q: 0, f: 0 as number | null }));
  const occupied = new Set<string>();
  let n = 0, effective = 0, output = 0, input = 0, attributed = true, allocated = true;
  const allocations = [];
  for (const { id, delivered } of drills) {
    const site = sites.get(id);
    if (!added.has(id) || !connected.has(id)) reject("NO_NEW_SOURCE_PATH");
    if (!site || !site.native) {
      reject("NATIVE_ORE_UNKNOWN", true);
      attributed = false;
      continue;
    }
    const { native } = site;
    const bounds = industrialFootprint(site, site.size);
    const b = view.bounds;
    if (Math.max(0, bounds.minX - 1) < b.x || Math.max(0, bounds.minY - 1) < b.y
      || Math.min(view.worldWidth - 1, bounds.maxX + 1) >= b.x + b.width
      || Math.min(view.worldHeight - 1, bounds.maxY + 1) >= b.y + b.height) {
      reject("SCAN_TRUNCATED", true);
      attributed = false;
      continue;
    }
    const footprint = footprintCells(bounds);
    const ore = footprint.filter(p => "item:" + tiles.get(key(p))?.oreName === request.resourceId);
    const reported = new Set(native.effectiveOreTiles.map(key));
    if (!request.allowedDrillBlockIds.includes(site.drillBlockId) || native.resourceId !== request.resourceId
      || !ore.length || ore.length !== native.effectiveOreCount || reported.size !== native.effectiveOreTiles.length
      || reported.size !== ore.length || footprint.some(p => !tiles.has(key(p)) || occupied.has(key(p)))
      || ore.some(p => !owner.has(key(p)) || !reported.has(key(p)) || tiles.get(key(p))!.oreHardness !== native.hardness)) {
      reject("INVALID_ORE_ATTRIBUTION");
      attributed = false;
      continue;
    }
    footprint.forEach(p => occupied.add(key(p)));
    const q = calculateDryMiningRate(ore.length, native.nativeMultiplier, native.baseTicks,
      native.hardnessTicksPerHardness, native.hardness);
    if (q === null || q <= 0 || (delivered !== null && delivered > q)) {
      reject("INVALID_SUPPLY");
      attributed = false;
      continue;
    }
    n += ore.length;
    output += q;
    if (delivered === null) allocated = false;
    else {
      input += delivered;
      effective += ore.length * (delivered / q);
    }
    const counts = slices.map(() => 0);
    for (const p of ore) counts[owner.get(key(p))!]++;
    const shares = [];
    for (const [index, count] of counts.entries()) {
      if (!count) continue;
      const s = slices[index], ratio = count / ore.length;
      const f = delivered === null ? null : delivered * ratio;
      s.n += count;
      s.q += q * ratio;
      s.f = f === null || s.f === null ? null : s.f + f;
      shares.push({ index, n: count, q: q * ratio, f });
    }
    allocations.push({ id, q, f: delivered, n: ore.length, shares, effectiveOreTiles: ore.sort(byPoint),
      drillBlockId: site.drillBlockId, evidenceRef: native.evidenceRef });
  }
  if (!Number.isFinite(output) || !Number.isFinite(input)) throw new RangeError("RATE_OVERFLOW");
  if (attributed && slices.some(s => s.f === 0)) reject("MISSING_POSITIVE_SLICE");
  if (!allocated) reasons.push("ALLOCATION_UNKNOWN");
  const M = owner.size;
  return { id: candidate.id, layoutKey: candidate.layoutKey, evaluationId: candidate.evaluationId,
    sources: unique(candidate.sources),
    origins: [{ id: candidate.id, evaluationId: candidate.evaluationId, sources: unique(candidate.sources) }],
    hard, reasons: unique(reasons), M, H: attributed ? n / M : null,
    Dcoverage: attributed && allocated ? Math.min(n, effective) / M : null,
    Qin: attributed && allocated ? input : null, demandRate: attributed ? output : null,
    slices: attributed ? slices : null, allocations, edges, entities,
    costs: costsKnown ? costs : null, area: areaKnown ? area : null };
}

type Physical = ReturnType<typeof evaluate>;
type Scale = ReturnType<typeof dimensions>;
function normalize(p: Physical, scale: Scale) {
  const ratios = [];
  let a: number | null = null;
  for (const { id, ref } of scale.dimensions) {
    const value = id === "area" ? p.area : p.costs === null ? null : p.costs[id] ?? 0;
    const ratio = ref === null || value === null ? null : ref === 0 ? 0
      : scale.mode === "bounded_ref_v1" ? value / (value + ref) : value / ref;
    if (id === "area") a = ratio;
    else if (ref !== 0 && ratio !== null) ratios.push(ratio);
  }
  const c = !p.costs || scale.missing.some(id => id !== "area") ? null : !ratios.length ? 0
    : .7 * Math.max(...ratios) + .3 * (ratios.reduce((sum, r) => sum + r, 0) / ratios.length);
  return { c, a };
}

function gapAt(q: number, threshold: number | null) {
  return threshold === null || q + epsilon >= threshold ? 0 : threshold - q;
}

// 仅做算术。榜单资格、尺度及精度过滤在调用前统一判定。
export function miningScoreParts(profile: Profile, threshold: number | null, q: number,
  D: number | null, c: number | null, a: number | null) {
  const gap = gapAt(q, threshold);
  if (!gap && (c === null || a === null || (profile === "utilization" && D === null))) {
    throw new RangeError("MISSING_FACT");
  }
  const penalty = gap > 0 ? 2 + gap / threshold! : 0;
  const coverage = profile === "utilization" ? .85 * (1 - D!) ** 2 : 0;
  const material = gap ? 0 : (profile === "economy" ? .8 : profile === "utilization" ? .1 : .6) * c! ** 2;
  const area = gap ? 0 : (profile === "economy" ? .1 : profile === "utilization" ? .05 : .3) * a! ** 2;
  return { penalty, coverage, material, area, score: penalty + coverage + material + area };
}

function board(profileId: Profile, options: ReturnType<typeof resolveMiningProfiles>, pool: Physical[],
  scale: Scale, qStar: number | null, partial: boolean, poolDigest: string) {
  const target = profileId === "target" ? options.target : null;
  const rho = profileId === "economy" ? options.rho : null;
  const threshold = target ? target.numerator / target.denominator : profileId === "utilization" || qStar === null
    ? null : (rho ?? 1) * qStar;
  const rows = pool.map(p => {
    const { c, a } = normalize(p, scale);
    const q = p.Qin;
    const gap = q !== null && threshold !== null ? gapAt(q, threshold) : null;
    const reason = p.hard !== "valid" ? p.hard : q === null ? "UNKNOWN_OUTPUT"
      : !target && q <= epsilon ? "NO_EFFECTIVE_OUTPUT_AT_PRECISION"
      : scale.missing.length ? "MISSING_SCALE"
      : !gap && (c === null || a === null || (profileId === "utilization" && p.Dcoverage === null))
        ? "MISSING_FACT" : null;
    const parts = reason ? null : miningScoreParts(profileId, threshold, q!, p.Dcoverage, c, a);
    return { id: p.id, evaluationId: p.evaluationId, c, a, Qin: q, H: p.H, Dcoverage: p.Dcoverage,
      gap, reason, parts, score: parts?.score ?? null };
  });
  type Row = typeof rows[number];
  const order = profileId === "utilization" ? ["score", "-Dcoverage", "-Qin", "c", "a", "-H"]
    : profileId === "economy" ? ["score", "c", "-Qin", "a"] : ["score", "c", "a", "-Qin"];
  // 同一前缀有缺项时整组并列。两两跳过缺项会破坏排序传递性。
  function groups(items: Row[], depth = 0): string[][] {
    if (!items.length) return [];
    if (items.length === 1 || depth === order.length) return items.map(r => [r.id]);
    const field = order[depth];
    const get = (r: Row) => r[field.replace(/^-/, "") as keyof Row] as number | null;
    if (items.some(r => get(r) === null)) return [items.map(r => r.id)];
    const buckets = new Map<number, Row[]>();
    for (const r of items) {
      const value = get(r)!;
      const bucket = buckets.get(value) ?? [];
      bucket.push(r);
      buckets.set(value, bucket);
    }
    return [...buckets].sort(([a], [b]) => field.startsWith("-") ? b - a : a - b)
      .flatMap(([, bucket]) => groups(bucket, depth + 1));
  }
  const ranking = groups(rows.filter(r => r.score !== null));
  const first = ranking[0] ?? [];
  const best = rows.find(r => r.id === first[0]);
  const recommendation = first.length === 1 && !best?.gap ? first[0] : null;
  const ties = ranking.filter(g => g.length > 1);
  const result = { profileId, profileVersion: "1", target, rho, threshold, scale, rows, ranking,
    tieReason: ties.length ? "MISSING_TIE_BREAK_FACT" : null,
    tieBreak: [...order, "id"], ties, recommendation, comparisonPoolDigest: poolDigest,
    status: !ranking.length ? "unscored" : recommendation ? "recommended" : "no_recommendation",
    partial: partial || !!scale.missing.length || !!ties.length || rows.some(r => r.reason === "MISSING_FACT") };
  return { ...result, rankingDigest: digest("mining_ranking", result) };
}

/** 纯预测。scenarioDigest 由上游绑定完整场景和策略预算；返回值无施工权限。 */
export function rankMiningProfiles(context: Context & { view: MiningClusterView },
  candidates: readonly MiningProfileCandidate[], input: Options = {}) {
  const options = resolveMiningProfiles(input);
  const { view, ...settings } = miningDataSchema(z.custom<typeof context>()).parse(context);
  const ctx = contextSchema.parse(settings);
  ctx.materials.sort();
  ctx.request.materialBudgets.sort((a, b) => byId(a.materialId, b.materialId));
  const targetScale = dimensions(ctx, true);
  const sharedScale = dimensions(ctx, false);
  const frame = prepare(ctx, view);
  const seen = new Map<string, Physical>();
  const ids = new Map<string, string>();
  const parsed = miningDataSchema(z.array(candidateSchema)).parse(candidates);
  for (const candidate of parsed.sort((a, b) => byId(a.id, b.id) || byId(a.evaluationId, b.evaluationId))) {
    const p = evaluate(ctx, frame, candidate);
    if (ids.has(p.id) && ids.get(p.id) !== p.layoutKey) throw new RangeError("CONFLICTING_CANDIDATE_ID");
    ids.set(p.id, p.layoutKey);
    const previous = seen.get(p.layoutKey);
    if (previous) {
      const facts = ({ id, evaluationId, sources, origins, ...rest }: Physical) => canonical(rest);
      if (facts(p) !== facts(previous)) throw new RangeError("CONFLICTING_LAYOUT");
      previous.sources = unique([...previous.sources, ...p.sources]);
      const origin = previous.origins.at(-1)!;
      if (origin.id === p.id && origin.evaluationId === p.evaluationId) {
        origin.sources = unique([...origin.sources, ...p.sources]);
      } else previous.origins.push(...p.origins);
    } else seen.set(p.layoutKey, p);
  }
  const pool = [...seen.values()].sort((a, b) => byId(a.id, b.id));
  const known = pool.filter(p => p.hard === "valid" && p.Qin !== null);
  const unknownCount = pool.filter(p => p.hard !== "invalid" && p.Qin === null).length;
  const uncertain = unknownCount > 0 || pool.some(p => p.hard === "unknown");
  const truncated = ctx.search.truncated || ctx.search.timedOut;
  const partial = truncated || uncertain || pool.some(p => p.hard === "valid" && (!p.costs || p.area === null));
  const qStar = known.reduce<number | null>((max, p) => Math.max(max ?? 0, p.Qin!), null);
  const qStarSources = known.filter(p => p.Qin === qStar).map(p => p.id);
  const state = !pool.length ? "empty" : qStar === null ? uncertain ? "unknown_only" : truncated ? "incomplete" : "infeasible"
    : qStar > epsilon ? "positive" : uncertain || truncated ? "zero_partial" : "zero";
  const evaluationVersion = "multi_cluster_v1";
  const { seedTile, ...request } = ctx.request;
  const evidence = { evaluationVersion, request, materials: ctx.materials, scenarioDigest: ctx.scenarioDigest,
    search: ctx.search, clusters: frame.clusters, qStar, qStarSources, unknownCount, partial, state };
  // 比较仅使用上游已证明等价的逻辑键，保留原快照供本局复核。
  const { snapshotRef, requestId, ...logicalRequest } = request;
  const comparisonPoolDigest = digest("mining_pool", { ...evidence, request: logicalRequest,
    pool: [...pool].sort((a, b) => byId(a.layoutKey, b.layoutKey)) });
  const boards = options.profiles.map(id => board(id, options, pool, id === "target" ? targetScale : sharedScale,
    qStar, partial, comparisonPoolDigest));
  return { ...evidence, freezeId: view.freezeId, comparisonPoolDigest, pool, boards };
}

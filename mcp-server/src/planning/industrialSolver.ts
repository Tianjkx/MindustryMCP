import type { IndustrialPlacementRequest } from "./bridgePlanningClient.js";
import type { IndustrialSourceDemand } from "./industrialDemand.js";
import {
  adjacentTiles, compareIndustrialCandidates, evaluateIndustrialPlan, industrialMap, tileKey,
  type IndustrialCandidate, type IndustrialIssue, type IndustrialPlan, type IndustrialPlanningContext, type IndustrialReturn,
} from "./industrialEvaluator.js";
import {
  checkIndustrialRouteSet, planIndustrialRoutes,
  type IndustrialRouteCandidate, type IndustrialRouteFragment, type IndustrialRouteRequest,
} from "./industrialRoutes.js";
import { BudgetMeter, findPortRoute, type LogisticsSearchBudget } from "./logisticsCandidates.js";
import type { MiningPoint } from "./miningEvaluator.js";
import { footprintCells, inboundRotation, industrialDrillPosition, industrialFootprint } from "./spatialCandidates.js";
import { BEAM_WIDTH, STRATEGY_REGISTRATION_ORDER, type IndustrialStrategy, type SchedulingMode } from "./solver.js";

type Context = IndustrialPlanningContext;
type Point = MiningPoint;
type Placement = IndustrialPlacementRequest["placements"][number];
type Route = IndustrialRouteCandidate;
type Branch = { routes: Route[]; fragments: IndustrialRouteFragment[]; returns: IndustrialReturn[] };
type Job = { row: IndustrialSourceDemand; index: number; facilityId: string };
type Search = ReturnType<typeof searchState>;

export interface IndustrialSolverOptions {
  mode?: SchedulingMode;
  /** 原料搜索的整组额度。每次调用从剩余额度中切分，不因换厂址而重置。 */
  budget?: number;
  /** 各阶段分别限制保留的组合、每个接收实体试排的位置数和最终整厂复核次数。 */
  beamWidth?: number;
  siteLimit?: number;
  maxEvaluations?: number;
}

export interface IndustrialSolveResult {
  scope: "industrial_planning_only";
  readOnly: true;
  queuedCount: 0;
  snapshotRef: Context["snapshot"]["snapshotRef"];
  replayDigest: string;
  demand: Context["demand"];
  status: "FEASIBLE" | "NO_COMPLETE_CANDIDATE" | "BUDGET_EXHAUSTED" | "UNKNOWN";
  meetsDemand: boolean;
  bestCandidate: IndustrialCandidate | null;
  alternatives: IndustrialCandidate[];
  partialCandidates: IndustrialCandidate[];
  issues: IndustrialIssue[];
  truncatedBy: string[];
  mode: SchedulingMode;
  strategyStats: Array<{
    strategy: typeof STRATEGY_REGISTRATION_ORDER[number]; allocatedBudget: number; usage: LogisticsSearchBudget;
    validCount: number; unknownCount: number; status: string; reasonCodes: string[];
  }>;
  budget: number;
  usedBudget: number;
  search: Required<Pick<IndustrialSolverOptions, "beamWidth" | "siteLimit" | "maxEvaluations">> & {
    calls: Array<{
      demandId: string; status: string; budget: number;
      receiver?: Placement; reserved: string[]; alternatives: string[]; reasons: string[];
    }>;
    returnUsage: LogisticsSearchBudget;
    evaluations: Array<{ status: string; candidateId: string | null; reasons: string[] }>;
  };
}

const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const xy = ({ x, y }: Point) => ({ x, y });
const at = (p: Point, offset: Point) => ({ x: p.x + offset.x, y: p.y + offset.y });
const emptyUsage = (): LogisticsSearchBudget => ({
  graphNodeExpansions: 0, beamStatesExpanded: 0, routeQueries: 0, candidateChecks: 0,
  preflightCalls: 0, candidateCount: 0, memoryBytes: 0, wallTimeMs: 0,
});

function searchState(ctx: Context, options: IndustrialSolverOptions) {
  const { snapshot: s, demand } = ctx;
  const { mode = "fair_benchmark", beamWidth = 4, siteLimit = BEAM_WIDTH, maxEvaluations = 32 } = options;
  const units = Math.max(100, Math.ceil(s.tiles.length / 64) * 5);
  const direct = demand.sourceDemands.length === 1 && demand.sourceDemands[0].consumerId === s.core.facilityId;
  const { budget = direct ? 300 : units * 256 } = options;
  if (!Number.isSafeInteger(budget * 256_000) || !Number.isInteger(budget) || budget < 0
    || ![beamWidth, siteLimit, maxEvaluations].every((v) => Number.isSafeInteger(v) && v > 0)
    || !["fair_benchmark", "dynamic_best_of"].includes(mode)) throw new RangeError("非法工业试排额度或调度模式");
  // 空片段同样经过现有的需求、快照、额定速度与旧线保留证据校验。
  checkIndustrialRouteSet(ctx, []);
  const w = industrialMap(s);
  const truncated = new Set<string>();
  const issues = new Map<string, IndustrialIssue>();
  const report = (issue: IndustrialIssue) => {
    const key = issue.code + "/" + issue.subject;
    if (!issues.has(key)) issues.set(key, issue);
  };
  const stats = STRATEGY_REGISTRATION_ORDER.map((strategy) => ({
    strategy, allocatedBudget: 0, usage: emptyUsage(), validCount: 0, unknownCount: 0,
    status: strategy === "bridge_lattice" ? "RULE_EXCLUDED" : "NOT_RUN",
    reasonCodes: strategy === "bridge_lattice" ? ["TRANSPORT_NOT_ALLOWED"] : [] as string[],
  }));
  const calls: IndustrialSolveResult["search"]["calls"] = [];
  const jobs: Job[] = [];
  // 先为直接入核的矿保留入口，再排同时依赖煤和沙的炉，最后让两个燃料端从剩余钻位中选址。
  const sorted = (row: IndustrialSourceDemand) => row.consumerId === s.core.facilityId ? 0
    : row.consumerId === "smelter" ? row.resourceId === "item:sand" ? 1 : 2 : row.consumerId === "press" ? 3 : 4;
  for (const row of [...demand.sourceDemands].sort((a, b) => sorted(a) - sorted(b))) {
    const count = demand.facilities.find((f) => f.id === row.consumerId)?.count ?? 1;
    if (jobs.length + count > 256) {
      report({ code: "LAYOUT_LIMIT_EXCEEDED", subject: row.id });
      break;
    }
    for (let index = 0; index < count; index++) {
      jobs.push({ row, index, facilityId: count === 1 ? row.consumerId : row.consumerId + "-" + (index + 1) });
    }
  }
  // 为每个尚未展开的用途留一轮试排机会。某个用途提早结束时，余量可由下一用途继续用。
  const quota = Math.min(units * beamWidth, Math.floor(budget / (5 * jobs.length)) * 5);
  const slice = direct ? budget : Math.min(units, Math.max(5, Math.floor(quota / (5 * beamWidth)) * 5));
  let remaining = budget, reserve = 0;
  const begin = (index: number) => { reserve = (jobs.length - 1 - index) * quota; };
  const run = (request: IndustrialRouteRequest) => {
    if (remaining <= reserve) {
      truncated.add("ROUTE_BUDGET");
      return null;
    }
    // 除第一次的余数外每片都是五的倍数，固定模式的累计分配也遵守注册顺序。
    const allocation = Math.min(remaining - reserve, slice + remaining % 5);
    remaining -= allocation;
    const result = planIndustrialRoutes(request, { mode, budget: allocation });
    calls.push({ demandId: request.demandId, receiver: request.receiver, budget: allocation, status: result.status,
      reserved: (request.reserved ?? []).map((r) => r.demandId),
      alternatives: result.alternatives.map((r) => r.candidateId), reasons: result.issues.map((i) => i.code) });
    for (const [i, row] of result.strategyStats.entries()) {
      const total = stats[i];
      total.allocatedBudget += row.allocatedBudget;
      total.validCount += row.validCount;
      total.unknownCount += row.unknownCount;
      for (const k of Object.keys(total.usage) as (keyof LogisticsSearchBudget)[]) total.usage[k] += row.usage[k];
      if (total.status !== "BUDGET_EXHAUSTED") total.status = row.status;
      for (const code of row.reasonCodes) if (!total.reasonCodes.includes(code)) total.reasonCodes.push(code);
      if (row.truncatedBy.length) truncated.add("STRATEGY_BUDGET");
      if (row.beamWidthTruncated) truncated.add("ROUTE_BEAM_WIDTH");
    }
    result.issues.forEach(report);
    return result;
  };
  // 成品寻路另列图展开量，不冒充五种原料策略的分数或原生预检调用。
  const returnMeter = new BudgetMeter({ ...emptyUsage(), graphNodeExpansions: 128 * budget, routeQueries: 8 * budget }, false);
  const sites = s.drillSites.map(industrialDrillPosition);
  return { ctx, w, mode, beamWidth, siteLimit, maxEvaluations, budget, jobs, begin, run, sites, stats, calls,
    returnMeter, remaining: () => remaining, issues, report, truncated };
}

function occupied(search: Search, b: Branch) {
  const cells = new Map<string, Placement>();
  for (const fragment of b.fragments) for (const p of fragment.layout.placements) {
    for (const tile of search.w.cells(p)) cells.set(tileKey(tile), p);
  }
  return cells;
}

function outside(p: Placement, w: Search["w"]) {
  const f = w.footprint(p);
  return footprintCells(f).flatMap(adjacentTiles).filter((q) => inboundRotation(q, f) >= 0);
}

/** 多源距离只用于挑选厂址。方向、交叉、占用及可复用的旧带仍由逐跳检查决定。 */
function nearest(starts: Point[], traversable: (p: Point) => boolean) {
  const d = new Map<string, number>();
  const queue = [...starts];
  for (const p of queue) d.set(tileKey(p), 0);
  for (const p of queue) for (const q of adjacentTiles(p)) {
    const k = tileKey(q);
    if (d.has(k) || !traversable(q)) continue;
    d.set(k, d.get(tileKey(p))! + 1);
    queue.push(q);
  }
  return (p: Point) => d.get(tileKey(p)) ?? Infinity;
}

function receivers(search: Search, branch: Branch, job: Job): Array<Placement | undefined> {
  const { ctx: { snapshot: s, demand }, w, report, siteLimit } = search;
  const { row, facilityId } = job;
  if (facilityId === s.core.facilityId) return [undefined];
  const prior = branch.fragments.find((f) => f.receiver?.facilityId === facilityId);
  if (prior) return [prior.receiver!];
  const plant = demand.facilities.find((f) => f.id === row.consumerId)!;
  const block = w.catalog.get(plant.blockId)!;
  if (!block.allowed) {
    report({ code: "BLOCK_NOT_ALLOWED", subject: plant.blockId });
    return [];
  }
  const used = occupied(search, branch);
  const available = (p: Point) => w.free.has(tileKey(p)) && !used.has(tileKey(p));
  const clearOutlet = (p: Point) => available(p) && !adjacentTiles(p).some((q) => used.get(tileKey(q))?.resourceId);
  const target = demand.targets.find((t) => t.id === row.targetId)!;
  const generator = plant.blockId === "combustion-generator";
  const feeds = demand.sourceDemands.filter((d) => d.consumerId === row.consumerId);
  // 厂房把原料和成品相连。先排除深地形或墙彻底隔开的矿区，保留可能复用的旧带和正交穿越机会。
  const passable = (p: Point) => {
    const k = tileKey(p);
    const old = w.tiles.get(k)?.building;
    return w.free.has(k) || old?.block === "conveyor" || old?.block === "junction";
  };
  const corePorts = s.core.receivePorts.filter((p) => p.resourceIds.includes(target.resourceId) && available(p));
  const toCore = nearest(generator ? [] : corePorts, passable);
  const fields = [];
  const ore = new Set<string>();
  for (const feed of feeds) {
    const all = search.sites.filter((d) => d.native.resourceId === feed.resourceId
      && target.allowedDrillBlockIds.includes(d.native.drillBlockId) && d.footprintTiles.every(available));
    const drills = generator ? all : all.filter((d) => d.outlets.some((p) => Number.isFinite(toCore(p))));
    if (all.length && !drills.length) {
      report({ code: "NO_PRODUCT_ROUTE", subject: facilityId });
      return [];
    }
    const outlets = drills.flatMap((d) => d.outlets.filter(clearOutlet));
    if (!outlets.length) {
      report({ code: "NO_DRILL_SITE", subject: feed.id });
      return [];
    }
    for (const d of drills) for (const tile of d.footprintTiles) ore.add(tileKey(tile));
    fields.push({ drills, estimate: nearest(outlets, passable),
      ports: block.receivePorts!.filter((p) => p.resourceIds.includes(feed.resourceId)) });
  }
  const smelter = branch.fragments.find((f) => f.receiver?.blockId === "silicon-smelter")?.receiver;
  const candidates: Array<{ p: Placement; estimate: number }> = [];
  for (const tile of s.tiles) {
    if (!available(tile)) continue;
    const p = { facilityId, blockId: plant.blockId, position: xy(tile), rotation: 0 };
    const cells = w.cells(p);
    if (!cells.every(available)) continue;
    const sides = outside(p, w);
    const exits = sides.filter(available);
    if (sides.some(w.uncovered) || exits.length < feeds.length + (generator ? 0 : 1)
      || !generator && cells.some((c) => inboundRotation(c, s.core.footprint) >= 0)) continue;
    const footprint = w.footprint(p);
    // 钻头接触厂体时还会直接喂料。至少要有一个不重叠、不侧喂且出口未被该厂封住的可用钻位。
    if (fields.some(({ drills }) => !drills.some((d) => {
      const f = d.native.footprint;
      const gap = Math.max(0, f.minX - footprint.maxX, footprint.minX - f.maxX)
        + Math.max(0, f.minY - footprint.maxY, footprint.minY - f.maxY);
      return gap > 1 && d.outlets.some((q) => clearOutlet(q) && !cells.some((c) => tileKey(c) === tileKey(q)));
    }))) continue;
    const feedCosts = fields.map(({ ports, estimate }) => Math.min(...ports.map((port) => at(tile, port)).filter(clearOutlet).map(estimate)));
    if (!feedCosts.every(Number.isFinite)) continue;
    const outbound = generator ? distance(tile, smelter?.position ?? s.core) * 0.45
      : Math.min(...exits.map(toCore));
    if (!Number.isFinite(outbound)) {
      report({ code: "NO_PRODUCT_ROUTE", subject: facilityId, position: p.position });
      continue;
    }
    const obstruction = cells.filter((q) => ore.has(tileKey(q))).length * 4
      + sides.filter((q) => used.get(tileKey(q))?.resourceId !== undefined).length * 4;
    const estimate = feedCosts.reduce((sum, n) => sum + n, 0) + outbound + obstruction + Math.max(...feedCosts) * 0.05;
    candidates.push({ p, estimate });
  }
  candidates.sort((a, b) => a.estimate - b.estimate || a.p.position.x - b.p.position.x || a.p.position.y - b.p.position.y);
  if (!candidates.length) report({ code: "NO_PLANT_SITE", subject: facilityId });
  if (candidates.length > siteLimit) search.truncated.add("SITE_LIMIT");
  return candidates.slice(0, siteLimit).map((c) => c.p);
}

/** 只允许把新增、单入单出且直行的普通带改为交叉器。改动后还要重验两条轴、供给和整套成本。 */
function crossingAxes(branch: Branch) {
  const axes = new Map<string, Set<number>>();
  const offer = (p: Point, axis: number) => {
    const k = tileKey(p);
    const set = axes.get(k) ?? new Set<number>();
    set.add(axis);
    axes.set(k, set);
  };
  for (const f of branch.fragments) {
    const placements = new Map(f.layout.placements.map((p) => [p.facilityId, p]));
    for (const p of placements.values()) {
      if (p.reusedExisting || p.blockId !== "conveyor" && p.blockId !== "junction") continue;
      const incoming = f.layout.links.filter((l) => l.toFacilityId === p.facilityId);
      const next = f.layout.links.filter((l) => l.fromFacilityId === p.facilityId);
      if (incoming.length !== 1 || next.length !== 1) continue;
      const prev = placements.get(incoming[0].fromFacilityId)!;
      const out = placements.get(next[0].toFacilityId);
      if (prev.resourceId || !out || !["conveyor", "junction"].includes(out.blockId)) continue;
      const direction = inboundRotation(prev.position, industrialFootprint(p.position, 1));
      if (direction >= 0 && direction === inboundRotation(p.position, industrialFootprint(out.position, 1))) offer(p.position, direction & 1);
    }
  }
  for (const { path } of branch.returns) {
    for (let i = 1; i + 1 < path.length; i++) {
      if (path[i - 1].rotation === path[i].rotation) offer(path[i], path[i].rotation & 1);
    }
  }
  return new Map([...axes].filter(([, used]) => used.size === 1).map(([k, used]) => [k, 1 - [...used][0]]));
}

function promote(fragments: IndustrialRouteFragment[], crossed: Set<string>) {
  if (!crossed.size) return fragments;
  return fragments.map((fragment) => {
    const changed = new Map<string, string>();
    const placements = fragment.layout.placements.map((p) => {
      if (p.blockId !== "conveyor" || !crossed.has(tileKey(p.position))) return p;
      const facilityId = "junction@" + tileKey(p.position);
      changed.set(p.facilityId, facilityId);
      return { ...p, facilityId, blockId: "junction" as const, rotation: 0 };
    });
    if (!changed.size) return fragment;
    const links = fragment.layout.links.map((l) => ({
      ...l, fromFacilityId: changed.get(l.fromFacilityId) ?? l.fromFacilityId,
      toFacilityId: changed.get(l.toFacilityId) ?? l.toFacilityId,
    }));
    return { ...fragment, layout: { placements, links } };
  });
}

function rawAlternatives(search: Search, branch: Branch, job: Job, receiver?: Placement) {
  const { ctx, run, w, report } = search;
  const request = { ...ctx, receiver, demandId: job.row.id, consumerIndex: job.index };
  const result = run({ ...request, reserved: branch.fragments });
  if (!result) return [];
  const choices = result.alternatives.map((c) => ({
    routes: [...branch.routes, c], fragments: [...branch.fragments, c.fragment], returns: branch.returns,
  }));
  const crossings = crossingAxes(branch);
  if (!crossings.size || result.meetsDemand || !w.catalog.get("junction")?.allowed) return choices;
  // 对无路或不达标的支路让出可正交穿越的直线格，旧实体和其它占地仍全部保留。
  const blockedTiles: Point[] = [], junctionTiles: Point[] = [];
  for (const p of new Set(occupied(search, branch).values())) {
    if (p.facilityId === receiver?.facilityId) continue;
    if (crossings.has(tileKey(p.position))) junctionTiles.push(p.position);
    else blockedTiles.push(...w.cells(p));
  }
  const alternate = run({ ...request, blockedTiles, junctionTiles });
  for (const c of alternate?.alternatives ?? []) {
    const crossed = new Set(c.fragment.layout.placements.filter((p) => p.blockId === "junction").map((p) => tileKey(p.position)));
    if (!crossed.size) continue;
    const fragments = [...promote(branch.fragments, crossed), c.fragment];
    const checked = checkIndustrialRouteSet(ctx, fragments);
    checked.issues.forEach(report);
    if (checked.status !== "valid") continue;
    const routes = checked.candidates.map((r, i) => ({ ...r, sourceStrategies: (branch.routes[i] ?? c).sourceStrategies }));
    choices.push({ routes, fragments, returns: [] });
  }
  return choices;
}

/** 中间束只用缺额、占地和可追溯的局部次序剪枝。最后只能以重新核算的整厂 J 择优。 */
function trim(search: Search, branches: Branch[]) {
  const distinct = new Map<string, Branch>();
  for (const b of branches) {
    const id = JSON.stringify([b.routes.map((r) => r.candidateId), b.returns]);
    if (!distinct.has(id)) distinct.set(id, b);
  }
  const ordered = [...distinct.values()].map((b) => ({
    b, missing: b.routes.filter((r) => r.targetStatus !== "met").length,
    gap: b.routes.reduce((sum, r) => sum + (r.gapRate.value ?? Infinity) / r.targetRate.value!, 0),
    // 首条直送线已经按现有 J 排好，同缺额保留其顺序，不能只因带短就丢掉省料支路。
    area: b.routes.length === 1 && b.routes[0].destination.kind === "core" ? 0
      : b.routes.reduce((sum, r) => sum + r.additionalFootprintTiles, 0)
      + b.returns.reduce((sum, r) => sum + r.path.length, 0),
  })).sort((a, b) => a.missing - b.missing || a.gap - b.gap || a.area - b.area);
  if (ordered.length > search.beamWidth) search.truncated.add("BEAM_WIDTH");
  // 先留不同厂址和钻位，再补同一组的不同通道，避免单个矿点包揽全部名额。
  const signatures = new Set<string>();
  const unique: Branch[] = [], rest: Branch[] = [];
  for (const { b } of ordered) {
    const signature = JSON.stringify(b.routes.map((r) => [r.destination.position, r.paths.map((p) => [p.drillId, p.receiveTile])]));
    (signatures.has(signature) ? rest : unique).push(b);
    signatures.add(signature);
  }
  return [...unique, ...rest].slice(0, search.beamWidth);
}

function rawBranches(search: Search) {
  let beam: Branch[] = [{ routes: [], fragments: [], returns: [] }];
  for (const [index, job] of search.jobs.entries()) {
    search.begin(index);
    const next: Branch[] = [];
    const sites = beam.map((b) => receivers(search, b, job));
    // 轮流试各支路的第一、第二厂址，限额时仍有机会保留局部次优解。
    for (let i = 0; i < Math.max(...sites.map((s) => s.length)); i++) {
      for (const [j, b] of beam.entries()) {
        if (i < sites[j].length) next.push(...rawAlternatives(search, b, job, sites[j][i]));
      }
    }
    // 只有铜铅时末步已经得到完整布局，直接交给整厂复核及其次数上限。
    if (index + 1 === search.jobs.length && !search.ctx.demand.facilities.length) return next;
    beam = trim(search, next);
    if (!beam.length) break;
  }
  return beam;
}

function returnsFor(search: Search, branch: Branch, producer: Placement): Branch[] {
  const { ctx: { snapshot: s }, w, returnMeter: meter } = search;
  const resourceId = producer.blockId === "graphite-press" ? "item:graphite" : "item:silicon";
  const cells = occupied(search, branch);
  const blocked = new Set(cells.keys());
  const axes = crossingAxes(branch);
  const hazards = new Set<string>();
  const f = w.footprint(producer);
  for (const p of new Set(cells.values())) {
    if (p.facilityId === producer.facilityId) continue;
    if (p.resourceId || p.blockId === "graphite-press" || p.blockId === "silicon-smelter") {
      for (const side of outside(p, w)) hazards.add(tileKey(side));
    }
  }
  const merges = new Map<string, IndustrialReturn["path"]>();
  for (const prior of branch.returns) {
    const other = branch.fragments.find((r) => r.receiver?.facilityId === prior.producerId)?.receiver;
    for (const [i, step] of prior.path.entries()) {
      const k = tileKey(step);
      blocked.add(k);
      if (other?.blockId === producer.blockId && step.blockId === "conveyor") merges.set(k, prior.path.slice(i));
    }
  }
  const outlets = outside(producer, w).map((p) => ({ ...p, rotation: (inboundRotation(p, f) + 2) & 3 }));
  const receivers = [...s.core.receivePorts, ...[...merges.values()].map(([p]) => ({ ...p, resourceIds: [resourceId] }))];
  const choices: Branch[] = [];
  const avoid = new Set<string>();
  let uncertain: Point | undefined;
  const permitted = (p: Point) => {
    const k = tileKey(p);
    return !avoid.has(k) && w.free.has(k) && (!hazards.has(k) || merges.has(k))
      && (!blocked.has(k) || merges.has(k) || axes.has(k) && w.catalog.get("junction")!.allowed);
  };
  for (let attempt = 0; attempt < 3 && !meter.exhausted; attempt++) {
    const points = findPortRoute(meter, {
      resourceId, outlets, receivers, reverse: false, open: permitted,
      allows: (p, incoming, outgoing) => {
        const k = tileKey(p);
        const side = inboundRotation(p, f);
        if (side >= 0 && incoming !== ((side + 2) & 3)) return false;
        if (merges.has(k)) return merges.get(k)![0].rotation === outgoing;
        const allowed = axes.get(k);
        if (allowed !== undefined && (incoming !== outgoing || allowed !== (incoming & 1))) return false;
        if (w.exposed(p, outgoing, allowed !== undefined)) { uncertain = p; return false; }
        return true;
      },
    });
    if (!points) break;
    const crossed = new Set<string>();
    const path: IndustrialReturn["path"] = [];
    for (const p of points) {
      const k = tileKey(p);
      const suffix = merges.get(k);
      if (suffix) { path.push(...suffix); break; }
      if (axes.has(k)) crossed.add(k);
      path.push({ ...p, blockId: crossed.has(k) ? "junction" : "conveyor" });
    }
    const returns = branch.returns.map((r) => ({ ...r, path: r.path.map((p) =>
      crossed.has(tileKey(p)) ? { ...p, blockId: "junction" as const } : p) }));
    returns.push({ producerId: producer.facilityId, path });
    choices.push({ routes: branch.routes, fragments: promote(branch.fragments, crossed), returns });
    if (points.length <= 1) break;
    avoid.add(tileKey(attempt === 0 ? points.at(-1)! : points[Math.floor(points.length / 2)]));
  }
  if (!choices.length) {
    if (uncertain) search.report({ code: "EXTERNAL_CAPACITY_UNKNOWN", subject: producer.facilityId, position: xy(uncertain) });
    search.report({ code: "NO_PRODUCT_ROUTE", subject: producer.facilityId, position: producer.position });
  }
  if (meter.exhausted) search.truncated.add("RETURN_BUDGET");
  return choices;
}

function productionBranches(search: Search, beam: Branch[]) {
  const outlets = search.jobs.filter(({ row }) => row.consumerId === "press"
    || row.consumerId === "smelter" && row.resourceId === "item:sand");
  for (const { facilityId } of outlets) {
    beam = trim(search, beam.flatMap((b) => {
      const p = b.fragments.find((f) => f.receiver?.facilityId === facilityId)!.receiver!;
      return returnsFor(search, b, p);
    }));
  }
  return beam;
}

/** 先试四邻导电，再试集中接线和分段接线。这里的距离仅用来排序，最终连通、遮挡和余量交给 PWR。 */
function powerChoices(search: Search, branch: Branch): Point[][] {
  const { ctx: { snapshot: s }, w } = search;
  const choices: Point[][] = [[]];
  const block = w.catalog.get("power-node")!;
  if (!s.products.includes("item:silicon") || !block.allowed) return choices;
  const cells = occupied(search, branch);
  const occupiedTiles = new Set([...cells.keys(), ...branch.returns.flatMap((r) => r.path.map(tileKey))]);
  const members = [...new Set([...cells.values()].filter((p) =>
    p.blockId === "combustion-generator" || p.blockId === "silicon-smelter").map((p) => p.position))];
  const range = block.laserRange!;
  const points = s.tiles.filter((t) => w.free.has(tileKey(t)) && !occupiedTiles.has(tileKey(t))).map(xy);
  const gap = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
  const ranked = points.map((p) => {
    const d = members.map((q) => gap(p, q));
    return { p, far: Math.max(...d), sum: d.reduce((a, b) => a + b, 0) };
  }).sort((a, b) => a.far - b.far || a.sum - b.sum || a.p.x - b.p.x || a.p.y - b.p.y);
  for (const { p } of ranked.slice(0, BEAM_WIDTH)) {
    choices.push([p]);
    const nodes = [p];
    for (const target of [...members].sort((a, b) => gap(p, b) - gap(p, a))) {
      let near = Math.min(...nodes.map((q) => gap(q, target)));
      while (near > range && nodes.length < 256) {
        let next: Point | undefined;
        let best = near;
        for (const v of points) {
          const d = gap(v, target);
          if (d < best && nodes.some((q) => gap(q, v) <= range)) {
            best = d;
            next = v;
          }
        }
        if (!next) break;
        nodes.push(next);
        near = best;
      }
    }
    if (nodes.length > 1) choices.push(nodes);
  }
  if (ranked.length > BEAM_WIDTH) search.truncated.add("NODE_SITE_LIMIT");
  return choices;
}

function candidates(search: Search, beam: Branch[]) {
  const alternatives = new Map<string, IndustrialCandidate>();
  const evaluations: IndustrialSolveResult["search"]["evaluations"] = [];
  const variants = beam.map((b) => powerChoices(search, b));
  let unknown = false;
  // 每组几何轮流取一个电网方案。即使先试的布局连不上，也给其余支路组合留实际复核机会。
  next: for (let index = 0; index < Math.max(0, ...variants.map((v) => v.length)); index++) {
    for (const [i, branch] of beam.entries()) {
      const nodes = variants[i][index];
      if (!nodes) continue;
      if (evaluations.length >= search.maxEvaluations) { search.truncated.add("EVALUATION_LIMIT"); break next; }
      const plan: IndustrialPlan = {
        fragments: branch.fragments, returns: branch.returns, nodes, powerLinks: nodes.length ? "auto" : [],
      };
      const result = evaluateIndustrialPlan(search.ctx, plan);
      const c = result.candidate;
      evaluations.push({ status: result.status, candidateId: c?.candidateId ?? null, reasons: result.issues.map((v) => v.code) });
      if (result.status === "unknown") unknown = true;
      result.issues.forEach(search.report);
      if (c) {
        const selected = new Set<IndustrialStrategy>();
        c.routes.forEach((route, j) => {
          route.sourceStrategies = branch.routes[j].sourceStrategies;
          for (const strategy of route.sourceStrategies) selected.add(strategy);
        });
        c.sourceStrategies = [...selected];
        alternatives.set(c.candidateId, c);
      }
    }
  }
  return { verified: [...alternatives.values()].sort(compareIndustrialCandidates), evaluations, unknown };
}

/** 四线联合预览，全程只用本局快照。返回的布局仍须在同一世界做原生预检、明确确认及实测。 */
export function solveIndustrialPlan(ctx: Context, options: IndustrialSolverOptions = {}): IndustrialSolveResult {
  const search = searchState(ctx, options);
  const { snapshot, demand } = ctx;
  const { calls, truncated, stats, returnMeter, report } = search;
  if (!search.budget) truncated.add("ROUTE_BUDGET");
  if (!ctx.capacity?.profiles.some((p) => p.block === "conveyor")) report({ code: "NO_CAPACITY_PROFILE", subject: "conveyor" });
  if (demand.status !== "ok") report({ code: "GENERATOR_EVIDENCE_UNKNOWN", subject: "combustion-generator" });
  if (snapshot.products.includes("item:silicon") && !ctx.power) report({ code: "EVIDENCE_UNKNOWN", subject: "power" });
  const missing = search.issues.size > 0;
  const beam = missing || !search.budget ? [] : productionBranches(search, rawBranches(search));
  const { verified, evaluations, unknown } = candidates(search, beam);
  const alternatives = verified.filter((c) => c.meetsDemand);
  const partialCandidates = verified.filter((c) => !c.meetsDemand);
  const bestCandidate = alternatives.find((c) => c.ranking.status === "scored") ?? null;
  const meetsDemand = alternatives.length > 0;
  const issues = [...search.issues.values()];
  const incomplete = missing || unknown || stats.some((v) => v.unknownCount)
    || issues.some((i) => i.code.endsWith("_UNKNOWN") || i.code === "NO_CAPACITY_PROFILE");
  const status = [...truncated].some((k) => k.endsWith("_BUDGET") || k === "EVALUATION_LIMIT") ? "BUDGET_EXHAUSTED"
    : meetsDemand ? "FEASIBLE" : incomplete ? "UNKNOWN" : "NO_COMPLETE_CANDIDATE";
  return {
    scope: "industrial_planning_only", readOnly: true, queuedCount: 0,
    snapshotRef: snapshot.snapshotRef, replayDigest: snapshot.replayDigest, demand, status, meetsDemand,
    bestCandidate, alternatives, partialCandidates, issues, truncatedBy: [...truncated], mode: search.mode,
    strategyStats: stats, budget: search.budget, usedBudget: search.budget - search.remaining(),
    search: { calls, evaluations, returnUsage: returnMeter.used, beamWidth: search.beamWidth, siteLimit: search.siteLimit,
      maxEvaluations: search.maxEvaluations },
  };
}

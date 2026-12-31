import { createHash } from "node:crypto";
import { z } from "zod";
import type { IndustrialPlacementRequest, IndustrialPlanningSnapshot } from "./bridgePlanningClient.js";
import type { EvaluationResult, RankingResult } from "./contracts.js";
import type { IndustrialRate } from "./industrialContracts.js";
import { assessIndustrialDeliveries, assessIndustrialSupply, type IndustrialDemand } from "./industrialDemand.js";
import { assessIndustrialPower, IndustrialPowerEvidenceSchema, type IndustrialPowerEvidence } from "./industrialPower.js";
import {
  checkIndustrialRouteSet, type IndustrialRouteCandidate, type IndustrialRouteContext, type IndustrialRouteFragment,
} from "./industrialRoutes.js";
import { evaluateMiningDelivery, rankMiningEvaluation, type MiningCapacityFact, type MiningPoint } from "./miningEvaluator.js";
import { footprintCells, industrialFootprint, inboundRotation } from "./spatialCandidates.js";
import type { IndustrialStrategy } from "./solver.js";

type Point = MiningPoint;
type Placement = IndustrialPlacementRequest["placements"][number];
type Link = IndustrialPlacementRequest["links"][number];
type Target = IndustrialDemand["targets"][number];
type Costs = EvaluationResult["costs"]["newConstruction"];
type PowerFacts = Pick<IndustrialPowerEvidence, "team" | "session" | "snapshotRef" | "grid" | "insulation">;
export interface IndustrialPlanningContext extends IndustrialRouteContext {
  /** 仅接受同帧电网事实。机组、煤带、钻头和接线均来自最终布局。 */
  power?: PowerFacts | null;
}

export interface IndustrialIssue {
  code: string;
  subject: string;
  position?: Point;
}

const coordinate = z.number().int().safe().nonnegative();
const point = z.object({ x: coordinate, y: coordinate }).strict();
const name = z.string().trim().min(1);
const fragmentFields = new Set(["snapshotId", "replayDigest", "demandId", "consumerIndex", "receiver", "layout"]);
const planSchema = z.object({
  // 只传已选片段，禁止夹带 blockedTiles 等临时试排参数。实际几何和快照归属交给原料复核器。
  fragments: z.array(z.custom<IndustrialRouteFragment>((f) => !!f && typeof f === "object"
    && "demandId" in f && typeof f.demandId === "string" && "layout" in f
    && Object.keys(f).every((k) => fragmentFields.has(k)))).min(1).max(256),
  returns: z.array(z.object({
    producerId: name,
    // rotation 是出向。交叉器的实体旋转固定为零，路径在此保留其通过轴与方向。
    path: z.array(point.extend({ rotation: coordinate.max(3), blockId: z.enum(["conveyor", "junction"]) })).min(1).max(256),
  }).strict()).max(256),
  nodes: z.array(point).max(256),
  powerLinks: z.union([z.literal("auto"), z.array(z.object({ from: name, to: name }).strict()).max(1024)]),
}).strict();

export type IndustrialPlan = z.infer<typeof planSchema>;
export type IndustrialReturn = IndustrialPlan["returns"][number];
export const tileKey = (p: Point) => p.x + "," + p.y;
const xy = ({ x, y }: Point) => ({ x, y });
const eps = 1e-9;
const known = (value: number): IndustrialRate => ({ state: "known", value, unit: "item/s", reasonCodes: [] });
const byId = (a: Placement, b: Placement) => a.facilityId.localeCompare(b.facilityId);
const linkKey = (l: Link) => JSON.stringify([l.fromFacilityId, l.toFacilityId, l.resourceId]);
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value, (_, v) =>
  !v || typeof v !== "object" || Array.isArray(v) ? v
    : Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])))).digest("hex");

export function adjacentTiles({ x, y }: Point): Point[] {
  return [{ x: x + 1, y }, { x, y: y + 1 }, { x: x - 1, y }, { x, y: y - 1 }];
}

/** 场地、出货带和电节点共用同一张可建表。预约可能仅有部分足迹落在扫描框内。 */
export function industrialMap(s: IndustrialPlanningSnapshot) {
  const catalog = new Map(s.blockFacts.map((b) => [b.blockId, b]));
  const tiles = new Map(s.tiles.map((p) => [tileKey(p), p]));
  const free = new Set(s.tiles.filter((t) => !t.building && !t.staticObstacle && !t.deepFloor
    && !t.solid && t.terrainBlock === "air").map(tileKey));
  const b = s.bounds;
  for (const r of s.reservations) {
    const f = industrialFootprint(r, r.size);
    for (let x = Math.max(b.x, f.minX); x <= Math.min(b.x + b.width - 1, f.maxX); x++) {
      for (let y = Math.max(b.y, f.minY); y <= Math.min(b.y + b.height - 1, f.maxY); y++) free.delete(tileKey({ x, y }));
    }
  }
  const footprint = (p: Placement) => industrialFootprint(p.position, catalog.get(p.blockId)!.size);
  const cells = (p: Placement) => footprintCells(footprint(p));
  const uncovered = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < s.worldWidth && p.y < s.worldHeight && !tiles.has(tileKey(p));
  // 已有成品带没有工厂产品的稳态负载凭据。新带也不能默认相邻旧设施不会喂料。
  const exposed = (p: Point, direction: number, crossing: boolean) => adjacentTiles(p).some((side, i) => {
    if (i === direction || crossing && (i & 1) !== (direction & 1)) return false;
    if (uncovered(side)) return true;
    const old = tiles.get(tileKey(side))?.building;
    if (!old || old.team !== s.rules.team || tileKey(old) === tileKey(s.core) || old.block === "power-node") return false;
    return old.block !== "conveyor" || old.rotation === ((i + 2) & 3);
  });
  return { catalog, tiles, free, footprint, cells, uncovered, exposed };
}
type World = ReturnType<typeof industrialMap>;

class Rejection extends Error {
  constructor(readonly status: "invalid" | "unknown", readonly issues: IndustrialIssue[]) { super(issues[0]?.code); }
}
function reject(code: string, subject: string, position?: Point, status: Rejection["status"] = "invalid"): never {
  throw new Rejection(status, [{ code, subject, ...(position && { position: xy(position) }) }]);
}

/** 从最终物理实体重算总账。逐目标预算按该线使用的实体集合另算，同一集合中每个 ID 只计一次。 */
function account(input: IndustrialPlanningContext, w: World, rows: Placement[], limits?: Target["costLimits"]) {
  const totals = new Map<string, number>();
  const count = new Map<string, number>();
  const { snapshot, demand } = input;
  let additionalFootprintTiles = 0, facilityFootprintTiles = 0;
  for (const p of rows) {
    const b = w.catalog.get(p.blockId)!;
    facilityFootprintTiles += b.size ** 2;
    if (p.reusedExisting) continue;
    const n = (count.get(b.blockId) ?? 0) + 1;
    if (!b.allowed) reject("BLOCK_NOT_ALLOWED", p.blockId, p.position);
    if (b.limit && n + b.built + b.reservedForLimit > b.limit) reject("BLOCK_LIMIT_EXCEEDED", p.blockId, p.position);
    count.set(b.blockId, n);
    additionalFootprintTiles += b.size ** 2;
    for (const [material, base] of Object.entries(b.baseCost)) {
      const amount = Math.round(Math.fround(Math.fround(base) * Math.fround(snapshot.buildCostMultiplier)));
      if (amount === 0) continue;
      const total = (totals.get(material) ?? 0) + amount;
      if (!Number.isSafeInteger(total) || total >= 2147483647 || total > snapshot.core.inventory[material]) {
        reject("MATERIAL_BUDGET_EXCEEDED", material, p.position);
      }
      totals.set(material, total);
    }
  }
  const { maxAdditionalFootprintTiles: area, materialBudgets } = limits ?? demand.ranking;
  if (area.kind === "bounded" && additionalFootprintTiles > area.value) reject("SPATIAL_CONFLICT", "additionalFootprintTiles");
  for (const { materialId, limit } of materialBudgets) {
    if (limit.kind === "bounded" && (totals.get(materialId) ?? 0) > limit.value) reject("MATERIAL_BUDGET_EXCEEDED", materialId);
  }
  const newConstruction: Costs = [...totals.keys()].sort().map((materialId) => ({
    materialId, amount: totals.get(materialId)!, unit: "item",
  }));
  return { newConstruction, additionalFootprintTiles, facilityFootprintTiles };
}

function inputs(input: IndustrialPlanningContext, fragments: IndustrialRouteFragment[]) {
  const { demand } = input;
  const checked = checkIndustrialRouteSet(input, fragments);
  if (checked.status !== "valid" || !checked.layout) {
    throw new Rejection(checked.status === "unknown" ? "unknown" : "invalid", checked.issues);
  }
  const routes = checked.candidates;
  for (const row of demand.sourceDemands) {
    const expected = demand.facilities.find((f) => f.id === row.consumerId)?.count ?? 1;
    if (routes.filter((r) => r.fragment.demandId === row.id).length !== expected) reject("INPUT_MISSING", row.id);
  }
  const drills = routes.flatMap((r) => r.drills);
  const supply = assessIndustrialSupply(demand, drills);
  const uses = new Map(demand.targets.map((t) => [t.id, new Set<string>()]));
  for (const r of routes) {
    const target = demand.sourceDemands.find((d) => d.id === r.fragment.demandId)!.targetId;
    for (const p of r.fragment.layout.placements) uses.get(target)!.add(p.facilityId);
    if (r.destination.placement?.reusedExisting) reject("PLANT_BASELINE_UNKNOWN", r.destination.facilityId,
      r.destination.position, "unknown");
  }
  return { routes, layout: checked.layout, drills, supply, uses,
    allInputsMet: checked.allSelectedMet && supply.every((r) => r.status === "met") };
}

type Inputs = ReturnType<typeof inputs>;

function ratesForPlant(routes: IndustrialRouteCandidate[], producer: Placement, target: Target) {
  const feeds = routes.filter((r) => r.destination.facilityId === producer.facilityId);
  const fraction = Math.min(1, ...feeds.map((r) => r.deliveredRate.value! / r.targetRate.value!));
  return { rate: target.outputPerFactoryRate!.value * fraction, drillIds: feeds.flatMap((r) => r.drills.map((d) => d.drillId)) };
}

/** 只用原料校验器返回的实体作底图。成品逐跳追到真实核心，不能自行声明产量、接收口或余量。 */
function assemble(input: IndustrialPlanningContext, w: World, raw: Inputs, plan: IndustrialPlan) {
  const { demand, snapshot: s, capacity } = input;
  const { routes, uses } = raw;
  const placements = new Map(raw.layout.placements.map((p) => [p.facilityId, p]));
  const occupied = new Map<string, Placement>();
  for (const p of placements.values()) for (const tile of w.cells(p)) occupied.set(tileKey(tile), p);
  function add(p: Placement) {
    if (placements.has(p.facilityId)) reject("DUPLICATE_FACILITY", p.facilityId, p.position);
    for (const tile of w.cells(p)) {
      const k = tileKey(tile);
      if (!w.free.has(k) || occupied.has(k)) reject("SPATIAL_CONFLICT", p.facilityId, tile);
      occupied.set(k, p);
    }
    placements.set(p.facilityId, p);
  }
  const links = new Map(raw.layout.links.map((l) => [linkKey(l), l]));
  const resources = routes.flatMap((r) => r.capacityResources);
  const bottlenecks = routes.flatMap((r) => r.bottlenecks);
  const axes = new Map<string, string>();
  for (const r of resources) if (r.key.kind === "crossing_axis") {
    axes.set(tileKey(r.key.position) + "/" + (r.key.axis === "vertical" ? 1 : 0), "raw");
  }
  const paths: Array<{
    ids: string[]; drillIds: string[]; resourceId: Link["resourceId"]; assignedRate: number;
  }> = [];
  const deliveries = new Map<string, IndustrialRate>();
  let external = 0;
  for (const r of routes) {
    const row = demand.sourceDemands.find((d) => d.id === r.fragment.demandId)!;
    for (const p of r.paths) paths.push({
      ids: [p.drillId, ...p.transportIds, p.receiverId], drillIds: [p.drillId],
      resourceId: row.resourceId, assignedRate: p.assignedRate.value!,
    });
    if (r.destination.kind === "core") {
      if (r.externalArrival.state !== "known") reject("EXTERNAL_CAPACITY_UNKNOWN", row.id, undefined, "unknown");
      external += r.externalArrival.value;
      deliveries.set(row.targetId, r.deliveredRate);
    }
  }
  const returned = new Map(plan.returns.map((r) => [r.producerId, r.path]));
  if (returned.size !== plan.returns.length) reject("DUPLICATE_RETURN", "returns");
  const producers = [...placements.values()].filter((p) => p.blockId === "graphite-press" || p.blockId === "silicon-smelter");
  const outputIds = new Map<string, string>();
  const productBelts = new Map<string, string>();
  for (const target of demand.targets) {
    if (!target.producerId) continue;
    const block = demand.facilities.find((f) => f.id === target.producerId)!.blockId;
    const { resourceId, coreFacilityId } = target;
    const runs = producers.filter((p) => p.blockId === block).sort(byId).map((p) => {
      const id = p.facilityId;
      const f = w.footprint(p);
      const path = returned.get(id);
      if (!path) reject("OUTPUT_MISSING", id, p.position);
      returned.delete(id);
      const { rate, drillIds } = ratesForPlant(routes, p, target);
      const segments: MiningCapacityFact[] = [];
      const ids = [id];
      const seen = new Set<string>();
      for (const [i, step] of path.entries()) {
        const k = tileKey(step);
        if (seen.has(k)) reject("ROUTE_CYCLE", id, step);
        seen.add(k);
        const previous = i === 0 ? f : industrialFootprint(path[i - 1], 1);
        const side = inboundRotation(step, previous);
        if (side < 0) reject("ROUTE_DISCONNECTED", id, step);
        const incoming = (side + 2) & 3;
        if (i && path[i - 1].rotation !== incoming) reject("BELT_DIRECTION_MISMATCH", id, step);
        const crossing = step.blockId === "junction";
        if (crossing && step.rotation !== incoming) reject("JUNCTION_AXIS_MISMATCH", id, step);
        if (step.rotation === side) reject("BELT_DIRECTION_MISMATCH", id, step);
        if (i === path.length - 1 && (crossing || !s.core.receivePorts.some((port) =>
          tileKey(port) === k && port.rotation === step.rotation && port.resourceIds.includes(resourceId)))) {
          reject("PORT_REJECTED", coreFacilityId, step);
        }
        if (w.exposed(step, step.rotation, crossing)) reject("EXTERNAL_CAPACITY_UNKNOWN", id, step, "unknown");
        let entity = occupied.get(k);
        const rotation = crossing ? 0 : step.rotation;
        if (!entity) {
          entity = { facilityId: step.blockId + "@" + k, blockId: step.blockId, position: xy(step), rotation };
          add(entity);
        } else if (entity.blockId !== step.blockId || entity.rotation !== rotation) reject("SPATIAL_CONFLICT", id, step);
        if (entity.reusedExisting) reject("EXTERNAL_CAPACITY_UNKNOWN", entity.facilityId, step, "unknown");
        if (crossing) {
          const axis = k + "/" + (incoming & 1);
          const use = JSON.stringify([resourceId, ids.at(-1), incoming]);
          if (axes.has(axis) && axes.get(axis) !== use) reject("JUNCTION_AXIS_MISMATCH", id, step);
          axes.set(axis, use);
        } else {
          if (productBelts.has(k) ? productBelts.get(k) !== resourceId : raw.layout.placements.includes(entity)) {
            reject("BELT_MATERIAL_MISMATCH", id, step);
          }
          productBelts.set(k, resourceId);
        }
        uses.get(target.id)!.add(entity.facilityId);
        ids.push(entity.facilityId);
        const profile = capacity?.profiles.find((v) => v.block === step.blockId);
        if (!profile || profile.block === "junction" && !profile.independentAxes) {
          reject("NO_CAPACITY_PROFILE", entity.facilityId, step, "unknown");
        }
        const position = xy(step);
        segments.push({
          key: crossing ? { kind: "crossing_axis", position, axis: incoming & 1 ? "vertical" : "horizontal" }
            : { kind: "belt_tile", position },
          nominalCapacityRate: { state: "known", value: profile.itemsPerSec },
          externalReservedRate: { state: "known", value: 0 }, reusedExistingSegment: false,
          evidenceRefs: [s.snapshotRef.snapshotId, profile.evidenceRef],
        });
      }
      outputIds.set(id, ids[1]);
      ids.push(coreFacilityId);
      for (let i = 1; i < ids.length; i++) {
        const link = { fromFacilityId: ids[i - 1], toFacilityId: ids[i], resourceId };
        links.set(linkKey(link), link);
      }
      return { ids, drillIds, source: { facilityId: id, supplyRate: { state: "known" as const, value: rate },
        coveredOreTiles: [] }, segments };
    });
    // 同产物可合流。按物理格和交叉轴建图，公共后缀在回分前只截流一次。
    const flow = evaluateMiningDelivery(runs, coreFacilityId);
    resources.push(...flow.capacityResources);
    bottlenecks.push(...flow.bottlenecks);
    if (flow.deliveredRate.state !== "known") reject("NO_CAPACITY_PROFILE", target.id, undefined, "unknown");
    deliveries.set(target.id, flow.deliveredRate);
    for (const [i, run] of runs.entries()) paths.push({
      ids: run.ids, drillIds: run.drillIds, resourceId, assignedRate: flow.assigned[i].value!,
    });
  }
  if (returned.size) reject("OUTPUT_MISMATCH", [...returned.keys()][0]);
  // 原料之间的接触已由 checkIndustrialRouteSet 复核。另查贴核直出和新增成品段造成的侧喂。
  const rawIds = new Set(raw.layout.placements.map((p) => p.facilityId));
  const coreTiles = new Set(footprintCells(s.core.footprint).map(tileKey));
  for (const p of raw.layout.placements) {
    if (!p.resourceId && !outputIds.has(p.facilityId)) continue;
    const f = w.footprint(p);
    for (const cell of w.cells(p)) for (const side of adjacentTiles(cell)) {
      const direction = inboundRotation(side, f);
      if (direction < 0) continue;
      if (w.uncovered(side)) reject("EXTERNAL_CAPACITY_UNKNOWN", p.facilityId, side, "unknown");
      if (outputIds.has(p.facilityId) && coreTiles.has(tileKey(side))) {
        reject("UNDECLARED_PLANT_OUTPUT", p.facilityId, side);
      }
      const other = occupied.get(tileKey(side));
      if (!other || rawIds.has(other.facilityId) || other.facilityId === outputIds.get(p.facilityId)) continue;
      if (other.blockId === "conveyor" && other.rotation === direction) continue;
      reject(p.resourceId ? "UNDECLARED_DRILL_OUTLET" : "UNDECLARED_PLANT_OUTPUT", p.facilityId, side);
    }
  }
  const silicon = demand.targets.find((t) => t.resourceId === "item:silicon");
  if (!silicon && (plan.nodes.length || plan.powerLinks === "auto" || plan.powerLinks.length)) reject("UNEXPECTED_POWER", "nodes");
  for (const position of plan.nodes) {
    const facilityId = "power-node@" + tileKey(position);
    add({ facilityId, position, rotation: 0, blockId: "power-node" });
    uses.get(silicon!.id)!.add(facilityId);
  }
  if (placements.size > 256 || links.size > 1024) reject("LAYOUT_LIMIT_EXCEEDED", "placements/links");
  const layout = { placements: [...placements.values()].sort(byId),
    links: [...links.values()].sort((a, b) => linkKey(a).localeCompare(linkKey(b))) };
  const checks = assessIndustrialDeliveries(demand, demand.targets.map(({ id, resourceId, coreFacilityId }) => ({
    targetId: id, resourceId, coreFacilityId, achievedCoreInputRate: deliveries.get(id)!,
  })));
  // 总吞吐量只用于核算同一物理闸口。是否达标始终按四个目标各自判定。
  const gate = capacity?.core;
  if (!gate && !demand.operatingCondition.continuousCoreAcceptance) reject("CORE_RECEIVE_UNKNOWN", "core", undefined, "unknown");
  const reservedRate = Math.max(external, gate?.reservedRate ?? 0);
  const usableRate = gate ? Math.max(0, gate.nominalRate - reservedRate) : null;
  const assignedRate = checks.reduce((sum, check) => sum + check.achievedRate.value!, 0);
  if (usableRate !== null && assignedRate > usableRate + eps) reject("JOINT_CAPACITY_LIMIT", "core", s.core);
  const coreCapacity = { nominalRate: gate?.nominalRate ?? null, reservedRate, usableRate, assignedRate,
    unit: "item/s" as const, evidenceRef: gate?.evidenceRef ?? demand.operatingCondition.id };
  return { layout, paths, checks, coreCapacity, capacityResources: resources, bottlenecks };
}
type Assembly = ReturnType<typeof assemble>;

const gridFacts = IndustrialPowerEvidenceSchema.pick({
  team: true, session: true, snapshotRef: true, grid: true, insulation: true,
});

/** 与区域实物交叉核对，防止把一份删了旧负荷的空网当作同帧证据。远端成员继续由 PWR 按整网复算。 */
function powerFor(input: IndustrialPlanningContext, raw: Inputs, placements: Placement[], links: IndustrialPlan["powerLinks"]) {
  const { snapshot: s, demand } = input;
  // 本版 PWR 的新增负荷只包括硅炉，不能把其它带电设备的负荷当零。
  const catalog = new Map(s.blockFacts.map((b) => [b.blockId, b]));
  for (const p of placements) {
    if (p.reusedExisting || p.blockId === "silicon-smelter") continue;
    const block = catalog.get(p.blockId)!;
    if ((block.usagePerTick ?? 0) > 0 || block.hasPower && p.blockId !== "combustion-generator" && p.blockId !== "power-node") {
      reject("UNACCOUNTED_POWER", p.facilityId, p.position, "unknown");
    }
  }
  if (!s.products.includes("item:silicon")) return assessIndustrialPower(demand, null);
  const parsed = gridFacts.safeParse(input.power);
  if (!parsed.success) reject("EVIDENCE_UNKNOWN", "power." + parsed.error.issues[0].path.join("."), undefined, "unknown");
  const facts = parsed.data;
  if (facts.team !== s.rules.team) reject("SNAPSHOT_MISMATCH", "team", undefined, "unknown");
  const members = new Map(facts.grid.powerNetworks.flatMap((g) =>
    g.coordinates.map((m) => [m.buildingId, { g, m }] as const)));
  const old = new Map(s.buildings.filter((b) => b.hasPower && b.team === facts.team).map((b) => [b.id, b]));
  const bounds = s.bounds;
  for (const { m } of members.values()) {
    if (m.x >= bounds.x && m.y >= bounds.y && m.x < bounds.x + bounds.width && m.y < bounds.y + bounds.height
      && !old.has(m.buildingId)) reject("SNAPSHOT_MISMATCH", m.block, m, "unknown");
  }
  for (const b of old.values()) {
    const data = members.get(b.id);
    if (!data || data.g.graphId !== b.graphId || data.g.allCount !== b.graphMemberCount || data.m.block !== b.block
      || tileKey(data.m) !== tileKey(b) || data.m.size !== b.size || data.m.insulated !== b.insulated
      || data.m.enabled !== b.enabled || data.m.connectedPower !== b.connectedPower || data.m.timeScale !== b.timeScale
      || b.usagePerTick !== undefined && data.m.powerUsagePerTick !== b.usagePerTick
      || data.m.node && (data.m.node.linksUsed !== b.powerLinks?.length || data.m.node.laserRange !== b.laserRange
        || data.m.node.maxNodes !== b.maxNodes)) reject("EXISTING_LOAD_UNKNOWN", b.block, b, "unknown");
  }
  if (facts.insulation?.complete) {
    const blocked = new Set(facts.insulation.tiles.map(tileKey));
    for (const b of s.buildings) if (b.insulated && footprintCells(b.footprint).some((p) => !blocked.has(tileKey(p)))) {
      reject("INSULATION_UNKNOWN", b.block, b, "unknown");
    }
  }
  const selected: IndustrialPowerEvidence["placements"] = [];
  for (const p of placements) {
    const block = p.blockId;
    if (block !== "combustion-generator" && block !== "silicon-smelter" && block !== "power-node") continue;
    const b = catalog.get(block)!;
    const profile = facts.grid.powerBlocks.find((v) => v.block === block);
    if (!profile || !b.hasPower || profile.insulated !== b.insulated || profile.size !== b.size
      || profile.connectedPower !== b.connectedPower || block === "power-node"
        && (profile.node?.laserRange !== b.laserRange || profile.node?.maxNodes !== b.maxNodes)
      || block === "combustion-generator" && !profile.outputsPower
      || block === "silicon-smelter" && (!profile.consumesPower || profile.powerUsagePerTick !== b.usagePerTick)
      || block !== "silicon-smelter" && (profile.powerUsagePerTick ?? 0) > 0) {
      reject("BLOCK_PROFILE_UNKNOWN", p.facilityId, p.position, "unknown");
    }
    selected.push({ id: p.facilityId, block, ...p.position });
  }
  // 多座同类工厂按需求 ID 汇总，两个机组仍各有一个独立的终点和满载预留。
  const coalRoutes: IndustrialPowerEvidence["coalRoutes"] = [];
  for (const row of demand.sourceDemands.filter((d) => d.resourceId === "item:coal")) {
    const routes = raw.routes.flatMap((r) => r.coalRoute?.demandId === row.id ? [r.coalRoute] : []);
    coalRoutes.push({ demandId: row.id, drillIds: routes.flatMap((r) => r.drillIds),
      beltTiles: routes.flatMap((r) => r.beltTiles),
      deliveredRate: known(routes.reduce((sum, r) => sum + r.deliveredRate.value!, 0)),
      evidenceRef: routes.map((r) => r.evidenceRef).join("+") });
  }
  return assessIndustrialPower(demand, {
    ...facts, mode: "planned", placements: selected, links, drills: raw.drills, coalRoutes,
  });
}

function facilities(w: World, assembly: Assembly, power: ReturnType<typeof assessIndustrialPower>, s: IndustrialPlanningSnapshot) {
  const rows = new Map(assembly.layout.placements.map((p) => [p.facilityId, p]));
  const rates = new Map<string, number>();
  const drills = new Map<string, Set<string>>();
  for (const path of assembly.paths) {
    for (const [i, id] of path.ids.entries()) {
      if (i === path.ids.length - 1) continue;
      const k = linkKey({ fromFacilityId: id, toFacilityId: path.ids[i + 1], resourceId: path.resourceId });
      rates.set(k, (rates.get(k) ?? 0) + path.assignedRate);
      for (const owner of [id, path.ids[i + 1]]) {
        const ids = drills.get(owner) ?? new Set<string>();
        for (const d of path.drillIds) ids.add(d);
        drills.set(owner, ids);
      }
    }
  }
  const edges = assembly.layout.links.map((l) => {
    const from = rows.get(l.fromFacilityId)!;
    const to = rows.get(l.toFacilityId);
    const sink = to ? w.footprint(to) : s.core.footprint;
    const outlet = from.blockId === "conveyor" || from.blockId === "junction";
    const rotation = outlet ? inboundRotation(from.position, sink) : (inboundRotation(to!.position, w.footprint(from)) + 2) & 3;
    const sourceTile = outlet ? from.position : adjacentTiles(to!.position)[(rotation + 2) & 3];
    return { ...l, sourceTile, receiveTile: adjacentTiles(sourceTile)[rotation], rotation, assignedRate: known(rates.get(linkKey(l))!) };
  });
  return [...rows.values()].map((p) => {
    const id = p.facilityId;
    const component = power.components.findIndex((c) => c.memberIds.includes(id));
    const stage = p.reusedExisting ? "existing" : p.resourceId ? "mining" : p.blockId === "power-node" ? "power"
      : p.blockId === "conveyor" || p.blockId === "junction" ? "transport" : "production";
    return { ...p, footprint: w.footprint(p), stage, drillIds: [...(drills.get(id) ?? [])].sort(),
      powerComponent: component < 0 ? null : component, inputs: edges.filter((e) => e.toFacilityId === id),
      outputs: edges.filter((e) => e.fromFacilityId === id) };
  });
}

/** 先逐目标过硬条件，再将同一套材料与面积代入旧 J。不同产品的缺口没有可相加的联合分数。 */
function score(demand: IndustrialDemand, evaluationId: string, costs: ReturnType<typeof account>,
  checks: Assembly["checks"], met: boolean) {
  const r = demand.ranking;
  const reference = { profileId: r.profileId, profileVersion: r.profileVersion, evaluationId,
    targetBudgetReference: { materialBudgets: r.materialBudgets, maxAdditionalFootprintTiles: r.maxAdditionalFootprintTiles,
      targets: demand.targets.map(({ id, resourceId, coreFacilityId, exactTargetRate }) => ({ id, resourceId, coreFacilityId, exactTargetRate })) } };
  if (!met && (checks.length !== 1 || checks[0].status !== "unmet")) return {
    ...reference, status: "excluded" as const, score: null, reasonCodes: ["INDUSTRIAL_TARGET_UNMET"],
    components: { materialCostComponent: null, areaComponent: null },
  };
  // 全部达标时，原 J 的达标分支只用总材料和面积。保留第一项真实 Qin 与 T 即可，不能相加。
  const missing = costs.newConstruction.some(({ materialId }) =>
    !r.materialBudgets.some((b) => b.materialId === materialId && b.limit.kind === "bounded" && b.limit.value > 0));
  const { status, score, reasonCodes, components } = rankMiningEvaluation({
    evaluationId, feasibility: { status: "valid", reasonCodes: [], affectedFacilityIds: [] },
    unknownReasons: missing ? [{ code: "MEASUREMENT_NOT_AVAILABLE", fieldPath: "costs.newConstruction", evidenceRefs: [] }] : [],
    production: { Qin: checks[0].achievedRate }, costs,
    space: { additionalFootprintTiles: { state: "known", value: costs.additionalFootprintTiles, unit: "tile", reasonCodes: [] } },
  }, { ...r, targetRate: checks[0].targetRate.value! });
  return { ...reference, status, score, components, reasonCodes };
}

function evaluate(input: IndustrialPlanningContext, plan: IndustrialPlan) {
  const { demand, snapshot: s } = input;
  const raw = inputs(input, plan.fragments);
  const w = industrialMap(s);
  const assembly = assemble(input, w, raw, plan);
  const { layout } = assembly;
  const costs = account(input, w, layout.placements);
  const targets = demand.targets.map((t) => {
    const ids = raw.uses.get(t.id)!;
    const check = assembly.checks.find((v) => v.id === t.id)!;
    const line = account(input, w, layout.placements.filter((p) => ids.has(p.facilityId)), t.costLimits);
    const operatingMet = check.achievedRate.state === "known" && check.achievedRate.value + eps >= t.minOperatingRate.value;
    return { ...check, resourceId: t.resourceId, coreFacilityId: t.coreFacilityId, minOperatingRate: t.minOperatingRate,
      exactTargetRate: t.exactTargetRate, operatingMet, ...line };
  });
  const power = powerFor(input, raw, layout.placements, plan.powerLinks);
  if (power.status === "unmet" || power.status === "unknown") {
    throw new Rejection(power.status === "unknown" ? "unknown" : "invalid", power.issues);
  }
  const details = facilities(w, assembly, power, s);
  const normalized: IndustrialPlan = {
    fragments: raw.routes.map((r) => r.fragment).sort((a, b) =>
      a.demandId.localeCompare(b.demandId) || (a.consumerIndex ?? 0) - (b.consumerIndex ?? 0)),
    returns: [...plan.returns].sort((a, b) => a.producerId.localeCompare(b.producerId)),
    nodes: [...plan.nodes].sort((a, b) => a.x - b.x || a.y - b.y),
    powerLinks: [...power.links].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)),
  };
  const candidateId = "industrial-" + digest({ version: 1, replayDigest: s.replayDigest, demand,
    layout, powerLinks: normalized.powerLinks, uses: normalized.fragments.map((f) =>
      [f.demandId, f.consumerIndex, f.receiver?.facilityId, f.layout.placements.map((p) => p.facilityId)]),
    stages: details.map((f) => [f.facilityId, f.stage]) });
  const evaluationId = "factory-" + digest({ candidateId, capacity: input.capacity, power: input.power });
  const meetsDemand = raw.allInputsMet && targets.every((t) => t.status === "met" && t.operatingMet);
  const ranking = score(demand, evaluationId, costs, assembly.checks, meetsDemand);
  return {
    candidateId, evaluationId, plan: normalized, layout, targets, power, facilities: details,
    coreCapacity: assembly.coreCapacity, capacityResources: assembly.capacityResources, bottlenecks: assembly.bottlenecks,
    routes: raw.routes, supply: raw.supply, allInputsMet: raw.allInputsMet, meetsDemand, ...costs, ranking,
    sourceStrategies: [] as IndustrialStrategy[],
  };
}

export type IndustrialCandidate = ReturnType<typeof evaluate>;
export interface IndustrialEvaluation {
  status: "valid" | "unknown" | "invalid";
  issues: IndustrialIssue[];
  candidate: IndustrialCandidate | null;
}

/** 只读重放。未知、几何冲突和硬预算超限均不返回可用布局；合法但产量不足的候选仅用于说明缺口。 */
export function evaluateIndustrialPlan(input: IndustrialPlanningContext, value: IndustrialPlan): IndustrialEvaluation {
  const parsed = planSchema.safeParse(value);
  if (!parsed.success) return { status: "invalid", issues: [{
    code: "INVALID_LAYOUT", subject: parsed.error.issues[0].path.join("."),
  }], candidate: null };
  try {
    const candidate = evaluate(input, parsed.data);
    const issues: IndustrialIssue[] = [];
    for (const r of candidate.routes) if (r.targetStatus !== "met") {
      issues.push({ code: "INPUT_RATE_UNMET", subject: r.fragment.demandId, position: r.destination.position });
    }
    for (const t of candidate.targets) if (t.status !== "met" || !t.operatingMet) {
      issues.push({ code: t.status !== "met" ? "TARGET_UNMET" : "OPERATING_RATE_UNMET", subject: t.id });
    }
    return { status: "valid", issues, candidate };
  } catch (e) {
    if (!(e instanceof Rejection)) throw e;
    return { status: e.status, issues: e.issues, candidate: null };
  }
}

/** 同分时按固定产品顺序逐项比较 Qin，不用高产的一项抵另一项。 */
export function compareIndustrialCandidates(a: IndustrialCandidate, b: IndustrialCandidate): number {
  if (a.meetsDemand !== b.meetsDemand) return a.meetsDemand ? -1 : 1;
  const values = (r: Pick<RankingResult, "components" | "score">) =>
    [r.score, r.components.materialCostComponent, r.components.areaComponent];
  const right = values(b.ranking);
  for (const [i, v] of values(a.ranking).entries()) {
    const other = right[i];
    if (v === null || other === null) {
      if (v !== other) return v === null ? 1 : -1;
    } else if (Math.abs(v - other) > 1e-12) return v - other;
  }
  for (const [i, t] of a.targets.entries()) {
    const delta = b.targets[i].achievedRate.value! - t.achievedRate.value!;
    if (Math.abs(delta) > eps) return delta;
  }
  return a.candidateId.localeCompare(b.candidateId);
}

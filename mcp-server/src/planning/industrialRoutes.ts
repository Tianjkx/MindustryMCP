import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  replayIndustrialSnapshot, type IndustrialPlacementRequest, type IndustrialPlanningSnapshot,
} from "./bridgePlanningClient.js";
import { CoordinateSchema, type EvaluationResult, type PlanningReasonCode, type RankingResult } from "./contracts.js";
import { IndustrialOreSchema, type IndustrialDrillSupply, type IndustrialRate } from "./industrialContracts.js";
import { computeIndustrialDemand, type IndustrialDemand, type IndustrialSourceDemand } from "./industrialDemand.js";
import {
  compareMiningScores, evaluateMiningDelivery, rankMiningEvaluation,
  type MiningCapacityFact, type MiningPoint, type RateFact,
} from "./miningEvaluator.js";
import {
  footprintCells, industrialCombLayouts, industrialDrillPosition, industrialFootprint, inboundRotation, type IndustrialDrillPosition,
} from "./spatialCandidates.js";
import { BudgetMeter, findPortRoute, minRemainingCapacity } from "./logisticsCandidates.js";
import {
  BEAM_WIDTH, scheduleIndustrialStrategies, type IndustrialStrategy as Strategy, type SchedulingMode,
} from "./solver.js";

type Snapshot = IndustrialPlanningSnapshot;
type Layout = IndustrialPlacementRequest;
type Placement = Layout["placements"][number];
type Link = Layout["links"][number];
type Building = Snapshot["buildings"][number];
type Footprint = Building["footprint"];
type Port = Snapshot["core"]["receivePorts"][number];
type Drill = IndustrialDrillPosition;
type Transport = "conveyor" | "junction";
type Limit = Pick<MiningCapacityFact, "nominalCapacityRate" | "externalReservedRate">;
const key = ({ x, y }: MiningPoint) => x + "," + y;
const xy = ({ x, y }: MiningPoint) => ({ x, y });
const byId = (a: Placement, b: Placement) => a.facilityId.localeCompare(b.facilityId);
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const known = (value: number): IndustrialRate => ({ state: "known", value, unit: "item/s", reasonCodes: [] });
const fact = (value: number): RateFact => ({ state: "known", value });
const unknown = (reasonCode: PlanningReasonCode): RateFact => ({ state: "unknown", reasonCode });
const isTransport = (id: string): id is Transport => id === "conveyor" || id === "junction";
const isDrill = (id: string) => id === "mechanical-drill" || id === "pneumatic-drill";
const text = z.string().min(1).refine((s) => s === s.trim());
const rotation = z.number().int().min(0).max(3);
const amount = z.number().finite().nonnegative();
const cell = CoordinateSchema.refine((p) => Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y) && p.x >= 0 && p.y >= 0);
const plant = z.object({
  facilityId: text, position: cell, rotation: z.literal(0), reusedExisting: z.boolean().optional(),
  blockId: z.enum(["graphite-press", "silicon-smelter", "combustion-generator"]),
}).strict();
const layoutSchema = z.object({
  placements: z.array(plant.extend({
    rotation, resourceId: IndustrialOreSchema.optional(),
    blockId: z.enum(["mechanical-drill", "pneumatic-drill", "conveyor", "junction", ...plant.shape.blockId.options]),
  })).min(1).max(256),
  links: z.array(z.object({ fromFacilityId: text, toFacilityId: text, resourceId: IndustrialOreSchema }).strict()).min(1).max(1024),
}).strict();

// BRG 的 speed 是内部运动参数。标称每秒速率取同一内容下 LogisticsRouteAnalyzer 的步骤证据。
// 旧线上一帧的空带、空缓存都不能证明稳态无外流。保留值须覆盖指定用途及方向，并证明不挤占。
const profile = z.object({ itemsPerSec: amount.positive(), evidenceRef: text });
const capacitySchema = z.object({
  snapshotId: text,
  profiles: z.array(z.discriminatedUnion("block", [
    profile.extend({ block: z.literal("conveyor"), basis: z.literal("conveyor-displayedSpeed") }).strict(),
    profile.extend({ block: z.literal("junction"), basis: z.literal("junction-displayedSpeed"), independentAxes: z.boolean() }).strict(),
  ])).max(2).refine((rows) => new Set(rows.map((p) => p.block)).size === rows.length),
  protectedLoads: z.array(z.object({
    position: cell, rotation, resourceId: IndustrialOreSchema, demandId: text,
    reservedRate: amount, unit: z.literal("item/s"), nonDisplacing: z.literal(true), evidenceRef: text,
  }).strict()).optional(),
  core: z.object({ nominalRate: amount, reservedRate: amount, unit: z.literal("item/s"), evidenceRef: text }).strict().optional(),
}).strict();
export type IndustrialCapacityEvidence = z.infer<typeof capacitySchema>;

export interface IndustrialRouteContext {
  snapshot: Snapshot;
  demand: IndustrialDemand;
  capacity?: IndustrialCapacityEvidence;
}

interface Purpose {
  demandId: string;
  /** 扩产时一台一个输入片段，序号从 0 起，设施名为 press-1、press-2 等。 */
  consumerIndex?: number;
  /** 铜铅省略此字段，直接绑定快照核心。其余只能指定需求对应的厂址，不能自行声明端口。 */
  receiver?: Placement;
}

export interface IndustrialRouteFragment extends Purpose {
  snapshotId: string;
  replayDigest: string;
  layout: Layout;
}

export interface IndustrialRouteRequest extends IndustrialRouteContext, Purpose {
  /** 后续试排可预留其他设施，并在指定普通带格预留直通交叉器。 */
  blockedTiles?: MiningPoint[];
  junctionTiles?: MiningPoint[];
  reserved?: IndustrialRouteFragment[];
}

interface Destination {
  kind: "core" | "plant";
  facilityId: string;
  blockId: string;
  position: MiningPoint;
  footprint: Footprint;
  ports: Port[];
  placement?: Placement;
}

interface RouteIssue {
  code: string;
  subject: string;
  position?: MiningPoint;
}

export interface IndustrialRouteCandidate {
  candidateId: string;
  fragment: IndustrialRouteFragment;
  sourceStrategies: Strategy[];
  destination: Destination;
  drills: IndustrialDrillSupply[];
  paths: Array<{
    drillId: string; outlet: MiningPoint; transportIds: string[]; receiverId: string;
    receiveTile: MiningPoint; rotation: number; assignedRate: IndustrialRate;
  }>;
  supplyRate: IndustrialRate;
  deliveredRate: IndustrialRate;
  targetRate: IndustrialRate;
  gapRate: IndustrialRate;
  targetStatus: "met" | "unmet" | "unknown";
  capacityResources: EvaluationResult["transport"]["capacityResources"];
  bottlenecks: EvaluationResult["bottlenecks"];
  receiveLimit: Limit | null;
  externalArrival: RateFact;
  additionalFootprintTiles: number;
  newConstruction: EvaluationResult["costs"]["newConstruction"];
  ranking: RankingResult;
  coalRoute: {
    demandId: string; drillIds: string[]; beltTiles: MiningPoint[]; deliveredRate: IndustrialRate; evidenceRef: string;
  } | null;
}

export interface IndustrialRouteCheck {
  status: "valid" | "unknown" | "invalid";
  issues: RouteIssue[];
  candidate: IndustrialRouteCandidate | null;
}

class RouteRejection extends Error {
  constructor(readonly issue: RouteIssue) { super(issue.code + " " + issue.subject); }
}

function reject(code: string, subject: string, position?: MiningPoint): never {
  throw new RouteRejection({ code, subject, ...(position && { position: xy(position) }) });
}

function checkRoute(fn: () => IndustrialRouteCheck): IndustrialRouteCheck {
  try {
    return fn();
  } catch (e) {
    if (!(e instanceof RouteRejection)) throw e;
    return { status: "invalid", issues: [e.issue], candidate: null };
  }
}

/** 只接受 BRG 已校验的整份重放。用同快照配方重建需求，拒绝替换机组、核心、需求量或倍率。 */
function prepare(input: IndustrialRouteContext) {
  const s = replayIndustrialSnapshot(input.snapshot);
  const d = input.demand;
  const demand = computeIndustrialDemand({
    requestId: d.requestId, schemaVersion: d.schemaVersion, snapshotRef: s.snapshotRef,
    targets: d.targets.map(({ id, resourceId, coreFacilityId, exactTargetRate, allowedDrillBlockIds, costLimits }) => ({
      id, resourceId, coreFacilityId, targetRate: exactTargetRate, allowedDrillBlockIds, ...(costLimits && { costLimits }),
    })),
    recipeFacts: s.recipeFacts, coalFuel: s.coalFuel, generatorPower: s.generatorPower,
    operatingCondition: d.operatingCondition, buildCostMultiplier: s.buildCostMultiplier,
    materialBudgets: d.ranking.materialBudgets, maxAdditionalFootprintTiles: d.ranking.maxAdditionalFootprintTiles,
    rankingProfile: { profileId: d.ranking.profileId, profileVersion: d.ranking.profileVersion },
  });
  if (!isDeepStrictEqual(demand, d) || demand.targets.length !== s.products.length
    || demand.targets.some((t) => !s.products.includes(t.resourceId) || t.coreFacilityId !== s.core.facilityId)
    || !s.core.blockId.startsWith("core-")) throw new RangeError("工业快照和需求或指定核心不符");
  const capacity = input.capacity === undefined ? undefined : capacitySchema.parse(input.capacity);
  if (capacity && capacity.snapshotId !== s.snapshotRef.snapshotId) throw new RangeError("运量证据快照不符");
  const loads = new Map<string, NonNullable<IndustrialCapacityEvidence["protectedLoads"]>[number]>();
  for (const load of capacity?.protectedLoads ?? []) {
    const id = key(load.position) + "/" + load.rotation + "/" + load.demandId;
    if (loads.has(id)) throw new RangeError("重复的既有运量证据 " + id);
    loads.set(id, load);
  }
  const catalog = new Map(s.blockFacts.map((b) => [b.blockId, b]));
  if (s.blockFacts.some((b) => b.size ** 2 > s.bounds.maxTiles || isTransport(b.blockId) && b.size !== 1)) {
    throw new RangeError("方块尺寸不符合工业区域");
  }
  const tiles = new Map(s.tiles.map((t) => [key(t), t]));
  const buildings = new Map(s.buildings.map((b) => [key(b), b]));
  const queued = new Set<string>();
  for (const plan of s.reservations) {
    const f = industrialFootprint(plan, plan.size);
    const b = s.bounds;
    for (let x = Math.max(b.x, f.minX); x <= Math.min(b.x + b.width - 1, f.maxX); x++) {
      for (let y = Math.max(b.y, f.minY); y <= Math.min(b.y + b.height - 1, f.maxY); y++) queued.add(key({ x, y }));
    }
  }
  const open = (p: MiningPoint) => {
    const t = tiles.get(key(p));
    return !!t && !t.building && !t.staticObstacle && !t.deepFloor && !t.solid && t.terrainBlock === "air" && !queued.has(key(p));
  };
  const sites = new Map(s.drillSites.map((site) => [site.drillBlockId + "@" + key(site), industrialDrillPosition(site)]));
  return { s, demand, catalog, tiles, buildings, queued, open, sites, capacity, loads };
}

type World = ReturnType<typeof prepare>;

function verifyPlacement(w: World, p: Placement, f: Footprint, blocked: Set<string>): Building | undefined {
  const catalog = w.catalog.get(p.blockId)!;
  const b = w.s.bounds;
  if (f.minX < b.x || f.minY < b.y || f.maxX >= b.x + b.width || f.maxY >= b.y + b.height) {
    reject("SPATIAL_CONFLICT", p.facilityId, p.position);
  }
  const old = p.reusedExisting ? w.buildings.get(key(p.position)) : undefined;
  if (p.reusedExisting && (!old || !old.enabled || old.team !== w.s.rules.team || old.block !== p.blockId
    || old.size !== catalog.size || old.rotation !== p.rotation || old.core || isDrill(p.blockId))) {
    reject("REUSED_PLACEMENT_MISMATCH", p.facilityId, p.position);
  }
  if (!old && !catalog.allowed) reject("BLOCK_NOT_ALLOWED", p.facilityId, p.position);
  if (old && !isTransport(p.blockId) && old.timeScale !== catalog.timeScale) reject("RECIPE_TIME_MISMATCH", p.facilityId);
  for (const cell of footprintCells(f)) {
    if (blocked.has(key(cell)) || w.queued.has(key(cell)) || !old && !w.open(cell)) reject("SPATIAL_CONFLICT", p.facilityId, cell);
  }
  return old;
}

function destination(w: World, req: Purpose, row: IndustrialSourceDemand, blocked: Set<string>): Destination {
  const { core } = w.s;
  const index = req.consumerIndex ?? 0;
  const accepts = (p: Port) => p.resourceIds.includes(row.resourceId);
  if (row.consumerId === core.facilityId) {
    if (req.receiver !== undefined || index !== 0) reject("RECEIVER_MISMATCH", row.id);
    return { kind: "core", facilityId: core.facilityId, blockId: core.blockId, position: xy(core), footprint: core.footprint,
      ports: core.receivePorts.filter(accepts) };
  }
  const facility = w.demand.facilities.find((p) => p.id === row.consumerId);
  const parsed = plant.safeParse(req.receiver);
  if (!facility || !parsed.success || !Number.isSafeInteger(index) || index < 0 || index >= facility.count
    || parsed.data.blockId !== facility.blockId
    || parsed.data.facilityId !== (facility.count === 1 ? facility.id : facility.id + "-" + (index + 1))) {
    reject("RECEIVER_MISMATCH", row.id);
  }
  const p = parsed.data;
  const block = w.catalog.get(p.blockId)!;
  const footprint = industrialFootprint(p.position, block.size);
  const old = verifyPlacement(w, p, footprint, blocked);
  const ports = old ? old.receivePorts! : block.receivePorts!.map((port) =>
    ({ ...port, x: p.position.x + port.x, y: p.position.y + port.y }));
  return { kind: "plant", facilityId: p.facilityId, blockId: p.blockId, position: p.position, placement: p, footprint,
    ports: ports.filter(accepts).filter((port) => w.tiles.has(key(port)) && inboundRotation(port, footprint) === port.rotation) };
}

interface Task {
  w: World;
  row: IndustrialSourceDemand;
  target: IndustrialDemand["targets"][number];
  dest: Destination;
  index: number;
  blocked: Set<string>;
  junctions: Set<string>;
}

function task(w: World, req: Purpose & Pick<IndustrialRouteRequest, "blockedTiles" | "junctionTiles">): Task {
  const row = w.demand.sourceDemands.find((d) => d.id === req.demandId);
  if (!row) reject("DEMAND_MISMATCH", req.demandId);
  const target = w.demand.targets.find((t) => t.id === row.targetId)!;
  const blocked = new Set(z.array(cell).parse(req.blockedTiles ?? []).map(key));
  const junctions = new Set(z.array(cell).parse(req.junctionTiles ?? []).map(key));
  const dest = destination(w, req, row, blocked);
  if (!dest.ports.length) reject("PORT_REJECTED", row.id, dest.position);
  return { w, row, target, dest, index: req.consumerIndex ?? 0, blocked, junctions };
}

function construction(w: World, placements: Placement[], limits?: Task["target"]["costLimits"]) {
  const count = new Map<Placement["blockId"], number>();
  const costs = new Map<string, number>();
  let area = 0;
  for (const p of placements) {
    if (p.reusedExisting) continue;
    const block = w.catalog.get(p.blockId)!;
    const n = (count.get(p.blockId) ?? 0) + 1;
    if (block.limit && n + block.built + block.reservedForLimit > block.limit) reject("BLOCK_LIMIT_EXCEEDED", p.blockId);
    count.set(p.blockId, n);
    area += block.size ** 2;
    for (const [material, base] of Object.entries(block.baseCost)) {
      const scaled = Math.round(Math.fround(Math.fround(base) * Math.fround(w.s.buildCostMultiplier)));
      if (scaled === 0) continue;
      const total = (costs.get(material) ?? 0) + scaled;
      if (!Number.isSafeInteger(total) || total >= 2147483647 || total > w.s.core.inventory[material]) {
        reject("MATERIAL_BUDGET_EXCEEDED", material);
      }
      costs.set(material, total);
    }
  }
  for (const ref of [w.demand.ranking, limits]) {
    if (!ref) continue;
    const max = ref.maxAdditionalFootprintTiles;
    if (max.kind === "bounded" && area > max.value) reject("SPATIAL_CONFLICT", "additionalFootprintTiles");
    for (const { materialId, limit } of ref.materialBudgets) {
      if (limit.kind === "bounded" && (costs.get(materialId) ?? 0) > limit.value) reject("MATERIAL_BUDGET_EXCEEDED", materialId);
    }
  }
  const newConstruction = [...costs.keys()].sort().map((materialId) => ({ materialId, amount: costs.get(materialId)!, unit: "item" as const }));
  return { newConstruction, additionalFootprintTiles: area };
}

function readLayout(value: unknown): Layout {
  const parsed = layoutSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    reject(issue.path.includes("blockId") ? "TRANSPORT_NOT_ALLOWED" : "INVALID_LAYOUT", issue.path.join("."));
  }
  const { placements, links } = parsed.data;
  placements.sort(byId);
  links.sort((a, b) => a.fromFacilityId.localeCompare(b.fromFacilityId) || a.toFacilityId.localeCompare(b.toFacilityId));
  return { placements, links };
}

interface Hop extends Link { direction: number }

/** 新厂相对口用普通带探测。仅已有核心或工厂以现场交叉器作发送方时，才有对应的接收凭据。 */
function junctionCanDeliver(t: Task, p: MiningPoint): boolean {
  return t.dest.blockId !== "combustion-generator" && (t.dest.kind === "core" || !!t.dest.placement?.reusedExisting)
    && t.w.buildings.get(key(p))?.block === "junction";
}

function topology(t: Task, layout: Layout) {
  const { w, row, dest, blocked, target } = t;
  const cells = new Map<string, Placement>();
  const byName = new Map<string, Placement>();
  const drills = new Map<string, Drill>();
  for (const p of layout.placements) {
    const { facilityId: id, blockId, position } = p;
    if (byName.has(id) || id === w.s.core.facilityId) reject("DUPLICATE_FACILITY", id);
    if (id === dest.facilityId) {
      if (!isDeepStrictEqual(dest.placement, p)) reject("RECEIVER_MISMATCH", id, position);
    } else if (!isTransport(blockId) && !isDrill(blockId)) reject("RECEIVER_MISMATCH", id, position);
    const f = industrialFootprint(position, w.catalog.get(blockId)!.size);
    const old = verifyPlacement(w, p, f, blocked);
    if (blockId !== "conveyor" && p.rotation !== 0) reject("BELT_DIRECTION_MISMATCH", id, position);
    if (isDrill(blockId)) {
      const drill = w.sites.get(blockId + "@" + key(position));
      if (!drill || drill.native.resourceId !== row.resourceId || p.resourceId !== row.resourceId
        || !target.allowedDrillBlockIds.includes(drill.native.drillBlockId)) reject("ORE_MISMATCH", id, position);
      drills.set(id, drill);
    } else if (p.resourceId !== undefined) reject("BELT_MATERIAL_MISMATCH", id, position);
    if (old?.cargo?.some((cargo) => cargo !== row.resourceId)) reject("BELT_MATERIAL_MISMATCH", id, position);
    for (const cell of footprintCells(f)) {
      if (cells.has(key(cell)) || t.junctions.has(key(cell)) && blockId !== "junction") reject("SPATIAL_CONFLICT", id, cell);
      cells.set(key(cell), p);
    }
    byName.set(id, p);
  }
  if (!drills.size) reject("DRILL_DISCONNECTED", row.id);
  if (dest.placement && !byName.has(dest.facilityId)) reject("RECEIVER_MISMATCH", dest.facilityId);
  const incoming = new Map<string, Hop[]>(), outgoing = new Map<string, Hop[]>();
  for (const edge of layout.links) {
    const { fromFacilityId: from, toFacilityId: to, resourceId } = edge;
    const a = byName.get(from), b = byName.get(to);
    const sink = to === dest.facilityId;
    if (resourceId !== row.resourceId) reject("BELT_MATERIAL_MISMATCH", from);
    if (!a || from === dest.facilityId || from === to || !sink && (!b || !isTransport(b.blockId))) reject("PORT_REJECTED", to);
    const source = drills.get(from);
    let direction: number;
    if (source) {
      if (sink) reject("DRILL_DISCONNECTED", from);
      const port = source.outlets.find((p) => key(p) === key(b!.position));
      if (!port) reject("DRILL_OUTLET_MISMATCH", from, b!.position);
      direction = port.rotation;
    } else if (sink) {
      const port = dest.ports.find((p) => key(p) === key(a.position));
      if (!port || a.blockId === "junction" && !junctionCanDeliver(t, a.position)) reject("PORT_REJECTED", to, a.position);
      direction = port.rotation;
    } else {
      direction = inboundRotation(a.position, industrialFootprint(b!.position, 1));
      if (direction < 0) reject("ROUTE_DISCONNECTED", from, a.position);
    }
    if (a.blockId === "conveyor" && a.rotation !== direction
      || b?.blockId === "conveyor" && b.rotation === ((direction + 2) & 3)) reject("BELT_DIRECTION_MISMATCH", from, a.position);
    const hop = { ...edge, direction };
    const prior = outgoing.get(from) ?? [];
    if (prior.some((link) => link.toFacilityId === to)) reject("DUPLICATE_LINK", from);
    outgoing.set(from, [...prior, hop]);
    incoming.set(to, [...(incoming.get(to) ?? []), hop]);
  }
  for (const id of drills.keys()) {
    if (outgoing.get(id)?.length !== 1) reject("DRILL_DISCONNECTED", id, byName.get(id)!.position);
  }
  for (const { facilityId: id, blockId, position } of layout.placements) {
    if (!isTransport(blockId)) continue;
    const enters = incoming.get(id) ?? [], exits = outgoing.get(id) ?? [];
    if (blockId === "junction") {
      const axes = new Set(enters.map((h) => h.direction & 1));
      if (!enters.length || axes.size !== enters.length || enters.length !== exits.length
        || enters.some((h) => !exits.some((e) => e.direction === h.direction))) reject("JUNCTION_AXIS_MISMATCH", id, position);
    } else if (!enters.length || exits.length !== 1) reject("ROUTE_DISCONNECTED", id, position);
  }
  return { drills, byName, incoming, outgoing, cells };
}

type Topology = ReturnType<typeof topology>;
const adjacent = (p: MiningPoint) => [
  { x: p.x + 1, y: p.y }, { x: p.x, y: p.y + 1 }, { x: p.x - 1, y: p.y }, { x: p.x, y: p.y - 1 },
];

function protectedLoad(t: Task, position: MiningPoint, direction: number) {
  const load = t.w.loads.get(key(position) + "/" + direction + "/" + t.row.id);
  return load?.resourceId === t.row.resourceId ? load : undefined;
}

/** 只有真实地图边界可以当作没有相邻建筑。请求矩形以外的地图仍可能有收发料设施。 */
function hasUnobservedSide(w: World, f: Footprint): boolean {
  const { bounds: b, worldWidth, worldHeight } = w.s;
  return f.minX === b.x && b.x > 0 || f.minY === b.y && b.y > 0
    || f.maxX + 1 === b.x + b.width && f.maxX + 1 < worldWidth
    || f.maxY + 1 === b.y + b.height && f.maxY + 1 < worldHeight;
}

/** 钻头会向相邻可收料的格子出料。只查声明过的边会漏掉隔壁煤带和跨线侧喂。 */
function checkContacts(w: World, cells: Map<string, Placement>, links: Link[]) {
  const outlet = new Map(links.map((edge) => [edge.fromFacilityId, edge.toFacilityId]));
  for (const p of new Set(cells.values())) {
    const drilling = isDrill(p.blockId);
    if (!drilling && p.blockId !== "graphite-press" && p.blockId !== "silicon-smelter") continue;
    const f = industrialFootprint(p.position, w.catalog.get(p.blockId)!.size);
    for (const tile of footprintCells(f)) for (const side of adjacent(tile)) {
      const inbound = inboundRotation(side, f);
      if (inbound < 0) continue;
      const other = cells.get(key(side));
      if (other && other.facilityId === outlet.get(p.facilityId)) continue;
      const old = w.tiles.get(key(side))?.building;
      if (!other && old?.team !== w.s.rules.team) continue;
      const block = other?.blockId ?? old?.block;
      if (!block) continue;
      const rot = other?.rotation ?? old?.rotation;
      if (block === "conveyor" && rot === inbound) continue;
      if (block === "junction" && links.some((edge) => edge.fromFacilityId === other?.facilityId
        && edge.toFacilityId === p.facilityId)) continue;
      const sideBelt = isTransport(block) || block.endsWith("-conveyor");
      const output = drilling ? p.resourceId! : p.blockId === "graphite-press" ? "item:graphite" : "item:silicon";
      const mayAccept = !other && old?.acceptsItems === true && (old.filterMode !== "whitelist"
        || !Array.isArray(old.acceptedItems) || old.acceptedItems.includes(output.slice(5)));
      const direct = drilling && (block === w.s.core.blockId || p.resourceId === "item:coal"
        && ["graphite-press", "silicon-smelter", "combustion-generator"].includes(block)
        || p.resourceId === "item:sand" && block === "silicon-smelter");
      if (sideBelt || direct || mayAccept) reject(drilling ? "UNDECLARED_DRILL_OUTLET" : "UNDECLARED_PLANT_OUTPUT", p.facilityId, side);
    }
  }
}

/** 对新段也检查周围是否存在未建模的来料。只有闭合的新增流图可以直接取 E=0。 */
function externalInput(t: Task, p: Pick<Placement, "position" | "blockId">, direction: number, cells: Map<string, Placement>) {
  const { w } = t;
  let possible = false;
  for (const [side, neighbor] of adjacent(p.position).entries()) {
    if (side === direction || p.blockId === "junction" && (side & 1) !== (direction & 1) || cells.has(key(neighbor))) continue;
    const tile = w.tiles.get(key(neighbor));
    if (!tile) {
      possible ||= neighbor.x >= 0 && neighbor.x < w.s.worldWidth && neighbor.y >= 0 && neighbor.y < w.s.worldHeight;
      continue;
    }
    const b = tile.building;
    if (!b || b.team !== w.s.rules.team || key(b) === key(w.s.core) || b.block === "power-node") continue;
    if (b.block === "conveyor") {
      if (b.rotation !== ((side + 2) & 3)) continue;
      if (w.buildings.get(key(b))?.cargo?.some((id) => id !== t.row.resourceId)) return "mixed";
    }
    possible = true;
  }
  return possible ? "possible" : "none";
}

function transportCapacity(t: Task, p: Placement, direction: number, cells: Map<string, Placement>): MiningCapacityFact {
  const { position, blockId } = p;
  const old = p.reusedExisting ? t.w.buildings.get(key(position)) : undefined;
  const profile = t.w.capacity?.profiles.find((v) => v.block === blockId);
  if (old?.bufferedByDirection && (old.bufferedByDirection[direction] || old.bufferedByDirection[(direction + 2) & 3])) {
    reject("JUNCTION_AXIS_MISMATCH", p.facilityId, position);
  }
  const external = externalInput(t, p, direction, cells);
  if (external === "mixed") reject("BELT_MATERIAL_MISMATCH", p.facilityId, p.position);
  const protectedSegment = !!old || external === "possible";
  const load = protectedLoad(t, position, direction);
  const capacity = profile && (profile.block === "conveyor" || profile.independentAxes)
    && (!old || old.timeScale === 1) ? fact(profile.itemsPerSec) : unknown("NO_CAPACITY_PROFILE");
  return {
    key: blockId === "conveyor" ? { kind: "belt_tile", position }
      : { kind: "crossing_axis", position, axis: direction & 1 ? "vertical" : "horizontal" },
    nominalCapacityRate: capacity,
    externalReservedRate: load ? fact(load.reservedRate) : protectedSegment ? unknown("EXTERNAL_CAPACITY_UNKNOWN") : fact(0),
    reusedExistingSegment: !!old,
    evidenceRefs: [t.w.s.snapshotRef.snapshotId, ...(profile ? [profile.evidenceRef] : []), ...(load ? [load.evidenceRef] : [])],
  };
}

function receiverLimit(t: Task, cells: Map<string, Placement>): Limit | undefined {
  const { w, row, dest } = t;
  if (dest.kind === "core") {
    const gate = w.capacity?.core;
    if (gate) return { nominalCapacityRate: fact(gate.nominalRate), externalReservedRate: fact(gate.reservedRate) };
    if (w.demand.operatingCondition.continuousCoreAcceptance) return undefined;
    return { nominalCapacityRate: unknown("CORE_RECEIVE_UNKNOWN"), externalReservedRate: fact(0) };
  }
  const load = protectedLoad(t, dest.position, 0);
  const external = dest.placement?.reusedExisting || hasUnobservedSide(w, dest.footprint) || dest.ports.some((port) => {
    if (cells.has(key(port))) return false;
    const b = w.tiles.get(key(port))?.building;
    if (!b || b.team !== w.s.rules.team || b.block === "power-node" || key(b) === key(w.s.core)) return false;
    return b.block !== "conveyor" || b.rotation === port.rotation;
  });
  return {
    nominalCapacityRate: row.perConsumerRate.state === "known" ? fact(row.perConsumerRate.value) : unknown("MEASUREMENT_NOT_AVAILABLE"),
    externalReservedRate: load ? fact(load.reservedRate) : external ? unknown("EXTERNAL_CAPACITY_UNKNOWN") : fact(0),
  };
}

function trace(t: Task, graph: Topology) {
  const reached = new Set<Hop>();
  const { row, dest } = t;
  const sources: IndustrialDrillSupply[] = [];
  const routes = [...graph.drills.entries()].map(([drillId, drill]) => {
    const { drillBlockId, resourceId, effectiveOreTiles, nativeMultiplier, baseTicks, hardnessTicksPerHardness, hardness } = drill.native;
    sources.push({ drillId, demandId: row.id, drillBlockId, resourceId, effectiveOreTiles,
      nativeMultiplier, baseTicks, hardnessTicksPerHardness, hardness });
    const segments: MiningCapacityFact[] = [];
    const transportIds: string[] = [];
    const seen = new Set<string>();
    let hop = graph.outgoing.get(drillId)![0];
    reached.add(hop);
    const outlet = graph.byName.get(hop.toFacilityId)!.position;
    while (hop.toFacilityId !== dest.facilityId) {
      const p = graph.byName.get(hop.toFacilityId)!;
      if (seen.has(p.facilityId)) reject("ROUTE_CYCLE", drillId, p.position);
      seen.add(p.facilityId);
      const exits = graph.outgoing.get(p.facilityId)!;
      const next = p.blockId === "junction" ? exits.find((e) => e.direction === hop.direction)! : exits[0];
      reached.add(next);
      segments.push(transportCapacity(t, p, next.direction, graph.cells));
      transportIds.push(p.facilityId);
      hop = next;
    }
    const supplyRate = hasUnobservedSide(t.w, drill.native.footprint)
      ? unknown("EXTERNAL_CAPACITY_UNKNOWN") : fact(drill.estimatedSupplyRate);
    return {
      source: { facilityId: drillId, supplyRate, coveredOreTiles: effectiveOreTiles }, segments,
      path: { drillId, outlet, transportIds, receiverId: dest.facilityId,
        receiveTile: graph.byName.get(hop.fromFacilityId)!.position, rotation: hop.direction },
    };
  });
  for (const hops of graph.outgoing.values()) for (const h of hops) {
    if (!reached.has(h)) reject("UNBOUND_ROUTE", h.fromFacilityId);
  }
  return { sources, routes };
}

function fragment(t: Task, layout: Layout): IndustrialRouteFragment {
  return {
    snapshotId: t.w.s.snapshotRef.snapshotId, replayDigest: t.w.s.replayDigest, demandId: t.row.id,
    consumerIndex: t.index, ...(t.dest.placement && { receiver: t.dest.placement }), layout,
  };
}

function identity(t: Task, layout: Layout): string {
  const ids = new Map(layout.placements.map((p) => [p.facilityId, key(p.position)]));
  const entities = layout.placements.map((p) =>
    [key(p.position), p.blockId, p.rotation, p.resourceId, !!p.reusedExisting]).sort();
  const hops = layout.links.map((e) => [ids.get(e.fromFacilityId), ids.get(e.toFacilityId) ?? "core", e.resourceId]).sort();
  return "route-" + digest([t.w.s.replayDigest, t.row.id, t.dest.facilityId, entities, hops]);
}

function evaluate(t: Task, value: unknown): IndustrialRouteCheck {
  const { row, w, dest } = t;
  const layout = readLayout(value);
  const graph = topology(t, layout);
  const cost = construction(w, layout.placements, t.target.costLimits);
  const { sources, routes } = trace(t, graph);
  checkContacts(w, graph.cells, layout.links);
  const targetRate = row.perConsumerRate;
  if (targetRate.state !== "known") return { status: "unknown", candidate: null,
    issues: [{ code: "MEASUREMENT_NOT_AVAILABLE", subject: row.id }] };
  const flow = evaluateMiningDelivery(routes, dest.facilityId, receiverLimit(t, graph.cells));
  const { deliveredRate, capacityResources, bottlenecks } = flow;
  const issues: RouteIssue[] = [];
  for (const resource of capacityResources) {
    const { key: k, usableCapacityRate: rate } = resource;
    const position = "position" in k ? k.position : undefined;
    if (rate.state !== "known") issues.push({ code: rate.reasonCodes[0], subject: resource.resourceId, position });
    else if (rate.value <= 0) reject("NO_REMAINING_CAPACITY", resource.resourceId, position);
  }
  if (deliveredRate.state !== "known" && !issues.length) {
    issues.push({ code: deliveredRate.reasonCodes[0], subject: dest.facilityId, position: dest.position });
  }
  if (flow.assigned.some((v) => v.state === "known" && v.value <= 0)) reject("NO_REMAINING_CAPACITY", row.id);
  const status = issues.length ? "unknown" : "valid";
  const targetStatus = status === "unknown" || deliveredRate.state !== "known" ? "unknown"
    : deliveredRate.value + 1e-9 >= targetRate.value ? "met" : "unmet";
  const paths = routes.map(({ path }, i) => ({ ...path, assignedRate: flow.assigned[i] }));
  const candidateId = identity(t, layout);
  const evaluationId = "delivery-" + digest([candidateId, targetRate, w.capacity, w.demand.operatingCondition]);
  const ref = w.demand.ranking;
  const ranking = rankMiningEvaluation({
    evaluationId, feasibility: { status, reasonCodes: [], affectedFacilityIds: [] },
    unknownReasons: issues.map((issue) => ({
      code: issue.code as PlanningReasonCode, fieldPath: issue.subject, evidenceRefs: [w.s.snapshotRef.snapshotId],
    })),
    production: { Qin: deliveredRate }, costs: cost,
    space: { additionalFootprintTiles: { state: "known", value: cost.additionalFootprintTiles, unit: "tile", reasonCodes: [] } },
  }, { ...ref, targetRate: targetRate.value });
  const beltTiles = new Map<string, MiningPoint>();
  for (const path of paths) for (const id of path.transportIds) {
    const p = graph.byName.get(id)!;
    if (p.blockId === "conveyor") {
      beltTiles.delete(id);
      beltTiles.set(id, p.position);
    }
  }
  return { status, issues, candidate: {
    candidateId, fragment: fragment(t, layout), sourceStrategies: [], destination: dest, drills: sources, paths,
    supplyRate: known([...graph.drills.values()].reduce((sum, site) => sum + site.estimatedSupplyRate, 0)),
    deliveredRate, targetRate, targetStatus,
    gapRate: deliveredRate.state !== "known" ? deliveredRate : known(targetStatus === "met" ? 0 : targetRate.value - deliveredRate.value),
    capacityResources, bottlenecks, receiveLimit: flow.receiveLimit ?? null, externalArrival: flow.externalArrival, ...cost, ranking,
    coalRoute: row.resourceId === "item:coal" && status === "valid" ? {
      demandId: row.id, drillIds: sources.map((d) => d.drillId), beltTiles: [...beltTiles.values()], deliveredRate, evidenceRef: evaluationId,
    } : null,
  } };
}

/** 重算独立支路的离线几何及稳态速率，不代替整厂预检、电力核验或实物验收。 */
export function evaluateIndustrialRoute(input: IndustrialRouteRequest, layout: Layout): IndustrialRouteCheck {
  const w = prepare(input);
  return checkRoute(() => {
    const reserved = checkedFragments(w, input.reserved ?? []);
    return againstReserved(task(w, input), layout, reserved);
  });
}

function checkedFragments(w: World, fragments: readonly IndustrialRouteFragment[]) {
  return fragments.map((f) => {
    if (f.snapshotId !== w.s.snapshotRef.snapshotId || f.replayDigest !== w.s.replayDigest) reject("SNAPSHOT_MISMATCH", f.demandId);
    return evaluate(task(w, f), f.layout);
  });
}

/** 只查已选原料支路之间的互斥关系。可合用同一硅炉和交叉器不同轴，不替整厂做组合或排名。 */
function combine(w: World, candidates: IndustrialRouteCandidate[]) {
  const byId = new Map<string, Placement>(), cells = new Map<string, Placement>();
  const targetIds = new Map<string, Set<string>>();
  const axes = new Map<string, Set<string>>(), purposes = new Set<string>();
  const links: Link[] = [];
  let coreRate = 0, coreExternal = 0;
  for (const c of candidates) {
    const { layout, demandId } = c.fragment;
    const targetId = w.demand.sourceDemands.find((d) => d.id === demandId)!.targetId;
    const ids = targetIds.get(targetId) ?? new Set<string>();
    for (const p of layout.placements) ids.add(p.facilityId);
    targetIds.set(targetId, ids);
    const use = demandId + "@" + c.destination.facilityId;
    if (purposes.has(use)) reject("DUPLICATE_DEMAND", use);
    purposes.add(use);
    if (c.destination.kind === "core" && c.deliveredRate.state === "known") {
      coreRate += c.deliveredRate.value;
      if (c.externalArrival.state === "known") coreExternal += c.externalArrival.value;
    }
    for (const r of c.capacityResources) if (r.key.kind === "crossing_axis") {
      const k = key(r.key.position);
      const used = axes.get(k) ?? new Set<string>();
      if (used.has(r.key.axis)) reject("JUNCTION_AXIS_MISMATCH", use, r.key.position);
      used.add(r.key.axis);
      axes.set(k, used);
    }
    for (const p of layout.placements) {
      const { facilityId: id, blockId, position } = p;
      const prior = byId.get(id);
      if (prior && (id === c.destination.facilityId || blockId === "junction") && isDeepStrictEqual(prior, p)) continue;
      if (prior || cells.has(key(position))) {
        if (isDrill(blockId)) reject("DRILL_ALREADY_USED", id, position);
        if (blockId === "conveyor" && c.coalRoute) reject("SHARED_COAL_BELT", id, position);
        reject("SPATIAL_CONFLICT", id, position);
      }
      byId.set(id, p);
      for (const tile of footprintCells(industrialFootprint(position, w.catalog.get(blockId)!.size))) {
        if (cells.has(key(tile))) reject("SPATIAL_CONFLICT", id, tile);
        cells.set(key(tile), p);
      }
    }
    links.push(...layout.links);
  }
  const gate = w.capacity?.core;
  if (gate && coreRate > Math.max(0, gate.nominalRate - Math.max(coreExternal, gate.reservedRate)) + 1e-9) {
    reject("JOINT_CAPACITY_LIMIT", "core");
  }
  const placements = [...byId.values()];
  if (placements.length > 256 || links.length > 1024) reject("LAYOUT_LIMIT_EXCEEDED", "placements/links");
  if (candidates.length > 1) checkContacts(w, cells, links);
  construction(w, placements);
  // 同一产物的多台机器及煤沙支路共享逐线约束。共用的炉体和交叉器在该线内只出现一次。
  for (const target of w.demand.targets) {
    const ids = targetIds.get(target.id);
    if (ids && target.costLimits) construction(w, placements.filter((p) => ids.has(p.facilityId)), target.costLimits);
  }
  return { layout: { placements, links }, axes, cells };
}

function againstReserved(t: Task, value: Layout, reserved: IndustrialRouteCheck[]): IndustrialRouteCheck {
  const current = evaluate(t, value);
  if (!reserved.length) return current;
  const combined = [...reserved, current];
  combine(t.w, combined.flatMap((r) => r.candidate ? [r.candidate] : []));
  if (reserved.some((r) => r.status !== "valid")) return { status: "unknown", candidate: null, issues: reserved.flatMap((r) => r.issues) };
  return current;
}

/** valid 只表明所选支路可共存。allSelectedMet 也只核对这些原料需求，不表示整厂达标。 */
export function checkIndustrialRouteSet(input: IndustrialRouteContext, fragments: readonly IndustrialRouteFragment[]) {
  const w = prepare(input);
  try {
    if (!fragments.length) reject("NO_ROUTES", "fragments");
    const checks = checkedFragments(w, fragments);
    const candidates = checks.flatMap((r) => r.candidate ? [r.candidate] : []);
    const { layout } = combine(w, candidates);
    const issues = checks.flatMap((r) => r.issues);
    const status = checks.every((r) => r.status === "valid") ? "valid" as const : "unknown" as const;
    const allSelectedMet = status === "valid" && candidates.every((c) => c.targetStatus === "met");
    return { status, allSelectedMet, issues, candidates, layout: status === "valid" ? layout : null };
  } catch (e) {
    if (!(e instanceof RouteRejection)) throw e;
    return { status: "invalid" as const, allSelectedMet: false, issues: [e.issue], candidates: [], layout: null };
  }
}

type Candidate = IndustrialRouteCandidate;
type Reservations = ReturnType<typeof combine>;
type Trial = {
  drill: Drill; prior?: Candidate; axis?: "horizontal" | "vertical"; port?: Port; outlet?: MiningPoint; avoid?: MiningPoint;
};

function matchingSites(t: Task, booked: Reservations) {
  const { w, dest, row, target } = t;
  const occupied = new Set([...booked.cells.keys(), ...t.blocked, ...t.junctions, ...footprintCells(dest.footprint).map(key)]);
  return [...w.sites.values()].filter((d) => d.native.resourceId === row.resourceId
    && target.allowedDrillBlockIds.includes(d.native.drillBlockId) && d.outletAvailable
    && d.footprintTiles.every((p) => !occupied.has(key(p))));
}

function occupiedBy(t: Task, prior?: Candidate) {
  const cells = new Map<string, Placement>();
  for (const p of prior?.fragment.layout.placements ?? []) {
    const f = industrialFootprint(p.position, t.w.catalog.get(p.blockId)!.size);
    for (const tile of footprintCells(f)) cells.set(key(tile), p);
  }
  return cells;
}

/** 接入前从端口回查整段公共后缀，任何一处 K、E 或分配量未知都不能用作合流根。 */
function mergePorts(t: Task, prior: Candidate, port?: Port) {
  const gates = new Map(prior.capacityResources.flatMap((r) => "position" in r.key
    ? [[key(r.key.position) + (r.key.kind === "crossing_axis" ? ":" + r.key.axis : ""), r] as const] : []));
  const placements = new Map(prior.fragment.layout.placements.map((p) => [p.facilityId, p]));
  const ports = new Map<string, Port>();
  if (prior.deliveredRate.state !== "known") return ports;
  const limit = prior.receiveLimit;
  if (limit && !spare(limit, prior.deliveredRate)) return ports;
  for (const path of prior.paths) {
    if (port && key(port) !== key(path.receiveTile)) continue;
    let downstream = path.receiveTile;
    for (const id of [...path.transportIds].reverse()) {
      const p = placements.get(id)!;
      const k = key(p.position);
      const horizontal = k === key(downstream) ? !(path.rotation & 1) : downstream.y === p.position.y;
      const gate = gates.get(k + (p.blockId === "junction" ? horizontal ? ":horizontal" : ":vertical" : ""));
      if (!gate || !spare(gate, gate.assignedRate)) break;
      downstream = p.position;
      if (p.blockId === "junction") continue;
      ports.set(k, { ...p.position, rotation: p.rotation, resourceIds: [t.row.resourceId] });
    }
  }
  return ports;
}

function spare(limit: Limit | EvaluationResult["transport"]["capacityResources"][number], assigned: IndustrialRate): boolean {
  const { nominalCapacityRate: k, externalReservedRate: e } = limit;
  if (k.state !== "known" || e.state !== "known" || assigned.state !== "known") return false;
  const remaining = minRemainingCapacity([{ nominalCapacityRate: k, externalReservedRate: e, assignedRate: assigned }]);
  return remaining.state === "known" && remaining.value > 1e-9;
}

function extendRoute(
  t: Task, booked: Reservations, strategy: Strategy, trial: Trial, meter: BudgetMeter,
): Layout | null {
  const { drill, prior, axis, port, outlet } = trial;
  const { dest, w, row } = t;
  const cells = occupiedBy(t, prior);
  if (drill.footprintTiles.some((p) => cells.has(key(p)))) return null;
  const blocked = new Set([...footprintCells(dest.footprint), ...drill.footprintTiles].map(key));
  if (trial.avoid) blocked.add(key(trial.avoid));
  const merges = prior && strategy !== "independent_astar" ? mergePorts(t, prior, port) : new Map<string, Port>();
  const receivers = [...(port ? [port] : dest.ports).filter((p) => !cells.has(key(p))), ...merges.values()];
  const outlets = outlet ? drill.outlets.filter((p) => key(p) === key(outlet)) : drill.outlets;
  const junction = (k: string) => t.junctions.has(k) || booked.axes.has(k) || w.buildings.get(k)?.block === "junction";
  const open = (p: MiningPoint) => {
    const k = key(p);
    if (blocked.has(k) || t.blocked.has(k) || w.queued.has(k)) return false;
    if (cells.has(k)) return merges.has(k);
    if (booked.cells.has(k) && !booked.axes.has(k)) return false;
    const old = w.buildings.get(k);
    if (old) return isTransport(old.block) && old.enabled && old.team === w.s.rules.team
      && !old.cargo?.some((item) => item !== row.resourceId) && (!t.junctions.has(k) || old.block === "junction");
    return w.open(p) && w.catalog.get(junction(k) ? "junction" : "conveyor")!.allowed;
  };
  const otherDrills = new Set<string>();
  for (const p of new Set([...cells.values(), ...booked.cells.values()])) {
    if (!isDrill(p.blockId)) continue;
    const f = industrialFootprint(p.position, w.catalog.get(p.blockId)!.size);
    for (const tile of footprintCells(f)) for (const side of adjacent(tile)) otherDrills.add(key(side));
  }
  let avoided = false;
  const search = (strict: boolean) => findPortRoute(meter, {
    outlets, receivers, resourceId: row.resourceId, reverse: strategy === "shared_trunk_dijkstra", open,
    corridor: axis ? { axis, coordinate: axis === "horizontal" ? drill.native.footprint.maxY + 1 : drill.native.footprint.maxX + 1 } : undefined,
    allows: (p, incoming, outgoing) => {
      const k = key(p);
      const old = w.buildings.get(k);
      if (merges.has(k)) return merges.get(k)!.rotation === outgoing;
      const atDrill = inboundRotation(p, drill.native.footprint);
      if (atDrill >= 0 && incoming !== ((atDrill + 2) & 3) || otherDrills.has(k)) return false;
      const atPlant = inboundRotation(p, dest.footprint);
      if (dest.kind === "plant" && dest.blockId !== "combustion-generator" && atPlant >= 0 && atPlant !== outgoing) return false;
      const blockId = junction(k) ? "junction" : "conveyor";
      const load = protectedLoad(t, p, outgoing);
      const kRate = w.capacity?.profiles.find((v) => v.block === blockId)?.itemsPerSec;
      const external = externalInput(t, { position: p, blockId }, outgoing, cells);
      if (external === "mixed") return false;
      if (strict && (load && kRate !== undefined && load.reservedRate >= kRate || !load && (old || external === "possible"))) {
        avoided = true;
        return false;
      }
      if (junction(k)) {
        if (incoming !== outgoing || booked.axes.get(k)?.has(outgoing & 1 ? "vertical" : "horizontal")) return false;
        if (old?.bufferedByDirection?.[outgoing] || old?.bufferedByDirection?.[(outgoing + 2) & 3]) return false;
        if (atPlant === outgoing && !junctionCanDeliver(t, p)) return false;
      } else if (old && old.rotation !== outgoing) return false;
      return true;
    },
  });
  // 优先绕开旧负荷不明或已经饱和的段；无旁路时仍送评价器给出具体拒绝或未知证据。
  const path = search(true) ?? (avoided && !meter.exhausted ? search(false) : null);
  if (!path) return null;
  const placements: Placement[] = prior ? [...prior.fragment.layout.placements] : dest.placement ? [dest.placement] : [];
  const links = [...(prior?.fragment.layout.links ?? [])];
  let from = drill.facilityId;
  placements.push({ facilityId: from, blockId: drill.native.drillBlockId, resourceId: row.resourceId, position: drill.position, rotation: 0 });
  for (const p of path) {
    const k = key(p);
    const joined = cells.get(k);
    const blockId = junction(k) ? "junction" : "conveyor";
    const id = joined?.facilityId ?? booked.cells.get(k)?.facilityId ?? blockId + "@" + k;
    links.push({ fromFacilityId: from, toFacilityId: id, resourceId: row.resourceId });
    if (joined) return { placements, links };
    placements.push({ facilityId: id, blockId, position: xy(p), rotation: blockId === "junction" ? 0 : p.rotation,
      ...(w.buildings.has(k) && { reusedExisting: true }) });
    from = id;
  }
  links.push({ fromFacilityId: from, toFacilityId: dest.facilityId, resourceId: row.resourceId });
  return { placements, links };
}

type Trials = Generator<Trial, void, Candidate | undefined>;
const distance = (p: MiningPoint, q: MiningPoint) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);

/** 先按接收面和预计组负荷分区。每组从实际钻口出发，合流仅限本组已连通的后缀。 */
function partition(t: Task, drills: Drill[], offset: number) {
  const ports = t.dest.ports;
  const selected = Array.from({ length: Math.min(3, ports.length) }, (_, i) => ports[(offset + i) % ports.length]);
  const groups = selected.map((port) => ({ port, load: 0 }));
  const k = t.w.capacity?.profiles.find((p) => p.block === "conveyor")?.itemsPerSec;
  const assignments = new Map<Drill, Port>();
  for (const drill of drills) {
    const order = groups.map((g) => {
      const length = Math.min(...drill.outlets.map((p) => distance(p, g.port)));
      const load = g.load + drill.estimatedSupplyRate;
      return { g, length, overflow: k === undefined ? 0 : Math.max(0, load - k) };
    }).sort((a, b) => a.overflow - b.overflow || a.g.load - b.g.load || a.length - b.length);
    order[0].g.load += drill.estimatedSupplyRate;
    assignments.set(drill, order[0].g.port);
  }
  return assignments;
}

function* buildGroup(drills: Drill[], axis?: Trial["axis"], assignments?: Map<Drill, Port>): Trials {
  let prior: Candidate | undefined;
  for (const drill of drills) {
    const next: Candidate | undefined = yield { drill, prior, axis, port: assignments?.get(drill) };
    if (next) prior = next;
    if (!prior || prior.targetStatus === "met") break;
  }
}

function* jointTrials(t: Task, sites: Drill[], seeds: Candidate[], trim: () => void): Trials {
  let beam: Array<Candidate | undefined> = [undefined, ...seeds.slice(0, BEAM_WIDTH - 1)];
  if (seeds.length >= BEAM_WIDTH) trim();
  while (beam.length) {
    const children = new Map<string, Candidate>();
    // 各父布局均先试不同矿位，再补第二出料面。限制每层分支总数，给下一台钻头留搜索额度。
    const width = Math.max(2, Math.ceil(BEAM_WIDTH / beam.length));
    for (const prior of beam) {
      const occupied = occupiedBy(t, prior);
      const choices: Drill[] = [];
      for (const drill of sites) {
        if (drill.footprintTiles.some((p) => occupied.has(key(p)))) continue;
        if (choices.length >= width) { trim(); break; }
        choices.push(drill);
      }
      const variants: Trial[] = [];
      for (const drill of choices) {
        const next = yield { drill, prior };
        if (!next) continue;
        if (next.targetStatus !== "met") children.set(next.candidateId, next);
        const path = next.paths.find((p) => p.drillId === drill.facilityId)!;
        const others = drill.outlets.filter((p) => key(p) !== key(path.outlet) && !occupied.has(key(p)));
        others.sort((a, b) => distance(a, t.dest.position) - distance(b, t.dest.position));
        for (const outlet of others) variants.push({ drill, prior, outlet });
        // 单出料面也可能存在不同的通道。暂让出中间格重寻，保留一条能避让后续设施的备选。
        if (!others.length && path.transportIds.length > 2) {
          const mid = path.transportIds[Math.floor(path.transportIds.length / 2)];
          const avoid = next.fragment.layout.placements.find((p) => p.facilityId === mid)!.position;
          if (!occupied.has(key(avoid))) variants.push({ drill, prior, avoid });
        }
      }
      const remaining = Math.max(1, width - choices.length);
      if (variants.length > remaining) trim();
      for (const trial of variants.slice(0, remaining)) {
        const next = yield trial;
        if (next && next.targetStatus !== "met") children.set(next.candidateId, next);
      }
    }
    if (children.size > BEAM_WIDTH) trim();
    beam = [...children.values()].sort((a, b) =>
      (b.deliveredRate.value ?? -1) - (a.deliveredRate.value ?? -1)
      || a.additionalFootprintTiles - b.additionalFootprintTiles || compareMiningScores(a, b)).slice(0, BEAM_WIDTH);
  }
}

function* strategyTrials(t: Task, strategy: Strategy, sites: Drill[], seeds: Candidate[], trim: () => void): Trials {
  const ordered = [...sites].sort((a, b) => {
    const first = strategy === "shared_trunk_dijkstra" || strategy === "partitioned_outlets"
      ? a.outlets.length - b.outlets.length : 0;
    return first || b.estimatedSupplyRate - a.estimatedSupplyRate
      || distance(a.position, t.dest.position) - distance(b.position, t.dest.position)
      || a.facilityId.localeCompare(b.facilityId);
  });
  if (strategy === "joint_beam_search") return yield* jointTrials(t, ordered, seeds, trim);
  if (strategy === "comb_layout") {
    for (const { drills, axis } of industrialCombLayouts(ordered)) {
      yield* buildGroup(drills, axis);
      if (drills.length > 1) yield* buildGroup([...drills].reverse(), axis);
    }
    return;
  }
  // 换首钻保留次优矿区，避免一个被墙封死的高产点阻断其余选择。
  for (let i = 0; i < ordered.length; i++) {
    const drills = [...ordered.slice(i), ...ordered.slice(0, i)];
    yield* buildGroup(drills, undefined, strategy === "partitioned_outlets" ? partition(t, drills, i) : undefined);
  }
  if (strategy === "partitioned_outlets" && ordered.length) {
    // 出口比钻位多时保留单口方案。下游可以让出一处接收面给另一个用途。
    for (const port of t.dest.ports) {
      yield* buildGroup(ordered, undefined, new Map(ordered.map((d) => [d, port])));
    }
  }
}

export interface IndustrialRouteOptions {
  mode?: SchedulingMode;
  budget?: number;
  /** 只允许动态模式借用同快照、同用途、重验通过的完整种子。种子本身不记为联合搜索的新发现。 */
  jointSeeds?: readonly IndustrialRouteFragment[];
}

/** 在忽略方向、钻头占位和限容的更宽图中证明隔断。找到潜在通路或超额均不能证明无解。 */
function separated(t: Task, booked: Reservations, sites: Drill[], meter: BudgetMeter): boolean {
  if (!meter.charge("routeQueries")) return false;
  const seen = new Set([...t.blocked, ...t.w.queued, ...footprintCells(t.dest.footprint).map(key)]);
  const outlets = new Set(sites.flatMap((d) => d.outlets.map(key)));
  const pending = t.dest.ports.map(xy);
  for (const p of pending) {
    const k = key(p);
    if (seen.has(k)) continue;
    seen.add(k);
    if (!meter.charge("graphNodeExpansions")) return false;
    if (!t.w.tiles.has(k) || booked.cells.has(k) && !booked.axes.has(k)) continue;
    const old = t.w.buildings.get(k);
    if (!t.w.open(p) && !(old && isTransport(old.block))) continue;
    if (outlets.has(k)) return false;
    pending.push(...adjacent(p));
  }
  return true;
}

function worker(t: Task, booked: Reservations, reserved: IndustrialRouteCheck[], sites: Drill[], strategy: Strategy,
  jointSeeds: readonly IndustrialRouteFragment[]) {
  const valid = new Map<string, Candidate>();
  const uncertain = new Map<string, Candidate>();
  const issues = new Map<string, RouteIssue>();
  const seeds: Candidate[] = [];
  let seedChecks = 0;
  let beamTrimmed = false;
  const trials = strategyTrials(t, strategy, sites, seeds, () => { beamTrimmed = true; });
  let step: IteratorResult<Trial, void> | undefined;
  const record = (issue: RouteIssue) => {
    if (!issues.has(issue.code)) issues.set(issue.code, issue);
  };
  function run(meter: BudgetMeter) {
    if (strategy === "joint_beam_search") {
      while (seedChecks < jointSeeds.length) {
        if (!meter.charge("candidateChecks")) return { bestScore: null, canExpand: true };
        const seed = jointSeeds[seedChecks];
        seedChecks++;
        const result = checkRoute(() => {
          if (seed.snapshotId !== t.w.s.snapshotRef.snapshotId || seed.replayDigest !== t.w.s.replayDigest
            || seed.demandId !== t.row.id || (seed.consumerIndex ?? 0) !== t.index
            || !isDeepStrictEqual(seed.receiver, t.dest.placement)) reject("SEED_MISMATCH", seed.demandId);
          return againstReserved(t, seed.layout, reserved);
        });
        result.issues.forEach(record);
        if (result.status === "valid" && result.candidate && meter.charge("memoryBytes", Buffer.byteLength(JSON.stringify(result.candidate)))) {
          seeds.push(result.candidate);
        }
      }
    }
    step ??= trials.next();
    while (!step.done && !meter.exhausted) {
      const trial = step.value;
      if (!meter.charge(strategy === "joint_beam_search" ? "beamStatesExpanded" : "graphNodeExpansions")) break;
      const layout = extendRoute(t, booked, strategy, trial, meter);
      if (meter.exhausted) break;
      let next: Candidate | undefined;
      if (!layout) record({ code: "NO_ROUTE_FOUND", subject: trial.drill.facilityId, position: trial.drill.position });
      else {
        if (!meter.charge("candidateChecks")) break;
        const result = checkRoute(() => againstReserved(t, layout, reserved));
        result.issues.forEach(record);
        const c = result.candidate;
        if (c) {
          const pool = result.status === "valid" ? valid : uncertain;
          c.sourceStrategies = [strategy];
          if (!pool.has(c.candidateId) && !seeds.some((s) => s.candidateId === c.candidateId)) {
            if (!meter.charge("memoryBytes", Buffer.byteLength(JSON.stringify(c))) || !meter.charge("candidateCount")) break;
            pool.set(c.candidateId, c);
          }
          if (result.status === "valid") next = c;
        }
      }
      step = trials.next(next);
    }
    if (step.done && strategy === "independent_astar" && sites.length && !valid.size && !uncertain.size
      && separated(t, booked, sites, meter)) record({ code: "DISCONNECTED_REGION", subject: t.row.id });
    const best = [...valid.values()].sort(compareMiningScores)[0];
    return { bestScore: best?.ranking.score ?? null, canExpand: !step.done || meter.exhausted };
  }
  return { valid, uncertain, issues, run, trimmed: () => beamTrimmed, seedIds: () => seeds.map((s) => s.candidateId),
    seedChecks: () => seedChecks };
}

function addCandidates(all: Map<string, Candidate>, entries: Iterable<Candidate>) {
  for (const c of entries) {
    const prior = all.get(c.candidateId);
    if (prior) prior.sourceStrategies.push(...c.sourceStrategies);
    else all.set(c.candidateId, { ...c, sourceStrategies: [...c.sourceStrategies] });
  }
}

/** 单个厂址不合格时保留局部拒绝，方便调用方换址。不吞掉快照、需求或计量合同错误。 */
function prepareSearch(w: World, input: IndustrialRouteRequest) {
  try {
    const reserved = checkedFragments(w, input.reserved ?? []);
    const booked = combine(w, reserved.flatMap((r) => r.candidate ? [r.candidate] : []));
    const t = task(w, input);
    if (reserved.some((r) => r.status !== "valid")) {
      return { status: "UNKNOWN" as const, issues: reserved.flatMap((r) => r.issues) };
    }
    const sites = matchingSites(t, booked);
    if (!sites.length) return { status: "INFEASIBLE" as const, issues: [{ code: "NO_DRILL_SITE", subject: t.row.id }] };
    return { status: "READY" as const, issues: [], t, reserved, booked, sites };
  } catch (e) {
    if (!(e instanceof RouteRejection)) throw e;
    const blocked = ["SPATIAL_CONFLICT", "PORT_REJECTED", "BLOCK_NOT_ALLOWED"].includes(e.issue.code);
    return { status: blocked ? "INFEASIBLE" as const : "INVALID" as const, issues: [e.issue] };
  }
}

/** 同一份已重放快照、一个用途和一个真实接收实体。保留不同钻位/端口供整厂试排，不做施工决定。 */
export function planIndustrialRoutes(input: IndustrialRouteRequest, options: IndustrialRouteOptions = {}) {
  const w = prepare(input);
  const mode = options.mode ?? "fair_benchmark";
  const budget = options.budget ?? 300;
  if (mode === "fair_benchmark" && options.jointSeeds?.length) throw new RangeError("固定对照禁止跨策略热启动");
  const start = prepareSearch(w, input);
  const workers = new Map<Strategy, ReturnType<typeof worker>>();
  const issues = new Map<string, RouteIssue>(start.issues.map((i) => [i.code, i]));
  const ledger = scheduleIndustrialStrategies(budget, mode, (strategy, meter) => {
    if (start.status !== "READY") return { bestScore: null, canExpand: false };
    let search = workers.get(strategy);
    if (!search) {
      search = worker(start.t, start.booked, start.reserved, start.sites, strategy, options.jointSeeds ?? []);
      workers.set(strategy, search);
    }
    return search.run(meter);
  });
  const valid = new Map<string, Candidate>(), unknowns = new Map<string, Candidate>();
  const strategyStats = ledger.map((entry) => {
    const search = entry.strategy === "bridge_lattice" ? undefined : workers.get(entry.strategy);
    const own = [...(search?.valid.values() ?? [])].sort(compareMiningScores);
    if (search) {
      addCandidates(valid, own);
      addCandidates(unknowns, search.uncertain.values());
      for (const [code, issue] of search.issues) if (!issues.has(code)) issues.set(code, issue);
    }
    const excluded = entry.strategy === "bridge_lattice";
    const status = excluded ? "RULE_EXCLUDED" : !search ? start.status : entry.truncatedBy.length ? "BUDGET_EXHAUSTED"
      : search.trimmed() ? "PARTIAL" : own.length ? "COMPLETED" : search.uncertain.size ? "UNKNOWN" : "NO_COMPLETE_CANDIDATE";
    return { ...entry, status, reasonCodes: excluded ? ["TRANSPORT_NOT_ALLOWED"] : [...(search?.issues ?? issues).keys()],
      validCount: own.length, metCount: own.filter((c) => c.targetStatus === "met").length,
      unknownCount: search?.uncertain.size ?? 0, unscoredValidCount: own.filter((c) => c.ranking.status === "unscored").length,
      bestCandidateId: own.find((c) => c.ranking.status === "scored")?.candidateId ?? null,
      beamWidthTruncated: search?.trimmed() ?? false, seedIds: search?.seedIds() ?? [], seedChecks: search?.seedChecks() ?? 0 };
  });
  const alternatives = [...valid.values()].sort(compareMiningScores);
  const meetsDemand = alternatives.some((c) => c.targetStatus === "met");
  const exhausted = strategyStats.some((s) => s.truncatedBy.length);
  const status = start.status !== "READY" ? start.status : exhausted ? "BUDGET_EXHAUSTED"
    : issues.has("DISCONNECTED_REGION") ? "INFEASIBLE" : meetsDemand ? "FEASIBLE"
    : unknowns.size || start.t.row.perConsumerRate.state !== "known" ? "UNKNOWN" : "PARTIAL";
  return {
    scope: "mining_routes_only" as const, snapshotId: w.s.snapshotRef.snapshotId, replayDigest: w.s.replayDigest,
    demandId: input.demandId, mode, budget, status, meetsDemand, issues: [...issues.values()], strategyStats,
    alternatives, unknownCandidates: [...unknowns.values()], bestCandidate: alternatives.find((c) => c.ranking.status === "scored") ?? null,
  };
}

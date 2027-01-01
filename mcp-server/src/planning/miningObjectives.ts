import { isDeepStrictEqual } from "node:util";
import { calculateDryMiningRate } from "@mindustrymcp/planning-core";
import { z } from "zod";
import { PhysicalFeasibilitySchema, RateMeasurementSchema, SnapshotRefSchema } from "./contracts.js";
import {
  INDUSTRIAL_ACCEPTANCE, IndustrialDrillSupplySchema, IndustrialOreSchema, miningDataSchema,
  type MiningObjectiveRequest, type WholeClusterRequest,
} from "./industrialContracts.js";
import { resolveMiningObjective, type MiningObjective } from "./industrialDemand.js";
import { footprintCells, industrialFootprint } from "./spatialCandidates.js";

const text = z.string().min(1).refine((s) => s === s.trim());
const items = z.number().int().safe().nonnegative();
const positiveInt = items.positive();
const point = z.object({ x: items, y: items }).strict();
const material = z.string().regex(/^item:[^\s:]+$/);
const maxViewTiles = 16384;
const assignedIds = miningDataSchema(z.array(text));
const distinct = (ids: string[]) => new Set(ids).size === ids.length;
const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
type Point = z.infer<typeof point>;
const key = ({ x, y }: Point) => `${x},${y}`;

// 只消费经上游核对过的同一冻结域投影。native 是原生主导矿及有效格，不由候选指定或按多数猜测。
const site = point.extend({
  drillId: text, drillBlockId: IndustrialDrillSupplySchema.shape.drillBlockId, size: positiveInt.max(Math.sqrt(maxViewTiles)),
  native: IndustrialDrillSupplySchema.omit({ drillId: true, demandId: true, drillBlockId: true }).extend({
    effectiveOreCount: positiveInt, evidenceRef: text,
  }).nullable(),
});
const viewSchema = miningDataSchema(z.object({
  snapshotRef: SnapshotRefSchema, freezeId: text, worldWidth: positiveInt, worldHeight: positiveInt,
  bounds: point.extend({ width: positiveInt, height: positiveInt }), regionTruncated: z.literal(false),
  tiles: z.array(point.extend({
    oreName: z.string().regex(/^[^\s:]+$/).nullable(), oreHardness: items.nullable(),
  })).max(maxViewTiles),
  drillSites: z.array(site)
    .refine((sites) => distinct(sites.map((d) => d.drillId)), "重复钻位标识")
    .refine((sites) => distinct(sites.map((d) => d.drillBlockId + "@" + key(d))), "重复原生钻位")
    .refine((sites) => {
      const sizes = new Map(sites.map((d) => [d.drillBlockId, d.size]));
      return sites.every((d) => d.size === sizes.get(d.drillBlockId));
    }, "同一方块的原生尺寸不一致"),
}).strict());
export type MiningClusterView = z.infer<typeof viewSchema>;
type Site = MiningClusterView["drillSites"][number];
type Tile = MiningClusterView["tiles"][number];
type WholeObjective = Extract<MiningObjective, { kind: "whole_cluster" }>;

// 按快照中可往返的十进制值解释原生参数和容量。分数只在本次计算中使用，不写入回包。
type Fraction = { n: bigint; d: bigint };
type DrillSupply = { supplyRate: number; exact: Fraction };
const zero: Fraction = { n: 0n, d: 1n };

function decimal(value: number): Fraction {
  if (Number.isSafeInteger(value)) return { n: BigInt(value), d: 1n };
  const [mantissa, exponent = "0"] = String(value).split("e");
  const [whole, digits = ""] = mantissa.split(".");
  const n = BigInt(whole + digits);
  const scale = digits.length - Number(exponent);
  return scale > 0 ? { n, d: 10n ** BigInt(scale) } : { n: n * 10n ** BigInt(-scale), d: 1n };
}

function add(a: Fraction, b: Fraction): Fraction {
  if (a.d === b.d) return { n: a.n + b.n, d: a.d };
  // 取分母的最小公倍数，重复累加同类钻头时分母不会逐次相乘。
  let x = a.d, y = b.d;
  while (y) [x, y] = [y, x % y];
  const left = b.d / x, right = a.d / x;
  return { n: a.n * left + b.n * right, d: a.d * left };
}

function compare(a: Fraction, b: Fraction): number {
  const diff = a.n * b.d - b.n * a.d;
  return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}

function exactDryRate(native: NonNullable<Site["native"]>): Fraction {
  const multiplier = decimal(native.nativeMultiplier);
  const penalty = decimal(native.hardnessTicksPerHardness);
  // 硬度和格数已经与每个有效格的整数证据核对。
  const ticks = add(decimal(native.baseTicks), { n: penalty.n * BigInt(native.hardness), d: penalty.d });
  const cellsPerSecond = BigInt(INDUSTRIAL_ACCEPTANCE.ticksPerSecond * native.effectiveOreCount);
  return { n: cellsPerSecond * multiplier.n * ticks.d, d: multiplier.d * ticks.n };
}

function displayRate({ n, d }: Fraction): number {
  if (n <= Number.MAX_SAFE_INTEGER && d <= Number.MAX_SAFE_INTEGER) return Number(n) / Number(d);
  // 大分子和大分母分别转浮点可能双重舍入或同时溢出。对商只做一次二进制舍入，正中取偶。
  const gap = n.toString(2).length - d.toString(2).length;
  const below = gap >= 0 ? n < (d << BigInt(gap)) : (n << BigInt(-gap)) < d;
  const shift = Math.max(-1074, gap - (below ? 1 : 0) - 52);
  const numerator = n << BigInt(Math.max(0, -shift));
  const denominator = d << BigInt(Math.max(0, shift));
  const q = numerator / denominator, twiceRemainder = 2n * (numerator % denominator);
  const roundUp = twiceRemainder > denominator || (twiceRemainder === denominator && q % 2n !== 0n);
  return Number(roundUp ? q + 1n : q) * 2 ** shift;
}

/** 先核整幅矩形，再从种子扩展。扫到视图外不能认作空地，只有超出真实世界才停止。 */
function clusterTiles(objective: MiningObjective, view: MiningClusterView) {
  const { worldWidth, worldHeight, bounds: b } = view;
  if (!isDeepStrictEqual(view.snapshotRef, objective.snapshotRef)) throw new RangeError("矿区快照不符");
  if (b.x > worldWidth - b.width || b.y > worldHeight - b.height || view.tiles.length !== b.width * b.height) {
    throw new RangeError("矿区范围不完整");
  }
  const tiles = new Map<string, Tile>();
  for (const tile of view.tiles) {
    if (tile.x < b.x || tile.x >= b.x + b.width || tile.y < b.y || tile.y >= b.y + b.height
      || tiles.has(key(tile)) || (tile.oreName === null) !== (tile.oreHardness === null)) {
      throw new RangeError(`矿区格重复、越界或证据不全 ${key(tile)}`);
    }
    tiles.set(key(tile), tile);
  }
  const isOre = (tile: Tile) => tile.oreName !== null && "item:" + tile.oreName === objective.resourceId;
  const seed = tiles.get(key(objective.seedTile));
  if (!seed || !isOre(seed)) throw new RangeError("种子不在指定矿种上");
  const cluster = new Set([key(seed)]);
  const oreTiles = [objective.seedTile];
  for (const { x, y } of oreTiles) {
    for (const p of [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }]) {
      if (p.x < 0 || p.x >= worldWidth || p.y < 0 || p.y >= worldHeight || cluster.has(key(p))) continue;
      const tile = tiles.get(key(p));
      if (!tile) throw new RangeError(`矿簇邻域被截断 ${key(p)}`);
      if (isOre(tile)) {
        cluster.add(key(p));
        oreTiles.push(p);
      }
    }
  }
  return { tiles, isOre, cluster, oreTiles };
}

function prepareCluster(objective: MiningObjective, input: MiningClusterView, assigned: readonly string[]) {
  const view = viewSchema.parse(input);
  const { tiles, isOre, cluster, oreTiles } = clusterTiles(objective, view);
  const drillSupplies = new Map<string, DrillSupply>();
  const occupied = new Set<string>();
  const sites = new Map(view.drillSites.map((d) => [d.drillId, d]));
  for (const id of assigned) {
    const drill = sites.get(id);
    if (!drill) throw new RangeError(`已分配的钻头不在快照内 ${id}`);
    const f = industrialFootprint(drill, drill.size);
    if (f.minX < 0 || f.minY < 0 || f.maxX >= view.worldWidth || f.maxY >= view.worldHeight) {
      throw new RangeError(`已分配钻位越界 ${id}`);
    }
    for (const p of footprintCells(f)) {
      if (occupied.has(key(p))) throw new RangeError(`钻源重复分配 ${id}`);
      occupied.add(key(p));
    }
  }

  function check(drill: Site) {
    const { drillId, drillBlockId, native } = drill;
    const reject = (reasonCode: string, status: "invalid" | "unknown" = "invalid") => ({ drillId, status, reasonCode });
    if (!objective.allowedDrillBlockIds.includes(drillBlockId)) return reject("DRILL_NOT_ALLOWED");
    if (!native) return reject("NATIVE_ORE_UNKNOWN", "unknown");
    if (native.resourceId !== objective.resourceId) return reject("ORE_MISMATCH");
    const f = industrialFootprint(drill, drill.size);
    if (f.minX < 0 || f.minY < 0 || f.maxX >= view.worldWidth || f.maxY >= view.worldHeight) return reject("OUTSIDE_WORLD");
    const b = view.bounds;
    if (Math.max(0, f.minX - 1) < b.x || Math.max(0, f.minY - 1) < b.y
      || Math.min(view.worldWidth - 1, f.maxX + 1) >= b.x + b.width
      || Math.min(view.worldHeight - 1, f.maxY + 1) >= b.y + b.height) return reject("SCAN_TRUNCATED", "unknown");
    const footprint = footprintCells(f);
    if (footprint.some((p) => occupied.has(key(p)))) return reject("SOURCE_ALREADY_ASSIGNED");
    const effectiveOreTiles = footprint.filter((p) => isOre(tiles.get(key(p))!));
    const reported = new Set(native.effectiveOreTiles.map(key));
    if (reported.size !== native.effectiveOreTiles.length || reported.size !== native.effectiveOreCount
      || reported.size !== effectiveOreTiles.length
      || effectiveOreTiles.some((p) => !reported.has(key(p)) || tiles.get(key(p))!.oreHardness !== native.hardness)) {
      return reject("NATIVE_ORE_MISMATCH");
    }
    if (effectiveOreTiles.some((p) => !cluster.has(key(p)))) return reject("OUTSIDE_CLUSTER");
    const supplyRate = calculateDryMiningRate(effectiveOreTiles.length, native.nativeMultiplier,
      native.baseTicks, native.hardnessTicksPerHardness, native.hardness);
    if (supplyRate === null || supplyRate <= 0) return reject("MINING_RATE_UNKNOWN", "unknown");
    drillSupplies.set(drillId, { supplyRate, exact: exactDryRate(native) });
    return { drillId, drillBlockId, position: { x: drill.x, y: drill.y }, footprint, effectiveOreTiles,
      supplyRate, evidenceRef: native.evidenceRef };
  }

  const eligibleDrills = [], rejectedDrills = [];
  for (const drill of view.drillSites.sort((a, b) => byId(a.drillId, b.drillId))) {
    const result = check(drill);
    if ("reasonCode" in result) rejectedDrills.push(result);
    else eligibleDrills.push(result);
  }
  return { cluster: { freezeId: view.freezeId, oreTiles, eligibleDrills, rejectedDrills }, drillSupplies };
}

/** 筛钻可独立用于定额、供厂和整矿。已分给其他用途的实体和重叠钻位都不再参与。 */
export function selectMiningCluster(request: MiningObjectiveRequest, view: MiningClusterView, assignedDrillIds: readonly string[] = []) {
  return prepareCluster(resolveMiningObjective(request), view, assignedIds.parse(assignedDrillIds)).cluster;
}

export type MiningCluster = ReturnType<typeof selectMiningCluster>;

const rate = z.number().finite().nonnegative();
const capacity = z.object({
  nominalRate: rate, reservedRate: rate, unit: z.literal("item/s"), evidenceRef: text,
}).strict().nullable();
const forecast = z.object({ upperBound: items, coveredTicks: positiveInt, evidenceRef: text }).strict().nullable();
const core = z.object({
  snapshotId: text, freezeId: text, coreFacilityId: text, poolId: text, resourceId: IndustrialOreSchema,
  receivePorts: z.array(z.object({ receivePortId: text, capacity }).strict())
    .refine((ports) => distinct(ports.map((p) => p.receivePortId)), "重复核心入口"),
  capacity, storageCapacity: items.nullable(), inventory: z.record(material, items.nullable()), existingInbound: forecast,
}).strict();

// 布线评价器须在同一候选上联合核算所有段、轴和既有占用，按唯一钻源提供可证送达量。
// 合法性证明须覆盖完整布局和建材总账。空数组仅表示已证零耗用，证据缺失传 null。
const candidate = z.object({
  candidateId: text, requestId: text, snapshotId: text, freezeId: text,
  drillIds: z.array(text).min(1).max(1024),
  legality: z.object({ status: PhysicalFeasibilitySchema, evidenceRef: text }).strict().nullable(),
  newConstruction: z.array(z.object({ materialId: material, amount: items, unit: z.literal("item") }).strict())
    .refine((costs) => distinct(costs.map((c) => c.materialId)), "重复材料用量").nullable(),
  additionalFootprintTiles: items.nullable(),
  transport: z.object({
    candidateId: text, snapshotId: text, freezeId: text, basis: z.literal("joint_capacity_after_reservations"),
    coreFacilityId: text, resourceId: IndustrialOreSchema, poolId: text, evidenceRef: text,
    sources: z.array(z.object({ drillId: text, receivePortId: text, deliveredRate: RateMeasurementSchema }).strict()).max(1024),
  }).strict().nullable(),
  plannedInbound: forecast,
}).strict();

const roundSchema = miningDataSchema(z.object({
  core, candidates: z.array(candidate).refine((rows) => distinct(rows.map((c) => c.candidateId)), "重复候选标识"),
  assignedDrillIds: assignedIds,
  search: z.object({ stopReason: z.enum(["no_extension", "budget_exhausted", "beam_limit", "region_limit"]) }).strict(),
  reservations: z.array(z.object({
    position: point, reason: z.enum(["hard_constraint", "evidence_missing", "budget_exhausted"]),
    potentialRate: RateMeasurementSchema,
  }).strict()).refine((rows) => distinct(rows.map((r) => key(r.position))), "重复预留坐标"),
}).strict());

export type WholeClusterRound = z.infer<typeof roundSchema>;
export type WholeClusterCandidate = WholeClusterRound["candidates"][number];
type Core = WholeClusterRound["core"];
type Issues = { invalid: Set<string>; unknown: Set<string> };
type Status = z.infer<typeof PhysicalFeasibilitySchema>;

/** 同一物料同一池的整窗上界。未证消费不抵扣，有限期余量也不能证明长期持续接收。 */
function inventoryWindow(mode: "exact" | "frame", pool: Core, planned: WholeClusterCandidate["plannedInbound"],
  supplyRate: Fraction | null) {
  const { warmupTicks, windowCount, windowTicks, ticksPerSecond } = INDUSTRIAL_ACCEPTANCE;
  const requiredTicks = warmupTicks + windowCount * windowTicks + (mode === "frame" ? (windowCount + 1) * 6 : 0);
  const { storageCapacity, existingInbound: existing } = pool;
  const stock = pool.inventory[pool.resourceId];
  const remaining = storageCapacity === null || stock == null ? null : storageCapacity - stock;
  const result = (status: Status, reasonCode: string | null, inboundUpperBound: number | null = null) =>
    ({ status, reasonCode, remaining, requiredTicks, inboundUpperBound });
  if (remaining !== null && remaining <= 0) return result("invalid", "CORE_FULL");
  if (!planned || !existing || planned.coveredTicks < requiredTicks || existing.coveredTicks < requiredTicks
    || remaining === null || supplyRate === null) return result("unknown", "INVENTORY_WINDOW_UNKNOWN");
  // 件数上界是整数，交叉相乘等价于先按整窗向上取整，不对单钻或秒数提前舍入。
  if (BigInt(planned.upperBound) * supplyRate.d * BigInt(ticksPerSecond) < supplyRate.n * BigInt(requiredTicks)) {
    return result("invalid", "INBOUND_BOUND_INCONSISTENT");
  }
  const total = planned.upperBound + existing.upperBound;
  if (!Number.isSafeInteger(total)) return result("invalid", "INVENTORY_MARGIN_INSUFFICIENT");
  return total < remaining ? result("valid", null, total) : result("invalid", "INVENTORY_MARGIN_INSUFFICIENT", total);
}

function checkTransport(c: WholeClusterCandidate, pool: Core, supplies: Map<string, DrillSupply>, total: Fraction, issues: Issues) {
  const proof = c.transport;
  if (!proof) {
    issues.unknown.add("CAPACITY_UNKNOWN");
    return;
  }
  const { sources } = proof;
  const ids = new Set(c.drillIds);
  if (proof.candidateId !== c.candidateId || proof.snapshotId !== c.snapshotId || proof.freezeId !== c.freezeId
    || proof.coreFacilityId !== pool.coreFacilityId || proof.resourceId !== pool.resourceId || proof.poolId !== pool.poolId
    || sources.length !== ids.size || !distinct(sources.map((s) => s.drillId)) || sources.some((s) => !ids.has(s.drillId))) {
    issues.invalid.add("DELIVERY_MISMATCH");
    return;
  }
  const check = (load: Fraction, limit: Core["capacity"]) => {
    if (!limit) issues.unknown.add("CORE_RECEIVE_UNKNOWN");
    else if (compare(add(load, decimal(limit.reservedRate)), decimal(limit.nominalRate)) > 0) {
      issues.invalid.add("DESTINATION_CAPACITY_EXCEEDED");
    }
  };
  const byPort = new Map<string, Fraction>();
  for (const { drillId, receivePortId, deliveredRate } of [...sources].sort((a, b) => byId(a.drillId, b.drillId))) {
    const supply = supplies.get(drillId);
    if (supply === undefined) continue;
    // 对比限流前整钻干采供给，不能以总送达量或各钻都分到正数代替。
    if (deliveredRate.state !== "known") issues.unknown.add(deliveredRate.reasonCodes[0]);
    else if (deliveredRate.value !== supply.supplyRate) issues.invalid.add("FULL_SUPPLY_MISMATCH");
    byPort.set(receivePortId, add(byPort.get(receivePortId) ?? zero, supply.exact));
  }
  for (const [id, load] of byPort) {
    const port = pool.receivePorts.find((p) => p.receivePortId === id);
    if (!port) issues.invalid.add("PORT_MISMATCH");
    else check(load, port.capacity);
  }
  check(total, pool.capacity);
}

/** 先逐项验库存和硬上限。整轮固定正预算集合，已知未用计零，已用但无正参照不能降为零分。 */
function constructionCost(c: WholeClusterCandidate, pool: Core, ref: WholeObjective["ranking"], issues: Issues) {
  const amounts = new Map(c.newConstruction?.map((m) => [m.materialId, m.amount]));
  const area = c.additionalFootprintTiles;
  if (!c.newConstruction || area === null) issues.unknown.add("CONSTRUCTION_UNKNOWN");
  const missing = [];
  const ratios = [];
  for (const [id, amount] of amounts) {
    if (amount === 0) continue;
    const stock = pool.inventory[id];
    if (stock == null) issues.unknown.add("MATERIAL_STOCK_UNKNOWN");
    else if (amount > stock) issues.invalid.add("MATERIAL_STOCK_INSUFFICIENT");
    const limit = ref.materialBudgets.find((budget) => budget.materialId === id)?.limit;
    if (limit?.kind !== "bounded") missing.push("MATERIAL_REFERENCE_MISSING");
    else if (amount > limit.value) issues.invalid.add("MATERIAL_BUDGET_EXCEEDED");
  }
  for (const { materialId, limit } of ref.materialBudgets) {
    if (limit.kind === "bounded" && limit.value > 0) ratios.push((amounts.get(materialId) ?? 0) / limit.value);
  }
  const maxArea = ref.maxAdditionalFootprintTiles;
  if (maxArea.kind === "unbounded") missing.push("AREA_REFERENCE_MISSING");
  else if (area !== null && area > maxArea.value) issues.invalid.add("SPATIAL_CONFLICT");
  if (missing.length || issues.unknown.size || issues.invalid.size || area === null || maxArea.kind !== "bounded") {
    return { materialCostComponent: null, areaComponent: null, cost: null, missing: [...new Set(missing)] };
  }
  // 复用达标 J 的两个成本项。旧评分入口必须提供正定额，不能为整矿编造目标。
  const mean = ratios.length ? ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length : 0;
  const materialCostComponent = 0.7 * ratios.reduce((max, value) => Math.max(max, value), 0) + 0.3 * mean;
  const areaComponent = maxArea.value === 0 ? 0 : area / maxArea.value;
  const cost = 0.6 * materialCostComponent ** 2 + 0.3 * areaComponent ** 2;
  return { materialCostComponent, areaComponent, cost, missing };
}

export interface WholeClusterRankKey {
  candidateId: string;
  fullSupplyRate: number;
  coveredOreTiles: number;
  cost: number;
}

type ScoredCandidate = { key: WholeClusterRankKey; exact: Fraction };

function compareWhole(a: ScoredCandidate, b: ScoredCandidate): number {
  return compare(b.exact, a.exact) || b.key.coveredOreTiles - a.key.coveredOreTiles
    || a.key.cost - b.key.cost || byId(a.key.candidateId, b.key.candidateId);
}

/** 一次只处理一个目标、冻结和预算。仅返回已证候选及限制原因，不把搜索终态当作全局最优或施工许可。 */
export function rankWholeClusterCandidates(request: WholeClusterRequest, view: MiningClusterView, input: WholeClusterRound) {
  const objective = resolveMiningObjective(request);
  if (objective.kind !== "whole_cluster") throw new RangeError("定额与整矿不能混榜");
  const { core, candidates, assignedDrillIds, search, reservations } = roundSchema.parse(input);
  const { cluster, drillSupplies } = prepareCluster(objective, view, assignedDrillIds);
  if (core.snapshotId !== objective.snapshotRef.snapshotId || core.freezeId !== cluster.freezeId
    || core.coreFacilityId !== objective.coreFacilityId || core.resourceId !== objective.resourceId) {
    throw new RangeError("核心库存与采矿目标或冻结不符");
  }
  const eligible = new Map(cluster.eligibleDrills.map((d) => [d.drillId, d]));
  const rejected = new Map(cluster.rejectedDrills.map((d) => [d.drillId, d]));
  const scored: ScoredCandidate[] = [];
  const evaluations = candidates.map((c) => {
    const { candidateId } = c;
    const issues: Issues = { invalid: new Set(), unknown: new Set() };
    if (c.requestId !== objective.requestId || c.freezeId !== cluster.freezeId || c.snapshotId !== core.snapshotId) {
      issues.invalid.add("CANDIDATE_SCOPE_MISMATCH");
    }
    if (c.legality?.status === "invalid") issues.invalid.add("ILLEGAL_LAYOUT");
    else if (c.legality?.status !== "valid") issues.unknown.add("PLACEMENT_UNKNOWN");
    const supplies = new Map<string, DrillSupply>();
    const covered = new Set<string>(), occupied = new Set<string>();
    for (const id of [...c.drillIds].sort(byId)) {
      const drill = eligible.get(id);
      if (!drill) {
        const rejection = rejected.get(id);
        issues[rejection?.status ?? "invalid"].add(rejection?.reasonCode ?? "DRILL_NOT_IN_VIEW");
        continue;
      }
      if (supplies.has(id)) issues.invalid.add("DUPLICATE_SOURCE");
      supplies.set(id, drillSupplies.get(id)!);
      for (const tile of drill.footprint) {
        if (occupied.has(key(tile))) issues.invalid.add("SPATIAL_CONFLICT");
        occupied.add(key(tile));
      }
      for (const tile of drill.effectiveOreTiles) covered.add(key(tile));
    }
    const coveredOreTiles = covered.size;
    if (c.additionalFootprintTiles !== null && occupied.size > c.additionalFootprintTiles) {
      issues.invalid.add("FOOTPRINT_UNDERREPORTED");
    }
    const total = [...supplies.values()].reduce((sum, supply) => add(sum, supply.exact), zero);
    const displayed = displayRate(total);
    if (!Number.isFinite(displayed)) issues.unknown.add("MINING_RATE_UNKNOWN");
    const supplyRate = supplies.size === c.drillIds.length && !issues.invalid.has("SPATIAL_CONFLICT")
      && Number.isFinite(displayed) ? displayed : null;
    checkTransport(c, core, supplies, total, issues);
    const inventory = inventoryWindow(objective.windowMode, core, c.plannedInbound, supplyRate === null ? null : total);
    if (inventory.status !== "valid") issues[inventory.status].add(inventory.reasonCode!);
    const { missing, ...costs } = constructionCost(c, core, objective.ranking, issues);
    const status: Status = issues.invalid.size ? "invalid" : issues.unknown.size ? "unknown" : "valid";
    const fullSupplyRate = status === "valid" ? supplyRate : null;
    const reasonCodes = [...issues.invalid, ...issues.unknown];
    const physical = { status, reasonCodes, supplyRate, fullSupplyRate, coveredOreTiles, inventory };
    const { profileId, profileVersion } = objective.ranking;
    const ranking = fullSupplyRate !== null && costs.cost !== null ? {
      profileId, profileVersion, status: "scored" as const, ...costs,
      key: { candidateId, fullSupplyRate, coveredOreTiles, cost: costs.cost }, reasonCodes: [] as string[],
    } : {
      profileId, profileVersion, status: status === "valid" ? "unscored" as const : "excluded" as const,
      materialCostComponent: null, areaComponent: null, cost: null, key: null,
      reasonCodes: status === "valid" ? missing : reasonCodes,
    };
    if (ranking.key) scored.push({ key: ranking.key, exact: total });
    return { candidateId, evidence: c, physical, ranking };
  });
  const ranked = scored.sort(compareWhole).map((s) => s.key);
  const bestCandidateId = ranked.at(0)?.candidateId ?? null;
  const selected = candidates.find((c) => c.candidateId === bestCandidateId);
  const used = new Set(selected?.drillIds.flatMap((id) => eligible.get(id)!.footprint.map(key)));
  const b = view.bounds;
  for (const { position: p } of reservations) {
    if (used.has(key(p)) || p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) {
      throw new RangeError(`预留坐标已用于采矿或越界 ${key(p)}`);
    }
  }
  return { objective, cluster, core, evaluations, ranked, bestCandidateId, search, reservations };
}

export type WholeClusterResult = ReturnType<typeof rankWholeClusterCandidates>;

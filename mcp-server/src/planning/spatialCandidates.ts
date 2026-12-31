import { calculateDryMiningRate } from "@mindustrymcp/planning-core";
import type { BridgePlanningOperation, BridgePlanningSnapshot, IndustrialPlanningSnapshot } from "./bridgePlanningClient.js";
import type {
  BridgePairCandidate,
  DrillPositionCandidate,
  EdgeOutletCandidate,
  GridDirection,
  LogisticsSnapshotDto,
} from "./logisticsCandidates.js";
import type { MiningBlockFact, MiningDrillFact, MiningPoint, MiningSnapshotDto } from "./miningEvaluator.js";

export type SpatialCandidateStatus = "FEASIBLE" | "INFEASIBLE" | "UNKNOWN";
export type SpatialLayoutStrategy = "independent_astar" | "comb_layout" | "bridge_lattice";
export type SpatialReasonCode =
  | "SCAN_TRUNCATED"
  | "UNKNOWN_REASON"
  | "MAP_FACT_CHANGED"
  | "PLACEMENT_UNKNOWN"
  | "MINING_RATE_UNKNOWN"
  | "DRILL_TIER_TOO_LOW"
  | "NO_DRILL_SITE"
  | "NO_OPEN_OUTLET_PORT"
  | "NO_OUTPUT_PORT"
  | "PROTECTED_EXISTING"
  | "EXISTING_BUILDING"
  | "DEEP_LIQUID"
  | "BLOCKED_OR_OBSTACLE"
  | "BRIDGE_RANGE_UNKNOWN"
  | "BUDGET_EXHAUSTED";

export interface SpatialDrillSpec {
  blockId: string;
  size: number;
  tier: number;
  drillTimeTicks: number;
  hardnessDrillMultiplier: number;
  oreDrillMultiplier: number;
  /** evaluate_drill_grid 未声明钻头旋转，默认只尝试原生规范化的 0 度。 */
  allowedRotations?: number[];
}

export interface SpatialCandidatesOptions {
  maxDrills?: number;
  maxSearchNodes?: number;
  maxSearchSites?: number;
  bridgeBlockId?: string;
  phaseOffsets?: number[];
}

export interface SpatialDrillPositionCandidate extends DrillPositionCandidate {
  footprintTiles: MiningPoint[];
  coveredOreTiles: MiningPoint[];
  estimatedSupplyRate: number;
  outletAvailable: boolean;
  blockingReasons: SpatialReasonCode[];
}

export interface SpatialBlockedPlacement {
  position: MiningPoint;
  rotation: number;
  footprintTiles: MiningPoint[];
  potentialOreTiles: MiningPoint[];
  reasonCodes: SpatialReasonCode[];
}

export interface SpatialLayoutCandidate {
  candidateId: string;
  strategy: SpatialLayoutStrategy;
  axis?: "horizontal" | "vertical";
  phaseOffset?: number;
  drills: SpatialDrillPositionCandidate[];
  miningDrills: MiningDrillFact[];
  edgeOutlets: EdgeOutletCandidate[];
  bridgePairs: BridgePairCandidate[];
  metrics: {
    oreTiles: number;
    coveredOreTiles: number;
    coverageRatio: number;
    drillFootprintTiles: number;
    estimatedOreOutputRate: number;
    outletAvailable: boolean;
    availableDrillCount: number;
    blockedDrillCount: number;
  };
}

export interface SpatialCandidatesResult {
  status: SpatialCandidateStatus;
  reasonCodes: SpatialReasonCode[];
  scope: "drill_spatial_only";
  evidence: {
    snapshotId: string | null;
    mapFingerprint: string;
    rulesFingerprint: string;
    oreName: string;
    drillBlockId: string;
    drillGridCandidateIds: string[];
  } | null;
  ore: { name: string | null; hardness: number | null; totalOreTiles: number | null };
  bounds: { minX: number; maxX: number; minY: number; maxY: number } | null;
  drillPositions: SpatialDrillPositionCandidate[];
  blockedPlacements: SpatialBlockedPlacement[];
  edgeOutlets: EdgeOutletCandidate[];
  blockedEdgeOutlets: Array<{ position: MiningPoint; reasonCodes: SpatialReasonCode[] }>;
  bridgePairs: BridgePairCandidate[];
  candidates: SpatialLayoutCandidate[];
  protectedExistingOverlapCount: 0;
  layoutSearch: { complete: boolean; visitedNodes: number };
  existingOccupiedTiles: MiningPoint[];
  blockedTiles: MiningPoint[];
}

export interface SpatialCandidatesInput {
  snapshot: BridgePlanningSnapshot;
  miningSnapshot: MiningSnapshotDto;
  drill: SpatialDrillSpec;
  /** 若提供，则先核对 evaluate_drill_grid 的同快照评估元数据。 */
  drillGrid?: BridgePlanningOperation;
  options?: SpatialCandidatesOptions;
}

interface TileFact {
  x: number;
  y: number;
  row: Record<string, unknown>;
}

interface PreparedSnapshot {
  tiles: Map<string, TileFact>;
  oreTiles: MiningPoint[];
  oreKeys: Set<string>;
  occupied: Map<string, SpatialReasonCode>;
  bounds: SpatialCandidatesResult["bounds"] & {};
}

const DIRECTIONS: Array<{ direction: GridDirection; dx: number; dy: number }> = [
  { direction: "north", dx: 0, dy: -1 },
  { direction: "east", dx: 1, dy: 0 },
  { direction: "south", dx: 0, dy: 1 },
  { direction: "west", dx: -1, dy: 0 },
];

const EPSILON = 1e-9;

function pointKey(point: MiningPoint): string {
  return `${point.x},${point.y}`;
}

function comparePoint(a: MiningPoint, b: MiningPoint): number {
  return a.x - b.x || a.y - b.y;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function integer(value: unknown): number | null {
  const result = finiteNumber(value);
  return result !== null && Number.isInteger(result) ? result : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function rotate(point: MiningPoint, rotation: number): MiningPoint {
  let result = { ...point };
  for (let turn = 0; turn < rotation; turn += 1) result = { x: -result.y, y: result.x };
  return result;
}

function uniqueSortedPoints(points: MiningPoint[]): MiningPoint[] {
  const values = new Map(points.map((point) => [pointKey(point), { x: point.x, y: point.y }]));
  return [...values.values()].sort(comparePoint);
}

function isInside(point: MiningPoint, bounds: NonNullable<SpatialCandidatesResult["bounds"]>): boolean {
  return point.x >= bounds.minX && point.x <= bounds.maxX && point.y >= bounds.minY && point.y <= bounds.maxY;
}

function failResult(reasonCode: SpatialReasonCode, oreName: string | null = null, hardness: number | null = null): SpatialCandidatesResult {
  return {
    status: "UNKNOWN",
    reasonCodes: [reasonCode],
    scope: "drill_spatial_only",
    evidence: null,
    ore: { name: oreName, hardness, totalOreTiles: null },
    bounds: null,
    drillPositions: [],
    blockedPlacements: [],
    edgeOutlets: [],
    blockedEdgeOutlets: [],
    bridgePairs: [],
    candidates: [],
    protectedExistingOverlapCount: 0,
    layoutSearch: { complete: false, visitedNodes: 0 },
    existingOccupiedTiles: [],
    blockedTiles: [],
  };
}

function validateScan(snapshot: BridgePlanningSnapshot): { prepared?: PreparedSnapshot; reasonCode?: SpatialReasonCode } {
  const scan = snapshot.scan;
  const width = integer(snapshot.bounds?.width);
  const height = integer(snapshot.bounds?.height);
  const originX = integer(snapshot.bounds?.x);
  const originY = integer(snapshot.bounds?.y);
  const oreName = text(scan?.oreName);
  const hardness = integer(scan?.oreHardness);
  if (snapshot.status !== "CURRENT") return { reasonCode: snapshot.status === "STALE" ? "MAP_FACT_CHANGED" : "UNKNOWN_REASON" };
  if (snapshot.regionTruncated !== false || snapshot.bounds?.clipped !== false || scan?.truncated !== false
    || scan?.scopeBoundary !== false || scan?.scanComplete !== true) {
    return { reasonCode: "SCAN_TRUNCATED" };
  }
  if (scan.status !== "COMPLETE" || width === null || height === null || width <= 0 || height <= 0
    || originX === null || originY === null || oreName === null || hardness === null || !Array.isArray(scan.oreTiles)) {
    return { reasonCode: "UNKNOWN_REASON" };
  }

  const bounds = { minX: originX, maxX: originX + width - 1, minY: originY, maxY: originY + height - 1 };
  const tiles = new Map<string, TileFact>();
  if (!Array.isArray(snapshot.tiles) || !Array.isArray(snapshot.buildings)
    || integer(snapshot.regionScannedCount) !== width * height
    || !Array.isArray(scan.reasonCodes) || scan.reasonCodes.includes("SCAN_TRUNCATED")) return { reasonCode: "SCAN_TRUNCATED" };
  for (const value of snapshot.tiles) {
    const row = asRecord(value);
    if (!row) return { reasonCode: "SCAN_TRUNCATED" };
    const x = integer(row.x);
    const y = integer(row.y);
    if (x === null || y === null || !isInside({ x, y }, bounds)) return { reasonCode: "SCAN_TRUNCATED" };
    const key = pointKey({ x, y });
    if (tiles.has(key)) return { reasonCode: "SCAN_TRUNCATED" };
    tiles.set(key, { x, y, row });
  }
  if (tiles.size !== width * height) return { reasonCode: "SCAN_TRUNCATED" };

  const oreTiles: MiningPoint[] = [];
  const oreKeys = new Set<string>();
  for (const value of scan.oreTiles) {
    const row = asRecord(value);
    const x = integer(row?.x);
    const y = integer(row?.y);
    if (x === null || y === null || !isInside({ x, y }, bounds)) return { reasonCode: "SCAN_TRUNCATED" };
    const key = pointKey({ x, y });
    const tile = tiles.get(key);
    if (!tile || tile.row.oreName !== oreName || oreKeys.has(key)) return { reasonCode: "SCAN_TRUNCATED" };
    oreKeys.add(key);
    oreTiles.push({ x, y });
  }
  if (oreTiles.length === 0) return { reasonCode: "UNKNOWN_REASON" };
  oreTiles.sort(comparePoint);

  const occupied = new Map<string, SpatialReasonCode>();
  for (const tile of tiles.values()) {
    const building = asRecord(tile.row.building);
    if (!building) continue;
    occupied.set(pointKey(tile), building.protectedExisting === true ? "PROTECTED_EXISTING" : "EXISTING_BUILDING");
  }
  for (const value of snapshot.buildings) {
    const building = asRecord(value);
    if (!building) return { reasonCode: "SCAN_TRUNCATED" };
    const x = integer(building.x);
    const y = integer(building.y);
    const size = integer(building.size);
    if (x === null || y === null || size === null || size < 1) return { reasonCode: "SCAN_TRUNCATED" };
    const reason: SpatialReasonCode = building.protectedExisting === true ? "PROTECTED_EXISTING" : "EXISTING_BUILDING";
    const offset = -Math.floor((size - 1) / 2);
    for (let dy = 0; dy < size; dy += 1) {
      for (let dx = 0; dx < size; dx += 1) {
        const point = { x: x + offset + dx, y: y + offset + dy };
        if (isInside(point, bounds)) occupied.set(pointKey(point), reason);
      }
    }
  }
  return { prepared: { tiles, oreTiles, oreKeys, occupied, bounds } };
}

function validateDrillGrid(
  operation: BridgePlanningOperation | undefined,
  snapshot: BridgePlanningSnapshot,
  drill: SpatialDrillSpec,
  oreName: string,
  hardness: number,
  oreCount: number,
): { candidateIds: string[]; reasonCode?: SpatialReasonCode } {
  if (operation === undefined) return { candidateIds: [] };
  if (operation.status !== "CURRENT" || operation.readOnly !== true || operation.modifiesWorld !== false) return { candidateIds: [], reasonCode: "UNKNOWN_REASON" };
  if (!Array.isArray(operation.reasonCodes)) return { candidateIds: [], reasonCode: "UNKNOWN_REASON" };
  if (operation.reasonCodes.includes("SCAN_TRUNCATED")) return { candidateIds: [], reasonCode: "SCAN_TRUNCATED" };
  const origin = asRecord(operation.coordinateOrigin);
  if (origin && (origin.x !== snapshot.bounds.x || origin.y !== snapshot.bounds.y)) return { candidateIds: [], reasonCode: "MAP_FACT_CHANGED" };
  const evaluation = asRecord(operation.evaluation);
  if (!evaluation || evaluation.ore !== oreName || evaluation.drill !== drill.blockId
    || evaluation.drillSize !== drill.size || evaluation.drillTier !== drill.tier
    || evaluation.oreHardness !== hardness || evaluation.totalOreTiles !== oreCount || !Array.isArray(evaluation.candidates)) {
    return { candidateIds: [], reasonCode: "MAP_FACT_CHANGED" };
  }
  const candidateIds: string[] = [];
  for (const value of evaluation.candidates) {
    const candidate = asRecord(value);
    if (!candidate || text(candidate.id) === null || !Array.isArray(candidate.drills)) return { candidateIds: [], reasonCode: "MAP_FACT_CHANGED" };
    candidateIds.push(text(candidate.id)!);
    for (const rawDrill of candidate.drills) {
      const entry = asRecord(rawDrill);
      const x = integer(entry?.x);
      const y = integer(entry?.y);
      if (!entry || x === null || y === null || entry.block !== drill.blockId || entry.size !== drill.size
        || x < 0 || y < 0 || x >= snapshot.bounds.width || y >= snapshot.bounds.height) {
        return { candidateIds: [], reasonCode: "MAP_FACT_CHANGED" };
      }
    }
  }
  return { candidateIds: candidateIds.sort(compareText) };
}

function placeabilityReason(point: MiningPoint, prepared: PreparedSnapshot): SpatialReasonCode | null {
  const tile = prepared.tiles.get(pointKey(point));
  if (!tile) return "SCAN_TRUNCATED";
  const occupiedReason = prepared.occupied.get(pointKey(point));
  if (occupiedReason) return occupiedReason;
  if (tile.row.deepFloor === true) return "DEEP_LIQUID";
  if (tile.row.solid === true || tile.row.staticObstacle === true) return "BLOCKED_OR_OBSTACLE";
  return null;
}

function footprintAt(position: MiningPoint, offsets: MiningPoint[], rotation: number): MiningPoint[] {
  return uniqueSortedPoints(offsets.map((offset) => {
    const vector = rotate(offset, rotation);
    return { x: position.x + vector.x, y: position.y + vector.y };
  }));
}

function validateFootprint(fact: MiningBlockFact, size: number): boolean {
  if (fact.role !== "drill" || !Array.isArray(fact.footprintOffsets) || fact.footprintOffsets.length !== size * size
    || fact.footprintOffsets.some((point) => !Number.isInteger(point.x) || !Number.isInteger(point.y))) return false;
  const offsets = uniqueSortedPoints(fact.footprintOffsets);
  if (offsets.length !== size * size) return false;
  const minX = Math.min(...offsets.map((point) => point.x));
  const maxX = Math.max(...offsets.map((point) => point.x));
  const minY = Math.min(...offsets.map((point) => point.y));
  const maxY = Math.max(...offsets.map((point) => point.y));
  return maxX - minX + 1 === size && maxY - minY + 1 === size;
}

function outputPortForDirection(fact: MiningBlockFact, direction: GridDirection, rotation: number): string | null {
  const vector = DIRECTIONS.find((entry) => entry.direction === direction)!;
  const outputPorts = fact.ports.filter((port) => port.role === "output");
  const directional = outputPorts.find((port) => {
    if (port.dx === undefined || port.dy === undefined) return false;
    const rotated = rotate({ x: port.dx, y: port.dy }, rotation);
    return rotated.x === vector.dx && rotated.y === vector.dy;
  });
  if (directional) return directional.id;
  const generic = outputPorts.filter((port) => port.dx === undefined && port.dy === undefined);
  return generic.length === 1 && outputPorts.length === 1 ? generic[0].id : null;
}

function createPositionCandidate(
  position: MiningPoint,
  rotation: number,
  footprintTiles: MiningPoint[],
  coveredOreTiles: MiningPoint[],
  fact: MiningBlockFact,
  drill: SpatialDrillSpec,
  hardness: number,
  prepared: PreparedSnapshot,
): SpatialDrillPositionCandidate {
  const outletPorts: Array<{ portId: string; direction: GridDirection }> = [];
  const blockingReasons: SpatialReasonCode[] = [];
  for (const entry of DIRECTIONS) {
    const portId = outputPortForDirection(fact, entry.direction, rotation);
    if (!portId) continue;
    const neighbor = { x: position.x + entry.dx, y: position.y + entry.dy };
    if (footprintTiles.some((tile) => pointKey(tile) === pointKey(neighbor))) continue;
    if (!isInside(neighbor, prepared.bounds)) {
      blockingReasons.push("NO_OPEN_OUTLET_PORT");
      continue;
    }
    const reason = placeabilityReason(neighbor, prepared);
    if (reason) {
      blockingReasons.push(reason === "PROTECTED_EXISTING" ? "PROTECTED_EXISTING" : reason === "EXISTING_BUILDING" ? "EXISTING_BUILDING" : "NO_OPEN_OUTLET_PORT");
      continue;
    }
    outletPorts.push({ portId, direction: entry.direction });
  }
  const denominator = drill.drillTimeTicks + drill.hardnessDrillMultiplier * hardness;
  const estimatedSupplyRate = coveredOreTiles.length === 0 ? 0 : 60 * coveredOreTiles.length * drill.oreDrillMultiplier / denominator;
  const uniqueReasons = [...new Set(blockingReasons)].sort(compareText);
  if (outletPorts.length === 0 && uniqueReasons.length === 0) {
    uniqueReasons.push(fact.ports.some((port) => port.role === "output") ? "NO_OPEN_OUTLET_PORT" : "NO_OUTPUT_PORT");
  }
  return {
    facilityId: `drill:${drill.blockId}@${position.x},${position.y}:r${rotation}`,
    blockId: drill.blockId,
    position: { ...position },
    rotation,
    outletPorts,
    footprintTiles,
    coveredOreTiles,
    estimatedSupplyRate,
    outletAvailable: outletPorts.length > 0,
    blockingReasons: uniqueReasons,
  };
}

function validateOptions(options: SpatialCandidatesOptions | undefined, size: number): {
  maxDrills: number;
  maxSearchNodes: number;
  maxSearchSites: number;
  phaseOffsets: number[];
  bridgeBlockId?: string;
} | null {
  const maxDrills = options?.maxDrills ?? 12;
  const maxSearchNodes = options?.maxSearchNodes ?? 50_000;
  const maxSearchSites = options?.maxSearchSites ?? 128;
  const period = size + 1;
  const phaseOffsets = options?.phaseOffsets ?? Array.from({ length: period }, (_, index) => index);
  if (!Number.isInteger(maxDrills) || maxDrills < 1 || maxDrills > 32
    || !Number.isInteger(maxSearchNodes) || maxSearchNodes < 1
    || !Number.isInteger(maxSearchSites) || maxSearchSites < 1
    || phaseOffsets.some((phase) => !Number.isInteger(phase) || phase < 0 || phase >= period)) return null;
  return {
    maxDrills,
    maxSearchNodes,
    maxSearchSites,
    phaseOffsets: [...new Set(phaseOffsets)].sort((a, b) => a - b),
    ...(options?.bridgeBlockId ? { bridgeBlockId: options.bridgeBlockId } : {}),
  };
}

function compareSitePreference(a: SpatialDrillPositionCandidate, b: SpatialDrillPositionCandidate): number {
  return b.coveredOreTiles.length - a.coveredOreTiles.length
    || b.estimatedSupplyRate - a.estimatedSupplyRate
    || a.position.x - b.position.x
    || a.position.y - b.position.y
    || (a.rotation ?? 0) - (b.rotation ?? 0)
    || compareText(a.facilityId, b.facilityId);
}

function selectionKey(drills: SpatialDrillPositionCandidate[]): string {
  return drills.map((drill) => drill.facilityId).sort(compareText).join("|");
}

function layoutIsBetter(
  candidate: SpatialDrillPositionCandidate[],
  current: SpatialDrillPositionCandidate[],
): boolean {
  const candidateTiles = new Set(candidate.flatMap((drill) => drill.coveredOreTiles.map(pointKey))).size;
  const currentTiles = new Set(current.flatMap((drill) => drill.coveredOreTiles.map(pointKey))).size;
  if (candidateTiles !== currentTiles) return candidateTiles > currentTiles;
  const candidateRate = candidate.reduce((sum, drill) => sum + drill.estimatedSupplyRate, 0);
  const currentRate = current.reduce((sum, drill) => sum + drill.estimatedSupplyRate, 0);
  if (Math.abs(candidateRate - currentRate) > EPSILON) return candidateRate > currentRate;
  if (candidate.length !== current.length) return candidate.length < current.length;
  return compareText(selectionKey(candidate), selectionKey(current)) < 0;
}

function exactIndependentLayout(
  positions: SpatialDrillPositionCandidate[],
  maxDrills: number,
  maxSearchNodes: number,
  maxSearchSites: number,
): { drills: SpatialDrillPositionCandidate[]; complete: boolean; visitedNodes: number } {
  const ordered = [...positions].sort(compareSitePreference);
  const completeSites = ordered.length <= maxSearchSites;
  const sites = ordered.slice(0, maxSearchSites);
  let best: SpatialDrillPositionCandidate[] = [];
  let visitedNodes = 0;
  let stopped = false;

  const visit = (start: number, selected: SpatialDrillPositionCandidate[], occupied: Set<string>): void => {
    if (stopped) return;
    visitedNodes += 1;
    if (visitedNodes > maxSearchNodes) {
      stopped = true;
      return;
    }
    if (layoutIsBetter(selected, best)) best = [...selected];
    if (selected.length >= maxDrills || start >= sites.length) return;
    const slots = maxDrills - selected.length;
    let upperBound = new Set(selected.flatMap((drill) => drill.coveredOreTiles.map(pointKey))).size;
    for (let index = start; index < sites.length && index < start + slots; index += 1) {
      upperBound += sites[index].coveredOreTiles.length;
    }
    const currentCount = new Set(selected.flatMap((drill) => drill.coveredOreTiles.map(pointKey))).size;
    const bestCount = new Set(best.flatMap((drill) => drill.coveredOreTiles.map(pointKey))).size;
    if (upperBound < bestCount) return;

    for (let index = start; index < sites.length; index += 1) {
      if (stopped) return;
      const next = sites[index];
      const keys = next.footprintTiles.map(pointKey);
      if (keys.some((key) => occupied.has(key))) continue;
      for (const key of keys) occupied.add(key);
      selected.push(next);
      visit(index + 1, selected, occupied);
      selected.pop();
      for (const key of keys) occupied.delete(key);
    }
  };

  visit(0, [], new Set());
  best.sort(comparePointForLayout);
  return { drills: best, complete: completeSites && !stopped, visitedNodes: Math.min(visitedNodes, maxSearchNodes) };
}

function comparePointForLayout(a: SpatialDrillPositionCandidate, b: SpatialDrillPositionCandidate): number {
  return comparePoint(a.position, b.position) || (a.rotation ?? 0) - (b.rotation ?? 0) || compareText(a.facilityId, b.facilityId);
}

function greedyPhaseLayout<T extends SpatialDrillPositionCandidate>(
  positions: T[],
  maxDrills: number,
  axis: "horizontal" | "vertical",
  phaseOffset: number,
  period: number,
): T[] {
  const laneCoordinate = axis === "horizontal" ? "y" : "x";
  const eligible = positions.filter((drill) => {
    const value = drill.position[laneCoordinate];
    return ((value % period) + period) % period === phaseOffset;
  }).sort(compareSitePreference);
  const selected: T[] = [];
  const occupied = new Set<string>();
  for (const drill of eligible) {
    if (selected.length >= maxDrills) break;
    const keys = drill.footprintTiles.map(pointKey);
    if (keys.some((key) => occupied.has(key))) continue;
    selected.push(drill);
    for (const key of keys) occupied.add(key);
  }
  return selected.sort(comparePointForLayout);
}

type NativeDrill = IndustrialPlanningSnapshot["drillSites"][number];
type Bounds = NativeDrill["footprint"];

export function industrialFootprint({ x, y }: MiningPoint, size: number): Bounds {
  const offset = -Math.floor((size - 1) / 2);
  return { minX: x + offset, minY: y + offset, maxX: x + offset + size - 1, maxY: y + offset + size - 1, size, offset };
}

export function footprintCells(f: Bounds): MiningPoint[] {
  const cells: MiningPoint[] = [];
  for (let x = f.minX; x <= f.maxX; x++) for (let y = f.minY; y <= f.maxY; y++) cells.push({ x, y });
  return cells;
}

/** 原生旋转 0/1/2/3 对应 +x/+y/-x/-y。端口是足迹外一格，不允许角接。 */
export function inboundRotation({ x, y }: MiningPoint, f: Bounds): number {
  if (y >= f.minY && y <= f.maxY) {
    if (x === f.minX - 1) return 0;
    if (x === f.maxX + 1) return 2;
  }
  if (x >= f.minX && x <= f.maxX) {
    if (y === f.minY - 1) return 1;
    if (y === f.maxY + 1) return 3;
  }
  return -1;
}

export interface IndustrialDrillPosition extends SpatialDrillPositionCandidate {
  native: NativeDrill;
  outlets: Array<MiningPoint & { rotation: number }>;
}

/** 工业快照已经做过原生主导矿、解锁、硬度、实际可采格和建造校验，不能以中心格重新猜矿。 */
export function industrialDrillPosition(site: NativeDrill): IndustrialDrillPosition {
  const { x, y, drillBlockId, footprint, effectiveOreTiles } = site;
  const rate = calculateDryMiningRate(effectiveOreTiles.length, site.nativeMultiplier,
    site.baseTicks, site.hardnessTicksPerHardness, site.hardness);
  if (rate === null || rate <= 0) throw new RangeError("缺少可用的干采速率");
  const outlets = site.outletTiles.map((p) => ({ ...p, rotation: (inboundRotation(p, footprint) + 2) & 3 })).sort(comparePoint);
  return {
    native: site, outlets, position: { x, y }, rotation: 0, blockId: drillBlockId,
    facilityId: `drill:${drillBlockId}@${x},${y}:r0`,
    footprintTiles: footprintCells(footprint), coveredOreTiles: effectiveOreTiles, estimatedSupplyRate: rate,
    outletAvailable: outlets.length > 0, blockingReasons: outlets.length ? [] : ["NO_OPEN_OUTLET_PORT"],
    outletPorts: outlets.map((p) => ({ portId: pointKey(p), direction: DIRECTIONS[(p.rotation + 1) % 4].direction })),
  };
}

/** 按钻头实际尺寸留一格梳齿走廊，向寻路器保留每个非空相位。 */
export function* industrialCombLayouts(sites: IndustrialDrillPosition[]) {
  for (const size of new Set(sites.map((s) => s.native.footprint.size))) {
    const sameSize = sites.filter((s) => s.native.footprint.size === size);
    for (const axis of ["horizontal", "vertical"] as const) {
      for (let phase = 0; phase <= size; phase++) {
        const drills = greedyPhaseLayout(sameSize, sameSize.length, axis, phase, size + 1);
        if (drills.length) yield { axis, drills };
      }
    }
  }
}

function enumerateEdgeOutlets(prepared: PreparedSnapshot): {
  edgeOutlets: EdgeOutletCandidate[];
  blockedEdgeOutlets: SpatialCandidatesResult["blockedEdgeOutlets"];
} {
  const candidates: EdgeOutletCandidate[] = [];
  const blocked: SpatialCandidatesResult["blockedEdgeOutlets"] = [];
  for (let y = prepared.bounds.minY; y <= prepared.bounds.maxY; y += 1) {
    for (let x = prepared.bounds.minX; x <= prepared.bounds.maxX; x += 1) {
      if (x !== prepared.bounds.minX && x !== prepared.bounds.maxX && y !== prepared.bounds.minY && y !== prepared.bounds.maxY) continue;
      const position = { x, y };
      const reason = placeabilityReason(position, prepared);
      if (reason) blocked.push({ position, reasonCodes: [reason] });
      else candidates.push({ outletId: `edge-${x}-${y}`, position });
    }
  }
  candidates.sort((a, b) => comparePoint(a.position, b.position) || compareText(a.outletId, b.outletId));
  blocked.sort((a, b) => comparePoint(a.position, b.position));
  return { edgeOutlets: candidates, blockedEdgeOutlets: blocked };
}

function bridgePortCompatible(fact: MiningBlockFact, direction: GridDirection): boolean {
  const outgoing = outputPortForDirection(fact, direction, 0);
  const incomingDirection = DIRECTIONS.find((entry) => entry.direction === direction)!;
  const reverse = DIRECTIONS.find((entry) => entry.dx === -incomingDirection.dx && entry.dy === -incomingDirection.dy)!;
  const inputPorts = fact.ports.filter((port) => port.role === "input");
  const directional = inputPorts.some((port) => {
    if (port.dx === undefined || port.dy === undefined) return false;
    return port.dx === reverse.dx && port.dy === reverse.dy;
  });
  const generic = inputPorts.length === 1 && inputPorts[0].dx === undefined && inputPorts[0].dy === undefined;
  return outgoing !== null && (directional || generic);
}

function bridgeFootprintAt(point: MiningPoint, fact: MiningBlockFact, prepared: PreparedSnapshot): boolean {
  if (!Array.isArray(fact.footprintOffsets) || fact.footprintOffsets.length === 0
    || fact.footprintOffsets.some((offset) => !Number.isInteger(offset.x) || !Number.isInteger(offset.y))) return false;
  const footprint = footprintAt(point, fact.footprintOffsets, 0);
  return footprint.every((cell) => isInside(cell, prepared.bounds) && placeabilityReason(cell, prepared) === null);
}

function enumerateBridgePairs(
  prepared: PreparedSnapshot,
  miningSnapshot: MiningSnapshotDto,
  requestedBlockId?: string,
): { pairs: BridgePairCandidate[]; reasonCode?: SpatialReasonCode } {
  const bridgeEntry = requestedBlockId
    ? [requestedBlockId, miningSnapshot.blockFacts[requestedBlockId] as MiningBlockFact | undefined] as const
    : Object.entries(miningSnapshot.blockFacts).filter(([, fact]) => fact.role === "bridge").sort(([a], [b]) => compareText(a, b))[0];
  if (!bridgeEntry) return { pairs: [] };
  const [blockId, fact] = bridgeEntry;
  if (!fact || fact.role !== "bridge") return { pairs: [], reasonCode: "PLACEMENT_UNKNOWN" };
  const range = fact.bridgeRange;
  if (typeof range !== "number" || !Number.isFinite(range) || range < 2) return { pairs: [], reasonCode: "BRIDGE_RANGE_UNKNOWN" };
  const maxSpan = Math.min(3, Math.floor(range));
  if (maxSpan < 2) return { pairs: [] };

  const points: MiningPoint[] = [];
  for (let y = prepared.bounds.minY; y <= prepared.bounds.maxY; y += 1) {
    for (let x = prepared.bounds.minX; x <= prepared.bounds.maxX; x += 1) {
      const point = { x, y };
      if (bridgeFootprintAt(point, fact, prepared)) points.push(point);
    }
  }
  const pairs: BridgePairCandidate[] = [];
  for (const source of points) {
    for (const direction of DIRECTIONS) {
      if (!bridgePortCompatible(fact, direction.direction)) continue;
      for (let span = 2; span <= maxSpan; span += 1) {
        const destination = { x: source.x + direction.dx * span, y: source.y + direction.dy * span };
        if (!isInside(destination, prepared.bounds) || !bridgeFootprintAt(destination, fact, prepared)) continue;
        const pairId = `bridge:${blockId}:${source.x},${source.y}>${destination.x},${destination.y}`;
        const destinationFacilityId = `bridge-destination-${pairId}`;
        pairs.push({
          pairId,
          blockId,
          source: { ...source },
          destination,
          range,
          configuredLink: destinationFacilityId,
          directionVerified: true,
          existing: false,
          sourceFacilityId: `bridge-source-${pairId}`,
          destinationFacilityId,
        });
      }
    }
  }
  pairs.sort((a, b) => comparePoint(a.source, b.source) || comparePoint(a.destination, b.destination) || compareText(a.pairId, b.pairId));
  return { pairs };
}

function makeMiningDrill(drill: SpatialDrillPositionCandidate): MiningDrillFact {
  return {
    facilityId: drill.facilityId,
    supplyRate: { state: "known", value: drill.estimatedSupplyRate },
    coveredOreTiles: drill.coveredOreTiles.map((point) => ({ ...point })),
  };
}

function makeLayout(
  strategy: SpatialLayoutStrategy,
  drills: SpatialDrillPositionCandidate[],
  oreTiles: number,
  edgeOutlets: EdgeOutletCandidate[],
  bridgePairs: BridgePairCandidate[],
  axis?: "horizontal" | "vertical",
  phaseOffset?: number,
): SpatialLayoutCandidate {
  const ordered = [...drills].sort(comparePointForLayout);
  const coveredOreTiles = new Set(ordered.flatMap((drill) => drill.coveredOreTiles.map(pointKey))).size;
  const footprint = new Set(ordered.flatMap((drill) => drill.footprintTiles.map(pointKey)));
  const metrics: SpatialLayoutCandidate["metrics"] = {
    oreTiles,
    coveredOreTiles,
    coverageRatio: oreTiles === 0 ? 0 : coveredOreTiles / oreTiles,
    drillFootprintTiles: footprint.size,
    estimatedOreOutputRate: ordered.reduce((sum, drill) => sum + drill.estimatedSupplyRate, 0),
    outletAvailable: ordered.every((drill) => drill.outletAvailable),
    availableDrillCount: ordered.filter((drill) => drill.outletAvailable).length,
    blockedDrillCount: ordered.filter((drill) => !drill.outletAvailable).length,
  };
  const layout: SpatialLayoutCandidate = {
    candidateId: `spatial:${strategy}:${axis ?? "-"}:${phaseOffset ?? "-"}:${selectionKey(ordered)}`,
    strategy,
    drills: ordered,
    miningDrills: ordered.map(makeMiningDrill),
    edgeOutlets: edgeOutlets.map((outlet) => ({ outletId: outlet.outletId, position: { ...outlet.position } })),
    bridgePairs: bridgePairs.map((pair) => ({ ...pair, source: { ...pair.source }, destination: { ...pair.destination } })),
    metrics,
  };
  if (axis !== undefined) layout.axis = axis;
  if (phaseOffset !== undefined) layout.phaseOffset = phaseOffset;
  return layout;
}

/** 由只读快照枚举矿位、实际可用出料方向、边缘出口及短桥几何，不访问或修改世界。 */
export function generateSpatialCandidates(input: SpatialCandidatesInput): SpatialCandidatesResult {
  const validation = validateScan(input.snapshot);
  if (!validation.prepared) return failResult(validation.reasonCode ?? "UNKNOWN_REASON");
  const prepared = validation.prepared;
  const oreName = input.snapshot.scan.oreName!;
  const hardness = input.snapshot.scan.oreHardness!;
  const oreCount = prepared.oreTiles.length;
  const gridValidation = validateDrillGrid(input.drillGrid, input.snapshot, input.drill, oreName, hardness, oreCount);
  if (gridValidation.reasonCode) return failResult(gridValidation.reasonCode, oreName, hardness);

  const fact = input.miningSnapshot.blockFacts[input.drill.blockId];
  const footprintValid = fact !== undefined && validateFootprint(fact, input.drill.size);
  const rateValid = Number.isInteger(input.drill.size) && input.drill.size > 0
    && Number.isInteger(input.drill.tier) && input.drill.tier >= 0
    && Number.isFinite(input.drill.drillTimeTicks) && input.drill.drillTimeTicks > 0
    && Number.isFinite(input.drill.hardnessDrillMultiplier) && input.drill.hardnessDrillMultiplier >= 0
    && Number.isFinite(input.drill.oreDrillMultiplier) && input.drill.oreDrillMultiplier > 0
    && Number.isFinite(60 * input.drill.size * input.drill.size * input.drill.oreDrillMultiplier
      / (input.drill.drillTimeTicks + input.drill.hardnessDrillMultiplier * hardness));
  const options = validateOptions(input.options, input.drill.size);
  if (!footprintValid || !rateValid || !options) return failResult(!rateValid ? "MINING_RATE_UNKNOWN" : "PLACEMENT_UNKNOWN", oreName, hardness);

  const evidence = {
    snapshotId: input.snapshot.snapshotRef?.snapshotId ?? null,
    mapFingerprint: input.snapshot.mapFingerprint,
    rulesFingerprint: input.snapshot.rulesFingerprint,
    oreName,
    drillBlockId: input.drill.blockId,
    drillGridCandidateIds: gridValidation.candidateIds,
  };
  const base: SpatialCandidatesResult = {
    status: "INFEASIBLE",
    reasonCodes: [],
    scope: "drill_spatial_only",
    evidence,
    ore: { name: oreName, hardness, totalOreTiles: oreCount },
    bounds: prepared.bounds,
    drillPositions: [],
    blockedPlacements: [],
    edgeOutlets: [],
    blockedEdgeOutlets: [],
    bridgePairs: [],
    candidates: [],
    protectedExistingOverlapCount: 0,
    layoutSearch: { complete: true, visitedNodes: 0 },
    existingOccupiedTiles: [...prepared.occupied.keys()].map((key) => {
      const [x, y] = key.split(",").map(Number);
      return { x, y };
    }).sort(comparePoint),
    blockedTiles: [...prepared.tiles.values()].filter((tile) => placeabilityReason({ x: tile.x, y: tile.y }, prepared) !== null)
      .map((tile) => ({ x: tile.x, y: tile.y })).sort(comparePoint),
  };
  if (hardness > input.drill.tier) {
    base.reasonCodes = ["DRILL_TIER_TOO_LOW"];
    return base;
  }

  const rotations = input.drill.allowedRotations ?? [0];
  if (rotations.some((rotation) => !Number.isInteger(rotation) || rotation < 0 || rotation > 3)) return failResult("PLACEMENT_UNKNOWN", oreName, hardness);
  const legal: SpatialDrillPositionCandidate[] = [];
  const blocked: SpatialBlockedPlacement[] = [];
  const observedVariants = new Set<string>();
  for (let y = prepared.bounds.minY; y <= prepared.bounds.maxY; y += 1) {
    for (let x = prepared.bounds.minX; x <= prepared.bounds.maxX; x += 1) {
      const position = { x, y };
      for (const rotation of [...new Set(rotations)].sort((a, b) => a - b)) {
        const footprintTiles = footprintAt(position, fact!.footprintOffsets, rotation);
        if (footprintTiles.some((point) => !isInside(point, prepared.bounds))) continue;
        const potentialOreTiles = footprintTiles.filter((point) => prepared.oreKeys.has(pointKey(point)));
        if (potentialOreTiles.length === 0) continue;
        const reasons = [...new Set(footprintTiles.map((point) => placeabilityReason(point, prepared)).filter((reason): reason is SpatialReasonCode => reason !== null))].sort(compareText);
        const variantKey = `${pointKey(position)}|${rotation}|${footprintTiles.map(pointKey).join(";")}|${reasons.join(",")}`;
        if (observedVariants.has(variantKey)) continue;
        observedVariants.add(variantKey);
        if (reasons.length > 0) {
          blocked.push({ position, rotation, footprintTiles, potentialOreTiles: uniqueSortedPoints(potentialOreTiles), reasonCodes: reasons });
          continue;
        }
        legal.push(createPositionCandidate(position, rotation, footprintTiles, uniqueSortedPoints(potentialOreTiles), fact!, input.drill, hardness, prepared));
      }
    }
  }
  legal.sort(comparePointForLayout);
  blocked.sort((a, b) => comparePoint(a.position, b.position) || a.rotation - b.rotation);
  base.drillPositions = legal;
  base.blockedPlacements = blocked;
  const edgeResult = enumerateEdgeOutlets(prepared);
  base.edgeOutlets = edgeResult.edgeOutlets;
  base.blockedEdgeOutlets = edgeResult.blockedEdgeOutlets;
  const bridgeResult = enumerateBridgePairs(prepared, input.miningSnapshot, options.bridgeBlockId);
  base.bridgePairs = bridgeResult.pairs;
  if (bridgeResult.reasonCode) base.reasonCodes.push(bridgeResult.reasonCode);

  const outputReady = legal.filter((position) => position.outletAvailable);
  const exact = exactIndependentLayout(outputReady, options.maxDrills, options.maxSearchNodes, options.maxSearchSites);
  base.layoutSearch = { complete: exact.complete, visitedNodes: exact.visitedNodes };
  if (!exact.complete) base.reasonCodes.push("BUDGET_EXHAUSTED");
  const candidates: SpatialLayoutCandidate[] = [];
  const seenLayouts = new Set<string>();
  const addLayout = (layout: SpatialLayoutCandidate): void => {
    const key = `${layout.strategy}|${layout.axis ?? "-"}|${layout.phaseOffset ?? "-"}|${selectionKey(layout.drills)}`;
    if (seenLayouts.has(key)) return;
    seenLayouts.add(key);
    candidates.push(layout);
  };
  if (exact.drills.length > 0) addLayout(makeLayout("independent_astar", exact.drills, oreCount, base.edgeOutlets, []));
  const period = input.drill.size + 1;
  for (const axis of ["horizontal", "vertical"] as const) {
    for (const phase of options.phaseOffsets) {
      const drills = greedyPhaseLayout(outputReady, options.maxDrills, axis, phase, period);
      if (drills.length > 0) addLayout(makeLayout("comb_layout", drills, oreCount, base.edgeOutlets, [], axis, phase));
    }
  }
  if (exact.drills.length > 0 && base.bridgePairs.length > 0) {
    const occupied = new Set(exact.drills.flatMap((position) => position.footprintTiles.map(pointKey)));
    const compatiblePairs = base.bridgePairs.filter((pair) => !occupied.has(pointKey(pair.source)) && !occupied.has(pointKey(pair.destination)));
    if (compatiblePairs.length > 0) addLayout(makeLayout("bridge_lattice", exact.drills, oreCount, base.edgeOutlets, compatiblePairs));
  }
  candidates.sort((a, b) => compareText(a.strategy, b.strategy)
    || compareText(a.axis ?? "", b.axis ?? "")
    || (a.phaseOffset ?? -1) - (b.phaseOffset ?? -1)
    || compareText(a.candidateId, b.candidateId));
  base.candidates = candidates;
  if (candidates.length > 0) base.status = "FEASIBLE";
  else {
    base.reasonCodes.push(legal.length === 0 ? "NO_DRILL_SITE" : "NO_OPEN_OUTLET_PORT");
    base.status = "INFEASIBLE";
  }
  base.reasonCodes = [...new Set(base.reasonCodes)].sort(compareText);
  return base;
}

export type LogisticsSnapshotSpatialBase = Omit<LogisticsSnapshotDto, "drillPositions" | "edgeOutlets" | "bridgePairs">;

/** 将一份空间布局连同供给事实接入现有物流候选器的 DTO。 */
export function toLogisticsSnapshotDto(
  base: LogisticsSnapshotSpatialBase,
  spatial: SpatialCandidatesResult,
  candidate: SpatialLayoutCandidate,
): LogisticsSnapshotDto {
  if (spatial.status !== "FEASIBLE" || !candidate.metrics.outletAvailable) {
    throw new Error("只能将出料可用的完整空间候选传给物流候选器。");
  }
  const drillFootprint = candidate.drills.flatMap((drill) => drill.footprintTiles);
  const blockedTiles = uniqueSortedPoints([...base.blockedTiles, ...spatial.blockedTiles, ...spatial.existingOccupiedTiles, ...drillFootprint]);
  return {
    ...base,
    bounds: spatial.bounds!,
    blockedTiles,
    miningSnapshot: {
      ...base.miningSnapshot,
      oreTiles: spatial.ore.totalOreTiles,
      existingOccupiedTiles: uniqueSortedPoints([...base.miningSnapshot.existingOccupiedTiles, ...spatial.existingOccupiedTiles]),
      drills: candidate.miningDrills.map((drill) => ({
        facilityId: drill.facilityId,
        supplyRate: { ...drill.supplyRate },
        coveredOreTiles: drill.coveredOreTiles.map((point) => ({ ...point })),
      })),
    },
    drillPositions: candidate.drills.map((drill) => ({
      facilityId: drill.facilityId,
      blockId: drill.blockId,
      position: { ...drill.position },
      rotation: drill.rotation,
      outletPorts: drill.outletPorts.map((port) => ({ ...port })),
    })),
    edgeOutlets: candidate.edgeOutlets.map((outlet) => ({ outletId: outlet.outletId, position: { ...outlet.position } })),
    bridgePairs: candidate.bridgePairs.map((pair) => ({ ...pair, source: { ...pair.source }, destination: { ...pair.destination } })),
  };
}

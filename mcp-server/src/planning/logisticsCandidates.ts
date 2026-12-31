import {
  compareMiningRankedCandidates,
  evaluateMiningCandidate,
  rankMiningEvaluation,
  type MiningCandidateDto,
  type MiningEdgeDto,
  type MiningPlacementDto,
  type MiningPoint,
  type MiningSnapshotDto,
  type RateFact,
  type RankedMiningCandidate,
} from "./miningEvaluator.js";
import type { EvaluationResult, PlanningReasonCode, RankingResult } from "./contracts.js";

export type GridDirection = "north" | "east" | "south" | "west";
export type LogisticsStrategy = "independent_astar" | "comb_layout" | "shared_trunk_dijkstra" | "partitioned_outlets" | "bridge_lattice";

const DIRECTIONS: Array<{ direction: GridDirection; dx: number; dy: number }> = [
  { direction: "east", dx: 1, dy: 0 },
  { direction: "south", dx: 0, dy: 1 },
  { direction: "west", dx: -1, dy: 0 },
  { direction: "north", dx: 0, dy: -1 },
];

const DELTA = Object.fromEntries(DIRECTIONS.map((entry) => [entry.direction, { dx: entry.dx, dy: entry.dy }])) as Record<GridDirection, { dx: number; dy: number }>;
const OPPOSITE: Record<GridDirection, GridDirection> = { north: "south", east: "west", south: "north", west: "east" };
const EPSILON = 1e-9;

export interface DrillPositionCandidate {
  facilityId: string;
  blockId: string;
  position: MiningPoint;
  rotation?: number;
  outletPorts: Array<{ portId: string; direction: GridDirection }>;
}

export interface CoreReceiveCandidate {
  facilityId: string;
  blockId: string;
  position: MiningPoint;
  portId: string;
  approachDirections: GridDirection[];
}

export interface ExistingLogisticsFacility extends MiningPlacementDto {
  inputFromDirection?: GridDirection | null;
  outputDirection?: GridDirection | null;
  acceptsAdditionalInput?: boolean;
}

export interface EdgeOutletCandidate {
  outletId: string;
  position: MiningPoint;
}

export interface BridgePairCandidate {
  pairId: string;
  blockId: string;
  source: MiningPoint;
  destination: MiningPoint;
  range: number;
  configuredLink: string | number | null;
  directionVerified: boolean;
  existing?: boolean;
  sourceFacilityId?: string;
  destinationFacilityId?: string;
}

export interface LogisticsSnapshotDto {
  miningSnapshot: MiningSnapshotDto;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  blockedTiles: MiningPoint[];
  drillPositions: DrillPositionCandidate[];
  coreReceives: CoreReceiveCandidate[];
  transportBlockIds: string[];
  edgeOutlets?: EdgeOutletCandidate[];
  existingFacilities?: ExistingLogisticsFacility[];
  existingEdges?: MiningEdgeDto[];
  bridgePairs?: BridgePairCandidate[];
}

export interface LogisticsSearchBudget {
  graphNodeExpansions: number;
  beamStatesExpanded: number;
  routeQueries: number;
  candidateChecks: number;
  preflightCalls: number;
  candidateCount: number;
  memoryBytes: number;
  wallTimeMs: number;
}

export interface LogisticsSearchOptions {
  strategies?: LogisticsStrategy[];
  budget: LogisticsSearchBudget;
  deterministic?: boolean;
  maxOutletCount?: number;
}

export interface GeneratedMiningCandidate {
  candidate: MiningCandidateDto;
  sourceStrategies: LogisticsStrategy[];
  evaluation: EvaluationResult | null;
  ranking: RankingResult | null;
}

export interface StrategyOutcome {
  strategy: LogisticsStrategy;
  completeCandidateCount: number;
  status: "COMPLETE" | "NO_COMPLETE_CANDIDATE" | "BUDGET_EXHAUSTED";
}

export interface LogisticsSearchResult {
  status: "COMPLETED" | "BUDGET_EXHAUSTED";
  reasonCodes: PlanningReasonCode[];
  candidates: GeneratedMiningCandidate[];
  bestCandidate: GeneratedMiningCandidate | null;
  usage: LogisticsSearchBudget;
  strategyOutcomes: StrategyOutcome[];
  deterministic: boolean;
}

export interface CapacityLedgerFact {
  nominalCapacityRate: RateFact;
  externalReservedRate: RateFact;
  assignedRate: RateFact;
}

export interface RouteIncrementState {
  edges: MiningEdgeDto[];
  occupiedPositions: MiningPoint[];
  attachedDrillFacilityIds: string[];
}

export interface RouteIncrement {
  drillFacilityId: string;
  edges: MiningEdgeDto[];
  occupiedPositions: MiningPoint[];
  minRemainingCapacity: RateFact;
}

export interface RouteIncrementResult {
  accepted: boolean;
  state: RouteIncrementState;
  reasonCode: PlanningReasonCode | null;
}

export interface DeliveryUpperBoundInput {
  currentDeliveredRate: RateFact;
  remainingDrillSupplyRate: RateFact;
  coreRemainingCapacityRate: RateFact;
  openOutletCapacityRates: RateFact[];
  permittedRouteCapacityRates: RateFact[];
}

type LogicalRoute = {
  drill: DrillPositionCandidate;
  points: MiningPoint[];
  coreReceive: CoreReceiveCandidate;
  bridgePair?: BridgePairCandidate;
};

/** 共享主干搜索状态显式区分入向、出向与实体角色。 */
export interface SharedTrunkSearchState {
  x: number;
  y: number;
  entryDir: GridDirection;
  outDir: GridDirection | null;
  role: string;
}

type SearchResult = { points: MiningPoint[] | null; expanded: number; exhausted: boolean };

export class BudgetMeter {
  readonly used: LogisticsSearchBudget = {
    graphNodeExpansions: 0,
    beamStatesExpanded: 0,
    routeQueries: 0,
    candidateChecks: 0,
    preflightCalls: 0,
    candidateCount: 0,
    memoryBytes: 0,
    wallTimeMs: 0,
  };
  exhausted = false;
  exhaustedBy?: keyof LogisticsSearchBudget;
  private readonly startedAt = Date.now();

  constructor(private readonly limit: LogisticsSearchBudget, private readonly wallTimeEnabled: boolean) {}

  charge(field: keyof LogisticsSearchBudget, amount = 1): boolean {
    if (this.exhausted) return false;
    if (this.wallTimeEnabled) {
      this.used.wallTimeMs = Date.now() - this.startedAt;
      if (this.used.wallTimeMs > this.limit.wallTimeMs) {
        this.exhaustedBy = "wallTimeMs";
        this.exhausted = true;
        return false;
      }
    }
    if (field === "wallTimeMs") {
      return true;
    }
    const next = this.used[field] + amount;
    if (next > this.limit[field]) {
      this.exhaustedBy = field;
      this.exhausted = true;
      return false;
    }
    this.used[field] = next;
    return true;
  }
}

function pointKey(point: MiningPoint): string {
  return `${point.x},${point.y}`;
}

function comparePoint(a: MiningPoint, b: MiningPoint): number {
  return a.y - b.y || a.x - b.x;
}

function addDirection(point: MiningPoint, direction: GridDirection): MiningPoint {
  const delta = DELTA[direction];
  return { x: point.x + delta.dx, y: point.y + delta.dy };
}

function directionBetween(from: MiningPoint, to: MiningPoint): GridDirection | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return DIRECTIONS.find((entry) => entry.dx === dx && entry.dy === dy)?.direction ?? null;
}

/** 桥接端点可隔多格，但仍须位于同一正交轴线上。 */
function bridgeAxisDirection(from: MiningPoint, to: MiningPoint): GridDirection | null {
  if (from.x === to.x && from.y !== to.y) return from.y < to.y ? "south" : "north";
  if (from.y === to.y && from.x !== to.x) return from.x < to.x ? "east" : "west";
  return null;
}

function manhattan(a: MiningPoint, b: MiningPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function inside(point: MiningPoint, bounds: LogisticsSnapshotDto["bounds"]): boolean {
  return point.x >= bounds.minX && point.x <= bounds.maxX && point.y >= bounds.minY && point.y <= bounds.maxY;
}

function rotateVector(dx: number, dy: number, rotation: number): { dx: number; dy: number } {
  let result = { dx, dy };
  for (let count = 0; count < ((rotation % 4) + 4) % 4; count += 1) result = { dx: -result.dy, dy: result.dx };
  return result;
}

function matchingPortId(
  blockId: string,
  role: "input" | "output",
  direction: GridDirection,
  rotation = 0,
  snapshot?: MiningSnapshotDto,
): string | null {
  const fact = snapshot?.blockFacts[blockId];
  if (fact === undefined) return null;
  const delta = DELTA[direction];
  const directional = fact.ports.find((port) => {
    if (port.role !== role || port.dx === undefined || port.dy === undefined) return false;
    const rotated = rotateVector(port.dx, port.dy, rotation);
    return rotated.dx === delta.dx && rotated.dy === delta.dy;
  });
  if (directional !== undefined) return directional.id;
  const generic = fact.ports.filter((port) => port.role === role);
  return generic.length === 1 ? generic[0].id : null;
}

function portForIntermediate(
  blockId: string,
  inputFrom: GridDirection,
  outputTo: GridDirection,
  existingRotation: number | undefined,
  snapshot: MiningSnapshotDto,
): { rotation: number; inputPortId: string; outputPortId: string } | null {
  for (const rotation of existingRotation === undefined ? [0, 1, 2, 3] : [existingRotation]) {
    const inputPortId = matchingPortId(blockId, "input", inputFrom, rotation, snapshot);
    const outputPortId = matchingPortId(blockId, "output", outputTo, rotation, snapshot);
    if (inputPortId !== null && outputPortId !== null) return { rotation, inputPortId, outputPortId };
  }
  return null;
}

function existingByPosition(input: LogisticsSnapshotDto): Map<string, ExistingLogisticsFacility> {
  return new Map((input.existingFacilities ?? []).map((facility) => [pointKey(facility.position), facility]));
}

function isOpenPoint(input: LogisticsSnapshotDto, point: MiningPoint, reserved: Set<string>, allowReserved: boolean): boolean {
  if (!inside(point, input.bounds)) return false;
  const key = pointKey(point);
  const existing = existingByPosition(input).has(key);
  if (input.blockedTiles.some((blocked) => pointKey(blocked) === key) && !existing) return false;
  if (!allowReserved && reserved.has(key)) return false;
  return true;
}

type GridState = { point: MiningPoint; entry: GridDirection | null };
type Frontier = GridState & { key: string; g: number; f: number; previous?: Frontier };

/** 每格保留不同入向。旧核心和真实外邻格共用同一队列、计费和回溯，不在搜索中移动目标。 */
function directedGrid(
  meter: BudgetMeter, starts: GridState[], reached: (state: GridState) => boolean,
  cost: (state: GridState, move: (typeof DIRECTIONS)[number], next: MiningPoint) => number | null,
  estimate: (p: MiningPoint) => number,
): SearchResult {
  if (!meter.charge("routeQueries")) return { points: null, expanded: 0, exhausted: true };
  const open: Frontier[] = [];
  const scores = new Map<string, number>();
  const compare = (a: Frontier, b: Frontier) => a.f - b.f || a.g - b.g || a.key.localeCompare(b.key);
  const offer = (point: MiningPoint, entry: GridDirection | null, g: number, previous?: Frontier) => {
    const key = pointKey(point) + "|" + (entry ?? "start");
    if (g + 1e-12 >= (scores.get(key) ?? Infinity)) return;
    scores.set(key, g);
    const next = { key, point, entry, g, f: g + estimate(point), previous };
    let i = open.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (compare(open[parent], next) <= 0) break;
      open[i] = open[parent];
      i = parent;
    }
    open[i] = next;
  };
  for (const start of starts) offer(start.point, start.entry, 0);
  let expanded = 0;
  while (open.length) {
    const current = open[0];
    const last = open.pop()!;
    if (open.length) {
      let i = 0;
      while (i * 2 + 1 < open.length) {
        let child = i * 2 + 1;
        if (child + 1 < open.length && compare(open[child + 1], open[child]) < 0) child++;
        if (compare(last, open[child]) <= 0) break;
        open[i] = open[child];
        i = child;
      }
      open[i] = last;
    }
    if (current.g !== scores.get(current.key)) continue;
    if (!meter.charge("graphNodeExpansions")) return { points: null, expanded, exhausted: true };
    expanded++;
    if (reached(current)) {
      const points: MiningPoint[] = [];
      for (let cursor: Frontier | undefined = current; cursor; cursor = cursor.previous) points.push(cursor.point);
      return { points: points.reverse(), expanded, exhausted: false };
    }
    for (const move of DIRECTIONS) {
      const point = addDirection(current.point, move.direction);
      const step = cost(current, move, point);
      if (step !== null) offer(point, move.direction, current.g + step, current);
    }
  }
  return { points: null, expanded, exhausted: false };
}

function searchGridPath(
  input: LogisticsSnapshotDto,
  meter: BudgetMeter,
  start: MiningPoint,
  goal: MiningPoint,
  options: {
    startDirections?: GridDirection[];
    goalDirections?: GridDirection[];
    reserved?: Set<string>;
    allowReserved?: boolean;
    preferredAxis?: "horizontal" | "vertical";
    corridorCoordinate?: number;
    extraBlocked?: Set<string>;
  } = {},
): SearchResult {
  const reserved = options.reserved ?? new Set<string>();
  const allowReserved = options.allowReserved ?? false;
  const existing = existingByPosition(input);
  return directedGrid(meter, [{ point: start, entry: null }],
    (current) => pointKey(current.point) === pointKey(goal)
      && (options.goalDirections === undefined || current.entry !== null && options.goalDirections.includes(current.entry)),
    (current, move, nextPoint) => {
      const currentExisting = existing.get(pointKey(current.point));
      if (current.entry === null && options.startDirections !== undefined && !options.startDirections.includes(move.direction)) return null;
      if (currentExisting?.outputDirection !== undefined && currentExisting.outputDirection !== null && currentExisting.outputDirection !== move.direction) return null;
      if (currentExisting?.inputFromDirection !== undefined && currentExisting.inputFromDirection !== null && current.entry !== null
        && currentExisting.inputFromDirection !== OPPOSITE[current.entry]) return null;
      const nextKey = pointKey(nextPoint);
      if (!inside(nextPoint, input.bounds)) return null;
      if (options.extraBlocked?.has(nextKey) && nextKey !== pointKey(goal)) return null;
      if (nextKey !== pointKey(goal) && !isOpenPoint(input, nextPoint, reserved, allowReserved)) return null;
      const nextExisting = existing.get(nextKey);
      if (nextExisting?.inputFromDirection !== undefined && nextExisting.inputFromDirection !== null
        && nextExisting.inputFromDirection !== OPPOSITE[move.direction]) return null;
      if (nextExisting !== undefined && nextExisting.acceptsAdditionalInput === false) {
        const preservesOldEdge = currentExisting !== undefined && (input.existingEdges ?? []).some((edge) => (
          edge.fromFacilityId === currentExisting.facilityId && edge.toFacilityId === nextExisting.facilityId
        ));
        if (!preservesOldEdge) return null;
      }
      let stepCost = 1 + (current.entry !== null && current.entry !== move.direction ? 0.1 : 0);
      if (options.preferredAxis !== undefined && options.corridorCoordinate !== undefined) {
        const onCorridor = options.preferredAxis === "horizontal" ? nextPoint.y === options.corridorCoordinate : nextPoint.x === options.corridorCoordinate;
        if (onCorridor) stepCost *= 0.7;
      }
      return stepCost;
    }, (point) => manhattan(point, goal));
}

type DirectedTile = MiningPoint & { rotation: number };
const nativeDir = (d: GridDirection) => DIRECTIONS.findIndex((v) => v.direction === d);

/** 起止点都是运输格。正向从钻口做 A*，反向从全部真实端口和可合流点做多源 Dijkstra。 */
export function findPortRoute(meter: BudgetMeter, query: {
  resourceId: string; outlets: DirectedTile[];
  receivers: (DirectedTile & { resourceIds: readonly string[] })[];
  reverse: boolean; open: (p: MiningPoint) => boolean;
  allows: (p: MiningPoint, incoming: number, outgoing: number) => boolean;
  corridor?: { axis: "horizontal" | "vertical"; coordinate: number };
}): DirectedTile[] | null {
  const { reverse, corridor, open } = query;
  const receivers = query.receivers.filter((p) => p.resourceIds.includes(query.resourceId) && open(p));
  const starts = (reverse ? receivers : query.outlets).filter(open);
  const ends = (reverse ? query.outlets : receivers).filter(open);
  if (!starts.length || !ends.length) return null;
  const last = new Map(ends.map((p) => [pointKey(p), p.rotation]));
  const allowed = (current: GridState, turn: number) => {
    const entry = nativeDir(current.entry!);
    const input = reverse ? (turn + 2) & 3 : entry;
    const output = reverse ? (entry + 2) & 3 : turn;
    return output !== ((input + 2) & 3) && query.allows(current.point, input, output);
  };
  const result = directedGrid(meter, starts.map(({ x, y, rotation }) =>
    ({ point: { x, y }, entry: DIRECTIONS[reverse ? (rotation + 2) & 3 : rotation].direction })),
  (state) => {
    const rotation = last.get(pointKey(state.point));
    return rotation !== undefined && allowed(state, reverse ? (rotation + 2) & 3 : rotation);
  }, (state, move, next) => {
    if (!open(next) || !allowed(state, nativeDir(move.direction))) return null;
    const onLane = corridor && (corridor.axis === "horizontal" ? next.y : next.x) === corridor.coordinate;
    return (move.direction === state.entry ? 1 : 1.1) * (onLane ? 0.7 : 1);
  }, (p) => reverse ? 0 : Math.min(...ends.map((end) => manhattan(p, end))) * (corridor ? 0.7 : 1));
  if (!result.points) return null;
  const points = reverse ? result.points.reverse() : result.points;
  if (new Set(points.map(pointKey)).size !== points.length) return null;
  const terminal = receivers.find((p) => pointKey(p) === pointKey(points.at(-1)!))!;
  return points.map((p, i) => ({
    ...p, rotation: i + 1 === points.length ? terminal.rotation : nativeDir(directionBetween(p, points[i + 1])!),
  }));
}

function sharedStateKey(state: SharedTrunkSearchState): string {
  return `${state.x},${state.y}|${state.entryDir}|${state.outDir ?? "sink"}|${state.role}`;
}

interface ReverseDijkstraField {
  distance: Map<string, number>;
  stateByKey: Map<string, SharedTrunkSearchState>;
  nextByKey: Map<string, string>;
  corePortByKey: Map<string, string>;
}

/** 从全部核心接收面反向做 Dijkstra，路由键包含 (x,y,entryDir,outDir,role)。 */
function reverseMultiSourceDijkstra(input: LogisticsSnapshotDto, meter: BudgetMeter): ReverseDijkstraField | null {
  if (!meter.charge("routeQueries")) return null;
  const existing = existingByPosition(input);
  const distance = new Map<string, number>();
  const stateByKey = new Map<string, SharedTrunkSearchState>();
  const nextByKey = new Map<string, string>();
  const corePortByKey = new Map<string, string>();
  const queue: Array<{ key: string; distance: number }> = [];
  const offer = (state: SharedTrunkSearchState, value: number, nextKey?: string, corePortId?: string): void => {
    const key = sharedStateKey(state);
    if (value + 1e-12 >= (distance.get(key) ?? Number.POSITIVE_INFINITY)) return;
    distance.set(key, value);
    stateByKey.set(key, state);
    if (nextKey !== undefined) nextByKey.set(key, nextKey);
    if (corePortId !== undefined) corePortByKey.set(key, corePortId);
    queue.push({ key, distance: value });
  };
  for (const core of [...input.coreReceives].sort((a, b) => a.portId.localeCompare(b.portId))) {
    for (const approach of core.approachDirections) {
      offer({ x: core.position.x, y: core.position.y, entryDir: OPPOSITE[approach], outDir: null, role: "core" }, 0, undefined, core.portId);
    }
  }
  while (queue.length > 0) {
    queue.sort((a, b) => a.distance - b.distance || a.key.localeCompare(b.key));
    const head = queue.shift()!;
    if (head.distance !== distance.get(head.key)) continue;
    if (!meter.charge("graphNodeExpansions")) return null;
    const current = stateByKey.get(head.key)!;
    const upstreamDirection = current.entryDir;
    const predecessorPosition = addDirection({ x: current.x, y: current.y }, upstreamDirection);
    if (!isOpenPoint(input, predecessorPosition, new Set(), true)) continue;
    const predecessorExisting = existing.get(pointKey(predecessorPosition));
    const predecessorOutDirection = OPPOSITE[upstreamDirection];
    if (predecessorExisting?.outputDirection !== undefined && predecessorExisting.outputDirection !== null
      && predecessorExisting.outputDirection !== predecessorOutDirection) continue;
    const predecessorBlockId = predecessorExisting?.blockId ?? input.transportBlockIds[0];
    if (predecessorBlockId === undefined || matchingPortId(predecessorBlockId, "output", predecessorOutDirection, predecessorExisting?.rotation ?? 0, input.miningSnapshot) === null) continue;
    const predecessorRole = input.miningSnapshot.blockFacts[predecessorBlockId]?.role ?? "belt";
    const incomingDirections = predecessorExisting?.inputFromDirection !== undefined && predecessorExisting.inputFromDirection !== null
      ? [predecessorExisting.inputFromDirection]
      : DIRECTIONS.map((entry) => entry.direction);
    for (const entryDir of incomingDirections) {
      if (predecessorExisting !== undefined && predecessorExisting.inputFromDirection !== undefined && predecessorExisting.inputFromDirection !== null
        && predecessorExisting.inputFromDirection !== entryDir) continue;
      if (predecessorRole === "crossing" && entryDir !== OPPOSITE[predecessorOutDirection]) continue;
      if (matchingPortId(predecessorBlockId, "input", entryDir, predecessorExisting?.rotation ?? 0, input.miningSnapshot) === null) continue;
      const state: SharedTrunkSearchState = {
        x: predecessorPosition.x,
        y: predecessorPosition.y,
        entryDir,
        outDir: predecessorOutDirection,
        role: predecessorRole,
      };
      offer(state, head.distance + 1, head.key, corePortByKey.get(head.key));
    }
  }
  return { distance, stateByKey, nextByKey, corePortByKey };
}

function routeFromReverseField(
  input: LogisticsSnapshotDto,
  field: ReverseDijkstraField,
  drill: DrillPositionCandidate,
): LogicalRoute | null {
  const options: Array<{ first: GridDirection; stateKey: string; distance: number }> = [];
  for (const outlet of drill.outletPorts) {
    const neighbor = addDirection(drill.position, outlet.direction);
    if (!inside(neighbor, input.bounds) || !isOpenPoint(input, neighbor, new Set(), true)) continue;
    const inputFromDirection = OPPOSITE[outlet.direction];
    for (const [key, state] of field.stateByKey) {
      if (state.x === neighbor.x && state.y === neighbor.y && state.entryDir === inputFromDirection && state.outDir !== null) {
        options.push({ first: outlet.direction, stateKey: key, distance: field.distance.get(key) ?? Number.POSITIVE_INFINITY });
      }
    }
  }
  options.sort((a, b) => a.distance - b.distance || a.first.localeCompare(b.first) || a.stateKey.localeCompare(b.stateKey));
  for (const option of options) {
    const points: MiningPoint[] = [drill.position];
    let cursor: string | undefined = option.stateKey;
    const visited = new Set<string>();
    let corePortId: string | undefined;
    while (cursor !== undefined && !visited.has(cursor)) {
      visited.add(cursor);
      const state = field.stateByKey.get(cursor)!;
      points.push({ x: state.x, y: state.y });
      if (state.role === "core") {
        corePortId = field.corePortByKey.get(cursor);
        break;
      }
      cursor = field.nextByKey.get(cursor);
    }
    if (corePortId === undefined) continue;
    const coreReceive = input.coreReceives.find((core) => core.portId === corePortId);
    if (coreReceive === undefined) continue;
    const pathNoDuplicates = points.filter((point, index) => index === 0 || pointKey(point) !== pointKey(points[index - 1]));
    if (pathNoDuplicates.length < 2) continue;
    return { drill, points: pathNoDuplicates, coreReceive };
  }
  return null;
}

function routeToCore(
  input: LogisticsSnapshotDto,
  meter: BudgetMeter,
  drill: DrillPositionCandidate,
  options: { reserved?: Set<string>; allowReserved?: boolean; preferredAxis?: "horizontal" | "vertical"; corridorCoordinate?: number } = {},
): LogicalRoute | null {
  const possible: LogicalRoute[] = [];
  const startDirections = [...new Set(drill.outletPorts.map((port) => port.direction))].sort();
  for (const core of [...input.coreReceives].sort((a, b) => a.portId.localeCompare(b.portId))) {
    for (const startDirection of startDirections) {
      const search = searchGridPath(input, meter, drill.position, core.position, {
        startDirections: [startDirection],
        goalDirections: core.approachDirections,
        reserved: options.reserved,
        allowReserved: options.allowReserved,
        preferredAxis: options.preferredAxis,
        corridorCoordinate: options.corridorCoordinate,
      });
      if (search.points !== null) possible.push({ drill, points: search.points, coreReceive: core });
      if (meter.exhausted) return null;
    }
  }
  possible.sort((a, b) => a.points.length - b.points.length || a.coreReceive.portId.localeCompare(b.coreReceive.portId) || pointKey(a.points[1] ?? a.points[0]).localeCompare(pointKey(b.points[1] ?? b.points[0])));
  return possible[0] ?? null;
}

function routeViaOutlet(
  input: LogisticsSnapshotDto,
  meter: BudgetMeter,
  drill: DrillPositionCandidate,
  outlet: EdgeOutletCandidate,
  options: { reserved?: Set<string>; allowReserved?: boolean } = {},
): LogicalRoute | null {
  const prefixes: MiningPoint[][] = [];
  for (const startDirection of [...new Set(drill.outletPorts.map((port) => port.direction))].sort()) {
    const prefix = searchGridPath(input, meter, drill.position, outlet.position, {
      startDirections: [startDirection],
      reserved: options.reserved,
      allowReserved: options.allowReserved,
      extraBlocked: new Set(input.coreReceives.map((core) => pointKey(core.position))),
    });
    if (prefix.points !== null) prefixes.push(prefix.points);
    if (meter.exhausted) return null;
  }
  const suffixes: Array<{ points: MiningPoint[]; core: CoreReceiveCandidate }> = [];
  for (const core of [...input.coreReceives].sort((a, b) => a.portId.localeCompare(b.portId))) {
    const suffix = searchGridPath(input, meter, outlet.position, core.position, {
      goalDirections: core.approachDirections,
      reserved: options.reserved,
      allowReserved: true,
    });
    if (suffix.points !== null) suffixes.push({ points: suffix.points, core });
    if (meter.exhausted) return null;
  }
  const combined: LogicalRoute[] = [];
  for (const prefix of prefixes) for (const suffix of suffixes) {
    combined.push({ drill, points: [...prefix, ...suffix.points.slice(1)], coreReceive: suffix.core });
  }
  combined.sort((a, b) => a.points.length - b.points.length || a.coreReceive.portId.localeCompare(b.coreReceive.portId));
  return combined[0] ?? null;
}

function routeViaBridge(
  input: LogisticsSnapshotDto,
  meter: BudgetMeter,
  drill: DrillPositionCandidate,
  pair: BridgePairCandidate,
): LogicalRoute | null {
  const sameAxis = pair.source.x === pair.destination.x || pair.source.y === pair.destination.y;
  const span = manhattan(pair.source, pair.destination);
  if (!sameAxis || pair.range < 2 || span < 2 || span > Math.min(3, pair.range) || !pair.directionVerified
    || pair.configuredLink === null || pair.configuredLink === -1) return null;
  const prefixOptions: MiningPoint[][] = [];
  for (const startDirection of [...new Set(drill.outletPorts.map((port) => port.direction))].sort()) {
    const prefix = searchGridPath(input, meter, drill.position, pair.source, {
      startDirections: [startDirection],
      extraBlocked: new Set([pointKey(pair.destination)]),
      allowReserved: true,
    });
    if (prefix.points !== null) prefixOptions.push(prefix.points);
    if (meter.exhausted) return null;
  }
  const suffixOptions: Array<{ points: MiningPoint[]; core: CoreReceiveCandidate }> = [];
  for (const core of input.coreReceives) {
    const suffix = searchGridPath(input, meter, pair.destination, core.position, {
      goalDirections: core.approachDirections,
      extraBlocked: new Set([pointKey(pair.source)]),
      allowReserved: true,
    });
    if (suffix.points !== null) suffixOptions.push({ points: suffix.points, core });
    if (meter.exhausted) return null;
  }
  const routes: LogicalRoute[] = [];
  for (const prefix of prefixOptions) for (const suffix of suffixOptions) {
    routes.push({ drill, points: [...prefix, ...suffix.points], coreReceive: suffix.core, bridgePair: pair });
  }
  routes.sort((a, b) => a.points.length - b.points.length || a.coreReceive.portId.localeCompare(b.coreReceive.portId));
  return routes[0] ?? null;
}

function bridgeIds(pair: BridgePairCandidate): { sourceId: string; destinationId: string } {
  return {
    sourceId: pair.sourceFacilityId ?? `bridge-source-${pair.pairId}`,
    destinationId: pair.destinationFacilityId ?? `bridge-destination-${pair.pairId}`,
  };
}

function chooseRotation(fact: MiningSnapshotDto["blockFacts"][string], inputFrom: GridDirection | null, outputTo: GridDirection | null): number | null {
  for (let rotation = 0; rotation < 4; rotation += 1) {
    const inputOk = inputFrom === null || matchingPortIdByFact(fact, "input", inputFrom, rotation) !== null;
    const outputOk = outputTo === null || matchingPortIdByFact(fact, "output", outputTo, rotation) !== null;
    if (inputOk && outputOk) return rotation;
  }
  return null;
}

function matchingPortIdByFact(
  fact: MiningSnapshotDto["blockFacts"][string],
  role: "input" | "output",
  direction: GridDirection,
  rotation: number,
): string | null {
  const delta = DELTA[direction];
  const directional = fact.ports.find((port) => {
    if (port.role !== role || port.dx === undefined || port.dy === undefined) return false;
    const vector = rotateVector(port.dx, port.dy, rotation);
    return vector.dx === delta.dx && vector.dy === delta.dy;
  });
  if (directional !== undefined) return directional.id;
  const generic = fact.ports.filter((port) => port.role === role);
  return generic.length === 1 ? generic[0].id : null;
}

function createCandidate(
  input: LogisticsSnapshotDto,
  strategy: LogisticsStrategy,
  routes: LogicalRoute[],
  transportBlockId: string,
): MiningCandidateDto | null {
  if (routes.length !== input.drillPositions.length || routes.length === 0) return null;
  const snapshot = input.miningSnapshot;
  const existing = existingByPosition(input);
  const specialBridge = new Map<string, { pair: BridgePairCandidate; role: "source" | "destination" }>();
  for (const route of routes) {
    if (route.bridgePair === undefined) continue;
    specialBridge.set(pointKey(route.bridgePair.source), { pair: route.bridgePair, role: "source" });
    specialBridge.set(pointKey(route.bridgePair.destination), { pair: route.bridgePair, role: "destination" });
  }

  const drillByPoint = new Map(input.drillPositions.map((drill) => [pointKey(drill.position), drill]));
  const coreByPoint = new Map(input.coreReceives.map((core) => [pointKey(core.position), core]));
  const placementByPoint = new Map<string, MiningPlacementDto>();
  const pointRole = new Map<string, "drill" | "transport" | "core">();
  for (const route of routes) {
    for (let index = 0; index < route.points.length; index += 1) {
      const point = route.points[index];
      const key = pointKey(point);
      if (index === 0) {
        const drill = drillByPoint.get(key);
        if (drill === undefined) return null;
        placementByPoint.set(key, { facilityId: drill.facilityId, blockId: drill.blockId, position: drill.position, rotation: drill.rotation ?? 0, reusedExisting: false });
        pointRole.set(key, "drill");
      } else if (index === route.points.length - 1) {
        const core = coreByPoint.get(key);
        if (core === undefined) return null;
        placementByPoint.set(key, { facilityId: core.facilityId, blockId: core.blockId, position: core.position, rotation: 0, reusedExisting: true });
        pointRole.set(key, "core");
      } else if (!placementByPoint.has(key)) {
        const bridge = specialBridge.get(key);
        const old = existing.get(key);
        if (bridge !== undefined) {
          const ids = bridgeIds(bridge.pair);
          const facilityId = bridge.role === "source" ? ids.sourceId : ids.destinationId;
          placementByPoint.set(key, {
            facilityId,
            blockId: bridge.pair.blockId,
            position: point,
            rotation: 0,
            reusedExisting: bridge.pair.existing ?? false,
            ...(bridge.role === "source" ? { linkTargetFacilityId: ids.destinationId } : {}),
          });
        } else if (old !== undefined) placementByPoint.set(key, { ...old });
        else placementByPoint.set(key, { facilityId: `belt-${point.x}-${point.y}-${transportBlockId}`, blockId: transportBlockId, position: point, rotation: 0, reusedExisting: false });
        pointRole.set(key, "transport");
      }
    }
  }

  const rotations = new Map<string, number>();
  const portIds = new Map<string, { inputPortId: string | null; outputPortId: string | null }>();
  for (const route of routes) {
    for (let index = 1; index < route.points.length - 1; index += 1) {
      const point = route.points[index];
      const previous = route.points[index - 1];
      const next = route.points[index + 1];
      const incomingDirection = directionBetween(point, previous);
      const outgoingDirection = directionBetween(point, next);
      if (incomingDirection === null || outgoingDirection === null) {
        const bridge = specialBridge.get(pointKey(point));
        const pair = bridge?.pair;
        const hopDirection = pair === undefined ? null : bridgeAxisDirection(pair.source, pair.destination);
        if (bridge?.role === "source" && hopDirection !== null) {
          const block = snapshot.blockFacts[pair!.blockId];
          const outputPortId = block === undefined ? null : matchingPortId(pair!.blockId, "output", hopDirection, 0, snapshot);
          if (outputPortId === null) return null;
          const current = portIds.get(pointKey(point)) ?? { inputPortId: null, outputPortId: null };
          if (current.outputPortId !== null && current.outputPortId !== outputPortId) return null;
          portIds.set(pointKey(point), { ...current, outputPortId });
          rotations.set(pointKey(point), 0);
          continue;
        }
        if (bridge?.role === "destination" && hopDirection !== null) {
          const block = snapshot.blockFacts[pair!.blockId];
          const inputPortId = block === undefined ? null : matchingPortId(pair!.blockId, "input", OPPOSITE[hopDirection], 0, snapshot);
          if (inputPortId === null) return null;
          const current = portIds.get(pointKey(point)) ?? { inputPortId: null, outputPortId: null };
          if (current.inputPortId !== null && current.inputPortId !== inputPortId) return null;
          portIds.set(pointKey(point), { ...current, inputPortId });
          rotations.set(pointKey(point), 0);
          continue;
        }
        return null;
      }
      const placed = placementByPoint.get(pointKey(point))!;
      const existingFacility = existing.get(pointKey(point));
      const fact = snapshot.blockFacts[placed.blockId];
      if (fact === undefined) return null;
      const ports = portForIntermediate(placed.blockId, incomingDirection, outgoingDirection, existingFacility?.rotation, snapshot);
      if (ports === null) return null;
      rotations.set(pointKey(point), ports.rotation);
      const previousPorts = portIds.get(pointKey(point));
      if (previousPorts !== undefined && (previousPorts.inputPortId !== ports.inputPortId || previousPorts.outputPortId !== ports.outputPortId)) return null;
      portIds.set(pointKey(point), { inputPortId: ports.inputPortId, outputPortId: ports.outputPortId });
    }
  }
  for (const [key, rotation] of rotations) {
    const placement = placementByPoint.get(key);
    if (placement !== undefined) placement.rotation = rotation;
  }

  const edgesById = new Map<string, MiningEdgeDto>();
  const outlets: MiningCandidateDto["outlets"] = [];
  let primaryCorePort = routes[0].coreReceive.portId;
  for (const route of routes) {
    let firstEdgeId: string | null = null;
    for (let index = 0; index < route.points.length - 1; index += 1) {
      const fromPoint = route.points[index];
      const toPoint = route.points[index + 1];
      const fromKey = pointKey(fromPoint);
      const toKey = pointKey(toPoint);
      const fromPlacement = placementByPoint.get(fromKey);
      const toPlacement = placementByPoint.get(toKey);
      if (fromPlacement === undefined || toPlacement === undefined) return null;
      const direction = directionBetween(fromPoint, toPoint);
      let fromPortId: string | null = null;
      let toPortId: string | null = null;
      const sourceDrill = drillByPoint.get(fromKey);
      if (sourceDrill !== undefined) fromPortId = sourceDrill.outletPorts.find((port) => port.direction === direction)?.portId ?? null;
      else {
        const special = specialBridge.get(fromKey);
        if (special?.role === "source" && direction === null) {
          const hop = bridgeAxisDirection(special.pair.source, special.pair.destination);
          fromPortId = hop === null ? null : matchingPortId(fromPlacement.blockId, "output", hop, fromPlacement.rotation, snapshot);
        } else fromPortId = portIds.get(fromKey)?.outputPortId ?? (direction === null ? null : matchingPortId(fromPlacement.blockId, "output", direction, fromPlacement.rotation, snapshot));
      }
      const destinationCore = coreByPoint.get(toKey);
      if (destinationCore !== undefined) toPortId = route.coreReceive.portId;
      else {
        const special = specialBridge.get(toKey);
        if (special?.role === "destination" && direction === null) {
          const hop = bridgeAxisDirection(special.pair.source, special.pair.destination);
          toPortId = hop === null ? null : matchingPortId(toPlacement.blockId, "input", OPPOSITE[hop], toPlacement.rotation, snapshot);
        } else if (special?.role === "source" || special?.role === "destination") {
          const fromDirection = direction === null ? null : OPPOSITE[direction];
          toPortId = fromDirection === null ? null : matchingPortId(toPlacement.blockId, "input", fromDirection, toPlacement.rotation, snapshot);
        } else {
          const fromDirection = direction === null ? null : OPPOSITE[direction];
          toPortId = portIds.get(toKey)?.inputPortId ?? (fromDirection === null ? null : matchingPortId(toPlacement.blockId, "input", fromDirection, toPlacement.rotation, snapshot));
        }
      }
      if (fromPortId === null || toPortId === null) return null;
      const edgeId = `edge-${fromPlacement.facilityId}-${toPlacement.facilityId}-${fromPortId}-${toPortId}`;
      const edge: MiningEdgeDto = {
        edgeId,
        fromFacilityId: fromPlacement.facilityId,
        fromPortId,
        toFacilityId: toPlacement.facilityId,
        toPortId,
      };
      const existingEdge = edgesById.get(edgeId);
      if (existingEdge !== undefined && (existingEdge.fromFacilityId !== edge.fromFacilityId || existingEdge.toFacilityId !== edge.toFacilityId)) return null;
      edgesById.set(edgeId, edge);
      if (index === 0) firstEdgeId = edgeId;
    }
    if (firstEdgeId === null) return null;
    const outlet = route.drill.outletPorts.find((port) => port.portId === edgesById.get(firstEdgeId)?.fromPortId);
    if (outlet === undefined) return null;
    outlets.push({ drillFacilityId: route.drill.facilityId, outletPortId: outlet.portId, outletEdgeId: firstEdgeId });
  }
  const placements = [...new Map([...placementByPoint.values()].map((placement) => [placement.facilityId, placement])).values()]
    .sort((a, b) => a.facilityId.localeCompare(b.facilityId));
  const edges = [...edgesById.values()].sort((a, b) => a.edgeId.localeCompare(b.edgeId));
  const placementById = new Map(placements.map((placement) => [placement.facilityId, placement]));
  const existingById = new Map((input.existingFacilities ?? []).map((facility) => [facility.facilityId, facility]));
  const existingEdgeKeys = new Set((input.existingEdges ?? []).map((edge) => `${edge.fromFacilityId}:${edge.fromPortId}>${edge.toFacilityId}:${edge.toPortId}`));
  for (const edge of edges) {
    const fromExisting = existingById.get(edge.fromFacilityId);
    const toExisting = existingById.get(edge.toFacilityId);
    const edgeKey = `${edge.fromFacilityId}:${edge.fromPortId}>${edge.toFacilityId}:${edge.toPortId}`;
    if (fromExisting !== undefined && toExisting !== undefined && !existingEdgeKeys.has(edgeKey)) return null;
    if (fromExisting !== undefined && (input.existingEdges ?? []).some((oldEdge) => oldEdge.fromFacilityId === fromExisting.facilityId) && !existingEdgeKeys.has(edgeKey)) return null;
    if (toExisting?.acceptsAdditionalInput === false && !existingEdgeKeys.has(edgeKey)) return null;
    if (placementById.get(edge.fromFacilityId)?.reusedExisting === true && fromExisting === undefined) return null;
  }
  const sourceIds = new Set(input.drillPositions.map((drill) => drill.facilityId));
  const outgoingCount = new Map<string, number>();
  for (const edge of edges) outgoingCount.set(edge.fromFacilityId, (outgoingCount.get(edge.fromFacilityId) ?? 0) + 1);
  if ([...sourceIds].some((id) => outgoingCount.get(id) !== 1) || [...outgoingCount.values()].some((count) => count !== 1)) return null;
  const core = routes[0].coreReceive;
  const rawCandidate = {
    candidateId: "pending",
    algorithmId: strategy,
    placements,
    edges,
    outlets: outlets.sort((a, b) => a.drillFacilityId.localeCompare(b.drillFacilityId)),
    destination: { coreFacilityId: core.facilityId, coreReceivePortId: primaryCorePort },
  } satisfies MiningCandidateDto;
  const identity = candidateIdentity(rawCandidate);
  return { ...rawCandidate, candidateId: `layout-${identity.slice(0, 18)}` };
}

function candidateIdentity(candidate: MiningCandidateDto): string {
  const identity = {
    placements: candidate.placements.map((placement) => ({ facilityId: placement.facilityId, blockId: placement.blockId, position: placement.position, rotation: placement.rotation, reusedExisting: placement.reusedExisting, linkTargetFacilityId: placement.linkTargetFacilityId ?? null })).sort((a, b) => a.facilityId.localeCompare(b.facilityId)),
    edges: candidate.edges.map((edge) => ({ from: edge.fromFacilityId, fromPort: edge.fromPortId, to: edge.toFacilityId, toPort: edge.toPortId })).sort((a, b) => `${a.from}:${a.fromPort}:${a.to}:${a.toPort}`.localeCompare(`${b.from}:${b.fromPort}:${b.to}:${b.toPort}`)),
    destination: candidate.destination,
  };
  return hash(JSON.stringify(identity));
}

function hash(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    first = Math.imul(first ^ value.charCodeAt(index), 0x01000193) >>> 0;
    second = Math.imul(second ^ (value.charCodeAt(index) + index), 0x85ebca6b) >>> 0;
  }
  return `${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}${(first ^ second).toString(16).padStart(8, "0")}`;
}

function routeSupply(input: LogisticsSnapshotDto, drillId: string): RateFact {
  return input.miningSnapshot.drills.find((drill) => drill.facilityId === drillId)?.supplyRate ?? { state: "unknown", reasonCode: "MINING_RATE_UNKNOWN" };
}

function capacityAtPoint(input: LogisticsSnapshotDto, point: MiningPoint, blockId: string, reusedExisting: boolean): CapacityLedgerFact {
  const key = `belt_tile:${pointKey(point)}`;
  const explicit = input.miningSnapshot.capacities.find((capacity) => capacity.key.kind === "belt_tile" && `belt_tile:${pointKey(capacity.key.position)}` === key);
  if (explicit !== undefined) {
    return {
      nominalCapacityRate: explicit.nominalCapacityRate,
      externalReservedRate: explicit.externalReservedRate,
      assignedRate: { state: "known", value: 0 },
    };
  }
  const block = input.miningSnapshot.blockFacts[blockId];
  return {
    nominalCapacityRate: block?.nominalCapacityRate ?? { state: "unknown", reasonCode: "NO_CAPACITY_PROFILE" },
    externalReservedRate: block?.externalReservedRate ?? (reusedExisting ? { state: "unknown", reasonCode: "EXTERNAL_CAPACITY_UNKNOWN" } : { state: "known", value: 0 }),
    assignedRate: { state: "known", value: 0 },
  };
}

/** 整条后缀任一 K、E 或既有分配未知时，返回 unknown，不略过未知段。 */
export function minRemainingCapacity(resources: CapacityLedgerFact[]): RateFact {
  if (resources.length === 0) return { state: "known", value: Number.MAX_SAFE_INTEGER };
  const remaining: number[] = [];
  for (const resource of resources) {
    if (resource.nominalCapacityRate.state !== "known") return { state: "unknown", reasonCode: resource.nominalCapacityRate.reasonCode };
    if (resource.externalReservedRate.state !== "known") return { state: "unknown", reasonCode: resource.externalReservedRate.reasonCode };
    if (resource.assignedRate.state !== "known") return { state: "unknown", reasonCode: resource.assignedRate.reasonCode };
    remaining.push(Math.max(0, resource.nominalCapacityRate.value - resource.externalReservedRate.value - resource.assignedRate.value));
  }
  return { state: "known", value: Math.min(...remaining) };
}

function cycleExists(edges: MiningEdgeDto[]): boolean {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const values = outgoing.get(edge.fromFacilityId) ?? [];
    values.push(edge.toFacilityId);
    outgoing.set(edge.fromFacilityId, values);
  }
  const active = new Set<string>();
  const complete = new Set<string>();
  const visit = (node: string): boolean => {
    if (active.has(node)) return true;
    if (complete.has(node)) return false;
    active.add(node);
    for (const next of outgoing.get(node) ?? []) if (visit(next)) return true;
    active.delete(node);
    complete.add(node);
    return false;
  };
  return [...outgoing.keys()].some((node) => visit(node));
}

/** 纯函数线路增量试排，可供后续 joint_beam_search 复用。 */
export function tryRouteIncrement(state: RouteIncrementState, increment: RouteIncrement): RouteIncrementResult {
  const rejected = (reasonCode: PlanningReasonCode): RouteIncrementResult => ({ accepted: false, state, reasonCode });
  if (state.attachedDrillFacilityIds.includes(increment.drillFacilityId)) return rejected("UNSUPPORTED_FLOW_TOPOLOGY");
  if (increment.minRemainingCapacity.state !== "known") return rejected(increment.minRemainingCapacity.reasonCode);
  if (increment.minRemainingCapacity.value <= 0) return rejected("JOINT_CAPACITY_LIMIT");
  const mergedEdges = [...state.edges];
  for (const edge of increment.edges) {
    if (!mergedEdges.some((existing) => existing.edgeId === edge.edgeId)) mergedEdges.push(edge);
  }
  if (cycleExists(mergedEdges)) return rejected("UNSUPPORTED_FLOW_TOPOLOGY");
  const uniquePoints = new Map([...state.occupiedPositions, ...increment.occupiedPositions].map((point) => [pointKey(point), point]));
  return {
    accepted: true,
    reasonCode: null,
    state: {
      edges: mergedEdges,
      occupiedPositions: [...uniquePoints.values()].sort(comparePoint),
      attachedDrillFacilityIds: [...state.attachedDrillFacilityIds, increment.drillFacilityId].sort(),
    },
  };
}

/** 只用全部已证上界构造剪枝上界；未知事实会取消剪枝结论。 */
export function provenDeliveryUpperBound(input: DeliveryUpperBoundInput): number | null {
  if (input.currentDeliveredRate.state !== "known"
    || input.remainingDrillSupplyRate.state !== "known"
    || input.coreRemainingCapacityRate.state !== "known"
    || input.openOutletCapacityRates.some((fact) => fact.state !== "known")
    || input.permittedRouteCapacityRates.some((fact) => fact.state !== "known")) return null;
  const current = input.currentDeliveredRate.value;
  const remaining = input.remainingDrillSupplyRate.value;
  const core = input.coreRemainingCapacityRate.value;
  const outlet = input.openOutletCapacityRates.reduce((sum, fact) => sum + (fact.state === "known" ? fact.value : 0), 0);
  const route = input.permittedRouteCapacityRates.reduce((sum, fact) => sum + (fact.state === "known" ? fact.value : 0), 0);
  return Math.min(current + remaining, core, outlet, route);
}

function commonSuffixRemaining(input: LogisticsSnapshotDto, routes: LogicalRoute[], next: LogicalRoute): RateFact {
  const priorPositions = new Set(routes.flatMap((route) => route.points.slice(1, -1).map(pointKey)));
  const sharedIndex = next.points.findIndex((point, index) => index > 0 && index < next.points.length - 1 && priorPositions.has(pointKey(point)));
  const priorSupplyByPoint = new Map<string, number>();
  const priorSupplyByDrill = new Map<string, number>();
  for (const route of routes) {
    const supply = routeSupply(input, route.drill.facilityId);
    if (supply.state !== "known") return { state: "unknown", reasonCode: supply.reasonCode };
    priorSupplyByDrill.set(route.drill.facilityId, supply.value);
    for (const point of route.points.slice(1, -1)) priorSupplyByPoint.set(pointKey(point), (priorSupplyByPoint.get(pointKey(point)) ?? 0) + supply.value);
  }
  const resources: CapacityLedgerFact[] = [];
  for (const point of sharedIndex < 0 ? [] : next.points.slice(sharedIndex, -1)) {
    const old = existingByPosition(input).get(pointKey(point));
    const blockId = old?.blockId ?? input.transportBlockIds[0];
    if (blockId === undefined) return { state: "unknown", reasonCode: "NO_CAPACITY_PROFILE" };
    const capacity = capacityAtPoint(input, point, blockId, old?.reusedExisting ?? false);
    capacity.assignedRate = { state: "known", value: priorSupplyByPoint.get(pointKey(point)) ?? 0 };
    resources.push(capacity);
  }
  const coreGate = input.miningSnapshot.capacities.filter((capacity) => capacity.key.kind === "core_receive"
    && capacity.key.coreFacilityId === next.coreReceive.facilityId && capacity.key.receivePortId === next.coreReceive.portId);
  const priorCoreLoad = routes.filter((route) => route.coreReceive.facilityId === next.coreReceive.facilityId && route.coreReceive.portId === next.coreReceive.portId)
    .reduce((sum, route) => sum + (priorSupplyByDrill.get(route.drill.facilityId) ?? 0), 0);
  for (const gate of coreGate) resources.push({ nominalCapacityRate: gate.nominalCapacityRate, externalReservedRate: gate.externalReservedRate, assignedRate: { state: "known", value: priorCoreLoad } });
  return minRemainingCapacity(resources);
}

function routePointSet(route: LogicalRoute): Set<string> {
  return new Set(route.points.slice(1, -1).map(pointKey));
}

function transportBlockOptions(input: LogisticsSnapshotDto): string[] {
  return [...new Set(input.transportBlockIds)].filter((id) => input.miningSnapshot.blockFacts[id]?.role === "belt").sort();
}

function makeSingleStrategyRoutes(
  input: LogisticsSnapshotDto,
  strategy: "independent_astar" | "comb_layout" | "shared_trunk_dijkstra",
  meter: BudgetMeter,
  axis?: "horizontal" | "vertical",
): LogicalRoute[] | null {
  const drills = [...input.drillPositions].sort((a, b) => {
    if (strategy === "shared_trunk_dijkstra") return a.outletPorts.length - b.outletPorts.length || a.facilityId.localeCompare(b.facilityId);
    return a.facilityId.localeCompare(b.facilityId);
  });
  const routes: LogicalRoute[] = [];
  const reserved = new Set<string>();
  const reverseField = strategy === "shared_trunk_dijkstra" ? reverseMultiSourceDijkstra(input, meter) : null;
  if (strategy === "shared_trunk_dijkstra" && reverseField === null) return null;
  const coordinate = axis === "horizontal"
    ? Math.round(drills.reduce((sum, drill) => sum + drill.position.y, 0) / Math.max(1, drills.length))
    : axis === "vertical"
      ? Math.round(drills.reduce((sum, drill) => sum + drill.position.x, 0) / Math.max(1, drills.length))
      : undefined;
  for (const drill of drills) {
    const route = strategy === "shared_trunk_dijkstra"
      ? routeFromReverseField(input, reverseField!, drill)
      : routeToCore(input, meter, drill, {
        reserved,
        allowReserved: strategy !== "independent_astar",
        preferredAxis: axis,
        corridorCoordinate: coordinate,
      });
    if (route === null || meter.exhausted) return null;
    if (strategy === "shared_trunk_dijkstra" && routes.length > 0) {
      const minRemaining = commonSuffixRemaining(input, routes, route);
      if (minRemaining.state !== "known" || minRemaining.value <= 0) return null;
      const provisional = createCandidate(input, strategy, [...routes, route], transportBlockOptions(input)[0] ?? "");
      if (provisional === null) return null;
      const currentState: RouteIncrementState = {
        edges: createCandidate(input, strategy, routes, transportBlockOptions(input)[0] ?? "")?.edges ?? [],
        occupiedPositions: routes.flatMap((existingRoute) => existingRoute.points.slice(1, -1)),
        attachedDrillFacilityIds: routes.map((existingRoute) => existingRoute.drill.facilityId),
      };
      const candidateEdges = provisional.edges.filter((edge) => !currentState.edges.some((existingEdge) => existingEdge.edgeId === edge.edgeId));
      const transition = tryRouteIncrement(currentState, {
        drillFacilityId: drill.facilityId,
        edges: candidateEdges,
        occupiedPositions: route.points.slice(1, -1),
        minRemainingCapacity: minRemaining,
      });
      if (!transition.accepted) return null;
    }
    routes.push(route);
    for (const point of route.points.slice(1, -1)) reserved.add(pointKey(point));
  }
  return routes;
}

function combinations<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  const walk = (start: number, current: T[]): void => {
    if (current.length === size) {
      result.push([...current]);
      return;
    }
    for (let index = start; index <= values.length - (size - current.length); index += 1) {
      current.push(values[index]);
      walk(index + 1, current);
      current.pop();
    }
  };
  walk(0, []);
  return result;
}

function defaultEdgeOutlets(input: LogisticsSnapshotDto): EdgeOutletCandidate[] {
  const existing = input.edgeOutlets ?? [];
  if (existing.length > 0) return [...existing].sort((a, b) => a.outletId.localeCompare(b.outletId));
  const boundary: EdgeOutletCandidate[] = [];
  for (let x = input.bounds.minX; x <= input.bounds.maxX; x += 1) {
    boundary.push({ outletId: `edge-${x}-${input.bounds.minY}`, position: { x, y: input.bounds.minY } });
    if (input.bounds.maxY !== input.bounds.minY) boundary.push({ outletId: `edge-${x}-${input.bounds.maxY}`, position: { x, y: input.bounds.maxY } });
  }
  for (let y = input.bounds.minY + 1; y < input.bounds.maxY; y += 1) {
    boundary.push({ outletId: `edge-${input.bounds.minX}-${y}`, position: { x: input.bounds.minX, y } });
    if (input.bounds.maxX !== input.bounds.minX) boundary.push({ outletId: `edge-${input.bounds.maxX}-${y}`, position: { x: input.bounds.maxX, y } });
  }
  return boundary.filter((outlet) => !input.blockedTiles.some((blocked) => pointKey(blocked) === pointKey(outlet.position)))
    .sort((a, b) => a.outletId.localeCompare(b.outletId)).slice(0, 8);
}

function makePartitionedRoutes(input: LogisticsSnapshotDto, meter: BudgetMeter, maxOutletCount: number): LogicalRoute[][] {
  const exits = defaultEdgeOutlets(input);
  const allRoutes: LogicalRoute[][] = [];
  for (let count = 1; count <= Math.min(3, maxOutletCount, exits.length); count += 1) {
    for (const chosen of combinations(exits, count)) {
      const routeOptions = new Map<string, Array<{ outlet: EdgeOutletCandidate; route: LogicalRoute }>>();
      for (const drill of input.drillPositions) {
        const choices: Array<{ outlet: EdgeOutletCandidate; route: LogicalRoute }> = [];
        for (const outlet of chosen) {
          const route = routeViaOutlet(input, meter, drill, outlet, { allowReserved: true });
          if (route !== null) choices.push({ outlet, route });
          if (meter.exhausted) return allRoutes;
        }
        choices.sort((a, b) => a.route.points.length - b.route.points.length || a.outlet.outletId.localeCompare(b.outlet.outletId));
        routeOptions.set(drill.facilityId, choices);
      }
      const drillOrder = [...input.drillPositions].sort((a, b) => {
        const left = routeOptions.get(a.facilityId)?.length ?? 0;
        const right = routeOptions.get(b.facilityId)?.length ?? 0;
        return left - right || a.facilityId.localeCompare(b.facilityId);
      });
      const groupLoad = new Map(chosen.map((outlet) => [outlet.outletId, 0]));
      const assignment: LogicalRoute[] = [];
      for (const drill of drillOrder) {
        const supply = routeSupply(input, drill.facilityId);
        const choices = routeOptions.get(drill.facilityId) ?? [];
        if (choices.length === 0) break;
        choices.sort((a, b) => {
          const leftCapacity = input.miningSnapshot.blockFacts[input.transportBlockIds[0] ?? ""]?.nominalCapacityRate;
          const rightCapacity = leftCapacity;
          const leftLoad = leftCapacity?.state === "known" ? (groupLoad.get(a.outlet.outletId) ?? 0) / Math.max(EPSILON, leftCapacity.value) : Number.POSITIVE_INFINITY;
          const rightLoad = rightCapacity?.state === "known" ? (groupLoad.get(b.outlet.outletId) ?? 0) / Math.max(EPSILON, rightCapacity.value) : Number.POSITIVE_INFINITY;
          return leftLoad - rightLoad || a.route.points.length - b.route.points.length || a.outlet.outletId.localeCompare(b.outlet.outletId);
        });
        const chosenRoute = choices[0].route;
        assignment.push(chosenRoute);
        if (supply.state === "known") groupLoad.set(choices[0].outlet.outletId, (groupLoad.get(choices[0].outlet.outletId) ?? 0) + supply.value);
      }
      if (assignment.length === input.drillPositions.length) allRoutes.push(assignment);
      if (meter.exhausted) return allRoutes;
    }
  }
  return allRoutes;
}

function makeBridgeRoutes(input: LogisticsSnapshotDto, meter: BudgetMeter): LogicalRoute[][] {
  const result: LogicalRoute[][] = [];
  const pairs = [...(input.bridgePairs ?? [])].sort((a, b) => a.pairId.localeCompare(b.pairId)).slice(0, 8);
  for (const pair of pairs) {
    const routes: LogicalRoute[] = [];
    for (const drill of input.drillPositions) {
      const route = routeViaBridge(input, meter, drill, pair);
      if (route === null || meter.exhausted) break;
      routes.push(route);
    }
    if (routes.length === input.drillPositions.length && routes.length > 0) result.push(routes);
    if (meter.exhausted) return result;
  }
  return result;
}

function rankForCandidate(
  input: LogisticsSnapshotDto,
  candidate: MiningCandidateDto,
  meter: BudgetMeter,
): { evaluation: EvaluationResult | null; ranking: RankingResult | null } {
  const snapshot = input.miningSnapshot;
  if (candidate.outlets.length !== snapshot.drills.length) return { evaluation: null, ranking: null };
  const evaluation = evaluateMiningCandidate(snapshot, candidate, {
    plannerStats: {
      graphNodeExpansions: meter.used.graphNodeExpansions,
      beamStatesExpanded: meter.used.beamStatesExpanded,
      routeQueries: meter.used.routeQueries,
      candidateChecks: meter.used.candidateChecks,
      preflightCalls: meter.used.preflightCalls,
      candidatesProduced: meter.used.candidateCount,
      truncatedBy: meter.exhausted ? ["BUDGET_EXHAUSTED"] : [],
    },
  });
  if (snapshot.targetRate.state !== "known") return { evaluation, ranking: null };
  const ranking = rankMiningEvaluation(evaluation, {
    profileVersion: snapshot.rankingProfileVersion,
    targetRate: snapshot.targetRate.value,
    materialBudgets: snapshot.materialBudgets,
    maxAdditionalFootprintTiles: snapshot.maxAdditionalFootprintTiles,
  });
  return { evaluation, ranking };
}

function candidateMemoryBytes(candidate: MiningCandidateDto): number {
  return 256 + candidate.placements.length * 192 + candidate.edges.length * 224 + candidate.outlets.length * 96;
}

function chooseBest(candidates: GeneratedMiningCandidate[]): GeneratedMiningCandidate | null {
  const valid = candidates.filter((candidate) => candidate.evaluation?.feasibility.status === "valid");
  const scored = valid.filter((candidate) => candidate.ranking?.status === "scored") as Array<GeneratedMiningCandidate & { evaluation: EvaluationResult; ranking: RankingResult }>;
  if (scored.length > 0) {
    scored.sort((a, b) => compareMiningRankedCandidates({ evaluation: a.evaluation, ranking: a.ranking }, { evaluation: b.evaluation, ranking: b.ranking }));
    return scored[0];
  }
  valid.sort((a, b) => {
    const aRate = a.evaluation?.production.Qin.state === "known" ? a.evaluation.production.Qin.value : -1;
    const bRate = b.evaluation?.production.Qin.state === "known" ? b.evaluation.production.Qin.value : -1;
    return Math.abs(aRate - bRate) > EPSILON ? bRate - aRate : a.candidate.candidateId.localeCompare(b.candidate.candidateId);
  });
  return valid[0] ?? null;
}

/** 按规范化放置和有向拓扑去重，所有搜索均为纯函数且不访问游戏状态。 */
export function generateLogisticsCandidates(input: LogisticsSnapshotDto, options: LogisticsSearchOptions): LogisticsSearchResult {
  const deterministic = options.deterministic ?? true;
  const meter = new BudgetMeter(options.budget, !deterministic);
  const strategies = options.strategies ?? ["independent_astar", "comb_layout", "shared_trunk_dijkstra", "partitioned_outlets", "bridge_lattice"];
  const transportBlocks = transportBlockOptions(input);
  const generated = new Map<string, GeneratedMiningCandidate>();
  const outcomes: StrategyOutcome[] = [];
  for (const strategy of [...strategies]) {
    if (meter.exhausted) {
      outcomes.push({ strategy, completeCandidateCount: 0, status: "BUDGET_EXHAUSTED" });
      continue;
    }
    const routeSets: LogicalRoute[][] = [];
    if (strategy === "independent_astar") {
      const first = makeSingleStrategyRoutes(input, strategy, meter);
      if (first !== null) routeSets.push(first);
      if (!meter.exhausted && input.drillPositions.length > 1) {
        const reversed = { ...input, drillPositions: [...input.drillPositions].reverse() };
        const second = makeSingleStrategyRoutes(reversed, strategy, meter);
        if (second !== null) routeSets.push(second);
      }
    } else if (strategy === "comb_layout") {
      for (const axis of ["horizontal", "vertical"] as const) {
        const routes = makeSingleStrategyRoutes(input, strategy, meter, axis);
        if (routes !== null) routeSets.push(routes);
        if (meter.exhausted) break;
      }
    } else if (strategy === "shared_trunk_dijkstra") {
      const routes = makeSingleStrategyRoutes(input, strategy, meter);
      if (routes !== null) routeSets.push(routes);
    } else if (strategy === "partitioned_outlets") {
      routeSets.push(...makePartitionedRoutes(input, meter, options.maxOutletCount ?? 3));
    } else if (strategy === "bridge_lattice") {
      routeSets.push(...makeBridgeRoutes(input, meter));
    }
    let completeCandidateCount = 0;
    for (const routes of routeSets) {
      if (meter.exhausted || !meter.charge("candidateChecks")) break;
      let candidate: MiningCandidateDto | null = null;
      for (const blockId of transportBlocks) {
        candidate = createCandidate(input, strategy, routes, blockId);
        if (candidate !== null) break;
      }
      if (candidate === null) continue;
      completeCandidateCount += 1;
      const identity = candidateIdentity(candidate);
      const existing = generated.get(identity);
      if (existing !== undefined) {
        if (!existing.sourceStrategies.includes(strategy)) existing.sourceStrategies.push(strategy);
        existing.sourceStrategies.sort();
        continue;
      }
      if (!meter.charge("candidateCount") || !meter.charge("memoryBytes", candidateMemoryBytes(candidate))) break;
      const ranked = rankForCandidate(input, candidate, meter);
      generated.set(identity, { candidate, sourceStrategies: [strategy], ...ranked });
    }
    outcomes.push({ strategy, completeCandidateCount, status: meter.exhausted ? "BUDGET_EXHAUSTED" : completeCandidateCount > 0 ? "COMPLETE" : "NO_COMPLETE_CANDIDATE" });
  }
  const candidates = [...generated.values()].sort((a, b) => a.candidate.candidateId.localeCompare(b.candidate.candidateId));
  const reasonCodes: PlanningReasonCode[] = meter.exhausted ? ["BUDGET_EXHAUSTED"] : [];
  return {
    status: meter.exhausted ? "BUDGET_EXHAUSTED" : "COMPLETED",
    reasonCodes,
    candidates,
    bestCandidate: chooseBest(candidates),
    usage: { ...meter.used },
    strategyOutcomes: outcomes,
    deterministic,
  };
}

export function generateIndependentAstar(input: LogisticsSnapshotDto, budget: LogisticsSearchBudget): LogisticsSearchResult {
  return generateLogisticsCandidates(input, { strategies: ["independent_astar"], budget, deterministic: true });
}

export function generateCombLayout(input: LogisticsSnapshotDto, budget: LogisticsSearchBudget): LogisticsSearchResult {
  return generateLogisticsCandidates(input, { strategies: ["comb_layout"], budget, deterministic: true });
}

export function generateSharedTrunkDijkstra(input: LogisticsSnapshotDto, budget: LogisticsSearchBudget): LogisticsSearchResult {
  return generateLogisticsCandidates(input, { strategies: ["shared_trunk_dijkstra"], budget, deterministic: true });
}

export function generatePartitionedOutlets(input: LogisticsSnapshotDto, budget: LogisticsSearchBudget): LogisticsSearchResult {
  return generateLogisticsCandidates(input, { strategies: ["partitioned_outlets"], budget, deterministic: true });
}

export function generateBridgeLattice(input: LogisticsSnapshotDto, budget: LogisticsSearchBudget): LogisticsSearchResult {
  return generateLogisticsCandidates(input, { strategies: ["bridge_lattice"], budget, deterministic: true });
}

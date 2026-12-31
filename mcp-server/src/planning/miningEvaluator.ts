import { createHash } from "node:crypto";
import {
  EvaluationResultSchema,
  PLANNING_CONTRACT_VERSION,
  RankingResultSchema,
  type EvaluationResult,
  type PlanningReasonCode,
  type RankingResult,
} from "./contracts.js";

/** 评价器只接受事实快照；候选不能携带容量、成本或流量结论。 */
export type RateFact =
  | { state: "known"; value: number }
  | { state: "unknown"; reasonCode: PlanningReasonCode };

export interface MiningPoint {
  x: number;
  y: number;
}

export interface MiningPortFact {
  id: string;
  role: "input" | "output";
  dx?: number;
  dy?: number;
}

export interface MiningBlockFact {
  role: "drill" | "belt" | "bridge" | "crossing" | "core";
  ports: MiningPortFact[];
  acceptsItems: boolean;
  itemFilter?: string[] | Record<string, boolean | null> | null;
  footprintOffsets: MiningPoint[];
  constructionCost?: Record<string, number>;
  nominalCapacityRate?: RateFact;
  externalReservedRate?: RateFact;
  bridgeRange?: number;
}

export interface MiningDrillFact {
  facilityId: string;
  supplyRate: RateFact;
  coveredOreTiles: MiningPoint[];
}

export interface MiningCapacityFact {
  key: {
    kind: "belt_tile";
    position: MiningPoint;
  } | {
    kind: "bridge_pair";
    source: MiningPoint;
    destination: MiningPoint;
  } | {
    kind: "crossing_axis";
    position: MiningPoint;
    axis: "horizontal" | "vertical";
  } | {
    kind: "core_receive";
    coreFacilityId: string;
    receivePortId: string;
  };
  nominalCapacityRate: RateFact;
  externalReservedRate: RateFact;
  reusedExistingSegment: boolean;
  evidenceRefs: string[];
}

export interface MiningBridgeLinkFact {
  sourceFacilityId: string;
  /** `-1` is normalized to null, the native unlinked state. */
  configuredLink: string | number | null;
  destinationFacilityId: string | null;
  directionVerified: boolean;
}

export interface MiningSnapshotDto {
  snapshotRef: EvaluationResult["snapshotRef"];
  operatingCondition: EvaluationResult["operatingCondition"];
  targetOreResourceId: string;
  targetRate: RateFact;
  targetCoreFacilityId: string;
  oreTiles: number | null;
  oreTilesReasonCode?: PlanningReasonCode;
  blockFacts: Record<string, MiningBlockFact>;
  drills: MiningDrillFact[];
  capacities: MiningCapacityFact[];
  bridgeLinks?: MiningBridgeLinkFact[];
  /** 省略表示连续接收工况下的虚拟核心目标，没有独立数值门。 */
  coreReceiveCapacity?: MiningCapacityFact;
  existingOccupiedTiles: MiningPoint[];
  materialBudgets: Array<{ materialId: string; limit: { kind: "bounded"; value: number } | { kind: "unbounded" } }>;
  maxAdditionalFootprintTiles: { kind: "bounded"; value: number } | { kind: "unbounded" };
  rankingProfileVersion: string;
  gameVersion: string;
  contentDataDigest: string;
}

export interface MiningPlacementDto {
  facilityId: string;
  blockId: string;
  position: MiningPoint;
  rotation: number;
  reusedExisting: boolean;
  linkTargetFacilityId?: string | null;
}

export interface MiningEdgeDto {
  edgeId: string;
  fromFacilityId: string;
  fromPortId: string;
  toFacilityId: string;
  toPortId: string;
}

export interface MiningOutletDto {
  drillFacilityId: string;
  outletPortId: string;
  outletEdgeId: string;
}

export interface MiningCandidateDto {
  candidateId: string;
  algorithmId: EvaluationResult["algorithmId"];
  placements: MiningPlacementDto[];
  edges: MiningEdgeDto[];
  outlets: MiningOutletDto[];
  destination: { coreFacilityId: string; coreReceivePortId: string };
  /** 可选的已验证证据引用；不接受候选自行声明的容量与成本。 */
  evidenceRefs?: string[];
}

export interface MiningEvaluationOptions {
  plannerStats?: EvaluationResult["plannerStats"];
  evaluationId?: string;
  evaluatorVersion?: string;
}

export interface MiningRankingOptions {
  rankingId?: string;
  profileVersion: string;
  targetRate: number;
  materialBudgets: MiningSnapshotDto["materialBudgets"];
  maxAdditionalFootprintTiles: MiningSnapshotDto["maxAdditionalFootprintTiles"];
}

type CapacityKey = MiningCapacityFact["key"];
type GraphEdge = MiningEdgeDto & { capacityId: string | null };
type FlowValue = { value: number | null; reasonCode: PlanningReasonCode | null };
type BoundedRatio = EvaluationResult["production"]["realizationRatio"];
type UnboundedRatio = EvaluationResult["target"]["targetAchievementRatio"];

const EPSILON = 1e-9;
const REASON = {
  budget: "BUDGET_EXHAUSTED",
  unsupported: "UNSUPPORTED_FLOW_TOPOLOGY",
  capacity: "CAPACITY_UNKNOWN",
  external: "EXTERNAL_CAPACITY_UNKNOWN",
  noProfile: "NO_CAPACITY_PROFILE",
  core: "CORE_RECEIVE_UNKNOWN",
  route: "NO_ROUTE_TO_CORE",
  direction: "BELT_DIRECTION_MISMATCH",
  mining: "MINING_RATE_UNKNOWN",
  unknown: "UNKNOWN_REASON",
  division: "DIVISION_BY_ZERO",
  material: "MATERIAL_BUDGET_EXCEEDED",
  spatial: "SPATIAL_CONFLICT",
} as const satisfies Record<string, PlanningReasonCode>;

function pointKey(point: MiningPoint): string {
  return `${point.x},${point.y}`;
}

type CardinalDirection = "north" | "east" | "south" | "west";
const CARDINAL_DIRECTIONS: CardinalDirection[] = ["north", "east", "south", "west"];
const OPPOSITE_DIRECTION: Record<CardinalDirection, CardinalDirection> = {
  north: "south", east: "west", south: "north", west: "east",
};
const DIRECTION_VECTOR: Record<CardinalDirection, MiningPoint> = {
  north: { x: 0, y: -1 }, east: { x: 1, y: 0 }, south: { x: 0, y: 1 }, west: { x: -1, y: 0 },
};

function rotateVector(vector: MiningPoint, rotation: number): MiningPoint {
  let result = { ...vector };
  for (let turn = 0; turn < ((rotation % 4) + 4) % 4; turn += 1) result = { x: -result.y, y: result.x };
  return result;
}

function directionForPort(port: MiningPortFact, placement: MiningPlacementDto): CardinalDirection | null | undefined {
  if (port.dx === undefined || port.dy === undefined) return undefined;
  const vector = rotateVector({ x: port.dx, y: port.dy }, placement.rotation);
  return CARDINAL_DIRECTIONS.find((direction) => {
    const expected = DIRECTION_VECTOR[direction];
    return expected.x === vector.x && expected.y === vector.y;
  }) ?? null;
}

function footprintTiles(placement: MiningPlacementDto, fact: MiningBlockFact): Set<string> {
  return new Set(collectFootprint(placement.position, fact.footprintOffsets.map((offset) => rotateVector(offset, placement.rotation))).map(pointKey));
}

function contactDirections(source: Set<string>, target: Set<string>): CardinalDirection[] {
  return CARDINAL_DIRECTIONS.filter((direction) => {
    const delta = DIRECTION_VECTOR[direction];
    for (const key of source) {
      const [xText, yText] = key.split(",");
      const nextKey = `${Number(xText) + delta.x},${Number(yText) + delta.y}`;
      if (target.has(nextKey)) return true;
    }
    return false;
  });
}

function bridgeAxisDirection(source: MiningPoint, destination: MiningPoint): CardinalDirection | null {
  if (source.x === destination.x && source.y !== destination.y) return source.y < destination.y ? "south" : "north";
  if (source.y === destination.y && source.x !== destination.x) return source.x < destination.x ? "east" : "west";
  return null;
}

function canonicalCapacityKey(key: CapacityKey): string {
  switch (key.kind) {
    case "belt_tile": return `belt_tile:${pointKey(key.position)}`;
    case "bridge_pair": return `bridge_pair:${pointKey(key.source)}>${pointKey(key.destination)}`;
    case "crossing_axis": return `crossing_axis:${pointKey(key.position)}:${key.axis}`;
    case "core_receive": return `core_receive:${key.coreFacilityId}:${key.receivePortId}`;
  }
}

function known(value: number): EvaluationResult["production"]["Qout"] {
  return { state: "known", value, unit: "item/s", reasonCodes: [] };
}

function unknownRate(reasonCode: PlanningReasonCode): EvaluationResult["production"]["Qout"] {
  return { state: "unknown", value: null, unit: "item/s", reasonCodes: [reasonCode] };
}

function notApplicableRate(reasonCode: PlanningReasonCode): EvaluationResult["production"]["Qout"] {
  return { state: "not_applicable", value: null, unit: "item/s", reasonCodes: [reasonCode] };
}

function knownRatio(value: number): BoundedRatio {
  return { state: "known", value: Math.max(0, Math.min(1, value)), unit: "ratio", reasonCodes: [] };
}

function unrestrictedRatio(value: number): UnboundedRatio {
  return { state: "known", value: Math.max(0, value), unit: "ratio", reasonCodes: [] };
}

function unknownRatio(reasonCode: PlanningReasonCode): BoundedRatio {
  return { state: "unknown", value: null, unit: "ratio", reasonCodes: [reasonCode] };
}

function unknownUnrestrictedRatio(reasonCode: PlanningReasonCode): UnboundedRatio {
  return { state: "unknown", value: null, unit: "ratio", reasonCodes: [reasonCode] };
}

function notApplicableRatio(reasonCode: PlanningReasonCode): BoundedRatio {
  return { state: "not_applicable", value: null, unit: "ratio", reasonCodes: [reasonCode] };
}

function tileMeasurement(value: number | null, reasonCode: PlanningReasonCode = REASON.unknown): EvaluationResult["space"]["oreTiles"] {
  return value === null
    ? { state: "unknown", value: null, unit: "tile", reasonCodes: [reasonCode] }
    : { state: "known", value, unit: "tile", reasonCodes: [] };
}

function reason(code: PlanningReasonCode, fieldPath: string, evidenceRefs: string[] = []): EvaluationResult["unknownReasons"][number] {
  return { code, fieldPath, evidenceRefs: [...new Set(evidenceRefs)].sort() };
}

function comparePoint(a: MiningPoint, b: MiningPoint): number {
  return a.y - b.y || a.x - b.x;
}

function collectFootprint(position: MiningPoint, offsets: MiningPoint[]): MiningPoint[] {
  const points = offsets.map((offset) => ({ x: position.x + offset.x, y: position.y + offset.y }));
  if (points.length === 0) points.push({ ...position });
  return points;
}

function itemFilterAllows(fact: MiningBlockFact, itemId: string): boolean {
  if (!fact.acceptsItems) return false;
  const filter = fact.itemFilter;
  if (filter === undefined || filter === null) return true;
  if (Array.isArray(filter)) return filter.length === 0 || filter.includes(itemId);
  const values = Object.values(filter);
  if (values.every((value) => value === false || value === null)) return true;
  return filter[itemId] === true;
}

function rateFactValue(fact: RateFact | undefined, defaultReason: PlanningReasonCode): FlowValue {
  if (fact === undefined) return { value: null, reasonCode: defaultReason };
  if (fact.state === "known" && Number.isFinite(fact.value) && fact.value >= 0) {
    return { value: fact.value, reasonCode: null };
  }
  return { value: null, reasonCode: fact.state === "unknown" ? fact.reasonCode : defaultReason };
}

function pointFromKey(key: CapacityKey): string {
  return canonicalCapacityKey(key);
}

function deterministicDigest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function deriveCapacityKey(
  edge: MiningEdgeDto,
  placementById: Map<string, MiningPlacementDto>,
  blockById: Map<string, MiningBlockFact>,
  snapshot: MiningSnapshotDto,
): CapacityKey | null {
  const source = placementById.get(edge.fromFacilityId);
  const target = placementById.get(edge.toFacilityId);
  const sourceFact = source === undefined ? undefined : blockById.get(source.facilityId);
  if (source === undefined || sourceFact === undefined) return null;
  if (sourceFact.role === "belt") return { kind: "belt_tile", position: source.position };
  if (sourceFact.role === "bridge") {
    const link = snapshot.bridgeLinks?.find((candidate) => candidate.sourceFacilityId === source.facilityId);
    const targetId = source.reusedExisting
      ? link === undefined || link.configuredLink === -1 || link.configuredLink === null ? null : link.destinationFacilityId
      : source.linkTargetFacilityId ?? null;
    if (source.reusedExisting && link === undefined || !source.reusedExisting && source.linkTargetFacilityId === undefined) return null;
    if (target === undefined || targetId !== edge.toFacilityId) return null;
    return { kind: "bridge_pair", source: source.position, destination: target.position };
  }
  if (sourceFact.role === "crossing") {
    const port = sourceFact.ports.find((candidate) => candidate.id === edge.fromPortId && candidate.role === "output");
    if (port === undefined) return null;
    const direction = directionForPort(port, source);
    if (direction === undefined || direction === null) return null;
    return { kind: "crossing_axis", position: source.position, axis: direction === "east" || direction === "west" ? "horizontal" : "vertical" };
  }
  if (sourceFact.role === "core") {
    const coreCapacity = snapshot.coreReceiveCapacity;
    return coreCapacity?.key.kind === "core_receive" ? coreCapacity.key : null;
  }
  return null;
}

function buildGraph(
  snapshot: MiningSnapshotDto,
  candidate: MiningCandidateDto,
  invalidCodes: Set<PlanningReasonCode>,
): { edges: GraphEdge[]; capacityFacts: Map<string, MiningCapacityFact>; outgoing: Map<string, GraphEdge>; incoming: Map<string, GraphEdge[]>; placementById: Map<string, MiningPlacementDto>; blockById: Map<string, MiningBlockFact>; unsupported: boolean } {
  const placementById = new Map(candidate.placements.map((placement) => [placement.facilityId, placement]));
  const blockById = new Map<string, MiningBlockFact>();
  for (const placement of candidate.placements) {
    const fact = snapshot.blockFacts[placement.blockId];
    if (fact === undefined) invalidCodes.add("PLACEMENT_UNKNOWN");
    else blockById.set(placement.facilityId, fact);
  }
  const capacityFacts = new Map(snapshot.capacities.map((fact) => [canonicalCapacityKey(fact.key), fact]));
  if (snapshot.coreReceiveCapacity !== undefined) {
    capacityFacts.set(canonicalCapacityKey(snapshot.coreReceiveCapacity.key), snapshot.coreReceiveCapacity);
  }

  let unsupported = false;
  const resourceToEdge = new Map<string, string>();
  const edges: GraphEdge[] = candidate.edges.map((edge) => {
    const key = deriveCapacityKey(edge, placementById, blockById, snapshot);
    const keyId = key === null ? null : canonicalCapacityKey(key);
    if (key !== null) {
      const existingEdge = resourceToEdge.get(keyId!);
      if (existingEdge !== undefined && existingEdge !== edge.edgeId) unsupported = true;
      else resourceToEdge.set(keyId!, edge.edgeId);
      if (!capacityFacts.has(keyId!)) {
        const placedSource = placementById.get(edge.fromFacilityId);
        const sourceFact = blockById.get(edge.fromFacilityId);
        const bridgeNeedsCalibration = key.kind === "bridge_pair";
        capacityFacts.set(keyId!, {
          key,
          nominalCapacityRate: bridgeNeedsCalibration ? { state: "unknown", reasonCode: REASON.noProfile } : sourceFact?.nominalCapacityRate ?? { state: "unknown", reasonCode: REASON.noProfile },
          externalReservedRate: sourceFact?.externalReservedRate ?? (placedSource?.reusedExisting === true ? { state: "unknown", reasonCode: REASON.external } : { state: "known", value: 0 }),
          reusedExistingSegment: placedSource?.reusedExisting ?? false,
          evidenceRefs: [],
        });
      }
    }
    return { ...edge, capacityId: keyId };
  });

  const outgoing = new Map<string, GraphEdge>();
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    if (outgoing.has(edge.fromFacilityId)) unsupported = true;
    outgoing.set(edge.fromFacilityId, edge);
    const list = incoming.get(edge.toFacilityId) ?? [];
    list.push(edge);
    incoming.set(edge.toFacilityId, list);
  }
  if (unsupported) invalidCodes.add(REASON.unsupported);
  return { edges, capacityFacts, outgoing, incoming, placementById, blockById, unsupported };
}

function usedCapacityIds(
  candidate: MiningCandidateDto,
  graph: ReturnType<typeof buildGraph>,
): string[] {
  const ids = new Set(graph.edges.flatMap((edge) => edge.capacityId === null ? [] : [edge.capacityId]));
  for (const edge of graph.incoming.get(candidate.destination.coreFacilityId) ?? []) {
    const id = canonicalCapacityKey({
      kind: "core_receive",
      coreFacilityId: candidate.destination.coreFacilityId,
      receivePortId: edge.toPortId,
    });
    if (graph.capacityFacts.has(id)) ids.add(id);
  }
  return [...ids].sort();
}

function validateGraph(
  snapshot: MiningSnapshotDto,
  candidate: MiningCandidateDto,
  graph: ReturnType<typeof buildGraph>,
  invalidCodes: Set<PlanningReasonCode>,
): { connectedDrills: Set<string>; reachedEdges: Set<string>; topology: EvaluationResult["flowTopology"] } {
  const drillFacts = new Map(snapshot.drills.map((drill) => [drill.facilityId, drill]));
  const outletIds = new Set<string>();
  const outletByDrill = new Map<string, MiningOutletDto>();
  for (const outlet of candidate.outlets) {
    if (outletIds.has(outlet.drillFacilityId) || outletByDrill.has(outlet.drillFacilityId)) invalidCodes.add(REASON.unsupported);
    outletIds.add(outlet.drillFacilityId);
    outletByDrill.set(outlet.drillFacilityId, outlet);
  }
  for (const drill of snapshot.drills) {
    const outlet = outletByDrill.get(drill.facilityId);
    const block = graph.blockById.get(drill.facilityId);
    const edge = graph.outgoing.get(drill.facilityId);
    if (outlet === undefined || block?.role !== "drill" || edge === undefined
      || outlet.outletEdgeId !== edge.edgeId || outlet.outletPortId !== edge.fromPortId
      || !block.ports.some((port) => port.id === outlet.outletPortId && port.role === "output")) {
      invalidCodes.add(REASON.route);
    }
  }
  if (candidate.outlets.length !== snapshot.drills.length) invalidCodes.add(REASON.unsupported);
  if (candidate.destination.coreFacilityId !== snapshot.targetCoreFacilityId) invalidCodes.add(REASON.route);
  const corePlacement = graph.placementById.get(candidate.destination.coreFacilityId);
  const coreFact = corePlacement === undefined ? undefined : graph.blockById.get(candidate.destination.coreFacilityId);
  if (coreFact?.role !== "core" || !coreFact.ports.some((port) => port.id === candidate.destination.coreReceivePortId && port.role === "input")) {
    invalidCodes.add(REASON.route);
  }

  for (const edge of graph.edges) {
    const source = graph.blockById.get(edge.fromFacilityId);
    const target = graph.blockById.get(edge.toFacilityId);
    const sourcePort = source?.ports.find((port) => port.id === edge.fromPortId && port.role === "output");
    const targetPort = target?.ports.find((port) => port.id === edge.toPortId && port.role === "input");
    const sourcePlacement = graph.placementById.get(edge.fromFacilityId);
    const targetPlacement = graph.placementById.get(edge.toFacilityId);
    if (sourcePort === undefined || targetPort === undefined || sourcePlacement === undefined || targetPlacement === undefined || source === undefined || target === undefined) {
      invalidCodes.add(REASON.direction);
      continue;
    }
    let bridgeHop = false;
    let expectedDirection: CardinalDirection | null = null;
    if (source.role === "bridge") {
      const link = snapshot.bridgeLinks?.find((candidate) => candidate.sourceFacilityId === edge.fromFacilityId);
      const hasLinkDeclaration = sourcePlacement.reusedExisting
        ? link !== undefined && link.configuredLink !== -1 && link.configuredLink !== null
        : sourcePlacement.linkTargetFacilityId !== undefined && sourcePlacement.linkTargetFacilityId !== null;
      if (hasLinkDeclaration) {
        bridgeHop = true;
        const targetId = sourcePlacement.reusedExisting
          ? link?.configuredLink === -1 || link?.configuredLink === null ? null : link?.destinationFacilityId ?? null
          : sourcePlacement.linkTargetFacilityId ?? null;
        if (targetId === null || targetId !== edge.toFacilityId || target.role !== "bridge" || (sourcePlacement.reusedExisting && !link?.directionVerified)) {
          invalidCodes.add(REASON.direction);
        } else {
          const range = source.bridgeRange;
          expectedDirection = bridgeAxisDirection(sourcePlacement.position, targetPlacement.position);
          const span = Math.abs(sourcePlacement.position.x - targetPlacement.position.x) + Math.abs(sourcePlacement.position.y - targetPlacement.position.y);
          const rangeInvalid = !sourcePlacement.reusedExisting && (range === undefined || span < 2 || span > Math.min(3, range));
          if (expectedDirection === null || rangeInvalid) invalidCodes.add(REASON.direction);
          if (sourcePlacement.reusedExisting && link?.directionVerified !== true) invalidCodes.add(REASON.direction);
        }
      }
    }
    if (!bridgeHop) {
      const directions = contactDirections(footprintTiles(sourcePlacement, source), footprintTiles(targetPlacement, target));
      if (directions.length !== 1) {
        invalidCodes.add(REASON.route);
      } else {
        expectedDirection = directions[0];
      }
    }
    if (expectedDirection !== null) {
      const sourceDirection = directionForPort(sourcePort, sourcePlacement);
      const targetDirection = directionForPort(targetPort, targetPlacement);
      if (sourceDirection === null || targetDirection === null
        || sourceDirection !== undefined && sourceDirection !== expectedDirection
        || targetDirection !== undefined && targetDirection !== OPPOSITE_DIRECTION[expectedDirection]) {
        invalidCodes.add(REASON.direction);
      }
    }
    if (!target.acceptsItems) invalidCodes.add(REASON.direction);
    if (target.role !== "core" && !itemFilterAllows(target, snapshot.targetOreResourceId)) invalidCodes.add(REASON.direction);
    if (target.role === "core" && edge.toFacilityId !== snapshot.targetCoreFacilityId) invalidCodes.add(REASON.route);
  }

  const connectedDrills = new Set<string>();
  const reachedEdges = new Set<string>();
  const active = new Set<string>();
  const complete = new Set<string>();
  const visit = (facilityId: string): boolean => {
    if (facilityId === snapshot.targetCoreFacilityId) return true;
    if (active.has(facilityId)) {
      invalidCodes.add(REASON.unsupported);
      return false;
    }
    if (complete.has(facilityId)) return true;
    active.add(facilityId);
    const edge = graph.outgoing.get(facilityId);
    if (edge === undefined) {
      invalidCodes.add(REASON.route);
      active.delete(facilityId);
      return false;
    }
    const good = visit(edge.toFacilityId);
    if (good) reachedEdges.add(edge.edgeId);
    active.delete(facilityId);
    complete.add(facilityId);
    return good;
  };
  for (const drill of drillFacts.keys()) if (visit(drill)) connectedDrills.add(drill);
  if (reachedEdges.size !== graph.edges.length) invalidCodes.add(REASON.route);

  const sourceOutlets = candidate.outlets
    .slice()
    .sort((a, b) => a.drillFacilityId.localeCompare(b.drillFacilityId))
    .map((outlet) => ({ drillFacilityId: outlet.drillFacilityId, outletPortId: `${outlet.drillFacilityId}:${outlet.outletPortId}`, outletEdgeId: outlet.outletEdgeId }));
  const topologyData = {
    sourceOutlets,
    destination: candidate.destination,
    edges: graph.edges.map((edge) => ({ id: edge.edgeId, from: edge.fromFacilityId, fromPort: edge.fromPortId, to: edge.toFacilityId, toPort: edge.toPortId, capacityId: edge.capacityId })).sort((a, b) => a.id.localeCompare(b.id)),
  };
  const topology: EvaluationResult["flowTopology"] = {
    topologyId: `topology-${deterministicDigest(topologyData).slice(0, 16)}`,
    topologyDigest: deterministicDigest(topologyData),
    sourceOutlets,
    destination: candidate.destination,
    segmentIds: graph.edges.map((edge) => edge.edgeId).sort(),
    support: graph.unsupported
      ? { status: "unsupported", reasonCode: REASON.unsupported }
      : { status: "supported" },
  };
  return { connectedDrills, reachedEdges, topology };
}

interface FlowComputation {
  qin: number | null;
  unknownReason: PlanningReasonCode | null;
  offers: Map<string, FlowValue>;
  preSupply: Map<string, FlowValue>;
  intent: Map<string, FlowValue>;
  assigned: Map<string, FlowValue>;
  coreDemand: FlowValue;
  coreDemandsByCapacity: Map<string, FlowValue>;
}

function computeFlow(
  snapshot: MiningSnapshotDto,
  candidate: MiningCandidateDto,
  graph: ReturnType<typeof buildGraph>,
  relaxedCapacityId?: string,
): FlowComputation {
  const receiver = candidate.destination.coreFacilityId;
  return mergeFlow(snapshot.drills, receiver, graph, (receivePortId) =>
    canonicalCapacityKey({ kind: "core_receive", coreFacilityId: receiver, receivePortId }), relaxedCapacityId);
}

type FlowLimit = Pick<MiningCapacityFact, "nominalCapacityRate" | "externalReservedRate">;
type MergeGraph = Pick<ReturnType<typeof buildGraph>, "edges" | "incoming" | "outgoing"> & {
  capacityFacts: ReadonlyMap<string, FlowLimit>;
};

/** 端口归属由调用方验证。多条入料边可共用一个接收上限，不为每个进料面复制产能。 */
function mergeFlow(
  sources: MiningDrillFact[], receiver: string, graph: MergeGraph,
  receiveKey: (portId: string) => string, relaxedCapacityId?: string,
): FlowComputation {
  const drills = new Map(sources.map((drill) => [drill.facilityId, drill]));
  const memoSupply = new Map<string, FlowValue>();
  const memoIntent = new Map<string, FlowValue>();
  const offers = new Map<string, FlowValue>();
  const preSupply = new Map<string, FlowValue>();
  const intent = new Map<string, FlowValue>();
  const visiting = new Set<string>();
  const intentVisiting = new Set<string>();

  const add = (values: FlowValue[]): FlowValue => {
    const unknown = values.find((value) => value.value === null);
    return unknown ?? { value: values.reduce((total, value) => total + (value.value ?? 0), 0), reasonCode: null };
  };
  const capacityRemaining = (capacityId: string): FlowValue => {
    if (capacityId === relaxedCapacityId || relaxedCapacityId === "__all_capacity__") return { value: Number.POSITIVE_INFINITY, reasonCode: null };
    const fact = graph.capacityFacts.get(capacityId);
    if (fact === undefined) return { value: null, reasonCode: REASON.noProfile };
    const nominal = rateFactValue(fact.nominalCapacityRate, REASON.noProfile);
    const reserved = rateFactValue(fact.externalReservedRate, REASON.external);
    if (nominal.value === null) return nominal;
    if (reserved.value === null) return reserved;
    return { value: Math.max(0, nominal.value - reserved.value), reasonCode: null };
  };
  const intentAt = (facilityId: string): FlowValue => {
    const existing = memoIntent.get(facilityId);
    if (existing !== undefined) return existing;
    if (intentVisiting.has(facilityId)) return { value: null, reasonCode: REASON.unsupported };
    intentVisiting.add(facilityId);
    const values: FlowValue[] = [];
    const drill = drills.get(facilityId);
    if (drill !== undefined) values.push(rateFactValue(drill.supplyRate, REASON.mining));
    for (const edge of graph.incoming.get(facilityId) ?? []) values.push(intentAt(edge.fromFacilityId));
    const result = add(values);
    intentVisiting.delete(facilityId);
    memoIntent.set(facilityId, result);
    return result;
  };
  const offer = (edge: GraphEdge, sourceSupply: FlowValue): FlowValue => {
    preSupply.set(edge.edgeId, sourceSupply);
    intent.set(edge.edgeId, intentAt(edge.fromFacilityId));
    if (sourceSupply.value === null) return sourceSupply;
    if (edge.capacityId === null) return sourceSupply;
    const remaining = capacityRemaining(edge.capacityId);
    if (remaining.value === null) return remaining;
    const result = { value: Math.min(sourceSupply.value, remaining.value), reasonCode: null };
    offers.set(edge.edgeId, result);
    return result;
  };
  const supplyAt = (facilityId: string): FlowValue => {
    const existing = memoSupply.get(facilityId);
    if (existing !== undefined) return existing;
    if (visiting.has(facilityId)) return { value: null, reasonCode: REASON.unsupported };
    visiting.add(facilityId);
    const values: FlowValue[] = [];
    const drill = drills.get(facilityId);
    if (drill !== undefined) values.push(rateFactValue(drill.supplyRate, REASON.mining));
    for (const edge of graph.incoming.get(facilityId) ?? []) {
      const sourceSupply = supplyAt(edge.fromFacilityId);
      values.push(offer(edge, sourceSupply));
    }
    const result = add(values);
    visiting.delete(facilityId);
    memoSupply.set(facilityId, result);
    return result;
  };
  // 先由每个源向接收端递归，确保所有容量门的前置供给与意图均已登记。
  for (const drill of sources) {
    let cursor = drill.facilityId;
    const seen = new Set<string>();
    while (cursor !== receiver && !seen.has(cursor)) {
      seen.add(cursor);
      const edge = graph.outgoing.get(cursor);
      if (edge === undefined) break;
      supplyAt(edge.toFacilityId);
      intentAt(edge.toFacilityId);
      cursor = edge.toFacilityId;
    }
  }

  const coreIncoming = graph.incoming.get(receiver) ?? [];
  const coreEdgesByPort = new Map<string, GraphEdge[]>();
  for (const edge of coreIncoming) {
    const list = coreEdgesByPort.get(edge.toPortId) ?? [];
    list.push(edge);
    coreEdgesByPort.set(edge.toPortId, list);
  }
  const coreGroups: Array<{ edges: GraphEdge[]; demand: FlowValue; accepted: FlowValue; capacityId: string | null }> = [];
  for (const [receivePortId, edges] of [...coreEdgesByPort.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const demand = add(edges.map((edge) => offers.get(edge.edgeId) ?? supplyAt(edge.toFacilityId)));
    const capacityId = receiveKey(receivePortId);
    const hasGate = graph.capacityFacts.has(capacityId);
    const usable = hasGate ? capacityRemaining(capacityId) : { value: Number.POSITIVE_INFINITY, reasonCode: null };
    const accepted: FlowValue = usable.value === null
      ? usable
      : demand.value === null
        ? demand
        : { value: Math.min(demand.value, usable.value), reasonCode: null };
    coreGroups.push({ edges, demand, accepted, capacityId: hasGate ? capacityId : null });
  }
  const coreDemand = add(coreGroups.map((group) => group.demand));
  const total = add(coreGroups.map((group) => group.accepted));
  const qin = total.value;
  const assigned = new Map<string, FlowValue>();
  for (const group of coreGroups) if (group.capacityId !== null) assigned.set(group.capacityId, group.accepted);
  const allocate = (facilityId: string, accepted: FlowValue, active = new Set<string>(), selectedEdges?: GraphEdge[]): void => {
    if (active.has(facilityId)) return;
    active.add(facilityId);
    const childEdges = selectedEdges ?? graph.incoming.get(facilityId) ?? [];
    const localDrill = drills.get(facilityId);
    if (localDrill !== undefined) assigned.set(facilityId, accepted);
    const childOffers = childEdges.map((edge) => offers.get(edge.edgeId) ?? supplyAt(edge.toFacilityId));
    const totalOffer = add(childOffers);
    childEdges.forEach((edge, index) => {
      let edgeAccepted: FlowValue;
      const childOffer = childOffers[index];
      if (accepted.value === null || totalOffer.value === null || childOffer.value === null) {
        edgeAccepted = { value: null, reasonCode: accepted.reasonCode ?? totalOffer.reasonCode ?? childOffer.reasonCode ?? REASON.capacity };
      } else {
        edgeAccepted = { value: totalOffer.value === 0 ? 0 : accepted.value * childOffer.value / totalOffer.value, reasonCode: null };
      }
      assigned.set(edge.edgeId, edgeAccepted);
      if (edge.capacityId !== null) assigned.set(edge.capacityId, edgeAccepted);
      allocate(edge.fromFacilityId, edgeAccepted, new Set(active));
    });
  };
  for (const group of coreGroups) allocate(receiver, group.accepted, new Set(), group.edges);

  // 每个物理资源只出一条记录；同一条共享边的供给与意图已在上游聚合。
  for (const edge of graph.edges) {
    if (edge.capacityId === null) continue;
    if (!preSupply.has(edge.edgeId)) {
      const source = supplyAt(edge.fromFacilityId);
      preSupply.set(edge.edgeId, source);
      intent.set(edge.edgeId, intentAt(edge.fromFacilityId));
      const cap = capacityRemaining(edge.capacityId);
      offers.set(edge.edgeId, source.value === null || cap.value === null
        ? { value: null, reasonCode: source.reasonCode ?? cap.reasonCode }
        : { value: Math.min(source.value, cap.value), reasonCode: null });
    }
  }
  const flowUnknown = total.value === null;
  return {
    qin,
    unknownReason: flowUnknown ? total.reasonCode ?? REASON.capacity : null,
    offers,
    preSupply,
    intent,
    assigned,
    coreDemand,
    coreDemandsByCapacity: new Map(coreGroups.flatMap((group) => group.capacityId === null ? [] : [[group.capacityId, group.demand]])),
  };
}

function rateMeasurement(flow: FlowValue): EvaluationResult["production"]["Qout"] {
  return flow.value === null ? unknownRate(flow.reasonCode ?? REASON.unknown) : known(flow.value);
}

function calculateSpaceAndCost(
  snapshot: MiningSnapshotDto,
  candidate: MiningCandidateDto,
): { space: EvaluationResult["space"]; costs: EvaluationResult["costs"]; costComplete: boolean } {
  const placements = candidate.placements;
  const allTiles = new Map<string, MiningPoint>();
  const newTiles = new Map<string, MiningPoint>();
  const drillTiles = new Map<string, MiningPoint>();
  const newDrillTiles = new Map<string, MiningPoint>();
  const covered = new Map<string, MiningPoint>();
  const occupied = new Set(snapshot.existingOccupiedTiles.map(pointKey));
  const construction = new Map<string, number>();
  const reusedIds = new Set<string>();
  let costComplete = true;
  let missingFootprint = false;
  for (const placement of placements) {
    const fact = snapshot.blockFacts[placement.blockId];
    if (fact === undefined) {
      missingFootprint = true;
      costComplete = false;
      continue;
    }
    const tiles = collectFootprint(placement.position, fact.footprintOffsets);
    for (const tile of tiles) {
      allTiles.set(pointKey(tile), tile);
      if (fact.role === "drill") drillTiles.set(pointKey(tile), tile);
      if (!placement.reusedExisting && !occupied.has(pointKey(tile))) {
        newTiles.set(pointKey(tile), tile);
        if (fact.role === "drill") newDrillTiles.set(pointKey(tile), tile);
      }
    }
    if (placement.reusedExisting) reusedIds.add(placement.facilityId);
    else if (fact.constructionCost === undefined) costComplete = false;
    else for (const [materialId, amount] of Object.entries(fact.constructionCost)) construction.set(materialId, (construction.get(materialId) ?? 0) + amount);
  }
  for (const drill of snapshot.drills) for (const tile of drill.coveredOreTiles) covered.set(pointKey(tile), tile);

  const allPoints = [...allTiles.values()];
  const boundingArea = allPoints.length === 0 ? 0
    : (Math.max(...allPoints.map((point) => point.x)) - Math.min(...allPoints.map((point) => point.x)) + 1)
      * (Math.max(...allPoints.map((point) => point.y)) - Math.min(...allPoints.map((point) => point.y)) + 1);
  const oreTiles = snapshot.oreTiles === null ? tileMeasurement(null, snapshot.oreTilesReasonCode ?? "SCAN_TRUNCATED") : tileMeasurement(snapshot.oreTiles);
  const coveredTiles = snapshot.oreTiles === null ? tileMeasurement(null, snapshot.oreTilesReasonCode ?? "SCAN_TRUNCATED") : tileMeasurement(covered.size);
  const drillFootprint = missingFootprint ? tileMeasurement(null, "PLACEMENT_UNKNOWN") : tileMeasurement(drillTiles.size);
  const facilityFootprint = missingFootprint ? tileMeasurement(null, "PLACEMENT_UNKNOWN") : tileMeasurement(allTiles.size);
  const newFacilityFootprint = missingFootprint ? tileMeasurement(null, "PLACEMENT_UNKNOWN") : tileMeasurement(newTiles.size);
  const additionalFootprint = missingFootprint ? tileMeasurement(null, "PLACEMENT_UNKNOWN") : tileMeasurement(newTiles.size);
  const coverageRatio: BoundedRatio = snapshot.oreTiles === null ? unknownRatio(snapshot.oreTilesReasonCode ?? "SCAN_TRUNCATED")
    : snapshot.oreTiles === 0 ? notApplicableRatio(REASON.division)
      : knownRatio(covered.size / snapshot.oreTiles);
  const utilizationRatio: BoundedRatio = drillTiles.size === 0 ? notApplicableRatio(REASON.division)
    : knownRatio(covered.size / drillTiles.size);
  const amountList = [...construction.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([materialId, amount]) => ({ materialId, amount, unit: "item" as const }));
  return {
    space: {
      oreTiles,
      coveredOreTiles: coveredTiles,
      drillFootprintTiles: drillFootprint,
      facilityFootprintTiles: facilityFootprint,
      newFacilityFootprintTiles: newFacilityFootprint,
      additionalFootprintTiles: additionalFootprint,
      boundingAreaTiles: missingFootprint ? tileMeasurement(null, "PLACEMENT_UNKNOWN") : tileMeasurement(boundingArea),
      coverageRatio,
      utilizationRatio,
    },
    costs: { newConstruction: amountList, replacementConstruction: [], demolition: [], refund: [], reusedFacilityCount: reusedIds.size },
    costComplete,
  };
}

function capacityMetrics(
  graph: Pick<ReturnType<typeof buildGraph>, "edges" | "capacityFacts">,
  flow: FlowComputation,
  usedResourceIds: string[],
): { resources: EvaluationResult["transport"]["capacityResources"]; average: EvaluationResult["transport"]["averageLoadRatio"]; peak: EvaluationResult["transport"]["peakLoadRatio"]; overloaded: number; bottlenecks: EvaluationResult["bottlenecks"] } {
  const edgeByCapacity = new Map<string, GraphEdge>();
  for (const edge of graph.edges) if (edge.capacityId !== null) edgeByCapacity.set(edge.capacityId, edge);
  const resources: EvaluationResult["transport"]["capacityResources"] = [];
  const bottlenecks: EvaluationResult["bottlenecks"] = [];
  let overloaded = 0;
  let totalAssigned = 0;
  let totalUsable = 0;
  let aggregateUnknown: PlanningReasonCode | null = null;
  const knownRatios: number[] = [];
  for (const id of usedResourceIds) {
    const fact = graph.capacityFacts.get(id);
    if (fact === undefined) continue;
    const edge = edgeByCapacity.get(id);
    const nominal = rateFactValue(fact.nominalCapacityRate, REASON.noProfile);
    const reserved = rateFactValue(fact.externalReservedRate, REASON.external);
    const usable: FlowValue = nominal.value === null ? nominal : reserved.value === null ? reserved
      : { value: Math.max(0, nominal.value - reserved.value), reasonCode: null };
    const edgeId = edge?.edgeId;
    const intent = edgeId === undefined ? flow.coreDemandsByCapacity.get(id) ?? flow.coreDemand
      : flow.intent.get(edgeId) ?? { value: null, reasonCode: REASON.unknown };
    const pre = edgeId === undefined ? flow.coreDemandsByCapacity.get(id) ?? flow.coreDemand : flow.preSupply.get(edgeId) ?? { value: null, reasonCode: REASON.unknown };
    const assigned = flow.assigned.get(id) ?? (edgeId === undefined ? (flow.qin === null ? { value: null, reasonCode: flow.unknownReason } : { value: flow.qin, reasonCode: null }) : flow.assigned.get(edgeId) ?? { value: null, reasonCode: REASON.capacity });
    const demandLoad: UnboundedRatio = intent.value === null || usable.value === null
      ? unknownUnrestrictedRatio(intent.reasonCode ?? usable.reasonCode ?? REASON.capacity)
      : usable.value === 0
        ? { state: "not_applicable", value: null, unit: "ratio", reasonCodes: [REASON.division] }
        : unrestrictedRatio(intent.value / usable.value);
    const assignedLoad: BoundedRatio = assigned.value === null || usable.value === null
      ? unknownRatio(assigned.reasonCode ?? usable.reasonCode ?? REASON.capacity)
      : usable.value === 0
        ? notApplicableRatio(REASON.division)
        : knownRatio(assigned.value / usable.value);
    if (intent.value !== null && usable.value !== null && intent.value > usable.value + EPSILON) overloaded += 1;
    if (assigned.value === null || usable.value === null) aggregateUnknown = assigned.reasonCode ?? usable.reasonCode ?? REASON.capacity;
    else if (usable.value > 0) {
      totalAssigned += assigned.value;
      totalUsable += usable.value;
      knownRatios.push(assigned.value / usable.value);
    }
    const touchesProtected = fact.reusedExistingSegment || (reserved.value !== null && reserved.value > 0);
    const resourceId = `capacity-${deterministicDigest(id).slice(0, 16)}`;
    resources.push({
      resourceId,
      key: fact.key,
      nominalCapacityRate: rateMeasurement(nominal),
      externalReservedRate: rateMeasurement(reserved),
      usableCapacityRate: rateMeasurement(usable),
      intentDemandRate: rateMeasurement(intent),
      preLocalCapacitySupplyRate: rateMeasurement(pre),
      assignedRate: rateMeasurement(assigned),
      demandLoadRatio: demandLoad,
      assignedLoadRatio: assignedLoad,
      reusedExistingSegment: fact.reusedExistingSegment,
      externalCapacityReserved: reserved.value !== null && reserved.value > 0,
      touchesProtectedExistingCapacity: touchesProtected,
      evidenceRefs: [...fact.evidenceRefs].sort(),
    });
    if (usable.value !== null && intent.value !== null && intent.value > usable.value + EPSILON) {
      bottlenecks.push({
        type: fact.key.kind === "core_receive" ? "core_receiving" : "transport_capacity",
        reasonCode: fact.key.kind === "core_receive" ? "DESTINATION_CAPACITY_EXCEEDED" : "SHARED_SEGMENT_CAPACITY_EXCEEDED",
        affectedFacilityIds: edge === undefined ? [fact.key.kind === "core_receive" ? fact.key.coreFacilityId : "core"] : [edge.fromFacilityId, edge.toFacilityId].sort(),
        position: fact.key.kind === "belt_tile" || fact.key.kind === "crossing_axis" ? fact.key.position : fact.key.kind === "bridge_pair" ? fact.key.source : null,
        evidenceRefs: [...fact.evidenceRefs].sort(),
        affectedRate: known(Math.max(0, intent.value - usable.value)),
      });
    }
  }
  const unknown = aggregateUnknown !== null;
  const average: EvaluationResult["transport"]["averageLoadRatio"] = unknown ? unknownRatio(aggregateUnknown!) : totalUsable === 0 ? notApplicableRatio(REASON.division) : knownRatio(totalAssigned / totalUsable);
  const peak: EvaluationResult["transport"]["peakLoadRatio"] = unknown ? unknownRatio(aggregateUnknown!) : knownRatios.length === 0 ? notApplicableRatio(REASON.division) : knownRatio(Math.max(...knownRatios));
  return { resources, average, peak, overloaded, bottlenecks };
}

/** 对逐钻核验过的有向路径做限流。交叉器的节点是轴，带的节点是格，物理后缀只登记一次。 */
export function evaluateMiningDelivery(
  paths: { source: MiningDrillFact; segments: MiningCapacityFact[] }[],
  receiverId: string, receiveLimit?: FlowLimit,
) {
  const receiver = "receiver:" + receiverId;
  const sources: MiningDrillFact[] = [];
  const outgoing = new Map<string, GraphEdge>();
  const incoming = new Map<string, GraphEdge[]>();
  const capacityFacts = new Map<string, MiningCapacityFact>();
  function connect(from: string, to: string, capacityId: string | null) {
    const prior = outgoing.get(from);
    if (prior) {
      if (!capacityId || prior.toFacilityId !== to) throw new Error("同一物理资源存在不同出路或重复钻头");
      return;
    }
    const edge = {
      edgeId: "flow:" + from, fromFacilityId: from, toFacilityId: to,
      fromPortId: "out", toPortId: "in", capacityId,
    };
    outgoing.set(from, edge);
    const list = incoming.get(to) ?? [];
    list.push(edge);
    incoming.set(to, list);
  }
  for (const { source, segments } of paths) {
    const id = "source:" + source.facilityId;
    sources.push({ ...source, facilityId: id });
    let next = receiver;
    for (let i = segments.length - 1; i >= 0; i--) {
      const fact = segments[i];
      const key = canonicalCapacityKey(fact.key);
      const from = "segment:" + key;
      capacityFacts.set(key, fact);
      connect(from, next, key);
      next = from;
    }
    connect(id, next, null);
  }
  // 每个 E 表示该段全部既有占用的上界。合流时先合计各独立来路的保留量，
  // 再与该段总保留取大，避免新段把旧货清零，也避免沿途将同一旧流反复相加。
  function preserveIncoming(node: string, local: RateFact): RateFact {
    let total = 0;
    for (const edge of incoming.get(node) ?? []) {
      if (edge.capacityId === null) continue;
      const segment = capacityFacts.get(edge.capacityId)!;
      const carried = preserveIncoming(edge.fromFacilityId, segment.externalReservedRate);
      capacityFacts.set(edge.capacityId, { ...segment, externalReservedRate: carried });
      if (carried.state === "unknown") local = carried;
      else total += carried.value;
    }
    return local.state === "unknown" ? local : { state: "known", value: Math.max(total, local.value) };
  }
  const externalArrival = preserveIncoming(receiver, { state: "known", value: 0 });
  if (receiveLimit) {
    const local = receiveLimit.externalReservedRate;
    const externalReservedRate: RateFact = local.state === "unknown" ? local : externalArrival.state === "unknown"
      ? externalArrival : { state: "known", value: Math.max(local.value, externalArrival.value) };
    receiveLimit = { ...receiveLimit, externalReservedRate };
  }
  const edges = [...outgoing.values()];
  const limits = new Map<string, FlowLimit>(capacityFacts);
  if (receiveLimit) limits.set(receiver, receiveLimit);
  const flow = mergeFlow(sources, receiver, { edges, outgoing, incoming, capacityFacts: limits }, () => receiver);
  const metrics = capacityMetrics({ edges, capacityFacts }, flow, [...capacityFacts.keys()].sort());
  return {
    externalArrival, receiveLimit,
    deliveredRate: rateMeasurement({ value: flow.qin, reasonCode: flow.unknownReason }),
    assigned: paths.map(({ source }) => rateMeasurement(flow.assigned.get("source:" + source.facilityId)
      ?? { value: null, reasonCode: REASON.route })),
    capacityResources: metrics.resources,
    bottlenecks: metrics.bottlenecks,
  };
}

function fallbackPlannerStats(): EvaluationResult["plannerStats"] {
  return { graphNodeExpansions: 0, beamStatesExpanded: 0, routeQueries: 0, candidateChecks: 0, preflightCalls: 0, candidatesProduced: 1, truncatedBy: [] };
}

/** 从快照事实和候选放置重建有向汇流树，并按容量门递推流量。 */
export function evaluateMiningCandidate(
  snapshot: MiningSnapshotDto,
  candidate: MiningCandidateDto,
  options: MiningEvaluationOptions = {},
): EvaluationResult {
  const invalidCodes = new Set<PlanningReasonCode>();
  const graph = buildGraph(snapshot, candidate, invalidCodes);
  const validation = validateGraph(snapshot, candidate, graph, invalidCodes);
  const graphInvalid = invalidCodes.size > 0;
  const spaceCost = calculateSpaceAndCost(snapshot, candidate);
  const constructionByMaterial = new Map(spaceCost.costs.newConstruction.map((amount) => [amount.materialId, amount.amount]));
  for (const budget of snapshot.materialBudgets) {
    if (budget.limit.kind === "bounded" && (constructionByMaterial.get(budget.materialId) ?? 0) > budget.limit.value + EPSILON) {
      invalidCodes.add(REASON.material);
    }
  }
  if (snapshot.maxAdditionalFootprintTiles.kind === "bounded"
    && spaceCost.space.additionalFootprintTiles.state === "known"
    && spaceCost.space.additionalFootprintTiles.value > snapshot.maxAdditionalFootprintTiles.value) {
    invalidCodes.add(REASON.spatial);
  }
  const structurallyInvalid = graphInvalid;
  const flow = computeFlow(snapshot, candidate, graph);
  const flowForCounterfactual = flow.qin;
  const capacityIds = usedCapacityIds(candidate, graph);
  const anyUnknownCapacity = capacityIds.some((id) => {
    const fact = graph.capacityFacts.get(id);
    return fact === undefined || fact.nominalCapacityRate.state !== "known" || fact.externalReservedRate.state !== "known";
  });
  const capacityReason = capacityIds.map((id) => graph.capacityFacts.get(id)).find((fact) => fact === undefined || fact.nominalCapacityRate.state !== "known" || fact.externalReservedRate.state !== "known");
  const support: EvaluationResult["flowTopology"]["support"] = graph.unsupported
    ? { status: "unsupported", reasonCode: REASON.unsupported }
    : anyUnknownCapacity
      ? { status: "unknown", reasonCode: capacityReason === undefined || capacityReason?.nominalCapacityRate.state !== "known" ? REASON.noProfile : REASON.external }
      : validation.topology.support;
  const qoutValues = snapshot.drills.map((drill) => rateFactValue(drill.supplyRate, REASON.mining));
  const qout = qoutValues.some((value) => value.value === null)
    ? unknownRate(qoutValues.find((value) => value.value === null)?.reasonCode ?? REASON.mining)
    : known(qoutValues.reduce((sum, value) => sum + (value.value ?? 0), 0));
  const qconnValues = snapshot.drills.filter((drill) => validation.connectedDrills.has(drill.facilityId)).map((drill) => rateFactValue(drill.supplyRate, REASON.mining));
  const qconn = qconnValues.some((value) => value.value === null)
    ? unknownRate(qconnValues.find((value) => value.value === null)?.reasonCode ?? REASON.mining)
    : known(qconnValues.reduce((sum, value) => sum + (value.value ?? 0), 0));
  const qin = structurallyInvalid ? unknownRate([...invalidCodes][0] ?? REASON.route) : flow.qin === null ? unknownRate(flow.unknownReason ?? REASON.capacity) : known(flow.qin);
  const targetValue = rateFactValue(snapshot.targetRate, REASON.unknown);
  const targetRate = targetValue.value === null ? unknownRate(targetValue.reasonCode ?? REASON.unknown) : known(targetValue.value);
  const targetStatus: EvaluationResult["target"]["status"] = qin.state !== "known" || targetValue.value === null
    ? "unknown"
    : qin.value + EPSILON >= targetValue.value ? "met" : "unmet";
  const achieved = qin.state === "known" ? qin : unknownRate(flow.unknownReason ?? REASON.capacity);
  const gap = qin.state !== "known" || targetValue.value === null ? unknownRate(qin.state === "unknown" ? qin.reasonCodes[0] : REASON.unknown)
    : known(Math.max(0, targetValue.value - qin.value));
  const achievementRatio = qin.state !== "known" || targetValue.value === null
    ? unknownUnrestrictedRatio(qin.state === "unknown" ? qin.reasonCodes[0] : REASON.unknown)
    : unrestrictedRatio(targetValue.value === 0 ? 0 : qin.value / targetValue.value);
  const ratio: BoundedRatio = qout.state === "known" && qin.state === "known"
    ? qout.value === 0 ? notApplicableRatio(REASON.division) : knownRatio(qin.value / qout.value)
    : unknownRatio(REASON.capacity);
  const effectiveCount = snapshot.drills.filter((drill) => {
    const assigned = flow.assigned.get(drill.facilityId);
    return assigned?.value !== undefined && assigned.value !== null && assigned.value > EPSILON;
  }).length;
  const counts = {
    total: snapshot.drills.length,
    connected: validation.connectedDrills.size,
    effective: qin.state === "known" ? effectiveCount : 0,
    effectiveRatio: snapshot.drills.length === 0 ? notApplicableRatio(REASON.division) : qin.state === "known" ? knownRatio(effectiveCount / snapshot.drills.length) : unknownRatio(REASON.capacity),
  };

  const capacity = capacityMetrics(graph, flow, capacityIds);
  const unknownReasons = new Map<string, EvaluationResult["unknownReasons"][number]>();
  for (const code of invalidCodes) unknownReasons.set(`${code}:flowTopology`, reason(code, "flowTopology", candidate.evidenceRefs ?? []));
  if (qout.state === "unknown") unknownReasons.set(`${qout.reasonCodes[0]}:production.Qout`, reason(qout.reasonCodes[0], "production.Qout"));
  if (qin.state === "unknown") unknownReasons.set(`${qin.reasonCodes[0]}:production.Qin`, reason(qin.reasonCodes[0], "production.Qin"));
  if (!spaceCost.costComplete) unknownReasons.set(`${REASON.unknown}:costs.newConstruction`, reason(REASON.unknown, "costs.newConstruction"));
  if (spaceCost.space.additionalFootprintTiles.state === "unknown") unknownReasons.set("PLACEMENT_UNKNOWN:space", reason("PLACEMENT_UNKNOWN", "space"));
  const feasibility: EvaluationResult["feasibility"] = invalidCodes.size > 0
    ? { status: "invalid", reasonCodes: [...invalidCodes].sort(), affectedFacilityIds: [] }
    : { status: "valid", reasonCodes: [], affectedFacilityIds: [] };

  const counterfactualResults: EvaluationResult["counterfactuals"]["results"] = [];
  let maxRecoverable: EvaluationResult["counterfactuals"]["maxRecoverableCoreInputRate"];
  if (flowForCounterfactual === null || anyUnknownCapacity || structurallyInvalid) {
    maxRecoverable = unknownRate(anyUnknownCapacity ? (capacityReason?.nominalCapacityRate.state === "unknown" ? capacityReason.nominalCapacityRate.reasonCode : REASON.external) : flow.unknownReason ?? REASON.unsupported);
  } else {
    let maximumDelta = 0;
    for (const id of capacityIds) {
      const fact = graph.capacityFacts.get(id)!;
      const relaxed = computeFlow(snapshot, candidate, graph, id);
      const relaxedQin = relaxed.qin;
      if (relaxedQin === null) {
        maxRecoverable = unknownRate(REASON.capacity);
        break;
      }
      const delta = Math.max(0, relaxedQin - flowForCounterfactual);
      maximumDelta = Math.max(maximumDelta, delta);
      counterfactualResults.push({
        scope: { kind: "capacity_resource", capacityResourceId: `capacity-${deterministicDigest(id).slice(0, 16)}`, key: fact.key },
        coreInputAfterRelax: known(relaxedQin),
        deltaCoreInputRate: known(delta),
        touchesProtectedExistingCapacity: fact.reusedExistingSegment || (fact.externalReservedRate.state === "known" && fact.externalReservedRate.value > 0),
        affectedFacilityIds: edgeForCapacity(graph, id),
      });
    }
    const allRelaxed = computeFlow(snapshot, candidate, graph, "__all_capacity__");
    const allRelaxedQin = allRelaxed.qin;
    const allDelta = allRelaxedQin === null ? null : Math.max(0, allRelaxedQin - flowForCounterfactual);
    if (allDelta === null || allRelaxedQin === null) maxRecoverable = unknownRate(REASON.capacity);
    else {
      maximumDelta = Math.max(maximumDelta, allDelta);
      maxRecoverable = known(maximumDelta);
      counterfactualResults.push({
        scope: { kind: "theoretical_all_capacity" },
        coreInputAfterRelax: known(allRelaxedQin),
        deltaCoreInputRate: known(allDelta),
        touchesProtectedExistingCapacity: [...capacityIds].some((id) => {
          const fact = graph.capacityFacts.get(id);
          return fact?.reusedExistingSegment === true || (fact?.externalReservedRate.state === "known" && fact.externalReservedRate.value > 0);
        }),
        affectedFacilityIds: [...new Set(capacityIds.flatMap((id) => edgeForCapacity(graph, id)))].sort(),
      });
    }
  }
  if (maxRecoverable === undefined) maxRecoverable = known(0);
  const productionLoss = qout.state === "known" && qin.state === "known" ? known(Math.max(0, qout.value - qin.value)) : unknownRate(qin.state === "unknown" ? qin.reasonCodes[0] : REASON.mining);
  const output: EvaluationResult = {
    schemaVersion: PLANNING_CONTRACT_VERSION,
    evaluationId: options.evaluationId ?? `evaluation-${deterministicDigest({ candidateId: candidate.candidateId, topology: validation.topology.topologyDigest }).slice(0, 16)}`,
    evaluationVersion: PLANNING_CONTRACT_VERSION,
    evaluatorVersion: options.evaluatorVersion ?? "l2-mining-evaluator-v1",
    candidateId: candidate.candidateId,
    algorithmId: candidate.algorithmId,
    flowModel: "directed_merge_tree_v1",
    gameVersion: snapshot.gameVersion,
    contentDataDigest: snapshot.contentDataDigest,
    snapshotRef: snapshot.snapshotRef,
    operatingCondition: snapshot.operatingCondition,
    flowTopology: { ...validation.topology, support },
    feasibility,
    target: {
      status: targetStatus,
      targetRate,
      achievedCoreInputRate: achieved,
      targetAchievementRatio: achievementRatio,
      gapRate: gap,
    },
    production: {
      Qout: qout,
      Qconn: qconn,
      Qin: qin,
      productionLossRate: productionLoss,
      realizationRatio: ratio,
      drillCounts: counts,
    },
    transport: {
      capacityResources: capacity.resources,
      averageLoadRatio: capacity.average,
      peakLoadRatio: capacity.peak,
      overloadedFacilityCount: capacity.overloaded,
    },
    bottlenecks: capacity.bottlenecks,
    counterfactuals: {
      spec: "transport_capacity_relax_v1",
      relaxScope: "include_reused_existing_segments",
      maxRecoverableCoreInputRate: maxRecoverable,
      results: counterfactualResults,
    },
    costs: spaceCost.costs,
    space: spaceCost.space,
    unknownReasons: [...unknownReasons.values()].sort((a, b) => a.fieldPath.localeCompare(b.fieldPath) || a.code.localeCompare(b.code)),
    observations: { measuredCoreInput: null, inventoryNetChange: null },
    evaluationCost: { elapsedMs: 0, evaluatorNodeVisits: graph.edges.length + candidate.placements.length, counterfactualEvaluations: counterfactualResults.length },
    plannerStats: options.plannerStats ?? fallbackPlannerStats(),
  };
  return EvaluationResultSchema.parse(output);
}

function edgeForCapacity(graph: ReturnType<typeof buildGraph>, capacityId: string): string[] {
  const edge = graph.edges.find((candidate) => candidate.capacityId === capacityId);
  return edge === undefined ? [] : [...new Set([edge.fromFacilityId, edge.toFacilityId])].sort();
}

/** 局部工业路线与入核评价共享计分输入，工厂无需冒充核心或填造实测字段。 */
type MiningScoreInput = Pick<EvaluationResult, "evaluationId" | "feasibility" | "unknownReasons"> & {
  production: Pick<EvaluationResult["production"], "Qin">;
  costs: Pick<EvaluationResult["costs"], "newConstruction">;
  space: Pick<EvaluationResult["space"], "additionalFootprintTiles">;
};

/** 根据锁定参考值输出 strict RankingResult；不可评分候选保留 null 分数。 */
export function rankMiningEvaluation(
  evaluation: MiningScoreInput,
  options: MiningRankingOptions,
): RankingResult {
  const rankingId = options.rankingId ?? `ranking-${deterministicDigest({ evaluationId: evaluation.evaluationId, options }).slice(0, 16)}`;
  const budgetReference: RankingResult["targetBudgetReference"] = {
    targetRate: { value: options.targetRate, unit: "item/s" },
    materialBudgets: options.materialBudgets,
    maxAdditionalFootprintTiles: options.maxAdditionalFootprintTiles,
  };
  const unscored = (reasonCode: PlanningReasonCode): RankingResult => RankingResultSchema.parse({
    schemaVersion: PLANNING_CONTRACT_VERSION,
    rankingId,
    evaluationId: evaluation.evaluationId,
    profileId: "meet_target_balanced_v2",
    profileVersion: options.profileVersion,
    targetBudgetReference: budgetReference,
    status: "unscored",
    score: null,
    components: { materialCostComponent: null, areaComponent: null },
    reasonCodes: [reasonCode],
  });
  if (evaluation.feasibility.status === "invalid") return RankingResultSchema.parse({
    schemaVersion: PLANNING_CONTRACT_VERSION,
    rankingId,
    evaluationId: evaluation.evaluationId,
    profileId: "meet_target_balanced_v2",
    profileVersion: options.profileVersion,
    targetBudgetReference: budgetReference,
    status: "excluded",
    score: null,
    components: { materialCostComponent: null, areaComponent: null },
    reasonCodes: evaluation.feasibility.reasonCodes.length > 0 ? evaluation.feasibility.reasonCodes : [REASON.unknown],
  });
  if (evaluation.feasibility.status === "unknown") return unscored(evaluation.unknownReasons[0]?.code ?? REASON.unknown);
  const qin = evaluation.production.Qin;
  if (qin.state !== "known") return unscored(qin.reasonCodes[0] ?? REASON.capacity);
  if (evaluation.space.additionalFootprintTiles.state !== "known") return unscored(evaluation.space.additionalFootprintTiles.reasonCodes[0] ?? "PLACEMENT_UNKNOWN");
  if (evaluation.unknownReasons.some((entry) => entry.fieldPath === "costs.newConstruction")) return unscored(REASON.unknown);
  const used = new Map(evaluation.costs.newConstruction.map((amount) => [amount.materialId, amount.amount]));
  const positiveRatios: number[] = [];
  for (const budget of options.materialBudgets) {
    const demand = used.get(budget.materialId) ?? 0;
    if (budget.limit.kind === "unbounded") continue;
    if (budget.limit.value === 0) {
      if (demand > 0) return RankingResultSchema.parse({
        schemaVersion: PLANNING_CONTRACT_VERSION,
        rankingId,
        evaluationId: evaluation.evaluationId,
        profileId: "meet_target_balanced_v2",
        profileVersion: options.profileVersion,
        targetBudgetReference: budgetReference,
        status: "excluded",
        score: null,
        components: { materialCostComponent: null, areaComponent: null },
        reasonCodes: [REASON.material],
      });
      continue;
    }
    const ratio = demand / budget.limit.value;
    if (ratio > 1 + EPSILON) return RankingResultSchema.parse({
      schemaVersion: PLANNING_CONTRACT_VERSION,
      rankingId,
      evaluationId: evaluation.evaluationId,
      profileId: "meet_target_balanced_v2",
      profileVersion: options.profileVersion,
      targetBudgetReference: budgetReference,
      status: "excluded",
      score: null,
      components: { materialCostComponent: null, areaComponent: null },
      reasonCodes: [REASON.material],
    });
    positiveRatios.push(Math.min(1, ratio));
  }
  if (positiveRatios.length === 0 && [...used.values()].some((demand) => demand > EPSILON)) return unscored(REASON.unknown);
  const area = evaluation.space.additionalFootprintTiles.value;
  if (options.maxAdditionalFootprintTiles.kind === "unbounded") return unscored(REASON.unknown);
  const areaLimit = options.maxAdditionalFootprintTiles.value;
  if (area > areaLimit) return RankingResultSchema.parse({
    schemaVersion: PLANNING_CONTRACT_VERSION,
    rankingId,
    evaluationId: evaluation.evaluationId,
    profileId: "meet_target_balanced_v2",
    profileVersion: options.profileVersion,
    targetBudgetReference: budgetReference,
    status: "excluded",
    score: null,
    components: { materialCostComponent: null, areaComponent: null },
    reasonCodes: [REASON.spatial],
  });
  if (areaLimit === 0 && area > 0) return unscored(REASON.spatial);
  const maximum = positiveRatios.length === 0 ? 0 : Math.max(...positiveRatios);
  const mean = positiveRatios.length === 0 ? 0 : positiveRatios.reduce((sum, value) => sum + value, 0) / positiveRatios.length;
  const materialComponent = 0.7 * maximum + 0.3 * mean;
  const areaComponent = areaLimit === 0 ? 0 : area / areaLimit;
  const target = options.targetRate;
  const met = qin.value + EPSILON >= target;
  const score = met ? 0.6 * materialComponent ** 2 + 0.3 * areaComponent ** 2 : 2 + (target - qin.value) / target;
  return RankingResultSchema.parse({
    schemaVersion: PLANNING_CONTRACT_VERSION,
    rankingId,
    evaluationId: evaluation.evaluationId,
    profileId: "meet_target_balanced_v2",
    profileVersion: options.profileVersion,
    targetBudgetReference: budgetReference,
    status: "scored",
    score,
    components: { materialCostComponent: materialComponent, areaComponent },
    reasonCodes: [],
  });
}

export interface RankedMiningCandidate {
  evaluation: EvaluationResult;
  ranking: RankingResult;
}

/** J 同分时依次比较 c、a、Qin、candidateId；Qin 比较采用 1e-9 item/s 精度。 */
export function compareMiningRankedCandidates(a: RankedMiningCandidate, b: RankedMiningCandidate): number {
  return compareMiningScores(
    { ranking: a.ranking, candidateId: a.evaluation.candidateId, deliveredRate: a.evaluation.production.Qin },
    { ranking: b.ranking, candidateId: b.evaluation.candidateId, deliveredRate: b.evaluation.production.Qin },
  );
}

type MiningScore = { ranking: RankingResult; candidateId: string; deliveredRate: EvaluationResult["production"]["Qin"] };

export function compareMiningScores(a: MiningScore, b: MiningScore): number {
  if (a.ranking.status !== b.ranking.status) return a.ranking.status === "scored" ? -1 : 1;
  if (a.ranking.status === "scored" && b.ranking.status === "scored") {
    const scoreDifference = (a.ranking.score ?? Number.POSITIVE_INFINITY) - (b.ranking.score ?? Number.POSITIVE_INFINITY);
    if (Math.abs(scoreDifference) > 1e-12) return scoreDifference < 0 ? -1 : 1;
    const cDifference = (a.ranking.components.materialCostComponent ?? Number.POSITIVE_INFINITY) - (b.ranking.components.materialCostComponent ?? Number.POSITIVE_INFINITY);
    if (Math.abs(cDifference) > 1e-12) return cDifference < 0 ? -1 : 1;
    const aDifference = (a.ranking.components.areaComponent ?? Number.POSITIVE_INFINITY) - (b.ranking.components.areaComponent ?? Number.POSITIVE_INFINITY);
    if (Math.abs(aDifference) > 1e-12) return aDifference < 0 ? -1 : 1;
  }
  const aRate = a.deliveredRate.state === "known" ? a.deliveredRate.value : -1;
  const bRate = b.deliveredRate.state === "known" ? b.deliveredRate.value : -1;
  if (Math.abs(aRate - bRate) > EPSILON) return aRate > bRate ? -1 : 1;
  return a.candidateId.localeCompare(b.candidateId);
}

export function rankMiningCandidates(candidates: RankedMiningCandidate[]): RankedMiningCandidate[] {
  return [...candidates].sort(compareMiningRankedCandidates);
}

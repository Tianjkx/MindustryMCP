import { createHash } from "node:crypto";
import { computeMultiTargetProductionDemand } from "../cmp/productionDemand.js";
import type { ProductionMultiTargetResult } from "../cmp/productionDemand.js";
import { projectKnowledgeResponse, toProductionRecipes } from "./knowledgeProjection.js";
import type { BridgePlanningSnapshot } from "./bridgePlanningClient.js";
import {
  BenchmarkRunSchema,
  EvaluationResultSchema,
  PLANNING_CONTRACT_VERSION,
  PlanningRequestSchema,
  RankingResultSchema,
  type BenchmarkRun,
  type EvaluationResult,
  type PlanningReasonCode,
  type PlanningRequest,
  type RankingResult,
} from "./contracts.js";
import {
  evaluateMiningCandidate,
  rankMiningEvaluation,
} from "./miningEvaluator.js";
import type {
  MiningCandidateDto,
  MiningSnapshotDto,
  RankedMiningCandidate,
  RateFact,
} from "./miningEvaluator.js";
import {
  BudgetMeter,
  generateLogisticsCandidates,
  minRemainingCapacity,
  provenDeliveryUpperBound,
  tryRouteIncrement,
} from "./logisticsCandidates.js";
import type {
  LogisticsSearchBudget,
  LogisticsSnapshotDto,
  LogisticsStrategy,
  RouteIncrementState,
} from "./logisticsCandidates.js";
import {
  generateSpatialCandidates,
  toLogisticsSnapshotDto,
} from "./spatialCandidates.js";
import type {
  LogisticsSnapshotSpatialBase,
  SpatialCandidatesResult,
  SpatialDrillSpec,
  SpatialLayoutCandidate,
} from "./spatialCandidates.js";

export const STRATEGY_REGISTRATION_ORDER = [
  "independent_astar",
  "comb_layout",
  "bridge_lattice",
  "shared_trunk_dijkstra",
  "partitioned_outlets",
  "joint_beam_search",
] as const;

export type PlannerStrategy = (typeof STRATEGY_REGISTRATION_ORDER)[number];
export type SchedulingMode = "fair_benchmark" | "dynamic_best_of";
export type BenchmarkLayerId = "fixed_drills" | "end_to_end" | "fixed_total_budget_best_of_ablation";

export interface PlannerFixture {
  fixtureId: string;
  fixtureVersion: string;
  knowledgeResponse: unknown;
  productionTargets: Array<{ id: string; resourceId: string; targetPerSecond: number }>;
  planningSnapshot: BridgePlanningSnapshot;
  miningSnapshot: MiningSnapshotDto;
  drill: SpatialDrillSpec;
  logisticsBase: Omit<LogisticsSnapshotSpatialBase, "miningSnapshot"> & {
    coreReceives: LogisticsSnapshotDto["coreReceives"];
    transportBlockIds: string[];
  };
  requestId?: string;
  rankingProfileId?: string;
  rankingProfileVersion?: string;
  requireTarget?: boolean;
  maxAdditionalFootprintTiles?: MiningSnapshotDto["maxAdditionalFootprintTiles"];
  spatialOptions?: {
    maxDrills?: number;
    maxSearchNodes?: number;
    maxSearchSites?: number;
    bridgeBlockId?: string;
    phaseOffsets?: number[];
  };
}

export interface PlannerBudgetUsage {
  graphNodeExpansions: number;
  beamStatesExpanded: number;
  routeQueries: number;
  candidateChecks: number;
  preflightCalls: number;
  candidateCount: number;
  memoryBytes: number;
  wallTimeMs: number;
}

export interface SolverOptions {
  strategies?: readonly PlannerStrategy[];
  mode?: SchedulingMode;
  budget?: number;
  deterministic?: boolean;
  spatialMode?: "fixed_drills" | "end_to_end";
  wallTimeMs?: number;
}

export interface CandidateReference {
  candidateId: string;
  evaluationId: string;
  rankingId: string;
  sourceStrategies: PlannerStrategy[];
}

export interface StrategyBestOfStats {
  strategy: PlannerStrategy;
  searchStatus: "COMPLETED" | "BUDGET_EXHAUSTED" | "NO_COMPLETE_CANDIDATE" | "PARTIAL";
  truncatedBy: Array<"BUDGET_EXHAUSTED" | "WALL_TIME" | "BEAM_WIDTH">;
  validCount: number;
  metCount: number;
  unknownCount: number;
  bestCandidateId: string | null;
  bestEvaluationId: string | null;
  bestRankingId: string | null;
  failureReasons: Array<{ code: string; count: number }>;
  budgetAllocated: number;
  logicalBudgetUsed: number;
  physicalBudgetUsed: PlannerBudgetUsage;
  logicalCalls: number;
  physicalCalls: number;
}

export interface PlannerCandidateResult {
  candidate: MiningCandidateDto;
  sourceStrategies: PlannerStrategy[];
  evaluation: EvaluationResult | null;
  ranking: RankingResult | null;
}

export type BestOfCandidate = PlannerCandidateResult;

export interface PartialBestDiagnostic {
  candidateId: string;
  spatialCandidateId: string;
  drillCount: number;
  deliveryUpperBound: number | null;
  reason: string;
}

export interface WarmStartTransfer {
  destinationStrategy: PlannerStrategy;
  sourceStrategy: PlannerStrategy;
  candidateId: string;
  borrowedBudget: number;
  used: boolean;
}

export interface BestOfResult {
  mode: SchedulingMode;
  status: "COMPLETED" | "BUDGET_EXHAUSTED" | "PARTIAL";
  bestCandidate: BestOfCandidate | null;
  strategyStats: StrategyBestOfStats[];
  alternatives: BestOfCandidate[];
  candidateReferences: CandidateReference[];
  uniqueCandidateCount: number;
  budgetTotal: number;
  budgetAllocatedByStrategy: Record<string, number>;
  logicalBudgetUsed: number;
  physicalBudgetUsed: PlannerBudgetUsage;
  sharedCacheEnabled: boolean;
  sharedCacheHits: number;
  warmStartTransfers: WarmStartTransfer[];
  partialBest: PartialBestDiagnostic | null;
  truncatedBy: Array<"BUDGET_EXHAUSTED" | "WALL_TIME" | "BEAM_WIDTH">;
}

export interface PlannerRunResult {
  schemaVersion: 1;
  fixtureId: string;
  request: PlanningRequest;
  productionDemand: ProductionMultiTargetResult;
  spatial: SpatialCandidatesResult;
  bestOf: BestOfResult;
  strictReplay: boolean;
}

export interface JointBeamVariant {
  variantId: string;
  input: LogisticsSnapshotDto;
}

export interface JointBeamResult {
  candidates: PlannerCandidateResult[];
  usage: LogisticsSearchBudget;
  partialBest: PartialBestDiagnostic | null;
  beamWidth: number;
  beamWidthTruncated: boolean;
  status: "COMPLETED" | "BUDGET_EXHAUSTED" | "PARTIAL";
  wallTimeExceeded: boolean;
}

export interface BenchmarkLayer {
  layerId: BenchmarkLayerId;
  runs: BenchmarkRun[];
  bestScore: number | null;
  feasibleRate: number;
  physicalMetRate: number;
  uniqueCandidateCount: number;
  uniqueWinnerStrategies: PlannerStrategy[];
  ablations: Array<{
    removedStrategy: PlannerStrategy;
    bestScore: number | null;
    physicalMet: boolean;
  }>;
}

export interface ThreeLayerBenchmark {
  fixtureId: string;
  layers: BenchmarkLayer[];
}

export class PlannerInputError extends Error {
  constructor(readonly code: string, message: string, readonly path = "$") {
    super(message);
    this.name = "PlannerInputError";
  }
}

export const BEAM_WIDTH = 8;
const EPSILON = 1e-9;
const EMPTY_USAGE: LogisticsSearchBudget = {
  graphNodeExpansions: 0,
  beamStatesExpanded: 0,
  routeQueries: 0,
  candidateChecks: 0,
  preflightCalls: 0,
  candidateCount: 0,
  memoryBytes: 0,
  wallTimeMs: 0,
};

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new PlannerInputError("INVALID_INPUT", `${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function finitePositive(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new PlannerInputError("INVALID_INPUT", `${label} must be a finite positive number`);
  }
  return value;
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

function textCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function addUsage(left: LogisticsSearchBudget, right: LogisticsSearchBudget): LogisticsSearchBudget {
  return {
    graphNodeExpansions: left.graphNodeExpansions + right.graphNodeExpansions,
    beamStatesExpanded: left.beamStatesExpanded + right.beamStatesExpanded,
    routeQueries: left.routeQueries + right.routeQueries,
    candidateChecks: left.candidateChecks + right.candidateChecks,
    preflightCalls: left.preflightCalls + right.preflightCalls,
    candidateCount: left.candidateCount + right.candidateCount,
    memoryBytes: left.memoryBytes + right.memoryBytes,
    wallTimeMs: left.wallTimeMs + right.wallTimeMs,
  };
}

function publicUsage(usage: LogisticsSearchBudget): PlannerBudgetUsage {
  return { ...usage };
}

function toSearchBudget(units: number): LogisticsSearchBudget {
  return {
    graphNodeExpansions: units * 128,
    beamStatesExpanded: units,
    routeQueries: units * 8,
    candidateChecks: units,
    preflightCalls: units,
    candidateCount: Math.max(1, units),
    memoryBytes: units * 256_000,
    wallTimeMs: 10_000,
  };
}

function searchBudgetWithWallTime(units: number, wallTimeMs: number): LogisticsSearchBudget {
  return { ...toSearchBudget(units), wallTimeMs };
}

/** 依固定注册顺序分配整数余数；例如 61 / 5 = [13,12,12,12,12]。 */
export function distributeStaticBudget(
  total: number, strategies: readonly PlannerStrategy[], scope: "all" | "industrial" = "all",
): Record<string, number> {
  if (!Number.isInteger(total) || total < 0) throw new RangeError("budget must be a non-negative integer");
  const ordered = STRATEGY_REGISTRATION_ORDER.filter((strategy) => strategies.includes(strategy));
  const excluded = (strategy: PlannerStrategy) => scope === "industrial" && strategy === "bridge_lattice";
  const count = ordered.filter((strategy) => !excluded(strategy)).length;
  const base = count ? Math.floor(total / count) : 0;
  let remainder = count ? total % count : 0;
  return Object.fromEntries(ordered.map((strategy) => {
    if (excluded(strategy)) return [strategy, 0];
    const assigned = base + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    return [strategy, assigned];
  }));
}

export type IndustrialStrategy = Exclude<PlannerStrategy, "bridge_lattice">;

/** 工业样板复用原搜索额度单位。第二轮只发增量，账本累加实际消耗，不用扩大的全额重跑第一轮。 */
export function scheduleIndustrialStrategies(
  total: number, mode: SchedulingMode,
  run: (strategy: IndustrialStrategy, meter: BudgetMeter, round: 1 | 2) => { bestScore: number | null; canExpand: boolean },
) {
  if (!Number.isSafeInteger(total * 256_000) || !Number.isInteger(total) || total < 0) throw new RangeError("非法工业搜索预算");
  if (mode !== "fair_benchmark" && mode !== "dynamic_best_of") throw new RangeError("未知调度模式");
  const order = STRATEGY_REGISTRATION_ORDER;
  const eligible = order.filter((s): s is IndustrialStrategy => s !== "bridge_lattice");
  const first = mode === "fair_benchmark" ? total : Math.min(total, Math.max(eligible.length, Math.floor(total / 2)));
  const initial = distributeStaticBudget(first, order, "industrial");
  const stats = order.map((strategy) => ({
    strategy, initialBudget: initial[strategy], allocatedBudget: 0, limits: { ...EMPTY_USAGE }, usage: { ...EMPTY_USAGE },
    firstRoundTruncatedBy: [] as (keyof LogisticsSearchBudget)[],
    truncatedBy: [] as (keyof LogisticsSearchBudget)[],
  }));
  function execute(entry: typeof stats[number], units: number, round: 1 | 2, active = true) {
    if (entry.strategy === "bridge_lattice") return { bestScore: null, canExpand: false };
    const limits = units ? { ...toSearchBudget(units), preflightCalls: 0, wallTimeMs: 0 } : { ...EMPTY_USAGE };
    const meter = new BudgetMeter(limits, false);
    const progress = active ? run(entry.strategy, meter, round) : { bestScore: null, canExpand: false };
    entry.allocatedBudget += units;
    entry.limits = addUsage(entry.limits, limits);
    entry.usage = addUsage(entry.usage, meter.used);
    // 首轮暂停留在历史账里，续算已完成的策略不再报告终态截断。
    entry.truncatedBy = meter.exhaustedBy ? [meter.exhaustedBy] : [];
    if (round === 1) entry.firstRoundTruncatedBy = [...entry.truncatedBy];
    return progress;
  }
  const priority = stats.filter((r) => r.strategy !== "bridge_lattice").map((entry) => ({
    entry, ...execute(entry, entry.initialBudget, 1),
  }));
  if (first < total) {
    // 优先给尚可扩展的支路留一席，再按已验证的局部 J 分配；没有完整结果时也保留探索机会。
    const byScore = priority.sort((a, b) => (a.bestScore ?? Infinity) - (b.bestScore ?? Infinity));
    const pending = byScore.filter((r) => r.canExpand);
    const receivers = (pending.length ? pending : byScore).slice(0, 2);
    const extra = distributeStaticBudget(total - first, receivers.map((r) => r.entry.strategy), "industrial");
    for (const { entry, canExpand } of receivers) if (extra[entry.strategy]) execute(entry, extra[entry.strategy], 2, canExpand);
  }
  return stats;
}

function stableCandidateIdentity(candidate: MiningCandidateDto): string {
  const placements = [...candidate.placements].map((placement) => ({
    facilityId: placement.facilityId,
    blockId: placement.blockId,
    position: placement.position,
    rotation: placement.rotation,
    reusedExisting: placement.reusedExisting,
    linkTargetFacilityId: placement.linkTargetFacilityId ?? null,
  })).sort((left, right) => textCompare(left.facilityId, right.facilityId));
  const edges = [...candidate.edges].map((edge) => ({
    fromFacilityId: edge.fromFacilityId,
    fromPortId: edge.fromPortId,
    toFacilityId: edge.toFacilityId,
    toPortId: edge.toPortId,
  })).sort((left, right) => textCompare(`${left.fromFacilityId}/${left.fromPortId}/${left.toFacilityId}/${left.toPortId}`, `${right.fromFacilityId}/${right.fromPortId}/${right.toFacilityId}/${right.toPortId}`));
  const outlets = [...candidate.outlets].map((outlet) => ({ ...outlet })).sort((left, right) => textCompare(left.drillFacilityId, right.drillFacilityId));
  return JSON.stringify({ placements, edges, outlets, destination: candidate.destination });
}

function candidateScore(candidate: PlannerCandidateResult): number | null {
  return candidate.evaluation?.feasibility.status === "valid" && candidate.ranking?.status === "scored"
    ? candidate.ranking.score
    : null;
}

function compareGenerated(left: PlannerCandidateResult, right: PlannerCandidateResult): number {
  const leftScore = candidateScore(left);
  const rightScore = candidateScore(right);
  if (leftScore !== null && rightScore !== null && Math.abs(leftScore - rightScore) > EPSILON) return leftScore - rightScore;
  if (leftScore !== null && rightScore === null) return -1;
  if (leftScore === null && rightScore !== null) return 1;
  const leftRate = left.evaluation?.production.Qin.state === "known" ? left.evaluation.production.Qin.value : -1;
  const rightRate = right.evaluation?.production.Qin.state === "known" ? right.evaluation.production.Qin.value : -1;
  if (Math.abs(leftRate - rightRate) > EPSILON) return rightRate - leftRate;
  return textCompare(left.candidate.candidateId, right.candidate.candidateId);
}

function mergeCandidates(candidates: readonly PlannerCandidateResult[]): { alternatives: BestOfCandidate[]; cacheHits: number } {
  const byIdentity = new Map<string, BestOfCandidate>();
  let cacheHits = 0;
  for (const generated of candidates) {
    const key = stableCandidateIdentity(generated.candidate);
    const sourceStrategies = [...new Set(generated.sourceStrategies as PlannerStrategy[])].sort(
      (left, right) => STRATEGY_REGISTRATION_ORDER.indexOf(left) - STRATEGY_REGISTRATION_ORDER.indexOf(right),
    );
    const prior = byIdentity.get(key);
    if (prior === undefined) {
      byIdentity.set(key, { ...generated, sourceStrategies });
      continue;
    }
    cacheHits += 1;
    prior.sourceStrategies = [...new Set([...prior.sourceStrategies, ...sourceStrategies])].sort(
      (left, right) => STRATEGY_REGISTRATION_ORDER.indexOf(left) - STRATEGY_REGISTRATION_ORDER.indexOf(right),
    );
    if (compareGenerated(generated, prior) < 0) {
      prior.candidate = generated.candidate;
      prior.evaluation = generated.evaluation;
      prior.ranking = generated.ranking;
    }
  }
  return { alternatives: [...byIdentity.values()].sort(compareGenerated), cacheHits };
}

function getTargetDemand(result: ProductionMultiTargetResult, resourceId: string): number {
  if (result.branches.length === 0) throw new PlannerInputError("PRODUCTION_DEMAND_UNKNOWN", "Production demand has no complete branch", "productionTargets");
  const demands: number[] = [];
  for (const branch of result.branches) {
    const summary = branch.resources.find((entry) => entry.resourceId === resourceId);
    const root = branch.roots.find((entry) => entry.resourceId === resourceId);
    const value = summary?.requiredPerSecond ?? root?.targetPerSecond ?? null;
    if (value === null || !Number.isFinite(value) || value <= 0) {
      throw new PlannerInputError("PRODUCTION_DEMAND_UNKNOWN", `Production demand for ${resourceId} is unknown`, "productionTargets");
    }
    demands.push(value);
  }
  const first = demands[0];
  if (demands.some((value) => Math.abs(value - first) > EPSILON)) {
    throw new PlannerInputError("AMBIGUOUS_PRODUCTION_DEMAND", `Alternative recipes produce different demand for ${resourceId}`, "productionTargets");
  }
  return first;
}

function createPlanningRequest(
  fixture: PlannerFixture,
  strategies: readonly PlannerStrategy[],
  targetRate: number,
  budget: number,
  wallTimeMs: number,
): PlanningRequest {
  if (fixture.rankingProfileId !== undefined && fixture.rankingProfileId !== "meet_target_balanced_v2") {
    throw new PlannerInputError("UNSUPPORTED_RANKING_PROFILE", "Only meet_target_balanced_v2 is enabled in this CLI", "rankingProfileId");
  }
  const target = fixture.miningSnapshot.targetOreResourceId;
  if (typeof target !== "string" || !target.startsWith("item:")) {
    throw new PlannerInputError("MISSING_TARGET", "A mining target item resource is required", "miningSnapshot.targetOreResourceId");
  }
  if (!fixture.planningSnapshot.snapshotRef) throw new PlannerInputError("MISSING_SNAPSHOT", "A current snapshot reference is required", "planningSnapshot.snapshotRef");
  const seed = fixture.planningSnapshot.scan.seed;
  if (seed === null) throw new PlannerInputError("MISSING_TARGET", "A target seed tile is required", "planningSnapshot.scan.seed");
  const units = Math.max(1, budget);
  const maxAdditional = fixture.maxAdditionalFootprintTiles ?? fixture.miningSnapshot.maxAdditionalFootprintTiles;
  return PlanningRequestSchema.parse({
    schemaVersion: PLANNING_CONTRACT_VERSION,
    requestId: fixture.requestId ?? `request-${fixture.fixtureId}`,
    snapshotRef: fixture.planningSnapshot.snapshotRef,
    target: {
      oreResourceId: target,
      seedTile: seed,
      coreFacilityId: fixture.miningSnapshot.targetCoreFacilityId,
      targetRate: { value: targetRate, unit: "item/s" },
    },
    operatingCondition: fixture.miningSnapshot.operatingCondition,
    flowModel: "directed_merge_tree_v1",
    strategies,
    allowedDrillBlockIds: [fixture.drill.blockId],
    allowedTransportBlockIds: [...fixture.logisticsBase.transportBlockIds],
    materialBudgets: fixture.miningSnapshot.materialBudgets,
    maxAdditionalFootprintTiles: maxAdditional,
    requireTarget: fixture.requireTarget ?? true,
    rankingProfile: {
      profileId: "meet_target_balanced_v2",
      profileVersion: fixture.rankingProfileVersion ?? fixture.miningSnapshot.rankingProfileVersion,
    },
    budget: {
      graphNodeExpansions: { kind: "bounded", value: units * 128 },
      beamStatesExpanded: { kind: "bounded", value: units },
      routeQueries: { kind: "bounded", value: units * 8 },
      candidateChecks: { kind: "bounded", value: units },
      preflightCalls: { kind: "bounded", value: units },
      candidateCount: { kind: "bounded", value: Math.max(1, units) },
      memoryBytes: { kind: "bounded", value: units * 256_000 },
      wallTimeMs: { kind: "bounded", value: wallTimeMs },
    },
  });
}

function spatialSeedFor(strategy: PlannerStrategy, spatial: SpatialCandidatesResult): SpatialLayoutCandidate[] {
  if (strategy === "joint_beam_search") return [...spatial.candidates];
  if (strategy === "comb_layout") {
    const comb = spatial.candidates.filter((candidate) => candidate.strategy === "comb_layout");
    return comb.length > 0 ? [comb[0]] : [];
  }
  if (strategy === "bridge_lattice") {
    const bridge = spatial.candidates.filter((candidate) => candidate.strategy === "bridge_lattice");
    return bridge.length > 0 ? [bridge[0]] : [];
  }
  const independent = spatial.candidates.find((candidate) => candidate.strategy === "independent_astar");
  return independent === undefined ? [] : [independent];
}

function fixedDrillSeed(strategy: PlannerStrategy, spatial: SpatialCandidatesResult): SpatialLayoutCandidate[] {
  const independent = spatial.candidates.find((candidate) => candidate.strategy === "independent_astar");
  if (independent === undefined) return [];
  if (strategy !== "bridge_lattice") return [independent];
  const fixedDrillKey = independent.drills.map((drill) => `${drill.facilityId}:${drill.blockId}:${pointKey(drill.position)}:${drill.rotation}`).sort().join("|");
  const bridge = spatial.candidates.find((candidate) => candidate.strategy === "bridge_lattice"
    && candidate.drills.map((drill) => `${drill.facilityId}:${drill.blockId}:${pointKey(drill.position)}:${drill.rotation}`).sort().join("|") === fixedDrillKey);
  return [bridge ?? independent];
}

function buildLogisticsInput(
  fixture: PlannerFixture,
  snapshot: MiningSnapshotDto,
  spatial: SpatialCandidatesResult,
  candidate: SpatialLayoutCandidate,
): LogisticsSnapshotDto {
  const base: LogisticsSnapshotSpatialBase = {
    ...fixture.logisticsBase,
    miningSnapshot: snapshot,
  };
  return toLogisticsSnapshotDto(base, spatial, candidate);
}

function normalizePlannerError(error: unknown): never {
  if (error instanceof PlannerInputError) throw error;
  if (error instanceof Error && "issues" in error && Array.isArray((error as Error & { issues?: unknown }).issues)) {
    throw new PlannerInputError("INVALID_INPUT", error.message);
  }
  if (error instanceof Error) throw error;
  throw new PlannerInputError("INVALID_INPUT", String(error));
}

function rateAsFact(value: EvaluationResult["transport"]["capacityResources"][number]["usableCapacityRate"]): RateFact {
  return value.state === "known" ? { state: "known", value: value.value } : { state: "unknown", reasonCode: value.reasonCodes[0] };
}

function pointKey(point: { x: number; y: number }): string {
  return `${point.x},${point.y}`;
}

function candidatePath(candidate: MiningCandidateDto, drillId: string): MiningCandidateDto["edges"] | null {
  const outgoing = new Map(candidate.edges.map((edge) => [edge.fromFacilityId, edge]));
  const path: MiningCandidateDto["edges"] = [];
  const visited = new Set<string>();
  let cursor = drillId;
  while (cursor !== candidate.destination.coreFacilityId) {
    if (visited.has(cursor)) return null;
    visited.add(cursor);
    const edge = outgoing.get(cursor);
    if (edge === undefined) return null;
    path.push(edge);
    cursor = edge.toFacilityId;
  }
  return path;
}

function resourceTouchesPath(
  resource: EvaluationResult["transport"]["capacityResources"][number],
  path: MiningCandidateDto["edges"],
  candidate: MiningCandidateDto,
): boolean {
  const facilities = new Set(path.flatMap((edge) => [edge.fromFacilityId, edge.toFacilityId]));
  const positions = new Set(candidate.placements.filter((placement) => facilities.has(placement.facilityId)).map((placement) => pointKey(placement.position)));
  switch (resource.key.kind) {
    case "belt_tile": return positions.has(pointKey(resource.key.position));
    case "crossing_axis": return positions.has(pointKey(resource.key.position));
    case "bridge_pair": return positions.has(pointKey(resource.key.source)) && positions.has(pointKey(resource.key.destination));
    case "core_receive": return facilities.has(resource.key.coreFacilityId)
      && path[path.length - 1]?.toPortId === resource.key.receivePortId;
  }
}

function applyRouteIncrementChecks(
  candidate: MiningCandidateDto,
  evaluation: EvaluationResult,
  miningSnapshot: MiningSnapshotDto,
): { accepted: boolean; reason: PlanningReasonCode | null } {
  const state: RouteIncrementState = { edges: [], occupiedPositions: [], attachedDrillFacilityIds: [] };
  const assignedByResource = new Map<string, number>();
  for (const drill of miningSnapshot.drills) {
    const path = candidatePath(candidate, drill.facilityId);
    if (path === null) return { accepted: false, reason: "NO_ROUTE_TO_CORE" };
    const resources = evaluation.transport.capacityResources.filter((entry) => resourceTouchesPath(entry, path, candidate));
    const facts = resources.map((entry) => {
      const used = assignedByResource.get(entry.resourceId) ?? 0;
      const usable = rateAsFact(entry.usableCapacityRate);
      return {
        nominalCapacityRate: usable,
        externalReservedRate: { state: "known", value: 0 } as RateFact,
        assignedRate: { state: "known", value: used } as RateFact,
      };
    });
    const remaining = minRemainingCapacity(facts);
    const supply = drill.supplyRate;
    const transition = tryRouteIncrement(state, {
      drillFacilityId: drill.facilityId,
      edges: path,
      occupiedPositions: candidate.placements
        .filter((placement) => path.some((edge) => edge.fromFacilityId === placement.facilityId || edge.toFacilityId === placement.facilityId))
        .filter((placement) => placement.facilityId !== drill.facilityId && placement.facilityId !== candidate.destination.coreFacilityId)
        .map((placement) => placement.position),
      minRemainingCapacity: remaining,
    });
    if (!transition.accepted) return { accepted: false, reason: transition.reasonCode };
    Object.assign(state, transition.state);
    if (supply.state !== "known") return { accepted: false, reason: supply.reasonCode };
    const acceptedRate = facts.length === 0 ? supply.value : Math.min(supply.value, remaining.state === "known" ? remaining.value : 0);
    for (const resource of resources) {
      assignedByResource.set(resource.resourceId, (assignedByResource.get(resource.resourceId) ?? 0) + acceptedRate);
    }
  }
  return { accepted: true, reason: null };
}

function variantUpperBound(input: LogisticsSnapshotDto): number | null {
  const supplies = input.miningSnapshot.drills.map((drill) => drill.supplyRate);
  if (supplies.some((fact) => fact.state !== "known")) return null;
  const totalSupply = supplies.reduce((sum, fact) => sum + (fact.state === "known" ? fact.value : 0), 0);
  const coreFact = input.miningSnapshot.coreReceiveCapacity;
  let coreCapacity: RateFact;
  if (coreFact === undefined) {
    coreCapacity = input.miningSnapshot.operatingCondition.continuousCoreAcceptance
      ? { state: "known", value: totalSupply }
      : { state: "unknown", reasonCode: "CORE_RECEIVE_UNKNOWN" };
  } else if (coreFact.nominalCapacityRate.state !== "known") {
    coreCapacity = { state: "unknown", reasonCode: coreFact.nominalCapacityRate.reasonCode };
  } else if (coreFact.externalReservedRate.state !== "known") {
    coreCapacity = { state: "unknown", reasonCode: coreFact.externalReservedRate.reasonCode };
  } else {
    coreCapacity = { state: "known", value: Math.max(0, coreFact.nominalCapacityRate.value - coreFact.externalReservedRate.value) };
  }
  const usableBlocks = input.transportBlockIds.map((blockId) => input.miningSnapshot.blockFacts[blockId]?.nominalCapacityRate
    ?? { state: "unknown", reasonCode: "NO_CAPACITY_PROFILE" } as RateFact);
  const maxPermittedRate = usableBlocks.reduce<number | null>((sum, fact) => {
    if (sum === null || fact.state !== "known") return null;
    return sum + fact.value;
  }, 0);
  const outletCount = input.edgeOutlets?.length ?? Math.max(1, input.drillPositions.length);
  const outletRates: RateFact[] = Array.from({ length: outletCount }, () => maxPermittedRate === null
    ? { state: "unknown", reasonCode: "NO_CAPACITY_PROFILE" }
    : { state: "known", value: maxPermittedRate });
  const routeRates = maxPermittedRate === null ? usableBlocks : [{ state: "known", value: maxPermittedRate } as RateFact];
  return provenDeliveryUpperBound({
    currentDeliveredRate: { state: "known", value: 0 },
    remainingDrillSupplyRate: { state: "known", value: totalSupply },
    coreRemainingCapacityRate: coreCapacity,
    openOutletCapacityRates: outletRates,
    permittedRouteCapacityRates: routeRates,
  });
}

/** 固定宽度 8 的联合束搜索；容量上界来自允许的全域，不按暂态路段容量剪枝。 */
export function runJointBeamSearch(variants: readonly JointBeamVariant[], options: {
  targetRate: number;
  budget: LogisticsSearchBudget;
  deterministic?: boolean;
}): JointBeamResult {
  const startedAt = Date.now();
  const deterministic = options.deterministic ?? true;
  const ordered = [...variants].map((variant) => ({ ...variant, upperBound: variantUpperBound(variant.input) }))
    .sort((left, right) => {
      const a = left.upperBound ?? Number.POSITIVE_INFINITY;
      const b = right.upperBound ?? Number.POSITIVE_INFINITY;
      return b - a || textCompare(left.variantId, right.variantId);
    });
  const beamWidthTruncated = ordered.length > BEAM_WIDTH;
  const beam = ordered.slice(0, BEAM_WIDTH);
  const usage: LogisticsSearchBudget = { ...EMPTY_USAGE, beamStatesExpanded: 0 };
  const candidates: PlannerCandidateResult[] = [];
  let partialBest: PartialBestDiagnostic | null = null;
  for (const variant of beam) {
    if (usage.beamStatesExpanded >= options.budget.beamStatesExpanded) break;
    if (!deterministic && usage.beamStatesExpanded > 0 && Date.now() - startedAt > options.budget.wallTimeMs) break;
    usage.beamStatesExpanded += 1;
    const drillSupply = variant.input.miningSnapshot.drills.reduce((sum, drill) => sum + (drill.supplyRate.state === "known" ? drill.supplyRate.value : 0), 0);
    const diagnostic: PartialBestDiagnostic = {
      candidateId: `partial-${hash({ variantId: variant.variantId, drillSupply })}`,
      spatialCandidateId: variant.variantId,
      drillCount: variant.input.drillPositions.length,
      deliveryUpperBound: variant.upperBound,
      reason: "联合束搜索未完成的布局状态；仅用于诊断",
    };
    if (partialBest === null || (diagnostic.deliveryUpperBound ?? Number.POSITIVE_INFINITY) > (partialBest.deliveryUpperBound ?? Number.POSITIVE_INFINITY)) partialBest = diagnostic;
    const transportChoices = [...variant.input.transportBlockIds].sort(textCompare);
    const routeChoiceCount = Math.max(1, transportChoices.length);
    const branchCount = beam.length * routeChoiceCount;
    const perVariantBudget: LogisticsSearchBudget = {
      graphNodeExpansions: Math.max(1, Math.floor(options.budget.graphNodeExpansions / branchCount)),
      beamStatesExpanded: 0,
      routeQueries: Math.max(1, Math.floor(options.budget.routeQueries / branchCount)),
      candidateChecks: Math.max(1, Math.floor(options.budget.candidateChecks / branchCount)),
      preflightCalls: Math.max(1, Math.floor(options.budget.preflightCalls / branchCount)),
      candidateCount: Math.max(1, Math.floor(options.budget.candidateCount / branchCount)),
      memoryBytes: Math.max(1, Math.floor(options.budget.memoryBytes / branchCount)),
      wallTimeMs: deterministic ? options.budget.wallTimeMs : 10_000,
    };
    const branchInputs = transportChoices.length === 0
      ? [variant.input]
      : transportChoices.map((blockId) => ({ ...variant.input, transportBlockIds: [blockId] }));
    for (const branchInput of branchInputs) {
      if (usage.candidateChecks >= options.budget.candidateChecks || usage.graphNodeExpansions >= options.budget.graphNodeExpansions) break;
      const generated = generateLogisticsCandidates(branchInput, {
        strategies: ["shared_trunk_dijkstra"],
        budget: perVariantBudget,
        deterministic,
      });
    usage.graphNodeExpansions += generated.usage.graphNodeExpansions;
    usage.routeQueries += generated.usage.routeQueries;
    usage.candidateChecks += generated.usage.candidateChecks;
    usage.preflightCalls += generated.usage.preflightCalls;
    usage.candidateCount += generated.usage.candidateCount;
    usage.memoryBytes += generated.usage.memoryBytes;
    usage.wallTimeMs += generated.usage.wallTimeMs;
    for (const result of generated.candidates) {
      const candidate: MiningCandidateDto = {
        ...result.candidate,
        candidateId: `joint-${hash(stableCandidateIdentity(result.candidate))}`,
        algorithmId: "joint_beam_search",
      };
      const plannerStats = {
        graphNodeExpansions: usage.graphNodeExpansions,
        beamStatesExpanded: usage.beamStatesExpanded,
        routeQueries: usage.routeQueries,
        candidateChecks: usage.candidateChecks,
        preflightCalls: usage.preflightCalls,
        candidatesProduced: usage.candidateCount,
        truncatedBy: generated.status === "BUDGET_EXHAUSTED" ? ["BUDGET_EXHAUSTED"] as Array<"BUDGET_EXHAUSTED" | "WALL_TIME"> : [],
      };
      const evaluation = EvaluationResultSchema.parse(evaluateMiningCandidate(variant.input.miningSnapshot, candidate, { plannerStats }));
      const ranking = RankingResultSchema.parse(rankMiningEvaluation(evaluation, {
        profileVersion: variant.input.miningSnapshot.rankingProfileVersion,
        targetRate: options.targetRate,
        materialBudgets: variant.input.miningSnapshot.materialBudgets,
        maxAdditionalFootprintTiles: variant.input.miningSnapshot.maxAdditionalFootprintTiles,
      }));
      const transition = applyRouteIncrementChecks(candidate, evaluation, variant.input.miningSnapshot);
      if (!transition.accepted && evaluation.flowTopology.support.status === "supported" && evaluation.feasibility.status === "valid") continue;
      candidates.push({ candidate, sourceStrategies: ["joint_beam_search"], evaluation, ranking });
      partialBest = null;
    }
    if (generated.status === "BUDGET_EXHAUSTED") break;
    }
  }
  const timedOut = !deterministic && Date.now() - startedAt > options.budget.wallTimeMs;
  const exhausted = usage.beamStatesExpanded < Math.min(beam.length, options.budget.beamStatesExpanded)
    || usage.beamStatesExpanded >= options.budget.beamStatesExpanded && usage.beamStatesExpanded < beam.length;
  if (timedOut) usage.wallTimeMs = Date.now() - startedAt;
  const status: JointBeamResult["status"] = timedOut || exhausted ? "BUDGET_EXHAUSTED"
    : beamWidthTruncated || candidates.length === 0 ? "PARTIAL" : "COMPLETED";
  return { candidates, usage, partialBest, beamWidth: BEAM_WIDTH, beamWidthTruncated, status, wallTimeExceeded: timedOut };
}

interface StrategyExecution {
  strategy: PlannerStrategy;
  candidates: PlannerCandidateResult[];
  usage: LogisticsSearchBudget;
  status: "COMPLETED" | "BUDGET_EXHAUSTED" | "NO_COMPLETE_CANDIDATE" | "PARTIAL";
  partialBest: PartialBestDiagnostic | null;
  beamWidthTruncated: boolean;
  wallTimeExceeded: boolean;
}

function executeStrategy(
  fixture: PlannerFixture,
  snapshot: MiningSnapshotDto,
  spatial: SpatialCandidatesResult,
  strategy: PlannerStrategy,
  units: number,
  deterministic: boolean,
  spatialMode: SolverOptions["spatialMode"],
  wallTimeMs: number,
): StrategyExecution {
  const layouts = spatialMode === "fixed_drills" ? fixedDrillSeed(strategy, spatial) : spatialSeedFor(strategy, spatial);
  const selectedLayouts = spatialMode === "fixed_drills" && layouts.length > 0 ? [layouts[0]] : layouts;
  if (selectedLayouts.length === 0) {
    return { strategy, candidates: [], usage: { ...EMPTY_USAGE }, status: "NO_COMPLETE_CANDIDATE", partialBest: null, beamWidthTruncated: false, wallTimeExceeded: false };
  }
  const inputs = selectedLayouts.map((layout) => buildLogisticsInput(fixture, snapshot, spatial, layout));
  const budget = searchBudgetWithWallTime(units, wallTimeMs);
  if (strategy === "joint_beam_search") {
    const joint = runJointBeamSearch(inputs.map((input, index) => ({ variantId: selectedLayouts[index].candidateId, input })), {
      targetRate: snapshot.targetRate.state === "known" ? snapshot.targetRate.value : 0,
      budget,
      deterministic,
    });
    const wallTimeExceeded = joint.wallTimeExceeded;
    const exhaustedByBudget = joint.status === "BUDGET_EXHAUSTED" && !wallTimeExceeded;
    const candidates = joint.candidates.map((candidate) => markCandidateTruncated(candidate,
      wallTimeExceeded ? "WALL_TIME" : exhaustedByBudget ? "BUDGET_EXHAUSTED" : null));
    return {
      strategy,
      candidates,
      usage: joint.usage,
      status: joint.status,
      partialBest: joint.partialBest,
      beamWidthTruncated: joint.beamWidthTruncated,
      wallTimeExceeded,
    };
  }
  const logisticsStrategy = strategy as LogisticsStrategy;
  const search = generateLogisticsCandidates(inputs[0], {
    strategies: [logisticsStrategy],
    budget,
    deterministic,
  });
  const wallTimeExceeded = !deterministic && search.status === "BUDGET_EXHAUSTED" && search.usage.wallTimeMs >= budget.wallTimeMs;
  const exhaustedByBudget = search.status === "BUDGET_EXHAUSTED" && !wallTimeExceeded;
  return {
    strategy,
    candidates: search.candidates.map((candidate) => markCandidateTruncated(candidate,
      wallTimeExceeded ? "WALL_TIME" : exhaustedByBudget ? "BUDGET_EXHAUSTED" : null)),
    usage: search.usage,
    status: search.status === "BUDGET_EXHAUSTED" ? "BUDGET_EXHAUSTED"
      : search.candidates.length > 0 ? "COMPLETED" : "NO_COMPLETE_CANDIDATE",
    partialBest: null,
    beamWidthTruncated: false,
    wallTimeExceeded,
  };
}

function markCandidateTruncated(candidate: PlannerCandidateResult, code: "BUDGET_EXHAUSTED" | "WALL_TIME" | null): PlannerCandidateResult {
  if (candidate.evaluation === null || code === null) return candidate;
  return {
    ...candidate,
    evaluation: EvaluationResultSchema.parse({
      ...candidate.evaluation,
      plannerStats: {
        ...candidate.evaluation.plannerStats,
        truncatedBy: [code],
      },
    }),
  };
}

function summarizeStrategy(
  strategy: PlannerStrategy,
  candidates: readonly PlannerCandidateResult[],
  allocated: number,
  logicalUsed: number,
  usage: LogisticsSearchBudget,
  logicalCalls: number,
): StrategyBestOfStats {
  const reasons = new Map<string, number>();
  const valid = candidates.filter((candidate) => candidate.evaluation?.feasibility.status === "valid");
  const met = valid.filter((candidate) => candidate.evaluation?.target.status === "met");
  const unknown = candidates.filter((candidate) => candidate.evaluation?.feasibility.status === "unknown" || candidate.evaluation?.target.status === "unknown");
  for (const candidate of candidates) {
    for (const code of [
      ...(candidate.evaluation?.feasibility.reasonCodes ?? []),
      ...(candidate.evaluation?.target.status === "unknown" ? ["CAPACITY_UNKNOWN"] : []),
      ...(candidate.ranking?.reasonCodes ?? []),
    ]) reasons.set(code, (reasons.get(code) ?? 0) + 1);
  }
  const sorted = [...candidates].sort(compareGenerated);
  const best = sorted[0];
  return {
    strategy,
    searchStatus: "COMPLETED",
    truncatedBy: [],
    validCount: valid.length,
    metCount: met.length,
    unknownCount: unknown.length,
    bestCandidateId: best?.candidate.candidateId ?? null,
    bestEvaluationId: best?.evaluation?.evaluationId ?? null,
    bestRankingId: best?.ranking?.rankingId ?? null,
    failureReasons: [...reasons].map(([code, count]) => ({ code, count })).sort((a, b) => textCompare(a.code, b.code)),
    budgetAllocated: allocated,
    logicalBudgetUsed: logicalUsed,
    physicalBudgetUsed: publicUsage(usage),
    logicalCalls,
    physicalCalls: usage.routeQueries + usage.candidateChecks + usage.preflightCalls + usage.beamStatesExpanded,
  };
}

function mergedStatsForStrategy(
  alternatives: readonly BestOfCandidate[],
  strategy: PlannerStrategy,
  allocated: number,
  logicalUsed: number,
  usage: LogisticsSearchBudget,
  logicalCalls: number,
): StrategyBestOfStats {
  const perStrategy = alternatives.filter((candidate) => candidate.sourceStrategies.includes(strategy));
  return summarizeStrategy(strategy, perStrategy, allocated, logicalUsed, usage, logicalCalls);
}

function bestCandidate(alternatives: readonly BestOfCandidate[]): BestOfCandidate | null {
  const scored = alternatives.filter((candidate) => candidate.evaluation?.feasibility.status === "valid" && candidate.ranking?.status === "scored");
  if (scored.length > 0) return [...scored].sort(compareGenerated)[0];
  const valid = alternatives.filter((candidate) => candidate.evaluation?.feasibility.status === "valid");
  return valid.length > 0 ? [...valid].sort(compareGenerated)[0] : null;
}

function createBestOf(
  mode: SchedulingMode,
  strategies: readonly PlannerStrategy[],
  results: readonly StrategyExecution[],
  allocations: Record<string, number>,
  logicalUsedByStrategy: Record<string, number>,
  logicalCallsByStrategy: Record<string, number>,
  budgetTotal: number,
  partialBest: PartialBestDiagnostic | null,
  strictReplay: boolean,
): BestOfResult {
  const merged = mergeCandidates(results.flatMap((result) => result.candidates));
  const aggregateUsage = results.reduce((usage, result) => addUsage(usage, result.usage), { ...EMPTY_USAGE });
  const stats = STRATEGY_REGISTRATION_ORDER.filter((strategy) => strategies.includes(strategy)).map((strategy) => {
    const executions = results.filter((entry) => entry.strategy === strategy);
    const usage = executions.reduce((sum, entry) => addUsage(sum, entry.usage), { ...EMPTY_USAGE });
    const summary = mergedStatsForStrategy(merged.alternatives, strategy, allocations[strategy] ?? 0, logicalUsedByStrategy[strategy] ?? 0, usage,
      logicalCallsByStrategy[strategy] ?? 0);
    summary.searchStatus = executions.some((entry) => entry.status === "BUDGET_EXHAUSTED") ? "BUDGET_EXHAUSTED"
      : executions.some((entry) => entry.status === "PARTIAL") ? "PARTIAL"
        : executions.some((entry) => entry.status === "COMPLETED") ? "COMPLETED" : "NO_COMPLETE_CANDIDATE";
    if (summary.searchStatus === "BUDGET_EXHAUSTED" && !executions.some((entry) => entry.wallTimeExceeded)) summary.truncatedBy.push("BUDGET_EXHAUSTED");
    if (executions.some((entry) => entry.wallTimeExceeded)) summary.truncatedBy.push("WALL_TIME");
    if (executions.some((entry) => entry.beamWidthTruncated)) summary.truncatedBy.push("BEAM_WIDTH");
    if (summary.bestCandidateId === null) {
      const reason = summary.truncatedBy.includes("WALL_TIME") ? "WALL_TIME"
        : summary.truncatedBy.includes("BUDGET_EXHAUSTED") ? "BUDGET_EXHAUSTED"
          : summary.searchStatus === "PARTIAL" ? "UNKNOWN_REASON" : "NO_ROUTE_TO_CORE";
      summary.failureReasons = [...summary.failureReasons, { code: reason, count: 1 }].sort((a, b) => textCompare(a.code, b.code));
    }
    return summary;
  });
  const winner = bestCandidate(merged.alternatives);
  const budgetCut = results.some((result) => result.status === "BUDGET_EXHAUSTED");
  const wallTimeout = !strictReplay && results.some((result) => result.wallTimeExceeded);
  const beamCut = results.some((result) => result.beamWidthTruncated);
  const truncatedBy: BestOfResult["truncatedBy"] = [];
  if (budgetCut && !wallTimeout) truncatedBy.push("BUDGET_EXHAUSTED");
  if (wallTimeout) truncatedBy.push("WALL_TIME");
  if (beamCut) truncatedBy.push("BEAM_WIDTH");
  const status: BestOfResult["status"] = wallTimeout || budgetCut ? "BUDGET_EXHAUSTED"
    : beamCut ? "PARTIAL" : "COMPLETED";
  const candidateReferences = merged.alternatives.flatMap((candidate) => candidate.evaluation === null || candidate.ranking === null ? [] : [{
    candidateId: candidate.candidate.candidateId,
    evaluationId: candidate.evaluation.evaluationId,
    rankingId: candidate.ranking.rankingId,
    sourceStrategies: candidate.sourceStrategies,
  }]);
  return {
    mode,
    status,
    bestCandidate: winner,
    strategyStats: stats,
    alternatives: merged.alternatives,
    candidateReferences,
    uniqueCandidateCount: merged.alternatives.length,
    budgetTotal,
    budgetAllocatedByStrategy: allocations,
    logicalBudgetUsed: Object.values(logicalUsedByStrategy).reduce((sum, value) => sum + value, 0),
    physicalBudgetUsed: publicUsage(aggregateUsage),
    sharedCacheEnabled: mode === "dynamic_best_of",
    sharedCacheHits: mode === "dynamic_best_of" ? merged.cacheHits : 0,
    warmStartTransfers: [],
    partialBest,
    truncatedBy,
  };
}

function normalizeStrategies(strategies: readonly PlannerStrategy[] | undefined): PlannerStrategy[] {
  const requested = strategies ?? [...STRATEGY_REGISTRATION_ORDER];
  const unique = new Set(requested);
  if (unique.size !== requested.length || requested.length === 0) throw new PlannerInputError("INVALID_STRATEGIES", "Strategies must be a non-empty unique list", "strategies");
  for (const strategy of requested) {
    if (!STRATEGY_REGISTRATION_ORDER.includes(strategy)) throw new PlannerInputError("INVALID_STRATEGIES", `Unsupported strategy ${strategy}`, "strategies");
  }
  return STRATEGY_REGISTRATION_ORDER.filter((strategy) => unique.has(strategy));
}

function executeFair(
  fixture: PlannerFixture,
  snapshot: MiningSnapshotDto,
  spatial: SpatialCandidatesResult,
  strategies: readonly PlannerStrategy[],
  budget: number,
  deterministic: boolean,
  spatialMode: SolverOptions["spatialMode"],
  wallTimeMs: number,
): BestOfResult {
  const allocations = distributeStaticBudget(budget, strategies);
  const results: StrategyExecution[] = [];
  const logicalUsed: Record<string, number> = {};
  const logicalCalls: Record<string, number> = {};
  for (const strategy of STRATEGY_REGISTRATION_ORDER.filter((entry) => strategies.includes(entry))) {
    const allocated = allocations[strategy] ?? 0;
    const result = executeStrategy(fixture, snapshot, spatial, strategy, allocated, deterministic, spatialMode, wallTimeMs);
    results.push(result);
    logicalUsed[strategy] = Math.min(allocated, result.usage.candidateChecks + result.usage.beamStatesExpanded);
    logicalCalls[strategy] = 1;
  }
  const partial = results.map((result) => result.partialBest).filter((item): item is PartialBestDiagnostic => item !== null)
    .sort((left, right) => (right.deliveryUpperBound ?? Number.POSITIVE_INFINITY) - (left.deliveryUpperBound ?? Number.POSITIVE_INFINITY))[0] ?? null;
  return createBestOf("fair_benchmark", strategies, results, allocations, logicalUsed, logicalCalls, budget, partial, deterministic);
}

function dynamicAllocation(
  strategies: readonly PlannerStrategy[],
  total: number,
  firstRound: readonly StrategyExecution[],
  baseline: Record<string, number>,
): Record<string, number> {
  const usedBase = Object.values(baseline).reduce((sum, value) => sum + value, 0);
  let remaining = Math.max(0, total - usedBase);
  const firstByStrategy = new Map(firstRound.map((entry) => [entry.strategy, entry]));
  const priority = [...strategies].sort((left, right) => {
    const leftCandidates = firstByStrategy.get(left)?.candidates ?? [];
    const rightCandidates = firstByStrategy.get(right)?.candidates ?? [];
    const leftBest = leftCandidates.map(candidateScore).filter((score): score is number => score !== null).sort((a, b) => a - b)[0] ?? Number.POSITIVE_INFINITY;
    const rightBest = rightCandidates.map(candidateScore).filter((score): score is number => score !== null).sort((a, b) => a - b)[0] ?? Number.POSITIVE_INFINITY;
    const leftMissing = leftCandidates.length === 0 ? 0 : 1;
    const rightMissing = rightCandidates.length === 0 ? 0 : 1;
    return leftMissing - rightMissing || leftBest - rightBest
      || STRATEGY_REGISTRATION_ORDER.indexOf(left) - STRATEGY_REGISTRATION_ORDER.indexOf(right);
  });
  const receivers = priority.slice(0, Math.min(2, priority.length));
  const allocation = { ...baseline };
  let cursor = 0;
  while (remaining > 0 && receivers.length > 0) {
    const strategy = receivers[cursor % receivers.length];
    allocation[strategy] += 1;
    remaining -= 1;
    cursor += 1;
  }
  return allocation;
}

function executeDynamic(
  fixture: PlannerFixture,
  snapshot: MiningSnapshotDto,
  spatial: SpatialCandidatesResult,
  strategies: readonly PlannerStrategy[],
  budget: number,
  deterministic: boolean,
  spatialMode: SolverOptions["spatialMode"],
  wallTimeMs: number,
): BestOfResult {
  const firstBudget = distributeStaticBudget(Math.min(budget, strategies.length * Math.max(1, Math.floor(budget / (2 * strategies.length)))), strategies);
  const firstRound = STRATEGY_REGISTRATION_ORDER.filter((entry) => strategies.includes(entry)).map((strategy) =>
    executeStrategy(fixture, snapshot, spatial, strategy, firstBudget[strategy] ?? 0, deterministic, spatialMode, wallTimeMs));
  const allocations = dynamicAllocation(strategies, budget, firstRound, firstBudget);
  const results: StrategyExecution[] = [];
  const logicalUsed: Record<string, number> = {};
  const logicalCalls: Record<string, number> = {};
  for (const strategy of STRATEGY_REGISTRATION_ORDER.filter((entry) => strategies.includes(entry))) {
    const base = firstBudget[strategy] ?? 0;
    const allocated = allocations[strategy] ?? 0;
    const initial = firstRound.find((entry) => entry.strategy === strategy)!;
    if (allocated <= base) {
      results.push(initial);
      logicalUsed[strategy] = Math.min(allocated, initial.usage.candidateChecks + initial.usage.beamStatesExpanded);
      logicalCalls[strategy] = 1;
      continue;
    }
    const expanded = executeStrategy(fixture, snapshot, spatial, strategy, allocated, deterministic, spatialMode, wallTimeMs);
    const combined = mergeCandidates([...initial.candidates, ...expanded.candidates]).alternatives;
    results.push({
      ...expanded,
      candidates: combined,
      usage: addUsage(initial.usage, expanded.usage),
      partialBest: expanded.partialBest ?? initial.partialBest,
      status: initial.wallTimeExceeded ? "BUDGET_EXHAUSTED" : expanded.status,
      wallTimeExceeded: expanded.wallTimeExceeded || initial.wallTimeExceeded,
    });
    logicalUsed[strategy] = Math.min(allocated, expanded.usage.candidateChecks + expanded.usage.beamStatesExpanded);
    logicalCalls[strategy] = 2;
  }
  const partial = results.map((result) => result.partialBest).filter((item): item is PartialBestDiagnostic => item !== null)
    .sort((left, right) => (right.deliveryUpperBound ?? Number.POSITIVE_INFINITY) - (left.deliveryUpperBound ?? Number.POSITIVE_INFINITY))[0] ?? null;
  return createBestOf("dynamic_best_of", strategies, results, allocations, logicalUsed, logicalCalls, budget, partial, deterministic);
}

/** 生产需求、空间候选、物流搜索、评价与排序串成一条只读确定性管线。 */
export function solveFixture(fixtureValue: unknown, options: SolverOptions = {}): PlannerRunResult {
  try {
    const fixture = record(fixtureValue, "fixture") as unknown as PlannerFixture;
    if (typeof fixture.fixtureId !== "string" || fixture.fixtureId.length === 0) throw new PlannerInputError("INVALID_INPUT", "fixtureId is required", "fixtureId");
    if (!Array.isArray(fixture.productionTargets) || fixture.productionTargets.length === 0) {
      throw new PlannerInputError("MISSING_TARGET", "At least one production target is required", "productionTargets");
    }
    const strategies = normalizeStrategies(options.strategies);
    const budget = options.budget ?? 60;
    if (!Number.isInteger(budget) || budget < 1) throw new PlannerInputError("INVALID_BUDGET", "budget must be a positive integer", "budget");
    const deterministic = options.deterministic ?? true;
    const wallTimeMs = options.wallTimeMs ?? 10_000;
    if (!Number.isFinite(wallTimeMs) || wallTimeMs < 0) throw new PlannerInputError("INVALID_BUDGET", "wallTimeMs must be non-negative", "wallTimeMs");
    const projection = projectKnowledgeResponse(fixture.knowledgeResponse);
    const productionDemand = computeMultiTargetProductionDemand({
      targets: fixture.productionTargets,
      recipes: toProductionRecipes(projection),
    });
    const targetRate = getTargetDemand(productionDemand, fixture.miningSnapshot.targetOreResourceId);
    const request = createPlanningRequest(fixture, strategies, targetRate, budget, wallTimeMs);
    const miningSnapshot: MiningSnapshotDto = {
      ...fixture.miningSnapshot,
      snapshotRef: request.snapshotRef,
      targetRate: { state: "known", value: targetRate },
      targetOreResourceId: request.target.oreResourceId,
      targetCoreFacilityId: request.target.coreFacilityId,
      materialBudgets: request.materialBudgets,
      maxAdditionalFootprintTiles: request.maxAdditionalFootprintTiles,
      rankingProfileVersion: request.rankingProfile.profileVersion,
    };
    const spatial = generateSpatialCandidates({
      snapshot: fixture.planningSnapshot,
      miningSnapshot,
      drill: fixture.drill,
      options: fixture.spatialOptions,
    });
    const mode = options.mode ?? "fair_benchmark";
    const bestOf = mode === "fair_benchmark"
      ? executeFair(fixture, miningSnapshot, spatial, strategies, budget, deterministic, options.spatialMode ?? "end_to_end", wallTimeMs)
      : executeDynamic(fixture, miningSnapshot, spatial, strategies, budget, deterministic, options.spatialMode ?? "end_to_end", wallTimeMs);
    for (const candidate of bestOf.alternatives) {
      if (candidate.evaluation !== null) EvaluationResultSchema.parse(JSON.parse(JSON.stringify(candidate.evaluation)));
      if (candidate.ranking !== null) RankingResultSchema.parse(JSON.parse(JSON.stringify(candidate.ranking)));
    }
    return {
      schemaVersion: 1,
      fixtureId: fixture.fixtureId,
      request,
      productionDemand,
      spatial,
      bestOf,
      strictReplay: deterministic,
    };
  } catch (error) {
    normalizePlannerError(error);
  }
}

function budgetSchema(total: number): BenchmarkRun["budget"] {
  const vector = toSearchBudget(Math.max(1, total));
  return {
    graphNodeExpansions: { kind: "bounded", value: vector.graphNodeExpansions },
    beamStatesExpanded: { kind: "bounded", value: vector.beamStatesExpanded },
    routeQueries: { kind: "bounded", value: vector.routeQueries },
    candidateChecks: { kind: "bounded", value: vector.candidateChecks },
    preflightCalls: { kind: "bounded", value: vector.preflightCalls },
    candidateCount: { kind: "bounded", value: vector.candidateCount },
    memoryBytes: { kind: "bounded", value: vector.memoryBytes },
    wallTimeMs: { kind: "bounded", value: vector.wallTimeMs },
  };
}

function alternativeForStrategy(result: BestOfResult, strategy: PlannerStrategy): BestOfCandidate | null {
  return result.alternatives.filter((candidate) => candidate.sourceStrategies.includes(strategy)).sort(compareGenerated)[0] ?? null;
}

function makeBenchmarkRun(
  fixture: PlannerFixture,
  result: BestOfResult,
  strategy: PlannerStrategy,
  layerId: BenchmarkLayerId,
  budget: number,
  elapsedMs: number,
  runQualifier = "primary",
): BenchmarkRun {
  const candidate = alternativeForStrategy(result, strategy);
  const evaluation = candidate?.evaluation ?? null;
  const ranking = candidate?.ranking ?? null;
  const feasibility = evaluation?.feasibility.status ?? "unknown";
  const targetStatus = evaluation?.target.status ?? "unknown";
  const rankingStatus = ranking?.status ?? "unscored";
  const strategyStats = result.strategyStats.find((entry) => entry.strategy === strategy);
  const terminalStatus = strategyStats?.truncatedBy.includes("WALL_TIME") ? "TIMEOUT"
    : strategyStats?.searchStatus === "BUDGET_EXHAUSTED" ? "PARTIAL"
      : strategyStats?.searchStatus === "PARTIAL" ? "PARTIAL"
        : candidate === null ? "INFEASIBLE" : "FEASIBLE";
  const task = {
    taskId: fixture.fixtureId,
    snapshotRef: fixture.planningSnapshot.snapshotRef!,
    terminalStatus,
    physicalFeasibility: feasibility,
    targetStatus,
    rankingStatus,
    bestEvaluationId: evaluation?.evaluationId ?? null,
    bestRankingId: ranking?.rankingId ?? null,
    elapsedMs,
  };
  const physicalMetCount = feasibility === "valid" && targetStatus === "met" ? 1 : 0;
  const unscoredValidCount = physicalMetCount === 1 && rankingStatus === "unscored" ? 1 : 0;
  return BenchmarkRunSchema.parse({
    schemaVersion: PLANNING_CONTRACT_VERSION,
    benchmarkRunId: `benchmark-${hash({ fixtureId: fixture.fixtureId, layerId, strategy, budget, runQualifier })}`,
    suiteId: `cmp-04-04-${layerId}`,
    suiteVersion: fixture.fixtureVersion,
    lockedTaskSetDigest: hash({ fixtureId: fixture.fixtureId, snapshot: fixture.planningSnapshot.snapshotRef }),
    algorithmId: strategy,
    operatingCondition: fixture.miningSnapshot.operatingCondition,
    flowModel: "directed_merge_tree_v1",
    rankingProfileId: "meet_target_balanced_v2",
    rankingProfileVersion: fixture.rankingProfileVersion ?? fixture.miningSnapshot.rankingProfileVersion,
    budget: budgetSchema(budget),
    runStatus: strategyStats?.truncatedBy.includes("WALL_TIME") ? "TIMEOUT"
      : strategyStats?.searchStatus === "BUDGET_EXHAUSTED" ? "BUDGET_EXHAUSTED"
        : terminalStatus === "FEASIBLE" ? "COMPLETED" : "PARTIAL",
    tasks: [task],
    summary: {
      totalTaskCount: 1,
      validTaskCount: feasibility === "valid" ? 1 : 0,
      invalidTaskCount: feasibility === "invalid" ? 1 : 0,
      unknownTaskCount: feasibility === "unknown" ? 1 : 0,
      physicalMetCount,
      physicalMetRate: { state: "known", value: physicalMetCount, unit: "ratio", reasonCodes: [] },
      unscoredValidCount,
      allTaskElapsedMs: elapsedMs,
      successfulTaskElapsedMs: physicalMetCount === 1 ? elapsedMs : 0,
    },
  });
}

function scoreOf(result: BestOfResult): number | null {
  const candidate = result.bestCandidate;
  return candidate?.ranking?.status === "scored" ? candidate.ranking.score : null;
}

function physicalMet(result: BestOfResult): boolean {
  return result.bestCandidate?.evaluation?.feasibility.status === "valid" && result.bestCandidate.evaluation.target.status === "met";
}

/** 只有单一来源且等总预算移除后变差或失去物理达标，才算独有赢家。 */
export function isUniqueWinner(input: {
  sourceStrategies: readonly PlannerStrategy[];
  winnerScore: number | null;
  winnerPhysicalMet: boolean;
  removedBestScore: number | null;
  removedPhysicalMet: boolean;
}): boolean {
  if (input.sourceStrategies.length !== 1) return false;
  if (input.winnerScore === null) return false;
  return input.removedBestScore === null
    || input.removedBestScore > input.winnerScore + EPSILON
    || input.winnerPhysicalMet && !input.removedPhysicalMet;
}

function layerFromResult(
  fixture: PlannerFixture,
  result: BestOfResult,
  strategies: readonly PlannerStrategy[],
  layerId: BenchmarkLayerId,
  budget: number,
  elapsedMs: number,
  ablations: BenchmarkLayer["ablations"] = [],
): BenchmarkLayer {
  const runs = strategies.map((strategy) => makeBenchmarkRun(fixture, result, strategy, layerId, budget, elapsedMs));
  for (const run of runs) BenchmarkRunSchema.parse(JSON.parse(JSON.stringify(run)));
  return {
    layerId,
    runs,
    bestScore: scoreOf(result),
    feasibleRate: result.alternatives.some((candidate) => candidate.evaluation?.feasibility.status === "valid") ? 1 : 0,
    physicalMetRate: physicalMet(result) ? 1 : 0,
    uniqueCandidateCount: result.uniqueCandidateCount,
    uniqueWinnerStrategies: [],
    ablations,
  };
}

/** 输出固定钻位、端到端和等总预算移除策略三层公平基准。 */
export function runThreeLayerBenchmark(fixture: PlannerFixture, options: {
  strategies?: readonly PlannerStrategy[];
  budget?: number;
  deterministic?: boolean;
} = {}): ThreeLayerBenchmark {
  const strategies = normalizeStrategies(options.strategies);
  const budget = options.budget ?? 60;
  const deterministic = options.deterministic ?? true;
  const fixed = solveFixture(fixture, { strategies, mode: "fair_benchmark", budget, deterministic, spatialMode: "fixed_drills" });
  const endToEnd = solveFixture(fixture, { strategies, mode: "fair_benchmark", budget, deterministic, spatialMode: "end_to_end" });
  const fixedStarted = Date.now();
  const full = solveFixture(fixture, { strategies, mode: "fair_benchmark", budget, deterministic, spatialMode: "end_to_end" }).bestOf;
  const ablations: BenchmarkLayer["ablations"] = [];
  const ablationRuns: BenchmarkRun[] = [];
  for (const removedStrategy of strategies) {
    const subset = strategies.filter((strategy) => strategy !== removedStrategy);
    if (subset.length === 0) continue;
    const rerun = solveFixture(fixture, { strategies: subset, mode: "fair_benchmark", budget, deterministic, spatialMode: "end_to_end" }).bestOf;
    ablations.push({ removedStrategy, bestScore: scoreOf(rerun), physicalMet: physicalMet(rerun) });
    const elapsedMs = deterministic ? 0 : Date.now() - fixedStarted;
    ablationRuns.push(...subset.map((strategy) => makeBenchmarkRun(fixture, rerun, strategy, "fixed_total_budget_best_of_ablation", budget, elapsedMs, `removed-${removedStrategy}`)));
  }
  const fixedElapsed = deterministic ? 0 : Date.now() - fixedStarted;
  const layers = [
    layerFromResult(fixture, fixed.bestOf, strategies, "fixed_drills", budget, deterministic ? 0 : fixedElapsed),
    layerFromResult(fixture, endToEnd.bestOf, strategies, "end_to_end", budget, deterministic ? 0 : fixedElapsed),
    layerFromResult(fixture, full, strategies, "fixed_total_budget_best_of_ablation", budget, deterministic ? 0 : fixedElapsed, ablations),
  ];
  layers[2].runs.push(...ablationRuns);
  const fullWinner = full.bestCandidate;
  if (fullWinner !== null && fullWinner.sourceStrategies.length === 1) {
    const only = fullWinner.sourceStrategies[0];
    const removed = ablations.find((entry) => entry.removedStrategy === only);
    if (removed !== undefined && isUniqueWinner({
      sourceStrategies: fullWinner.sourceStrategies,
      winnerScore: scoreOf(full),
      winnerPhysicalMet: physicalMet(full),
      removedBestScore: removed.bestScore,
      removedPhysicalMet: removed.physicalMet,
    })) {
      layers[2].uniqueWinnerStrategies = [only];
    } else {
      layers[2].uniqueWinnerStrategies = [];
    }
  } else layers[2].uniqueWinnerStrategies = [];
  // 第三层用等总预算消融确认端到端赢家后，同步回填第二层统计。
  layers[1].uniqueWinnerStrategies = [...layers[2].uniqueWinnerStrategies];
  for (const layer of layers) for (const run of layer.runs) BenchmarkRunSchema.parse(JSON.parse(JSON.stringify(run)));
  return { fixtureId: fixture.fixtureId, layers };
}

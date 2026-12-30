import { z } from "zod";

/** L2 内部规划合同的当前版本。每个公开 schema 都精确匹配此版本。 */
export const PLANNING_CONTRACT_VERSION = 1 as const;

const nonEmptyText = z.string().min(1);
const finiteNonNegative = z.number().finite().min(0);
const finitePositive = z.number().finite().gt(0);
const nonNegativeInteger = z.number().finite().int().min(0);
const positiveInteger = z.number().finite().int().gt(0);
const unitRatio = z.number().finite().min(0).max(1);
const unrestrictedRatio = z.number().finite().min(0);

/** 稳定的结构化原因码；说明文字不承担机器判定职责。 */
export const PlanningReasonCodeSchema = z.enum([
  "BUDGET_EXHAUSTED",
  "WALL_TIME",
  "UNSUPPORTED_FLOW_TOPOLOGY",
  "CAPACITY_UNKNOWN",
  "EXTERNAL_CAPACITY_UNKNOWN",
  "NO_CAPACITY_PROFILE",
  "CORE_RECEIVE_UNKNOWN",
  "SCAN_TRUNCATED",
  "SNAPSHOT_EXPIRED",
  "SNAPSHOT_SESSION_MISMATCH",
  "MAP_FACT_CHANGED",
  "PLACEMENT_UNKNOWN",
  "UNLOCK_UNKNOWN",
  "ROUTE_UNKNOWN",
  "MEASUREMENT_NOT_AVAILABLE",
  "DIVISION_BY_ZERO",
  "VALUE_NOT_APPLICABLE",
  "SHARED_SEGMENT_CAPACITY_EXCEEDED",
  "BELT_DIRECTION_MISMATCH",
  "DESTINATION_CAPACITY_EXCEEDED",
  "JOINT_CAPACITY_LIMIT",
  "MINING_RATE_UNKNOWN",
  "NO_ROUTE_TO_CORE",
  "SPATIAL_CONFLICT",
  "MATERIAL_BUDGET_EXCEEDED",
  "POWER_BUDGET_EXCEEDED",
  "UNKNOWN_REASON",
]);

export type PlanningReasonCode = z.infer<typeof PlanningReasonCodeSchema>;

export const PlanningStatusSchema = z.enum([
  "FEASIBLE",
  "PARTIAL",
  "INFEASIBLE",
  "UNKNOWN",
  "TIMEOUT",
  "STALE",
]);

export const PhysicalFeasibilitySchema = z.enum(["valid", "invalid", "unknown"]);
export const TargetStatusSchema = z.enum(["met", "unmet", "unknown", "not_applicable"]);
export const RankingStatusSchema = z.enum(["scored", "unscored", "excluded"]);
export const FlowModelSchema = z.enum(["directed_merge_tree_v1", "directed_capacity_flow_v1"]);

export const LayoutStrategySchema = z.enum([
  "independent_astar",
  "comb_layout",
  "bridge_lattice",
  "shared_trunk_dijkstra",
  "partitioned_outlets",
  "joint_beam_search",
]);

export const CoordinateSchema = z.object({
  x: z.number().finite().int(),
  y: z.number().finite().int(),
}).strict();

const ReasonListSchema = z.array(PlanningReasonCodeSchema);

/** 已知数值与未知、不可用或截断不会混成同一个数值零。 */
export const RateMeasurementSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("known"),
    value: finiteNonNegative,
    unit: z.literal("item/s"),
    reasonCodes: z.array(PlanningReasonCodeSchema).length(0),
  }).strict(),
  z.object({
    state: z.literal("unknown"),
    value: z.null(),
    unit: z.literal("item/s"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("not_applicable"),
    value: z.null(),
    unit: z.literal("item/s"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("truncated"),
    value: z.null(),
    unit: z.literal("item/s"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
]);

export const RatioMeasurementSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("known"),
    value: unitRatio,
    unit: z.literal("ratio"),
    reasonCodes: z.array(PlanningReasonCodeSchema).length(0),
  }).strict(),
  z.object({
    state: z.literal("unknown"),
    value: z.null(),
    unit: z.literal("ratio"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("not_applicable"),
    value: z.null(),
    unit: z.literal("ratio"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("truncated"),
    value: z.null(),
    unit: z.literal("ratio"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
]);

/** 目标达成率和需求负载率没有 1.0 的自然上限。 */
export const UnrestrictedRatioMeasurementSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("known"),
    value: unrestrictedRatio,
    unit: z.literal("ratio"),
    reasonCodes: z.array(PlanningReasonCodeSchema).length(0),
  }).strict(),
  z.object({
    state: z.literal("unknown"),
    value: z.null(),
    unit: z.literal("ratio"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("not_applicable"),
    value: z.null(),
    unit: z.literal("ratio"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("truncated"),
    value: z.null(),
    unit: z.literal("ratio"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
]);

export const TileMeasurementSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("known"),
    value: nonNegativeInteger,
    unit: z.literal("tile"),
    reasonCodes: z.array(PlanningReasonCodeSchema).length(0),
  }).strict(),
  z.object({
    state: z.literal("unknown"),
    value: z.null(),
    unit: z.literal("tile"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("not_applicable"),
    value: z.null(),
    unit: z.literal("tile"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
  z.object({
    state: z.literal("truncated"),
    value: z.null(),
    unit: z.literal("tile"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
]);

export const BudgetLimitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("bounded"), value: finiteNonNegative }).strict(),
  z.object({ kind: z.literal("unbounded") }).strict(),
]);

export const TileBudgetLimitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("bounded"), value: nonNegativeInteger }).strict(),
  z.object({ kind: z.literal("unbounded") }).strict(),
]);

export const PlanningReasonSchema = z.object({
  code: PlanningReasonCodeSchema,
  fieldPath: nonEmptyText,
  evidenceRefs: z.array(nonEmptyText),
}).strict();

const FixtureSnapshotSourceSchema = z.object({
  kind: z.literal("fixture"),
  fixtureId: nonEmptyText,
  fixtureVersion: nonEmptyText,
}).strict();

const BridgeSnapshotSourceSchema = z.object({
  kind: z.literal("bridge"),
  bridgeInstanceId: nonEmptyText,
  worldSessionId: nonEmptyText,
}).strict();

export const SnapshotSourceSchema = z.discriminatedUnion("kind", [
  FixtureSnapshotSourceSchema,
  BridgeSnapshotSourceSchema,
]);

const SnapshotRefBaseSchema = z.object({
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  snapshotId: nonEmptyText,
  source: SnapshotSourceSchema,
  status: z.enum(["CURRENT", "STALE"]),
  sampledTick: nonNegativeInteger,
  rulesFingerprint: nonEmptyText,
  mapFingerprint: nonEmptyText,
  contentDataDigest: nonEmptyText,
  gameVersion: nonEmptyText,
  reasonCodes: ReasonListSchema,
}).strict();

type SnapshotRefShape = z.infer<typeof SnapshotRefBaseSchema>;
export const SnapshotRefSchema: z.ZodType<SnapshotRefShape, z.ZodTypeDef, unknown> = requireJsonData(SnapshotRefBaseSchema.superRefine((snapshot, context) => {
  if (snapshot.status === "STALE" && snapshot.reasonCodes.length === 0) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["reasonCodes"],
      message: "STALE 快照必须给出至少一个结构化原因码",
    });
  }
  if (snapshot.status === "CURRENT" && snapshot.reasonCodes.length > 0) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["reasonCodes"],
      message: "CURRENT 快照不能携带过期原因码",
    });
  }
}));

export const OperatingConditionSchema = z.object({
  id: nonEmptyText,
  miningMode: z.literal("dry"),
  waterBoost: z.literal(false),
  timeBasis: z.literal("steady_state_rate"),
  targetBasis: z.literal("planned_new_cluster_drills"),
  externalOccupancyMode: z.literal("conservative_reserved_E"),
  continuousCoreAcceptance: z.boolean(),
}).strict();

const BudgetVectorSchema = z.object({
  graphNodeExpansions: BudgetLimitSchema,
  beamStatesExpanded: BudgetLimitSchema,
  routeQueries: BudgetLimitSchema,
  candidateChecks: BudgetLimitSchema,
  preflightCalls: BudgetLimitSchema,
  candidateCount: BudgetLimitSchema,
  memoryBytes: BudgetLimitSchema,
  wallTimeMs: BudgetLimitSchema,
}).strict();

const MaterialBudgetSchema = z.object({
  materialId: nonEmptyText,
  limit: BudgetLimitSchema,
}).strict();

const PlanningTargetSchema = z.object({
  oreResourceId: nonEmptyText.refine((resourceId) => resourceId.startsWith("item:"), {
    message: "首期矿物目标必须使用 item: 资源 ID",
  }),
  seedTile: CoordinateSchema,
  coreFacilityId: nonEmptyText,
  targetRate: z.object({ value: finitePositive, unit: z.literal("item/s") }).strict(),
}).strict();

const duplicateIdsIssue = (values: readonly string[], context: z.RefinementCtx, path: (string | number)[]): void => {
  if (new Set(values).size !== values.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path, message: "ID 列表必须唯一" });
  }
};

const PlanningRequestBaseSchema = z.object({
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  requestId: nonEmptyText,
  snapshotRef: SnapshotRefSchema,
  target: PlanningTargetSchema,
  operatingCondition: OperatingConditionSchema,
  flowModel: FlowModelSchema,
  strategies: z.array(LayoutStrategySchema).min(1),
  allowedDrillBlockIds: z.array(nonEmptyText).min(1),
  allowedTransportBlockIds: z.array(nonEmptyText).min(1),
  materialBudgets: z.array(MaterialBudgetSchema),
  maxAdditionalFootprintTiles: TileBudgetLimitSchema,
  requireTarget: z.boolean(),
  rankingProfile: z.object({
    profileId: z.literal("meet_target_balanced_v2"),
    profileVersion: nonEmptyText,
  }).strict(),
  budget: BudgetVectorSchema,
}).strict().superRefine((request, context) => {
  duplicateIdsIssue(request.strategies, context, ["strategies"]);
  duplicateIdsIssue(request.allowedDrillBlockIds, context, ["allowedDrillBlockIds"]);
  duplicateIdsIssue(request.allowedTransportBlockIds, context, ["allowedTransportBlockIds"]);
  const materials = request.materialBudgets.map((material) => material.materialId);
  duplicateIdsIssue(materials, context, ["materialBudgets"]);
});

type PlanningRequestShape = z.infer<typeof PlanningRequestBaseSchema>;
export const PlanningRequestSchema: z.ZodType<PlanningRequestShape, z.ZodTypeDef, unknown> = requireJsonData(PlanningRequestBaseSchema);

export const PhysicalCapacityKeySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("belt_tile"),
    position: CoordinateSchema,
  }).strict(),
  z.object({
    kind: z.literal("bridge_pair"),
    source: CoordinateSchema,
    destination: CoordinateSchema,
  }).strict(),
  z.object({
    kind: z.literal("crossing_axis"),
    position: CoordinateSchema,
    axis: z.enum(["horizontal", "vertical"]),
  }).strict(),
  z.object({
    kind: z.literal("core_receive"),
    coreFacilityId: nonEmptyText,
    receivePortId: nonEmptyText,
  }).strict(),
]);

const FlowTopologySupportSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("supported") }).strict(),
  z.object({
    status: z.literal("unknown"),
    reasonCode: z.enum(["CAPACITY_UNKNOWN", "EXTERNAL_CAPACITY_UNKNOWN", "NO_CAPACITY_PROFILE"]),
  }).strict(),
  z.object({
    status: z.literal("unsupported"),
    reasonCode: z.literal("UNSUPPORTED_FLOW_TOPOLOGY"),
  }).strict(),
]);

export const FlowTopologyRefSchema = z.object({
  topologyId: nonEmptyText,
  topologyDigest: nonEmptyText,
  sourceOutlets: z.array(z.object({
    drillFacilityId: nonEmptyText,
    outletPortId: nonEmptyText,
    outletEdgeId: nonEmptyText,
  }).strict()),
  destination: z.object({
    coreFacilityId: nonEmptyText,
    coreReceivePortId: nonEmptyText,
  }).strict(),
  segmentIds: z.array(nonEmptyText),
  support: FlowTopologySupportSchema,
}).strict().superRefine((topology, context) => {
  duplicateIdsIssue(topology.sourceOutlets.map((source) => source.drillFacilityId), context, ["sourceOutlets"]);
  duplicateIdsIssue(topology.sourceOutlets.map((source) => source.outletPortId), context, ["sourceOutlets"]);
  duplicateIdsIssue(topology.segmentIds, context, ["segmentIds"]);
});

const CapacityResourceSchema = z.object({
  resourceId: nonEmptyText,
  key: PhysicalCapacityKeySchema,
  nominalCapacityRate: RateMeasurementSchema,
  externalReservedRate: RateMeasurementSchema,
  usableCapacityRate: RateMeasurementSchema,
  intentDemandRate: RateMeasurementSchema,
  preLocalCapacitySupplyRate: RateMeasurementSchema,
  assignedRate: RateMeasurementSchema,
  demandLoadRatio: UnrestrictedRatioMeasurementSchema,
  assignedLoadRatio: RatioMeasurementSchema,
  reusedExistingSegment: z.boolean(),
  externalCapacityReserved: z.boolean(),
  touchesProtectedExistingCapacity: z.boolean(),
  evidenceRefs: z.array(nonEmptyText),
}).strict();

const BottleneckSchema = z.object({
  type: z.enum([
    "mining",
    "transport_capacity",
    "transport_connectivity",
    "core_receiving",
    "spatial",
    "material",
    "power",
  ]),
  reasonCode: PlanningReasonCodeSchema,
  affectedFacilityIds: z.array(nonEmptyText),
  position: CoordinateSchema.nullable(),
  evidenceRefs: z.array(nonEmptyText),
  affectedRate: RateMeasurementSchema,
}).strict();

const CounterfactualScopeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("capacity_resource"),
    capacityResourceId: nonEmptyText,
    key: PhysicalCapacityKeySchema,
  }).strict(),
  z.object({ kind: z.literal("theoretical_all_capacity") }).strict(),
]);

const CounterfactualResultSchema = z.object({
  scope: CounterfactualScopeSchema,
  coreInputAfterRelax: RateMeasurementSchema,
  deltaCoreInputRate: RateMeasurementSchema,
  touchesProtectedExistingCapacity: z.boolean(),
  affectedFacilityIds: z.array(nonEmptyText),
}).strict();

const MaterialAmountSchema = z.object({
  materialId: nonEmptyText,
  amount: finiteNonNegative,
  unit: z.literal("item"),
}).strict();

const CostVectorSchema = z.object({
  newConstruction: z.array(MaterialAmountSchema),
  replacementConstruction: z.array(MaterialAmountSchema),
  demolition: z.array(MaterialAmountSchema),
  refund: z.array(MaterialAmountSchema),
  reusedFacilityCount: nonNegativeInteger,
}).strict().superRefine((costs, context) => {
  for (const field of ["newConstruction", "replacementConstruction", "demolition", "refund"] as const) {
    duplicateIdsIssue(costs[field].map((entry) => entry.materialId), context, [field]);
  }
});

const DrillCountsSchema = z.object({
  total: nonNegativeInteger,
  connected: nonNegativeInteger,
  effective: nonNegativeInteger,
  effectiveRatio: RatioMeasurementSchema,
}).strict();

const SpatialMetricsSchema = z.object({
  oreTiles: TileMeasurementSchema,
  coveredOreTiles: TileMeasurementSchema,
  drillFootprintTiles: TileMeasurementSchema,
  facilityFootprintTiles: TileMeasurementSchema,
  newFacilityFootprintTiles: TileMeasurementSchema,
  additionalFootprintTiles: TileMeasurementSchema,
  boundingAreaTiles: TileMeasurementSchema,
  coverageRatio: RatioMeasurementSchema,
  utilizationRatio: RatioMeasurementSchema,
}).strict();

const TransportMetricsSchema = z.object({
  capacityResources: z.array(CapacityResourceSchema),
  averageLoadRatio: RatioMeasurementSchema,
  peakLoadRatio: RatioMeasurementSchema,
  overloadedFacilityCount: nonNegativeInteger,
}).strict().superRefine((transport, context) => {
  duplicateIdsIssue(transport.capacityResources.map((resource) => resource.resourceId), context, ["capacityResources"]);
});

const ObservedRateWindowSchema = z.object({
  windowTicks: positiveInteger,
  rate: RateMeasurementSchema,
  basis: z.literal("observed"),
}).strict();

const InventoryNetChangeWindowSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("known"),
    windowTicks: positiveInteger,
    materialId: nonEmptyText,
    amount: z.number().finite(),
    unit: z.literal("item"),
    basis: z.literal("inventory_net_change"),
    reasonCodes: z.array(PlanningReasonCodeSchema).length(0),
  }).strict(),
  z.object({
    state: z.literal("unknown"),
    windowTicks: positiveInteger,
    materialId: nonEmptyText,
    amount: z.null(),
    unit: z.literal("item"),
    basis: z.literal("inventory_net_change"),
    reasonCodes: ReasonListSchema.min(1),
  }).strict(),
]);

const ObservationSchema = z.object({
  measuredCoreInput: ObservedRateWindowSchema.nullable(),
  inventoryNetChange: InventoryNetChangeWindowSchema.nullable(),
}).strict();

const EvaluationCostSchema = z.object({
  elapsedMs: finiteNonNegative,
  evaluatorNodeVisits: nonNegativeInteger,
  counterfactualEvaluations: nonNegativeInteger,
}).strict();

const PlannerStatsSchema = z.object({
  graphNodeExpansions: nonNegativeInteger,
  beamStatesExpanded: nonNegativeInteger,
  routeQueries: nonNegativeInteger,
  candidateChecks: nonNegativeInteger,
  preflightCalls: nonNegativeInteger,
  candidatesProduced: nonNegativeInteger,
  truncatedBy: z.array(z.enum(["BUDGET_EXHAUSTED", "WALL_TIME"])),
}).strict();

const FeasibilitySchema = z.object({
  status: PhysicalFeasibilitySchema,
  reasonCodes: ReasonListSchema,
  affectedFacilityIds: z.array(nonEmptyText),
}).strict();

const TargetMetricsSchema = z.object({
  status: TargetStatusSchema,
  targetRate: RateMeasurementSchema,
  achievedCoreInputRate: RateMeasurementSchema,
  targetAchievementRatio: UnrestrictedRatioMeasurementSchema,
  gapRate: RateMeasurementSchema,
}).strict();

const CounterfactualsSchema = z.object({
  spec: z.literal("transport_capacity_relax_v1"),
  relaxScope: z.literal("include_reused_existing_segments"),
  maxRecoverableCoreInputRate: RateMeasurementSchema,
  results: z.array(CounterfactualResultSchema),
}).strict();

const EvaluationResultBaseSchema = z.object({
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  evaluationId: nonEmptyText,
  evaluationVersion: z.literal(PLANNING_CONTRACT_VERSION),
  evaluatorVersion: nonEmptyText,
  candidateId: nonEmptyText,
  algorithmId: LayoutStrategySchema,
  flowModel: FlowModelSchema,
  gameVersion: nonEmptyText,
  contentDataDigest: nonEmptyText,
  snapshotRef: SnapshotRefSchema,
  operatingCondition: OperatingConditionSchema,
  flowTopology: FlowTopologyRefSchema,
  feasibility: FeasibilitySchema,
  target: TargetMetricsSchema,
  production: z.object({
    Qout: RateMeasurementSchema,
    Qconn: RateMeasurementSchema,
    Qin: RateMeasurementSchema,
    productionLossRate: RateMeasurementSchema,
    realizationRatio: RatioMeasurementSchema,
    drillCounts: DrillCountsSchema,
  }).strict(),
  transport: TransportMetricsSchema,
  bottlenecks: z.array(BottleneckSchema),
  counterfactuals: CounterfactualsSchema,
  costs: CostVectorSchema,
  space: SpatialMetricsSchema,
  unknownReasons: z.array(PlanningReasonSchema),
  observations: ObservationSchema,
  evaluationCost: EvaluationCostSchema,
  plannerStats: PlannerStatsSchema,
}).strict();

type EvaluationResultShape = z.infer<typeof EvaluationResultBaseSchema>;
export const EvaluationResultSchema: z.ZodType<EvaluationResultShape, z.ZodTypeDef, unknown> = requireJsonData(EvaluationResultBaseSchema.superRefine((evaluation, context) => {
  if (evaluation.snapshotRef.gameVersion !== evaluation.gameVersion) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["gameVersion"],
      message: "结果与快照必须引用同一 gameVersion",
    });
  }
  if (evaluation.snapshotRef.contentDataDigest !== evaluation.contentDataDigest) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["contentDataDigest"],
      message: "结果与快照必须引用同一 contentDataDigest",
    });
  }
  if (evaluation.flowTopology.support.status === "unsupported"
    && !evaluation.unknownReasons.some((reason) => reason.code === "UNSUPPORTED_FLOW_TOPOLOGY")) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["unknownReasons"],
      message: "不支持的 flowTopology 必须保留 UNSUPPORTED_FLOW_TOPOLOGY 原因",
    });
  }
}));

const RankingBudgetReferenceSchema = z.object({
  targetRate: z.object({ value: finitePositive, unit: z.literal("item/s") }).strict(),
  materialBudgets: z.array(MaterialBudgetSchema),
  maxAdditionalFootprintTiles: TileBudgetLimitSchema,
}).strict();

const RankingResultBaseSchema = z.object({
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  rankingId: nonEmptyText,
  evaluationId: nonEmptyText,
  profileId: z.literal("meet_target_balanced_v2"),
  profileVersion: nonEmptyText,
  targetBudgetReference: RankingBudgetReferenceSchema,
  status: RankingStatusSchema,
  score: finiteNonNegative.nullable(),
  components: z.object({
    materialCostComponent: unitRatio.nullable(),
    areaComponent: unitRatio.nullable(),
  }).strict(),
  reasonCodes: ReasonListSchema,
}).strict();

type RankingResultShape = z.infer<typeof RankingResultBaseSchema>;
export const RankingResultSchema: z.ZodType<RankingResultShape, z.ZodTypeDef, unknown> = requireJsonData(RankingResultBaseSchema.superRefine((ranking, context) => {
  if (ranking.status === "scored") {
    if (ranking.score === null || ranking.components.materialCostComponent === null || ranking.components.areaComponent === null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["score"],
        message: "scored 排序必须提供有限 score 和两个组件",
      });
    }
    if (ranking.reasonCodes.length > 0) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["reasonCodes"], message: "scored 排序不能带未评分原因" });
    }
  } else if (ranking.score !== null) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["score"], message: "unscored/excluded 的 score 必须为 null" });
  }
  if (ranking.status !== "scored" && ranking.reasonCodes.length === 0) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["reasonCodes"], message: "未评分或排除状态必须带原因码" });
  }
}));

const BenchmarkTaskSchema = z.object({
  taskId: nonEmptyText,
  snapshotRef: SnapshotRefSchema,
  terminalStatus: PlanningStatusSchema,
  physicalFeasibility: PhysicalFeasibilitySchema,
  targetStatus: TargetStatusSchema,
  rankingStatus: RankingStatusSchema,
  bestEvaluationId: nonEmptyText.nullable(),
  bestRankingId: nonEmptyText.nullable(),
  elapsedMs: finiteNonNegative,
}).strict();

const BenchmarkSummarySchema = z.object({
  totalTaskCount: positiveInteger,
  validTaskCount: nonNegativeInteger,
  invalidTaskCount: nonNegativeInteger,
  unknownTaskCount: nonNegativeInteger,
  physicalMetCount: nonNegativeInteger,
  physicalMetRate: RatioMeasurementSchema,
  unscoredValidCount: nonNegativeInteger,
  allTaskElapsedMs: finiteNonNegative,
  successfulTaskElapsedMs: finiteNonNegative,
}).strict();

const BenchmarkRunBaseSchema = z.object({
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  benchmarkRunId: nonEmptyText,
  suiteId: nonEmptyText,
  suiteVersion: nonEmptyText,
  lockedTaskSetDigest: nonEmptyText,
  algorithmId: LayoutStrategySchema,
  operatingCondition: OperatingConditionSchema,
  flowModel: FlowModelSchema,
  rankingProfileId: z.literal("meet_target_balanced_v2"),
  rankingProfileVersion: nonEmptyText,
  budget: BudgetVectorSchema,
  runStatus: z.enum(["COMPLETED", "PARTIAL", "BUDGET_EXHAUSTED", "TIMEOUT"]),
  tasks: z.array(BenchmarkTaskSchema).min(1),
  summary: BenchmarkSummarySchema,
}).strict();

type BenchmarkRunShape = z.infer<typeof BenchmarkRunBaseSchema>;
export const BenchmarkRunSchema: z.ZodType<BenchmarkRunShape, z.ZodTypeDef, unknown> = requireJsonData(BenchmarkRunBaseSchema.superRefine((benchmark, context) => {
  const uniqueTaskIds = new Set(benchmark.tasks.map((task) => task.taskId));
  if (uniqueTaskIds.size !== benchmark.tasks.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["tasks"], message: "taskId 必须唯一" });
  }
  const validTaskCount = benchmark.tasks.filter((task) => task.physicalFeasibility === "valid").length;
  const invalidTaskCount = benchmark.tasks.filter((task) => task.physicalFeasibility === "invalid").length;
  const unknownTaskCount = benchmark.tasks.filter((task) => task.physicalFeasibility === "unknown").length;
  const physicalMetCount = benchmark.tasks.filter((task) => (
    task.physicalFeasibility === "valid" && task.targetStatus === "met"
  )).length;
  const unscoredValidCount = benchmark.tasks.filter((task) => (
    task.physicalFeasibility === "valid"
    && task.targetStatus === "met"
    && task.rankingStatus === "unscored"
  )).length;
  const expectedPhysicalMetRate = physicalMetCount / benchmark.tasks.length;
  const summary = benchmark.summary;
  const mismatches: Array<[keyof typeof summary, number]> = [
    ["totalTaskCount", benchmark.tasks.length],
    ["validTaskCount", validTaskCount],
    ["invalidTaskCount", invalidTaskCount],
    ["unknownTaskCount", unknownTaskCount],
    ["physicalMetCount", physicalMetCount],
    ["unscoredValidCount", unscoredValidCount],
  ];
  for (const [field, expected] of mismatches) {
    if (summary[field] !== expected) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["summary", field],
        message: `汇总字段必须等于 tasks 推导值 ${expected}`,
      });
    }
  }
  if (summary.physicalMetRate.state !== "known"
    || Math.abs((summary.physicalMetRate.value ?? -1) - expectedPhysicalMetRate) > 1e-12) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["summary", "physicalMetRate"],
      message: "物理达标率只能以 valid && met 的任务数除以全任务数",
    });
  }
  if (Math.abs(summary.allTaskElapsedMs - benchmark.tasks.reduce((total, task) => total + task.elapsedMs, 0)) > 1e-9) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["summary", "allTaskElapsedMs"],
      message: "全任务耗时必须等于任务耗时之和",
    });
  }
  const successfulElapsedMs = benchmark.tasks
    .filter((task) => task.physicalFeasibility === "valid" && task.targetStatus === "met")
    .reduce((total, task) => total + task.elapsedMs, 0);
  if (Math.abs(summary.successfulTaskElapsedMs - successfulElapsedMs) > 1e-9) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["summary", "successfulTaskElapsedMs"],
      message: "成功任务耗时只能合计 valid && met 的任务",
    });
  }
}));

/** 执行终态、物理可行性、目标和择优状态是互相独立的轴。 */
const PlanRunStatusBaseSchema = z.object({
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  runId: nonEmptyText,
  requestId: nonEmptyText,
  snapshotRef: SnapshotRefSchema,
  status: PlanningStatusSchema,
  physicalFeasibility: PhysicalFeasibilitySchema,
  targetStatus: TargetStatusSchema,
  rankingStatus: RankingStatusSchema,
  reasonCodes: ReasonListSchema,
}).strict();

type PlanRunStatusShape = z.infer<typeof PlanRunStatusBaseSchema>;
export const PlanRunStatusSchema: z.ZodType<PlanRunStatusShape, z.ZodTypeDef, unknown> = requireJsonData(PlanRunStatusBaseSchema);

function firstNonJsonPath(value: unknown, path = "$", active = new WeakSet<object>()): string | null {
  if (value === null || typeof value === "string" || typeof value === "boolean") return null;
  if (typeof value === "number") return Number.isFinite(value) ? null : path;
  if (typeof value !== "object") return path;
  if (active.has(value)) return path;
  active.add(value);

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const childPath = firstNonJsonPath(value[index], `${path}[${index}]`, active);
      if (childPath !== null) return childPath;
    }
    active.delete(value);
    return null;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return path;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") return path;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || "get" in descriptor || "set" in descriptor) return `${path}.${key}`;
    const childPath = firstNonJsonPath((value as Record<string, unknown>)[key], `${path}.${key}`, active);
    if (childPath !== null) return childPath;
  }
  active.delete(value);
  return null;
}

function requireJsonData<T extends z.ZodTypeAny>(schema: T): z.ZodEffects<T, z.output<T>, unknown> {
  return z.preprocess((value, context) => {
    const invalidPath = firstNonJsonPath(value);
    if (invalidPath !== null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `合同只接受可 JSON 序列化的纯数据；无效值位置：${invalidPath}`,
      });
    }
    return value;
  }, schema);
}

/** 根对象解析后再次检查嵌套值，拒绝 class/Date/Map/live session 等非 JSON 对象。 */
export type PlanningRequest = z.infer<typeof PlanningRequestSchema>;
export type SnapshotRef = z.infer<typeof SnapshotRefSchema>;
export type EvaluationResult = z.infer<typeof EvaluationResultSchema>;
export type RankingResult = z.infer<typeof RankingResultSchema>;
export type BenchmarkRun = z.infer<typeof BenchmarkRunSchema>;
export type PlanRunStatus = z.infer<typeof PlanRunStatusSchema>;

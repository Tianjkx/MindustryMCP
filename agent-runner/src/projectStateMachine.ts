import type { GoalSummary, RecalibrationReason } from "./memoryStore.js";

/** 工程状态机可序列化快照结构版本号。 */
export const PROJECT_STATE_MACHINE_SCHEMA_VERSION = 1 as const;

/** 工程生命周期状态。 */
export type ProjectState =
  | "PLANNED"
  | "PRECHECKED"
  | "BUILDING"
  | "VERIFYING"
  | "ACCEPTED"
  | "FAILED"
  | "ROLLED_BACK"
  | "SUSPENDED";

/** 允许被挂起并在恢复时回到的非终态活动状态。 */
export type SuspendableProjectState = "PLANNED" | "PRECHECKED" | "BUILDING" | "VERIFYING";

/** 终态集合成员，一旦进入不可被静默覆盖。 */
export type TerminalProjectState = "ACCEPTED" | "FAILED" | "ROLLED_BACK";

/** 7 类受客观验收约束的工程类别。 */
export type ProjectCategory =
  | "mining"
  | "logistics"
  | "crafting"
  | "power"
  | "defense"
  | "research"
  | "checkpoint";

/** 客观验收结论状态。 */
export type VerificationStatus = "accepted" | "failed" | "unknown";

/** 明确枚举的验收与状态机原因码，禁止依赖自然语言匹配。 */
export type VerificationReasonCode =
  | "WORLD_SESSION_MISMATCH"
  | "MISSING_REQUIRED_EVIDENCE"
  | "LOGISTICS_SCAN_INCOMPLETE"
  | "PENDING_PLANS_REMAINING"
  | "MINING_BUILDING_NOT_PLACED"
  | "DRILL_NO_OUTPUT"
  | "MINING_OUTPUT_UNCONFIRMED"
  | "BELT_COUNT_MISMATCH"
  | "BELT_DISCONNECTED"
  | "BELT_DEAD_END"
  | "BELT_HEAD_ON"
  | "BRIDGE_LINK_INVALID"
  | "ITEM_MIXED_FLOW"
  | "FACTORY_NOT_BUILT"
  | "REQUIRED_INPUT_EMPTY"
  | "OUTPUT_BLOCKED"
  | "LOW_POWER"
  | "CRAFTER_NOT_RUNNING"
  | "CRAFTER_OUTPUT_RATE_INVALID"
  | "POWER_GRAPH_NOT_FOUND"
  | "POWER_NET_NEGATIVE"
  | "POWER_SATISFACTION_LOW"
  | "TARGET_BUILDING_UNCONNECTED_POWER"
  | "POWER_GRAPH_SUSPECTED_SPLIT"
  | "TURRET_NOT_BUILT"
  | "WALL_NOT_BUILT"
  | "TURRET_NO_AMMO"
  | "DEFENSE_POWER_NOT_READY"
  | "DEFENSE_COOLING_NOT_READY"
  | "DEFENSE_IN_DROP_ZONE"
  | "TECH_NOT_UNLOCKED"
  | "CHECKPOINT_SLOT_MISSING"
  | "CHECKPOINT_STILL_QUEUED"
  | "CHECKPOINT_OPERATION_NOT_COMPLETED"
  | "CHECKPOINT_NOT_VERIFIED"
  | "CHECKPOINT_WAVE_MISMATCH"
  | "CHECKPOINT_FAKE_COMPLETION";

/** 状态机控制操作失败原因码。 */
export type TransitionErrorCode =
  | "TERMINAL_STATE_IMMUTABLE"
  | "INVALID_TRANSITION"
  | "ALREADY_SUSPENDED"
  | "NOT_SUSPENDED"
  | "WORLD_SESSION_CHANGED"
  | "CATEGORY_MISMATCH"
  | "VERIFICATION_FAILED"
  | "INSUFFICIENT_EVIDENCE";

/** 诊断条目最小兼容形状（对齐 Bridge DiagnosticEnvelope）。 */
export interface DiagnosticEntry {
  code: string;
  severity?: string;
  category?: string;
  x?: number | null;
  y?: number | null;
  block?: string | null;
  message?: string;
}

/** 目标建筑坐标最小描述。 */
export interface TileCoordinate {
  x: number;
  y: number;
  block?: string;
}

/** 独立电网条目最小描述（对齐 Bridge PowerNetworkInspector）。 */
export interface PowerNetworkEntry {
  graphId: number;
  powerNetPerSec?: number;
  powerProducedPerSec?: number;
  powerNeededPerSec?: number;
  satisfaction?: number;
}

/** 疑似电网分裂记录最小描述（对齐 Bridge PowerNetworkInspector）。 */
export interface PowerSplitEntry {
  endpointA?: { x?: number; y?: number; graphId?: number; block?: string };
  endpointB?: { x?: number; y?: number; graphId?: number; block?: string };
}

/** 科技树节点最小描述（对齐 Bridge TechHandlers）。 */
export interface TechNodeEntry {
  name: string;
  unlocked: boolean;
}

/** 全部验收证据共用的可选会话与 tick 上下文。 */
export interface BaseVerificationEvidence {
  worldSessionId?: string;
  expectedWorldSessionId?: string;
  tick?: number;
  scanComplete?: boolean;
}

/** 1. 采矿工程验收证据。 */
export interface MiningVerificationEvidence extends BaseVerificationEvidence {
  expectedBuildingCount?: number;
  placedBuildingCount?: number;
  targetBuildings?: Array<TileCoordinate & { placed?: boolean }>;
  pendingPlanCount?: number;
  pendingPlans?: TileCoordinate[];
  diagnostics?: DiagnosticEntry[];
  outputPathConnected?: boolean;
  measuredOutputRatePerSec?: number;
  efficiencyEstimatedRatePerSec?: number;
}

/** 2. 运输物流工程验收证据。 */
export interface LogisticsVerificationEvidence extends BaseVerificationEvidence {
  expectedBeltCount?: number;
  beltCount?: number;
  observedBeltCount?: number;
  connected?: boolean;
  pendingPlanCount?: number;
  diagnostics?: DiagnosticEntry[];
}

/** 3. 加工制造工程验收证据。 */
export interface CraftingVerificationEvidence extends BaseVerificationEvidence {
  factoryBuilt?: boolean;
  expectedFactoryCount?: number;
  builtFactoryCount?: number;
  pendingPlanCount?: number;
  pendingPlans?: TileCoordinate[];
  diagnostics?: DiagnosticEntry[];
  running?: boolean;
  effectiveOutputRatePerSec?: number;
  measuredOutputRatePerSec?: number;
  powerSatisfaction?: number;
  minPowerSatisfaction?: number;
  /** 仅标记库存净变化可用；绝不可替代真实产率或运行状态用于验收通过。 */
  inventoryNetDeltaAvailable?: boolean;
}

/** 4. 电力网络工程验收证据。 */
export interface PowerVerificationEvidence extends BaseVerificationEvidence {
  targetGraphId?: number;
  powerNetworks?: PowerNetworkEntry[];
  unconnectedPowerBuildings?: TileCoordinate[];
  suspectedSplits?: PowerSplitEntry[];
  targetBuildings?: TileCoordinate[];
  minSatisfaction?: number;
}

/** 5. 炮塔防线工程验收证据。 */
export interface DefenseVerificationEvidence extends BaseVerificationEvidence {
  turretsBuilt?: boolean;
  expectedTurretCount?: number;
  builtTurretCount?: number;
  wallsBuilt?: boolean;
  expectedWallCount?: number;
  builtWallCount?: number;
  ammoReady?: boolean;
  turretAmmoCounts?: number[];
  needsPower?: boolean;
  powerReady?: boolean;
  needsCooling?: boolean;
  coolingReady?: boolean;
  pendingPlanCount?: number;
  dropZoneViolationCount?: number;
  diagnostics?: DiagnosticEntry[];
}

/** 6. 科技研究工程验收证据。 */
export interface ResearchVerificationEvidence extends BaseVerificationEvidence {
  targetTech?: string;
  unlockedList?: string[];
  nodes?: TechNodeEntry[];
}

/** 7. 存档留档工程验收证据。 */
export interface CheckpointVerificationEvidence extends BaseVerificationEvidence {
  slot?: string;
  savedFileExists?: boolean;
  operationStatus?: "ACCEPTED" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "UNKNOWN";
  verified?: boolean;
  savedWorldSessionId?: string;
  savedWave?: number;
  expectedWave?: number;
  isFakeCompletion?: boolean;
}

/** 按工程类别索引的验收证据映射。 */
export interface EvidenceByCategory {
  mining: MiningVerificationEvidence;
  logistics: LogisticsVerificationEvidence;
  crafting: CraftingVerificationEvidence;
  power: PowerVerificationEvidence;
  defense: DefenseVerificationEvidence;
  research: ResearchVerificationEvidence;
  checkpoint: CheckpointVerificationEvidence;
}

/** 统一客观验收结果。 */
export interface VerificationResult {
  category: ProjectCategory;
  status: VerificationStatus;
  accepted: boolean;
  reasonCodes: VerificationReasonCode[];
  missingEvidence: string[];
  details: string[];
  checkedWorldSessionId: string | null;
  checkedTick: number | null;
  needsRecalibration: boolean;
  recalibrationReasons: RecalibrationReason[];
}

/** 单次状态跃迁审计记录。 */
export interface StateTransitionRecord {
  from: ProjectState;
  to: ProjectState;
  reason: string;
  at: string;
  tick: number | null;
  worldSessionId: string | null;
}

/** 状态机创建参数。 */
export interface ProjectStateMachineOptions {
  projectId: string;
  category: ProjectCategory;
  goal: GoalSummary;
  worldSessionId?: string | null;
  stateSummaryHash?: string | null;
  tick?: number | null;
  timestamp?: string;
}

/** 跃迁附加选项。 */
export interface TransitionOptions {
  reason?: string;
  tick?: number;
  timestamp?: string;
  worldSessionId?: string;
  stateSummaryHash?: string;
}

/** 恢复挂起工程的上下文。 */
export interface ResumeOptions extends TransitionOptions {
  worldSessionId?: string;
}

/** 状态机操作结果。 */
export interface StateTransitionOutcome {
  ok: boolean;
  state: ProjectState;
  previousState: ProjectState;
  errorCode: TransitionErrorCode | null;
  message: string | null;
  needsRecalibration: boolean;
  recalibrationReasons: RecalibrationReason[];
  verification: VerificationResult | null;
}

/** 跨会话实况校准检查结果。 */
export interface SessionRecalibrationCheck {
  needsRecalibration: boolean;
  recalibrationReasons: RecalibrationReason[];
}

/** 可序列化工程状态机快照。 */
export interface ProjectStateSnapshot {
  schemaVersion: typeof PROJECT_STATE_MACHINE_SCHEMA_VERSION;
  projectId: string;
  category: ProjectCategory;
  goal: GoalSummary;
  state: ProjectState;
  worldSessionId: string | null;
  stateSummaryHash: string | null;
  suspendedFrom: SuspendableProjectState | null;
  suspendReason: string | null;
  suspendedAt: string | null;
  suspendedWorldSessionId: string | null;
  lastVerification: VerificationResult | null;
  lastTick: number | null;
  history: StateTransitionRecord[];
}

/** 快照解析结果联合体。 */
export type ParseProjectSnapshotResult =
  | { ok: true; snapshot: ProjectStateSnapshot }
  | { ok: false; reason: string };

const VALID_STATES: ReadonlySet<string> = new Set<ProjectState>([
  "PLANNED",
  "PRECHECKED",
  "BUILDING",
  "VERIFYING",
  "ACCEPTED",
  "FAILED",
  "ROLLED_BACK",
  "SUSPENDED",
]);

const SUSPENDABLE_STATES: ReadonlySet<string> = new Set<SuspendableProjectState>([
  "PLANNED",
  "PRECHECKED",
  "BUILDING",
  "VERIFYING",
]);

const TERMINAL_STATES: ReadonlySet<ProjectState> = new Set<TerminalProjectState>([
  "ACCEPTED",
  "FAILED",
  "ROLLED_BACK",
]);

const VALID_CATEGORIES: ReadonlySet<string> = new Set<ProjectCategory>([
  "mining",
  "logistics",
  "crafting",
  "power",
  "defense",
  "research",
  "checkpoint",
]);

const VALID_VERIFICATION_STATUSES: ReadonlySet<string> = new Set<VerificationStatus>([
  "accepted",
  "failed",
  "unknown",
]);

const VALID_RECALIBRATION_REASONS: ReadonlySet<string> = new Set<RecalibrationReason>([
  "world_session_changed",
  "state_summary_changed",
]);

const VALID_VERIFICATION_REASON_CODES: ReadonlySet<string> = new Set<VerificationReasonCode>([
  "WORLD_SESSION_MISMATCH",
  "MISSING_REQUIRED_EVIDENCE",
  "LOGISTICS_SCAN_INCOMPLETE",
  "PENDING_PLANS_REMAINING",
  "MINING_BUILDING_NOT_PLACED",
  "DRILL_NO_OUTPUT",
  "MINING_OUTPUT_UNCONFIRMED",
  "BELT_COUNT_MISMATCH",
  "BELT_DISCONNECTED",
  "BELT_DEAD_END",
  "BELT_HEAD_ON",
  "BRIDGE_LINK_INVALID",
  "ITEM_MIXED_FLOW",
  "FACTORY_NOT_BUILT",
  "REQUIRED_INPUT_EMPTY",
  "OUTPUT_BLOCKED",
  "LOW_POWER",
  "CRAFTER_NOT_RUNNING",
  "CRAFTER_OUTPUT_RATE_INVALID",
  "POWER_GRAPH_NOT_FOUND",
  "POWER_NET_NEGATIVE",
  "POWER_SATISFACTION_LOW",
  "TARGET_BUILDING_UNCONNECTED_POWER",
  "POWER_GRAPH_SUSPECTED_SPLIT",
  "TURRET_NOT_BUILT",
  "WALL_NOT_BUILT",
  "TURRET_NO_AMMO",
  "DEFENSE_POWER_NOT_READY",
  "DEFENSE_COOLING_NOT_READY",
  "DEFENSE_IN_DROP_ZONE",
  "TECH_NOT_UNLOCKED",
  "CHECKPOINT_SLOT_MISSING",
  "CHECKPOINT_STILL_QUEUED",
  "CHECKPOINT_OPERATION_NOT_COMPLETED",
  "CHECKPOINT_NOT_VERIFIED",
  "CHECKPOINT_WAVE_MISMATCH",
  "CHECKPOINT_FAKE_COMPLETION",
]);

/** 非挂起状态的合法跃迁表；终态集合严禁向外跃迁。 */
const ALLOWED_TRANSITIONS: Readonly<Record<ProjectState, ReadonlyArray<ProjectState>>> = {
  PLANNED: ["PRECHECKED", "SUSPENDED", "FAILED", "ROLLED_BACK"],
  PRECHECKED: ["BUILDING", "SUSPENDED", "FAILED", "ROLLED_BACK"],
  BUILDING: ["VERIFYING", "SUSPENDED", "FAILED", "ROLLED_BACK"],
  VERIFYING: ["ACCEPTED", "FAILED", "BUILDING", "SUSPENDED", "ROLLED_BACK"],
  SUSPENDED: ["PLANNED", "PRECHECKED", "BUILDING", "VERIFYING", "FAILED", "ROLLED_BACK"],
  ACCEPTED: [],
  FAILED: [],
  ROLLED_BACK: [],
};

const DEFAULT_MIN_POWER_SATISFACTION = 0.9;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

function isGoalSummary(value: unknown): value is GoalSummary {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.description) &&
    isNonEmptyString(value.status)
  );
}

function cloneGoal(goal: GoalSummary): GoalSummary {
  return { id: goal.id, description: goal.description, status: goal.status };
}

function cloneVerificationResult(result: VerificationResult): VerificationResult {
  return {
    category: result.category,
    status: result.status,
    accepted: result.accepted,
    reasonCodes: [...result.reasonCodes],
    missingEvidence: [...result.missingEvidence],
    details: [...result.details],
    checkedWorldSessionId: result.checkedWorldSessionId,
    checkedTick: result.checkedTick,
    needsRecalibration: result.needsRecalibration,
    recalibrationReasons: [...result.recalibrationReasons],
  };
}

function cloneTransitionRecord(record: StateTransitionRecord): StateTransitionRecord {
  return {
    from: record.from,
    to: record.to,
    reason: record.reason,
    at: record.at,
    tick: record.tick,
    worldSessionId: record.worldSessionId,
  };
}

function addUnique<T>(list: T[], value: T): void {
  if (!list.includes(value)) list.push(value);
}

function resolveTimestamp(timestamp?: string, tick?: number | null): string {
  if (isNonEmptyString(timestamp)) return timestamp;
  if (tick !== undefined && tick !== null) return `tick:${tick}`;
  return "unspecified";
}

function coordKey(coord: TileCoordinate): string {
  return `${coord.x},${coord.y}`;
}

function collectSessionCheck(
  evidence: BaseVerificationEvidence,
  reasonCodes: VerificationReasonCode[],
  details: string[],
  recalibrationReasons: RecalibrationReason[],
): void {
  if (
    isNonEmptyString(evidence.expectedWorldSessionId) &&
    isNonEmptyString(evidence.worldSessionId) &&
    evidence.expectedWorldSessionId !== evidence.worldSessionId
  ) {
    addUnique(reasonCodes, "WORLD_SESSION_MISMATCH");
    addUnique(recalibrationReasons, "world_session_changed");
    details.push(
      `世界会话不一致：期望 ${evidence.expectedWorldSessionId}，实际 ${evidence.worldSessionId}`,
    );
  }
}

function finalizeVerification(
  category: ProjectCategory,
  evidence: BaseVerificationEvidence,
  reasonCodes: VerificationReasonCode[],
  missingEvidence: string[],
  details: string[],
  recalibrationReasons: RecalibrationReason[],
): VerificationResult {
  // 只要存在明确硬失败原因码，优先判 failed；无硬失败但缺少必需证据时判 unknown；严禁默认通过。
  let status: VerificationStatus;
  if (reasonCodes.length > 0) {
    status = "failed";
  } else if (missingEvidence.length > 0) {
    status = "unknown";
    addUnique(reasonCodes, "MISSING_REQUIRED_EVIDENCE");
  } else {
    status = "accepted";
  }

  return {
    category,
    status,
    accepted: status === "accepted",
    reasonCodes,
    missingEvidence,
    details,
    checkedWorldSessionId: isNonEmptyString(evidence.worldSessionId)
      ? evidence.worldSessionId
      : null,
    checkedTick: isNonNegativeInteger(evidence.tick) ? evidence.tick : null,
    needsRecalibration: recalibrationReasons.length > 0,
    recalibrationReasons,
  };
}

function matchesTargetCoords(
  diag: { x?: unknown; y?: unknown },
  targetCoords: ReadonlySet<string> | null,
): boolean {
  if (targetCoords === null) return true;
  if (!isFiniteNumber(diag.x) || !isFiniteNumber(diag.y)) return true;
  return targetCoords.has(`${diag.x},${diag.y}`);
}

function isTileCoordinate(value: unknown): value is TileCoordinate {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);
}

/** 1. 采矿工程客观验收器（纯函数）。 */
export function verifyMining(evidence: MiningVerificationEvidence): VerificationResult {
  const reasonCodes: VerificationReasonCode[] = [];
  const missingEvidence: string[] = [];
  const details: string[] = [];
  const recalibrationReasons: RecalibrationReason[] = [];

  if (!isRecord(evidence)) {
    return finalizeVerification(
      "mining",
      {},
      reasonCodes,
      ["evidence"],
      ["采矿验收证据必须为对象"],
      recalibrationReasons,
    );
  }

  collectSessionCheck(evidence, reasonCodes, details, recalibrationReasons);

  if (evidence.scanComplete === false) {
    addUnique(reasonCodes, "LOGISTICS_SCAN_INCOMPLETE");
    details.push("物流扫描未完成，不能判定采矿验收通过");
  }

  // 检查目标建筑落格情况
  const targetCoords =
    Array.isArray(evidence.targetBuildings) && evidence.targetBuildings.length > 0
      ? new Set(evidence.targetBuildings.map(coordKey))
      : null;

  if (Array.isArray(evidence.targetBuildings)) {
    if (evidence.targetBuildings.length === 0) {
      addUnique(reasonCodes, "MINING_BUILDING_NOT_PLACED");
      details.push("targetBuildings 为空，未指定任何已落格采矿建筑");
    } else if (evidence.targetBuildings.some((item) => item.placed !== true)) {
      addUnique(reasonCodes, "MINING_BUILDING_NOT_PLACED");
      details.push("存在未确认落格的采矿目标建筑");
    }
  } else if (isNonNegativeInteger(evidence.placedBuildingCount)) {
    const required = isNonNegativeInteger(evidence.expectedBuildingCount)
      ? evidence.expectedBuildingCount
      : 1;
    if (required <= 0 || evidence.placedBuildingCount < required) {
      addUnique(reasonCodes, "MINING_BUILDING_NOT_PLACED");
      details.push(
        `已落格采矿建筑不足：实际 ${evidence.placedBuildingCount}，要求 ${required}`,
      );
    }
  } else {
    addUnique(missingEvidence, "placedBuildingCount|targetBuildings");
  }

  // 检查是否仍有未落地 build plan
  if (Array.isArray(evidence.pendingPlans)) {
    if (evidence.pendingPlans.length > 0) {
      addUnique(reasonCodes, "PENDING_PLANS_REMAINING");
      details.push(`仍有 ${evidence.pendingPlans.length} 个挂起建造计划未落地`);
    }
  } else if (isNonNegativeInteger(evidence.pendingPlanCount)) {
    if (evidence.pendingPlanCount > 0) {
      addUnique(reasonCodes, "PENDING_PLANS_REMAINING");
      details.push(`仍有 ${evidence.pendingPlanCount} 个挂起建造计划未落地`);
    }
  } else {
    addUnique(missingEvidence, "pendingPlanCount|pendingPlans");
  }

  // 检查 DRILL_NO_OUTPUT
  if (!Array.isArray(evidence.diagnostics)) {
    addUnique(missingEvidence, "diagnostics");
  } else {
    for (const diag of evidence.diagnostics) {
      if (isRecord(diag) && diag.code === "DRILL_NO_OUTPUT" && matchesTargetCoords(diag, targetCoords)) {
        addUnique(reasonCodes, "DRILL_NO_OUTPUT");
        details.push(`检测到钻头无输出诊断（DRILL_NO_OUTPUT）`);
      }
    }
  }

  // 检查实测产率、效率估算产率或输出连接路径是否可确认
  const hasMeasured = isFiniteNumber(evidence.measuredOutputRatePerSec);
  const hasEstimated = isFiniteNumber(evidence.efficiencyEstimatedRatePerSec);
  const hasPathFlag = typeof evidence.outputPathConnected === "boolean";

  if (!hasMeasured && !hasEstimated && !hasPathFlag) {
    addUnique(missingEvidence, "measuredOutputRatePerSec|efficiencyEstimatedRatePerSec|outputPathConnected");
  } else {
    const negativeRate =
      (hasMeasured && (evidence.measuredOutputRatePerSec as number) < 0) ||
      (hasEstimated && (evidence.efficiencyEstimatedRatePerSec as number) < 0);
    const confirmed =
      !negativeRate &&
      ((hasMeasured && (evidence.measuredOutputRatePerSec as number) > 0) ||
        (hasEstimated && (evidence.efficiencyEstimatedRatePerSec as number) > 0) ||
        evidence.outputPathConnected === true);
    if (!confirmed) {
      addUnique(reasonCodes, "MINING_OUTPUT_UNCONFIRMED");
      details.push("采矿实测/估算产率无效且输出连接路径未确认");
    }
  }

  return finalizeVerification(
    "mining",
    evidence,
    reasonCodes,
    missingEvidence,
    details,
    recalibrationReasons,
  );
}

/** 2. 运输物流工程客观验收器（纯函数）。 */
export function verifyLogistics(evidence: LogisticsVerificationEvidence): VerificationResult {
  const reasonCodes: VerificationReasonCode[] = [];
  const missingEvidence: string[] = [];
  const details: string[] = [];
  const recalibrationReasons: RecalibrationReason[] = [];

  if (!isRecord(evidence)) {
    return finalizeVerification(
      "logistics",
      {},
      reasonCodes,
      ["evidence"],
      ["物流验收证据必须为对象"],
      recalibrationReasons,
    );
  }

  collectSessionCheck(evidence, reasonCodes, details, recalibrationReasons);

  if (evidence.scanComplete === false) {
    addUnique(reasonCodes, "LOGISTICS_SCAN_INCOMPLETE");
    details.push("物流扫描未完成，不能判定运输物流验收通过");
  }

  if (isNonNegativeInteger(evidence.pendingPlanCount) && evidence.pendingPlanCount > 0) {
    addUnique(reasonCodes, "PENDING_PLANS_REMAINING");
    details.push(`仍有 ${evidence.pendingPlanCount} 个物流建造计划未落地`);
  }

  // 传送带计数吻合检查
  const hasBeltCount = isNonNegativeInteger(evidence.beltCount);
  const hasObservedBeltCount = isNonNegativeInteger(evidence.observedBeltCount);
  if (hasBeltCount && hasObservedBeltCount && evidence.beltCount !== evidence.observedBeltCount) {
    addUnique(reasonCodes, "BELT_COUNT_MISMATCH");
    details.push(
      `传送带计数字段冲突：beltCount=${evidence.beltCount}，observedBeltCount=${evidence.observedBeltCount}`,
    );
  }
  const actualBeltCount = hasObservedBeltCount
    ? (evidence.observedBeltCount as number)
    : hasBeltCount
      ? (evidence.beltCount as number)
      : null;

  if (actualBeltCount === null) {
    addUnique(missingEvidence, "beltCount|observedBeltCount");
  } else if (isNonNegativeInteger(evidence.expectedBeltCount)) {
    if (actualBeltCount !== evidence.expectedBeltCount) {
      addUnique(reasonCodes, "BELT_COUNT_MISMATCH");
      details.push(
        `传送带数量不吻合：实测 ${actualBeltCount}，期望 ${evidence.expectedBeltCount}`,
      );
    }
  } else if (actualBeltCount <= 0) {
    addUnique(reasonCodes, "BELT_COUNT_MISMATCH");
    details.push("传送带实测数量必须大于 0");
  }

  // 传送带连通性检查
  if (typeof evidence.connected !== "boolean") {
    addUnique(missingEvidence, "connected");
  } else if (!evidence.connected) {
    addUnique(reasonCodes, "BELT_DISCONNECTED");
    details.push("传送带链路未连通");
  }

  // 四类硬性物流诊断检查
  const forbiddenCodes: ReadonlyArray<
    Extract<
      VerificationReasonCode,
      "BELT_DEAD_END" | "BELT_HEAD_ON" | "BRIDGE_LINK_INVALID" | "ITEM_MIXED_FLOW"
    >
  > = ["BELT_DEAD_END", "BELT_HEAD_ON", "BRIDGE_LINK_INVALID", "ITEM_MIXED_FLOW"];

  if (!Array.isArray(evidence.diagnostics)) {
    addUnique(missingEvidence, "diagnostics");
  } else {
    for (const diag of evidence.diagnostics) {
      if (!isRecord(diag) || typeof diag.code !== "string") continue;
      if (forbiddenCodes.includes(diag.code as (typeof forbiddenCodes)[number])) {
        addUnique(reasonCodes, diag.code as VerificationReasonCode);
        details.push(`检测到物流异常诊断：${diag.code}`);
      }
    }
  }

  return finalizeVerification(
    "logistics",
    evidence,
    reasonCodes,
    missingEvidence,
    details,
    recalibrationReasons,
  );
}

/** 3. 加工制造工程客观验收器（纯函数）。 */
export function verifyCrafting(evidence: CraftingVerificationEvidence): VerificationResult {
  const reasonCodes: VerificationReasonCode[] = [];
  const missingEvidence: string[] = [];
  const details: string[] = [];
  const recalibrationReasons: RecalibrationReason[] = [];

  if (!isRecord(evidence)) {
    return finalizeVerification(
      "crafting",
      {},
      reasonCodes,
      ["evidence"],
      ["加工制造验收证据必须为对象"],
      recalibrationReasons,
    );
  }

  collectSessionCheck(evidence, reasonCodes, details, recalibrationReasons);

  if (evidence.scanComplete === false) {
    addUnique(reasonCodes, "LOGISTICS_SCAN_INCOMPLETE");
    details.push("物流扫描未完成，不能判定加工制造验收通过");
  }

  // 工厂建成检查
  if (typeof evidence.factoryBuilt === "boolean") {
    if (!evidence.factoryBuilt) {
      addUnique(reasonCodes, "FACTORY_NOT_BUILT");
      details.push("目标加工工厂尚未建成");
    }
  } else if (isNonNegativeInteger(evidence.builtFactoryCount)) {
    const expected = isNonNegativeInteger(evidence.expectedFactoryCount)
      ? evidence.expectedFactoryCount
      : 1;
    if (expected <= 0 || evidence.builtFactoryCount < expected) {
      addUnique(reasonCodes, "FACTORY_NOT_BUILT");
      details.push(`已建成工厂数量不足：实际 ${evidence.builtFactoryCount}，要求 ${expected}`);
    }
  } else {
    addUnique(missingEvidence, "factoryBuilt|builtFactoryCount");
  }

  // pendingPlans 检查
  if (Array.isArray(evidence.pendingPlans)) {
    if (evidence.pendingPlans.length > 0) {
      addUnique(reasonCodes, "PENDING_PLANS_REMAINING");
      details.push(`仍有 ${evidence.pendingPlans.length} 个工厂建造计划未落地`);
    }
  } else if (isNonNegativeInteger(evidence.pendingPlanCount)) {
    if (evidence.pendingPlanCount > 0) {
      addUnique(reasonCodes, "PENDING_PLANS_REMAINING");
      details.push(`仍有 ${evidence.pendingPlanCount} 个工厂建造计划未落地`);
    }
  } else {
    addUnique(missingEvidence, "pendingPlanCount|pendingPlans");
  }

  // 三类工厂关键诊断检查
  const forbiddenCodes: ReadonlyArray<
    Extract<VerificationReasonCode, "REQUIRED_INPUT_EMPTY" | "OUTPUT_BLOCKED" | "LOW_POWER">
  > = ["REQUIRED_INPUT_EMPTY", "OUTPUT_BLOCKED", "LOW_POWER"];

  if (!Array.isArray(evidence.diagnostics)) {
    addUnique(missingEvidence, "diagnostics");
  } else {
    for (const diag of evidence.diagnostics) {
      if (!isRecord(diag) || typeof diag.code !== "string") continue;
      if (forbiddenCodes.includes(diag.code as (typeof forbiddenCodes)[number])) {
        addUnique(reasonCodes, diag.code as VerificationReasonCode);
        details.push(`检测到工厂运行异常诊断：${diag.code}`);
      }
    }
  }

  // 若提供供电满足率则核对阈值
  const minSat = isFiniteNumber(evidence.minPowerSatisfaction)
    ? evidence.minPowerSatisfaction
    : DEFAULT_MIN_POWER_SATISFACTION;
  if (isFiniteNumber(evidence.powerSatisfaction) && evidence.powerSatisfaction < minSat) {
    addUnique(reasonCodes, "LOW_POWER");
    details.push(`工厂供电满足率不足：${evidence.powerSatisfaction} < ${minSat}`);
  }

  // 运行状态或有效产率核实（严禁用 inventoryNetDelta 替代生产量）
  const hasMeasured = isFiniteNumber(evidence.measuredOutputRatePerSec);
  const hasEffective = isFiniteNumber(evidence.effectiveOutputRatePerSec);
  const hasRunning = typeof evidence.running === "boolean";

  if (!hasMeasured && !hasEffective && !hasRunning) {
    addUnique(
      missingEvidence,
      "running|effectiveOutputRatePerSec|measuredOutputRatePerSec",
    );
    if (evidence.inventoryNetDeltaAvailable === true) {
      details.push("仅存在 inventoryNetDelta，不得替代真实产率或运行状态用于验收");
    }
  } else {
    if (hasMeasured && (evidence.measuredOutputRatePerSec as number) <= 0) {
      addUnique(reasonCodes, "CRAFTER_OUTPUT_RATE_INVALID");
      details.push(`实测工厂产率未大于 0：${evidence.measuredOutputRatePerSec}`);
    } else if (!hasMeasured && hasEffective && (evidence.effectiveOutputRatePerSec as number) <= 0) {
      addUnique(reasonCodes, "CRAFTER_OUTPUT_RATE_INVALID");
      details.push(`有效估算产率未大于 0：${evidence.effectiveOutputRatePerSec}`);
    }
    if (hasRunning && evidence.running === false) {
      addUnique(reasonCodes, "CRAFTER_NOT_RUNNING");
      details.push("工厂当前未处于运行状态");
    }
  }

  return finalizeVerification(
    "crafting",
    evidence,
    reasonCodes,
    missingEvidence,
    details,
    recalibrationReasons,
  );
}

/** 4. 电力网络工程客观验收器（按独立 PowerGraph 核对）。 */
export function verifyPower(evidence: PowerVerificationEvidence): VerificationResult {
  const reasonCodes: VerificationReasonCode[] = [];
  const missingEvidence: string[] = [];
  const details: string[] = [];
  const recalibrationReasons: RecalibrationReason[] = [];

  if (!isRecord(evidence)) {
    return finalizeVerification(
      "power",
      {},
      reasonCodes,
      ["evidence"],
      ["电力验收证据必须为对象"],
      recalibrationReasons,
    );
  }

  collectSessionCheck(evidence, reasonCodes, details, recalibrationReasons);

  if (!Array.isArray(evidence.powerNetworks)) {
    addUnique(missingEvidence, "powerNetworks");
  }
  if (!Array.isArray(evidence.unconnectedPowerBuildings)) {
    addUnique(missingEvidence, "unconnectedPowerBuildings");
  }
  if (!Array.isArray(evidence.suspectedSplits)) {
    addUnique(missingEvidence, "suspectedSplits");
  }

  const minSatisfaction = isFiniteNumber(evidence.minSatisfaction)
    ? evidence.minSatisfaction
    : DEFAULT_MIN_POWER_SATISFACTION;

  let targetGraphId: number | null = isFiniteNumber(evidence.targetGraphId)
    ? evidence.targetGraphId
    : null;

  if (Array.isArray(evidence.powerNetworks)) {
    if (targetGraphId === null) {
      if (evidence.powerNetworks.length === 1 && isFiniteNumber(evidence.powerNetworks[0]?.graphId)) {
        targetGraphId = evidence.powerNetworks[0].graphId;
      } else {
        addUnique(missingEvidence, "targetGraphId");
      }
    }

    if (targetGraphId !== null) {
      const graph = evidence.powerNetworks.find(
        (item) => isRecord(item) && item.graphId === targetGraphId,
      );
      if (!graph) {
        addUnique(reasonCodes, "POWER_GRAPH_NOT_FOUND");
        details.push(`未找到目标独立电网 graphId=${targetGraphId}`);
      } else {
        if (!isFiniteNumber(graph.powerNetPerSec)) {
          addUnique(missingEvidence, "powerNetworks[].powerNetPerSec");
        } else if (graph.powerNetPerSec < 0) {
          addUnique(reasonCodes, "POWER_NET_NEGATIVE");
          details.push(`电网 graphId=${targetGraphId} 净功率为负：${graph.powerNetPerSec}`);
        }

        if (!isFiniteNumber(graph.satisfaction)) {
          addUnique(missingEvidence, "powerNetworks[].satisfaction");
        } else if (graph.satisfaction < minSatisfaction) {
          addUnique(reasonCodes, "POWER_SATISFACTION_LOW");
          details.push(
            `电网 graphId=${targetGraphId} 满足率不达标：${graph.satisfaction} < ${minSatisfaction}`,
          );
        }
      }
    }
  }

  // 检查目标建筑是否在 unconnectedPowerBuildings 中
  if (Array.isArray(evidence.unconnectedPowerBuildings)) {
    if (Array.isArray(evidence.targetBuildings) && evidence.targetBuildings.length > 0) {
      const unconnectedSet = new Set(
        evidence.unconnectedPowerBuildings.filter(isTileCoordinate).map(coordKey),
      );
      for (const target of evidence.targetBuildings) {
        if (isTileCoordinate(target) && unconnectedSet.has(coordKey(target))) {
          addUnique(reasonCodes, "TARGET_BUILDING_UNCONNECTED_POWER");
          details.push(`目标电力建筑 (${target.x},${target.y}) 处于未连网列表`);
        }
      }
    } else if (evidence.unconnectedPowerBuildings.length > 0) {
      addUnique(reasonCodes, "TARGET_BUILDING_UNCONNECTED_POWER");
      details.push(`存在 ${evidence.unconnectedPowerBuildings.length} 座未连网电力建筑`);
    }
  }

  // 检查是否存在与目标电网或目标建筑相关的 suspectedSplits
  if (Array.isArray(evidence.suspectedSplits)) {
    const validTargets = Array.isArray(evidence.targetBuildings)
      ? evidence.targetBuildings.filter(isTileCoordinate)
      : [];
    const targetCoordSet =
      validTargets.length > 0 ? new Set(validTargets.map(coordKey)) : null;
    for (const split of evidence.suspectedSplits) {
      if (!isRecord(split)) continue;
      const a = isRecord(split.endpointA) ? split.endpointA : null;
      const b = isRecord(split.endpointB) ? split.endpointB : null;
      const graphMatched =
        targetGraphId !== null &&
        ((a !== null && a.graphId === targetGraphId) || (b !== null && b.graphId === targetGraphId));
      const coordMatched =
        targetCoordSet !== null &&
        ((a !== null &&
          isFiniteNumber(a.x) &&
          isFiniteNumber(a.y) &&
          targetCoordSet.has(`${a.x},${a.y}`)) ||
          (b !== null &&
            isFiniteNumber(b.x) &&
            isFiniteNumber(b.y) &&
            targetCoordSet.has(`${b.x},${b.y}`)));
      const unscopedSplit = targetGraphId === null && targetCoordSet === null;
      if (graphMatched || coordMatched || unscopedSplit) {
        addUnique(reasonCodes, "POWER_GRAPH_SUSPECTED_SPLIT");
        details.push("检测到与目标电网相关的疑似拓扑分裂（suspectedSplits）");
      }
    }
  }

  return finalizeVerification(
    "power",
    evidence,
    reasonCodes,
    missingEvidence,
    details,
    recalibrationReasons,
  );
}

/** 5. 炮塔防线工程客观验收器（纯函数）。 */
export function verifyDefense(evidence: DefenseVerificationEvidence): VerificationResult {
  const reasonCodes: VerificationReasonCode[] = [];
  const missingEvidence: string[] = [];
  const details: string[] = [];
  const recalibrationReasons: RecalibrationReason[] = [];

  if (!isRecord(evidence)) {
    return finalizeVerification(
      "defense",
      {},
      reasonCodes,
      ["evidence"],
      ["防线验收证据必须为对象"],
      recalibrationReasons,
    );
  }

  collectSessionCheck(evidence, reasonCodes, details, recalibrationReasons);

  if (isNonNegativeInteger(evidence.pendingPlanCount) && evidence.pendingPlanCount > 0) {
    addUnique(reasonCodes, "PENDING_PLANS_REMAINING");
    details.push(`仍有 ${evidence.pendingPlanCount} 个防线建造计划未落地`);
  }

  // 炮台建成检查
  if (typeof evidence.turretsBuilt === "boolean") {
    if (!evidence.turretsBuilt) {
      addUnique(reasonCodes, "TURRET_NOT_BUILT");
      details.push("防线炮台尚未建成");
    }
  } else if (isNonNegativeInteger(evidence.builtTurretCount)) {
    const expected = isNonNegativeInteger(evidence.expectedTurretCount)
      ? evidence.expectedTurretCount
      : 1;
    if (expected <= 0 || evidence.builtTurretCount < expected) {
      addUnique(reasonCodes, "TURRET_NOT_BUILT");
      details.push(`已建成炮台不足：实际 ${evidence.builtTurretCount}，要求 ${expected}`);
    }
  } else {
    addUnique(missingEvidence, "turretsBuilt|builtTurretCount");
  }

  // 墙体建成检查（仅在未显式声明 expectedWallCount=0 时要求墙体证据）
  if (evidence.expectedWallCount === 0) {
    // 明确无墙体需求时不强制墙体证据
  } else if (typeof evidence.wallsBuilt === "boolean") {
    if (!evidence.wallsBuilt) {
      addUnique(reasonCodes, "WALL_NOT_BUILT");
      details.push("防线墙体尚未建成");
    }
  } else if (isNonNegativeInteger(evidence.builtWallCount)) {
    const expected = isNonNegativeInteger(evidence.expectedWallCount)
      ? evidence.expectedWallCount
      : 1;
    if (evidence.builtWallCount < expected) {
      addUnique(reasonCodes, "WALL_NOT_BUILT");
      details.push(`已建成墙体不足：实际 ${evidence.builtWallCount}，要求 ${expected}`);
    }
  } else {
    addUnique(missingEvidence, "wallsBuilt|builtWallCount");
  }

  // 弹药检查
  if (typeof evidence.ammoReady === "boolean") {
    if (!evidence.ammoReady) {
      addUnique(reasonCodes, "TURRET_NO_AMMO");
      details.push("炮台弹药未就绪");
    }
  } else if (Array.isArray(evidence.turretAmmoCounts)) {
    if (evidence.turretAmmoCounts.length === 0 || evidence.turretAmmoCounts.some((count) => !isFiniteNumber(count) || count <= 0)) {
      addUnique(reasonCodes, "TURRET_NO_AMMO");
      details.push("存在弹药为 0 的炮台");
    }
  } else {
    addUnique(missingEvidence, "ammoReady|turretAmmoCounts");
  }

  // 电网就绪检查
  if (evidence.needsPower !== false) {
    if (typeof evidence.powerReady !== "boolean") {
      addUnique(missingEvidence, "powerReady");
    } else if (!evidence.powerReady) {
      addUnique(reasonCodes, "DEFENSE_POWER_NOT_READY");
      details.push("防线电网未就绪");
    }
  }

  // 冷却就绪检查
  if (evidence.needsCooling !== false) {
    if (typeof evidence.coolingReady !== "boolean") {
      addUnique(missingEvidence, "coolingReady");
    } else if (!evidence.coolingReady) {
      addUnique(reasonCodes, "DEFENSE_COOLING_NOT_READY");
      details.push("防线冷却未就绪");
    }
  }

  // 刷怪红圈误建告警检查
  if (isNonNegativeInteger(evidence.dropZoneViolationCount) && evidence.dropZoneViolationCount > 0) {
    addUnique(reasonCodes, "DEFENSE_IN_DROP_ZONE");
    details.push(`检测到 ${evidence.dropZoneViolationCount} 处防线建筑位于刷怪红圈内`);
  }

  // 诊断数组检查无 TURRET_NO_AMMO
  if (!Array.isArray(evidence.diagnostics)) {
    addUnique(missingEvidence, "diagnostics");
  } else {
    for (const diag of evidence.diagnostics) {
      if (!isRecord(diag) || typeof diag.code !== "string") continue;
      if (diag.code === "TURRET_NO_AMMO") {
        addUnique(reasonCodes, "TURRET_NO_AMMO");
        details.push("检测到炮台缺弹诊断（TURRET_NO_AMMO）");
      } else if (diag.category === "drop-zone") {
        addUnique(reasonCodes, "DEFENSE_IN_DROP_ZONE");
        details.push("检测到刷怪红圈内违规建造诊断");
      }
    }
  }

  return finalizeVerification(
    "defense",
    evidence,
    reasonCodes,
    missingEvidence,
    details,
    recalibrationReasons,
  );
}

/** 6. 科技研究工程客观验收器（纯函数）。 */
export function verifyResearch(evidence: ResearchVerificationEvidence): VerificationResult {
  const reasonCodes: VerificationReasonCode[] = [];
  const missingEvidence: string[] = [];
  const details: string[] = [];
  const recalibrationReasons: RecalibrationReason[] = [];

  if (!isRecord(evidence)) {
    return finalizeVerification(
      "research",
      {},
      reasonCodes,
      ["evidence"],
      ["科技验收证据必须为对象"],
      recalibrationReasons,
    );
  }

  collectSessionCheck(evidence, reasonCodes, details, recalibrationReasons);

  if (!isNonEmptyString(evidence.targetTech)) {
    addUnique(missingEvidence, "targetTech");
  }

  const hasUnlockedList = Array.isArray(evidence.unlockedList);
  const hasNodes = Array.isArray(evidence.nodes);
  if (!hasUnlockedList && !hasNodes) {
    addUnique(missingEvidence, "unlockedList|nodes");
  } else if (isNonEmptyString(evidence.targetTech)) {
    const unlockedSet = new Set<string>();
    if (hasUnlockedList) {
      for (const name of evidence.unlockedList as string[]) {
        if (isNonEmptyString(name)) unlockedSet.add(name);
      }
    }
    if (hasNodes) {
      for (const node of evidence.nodes as TechNodeEntry[]) {
        if (isRecord(node) && isNonEmptyString(node.name) && node.unlocked === true) {
          unlockedSet.add(node.name);
        }
      }
    }

    if (!unlockedSet.has(evidence.targetTech)) {
      addUnique(reasonCodes, "TECH_NOT_UNLOCKED");
      details.push(`目标科技 ${evidence.targetTech} 未出现在已解锁列表中`);
    }
  }

  return finalizeVerification(
    "research",
    evidence,
    reasonCodes,
    missingEvidence,
    details,
    recalibrationReasons,
  );
}

/** 7. 存档留档工程客观验收器（严禁把 QUEUED 或假通关误判为成功）。 */
export function verifyCheckpoint(evidence: CheckpointVerificationEvidence): VerificationResult {
  const reasonCodes: VerificationReasonCode[] = [];
  const missingEvidence: string[] = [];
  const details: string[] = [];
  const recalibrationReasons: RecalibrationReason[] = [];

  if (!isRecord(evidence)) {
    return finalizeVerification(
      "checkpoint",
      {},
      reasonCodes,
      ["evidence"],
      ["存档验收证据必须为对象"],
      recalibrationReasons,
    );
  }

  if (evidence.isFakeCompletion === true) {
    addUnique(reasonCodes, "CHECKPOINT_FAKE_COMPLETION");
    details.push("检测到伪造通关/假完成标记，拒绝存档验收");
  }

  if (!isNonEmptyString(evidence.slot)) {
    addUnique(missingEvidence, "slot");
  } else if (evidence.savedFileExists === false) {
    addUnique(reasonCodes, "CHECKPOINT_SLOT_MISSING");
    details.push(`存档槽位 ${evidence.slot} 不存在或未落盘`);
  }

  if (!isNonEmptyString(evidence.operationStatus)) {
    addUnique(missingEvidence, "operationStatus");
  } else if (evidence.operationStatus === "QUEUED") {
    addUnique(reasonCodes, "CHECKPOINT_STILL_QUEUED");
    details.push("存档操作仍处于 QUEUED，严禁误报为已完成");
  } else if (evidence.operationStatus !== "COMPLETED") {
    addUnique(reasonCodes, "CHECKPOINT_OPERATION_NOT_COMPLETED");
    details.push(`存档操作状态非 COMPLETED：实际为 ${evidence.operationStatus}`);
  }

  if (evidence.verified === false) {
    addUnique(reasonCodes, "CHECKPOINT_NOT_VERIFIED");
    details.push("存档操作 verified 为 false");
  }

  // worldSessionId 严格核对
  if (!isNonEmptyString(evidence.expectedWorldSessionId)) {
    addUnique(missingEvidence, "expectedWorldSessionId");
  }
  if (!isNonEmptyString(evidence.savedWorldSessionId)) {
    addUnique(missingEvidence, "savedWorldSessionId");
  }
  if (
    isNonEmptyString(evidence.expectedWorldSessionId) &&
    isNonEmptyString(evidence.savedWorldSessionId) &&
    evidence.expectedWorldSessionId !== evidence.savedWorldSessionId
  ) {
    addUnique(reasonCodes, "WORLD_SESSION_MISMATCH");
    addUnique(recalibrationReasons, "world_session_changed");
    details.push(
      `存档世界会话不匹配：期望 ${evidence.expectedWorldSessionId}，存档为 ${evidence.savedWorldSessionId}`,
    );
  }

  // 波次核对
  if (!isNonNegativeInteger(evidence.expectedWave)) {
    addUnique(missingEvidence, "expectedWave");
  }
  if (!isNonNegativeInteger(evidence.savedWave)) {
    addUnique(missingEvidence, "savedWave");
  }
  if (
    isNonNegativeInteger(evidence.expectedWave) &&
    isNonNegativeInteger(evidence.savedWave) &&
    evidence.expectedWave !== evidence.savedWave
  ) {
    addUnique(reasonCodes, "CHECKPOINT_WAVE_MISMATCH");
    details.push(`存档波次不匹配：期望 ${evidence.expectedWave}，存档为 ${evidence.savedWave}`);
  }

  return finalizeVerification(
    "checkpoint",
    {
      ...evidence,
      worldSessionId:
        typeof evidence.savedWorldSessionId === "string"
          ? evidence.savedWorldSessionId
          : typeof evidence.worldSessionId === "string"
            ? evidence.worldSessionId
            : undefined,
    },
    reasonCodes,
    missingEvidence,
    details,
    recalibrationReasons,
  );
}

/** 按工程类别分派执行对应的客观验收纯函数。 */
export function verifyProjectEvidence<C extends ProjectCategory>(
  category: C,
  evidence: EvidenceByCategory[C],
): VerificationResult {
  const raw: unknown = evidence;
  switch (category) {
    case "mining":
      return verifyMining(raw as MiningVerificationEvidence);
    case "logistics":
      return verifyLogistics(raw as LogisticsVerificationEvidence);
    case "crafting":
      return verifyCrafting(raw as CraftingVerificationEvidence);
    case "power":
      return verifyPower(raw as PowerVerificationEvidence);
    case "defense":
      return verifyDefense(raw as DefenseVerificationEvidence);
    case "research":
      return verifyResearch(raw as ResearchVerificationEvidence);
    case "checkpoint":
      return verifyCheckpoint(raw as CheckpointVerificationEvidence);
    default: {
      throw new TypeError(`不支持的工程类别：${String(category)}`);
    }
  }
}

function isVerificationResult(value: unknown): value is VerificationResult {
  if (!isRecord(value)) return false;
  if (typeof value.category !== "string" || !VALID_CATEGORIES.has(value.category)) return false;
  if (typeof value.status !== "string" || !VALID_VERIFICATION_STATUSES.has(value.status)) {
    return false;
  }
  if (typeof value.accepted !== "boolean") return false;
  if (value.accepted !== (value.status === "accepted")) return false;
  if (
    !Array.isArray(value.reasonCodes) ||
    !value.reasonCodes.every(
      (code) => typeof code === "string" && VALID_VERIFICATION_REASON_CODES.has(code),
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(value.missingEvidence) ||
    !value.missingEvidence.every((field) => typeof field === "string")
  ) {
    return false;
  }
  if (!Array.isArray(value.details) || !value.details.every((item) => typeof item === "string")) {
    return false;
  }
  if (value.checkedWorldSessionId !== null && !isNonEmptyString(value.checkedWorldSessionId)) {
    return false;
  }
  if (value.checkedTick !== null && !isNonNegativeInteger(value.checkedTick)) return false;
  if (typeof value.needsRecalibration !== "boolean") return false;
  if (
    !Array.isArray(value.recalibrationReasons) ||
    !value.recalibrationReasons.every(
      (reason) => typeof reason === "string" && VALID_RECALIBRATION_REASONS.has(reason),
    )
  ) {
    return false;
  }
  if (value.needsRecalibration !== (value.recalibrationReasons.length > 0)) return false;
  return true;
}

function isStateTransitionRecord(value: unknown): value is StateTransitionRecord {
  if (!isRecord(value)) return false;
  if (typeof value.from !== "string" || !VALID_STATES.has(value.from)) return false;
  if (typeof value.to !== "string" || !VALID_STATES.has(value.to)) return false;
  if (typeof value.reason !== "string") return false;
  if (!isNonEmptyString(value.at)) return false;
  if (value.tick !== null && !isNonNegativeInteger(value.tick)) return false;
  if (value.worldSessionId !== null && !isNonEmptyString(value.worldSessionId)) return false;
  return true;
}

/** 校验并解析外部传入的工程状态机快照。 */
export function parseProjectStateSnapshot(raw: unknown): ParseProjectSnapshotResult {
  if (!isPlainObject(raw)) {
    return { ok: false, reason: "工程状态快照根节点必须为普通对象" };
  }
  if (raw.schemaVersion !== PROJECT_STATE_MACHINE_SCHEMA_VERSION) {
    return { ok: false, reason: `不支持的工程快照版本：${String(raw.schemaVersion)}` };
  }
  if (!isNonEmptyString(raw.projectId)) {
    return { ok: false, reason: "projectId 不能为空" };
  }
  if (typeof raw.category !== "string" || !VALID_CATEGORIES.has(raw.category)) {
    return { ok: false, reason: `不支持的工程类别：${String(raw.category)}` };
  }
  if (!isGoalSummary(raw.goal)) {
    return { ok: false, reason: "goal 字段格式无效" };
  }
  if (typeof raw.state !== "string" || !VALID_STATES.has(raw.state)) {
    return { ok: false, reason: `非法工程状态：${String(raw.state)}` };
  }
  if (raw.worldSessionId !== null && !isNonEmptyString(raw.worldSessionId)) {
    return { ok: false, reason: "worldSessionId 必须为 null 或非空字符串" };
  }
  if (raw.stateSummaryHash !== null && !isNonEmptyString(raw.stateSummaryHash)) {
    return { ok: false, reason: "stateSummaryHash 必须为 null 或非空字符串" };
  }

  if (raw.state === "SUSPENDED") {
    if (typeof raw.suspendedFrom !== "string" || !SUSPENDABLE_STATES.has(raw.suspendedFrom)) {
      return { ok: false, reason: "SUSPENDED 状态必须记录合法的 suspendedFrom" };
    }
    if (!isNonEmptyString(raw.suspendReason)) {
      return { ok: false, reason: "SUSPENDED 状态必须记录 suspendReason" };
    }
    if (!isNonEmptyString(raw.suspendedAt)) {
      return { ok: false, reason: "SUSPENDED 状态必须记录 suspendedAt" };
    }
  } else if (
    raw.suspendedFrom !== null ||
    raw.suspendReason !== null ||
    raw.suspendedAt !== null ||
    raw.suspendedWorldSessionId !== null
  ) {
    return { ok: false, reason: "非 SUSPENDED 状态的挂起元数据必须全部为 null" };
  }

  if (
    raw.suspendedWorldSessionId !== null &&
    !isNonEmptyString(raw.suspendedWorldSessionId)
  ) {
    return { ok: false, reason: "suspendedWorldSessionId 必须为 null 或非空字符串" };
  }
  if (raw.lastVerification !== null && !isVerificationResult(raw.lastVerification)) {
    return { ok: false, reason: "lastVerification 格式无效" };
  }
  if (raw.lastTick !== null && !isNonNegativeInteger(raw.lastTick)) {
    return { ok: false, reason: "lastTick 必须为 null 或非负整数" };
  }
  if (!Array.isArray(raw.history) || !raw.history.every(isStateTransitionRecord)) {
    return { ok: false, reason: "history 必须为合法的状态跃迁记录数组" };
  }

  return {
    ok: true,
    snapshot: {
      schemaVersion: PROJECT_STATE_MACHINE_SCHEMA_VERSION,
      projectId: raw.projectId,
      category: raw.category as ProjectCategory,
      goal: cloneGoal(raw.goal),
      state: raw.state as ProjectState,
      worldSessionId: raw.worldSessionId as string | null,
      stateSummaryHash: raw.stateSummaryHash as string | null,
      suspendedFrom: raw.suspendedFrom as SuspendableProjectState | null,
      suspendReason: raw.suspendReason as string | null,
      suspendedAt: raw.suspendedAt as string | null,
      suspendedWorldSessionId: raw.suspendedWorldSessionId as string | null,
      lastVerification:
        raw.lastVerification === null
          ? null
          : cloneVerificationResult(raw.lastVerification as VerificationResult),
      lastTick: raw.lastTick as number | null,
      history: (raw.history as StateTransitionRecord[]).map(cloneTransitionRecord),
    },
  };
}

/**
 * 纯确定性工程生命周期状态机。
 * 强制拒绝非法跃迁与终态静默覆盖，支持 EMERGENCY_MODE 挂起/恢复与客观验收门禁。
 */
export class ProjectStateMachine {
  private readonly projectId: string;
  private readonly category: ProjectCategory;
  private readonly goal: GoalSummary;
  private state: ProjectState;
  private worldSessionId: string | null;
  private stateSummaryHash: string | null;
  private suspendedFrom: SuspendableProjectState | null;
  private suspendReason: string | null;
  private suspendedAt: string | null;
  private suspendedWorldSessionId: string | null;
  private lastVerification: VerificationResult | null;
  private lastTick: number | null;
  private history: StateTransitionRecord[];

  constructor(options: ProjectStateMachineOptions) {
    if (!isRecord(options)) throw new TypeError("options 必须为对象");
    if (!isNonEmptyString(options.projectId)) throw new TypeError("projectId 不能为空");
    if (!VALID_CATEGORIES.has(options.category)) {
      throw new TypeError(`不支持的工程类别：${String(options.category)}`);
    }
    if (!isGoalSummary(options.goal)) throw new TypeError("goal 格式无效");
    if (options.worldSessionId !== undefined && options.worldSessionId !== null && !isNonEmptyString(options.worldSessionId)) {
      throw new TypeError("worldSessionId 必须为 null 或非空字符串");
    }
    if (options.stateSummaryHash !== undefined && options.stateSummaryHash !== null && !isNonEmptyString(options.stateSummaryHash)) {
      throw new TypeError("stateSummaryHash 必须为 null 或非空字符串");
    }
    if (options.tick !== undefined && options.tick !== null && !isNonNegativeInteger(options.tick)) {
      throw new RangeError("tick 必须为非负整数或 null");
    }

    this.projectId = options.projectId;
    this.category = options.category;
    this.goal = cloneGoal(options.goal);
    this.state = "PLANNED";
    this.worldSessionId = options.worldSessionId ?? null;
    this.stateSummaryHash = options.stateSummaryHash ?? null;
    this.suspendedFrom = null;
    this.suspendReason = null;
    this.suspendedAt = null;
    this.suspendedWorldSessionId = null;
    this.lastVerification = null;
    this.lastTick = options.tick ?? null;
    this.history = [];
  }

  /** 从可序列化快照恢复状态机实例；快照非法时抛出 Error。 */
  static fromSnapshot(raw: unknown): ProjectStateMachine {
    const parsed = parseProjectStateSnapshot(raw);
    if (!parsed.ok) {
      throw new Error(`无法恢复工程状态快照：${parsed.reason}`);
    }
    const snap = parsed.snapshot;
    const machine = new ProjectStateMachine({
      projectId: snap.projectId,
      category: snap.category,
      goal: snap.goal,
      worldSessionId: snap.worldSessionId,
      stateSummaryHash: snap.stateSummaryHash,
      tick: snap.lastTick,
    });
    machine.state = snap.state;
    machine.suspendedFrom = snap.suspendedFrom;
    machine.suspendReason = snap.suspendReason;
    machine.suspendedAt = snap.suspendedAt;
    machine.suspendedWorldSessionId = snap.suspendedWorldSessionId;
    machine.lastVerification =
      snap.lastVerification === null ? null : cloneVerificationResult(snap.lastVerification);
    machine.history = snap.history.map(cloneTransitionRecord);
    return machine;
  }

  /** 导出深拷贝的可序列化快照。 */
  toSnapshot(): ProjectStateSnapshot {
    return {
      schemaVersion: PROJECT_STATE_MACHINE_SCHEMA_VERSION,
      projectId: this.projectId,
      category: this.category,
      goal: cloneGoal(this.goal),
      state: this.state,
      worldSessionId: this.worldSessionId,
      stateSummaryHash: this.stateSummaryHash,
      suspendedFrom: this.suspendedFrom,
      suspendReason: this.suspendReason,
      suspendedAt: this.suspendedAt,
      suspendedWorldSessionId: this.suspendedWorldSessionId,
      lastVerification:
        this.lastVerification === null ? null : cloneVerificationResult(this.lastVerification),
      lastTick: this.lastTick,
      history: this.history.map(cloneTransitionRecord),
    };
  }

  getProjectId(): string {
    return this.projectId;
  }

  getCategory(): ProjectCategory {
    return this.category;
  }

  getState(): ProjectState {
    return this.state;
  }

  getWorldSessionId(): string | null {
    return this.worldSessionId;
  }

  isTerminal(): boolean {
    return TERMINAL_STATES.has(this.state);
  }

  /** 比对当前环境与快照记录，世界会话或状态摘要变化时显式要求重新校准。 */
  checkRecalibration(context: {
    worldSessionId?: string;
    stateSummaryHash?: string;
  }): SessionRecalibrationCheck {
    const recalibrationReasons: RecalibrationReason[] = [];
    if (
      isNonEmptyString(context.worldSessionId) &&
      this.worldSessionId !== null &&
      context.worldSessionId !== this.worldSessionId
    ) {
      addUnique(recalibrationReasons, "world_session_changed");
    }
    if (
      isNonEmptyString(context.stateSummaryHash) &&
      this.stateSummaryHash !== null &&
      context.stateSummaryHash !== this.stateSummaryHash
    ) {
      addUnique(recalibrationReasons, "state_summary_changed");
    }
    return {
      needsRecalibration: recalibrationReasons.length > 0,
      recalibrationReasons,
    };
  }

  /** 执行普通状态跃迁；直接进入 ACCEPTED 或 SUSPENDED 请分别使用 verifyAndAdvance / suspend。 */
  transition(target: ProjectState, options: TransitionOptions = {}): StateTransitionOutcome {
    const previousState = this.state;
    if (TERMINAL_STATES.has(this.state)) {
      return this.reject(previousState, "TERMINAL_STATE_IMMUTABLE", `终态 ${this.state} 不可被覆盖`);
    }

    if (target === "SUSPENDED") {
      return this.suspend(options.reason ?? "SUSPENDED", options);
    }

    if (target === "ACCEPTED") {
      return this.reject(
        previousState,
        "INVALID_TRANSITION",
        "禁止绕过客观验收直接跃迁到 ACCEPTED，请使用 verifyAndAdvance",
      );
    }

    if (this.state === "SUSPENDED") {
      // 挂起态仅允许经 resume() 回到原状态，或显式终止为 FAILED / ROLLED_BACK
      if (target !== "FAILED" && target !== "ROLLED_BACK") {
        return this.reject(
          previousState,
          "INVALID_TRANSITION",
          `SUSPENDED 态仅允许经 resume() 恢复或终止为 FAILED/ROLLED_BACK，拒绝跃迁到 ${target}`,
        );
      }
    }

    const allowed = ALLOWED_TRANSITIONS[this.state];
    if (!allowed.includes(target)) {
      return this.reject(
        previousState,
        "INVALID_TRANSITION",
        `不允许从 ${this.state} 跃迁到 ${target}`,
      );
    }

    const recalibration = this.checkRecalibration(options);
    if (recalibration.recalibrationReasons.includes("world_session_changed")) {
      return {
        ok: false,
        state: this.state,
        previousState,
        errorCode: "WORLD_SESSION_CHANGED",
        message: "worldSessionId 已变化，必须先重新校准后才能继续推进",
        needsRecalibration: true,
        recalibrationReasons: recalibration.recalibrationReasons,
        verification: this.lastVerification === null ? null : cloneVerificationResult(this.lastVerification),
      };
    }

    this.recordContextUpdates(options);
    this.clearSuspendMeta();
    this.state = target;
    this.history.push({
      from: previousState,
      to: target,
      reason: options.reason ?? `transition:${target}`,
      at: resolveTimestamp(options.timestamp, this.lastTick),
      tick: this.lastTick,
      worldSessionId: this.worldSessionId,
    });

    return {
      ok: true,
      state: this.state,
      previousState,
      errorCode: null,
      message: null,
      needsRecalibration: recalibration.needsRecalibration,
      recalibrationReasons: recalibration.recalibrationReasons,
      verification: this.lastVerification === null ? null : cloneVerificationResult(this.lastVerification),
    };
  }

  /** 因 EMERGENCY_MODE 等外部原因挂起当前非终态工程，记录恢复锚点。 */
  suspend(reason: string, options: TransitionOptions = {}): StateTransitionOutcome {
    const previousState = this.state;
    if (TERMINAL_STATES.has(this.state)) {
      return this.reject(previousState, "TERMINAL_STATE_IMMUTABLE", `终态 ${this.state} 不可挂起`);
    }
    if (this.state === "SUSPENDED") {
      return this.reject(previousState, "ALREADY_SUSPENDED", "工程已处于 SUSPENDED 状态");
    }
    if (!isNonEmptyString(reason)) {
      throw new TypeError("挂起原因 reason 不能为空");
    }

    this.recordContextUpdates(options);
    this.suspendedFrom = this.state as SuspendableProjectState;
    this.suspendReason = reason;
    this.suspendedAt = resolveTimestamp(options.timestamp, this.lastTick);
    this.suspendedWorldSessionId = this.worldSessionId;
    this.state = "SUSPENDED";
    this.history.push({
      from: previousState,
      to: "SUSPENDED",
      reason,
      at: this.suspendedAt,
      tick: this.lastTick,
      worldSessionId: this.worldSessionId,
    });

    return {
      ok: true,
      state: this.state,
      previousState,
      errorCode: null,
      message: null,
      needsRecalibration: false,
      recalibrationReasons: [],
      verification: this.lastVerification === null ? null : cloneVerificationResult(this.lastVerification),
    };
  }

  /** 从 SUSPENDED 恢复到挂起前状态；若世界会话失配则拒绝静默恢复并要求重新校准。 */
  resume(options: ResumeOptions = {}): StateTransitionOutcome {
    const previousState = this.state;
    if (TERMINAL_STATES.has(this.state)) {
      return this.reject(previousState, "TERMINAL_STATE_IMMUTABLE", `终态 ${this.state} 不可恢复`);
    }
    if (this.state !== "SUSPENDED" || this.suspendedFrom === null) {
      return this.reject(previousState, "NOT_SUSPENDED", "当前工程未处于 SUSPENDED 状态");
    }

    const recalibrationReasons: RecalibrationReason[] = [];
    const expectedSession = this.suspendedWorldSessionId ?? this.worldSessionId;
    if (
      isNonEmptyString(options.worldSessionId) &&
      expectedSession !== null &&
      options.worldSessionId !== expectedSession
    ) {
      addUnique(recalibrationReasons, "world_session_changed");
      return {
        ok: false,
        state: this.state,
        previousState,
        errorCode: "WORLD_SESSION_CHANGED",
        message: `世界会话已变化（挂起时 ${expectedSession}，当前 ${options.worldSessionId}），禁止直接恢复`,
        needsRecalibration: true,
        recalibrationReasons,
        verification: this.lastVerification === null ? null : cloneVerificationResult(this.lastVerification),
      };
    }

    if (
      isNonEmptyString(options.stateSummaryHash) &&
      this.stateSummaryHash !== null &&
      options.stateSummaryHash !== this.stateSummaryHash
    ) {
      addUnique(recalibrationReasons, "state_summary_changed");
    }

    const targetState = this.suspendedFrom;
    this.recordContextUpdates(options);
    this.clearSuspendMeta();
    this.state = targetState;
    this.history.push({
      from: previousState,
      to: targetState,
      reason: options.reason ?? "resume_from_suspended",
      at: resolveTimestamp(options.timestamp, this.lastTick),
      tick: this.lastTick,
      worldSessionId: this.worldSessionId,
    });

    return {
      ok: true,
      state: this.state,
      previousState,
      errorCode: null,
      message: null,
      needsRecalibration: recalibrationReasons.length > 0,
      recalibrationReasons,
      verification: this.lastVerification === null ? null : cloneVerificationResult(this.lastVerification),
    };
  }

  /**
   * 在 VERIFYING 状态下运行客观验收器并推进终态。
   * - accepted -> ACCEPTED
   * - failed -> FAILED
   * - unknown（缺证）-> 保持 VERIFYING 并显式拒绝通过
   */
  verifyAndAdvance(
    evidence: EvidenceByCategory[ProjectCategory],
    options: TransitionOptions & { category?: ProjectCategory } = {},
  ): StateTransitionOutcome {
    const previousState = this.state;
    if (TERMINAL_STATES.has(this.state)) {
      return this.reject(previousState, "TERMINAL_STATE_IMMUTABLE", `终态 ${this.state} 不可再次验收覆盖`);
    }
    if (this.state !== "VERIFYING") {
      return this.reject(
        previousState,
        "INVALID_TRANSITION",
        `仅 VERIFYING 状态可执行客观验收，当前为 ${this.state}`,
      );
    }
    if (options.category !== undefined && options.category !== this.category) {
      return this.reject(
        previousState,
        "CATEGORY_MISMATCH",
        `验收类别 ${options.category} 与工程类别 ${this.category} 不一致`,
      );
    }

    const enrichedEvidence: unknown = isRecord(evidence)
      ? {
          ...evidence,
          expectedWorldSessionId:
            typeof evidence.expectedWorldSessionId === "string"
              ? evidence.expectedWorldSessionId
              : (this.worldSessionId ?? undefined),
        }
      : evidence;
    const verification = verifyProjectEvidence(
      this.category,
      enrichedEvidence as EvidenceByCategory[typeof this.category],
    );
    this.lastVerification = cloneVerificationResult(verification);

    if (verification.status === "accepted") {
      this.recordContextUpdates(options);
      this.state = "ACCEPTED";
      this.history.push({
        from: previousState,
        to: "ACCEPTED",
        reason: options.reason ?? "verification_accepted",
        at: resolveTimestamp(options.timestamp, verification.checkedTick ?? this.lastTick),
        tick: verification.checkedTick ?? this.lastTick,
        worldSessionId: this.worldSessionId,
      });
      return {
        ok: true,
        state: this.state,
        previousState,
        errorCode: null,
        message: null,
        needsRecalibration: verification.needsRecalibration,
        recalibrationReasons: [...verification.recalibrationReasons],
        verification: cloneVerificationResult(verification),
      };
    }

    if (verification.status === "failed") {
      this.recordContextUpdates(options);
      this.state = "FAILED";
      this.history.push({
        from: previousState,
        to: "FAILED",
        reason: `verification_failed:${verification.reasonCodes.join(",")}`,
        at: resolveTimestamp(options.timestamp, verification.checkedTick ?? this.lastTick),
        tick: verification.checkedTick ?? this.lastTick,
        worldSessionId: this.worldSessionId,
      });
      return {
        ok: false,
        state: this.state,
        previousState,
        errorCode: "VERIFICATION_FAILED",
        message: `客观验收失败：${verification.reasonCodes.join(", ")}`,
        needsRecalibration: verification.needsRecalibration,
        recalibrationReasons: [...verification.recalibrationReasons],
        verification: cloneVerificationResult(verification),
      };
    }

    return {
      ok: false,
      state: this.state,
      previousState,
      errorCode: "INSUFFICIENT_EVIDENCE",
      message: `客观验收缺少必需证据：${verification.missingEvidence.join(", ")}`,
      needsRecalibration: verification.needsRecalibration,
      recalibrationReasons: [...verification.recalibrationReasons],
      verification: cloneVerificationResult(verification),
    };
  }

  private recordContextUpdates(options: TransitionOptions): void {
    if (isNonEmptyString(options.worldSessionId)) {
      this.worldSessionId = options.worldSessionId;
    }
    if (isNonEmptyString(options.stateSummaryHash)) {
      this.stateSummaryHash = options.stateSummaryHash;
    }
    if (isNonNegativeInteger(options.tick)) {
      this.lastTick = options.tick;
    }
  }

  private clearSuspendMeta(): void {
    this.suspendedFrom = null;
    this.suspendReason = null;
    this.suspendedAt = null;
    this.suspendedWorldSessionId = null;
  }

  private reject(
    previousState: ProjectState,
    errorCode: TransitionErrorCode,
    message: string,
  ): StateTransitionOutcome {
    return {
      ok: false,
      state: this.state,
      previousState,
      errorCode,
      message,
      needsRecalibration: false,
      recalibrationReasons: [],
      verification: this.lastVerification === null ? null : cloneVerificationResult(this.lastVerification),
    };
  }
}

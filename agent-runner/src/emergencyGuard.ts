import type { GoalSummary, RecalibrationReason } from "./memoryStore.js";

/** 紧急守卫状态快照结构版本号。 */
export const EMERGENCY_GUARD_SCHEMA_VERSION = 1 as const;

/** 紧急守卫运行模式。 */
export type GuardMode = "NORMAL" | "EMERGENCY_MODE" | "RECOVERING";

/** 威胁严重度等级，按从低到高排序。 */
export type ThreatSeverity = "none" | "warning" | "high" | "critical";

/** 明确枚举的威胁原因码，避免上层依赖自然语言匹配。 */
export type ThreatReasonCode =
  | "core_hp_critical"
  | "core_hp_low"
  | "core_recently_damaged"
  | "enemies_near_core_critical"
  | "enemies_near_core_high"
  | "power_outage_critical_defense"
  | "power_deficit_warning"
  | "wave_imminent_no_turrets"
  | "wave_imminent_low_defense";

/** 威胁等级对应的比较权重。 */
const SEVERITY_RANK: Readonly<Record<ThreatSeverity, number>> = {
  none: 0,
  warning: 1,
  high: 2,
  critical: 3,
};

/** 所有合法威胁原因码集合，用于快照反序列化校验。 */
const VALID_REASON_CODES: ReadonlySet<string> = new Set<ThreatReasonCode>([
  "core_hp_critical",
  "core_hp_low",
  "core_recently_damaged",
  "enemies_near_core_critical",
  "enemies_near_core_high",
  "power_outage_critical_defense",
  "power_deficit_warning",
  "wave_imminent_no_turrets",
  "wave_imminent_low_defense",
]);

/** 所有合法模式集合，用于快照反序列化校验。 */
const VALID_MODES: ReadonlySet<string> = new Set<GuardMode>([
  "NORMAL",
  "EMERGENCY_MODE",
  "RECOVERING",
]);

/** 所有合法严重度集合。 */
const VALID_SEVERITIES: ReadonlySet<string> = new Set<ThreatSeverity>([
  "none",
  "warning",
  "high",
  "critical",
]);

/** 可序列化的轻量任务元数据。 */
export type TaskMetadata = Record<string, string | number | boolean | null>;

/** 紧急守卫阈值与防抖配置。 */
export interface EmergencyGuardConfig {
  /** 核心血量占比低于等于此值时判定为 critical。 */
  coreHpCriticalRatio: number;
  /** 核心血量占比低于等于此值时判定为 high。 */
  coreHpHighRatio: number;
  /** 核心最近受损值大于等于此值时判定为 critical。 */
  coreDamageCriticalThreshold: number;
  /** 核心最近受损值大于等于此值时判定为 high。 */
  coreDamageWarningThreshold: number;
  /** 核心附近最近敌军距离小于等于此值时判定为 critical（单位：格）。 */
  enemyCriticalDistance: number;
  /** 核心附近最近敌军距离小于等于此值时判定为 high（单位：格）。 */
  enemyHighDistance: number;
  /** 核心威胁半径内敌军数量大于等于此值时判定为 critical。 */
  enemyCriticalCount: number;
  /** 核心威胁半径内敌军数量大于等于此值时判定为 high。 */
  enemyHighCount: number;
  /** 电网净功率低于等于此值视为存在电力缺口。 */
  powerOutageNetThreshold: number;
  /** 电网满足率低于此值视为电力不足。 */
  powerOutageEfficiencyRatio: number;
  /** 电网满足率低于等于此值且关键防御掉线时升级为 critical。 */
  powerOutageCriticalRatio: number;
  /** 断电导致掉线的关键防御数量达到此值时升级为 critical。 */
  powerOutageCriticalDefenseCount: number;
  /** 距离下一波小于等于此秒数时视为波次逼近。 */
  waveImminentSeconds: number;
  /** 距离下一波小于等于此秒数且无有效炮塔时升级为 critical。 */
  waveImminentCriticalSeconds: number;
  /** 波次逼近时维持基本防御所需的最低有效炮塔数量。 */
  minTurretsForWave: number;
  /** 波次逼近时低于此炮塔数量会给出 warning。 */
  recommendedTurretsForWave: number;
  /** 触发 EMERGENCY_MODE 抢占所需的最低严重度。 */
  triggerMinSeverity: Exclude<ThreatSeverity, "none">;
  /** 威胁解除后连续确认无抢占威胁所需的采样次数。 */
  recoveryConfirmTicks: number;
  /** 挂起任务栈的最大深度，防止无限压栈。 */
  maxStackDepth: number;
}

/** 紧急守卫默认阈值配置。 */
export const DEFAULT_EMERGENCY_GUARD_CONFIG: Readonly<EmergencyGuardConfig> = {
  coreHpCriticalRatio: 0.35,
  coreHpHighRatio: 0.7,
  coreDamageCriticalThreshold: 150,
  coreDamageWarningThreshold: 1,
  enemyCriticalDistance: 12,
  enemyHighDistance: 25,
  enemyCriticalCount: 5,
  enemyHighCount: 2,
  powerOutageNetThreshold: -1,
  powerOutageEfficiencyRatio: 0.5,
  powerOutageCriticalRatio: 0.25,
  powerOutageCriticalDefenseCount: 2,
  waveImminentSeconds: 20,
  waveImminentCriticalSeconds: 8,
  minTurretsForWave: 1,
  recommendedTurretsForWave: 2,
  triggerMinSeverity: "high",
  recoveryConfirmTicks: 3,
  maxStackDepth: 8,
};

/** 供纯函数评估与状态机推进使用的威胁快照。 */
export interface ThreatSnapshot {
  /** 当前世界会话标识，切换时必须清空旧会话挂起栈。 */
  worldSessionId: string;
  /** 可选单调 tick，用于防止重复/乱序采样伪造连续恢复确认。 */
  tick?: number;
  /** 核心血量占比，取值范围 [0, 1]。 */
  coreHpRatio?: number;
  /** 核心最近受损值，取值 >= 0。 */
  coreRecentDamage?: number;
  /** 距离核心最近的敌军距离（单位：格）；null 或 undefined 表示无敌军。 */
  nearestEnemyDistanceToCore?: number | null;
  /** 核心附近敌军数量，非负整数。 */
  enemiesNearCoreCount?: number;
  /** 电网净功率（产出 - 消耗），负数表示缺口。 */
  powerGridBalance?: number;
  /** 电网满足率，取值范围 [0, 1]。 */
  powerSatisfactionRatio?: number;
  /** 是否有关键防御设施因断电掉线。 */
  criticalDefenseOffline?: boolean;
  /** 因断电掉线的关键防御设施数量。 */
  offlineDefenseCount?: number;
  /** 距离下一波进攻的倒计时秒数；null 或 undefined 表示无倒计时。 */
  waveCountdownSeconds?: number | null;
  /** 当前处于可工作状态的有效炮塔数量。 */
  activeTurretCount?: number;
  /** 可选的状态摘要哈希，用于恢复时检测世界状态是否发生漂移。 */
  stateSummaryHash?: string;
  /** 可选的采样时间戳字符串，未传入时按 tick 生成确定性标记。 */
  sampledAt?: string;
}

/** 威胁评估结果。 */
export interface ThreatEvaluation {
  severity: ThreatSeverity;
  shouldPreempt: boolean;
  reasonCodes: ThreatReasonCode[];
  /** 由原因码排序拼接得到的稳定签名，用于同源重复触发去重。 */
  triggerSignature: string;
}

/** 当前正在执行的任务上下文，用于抢占时压栈。 */
export interface ActiveTaskContext {
  taskId: string;
  goal: GoalSummary;
  step: string;
  worldSessionId: string;
  stateSummaryHash: string;
  metadata?: TaskMetadata;
}

/** 被压入挂起栈的可序列化任务帧。 */
export interface SuspendedTaskFrame {
  taskId: string;
  goal: GoalSummary;
  step: string;
  worldSessionId: string;
  stateSummaryHash: string;
  suspendedAt: string;
  suspendedBySeverity: Exclude<ThreatSeverity, "none">;
  triggerReasonCodes: ThreatReasonCode[];
  triggerSignature: string;
  metadata?: TaskMetadata;
}

/** 抢占后切换进入的紧急防御/保命任务上下文。 */
export interface EmergencyTaskContext {
  taskId: string;
  goal: GoalSummary;
  step: string;
  severity: Exclude<ThreatSeverity, "none">;
  reasonCodes: ThreatReasonCode[];
  triggerSignature: string;
  worldSessionId: string;
  stateSummaryHash: string | null;
  enteredAt: string;
}

/** 状态机可序列化快照。 */
export interface EmergencyGuardSnapshot {
  schemaVersion: typeof EMERGENCY_GUARD_SCHEMA_VERSION;
  mode: GuardMode;
  worldSessionId: string | null;
  suspendedStack: SuspendedTaskFrame[];
  activeEmergency: EmergencyTaskContext | null;
  recoveryStableCount: number;
  lastEvaluation: ThreatEvaluation | null;
  lastTick: number | null;
  evictedFrameCount: number;
}

/** 单次状态推进的动作分类。 */
export type GuardAction =
  | "stay_normal"
  | "entered_emergency"
  | "emergency_deduped"
  | "emergency_updated"
  | "escalated_emergency"
  | "recovering"
  | "recovery_aborted"
  | "recovered_to_normal"
  | "session_reset";

/** 状态机单步推进结果。 */
export interface GuardTransitionResult {
  action: GuardAction;
  mode: GuardMode;
  previousMode: GuardMode;
  evaluation: ThreatEvaluation;
  stackDepth: number;
  activeEmergency: EmergencyTaskContext | null;
  /** 仅在稳定确认完成出栈恢复时非空。 */
  restoredTask: SuspendedTaskFrame | null;
  /** 威胁解除稳定确认计数。 */
  recoveryStableCount: number;
  recoveryConfirmTicks: number;
  /** 是否需要重新校准（会话切换或恢复时状态哈希漂移）。 */
  recalibrationRequired: boolean;
  /** 与 memoryStore 口径一致的重新校准标记。 */
  needsRecalibration: boolean;
  /** 首要重新校准原因码，无失配时为 null。 */
  reason: RecalibrationReason | null;
  /** 全部重新校准原因码。 */
  recalibrationReasons: RecalibrationReason[];
  /** 是否因栈深达到上限而淘汰了最旧挂起帧。 */
  stackEvicted: boolean;
  /** 本次推进因世界会话切换而清空的旧挂起帧数量。 */
  clearedSuspendedCount: number;
}

/** 快照解析结果联合体。 */
export type ParseSnapshotResult =
  | { ok: true; snapshot: EmergencyGuardSnapshot }
  | { ok: false; reason: string };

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

function isPositiveInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 1;
}

function isRatio(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

function isGoalSummary(value: unknown): value is GoalSummary {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.description) &&
    isNonEmptyString(value.status)
  );
}

function isTaskMetadata(value: unknown): value is TaskMetadata {
  if (!isPlainObject(value)) return false;
  for (const entry of Object.values(value)) {
    if (
      entry !== null &&
      typeof entry !== "string" &&
      typeof entry !== "boolean" &&
      !isFiniteNumber(entry)
    ) {
      return false;
    }
  }
  return true;
}

function isThreatReasonCode(value: unknown): value is ThreatReasonCode {
  return typeof value === "string" && VALID_REASON_CODES.has(value);
}

function isThreatSeverity(value: unknown): value is ThreatSeverity {
  return typeof value === "string" && VALID_SEVERITIES.has(value);
}

function isNonNoneSeverity(value: unknown): value is Exclude<ThreatSeverity, "none"> {
  return isThreatSeverity(value) && value !== "none";
}

function cloneGoal(goal: GoalSummary): GoalSummary {
  return { id: goal.id, description: goal.description, status: goal.status };
}

function cloneMetadata(metadata: TaskMetadata | undefined): TaskMetadata | undefined {
  if (metadata === undefined) return undefined;
  return { ...metadata };
}

function cloneSuspendedFrame(frame: SuspendedTaskFrame): SuspendedTaskFrame {
  const cloned: SuspendedTaskFrame = {
    taskId: frame.taskId,
    goal: cloneGoal(frame.goal),
    step: frame.step,
    worldSessionId: frame.worldSessionId,
    stateSummaryHash: frame.stateSummaryHash,
    suspendedAt: frame.suspendedAt,
    suspendedBySeverity: frame.suspendedBySeverity,
    triggerReasonCodes: [...frame.triggerReasonCodes],
    triggerSignature: frame.triggerSignature,
  };
  if (frame.metadata !== undefined) cloned.metadata = cloneMetadata(frame.metadata);
  return cloned;
}

function cloneEmergencyContext(context: EmergencyTaskContext): EmergencyTaskContext {
  return {
    taskId: context.taskId,
    goal: cloneGoal(context.goal),
    step: context.step,
    severity: context.severity,
    reasonCodes: [...context.reasonCodes],
    triggerSignature: context.triggerSignature,
    worldSessionId: context.worldSessionId,
    stateSummaryHash: context.stateSummaryHash,
    enteredAt: context.enteredAt,
  };
}

function cloneEvaluation(evaluation: ThreatEvaluation): ThreatEvaluation {
  return {
    severity: evaluation.severity,
    shouldPreempt: evaluation.shouldPreempt,
    reasonCodes: [...evaluation.reasonCodes],
    triggerSignature: evaluation.triggerSignature,
  };
}

/** 校验并合并守卫配置，确保阈值关系合理且无 NaN/越界值。 */
export function resolveEmergencyGuardConfig(
  overrides: Partial<EmergencyGuardConfig> = {},
): EmergencyGuardConfig {
  const config: EmergencyGuardConfig = { ...DEFAULT_EMERGENCY_GUARD_CONFIG, ...overrides };

  if (!isRatio(config.coreHpCriticalRatio) || !isRatio(config.coreHpHighRatio)) {
    throw new RangeError("核心血量比例阈值必须在 [0, 1] 范围内");
  }
  if (config.coreHpCriticalRatio > config.coreHpHighRatio) {
    throw new RangeError("coreHpCriticalRatio 不能大于 coreHpHighRatio");
  }
  if (
    !isFiniteNumber(config.coreDamageWarningThreshold) ||
    config.coreDamageWarningThreshold < 0 ||
    !isFiniteNumber(config.coreDamageCriticalThreshold) ||
    config.coreDamageCriticalThreshold < 0
  ) {
    throw new RangeError("核心受损阈值必须为非负有限数值");
  }
  if (config.coreDamageWarningThreshold > config.coreDamageCriticalThreshold) {
    throw new RangeError("coreDamageWarningThreshold 不能大于 coreDamageCriticalThreshold");
  }
  if (
    !isFiniteNumber(config.enemyCriticalDistance) ||
    config.enemyCriticalDistance < 0 ||
    !isFiniteNumber(config.enemyHighDistance) ||
    config.enemyHighDistance < 0
  ) {
    throw new RangeError("敌军距离阈值必须为非负有限数值");
  }
  if (config.enemyCriticalDistance > config.enemyHighDistance) {
    throw new RangeError("enemyCriticalDistance 不能大于 enemyHighDistance");
  }
  if (!isNonNegativeInteger(config.enemyHighCount) || !isNonNegativeInteger(config.enemyCriticalCount)) {
    throw new RangeError("敌军数量阈值必须为非负整数");
  }
  if (config.enemyHighCount > config.enemyCriticalCount) {
    throw new RangeError("enemyHighCount 不能大于 enemyCriticalCount");
  }
  if (!isFiniteNumber(config.powerOutageNetThreshold)) {
    throw new RangeError("powerOutageNetThreshold 必须为有限数值");
  }
  if (!isRatio(config.powerOutageEfficiencyRatio) || !isRatio(config.powerOutageCriticalRatio)) {
    throw new RangeError("电网满足率阈值必须在 [0, 1] 范围内");
  }
  if (config.powerOutageCriticalRatio > config.powerOutageEfficiencyRatio) {
    throw new RangeError("powerOutageCriticalRatio 不能大于 powerOutageEfficiencyRatio");
  }
  if (!isPositiveInteger(config.powerOutageCriticalDefenseCount)) {
    throw new RangeError("powerOutageCriticalDefenseCount 必须为正整数");
  }
  if (
    !isFiniteNumber(config.waveImminentSeconds) ||
    config.waveImminentSeconds < 0 ||
    !isFiniteNumber(config.waveImminentCriticalSeconds) ||
    config.waveImminentCriticalSeconds < 0
  ) {
    throw new RangeError("波次倒计时阈值必须为非负有限数值");
  }
  if (config.waveImminentCriticalSeconds > config.waveImminentSeconds) {
    throw new RangeError("waveImminentCriticalSeconds 不能大于 waveImminentSeconds");
  }
  if (
    !isNonNegativeInteger(config.minTurretsForWave) ||
    !isNonNegativeInteger(config.recommendedTurretsForWave)
  ) {
    throw new RangeError("波次炮塔数量阈值必须为非负整数");
  }
  if (config.minTurretsForWave > config.recommendedTurretsForWave) {
    throw new RangeError("minTurretsForWave 不能大于 recommendedTurretsForWave");
  }
  if (!isNonNoneSeverity(config.triggerMinSeverity)) {
    throw new RangeError("triggerMinSeverity 必须为 warning、high 或 critical");
  }
  if (!isPositiveInteger(config.recoveryConfirmTicks)) {
    throw new RangeError("recoveryConfirmTicks 必须为正整数");
  }
  if (!isPositiveInteger(config.maxStackDepth)) {
    throw new RangeError("maxStackDepth 必须为正整数");
  }

  return config;
}

function validateThreatSnapshot(snapshot: ThreatSnapshot): void {
  if (!isRecord(snapshot) || !isNonEmptyString(snapshot.worldSessionId)) {
    throw new TypeError("worldSessionId 不能为空");
  }
  if (snapshot.tick !== undefined && !isNonNegativeInteger(snapshot.tick)) {
    throw new RangeError("tick 必须为非负整数");
  }
  if (snapshot.coreHpRatio !== undefined && !isRatio(snapshot.coreHpRatio)) {
    throw new RangeError("coreHpRatio 必须在 [0, 1] 范围内");
  }
  if (
    snapshot.coreRecentDamage !== undefined &&
    (!isFiniteNumber(snapshot.coreRecentDamage) || snapshot.coreRecentDamage < 0)
  ) {
    throw new RangeError("coreRecentDamage 必须为非负有限数值");
  }
  if (
    snapshot.nearestEnemyDistanceToCore !== undefined &&
    snapshot.nearestEnemyDistanceToCore !== null &&
    (!isFiniteNumber(snapshot.nearestEnemyDistanceToCore) ||
      snapshot.nearestEnemyDistanceToCore < 0)
  ) {
    throw new RangeError("nearestEnemyDistanceToCore 必须为非负有限数值或 null");
  }
  if (
    snapshot.enemiesNearCoreCount !== undefined &&
    !isNonNegativeInteger(snapshot.enemiesNearCoreCount)
  ) {
    throw new RangeError("enemiesNearCoreCount 必须为非负整数");
  }
  if (snapshot.powerGridBalance !== undefined && !isFiniteNumber(snapshot.powerGridBalance)) {
    throw new RangeError("powerGridBalance 必须为有限数值");
  }
  if (
    snapshot.powerSatisfactionRatio !== undefined &&
    !isRatio(snapshot.powerSatisfactionRatio)
  ) {
    throw new RangeError("powerSatisfactionRatio 必须在 [0, 1] 范围内");
  }
  if (
    snapshot.criticalDefenseOffline !== undefined &&
    typeof snapshot.criticalDefenseOffline !== "boolean"
  ) {
    throw new TypeError("criticalDefenseOffline 必须为布尔值");
  }
  if (
    snapshot.offlineDefenseCount !== undefined &&
    !isNonNegativeInteger(snapshot.offlineDefenseCount)
  ) {
    throw new RangeError("offlineDefenseCount 必须为非负整数");
  }
  if (
    snapshot.waveCountdownSeconds !== undefined &&
    snapshot.waveCountdownSeconds !== null &&
    (!isFiniteNumber(snapshot.waveCountdownSeconds) || snapshot.waveCountdownSeconds < 0)
  ) {
    throw new RangeError("waveCountdownSeconds 必须为非负有限数值或 null");
  }
  if (
    snapshot.activeTurretCount !== undefined &&
    !isNonNegativeInteger(snapshot.activeTurretCount)
  ) {
    throw new RangeError("activeTurretCount 必须为非负整数");
  }
  if (snapshot.stateSummaryHash !== undefined && !isNonEmptyString(snapshot.stateSummaryHash)) {
    throw new TypeError("stateSummaryHash 不能为空字符串");
  }
  if (snapshot.sampledAt !== undefined && !isNonEmptyString(snapshot.sampledAt)) {
    throw new TypeError("sampledAt 不能为空字符串");
  }
}

function validateActiveTask(task: ActiveTaskContext, worldSessionId: string): void {
  if (!isRecord(task)) throw new TypeError("activeTask 必须为对象");
  if (!isNonEmptyString(task.taskId)) throw new TypeError("activeTask.taskId 不能为空");
  if (!isGoalSummary(task.goal)) throw new TypeError("activeTask.goal 格式无效");
  if (!isNonEmptyString(task.step)) throw new TypeError("activeTask.step 不能为空");
  if (!isNonEmptyString(task.worldSessionId)) {
    throw new TypeError("activeTask.worldSessionId 不能为空");
  }
  if (task.worldSessionId !== worldSessionId) {
    throw new TypeError("activeTask.worldSessionId 与当前快照世界会话不一致");
  }
  if (!isNonEmptyString(task.stateSummaryHash)) {
    throw new TypeError("activeTask.stateSummaryHash 不能为空");
  }
  if (task.metadata !== undefined && !isTaskMetadata(task.metadata)) {
    throw new TypeError("activeTask.metadata 只能包含轻量 JSON 基本值");
  }
}

function escalateSeverity(current: ThreatSeverity, next: ThreatSeverity): ThreatSeverity {
  return SEVERITY_RANK[next] > SEVERITY_RANK[current] ? next : current;
}

function addReason(reasons: ThreatReasonCode[], code: ThreatReasonCode): void {
  if (!reasons.includes(code)) reasons.push(code);
}

function makeTriggerSignature(reasonCodes: readonly ThreatReasonCode[]): string {
  return [...new Set(reasonCodes)].sort().join("|");
}

function resolveTimestamp(snapshot: ThreatSnapshot): string {
  if (snapshot.sampledAt !== undefined) return snapshot.sampledAt;
  if (snapshot.tick !== undefined) return `tick:${snapshot.tick}`;
  return "unspecified";
}

function buildEmergencyTaskContext(
  evaluation: ThreatEvaluation,
  snapshot: ThreatSnapshot,
): EmergencyTaskContext {
  const severity: Exclude<ThreatSeverity, "none"> =
    evaluation.severity === "none" ? "warning" : evaluation.severity;
  const primaryReason = evaluation.reasonCodes[0];

  let step = "stabilize_defense";
  let description = "执行紧急防御并稳定基地状态";
  if (
    primaryReason === "core_hp_critical" ||
    primaryReason === "core_hp_low" ||
    primaryReason === "core_recently_damaged"
  ) {
    step = "protect_core";
    description = "优先保卫核心并遏制持续受损";
  } else if (
    primaryReason === "enemies_near_core_critical" ||
    primaryReason === "enemies_near_core_high"
  ) {
    step = "intercept_enemies_near_core";
    description = "拦截逼近核心的敌军单位";
  } else if (primaryReason === "power_outage_critical_defense") {
    step = "restore_defense_power";
    description = "恢复关键防御设施的电力供应";
  } else if (primaryReason === "wave_imminent_no_turrets") {
    step = "build_emergency_turrets";
    description = "在波次抵达前紧急部署有效炮塔";
  }

  return {
    taskId: `emergency:${severity}:${evaluation.triggerSignature || "general"}`,
    goal: {
      id: "emergency-defense",
      description,
      status: "in_progress",
    },
    step,
    severity,
    reasonCodes: [...evaluation.reasonCodes],
    triggerSignature: evaluation.triggerSignature,
    worldSessionId: snapshot.worldSessionId,
    stateSummaryHash: snapshot.stateSummaryHash ?? null,
    enteredAt: resolveTimestamp(snapshot),
  };
}

/**
 * 根据威胁快照与配置纯确定性地评估紧急程度与原因码。
 * 无副作用、不读取墙上时钟或外部状态。
 */
export function evaluateThreat(
  snapshot: ThreatSnapshot,
  configOverrides: Partial<EmergencyGuardConfig> = {},
): ThreatEvaluation {
  validateThreatSnapshot(snapshot);
  const config = resolveEmergencyGuardConfig(configOverrides);

  let severity: ThreatSeverity = "none";
  const reasonCodes: ThreatReasonCode[] = [];

  // 1. 核心血量占比
  if (snapshot.coreHpRatio !== undefined) {
    if (snapshot.coreHpRatio <= config.coreHpCriticalRatio) {
      severity = escalateSeverity(severity, "critical");
      addReason(reasonCodes, "core_hp_critical");
    } else if (snapshot.coreHpRatio <= config.coreHpHighRatio) {
      severity = escalateSeverity(severity, "high");
      addReason(reasonCodes, "core_hp_low");
    }
  }

  // 2. 核心近期受损
  if (snapshot.coreRecentDamage !== undefined) {
    if (snapshot.coreRecentDamage >= config.coreDamageCriticalThreshold) {
      severity = escalateSeverity(severity, "critical");
      addReason(reasonCodes, "core_recently_damaged");
    } else if (snapshot.coreRecentDamage >= config.coreDamageWarningThreshold) {
      severity = escalateSeverity(severity, "high");
      addReason(reasonCodes, "core_recently_damaged");
    }
  }

  // 3. 核心附近敌军距离与数量
  if (
    snapshot.nearestEnemyDistanceToCore !== undefined &&
    snapshot.nearestEnemyDistanceToCore !== null
  ) {
    if (snapshot.nearestEnemyDistanceToCore <= config.enemyCriticalDistance) {
      severity = escalateSeverity(severity, "critical");
      addReason(reasonCodes, "enemies_near_core_critical");
    } else if (snapshot.nearestEnemyDistanceToCore <= config.enemyHighDistance) {
      severity = escalateSeverity(severity, "high");
      addReason(reasonCodes, "enemies_near_core_high");
    }
  }
  if (snapshot.enemiesNearCoreCount !== undefined) {
    if (snapshot.enemiesNearCoreCount >= config.enemyCriticalCount) {
      severity = escalateSeverity(severity, "critical");
      addReason(reasonCodes, "enemies_near_core_critical");
    } else if (snapshot.enemiesNearCoreCount >= config.enemyHighCount) {
      severity = escalateSeverity(severity, "high");
      addReason(reasonCodes, "enemies_near_core_high");
    }
  }

  // 4. 严重断电与关键防御掉线
  const powerDeficit =
    (snapshot.powerGridBalance !== undefined &&
      snapshot.powerGridBalance <= config.powerOutageNetThreshold) ||
    (snapshot.powerSatisfactionRatio !== undefined &&
      snapshot.powerSatisfactionRatio < config.powerOutageEfficiencyRatio);
  const defenseOffline =
    snapshot.criticalDefenseOffline === true ||
    (snapshot.offlineDefenseCount !== undefined && snapshot.offlineDefenseCount > 0);

  if (defenseOffline && powerDeficit) {
    const isCriticalOutage =
      (snapshot.powerSatisfactionRatio !== undefined &&
        snapshot.powerSatisfactionRatio <= config.powerOutageCriticalRatio) ||
      (snapshot.offlineDefenseCount !== undefined &&
        snapshot.offlineDefenseCount >= config.powerOutageCriticalDefenseCount);
    severity = escalateSeverity(severity, isCriticalOutage ? "critical" : "high");
    addReason(reasonCodes, "power_outage_critical_defense");
  } else if (defenseOffline) {
    severity = escalateSeverity(severity, "high");
    addReason(reasonCodes, "power_outage_critical_defense");
  } else if (powerDeficit) {
    severity = escalateSeverity(severity, "warning");
    addReason(reasonCodes, "power_deficit_warning");
  }

  // 5. 波次逼近且无有效炮塔/防御不足
  if (
    snapshot.waveCountdownSeconds !== undefined &&
    snapshot.waveCountdownSeconds !== null &&
    snapshot.waveCountdownSeconds <= config.waveImminentSeconds &&
    snapshot.activeTurretCount !== undefined
  ) {
    if (snapshot.activeTurretCount < config.minTurretsForWave) {
      const waveSeverity: ThreatSeverity =
        snapshot.waveCountdownSeconds <= config.waveImminentCriticalSeconds ? "critical" : "high";
      severity = escalateSeverity(severity, waveSeverity);
      addReason(reasonCodes, "wave_imminent_no_turrets");
    } else if (snapshot.activeTurretCount < config.recommendedTurretsForWave) {
      severity = escalateSeverity(severity, "warning");
      addReason(reasonCodes, "wave_imminent_low_defense");
    }
  }

  const triggerSignature = makeTriggerSignature(reasonCodes);
  const shouldPreempt = SEVERITY_RANK[severity] >= SEVERITY_RANK[config.triggerMinSeverity];

  return {
    severity,
    shouldPreempt,
    reasonCodes,
    triggerSignature,
  };
}

function isThreatEvaluation(value: unknown): value is ThreatEvaluation {
  if (!isRecord(value)) return false;
  if (!isThreatSeverity(value.severity)) return false;
  if (typeof value.shouldPreempt !== "boolean") return false;
  if (!Array.isArray(value.reasonCodes) || !value.reasonCodes.every(isThreatReasonCode)) {
    return false;
  }
  if (typeof value.triggerSignature !== "string") return false;
  return true;
}

function isSuspendedTaskFrame(value: unknown): value is SuspendedTaskFrame {
  if (!isRecord(value)) return false;
  if (!isNonEmptyString(value.taskId)) return false;
  if (!isGoalSummary(value.goal)) return false;
  if (!isNonEmptyString(value.step)) return false;
  if (!isNonEmptyString(value.worldSessionId)) return false;
  if (!isNonEmptyString(value.stateSummaryHash)) return false;
  if (!isNonEmptyString(value.suspendedAt)) return false;
  if (!isNonNoneSeverity(value.suspendedBySeverity)) return false;
  if (
    !Array.isArray(value.triggerReasonCodes) ||
    !value.triggerReasonCodes.every(isThreatReasonCode)
  ) {
    return false;
  }
  if (typeof value.triggerSignature !== "string") return false;
  if (value.metadata !== undefined && !isTaskMetadata(value.metadata)) return false;
  return true;
}

function isEmergencyTaskContext(value: unknown): value is EmergencyTaskContext {
  if (!isRecord(value)) return false;
  if (!isNonEmptyString(value.taskId)) return false;
  if (!isGoalSummary(value.goal)) return false;
  if (!isNonEmptyString(value.step)) return false;
  if (!isNonNoneSeverity(value.severity)) return false;
  if (!Array.isArray(value.reasonCodes) || !value.reasonCodes.every(isThreatReasonCode)) {
    return false;
  }
  if (typeof value.triggerSignature !== "string") return false;
  if (!isNonEmptyString(value.worldSessionId)) return false;
  if (value.stateSummaryHash !== null && !isNonEmptyString(value.stateSummaryHash)) {
    return false;
  }
  if (!isNonEmptyString(value.enteredAt)) return false;
  return true;
}

/**
 * 校验并解析外部传入的守卫快照，拒绝不支持的 schemaVersion 或非法结构。
 */
export function parseEmergencyGuardSnapshot(
  raw: unknown,
  configOverrides: Partial<EmergencyGuardConfig> = {},
): ParseSnapshotResult {
  const config = resolveEmergencyGuardConfig(configOverrides);
  if (!isPlainObject(raw)) {
    return { ok: false, reason: "守卫快照根节点必须为普通对象" };
  }
  if (raw.schemaVersion !== EMERGENCY_GUARD_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: `不支持的守卫快照版本：${String(raw.schemaVersion)}`,
    };
  }
  if (typeof raw.mode !== "string" || !VALID_MODES.has(raw.mode)) {
    return { ok: false, reason: `非法守卫模式：${String(raw.mode)}` };
  }
  if (raw.worldSessionId !== null && !isNonEmptyString(raw.worldSessionId)) {
    return { ok: false, reason: "worldSessionId 必须为 null 或非空字符串" };
  }
  if (!Array.isArray(raw.suspendedStack)) {
    return { ok: false, reason: "suspendedStack 必须为数组" };
  }
  if (raw.suspendedStack.length > config.maxStackDepth) {
    return {
      ok: false,
      reason: `suspendedStack 深度超过上限 ${config.maxStackDepth}`,
    };
  }
  for (const frame of raw.suspendedStack) {
    if (!isSuspendedTaskFrame(frame)) {
      return { ok: false, reason: "suspendedStack 中存在格式无效的任务帧" };
    }
    if (raw.worldSessionId !== null && frame.worldSessionId !== raw.worldSessionId) {
      return { ok: false, reason: "suspendedStack 中存在跨世界会话的任务帧" };
    }
  }
  if (raw.worldSessionId === null && raw.suspendedStack.length > 0) {
    return { ok: false, reason: "worldSessionId 为空时不允许存在挂起任务帧" };
  }

  if (raw.activeEmergency !== null) {
    if (!isEmergencyTaskContext(raw.activeEmergency)) {
      return { ok: false, reason: "activeEmergency 格式无效" };
    }
    if (raw.worldSessionId !== null && raw.activeEmergency.worldSessionId !== raw.worldSessionId) {
      return { ok: false, reason: "activeEmergency 与顶层 worldSessionId 不一致" };
    }
    if (raw.worldSessionId === null) {
      return { ok: false, reason: "worldSessionId 为空时不允许存在 activeEmergency" };
    }
  }

  if (raw.mode === "NORMAL" && raw.activeEmergency !== null) {
    return { ok: false, reason: "NORMAL 模式下不允许存在 activeEmergency" };
  }
  if (raw.mode !== "NORMAL" && raw.activeEmergency === null) {
    return { ok: false, reason: `${raw.mode} 模式下必须存在 activeEmergency` };
  }

  if (!isNonNegativeInteger(raw.recoveryStableCount)) {
    return { ok: false, reason: "recoveryStableCount 必须为非负整数" };
  }
  if (raw.mode === "NORMAL" && raw.recoveryStableCount !== 0) {
    return { ok: false, reason: "NORMAL 模式下 recoveryStableCount 必须为 0" };
  }

  if (raw.lastEvaluation !== null && !isThreatEvaluation(raw.lastEvaluation)) {
    return { ok: false, reason: "lastEvaluation 格式无效" };
  }
  if (raw.lastTick !== null && !isNonNegativeInteger(raw.lastTick)) {
    return { ok: false, reason: "lastTick 必须为 null 或非负整数" };
  }
  if (!isNonNegativeInteger(raw.evictedFrameCount)) {
    return { ok: false, reason: "evictedFrameCount 必须为非负整数" };
  }

  const snapshot: EmergencyGuardSnapshot = {
    schemaVersion: EMERGENCY_GUARD_SCHEMA_VERSION,
    mode: raw.mode as GuardMode,
    worldSessionId: raw.worldSessionId as string | null,
    suspendedStack: (raw.suspendedStack as SuspendedTaskFrame[]).map(cloneSuspendedFrame),
    activeEmergency:
      raw.activeEmergency === null
        ? null
        : cloneEmergencyContext(raw.activeEmergency as EmergencyTaskContext),
    recoveryStableCount: raw.recoveryStableCount as number,
    lastEvaluation:
      raw.lastEvaluation === null
        ? null
        : cloneEvaluation(raw.lastEvaluation as ThreatEvaluation),
    lastTick: raw.lastTick as number | null,
    evictedFrameCount: raw.evictedFrameCount as number,
  };

  return { ok: true, snapshot };
}

/**
 * 纯确定性紧急守卫状态机。
 * 负责 EMERGENCY_MODE 抢占压栈、去重、防抖稳定确认恢复、跨世界会话隔离与快照往返。
 */
export class EmergencyGuard {
  private readonly config: EmergencyGuardConfig;
  private mode: GuardMode;
  private worldSessionId: string | null;
  private suspendedStack: SuspendedTaskFrame[];
  private activeEmergency: EmergencyTaskContext | null;
  private recoveryStableCount: number;
  private lastEvaluation: ThreatEvaluation | null;
  private lastTick: number | null;
  private evictedFrameCount: number;

  constructor(configOverrides: Partial<EmergencyGuardConfig> = {}) {
    this.config = resolveEmergencyGuardConfig(configOverrides);
    this.mode = "NORMAL";
    this.worldSessionId = null;
    this.suspendedStack = [];
    this.activeEmergency = null;
    this.recoveryStableCount = 0;
    this.lastEvaluation = null;
    this.lastTick = null;
    this.evictedFrameCount = 0;
  }

  /** 从可序列化快照恢复状态机实例；快照非法时抛出 Error。 */
  static fromSnapshot(
    raw: unknown,
    configOverrides: Partial<EmergencyGuardConfig> = {},
  ): EmergencyGuard {
    const parsed = parseEmergencyGuardSnapshot(raw, configOverrides);
    if (!parsed.ok) {
      throw new Error(`无法恢复守卫快照：${parsed.reason}`);
    }
    const guard = new EmergencyGuard(configOverrides);
    guard.mode = parsed.snapshot.mode;
    guard.worldSessionId = parsed.snapshot.worldSessionId;
    guard.suspendedStack = parsed.snapshot.suspendedStack.map(cloneSuspendedFrame);
    guard.activeEmergency =
      parsed.snapshot.activeEmergency === null
        ? null
        : cloneEmergencyContext(parsed.snapshot.activeEmergency);
    guard.recoveryStableCount = parsed.snapshot.recoveryStableCount;
    guard.lastEvaluation =
      parsed.snapshot.lastEvaluation === null
        ? null
        : cloneEvaluation(parsed.snapshot.lastEvaluation);
    guard.lastTick = parsed.snapshot.lastTick;
    guard.evictedFrameCount = parsed.snapshot.evictedFrameCount;
    return guard;
  }

  /** 导出深拷贝的可序列化快照。 */
  toSnapshot(): EmergencyGuardSnapshot {
    return {
      schemaVersion: EMERGENCY_GUARD_SCHEMA_VERSION,
      mode: this.mode,
      worldSessionId: this.worldSessionId,
      suspendedStack: this.suspendedStack.map(cloneSuspendedFrame),
      activeEmergency:
        this.activeEmergency === null ? null : cloneEmergencyContext(this.activeEmergency),
      recoveryStableCount: this.recoveryStableCount,
      lastEvaluation: this.lastEvaluation === null ? null : cloneEvaluation(this.lastEvaluation),
      lastTick: this.lastTick,
      evictedFrameCount: this.evictedFrameCount,
    };
  }

  getMode(): GuardMode {
    return this.mode;
  }

  getWorldSessionId(): string | null {
    return this.worldSessionId;
  }

  getStackDepth(): number {
    return this.suspendedStack.length;
  }

  getSuspendedStack(): SuspendedTaskFrame[] {
    return this.suspendedStack.map(cloneSuspendedFrame);
  }

  getActiveEmergency(): EmergencyTaskContext | null {
    return this.activeEmergency === null ? null : cloneEmergencyContext(this.activeEmergency);
  }

  getRecoveryStableCount(): number {
    return this.recoveryStableCount;
  }

  getEvictedFrameCount(): number {
    return this.evictedFrameCount;
  }

  getLastEvaluation(): ThreatEvaluation | null {
    return this.lastEvaluation === null ? null : cloneEvaluation(this.lastEvaluation);
  }

  getConfig(): EmergencyGuardConfig {
    return { ...this.config };
  }

  /** 清空挂起栈并重置为 NORMAL，可选绑定新的世界会话。 */
  reset(worldSessionId: string | null = null): void {
    if (worldSessionId !== null && !isNonEmptyString(worldSessionId)) {
      throw new TypeError("worldSessionId 必须为 null 或非空字符串");
    }
    this.mode = "NORMAL";
    this.worldSessionId = worldSessionId;
    this.suspendedStack = [];
    this.activeEmergency = null;
    this.recoveryStableCount = 0;
    this.lastEvaluation = null;
    this.lastTick = null;
    this.evictedFrameCount = 0;
  }

  /**
   * 推进一次确定性状态机采样。
   * 当传入 activeTask 且触发抢占（或更高严重度再次抢占）时，会将其上下文压入有界栈。
   */
  step(snapshot: ThreatSnapshot, activeTask?: ActiveTaskContext | null): GuardTransitionResult {
    validateThreatSnapshot(snapshot);
    if (activeTask !== undefined && activeTask !== null) {
      validateActiveTask(activeTask, snapshot.worldSessionId);
    }

    const previousMode = this.mode;
    const recalibrationReasons: RecalibrationReason[] = [];
    let clearedSuspendedCount = 0;
    let stackEvicted = false;
    let worldSessionChanged = false;

    // 1. 优先检查世界会话切换：严禁将旧地图挂起任务恢复到新地图
    if (this.worldSessionId !== null && snapshot.worldSessionId !== this.worldSessionId) {
      clearedSuspendedCount = this.suspendedStack.length;
      this.suspendedStack = [];
      this.activeEmergency = null;
      this.recoveryStableCount = 0;
      this.mode = "NORMAL";
      this.lastTick = null;
      this.worldSessionId = snapshot.worldSessionId;
      worldSessionChanged = true;
      recalibrationReasons.push("world_session_changed");
    } else if (this.worldSessionId === null) {
      this.worldSessionId = snapshot.worldSessionId;
    }

    // 2. 单调 tick 检查：拒绝倒退的乱序采样；相同 tick 不重复推进稳定确认计数
    let tickAdvanced = true;
    if (snapshot.tick !== undefined) {
      if (this.lastTick !== null && snapshot.tick < this.lastTick) {
        throw new RangeError(
          `采样 tick 不能倒退：收到 ${snapshot.tick}，上次为 ${this.lastTick}`,
        );
      }
      if (this.lastTick !== null && snapshot.tick === this.lastTick) {
        tickAdvanced = false;
      } else {
        this.lastTick = snapshot.tick;
      }
    }

    // 3. 纯函数评估威胁
    const evaluation = evaluateThreat(snapshot, this.config);
    this.lastEvaluation = cloneEvaluation(evaluation);

    let action: GuardAction = "stay_normal";
    let restoredTask: SuspendedTaskFrame | null = null;

    if (evaluation.shouldPreempt) {
      const incomingSeverity = evaluation.severity as Exclude<ThreatSeverity, "none">;
      this.recoveryStableCount = 0;

      if (this.mode === "NORMAL") {
        // 从 NORMAL 抢占进入 EMERGENCY_MODE
        if (activeTask !== undefined && activeTask !== null) {
          stackEvicted = this.pushFrame(this.frameFromActiveTask(activeTask, evaluation, snapshot));
        }
        this.activeEmergency = buildEmergencyTaskContext(evaluation, snapshot);
        this.mode = "EMERGENCY_MODE";
        action = "entered_emergency";
      } else {
        const current = this.activeEmergency as EmergencyTaskContext;
        const severityIncreased = SEVERITY_RANK[incomingSeverity] > SEVERITY_RANK[current.severity];
        const sameSignature = evaluation.triggerSignature === current.triggerSignature;

        if (severityIncreased) {
          // 更高严重度连续抢占：优先压入外部新任务上下文，否则将旧紧急上下文压栈
          if (
            activeTask !== undefined &&
            activeTask !== null &&
            activeTask.taskId !== current.taskId &&
            activeTask.taskId !== this.topFrame()?.taskId
          ) {
            stackEvicted = this.pushFrame(this.frameFromActiveTask(activeTask, evaluation, snapshot));
          } else {
            stackEvicted = this.pushFrame(this.frameFromEmergency(current, evaluation, snapshot));
          }
          this.activeEmergency = buildEmergencyTaskContext(evaluation, snapshot);
          this.mode = "EMERGENCY_MODE";
          action = "escalated_emergency";
        } else if (this.mode === "RECOVERING") {
          // 防抖确认期间威胁复发，立即退回 EMERGENCY_MODE
          this.activeEmergency = buildEmergencyTaskContext(
            {
              severity: current.severity,
              shouldPreempt: true,
              reasonCodes: mergeReasonCodes(current.reasonCodes, evaluation.reasonCodes),
              triggerSignature: makeTriggerSignature(
                mergeReasonCodes(current.reasonCodes, evaluation.reasonCodes),
              ),
            },
            snapshot,
          );
          this.mode = "EMERGENCY_MODE";
          action = "recovery_aborted";
        } else if (sameSignature) {
          // 同源重复触发去重，绝不重复压栈
          action = "emergency_deduped";
        } else {
          // 同级不同源威胁：更新原因视图而不膨胀挂起栈
          const mergedReasons = mergeReasonCodes(current.reasonCodes, evaluation.reasonCodes);
          this.activeEmergency = {
            ...current,
            reasonCodes: mergedReasons,
            triggerSignature: makeTriggerSignature(mergedReasons),
            stateSummaryHash: snapshot.stateSummaryHash ?? current.stateSummaryHash,
          };
          action = "emergency_updated";
        }
      }
    } else if (this.mode === "NORMAL") {
      action = worldSessionChanged ? "session_reset" : "stay_normal";
    } else {
      // 威胁解除：必须经过连续 recoveryConfirmTicks 次采样确认后才安全出栈恢复
      if (tickAdvanced) {
        this.recoveryStableCount += 1;
      }

      if (this.recoveryStableCount < this.config.recoveryConfirmTicks) {
        this.mode = "RECOVERING";
        action = "recovering";
      } else {
        const candidate = this.suspendedStack.pop() ?? null;
        this.activeEmergency = null;
        this.recoveryStableCount = 0;
        this.mode = "NORMAL";

        if (candidate !== null && candidate.worldSessionId !== snapshot.worldSessionId) {
          // 二次防线：若出现跨会话脏帧，拒绝恢复并清空栈
          clearedSuspendedCount += this.suspendedStack.length + 1;
          this.suspendedStack = [];
          recalibrationReasons.push("world_session_changed");
          restoredTask = null;
          action = "session_reset";
        } else {
          restoredTask = candidate;
          if (
            restoredTask !== null &&
            snapshot.stateSummaryHash !== undefined &&
            snapshot.stateSummaryHash !== restoredTask.stateSummaryHash
          ) {
            recalibrationReasons.push("state_summary_changed");
          }
          action = "recovered_to_normal";
        }
      }
    }

    const recalibrationRequired = recalibrationReasons.length > 0;
    return {
      action,
      mode: this.mode,
      previousMode,
      evaluation: cloneEvaluation(evaluation),
      stackDepth: this.suspendedStack.length,
      activeEmergency: this.getActiveEmergency(),
      restoredTask: restoredTask === null ? null : cloneSuspendedFrame(restoredTask),
      recoveryStableCount: this.recoveryStableCount,
      recoveryConfirmTicks: this.config.recoveryConfirmTicks,
      recalibrationRequired,
      needsRecalibration: recalibrationRequired,
      reason: recalibrationReasons[0] ?? null,
      recalibrationReasons,
      stackEvicted,
      clearedSuspendedCount,
    };
  }

  private topFrame(): SuspendedTaskFrame | undefined {
    return this.suspendedStack[this.suspendedStack.length - 1];
  }

  private pushFrame(frame: SuspendedTaskFrame): boolean {
    let evicted = false;
    while (this.suspendedStack.length >= this.config.maxStackDepth) {
      this.suspendedStack.shift();
      this.evictedFrameCount += 1;
      evicted = true;
    }
    this.suspendedStack.push(frame);
    return evicted;
  }

  private frameFromActiveTask(
    task: ActiveTaskContext,
    evaluation: ThreatEvaluation,
    snapshot: ThreatSnapshot,
  ): SuspendedTaskFrame {
    const severity: Exclude<ThreatSeverity, "none"> =
      evaluation.severity === "none" ? "warning" : evaluation.severity;
    const frame: SuspendedTaskFrame = {
      taskId: task.taskId,
      goal: cloneGoal(task.goal),
      step: task.step,
      worldSessionId: task.worldSessionId,
      stateSummaryHash: task.stateSummaryHash,
      suspendedAt: resolveTimestamp(snapshot),
      suspendedBySeverity: severity,
      triggerReasonCodes: [...evaluation.reasonCodes],
      triggerSignature: evaluation.triggerSignature,
    };
    if (task.metadata !== undefined) frame.metadata = cloneMetadata(task.metadata);
    return frame;
  }

  private frameFromEmergency(
    emergency: EmergencyTaskContext,
    evaluation: ThreatEvaluation,
    snapshot: ThreatSnapshot,
  ): SuspendedTaskFrame {
    const severity: Exclude<ThreatSeverity, "none"> =
      evaluation.severity === "none" ? "warning" : evaluation.severity;
    return {
      taskId: emergency.taskId,
      goal: cloneGoal(emergency.goal),
      step: emergency.step,
      worldSessionId: emergency.worldSessionId,
      stateSummaryHash:
        emergency.stateSummaryHash ?? snapshot.stateSummaryHash ?? "unknown",
      suspendedAt: resolveTimestamp(snapshot),
      suspendedBySeverity: severity,
      triggerReasonCodes: [...evaluation.reasonCodes],
      triggerSignature: evaluation.triggerSignature,
    };
  }
}

function mergeReasonCodes(
  existing: readonly ThreatReasonCode[],
  incoming: readonly ThreatReasonCode[],
): ThreatReasonCode[] {
  const merged = [...existing];
  for (const code of incoming) {
    addReason(merged, code);
  }
  return merged;
}

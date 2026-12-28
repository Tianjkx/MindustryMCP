import { TOOL_PROFILE_NAMES, type ToolProfileName } from "./toolProfiles.js";

/** 技能生命周期快照结构版本号。 */
export const SKILL_LIFECYCLE_SCHEMA_VERSION = 1 as const;

/** 技能 5 个标准生命周期状态（严格对齐 MindustryAgent/AGENTS.md 第 7 节）。 */
export const SKILL_STATES = [
  "candidate",
  "verified",
  "formal",
  "needs_revision",
  "deprecated",
] as const;

/** 技能生命周期状态类型。 */
export type SkillState = (typeof SKILL_STATES)[number];

/** 证据来源类别（对齐 MindustryAgent/AGENTS.md 第 10 节）。 */
export const SKILL_EVIDENCE_SOURCES = [
  "teaching_practice",
  "independent_repro",
  "novel_env",
  "cross_session",
] as const;

/** 证据来源类型。 */
export type SkillEvidenceSource = (typeof SKILL_EVIDENCE_SOURCES)[number];

/** 客观验收结论。 */
export const SKILL_EVIDENCE_OUTCOMES = ["ACCEPTED", "FAILED", "UNKNOWN"] as const;

/** 客观验收结论类型。 */
export type SkillEvidenceOutcome = (typeof SKILL_EVIDENCE_OUTCOMES)[number];

/** 技能生命周期操作/门禁拒绝原因码。 */
export type SkillLifecycleErrorCode =
  | "INVALID_INPUT"
  | "SKILL_NOT_FOUND"
  | "DUPLICATE_SKILL_ID"
  | "DUPLICATE_EVIDENCE_ID"
  | "GOD_MODE_EVIDENCE_FORBIDDEN"
  | "TOOL_PROFILE_MISMATCH"
  | "INVALID_TRANSITION"
  | "TERMINAL_STATE_IMMUTABLE"
  | "MISSING_INDEPENDENT_REPRO"
  | "INSUFFICIENT_DISTINCT_TERRAINS"
  | "MISSING_CROSS_SESSION_BLIND_TEST"
  | "CROSS_SESSION_SAME_SESSION"
  | "COUNTEREXAMPLE_REQUIRED"
  | "SUPERSEDED_BY_REQUIRED";

/** 单条技能验证/复现证据。 */
export interface SkillEvidence {
  evidenceId: string;
  source: SkillEvidenceSource;
  toolProfile: ToolProfileName;
  outcome: SkillEvidenceOutcome;
  humanGuided: boolean;
  godMode: boolean;
  /** 地图/扇区唯一标识（用于区分不同地形）。 */
  mapKey: string;
  /** 可选地形/形状拓扑键（用于区分同图不同地形或结构形状）。 */
  topologyKey?: string;
  /** 产生证据的世界会话 ID。 */
  worldSessionId: string;
  /** 可选运行会话 ID（缺省回退至 worldSessionId）。 */
  sessionId?: string;
  recordedAt: string;
  summary?: string;
}

/** 单次技能状态跃迁审计记录。 */
export interface SkillTransitionRecord {
  from: SkillState;
  to: SkillState;
  reason: string;
  at: string;
  counterexampleId: string | null;
  supersededBy: string | null;
}

/** 技能生命周期实体记录。 */
export interface SkillRecord {
  skillId: string;
  title: string;
  toolProfile: ToolProfileName;
  state: SkillState;
  /** 技能创建来源会话 ID（用于辅助判定跨会话盲测是否真正来自新会话）。 */
  originSessionId: string | null;
  /** 进入 needs_revision 状态时必须绑定的反例 ID。 */
  counterexampleId: string | null;
  /** 进入 deprecated 状态时必须绑定的替代技能 ID 或废弃说明标识。 */
  supersededBy: string | null;
  /** 当前验证周期起始证据索引（从 needs_revision 退回 candidate 时推进，避免复用旧证据）。 */
  evidenceEpochStart: number;
  evidences: SkillEvidence[];
  history: SkillTransitionRecord[];
  createdAt: string;
  updatedAt: string;
}

/** 注册新候选技能的输入。 */
export interface RegisterSkillInput {
  skillId: string;
  title: string;
  toolProfile: ToolProfileName;
  originSessionId?: string | null;
  createdAt?: string;
}

/** 执行技能状态跃迁的选项。 */
export interface SkillTransitionOptions {
  reason?: string;
  at?: string;
  /** 跃迁至 needs_revision 时必填。 */
  counterexampleId?: string;
  /** 跃迁至 deprecated 时必填。 */
  supersededBy?: string;
}

/** 升格门禁纯函数评估结果。 */
export interface PromotionCheckResult {
  eligible: boolean;
  reasonCode: SkillLifecycleErrorCode | null;
  message: string | null;
  qualifiedEvidenceIds: string[];
  distinctTerrainKeys: string[];
  crossSessionEvidenceIds: string[];
}

/** 技能注册/证据追加/状态跃迁统一操作结果。 */
export interface SkillOperationResult {
  ok: boolean;
  skill: SkillRecord | null;
  errorCode: SkillLifecycleErrorCode | null;
  message: string | null;
}

/** SkillLifecycleManager 可序列化快照。 */
export interface SkillLifecycleSnapshot {
  schemaVersion: typeof SKILL_LIFECYCLE_SCHEMA_VERSION;
  skills: SkillRecord[];
}

/** 快照解析结果联合体。 */
export type ParseSkillLifecycleSnapshotResult =
  | { ok: true; snapshot: SkillLifecycleSnapshot }
  | { ok: false; reason: string };

const VALID_STATE_SET: ReadonlySet<string> = new Set<string>(SKILL_STATES);
const VALID_SOURCE_SET: ReadonlySet<string> = new Set<string>(SKILL_EVIDENCE_SOURCES);
const VALID_OUTCOME_SET: ReadonlySet<string> = new Set<string>(SKILL_EVIDENCE_OUTCOMES);
const VALID_PROFILE_SET: ReadonlySet<string> = new Set<string>(TOOL_PROFILE_NAMES);

/**
 * 严格状态跃迁矩阵：
 * - candidate 仅可升至 verified（禁止跳级直达 formal）
 * - verified 可升至 formal
 * - needs_revision 修订后必须先退回 candidate 重新验证，严禁靠旧证据跳回 verified/formal
 * - deprecated 为终态，不可逆转
 */
const ALLOWED_TRANSITIONS: Readonly<Record<SkillState, ReadonlyArray<SkillState>>> = {
  candidate: ["verified", "needs_revision", "deprecated"],
  verified: ["formal", "needs_revision", "deprecated"],
  formal: ["needs_revision", "deprecated"],
  needs_revision: ["candidate", "deprecated"],
  deprecated: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function resolveTimestamp(at?: string): string {
  return isNonEmptyString(at) ? at.trim() : new Date().toISOString();
}

function makeTerrainKey(evidence: Pick<SkillEvidence, "mapKey" | "topologyKey">): string {
  const mapPart = evidence.mapKey.trim();
  const topologyPart = evidence.topologyKey?.trim() ?? "";
  return `${mapPart}::${topologyPart}`;
}

function effectiveSessionId(evidence: Pick<SkillEvidence, "worldSessionId" | "sessionId">): string {
  return (evidence.sessionId?.trim() || evidence.worldSessionId.trim());
}

/** 判定两条证据（或证据与创建会话）是否处于不同会话。 */
function isDifferentSession(
  a: Pick<SkillEvidence, "worldSessionId" | "sessionId">,
  b: Pick<SkillEvidence, "worldSessionId" | "sessionId">,
): boolean {
  return (
    a.worldSessionId.trim() !== b.worldSessionId.trim() ||
    effectiveSessionId(a) !== effectiveSessionId(b)
  );
}

function cloneEvidence(evidence: SkillEvidence): SkillEvidence {
  const out: SkillEvidence = {
    evidenceId: evidence.evidenceId,
    source: evidence.source,
    toolProfile: evidence.toolProfile,
    outcome: evidence.outcome,
    humanGuided: evidence.humanGuided,
    godMode: evidence.godMode,
    mapKey: evidence.mapKey,
    worldSessionId: evidence.worldSessionId,
    recordedAt: evidence.recordedAt,
  };
  if (evidence.topologyKey !== undefined) out.topologyKey = evidence.topologyKey;
  if (evidence.sessionId !== undefined) out.sessionId = evidence.sessionId;
  if (evidence.summary !== undefined) out.summary = evidence.summary;
  return out;
}

function cloneTransitionRecord(record: SkillTransitionRecord): SkillTransitionRecord {
  return {
    from: record.from,
    to: record.to,
    reason: record.reason,
    at: record.at,
    counterexampleId: record.counterexampleId,
    supersededBy: record.supersededBy,
  };
}

function cloneSkill(record: SkillRecord): SkillRecord {
  return {
    skillId: record.skillId,
    title: record.title,
    toolProfile: record.toolProfile,
    state: record.state,
    originSessionId: record.originSessionId,
    counterexampleId: record.counterexampleId,
    supersededBy: record.supersededBy,
    evidenceEpochStart: record.evidenceEpochStart,
    evidences: record.evidences.map(cloneEvidence),
    history: record.history.map(cloneTransitionRecord),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function isValidToolProfile(value: unknown): value is ToolProfileName {
  return typeof value === "string" && VALID_PROFILE_SET.has(value);
}

/** 校验给定字符串是否为 5 个标准技能状态之一。 */
export function isValidSkillState(value: unknown): value is SkillState {
  return typeof value === "string" && VALID_STATE_SET.has(value);
}

function isValidSkillEvidence(value: unknown): value is SkillEvidence {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value.evidenceId)) return false;
  if (typeof value.source !== "string" || !VALID_SOURCE_SET.has(value.source)) return false;
  if (!isValidToolProfile(value.toolProfile)) return false;
  if (typeof value.outcome !== "string" || !VALID_OUTCOME_SET.has(value.outcome)) return false;
  if (typeof value.humanGuided !== "boolean") return false;
  if (typeof value.godMode !== "boolean") return false;
  if (!isNonEmptyString(value.mapKey)) return false;
  if (value.topologyKey !== undefined && !isNonEmptyString(value.topologyKey)) return false;
  if (!isNonEmptyString(value.worldSessionId)) return false;
  if (value.sessionId !== undefined && !isNonEmptyString(value.sessionId)) return false;
  if (!isNonEmptyString(value.recordedAt)) return false;
  if (value.summary !== undefined && typeof value.summary !== "string") return false;
  return true;
}

function isValidTransitionRecord(value: unknown): value is SkillTransitionRecord {
  return (
    isPlainObject(value) &&
    isValidSkillState(value.from) &&
    isValidSkillState(value.to) &&
    isNonEmptyString(value.reason) &&
    isNonEmptyString(value.at) &&
    (value.counterexampleId === null || isNonEmptyString(value.counterexampleId)) &&
    (value.supersededBy === null || isNonEmptyString(value.supersededBy))
  );
}

/**
 * 筛选某技能在当前验证周期内、同 toolProfile、非 godMode、非人类指导、客观 ACCEPTED 的非教学合格证据。
 * 即使调用方绕过 recordEvidence 直接传数组，也会在此处执行二次硬过滤。
 */
function filterQualifiedIndependentEvidences(
  evidences: readonly SkillEvidence[],
  toolProfile: ToolProfileName,
  epochStart = 0,
): SkillEvidence[] {
  const slice = epochStart > 0 ? evidences.slice(epochStart) : evidences;
  return slice.filter(
    (ev) =>
      ev.toolProfile === toolProfile &&
      ev.godMode === false &&
      ev.humanGuided === false &&
      ev.outcome === "ACCEPTED" &&
      ev.source !== "teaching_practice",
  );
}

/**
 * 纯函数门禁：评估是否满足 candidate -> verified。
 * 要求至少 1 次同 toolProfile、无人类指导、非 godMode、客观 ACCEPTED 的 independent_repro 证据。
 */
export function evaluateVerifiedPromotion(
  evidences: readonly SkillEvidence[],
  toolProfile: ToolProfileName,
  epochStart = 0,
): PromotionCheckResult {
  const qualified = filterQualifiedIndependentEvidences(evidences, toolProfile, epochStart).filter(
    (ev) => ev.source === "independent_repro",
  );
  const distinctTerrainKeys = [...new Set(qualified.map(makeTerrainKey))];

  if (qualified.length < 1) {
    return {
      eligible: false,
      reasonCode: "MISSING_INDEPENDENT_REPRO",
      message: `升格 verified 失败：至少需要 1 次同 toolProfile (${toolProfile})、无人类指导、非 godMode、客观 ACCEPTED 的 independent_repro 证据`,
      qualifiedEvidenceIds: [],
      distinctTerrainKeys: [],
      crossSessionEvidenceIds: [],
    };
  }

  return {
    eligible: true,
    reasonCode: null,
    message: null,
    qualifiedEvidenceIds: qualified.map((ev) => ev.evidenceId),
    distinctTerrainKeys,
    crossSessionEvidenceIds: [],
  };
}

/**
 * 纯函数门禁：评估是否满足 verified -> formal。
 * 要求：
 * 1. 至少 2 个不同地形/形状（mapKey / topologyKey）的同 toolProfile 合格非教学验收证据；
 * 2. 至少包含 1 次新会话盲测（source="cross_session"，且与另一条合格证据或 originSessionId 会话不同）。
 */
export function evaluateFormalPromotion(
  evidences: readonly SkillEvidence[],
  toolProfile: ToolProfileName,
  originSessionId: string | null = null,
  epochStart = 0,
): PromotionCheckResult {
  const qualified = filterQualifiedIndependentEvidences(evidences, toolProfile, epochStart);
  const distinctTerrainKeys = [...new Set(qualified.map(makeTerrainKey))];
  const crossCandidates = qualified.filter((ev) => ev.source === "cross_session");

  if (distinctTerrainKeys.length < 2) {
    return {
      eligible: false,
      reasonCode: "INSUFFICIENT_DISTINCT_TERRAINS",
      message: `升格 formal 失败：当前仅覆盖 ${distinctTerrainKeys.length} 个不同地形/形状（mapKey/topologyKey），至少需要 2 个`,
      qualifiedEvidenceIds: qualified.map((ev) => ev.evidenceId),
      distinctTerrainKeys,
      crossSessionEvidenceIds: crossCandidates.map((ev) => ev.evidenceId),
    };
  }

  if (crossCandidates.length < 1) {
    return {
      eligible: false,
      reasonCode: "MISSING_CROSS_SESSION_BLIND_TEST",
      message: "升格 formal 失败：至少需要 1 次新会话盲测证据（source=\"cross_session\"）",
      qualifiedEvidenceIds: qualified.map((ev) => ev.evidenceId),
      distinctTerrainKeys,
      crossSessionEvidenceIds: [],
    };
  }

  // 确认至少存在 1 条 cross_session 证据真正来自不同会话（相对其他合格证据或技能创建会话）
  const normalizedOrigin = isNonEmptyString(originSessionId) ? originSessionId.trim() : null;
  const verifiedBlind = crossCandidates.filter((blind) => {
    const differsFromOtherEvidence = qualified.some(
      (other) => other.evidenceId !== blind.evidenceId && isDifferentSession(blind, other),
    );
    if (!differsFromOtherEvidence) return false;
    if (normalizedOrigin !== null) {
      return (
        blind.worldSessionId.trim() !== normalizedOrigin &&
        effectiveSessionId(blind) !== normalizedOrigin
      );
    }
    return true;
  });

  if (verifiedBlind.length < 1) {
    return {
      eligible: false,
      reasonCode: "CROSS_SESSION_SAME_SESSION",
      message: "升格 formal 失败：cross_session 证据与现有验证/创建会话相同，不属于有效新会话盲测",
      qualifiedEvidenceIds: qualified.map((ev) => ev.evidenceId),
      distinctTerrainKeys,
      crossSessionEvidenceIds: [],
    };
  }

  return {
    eligible: true,
    reasonCode: null,
    message: null,
    qualifiedEvidenceIds: qualified.map((ev) => ev.evidenceId),
    distinctTerrainKeys,
    crossSessionEvidenceIds: verifiedBlind.map((ev) => ev.evidenceId),
  };
}

/** 校验并解析 SkillLifecycleManager 快照（含反作弊与门禁完整性校验）。 */
export function parseSkillLifecycleSnapshot(raw: unknown): ParseSkillLifecycleSnapshotResult {
  if (!isPlainObject(raw)) {
    return { ok: false, reason: "快照根节点必须是普通 JSON 对象" };
  }
  if (raw.schemaVersion !== SKILL_LIFECYCLE_SCHEMA_VERSION) {
    return { ok: false, reason: `不支持的快照版本: ${String(raw.schemaVersion)}` };
  }
  if (!Array.isArray(raw.skills)) {
    return { ok: false, reason: "skills 必须是数组" };
  }

  const seenSkillIds = new Set<string>();
  const skills: SkillRecord[] = [];
  for (let i = 0; i < raw.skills.length; i++) {
    const entry = raw.skills[i];
    if (!isPlainObject(entry)) {
      return { ok: false, reason: `skills[${i}] 必须是普通对象` };
    }
    const rawSkillId = entry.skillId;
    if (!isNonEmptyString(rawSkillId)) {
      return { ok: false, reason: `skills[${i}].skillId 不能为空` };
    }
    if (seenSkillIds.has(rawSkillId)) {
      return { ok: false, reason: `skills 存在重复 skillId: ${rawSkillId}` };
    }
    seenSkillIds.add(rawSkillId);

    const rawTitle = entry.title;
    if (!isNonEmptyString(rawTitle)) {
      return { ok: false, reason: `skills[${i}].title 不能为空` };
    }
    const rawToolProfile = entry.toolProfile;
    if (!isValidToolProfile(rawToolProfile)) {
      return { ok: false, reason: `skills[${i}].toolProfile 非法: ${String(rawToolProfile)}` };
    }
    const toolProfile: ToolProfileName = rawToolProfile;

    const rawState = entry.state;
    if (!isValidSkillState(rawState)) {
      return { ok: false, reason: `skills[${i}].state 非法: ${String(rawState)}` };
    }
    const state: SkillState = rawState;

    const rawOriginSessionId = entry.originSessionId;
    let originSessionId: string | null = null;
    if (rawOriginSessionId !== null) {
      if (!isNonEmptyString(rawOriginSessionId)) {
        return { ok: false, reason: `skills[${i}].originSessionId 格式无效` };
      }
      originSessionId = rawOriginSessionId;
    }

    const rawCounterexampleId = entry.counterexampleId;
    let counterexampleId: string | null = null;
    if (rawCounterexampleId !== null) {
      if (!isNonEmptyString(rawCounterexampleId)) {
        return { ok: false, reason: `skills[${i}].counterexampleId 格式无效` };
      }
      counterexampleId = rawCounterexampleId;
    }

    const rawSupersededBy = entry.supersededBy;
    let supersededBy: string | null = null;
    if (rawSupersededBy !== null) {
      if (!isNonEmptyString(rawSupersededBy)) {
        return { ok: false, reason: `skills[${i}].supersededBy 格式无效` };
      }
      supersededBy = rawSupersededBy;
    }

    if (state === "needs_revision" && counterexampleId === null) {
      return { ok: false, reason: `skills[${i}] 处于 needs_revision 态但缺少 counterexampleId` };
    }
    if (state === "deprecated" && supersededBy === null) {
      return { ok: false, reason: `skills[${i}] 处于 deprecated 态但缺少 supersededBy` };
    }

    const rawEvidences = entry.evidences;
    if (!Array.isArray(rawEvidences)) {
      return { ok: false, reason: `skills[${i}].evidences 必须是数组` };
    }
    const seenEvidenceIds = new Set<string>();
    const evidences: SkillEvidence[] = [];
    for (let j = 0; j < rawEvidences.length; j++) {
      const ev: unknown = rawEvidences[j];
      if (!isValidSkillEvidence(ev)) {
        return { ok: false, reason: `skills[${i}].evidences[${j}] 格式无效` };
      }
      if (seenEvidenceIds.has(ev.evidenceId)) {
        return { ok: false, reason: `skills[${i}].evidences 存在重复 evidenceId: ${ev.evidenceId}` };
      }
      seenEvidenceIds.add(ev.evidenceId);
      evidences.push(cloneEvidence(ev));
    }

    const rawEpochStart = entry.evidenceEpochStart;
    if (!isNonNegativeInteger(rawEpochStart) || rawEpochStart > evidences.length) {
      return { ok: false, reason: `skills[${i}].evidenceEpochStart 超出范围` };
    }

    const rawHistory = entry.history;
    if (!Array.isArray(rawHistory) || !rawHistory.every(isValidTransitionRecord)) {
      return { ok: false, reason: `skills[${i}].history 格式无效` };
    }
    const rawCreatedAt = entry.createdAt;
    const rawUpdatedAt = entry.updatedAt;
    if (!isNonEmptyString(rawCreatedAt) || !isNonEmptyString(rawUpdatedAt)) {
      return { ok: false, reason: `skills[${i}] 时间戳不能为空` };
    }

    // 反序列化门禁复核：防止篡改 JSON 伪造 verified / formal 状态
    if (state === "verified") {
      const check = evaluateVerifiedPromotion(evidences, toolProfile, rawEpochStart);
      if (!check.eligible) {
        return { ok: false, reason: `skills[${i}] 处于 verified 态但证据不足: ${check.message}` };
      }
    } else if (state === "formal") {
      const check = evaluateFormalPromotion(
        evidences,
        toolProfile,
        originSessionId,
        rawEpochStart,
      );
      if (!check.eligible) {
        return { ok: false, reason: `skills[${i}] 处于 formal 态但证据不足: ${check.message}` };
      }
    }

    skills.push({
      skillId: rawSkillId,
      title: rawTitle,
      toolProfile,
      state,
      originSessionId,
      counterexampleId,
      supersededBy,
      evidenceEpochStart: rawEpochStart,
      evidences,
      history: rawHistory.map(cloneTransitionRecord),
      createdAt: rawCreatedAt,
      updatedAt: rawUpdatedAt,
    });
  }

  return {
    ok: true,
    snapshot: {
      schemaVersion: SKILL_LIFECYCLE_SCHEMA_VERSION,
      skills,
    },
  };
}

function fail(
  errorCode: SkillLifecycleErrorCode,
  message: string,
  skill: SkillRecord | null = null,
): SkillOperationResult {
  return {
    ok: false,
    skill: skill === null ? null : cloneSkill(skill),
    errorCode,
    message,
  };
}

/**
 * 技能生命周期与升格门禁管理器（零入口副作用）。
 * 严格对齐 MindustryAgent/AGENTS.md 第 7 节，严禁跨轨道混算、人类指导跳级与 godMode 证据。
 */
export class SkillLifecycleManager {
  private readonly skills: Map<string, SkillRecord>;

  constructor() {
    this.skills = new Map<string, SkillRecord>();
  }

  /** 从经过严格校验的快照恢复管理器实例。 */
  static fromSnapshot(raw: unknown): SkillLifecycleManager {
    const parsed = parseSkillLifecycleSnapshot(raw);
    if (!parsed.ok) {
      throw new Error(`[INVALID_SKILL_LIFECYCLE_SNAPSHOT] ${parsed.reason}`);
    }
    const manager = new SkillLifecycleManager();
    for (const skill of parsed.snapshot.skills) {
      manager.skills.set(skill.skillId, cloneSkill(skill));
    }
    return manager;
  }

  /** 注册一条新的 candidate 候选技能。 */
  registerSkill(input: RegisterSkillInput): SkillOperationResult {
    if (!isRecord(input)) {
      return fail("INVALID_INPUT", "技能注册输入必须是对象");
    }
    if (!isNonEmptyString(input.skillId)) {
      return fail("INVALID_INPUT", "skillId 不能为空");
    }
    const skillId = input.skillId.trim();
    if (this.skills.has(skillId)) {
      return fail("DUPLICATE_SKILL_ID", `技能 ID 已存在: ${skillId}`);
    }
    if (!isNonEmptyString(input.title)) {
      return fail("INVALID_INPUT", "title 不能为空");
    }
    if (!isValidToolProfile(input.toolProfile)) {
      return fail(
        "INVALID_INPUT",
        `非法 toolProfile "${String(input.toolProfile)}"，仅允许 ${TOOL_PROFILE_NAMES.join(" | ")}`,
      );
    }

    let originSessionId: string | null = null;
    if (input.originSessionId !== undefined && input.originSessionId !== null) {
      if (!isNonEmptyString(input.originSessionId)) {
        return fail("INVALID_INPUT", "originSessionId 若提供则必须为非空字符串");
      }
      originSessionId = input.originSessionId.trim();
    }

    const now = resolveTimestamp(input.createdAt);
    const record: SkillRecord = {
      skillId,
      title: input.title.trim(),
      toolProfile: input.toolProfile,
      state: "candidate",
      originSessionId,
      counterexampleId: null,
      supersededBy: null,
      evidenceEpochStart: 0,
      evidences: [],
      history: [],
      createdAt: now,
      updatedAt: now,
    };
    this.skills.set(skillId, record);
    return { ok: true, skill: cloneSkill(record), errorCode: null, message: null };
  }

  /** 读取单条技能只读副本。 */
  getSkill(skillId: string): SkillRecord | null {
    const skill = this.skills.get(skillId);
    return skill === undefined ? null : cloneSkill(skill);
  }

  /** 返回所有技能只读副本列表。 */
  listSkills(): SkillRecord[] {
    return [...this.skills.values()].map(cloneSkill);
  }

  /**
   * 为技能追加一条验证/复现证据。
   * 硬拒绝 godMode=true 证据与跨 toolProfile 证据，严禁混算污染。
   */
  recordEvidence(skillId: string, evidence: SkillEvidence): SkillOperationResult {
    const skill = this.skills.get(skillId);
    if (skill === undefined) {
      return fail("SKILL_NOT_FOUND", `未找到技能: ${skillId}`);
    }
    if (!isValidSkillEvidence(evidence)) {
      return fail("INVALID_INPUT", "证据字段格式无效", skill);
    }
    if (evidence.godMode === true) {
      return fail(
        "GOD_MODE_EVIDENCE_FORBIDDEN",
        "严禁使用 godMode=true 证据记录或升格技能",
        skill,
      );
    }
    if (evidence.toolProfile !== skill.toolProfile) {
      return fail(
        "TOOL_PROFILE_MISMATCH",
        `严禁跨 toolProfile 混算证据：技能轨道为 ${skill.toolProfile}，证据轨道为 ${evidence.toolProfile}`,
        skill,
      );
    }
    const normalizedId = evidence.evidenceId.trim();
    if (skill.evidences.some((item) => item.evidenceId === normalizedId)) {
      return fail("DUPLICATE_EVIDENCE_ID", `证据 ID 已存在: ${normalizedId}`, skill);
    }

    const stored: SkillEvidence = cloneEvidence({
      ...evidence,
      evidenceId: normalizedId,
      mapKey: evidence.mapKey.trim(),
      worldSessionId: evidence.worldSessionId.trim(),
      recordedAt: evidence.recordedAt.trim(),
    });
    if (evidence.topologyKey !== undefined) stored.topologyKey = evidence.topologyKey.trim();
    if (evidence.sessionId !== undefined) stored.sessionId = evidence.sessionId.trim();

    skill.evidences.push(stored);
    skill.updatedAt = stored.recordedAt;
    return { ok: true, skill: cloneSkill(skill), errorCode: null, message: null };
  }

  /** 评估并执行技能状态跃迁，所有门禁不满足时保持原状态不变。 */
  transition(
    skillId: string,
    target: SkillState,
    options: SkillTransitionOptions = {},
  ): SkillOperationResult {
    const skill = this.skills.get(skillId);
    if (skill === undefined) {
      return fail("SKILL_NOT_FOUND", `未找到技能: ${skillId}`);
    }
    if (!isValidSkillState(target)) {
      return fail("INVALID_INPUT", `非法目标状态: ${String(target)}`, skill);
    }
    if (skill.state === "deprecated") {
      return fail("TERMINAL_STATE_IMMUTABLE", "技能已废弃（deprecated），终态不可变更", skill);
    }

    const allowed = ALLOWED_TRANSITIONS[skill.state];
    if (!allowed.includes(target)) {
      return fail(
        "INVALID_TRANSITION",
        `不允许从 ${skill.state} 跃迁到 ${target}`,
        skill,
      );
    }

    let counterexampleId: string | null = null;
    let supersededBy: string | null = null;

    if (target === "verified") {
      const check = evaluateVerifiedPromotion(
        skill.evidences,
        skill.toolProfile,
        skill.evidenceEpochStart,
      );
      if (!check.eligible) {
        return fail(check.reasonCode ?? "MISSING_INDEPENDENT_REPRO", check.message ?? "升格被拒", skill);
      }
    } else if (target === "formal") {
      const check = evaluateFormalPromotion(
        skill.evidences,
        skill.toolProfile,
        skill.originSessionId,
        skill.evidenceEpochStart,
      );
      if (!check.eligible) {
        return fail(
          check.reasonCode ?? "MISSING_CROSS_SESSION_BLIND_TEST",
          check.message ?? "升格被拒",
          skill,
        );
      }
    } else if (target === "needs_revision") {
      if (!isNonEmptyString(options.counterexampleId)) {
        return fail("COUNTEREXAMPLE_REQUIRED", "跃迁至 needs_revision 必须提供非空 counterexampleId", skill);
      }
      counterexampleId = options.counterexampleId.trim();
    } else if (target === "deprecated") {
      if (!isNonEmptyString(options.supersededBy)) {
        return fail("SUPERSEDED_BY_REQUIRED", "跃迁至 deprecated 必须提供非空 supersededBy", skill);
      }
      supersededBy = options.supersededBy.trim();
    }

    const from = skill.state;
    const at = resolveTimestamp(options.at);
    const reason = isNonEmptyString(options.reason) ? options.reason.trim() : `${from}->${target}`;

    // 从 needs_revision 退回 candidate 时开启新验证周期，防止旧证据直接绕过重新验证
    if (from === "needs_revision" && target === "candidate") {
      skill.evidenceEpochStart = skill.evidences.length;
      skill.counterexampleId = null;
    } else if (target === "needs_revision") {
      skill.counterexampleId = counterexampleId;
    } else if (target === "deprecated") {
      skill.supersededBy = supersededBy;
    }

    skill.state = target;
    skill.updatedAt = at;
    skill.history.push({
      from,
      to: target,
      reason,
      at,
      counterexampleId,
      supersededBy,
    });

    return { ok: true, skill: cloneSkill(skill), errorCode: null, message: null };
  }

  /** 导出可无损序列化为 JSON 的深拷贝快照。 */
  toSnapshot(): SkillLifecycleSnapshot {
    return {
      schemaVersion: SKILL_LIFECYCLE_SCHEMA_VERSION,
      skills: [...this.skills.values()].map(cloneSkill),
    };
  }
}

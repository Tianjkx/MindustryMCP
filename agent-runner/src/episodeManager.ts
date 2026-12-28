import { TOOL_PROFILE_NAMES, type ToolProfileName } from "./toolProfiles.js";

/** Episode 管理器快照结构版本号。 */
export const EPISODE_MANAGER_SCHEMA_VERSION = 1 as const;

/**
 * 合法的反思触发原因枚举（严格对齐 MindustryAgent/AGENTS.md 第 3 节）。
 * 普通步进与常规工具调用一律不得触发反思。
 */
export const EPISODE_TRIGGERS = [
  "objective_acceptance",
  "failure",
  "emergency_event",
  "human_correction",
  "wave_or_sector_end",
] as const;

/** 合法的反思触发原因类型。 */
export type EpisodeTrigger = (typeof EPISODE_TRIGGERS)[number];

/** 触发反思被节流或校验拒绝的原因码。 */
export type EpisodeRejectReasonCode =
  | "INVALID_TRIGGER"
  | "INVALID_INPUT"
  | "DUPLICATE_EPISODE_ID"
  | "SESSION_LIMIT_REACHED"
  | "TRIGGER_LIMIT_REACHED"
  | "COOLDOWN_ACTIVE";

/** 每类触发的冷却配置（单位：毫秒）。 */
export type EpisodeCooldownMap = Partial<Record<EpisodeTrigger, number>>;

/** 每类触发的单局最大数量上限配置。 */
export type EpisodeTriggerLimitMap = Partial<Record<EpisodeTrigger, number>>;

/** EpisodeManager 构造与运行时节流配置。 */
export interface EpisodeManagerConfig {
  /** 单个 worldSessionId 内允许记录的最大反思条数。 */
  maxEpisodesPerSession: number;
  /** 未单独指定某触发类别时的默认冷却间隔（毫秒）。 */
  defaultCooldownMs: number;
  /** 按触发类别覆写的冷却间隔（毫秒）。 */
  cooldownMsByTrigger: Record<EpisodeTrigger, number>;
  /** 按触发类别限制的单局最大反思数（未配置表示仅受全局上限约束）。 */
  maxPerTrigger: EpisodeTriggerLimitMap;
}

/** 构造 EpisodeManager 时可选覆盖的输入参数。 */
export interface EpisodeManagerOptions {
  maxEpisodesPerSession?: number;
  defaultCooldownMs?: number;
  cooldownMsByTrigger?: EpisodeCooldownMap;
  maxPerTrigger?: EpisodeTriggerLimitMap;
}

/** 单条 Episode 反思记录。 */
export interface EpisodeRecord {
  schemaVersion: typeof EPISODE_MANAGER_SCHEMA_VERSION;
  episodeId: string;
  worldSessionId: string;
  toolProfile: ToolProfileName;
  trigger: EpisodeTrigger;
  summary: string;
  linkedGoalId: string | null;
  createdAt: string;
}

/** 申请记录一次反思的输入载荷（trigger 保留 string 以支持运行时拦截普通步进）。 */
export interface RecordEpisodeInput {
  episodeId?: string;
  worldSessionId: string;
  toolProfile: ToolProfileName;
  trigger: string;
  summary: string;
  linkedGoalId?: string | null;
  createdAt?: string;
  /** 显式毫秒时间戳（用于确定性测试与节流计算）；未提供时解析 createdAt 或回退当前时间。 */
  nowMs?: number;
}

/** 反思记录尝试的结果联合体。 */
export type RecordEpisodeResult =
  | {
      accepted: true;
      record: EpisodeRecord;
      reasonCode: null;
      message: null;
      retryAfterMs: 0;
    }
  | {
      accepted: false;
      record: null;
      reasonCode: EpisodeRejectReasonCode;
      message: string;
      retryAfterMs: number;
    };

/** EpisodeManager 可序列化快照。 */
export interface EpisodeManagerSnapshot {
  schemaVersion: typeof EPISODE_MANAGER_SCHEMA_VERSION;
  config: EpisodeManagerConfig;
  episodes: EpisodeRecord[];
  /** key 格式为 `${worldSessionId}\u0000${trigger}`，记录该会话该类触发上次成功时间（ms）。 */
  lastTriggeredAtMs: Record<string, number>;
  nextSequence: number;
}

/** 快照解析结果联合体。 */
export type ParseEpisodeSnapshotResult =
  | { ok: true; snapshot: EpisodeManagerSnapshot }
  | { ok: false; reason: string };

const VALID_TRIGGER_SET: ReadonlySet<string> = new Set<string>(EPISODE_TRIGGERS);
const VALID_PROFILE_SET: ReadonlySet<string> = new Set<string>(TOOL_PROFILE_NAMES);

const DEFAULT_MAX_EPISODES_PER_SESSION = 20;
const DEFAULT_COOLDOWN_MS = 10_000;
const DEFAULT_COOLDOWNS: Readonly<Record<EpisodeTrigger, number>> = {
  objective_acceptance: 10_000,
  failure: 10_000,
  emergency_event: 5_000,
  human_correction: 0,
  wave_or_sector_end: 30_000,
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

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function makeCooldownKey(worldSessionId: string, trigger: EpisodeTrigger): string {
  return `${worldSessionId}\u0000${trigger}`;
}

function cloneRecord(record: EpisodeRecord): EpisodeRecord {
  return {
    schemaVersion: record.schemaVersion,
    episodeId: record.episodeId,
    worldSessionId: record.worldSessionId,
    toolProfile: record.toolProfile,
    trigger: record.trigger,
    summary: record.summary,
    linkedGoalId: record.linkedGoalId,
    createdAt: record.createdAt,
  };
}

function cloneConfig(config: EpisodeManagerConfig): EpisodeManagerConfig {
  return {
    maxEpisodesPerSession: config.maxEpisodesPerSession,
    defaultCooldownMs: config.defaultCooldownMs,
    cooldownMsByTrigger: { ...config.cooldownMsByTrigger },
    maxPerTrigger: { ...config.maxPerTrigger },
  };
}

function normalizeConfig(options: EpisodeManagerOptions = {}): EpisodeManagerConfig {
  const maxEpisodesPerSession =
    options.maxEpisodesPerSession ?? DEFAULT_MAX_EPISODES_PER_SESSION;
  if (!isPositiveInteger(maxEpisodesPerSession)) {
    throw new RangeError(
      `[INVALID_EPISODE_CONFIG] maxEpisodesPerSession 必须为 >= 1 的整数，收到: ${String(maxEpisodesPerSession)}`,
    );
  }

  const defaultCooldownMs = options.defaultCooldownMs ?? DEFAULT_COOLDOWN_MS;
  if (!isNonNegativeFiniteNumber(defaultCooldownMs)) {
    throw new RangeError(
      `[INVALID_EPISODE_CONFIG] defaultCooldownMs 必须为 >= 0 的有限数值，收到: ${String(defaultCooldownMs)}`,
    );
  }

  const cooldownMsByTrigger: Record<EpisodeTrigger, number> = {
    objective_acceptance: options.defaultCooldownMs ?? DEFAULT_COOLDOWNS.objective_acceptance,
    failure: options.defaultCooldownMs ?? DEFAULT_COOLDOWNS.failure,
    emergency_event: options.defaultCooldownMs ?? DEFAULT_COOLDOWNS.emergency_event,
    human_correction: options.defaultCooldownMs ?? DEFAULT_COOLDOWNS.human_correction,
    wave_or_sector_end: options.defaultCooldownMs ?? DEFAULT_COOLDOWNS.wave_or_sector_end,
  };

  if (options.cooldownMsByTrigger !== undefined) {
    if (!isRecord(options.cooldownMsByTrigger)) {
      throw new TypeError("[INVALID_EPISODE_CONFIG] cooldownMsByTrigger 必须是对象");
    }
    for (const [key, val] of Object.entries(options.cooldownMsByTrigger)) {
      if (!isValidEpisodeTrigger(key)) {
        throw new RangeError(`[INVALID_EPISODE_CONFIG] 非法触发类别: ${key}`);
      }
      if (val === undefined) continue;
      if (!isNonNegativeFiniteNumber(val)) {
        throw new RangeError(
          `[INVALID_EPISODE_CONFIG] ${key} 冷却间隔必须为 >= 0 的有限数值，收到: ${String(val)}`,
        );
      }
      cooldownMsByTrigger[key] = val;
    }
  }

  const maxPerTrigger: EpisodeTriggerLimitMap = {};
  if (options.maxPerTrigger !== undefined) {
    if (!isRecord(options.maxPerTrigger)) {
      throw new TypeError("[INVALID_EPISODE_CONFIG] maxPerTrigger 必须是对象");
    }
    for (const [key, val] of Object.entries(options.maxPerTrigger)) {
      if (!isValidEpisodeTrigger(key)) {
        throw new RangeError(`[INVALID_EPISODE_CONFIG] 非法触发类别: ${key}`);
      }
      if (val === undefined) continue;
      if (!isNonNegativeInteger(val)) {
        throw new RangeError(
          `[INVALID_EPISODE_CONFIG] ${key} 单局上限必须为 >= 0 的整数，收到: ${String(val)}`,
        );
      }
      maxPerTrigger[key] = val;
    }
  }

  return {
    maxEpisodesPerSession,
    defaultCooldownMs,
    cooldownMsByTrigger,
    maxPerTrigger,
  };
}

function isValidToolProfile(value: unknown): value is ToolProfileName {
  return typeof value === "string" && VALID_PROFILE_SET.has(value);
}

/** 校验给定字符串是否为 5 类合法反思触发原因之一。 */
export function isValidEpisodeTrigger(value: unknown): value is EpisodeTrigger {
  return typeof value === "string" && VALID_TRIGGER_SET.has(value);
}

/** 校验给定对象是否为合法的 EpisodeRecord。 */
function isValidEpisodeRecord(value: unknown): value is EpisodeRecord {
  return (
    isPlainObject(value) &&
    value.schemaVersion === EPISODE_MANAGER_SCHEMA_VERSION &&
    isNonEmptyString(value.episodeId) &&
    isNonEmptyString(value.worldSessionId) &&
    isValidToolProfile(value.toolProfile) &&
    isValidEpisodeTrigger(value.trigger) &&
    isNonEmptyString(value.summary) &&
    (value.linkedGoalId === null || isNonEmptyString(value.linkedGoalId)) &&
    isNonEmptyString(value.createdAt)
  );
}

/** 校验并解析 EpisodeManager 快照对象（不抛错）。 */
export function parseEpisodeManagerSnapshot(raw: unknown): ParseEpisodeSnapshotResult {
  if (!isPlainObject(raw)) {
    return { ok: false, reason: "快照根节点必须是普通 JSON 对象" };
  }
  if (raw.schemaVersion !== EPISODE_MANAGER_SCHEMA_VERSION) {
    return { ok: false, reason: `不支持的快照版本: ${String(raw.schemaVersion)}` };
  }
  if (!isPlainObject(raw.config)) {
    return { ok: false, reason: "缺少合法的 config 对象" };
  }

  const rawConfig = raw.config;
  if (!isPositiveInteger(rawConfig.maxEpisodesPerSession)) {
    return { ok: false, reason: "config.maxEpisodesPerSession 必须为 >= 1 的整数" };
  }
  if (!isNonNegativeFiniteNumber(rawConfig.defaultCooldownMs)) {
    return { ok: false, reason: "config.defaultCooldownMs 必须为 >= 0 的有限数值" };
  }
  if (!isPlainObject(rawConfig.cooldownMsByTrigger)) {
    return { ok: false, reason: "config.cooldownMsByTrigger 必须是对象" };
  }

  const cooldownMsByTrigger = {} as Record<EpisodeTrigger, number>;
  for (const trigger of EPISODE_TRIGGERS) {
    const val = rawConfig.cooldownMsByTrigger[trigger];
    if (!isNonNegativeFiniteNumber(val)) {
      return { ok: false, reason: `config.cooldownMsByTrigger.${trigger} 必须为 >= 0 的有限数值` };
    }
    cooldownMsByTrigger[trigger] = val;
  }
  for (const key of Object.keys(rawConfig.cooldownMsByTrigger)) {
    if (!isValidEpisodeTrigger(key)) {
      return { ok: false, reason: `config.cooldownMsByTrigger 含未知触发原因: ${key}` };
    }
  }

  if (!isPlainObject(rawConfig.maxPerTrigger)) {
    return { ok: false, reason: "config.maxPerTrigger 必须是对象" };
  }
  const maxPerTrigger: EpisodeTriggerLimitMap = {};
  for (const [key, val] of Object.entries(rawConfig.maxPerTrigger)) {
    if (!isValidEpisodeTrigger(key)) {
      return { ok: false, reason: `config.maxPerTrigger 含未知触发原因: ${key}` };
    }
    if (!isNonNegativeInteger(val)) {
      return { ok: false, reason: `config.maxPerTrigger.${key} 必须为 >= 0 的整数` };
    }
    maxPerTrigger[key] = val;
  }

  if (!Array.isArray(raw.episodes)) {
    return { ok: false, reason: "episodes 必须是数组" };
  }
  const seenIds = new Set<string>();
  const episodes: EpisodeRecord[] = [];
  for (let i = 0; i < raw.episodes.length; i++) {
    const entry = raw.episodes[i];
    if (!isValidEpisodeRecord(entry)) {
      return { ok: false, reason: `episodes[${i}] 格式无效` };
    }
    if (seenIds.has(entry.episodeId)) {
      return { ok: false, reason: `episodes 存在重复 episodeId: ${entry.episodeId}` };
    }
    seenIds.add(entry.episodeId);
    episodes.push(cloneRecord(entry));
  }

  if (!isPlainObject(raw.lastTriggeredAtMs)) {
    return { ok: false, reason: "lastTriggeredAtMs 必须是对象" };
  }
  const lastTriggeredAtMs: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw.lastTriggeredAtMs)) {
    const sepIndex = key.indexOf("\u0000");
    if (sepIndex <= 0 || sepIndex === key.length - 1) {
      return { ok: false, reason: `lastTriggeredAtMs 键格式无效: ${key}` };
    }
    const triggerPart = key.slice(sepIndex + 1);
    if (!isValidEpisodeTrigger(triggerPart)) {
      return { ok: false, reason: `lastTriggeredAtMs 含未知触发原因: ${triggerPart}` };
    }
    if (!isNonNegativeFiniteNumber(val)) {
      return { ok: false, reason: `lastTriggeredAtMs.${key} 必须为 >= 0 的有限数值` };
    }
    lastTriggeredAtMs[key] = val;
  }

  if (!isPositiveInteger(raw.nextSequence)) {
    return { ok: false, reason: "nextSequence 必须为 >= 1 的整数" };
  }

  return {
    ok: true,
    snapshot: {
      schemaVersion: EPISODE_MANAGER_SCHEMA_VERSION,
      config: {
        maxEpisodesPerSession: rawConfig.maxEpisodesPerSession,
        defaultCooldownMs: rawConfig.defaultCooldownMs,
        cooldownMsByTrigger,
        maxPerTrigger,
      },
      episodes,
      lastTriggeredAtMs,
      nextSequence: raw.nextSequence,
    },
  };
}

function resolveTimestamp(input: RecordEpisodeInput): { nowMs: number; createdAt: string } | null {
  if (input.nowMs !== undefined) {
    if (!isNonNegativeFiniteNumber(input.nowMs)) {
      return null;
    }
    if (input.createdAt !== undefined) {
      if (!isNonEmptyString(input.createdAt)) return null;
      return { nowMs: input.nowMs, createdAt: input.createdAt.trim() };
    }
    return { nowMs: input.nowMs, createdAt: new Date(input.nowMs).toISOString() };
  }

  if (input.createdAt !== undefined) {
    if (!isNonEmptyString(input.createdAt)) return null;
    const trimmed = input.createdAt.trim();
    const parsed = Date.parse(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return null;
    }
    return { nowMs: parsed, createdAt: trimmed };
  }

  const nowMs = Date.now();
  return { nowMs, createdAt: new Date(nowMs).toISOString() };
}

function reject(
  reasonCode: EpisodeRejectReasonCode,
  message: string,
  retryAfterMs = 0,
): RecordEpisodeResult {
  return {
    accepted: false,
    record: null,
    reasonCode,
    message,
    retryAfterMs,
  };
}

/**
 * 反思节流与 Episode 记录管理器（零入口副作用）。
 * 仅允许 5 类合法触发原因写入反思，并严格执行单局上限与每类冷却间隔。
 */
export class EpisodeManager {
  private readonly config: EpisodeManagerConfig;
  private readonly episodes: EpisodeRecord[];
  private readonly episodeIds: Set<string>;
  private readonly lastTriggeredAtMs: Map<string, number>;
  private nextSequence: number;

  constructor(options: EpisodeManagerOptions = {}) {
    this.config = normalizeConfig(options);
    this.episodes = [];
    this.episodeIds = new Set<string>();
    this.lastTriggeredAtMs = new Map<string, number>();
    this.nextSequence = 1;
  }

  /** 从经过校验的快照恢复 EpisodeManager（保留冷却状态与序号）。 */
  static fromSnapshot(raw: unknown): EpisodeManager {
    const parsed = parseEpisodeManagerSnapshot(raw);
    if (!parsed.ok) {
      throw new Error(`[INVALID_EPISODE_SNAPSHOT] ${parsed.reason}`);
    }
    const { snapshot } = parsed;
    const manager = new EpisodeManager({
      maxEpisodesPerSession: snapshot.config.maxEpisodesPerSession,
      defaultCooldownMs: snapshot.config.defaultCooldownMs,
      cooldownMsByTrigger: snapshot.config.cooldownMsByTrigger,
      maxPerTrigger: snapshot.config.maxPerTrigger,
    });
    for (const record of snapshot.episodes) {
      const cloned = cloneRecord(record);
      manager.episodes.push(cloned);
      manager.episodeIds.add(cloned.episodeId);
    }
    for (const [key, val] of Object.entries(snapshot.lastTriggeredAtMs)) {
      manager.lastTriggeredAtMs.set(key, val);
    }
    manager.nextSequence = snapshot.nextSequence;
    return manager;
  }

  /** 返回当前节流配置只读副本。 */
  getConfig(): EpisodeManagerConfig {
    return cloneConfig(this.config);
  }

  /** 返回已记录的 Episode 列表副本；可选按 worldSessionId 过滤。 */
  getEpisodes(worldSessionId?: string): EpisodeRecord[] {
    if (worldSessionId === undefined) {
      return this.episodes.map(cloneRecord);
    }
    return this.episodes
      .filter((entry) => entry.worldSessionId === worldSessionId)
      .map(cloneRecord);
  }

  /** 统计已记录的 Episode 数量；可选按 worldSessionId 过滤。 */
  getCount(worldSessionId?: string): number {
    if (worldSessionId === undefined) return this.episodes.length;
    let count = 0;
    for (const entry of this.episodes) {
      if (entry.worldSessionId === worldSessionId) count += 1;
    }
    return count;
  }

  /** 申请记录一次反思；普通步进、超上限或冷却期未过一律节流拒绝。 */
  recordReflection(input: RecordEpisodeInput): RecordEpisodeResult {
    if (!isRecord(input)) {
      return reject("INVALID_INPUT", "反思记录输入必须是对象");
    }

    // 1. 严格拦截非 5 类合法触发原因（普通步进等一律拒收）
    if (!isValidEpisodeTrigger(input.trigger)) {
      return reject(
        "INVALID_TRIGGER",
        `非法反思触发原因 "${String(input.trigger)}"，仅允许 ${EPISODE_TRIGGERS.join(" | ")}`,
      );
    }
    const trigger: EpisodeTrigger = input.trigger;

    // 2. 校验基础必填字段
    if (!isNonEmptyString(input.worldSessionId)) {
      return reject("INVALID_INPUT", "worldSessionId 不能为空");
    }
    const worldSessionId = input.worldSessionId.trim();

    if (!isValidToolProfile(input.toolProfile)) {
      return reject(
        "INVALID_INPUT",
        `非法 toolProfile "${String(input.toolProfile)}"，仅允许 ${TOOL_PROFILE_NAMES.join(" | ")}`,
      );
    }
    const toolProfile: ToolProfileName = input.toolProfile;

    if (!isNonEmptyString(input.summary)) {
      return reject("INVALID_INPUT", "summary 不能为空");
    }
    const summary = input.summary.trim();

    let linkedGoalId: string | null = null;
    if (input.linkedGoalId !== undefined && input.linkedGoalId !== null) {
      if (!isNonEmptyString(input.linkedGoalId)) {
        return reject("INVALID_INPUT", "linkedGoalId 若提供则必须为非空字符串");
      }
      linkedGoalId = input.linkedGoalId.trim();
    }

    const timing = resolveTimestamp(input);
    if (timing === null) {
      return reject("INVALID_INPUT", "createdAt 或 nowMs 时间戳无效");
    }

    // 3. 若显式提供 episodeId，提前校验格式与唯一性
    let explicitEpisodeId: string | null = null;
    if (input.episodeId !== undefined) {
      if (!isNonEmptyString(input.episodeId)) {
        return reject("INVALID_INPUT", "episodeId 若提供则必须为非空字符串");
      }
      explicitEpisodeId = input.episodeId.trim();
      if (this.episodeIds.has(explicitEpisodeId)) {
        return reject("DUPLICATE_EPISODE_ID", `episodeId 已存在: ${explicitEpisodeId}`);
      }
    }

    // 4. 校验每局全局反思数量上限
    const sessionCount = this.getCount(worldSessionId);
    if (sessionCount >= this.config.maxEpisodesPerSession) {
      return reject(
        "SESSION_LIMIT_REACHED",
        `会话 ${worldSessionId} 已达最大反思上限 (${this.config.maxEpisodesPerSession})`,
      );
    }

    // 5. 校验按触发类别的单局数量上限
    const perTriggerLimit = this.config.maxPerTrigger[trigger];
    if (perTriggerLimit !== undefined) {
      let triggerCount = 0;
      for (const entry of this.episodes) {
        if (entry.worldSessionId === worldSessionId && entry.trigger === trigger) {
          triggerCount += 1;
        }
      }
      if (triggerCount >= perTriggerLimit) {
        return reject(
          "TRIGGER_LIMIT_REACHED",
          `会话 ${worldSessionId} 的触发类别 ${trigger} 已达上限 (${perTriggerLimit})`,
        );
      }
    }

    // 6. 校验每类冷却间隔（同会话同触发类别内比较；时钟回拨亦按冷却中处理）
    const cooldownKey = makeCooldownKey(worldSessionId, trigger);
    const cooldownMs = this.config.cooldownMsByTrigger[trigger];
    const lastMs = this.lastTriggeredAtMs.get(cooldownKey);
    if (cooldownMs > 0 && lastMs !== undefined) {
      const elapsed = timing.nowMs - lastMs;
      if (elapsed < cooldownMs) {
        const retryAfterMs = elapsed < 0 ? cooldownMs : Math.ceil(cooldownMs - elapsed);
        return reject(
          "COOLDOWN_ACTIVE",
          `触发类别 ${trigger} 处于冷却期，请等待 ${retryAfterMs}ms 后再试`,
          retryAfterMs,
        );
      }
    }

    // 仅在通过全部门禁后才分配自增序号，避免被节流拒绝的调用推进 episodeId
    let episodeId: string;
    if (explicitEpisodeId !== null) {
      episodeId = explicitEpisodeId;
    } else {
      do {
        episodeId = `ep-${String(this.nextSequence).padStart(4, "0")}`;
        this.nextSequence += 1;
      } while (this.episodeIds.has(episodeId));
    }

    const record: EpisodeRecord = {
      schemaVersion: EPISODE_MANAGER_SCHEMA_VERSION,
      episodeId,
      worldSessionId,
      toolProfile,
      trigger,
      summary,
      linkedGoalId,
      createdAt: timing.createdAt,
    };

    this.episodes.push(record);
    this.episodeIds.add(episodeId);
    this.lastTriggeredAtMs.set(cooldownKey, timing.nowMs);

    return {
      accepted: true,
      record: cloneRecord(record),
      reasonCode: null,
      message: null,
      retryAfterMs: 0,
    };
  }

  /** 导出可无损序列化为 JSON 的深拷贝快照。 */
  toSnapshot(): EpisodeManagerSnapshot {
    const lastTriggeredAtMs: Record<string, number> = {};
    for (const [key, val] of this.lastTriggeredAtMs.entries()) {
      lastTriggeredAtMs[key] = val;
    }
    return {
      schemaVersion: EPISODE_MANAGER_SCHEMA_VERSION,
      config: cloneConfig(this.config),
      episodes: this.episodes.map(cloneRecord),
      lastTriggeredAtMs,
      nextSequence: this.nextSequence,
    };
  }
}

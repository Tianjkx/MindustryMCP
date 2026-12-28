import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const SCHEMA_VERSION = 1 as const;

export interface GoalSummary {
  id: string;
  description: string;
  status: string;
}

export interface VerifiedMemory {
  content: string;
  source: string;
  verifiedAt: string;
}

export interface SaveCheckpointInput {
  worldSessionId: string;
  stateSummary: unknown;
  goals: GoalSummary[];
  recentEventSummaries: string[];
  verifiedMemories?: VerifiedMemory[];
}

export interface CheckpointContext {
  worldSessionId?: string;
  stateSummary?: unknown;
}

export interface MemoryCheckpoint {
  schemaVersion: typeof SCHEMA_VERSION;
  worldSessionId: string;
  stateSummaryHash: string;
  goals: GoalSummary[];
  recentEventSummaries: string[];
  verifiedMemories: VerifiedMemory[];
  savedAt: string;
  integritySha256: string;
}

export type RecalibrationReason = "world_session_changed" | "state_summary_changed";

export type CheckpointLoadResult =
  | {
      status: "ok";
      checkpoint: MemoryCheckpoint;
      needsRecalibration: boolean;
      recalibrationReasons: RecalibrationReason[];
    }
  | {
      status: "missing";
      checkpoint: null;
      needsRecalibration: false;
      recalibrationReasons: [];
    }
  | {
      status: "invalid";
      checkpoint: null;
      needsRecalibration: true;
      recalibrationReasons: [];
      reason: string;
    };

export type AppendFactResult =
  | { status: "appended"; checkpoint: MemoryCheckpoint }
  | { status: "missing" }
  | { status: "invalid"; reason: string }
  | { status: "recalibration_required"; reasons: RecalibrationReason[] };

interface CheckpointPayload {
  schemaVersion: typeof SCHEMA_VERSION;
  worldSessionId: string;
  stateSummaryHash: string;
  goals: GoalSummary[];
  recentEventSummaries: string[];
  verifiedMemories: VerifiedMemory[];
  savedAt: string;
}

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** 将 JSON 数据按键排序，生成对象键顺序稳定的文本。 */
function canonicalJson(value: unknown): string {
  return JSON.stringify(toCanonicalValue(value, new Set<object>()));
}

/** 只接受可无损表示为 JSON 的数据，避免摘要因隐式转换而不稳定。 */
function toCanonicalValue(value: unknown, ancestors: Set<object>): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;

  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new TypeError("状态摘要不能包含循环引用");
    ancestors.add(value);
    const result = value.map((entry) => toCanonicalValue(entry, ancestors));
    ancestors.delete(value);
    return result;
  }

  if (typeof value === "object") {
    const objectValue = value as Record<string, unknown>;
    const prototype = Object.getPrototypeOf(objectValue);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("状态摘要只能包含普通 JSON 对象");
    }
    if (ancestors.has(objectValue)) throw new TypeError("状态摘要不能包含循环引用");

    ancestors.add(objectValue);
    const result: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
    for (const key of Object.keys(objectValue).sort()) {
      result[key] = toCanonicalValue(objectValue[key], ancestors);
    }
    ancestors.delete(objectValue);
    return result;
  }

  throw new TypeError("状态摘要包含非 JSON 数据");
}

/** 为当前游戏状态摘要生成 SHA-256，用于跨会话比较。 */
export function hashStateSummary(stateSummary: unknown): string {
  return createHash("sha256").update(canonicalJson(stateSummary), "utf8").digest("hex");
}

/** 计算检查点负载的完整性摘要，不包含完整性字段本身。 */
function hashPayload(payload: CheckpointPayload): string {
  return createHash("sha256").update(canonicalJson(payload), "utf8").digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isGoalSummary(value: unknown): value is GoalSummary {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.description) &&
    isNonEmptyString(value.status)
  );
}

function isVerifiedMemory(value: unknown): value is VerifiedMemory {
  return (
    isRecord(value) &&
    isNonEmptyString(value.content) &&
    isNonEmptyString(value.source) &&
    isNonEmptyString(value.verifiedAt)
  );
}

function isCheckpointPayload(value: unknown): value is CheckpointPayload {
  return (
    isRecord(value) &&
    value.schemaVersion === SCHEMA_VERSION &&
    isNonEmptyString(value.worldSessionId) &&
    typeof value.stateSummaryHash === "string" &&
    /^[a-f0-9]{64}$/.test(value.stateSummaryHash) &&
    Array.isArray(value.goals) &&
    value.goals.every(isGoalSummary) &&
    Array.isArray(value.recentEventSummaries) &&
    value.recentEventSummaries.every((event) => typeof event === "string") &&
    Array.isArray(value.verifiedMemories) &&
    value.verifiedMemories.every(isVerifiedMemory) &&
    isNonEmptyString(value.savedAt)
  );
}

function cloneGoal(goal: GoalSummary): GoalSummary {
  return { id: goal.id, description: goal.description, status: goal.status };
}

function cloneVerifiedMemory(memory: VerifiedMemory): VerifiedMemory {
  return { content: memory.content, source: memory.source, verifiedAt: memory.verifiedAt };
}

/** 以同目录临时文件替换检查点，避免中断时留下半份 JSON。 */
async function writeAtomically(filePath: string, contents: string): Promise<void> {
  const directory = path.dirname(filePath);
  const temporaryPath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`,
  );

  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temporaryPath, contents, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await rename(temporaryPath, filePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** 负责单个持久化检查点的原子读写与完整性校验。 */
export class MemoryStore {
  private readonly filePath: string;

  constructor(filePath: string) {
    if (!isNonEmptyString(filePath)) throw new TypeError("检查点路径不能为空");
    this.filePath = path.resolve(filePath);
  }

  /** 保存版本化检查点，并将完整性摘要与负载一同写入。 */
  async saveCheckpoint(input: SaveCheckpointInput): Promise<MemoryCheckpoint> {
    if (!isRecord(input) || !isNonEmptyString(input.worldSessionId)) {
      throw new TypeError("worldSessionId 不能为空");
    }
    if (!Array.isArray(input.goals) || !input.goals.every(isGoalSummary)) {
      throw new TypeError("目标清单格式无效");
    }
    if (
      !Array.isArray(input.recentEventSummaries) ||
      !input.recentEventSummaries.every((event) => typeof event === "string")
    ) {
      throw new TypeError("近期事件摘要格式无效");
    }
    const verifiedMemories = input.verifiedMemories ?? [];
    if (!Array.isArray(verifiedMemories) || !verifiedMemories.every(isVerifiedMemory)) {
      throw new TypeError("已验证记忆格式无效");
    }

    const payload: CheckpointPayload = {
      schemaVersion: SCHEMA_VERSION,
      worldSessionId: input.worldSessionId,
      stateSummaryHash: hashStateSummary(input.stateSummary),
      goals: input.goals.map(cloneGoal),
      recentEventSummaries: [...input.recentEventSummaries],
      verifiedMemories: verifiedMemories.map(cloneVerifiedMemory),
      savedAt: new Date().toISOString(),
    };
    const checkpoint: MemoryCheckpoint = { ...payload, integritySha256: hashPayload(payload) };
    await writeAtomically(this.filePath, `${JSON.stringify(checkpoint, null, 2)}\n`);
    return checkpoint;
  }

  /** 读取并校验检查点；环境不同会显式要求重新校准。 */
  async loadCheckpoint(context: CheckpointContext = {}): Promise<CheckpointLoadResult> {
    const stored = await this.readValidatedCheckpoint();
    if (stored.status !== "ok") return stored;

    const recalibrationReasons: RecalibrationReason[] = [];
    if (
      context.worldSessionId !== undefined &&
      context.worldSessionId !== stored.checkpoint.worldSessionId
    ) {
      recalibrationReasons.push("world_session_changed");
    }
    if (
      Object.prototype.hasOwnProperty.call(context, "stateSummary") &&
      hashStateSummary(context.stateSummary) !== stored.checkpoint.stateSummaryHash
    ) {
      recalibrationReasons.push("state_summary_changed");
    }

    return {
      status: "ok",
      checkpoint: stored.checkpoint,
      needsRecalibration: recalibrationReasons.length > 0,
      recalibrationReasons,
    };
  }

  /** 只向通过完整性校验的检查点追加记忆，并在环境失配时拒绝写入。 */
  async appendFact(
    fact: VerifiedMemory,
    context: CheckpointContext = {},
  ): Promise<AppendFactResult> {
    if (!isVerifiedMemory(fact)) throw new TypeError("已验证记忆格式无效");
    const stored = await this.readValidatedCheckpoint();
    if (stored.status === "missing") return { status: "missing" };
    if (stored.status === "invalid") return { status: "invalid", reason: stored.reason };

    const recalibrationReasons: RecalibrationReason[] = [];
    if (
      context.worldSessionId !== undefined &&
      context.worldSessionId !== stored.checkpoint.worldSessionId
    ) {
      recalibrationReasons.push("world_session_changed");
    }
    if (
      Object.prototype.hasOwnProperty.call(context, "stateSummary") &&
      hashStateSummary(context.stateSummary) !== stored.checkpoint.stateSummaryHash
    ) {
      recalibrationReasons.push("state_summary_changed");
    }
    if (recalibrationReasons.length > 0) {
      return { status: "recalibration_required", reasons: recalibrationReasons };
    }

    const payload: CheckpointPayload = {
      schemaVersion: SCHEMA_VERSION,
      worldSessionId: stored.checkpoint.worldSessionId,
      stateSummaryHash: stored.checkpoint.stateSummaryHash,
      goals: stored.checkpoint.goals.map(cloneGoal),
      recentEventSummaries: [...stored.checkpoint.recentEventSummaries],
      verifiedMemories: [...stored.checkpoint.verifiedMemories.map(cloneVerifiedMemory), cloneVerifiedMemory(fact)],
      savedAt: new Date().toISOString(),
    };
    const checkpoint: MemoryCheckpoint = { ...payload, integritySha256: hashPayload(payload) };
    await writeAtomically(this.filePath, `${JSON.stringify(checkpoint, null, 2)}\n`);
    return { status: "appended", checkpoint };
  }

  /** 仅删除此实例对应的单个检查点文件，供隔离测试清理。 */
  async clearForTest(): Promise<void> {
    await rm(this.filePath, { force: true });
  }

  private async readValidatedCheckpoint(): Promise<CheckpointLoadResult> {
    let raw: string;
    try {
      raw = await readFile(this.filePath, "utf8");
    } catch (error) {
      if (isRecord(error) && error.code === "ENOENT") {
        return {
          status: "missing",
          checkpoint: null,
          needsRecalibration: false,
          recalibrationReasons: [],
        };
      }
      return {
        status: "invalid",
        checkpoint: null,
        needsRecalibration: true,
        recalibrationReasons: [],
        reason: `检查点读取失败：${errorMessage(error)}`,
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return this.invalid("检查点不是有效 JSON");
    }
    if (!isRecord(parsed)) return this.invalid("检查点根节点格式无效");
    if (parsed.schemaVersion !== SCHEMA_VERSION) {
      return this.invalid(`不支持的检查点版本：${String(parsed.schemaVersion)}`);
    }

    const integritySha256 = parsed.integritySha256;
    const { integritySha256: _discardedIntegrity, ...payloadValue } = parsed;
    if (typeof integritySha256 !== "string" || !/^[a-f0-9]{64}$/.test(integritySha256)) {
      return this.invalid("检查点完整性摘要格式无效");
    }
    if (!isCheckpointPayload(payloadValue)) return this.invalid("检查点字段格式无效");

    let expectedHash: string;
    try {
      expectedHash = hashPayload(payloadValue);
    } catch {
      return this.invalid("检查点包含无法校验的数据");
    }
    if (integritySha256 !== expectedHash) return this.invalid("检查点完整性摘要不匹配");

    return {
      status: "ok",
      checkpoint: { ...payloadValue, integritySha256 },
      needsRecalibration: false,
      recalibrationReasons: [],
    };
  }

  private invalid(reason: string): CheckpointLoadResult {
    return {
      status: "invalid",
      checkpoint: null,
      needsRecalibration: true,
      recalibrationReasons: [],
      reason,
    };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

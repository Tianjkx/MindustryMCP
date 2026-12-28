import fs from "node:fs";
import path from "node:path";
import { TOOL_PROFILE_NAMES, type ToolProfileName } from "./toolProfiles.js";

/** 运行指标 JSONL 记录结构版本号。 */
export const METRICS_SCHEMA_VERSION = 1 as const;

/** 支持的记忆模式枚举（严格对齐源计划 8.2）。 */
export const MEMORY_MODES = ["none", "readonly", "learning"] as const;

/** 记忆模式类型。 */
export type MemoryMode = (typeof MEMORY_MODES)[number];

/** 课程评测的四种测试类型（严格对齐源计划 8.1）。 */
export const TEST_TYPES = [
  "teaching_practice",
  "independent_repro",
  "novel_env",
  "cross_session",
] as const;

/** 课程测试类型。 */
export type TestType = (typeof TEST_TYPES)[number];

/** 评测指标记录（evaluation/runs.jsonl 单行完整契约）。 */
export interface RunMetricRecord {
  schemaVersion: typeof METRICS_SCHEMA_VERSION;
  runId: string;
  timestamp: string;
  model: string;
  toolProfile: ToolProfileName;
  memoryMode: MemoryMode;
  sector: string;
  testType: TestType;
  episodeCount: number;
  godMode: boolean;
  godModeTainted: boolean;
  captured: boolean | null;
  waveReached: number | null;
  humanInterventions: number | null;
  durationSec: number | null;
  deconstructReworkRate: number | null;
  factoryActiveRatio: number | null;
  oreUtilizationRate: number | null;
  avgRecoverySec: number | null;
  toolCallsTotal: number | null;
  invalidToolCallRate: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  estimatedCost: number | null;
  skillsUsed: readonly string[];
  skillReproPassRate: number | null;
  defenseScore: number | null;
  autonomyScore: number | null;
}

/** 写入运行指标时的输入参数（可选省略 schemaVersion、godModeTainted、defenseScore、autonomyScore）。 */
export interface RunMetricInput {
  schemaVersion?: typeof METRICS_SCHEMA_VERSION;
  runId: string;
  timestamp: string;
  model: string;
  toolProfile: ToolProfileName;
  memoryMode: MemoryMode;
  sector: string;
  testType: TestType;
  episodeCount: number;
  godMode: boolean;
  godModeTainted?: boolean;
  captured: boolean | null;
  waveReached: number | null;
  humanInterventions: number | null;
  durationSec: number | null;
  deconstructReworkRate: number | null;
  factoryActiveRatio: number | null;
  oreUtilizationRate: number | null;
  avgRecoverySec: number | null;
  toolCallsTotal: number | null;
  invalidToolCallRate: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  estimatedCost: number | null;
  skillsUsed: readonly string[];
  skillReproPassRate: number | null;
  defenseScore?: number | null;
  autonomyScore?: number | null;
}

/** 指标校验失败时抛出的专用异常（含错误位置与行号）。 */
export class MetricsValidationError extends Error {
  readonly code = "INVALID_METRICS_RECORD" as const;
  readonly lineNumber: number | null;

  constructor(message: string, lineNumber: number | null = null) {
    const prefix = lineNumber !== null ? `[INVALID_METRICS_RECORD][line ${lineNumber}]` : "[INVALID_METRICS_RECORD]";
    super(`${prefix} ${message}`);
    this.name = "MetricsValidationError";
    this.lineNumber = lineNumber;
  }
}

const VALID_TOOL_PROFILES: ReadonlySet<string> = new Set<string>(TOOL_PROFILE_NAMES);
const VALID_MEMORY_MODES: ReadonlySet<string> = new Set<string>(MEMORY_MODES);
const VALID_TEST_TYPES: ReadonlySet<string> = new Set<string>(TEST_TYPES);
const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(message: string, lineNumber: number | null): never {
  throw new MetricsValidationError(message, lineNumber);
}

function assertNonEmptyString(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): string {
  const value = obj[field];
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    fail(`字段 ${field} 必须是非空且无首尾空白的字符串。`, lineNumber);
  }
  if (/[\r\n]/.test(value)) {
    fail(`字段 ${field} 不得包含换行符。`, lineNumber);
  }
  return value;
}

function assertIsoTimestamp(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): string {
  const value = assertNonEmptyString(obj, field, lineNumber);
  if (!ISO_TIMESTAMP_PATTERN.test(value) || !Number.isFinite(Date.parse(value))) {
    fail(`字段 ${field} 必须是合法的 ISO-8601 时间戳：${value}`, lineNumber);
  }
  return value;
}

function assertEnum<T extends string>(
  obj: Record<string, unknown>,
  field: string,
  allowed: ReadonlySet<string>,
  lineNumber: number | null,
): T {
  const value = obj[field];
  if (typeof value !== "string" || !allowed.has(value)) {
    fail(`字段 ${field} 取值非法：${String(value)}（允许值：${[...allowed].join(", ")}）`, lineNumber);
  }
  return value as T;
}

function assertBoolean(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): boolean {
  const value = obj[field];
  if (typeof value !== "boolean") {
    fail(`字段 ${field} 必须是布尔值。`, lineNumber);
  }
  return value;
}

function assertNullableBoolean(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): boolean | null {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}（允许显式置为 null）。`, lineNumber);
  }
  const value = obj[field];
  if (value === null) {
    return null;
  }
  if (typeof value !== "boolean") {
    fail(`字段 ${field} 必须是布尔值或 null。`, lineNumber);
  }
  return value;
}

function assertNonNegativeInteger(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): number {
  const value = obj[field];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail(`字段 ${field} 必须是非负整数。`, lineNumber);
  }
  return value;
}

function assertNullableNonNegativeInteger(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): number | null {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}（允许显式置为 null）。`, lineNumber);
  }
  const value = obj[field];
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail(`字段 ${field} 必须是非负整数或 null。`, lineNumber);
  }
  return value;
}

function assertNullableNonNegativeNumber(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): number | null {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}（允许显式置为 null）。`, lineNumber);
  }
  const value = obj[field];
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    fail(`字段 ${field} 必须是非负有限数值或 null。`, lineNumber);
  }
  return value;
}

function assertNullableUnitRate(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): number | null {
  const value = assertNullableNonNegativeNumber(obj, field, lineNumber);
  if (value !== null && value > 1) {
    fail(`字段 ${field} 必须在 [0, 1] 区间内（收到 ${value}）。`, lineNumber);
  }
  return value;
}

function assertOptionalScore(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): number | null {
  if (!(field in obj) || obj[field] === undefined || obj[field] === null) {
    return null;
  }
  const value = obj[field];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    fail(`字段 ${field} 必须在 [0, 100] 区间内或为 null（收到 ${String(value)}）。`, lineNumber);
  }
  return value;
}

function assertStringArray(
  obj: Record<string, unknown>,
  field: string,
  lineNumber: number | null,
): readonly string[] {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}。`, lineNumber);
  }
  const value = obj[field];
  if (!Array.isArray(value)) {
    fail(`字段 ${field} 必须是字符串数组。`, lineNumber);
  }
  const out: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (typeof item !== "string" || item.trim() === "" || item !== item.trim()) {
      fail(`字段 ${field}[${i}] 必须是非空且无首尾空白的字符串。`, lineNumber);
    }
    if (/[\r\n]/.test(item)) {
      fail(`字段 ${field}[${i}] 不得包含换行符。`, lineNumber);
    }
    out.push(item);
  }
  return Object.freeze(out);
}

/**
 * 严格校验一条已落盘或待解析的运行指标对象。
 * 任何缺失字段、类型不符、范围越界或 godMode=true 但 godModeTainted!=true 都会显式抛错。
 */
export function validateRunMetricRecord(
  raw: unknown,
  lineNumber: number | null = null,
): RunMetricRecord {
  if (!isRecord(raw)) {
    fail("记录必须是 JSON 对象。", lineNumber);
  }

  if (raw.schemaVersion !== METRICS_SCHEMA_VERSION) {
    fail(
      `字段 schemaVersion 必须为 ${METRICS_SCHEMA_VERSION}（收到 ${String(raw.schemaVersion)}）。`,
      lineNumber,
    );
  }

  const runId = assertNonEmptyString(raw, "runId", lineNumber);
  const timestamp = assertIsoTimestamp(raw, "timestamp", lineNumber);
  const model = assertNonEmptyString(raw, "model", lineNumber);
  const toolProfile = assertEnum<ToolProfileName>(raw, "toolProfile", VALID_TOOL_PROFILES, lineNumber);
  const memoryMode = assertEnum<MemoryMode>(raw, "memoryMode", VALID_MEMORY_MODES, lineNumber);
  const sector = assertNonEmptyString(raw, "sector", lineNumber);
  const testType = assertEnum<TestType>(raw, "testType", VALID_TEST_TYPES, lineNumber);
  const episodeCount = assertNonNegativeInteger(raw, "episodeCount", lineNumber);
  const godMode = assertBoolean(raw, "godMode", lineNumber);
  const godModeTainted = assertBoolean(raw, "godModeTainted", lineNumber);

  // 核心防偏门禁：禁止出现 godMode=true 却未标记污染的记录绕过评测隔离。
  if (godMode && !godModeTainted) {
    fail("检测到 godMode=true 但 godModeTainted=false，拒绝接受未标记污染的记录。", lineNumber);
  }

  const captured = assertNullableBoolean(raw, "captured", lineNumber);
  const waveReached = assertNullableNonNegativeInteger(raw, "waveReached", lineNumber);
  const humanInterventions = assertNullableNonNegativeInteger(raw, "humanInterventions", lineNumber);
  const durationSec = assertNullableNonNegativeNumber(raw, "durationSec", lineNumber);

  const deconstructReworkRate = assertNullableUnitRate(raw, "deconstructReworkRate", lineNumber);
  const factoryActiveRatio = assertNullableUnitRate(raw, "factoryActiveRatio", lineNumber);
  const oreUtilizationRate = assertNullableUnitRate(raw, "oreUtilizationRate", lineNumber);
  const avgRecoverySec = assertNullableNonNegativeNumber(raw, "avgRecoverySec", lineNumber);

  const toolCallsTotal = assertNullableNonNegativeInteger(raw, "toolCallsTotal", lineNumber);
  const invalidToolCallRate = assertNullableUnitRate(raw, "invalidToolCallRate", lineNumber);
  const promptTokens = assertNullableNonNegativeInteger(raw, "promptTokens", lineNumber);
  const completionTokens = assertNullableNonNegativeInteger(raw, "completionTokens", lineNumber);
  const estimatedCost = assertNullableNonNegativeNumber(raw, "estimatedCost", lineNumber);
  const skillsUsed = assertStringArray(raw, "skillsUsed", lineNumber);
  const skillReproPassRate = assertNullableUnitRate(raw, "skillReproPassRate", lineNumber);

  const defenseScore = assertOptionalScore(raw, "defenseScore", lineNumber);
  const autonomyScore = assertOptionalScore(raw, "autonomyScore", lineNumber);

  return Object.freeze({
    schemaVersion: METRICS_SCHEMA_VERSION,
    runId,
    timestamp,
    model,
    toolProfile,
    memoryMode,
    sector,
    testType,
    episodeCount,
    godMode,
    godModeTainted,
    captured,
    waveReached,
    humanInterventions,
    durationSec,
    deconstructReworkRate,
    factoryActiveRatio,
    oreUtilizationRate,
    avgRecoverySec,
    toolCallsTotal,
    invalidToolCallRate,
    promptTokens,
    completionTokens,
    estimatedCost,
    skillsUsed,
    skillReproPassRate,
    defenseScore,
    autonomyScore,
  });
}

/**
 * 归一化待写入的运行指标输入：
 * - 缺省 schemaVersion 自动补齐为 1；
 * - 若 godMode=true，强制标记 godModeTainted=true；
 * - 缺省 defenseScore / autonomyScore 显式落为 null，严禁瞎填。
 */
export function normalizeRunMetricInput(input: RunMetricInput): RunMetricRecord {
  if (!isRecord(input)) {
    fail("输入指标必须是对象。", null);
  }
  const godMode = assertBoolean(input, "godMode", null);
  if (input.godModeTainted !== undefined && typeof input.godModeTainted !== "boolean") {
    fail("字段 godModeTainted 若提供则必须是布尔值。", null);
  }
  const normalized: Record<string, unknown> = {
    ...input,
    schemaVersion: input.schemaVersion ?? METRICS_SCHEMA_VERSION,
    godMode,
    godModeTainted: godMode || input.godModeTainted === true,
    defenseScore: input.defenseScore ?? null,
    autonomyScore: input.autonomyScore ?? null,
  };
  return validateRunMetricRecord(normalized, null);
}

/** 将输入或已校验记录序列化为单行 JSON（不含尾换行）。 */
export function formatRunMetricLine(input: RunMetricInput | RunMetricRecord): string {
  const record = normalizeRunMetricInput(input);
  return JSON.stringify(record);
}

/** 校验并追加一条运行指标到指定 JSONL 文件（父目录不存在时自动创建）。 */
export function appendRunMetric(
  filePath: string,
  input: RunMetricInput | RunMetricRecord,
): RunMetricRecord {
  if (typeof filePath !== "string" || filePath.trim() === "") {
    fail("JSONL 输出路径必须是非空字符串。", null);
  }
  const record = normalizeRunMetricInput(input);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

/** 解析并严格校验单行 JSONL；任何坏 JSON 或非法字段均显式抛错。 */
export function parseRunMetricLine(line: string, lineNumber: number | null = null): RunMetricRecord {
  if (typeof line !== "string" || line.trim() === "") {
    fail("空行不能作为指标记录解析。", lineNumber);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    fail(`JSON 解析失败：${detail}`, lineNumber);
  }
  return validateRunMetricRecord(parsed, lineNumber);
}

/** 解析整段 JSONL 文本；跳过纯空白行，任何非空坏行立即抛错拒收。 */
export function parseRunMetricsJsonl(content: string): RunMetricRecord[] {
  if (typeof content !== "string") {
    fail("JSONL 内容必须是字符串。", null);
  }
  if (content.trim() === "") {
    return [];
  }
  const lines = content.split(/\r?\n/);
  const records: RunMetricRecord[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") {
      continue;
    }
    records.push(parseRunMetricLine(line, i + 1));
  }
  return records;
}

/** 读取并严格校验指定路径的 JSONL 文件。 */
export function readRunMetricsJsonl(filePath: string): RunMetricRecord[] {
  if (typeof filePath !== "string" || filePath.trim() === "") {
    fail("JSONL 输入路径必须是非空字符串。", null);
  }
  const content = fs.readFileSync(filePath, "utf8");
  return parseRunMetricsJsonl(content);
}

/** 面向 agent-runner 主循环的薄封装记录器。 */
export class MetricsLogger {
  readonly filePath: string;

  constructor(filePath: string) {
    if (typeof filePath !== "string" || filePath.trim() === "") {
      fail("MetricsLogger 文件路径必须是非空字符串。", null);
    }
    this.filePath = path.resolve(filePath);
  }

  /** 校验并追加写入一条运行记录。 */
  append(input: RunMetricInput | RunMetricRecord): RunMetricRecord {
    return appendRunMetric(this.filePath, input);
  }

  /** 读取并校验当前文件内的全部运行记录（文件不存在时返回空数组）。 */
  readAll(): RunMetricRecord[] {
    if (!fs.existsSync(this.filePath)) {
      return [];
    }
    return readRunMetricsJsonl(this.filePath);
  }
}

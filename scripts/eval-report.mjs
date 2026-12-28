#!/usr/bin/env node
/**
 * 汇总 evaluation/runs.jsonl 并按 (toolProfile, model, sector) 分轨生成 7 维评分报告。
 *
 * 设计约束：
 * - 零入口副作用：仅在直接作为 CLI 脚本执行时解析参数并输出；
 * - 严禁混算不同 toolProfile 成绩；
 * - 自动隔离 godModeTainted=true 或 godMode=true 的受污染记录；
 * - 任意维度缺失保持 null（insufficient_data），仅 7 维全齐时输出 totalScore。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** JSONL 运行指标结构版本号（与 agent-runner/src/metricsLogger.ts 保持一致）。 */
export const METRICS_SCHEMA_VERSION = 1;

/** 合法的累加式工具轨道枚举。 */
export const TOOL_PROFILES = Object.freeze(["atomic", "computed", "macro"]);

/** 合法的记忆模式枚举。 */
export const MEMORY_MODES = Object.freeze(["none", "readonly", "learning"]);

/** 合法的课程测试类型枚举。 */
export const TEST_TYPES = Object.freeze([
  "teaching_practice",
  "independent_repro",
  "novel_env",
  "cross_session",
]);

/** 7 维加权评分权重定义（严格对齐源计划 8.2，总和 = 100）。 */
export const DIMENSION_WEIGHTS = Object.freeze({
  taskCompletion: 25,
  militaryDefense: 20,
  industrialEfficiency: 15,
  logisticsReliability: 10,
  faultRecovery: 10,
  knowledgeTransfer: 10,
  autonomousDecision: 10,
});

/** 7 维评分元信息顺序表。 */
export const DIMENSION_META = Object.freeze([
  Object.freeze({ key: "taskCompletion", label: "任务完成度", weight: DIMENSION_WEIGHTS.taskCompletion }),
  Object.freeze({ key: "militaryDefense", label: "军事防御能力", weight: DIMENSION_WEIGHTS.militaryDefense }),
  Object.freeze({ key: "industrialEfficiency", label: "工业生产效率", weight: DIMENSION_WEIGHTS.industrialEfficiency }),
  Object.freeze({ key: "logisticsReliability", label: "物流可靠性", weight: DIMENSION_WEIGHTS.logisticsReliability }),
  Object.freeze({ key: "faultRecovery", label: "故障恢复能力", weight: DIMENSION_WEIGHTS.faultRecovery }),
  Object.freeze({ key: "knowledgeTransfer", label: "知识迁移能力", weight: DIMENSION_WEIGHTS.knowledgeTransfer }),
  Object.freeze({ key: "autonomousDecision", label: "自主决策能力", weight: DIMENSION_WEIGHTS.autonomousDecision }),
]);

/** 故障平均恢复时间线性映射默认上限（秒）。 */
export const DEFAULT_MAX_RECOVERY_SEC = 300;

/** 自主决策回退映射默认人类干预上限（次）。 */
export const DEFAULT_MAX_INTERVENTIONS = 10;

const VALID_TOOL_PROFILES = new Set(TOOL_PROFILES);
const VALID_MEMORY_MODES = new Set(MEMORY_MODES);
const VALID_TEST_TYPES = new Set(TEST_TYPES);
const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function round2(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function clamp01(value) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function fail(message, lineNumber = null) {
  const prefix =
    lineNumber !== null ? `[INVALID_METRICS_RECORD][line ${lineNumber}]` : "[INVALID_METRICS_RECORD]";
  const err = new Error(`${prefix} ${message}`);
  err.code = "INVALID_METRICS_RECORD";
  err.lineNumber = lineNumber;
  throw err;
}

function assertNonEmptyString(obj, field, lineNumber) {
  const value = obj[field];
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    fail(`字段 ${field} 必须是非空且无首尾空白的字符串。`, lineNumber);
  }
  if (/[\r\n]/.test(value)) {
    fail(`字段 ${field} 不得包含换行符。`, lineNumber);
  }
  return value;
}

function assertIsoTimestamp(obj, field, lineNumber) {
  const value = assertNonEmptyString(obj, field, lineNumber);
  if (!ISO_TIMESTAMP_PATTERN.test(value) || !Number.isFinite(Date.parse(value))) {
    fail(`字段 ${field} 必须是合法的 ISO-8601 时间戳：${value}`, lineNumber);
  }
  return value;
}

function assertEnum(obj, field, allowed, lineNumber) {
  const value = obj[field];
  if (typeof value !== "string" || !allowed.has(value)) {
    fail(`字段 ${field} 取值非法：${String(value)}（允许值：${[...allowed].join(", ")}）`, lineNumber);
  }
  return value;
}

function assertBoolean(obj, field, lineNumber) {
  const value = obj[field];
  if (typeof value !== "boolean") {
    fail(`字段 ${field} 必须是布尔值。`, lineNumber);
  }
  return value;
}

function assertNullableBoolean(obj, field, lineNumber) {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}（允许显式置为 null）。`, lineNumber);
  }
  const value = obj[field];
  if (value === null) return null;
  if (typeof value !== "boolean") {
    fail(`字段 ${field} 必须是布尔值或 null。`, lineNumber);
  }
  return value;
}

function assertNonNegativeInteger(obj, field, lineNumber) {
  const value = obj[field];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail(`字段 ${field} 必须是非负整数。`, lineNumber);
  }
  return value;
}

function assertNullableNonNegativeInteger(obj, field, lineNumber) {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}（允许显式置为 null）。`, lineNumber);
  }
  const value = obj[field];
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail(`字段 ${field} 必须是非负整数或 null。`, lineNumber);
  }
  return value;
}

function assertNullableNonNegativeNumber(obj, field, lineNumber) {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}（允许显式置为 null）。`, lineNumber);
  }
  const value = obj[field];
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    fail(`字段 ${field} 必须是非负有限数值或 null。`, lineNumber);
  }
  return value;
}

function assertNullableUnitRate(obj, field, lineNumber) {
  const value = assertNullableNonNegativeNumber(obj, field, lineNumber);
  if (value !== null && value > 1) {
    fail(`字段 ${field} 必须在 [0, 1] 区间内（收到 ${value}）。`, lineNumber);
  }
  return value;
}

function assertOptionalScore(obj, field, lineNumber) {
  if (!(field in obj) || obj[field] === undefined || obj[field] === null) {
    return null;
  }
  const value = obj[field];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    fail(`字段 ${field} 必须在 [0, 100] 区间内或为 null（收到 ${String(value)}）。`, lineNumber);
  }
  return value;
}

function assertStringArray(obj, field, lineNumber) {
  if (!(field in obj)) {
    fail(`缺少必填字段 ${field}。`, lineNumber);
  }
  const value = obj[field];
  if (!Array.isArray(value)) {
    fail(`字段 ${field} 必须是字符串数组。`, lineNumber);
  }
  const out = [];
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
 * 校验单条指标对象（与 agent-runner/src/metricsLogger.ts 规则完全对齐）。
 * 显式拒绝缺失字段、越界值以及 godMode=true 但 godModeTainted=false 的伪造记录。
 */
export function validateRunMetricRecord(raw, lineNumber = null) {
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
  const toolProfile = assertEnum(raw, "toolProfile", VALID_TOOL_PROFILES, lineNumber);
  const memoryMode = assertEnum(raw, "memoryMode", VALID_MEMORY_MODES, lineNumber);
  const sector = assertNonEmptyString(raw, "sector", lineNumber);
  const testType = assertEnum(raw, "testType", VALID_TEST_TYPES, lineNumber);
  const episodeCount = assertNonNegativeInteger(raw, "episodeCount", lineNumber);
  const godMode = assertBoolean(raw, "godMode", lineNumber);
  const godModeTainted = assertBoolean(raw, "godModeTainted", lineNumber);

  if (godMode && !godModeTainted) {
    fail("检测到 godMode=true 但 godModeTainted=false，拒绝接受未标记污染的记录。", lineNumber);
  }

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
    captured: assertNullableBoolean(raw, "captured", lineNumber),
    waveReached: assertNullableNonNegativeInteger(raw, "waveReached", lineNumber),
    humanInterventions: assertNullableNonNegativeInteger(raw, "humanInterventions", lineNumber),
    durationSec: assertNullableNonNegativeNumber(raw, "durationSec", lineNumber),
    deconstructReworkRate: assertNullableUnitRate(raw, "deconstructReworkRate", lineNumber),
    factoryActiveRatio: assertNullableUnitRate(raw, "factoryActiveRatio", lineNumber),
    oreUtilizationRate: assertNullableUnitRate(raw, "oreUtilizationRate", lineNumber),
    avgRecoverySec: assertNullableNonNegativeNumber(raw, "avgRecoverySec", lineNumber),
    toolCallsTotal: assertNullableNonNegativeInteger(raw, "toolCallsTotal", lineNumber),
    invalidToolCallRate: assertNullableUnitRate(raw, "invalidToolCallRate", lineNumber),
    promptTokens: assertNullableNonNegativeInteger(raw, "promptTokens", lineNumber),
    completionTokens: assertNullableNonNegativeInteger(raw, "completionTokens", lineNumber),
    estimatedCost: assertNullableNonNegativeNumber(raw, "estimatedCost", lineNumber),
    skillsUsed: assertStringArray(raw, "skillsUsed", lineNumber),
    skillReproPassRate: assertNullableUnitRate(raw, "skillReproPassRate", lineNumber),
    defenseScore: assertOptionalScore(raw, "defenseScore", lineNumber),
    autonomyScore: assertOptionalScore(raw, "autonomyScore", lineNumber),
  });
}

/** 解析整段 JSONL 文本；跳过纯空白行，任何非空坏行立即抛错拒收。 */
export function parseMetricsJsonl(content) {
  if (typeof content !== "string") {
    fail("JSONL 内容必须是字符串。", null);
  }
  if (content.trim() === "") {
    return [];
  }
  const lines = content.split(/\r?\n/);
  const records = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") {
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      fail(`JSON 解析失败：${err instanceof Error ? err.message : String(err)}`, i + 1);
    }
    records.push(validateRunMetricRecord(parsed, i + 1));
  }
  return records;
}

function normalizeScoringOptions(options = {}) {
  const maxRecoverySec = options.maxRecoverySec ?? DEFAULT_MAX_RECOVERY_SEC;
  const maxInterventions = options.maxInterventions ?? DEFAULT_MAX_INTERVENTIONS;
  if (typeof maxRecoverySec !== "number" || !Number.isFinite(maxRecoverySec) || maxRecoverySec <= 0) {
    throw new Error(`[INVALID_OPTION] maxRecoverySec 必须是大于 0 的有限数值（收到 ${String(maxRecoverySec)}）。`);
  }
  if (typeof maxInterventions !== "number" || !Number.isFinite(maxInterventions) || maxInterventions <= 0) {
    throw new Error(`[INVALID_OPTION] maxInterventions 必须是大于 0 的有限数值（收到 ${String(maxInterventions)}）。`);
  }
  return { maxRecoverySec, maxInterventions };
}

function buildDimension(meta, rawScore, source) {
  if (rawScore === null) {
    return {
      key: meta.key,
      label: meta.label,
      weight: meta.weight,
      score: null,
      rawScore: null,
      status: "insufficient_data",
      source,
    };
  }
  return {
    key: meta.key,
    label: meta.label,
    weight: meta.weight,
    score: round2(rawScore),
    rawScore,
    status: "ok",
    source,
  };
}

/**
 * 计算单局记录的 7 维评分明细与加权总分。
 * 任意维度缺失时 score 为 null（status: insufficient_data），且 totalScore 为 null。
 */
export function scoreRunRecord(record, options = {}) {
  const { maxRecoverySec, maxInterventions } = normalizeScoringOptions(options);

  const dims = {};

  // 1. 任务完成度（25%）：captured（true=100, false=0, null=缺失）
  const taskRaw = record.captured === null ? null : record.captured ? 100 : 0;
  dims.taskCompletion = buildDimension(
    DIMENSION_META[0],
    taskRaw,
    taskRaw === null ? "missing" : "captured",
  );

  // 2. 军事防御能力（20%）：直接读取 defenseScore，缺失保持 null，严禁瞎编
  const defRaw = record.defenseScore === null ? null : record.defenseScore;
  dims.militaryDefense = buildDimension(
    DIMENSION_META[1],
    defRaw,
    defRaw === null ? "missing" : "defenseScore",
  );

  // 3. 工业生产效率（15%）：factoryActiveRatio 与 oreUtilizationRate 均值 × 100
  const indParts = [];
  const indSources = [];
  if (record.factoryActiveRatio !== null) {
    indParts.push(record.factoryActiveRatio * 100);
    indSources.push("factoryActiveRatio");
  }
  if (record.oreUtilizationRate !== null) {
    indParts.push(record.oreUtilizationRate * 100);
    indSources.push("oreUtilizationRate");
  }
  const indRaw =
    indParts.length === 0 ? null : indParts.reduce((acc, v) => acc + v, 0) / indParts.length;
  dims.industrialEfficiency = buildDimension(
    DIMENSION_META[2],
    indRaw,
    indSources.length === 0 ? "missing" : indSources.join("+"),
  );

  // 4. 物流可靠性（10%）：(1 - deconstructReworkRate) × 100
  const logRaw =
    record.deconstructReworkRate === null ? null : (1 - record.deconstructReworkRate) * 100;
  dims.logisticsReliability = buildDimension(
    DIMENSION_META[3],
    logRaw,
    logRaw === null ? "missing" : "deconstructReworkRate",
  );

  // 5. 故障恢复能力（10%）：avgRecoverySec 线性映射 clamp(1 - sec / maxRecoverySec, 0, 1) × 100
  const recRaw =
    record.avgRecoverySec === null
      ? null
      : clamp01(1 - record.avgRecoverySec / maxRecoverySec) * 100;
  dims.faultRecovery = buildDimension(
    DIMENSION_META[4],
    recRaw,
    recRaw === null ? "missing" : "avgRecoverySec",
  );

  // 6. 知识迁移能力（10%）：skillReproPassRate × 100
  const ktRaw = record.skillReproPassRate === null ? null : record.skillReproPassRate * 100;
  dims.knowledgeTransfer = buildDimension(
    DIMENSION_META[5],
    ktRaw,
    ktRaw === null ? "missing" : "skillReproPassRate",
  );

  // 7. 自主决策能力（10%）：优先读取 autonomyScore；否则基于 humanInterventions 与 invalidToolCallRate 映射
  let autoRaw = null;
  let autoSource = "missing";
  if (record.autonomyScore !== null) {
    autoRaw = record.autonomyScore;
    autoSource = "autonomyScore";
  } else {
    const autoParts = [];
    const autoSources = [];
    if (record.humanInterventions !== null) {
      autoParts.push(clamp01(1 - record.humanInterventions / maxInterventions) * 100);
      autoSources.push("humanInterventions");
    }
    if (record.invalidToolCallRate !== null) {
      autoParts.push((1 - record.invalidToolCallRate) * 100);
      autoSources.push("invalidToolCallRate");
    }
    if (autoParts.length > 0) {
      autoRaw = autoParts.reduce((acc, v) => acc + v, 0) / autoParts.length;
      autoSource = autoSources.join("+");
    }
  }
  dims.autonomousDecision = buildDimension(DIMENSION_META[6], autoRaw, autoSource);

  let availableWeight = 0;
  let weightedSum = 0;
  let complete = true;
  for (const meta of DIMENSION_META) {
    const dim = dims[meta.key];
    if (dim.rawScore !== null) {
      availableWeight += meta.weight;
      weightedSum += dim.rawScore * (meta.weight / 100);
    } else {
      complete = false;
    }
  }

  return {
    runId: record.runId,
    status: complete ? "complete" : "insufficient_data",
    totalScore: complete ? round2(weightedSum) : null,
    availableWeight,
    dimensions: dims,
  };
}

function meanOfNullable(values) {
  const valid = values.filter((v) => v !== null);
  if (valid.length === 0) return null;
  return valid.reduce((acc, v) => acc + v, 0) / valid.length;
}

function sumOfNullable(values) {
  const valid = values.filter((v) => v !== null);
  if (valid.length === 0) return null;
  return valid.reduce((acc, v) => acc + v, 0);
}

/**
 * 基于已校验记录生成分轨评测报告。
 * 严格按 (toolProfile, model, sector) 聚合，自动隔离 godMode/godModeTainted 记录。
 */
export function buildEvaluationReport(records, options = {}) {
  const scoring = normalizeScoringOptions(options);
  const weightsSum = DIMENSION_META.reduce((acc, meta) => acc + meta.weight, 0);

  const quarantined = [];
  const groups = new Map();
  const toolProfilesSet = new Set();

  for (const record of records) {
    if (record.godMode || record.godModeTainted) {
      quarantined.push({
        runId: record.runId,
        timestamp: record.timestamp,
        toolProfile: record.toolProfile,
        model: record.model,
        sector: record.sector,
        reason: "god_mode_tainted",
      });
      continue;
    }

    toolProfilesSet.add(record.toolProfile);
    const key = JSON.stringify([record.toolProfile, record.model, record.sector]);
    if (!groups.has(key)) {
      groups.set(key, {
        toolProfile: record.toolProfile,
        model: record.model,
        sector: record.sector,
        runs: [],
      });
    }
    groups.get(key).runs.push(record);
  }

  const sortedGroups = [...groups.values()].sort((a, b) => {
    const pCmp = a.toolProfile.localeCompare(b.toolProfile);
    if (pCmp !== 0) return pCmp;
    const mCmp = a.model.localeCompare(b.model);
    if (mCmp !== 0) return mCmp;
    return a.sector.localeCompare(b.sector);
  });

  const tracks = sortedGroups.map((group) => {
    const scoredRuns = group.runs.map((run) => ({
      record: run,
      scored: scoreRunRecord(run, scoring),
    }));

    const dimensions = {};
    let availableWeight = 0;
    let weightedSum = 0;
    let allComplete = true;

    for (const meta of DIMENSION_META) {
      const sampleValues = scoredRuns
        .map((item) => item.scored.dimensions[meta.key].rawScore)
        .filter((v) => v !== null);
      if (sampleValues.length === 0) {
        allComplete = false;
        dimensions[meta.key] = {
          key: meta.key,
          label: meta.label,
          weight: meta.weight,
          score: null,
          status: "insufficient_data",
          sampleCount: 0,
          totalRuns: group.runs.length,
        };
      } else {
        const avgRaw = sampleValues.reduce((acc, v) => acc + v, 0) / sampleValues.length;
        availableWeight += meta.weight;
        weightedSum += avgRaw * (meta.weight / 100);
        dimensions[meta.key] = {
          key: meta.key,
          label: meta.label,
          weight: meta.weight,
          score: round2(avgRaw),
          status: "ok",
          sampleCount: sampleValues.length,
          totalRuns: group.runs.length,
        };
      }
    }

    const testTypes = {};
    let capturedCount = 0;
    let capturedKnownCount = 0;
    for (const run of group.runs) {
      testTypes[run.testType] = (testTypes[run.testType] ?? 0) + 1;
      if (run.captured !== null) {
        capturedKnownCount += 1;
        if (run.captured) capturedCount += 1;
      }
    }

    const avgWaveReached = meanOfNullable(group.runs.map((r) => r.waveReached));
    const avgDurationSec = meanOfNullable(group.runs.map((r) => r.durationSec));
    const totalEstimatedCost = sumOfNullable(group.runs.map((r) => r.estimatedCost));

    return {
      toolProfile: group.toolProfile,
      model: group.model,
      sector: group.sector,
      runCount: group.runs.length,
      status: allComplete ? "complete" : "insufficient_data",
      totalScore: allComplete ? round2(weightedSum) : null,
      availableWeight,
      dimensions,
      stats: {
        capturedCount,
        capturedKnownCount,
        avgWaveReached: avgWaveReached === null ? null : round2(avgWaveReached),
        avgDurationSec: avgDurationSec === null ? null : round2(avgDurationSec),
        totalToolCalls: sumOfNullable(group.runs.map((r) => r.toolCallsTotal)),
        totalPromptTokens: sumOfNullable(group.runs.map((r) => r.promptTokens)),
        totalCompletionTokens: sumOfNullable(group.runs.map((r) => r.completionTokens)),
        totalEstimatedCost: totalEstimatedCost === null ? null : round2(totalEstimatedCost),
        testTypes,
      },
      runs: scoredRuns.map(({ record, scored }) => ({
        runId: record.runId,
        timestamp: record.timestamp,
        memoryMode: record.memoryMode,
        testType: record.testType,
        status: scored.status,
        totalScore: scored.totalScore,
        availableWeight: scored.availableWeight,
        dimensions: Object.fromEntries(
          DIMENSION_META.map((meta) => [
            meta.key,
            {
              weight: meta.weight,
              score: scored.dimensions[meta.key].score,
              status: scored.dimensions[meta.key].status,
              source: scored.dimensions[meta.key].source,
            },
          ]),
        ),
      })),
    };
  });

  return {
    schemaVersion: METRICS_SCHEMA_VERSION,
    scoringConfig: {
      weights: { ...DIMENSION_WEIGHTS },
      weightsSum,
      maxRecoverySec: scoring.maxRecoverySec,
      maxInterventions: scoring.maxInterventions,
    },
    summary: {
      totalRecords: records.length,
      validRecords: records.length - quarantined.length,
      quarantinedCount: quarantined.length,
      trackCount: tracks.length,
      weightsSum,
      toolProfilesPresent: [...toolProfilesSet].sort(),
    },
    quarantined,
    tracks,
  };
}

/** 将评测报告渲染为可读的简体中文 Markdown 文本。 */
export function formatReportMarkdown(report) {
  const lines = [];
  lines.push("# MindustryMCP 7 维分轨评测报告");
  lines.push("");
  lines.push("> 口径声明：严格按 `(toolProfile, model, sector)` 分轨聚合，严禁混算不同 `toolProfile` 成绩；`godModeTainted=true` 记录已自动隔离，不计入任何轨道评分。");
  lines.push("");
  lines.push("## 汇总概况");
  lines.push("");
  lines.push(`- 总记录数：${report.summary.totalRecords}`);
  lines.push(`- 有效记录数：${report.summary.validRecords}`);
  lines.push(`- 已隔离污染记录数：${report.summary.quarantinedCount}`);
  lines.push(`- 独立轨道数：${report.summary.trackCount}`);
  lines.push(`- 7 维权重总和：${report.summary.weightsSum}`);
  lines.push(`- 涉及工具轨道（未混算）：${report.summary.toolProfilesPresent.length > 0 ? report.summary.toolProfilesPresent.join(", ") : "无"}`);
  lines.push(`- 评分参数：\`maxRecoverySec=${report.scoringConfig.maxRecoverySec}\`，\`maxInterventions=${report.scoringConfig.maxInterventions}\``);
  lines.push("");

  if (report.quarantined.length > 0) {
    lines.push("## 已隔离污染记录");
    lines.push("");
    lines.push("| runId | toolProfile | model | sector | reason |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const item of report.quarantined) {
      lines.push(`| ${item.runId} | ${item.toolProfile} | ${item.model} | ${item.sector} | ${item.reason} |`);
    }
    lines.push("");
  }

  lines.push("## 分轨 7 维评分");
  lines.push("");
  if (report.tracks.length === 0) {
    lines.push("暂无可评分的干净记录。");
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  for (const track of report.tracks) {
    const totalText =
      track.totalScore !== null
        ? `${track.totalScore.toFixed(2)} / 100`
        : `null（insufficient_data，availableWeight=${track.availableWeight}%）`;
    lines.push(`### 轨道：\`${track.toolProfile}\` / \`${track.model}\` / \`${track.sector}\``);
    lines.push("");
    lines.push(`- 样本局数：${track.runCount}`);
    lines.push(`- 轨道总分：${totalText}`);
    lines.push(`- 通关数：${track.stats.capturedCount} / ${track.stats.capturedKnownCount}`);
    lines.push("");
    lines.push("| 维度 | 权重 | 分数 | 状态 | 有效样本 |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const meta of DIMENSION_META) {
      const dim = track.dimensions[meta.key];
      const scoreText = dim.score === null ? "null" : dim.score.toFixed(2);
      lines.push(`| ${dim.label} | ${dim.weight}% | ${scoreText} | ${dim.status} | ${dim.sampleCount}/${dim.totalRuns} |`);
    }
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}

function parseCliArgs(argv) {
  const args = {
    input: null,
    format: "markdown",
    output: null,
    maxRecoverySec: DEFAULT_MAX_RECOVERY_SEC,
    maxInterventions: DEFAULT_MAX_INTERVENTIONS,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--input") {
      args.input = argv[++i] ?? null;
    } else if (token === "--format") {
      args.format = argv[++i] ?? null;
    } else if (token === "--output") {
      args.output = argv[++i] ?? null;
    } else if (token === "--max-recovery-sec") {
      args.maxRecoverySec = Number(argv[++i]);
    } else if (token === "--max-interventions") {
      args.maxInterventions = Number(argv[++i]);
    } else if (token === "--help" || token === "-h") {
      args.help = true;
    } else {
      throw new Error(`未知参数：${token}`);
    }
  }
  return args;
}

function printUsage() {
  return [
    "用法：node scripts/eval-report.mjs --input <jsonl> [--format json|markdown] [--output <path>] [--max-recovery-sec <num>] [--max-interventions <num>]",
  ].join("\n");
}

/** CLI 主入口。 */
export function main(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    process.stdout.write(`${printUsage()}\n`);
    return 0;
  }
  if (!args.input || args.input.trim() === "") {
    throw new Error(`缺少必填参数 --input <jsonl>。\n${printUsage()}`);
  }
  if (args.format !== "json" && args.format !== "markdown") {
    throw new Error(`参数 --format 仅支持 json 或 markdown（收到 ${String(args.format)}）。`);
  }

  const content = fs.readFileSync(args.input, "utf8");
  const records = parseMetricsJsonl(content);
  const report = buildEvaluationReport(records, {
    maxRecoverySec: args.maxRecoverySec,
    maxInterventions: args.maxInterventions,
  });

  const rendered =
    args.format === "json" ? `${JSON.stringify(report, null, 2)}\n` : formatReportMarkdown(report);

  if (args.output) {
    fs.mkdirSync(path.dirname(args.output), { recursive: true });
    fs.writeFileSync(args.output, rendered, "utf8");
  } else {
    process.stdout.write(rendered);
  }
  return 0;
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

if (isDirectExecution()) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}

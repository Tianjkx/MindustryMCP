#!/usr/bin/env node
/**
 * 对比两组受控评测输出（baseline vs candidate），生成各维度确定性差值矩阵。
 *
 * 设计约束：
 * - 零外部 npm 依赖，仅使用 Node.js 内置模块并复用 scripts/eval-report.mjs 校验与评分实现；
 * - 零入口副作用：仅在直接作为 CLI 脚本执行时解析参数并输出；
 * - 仅接受 JSON 或 JSONL 输入（evaluation/runs.jsonl 或 eval-report.mjs --format json 产出），显式拒绝 Markdown；
 * - 强制校验两组对照 toolProfile 一致、model 一致、sector 一致，且零 godModeTainted=true（任一失配立即非零退出）；
 * - 缺失维度或未实跑场景严格保留 null 与 executionStatus，严禁伪造显著性结论。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_MAX_INTERVENTIONS,
  DEFAULT_MAX_RECOVERY_SEC,
  DIMENSION_META,
  METRICS_SCHEMA_VERSION,
  TOOL_PROFILES,
  buildEvaluationReport,
  parseMetricsJsonl,
} from "./eval-report.mjs";

/** 未执行真实 LLM 对局时的标准状态标签。 */
export const EXECUTION_STATUS_NOT_RUN = "NOT_RUN_REQUIRES_LIVE_LLM";

/** 两组有效数据完成确定性差值计算时的状态标签。 */
export const EXECUTION_STATUS_COMPARED = "COMPARED";

const VALID_TOOL_PROFILES = new Set(TOOL_PROFILES);
const REJECTED_MARKDOWN_EXTENSIONS = new Set([".md", ".markdown", ".mdx"]);
const ALLOWED_JSONL_EXTENSIONS = new Set([".jsonl", ".ndjson"]);
const ALLOWED_JSON_EXTENSIONS = new Set([".json"]);

/** 评测对照专用异常（含稳定错误码）。 */
export class EvalCompareError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(`[${code}] ${message}`);
    this.name = "EvalCompareError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new EvalCompareError(code, message);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function round2(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function computeDelta(baseline, candidate) {
  if (baseline === null || candidate === null) {
    return null;
  }
  return round2(candidate - baseline);
}

function assertCleanNumberOrNull(value, label) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail("INVALID_REPORT_SCHEMA", `${label} 必须是有限数值或 null（收到 ${String(value)}）。`);
  }
  return value;
}

function assertNonEmptyString(value, label) {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    fail("INVALID_REPORT_SCHEMA", `${label} 必须是非空且无首尾空白的字符串。`);
  }
  return value;
}

/** 递归扫描对象内是否出现任何 godModeTainted=true 或 godMode=true 标记。 */
function assertNoTaintedFlags(node, label) {
  const visited = new WeakSet();
  const inspect = (value, currentPath, depth) => {
    if (value === null || typeof value !== "object" || depth > 12) {
      return;
    }
    if (visited.has(value)) {
      return;
    }
    visited.add(value);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        inspect(value[i], `${currentPath}[${i}]`, depth + 1);
      }
      return;
    }
    if (value.godModeTainted === true) {
      fail(
        "GOD_MODE_TAINTED_REJECTED",
        `${label} 在 ${currentPath}.godModeTainted 检测到 true，严禁将受污染记录纳入对照评测。`,
      );
    }
    if (value.godMode === true) {
      fail(
        "GOD_MODE_TAINTED_REJECTED",
        `${label} 在 ${currentPath}.godMode 检测到 true，严禁将作弊模式记录纳入对照评测。`,
      );
    }
    for (const [key, nested] of Object.entries(value)) {
      inspect(nested, `${currentPath}.${key}`, depth + 1);
    }
  };
  inspect(node, "$", 0);
}

/** 检测文本内容是否明显为 Markdown（即使误用 .json/.jsonl 扩展名也显式拒绝）。 */
function looksLikeMarkdown(content) {
  const trimmed = content.trimStart();
  if (trimmed === "") {
    return false;
  }
  if (/^#{1,6}\s+/.test(trimmed)) {
    return true;
  }
  if (/^>\s+/.test(trimmed)) {
    return true;
  }
  if (/^\|.+\|\s*\r?\n\|[\s:-]+\|/.test(trimmed)) {
    return true;
  }
  return false;
}

function normalizeTrackFromReport(track, label) {
  if (!isRecord(track)) {
    fail("INVALID_REPORT_SCHEMA", `${label} 轨道条目必须是 JSON 对象。`);
  }
  const toolProfile = assertNonEmptyString(track.toolProfile, `${label}.toolProfile`);
  if (!VALID_TOOL_PROFILES.has(toolProfile)) {
    fail(
      "INVALID_REPORT_SCHEMA",
      `${label}.toolProfile 非法：${toolProfile}（允许值：${TOOL_PROFILES.join(", ")}）`,
    );
  }
  const model = assertNonEmptyString(track.model, `${label}.model`);
  const sector = assertNonEmptyString(track.sector, `${label}.sector`);

  if (typeof track.runCount !== "number" || !Number.isInteger(track.runCount) || track.runCount < 0) {
    fail("INVALID_REPORT_SCHEMA", `${label}.runCount 必须是非负整数。`);
  }
  if (!isRecord(track.dimensions)) {
    fail("INVALID_REPORT_SCHEMA", `${label}.dimensions 必须是对象。`);
  }

  const dimensions = {};
  for (const meta of DIMENSION_META) {
    const rawDim = track.dimensions[meta.key];
    if (!isRecord(rawDim)) {
      dimensions[meta.key] = {
        key: meta.key,
        label: meta.label,
        weight: meta.weight,
        score: null,
        status: "insufficient_data",
      };
      continue;
    }
    const score = assertCleanNumberOrNull(rawDim.score, `${label}.dimensions.${meta.key}.score`);
    dimensions[meta.key] = {
      key: meta.key,
      label: meta.label,
      weight: meta.weight,
      score: score === null ? null : round2(score),
      status: score === null ? "insufficient_data" : "ok",
    };
  }

  const totalScore = assertCleanNumberOrNull(track.totalScore, `${label}.totalScore`);
  const statsRaw = isRecord(track.stats) ? track.stats : {};
  const capturedCount = assertCleanNumberOrNull(statsRaw.capturedCount, `${label}.stats.capturedCount`);
  const capturedKnownCount = assertCleanNumberOrNull(
    statsRaw.capturedKnownCount,
    `${label}.stats.capturedKnownCount`,
  );
  const capturedRate =
    capturedCount !== null && capturedKnownCount !== null && capturedKnownCount > 0
      ? round2((capturedCount / capturedKnownCount) * 100)
      : null;

  const memoryModesSet = new Set();
  const testTypesSet = new Set();
  if (Array.isArray(track.runs)) {
    for (const run of track.runs) {
      if (isRecord(run)) {
        if (typeof run.memoryMode === "string" && run.memoryMode.trim() !== "") {
          memoryModesSet.add(run.memoryMode.trim());
        }
        if (typeof run.testType === "string" && run.testType.trim() !== "") {
          testTypesSet.add(run.testType.trim());
        }
      }
    }
  }

  return {
    toolProfile,
    model,
    sector,
    runCount: track.runCount,
    status:
      typeof track.status === "string" && track.status.trim() !== ""
        ? track.status.trim()
        : totalScore === null
          ? "insufficient_data"
          : "complete",
    totalScore: totalScore === null ? null : round2(totalScore),
    availableWeight:
      typeof track.availableWeight === "number" && Number.isFinite(track.availableWeight)
        ? track.availableWeight
        : null,
    dimensions,
    stats: {
      capturedCount,
      capturedKnownCount,
      capturedRate,
      avgWaveReached: assertCleanNumberOrNull(statsRaw.avgWaveReached, `${label}.stats.avgWaveReached`),
      avgDurationSec: assertCleanNumberOrNull(statsRaw.avgDurationSec, `${label}.stats.avgDurationSec`),
      totalToolCalls: assertCleanNumberOrNull(statsRaw.totalToolCalls, `${label}.stats.totalToolCalls`),
      totalPromptTokens: assertCleanNumberOrNull(
        statsRaw.totalPromptTokens,
        `${label}.stats.totalPromptTokens`,
      ),
      totalCompletionTokens: assertCleanNumberOrNull(
        statsRaw.totalCompletionTokens,
        `${label}.stats.totalCompletionTokens`,
      ),
      totalEstimatedCost: assertCleanNumberOrNull(
        statsRaw.totalEstimatedCost,
        `${label}.stats.totalEstimatedCost`,
      ),
    },
    memoryModes: [...memoryModesSet].sort(),
    testTypes: [...testTypesSet].sort(),
  };
}

/**
 * 解析单侧评测输入（JSON 报告或 JSONL 原始运行记录），并立即拒绝 Markdown 与任何污染记录。
 */
export function parseComparisonInput(content, filePath, role, options = {}) {
  const label = `${role}(${filePath})`;
  const ext = path.extname(filePath).toLowerCase();

  if (REJECTED_MARKDOWN_EXTENSIONS.has(ext)) {
    fail(
      "MARKDOWN_INPUT_REJECTED",
      `${label} 为 Markdown 文件，对照工具仅接受 JSON 或 JSONL 输入，请先使用 eval-report.mjs --format json 或直接提供 runs.jsonl。`,
    );
  }
  if (!ALLOWED_JSON_EXTENSIONS.has(ext) && !ALLOWED_JSONL_EXTENSIONS.has(ext)) {
    fail(
      "INVALID_INPUT_FORMAT",
      `${label} 扩展名不受支持：${ext || "(无扩展名)"}，仅接受 .json、.jsonl 或 .ndjson。`,
    );
  }
  if (typeof content !== "string" || content.trim() === "") {
    fail("EMPTY_EVAL_INPUT", `${label} 内容为空，无法执行对照评测。`);
  }
  if (looksLikeMarkdown(content)) {
    fail(
      "MARKDOWN_INPUT_REJECTED",
      `${label} 内容疑似 Markdown 文本，对照工具仅接受合法 JSON 或 JSONL 输入。`,
    );
  }

  // 分支 A：JSONL 原始运行指标流
  if (ALLOWED_JSONL_EXTENSIONS.has(ext)) {
    let records;
    try {
      records = parseMetricsJsonl(content);
    } catch (err) {
      fail("INVALID_METRICS_RECORD", `${label} 解析失败：${err instanceof Error ? err.message : String(err)}`);
    }
    if (records.length === 0) {
      fail("EMPTY_EVAL_INPUT", `${label} 未包含任何指标记录。`);
    }
    for (const record of records) {
      if (record.godMode || record.godModeTainted) {
        fail(
          "GOD_MODE_TAINTED_REJECTED",
          `${label} 中记录 ${record.runId} 存在 godMode=${record.godMode} / godModeTainted=${record.godModeTainted}，严禁纳入对照评测。`,
        );
      }
    }
    const report = buildEvaluationReport(records, {
      maxRecoverySec: options.maxRecoverySec ?? DEFAULT_MAX_RECOVERY_SEC,
      maxInterventions: options.maxInterventions ?? DEFAULT_MAX_INTERVENTIONS,
    });
    if (report.tracks.length !== 1) {
      fail(
        "AMBIGUOUS_COMPARISON_TRACK",
        `${label} 包含 ${report.tracks.length} 个不同 (toolProfile, model, sector) 轨道；单侧对照输入必须仅含单一轨道。`,
      );
    }
    return {
      role,
      sourcePath: filePath,
      sourceFormat: "jsonl",
      executionStatus: EXECUTION_STATUS_COMPARED,
      hasTaintedRecords: false,
      track: normalizeTrackFromReport(report.tracks[0], label),
    };
  }

  // 分支 B：JSON 评测报告（eval-report.mjs --format json 产物）
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    fail(
      "INVALID_REPORT_SCHEMA",
      `${label} JSON 解析失败：${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!isRecord(parsed)) {
    fail("INVALID_REPORT_SCHEMA", `${label} JSON 根节点必须是对象（eval-report.mjs --format json 报告）。`);
  }

  // 先检查污染标记：包括 quarantined 列表、summary.quarantinedCount 与递归 godModeTainted=true。
  if (isRecord(parsed.summary)) {
    const qCount = parsed.summary.quarantinedCount;
    if (typeof qCount === "number" && qCount > 0) {
      fail(
        "GOD_MODE_TAINTED_REJECTED",
        `${label} summary.quarantinedCount=${qCount}，报告含受污染记录，严禁纳入对照评测。`,
      );
    }
  }
  if (Array.isArray(parsed.quarantined) && parsed.quarantined.length > 0) {
    fail(
      "GOD_MODE_TAINTED_REJECTED",
      `${label} 含 ${parsed.quarantined.length} 条已隔离污染记录（godModeTainted=true），严禁纳入对照评测。`,
    );
  }
  assertNoTaintedFlags(parsed, label);

  if (!Array.isArray(parsed.tracks)) {
    fail(
      "INVALID_REPORT_SCHEMA",
      `${label} 缺少 tracks 数组，仅接受 eval-report.mjs --format json 生成的报告或原始 JSONL。`,
    );
  }

  const executionStatus =
    typeof parsed.executionStatus === "string" && parsed.executionStatus.trim() !== ""
      ? parsed.executionStatus.trim()
      : null;

  if (parsed.tracks.length === 0) {
    if (executionStatus === EXECUTION_STATUS_NOT_RUN) {
      return {
        role,
        sourcePath: filePath,
        sourceFormat: "json",
        executionStatus: EXECUTION_STATUS_NOT_RUN,
        hasTaintedRecords: false,
        track: null,
      };
    }
    fail("EMPTY_EVAL_INPUT", `${label} 的 tracks 为空，且未标记 ${EXECUTION_STATUS_NOT_RUN}。`);
  }

  if (parsed.tracks.length !== 1) {
    fail(
      "AMBIGUOUS_COMPARISON_TRACK",
      `${label} 包含 ${parsed.tracks.length} 个不同 (toolProfile, model, sector) 轨道；单侧对照输入必须仅含单一轨道。`,
    );
  }

  return {
    role,
    sourcePath: filePath,
    sourceFormat: "json",
    executionStatus: executionStatus ?? EXECUTION_STATUS_COMPARED,
    hasTaintedRecords: false,
    track: normalizeTrackFromReport(parsed.tracks[0], label),
  };
}

/** 从磁盘路径加载并校验单侧对照输入。 */
export function loadComparisonInput(filePath, role, options = {}) {
  if (typeof filePath !== "string" || filePath.trim() === "") {
    fail("INVALID_CLI_ARGS", `缺少 --${role} 参数路径。`);
  }
  // 即使文件不存在，也先拒绝明确的 Markdown 扩展名，给出准确错误码。
  const ext = path.extname(filePath).toLowerCase();
  if (REJECTED_MARKDOWN_EXTENSIONS.has(ext)) {
    fail(
      "MARKDOWN_INPUT_REJECTED",
      `${role}(${filePath}) 为 Markdown 文件，对照工具仅接受 JSON 或 JSONL 输入。`,
    );
  }
  if (!fs.existsSync(filePath)) {
    fail("INPUT_FILE_NOT_FOUND", `找不到 --${role} 文件：${filePath}`);
  }
  const content = fs.readFileSync(filePath, "utf8");
  return parseComparisonInput(content, filePath, role, options);
}

/** 构建单个可空指标的确定性差值条目。 */
function buildMetricDelta(key, label, unit, baselineValue, candidateValue) {
  const delta = computeDelta(baselineValue, candidateValue);
  return {
    key,
    label,
    unit,
    baseline: baselineValue,
    candidate: candidateValue,
    delta,
    status: delta === null ? "insufficient_data" : "ok",
  };
}

/**
 * 执行 baseline vs candidate 的受控差值对照。
 * 强制校验：
 * - 零 godModeTainted=true；
 * - toolProfile / model / sector 严格一致；
 * - 缺项与未实跑状态严格保留 null，严禁伪造显著性结论。
 */
export function compareEvalSides(baselineSide, candidateSide) {
  if (baselineSide?.hasTaintedRecords || candidateSide?.hasTaintedRecords) {
    fail("GOD_MODE_TAINTED_REJECTED", "检测到受污染记录，拒绝生成对照报告。");
  }

  const baseTrack = baselineSide.track;
  const candTrack = candidateSide.track;
  const notRun =
    baselineSide.executionStatus === EXECUTION_STATUS_NOT_RUN ||
    candidateSide.executionStatus === EXECUTION_STATUS_NOT_RUN ||
    baseTrack === null ||
    candTrack === null;

  // 只要双侧存在轨道元数据，无论是否 NOT_RUN 均强制校验三元组一致。
  if (baseTrack !== null && candTrack !== null) {
    if (baseTrack.toolProfile !== candTrack.toolProfile) {
      fail(
        "TOOL_PROFILE_MISMATCH",
        `toolProfile 失配：baseline=${baseTrack.toolProfile} vs candidate=${candTrack.toolProfile}；禁止跨轨道混比。`,
      );
    }
    if (baseTrack.model !== candTrack.model) {
      fail(
        "MODEL_MISMATCH",
        `model 失配：baseline=${baseTrack.model} vs candidate=${candTrack.model}；禁止跨模型混比。`,
      );
    }
    if (baseTrack.sector !== candTrack.sector) {
      fail(
        "SECTOR_MISMATCH",
        `sector 失配：baseline=${baseTrack.sector} vs candidate=${candTrack.sector}；禁止跨地图/扇区混比。`,
      );
    }
  }

  const dimensions = {};
  for (const meta of DIMENSION_META) {
    const baseScore = notRun ? null : baseTrack.dimensions[meta.key]?.score ?? null;
    const candScore = notRun ? null : candTrack.dimensions[meta.key]?.score ?? null;
    const delta = computeDelta(baseScore, candScore);
    dimensions[meta.key] = {
      key: meta.key,
      label: meta.label,
      weight: meta.weight,
      baseline: baseScore,
      candidate: candScore,
      delta,
      status: delta === null ? "insufficient_data" : "ok",
    };
  }

  const baseTotal = notRun ? null : baseTrack.totalScore;
  const candTotal = notRun ? null : candTrack.totalScore;
  const totalDelta = computeDelta(baseTotal, candTotal);

  const metrics = {
    capturedRate: buildMetricDelta(
      "capturedRate",
      "通关率",
      "%",
      notRun ? null : baseTrack.stats.capturedRate,
      notRun ? null : candTrack.stats.capturedRate,
    ),
    avgWaveReached: buildMetricDelta(
      "avgWaveReached",
      "平均到达波次",
      "waves",
      notRun ? null : baseTrack.stats.avgWaveReached,
      notRun ? null : candTrack.stats.avgWaveReached,
    ),
    avgDurationSec: buildMetricDelta(
      "avgDurationSec",
      "平均对局耗时",
      "sec",
      notRun ? null : baseTrack.stats.avgDurationSec,
      notRun ? null : candTrack.stats.avgDurationSec,
    ),
    totalToolCalls: buildMetricDelta(
      "totalToolCalls",
      "总工具调用次数",
      "calls",
      notRun ? null : baseTrack.stats.totalToolCalls,
      notRun ? null : candTrack.stats.totalToolCalls,
    ),
    totalPromptTokens: buildMetricDelta(
      "totalPromptTokens",
      "总 Prompt Token",
      "tokens",
      notRun ? null : baseTrack.stats.totalPromptTokens,
      notRun ? null : candTrack.stats.totalPromptTokens,
    ),
    totalCompletionTokens: buildMetricDelta(
      "totalCompletionTokens",
      "总 Completion Token",
      "tokens",
      notRun ? null : baseTrack.stats.totalCompletionTokens,
      notRun ? null : candTrack.stats.totalCompletionTokens,
    ),
    totalEstimatedCost: buildMetricDelta(
      "totalEstimatedCost",
      "总估算成本",
      "usd",
      notRun ? null : baseTrack.stats.totalEstimatedCost,
      notRun ? null : candTrack.stats.totalEstimatedCost,
    ),
  };

  return {
    schemaVersion: METRICS_SCHEMA_VERSION,
    executionStatus: notRun ? EXECUTION_STATUS_NOT_RUN : EXECUTION_STATUS_COMPARED,
    matchedContext: {
      toolProfile: baseTrack?.toolProfile ?? candTrack?.toolProfile ?? null,
      model: baseTrack?.model ?? candTrack?.model ?? null,
      sector: baseTrack?.sector ?? candTrack?.sector ?? null,
      godModeTaintedCount: 0,
    },
    baseline: {
      sourcePath: baselineSide.sourcePath,
      sourceFormat: baselineSide.sourceFormat,
      executionStatus: baselineSide.executionStatus,
      runCount: baseTrack?.runCount ?? 0,
      memoryModes: baseTrack?.memoryModes ?? [],
      testTypes: baseTrack?.testTypes ?? [],
      status: baseTrack?.status ?? "insufficient_data",
      totalScore: baseTotal,
    },
    candidate: {
      sourcePath: candidateSide.sourcePath,
      sourceFormat: candidateSide.sourceFormat,
      executionStatus: candidateSide.executionStatus,
      runCount: candTrack?.runCount ?? 0,
      memoryModes: candTrack?.memoryModes ?? [],
      testTypes: candTrack?.testTypes ?? [],
      status: candTrack?.status ?? "insufficient_data",
      totalScore: candTotal,
    },
    totalScore: {
      baseline: baseTotal,
      candidate: candTotal,
      delta: totalDelta,
      status: totalDelta === null ? "insufficient_data" : "ok",
    },
    dimensions,
    metrics,
    significance: {
      computed: false,
      status: "not_computed",
      reason:
        "本工具仅输出确定性差值矩阵（candidate - baseline），不执行统计显著性检验；严禁在无充分实跑样本或未经检验时宣称显著性结论。",
    },
  };
}

function fmtValue(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return String(value);
}

function fmtDelta(value) {
  if (value === null || value === undefined) return "null";
  const text = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return value > 0 ? `+${text}` : text;
}

/** 将对照报告渲染为简体中文 Markdown 文本。 */
export function formatComparisonMarkdown(comparison) {
  const lines = [];
  lines.push("# MindustryMCP 跨会话盲测对照报告");
  lines.push("");
  lines.push(
    "> 口径声明：仅接受 JSON / JSONL 输入；强制校验 `toolProfile`、`model`、`sector` 三项一致且零 `godModeTainted=true`；缺失项与未实跑状态严格保留 `null`，严禁伪造显著性结论。",
  );
  lines.push("");
  lines.push("## 对照元信息");
  lines.push("");
  lines.push(`- 执行状态：\`${comparison.executionStatus}\``);
  lines.push(`- 对齐轨道：\`${comparison.matchedContext.toolProfile ?? "null"}\` / \`${comparison.matchedContext.model ?? "null"}\` / \`${comparison.matchedContext.sector ?? "null"}\``);
  lines.push(`- 受污染记录数：${comparison.matchedContext.godModeTaintedCount}`);
  lines.push(`- 统计显著性：\`${comparison.significance.status}\`（${comparison.significance.reason}）`);
  lines.push("");
  lines.push("| 组别 | 来源格式 | 执行状态 | 样本局数 | memoryModes | 总分 |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  lines.push(
    `| baseline | ${comparison.baseline.sourceFormat} | ${comparison.baseline.executionStatus} | ${comparison.baseline.runCount} | ${comparison.baseline.memoryModes.length > 0 ? comparison.baseline.memoryModes.join(", ") : "null"} | ${fmtValue(comparison.baseline.totalScore)} |`,
  );
  lines.push(
    `| candidate | ${comparison.candidate.sourceFormat} | ${comparison.candidate.executionStatus} | ${comparison.candidate.runCount} | ${comparison.candidate.memoryModes.length > 0 ? comparison.candidate.memoryModes.join(", ") : "null"} | ${fmtValue(comparison.candidate.totalScore)} |`,
  );
  lines.push("");
  lines.push("## 7 维评分差值矩阵（candidate - baseline）");
  lines.push("");
  lines.push("| 维度 | 权重 | Baseline | Candidate | Δ (C - B) | 状态 |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  lines.push(
    `| **综合总分** | 100% | ${fmtValue(comparison.totalScore.baseline)} | ${fmtValue(comparison.totalScore.candidate)} | ${fmtDelta(comparison.totalScore.delta)} | ${comparison.totalScore.status} |`,
  );
  for (const meta of DIMENSION_META) {
    const dim = comparison.dimensions[meta.key];
    lines.push(
      `| ${dim.label} | ${dim.weight}% | ${fmtValue(dim.baseline)} | ${fmtValue(dim.candidate)} | ${fmtDelta(dim.delta)} | ${dim.status} |`,
    );
  }
  lines.push("");
  lines.push("## 运行统计差值矩阵");
  lines.push("");
  lines.push("| 指标 | 单位 | Baseline | Candidate | Δ (C - B) | 状态 |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const metric of Object.values(comparison.metrics)) {
    lines.push(
      `| ${metric.label} | ${metric.unit} | ${fmtValue(metric.baseline)} | ${fmtValue(metric.candidate)} | ${fmtDelta(metric.delta)} | ${metric.status} |`,
    );
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function parseCliArgs(argv) {
  const args = {
    baseline: null,
    candidate: null,
    format: "markdown",
    output: null,
    maxRecoverySec: DEFAULT_MAX_RECOVERY_SEC,
    maxInterventions: DEFAULT_MAX_INTERVENTIONS,
    help: false,
  };
  const seen = new Set();

  const readValue = (flag, index) => {
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("-")) {
      fail("INVALID_CLI_ARGS", `参数 ${flag} 缺少取值。`);
    }
    if (seen.has(flag)) {
      fail("INVALID_CLI_ARGS", `参数 ${flag} 不得重复指定。`);
    }
    seen.add(flag);
    return next;
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--baseline") {
      args.baseline = readValue(token, i);
      i += 1;
    } else if (token === "--candidate") {
      args.candidate = readValue(token, i);
      i += 1;
    } else if (token === "--format") {
      args.format = readValue(token, i);
      i += 1;
    } else if (token === "--output") {
      args.output = readValue(token, i);
      i += 1;
    } else if (token === "--max-recovery-sec") {
      args.maxRecoverySec = Number(readValue(token, i));
      i += 1;
    } else if (token === "--max-interventions") {
      args.maxInterventions = Number(readValue(token, i));
      i += 1;
    } else if (token === "--help" || token === "-h") {
      args.help = true;
    } else {
      fail("INVALID_CLI_ARGS", `未知参数：${token}`);
    }
  }
  return args;
}

function printUsage() {
  return [
    "用法：node scripts/compare-eval-runs.mjs --baseline <json|jsonl> --candidate <json|jsonl> [--format json|markdown] [--output <path>] [--max-recovery-sec <num>] [--max-interventions <num>]",
  ].join("\n");
}

/** CLI 主入口。 */
export function main(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    process.stdout.write(`${printUsage()}\n`);
    return 0;
  }
  if (!args.baseline || !args.candidate) {
    fail("INVALID_CLI_ARGS", `必须同时提供 --baseline 与 --candidate。\n${printUsage()}`);
  }
  if (args.format !== "json" && args.format !== "markdown") {
    fail("INVALID_CLI_ARGS", `参数 --format 仅支持 json 或 markdown（收到 ${String(args.format)}）。`);
  }

  const scoringOptions = {
    maxRecoverySec: args.maxRecoverySec,
    maxInterventions: args.maxInterventions,
  };
  const baselineSide = loadComparisonInput(args.baseline, "baseline", scoringOptions);
  const candidateSide = loadComparisonInput(args.candidate, "candidate", scoringOptions);
  const comparison = compareEvalSides(baselineSide, candidateSide);

  const rendered =
    args.format === "json"
      ? `${JSON.stringify(comparison, null, 2)}\n`
      : formatComparisonMarkdown(comparison);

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

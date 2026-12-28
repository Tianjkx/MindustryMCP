import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  METRICS_SCHEMA_VERSION,
  MetricsLogger,
  MetricsValidationError,
  appendRunMetric,
  parseRunMetricLine,
  parseRunMetricsJsonl,
  readRunMetricsJsonl,
} from "../dist/metricsLogger.js";
import {
  DIMENSION_WEIGHTS,
  buildEvaluationReport,
  formatReportMarkdown,
  parseMetricsJsonl,
  scoreRunRecord,
} from "../../scripts/eval-report.mjs";

const EVAL_REPORT_SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "scripts",
  "eval-report.mjs",
);

function makeRunInput(overrides = {}) {
  return {
    runId: "run-001",
    timestamp: "2026-12-28T10:00:00.000Z",
    model: "model-alpha",
    toolProfile: "atomic",
    memoryMode: "learning",
    sector: "frozen-forest",
    testType: "independent_repro",
    episodeCount: 4,
    godMode: false,
    captured: true,
    waveReached: 15,
    humanInterventions: 2,
    durationSec: 600,
    deconstructReworkRate: 0.1,
    factoryActiveRatio: 0.8,
    oreUtilizationRate: 0.6,
    avgRecoverySec: 60,
    toolCallsTotal: 120,
    invalidToolCallRate: 0.05,
    promptTokens: 50000,
    completionTokens: 8000,
    estimatedCost: 0.42,
    skillsUsed: ["coal-power-grid", "graphite-line"],
    skillReproPassRate: 0.75,
    defenseScore: 80,
    autonomyScore: 90,
    ...overrides,
  };
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mindustry-metrics-test-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("7 维评分权重总和严格等于 100", () => {
  const sum = Object.values(DIMENSION_WEIGHTS).reduce((acc, w) => acc + w, 0);
  assert.equal(sum, 100);
  assert.deepEqual(DIMENSION_WEIGHTS, {
    taskCompletion: 25,
    militaryDefense: 20,
    industrialEfficiency: 15,
    logisticsReliability: 10,
    faultRecovery: 10,
    knowledgeTransfer: 10,
    autonomousDecision: 10,
  });
});

test("metricsLogger 支持 JSONL 追加写入、读取与 godMode 污染自动标记", () => {
  withTempDir((dir) => {
    const filePath = path.join(dir, "evaluation", "runs.jsonl");
    const logger = new MetricsLogger(filePath);

    assert.deepEqual(logger.readAll(), []);

    const clean = logger.append(makeRunInput({ runId: "clean-1" }));
    assert.equal(clean.schemaVersion, METRICS_SCHEMA_VERSION);
    assert.equal(clean.godMode, false);
    assert.equal(clean.godModeTainted, false);

    // 即使调用方漏传或显式传 godModeTainted=false，只要 godMode=true 必须强制标为污染。
    const tainted = appendRunMetric(
      filePath,
      makeRunInput({
        runId: "tainted-1",
        godMode: true,
        godModeTainted: false,
        defenseScore: undefined,
        autonomyScore: undefined,
      }),
    );
    assert.equal(tainted.godMode, true);
    assert.equal(tainted.godModeTainted, true);
    assert.equal(tainted.defenseScore, null);
    assert.equal(tainted.autonomyScore, null);

    const rows = readRunMetricsJsonl(filePath);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].runId, "clean-1");
    assert.equal(rows[1].runId, "tainted-1");
    assert.equal(rows[1].godModeTainted, true);

    // eval-report 的独立解析器应能读取完全一致的 JSONL 产物。
    const raw = fs.readFileSync(filePath, "utf8");
    const reparsed = parseMetricsJsonl(raw);
    assert.equal(reparsed.length, 2);
    assert.equal(reparsed[1].godModeTainted, true);
  });
});

test("metricsLogger 与 eval-report 对坏 JSONL 行及未标记污染行显式报错拒收", () => {
  const validLine = JSON.stringify({
    ...makeRunInput({ runId: "ok-1" }),
    schemaVersion: METRICS_SCHEMA_VERSION,
    godModeTainted: false,
  });

  const badCases = [
    ["损坏 JSON", "{not valid json"],
    ["缺失必填字段", JSON.stringify({ schemaVersion: 1, runId: "missing-fields" })],
    ["非法 toolProfile", JSON.stringify({ ...JSON.parse(validLine), toolProfile: "hybrid" })],
    ["越界比率 > 1", JSON.stringify({ ...JSON.parse(validLine), deconstructReworkRate: 1.2 })],
    ["负数耗时", JSON.stringify({ ...JSON.parse(validLine), durationSec: -5 })],
    ["越界 defenseScore", JSON.stringify({ ...JSON.parse(validLine), defenseScore: 105 })],
    ["godMode=true 却未标记污染", JSON.stringify({ ...JSON.parse(validLine), godMode: true, godModeTainted: false })],
    ["skillsUsed 非数组", JSON.stringify({ ...JSON.parse(validLine), skillsUsed: "coal" })],
  ];

  for (const [label, line] of badCases) {
    assert.throws(
      () => parseRunMetricLine(line, 3),
      (err) => err instanceof MetricsValidationError && err.message.includes("line 3"),
      `metricsLogger 应拒收：${label}`,
    );
    const content = `${validLine}\n\n${line}\n`;
    assert.throws(
      () => parseRunMetricsJsonl(content),
      (err) => err instanceof MetricsValidationError && err.message.includes("line 3"),
      `parseRunMetricsJsonl 应拒收：${label}`,
    );
    assert.throws(
      () => parseMetricsJsonl(content),
      (err) => err.code === "INVALID_METRICS_RECORD" && err.message.includes("line 3"),
      `eval-report parseMetricsJsonl 应拒收：${label}`,
    );
  }
});

test("7 维评分全维度手算断言（显式 autonomyScore 与回退公式）", () => {
  // 案例 A：全部 7 维齐全，显式提供 defenseScore=80 与 autonomyScore=90
  // - taskCompletion (25%): captured=true => 100  => 25.00
  // - militaryDefense (20%): defenseScore=80    => 16.00
  // - industrialEfficiency (15%): (0.8+0.6)/2*100=70 => 10.50
  // - logisticsReliability (10%): (1-0.1)*100=90 => 9.00
  // - faultRecovery (10%): (1-60/300)*100=80     => 8.00
  // - knowledgeTransfer (10%): 0.75*100=75       => 7.50
  // - autonomousDecision (10%): autonomyScore=90 => 9.00
  // 合计：25 + 16 + 10.5 + 9 + 8 + 7.5 + 9 = 85.00
  const recordA = parseRunMetricLine(
    JSON.stringify({
      ...makeRunInput(),
      schemaVersion: 1,
      godModeTainted: false,
    }),
  );
  const scoredA = scoreRunRecord(recordA, { maxRecoverySec: 300, maxInterventions: 10 });
  assert.equal(scoredA.status, "complete");
  assert.equal(scoredA.availableWeight, 100);
  assert.equal(scoredA.dimensions.taskCompletion.score, 100);
  assert.equal(scoredA.dimensions.militaryDefense.score, 80);
  assert.equal(scoredA.dimensions.industrialEfficiency.score, 70);
  assert.equal(scoredA.dimensions.logisticsReliability.score, 90);
  assert.equal(scoredA.dimensions.faultRecovery.score, 80);
  assert.equal(scoredA.dimensions.knowledgeTransfer.score, 75);
  assert.equal(scoredA.dimensions.autonomousDecision.score, 90);
  assert.equal(scoredA.dimensions.autonomousDecision.source, "autonomyScore");
  assert.equal(scoredA.totalScore, 85);

  // 案例 B：autonomyScore=null 时回退到 humanInterventions 与 invalidToolCallRate
  // - humanInterventions=2, maxInterventions=10 => (1 - 2/10)*100 = 80
  // - invalidToolCallRate=0.05 => (1 - 0.05)*100 = 95
  // - autonomousDecision = (80 + 95)/2 = 87.5 => 贡献 8.75
  // 合计：25 + 16 + 10.5 + 9 + 8 + 7.5 + 8.75 = 84.75
  const recordB = parseRunMetricLine(
    JSON.stringify({
      ...makeRunInput({ runId: "run-002", autonomyScore: null }),
      schemaVersion: 1,
      godModeTainted: false,
    }),
  );
  const scoredB = scoreRunRecord(recordB, { maxRecoverySec: 300, maxInterventions: 10 });
  assert.equal(scoredB.status, "complete");
  assert.equal(scoredB.dimensions.autonomousDecision.score, 87.5);
  assert.equal(scoredB.dimensions.autonomousDecision.source, "humanInterventions+invalidToolCallRate");
  assert.equal(scoredB.totalScore, 84.75);
});

test("缺失任意维度时保留 null（insufficient_data）且 totalScore 必须为 null", () => {
  const record = parseRunMetricLine(
    JSON.stringify({
      ...makeRunInput({
        runId: "incomplete-1",
        defenseScore: null,
        skillReproPassRate: null,
      }),
      schemaVersion: 1,
      godModeTainted: false,
    }),
  );
  const scored = scoreRunRecord(record);
  assert.equal(scored.status, "insufficient_data");
  assert.equal(scored.totalScore, null);
  assert.equal(scored.availableWeight, 70);
  assert.equal(scored.dimensions.militaryDefense.score, null);
  assert.equal(scored.dimensions.militaryDefense.status, "insufficient_data");
  assert.equal(scored.dimensions.knowledgeTransfer.score, null);
  assert.equal(scored.dimensions.knowledgeTransfer.status, "insufficient_data");

  const report = buildEvaluationReport([record]);
  assert.equal(report.tracks.length, 1);
  assert.equal(report.tracks[0].status, "insufficient_data");
  assert.equal(report.tracks[0].totalScore, null);
  assert.equal(report.tracks[0].availableWeight, 70);
  assert.equal(report.tracks[0].dimensions.militaryDefense.score, null);
  assert.equal(report.tracks[0].dimensions.militaryDefense.status, "insufficient_data");
});

test("buildEvaluationReport 按 (toolProfile, model, sector) 分轨不合分并隔离污染记录", () => {
  const records = [
    makeRunInput({ runId: "a1", toolProfile: "atomic", model: "m1", sector: "gz", defenseScore: 80 }),
    makeRunInput({ runId: "m1", toolProfile: "macro", model: "m1", sector: "gz", defenseScore: 100 }),
    makeRunInput({
      runId: "t1",
      toolProfile: "atomic",
      model: "m1",
      sector: "gz",
      godMode: true,
      godModeTainted: true,
      defenseScore: 100,
    }),
  ].map((row) =>
    parseRunMetricLine(
      JSON.stringify({
        ...row,
        schemaVersion: 1,
        godModeTainted: row.godMode === true || row.godModeTainted === true,
      }),
    ),
  );

  const report = buildEvaluationReport(records);
  assert.equal(report.summary.totalRecords, 3);
  assert.equal(report.summary.validRecords, 2);
  assert.equal(report.summary.quarantinedCount, 1);
  assert.equal(report.quarantined[0].runId, "t1");
  assert.equal(report.quarantined[0].reason, "god_mode_tainted");

  // atomic 与 macro 必须分开为两个轨道，不得混算总分。
  assert.equal(report.tracks.length, 2);
  assert.equal(report.tracks[0].toolProfile, "atomic");
  assert.equal(report.tracks[0].runCount, 1);
  assert.equal(report.tracks[0].dimensions.militaryDefense.score, 80);
  assert.equal(report.tracks[0].totalScore, 85);

  assert.equal(report.tracks[1].toolProfile, "macro");
  assert.equal(report.tracks[1].runCount, 1);
  assert.equal(report.tracks[1].dimensions.militaryDefense.score, 100);
  assert.equal(report.tracks[1].totalScore, 89);

  // 确保报告顶层不存在混算不同 toolProfile 的总分字段。
  assert.equal("overallScore" in report.summary, false);
  assert.equal("totalScore" in report.summary, false);

  const md = formatReportMarkdown(report);
  assert.match(md, /严禁混算不同 `toolProfile`/);
  assert.match(md, /已隔离污染记录数：1/);
  assert.match(md, /`atomic` \/ `m1` \/ `gz`/);
  assert.match(md, /`macro` \/ `m1` \/ `gz`/);
});

test("eval-report.mjs CLI 支持 JSON 与 Markdown 输出并对坏文件返回非零退出码", () => {
  withTempDir((dir) => {
    const inputPath = path.join(dir, "runs.jsonl");
    const badPath = path.join(dir, "bad.jsonl");

    appendRunMetric(inputPath, makeRunInput({ runId: "cli-atomic", toolProfile: "atomic" }));
    appendRunMetric(
      inputPath,
      makeRunInput({ runId: "cli-computed", toolProfile: "computed", defenseScore: null }),
    );
    appendRunMetric(inputPath, makeRunInput({ runId: "cli-tainted", godMode: true }));

    const jsonOut = execFileSync(
      process.execPath,
      [EVAL_REPORT_SCRIPT, "--input", inputPath, "--format", "json"],
      { encoding: "utf8" },
    );
    const parsed = JSON.parse(jsonOut);
    assert.equal(parsed.summary.totalRecords, 3);
    assert.equal(parsed.summary.validRecords, 2);
    assert.equal(parsed.summary.quarantinedCount, 1);
    assert.equal(parsed.summary.weightsSum, 100);
    assert.equal(parsed.tracks.length, 2);
    assert.equal(parsed.tracks[0].toolProfile, "atomic");
    assert.equal(parsed.tracks[0].totalScore, 85);
    assert.equal(parsed.tracks[1].toolProfile, "computed");
    assert.equal(parsed.tracks[1].totalScore, null);
    assert.equal(parsed.tracks[1].availableWeight, 80);

    const mdOut = execFileSync(
      process.execPath,
      [EVAL_REPORT_SCRIPT, "--input", inputPath, "--format", "markdown"],
      { encoding: "utf8" },
    );
    assert.match(mdOut, /# MindustryMCP 7 维分轨评测报告/);
    assert.match(mdOut, /insufficient_data/);
    assert.match(mdOut, /availableWeight=80%/);
    assert.match(mdOut, /cli-tainted/);

    fs.writeFileSync(badPath, "{broken-json\n", "utf8");
    assert.throws(() => {
      execFileSync(
        process.execPath,
        [EVAL_REPORT_SCRIPT, "--input", badPath, "--format", "json"],
        { encoding: "utf8", stdio: "pipe" },
      );
    });
  });
});

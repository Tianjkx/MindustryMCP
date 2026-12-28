import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  EXECUTION_STATUS_COMPARED,
  EXECUTION_STATUS_NOT_RUN,
  EvalCompareError,
  compareEvalSides,
  parseComparisonInput,
} from "../../scripts/compare-eval-runs.mjs";
import { loadTaskSuite, validateTaskSuite } from "../../scripts/run-eval-suite.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "..", "..");
const COMPARE_SCRIPT = path.join(REPO_ROOT, "scripts", "compare-eval-runs.mjs");
const EVAL_REPORT_SCRIPT = path.join(REPO_ROOT, "scripts", "eval-report.mjs");
const LEVEL4_SUITE_PATH = path.join(
  REPO_ROOT,
  "evaluation",
  "tasks",
  "level4-defense-and-blind.json",
);

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mindustry-compare-eval-test-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function makeMetricLine(overrides = {}) {
  return JSON.stringify({
    schemaVersion: 1,
    runId: "run-001",
    timestamp: "2026-12-28T12:00:00.000Z",
    model: "model-alpha",
    toolProfile: "computed",
    memoryMode: "none",
    sector: "frozenForest",
    testType: "novel_env",
    episodeCount: 1,
    godMode: false,
    godModeTainted: false,
    captured: true,
    waveReached: 8,
    humanInterventions: 4,
    durationSec: 600,
    deconstructReworkRate: 0.2,
    factoryActiveRatio: 0.6,
    oreUtilizationRate: 0.4,
    avgRecoverySec: 90,
    toolCallsTotal: 150,
    invalidToolCallRate: 0.1,
    promptTokens: 40000,
    completionTokens: 6000,
    estimatedCost: 0.4,
    skillsUsed: [],
    skillReproPassRate: 0.5,
    defenseScore: 70,
    autonomyScore: 80,
    ...overrides,
  });
}

function runCompareCli(args) {
  return spawnSync(process.execPath, [COMPARE_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
}

function runEvalReportJson(inputJsonlPath) {
  const res = spawnSync(
    process.execPath,
    [EVAL_REPORT_SCRIPT, "--input", inputJsonlPath, "--format", "json"],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );
  assert.equal(res.status, 0, res.stderr);
  return res.stdout;
}

test("Level 4 塔防与盲测规格文件通过校验且诚实标记未实跑", () => {
  const raw = JSON.parse(fs.readFileSync(LEVEL4_SUITE_PATH, "utf8"));
  const validated = validateTaskSuite(raw);
  const loaded = loadTaskSuite(LEVEL4_SUITE_PATH);
  assert.equal(validated.suiteId, "level4-defense-and-blind");
  assert.equal(loaded.executionStatus, EXECUTION_STATUS_NOT_RUN);
  assert.equal(raw.executionStatus, EXECUTION_STATUS_NOT_RUN);
  assert.equal(raw.metricsWritePolicy.allowWriteToRunsJsonlWithoutLiveRun, false);
  assert.equal(raw.isolation.port, 16568);
  assert.equal(raw.isolation.godMode, false);
  assert.equal(raw.isolation.allowSteamSaves, false);

  assert.ok(raw.tasks.length >= 6);
  for (const task of raw.tasks) {
    assert.equal(task.level, 4);
    assert.equal(task.requiresGodMode, false);
    assert.equal(task.toolProfile, "computed");
  }

  // 确认包含防线漏斗/弹药、predict_defense_wave、EMERGENCY_MODE 与冰冻森林盲测对照
  const taskIds = new Set(raw.tasks.map((t) => t.taskId));
  assert.ok(taskIds.has("L4-defense-funnel-and-ammo"));
  assert.ok(taskIds.has("L4-predict-defense-wave-coverage"));
  assert.ok(taskIds.has("L4-emergency-mode-preemption"));
  assert.ok(taskIds.has("L4-blind-frozen-forest-control-none"));
  assert.ok(taskIds.has("L4-blind-frozen-forest-candidate-learning"));

  const exp = raw.blindComparisonExperiment;
  assert.equal(exp.executionStatus, EXECUTION_STATUS_NOT_RUN);
  assert.equal(exp.sector, "frozenForest");
  assert.equal(exp.arms.baseline.memoryMode, "none");
  assert.equal(exp.arms.candidate.memoryMode, "learning");
  assert.equal(exp.controlledVariables.godMode, false);
  assert.deepEqual(exp.comparisonContract.acceptedInputFormats, ["json", "jsonl"]);
  assert.deepEqual(exp.comparisonContract.rejectedInputFormats, ["markdown", "md"]);
  assert.deepEqual(exp.comparisonContract.enforcedMatchingKeys, [
    "toolProfile",
    "model",
    "sector",
  ]);
});

test("JSONL 与 eval-report JSON 报告混合输入均支持，差值手算准确且不伪造显著性", () => {
  withTempDir((dir) => {
    const baseJsonl = path.join(dir, "baseline.jsonl");
    const baseJsonReport = path.join(dir, "baseline-report.json");
    const candJsonl = path.join(dir, "candidate.jsonl");

    // baseline 手算：
    // taskCompletion (25%): 100 => 25.00
    // militaryDefense (20%): 70 => 14.00
    // industrialEfficiency (15%): (0.6+0.4)/2*100 = 50 => 7.50
    // logisticsReliability (10%): (1-0.2)*100 = 80 => 8.00
    // faultRecovery (10%): (1-90/300)*100 = 70 => 7.00
    // knowledgeTransfer (10%): 0.5*100 = 50 => 5.00
    // autonomousDecision (10%): 80 => 8.00
    // totalScore = 25 + 14 + 7.5 + 8 + 7 + 5 + 8 = 74.50
    fs.writeFileSync(baseJsonl, `${makeMetricLine({ runId: "b1" })}\n`, "utf8");
    fs.writeFileSync(baseJsonReport, runEvalReportJson(baseJsonl), "utf8");

    // candidate 手算：
    // taskCompletion (25%): 100 => 25.00  (delta 0)
    // militaryDefense (20%): 85 => 17.00  (delta +15)
    // industrialEfficiency (15%): (0.8+0.6)/2*100 = 70 => 10.50 (delta +20)
    // logisticsReliability (10%): (1-0.1)*100 = 90 => 9.00 (delta +10)
    // faultRecovery (10%): (1-60/300)*100 = 80 => 8.00 (delta +10)
    // knowledgeTransfer (10%): 0.8*100 = 80 => 8.00 (delta +30)
    // autonomousDecision (10%): 90 => 9.00 (delta +10)
    // totalScore = 25 + 17 + 10.5 + 9 + 8 + 8 + 9 = 86.50 (delta +12)
    fs.writeFileSync(
      candJsonl,
      `${makeMetricLine({
        runId: "c1",
        memoryMode: "learning",
        testType: "cross_session",
        waveReached: 12,
        durationSec: 500,
        deconstructReworkRate: 0.1,
        factoryActiveRatio: 0.8,
        oreUtilizationRate: 0.6,
        avgRecoverySec: 60,
        toolCallsTotal: 110,
        promptTokens: 35000,
        completionTokens: 5000,
        estimatedCost: 0.32,
        skillsUsed: ["duo-ammo-line"],
        skillReproPassRate: 0.8,
        defenseScore: 85,
        autonomyScore: 90,
      })}\n`,
      "utf8",
    );

    const outJsonPath = path.join(dir, "comparison.json");
    const jsonRes = runCompareCli([
      "--baseline",
      baseJsonReport,
      "--candidate",
      candJsonl,
      "--format",
      "json",
      "--output",
      outJsonPath,
    ]);
    assert.equal(jsonRes.status, 0, jsonRes.stderr);

    const comparison = JSON.parse(fs.readFileSync(outJsonPath, "utf8"));
    assert.equal(comparison.executionStatus, EXECUTION_STATUS_COMPARED);
    assert.deepEqual(comparison.matchedContext, {
      toolProfile: "computed",
      model: "model-alpha",
      sector: "frozenForest",
      godModeTaintedCount: 0,
    });
    assert.deepEqual(comparison.baseline.memoryModes, ["none"]);
    assert.deepEqual(comparison.candidate.memoryModes, ["learning"]);
    assert.equal(comparison.totalScore.baseline, 74.5);
    assert.equal(comparison.totalScore.candidate, 86.5);
    assert.equal(comparison.totalScore.delta, 12);

    assert.equal(comparison.dimensions.taskCompletion.delta, 0);
    assert.equal(comparison.dimensions.militaryDefense.delta, 15);
    assert.equal(comparison.dimensions.industrialEfficiency.delta, 20);
    assert.equal(comparison.dimensions.logisticsReliability.delta, 10);
    assert.equal(comparison.dimensions.faultRecovery.delta, 10);
    assert.equal(comparison.dimensions.knowledgeTransfer.delta, 30);
    assert.equal(comparison.dimensions.autonomousDecision.delta, 10);

    assert.equal(comparison.metrics.avgWaveReached.delta, 4);
    assert.equal(comparison.metrics.avgDurationSec.delta, -100);
    assert.equal(comparison.metrics.totalToolCalls.delta, -40);
    assert.equal(comparison.metrics.totalEstimatedCost.delta, -0.08);
    assert.equal(comparison.metrics.capturedRate.delta, 0);

    assert.equal(comparison.significance.computed, false);
    assert.equal(comparison.significance.status, "not_computed");

    // 校验 Markdown CLI 输出
    const mdRes = runCompareCli([
      "--baseline",
      baseJsonl,
      "--candidate",
      candJsonl,
      "--format",
      "markdown",
    ]);
    assert.equal(mdRes.status, 0, mdRes.stderr);
    assert.match(mdRes.stdout, /# MindustryMCP 跨会话盲测对照报告/);
    assert.match(mdRes.stdout, /`COMPARED`/);
    assert.match(mdRes.stdout, /`not_computed`/);
    assert.match(mdRes.stdout, /\+12/);
  });
});

test("显式拒绝 Markdown 文件与伪装扩展名的 Markdown 文本", () => {
  withTempDir((dir) => {
    const baseJsonl = path.join(dir, "baseline.jsonl");
    const mdPath = path.join(dir, "candidate.md");
    const fakeJsonMd = path.join(dir, "disguised.json");
    const txtPath = path.join(dir, "notes.txt");

    fs.writeFileSync(baseJsonl, `${makeMetricLine({ runId: "b1" })}\n`, "utf8");
    fs.writeFileSync(mdPath, "# 评测报告\n\n| 维度 | 分数 |\n| --- | --- |\n", "utf8");
    fs.writeFileSync(fakeJsonMd, "# 伪装为 JSON 的 Markdown\n", "utf8");
    fs.writeFileSync(txtPath, "plain text", "utf8");

    const mdRes = runCompareCli(["--baseline", baseJsonl, "--candidate", mdPath]);
    assert.notEqual(mdRes.status, 0);
    assert.match(mdRes.stderr, /MARKDOWN_INPUT_REJECTED/);

    const fakeRes = runCompareCli(["--baseline", baseJsonl, "--candidate", fakeJsonMd]);
    assert.notEqual(fakeRes.status, 0);
    assert.match(fakeRes.stderr, /MARKDOWN_INPUT_REJECTED/);

    const txtRes = runCompareCli(["--baseline", baseJsonl, "--candidate", txtPath]);
    assert.notEqual(txtRes.status, 0);
    assert.match(txtRes.stderr, /INVALID_INPUT_FORMAT/);
  });
});

test("toolProfile / model / sector 任一失配立即非零退出", () => {
  withTempDir((dir) => {
    const baseJsonl = path.join(dir, "baseline.jsonl");
    const diffProfile = path.join(dir, "diff-profile.jsonl");
    const diffModel = path.join(dir, "diff-model.jsonl");
    const diffSector = path.join(dir, "diff-sector.jsonl");

    fs.writeFileSync(baseJsonl, `${makeMetricLine({ runId: "b1" })}\n`, "utf8");
    fs.writeFileSync(diffProfile, `${makeMetricLine({ runId: "c1", toolProfile: "macro" })}\n`, "utf8");
    fs.writeFileSync(diffModel, `${makeMetricLine({ runId: "c2", model: "model-beta" })}\n`, "utf8");
    fs.writeFileSync(diffSector, `${makeMetricLine({ runId: "c3", sector: "groundZero" })}\n`, "utf8");

    const pRes = runCompareCli(["--baseline", baseJsonl, "--candidate", diffProfile]);
    assert.notEqual(pRes.status, 0);
    assert.match(pRes.stderr, /TOOL_PROFILE_MISMATCH/);

    const mRes = runCompareCli(["--baseline", baseJsonl, "--candidate", diffModel]);
    assert.notEqual(mRes.status, 0);
    assert.match(mRes.stderr, /MODEL_MISMATCH/);

    const sRes = runCompareCli(["--baseline", baseJsonl, "--candidate", diffSector]);
    assert.notEqual(sRes.status, 0);
    assert.match(sRes.stderr, /SECTOR_MISMATCH/);
  });
});

test("JSONL 与 eval-report JSON 中出现任意 godModeTainted=true 均立即拒收", () => {
  withTempDir((dir) => {
    const baseJsonl = path.join(dir, "baseline.jsonl");
    const taintedJsonl = path.join(dir, "tainted.jsonl");
    const taintedReport = path.join(dir, "tainted-report.json");

    fs.writeFileSync(baseJsonl, `${makeMetricLine({ runId: "b1" })}\n`, "utf8");
    fs.writeFileSync(
      taintedJsonl,
      `${makeMetricLine({ runId: "c-clean" })}\n${makeMetricLine({ runId: "c-tainted", godMode: true, godModeTainted: true })}\n`,
      "utf8",
    );
    fs.writeFileSync(taintedReport, runEvalReportJson(taintedJsonl), "utf8");

    const jsonlRes = runCompareCli(["--baseline", baseJsonl, "--candidate", taintedJsonl]);
    assert.notEqual(jsonlRes.status, 0);
    assert.match(jsonlRes.stderr, /GOD_MODE_TAINTED_REJECTED/);

    const reportRes = runCompareCli(["--baseline", baseJsonl, "--candidate", taintedReport]);
    assert.notEqual(reportRes.status, 0);
    assert.match(reportRes.stderr, /GOD_MODE_TAINTED_REJECTED/);

    // 显式测试单独 godModeTainted=true（即便 godMode=false）也必须拒收
    assert.throws(
      () =>
        parseComparisonInput(
          `${makeMetricLine({ runId: "x1", godMode: false, godModeTainted: true })}\n`,
          "x.jsonl",
          "candidate",
        ),
      (err) => err instanceof EvalCompareError && err.code === "GOD_MODE_TAINTED_REJECTED",
    );
  });
});

test("缺项与 NOT_RUN_REQUIRES_LIVE_LLM 场景严格保留 null 不补零", () => {
  // 1. 单侧缺失 defenseScore 与 skillReproPassRate
  const baseSide = parseComparisonInput(
    `${makeMetricLine({ runId: "b1", defenseScore: null, estimatedCost: null })}\n`,
    "base.jsonl",
    "baseline",
  );
  const candSide = parseComparisonInput(
    `${makeMetricLine({ runId: "c1", memoryMode: "learning", skillReproPassRate: null })}\n`,
    "cand.jsonl",
    "candidate",
  );
  const partial = compareEvalSides(baseSide, candSide);
  assert.equal(partial.executionStatus, EXECUTION_STATUS_COMPARED);
  assert.equal(partial.totalScore.baseline, null);
  assert.equal(partial.totalScore.candidate, null);
  assert.equal(partial.totalScore.delta, null);
  assert.equal(partial.totalScore.status, "insufficient_data");
  assert.equal(partial.dimensions.militaryDefense.baseline, null);
  assert.equal(partial.dimensions.militaryDefense.delta, null);
  assert.equal(partial.dimensions.knowledgeTransfer.candidate, null);
  assert.equal(partial.dimensions.knowledgeTransfer.delta, null);
  assert.equal(partial.dimensions.industrialEfficiency.delta, 0);
  assert.equal(partial.metrics.totalEstimatedCost.delta, null);

  // 2. NOT_RUN_REQUIRES_LIVE_LLM 占位报告（tracks 为空）
  const notRunPayload = JSON.stringify({
    schemaVersion: 1,
    executionStatus: EXECUTION_STATUS_NOT_RUN,
    summary: { quarantinedCount: 0 },
    quarantined: [],
    tracks: [],
  });
  const notRunBase = parseComparisonInput(notRunPayload, "base.json", "baseline");
  const notRunCand = parseComparisonInput(notRunPayload, "cand.json", "candidate");
  const notRunComparison = compareEvalSides(notRunBase, notRunCand);
  assert.equal(notRunComparison.executionStatus, EXECUTION_STATUS_NOT_RUN);
  assert.equal(notRunComparison.totalScore.delta, null);
  for (const dim of Object.values(notRunComparison.dimensions)) {
    assert.equal(dim.baseline, null);
    assert.equal(dim.candidate, null);
    assert.equal(dim.delta, null);
    assert.equal(dim.status, "insufficient_data");
  }
  assert.equal(notRunComparison.significance.computed, false);
});

test("CLI 拒绝缺参数、非法 format、未知参数与多轨混合报告", () => {
  withTempDir((dir) => {
    const baseJsonl = path.join(dir, "baseline.jsonl");
    const multiTrackJsonl = path.join(dir, "multi-track.jsonl");
    fs.writeFileSync(baseJsonl, `${makeMetricLine({ runId: "b1" })}\n`, "utf8");
    fs.writeFileSync(
      multiTrackJsonl,
      `${makeMetricLine({ runId: "m1", toolProfile: "atomic" })}\n${makeMetricLine({ runId: "m2", toolProfile: "computed" })}\n`,
      "utf8",
    );

    assert.notEqual(runCompareCli(["--baseline", baseJsonl]).status, 0);
    assert.notEqual(
      runCompareCli(["--baseline", baseJsonl, "--candidate", baseJsonl, "--format", "csv"]).status,
      0,
    );
    assert.notEqual(
      runCompareCli(["--baseline", baseJsonl, "--candidate", baseJsonl, "--unknown"]).status,
      0,
    );
    const multiRes = runCompareCli(["--baseline", baseJsonl, "--candidate", multiTrackJsonl]);
    assert.notEqual(multiRes.status, 0);
    assert.match(multiRes.stderr, /AMBIGUOUS_COMPARISON_TRACK/);
  });
});

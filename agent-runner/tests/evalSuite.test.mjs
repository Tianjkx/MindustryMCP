import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  EvalSuiteError,
  ISOLATION_GAME_PORT,
  SUITE_SCHEMA_VERSION,
  assertIsolatedDir,
  loadTaskSuite,
  loadToolProfilesContract,
  prepareBaselines,
  resolveSuiteExecutionPlan,
  validateTaskSuite,
} from "../../scripts/run-eval-suite.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "..", "..");
const SUITE_PATH = path.join(REPO_ROOT, "evaluation", "tasks", "level1-3-industrial.json");
const RUNNER_SCRIPT = path.join(REPO_ROOT, "scripts", "run-eval-suite.mjs");
const GAME_PARAMS_DIR = path.join(REPO_ROOT, "MindustryAgent", "knowledge", "game-params");

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mindustry-eval-suite-test-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function withTempDirAsync(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mindustry-eval-suite-test-"));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function makeMinimalSuite(overrides = {}) {
  return {
    schemaVersion: SUITE_SCHEMA_VERSION,
    suiteId: "mini-suite",
    title: "最小测试任务集",
    description: "用于单元测试的最小任务集",
    gameVersion: "release build 160.9",
    isolation: {
      port: ISOLATION_GAME_PORT,
      godMode: false,
      allowSteamSaves: false,
      baselineReadOnly: true,
    },
    tasks: [
      {
        taskId: "T-01",
        level: 1,
        sector: "groundZero",
        map: "Ancient Caldera",
        toolProfile: "atomic",
        memoryMode: "none",
        goal: "测试采矿任务",
        maxSteps: 30,
        requiresGodMode: false,
        objectiveChecks: [
          {
            id: "c1",
            kind: "resource_delta",
            description: "核心铜增加",
            target: "copper",
            metric: "coreDelta",
            operator: ">",
            expected: 0,
          },
        ],
        expectedArtifacts: ["metrics.jsonl"],
      },
    ],
    ...overrides,
  };
}

function runCli(args) {
  return spawnSync(process.execPath, [RUNNER_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
}

test("真实 Level 1-3 任务集通过 Schema 校验并完整覆盖三级工业指标", () => {
  const suite = loadTaskSuite(SUITE_PATH);
  assert.equal(suite.schemaVersion, 1);
  assert.equal(suite.isolation.port, 16568);
  assert.equal(suite.isolation.godMode, false);
  assert.equal(suite.isolation.allowSteamSaves, false);

  const levels = new Set(suite.tasks.map((t) => t.level));
  assert.deepEqual([...levels].sort(), [1, 2, 3]);
  assert.ok(suite.tasks.length >= 6);

  for (const task of suite.tasks) {
    assert.equal(task.requiresGodMode, false);
    assert.ok(task.objectiveChecks.length > 0);
    assert.ok(task.expectedArtifacts.length > 0);
    assert.ok(task.maxSteps >= 1);
  }

  // 与真实导出游戏参数核对 Level 2 石墨压机配比公式一致
  const blocks = JSON.parse(fs.readFileSync(path.join(GAME_PARAMS_DIR, "blocks.json"), "utf8"));
  const items = JSON.parse(fs.readFileSync(path.join(GAME_PARAMS_DIR, "items.json"), "utf8"));
  const drill = blocks.find((b) => b.name === "mechanical-drill");
  const coal = items.find((i) => i.name === "coal");
  const press = blocks.find((b) => b.name === "graphite-press");
  const coalRatePerDrill = 4 / (drill.drillTimeSeconds + (50 / 60) * coal.hardness);
  const coalRequired = press.inputItems[0].amount / press.craftTimeSeconds;
  const expectedDrills = Math.ceil(coalRequired / coalRatePerDrill - 1e-9);

  const graphiteTask = suite.tasks.find((t) => t.taskId === "L2-graphite-press-ratio");
  assert.ok(graphiteTask);
  assert.equal(graphiteTask.ratioReference.inputs[0].drillsNeeded, expectedDrills);
});

test("Schema 校验显式拒绝 requiresGodMode=true、嵌套 godMode=true 与非法字段", () => {
  assert.throws(
    () =>
      validateTaskSuite(
        makeMinimalSuite({
          tasks: [{ ...makeMinimalSuite().tasks[0], requiresGodMode: true }],
        }),
      ),
    (err) => err instanceof EvalSuiteError && err.code === "GOD_MODE_FORBIDDEN",
  );

  assert.throws(
    () =>
      validateTaskSuite(
        makeMinimalSuite({
          tasks: [
            {
              ...makeMinimalSuite().tasks[0],
              nestedFixture: { runtime: { godMode: true } },
            },
          ],
        }),
      ),
    (err) => err instanceof EvalSuiteError && err.code === "GOD_MODE_FORBIDDEN",
  );

  assert.throws(
    () => validateTaskSuite(makeMinimalSuite({ schemaVersion: 2 })),
    (err) => err instanceof EvalSuiteError && err.code === "INVALID_SUITE_SCHEMA",
  );

  const dupTask = makeMinimalSuite().tasks[0];
  assert.throws(
    () => validateTaskSuite(makeMinimalSuite({ tasks: [dupTask, { ...dupTask }] })),
    (err) => err instanceof EvalSuiteError && err.code === "INVALID_SUITE_SCHEMA",
  );

  assert.throws(
    () =>
      validateTaskSuite(
        makeMinimalSuite({
          tasks: [{ ...makeMinimalSuite().tasks[0], level: 6 }],
        }),
      ),
    (err) => err instanceof EvalSuiteError && err.code === "INVALID_SUITE_SCHEMA",
  );

  assert.throws(
    () =>
      validateTaskSuite(
        makeMinimalSuite({
          tasks: [{ ...makeMinimalSuite().tasks[0], toolProfile: "ultra" }],
        }),
      ),
    (err) => err instanceof EvalSuiteError && err.code === "INVALID_TOOL_PROFILE",
  );

  assert.throws(
    () =>
      validateTaskSuite(
        makeMinimalSuite({
          tasks: [{ ...makeMinimalSuite().tasks[0], memoryMode: "omniscient" }],
        }),
      ),
    (err) => err instanceof EvalSuiteError && err.code === "INVALID_MEMORY_MODE",
  );

  assert.throws(
    () =>
      validateTaskSuite(
        makeMinimalSuite({
          tasks: [{ ...makeMinimalSuite().tasks[0], maxSteps: 0 }],
        }),
      ),
    (err) => err instanceof EvalSuiteError && err.code === "INVALID_SUITE_SCHEMA",
  );

  assert.throws(
    () =>
      validateTaskSuite(
        makeMinimalSuite({
          tasks: [{ ...makeMinimalSuite().tasks[0], objectiveChecks: [] }],
        }),
      ),
    (err) => err instanceof EvalSuiteError && err.code === "INVALID_SUITE_SCHEMA",
  );
});

test("轨道校验严禁混轨运行与隐式降级，且排除全部作弊和宿主生命周期工具", () => {
  const suite = loadTaskSuite(SUITE_PATH);
  const contract = loadToolProfilesContract();

  // 未传 --profile 时，混合声明 atomic/computed 必须被拒止
  assert.throws(
    () => resolveSuiteExecutionPlan(suite, { toolProfilesContract: contract }),
    (err) => err instanceof EvalSuiteError && err.code === "MIXED_TOOL_PROFILES",
  );

  // 试图在 atomic 轨道运行含 computed 任务的套件必须被拒止
  assert.throws(
    () => resolveSuiteExecutionPlan(suite, { profile: "atomic", toolProfilesContract: contract }),
    (err) => err instanceof EvalSuiteError && err.code === "PROFILE_DOWNGRADE_MISMATCH",
  );

  // 显式指定 computed 轨道后，整轮锁定单一轨道且无作弊工具/宿主生命周期工具
  const plan = resolveSuiteExecutionPlan(suite, {
    profile: "computed",
    toolProfilesContract: contract,
    now: "2026-12-28T12:00:00.000Z",
  });
  assert.equal(plan.profile, "computed");
  assert.equal(plan.godMode, false);
  assert.equal(plan.godModeTainted, false);
  assert.equal(plan.isolationPort, 16568);
  assert.equal(plan.mixedProfilePrevented, true);
  assert.equal(plan.enableVision, false);
  assert.equal(plan.allowCheatTools, false);
  assert.ok(plan.allowedTools.includes("inspect_logistics"));
  assert.ok(!plan.allowedTools.includes("route_conveyor"));
  assert.ok(!plan.allowedTools.includes("set_god_mode"));
  assert.ok(!plan.allowedTools.includes("launch_server"));
  assert.ok(!plan.allowedTools.includes("capture_viewport"));
  assert.ok(plan.tasks.every((t) => t.effectiveToolProfile === "computed"));
});

test("CLI dry-run 输出结构化隔离运行计划并落盘 eval-plan.json", () => {
  withTempDir((dir) => {
    const outDir = path.join(dir, "eval-out");
    const res = runCli([
      "--suite",
      SUITE_PATH,
      "--mode",
      "dry-run",
      "--profile",
      "computed",
      "--output",
      outDir,
    ]);
    assert.equal(res.status, 0, res.stderr);

    const stdoutPlan = JSON.parse(res.stdout);
    const filePlan = JSON.parse(fs.readFileSync(path.join(outDir, "eval-plan.json"), "utf8"));
    assert.deepEqual(stdoutPlan, filePlan);
    assert.equal(filePlan.executionStatus, "DRY_RUN_VALIDATED");
    assert.equal(filePlan.isolationPort, 16568);
    assert.equal(filePlan.godMode, false);
    assert.equal(filePlan.steamSavesTouched, false);
    assert.deepEqual(filePlan.levelsPresent, [1, 2, 3]);
    assert.equal(filePlan.uniqueBaselines.length, 1);
    assert.equal(filePlan.uniqueBaselines[0].map, "Ancient Caldera");
    assert.deepEqual(filePlan.uniqueBaselines[0].sectors, [
      "groundZero",
      "frozenForest",
      "craters",
    ]);
    assert.equal(filePlan.uniqueBaselines[0].taskIds.length, 6);
    assert.ok(filePlan.tasks.every((t) => t.baselineSlot === filePlan.uniqueBaselines[0].slot));
  });
});

test("CLI 拒绝非法参数、混轨参数、作弊任务集与非隔离路径", () => {
  // 缺少 --suite
  assert.notEqual(runCli(["--mode", "dry-run"]).status, 0);
  // 非法 --mode
  assert.notEqual(runCli(["--suite", SUITE_PATH, "--mode", "run-live"]).status, 0);
  // 非法 --profile
  assert.notEqual(
    runCli(["--suite", SUITE_PATH, "--mode", "dry-run", "--profile", "god"]).status,
    0,
  );
  // 重复 --profile（尝试混轨）
  assert.notEqual(
    runCli([
      "--suite",
      SUITE_PATH,
      "--mode",
      "dry-run",
      "--profile",
      "atomic",
      "--profile",
      "computed",
    ]).status,
    0,
  );
  // 未知参数
  assert.notEqual(
    runCli(["--suite", SUITE_PATH, "--mode", "dry-run", "--profile", "computed", "--cheat"]).status,
    0,
  );
  // 混轨任务集未传 --profile
  const mixedRes = runCli(["--suite", SUITE_PATH, "--mode", "dry-run"]);
  assert.notEqual(mixedRes.status, 0);
  assert.match(mixedRes.stderr, /MIXED_TOOL_PROFILES/);

  // Steam / 玩家存档路径拒止
  assert.throws(
    () => assertIsolatedDir("C:\\Program Files (x86)\\Steam\\steamapps\\common\\Mindustry\\saves"),
    (err) => err instanceof EvalSuiteError && err.code === "UNSAFE_SAVE_PATH",
  );
  assert.throws(
    () => assertIsolatedDir("C:\\Users\\demo\\AppData\\Roaming\\Mindustry\\saves"),
    (err) => err instanceof EvalSuiteError && err.code === "UNSAFE_SAVE_PATH",
  );

  // 含 requiresGodMode=true 的任务文件被 CLI 拒止
  withTempDir((dir) => {
    const badSuitePath = path.join(dir, "bad-suite.json");
    const badSuite = makeMinimalSuite({
      tasks: [{ ...makeMinimalSuite().tasks[0], requiresGodMode: true }],
    });
    fs.writeFileSync(badSuitePath, JSON.stringify(badSuite), "utf8");
    const res = runCli(["--suite", badSuitePath, "--mode", "dry-run", "--profile", "atomic"]);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /GOD_MODE_FORBIDDEN/);
  });
});

test("prepare-baselines 缺运行时诚实报错，且受控适配器可生成只读清单并收尾停止", async () => {
  await withTempDirAsync(async (dir) => {
    // 1. 传入缺少 runtime/dist 的空 repoRoot，验证缺运行时必须显式报错且不生成假清单
    const missingOut = path.join(dir, "missing-runtime-out");
    const emptyRepoRoot = path.join(dir, "empty-repo");
    fs.mkdirSync(emptyRepoRoot, { recursive: true });
    const missingSuite = loadTaskSuite(SUITE_PATH);
    await assert.rejects(
      () =>
        prepareBaselines({
          suite: missingSuite,
          profile: "computed",
          outputDir: missingOut,
          repoRoot: emptyRepoRoot,
        }),
      /BASELINE_RUNTIME_UNAVAILABLE/,
    );
    assert.equal(fs.existsSync(path.join(missingOut, "baselines-manifest.json")), false);

    // 2. 注入受控适配器，验证只读 .msav 复制、SHA-256 校验与 finally stop 清理
    const fakeRuntimeData = path.join(dir, "runtime", "server-data");
    const fakeSavesDir = path.join(fakeRuntimeData, "saves");
    fs.mkdirSync(fakeSavesDir, { recursive: true });
    let stopped = false;

    const outDir = path.join(dir, "prepared");
    const suite = loadTaskSuite(SUITE_PATH);
    const { manifest, manifestPath } = await prepareBaselines({
      suite,
      profile: "computed",
      outputDir: outDir,
      now: "2026-12-28T12:00:00.000Z",
      runtimeAdapter: {
        async start() {
          return { pid: 99999, dataDir: fakeRuntimeData, version: "release build 160.9" };
        },
        async saveBaseline(spec, serverMeta) {
          const filePath = path.join(serverMeta.dataDir, "saves", `${spec.slot}.msav`);
          fs.writeFileSync(filePath, `MOCK-MSAV:${spec.slot}`, "utf8");
          return { saveFilePath: filePath, worldSessionId: "ws-mock-1" };
        },
        async stop() {
          stopped = true;
        },
      },
    });

    try {
      assert.equal(stopped, true);
      assert.equal(fs.existsSync(manifestPath), true);
      assert.equal(manifest.isolationPort, 16568);
      assert.equal(manifest.godMode, false);
      assert.equal(manifest.steamSavesTouched, false);
      assert.equal(manifest.executionStatus, "BASELINES_READY_READONLY");
      assert.equal(manifest.baselines.length, 1);
      assert.equal(manifest.baselines[0].readOnly, true);
      assert.match(manifest.baselines[0].sha256, /^[0-9a-f]{64}$/);
      assert.equal(fs.existsSync(manifest.baselines[0].filePath), true);
    } finally {
      // 恢复写权限便于 Windows 下临时目录清理
      for (const entry of manifest.baselines) {
        if (fs.existsSync(entry.filePath)) {
          fs.chmodSync(entry.filePath, 0o666);
        }
      }
    }
  });
});

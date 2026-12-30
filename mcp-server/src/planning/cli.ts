import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  BenchmarkRunSchema,
  EvaluationResultSchema,
  RankingResultSchema,
} from "./contracts.js";
import {
  PlannerInputError,
  runThreeLayerBenchmark,
  solveFixture,
  STRATEGY_REGISTRATION_ORDER,
} from "./solver.js";
import type { BenchmarkLayerId, PlannerStrategy, SchedulingMode } from "./solver.js";

export interface PlannerCliSuccess {
  ok: true;
  result: unknown;
}

export interface PlannerCliFailure {
  ok: false;
  error: { code: string; message: string; path: string };
}

export type PlannerCliOutput = PlannerCliSuccess | PlannerCliFailure;

export interface PlannerCliResult {
  exitCode: number;
  output: PlannerCliOutput;
}

interface ParsedArgs {
  fixturePath: string;
  strategies: PlannerStrategy[];
  mode: SchedulingMode;
  budget: number;
  deterministic: boolean;
  benchmark: "all" | BenchmarkLayerId | null;
  rankingProfile: string;
}

const BENCHMARK_LAYERS = new Set<BenchmarkLayerId>([
  "fixed_drills",
  "end_to_end",
  "fixed_total_budget_best_of_ablation",
]);

function parseArgs(argv: readonly string[]): ParsedArgs {
  let fixturePath = "";
  let strategies = [...STRATEGY_REGISTRATION_ORDER];
  let mode: SchedulingMode = "fair_benchmark";
  let budget = 60;
  let deterministic = true;
  let benchmark: ParsedArgs["benchmark"] = null;
  let rankingProfile = "meet_target_balanced_v2";
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = (): string => {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--")) throw new PlannerInputError("INVALID_ARGUMENT", `Missing value for ${argument}`, argument);
      index += 1;
      return next;
    };
    if (argument === "--fixture") fixturePath = value();
    else if (argument === "--strategies") {
      const names = value().split(",").map((entry) => entry.trim()).filter(Boolean);
      if (names.length === 0 || names.some((entry) => !STRATEGY_REGISTRATION_ORDER.includes(entry as PlannerStrategy))) {
        throw new PlannerInputError("INVALID_STRATEGIES", "--strategies must contain registered strategy IDs", "--strategies");
      }
      strategies = names as PlannerStrategy[];
    } else if (argument === "--mode") {
      const parsed = value();
      if (parsed !== "fair_benchmark" && parsed !== "dynamic_best_of") {
        throw new PlannerInputError("INVALID_MODE", "--mode must be fair_benchmark or dynamic_best_of", "--mode");
      }
      mode = parsed;
    } else if (argument === "--budget") {
      const raw = value();
      budget = Number(raw);
      if (!Number.isInteger(budget) || budget < 1) throw new PlannerInputError("INVALID_BUDGET", "--budget must be a positive integer", "--budget");
    } else if (argument === "--benchmark") {
      const next = argv[index + 1];
      if (next !== undefined && BENCHMARK_LAYERS.has(next as BenchmarkLayerId)) {
        benchmark = next as BenchmarkLayerId;
        index += 1;
      } else benchmark = "all";
    } else if (argument === "--ranking-profile") rankingProfile = value();
    else if (argument === "--no-deterministic") deterministic = false;
    else if (argument === "--deterministic") deterministic = true;
    else throw new PlannerInputError("INVALID_ARGUMENT", `Unknown argument ${argument}`, argument);
  }
  if (fixturePath.length === 0) throw new PlannerInputError("MISSING_FIXTURE", "--fixture <path> is required", "--fixture");
  if (rankingProfile !== "meet_target_balanced_v2") {
    throw new PlannerInputError("UNSUPPORTED_RANKING_PROFILE", `${rankingProfile} is not enabled in the first CLI version`, "--ranking-profile");
  }
  return { fixturePath, strategies, mode, budget, deterministic, benchmark, rankingProfile };
}

function validateJsonRoundTrip(value: unknown): unknown {
  const roundTripped: unknown = JSON.parse(JSON.stringify(value));
  const inspect = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const entry of node) inspect(entry);
      return;
    }
    const object = node as Record<string, unknown>;
    if (typeof object.benchmarkRunId === "string") BenchmarkRunSchema.parse(node);
    else if (typeof object.evaluationVersion === "number" && typeof object.algorithmId === "string" && object.production !== undefined) EvaluationResultSchema.parse(node);
    else if (typeof object.rankingId === "string" && typeof object.profileId === "string" && typeof object.evaluationId === "string") RankingResultSchema.parse(node);
    for (const child of Object.values(object)) inspect(child);
  };
  inspect(roundTripped);
  return roundTripped;
}

/** 读取本地固定 fixture，执行一次求解或三层公平基准，并返回可往返 JSON。 */
export async function runPlannerCli(argv: readonly string[], cwd = process.cwd()): Promise<PlannerCliResult> {
  try {
    const args = parseArgs(argv);
    const fixtureFile = resolve(cwd, args.fixturePath);
    const raw = await readFile(fixtureFile, "utf8");
    let fixture: unknown;
    try {
      fixture = JSON.parse(raw);
    } catch (error) {
      throw new PlannerInputError("INVALID_JSON", error instanceof Error ? error.message : "Fixture is not valid JSON", args.fixturePath);
    }
    const output = args.benchmark === null
      ? { ok: true as const, result: solveFixture(fixture, { strategies: args.strategies, mode: args.mode, budget: args.budget, deterministic: args.deterministic }) }
      : {
        ok: true as const,
        result: (() => {
          const benchmark = runThreeLayerBenchmark(fixture as Parameters<typeof runThreeLayerBenchmark>[0], {
            strategies: args.strategies,
            budget: args.budget,
            deterministic: args.deterministic,
          });
          return args.benchmark === "all" ? benchmark : {
            fixtureId: benchmark.fixtureId,
            layers: benchmark.layers.filter((layer) => layer.layerId === args.benchmark),
          };
        })(),
      };
    return { exitCode: 0, output: validateJsonRoundTrip(output) as PlannerCliSuccess };
  } catch (error) {
    const failure = error instanceof PlannerInputError
      ? { code: error.code, message: error.message, path: error.path }
      : { code: "INVALID_INPUT", message: error instanceof Error ? error.message : String(error), path: "$" };
    return { exitCode: 2, output: { ok: false, error: failure } };
  }
}

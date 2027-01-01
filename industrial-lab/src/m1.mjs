import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { digest, loadOfficial, requireFact } from "./build.mjs";

export const options = {
  budget: 36, deterministic: true, mode: "fair_benchmark", spatialMode: "end_to_end", wallTimeMs: 10000,
  strategies: ["independent_astar", "comb_layout", "bridge_lattice", "shared_trunk_dijkstra",
    "partitioned_outlets", "joint_beam_search"],
};

export function legacyScenario(task) {
  const { fixture, origin, checksum } = task.document;
  requireFact(digest(fixture) === checksum && fixture.fixtureId === task.expected.fixtureId
    && fixture.fixtureVersion === "1", "M1 样本版本、题号或摘要不符");
  const input = { fixture, options };
  return { kind: "m1", input, inputDigest: digest({ input, terrainEdits: [] }),
    source: { kind: "fixture", origin, patch: [], terrainEdits: [] } };
}

// 适配路径只调用正式求解器，不将旧采矿题转换成整厂需求。
export async function solveLegacy(root, scenario) {
  const api = await loadOfficial(root);
  const { fixture, options } = scenario.input;
  return legacyResult(root, api.solveFixture(fixture, options));
}

export async function legacyResult(root, solution) {
  const schemas = await import(pathToFileURL(join(root, "mcp-server/dist/planning/contracts.js")));
  const best = solution.bestOf.bestCandidate;
  if (best) {
    schemas.EvaluationResultSchema.parse(JSON.parse(JSON.stringify(best.evaluation)));
    schemas.RankingResultSchema.parse(JSON.parse(JSON.stringify(best.ranking)));
  }
  return { solution, checks: { legality: best?.evaluation.feasibility.status ?? "unknown",
    delivery: best?.evaluation.target.status ?? "unknown", inputs: "not_applicable" } };
}

export function legacyFacts({ solution: s }) {
  const { request, bestOf } = s;
  const best = bestOf.bestCandidate;
  const e = best?.evaluation;
  return {
    fixtureId: s.fixtureId, snapshotId: request.snapshotRef.snapshotId,
    ore: request.target.oreResourceId, rate: request.target.targetRate.value,
    valid: request.snapshotRef.source.fixtureId === s.fixtureId && request.snapshotRef.status === "CURRENT"
      && s.spatial.evidence.snapshotId === request.snapshotRef.snapshotId && s.spatial.status === "FEASIBLE"
      && s.productionDemand.branches.length > 0 && request.target.coreFacilityId === "core"
      && request.target.targetRate.unit === "item/s" && s.strictReplay && bestOf.mode === options.mode
      && bestOf.budgetTotal === options.budget && request.budget.wallTimeMs.value === options.wallTimeMs
      && digest(bestOf.strategyStats.map(r => r.strategy)) === digest(options.strategies)
      && bestOf.strategyStats.every(r => r.searchStatus && Array.isArray(r.truncatedBy))
      && !!bestOf.status && Array.isArray(bestOf.truncatedBy)
      && e?.feasibility.status === "valid" && e.target.status === "met"
      && digest(e.snapshotRef) === digest(request.snapshotRef) && e.target.gapRate.value === 0
      && e.target.achievedCoreInputRate.value >= request.target.targetRate.value
      && best.ranking.evaluationId === e.evaluationId && best.ranking.status === "scored"
      && Number.isFinite(best.ranking.score),
  };
}

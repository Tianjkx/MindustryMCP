import { digest, requireFact } from "./build.mjs";

// 软指标按单题、单项比较。任何一项退化都不能用另一题的增益抵销。
export function regression(base, current, thresholds = {}) {
  const changes = [];
  if (base.identity !== current.identity) return { changedInput: true, changes, failed: false };
  requireFact(thresholds && typeof thresholds === "object" && !Array.isArray(thresholds), "阈值必须按指标配置");
  const material = key => /(^|\/)item:/.test(key);
  const keys = new Set([...Object.keys(base.metrics), ...Object.keys(current.metrics).filter(material)]);
  for (const key of Object.keys(thresholds)) {
    requireFact(keys.has(key) && Number.isFinite(thresholds[key]) && thresholds[key] >= 0,
      "回归阈值必须是已知指标的非负增量");
  }
  if (base.met && !current.met) changes.push({ key: "met", before: true, after: current.met, blocking: true });
  for (const key of keys) {
    // 只在同一设施的完整建材清单内补零。缺失支路、缺失清单或未知数量均不补零。
    const value = sample => {
      if (Object.hasOwn(sample.metrics, key)) return sample.metrics[key];
      const scope = key.slice(0, key.lastIndexOf("/") + 1);
      if (material(key) && (sample.materialScopes?.includes(scope) ??
          Object.keys(sample.metrics).some(k => material(k) && k.startsWith(scope)))) return 0;
    };
    const before = value(base), after = value(current);
    const comparable = key !== "elapsedMs" || (!!base.environment && !!current.environment
      && digest(base.environment) === digest(current.environment));
    const threshold = thresholds[key] ?? null;
    const missing = !Number.isFinite(before) || !Number.isFinite(after);
    if (missing || !comparable || Math.abs(after - before) > 1e-9) {
      changes.push({ key, before, after: after ?? null, comparable, threshold,
        blocking: missing || (comparable && threshold !== null && after - before > threshold) });
    }
  }
  return { changes, failed: changes.some(c => c.blocking) };
}

export function baselineCheck(record, environment) {
  const call = record.calls.adapter;
  const { solution, routes, checks } = call.result;
  const metrics = { elapsedMs: call.elapsedMs };
  const materialScopes = [];
  function construction(scope, rows, tiles) {
    requireFact(Array.isArray(rows) && Number.isFinite(tiles) && tiles >= 0, "缺少必测建材或占地证据");
    materialScopes.push(scope);
    metrics[scope + "tiles"] = tiles;
    for (const row of rows) {
      requireFact(row.materialId?.startsWith("item:") && Number.isFinite(row.amount) && row.amount >= 0,
        "建材证据不完整");
      metrics[scope + row.materialId] = row.amount;
    }
  }
  if (solution) {
    const best = solution.bestOf.bestCandidate;
    metrics.J = best?.ranking.score;
    const tiles = best?.evaluation.space.additionalFootprintTiles;
    requireFact(tiles?.state === "known" && tiles.unit === "tile", "旧 M1 缺少必测占地证据");
    construction("", best.evaluation.costs.newConstruction, tiles.value);
  } else for (const c of routes.candidates) {
    const prefix = c.fragment.demandId + "@" + c.fragment.consumerIndex + "/";
    construction(prefix, c.newConstruction, c.additionalFootprintTiles);
    if (c.ranking.status === "scored") metrics[prefix + "J"] = c.ranking.score;
  }
  return { materialScopes, identity: digest([record.scenario.inputDigest, record.config]), environment, metrics,
    met: solution ? checks.delivery === "met" : checks?.inputs === "met" && checks.delivery !== "unmet" };
}

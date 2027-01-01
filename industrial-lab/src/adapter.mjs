import { loadOfficial } from "./build.mjs";
import { auditCoverage, demandRequest, offlineReadings, powerFor, summarizeChecks, usable } from "./scenario.mjs";

// 唯一的日常复评入口。只组织正式接口的参数及证据，保留所有原始判定与未评分原因。
export async function evaluate(root, scenario) {
  const api = await loadOfficial(root);
  const { input } = scenario;
  const snapshot = api.replayIndustrialSnapshot(input.snapshot);
  const demand = api.computeIndustrialDemand(demandRequest(snapshot, input.request));
  const routes = api.checkIndustrialRouteSet({ snapshot, demand, capacity: input.capacity ?? undefined }, input.routes);
  const coverage = auditCoverage(demand, snapshot, input.routes, routes, scenario.source.invalidatedRoutes);
  const valid = routes.candidates.filter(c => usable(c, scenario.source));
  const drills = valid.flatMap(c => c.drills);
  const coal = valid.map(c => c.coalRoute).filter(Boolean);
  const supply = api.assessIndustrialSupply(demand, drills);
  const evidence = powerFor(api, scenario, routes, drills, coal);
  const power = api.assessIndustrialPower(demand, evidence);
  const readings = offlineReadings(input);
  if (routes.status === "valid" && coverage.complete) {
    for (const c of routes.candidates) {
      if (c.destination.kind !== "core") continue;
      const row = demand.sourceDemands.find(d => d.id === c.fragment.demandId);
      readings.push({ targetId: row.targetId, resourceId: row.resourceId, coreFacilityId: c.destination.facilityId,
        achievedCoreInputRate: c.deliveredRate });
    }
  }
  const deliveries = api.assessIndustrialDeliveries(demand, readings);
  const result = { demand, routes, coverage, supply, power, deliveries, upstream: input.upstream,
    assumedUpstream: input.assumedUpstream, powerEvidence: evidence, deliveryEvidence: readings };
  return { ...result, checks: summarizeChecks(scenario, result) };
}

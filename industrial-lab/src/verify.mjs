import { join } from "node:path";
import { digest, lab, loadOfficial, readJson, requireFact } from "./build.mjs";
import { auditCoverage, documentFor, gridFits, offlineReadings, summarizeChecks, templateFor, usable } from "./scenario.mjs";

// 预期的数值只来自套件。此处校验必备字段，防止漏项后自动缩小核对范围。
function expectedShape(item, template) {
  const e = item.expected;
  const silicon = template.id === "silicon";
  const negative = item.id.endsWith("-negative");
  const routes = silicon ? ["smelter-coal", "smelter-sand", "generator-1-coal", "generator-2-coal"] : ["copper-core"];
  const finite = (row, names) => names.every(k => Number.isFinite(row?.[k]));
  if (!e || e.product !== template.product || !Number.isFinite(e.target) || !e.inputs || !e.delivery || !e.power ||
      !Array.isArray(e.missing) || !Array.isArray(e.powerIssues) || e.powerIssues.length !== Number(silicon && negative)
      || e.powerIssues.some(i => !i?.code || !i.subject || !i.status) || Object.keys(e.routes ?? {}).length !== routes.length) return false;
  for (const key of routes) {
    const r = e.routes[key];
    if (!r?.receiver || !r.item || !r.status || !finite(r, ["required", "supply", "delivered", "gap", "copper", "tiles"])
        || !Array.isArray(r.assigned) || r.assigned.length !== (silicon ? 1 : 2) || !r.assigned.every(Number.isFinite)) return false;
  }
  if (silicon) return Array.isArray(e.upstream) && e.upstream.length === 2 && e.upstream.every(Number.isFinite)
    && ["generator-1", "generator-2"].every(id => finite(e.generators?.[id],
      ["requiredCoalPerSec", "availableCoalPerSec", "gap", "stablePowerPerSec"]));
  return !negative || (e.limit?.code && finite(e.limit, ["x", "y", "intent", "capacity", "assigned"]));
}

export function smokeSuite() {
  const suite = readJson(join(lab, "fixtures", "smoke.json"));
  const required = ["copper-positive", "copper-negative", "silicon-positive", "silicon-negative"];
  requireFact(suite.id === "smoke" && suite.schemaVersion === 1 && suite.version === "1.0"
    && suite.config?.mode === "fixed_candidate" && suite.config.unit === "item/s" && suite.config.toolProfile === "computed"
    && suite.config.evaluation === "meet_target_balanced_v2" && suite.config.budget === 0 && suite.config.seed === 0
    && suite.cases?.length === required.length && required.every((id, i) => suite.cases[i]?.id === id),
  "smoke 清单、规则或四题分母不匹配");
  const tasks = suite.cases.map(c => {
    const template = templateFor(c.template);
    requireFact(c.version === template.version && c.id.startsWith(template.id + "-") && expectedShape(c, template),
      c.id + " 样本版本或预期不匹配");
    return { id: c.id, expected: c.expected, document: documentFor(template, c.id) };
  });
  return { suite: suite.id, version: suite.version, digest: digest(suite), config: suite.config, tasks };
}

// 单独的工作进程直接调用冻结模块。无需导入适配器，也不消费适配器的结果或缓存。
export async function direct(root, scenario) {
  const api = await loadOfficial(root);
  const { replayIndustrialSnapshot, computeIndustrialDemand, checkIndustrialRouteSet,
    assessIndustrialPower, assessIndustrialSupply, assessIndustrialDeliveries } = api;
  const { input } = scenario;
  const s = replayIndustrialSnapshot(input.snapshot);
  const demand = computeIndustrialDemand({
    ...input.request, snapshotRef: s.snapshotRef, buildCostMultiplier: s.buildCostMultiplier,
    recipeFacts: s.recipeFacts, coalFuel: s.coalFuel, generatorPower: s.generatorPower,
  });
  const routes = checkIndustrialRouteSet({ snapshot: s, demand, ...(input.capacity && { capacity: input.capacity }) }, input.routes);
  const coverage = auditCoverage(demand, s, input.routes, routes, scenario.source.invalidatedRoutes);
  const drills = [], coalRoutes = [];
  const deliveryEvidence = offlineReadings(input);
  for (const candidate of routes.candidates) {
    if (!usable(candidate, scenario.source)) continue;
    drills.push(...candidate.drills);
    if (candidate.coalRoute) coalRoutes.push(candidate.coalRoute);
    if (routes.status === "valid" && coverage.complete && candidate.destination.kind === "core") {
      const row = demand.sourceDemands.find(r => r.id === candidate.fragment.demandId);
      deliveryEvidence.push({ targetId: row.targetId, resourceId: row.resourceId, coreFacilityId: s.core.facilityId,
        achievedCoreInputRate: candidate.deliveredRate });
    }
  }
  const supply = assessIndustrialSupply(demand, drills);
  const deliveries = assessIndustrialDeliveries(demand, deliveryEvidence);
  let powerEvidence = null;
  if (input.power?.team === s.rules.team && routes.status === "valid" && coalRoutes.length
      && !scenario.source.invalidatedRoutes.length && gridFits(api, input, routes)) {
    const members = input.power.placements?.filter(p => ["silicon-smelter", "combustion-generator"].includes(p.block));
    const receivers = routes.layout.placements.filter(p => ["silicon-smelter", "combustion-generator"].includes(p.blockId));
    if (members?.length === receivers.length && receivers.every(r => members.some(m => m.id === r.facilityId
        && m.block === r.blockId && m.x === r.position.x && m.y === r.position.y))) {
      powerEvidence = { ...input.power, coalRoutes, drills };
    }
  }
  const power = assessIndustrialPower(demand, powerEvidence);
  const result = { demand, routes, coverage, supply, deliveries, power, upstream: input.upstream,
    assumedUpstream: input.assumedUpstream, powerEvidence, deliveryEvidence };
  return { ...result, checks: summarizeChecks(scenario, result) };
}

const absent = { absent: true };
const shown = v => v === undefined ? absent : v;
const object = v => v !== null && typeof v === "object";
const close = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9);

// 只对具有稳定标识的集合消除顺序差。输送顺序、机组假设数组和坐标链不能重排。
function align(value) {
  if (!object(value)) return value;
  if (!Array.isArray(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, align(v)]));
  const rows = value.map(align);
  const key = r => r?.candidateId ?? r?.id ?? r?.facilityId ?? r?.drillId ?? r?.materialId
    ?? (r?.code ? [r.code, r.subject, r.position] : r?.demandId ? [r.demandId, r.consumerIndex] :
      r?.fromFacilityId ? [r.fromFacilityId, r.toFacilityId, r.resourceId] : r?.resourceId);
  if (rows.every(r => key(r) != null)) rows.sort((a, b) => JSON.stringify(key(a)).localeCompare(JSON.stringify(key(b))));
  return rows;
}

function compare(path, a, b, want, expected, differences) {
  const equal = path.endsWith(".stablePowerPerSec") && [a, b, want].includes(0) ? Object.is : close;
  if (!expected && equal(a, b)) return;
  if (expected && equal(a, want) && equal(b, want)) return;
  if (object(a) && object(b) && (!expected || object(want)) && Array.isArray(a) === Array.isArray(b)
      && (!expected || Array.isArray(a) === Array.isArray(want))) {
    const fields = new Set([...Object.keys(a), ...Object.keys(b), ...(expected ? Object.keys(want) : [])]);
    for (const key of fields) compare(path + "." + key, a[key], b[key], want?.[key], expected, differences);
    return;
  }
  differences.push({ path, direct: shown(a), adapter: shown(b), expected: expected ? shown(want) : "两路一致" });
}

// 从两套原始返回值分别取证。这里的约束是试题断言，不参与正式的合法性、评分或速率计算。
function observed(result, expected) {
  const candidates = result?.routes?.candidates ?? [];
  const [target] = result?.demand?.targets ?? [];
  const routes = {};
  const evidence = [];
  for (const c of candidates) {
    const key = c.fragment?.demandId;
    const supply = result.supply?.find(r => r.id === key);
    const row = result.demand?.sourceDemands?.find(r => r.id === key);
    const copper = c.newConstruction?.find(m => m.materialId === "item:copper");
    const rates = [c.targetRate, c.supplyRate, c.deliveredRate, c.gapRate, row?.perConsumerRate,
      supply?.achievedRate, supply?.targetRate, supply?.gapRate,
      ...(c.paths ?? []).map(p => p.assignedRate)];
    if (!rates.every(r => r?.unit === "item/s" && r.state === "known" && Number.isFinite(r.value))) evidence.push(key + ".rate");
    const fixed = expected.routes[key];
    if (!close(supply?.achievedRate?.value, c.supplyRate?.value) || !close(row?.perConsumerRate?.value, c.targetRate?.value)
        || !fixed || supply?.status !== (fixed.supply >= fixed.required ? "met" : "unmet")
        || !close(supply?.targetRate?.value, fixed.required)) evidence.push(key + ".supply");
    if (!c.drills?.length || c.paths?.length !== c.drills.length || c.drills.some(d => d.resourceId !== row?.resourceId)
        || !c.paths?.every(p => p.receiverId === c.destination?.facilityId && p.outlet && p.receiveTile
          && p.transportIds?.length && c.drills.some(d => d.drillId === p.drillId && d.demandId === key))) {
      evidence.push(key + ".port");
    }
    // 供煤证据与候选可引用同一对象。还须对照独立的钻头和端口，防止两处一起错绑到另一台机组。
    if (fixed?.item === "item:coal" && (c.coalRoute?.demandId !== key || !c.coalRoute.evidenceRef ||
        !c.coalRoute.beltTiles?.length || c.coalRoute.drillIds?.length !== 1 ||
        c.coalRoute.drillIds[0] !== c.paths?.[0]?.drillId ||
        !close(c.coalRoute.deliveredRate?.value, c.deliveredRate?.value))) evidence.push(key + ".coalRoute");
    if (!c.candidateId || !c.fragment?.replayDigest || c.fragment.snapshotId !== result.demand?.snapshotRef?.snapshotId
        || !c.capacityResources?.length || copper?.unit !== "item"
        || c.ranking?.status !== "scored" || !Number.isFinite(c.ranking.score)) evidence.push(key + ".ranking");
    routes[key] = {
      receiver: c.destination?.facilityId, item: row?.resourceId, required: c.targetRate?.value, supply: c.supplyRate?.value,
      delivered: c.deliveredRate?.value, gap: c.gapRate?.value, status: c.targetStatus, copper: copper?.amount,
      tiles: c.additionalFootprintTiles, assigned: c.paths?.map(p => p.assignedRate?.value).sort((a, b) => a - b),
    };
  }
  if (result?.demand?.status !== "ok" || result.demand.targets?.length !== 1 || target?.coreFacilityId !== "core"
      || target?.targetRate?.unit !== "item/s" || !result.demand.snapshotRef?.snapshotId) evidence.push("demand");
  if (result?.demand?.ranking?.status !== "unscored" || result?.demand?.ranking?.score !== null ||
      !result?.demand?.ranking?.reasonCodes?.length) evidence.push("jointRanking");
  const keys = Object.keys(expected.routes);
  const coverage = result?.coverage;
  if (!coverage?.complete || candidates.length !== keys.length || result.supply?.length !== keys.length ||
      result.demand?.sourceDemands?.length !== keys.length || result.checks?.missing?.length !== 0 ||
      ["missing", "duplicate", "misassigned", "extra", "unknown"].some(k => coverage[k]?.length !== 0) ||
      [coverage.slots, coverage.matched].some(rows => rows?.length !== keys.length || keys.some(id =>
        !rows.some(r => r.demandId === id && r.receiverId === expected.routes[id].receiver && r.consumerIndex === 0
          && r.targetId === target?.id && r.resourceId === expected.routes[id].item))) ||
      coverage.matched.some(m => !m.ports?.length || !m.position)) evidence.push("coverage");
  if (result?.routes?.status !== "valid" || result.routes.issues?.length !== 0 ||
      result.routes.allSelectedMet !== (expected.inputs === "met")) evidence.push("routeSet");
  if (result?.checks?.legality !== "valid" || !result.checks.unconnected?.length) evidence.push("checks");
  if (result?.checks?.search?.status !== "not_run" || result.checks.search.reason !== "fixed_candidate"
      || result.checks.search.truncatedBy?.length !== 0) evidence.push("search");
  const delivery = result?.deliveries?.[0];
  if (result?.deliveries?.length !== 1 || delivery?.id !== target?.id || delivery?.status !== expected.delivery
      || delivery?.achievedRate?.unit !== "item/s" || delivery?.gapRate?.unit !== "item/s"
      || delivery?.targetRate?.unit !== "item/s" || !close(delivery?.targetRate?.value, expected.target)) evidence.push("delivery");
  const facts = {
    product: target?.resourceId, target: target?.targetRate?.value, inputs: result?.checks?.inputs, power: result?.power?.status,
    delivery: result?.checks?.delivery, powerIssues: result?.power?.issues, missing: result?.coverage?.missing, routes,
  };
  if (expected.limit) {
    const c = candidates[0];
    const at = p => p?.x === expected.limit.x && p?.y === expected.limit.y;
    const gate = c?.capacityResources?.find(r => at(r.key?.position));
    const issue = c?.bottlenecks?.find(r => at(r.position));
    facts.limit = { code: issue?.reasonCode, x: issue?.position?.x, y: issue?.position?.y, intent: gate?.intentDemandRate?.value,
      capacity: gate?.usableCapacityRate?.value, assigned: gate?.assignedRate?.value };
  }
  if (expected.generators) {
    facts.upstream = result?.upstream;
    facts.generators = Object.fromEntries((result?.power?.generators ?? []).map(g => [g.id, {
      requiredCoalPerSec: g.requiredCoalPerSec, availableCoalPerSec: g.availableCoalPerSec,
      gap: g.requiredCoalPerSec - g.availableCoalPerSec, stablePowerPerSec: g.stablePowerPerSec,
    }]));
    if (result?.powerEvidence?.coalRoutes?.length !== 3 || result.powerEvidence.drills?.length !== 4
        || digest(align(result.powerEvidence.drills)) !== digest(align(candidates.flatMap(c => c.drills)))
        || digest(align(result.powerEvidence.coalRoutes)) !== digest(align(candidates.map(c => c.coalRoute).filter(Boolean)))
        || !result.powerEvidence.grid?.scanComplete || result.powerEvidence.placements?.length !== 4
        || result.powerEvidence.session?.worldSessionId !== result.demand?.snapshotRef?.source?.worldSessionId
        || result.powerEvidence.session?.tick !== result.demand?.snapshotRef?.sampledTick
        || result.powerEvidence.snapshotRef?.snapshotId !== result.demand?.snapshotRef?.snapshotId
        || result.powerEvidence.grid?.sampledTick !== result.demand?.snapshotRef?.sampledTick
        || result.demand?.peakPowerDemand?.value !== 30 || result.demand?.peakPowerDemand?.unit !== "power/s"
        || result.power?.generators?.length !== 2 || result.power.generators.some(g => g.ratedPowerPerSec !== 60)
        || result.power?.mode !== "planned" || result.power.links?.length !== 3
        || (expected.power === "met" && result.power.components?.[0]?.margin !== 90)) evidence.push("powerEvidence");
    if (result?.deliveryEvidence?.length !== 0 || delivery?.achievedRate?.state !== "unknown"
        || delivery?.achievedRate?.value !== null || delivery?.gapRate?.state !== "unknown"
        || delivery?.gapRate?.value !== null || !delivery?.gapRate?.reasonCodes?.includes("CORE_RECEIVE_UNKNOWN")) {
      evidence.push("finishedProduct");
    }
  } else {
    const row = expected.routes["copper-core"];
    const reading = result?.deliveryEvidence?.[0];
    if (result?.deliveryEvidence?.length !== 1 || reading?.coreFacilityId !== row.receiver
        || reading?.targetId !== target?.id || reading?.resourceId !== row.item || reading?.achievedCoreInputRate?.unit !== "item/s"
        || !close(reading.achievedCoreInputRate.value, row.delivered) || !close(delivery?.achievedRate?.value, row.delivered)
        || !close(delivery?.gapRate?.value, row.gap)) evidence.push("coreRate");
  }
  return { ...facts, evidence };
}

export function verifyPair(directResult, adapterResult, expected) {
  const differences = [];
  compare("$", align(directResult), align(adapterResult), undefined, false, differences);
  compare("$.expected", observed(directResult, expected), observed(adapterResult, expected),
    { ...expected, evidence: [] }, true, differences);
  return { hit: differences.length === 0, differences };
}

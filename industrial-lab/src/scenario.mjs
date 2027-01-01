import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { digest, lab, readJson, requireFact, sha } from "./build.mjs";

const point = (x, y) => ({ x, y });
const place = (facilityId, blockId, x, y, rotation = 0) => ({ facilityId, blockId, position: point(x, y), rotation });
const port = (x, y, rotation, ...resourceIds) => ({ x, y, rotation, resourceIds });
const copper = "item:copper", coal = "item:coal", sand = "item:sand";
const generator = "combustion-generator", furnace = "silicon-smelter", press = "graphite-press";
const drills = ["mechanical-drill", "pneumatic-drill"];
const blockIds = [...drills, "conveyor", "junction", press, furnace, generator, "power-node"];
const bounded = value => ({ kind: "bounded", value });
const unknown = reasonCode => ({ state: "unknown", value: null, unit: "item/s", reasonCode });
const slotName = (id, index) => id + "@" + index;
const slotKey = f => slotName(f.demandId, f.consumerIndex ?? 0);
const samePoint = (a, b) => a && b && a.x === b.x && a.y === b.y;

function keys(value, allowed, label) {
  requireFact(value && typeof value === "object" && !Array.isArray(value), label + " 必须是对象");
  for (const key of Object.keys(value)) requireFact(allowed.includes(key), label + " 未知字段 " + key);
}

export function templateFor(id) {
  requireFact(typeof id === "string" && /^[a-z][a-z0-9-]{0,40}$/.test(id), "模板标识无效");
  const fixture = readJson(join(lab, "fixtures", id + ".json"));
  requireFact(fixture.id === id && fixture.schemaVersion === 1 && fixture.version && fixture.cases, "模板版本或标识无效");
  return fixture;
}

const reference = t => ({ id: t.id, version: t.version, digest: digest(t), source: t.source });

export function documentFor(t, caseId, manual = false) {
  requireFact(Object.hasOwn(t.cases, caseId), "缺少试题 " + caseId);
  const original = t.cases[caseId];
  return {
    schemaVersion: 1, kind: "template", caseId, template: reference(t), origin: manual ? "external" : "candidate",
    parameters: { ...structuredClone(manual && t.manual ? t.manual : original), assumedUpstream: null },
    choices: Object.fromEntries(Object.entries(t.presets).map(([k, p]) => [k, p.upstream ?? k])),
    instructions: t.instructions,
  };
}

// 下面只展开合成回包。主导矿种、硬度、有效格、原生周期和出口来自固定钻位事实，不从地形反推。
function blockFact(blockId) {
  const plant = [press, furnace, generator].includes(blockId);
  return {
    blockId, allowed: true, size: [...drills, press, furnace].includes(blockId) ? 2 : 1,
    limit: 0, built: 0, reservedForLimit: 0, hasPower: [furnace, generator, "power-node"].includes(blockId),
    connectedPower: true, insulated: false, itemCapacity: 10,
    baseCost: { [copper]: plant ? 3 : blockId === drills[1] ? 5 : 1 },
    ...(blockId === "conveyor" && { speed: 0.035 }),
    ...(blockId === "junction" && { speed: 26, capacity: 6 }),
    ...(blockId === "power-node" && { laserRange: 6, maxNodes: 10 }),
    ...(plant && { timeScale: 1, receivePorts: blockId === furnace
      ? [port(-1, 0, 0, coal), port(1, -1, 1, sand)] : [port(-1, 0, 0, coal)] }),
  };
}

function mockFacts(t, sites) {
  const source = { bridgeInstanceId: "offline-lab", worldSessionId: "synthetic-" + t.id };
  const requested = { x: 0, y: 0, width: 19, height: 15 };
  const bounds = { ...requested, requested, clipped: false, maxTiles: 4096 };
  const products = [t.product];
  const blockFacts = blockIds.map(blockFact);
  const rules = {
    team: "sharded", teamId: 1, env: 1, infiniteResources: false, buildCostMultiplier: 1, coreIncinerates: false,
    buildSpeed: 1, blockWhitelist: false, enemyCoreBuildRadius: 400, polygonCoreProtection: false,
    placeRangeCheck: false, borderDarkness: true, waves: false, derelictRepair: false, allowEnvironmentDeconstruct: false,
    instantBuild: false, fog: false, staticFog: false, limitMapArea: false, limitX: 0, limitY: 0, limitWidth: 19, limitHeight: 15,
  };
  const coreCell = { block: "core-shard", x: 16, y: 7, size: 3, rotation: 0, team: rules.team };
  const footprint = { minX: 15, maxX: 17, minY: 6, maxY: 8, size: 3, offset: -1 };
  const tiles = Array.from({ length: 285 }, (_, i) => {
    const x = i % 19, y = Math.floor(i / 19);
    const building = x >= 15 && x <= 17 && y >= 6 && y <= 8 ? coreCell : null;
    return { x, y, terrainBlock: building?.block ?? "air", floor: "stone", overlay: "air", building,
      staticObstacle: false, solid: false, deepFloor: false, oreName: null, oreHardness: null };
  });
  const drillSites = sites.map(({ x, y, block, item, outlet, baseTicks, nativeDrillTicks }) => {
    const effectiveOreTiles = [point(x, y), point(x + 1, y)];
    for (const p of effectiveOreTiles) Object.assign(tiles[p.y * 19 + p.x], { oreName: item.slice(5), oreHardness: 1 });
    return {
      x, y, drillBlockId: block, resourceId: item, effectiveOreTiles, effectiveOreCount: 2,
      footprint: { minX: x, minY: y, maxX: x + 1, maxY: y + 1, offset: 0, size: 2 },
      outletTiles: [point(...outlet)], baseTicks, nativeDrillTicks, nativeMultiplier: 1, hardness: 1, hardnessTicksPerHardness: 5,
    };
  });
  const ref = {
    schemaVersion: 1, status: "CURRENT", reasonCodes: [], source: { kind: "bridge", ...source }, sampledTick: 80,
    gameVersion: "160.9", rulesFingerprint: digest(rules), mapFingerprint: digest({ tiles, drillSites }),
    contentDataDigest: digest({ blockFacts, recipes: t.recipes, rating: t.generatorRating, fuel: t.fuelEvidence }),
  };
  const id = sha(["industrial-v1", source.bridgeInstanceId, source.worldSessionId, "null", ref.sampledTick,
    ref.gameVersion, ref.rulesFingerprint, ref.contentDataDigest, ref.mapFingerprint].join("|"));
  const snapshotRef = { ...ref, snapshotId: id };
  const recipeId = "block:combustion-generator/generate-power";
  const rating = t.generatorRating;
  return {
    ...snapshotRef, snapshotRef, source, sectorId: null, readOnly: true, modifiesWorld: false, queuedCount: 0,
    worldWidth: 19, worldHeight: 15, bounds, products, regionScannedCount: tiles.length, regionTruncated: false,
    existingFlowE: unknown("EXTERNAL_CAPACITY_UNKNOWN"), sharedCapacity: unknown("UNSUPPORTED_FLOW_TOPOLOGY"),
    coreReceiveCapacity: unknown("CORE_RECEIVE_UNKNOWN"),
    scan: { seed: null, status: "NOT_REQUESTED", bounds, maxTiles: 2048, truncated: false, scanComplete: true,
      coverageRatio: null, reasonCodes: [], oreName: null, oreHardness: null, oreTiles: [], scannedCount: 0 },
    tiles, buildCostMultiplier: 1, rules,
    core: { x: 16, y: 7, id: 10, team: rules.team, blockId: coreCell.block, facilityId: "core", footprint,
      storageCapacity: 4000, inventoryItemCount: 4, inventory: { [copper]: 800, "item:lead": 800, "item:graphite": 0, "item:silicon": 0 },
      poolMembers: [10], receivePorts: [port(14, 6, 0, t.product), port(14, 8, 0, t.product)] },
    buildings: [{ ...coreCell, id: 10, footprint, core: true, enabled: true, protectedExisting: true,
      hasPower: false, insulated: false, timeScale: 1 }],
    reservations: [], drillSites, drillSiteCount: drillSites.length, blockFacts,
    recipeEvidence: t.recipes.map(producer => ({ blockId: producer.producer, producer, timeScale: 1,
      evidenceRef: id + "#recipe/" + producer.producer })),
    fuelEvidence: t.fuelEvidence ?? null, powerProduction: rating?.powerPerTick ?? null,
    coalFuel: rating ? { recipeId, resourceId: coal, value: rating.coalPerCycle, unit: "item", basis: "perFuelCycle",
      conditionsVerified: true, evidenceRef: id + "#fuelEvidence" } : null,
    generatorPower: rating ? { recipeId, snapshotId: id, value: rating.powerPerTick, unit: "power/tick",
      source: "PowerGenerator.powerProduction", evidenceRef: id + "#powerProduction" } : null,
  };
}

async function synthetic(api, t, sites) {
  const raw = mockFacts(t, sites);
  const session = { worldSessionId: raw.source.worldSessionId, sectorId: null, tick: raw.sampledTick, timestamp: "offline" };
  const client = new api.BridgePlanningClient({
    async callWithEnvelope(method, params) {
      if (method === "l2_planning.get_industrial_snapshot") return { result: raw, session };
      requireFact(method === "get_production_chain", "禁止调用在线入口");
      const producer = t.recipes.find(r => r.outputs[0].resourceId === params.name);
      requireFact(producer, "同快照配方缺失 " + params.name);
      return { session, result: {
        capabilities: { source: "vanilla-v8", provider: "vanilla-v8" }, resource: { id: params.name },
        planetScope: "serpulo", producers: [producer],
      } };
    },
  });
  const snapshot = await client.getIndustrialSnapshot({
    bounds: raw.bounds.requested, core: point(raw.core.x, raw.core.y), products: raw.products,
  });
  return api.replayIndustrialSnapshot(snapshot);
}

function fragment(spec, sites, snapshot, extraLane) {
  const receiver = spec.receiver && place(...spec.receiver);
  const placements = [], links = [];
  for (const lane of [...spec.lanes, ...(extraLane ? [extraLane] : [])]) {
    const d = sites.find(row => row.id === lane.drill);
    requireFact(d, "候选引用了未知钻头");
    const resourceId = lane.resourceId ?? d.item;
    placements.push({ ...place(d.id, d.block, d.x, d.y), resourceId });
    let previous = d.id;
    for (const [x, y, rotation] of lane.belts) {
      const id = `belt-${x}-${y}`;
      placements.push(place(id, "conveyor", x, y, rotation));
      links.push({ fromFacilityId: previous, toFacilityId: id, resourceId });
      previous = id;
    }
    links.push({ fromFacilityId: previous, toFacilityId: lane.join ?? receiver?.facilityId ?? snapshot.core.facilityId,
      resourceId });
  }
  if (receiver) placements.push(receiver);
  return {
    snapshotId: snapshot.snapshotRef.snapshotId, replayDigest: snapshot.replayDigest,
    demandId: spec.demandId, consumerIndex: spec.consumerIndex ?? 0, ...(receiver && { receiver }),
    layout: { placements, links },
  };
}

async function expand(api, t, params) {
  keys(params, ["preset", "targetRate", "assumedUpstream"], "parameters");
  requireFact(Object.hasOwn(t.presets, params.preset), "未知预制条件");
  const preset = t.presets[params.preset];
  const sites = t.sites.map(s => ({ ...s, ...preset.siteFacts?.[s.id] }));
  const snapshot = await synthetic(api, t, sites);
  const { snapshotRef } = snapshot;
  const request = {
    schemaVersion: 1, requestId: t.id, targets: [{
      id: t.product, resourceId: t.product, coreFacilityId: snapshot.core.facilityId,
      allowedDrillBlockIds: drills, targetRate: params.targetRate,
    }],
    operatingCondition: { id: "dry", miningMode: "dry", waterBoost: false, timeBasis: "steady_state_rate",
      targetBasis: "planned_new_cluster_drills", externalOccupancyMode: "conservative_reserved_E", continuousCoreAcceptance: true },
    materialBudgets: [copper, "item:lead"].map(materialId => ({ materialId, limit: bounded(200) })),
    maxAdditionalFootprintTiles: bounded(200), rankingProfile: { profileId: "meet_target_balanced_v2", profileVersion: "2" },
  };
  return {
    snapshot, request, routes: t.routes.map((r, i) => fragment(r, sites, snapshot, i === 0 && preset.extraLane)),
    capacity: t.profiles ? { snapshotId: snapshotRef.snapshotId, profiles: t.profiles } : null,
    power: t.power ? { ...t.power, snapshotRef,
      session: { worldSessionId: snapshot.source.worldSessionId, tick: snapshot.sampledTick } } : null,
    upstream: preset.upstream ?? null, assumedUpstream: params.assumedUpstream ?? null, deliveries: [],
  };
}

export function demandRequest(snapshot, request) {
  const { snapshotRef, buildCostMultiplier, recipeFacts, coalFuel, generatorPower } = snapshot;
  return { ...request, snapshotRef, buildCostMultiplier, recipeFacts, coalFuel, generatorPower };
}

export function changes(before, after, path = "$") {
  if (isDeepStrictEqual(before, after)) return [];
  if (before && after && typeof before === "object" && typeof after === "object" && Array.isArray(before) === Array.isArray(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .flatMap(k => changes(before[k], after[k], path + "." + k));
  }
  return [{ path, before: before === undefined ? { absent: true } : before, after: after === undefined ? { absent: true } : after }];
}

export async function fullDocument(api, t, caseId) {
  const doc = documentFor(t, caseId);
  return { schemaVersion: 1, kind: "full", caseId, template: doc.template, origin: "external",
    input: await expand(api, t, doc.parameters) };
}

function validateInput(api, input) {
  keys(input, ["snapshot", "request", "routes", "capacity", "power", "upstream", "assumedUpstream", "deliveries"], "input");
  requireFact(input.snapshot, "缺少完整快照、配方、分路、回核及同帧供电证据，不能仅导入几何");
  const snapshot = api.replayIndustrialSnapshot(input.snapshot);
  keys(input.request, ["schemaVersion", "requestId", "targets", "operatingCondition", "materialBudgets",
    "maxAdditionalFootprintTiles", "rankingProfile"], "request");
  api.computeIndustrialDemand(demandRequest(snapshot, input.request));
  requireFact(Array.isArray(input.routes) && input.routes.length <= 256 && Array.isArray(input.deliveries), "分路或交付记录无效");
  for (const route of input.routes) {
    keys(route, ["snapshotId", "replayDigest", "demandId", "consumerIndex", "receiver", "layout"], "支路");
    requireFact(typeof route.demandId === "string" && route.demandId.length > 0, "用途标识无效");
  }
  for (const pair of [input.upstream, input.assumedUpstream]) {
    requireFact(pair == null || (Array.isArray(pair) && pair.length === 2 && pair.every(n => Number.isFinite(n) && n >= 0)),
      "上游分配必须给出两项有限非负值");
  }
  if (input.power) requireFact(!("drills" in input.power || "coalRoutes" in input.power), "禁止代填钻头或供煤结果");
  return { ...input, snapshot };
}

// 来源永远在正式合同外层。外部文件只能提供数据，不能选择代码、构建、预期或原始证据身份。
export async function normalize(api, doc) {
  const full = doc?.kind === "full";
  keys(doc, ["schemaVersion", "kind", "caseId", "template", "origin", "terrainEdits",
    ...(full ? ["input"] : ["parameters", "instructions", "choices"])], "实验");
  requireFact(doc.schemaVersion === 1 && (full || doc.kind === "template"), "实验版本或类型无效");
  requireFact(["candidate", "hand-drawn", "external"].includes(doc.origin), "来源标识无效");
  requireFact(typeof doc.caseId === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(doc.caseId), "题号无效");
  const t = doc.template ? templateFor(doc.template.id) : null;
  requireFact(t || full, "派生实验缺少父模板");
  if (t) requireFact(isDeepStrictEqual(reference(t), doc.template), "父模板版本、来源或摘要不匹配，补丁冲突");
  const parent = t && documentFor(t, doc.caseId);
  if (!full) requireFact(isDeepStrictEqual(doc.choices, parent.choices), "预制事实只读，请通过 parameters 选择条件");
  const base = parent && await expand(api, t, parent.parameters);
  const data = full ? doc.input : await expand(api, t, doc.parameters);
  const input = validateInput(api, structuredClone(data));
  const patch = full ? changes(base, input) : changes(parent.parameters, doc.parameters);
  const terrainEdits = doc.terrainEdits ?? [];
  requireFact(Array.isArray(terrainEdits), "矿区修改必须逐格记录");
  for (const cell of terrainEdits) {
    keys(cell, ["x", "y", "oreName", "oreHardness"], "矿格");
    requireFact(input.snapshot.tiles.some(p => p.x === cell.x && p.y === cell.y)
      && (cell.oreName === null || typeof cell.oreName === "string")
      && (cell.oreHardness === null || Number.isSafeInteger(cell.oreHardness)), "矿格补丁无效");
  }
  const invalidated = [];
  const changedCells = [...terrainEdits];
  if (terrainEdits.length) {
    patch.push(...changes([], terrainEdits, "$.terrainEdits"));
    invalidated.push("地形变更后缺少同一新快照的主导矿种、有效格、硬度、钻速、足迹、出口与运输证据");
  }
  if (full && base && input.snapshot.replayDigest !== base.snapshot.replayDigest) {
    requireFact(input.snapshot.snapshotRef.snapshotId !== base.snapshot.snapshotRef.snapshotId,
      "修改快照后不能用重算摘要恢复父快照身份");
    const oldTiles = new Map(base.snapshot.tiles.map(p => [p.x + "," + p.y, p]));
    for (const site of input.snapshot.drillSites) {
      if (!base.snapshot.drillSites.some(old => isDeepStrictEqual(old, site))) continue;
      for (const p of api.footprintCells(site.footprint)) {
        const tile = input.snapshot.tiles.find(cell => samePoint(cell, p));
        if (!isDeepStrictEqual(tile, oldTiles.get(p.x + "," + p.y))) changedCells.push(p);
      }
    }
    if (changedCells.length > terrainEdits.length) invalidated.push("地形变化后沿用了旧钻位及运输证据");
  }
  if (input.assumedUpstream != null || (full && base && !isDeepStrictEqual(input.upstream, base.upstream)
      && isDeepStrictEqual(input.snapshot.drillSites, base.snapshot.drillSites))) {
    invalidated.push("手填上游分配只作假设，缺少匹配的钻位和线路证据");
  }
  // 只核对原有足迹与补丁的交集。保留原候选供查证，失效的整条支路不再给派生条件计供。
  const affected = changedCells.length ? input.snapshot.drillSites.filter(site =>
    api.footprintCells(site.footprint).some(p => changedCells.some(cell => samePoint(p, cell)))) : [];
  const invalidatedRoutes = changedCells.length ? input.routes.filter(f => f.layout?.placements?.some(p =>
    affected.some(site => site.drillBlockId === p.blockId && samePoint(site, p.position)) ||
    changedCells.some(cell => samePoint(cell, p.position)))).map(slotKey) : [];
  const source = {
    kind: invalidated.length ? "hypothesis" : full && (!base || input.snapshot.replayDigest !== base.snapshot.replayDigest)
      ? "external-replay" : "synthetic", origin: doc.origin, template: doc.template ?? null,
    parentDigest: base ? digest(base) : null, patch, invalidated, invalidatedRoutes, terrainEdits,
  };
  return { input, inputDigest: digest({ input, terrainEdits }), source };
}

// 按需求而非现有候选建表。一个实例可由多钻汇流，但同一实例不能由多个片段重复认领。
export function auditCoverage(demand, snapshot, fragments, routeSet, invalidatedRoutes = []) {
  const slots = demand.sourceDemands.flatMap(row => {
    const plant = demand.facilities.find(f => f.id === row.consumerId);
    const count = plant?.count ?? 1;
    requireFact(Number.isSafeInteger(count) && count > 0 && count <= 256, "接收实例数超出正式布局限制");
    return Array.from({ length: count }, (_, consumerIndex) => ({
      targetId: row.targetId, demandId: row.id, resourceId: row.resourceId, consumerIndex,
      receiverId: plant ? plant.id + (count > 1 ? "-" + (consumerIndex + 1) : "") :
        demand.targets.find(t => t.id === row.targetId).coreFacilityId,
      blockId: plant?.blockId ?? snapshot.core.blockId,
    }));
  });
  const coverage = { slots, matched: [], missing: [], duplicate: [], misassigned: [], extra: [], unknown: [] };
  const receiverPositions = new Map();
  for (const f of fragments) {
    if (!slots.some(s => slotKey(s) === slotKey(f))) coverage.extra.push(slotKey(f));
  }
  for (const slot of slots) {
    const key = slotKey(slot);
    const refs = fragments.filter(f => slotKey(f) === key);
    const rows = routeSet.candidates.filter(c => slotKey(c.fragment) === key);
    const label = slots.filter(s => s.demandId === slot.demandId).length > 1 ? key : slot.demandId;
    if (!refs.length) { coverage.missing.push(label); continue; }
    if (refs.length > 1 || rows.length > 1) { coverage.duplicate.push(label); continue; }
    const [f] = refs;
    const declared = f.receiver ?? { facilityId: snapshot.core.facilityId, position: snapshot.core, blockId: snapshot.core.blockId };
    if (declared.facilityId !== slot.receiverId || declared.blockId !== slot.blockId ||
        f.layout?.links?.some?.(e => e.resourceId !== slot.resourceId) ||
        (receiverPositions.has(slot.receiverId) && !samePoint(declared.position, receiverPositions.get(slot.receiverId)))) {
      coverage.misassigned.push(label);
      continue;
    }
    receiverPositions.set(slot.receiverId, declared.position);
    const [candidate] = rows;
    if (invalidatedRoutes.includes(key) || !candidate || !candidate.paths?.length || !candidate.drills?.length
        || candidate.fragment.snapshotId !== snapshot.snapshotId || candidate.fragment.replayDigest !== snapshot.replayDigest
        || candidate.targetStatus === "unknown"
        || candidate.deliveredRate?.state !== "known" || candidate.supplyRate?.state !== "known") {
      coverage.unknown.push(label);
      continue;
    }
    const d = candidate.destination;
    const ports = candidate.paths.map(path => d.ports.find(p => samePoint(p, path.receiveTile)
      && path.rotation === p.rotation && path.receiverId === slot.receiverId && p.resourceIds.includes(slot.resourceId)));
    if (d.facilityId !== slot.receiverId || d.blockId !== slot.blockId || !samePoint(d.position, declared.position)
        || d.kind !== (slot.receiverId === snapshot.core.facilityId ? "core" : "plant")
        || d.kind === "core" && !samePoint(d.position, snapshot.core)
        || candidate.drills.some(drill => drill.demandId !== slot.demandId || drill.resourceId !== slot.resourceId)
        || ports.some(p => !p)) {
      coverage.misassigned.push(label);
      continue;
    }
    coverage.matched.push({ ...slot, position: d.position, ports });
  }
  coverage.complete = coverage.matched.length === slots.length && !coverage.extra.length &&
    !coverage.duplicate.length && slots.length > 0;
  return coverage;
}

export function usable(candidate, source) {
  return !source.invalidatedRoutes.includes(slotKey(candidate.fragment));
}

// 电网与物流分别通过正式校验也可能互相占位。只用原生足迹比对两份证据，不另行推算电网。
export function gridFits(api, input, routes) {
  if (!Array.isArray(input.power?.placements) || !routes.layout) return false;
  const { snapshot } = input;
  const catalog = new Map(snapshot.blockFacts.map(p => [p.blockId, p]));
  const occupied = new Set();
  const key = p => p.x + "," + p.y;
  for (const p of routes.layout.placements) {
    const size = catalog.get(p.blockId)?.size;
    if (!size) return false;
    for (const tile of api.footprintCells(api.industrialFootprint(p.position, size))) occupied.add(key(tile));
  }
  for (const p of input.power.placements) {
    // 外部坐标在正式电力校验之前就会用于枚举足迹，先限制到同一张地图的整数格。
    if (!Number.isSafeInteger(p?.x) || !Number.isSafeInteger(p?.y) || p.x < 0 || p.y < 0 ||
        p.x >= snapshot.worldWidth || p.y >= snapshot.worldHeight) return false;
    const size = catalog.get(p.block)?.size;
    if (!size || input.power.grid?.powerBlocks?.find(b => b.block === p.block)?.size !== size) return false;
    if ([furnace, generator].includes(p.block)) continue;
    for (const tile of api.footprintCells(api.industrialFootprint(p, size))) {
      const fact = snapshot.tiles.find(t => samePoint(t, tile));
      if (occupied.has(key(tile)) || !fact || fact.staticObstacle || (fact.building && input.power.mode === "planned")) return false;
      occupied.add(key(tile));
    }
  }
  return true;
}

export function powerFor(api, scenario, routes, drills, coalRoutes) {
  const { input, source } = scenario;
  if (routes.status !== "valid" || !coalRoutes.length || source.invalidatedRoutes.length || !gridFits(api, input, routes)) return null;
  const evidence = input.power;
  // 电网与支路必须使用同一个接收实体，不能从另一套候选借来电力。
  const receivers = routes.layout.placements.filter(p => [furnace, generator].includes(p.blockId));
  const plants = evidence.placements?.filter(p => [furnace, generator].includes(p.block));
  if (evidence.team !== input.snapshot.rules.team || !plants || plants.length !== receivers.length ||
      !receivers.every(r => plants.some(p => p.id === r.facilityId && p.block === r.blockId && samePoint(p, r.position)))) return null;
  return { ...evidence, drills, coalRoutes };
}

export function offlineReadings(input) {
  return input.deliveries.map(({ reading, evidence }) => {
    requireFact(evidence?.id && evidence.version && evidence.source && evidence.unit === "item/s"
      && evidence.snapshotId === input.snapshot.snapshotRef.snapshotId, "离线交付记录缺少来源、版本、单位或同帧证明");
    return reading;
  });
}

export function summarizeChecks(scenario, result) {
  const { demand, routes, power, supply, coverage, deliveries } = result;
  const missing = [...scenario.source.invalidated];
  if (demand.status !== "ok") missing.push("同快照燃料或额定功率");
  if (routes.status === "unknown") missing.push("支路容量或接收证据");
  if (power.status === "unknown") missing.push("同一方案的电网、设施或燃料证据");
  if (!coverage.complete) missing.push("必需支路或接收端口未完全核实");
  if (supply.some(s => s.status === "unknown")) missing.push("分用途钻位供给");
  if (scenario.input.upstream?.some((value, index) => {
    const fact = supply.find(r => r.id === `generator-${index + 1}-coal`)?.achievedRate;
    return fact?.state !== "known" || Math.abs(value - fact.value) > 1e-9;
  })) missing.push("上游分配与同一方案的逐机钻位证据不符");
  const status = routes.status === "invalid" ? "invalid" : missing.length ? "unknown"
    : routes.allSelectedMet && supply.every(s => s.status === "met") &&
      ["met", "not_applicable"].includes(power.status) ? "met" : "unmet";
  const delivery = deliveries.some(d => d.status === "unknown") ? "unknown"
    : deliveries.every(d => d.status === "met") ? "met" : "unmet";
  return {
    legality: routes.status, inputs: status, delivery: scenario.source.invalidated.length ? "unknown" : delivery,
    missing, search: { status: "not_run", reason: "fixed_candidate", truncatedBy: [] },
    unconnected: [
      ...(demand.targets.some(t => t.producerId) ? ["成品实际回核通路、毛产出及持续交付"] : []),
      "整厂联合选址与评分", "四线共享资源分配与联产", "原生预检、施工和实体读回", "连续三窗实测", "BEN-04-01 正式基准",
    ],
  };
}

import { createHash } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { z } from "zod";
import type { BridgeClient, BridgeSessionEnvelope } from "../bridgeClient.js";
import { MINING_LIMITS as limits, MiningFreezeRefSchema, MiningSnapshotError } from "./miningSnapshot.js";

const nat = z.number().int().safe().nonnegative();
const id = z.string().min(1).max(128).refine(s => s === s.trim());
const point = z.object({ x: nat, y: nat }).strict();
const resource = z.enum(["item:copper", "item:lead"]);
const seed = point.extend({ resourceId: resource });
const clusterId = nat.max(4);
const claim = point.extend({ clusterId });
const rectangle = point.extend({ width: nat.positive(), height: nat.positive() });
export const JointMiningRequestSchema = z.object({
  bounds: rectangle, core: point, products: z.array(resource).min(1).max(2), seeds: z.array(seed).min(1).max(5),
  mode: z.literal("multi_cluster_v1").optional(),
}).strict().refine(({ bounds: b, core, products, seeds, mode }) =>
  b.width * b.height <= limits.tiles && (mode
    ? products.length === 1 && seeds.every(s => s.resourceId === products[0])
      && new Set(seeds.map(s => s.x + "/" + s.y)).size === seeds.length
    : products.length === seeds.length && products.every((p, i) => p === seeds[i].resourceId && (!i || p > products[i - 1])))
  && [core, ...seeds].every(p => p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height));
export type JointMiningRequest = z.infer<typeof JointMiningRequestSchema>;

const placement = z.object({
  facilityId: id, position: point, rotation: nat.max(3), reusedExisting: z.boolean().optional(),
  buildingId: nat.optional(), resourceId: resource.optional(), bridgeTargetId: id.optional(),
  blockId: z.enum(["mechanical-drill", "pneumatic-drill", "conveyor", "junction", "bridge-conveyor"]),
}).strict().refine(p => !!p.reusedExisting === (p.buildingId !== undefined)
  && p.blockId.endsWith("-drill") === !!p.resourceId && (!p.bridgeTargetId || p.blockId === "bridge-conveyor"));
export const JointMiningLayoutSchema = z.object({
  placements: z.array(placement).min(1).max(limits.placements),
  links: z.array(z.object({ fromFacilityId: id, toFacilityId: id, resourceId: resource }).strict()).min(1).max(limits.links),
}).strict();
export type JointMiningLayout = z.infer<typeof JointMiningLayoutSchema>;

const frame = MiningFreezeRefSchema.pick({ updateId: true, tickBits: true, sampledTick: true });
const readonlyFields = z.object({
  schemaVersion: z.literal(3), readOnly: z.literal(true), modifiesWorld: z.literal(false), queuedCount: z.literal(0),
}).strict();
const response = readonlyFields.extend({ freezeRef: MiningFreezeRefSchema, status: z.literal("CURRENT"), reasonCodes: z.tuple([]) });
const row = point.passthrough();
const factsSchema = readonlyFields.extend({
  source: z.object({ bridgeInstanceId: id, worldSessionId: id }),
  snapshotRef: z.object({ snapshotId: z.string().regex(/^[a-f0-9]{64}$/), source: z.unknown(), sampledTick: nat }).passthrough(),
  sampledTick: nat, sectorId: nat.nullable(), status: z.literal("CURRENT"), reasonCodes: z.tuple([]),
  products: z.array(resource), bounds: rectangle.extend({ clipped: z.literal(false), requested: rectangle }).passthrough(),
  worldWidth: nat.positive(), worldHeight: nat.positive(), regionScannedCount: nat, regionTruncated: z.literal(false),
  core: point.extend({ id: nat, team: id, inventory: z.record(nat), storageCapacity: nat.positive(),
    receivePorts: z.array(row), poolMembers: z.array(nat) }).passthrough(),
  buildCostMultiplier: z.number().finite().nonnegative(),
  rules: z.object({ buildCostMultiplier: z.number().finite().nonnegative(), team: id, infiniteResources: z.literal(false) }).passthrough(),
  storage: z.object({ poolId: id, freeByProduct: z.record(nat) }),
  miningItems: z.record(z.object({ id: nat, hardness: nat, lowPriority: z.boolean() }).strict()),
  blockFacts: z.array(z.object({ blockId: id, baseCost: z.record(nat), allowed: z.boolean(),
    size: nat.positive(), tier: nat.optional(), blockedItems: z.array(id).optional() }).passthrough()),
  transportProfiles: z.array(z.record(z.unknown())), reservations: z.array(z.record(z.unknown())), drillSiteCount: nat,
  scan: z.object({ status: z.literal("COMPLETE"), scanComplete: z.literal(true), truncated: z.literal(false),
    minimumBounds: rectangle.optional(), previewReasons: z.array(id).optional(),
    scannedCount: nat, clusters: z.array(z.object({ seed, clusterId: clusterId.optional(), scannedCount: nat.positive() }).strict()).min(1).max(5) }).strict(),
}).passthrough();
const manifest = z.object({
  schemaVersion: z.literal(3), freezeId: id, frame, request: JointMiningRequestSchema, facts: factsSchema,
  pages: z.array(z.object({ pageIndex: nat, offset: nat, count: nat.positive().max(limits.pageTiles),
    bytes: nat.positive().max(limits.pageBytes), digest: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).min(1).max(4),
  ttlMs: z.literal(limits.ttlMs), pageBytes: nat.max(limits.bytes),
}).strict();
const page = z.object({
  freezeId: id, pageIndex: nat, offset: nat,
  tiles: z.array(point.extend({ oreName: z.string().nullable(), oreHardness: nat.nullable(),
    staticObstacle: z.boolean(), unitOccupied: z.boolean() }).passthrough()),
  buildings: z.array(point.extend({ id: nat, team: id, block: id, neighborIds: z.array(nat) }).passthrough()),
  drillSites: z.array(point.extend({ drillBlockId: z.enum(["mechanical-drill", "pneumatic-drill"]), resourceId: id,
    footprint: z.object({ minX: nat, minY: nat, maxX: nat, maxY: nat, size: nat, offset: z.literal(0) }).strict(),
    hardness: nat, effectiveOreCount: nat.positive(), effectiveOreTiles: z.array(point).min(1).max(4) }).passthrough()), oreTiles: z.array(seed.extend({ clusterId: clusterId.optional() })),
}).strict();
type Page = z.infer<typeof page>;
type Ref = z.infer<typeof MiningFreezeRefSchema>;
type Frame = z.infer<typeof frame>;

function requireFact(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new MiningSnapshotError("INVALID_JOINT_SNAPSHOT", detail);
}

function tick(f: Frame) {
  const n = Buffer.from(f.tickBits, "hex").readDoubleBE();
  requireFact(Number.isFinite(n) && n >= 0 && Math.trunc(n) === f.sampledTick, "原始 tick 不符");
  return n;
}

function sessionTick(session: BridgeSessionEnvelope | null, ref: Ref, previous: number) {
  requireFact(session && session.worldSessionId === ref.worldSessionId && session.sectorId === ref.sectorId
    && session.tick !== null && Number.isSafeInteger(session.tick) && session.tick >= previous, "换局或时间回退");
  return session.tick;
}

// 校验原文后再解码。按键序重编码同时拒绝重复键、非有限数及额外空白。
function decode(raw: string, kind: "manifest" | "page", digest: string, max: number) {
  requireFact(Buffer.byteLength(raw) <= max
    && createHash("sha256").update("joint-mining-" + kind + "-v3\n" + raw).digest("hex") === digest, "冻结摘要或字节数不符");
  const value: unknown = JSON.parse(raw);
  const canonical = JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  requireFact(raw === canonical, "冻结正文不是规范 JSON");
  return value;
}

function immutable<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

// 官方 160.9 原版核心。尺寸独立于回包，防止同步缩小足迹、实体和联合下界。
const coreSizes = new Map<string, number>([
  ["core-shard", 3], ["core-foundation", 4], ["core-nucleus", 5],
  ["core-bastion", 4], ["core-citadel", 5], ["core-acropolis", 6],
]);

function verifyCoreFootprint(core: z.infer<typeof factsSchema>["core"], buildings: Page["buildings"], tiles: Page["tiles"]) {
  const entity = buildings.find(b => b.id === core.id);
  const size = coreSizes.get(entity?.block ?? "");
  requireFact(entity && size && entity.size === size && entity.block === core.blockId && core.facilityId === "core",
    "核心方块或尺寸不符");
  // 对齐 BlueprintPreflight.computeFootprint，偶数边长向正坐标多占一格。
  const offset = -Math.floor((size - 1) / 2);
  const minX = core.x + offset, minY = core.y + offset;
  const maxX = minX + size - 1, maxY = minY + size - 1;
  const expected = { minX, minY, maxX, maxY, size, offset };
  requireFact(equal(core.footprint, expected) && equal(entity.footprint, expected), "核心足迹不符");
  let count = 0;
  for (const { x, y, building } of tiles) {
    const inside = x >= minX && x <= maxX && y >= minY && y <= maxY;
    const b = building as Record<string, unknown> | null;
    const anchored = b?.x === core.x && b?.y === core.y;
    requireFact(inside === anchored && (!inside || (b?.block === entity.block && b.team === core.team
      && b.size === size && b.rotation === entity.rotation)), "核心占地格不符");
    if (inside) count++;
  }
  requireFact(count === size * size, "核心占地截断");
  return expected;
}

function verifyClusters(f: z.infer<typeof factsSchema>, request: JointMiningRequest, tiles: Page["tiles"],
  ore: Page["oreTiles"], buildings: Page["buildings"]) {
  const b = request.bounds;
  const index = (x: number, y: number) => (x - b.x) * b.height + y - b.y;
  const expected = new Map<number, number>();
  const multi = !!request.mode;
  const seeds = f.scan.clusters.map(c => c.seed);
  const order = (a: typeof seeds[number], b: typeof seeds[number]) => a.x - b.x || a.y - b.y;
  requireFact(multi ? equal(seeds.sort(order), [...request.seeds].sort(order)) : equal(seeds, request.seeds), "种子不符");
  let previous = -1;
  for (const [k, { seed, scannedCount, clusterId }] of f.scan.clusters.entries()) {
    requireFact(clusterId === (multi ? k : undefined), "片号不符");
    let minimum = Infinity;
    const pending = [index(seed.x, seed.y)];
    const before = expected.size;
    while (pending.length) {
      const i = pending.pop()!;
      if (expected.has(i)) continue;
      const { x, y, oreName } = tiles[i];
      requireFact("item:" + oreName === seed.resourceId, "矿种不符");
      expected.set(i, k);
      minimum = Math.min(minimum, i);
      for (const [tx, ty] of [[x-1,y], [x+1,y], [x,y-1], [x,y+1]]) {
        if (tx < 0 || ty < 0 || tx >= f.worldWidth || ty >= f.worldHeight) continue;
        const j = index(tx, ty);
        requireFact(tiles[j]?.x === tx && tiles[j].y === ty, "矿簇邻域截断");
        if (tiles[j].oreName === oreName) pending.push(j);
      }
    }
    requireFact(expected.size - before === scannedCount && (!multi || minimum > previous), "分矿扫描数或片序不符");
    previous = minimum;
  }
  requireFact(expected.size === f.scan.scannedCount && expected.size === ore.length, "联合扫描数不符");
  for (const p of ore) {
    const i = index(p.x, p.y);
    const k = expected.get(i);
    requireFact(k !== undefined && f.scan.clusters[k].seed.resourceId === p.resourceId
      && p.clusterId === (multi ? k : undefined) && expected.delete(i), "矿格重复、越界或归属错误");
  }
  if (!multi) {
    requireFact(!f.scan.minimumBounds && !f.scan.previewReasons, "旧模式混入多片数据");
    return;
  }
  const fp = verifyCoreFootprint(f.core, buildings, tiles);
  const xs = ore.map(p => p.x), ys = ore.map(p => p.y);
  const x = Math.max(0, Math.min(fp.minX, ...xs) - 1), y = Math.max(0, Math.min(fp.minY, ...ys) - 1);
  const width = Math.min(f.worldWidth, Math.max(fp.maxX, ...xs) + 2) - x;
  const height = Math.min(f.worldHeight, Math.max(fp.maxY, ...ys) + 2) - y;
  const reasons = [];
  if (width * height > 4096) reasons.push("MINIMUM_SCOPE_LIMIT");
  else if (b.width * b.height > 4096) reasons.push("ORIGINAL_SCOPE_LIMIT");
  if (ore.length > 2048) reasons.push("TOTAL_SCAN_LIMIT");
  requireFact(x >= b.x && y >= b.y && x + width <= b.x + b.width && y + height <= b.y + b.height
    && equal(f.scan.minimumBounds, { x, y, width, height }) && equal(f.scan.previewReasons, reasons), "联合下界或预览原因不符");
}

// 对齐官方 160.9 Drill.canMine 和 countOre。全图每个钻位都独立取足迹，不能按请求种子过滤。
function verifyDrillSites(f: z.infer<typeof factsSchema>, tiles: Page["tiles"], sites: Page["drillSites"]) {
  const b = f.bounds;
  const items = new Map(Object.entries(f.miningItems));
  const blocks = new Map(f.blockFacts.map(block => [block.blockId, block]));
  requireFact(blocks.size === f.blockFacts.length && items.size > 0
    && new Set([...items.values()].map(item => item.id)).size === items.size, "重复方块或物品编号");
  for (const site of sites) {
    const drill = blocks.get(site.drillBlockId);
    const { x, y } = site;
    requireFact(drill?.size === 2 && drill.tier !== undefined && drill.blockedItems
      && equal(site.footprint, { minX: x, minY: y, maxX: x + 1, maxY: y + 1, size: 2, offset: 0 }),
    "钻位足迹或可采依据不符");
    const groups = new Map<string, { x: number; y: number }[]>();
    for (let tx = x; tx <= x + 1; tx++) {
      for (let ty = y; ty <= y + 1; ty++) {
        const tile = tiles[(tx - b.x) * b.height + ty - b.y];
        requireFact(tile?.x === tx && tile.y === ty && !tile.staticObstacle && tile.building === null,
          "钻位足迹越界或冲突");
        const name = tile.oreName;
        if (name === null) {
          requireFact(tile.oreHardness === null, "空矿格硬度不符");
          continue;
        }
        const item = items.get(name);
        requireFact(item && item.hardness === tile.oreHardness, "矿格物品或硬度不符");
        if (item.hardness > drill.tier || drill.blockedItems.includes(name)) continue;
        const cells = groups.get(name) ?? [];
        cells.push({ x: tx, y: ty });
        groups.set(name, cells);
      }
    }
    // 原生排序后取末项，普通优先，其次按格数和物品编号取大者。
    const winner = [...groups.keys()].sort((a, b) =>
      Number(items.get(b)!.lowPriority) - Number(items.get(a)!.lowPriority)
      || groups.get(a)!.length - groups.get(b)!.length || items.get(a)!.id - items.get(b)!.id).at(-1);
    requireFact(winner && site.resourceId === "item:" + winner && site.hardness === items.get(winner)!.hardness
      && site.effectiveOreCount === groups.get(winner)!.length && equal(site.effectiveOreTiles, groups.get(winner)),
    "钻位主矿或有效格不符");
  }
}

type Transport = Pick<BridgeClient, "callWithEnvelope">;

export async function freezeJointMiningSnapshot(bridge: Transport, input: JointMiningRequest, timeout = 15000) {
  const request = JointMiningRequestSchema.parse(input);
  const start = performance.now();
  const initial = await bridge.callWithEnvelope("l2_planning.freeze_joint_mining_snapshot", request, timeout);
  const ticket = readonlyFields.extend({ ...frame.shape, freezeId: id }).parse(initial.result);
  const { freezeId } = ticket;
  const header = await bridge.callWithEnvelope("l2_planning.get_joint_mining_manifest", { freezeId }, timeout);
  const { freezeRef: ref, manifest: raw } = response.extend({ manifest: z.string() }).parse(header.result);
  const m = manifest.parse(decode(raw, "manifest", ref.globalDigest, limits.manifestBytes));
  const f = m.facts, b = request.bounds, area = b.width * b.height;
  const sr = f.snapshotRef;
  const expected = createHash("sha256").update(["joint-mining-v3", ref.freezeId, ref.updateId, ref.tickBits,
    ref.bridgeInstanceId, ref.worldSessionId, JSON.stringify(ref.sectorId), sr.gameVersion, sr.rulesFingerprint,
    sr.contentDataDigest, sr.mapFingerprint].join("|")).digest("hex");
  requireFact(sr.snapshotId === expected && sr.status === "CURRENT" && f.buildCostMultiplier === f.rules.buildCostMultiplier
    && f.storage.poolId === ref.worldSessionId + "/core/" + f.core.id
    && f.transportProfiles.every(p => p.evidenceRef === sr.snapshotId + "#transport/" + p.block), "快照身份或依据不符");
  const origin = { updateId: ref.updateId, tickBits: ref.tickBits, sampledTick: ref.sampledTick };
  tick(ref);
  let last = sessionTick(header.session, ref, sessionTick(initial.session, ref, ref.sampledTick));
  requireFact(m.freezeId === freezeId && ref.freezeId === freezeId && equal(m.frame, origin)
    && equal(origin, { updateId: ticket.updateId, tickBits: ticket.tickBits, sampledTick: ticket.sampledTick })
    && equal(m.request, request) && equal(f.products, request.products) && f.sectorId === ref.sectorId
    && f.source.bridgeInstanceId === ref.bridgeInstanceId && f.source.worldSessionId === ref.worldSessionId
    && equal(f.snapshotRef.source, { kind: "bridge", ...f.source }) && f.sampledTick === ref.sampledTick && f.snapshotRef.sampledTick === ref.sampledTick
    && ["rulesFingerprint", "contentDataDigest", "mapFingerprint"].every(k => typeof f[k] === "string" && f[k] === f.snapshotRef[k]),
  "清单身份不符");
  requireFact(equal(f.bounds.requested, b) && equal(rectangle.strip().parse(f.bounds), b)
    && b.x + b.width <= f.worldWidth && b.y + b.height <= f.worldHeight && f.regionScannedCount === area
    && !["tiles", "drillSites", "buildings", "request", "freezeRef"].some(k => k in f)
    && m.pages.length === Math.ceil(area / limits.pageTiles) && Buffer.byteLength(raw) + m.pageBytes <= limits.bytes,
  "联合范围或总大小不符");
  const tiles: Page["tiles"] = [], oreTiles: Page["oreTiles"] = [], buildings: Page["buildings"] = [], drillSites: Page["drillSites"] = [];
  let bytes = 0;
  for (const [pageIndex, d] of m.pages.entries()) {
    const offset = tiles.length;
    requireFact(d.pageIndex === pageIndex && d.offset === offset && d.count === Math.min(limits.pageTiles, area - offset),
      "页序或覆盖不符");
    const reply = await bridge.callWithEnvelope("l2_planning.get_joint_mining_page", { freezeRef: ref, pageIndex }, timeout);
    last = sessionTick(reply.session, ref, last);
    const part = response.extend({ pageIndex: nat, payload: z.string() }).parse(reply.result);
    requireFact(equal(part.freezeRef, ref) && part.pageIndex === pageIndex && Buffer.byteLength(part.payload) === d.bytes,
      "跨冻结拼页或载荷截断");
    bytes += d.bytes;
    requireFact(bytes <= m.pageBytes, "分页超限");
    const chunk = page.parse(decode(part.payload, "page", d.digest, limits.pageBytes));
    requireFact(chunk.freezeId === freezeId && chunk.pageIndex === pageIndex && chunk.offset === offset
      && chunk.tiles.length === d.count && chunk.drillSites.length <= 2 * d.count && chunk.oreTiles.length <= d.count
      && buildings.length + chunk.buildings.length <= limits.placements, "分页身份或数量不符");
    for (const key of ["tiles", "oreTiles", "buildings", "drillSites"] as const) {
      for (const [n, { x, y }] of chunk[key].entries()) {
        const i = (x - b.x) * b.height + y - b.y;
        requireFact(x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height
          && i >= offset && i < offset + d.count && (key !== "tiles" || i === offset + n), "分页坐标不符");
      }
    }
    tiles.push(...chunk.tiles);
    buildings.push(...chunk.buildings);
    drillSites.push(...chunk.drillSites);
    oreTiles.push(...chunk.oreTiles);
  }
  requireFact(bytes === m.pageBytes && tiles.length === area && drillSites.length === f.drillSiteCount
    && new Set(drillSites.map(s => [s.x, s.y, s.drillBlockId].join("/"))).size === drillSites.length
    && new Set(buildings.map(s => s.id)).size === buildings.length
    && buildings.reduce((n, s) => n + s.neighborIds.length + (Array.isArray(s.incoming) ? s.incoming.length : 0), 0) <= limits.links,
  "分页总数或实体不符");
  verifyDrillSites(f, tiles, drillSites);
  const c = f.core;
  requireFact(c.x === request.core.x && c.y === request.core.y && c.team === f.rules.team && c.poolMembers.includes(c.id)
    && buildings.some(s => s.id === c.id && s.core === true && s.team === c.team && s.x === c.x && s.y === c.y)
    && request.products.every(p => f.storage.freeByProduct[p] > 0
      && f.storage.freeByProduct[p] === c.storageCapacity - c.inventory[p]), "核心或库存池不符");
  verifyClusters(f, request, tiles, oreTiles, buildings);
  requireFact(performance.now() - start < limits.ttlMs, "冻结过期");
  return immutable({ ...f, request, freezeRef: ref, tiles, buildings, drillSites, scan: { ...f.scan, oreTiles } });
}

export type JointMiningSnapshot = Awaited<ReturnType<typeof freezeJointMiningSnapshot>>;

// 归属来自冻结时逐格验证过的原生主矿，不能从出路标签反推。
function verifyClaims(snapshot: JointMiningSnapshot, drills: JointMiningLayout["placements"], result: {
  outlets: { sourceId: string; oreClaims?: z.infer<typeof claim>[] }[];
  canPlace: boolean; reasonCodes: string[];
}) {
  if (!snapshot.request.mode) {
    requireFact(result.outlets.every(o => !o.oreClaims), "旧模式冒领矿格");
    return;
  }
  const owners = new Map(snapshot.scan.oreTiles.map(t => [t.x + "/" + t.y, t.clusterId]));
  const covered = new Set<number>(), used = new Set<string>();
  const sites = new Map(snapshot.drillSites.map(s => [[s.x, s.y, s.drillBlockId].join("/"), s]));
  for (const drill of drills) {
    const claims = result.outlets.find(o => o.sourceId === drill.facilityId)?.oreClaims;
    if (drill.reusedExisting) {
      requireFact(!claims, "复用钻头冒领矿格");
      continue;
    }
    const site = sites.get([drill.position.x, drill.position.y, drill.blockId].join("/"));
    requireFact(site && site.resourceId === drill.resourceId && claims?.length === site.effectiveOreCount, "钻位或归属数量不符");
    for (const [i, { x, y }] of site.effectiveOreTiles.entries()) {
      const key = x + "/" + y, clusterId = owners.get(key);
      requireFact(clusterId !== undefined && !used.has(key) && equal(claims[i], { x, y, clusterId }), "漏格、重复或跨片冒领");
      used.add(key);
      covered.add(clusterId);
    }
  }
  if (covered.size !== snapshot.scan.clusters.length)
    requireFact(!result.canPlace && result.reasonCodes.includes("CLUSTER_INPUT_MISSING"), "缺片只能诊断");
}

/** 仅提供原生可放置与物理边证明，运力及施工许可由下游独立判定。 */
export async function checkJointMiningPlacements(bridge: Transport, snapshot: JointMiningSnapshot,
  input: JointMiningLayout, timeout = 15000) {
  const layout = JointMiningLayoutSchema.parse(input);
  const ref = snapshot.freezeRef;
  const reply = await bridge.callWithEnvelope("l2_planning.check_joint_mining_placements", { freezeRef: ref, ...layout }, timeout);
  const result = readonlyFields.extend({
    freezeRef: MiningFreezeRefSchema, checkedSnapshotId: id, checkedLayout: JointMiningLayoutSchema,
    proofScope: z.literal("joint_mining_physical_edges_cost_only"), executable: z.literal(false),
    previewOnly: z.boolean(), checkedFrame: frame, sameFrame: z.boolean(), status: z.enum(["CURRENT", "UNKNOWN"]),
    canPlace: z.boolean(), reasonCodes: z.array(id), outlets: z.array(z.object({
      sourceId: id, resourceId: resource, oreClaims: z.array(claim).min(1).max(4).optional(), contactIds: z.array(id).min(1), terminalId: z.literal("core"), terminalBuildingId: nat,
    }).strict()), preflight: z.object({
      dryRun: z.literal(true), modifiesWorld: z.literal(false), ignoreUnits: z.literal(false),
      allValid: z.boolean(), materialsSufficient: z.boolean(), itemCount: nat, totalCost: z.record(nat),
    }).passthrough(),
  }).parse(reply.result);
  const now = result.checkedFrame;
  sessionTick(reply.session, ref, now.sampledTick);
  requireFact(equal(result.freezeRef, ref) && result.checkedSnapshotId === snapshot.snapshotRef.snapshotId
    && equal(layout, result.checkedLayout) && BigInt(now.updateId) >= BigInt(ref.updateId) && tick(now) >= tick(ref)
    && result.sameFrame === (ref.tickBits === now.tickBits && ref.updateId === now.updateId)
    && result.previewOnly === (snapshot.tiles.length > 4096 || snapshot.scan.scannedCount > 2048
      || layout.placements.length > 256 || layout.links.length > 1024), "预检身份或范围不符");
  const drills = layout.placements.filter(p => p.resourceId);
  requireFact(result.preflight.itemCount === layout.placements.filter(p => !p.reusedExisting).length
    && result.canPlace === (result.status === "CURRENT" && !result.reasonCodes.length && result.preflight.allValid
      && result.preflight.materialsSufficient) && result.outlets.length === drills.length
    && drills.every(p => result.outlets.some(o => o.sourceId === p.facilityId && o.resourceId === p.resourceId
      && o.terminalBuildingId === snapshot.core.id)), "原生预检或实际终点不符");
  verifyClaims(snapshot, drills, result);
  if (result.canPlace) {
    const p = result.preflight;
    const items = z.array(z.object({
      index: nat, blockName: id, rotation: nat, x: nat, y: nat, placementValid: z.literal(true),
      placeValidVanilla: z.literal(true), banned: z.literal(false), techUnlocked: z.literal(true),
      intraBlueprintOverlap: z.literal(false), failureCodes: z.tuple([]),
    })).parse(p.items);
    const additions = layout.placements.filter(a => !a.reusedExisting);
    requireFact(p.ok === true && p.team === snapshot.core.team && p.hasOverlap === false && p.costCheckSkipped === null
      && p.allPlacementsValid === true && p.validPlacementCount === additions.length && p.invalidPlacementCount === 0
      && equal(p.failureCodes, []) && additions.length > 0 && items.length === additions.length, "原生放置未通过");
    const totals = new Map<string, number>();
    for (const [index, a] of additions.entries()) {
      const item = items[index], block = snapshot.blockFacts.find(b => b.blockId === a.blockId);
      requireFact(block?.allowed && item.index === index && item.blockName === a.blockId && item.rotation === a.rotation
        && item.x === a.position.x && item.y === a.position.y, "原生放置项不符");
      for (const [key, base] of Object.entries(block.baseCost)) {
        const amount = Math.round(Math.fround(Math.fround(base) * Math.fround(snapshot.buildCostMultiplier)));
        if (!amount) continue;
        const name = key.slice(5), total = (totals.get(name) ?? 0) + amount;
        requireFact(total < 2147483647 && total <= snapshot.core.inventory[key], "库存不足或溢出");
        totals.set(name, total);
      }
    }
    const cost = z.object({
      buildCostMultiplier: z.number(), infiniteResources: z.literal(false), materialsSufficient: z.literal(true),
      costCheckSkipped: z.null(), missingItems: z.tuple([]), totalCost: z.record(nat), items: z.array(z.object({
        item: id, required: nat, available: nat, deficit: z.literal(0), sufficient: z.literal(true),
      })),
    }).parse(p.cost);
    requireFact(equal(p.totalCost, Object.fromEntries(totals)) && equal(cost.totalCost, p.totalCost)
      && cost.buildCostMultiplier === snapshot.buildCostMultiplier && cost.items.length === totals.size
      && new Set(cost.items.map(i => i.item)).size === totals.size
      && cost.items.every(i => totals.get(i.item) === i.required && i.available === snapshot.core.inventory["item:" + i.item]),
    "总成本或可用建材不符");
    for (const o of result.outlets) {
      const contacts = layout.links.filter(l => l.fromFacilityId === o.sourceId && l.resourceId === o.resourceId);
      requireFact(equal(contacts.map(l => l.toFacilityId).sort(), [...o.contactIds].sort()), "钻头出边不符");
    }
  }
  return immutable(result);
}

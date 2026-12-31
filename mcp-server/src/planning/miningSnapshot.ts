import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { BridgeClient, BridgeSessionEnvelope } from "../bridgeClient.js";
import { IndustrialOreSchema, IndustrialProductSchema } from "./industrialContracts.js";
import type { MiningPlacementRequest, MiningSnapshot, MiningSnapshotFacts } from "./bridgePlanningClient.js";

export const MINING_LIMITS = Object.freeze({
  tiles: 16384, pageTiles: 4096, placements: 1024, links: 4096,
  bytes: 32 << 20, pageBytes: 8 << 20, manifestBytes: 2 << 20, ttlMs: 60000,
});

const nat = z.number().int().safe().nonnegative();
const point = z.object({ x: nat, y: nat }).strict();
const rectangle = point.extend({ width: nat.positive(), height: nat.positive() });
const hex = z.string().regex(/^[0-9a-f]{64}$/);
const text = z.string().min(1).max(128);
const record = z.record(z.unknown());
type Row = Record<string, unknown>;

export const MiningRequestSchema = z.object({
  bounds: rectangle, core: point, seed: point.extend({ resourceId: IndustrialOreSchema }),
  products: z.array(IndustrialProductSchema).min(1).max(4).refine((p) => new Set(p).size === p.length),
}).strict().refine(({ bounds: b, seed, core }) => b.width * b.height <= MINING_LIMITS.tiles
  && [seed, core].every((p) => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height));
export type MiningSnapshotRequest = z.infer<typeof MiningRequestSchema>;

const frame = z.object({
  updateId: z.string().refine((n) => /^(0|[1-9][0-9]{0,18})$/.test(n) && BigInt(n) <= 9223372036854775807n),
  tickBits: z.string().regex(/^[0-9a-f]{16}$/), sampledTick: nat,
}).strict();
type Frame = z.infer<typeof frame>;
export const MiningFreezeRefSchema = frame.extend({
  freezeId: text, globalDigest: hex, bridgeInstanceId: text, worldSessionId: text, sectorId: nat.nullable(),
});
export type MiningFreezeRef = z.infer<typeof MiningFreezeRefSchema>;
const response = z.object({
  schemaVersion: z.literal(2), freezeRef: MiningFreezeRefSchema, readOnly: z.literal(true),
  modifiesWorld: z.literal(false), queuedCount: z.literal(0), status: z.literal("CURRENT"), reasonCodes: z.tuple([]),
}).strict();
const manifest = z.object({
  schemaVersion: z.literal(2), freezeId: text, frame, request: MiningRequestSchema, facts: record,
  ttlMs: z.literal(MINING_LIMITS.ttlMs), pageBytes: nat.max(MINING_LIMITS.bytes),
  pages: z.array(z.object({
    pageIndex: nat, offset: nat, count: nat.positive().max(MINING_LIMITS.pageTiles),
    bytes: nat.positive().max(MINING_LIMITS.pageBytes), digest: hex,
  }).strict()).min(1).max(MINING_LIMITS.tiles / MINING_LIMITS.pageTiles),
}).strict();

export class MiningSnapshotError extends Error {
  constructor(public readonly code: string, detail: string, public readonly reasonCodes: string[] = []) {
    super(`[${code}] ${detail}`);
    this.name = "MiningSnapshotError";
  }
}

function requireMining(condition: unknown, code: string, detail: string): asserts condition {
  if (!condition) throw new MiningSnapshotError(code, detail);
}

const hash = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

function rawTick(value: Frame) {
  const tick = Buffer.from(value.tickBits, "hex").readDoubleBE();
  requireMining(Number.isFinite(tick) && tick >= 0 && Math.trunc(tick) === value.sampledTick,
    "FREEZE_MISMATCH", "原始 tick 与整数读数不一致");
  return tick;
}

function envelope(session: BridgeSessionEnvelope | null, ref: MiningFreezeRef, minTick = ref.sampledTick) {
  requireMining(session && session.tick !== null, "NO_WORLD", "冻结缺少世界会话");
  requireMining(ref.worldSessionId === session.worldSessionId && ref.sectorId === session.sectorId,
    "WORLD_SESSION_CHANGED", "冻结所属世界或区块已变化");
  // 分页期间允许世界推进。当前信封只证明会话仍有效，同帧身份来自冻结清单。
  requireMining(Number.isSafeInteger(session.tick) && session.tick >= minTick, "STALE", "响应时间回退");
  return session.tick;
}

function parseJson(s: string): Row {
  try {
    return record.parse(JSON.parse(s));
  } catch {
    throw new MiningSnapshotError("INVALID_MINING_SNAPSHOT", "冻结正文不是 JSON 对象");
  }
}

function pageRows(value: unknown, key: string, limit: number): Row[] {
  requireMining(Array.isArray(value) && value.length <= limit && value.every((v) => v && typeof v === "object"
    && !Array.isArray(v)), "INVALID_PAGE", key);
  return value;
}

/** 先逐页核对原始字节、身份和全局格序，完整收齐才把事实交给四邻与足迹校验。 */
export async function readMiningPages(bridge: Pick<BridgeClient, "callWithEnvelope">, timeout: number,
  input: MiningSnapshotRequest) {
  const request = MiningRequestSchema.parse(input);
  const initial = await bridge.callWithEnvelope<unknown>("l2_planning.freeze_mining_snapshot", request, timeout);
  requireMining(initial?.session && initial.session.tick !== null, "NO_WORLD", "没有可冻结的世界");
  const header = response.extend({ manifest: z.string() }).parse(initial.result);
  const { freezeRef: ref, manifest: raw } = header;
  rawTick(ref);
  let lastTick = envelope(initial.session, ref);
  const bytes = Buffer.byteLength(raw);
  requireMining(bytes <= MINING_LIMITS.manifestBytes && hash(raw) === ref.globalDigest,
    "FREEZE_DIGEST_MISMATCH", "清单字节数或全局摘要不符");
  const m = manifest.parse(parseJson(raw));
  const { x, y, width, height } = request.bounds;
  const area = width * height;
  requireMining(m.freezeId === ref.freezeId && m.frame.updateId === ref.updateId && m.frame.tickBits === ref.tickBits
    && m.frame.sampledTick === ref.sampledTick && isDeepStrictEqual(m.request, request), "FREEZE_MISMATCH", "冻结依据不符");
  requireMining(bytes + m.pageBytes <= MINING_LIMITS.bytes && m.pages.reduce((n, d) => n + d.bytes, 0) === m.pageBytes
    && m.pages.length === Math.ceil(area / MINING_LIMITS.pageTiles), "INVALID_PAGE", "缺块、重块或总字节超限");
  const rows: Record<"tiles" | "drillSites" | "buildings" | "oreTiles", Row[]> = {
    tiles: [], drillSites: [], buildings: [], oreTiles: [],
  };
  for (const [i, d] of m.pages.entries()) {
    requireMining(d.pageIndex === i && d.offset === rows.tiles.length
      && d.count === Math.min(MINING_LIMITS.pageTiles, area - d.offset), "INVALID_PAGE", "页序或覆盖不符");
    const reply = await bridge.callWithEnvelope<unknown>("l2_planning.get_mining_snapshot_page",
      { freezeRef: ref, pageIndex: i }, timeout);
    requireMining(reply?.result, "INVALID_PAGE", "缺少请求的分页");
    const page = response.extend({ pageIndex: nat, payload: z.string() }).parse(reply.result);
    lastTick = envelope(reply.session, ref, lastTick);
    requireMining(isDeepStrictEqual(page.freezeRef, ref) && page.pageIndex === i,
      "FREEZE_MISMATCH", "分页来自其他冻结或顺序错误");
    requireMining(Buffer.byteLength(page.payload) === d.bytes && hash(page.payload) === d.digest,
      "FREEZE_DIGEST_MISMATCH", "分页字节数或摘要不符");
    const chunk = parseJson(page.payload);
    requireMining(chunk.freezeId === ref.freezeId && chunk.pageIndex === i && chunk.offset === d.offset,
      "INVALID_PAGE", "分页正文身份不符");
    for (const key of ["tiles", "drillSites", "buildings", "oreTiles"] as const) {
      const part = pageRows(chunk[key], key, key === "drillSites" ? d.count * 2 : d.count);
      for (const row of part) {
        const dx = typeof row.x === "number" ? row.x - x : NaN;
        const dy = typeof row.y === "number" ? row.y - y : NaN;
        const index = dx * height + dy;
        requireMining(Number.isSafeInteger(dx) && Number.isSafeInteger(dy) && dx >= 0 && dx < width && dy >= 0 && dy < height
          && index >= d.offset && index < d.offset + d.count && (key !== "tiles" || index === rows.tiles.length),
        "INVALID_PAGE", "坐标越界、重复或不属于本页");
        rows[key].push(row);
      }
    }
    requireMining(rows.tiles.length === d.offset + d.count, "INVALID_PAGE", "分页缺格");
  }
  const { oreTiles, ...spatial } = rows;
  const scan = record.parse(m.facts.scan);
  requireMining(rows.tiles.length === area && !("oreTiles" in scan)
    && !["tiles", "drillSites", "buildings", "freezeRef", "request"].some((key) => key in m.facts),
  "INVALID_PAGE", "空间事实覆盖冲突");
  return { ...m.facts, ...spatial, scan: { ...scan, oreTiles }, request, freezeRef: ref };
}

export function verifyMiningIdentity(s: MiningSnapshotFacts) {
  const { snapshotRef: r, freezeRef: f, source } = s;
  rawTick(f);
  const expected = hash(["mining-v2", f.freezeId, f.updateId, f.tickBits, f.bridgeInstanceId, f.worldSessionId,
    JSON.stringify(f.sectorId), r.gameVersion, r.rulesFingerprint, r.contentDataDigest, r.mapFingerprint].join("|"));
  requireMining(r.source.kind === "bridge" && r.status === "CURRENT" && r.snapshotId === expected
    && f.worldSessionId === source.worldSessionId && r.source.worldSessionId === source.worldSessionId
    && f.bridgeInstanceId === source.bridgeInstanceId && r.source.bridgeInstanceId === source.bridgeInstanceId
    && f.sampledTick === s.sampledTick && f.sampledTick === r.sampledTick && f.sectorId === s.sectorId,
  "FREEZE_MISMATCH", "快照标识、实例、世界或原始帧不一致");
  const { storage, core } = s;
  requireMining(s.transportProfiles.every((p) => p.evidenceRef === r.snapshotId + "#transport/" + p.block
    && (p.itemsPerSec === null) === (p.basis === "unknown")), "INVALID_MINING_SNAPSHOT", "理论运量来源不符");
  requireMining(storage.poolId === f.worldSessionId + "/core/" + core.id && isDeepStrictEqual(storage.freeByProduct,
    Object.fromEntries(s.products.map((p) => [p, core.storageCapacity - core.inventory[p]]))),
  "INVALID_MINING_SNAPSHOT", "库存池或可用余量不符");
}

const outlet = z.object({
  sourceId: text, resourceId: text, contactIds: z.array(text).min(1).max(8),
  terminalId: text, terminalBuildingId: z.number().int().safe().nullable(),
}).strict();
const receipt = response.extend({
  checkedSnapshotId: hex, checkedFrame: frame, sameFrame: z.boolean(), canPlace: z.literal(true),
  proofScope: z.literal("mining_group_placement_ore_ports_cost_outlets_only"),
  previewOnly: z.boolean(), executable: z.literal(false), checkedLayout: record, preflight: record,
  outlets: z.array(outlet).max(MINING_LIMITS.placements),
});
export type MiningPlacementResult = Omit<z.infer<typeof receipt>, "checkedLayout"> & { checkedLayout: MiningPlacementRequest };

export function verifyMiningReceipt(snapshot: MiningSnapshot, layout: MiningPlacementRequest,
  reply: { session: BridgeSessionEnvelope | null; result: unknown }): MiningPlacementResult {
  const raw = record.parse(reply.result);
  const ref = snapshot.freezeRef;
  envelope(reply.session, ref);
  requireMining(isDeepStrictEqual(raw.freezeRef, ref) && raw.checkedSnapshotId === snapshot.snapshotRef.snapshotId,
    "FREEZE_MISMATCH", "整组预检引用与冻结不一致");
  if (raw.status !== "CURRENT" || raw.canPlace !== true) {
    throw new MiningSnapshotError("PREFLIGHT_REJECTED", "整组原生预检未通过", z.array(z.string()).parse(raw.reasonCodes));
  }
  const result = receipt.parse(raw);
  const now = result.checkedFrame;
  envelope(reply.session, ref, now.sampledTick);
  const preview = snapshot.tiles.length > 4096 || snapshot.scan.scannedCount > 2048
    || layout.placements.length > 256 || layout.links.length > 1024;
  requireMining(BigInt(now.updateId) >= BigInt(ref.updateId) && rawTick(now) >= rawTick(ref)
    && result.sameFrame === (now.tickBits === ref.tickBits && now.updateId === ref.updateId)
    && result.previewOnly === preview && isDeepStrictEqual(result.checkedLayout, layout),
  "INVALID_PREFLIGHT", "预检帧、整组布局或预览限制不符");
  checkOutlets(snapshot, layout, result.outlets);
  return { ...result, checkedLayout: layout };
}

type Box = Pick<MiningSnapshot["core"]["footprint"], "minX" | "minY" | "maxX" | "maxY">;

/** 单格朝多格足迹的入边方向，与原生 Footprint.inboundRotation 对齐。 */
export function inbound(p: { x: number; y: number }, f: Box): number {
  if (p.y >= f.minY && p.y <= f.maxY) {
    if (p.x === f.minX - 1) return 0;
    if (p.x === f.maxX + 1) return 2;
  }
  if (p.x >= f.minX && p.x <= f.maxX) {
    if (p.y === f.minY - 1) return 1;
    if (p.y === f.maxY + 1) return 3;
  }
  return -1;
}

type DirectedLink = MiningPlacementRequest["links"][number] & { direction: number };

/** 以原生回执的每个接触格为起点，对照提交的整张有向图验证终点。交叉器只沿原方向前进。 */
function checkOutlets(snapshot: MiningSnapshot, layout: MiningPlacementRequest, rows: z.infer<typeof outlet>[]) {
  const byId = new Map(layout.placements.map((f) => [f.facilityId, f]));
  const buildings = new Map(snapshot.buildings.map((b) => [b.id, b]));
  const sizes = new Map(snapshot.blockFacts.map((b) => [b.blockId, b.size]));
  const boxes = new Map<string, Box>([["core", snapshot.core.footprint]]);
  const outgoing = new Map<string, DirectedLink[]>();
  for (const f of layout.placements) {
    const size = sizes.get(f.blockId)!;
    const offset = Math.floor((size - 1) / 2);
    const minX = f.position.x - offset, minY = f.position.y - offset;
    boxes.set(f.facilityId, { minX, minY, maxX: minX + size - 1, maxY: minY + size - 1 });
    if (f.buildingId !== undefined) {
      const b = buildings.get(f.buildingId);
      requireMining(b?.enabled && b.team === snapshot.core.team && b.block === f.blockId && b.size === size
        && b.x === f.position.x && b.y === f.position.y && b.rotation === f.rotation,
      "INVALID_PREFLIGHT", "复用实物与冻结依据不符");
    }
  }
  for (const link of layout.links) {
    const from = byId.get(link.fromFacilityId)!;
    const to = byId.get(link.toFacilityId);
    const transport = from.blockId === "conveyor" || from.blockId === "junction";
    let direction = transport ? inbound(from.position, boxes.get(link.toFacilityId)!)
      : to ? inbound(to.position, boxes.get(from.facilityId)!) : -1;
    requireMining(direction >= 0, "INVALID_PREFLIGHT", "出料连接不相邻");
    if (!transport) direction = (direction + 2) & 3;
    requireMining((from.blockId !== "conveyor" || from.rotation === direction)
      && (to?.blockId !== "conveyor" || to.rotation !== ((direction + 2) & 3)),
    "INVALID_PREFLIGHT", "出料带方向不符");
    const list = outgoing.get(link.fromFacilityId) ?? [];
    list.push({ ...link, direction });
    outgoing.set(link.fromFacilityId, list);
  }
  const ends = new Map<DirectedLink, string>();
  function terminal(first: DirectedLink) {
    const path = new Set<DirectedLink>();
    let current = first;
    while (!ends.has(current)) {
      requireMining(!path.has(current), "INVALID_PREFLIGHT", "出料回路");
      path.add(current);
      const target = byId.get(current.toFacilityId);
      if (target?.blockId !== "conveyor" && target?.blockId !== "junction") break;
      const next = outgoing.get(target.facilityId)?.filter((e) => e.resourceId === current.resourceId
        && (target.blockId !== "junction" || e.direction === current.direction));
      requireMining(next?.length === 1, "INVALID_PREFLIGHT", "出料断线或分叉");
      current = next[0];
    }
    const end = ends.get(current) ?? current.toFacilityId;
    for (const e of path) ends.set(e, end);
    return end;
  }
  const sources = layout.placements.filter((f) => f.resourceId || f.blockId === "graphite-press" || f.blockId === "silicon-smelter");
  const seen = new Set<string>();
  requireMining(rows.length === sources.length && rows.length > 0, "INVALID_PREFLIGHT", "出料来源数量不符");
  for (const row of rows) {
    const source = byId.get(row.sourceId);
    const product = source?.resourceId ?? (source?.blockId === "graphite-press" ? "item:graphite"
      : source?.blockId === "silicon-smelter" ? "item:silicon" : undefined);
    const target = row.terminalId === "core" ? snapshot.core.id : byId.get(row.terminalId)?.buildingId ?? null;
    const contacts = outgoing.get(row.sourceId) ?? [];
    requireMining(!seen.has(row.sourceId) && product === row.resourceId && row.terminalBuildingId === target
      && contacts.length === row.contactIds.length && new Set(row.contactIds).size === contacts.length
      && contacts.every((e) => e.resourceId === row.resourceId && row.contactIds.includes(e.toFacilityId)
        && terminal(e) === row.terminalId),
    "INVALID_PREFLIGHT", "出料源、接触格或终点不符");
    for (let i = 1; i < row.contactIds.length; i++) {
      const a = byId.get(row.contactIds[i - 1]), b = byId.get(row.contactIds[i]);
      requireMining(source?.resourceId && a?.blockId === "conveyor" && b?.blockId === "conveyor" && a.rotation === b.rotation
        && outgoing.get(a.facilityId)?.some((e) => e.toFacilityId === b.facilityId),
      "INVALID_PREFLIGHT", "多接触必须按同向直带的上游到下游排列");
    }
    seen.add(row.sourceId);
  }
  requireMining(ends.size === layout.links.length, "INVALID_PREFLIGHT", "存在未追溯的连接");
}

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { SnapshotRefSchema } from "./contracts.js";
import { IndustrialDrillSupplySchema, IndustrialOreSchema, IndustrialProductSchema } from "./industrialContracts.js";
import type { IndustrialBlock, IndustrialDemandRequest } from "./industrialContracts.js";
import { projectIndustrialRecipe } from "./knowledgeProjection.js";
import {
  MINING_LIMITS, MiningFreezeRefSchema, MiningRequestSchema, inbound, readMiningPages, verifyMiningIdentity,
  verifyMiningReceipt, type MiningPlacementResult, type MiningSnapshotRequest,
} from "./miningSnapshot.js";
import type { SnapshotRef } from "./contracts.js";
import type { BridgeClient, BridgeSessionEnvelope } from "../bridgeClient.js";

export interface PlanningCoordinate {
  x: number;
  y: number;
}

export interface PlanningBoundsValue {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlanningBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  requested: PlanningBoundsValue;
  clipped: boolean;
  maxTiles: number;
}

export interface BridgePlanningScan {
  bounds: PlanningBounds;
  seed: PlanningCoordinate | null;
  oreName: string | null;
  oreHardness: number | null;
  oreTiles: PlanningCoordinate[];
  scannedCount: number;
  maxTiles: number;
  truncated: boolean;
  scanComplete: boolean;
  scopeBoundary?: boolean;
  coverageRatio: null;
  status: "NOT_REQUESTED" | "COMPLETE" | "UNKNOWN";
  reasonCodes: string[];
}

export interface BridgePlanningSnapshot {
  schemaVersion: 1;
  status: "CURRENT" | "UNKNOWN" | "NO_WORLD" | "STALE";
  snapshotRef: SnapshotRef | null;
  source: {
    bridgeInstanceId: string;
    worldSessionId: string;
  };
  sectorId: number | null;
  sampledTick: number | null;
  reasonCodes: string[];
  bounds: PlanningBounds;
  regionScannedCount: number;
  regionTruncated: boolean;
  scan: BridgePlanningScan;
  rulesFingerprint: string;
  contentDataDigest: string;
  mapFingerprint: string;
  worldWidth: number;
  worldHeight: number;
  tiles: Array<Record<string, unknown>>;
  buildings: Array<Record<string, unknown>>;
  existingFlowE: BridgePlanningUnknownMeasurement;
  sharedCapacity: BridgePlanningUnknownMeasurement;
  coreReceiveCapacity: BridgePlanningUnknownMeasurement;
  [key: string]: unknown;
}

export interface BridgePlanningUnknownMeasurement {
  state: "unknown";
  value: null;
  unit: "item/s";
  reasonCode: string;
}

export interface BridgePlanningOperation {
  schemaVersion: 1;
  status: "CURRENT" | "UNKNOWN" | "NO_WORLD" | "STALE" | "PARTIAL";
  snapshotRef: SnapshotRef | null;
  source: {
    bridgeInstanceId: string;
    worldSessionId: string;
  };
  sectorId: number | null;
  sampledTick: number | null;
  reasonCodes: string[];
  readOnly: true;
  modifiesWorld: false;
  [key: string]: unknown;
}

export interface SnapshotRequest {
  bounds: { x: number; y: number; width: number; height: number };
  seed?: PlanningCoordinate | null;
  maxScanTiles?: number;
  [key: string]: unknown;
}

export interface DrillGridRequest {
  drillBlock: string;
  options?: {
    minOrePerDrill?: number;
    maxDrills?: number;
    maxCandidates?: number;
    maxSearchTries?: number;
    uncoveredDetailLimit?: number;
  };
  [key: string]: unknown;
}

export interface RouteGridRequest {
  start: PlanningCoordinate;
  goal: PlanningCoordinate;
  options?: {
    allowJunction?: boolean;
    allowBridge?: boolean;
    maxExpandedNodes?: number;
    turnPenalty?: number;
    mergeGoal?: boolean;
  };
  [key: string]: unknown;
}

export interface PlacementCheckRequest {
  placements: Array<{ blockName: string; x: number; y: number; rotation: number }>;
  team?: string;
  ignoreUnits?: boolean;
  [key: string]: unknown;
}

// 工业接口只在内部使用。额外证据保留在快照上，传给 CMP 的 recipeFacts 仍严格遵守原合同。
const int = z.number().int().safe();
const nat = int.nonnegative();
const positive = z.number().positive().finite();
const point = z.object({ x: nat, y: nat }).strict();
const rectangle = point.extend({ width: int.positive(), height: int.positive() });
const products = z.array(IndustrialProductSchema).min(1).max(4).refine((ids) => new Set(ids).size === ids.length);
const industrialRequest = z.object({
  bounds: rectangle, core: point, products,
  seed: point.extend({ resourceId: IndustrialOreSchema }).optional(),
  maxScanTiles: int.min(1).max(2048).optional(),
}).strict().refine(({ bounds }) => bounds.width * bounds.height <= 4096);
export type IndustrialSnapshotRequest = z.infer<typeof industrialRequest>;

const blockNames = ["mechanical-drill", "pneumatic-drill", "conveyor", "junction", "graphite-press",
  "silicon-smelter", "combustion-generator", "power-node"] as const;
const blockName = z.enum(blockNames);
const item = z.union([IndustrialOreSchema, IndustrialProductSchema]);
const direction = int.min(0).max(3);
const facilityId = z.string().min(1).refine((s) => s === s.trim());
const layout = z.object({
  placements: z.array(z.object({
    facilityId, blockId: blockName, position: point, rotation: direction,
    reusedExisting: z.boolean().optional(), resourceId: IndustrialOreSchema.optional(),
  }).strict()).min(1).max(256),
  links: z.array(z.object({ fromFacilityId: facilityId, toFacilityId: facilityId, resourceId: item }).strict()).min(1).max(1024),
}).strict();
export type IndustrialPlacementRequest = z.infer<typeof layout>;

/** 大布局使用独立入口；复用必须提供本次冻结中的原生实体编号。 */
export const MiningLayoutSchema = layout.extend({
  placements: z.array(layout.shape.placements.element.extend({ buildingId: int.optional() })
    .refine((f) => f.facilityId.length <= 128 && Boolean(f.reusedExisting) === (f.buildingId !== undefined)
      && f.blockId.endsWith("-drill") === (f.resourceId !== undefined))).min(1).max(MINING_LIMITS.placements),
  links: layout.shape.links.max(MINING_LIMITS.links),
}).superRefine(({ placements, links }, ctx) => {
  const ids = new Set(placements.map((f) => f.facilityId));
  if (ids.size !== placements.length || ids.has("core") || links.some((e) => !ids.has(e.fromFacilityId)
    || e.fromFacilityId === e.toFacilityId || e.toFacilityId !== "core" && !ids.has(e.toFacilityId))) {
    ctx.addIssue({ code: "custom", message: "设施标识重复或连接端点不明" });
  }
});
export type MiningPlacementRequest = z.infer<typeof MiningLayoutSchema>;

const footprint = z.object({ minX: int, minY: int, maxX: int, maxY: int, size: int.positive(), offset: int }).strict();
const ports = z.array(z.object({
  x: int, y: int, rotation: direction, resourceIds: z.array(item).min(1),
}).strict());
const plant = z.enum(["graphite-press", "silicon-smelter", "combustion-generator"]);
const evidence = z.object({
  blockId: plant, producer: z.record(z.unknown()), timeScale: positive, evidenceRef: z.string(),
}).strict();
const fuelRecipe = z.literal("block:combustion-generator/generate-power");
const measuredUnknown = z.object({
  state: z.literal("unknown"), value: z.null(), unit: z.literal("item/s"), reasonCode: z.string().min(1),
}).strict();
const fullBounds = rectangle.extend({ requested: rectangle, clipped: z.literal(false), maxTiles: z.literal(4096) });
const industrialFacts = z.object({
  schemaVersion: z.literal(1), status: z.literal("CURRENT"), snapshotRef: SnapshotRefSchema,
  readOnly: z.literal(true), modifiesWorld: z.literal(false), queuedCount: z.literal(0),
  reasonCodes: z.array(z.string()).length(0), source: z.object({ worldSessionId: z.string(), bridgeInstanceId: z.string() }),
  sectorId: int.nullable(), sampledTick: nat, worldWidth: int.positive(), worldHeight: int.positive(),
  bounds: fullBounds, mapFingerprint: z.string(), contentDataDigest: z.string(), rulesFingerprint: z.string(),
  existingFlowE: measuredUnknown, sharedCapacity: measuredUnknown, coreReceiveCapacity: measuredUnknown,
  regionScannedCount: nat, regionTruncated: z.literal(false), products,
  scan: z.object({
    seed: point.nullable(), status: z.enum(["COMPLETE", "NOT_REQUESTED"]), maxTiles: int.min(1).max(2048),
    truncated: z.literal(false), scanComplete: z.literal(true), scopeBoundary: z.literal(false).optional(),
    bounds: fullBounds, coverageRatio: z.null(), reasonCodes: z.array(z.string()).length(0),
    oreName: z.string().nullable(), oreHardness: nat.nullable(), oreTiles: z.array(point), scannedCount: nat,
  }).strict(),
  tiles: z.array(point.extend({
    floor: z.string().min(1), overlay: z.string().min(1), terrainBlock: z.string().min(1),
    oreName: z.string().min(1).nullable(), oreHardness: nat.nullable(),
    solid: z.boolean(), staticObstacle: z.boolean(), deepFloor: z.boolean(),
    building: point.extend({ block: z.string(), team: z.string(), size: int.positive(), rotation: direction }).passthrough().nullable(),
  }).passthrough()).max(4096),
  buildings: z.array(point.extend({
    id: int, block: z.string(), team: z.string(), size: int.positive(), rotation: direction, footprint,
    enabled: z.boolean(), core: z.boolean(), protectedExisting: z.literal(true), hasPower: z.boolean(),
    insulated: z.boolean(), timeScale: positive, receivePorts: ports.optional(),
    dryOre: z.object({ resourceId: z.string(), effectiveOreCount: int.positive() }).nullish(),
    cargo: z.array(z.string().min(1)).optional(), minItemPosition: z.number().finite().optional(),
    bufferedByDirection: z.array(nat).length(4).optional(),
    connectedPower: z.boolean().optional(),
    powerLinks: z.array(point).nullish(), graphId: int.nullish(), graphMemberCount: nat.optional(),
    laserRange: positive.optional(), maxNodes: nat.optional(), usagePerTick: z.number().nonnegative().finite().optional(),
  }).passthrough()),
  buildCostMultiplier: z.number().finite().nonnegative(),
  rules: z.object({ team: z.string().min(1), teamId: nat, env: int, infiniteResources: z.literal(false),
    buildCostMultiplier: z.number().finite().nonnegative(), coreIncinerates: z.boolean(), buildSpeed: positive,
    blockWhitelist: z.boolean(), enemyCoreBuildRadius: z.number().finite().nonnegative(), polygonCoreProtection: z.boolean(),
    placeRangeCheck: z.boolean(), borderDarkness: z.boolean(), waves: z.boolean(), derelictRepair: z.boolean(),
    allowEnvironmentDeconstruct: z.boolean(), instantBuild: z.boolean(), fog: z.boolean(), staticFog: z.boolean(),
    limitMapArea: z.boolean(), limitX: int, limitY: int, limitWidth: nat, limitHeight: nat }).passthrough(),
  core: point.extend({
    id: int, facilityId: z.literal("core"), blockId: z.string().min(1), team: z.string().min(1),
    storageCapacity: int.positive(), inventoryItemCount: int.positive(), inventory: z.record(z.string().regex(/^item:[^\s:]+$/), nat),
    poolMembers: z.array(int).min(1), footprint, receivePorts: ports,
  }),
  blockFacts: z.array(z.object({
    blockId: blockName, size: int.positive(), allowed: z.boolean(), limit: nat, built: nat, reservedForLimit: nat,
    baseCost: z.record(z.string().regex(/^item:[^\s:]+$/), int.positive()),
    hasPower: z.boolean(), connectedPower: z.boolean(), insulated: z.boolean(), itemCapacity: nat,
    receivePorts: ports.optional(), timeScale: positive.optional(), speed: positive.optional(), capacity: int.positive().optional(),
    laserRange: positive.optional(), maxNodes: nat.optional(), usagePerTick: z.number().nonnegative().finite().optional(),
  }).passthrough()).length(blockNames.length),
  reservations: z.array(point.extend({
    owner: z.string().min(1), blockId: z.string().min(1), size: int.positive(), rotation: int, breaking: z.boolean(),
  })).max(4096),
  drillSiteCount: nat, drillSites: z.array(IndustrialDrillSupplySchema.omit({ drillId: true, demandId: true }).extend({
    x: nat, y: nat, footprint, effectiveOreCount: int.positive(), outletTiles: z.array(point), nativeDrillTicks: positive,
  })).max(8192),
  recipeEvidence: z.array(evidence).max(3),
  fuelEvidence: z.object({
    checks: z.array(z.object({
      consumer: z.enum(["ConsumeItemFlammable", "ConsumeItemExplode"]),
      filterItem: z.boolean(), matchesCoal: z.boolean(), consumed: nat,
    }).strict()).min(1).max(2),
    consumed: int.positive(), itemDurationTicks: positive,
    durationMultiplier: z.literal(1), efficiencyMultiplier: z.literal(1),
  }).strict().nullable(),
  coalFuel: z.object({
    recipeId: fuelRecipe, resourceId: z.literal("item:coal"), value: int.positive(), unit: z.literal("item"),
    basis: z.literal("perFuelCycle"), conditionsVerified: z.literal(true), evidenceRef: z.string(),
  }).strict().nullable(),
  powerProduction: positive.nullable(),
  generatorPower: z.object({
    recipeId: fuelRecipe, snapshotId: z.string(), value: positive, source: z.literal("PowerGenerator.powerProduction"),
    unit: z.literal("power/tick"), evidenceRef: z.string(),
  }).strict().nullable(),
}).passthrough();

type NativeSnapshot = z.infer<typeof industrialFacts>;
const miningBounds = fullBounds.extend({ maxTiles: z.literal(MINING_LIMITS.tiles) });
const recipeFactsSchema = z.array(evidence.omit({ producer: true }).extend({ response: z.record(z.unknown()) }));
const profile = z.object({ itemsPerSec: positive.nullable(), evidenceRef: z.string() }).strict();
const itemFilter = {
  protectedExisting: z.literal(true), acceptsItems: z.boolean(),
  filterMode: z.enum(["reject", "unrestricted", "whitelist"]), acceptedItems: z.array(z.string().min(1)),
  bridgeLink: z.object({
    position: int, x: int.nullable(), y: int.nullable(), linkValid: z.boolean(), reasonCode: z.string(),
  }).strict().nullable(),
};
const miningFacts = industrialFacts.extend({
  schemaVersion: z.literal(2), bounds: miningBounds, request: MiningRequestSchema, freezeRef: MiningFreezeRefSchema,
  scan: industrialFacts.shape.scan.extend({ bounds: miningBounds, maxTiles: z.literal(MINING_LIMITS.tiles) }),
  tiles: z.array(industrialFacts.shape.tiles.element.extend({
    unitOccupied: z.boolean(),
    building: industrialFacts.shape.tiles.element.shape.building.unwrap().extend(itemFilter).nullable(),
  })).max(MINING_LIMITS.tiles),
  drillSites: industrialFacts.shape.drillSites.max(MINING_LIMITS.tiles * 2),
  buildings: z.array(industrialFacts.shape.buildings.element.extend({
    ...itemFilter, itemBridge: z.boolean(),
    neighborIds: z.array(int), neighborhoodComplete: z.boolean(), inCorePool: z.boolean(),
    storedItems: z.record(z.string().regex(/^item:[^\s:]+$/), int.positive()).optional(),
    cargoByDirection: z.array(z.array(z.string().min(1))).length(4).optional(),
  })).max(MINING_LIMITS.tiles),
  storage: z.object({ poolId: z.string().min(1), freeByProduct: z.record(nat) }).strict(),
  transportProfiles: z.tuple([
    profile.extend({ block: z.literal("conveyor"), basis: z.enum(["conveyor-displayedSpeed", "unknown"]) }),
    profile.extend({ block: z.literal("junction"), basis: z.enum(["junction-displayedSpeed", "unknown"]), independentAxes: z.boolean() }),
  ]),
  recipeFacts: recipeFactsSchema.max(3),
});
export type MiningSnapshotFacts = z.infer<typeof miningFacts>;
export type MiningSnapshot = MiningSnapshotFacts & { replayDigest: string };
export type IndustrialPlanningSnapshot = NativeSnapshot & {
  request: IndustrialSnapshotRequest;
  recipeFacts: IndustrialDemandRequest["recipeFacts"];
  replayDigest: string;
};

export interface IndustrialPlacementResult extends BridgePlanningOperation {
  canPlace: true;
  queuedCount: 0;
  checkedSnapshotId: string;
  checkedLayout: IndustrialPlacementRequest;
  proofScope: "industrial_placement_ore_ports_cost_only";
  preflight: WireObject;
}

export class BridgePlanningError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly reasonCodes: string[] = [],
  ) {
    super(`[${code}] ${message}`);
    this.name = "BridgePlanningError";
  }
}

type BridgePlanningTransport = Pick<BridgeClient, "callWithEnvelope">;
type WireObject = Record<string, unknown>;

/** 只注入现有 BridgeClient；该 adapter 不持有凭据，也不自行建立连接。 */
export class BridgePlanningClient {
  constructor(private readonly bridge: BridgePlanningTransport, private readonly timeoutMs = 15_000) {}

  async getSnapshot(request: SnapshotRequest): Promise<BridgePlanningSnapshot> {
    return await this.invoke<BridgePlanningSnapshot>("l2_planning.get_snapshot", request) as BridgePlanningSnapshot;
  }

  async evaluateDrillGrid(
    snapshot: BridgePlanningSnapshot,
    request: DrillGridRequest,
  ): Promise<BridgePlanningOperation> {
    return await this.invoke("l2_planning.evaluate_drill_grid", { ...snapshotContext(snapshot), ...request }, snapshot);
  }

  async analyzeRouteGrid(
    snapshot: BridgePlanningSnapshot,
    request: RouteGridRequest,
  ): Promise<BridgePlanningOperation> {
    return await this.invoke("l2_planning.analyze_route_grid", { ...snapshotContext(snapshot), ...request }, snapshot);
  }

  async checkPlacements(
    snapshot: BridgePlanningSnapshot,
    request: PlacementCheckRequest,
  ): Promise<BridgePlanningOperation> {
    return await this.invoke("l2_planning.check_placements", { ...snapshotContext(snapshot), ...request }, snapshot);
  }

  /** 先读取真实知识回包，再与同一会话内最后一次原生采样逐项比对。缓存过期或混源均不能拼入快照。 */
  async getIndustrialSnapshot(input: IndustrialSnapshotRequest): Promise<IndustrialPlanningSnapshot> {
    const request = industrialRequest.parse(input);
    const chains = [];
    for (const [blockId, name] of industrialRecipes(request)) {
      const reply = await this.bridge.callWithEnvelope<unknown>("get_production_chain",
        { name, planet: "serpulo", maxDepth: 0 }, this.timeoutMs);
      if (!reply.session || reply.session.tick === null) throw new BridgePlanningError("NO_WORLD", "知识响应缺少世界会话。");
      chains.push({ blockId, session: reply.session, response: asObject(reply.result, name) });
    }
    const result = await this.invoke("l2_planning.get_industrial_snapshot", request);
    const snapshot = readIndustrialFacts(result, request);
    const recipeFacts = chains.map(({ blockId, session, response }) => {
      if (session.worldSessionId !== snapshot.source.worldSessionId || session.sectorId !== snapshot.sectorId
        || !Number.isSafeInteger(session.tick) || session.tick! < 0 || session.tick! > snapshot.sampledTick) {
        throw new BridgePlanningError("WORLD_SESSION_CHANGED", "配方与采样会话、区块或时间不一致。");
      }
      const fact = snapshot.recipeEvidence.find((row) => row.blockId === blockId);
      requireFact(fact, "recipeEvidence");
      return { blockId, response, timeScale: fact.timeScale, evidenceRef: fact.evidenceRef };
    });
    verifyRecipes(snapshot, request, recipeFacts);
    const replay = { ...snapshot, request, recipeFacts };
    return { ...replay, replayDigest: replayDigest(replay) };
  }

  /** 只接收原布局与物料边。调用者不能改写快照上下文、忽略单位或通过该入口入队。 */
  async checkIndustrialPlacements(
    input: IndustrialPlanningSnapshot, candidate: IndustrialPlacementRequest,
  ): Promise<IndustrialPlacementResult> {
    const snapshot = replayIndustrialSnapshot(input);
    const checked = layout.parse(candidate);
    if (snapshot.products.includes("item:silicon") && (!snapshot.coalFuel || !snapshot.generatorPower)) {
      throw new BridgePlanningError("PREFLIGHT_REJECTED", "硅线缺少同快照的燃料或额定功率证据。",
        [!snapshot.coalFuel ? "COAL_FUEL_UNKNOWN" : "", !snapshot.generatorPower ? "GENERATOR_POWER_UNKNOWN" : ""].filter(Boolean));
    }
    const result = await this.invoke("l2_planning.check_industrial_placements", {
      ...snapshot.request, snapshotRef: snapshot.snapshotRef, sectorId: snapshot.sectorId, ...checked,
    }, snapshot);
    verifyIndustrialRef(result);
    const reasons = stringArrayField(result, "reasonCodes");
    if (result.status !== "CURRENT" || result.canPlace !== true || reasons.length) {
      throw new BridgePlanningError("PREFLIGHT_REJECTED", "工业原生预检未通过。", reasons);
    }
    const fresh = parseBridgeSnapshotRef(result.snapshotRef, "industrial preflight");
    if (result.checkedSnapshotId !== snapshot.snapshotRef.snapshotId || fresh.gameVersion !== snapshot.snapshotRef.gameVersion
      || !isDeepStrictEqual(result.checkedLayout, checked)
      || fresh.sampledTick < snapshot.sampledTick || result.proofScope !== "industrial_placement_ore_ports_cost_only"
      || !matchesPreflight(asObject(result.preflight, "preflight"), checked, snapshot)) {
      throw new BridgePlanningError("INVALID_PREFLIGHT", "预检没有证明本次全部新建项、材料和零入队。");
    }
    return result as IndustrialPlacementResult;
  }

  async getMiningSnapshot(input: MiningSnapshotRequest): Promise<MiningSnapshot> {
    const raw = await readMiningPages(this.bridge, this.timeoutMs, input);
    return validatedMiningSnapshot(raw);
  }

  async checkMiningPlacements(input: MiningSnapshot, candidate: MiningPlacementRequest): Promise<MiningPlacementResult> {
    const checked = MiningLayoutSchema.parse(candidate);
    const snapshot = replayMiningSnapshot(input);
    if (snapshot.products.includes("item:silicon") && (!snapshot.coalFuel || !snapshot.generatorPower)) {
      throw new BridgePlanningError("PREFLIGHT_REJECTED", "硅线燃料或功率缺证。",
        [!snapshot.coalFuel ? "COAL_FUEL_UNKNOWN" : "", !snapshot.generatorPower ? "GENERATOR_POWER_UNKNOWN" : ""].filter(Boolean));
    }
    const reply = await this.bridge.callWithEnvelope<unknown>("l2_planning.check_mining_placements",
      { freezeRef: snapshot.freezeRef, ...checked }, this.timeoutMs);
    const result = verifyMiningReceipt(snapshot, checked, reply);
    if (!matchesPreflight(result.preflight, checked, snapshot)) {
      throw new BridgePlanningError("INVALID_PREFLIGHT", "整组材料、单位或逐项合法性未通过核对。");
    }
    return result;
  }

  private async invoke<T = WireObject>(
    method: string,
    params: WireObject,
    expectedSnapshot?: BridgePlanningSnapshot,
  ): Promise<T> {
    let tickMismatch: BridgePlanningError | null = null;
    // 主线程完成采样后，Bridge 外层还要构造响应信封；游戏可能恰好推进一 tick。
    // 只对这种 provenance 竞态重读，最终仍要求 sampledTick 与同一响应信封严格相等。
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reply = await this.bridge.callWithEnvelope<unknown>(method, params, this.timeoutMs);
      const value = asObject(reply.result, `${method} result`);
      const status = stringField(value, "status");
      const reasonCodes = stringArrayField(value, "reasonCodes");
      if (status === "NO_WORLD" || reply.session?.tick === null || reply.session === null) {
        throw new BridgePlanningError("NO_WORLD", "当前没有可采样的世界会话。", reasonCodes);
      }

      const currentRef = parseBridgeSnapshotRef(value.snapshotRef, method);
      try {
        validateEnvelope(value, currentRef, reply.session, method);
      } catch (error) {
        if (error instanceof BridgePlanningError && error.code === "SAMPLED_TICK_MISMATCH") {
          tickMismatch = error;
          if (attempt < 2) continue;
        }
        throw error;
      }
      if (expectedSnapshot?.snapshotRef) {
        compareFreshness(expectedSnapshot, value, currentRef);
      }
      if (status === "STALE") {
        throw new BridgePlanningError("STALE", "快照引用的世界事实已变化，请重新取快照。", reasonCodes);
      }
      return value as T;
    }
    throw tickMismatch ?? new BridgePlanningError("SAMPLED_TICK_MISMATCH", `${method} 无法取得一致的采样信封。`);
  }
}

function industrialRecipes({ products }: IndustrialSnapshotRequest): Array<[IndustrialBlock, string]> {
  const rows: Array<[IndustrialBlock, string]> = [];
  if (products.includes("item:graphite")) rows.push(["graphite-press", "item:graphite"]);
  if (products.includes("item:silicon")) rows.push(["silicon-smelter", "item:silicon"], ["combustion-generator", "power:electricity"]);
  return rows;
}

function requireFact(condition: unknown, field: string): asserts condition {
  if (!condition) throw new BridgePlanningError("INVALID_INDUSTRIAL_SNAPSHOT", `工业快照缺项或证据不一致（${field}）。`);
}

function verifyIndustrialRef(value: WireObject): void {
  const ref = parseBridgeSnapshotRef(value.snapshotRef, "industrial");
  const source = asObject(value.source, "source");
  requireFact(value.schemaVersion === 1 && ref.status === "CURRENT" && ref.reasonCodes.length === 0 && ref.source.kind === "bridge"
    && ref.source.bridgeInstanceId === source.bridgeInstanceId && ref.source.worldSessionId === source.worldSessionId
    && ref.sampledTick === value.sampledTick && Number.isSafeInteger(value.sampledTick)
    && (value.sectorId === null || Number.isSafeInteger(value.sectorId)), "source");
  const id = createHash("sha256").update(["industrial-v1", source.bridgeInstanceId, source.worldSessionId,
    JSON.stringify(value.sectorId), ref.sampledTick, ref.gameVersion, ref.rulesFingerprint,
    ref.contentDataDigest, ref.mapFingerprint].join("|")).digest("hex");
  requireFact(id === ref.snapshotId && value.readOnly === true && value.modifiesWorld === false && value.queuedCount === 0
    && Array.isArray(value.reasonCodes) && value.reasonCodes.every((code) => typeof code === "string"), "snapshotId/readOnly");
}

function matchesPlacement(raw: unknown, placement: IndustrialPlacementRequest["placements"][number], index: number): boolean {
  const row = asObject(raw, "placement");
  return row.index === index && row.blockName === placement.blockId && row.rotation === placement.rotation
    && row.x === placement.position.x && row.y === placement.position.y && row.placementValid === true
    && row.placeValidVanilla === true && row.banned === false && row.techUnlocked === true && row.intraBlueprintOverlap === false
    && Array.isArray(row.failureCodes) && row.failureCodes.length === 0;
}

function matchesPreflight(p: WireObject, checked: IndustrialPlacementRequest, snapshot: NativeSnapshot | MiningSnapshotFacts) {
  const additions = checked.placements.filter((placement) => !placement.reusedExisting);
  return p.dryRun === true && p.modifiesWorld === false && p.ok === true && p.ignoreUnits === false
    && p.team === snapshot.core.team && p.allValid === true && p.allPlacementsValid === true && p.materialsSufficient === true
    && p.costCheckSkipped === null && p.hasOverlap === false && additions.length > 0
    && Array.isArray(p.failureCodes) && p.failureCodes.length === 0 && matchesCost(p, additions, snapshot)
    && p.itemCount === additions.length && p.validPlacementCount === additions.length && p.invalidPlacementCount === 0
    && Array.isArray(p.items) && p.items.length === additions.length
    && p.items.every((value, index) => matchesPlacement(value, additions[index], index));
}

/** 对齐原生逐件 float 乘法与取整，核对整组材料以及实际扣料库存池。 */
function matchesCost(preflight: WireObject, additions: IndustrialPlacementRequest["placements"],
  snapshot: NativeSnapshot | MiningSnapshotFacts): boolean {
  const totals = new Map<string, number>();
  for (const placement of additions) {
    const block = snapshot.blockFacts.find((b) => b.blockId === placement.blockId);
    if (!block?.allowed) return false;
    for (const [resourceId, amount] of Object.entries(block.baseCost)) {
      const scaled = Math.round(Math.fround(Math.fround(amount) * Math.fround(snapshot.buildCostMultiplier)));
      if (scaled === 0) continue;
      const name = resourceId.slice(5);
      const count = (totals.get(name) ?? 0) + scaled;
      if (!Number.isSafeInteger(count) || count >= 2147483647 || count > snapshot.core.inventory[resourceId]) return false;
      totals.set(name, count);
    }
  }
  const cost = asObject(preflight.cost, "preflight.cost");
  const expected = Object.fromEntries(totals);
  return cost.buildCostMultiplier === snapshot.buildCostMultiplier && cost.infiniteResources === false
    && cost.materialsSufficient === true && cost.costCheckSkipped === null
    && isDeepStrictEqual(preflight.totalCost, expected) && isDeepStrictEqual(cost.totalCost, expected)
    && Array.isArray(cost.missingItems) && cost.missingItems.length === 0
    && Array.isArray(cost.items) && cost.items.length === totals.size && new Set(cost.items.map((row) => row?.item)).size === totals.size
    && cost.items.every((row) => row && totals.has(row.item) && row.required === expected[row.item]
      && row.available === snapshot.core.inventory["item:" + row.item] && row.deficit === 0 && row.sufficient === true);
}

function readIndustrialFacts(raw: WireObject, request: IndustrialSnapshotRequest): NativeSnapshot {
  verifyIndustrialRef(raw);
  const parsed = industrialFacts.safeParse(raw);
  if (!parsed.success) throw new BridgePlanningError("INVALID_INDUSTRIAL_SNAPSHOT",
    `工业快照格式无效（${parsed.error.issues[0].path.join(".")}）。`, stringArrayField(raw, "reasonCodes"));
  validateIndustrialFacts(parsed.data, request);
  return parsed.data;
}

function validateIndustrialFacts(s: NativeSnapshot | MiningSnapshotFacts, request: IndustrialSnapshotRequest) {
  const { snapshotRef: ref, core, rules, scan, bounds: b } = s;
  requireFact(s.rulesFingerprint === ref.rulesFingerprint && s.mapFingerprint === ref.mapFingerprint
    && s.contentDataDigest === ref.contentDataDigest && s.buildCostMultiplier === rules.buildCostMultiplier
    && isDeepStrictEqual(s.products, request.products), "fingerprints/products");
  requireFact(isDeepStrictEqual(b.requested, request.bounds) && b.x === request.bounds.x && b.y === request.bounds.y
    && b.width === request.bounds.width && b.height === request.bounds.height
    && b.x + b.width <= s.worldWidth && b.y + b.height <= s.worldHeight
    && s.tiles.length === b.width * b.height && s.regionScannedCount === s.tiles.length
    && isDeepStrictEqual(scan.bounds, b) && scan.maxTiles === (s.schemaVersion === 2 ? MINING_LIMITS.tiles : request.maxScanTiles ?? 2048)
    && scan.scannedCount === scan.oreTiles.length
    && scan.scannedCount <= scan.maxTiles && (request.seed
      ? scan.status === "COMPLETE" && scan.seed?.x === request.seed.x && scan.seed.y === request.seed.y
        && "item:" + scan.oreName === request.seed.resourceId && scan.scannedCount > 0 && scan.oreHardness !== null
      : scan.status === "NOT_REQUESTED" && scan.seed === null && scan.scannedCount === 0
        && scan.oreName === null && scan.oreHardness === null), "scope/scan");
  const inside = (x: number, y: number) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
  const complete = (left: number, bottom: number, right: number, top: number) =>
    (left > b.x || b.x === 0) && (bottom > b.y || b.y === 0)
    && (right + 1 < b.x + b.width || b.x + b.width === s.worldWidth)
    && (top + 1 < b.y + b.height || b.y + b.height === s.worldHeight);
  const key = ({ x, y }: PlanningCoordinate) => x + "," + y;
  const tiles = new Map(s.tiles.map((t) => [key(t), t]));
  requireFact(tiles.size === s.tiles.length && s.tiles.every((t) => inside(t.x, t.y)
    && (t.oreName === null) === (t.oreHardness === null)), "tiles");
  const unique = (points: PlanningCoordinate[]) => new Set(points.map(key)).size === points.length;
  requireFact(unique(scan.oreTiles) && (!scan.seed || scan.oreTiles.some((p) => key(p) === key(scan.seed!)))
    && scan.oreTiles.every((p) => tiles.get(key(p))?.oreName === scan.oreName
      && tiles.get(key(p))?.oreHardness === scan.oreHardness), "scan.oreTiles");
  if (scan.seed) {
    const cluster = new Set([key(scan.seed)]);
    const pending = [scan.seed];
    for (const { x, y } of pending) {
      if (s.schemaVersion === 2) requireFact(complete(x, y, x, y), "scan.boundary");
      for (const neighbor of [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]) {
        const k = key(neighbor);
        if (cluster.has(k) || tiles.get(k)?.oreName !== scan.oreName) continue;
        cluster.add(k);
        pending.push(neighbor);
      }
    }
    requireFact(cluster.size === scan.scannedCount && scan.oreTiles.every((p) => cluster.has(key(p))), "scan.cluster");
  }
  const catalog = new Map(s.blockFacts.map((block) => [block.blockId, block]));
  requireFact(catalog.size === blockNames.length && catalog.get("power-node")?.laserRange && catalog.get("power-node")?.maxNodes
    && catalog.get("conveyor")?.speed && catalog.get("junction")?.speed && catalog.get("junction")?.capacity
    && s.blockFacts.every((block) => Object.keys(block.baseCost).length > 0
      && Object.keys(block.baseCost).every((id) => Object.hasOwn(core.inventory, id))), "blockFacts");
  const reserved = new Set<string>();
  for (const plan of s.reservations) {
    const offset = -Math.floor((plan.size - 1) / 2);
    const left = Math.max(b.x, plan.x + offset), bottom = Math.max(b.y, plan.y + offset);
    const right = Math.min(b.x + b.width, plan.x + offset + plan.size);
    const top = Math.min(b.y + b.height, plan.y + offset + plan.size);
    requireFact(left < right && bottom < top, "reservations");
    for (let x = left; x < right; x++) for (let y = bottom; y < top; y++) reserved.add(key({ x, y }));
  }
  const available = (p: PlanningCoordinate) => {
    const tile = tiles.get(key(p));
    return tile && !reserved.has(key(p)) && !tile.staticObstacle && !tile.deepFloor
      && tile.building === null && tile.terrainBlock === "air";
  };
  const footprintAt = (p: PlanningCoordinate, f: z.infer<typeof footprint>, size: number) => {
    const offset = -Math.floor((size - 1) / 2);
    return f.size === size && f.offset === offset && f.minX === p.x + offset && f.minY === p.y + offset
      && f.maxX === f.minX + size - 1 && f.maxY === f.minY + size - 1 && inside(f.minX, f.minY) && inside(f.maxX, f.maxY);
  };
  const centers = new Map(s.buildings.map((row) => [key(row), row]));
  if (s.schemaVersion === 2) {
    const pool = new Set(core.poolMembers);
    requireFact(s.buildings.filter((b) => b.inCorePool).length === pool.size, "core.poolMembers");
    for (const row of s.buildings) {
      requireFact(row.inCorePool === pool.has(row.id) && (!row.inCorePool || row.team === core.team), "core.pool");
      requireFact(row.filterMode === (!row.acceptsItems ? "reject" : row.acceptedItems.length ? "whitelist" : "unrestricted")
        && new Set(row.acceptedItems).size === row.acceptedItems.length
        && row.acceptedItems.every((name) => Object.hasOwn(core.inventory, "item:" + name))
        && (row.itemBridge || !row.bridgeLink), "building.filter");
      if (row.team === rules.team && (plant.safeParse(row.block).success || row.block.endsWith("-drill"))) {
        requireFact(row.storedItems && Object.keys(row.storedItems).every((id) => Object.hasOwn(core.inventory, id)),
          "building.storedItems");
      }
      const f = row.footprint;
      requireFact(footprintAt(row, f, row.size) && row.neighborhoodComplete === complete(f.minX, f.minY, f.maxX, f.maxY)
        && (row.id !== core.id || row.neighborhoodComplete), "neighborhood");
      for (let x = f.minX; x <= f.maxX; x++) for (let y = f.minY; y <= f.maxY; y++) {
        const owner = tiles.get(key({ x, y }))?.building;
        requireFact(owner && row.acceptsItems === owner.acceptsItems && row.filterMode === owner.filterMode
          && isDeepStrictEqual(row.acceptedItems, owner.acceptedItems) && isDeepStrictEqual(row.bridgeLink, owner.bridgeLink),
        "building.filterOwner");
      }
      const ids = new Set<number>();
      for (let x = f.minX - 1; x <= f.maxX + 1; x++) for (let y = f.minY - 1; y <= f.maxY + 1; y++) {
        if (inbound({ x, y }, f) < 0) continue;
        const owner = tiles.get(key({ x, y }))?.building;
        if (owner) {
          const neighbor = centers.get(key(owner));
          requireFact(neighbor, "neighbor.owner");
          ids.add(neighbor.id);
        }
      }
      requireFact(isDeepStrictEqual(row.neighborIds, [...ids].sort((a, b) => a - b)), "neighborIds");
      if (row.team === rules.team && row.block === "junction") {
        requireFact(row.cargoByDirection?.every((lane, d) => lane.length === row.bufferedByDirection?.[d]), "junction.cargo");
      }
    }
  }
  const usablePort = (port: z.infer<typeof ports>[number]) => {
    const building = centers.get(key(port));
    return available(port) || (!reserved.has(key(port)) && building?.team === rules.team && building.enabled
      && (building.block === "junction" || building.block === "conveyor" && building.rotation === port.rotation));
  };
  const claimed = new Set<string>();
  for (const building of s.buildings) {
    const f = building.footprint;
    requireFact(footprintAt(building, f, building.size), "building.footprint");
    if (building.team === rules.team && plant.safeParse(building.block).success) {
      requireFact(building.receivePorts && building.receivePorts.every(usablePort), "building.receivePorts");
      checkPorts(building.receivePorts, f, building.block === "silicon-smelter" ? ["item:coal", "item:sand"] : ["item:coal"], inside);
    }
    if (building.team === rules.team && building.block === "conveyor") {
      requireFact(building.cargo && building.minItemPosition !== undefined, "conveyor.cargo");
    }
    if (building.team === rules.team && building.block === "junction") requireFact(building.bufferedByDirection, "junction.buffer");
    for (let x = f.minX; x <= f.maxX; x++) for (let y = f.minY; y <= f.maxY; y++) {
      const tileKey = key({ x, y });
      const owner = tiles.get(tileKey)?.building;
      if (building.id === core.id) requireFact(!reserved.has(tileKey), "core.reserved");
      requireFact(owner && !claimed.has(tileKey) && key(owner) === key(building) && owner.block === building.block
        && owner.team === building.team && owner.size === building.size && owner.rotation === building.rotation, "building.owner");
      claimed.add(tileKey);
    }
  }
  requireFact(centers.size === s.buildings.length && new Set(s.buildings.map((b) => b.id)).size === s.buildings.length
    && claimed.size === s.tiles.filter((t) => t.building !== null).length,
    "buildings");
  const home = centers.get(key(core));
  requireFact(home?.core && home.enabled && home.block === core.blockId && home.id === core.id && home.team === rules.team
    && home.team === core.team && key(core) === key(request.core) && isDeepStrictEqual(home.footprint, core.footprint)
    && s.buildings.filter((row) => row.core && row.team === rules.team).length === 1
    && core.inventoryItemCount === Object.keys(core.inventory).length
    && core.poolMembers[0] === core.id && new Set(core.poolMembers).size === core.poolMembers.length
    && s.products.every((product) => core.inventory[product] < core.storageCapacity
      && core.receivePorts.some((port) => port.resourceIds.includes(product))), "core");
  checkPorts(core.receivePorts, core.footprint, s.products, inside);
  requireFact(core.receivePorts.every(usablePort), "core.port");
  requireFact(s.drillSiteCount === s.drillSites.length, "drillSiteCount");
  const sites = new Set<string>();
  for (const site of s.drillSites) {
    const block = catalog.get(site.drillBlockId);
    const f = site.footprint;
    const id = site.drillBlockId + ":" + key(site);
    if (s.schemaVersion === 2) requireFact(complete(f.minX, f.minY, f.maxX, f.maxY), "drillSites.neighborhood");
    const ticks = Math.fround(Math.fround(Math.fround(site.baseTicks)
      + Math.fround(Math.fround(site.hardnessTicksPerHardness) * site.hardness)) / Math.fround(site.nativeMultiplier));
    requireFact(!sites.has(id) && block?.allowed && footprintAt(site, f, block.size) && unique(site.effectiveOreTiles)
      && ticks === Math.fround(site.nativeDrillTicks) && site.effectiveOreCount === site.effectiveOreTiles.length
      && site.effectiveOreTiles.every((p) => {
        const t = tiles.get(key(p));
        return t && p.x >= f.minX && p.x <= f.maxX && p.y >= f.minY && p.y <= f.maxY
          && t.building === null && !t.staticObstacle && "item:" + t.oreName === site.resourceId && t.oreHardness === site.hardness;
      }) && unique(site.outletTiles) && site.outletTiles.every((p) => available(p) && inbound(p, f) !== -1), "drillSites");
    let sameOre = 0;
    for (let x = f.minX; x <= f.maxX; x++) for (let y = f.minY; y <= f.maxY; y++) {
      requireFact(available({ x, y }), "drillSites.footprint");
      if ("item:" + tiles.get(key({ x, y }))?.oreName === site.resourceId) sameOre++;
    }
    requireFact(sameOre === site.effectiveOreCount, "drillSites.effectiveOreCount");
    sites.add(id);
  }
}

function checkPorts(rows: z.infer<typeof ports>, f: z.infer<typeof footprint>, materials: string[],
  inside: (x: number, y: number) => boolean): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = row.x + "," + row.y;
    requireFact(!seen.has(key) && inside(row.x, row.y) && inbound(row, f) === row.rotation
      && new Set(row.resourceIds).size === row.resourceIds.length && row.resourceIds.every((id) => materials.includes(id)),
    "receivePorts");
    seen.add(key);
  }
}

function verifyRecipes(snapshot: NativeSnapshot | MiningSnapshotFacts, request: IndustrialSnapshotRequest,
  facts: IndustrialDemandRequest["recipeFacts"]): void {
  const expected = industrialRecipes(request);
  const { recipeEvidence, coalFuel, fuelEvidence, generatorPower, powerProduction } = snapshot;
  const id = snapshot.snapshotRef.snapshotId;
  requireFact(recipeEvidence.length === expected.length && facts.length === expected.length, "recipeEvidence");
  for (const [index, [blockId]] of expected.entries()) {
    const native = recipeEvidence[index], fact = facts[index];
    const block = snapshot.blockFacts.find((row) => row.blockId === blockId);
    requireFact(native?.blockId === blockId && fact?.blockId === blockId && fact.timeScale === native.timeScale
      && block?.timeScale === native.timeScale && native.evidenceRef === id + "#recipe/" + blockId
      && fact.evidenceRef === native.evidenceRef && block.receivePorts, "recipeFacts");
    const { recipe, cycleTicks } = projectIndustrialRecipe(fact.response, blockId);
    requireFact(isDeepStrictEqual(Object.fromEntries(recipe.buildCost.map((q) => [q.resourceId, q.value])), block.baseCost),
      "recipe.buildCost");
    const producers = fact.response.producers;
    requireFact(Array.isArray(producers) && isDeepStrictEqual(producers.find((p) => p?.id === recipe.id), native.producer),
      "get_production_chain");
    const inputs = blockId === "silicon-smelter" ? ["item:coal", "item:sand"] : ["item:coal"];
    const offset = -Math.floor((block.size - 1) / 2);
    checkPorts(block.receivePorts, { minX: offset, minY: offset, maxX: offset + block.size - 1,
      maxY: offset + block.size - 1, size: block.size, offset }, inputs, () => true);
    requireFact(inputs.every((item) => block.receivePorts!.some((p) => p.resourceIds.some((id) => id === item))),
      "plant.receivePorts");
    if (blockId === "combustion-generator" && fuelEvidence) {
      const checks = fuelEvidence.checks;
      requireFact(checks.length === recipe.inputs.length && fuelEvidence.itemDurationTicks === cycleTicks
        && checks.filter((c) => c.filterItem).length === 1
        && checks.every((c) => c.filterItem === (c.consumer === "ConsumeItemFlammable")
          && c.filterItem === c.matchesCoal && c.consumed === (c.filterItem ? 1 : 0))
        && checks.reduce((sum, c) => sum + c.consumed, 0) === fuelEvidence.consumed, "fuelEvidence");
    }
  }
  const silicon = request.products.includes("item:silicon");
  requireFact(coalFuel === null ? fuelEvidence === null : silicon && coalFuel.value === fuelEvidence?.consumed
    && coalFuel.evidenceRef === id + "#fuelEvidence", "coalFuel");
  requireFact(generatorPower === null ? powerProduction === null : silicon && generatorPower.snapshotId === id
    && generatorPower.value === powerProduction && generatorPower.evidenceRef === id + "#powerProduction", "generatorPower");
}

/** 本地重放校验覆盖整份原始回包，独立于 Bridge 的跨 tick 新鲜度判断。 */
function replayDigest(value: unknown): string {
  const json = JSON.stringify(value, (_, node) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    return Object.fromEntries(Object.keys(node).sort().map((key) => [key, node[key]]));
  });
  return createHash("sha256").update(json).digest("hex");
}

export function replayIndustrialSnapshot(value: unknown): IndustrialPlanningSnapshot {
  const { replayDigest: digest, ...data } = asObject(value, "industrial replay");
  requireFact(typeof digest === "string" && digest === replayDigest(data), "replayDigest");
  const request = industrialRequest.parse(data.request);
  const snapshot = readIndustrialFacts(data, request);
  const recipeFacts = recipeFactsSchema.parse(data.recipeFacts);
  verifyRecipes(snapshot, request, recipeFacts);
  return { ...snapshot, request, recipeFacts, replayDigest: digest };
}

// 只复用本进程完整验证且递归冻结的对象。反序列化的副本须重验摘要和所有空间关系。
const verifiedMining = new WeakSet<object>();

function validatedMiningSnapshot(data: unknown): MiningSnapshot {
  const snapshot = miningFacts.parse(data);
  verifyMiningIdentity(snapshot);
  validateIndustrialFacts(snapshot, snapshot.request);
  verifyRecipes(snapshot, snapshot.request, snapshot.recipeFacts);
  const result = { ...snapshot, replayDigest: replayDigest(snapshot) };
  const pending: object[] = [result];
  while (pending.length) {
    const node = pending.pop()!;
    if (Object.isFrozen(node)) continue;
    Object.freeze(node);
    for (const child of Object.values(node)) if (child && typeof child === "object") pending.push(child);
  }
  verifiedMining.add(result);
  return result;
}

export function replayMiningSnapshot(value: unknown): MiningSnapshot {
  if (value && typeof value === "object" && verifiedMining.has(value)) return value as MiningSnapshot;
  const { replayDigest: digest, ...data } = asObject(value, "mining replay");
  requireFact(typeof digest === "string" && digest === replayDigest(data), "mining.replayDigest");
  return validatedMiningSnapshot(structuredClone(data));
}

function snapshotContext(snapshot: BridgePlanningSnapshot): WireObject {
  if (!snapshot.snapshotRef) {
    throw new BridgePlanningError("NO_WORLD", "快照没有可用于求值的 SnapshotRef。", snapshot.reasonCodes);
  }
  if (!snapshot.bounds?.requested || !snapshot.scan) {
    throw new BridgePlanningError("INVALID_SNAPSHOT", "BRG 快照缺少 bounds 或 scan 上下文。");
  }
  return {
    snapshotRef: snapshot.snapshotRef,
    sectorId: snapshot.sectorId,
    bounds: snapshot.bounds.requested,
    seed: snapshot.scan.seed,
    maxScanTiles: snapshot.scan.maxTiles,
  };
}

function parseBridgeSnapshotRef(value: unknown, method: string): SnapshotRef {
  const parsed = SnapshotRefSchema.safeParse(value);
  if (!parsed.success) {
    throw new BridgePlanningError("INVALID_SNAPSHOT_REF", `${method} 返回了无效 SnapshotRef。`);
  }
  if (parsed.data.source.kind !== "bridge") {
    throw new BridgePlanningError("INVALID_SNAPSHOT_REF", `${method} 必须返回 Bridge 来源的 SnapshotRef。`);
  }
  return parsed.data;
}

function validateEnvelope(
  result: WireObject,
  snapshotRef: SnapshotRef,
  session: BridgeSessionEnvelope,
  method: string,
): void {
  if (snapshotRef.source.kind !== "bridge" || snapshotRef.source.worldSessionId !== session.worldSessionId) {
    throw new BridgePlanningError("WORLD_SESSION_CHANGED", `${method} 的 SnapshotRef 与 Bridge envelope 会话不一致。`, ["SNAPSHOT_SESSION_MISMATCH"]);
  }
  if (snapshotRef.sampledTick !== session.tick || numberOrNull(result.sampledTick) !== session.tick) {
    throw new BridgePlanningError(
      "SAMPLED_TICK_MISMATCH",
      `${method} 的 sampledTick 与 Bridge envelope 不一致（ref=${snapshotRef.sampledTick}, result=${String(result.sampledTick)}, envelope=${String(session.tick)}）。`,
    );
  }
  if (numberOrNull(result.sectorId) !== session.sectorId) {
    throw new BridgePlanningError("SECTOR_MISMATCH", `${method} 的 sectorId 与 Bridge envelope 不一致。`, ["MAP_FACT_CHANGED"]);
  }
  const source = asObject(result.source, `${method} source`);
  if (stringField(source, "worldSessionId") !== session.worldSessionId) {
    throw new BridgePlanningError("WORLD_SESSION_CHANGED", `${method} 的 source 与 Bridge envelope 会话不一致。`, ["SNAPSHOT_SESSION_MISMATCH"]);
  }
}

function compareFreshness(
  previous: BridgePlanningSnapshot,
  result: WireObject,
  currentRef: SnapshotRef,
): void {
  const previousRef = previous.snapshotRef;
  if (!previousRef || previousRef.source.kind !== "bridge" || currentRef.source.kind !== "bridge") {
    throw new BridgePlanningError("INVALID_SNAPSHOT_REF", "无法比较 BRG 快照来源。");
  }
  if (previousRef.source.worldSessionId !== currentRef.source.worldSessionId
    || previousRef.source.bridgeInstanceId !== currentRef.source.bridgeInstanceId) {
    throw new BridgePlanningError("WORLD_SESSION_CHANGED", "世界会话或 Bridge 实例已切换。", ["SNAPSHOT_SESSION_MISMATCH"]);
  }
  if (previous.sectorId !== numberOrNull(result.sectorId)
    || previousRef.rulesFingerprint !== currentRef.rulesFingerprint
    || previousRef.contentDataDigest !== currentRef.contentDataDigest
    || previousRef.mapFingerprint !== currentRef.mapFingerprint) {
    throw new BridgePlanningError("STALE", "sector、rules、content 或 map 指纹已变化。", ["MAP_FACT_CHANGED"]);
  }
  // tick 只作为本次采样 provenance；世界正常推进不会单独使快照过期。
}

function asObject(value: unknown, label: string): WireObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new BridgePlanningError("INVALID_WIRE_DTO", `${label} 必须是 JSON 对象。`);
  }
  return value as WireObject;
}

function stringField(value: WireObject, key: string): string {
  const field = value[key];
  return typeof field === "string" ? field : "";
}

function stringArrayField(value: WireObject, key: string): string[] {
  const field = value[key];
  return Array.isArray(field) ? field.filter((item): item is string => typeof item === "string") : [];
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

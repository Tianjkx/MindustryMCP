import { SnapshotRefSchema } from "./contracts.js";
import type { SnapshotRef } from "./contracts.js";
import type { BridgeClient, BridgeRpcReply, BridgeSessionEnvelope } from "../bridgeClient.js";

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

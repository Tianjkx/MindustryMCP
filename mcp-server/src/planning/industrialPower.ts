import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { RateMeasurementSchema, SnapshotRefSchema } from "./contracts.js";
import { INDUSTRIAL_ACCEPTANCE, IndustrialDrillSupplySchema } from "./industrialContracts.js";
import { assessIndustrialSupply, type IndustrialDemand } from "./industrialDemand.js";

const ticks = INDUSTRIAL_ACCEPTANCE.ticksPerSecond;
const generator = "combustion-generator";
const smelter = "silicon-smelter";
const generatorIds = ["generator-1", "generator-2"] as const;
const text = z.string().min(1).refine((s) => s.trim() === s);
const amount = z.number().finite().nonnegative();
const count = amount.int().safe();
const ratio = amount.max(1);
const tile = z.object({ x: count.max(32767), y: count.max(32767) });
const link = z.object({ from: text, to: text }).strict();

// 只投影 PowerNetworkInspector 中用到的字段。旧回包缺少帧、峰值或拓扑证据时不能放行。
const profile = z.object({
  block: text, size: count.positive().max(32767), connectedPower: z.boolean(), insulated: z.boolean(),
  consumesPower: z.boolean(), outputsPower: z.boolean(), conductivePower: z.boolean(),
  node: z.object({
    laserRange: amount.positive().refine((r) => Number.isFinite(Math.fround(r))),
    maxNodes: count, linksUsed: count, sameBlockConnection: z.boolean(), autolink: z.boolean(),
  }).nullable(),
  coalEfficiency: amount.nullish(), powerUsagePerTick: amount.nullish(),
});
const member = profile.merge(tile).extend({
  buildingId: count, enabled: z.boolean(), buildingDelta: amount.nullable(), timeScale: amount.nullable(),
  powerStatus: ratio.nullable(), peakPowerNeededPerSec: amount.nullable(), consumerIndex: count.nullable(),
  productionEfficiency: amount.nullish(), powerProducedPerSec: amount.nullish(),
  generateTime: z.number().finite().nullish(), coalStored: count.optional(), otherFuelStored: count.optional(),
});
const network = z.object({
  graphId: count, allCount: count.positive(), coordinateCount: count, coordinatesTruncated: z.boolean(),
  producerCount: count, consumerCount: count, batteryCount: count,
  coordinates: z.array(member), topologyVerified: z.boolean(), powerUnit: z.literal("power/s"),
  peakPowerNeededPerSec: amount.nullable(), satisfaction: ratio.nullable(),
  powerFrame: z.object({
    unit: z.literal("power/frame"), deltaTicks: amount.positive().nullable(),
    produced: amount.nullable(), needed: amount.nullable(),
  }),
  powerProducedPerSec: amount.nullable(), powerNeededPerSec: amount.nullable(),
  powerNetPerSec: z.number().finite().nullable(),
});

/**
 * planned 给出最终选址和指定接线，或用 auto 在这些新址间选边。已有端点用 existing:<buildingId>。
 * observed 必须将每个选址绑定到实际 buildingId，不允许再用计划连线补图。
 * 绝缘格、供煤路线和有效矿格由同快照的地图与物流核验提供，含其他煤用途以查重。
 * 每个煤用途列全已验通的普通带格，机组供煤带最后一格为向该机交付的终端带。
 */
export const IndustrialPowerEvidenceSchema = z.object({
  mode: z.enum(["planned", "observed"]), team: text, snapshotRef: SnapshotRefSchema,
  session: z.object({ worldSessionId: text, tick: count }).optional(),
  grid: z.object({
    sampledTick: count, team: text, scanComplete: z.boolean(), graphCount: count,
    powerBlocks: z.array(profile), powerNetworks: z.array(network),
    unconnectedPowerBuildings: z.array(z.unknown()), suspectedSplits: z.array(z.unknown()),
  }),
  placements: z.array(tile.extend({
    id: text, block: z.enum([generator, smelter, "power-node", "power-node-large"]), buildingId: count.optional(),
  }).strict()),
  links: z.union([z.array(link), z.literal("auto")]),
  insulation: z.object({ complete: z.boolean(), tiles: z.array(tile) }).nullish(),
  drills: z.array(IndustrialDrillSupplySchema),
  coalRoutes: z.array(z.object({
    demandId: text, drillIds: z.array(text).min(1), beltTiles: z.array(tile).min(1),
    deliveredRate: RateMeasurementSchema, evidenceRef: text,
  }).strict()),
}).strict();

export type IndustrialPowerEvidence = z.infer<typeof IndustrialPowerEvidenceSchema>;
type Network = z.infer<typeof network>;
type Member = z.infer<typeof member>;
type Tile = z.infer<typeof tile>;
type Link = z.infer<typeof link>;
type Endpoint = Tile & z.infer<typeof profile> & { id: string; graph?: Network; native?: Member };
type Issue = { code: string; subject: string; status: "unknown" | "unmet" };
type Generator = {
  id: string; requiredCoalPerSec: number; availableCoalPerSec: number;
  ratedPowerPerSec: number; efficiency: number; stablePowerPerSec: number;
};

export interface IndustrialPowerResult {
  mode: IndustrialPowerEvidence["mode"] | null;
  status: "met" | "unmet" | "unknown" | "not_applicable";
  issues: Issue[];
  links: Link[];
  generators: Generator[];
  components: Array<{
    memberIds: string[]; graphIds: number[]; powerUnit: "power/s";
    ratedPower: number; stablePower: number; existingPeak: number | null; newPeak: number; margin: number | null;
    observed: null | {
      frame: Network["powerFrame"]; produced: number; needed: number; satisfaction: number;
      smelters: Array<{ id: string; powerStatus: number }>;
    };
  }>;
}

function issue(result: IndustrialPowerResult, code: string, subject: string, status: Issue["status"] = "unmet") {
  result.issues.push({ code, subject, status });
  if (result.status !== "unmet") result.status = status;
  return result;
}

const key = ({ x, y }: Tile) => x + "," + y;
type Footprint = Tile & { size: number };
const center = (p: Footprint, axis: keyof Tile) => p[axis] + (p.size % 2 === 0 ? 0.5 : 0);
const offset = (a: Footprint, b: Footprint, axis: keyof Tile) => Math.abs(center(a, axis) - center(b, axis));

function contact(a: Footprint, b: Footprint) {
  const dx = offset(a, b, "x"), dy = offset(a, b, "y"), distance = (a.size + b.size) / 2;
  if (dx < distance && dy < distance) return "overlap";
  if ((dx === distance && dy < distance) || (dy === distance && dx < distance)) return "side";
  return "separate";
}

// PowerNode.linkValid 用激光圆与目标建筑完整碰撞盒的严格相交，两个节点可使用较远一端的射程。
function reaches(a: Endpoint, b: Endpoint) {
  if (!a.node) return false;
  const dx = Math.max(0, offset(a, b, "x") - b.size / 2);
  const dy = Math.max(0, offset(a, b, "y") - b.size / 2);
  const range = Math.fround(a.node.laserRange);
  return Math.fround(dx * dx + dy * dy) < Math.fround(range * range);
}

/** 与 World.raycast 一致，按发起连接的方向走锚点格，命中端点也计遮挡。 */
function blocked(a: Tile, b: Tile, insulated: Set<string>) {
  let { x, y } = a;
  const dx = Math.abs(b.x - x), dy = Math.abs(b.y - y);
  const sx = Math.sign(b.x - x), sy = Math.sign(b.y - y);
  let error = dx - dy;
  for (;;) {
    if (insulated.has(key({ x, y }))) return true;
    if (x === b.x && y === b.y) return false;
    const twice = 2 * error;
    if (twice > -dy) { error -= dy; x += sx; }
    if (twice < dx) { error += dx; y += sy; }
  }
}

/** 对已有原生电网整体合并。只在预排时追加新边，不通过几何推断已建连接。 */
class Components {
  private parents = new Map<string, string>();

  root(id: string): string {
    let root = id;
    while (this.parents.has(root)) root = this.parents.get(root)!;
    if (id !== root) this.parents.set(id, root);
    return root;
  }

  join(a: string, b: string) {
    const first = this.root(a), second = this.root(b);
    if (first !== second) this.parents.set(second, first);
  }
}

function endpoints(input: IndustrialPowerEvidence, result: IndustrialPowerResult, groups: Components) {
  const { grid, placements, mode } = input;
  const native = new Map<number, Endpoint>();
  const profiles = new Map(grid.powerBlocks.map((p) => [p.block, p]));
  const ids = new Set<string>();
  const locations = new Set<string>();
  const graphIds = new Set<number>();
  if (profiles.size !== grid.powerBlocks.length || !grid.scanComplete || grid.graphCount !== grid.powerNetworks.length
    || grid.unconnectedPowerBuildings.length || grid.suspectedSplits.length) {
    issue(result, "INCOMPLETE_GRID", grid.team, "unknown");
  }
  for (const graph of grid.powerNetworks) {
    if (graphIds.has(graph.graphId) || graph.coordinatesTruncated || graph.allCount !== graph.coordinateCount
      || graph.coordinates.length !== graph.allCount) {
      issue(result, "INCOMPLETE_MEMBERS", String(graph.graphId), "unknown");
    }
    graphIds.add(graph.graphId);
    for (const m of graph.coordinates) {
      if (native.has(m.buildingId) || locations.has(key(m))) {
        issue(result, "DUPLICATE_MEMBER", key(m), "unknown");
      }
      locations.add(key(m));
      native.set(m.buildingId, { ...m, id: "existing:" + m.buildingId, graph, native: m });
    }
  }
  const selected: Endpoint[] = [];
  for (const place of placements) {
    if (ids.has(place.id) || place.id.startsWith("existing:")) issue(result, "DUPLICATE_ID", place.id);
    ids.add(place.id);
    if (mode === "observed") {
      const found = place.buildingId == null ? undefined : native.get(place.buildingId);
      if (!found || found.block !== place.block || key(found) !== key(place)) {
        issue(result, "UNBOUND_MEMBER", place.id, "unknown");
      } else {
        selected.push({ ...found, id: place.id });
        native.delete(place.buildingId!);
      }
    } else {
      const p = profiles.get(place.block);
      if (!p || place.buildingId != null || !p.connectedPower || (p.node?.linksUsed ?? 0) !== 0
        || place.block.startsWith("power-node") !== !!p.node) {
        issue(result, "BLOCK_PROFILE_UNKNOWN", place.id, "unknown");
      } else {
        selected.push({ ...p, ...place });
      }
    }
  }
  selected.sort((a, b) => a.x - b.x || a.y - b.y);
  const all = [...selected, ...native.values()];
  const roots = new Map<number, string>();
  for (const p of all) {
    if (!p.graph) continue;
    const root = roots.get(p.graph.graphId);
    if (root !== undefined) groups.join(root, p.id);
    else roots.set(p.graph.graphId, p.id);
  }
  return { selected, all };
}

function connect(input: IndustrialPowerEvidence, result: IndustrialPowerResult, groups: Components,
  selected: Endpoint[], all: Endpoint[]) {
  if (input.mode === "observed") {
    if (input.links === "auto" || input.links.length) issue(result, "VIRTUAL_OBSERVED_LINK", "links");
    return;
  }
  // 原生四邻接触不占激光槽。两个纯用电端不能互相转供。
  for (let i = 0; i < selected.length; i++) {
    const a = selected[i];
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j];
      const side = contact(a, b);
      if (side === "overlap") issue(result, "OVERLAP", a.id + "/" + b.id);
      if (side !== "side" || a.insulated || b.insulated) continue;
      if (!a.connectedPower || !b.connectedPower) {
        issue(result, "ADJACENCY_UNKNOWN", a.id + "/" + b.id, "unknown");
        continue;
      }
      if (a.consumesPower && b.consumesPower && !a.outputsPower && !b.outputsPower
        && !a.conductivePower && !b.conductivePower) continue;
      groups.join(a.id, b.id);
    }
  }

  const byId = new Map(all.map((p) => [p.id, p]));
  const used = new Map(all.map((p) => [p.id, p.node?.linksUsed ?? 0]));
  const insulated = new Set(input.insulation?.tiles.map(key));
  const seen = new Set<string>();
  const auto = input.links === "auto";
  function* candidates() {
    for (const a of selected) {
      if (!a.node) continue;
      for (const b of selected) if (a !== b) yield { from: a.id, to: b.id };
    }
  }
  const edges = input.links === "auto" ? candidates() : input.links;
  const full = (p: Endpoint) => p.node && used.get(p.id)! >= p.node.maxNodes;
  for (const { from, to } of edges) {
    const a = byId.get(from), b = byId.get(to);
    const label = from + "/" + to;
    if (auto && groups.root(from) === groups.root(to)) continue;
    const pair = JSON.stringify([from, to].sort());
    let code: string | null = null;
    if (!a?.node || !b || a === b || (a.native && b.native) || !b.connectedPower || !a.connectedPower
      || (a.node.sameBlockConnection && a.block !== b.block) || seen.has(pair)) code = "INVALID_LINK";
    else if (!reaches(a, b) && !reaches(b, a)) code = "OUT_OF_RANGE";
    else if (full(a) || full(b)) code = "NODE_FULL";
    else if (!input.insulation?.complete) code = "INSULATION_UNKNOWN";
    else if (a.insulated || b.insulated || blocked(a, b, insulated)) code = "INSULATED";
    if (code) {
      if (!auto) issue(result, code, label, code === "INSULATION_UNKNOWN" ? "unknown" : "unmet");
      continue;
    }
    seen.add(pair);
    for (const id of [from, to]) used.set(id, used.get(id)! + 1);
    groups.join(from, to);
    result.links.push({ from, to });
  }

  // 施工先后可能触发 PowerNode.placed / Building.placed 自动接线。未纳入的旧网若
  // 在可达范围内，不能假设会保持隔离；上游须明确纳入该网或换址后再算。
  function mayAutoLink(a: Endpoint, b: Endpoint) {
    return a.node?.autolink && a.node.linksUsed < a.node.maxNodes && b.connectedPower
      && (b.consumesPower || b.outputsPower || (b.node && b.node.linksUsed < b.node.maxNodes))
      && (!a.node.sameBlockConnection || a.block === b.block) && reaches(a, b)
      && (!input.insulation?.complete || !blocked(a, b, insulated));
  }
  for (const old of all) {
    if (!old.native) continue;
    for (const p of selected) {
      if (groups.root(old.id) === groups.root(p.id)) continue;
      if (mayAutoLink(old, p) || mayAutoLink(p, old)) {
        issue(result, "AUTO_LINK_UNCERTAIN", old.id + "/" + p.id, "unknown");
        break;
      }
    }
  }
}

/** 复用 CMP 的钻位、有效矿格和速率计算，再按用途核实已验通的带路及实际送达上限。 */
function coalSupply(demand: IndustrialDemand, input: IndustrialPowerEvidence, result: IndustrialPowerResult) {
  const coal = demand.sourceDemands.filter((d) => d.resourceId === "item:coal");
  const belts = new Map<string, string>();
  const routes = new Map<string, IndustrialPowerEvidence["coalRoutes"][number]>();
  for (const route of input.coalRoutes) {
    if (routes.has(route.demandId) || !coal.some((d) => d.id === route.demandId)) {
      issue(result, "COAL_ROUTE_MISMATCH", route.demandId);
    }
    routes.set(route.demandId, route);
    for (const pos of route.beltTiles) {
      const existing = belts.get(key(pos));
      if (existing && existing !== route.demandId) issue(result, "SHARED_COAL_BELT", key(pos));
      belts.set(key(pos), route.demandId);
    }
  }
  let mining;
  try {
    mining = assessIndustrialSupply(demand, input.drills);
  } catch {
    issue(result, "INVALID_DRILL_ALLOCATION", "drills");
    return new Map<string, number>();
  }
  const available = new Map<string, number>();
  for (const row of coal) {
    const route = routes.get(row.id);
    const drillIds = input.drills.filter((d) => d.demandId === row.id).map((d) => d.drillId).sort();
    if (!route || !isDeepStrictEqual([...route.drillIds].sort(), drillIds)) {
      issue(result, "COAL_ROUTE_UNVERIFIED", row.id, "unknown");
      continue;
    }
    const source = mining.find((m) => m.id === row.id)?.achievedRate;
    if (source?.state !== "known" || route.deliveredRate.state !== "known") {
      issue(result, "COAL_RATE_UNKNOWN", row.id, "unknown");
      continue;
    }
    available.set(row.id, Math.min(source.value, route.deliveredRate.value));
  }
  return available;
}

function generation(demand: IndustrialDemand, input: IndustrialPowerEvidence, selected: Endpoint[],
  result: IndustrialPowerResult) {
  const { coalFuel, generatorPower } = demand;
  if (demand.status !== "ok" || coalFuel?.conditionsVerified !== true || coalFuel.resourceId !== "item:coal"
    || coalFuel.unit !== "item" || coalFuel.basis !== "perFuelCycle" || !coalFuel.evidenceRef
    || !Number.isSafeInteger(coalFuel.value) || coalFuel.value <= 0 || !generatorPower?.evidenceRef
    || generatorPower.source !== "PowerGenerator.powerProduction" || generatorPower.unit !== "power/tick"
    || generatorPower.recipeId !== "block:combustion-generator/generate-power"
    || generatorPower.snapshotId !== input.snapshotRef.snapshotId || coalFuel.recipeId !== generatorPower.recipeId) {
    issue(result, "GENERATOR_EVIDENCE_UNKNOWN", generator, "unknown");
    return;
  }
  const available = coalSupply(demand, input, result);
  for (const id of generatorIds) {
    const p = selected.find((p) => p.id === id && p.block === generator);
    const facility = demand.facilities.find((f) => f.id === id && f.blockId === generator);
    const demandId = id + "-coal";
    const fuel = demand.sourceDemands.find((d) => d.id === demandId && d.consumerId === id)?.requiredRate;
    const rated = facility?.nominalPowerOutput;
    if (!p || !facility || facility.count !== 1 || facility.recipeId !== generatorPower.recipeId
      || rated?.state !== "known" || rated.unit !== "power/s" || !Number.isFinite(rated.value) || rated.value <= 0
      || rated.value !== generatorPower.value * ticks * facility.timeScale
      || fuel?.state !== "known" || fuel.unit !== "item/s" || !Number.isFinite(fuel.value) || fuel.value <= 0
      || fuel.value !== coalFuel.value * facility.timeScale / (facility.cycleTicks / ticks)
      || p.coalEfficiency == null || !available.has(demandId)) {
      issue(result, "GENERATOR_EVIDENCE_UNKNOWN", id, "unknown");
      continue;
    }
    const availableCoalPerSec = available.get(demandId)!;
    const route = input.coalRoutes.find((r) => r.demandId === demandId)!;
    if (contact(p, { ...route.beltTiles.at(-1)!, size: 1 }) !== "side") {
      issue(result, "COAL_DESTINATION_MISMATCH", id);
      continue;
    }
    const supplied = availableCoalPerSec >= fuel.value;
    if (!supplied) issue(result, "INSUFFICIENT_COAL", demandId);
    // 额定是上界。预排必须有原生煤效率和独立满载供料，实物还受当前燃烧状态、效率和出力约束。
    let efficiency = Math.min(1, p.coalEfficiency);
    let actual = rated.value;
    if (p.native) {
      const m = p.native;
      if (m.productionEfficiency == null || m.powerProducedPerSec == null || m.generateTime == null
        || m.coalStored == null || m.otherFuelStored == null || m.timeScale !== facility.timeScale) {
        issue(result, "GENERATOR_STATE_UNKNOWN", id, "unknown");
        continue;
      }
      efficiency = Math.min(efficiency, m.productionEfficiency);
      actual = m.powerProducedPerSec;
      if (!m.enabled || m.otherFuelStored > 0 || (m.generateTime <= 0 && m.coalStored === 0)) actual = 0;
    }
    const stablePowerPerSec = supplied ? Math.min(actual, rated.value * efficiency) : 0;
    if (supplied && stablePowerPerSec <= 0) issue(result, "GENERATOR_INACTIVE", id);
    result.generators.push({ id, requiredCoalPerSec: fuel.value, availableCoalPerSec,
      ratedPowerPerSec: rated.value, efficiency, stablePowerPerSec });
  }
}

function reading(graph: Network, result: IndustrialPowerResult) {
  const { powerFrame: frame, satisfaction, powerProducedPerSec: produced, powerNeededPerSec: needed } = graph;
  const { deltaTicks } = frame;
  const id = String(graph.graphId);
  if (!graph.topologyVerified) issue(result, "UNVERIFIED_TOPOLOGY", id, "unknown");
  for (const p of graph.coordinates) {
    if (p.node && p.node.linksUsed > p.node.maxNodes) issue(result, "NODE_FULL", key(p));
  }
  if (deltaTicks == null || frame.produced == null || frame.needed == null || satisfaction == null
    || produced !== frame.produced * ticks / deltaTicks || needed !== frame.needed * ticks / deltaTicks
    || graph.powerNetPerSec !== produced - needed || graph.coordinates.some((m) =>
      !m.timeScale || !m.buildingDelta || Math.fround(deltaTicks * m.timeScale) !== m.buildingDelta)) {
    issue(result, "POWER_READING_UNKNOWN", id, "unknown");
    return null;
  }
  if (needed > 0 && Math.fround(satisfaction) < 0.9) issue(result, "LOW_SATISFACTION", id);
  return { frame, produced, needed, satisfaction };
}

/** 复算两份不同的账：设计峰值按秒汇总，瞬时帧需求上界按 PowerGraph 的原序逐台单精度相加。 */
function oldLoad(graph: Network, newIds: Set<number>) {
  const frameLoads: number[] = [];
  let peak = 0, old = 0, producers = 0, batteries = 0;
  for (const m of graph.coordinates) {
    const { consumerIndex, powerUsagePerTick, timeScale, buildingDelta, peakPowerNeededPerSec: load } = m;
    const battery = m.outputsPower && m.consumesPower && consumerIndex === null;
    if (battery) batteries++;
    else if (m.outputsPower) producers++;
    if (load === null || (consumerIndex !== null) !== (m.consumesPower && !battery)) return null;
    if (consumerIndex === null) {
      if (load !== 0) return null;
    } else {
      if (consumerIndex >= graph.coordinates.length || frameLoads[consumerIndex] !== undefined
        || powerUsagePerTick == null || !timeScale || !buildingDelta
        || load !== powerUsagePerTick * ticks * timeScale) return null;
      frameLoads[consumerIndex] = Math.fround(powerUsagePerTick * buildingDelta);
    }
    peak += load;
    if (!newIds.has(m.buildingId)) old += load;
  }
  if (!Number.isFinite(peak) || peak !== graph.peakPowerNeededPerSec || graph.producerCount !== producers
    || graph.batteryCount !== batteries || graph.consumerCount !== frameLoads.length) return null;
  let framePeak = 0;
  for (const value of frameLoads) framePeak = Math.fround(framePeak + value);
  if (!Number.isFinite(framePeak) || graph.powerFrame.needed == null || graph.powerFrame.needed > framePeak) return null;
  return old;
}

function component(demand: IndustrialDemand, result: IndustrialPowerResult, chosen: Endpoint[], members: Endpoint[]) {
  const graphs = new Map<number, Network>();
  for (const p of members) if (p.graph) graphs.set(p.graph.graphId, p.graph);
  const memberIds = chosen.map((p) => p.id).sort();
  const smelters = chosen.filter((p) => p.block === smelter);
  const facility = demand.facilities.find((f) => f.blockId === smelter)!;
  const perSmelter = demand.peakPowerDemand.value / facility.count;
  const newPeak = smelters.length === facility.count ? demand.peakPowerDemand.value : perSmelter * smelters.length;
  const generators = result.generators.filter((g) => memberIds.includes(g.id));
  const ratedPower = generators.reduce((sum, g) => sum + g.ratedPowerPerSec, 0);
  const stablePower = generators.reduce((sum, g) => sum + g.stablePowerPerSec, 0);
  let existingPeak: number | null = 0;
  let observed: IndustrialPowerResult["components"][number]["observed"] = null;
  const newIds = new Set<number>();
  for (const { native } of smelters) {
    if (!native) continue;
    newIds.add(native.buildingId);
    if (native.timeScale !== facility.timeScale || native.peakPowerNeededPerSec !== perSmelter) {
      issue(result, "SMELTER_PEAK_MISMATCH", key(native), "unknown");
    }
  }
  for (const graph of graphs.values()) {
    const data = reading(graph, result);
    // 从完整成员重算旧负荷。验收时新增硅炉已经进图，只扣除这些实物，避免重复预留。
    const old = oldLoad(graph, newIds);
    if (old === null) {
      issue(result, "EXISTING_LOAD_UNKNOWN", String(graph.graphId), "unknown");
      existingPeak = null;
    } else if (existingPeak != null) existingPeak += old;
    if (data && result.mode === "observed") {
      observed = { ...data, smelters: [] };
      if (data.produced < data.needed) issue(result, "SUPPLY_BELOW_DEMAND", String(graph.graphId));
      if (Math.fround(data.satisfaction) < 0.9) issue(result, "LOW_VOLTAGE", String(graph.graphId));
      for (const p of smelters) {
        const status = p.native?.powerStatus;
        if (status == null) issue(result, "VOLTAGE_UNKNOWN", p.id, "unknown");
        else {
          observed.smelters.push({ id: p.id, powerStatus: status });
          if (!p.native?.enabled || Math.fround(status) < 0.9) issue(result, "LOW_VOLTAGE", p.id);
        }
      }
    }
  }
  // 未核实燃料的既有电源和电池不抵扣峰值。只使用本组件内两个独立电源的可证下界。
  const supply = observed ? Math.min(stablePower, observed.produced) : stablePower;
  if (![ratedPower, supply, newPeak, existingPeak ?? 0].every(Number.isFinite)) {
    issue(result, "POWER_OVERFLOW", memberIds.join(","), "unknown");
    return;
  }
  const margin = existingPeak == null || result.status === "unknown" ? null : supply - existingPeak - newPeak;
  if (margin != null && !Number.isFinite(margin)) {
    issue(result, "POWER_OVERFLOW", memberIds.join(","), "unknown");
    return;
  }
  if (margin != null && margin < 0) issue(result, "POWER_BUDGET_EXCEEDED", memberIds.join(","));
  result.components.push({ memberIds, graphIds: [...graphs.keys()].sort((a, b) => a - b),
    powerUnit: "power/s", ratedPower, stablePower: supply, existingPeak, newPeak, margin, observed });
}

/**
 * 硅线单次只读核算。met 仅表示本次预排或电网快照通过，不替代逐帧观测、物流验收或施工确认。
 * 候选节点不足时由上游换址重试，auto 选边失败也不宣称全局无解。
 */
export function assessIndustrialPower(demand: IndustrialDemand, evidence: IndustrialPowerEvidence | null): IndustrialPowerResult {
  const result: IndustrialPowerResult = { mode: null, status: "met", issues: [], links: [], generators: [], components: [] };
  const peak = demand.peakPowerDemand;
  if (!demand.targets.some((t) => t.resourceId === "item:silicon") && peak?.unit === "power/s" && peak.value === 0) {
    result.status = "not_applicable";
    return result;
  }
  const parsed = IndustrialPowerEvidenceSchema.safeParse(evidence);
  if (!parsed.success) return issue(result, "EVIDENCE_UNKNOWN", parsed.error.issues[0].path.join("."), "unknown");
  const input = parsed.data;
  result.mode = input.mode;
  const { grid, snapshotRef: ref, session } = input;
  if (ref.status !== "CURRENT" || !isDeepStrictEqual(ref, demand.snapshotRef) || grid.team !== input.team
    || grid.sampledTick !== ref.sampledTick || (ref.source.kind === "bridge"
      && (session?.worldSessionId !== ref.source.worldSessionId || session.tick !== ref.sampledTick))) {
    return issue(result, "SNAPSHOT_MISMATCH", ref.snapshotId, "unknown");
  }
  const plant = demand.facilities.find((f) => f.blockId === smelter);
  if (!plant || !Number.isSafeInteger(plant.count) || plant.count <= 0 || peak?.unit !== "power/s"
    || !Number.isFinite(peak.value) || peak.value <= 0) {
    return issue(result, "DEMAND_UNKNOWN", smelter, "unknown");
  }
  const groups = new Components();
  const { selected, all } = endpoints(input, result, groups);
  if (result.issues.length) return result;
  if (selected.filter((p) => p.block === smelter).length !== plant.count
    || selected.filter((p) => p.block === generator).length !== generatorIds.length
    || !generatorIds.every((id) => selected.some((p) => p.id === id && p.block === generator))) {
    return issue(result, "FACILITY_MISMATCH", smelter);
  }
  // 与知识提供器中 ConsumePower.usage × 60f 的单精度转换一致，另乘设备倍率和台数。
  const usage = grid.powerBlocks.find((p) => p.block === smelter)?.powerUsagePerTick;
  if (usage == null || Math.fround(usage * ticks) * plant.timeScale * plant.count !== peak.value) {
    return issue(result, "SMELTER_PEAK_MISMATCH", smelter, "unknown");
  }
  connect(input, result, groups, selected, all);
  if (result.issues.length) return result;
  generation(demand, input, selected, result);
  if (result.issues.length) return result;
  const roots = new Set(selected.map((p) => groups.root(p.id)));
  if (roots.size !== 1) {
    if (input.links === "auto") issue(result, "AUTO_LINK_INCOMPLETE", "links", "unknown");
    else issue(result, "DISCONNECTED", selected.map((p) => p.id).join(","));
  }
  for (const root of roots) {
    const inGroup = (p: Endpoint) => groups.root(p.id) === root;
    component(demand, result, selected.filter(inGroup), all.filter(inGroup));
  }
  return result;
}

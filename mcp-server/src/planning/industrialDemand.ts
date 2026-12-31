import { calculateDryMiningRate, ticksToSeconds } from "@mindustrymcp/planning-core";
import { computeMultiTargetProductionDemand, productionRecipeAtTimeScale } from "../cmp/productionDemand.js";
import type { EvaluationResult, PlanningReasonCode, RankingResult } from "./contracts.js";
import {
  INDUSTRIAL_ACCEPTANCE, IndustrialDeliverySchema, IndustrialDemandRequestSchema, IndustrialDrillSupplySchema,
  IndustrialOreSchema, IndustrialProductSchema, industrialWindowMinimum, MiningObjectiveRequestSchema, type IndustrialBlock,
  type IndustrialDelivery, type IndustrialDemandRequest,
  type IndustrialDrillSupply, type IndustrialOre, type IndustrialRate, type IndustrialTarget, type MiningObjectiveRequest,
} from "./industrialContracts.js";
import { projectIndustrialRecipe } from "./knowledgeProjection.js";

const products = IndustrialProductSchema.options;
const ores = IndustrialOreSchema.options;
const generators = ["generator-1", "generator-2"] as const;
const rateTolerance = 1e-9;

type Construction = EvaluationResult["costs"]["newConstruction"];
type JointReference = Omit<RankingResult["targetBudgetReference"], "targetRate">
  & Pick<RankingResult, "profileId" | "profileVersion" | "status" | "score" | "components" | "reasonCodes">;

export interface IndustrialSourceDemand {
  id: string;
  targetId: string;
  resourceId: IndustrialOre;
  consumerId: string;
  perConsumerRate: IndustrialRate;
  requiredRate: IndustrialRate;
}

function known(value: number) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError("工业速率超出范围");
  return { state: "known" as const, value, unit: "item/s" as const, reasonCodes: [] as PlanningReasonCode[] };
}

function unknown(code: PlanningReasonCode): IndustrialRate {
  return { state: "unknown", value: null, unit: "item/s", reasonCodes: [code] };
}

function required(value: number | null | undefined, label: string): number {
  if (value == null || !Number.isFinite(value) || value <= 0) throw new RangeError(`${label} 缺少有限正值`);
  return value;
}

function power(value: number) {
  return { value, unit: "power/s" as const };
}

/** 静态额定值只换算一次。燃料是否充足、实际效率和同网可供电量由后续电力核验判断。 */
function ratedPower(evidence: IndustrialDemandRequest["generatorPower"], timeScale: number) {
  if (!evidence) return {
    state: "unknown" as const, value: null, unit: "power/s" as const, reasonCodes: ["MEASUREMENT_NOT_AVAILABLE" as const],
  };
  const value = required(evidence.value * INDUSTRIAL_ACCEPTANCE.ticksPerSecond * timeScale, "发电机额定功率");
  return { state: "known" as const, ...power(value), reasonCodes: [] as PlanningReasonCode[] };
}

function prepareRecipe(fact: IndustrialDemandRequest["recipeFacts"][number],
  generatorPower: IndustrialDemandRequest["generatorPower"]) {
  const { recipe, cycleTicks, production } = projectIndustrialRecipe(fact.response, fact.blockId);
  return {
    blockId: fact.blockId, timeScale: fact.timeScale, evidenceRef: fact.evidenceRef,
    recipe, cycleTicks, scaled: productionRecipeAtTimeScale(production, fact.timeScale),
    nominalPowerOutput: fact.blockId === "combustion-generator" ? ratedPower(generatorPower, fact.timeScale) : null,
  };
}

function facility(id: string, fact: ReturnType<typeof prepareRecipe>, count: number, multiplier: number) {
  const { blockId, recipe, timeScale, evidenceRef, cycleTicks, nominalPowerOutput } = fact;
  const buildCost: Construction = recipe.buildCost.map((q) => {
    // 与 BlueprintPreflight.scaledAmount 一致，先按原生 float 精度逐座取整，再乘台数。
    const perBlock = Math.round(Math.fround(Math.fround(q.value!) * Math.fround(multiplier)));
    const amount = perBlock * count;
    if (!Number.isSafeInteger(amount)) throw new RangeError(`${id} 建材超出范围`);
    return { materialId: q.resourceId!, amount, unit: "item" };
  });
  return {
    id, blockId, count, recipeId: recipe.id, source: recipe.source, conditions: recipe.conditions,
    timeScale, cycleTicks, evidenceRef, buildCost, nominalPowerOutput,
  };
}

function plantCost(facilities: ReturnType<typeof facility>[]): Construction {
  const amounts = new Map<string, number>();
  for (const plant of facilities) {
    for (const { materialId, amount } of plant.buildCost) {
      const total = (amounts.get(materialId) ?? 0) + amount;
      if (!Number.isSafeInteger(total)) throw new RangeError(`${materialId} 建材汇总超出范围`);
      amounts.set(materialId, total);
    }
  }
  return [...amounts.keys()].sort().map((materialId) => ({ materialId, amount: amounts.get(materialId)!, unit: "item" }));
}

function targetRate(target: IndustrialTarget) {
  return target.targetRate.numerator / target.targetRate.denominator;
}

/** 交付、最低工况和整厂满载各自保留。矿源没有生产配方，其供给交给快照与布线核验。 */
export function computeIndustrialDemand(input: IndustrialDemandRequest) {
  const request = IndustrialDemandRequestSchema.parse(input);
  const { targets, coalFuel, buildCostMultiplier, materialBudgets, maxAdditionalFootprintTiles } = request;
  targets.sort((a, b) => products.indexOf(a.resourceId) - products.indexOf(b.resourceId));
  const generatorPower = request.generatorPower ?? null;
  const facts = new Map(request.recipeFacts.map((fact) => [fact.blockId, prepareRecipe(fact, generatorPower)]));
  const generator = facts.get("combustion-generator");
  if (coalFuel && coalFuel.recipeId !== generator?.recipe.id) throw new Error("煤证据与发电配方不匹配");
  const fuelRate = generator && coalFuel
    ? known(required(coalFuel.value * generator.timeScale / required(ticksToSeconds(generator.cycleTicks), "燃烧周期"), "满载煤耗"))
    : unknown("MEASUREMENT_NOT_AVAILABLE");

  // 以原有多目标求解器统一展开。两份独立燃料预留作为原煤需求参与同一张表，不把发电机伪装成生产煤的配方。
  const network = computeMultiTargetProductionDemand({
    targets: [
      ...targets.map((t) => ({
        id: `delivery:${t.id}`, resourceId: t.resourceId,
        targetPerSecond: t.resourceId === "item:graphite" ? Math.max(0.6, targetRate(t)) : targetRate(t),
      })),
      ...(generator && fuelRate.state === "known" ? generators.map((id) => ({
        id, resourceId: "item:coal", targetPerSecond: fuelRate.value,
      })) : []),
    ],
    recipes: [...facts.values()].filter((f) => f !== generator).map((f) => f.scaled),
  });
  const issue = network.issues.find((i) => i.code !== "UNKNOWN_PRODUCER" || !ores.some((id) => id === i.resourceId));
  if (issue || network.branchLimitReached || network.branches.length !== 1) {
    throw new Error(issue?.reason ?? "工业目标未得到唯一完整的生产需求分支");
  }
  const [branch] = network.branches;
  const facilities: ReturnType<typeof facility>[] = [];
  const sourceDemands: IndustrialSourceDemand[] = [];
  const deliveries = targets.map((target) => {
    const { id, resourceId, coreFacilityId } = target;
    const silicon = resourceId === "item:silicon";
    const graphite = resourceId === "item:graphite";
    const rate = targetRate(target);
    let producerId = null;
    let outputPerFactoryRate = null;
    let nominalOutputRate = null;
    let minEfficiencyOutputRate = null;
    if (resourceId === "item:copper" || resourceId === "item:lead") {
      sourceDemands.push({
        id: `${resourceId.slice(5)}-core`, targetId: id, resourceId, consumerId: coreFacilityId,
        perConsumerRate: known(rate), requiredRate: known(rate),
      });
    } else {
      producerId = silicon ? "smelter" : "press";
      const block: IndustrialBlock = silicon ? "silicon-smelter" : "graphite-press";
      const root = branch.roots.find((r) => r.targetId === `delivery:${id}`)!.root;
      facilities.push(facility(producerId, facts.get(block)!, required(root.ceilCount, block), buildCostMultiplier));
      outputPerFactoryRate = known(required(root.outputPerFactoryPerSecond, block));
      nominalOutputRate = known(required(root.producedPerSecond, block));
      minEfficiencyOutputRate = known(graphite ? 0.6 : nominalOutputRate.value * 0.9);
      for (const q of root.inputs) {
        if (q.resourceId !== "item:coal" && q.resourceId !== "item:sand") continue;
        sourceDemands.push({
          id: `${producerId}-${q.resourceId.slice(5)}`, targetId: id, resourceId: q.resourceId,
          consumerId: producerId, perConsumerRate: known(required(q.perFactoryPerSecond, q.resourceId)),
          requiredRate: known(required(q.requiredPerSecond, q.resourceId)),
        });
      }
      if (silicon) {
        for (const genId of generators) {
          facilities.push(facility(genId, generator!, 1, buildCostMultiplier));
          sourceDemands.push({
            id: `${genId}-coal`, targetId: id, resourceId: "item:coal", consumerId: genId,
            perConsumerRate: fuelRate, requiredRate: fuelRate,
          });
        }
      }
    }
    const minOperatingRate = known(Math.max(rate, minEfficiencyOutputRate?.value ?? 0));
    if (nominalOutputRate && nominalOutputRate.value + rateTolerance < minOperatingRate.value) {
      throw new RangeError(`${id} 的整数厂数无法覆盖工况需求`);
    }
    // 评分合同只接受 value 与 unit。精确分数单列，供验收复算，不能用显示值重建。
    const reference: RankingResult["targetBudgetReference"]["targetRate"] = { value: rate, unit: target.targetRate.unit };
    return {
      ...target, targetRate: reference, exactTargetRate: target.targetRate,
      producerId, outputPerFactoryRate, nominalOutputRate, minOperatingRate,
      acceptance: {
        minCoreNetItems: industrialWindowMinimum(target.targetRate), minEfficiencyOutputRate,
        requireGrossOutput: graphite || silicon, requireFullMapCoverage: silicon,
        minPowerStatus: silicon ? 0.9 : null,
      },
    };
  });
  const rawTotals = ores.flatMap((resourceId) => {
    const rows = sourceDemands.filter((r) => r.resourceId === resourceId);
    if (!rows.length) return [];
    const unresolved = rows.find((r) => r.requiredRate.state !== "known");
    const summary = branch.resources.find((r) => r.resourceId === resourceId);
    return [{
      resourceId, demandIds: rows.map((r) => r.id).sort(),
      requiredRate: unresolved?.requiredRate ?? known(required(summary?.requiredPerSecond, resourceId)),
    }];
  });
  const load = branch.utilities.find((u) => u.resourceId === "power:electricity");
  return {
    schemaVersion: request.schemaVersion, requestId: request.requestId, snapshotRef: request.snapshotRef,
    operatingCondition: request.operatingCondition, buildCostMultiplier,
    status: generator && (!coalFuel || !generatorPower) ? "unknown" as const : "ok" as const,
    targets: deliveries, facilities, sourceDemands, rawTotals, coalFuel, generatorPower,
    peakPowerDemand: power(generator ? required(load?.requiredPerSecond, "硅炉峰值功率") : 0),
    plantConstruction: plantCost(facilities),
    acceptance: INDUSTRIAL_ACCEPTANCE,
    // 当前小计只有工厂和机组。联合评价还需要去重后的完整布局总账与逐项实际可达的 Qin。
    ranking: {
      ...request.rankingProfile, materialBudgets, maxAdditionalFootprintTiles,
      status: "unscored", score: null, reasonCodes: ["MEASUREMENT_NOT_AVAILABLE"],
      components: { materialCostComponent: null, areaComponent: null },
    } satisfies JointReference,
  };
}

export type IndustrialDemand = ReturnType<typeof computeIndustrialDemand>;

/** 按用途锁定一个矿源目标。定额的 ranking 可直接交给旧 rankMiningEvaluation，整矿没有目标速率。 */
export function resolveMiningObjective(input: MiningObjectiveRequest) {
  const request = MiningObjectiveRequestSchema.parse(input);
  if (request.purpose === "core") {
    const { materialBudgets, maxAdditionalFootprintTiles, targetRate: rate, windowMode = "exact", ...target } = request;
    const reference = { materialBudgets, maxAdditionalFootprintTiles };
    if (!rate) return {
      ...target, windowMode, kind: "whole_cluster" as const,
      ranking: { ...reference, profileId: "whole_cluster_full_supply_v1" as const, profileVersion: "1" },
    };
    return {
      ...target, windowMode, kind: "meet_target" as const, exactTargetRate: rate,
      ranking: { ...reference, profileId: "meet_target_balanced_v2" as const, profileVersion: "2",
        targetRate: rate.numerator / rate.denominator },
    };
  }

  // 使用原需求展开和原台数，避免聚合煤耗、工厂产量或用户补填的数字覆盖单机耗料。
  const { industrialRequest, demandId, consumerIndex, seedTile } = request;
  const demand = computeIndustrialDemand(industrialRequest);
  const sourceDemand = demand.sourceDemands.find((r) => r.id === demandId);
  const target = demand.targets.find((t) => t.id === sourceDemand?.targetId);
  const facility = demand.facilities.find((f) => f.id === sourceDemand?.consumerId);
  if (!sourceDemand || !target?.producerId || !facility || consumerIndex >= facility.count) {
    throw new RangeError(`供料用途或接收实体不符 ${demandId}/${consumerIndex}`);
  }
  const rate = required(sourceDemand.perConsumerRate.value, `${demandId} 的单机需求`);
  const { schemaVersion, requestId, snapshotRef, operatingCondition } = demand;
  const { profileId, profileVersion, materialBudgets, maxAdditionalFootprintTiles } = demand.ranking;
  return {
    schemaVersion, requestId, snapshotRef, operatingCondition, kind: "meet_target" as const, purpose: request.purpose,
    seedTile, resourceId: sourceDemand.resourceId, coreFacilityId: target.coreFacilityId,
    allowedDrillBlockIds: target.allowedDrillBlockIds, ...(target.costLimits && { costLimits: target.costLimits }),
    sourceDemand, consumerIndex, consumerId: facility.count === 1 ? facility.id : `${facility.id}-${consumerIndex + 1}`,
    ranking: { profileId, profileVersion, materialBudgets, maxAdditionalFootprintTiles, targetRate: rate },
  };
}

export type MiningObjective = ReturnType<typeof resolveMiningObjective>;

export interface IndustrialRateCheck {
  id: string;
  targetRate: IndustrialRate;
  achievedRate: IndustrialRate;
  status: "met" | "unmet" | "unknown";
  gapRate: IndustrialRate;
}

/** 与 miningEvaluator 的目标门槛保持一致。供给达标只说明这一项速率足够，不授予施工资格。 */
function compareRates(id: string, targetRate: IndustrialRate, achievedRate: IndustrialRate): IndustrialRateCheck {
  if (targetRate.state !== "known" || achievedRate.state !== "known") {
    const gapRate = targetRate.state !== "known" ? targetRate : achievedRate;
    return { id, targetRate, achievedRate, status: "unknown", gapRate };
  }
  const met = achievedRate.value + rateTolerance >= targetRate.value;
  return {
    id, targetRate, achievedRate, status: met ? "met" : "unmet",
    gapRate: known(met ? 0 : targetRate.value - achievedRate.value),
  };
}

/** 按用途而非矿簇分账。每台已证实的钻头及有效格只能出现一次。 */
export function assessIndustrialSupply(demand: IndustrialDemand, supplies: readonly IndustrialDrillSupply[]) {
  const ids = new Set<string>();
  const tiles = new Set<string>();
  const rates = new Map<string, number>();
  for (const value of supplies) {
    const drill = IndustrialDrillSupplySchema.parse(value);
    const { drillId, demandId, effectiveOreTiles } = drill;
    const row = demand.sourceDemands.find((d) => d.id === demandId);
    const target = demand.targets.find((t) => t.id === row?.targetId);
    if (!row || row.resourceId !== drill.resourceId || !target?.allowedDrillBlockIds.includes(drill.drillBlockId)) {
      throw new Error(`${drillId} 与供给用途 ${demandId} 不匹配`);
    }
    if (ids.has(drillId)) throw new Error(`重复计供钻头 ${drillId}`);
    ids.add(drillId);
    for (const { x, y } of effectiveOreTiles) {
      const key = `${x},${y}`;
      if (tiles.has(key)) throw new Error(`重复计供有效矿格 ${key}`);
      tiles.add(key);
    }
    const rate = calculateDryMiningRate(effectiveOreTiles.length, drill.nativeMultiplier,
      drill.baseTicks, drill.hardnessTicksPerHardness, drill.hardness);
    rates.set(demandId, (rates.get(demandId) ?? 0) + required(rate, drillId));
  }
  return demand.sourceDemands.map(({ id, requiredRate }) => compareRates(
    id, requiredRate, rates.has(id) ? known(rates.get(id)!) : unknown("MINING_RATE_UNKNOWN"),
  ));
}

/** 仅比较归属于该目标、产物、指定核心的预计入核量；不对不同资源求和或另行定义 J。 */
export function assessIndustrialDeliveries(demand: IndustrialDemand, deliveries: readonly IndustrialDelivery[]) {
  const rates = new Map<string, IndustrialRate>();
  for (const value of deliveries) {
    const row = IndustrialDeliverySchema.parse(value);
    const target = demand.targets.find((t) => t.id === row.targetId);
    if (!target || target.resourceId !== row.resourceId || target.coreFacilityId !== row.coreFacilityId
      || rates.has(row.targetId)) throw new Error(`目标 ${row.targetId} 的入核记录重复或归属不符`);
    rates.set(row.targetId, row.achievedCoreInputRate);
  }
  return demand.targets.map(({ id, resourceId, targetRate }) => {
    const unresolved = demand.sourceDemands.find((r) => r.targetId === id && r.requiredRate.state !== "known");
    if (resourceId === "item:silicon" && !demand.generatorPower) {
      return compareRates(id, known(targetRate.value), unknown("MEASUREMENT_NOT_AVAILABLE"));
    }
    return compareRates(id, known(targetRate.value),
      unresolved?.requiredRate ?? rates.get(id) ?? unknown("CORE_RECEIVE_UNKNOWN"));
  });
}

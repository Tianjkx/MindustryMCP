import { z } from "zod";
import {
  BudgetLimitSchema, CoordinateSchema, OperatingConditionSchema, PLANNING_CONTRACT_VERSION,
  RateMeasurementSchema, SnapshotRefSchema, TileBudgetLimitSchema,
} from "./contracts.js";

/** 所有目标共用同一组边界。这里只给出验收条件，不把规划值写进实测字段。 */
export const INDUSTRIAL_ACCEPTANCE = Object.freeze({
  ticksPerSecond: 60,
  warmupTicks: 1200,
  windowTicks: 1800,
  windowCount: 3,
  requireSameWorldPlanAndWindows: true,
  requireIsolatedInventoryPool: true,
  requireContinuousOperation: true,
  requireUncontaminatedWindows: true,
  grossOutputMethods: Object.freeze(["attributed_native_count", "closed_chain_balance"] as const),
  missingEvidence: "unavailable",
});

const text = z.string().min(1).refine((s) => s.trim() === s);
const positive = z.number().finite().positive();
const positiveInteger = positive.int().safe();
const drill = z.enum(["mechanical-drill", "pneumatic-drill"]);
export const IndustrialProductSchema = z.enum(["item:copper", "item:lead", "item:graphite", "item:silicon"]);
export const IndustrialOreSchema = z.enum(["item:copper", "item:lead", "item:coal", "item:sand"]);
const block = z.enum(["graphite-press", "silicon-smelter", "combustion-generator"]);

/** 先以整数计算 ceil(T × 窗长)，不经过显示精度或二进制浮点乘法。 */
const fraction = z.object({
  numerator: positiveInteger,
  denominator: positiveInteger,
  unit: z.literal("item/s"),
}).strict();

function minimumItems(rate: z.infer<typeof fraction>): bigint {
  const { windowTicks, ticksPerSecond } = INDUSTRIAL_ACCEPTANCE;
  const n = BigInt(rate.numerator) * BigInt(windowTicks);
  const d = BigInt(rate.denominator) * BigInt(ticksPerSecond);
  return (n + d - 1n) / d;
}

export const IndustrialTargetRateSchema = fraction.superRefine((r, ctx) => {
  if (Number.isSafeInteger(r.numerator) && Number.isSafeInteger(r.denominator) && r.denominator > 0
    && minimumItems(r) > BigInt(Number.MAX_SAFE_INTEGER)) {
    ctx.addIssue({ code: "custom", message: "每窗目标超出安全整数范围" });
  }
});

export function industrialWindowMinimum(rate: z.infer<typeof IndustrialTargetRateSchema>): number {
  return Number(minimumItems(IndustrialTargetRateSchema.parse(rate)));
}

/** 边界由同帧实测提供，不能把请求等待的 tick 数当成观测值。 */
export function validateIndustrialWindowChain(readyTick: number, boundaries: readonly number[]): boolean {
  const { windowCount, warmupTicks, windowTicks } = INDUSTRIAL_ACCEPTANCE;
  if (!Number.isSafeInteger(readyTick) || readyTick < 0
    || !Array.isArray(boundaries) || boundaries.length !== windowCount + 1) return false;
  for (let i = 0; i <= windowCount; i++) {
    if (!Number.isSafeInteger(boundaries[i]) || (i > 0 && boundaries[i] - boundaries[i - 1] !== windowTicks)) return false;
  }
  return boundaries[0] - readyTick >= warmupTicks;
}

const limits = z.object({
  materialBudgets: z.array(z.object({
    materialId: z.string().regex(/^item:[^\s:]+$/),
    limit: BudgetLimitSchema,
  }).strict()).refine((rows) => new Set(rows.map((row) => row.materialId)).size === rows.length, "重复材料预算"),
  maxAdditionalFootprintTiles: TileBudgetLimitSchema,
}).strict();

export const IndustrialTargetSchema = z.object({
  id: text,
  resourceId: IndustrialProductSchema,
  coreFacilityId: text,
  targetRate: IndustrialTargetRateSchema,
  allowedDrillBlockIds: z.array(drill).min(1).refine((ids) => new Set(ids).size === ids.length),
  // 逐线限制可收紧，未指定时沿用整组预算。联合总账始终只使用整组参考。
  costLimits: limits.optional(),
}).strict();

/** timeScale 是相对于同一快照原生周期的速度倍率，同时作用于该机的生产与消耗。 */
const recipeFact = z.object({
  blockId: block,
  response: z.record(z.unknown()),
  timeScale: positive,
  evidenceRef: text,
}).strict();

/** 动态过滤器没有给出煤用量，须由同一快照另证原生燃料选择、每轮耗量与生效条件。 */
const coalFuel = z.object({
  recipeId: text,
  resourceId: z.literal("item:coal"),
  value: positiveInteger,
  unit: z.literal("item"),
  basis: z.literal("perFuelCycle"),
  conditionsVerified: z.literal(true),
  evidenceRef: text,
}).strict();

export const IndustrialDemandRequestSchema = limits.extend({
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  requestId: text,
  snapshotRef: SnapshotRefSchema.refine((ref) => ref.status === "CURRENT", "必须使用当前快照"),
  operatingCondition: OperatingConditionSchema,
  targets: z.array(IndustrialTargetSchema).min(1).max(4),
  buildCostMultiplier: z.number().finite().nonnegative(),
  rankingProfile: z.object({ profileId: z.literal("meet_target_balanced_v2"), profileVersion: text }).strict(),
  recipeFacts: z.array(recipeFact).max(3),
  coalFuel: coalFuel.nullable(),
}).strict().superRefine(({ targets, recipeFacts, coalFuel }, ctx) => {
  if (new Set(targets.map((t) => t.id)).size !== targets.length
    || new Set(targets.map((t) => t.resourceId)).size !== targets.length) {
    ctx.addIssue({ code: "custom", path: ["targets"], message: "目标 ID 与样板产物必须各自唯一" });
  }
  const required = new Set<string>();
  if (targets.some((t) => t.resourceId === "item:graphite")) required.add("graphite-press");
  if (targets.some((t) => t.resourceId === "item:silicon")) {
    required.add("silicon-smelter");
    required.add("combustion-generator");
  } else if (coalFuel !== null) {
    ctx.addIssue({ code: "custom", path: ["coalFuel"], message: "非硅线不能带发电燃料" });
  }
  for (const fact of recipeFacts) {
    if (!required.delete(fact.blockId)) {
      ctx.addIssue({ code: "custom", path: ["recipeFacts"], message: `重复或无关配方 ${fact.blockId}` });
    }
  }
  if (required.size) ctx.addIssue({ code: "custom", path: ["recipeFacts"], message: `缺少配方 ${[...required]}` });
});

/** 这里只核算已归属的干采供给。接收面、实际出路及运输容量由后续布线与评价核验。 */
export const IndustrialDrillSupplySchema = z.object({
  drillId: text,
  drillBlockId: drill,
  demandId: text,
  resourceId: IndustrialOreSchema,
  effectiveOreTiles: z.array(CoordinateSchema.refine(({ x, y }) =>
    Number.isSafeInteger(x) && x >= 0 && Number.isSafeInteger(y) && y >= 0, "有效矿格必须是非负整数坐标")).min(1),
  nativeMultiplier: positive,
  baseTicks: positive,
  hardnessTicksPerHardness: z.number().finite().nonnegative(),
  hardness: z.number().finite().nonnegative(),
}).strict();

export const IndustrialDeliverySchema = z.object({
  targetId: text,
  resourceId: IndustrialProductSchema,
  coreFacilityId: text,
  achievedCoreInputRate: RateMeasurementSchema,
}).strict();

export type IndustrialDemandRequest = z.infer<typeof IndustrialDemandRequestSchema>;
export type IndustrialTarget = z.infer<typeof IndustrialTargetSchema>;
export type IndustrialBlock = z.infer<typeof block>;
export type IndustrialOre = z.infer<typeof IndustrialOreSchema>;
export type IndustrialRate = z.infer<typeof RateMeasurementSchema>;
export type IndustrialDrillSupply = z.infer<typeof IndustrialDrillSupplySchema>;
export type IndustrialDelivery = z.infer<typeof IndustrialDeliverySchema>;

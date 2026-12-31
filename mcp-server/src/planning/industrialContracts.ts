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

/**
 * 兼容单检查和原版 160.9 的双检查。回包抹去了消费者子类和 filterItem 身份，
 * 仅能校验逐项均为未绑定的动态检查。保留每项，不能按条数或去重结果计算耗料。
 */
export const IndustrialFuelChecksSchema = z.array(z.object({
  resourceId: z.null(), type: z.literal("item"), value: z.null(), unit: z.literal("item"),
  basis: z.literal("perFuelCycle"), role: z.literal("fuel_or_ammo"), optional: z.literal(false),
  outputMode: z.null().optional(), weight: z.null().optional(),
  probability: z.null().optional(), exclusiveGroup: z.null().optional(),
}).strict()).min(1).max(2);

/**
 * BRG 须在同一快照核实全部检查后才可给出每台每轮总耗煤量。原版的 filterItem
 * 是允许煤的 ConsumeItemFlammable，ConsumeItemExplode 不匹配煤且不扣料。
 * 证据还须覆盖实际触发耗量及煤的周期倍率，无法确认时传 null。
 */
const coalFuel = z.object({
  recipeId: text,
  resourceId: z.literal("item:coal"),
  value: positiveInteger,
  unit: z.literal("item"),
  basis: z.literal("perFuelCycle"),
  conditionsVerified: z.literal(true),
  evidenceRef: text,
}).strict();

/** PWR 从同一快照读取未缩放的原生额定字段。配方显示值、逐帧电量及电网余量均不能代用。 */
const generatorPower = z.object({
  recipeId: z.literal("block:combustion-generator/generate-power"),
  snapshotId: text,
  source: z.literal("PowerGenerator.powerProduction"),
  value: positive,
  unit: z.literal("power/tick"),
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
  generatorPower: generatorPower.nullish(),
}).strict().superRefine(({ targets, recipeFacts, coalFuel, generatorPower, snapshotRef }, ctx) => {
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
  if (generatorPower && (!required.has("combustion-generator") || generatorPower.snapshotId !== snapshotRef.snapshotId)) {
    ctx.addIssue({ code: "custom", path: ["generatorPower"], message: "额定功率证据与当前硅线快照不符" });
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

// 必须在 Zod 复制对象前检查原型和属性。允许复用同一份事实，但不能有环、访问器或 JSON 会丢弃的字段。
function isMiningData(value: unknown, active = new WeakSet<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || active.has(value)) return false;
  const proto = Object.getPrototypeOf(value);
  const array = Array.isArray(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) return false;
  active.add(value);
  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1) return false;
  for (const key of keys) {
    if (array && key === "length") continue;
    const prop = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !prop?.enumerable || !("value" in prop)
      || (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))
      || !isMiningData(prop.value, active)) return false;
  }
  active.delete(value);
  return true;
}

export function miningDataSchema<T extends z.ZodTypeAny>(schema: T): z.ZodType<z.output<T>, z.ZodTypeDef, unknown> {
  return z.custom<unknown>((value) => isMiningData(value), "采矿合同只接受 JSON 纯数据").pipe(schema);
}

const seedTile = CoordinateSchema.refine(({ x, y }) =>
  Number.isSafeInteger(x) && x >= 0 && Number.isSafeInteger(y) && y >= 0, "矿簇种子须为非负整数坐标");

// 不给旧 IndustrialTarget 增加可选定额。新入口仅对无定额的原料入库启用整矿。
const rawCore = limits.extend({
  purpose: z.literal("core"),
  schemaVersion: z.literal(PLANNING_CONTRACT_VERSION),
  requestId: text,
  snapshotRef: SnapshotRefSchema.refine((ref) => ref.status === "CURRENT", "必须使用当前快照"),
  operatingCondition: OperatingConditionSchema,
  resourceId: IndustrialOreSchema,
  coreFacilityId: text,
  seedTile,
  allowedDrillBlockIds: IndustrialTargetSchema.shape.allowedDrillBlockIds,
  windowMode: z.enum(["exact", "frame"]).optional(),
}).strict();
const fixedCore = rawCore.extend({ targetRate: IndustrialTargetRateSchema });
const factoryFeed = z.object({
  purpose: z.literal("factory"),
  industrialRequest: IndustrialDemandRequestSchema,
  demandId: text,
  consumerIndex: z.number().int().safe().nonnegative(),
  seedTile,
}).strict();

export type WholeClusterRequest = z.infer<typeof rawCore> & { targetRate?: never };
export type MiningObjectiveRequest = WholeClusterRequest | z.infer<typeof fixedCore> | z.infer<typeof factoryFeed>;
export const WholeClusterRequestSchema: z.ZodType<WholeClusterRequest, z.ZodTypeDef, unknown> = miningDataSchema(rawCore);
export const MiningObjectiveRequestSchema: z.ZodType<MiningObjectiveRequest, z.ZodTypeDef, unknown> =
  miningDataSchema(z.union([rawCore, fixedCore, factoryFeed]));

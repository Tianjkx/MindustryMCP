import { normalizeCraftTimeSeconds } from "@mindustrymcp/planning-core";
import type {
  ProductionQuantity,
  ProductionRecipe,
  ProductionResourceType,
} from "../cmp/productionDemand.js";
import { IndustrialFuelChecksSchema, type IndustrialBlock } from "./industrialContracts.js";

export type KnowledgeSource = "tmi-3.3" | "vanilla-v8";
export type KnowledgeRecipeStatus = "verified" | "conditional" | "unknown" | string;
export type KnowledgeResourceType = "item" | "liquid" | "power" | "heat" | "unit" | "block" | "unknown" | string;
export type KnowledgeOutputMode = "co_product" | "exclusive" | "probabilistic" | "unknown" | string;

export interface KnowledgeQuantityProjection {
  resourceId: string | null;
  type: KnowledgeResourceType;
  value: number | null;
  unit: string | null;
  basis: string | null;
  role: string | null;
  outputMode: KnowledgeOutputMode | null;
  weight: number | null;
  probability: number | null;
  exclusiveGroup: string | null;
  optional: boolean | null;
}

export interface KnowledgeCraftTimeProjection {
  value: number | null;
  unit: string | null;
  basis: string | null;
}

export interface KnowledgeRecipeProjection {
  id: string;
  source: KnowledgeSource;
  producer: string | null;
  producerClass: string | null;
  status: KnowledgeRecipeStatus | null;
  conditions: string[];
  metadata: Record<string, unknown>;
  craftTime: KnowledgeCraftTimeProjection | null;
  craftTimeSeconds: number | null;
  normalizedCraftTimeSeconds: number | null;
  outputs: KnowledgeQuantityProjection[];
  inputs: KnowledgeQuantityProjection[];
  buildCost: KnowledgeQuantityProjection[];
  utilityRequirements: KnowledgeQuantityProjection[];
}

export interface KnowledgeProjection {
  source: KnowledgeSource;
  resourceId: string | null;
  planetScope: string | null;
  recipes: KnowledgeRecipeProjection[];
}

export type KnowledgeProjectionErrorCode =
  | "INVALID_RESPONSE"
  | "MISSING_SOURCE"
  | "UNSUPPORTED_SOURCE"
  | "MISSING_PRODUCERS"
  | "MIXED_SOURCE"
  | "INVALID_RECIPE";

export class KnowledgeProjectionError extends Error {
  readonly code: KnowledgeProjectionErrorCode;

  constructor(code: KnowledgeProjectionErrorCode, message: string) {
    super(message);
    this.name = "KnowledgeProjectionError";
    this.code = code;
  }
}

/** 仅使用知识响应外层 capabilities.source 建立单源、只读配方投影。 */
export function projectKnowledgeResponse(response: unknown): KnowledgeProjection {
  if (!isRecord(response)) {
    throw new KnowledgeProjectionError("INVALID_RESPONSE", "知识响应必须是对象。");
  }
  const capabilities = response.capabilities;
  if (!isRecord(capabilities) || typeof capabilities.source !== "string" || capabilities.source.length === 0) {
    throw new KnowledgeProjectionError("MISSING_SOURCE", "知识响应缺少 capabilities.source，不能推断配方来源。");
  }
  if (capabilities.source !== "tmi-3.3" && capabilities.source !== "vanilla-v8") {
    throw new KnowledgeProjectionError("UNSUPPORTED_SOURCE", `不支持知识来源 ${capabilities.source}。`);
  }
  if (!Array.isArray(response.producers)) {
    throw new KnowledgeProjectionError("MISSING_PRODUCERS", "知识响应必须提供 producers 数组。");
  }

  const source = capabilities.source;
  const recipes = response.producers.map((recipe, index) => projectRecipe(recipe, index, source));
  const resourceId = isRecord(response.resource) && typeof response.resource.id === "string"
    ? response.resource.id
    : null;
  const planetScope = typeof response.planetScope === "string" ? response.planetScope : null;
  return { source, resourceId, planetScope, recipes };
}

/** 转为生产需求求解器输入；buildCost 保持独立，不成为运行 inputs。 */
export function toProductionRecipes(projection: KnowledgeProjection): ProductionRecipe[] {
  return projection.recipes.map((recipe) => ({
    id: recipe.id,
    producer: recipe.producer,
    producerClass: recipe.producerClass,
    status: recipe.status === "verified" || recipe.status === "conditional" || recipe.status === "unknown"
      ? recipe.status
      : "unknown",
    conditions: recipe.conditions,
    metadata: recipe.metadata,
    craftTime: recipe.craftTime,
    craftTimeSeconds: recipe.craftTimeSeconds,
    normalizedCraftTimeSeconds: recipe.normalizedCraftTimeSeconds,
    inputs: recipe.inputs.map(toProductionQuantity),
    outputs: recipe.outputs.map(toProductionQuantity),
  }));
}

const pilotRecipes = {
  "graphite-press": { output: "item:graphite", inputs: ["item:coal"] },
  "silicon-smelter": { output: "item:silicon", inputs: ["item:coal", "item:sand", "power:electricity"] },
  "combustion-generator": { output: "power:electricity", inputs: [] },
} as const;

/** 原版元数据的 tick 数以十进制字符串序列化，不接受带单位的拼接文本。 */
function nativeTicks(value: unknown): number {
  const ticks = typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
  if (typeof ticks !== "number" || !Number.isFinite(ticks) || ticks <= 0) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", "原生配方缺少正数 tick 周期");
  }
  return ticks;
}

/** 只选择指定基础设备。动态燃料的数量由同快照的独立证据给出，不能从时长推断。 */
export function projectIndustrialRecipe(response: unknown, blockId: IndustrialBlock) {
  const expected = pilotRecipes[blockId];
  const generator = blockId === "combustion-generator";
  const invalid = (field: string): never => {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `${blockId} 的 ${field} 不满足原生工业配方约束`);
  };
  if (!isRecord(response) || !Array.isArray(response.producers)) return invalid("producers");
  const recipeId = `block:${blockId}/${generator ? "generate-power" : "craft"}`;
  // 同一资源的其它原生生产者可以并列。先查混源与身份冲突，再选择本样板的设备。
  if ((isRecord(response.capabilities) && response.capabilities.provider !== undefined
    && response.capabilities.provider !== response.capabilities.source)
    || response.producers.some((r) => isRecord(r) && isRecord(r.metadata) && r.metadata.source === "tmi-3.3")) {
    throw new KnowledgeProjectionError("MIXED_SOURCE", `${blockId} 需要单一原版知识来源`);
  }
  const selected = response.producers.filter((r) => isRecord(r)
    && (r.producer === blockId || r.id === recipeId || (isRecord(r.metadata) && r.metadata.block === blockId)));
  if (selected.length !== 1 || !Array.isArray(selected[0].conditions)
    || !selected[0].conditions.every((c: unknown) => typeof c === "string" && c.trim())) return invalid("唯一配方与条件");
  const projection = projectKnowledgeResponse({ ...response, producers: selected });
  const [recipe] = projection.recipes;
  const { metadata, inputs, outputs, buildCost, craftTime } = recipe;
  if (projection.source !== "vanilla-v8" || projection.resourceId !== expected.output
    || (projection.planetScope !== "serpulo" && projection.planetScope !== "all")
    || typeof metadata.planetScope !== "string" || !metadata.planetScope.split(",").includes("serpulo")
    || recipe.producer !== blockId || metadata.block !== blockId || recipe.id !== recipeId
    || metadata.source !== (generator ? "consumeGenerator" : "recipe")) return invalid("来源、产物或星球");

  if ([...inputs, ...outputs, ...buildCost].some((q) =>
    q.optional !== false || q.probability !== null || q.weight !== null || q.exclusiveGroup !== null
    || q.outputMode !== (q.role === null ? "co_product" : null))) return invalid("非确定数量");
  function checkQuantity(q: KnowledgeQuantityProjection, id: string, role: string | null): void {
    const power = id === "power:electricity";
    const validUnit = q.basis === "perSecond"
      ? (power ? ["power/second", "power/s"] : ["item/second", "item/s"]).includes(q.unit ?? "")
      : !power && q.basis === "perCraft" && q.unit === "item" && Number.isSafeInteger(q.value);
    if (!validUnit || q.type !== (power ? "power" : "item") || q.resourceId !== id
      || (q.value === null ? !generator : q.value <= 0) || q.role !== role) invalid(id);
  }
  if (outputs.length !== 1) return invalid("outputs");
  checkQuantity(outputs[0], expected.output, null);
  if (!buildCost.length || new Set(buildCost.map((q) => q.resourceId)).size !== buildCost.length
    || buildCost.some((q) => !/^item:[^\s:]+$/.test(q.resourceId ?? "") || q.type !== "item"
      || q.role !== "build_cost" || q.unit !== "item" || q.basis !== "perStructure"
      || q.value === null || !Number.isSafeInteger(q.value) || q.value <= 0)) return invalid("buildCost");

  let cycleTicks: number;
  if (generator) {
    // 直接检查原始字段，防止缺失或类型错误的 resourceId 被通用投影归一为 null。
    if (recipe.status !== "conditional" || !recipe.conditions.length
      || !IndustrialFuelChecksSchema.safeParse(selected[0].inputs).success
      || craftTime !== null || recipe.craftTimeSeconds !== null) return invalid("动态燃料");
    cycleTicks = nativeTicks(metadata.itemDurationTicks);
    // 160.9 的 getDisplayedPowerProduction() 被标作每秒值。仅清空工业投影中的歧义值，
    // 原始回包保持不变，额定功率另由同快照的 powerProduction 证明。
    outputs[0].value = null;
  } else {
    if (recipe.status !== "verified" || recipe.conditions.length || inputs.length !== expected.inputs.length
      || new Set(inputs.map((q) => q.resourceId)).size !== inputs.length) return invalid("状态或用料");
    for (const id of expected.inputs) {
      const input = inputs.find((q) => q.resourceId === id);
      if (!input) return invalid(id);
      checkQuantity(input, id, "recipe_input");
    }
    if (craftTime?.unit !== "ticks" || craftTime.basis !== "perCraft") return invalid("craftTime");
    cycleTicks = nativeTicks(craftTime.value);
    if (nativeTicks(metadata.craftTimeTicks) !== cycleTicks
      || (metadata.craftTimeUnit !== undefined && metadata.craftTimeUnit !== "ticks")
      || (metadata.craftTimeBasis !== undefined && metadata.craftTimeBasis !== "perCraft")
      || recipe.craftTimeSeconds !== normalizeCraftTimeSeconds(craftTime)) return invalid("周期不一致");
  }
  return { recipe, cycleTicks, production: toProductionRecipes(projection)[0] };
}

function projectRecipe(value: unknown, index: number, source: KnowledgeSource): KnowledgeRecipeProjection {
  if (!isRecord(value) || typeof value.id !== "string" || value.id.length === 0) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `producers[${index}] 缺少非空 id。`);
  }
  if (!Array.isArray(value.inputs) || !Array.isArray(value.outputs) || !Array.isArray(value.buildCost)) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `配方 ${value.id} 必须分别提供 inputs、outputs 与 buildCost 数组。`);
  }

  const metadata = isRecord(value.metadata) ? { ...value.metadata } : {};
  const recipeSource = metadata.source;
  // 原版提供器在内层用 source 标记提取方式。只识别能与原生方块、配方 ID 互证的标记。
  const nativeKind = source === "vanilla-v8" && typeof value.producer === "string"
    && value.producer === metadata.block
    && ((recipeSource === "recipe" && value.id === `block:${value.producer}/craft`)
      || (recipeSource === "consumeGenerator" && value.id === `block:${value.producer}/generate-power`));
  if (!nativeKind && recipeSource !== undefined && recipeSource !== null && recipeSource !== source) {
    throw new KnowledgeProjectionError(
      "MIXED_SOURCE",
      `配方 ${value.id} 的 metadata.source=${String(recipeSource)} 与 capabilities.source=${source} 不一致。`,
    );
  }
  if (source === "tmi-3.3" && recipeSource !== source) {
    throw new KnowledgeProjectionError(
      "MIXED_SOURCE",
      `TMI 响应中的配方 ${value.id} 缺少一致的 metadata.source 标记。`,
    );
  }

  const craftTime = projectCraftTime(value.craftTime, value.id);
  const craftTimeSeconds = nullableFiniteNumber(value.craftTimeSeconds, `配方 ${value.id} craftTimeSeconds`);
  const inputs = value.inputs.map((quantity, quantityIndex) =>
    projectQuantity(quantity, `配方 ${value.id} inputs[${quantityIndex}]`));
  return {
    id: value.id,
    source,
    producer: nullableString(value.producer),
    producerClass: nullableString(value.producerClass),
    status: nullableString(value.status),
    conditions: stringArray(value.conditions),
    metadata,
    craftTime,
    craftTimeSeconds,
    normalizedCraftTimeSeconds: normalizeCraftTimeSeconds(craftTime, craftTimeSeconds),
    outputs: value.outputs.map((quantity, quantityIndex) =>
      projectQuantity(quantity, `配方 ${value.id} outputs[${quantityIndex}]`)),
    inputs,
    buildCost: value.buildCost.map((quantity, quantityIndex) =>
      projectQuantity(quantity, `配方 ${value.id} buildCost[${quantityIndex}]`)),
    utilityRequirements: inputs.filter((quantity) => quantity.type === "power" || quantity.type === "heat"),
  };
}

function projectCraftTime(value: unknown, label: string): KnowledgeCraftTimeProjection | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `${label} craftTime 必须是对象或 null。`);
  }
  return {
    value: nullableFiniteNumber(value.value, `${label} craftTime.value`),
    unit: nullableString(value.unit),
    basis: nullableString(value.basis),
  };
}

function projectQuantity(value: unknown, label: string): KnowledgeQuantityProjection {
  if (!isRecord(value)) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `${label} 必须是对象。`);
  }
  const optional = value.optional === undefined || value.optional === null
    ? null
    : typeof value.optional === "boolean" ? value.optional : null;
  if (value.optional !== undefined && value.optional !== null && typeof value.optional !== "boolean") {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `${label} optional 必须是 boolean 或 null。`);
  }
  return {
    resourceId: nullableString(value.resourceId),
    type: typeof value.type === "string" ? value.type : "unknown",
    value: nullableFiniteNumber(value.value, `${label} value`),
    unit: nullableString(value.unit),
    basis: nullableString(value.basis),
    role: nullableString(value.role),
    outputMode: nullableString(value.outputMode),
    weight: nullableFiniteNumber(value.weight, `${label} weight`),
    probability: nullableFiniteNumber(value.probability, `${label} probability`),
    exclusiveGroup: nullableString(value.exclusiveGroup),
    optional,
  };
}

function toProductionQuantity(quantity: KnowledgeQuantityProjection): ProductionQuantity {
  return {
    resourceId: quantity.resourceId,
    type: productionResourceType(quantity.type),
    value: quantity.value,
    basis: quantity.basis === "perCraft" || quantity.basis === "perSecond" ? quantity.basis : null,
    unit: quantity.unit,
    role: quantity.role,
    optional: quantity.optional,
    outputMode: quantity.outputMode,
    weight: quantity.weight,
    probability: quantity.probability,
    exclusiveGroup: quantity.exclusiveGroup,
  };
}

function productionResourceType(value: string): ProductionResourceType {
  switch (value) {
    case "item":
    case "liquid":
    case "power":
    case "heat":
    case "unit":
    case "block":
    case "unknown":
      return value;
    default:
      return "unknown";
  }
}

function nullableFiniteNumber(value: unknown, label: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `${label} 必须是有限数或 null。`);
  }
  return value;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

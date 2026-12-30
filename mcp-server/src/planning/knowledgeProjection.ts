import { normalizeCraftTimeSeconds } from "@mindustrymcp/planning-core";
import type {
  ProductionQuantity,
  ProductionRecipe,
  ProductionResourceType,
} from "../cmp/productionDemand.js";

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

function projectRecipe(value: unknown, index: number, source: KnowledgeSource): KnowledgeRecipeProjection {
  if (!isRecord(value) || typeof value.id !== "string" || value.id.length === 0) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `producers[${index}] 缺少非空 id。`);
  }
  if (!Array.isArray(value.inputs) || !Array.isArray(value.outputs) || !Array.isArray(value.buildCost)) {
    throw new KnowledgeProjectionError("INVALID_RECIPE", `配方 ${value.id} 必须分别提供 inputs、outputs 与 buildCost 数组。`);
  }

  const metadata = isRecord(value.metadata) ? { ...value.metadata } : {};
  const recipeSource = metadata.source;
  if (recipeSource !== undefined && recipeSource !== null && recipeSource !== source) {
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

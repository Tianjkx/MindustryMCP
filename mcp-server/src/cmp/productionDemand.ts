import { normalizeCraftTimeSeconds, normalizeRateSpec } from "@mindustrymcp/planning-core";

/** KNW 资源数量的速率基准；配方的建造成本不属于运行输入。 */
export type ProductionQuantityBasis = "perCraft" | "perSecond";

/** KNW 已知资源类型；目标资源只接受物品和液体。 */
export type ProductionResourceType = "item" | "liquid" | "power" | "heat" | "unit" | "block" | "unknown";

/** 求解中可以明确区分的结果状态。 */
export type ProductionDemandStatus = "ok" | "unknown" | "cycle" | "truncated";

/** 与 KNW Recipe.Quantity 对齐的运行数量字段。 */
export interface ProductionQuantity {
  resourceId: string | null;
  type: ProductionResourceType;
  value: number | null;
  basis: ProductionQuantityBasis | null;
  unit?: string | null;
  role?: string | null;
  optional?: boolean | null;
  outputMode?: string | null;
  weight?: number | null;
  probability?: number | null;
  exclusiveGroup?: string | null;
}

/** 供求解器使用的 KNW 配方投影；craftTimeSeconds 的单位是秒/次。 */
export interface ProductionRecipe {
  id: string;
  producer?: string | null;
  producerClass?: string | null;
  craftTimeSeconds: number | null;
  craftTime?: { value: number | null; unit: string | null; basis: string | null } | null;
  normalizedCraftTimeSeconds?: number | null;
  status?: "verified" | "conditional" | "unknown" | null;
  conditions?: readonly string[];
  metadata?: Readonly<Record<string, unknown>>;
  inputs: readonly ProductionQuantity[];
  outputs: readonly ProductionQuantity[];
}

/** 单条输入在小数工厂数与向上取整工厂数下的速率需求。 */
export interface ProductionInputDemand {
  resourceId: string | null;
  type: ProductionResourceType;
  basis: ProductionQuantityBasis | null;
  perFactoryPerSecond: number | null;
  idealRequiredPerSecond: number | null;
  requiredPerSecond: number | null;
  upstream: ProductionDemandNode | null;
  reason: string | null;
}

/** 一个资源节点在当前分支中选用的单一配方。 */
export interface ProductionDemandNode {
  resourceId: string;
  requiredPerSecond: number | null;
  status: ProductionDemandStatus;
  recipeId: string | null;
  producer: string | null;
  outputPerFactoryPerSecond: number | null;
  factoryCount: number | null;
  ceilCount: number | null;
  producedPerSecond: number | null;
  inputs: ProductionInputDemand[];
  reason: string | null;
}

/** 一个确定的替代配方组合；每个输入最多展开一条上游路径。 */
export interface ProductionDemandBranch {
  id: string;
  status: ProductionDemandStatus;
  root: ProductionDemandNode;
}

/** 需要额外核查供给或理论余量的节点。 */
export interface ProductionPotentialBottleneck {
  branchId: string;
  path: string[];
  resourceId: string;
  recipeId: string | null;
  status: ProductionDemandStatus;
  reason: string;
}

export interface ProductionDemandInput {
  targetResourceId: string;
  targetPerSecond: number;
  recipes: readonly ProductionRecipe[];
  maxDepth?: number;
  maxBranches?: number;
}

export interface ProductionDemandResult {
  targetResourceId: string;
  targetPerSecond: number;
  status: ProductionDemandStatus;
  maxDepth: number;
  maxBranches: number;
  branchLimitReached: boolean;
  reasons: string[];
  branches: ProductionDemandBranch[];
  potentialBottlenecks: ProductionPotentialBottleneck[];
}

export type ProductionMultiTargetStatus = ProductionDemandStatus
  | "conditional"
  | "probabilistic"
  | "exclusive";

export type ProductionDemandReasonCode =
  | "UNKNOWN_PRODUCER"
  | "UNKNOWN_RATE"
  | "UNKNOWN_RECIPE_STATUS"
  | "CONDITIONAL_RECIPE"
  | "OPTIONAL_INPUT_CONDITION"
  | "PROBABILISTIC_OUTPUT"
  | "EXCLUSIVE_OUTPUT"
  | "UNKNOWN_OUTPUT_MODE"
  | "INVALID_RESOURCE_TYPE"
  | "SHARED_RECIPE_CONFLICT"
  | "CYCLE_DETECTED"
  | "DEPTH_LIMIT_REACHED"
  | "BRANCH_LIMIT_REACHED"
  | "NUMERIC_OVERFLOW"
  | "UTILITY_RATE_UNKNOWN";

export interface ProductionDemandIssue {
  code: ProductionDemandReasonCode;
  status: ProductionMultiTargetStatus;
  targetIds: string[];
  resourceId: string;
  recipeId: string | null;
  path: string[];
  reason: string;
}

export interface ProductionMultiTargetInput {
  targets: readonly { id?: string; resourceId: string; targetPerSecond: number }[];
  recipes: readonly ProductionRecipe[];
  maxDepth?: number;
  maxBranches?: number;
}

export interface ProductionTargetBranchRoot {
  targetId: string;
  resourceId: string;
  targetPerSecond: number;
  targetBranchId: string;
  root: ProductionDemandNode;
}

export interface ProductionResourceDemandSummary {
  resourceId: string;
  type: ProductionResourceType;
  targetIds: string[];
  requiredPerSecond: number | null;
  recipeId: string | null;
  outputPerFactoryPerSecond: number | null;
  factoryCount: number | null;
  ceilCount: number | null;
  producedPerSecond: number | null;
  status: ProductionMultiTargetStatus;
  reasonCodes: ProductionDemandReasonCode[];
}

export interface ProductionUtilityDemandSummary {
  resourceId: string | null;
  type: "power" | "heat";
  targetIds: string[];
  requiredPerSecond: number | null;
  optional: boolean | null;
  status: ProductionMultiTargetStatus;
  reasonCodes: ProductionDemandReasonCode[];
}

export interface ProductionMultiTargetBranch {
  id: string;
  status: ProductionMultiTargetStatus;
  roots: ProductionTargetBranchRoot[];
  resources: ProductionResourceDemandSummary[];
  utilities: ProductionUtilityDemandSummary[];
  issues: ProductionDemandIssue[];
}

export interface ProductionMultiTargetResult {
  status: ProductionMultiTargetStatus;
  maxDepth: number;
  maxBranches: number;
  branchLimitReached: boolean;
  targets: Array<{
    id: string;
    resourceId: string;
    targetPerSecond: number;
    status: ProductionMultiTargetStatus;
    recipeBranches: number;
  }>;
  branches: ProductionMultiTargetBranch[];
  issues: ProductionDemandIssue[];
}

const DEFAULT_MAX_DEPTH = 16;
const DEFAULT_MAX_BRANCHES = 64;
const HARD_MAX_DEPTH = 64;
const HARD_MAX_BRANCHES = 512;
const COUNT_EPSILON_MULTIPLIER = 4;

interface RateResult {
  rate: number | null;
  reason: string | null;
}

interface PreparedInput {
  quantity: ProductionQuantity;
  perFactoryPerSecond: number | null;
  idealRequiredPerSecond: number | null;
  requiredPerSecond: number | null;
  reason: string | null;
}

/**
 * 为同一配方生成指定速度下的求解输入。每次用量不变，周期缩短；已按秒给出的量只缩放一次。
 * 原生时间与配方来源仍保留在调用方的知识投影，旧求解入口不隐式套用任何倍率。
 */
export function productionRecipeAtTimeScale(recipe: ProductionRecipe, timeScale: number): ProductionRecipe {
  if (!Number.isFinite(timeScale) || timeScale <= 0) throw new RangeError("timeScale 必须是有限正数");
  const seconds = recipeDurationSeconds(recipe);
  const duration = seconds === null ? null : seconds / timeScale;
  if (duration !== null && (!Number.isFinite(duration) || duration <= 0)) {
    throw new RangeError(`${recipe.id} 缩放后的周期超出范围`);
  }
  const scale = (quantity: ProductionQuantity): ProductionQuantity => {
    if (quantity.basis !== "perSecond" || quantity.value === null) return { ...quantity };
    const value = finiteProduct(quantity.value, timeScale);
    if (value === null || (quantity.value > 0 && value === 0)) {
      throw new RangeError(`${recipe.id} 缩放后的速率超出范围`);
    }
    return { ...quantity, value };
  };
  return {
    ...recipe, craftTime: null, craftTimeSeconds: duration, normalizedCraftTimeSeconds: duration,
    inputs: recipe.inputs.map(scale), outputs: recipe.outputs.map(scale),
  };
}

/**
 * 根据 KNW 配方图计算稳定、只读的生产需求分支。
 * 同一资源的每个直接配方都会展开；perCraft 需 craftTimeSeconds，perSecond 可直接使用。
 */
export function computeProductionDemand(input: ProductionDemandInput): ProductionDemandResult {
  validateInput(input);

  const maxDepth = input.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxBranches = input.maxBranches ?? DEFAULT_MAX_BRANCHES;
  const producers = indexProducers(input.recipes);
  const generated = enumerateNodeOptions(
    input.targetResourceId,
    input.targetPerSecond,
    0,
    [],
    maxDepth,
    producers,
  );
  const branches: ProductionDemandBranch[] = [];
  let branchLimitReached = false;

  for (const root of generated) {
    if (branches.length >= maxBranches) {
      branchLimitReached = true;
      break;
    }
    branches.push({
      id: `branch-${String(branches.length + 1).padStart(3, "0")}`,
      status: summarizeNodeStatus(root),
      root,
    });
  }

  const reasons = new Set<string>();
  if (branchLimitReached) {
    reasons.add(`分支数量超过上限 ${maxBranches}；结果只包含稳定排序后的前 ${maxBranches} 个分支。`);
  }
  for (const branch of branches) collectNodeReasons(branch.root, reasons);

  const potentialBottlenecks: ProductionPotentialBottleneck[] = [];
  for (const branch of branches) {
    collectBottlenecks(branch.id, branch.root, [], potentialBottlenecks);
  }
  potentialBottlenecks.sort(compareBottlenecks);

  return {
    targetResourceId: input.targetResourceId,
    targetPerSecond: input.targetPerSecond,
    status: branchLimitReached ? "truncated" : summarizeBranchStatus(branches),
    maxDepth,
    maxBranches,
    branchLimitReached,
    reasons: [...reasons].sort(compareText),
    branches,
    potentialBottlenecks,
  };
}

/** 对多项目标枚举稳定的配方组合，并在每个组合内合并共享上游需求。 */
export function computeMultiTargetProductionDemand(input: ProductionMultiTargetInput): ProductionMultiTargetResult {
  if (input === null || typeof input !== "object" || !Array.isArray(input.targets) || input.targets.length === 0) {
    throw new TypeError("targets 必须是非空目标数组");
  }
  const maxDepth = input.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxBranches = input.maxBranches ?? DEFAULT_MAX_BRANCHES;
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > HARD_MAX_DEPTH) {
    throw new RangeError(`maxDepth 必须是 0..${HARD_MAX_DEPTH} 的整数`);
  }
  if (!Number.isInteger(maxBranches) || maxBranches < 1 || maxBranches > HARD_MAX_BRANCHES) {
    throw new RangeError(`maxBranches 必须是 1..${HARD_MAX_BRANCHES} 的整数`);
  }

  const targetIds = new Set<string>();
  const normalizedTargets = input.targets.map((target, index) => {
    if (target === null || typeof target !== "object" || !isSupportedResourceId(target.resourceId)) {
      throw new TypeError(`targets[${index}].resourceId 必须使用 item: 或 liquid: 前缀`);
    }
    if (!Number.isFinite(target.targetPerSecond) || target.targetPerSecond <= 0) {
      throw new RangeError(`targets[${index}].targetPerSecond 必须是有限正数`);
    }
    const id = target.id ?? `target-${String(index + 1).padStart(3, "0")}`;
    if (typeof id !== "string" || id.length === 0 || targetIds.has(id)) {
      throw new TypeError(`目标 id 必须非空且唯一：${String(id)}`);
    }
    targetIds.add(id);
    return { id, resourceId: target.resourceId, targetPerSecond: target.targetPerSecond };
  });

  const targetCalculations = normalizedTargets.map((target) => ({
    target,
    result: computeProductionDemand({
      targetResourceId: target.resourceId,
      targetPerSecond: target.targetPerSecond,
      recipes: input.recipes,
      maxDepth,
      maxBranches,
    }),
  }));

  const combinations: ProductionTargetBranchRoot[][] = [];
  let branchLimitReached = targetCalculations.some(({ result }) => result.branchLimitReached);
  let combinationLimitReached = false;
  const selected: ProductionTargetBranchRoot[] = [];
  function collectCombinations(index: number): void {
    if (index >= targetCalculations.length) {
      if (combinations.length >= maxBranches) {
        combinationLimitReached = true;
        return;
      }
      combinations.push([...selected]);
      return;
    }
    const { target, result } = targetCalculations[index];
    for (const branch of result.branches) {
      selected.push({
        targetId: target.id,
        resourceId: target.resourceId,
        targetPerSecond: target.targetPerSecond,
        targetBranchId: branch.id,
        root: branch.root,
      });
      collectCombinations(index + 1);
      selected.pop();
      if (combinationLimitReached) return;
    }
  }
  collectCombinations(0);
  branchLimitReached ||= combinationLimitReached;

  const recipesById = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const branches = combinations.map((roots, index) => aggregateSelectedRoutes(
    `multi-${String(index + 1).padStart(3, "0")}`,
    roots,
    recipesById,
  ));
  const issuesByKey = new Map<string, ProductionDemandIssue>();
  for (const branch of branches) {
    for (const issue of branch.issues) issuesByKey.set(issueKey(issue), issue);
  }
  if (combinationLimitReached) {
    const issue: ProductionDemandIssue = {
      code: "BRANCH_LIMIT_REACHED",
      status: "truncated",
      targetIds: normalizedTargets.map((target) => target.id),
      resourceId: "multi-target",
      recipeId: null,
      path: [],
      reason: `多目标配方组合超过上限 ${maxBranches}；只返回稳定排序后的前 ${maxBranches} 个组合。`,
    };
    issuesByKey.set(issueKey(issue), issue);
  }
  for (const { target, result } of targetCalculations) {
    if (!result.branchLimitReached) continue;
    const issue: ProductionDemandIssue = {
      code: "BRANCH_LIMIT_REACHED",
      status: "truncated",
      targetIds: [target.id],
      resourceId: target.resourceId,
      recipeId: null,
      path: [target.resourceId],
      reason: `目标 ${target.id} 的配方分支超过上限 ${maxBranches}；只返回稳定排序后的前 ${maxBranches} 个分支。`,
    };
    issuesByKey.set(issueKey(issue), issue);
  }

  let status: ProductionMultiTargetStatus = "ok";
  for (const branch of branches) status = combineMultiStatus(status, branch.status);
  if (branchLimitReached) status = combineMultiStatus(status, "truncated");
  return {
    status,
    maxDepth,
    maxBranches,
    branchLimitReached,
    targets: targetCalculations.map(({ target, result }) => ({
      id: target.id,
      resourceId: target.resourceId,
      targetPerSecond: target.targetPerSecond,
      status: result.branchLimitReached
        ? combineMultiStatus(summarizeMultiBranches(result.branches), "truncated")
        : summarizeMultiBranches(result.branches),
      recipeBranches: result.branches.length,
    })),
    branches,
    issues: [...issuesByKey.values()].sort(compareIssues),
  };
}

function validateInput(input: ProductionDemandInput): void {
  if (input === null || typeof input !== "object") {
    throw new TypeError("input 必须是对象");
  }
  if (!isSupportedResourceId(input.targetResourceId)) {
    throw new TypeError("targetResourceId 必须使用 item: 或 liquid: 前缀");
  }
  if (!Number.isFinite(input.targetPerSecond) || input.targetPerSecond <= 0) {
    throw new RangeError("targetPerSecond 必须是有限正数");
  }
  if (!Array.isArray(input.recipes)) {
    throw new TypeError("recipes 必须是有界配方数组");
  }

  const maxDepth = input.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > HARD_MAX_DEPTH) {
    throw new RangeError(`maxDepth 必须是 0..${HARD_MAX_DEPTH} 的整数`);
  }
  const maxBranches = input.maxBranches ?? DEFAULT_MAX_BRANCHES;
  if (!Number.isInteger(maxBranches) || maxBranches < 1 || maxBranches > HARD_MAX_BRANCHES) {
    throw new RangeError(`maxBranches 必须是 1..${HARD_MAX_BRANCHES} 的整数`);
  }

  const ids = new Set<string>();
  for (const recipe of input.recipes) {
    if (recipe === null || typeof recipe !== "object" || typeof recipe.id !== "string" || recipe.id.length === 0) {
      throw new TypeError("每条配方都必须有非空 id");
    }
    if (ids.has(recipe.id)) {
      throw new TypeError(`配方 id 必须唯一：${recipe.id}`);
    }
    ids.add(recipe.id);
    if (!Array.isArray(recipe.inputs) || !Array.isArray(recipe.outputs)) {
      throw new TypeError(`配方 ${recipe.id} 必须提供 inputs 与 outputs 数组`);
    }
  }
}

function isSupportedResourceId(resourceId: unknown): resourceId is string {
  return typeof resourceId === "string"
    && resourceId.length > 0
    && (resourceId.startsWith("item:") || resourceId.startsWith("liquid:"));
}

function indexProducers(recipes: readonly ProductionRecipe[]): Map<string, ProductionRecipe[]> {
  const mutable = new Map<string, ProductionRecipe[]>();
  for (const recipe of recipes) {
    for (const output of recipe.outputs) {
      if (typeof output.resourceId !== "string" || output.resourceId.length === 0) continue;
      const candidates = mutable.get(output.resourceId) ?? [];
      if (!candidates.some((candidate) => candidate.id === recipe.id)) candidates.push(recipe);
      mutable.set(output.resourceId, candidates);
    }
  }

  for (const candidates of mutable.values()) {
    candidates.sort((left, right) => compareText(left.id, right.id));
  }
  return mutable;
}

function* enumerateNodeOptions(
  resourceId: string,
  requiredPerSecond: number | null,
  depth: number,
  ancestors: readonly string[],
  maxDepth: number,
  producers: ReadonlyMap<string, readonly ProductionRecipe[]>,
): IterableIterator<ProductionDemandNode> {
  if (depth > maxDepth) {
    yield emptyNode(resourceId, requiredPerSecond, "truncated", `达到最大上游深度 ${maxDepth}，后续依赖未展开。`);
    return;
  }
  if (ancestors.includes(resourceId)) {
    const cycle = [...ancestors, resourceId].join(" → ");
    yield emptyNode(resourceId, requiredPerSecond, "cycle", `检测到循环依赖：${cycle}`);
    return;
  }

  const candidates = producers.get(resourceId) ?? [];
  if (candidates.length === 0) {
    yield emptyNode(resourceId, requiredPerSecond, "unknown", `配方集合中没有 ${resourceId} 的生产路线；需求速率保留为外部供给要求。`);
    return;
  }

  for (const recipe of candidates) {
    const output = recipeOutputRate(recipe, resourceId);
    const recipeStatusReason = recipe.status === "verified" || recipe.status == null
      ? null
      : `KNW 配方状态为 ${recipe.status}，条件尚未核实。`;
    const ownReason = output.reason ?? recipeStatusReason;
    const rate = output.rate;
    const factoryCount = rate !== null && requiredPerSecond !== null ? requiredPerSecond / rate : null;
    const ceilCount = factoryCount === null ? null : ceilCountSafe(factoryCount);
    const producedPerSecond = rate !== null && ceilCount !== null ? finiteProduct(rate, ceilCount) : null;
    const baseStatus: ProductionDemandStatus = output.reason !== null || recipeStatusReason !== null
      || (rate !== null && requiredPerSecond !== null && (factoryCount === null || ceilCount === null || producedPerSecond === null))
      ? "unknown"
      : "ok";

    const preparedInputs = [...recipe.inputs]
      .map((quantity) => prepareInput(quantity, recipeDurationSeconds(recipe), factoryCount, ceilCount))
      .sort(comparePreparedInputs);
    const nextAncestors = [...ancestors, resourceId];

    function* expandInputs(index: number, expanded: ProductionInputDemand[]): IterableIterator<ProductionDemandNode> {
      if (index >= preparedInputs.length) {
        yield {
          resourceId,
          requiredPerSecond,
          status: baseStatus,
          recipeId: recipe.id,
          producer: recipe.producer ?? null,
          outputPerFactoryPerSecond: rate,
          factoryCount,
          ceilCount,
          producedPerSecond,
          inputs: expanded,
          reason: ownReason,
        };
        return;
      }

      const prepared = preparedInputs[index];
      const quantity = prepared.quantity;
      const canExpand = prepared.requiredPerSecond !== null && prepared.requiredPerSecond > 0;
      if (!canExpand) {
        const upstream = prepared.reason !== null
          ? emptyNode(
            quantity.resourceId ?? "unknown:resource",
            prepared.requiredPerSecond,
            "unknown",
            prepared.reason,
          )
          : null;
        yield* expandInputs(index + 1, [...expanded, toInputDemand(prepared, upstream)]);
        return;
      }

      if (quantity.resourceId === null || quantity.resourceId.length === 0) {
        const reason = "输入 resourceId 未知，无法继续展开上游配方。";
        const inputDemand = toInputDemand({ ...prepared, reason }, emptyNode("unknown:resource", prepared.requiredPerSecond, "unknown", reason));
        yield* expandInputs(index + 1, [...expanded, inputDemand]);
        return;
      }

      if (!isSupportedResourceId(quantity.resourceId)) {
        const reason = `输入 ${quantity.resourceId} 不是可递归求解的物品或液体资源。`;
        const upstream = emptyNode(quantity.resourceId, prepared.requiredPerSecond, "unknown", reason);
        yield* expandInputs(index + 1, [...expanded, toInputDemand({ ...prepared, reason }, upstream)]);
        return;
      }

      const expectedType = quantity.resourceId.startsWith("item:") ? "item" : "liquid";
      if (quantity.type !== expectedType) {
        const reason = `输入 ${quantity.resourceId} 的 type=${quantity.type} 与资源 ID 前缀不一致。`;
        const upstream = emptyNode(quantity.resourceId, prepared.requiredPerSecond, "unknown", reason);
        yield* expandInputs(index + 1, [...expanded, toInputDemand({ ...prepared, reason }, upstream)]);
        return;
      }

      for (const upstream of enumerateNodeOptions(
        quantity.resourceId,
        prepared.requiredPerSecond,
        depth + 1,
        nextAncestors,
        maxDepth,
        producers,
      )) {
        yield* expandInputs(index + 1, [...expanded, toInputDemand(prepared, upstream)]);
      }
    }

    yield* expandInputs(0, []);
  }
}

function recipeOutputRate(recipe: ProductionRecipe, targetResourceId: string): RateResult {
  const matching = recipe.outputs
    .filter((output) => output.resourceId === targetResourceId)
    .sort((left, right) => compareText(left.type, right.type)
      || compareText(left.basis ?? "", right.basis ?? "")
      || compareNullableNumber(left.value, right.value)
      || compareText(left.outputMode ?? "", right.outputMode ?? ""));
  if (matching.length === 0) {
    return { rate: null, reason: `配方 ${recipe.id} 未提供目标产物 ${targetResourceId}。` };
  }

  let total = 0;
  for (const output of matching) {
    if (output.outputMode !== "co_product") {
      return { rate: null, reason: `配方 ${recipe.id} 的 ${targetResourceId} 产物不是已核实的 co_product。` };
    }
    const expectedType = targetResourceId.startsWith("item:") ? "item" : "liquid";
    if (output.type !== expectedType) {
      return { rate: null, reason: `配方 ${recipe.id} 的目标产物 type=${output.type} 与资源 ID 前缀不一致。` };
    }
    const outputRate = quantityRate(output, recipeDurationSeconds(recipe), `配方 ${recipe.id} 的目标产物 ${targetResourceId}`);
    if (outputRate.rate === null) return outputRate;
    total += outputRate.rate;
  }

  if (!Number.isFinite(total) || total <= 0) {
    return { rate: null, reason: `配方 ${recipe.id} 的目标产出速率不是有限正数。` };
  }
  return { rate: total, reason: null };
}

function prepareInput(
  quantity: ProductionQuantity,
  craftTimeSeconds: number | null,
  factoryCount: number | null,
  ceilCount: number | null,
): PreparedInput {
  const description = `输入 ${quantity.resourceId ?? "(未知资源)"}`;
  const rate = quantityRate(quantity, craftTimeSeconds, description);
  if (rate.rate === null) {
    return {
      quantity,
      perFactoryPerSecond: null,
      idealRequiredPerSecond: null,
      requiredPerSecond: null,
      reason: rate.reason,
    };
  }
  if (rate.rate === 0) {
    return {
      quantity,
      perFactoryPerSecond: 0,
      idealRequiredPerSecond: 0,
      requiredPerSecond: 0,
      reason: null,
    };
  }

  const idealRequiredPerSecond = factoryCount === null ? null : finiteProduct(rate.rate, factoryCount);
  const requiredPerSecond = ceilCount === null ? null : finiteProduct(rate.rate, ceilCount);
  if (idealRequiredPerSecond === null || requiredPerSecond === null) {
    return {
      quantity,
      perFactoryPerSecond: rate.rate,
      idealRequiredPerSecond: null,
      requiredPerSecond: null,
      reason: "上游需求因工厂数未知或数值溢出而无法计算。",
    };
  }

  return {
    quantity,
    perFactoryPerSecond: rate.rate,
    idealRequiredPerSecond,
    requiredPerSecond,
    reason: null,
  };
}

function quantityRate(quantity: ProductionQuantity, craftTimeSeconds: number | null, label: string): RateResult {
  if (quantity.value === null || quantity.value === undefined) {
    return { rate: null, reason: `${label}数量为 null，需求速率未知。` };
  }
  if (!Number.isFinite(quantity.value) || quantity.value < 0) {
    return { rate: null, reason: `${label}数量不是有效的非负有限数。` };
  }
  if (quantity.basis === "perSecond") return { rate: quantity.value, reason: null };
  if (quantity.basis !== "perCraft") {
    return { rate: null, reason: `${label}缺少已知的 perCraft/perSecond 基准。` };
  }
  if (craftTimeSeconds === null || craftTimeSeconds === undefined) {
    return { rate: null, reason: `${label}按 perCraft 表达，但 craftTimeSeconds 为 null。` };
  }
  if (!Number.isFinite(craftTimeSeconds) || craftTimeSeconds <= 0) {
    return { rate: null, reason: `${label}的 craftTimeSeconds 不是有限正数。` };
  }
  const rate = normalizeRateSpec({
    value: quantity.value,
    unit: quantity.unit ?? null,
    basis: quantity.basis,
  }, craftTimeSeconds).value;
  if (rate === null) {
    return { rate: null, reason: `${label}换算后的每秒速率溢出。` };
  }
  return { rate, reason: null };
}

function recipeDurationSeconds(recipe: ProductionRecipe): number | null {
  const knownSeconds = recipe.craftTimeSeconds ?? recipe.normalizedCraftTimeSeconds ?? null;
  return normalizeCraftTimeSeconds(recipe.craftTime ?? null, knownSeconds);
}

function toInputDemand(prepared: PreparedInput, upstream: ProductionDemandNode | null): ProductionInputDemand {
  return {
    resourceId: prepared.quantity.resourceId,
    type: prepared.quantity.type,
    basis: prepared.quantity.basis,
    perFactoryPerSecond: prepared.perFactoryPerSecond,
    idealRequiredPerSecond: prepared.idealRequiredPerSecond,
    requiredPerSecond: prepared.requiredPerSecond,
    upstream,
    reason: prepared.reason,
  };
}

function emptyNode(
  resourceId: string,
  requiredPerSecond: number | null,
  status: ProductionDemandStatus,
  reason: string,
): ProductionDemandNode {
  return {
    resourceId,
    requiredPerSecond,
    status,
    recipeId: null,
    producer: null,
    outputPerFactoryPerSecond: null,
    factoryCount: null,
    ceilCount: null,
    producedPerSecond: null,
    inputs: [],
    reason,
  };
}

function ceilCountSafe(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  const tolerance = Number.EPSILON * Math.abs(value) * COUNT_EPSILON_MULTIPLIER;
  const count = Math.ceil(value - tolerance);
  return Number.isSafeInteger(count) ? count : null;
}

function finiteProduct(left: number, right: number): number | null {
  const product = left * right;
  return Number.isFinite(product) ? product : null;
}

function summarizeNodeStatus(node: ProductionDemandNode): ProductionDemandStatus {
  let result: ProductionDemandStatus = node.status;
  for (const input of node.inputs) {
    if (input.upstream === null) continue;
    const child = summarizeNodeStatus(input.upstream);
    result = combineStatus(result, child);
  }
  return result;
}

function summarizeBranchStatus(branches: readonly ProductionDemandBranch[]): ProductionDemandStatus {
  let result: ProductionDemandStatus = "ok";
  for (const branch of branches) result = combineStatus(result, branch.status);
  return result;
}

function combineStatus(left: ProductionDemandStatus, right: ProductionDemandStatus): ProductionDemandStatus {
  const priority: Record<ProductionDemandStatus, number> = {
    ok: 0,
    unknown: 1,
    cycle: 2,
    truncated: 3,
  };
  return priority[left] >= priority[right] ? left : right;
}

function collectNodeReasons(node: ProductionDemandNode, reasons: Set<string>): void {
  if (node.reason !== null) reasons.add(node.reason);
  for (const input of node.inputs) {
    if (input.reason !== null) reasons.add(input.reason);
    if (input.upstream !== null) collectNodeReasons(input.upstream, reasons);
  }
}

function collectBottlenecks(
  branchId: string,
  node: ProductionDemandNode,
  parentPath: readonly string[],
  output: ProductionPotentialBottleneck[],
): void {
  const path = [...parentPath, node.resourceId];
  if (node.status !== "ok" && node.reason !== null) {
    output.push({
      branchId,
      path,
      resourceId: node.resourceId,
      recipeId: node.recipeId,
      status: node.status,
      reason: node.reason,
    });
  } else if (
    node.status === "ok"
    && node.requiredPerSecond !== null
    && node.producedPerSecond !== null
    && Math.abs(node.producedPerSecond - node.requiredPerSecond) <= Math.max(1, node.requiredPerSecond) * 1e-12
  ) {
    output.push({
      branchId,
      path,
      resourceId: node.resourceId,
      recipeId: node.recipeId,
      status: "ok",
      reason: "整数工厂数的理论产能恰好等于需求速率，没有额外产能余量。",
    });
  }

  for (const input of node.inputs) {
    if (input.upstream !== null) collectBottlenecks(branchId, input.upstream, path, output);
  }
}

function comparePreparedInputs(left: PreparedInput, right: PreparedInput): number {
  return compareText(left.quantity.resourceId ?? "", right.quantity.resourceId ?? "")
    || compareText(left.quantity.type, right.quantity.type)
    || compareText(left.quantity.basis ?? "", right.quantity.basis ?? "")
    || compareNullableNumber(left.quantity.value, right.quantity.value)
    || compareText(left.reason ?? "", right.reason ?? "");
}

function compareBottlenecks(left: ProductionPotentialBottleneck, right: ProductionPotentialBottleneck): number {
  return compareText(left.branchId, right.branchId)
    || compareText(left.resourceId, right.resourceId)
    || compareText(left.recipeId ?? "", right.recipeId ?? "")
    || compareText(left.status, right.status)
    || compareText(left.path.join("\u0000"), right.path.join("\u0000"))
    || compareText(left.reason, right.reason);
}

function compareNullableNumber(left: number | null, right: number | null): number {
  if (left === right) return 0;
  if (left === null) return -1;
  if (right === null) return 1;
  return left < right ? -1 : 1;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function aggregateSelectedRoutes(
  id: string,
  roots: ProductionTargetBranchRoot[],
  recipesById: ReadonlyMap<string, ProductionRecipe>,
): ProductionMultiTargetBranch {
  const issuesByKey = new Map<string, ProductionDemandIssue>();
  const choices = new Map<string, Set<string>>();
  const directDemand = new Map<string, number | null>();
  const targetIdsByResource = new Map<string, Set<string>>();
  const utilityValues = new Map<string, {
    resourceId: string | null;
    type: "power" | "heat";
    requiredPerSecond: number | null;
    targetIds: Set<string>;
    optional: boolean | null;
    reasonCodes: Set<ProductionDemandReasonCode>;
  }>();

  const addIssue = (
    code: ProductionDemandReasonCode,
    status: ProductionMultiTargetStatus,
    targetIds: readonly string[],
    resourceId: string,
    recipeId: string | null,
    path: readonly string[],
    reason: string,
  ): void => {
    const issue: ProductionDemandIssue = {
      code,
      status,
      targetIds: [...new Set(targetIds)].sort(compareText),
      resourceId,
      recipeId,
      path: [...path],
      reason,
    };
    issuesByKey.set(issueKey(issue), issue);
  };

  function inspectNode(node: ProductionDemandNode, targetId: string, path: readonly string[]): void {
    const nextPath = [...path, node.resourceId];
    if (node.recipeId !== null) {
      const selected = choices.get(node.resourceId) ?? new Set<string>();
      selected.add(node.recipeId);
      choices.set(node.resourceId, selected);
    }
    if (node.status === "cycle") {
      addIssue("CYCLE_DETECTED", "cycle", [targetId], node.resourceId, node.recipeId, nextPath,
        node.reason ?? `资源 ${node.resourceId} 存在循环依赖。`);
    } else if (node.status === "truncated") {
      addIssue("DEPTH_LIMIT_REACHED", "truncated", [targetId], node.resourceId, node.recipeId, nextPath,
        node.reason ?? `资源 ${node.resourceId} 的上游路径达到深度上限。`);
    } else if (node.recipeId === null && node.status === "unknown") {
      addIssue("UNKNOWN_PRODUCER", "unknown", [targetId], node.resourceId, null, nextPath,
        node.reason ?? `没有已知的 ${node.resourceId} 生产路线。`);
    }

    const recipe = node.recipeId === null ? null : recipesById.get(node.recipeId) ?? null;
    if (recipe !== null) {
      if (recipe.status === "conditional" || (recipe.conditions?.length ?? 0) > 0) {
        addIssue("CONDITIONAL_RECIPE", "conditional", [targetId], node.resourceId, recipe.id, nextPath,
          recipe.conditions?.join("；") || `配方 ${recipe.id} 带有未核实条件。`);
      } else if (recipe.status === "unknown") {
        addIssue("UNKNOWN_RECIPE_STATUS", "unknown", [targetId], node.resourceId, recipe.id, nextPath,
          `配方 ${recipe.id} 的知识状态未知。`);
      }
      const outputCode = outputReasonCode(recipe, node.resourceId);
      if (outputCode !== null) {
        const outputStatus = outputCode === "PROBABILISTIC_OUTPUT" ? "probabilistic"
          : outputCode === "EXCLUSIVE_OUTPUT" ? "exclusive" : "unknown";
        addIssue(outputCode, outputStatus, [targetId], node.resourceId, recipe.id, nextPath,
          `配方 ${recipe.id} 的 ${node.resourceId} 输出语义不能作为确定共产品速率。`);
      }
    }

    for (const input of node.inputs) {
      if (input.type === "power" || input.type === "heat") continue;
      if (input.reason !== null) {
        addIssue("UNKNOWN_RATE", "unknown", [targetId], input.resourceId ?? node.resourceId, node.recipeId,
          [...nextPath, input.resourceId ?? "unknown:resource"], input.reason);
      }
      if (input.upstream !== null) inspectNode(input.upstream, targetId, nextPath);
    }
  }

  for (const root of roots) {
    addDemand(directDemand, root.resourceId, root.targetPerSecond);
    addTarget(targetIdsByResource, root.resourceId, root.targetId);
    inspectNode(root.root, root.targetId, []);
  }

  const adjacency = new Map<string, Set<string>>();
  const reachable = new Set<string>(roots.map((root) => root.resourceId));
  const pending = [...reachable].sort(compareText);
  for (let cursor = 0; cursor < pending.length; cursor += 1) {
    const resourceId = pending[cursor];
    const choice = choices.get(resourceId);
    if (choice === undefined || choice.size !== 1) continue;
    const recipeId = [...choice][0];
    const recipe = recipesById.get(recipeId);
    if (recipe === undefined) continue;
    const children = new Set<string>();
    for (const quantity of recipe.inputs) {
      if (quantity.type !== "item" && quantity.type !== "liquid") continue;
      if (quantity.resourceId === null || !isSupportedResourceId(quantity.resourceId)) continue;
      const expectedType = quantity.resourceId.startsWith("item:") ? "item" : "liquid";
      if (quantity.type !== expectedType) continue;
      const rate = quantityRate(quantity, recipeDurationSeconds(recipe), `输入 ${quantity.resourceId}`);
      if (rate.rate === 0) continue;
      children.add(quantity.resourceId);
      if (!reachable.has(quantity.resourceId)) {
        reachable.add(quantity.resourceId);
        pending.push(quantity.resourceId);
      }
    }
    adjacency.set(resourceId, children);
  }

  const indegree = new Map([...reachable].map((resourceId) => [resourceId, 0]));
  for (const children of adjacency.values()) {
    for (const child of children) indegree.set(child, (indegree.get(child) ?? 0) + 1);
  }
  const ready = [...reachable].filter((resourceId) => indegree.get(resourceId) === 0).sort(compareText);
  const ordered: string[] = [];
  while (ready.length > 0) {
    const resourceId = ready.shift() as string;
    ordered.push(resourceId);
    for (const child of [...(adjacency.get(resourceId) ?? [])].sort(compareText)) {
      const nextIndegree = (indegree.get(child) ?? 0) - 1;
      indegree.set(child, nextIndegree);
      if (nextIndegree === 0) {
        ready.push(child);
        ready.sort(compareText);
      }
    }
  }

  const summaries = new Map<string, ProductionResourceDemandSummary>();
  for (const resourceId of ordered) {
    const requiredPerSecond = directDemand.has(resourceId) ? directDemand.get(resourceId) ?? null : null;
    const targetIds = [...(targetIdsByResource.get(resourceId) ?? new Set<string>())].sort(compareText);
    const choice = choices.get(resourceId);
    let recipeId: string | null = choice?.size === 1 ? [...choice][0] : null;
    let recipe = recipeId === null ? undefined : recipesById.get(recipeId);
    let outputRate: number | null = null;
    let factoryCount: number | null = null;
    let ceilCount: number | null = null;
    let producedPerSecond: number | null = null;
    let resourceStatus: ProductionMultiTargetStatus = "ok";

    if (choice !== undefined && choice.size > 1) {
      resourceStatus = "unknown";
      addIssue("SHARED_RECIPE_CONFLICT", "unknown", targetIds, resourceId, null, [resourceId],
        `共享资源 ${resourceId} 在选定路线中使用多个互斥配方：${[...choice].sort(compareText).join(", ")}。`);
    } else if (recipe === undefined) {
      resourceStatus = "unknown";
      if (requiredPerSecond !== null && requiredPerSecond > 0) {
        addIssue("UNKNOWN_PRODUCER", "unknown", targetIds, resourceId, null, [resourceId],
          `配方集合中没有 ${resourceId} 的生产路线；合并需求仍保留为外部供给要求。`);
      }
    } else if (requiredPerSecond === null) {
      resourceStatus = "unknown";
      addIssue("UNKNOWN_RATE", "unknown", targetIds, resourceId, recipe.id, [resourceId],
        `共享资源 ${resourceId} 的合并需求速率未知。`);
    } else {
      const output = recipeOutputRate(recipe, resourceId);
      const outputCode = outputReasonCode(recipe, resourceId);
      if (output.rate === null) {
        resourceStatus = outputCode === "PROBABILISTIC_OUTPUT" ? "probabilistic"
          : outputCode === "EXCLUSIVE_OUTPUT" ? "exclusive" : "unknown";
        addIssue(outputCode ?? "UNKNOWN_RATE", resourceStatus, targetIds, resourceId, recipe.id, [resourceId],
          output.reason ?? `配方 ${recipe.id} 的输出速率未知。`);
      } else {
        outputRate = output.rate;
        factoryCount = requiredPerSecond / output.rate;
        ceilCount = ceilCountSafe(factoryCount);
        producedPerSecond = ceilCount === null ? null : finiteProduct(output.rate, ceilCount);
        if (ceilCount === null || producedPerSecond === null) {
          resourceStatus = "unknown";
          addIssue("NUMERIC_OVERFLOW", "unknown", targetIds, resourceId, recipe.id, [resourceId],
            `资源 ${resourceId} 的共享工厂数或产出速率超出安全范围。`);
        } else {
          if (recipe.status === "conditional" || (recipe.conditions?.length ?? 0) > 0) {
            resourceStatus = combineMultiStatus(resourceStatus, "conditional");
          } else if (recipe.status === "unknown") {
            resourceStatus = "unknown";
          }
          for (const quantity of recipe.inputs) {
            const inputLabel = `配方 ${recipe.id} 的输入 ${quantity.resourceId ?? "(未知资源)"}`;
            const rate = quantityRate(quantity, recipeDurationSeconds(recipe), inputLabel);
            if (quantity.optional === true) {
              resourceStatus = combineMultiStatus(resourceStatus, "conditional");
              addIssue("OPTIONAL_INPUT_CONDITION", "conditional", targetIds, resourceId, recipe.id,
                [resourceId, quantity.resourceId ?? "unknown:resource"], `${inputLabel} 标记为 optional，需求取决于运行条件。`);
            }
            if (quantity.type === "power" || quantity.type === "heat") {
              const utilityId = `${quantity.type}:${quantity.resourceId ?? "unknown"}`;
              const utility = utilityValues.get(utilityId) ?? {
                resourceId: quantity.resourceId,
                type: quantity.type,
                requiredPerSecond: 0,
                targetIds: new Set<string>(),
                optional: quantity.optional ?? null,
                reasonCodes: new Set<ProductionDemandReasonCode>(),
              };
              for (const targetId of targetIds) utility.targetIds.add(targetId);
              if (rate.rate === null) {
                utility.requiredPerSecond = null;
                utility.reasonCodes.add("UTILITY_RATE_UNKNOWN");
                addIssue("UTILITY_RATE_UNKNOWN", "unknown", targetIds, resourceId, recipe.id,
                  [resourceId, quantity.resourceId ?? quantity.type], rate.reason ?? `${inputLabel} 速率未知。`);
              } else if (utility.requiredPerSecond !== null) {
                const requirement = finiteProduct(rate.rate, ceilCount);
                const sum = requirement === null ? null : utility.requiredPerSecond + requirement;
                utility.requiredPerSecond = sum !== null && Number.isFinite(sum) ? sum : null;
                if (utility.requiredPerSecond === null) utility.reasonCodes.add("NUMERIC_OVERFLOW");
              }
              utility.optional = mergeOptional(utility.optional, quantity.optional ?? null);
              utilityValues.set(utilityId, utility);
              continue;
            }
            if (rate.rate === null) {
              resourceStatus = "unknown";
              addIssue("UNKNOWN_RATE", "unknown", targetIds, quantity.resourceId ?? resourceId, recipe.id,
                [resourceId, quantity.resourceId ?? "unknown:resource"], rate.reason ?? `${inputLabel} 速率未知。`);
              continue;
            }
            if (quantity.type !== "item" && quantity.type !== "liquid") {
              resourceStatus = "unknown";
              addIssue("INVALID_RESOURCE_TYPE", "unknown", targetIds, quantity.resourceId ?? resourceId, recipe.id,
                [resourceId, quantity.resourceId ?? "unknown:resource"], `${inputLabel} 的 type=${quantity.type} 不是可递归资源。`);
              continue;
            }
            if (quantity.resourceId === null || !isSupportedResourceId(quantity.resourceId)) {
              resourceStatus = "unknown";
              addIssue("UNKNOWN_RATE", "unknown", targetIds, "unknown:resource", recipe.id,
                [resourceId, "unknown:resource"], `${inputLabel} 缺少可递归的资源 ID。`);
              continue;
            }
            const expectedType = quantity.resourceId.startsWith("item:") ? "item" : "liquid";
            if (quantity.type !== expectedType) {
              resourceStatus = "unknown";
              addIssue("INVALID_RESOURCE_TYPE", "unknown", targetIds, quantity.resourceId, recipe.id,
                [resourceId, quantity.resourceId], `输入 ${quantity.resourceId} 的 type=${quantity.type} 与资源 ID 前缀不一致。`);
              continue;
            }
            const requirement = finiteProduct(rate.rate, ceilCount);
            if (requirement === null) {
              resourceStatus = "unknown";
              addIssue("NUMERIC_OVERFLOW", "unknown", targetIds, quantity.resourceId, recipe.id,
                [resourceId, quantity.resourceId], `输入 ${quantity.resourceId} 的合并需求速率溢出。`);
              addDemand(directDemand, quantity.resourceId, null);
            } else {
              addDemand(directDemand, quantity.resourceId, requirement);
            }
            addTargets(targetIdsByResource, quantity.resourceId, targetIds);
          }
        }
      }
    }

    if (resourceStatus === "ok" && requiredPerSecond === null) resourceStatus = "unknown";
    summaries.set(resourceId, {
      resourceId,
      type: resourceTypeForId(resourceId),
      targetIds,
      requiredPerSecond,
      recipeId,
      outputPerFactoryPerSecond: outputRate,
      factoryCount,
      ceilCount,
      producedPerSecond,
      status: resourceStatus,
      reasonCodes: [],
    });
  }

  const unresolved = [...reachable].filter((resourceId) => !ordered.includes(resourceId)).sort(compareText);
  if (unresolved.length > 0) {
    addIssue("CYCLE_DETECTED", "cycle", [...new Set(unresolved.flatMap((resourceId) =>
      [...(targetIdsByResource.get(resourceId) ?? new Set<string>())]))], unresolved[0], null, unresolved,
    `共享上游图存在循环依赖，未能汇总资源：${unresolved.join("、")}。`);
    for (const resourceId of unresolved) {
      summaries.set(resourceId, {
        resourceId,
        type: resourceTypeForId(resourceId),
        targetIds: [...(targetIdsByResource.get(resourceId) ?? new Set<string>())].sort(compareText),
        requiredPerSecond: directDemand.has(resourceId) ? directDemand.get(resourceId) ?? null : null,
        recipeId: choices.get(resourceId)?.size === 1 ? [...(choices.get(resourceId) ?? [])][0] : null,
        outputPerFactoryPerSecond: null,
        factoryCount: null,
        ceilCount: null,
        producedPerSecond: null,
        status: "cycle",
        reasonCodes: ["CYCLE_DETECTED"],
      });
    }
  }

  const issues = [...issuesByKey.values()].sort(compareIssues);
  const resources = [...summaries.values()]
    .map((summary) => ({
      ...summary,
      reasonCodes: [...new Set(issues.filter((issue) => issue.resourceId === summary.resourceId).map((issue) => issue.code))]
        .sort(compareText),
    }))
    .sort((left, right) => compareText(left.resourceId, right.resourceId));
  const utilities = [...utilityValues.values()].map((utility) => {
    const localStatus: ProductionMultiTargetStatus = utility.requiredPerSecond === null ? "unknown"
      : utility.optional === true ? "conditional" : "ok";
    return {
      resourceId: utility.resourceId,
      type: utility.type,
      targetIds: [...utility.targetIds].sort(compareText),
      requiredPerSecond: utility.requiredPerSecond,
      optional: utility.optional,
      status: localStatus,
      reasonCodes: [...utility.reasonCodes].sort(compareText),
    };
  }).sort((left, right) => compareText(`${left.type}:${left.resourceId ?? ""}`, `${right.type}:${right.resourceId ?? ""}`));

  let status: ProductionMultiTargetStatus = "ok";
  for (const root of roots) status = combineMultiStatus(status, summarizeMultiNode(root.root));
  for (const summary of resources) status = combineMultiStatus(status, summary.status);
  for (const utility of utilities) status = combineMultiStatus(status, utility.status);
  for (const issue of issues) status = combineMultiStatus(status, issue.status);
  return { id, status, roots, resources, utilities, issues };
}

function outputReasonCode(recipe: ProductionRecipe, resourceId: string): ProductionDemandReasonCode | null {
  const matching = recipe.outputs.filter((output) => output.resourceId === resourceId);
  if (matching.length === 0) return "UNKNOWN_RATE";
  if (matching.some((output) => output.outputMode === "probabilistic")) return "PROBABILISTIC_OUTPUT";
  if (matching.some((output) => output.outputMode === "exclusive")) return "EXCLUSIVE_OUTPUT";
  if (matching.some((output) => output.outputMode !== "co_product")) return "UNKNOWN_OUTPUT_MODE";
  return null;
}

function addDemand(target: Map<string, number | null>, resourceId: string, value: number | null): void {
  if (!target.has(resourceId)) {
    target.set(resourceId, value);
    return;
  }
  const current = target.get(resourceId) ?? null;
  if (current === null || value === null) {
    target.set(resourceId, null);
    return;
  }
  const sum = current + value;
  target.set(resourceId, Number.isFinite(sum) ? sum : null);
}

function addTarget(target: Map<string, Set<string>>, resourceId: string, targetId: string): void {
  const ids = target.get(resourceId) ?? new Set<string>();
  ids.add(targetId);
  target.set(resourceId, ids);
}

function addTargets(target: Map<string, Set<string>>, resourceId: string, targetIds: readonly string[]): void {
  const ids = target.get(resourceId) ?? new Set<string>();
  for (const targetId of targetIds) ids.add(targetId);
  target.set(resourceId, ids);
}

function mergeOptional(left: boolean | null, right: boolean | null): boolean | null {
  if (left === true || right === true) return true;
  if (left === false || right === false) return false;
  return null;
}

function resourceTypeForId(resourceId: string): ProductionResourceType {
  if (resourceId.startsWith("item:")) return "item";
  if (resourceId.startsWith("liquid:")) return "liquid";
  return "unknown";
}

function combineMultiStatus(left: ProductionMultiTargetStatus, right: ProductionMultiTargetStatus): ProductionMultiTargetStatus {
  const priority: Record<ProductionMultiTargetStatus, number> = {
    ok: 0,
    conditional: 1,
    unknown: 2,
    probabilistic: 3,
    exclusive: 4,
    cycle: 5,
    truncated: 6,
  };
  return priority[left] >= priority[right] ? left : right;
}

function summarizeMultiNode(node: ProductionDemandNode): ProductionMultiTargetStatus {
  let status: ProductionMultiTargetStatus = node.status;
  for (const input of node.inputs) {
    if (input.type === "power" || input.type === "heat" || input.upstream === null) continue;
    status = combineMultiStatus(status, summarizeMultiNode(input.upstream));
  }
  return status;
}

function summarizeMultiBranches(branches: readonly ProductionDemandBranch[]): ProductionMultiTargetStatus {
  let status: ProductionMultiTargetStatus = "ok";
  for (const branch of branches) status = combineMultiStatus(status, summarizeMultiNode(branch.root));
  return status;
}

function issueKey(issue: ProductionDemandIssue): string {
  return [issue.code, issue.status, issue.targetIds.join(","), issue.resourceId, issue.recipeId ?? "", issue.path.join("\u0000"), issue.reason]
    .join("\u0001");
}

function compareIssues(left: ProductionDemandIssue, right: ProductionDemandIssue): number {
  return compareText(left.code, right.code)
    || compareText(left.resourceId, right.resourceId)
    || compareText(left.recipeId ?? "", right.recipeId ?? "")
    || compareText(left.targetIds.join("\u0000"), right.targetIds.join("\u0000"))
    || compareText(left.path.join("\u0000"), right.path.join("\u0000"))
    || compareText(left.reason, right.reason);
}

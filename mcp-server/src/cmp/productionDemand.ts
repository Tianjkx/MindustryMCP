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
  outputMode?: "co_product" | "exclusive" | "probabilistic" | null;
}

/** 供求解器使用的 KNW 配方投影；craftTimeSeconds 的单位是秒/次。 */
export interface ProductionRecipe {
  id: string;
  producer?: string | null;
  craftTimeSeconds: number | null;
  status?: "verified" | "conditional" | "unknown" | null;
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
      .map((quantity) => prepareInput(quantity, recipe.craftTimeSeconds, factoryCount, ceilCount))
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
    const outputRate = quantityRate(output, recipe.craftTimeSeconds, `配方 ${recipe.id} 的目标产物 ${targetResourceId}`);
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
  const rate = quantity.value / craftTimeSeconds;
  if (!Number.isFinite(rate)) {
    return { rate: null, reason: `${label}换算后的每秒速率溢出。` };
  }
  return { rate, reason: null };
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

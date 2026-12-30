import assert from "node:assert/strict";
import test from "node:test";
import {
  computeMultiTargetProductionDemand,
  computeProductionDemand,
} from "../dist/cmp/productionDemand.js";

const itemOutput = (resourceId, value, basis = "perCraft") => ({
  resourceId,
  type: "item",
  value,
  basis,
  outputMode: "co_product",
});

const itemInput = (resourceId, value, basis = "perCraft") => ({
  resourceId,
  type: "item",
  value,
  basis,
});

function findNode(node, resourceId) {
  if (node.resourceId === resourceId) return node;
  for (const input of node.inputs) {
    if (input.upstream === null) continue;
    const found = findNode(input.upstream, resourceId);
    if (found !== null) return found;
  }
  return null;
}

test("多级生产按小数工厂数、整数工厂数和逐项输入速率手算", () => {
  const recipes = [
    {
      id: "alloy-smelter",
      producer: "alloy-smelter",
      craftTimeSeconds: 4,
      status: "verified",
      inputs: [itemInput("item:copper", 2), itemInput("item:lead", 1)],
      outputs: [itemOutput("item:alloy", 1)],
    },
    {
      id: "copper-smelter",
      producer: "copper-smelter",
      craftTimeSeconds: 2,
      status: "verified",
      inputs: [itemInput("item:copper-ore", 1)],
      outputs: [itemOutput("item:copper", 1)],
    },
    {
      id: "lead-smelter",
      producer: "lead-smelter",
      craftTimeSeconds: 3,
      status: "verified",
      inputs: [itemInput("item:lead-ore", 1)],
      outputs: [itemOutput("item:lead", 3)],
    },
    {
      id: "copper-mine",
      producer: "copper-mine",
      craftTimeSeconds: null,
      status: "verified",
      inputs: [],
      outputs: [itemOutput("item:copper-ore", 10, "perSecond")],
    },
    {
      id: "lead-mine",
      producer: "lead-mine",
      craftTimeSeconds: null,
      status: "verified",
      inputs: [],
      outputs: [itemOutput("item:lead-ore", 10, "perSecond")],
    },
  ];

  const result = computeProductionDemand({
    targetResourceId: "item:alloy",
    targetPerSecond: 2,
    recipes,
  });

  assert.equal(result.status, "ok");
  assert.equal(result.branches.length, 1);
  const alloy = result.branches[0].root;
  assert.equal(alloy.factoryCount, 8);
  assert.equal(alloy.ceilCount, 8);
  assert.equal(alloy.inputs.find((input) => input.resourceId === "item:copper").requiredPerSecond, 4);
  assert.equal(alloy.inputs.find((input) => input.resourceId === "item:lead").requiredPerSecond, 2);

  const copper = findNode(alloy, "item:copper");
  assert.equal(copper.factoryCount, 8);
  assert.equal(copper.inputs[0].requiredPerSecond, 4);
  assert.equal(findNode(alloy, "item:copper-ore").ceilCount, 1);
  assert.ok(Math.abs(findNode(alloy, "item:lead-ore").factoryCount - (1 / 15)) < 1e-12);
  assert.equal(findNode(alloy, "item:lead-ore").ceilCount, 1);
});

test("同一资源的多条直接配方全部形成独立稳定分支", () => {
  const result = computeProductionDemand({
    targetResourceId: "item:plate",
    targetPerSecond: 1,
    recipes: [
      {
        id: "z-slow-route",
        craftTimeSeconds: 2,
        inputs: [],
        outputs: [itemOutput("item:plate", 1)],
      },
      {
        id: "a-fast-route",
        craftTimeSeconds: 1,
        inputs: [],
        outputs: [itemOutput("item:plate", 1)],
      },
    ],
  });

  assert.equal(result.status, "ok");
  assert.deepEqual(result.branches.map((branch) => branch.root.recipeId), ["a-fast-route", "z-slow-route"]);
  assert.deepEqual(result.branches.map((branch) => branch.root.factoryCount), [1, 2]);
});

test("未知 craftTime 或数量保留 null 并明确标记 unknown", () => {
  const missingCraftTime = computeProductionDemand({
    targetResourceId: "item:plate",
    targetPerSecond: 1,
    recipes: [{
      id: "unknown-time",
      craftTimeSeconds: null,
      inputs: [itemInput("item:ore", 2)],
      outputs: [itemOutput("item:plate", 1)],
    }],
  });
  assert.equal(missingCraftTime.status, "unknown");
  assert.equal(missingCraftTime.branches[0].root.factoryCount, null);
  assert.equal(missingCraftTime.branches[0].root.ceilCount, null);
  assert.match(missingCraftTime.reasons.join(" "), /craftTimeSeconds/);

  const missingAmount = computeProductionDemand({
    targetResourceId: "item:plate",
    targetPerSecond: 1,
    recipes: [{
      id: "unknown-yield",
      craftTimeSeconds: 2,
      inputs: [itemInput("item:ore", null)],
      outputs: [itemOutput("item:plate", null)],
    }],
  });
  assert.equal(missingAmount.status, "unknown");
  assert.equal(missingAmount.branches[0].root.outputPerFactoryPerSecond, null);
  assert.equal(missingAmount.branches[0].root.factoryCount, null);
  assert.notEqual(missingAmount.branches[0].root.factoryCount, 0);
});

test("循环依赖被终止并标记 cycle", () => {
  const result = computeProductionDemand({
    targetResourceId: "item:a",
    targetPerSecond: 3,
    recipes: [
      {
        id: "make-a",
        craftTimeSeconds: 1,
        inputs: [itemInput("item:b", 1)],
        outputs: [itemOutput("item:a", 1)],
      },
      {
        id: "make-b",
        craftTimeSeconds: 1,
        inputs: [itemInput("item:a", 1)],
        outputs: [itemOutput("item:b", 1)],
      },
    ],
  });

  assert.equal(result.status, "cycle");
  const cycle = findNode(result.branches[0].root, "item:a").inputs[0].upstream.inputs[0].upstream;
  assert.equal(cycle.status, "cycle");
  assert.match(cycle.reason, /item:a → item:b → item:a/);
});

test("最大深度与最大分支数都显式报告 truncated", () => {
  const depthLimited = computeProductionDemand({
    targetResourceId: "item:a",
    targetPerSecond: 1,
    maxDepth: 0,
    recipes: [{
      id: "make-a",
      craftTimeSeconds: 1,
      inputs: [itemInput("item:b", 1)],
      outputs: [itemOutput("item:a", 1)],
    }],
  });
  assert.equal(depthLimited.status, "truncated");
  assert.equal(depthLimited.branches[0].root.inputs[0].upstream.status, "truncated");
  assert.match(depthLimited.reasons.join(" "), /最大上游深度 0/);

  const branchLimited = computeProductionDemand({
    targetResourceId: "item:a",
    targetPerSecond: 1,
    maxBranches: 1,
    recipes: [
      { id: "make-a-1", craftTimeSeconds: 1, inputs: [], outputs: [itemOutput("item:a", 1)] },
      { id: "make-a-2", craftTimeSeconds: 1, inputs: [], outputs: [itemOutput("item:a", 2)] },
    ],
  });
  assert.equal(branchLimited.status, "truncated");
  assert.equal(branchLimited.branchLimitReached, true);
  assert.equal(branchLimited.branches.length, 1);
  assert.match(branchLimited.reasons.join(" "), /分支数量超过上限 1/);
});

test("输出排序与重复调用幂等，不受配方和输入数组顺序影响", () => {
  const baseRecipes = [
    {
      id: "make-a",
      craftTimeSeconds: 2,
      inputs: [itemInput("item:z", 1), itemInput("item:b", 2)],
      outputs: [itemOutput("item:a", 1)],
    },
    {
      id: "make-a-alt",
      craftTimeSeconds: 1,
      inputs: [],
      outputs: [itemOutput("item:a", 1)],
    },
  ];
  const first = computeProductionDemand({ targetResourceId: "item:a", targetPerSecond: 1, recipes: baseRecipes });
  const repeated = computeProductionDemand({ targetResourceId: "item:a", targetPerSecond: 1, recipes: baseRecipes });
  const reordered = computeProductionDemand({
    targetResourceId: "item:a",
    targetPerSecond: 1,
    recipes: [...baseRecipes].reverse().map((recipe) => ({
      ...recipe,
      inputs: [...recipe.inputs].reverse(),
    })),
  });

  assert.equal(JSON.stringify(first), JSON.stringify(repeated));
  assert.equal(JSON.stringify(first), JSON.stringify(reordered));
  assert.deepEqual(first.branches.map((branch) => branch.id), ["branch-001", "branch-002"]);
  assert.deepEqual(first.branches[0].root.inputs.map((input) => input.resourceId), ["item:b", "item:z"]);
});

test("多目标分支合并共享上游需求后只计算一次上游工厂数", () => {
  const result = computeMultiTargetProductionDemand({
    targets: [
      { id: "alloy", resourceId: "item:alloy", targetPerSecond: 0.1 },
      { id: "wire", resourceId: "item:wire", targetPerSecond: 0.1 },
    ],
    recipes: [
      {
        id: "make-alloy",
        craftTimeSeconds: 2,
        inputs: [itemInput("item:copper", 1), { resourceId: "power", type: "power", value: 5, basis: "perSecond" }],
        outputs: [itemOutput("item:alloy", 1)],
      },
      {
        id: "make-wire",
        craftTimeSeconds: 1,
        inputs: [itemInput("item:copper", 1), { resourceId: "power", type: "power", value: 7, basis: "perSecond" }],
        outputs: [itemOutput("item:wire", 1)],
      },
      {
        id: "make-copper",
        craftTimeSeconds: 1,
        inputs: [],
        outputs: [itemOutput("item:copper", 2)],
      },
    ],
  });

  assert.equal(result.status, "ok");
  assert.equal(result.branches.length, 1);
  const branch = result.branches[0];
  const copper = branch.resources.find((resource) => resource.resourceId === "item:copper");
  assert.equal(copper.requiredPerSecond, 1.5);
  assert.equal(copper.factoryCount, 0.75);
  assert.equal(copper.ceilCount, 1);
  assert.equal(branch.resources.filter((resource) => resource.resourceId === "item:copper").length, 1);
  assert.equal(branch.utilities.find((utility) => utility.type === "power").requiredPerSecond, 12);
  assert.deepEqual(copper.targetIds, ["alloy", "wire"]);
});

test("多目标结果用稳定原因码区分条件、概率、互斥、循环、未知与截断", () => {
  const conditional = computeMultiTargetProductionDemand({
    targets: [{ id: "conditional", resourceId: "item:conditional", targetPerSecond: 1 }],
    recipes: [{
      id: "conditional-recipe",
      craftTimeSeconds: 1,
      status: "conditional",
      conditions: ["环境条件未核实"],
      inputs: [],
      outputs: [itemOutput("item:conditional", 1)],
    }],
  });
  assert.equal(conditional.branches[0].status, "unknown");
  assert.ok(conditional.issues.some((issue) => issue.code === "CONDITIONAL_RECIPE" && issue.status === "conditional"));

  const outputModes = computeMultiTargetProductionDemand({
    targets: [
      { id: "chance", resourceId: "item:chance", targetPerSecond: 1 },
      { id: "exclusive", resourceId: "item:exclusive", targetPerSecond: 1 },
    ],
    recipes: [
      { id: "chance-recipe", craftTimeSeconds: 1, inputs: [], outputs: [{ ...itemOutput("item:chance", 1), outputMode: "probabilistic", probability: 0.2 }] },
      { id: "exclusive-recipe", craftTimeSeconds: 1, inputs: [], outputs: [{ ...itemOutput("item:exclusive", 1), outputMode: "exclusive", exclusiveGroup: "group-1" }] },
    ],
  });
  assert.ok(outputModes.issues.some((issue) => issue.code === "PROBABILISTIC_OUTPUT" && issue.status === "probabilistic"));
  assert.ok(outputModes.issues.some((issue) => issue.code === "EXCLUSIVE_OUTPUT" && issue.status === "exclusive"));

  const truncated = computeMultiTargetProductionDemand({
    targets: [{ id: "target", resourceId: "item:a", targetPerSecond: 1 }],
    maxDepth: 0,
    recipes: [{ id: "make-a", craftTimeSeconds: 1, inputs: [itemInput("item:b", 1)], outputs: [itemOutput("item:a", 1)] }],
  });
  assert.ok(truncated.issues.some((issue) => issue.code === "DEPTH_LIMIT_REACHED" && issue.status === "truncated"));

  const unknown = computeMultiTargetProductionDemand({
    targets: [{ id: "external", resourceId: "item:missing", targetPerSecond: 1 }],
    recipes: [],
  });
  assert.ok(unknown.issues.some((issue) => issue.code === "UNKNOWN_PRODUCER" && issue.status === "unknown"));

  const branchLimited = computeMultiTargetProductionDemand({
    targets: [{ id: "alternatives", resourceId: "item:plate", targetPerSecond: 1 }],
    maxBranches: 1,
    recipes: [
      { id: "plate-a", craftTimeSeconds: 1, inputs: [], outputs: [itemOutput("item:plate", 1)] },
      { id: "plate-b", craftTimeSeconds: 2, inputs: [], outputs: [itemOutput("item:plate", 1)] },
    ],
  });
  assert.equal(branchLimited.branchLimitReached, true);
  assert.ok(branchLimited.issues.some((issue) => issue.code === "BRANCH_LIMIT_REACHED" && issue.status === "truncated"));
});

test("多目标共享图的循环保持 cycle 原因码", () => {
  const result = computeMultiTargetProductionDemand({
    targets: [{ id: "target", resourceId: "item:a", targetPerSecond: 1 }],
    recipes: [
      { id: "make-a", craftTimeSeconds: 1, inputs: [itemInput("item:b", 1)], outputs: [itemOutput("item:a", 1)] },
      { id: "make-b", craftTimeSeconds: 1, inputs: [itemInput("item:a", 1)], outputs: [itemOutput("item:b", 1)] },
    ],
  });
  assert.equal(result.status, "cycle");
  assert.ok(result.issues.some((issue) => issue.code === "CYCLE_DETECTED" && issue.status === "cycle"));
});

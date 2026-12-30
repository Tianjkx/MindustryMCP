import assert from "node:assert/strict";
import test from "node:test";
import {
  KnowledgeProjectionError,
  projectKnowledgeResponse,
  toProductionRecipes,
} from "../dist/planning/knowledgeProjection.js";

const tmiResponse = (producerOverrides = {}) => ({
  planetScope: "serpulo",
  resource: { id: "item:alloy" },
  capabilities: { source: "tmi-3.3" },
  producers: [{
    id: "tmi:alloy",
    producer: "Alloy Smelter",
    producerClass: "GenericCrafter",
    status: "conditional",
    conditions: ["需在 Serpulo 核验环境"],
    metadata: { source: "tmi-3.3", planetScope: "serpulo", block: "alloy-smelter" },
    craftTime: { value: 90, unit: "ticks", basis: "perCraft" },
    craftTimeSeconds: 1.5,
    outputs: [
      {
        resourceId: "item:alloy", type: "item", value: 1, unit: "item", basis: "perCraft",
        outputMode: "co_product", optional: false, weight: null, probability: null, exclusiveGroup: null,
      },
      {
        resourceId: "item:slag", type: "item", value: 1, unit: "item", basis: "perSuccessfulCraft",
        outputMode: "probabilistic", optional: true, weight: 0.25, probability: 0.1, exclusiveGroup: "exclusive:slag",
      },
    ],
    inputs: [
      { resourceId: "item:copper", type: "item", value: 2, unit: "item", basis: "perCraft", optional: false },
      { resourceId: "power", type: "power", value: 30, unit: "power/second", basis: "perSecond", optional: false },
      { resourceId: "heat", type: "heat", value: 2, unit: "heat", basis: "perCraft", optional: true },
    ],
    buildCost: [{ resourceId: "item:lead", type: "item", value: 30, unit: "item", basis: "perStructure", role: "build_cost" }],
    ...producerOverrides,
  }],
});

test("projects one outer source and preserves recipe and utility fields", () => {
  const projection = projectKnowledgeResponse(tmiResponse());
  assert.equal(projection.source, "tmi-3.3");
  assert.equal(projection.resourceId, "item:alloy");
  const recipe = projection.recipes[0];
  assert.equal(recipe.producerClass, "GenericCrafter");
  assert.equal(recipe.status, "conditional");
  assert.deepEqual(recipe.conditions, ["需在 Serpulo 核验环境"]);
  assert.equal(recipe.metadata.planetScope, "serpulo");
  assert.deepEqual(recipe.craftTime, { value: 90, unit: "ticks", basis: "perCraft" });
  assert.equal(recipe.craftTimeSeconds, 1.5);
  assert.equal(recipe.normalizedCraftTimeSeconds, 1.5);
  assert.equal(recipe.outputs[0].outputMode, "co_product");
  assert.equal(recipe.outputs[0].optional, false);
  assert.deepEqual(
    [recipe.outputs[1].weight, recipe.outputs[1].probability, recipe.outputs[1].exclusiveGroup, recipe.outputs[1].optional],
    [0.25, 0.1, "exclusive:slag", true],
  );
  assert.equal(recipe.inputs.length, 3);
  assert.equal(recipe.buildCost[0].resourceId, "item:lead");
  assert.deepEqual(recipe.utilityRequirements.map((quantity) => quantity.type), ["power", "heat"]);
  const [productionRecipe] = toProductionRecipes(projection);
  assert.equal(productionRecipe.inputs.some((quantity) => quantity.resourceId === "item:lead"), false);
  assert.equal(productionRecipe.inputs[0].resourceId, "item:copper");
  assert.equal(productionRecipe.normalizedCraftTimeSeconds, 1.5);
});

test("requires capabilities.source and rejects a mixed recipe source", () => {
  const missing = tmiResponse();
  delete missing.capabilities;
  assert.throws(() => projectKnowledgeResponse(missing), (error) =>
    error instanceof KnowledgeProjectionError && error.code === "MISSING_SOURCE");

  const mixed = tmiResponse({ metadata: { source: "vanilla-v8" } });
  assert.throws(() => projectKnowledgeResponse(mixed), (error) =>
    error instanceof KnowledgeProjectionError && error.code === "MIXED_SOURCE");
});

test("vanilla source can project recipes without a per-recipe marker", () => {
  const response = {
    capabilities: { source: "vanilla-v8" },
    resource: { id: "item:copper" },
    producers: [{
      id: "block:mechanical-drill/copper",
      producer: "Mechanical Drill",
      producerClass: "Drill",
      status: "verified",
      conditions: [],
      metadata: { planetScope: "serpulo" },
      craftTime: null,
      craftTimeSeconds: null,
      inputs: [],
      outputs: [{ resourceId: "item:copper", type: "item", value: 1, basis: "perSecond", outputMode: "co_product" }],
      buildCost: [],
    }],
  };
  assert.equal(projectKnowledgeResponse(response).recipes[0].source, "vanilla-v8");
});

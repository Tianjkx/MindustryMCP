import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { computeMultiTargetProductionDemand, computeProductionDemand } from "../dist/cmp/productionDemand.js";

const name = "compute_production_demand";
const client = new Client({ name: "production-demand-contract", version: "1" });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
  stderr: "pipe",
});
before(async () => client.connect(transport));
after(async () => client.close()); // SDK 同时关闭所属 stdio 传输。

const coal = "item:coal", sand = "item:sand", graphite = "item:graphite", silicon = "item:silicon";
const target = (id, resourceId, targetPerSecond) => ({ id, resourceId, targetPerSecond });
const item = (resourceId, value) => ({ resourceId, type: "item", value, basis: "perCraft" });
const power = { resourceId: "power:electricity", type: "power", value: 30, basis: "perSecond" };
const recipe = (id, craftTimeSeconds, inputs, output) => ({
  id, craftTimeSeconds, status: "verified", inputs, outputs: [{ ...output, outputMode: "co_product" }],
});
const source = (id, resourceId, value) => recipe(id, null, [], { ...item(resourceId, value), basis: "perSecond" });
const factories = [
  recipe("press", 1.5, [item(coal, 2)], item(graphite, 1)),
  recipe("smelter", 40 / 60, [item(coal, 1), item(sand, 2), power], item(silicon, 1)),
];
const single = { targetResourceId: graphite, targetPerSecond: 0.6, recipes: factories };
const pair = { ...single, additionalTargets: [target("silicon", silicon, 1.2)] };
const reserved = [...pair.additionalTargets, target("gen1", coal, 0.5), target("gen2", coal, 0.5)];
const complete = { ...pair, recipes: [...factories, source("coal-a", coal, 3), source("sand", sand, 4)] };
const roundTrip = (data) => JSON.parse(JSON.stringify(data));

async function call(args) {
  const result = await client.callTool({ name, arguments: args });
  assert.equal(result.content.length, 1);
  assert.equal(result.content[0].type, "text");
  return { error: result.isError, text: result.content[0].text };
}

async function success(args) {
  const { error, text } = await call(args);
  assert.ok(!error, text.slice(0, 500));
  return JSON.parse(text);
}

async function multi(args) {
  const { mode, ...result } = await success(args);
  assert.equal(mode, "multi");
  assert.deepEqual(result, roundTrip(computeMultiTargetProductionDemand({
    targets: [target("primary", args.targetResourceId, args.targetPerSecond), ...args.additionalTargets],
    recipes: args.recipes, maxDepth: args.maxDepth ?? 4, maxBranches: args.maxBranches ?? 8,
  })));
  return result;
}

async function reject(args, pattern, sdk = false) {
  const { error, text } = await call(args);
  assert.equal(error, true, text.slice(0, 200));
  if (sdk) {
    assert.match(text, /^MCP error -32602/);
    assert.match(text, pattern);
    return;
  }
  const body = JSON.parse(text);
  assert.deepEqual(body, { ok: false, error: body.error });
  assert.match(body.error, pattern);
  return body.error;
}

function row(branch, resourceId) {
  const rows = branch.resources.filter((entry) => entry.resourceId === resourceId);
  assert.equal(rows.length, 1, resourceId);
  return rows[0];
}

function near(actual, expected) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-9, `${actual} ≠ ${expected}`);
}

test("T1 原工具集合、必填项和单目标返回不变", async () => {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 84);
  assert.equal(new Set(tools.map((tool) => tool.name)).size, 84);
  const { inputSchema, description } = tools.find((tool) => tool.name === name);
  assert.deepEqual(inputSchema.required.sort(), ["recipes", "targetPerSecond", "targetResourceId"]);
  for (const args of [single, { ...single, recipes: [] }, { ...single, maxDepth: 5, maxBranches: 9 }]) {
    const result = await success(args);
    assert.deepEqual(result, roundTrip(computeProductionDemand(args)));
    assert.ok(result.branches[0].root);
    assert.equal("mode" in result, false);
  }
  await reject({ ...single, targetPerSecond: 0 }, /targetPerSecond/, true);
  await reject({ ...single, targetResourceId: "block:press" }, /targetResourceId/);
  assert.equal(inputSchema.properties.additionalTargets?.type, "array");
  for (const field of ["optional", "conditions", "probability"]) assert.ok(description.includes(field));
});

test("T2 两厂共享煤和两笔显式预留，缺生产配方仍保留已知需求", async () => {
  for (const [additionalTargets, amount, ids] of [
    [pair.additionalTargets, 17 / 6, ["primary", "silicon"]],
    [reserved, 23 / 6, ["gen1", "gen2", "primary", "silicon"]],
  ]) {
    const result = await multi({ ...pair, additionalTargets });
    assert.equal(result.status, "unknown");
    assert.equal(result.branches.length, 1);
    const [branch] = result.branches;
    assert.equal(branch.status, "unknown");
    assert.equal(row(branch, graphite).ceilCount, 1);
    assert.equal(row(branch, silicon).ceilCount, 1);
    assert.deepEqual(row(branch, coal).targetIds, ids);
    assert.deepEqual(row(branch, sand).targetIds, ["silicon"]);
    near(row(branch, coal).requiredPerSecond, amount);
    near(row(branch, sand).requiredPerSecond, 3);
    for (const id of [coal, sand]) {
      const resource = row(branch, id);
      assert.equal(resource.status, "unknown");
      assert.deepEqual(resource.reasonCodes, ["UNKNOWN_PRODUCER"]);
      assert.equal(resource.factoryCount, null);
      assert.equal(resource.ceilCount, null);
    }
    assert.equal(branch.utilities.length, 1);
    assert.equal(branch.utilities[0].type, "power");
    assert.deepEqual(branch.utilities[0].targetIds, ["silicon"]);
    near(branch.utilities[0].requiredPerSecond, 30);
  }
});

test("T3 上游合并后取整，硅缺煤用量或基准均拒绝整账", async () => {
  for (const [targetResourceId, targetPerSecond] of [[graphite, 0.6], [silicon, 1.2]]) {
    const result = await success({ targetResourceId, targetPerSecond, recipes: complete.recipes });
    assert.equal(result.branches[0].root.inputs.find((input) => input.resourceId === coal).upstream.ceilCount, 1);
  }
  assert.equal(row((await multi(complete)).branches[0], coal).ceilCount, 1);
  assert.equal(row((await multi({ ...complete, additionalTargets: reserved })).branches[0], coal).ceilCount, 2);
  for (const field of ["value", "basis"]) {
    const args = structuredClone(complete);
    args.recipes[1].inputs[0][field] = null;
    const message = await reject(args, /^MULTI_INCOMPLETE_DEMAND/);
    const detail = JSON.parse(message.slice(message.indexOf("{"), message.lastIndexOf("}") + 1));
    assert.deepEqual(detail, {
      code: "UNKNOWN_RATE", resourceId: coal, targetIds: ["silicon"], path: [silicon, coal],
    });
    await multi(complete);
  }
});

test("T3 无法识别的物料拒绝，合法零消耗和热量缺证仍可诊断", async () => {
  for (const resourceId of [null, "", "ore:coal", "item:", "item:bad name", "liquid:oil"]) {
    const args = structuredClone(complete);
    args.recipes[1].inputs[0].resourceId = resourceId;
    await reject(args, /^MULTI_INCOMPLETE_DEMAND/);
  }
  const invalid = structuredClone(complete);
  invalid.recipes[1].inputs[0].type = "unknown";
  await reject(invalid, /^MULTI_INCOMPLETE_DEMAND.*INVALID_RESOURCE_TYPE.*item:coal/);
  const args = structuredClone(complete);
  args.recipes[0].inputs.push(item(null, 0));
  args.recipes[1].inputs.push({ ...power, type: "heat", resourceId: null, value: null });
  const result = await multi(args);
  const press = result.branches[0].roots[0].root;
  assert.equal(press.inputs.find((input) => input.resourceId === null).requiredPerSecond, 0);
  assert.ok(result.issues.some((issue) => issue.code === "UTILITY_RATE_UNKNOWN"));
});

test("T4 严格区分 SDK 参数校验和联算工具错误，同连接可恢复", async () => {
  const extra = pair.additionalTargets[0];
  const seven = Array.from({ length: 7 }, (_, i) => target("id-" + i, "liquid:water", 1));
  assert.equal((await multi({ ...pair, additionalTargets: seven })).targets.length, 8);
  for (const additionalTargets of [
    [], null, [...seven, extra], [{ ...extra, optional: true }], [{ id: "only-id" }],
    ...["", "空", "x y", "bad!", "a".repeat(65)].map((id) => [{ ...extra, id }]),
    ...[0, -1, null].map((targetPerSecond) => [{ ...extra, targetPerSecond }]),
  ]) await reject({ ...pair, additionalTargets }, /additionalTargets/, true);
  for (const additionalTargets of [[extra, extra], [{ ...extra, id: "primary" }]]) {
    await reject({ ...pair, additionalTargets }, /id.*唯一/);
  }
  for (const resourceId of ["item:", "liquid:", "block:x", "item:a b", "item:x\n"]) {
    await reject({ ...pair, targetResourceId: resourceId }, /resourceId/);
    await reject({ ...pair, additionalTargets: [{ ...extra, resourceId }] }, /resourceId/);
  }
  await reject({ ...pair, targetPerSecond: 0 }, /targetPerSecond/, true);
  await reject({ ...pair, maxDepth: 5 }, /maxDepth.*4/);
  await reject({ ...pair, maxBranches: 9 }, /maxBranches.*8/);
  const many = Array.from({ length: 65 }, (_, i) => source("test-" + i, "item:other", 1));
  await reject({ ...pair, recipes: many }, /64.*配方/);
  for (const field of ["inputs", "outputs"]) {
    await reject({ ...pair, recipes: [{ ...factories[0], [field]: Array(5).fill(item(coal, 1)) }] }, /4/);
  }
  await reject({ ...pair, recipes: [{ ...factories[0], producer: "😀".repeat(65) }] }, /128/);
  const large = many.slice(0, 64).map((r) => ({ ...r, inputs: Array(4).fill(item("item:" + "矿".repeat(90), 1)) }));
  assert.ok(JSON.stringify(large).length < 65536 && Buffer.byteLength(JSON.stringify(large)) > 65536);
  await reject({ ...pair, recipes: large }, /64 KiB/);
  await multi(pair);
});

test("T4 只使用公开投影，未核实工况由调用者标为 conditional", async () => {
  const args = structuredClone(pair);
  args.recipes[1].inputs[0].optional = true;
  assert.deepEqual(await success(args), await success(pair));
  args.recipes[1].conditions = ["未核实"];
  args.recipes[1].outputs[0].probability = 0.5;
  assert.deepEqual(await success(args), await success(pair));
  const conditional = structuredClone(pair);
  conditional.recipes[1].status = "conditional";
  const result = await multi(conditional);
  assert.ok(result.issues.some((issue) => issue.code === "CONDITIONAL_RECIPE" && issue.recipeId === "smelter"));
});

test("T5 每组独立计煤，区分目标分支、组合数和上游深度截断", async () => {
  const args = { ...complete, recipes: [...complete.recipes, source("coal-b", coal, 3)] };
  const result = await multi(args);
  assert.deepEqual(await multi(args), result);
  assert.equal(result.branchLimitReached, false);
  assert.equal(result.branches.length, 4);
  assert.equal(result.branches.filter((b) => b.status === "ok").length, 2);
  assert.equal(result.branches.filter((b) => row(b, coal).reasonCodes.includes("SHARED_RECIPE_CONFLICT")).length, 2);
  for (const branch of result.branches) near(row(branch, coal).requiredPerSecond, 17 / 6);
  for (const maxBranches of [1, 2]) {
    const limited = await multi({ ...args, maxBranches });
    assert.equal(limited.branchLimitReached, true);
    assert.equal(limited.branches.length, maxBranches);
    assert.deepEqual(limited.targets.map((t) => t.recipeBranches), [maxBranches, maxBranches]);
    assert.deepEqual(limited.issues.filter((i) => i.code === "BRANCH_LIMIT_REACHED").map(
      (i) => [i.resourceId, i.targetIds],
    ), maxBranches === 1 ? [[graphite, ["primary"]], [silicon, ["silicon"]]] : [["multi-target", ["primary", "silicon"]]]);
  }
  const shallow = await multi({ ...args, maxDepth: 0 });
  assert.ok(shallow.issues.some((i) => i.code === "DEPTH_LIMIT_REACHED"));
});

test("T6 比值上溢、下溢、同物料求和溢出及公用工程溢出均拒绝，数值异常优先", async () => {
  for (const [targetPerSecond, rate] of [[1e300, 1e-100], [1e-300, 1e100], [1e308, null]]) {
    const args = {
      targetResourceId: coal, targetPerSecond,
      recipes: rate === null ? [] : [source("coal", coal, rate), source("sand", sand, 4)],
      additionalTargets: [rate === null ? target("other", coal, 1e308) : target("sand", sand, 1)],
    };
    await reject(args, /^MULTI_NUMERIC_RANGE.*item:coal/);
    await multi(pair);
  }
  const mixed = structuredClone(complete);
  mixed.recipes[1].inputs[0].value = null;
  mixed.recipes.push(source("coal-b", coal, 1e-300));
  await reject(mixed, /^MULTI_NUMERIC_RANGE.*item:coal/);
  const utility = structuredClone(pair);
  utility.recipes[1].inputs[2].value = 1e308;
  utility.recipes[1].inputs.push({ ...power, value: 1e308 });
  await reject(utility, /^MULTI_NUMERIC_RANGE.*power:electricity/);
  await multi(pair);
});

test("T6 八目标四路五层展开超出响应上限，拒绝后并行请求互不串数", async () => {
  const recipes = Array.from({ length: 5 }, (_, i) =>
    recipe("r" + i, 1, Array(4).fill(item("item:x" + (i + 1), 1)), item("item:x" + i, 1)));
  await reject({
    targetResourceId: "item:x0", targetPerSecond: 1, recipes,
    additionalTargets: Array.from({ length: 7 }, (_, i) => target("x" + i, "item:x0", 1)),
  }, /2 MiB.*缩小/);
  const [normal, extra] = await Promise.all([multi(pair), multi({ ...pair, additionalTargets: reserved })]);
  near(row(normal.branches[0], coal).requiredPerSecond, 17 / 6);
  near(row(extra.branches[0], coal).requiredPerSecond, 23 / 6);
});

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

function coreInput(args) {
  return {
    balance: true,
    targets: [target("primary", args.targetResourceId, args.targetPerSecond), ...(args.additionalTargets ?? [])],
    recipes: args.recipes, maxDepth: args.maxDepth ?? 4, maxBranches: args.maxBranches ?? 8,
  };
}

async function balanced(args) {
  const { mode, balancePolicy, ...result } = await success({ ...args, balance: true });
  assert.equal(mode, "multi");
  assert.equal(balancePolicy, "fullLoad");
  assert.deepEqual(result, roundTrip(computeMultiTargetProductionDemand(coreInput(args))));
  for (const { resources, balance } of result.branches) {
    assert.deepEqual(balance.reasons, [...new Set(balance.reasons)].sort());
    if (balance.status === "unavailable") assert.deepEqual(balance.rows, []);
    else assert.deepEqual(balance.rows.map((r) => [r.resourceId, r.targetIds, r.fullLoadRequiredPerSecond, r.fullLoadCount]),
      resources.map((r) => [r.resourceId, r.targetIds, r.requiredPerSecond, r.ceilCount]));
  }
  return result;
}

function detail(branch, id) {
  const result = branch.balance.rows.find((r) => r.resourceId === id);
  assert.ok(result, id);
  return result;
}

function unavailable(branch, reason) {
  assert.equal(branch.balance.status, "unavailable");
  assert.deepEqual(branch.balance.rows, []);
  assert.ok(branch.balance.reasons.includes(reason), JSON.stringify(branch.balance));
}

test("P1 可选严格布尔，旧调用不变，单目标配平使用联算预算", async () => {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 84);
  assert.equal(tools.find((t) => t.name === name).inputSchema.properties.balance?.type, "boolean");
  for (const args of [single, pair, { ...single, maxDepth: 5, maxBranches: 9 }]) {
    const old = await success(args);
    assert.deepEqual(await success({ ...args, balance: false }), old);
    assert.ok(!("balancePolicy" in old) && old.branches.every((b) => !("balance" in b)));
  }
  for (const balance of [null, 0, 1, "true"]) await reject({ ...single, balance }, /balance/, true);
  await reject({ ...single, balance: true, additionalTargets: [] }, /additionalTargets/, true);
  await reject({ ...single, balance: true, maxDepth: 5 }, /maxDepth.*4/);
  await reject({ ...single, balance: true, maxBranches: 9 }, /maxBranches.*8/);

  // 将公开投影恰好补到 64 KiB，false 不占字节，true 必须计入。
  const exact = { ...pair, recipes: Array.from({ length: 64 }, (_, i) => ({
    ...source("pad-" + i, "item:other", 1), producer: "", inputs: Array(4).fill(item("item:" + "矿".repeat(42), 1)),
  })) };
  let left = 65536 - Buffer.byteLength(JSON.stringify(exact));
  for (const r of exact.recipes) {
    r.producer = "p".repeat(Math.min(128, left));
    left -= r.producer.length;
  }
  assert.equal(Buffer.byteLength(JSON.stringify(exact)), 65536);
  assert.deepEqual(await success({ ...exact, balance: false }), await success(exact));
  await reject({ ...exact, balance: true }, /64 KiB/);
  const [branch] = (await balanced(single)).branches;
  assert.equal(detail(branch, graphite).fullLoadCount, 1);
  near(detail(branch, graphite).fullLoadUtilization, 0.9);
  near(detail(branch, coal).fullLoadRequiredPerSecond, 4 / 3);
  near(detail(branch, coal).targetRequiredPerSecond, 1.2);
});

test("P2 外供只保留两种需求，燃料逐笔预留，电力按满载", async () => {
  for (const [additionalTargets, full, demand, ids] of [
    [reserved, 23 / 6, 3.4, ["gen1", "gen2", "primary", "silicon"]],
    [pair.additionalTargets, 17 / 6, 2.4, ["primary", "silicon"]],
  ]) {
    const args = { ...pair, additionalTargets };
    const result = await balanced(args);
    assert.equal(result.status, "unknown");
    const [{ balance, ...original }] = result.branches;
    assert.deepEqual(original, (await multi(args)).branches[0]);
    const [branch] = result.branches;
    assert.equal(balance.status, "external");
    assert.deepEqual(balance.reasons, ["UNKNOWN_PRODUCER"]);
    assert.deepEqual(detail(branch, coal).targetIds, ids);
    for (const [id, d, t] of [[coal, full, demand], [sand, 3, 2.4]]) {
      const r = detail(branch, id);
      near(r.fullLoadRequiredPerSecond, d);
      near(r.targetRequiredPerSecond, t);
      assert.deepEqual(row(branch, id).reasonCodes, ["UNKNOWN_PRODUCER"]);
      for (const key of ["fullLoadCount", "fullLoadSparePerSecond", "fullLoadCapacityPerSecond", "fullLoadUtilization",
        "targetCount", "targetSparePerSecond", "fullLoadShortfallAtTargetCountPerSecond"]) assert.equal(r[key], null);
    }
    near(detail(branch, silicon).fullLoadUtilization, 0.8);
    near(branch.utilities[0].requiredPerSecond, 30);
  }
});

test("P3 先满载再对照目标用量，煤源产率切换整数台数", async () => {
  for (const rate of [3.5, 23 / 6]) {
    const [branch] = (await balanced({ ...pair, additionalTargets: reserved,
      recipes: [...factories, source("coal-a", coal, rate), source("sand", sand, 4)] })).branches;
    assert.equal(branch.balance.status, "complete");
    assert.deepEqual(branch.balance.reasons, []);
    const r = detail(branch, coal);
    assert.equal(r.fullLoadCount, rate === 3.5 ? 2 : 1);
    near(r.fullLoadCapacityPerSecond, rate === 3.5 ? 7 : rate);
    near(r.fullLoadUtilization, rate === 3.5 ? 23 / 42 : 1);
    near(r.targetRequiredPerSecond, 3.4);
    assert.equal(r.targetCount, 1);
    near(r.targetSparePerSecond, rate - 3.4);
    if (rate === 3.5) {
      near(r.fullLoadSparePerSecond, 19 / 6);
      near(r.fullLoadShortfallAtTargetCountPerSecond, 1 / 3);
    } else {
      assert.equal(r.fullLoadSparePerSecond, 0);
      assert.equal(r.fullLoadShortfallAtTargetCountPerSecond, 0);
    }
    assert.equal(detail(branch, sand).fullLoadCount, 1);
    assert.equal(detail(branch, sand).targetCount, 1);
    near(branch.utilities[0].requiredPerSecond, 30);
  }
});

test("P4 多层共享、重复液体输入、同时作为目标的中间品按拓扑逐层合并", async () => {
  const mid = "item:mid", raw = "liquid:water";
  const water = (v) => ({ ...item(raw, v), type: "liquid" });
  const recipes = [
    recipe("a", 1, [item(mid, 1)], item(graphite, 1)),
    recipe("b", 1, [item(mid, 1)], item(silicon, 1)),
    recipe("mid", 1, [water(1), water(2), item(coal, 0)], item(mid, 1.5)),
  ];
  for (const extra of [false, true]) {
    const targets = [target("b", silicon, 0.4), ...(extra ? [target("m", mid, 0.2)] : [])];
    for (const additionalTargets of [targets, [...targets].reverse()]) {
      const [branch] = (await balanced({ ...single, targetPerSecond: 0.4, recipes, additionalTargets })).branches;
      assert.equal(branch.balance.status, "external");
      assert.equal(branch.balance.rows.length, 4);
      const m = detail(branch, mid), w = detail(branch, raw);
      near(m.fullLoadRequiredPerSecond, extra ? 2.2 : 2);
      assert.equal(m.fullLoadCount, 2);
      near(m.targetRequiredPerSecond, extra ? 1 : 0.8);
      assert.equal(m.targetCount, 1);
      near(w.fullLoadRequiredPerSecond, 6);
      near(w.targetRequiredPerSecond, extra ? 2 : 1.6);
      assert.deepEqual(w.targetIds, extra ? ["b", "m", "primary"] : ["b", "primary"]);
    }
  }
});

test("P5 冲突只影响自身组合，分支或组合超限则全停", async () => {
  const args = { ...complete, recipes: [...complete.recipes, source("coal-b", coal, 2)] };
  const result = await balanced(args);
  assert.equal(result.branchLimitReached, false);
  assert.equal(result.branches.length, 4);
  const good = result.branches.filter((b) => b.balance.status === "complete");
  assert.deepEqual(good.map((b) => [row(b, coal).recipeId, detail(b, coal).fullLoadCount]), [["coal-a", 1], ["coal-b", 2]]);
  for (const branch of result.branches.filter((b) => !good.includes(b))) unavailable(branch, "SHARED_RECIPE_CONFLICT");
  for (const maxBranches of [1, 2, 8]) {
    const limited = await balanced({ ...args, additionalTargets: maxBranches === 8 ? reserved : pair.additionalTargets, maxBranches });
    assert.equal(limited.branchLimitReached, true);
    assert.equal(limited.branches.length, maxBranches);
    for (const branch of limited.branches) unavailable(branch, "BRANCH_LIMIT_REACHED");
  }
  unavailable((await balanced({ ...complete, maxDepth: 0 })).branches[0], "DEPTH_LIMIT_REACHED");
  const cycle = recipe("loop", 1, [item(graphite, 1)], item(coal, 1));
  unavailable((await balanced({ ...single, recipes: [...factories, cycle] })).branches[0], "CYCLE_DETECTED");
  const shared = source("both", graphite, 1);
  shared.outputs.push({ ...item(silicon, 1), basis: "perSecond", outputMode: "co_product" });
  unavailable((await balanced({ ...pair, recipes: [shared] })).branches[0], "SHARED_OUTPUT_UNSUPPORTED");
  for (const field of ["value", "basis"]) {
    const args = structuredClone(complete);
    args.recipes[1].inputs[0][field] = null;
    await reject({ ...args, balance: true }, /^MULTI_INCOMPLETE_DEMAND.*item:coal/);
    await balanced(complete);
  }
});

test("P5a 公开投影与核心条件分开核对，只检查所选配方", async () => {
  const hidden = structuredClone(complete);
  hidden.recipes[1].inputs[0].optional = true;
  hidden.recipes[1].conditions = ["未核实"];
  hidden.recipes[1].outputs[0].probability = 0.5;
  assert.deepEqual(await success({ ...hidden, balance: true }), await success({ ...complete, balance: true }));
  for (const [change, reason] of [
    [(r) => { r.inputs[0].optional = true; }, "OPTIONAL_INPUT_CONDITION"],
    [(r) => { r.conditions = ["未核实"]; }, "CONDITIONAL_RECIPE"],
  ]) {
    const args = structuredClone(complete);
    change(args.recipes[1]);
    unavailable(computeMultiTargetProductionDemand(coreInput(args)).branches[0], reason);
  }
  const mixed = source("mixed", coal, 1);
  mixed.outputs.push({ ...item(sand, 1), outputMode: "probabilistic" });
  unavailable((await balanced({ targetResourceId: coal, targetPerSecond: 1, recipes: [mixed] })).branches[0],
    "PROBABILISTIC_OUTPUT");
  for (const [change, reason] of [
    [(r) => { r.status = "conditional"; }, "CONDITIONAL_RECIPE"],
    [(r) => { r.status = "unknown"; }, "UNKNOWN_RECIPE_STATUS"],
    [(r) => { delete r.status; }, "UNVERIFIED_RECIPE"],
    [(r) => { r.inputs[2].value = null; }, "UTILITY_RATE_UNKNOWN"],
    [(r) => { r.inputs.push({ ...power, type: "heat", resourceId: null, basis: null }); }, "UTILITY_RATE_UNKNOWN"],
    [(r) => { r.outputs[0].outputMode = "probabilistic"; }, "PROBABILISTIC_OUTPUT"],
    [(r) => { r.outputs[0].outputMode = "exclusive"; }, "EXCLUSIVE_OUTPUT"],
    [(r) => { delete r.outputs[0].outputMode; }, "UNKNOWN_OUTPUT_MODE"],
  ]) {
    const args = structuredClone(complete);
    const other = structuredClone(args.recipes[1]);
    other.id = "unverified";
    change(other);
    args.recipes.push(other);
    if (reason.endsWith("_OUTPUT") || reason === "UNKNOWN_OUTPUT_MODE") {
      // 硅产率未知时，另一目标仍要煤，原联算必须拒绝整账。单独算硅再检查组合诊断。
      await reject({ ...args, balance: true }, /^MULTI_INCOMPLETE_DEMAND.*item:coal/);
      delete args.additionalTargets;
      args.targetResourceId = silicon;
    }
    const [ok, bad] = (await balanced(args)).branches;
    assert.equal(ok.balance.status, "complete");
    unavailable(bad, reason);
  }
});

test("P6 浮点临界、极小量、两表传播下溢与旧异常", async () => {
  const args = { targetResourceId: coal, recipes: [source("mine", coal, 0.1)] };
  for (const [targetPerSecond, count] of [[0.1 + 0.2, 3], [0.300000001, 4], [1e-200, 1]]) {
    const r = detail((await balanced({ ...args, targetPerSecond })).branches[0], coal);
    assert.equal(r.fullLoadCount, count);
    assert.equal(r.targetCount, count);
    assert.equal(r.fullLoadShortfallAtTargetCountPerSecond, 0);
    assert.equal(r.targetRequiredPerSecond, targetPerSecond);
    if (count === 3) {
      assert.equal(r.fullLoadSparePerSecond, 0);
      assert.equal(r.fullLoadUtilization, 1);
    }
    if (count === 1) {
      assert.ok(r.fullLoadUtilization > 0);
      near(r.fullLoadUtilization / 1e-199, 1);
    }
  }
  for (const [d, p] of [[1e300, 1e-100], [1e-300, 1e100]]) {
    await reject({ ...args, balance: true, targetPerSecond: d, recipes: [source("mine", coal, p)] }, /^MULTI_NUMERIC_RANGE.*item:coal/);
  }
  await reject({ ...args, balance: true, targetPerSecond: 1e308, recipes: [],
    additionalTargets: [target("more", coal, 1e308)] }, /^MULTI_NUMERIC_RANGE.*item:coal/);
  const utility = structuredClone(pair);
  utility.recipes[1].inputs.splice(2, 1, ...Array(2).fill({ ...power, value: 1e308 }));
  await reject({ ...utility, balance: true }, /^MULTI_NUMERIC_RANGE.*power:electricity/);
  const tiny = recipe("tiny", 1, [item(coal, 1e-200)], item(graphite, 1));
  await reject({ ...single, balance: true, targetPerSecond: 1e-200, recipes: [tiny] }, /^MULTI_NUMERIC_RANGE.*item:coal/);
  // 根树各层单算都非零，仅按 T 连续传播时下溢。
  const upstream = recipe("up", 1, [item(sand, 1e-120)], item(coal, 1));
  const raw = recipe("raw", 1, [item(silicon, 1e-100)], item(sand, 1));
  const chain = { ...single, recipes: [recipe("first", 1, [item(coal, 1e-120)], item(graphite, 1)), upstream, raw] };
  const old = await success(chain);
  const first = old.branches[0].root.inputs[0];
  const second = first.upstream.inputs[0];
  assert.ok([first, second, second.upstream.inputs[0]].every((q) => q.idealRequiredPerSecond > 0));
  await reject({ ...chain, balance: true }, /^MULTI_NUMERIC_RANGE.*item:silicon/);
  // 两笔满载需求之和溢出，目标用量之和仍有限，外供行也必须整次拒绝。
  const huge = [graphite, silicon].map((id) => recipe(id, 1, [item(coal, 1e308)], item(id, 1)));
  await reject({ ...single, targetPerSecond: 0.1, additionalTargets: [target("s", silicon, 0.1)],
    balance: true, recipes: huge }, /^MULTI_NUMERIC_RANGE.*item:coal/);
  for (const duration of [1e-200, 1e200]) {
    const bad = recipe("bad", duration, [], item(coal, 1 / duration));
    await reject({ ...args, balance: true, targetPerSecond: 1, recipes: [bad] }, /^MULTI_NUMERIC_RANGE.*item:coal/);
  }
  await balanced(single);
});

test("P6 同一请求仅加配平字段才超 2 MiB，拒绝后并发开关和预留互不影响", async () => {
  const recipes = Array.from({ length: 5 }, (_, i) => ({
    ...recipe("r" + i, 1, i === 4 ? [] : Array(4).fill(item("item:x" + (i + 1), 1)), item("item:x" + i, 1)),
    producer: "p".repeat(101),
  }));
  const args = { targetResourceId: "item:x0", targetPerSecond: 1, recipes,
    additionalTargets: Array.from({ length: 4 }, (_, i) => target("x" + (i + 1), "item:x0", 1)) };
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value, null, 2));
  assert.ok(bytes({ mode: "multi", ...await multi(args) }) <= 2 ** 21);
  assert.ok(bytes({ mode: "multi", balancePolicy: "fullLoad", ...computeMultiTargetProductionDemand(coreInput(args)) }) > 2 ** 21);
  await reject({ ...args, balance: true }, /2 MiB.*缩小/);
  const [normal, extra, old] = await Promise.all([balanced(pair), balanced({ ...pair, additionalTargets: reserved }),
    multi({ ...pair, balance: false })]);
  near(detail(normal.branches[0], coal).targetRequiredPerSecond, 2.4);
  near(detail(extra.branches[0], coal).targetRequiredPerSecond, 3.4);
  assert.ok(!("balance" in old.branches[0]));
});

test("P6a 校核原始比值，拒绝旧容差少配，保留旧调用", async () => {
  const args = { targetResourceId: coal, targetPerSecond: 2 ** 40, recipes: [source("mine", coal, 1)] };
  for (const targetPerSecond of [2 ** 50, 2 ** 53, 2 ** 48 + 0.125]) {
    const big = { ...args, targetPerSecond };
    const old = await success(big);
    assert.deepEqual(old, roundTrip(computeProductionDemand(big)));
    assert.deepEqual(await success({ ...big, balance: false }), old);
    await reject({ ...big, balance: true }, /^MULTI_NUMERIC_RANGE.*item:coal/);
    const r = detail((await balanced(args)).branches[0], coal);
    assert.equal(r.fullLoadCount, 2 ** 40);
    assert.equal(r.targetCount, 2 ** 40);
    assert.equal(r.fullLoadShortfallAtTargetCountPerSecond, 0);
  }
  // 满载表精确整数，只有目标表的非整数被旧容差吞掉。
  const large = recipe("large", 1, [item(coal, 2 ** 49)], item(graphite, 1));
  await reject({ ...single, targetPerSecond: 0.5 + 2 ** -52, balance: true,
    recipes: [large, ...args.recipes] }, /^MULTI_NUMERIC_RANGE.*item:coal/);
  // 单根安全，合计后不安全；有截断也不能绕过台数校核。
  await reject({ ...args, targetPerSecond: 2 ** 49, balance: true,
    additionalTargets: [target("more", coal, 2 ** 49)] }, /^MULTI_NUMERIC_RANGE.*item:coal/);
  await reject({ ...args, targetPerSecond: 2 ** 50, balance: true,
    recipes: [...args.recipes, source("other", coal, 1)], maxBranches: 1 }, /^MULTI_NUMERIC_RANGE.*item:coal/);
});

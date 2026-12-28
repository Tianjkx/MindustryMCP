import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const serverEntry = path.join(repositoryRoot, "mcp-server", "dist", "index.js");

// Serpulo 采用最短可用生产来源；Erekir 另行核对其墙矿直接来源。
const coreResources = [
  ["copper", "item", "raw_material"],
  ["lead", "item", "raw_material"],
  ["sand", "item", "raw_material"],
  ["coal", "item", "raw_material"],
  ["titanium", "item", "raw_material"],
  ["thorium", "item", "raw_material"],
  ["water", "liquid", "raw_material"],
  ["oil", "liquid", "raw_material"],
  ["graphite", "item", "primary_product"],
  ["silicon", "item", "primary_product"],
  ["metaglass", "item", "primary_product"],
  ["spore-pod", "item", "primary_product"],
  ["pyratite", "item", "primary_product"],
  ["plastanium", "item", "primary_product"],
  ["cryofluid", "liquid", "primary_product"],
  ["blast-compound", "item", "advanced_product"],
  ["phase-fabric", "item", "primary_product"],
  ["surge-alloy", "item", "advanced_product"],
];

// 将 MCP 文本响应解析成知识工具返回的 JSON 对象。
function parseToolJson(response) {
  const text = response.content?.[0]?.text ?? "{}";
  return JSON.parse(text);
}

// 未知状态下的数值字段不得伪装成零。
function assertUnknownNumericsNotZero(value, unknownAncestor = false) {
  if (Array.isArray(value)) {
    for (const entry of value) assertUnknownNumericsNotZero(entry, unknownAncestor);
    return;
  }
  if (!value || typeof value !== "object") return;
  const isUnknown = unknownAncestor || value.status === "unknown";
  if (isUnknown) {
    for (const key of ["hardness", "value", "weight", "probability", "outputPerSecond"]) {
      if (Object.hasOwn(value, key)) assert.notEqual(value[key], 0, `未知字段 ${key} 不应写成 0`);
    }
  }
  for (const child of Object.values(value)) assertUnknownNumericsNotZero(child, isUnknown);
}

// 核对生产链响应的必需字段和每条边的循环标记。
function assertChainShape(chain, planetScope) {
  assert.equal(chain.planetScope, planetScope);
  assert.ok(chain.resource && typeof chain.resource.id === "string");
  assert.ok(chain.classification && typeof chain.classification.category === "string");
  assert.ok(Array.isArray(chain.classification.decisionBasis));
  assert.ok(Array.isArray(chain.producers));
  assert.ok(chain.uses && Array.isArray(chain.uses.recipeInput));
  assert.ok(Array.isArray(chain.uses.buildCost));
  assert.ok(Array.isArray(chain.uses.fuelOrAmmo));
  assert.ok(Array.isArray(chain.uses.unitInput));
  assert.ok(chain.upstreamGraph && Array.isArray(chain.upstreamGraph.nodes));
  assert.ok(Array.isArray(chain.upstreamGraph.edges));
  assert.equal(typeof chain.upstreamGraph.cycle, "boolean");
  assert.equal(typeof chain.upstreamGraph.truncated, "boolean");
  assert.ok(
    chain.upstreamGraph.truncationReason === null || typeof chain.upstreamGraph.truncationReason === "string",
  );
  for (const edge of chain.upstreamGraph.edges) assert.equal(typeof edge.cycle, "boolean");
  assert.equal(chain.capabilities.provider, "vanilla-v8");
  assert.equal(chain.capabilities.tmiAvailable, false);
  assertUnknownNumericsNotZero(chain);

  // 液体没有物品硬度，契约必须保留 null，不能伪造数值零。
  if (chain.kind === "liquid") assert.equal(chain.resource.hardness, null);
}

// 通过 MCP stdio 启动隔离服务端并调用已注册的知识工具。
async function main() {
  const requestedGamePort = process.env.MINDUSTRY_GAME_PORT?.trim() || "16567";
  const gamePort = Number(requestedGamePort);
  assert.ok(Number.isInteger(gamePort) && gamePort >= 1 && gamePort <= 65535, "MINDUSTRY_GAME_PORT 无效");

  const transport = new StdioClientTransport({
    command: process.env.NODE_BINARY?.trim() || "node",
    args: [serverEntry],
    env: { ...process.env, MINDUSTRY_GAME_PORT: String(gamePort) },
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-knowledge-contract-check", version: "0.1.0" });
  let startedByCheck = false;

  await client.connect(transport);
  try {
    const availableTools = await client.listTools();
    assert.ok(availableTools.tools.some((tool) => tool.name === "get_production_chain"),
      "MCP 未注册 get_production_chain");

    const launchResponse = await client.callTool({ name: "launch_server", arguments: { godMode: false } });
    assert.ok(!launchResponse.isError, `launch_server 失败: ${launchResponse.content?.[0]?.text ?? "未知错误"}`);
    const launchResult = parseToolJson(launchResponse);
    startedByCheck = !launchResult.alreadyRunning;

    let checkedSerpulo = 0;
    for (const [name, kind, expectedCategory] of coreResources) {
      const response = await client.callTool({
        name: "get_production_chain",
        arguments: { name, kind, planet: "serpulo" },
      });
      assert.ok(!response.isError, `Serpulo ${name} 查询失败: ${response.content?.[0]?.text ?? "未知错误"}`);
      const chain = parseToolJson(response);
      assertChainShape(chain, "serpulo");
      assert.equal(chain.classification.category, expectedCategory, `Serpulo ${name} 分类不符`);
      if (expectedCategory === "raw_material") assert.equal(chain.classification.directSource, true);
      checkedSerpulo++;
    }
    assert.equal(checkedSerpulo, 18);

    const erekirGraphiteResponse = await client.callTool({
      name: "get_production_chain",
      arguments: { name: "graphite", kind: "item", planet: "erekir" },
    });
    assert.ok(!erekirGraphiteResponse.isError,
      `Erekir graphite 查询失败: ${erekirGraphiteResponse.content?.[0]?.text ?? "未知错误"}`);
    const erekirGraphite = parseToolJson(erekirGraphiteResponse);
    assertChainShape(erekirGraphite, "erekir");
    assert.equal(erekirGraphite.classification.category, "raw_material");
    assert.equal(erekirGraphite.classification.directSource, true);
    assert.ok(erekirGraphite.producers.some((recipe) => recipe.metadata?.source === "beamDrill"),
      "Erekir graphite 缺少 BeamDrill 墙矿路线");

    const truncatedResponse = await client.callTool({
      name: "get_production_chain",
      arguments: { name: "copper", kind: "item", planet: "serpulo", maxDepth: 0 },
    });
    assert.ok(!truncatedResponse.isError,
      `截断边界查询失败: ${truncatedResponse.content?.[0]?.text ?? "未知错误"}`);
    const truncatedChain = parseToolJson(truncatedResponse);
    assertChainShape(truncatedChain, "serpulo");
    assert.equal(truncatedChain.upstreamGraph.truncated, true);
    assert.ok(typeof truncatedChain.upstreamGraph.truncationReason === "string");

    console.log(`KNOWLEDGE_CONTRACT_OK serpuloResources=${checkedSerpulo} erekirGraphite=wallOre truncated=true gamePort=${gamePort}`);
  } finally {
    if (startedByCheck) {
      try {
        await client.callTool({ name: "stop_runtime", arguments: { target: "server" } });
      } catch (error) {
        console.error(`隔离服务端停止失败: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await client.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});

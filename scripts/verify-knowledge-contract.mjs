import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const serverEntry = path.join(repositoryRoot, "mcp-server", "dist", "index.js");
const bridgeJarSource = path.join(repositoryRoot, "bridge-mod", "build", "libs", "mindustry-mcp-bridge.jar");
const serverJarSource = process.env.MINDUSTRY_SERVER_JAR?.trim()
  || path.join(repositoryRoot, "runtime", "jars", "server-release.jar");
const clientJarSource = process.env.MINDUSTRY_CLIENT_JAR?.trim()
  || path.join(repositoryRoot, "runtime", "jars", "Mindustry.jar");
const requestedTmiJar = process.env.MINDUSTRY_TMI_JAR?.trim();
const localTmiJar = requestedTmiJar || path.join(
  repositoryRoot,
  "runtime",
  "client-data",
  "Mindustry",
  "mods",
  "TooManyItems-3.3.jar",
);
const comparisonResources = ["graphite", "coal", "copper", "lead", "silicon", "metaglass"];
const comparisonPlanets = ["serpulo", "all", "erekir"];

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

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const { port } = address;
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return port;
}

async function waitFor(predicate, description, timeoutMs = 90_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) return;
    await delay(200);
  }
  throw new Error(`等待超时: ${description}`);
}

function processTail(buffer, chunk) {
  buffer.text += chunk.toString("utf8");
  if (buffer.text.length > 80_000) buffer.text = buffer.text.slice(-80_000);
}

function parseToolJson(response, toolName) {
  const text = response.content?.find((item) => item.type === "text")?.text ?? "{}";
  if (response.isError) throw new Error(`${toolName} 失败: ${text}`);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${toolName} 返回非法 JSON: ${text}`, { cause: error });
  }
}

function capabilitySource(chain) {
  return chain.capabilities?.source ?? chain.capabilities?.provider ?? null;
}

// 未知数值仍不能写成零；原始 craftTime=0 是被保留的来源字段，不是计算结果。
function assertUnknownNumericsNotZero(value, unknownAncestor = false) {
  if (Array.isArray(value)) {
    for (const entry of value) assertUnknownNumericsNotZero(entry, unknownAncestor);
    return;
  }
  if (!value || typeof value !== "object") return;
  const isUnknown = unknownAncestor || value.status === "unknown";
  const isRawTime = typeof value.unit === "string" && typeof value.basis === "string"
    && Object.hasOwn(value, "value") && Object.hasOwn(value, "unit") && Object.hasOwn(value, "basis");
  if (isUnknown) {
    for (const key of ["hardness", "value", "weight", "probability", "outputPerSecond"]) {
      if (isRawTime && key === "value") continue;
      if (Object.hasOwn(value, key)) assert.notEqual(value[key], 0, `未知字段 ${key} 不应写成 0`);
    }
  }
  for (const child of Object.values(value)) assertUnknownNumericsNotZero(child, isUnknown);
}

function assertChainShape(chain, planetScope, expectedSource) {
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
  assert.ok(chain.upstreamGraph.truncationReason === null
    || typeof chain.upstreamGraph.truncationReason === "string");
  for (const edge of chain.upstreamGraph.edges) assert.equal(typeof edge.cycle, "boolean");
  assert.equal(capabilitySource(chain), expectedSource);
  assertUnknownNumericsNotZero(chain);

  if (chain.kind === "liquid") assert.equal(chain.resource.hardness, null);
}

function producerIds(chain) {
  return [...new Set(chain.producers.map((recipe) => recipe.id).filter((id) => typeof id === "string"))].sort();
}

function producerBlockNames(chain) {
  return [...new Set(chain.producers.map((recipe) => recipe.metadata?.block)
    .filter((name) => typeof name === "string" && name.length > 0))].sort();
}

async function waitForBridgeInfo(filePath, child, output, expectedHeadless) {
  let info = null;
  await waitFor(async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Mindustry 在 Bridge 就绪前退出 (exitCode=${child.exitCode}, signal=${child.signalCode})\n${output.text}`);
    }
    try {
      info = JSON.parse(await fs.readFile(filePath, "utf8"));
      return Number.isInteger(info.port) && typeof info.token === "string";
    } catch (error) {
      if (error?.code === "ENOENT" || error instanceof SyntaxError) return false;
      throw error;
    }
  }, `Bridge ${expectedHeadless ? "headless" : "desktop"} 就绪`);
  assert.equal(info.headless, expectedHeadless, "Mindustry 运行模式不符");
  assert.equal(info.godMode, false, "隔离对照不应启用 godMode");
  return info;
}

async function waitForProcessExit(child, timeoutMs = 15_000) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return Promise.race([
    new Promise((resolve) => child.once("exit", () => resolve(true))),
    delay(timeoutMs).then(() => false),
  ]);
}

async function stopProcess(child, label) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  if (!(await waitForProcessExit(child))) {
    throw new Error(`${label} 未退出；保留隔离目录以便排查。`);
  }
}

function isWithin(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

async function startIsolatedGame({ kind, jarSource, tmiJar }) {
  const sandboxRoot = await fs.mkdtemp(path.join(os.tmpdir(), `mindustry-knw-03-01-${kind}-`));
  const isHeadless = kind === "vanilla-headless";
  const instanceDirectory = path.join(sandboxRoot, "instance");
  const modsDirectory = isHeadless
    ? path.join(instanceDirectory, "config", "mods")
    : path.join(sandboxRoot, "appdata", "Mindustry", "mods");
  const bridgeInfoFile = path.join(sandboxRoot, "bridge-info.json");
  const jarCopy = path.join(sandboxRoot, path.basename(jarSource));
  const bridgePort = await reservePort();
  const gamePort = await reservePort();
  let child = null;
  let safeToRemove = true;
  const output = { text: "" };

  try {
    await Promise.all([
      fs.mkdir(instanceDirectory, { recursive: true }),
      fs.mkdir(modsDirectory, { recursive: true }),
    ]);
    await fs.copyFile(jarSource, jarCopy);
    await fs.copyFile(bridgeJarSource, path.join(modsDirectory, "mindustry-mcp-bridge.jar"));
    if (tmiJar) await fs.copyFile(tmiJar, path.join(modsDirectory, "TooManyItems-3.3.jar"));

    const appData = path.join(sandboxRoot, "appdata");
    const localAppData = path.join(sandboxRoot, "localappdata");
    const userProfile = path.join(sandboxRoot, "userprofile");
    const javaHome = path.join(sandboxRoot, "java-home");
    const env = {
      ...process.env,
      APPDATA: appData,
      LOCALAPPDATA: localAppData,
      USERPROFILE: userProfile,
      XDG_DATA_HOME: path.join(sandboxRoot, "xdg-data"),
      MINDUSTRY_MCP_BRIDGE_FILE: bridgeInfoFile,
      MINDUSTRY_MCP_GOD_MODE: "false",
      MINDUSTRY_MCP_PORT: String(bridgePort),
    };
    await Promise.all([appData, localAppData, userProfile, javaHome, env.XDG_DATA_HOME]
      .map((directory) => fs.mkdir(directory, { recursive: true })));

    const java = process.env.JAVA?.trim()
      || (process.env.JAVA_HOME
        ? path.join(process.env.JAVA_HOME, "bin", process.platform === "win32" ? "java.exe" : "java")
        : "java");
    child = spawn(java, [`-Duser.home=${javaHome}`, "-jar", jarCopy], {
      cwd: instanceDirectory,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.on("error", (error) => processTail(output, `\nspawn error: ${error.message}\n`));
    child.stdout?.on("data", (chunk) => processTail(output, chunk));
    child.stderr?.on("data", (chunk) => processTail(output, chunk));

    if (isHeadless && child.stdin && !child.stdin.destroyed) {
      child.stdin.write(`config port ${gamePort}\n`);
    }
    const bridgeInfo = await waitForBridgeInfo(bridgeInfoFile, child, output, isHeadless);
    assert.ok(isWithin(sandboxRoot, bridgeInfo.dataDir), "Mindustry dataDir 越出隔离临时目录");
    console.log(`INSTANCE_READY kind=${kind} pid=${child.pid} headless=${bridgeInfo.headless}`
      + ` bridgePort=${bridgeInfo.port} gamePort=${gamePort} dataDirIsolated=true`);
    return { sandboxRoot, bridgeInfoFile, bridgeInfo, bridgePort, gamePort, child, output };
  } catch (error) {
    if (child) {
      try {
        await stopProcess(child, kind);
      } catch (stopError) {
        safeToRemove = false;
        throw new Error(`${error instanceof Error ? error.message : String(error)}; ${stopError}`);
      }
    }
    throw error;
  } finally {
    if (safeToRemove && (!child || child.exitCode !== null || child.signalCode !== null)) {
      await fs.rm(sandboxRoot, { recursive: true, force: true });
      if (child) child.__knwSandboxRemoved = true;
    }
  }
}

async function withMcpClient(instance, callback) {
  const transport = new StdioClientTransport({
    command: process.env.NODE_BINARY?.trim() || process.execPath,
    args: [serverEntry],
    env: {
      ...process.env,
      MINDUSTRY_MCP_BRIDGE_FILE: instance.bridgeInfoFile,
      MINDUSTRY_MCP_PORT: String(instance.bridgePort),
    },
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-knowledge-contract-check", version: "0.2.0" });
  try {
    await client.connect(transport);
    const availableTools = await client.listTools();
    assert.ok(availableTools.tools.some((tool) => tool.name === "get_production_chain"),
      "MCP 未注册 get_production_chain");
    return await callback(client);
  } finally {
    await client.close();
  }
}

async function callChain(client, name, kind, planet, extra = {}) {
  return parseToolJson(await client.callTool({
    name: "get_production_chain",
    arguments: { name, kind, planet, ...extra },
  }), "get_production_chain");
}

async function runVanillaContract(client) {
  let checkedSerpulo = 0;
  for (const [name, kind, expectedCategory] of coreResources) {
    const chain = await callChain(client, name, kind, "serpulo");
    assertChainShape(chain, "serpulo", "vanilla-v8");
    assert.equal(chain.classification.category, expectedCategory, `Serpulo ${name} 分类不符`);
    if (expectedCategory === "raw_material") assert.equal(chain.classification.directSource, true);
    checkedSerpulo++;
  }
  assert.equal(checkedSerpulo, 18);

  const erekirGraphite = await callChain(client, "graphite", "item", "erekir");
  assertChainShape(erekirGraphite, "erekir", "vanilla-v8");
  assert.equal(erekirGraphite.classification.category, "raw_material");
  assert.equal(erekirGraphite.classification.directSource, true);
  assert.ok(erekirGraphite.producers.some((recipe) => recipe.metadata?.source === "beamDrill"),
    "Erekir graphite 缺少 BeamDrill 墙矿路线");

  const truncatedChain = await callChain(client, "copper", "item", "serpulo", { maxDepth: 0 });
  assertChainShape(truncatedChain, "serpulo", "vanilla-v8");
  assert.equal(truncatedChain.upstreamGraph.truncated, true);
  assert.ok(typeof truncatedChain.upstreamGraph.truncationReason === "string");

  const matrix = new Map();
  for (const planet of comparisonPlanets) {
    for (const resource of comparisonResources) {
      const chain = await callChain(client, resource, "item", planet);
      assertChainShape(chain, planet, "vanilla-v8");
      matrix.set(`${planet}:${resource}`, {
        planet,
        resource,
        source: "vanilla-v8",
        tmiRecipeCount: null,
        producerCount: chain.producers.length,
        producerIds: producerIds(chain),
        producerBlocks: producerBlockNames(chain),
      });
    }
  }
  return { matrix, checkedSerpulo, erekirGraphiteProducers: erekirGraphite.producers.length };
}

async function runTmiContract(client, vanillaMatrix) {
  const matrix = new Map();
  let providerState = null;
  for (const planet of comparisonPlanets) {
    for (const resource of comparisonResources) {
      const chain = await callChain(client, resource, "item", planet);
      const source = capabilitySource(chain);
      assert.ok(source === "tmi-3.3" || source === "vanilla-v8", `未知 knowledge source: ${source}`);
      assertChainShape(chain, planet, source);
      const currentState = {
        source,
        tmiAvailable: chain.capabilities.tmiAvailable === true || chain.capabilities.tmiAvailable === "true",
        degradedReason: chain.capabilities.degradedReason ?? null,
        tmiRecipeCount: chain.capabilities.tmiRecipeCount ?? null,
      };
      if (providerState === null) providerState = currentState;
      else assert.deepEqual(currentState, providerState, "同一 TMI 运行的 provider 能力在查询间变化");

      if (source === "tmi-3.3") {
        assert.ok(Number(currentState.tmiRecipeCount) > 0, "TMI source 缺少 tmiRecipeCount");
        for (const recipe of chain.producers) {
          const declaredScope = recipe.metadata?.planetScope;
          assert.ok(typeof declaredScope === "string" && declaredScope.length > 0,
            `TMI producer ${recipe.id} 缺少 planetScope`);
          if (planet !== "all") {
            const scopes = declaredScope.split(",").map((scope) => scope.trim());
            assert.ok(scopes.includes("all") || scopes.includes(planet),
              `TMI producer ${recipe.id} 跨星球泄漏到 ${planet}: ${declaredScope}`);
          }
          assert.notEqual(recipe.status, "verified", `TMI producer ${recipe.id} 被默认标成 verified`);
          assert.ok(Array.isArray(recipe.conditions) && recipe.conditions.length > 0,
            `TMI producer ${recipe.id} 没有写出适用条件`);
          for (const output of recipe.outputs ?? []) {
            assert.ok(["co_product", "exclusive", "probabilistic", "unknown", null].includes(output.outputMode),
              `TMI producer ${recipe.id} 有无法识别的 outputMode`);
          }
        }
      }

      matrix.set(`${planet}:${resource}`, {
        planet,
        resource,
        source,
        tmiRecipeCount: currentState.tmiRecipeCount,
        producerCount: chain.producers.length,
        producerIds: producerIds(chain),
        producerBlocks: producerBlockNames(chain),
      });
    }
  }
  assert.ok(providerState, "TMI 对照矩阵为空");
  if (providerState.source === "tmi-3.3") {
    assert.equal(providerState.tmiAvailable, true);
    assert.equal(providerState.degradedReason, null);
    for (const planet of comparisonPlanets) {
      for (const resource of comparisonResources) {
        const key = `${planet}:${resource}`;
        assert.deepEqual(matrix.get(key).producerBlocks, vanillaMatrix.get(key).producerBlocks,
          `${key} 的 TMI/Vanilla 生产方块集合不一致`);
      }
    }
    for (const resource of ["graphite", "coal"]) {
      const serpulo = matrix.get(`serpulo:${resource}`).producerIds;
      const erekir = matrix.get(`erekir:${resource}`).producerIds;
      assert.notDeepEqual(serpulo, erekir, `${resource} 的 TMI Serpulo/Erekir 路线仍完全相同`);
      const all = matrix.get(`all:${resource}`).producerIds;
      assert.ok(serpulo.every((id) => all.includes(id)), `${resource} 的 all 范围缺少 Serpulo producer`);
      assert.ok(erekir.every((id) => all.includes(id)), `${resource} 的 all 范围缺少 Erekir producer`);
    }
  } else {
    assert.equal(providerState.tmiAvailable, false);
    assert.ok(typeof providerState.degradedReason === "string" && providerState.degradedReason.length > 0,
      "TMI 整包回退没有非空原因");
    assert.ok(["PLANET_SCOPE_UNKNOWN", "INCOMPLETE_RECIPE", "API_SHAPE_MISMATCH", "REFLECTION_FAILURE"]
      .includes(providerState.degradedReason), `未预期的桌面 TMI 降级原因: ${providerState.degradedReason}`);
  }
  return { matrix, providerState };
}

function formatComparison(vanillaMatrix, tmiMatrix, providerState) {
  const lines = [
    "planet  resource   TMI source     TMI recipes  TMI branches  TMI blocks  Vanilla blocks",
    "------  --------   ------------   -----------  ------------  ----------  --------------",
  ];
  for (const planet of comparisonPlanets) {
    for (const resource of comparisonResources) {
      const vanilla = vanillaMatrix.get(`${planet}:${resource}`);
      const tmi = tmiMatrix.get(`${planet}:${resource}`);
      lines.push(`${planet.padEnd(7)} ${resource.padEnd(10)} ${String(tmi.source).padEnd(14)}`
        + ` ${String(tmi.tmiRecipeCount ?? "-").padEnd(11)} ${String(tmi.producerCount).padEnd(13)}`
        + ` ${String(tmi.producerBlocks.length).padEnd(11)} ${vanilla.producerBlocks.length}`);
    }
  }
  lines.push(`provider tmiAvailable=${providerState.tmiAvailable}`
    + ` degradedReason=${providerState.degradedReason ?? "none"}`);
  return lines.join("\n");
}

async function run() {
  await Promise.all([fs.access(serverJarSource), fs.access(clientJarSource), fs.access(bridgeJarSource), fs.access(serverEntry)]);
  const tmiAvailable = await fs.access(localTmiJar).then(() => true, () => false);
  const vanillaInstance = await startIsolatedGame({ kind: "vanilla-headless", jarSource: serverJarSource, tmiJar: null });
  let vanillaResult;
  try {
    vanillaResult = await withMcpClient(vanillaInstance, runVanillaContract);
  } finally {
    await stopProcess(vanillaInstance.child, "Vanilla headless Mindustry");
    await fs.rm(vanillaInstance.sandboxRoot, { recursive: true, force: true });
    console.log("TEMP_CLEANUP_OK kind=vanilla-headless processStopped=true directoryRemoved=true");
  }

  if (!tmiAvailable) {
    console.log("TMI_DESKTOP_SKIPPED reason=TooManyItems-3.3.jar-not-found");
    console.log(`KNOWLEDGE_CONTRACT_OK serpuloResources=${vanillaResult.checkedSerpulo}`
      + ` erekirGraphiteProducers=${vanillaResult.erekirGraphiteProducers} tmiDesktop=false`);
    return;
  }

  const tmiInstance = await startIsolatedGame({ kind: "tmi-desktop", jarSource: clientJarSource, tmiJar: localTmiJar });
  let tmiResult;
  try {
    tmiResult = await withMcpClient(tmiInstance, (client) => runTmiContract(client, vanillaResult.matrix));
  } finally {
    await stopProcess(tmiInstance.child, "TMI desktop Mindustry");
    await fs.rm(tmiInstance.sandboxRoot, { recursive: true, force: true });
    console.log("TEMP_CLEANUP_OK kind=tmi-desktop processStopped=true directoryRemoved=true");
  }

  console.log("TMI_VANILLA_COMPARISON_BEGIN");
  console.log(formatComparison(vanillaResult.matrix, tmiResult.matrix, tmiResult.providerState));
  console.log("TMI_VANILLA_COMPARISON_END");
  console.log(`KNOWLEDGE_CONTRACT_OK serpuloResources=${vanillaResult.checkedSerpulo}`
    + ` erekirGraphiteProducers=${vanillaResult.erekirGraphiteProducers}`
    + ` tmiSource=${tmiResult.providerState.source}`
    + ` tmiRecipeCount=${tmiResult.providerState.tmiRecipeCount ?? "none"}`);
}

run().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});

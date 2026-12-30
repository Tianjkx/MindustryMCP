import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";
import { BridgeClient } from "../mcp-server/dist/bridgeClient.js";
import { BridgePlanningClient, BridgePlanningError } from "../mcp-server/dist/planning/bridgePlanningClient.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverJarSource = process.env.MINDUSTRY_SERVER_JAR
  ? path.resolve(process.env.MINDUSTRY_SERVER_JAR)
  : path.join(repoRoot, "runtime", "jars", "server-release.jar");
const bridgeJarSource = path.join(repoRoot, "bridge-mod", "build", "libs", "mindustry-mcp-bridge.jar");
const mcpEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");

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
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return address.port;
}

async function waitFor(predicate, description, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await delay(200);
  }
  throw new Error(`等待超时: ${description}`);
}

async function waitForPort(port) {
  await waitFor(() => new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
    socket.setTimeout(500, () => { socket.destroy(); resolve(false); });
  }), `隔离 Mindustry 游戏端口 ${port}`);
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    delay(10_000),
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    throw new Error("隔离 Mindustry 服务端未退出；临时目录会保留供诊断。");
  }
}

function parseBounds(value) {
  const match = /^(-?\d+),(-?\d+)\.\.(-?\d+),(-?\d+)$/.exec(value ?? "");
  assert.ok(match, `矿簇 bounds 格式无效: ${value}`);
  return { minX: Number(match[1]), minY: Number(match[2]), maxX: Number(match[3]), maxY: Number(match[4]) };
}

function isBridgePlanningError(error, code) {
  return error instanceof BridgePlanningError && error.code === code;
}

async function main() {
  await fs.access(serverJarSource);
  await fs.access(bridgeJarSource);
  await fs.access(mcpEntry);

  const sandboxRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mindustry-l2-planning-"));
  const instanceDir = path.join(sandboxRoot, "instance");
  const modsDir = path.join(instanceDir, "config", "mods");
  const bridgeInfoFile = path.join(instanceDir, "config", "mindustry-mcp", "bridge-info.json");
  const serverJarCopy = path.join(sandboxRoot, "server-release.jar");
  const bridgeJarCopy = path.join(modsDir, "mindustry-mcp-bridge.jar");
  const gamePort = await reservePort();
  let bridgePort = await reservePort();
  while (bridgePort === gamePort) bridgePort = await reservePort();

  let serverProcess;
  let mcpClient;
  let bridgeClient;
  let serverOutput = "";
  let safeToClean = true;
  try {
    await fs.mkdir(modsDir, { recursive: true });
    await fs.mkdir(path.dirname(bridgeInfoFile), { recursive: true });
    await fs.copyFile(serverJarSource, serverJarCopy);
    await fs.copyFile(bridgeJarSource, bridgeJarCopy);

    const env = {
      ...process.env,
      MINDUSTRY_MCP_BRIDGE_FILE: bridgeInfoFile,
      MINDUSTRY_MCP_GOD_MODE: "false",
      MINDUSTRY_MCP_PORT: String(bridgePort),
      APPDATA: path.join(sandboxRoot, "appdata"),
      LOCALAPPDATA: path.join(sandboxRoot, "localappdata"),
      USERPROFILE: path.join(sandboxRoot, "userprofile"),
      XDG_DATA_HOME: path.join(sandboxRoot, "xdg-data"),
    };
    await Promise.all([
      fs.mkdir(env.APPDATA, { recursive: true }),
      fs.mkdir(env.LOCALAPPDATA, { recursive: true }),
      fs.mkdir(env.USERPROFILE, { recursive: true }),
      fs.mkdir(env.XDG_DATA_HOME, { recursive: true }),
    ]);

    serverProcess = spawn(process.env.JAVA ?? "java", [
      "-Duser.home=" + path.join(sandboxRoot, "java-home"), "-jar", serverJarCopy,
    ], { cwd: instanceDir, env, stdio: ["pipe", "pipe", "pipe"] });
    serverProcess.stdout.setEncoding("utf8");
    serverProcess.stderr.setEncoding("utf8");
    serverProcess.stdout.on("data", (chunk) => { serverOutput = (serverOutput + chunk).slice(-24_000); });
    serverProcess.stderr.on("data", (chunk) => { serverOutput = (serverOutput + chunk).slice(-24_000); });
    serverProcess.once("error", (error) => { serverOutput += `\nspawn error: ${error.message}`; });

    let bridgeInfo;
    await waitFor(async () => {
      try {
        bridgeInfo = JSON.parse(await fs.readFile(bridgeInfoFile, "utf8"));
        return bridgeInfo.port === bridgePort && bridgeInfo.host === "127.0.0.1"
          && bridgeInfo.pid === serverProcess.pid && bridgeInfo.godMode === false;
      } catch {
        return false;
      }
    }, "隔离 Bridge 启动、loopback 监听与 godMode=false");

    serverProcess.stdin.write(`config port ${gamePort}\n`);
    serverProcess.stdin.write("host\n");
    await waitForPort(gamePort);

    process.env.MINDUSTRY_MCP_BRIDGE_FILE = bridgeInfoFile;
    bridgeClient = new BridgeClient([bridgeInfoFile]);
    const planning = new BridgePlanningClient(bridgeClient);

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [mcpEntry],
      env: { ...process.env, MINDUSTRY_MCP_BRIDGE_FILE: bridgeInfoFile },
      stderr: "pipe",
    });
    mcpClient = new Client({ name: "verify-l2-planning-bridge", version: "0.1.0" });
    await mcpClient.connect(transport);
    const publicTools = (await mcpClient.listTools()).tools ?? [];
    assert.equal(publicTools.length, 84, "L2 内部桥接不能改变公开 MCP 工具数量");
    assert.equal(publicTools.some((tool) => tool.name.startsWith("l2_planning.")), false,
      "L2 内部 RPC 不能出现在公开 MCP 工具表");

    const mapResult = await bridgeClient.call("list_maps", { filter: "default" });
    const map = mapResult.maps?.find((candidate) => candidate.supportsSurvival && candidate.custom === false);
    assert.ok(map, "隔离 server-release.jar 未提供内置生存地图");
    await bridgeClient.call("load_map", { mapName: map.name, mode: "survival" });
    await bridgeClient.call("set_paused", { paused: true });
    const state = await bridgeClient.call("get_game_state");
    assert.equal(state.godMode, false);
    assert.ok(state.headless);
    assert.equal(state.paused, true, "一致性验证期间隔离世界必须暂停，避免 envelope 在采样后推进一 tick");
    assert.ok(state.primaryCore);

    const overview = await bridgeClient.call("get_map_overview", { minClusterSize: 4, maxClustersPerOre: 10 });
    const copper = overview.oreClusters?.copper?.[0];
    assert.ok(copper, "隔离默认地图未找到可用于 L2 矿簇扫描的铜矿簇");
    const oreBounds = parseBounds(copper.bounds);
    const bounds = {
      x: Math.max(0, oreBounds.minX - 3),
      y: Math.max(0, oreBounds.minY - 3),
      width: Math.min(state.mapWidth, oreBounds.maxX + 4) - Math.max(0, oreBounds.minX - 3),
      height: Math.min(state.mapHeight, oreBounds.maxY + 4) - Math.max(0, oreBounds.minY - 3),
    };
    assert.ok(bounds.width > 0 && bounds.height > 0 && bounds.width * bounds.height <= 4096,
      "铜矿簇范围无法装入单次有界扫描");

    const region = await planning.getSnapshot({ bounds });
    assert.equal(region.status, "CURRENT");
    assert.equal(region.regionTruncated, false);
    const oreTiles = region.tiles.filter((tile) => tile.oreName === "copper");
    assert.ok(oreTiles.length > 0);
    const seed = oreTiles.find((tile) => [
      region.tiles.find((next) => next.x === tile.x + 1 && next.y === tile.y)?.oreName,
      region.tiles.find((next) => next.x === tile.x - 1 && next.y === tile.y)?.oreName,
      region.tiles.find((next) => next.x === tile.x && next.y === tile.y + 1)?.oreName,
      region.tiles.find((next) => next.x === tile.x && next.y === tile.y - 1)?.oreName,
    ].includes("copper")) ?? oreTiles[0];
    const snapshotRequest = { bounds, seed: { x: seed.x, y: seed.y }, maxScanTiles: 2048 };
    const snapshot = await planning.getSnapshot(snapshotRequest);
    assert.ok(snapshot.snapshotRef);
    assert.equal(snapshot.scan.scanComplete, true, "完整铜矿簇扫描不应标成截断");
    assert.equal(snapshot.scan.coverageRatio, null, "扫描完整不能冒充钻头覆盖率");

    const capped = await planning.getSnapshot({ ...snapshotRequest, maxScanTiles: 1 });
    assert.equal(capped.scan.truncated, true, "单格 BFS 上限必须显示截断");
    assert.equal(capped.scan.scanComplete, false);
    assert.equal(capped.scan.maxTiles, 1, "wire DTO 必须回传实际请求的 BFS 上限，后续求值不能扩大扫描范围");
    assert.equal(capped.scan.coverageRatio, null);

    const repeated = await planning.getSnapshot(snapshotRequest);
    assert.equal(repeated.rulesFingerprint, snapshot.rulesFingerprint);
    assert.equal(repeated.contentDataDigest, snapshot.contentDataDigest);
    assert.equal(repeated.mapFingerprint, snapshot.mapFingerprint);

    const drill = await planning.evaluateDrillGrid(snapshot, { drillBlock: "mechanical-drill" });
    assert.equal(drill.readOnly, true);
    assert.equal(drill.modifiesWorld, false);
    assert.ok(drill.evaluation);

    const core = state.primaryCore;
    const coreBounds = {
      x: Math.max(0, core.x - 12),
      y: Math.max(0, core.y - 12),
      width: Math.min(state.mapWidth, core.x + 13) - Math.max(0, core.x - 12),
      height: Math.min(state.mapHeight, core.y + 13) - Math.max(0, core.y - 12),
    };
    const coreSnapshot = await planning.getSnapshot({ bounds: coreBounds });
    const coreBuilding = coreSnapshot.buildings.find((building) => building.core === true);
    assert.ok(coreBuilding, "核心必须在只读 snapshot buildings 中出现");
    assert.equal(coreBuilding.protectedExisting, true);
    if (coreBuilding.acceptsItems === true) {
      assert.equal(coreBuilding.filterMode, "unrestricted", "全 false itemFilter 应保留通用接收语义");
    }
    const route = await planning.analyzeRouteGrid(coreSnapshot, {
      start: { x: core.x + 5, y: core.y },
      goal: { x: core.x, y: core.y },
      options: { allowBridge: false, allowJunction: true },
    });
    assert.equal(route.readOnly, true);
    assert.equal(route.modifiesWorld, false);
    assert.equal(route.existingFlowE.value, null);
    assert.equal(route.existingFlowE.reasonCode, "EXTERNAL_CAPACITY_UNKNOWN");
    assert.equal(route.coreReceiveCapacity.value, null);
    assert.equal(route.coreReceiveCapacity.reasonCode, "CORE_RECEIVE_UNKNOWN");

    const beforePreflightFingerprint = coreSnapshot.mapFingerprint;
    const placement = await planning.checkPlacements(coreSnapshot, {
      placements: [{ blockName: "conveyor", x: core.x + 6, y: core.y, rotation: 0 }],
    });
    assert.equal(placement.readOnly, true);
    assert.equal(placement.modifiesWorld, false);
    assert.equal(placement.preflight.dryRun, true);
    assert.equal(placement.preflight.modifiesWorld, false);
    const afterPreflight = await planning.getSnapshot({ bounds: coreBounds });
    assert.equal(afterPreflight.mapFingerprint, beforePreflightFingerprint, "只读预检不能改变静态地图指纹");

    await bridgeClient.call("load_map", { mapName: map.name, mode: "survival" });
    await bridgeClient.call("set_paused", { paused: true });
    await assert.rejects(
      () => planning.checkPlacements(coreSnapshot, {
        placements: [{ blockName: "conveyor", x: core.x + 6, y: core.y, rotation: 0 }],
      }),
      (error) => isBridgePlanningError(error, "WORLD_SESSION_CHANGED"),
      "重新加载世界后旧 SnapshotRef 必须拒绝继续使用",
    );

    console.log(`L2_PLANNING_BRIDGE_OK bridge=127.0.0.1:${bridgePort} godMode=false snapshot=CURRENT drill=ok route=ok preflight=dryRun stale=ok publicTools=${publicTools.length} worldWrites=0`);
  } catch (error) {
    console.error(`L2_PLANNING_BRIDGE_FAILED temp=${sandboxRoot}`);
    console.error(serverOutput);
    throw error;
  } finally {
    try {
      await mcpClient?.close();
    } catch {}
    bridgeClient?.disconnect();
    try {
      await stopProcess(serverProcess);
    } catch (error) {
      safeToClean = false;
      console.error(error.message);
    }
    if (safeToClean) {
      await fs.rm(sandboxRoot, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

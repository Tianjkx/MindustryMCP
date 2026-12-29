import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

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
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return port;
}

function listenerPids(port) {
  if (process.platform !== "win32") {
    const result = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" });
    if (result.error || (result.status !== 0 && result.status !== 1)) {
      throw new Error(`无法查询监听端口 ${port} 的进程归属: ${result.stderr || result.error?.message || result.status}`);
    }
    return result.stdout.trim().split(/\s+/).filter(Boolean).map(Number);
  }

  const command = "$p = @(Get-NetTCPConnection -State Listen -LocalPort " + port
    + " -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique); "
    + "if ($p.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $p -Compress }";
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error(`无法查询监听端口 ${port} 的进程归属: ${result.stderr || result.error?.message || result.status}`);
  }
  const output = result.stdout.trim();
  if (!output || output === "[]") return [];
  const parsed = JSON.parse(output);
  return (Array.isArray(parsed) ? parsed : [parsed]).map(Number);
}

async function waitFor(predicate, description, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await delay(200);
  }
  throw new Error(`等待超时: ${description}`);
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

async function callJson(client, name, args = {}) {
  return parseToolJson(await client.callTool({ name, arguments: args }), name);
}

async function stopProcess(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    delay(10_000),
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    throw new Error("隔离 Mindustry 服务端未在停止请求后退出；保留运行目录以便诊断。");
  }
}

async function main() {
  await fs.access(serverJarSource);
  await fs.access(bridgeJarSource);
  await fs.access(mcpEntry);

  const sandboxRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mindustry-mine-routing-"));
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
  let mcpTransport;
  let serverOutput = "";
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

    serverProcess = spawn(process.env.JAVA ?? "java", ["-Duser.home=" + path.join(sandboxRoot, "java-home"), "-jar", serverJarCopy], {
      cwd: instanceDir,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    serverProcess.stdout.setEncoding("utf8");
    serverProcess.stderr.setEncoding("utf8");
    serverProcess.stdout.on("data", (chunk) => { serverOutput = (serverOutput + chunk).slice(-16_000); });
    serverProcess.stderr.on("data", (chunk) => { serverOutput = (serverOutput + chunk).slice(-16_000); });
    serverProcess.once("error", (error) => { serverOutput += `\nspawn error: ${error.message}`; });

    await waitFor(async () => {
      try {
        const info = JSON.parse(await fs.readFile(bridgeInfoFile, "utf8"));
        return info.port === bridgePort && info.godMode === false;
      } catch {
        return false;
      }
    }, "隔离 Bridge 启动并写入 godMode=false 信息");
    assert.deepEqual(listenerPids(bridgePort), [serverProcess.pid], "Bridge 端口只能由本脚本启动的服务端监听");

    const beforeHostPids = listenerPids(gamePort);
    assert.deepEqual(beforeHostPids, [], "host 前独占游戏端口应无任何监听进程");
    serverProcess.stdin.write(`config port ${gamePort}\n`);
    await delay(300);
    assert.deepEqual(listenerPids(gamePort), [], "host 前配置端口不应已经被其他进程占用");
    serverProcess.stdin.write("host\n");
    await waitFor(() => listenerPids(gamePort).includes(serverProcess.pid), "host 后游戏端口归属隔离 Java 服务端");
    const hostedPids = listenerPids(gamePort);
    assert.deepEqual(hostedPids, [serverProcess.pid], "游戏端口只能由本脚本启动的服务端监听");
    assert.deepEqual(listenerPids(bridgePort), [serverProcess.pid], "host 后 Bridge 监听必须仍归属隔离 Java 服务端");

    mcpTransport = new StdioClientTransport({
      command: process.execPath,
      args: [mcpEntry],
      env: { ...process.env, MINDUSTRY_MCP_BRIDGE_FILE: bridgeInfoFile },
      stderr: "pipe",
    });
    mcpClient = new Client({ name: "verify-mine-routing", version: "0.1.0" });
    await mcpClient.connect(mcpTransport);

    const exposedTools = (await mcpClient.listTools()).tools ?? [];
    assert.equal(exposedTools.length, 84, "增加 layout 参数不能改变公开工具总数");
    const autoMineTool = exposedTools.find((tool) => tool.name === "auto_mine_vein");
    assert.ok(autoMineTool, "auto_mine_vein 必须保持公开");
    assert.deepEqual(
      autoMineTool.inputSchema?.properties?.layout?.enum,
      ["auto", "comb-v-sandwich", "comb-h-sandwich", "bridge-lattice-2x2"],
      "layout 必须公开四个已签核枚举值",
    );

    const mapsResult = await callJson(mcpClient, "list_maps", { filter: "default" });
    const map = mapsResult.maps?.find((candidate) => candidate.supportsSurvival && candidate.custom === false);
    assert.ok(map, "隔离 JAR 没有可用于生存模式的内置地图");
    await callJson(mcpClient, "load_map", { mapName: map.name, mode: "survival" });
    const state = await callJson(mcpClient, "get_game_state");
    assert.equal(state.godMode, false, "隔离服务端必须保持 godMode=false");
    assert.ok(state.headless, "验证实例应由隔离 headless 服务端运行");
    assert.ok(state.primaryCore, "加载的生存地图没有玩家核心");

    const slot = `mine-routing-${process.pid}-${Date.now()}`;
    const save = await callJson(mcpClient, "save_game", { slot });
    assert.equal(save.saved, true, "任务专用存档未创建");
    const savePath = path.resolve(save.path);
    const relativeSavePath = path.relative(sandboxRoot, savePath);
    assert.ok(relativeSavePath && !relativeSavePath.startsWith("..") && !path.isAbsolute(relativeSavePath), "存档必须落在任务专用临时目录内");
    const saveStat = await fs.stat(savePath);
    assert.ok(saveStat.size > 0, "任务专用存档为空");

    const core = state.primaryCore;
    const offsets = [[2, 0], [-2, 0], [0, 2], [0, -2]];
    let preview = null;
    for (const [dx, dy] of offsets) {
      const x1 = core.x + dx;
      const y1 = core.y + dy;
      const placement = await callJson(mcpClient, "can_place", {
        block: "conveyor",
        x: x1,
        y: y1,
        rotation: dx > 0 ? 2 : dx < 0 ? 0 : dy > 0 ? 3 : 1,
      });
      if (placement.canPlace !== true) continue;
      const candidate = await callJson(mcpClient, "route_conveyor", {
        x1,
        y1,
        x2: core.x,
        y2: core.y,
        dryRun: true,
      });
      if (candidate.status === "PREVIEW") {
        preview = candidate;
        break;
      }
    }
    assert.ok(preview, "没有找到可在原生初始库存和地图地形下通过的只读 route_conveyor 预览");
    assert.equal(preview.ok, true, "PREVIEW 的兼容字段 ok 必须为 true");
    assert.equal(preview.placedBelts, 0, "PREVIEW 不能报告已放置实体");
    assert.equal(preview.enqueuedBelts, 0, "PREVIEW 不能增加 BuildPlan");

    const completedRoute = await callJson(mcpClient, "route_conveyor", {
      x1: preview.start.split(",").map(Number)[0],
      y1: preview.start.split(",").map(Number)[1],
      x2: core.x,
      y2: core.y,
    });
    assert.equal(completedRoute.status, "COMPLETED", `服务端实际布线未完成: ${JSON.stringify(completedRoute)}`);
    assert.equal(completedRoute.ok, true, "COMPLETED 的兼容字段 ok 必须为 true");
    assert.equal(completedRoute.placedBelts, completedRoute.verifiedBelts, "placedBelts 必须等于本次朝向读回确认数");
    assert.ok(completedRoute.verifiedBelts > 0, "真实布线必须至少读回一个 Conveyor");

    const rejectedRoute = await callJson(mcpClient, "route_conveyor", {
      x1: -1,
      y1: core.y,
      x2: core.x,
      y2: core.y,
    });
    assert.equal(rejectedRoute.status, "FAILED", "非法端点应返回已知失败");
    assert.equal(rejectedRoute.reason, "INVALID_ENDPOINT");
    assert.equal(rejectedRoute.partial, false, "零写入失败不能报告 partial");
    assert.equal(rejectedRoute.routed, false, "失败时 routed 必须为 false");
    assert.equal(rejectedRoute.enqueuedBelts, 0, "非法端点不能入队传送带");
    assert.equal(rejectedRoute.placedBelts, 0, "非法端点不能报告已建传送带");

    const overview = await callJson(mcpClient, "get_map_overview");
    const copperCluster = overview.oreClusters?.copper?.[0];
    let autoMineStatus = "NOT_RUN";
    let bridgeMineSummary = "NOT_RUN";
    if (copperCluster) {
      const bridgeMine = await callJson(mcpClient, "auto_mine_vein", {
        ore: "copper",
        layout: "bridge-lattice-2x2",
        maxDrills: 6,
        minCoverage: 1,
        fillCluster: true,
        mergeToBelt: true,
        connectToCore: true,
        centerX: copperCluster.centerX,
        centerY: copperCluster.centerY,
        searchRadius: 12,
      });
      bridgeMineSummary = `${bridgeMine.status}/${bridgeMine.reason ?? ""} drills=${bridgeMine.plannedDrills ?? 0} covered=${bridgeMine.plannedCoveredOreTiles ?? 0}/${bridgeMine.clusterOreTiles ?? 0} plannedPairs=${bridgeMine.plannedBridgePairs ?? 0} plannedBridges=${bridgeMine.plannedBridges ?? 0} skipped=${bridgeMine.skippedCount ?? 0} enqueued=${bridgeMine.enqueuedBridges ?? 0} verified=${bridgeMine.verifiedBridges ?? 0}`;
      assert.ok(["QUEUED", "COMPLETED", "FAILED", "UNKNOWN"].includes(bridgeMine.status),
        "桥阵必须返回明确的施工状态");
      assert.equal(typeof bridgeMine.partial, "boolean", "桥阵必须明确报告已知部分副作用");
      assert.equal(bridgeMine.clusterScannedLimit, 400, "桥阵也必须使用同簇 BFS 上限");
      assert.ok(bridgeMine.coveredOreTiles >= 0 && bridgeMine.coveredOreTiles <= bridgeMine.clusterOreTiles,
        "桥阵覆盖数不得超过同一目标矿簇分母");
      assert.equal(bridgeMine.coveredOreTiles, bridgeMine.plannedCoveredOreTiles,
        "桥阵 coveredOreTiles 必须与去重后的规划覆盖兼容字段一致");
      assert.ok(Number.isInteger(bridgeMine.plannedDrills) && bridgeMine.plannedDrills >= 0,
        "桥阵必须报告规划钻头数量");
      assert.ok(Number.isInteger(bridgeMine.plannedBridgePairs) && bridgeMine.plannedBridgePairs <= 8,
        "整批桥阵最多允许八对唯一桥端");
      assert.equal(bridgeMine.plannedBridges, bridgeMine.plannedBridgePairs * 2,
        "每对桥必须恰好对应一个发送端和一个接收端");
      const skipDiagnostics = bridgeMine.skipDiagnostics;
      assert.ok(skipDiagnostics && [
        "belowCoverageThreshold", "noNewCoverage", "occupancyConflict", "noFeasibleRoute", "insufficientBudget",
        "planningSkippedCount", "executionFailedCount", "skippedCount",
      ].every((key) => Number.isInteger(skipDiagnostics[key])), "必须报告分原因规划跳过与施工失败计数");
      assert.equal(bridgeMine.skippedCount, bridgeMine.planningSkippedCount + bridgeMine.executionFailedCount,
        "兼容 skippedCount 必须等于规划跳过与施工失败之和");
      const endpoints = bridgeMine.bridgeEndpoints ?? [];
      const endpointKeys = endpoints.map((endpoint) => `${endpoint.x},${endpoint.y}`);
      assert.equal(new Set(endpointKeys).size, endpointKeys.length, "多钻头共享汇流不能重复报告或施工桥端实体");
      assert.ok(endpoints.length <= bridgeMine.plannedBridges,
        "桥端回执不能多于唯一规划实体数");
      const bridgeResults = bridgeMine.bridgeResults ?? [];
      assert.ok(bridgeResults.length <= bridgeMine.plannedBridgePairs,
        "桥对回执不能多于唯一规划桥对数");
      const bridgePairKeys = bridgeResults.map((pair) => `${pair.x1},${pair.y1}->${pair.x2},${pair.y2}`);
      assert.equal(new Set(bridgePairKeys).size, bridgePairKeys.length,
        "共享主干中的同一方向桥对只能施工和回报一次");
      for (const pair of bridgeResults) {
        assert.ok(["跨障", "保护矿格", "跨既有带", "晶格短跳"].includes(pair.purpose),
          "每对桥必须提供可解释用途标签");
        assert.ok(pair.x1 !== pair.x2 || pair.y1 !== pair.y2,
          "桥发送端与接收端不能重合");
      }
      if (bridgeMine.status === "COMPLETED") {
        assert.equal(endpoints.length, bridgeMine.plannedBridges,
          "完成回执必须覆盖全部唯一规划桥端实体");
        assert.equal(bridgeResults.length, bridgeMine.plannedBridgePairs,
          "完成回执必须覆盖全部唯一规划桥对");
        assert.equal(bridgeMine.placedBridges, bridgeMine.verifiedBridges,
          "COMPLETED 只允许报告已读回的桥端");
        assert.equal(bridgeMine.verifiedBridges, bridgeMine.plannedBridges,
          "桥阵完成必须读回每个规划桥端");
        assert.equal(endpoints.filter((endpoint) => endpoint.linkValid === true).length, bridgeMine.plannedBridgePairs,
          "桥阵完成必须逐对读回发送端有效 linkValid");
        assert.equal(endpoints.filter((endpoint) => endpoint.cfg === null).length, bridgeMine.plannedBridgePairs,
          "单向桥接收端必须保持无出链");
      } else if (bridgeMine.status === "QUEUED") {
        assert.equal(endpoints.length, bridgeMine.plannedBridges,
          "队列回执必须覆盖全部唯一规划桥端实体");
        assert.equal(bridgeResults.length, bridgeMine.plannedBridgePairs,
          "队列回执必须覆盖全部唯一规划桥对");
        assert.equal(bridgeMine.enqueuedBridges, bridgeMine.plannedBridges,
          "桥阵入队必须包含成对配置的所有桥端计划");
      }

      const autoMine = await callJson(mcpClient, "auto_mine_vein", {
        ore: "copper",
        layout: "auto",
        maxDrills: 1,
        minCoverage: 1,
        fillCluster: false,
        connectToCore: false,
        centerX: copperCluster.centerX,
        centerY: copperCluster.centerY,
        searchRadius: 12,
      });
      autoMineStatus = autoMine.status;
      assert.ok(["QUEUED", "COMPLETED", "FAILED", "UNKNOWN"].includes(autoMine.status), "宏必须返回有效施工状态");
      assert.equal(autoMine.ok, autoMine.status === "QUEUED" || autoMine.status === "COMPLETED", "宏的 ok 必须反映受理或完成状态");
      assert.equal(autoMine.plannedTargetConnectionProven, false, "connectToCore=false 不能声称目标连接已证明");
      assert.equal(autoMine.targetConnectedClaim, false, "connectToCore=false 不能声明目标已连接");
      assert.equal(autoMine.coveredOreTiles, autoMine.plannedCoveredOreTiles, "coveredOreTiles 必须保持规划覆盖兼容别名语义");
      assert.equal(typeof autoMine.clusterTruncated, "boolean", "必须报告目标矿簇 BFS 是否截断");
      assert.equal(autoMine.clusterScannedLimit, 400, "目标矿簇扫描上限必须固定为 400 格");
      assert.ok(autoMine.coveredOreTiles >= 0 && autoMine.coveredOreTiles <= autoMine.clusterOreTiles,
        "覆盖分子必须来自目标 BFS 矿簇并且不大于同一分母");
      if (autoMine.status === "COMPLETED") {
        assert.equal(autoMine.placedDrills, autoMine.verifiedDrills, "placedDrills 必须等于本次读回确认数");
        assert.ok(autoMine.verifiedDrills > 0, "本地采矿施工应读回至少一台钻头");
      } else {
        assert.equal(typeof autoMine.partial, "boolean", "失败或未知状态必须明确报告 partial");
      }
    }

    console.log(`MINE_ROUTING_SERVER_VERIFY_OK gamePort=${gamePort} bridgePort=${bridgePort} map=${JSON.stringify(map.name)} preview=${preview.status} completed=${completedRoute.status} rejected=${rejectedRoute.status}/${rejectedRoute.reason} bridgeMine=${bridgeMineSummary} autoMine=${autoMineStatus} saveBytes=${saveStat.size}`);
  } catch (error) {
    console.error("MINE_ROUTING_SERVER_VERIFY_FAILED", error?.stack ?? error);
    if (serverOutput) console.error("隔离服务端末尾日志:\n" + serverOutput);
    throw error;
  } finally {
    if (mcpClient) await mcpClient.close().catch(() => {});
    if (mcpTransport) await mcpTransport.close().catch(() => {});
    if (serverProcess) {
      const pids = listenerPids(gamePort);
      if (pids.includes(serverProcess.pid)) await stopProcess(serverProcess);
      else if (serverProcess.exitCode === null && serverProcess.signalCode === null) await stopProcess(serverProcess);
    }
    if (serverProcess && (serverProcess.exitCode !== null || serverProcess.signalCode !== null)) {
      assert.equal(listenerPids(gamePort).includes(serverProcess.pid), false, "隔离服务端停止后不能继续持有游戏端口");
      assert.equal(listenerPids(bridgePort).includes(serverProcess.pid), false, "隔离服务端停止后不能继续持有 Bridge 端口");
    }
    const resolvedSandbox = path.resolve(sandboxRoot);
    const expectedParent = path.resolve(os.tmpdir());
    assert.equal(path.dirname(resolvedSandbox), expectedParent, "临时目录必须直接位于系统临时目录下");
    assert.ok(path.basename(resolvedSandbox).startsWith("mindustry-mine-routing-"), "清理目标必须是本任务独占目录");
    await fs.rm(resolvedSandbox, { recursive: true, force: true });
    console.log("MINE_ROUTING_TEMP_CLEANED=true");
  }
}

main().catch(() => process.exitCode = 1);

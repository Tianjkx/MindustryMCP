import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");
const serverJar = path.join(repoRoot, "runtime", "jars", "server-release.jar");
const vanillaHostDir = path.join(repoRoot, "runtime", "vanilla-host-test");
const screenshotOut = path.join(repoRoot, "runtime", "client-data", "Mindustry", "mindustry-mcp", "coop-vanilla-join.png");

function parseToolJson(res) {
  return JSON.parse(res.content?.[0]?.text ?? "{}");
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const requestedGamePort = process.env.MINDUSTRY_GAME_PORT?.trim() || "16567";
  const gamePort = Number(requestedGamePort);
  assert.ok(Number.isInteger(gamePort) && gamePort >= 1 && gamePort <= 65535, "MINDUSTRY_GAME_PORT 无效");

  // 1. 启动一个完全纯净、不装任何 Mod（零 Bridge）的官方 server-release.jar，模拟你的房间/公网服务器
  await fs.rm(vanillaHostDir, { recursive: true, force: true });
  await fs.mkdir(vanillaHostDir, { recursive: true });
  const javaExe = process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, "bin", "java.exe")
    : "java";

  const hostLogs = [];
  const hostProc = spawn(javaExe, ["-jar", serverJar], {
    cwd: vanillaHostDir,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pushLog = (chunk) => {
    const lines = chunk.toString("utf8").split(/\r?\n/).filter(Boolean);
    hostLogs.push(...lines);
  };
  hostProc.stdout.on("data", pushLog);
  hostProc.stderr.on("data", pushLog);

  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    env: { ...process.env, MINDUSTRY_GAME_PORT: String(gamePort) },
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-mcp-coop-verify", version: "0.1.0" });
  await client.connect(transport);

  try {
    // 等待纯净无 Mod 服务端启动完毕并开一局 Ancient Caldera
    const waitHostStart = Date.now();
    while (Date.now() - waitHostStart < 20_000) {
      if (hostLogs.some((l) => l.includes("Server loaded."))) break;
      await sleep(250);
    }
    assert.ok(hostLogs.some((l) => l.includes("Server loaded.")), "纯净无 Mod 服务端启动超时");
    hostProc.stdin.write(`config port ${gamePort}\n`);
    await sleep(150);
    hostProc.stdin.write("host Ancient_Caldera survival\n");
    const waitMapStart = Date.now();
    while (Date.now() - waitMapStart < 15_000) {
      if (hostLogs.some((l) => l.includes("Map loaded.") || l.includes("Opened a server on port"))) break;
      await sleep(250);
    }
    // 若地图名带空格，回退默认 host
    if (!hostLogs.some((l) => l.includes("Map loaded."))) {
      hostProc.stdin.write("host\n");
      await sleep(2000);
    }
    console.log("[PASS] 纯净零 Mod 房间已就绪 (模拟人类房主)");

    // 2. 启动 AI 的独立隔离客户端窗口
    const launchRes = await client.callTool({ name: "launch_client", arguments: { godMode: false } });
    assert.ok(!launchRes.isError, `launch_client 失败: ${launchRes.content?.[0]?.text}`);
    console.log("[PASS] AI 独立窗口账号已启动");

    // 3. 改名为 AI-Mate 并以普通玩家身份直连零 Mod 房间。
    const joinRes = parseToolJson(
      await client.callTool({
        name: "join_server",
        arguments: { host: "127.0.0.1", port: gamePort, name: "AI-Mate" },
      }),
    );
    assert.equal(joinRes.connecting, true);

    let pStatus = null;
    const waitJoinStart = Date.now();
    while (Date.now() - waitJoinStart < 20_000) {
      pStatus = parseToolJson(await client.callTool({ name: "player_status", arguments: {} }));
      if (pStatus.isRemoteClient && pStatus.inGame && pStatus.hasUnit) break;
      await sleep(300);
    }
    assert.ok(
      pStatus?.isRemoteClient && pStatus?.inGame && pStatus?.hasUnit,
      `AI-Mate 未成功连入零 Mod 房间，状态: ${JSON.stringify(pStatus)} 日志: ${hostLogs.slice(-15).join(" | ")}`,
    );
    console.log(
      `[PASS] AI-Mate 作为普通玩家成功连入零 Mod 房间! unit=${pStatus.unitType} pos=(${pStatus.x},${pStatus.y})`,
    );

    // 4. 以真实玩家身份在服务器里打字聊天，并让服务端反向 say 一条系统广播，验证客端 get_chat_history 能双向读到
    const chatRes = parseToolJson(
      await client.callTool({
        name: "send_chat",
        arguments: { message: "大家好，我是 AI-Mate，用独立玩家账号进来了！" },
      }),
    );
    assert.equal(chatRes.clientMode, true, `预期走客户端真实聊天发包，实际: ${JSON.stringify(chatRes)}`);
    console.log(`[PASS] 客户端真实聊天已发出: sender=${chatRes.sender}`);

    hostProc.stdin.write("say 房主测试消息：请先去采铜！\n");
    await sleep(800);
    const clientChatHist = parseToolJson(
      await client.callTool({ name: "get_chat_history", arguments: { limit: 20 } }),
    );
    const sawSelf = (clientChatHist.messages ?? []).some((m) => m.message.includes("独立玩家账号"))
      || (clientChatHist.chatLogLines ?? []).some((l) => l.includes("独立玩家账号"));
    const sawHostSay = (clientChatHist.chatLogLines ?? []).some((l) => l.includes("房主测试消息"));
    assert.ok(sawSelf, `客端 get_chat_history 未读到自身回显聊天: ${JSON.stringify(clientChatHist)}`);
    assert.ok(sawHostSay, `客端 get_chat_history 未读到服务端 say 广播: ${JSON.stringify(clientChatHist)}`);
    console.log(
      `[PASS] 客端双向聊天监听通过: events=${clientChatHist.count} chatLogLines=${clientChatHist.chatLogLines?.length ?? 0}`,
    );

    // 5. 使用 BuildPlan 真实建造队列放置 duo + 3 格传送带（绝不发服务端特权包！）
    const state = parseToolJson(await client.callTool({ name: "get_game_state", arguments: {} }));
    const core = state.primaryCore;
    assert.ok(core, "连入房间后未找到主核心");

    const queuedDuo = parseToolJson(
      await client.callTool({
        name: "place_block",
        arguments: { block: "duo", x: core.x + 4, y: core.y },
      }),
    );
    assert.equal(queuedDuo.clientMode, true, `预期走真实客户端建造队列: ${JSON.stringify(queuedDuo)}`);
    assert.equal(queuedDuo.queued, true);
    assert.equal(queuedDuo.placed, false);
    assert.equal(queuedDuo.status, "QUEUED");
    assert.equal(queuedDuo.acceptedCount, 1);
    assert.equal(queuedDuo.queuedCount, 1);
    assert.equal(queuedDuo.completedCount, 0);
    assert.equal(queuedDuo.failedCount, 0);
    assert.equal(typeof queuedDuo.operationId, "string");

    const queuedWall = parseToolJson(
      await client.callTool({
        name: "place_line",
        arguments: { block: "copper-wall", x1: core.x + 3, y1: core.y + 3, x2: core.x + 5, y2: core.y + 3 },
      }),
    );
    assert.equal(queuedWall.clientMode, true);
    assert.equal(queuedWall.status, "QUEUED");
    assert.equal(queuedWall.placedCount, 0);
    assert.ok(queuedWall.queuedCount > 0);
    assert.equal(queuedWall.acceptedCount, queuedWall.queuedCount);
    assert.equal(queuedWall.completedCount, 0);
    assert.equal(queuedWall.failedCount, 0);
    assert.equal(typeof queuedWall.operationId, "string");
    console.log(
      `[PASS] 已向 AI 玩家建造队列排入 duo + ${queuedWall.queuedCount} 格 copper-wall（零特权包）`,
    );

    // 等待 AI 飞船自己飞过去发射激光建造完成！
    const buildWaitStart = Date.now();
    let plans = null;
    while (Date.now() - buildWaitStart < 15_000) {
      plans = parseToolJson(await client.callTool({ name: "get_build_plans", arguments: {} }));
      if (plans.count === 0) break;
      await sleep(300);
    }
    console.log(`[PASS] AI 玩家自动驾驶建造完毕，剩余计划数=${plans.count}`);
    assert.equal(plans.count, 0, "等待超时后 AI 玩家仍有未完成建造计划");
    const completedDuoOperation = parseToolJson(
      await client.callTool({ name: "get_operation", arguments: { operationId: queuedDuo.operationId } }),
    );
    assert.equal(completedDuoOperation.found, true);
    assert.equal(completedDuoOperation.operation.status, "COMPLETED");
    assert.equal(completedDuoOperation.operation.verified, true);

    // 检查服务器端确实存在该 duo 建筑（证明真实通过网络同步建成了！）
    const area = parseToolJson(
      await client.callTool({ name: "query_area", arguments: { x: core.x, y: core.y - 2, width: 8, height: 8 } }),
    );
    const duoBuilt = area.buildings.some((b) => b.block === "duo");
    assert.ok(duoBuilt, `区域内未看到建成的 duo: ${JSON.stringify(area.buildings.map((b) => b.block))}`);
    console.log("[PASS] 验证 duo 建筑已在零 Mod 房间中真实建成并同步！");

    // 6. 让 AI 玩家切去采矿并截图验收
    await client.callTool({ name: "player_mine", arguments: { item: "copper" } });
    await sleep(2000);
    const capRes = await client.callTool({
      name: "capture_viewport",
      arguments: { outputPath: screenshotOut, returnImage: false },
    });
    assert.ok(!capRes.isError, `capture_viewport 失败: ${capRes.content?.[0]?.text}`);
    console.log(`[PASS] 联机实机截图已保存: ${screenshotOut}`);

    // 检查零 Mod 服务端日志确实收到了连接与聊天记录
    await sleep(500);
    const connectedLine = hostLogs.find((l) => l.includes("AI-Mate") && l.includes("connected"));
    const chatLine = hostLogs.find((l) => l.includes("AI-Mate") && l.includes("独立玩家账号"));
    assert.ok(connectedLine, `服务端日志未看到 AI-Mate 连接记录: ${hostLogs.slice(-20).join(" | ")}`);
    assert.ok(chatLine, `服务端日志未看到 AI-Mate 聊天记录: ${hostLogs.slice(-20).join(" | ")}`);
    console.log(`[PASS] 零 Mod 服务端日志确认: "${connectedLine.trim()}"`);
    console.log(`[PASS] 零 Mod 服务端日志确认: "${chatLine.trim()}"`);

    console.log("\n=== AI 独立账号连入零 Mod 服务器联机验收全部通过 ===");
  } finally {
    await client.callTool({ name: "leave_server", arguments: {} }).catch(() => {});
    await client.callTool({ name: "stop_runtime", arguments: { target: "client" } }).catch(() => {});
    await client.close();
    if (hostProc.exitCode === null) {
      hostProc.stdin.write("exit\n");
      await sleep(800);
      if (hostProc.exitCode === null) hostProc.kill();
    }
  }
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

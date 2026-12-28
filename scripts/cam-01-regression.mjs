import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { access, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");
const stats = { passed: 0, skipped: 0 };
let cleanupFailed = false;

function pass(message) {
  stats.passed += 1;
  console.log(`[PASS] ${message}`);
}

function skip(message) {
  stats.skipped += 1;
  console.log(`[SKIP] ${message}`);
}

function responseText(response) {
  return response.content?.map((item) => item.text ?? "").join("\n") ?? "";
}

function parseToolJson(response, toolName) {
  const text = responseText(response);
  assert.ok(!response.isError, `${toolName} 失败: ${text || "未知错误"}`);
  return JSON.parse(text || "{}");
}

function normalizeItems(items) {
  return Object.fromEntries(Object.entries(items ?? {}).sort(([left], [right]) => left.localeCompare(right)));
}

function coreIdentity(core) {
  assert.ok(core && typeof core === "object", "当前地图缺少主核心");
  return { x: core.x, y: core.y, block: core.block, coreCount: core.coreCount };
}

function assertSession(data, label) {
  assert.equal(
    typeof data.bridgeSession?.worldSessionId,
    "string",
    `${label} 缺少 bridgeSession.worldSessionId`,
  );
  return data.bridgeSession.worldSessionId;
}

async function readSnapshot(client, label) {
  const state = parseToolJson(
    await client.callTool({ name: "get_game_state", arguments: {} }),
    `${label} get_game_state`,
  );
  const resources = parseToolJson(
    await client.callTool({ name: "get_resources", arguments: {} }),
    `${label} get_resources`,
  );
  assert.equal(state.inGame, true, `${label} 未处于对局中`);
  assert.ok(Number.isInteger(state.wave), `${label} wave 无效`);
  assert.ok(Number.isFinite(state.waveTimeSeconds), `${label} waveTimeSeconds 无效`);
  assert.equal(resources.hasCore, true, `${label} 未找到核心库存`);

  return {
    sessionId: assertSession(state, label),
    wave: state.wave,
    waveTimeSeconds: state.waveTimeSeconds,
    primaryCore: coreIdentity(state.primaryCore),
    items: normalizeItems(resources.items),
  };
}

function sameFingerprint(left, right) {
  return left.dev === right.dev
    && left.ino === right.ino
    && left.size === right.size
    && left.mtimeMs === right.mtimeMs
    && left.ctimeMs === right.ctimeMs;
}

async function pathExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function fingerprint(filePath) {
  const file = await stat(filePath);
  return {
    dev: file.dev,
    ino: file.ino,
    size: file.size,
    mtimeMs: file.mtimeMs,
    ctimeMs: file.ctimeMs,
  };
}

async function runStaticChecks() {
  const scriptNames = [
    "polish-and-win-ff.mjs",
    "fix-dropzone-and-win-ff.mjs",
    "spawncamp-ff-win.mjs",
    "build-ff-fort.mjs",
  ];
  const staticChecks = [];

  for (const scriptName of scriptNames) {
    const source = await readFile(path.join(__dirname, scriptName), "utf8");
    const wrongSaveArgument = /client\.call\(\s*["']save_game["']\s*,\s*\{\s*name\s*:|client\.callTool\(\s*\{\s*name\s*:\s*["']save_game["'][\s\S]{0,240}?arguments\s*:\s*\{\s*name\s*:/m;
    assert.equal(wrongSaveArgument.test(source), false, `${scriptName} 仍把 save_game 参数错传为 name`);

    if (scriptName !== "build-ff-fort.mjs") {
      const earlyVictoryBranch = /if\s*\(\s*cur\.wave\s*>=\s*15\s*&&\s*cur\.enemies\s*===\s*0\s*\)\s*\{[^{}]*(?:\b(?:break|return)\b|process\.exit\s*\()[^{}]*\}/m;
      assert.equal(
        earlyVictoryBranch.test(source),
        false,
        `${scriptName} 仍在第 15 波清空敌人后直接结束战斗`,
      );
    }
    staticChecks.push(scriptName);
  }

  pass(`参数静态回归通过: ${staticChecks.join(", ")}`);
}

function assertRestoredSnapshot(actual, expected, label) {
  assert.equal(actual.wave, expected.wave, `${label} wave 未恢复一致`);
  assert.deepEqual(actual.primaryCore, expected.primaryCore, `${label} primaryCore 身份不一致`);
  assert.deepEqual(actual.items, expected.items, `${label} 核心库存未恢复一致`);
  // 非暂停无头服务端在 load_save 与随后的 get_game_state RPC 间会正常推进少量 tick（约 0.05~0.5s）；
  // 严禁回弹/重置到初始满波倒计时（如 240s），同时限制最大正向流逝误差。
  const elapsed = expected.waveTimeSeconds - actual.waveTimeSeconds;
  assert.ok(
    elapsed >= -0.05 && elapsed <= 0.6,
    `${label} waveTimeSeconds 未恢复或发生重置: saved=${expected.waveTimeSeconds}, loaded=${actual.waveTimeSeconds}, elapsed=${elapsed.toFixed(3)}`,
  );
}

async function main() {
  const requestedGamePort = process.env.MINDUSTRY_GAME_PORT?.trim() || "16568";
  const gamePort = Number(requestedGamePort);
  assert.ok(Number.isInteger(gamePort) && gamePort >= 1 && gamePort <= 65535, "MINDUSTRY_GAME_PORT 无效");

  await runStaticChecks();

  const saveSlot = `cam01-regression-${Date.now()}-${randomBytes(8).toString("hex")}`;
  const missingSlot = `${saveSlot}-missing`;
  const createdSaveFiles = [];
  let savesDirectory = null;
  let startedServer = false;
  let launchCompleted = false;
  let connected = false;

  const transport = new StdioClientTransport({
    command: process.env.NODE_BINARY?.trim() || "node",
    args: [serverEntry],
    env: { ...process.env, MINDUSTRY_GAME_PORT: String(gamePort) },
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-cam-01-regression", version: "0.1.0" });

  try {
    await client.connect(transport);
    connected = true;

    const launch = parseToolJson(
      await client.callTool({ name: "launch_server", arguments: { godMode: false } }),
      "launch_server",
    );
    launchCompleted = true;
    startedServer = !launch.alreadyRunning;

    const ping = parseToolJson(await client.callTool({ name: "ping_bridge", arguments: {} }), "ping_bridge");
    assert.equal(ping.headless, true, "回归测试要求隔离无头服务端");
    assert.equal(ping.godMode, false, "回归测试必须保持 godMode=false");
    pass(`隔离服务端已启动: port=${gamePort}, godMode=false`);

    const info = parseToolJson(
      await client.callTool({ name: "get_server_info", arguments: {} }),
      "get_server_info",
    );
    const runtimeRoot = path.resolve(repoRoot, "runtime");
    const dataDirectory = path.resolve(info.dataDir);
    const relativeDataDirectory = path.relative(runtimeRoot, dataDirectory);
    assert.ok(
      relativeDataDirectory === "" || (!relativeDataDirectory.startsWith("..") && !path.isAbsolute(relativeDataDirectory)),
      `服务端数据目录不在隔离 runtime/ 下: ${info.dataDir}`,
    );
    savesDirectory = path.join(info.dataDir, "saves");

    const initialSaves = parseToolJson(
      await client.callTool({ name: "list_saves", arguments: {} }),
      "list_saves (save 前)",
    );
    assert.ok(Array.isArray(initialSaves.saves), "list_saves 缺少 saves 数组");
    assert.equal(initialSaves.saves.some((save) => save.slot === saveSlot), false, "唯一槽位意外已存在，拒绝覆盖");

    const primaryPath = path.join(savesDirectory, `${saveSlot}.msav`);
    const backupPath = `${primaryPath}${path.extname(primaryPath)}`;
    assert.equal(await pathExists(primaryPath), false, "唯一主存档文件意外已存在，拒绝覆盖");
    assert.equal(await pathExists(backupPath), false, "唯一备份存档文件意外已存在，拒绝覆盖");

    const loadedMap = parseToolJson(
      await client.callTool({ name: "load_map", arguments: { mapName: "Ancient Caldera", mode: "survival" } }),
      "load_map Ancient Caldera",
    );
    assert.equal(loadedMap.loaded, true, "Ancient Caldera 未加载");
    const initialSnapshot = await readSnapshot(client, "地图初始状态");
    assert.ok(initialSnapshot.primaryCore, "地图初始状态缺少 primaryCore");

    const progressed = parseToolJson(
      await client.callTool({ name: "wait_ticks", arguments: { ticks: 120 } }),
      "推进 120 ticks",
    );
    assert.ok(progressed.waitedTicks >= 100, `实际推进 tick 不足: ${progressed.waitedTicks}`);
    const savedSnapshot = await readSnapshot(client, "save 前状态");
    assert.equal(savedSnapshot.sessionId, initialSnapshot.sessionId, "等待 tick 不应切换世界会话");
    assert.ok(
      Math.abs(savedSnapshot.waveTimeSeconds - initialSnapshot.waveTimeSeconds) > 0.05,
      `推进后 waveTime 未变化: initial=${initialSnapshot.waveTimeSeconds}, saved=${savedSnapshot.waveTimeSeconds}`,
    );

    const saved = parseToolJson(
      await client.callTool({ name: "save_game", arguments: { slot: saveSlot } }),
      "save_game",
    );
    if (await pathExists(primaryPath)) {
      createdSaveFiles.push({ path: primaryPath, fingerprint: await fingerprint(primaryPath) });
    }
    if (await pathExists(backupPath)) {
      createdSaveFiles.push({ path: backupPath, fingerprint: await fingerprint(backupPath) });
    }
    assert.equal(saved.saved, true, "save_game 未报告 saved=true");
    assert.equal(saved.slot, saveSlot, "save_game 返回了错误槽位");
    assert.equal(path.resolve(saved.path), path.resolve(primaryPath), "save_game 返回路径不符合独占槽位");
    assert.equal(assertSession(saved, "save_game"), savedSnapshot.sessionId, "save_game 意外切换世界会话");

    const listed = parseToolJson(
      await client.callTool({ name: "list_saves", arguments: {} }),
      "list_saves (save 后)",
    );
    const listedSave = listed.saves.find((save) => save.slot === saveSlot);
    assert.ok(listedSave, "list_saves 未返回本次唯一槽位");
    assert.equal(typeof listedSave.valid, "boolean", "list_saves 缺少 valid 元数据");
    assert.equal(typeof listedSave.backupExists, "boolean", "list_saves 缺少 backupExists 元数据");
    assert.equal(typeof listedSave.backupValid, "boolean", "list_saves 缺少 backupValid 元数据");
    assert.equal(listedSave.valid, true, "本次新建存档应有效");
    assert.equal(listedSave.sourceFile, "primary", "新建存档列表来源应为 primary");
    pass(`list_saves 透明元数据通过: valid=${listedSave.valid}, backupExists=${listedSave.backupExists}, sourceFile=${listedSave.sourceFile}`);

    const changed = parseToolJson(
      await client.callTool({ name: "wait_ticks", arguments: { ticks: 30 } }),
      "保存后推进 30 ticks",
    );
    assert.ok(changed.waitedTicks >= 25, `保存后实际推进 tick 不足: ${changed.waitedTicks}`);
    const changedSnapshot = await readSnapshot(client, "回档前状态");
    assert.equal(changedSnapshot.sessionId, savedSnapshot.sessionId, "回档前世界会话意外变化");
    assert.ok(
      Math.abs(changedSnapshot.waveTimeSeconds - savedSnapshot.waveTimeSeconds) > 0.02,
      "保存后等待没有改变 waveTime，无法验证回档恢复",
    );

    const firstLoad = parseToolJson(
      await client.callTool({ name: "load_save", arguments: { slot: saveSlot } }),
      "首次 load_save",
    );
    assert.equal(firstLoad.loaded, true, "首次 load_save 未成功");
    assert.equal(firstLoad.sourceFile, "primary", "首次 load_save 未使用 primary 存档");
    const firstLoadSession = assertSession(firstLoad, "首次 load_save");
    assert.notEqual(firstLoadSession, changedSnapshot.sessionId, "首次 load_save 未切换 worldSessionId");
    const firstRestoredSnapshot = await readSnapshot(client, "首次回档后状态");
    assert.equal(firstRestoredSnapshot.sessionId, firstLoadSession, "首次回档后状态混入旧 worldSessionId");
    assertRestoredSnapshot(firstRestoredSnapshot, savedSnapshot, "首次回档");
    pass(`回档一致性通过: wave=${firstRestoredSnapshot.wave}, waveTime=${firstRestoredSnapshot.waveTimeSeconds}s, sourceFile=${firstLoad.sourceFile}`);

    const secondLoad = parseToolJson(
      await client.callTool({ name: "load_save", arguments: { slot: saveSlot } }),
      "连续 load_save",
    );
    assert.equal(secondLoad.loaded, true, "连续 load_save 未成功");
    assert.equal(secondLoad.sourceFile, "primary", "连续 load_save 未使用 primary 存档");
    const secondLoadSession = assertSession(secondLoad, "连续 load_save");
    assert.notEqual(secondLoadSession, firstLoadSession, "连续 load_save 未再次切换 worldSessionId");
    const secondRestoredSnapshot = await readSnapshot(client, "连续回档后状态");
    assert.equal(secondRestoredSnapshot.sessionId, secondLoadSession, "连续回档后状态混入旧 worldSessionId");
    assertRestoredSnapshot(secondRestoredSnapshot, savedSnapshot, "连续回档");
    pass(`连续读档会话隔离通过: 两次 load_save 均生成新 worldSessionId`);

    const beforeMissingLoad = await readSnapshot(client, "错误槽负例前状态");
    assert.equal(listed.saves.some((save) => save.slot === missingSlot), false, "错误槽位意外出现在存档列表");
    const missingResponse = await client.callTool({ name: "load_save", arguments: { slot: missingSlot } });
    assert.equal(missingResponse.isError, true, "加载不存在槽位应明确返回失败");
    assert.match(responseText(missingResponse), /未找到有效存档|SAVE_NOT_FOUND/, "错误槽位失败原因不明确");
    const afterMissingLoad = await readSnapshot(client, "错误槽负例后状态");
    assert.equal(afterMissingLoad.sessionId, beforeMissingLoad.sessionId, "错误槽位破坏了当前世界会话");
    assert.equal(afterMissingLoad.wave, beforeMissingLoad.wave, "错误槽位改变了当前 wave");
    assert.deepEqual(afterMissingLoad.items, beforeMissingLoad.items, "错误槽位改变了当前核心库存");
    pass("不存在槽位明确失败，当前世界会话与库存保持不变");

    skip("客户端战役 isCaptured 实机项目未覆盖；本脚本只验证隔离无头 Ancient Caldera 与存档回档路径");
  } finally {
    for (const created of createdSaveFiles.reverse()) {
      try {
        const currentFingerprint = await fingerprint(created.path);
        if (!sameFingerprint(currentFingerprint, created.fingerprint)) {
          cleanupFailed = true;
          console.error(`[FAIL] 独占存档文件身份已变化，跳过删除: ${created.path}`);
          continue;
        }
        await unlink(created.path);
        console.log(`[PASS] 已清理本次新建的独占存档文件: ${path.basename(created.path)}`);
      } catch (error) {
        if (error?.code === "ENOENT") continue;
        cleanupFailed = true;
        console.error(`[FAIL] 独占存档清理失败: ${created.path}: ${error?.message ?? error}`);
      }
    }

    if (connected && startedServer) {
      const stopped = await client.callTool({ name: "stop_runtime", arguments: { target: "server" } }).catch((error) => ({
        isError: true,
        content: [{ text: String(error) }],
      }));
      if (stopped.isError) {
        cleanupFailed = true;
        console.error(`[FAIL] 隔离服务端停止失败: ${responseText(stopped)}`);
      } else {
        pass("已停止本脚本启动的隔离服务端");
      }
    } else if (connected && launchCompleted) {
      skip("隔离服务端由其他调用预先启动，本脚本未停止该进程");
    }

    if (connected) {
      await client.close().catch((error) => {
        cleanupFailed = true;
        console.error(`[FAIL] MCP stdio 客户端关闭失败: ${error?.message ?? error}`);
      });
    }
  }
}

let runFailed = false;
main().catch((error) => {
  runFailed = true;
  console.error(`[FAIL] ${error?.stack ?? error}`);
}).finally(() => {
  console.log(`[SUMMARY] PASS=${stats.passed} SKIP=${stats.skipped} FAIL=${runFailed || cleanupFailed ? 1 : 0}`);
  if (runFailed || cleanupFailed) process.exitCode = 1;
});

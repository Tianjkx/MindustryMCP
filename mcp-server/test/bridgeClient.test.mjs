import assert from "node:assert/strict";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { BridgeClient, BridgeRpcError } from "../dist/bridgeClient.js";
import { jsonResult } from "../dist/index.js";

const session = {
  worldSessionId: "6e7a791e-48a1-4cd5-8a34-86b100702d08",
  tick: 240,
  sectorId: null,
  timestamp: "2026-12-28T05:00:00Z",
};

/** 用内存 bridge-info 覆盖文件发现，测试夹具只使用 node:net。 */
class FakeBridgeClient extends BridgeClient {
  constructor(info) {
    super([]);
    this.info = info;
  }

  async discoverBridgeInfo() {
    return { path: "memory://bridge-info.json", info: this.info };
  }
}

/** 启动只使用 Node 内置 TCP 的假 Bridge，并返回可独立关闭的客户端夹具。 */
async function createFakeBridge(t, respond) {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    socket.on("close", () => sockets.delete(socket));
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      let index = buffer.indexOf("\n");
      while (index >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.trim()) respond(JSON.parse(line), socket);
        index = buffer.indexOf("\n");
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const info = {
    host: "127.0.0.1",
    port: address.port,
    token: "test-token",
    pid: 1,
    headless: true,
    godMode: false,
    version: "test",
    number: 1,
    build: 1,
    dataDir: "memory://test-runtime",
    startedAt: session.timestamp,
  };

  const client = new FakeBridgeClient(info);
  t.after(async () => {
    client.disconnect();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  return client;
}

/** 用假 Bridge 返回带信封的成功响应。 */
function replyOk(request, socket, result = { pong: true }) {
  socket.write(`${JSON.stringify({ id: request.id, ok: true, result, session })}\n`);
}

async function createTempDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mindustry-bridge-client-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

function clearExplicitBridgePath(t) {
  const previous = process.env.MINDUSTRY_MCP_BRIDGE_FILE;
  delete process.env.MINDUSTRY_MCP_BRIDGE_FILE;
  t.after(() => {
    if (previous === undefined) delete process.env.MINDUSTRY_MCP_BRIDGE_FILE;
    else process.env.MINDUSTRY_MCP_BRIDGE_FILE = previous;
  });
}

async function writeBridgeInfo(filePath, info) {
  await fs.writeFile(filePath, JSON.stringify(info), "utf8");
}

test("callWithEnvelope 保留会话，call 仍只返回业务结果", async (t) => {
  const client = await createFakeBridge(t, (request, socket) => replyOk(request, socket));
  const reply = await client.callWithEnvelope("ping");
  assert.deepEqual(reply, { result: { pong: true }, session });
  assert.deepEqual(await client.call("ping"), { pong: true });
});

test("Bridge 早期协议错误携带来源、方法与超时上下文", async (t) => {
  const client = await createFakeBridge(t, (request, socket) => {
    socket.write(`${JSON.stringify({
      id: request.id,
      ok: false,
      error: { code: "PARSE_ERROR", message: "请求 JSON 无效" },
      session,
    })}\n`);
  });

  await assert.rejects(client.callWithEnvelope("inspect", {}, 321), (error) => {
    assert.ok(error instanceof BridgeRpcError);
    assert.equal(error.code, "PARSE_ERROR");
    assert.equal(error.source, "bridge");
    assert.equal(error.method, "inspect");
    assert.equal(error.timeoutMs, 321);
    assert.deepEqual(error.session, session);
    return true;
  });
});

test("jsonResult 给普通对象附加顶层 bridgeSession", () => {
  const output = JSON.parse(jsonResult({ result: { count: 2, ok: true }, session }).content[0].text);
  assert.deepEqual(output, { count: 2, ok: true, bridgeSession: session });
});

test("jsonResult 保留数组、标量和 null 的原有结构", () => {
  for (const value of [[1, 2], "text", 7, null]) {
    const output = JSON.parse(jsonResult({ result: value, session }).content[0].text);
    assert.deepEqual(output, value);
  }
});

test("jsonResult 不覆盖业务对象已有的 bridgeSession 字段", () => {
  const businessSession = { owner: "business" };
  const output = JSON.parse(jsonResult({
    result: { count: 1, bridgeSession: businessSession },
    session,
  }).content[0].text);
  assert.deepEqual(output, { count: 1, bridgeSession: businessSession });
});

test("显式 Bridge 路径失效时不回退到默认候选", async (t) => {
  clearExplicitBridgePath(t);
  const dir = await createTempDir(t);
  const explicitPath = path.join(dir, "missing-explicit.json");
  const fallbackPath = path.join(dir, "fallback.json");
  await writeBridgeInfo(fallbackPath, {
    host: "127.0.0.1",
    port: 4555,
    token: "fallback-secret-token",
    pid: process.pid,
    headless: true,
  });
  process.env.MINDUSTRY_MCP_BRIDGE_FILE = explicitPath;

  const client = new BridgeClient([fallbackPath]);
  await assert.rejects(client.discoverBridgeInfo(), (error) => {
    assert.ok(error instanceof BridgeRpcError);
    assert.equal(error.code, "BRIDGE_NOT_FOUND");
    assert.ok(error.message.includes(explicitPath));
    assert.equal(error.message.includes(fallbackPath), false);
    assert.equal(error.message.includes("fallback-secret-token"), false);
    return true;
  });
});

test("多个存活 Bridge 候选抛出不含鉴权材料的歧义错误", async (t) => {
  clearExplicitBridgePath(t);
  const dir = await createTempDir(t);
  const firstPath = path.join(dir, "server.json");
  const secondPath = path.join(dir, "client.json");
  await writeBridgeInfo(firstPath, {
    host: "127.0.0.1", port: 4101, token: "first-secret-token", pid: process.pid, headless: true,
  });
  await writeBridgeInfo(secondPath, {
    host: "127.0.0.1", port: 4102, token: "second-secret-token", pid: process.pid, headless: false,
  });

  const client = new BridgeClient([firstPath, secondPath]);
  await assert.rejects(client.discoverBridgeInfo(), (error) => {
    assert.ok(error instanceof BridgeRpcError);
    assert.equal(error.code, "AMBIGUOUS_BRIDGE_TARGET");
    assert.match(error.message, /pid=\d+/);
    assert.match(error.message, /headless=true/);
    assert.match(error.message, /headless=false/);
    assert.match(error.message, /port=4101/);
    assert.match(error.message, /port=4102/);
    assert.ok(error.message.includes(firstPath));
    assert.equal(error.message.includes("first-secret-token"), false);
    assert.equal(error.message.includes("second-secret-token"), false);
    return true;
  });
});

test("默认发现过滤对应 PID 已退出的候选", async (t) => {
  clearExplicitBridgePath(t);
  const dir = await createTempDir(t);
  const deadPath = path.join(dir, "dead.json");
  const livePath = path.join(dir, "live.json");
  await writeBridgeInfo(deadPath, {
    host: "127.0.0.1", port: 4103, token: "dead-secret-token", pid: 2147483647, headless: true,
  });
  await writeBridgeInfo(livePath, {
    host: "127.0.0.1", port: 4104, token: "live-secret-token", pid: process.pid, headless: true,
  });

  const discovered = await new BridgeClient([deadPath, livePath]).discoverBridgeInfo();
  assert.equal(discovered.path, livePath);
  assert.equal(discovered.info.port, 4104);
});

test("已连接目标仍有效时，第二个候选出现不会切换连接", async (t) => {
  clearExplicitBridgePath(t);
  const dir = await createTempDir(t);
  const firstPath = path.join(dir, "server.json");
  const secondPath = path.join(dir, "client.json");
  const firstServer = await createFakeBridge(t, (request, socket) => replyOk(request, socket, { target: "server" }));
  const secondServer = await createFakeBridge(t, (request, socket) => replyOk(request, socket, { target: "client" }));
  await writeBridgeInfo(firstPath, { ...firstServer.info, pid: process.pid, token: "server-secret-token" });

  const client = new BridgeClient([firstPath, secondPath]);
  t.after(() => client.disconnect());
  assert.deepEqual(await client.call("ping"), { target: "server" });

  await writeBridgeInfo(secondPath, { ...secondServer.info, pid: process.pid, token: "client-secret-token" });
  assert.deepEqual(await client.call("ping"), { target: "server" });
});

test("本地传输超时标记 source=client 并记录调用上下文", async (t) => {
  const client = await createFakeBridge(t, () => {});
  await assert.rejects(client.callWithEnvelope("slow_method", {}, 40), (error) => {
    assert.ok(error instanceof BridgeRpcError);
    assert.equal(error.code, "TIMEOUT");
    assert.equal(error.source, "client");
    assert.equal(error.method, "slow_method");
    assert.equal(error.timeoutMs, 40);
    return true;
  });
});

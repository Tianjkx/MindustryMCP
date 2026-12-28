import assert from "node:assert/strict";
import net from "node:net";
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

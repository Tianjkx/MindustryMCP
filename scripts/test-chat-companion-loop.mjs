import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { InMemoryTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js";
import { McpServer } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js";
import { z } from "../mcp-server/node_modules/zod/index.js";
import {
  ALLOWED_TOOLS,
  REPO_ROOT,
  CompanionLoop,
  assertStatePathSafe,
  callChatTool,
  createSafeLogger,
  isVerifiedHumanChat,
  matchesFilter,
  requestChatCompletion,
  runDaemon,
  runWithCleanup,
  sanitizeReply,
  validateConfig,
} from "./chat-companion-loop.mjs";

const targetPath = path.resolve(os.tmpdir(), "chat-companion-test-bridge-info.json");

function defaultHistory(overrides = {}) {
  return {
    messages: [{ seq: 8, type: "chat", identityVerified: true, isSelf: false, sender: "Old player", message: "old chat" }],
    nextSeq: 9,
    oldestSeq: 1,
    worldSessionId: "session-a",
    sessionChanged: false,
    cursorExpired: false,
    ...overrides,
  };
}

function jsonToolResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

async function makeMcp(t, handlers = {}) {
  const calls = [];
  const server = new McpServer({ name: "chat-companion-test", version: "1" });
  const definitions = {
    get_chat_history: {
      limit: z.number().optional(), includeSystem: z.boolean().optional(),
    },
    wait_for_chat: {
      afterSeq: z.number().optional(), worldSessionId: z.string().optional(), timeoutMs: z.number().optional(),
      excludeSelf: z.boolean().optional(), includeSystem: z.boolean().optional(), limit: z.number().optional(),
    },
    send_chat: { message: z.string(), sender: z.string().optional() },
  };
  for (const name of ALLOWED_TOOLS) {
    server.tool(name, `Fake ${name}`, definitions[name], async (args) => {
      calls.push({ name, args });
      try {
        const handler = handlers[name] ?? (name === "get_chat_history"
          ? async () => defaultHistory()
          : name === "wait_for_chat" ? async () => ({ ...defaultHistory(), messages: [], timedOut: true })
            : async () => ({ sent: true }));
        return jsonToolResult(await handler(args));
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ code: error?.code ?? "FAKE_FAILURE" }) }] };
      }
    });
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "chat-companion-test-client", version: "1" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  });
  return { client, calls, server };
}

async function makeTempState(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "chat-companion-loop-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return path.join(dir, "state.json");
}

function loopFor(client, statePath, overrides = {}) {
  return new CompanionLoop({
    client,
    config: validateConfig({ cooldownMs: 0, globalCooldownMs: 0, ...overrides.config }),
    runtimeMode: overrides.runtimeMode ?? "dry-run",
    bridgeTargetPath: targetPath,
    statePath,
    logger: overrides.logger ?? createSafeLogger(() => {}),
    fetchImpl: overrides.fetchImpl ?? fetch,
    now: overrides.now ?? Date.now,
    sleep: overrides.sleep ?? (async () => {}),
    random: overrides.random ?? (() => 0.5),
  });
}

test("首次启动只锚定游标，重启后从落盘游标继续", async (t) => {
  const statePath = await makeTempState(t);
  const first = await makeMcp(t);
  const loop1 = loopFor(first.client, statePath);
  await loop1.initialize();
  assert.equal(loop1.state.nextSeq, 9);
  assert.equal(first.calls.filter((call) => call.name === "get_chat_history").length, 1);
  assert.equal(first.calls.filter((call) => call.name === "wait_for_chat").length, 0);
  assert.equal(first.calls.filter((call) => call.name === "send_chat").length, 0);

  let waitArgs;
  const second = await makeMcp(t, {
    wait_for_chat: async (args) => {
      waitArgs = args;
      return { ...defaultHistory(), messages: [], nextSeq: 9, timedOut: true };
    },
  });
  const loop2 = loopFor(second.client, statePath);
  await loop2.initialize();
  assert.equal(second.calls.filter((call) => call.name === "get_chat_history").length, 0);
  await loop2.runCycle();
  assert.equal(waitArgs.afterSeq, 9);
  assert.equal(waitArgs.worldSessionId, "session-a");
  assert.equal(loop2.state.nextSeq, 9);
});

test("cursorExpired 持久化暂停且不前移游标", async (t) => {
  const statePath = await makeTempState(t);
  const mcp = await makeMcp(t, {
    wait_for_chat: async () => ({ ...defaultHistory({ nextSeq: 90, cursorExpired: true }), messages: [] }),
  });
  const loop = loopFor(mcp.client, statePath);
  await loop.initialize();
  const result = await loop.runCycle();
  assert.deepEqual(result, { paused: true, reason: "CURSOR_EXPIRED" });
  assert.equal(loop.state.status, "CURSOR_EXPIRED");
  assert.equal(loop.state.nextSeq, 9);
  const stored = JSON.parse(await fs.readFile(statePath, "utf8"));
  assert.equal(stored.status, "CURSOR_EXPIRED");
  assert.equal(stored.nextSeq, 9);
  await assert.rejects(loopFor(mcp.client, statePath).initialize(), (error) => error.code === "CURSOR_EXPIRED_RECOVERY_REQUIRED");
});

test("sessionChanged 清空上下文并锚定新会话游标", async (t) => {
  const statePath = await makeTempState(t);
  const mcp = await makeMcp(t, {
    wait_for_chat: async () => ({ ...defaultHistory({ worldSessionId: "session-b", nextSeq: 21, sessionChanged: true }), messages: [] }),
  });
  const loop = loopFor(mcp.client, statePath);
  await loop.initialize();
  loop.context.push({ role: "user", content: "private old context" });
  const result = await loop.runCycle();
  assert.equal(result.sessionChanged, true);
  assert.equal(loop.state.worldSessionId, "session-b");
  assert.equal(loop.state.nextSeq, 21);
  assert.deepEqual(loop.context, []);
});

test("严格身份/类型过滤，all、allowlist、blocklist 切换符合规则", async (t) => {
  const rejected = [
    { type: "join", identityVerified: true, isSelf: false },
    { type: "leave", identityVerified: true, isSelf: false },
    { type: "system", identityVerified: true, isSelf: false },
    { type: "chat", identityVerified: true, isSelf: true },
    { type: "chat", identityVerified: false, isSelf: false },
  ];
  for (const message of rejected) assert.equal(isVerifiedHumanChat(message), false);
  const identity = { type: "chat", identityVerified: true, isSelf: false, senderUuid: "uuid-a", sender: "A" };
  assert.equal(matchesFilter(identity, validateConfig({ mode: "all" })), true);
  assert.equal(matchesFilter(identity, validateConfig({ mode: "allowlist", allowlist: ["uuid-a"] })), true);
  assert.equal(matchesFilter(identity, validateConfig({ mode: "allowlist", allowlist: ["uuid-b"] })), false);
  assert.equal(matchesFilter(identity, validateConfig({ mode: "blocklist", blocklist: ["uuid-a"] })), false);
  assert.equal(matchesFilter(identity, validateConfig({ mode: "blocklist", blocklist: ["uuid-b"] })), true);
  const localIdentity = { ...identity, senderUuid: "[LOCAL]" };
  assert.equal(matchesFilter(localIdentity, validateConfig({ mode: "allowlist", allowlist: ["[LOCAL]"] })), true);

  const events = [
    ...rejected.map((message, index) => ({ ...message, seq: 10 + index, message: "filtered body" })),
    { ...identity, seq: 15, message: "one verified chat" },
  ];
  const logs = [];
  const mcp = await makeMcp(t, {
    wait_for_chat: async () => ({ ...defaultHistory({ nextSeq: 15 }), messages: events }),
  });
  const loop = loopFor(mcp.client, await makeTempState(t), {
    logger: createSafeLogger((line) => logs.push(JSON.parse(line))),
  });
  await loop.initialize();
  await loop.runCycle();
  assert.equal(logs.filter((entry) => entry.event === "message-accepted").length, 1);
  assert.equal(logs.filter((entry) => entry.event === "message-filtered").length, 5);
  assert.equal(logs.filter((entry) => entry.event === "dry-run-reply-preview").length, 1);
  assert.equal(mcp.calls.some((call) => call.name === "send_chat"), false);
});

test("发送结果不明写 OUTCOME_UNKNOWN，停发且不自动重试", async (t) => {
  const statePath = await makeTempState(t);
  const logs = [];
  let sendCount = 0;
  let pendingBeforeSend;
  const mcp = await makeMcp(t, {
    wait_for_chat: async () => ({ ...defaultHistory({ nextSeq: 10 }), messages: [
      { seq: 10, type: "chat", identityVerified: true, isSelf: false, sender: "Alice", senderUuid: "uuid-a", message: "secret chat body" },
    ] }),
    send_chat: async () => {
      sendCount++;
      pendingBeforeSend = JSON.parse(await fs.readFile(statePath, "utf8"));
      throw Object.assign(new Error("connection dropped after write"), { code: "CONNECTION_LOST" });
    },
  });
  const oldKey = process.env.CHAT_COMPANION_TEST_KEY;
  process.env.CHAT_COMPANION_TEST_KEY = "secret-api-key";
  t.after(() => {
    if (oldKey === undefined) delete process.env.CHAT_COMPANION_TEST_KEY;
    else process.env.CHAT_COMPANION_TEST_KEY = oldKey;
  });
  const loop = loopFor(mcp.client, statePath, {
    runtimeMode: "live",
    config: { baseUrl: "https://api.example.invalid/v1", model: "test-model", apiKeyEnv: "CHAT_COMPANION_TEST_KEY" },
    logger: createSafeLogger((line) => logs.push(line)),
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: "secret reply" } }] }), { status: 200 }),
  });
  await loop.initialize();
  await assert.rejects(loop.runCycle(), (error) => error.code === "OUTCOME_UNKNOWN");
  assert.equal(loop.state.status, "OUTCOME_UNKNOWN");
  assert.equal(loop.state.nextSeq, 9);
  assert.equal(loop.state.pendingSend.seq, 10);
  assert.equal(pendingBeforeSend.status, "SENDING");
  assert.equal(pendingBeforeSend.pendingSend.seq, 10);
  await assert.rejects(loop.runCycle(), (error) => error.code === "OUTCOME_UNKNOWN");
  assert.equal(sendCount, 1);
  const storedText = await fs.readFile(statePath, "utf8");
  assert.equal(storedText.includes("secret chat body"), false);
  assert.equal(storedText.includes("secret reply"), false);
  assert.equal(storedText.includes("secret-api-key"), false);
  const logged = logs.join("\n");
  assert.equal(logged.includes("secret chat body"), false);
  assert.equal(logged.includes("secret reply"), false);
  assert.equal(logged.includes("secret-api-key"), false);
  assert.equal(logged.includes("bridge-secret-token"), false);
});

test("WAIT_ALREADY_ACTIVE 与传输 TIMEOUT 指数退避；正常 timedOut 续游标", async (t) => {
  const statePath = await makeTempState(t);
  const sleeps = [];
  let waitCount = 0;
  const client = {
    async callTool({ name }) {
      if (name === "get_chat_history") return jsonToolResult(defaultHistory());
      if (name === "wait_for_chat") {
        waitCount++;
        if (waitCount === 1) throw Object.assign(new Error("busy"), { code: "WAIT_ALREADY_ACTIVE" });
        if (waitCount === 2) throw Object.assign(new Error("transport timeout"), { code: "TIMEOUT" });
        if (waitCount === 3) throw new Error("Bridge connection closed");
        return jsonToolResult({ ...defaultHistory({ nextSeq: 12 }), messages: [], timedOut: true });
      }
      throw new Error(`unexpected tool ${name}`);
    },
  };
  const loop = loopFor(client, statePath, { sleep: async (ms) => sleeps.push(ms), random: () => 0.5 });
  await loop.initialize();
  await loop.runCycle();
  await loop.runCycle();
  await loop.runCycle();
  assert.deepEqual(sleeps, [500, 1000, 2000]);
  const normalTimeout = await loop.runCycle();
  assert.equal(normalTimeout.timedOut, true);
  assert.equal(loop.state.nextSeq, 12);
  assert.deepEqual(sleeps, [500, 1000, 2000]);
});

test("live-listen-only 只监听并计数，不请求 LLM 或发送聊天", async (t) => {
  const statePath = await makeTempState(t);
  let fetchCount = 0;
  const mcp = await makeMcp(t, {
    wait_for_chat: async () => ({ ...defaultHistory({ nextSeq: 10 }), messages: [
      { seq: 10, type: "chat", identityVerified: true, isSelf: false, senderUuid: "uuid-a", sender: "Alice", message: "private body" },
    ] }),
  });
  const logs = [];
  const loop = loopFor(mcp.client, statePath, {
    runtimeMode: "live-listen-only",
    config: { baseUrl: "http://127.0.0.1:1/v1", model: "test-model" },
    fetchImpl: async () => { fetchCount++; throw new Error("must not call HTTP"); },
    logger: createSafeLogger((line) => logs.push(line)),
  });
  await loop.initialize();
  await loop.runCycle();
  assert.equal(fetchCount, 0);
  assert.equal(mcp.calls.some((call) => call.name === "send_chat"), false);
  assert.equal(logs.join("\n").includes("private body"), false);
  assert.equal(loop.state.nextSeq, 10);
});

test("live 模式同时执行单玩家与全局冷却", async (t) => {
  const statePath = await makeTempState(t);
  let fetchCount = 0;
  let sendCount = 0;
  const mcp = await makeMcp(t, {
    wait_for_chat: async () => ({ ...defaultHistory({ nextSeq: 12 }), messages: [
      { seq: 10, type: "chat", identityVerified: true, isSelf: false, sender: "Alice", senderUuid: "uuid-a", message: "first" },
      { seq: 11, type: "chat", identityVerified: true, isSelf: false, sender: "Alice", senderUuid: "uuid-a", message: "second" },
      { seq: 12, type: "chat", identityVerified: true, isSelf: false, sender: "Bob", senderUuid: "uuid-b", message: "third" },
    ] }),
    send_chat: async () => { sendCount++; return { sent: true }; },
  });
  const oldKey = process.env.CHAT_COMPANION_COOLDOWN_KEY;
  process.env.CHAT_COMPANION_COOLDOWN_KEY = "local-test-key";
  t.after(() => {
    if (oldKey === undefined) delete process.env.CHAT_COMPANION_COOLDOWN_KEY;
    else process.env.CHAT_COMPANION_COOLDOWN_KEY = oldKey;
  });
  const loop = loopFor(mcp.client, statePath, {
    runtimeMode: "live",
    config: {
      baseUrl: "https://api.example.invalid/v1",
      model: "test-model",
      apiKeyEnv: "CHAT_COMPANION_COOLDOWN_KEY",
      cooldownMs: 1000,
      globalCooldownMs: 500,
    },
    now: () => 10_000,
    fetchImpl: async () => {
      fetchCount++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "brief reply" } }] }), { status: 200 });
    },
  });
  await loop.initialize();
  await loop.runCycle();
  assert.equal(fetchCount, 1);
  assert.equal(sendCount, 1);
  assert.equal(loop.state.nextSeq, 12);
});

test("HTTP 拒绝重定向、超时和超大响应，剥离控制字符并截断回复", async (t) => {
  const routes = new Map();
  const server = createServer((request, response) => {
    const handler = routes.get(request.url);
    if (handler) handler(request, response);
    else { response.writeHead(404); response.end(); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;
  const config = validateConfig({ baseUrl, model: "test", maxResponseBytes: 1024, httpTimeoutMs: 100, maxReplyChars: 5 });
  const messages = [{ role: "user", content: "request body" }];

  routes.set("/v1/chat/completions", (_request, response) => {
    response.writeHead(302, { location: "/target" });
    response.end();
  });
  await assert.rejects(requestChatCompletion({ config, apiKey: "local-secret", messages }), (error) => error.code === "HTTP_REQUEST_FAILED");

  routes.set("/v1/chat/completions", (_request, response) => {
    setTimeout(() => {
      if (!response.destroyed) { response.writeHead(200, { "content-type": "application/json" }); response.end("{}"); }
    }, 250);
  });
  await assert.rejects(requestChatCompletion({ config, apiKey: "local-secret", messages }), (error) => error.code === "HTTP_TIMEOUT");

  routes.set("/v1/chat/completions", (_request, response) => {
    const body = JSON.stringify({ choices: [{ message: { content: "x".repeat(2000) } }] });
    response.writeHead(200, { "content-type": "application/json", "transfer-encoding": "chunked" });
    response.end(body);
  });
  await assert.rejects(requestChatCompletion({ config, apiKey: "local-secret", messages }), (error) => error.code === "HTTP_RESPONSE_TOO_LARGE");

  routes.set("/v1/chat/completions", (_request, response) => {
    const body = JSON.stringify({ choices: [{ message: { content: "hello\u0001world\n" } }] });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(body);
  });
  const completion = await requestChatCompletion({ config, apiKey: "local-secret", messages });
  assert.equal(completion.reply, "hello");
  assert.equal(sanitizeReply("a\u007Fb\ncd", 3), "abc");
});

test("日志只接收脱敏字段，白名单阻止任何非聊天工具", async () => {
  const lines = [];
  const logger = createSafeLogger((line) => lines.push(line));
  logger("test-event", { message: "FULL CHAT BODY", apiKey: "secret-api-key", token: "bridge-secret-token", length: 12, code: "TIMEOUT" });
  const output = lines.join("\n");
  assert.equal(output.includes("FULL CHAT BODY"), false);
  assert.equal(output.includes("secret-api-key"), false);
  assert.equal(output.includes("bridge-secret-token"), false);
  assert.equal(output.includes('"length":12'), true);

  const invoked = [];
  const client = { callTool: async (request) => { invoked.push(request.name); return jsonToolResult({}); } };
  await assert.rejects(callChatTool(client, "place_block", {}), (error) => error.code === "TOOL_NOT_ALLOWED");
  assert.deepEqual(invoked, []);
  assert.deepEqual(ALLOWED_TOOLS, ["get_chat_history", "wait_for_chat", "send_chat"]);
});

test("状态文件路径只能落在 .local 或仓库外", () => {
  assert.throws(() => assertStatePathSafe(path.join(REPO_ROOT, "scripts", "state.json")), /STATE_PATH_MUST_BE_IGNORED/);
  assert.equal(assertStatePathSafe(path.join(REPO_ROOT, ".local", "chat-companion", "state.json")), path.join(REPO_ROOT, ".local", "chat-companion", "state.json"));
});

test("优雅停止路径释放 MCP 客户端与传输", async () => {
  const controller = new AbortController();
  let clientClosed = 0;
  let transportClosed = 0;
  const loop = { run: async (signal) => { signal.abort?.(); controller.abort(); return { stopped: true, reason: "signal" }; } };
  const result = await runWithCleanup(loop, { close: async () => { clientClosed++; } }, { close: async () => { transportClosed++; } }, controller.signal);
  assert.equal(result.reason, "signal");
  assert.equal(clientClosed, 1);
  assert.equal(transportClosed, 1);
});

test("allowlist/blocklist 身份未知仍 fail-closed", () => {
  const unknown = { type: "chat", identityVerified: false, isSelf: false, senderUuid: "uuid-a" };
  assert.equal(matchesFilter(unknown, validateConfig({ mode: "all" })), false);
  assert.equal(matchesFilter(unknown, validateConfig({ mode: "allowlist", allowlist: ["uuid-a"] })), false);
  assert.equal(matchesFilter(unknown, validateConfig({ mode: "blocklist", blocklist: [] })), false);
});

test("live 模式缺少或指定无效 Bridge 时 fail-closed，默认 dry-run 离线退出", async () => {
  await assert.rejects(
    runDaemon({ argv: ["--live-listen-only", "--config", path.join(os.tmpdir(), "missing-chat-config.json")], env: {}, logger: createSafeLogger(() => {}) }),
    (error) => error.message === "BRIDGE_TARGET_REQUIRED",
  );
  await assert.rejects(
    runDaemon({ argv: ["--live", "--config", path.join(os.tmpdir(), "missing-chat-config.json")], env: { MINDUSTRY_MCP_BRIDGE_FILE: path.join(os.tmpdir(), "missing-chat-bridge.json") }, logger: createSafeLogger(() => {}) }),
    (error) => error.message === "BRIDGE_TARGET_INVALID",
  );
  const result = await runDaemon({ argv: ["--config", path.join(os.tmpdir(), "missing-chat-config.json")], env: {}, logger: createSafeLogger(() => {}) });
  assert.equal(result.status, "dry-run-offline");
});

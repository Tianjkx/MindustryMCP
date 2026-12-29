import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(scriptDir, "..");
export const ALLOWED_TOOLS = Object.freeze(["get_chat_history", "wait_for_chat", "send_chat"]);
const allowedToolSet = new Set(ALLOWED_TOOLS);
const defaultStatePath = path.join(REPO_ROOT, ".local", "chat-companion", "state.json");
const defaultConfigPath = path.join(REPO_ROOT, ".local", "chat-companion", "config.json");
const localDryRunReply = "收到，我会留意。";
const waitErrorCodes = new Set([
  "WAIT_ALREADY_ACTIVE", "TIMEOUT", "CONNECTION_LOST", "CONNECTION_CLOSED",
  "CONNECT_FAILED", "WRITE_FAILED", "ECONNRESET", "EPIPE", "ETIMEDOUT",
]);

export class ChatToolError extends Error {
  constructor(code) {
    super(code);
    this.name = "ChatToolError";
    this.code = safeCode(code);
  }
}

function safeCode(value) {
  return typeof value === "string" && /^[A-Z0-9_]{1,64}$/.test(value) ? value : "UNKNOWN";
}

function transportErrorCode(error) {
  if (typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)) return error.code;
  const message = typeof error?.message === "string" ? error.message : "";
  const tagged = /^\[([A-Z0-9_]+)\]/.exec(message);
  if (tagged) return safeCode(tagged[1]);
  for (const code of waitErrorCodes) {
    if (new RegExp(`\\b${code}\\b`, "i").test(message)) return code;
  }
  if (/connection\s+(?:is\s+)?closed|disconnected/i.test(message)) return "CONNECTION_CLOSED";
  if (/socket hang up|connection reset/i.test(message)) return "CONNECTION_LOST";
  if (/timed?\s*out|timeout/i.test(message)) return "TIMEOUT";
  return "MCP_TRANSPORT_ERROR";
}

function toolErrorCode(payload, text) {
  if (payload && typeof payload.code === "string") return safeCode(payload.code);
  if (payload && typeof payload.error === "string") {
    const match = /^\[([A-Z0-9_]+)\]/.exec(payload.error);
    if (match) return safeCode(match[1]);
  }
  const match = /^\[([A-Z0-9_]+)\]/.exec(text ?? "");
  return match ? safeCode(match[1]) : "MCP_TOOL_ERROR";
}

/** 只解析聊天工具响应；工具错误正文不进入任何日志。 */
export async function callChatTool(client, name, args = {}) {
  if (!allowedToolSet.has(name)) throw new ChatToolError("TOOL_NOT_ALLOWED");
  let response;
  try {
    response = await client.callTool({ name, arguments: args });
  } catch (error) {
    throw new ChatToolError(transportErrorCode(error));
  }

  const text = response?.content?.find((item) => item?.type === "text")?.text ?? "";
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new ChatToolError("MCP_INVALID_JSON");
  }
  if (response?.isError || payload?.ok === false) throw new ChatToolError(toolErrorCode(payload, text));
  return payload;
}

function logEvent(logger, event, fields = {}) {
  const safeFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (["seq", "length", "elapsedMs", "count", "cooldownMs", "attempt", "delayMs", "nextSeq"].includes(key)
      && Number.isSafeInteger(value)) safeFields[key] = value;
    else if (["type", "mode", "status", "code", "reason"].includes(key)
      && typeof value === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(value)) safeFields[key] = value;
    else if (["timedOut", "accepted"].includes(key) && typeof value === "boolean") safeFields[key] = value;
  }
  logger(JSON.stringify({ event, ...safeFields }));
}

export function createSafeLogger(sink = (line) => console.log(line)) {
  return (event, fields = {}) => logEvent(sink, event, fields);
}

export async function runWithCleanup(loop, client, transport, signal) {
  try {
    return await loop.run(signal);
  } finally {
    await Promise.resolve(client?.close?.()).catch(() => {});
    await Promise.resolve(transport?.close?.()).catch(() => {});
  }
}

function isPlainObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function requireString(value, name, { allowEmpty = false } = {}) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) throw new Error(`INVALID_CONFIG_${name}`);
  return value;
}

function requireBoundedInteger(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`INVALID_CONFIG_${name}`);
  return value;
}

const configDefaults = Object.freeze({
  mode: "all",
  allowlist: [],
  blocklist: [],
  baseUrl: "",
  model: "",
  apiKeyEnv: "OPENAI_API_KEY",
  systemPrompt: "你是 Mindustry 联机房间中的简洁聊天伙伴。只回应玩家提出的问题，不提出游戏操作或执行建造。",
  cooldownMs: 5000,
  globalCooldownMs: 1500,
  maxReplyChars: 240,
  maxContextMessages: 12,
  maxResponseBytes: 262144,
  httpTimeoutMs: 15000,
  senderName: "AI",
});

export function validateConfig(input = {}) {
  if (!isPlainObject(input)) throw new Error("INVALID_CONFIG_OBJECT");
  const config = { ...configDefaults, ...input };
  if (!["all", "allowlist", "blocklist"].includes(config.mode)) throw new Error("INVALID_CONFIG_MODE");
  for (const name of ["allowlist", "blocklist"]) {
    if (!Array.isArray(config[name]) || config[name].some((item) => typeof item !== "string" || !item.trim())) {
      throw new Error(`INVALID_CONFIG_${name.toUpperCase()}`);
    }
    config[name] = [...new Set(config[name].map((item) => item.trim()))];
  }
  config.baseUrl = requireString(config.baseUrl, "BASE_URL", { allowEmpty: true }).trim();
  config.model = requireString(config.model, "MODEL", { allowEmpty: true }).trim();
  config.apiKeyEnv = requireString(config.apiKeyEnv, "API_KEY_ENV").trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(config.apiKeyEnv)) throw new Error("INVALID_CONFIG_API_KEY_ENV");
  config.systemPrompt = requireString(config.systemPrompt, "SYSTEM_PROMPT");
  config.senderName = requireString(config.senderName, "SENDER_NAME");
  config.cooldownMs = requireBoundedInteger(config.cooldownMs, "COOLDOWN_MS", 0, 86_400_000);
  config.globalCooldownMs = requireBoundedInteger(config.globalCooldownMs, "GLOBAL_COOLDOWN_MS", 0, 86_400_000);
  config.maxReplyChars = requireBoundedInteger(config.maxReplyChars, "MAX_REPLY_CHARS", 1, 2000);
  config.maxContextMessages = requireBoundedInteger(config.maxContextMessages, "MAX_CONTEXT_MESSAGES", 1, 100);
  config.maxResponseBytes = requireBoundedInteger(config.maxResponseBytes, "MAX_RESPONSE_BYTES", 1024, 10_000_000);
  config.httpTimeoutMs = requireBoundedInteger(config.httpTimeoutMs, "HTTP_TIMEOUT_MS", 100, 300_000);
  if (config.baseUrl) {
    let url;
    try { url = new URL(config.baseUrl); } catch { throw new Error("INVALID_CONFIG_BASE_URL"); }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error("INVALID_CONFIG_BASE_URL");
    }
  }
  return config;
}

export async function loadConfig(configPath = defaultConfigPath) {
  try {
    return validateConfig(JSON.parse(await fs.readFile(configPath, "utf8")));
  } catch (error) {
    if (error?.code === "ENOENT") return validateConfig();
    if (error instanceof SyntaxError) throw new Error("INVALID_CONFIG_JSON");
    throw error;
  }
}

export function sanitizeReply(value, maxChars) {
  if (typeof value !== "string") throw new ChatToolError("HTTP_INVALID_REPLY");
  const stripped = value.replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim();
  return [...stripped].slice(0, maxChars).join("");
}

function endpointFromBase(baseUrl) {
  const endpoint = new URL(baseUrl);
  const prefix = endpoint.pathname.replace(/\/+$/, "");
  endpoint.pathname = `${prefix}/chat/completions`.replace(/^\/\/chat/, "/chat");
  endpoint.search = "";
  endpoint.hash = "";
  return endpoint;
}

/** OpenAI 兼容 Chat Completions：拒绝重定向、限制超时与整个响应体字节数。 */
export async function requestChatCompletion({ config, apiKey, messages, fetchImpl = fetch }) {
  if (!config.baseUrl || !config.model || !apiKey) throw new ChatToolError("HTTP_CONFIG_MISSING");
  const controller = new AbortController();
  let timer;
  const startedAt = Date.now();
  try {
    timer = setTimeout(() => controller.abort(), config.httpTimeoutMs);
    const response = await fetchImpl(endpointFromBase(config.baseUrl), {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: config.model, messages }),
    });
    if (!response.ok) throw new ChatToolError(`HTTP_STATUS_${response.status}`);
    const lengthHeader = response.headers.get("content-length");
    if (lengthHeader && /^\d+$/.test(lengthHeader) && Number(lengthHeader) > config.maxResponseBytes) {
      await response.body?.cancel().catch(() => {});
      throw new ChatToolError("HTTP_RESPONSE_TOO_LARGE");
    }
    if (!response.body) throw new ChatToolError("HTTP_EMPTY_BODY");

    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > config.maxResponseBytes) {
        await reader.cancel().catch(() => {});
        throw new ChatToolError("HTTP_RESPONSE_TOO_LARGE");
      }
      chunks.push(Buffer.from(value));
    }
    let payload;
    try { payload = JSON.parse(Buffer.concat(chunks, totalBytes).toString("utf8")); }
    catch { throw new ChatToolError("HTTP_INVALID_JSON"); }
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new ChatToolError("HTTP_INVALID_REPLY");
    return { reply: sanitizeReply(content, config.maxReplyChars), elapsedMs: Date.now() - startedAt };
  } catch (error) {
    if (error instanceof ChatToolError) throw error;
    if (controller.signal.aborted) throw new ChatToolError("HTTP_TIMEOUT");
    if (error?.name === "AbortError") throw new ChatToolError("HTTP_TIMEOUT");
    throw new ChatToolError("HTTP_REQUEST_FAILED");
  } finally {
    clearTimeout(timer);
  }
}

export function isVerifiedHumanChat(message) {
  return isPlainObject(message)
    && message.type === "chat"
    && message.identityVerified === true
    && message.isSelf === false;
}

function identityValues(message) {
  return [message.senderUuid, message.sender].filter((value) => typeof value === "string" && value.length > 0);
}

export function matchesFilter(message, config) {
  if (!isVerifiedHumanChat(message)) return false;
  const values = identityValues(message);
  if (config.mode === "allowlist") return values.some((value) => config.allowlist.includes(value));
  if (config.mode === "blocklist") return !values.some((value) => config.blocklist.includes(value));
  return config.mode === "all";
}

function identityCooldownKey(message) {
  const identity = typeof message.senderUuid === "string" && message.senderUuid
    ? message.senderUuid
    : typeof message.sender === "string" ? message.sender : "unknown-player";
  return createHash("sha256").update(identity).digest("hex");
}

function sessionSeqKey(targetPath, worldSessionId, seq) {
  return `${targetPath}\u0000${worldSessionId}\u0000${seq}`;
}

function safeCursor(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function abortableSleep(ms, signal) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
    if (signal?.aborted) done();
  });
}

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

export function assertStatePathSafe(statePath, repoRoot = REPO_ROOT) {
  const absolute = path.resolve(statePath);
  const root = path.resolve(repoRoot);
  if (isInside(root, absolute)) {
    const relative = path.relative(root, absolute).split(path.sep).join("/");
    if (relative !== ".local" && !relative.startsWith(".local/")) throw new Error("STATE_PATH_MUST_BE_IGNORED");
  }
  return absolute;
}

export async function writeStateAtomic(statePath, state) {
  const absolute = assertStatePathSafe(statePath);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  const rootReal = await fs.realpath(REPO_ROOT);
  const parentReal = await fs.realpath(path.dirname(absolute));
  if (isInside(rootReal, parentReal)) {
    const relative = path.relative(rootReal, parentReal).split(path.sep).join("/");
    if (relative !== ".local" && !relative.startsWith(".local/")) throw new Error("STATE_PATH_MUST_BE_IGNORED");
  }
  const temporary = `${absolute}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await fs.rename(temporary, absolute);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

async function readState(statePath) {
  try {
    const state = JSON.parse(await fs.readFile(statePath, "utf8"));
    if (!isPlainObject(state) || state.version !== 1 || typeof state.bridgeTargetPath !== "string"
      || typeof state.worldSessionId !== "string" || !safeCursor(state.nextSeq)) throw new Error("INVALID_STATE");
    return state;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    if (error instanceof SyntaxError) throw new Error("INVALID_STATE_JSON");
    throw error;
  }
}

function validateBridgeInfo(info) {
  return isPlainObject(info)
    && typeof info.host === "string" && info.host.trim().length > 0
    && Number.isInteger(info.port) && info.port > 0 && info.port <= 65535
    && typeof info.token === "string" && info.token.length > 0
    && (info.pid === undefined || (Number.isSafeInteger(info.pid) && info.pid > 0));
}

export async function validateExplicitBridgeFile(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("BRIDGE_TARGET_REQUIRED");
  const absolute = path.resolve(value.trim());
  let parsed;
  try { parsed = JSON.parse(await fs.readFile(absolute, "utf8")); }
  catch (error) {
    if (error instanceof SyntaxError) throw new Error("BRIDGE_TARGET_INVALID");
    throw new Error(error?.code === "ENOENT" ? "BRIDGE_TARGET_INVALID" : "BRIDGE_TARGET_INVALID");
  }
  if (!validateBridgeInfo(parsed)) throw new Error("BRIDGE_TARGET_INVALID");
  return absolute;
}

export function parseArgs(argv) {
  let runtimeMode = "dry-run";
  let selectedMode = false;
  let configPath = defaultConfigPath;
  let statePath = defaultStatePath;
  let recoverCursor = false;
  let reconcileUnknown = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (["--dry-run", "--live-listen-only", "--live"].includes(arg)) {
      if (selectedMode) throw new Error("MODE_MUST_BE_UNIQUE");
      selectedMode = true;
      runtimeMode = arg === "--dry-run" ? "dry-run" : arg === "--live-listen-only" ? "live-listen-only" : "live";
    } else if (arg === "--config" || arg === "--state-file") {
      const value = argv[++i];
      if (!value) throw new Error("OPTION_VALUE_REQUIRED");
      if (arg === "--config") configPath = path.resolve(value);
      else statePath = path.resolve(value);
    } else if (arg === "--recover-cursor-expired") {
      recoverCursor = true;
    } else if (arg === "--reconcile-unknown") {
      const value = argv[++i];
      if (!["sent", "retry", "drop"].includes(value)) throw new Error("RECONCILE_STRATEGY_REQUIRED");
      reconcileUnknown = value;
    } else if (arg === "--help" || arg === "-h") {
      return { help: true };
    } else {
      throw new Error("UNKNOWN_ARGUMENT");
    }
  }
  return { runtimeMode, configPath, statePath, recoverCursor, reconcileUnknown };
}

export function helpText() {
  return [
    "Mindustry 独立常驻陪聊守护进程；不唤醒已结束的 T3 会话，外部 T3 唤醒 API 仍为 BLOCKED_EXTERNAL_API。",
    "用法：node scripts/chat-companion-loop.mjs [--dry-run | --live-listen-only | --live] [--config 路径] [--state-file 路径]",
    "默认 --dry-run：无外部 LLM HTTP、无 send_chat；若未设置显式 Bridge 目标则只做离线安全检查并退出。",
    "--live-listen-only：显式 Bridge 监听与脱敏计数；不调用外部 HTTP 或 send_chat。",
    "--live：显式 Bridge + OpenAI 兼容 Chat Completions + send_chat。",
    "游标过期后须显式使用 --recover-cursor-expired 接受从当前历史尾部重锚定。",
    "发送结果不明后须先人工对账，再用 --reconcile-unknown sent|retry|drop 选择处理方式。",
    "身份只接受 identityVerified=true 且 isSelf=false 的 chat；senderUuid 在联机房可能恒为 [LOCAL]，无头模式身份未验证时会拒绝回复。",
  ].join("\n");
}

export class CompanionLoop {
  constructor({
    client,
    config = validateConfig(),
    runtimeMode = "dry-run",
    bridgeTargetPath,
    statePath = defaultStatePath,
    logger = createSafeLogger(),
    fetchImpl = fetch,
    now = Date.now,
    sleep = abortableSleep,
    random = Math.random,
  }) {
    if (!["dry-run", "live-listen-only", "live"].includes(runtimeMode)) throw new Error("INVALID_RUNTIME_MODE");
    this.client = client;
    this.config = validateConfig(config);
    this.runtimeMode = runtimeMode;
    this.bridgeTargetPath = path.resolve(bridgeTargetPath);
    this.statePath = assertStatePathSafe(statePath);
    this.logger = logger;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.sleep = sleep;
    this.random = random;
    this.state = null;
    this.context = [];
    this.playerSentAt = new Map();
    this.lastGlobalSentAt = null;
    this.backoffAttempt = 0;
  }

  async persist() {
    await writeStateAtomic(this.statePath, this.state);
  }

  async historyBaseline() {
    const result = await callChatTool(this.client, "get_chat_history", { limit: 100, includeSystem: false });
    if (typeof result.worldSessionId !== "string" || !safeCursor(result.nextSeq)) throw new ChatToolError("INVALID_CHAT_HISTORY");
    return {
      version: 1,
      bridgeTargetPath: this.bridgeTargetPath,
      worldSessionId: result.worldSessionId,
      nextSeq: result.nextSeq,
      lastProcessedKey: result.nextSeq > 0 ? sessionSeqKey(this.bridgeTargetPath, result.worldSessionId, result.nextSeq) : null,
      status: "ACTIVE",
      pendingSend: null,
      updatedAt: new Date(this.now()).toISOString(),
    };
  }

  async initialize({ recoverCursor = false, reconcileUnknown = null } = {}) {
    const stored = await readState(this.statePath);
    if (stored && stored.bridgeTargetPath !== this.bridgeTargetPath
      && (stored.status !== "ACTIVE" || stored.pendingSend)) {
      throw new ChatToolError(stored.status === "OUTCOME_UNKNOWN" || stored.pendingSend
        ? "OUTCOME_UNKNOWN_TARGET_SWITCH"
        : "CURSOR_EXPIRED_TARGET_SWITCH");
    }
    if (stored && stored.bridgeTargetPath === this.bridgeTargetPath) {
      this.state = stored;
      if (this.state.status === "OUTCOME_UNKNOWN" || this.state.pendingSend) {
        if (!reconcileUnknown) {
          if (this.state.status !== "OUTCOME_UNKNOWN") {
            this.state.status = "OUTCOME_UNKNOWN";
            await this.persist();
          }
          throw new ChatToolError("OUTCOME_UNKNOWN");
        }
        const pending = this.state.pendingSend;
        if (reconcileUnknown === "sent" || reconcileUnknown === "drop") {
          if (pending && pending.worldSessionId === this.state.worldSessionId && safeCursor(pending.seq)) {
            this.state.nextSeq = Math.max(this.state.nextSeq, pending.seq);
            this.state.lastProcessedKey = sessionSeqKey(this.bridgeTargetPath, this.state.worldSessionId, this.state.nextSeq);
          }
        } else if (reconcileUnknown !== "retry") {
          throw new ChatToolError("RECONCILE_STRATEGY_REQUIRED");
        }
        this.state.pendingSend = null;
        this.state.status = "ACTIVE";
        await this.persist();
        this.logger("unknown-outcome-reconciled", { status: reconcileUnknown });
      }
      if (this.state.status === "CURSOR_EXPIRED") {
        if (!recoverCursor) throw new ChatToolError("CURSOR_EXPIRED_RECOVERY_REQUIRED");
        this.state = await this.historyBaseline();
        await this.persist();
        this.logger("cursor-reanchored", { status: "explicit-recovery" });
        return this.state;
      }
      if (this.state.status !== "ACTIVE") throw new ChatToolError("STATE_NOT_ACTIVE");
      this.logger("cursor-resumed", { seq: this.state.nextSeq });
      return this.state;
    }

    this.state = await this.historyBaseline();
    await this.persist();
    this.logger("cursor-anchored", { seq: this.state.nextSeq });
    return this.state;
  }

  async advance(seq) {
    if (!safeCursor(seq) || seq < this.state.nextSeq) return;
    this.state.nextSeq = seq;
    this.state.lastProcessedKey = sessionSeqKey(this.bridgeTargetPath, this.state.worldSessionId, seq);
    this.state.updatedAt = new Date(this.now()).toISOString();
    await this.persist();
  }

  async handleMessage(message) {
    if (!isPlainObject(message) || !safeCursor(message.seq)) throw new ChatToolError("INVALID_CHAT_MESSAGE");
    const seq = message.seq;
    const key = sessionSeqKey(this.bridgeTargetPath, this.state.worldSessionId, seq);
    if (seq <= this.state.nextSeq || key === this.state.lastProcessedKey) {
      this.logger("message-deduplicated", { seq });
      return;
    }
    const type = typeof message.type === "string" ? message.type : "unknown";
    const body = typeof message.message === "string" ? message.message : "";
    if (!isVerifiedHumanChat(message)) {
      this.logger("message-filtered", { seq, type, length: [...body].length, reason: "identity-or-type" });
      await this.advance(seq);
      return;
    }
    if (!matchesFilter(message, this.config)) {
      this.logger("message-filtered", { seq, type, length: [...body].length, reason: "sender-filter" });
      await this.advance(seq);
      return;
    }
    this.logger("message-accepted", { seq, type, length: [...body].length, accepted: true });
    if (this.runtimeMode === "live-listen-only") {
      await this.advance(seq);
      return;
    }

    const playerKey = identityCooldownKey(message);
    const sentForPlayer = this.playerSentAt.get(playerKey) ?? 0;
    const elapsed = this.now();
    const playerCooling = this.playerSentAt.has(playerKey) && elapsed - sentForPlayer < this.config.cooldownMs;
    const globalCooling = this.lastGlobalSentAt !== null && elapsed - this.lastGlobalSentAt < this.config.globalCooldownMs;
    if (playerCooling || globalCooling) {
      this.logger("reply-suppressed", { seq, reason: "cooldown", cooldownMs: Math.max(this.config.cooldownMs, this.config.globalCooldownMs) });
      await this.advance(seq);
      return;
    }

    let reply;
    if (this.runtimeMode === "dry-run") {
      reply = sanitizeReply(localDryRunReply, this.config.maxReplyChars);
      this.logger("dry-run-reply-preview", { seq, length: [...reply].length });
      await this.advance(seq);
      return;
    }

    if (typeof message.message !== "string" || !message.message.trim()) {
      this.logger("message-rejected", { seq, reason: "empty-body" });
      await this.advance(seq);
      return;
    }
    this.context.push({ role: "user", content: message.message });
    if (this.context.length > this.config.maxContextMessages) this.context.splice(0, this.context.length - this.config.maxContextMessages);
    const apiKey = process.env[this.config.apiKeyEnv];
    const startedAt = this.now();
    try {
      const completion = await requestChatCompletion({
        config: this.config,
        apiKey,
        messages: [{ role: "system", content: this.config.systemPrompt }, ...this.context],
        fetchImpl: this.fetchImpl,
      });
      reply = completion.reply;
      this.logger("llm-reply-ready", { seq, length: [...reply].length, elapsedMs: completion.elapsedMs });
    } catch (error) {
      this.logger("llm-request-failed", { seq, code: safeCode(error?.code), elapsedMs: Math.max(0, this.now() - startedAt) });
      await this.advance(seq);
      return;
    }
    if (!reply) {
      this.logger("llm-reply-empty", { seq });
      await this.advance(seq);
      return;
    }

    this.state.pendingSend = { worldSessionId: this.state.worldSessionId, seq, replyLength: [...reply].length };
    this.state.status = "SENDING";
    this.state.updatedAt = new Date(this.now()).toISOString();
    await this.persist();
    try {
      const sent = await callChatTool(this.client, "send_chat", { message: reply, sender: this.config.senderName });
      if (sent?.sent !== true) throw new ChatToolError("SEND_NOT_CONFIRMED");
    } catch (error) {
      this.state.status = "OUTCOME_UNKNOWN";
      this.state.updatedAt = new Date(this.now()).toISOString();
      await this.persist();
      this.logger("outcome-unknown", { seq, status: "OUTCOME_UNKNOWN", code: safeCode(error?.code) });
      throw new ChatToolError("OUTCOME_UNKNOWN");
    }

    this.state.pendingSend = null;
    this.state.status = "ACTIVE";
    this.state.updatedAt = new Date(this.now()).toISOString();
    await this.advance(seq);
    this.playerSentAt.set(playerKey, this.now());
    this.lastGlobalSentAt = this.now();
    this.context.push({ role: "assistant", content: reply });
    if (this.context.length > this.config.maxContextMessages) this.context.splice(0, this.context.length - this.config.maxContextMessages);
    this.logger("message-sent", { seq, length: [...reply].length });
  }

  async runCycle(signal) {
    if (this.state.status !== "ACTIVE") throw new ChatToolError(this.state.status === "OUTCOME_UNKNOWN" ? "OUTCOME_UNKNOWN" : "STATE_NOT_ACTIVE");
    const startedAt = this.now();
    let result;
    try {
      result = await callChatTool(this.client, "wait_for_chat", {
        afterSeq: this.state.nextSeq,
        worldSessionId: this.state.worldSessionId,
        timeoutMs: 15000,
        excludeSelf: true,
        includeSystem: false,
        limit: 100,
      });
    } catch (error) {
      const code = safeCode(error?.code);
      if (!waitErrorCodes.has(code)) throw error;
      this.backoffAttempt++;
      const base = Math.min(30_000, 500 * (2 ** Math.min(this.backoffAttempt - 1, 6)));
      const jittered = Math.min(30_000, Math.round(base * (0.8 + this.random() * 0.4)));
      this.logger("wait-retry-backoff", { code, attempt: this.backoffAttempt, delayMs: jittered });
      await this.sleep(jittered, signal);
      return { retrying: true, code, delayMs: jittered };
    }

    this.backoffAttempt = 0;
    if (result.cursorExpired === true) {
      this.state.status = "CURSOR_EXPIRED";
      this.state.updatedAt = new Date(this.now()).toISOString();
      await this.persist();
      this.logger("cursor-expired-paused", { seq: this.state.nextSeq, status: "CURSOR_EXPIRED" });
      return { paused: true, reason: "CURSOR_EXPIRED" };
    }
    if (result.sessionChanged === true || (typeof result.worldSessionId === "string" && result.worldSessionId !== this.state.worldSessionId)) {
      if (typeof result.worldSessionId !== "string" || !safeCursor(result.nextSeq)) throw new ChatToolError("INVALID_SESSION_CHANGE");
      this.state.worldSessionId = result.worldSessionId;
      this.state.nextSeq = result.nextSeq;
      this.state.lastProcessedKey = result.nextSeq > 0
        ? sessionSeqKey(this.bridgeTargetPath, result.worldSessionId, result.nextSeq)
        : null;
      this.state.pendingSend = null;
      this.state.status = "ACTIVE";
      this.state.updatedAt = new Date(this.now()).toISOString();
      this.context = [];
      this.playerSentAt.clear();
      this.lastGlobalSentAt = null;
      await this.persist();
      this.logger("world-session-reanchored", { seq: result.nextSeq, status: "sessionChanged" });
      return { sessionChanged: true };
    }

    if (typeof result.worldSessionId !== "string" || !safeCursor(result.nextSeq)) throw new ChatToolError("INVALID_CHAT_HISTORY");
    if (!Array.isArray(result.messages)) throw new ChatToolError("INVALID_CHAT_HISTORY");
    const messages = result.messages;
    for (const message of messages) await this.handleMessage(message);
    if (result.timedOut === true) {
      if (safeCursor(result.nextSeq) && result.nextSeq >= this.state.nextSeq) await this.advance(result.nextSeq);
      this.logger("wait-cycle-timeout", { timedOut: true, nextSeq: this.state.nextSeq, elapsedMs: Math.max(0, this.now() - startedAt) });
      return { timedOut: true, nextSeq: this.state.nextSeq };
    }
    if (safeCursor(result.nextSeq) && result.nextSeq >= this.state.nextSeq) await this.advance(result.nextSeq);
    this.logger("wait-cycle-complete", { count: messages.length, nextSeq: this.state.nextSeq, elapsedMs: Math.max(0, this.now() - startedAt) });
    return { count: messages.length, nextSeq: this.state.nextSeq };
  }

  async run(signal) {
    while (!signal?.aborted && this.state.status === "ACTIVE") {
      try {
        await this.runCycle(signal);
      } catch (error) {
        if (error?.code === "OUTCOME_UNKNOWN") return { stopped: true, reason: "OUTCOME_UNKNOWN" };
        if (signal?.aborted) break;
        this.logger("daemon-stopped", { code: safeCode(error?.code) });
        throw error;
      }
      if (this.state.status !== "ACTIVE") break;
    }
    return { stopped: true, reason: signal?.aborted ? "signal" : this.state.status };
  }
}

export async function createStdioMcpClient(bridgePath, apiKeyEnv = null) {
  const mcpEntry = path.join(REPO_ROOT, "mcp-server", "dist", "index.js");
  await fs.access(mcpEntry).catch(() => { throw new Error("MCP_SERVER_BUILD_MISSING"); });
  const childEnv = { ...process.env, MINDUSTRY_MCP_BRIDGE_FILE: bridgePath };
  if (apiKeyEnv) delete childEnv[apiKeyEnv];
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpEntry],
    cwd: REPO_ROOT,
    env: childEnv,
    stderr: "pipe",
  });
  transport.stderr?.on("data", () => {});
  const client = new Client({ name: "mindustry-chat-companion", version: "1.0.0" });
  try {
    await client.connect(transport);
  } catch (error) {
    await transport.close().catch(() => {});
    throw new Error("MCP_CONNECT_FAILED", { cause: error });
  }
  return { client, transport };
}

export async function runDaemon({ argv = process.argv.slice(2), env = process.env, logger = createSafeLogger() } = {}) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log(helpText());
    return { status: "help" };
  }
  const config = await loadConfig(options.configPath);
  logger("daemon-start", { mode: options.runtimeMode });
  logger("t3-wakeup-status", { status: "BLOCKED_EXTERNAL_API" });
  logger("identity-policy", { reason: "verified-human-chat-only" });
  logger("identity-note", { reason: "senderUuid-may-be-LOCAL-headless-unverified-is-rejected" });

  const explicitValue = env.MINDUSTRY_MCP_BRIDGE_FILE?.trim();
  if (options.runtimeMode === "dry-run" && !explicitValue) {
    logger("dry-run-offline-ready", { mode: "dry-run" });
    return { status: "dry-run-offline" };
  }
  if (options.runtimeMode !== "dry-run" && !explicitValue) throw new Error("BRIDGE_TARGET_REQUIRED");
  const bridgeTargetPath = await validateExplicitBridgeFile(explicitValue);
  const statePath = assertStatePathSafe(options.statePath);
  if (options.runtimeMode === "live" && (!config.baseUrl || !config.model || !env[config.apiKeyEnv])) {
    throw new Error("LIVE_LLM_CONFIG_REQUIRED");
  }

  const { client, transport } = await createStdioMcpClient(bridgeTargetPath, config.apiKeyEnv);
  const abortController = new AbortController();
  let shuttingDown = false;
  let closePromise;
  const closeResources = () => {
    if (!closePromise) {
      closePromise = (async () => {
        await client.close().catch(() => {});
        await transport.close().catch(() => {});
      })();
    }
    return closePromise;
  };
  const stop = (signalName) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger("shutdown-requested", { reason: signalName });
    abortController.abort();
    void closeResources();
  };
  const handlers = new Map();
  for (const signalName of ["SIGINT", "SIGTERM"]) {
    const handler = () => stop(signalName);
    handlers.set(signalName, handler);
    process.once(signalName, handler);
  }
  try {
    const loop = new CompanionLoop({
      client,
      config,
      runtimeMode: options.runtimeMode,
      bridgeTargetPath,
      statePath,
      logger,
    });
    await loop.initialize({ recoverCursor: options.recoverCursor, reconcileUnknown: options.reconcileUnknown });
    if (options.runtimeMode === "live-listen-only") logger("live-listen-only-active", { mode: options.runtimeMode });
    if (options.runtimeMode === "live") logger("live-chat-active", { mode: options.runtimeMode });
    const result = await runWithCleanup(loop, { close: closeResources }, { close: closeResources }, abortController.signal);
    return { status: "stopped", reason: result.reason };
  } finally {
    for (const [signalName, handler] of handlers) process.removeListener(signalName, handler);
    await closeResources();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runDaemon().catch((error) => {
    const code = safeCode(error?.code ?? error?.message);
    console.error(JSON.stringify({ event: "daemon-failed", code }));
    process.exitCode = 1;
  });
}

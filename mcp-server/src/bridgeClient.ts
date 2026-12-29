import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";

/** bridge-info.json 元信息结构。 */
export interface BridgeInfo {
  host: string;
  port: number;
  token: string;
  pid: number;
  headless: boolean;
  godMode: boolean;
  version: string;
  number: number;
  build: number;
  dataDir: string;
  startedAt: string;
}

/** Bridge 响应携带的世界会话快照。 */
export interface BridgeSessionEnvelope {
  worldSessionId: string;
  tick: number | null;
  sectorId: number | null;
  timestamp: string;
}

/** 保留业务结果并附带 Bridge 会话快照。 */
export interface BridgeRpcReply<T> {
  result: T;
  session: BridgeSessionEnvelope | null;
}

/** Bridge 错误来源，区分远端业务错误和本地传输错误。 */
export type BridgeRpcErrorSource = "bridge" | "client";

/** Bridge 或本地传输错误，保留机器可读的调用上下文。 */
export class BridgeRpcError extends Error {
  public readonly detailMessage: string;

  constructor(
    public readonly code: string,
    message: string,
    public readonly source: BridgeRpcErrorSource = "client",
    public readonly method?: string,
    public readonly timeoutMs?: number,
    public readonly session: BridgeSessionEnvelope | null = null,
  ) {
    super(`[${code}] ${message}`);
    this.name = "BridgeRpcError";
    this.detailMessage = message;
  }
}

interface PendingRequest {
  resolve: (value: BridgeRpcReply<unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  method: string;
  timeoutMs: number;
}

interface WireReply {
  id?: number;
  ok?: boolean;
  result?: unknown;
  session?: unknown;
  error?: { code?: string; message?: string };
}

/**
 * 与 Mindustry Java Bridge 插件通信的本地 TCP JSON-RPC 客户端。
 * 显式目标优先；默认发现只在目标失效后重新选择，支持自动重连与超时保护。
 */
export class BridgeClient {
  private socket: net.Socket | null = null;
  private buffer = "";
  private nextId = 1;
  private activeInfo: BridgeInfo | null = null;
  private activePath: string | null = null;
  private pending = new Map<number, PendingRequest>();
  private connecting: { promise: Promise<BridgeInfo>; controller: AbortController; users: number } | null = null;

  constructor(private readonly defaultBridgeFiles: string[]) {}

  /** 解析当前可用的 bridge-info.json 路径。 */
  async discoverBridgeInfo(): Promise<{ path: string; info: BridgeInfo }> {
    const explicitPath = process.env.MINDUSTRY_MCP_BRIDGE_FILE?.trim();
    if (explicitPath) {
      const candidate = await readBridgeCandidate(explicitPath);
      if (candidate.reason) {
        throw new BridgeRpcError(
          "BRIDGE_NOT_FOUND",
          `显式 Bridge 目标无效: ${candidate.reason}`,
        );
      }
      return { path: candidate.path, info: candidate.info! };
    }

    // 活跃目标仍与发现文件一致时直接保留它，即使它不是默认列表成员。
    if (this.socket && !this.socket.destroyed && this.activePath && this.activeInfo) {
      const activeCandidate = await readBridgeCandidate(this.activePath);
      if (activeCandidate.info && sameConnectionIdentity(this.activeInfo, activeCandidate.info)) {
        return { path: activeCandidate.path, info: activeCandidate.info };
      }
    }

    const candidates = [...new Set(
      this.defaultBridgeFiles
        .filter((filePath) => Boolean(filePath?.trim()))
        .map((filePath) => path.resolve(filePath)),
    )];
    const inspected = await Promise.all(candidates.map((filePath) => readBridgeCandidate(filePath)));
    const live = inspected.filter((candidate) => !candidate.reason);

    if (live.length === 1) {
      return { path: live[0].path, info: live[0].info! };
    }
    if (live.length > 1) {
      const summary = live.map(({ path: candidatePath, info }) => {
        const pid = Number.isInteger(info?.pid) && info!.pid > 0 ? info!.pid : "unknown";
        const headless = typeof info?.headless === "boolean" ? info.headless : "unknown";
        return `(pid=${pid}, headless=${headless}, port=${info?.port ?? "unknown"})`;
      }).join(" | ");
      throw new BridgeRpcError(
        "AMBIGUOUS_BRIDGE_TARGET",
        `发现多个存活的 Bridge 目标，无法安全选择: ${summary}。请通过 MINDUSTRY_MCP_BRIDGE_FILE 明确指定目标。`,
      );
    }

    const details = inspected.length > 0
      ? inspected.map(({ reason }) => reason ?? "不可用").join(" | ")
      : "未配置默认候选路径";
    throw new BridgeRpcError(
      "BRIDGE_NOT_FOUND",
      `未找到可用的 bridge-info.json。请先启动隔离服务端(launch_server)或客户端(launch_client)。候选状态: ${details}`,
    );
  }

  /** 兼容旧调用方，只返回原有业务结果。 */
  async call<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 15_000, options?: { signal?: AbortSignal }): Promise<T> {
    return (await this.callWithEnvelope<T>(method, params, timeoutMs, options)).result;
  }

  /** 建连和响应共用一个超时预算。 */
  async callWithEnvelope<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 15_000, options?: { signal?: AbortSignal }): Promise<BridgeRpcReply<T>> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const abort = () => controller.abort();
    options?.signal?.addEventListener("abort", abort, { once: true });
    if (options?.signal?.aborted) abort();
    const cancelled = () => new BridgeRpcError(timedOut ? "TIMEOUT" : "ABORTED", timedOut ? `调用 '${method}' 超时 (${timeoutMs}ms)` : "调用已取消", "client", method, timeoutMs);
    try {
      if (controller.signal.aborted) throw cancelled();
      const info = await this.acquireConnection(controller.signal);
      if (controller.signal.aborted) throw cancelled();
      const id = this.nextId++;
      const payload = JSON.stringify({ id, token: info.token, method, params });
      return await new Promise<BridgeRpcReply<T>>((resolve, reject) => {
        const onAbort = () => { this.pending.delete(id); reject(cancelled()); };
        const finish = () => controller.signal.removeEventListener("abort", onAbort);
        controller.signal.addEventListener("abort", onAbort, { once: true });
        this.pending.set(id, {
          resolve: reply => { finish(); resolve(reply as BridgeRpcReply<T>); },
          reject: err => { finish(); reject(err); },
          timer, method, timeoutMs,
        });
        if (controller.signal.aborted) { onAbort(); return; }
        if (!this.socket || this.socket.destroyed) {
          this.pending.delete(id); finish();
          reject(new BridgeRpcError("CONNECTION_LOST", "Bridge 连接已断开", "client", method, timeoutMs));
          return;
        }
        this.socket.write(`${payload}\n`, "utf8", err => {
          if (err && this.pending.has(id)) {
            this.pending.delete(id); finish();
            reject(new BridgeRpcError("WRITE_FAILED", "Bridge 写入失败", "client", method, timeoutMs));
            this.disconnect();
          }
        });
      });
    } catch (err) {
      if (controller.signal.aborted) throw cancelled();
      throw this.withCallContext(err, method, timeoutMs);
    } finally {
      clearTimeout(timer);
      options?.signal?.removeEventListener("abort", abort);
    }
  }

  private async acquireConnection(signal: AbortSignal): Promise<BridgeInfo> {
    if (!this.connecting) {
      const controller = new AbortController();
      const entry = { controller, users: 0, promise: this.ensureConnected(controller.signal) };
      this.connecting = entry;
      void entry.promise.finally(() => { if (this.connecting === entry) this.connecting = null; }).catch(() => {});
    }
    const entry = this.connecting;
    entry.users++;
    let onAbort: () => void = () => {};
    try {
      return await Promise.race([
        entry.promise,
        new Promise<never>((_, reject) => {
          onAbort = () => reject(new BridgeRpcError("ABORTED", "调用已取消"));
          signal.addEventListener("abort", onAbort, { once: true });
          if (signal.aborted) onAbort();
        }),
      ]);
    } finally {
      signal.removeEventListener("abort", onAbort);
      entry.users--;
      if (entry.users === 0 && this.connecting === entry) {
        this.connecting = null;
        entry.controller.abort();
      }
    }
  }

  /** 断开当前 TCP 连接。 */
  disconnect(): void {
    const sock = this.socket;
    this.socket = null;
    this.activeInfo = null;
    this.activePath = null;
    this.buffer = "";
    if (sock && !sock.destroyed) {
      sock.destroy();
    }
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      req.reject(new BridgeRpcError("CONNECTION_CLOSED", "Bridge 连接已关闭", "client", req.method, req.timeoutMs));
      this.pending.delete(id);
    }
  }

  private withCallContext(err: unknown, method: string, timeoutMs: number): Error {
    if (!(err instanceof BridgeRpcError) || err.method) return err instanceof Error ? err : new Error(String(err));
    return new BridgeRpcError(err.code, err.detailMessage, err.source, method, timeoutMs, err.session);
  }

  private async ensureConnected(signal: AbortSignal): Promise<BridgeInfo> {
    const { path: infoPath, info } = await this.discoverBridgeInfo();
    if (signal.aborted) throw new BridgeRpcError("ABORTED", "调用已取消");

    // 若实例信息变化（例如重启服务端后端口/Token 变更），自动重建连接
    if (
      this.socket &&
      !this.socket.destroyed &&
      this.activeInfo &&
      this.activePath === infoPath &&
      sameConnectionIdentity(this.activeInfo, info)
    ) {
      return this.activeInfo;
    }

    this.disconnect();
    await this.connect(info, signal);
    this.activePath = infoPath;
    return info;
  }

  private connect(info: BridgeInfo, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({
        host: info.host,
        port: info.port,
      });

      const onError = (err: Error) => {
        cleanup();
        socket.destroy();
        reject(
          new BridgeRpcError(
            "CONNECT_FAILED",
            "无法连接 Bridge 目标",
            "client",
          ),
        );
      };

      const onConnect = () => {
        cleanup();
        socket.setNoDelay(true);
        this.socket = socket;
        this.activeInfo = info;
        this.attachListeners(socket);
        resolve();
      };

      const onAbort = () => { cleanup(); socket.destroy(); reject(new BridgeRpcError("ABORTED", "调用已取消")); };
      const cleanup = () => {
        signal.removeEventListener("abort", onAbort);
        socket.removeListener("error", onError);
        socket.removeListener("connect", onConnect);
      };

      socket.once("error", onError);
      socket.once("connect", onConnect);
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
  }

  private attachListeners(socket: net.Socket): void {
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      let idx = this.buffer.indexOf("\n");
      while (idx !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (line.length > 0) {
          this.handleLine(line);
        }
        idx = this.buffer.indexOf("\n");
      }
    });

    socket.on("close", () => {
      if (this.socket === socket) {
        this.disconnect();
      }
    });

    socket.on("error", () => {
      if (this.socket === socket) {
        this.disconnect();
      }
    });
  }

  private handleLine(line: string): void {
    let msg: WireReply;

    try {
      msg = JSON.parse(line) as WireReply;
    } catch {
      return;
    }

    if (typeof msg.id !== "number") return;
    const req = this.pending.get(msg.id);
    if (!req) return;

    this.pending.delete(msg.id);
    clearTimeout(req.timer);

    if (msg.ok) {
      req.resolve({ result: msg.result, session: parseSessionEnvelope(msg.session) });
    } else {
      req.reject(
        new BridgeRpcError(
          msg.error?.code ?? "RPC_ERROR",
          msg.error?.message ?? "未知 Bridge 错误",
          "bridge",
          req.method,
          req.timeoutMs,
          parseSessionEnvelope(msg.session),
        ),
      );
    }
  }
}

interface BridgeCandidate {
  path: string;
  info?: BridgeInfo;
  reason?: string;
}

/** 读取单个发现文件，并只将明确已退出的本机 PID 判为失效。 */
async function readBridgeCandidate(filePath: string): Promise<BridgeCandidate> {
  const resolvedPath = path.resolve(filePath);
  let raw: string;
  try {
    raw = await fs.readFile(resolvedPath, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    const reason = code === "ENOENT"
      ? "文件不存在"
      : code === "EACCES" || code === "EPERM"
        ? "文件不可读"
        : `读取失败 (${code ?? "未知错误"})`;
    return { path: resolvedPath, reason };
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { path: resolvedPath, reason: "JSON 格式无效" };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { path: resolvedPath, reason: "JSON 内容不是对象" };
  }

  const parsed = value as Partial<BridgeInfo>;
  if (
    typeof parsed.host !== "string" ||
    !parsed.host.trim() ||
    typeof parsed.port !== "number" ||
    !Number.isInteger(parsed.port) ||
    parsed.port < 1 ||
    parsed.port > 65535 ||
    typeof parsed.token !== "string" ||
    !parsed.token
  ) {
    return { path: resolvedPath, reason: "必需连接字段不完整或无效" };
  }

  if (parsed.pid !== undefined && (!Number.isInteger(parsed.pid) || parsed.pid <= 0)) {
    return { path: resolvedPath, reason: "PID 字段无效" };
  }
  if (Number.isInteger(parsed.pid) && parsed.pid! > 0 && !isProcessAlive(parsed.pid!)) {
    return { path: resolvedPath, reason: `对应 PID ${parsed.pid} 已退出` };
  }

  return { path: resolvedPath, info: parsed as BridgeInfo };
}

/** EPERM 表示进程存在但当前用户无权探测；仅 ESRCH 表示 PID 已退出。 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ESRCH") return false;
    if (code === "EPERM") return true;
    // 对无法明确判定的系统错误保守视为存活，交由 TCP 连接继续验证。
    return true;
  }
}

/** 连接身份字段变化时必须重连，发现路径变化时也不得沿用旧 socket。 */
function sameConnectionIdentity(left: BridgeInfo, right: BridgeInfo): boolean {
  return left.host === right.host &&
    left.port === right.port &&
    left.token === right.token &&
    left.pid === right.pid;
}

/** 只接受字段完整的会话快照，兼容尚未升级的旧 Bridge。 */
function parseSessionEnvelope(value: unknown): BridgeSessionEnvelope | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const session = value as Partial<BridgeSessionEnvelope>;
  if (
    typeof session.worldSessionId !== "string" ||
    !(session.tick === null || typeof session.tick === "number") ||
    !(session.sectorId === null || typeof session.sectorId === "number") ||
    typeof session.timestamp !== "string"
  ) {
    return null;
  }
  return {
    worldSessionId: session.worldSessionId,
    tick: session.tick,
    sectorId: session.sectorId,
    timestamp: session.timestamp,
  };
}

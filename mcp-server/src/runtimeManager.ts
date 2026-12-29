import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

/** 运行时实例类型：无头官方服务端或纯净隔离桌面客户端。 */
export type RuntimeKind = "server" | "client";

export interface RuntimePaths {
  repoRoot: string;
  runtimeRoot: string;
  jarsDir: string;
  serverJar: string;
  clientJar: string;
  serverWorkDir: string;
  serverModsDir: string;
  serverBridgeFile: string;
  clientAppDataDir: string;
  clientModsDir: string;
  clientBridgeFile: string;
  builtModJar: string;
}

/** 运行时启动回执中允许公开的 Bridge 信息，不包含鉴权材料。 */
interface RuntimeBridgeInfoSummary {
  host?: string;
  port?: number;
  pid?: number;
  headless?: boolean;
  godMode?: boolean;
  version?: string;
  number?: number;
  build?: number;
  dataDir?: string;
  startedAt?: string;
}

/** 计算默认的隔离运行时目录布局（不污染用户 Steam 存档和已有 Mod）。 */
export function resolveRuntimePaths(repoRoot: string): RuntimePaths {
  const runtimeRoot = path.join(repoRoot, "runtime");
  const jarsDir = path.join(runtimeRoot, "jars");
  const serverWorkDir = path.join(runtimeRoot, "server");
  const clientAppDataDir = path.join(runtimeRoot, "client-data");

  return {
    repoRoot,
    runtimeRoot,
    jarsDir,
    serverJar: process.env.MINDUSTRY_SERVER_JAR ?? path.join(jarsDir, "server-release.jar"),
    clientJar: process.env.MINDUSTRY_CLIENT_JAR ?? path.join(jarsDir, "Mindustry.jar"),
    serverWorkDir,
    serverModsDir: path.join(serverWorkDir, "config", "mods"),
    serverBridgeFile: path.join(serverWorkDir, "config", "mindustry-mcp", "bridge-info.json"),
    clientAppDataDir,
    clientModsDir: path.join(clientAppDataDir, "Mindustry", "mods"),
    clientBridgeFile: path.join(clientAppDataDir, "Mindustry", "mindustry-mcp", "bridge-info.json"),
    builtModJar: path.join(repoRoot, "bridge-mod", "build", "libs", "mindustry-mcp-bridge.jar"),
  };
}

/** 管理受控的隔离 Mindustry 服务端/客户端进程生命周期。 */
export class RuntimeManager {
  private serverProc: ChildProcess | null = null;
  private clientProc: ChildProcess | null = null;
  private logTail: Record<RuntimeKind, string[]> = { server: [], client: [] };
  private overriddenGamePort = false;

  constructor(public readonly paths: RuntimePaths) {}

  /** 确保隔离目录存在并同步最新构建的 Bridge Mod Jar。 */
  async ensureModDeployed(kind: RuntimeKind): Promise<string> {
    const targetDir = kind === "server" ? this.paths.serverModsDir : this.paths.clientModsDir;
    await fs.mkdir(targetDir, { recursive: true });
    const dst = path.join(targetDir, "mindustry-mcp-bridge.jar");

    await fs.access(this.paths.builtModJar);
    await fs.copyFile(this.paths.builtModJar, dst);
    return dst;
  }

  /** 启动纯净隔离的官方 server-release.jar（无头模式）。 */
  async launchServer(options: { godMode?: boolean; timeoutMs?: number } = {}) {
    if (this.serverProc && this.serverProc.exitCode === null) {
      return {
        alreadyRunning: true,
        pid: this.serverProc.pid,
        bridgeFile: this.paths.serverBridgeFile,
      };
    }

    await fs.access(this.paths.serverJar);
    await fs.mkdir(this.paths.serverWorkDir, { recursive: true });
    await this.prepareBridgeInfoFile(this.paths.serverBridgeFile);
    const modPath = await this.ensureModDeployed("server");
    this.logTail.server = [];

    const javaBin = this.resolveJavaExecutable();
    const child = spawn(javaBin, ["-jar", this.paths.serverJar], {
      cwd: this.paths.serverWorkDir,
      env: {
        ...process.env,
        MINDUSTRY_MCP_BRIDGE_FILE: this.paths.serverBridgeFile,
        MINDUSTRY_MCP_GOD_MODE: options.godMode ? "true" : "false",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.serverProc = child;
    this.attachLogCapture("server", child);
    child.on("exit", () => {
      if (this.serverProc === child) {
        this.serverProc = null;
      }
    });

    const ready = await this.waitForBridgeFile(
      "server",
      this.paths.serverBridgeFile,
      child,
      options.timeoutMs ?? 25_000,
    );

    // 若指定了 MINDUSTRY_GAME_PORT，则切换服务端托管端口以避免与本机 6567（如 Steam 客户端）冲突。
    const customPortRaw = process.env.MINDUSTRY_GAME_PORT?.trim();
    if (customPortRaw) {
      const customPort = Number.parseInt(customPortRaw, 10);
      if (Number.isInteger(customPort) && customPort >= 1 && customPort <= 65535 && child.stdin && !child.stdin.destroyed) {
        child.stdin.write(`config port ${customPort}\n`);
        this.overriddenGamePort = customPort !== 6567;
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    return {
      alreadyRunning: false,
      pid: child.pid,
      modPath,
      bridgeFile: this.paths.serverBridgeFile,
      bridgeInfo: ready,
    };
  }

  /** 启动纯净隔离的官方桌面客户端 Mindustry.jar（通过独立 APPDATA 隔离 Steam 数据）。 */
  async launchClient(options: { godMode?: boolean; timeoutMs?: number } = {}) {
    if (this.clientProc && this.clientProc.exitCode === null) {
      return {
        alreadyRunning: true,
        pid: this.clientProc.pid,
        bridgeFile: this.paths.clientBridgeFile,
      };
    }

    await fs.access(this.paths.clientJar);
    await fs.mkdir(this.paths.clientAppDataDir, { recursive: true });
    await this.prepareBridgeInfoFile(this.paths.clientBridgeFile);
    const modPath = await this.ensureModDeployed("client");
    this.logTail.client = [];

    const javaBin = this.resolveJavaExecutable();
    const child = spawn(javaBin, ["-jar", this.paths.clientJar], {
      cwd: this.paths.runtimeRoot,
      env: {
        ...process.env,
        APPDATA: this.paths.clientAppDataDir,
        MINDUSTRY_MCP_BRIDGE_FILE: this.paths.clientBridgeFile,
        MINDUSTRY_MCP_GOD_MODE: options.godMode ? "true" : "false",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.clientProc = child;
    this.attachLogCapture("client", child);
    child.on("exit", () => {
      if (this.clientProc === child) {
        this.clientProc = null;
      }
    });

    const ready = await this.waitForBridgeFile(
      "client",
      this.paths.clientBridgeFile,
      child,
      options.timeoutMs ?? 45_000,
    );

    return {
      alreadyRunning: false,
      pid: child.pid,
      modPath,
      bridgeFile: this.paths.clientBridgeFile,
      bridgeInfo: ready,
    };
  }

  /** 停止指定受控进程。 */
  async stop(kind: RuntimeKind | "all" = "all") {
    const stopped: string[] = [];
    if ((kind === "server" || kind === "all") && this.serverProc) {
      if (this.overriddenGamePort && this.serverProc.stdin && !this.serverProc.stdin.destroyed) {
        try {
          this.serverProc.stdin.write("config port 6567\n");
        } catch {
          // 忽略写入失败
        }
        this.overriddenGamePort = false;
      }
      await this.terminateProcess(this.serverProc, "server");
      this.serverProc = null;
      stopped.push("server");
    }
    if ((kind === "client" || kind === "all") && this.clientProc) {
      await this.terminateProcess(this.clientProc, "client");
      this.clientProc = null;
      stopped.push("client");
    }
    return { stopped };
  }

  /** 获取最近的日志尾行，便于排障。 */
  getRecentLogs(kind: RuntimeKind): string[] {
    return [...this.logTail[kind]];
  }

  private resolveJavaExecutable(): string {
    if (process.env.JAVA_HOME) {
      return path.join(
        process.env.JAVA_HOME,
        "bin",
        process.platform === "win32" ? "java.exe" : "java",
      );
    }
    return "java";
  }

  private attachLogCapture(kind: RuntimeKind, proc: ChildProcess): void {
    const pushLines = (chunk: Buffer) => {
      const lines = chunk
        .toString("utf8")
        .split(/\r?\n/)
        .filter((l) => l.length > 0);
      const buf = this.logTail[kind];
      buf.push(...lines);
      if (buf.length > 120) {
        buf.splice(0, buf.length - 120);
      }
    };
    proc.stdout?.on("data", pushLines);
    proc.stderr?.on("data", pushLines);
  }

  private async waitForBridgeFile(
    kind: RuntimeKind,
    filePath: string,
    proc: ChildProcess,
    timeoutMs: number,
  ): Promise<unknown> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (proc.exitCode !== null) {
        throw new Error(
          `Mindustry ${kind} 进程已提前退出 (exitCode=${proc.exitCode})。最近日志:\n${this.logTail[kind].slice(-20).join("\n")}`,
        );
      }
      try {
        const raw = await fs.readFile(filePath, "utf8");
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed.port === "number" && typeof parsed.token === "string" && parsed.token) {
          return summarizeBridgeInfo(parsed);
        }
      } catch {
        // 文件尚未就绪，短暂等待
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(`等待 bridge-info.json 超时 (${timeoutMs}ms): ${filePath}`);
  }

  /** 只清理不存在、损坏或 PID 已退出的发现文件，拒绝覆盖仍存活实例。 */
  private async prepareBridgeInfoFile(filePath: string): Promise<void> {
    let raw: string;
    try {
      raw = await fs.readFile(filePath, "utf8");
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") return;
      throw new Error(`无法读取 Bridge 发现文件 (${filePath})，为避免覆盖未知实例已拒绝启动。`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      await fs.rm(filePath, { force: true });
      return;
    }

    const pid = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>).pid
      : undefined;
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) {
      throw new Error(
        `Bridge 发现文件的 PID 无法校验 (${filePath})，为避免覆盖未知实例已拒绝启动；请先检查文件或为新实例配置独立 MINDUSTRY_MCP_BRIDGE_FILE。`,
      );
    }
    if (isProcessAlive(pid)) {
      throw new Error(
        `Bridge 发现文件仍属于存活进程 PID ${pid} (${filePath})，拒绝覆盖；请先停止旧进程或为新实例配置独立 MINDUSTRY_MCP_BRIDGE_FILE。`,
      );
    }
    await fs.rm(filePath, { force: true });
  }

  private async terminateProcess(proc: ChildProcess, kind: RuntimeKind): Promise<void> {
    if (proc.exitCode !== null) return;
    if (kind === "server" && proc.stdin && !proc.stdin.destroyed) {
      try {
        proc.stdin.write("exit\n");
      } catch {
        // 忽略写入失败
      }
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        proc.kill("SIGTERM");
        setTimeout(() => {
          if (proc.exitCode === null) proc.kill("SIGKILL");
          resolve();
        }, 1500);
      }, 3000);
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

/** 从内部发现记录中挑选可回传字段，永不返回鉴权材料。 */
function summarizeBridgeInfo(value: Record<string, unknown>): RuntimeBridgeInfoSummary {
  const summary: RuntimeBridgeInfoSummary = {};
  if (typeof value.host === "string") summary.host = value.host;
  if (typeof value.port === "number") summary.port = value.port;
  if (typeof value.pid === "number") summary.pid = value.pid;
  if (typeof value.headless === "boolean") summary.headless = value.headless;
  if (typeof value.godMode === "boolean") summary.godMode = value.godMode;
  if (typeof value.version === "string") summary.version = value.version;
  if (typeof value.number === "number") summary.number = value.number;
  if (typeof value.build === "number") summary.build = value.build;
  if (typeof value.dataDir === "string") summary.dataDir = value.dataDir;
  if (typeof value.startedAt === "string") summary.startedAt = value.startedAt;
  return summary;
}

/** ESRCH 表示目标进程不存在；EPERM 仍代表 PID 存活。 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ESRCH") return false;
    if (code === "EPERM") return true;
    return true;
  }
}

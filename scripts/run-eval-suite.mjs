#!/usr/bin/env node
/**
 * 隔离评测任务集校验、干跑计划生成与只读基线存档准备脚本。
 *
 * 设计约束：
 * - 零外部 npm 依赖，仅使用 Node.js 内置模块；
 * - 零入口副作用：仅在直接作为 CLI 脚本执行时解析参数并运行；
 * - 严格拒绝 requiresGodMode=true 或任何嵌套 godMode=true 的任务定义；
 * - 严禁混轨运行不同 toolProfile，默认锁定单一轨道并与 schemas/tool-profiles.json 对齐；
 * - 基线存档准备固定隔离端口 16568（godMode=false），严禁触碰 Steam 或玩家真实存档目录；
 * - 缺少隔离运行时依赖时显式非零退出，绝不伪造 .msav 基线或假评测结果。
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** 评测任务集 Schema 版本号。 */
export const SUITE_SCHEMA_VERSION = 1;

/** 隔离基线准备专用游戏端口（避免与默认烟雾测试端口 16567 冲突）。 */
export const ISOLATION_GAME_PORT = 16568;

/** 合法的累加式工具轨道枚举（严格对齐 schemas/tool-profiles.json）。 */
export const TOOL_PROFILES = Object.freeze(["atomic", "computed", "macro"]);

/** 合法的记忆模式枚举（严格对齐 agent-runner/src/metricsLogger.ts）。 */
export const MEMORY_MODES = Object.freeze(["none", "readonly", "learning"]);

/** 支持的运行模式。 */
export const ALLOWED_MODES = Object.freeze(["dry-run", "prepare-baselines"]);

/** objectiveChecks 支持的比较运算符。 */
export const CHECK_OPERATORS = Object.freeze(["==", "!=", ">", ">=", "<", "<="]);

const PROFILE_RANK = Object.freeze({ atomic: 1, computed: 2, macro: 3 });
const VALID_TOOL_PROFILES = new Set(TOOL_PROFILES);
const VALID_MEMORY_MODES = new Set(MEMORY_MODES);
const VALID_MODES = new Set(ALLOWED_MODES);
const VALID_OPERATORS = new Set(CHECK_OPERATORS);

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_TOOL_PROFILES_PATH = path.join(REPO_ROOT, "schemas", "tool-profiles.json");

/** 禁止触碰的 Steam 与玩家真实存档路径特征（大小写不敏感）。 */
const FORBIDDEN_SAVE_PATH_PATTERNS = Object.freeze([
  /steam[/\\]steamapps/i,
  /steamapps[/\\]common[/\\]mindustry/i,
  /steam[/\\]userdata/i,
  /appdata[/\\]roaming[/\\]mindustry/i,
  /\.local[/\\]share[/\\]mindustry/i,
  /library[/\\]application support[/\\]mindustry/i,
]);

/** 评测任务集校验与运行专用异常。 */
export class EvalSuiteError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(`[${code}] ${message}`);
    this.name = "EvalSuiteError";
    this.code = code;
  }
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(code, message) {
  throw new EvalSuiteError(code, message);
}

function assertNonEmptyString(obj, field, label) {
  const value = obj[field];
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    fail("INVALID_SUITE_SCHEMA", `${label}.${field} 必须是非空且无首尾空白的字符串。`);
  }
  if (/[\r\n]/.test(value)) {
    fail("INVALID_SUITE_SCHEMA", `${label}.${field} 不得包含换行符。`);
  }
  return value;
}

function assertOptionalNullableString(obj, field, label) {
  if (!(field in obj) || obj[field] === null || obj[field] === undefined) {
    return null;
  }
  return assertNonEmptyString(obj, field, label);
}

function assertStringArrayNonEmpty(obj, field, label) {
  const value = obj[field];
  if (!Array.isArray(value) || value.length === 0) {
    fail("INVALID_SUITE_SCHEMA", `${label}.${field} 必须是非空字符串数组。`);
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (typeof item !== "string" || item.trim() === "" || item !== item.trim()) {
      fail("INVALID_SUITE_SCHEMA", `${label}.${field}[${i}] 必须是非空且无首尾空白的字符串。`);
    }
    if (/[\r\n]/.test(item)) {
      fail("INVALID_SUITE_SCHEMA", `${label}.${field}[${i}] 不得包含换行符。`);
    }
    if (seen.has(item)) {
      fail("INVALID_SUITE_SCHEMA", `${label}.${field} 存在重复项：${item}`);
    }
    seen.add(item);
    out.push(item);
  }
  return Object.freeze(out);
}

/** 递归检测任务载荷内是否存在任何 godMode === true 或 requiresGodMode === true。 */
export function assertNoCheatFlags(payload, sourceLabel = "suite") {
  const visited = new WeakSet();
  const maxDepth = 12;

  const inspect = (node, currentPath, depth) => {
    if (node === null || typeof node !== "object" || depth > maxDepth) {
      return;
    }
    if (visited.has(node)) {
      return;
    }
    visited.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        inspect(node[i], `${currentPath}[${i}]`, depth + 1);
      }
      return;
    }

    if (node.requiresGodMode === true) {
      fail(
        "GOD_MODE_FORBIDDEN",
        `${sourceLabel} 在 ${currentPath}.requiresGodMode 检测到 true，评测任务集严禁启用 godMode。`,
      );
    }
    if (node.godMode === true) {
      fail(
        "GOD_MODE_FORBIDDEN",
        `${sourceLabel} 在 ${currentPath}.godMode 检测到 true，评测任务集严禁启用 godMode。`,
      );
    }

    for (const [key, val] of Object.entries(node)) {
      inspect(val, `${currentPath}.${key}`, depth + 1);
    }
  };

  inspect(payload, "$", 0);
}

/** 读取并校验 schemas/tool-profiles.json，返回轨道允许工具集合与禁用集合。 */
export function loadToolProfilesContract(configPath = DEFAULT_TOOL_PROFILES_PATH) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (err) {
    fail(
      "INVALID_TOOL_PROFILES",
      `无法读取或解析工具轨道契约 ${configPath}：${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!isRecord(raw) || raw.schemaVersion !== 1 || !isRecord(raw.sets) || !isRecord(raw.profiles)) {
    fail("INVALID_TOOL_PROFILES", `工具轨道契约 ${configPath} 结构非法。`);
  }

  const cheatSet = new Set(Array.isArray(raw.sets.cheatTools) ? raw.sets.cheatTools : []);
  const hostOnlySet = new Set(
    Array.isArray(raw.sets.hostOnlyLifecycleTools) ? raw.sets.hostOnlyLifecycleTools : [],
  );
  const visionGatedSet = new Set(Array.isArray(raw.visionGatedTools) ? raw.visionGatedTools : []);

  const profiles = {};
  for (const name of TOOL_PROFILES) {
    const list = raw.profiles[name];
    if (!Array.isArray(list) || list.length === 0) {
      fail("INVALID_TOOL_PROFILES", `工具轨道契约缺少 profiles.${name}。`);
    }
    const filtered = [];
    for (const tool of list) {
      if (cheatSet.has(tool)) {
        fail("INVALID_TOOL_PROFILES", `轨道 ${name} 非法包含作弊工具：${tool}`);
      }
      if (hostOnlySet.has(tool)) {
        fail("INVALID_TOOL_PROFILES", `轨道 ${name} 非法包含宿主生命周期工具：${tool}`);
      }
      if (!visionGatedSet.has(tool)) {
        filtered.push(tool);
      }
    }
    profiles[name] = Object.freeze(filtered);
  }

  return Object.freeze({
    schemaVersion: raw.schemaVersion,
    configPath: path.resolve(configPath),
    cheatTools: Object.freeze([...cheatSet]),
    hostOnlyLifecycleTools: Object.freeze([...hostOnlySet]),
    visionGatedTools: Object.freeze([...visionGatedSet]),
    profiles: Object.freeze(profiles),
  });
}

function validateObjectiveChecks(task, taskLabel) {
  const checks = task.objectiveChecks;
  if (!Array.isArray(checks) || checks.length === 0) {
    fail("INVALID_SUITE_SCHEMA", `${taskLabel}.objectiveChecks 必须是非空数组。`);
  }
  const seenIds = new Set();
  const out = [];
  for (let i = 0; i < checks.length; i++) {
    const check = checks[i];
    const checkLabel = `${taskLabel}.objectiveChecks[${i}]`;
    if (!isRecord(check)) {
      fail("INVALID_SUITE_SCHEMA", `${checkLabel} 必须是 JSON 对象。`);
    }
    const id = assertNonEmptyString(check, "id", checkLabel);
    if (seenIds.has(id)) {
      fail("INVALID_SUITE_SCHEMA", `${taskLabel}.objectiveChecks 存在重复 id：${id}`);
    }
    seenIds.add(id);

    const kind = assertNonEmptyString(check, "kind", checkLabel);
    const description = assertNonEmptyString(check, "description", checkLabel);
    const target = assertNonEmptyString(check, "target", checkLabel);
    const metric = assertNonEmptyString(check, "metric", checkLabel);
    const operator = assertNonEmptyString(check, "operator", checkLabel);
    if (!VALID_OPERATORS.has(operator)) {
      fail(
        "INVALID_SUITE_SCHEMA",
        `${checkLabel}.operator 非法：${operator}（允许值：${CHECK_OPERATORS.join(", ")}）`,
      );
    }
    if (!("expected" in check) || check.expected === undefined) {
      fail("INVALID_SUITE_SCHEMA", `${checkLabel}.expected 不能为空。`);
    }
    const expectedType = typeof check.expected;
    if (
      expectedType !== "number" &&
      expectedType !== "boolean" &&
      expectedType !== "string"
    ) {
      fail("INVALID_SUITE_SCHEMA", `${checkLabel}.expected 必须是数字、布尔值或字符串。`);
    }
    if (expectedType === "number" && !Number.isFinite(check.expected)) {
      fail("INVALID_SUITE_SCHEMA", `${checkLabel}.expected 必须是有限数值。`);
    }

    out.push(
      Object.freeze({
        id,
        kind,
        description,
        target,
        metric,
        operator,
        expected: check.expected,
      }),
    );
  }
  return Object.freeze(out);
}

/**
 * 严格校验评测任务集 JSON 对象（schemaVersion: 1）。
 * 任何必填字段缺失、非法枚举、重复 taskId 或作弊标记都会立即抛错。
 */
export function validateTaskSuite(raw) {
  if (!isRecord(raw)) {
    fail("INVALID_SUITE_SCHEMA", "任务集根节点必须是 JSON 对象。");
  }
  if (raw.schemaVersion !== SUITE_SCHEMA_VERSION) {
    fail(
      "INVALID_SUITE_SCHEMA",
      `schemaVersion 必须为 ${SUITE_SCHEMA_VERSION}（收到 ${String(raw.schemaVersion)}）。`,
    );
  }

  // 首先递归拦截任何作弊开关，防止隐藏在嵌套字段中绕过。
  assertNoCheatFlags(raw, "suite");

  const suiteId = assertNonEmptyString(raw, "suiteId", "suite");
  const title = assertNonEmptyString(raw, "title", "suite");
  const description = assertNonEmptyString(raw, "description", "suite");
  const gameVersion = assertNonEmptyString(raw, "gameVersion", "suite");

  if (!Array.isArray(raw.tasks) || raw.tasks.length === 0) {
    fail("INVALID_SUITE_SCHEMA", "suite.tasks 必须是非空数组。");
  }

  if (raw.isolation !== undefined) {
    if (!isRecord(raw.isolation)) {
      fail("INVALID_SUITE_SCHEMA", "suite.isolation 若提供必须是对象。");
    }
    if (raw.isolation.port !== undefined && raw.isolation.port !== ISOLATION_GAME_PORT) {
      fail(
        "INVALID_ISOLATION_PORT",
        `suite.isolation.port 必须固定为隔离端口 ${ISOLATION_GAME_PORT}（收到 ${String(raw.isolation.port)}）。`,
      );
    }
    if (raw.isolation.allowSteamSaves === true) {
      fail("UNSAFE_SAVE_PATH", "suite.isolation.allowSteamSaves 严禁为 true。");
    }
  }

  const seenTaskIds = new Set();
  const tasks = [];
  for (let i = 0; i < raw.tasks.length; i++) {
    const task = raw.tasks[i];
    const label = `suite.tasks[${i}]`;
    if (!isRecord(task)) {
      fail("INVALID_SUITE_SCHEMA", `${label} 必须是 JSON 对象。`);
    }

    const taskId = assertNonEmptyString(task, "taskId", label);
    if (seenTaskIds.has(taskId)) {
      fail("INVALID_SUITE_SCHEMA", `suite.tasks 存在重复 taskId：${taskId}`);
    }
    seenTaskIds.add(taskId);

    const level = task.level;
    if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 5) {
      fail("INVALID_SUITE_SCHEMA", `${label}.level 必须是 1..5 之间的整数（收到 ${String(level)}）。`);
    }

    const sector = assertOptionalNullableString(task, "sector", label);
    const map = assertOptionalNullableString(task, "map", label);
    if (!sector && !map) {
      fail("INVALID_SUITE_SCHEMA", `${label} 至少必须提供非空的 sector 或 map 之一。`);
    }

    const toolProfile = assertNonEmptyString(task, "toolProfile", label);
    if (!VALID_TOOL_PROFILES.has(toolProfile)) {
      fail(
        "INVALID_TOOL_PROFILE",
        `${label}.toolProfile 非法：${toolProfile}（允许值：${TOOL_PROFILES.join(", ")}）`,
      );
    }

    const memoryMode = assertNonEmptyString(task, "memoryMode", label);
    if (!VALID_MEMORY_MODES.has(memoryMode)) {
      fail(
        "INVALID_MEMORY_MODE",
        `${label}.memoryMode 非法：${memoryMode}（允许值：${MEMORY_MODES.join(", ")}）`,
      );
    }

    const goal = assertNonEmptyString(task, "goal", label);
    const maxSteps = task.maxSteps;
    if (typeof maxSteps !== "number" || !Number.isSafeInteger(maxSteps) || maxSteps < 1) {
      fail("INVALID_SUITE_SCHEMA", `${label}.maxSteps 必须是 >= 1 的正整数（收到 ${String(maxSteps)}）。`);
    }

    if (task.requiresGodMode !== false) {
      fail(
        "GOD_MODE_FORBIDDEN",
        `${label}.requiresGodMode 必须显式为 false（收到 ${String(task.requiresGodMode)}）。`,
      );
    }

    const objectiveChecks = validateObjectiveChecks(task, label);
    const expectedArtifacts = assertStringArrayNonEmpty(task, "expectedArtifacts", label);

    tasks.push(
      Object.freeze({
        ...task,
        taskId,
        level,
        sector,
        map,
        toolProfile,
        memoryMode,
        goal,
        maxSteps,
        requiresGodMode: false,
        objectiveChecks,
        expectedArtifacts,
      }),
    );
  }

  return Object.freeze({
    schemaVersion: SUITE_SCHEMA_VERSION,
    suiteId,
    title,
    description,
    gameVersion,
    executionStatus:
      typeof raw.executionStatus === "string" && raw.executionStatus.trim() !== ""
        ? raw.executionStatus.trim()
        : "NOT_RUN_FIXTURE_READY",
    isolation: Object.freeze({
      port: ISOLATION_GAME_PORT,
      godMode: false,
      allowSteamSaves: false,
      baselineReadOnly: true,
      envRoot: "runtime/",
    }),
    tasks: Object.freeze(tasks),
  });
}

/** 从文件读取并校验任务集 JSON。 */
export function loadTaskSuite(suitePath) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(suitePath, "utf8"));
  } catch (err) {
    fail(
      "SUITE_READ_FAILED",
      `无法读取或解析任务集 ${suitePath}：${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return validateTaskSuite(parsed);
}

/** 校验输出/基线目录未指向 Steam 或玩家真实 Mindustry 存档目录。 */
export function assertIsolatedDir(targetDir, label = "output") {
  if (typeof targetDir !== "string" || targetDir.trim() === "") {
    fail("INVALID_PATH", `${label} 路径不能为空。`);
  }
  const resolved = path.resolve(targetDir);
  for (const pattern of FORBIDDEN_SAVE_PATH_PATTERNS) {
    if (pattern.test(resolved)) {
      fail(
        "UNSAFE_SAVE_PATH",
        `${label} 路径命中受保护的 Steam 或玩家存档特征，已拒绝：${resolved}`,
      );
    }
  }
  return resolved;
}

/** 汇总任务集涉及的去重基线存档规格（不触碰真实存档）。 */
export function collectUniqueBaselines(tasks) {
  const byKey = new Map();
  for (const task of tasks) {
    const mode = task.map ? "headless-load-map" : "client-play-sector";
    const gameMode = "survival";
    // 无头模式的世界状态仅由 (map, gameMode) 唯一决定，避免多个 sector 标签覆盖同一 slot。
    const worldKey = mode === "headless-load-map" ? task.map : task.sector;
    const key = JSON.stringify([mode, worldKey, gameMode]);
    if (!byKey.has(key)) {
      const slugSource = String(worldKey ?? "baseline")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      byKey.set(key, {
        baselineId: `${mode === "headless-load-map" ? "map" : "sector"}-${slugSource}`,
        slot: `eval-baseline-${slugSource}`,
        mode,
        map: task.map ?? null,
        sector: mode === "client-play-sector" ? task.sector : null,
        sectors: [],
        gameMode,
        isolationPort: ISOLATION_GAME_PORT,
        godMode: false,
        readOnly: true,
        taskIds: [],
      });
    }
    const entry = byKey.get(key);
    entry.taskIds.push(task.taskId);
    if (task.sector && !entry.sectors.includes(task.sector)) {
      entry.sectors.push(task.sector);
    }
  }
  return [...byKey.values()].sort((a, b) => a.baselineId.localeCompare(b.baselineId));
}

/**
 * 基于已校验任务集与工具轨道契约构建单一轨道隔离运行计划。
 * - 未传 profile 且任务含多个不同 toolProfile 时，强制拒止混轨；
 * - 传入 profile 低于任一任务声明轨道时，强制拒止隐式降级。
 */
export function resolveSuiteExecutionPlan(suite, options = {}) {
  const validated = validateTaskSuite(suite);
  const contract = options.toolProfilesContract ?? loadToolProfilesContract();
  const declaredProfiles = [...new Set(validated.tasks.map((t) => t.toolProfile))].sort(
    (a, b) => PROFILE_RANK[a] - PROFILE_RANK[b],
  );

  let selectedProfile;
  if (options.profile !== undefined && options.profile !== null) {
    if (!VALID_TOOL_PROFILES.has(options.profile)) {
      fail(
        "INVALID_TOOL_PROFILE",
        `非法 --profile 值：${String(options.profile)}（允许值：${TOOL_PROFILES.join(", ")}）`,
      );
    }
    selectedProfile = options.profile;
  } else {
    if (declaredProfiles.length > 1) {
      fail(
        "MIXED_TOOL_PROFILES",
        `任务集声明了混合 toolProfile（${declaredProfiles.join(", ")}），禁止混轨运行；请显式指定单一 --profile。`,
      );
    }
    selectedProfile = declaredProfiles[0];
  }

  for (const task of validated.tasks) {
    if (PROFILE_RANK[selectedProfile] < PROFILE_RANK[task.toolProfile]) {
      fail(
        "PROFILE_DOWNGRADE_MISMATCH",
        `任务 ${task.taskId} 需要至少 ${task.toolProfile} 轨道，不能在较低的 --profile ${selectedProfile} 下运行。`,
      );
    }
  }

  const allowedTools = contract.profiles[selectedProfile];
  const uniqueBaselines = collectUniqueBaselines(validated.tasks);

  return {
    schemaVersion: SUITE_SCHEMA_VERSION,
    mode: "dry-run",
    executionStatus: "DRY_RUN_VALIDATED",
    generatedAt: options.now ?? new Date().toISOString(),
    suiteId: validated.suiteId,
    title: validated.title,
    gameVersion: validated.gameVersion,
    profile: selectedProfile,
    declaredProfiles,
    mixedProfilePrevented: true,
    enableVision: false,
    allowCheatTools: false,
    godMode: false,
    godModeTainted: false,
    isolationPort: ISOLATION_GAME_PORT,
    steamSavesTouched: false,
    allowedToolCount: allowedTools.length,
    allowedTools: [...allowedTools],
    excludedCheatTools: [...contract.cheatTools],
    excludedHostOnlyTools: [...contract.hostOnlyLifecycleTools],
    taskCount: validated.tasks.length,
    levelsPresent: [...new Set(validated.tasks.map((t) => t.level))].sort((a, b) => a - b),
    uniqueBaselines,
    tasks: validated.tasks.map((task) => ({
      taskId: task.taskId,
      level: task.level,
      title: task.title ?? null,
      sector: task.sector,
      map: task.map,
      declaredToolProfile: task.toolProfile,
      effectiveToolProfile: selectedProfile,
      profilePromoted: selectedProfile !== task.toolProfile,
      memoryMode: task.memoryMode,
      maxSteps: task.maxSteps,
      requiresGodMode: false,
      checkCount: task.objectiveChecks.length,
      expectedArtifacts: [...task.expectedArtifacts],
      baselineSlot:
        uniqueBaselines.find((b) =>
          task.map
            ? b.mode === "headless-load-map" && b.map === task.map
            : b.mode === "client-play-sector" && b.sector === task.sector,
        )?.slot ?? null,
    })),
  };
}

function sha256File(filePath) {
  const hash = createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function parseToolJson(res, toolName) {
  const text = res?.content?.[0]?.text ?? "{}";
  if (res?.isError) {
    fail("MCP_TOOL_ERROR", `工具 ${toolName} 返回错误：${text}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    fail(
      "MCP_INVALID_JSON",
      `工具 ${toolName} 返回非法 JSON：${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * 默认隔离无头 MCP 适配器（端口 16568，godMode=false）。
 * 若当前工作树缺少 server-release.jar、mcp-server/dist/index.js 或 MCP SDK，
 * 立即显式抛错 BASELINE_RUNTIME_UNAVAILABLE，绝不伪造 .msav 基线。
 */
async function createDefaultBaselineAdapter(repoRoot = REPO_ROOT) {
  const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");
  const serverJar = path.join(repoRoot, "runtime", "jars", "server-release.jar");
  const sdkClientPath = path.join(
    repoRoot,
    "mcp-server",
    "node_modules",
    "@modelcontextprotocol",
    "sdk",
    "dist",
    "esm",
    "client",
    "index.js",
  );
  const sdkStdioPath = path.join(
    repoRoot,
    "mcp-server",
    "node_modules",
    "@modelcontextprotocol",
    "sdk",
    "dist",
    "esm",
    "client",
    "stdio.js",
  );

  const missing = [];
  if (!fs.existsSync(serverJar)) missing.push("runtime/jars/server-release.jar");
  if (!fs.existsSync(serverEntry)) missing.push("mcp-server/dist/index.js");
  if (!fs.existsSync(sdkClientPath) || !fs.existsSync(sdkStdioPath)) {
    missing.push("mcp-server/node_modules/@modelcontextprotocol/sdk");
  }
  if (missing.length > 0) {
    fail(
      "BASELINE_RUNTIME_UNAVAILABLE",
      `缺少隔离基线准备前置：${missing.join(", ")}；拒绝伪造 .msav 基线清单。`,
    );
  }

  const [{ Client }, { StdioClientTransport }] = await Promise.all([
    import(pathToFileURL(sdkClientPath).href),
    import(pathToFileURL(sdkStdioPath).href),
  ]);

  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    env: { ...process.env, MINDUSTRY_GAME_PORT: String(ISOLATION_GAME_PORT) },
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-eval-baseline-prep", version: "0.1.0" });
  await client.connect(transport);

  return {
    async start() {
      const launch = parseToolJson(
        await client.callTool({ name: "launch_server", arguments: { godMode: false } }),
        "launch_server",
      );
      const ping = parseToolJson(
        await client.callTool({ name: "ping_bridge", arguments: {} }),
        "ping_bridge",
      );
      const info = parseToolJson(
        await client.callTool({ name: "get_server_info", arguments: {} }),
        "get_server_info",
      );
      if (ping.godMode !== false) {
        fail("GOD_MODE_FORBIDDEN", `隔离服务端 ping_bridge 返回 godMode=${String(ping.godMode)}，已中止。`);
      }
      if (typeof info.dataDir !== "string" || !info.dataDir.toLowerCase().includes("runtime")) {
        fail("UNSAFE_SAVE_PATH", `隔离服务端 dataDir 未落在 runtime/ 下：${String(info.dataDir)}`);
      }
      assertIsolatedDir(info.dataDir, "serverInfo.dataDir");
      return { pid: launch.pid ?? null, dataDir: info.dataDir, version: ping.version ?? null };
    },
    async saveBaseline(spec, serverMeta) {
      if (spec.mode !== "headless-load-map" || !spec.map) {
        fail(
          "BASELINE_CLIENT_MODE_REQUIRED",
          `基线 ${spec.baselineId} 仅指定战役扇区 ${String(spec.sector)}，需在客户端模式手动/独立创建，无法用无头 load_map 伪造。`,
        );
      }
      const loaded = parseToolJson(
        await client.callTool({
          name: "load_map",
          arguments: { mapName: spec.map, mode: spec.gameMode },
        }),
        "load_map",
      );
      if (loaded.loaded !== true) {
        fail("BASELINE_LOAD_FAILED", `load_map(${spec.map}) 未成功返回 loaded=true。`);
      }
      const saved = parseToolJson(
        await client.callTool({ name: "save_game", arguments: { slot: spec.slot } }),
        "save_game",
      );
      if (saved.saved !== true) {
        fail("BASELINE_SAVE_FAILED", `save_game(${spec.slot}) 未成功返回 saved=true。`);
      }
      const saveFilePath = path.join(serverMeta.dataDir, "saves", `${spec.slot}.msav`);
      if (!fs.existsSync(saveFilePath)) {
        fail("BASELINE_FILE_MISSING", `未找到刚生成的隔离存档文件：${saveFilePath}`);
      }
      return { saveFilePath, worldSessionId: saved.bridgeSession?.worldSessionId ?? null };
    },
    async stop() {
      await client.callTool({ name: "stop_runtime", arguments: { target: "all" } }).catch(() => {});
      await client.close().catch(() => {});
    },
  };
}

/**
 * 在隔离端口 16568（godMode=false）创建只读隔离 .msav 基线并生成元数据清单。
 * 可通过 options.runtimeAdapter 注入受控适配器以支持无游戏副作用的单元测试。
 */
export async function prepareBaselines(options) {
  const plan = resolveSuiteExecutionPlan(options.suite, {
    profile: options.profile,
    toolProfilesContract: options.toolProfilesContract,
    now: options.now,
  });
  const outputDir = assertIsolatedDir(options.outputDir, "--output");
  const baselinesDir = path.join(outputDir, "baselines");

  const adapter = options.runtimeAdapter ?? (await createDefaultBaselineAdapter(options.repoRoot));
  const entries = [];
  let serverMeta = null;
  try {
    serverMeta = await adapter.start();
    if (!serverMeta || typeof serverMeta.dataDir !== "string") {
      fail("INVALID_RUNTIME_META", "隔离运行时未返回合法的 dataDir。");
    }
    assertIsolatedDir(serverMeta.dataDir, "runtime.dataDir");
    fs.mkdirSync(baselinesDir, { recursive: true });

    for (const spec of plan.uniqueBaselines) {
      const saved = await adapter.saveBaseline(spec, serverMeta);
      assertIsolatedDir(saved.saveFilePath, "baseline.source");
      if (!saved.saveFilePath.toLowerCase().endsWith(".msav")) {
        fail("INVALID_BASELINE_FILE", `基线源文件必须是 .msav：${saved.saveFilePath}`);
      }
      const destFile = path.join(baselinesDir, `${spec.slot}.msav`);
      fs.copyFileSync(saved.saveFilePath, destFile);
      fs.chmodSync(destFile, 0o444);
      const stat = fs.statSync(destFile);
      entries.push({
        baselineId: spec.baselineId,
        slot: spec.slot,
        mode: spec.mode,
        map: spec.map,
        sector: spec.sector,
        sectors: [...spec.sectors],
        gameMode: spec.gameMode,
        taskIds: [...spec.taskIds],
        fileName: `${spec.slot}.msav`,
        filePath: destFile,
        sizeBytes: stat.size,
        sha256: sha256File(destFile),
        readOnly: true,
        isolationPort: ISOLATION_GAME_PORT,
        godMode: false,
        worldSessionId: saved.worldSessionId ?? null,
      });
    }
  } finally {
    await adapter.stop();
  }

  const manifest = {
    schemaVersion: SUITE_SCHEMA_VERSION,
    mode: "prepare-baselines",
    executionStatus: "BASELINES_READY_READONLY",
    createdAt: options.now ?? new Date().toISOString(),
    suiteId: plan.suiteId,
    gameVersion: serverMeta.version ?? plan.gameVersion,
    profile: plan.profile,
    isolationPort: ISOLATION_GAME_PORT,
    godMode: false,
    steamSavesTouched: false,
    runtimeDataDir: serverMeta.dataDir,
    baselines: entries,
  };

  fs.mkdirSync(outputDir, { recursive: true });
  const manifestPath = path.join(outputDir, "baselines-manifest.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { manifest, manifestPath };
}

function parseCliArgs(argv) {
  const args = {
    suite: null,
    mode: null,
    profile: undefined,
    output: null,
    toolProfiles: DEFAULT_TOOL_PROFILES_PATH,
    help: false,
  };

  const readValue = (flag, index) => {
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("-")) {
      fail("INVALID_CLI_ARGS", `参数 ${flag} 缺少取值。`);
    }
    return next;
  };

  const seenFlags = new Set();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.help = true;
      continue;
    }
    if (token === "--suite") {
      if (seenFlags.has(token)) fail("INVALID_CLI_ARGS", `禁止重复指定参数 ${token}。`);
      seenFlags.add(token);
      args.suite = readValue(token, i++);
    } else if (token === "--mode") {
      if (seenFlags.has(token)) fail("INVALID_CLI_ARGS", `禁止重复指定参数 ${token}。`);
      seenFlags.add(token);
      args.mode = readValue(token, i++);
    } else if (token === "--profile") {
      if (seenFlags.has(token)) fail("INVALID_CLI_ARGS", `禁止重复指定参数 ${token}（严禁混轨）。`);
      seenFlags.add(token);
      args.profile = readValue(token, i++);
    } else if (token === "--output") {
      if (seenFlags.has(token)) fail("INVALID_CLI_ARGS", `禁止重复指定参数 ${token}。`);
      seenFlags.add(token);
      args.output = readValue(token, i++);
    } else if (token === "--tool-profiles") {
      if (seenFlags.has(token)) fail("INVALID_CLI_ARGS", `禁止重复指定参数 ${token}。`);
      seenFlags.add(token);
      args.toolProfiles = readValue(token, i++);
    } else {
      fail("INVALID_CLI_ARGS", `未知参数：${token}`);
    }
  }
  return args;
}

function printUsage() {
  return [
    "用法：node scripts/run-eval-suite.mjs --suite <path> --mode dry-run|prepare-baselines [--profile atomic|computed|macro] [--output <dir>] [--tool-profiles <path>]",
  ].join("\n");
}

/** CLI 主入口（支持直接调用或测试注入）。 */
export async function main(argv = process.argv.slice(2), deps = {}) {
  const args = parseCliArgs(argv);
  if (args.help) {
    process.stdout.write(`${printUsage()}\n`);
    return 0;
  }
  if (!args.suite) {
    fail("INVALID_CLI_ARGS", `缺少必填参数 --suite <path>。\n${printUsage()}`);
  }
  if (!args.mode || !VALID_MODES.has(args.mode)) {
    fail(
      "INVALID_CLI_ARGS",
      `参数 --mode 仅支持 ${ALLOWED_MODES.join(" | ")}（收到 ${String(args.mode)}）。`,
    );
  }
  if (args.profile !== undefined && !VALID_TOOL_PROFILES.has(args.profile)) {
    fail(
      "INVALID_TOOL_PROFILE",
      `参数 --profile 仅支持 ${TOOL_PROFILES.join(" | ")}（收到 ${String(args.profile)}）。`,
    );
  }

  const suite = loadTaskSuite(args.suite);
  const contract = loadToolProfilesContract(args.toolProfiles);

  if (args.mode === "dry-run") {
    const plan = resolveSuiteExecutionPlan(suite, {
      profile: args.profile,
      toolProfilesContract: contract,
      now: deps.now,
    });
    const rendered = `${JSON.stringify(plan, null, 2)}\n`;
    if (args.output) {
      const outputDir = assertIsolatedDir(args.output, "--output");
      fs.mkdirSync(outputDir, { recursive: true });
      fs.writeFileSync(path.join(outputDir, "eval-plan.json"), rendered, "utf8");
    }
    process.stdout.write(rendered);
    return 0;
  }

  if (!args.output) {
    fail("INVALID_CLI_ARGS", "prepare-baselines 模式必须显式指定隔离目录 --output <dir>。");
  }

  const { manifest } = await prepareBaselines({
    suite,
    profile: args.profile,
    outputDir: args.output,
    toolProfilesContract: contract,
    runtimeAdapter: deps.runtimeAdapter,
    repoRoot: deps.repoRoot ?? REPO_ROOT,
    now: deps.now,
  });
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
  return 0;
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

if (isDirectExecution()) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    },
  );
}

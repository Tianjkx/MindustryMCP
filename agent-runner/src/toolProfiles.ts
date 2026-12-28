import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** 工具轨道契约结构版本号。 */
export const TOOL_PROFILES_SCHEMA_VERSION = 1 as const;

/** 支持的累加式运行轨道名称。 */
export type ToolProfileName = "atomic" | "computed" | "macro";

/** 所有合法运行轨道列表。 */
export const TOOL_PROFILE_NAMES: readonly ToolProfileName[] = ["atomic", "computed", "macro"];

/** 五个互斥工具集合契约。 */
export interface ToolProfileSets {
  cheatTools: readonly string[];
  hostOnlyLifecycleTools: readonly string[];
  atomicModelTools: readonly string[];
  computedModelTools: readonly string[];
  macroModelTools: readonly string[];
}

/** 互斥三分表（仅用于统计与文档对齐）。 */
export interface ToolCategories {
  atomic: readonly string[];
  computed: readonly string[];
  macro: readonly string[];
}

/** 累加式运行轨道表（运行时授权唯一依据）。 */
export interface ToolProfilesMap {
  atomic: readonly string[];
  computed: readonly string[];
  macro: readonly string[];
}

/** 完整的工具轨道配置文件契约。 */
export interface ToolProfileConfig {
  schemaVersion: number;
  description?: string;
  totalTools: number;
  defaultProfile: ToolProfileName;
  visionGatedTools: readonly string[];
  sets: ToolProfileSets;
  categories: ToolCategories;
  profiles: ToolProfilesMap;
}

/** 工具放行判定选项。 */
export interface ToolAllowOptions {
  enableVision?: boolean;
  allowCheatTools?: boolean;
}

/** 工具拦截原因码，便于结构化审计日志与回传模型。 */
export type ToolDenyReasonCode =
  | "INVALID_TOOL_NAME"
  | "HOST_ONLY_LIFECYCLE_TOOL"
  | "CHEAT_TOOL_FORBIDDEN"
  | "VISION_DISABLED"
  | "OUT_OF_PROFILE";

/** 工具访问审计判定结果。 */
export interface ToolAccessDecision {
  allowed: boolean;
  reasonCode: ToolDenyReasonCode | null;
  message: string;
}

/** 检测到 godMode 污染时抛出的专用异常。 */
export class GodModeViolationError extends Error {
  readonly code = "GOD_MODE_CONTAMINATED" as const;
  readonly violationPath: string;
  readonly source: string;

  constructor(violationPath: string, source: string) {
    super(
      `[GOD_MODE_CONTAMINATED] 检测到 godMode=true（路径: ${violationPath}，来源: ${source}），运行已受污染并立即中止。`,
    );
    this.name = "GodModeViolationError";
    this.violationPath = violationPath;
    this.source = source;
  }
}

const VALID_PROFILE_SET = new Set<string>(TOOL_PROFILE_NAMES);
const DEFAULT_SCHEMA_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "schemas",
  "tool-profiles.json",
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertStringArrayUnique(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value)) {
    throw new Error(`[INVALID_TOOL_PROFILE_CONFIG] ${label} 必须是字符串数组。`);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.trim() === "" || item !== item.trim()) {
      throw new Error(`[INVALID_TOOL_PROFILE_CONFIG] ${label} 存在非法工具名: ${String(item)}`);
    }
    if (seen.has(item)) {
      throw new Error(`[INVALID_TOOL_PROFILE_CONFIG] ${label} 存在重复工具名: ${item}`);
    }
    seen.add(item);
    out.push(item);
  }
  return Object.freeze(out);
}

function assertDisjoint(groups: ReadonlyArray<{ label: string; items: readonly string[] }>): Set<string> {
  const owner = new Map<string, string>();
  for (const group of groups) {
    for (const name of group.items) {
      const prev = owner.get(name);
      if (prev !== undefined) {
        throw new Error(
          `[INVALID_TOOL_PROFILE_CONFIG] 集合 ${prev} 与 ${group.label} 存在重叠工具: ${name}`,
        );
      }
      owner.set(name, group.label);
    }
  }
  return new Set(owner.keys());
}

function assertSameSet(actual: readonly string[], expected: ReadonlySet<string>, label: string): void {
  const actualSet = new Set(actual);
  const missing: string[] = [];
  const extra: string[] = [];
  for (const name of expected) {
    if (!actualSet.has(name)) missing.push(name);
  }
  for (const name of actualSet) {
    if (!expected.has(name)) extra.push(name);
  }
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `[INVALID_TOOL_PROFILE_CONFIG] ${label} 与预期集合不一致（缺失: [${missing.join(", ")}]，多余: [${extra.join(", ")}]）。`,
    );
  }
}

/** 校验并返回合法的运行轨道名称；未提供或为空时回退至默认值（默认 atomic）。 */
export function parseToolProfile(
  raw: string | undefined,
  fallback: ToolProfileName = "atomic",
): ToolProfileName {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const normalized = raw.trim();
  if (!VALID_PROFILE_SET.has(normalized)) {
    throw new RangeError(
      `[INVALID_TOOL_PROFILE] 非法 toolProfile: "${raw}"，仅允许 ${TOOL_PROFILE_NAMES.join(" | ")}。`,
    );
  }
  return normalized as ToolProfileName;
}

/** 加载并严格校验 schemas/tool-profiles.json 配置契约（零入口副作用）。 */
export function loadToolProfileConfig(configPath: string = DEFAULT_SCHEMA_PATH): ToolProfileConfig {
  const rawText = fs.readFileSync(configPath, "utf8");
  const parsed: unknown = JSON.parse(rawText);
  if (!isRecord(parsed)) {
    throw new Error("[INVALID_TOOL_PROFILE_CONFIG] 根节点必须是 JSON 对象。");
  }
  if (parsed.schemaVersion !== TOOL_PROFILES_SCHEMA_VERSION) {
    throw new Error(
      `[INVALID_TOOL_PROFILE_CONFIG] 不支持的 schemaVersion: ${String(parsed.schemaVersion)}`,
    );
  }

  const defaultProfile = parseToolProfile(
    typeof parsed.defaultProfile === "string" ? parsed.defaultProfile : undefined,
    "atomic",
  );
  const visionGatedTools = assertStringArrayUnique(
    parsed.visionGatedTools ?? ["capture_viewport"],
    "visionGatedTools",
  );

  if (!isRecord(parsed.sets)) {
    throw new Error("[INVALID_TOOL_PROFILE_CONFIG] 缺少 sets 对象。");
  }
  const sets: ToolProfileSets = Object.freeze({
    cheatTools: assertStringArrayUnique(parsed.sets.cheatTools, "sets.cheatTools"),
    hostOnlyLifecycleTools: assertStringArrayUnique(
      parsed.sets.hostOnlyLifecycleTools,
      "sets.hostOnlyLifecycleTools",
    ),
    atomicModelTools: assertStringArrayUnique(parsed.sets.atomicModelTools, "sets.atomicModelTools"),
    computedModelTools: assertStringArrayUnique(
      parsed.sets.computedModelTools,
      "sets.computedModelTools",
    ),
    macroModelTools: assertStringArrayUnique(parsed.sets.macroModelTools, "sets.macroModelTools"),
  });

  const unionOfFiveSets = assertDisjoint([
    { label: "sets.cheatTools", items: sets.cheatTools },
    { label: "sets.hostOnlyLifecycleTools", items: sets.hostOnlyLifecycleTools },
    { label: "sets.atomicModelTools", items: sets.atomicModelTools },
    { label: "sets.computedModelTools", items: sets.computedModelTools },
    { label: "sets.macroModelTools", items: sets.macroModelTools },
  ]);

  if (parsed.totalTools !== undefined) {
    if (typeof parsed.totalTools !== "number" || !Number.isInteger(parsed.totalTools)) {
      throw new Error("[INVALID_TOOL_PROFILE_CONFIG] totalTools 必须是整数。");
    }
    if (parsed.totalTools !== unionOfFiveSets.size) {
      throw new Error(
        `[INVALID_TOOL_PROFILE_CONFIG] totalTools (${parsed.totalTools}) 与五集合并集大小 (${unionOfFiveSets.size}) 不一致。`,
      );
    }
  }

  if (!isRecord(parsed.categories)) {
    throw new Error("[INVALID_TOOL_PROFILE_CONFIG] 缺少 categories 对象。");
  }
  const categories: ToolCategories = Object.freeze({
    atomic: assertStringArrayUnique(parsed.categories.atomic, "categories.atomic"),
    computed: assertStringArrayUnique(parsed.categories.computed, "categories.computed"),
    macro: assertStringArrayUnique(parsed.categories.macro, "categories.macro"),
  });
  const unionOfCategories = assertDisjoint([
    { label: "categories.atomic", items: categories.atomic },
    { label: "categories.computed", items: categories.computed },
    { label: "categories.macro", items: categories.macro },
  ]);
  assertSameSet([...unionOfCategories], unionOfFiveSets, "categories 并集");

  if (!isRecord(parsed.profiles)) {
    throw new Error("[INVALID_TOOL_PROFILE_CONFIG] 缺少 profiles 对象。");
  }
  const profiles: ToolProfilesMap = Object.freeze({
    atomic: assertStringArrayUnique(parsed.profiles.atomic, "profiles.atomic"),
    computed: assertStringArrayUnique(parsed.profiles.computed, "profiles.computed"),
    macro: assertStringArrayUnique(parsed.profiles.macro, "profiles.macro"),
  });

  const expectedAtomic = new Set<string>(sets.atomicModelTools);
  const expectedComputed = new Set<string>([...sets.atomicModelTools, ...sets.computedModelTools]);
  const expectedMacro = new Set<string>([
    ...sets.atomicModelTools,
    ...sets.computedModelTools,
    ...sets.macroModelTools,
  ]);
  assertSameSet(profiles.atomic, expectedAtomic, "profiles.atomic");
  assertSameSet(profiles.computed, expectedComputed, "profiles.computed");
  assertSameSet(profiles.macro, expectedMacro, "profiles.macro");

  return Object.freeze({
    schemaVersion: parsed.schemaVersion,
    description: typeof parsed.description === "string" ? parsed.description : undefined,
    totalTools: unionOfFiveSets.size,
    defaultProfile,
    visionGatedTools,
    sets,
    categories,
    profiles,
  });
}

/** 评估指定工具在当前轨道与选项下的放行结论及结构化原因码。 */
export function checkToolAccess(
  config: ToolProfileConfig,
  profile: ToolProfileName,
  toolName: string,
  options: ToolAllowOptions = {},
): ToolAccessDecision {
  parseToolProfile(profile);
  const enableVision = options.enableVision === true;
  const allowCheatTools = options.allowCheatTools === true;

  if (typeof toolName !== "string" || toolName.trim() === "") {
    return {
      allowed: false,
      reasonCode: "INVALID_TOOL_NAME",
      message: "工具名不能为空。",
    };
  }

  // 1. 宿主生命周期工具永远不对模型开放，也不受 allowCheatTools 影响
  if (config.sets.hostOnlyLifecycleTools.includes(toolName)) {
    return {
      allowed: false,
      reasonCode: "HOST_ONLY_LIFECYCLE_TOOL",
      message: `工具 ${toolName} 属于宿主生命周期工具，禁止模型调用。`,
    };
  }

  // 2. 作弊工具在 allowCheatTools=false 时一律硬拒；显式授权时放行
  if (config.sets.cheatTools.includes(toolName)) {
    if (!allowCheatTools) {
      return {
        allowed: false,
        reasonCode: "CHEAT_TOOL_FORBIDDEN",
        message: `工具 ${toolName} 属于作弊工具，当前 allowCheatTools=false 严禁调用。`,
      };
    }
    return {
      allowed: true,
      reasonCode: null,
      message: "allowed",
    };
  }

  // 3. 视觉门控工具（capture_viewport）仅 enableVision=true 时放行
  if (config.visionGatedTools.includes(toolName) && !enableVision) {
    return {
      allowed: false,
      reasonCode: "VISION_DISABLED",
      message: `工具 ${toolName} 需要 enableVision=true 才允许调用。`,
    };
  }

  // 4. 其余工具严格按累加式 profiles[profile] 校验
  if (!config.profiles[profile].includes(toolName)) {
    return {
      allowed: false,
      reasonCode: "OUT_OF_PROFILE",
      message: `工具 ${toolName} 不在当前 toolProfile=${profile} 的允许列表中。`,
    };
  }

  return {
    allowed: true,
    reasonCode: null,
    message: "allowed",
  };
}

/** 校验指定工具在当前轨道与选项下是否允许被模型调用。 */
export function isToolAllowed(
  config: ToolProfileConfig,
  profile: ToolProfileName,
  toolName: string,
  options: ToolAllowOptions = {},
): boolean {
  return checkToolAccess(config, profile, toolName, options).allowed;
}

/** 解析当前轨道允许暴露给模型的去重工具名称列表（严格受视觉开关与作弊开关约束）。 */
export function resolveProfileTools(
  config: ToolProfileConfig,
  profile: ToolProfileName,
  options: ToolAllowOptions = {},
): string[] {
  parseToolProfile(profile);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const toolName of config.profiles[profile]) {
    if (seen.has(toolName)) continue;
    if (isToolAllowed(config, profile, toolName, options)) {
      seen.add(toolName);
      out.push(toolName);
    }
  }
  return out;
}

/** 严格规范化 maxSteps，拒绝 0、负数、小数、NaN、Infinity 与空串，要求正整数 >= 1。 */
export function normalizeMaxSteps(raw: unknown): number {
  let value: number;
  if (typeof raw === "number") {
    value = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "" || !/^\d+$/.test(trimmed)) {
      throw new RangeError(
        `[INVALID_MAX_STEPS] 非法 maxSteps: "${raw}"，必须为 >= 1 的正整数。`,
      );
    }
    value = Number(trimmed);
  } else {
    throw new RangeError(
      `[INVALID_MAX_STEPS] 非法 maxSteps 类型或值: ${String(raw)}，必须为 >= 1 的正整数。`,
    );
  }

  if (!Number.isFinite(value) || !Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(
      `[INVALID_MAX_STEPS] 非法 maxSteps: ${String(raw)}，必须为 >= 1 的正整数。`,
    );
  }
  return value;
}

/** 递归检测对象/数组载荷中是否出现 godMode === true（含顶层与嵌套路径），发现即抛错中止。 */
export function assertNoGodMode(payload: unknown, source = "unknown"): void {
  const visited = new WeakSet<object>();
  const maxDepth = 12;

  const inspect = (node: unknown, currentPath: string, depth: number): void => {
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

    const record = node as Record<string, unknown>;
    if (record.godMode === true) {
      const violationPath = currentPath === "$" ? "godMode" : `${currentPath}.godMode`;
      throw new GodModeViolationError(violationPath, source);
    }
    for (const [key, val] of Object.entries(record)) {
      const nextPath = currentPath === "$" ? key : `${currentPath}.${key}`;
      inspect(val, nextPath, depth + 1);
    }
  };

  inspect(payload, "$", 0);
}

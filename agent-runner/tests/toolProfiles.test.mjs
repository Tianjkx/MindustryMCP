import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  GodModeViolationError,
  assertNoGodMode,
  checkToolAccess,
  isToolAllowed,
  loadToolProfileConfig,
  normalizeMaxSteps,
  parseToolProfile,
  resolveProfileTools,
} from "../dist/toolProfiles.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");
const mcpIndexPath = path.join(repoRoot, "mcp-server", "src", "index.ts");
const schemaPath = path.join(repoRoot, "schemas", "tool-profiles.json");

/** 从 mcp-server/src/index.ts 提取全部注册的 server.tool("...") 名称。 */
function extractMcpToolNames() {
  const source = fs.readFileSync(mcpIndexPath, "utf8");
  const names = [];
  const regex = /server\.tool\(\s*"([^"]+)"/g;
  let match;
  while ((match = regex.exec(source)) !== null) {
    names.push(match[1]);
  }
  return names;
}

function assertDisjointAndExactUnion(groups, expectedSet) {
  const owner = new Map();
  for (const [label, list] of Object.entries(groups)) {
    const localSeen = new Set();
    for (const name of list) {
      assert.equal(localSeen.has(name), false, `${label} 存在重复工具: ${name}`);
      localSeen.add(name);
      assert.equal(
        owner.has(name),
        false,
        `${owner.get(name)} 与 ${label} 存在交集工具: ${name}`,
      );
      owner.set(name, label);
    }
  }
  const actualSet = new Set(owner.keys());
  const missing = [...expectedSet].filter((name) => !actualSet.has(name));
  const extra = [...actualSet].filter((name) => !expectedSet.has(name));
  assert.deepEqual(missing, [], `存在遗漏工具: ${missing.join(", ")}`);
  assert.deepEqual(extra, [], `存在多余工具: ${extra.join(", ")}`);
}

test("tool-profiles.json 五个集合互斥无重复且并集严格等于 mcp-server 全部 83 个工具", () => {
  const mcpTools = extractMcpToolNames();
  const mcpToolSet = new Set(mcpTools);
  assert.equal(mcpTools.length, 83, "mcp-server/src/index.ts 应注册 83 个工具");
  assert.equal(mcpToolSet.size, 83, "mcp-server 工具名不得重复");

  const config = loadToolProfileConfig(schemaPath);
  assert.equal(config.totalTools, 83);
  assert.equal(config.defaultProfile, "atomic");
  assert.equal(config.sets.cheatTools.length, 4);
  assert.equal(config.sets.hostOnlyLifecycleTools.length, 11);
  assert.equal(config.sets.atomicModelTools.length, 37);
  assert.equal(config.sets.computedModelTools.length, 20);
  assert.equal(config.sets.macroModelTools.length, 11);

  assertDisjointAndExactUnion(
    {
      cheatTools: config.sets.cheatTools,
      hostOnlyLifecycleTools: config.sets.hostOnlyLifecycleTools,
      atomicModelTools: config.sets.atomicModelTools,
      computedModelTools: config.sets.computedModelTools,
      macroModelTools: config.sets.macroModelTools,
    },
    mcpToolSet,
  );

  // 同时校验 categories 三分表口径（49 / 20 / 14）
  assert.equal(config.categories.atomic.length, 49);
  assert.equal(config.categories.computed.length, 20);
  assert.equal(config.categories.macro.length, 14);
  assertDisjointAndExactUnion(
    {
      "categories.atomic": config.categories.atomic,
      "categories.computed": config.categories.computed,
      "categories.macro": config.categories.macro,
    },
    mcpToolSet,
  );
});

test("累加式运行轨道边界与 capture_viewport 视觉开关严格生效", () => {
  const config = loadToolProfileConfig(schemaPath);

  const atomicNoVision = resolveProfileTools(config, "atomic", { enableVision: false });
  const atomicVision = resolveProfileTools(config, "atomic", { enableVision: true });
  const computedNoVision = resolveProfileTools(config, "computed", { enableVision: false });
  const computedVision = resolveProfileTools(config, "computed", { enableVision: true });
  const macroNoVision = resolveProfileTools(config, "macro", { enableVision: false });
  const macroVision = resolveProfileTools(config, "macro", { enableVision: true });

  assert.equal(atomicNoVision.length, 36);
  assert.equal(atomicVision.length, 37);
  assert.equal(computedNoVision.length, 56);
  assert.equal(computedVision.length, 57);
  assert.equal(macroNoVision.length, 67);
  assert.equal(macroVision.length, 68);

  assert.equal(atomicNoVision.includes("capture_viewport"), false);
  assert.equal(atomicVision.includes("capture_viewport"), true);
  assert.equal(computedNoVision.includes("capture_viewport"), false);
  assert.equal(computedVision.includes("capture_viewport"), true);
  assert.equal(macroNoVision.includes("capture_viewport"), false);
  assert.equal(macroVision.includes("capture_viewport"), true);

  // atomic 禁止 computed 与 macro 工具
  assert.equal(isToolAllowed(config, "atomic", "place_block"), true);
  assert.equal(isToolAllowed(config, "atomic", "get_game_state"), false);
  assert.equal(isToolAllowed(config, "atomic", "route_conveyor"), false);
  assert.equal(isToolAllowed(config, "atomic", "capture_viewport", { enableVision: false }), false);
  assert.equal(isToolAllowed(config, "atomic", "capture_viewport", { enableVision: true }), true);
  assert.equal(
    checkToolAccess(config, "atomic", "capture_viewport", { enableVision: false }).reasonCode,
    "VISION_DISABLED",
  );

  // computed 放行聚合推导但禁止 macro 工具
  assert.equal(isToolAllowed(config, "computed", "get_game_state"), true);
  assert.equal(isToolAllowed(config, "computed", "inspect_power_network"), true);
  assert.equal(isToolAllowed(config, "computed", "compute_production_demand"), true);
  assert.equal(isToolAllowed(config, "computed", "evaluate_drill_layouts"), true);
  assert.equal(isToolAllowed(config, "computed", "preflight_blueprint"), true);
  assert.equal(isToolAllowed(config, "computed", "analyze_logistics_route"), true);
  assert.equal(isToolAllowed(config, "computed", "predict_defense_wave"), true);
  assert.equal(isToolAllowed(config, "computed", "route_conveyor"), false);
  assert.equal(isToolAllowed(config, "computed", "batch_actions"), false);

  // macro 放行全部模型工具
  assert.equal(isToolAllowed(config, "macro", "route_conveyor"), true);
  assert.equal(isToolAllowed(config, "macro", "auto_mine_vein"), true);
  assert.equal(isToolAllowed(config, "macro", "batch_actions"), true);

  // 未知工具与空工具名一律拒绝
  assert.equal(isToolAllowed(config, "macro", "non_existent_tool"), false);
  assert.equal(checkToolAccess(config, "macro", "non_existent_tool").reasonCode, "OUT_OF_PROFILE");
  assert.equal(isToolAllowed(config, "macro", "   "), false);
  assert.equal(checkToolAccess(config, "macro", "   ").reasonCode, "INVALID_TOOL_NAME");

  // 轨道解析默认 atomic 且拒绝旧枚举 hybrid
  assert.equal(parseToolProfile(undefined), "atomic");
  assert.equal(parseToolProfile(""), "atomic");
  assert.equal(parseToolProfile("computed"), "computed");
  assert.throws(() => parseToolProfile("hybrid"), /INVALID_TOOL_PROFILE/);
});

test("hostOnlyLifecycleTools 永远拒绝且不受开关影响", () => {
  const config = loadToolProfileConfig(schemaPath);
  for (const profile of ["atomic", "computed", "macro"]) {
    for (const enableVision of [false, true]) {
      for (const allowCheatTools of [false, true]) {
        for (const toolName of config.sets.hostOnlyLifecycleTools) {
          const decision = checkToolAccess(config, profile, toolName, {
            enableVision,
            allowCheatTools,
          });
          assert.equal(decision.allowed, false, `${profile}/${toolName} 必须被拒绝`);
          assert.equal(decision.reasonCode, "HOST_ONLY_LIFECYCLE_TOOL");
        }
      }
    }
  }
});

test("四个 cheatTools 在 allowCheatTools=false 时一律硬拒", () => {
  const config = loadToolProfileConfig(schemaPath);
  const expectedCheats = ["set_god_mode", "god_skip_wave", "god_spawn_unit", "god_set_items"];
  assert.deepEqual([...config.sets.cheatTools].sort(), [...expectedCheats].sort());

  for (const profile of ["atomic", "computed", "macro"]) {
    for (const toolName of expectedCheats) {
      const decisionDefault = checkToolAccess(config, profile, toolName);
      assert.equal(decisionDefault.allowed, false);
      assert.equal(decisionDefault.reasonCode, "CHEAT_TOOL_FORBIDDEN");

      const decisionExplicit = checkToolAccess(config, profile, toolName, {
        enableVision: true,
        allowCheatTools: false,
      });
      assert.equal(decisionExplicit.allowed, false);
      assert.equal(decisionExplicit.reasonCode, "CHEAT_TOOL_FORBIDDEN");

      const allowedWhenExplicitTrue = checkToolAccess(config, profile, toolName, {
        allowCheatTools: true,
      });
      assert.equal(allowedWhenExplicitTrue.allowed, true);
    }
  }
});

test("normalizeMaxSteps 严格拒绝非正整数并接受合法正整数", () => {
  const invalidValues = [
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    "0",
    "-1",
    "1.5",
    "abc",
    "",
    "   ",
    "40abc",
    null,
    undefined,
    true,
  ];
  for (const bad of invalidValues) {
    assert.throws(
      () => normalizeMaxSteps(bad),
      /INVALID_MAX_STEPS/,
      `应拒绝非法值: ${String(bad)}`,
    );
  }

  assert.equal(normalizeMaxSteps("40"), 40);
  assert.equal(normalizeMaxSteps(1), 1);
  assert.equal(normalizeMaxSteps("1"), 1);
  assert.equal(normalizeMaxSteps(" 12 "), 12);
  assert.equal(normalizeMaxSteps(40), 40);
});

test("assertNoGodMode 检测顶层与嵌套 godMode=true 并放行 false 或缺省", () => {
  assert.throws(
    () => assertNoGodMode({ godMode: true }, "unit-test"),
    (err) => err instanceof GodModeViolationError && err.code === "GOD_MODE_CONTAMINATED",
  );
  assert.throws(
    () => assertNoGodMode({ status: { godMode: true } }, "get_status"),
    (err) => err instanceof GodModeViolationError && err.violationPath === "status.godMode",
  );
  assert.throws(
    () => assertNoGodMode({ result: { nested: [{ godMode: true }] } }, "nested"),
    (err) =>
      err instanceof GodModeViolationError && err.violationPath === "result.nested[0].godMode",
  );

  // 循环引用安全：不死循环或爆栈
  const cyclicSafe = { godMode: false };
  cyclicSafe.self = cyclicSafe;
  assert.doesNotThrow(() => assertNoGodMode(cyclicSafe, "cyclic-safe"));

  const cyclicBad = { nested: { godMode: true } };
  cyclicBad.self = cyclicBad;
  assert.throws(() => assertNoGodMode(cyclicBad, "cyclic-bad"), /GOD_MODE_CONTAMINATED/);

  // 正常载荷放行
  assert.doesNotThrow(() => assertNoGodMode({ godMode: false }, "safe"));
  assert.doesNotThrow(() => assertNoGodMode({ status: { godMode: false } }, "safe"));
  assert.doesNotThrow(() => assertNoGodMode({}, "empty"));
  assert.doesNotThrow(() => assertNoGodMode(null, "null"));
  assert.doesNotThrow(() => assertNoGodMode(undefined, "undefined"));
  assert.doesNotThrow(() => assertNoGodMode("godMode: true", "plain-text"));
});

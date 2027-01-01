import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { openBuild, probe, readJson, repo, sha } from "../src/build.mjs";

const temp = mkdtempSync(join(tmpdir(), "lab-build-"));
const home = join(temp, "数据 A");
const installed = resolve(process.env.INDUSTRIAL_LAB_DEPS ?? join(repo, "mcp-server", "node_modules"));
const deps = join(temp, "已安装依赖");
const external = join(temp, "联接目标");
const core = "@mindustrymcp/planning-core";
const cli = join(repo, "industrial-lab", "src", "cli.mjs");
const link = (source, dest) => symlinkSync(source, dest, process.platform === "win32" ? "junction" : "dir");
let a;

function command(args, status = 0, root = home, dependency = deps) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", windowsHide: true, cwd: temp,
    env: { ...process.env, INDUSTRIAL_LAB_HOME: root, INDUSTRIAL_LAB_DEPS: dependency } });
  assert.equal(result.status, status, result.stderr + result.stdout);
  return JSON.parse((status === 2 ? result.stderr : result.stdout).trim().split(/\r?\n/).at(-1));
}

before(() => {
  // 只对本测试自建的目标做联接、替换与破坏。真实安装目录始终只读。
  for (const name of ["typescript", "zod", "@types/node", "undici-types"]) {
    cpSync(join(installed, name), join(deps, name), { recursive: true });
  }
  cpSync(join(repo, "planning-core"), external, { recursive: true, filter: p => !p.endsWith("test") });
  mkdirSync(join(deps, "@mindustrymcp"));
  link(external, join(deps, core));
  const prepared = command(["prepare", "--deps", deps], 0, home, join(temp, "空目录"));
  assert.match(prepared.build, /^[a-f0-9]{64}$/);
  a = openBuild(home, prepared.build);
});
after(() => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

test("隔离编译由锁文件约束，实测 ESM 入口、真实依赖和实验室代码均在同一份 A 中", () => {
  const m = a.manifest;
  assert.equal(m.versions.typescript, readJson(join(installed, "typescript/package.json")).version);
  assert.ok(m.compiler && m.config && m.typeInputs && m.sources["src/planning/industrialRoutes.ts"]);
  for (const name of ["industrial-lab/package.json", "industrial-lab/fixtures/smoke.json", "mcp-server/package.json",
    "mcp-server/node_modules/zod/package.json", "mcp-server/node_modules/zod/LICENSE",
    "mcp-server/node_modules/" + core + "/src/index.js", "mcp-server/node_modules/" + core + "/package.json",
    ...["cli", "runner", "build", "worker", "adapter", "verify", "scenario", "report"].map(n => "industrial-lab/src/" + n + ".mjs")]) {
    assert.ok(m.files[name], name);
  }
  assert.ok(m.graph.includes("mcp-server/dist/planning/industrialDemand.js -> mcp-server/node_modules/" + core + "/src/index.js"));
  assert.ok(m.graph.some(p => p.includes("industrialPower.js -> mcp-server/node_modules/zod/index.js")));
  assert.ok(m.graph.some(p => p.includes("zod/v3/") && p.endsWith(".js")));
  assert.equal(JSON.stringify(m).includes(temp), false);
  assert.equal(Object.keys(m.files).some(p => /(?:^|\/)(?:typescript|@types|test|\.local|runtime|index\.ts)(?:\/|$)/.test(p)), false);
  assert.equal(existsSync(join(a.root, "mcp-server/dist/index.js")), false);
  for (const relative of readdirSync(a.root, { recursive: true })) {
    const stat = lstatSync(join(a.root, relative));
    assert.equal(stat.isSymbolicLink(), false);
    if (stat.isFile()) assert.equal(stat.nlink, 1);
  }
});

test("无构建、未选版本、参数不合法均返回 2，不开批次也不隐式准备", () => {
  const unknown = join(temp, "未准备");
  for (const args of [["verify", "--suite", "smoke"], ["verify", "--suite", "smoke", "--build", a.id],
    ["verify", "--suite", "full"], ["verify", "--suite", "smoke", "--suite", "smoke"],
    ["replay", "--case", "copper-positive", "--batch", "../outside"], ["prepare", "--foo", "bar"]]) {
    command(args, 2, unknown);
  }
  assert.equal(existsSync(join(unknown, "batches")), false);
  assert.equal(existsSync(join(unknown, "builds")), false);
  command(["verify", "--suite", "smoke"], 2);
});

test("同内容去重、明确选择与跨批次共用，替换联接外部目标不影响已冻结的 A", () => {
  const same = command(["prepare", "--select"]);
  assert.equal(same.build, a.id);
  assert.deepEqual(readdirSync(join(home, "builds")), [a.id]);
  const index = join(external, "src/index.js");
  const original = readFileSync(index);
  try {
    writeFileSync(index, 'throw new Error("不得加载外部替身");');
    const first = command(["verify", "--suite", "smoke"]);
    const second = command(["verify", "--suite", "smoke", "--build", a.id]);
    assert.equal(first.build, a.id);
    assert.equal(second.hits, 4);
    assert.notEqual(first.batch, second.batch);
    assert.match(command(["prepare"], 2).message, /planning-core.*不一致/);
    assert.equal(readJson(join(home, "selected.json")).id, a.id);
    assert.ok(existsSync(first.report) && existsSync(second.report));
    openBuild(home, a.id);
  } finally { writeFileSync(index, original); }
});

test("缺依赖、版本与编译故障均有明确诊断且不登记半成品", () => {
  const error = command(["prepare", "--deps", join(temp, "缺失")], 2);
  for (const name of ["typescript", "zod", core, "隔离编译", "正式 L2"]) assert.ok(error.message.includes(name));
  const path = join(deps, "zod/package.json");
  const original = readFileSync(path);
  try {
    writeFileSync(path, JSON.stringify({ ...readJson(path), version: "0.0.0" }));
    assert.match(command(["prepare"], 2).message, /zod.*版本/);
  } finally { writeFileSync(path, original); }
  const tsc = join(deps, "typescript/bin/tsc");
  const contents = readFileSync(tsc);
  try {
    writeFileSync(tsc, 'console.error("isolated compiler error"); process.exitCode = 9;');
    assert.match(command(["prepare"], 2).message, /隔离编译失败.*isolated compiler error/);
  } finally { writeFileSync(tsc, contents); }
  assert.deepEqual(readdirSync(join(home, "builds")), [a.id]);
  openBuild(home, a.id);
});

function shadow(tag) {
  const root = join(temp, tag);
  const image = join(root, "builds", a.id);
  cpSync(a.root, image, { recursive: true });
  return { root, image };
}

test("矿区快照随 Bridge 客户端隔离编译并冻结，缺少该模块时禁止回退", () => {
  const { sources, files, graph } = a.manifest;
  const source = "src/planning/miningSnapshot.ts";
  const module = "mcp-server/dist/planning/miningSnapshot.js";
  assert.equal(sources[source], sha(readFileSync(join(repo, "mcp-server", source))));
  assert.equal(files[module], sha(readFileSync(join(a.root, module))));
  assert.ok(graph.includes("mcp-server/dist/planning/bridgePlanningClient.js -> " + module));
  assert.equal(existsSync(join(a.root, "mcp-server", source)), false);
  for (const name of ["miningObjectives", "industrialEvaluator", "industrialSolver"]) {
    assert.equal(sources["src/planning/" + name + ".ts"], undefined);
    assert.equal(files["mcp-server/dist/planning/" + name + ".js"], undefined);
  }

  const { root, image } = shadow("missing-mining-snapshot");
  rmSync(join(image, module));
  const error = command(["verify", "--suite", "smoke", "--build", a.id], 2, root);
  assert.ok(error.message.includes(module), error.message);
  assert.equal(existsSync(join(root, "batches")), false);
});

test("独立副本缺模块、依赖变质、样本变版或构建清单损坏时拒绝加载，禁止回退", () => {
  for (const [i, file] of ["mcp-server/dist/planning/industrialPower.js", "mcp-server/node_modules/zod/index.js",
    "industrial-lab/fixtures/copper.json", "manifest.json", "industrial-lab/src/verify.mjs"].entries()) {
    const { root, image } = shadow("broken-" + i);
    const path = join(image, file);
    if (i === 0) rmSync(path);
    else if (i === 2 || i === 3) writeFileSync(path, JSON.stringify({ ...readJson(path), schemaVersion: 2 }));
    else appendFileSync(path, "\nthrow new Error('不可执行');");
    const error = command(["verify", "--suite", "smoke", "--build", a.id], 2, root);
    assert.ok(error.message.includes(i === 3 ? "构建清单" : file), error.message);
    assert.equal(existsSync(join(root, "batches")), false);
  }
});

test("同内容的外部目录联接、硬链接及上级 node_modules 回落都被独立拦截", async () => {
  const { root, image } = shadow("link");
  const packagePath = join(image, "mcp-server/node_modules", core);
  const outside = join(root, "outside");
  renameSync(packagePath, outside);
  link(outside, packagePath);
  assert.match(command(["verify", "--suite", "smoke", "--build", a.id], 2, root).message, /外链/);
  const hard = shadow("hard");
  linkSync(join(hard.image, "industrial-lab/src/runner.mjs"), join(hard.root, "link.mjs"));
  assert.throws(() => openBuild(hard.root, a.id), /硬链接/);
  const fallback = shadow("fallback");
  mkdirSync(join(fallback.root, "node_modules"));
  renameSync(join(fallback.image, "mcp-server/node_modules/zod"), join(fallback.root, "node_modules/zod"));
  await assert.rejects(probe(fallback.image, false), /越过冻结副本/);
  openBuild(home, a.id);
});

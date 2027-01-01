import { createHash, randomBytes } from "node:crypto";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import * as nodeModule from "node:module";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const lab = resolve(fileURLToPath(new URL("../", import.meta.url)));
export const repo = dirname(lab);
export const sha = bytes => createHash("sha256").update(bytes).digest("hex");
export const canonical = value => JSON.stringify(value, (_, v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]));
});
export const digest = value => sha(canonical(value));
export const readJson = file => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
export const json = value => JSON.stringify(value, null, 2) + "\n";
export const nonce = () => randomBytes(12).toString("hex");
export const childEnv = () => ({ ...process.env, NODE_OPTIONS: "", NODE_PATH: "", NODE_COMPILE_CACHE: "" });
const local = (base, file) => relative(base, file).split(sep).join("/");

export function requireFact(condition, message) {
  if (!condition) throw new Error(message);
}

export function within(base, path) {
  const part = relative(base, path);
  return !isAbsolute(part) && part !== ".." && !part.startsWith(".." + sep);
}

export function regular(path, directory = false) {
  const stat = lstatSync(path);
  requireFact(!stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1),
    "拒绝外链、硬链接或异常文件类型 " + path);
  return path;
}

export function dataHome() {
  const root = resolve(process.env.INDUSTRIAL_LAB_HOME || join(process.env.LOCALAPPDATA ||
    process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "MindustryMCP", "industrial-lab"));
  let ancestor = root;
  while (!existsSync(ancestor)) {
    const parent = dirname(ancestor);
    requireFact(ancestor !== parent, "数据目录所在的卷不可用");
    ancestor = parent;
  }
  const target = resolve(realpathSync(ancestor), relative(ancestor, root));
  requireFact(!within(realpathSync(repo), target), "实验数据目录必须在工作区外");
  mkdirSync(target, { recursive: true });
  return realpathSync(target);
}

export function subdir(root, name) {
  const path = join(root, name);
  if (!existsSync(path)) mkdirSync(path, { recursive: true });
  return regular(path, true);
}

export function atomicJson(file, value) {
  const temp = file + "." + nonce() + ".tmp";
  try {
    writeFileSync(temp, json(value), { flag: "wx" });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

function files(dir, base = dir) {
  const result = {};
  regular(dir, true);
  for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, item.name);
    if (item.isDirectory()) Object.assign(result, files(path, base));
    else result[local(base, path)] = sha(readFileSync(regular(path)));
  }
  return result;
}

const entries = {
  bridgePlanningClient: ["BridgePlanningClient", "replayIndustrialSnapshot"],
  industrialDemand: ["computeIndustrialDemand", "assessIndustrialSupply", "assessIndustrialDeliveries"],
  industrialPower: ["assessIndustrialPower"],
  industrialRoutes: ["checkIndustrialRouteSet", "evaluateIndustrialRoute"],
  spatialCandidates: ["industrialFootprint", "footprintCells"],
  knowledgeProjection: ["projectIndustrialRecipe"],
  solver: ["solveFixture", "runThreeLayerBenchmark"],
};

export async function loadOfficial(root) {
  const modules = {};
  for (const [name, exports] of Object.entries(entries)) {
    const file = join(root, "mcp-server", "dist", "planning", name + ".js");
    const api = await import(pathToFileURL(file).href);
    for (const key of exports) {
      requireFact(typeof api[key] === "function", `正式模块 ${name} 缺少导出 ${key}`);
      modules[key] = api[key];
    }
  }
  return modules;
}

// 在 Node 按实际导入方完成解析后、执行模块前拦截回落。入口和传递依赖都记录相对路径。
export function guardImports(root, allow) {
  const graph = new Set();
  const base = realpathSync(root);
  requireFact(typeof nodeModule.registerHooks === "function", "模块核验需要 Node.js 22.15+ 或 23.5+");
  const hook = nodeModule.registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      if (nodeModule.isBuiltin(result.url)) return result;
      requireFact(result.url.startsWith("file:"), "仅允许本地模块");
      const path = fileURLToPath(result.url);
      const name = local(base, path);
      requireFact(within(base, realpathSync(regular(path))) && (!allow || Object.hasOwn(allow, name)),
        "模块解析越过冻结副本 " + name);
      const parent = context.parentURL?.startsWith("file:") ? fileURLToPath(context.parentURL) : null;
      const from = parent && within(base, parent) ? local(base, parent) : "entry";
      graph.add(from + " -> " + name);
      return result;
    },
    load(url, context, next) {
      if (nodeModule.isBuiltin(url)) return next(url, context);
      const path = fileURLToPath(url);
      const name = local(base, path);
      requireFact(within(base, realpathSync(regular(path))) &&
        (!allow || allow[name] === sha(readFileSync(path))), "载入内容不属于已核验副本 " + name);
      return next(url, context);
    },
  });
  return { paths: () => [...graph].sort(), close: () => hook.deregister() };
}

function copy(source, destination) {
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(regular(source), destination);
}

const core = "@mindustrymcp/planning-core";
const tools = ["typescript", "@types/node", "undici-types"];
const sourceNames = ["bridgeClient", "cmp/productionDemand",
  ...[...Object.keys(entries), "contracts", "industrialContracts", "miningEvaluator", "miningSnapshot",
    "logisticsCandidates"].map(name => "planning/" + name)];

function dependencyRoots(deps, lock) {
  const roots = {};
  const problems = [];
  for (const name of [...tools, core, "zod"]) {
    try {
      const path = realpathSync(join(deps, name));
      const meta = readJson(regular(join(path, "package.json")));
      const locked = lock.packages["node_modules/" + name];
      requireFact(meta.name === name && meta.version && (name === core
        ? locked.link && locked.resolved === "../planning-core"
        : locked.version === meta.version), "名称、版本或锁文件不匹配");
      if (name === core) {
        for (const file of ["package.json", "src/index.js", "src/index.d.ts"]) {
          requireFact(readFileSync(regular(join(path, file))).equals(readFileSync(join(repo, "planning-core", file))),
            "联接目标与当前分支 planning-core 不一致 " + file);
        }
      }
      roots[name] = { path, version: meta.version };
    } catch (error) {
      problems.push(`${name}（${tools.includes(name) ? "隔离编译" : "正式 L2 计算"}）${error.message}`);
    }
  }
  requireFact(!problems.length, "依赖缺失或不匹配，请指定已安装的 node_modules。不会自动安装。\n" + problems.join("\n"));
  return roots;
}

// 编译目录只含 L2 入口和它们的源码闭包。声明、编译器及未使用的 JS 不随复跑副本发布。
function stageSources(work, roots) {
  const server = join(repo, "mcp-server");
  for (const name of ["tsconfig.json", "package.json", ...sourceNames.map(n => "src/" + n + ".ts")]) {
    copy(join(server, name), join(work, name));
  }
  const sources = files(work);
  const installed = join(work, "node_modules");
  for (const name of [core, "zod", "@types/node", "undici-types"]) {
    const src = roots[name].path;
    const dest = join(installed, name);
    function stage(dir) {
      for (const entry of readdirSync(regular(dir, true), { withFileTypes: true })) {
        const path = join(dir, entry.name);
        const key = local(src, path);
        if (entry.isDirectory()) {
          if (name === core && key !== "src") continue;
          if (name === "zod" && !/^v3(\/|$)/.test(key)) continue;
          stage(path);
        } else if (/^(package\.json|LICENSE)$|\.d\.(m|c)?ts$|\.js$/.test(key)) {
          copy(path, join(dest, key));
        }
      }
    }
    stage(src);
  }
  return sources;
}

function compile(work, roots) {
  const dir = roots.typescript.path;
  const compiler = regular(join(dir, "bin", "tsc"));
  const task = spawnSync(process.execPath, [compiler, "--project", join(work, "tsconfig.json"),
    "--outDir", join(work, "dist"), "--noEmitOnError", "--pretty", "false", "--listFiles"], {
    cwd: work, env: childEnv(), windowsHide: true, encoding: "utf8", maxBuffer: 4 * 1024 * 1024,
  });
  requireFact(task.status === 0, "TypeScript 隔离编译失败 " + (task.error?.message || task.stderr || task.stdout?.slice(0, 2200)));
  const inputs = task.stdout.trim().split(/\r?\n/).map(p => realpathSync(p));
  requireFact(inputs.some(p => within(join(work, "src"), p)) &&
    inputs.every(p => within(work, p) || within(join(dir, "lib"), p)), "编译解析回落到了外部依赖");
  return digest(inputs.map(p => [within(work, p) ? local(work, p) : "typescript/" + local(dir, p), sha(readFileSync(p))]).sort());
}

const requiredExports = {
  cli: "frozenMain", build: "openBuild", adapter: "evaluate", worker: null,
  runner: "runBatch", scenario: "normalize", report: "markdown", verify: "verifyPair",
};

function stageLab(dest, extra) {
  copy(join(lab, "package.json"), join(dest, "package.json"));
  // 入口显式列出受信内容，防止同目录的私人样本或临时脚本随构建打包。
  const names = [...Object.keys(requiredExports).map(n => "src/" + n + ".mjs"),
    "fixtures/copper.json", "fixtures/silicon.json", "fixtures/smoke.json", ...extra];
  for (const name of names) {
    requireFact(/^(src\/[a-z][\w-]*\.mjs|fixtures\/[a-z][\w-]*\.json)$/.test(name), "不支持的构建文件名");
    copy(join(lab, name), join(dest, name));
  }
  const meta = readJson(join(dest, "package.json"));
  requireFact(meta.type === "module" && meta.version, "实验室包版本或 ESM 声明缺失");
  return meta.version;
}

// 仅 prepare 调用。子进程先通过可信加载器限制路径，再从隔离目录按 ESM 实际导入。
export async function probe(root, includeLab) {
  const guard = guardImports(root);
  try {
    const api = await loadOfficial(root);
    requireFact(typeof api.BridgePlanningClient.prototype.getIndustrialSnapshot === "function", "缺少工业快照入口");
    if (includeLab) {
      for (const [name, key] of Object.entries(requiredExports)) {
        const mod = await import(pathToFileURL(join(root, "industrial-lab", "src", name + ".mjs")).href);
        requireFact(!key || typeof mod[key] === "function", "冻结入口缺失 " + name + "." + key);
        if (name === "verify") mod.smokeSuite();
      }
    }
    const graph = guard.paths();
    for (const name of [core + "/src/index.js", "zod/index.js"]) {
      requireFact(graph.some(p => p.endsWith(" -> mcp-server/node_modules/" + name)), "运行时缺少依赖入口 " + name);
    }
    return graph;
  } finally {
    guard.close();
  }
}

function probeChild(root, includeLab) {
  const script = "const {probe}=await import(process.argv[1]);" +
    "process.stdout.write(JSON.stringify(await probe(process.argv[2],process.argv[3]==='lab')))";
  const task = spawnSync(process.execPath, ["--input-type=module", "-e", script, import.meta.url, root,
    includeLab ? "lab" : "server"], { cwd: root, env: childEnv(), windowsHide: true, encoding: "utf8" });
  requireFact(task.status === 0, "独立进程加载验证失败 " + (task.error?.message || task.stderr));
  return JSON.parse(task.stdout);
}

function freezeServer(stage, image) {
  const graph = probeChild(stage, false);
  const paths = new Set(graph.map(row => row.split(" -> ")[1]));
  paths.add("mcp-server/package.json");
  for (const name of [core, "zod"]) {
    const prefix = "mcp-server/node_modules/" + name;
    paths.add(prefix + "/package.json");
    if (existsSync(join(stage, prefix, "LICENSE"))) paths.add(prefix + "/LICENSE");
  }
  for (const path of paths) copy(join(stage, path), join(image, path));
  return graph;
}

export function prepare(home, deps = process.env.INDUSTRIAL_LAB_DEPS || join(repo, "mcp-server", "node_modules"), extra = []) {
  const lock = join(repo, "mcp-server", "package-lock.json");
  const roots = dependencyRoots(resolve(deps), readJson(lock));
  const builds = subdir(home, "builds");
  const temp = mkdtempSync(join(builds, ".prepare-"));
  try {
    const stage = join(temp, "compiler");
    const work = join(stage, "mcp-server");
    const sources = stageSources(work, roots);
    const typeInputs = compile(work, roots);
    const image = join(temp, "image");
    const resolution = freezeServer(stage, image);
    const labVersion = stageLab(join(image, "industrial-lab"), extra);
    const server = readJson(join(image, "mcp-server", "package.json"));
    requireFact(server.type === "module" && server.version, "缺少生产包版本或 ESM 声明");
    const hashes = files(image);
    const graph = probeChild(image, true);
    requireFact(resolution.every(row => graph.includes(row)) && digest(files(image)) === digest(hashes),
      "发布前解析路径或副本内容发生变化");
    const select = prefix => digest(Object.entries(hashes).filter(([key]) => key.startsWith(prefix)).sort());
    const manifest = {
      schemaVersion: 1, labVersion, serverVersion: server.version,
      source: { package: "mcp-server", content: digest(sources), core: hashes["mcp-server/node_modules/" + core + "/src/index.js"] },
      sources, config: sources["tsconfig.json"], compilerOptions: readJson(join(work, "tsconfig.json")).compilerOptions,
      lock: sha(readFileSync(lock)), typeInputs,
      compiler: sha(readFileSync(join(roots.typescript.path, "lib", "_tsc.js"))),
      versions: Object.fromEntries(Object.entries(roots).map(([k, v]) => [k, v.version])),
      algorithm: select("mcp-server/dist/"), dependencies: select("mcp-server/node_modules/"),
      tool: select("industrial-lab/src/"), fixtures: select("industrial-lab/fixtures/"),
      graph, files: hashes,
    };
    const id = digest(manifest);
    atomicJson(join(image, "manifest.json"), manifest);
    const dest = join(builds, id);
    if (!existsSync(dest)) {
      try { renameSync(image, dest); }
      catch (error) { if (!existsSync(dest)) throw error; }
    }
    return openBuild(home, id);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

export function openBuild(home, id) {
  requireFact(typeof id === "string" && /^[0-9a-f]{64}$/.test(id), "请用 --build 指定已登记的构建 ID");
  const root = join(regular(join(home, "builds"), true), id);
  requireFact(existsSync(root), "找不到原构建 " + id);
  regular(root, true);
  const manifest = readJson(regular(join(root, "manifest.json")));
  requireFact(manifest.schemaVersion === 1 && digest(manifest) === id, "构建清单版本或内容摘要不匹配 " + id);
  const current = files(root);
  delete current["manifest.json"];
  for (const key of new Set([...Object.keys(manifest.files), ...Object.keys(current)])) {
    requireFact(current[key] === manifest.files[key], "冻结模块、样本或依赖摘要不匹配 " + key);
  }
  return { root, id, manifest };
}

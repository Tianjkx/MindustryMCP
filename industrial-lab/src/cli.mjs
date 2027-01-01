import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  atomicJson, dataHome, digest, guardImports, json, loadOfficial, openBuild, prepare,
  readJson, regular, repo, requireFact, within,
} from "./build.mjs";

const commands = {
  prepare: ["deps?", "select?"],
  verify: ["suite", "build?", "baseline?", "thresholds?"],
  resume: ["batch"],
  export: ["suite", "case", "out", "build?", "full?"],
  run: ["input", "build?"],
  replay: ["batch", "case"],
  report: ["batch", "out"],
  cancel: ["batch"],
};
const log = event => console.log(JSON.stringify(event));

function parse([action, ...args]) {
  requireFact(Object.hasOwn(commands, action), "可用命令 " + Object.keys(commands).join("、"));
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i].slice(2);
    requireFact(args[i].startsWith("--") && !Object.hasOwn(opts, key) &&
      commands[action].some(k => k.replace("?", "") === key), "未知或重复参数 " + args[i]);
    if (["select", "full"].includes(key)) opts[key] = true;
    else {
      const value = args[++i];
      requireFact(value && !value.startsWith("--"), "缺少参数值 --" + key);
      opts[key] = value;
    }
  }
  for (const key of commands[action]) {
    if (!key.endsWith("?")) requireFact(opts[key], "缺少 --" + key);
  }
  if (opts.suite) requireFact(opts.suite === "smoke" || (action === "verify" && opts.suite === "full"), "套件不支持");
  return { action, opts };
}

function outputPath(home, out) {
  const path = resolve(out);
  const dest = join(realpathSync(dirname(path)), basename(path));
  requireFact(!within(realpathSync(repo), dest) && !["builds", "batches", "selected.json"].some(key => within(join(home, key), dest)),
    "禁止写回工作区、内置样本或已保存实验");
  requireFact(!existsSync(dest), "拒绝覆盖已有文件");
  return dest;
}

// 当前入口只选择已登记的构建。复跑、导入和摘要再生均在所选版本内执行。
export async function frozenMain(home, build, action, opts) {
  if (action === "report") {
    const { loadBatch, markdown } = await import("./report.mjs");
    const { dir, manifest, state } = loadBatch(home, opts.batch);
    requireFact(manifest.build.id === build.id && state.status !== "running", "批次未完成或构建不匹配");
    writeFileSync(opts.out, markdown(dir, manifest, state), { flag: "wx" });
    log({ event: "report", build: build.id, batch: opts.batch, out: opts.out });
    return 0;
  }
  const { smokeSuite, fullSuite } = await import("./verify.mjs");
  if (action === "export") {
    const { documentFor, fullDocument, templateFor } = await import("./scenario.mjs");
    const item = smokeSuite().tasks.find(t => t.id === opts.case);
    requireFact(item, "套件无此题号");
    const t = templateFor(item.document.template.id);
    const doc = opts.full ? await fullDocument(await loadOfficial(build.root), t, item.id) :
      documentFor(t, item.id, item.id.endsWith("-positive"));
    writeFileSync(opts.out, json(doc), { flag: "wx" });
    log({ event: "export", build: build.id, id: item.id, out: opts.out, kind: doc.kind, instructions: doc.instructions });
    return 0;
  }
  const { runBatch, replayPlan, resumeBatch, attachBaseline } = await import("./runner.mjs");
  const { replayCommand } = await import("./report.mjs");
  let plan;
  const controls = { emit(event) {
    if (event.event === "case") event.replay = replayCommand(event.batch, event.id);
    log(event);
  } };
  if (action === "resume") return (await resumeBatch(home, build, opts.batch, controls)).exitCode;
  if (action === "verify") {
    plan = opts.suite === "full" ? fullSuite(opts.fixtureRoot) : smokeSuite();
    if (opts.baseline) attachBaseline(home, plan, opts.baseline, JSON.parse(opts.thresholds ?? "{}"));
    else requireFact(!opts.thresholds, "阈值需指定基线批次");
  }
  else if (action === "replay") plan = replayPlan(home, opts.batch, opts.case);
  else {
    const file = resolve(opts.input);
    requireFact(statSync(file).isFile() && statSync(file).size <= 16 * 1024 * 1024, "需要不超过 16 MiB 的本地 JSON 文件");
    const raw = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const task = { id: "custom", document: null, expected: null };
    try { task.document = JSON.parse(raw); }
    catch { task.raw = raw; }
    if (task.document?.schemaVersion !== undefined) {
      requireFact(task.document.schemaVersion === 1, "导入文件版本不支持");
    }
    if (typeof task.document?.caseId === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(task.document.caseId)) {
      task.id = task.document.caseId;
    }
    plan = { suite: "custom", version: "1.0", digest: digest(raw), config: {
      seed: 0, budget: 0, mode: "fixed_candidate", toolProfile: "computed", unit: "item/s", evaluation: "meet_target_balanced_v2",
    }, tasks: [task] };
  }
  const result = await runBatch(home, build, plan, controls);
  return result.exitCode;
}

async function main() {
  const { action, opts } = parse(process.argv.slice(2));
  const home = dataHome();
  const selected = join(home, "selected.json");
  if (action === "prepare") {
    const build = prepare(home, opts.deps, [
      "src/m1.mjs", "src/batch.mjs", "src/regression.mjs",
      "fixtures/lead.json", "fixtures/graphite.json", "fixtures/full.json",
    ]);
    if (opts.select) atomicJson(selected, { id: build.id });
    log({ event: "prepared", build: build.id, selected: !!opts.select, versions: build.manifest.versions });
    return 0;
  }
  if (action === "cancel") {
    const { cancelBatch } = await import("./runner.mjs");
    log(await cancelBatch(home, opts.batch));
    return 0;
  }
  if (opts.out) opts.out = outputPath(home, opts.out);
  let id = opts.build;
  if (opts.batch) {
    requireFact(/^[a-f0-9]{24}$/.test(opts.batch), "批次 ID 无效");
    const dir = regular(join(regular(join(home, "batches"), true), opts.batch), true);
    const manifest = readJson(regular(join(dir, "manifest.json")));
    const state = readJson(regular(join(dir, "state.json")));
    requireFact(manifest.batch === opts.batch && state.batch === opts.batch && state.manifestDigest === digest(manifest),
      "原批次清单或构建引用不匹配");
    id = manifest.build.id;
  } else if (!id && existsSync(selected)) id = readJson(regular(selected)).id;
  const build = openBuild(home, id);
  if (opts.suite === "full" || action === "resume" || opts.baseline || opts.thresholds) {
    requireFact(build.manifest.files["industrial-lab/src/batch.mjs"], "首批构建不支持此操作");
  }
  if (opts.suite === "full") opts.fixtureRoot = join(repo, "mcp-server/test/fixtures/l2-m1");
  const guard = guardImports(build.root, build.manifest.files);
  try {
    const entry = pathToFileURL(join(build.root, "industrial-lab", "src", "cli.mjs"));
    const { frozenMain: run } = await import(entry.href);
    return await run(home, build, action, opts);
  } finally {
    guard.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) {
    console.error(JSON.stringify({ event: "error", message: error.message, exitCode: 2 }));
    process.exitCode = 2;
  }
}

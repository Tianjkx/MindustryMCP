import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { digest, openBuild, readJson, repo, sha } from "../src/build.mjs";
import { attemptName, loadBatch, markdown } from "../src/report.mjs";
import { runBatch } from "../src/runner.mjs";
import { smokeSuite } from "../src/verify.mjs";

const temp = mkdtempSync(join(tmpdir(), "lab-replay-"));
const home = join(temp, "实验 数据");
const deps = resolve(process.env.INDUSTRIAL_LAB_DEPS ?? join(repo, "mcp-server/node_modules"));
const cli = join(repo, "industrial-lab/src/cli.mjs");
const env = { ...process.env, INDUSTRIAL_LAB_HOME: home, INDUSTRIAL_LAB_DEPS: deps };
const changed = join(temp, "版本 B");
const bCli = join(changed, "industrial-lab/src/cli.mjs");
const fileHash = path => sha(readFileSync(path));
const put = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2));
const fromReport = (report, i = 0) => readJson(attemptName(dirname(report), i));
let a, b, original;

function command(args, exitCode = 0, entry = cli, options = {}) {
  const p = spawnSync(process.execPath, [entry, ...args], { cwd: temp, windowsHide: true, encoding: "utf8",
    env: { ...env, ...options } });
  assert.equal(p.status, exitCode, p.stdout + p.stderr);
  const events = (exitCode === 2 ? p.stderr : p.stdout).trim().split(/\r?\n/).map(line => JSON.parse(line));
  return { ...events.at(-1), events };
}

before(() => {
  a = command(["prepare"]).build;
  original = command(["verify", "--suite", "smoke", "--build", a]);
  // 用同分支的最小源码副本模拟升级。故障和同步点只注入这份未编译的测试副本，绝不改动 A 或真实依赖。
  const image = openBuild(home, a);
  const files = [...Object.keys(image.manifest.files).filter(p => p.startsWith("industrial-lab/")),
    ...Object.keys(image.manifest.sources).map(p => "mcp-server/" + p), "mcp-server/package-lock.json",
    "planning-core/package.json", "planning-core/src/index.js", "planning-core/src/index.d.ts"];
  for (const file of files) cpSync(join(repo, file), join(changed, file));
  const p = join(changed, "industrial-lab/fixtures/smoke.json");
  const suite = readJson(p);
  suite.cases[1].expected.routes["copper-core"].gap = 0;
  put(p, suite);
  const base = dirname(bCli);
  for (const name of ["runner", "verify", "report"]) appendFileSync(join(base, name + ".mjs"), "\n// 独立测试版本 B\n");
  const worker = join(base, "worker.mjs");
  const updated = readFileSync(worker, "utf8").replace('if (message.type === "cancel") process.exit(3);',
    'if (message.type === "cancel") { if (process.env.LAB_SYNC === "timeout") return; process.exit(3); }')
    .replace("const call = await execute(message);", `
      if (process.env.LAB_SYNC && message.scenario.input.request.requestId === "copper" &&
          message.scenario.input.routes[0].layout.placements.length === 9) {
        const {writeFileSync} = await import("node:fs");
        const {join} = await import("node:path");
        writeFileSync(join(message.home, "ready-" + process.env.LAB_SYNC), String(process.pid));
        await new Promise(() => {});
      }
      const call = await execute(message);
      const copper = message.scenario.input.request.requestId === "copper";
      if (process.env.LAB_FAULTS && copper && message.route === "adapter") delete call.result.checks;
      if (process.env.LAB_FAULTS && !copper) {
        if (message.scenario.input.upstream[0] === 0.5) call.result.powerEvidence = null;
        else call.result.power.status = call.result.checks.inputs = "met";
      }
      if (process.env.LAB_CRASH && !copper && message.scenario.input.upstream[0] === 0.5) process.exit(9);`);
  writeFileSync(worker, updated);
  b = command(["prepare", "--select"], 0, bCli).build;
  assert.notEqual(a, b);
  // 若旧版复跑经过当前工作区的任一业务模块，就会直接报错。
  for (const name of ["runner", "verify", "report"]) {
    writeFileSync(join(base, name + ".mjs"), 'throw new Error("禁止读取当前业务模块");');
  }
});
after(() => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

test("真实 smoke 按题计数，八次调用互相独立，保留两路路径、原值、预期、开销和工程结果", () => {
  assert.deepEqual([original.total, original.executed, original.hits, original.exceptions, original.unrun], [4, 4, 4, 0, 0]);
  assert.deepEqual([original.inputsMet, original.deliveriesMet], [2, 1]);
  const events = original.events.filter(e => e.event === "case");
  assert.equal(events.length, 4);
  const { manifest, state } = loadBatch(home, original.batch);
  assert.equal(manifest.build.id, a);
  assert.equal(manifest.tasks.length, 4);
  assert.equal(state.status, "completed");
  for (const [i, event] of events.entries()) {
    const r = fromReport(original.report, i);
    assert.ok(event.replay.endsWith("--batch " + original.batch + " --case " + r.id));
    assert.equal(r.hit, true);
    assert.equal(r.calls.direct.inputDigest, r.scenario.inputDigest);
    assert.equal(r.calls.adapter.scenarioDigest, r.calls.direct.scenarioDigest);
    assert.notEqual(r.calls.direct.pid, r.calls.adapter.pid);
    assert.deepEqual(r.calls.direct.result, r.calls.adapter.result);
    assert.deepEqual(r.expected, manifest.tasks[i].expected);
    assert.ok(r.verificationMs >= 0);
    for (const [route, call] of Object.entries(r.calls)) {
      assert.equal(call.code, 0);
      assert.equal(call.build, a);
      assert.ok(call.elapsedMs > 0);
      assert.ok(call.graph.some(p => p.endsWith(" -> mcp-server/node_modules/@mindustrymcp/planning-core/src/index.js")));
      assert.ok(call.graph.some(p => p.endsWith(" -> mcp-server/node_modules/zod/index.js")));
      assert.equal(call.graph.some(p => p.endsWith(" -> industrial-lab/src/adapter.mjs")), route === "adapter");
    }
  }
});

test("切换 B 后按原 A 单题复跑并只读再生相同报告，不读取已变动的协调、核验和报告源码", () => {
  const { dir, manifest } = loadBatch(home, original.batch);
  const hashes = readdirSync(dir).map(name => fileHash(join(dir, name)));
  const replay = command(["replay", "--batch", original.batch, "--case", "silicon-negative"], 0, bCli);
  assert.equal(replay.build, a);
  assert.equal(replay.total, 1);
  assert.equal(replay.hits, 1);
  assert.notEqual(replay.batch, original.batch);
  const old = fromReport(original.report, 3);
  const fresh = fromReport(replay.report);
  assert.deepEqual(fresh.scenario, old.scenario);
  assert.deepEqual(fresh.expected, old.expected);
  assert.deepEqual(fresh.config, old.config);
  assert.deepEqual(fresh.calls.direct.result, old.calls.direct.result);
  const parent = loadBatch(home, replay.batch).manifest;
  assert.equal(parent.parent.batch, original.batch);
  assert.equal(parent.parent.caseId, old.id);
  assert.equal(parent.suiteDigest, manifest.suiteDigest);
  const out = join(temp, "报告 A 重建.md");
  const report = command(["report", "--batch", original.batch, "--out", out], 0, bCli);
  assert.equal(report.events.length, 1);
  assert.equal(report.build, a);
  assert.equal(fileHash(out), fileHash(original.report));
  command(["report", "--batch", original.batch, "--out", out], 2);
  assert.deepEqual(readdirSync(dir).map(name => fileHash(join(dir, name))), hashes);
  command(["replay", "--batch", original.batch, "--case", "missing"], 2);
  command(["replay", "--batch", original.batch, "--case", "silicon-negative", "--build", b], 2);
});

test("同一正式判定共同偏离预置目标，verify 与内置复跑均返回 1，后续试题照跑且不覆盖原失败", () => {
  const wrong = command(["verify", "--suite", "smoke"], 1, bCli);
  assert.equal(wrong.build, b);
  assert.deepEqual([wrong.total, wrong.executed, wrong.hits, wrong.mismatches, wrong.unrun], [4, 4, 3, 1, 0]);
  const failure = fromReport(wrong.report, 1);
  const diff = failure.differences.find(d => d.path.endsWith("copper-core.gap"));
  assert.deepEqual([diff.direct, diff.adapter, diff.expected], [1, 1, 0]);
  assert.equal(failure.hit, false);
  const replay = command(["replay", "--batch", wrong.batch, "--case", failure.id], 1);
  assert.equal(replay.build, b);
  assert.equal(replay.mismatches, 1);
  assert.deepEqual(fromReport(wrong.report, 1), failure);
  assert.deepEqual(fromReport(replay.report).differences, failure.differences);
});

test("进程级负控分别漏掉整段判定、缺必需证据、双路同错，四题逐一留证并返回 1", () => {
  const bad = command(["verify", "--suite", "smoke", "--build", b], 1, cli, { LAB_FAULTS: "1" });
  assert.deepEqual([bad.total, bad.executed, bad.mismatches, bad.exceptions, bad.unrun], [4, 4, 4, 0, 0]);
  assert.equal(bad.events.filter(e => e.event === "case" && !e.hit && e.replay).length, 4);
  for (const [i, part] of ["checks", "copper-core.gap", "evidence", "power"].entries()) {
    const record = fromReport(bad.report, i);
    assert.equal(record.status, "mismatch");
    assert.ok(record.differences.some(d => d.path.includes(part) && ["direct", "adapter", "expected"].every(k => k in d)));
  }
  assert.match(readFileSync(bad.report, "utf8"), /返回字段不完整/);
});

test("单题工作进程异常不抹去首次退出码，继续最后一题，分母不变", () => {
  const result = command(["verify", "--suite", "smoke", "--build", b], 1, cli, { LAB_CRASH: "1" });
  assert.deepEqual([result.total, result.executed, result.exceptions, result.unrun], [4, 4, 1, 0]);
  assert.equal(fromReport(result.report, 2).calls.direct.code, 9);
  assert.equal(fromReport(result.report, 2).failure.phase, "direct");
  assert.equal(fromReport(result.report, 3).hit, true);
});

test("共用构建在第二题派发时失效，返回 2 并保留首题证据，两道待运行题均停止", async () => {
  const shadow = join(temp, "整批失效");
  const image = join(shadow, "builds", a);
  cpSync(join(home, "builds", a), image, { recursive: true });
  const build = openBuild(shadow, a);
  const dispatches = [];
  const result = await runBatch(shadow, build, smokeSuite(), {
    onReady({ id, route }) {
      dispatches.push([id, route]);
      if (id === "copper-negative" && route === "direct") {
        appendFileSync(join(image, "mcp-server/node_modules/zod/index.js"), "\n// 仅损坏临时副本");
      }
    },
  });
  assert.deepEqual(dispatches, [["copper-positive", "direct"], ["copper-positive", "adapter"], ["copper-negative", "direct"]]);
  assert.deepEqual([result.exitCode, result.total, result.executed, result.hits, result.exceptions, result.unrun], [2, 4, 2, 1, 1, 2]);
  assert.equal(result.fatal.id, "copper-negative");
  assert.match(result.fatal.message, /zod\/index\.js/);
  assert.equal(fromReport(result.report).hit, true);
  const { state } = loadBatch(shadow, result.batch);
  assert.deepEqual(state.tasks.map(t => t.status), ["completed", "failed", "not_run", "not_run"]);
  assert.equal(state.tasks.some(t => t.worker), false);
  assert.match(readFileSync(result.report, "utf8"), /整批前提失效/);
  openBuild(home, a);
});

test("报告合同独立展示合法、达标、搜索截断和环境差异，不改动原始尝试", () => {
  const { dir, manifest, state } = loadBatch(home, original.batch);
  const shadow = join(temp, "报告合同");
  cpSync(dir, shadow, { recursive: true });
  const path = attemptName(shadow, 0);
  const record = readJson(path);
  record.calls.adapter.result.checks.search = { status: "budget_exhausted", reason: "limit", truncatedBy: ["budget"] };
  put(path, record);
  state.tasks[0].recordDigest = digest(record);
  manifest.parent = { batch: original.batch, caseId: record.id, environment: { ...manifest.environment, cpu: "测试处理器" } };
  const text = markdown(shadow, manifest, state);
  assert.match(text, /支路合法性 .valid.，原料及适用供电 .met.[^\n]*\n搜索终态 .budget_exhausted.，原因 .limit.，截断 .budget./);
  assert.match(text, /运行环境有差异，耗时不可混排/);
  assert.match(text, /支路合法性 .valid.，原料及适用供电 .unmet./);
  assert.equal(fromReport(original.report).calls.adapter.result.checks.search.status, "not_run");
});

test("导出新文件并手改铜目标 4 到 5、切换硅事实，run 成功不套用标准预期", () => {
  const templatePath = join(repo, "industrial-lab/fixtures/copper.json");
  const before = fileHash(templatePath);
  const originalReport = fileHash(original.report);
  for (const kind of ["copper", "silicon"]) {
    const file = join(temp, kind + " 手改.json");
    const args = ["export", "--suite", "smoke", "--case", kind + "-positive", "--build", a, "--out"];
    command([...args, file]);
    command([...args, file], 2);
    command([...args, templatePath], 2);
    command([...args, join(home, "builds", a, "伪造.json")], 2);
    const fresh = command(["run", "--input", file, "--build", a]);
    const baseline = fromReport(fresh.report);
    const doc = readJson(file);
    assert.ok(doc.instructions && doc.template.digest && Object.keys(doc.choices).length === 2);
    if (kind === "copper") doc.parameters.targetRate.numerator = 5;
    else doc.parameters.preset = "uneven";
    put(file, doc);
    const changed = command(["run", "--input", file, "--build", a]);
    const after = fromReport(changed.report);
    assert.equal(changed.hits, 0);
    assert.equal(after.expected, null);
    assert.equal(after.hit, null);
    assert.equal(after.calls.direct, undefined);
    assert.notEqual(after.scenario.inputDigest, baseline.scenario.inputDigest);
    assert.ok(after.scenario.source.patch.length);
    const x = baseline.calls.adapter.result, y = after.calls.adapter.result;
    assert.deepEqual([x.checks.inputs, y.checks.inputs], ["met", "unmet"]);
    if (kind === "copper") {
      assert.deepEqual([x, y].map(r => {
        const [c] = r.routes.candidates;
        return [c.targetRate.value, c.supplyRate.value, c.deliveredRate.value, c.gapRate.value];
      }), [[4, 6, 4, 0], [5, 6, 4, 1]]);
      assert.deepEqual(baseline.scenario.input.routes, after.scenario.input.routes);
    } else {
      assert.deepEqual(y.power.generators.map(g => g.availableCoalPerSec), [0.5, 0.3]);
      assert.equal(y.power.generators[1].stablePowerPerSec, 0);
      assert.equal(y.power.issues[0].subject, "generator-2-coal");
      assert.deepEqual(x.powerEvidence.grid, y.powerEvidence.grid);
      doc.parameters.assumedUpstream = [0.5, 0.5];
      put(file, doc);
      const hypo = fromReport(command(["run", "--input", file, "--build", a]).report);
      assert.equal(hypo.scenario.source.kind, "hypothesis");
      assert.equal(hypo.calls.adapter.result.checks.inputs, "unknown");
    }
    writeFileSync(file, "{");
    const replay = command(["replay", "--batch", changed.batch, "--case", after.id]);
    assert.equal(replay.build, a);
    assert.deepEqual(fromReport(replay.report).scenario, after.scenario);
    assert.deepEqual(fromReport(fresh.report), baseline);
  }
  assert.equal(fileHash(templatePath), before);
  assert.equal(fileHash(original.report), originalReport);
});

test("外部完整输入只解析 JSON，损坏、版本冲突、脚本指令留证并返回 1", () => {
  const file = join(temp, "完整.json");
  command(["export", "--suite", "smoke", "--case", "silicon-positive", "--build", a, "--full", "--out", file]);
  const doc = readJson(file);
  const complete = fromReport(command(["run", "--input", file, "--build", a]).report);
  assert.deepEqual(complete.scenario.input, fromReport(original.report, 2).scenario.input);
  doc.origin = "hand-drawn";
  doc.input.routes.splice(1, 1);
  put(file, doc);
  const removed = fromReport(command(["run", "--input", file, "--build", a]).report);
  assert.deepEqual(removed.calls.adapter.result.coverage.missing, ["smelter-sand"]);
  const outside = join(temp, "external.mjs");
  const marker = join(temp, "不应写入");
  writeFileSync(outside, `import {writeFileSync} from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "executed");`);
  const count = readdirSync(join(home, "batches")).length;
  put(file, { ...doc, schemaVersion: 2 });
  command(["run", "--input", file, "--build", a], 2);
  assert.equal(readdirSync(join(home, "batches")).length, count);
  for (const value of [JSON.stringify({ ...doc, module: outside }), "{ bad JSON"]) {
    writeFileSync(file, value);
    const failed = command(["run", "--input", file, "--build", a], 1);
    assert.equal(failed.exceptions, 1);
    assert.equal(fromReport(failed.report).failure.phase, "input");
    assert.equal(failed.events.some(e => e.event === "worker"), false);
    assert.equal(existsSync(marker), false);
  }
});

test("副本中删除摘要可离线再生，缺尝试证据明确标注，改动预期或依赖时不能借 B 复跑", () => {
  const shadow = join(temp, "损坏副本");
  const dir = join(shadow, "batches", original.batch);
  cpSync(dirname(original.report), dir, { recursive: true });
  cpSync(join(home, "builds", a), join(shadow, "builds", a), { recursive: true });
  const cmd = (args, code = 0) => command(args, code, cli, { INDUSTRIAL_LAB_HOME: shadow });
  const out = join(shadow, "报告恢复.md");
  const manifestFile = join(dir, "manifest.json");
  const manifest = readJson(manifestFile);
  put(manifestFile, { ...manifest, build: { ...manifest.build, id: b } });
  assert.match(cmd(["report", "--batch", original.batch, "--out", out], 2).message, /清单/);
  put(manifestFile, manifest);
  rmSync(join(dir, "report.md"));
  cmd(["report", "--batch", original.batch, "--out", out]);
  assert.equal(fileHash(out), fileHash(original.report));
  rmSync(attemptName(dir, 2));
  const missing = join(shadow, "缺件.md");
  cmd(["report", "--batch", original.batch, "--out", missing]);
  assert.match(readFileSync(missing, "utf8"), /证据缺失或摘要不匹配/);
  cmd(["replay", "--batch", original.batch, "--case", "silicon-positive"], 2);
  const record = attemptName(dir, 1);
  const changed = readJson(record);
  changed.expected.inputs = "met";
  put(record, changed);
  cmd(["replay", "--batch", original.batch, "--case", "copper-negative"], 2);
  const path = join(shadow, "builds", a, "mcp-server/node_modules/zod/index.js");
  appendFileSync(path, "\n// 测试副本摘要损坏");
  cmd(["replay", "--batch", original.batch, "--case", "copper-positive"], 2);
  assert.equal(fileHash(out), fileHash(original.report));
  assert.deepEqual(readdirSync(join(shadow, "batches")), [original.batch]);
});

for (const mode of ["cooperative", "timeout"]) {
  test(`跨终端取消（${mode}）先等第二题工作进程到达同步点，再确认退出、无新派发和无迟到覆盖`, async t => {
    const marker = join(home, "ready-" + mode);
    const run = spawn(process.execPath, [cli, "verify", "--suite", "smoke", "--build", b], {
      env: { ...env, LAB_SYNC: mode }, cwd: temp, windowsHide: true,
    });
    let stdout = "", stderr = "";
    run.stdout.on("data", chunk => { stdout += chunk; });
    run.stderr.on("data", chunk => { stderr += chunk; });
    const closed = new Promise(resolve => run.once("close", resolve));
    t.after(async () => {
      if (run.exitCode === null && run.signalCode === null) run.kill();
      await closed;
    });
    const deadline = Date.now() + 20_000;
    while (!existsSync(marker) && run.exitCode === null && Date.now() < deadline) await delay(25);
    assert.ok(existsSync(marker), stdout + stderr);
    const pid = Number(readFileSync(marker, "utf8"));
    assert.doesNotThrow(() => process.kill(pid, 0));
    const batch = JSON.parse(stdout.split(/\r?\n/)[0]).batch;
    const { dir, state } = loadBatch(home, batch);
    assert.equal(state.tasks[0].status, "completed");
    assert.deepEqual(state.tasks[1].worker, { pid, route: "direct" });
    const hash = fileHash(attemptName(dir, 0));
    const confirmation = command(["cancel", "--batch", batch]);
    assert.equal(confirmation.status, "cancelled");
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    assert.equal(await closed, 3, stdout + stderr);
    const { state: final } = loadBatch(home, batch);
    assert.deepEqual(final.tasks.map(t => t.status), ["completed", "cancelled", "not_run", "not_run"]);
    assert.deepEqual([final.summary.total, final.summary.executed, final.summary.hits, final.summary.unrun], [4, 2, 1, 2]);
    assert.equal(final.tasks.some(t => t.worker), false);
    assert.equal(fileHash(attemptName(dir, 0)), hash);
    const receipt = readJson(attemptName(dir, 1)).calls.direct;
    assert.equal(receipt.cancelled, true);
    assert.equal(receipt.pid, pid);
    if (mode === "cooperative") assert.equal(receipt.code, 3);
    else assert.ok(receipt.signal || receipt.code !== 3);
    assert.equal(existsSync(attemptName(dir, 2)), false);
    assert.equal(stdout.split('"event":"worker"').length - 1, 3);
    const hashes = readdirSync(dir).map(n => fileHash(join(dir, n)));
    command(["cancel", "--batch", batch], 2);
    await delay(200);
    assert.deepEqual(readdirSync(dir).map(n => fileHash(join(dir, n))), hashes);
    assert.equal(digest(loadBatch(home, batch).state), digest(final));
  });
}

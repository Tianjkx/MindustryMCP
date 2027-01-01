import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { digest, openBuild, readJson, repo } from "../src/build.mjs";
import { loadBatch, loadAttempt } from "../src/report.mjs";
import { runBatch } from "../src/runner.mjs";
import { smokeSuite } from "../src/verify.mjs";

const home = mkdtempSync(join(tmpdir(), "lab-recover-"));
const env = { ...process.env, INDUSTRIAL_LAB_HOME: home };
const cli = join(repo, "industrial-lab/src/cli.mjs");
let build;
function command(code, ...args) {
  const p = spawnSync(process.execPath, [cli, ...args], { env, windowsHide: true, encoding: "utf8" });
  assert.equal(p.status, code, p.stdout + p.stderr);
  return JSON.parse((code === 2 ? p.stderr : p.stdout).trim().split("\n").at(-1));
}
before(() => { build = openBuild(home, command(0, "prepare").build); });
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
const resume = (batch, code = 0) => command(code, "resume", "--batch", batch);
const exited = pid => assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });

test("100 题第七题损坏，后续 93 题继续，首次失败不覆盖", async () => {
  const plan = smokeSuite();
  plan.suite = "fault-injection";
  plan.tasks = Array.from({ length: 100 }, (_, i) => ({ ...plan.tasks[0], id: "case-" + (i + 1) }));
  plan.tasks[6].raw = "{";
  const r = await runBatch(home, build, plan);
  assert.deepEqual([r.exitCode, r.total, r.hits, r.exceptions], [1, 100, 99, 1]);
  const { dir, state } = loadBatch(home, r.batch);
  const failure = loadAttempt(dir, state.tasks[6], 6);
  assert.equal(failure.failure.phase, "input");
  assert.ok(state.tasks.slice(7).every(row => row.hit));
  assert.ok(resume(r.batch, 1).unchanged);
  assert.deepEqual(loadAttempt(dir, state.tasks[6], 6), failure);
});

test("工作进程崩溃仅该题失败，退出诊断保留", async () => {
  const r = await runBatch(home, build, smokeSuite(), { onReady({ pid, id, route }) {
    if (id === "copper-negative" && route === "direct") process.kill(pid, "SIGKILL");
  } });
  assert.deepEqual([r.exitCode, r.exceptions, r.hits], [1, 1, 3]);
  const { dir, state } = loadBatch(home, r.batch);
  const call = loadAttempt(dir, state.tasks[1], 1).calls.direct;
  assert.ok(call.error && (call.signal || call.code !== 0));
  exited(call.pid);
  assert.ok(resume(r.batch, 1).unchanged);
});

test("取消后拒绝版本不符，恢复保留完成项和取消证据，重复执行幂等", async () => {
  let cancelled, worker;
  const r = await runBatch(home, build, smokeSuite(), { async onReady({ batch, id, pid }) {
    if (id !== "copper-negative") return;
    worker = pid;
    const child = spawn(process.execPath, [cli, "cancel", "--batch", batch], { env, windowsHide: true });
    cancelled = once(child, "exit");
    for (let n = 0; n < 300 && !existsSync(join(home, "batches", batch, "cancel-0.request")); n++) await delay(10);
  } });
  assert.equal(r.exitCode, 3);
  assert.equal((await cancelled)[0], 0);
  exited(worker);
  const { dir, manifest, state } = loadBatch(home, r.batch);
  const file = join(dir, "manifest.json");
  const original = readFileSync(file);
  writeFileSync(file, JSON.stringify({ ...manifest, version: "99" }));
  resume(r.batch, 2);
  writeFileSync(file, original);
  const stateFile = join(dir, "state.json");
  const changed = { ...manifest, config: { ...manifest.config, budget: 99 } };
  writeFileSync(file, JSON.stringify(changed));
  writeFileSync(stateFile, JSON.stringify({ ...state, manifestDigest: digest(changed) }));
  resume(r.batch, 2);
  writeFileSync(file, original);
  writeFileSync(stateFile, JSON.stringify(state));
  assert.equal(resume(r.batch).hits, 4);
  assert.ok(resume(r.batch).unchanged);
  const next = loadBatch(home, r.batch);
  assert.equal(digest(next.manifest), digest(manifest));
  assert.deepEqual(next.state.tasks.map(t => t.attempts), [1, 2, 1, 1]);
  assert.deepEqual(next.state.tasks[0], state.tasks[0]);
  assert.equal(loadAttempt(dir, state.tasks[1], 1).status, "cancelled");
});

test("协调器在第二题就绪点退出，IPC 断开后仅重试未提交项，并发续跑拒绝", async () => {
  const script = [
    'import {runBatch} from "./industrial-lab/src/runner.mjs";',
    'import {smokeSuite} from "./industrial-lab/src/verify.mjs";',
    'import {openBuild} from "./industrial-lab/src/build.mjs";',
    'const h=process.env.INDUSTRIAL_LAB_HOME;',
    'await runBatch(h,openBuild(h,process.argv[1]),smokeSuite(),{onReady(e){',
    'if(e.id==="copper-negative"){process.send(e);return new Promise(()=>{});}}});',
  ].join("");
  const child = spawn(process.execPath, ["--input-type=module", "-e", script, build.id],
    { env, cwd: repo, stdio: ["ignore", "ignore", "inherit", "ipc"], windowsHide: true });
  const close = once(child, "exit");
  const [{ batch, pid }] = await once(child, "message");
  const before = loadBatch(home, batch);
  try { resume(batch, 2); }
  finally { child.kill("SIGKILL"); await close; }
  assert.equal(resume(batch).hits, 4);
  exited(pid);
  const { dir, state, manifest } = loadBatch(home, batch);
  assert.deepEqual(before.manifest, manifest);
  assert.deepEqual(before.state.tasks[0], state.tasks[0]);
  assert.equal(state.tasks[1].history[0].status, "interrupted");
  assert.equal(readJson(join(dir, "task-2-attempt-1.json")).status, "interrupted");
  assert.equal(loadAttempt(dir, state.tasks[1], 1).status, "completed");
  assert.ok(resume(batch).unchanged);
});

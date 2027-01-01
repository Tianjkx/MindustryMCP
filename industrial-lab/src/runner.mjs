import { fork } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus, release } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { atomicJson, childEnv, digest, json, loadOfficial, nonce, openBuild, requireFact, subdir } from "./build.mjs";
import { normalize } from "./scenario.mjs";
import { expandTask, fullSuite, smokeSuite, verifyPair } from "./verify.mjs";
import { attemptName, batchDir, loadAttempt, loadBatch, markdown, summarize } from "./report.mjs";

const watchdogMs = 45_000;
const cancelTimeoutMs = 2_000;
const now = () => new Date().toISOString();

// 调用编排集中在协调模块。工作进程只接受固定角色，输入数据不能指定可执行入口。
export async function evaluationEntry(route) {
  if (route === "direct") return (await import("./verify.mjs")).direct;
  if (route === "adapter") return async (root, scenario) => scenario.kind === "m1"
    ? (await import("./m1.mjs")).solveLegacy(root, scenario)
    : (await import("./adapter.mjs")).evaluate(root, scenario);
  throw new Error("未知调用路径");
}

function environment() {
  const processors = cpus();
  return {
    node: process.versions.node, platform: process.platform, arch: process.arch, release: release(),
    cpu: processors[0]?.model ?? "unknown", threads: processors.length, available: availableParallelism(),
    memoryLimitBytes: process.constrainedMemory() || null, workers: 1, watchdogMs,
  };
}

function buildEvidence(build) {
  const { algorithm, dependencies, tool, fixtures, config, source, sources, versions, labVersion, serverVersion } = build.manifest;
  return { id: build.id, algorithm, dependencies, tool, fixtures, config, source, sources, versions, labVersion, serverVersion };
}

export function replayPlan(home, batch, caseId) {
  const { dir, manifest, state } = loadBatch(home, batch);
  requireFact(state.status !== "running", "原批次尚在执行");
  const index = manifest.tasks.findIndex(t => t.id === caseId);
  requireFact(index >= 0, "批次中没有该题号");
  const previous = loadAttempt(dir, state.tasks[index], index);
  const task = manifest.tasks[index];
  requireFact(previous && previous.id === task.id && previous.batch === batch && previous.build === manifest.build.id
    && digest(previous.config) === digest(manifest.config) && digest(previous.expected) === task.expectedDigest,
  "原始记录、构建、配置或预期不匹配");
  if (previous.scenario) {
    const { input, inputDigest, source } = previous.scenario;
    requireFact(inputDigest === digest({ input, terrainEdits: source.terrainEdits }) &&
      Object.values(previous.calls).every(call => !call.result || (call.inputDigest === inputDigest
        && call.scenarioDigest === digest(previous.scenario) && call.build === previous.build)), "原始调用或输入摘要不匹配");
  } else requireFact(previous.failure?.phase === "input", "原始尝试缺少冻结输入");
  const { suite, version, suiteDigest, config } = manifest;
  return {
    suite, version, digest: suiteDigest, config, baseline: manifest.baseline, tasks: [{ ...task, frozen: previous.scenario }],
    parent: { batch, caseId, record: state.tasks[index].recordDigest, environment: previous.environment ?? manifest.environment },
  };
}

function send(child, message) {
  if (child.connected) child.send(message, () => {});
}

// ready 后才交付输入。取消仅通过当前拥有的 ChildProcess 通知或收尾，绝不按磁盘上的 PID 终止。
async function invoke(home, build, scenario, route, control) {
  const scenarioDigest = digest(scenario);
  const child = fork(join(build.root, "industrial-lab", "src", "worker.mjs"), [], {
    cwd: build.root, env: childEnv(), windowsHide: true, silent: true, execArgv: [],
  });
  let diagnostic = "", packet, closed = false, stopping = false, force, timeout = false;
  const startedAt = now();
  function stop() {
    if (stopping || closed) return;
    stopping = true;
    send(child, { type: "cancel" });
    force = setTimeout(() => {
      if (!closed && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }, cancelTimeoutMs);
  }
  const watch = setInterval(() => { if (control.cancelled()) stop(); }, 25);
  const watchdog = setTimeout(() => { timeout = true; stop(); }, watchdogMs);
  const append = text => { diagnostic = (diagnostic + text).slice(-4000); };
  child.stderr.on("data", append);
  child.stdout.on("data", append);
  child.on("error", error => { append(error.message); stop(); });
  const exit = await new Promise(resolve => {
    child.on("message", async message => {
      if (closed || stopping) return;
      if (message.type === "ready" && message.pid === child.pid) {
        try {
          await control.ready(child.pid, route);
          if (closed || stopping || control.cancelled()) return stop();
          send(child, { type: "run", home, build: build.id, route, scenario, digest: scenarioDigest });
        } catch (error) { append(error.message); stop(); }
      } else if (message.type === "result" || message.type === "error") packet = message;
    });
    child.once("close", (code, signal) => {
      closed = true;
      clearInterval(watch);
      clearTimeout(watchdog);
      clearTimeout(force);
      resolve({ code, signal });
    });
  });
  const receipt = { route, pid: child.pid, startedAt, exitedAt: now(), ...exit, diagnostic };
  if (control.cancelled()) return { ...receipt, cancelled: true };
  const call = packet?.call;
  if (timeout || stopping || exit.code !== 0 || !call?.result || call.pid !== child.pid
      || call.route !== route || call.build !== build.id || call.scenarioDigest !== scenarioDigest
      || call.inputDigest !== scenario.inputDigest) {
    return { ...receipt, error: timeout ? "工作进程超过时限" : packet?.message || diagnostic || "工作进程异常退出" };
  }
  return { ...receipt, ...call };
}

function validatePlan(plan) {
  requireFact(plan.tasks.length && plan.tasks.every(t => /^[a-z][a-z0-9-]{0,63}$/.test(t.id))
    && new Set(plan.tasks.map(t => t.id)).size === plan.tasks.length, "任务清单为空、题号非法或重复");
  requireFact(plan.tasks.every(t => plan.suite === "custom" ? t.expected === null : !!t.expected), "试题预期缺失");
}

export function attachBaseline(home, plan, batch, thresholds) {
  const { dir, manifest, state } = loadBatch(home, batch);
  requireFact(manifest.suite === plan.suite && state.status === "completed" && thresholds
    && typeof thresholds === "object" && !Array.isArray(thresholds), "基线或阈值无效");
  plan.baseline = batch;
  plan.tasks.forEach((task, i) => {
    const row = state.tasks[i];
    requireFact(row?.id === task.id, "基线题号不符");
    task.baseline = loadAttempt(dir, row, i).metrics;
    requireFact(task.baseline, "缺少基线指标");
    task.thresholds = thresholds[task.id] ?? {};
  });
  requireFact(Object.keys(thresholds).every(id => plan.tasks.some(t => t.id === id)), "阈值题号未知");
}

export async function resumeBatch(home, build, batch, controls = {}) {
  const { exclusive, recover } = await import("./batch.mjs");
  return exclusive(batch, async () => {
    const data = loadBatch(home, batch);
    const { manifest, state } = data;
    validatePlan(manifest);
    // 仅按原副本重读规则。旧 M1 的实际输入始终取自原清单，不再访问工作区。
    if (manifest.suite === "full" || manifest.suite === "smoke") {
      const original = manifest.suite === "full" ? fullSuite() : smokeSuite();
      const expected = manifest.parent ? original.tasks.filter(t => t.id === manifest.parent.caseId) : original.tasks;
      requireFact(original.version === manifest.version && original.digest === manifest.suiteDigest
        && digest(original.config) === digest(manifest.config) && expected.length === manifest.tasks.length
        && expected.every((t, i) => {
          const saved = manifest.tasks[i];
          return t.id === saved.id && digest(t.expected) === saved.expectedDigest
            && (t.expected.fixtureId ? t.document.checksum === saved.document.checksum
              : digest(t.document) === saved.documentDigest);
        }), "冻结版本、规则、输入或任务清单不匹配");
    }
    requireFact(digest(manifest.build) === digest(buildEvidence(build)), "构建版本不匹配");
    if (!await recover(data, build)) {
      const result = { event: "finished", batch, build: build.id, status: state.status,
        ...summarize(state.tasks), exitCode: state.exitCode, unchanged: true };
      controls.emit?.(result);
      return result;
    }
    state.generation = (state.generation ?? 0) + 1;
    state.coordinator = process.pid;
    state.status = "running";
    delete state.finishedAt;
    delete state.summary;
    delete state.exitCode;
    return execute(home, build, manifest, data, controls);
  });
}

export async function runBatch(home, build, plan, controls = {}) {
  validatePlan(plan);
  const batch = nonce();
  const dir = join(subdir(home, "batches"), batch);
  mkdirSync(dir);
  const manifest = {
    schemaVersion: 1, batch, startedAt: now(), build: buildEvidence(build), environment: environment(),
    baseline: plan.baseline ?? null, parent: plan.parent ?? null, suite: plan.suite, version: plan.version, suiteDigest: plan.digest,
    config: plan.config, tasks: plan.tasks.map(({ frozen, ...task }) => ({
      ...task, documentDigest: digest(task.document), expectedDigest: digest(task.expected),
    })),
  };
  atomicJson(join(dir, "manifest.json"), manifest);
  const state = {
    schemaVersion: 1, batch, manifestDigest: digest(manifest), status: "running", coordinator: process.pid,
    tasks: plan.tasks.map(t => ({ id: t.id, status: "pending", attempts: 0 })),
  };
  const { exclusive } = await import("./batch.mjs");
  return exclusive(batch, () => execute(home, build, plan, { dir, manifest, state }, controls));
}

async function execute(home, build, plan, { dir, manifest, state }, { emit = () => {}, onReady }) {
  const { batch } = manifest;
  const { baselineCheck, regression } = await import("./regression.mjs");
  const env = environment();
  const save = () => atomicJson(join(dir, "state.json"), state);
  const cancelled = () => existsSync(join(dir, "cancel-" + (state.generation ?? 0) + ".request"));
  save();
  emit({ event: "started", batch, build: build.id, total: state.tasks.length });
  let fatal = null;
  for (const [index, task] of plan.tasks.entries()) {
    if (cancelled() || fatal) break;
    const row = state.tasks[index];
    if (row.status !== "pending") continue;
    delete row.recordDigest;
    delete row.hit;
    const record = { environment: env, schemaVersion: 1, batch, id: task.id, build: build.id,
      expected: task.expected, thresholds: task.thresholds ?? {},
      config: plan.config, startedAt: now(), calls: {}, hit: null, differences: [], scenario: null };
    row.status = "running";
    row.attempts++;
    save();
    const ready = (pid, route) => {
      row.worker = { pid, route };
      row.ownership = { batch, id: row.id, owner: process.pid, attempt: row.attempts, pid, route };
      save();
      const event = { event: "worker", batch, id: task.id, route, pid };
      emit(event);
      return onReady?.(event);
    };
    let phase = "input";
    try {
      openBuild(home, build.id);
      if (task.raw !== undefined) JSON.parse(task.raw);
      const scenario = record.scenario = task.frozen ?? await expandTask(await loadOfficial(build.root), task, normalize);
      requireFact(scenario.inputDigest === digest({ input: scenario.input, terrainEdits: scenario.source.terrainEdits }),
        "冻结输入或修改记录不匹配");
      for (const route of task.expected ? ["direct", "adapter"] : ["adapter"]) {
        if (cancelled()) break;
        phase = route;
        openBuild(home, build.id);
        const receipt = await invoke(home, build, scenario, route, { cancelled, ready });
        delete row.worker;
        delete row.ownership;
        record.calls[route] = receipt;
        if (receipt.cancelled) break;
        requireFact(!receipt.error, receipt.error);
      }
      if (!cancelled()) {
        phase = "compare";
        openBuild(home, build.id);
        if (task.expected) {
          const started = performance.now();
          Object.assign(record, verifyPair(record.calls.direct.result, record.calls.adapter.result, task.expected));
          record.metrics = baselineCheck(record, env);
          const base = task.baseline ?? (task.expected.fixtureId ? { identity: record.metrics.identity,
            met: true, metrics: { J: task.expected.referenceJ }, materialScopes: [""] } : null);
          if (base) {
            record.regression = regression(base, task.baseline ? record.metrics :
              { ...record.metrics, metrics: { J: record.metrics.metrics.J } }, task.thresholds);
            if (record.regression.failed) record.hit = false;
          }
          record.verificationMs = performance.now() - started;
        } else {
          const checks = record.calls.adapter.result.checks;
          requireFact(checks?.inputs && checks.delivery && checks.legality, "适配器未返回完整工程判定");
        }
        row.status = record.hit === false ? "mismatch" : "completed";
      }
    } catch (error) {
      row.status = "failed";
      if (task.expected) record.hit = false;
      record.failure = { phase, message: error.message, code: error.code ?? error.name };
      try { openBuild(home, build.id); }
      catch (problem) { fatal = { id: task.id, phase, message: problem.message }; }
    }
    if (cancelled() && row.status === "running") row.status = "cancelled";
    record.status = row.status;
    record.finishedAt = now();
    const file = attemptName(dir, index, row.attempts);
    writeFileSync(file, json(record), { flag: "wx" });
    row.recordDigest = digest(record);
    row.hit = record.hit;
    if (row.status === "completed" || row.status === "mismatch") {
      const checks = record.calls.adapter.result.checks;
      row.inputs = checks?.inputs ?? "unknown";
      row.delivery = checks?.delivery ?? "unknown";
    }
    save();
    emit({ event: "case", batch, id: row.id, status: row.status, hit: row.hit, inputs: row.inputs,
      delivery: row.delivery, failure: record.failure, differences: record.differences.length });
  }
  const notRun = state.tasks.filter(t => t.status === "pending");
  for (const row of notRun) row.status = "not_run";
  const failed = state.tasks.some(t => t.status !== "completed");
  state.status = fatal ? "invalid" : cancelled() ? "cancelled" : failed ? "failed" : "completed";
  state.exitCode = fatal ? 2 : state.status === "cancelled" ? 3 : failed ? 1 : 0;
  state.summary = summarize(state.tasks);
  state.finishedAt = now();
  state.fatal = fatal;
  const report = join(dir, state.generation ? "report-" + state.generation + ".md" : "report.md");
  writeFileSync(report, markdown(dir, manifest, state), { flag: "wx" });
  save();
  const result = { event: "finished", batch, build: build.id, report, status: state.status,
    ...(plan.suite === "full" && { mechanisms: summarize(state.tasks.filter(t => !t.id.startsWith("m1-"))),
      m1: summarize(state.tasks.filter(t => t.id.startsWith("m1-"))) }),
    ...state.summary, exitCode: state.exitCode, fatal };
  emit(result);
  return result;
}

export async function cancelBatch(home, batch) {
  const dir = batchDir(home, batch);
  const getState = () => loadBatch(home, batch).state;
  const state = getState();
  requireFact(state.status === "running", "批次未在运行");
  try { writeFileSync(join(dir, "cancel-" + (state.generation ?? 0) + ".request"), now(), { flag: "wx" }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  const deadline = Date.now() + watchdogMs + cancelTimeoutMs;
  do {
    const state = getState();
    if (state.status !== "running") {
      requireFact(state.status === "cancelled" && !state.tasks.some(t => t.worker || t.status === "running"),
        "批次已结束，未确认取消");
      return { event: "cancelled", batch, status: state.status, ...state.summary };
    }
    try { process.kill(state.coordinator, 0); }
    catch (error) { if (error.code === "ESRCH") throw new Error("协调器已退出，无法确认取消"); }
    await delay(30);
  } while (Date.now() < deadline);
  throw new Error("等待协调器确认超时，取消尚未确认");
}

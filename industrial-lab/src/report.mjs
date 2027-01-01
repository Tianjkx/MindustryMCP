import { join } from "node:path";
import { digest, readJson, regular, requireFact } from "./build.mjs";

const inline = value => String(value).replace(/[\r\n|`<>]/g, " ");
const display = value => typeof value === "number" ? Number(value.toFixed(8)) : value ?? "未知";
const code = text => "`" + inline(text) + "`";
const cli = "node industrial-lab/src/cli.mjs";

export function batchDir(home, id) {
  requireFact(typeof id === "string" && /^[a-f0-9]{24}$/.test(id), "批次 ID 无效");
  return regular(join(regular(join(home, "batches"), true), id), true);
}

export const attemptName = (dir, index, attempt = 1) => join(dir, `task-${index + 1}-attempt-${attempt}.json`);

export function loadBatch(home, id) {
  const dir = batchDir(home, id);
  const manifest = readJson(regular(join(dir, "manifest.json")));
  const state = readJson(regular(join(dir, "state.json")));
  requireFact(manifest.schemaVersion === 1 && state.schemaVersion === 1 && manifest.batch === id && state.batch === id
    && state.manifestDigest === digest(manifest) && manifest.tasks.length > 0 && state.tasks.length === manifest.tasks.length
    && manifest.tasks.every((t, i) => /^[a-z][a-z0-9-]{0,63}$/.test(t.id) && t.id === state.tasks[i].id
      && t.documentDigest === digest(t.document) && t.expectedDigest === digest(t.expected)), "批次清单、输入、预期或版本不匹配");
  return { dir, manifest, state };
}

export function loadAttempt(dir, row, index) {
  if (!row.attempts) return null;
  const record = readJson(regular(attemptName(dir, index, row.attempts)));
  requireFact(record.schemaVersion === 1 && row.id === record.id && row.status === record.status
    && row.recordDigest === digest(record), "原始证据摘要或任务状态不符");
  return record;
}

export function summarize(tasks) {
  const count = fn => tasks.filter(fn).length;
  return {
    total: tasks.length, executed: count(t => t.attempts > 0), hits: count(t => t.hit === true),
    mismatches: count(t => t.status === "mismatch"), exceptions: count(t => t.status === "failed"),
    unrun: count(t => t.status === "not_run"), cancelled: count(t => t.status === "cancelled"),
    inputsMet: count(t => t.inputs === "met"), deliveriesMet: count(t => t.delivery === "met"),
  };
}

export function replayCommand(batch, id) {
  return `${cli} replay --batch ${batch} --case ${id}`;
}

function details(lines, result, source) {
  const { checks, routes, demand, coverage, power } = result;
  lines.push(`支路合法性 ${code(checks.legality)}，原料及适用供电 ${code(checks.inputs)}，离线入核 ${code(checks.delivery)}。`,
    `搜索终态 ${code(checks.search.status)}，原因 ${code(checks.search.reason)}，截断 ${code(checks.search.truncatedBy.join("、") || "无")}。`,
    `整厂评分 ${code(demand.ranking.status)}，原因 ${code(demand.ranking.reasonCodes.join("、"))}。各支路的建材、占地与 J 分列，共用设施不得重复相加。`,
    `接收实例覆盖 ${coverage.matched.length}/${coverage.slots.length}，已选全部达标 ${code(routes.allSelectedMet)}。`);
  for (const [key, title] of Object.entries({ missing: "缺失", duplicate: "重复", misassigned: "归属错误", extra: "额外", unknown: "证据未知" })) {
    if (coverage[key].length) lines.push(`- ${title}支路 ${code(coverage[key].join("、"))}`);
  }
  if (source.invalidated.length) {
    lines.push("**派生假设**　下表为原快照的支路原值，不验证改动后的供给与线路。");
    for (const key of source.invalidatedRoutes) lines.push(`- ${code(key)} 的钻位及运输证据已失效，派生供给、送达未知。`);
  }
  if (result.upstream) lines.push("预制上游分配（件/游戏秒）" + code(result.upstream.join(" / ")));
  if (result.assumedUpstream) lines.push("手填假设（件/游戏秒）" + code(result.assumedUpstream.join(" / ")));
  if (routes.candidates.length) {
    lines.push("", "| 用途 | 接收者 | 需求 | 钻位供给 | 正式送达 | 缺口 | 判定 | 建材 | 占地 | 支路 J |",
      "| --- | --- | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |");
    for (const c of routes.candidates) {
      const cost = c.newConstruction.map(r => r.materialId + " × " + r.amount).join("、");
      const values = [c.fragment.demandId, c.destination.facilityId, c.targetRate.value, c.supplyRate.value,
        c.deliveredRate.value, c.gapRate.value, c.targetStatus, cost, c.additionalFootprintTiles,
        c.ranking.score ?? c.ranking.reasonCodes.join("、")];
      lines.push("| " + values.map(v => inline(display(v))).join(" | ") + " |");
    }
  }
  lines.push("");
  for (const c of routes.candidates) {
    for (const limit of c.bottlenecks) {
      const pos = limit.position;
      const at = pos ? `(${pos.x}, ${pos.y})` : c.destination.facilityId;
      const gate = pos && c.capacityResources.find(r => r.key.position?.x === pos.x && r.key.position?.y === pos.y);
      lines.push(`- ${code(c.fragment.demandId)} 限制 ${code(limit.reasonCode)}，${code(at)}` +
        (gate ? `，意向 ${display(gate.intentDemandRate.value)}，可用 ${display(gate.usableCapacityRate.value)}，已分配 ${display(gate.assignedRate.value)}` : ""));
    }
  }
  for (const d of result.deliveries) {
    lines.push(`- ${code(d.id)} 指定核心交付 ${code(d.status)}，目标 ${display(d.targetRate.value)}，可交付 ${display(d.achievedRate.value)}，缺口 ${display(d.gapRate.value)}。`);
  }
  lines.push(`- 供电 ${code(power.status)}，工况 ${code(power.mode ?? "不适用或缺证据")}。`);
  for (const g of power.generators) {
    lines.push(`- ${code(g.id)} 需煤 ${display(g.requiredCoalPerSec)}，可用 ${display(g.availableCoalPerSec)}，缺口 ${display(g.requiredCoalPerSec - g.availableCoalPerSec)}，稳定出力 ${display(g.stablePowerPerSec)} power/s。`);
  }
  for (const issue of [...routes.issues, ...power.issues]) {
    lines.push(`- ${code(issue.code)} 对象 ${code(issue.subject)}${issue.position ? " " + code(JSON.stringify(issue.position)) : ""}`);
  }
  if (checks.missing.length) lines.push("- 缺少证据　" + checks.missing.map(inline).join("、"));
  lines.push("- 未接入　" + checks.unconnected.join("、"));
}

function environmentLines(env, parent) {
  const same = parent && digest(env) === digest(parent.environment);
  return [
    `Node ${env.node}，${env.platform} ${env.release} / ${env.arch}，${inline(env.cpu)}，逻辑线程 ${env.threads}，可用 ${env.available}，并发 ${env.workers}。`,
    `进程内存限制 ${env.memoryLimitBytes ?? "未检测到"}，单工作进程保护时限 ${env.watchdogMs} ms。固定候选无搜索测速，调用开销独立展示。`,
    ...(parent ? [`复跑来源 ${code(parent.batch)} / ${code(parent.caseId)}。同一构建、原输入和逻辑预算。${same ? "记录的运行环境一致。" : "运行环境有差异，耗时不可混排。"}`,
      ...Object.keys(env).filter(k => env[k] !== parent.environment[k]).map(k =>
        `- ${inline(k)}　${inline(parent.environment[k])} → ${inline(env[k])}`)] : []),
  ];
}

// 只读清单、状态与逐题 JSON。报告缺件时保留原统计，逐项指出哪些结论已无法复核。
export function markdown(dir, manifest, state) {
  const { batch, build, suite, config } = manifest;
  const s = summarize(state.tasks);
  const custom = suite === "custom";
  const lines = [
    "# 工业规划实验室 · 离线候选复评", "",
    `批次 ${code(batch)}　构建 ${code(build.id)}　套件 ${code(suite)} v${inline(manifest.version)}`,
    `批次状态 ${code(state.status)}，退出码 ${state.exitCode}。${state.status === "cancelled" || state.fatal ? "已停止派发。" : "单题失败保留记录并继续。"}`,
    `原批次统计　总数 ${s.total}，已启动 ${s.executed}，${custom ? "自定义实验无标准预期" : `预期命中 ${s.hits}，不一致 ${s.mismatches}`}，异常 ${s.exceptions}，取消 ${s.cancelled}，未运行 ${s.unrun}。`,
    `原料和适用供电达标 ${s.inputsMet}/${s.total}，离线入核达标 ${s.deliveriesMet}/${s.total}。反例识别不增加工程达标数。`,
    "", "速率以件/游戏秒计，保留正式未舍入判定。合成和导入数据仅供离线核对，未操作游戏，未验证整厂或联产。", "",
    "## 版本与条件", "",
    `实验室 ${build.labVersion}，L2 ${build.serverVersion}，评价 ${code(config.evaluation)}，模式 ${code(config.mode)} / ${code(config.toolProfile)}，种子 ${config.seed}，逻辑预算 ${config.budget}。`,
    `算法 ${code(build.algorithm)}，依赖 ${code(build.dependencies)}，工具 ${code(build.tool)}。`,
    `样本 ${code(build.fixtures)}，清单 ${code(manifest.suiteDigest)}。`,
    ...environmentLines(manifest.environment, manifest.parent),
  ];
  if (manifest.baseline) lines.push("回归基线批次 " + code(manifest.baseline));
  if (suite === "full") {
    for (const [name, old] of [["新机制题", false], ["旧 M1 采矿回归", true]]) {
      const group = summarize(state.tasks.filter(t => t.id.startsWith("m1-") === old));
      lines.push("", name + "　命中 " + group.hits + "/" + group.total + "，异常 " + group.exceptions
        + "，未运行 " + group.unrun + "，入核达标 " + group.deliveriesMet + "。");
    }
    lines.push("石墨仅核验有来源的离线缺口。成品路径及真实断带定位待接入。");
  }
  if (state.fatal) lines.push("整批前提失效　" + code(JSON.stringify(state.fatal)));
  for (const [index, row] of state.tasks.entries()) {
    lines.push("", `## ${index + 1}. ${row.id}`, "");
    const attempt = row.attempts;
    for (const old of row.history ?? []) lines.push("历史尝试 " + old.attempt + " " + code(old.status));
    if (row.status === "not_run" || !row.attempts) { lines.push("本题未运行，无已提交尝试。"); continue; }
    lines.push("", code(replayCommand(batch, row.id)), "");
    let record;
    try { record = loadAttempt(dir, row, index); }
    catch { lines.push("**证据缺失或摘要不匹配，无法复核本题。**"); continue; }
    lines.push(`任务 ${code(record.status)}，${custom ? "只列工程结论" : record.hit === true ? "预期命中" : record.hit === false ? "未命中预期" : "未取得测试结论"}。`);
    lines.push(`证据 ${code(`task-${index + 1}-attempt-${attempt}.json`)}，摘要 ${code(row.recordDigest)}。`);
    if (record.scenario) {
      const { inputDigest, source } = record.scenario;
      lines.push(`输入 ${code(inputDigest)}，来源 ${code(source.kind)} / ${code(source.origin)}，差异 ${source.patch.length} 项。`);
    }
    if (record.scenario?.input.deliveries?.length) {
      lines.push("离线读数来源 " + code(JSON.stringify(record.scenario.input.deliveries.map(d => d.evidence))));
    }
    if (record.regression) lines.push("基线比较 " + code(JSON.stringify(record.regression))
      + "，阻断阈值 " + code(JSON.stringify(record.thresholds)));
    if (record.expected?.fixtureId || ["item:lead", "item:graphite"].includes(record.expected?.product)) {
      lines.push("独立预期 " + code(JSON.stringify(record.expected)));
    } else if (record.expected) {
      const e = record.expected;
      lines.push(`预期原料和供电 ${code(e.inputs)}，电力 ${code(e.power)}，交付 ${code(e.delivery)}，问题 ${code(e.powerIssues.map(i => i.code + "/" + i.subject).join("、") || e.limit?.code || "无")}。`);
    }
    if (record.failure) lines.push("执行异常　" + code(record.failure.phase) + " " + code(record.failure.message));
    for (const diff of record.differences) lines.push("- 差异　" + code(JSON.stringify(diff)));
    for (const [key, call] of Object.entries(record.calls)) {
      lines.push(`- ${key === "direct" ? "独立直调" : "适配器"}　退出 ${code(call.code ?? call.signal)}，调用耗时 ${display(call.elapsedMs)} ms，模块路径 ${call.graph?.length ?? 0} 条。`);
    }
    if (record.verificationMs != null) lines.push(`- 双路与预期核验开销 ${display(record.verificationMs)} ms。`);
    const solution = record.calls.adapter?.result?.solution;
    if (solution) {
      const best = solution.bestOf.bestCandidate;
      lines.push("旧 M1 指定矿物入核，预算 36，六策略 fair_benchmark / end_to_end，确定性，时限 10000 ms。",
        "采矿目标 " + code(JSON.stringify(solution.request.target)) + "，搜索 " + code(solution.bestOf.status)
        + "，截断 " + code(JSON.stringify(solution.bestOf.truncatedBy)) + "。",
        "合法性 " + code(best?.evaluation.feasibility.status) + "，达标 " + code(best?.evaluation.target.status)
        + "，评分 " + code(best?.ranking.status) + "，J " + display(best?.ranking.score) + "，参考版本 4f0d2c7。");
    } else if (record.calls.adapter?.result) {
      try { details(lines, record.calls.adapter.result, record.scenario.source); }
      catch (error) {
        if (record.status !== "mismatch" && record.status !== "failed") throw error;
        lines.push("**返回字段不完整。** 详见本题的两路原值与差异记录。");
      }
    }
  }
  return lines.join("\n") + "\n";
}

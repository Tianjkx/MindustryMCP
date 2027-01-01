import { createServer } from "node:net";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { digest, json, requireFact } from "./build.mjs";
import { attemptName, loadAttempt } from "./report.mjs";

// 内核在进程死亡时释放本机互斥端点。端点不接受指令，也不打开 TCP 端口。
export async function exclusive(batch, run) {
  const name = "industrial-lab-" + batch;
  const lock = createServer(socket => socket.destroy());
  const endpoint = process.platform === "win32" ? "\\\\.\\pipe\\" + name : "\0" + name;
  await new Promise((resolve, reject) => {
    lock.once("error", reject);
    lock.listen(endpoint, resolve);
  });
  try { return await run(); }
  finally { lock.close(); }
}

function alive(pid) {
  requireFact(Number.isSafeInteger(pid) && pid > 0, "进程记录不合法");
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === "ESRCH") return false; throw error; }
}

export async function recover({ dir, manifest, state }, build) {
  requireFact(build.id === manifest.build.id && state.status !== "invalid", "批次构建或前提失效");
  if (state.status === "running") requireFact(!alive(state.coordinator), "协调器仍在运行");
  const retry = ["running", "cancelled", "pending", "not_run"];
  for (const [i, row] of state.tasks.entries()) {
    requireFact(Number.isSafeInteger(row.attempts) && row.attempts >= 0, "尝试次数无效");
    if (row.worker) {
      const worker = row.ownership;
      requireFact(row.status === "running" && worker?.pid === row.worker.pid && worker.route === row.worker.route
        && worker.batch === state.batch && worker.id === row.id
        && worker.owner === state.coordinator && worker.attempt === row.attempts
        && ["adapter", "direct"].includes(worker.route), "工作进程归属不符");
      // 父 IPC 断开后由子进程自行退出。PID 可能被复用，永远不按磁盘记录杀进程。
      for (let n = 0; n < 100 && alive(worker.pid); n++) await delay(50);
      requireFact(!alive(worker.pid), "旧进程尚未退出或 PID 已复用，拒绝并发续跑");
    }
    if (["completed", "mismatch", "failed", "cancelled"].includes(row.status)) {
      const record = loadAttempt(dir, row, i);
      requireFact(record?.batch === state.batch && record.build === build.id
        && digest(record.config) === digest(manifest.config)
        && digest(record.expected) === manifest.tasks[i].expectedDigest, "旧尝试与清单不符");
    } else requireFact(retry.includes(row.status), "未知任务状态");
  }
  if (!state.tasks.some(row => retry.includes(row.status)) && state.status !== "running") return false;
  for (const [i, row] of state.tasks.entries()) {
    if (!retry.includes(row.status)) continue;
    if (row.status === "running") {
      const file = attemptName(dir, i, row.attempts);
      // 若写入结果后尚未提交状态便中断，保留原文件，但不采纳未提交的结论。
      if (!existsSync(file)) writeFileSync(file, json({ schemaVersion: 1, batch: state.batch, id: row.id,
        status: "interrupted", worker: row.worker, coordinator: state.coordinator }), { flag: "wx" });
      delete row.worker;
      delete row.ownership;
    }
    if (row.status === "running" || row.status === "cancelled") {
      (row.history ??= []).push({ attempt: row.attempts,
        status: row.status === "running" ? "interrupted" : "cancelled", digest: row.recordDigest });
    }
    row.status = "pending";
  }
  return true;
}

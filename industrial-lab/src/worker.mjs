import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { digest, guardImports, openBuild, repo, requireFact } from "./build.mjs";

// 仅接受父进程 IPC。题目中没有脚本名、模块地址或可以改变加载器的选项。
async function execute(job) {
  const build = openBuild(job.home, job.build);
  requireFact(build.root === repo && ["direct", "adapter"].includes(job.route), "工作进程不属于本次构建");
  const guard = guardImports(build.root, build.manifest.files);
  try {
    const { evaluationEntry } = await import("./runner.mjs");
    const fn = await evaluationEntry(job.route);
    const { scenario } = job;
    const original = digest(scenario);
    requireFact(original === job.digest, "工作进程收到的输入摘要不一致");
    const started = performance.now();
    const result = await fn(build.root, scenario);
    const elapsedMs = performance.now() - started;
    requireFact(original === digest(scenario), "调用修改了冻结输入");
    const graph = guard.paths();
    const paths = new Set(graph.map(edge => edge.split(" -> ")[1]));
    for (const edge of build.manifest.graph) {
      const module = edge.split(" -> ")[1];
      if (module.startsWith("mcp-server/")) requireFact(paths.has(module), "工作进程未加载 " + module);
    }
    return {
      route: job.route, build: build.id, pid: process.pid, inputDigest: scenario.inputDigest,
      scenarioDigest: original, elapsedMs, graph, result,
    };
  } finally {
    guard.close();
  }
}

if (process.send && process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.on("disconnect", () => process.exit(3));
  const finish = (data, code) => process.send(data, () => process.exit(code));
  let started = false;
  process.on("message", async message => {
    if (message.type === "cancel") process.exit(3);
    if (started || message.type !== "run") return;
    started = true;
    try {
      const call = await execute(message);
      finish({ type: "result", call }, 0);
    } catch (error) {
      finish({ type: "error", message: error.message, code: error.code ?? error.name }, 1);
    }
  });
  process.send({ type: "ready", pid: process.pid });
}

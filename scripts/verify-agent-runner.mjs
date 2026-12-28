import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const runnerEntry = path.join(repoRoot, "agent-runner", "dist", "index.js");

async function main() {
  let turn = 0;
  const seenToolResults = [];

  // 本地 Mock OpenAI /v1/chat/completions 服务，验证 agent-runner 完整 tool calling 循环
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const payload = JSON.parse(body);
      assert.ok(Array.isArray(payload.tools) && payload.tools.length >= 20, "未正确转换 MCP tools");
      const last = payload.messages[payload.messages.length - 1];
      if (last?.role === "tool") {
        seenToolResults.push({ name: last.name, preview: last.content.slice(0, 120) });
      }

      turn++;
      res.writeHead(200, { "Content-Type": "application/json" });
      if (turn === 1) {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "先查看当前对局状态与资源。",
                  tool_calls: [
                    {
                      id: "call_1",
                      type: "function",
                      function: { name: "get_status", arguments: "{}" },
                    },
                  ],
                },
              },
            ],
          }),
        );
      } else {
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "状态已获取，准备下一步。",
                },
              },
            ],
          }),
        );
      }
    });
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  const child = spawn(
    "node",
    [
      runnerEntry,
      `--base-url=http://127.0.0.1:${port}/v1`,
      "--api-key=mock-key",
      "--model=mock-llm",
      "--mode=solo",
      "--max-steps=2",
    ],
    { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] },
  );

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (c) => (stdout += c.toString("utf8")));
  child.stderr.on("data", (c) => (stderr += c.toString("utf8")));

  const exitCode = await new Promise((resolve) => child.on("exit", resolve));
  server.close();

  console.log(stdout.trim());
  if (stderr.trim()) console.error(stderr.trim());
  assert.equal(exitCode, 0, `agent-runner 退出码异常: ${exitCode}`);
  assert.ok(seenToolResults.some((r) => r.name === "get_status"), "未回传 get_status 工具结果给 LLM");
  console.log(`[PASS] agent-runner OpenAI 兼容 tool-calling 闭环通过: ${JSON.stringify(seenToolResults)}`);
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});

import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

test("采矿与布线工具 schema 和提示遵守状态回执合同", async (t) => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    stderr: "pipe",
  });
  const client = new Client({ name: "mine-routing-contract-check", version: "0.1.0" });
  await client.connect(transport);
  t.after(async () => {
    await client.close();
  });

  const tools = await client.listTools();
  const route = tools.tools.find((tool) => tool.name === "route_conveyor");
  const mine = tools.tools.find((tool) => tool.name === "auto_mine_vein");
  assert.ok(route, "MCP 必须注册 route_conveyor");
  assert.ok(mine, "MCP 必须注册 auto_mine_vein");
  assert.equal(route.inputSchema.properties.dryRun.type, "boolean");
  assert.deepEqual(
    mine.inputSchema.properties.layout.enum,
    ["auto", "comb-v-sandwich", "comb-h-sandwich", "bridge-lattice-2x2"],
    "auto_mine_vein.layout 只暴露已签核的四个布局值",
  );
  assert.equal("dryRun" in mine.inputSchema.properties, false, "auto_mine_vein 不应新增预览参数");
  for (const status of ["PREVIEW", "QUEUED", "COMPLETED", "FAILED", "UNKNOWN"]) {
    assert.ok(route.description.includes(status), `route_conveyor 描述缺少 ${status}`);
    assert.ok(mine.description.includes(status), `auto_mine_vein 描述缺少 ${status}`);
  }

  const prompt = await client.getPrompt({ name: "mindustry_serpulo_survival" });
  const promptText = prompt.messages.map((message) => message.content.text ?? "").join("\n");
  assert.equal(promptText.includes("layout='comb'"), false, "提示不能传递 schema 不支持的 layout 参数");
  for (const status of ["PREVIEW", "QUEUED", "COMPLETED", "FAILED", "UNKNOWN"]) {
    assert.ok(promptText.includes(status), `提示缺少 ${status} 状态说明`);
  }
});

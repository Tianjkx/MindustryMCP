import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const serverEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");
const outDir = path.join(repoRoot, "MindustryAgent", "knowledge", "game-params");

const BLOCK_CATEGORIES = [
  "turret",
  "production",
  "distribution",
  "liquid",
  "power",
  "defense",
  "crafting",
  "units",
  "effect",
  "logic",
];

function parseToolJson(res, label) {
  if (res.isError) {
    throw new Error(`${label} 调用失败: ${res.content?.[0]?.text ?? "未知错误"}`);
  }
  const text = res.content?.[0]?.text ?? "{}";
  return JSON.parse(text);
}

async function writeJson(filePath, data) {
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function main() {
  await fs.mkdir(outDir, { recursive: true });

  const transport = new StdioClientTransport({
    command: "node",
    args: [serverEntry],
    stderr: "pipe",
  });
  const client = new Client({ name: "mindustry-params-exporter", version: "0.1.0" });
  await client.connect(transport);

  try {
    // 使用独立的隔离无头服务端读取内容百科（不加载地图、不占用游戏端口、不影响用户客户端）
    const launch = parseToolJson(
      await client.callTool({ name: "launch_server", arguments: { godMode: false } }),
      "launch_server",
    );
    console.log(`[export] 已启动临时隔离服务端 PID=${launch.pid}`);

    const ping = parseToolJson(
      await client.callTool({ name: "ping_bridge", arguments: {} }),
      "ping_bridge",
    );
    const exportedAt = new Date().toISOString();

    // 按分类拉取全部方块，避免超过单次 limit=200 上限
    const blockMap = new Map();
    for (const category of BLOCK_CATEGORIES) {
      const resp = parseToolJson(
        await client.callTool({
          name: "get_content_info",
          arguments: { kind: "block", category, includeAll: true, limit: 200 },
        }),
        `get_content_info(block:${category})`,
      );
      if (resp.truncated) {
        console.warn(`[export][WARN] 分类 ${category} 被截断: ${resp.returnedCount}/${resp.totalCount}`);
      }
      for (const entry of resp.entries ?? []) {
        blockMap.set(entry.name, entry);
      }
    }
    const blocks = [...blockMap.values()].sort((a, b) => a.name.localeCompare(b.name));

    const itemsResp = parseToolJson(
      await client.callTool({ name: "get_content_info", arguments: { kind: "item", limit: 200 } }),
      "get_content_info(item)",
    );
    const liquidsResp = parseToolJson(
      await client.callTool({ name: "get_content_info", arguments: { kind: "liquid", limit: 200 } }),
      "get_content_info(liquid)",
    );
    const unitsResp = parseToolJson(
      await client.callTool({ name: "get_content_info", arguments: { kind: "unit", limit: 200 } }),
      "get_content_info(unit)",
    );

    const items = [...(itemsResp.entries ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    const liquids = [...(liquidsResp.entries ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    const units = [...(unitsResp.entries ?? [])].sort((a, b) => a.name.localeCompare(b.name));

    await writeJson(path.join(outDir, "version.json"), {
      version: ping.version,
      number: ping.number,
      build: ping.build,
      exportedAt,
      counts: {
        blocks: blocks.length,
        items: items.length,
        liquids: liquids.length,
        units: units.length,
      },
      source: "MindustryMCP get_content_info (isolated headless server)",
    });

    await writeJson(path.join(outDir, "blocks.json"), blocks);
    await writeJson(path.join(outDir, "items.json"), items);
    await writeJson(path.join(outDir, "liquids.json"), liquids);
    await writeJson(path.join(outDir, "units.json"), units);

    console.log(
      `[export] 导出完成: version=${ping.version} blocks=${blocks.length} items=${items.length} liquids=${liquids.length} units=${units.length}`,
    );
  } finally {
    await client.callTool({ name: "stop_runtime", arguments: { target: "server" } }).catch(() => {});
    await client.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error("[export] 失败:", err);
  process.exit(1);
});

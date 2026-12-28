import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  GodModeViolationError,
  assertNoGodMode,
  checkToolAccess,
  isToolAllowed,
  loadToolProfileConfig,
  normalizeMaxSteps,
  parseToolProfile,
  resolveProfileTools,
  type ToolProfileName,
} from "./toolProfiles.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");
const mcpEntry = path.join(repoRoot, "mcp-server", "dist", "index.js");

const DEFAULT_LLM_TIMEOUT_MS = 120_000;

/** 轻量加载 .env 文件（不覆盖已存在的环境变量）。 */
async function loadDotEnv(filePath: string): Promise<void> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // 无 .env 文件时直接使用当前环境变量
  }
}

interface OpenAiToolDef {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
  };
}

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
}

/** 宿主允许在生命周期流程（启动/进服/开场/退出）调用的工具集合，与模型 tool_call 路径严格分离。 */
const HOST_LIFECYCLE_ALLOWED_TOOLS = new Set([
  "launch_server",
  "launch_client",
  "load_map",
  "join_server",
  "leave_server",
  "stop_runtime",
  "player_status",
  "send_chat",
]);

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of argv) {
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq === -1) {
      out[a.slice(2)] = "true";
    } else {
      out[a.slice(2, eq)] = a.slice(eq + 1);
    }
  }
  return out;
}

/** 校验 LLM 请求超时毫秒数，必须为正整数。 */
function normalizeTimeoutMs(raw: unknown): number {
  const str = typeof raw === "string" ? raw.trim() : String(raw ?? "");
  if (str === "" || !/^\d+$/.test(str)) {
    throw new RangeError(`[INVALID_LLM_TIMEOUT_MS] 非法 LLM_TIMEOUT_MS: "${String(raw)}"，必须为正整数毫秒。`);
  }
  const value = Number(str);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`[INVALID_LLM_TIMEOUT_MS] 非法 LLM_TIMEOUT_MS: "${String(raw)}"，必须为正整数毫秒。`);
  }
  return value;
}

/** 从 MCP callTool 返回值中提取文本块数组。 */
function extractTextBlocks(toolRes: unknown): string[] {
  const content = (toolRes as { content?: Array<{ type?: string; text?: string }> })?.content;
  if (!Array.isArray(content)) return [];
  return content
    .filter((c) => c.type === "text" && typeof c.text === "string" && c.text.length > 0)
    .map((c) => c.text as string);
}

/** 对工具返回的 JSON 文本执行 godMode 污染审计，发现 godMode=true 立即抛错中止。 */
function auditToolResponseForGodMode(textBlocks: readonly string[], source: string): void {
  for (const block of textBlocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue;
    }
    assertNoGodMode(parsed, source);
  }
  if (textBlocks.length > 1) {
    let combined: unknown;
    try {
      combined = JSON.parse(textBlocks.join("\n"));
    } catch {
      return;
    }
    assertNoGodMode(combined, source);
  }
}

/** 宿主专用的生命周期工具调用入口，严禁被模型 tool_call 路径复用。 */
async function callHostLifecycleTool(
  mcp: Client,
  toolName: string,
  args: Record<string, unknown>,
  options: { auditGodMode?: boolean } = {},
) {
  if (!HOST_LIFECYCLE_ALLOWED_TOOLS.has(toolName)) {
    throw new Error(`[HOST_LIFECYCLE_VIOLATION] 不允许的宿主生命周期调用: ${toolName}`);
  }
  const res = await mcp.callTool({ name: toolName, arguments: args });
  if (options.auditGodMode !== false) {
    auditToolResponseForGodMode(extractTextBlocks(res), `host:${toolName}`);
  }
  return res;
}

/** 调用任意 OpenAI 兼容 /chat/completions 接口，带 AbortController 超时保护。 */
async function callOpenAiChat(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  tools: OpenAiToolDef[],
  temperature: number,
  timeoutMs: number = DEFAULT_LLM_TIMEOUT_MS,
) {
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`LLM API 请求超时 (${timeoutMs}ms)`));
  }, timeoutMs);

  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools,
        tool_choice: "auto",
        temperature,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`LLM API 请求失败 (${resp.status}): ${errText.slice(0, 500)}`);
    }

    const data = (await resp.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            type: "function";
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    if (!msg) {
      throw new Error(`LLM API 未返回有效消息: ${JSON.stringify(data).slice(0, 400)}`);
    }
    return msg;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`LLM API 请求超时 (${timeoutMs}ms): ${endpoint}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** 保持系统提示词 + 最近 N 条消息，并确保不截断成孤立的 tool 消息。 */
function trimMessages(messages: ChatMessage[], maxKeep: number): ChatMessage[] {
  if (messages.length <= maxKeep + 1) return messages;
  const system = messages[0];
  let tail = messages.slice(messages.length - maxKeep);
  while (tail.length > 0 && tail[0].role === "tool") {
    tail = tail.slice(1);
  }
  return [system, ...tail];
}

function buildSystemPrompt(mode: string, playerName: string, toolProfile: ToolProfileName): string {
  const base = [
    `你是正在游玩原版 Mindustry v8 (160.9) 的自主 AI 玩家，名字叫 ${playerName}。`,
    `你处于拟真模式（godMode=false，allowCheatTools=false，无作弊特权），当前工具轨道为 toolProfile=${toolProfile}，严格遵守核心资源、地形与建造距离约束。`,
    "坐标系原点 (0,0) 在左下角，x 向右递增，y 向上递增；朝向 0=东, 1=北, 2=西, 3=南。",
    "标准 Serpulo 生存与战役实战铁律（来自 skills/mindustry-player/SKILL.md）：",
    "1. 先观察局势：get_status / get_resources / get_map_overview / get_threats / get_chat_history；战役先 dismiss_hints 并确认未 paused。",
    "2. 科技树合规：先 get_tech_tree(status='available')，推荐顺序 conveyor -> mechanical-drill -> duo -> copper-wall / copper-wall-large -> junction -> router -> scatter。开新图前把能解锁的科技尽量都解锁了；避免在正在交战的地图里点研究（优先消耗当前地图库存），除非急需该图解锁的新资源（如冰冻森林的石墨 graphite）。",
    "3. 智能产线：优先用 auto_mine_vein(fillCluster=true) 尽快开发全图防线后方安全矿簇运入核心发育；绕障布线用 route_conveyor；放完必跑 inspect_logistics 并确认炮台 totalAmmo > 0。",
    "4. 防线选址：严禁把钻头放到防线前侧！前期地图敌人出生点有多个出口时使用「厚墙诱导/漏斗杀」——主防线优先用 2x2 大墙，2~3 层大铜墙严密封死其余路口到山壁，故意留一条 1 层大铜墙薄墙路口并集中全部炮台与供弹火力绞杀；没有修复投影（mender）前，损坏的墙在波次间隔中拆掉重造，避免伤害累计后防线被打穿；开波前务必 enemies==0 且关键波 save_game。",
    "5. 工厂复用：复杂工厂优先 search_schematic_library(onlyUnlocked=true, onlyAffordable=true) + place_library_schematic。",
    "6. 战斗纪律：绝不叠波（enemies==0 才推进），关键波前 save_game 留档；定期 wait_ticks 观察并及时回复聊天。",
  ];
  if (mode === "coop") {
    base.push(
      "你当前是以独立玩家账号加入多人房间，务必每轮留意 get_chat_history 中人类队友的消息与聊天记录 chatLogLines，并用 send_chat 简洁回复！不要随意拆除人类建造的建筑。",
    );
  }
  return base.join("\n");
}

async function main() {
  await loadDotEnv(path.join(repoRoot, "agent-runner", ".env"));
  const args = parseArgs(process.argv.slice(2));

  const profileConfig = loadToolProfileConfig();
  const toolProfile = parseToolProfile(
    args["tool-profile"] ?? process.env.TOOL_PROFILE,
    profileConfig.defaultProfile,
  );
  // 拟真评测硬红线：默认严格关闭作弊模式与作弊工具
  const godMode = false;
  const allowCheatTools = false;

  const baseUrl = args["base-url"] ?? process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:11434/v1";
  const apiKey = args["api-key"] ?? process.env.OPENAI_API_KEY ?? "ollama";
  const model = args.model ?? process.env.MODEL ?? "qwen2.5:14b";
  const mode = (args.mode ?? process.env.AGENT_MODE ?? "coop").toLowerCase();
  const playerName = args.name ?? process.env.PLAYER_NAME ?? "AI-Mate";
  const host = args.host ?? process.env.TARGET_HOST ?? "127.0.0.1";
  const port = Number(args.port ?? process.env.TARGET_PORT ?? "6567");
  const soloMap = args.map ?? process.env.SOLO_MAP ?? "Ancient Caldera";
  const maxSteps = normalizeMaxSteps(args["max-steps"] ?? process.env.MAX_STEPS ?? "40");
  const llmTimeoutMs = normalizeTimeoutMs(
    args["llm-timeout-ms"] ?? process.env.LLM_TIMEOUT_MS ?? String(DEFAULT_LLM_TIMEOUT_MS),
  );
  const stepDelayMs = Number(process.env.STEP_DELAY_MS ?? "1500");
  const maxHistory = Number(process.env.MAX_HISTORY_MESSAGES ?? "24");
  const temperature = Number(process.env.TEMPERATURE ?? "0.2");
  const enableVision = (args.vision ?? process.env.ENABLE_VISION ?? "false").toLowerCase() === "true";
  const keepOpen = args["keep-open"] === "true";

  const allowOptions = { enableVision, allowCheatTools };
  const expectedProfileTools = resolveProfileTools(profileConfig, toolProfile, allowOptions);

  console.log(
    `[agent-runner] 启动 | model=${model} | baseUrl=${baseUrl} | mode=${mode} | name=${playerName} | toolProfile=${toolProfile} | vision=${enableVision} | allowCheatTools=${allowCheatTools} | godMode=${godMode} | maxSteps=${maxSteps} | llmTimeoutMs=${llmTimeoutMs}`,
  );

  const transport = new StdioClientTransport({
    command: "node",
    args: [mcpEntry],
    stderr: "pipe",
  });
  const mcp = new Client({ name: "mindustry-agent-runner", version: "0.1.0" });
  await mcp.connect(transport);

  const shutdown = async () => {
    console.log("\n[agent-runner] 正在退出...");
    if (!keepOpen) {
      await callHostLifecycleTool(mcp, "leave_server", {}, { auditGodMode: false }).catch(() => {});
      await callHostLifecycleTool(
        mcp,
        "stop_runtime",
        { target: "all" },
        { auditGodMode: false },
      ).catch(() => {});
    }
    await mcp.close().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  // 1. 拉取工具列表并严格按 toolProfile 白名单过滤后暴露给模型
  const listed = await mcp.listTools();
  const openAiTools: OpenAiToolDef[] = listed.tools
    .filter((t) => isToolAllowed(profileConfig, toolProfile, t.name, allowOptions))
    .map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: (t.inputSchema as Record<string, unknown>) ?? { type: "object", properties: {} },
      },
    }));
  console.log(
    `[agent-runner] 已加载 ${openAiTools.length}/${expectedProfileTools.length} 个 ${toolProfile} 轨道 MCP 工具供 LLM 调度。`,
  );

  // 2. 宿主生命周期流程：启动隔离运行环境并进服 / 开图（与模型 tool_call 路径分离）
  if (mode === "coop") {
    await callHostLifecycleTool(mcp, "launch_client", { godMode });
    await callHostLifecycleTool(mcp, "join_server", { host, port, name: playerName });
    console.log(`[agent-runner] 正在以 ${playerName} 加入 ${host}:${port}...`);

    let connected = false;
    for (let i = 0; i < 40; i++) {
      const res = await callHostLifecycleTool(mcp, "player_status", {});
      const text = extractTextBlocks(res)[0] ?? "{}";
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed.isRemoteClient && parsed.inGame && parsed.hasUnit) {
        connected = true;
        break;
      }
      await sleep(350);
    }
    if (!connected) {
      throw new Error(`加入服务器 ${host}:${port} 超时，请确认房间已开启且版本为 v160.9。`);
    }
    await callHostLifecycleTool(mcp, "send_chat", {
      message: `大家好，我是 ${playerName}（模型：${model}），已进服待命！`,
    });
  } else {
    await callHostLifecycleTool(mcp, "launch_server", { godMode });
    await callHostLifecycleTool(mcp, "load_map", { mapName: soloMap, mode: "survival" });
    console.log(`[agent-runner] 已在隔离服务端开启 ${soloMap} 生存模式。`);
  }

  // 3. 自主决策循环（maxSteps 经 normalizeMaxSteps 保证为正整数 >= 1）
  let messages: ChatMessage[] = [
    { role: "system", content: buildSystemPrompt(mode, playerName, toolProfile) },
    {
      role: "user",
      content: "游戏已就绪。请先观察当前地图、核心位置、资源和聊天记录，制定并开始执行开荒第一步。",
    },
  ];

  let step = 0;
  while (step < maxSteps) {
    step++;
    messages = trimMessages(messages, maxHistory);
    console.log(`\n[step ${step}/${maxSteps}] 请求 LLM 决策...`);

    const assistantMsg = await callOpenAiChat(
      baseUrl,
      apiKey,
      model,
      messages,
      openAiTools,
      temperature,
      llmTimeoutMs,
    );

    if (assistantMsg.content) {
      console.log(`[AI] ${assistantMsg.content}`);
    }

    const toolCalls = assistantMsg.tool_calls ?? [];
    messages.push({
      role: "assistant",
      content: assistantMsg.content ?? null,
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    });

    if (toolCalls.length === 0) {
      // 模型未调用工具时，稍作等待并提醒它继续观察局势
      await sleep(stepDelayMs);
      messages.push({
        role: "user",
        content: "请调用工具检查最新战况、资源与聊天记录，继续推进建造/采矿/防守。",
      });
      continue;
    }

    for (const tc of toolCalls) {
      const fnName = tc.function.name;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }

      // 二次白名单硬拦截：越权 tool_call 绝不发往 MCP Server
      const access = checkToolAccess(profileConfig, toolProfile, fnName, allowOptions);
      if (!access.allowed) {
        const denyPayload = {
          ok: false,
          blocked: true,
          errorCode: access.reasonCode,
          tool: fnName,
          toolProfile,
          enableVision,
          allowCheatTools,
          message: access.message,
        };
        console.warn(`[agent-runner][AUDIT] 拒绝越权工具调用: ${JSON.stringify(denyPayload)}`);
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          name: fnName,
          content: JSON.stringify(denyPayload),
        });
        continue;
      }

      console.log(`  -> 工具调用 ${fnName}(${JSON.stringify(parsedArgs)})`);

      const toolRes = await mcp.callTool({ name: fnName, arguments: parsedArgs });
      const textBlocks = extractTextBlocks(toolRes);

      // 解析工具返回值并执行 godMode 污染审计；污染时立即抛错中止
      auditToolResponseForGodMode(textBlocks, `tool:${fnName}`);

      const textOut = textBlocks.join("\n") || "{}";
      // 截断超长工具结果避免爆上下文
      const clipped = textOut.length > 4500 ? `${textOut.slice(0, 4500)}\n...(已截断)` : textOut;
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: fnName,
        content: clipped,
      });
    }

    await sleep(stepDelayMs);
  }

  console.log(`[agent-runner] 已达到 maxSteps=${maxSteps}，结束运行。`);
  await shutdown();
}

main().catch((err) => {
  if (err instanceof GodModeViolationError) {
    console.error(`[agent-runner][FATAL][${err.code}]`, err.message);
  } else {
    console.error("[agent-runner] 运行错误:", err);
  }
  process.exit(1);
});

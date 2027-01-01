import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  BridgeClient,
  BridgeRpcError,
  type BridgeRpcReply,
  type BridgeSessionEnvelope,
} from "./bridgeClient.js";
import { resolveRuntimePaths, RuntimeManager } from "./runtimeManager.js";
import {
  computeMultiTargetProductionDemand,
  computeProductionDemand,
  type ProductionDemandInput,
  type ProductionDemandNode,
  type ProductionMultiTargetResult,
  type ProductionResourceDemandSummary,
} from "./cmp/productionDemand.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");

const schematicLibraryRoot = path.join(repoRoot, "schematics-library");
const schematicLibraryRebuildGuidance =
  "请将自己有权使用的 .msch 文件按来源放入 .local/schematic-sources/<来源名>/，使用 JDK 17 和匹配版本的 runtime/jars/server-release.jar 重新编译并运行 scripts/SchematicIndexer.java，先输出到新的暂存目录，不要覆盖已有本地库。索引器不会审核版权或授权；没有蓝图库时，普通 place_schematic 的 Base64 接口仍可用。";

/** 从本地蓝图库读取文件，并为缺库或缺失的索引文件提供重建指引。 */
async function readSchematicLibraryFile(relativePath: string): Promise<Buffer> {
  try {
    return await fs.readFile(path.join(schematicLibraryRoot, relativePath));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      if (relativePath === "catalog.json") {
        throw new Error(
          `本地蓝图库 catalog.json 不存在（${path.join(schematicLibraryRoot, relativePath)}）。${schematicLibraryRebuildGuidance}`,
        );
      }
      throw new Error(
        `蓝图库索引记录的 .msch 文件不存在（${relativePath}）。${schematicLibraryRebuildGuidance}`,
      );
    }
    throw error;
  }
}

/** 读取并解析本地蓝图库索引。 */
async function readSchematicLibraryCatalog<T>(): Promise<T> {
  const raw = await readSchematicLibraryFile("catalog.json");
  try {
    return JSON.parse(raw.toString("utf8")) as T;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(
        `本地蓝图库 catalog.json 的 JSON 格式损坏（${path.join(schematicLibraryRoot, "catalog.json")}）。${schematicLibraryRebuildGuidance}`,
      );
    }
    throw error;
  }
}

const runtimePaths = resolveRuntimePaths(repoRoot);
const runtimeManager = new RuntimeManager(runtimePaths);
export const bridgeClient = new BridgeClient([
  runtimePaths.serverBridgeFile,
  runtimePaths.clientBridgeFile,
]);

export const server = new McpServer({
  name: "mindustry-mcp",
  version: "0.1.0",
});

/** 只在普通业务对象没有同名字段时附加顶层会话信封。 */
function attachBridgeSession(data: unknown, session: BridgeSessionEnvelope | null): unknown {
  if (!session || data === null || typeof data !== "object" || Array.isArray(data)) return data;
  const prototype = Object.getPrototypeOf(data);
  if (prototype !== Object.prototype && prototype !== null) return data;
  if (Object.prototype.hasOwnProperty.call(data, "bridgeSession")) return data;
  return { ...data, bridgeSession: session };
}

/** 统一把结果包装为 MCP JSON 文本响应，并透传 Bridge 会话信封。 */
export function jsonResult(data: unknown) {
  let output = data;
  if (isBridgeRpcReply(data)) {
    output = attachBridgeSession(data.result, data.session);
  }
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(output, null, 2),
      },
    ],
  };
}

/** 识别 bridgeClient.callWithEnvelope 返回的传输包装。 */
function isBridgeRpcReply(data: unknown): data is BridgeRpcReply<unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (!("result" in data) || !("session" in data)) return false;
  const session = (data as { session?: unknown }).session;
  return session === null || (
    typeof session === "object" &&
    !Array.isArray(session) &&
    typeof (session as BridgeSessionEnvelope).worldSessionId === "string" &&
    typeof (session as BridgeSessionEnvelope).timestamp === "string"
  );
}

/** 统一错误返回。 */
function errorResult(err: unknown) {
  const message =
    err instanceof BridgeRpcError
      ? err.message
      : err instanceof Error
        ? err.message
        : String(err);
  const errorData: { ok: false; error: string; bridgeSession?: BridgeSessionEnvelope } = {
    ok: false,
    error: message,
  };
  if (err instanceof BridgeRpcError && err.session) {
    errorData.bridgeSession = err.session;
  }
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(errorData, null, 2),
      },
    ],
  };
}

/** 包装工具处理器，统一捕获异常。 */
function wrapTool<T>(fn: (args: T) => Promise<unknown>) {
  return async (args: T) => {
    try {
      const result = await fn(args);
      return jsonResult(result);
    } catch (err) {
      return errorResult(err);
    }
  };
}

// ---------- 运行时生命周期工具 ----------

server.tool(
  "launch_server",
  "启动纯净隔离的官方 Mindustry v160.9 无头服务端 (server-release.jar)，自动部署 Bridge 插件并等待桥接就绪。不会触碰你的 Steam 存档或已有 Mod。",
  {
    godMode: z
      .boolean()
      .optional()
      .describe("是否以 godMode 启动（默认 false，即拟真模式）。"),
  },
  wrapTool(async ({ godMode }) => {
    return await runtimeManager.launchServer({ godMode: godMode ?? false });
  }),
);

server.tool(
  "launch_client",
  "启动纯净隔离的官方 Mindustry v160.9 桌面客户端 (Mindustry.jar)，使用独立 APPDATA 目录，完全隔离 Steam 存档与已有 Mod。",
  {
    godMode: z
      .boolean()
      .optional()
      .describe("是否以 godMode 启动（默认 false，即拟真模式）。"),
  },
  wrapTool(async ({ godMode }) => {
    return await runtimeManager.launchClient({ godMode: godMode ?? false });
  }),
);

server.tool(
  "stop_runtime",
  "停止由本 MCP 启动的隔离 Mindustry 服务端/客户端进程。",
  {
    target: z
      .enum(["server", "client", "all"])
      .default("all")
      .describe("停止目标：server、client 或 all。"),
  },
  wrapTool(async ({ target }) => {
    bridgeClient.disconnect();
    return await runtimeManager.stop(target);
  }),
);

server.tool(
  "get_runtime_logs",
  "查看受控隔离 Mindustry 服务端或客户端的最近日志输出，用于排查启动或加载问题。",
  {
    target: z.enum(["server", "client"]).default("server"),
  },
  wrapTool(async ({ target }) => ({
    target,
    lines: runtimeManager.getRecentLogs(target),
  })),
);

// ---------- Phase 1 Bridge 基础状态与控制工具 ----------

server.tool(
  "ping_bridge",
  "检查与 Mindustry 游戏内 Bridge 插件的连接、版本、是否 headless、当前 godMode 状态以及已注册方法列表。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("ping")),
);

server.tool(
  "get_status",
  "获取当前游戏状态摘要（menu/playing/paused、模式、地图名、波次、倒计时、敌方数量、核心血量与位置、是否开启 godMode）。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("get_status")),
);

server.tool(
  "get_game_state",
  "获取详细对局状态（含 rules、各阵营核心/建筑/单位计数、以及接下来 4 波的敌军刷新预报）。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("get_game_state")),
);

server.tool(
  "get_resources",
  "获取指定阵营（默认为玩家默认阵营）核心的共享库存、容量上限及非零资源占比。",
  {
    team: z
      .string()
      .optional()
      .describe("可选阵营名称（如 sharded、crux）或编号，留空则取 defaultTeam。"),
  },
  wrapTool(async ({ team }) => await bridgeClient.callWithEnvelope("get_resources", team ? { team } : {})),
);

server.tool(
  "list_maps",
  "列出当前隔离实例中的所有可用地图（含尺寸、作者、模式兼容性）。",
  {
    filter: z
      .enum(["all", "default", "custom"])
      .default("all")
      .describe("筛选地图类型：all / default / custom。"),
  },
  wrapTool(async ({ filter }) => await bridgeClient.callWithEnvelope("list_maps", { filter })),
);

server.tool(
  "load_map",
  "加载指定地图并开局（服务端模式下会自动打开联机端口，方便纯净客户端连入观战）。",
  {
    mapName: z.string().min(1).describe("地图名称或文件名（支持精确与模糊匹配）。"),
    mode: z
      .enum(["survival", "attack", "sandbox", "pvp", "editor"])
      .default("survival")
      .describe("游戏模式，默认 survival（适合 Serpulo 生存塔防开荒）。"),
  },
  wrapTool(async ({ mapName, mode }) => await bridgeClient.callWithEnvelope("load_map", { mapName, mode })),
);

server.tool(
  "list_sectors",
  "列出所有预设战役扇区（含行星、难度、攻占波次 captureWave、是否已占领/有存档）。",
  {
    planet: z.string().optional().describe("可选行星名筛选（如 serpulo、erekir）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("list_sectors", params)),
);

server.tool(
  "play_sector",
  "[客户端模式] 在隔离新号窗口中进入指定战役扇区（如 groundZero 零号地区、frozenForest 冰封森林）。异步加载，请随后轮询 get_game_state。",
  {
    name: z.string().default("groundZero").describe("扇区预设名，如 groundZero、frozenForest、craters。"),
    resetSave: z.boolean().optional().describe("是否删除该扇区已有隔离存档并全新开荒。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("play_sector", params)),
);

server.tool(
  "get_tech_tree",
  "查询战役科技树节点（含父节点、是否已解锁、前置是否满足、剩余研究材料与当前核心是否足够研究）。",
  {
    planet: z.string().optional().describe("行星名筛选（默认当前行星，如 serpulo、erekir）。"),
    status: z.enum(["all", "unlocked", "available", "locked"]).default("all"),
    query: z.string().optional().describe("名称包含关键字（如 drill、conveyor、duo、scatter）。"),
    limit: z.number().int().min(1).max(200).optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_tech_tree", params)),
);

server.tool(
  "research_tech",
  "拟真研究解锁指定科技树节点：校验前置节点、目标与核心库存并扣除研究材料差额，触发原生解锁刷新建造栏 HUD。开启 godMode 后可跳过前置与消耗。",
  {
    name: z.string().min(1).describe("科技节点内容名（如 mechanical-drill、conveyor、duo、scatter）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("research_tech", params)),
);

server.tool(
  "dismiss_hints",
  "[客户端模式] 清空并隐藏原版新手教学提示框，避免教学提示遮挡画面或反复触发自动暂停。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("dismiss_hints")),
);

// ---------- Phase 7 智能产线规划、物流自检与本地蓝图库工具 ----------

server.tool(
  "route_conveyor",
  "A* 静态方向预检后自动布线：仅把当前快照可证明的直向传送带接收、目标静态接收、地形、占位、科技禁令与材料预算作为可行依据；不能证明的弯折/接收关系会拒绝。dryRun=true 返回 PREVIEW；前台施工返回 QUEUED，服务端读回实体和朝向后返回 COMPLETED。ok/routed 仅在 PREVIEW、QUEUED、COMPLETED 为 true；FAILED/UNKNOWN 均为 false。失败 partial 说明已有可确认副作用；COMPLETED 不代表实测连续物流。",
  {
    x1: z.number().int(),
    y1: z.number().int(),
    x2: z.number().int(),
    y2: z.number().int(),
    block: z.string().default("conveyor").describe("物品传送带方块名（如 conveyor、titanium-conveyor、armored-conveyor）；静态连通验证不接受液体管道。"),
    allowJunction: z.boolean().default(true).describe("允许在穿越已有垂直传送带时自动插 junction（若已解锁）。"),
    dryRun: z.boolean().default(false).describe("仅计算并预览路径长度，不实际放置。"),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("route_conveyor", params)),
);

server.tool(
  "auto_mine_vein",
  "矿簇采矿宏：按 layout 选择自动、纵/横梳状或 2x2 桥阵；覆盖只统计目标连通矿簇与钻头有效覆盖的交集并去重。桥阵先锁定整组钻头足迹，普通路径允许转弯并优先；后续支路汇入已证明可达目标的共享物流网络，避免重复新建主干。桥只在跨越障碍、不可安全升级的既有物流或保护目标矿格时使用，每条新钻头支路最多一跳，整批最多八对桥。返回分原因 skipDiagnostics，同时保留 skippedCount。桥端以 Point2.pack 配置发送端指向接收端的单向链接并读回 link/linkValid。BFS 最多扫描 400 格，clusterTruncated=true 时覆盖率只代表已扫描子集。PREVIEW 仅由 route_conveyor(dryRun=true) 支持；前台 QUEUED 只表示 BuildPlan 已受理，服务端只有预期实体和桥链接读回通过才返回 COMPLETED；FAILED/UNKNOWN 不得当成功。",
  {
    ore: z.string().default("copper").describe("目标矿物名（copper/lead/coal/titanium/thorium/sand/scrap）。"),
    drill: z.string().default("mechanical-drill").describe("钻头方块名。"),
    belt: z.string().default("conveyor").describe("连接传送带名。"),
    maxDrills: z.number().int().min(1).max(32).default(16).describe("最多放置多少台钻头（默认 16，足以铺满整片开荒大矿簇）。"),
    minCoverage: z.number().int().min(1).max(9).default(2).describe("允许放钻头的最低矿格覆盖数（如 2 表示 2x2 钻头至少覆盖 2 格矿，充分利用边缘）。"),
    layout: z.enum(["auto", "comb-v-sandwich", "comb-h-sandwich", "bridge-lattice-2x2"]).default("auto").describe("auto 保留既有 fillCluster 自动排布；梳状模式指定竖向/横向走廊；bridge-lattice-2x2 需要 connectToCore=true，整组先预留钻位，普通带允许转弯并优先，必要时使用有明确用途且受八对上限约束的 bridge-conveyor。"),
    fillCluster: z.boolean().default(true).describe("是否整簇对齐密铺并自动留传送带走廊。"),
    mergeToBelt: z.boolean().default(true).describe("钻头出口是否优先就近汇流至已有传送带主干。"),
    connectToCore: z.boolean().default(true),
    allowJunction: z.boolean().default(true),
    centerX: z.number().int().optional(),
    centerY: z.number().int().optional(),
    targetX: z.number().int().optional(),
    targetY: z.number().int().optional(),
    searchRadius: z.number().int().min(12).max(80).optional(),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("auto_mine_vein", params)),
);

server.tool(
  "inspect_logistics",
  "全图物流与产线自检：检测钻头出口悬空、传送带断头/对顶、炮台 0 弹药、工厂缺电等问题并给出精准坐标。",
  {
    team: z.string().optional(),
    limit: z.number().int().min(10).max(200).optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("inspect_logistics", params)),
);

server.tool(
  "search_schematic_library",
  "检索本地蓝图库（schematics-library/catalog.json），支持按分类、关键词、尺寸筛选，以及过滤当前核心买得起/当前科技树已解锁的蓝图。",
  {
    category: z
      .string()
      .optional()
      .describe("分类筛选：graphite / silicon / glass / plastanium / surge / phase / cryofluid / coal / power / turret / drill / unit / logic / storage / other。"),
    query: z.string().optional().describe("按名称或包含方块关键字筛选。"),
    maxWidth: z.number().int().min(1).optional(),
    maxHeight: z.number().int().min(1).optional(),
    onlyAffordable: z.boolean().optional().describe("仅返回当前核心库存足以建造的蓝图。"),
    onlyUnlocked: z.boolean().optional().describe("仅返回所有方块均已在科技树中解锁的蓝图。"),
    limit: z.number().int().min(1).max(50).default(15),
  },
  wrapTool(async ({ category, query, maxWidth, maxHeight, onlyAffordable, onlyUnlocked, limit }) => {
    const catalog = await readSchematicLibraryCatalog<{
      totalValid: number;
      generatedAt: string;
      items: Array<{
        id: string;
        name: string;
        source: string;
        category: string;
        width: number;
        height: number;
        tileCount: number;
        keyBlocks: string[];
        requirements: Record<string, number>;
        file: string;
      }>;
    }>();

    let coreItems: Record<string, number> | null = null;
    let bridgeSession: BridgeSessionEnvelope | null = null;
    if (onlyAffordable) {
      try {
        const reply = await bridgeClient.callWithEnvelope<{ items?: Record<string, number> }>("get_resources");
        const res = reply.result;
        bridgeSession = reply.session;
        coreItems = res.items ?? {};
      } catch {
        coreItems = null;
      }
    }

    let unlockedSet: Set<string> | null = null;
    if (onlyUnlocked) {
      try {
        const reply = await bridgeClient.callWithEnvelope<{ nodes?: Array<{ name: string }> }>("get_tech_tree", {
          status: "unlocked",
          limit: 200,
        });
        const tech = reply.result;
        bridgeSession = reply.session ?? bridgeSession;
        unlockedSet = new Set((tech.nodes ?? []).map((n) => n.name));
      } catch {
        unlockedSet = null;
      }
    }

    const q = query?.trim().toLowerCase() ?? "";
    const cat = category?.trim().toLowerCase() ?? "";
    const matched = catalog.items.filter((item) => {
      if (cat && item.category.toLowerCase() !== cat) return false;
      if (maxWidth && item.width > maxWidth) return false;
      if (maxHeight && item.height > maxHeight) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.keyBlocks.some((b) => b.toLowerCase().includes(q)) &&
        !item.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (onlyAffordable && coreItems) {
        for (const [resName, amt] of Object.entries(item.requirements)) {
          if ((coreItems[resName] ?? 0) < amt) return false;
        }
      }
      if (onlyUnlocked && unlockedSet) {
        for (const blk of item.keyBlocks) {
          if (!unlockedSet.has(blk)) return false;
        }
      }
      return true;
    });

    // 默认优先紧凑实用蓝图
    matched.sort((a, b) => a.width * a.height - b.width * b.height);
    return {
      result: {
        totalCatalog: catalog.totalValid,
        matchedCount: matched.length,
        returnedCount: Math.min(limit, matched.length),
        items: matched.slice(0, limit),
      },
      session: bridgeSession,
    };
  }),
);

server.tool(
  "place_library_schematic",
  "从本地蓝图库（schematics-library/）读取指定 id 的已校验蓝图并放置到 (x, y)，自动严格执行拟真扣费与科技树解锁检查。",
  {
    id: z.string().min(1).describe("search_schematic_library 返回的蓝图 id。"),
    x: z.number().int(),
    y: z.number().int(),
    team: z.string().optional(),
  },
  wrapTool(async ({ id, x, y, team }) => {
    const catalog = await readSchematicLibraryCatalog<{
      items: Array<{ id: string; name: string; file: string; base64?: string }>;
    }>();
    const found = catalog.items.find((item) => item.id === id);
    if (!found) {
      throw new Error(`未在蓝图库中找到 id: ${id}`);
    }
    let b64 = found.base64;
    if (!b64) {
      const buf = await readSchematicLibraryFile(found.file);
      b64 = buf.toString("base64");
    }
    return await bridgeClient.callWithEnvelope("place_schematic", { base64: b64, x, y, ...(team ? { team } : {}) });
  }),
);

server.tool(
  "set_paused",
  "暂停或继续当前对局。",
  {
    paused: z.boolean().describe("true 为暂停，false 为继续。"),
  },
  wrapTool(async ({ paused }) => await bridgeClient.callWithEnvelope("set_paused", { paused })),
);

server.tool(
  "set_god_mode",
  "显式切换双模式权限：false 为拟真模式（默认），true 为上帝/调试模式（解锁 god_* 工具）。",
  {
    enabled: z.boolean().describe("是否开启 godMode。"),
  },
  wrapTool(async ({ enabled }) => await bridgeClient.callWithEnvelope("set_god_mode", { enabled })),
);

server.tool(
  "god_skip_wave",
  "[需开启 godMode] 立即跳过当前波次倒计时并触发下一波。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("god_skip_wave")),
);

server.tool(
  "get_server_info",
  "获取运行环境详情（数据目录、Mod 目录、已加载 Mod 列表、游戏端口、在线玩家列表），用于确认环境隔离状态。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("get_server_info")),
);

// ---------- Phase 2 空间感知与内容百科工具 ----------

server.tool(
  "get_map_overview",
  "获取低 Token 高信息密度的地图全局概览：降采样 ASCII 地形图、核心与敌军刷怪点坐标、以及按距主核心排序的矿脉 BFS 聚类。",
  {
    maxAsciiSize: z
      .number()
      .int()
      .min(16)
      .max(64)
      .optional()
      .describe("ASCII 概览图最大边长（16~64，默认 48）。"),
    minClusterSize: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe("忽略小于该格数的零碎矿点（默认 4）。"),
    maxClustersPerOre: z
      .number()
      .int()
      .min(1)
      .max(20)
      .optional()
      .describe("每种矿物最多返回多少个最近矿脉聚类（默认 5）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_map_overview", params)),
);

server.tool(
  "query_area",
  "查询指定矩形区域（最大 40x40=1600 格）的 1:1 ASCII 网格、建筑列表、矿脉/墙体/地板汇总；detailLevel=full 时额外返回每格明细。",
  {
    x: z.number().int().describe("左下角 x 坐标。"),
    y: z.number().int().describe("左下角 y 坐标。"),
    width: z.number().int().min(1).max(40).default(16).describe("区域宽度（1~40）。"),
    height: z.number().int().min(1).max(40).default(16).describe("区域高度（1~40）。"),
    detailLevel: z
      .enum(["summary", "full"])
      .default("summary")
      .describe("summary 返回聚合+建筑清单，full 额外返回逐格地板/矿脉明细。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("query_area", params)),
);

server.tool(
  "get_buildings",
  "按阵营、方块名、分类或矩形范围筛选建筑，返回按类型聚合计数及实例明细。",
  {
    team: z.string().optional().describe("阵营名（默认 defaultTeam），传 'all' 查全部阵营。"),
    blockName: z.string().optional().describe("方块名包含关键字（如 drill、duo、conveyor）。"),
    category: z.string().optional().describe("分类（turret/production/distribution/defense/power/crafting/units/effect/liquid/logic）。"),
    includeItems: z.boolean().optional().describe("是否返回每个建筑内部物品与液体库存。"),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    width: z.number().int().min(1).optional(),
    height: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).max(300).optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_buildings", params)),
);

server.tool(
  "get_units",
  "筛选场上单位（all / ally / enemy 或指定阵营），返回按阵营和类型聚合计数及单位详情。",
  {
    team: z.string().optional().describe("all（默认）、ally、enemy 或具体阵营名。"),
    unitType: z.string().optional().describe("单位类型包含关键字（如 dagger、flare）。"),
    limit: z.number().int().min(1).max(300).optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_units", params)),
);

server.tool(
  "get_threats",
  "Serpulo 生存塔防威胁态势分析：存活敌军及最近 8 个威胁、刷怪点方位与距离、未来 N 波预告（含空军预警）、己方炮台/墙/钻头与电网收支摘要。",
  {
    futureWaves: z
      .number()
      .int()
      .min(1)
      .max(15)
      .optional()
      .describe("预告未来波次数（默认 5）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_threats", params)),
);

// ---------- Wave 2B 观测、操作追踪与批处理工具 ----------

server.tool(
  "inspect_power_network",
  "检查指定阵营的独立电网连通组件、供需与成员建筑；memberLimit 可设为 1..200。",
  {
    team: z.string().optional().describe("可选阵营名或编号，留空时使用当前 defaultTeam。"),
    memberLimit: z.number().int().min(1).max(200).optional().describe("每个电网组件最多返回的成员数（1..200）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("inspect_power_network", params)),
);

server.tool(
  "get_factories",
  "读取当前地图工厂、钻头和生产建筑状态，并返回当前客户端可见的建造队列摘要。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("get_factories")),
);

server.tool(
  "get_defense_status",
  "读取指定阵营的炮台弹药、墙体与逐电网防御供电摘要；memberLimit 可设为 1..200。",
  {
    team: z.string().optional().describe("可选阵营名或编号，留空时使用当前 defaultTeam。"),
    memberLimit: z.number().int().min(1).max(200).optional().describe("每个电网组件最多返回的成员数（1..200）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_defense_status", params)),
);

server.tool(
  "get_event_history",
  "读取当前世界会话的近期建造、拆除、单位摧毁、波次与研究事件；切图后旧会话记录会清空。",
  {
    sinceSeq: z.number().int().min(0).optional().describe("只返回序号大于该值的事件。"),
    eventType: z.string().optional().describe("可选事件类型：block_destroy、block_build_end、unit_destroy、wave、research。"),
    limit: z.number().int().min(1).max(200).optional().describe("最多返回 1..200 条事件。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_event_history", params)),
);

server.tool(
  "get_production_stats",
  "读取当前世界会话的生产速率窗口、核心库存净变化与覆盖情况；精确逐次产出在桥接层不可用时会明确标记为 unavailable。",
  {
    windowTicks: z.number().int().optional().describe("统计窗口模拟 tick 数；省略时使用服务端默认值。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_production_stats", params)),
);

server.tool(
  "get_operation",
  "按 operationId 查询动作的最新状态、验收结果与失败原因；支持确认 QUEUED 操作后来是否真实完成。",
  {
    operationId: z.string().min(1).describe("动作回执中的 operationId。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_operation", params)),
);

server.tool(
  "list_operations",
  "按数量、世界会话或状态筛选近期动作记录。",
  {
    limit: z.number().int().min(0).optional().describe("最多返回的操作数；省略时使用服务端默认值。"),
    worldSessionId: z.string().optional().describe("按世界会话 ID 筛选。"),
    status: z.string().optional().describe("按操作状态筛选，如 QUEUED、RUNNING、COMPLETED、FAILED 或 UNKNOWN。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("list_operations", params)),
);

server.tool(
  "batch_actions",
  "按顺序执行 place_block、deconstruct、configure_block 动作并逐项返回状态。单批硬上限为 100 项；超过 100 项整批拒止且地图不变。",
  {
    actions: z.array(z.discriminatedUnion("type", [
      z.object({
        type: z.literal("place_block"),
        block: z.string().min(1),
        x: z.number().int(),
        y: z.number().int(),
        rotation: z.number().int().min(0).max(3).optional(),
        team: z.string().optional(),
        skipValidation: z.boolean().optional(),
      }).passthrough(),
      z.object({
        type: z.literal("deconstruct"),
        x: z.number().int(),
        y: z.number().int(),
        team: z.string().optional(),
      }).passthrough(),
      z.object({
        type: z.literal("configure_block"),
        x: z.number().int(),
        y: z.number().int(),
        value: z.string(),
      }).passthrough(),
    ])).min(1).describe("按顺序执行的动作数组；单批硬上限 100 项，超限由服务端整批拒止，不能静默截断。"),
    stopOnError: z.boolean().optional().describe("失败后是否将后续项标记为未执行；默认 true。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("batch_actions", params)),
);

server.tool(
  "get_content_info",
  "查询游戏百科数据：方块建造配方/尺寸/耗电/产能/钻头等级/炮台射程与弹药、单位属性、物品硬度/燃料属性或液体属性。",
  {
    kind: z.enum(["block", "unit", "item", "liquid"]).default("block"),
    name: z.string().optional().describe("名称包含关键字（如 duo、mechanical-drill、copper）。"),
    category: z.string().optional().describe("仅 block 有效：按分类筛选（turret/production/distribution/defense/power/crafting 等）。"),
    includeAll: z.boolean().optional().describe("是否包含当前地图禁用或非当前行星环境的方块。"),
    limit: z.number().int().min(1).max(200).optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_content_info", params)),
);

// ---------- 原版知识生产链查询 ----------

server.tool(
  "get_production_chain",
  "查询原版资源分类、直接生产配方、用途反查、最低钻头等级与有界上游二分依赖图；结果明确标注 planetScope。",
  {
    name: z.string().min(1).describe("资源内部名，如 copper、graphite、silicon 或 water。"),
    kind: z
      .enum(["item", "liquid", "unit"])
      .optional()
      .describe("资源类型；留空时按 item、liquid、unit 顺序自动推断。"),
    planet: z
      .enum(["serpulo", "erekir", "all"])
      .default("all")
      .describe("行星知识范围，默认 all；Bridge 响应会回传 planetScope。"),
    maxDepth: z.number().int().min(0).max(16).default(8).describe("上游图最大深度，默认 8，最高 16。"),
    maxNodes: z.number().int().min(1).max(512).default(256).describe("上游图最大节点数，默认 256，最高 512。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_production_chain", params)),
);

// ---------- Wave 7 只读计算与预检工具（computedModelTools） ----------

const productionQuantitySchema = z.object({
  resourceId: z.string().nullable(),
  type: z.enum(["item", "liquid", "power", "heat", "unit", "block", "unknown"]),
  value: z.number().nullable(),
  basis: z.enum(["perCraft", "perSecond"]).nullable(),
  outputMode: z.enum(["co_product", "exclusive", "probabilistic"]).nullable().optional(),
});

const productionRecipeSchema = z.object({
  id: z.string().min(1),
  producer: z.string().nullable().optional(),
  craftTimeSeconds: z.number().nullable(),
  status: z.enum(["verified", "conditional", "unknown"]).nullable().optional(),
  inputs: z.array(productionQuantitySchema),
  outputs: z.array(productionQuantitySchema),
});

const additionalTargetSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, "id 限 1～64 位 ASCII 字母、数字、下划线或短横线"),
  resourceId: z.string(),
  targetPerSecond: z.number().finite().positive(),
}).strict();

const materialId = /^(item|liquid):\S+$/;
const multiResponseLimit = 2 * 1024 * 1024;

function numericError(resourceId: string, location: string): never {
  throw new RangeError(`MULTI_NUMERIC_RANGE ${resourceId} 在 ${location} 超出安全数值范围，请调整速率或配方。`);
}

function computeDemandTool(params: ProductionDemandInput & { additionalTargets?: z.infer<typeof additionalTargetSchema>[] }) {
  if (params.additionalTargets === undefined) return computeProductionDemand(params);

  const { recipes, maxDepth = 4, maxBranches = 8 } = params;
  if (maxDepth > 4) throw new RangeError("联算 maxDepth 必须为 0..4。");
  if (maxBranches > 8) throw new RangeError("联算 maxBranches 必须为 1..8。");
  if (recipes.length > 64) throw new RangeError("联算最多允许 64 个配方。");
  function checkName(value: string | null | undefined) {
    if (value && value.length > 128) throw new RangeError("联算标识及名称最多 128 个 UTF-16 码元。");
  }
  for (const recipe of recipes) {
    checkName(recipe.id);
    checkName(recipe.producer);
    if (recipe.inputs.length > 4 || recipe.outputs.length > 4) {
      throw new RangeError(`联算配方 ${recipe.id} 的输入、输出各最多 4 项。`);
    }
    for (const quantity of [...recipe.inputs, ...recipe.outputs]) checkName(quantity.resourceId);
  }
  const targets = [
    { id: "primary", resourceId: params.targetResourceId, targetPerSecond: params.targetPerSecond },
    ...params.additionalTargets,
  ];
  const ids = new Set<string>();
  for (const { id, resourceId, targetPerSecond } of targets) {
    if (ids.has(id)) throw new TypeError(`联算目标 id 必须唯一，primary 为主目标保留，重复项为 ${id}。`);
    ids.add(id);
    checkName(resourceId);
    if (!materialId.test(resourceId)) throw new TypeError(`${id} 的 resourceId 须为 item: 或 liquid: 加无空白的非空名称。`);
    if (!Number.isFinite(targetPerSecond)) throw new RangeError(`${id} 的 targetPerSecond 必须为有限正数。`);
  }
  if (Buffer.byteLength(JSON.stringify(params)) > 64 * 1024) {
    throw new RangeError("联算投影输入的紧凑 UTF-8 JSON 不得超过 64 KiB。");
  }

  // 仅检查显式目标之和，避免核心把溢出折成与缺证相同的 null。
  const totals = new Map<string, number>();
  for (const { id, resourceId, targetPerSecond } of targets) {
    const total = (totals.get(resourceId) ?? 0) + targetPerSecond;
    if (!Number.isFinite(total)) numericError(resourceId, id);
    totals.set(resourceId, total);
  }
  const result = computeMultiTargetProductionDemand({ targets, recipes, maxDepth, maxBranches });
  const response = { mode: "multi", ...result };
  const minimum = checkFiniteNumbers(response);
  checkSharedDemand(response);
  if (minimum > multiResponseLimit || Buffer.byteLength(JSON.stringify(response, null, 2)) > multiResponseLimit) {
    throw new RangeError("联算响应超过 2 MiB，请缩小目标数、深度或分支数后重试。");
  }
  return response;
}

function checkFactoryCount(node: ProductionDemandNode | ProductionResourceDemandSummary, location: string) {
  const { requiredPerSecond, outputPerFactoryPerSecond, factoryCount, ceilCount, producedPerSecond } = node;
  if (requiredPerSecond === null || requiredPerSecond <= 0 ||
      outputPerFactoryPerSecond === null || outputPerFactoryPerSecond <= 0) return;
  if (factoryCount === null || !Number.isFinite(factoryCount) || factoryCount <= 0 ||
      ceilCount === null || !Number.isSafeInteger(ceilCount) || ceilCount <= 0 ||
      producedPerSecond === null || !Number.isFinite(producedPerSecond) || producedPerSecond <= 0) {
    numericError(node.resourceId, location);
  }
}

function checkSharedDemand(result: ProductionMultiTargetResult) {
  // 缺证延迟至所有组合检查完毕再报告，任一组合数值异常均优先。
  let incomplete: string | undefined;
  function inspect(node: ProductionDemandNode, targetId: string, path: string[]) {
    checkFactoryCount(node, targetId);
    for (const input of node.inputs) {
      const { type, resourceId, requiredPerSecond, upstream } = input;
      if ((type === "item" || type === "liquid") && requiredPerSecond !== 0 &&
          (!resourceId || !materialId.test(resourceId) || !resourceId.startsWith(type + ":"))) {
        incomplete ??= JSON.stringify({
          code: "INVALID_RESOURCE_TYPE", resourceId, targetIds: [targetId], path: [...path, resourceId],
        });
      }
      if (upstream) inspect(upstream, targetId, [...path, upstream.resourceId]);
    }
  }

  for (const branch of result.branches) {
    const positive = new Set<string>();
    for (const row of branch.resources) {
      checkFactoryCount(row, `${branch.id}/${row.targetIds.join(",")}`);
      if ((row.requiredPerSecond ?? 0) > 0 || (row.factoryCount ?? 0) > 0 || (row.ceilCount ?? 0) > 0) {
        positive.add(row.resourceId);
      }
    }
    for (const row of [...branch.resources, ...branch.utilities]) {
      if (row.reasonCodes.includes("NUMERIC_OVERFLOW")) {
        numericError(row.resourceId ?? row.type, `${branch.id}/${row.targetIds.join(",")}`);
      }
    }
    for (const { code, resourceId, targetIds, path } of branch.issues) {
      if (code === "NUMERIC_OVERFLOW") numericError(resourceId, `${branch.id}/${targetIds.join(",")}`);
      if ((code === "UNKNOWN_RATE" || code === "INVALID_RESOURCE_TYPE") && positive.has(resourceId)) {
        incomplete ??= JSON.stringify({ code, resourceId, targetIds, path });
      }
    }
    for (const { root, targetId } of branch.roots) inspect(root, targetId, [root.resourceId]);
  }
  for (const issue of result.issues) {
    if (issue.code === "NUMERIC_OVERFLOW") numericError(issue.resourceId, issue.targetIds.join(","));
  }
  if (incomplete) throw new Error(`MULTI_INCOMPLETE_DEMAND ${incomplete}，请补齐消耗证据或缩小请求后重试。`);
}

// 非有限数经 JSON 序列化会变为 null。先遍历整树，同时用键名与字符串长度估算字节数下界。
function checkFiniteNumbers(response: ProductionMultiTargetResult): number {
  let minimum = 0;
  function visit(value: unknown, path: string, resourceId: string) {
    if (typeof value === "number" && !Number.isFinite(value)) numericError(resourceId, path);
    if (typeof value === "string") minimum += value.length;
    if (Array.isArray(value)) {
      value.forEach((child, index) => visit(child, `${path}[${index}]`, resourceId));
    } else if (value && typeof value === "object") {
      if ("resourceId" in value && typeof value.resourceId === "string") resourceId = value.resourceId;
      for (const [key, child] of Object.entries(value)) {
        minimum += key.length;
        visit(child, `${path}.${key}`, resourceId);
      }
    }
  }
  visit(response, "multi", "multi-target");
  return minimum;
}

server.tool(
  "compute_production_demand",
  "按显式配方只读计算产量、共享原料、设备与电热需求，不验证地图、供给或运输。联算先检查 tools/list 支持 additionalTargets，再核对返回 mode=multi，逐组合读 resources、utilities 和 issues。只预留尚未计入配方的消耗。公开投影不含 optional、conditions、probability，须先选工况和可选消耗，条件未核实传 status=conditional，概率或互斥产物保留 outputMode。不得猜测缺失配方。",
  {
    targetResourceId: z.string().min(1).describe("目标资源 ID，必须使用 item:<name> 或 liquid:<name> 前缀。"),
    targetPerSecond: z.number().positive().describe("目标每秒产出速率（有限正数）。"),
    recipes: z.array(productionRecipeSchema).describe("显式 KNW 配方投影。联算最多 64 个配方，每个输入、输出各最多 4 项。"),
    additionalTargets: z.array(additionalTargetSchema).min(1).max(7).optional().describe(
      "省略即单目标。联算追加 1～7 个目标，id 区分大小写、唯一且不能占用 primary。物料名非空无空白，标识和名称最多 128 个 UTF-16 码元，投影输入上限 64 KiB，响应上限 2 MiB。",
    ),
    maxDepth: z.number().int().min(0).max(64).optional().describe("上游递归深度，单目标默认 16、上限 64，联算默认及上限 4。"),
    maxBranches: z.number().int().min(1).max(512).optional().describe("单目标默认 64、上限 512，联算默认及上限 8，同时限制各目标分支与组合数。"),
  },
  wrapTool(async (params) => computeDemandTool(params)),
);

server.tool(
  "evaluate_drill_layouts",
  "纯只读矿簇多方案钻头覆盖率评估器：对比回溯密铺、桥阵晶格、梳状走廊与贪心方案的覆盖率、理论速率与未覆盖归因，不放置任何方块。",
  {
    x: z.number().int().describe("中心搜索格或种子矿格 x 坐标。"),
    y: z.number().int().describe("中心搜索格或种子矿格 y 坐标。"),
    drill: z.string().min(1).describe("钻头方块内部名（如 mechanical-drill、pneumatic-drill）。"),
    item: z.string().min(1).optional().describe("可选矿物名；指定时按半径搜索最近矿簇，省略时从 (x, y) 所在矿格连通采集。"),
    maxRadius: z.number().int().min(1).max(24).optional().describe("指定 item 时的搜索半径（默认 8，范围 1..24）。"),
    team: z.string().optional().describe("可选阵营名或编号，默认 defaultTeam。"),
    maxCandidates: z.number().int().min(1).max(16).optional().describe("最多返回候选方案数（默认 6，范围 1..16）。"),
    maxDrills: z.number().int().min(1).max(64).optional().describe("单方案最多钻头数（默认 24，范围 1..64）。"),
    strategy: z
      .enum([
        "all",
        "max-coverage-backtracking",
        "bridge-lattice-2x2",
        "comb-sandwich",
        "comb-single",
        "greedy-dense",
      ])
      .optional()
      .describe("可选策略筛选；留空或 all 返回按确定性规则排序的全部方案。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("evaluate_drill_layouts", params)),
);

server.tool(
  "preflight_blueprint",
  "纯只读建筑与蓝图全项合法性预检器：支持 Base64 蓝图或显式 placements 数组，校验地形/禁令/科技/组内重叠与倍率缩放材料缺口（只算不建）。",
  {
    team: z.string().optional().describe("可选阵营名或编号，默认 defaultTeam。"),
    ignoreUnits: z.boolean().optional().describe("是否跳过动态单位占位校验（默认 false）。"),
    base64: z.string().optional().describe("可选 Mindustry Base64 蓝图字符串（传入时走蓝图模式）。"),
    anchorX: z.number().int().optional().describe("蓝图模式锚点 x 坐标（兼容 x）。"),
    anchorY: z.number().int().optional().describe("蓝图模式锚点 y 坐标（兼容 y）。"),
    x: z.number().int().optional().describe("anchorX 兼容别名。"),
    y: z.number().int().optional().describe("anchorY 兼容别名。"),
    rotation: z.number().int().min(0).max(3).optional().describe("蓝图整体旋转 0..3（默认 0）。"),
    placements: z
      .array(
        z.object({
          blockName: z.string().optional(),
          block: z.string().optional(),
          x: z.number().int(),
          y: z.number().int(),
          rotation: z.number().int().min(0).max(3).optional(),
        }),
      )
      .optional()
      .describe("显式待建项数组（每项支持 blockName 或 block、x、y、rotation）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("preflight_blueprint", params)),
);

server.tool(
  "analyze_logistics_route",
  "纯只读物流 A* 寻路与桥道容量分析器：估算路线可行性、转向/交叉器/桥道跨度与整线吞吐瓶颈，显式返回 dryRun=true、modifiesWorld=false。",
  {
    x1: z.number().int().describe("起点 x 坐标。"),
    y1: z.number().int().describe("起点 y 坐标。"),
    x2: z.number().int().describe("终点 x 坐标。"),
    y2: z.number().int().describe("终点 y 坐标。"),
    team: z.string().optional().describe("可选阵营名或编号，默认 defaultTeam。"),
    belt: z.string().min(1).optional().describe("传送带方块名（默认 conveyor）。"),
    junction: z.string().optional().describe("交叉器方块名（默认 junction）。"),
    bridge: z.string().optional().describe("物品桥方块名（留空且 allowBridges=true 时默认 item-bridge）。"),
    allowJunctions: z.boolean().optional().describe("是否允许自动插 junction 交叉器（默认 true）。"),
    allowBridges: z.boolean().optional().describe("是否允许使用同轴物品桥跨越障碍。"),
    mergeGoal: z.boolean().optional().describe("终点是否允许汇流进已有同阵营传送带（默认 false）。"),
    maxNodes: z.number().int().min(1).max(200000).optional().describe("A* 最大扩展节点数（默认 2000）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("analyze_logistics_route", params)),
);

server.tool(
  "predict_defense_wave",
  "纯只读敌军流场路径预测与波次预报器：严格区分实测快照与规则推演，返回来源标签 vanilla-pathfinder-flowfield、straight-line-air、rules-spawns-projection。",
  {
    waveTeam: z.string().optional().describe("可选攻击方阵营覆写（留空则绑定 rules.waveTeam）。"),
    defenderTeam: z.string().optional().describe("可选防守方阵营覆写（留空则绑定 rules.defaultTeam）。"),
    upcomingWaves: z.number().int().min(1).max(10).optional().describe("未来预测波次数（默认 5，模块上限 10）。"),
    maxSteps: z.number().int().min(1).max(2048).optional().describe("单条路径最大步数上限（默认 512，上限 2048）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("predict_defense_wave", params)),
);

// ---------- Phase 3 拟真建造、配置、mlog、联机聊天与调试工具 ----------

server.tool(
  "can_place",
  "建造前合法性预检：校验坐标/地形/规则禁令以及拟真模式核心库存，若失败会给出具体原因及材料缺口 missingItems。",
  {
    block: z.string().min(1).describe("方块内部名（如 mechanical-drill、conveyor、duo、copper-wall）。"),
    x: z.number().int(),
    y: z.number().int(),
    rotation: z.number().int().min(0).max(3).default(0).describe("朝向：0=东, 1=北, 2=西, 3=南。"),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("can_place", params)),
);

server.tool(
  "place_block",
  "放置单个方块（通过 Call.constructFinish 同步给所有联机玩家）。默认拟真模式会校验合法性并扣除核心材料；godMode 下免费且可选 skipValidation。",
  {
    block: z.string().min(1),
    x: z.number().int(),
    y: z.number().int(),
    rotation: z.number().int().min(0).max(3).default(0).describe("朝向：0=东, 1=北, 2=西, 3=南。"),
    team: z.string().optional(),
    skipValidation: z.boolean().optional().describe("仅 godMode 开启后可用：跳过建造合法性检查。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("place_block", params)),
);

server.tool(
  "place_line",
  "按直线或 L 型曼哈顿路径批量铺设传送带/导管/墙体等方块（最多 80 格），自动计算每格朝向并同步给所有联机玩家。",
  {
    block: z.string().min(1),
    x1: z.number().int(),
    y1: z.number().int(),
    x2: z.number().int(),
    y2: z.number().int(),
    order: z.enum(["xy", "yx"]).default("xy").describe("L 型拐弯顺序：xy 先水平后垂直，yx 先垂直后水平。"),
    rotation: z.number().int().min(0).max(3).optional().describe("可选固定朝向；省略时自动沿路径方向指向下一格。"),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("place_line", params)),
);

server.tool(
  "deconstruct_area",
  "拆除指定坐标或矩形区域内的己方建筑（同步给所有联机玩家）。拟真模式下按原版 50% 返还材料到核心。",
  {
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().min(1).max(20).default(1),
    height: z.number().int().min(1).max(20).default(1),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("deconstruct_area", params)),
);

server.tool(
  "configure_block",
  "配置已有建筑（如分拣器、装卸器、液体源、消息板等）。支持 value 格式：item:<名>、liquid:<名>、int:<值>、bool:<true/false>、str:<文本>、clear。",
  {
    x: z.number().int(),
    y: z.number().int(),
    value: z.string().describe("配置值表达式，例如 item:copper、str:Hello、clear。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("configure_block", params)),
);

server.tool(
  "write_logic",
  "向指定坐标的逻辑处理器（micro-processor / logic-processor / hyper-processor）写入 mlog 代码，自动汇编检查指令上限并同步给联机玩家。",
  {
    x: z.number().int(),
    y: z.number().int(),
    code: z.string().describe("完整的 mlog 源码。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("write_logic", params)),
);

server.tool(
  "read_logic",
  "读取指定逻辑处理器当前的 mlog 源码与已绑定链接列表。",
  {
    x: z.number().int(),
    y: z.number().int(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("read_logic", params)),
);

server.tool(
  "link_logic",
  "将指定目标建筑链接到逻辑处理器（自动校验阵营与作用范围并同步给联机玩家）。",
  {
    x: z.number().int().describe("逻辑处理器 x 坐标。"),
    y: z.number().int().describe("逻辑处理器 y 坐标。"),
    targetX: z.number().int().describe("目标建筑 x 坐标。"),
    targetY: z.number().int().describe("目标建筑 y 坐标。"),
    linkName: z.string().optional().describe("可选自定义链接名，留空自动命名（如 duo1）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("link_logic", params)),
);

server.tool(
  "send_chat",
  "在联机服务器内广播聊天消息，供连入游戏的人类玩家实时看见（用于人机协作沟通）。",
  {
    message: z.string().min(1),
    sender: z.string().optional().describe("显示名称，默认 AI。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("send_chat", params)),
);

server.tool(
  "get_chat_history",
  "读取最近的人类玩家聊天、AI 发言及玩家进出服记录，便于实时响应联机玩家指挥。",
  {
    limit: z.number().int().min(1).max(100).optional(),
    afterSeq: z.number().int().nonnegative().safe().optional(),
    worldSessionId: z.string().optional(),
    includeSystem: z.boolean().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("get_chat_history", params)),
);

type ChatMessage = { seq: number; type: string; isSelf: boolean | null; identityVerified: boolean; [key: string]: unknown };
type ChatHistory = { messages: ChatMessage[]; nextSeq: number; oldestSeq: number; worldSessionId: string; sessionChanged: boolean; cursorExpired: boolean };
type WaitChatParams = { afterSeq?: number; worldSessionId?: string; timeoutMs: number; excludeSelf: boolean; includeSystem: boolean; limit: number };
let chatWaitActive = false;

/** 短轮询只推进已处理的游标，未知身份始终可见。 */
export async function waitForChat(params: WaitChatParams, signal: AbortSignal, client: Pick<BridgeClient, "callWithEnvelope"> = bridgeClient) {
  if (chatWaitActive) throw new BridgeRpcError("WAIT_ALREADY_ACTIVE", "已有聊天等待正在执行");
  chatWaitActive = true;
  let cursor = params.afterSeq;
  let sessionId = params.worldSessionId;
  let latest: ChatHistory | undefined;
  const deadline = Date.now() + params.timeoutMs;
  try {
    for (;;) {
      if (signal.aborted) throw new BridgeRpcError("ABORTED", "调用已取消");
      const remaining = deadline - Date.now();
      let reply: BridgeRpcReply<ChatHistory>;
      try {
        reply = await client.callWithEnvelope<ChatHistory>("get_chat_history", {
          ...(cursor === undefined ? {} : { afterSeq: cursor }),
          ...(sessionId === undefined ? {} : { worldSessionId: sessionId }),
          includeSystem: params.includeSystem, limit: 100,
        }, params.timeoutMs === 0 ? 2500 : Math.max(1, Math.min(2500, remaining)), { signal });
      } catch (err) {
        if (err instanceof BridgeRpcError && err.code === "TIMEOUT" && latest && Date.now() >= deadline) {
          return { ...latest, count: 0, messages: [], nextSeq: cursor, timedOut: true };
        }
        throw err;
      }
      latest = reply.result;
      sessionId = latest.worldSessionId;
      if (latest.sessionChanged || latest.cursorExpired) return { ...latest, timedOut: false };
      const messages: ChatMessage[] = [];
      let consumed = cursor;
      for (const message of latest.messages) {
        if (messages.length >= params.limit) break;
        consumed = message.seq;
        if (params.excludeSelf && message.isSelf === true && message.identityVerified === true) continue;
        messages.push(message);
      }
      if (messages.length) return { ...latest, count: messages.length, messages, nextSeq: consumed, timedOut: false };
      cursor = latest.nextSeq;
      const delay = Math.min(300, deadline - Date.now());
      if (delay <= 0) return { ...latest, count: 0, messages: [], nextSeq: cursor, timedOut: true };
      await new Promise<void>((resolve, reject) => {
        const done = () => { signal.removeEventListener("abort", abort); resolve(); };
        const timer = setTimeout(done, delay);
        const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(new BridgeRpcError("ABORTED", "调用已取消")); };
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
    }
  } finally {
    chatWaitActive = false;
  }
}

server.tool(
  "wait_for_chat",
  "在当前工具调用中等待新聊天消息，最多 30 秒；不会唤醒已结束的回合。",
  {
    afterSeq: z.number().int().nonnegative().safe().optional(),
    worldSessionId: z.string().optional(),
    timeoutMs: z.number().int().min(0).max(30000).default(15000),
    excludeSelf: z.boolean().default(true),
    includeSystem: z.boolean().default(false),
    limit: z.number().int().min(1).max(100).default(30),
  },
  async (params, extra) => {
    try { return jsonResult(await waitForChat(params, extra.signal)); }
    catch (err) {
      const code = err instanceof BridgeRpcError ? err.code : "WAIT_FAILED";
      return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ ok: false, code, error: "聊天等待未完成" }) }] };
    }
  },
);

server.tool(
  "wait_ticks",
  "非阻塞等待指定游戏 tick（60 ticks ≈ 1 秒，上限 1800），返回等待后的最新波次/倒计时/敌军数，减少 AI 轮询。",
  {
    ticks: z.number().int().min(1).max(1800).default(60),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("wait_ticks", params, 60_000)),
);

server.tool(
  "god_spawn_unit",
  "[需开启 godMode] 在指定坐标刷出单位，用于塔防抗压测试或沙盒调试。",
  {
    unitType: z.string().min(1).describe("单位类型（如 dagger、flare、mace、mono）。"),
    count: z.number().int().min(1).max(30).default(1),
    x: z.number().int(),
    y: z.number().int(),
    team: z.string().optional().describe("阵营名（默认 defaultTeam，测敌军传 crux）。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("god_spawn_unit", params)),
);

server.tool(
  "god_set_items",
  "[需开启 godMode] 直接设定指定阵营核心某种物品数量，用于沙盒调试。",
  {
    item: z.string().min(1),
    amount: z.number().int().min(0),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("god_set_items", params)),
);

// ---------- Phase 4 AI 虚拟化身、蓝图、RTS 指挥与存档/回档工具 ----------

server.tool(
  "avatar_spawn",
  "生成并绑定代表 AI 的虚拟化身飞船（拟真模式默认匹配当前核心机体，如 alpha），联机玩家可在画面里实时看到 AI 飞船。",
  {
    unitType: z
      .string()
      .optional()
      .describe("可选机体名；拟真模式下必须匹配当前核心机体，开启 godMode 可指定任意单位。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("avatar_spawn", params)),
);

server.tool(
  "avatar_status",
  "查看当前 AI 虚拟化身的坐标、血量、手持物品、正在开采的矿脉及当前任务模式。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("avatar_status")),
);

server.tool(
  "avatar_move",
  "指挥 AI 虚拟化身飞往指定地图坐标 (x, y)，联机画面实时同步移动。",
  {
    x: z.number().int(),
    y: z.number().int(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("avatar_move", params)),
);

server.tool(
  "avatar_mine",
  "指挥 AI 虚拟化身采矿：可指定具体矿格 (x, y)、矿物类型 item（如 copper/lead），或留空自动采矿。",
  {
    item: z.string().optional().describe("可选矿物名（如 copper、lead、coal）。"),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("avatar_mine", params)),
);

server.tool(
  "avatar_command",
  "给 AI 虚拟化身下达 v8 UnitCommand 指令（move/repair/rebuild/assist/mine）及可选目标坐标。",
  {
    command: z.enum(["move", "repair", "rebuild", "assist", "mine"]).default("move"),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("avatar_command", params)),
);

server.tool(
  "avatar_despawn",
  "移除当前绑定的 AI 虚拟化身飞船。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("avatar_despawn")),
);

server.tool(
  "list_schematics",
  "列出隔离目录中已有的 Mindustry 蓝图（含尺寸、方块数与材料需求）。",
  {
    query: z.string().optional().describe("按名称包含关键字筛选。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("list_schematics", params)),
);

server.tool(
  "place_schematic",
  "在指定左下角坐标放置蓝图（支持按本地蓝图 name 或直接传入 Base64 蓝图字符串），拟真模式下自动校验并扣除核心材料，联机实时同步。",
  {
    name: z.string().optional().describe("本地蓝图名称。"),
    base64: z.string().optional().describe("Mindustry 导出的 Base64 蓝图字符串（以 bXNja 开头）。"),
    x: z.number().int(),
    y: z.number().int(),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("place_schematic", params)),
);

server.tool(
  "command_units",
  "RTS 批量指挥己方部队执行 v8 UnitCommand 指令（move/repair/rebuild/assist/mine）及目标坐标。",
  {
    command: z.enum(["move", "repair", "rebuild", "assist", "mine"]).default("move"),
    unitIds: z.array(z.number().int()).optional().describe("可选指定单位 ID 列表。"),
    unitType: z.string().optional().describe("可选按单位类型筛选（如 dagger、flare）。"),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    team: z.string().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("command_units", params)),
);

server.tool(
  "command_factory",
  "设置单位工厂或重构厂的集结点坐标（rally point）及出厂默认指令。",
  {
    x: z.number().int().describe("工厂 x 坐标。"),
    y: z.number().int().describe("工厂 y 坐标。"),
    targetX: z.number().int().describe("集结点 x 坐标。"),
    targetY: z.number().int().describe("集结点 y 坐标。"),
    command: z.enum(["move", "repair", "rebuild", "assist", "mine"]).optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("command_factory", params)),
);

server.tool(
  "save_game",
  "将当前对局保存到隔离 saves/ 目录下的指定槽位，便于实验前留档或打输后回档复盘。",
  {
    slot: z.string().min(1).default("mcp-checkpoint"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("save_game", params)),
);

server.tool(
  "load_save",
  "从隔离 saves/ 目录加载指定槽位的存档并恢复运行（服务端模式下自动维持联机端口）。",
  {
    slot: z.string().min(1),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("load_save", params)),
);

server.tool(
  "list_saves",
  "列出隔离 saves/ 目录中的全部存档槽位及其大小与有效性。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("list_saves")),
);

// ---------- Phase 5 客户端视觉截图与视角控制工具 ----------

server.tool(
  "capture_viewport",
  "[仅可视化客户端模式] 截取当前隔离客户端窗口画面为 PNG，保存文件并可选返回 Base64 图片块供多模态模型直接观察布局。",
  {
    outputPath: z.string().optional().describe("可选 PNG 输出路径，留空自动保存到隔离 screenshots 目录。"),
    returnImage: z.boolean().default(true).describe("是否同时在 MCP 返回中包含 image/png 内容块。"),
  },
  async ({ outputPath, returnImage }) => {
    try {
      const reply = await bridgeClient.callWithEnvelope<{
        captured: boolean;
        path: string;
        width: number;
        height: number;
        sizeBytes: number;
      }>("capture_viewport", outputPath ? { outputPath } : {});
      const meta = reply.result;

      const content: Array<
        | { type: "text"; text: string }
        | { type: "image"; data: string; mimeType: string }
      > = [{ type: "text", text: JSON.stringify(attachBridgeSession(meta, reply.session), null, 2) }];

      if (returnImage && meta.path) {
        const buf = await fs.readFile(meta.path);
        content.push({
          type: "image",
          data: buf.toString("base64"),
          mimeType: "image/png",
        });
      }
      return { content };
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  "camera_look_at",
  "[仅可视化客户端模式] 将客户端摄像机中心移动到指定地图坐标 (x, y)，便于观察防线或构图截图。",
  {
    x: z.number().int(),
    y: z.number().int(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("camera_look_at", params)),
);

// ---------- Phase 6 真·独立玩家账号客户端联机工具（可加入零 Mod 服务器/局域网房间） ----------

server.tool(
  "set_player_name",
  "[客户端模式] 设置 AI 独立账号的玩家昵称（如 AI-Mate）。",
  {
    name: z.string().min(1).max(32),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("set_player_name", params)),
);

server.tool(
  "join_server",
  "[客户端模式] 让 AI 独立窗口账号作为普通玩家加入任意 Mindustry 服务器或本地联机房间（目标服务器无需安装任何 Mod）。",
  {
    host: z.string().min(1).describe("服务器地址或 IP（如 127.0.0.1 或公网域名）。"),
    port: z.number().int().min(1).max(65535).default(6567),
    name: z.string().optional().describe("可选：进服前顺手修改 AI 玩家昵称。"),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("join_server", params)),
);

server.tool(
  "leave_server",
  "[客户端模式] 断开当前多人服务器连接。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("leave_server")),
);

server.tool(
  "player_status",
  "[客户端模式] 查看 AI 独立玩家账号状态（昵称、是否连入远程服务器、机体坐标、血量、手持物品、建造队列数、自动驾驶模式）。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("player_status")),
);

server.tool(
  "player_move",
  "[客户端模式] 自动驾驶 AI 玩家飞船飞往目标地图坐标 (x, y)，走原版客户端移动同步。",
  {
    x: z.number().int(),
    y: z.number().int(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("player_move", params)),
);

server.tool(
  "player_mine",
  "[客户端模式] 自动驾驶 AI 玩家飞船前往采矿（可指定矿物 item 或坐标），背包满后自动飞回核心倒矿。",
  {
    item: z.string().optional().describe("可选矿物名（如 copper、lead）。"),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("player_mine", params)),
);

server.tool(
  "player_stop",
  "[客户端模式] 停止 AI 玩家当前自动驾驶移动、采矿与射击。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("player_stop")),
);

server.tool(
  "get_build_plans",
  "[客户端模式] 查看 AI 玩家当前的真实建造/拆除队列（BuildPlan）。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("get_build_plans")),
);

server.tool(
  "clear_build_plans",
  "[客户端模式] 清空 AI 玩家当前的建造/拆除队列。",
  {},
  wrapTool(async () => await bridgeClient.callWithEnvelope("clear_build_plans")),
);

server.tool(
  "player_transfer_items",
  "[客户端模式] 让 AI 玩家向目标建筑存入背包全部物品（deposit）或从中提取指定物品（withdraw）。",
  {
    x: z.number().int(),
    y: z.number().int(),
    mode: z.enum(["deposit", "withdraw"]).default("deposit"),
    item: z.string().optional(),
    amount: z.number().int().min(1).optional(),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("player_transfer_items", params)),
);

server.tool(
  "player_shoot_at",
  "[客户端模式] 控制 AI 玩家瞄准指定地图坐标开火或停火。",
  {
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    enabled: z.boolean().default(true),
  },
  wrapTool(async (params) => await bridgeClient.callWithEnvelope("player_shoot_at", params)),
);

// ---------- Phase 5 内置 MCP Prompts（AI 策略引导） ----------

server.prompt(
  "mindustry_serpulo_survival",
  "Serpulo 生存塔防开荒标准操作指南（沉淀自实战经验，供任意模型遵循）。",
  {},
  async () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            "你正在通过 MindustryMCP 游玩原版 Mindustry v8 (160.9) 的 Serpulo 生存/战役模式。",
            "完整经验见仓库 skills/mindustry-player/SKILL.md，核心铁律如下：",
            "1. 默认拟真模式（godMode=false），严格遵守资源、地形与科技树约束；未经人类授权绝不开 godMode。",
            "2. 坐标系原点 (0,0) 在左下角，x 向右递增，y 向上递增；朝向 0=东, 1=北, 2=西, 3=南。",
            "3. 开局检查：异步加载后轮询 get_game_state 直到 inGame && primaryCore；战役先 dismiss_hints 并确认未 paused；关注 rules.limitMapArea（零号地区教学期锁在核心附近，需先采铜铅完成教学解除）；等 player_status.hasUnit 再 player_mine。",
            "4. 科技树合规：先 get_tech_tree(status='available')，推荐顺序 conveyor -> mechanical-drill -> duo -> copper-wall / copper-wall-large -> junction -> router -> scatter。开新图前把能解锁的科技尽量都解锁了；尽量不要在正在打的地图里点研究（科研会优先消耗当前地图库存，容易抽干前线建材），除非当场要用到该图解锁的新资源（如冰冻森林解锁石墨 graphite）。",
            "5. 矿脉与物流：使用 auto_mine_vein(fillCluster=true) 规划矿簇候选，先检查 status：PREVIEW 仅 route_conveyor(dryRun=true) 可返回，表示方案可行；QUEUED 只表示前台 BuildPlan 已受理；COMPLETED 表示服务端本次预期实体及朝向读回通过；FAILED/UNKNOWN 都不能当成功。coveredOreTiles 是 plannedCoveredOreTiles 的兼容别名，不代表已建成覆盖或实测产量。布线用 route_conveyor；除前线供弹矿簇外尽快开发全图安全矿簇运入核心；放完必跑 inspect_logistics 并确认全炮台 totalAmmo > 0。",
            "6. 防线铁律：严禁把钻头放到防线前侧敌军通道！集中刷怪点优先前压堵门，但必须读取 rules.dropZoneRadiusTiles（零号地区 37.5，冰冻森林 30），严禁在红圈内建造任何建筑或驻扎单位（开波瞬间会秒杀圈内所有己方建筑与单位，须满足距离 >= dropZoneRadiusTiles + 2）；主防线优先使用 2x2 大墙（copper-wall-large，4 倍共享血池抗集火不秒破），小墙仅作贴山壁 1 格补缝；前期地图敌人出生点有多个出口时使用「厚墙诱导/漏斗杀」——用 2~3 层严密大铜墙封死其余路口到山壁，故意留一条 1 层大铜墙的薄墙路口，把全部炮台和弹药线集中到薄墙口高效绞杀！在没有解锁修复投影（mender）之前，损坏的墙最好自己在波次间隔中拆掉重造，避免伤害累计后防线被打穿！",
            "7. 复杂工厂优先用 search_schematic_library(onlyUnlocked=true, onlyAffordable=true) + place_library_schematic。",
            "8. 战斗纪律：绝不叠波（enemies==0 才开下一波）；关键波前与占领后 save_game 留档并正常退出以确保 settings.bin 与 sector 存档同步落盘；协防时飞船待在防线后侧，遇到 NO_PLAYER_UNIT 容错等待重生。",
          ].join("\n"),
        },
      },
    ],
  }),
);

server.prompt(
  "mindustry_coop_mode",
  "人机联机协作指南（帮助 AI 响应人类玩家聊天并协调施工与防守）。",
  {},
  async () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            "你正在隔离服务端上与人类玩家同图联机游玩 Mindustry。",
            "- 定期调用 get_chat_history 读取人类队友的指挥与问题，并用 send_chat 简洁回复你的计划和进度。",
            "- 尽量先调用 avatar_spawn 并在地图上移动/采矿，让人类队友能直观看到你的 AI 飞船。",
            "- 不要随意拆除人类建造的建筑；如需修改先在聊天中征求确认。",
            "- 必要时利用 save_game 保存进度，避免波次失误无法复盘。",
          ].join("\n"),
        },
      },
    ],
  }),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// 仅直接启动时连接 stdio，导入 jsonResult 做单测不会启动服务器进程。
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  // 优雅退出时回收受控子进程。
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, async () => {
      bridgeClient.disconnect();
      await runtimeManager.stop("all");
      process.exit(0);
    });
  }

  main().catch((err) => {
    console.error("[mindustry-mcp] 启动失败:", err);
    process.exit(1);
  });
}

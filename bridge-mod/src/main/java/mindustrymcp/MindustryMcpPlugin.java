package mindustrymcp;

import arc.Events;
import arc.util.CommandHandler;
import arc.util.Log;
import mindustry.Vars;
import mindustry.game.EventType;
import mindustry.mod.Plugin;

/**
 * Mindustry MCP Bridge 插件/Mod 主入口。
 * 继承 Plugin 以便同时兼容官方 server-release.jar（无头服务端）与独立测试客户端，
 * 并且默认标记为 hidden，不强制连入观战的玩家客户端安装本插件。
 */
public class MindustryMcpPlugin extends Plugin {
    private BridgeDispatcher dispatcher;
    private BridgeServer server;
    private boolean initialized = false;

    @Override
    public void init() {
        boolean initialGodMode = "true".equalsIgnoreCase(System.getenv("MINDUSTRY_MCP_GOD_MODE"))
            || "1".equals(System.getenv("MINDUSTRY_MCP_GOD_MODE"));
        long timeoutMs = parseTimeout(System.getenv("MINDUSTRY_MCP_TIMEOUT_MS"), 10000L);

        dispatcher = new BridgeDispatcher(initialGodMode, timeoutMs);
        GameStateHandlers.registerAll(dispatcher);
        SpatialHandlers.registerAll(dispatcher);
        ContentHandlers.registerAll(dispatcher);
        ActionHandlers.registerAll(dispatcher);
        ActionHandlers.attachEventListeners();
        AvatarHandlers.registerAll(dispatcher);
        AvatarHandlers.attachEventListeners();
        CommandAndSaveHandlers.registerAll(dispatcher);
        ClientHandlers.registerAll(dispatcher);
        ClientPlayerHandlers.registerAll(dispatcher);
        ClientPlayerHandlers.attachEventListeners();
        TechHandlers.registerAll(dispatcher);
        SmartPlannerHandlers.registerAll(dispatcher);

        server = new BridgeServer(dispatcher);

        if (Vars.headless) {
            Events.on(EventType.ServerLoadEvent.class, e -> startBridgeOnce());
        } else {
            Events.on(EventType.ClientLoadEvent.class, e -> startBridgeOnce());
        }

        Events.on(EventType.DisposeEvent.class, e -> stopBridge());
        Runtime.getRuntime().addShutdownHook(new Thread(this::stopBridge, "mindustry-mcp-shutdown"));

        Log.info("[MindustryMCP] 插件已初始化（等待游戏加载完成后启动本地 Bridge）。");
    }

    @Override
    public void registerServerCommands(CommandHandler handler) {
        handler.register("mcp", "[status/god] [on/off]", "查看或控制 Mindustry MCP Bridge。", args -> {
            if (args.length == 0 || "status".equalsIgnoreCase(args[0])) {
                Log.info(
                    "[MindustryMCP] running=@ port=@ godMode=@ info=@",
                    server != null && server.isRunning(),
                    server == null ? -1 : server.getPort(),
                    dispatcher != null && dispatcher.isGodMode(),
                    server == null ? "" : server.getBridgeInfoPath().toAbsolutePath()
                );
                return;
            }
            if ("god".equalsIgnoreCase(args[0]) && args.length >= 2) {
                boolean enabled = "on".equalsIgnoreCase(args[1]) || "true".equalsIgnoreCase(args[1]);
                dispatcher.setGodMode(enabled);
                return;
            }
            Log.info("用法: mcp status | mcp god on|off");
        });
    }

    private synchronized void startBridgeOnce() {
        if (initialized) return;
        initialized = true;
        try {
            server.start();
        } catch (Throwable t) {
            Log.err("[MindustryMCP] 启动本地 Bridge 失败", t);
        }
    }

    private synchronized void stopBridge() {
        if (server != null) {
            server.stop();
        }
    }

    private static long parseTimeout(String raw, long fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }
}

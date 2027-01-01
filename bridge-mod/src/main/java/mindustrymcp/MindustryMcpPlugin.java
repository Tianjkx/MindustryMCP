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
    private static final long WORLD_EVENT_DEBOUNCE_NANOS = 1_500_000_000L;

    private BridgeDispatcher dispatcher;
    private BridgeServer server;
    private boolean initialized = false;
    private boolean worldLoadInProgress = false;
    private boolean resetInvalidatedForPendingLoad = false;
    private long lastWorldLoadBeginNanos = 0L;
    private long suppressDuplicateWorldEventUntilNanos = 0L;

    @Override
    public void init() {
        boolean initialGodMode = "true".equalsIgnoreCase(System.getenv("MINDUSTRY_MCP_GOD_MODE"))
            || "1".equals(System.getenv("MINDUSTRY_MCP_GOD_MODE"));
        long timeoutMs = parseTimeout(System.getenv("MINDUSTRY_MCP_TIMEOUT_MS"), 10000L);

        dispatcher = new BridgeDispatcher(initialGodMode, timeoutMs);
        GameStateHandlers.registerAll(dispatcher);
        SpatialHandlers.registerAll(dispatcher);
        EventHistoryHandlers.registerAll(dispatcher);
        ProductionStatsHandlers.registerAll(dispatcher);
        ContentHandlers.registerAll(dispatcher);
        // 注册只读知识查询；标准 register 会将处理器调度到 Arc 主线程。
        KnowledgeHandlers.registerAll(dispatcher);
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
        PlanningHandlers.registerAll(dispatcher);
        PlanningExecutionHandlers.registerAll(dispatcher);
        ComputedHandlers.registerAll(dispatcher);
        attachWorldSessionListeners();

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

    /** 在 Arc 主线程集中更新会话快照，并合并一次加载期间的重复生命周期事件。 */
    private void attachWorldSessionListeners() {
        Events.run(EventType.Trigger.update, () -> {
            dispatcher.miningSnapshots.expire();
            long now = System.nanoTime();
            if (resetInvalidatedForPendingLoad && !worldLoadInProgress
                && now > suppressDuplicateWorldEventUntilNanos) {
                resetInvalidatedForPendingLoad = false;
            }
            if (!worldLoadInProgress && !resetInvalidatedForPendingLoad) {
                dispatcher.updateSessionSnapshot();
                ProductionStatsHandlers.recordSample(dispatcher);
            }
        });
        // v160.9 的 Trigger.update 在 tick 和实体推进之前；精确计量只在推进完成后读取同帧状态。
        Events.run(EventType.Trigger.afterGameUpdate, () -> {
            if (!worldLoadInProgress && !resetInvalidatedForPendingLoad) {
                ProductionStatsHandlers.afterGameUpdate(dispatcher);
            }
        });
        Events.on(EventType.WorldLoadBeginEvent.class, e -> {
            long now = System.nanoTime();
            boolean resetAlreadyInvalidated = resetInvalidatedForPendingLoad
                && now <= suppressDuplicateWorldEventUntilNanos;
            if ((!worldLoadInProgress || now - lastWorldLoadBeginNanos > WORLD_EVENT_DEBOUNCE_NANOS)
                && !resetAlreadyInvalidated) {
                dispatcher.invalidateWorldSession();
            }
            resetObservationStateForCurrentSession();
            worldLoadInProgress = true;
            lastWorldLoadBeginNanos = now;
            resetInvalidatedForPendingLoad = false;
            suppressDuplicateWorldEventUntilNanos = now + WORLD_EVENT_DEBOUNCE_NANOS;
        });
        Events.on(EventType.WorldLoadEvent.class, e -> {
            long now = System.nanoTime();
            // WorldLoadBeginEvent 已创建新会话；缺少 begin 的加载则在此补做一次失效。
            if (!worldLoadInProgress && now > suppressDuplicateWorldEventUntilNanos) {
                dispatcher.invalidateWorldSession();
            }
            worldLoadInProgress = false;
            resetInvalidatedForPendingLoad = false;
            suppressDuplicateWorldEventUntilNanos = now + WORLD_EVENT_DEBOUNCE_NANOS;
            dispatcher.updateSessionSnapshot();
            resetObservationStateForCurrentSession();
        });
        Events.on(EventType.ResetEvent.class, e -> {
            long now = System.nanoTime();
            boolean sameLoad = worldLoadInProgress || now <= suppressDuplicateWorldEventUntilNanos;
            if (!sameLoad) {
                dispatcher.invalidateWorldSession();
                resetInvalidatedForPendingLoad = true;
            }
            resetObservationStateForCurrentSession();
            suppressDuplicateWorldEventUntilNanos = now + WORLD_EVENT_DEBOUNCE_NANOS;
            if (!worldLoadInProgress && !resetInvalidatedForPendingLoad) {
                dispatcher.updateSessionSnapshot();
            }
        });
    }

    /** 在世界切换事件内同步清空旧事件与生产统计窗口。 */
    private void resetObservationStateForCurrentSession() {
        // 即使同一次加载的重复事件被合并，冻结的空间证据也不能越过加载边界。
        dispatcher.miningSnapshots.clear();
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        String sessionId = session == null ? "" : session.worldSessionId();
        EventHistoryHandlers.resetForWorldSession(sessionId);
        ProductionStatsHandlers.resetForWorldSession(sessionId);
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
        if (dispatcher != null) dispatcher.miningSnapshots.clear();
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

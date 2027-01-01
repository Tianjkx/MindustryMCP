package mindustrymcp;

import arc.Events;
import arc.util.serialization.Jval;
import mindustry.game.EventType;

/** 注册生产统计只读 RPC，并提供世界会话与周期采样接线入口。 */
public final class ProductionStatsHandlers {
    private static final ProductionStatsTracker TRACKER = new ProductionStatsTracker();
    private static boolean listening;

    private ProductionStatsHandlers() {}

    /** 注册 get_production_stats 只读路由并同步当前世界会话。 */
    public static void registerAll(BridgeDispatcher dispatcher) {
        if (dispatcher == null) throw new IllegalArgumentException("dispatcher 不能为空");
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        TRACKER.onWorldSessionChanged(session == null ? "" : session.worldSessionId());
        dispatcher.register("get_production_stats", params -> getProductionStats(dispatcher, params));
        // 只在内部 Bridge 暴露有界观测；保留公开 MCP 的参数和四列统计语义。
        dispatcher.register("l2_planning.start_line_meter", params -> TRACKER.lineMeter(dispatcher, params, "start"));
        dispatcher.register("l2_planning.get_line_meter", params -> TRACKER.lineMeter(dispatcher, params, "get"));
        dispatcher.register("l2_planning.stop_line_meter", params -> TRACKER.lineMeter(dispatcher, params, "stop"));
        attachMeterListeners();
    }

    /** 切换世界会话并清空旧窗口数据。 */
    public static void resetForWorldSession(String newSessionId) {
        TRACKER.reset(newSessionId);
    }

    /** 按当前不可变会话快照记录一次游戏 tick 采样。 */
    public static void recordSample(BridgeDispatcher dispatcher) {
        TRACKER.sample(dispatcher);
    }

    static void afterGameUpdate(BridgeDispatcher dispatcher) {
        TRACKER.afterGameUpdate(dispatcher);
    }

    /** 锁存两次更新间即使净差为零的搬运、改线、建造与战损。 */
    private static synchronized void attachMeterListeners() {
        if (listening) return;
        listening = true;
        Events.on(EventType.DepositEvent.class, e -> TRACKER.invalidateMeter("PLAYER_DEPOSIT", e.tile, e.item, e.amount));
        Events.on(EventType.WithdrawEvent.class, e -> TRACKER.invalidateMeter("PLAYER_WITHDRAW", e.tile, e.item, e.amount));
        // 一次拾取再放回或相邻格当帧变更后复原，均可能逃过两帧快照比对。
        Events.on(EventType.PickupEvent.class, e -> {
            if (e.build != null) TRACKER.invalidateMeter("PAYLOAD_PICKUP", e.build, null);
        });
        Events.on(EventType.PayloadDropEvent.class, e -> {
            if (e.build != null) TRACKER.invalidateMeter("PAYLOAD_DROP", e.build, null);
        });
        Events.on(EventType.TilePreChangeEvent.class, e -> TRACKER.invalidateTile(e.tile));
        Events.on(EventType.TileChangeEvent.class, e -> TRACKER.invalidateTile(e.tile));
        Events.on(EventType.TileFloorChangeEvent.class, e -> TRACKER.invalidateTile(e.tile));
        Events.on(EventType.TileOverlayChangeEvent.class, e -> TRACKER.invalidateTile(e.tile));
        Events.on(EventType.LaunchItemEvent.class, e ->
            TRACKER.invalidateMeter("ITEM_LAUNCHED", null, e.stack == null ? null : e.stack.item,
                e.stack == null ? null : e.stack.amount));
        Events.on(EventType.BlockBuildBeginEvent.class, e ->
            TRACKER.invalidateMeter("BUILD_STARTED", e.tile == null ? null : e.tile.build, null));
        Events.on(EventType.BlockBuildEndEvent.class, e ->
            TRACKER.invalidateMeter("BUILD_FINISHED", e.tile == null ? null : e.tile.build, null));
        Events.on(EventType.BuildRotateEvent.class, e -> TRACKER.invalidateMeter("ROTATION_CHANGED", e.build, null));
        Events.on(EventType.ConfigEvent.class, e -> TRACKER.invalidateMeter("CONFIG_CHANGED", e.tile, null));
        Events.on(EventType.BuildTeamChangeEvent.class, e -> TRACKER.invalidateMeter("TEAM_CHANGED", e.build, null));
        Events.on(EventType.CoreChangeEvent.class, e -> TRACKER.invalidateMeter("CORE_CHANGED", e.core, null));
        Events.on(EventType.BuildDamageEvent.class, e -> TRACKER.invalidateMeter("BATTLE_DAMAGE", e.build, null));
        Events.on(EventType.BlockDestroyEvent.class, e ->
            TRACKER.invalidateMeter("BUILDING_DESTROYED", e.tile == null ? null : e.tile.build, null));
    }

    private static Jval getProductionStats(BridgeDispatcher dispatcher, Jval params) {
        int windowTicks = JsonUtil.getInt(params, "windowTicks", ProductionStatsTracker.DEFAULT_WINDOW_TICKS);
        dispatcher.updateSessionSnapshot();
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        return TRACKER.readWindow(session, windowTicks);
    }
}

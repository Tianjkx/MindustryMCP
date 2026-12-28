package mindustrymcp;

import arc.util.serialization.Jval;

/** 注册生产统计只读 RPC，并提供世界会话与周期采样接线入口。 */
public final class ProductionStatsHandlers {
    private static final ProductionStatsTracker TRACKER = new ProductionStatsTracker();

    private ProductionStatsHandlers() {}

    /** 注册 get_production_stats 只读路由并同步当前世界会话。 */
    public static void registerAll(BridgeDispatcher dispatcher) {
        if (dispatcher == null) throw new IllegalArgumentException("dispatcher 不能为空");
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        TRACKER.onWorldSessionChanged(session == null ? "" : session.worldSessionId());
        dispatcher.register("get_production_stats", params -> getProductionStats(dispatcher, params));
    }

    /** 切换世界会话并清空旧窗口数据。 */
    public static void resetForWorldSession(String newSessionId) {
        TRACKER.onWorldSessionChanged(newSessionId);
    }

    /** 按当前不可变会话快照记录一次游戏 tick 采样。 */
    public static void recordSample(BridgeDispatcher dispatcher) {
        TRACKER.sample(dispatcher);
    }

    private static Jval getProductionStats(BridgeDispatcher dispatcher, Jval params) {
        int windowTicks = JsonUtil.getInt(params, "windowTicks", ProductionStatsTracker.DEFAULT_WINDOW_TICKS);
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        return TRACKER.readWindow(session, windowTicks);
    }
}

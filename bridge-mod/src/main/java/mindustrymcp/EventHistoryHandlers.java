package mindustrymcp;

import arc.Events;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.EventType;
import mindustry.gen.Unit;
import mindustry.world.Tile;

import java.util.List;

/** 游戏事件监听器与只读事件历史 RPC。 */
public final class EventHistoryHandlers {
    private static final EventHistoryTracker TRACKER = new EventHistoryTracker();
    private static final Object LISTENER_LOCK = new Object();
    private static volatile BridgeDispatcher listenerDispatcher;
    private static boolean listenersRegistered;

    private EventHistoryHandlers() {}

    /** 注册事件监听与 get_event_history 查询路由。 */
    public static void registerAll(BridgeDispatcher dispatcher) {
        if (dispatcher == null) {
            throw new IllegalArgumentException("dispatcher 不能为空");
        }
        registerListeners(dispatcher);
        dispatcher.register("get_event_history", params -> getEventHistory(dispatcher, params));
    }

    /** 切换世界会话并同步清空旧事件缓冲。 */
    public static void resetForWorldSession(String newSessionId) {
        TRACKER.onWorldSessionChanged(newSessionId);
    }

    /** 注册五类游戏事件监听；重复调用只更新当前调度器，不会重复添加监听。 */
    public static void registerListeners(BridgeDispatcher dispatcher) {
        if (dispatcher == null) {
            throw new IllegalArgumentException("dispatcher 不能为空");
        }
        listenerDispatcher = dispatcher;
        synchronized (LISTENER_LOCK) {
            if (listenersRegistered) {
                return;
            }

            Events.on(EventType.BlockDestroyEvent.class, event -> recordBlockDestroy(event));
            Events.on(EventType.BlockBuildEndEvent.class, event -> recordBlockBuildEnd(event));
            Events.on(EventType.UnitDestroyEvent.class, event -> recordUnitDestroy(event));
            Events.on(EventType.WaveEvent.class, event -> recordWave(event));
            Events.on(EventType.ResearchEvent.class, event -> recordResearch(event));
            listenersRegistered = true;
        }
    }

    private static Jval getEventHistory(BridgeDispatcher dispatcher, Jval params) {
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        String sessionId = session == null ? "" : session.worldSessionId();
        int limit = Math.max(1, Math.min(EventHistoryTracker.MAX_QUERY_LIMIT,
            JsonUtil.getInt(params, "limit", 100)));
        Long sinceSeq = readSinceSeq(params);
        String eventType = JsonUtil.getString(params, "eventType", "").trim();

        List<EventHistoryTracker.EventRecord> records = TRACKER.query(sessionId, sinceSeq, eventType, limit);
        Jval events = JsonUtil.arr();
        for (EventHistoryTracker.EventRecord record : records) {
            events.add(record.toJson());
        }

        Jval result = JsonUtil.obj();
        result.put("worldSessionId", sessionId);
        result.put("sinceSeq", sinceSeq == null ? Jval.NULL : Jval.valueOf(sinceSeq));
        if (eventType.isEmpty()) {
            result.put("eventType", Jval.NULL);
        } else {
            result.put("eventType", eventType);
        }
        result.put("limit", limit);
        result.put("count", records.size());
        result.put("latestSeq", TRACKER.latestSequence(sessionId));
        result.put("events", events);
        return result;
    }

    private static Long readSinceSeq(Jval params) {
        if (params == null || !params.isObject() || !params.has("sinceSeq")) {
            return null;
        }
        Jval value = params.get("sinceSeq");
        if (value == null || value.isNull()) {
            return null;
        }
        try {
            long sinceSeq = value.asLong();
            if (sinceSeq < 0L) {
                throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "sinceSeq 不能小于 0");
            }
            return sinceSeq;
        } catch (BridgeDispatcher.BridgeException error) {
            throw error;
        } catch (RuntimeException error) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "sinceSeq 必须是非负整数");
        }
    }

    private static void recordBlockDestroy(EventType.BlockDestroyEvent event) {
        if (event == null || event.tile == null) {
            return;
        }
        BridgeDispatcher.SessionSnapshot session = currentSessionSnapshot();
        if (session == null) {
            return;
        }
        Long tick = Vars.state == null || Vars.state.isMenu() ? null : (long) Vars.state.tick;

        Tile tile = event.tile;
        String blockName = tile.block() == null ? null : tile.block().name;
        String teamName = tile.build == null || tile.build.team == null ? null : tile.build.team.name;
        TRACKER.recordBlockDestroy(session.worldSessionId(), tick, tile.x, tile.y, blockName, teamName);
    }

    private static void recordBlockBuildEnd(EventType.BlockBuildEndEvent event) {
        if (event == null || event.tile == null) {
            return;
        }
        BridgeDispatcher.SessionSnapshot session = currentSessionSnapshot();
        if (session == null) {
            return;
        }
        Long tick = Vars.state == null || Vars.state.isMenu() ? null : (long) Vars.state.tick;

        Tile tile = event.tile;
        String blockName = tile.block() == null ? null : tile.block().name;
        Unit unit = event.unit;
        String unitType = unit == null || unit.type == null ? null : unit.type.name;
        String teamName = event.team == null ? null : event.team.name;
        TRACKER.recordBlockBuildEnd(
            session.worldSessionId(),
            tick,
            tile.x,
            tile.y,
            blockName,
            teamName,
            unitType,
            event.breaking
        );
    }

    private static void recordUnitDestroy(EventType.UnitDestroyEvent event) {
        if (event == null || event.unit == null) {
            return;
        }
        BridgeDispatcher.SessionSnapshot session = currentSessionSnapshot();
        if (session == null) {
            return;
        }
        Long tick = Vars.state == null || Vars.state.isMenu() ? null : (long) Vars.state.tick;

        Unit unit = event.unit;
        String unitType = unit.type == null ? null : unit.type.name;
        String teamName = unit.team == null ? null : unit.team.name;
        TRACKER.recordUnitDestroy(
            session.worldSessionId(),
            tick,
            unit.tileX(),
            unit.tileY(),
            unit.x,
            unit.y,
            unitType,
            teamName
        );
    }

    private static void recordWave(EventType.WaveEvent event) {
        BridgeDispatcher.SessionSnapshot session = currentSessionSnapshot();
        if (session == null) {
            return;
        }
        Long tick = Vars.state == null || Vars.state.isMenu() ? null : (long) Vars.state.tick;
        Integer wave = Vars.state == null || Vars.state.isMenu() ? null : Vars.state.wave;
        TRACKER.recordWave(session.worldSessionId(), tick, wave);
    }

    private static void recordResearch(EventType.ResearchEvent event) {
        if (event == null || event.content == null) {
            return;
        }
        BridgeDispatcher.SessionSnapshot session = currentSessionSnapshot();
        if (session == null) {
            return;
        }
        Long tick = Vars.state == null || Vars.state.isMenu() ? null : (long) Vars.state.tick;
        TRACKER.recordResearch(
            session.worldSessionId(),
            tick,
            event.content.name,
            event.content.localizedName
        );
    }

    private static BridgeDispatcher.SessionSnapshot currentSessionSnapshot() {
        BridgeDispatcher dispatcher = listenerDispatcher;
        return dispatcher == null ? null : dispatcher.getSessionSnapshot();
    }
}

package mindustrymcp;

import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustrymcp.BridgeDispatcher.BridgeException;
import mindustrymcp.BridgeDispatcher.SessionContext;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

import static mindustrymcp.JsonUtil.*;
import static mindustrymcp.PlanningHandlers.sha256;

/** 采样、重验在主线程一次完成。网络线程仅能从已发布的不可变字符串读取分页。 */
final class IndustrialMiningSnapshot {
    static final int MAX_TILES = 16384, PAGE_TILES = 4096, MAX_PLACEMENTS = 1024, MAX_LINKS = 4096;
    static final int MAX_BYTES = 32 << 20, MAX_PAGE_BYTES = 8 << 20, MAX_MANIFEST_BYTES = 2 << 20;
    static final long TTL_MS = 60000, MAX_WORK_MS = 3000;
    private final LongSupplier nanos;
    private final long workNanos;
    private volatile Frozen cached;
    private volatile Pending pending;
    private record Pending(Jval request, Jval facts, Capture capture, SessionContext session) {}

    IndustrialMiningSnapshot(LongSupplier nanos, long timeoutMs) {
        this.nanos = nanos;
        this.workNanos = TimeUnit.MILLISECONDS.toNanos(Math.min(timeoutMs, MAX_WORK_MS));
    }

    void register(BridgeDispatcher dispatcher, IndustrialPlanningSnapshot industrial) {
        dispatcher.register("l2_planning.freeze_joint_mining_snapshot", params -> begin(dispatcher, industrial, params));
        dispatcher.registerAsyncWithSession("l2_planning.get_joint_mining_manifest",
            (params, session) -> publish(dispatcher, session, params));
        dispatcher.registerAsyncWithSession("l2_planning.get_joint_mining_page",
            (params, session) -> page(dispatcher, session, params, true));
        dispatcher.register("l2_planning.check_joint_mining_placements", params -> check(dispatcher, industrial, params, true));
        dispatcher.register("l2_planning.freeze_mining_snapshot", params -> freeze(dispatcher, industrial, params));
        dispatcher.registerAsyncWithSession("l2_planning.get_mining_snapshot_page",
            (params, session) -> page(dispatcher, session, params, false));
        dispatcher.register("l2_planning.check_mining_placements", params -> check(dispatcher, industrial, params, false));
    }

    record Budget(LongSupplier clock, long start, long limit) {
        void check() {
            require(clock.getAsLong() - start < limit, "FREEZE_TIMEOUT", "冻结或整组预检超时");
        }
    }

    /** 两个长整数均按字符串传输，避免 JS 安全整数上限和截断 tick 造成的身份碰撞。 */
    private record Stamp(long updateId, long tickBits) {
        static Stamp current() {
            require(Vars.state != null && !Vars.state.isMenu() && Double.isFinite(Vars.state.tick)
                && Vars.state.tick >= 0 && Vars.state.tick <= 9007199254740991L && Vars.state.updateId >= 0,
                "NO_WORLD", "没有已就绪的世界");
            return new Stamp(Vars.state.updateId, Double.doubleToRawLongBits(Vars.state.tick));
        }

        String bits() { return HexFormat.of().toHexDigits(tickBits); }
        double tick() { return Double.longBitsToDouble(tickBits); }
        Jval json() {
            return obj().put("updateId", Long.toString(updateId)).put("tickBits", bits()).put("sampledTick", (long)tick());
        }
    }

    /** 标识绑定原冻结帧。重验时以相同身份和当前全部事实重算，当前帧时间另列。 */
    record Capture(String freezeId, Stamp origin, Budget budget) {
        String identity(Jval ref, Jval sector, boolean joint) {
            Jval source = ref.get("source");
            return sha256(String.join("|", joint ? "joint-mining-v3" : "mining-v2", freezeId, Long.toString(origin.updateId()), origin.bits(),
                source.getString("bridgeInstanceId"), source.getString("worldSessionId"), stringifyCompact(sector),
                ref.getString("gameVersion"), ref.getString("rulesFingerprint"), ref.getString("contentDataDigest"),
                ref.getString("mapFingerprint")));
        }
    }

    private record Frozen(String request, String ref, String snapshotId, String manifest, List<String> pages,
                          Stamp origin, Integer sectorId, boolean exceedsLegacyScope, long createdAt, boolean joint) {}

    synchronized void clear() { cached = null; pending = null; }

    // 主线程仅采集一次，网络线程接管脱离世界的投影并完成分页摘要。
    private Jval begin(BridgeDispatcher dispatcher, IndustrialPlanningSnapshot industrial, Jval params) {
        Budget budget = new Budget(nanos, nanos.getAsLong(), workNanos);
        if (params.has("mode")) {
            keys(params, "bounds", "core", "seeds", "products", "mode");
            require(params.get("mode").isString() && "multi_cluster_v1".equals(params.getString("mode")),
                "INVALID_PARAMS", "未知联合采矿模式");
        } else keys(params, "bounds", "core", "seeds", "products");
        keys(params.get("bounds"), "x", "y", "width", "height");
        keys(params.get("core"), "x", "y");
        require(params.get("seeds").isArray() && params.get("seeds").asArray().size <= (params.has("mode") ? 5 : 2), "INVALID_PARAMS", "种子数量超限");
        for (Jval seed : params.get("seeds").asArray()) keys(seed, "x", "y", "resourceId");
        SessionContext session = dispatcher.captureSessionContext();
        Capture capture = new Capture(UUID.randomUUID().toString(), Stamp.current(), budget);
        clear();
        Jval facts = industrial.captureMining(dispatcher, params, capture);
        budget.check();
        require(dispatcher.isSessionCurrent(session) && capture.origin().equals(Stamp.current()),
            "WORLD_SESSION_CHANGED", "联合采样跨帧");
        synchronized (this) {
            require(dispatcher.isSessionCurrent(session), "WORLD_SESSION_CHANGED", "采样会话已失效");
            pending = new Pending(parse(stringifyCompact(params)), facts, capture, session);
        }
        return capture.origin().json().put("schemaVersion", 3).put("freezeId", capture.freezeId())
            .put("readOnly", true).put("modifiesWorld", false).put("queuedCount", 0);
    }

    private Jval publish(BridgeDispatcher dispatcher, SessionContext session, Jval params) {
        keys(params, "freezeId");
        Pending job = pending;
        require(job != null && job.session().equals(session) && job.capture().freezeId().equals(params.getString("freezeId")),
            "SNAPSHOT_EXPIRED", "联合冻结已替换");
        Frozen view;
        synchronized (job) {
            require(pending == job && dispatcher.isSessionCurrent(session), "SNAPSHOT_EXPIRED", "采样失效");
            Capture capture = job.capture();
            try {
                view = encode(job.request(), job.facts(), new Capture(capture.freezeId(), capture.origin(),
                    new Budget(nanos, capture.budget().start(), TimeUnit.MILLISECONDS.toNanos(TTL_MS))));
                synchronized (this) {
                    require(pending == job && dispatcher.isSessionCurrent(session) && !expired(view),
                        "SNAPSHOT_EXPIRED", "发布期间冻结失效");
                    cached = view;
                }
            } finally {
                synchronized (this) { if (pending == job) pending = null; }
            }
        }
        ensureCurrent(dispatcher, session, view);
        return response(view).put("manifest", view.manifest());
    }

    private static Jval sorted(Jval value) {
        if (value.isArray()) {
            Jval rows = arr();
            for (Jval row : value.asArray()) rows.add(sorted(row));
            return rows;
        }
        if (!value.isObject()) {
            require(!value.isNumber() || Double.isFinite(value.asDouble()), "INVALID_NUMBER", "非有限数");
            return value;
        }
        var names = new java.util.TreeSet<String>();
        for (String name : value.asObject().keys()) names.add(name);
        Jval result = obj();
        for (String name : names) result.put(name, sorted(value.get(name)));
        return result;
    }

    private static String wire(Jval value, boolean joint) {
        return stringifyCompact(joint ? sorted(value) : value);
    }

    synchronized void expire() {
        if (pending != null && nanos.getAsLong() - pending.capture().budget().start()
            >= TimeUnit.MILLISECONDS.toNanos(TTL_MS)) pending = null;
        Frozen view = cached;
        if (view != null && expired(view)) clear();
    }

    private boolean expired(Frozen view) {
        return nanos.getAsLong() - view.createdAt() >= TimeUnit.MILLISECONDS.toNanos(TTL_MS);
    }

    private Jval freeze(BridgeDispatcher dispatcher, IndustrialPlanningSnapshot industrial, Jval params) {
        Budget budget = new Budget(nanos, nanos.getAsLong(), workNanos);
        keys(params, "bounds", "core", "products", "seed");
        keys(params.get("bounds"), "x", "y", "width", "height");
        keys(params.get("core"), "x", "y");
        keys(params.get("seed"), "x", "y", "resourceId");
        SessionContext session = dispatcher.captureSessionContext();
        Capture capture = new Capture(UUID.randomUUID().toString(), Stamp.current(), budget);
        clear();
        Jval facts = industrial.captureMining(dispatcher, params, capture);
        Frozen view = encode(params, facts, capture);
        budget.check();
        require(dispatcher.isSessionCurrent(session) && capture.origin().equals(Stamp.current()),
            "WORLD_SESSION_CHANGED", "采样期间世界或更新序号变化");
        cached = view;
        return response(view).put("manifest", view.manifest());
    }

    private Frozen encode(Jval request, Jval facts, Capture capture) {
        boolean joint = request.has("seeds");
        Jval bounds = facts.get("bounds");
        int height = bounds.get("height").asInt(), area = bounds.get("width").asInt() * height;
        int x = bounds.get("x").asInt(), y = bounds.get("y").asInt();
        Jval[] chunks = new Jval[(area + PAGE_TILES - 1) / PAGE_TILES];
        for (int i = 0; i < chunks.length; i++) {
            chunks[i] = obj().put("freezeId", capture.freezeId()).put("pageIndex", i).put("offset", i * PAGE_TILES);
        }
        // 坐标始终使用世界格。跨块的建筑与钻位只在中心所在页出现一次，足迹仍完整保留。
        for (String key : List.of("tiles", "buildings", "drillSites", "oreTiles")) {
            for (Jval chunk : chunks) chunk.put(key, arr());
            Jval rows = (key.equals("oreTiles") ? facts.get("scan") : facts).remove(key);
            for (Jval row : rows.asArray()) {
                int dx = row.get("x").asInt() - x, dy = row.get("y").asInt() - y;
                require(dx >= 0 && dx < area / height && dy >= 0 && dy < height, "SCAN_TRUNCATED", key);
                chunks[(dx * height + dy) / PAGE_TILES].get(key).add(row);
            }
            capture.budget().check();
        }
        List<String> pages = new ArrayList<>();
        Jval descriptors = arr();
        int total = 0;
        for (int i = 0; i < chunks.length; i++) {
            int count = chunks[i].get("tiles").asArray().size;
            require(count == Math.min(PAGE_TILES, area - i * PAGE_TILES), "SCAN_TRUNCATED", "分页缺格");
            String payload = wire(chunks[i], joint);
            int bytes = payload.getBytes(StandardCharsets.UTF_8).length;
            total = checkedSize(total, bytes, MAX_PAGE_BYTES);
            descriptors.add(obj().put("pageIndex", i).put("offset", i * PAGE_TILES).put("count", count)
                .put("bytes", bytes).put("digest", sha256(joint ? "joint-mining-page-v3\n" + payload : payload)));
            pages.add(payload);
            capture.budget().check();
        }
        // 摘要覆盖原始 UTF-8 JSON。客户端先校验原文再解析，避免两端浮点格式差异。
        String manifest = wire(obj().put("schemaVersion", joint ? 3 : 2).put("freezeId", capture.freezeId())
            .put("frame", capture.origin().json()).put("request", request).put("facts", facts)
            .put("pages", descriptors).put("pageBytes", total).put("ttlMs", TTL_MS), joint);
        int bytes = manifest.getBytes(StandardCharsets.UTF_8).length;
        checkedSize(total, bytes, MAX_MANIFEST_BYTES);
        Jval ref = capture.origin().json().put("freezeId", capture.freezeId()).put("globalDigest", sha256(joint ? "joint-mining-manifest-v3\n" + manifest : manifest))
            .put("bridgeInstanceId", facts.get("source").get("bridgeInstanceId"))
            .put("worldSessionId", facts.get("source").get("worldSessionId")).put("sectorId", facts.get("sectorId"));
        boolean exceedsLegacyScope = area > PlanningHandlers.MAX_SCOPE_TILES
            || facts.get("scan").get("scannedCount").asInt() > PlanningHandlers.MAX_CLUSTER_TILES;
        return new Frozen(stringifyCompact(request), stringifyCompact(ref), facts.get("snapshotRef").getString("snapshotId"),
            manifest, List.copyOf(pages), capture.origin(), facts.get("sectorId").isNull() ? null : facts.get("sectorId").asInt(),
            exceedsLegacyScope, capture.budget().start(), joint);
    }

    static int checkedSize(int previous, int bytes, int limit) {
        require(previous >= 0 && bytes > 0 && bytes <= limit && previous <= MAX_BYTES - bytes,
            "FREEZE_BYTE_LIMIT", "单页、清单或冻结总量超限");
        return previous + bytes;
    }

    private Jval page(BridgeDispatcher dispatcher, SessionContext session, Jval params, boolean joint) {
        keys(params, "freezeRef", "pageIndex");
        Frozen view = lookup(dispatcher, session, params.get("freezeRef"));
        require(view.joint() == joint, "FREEZE_MISMATCH", "分页版本不符");
        Jval index = params.get("pageIndex");
        require(index.isNumber() && index.asDouble() == index.asInt() && index.asInt() >= 0
            && index.asInt() < view.pages().size(), "INVALID_PAGE", "分页序号超界");
        Jval result = response(view).put("pageIndex", index.asInt()).put("payload", view.pages().get(index.asInt()));
        ensureCurrent(dispatcher, session, view);
        return result;
    }

    private Jval check(BridgeDispatcher dispatcher, IndustrialPlanningSnapshot industrial, Jval params, boolean joint) {
        Budget budget = new Budget(nanos, nanos.getAsLong(), workNanos);
        keys(params, "freezeRef", "placements", "links");
        require(params.get("placements").isArray() && params.get("links").isArray(), "INVALID_PARAMS", "缺少整组布局");
        int placements = params.get("placements").asArray().size, links = params.get("links").asArray().size;
        require(placements > 0 && links > 0 && placements <= MAX_PLACEMENTS && links <= MAX_LINKS,
            "LAYOUT_LIMIT_EXCEEDED", "整组只允许 1..1024 个设施和 1..4096 条连接");
        SessionContext session = dispatcher.captureSessionContext();
        Frozen view = lookup(dispatcher, session, params.get("freezeRef"));
        require(view.joint() == joint, "FREEZE_MISMATCH", "预检版本不符");
        Stamp now = Stamp.current();
        require(now.updateId() >= view.origin().updateId() && now.tick() >= view.origin().tick(), "STALE", "世界时间回退");
        Capture capture = new Capture(params.get("freezeRef").getString("freezeId"), view.origin(), budget);
        Jval request = parse(view.request());
        Jval result = industrial.checkMining(dispatcher, request, capture, view.snapshotId(), params, response(view));
        budget.check();
        ensureCurrent(dispatcher, session, view);
        require(now.equals(Stamp.current()), "STALE", "整组预检跨更新");
        boolean preview = view.exceedsLegacyScope() || placements > IndustrialPlanningSnapshot.MAX_PLACEMENTS
            || links > IndustrialPlanningSnapshot.MAX_LINKS;
        return result.put("checkedSnapshotId", view.snapshotId()).put("checkedFrame", now.json())
            .put("sameFrame", now.equals(view.origin())).put("previewOnly", preview).put("executable", false)
            .put("proofScope", joint ? "joint_mining_physical_edges_cost_only" : "mining_group_placement_ore_ports_cost_outlets_only");
    }

    private Frozen lookup(BridgeDispatcher dispatcher, SessionContext session, Jval ref) {
        keys(ref, "freezeId", "globalDigest", "bridgeInstanceId", "worldSessionId", "sectorId",
            "sampledTick", "updateId", "tickBits");
        require(ref.get("worldSessionId").isString() && session.worldSessionId().equals(ref.getString("worldSessionId")),
            "WORLD_SESSION_CHANGED", "冻结会话已切换");
        Frozen view = cached;
        ensureCurrent(dispatcher, session, view);
        Jval expected = parse(view.ref());
        for (String key : expected.asObject().keys()) {
            require(stringifyCompact(expected.get(key)).equals(stringifyCompact(ref.get(key))),
                "FREEZE_MISMATCH", "冻结引用不符 " + key);
        }
        return view;
    }

    private void ensureCurrent(BridgeDispatcher dispatcher, SessionContext session, Frozen view) {
        var current = dispatcher.getSessionSnapshot();
        require(dispatcher.isSessionCurrent(session) && current.tick() != null,
            "WORLD_SESSION_CHANGED", "会话切换或没有世界");
        require(view != null && cached == view && !expired(view), "SNAPSHOT_EXPIRED", "冻结已过期或被替换");
        require(Objects.equals(current.sectorId(), view.sectorId()), "WORLD_SESSION_CHANGED", "冻结区块已切换");
        require(current.tick() >= (long)view.origin().tick(), "STALE", "世界时间回退");
    }

    private static Jval response(Frozen view) {
        return obj().put("schemaVersion", view.joint() ? 3 : 2).put("freezeRef", parse(view.ref())).put("status", "CURRENT")
            .put("reasonCodes", arr()).put("readOnly", true).put("modifiesWorld", false).put("queuedCount", 0);
    }

    private static void keys(Jval raw, String... keys) {
        Set<String> allowed = Set.of(keys);
        require(raw != null && raw.isObject() && raw.asObject().size == allowed.size(), "INVALID_PARAMS", "字段数不符");
        for (String key : raw.asObject().keys()) require(allowed.contains(key), "INVALID_PARAMS", "含未知字段");
    }

    private static void require(boolean value, String code, String detail) {
        if (!value) throw new BridgeException(code, detail);
    }
}

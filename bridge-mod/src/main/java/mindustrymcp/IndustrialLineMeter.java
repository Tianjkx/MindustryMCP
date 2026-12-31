package mindustrymcp;

import arc.Core;
import arc.struct.IntSet;
import arc.util.Time;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.content.Liquids;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.BufferItem;
import mindustry.gen.Building;
import mindustry.gen.Groups;
import mindustry.gen.Unit;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.world.Block;
import mindustry.world.DirectionalItemBuffer;
import mindustry.world.Tile;
import mindustry.world.blocks.ConstructBlock.ConstructBuild;
import mindustry.world.blocks.distribution.Conveyor.ConveyorBuild;
import mindustry.world.blocks.distribution.DirectionalUnloader;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.distribution.Junction.JunctionBuild;
import mindustry.world.blocks.logic.LogicBlock;
import mindustry.world.blocks.power.ConsumeGenerator;
import mindustry.world.blocks.power.PowerGenerator;
import mindustry.world.blocks.power.PowerGraph;
import mindustry.world.blocks.power.PowerNode;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.Drill.DrillBuild;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.blocks.production.GenericCrafter.GenericCrafterBuild;
import mindustry.world.blocks.production.Separator;
import mindustry.world.blocks.sandbox.ItemSource;
import mindustry.world.blocks.storage.CoreBlock.CoreBuild;
import mindustry.world.blocks.storage.StorageBlock.StorageBuild;
import mindustry.world.blocks.storage.Unloader;
import mindustry.world.consumers.Consume;
import mindustry.world.consumers.ConsumeItems;
import mindustry.world.meta.BlockStatus;
import mindustry.world.modules.ItemModule;
import mindustrymcp.IndustrialOutletTrace.Edge;
import mindustrymcp.IndustrialOutletTrace.Facility;
import mindustrymcp.IndustrialOutletTrace.Outlet;
import mindustrymcp.PlanningHandlers.Bounds;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * 四项工业样板的只读观测。仅在 Arc 主线程持有本会话的实体引用，向网络层只交付已封存的读数。
 * start 需要 worldSessionId、planDigest、core:{x,y}、items 和完整 buildingIds（含原料与输送段，不含核心）。
 * get/stop 使用 worldSessionId 与返回的 meterId。三种请求的 windowMode 都默认 exact，实机需显式传 frame。
 * 采矿扩展另传 outletPlan，沿用 BRG 的 placements 和 links，每个已建项补齐 buildingId。
 * 旧请求仍核查全部实物，但不声明已比对方案。方案上界只用于拒绝余量不足，不参与实测计数。
 * 调用方不能传入任何计数、时间或闭合结论。
 */
final class IndustrialLineMeter {
    static final int WARMUP = 1200, WINDOW = 1800, WINDOWS = 3;
    private static final int MAX_MEMBERS = 2048, MAX_BUILDINGS = 8192, MAX_UNITS = 4096;
    private static final int MAX_UPDATES = 120_000, MAX_TICKS = 72_000;
    private static final Set<String> PRODUCTS = Set.of("copper", "lead", "graphite", "silicon");

    enum WindowMode {
        EXACT("exact"), FRAME("frame");

        final String label;
        WindowMode(String label) { this.label = label; }

        static WindowMode parse(Jval params) {
            if (!params.has("windowMode")) return EXACT;
            Jval value = params.get("windowMode");
            if (value != null && value.isString()) {
                for (WindowMode mode : values()) if (mode.label.equals(value.asString())) return mode;
            }
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "windowMode 仅接受 exact 或 frame");
        }
    }

    record Scope(String session, String plan, int x, int y, Set<String> items, Set<Integer> ids, WindowMode mode,
                 OutletPlan outletPlan) {
        static Scope parse(Jval params) {
            Jval core = params.get("core"), items = params.get("items"), ids = params.get("buildingIds");
            Jval plan = params.get("planDigest");
            if (plan == null || !plan.isString() || plan.asString().isBlank() || plan.asString().length() > 128
                || core == null || !core.isObject() || items == null || !items.isArray()
                || items.asArray().size < 1 || items.asArray().size > PRODUCTS.size()
                || ids == null || !ids.isArray() || ids.asArray().size < 1 || ids.asArray().size > MAX_MEMBERS) {
                throw invalidScope();
            }
            Set<String> names = new TreeSet<>();
            Set<Integer> members = new TreeSet<>();
            for (Jval item : items.asArray()) {
                if (!item.isString() || !PRODUCTS.contains(item.asString()) || !names.add(item.asString())) {
                    throw invalidScope();
                }
            }
            for (Jval id : ids.asArray()) if (!members.add(integer(id))) throw invalidScope();
            return new Scope(params.getString("worldSessionId"), plan.asString(), integer(core.get("x")),
                integer(core.get("y")), Collections.unmodifiableSet(names), Collections.unmodifiableSet(members),
                WindowMode.parse(params), params.has("outletPlan") ? OutletPlan.parse(params.get("outletPlan"), members, names) : null);
        }

        private static int integer(Jval value) {
            if (value == null || !value.isNumber() || value.asDouble() < 0 || value.asDouble() != value.asInt()) {
                throw invalidScope();
            }
            return value.asInt();
        }

        private static BridgeDispatcher.BridgeException invalidScope() {
            return new BridgeDispatcher.BridgeException("INVALID_PARAMS",
                "请核对方案摘要、核心、物料、建筑 ID 和出矿方案的完整性及唯一性");
        }
    }

    private record Placement(String id, String block, int x, int y, int rotation, String ore, boolean reused) {}
    private record Forecast(long upperBound, int coveredTicks, String evidenceRef) {}
    private record Target(long numerator, long denominator) {
        String minimum(BigDecimal duration) {
            return duration.multiply(BigDecimal.valueOf(numerator))
                .divide(BigDecimal.valueOf(denominator).multiply(BigDecimal.valueOf(60)), 0, RoundingMode.CEILING)
                .toPlainString();
        }
    }
    private record Reservation(Forecast planned, Forecast existing, Target target) {}

    /** 只保留有界、不可变的声明。顺序不影响重试，换端点、上界或目标均需停止原观测。 */
    private record OutletPlan(String team, int coreId, String poolId, Set<Integer> poolMembers,
                              Map<Integer, Placement> placements, Set<Edge> links, Map<String, Reservation> inventory) {
        static OutletPlan parse(Jval plan, Set<Integer> members, Set<String> items) {
            keys(plan, "team", "coreId", "poolId", "poolMembers", "placements", "links", "inventory");
            Map<Integer, Placement> placements = new HashMap<>();
            Set<String> ids = new HashSet<>(Set.of("core"));
            for (Jval row : rows(plan, "placements", IndustrialMiningSnapshot.MAX_PLACEMENTS)) {
                keys(row, "facilityId", "buildingId", "blockId", "position", "rotation", "resourceId", "reusedExisting");
                String id = text(row, "facilityId");
                if (!id.equals(id.trim()) || row.has("reusedExisting") && !row.get("reusedExisting").isBoolean()) {
                    throw Scope.invalidScope();
                }
                int buildingId = Scope.integer(row.get("buildingId"));
                Jval pos = row.get("position");
                keys(pos, "x", "y");
                Placement place = new Placement(id, text(row, "blockId"), Scope.integer(pos.get("x")),
                    Scope.integer(pos.get("y")), Scope.integer(row.get("rotation")),
                    row.has("resourceId") ? text(row, "resourceId") : null, row.getBool("reusedExisting", false));
                if (!ids.add(id) || placements.put(buildingId, place) != null) throw Scope.invalidScope();
            }
            if (!placements.keySet().equals(members)) throw Scope.invalidScope();
            Set<Edge> links = new HashSet<>();
            for (Jval row : rows(plan, "links", IndustrialMiningSnapshot.MAX_LINKS)) {
                keys(row, "fromFacilityId", "toFacilityId", "resourceId");
                Edge link = new Edge(text(row, "fromFacilityId"), text(row, "toFacilityId"), text(row, "resourceId"));
                if (!ids.contains(link.from()) || !ids.contains(link.to()) || link.from().equals("core")
                    || link.from().equals(link.to()) || !links.add(link)) throw Scope.invalidScope();
            }
            Set<Integer> pool = new TreeSet<>();
            for (Jval id : rows(plan, "poolMembers", MAX_BUILDINGS)) if (!pool.add(Scope.integer(id))) throw Scope.invalidScope();
            Map<String, Reservation> inventory = new HashMap<>();
            for (Jval row : rows(plan, "inventory", items.size())) {
                keys(row, "resourceId", "plannedInbound", "existingInbound", "exactTargetRate");
                String resource = text(row, "resourceId");
                if (!resource.startsWith("item:") || !items.contains(resource.substring(5))) throw Scope.invalidScope();
                Target target = null;
                if (row.has("exactTargetRate")) {
                    Jval rate = row.get("exactTargetRate");
                    keys(rate, "numerator", "denominator", "unit");
                    if (!"item/s".equals(text(rate, "unit"))) throw Scope.invalidScope();
                    target = new Target(safeLong(rate.get("numerator"), 1), safeLong(rate.get("denominator"), 1));
                }
                Reservation value = new Reservation(forecast(row.get("plannedInbound")), forecast(row.get("existingInbound")), target);
                if (inventory.put(resource.substring(5), value) != null) throw Scope.invalidScope();
            }
            if (!inventory.keySet().equals(items)) throw Scope.invalidScope();
            return new OutletPlan(text(plan, "team"), Scope.integer(plan.get("coreId")), text(plan, "poolId"),
                Set.copyOf(pool), Map.copyOf(placements), Set.copyOf(links), Map.copyOf(inventory));
        }

        private static Forecast forecast(Jval value) {
            if (value == null || value.isNull()) return null;
            keys(value, "upperBound", "coveredTicks", "evidenceRef");
            return new Forecast(safeLong(value.get("upperBound"), 0), Scope.integer(value.get("coveredTicks")),
                text(value, "evidenceRef"));
        }

        private static long safeLong(Jval value, int minimum) {
            if (value == null || !value.isNumber() || value.asDouble() < minimum || value.asDouble() > 9007199254740991L
                || value.asDouble() != value.asLong()) throw Scope.invalidScope();
            return value.asLong();
        }

        private static void keys(Jval row, String... names) {
            if (row == null || !row.isObject()) throw Scope.invalidScope();
            Set<String> allowed = Set.of(names);
            for (String key : row.asObject().keys()) if (!allowed.contains(key)) throw Scope.invalidScope();
        }

        private static String text(Jval row, String key) {
            Jval value = row.get(key);
            if (value == null || !value.isString() || value.asString().isBlank() || value.asString().length() > 128) {
                throw Scope.invalidScope();
            }
            return value.asString();
        }

        private static Iterable<Jval> rows(Jval row, String key, int max) {
            Jval value = row.get(key);
            if (value == null || !value.isArray() || value.asArray().isEmpty() || value.asArray().size > max) {
                throw Scope.invalidScope();
            }
            return value.asArray();
        }
    }

    // BigDecimal(double) 精确展开原始二进制值。先减成 double 或使用 valueOf(double) 都会抹掉临界差值。
    static BigDecimal rawSpan(double from, double to) {
        return new BigDecimal(to).subtract(new BigDecimal(from));
    }

    private record Stamp(double raw, long id, float delta) {
        static Stamp now() { return new Stamp(Vars.state.tick, Vars.state.updateId, Time.delta); }

        Jval json() {
            Jval point = JsonUtil.obj();
            point.put("rawGameTick", number(raw));
            point.put("rawGameTickBits", HexFormat.of().toHexDigits(Double.doubleToRawLongBits(raw)));
            point.put("rawGameTickText", Double.isFinite(raw) ? Jval.valueOf(Double.toString(raw)) : Jval.NULL);
            point.put("updateId", Long.toString(id));
            point.put("deltaTicks", number(delta));
            return point;
        }
    }

    /** 只保留 S、当前段起点、相邻两帧和本段最大跨度两端。每段以实际过界点重新起算。 */
    private static final class FrameClock {
        private static final BigDecimal MAX_STEP = BigDecimal.valueOf(6);
        private static final BigDecimal LIMIT = BigDecimal.valueOf(MAX_TICKS);
        final Stamp start;
        Stamp anchor, previous, current, maxFrom, maxTo;
        BigDecimal step, duration, maximum = BigDecimal.ZERO;
        int checked;
        double simulation;

        FrameClock(Stamp start) { this.start = anchor = previous = start; }

        boolean observe(int minimum) {
            current = Stamp.now();
            step = rawSpan(previous.raw, current.raw);
            require(step.signum() > 0 && step.compareTo(MAX_STEP) <= 0, "FRAME_STEP_EXCEEDED");
            require(rawSpan(start.raw, current.raw).compareTo(LIMIT) <= 0, "BOUNDARY_TIMEOUT");
            if (step.compareTo(maximum) > 0) {
                maximum = step;
                maxFrom = previous;
                maxTo = current;
            }
            checked++;
            simulation += current.delta;
            duration = rawSpan(anchor.raw, current.raw);
            return duration.compareTo(BigDecimal.valueOf(minimum)) >= 0;
        }

        Jval boundary(int minimum) {
            BigDecimal limit = BigDecimal.valueOf(minimum);
            require(rawSpan(anchor.raw, previous.raw).compareTo(limit) < 0 && duration.compareTo(limit) >= 0
                && duration.compareTo(limit.add(MAX_STEP)) < 0 && previous.id + 1 == current.id
                && checked == current.id - anchor.id && checked > 0, "FRAME_BOUNDARY_UNPROVEN");
            Jval point = current.json();
            point.put("previousFrame", previous.json());
            Jval segment = JsonUtil.obj();
            segment.put("minimumTicks", minimum);
            segment.put("durationExactTicks", duration.toPlainString());
            segment.put("checkedUpdates", checked);
            segment.put("simulationDeltaTicks", number(simulation));
            segment.put("maxFrameTicks", number(maximum.doubleValue()));
            segment.put("maxFrameExactTicks", maximum.toPlainString());
            segment.put("maxFrameStart", maxFrom.json());
            segment.put("maxFrameEnd", maxTo.json());
            segment.put("continuous", true);
            point.put("segment", segment);
            return point;
        }

        void advance(boolean crossed) {
            previous = current;
            if (crossed) {
                anchor = current;
                checked = 0;
                simulation = 0;
                maximum = BigDecimal.ZERO;
                maxFrom = maxTo = null;
            }
        }
    }

    private final Scope scope;
    private final String id;
    private final boolean frame;
    private FrameClock clock;
    private Jval startEvidence;
    private final Map<Item, Line> lines = new LinkedHashMap<>();
    private final List<Member> all = new ArrayList<>();
    private final Map<Building, Member> roster = new IdentityHashMap<>();
    private final List<Source> sources = new ArrayList<>();
    private final Map<ConveyorBuild, Inlet> belts = new IdentityHashMap<>();
    private final Map<JunctionBuild, Inlet[]> junctions = new IdentityHashMap<>();
    private final Map<Building, Set<Item>> inputs = new IdentityHashMap<>();
    private final List<Delivery> deliveries = new ArrayList<>();
    private final Map<Integer, Cell> watched = new HashMap<>();
    private final Jval poolMembers = JsonUtil.arr(), inventoryWindows = JsonUtil.arr();
    private Jval outlets = JsonUtil.arr();
    private boolean planMatched;
    private String poolId;
    private final Jval coalFeeds = JsonUtil.arr();
    private final List<Jval> boundaries = new ArrayList<>(), windows = new ArrayList<>();
    private final Jval members = JsonUtil.arr();
    private final Grid grid = new Grid();
    private final IntSet previousUnits = new IntSet();
    private Unit failedUnit;
    private int verifiedFrames, coverageFrames, gridFrames;
    private FactoryStatusReader.Coverage lastCoverage;
    private boolean havePrevious;
    private Team team;
    private CoreBuild core;
    private String teamName;
    private int coreId = -1;
    private int capacity;
    private double started = Double.NaN, tick = Double.NaN, boundary = -1, deltaSum, maxFrameTicks;
    private long updateId, boundaryUpdate;
    private int updates, misses, wave, startWave, discarded;
    private String reason;
    private Jval baseline, lastMiss, failure;
    private FactoryStatusReader.Coverage coverage;
    private boolean silicon;

    IndustrialLineMeter(Scope scope, String id, BridgeDispatcher dispatcher) {
        this.scope = scope;
        this.id = id;
        this.frame = scope.mode == WindowMode.FRAME;
        try {
            require(Vars.state != null && !Vars.state.isMenu() && Vars.world != null && Vars.state.rules != null
                && Vars.state.teams != null && Vars.state.stats != null && Vars.content != null, "NO_WORLD");
            team = Vars.state.rules.defaultTeam;
            require(team != null && Vars.world.build(scope.x, scope.y) instanceof CoreBuild, "CORE_UNKNOWN");
            core = (CoreBuild) Vars.world.build(scope.x, scope.y);
            coreId = core.id;
            teamName = team.name;
            poolId = scope.session + "/core/" + coreId;
            require(core.team == team && core.tileX() == scope.x && core.tileY() == scope.y
                && core.items != null && core.storageCapacity > 0, "CORE_POOL_UNKNOWN");
            capacity = core.storageCapacity;
            started = tick = Vars.state.tick;
            updateId = Vars.state.updateId;
            startWave = wave = Vars.state.wave;
            require(validTick(tick), "INVALID_TICK");
            if (frame) {
                require(updateId >= 0, "INVALID_UPDATE_ID");
                clock = new FrameClock(Stamp.now());
                startEvidence = clock.start.json();
            }
            for (String name : scope.items) {
                Item item = Vars.content.item(name);
                require(item != null && item.buildable, "ITEM_UNKNOWN");
                require(core.items.get(item) < capacity, "CORE_FULL");
                lines.put(item, new Line(item));
            }
            silicon = lines.containsKey(Items.silicon);
            checkWorld(dispatcher);
            bindMembers();
            baseline = logistics(dispatcher);
            bindRoutes();
            readFrame(false);
            for (Line line : lines.values()) line.previous = line.reading();
            for (Delivery delivery : deliveries) delivery.remember();
            checkInventory();
            planMatched = scope.outletPlan != null;
            if (frame) {
                startEvidence.put("items", itemReadings());
                rememberFrame();
            }
        } catch (Unavailable ex) {
            invalidate(ex.getMessage(), ex.building, null);
            if (ex.detail != null) failure.put("outlet", ex.detail);
            if (ex.getCause() instanceof BridgeDispatcher.BridgeException trace) {
                failure.put("outletReason", trace.code).put("outletDetail", trace.getMessage());
            }
        } catch (RuntimeException ex) {
            invalidate("OBSERVATION_FAILED", null, null);
            failure.put("exceptionType", ex.getClass().getSimpleName());
        }
    }

    Scope scope() { return scope; }
    String id() { return id; }

    private boolean finished() { return reason != null || windows.size() == WINDOWS; }

    void onTileChange(Tile tile) {
        if (!finished() && tile != null && watched.containsKey(tile.pos())) {
            invalidate("LAYOUT_CHANGED", tile.build, null);
            failure.put("x", tile.x).put("y", tile.y);
        }
    }

    void onEvent(String code, Building building, Item item, Integer amount) {
        if (finished()) return;
        if (building != null && building.team != team && building.id != coreId && !scope.ids.contains(building.id)
            && !code.equals("TEAM_CHANGED") && !code.startsWith("BUILD_")) return;
        invalidate(code, building, item);
        if (amount != null) failure.put("eventAmount", amount.intValue());
    }

    private void invalidate(String code, Building building, Item item) {
        if (finished()) return;
        reason = code;
        failure = JsonUtil.obj();
        failure.put("reason", code);
        if (Vars.state != null) {
            failure.put("rawGameTick", number(Vars.state.tick));
            if (frame) failure.put("updateId", Long.toString(Vars.state.updateId));
            else failure.put("updateId", Vars.state.updateId);
            failure.put("wave", Vars.state.wave);
        }
        if (building != null) failure.put("buildingId", building.id);
        if (item != null) failure.put("item", item.name);
        if (core != null) failure.put("coreHealth", number(core.health));
        if ("GLOBAL_RATE_COVERAGE_INCOMPLETE".equals(code) && coverage != null) coverage.writeTo(failure);
        if (frame) {
            try {
                captureFailure(building);
            } catch (RuntimeException ex) {
                // 损坏的对象可能连诊断字段也无法读取。保留最初原因，绝不让异常逃出事件处理器。
                failure.put("diagnosticFailure", ex.getClass().getSimpleName());
            }
        }
        discarded += windows.size();
        windows.clear();
        boundary = -1;
        releaseWorld();
    }

    private void captureFailure(Building building) {
        failure.put("completedWindows", windows.size());
        failure.put("checkedBeforeFailure", verifiedFrames);
        failure.put("previousFrame", havePrevious ? clock.previous.json() : Jval.NULL);
        if (Vars.state == null) return;
        Stamp now = Stamp.now();
        Jval current = now.json();
        failure.put("currentFrame", current);
        if (Core.graphics != null) current.put("graphicsStepTicks", number(Core.graphics.getDeltaTime() * 60f));
        if (havePrevious && Double.isFinite(now.raw)) {
            failure.put("rawStepExactTicks", rawSpan(clock.previous.raw, now.raw).toPlainString());
        }
        if (silicon && grid.graph != null) {
            if (havePrevious) failure.get("previousFrame").put("power", grid.previousPoint());
            if (grid.readUpdate == now.id) current.put("power", grid.point());
        }
        if ("GLOBAL_RATE_COVERAGE_INCOMPLETE".equals(reason)) {
            if (lastCoverage != null && havePrevious) lastCoverage.writeTo(failure.get("previousFrame"));
            if (coverage != null) {
                coverage.writeTo(current);
                failure.put("buildingId", coverage.firstUnresolvedId());
                for (Member member : all) if (member.id == coverage.firstUnresolvedId()) building = member.build;
            }
        }
        if (failedUnit != null) {
            failure.put("unitId", failedUnit.id);
            if (havePrevious && previousUnits.contains(failedUnit.id)) {
                Jval previous = failure.get("previousFrame");
                previous.put("unitId", failedUnit.id);
                previous.put("carried", 0);
                previous.put("plans", 0);
                previous.put("mining", false);
            }
            current.put("unitId", failedUnit.id);
            current.put("carried", failedUnit.stack == null ? Jval.NULL : Jval.valueOf(failedUnit.stack.amount));
            current.put("plans", failedUnit.plans == null ? Jval.NULL : Jval.valueOf(failedUnit.plans.size));
            current.put("mining", failedUnit.mineTile != null);
            if (failedUnit.stack != null && failedUnit.stack.item != null) current.put("item", failedUnit.stack.item.name);
        }
        if (building == null && reason.startsWith("CORE_")) building = core;
        if (building == null) return;
        failure.put("buildingId", building.id);
        // 首错证据复用本次实际消费检查。诊断阶段不能再次查询消费器，或把上一帧的状态写进当前帧。
        FactoryStatusReader.Operation op = null;
        for (Member member : all) {
            if (member.build != building) continue;
            if (havePrevious) failure.get("previousFrame").put("entity", member.watch.last.json());
            if (member.watch.checkedAt == now.id && (!havePrevious || now.id != clock.previous.id)) {
                op = member.watch.current;
            }
            break;
        }
        EntityReading observed = new EntityReading();
        observed.capture(building, op);
        current.put("entity", observed.json());
    }

    private void releaseWorld() {
        core = null;
        team = null;
        failedUnit = null;
        previousUnits.clear();
        grid.graph = null;
        all.clear();
        roster.clear();
        sources.clear();
        deliveries.clear();
        watched.clear();
        inputs.clear();
        junctions.clear();
        belts.clear();
        lines.clear();
    }

    /** 每个 afterGameUpdate 恰好一次。绝不从信封的 long tick 推断边界。 */
    void sample(BridgeDispatcher dispatcher) {
        if (finished()) return;
        try {
            checkWorld(dispatcher);
            double now = Vars.state.tick;
            require(validTick(now) && now > tick && updateId != Long.MAX_VALUE
                && Vars.state.updateId == updateId + 1, "UPDATE_GAP");
            // 唯一一次按引擎规则做浮点加法，用于核对 Logic.update 的实际推进。V2 的门槛另用精确差值。
            require(Core.graphics != null && now == tick + Core.graphics.getDeltaTime() * 60f, "TICK_DISCONTINUITY");
            require(Float.isFinite(Time.delta) && Time.delta > 0f, "INVALID_FRAME_DELTA");
            require(updates < MAX_UPDATES, "BOUNDARY_TIMEOUT");
            updates++;
            boolean crossed;
            double elapsed;
            if (frame) {
                crossed = clock.observe(boundary < 0 ? WARMUP : WINDOW);
                elapsed = clock.step.doubleValue();
            } else {
                require(now - started <= MAX_TICKS, "BOUNDARY_TIMEOUT");
                elapsed = now - tick;
                crossed = exactBoundary(now);
            }
            tick = now;
            updateId = Vars.state.updateId;
            wave = Vars.state.wave;
            boolean measuring = boundary >= 0 || crossed;
            readFrame(measuring);
            for (Line line : lines.values()) {
                String mismatch = line.reconcile();
                if (mismatch != null) {
                    invalidate(mismatch, core, line.item);
                    failure.put("previous", line.previous.json(line.item));
                    failure.put("current", line.reading().json(line.item));
                    return;
                }
                if ((frame || boundary >= 0) && line.reading().total() - line.initialTotal > line.plannedUpperBound) {
                    throw new Unavailable("INBOUND_BOUND_INCONSISTENT", core);
                }
            }
            // 先核对核心与所有成品，再用已核对的成品批次复算各台工厂的原料消耗。
            for (Delivery delivery : deliveries) delivery.reconcile();
            for (Line line : lines.values()) line.previous = line.reading();
            if (frame && measuring) recordChecks();
            if (boundary < 0) {
                if (crossed) saveBoundary(dispatcher);
            } else {
                deltaSum += Time.delta;
                maxFrameTicks = Math.max(maxFrameTicks, elapsed);
                for (Source source : sources) source.accumulate(elapsed);
                if (silicon) grid.accumulate();
                if (crossed) finishWindow(dispatcher);
            }
            if (frame) {
                clock.advance(crossed);
                if (!finished()) rememberFrame();
            }
        } catch (Unavailable ex) {
            invalidate(ex.getMessage(), ex.building, null);
            if (ex.detail != null) failure.put("outlet", ex.detail);
        } catch (RuntimeException ex) {
            invalidate("OBSERVATION_FAILED", null, null);
            failure.put("exceptionType", ex.getClass().getSimpleName());
        }
    }

    private boolean exactBoundary(double now) {
        if (boundary >= 0 && now > boundary + WINDOW) {
            lastMiss = JsonUtil.obj();
            lastMiss.put("expected", (long) boundary + WINDOW);
            lastMiss.put("observed", number(now));
            lastMiss.put("updateId", Vars.state.updateId);
            misses++;
            discarded += windows.size();
            windows.clear();
            boundaries.clear();
            boundary = -1;
        }
        return boundary < 0 ? now % 1d == 0d && rawSpan(started, now).compareTo(BigDecimal.valueOf(WARMUP)) >= 0
            : now == boundary + WINDOW;
    }

    private void finishWindow(BridgeDispatcher dispatcher) {
        Jval window = JsonUtil.obj();
        double duration = frame ? clock.duration.doubleValue() : WINDOW;
        long count = updateId - boundaryUpdate;
        if (frame) {
            window.put("startBoundary", windows.size());
            window.put("endBoundary", windows.size() + 1);
            window.put("durationExactTicks", clock.duration.toPlainString());
            window.put("checks", checks(count));
        } else {
            window.put("startGameTick", (long) boundary);
            window.put("endGameTick", (long) tick);
        }
        window.put("updates", count);
        window.put("simulationDeltaTicks", number(deltaSum));
        window.put("maxFrameTicks", number(maxFrameTicks));
        Jval products = JsonUtil.arr(), rates = JsonUtil.arr(), receipts = JsonUtil.arr();
        for (Line line : lines.values()) {
            Jval row = line.result(sources, duration);
            if (scope.outletPlan != null) {
                Target target = scope.outletPlan.inventory.get(line.item.name).target;
                if (target != null) {
                    row.put("exactTargetRate", JsonUtil.obj().put("numerator", target.numerator)
                        .put("denominator", target.denominator).put("unit", "item/s"));
                    row.put("minimumDeliveryItems", target.minimum(frame ? clock.duration : BigDecimal.valueOf(WINDOW)));
                }
            }
            products.add(row);
        }
        for (Source source : sources) rates.add(source.result(duration));
        for (Delivery delivery : deliveries) receipts.add(delivery.result());
        window.put("items", products);
        window.put("sourceRates", rates);
        window.put("terminalDeliveries", receipts);
        if (silicon) window.put("power", grid.result(deltaSum, duration));
        // 先确认末端全图证据齐全，再发布本窗。下一窗直接复用这个边界。
        saveBoundary(dispatcher);
        windows.add(window);
        if (finished()) releaseWorld();
    }

    private Jval itemReadings() {
        Jval counts = JsonUtil.arr();
        for (Line line : lines.values()) counts.add(line.previous.json(line.item));
        return counts;
    }

    private void saveBoundary(BridgeDispatcher dispatcher) {
        // 精确模式错过整数边界会整链重采，不能把原来 6600 tick 的余量凭据无限延长。
        boolean recheck = !frame && boundary < 0 && rawSpan(started, tick).compareTo(BigDecimal.valueOf(WARMUP)) > 0;
        Jval point;
        if (frame) {
            point = clock.boundary(boundaries.isEmpty() ? WARMUP : WINDOW);
            if (boundaries.isEmpty()) point.put("admission", checks(1));
        } else {
            point = JsonUtil.obj();
            point.put("gameTick", (long) tick);
            point.put("rawGameTick", number(tick));
            point.put("updateId", updateId);
        }
        point.put("wave", wave);
        if (recheck) point.put("inventoryWindows", checkInventory());
        point.put("coreHealth", number(core.health));
        point.put("logistics", logistics(dispatcher));
        for (Line line : lines.values()) line.start = line.previous;
        point.put("items", itemReadings());
        if (silicon) point.put("power", grid.point());
        boundaries.add(point);
        boundary = tick;
        boundaryUpdate = updateId;
        deltaSum = maxFrameTicks = 0;
        for (Source source : sources) source.reset();
        for (Delivery delivery : deliveries) delivery.reset();
        if (frame) resetChecks();
        grid.reset();
    }

    Jval report() {
        Jval result = JsonUtil.obj();
        result.put("worldSessionId", scope.session);
        result.put("planDigest", scope.plan);
        result.put("meterId", id);
        result.put("windowMode", scope.mode.label);
        if (frame) {
            result.put("reportVersion", 1);
            result.put("start", startEvidence == null ? Jval.NULL : startEvidence);
            result.put("maxAllowedFrameTicks", 6);
        }
        if (silicon) result.put("coalFeeds", coalFeeds);
        result.put("outletPlanMatched", planMatched);
        result.put("outlets", outlets);
        result.put("poolId", poolId == null ? Jval.NULL : Jval.valueOf(poolId));
        result.put("poolMembers", poolMembers);
        result.put("inventoryWindows", inventoryWindows);
        result.put("modifiesWorld", false);
        result.put("available", windows.size() == WINDOWS);
        result.put("status", reason != null ? "UNAVAILABLE" : finished() ? "COMPLETE" :
            boundary >= 0 ? "MEASURING" : (frame || tick - started < WARMUP) ? "WARMING_UP" : "WAITING_BOUNDARY");
        result.put("reason", reason == null ? Jval.NULL : Jval.valueOf(reason));
        result.put("failure", failure == null ? Jval.NULL : failure);
        result.put("startRawGameTick", number(started));
        result.put("lastRawGameTick", number(tick));
        if (frame) result.put("lastUpdateId", Long.toString(updateId));
        else result.put("lastUpdateId", updateId);
        result.put("updates", updates);
        result.put("waveAtStart", startWave);
        result.put("wave", wave);
        result.put("warmupTicks", WARMUP);
        result.put("windowTicks", WINDOW);
        result.put("expectedNextTick", frame || finished() || boundary < 0
            ? Jval.NULL : Jval.valueOf((long) boundary + WINDOW));
        result.put("missedBoundaries", misses);
        result.put("lastMiss", lastMiss == null ? Jval.NULL : lastMiss);
        result.put("discardedWindows", discarded);
        result.put("coreX", scope.x);
        result.put("coreY", scope.y);
        result.put("coreId", coreId < 0 ? Jval.NULL : Jval.valueOf(coreId));
        result.put("coreCapacity", capacity);
        result.put("team", teamName == null ? Jval.NULL : Jval.valueOf(teamName));
        Jval requested = JsonUtil.arr();
        for (String name : scope.items) requested.add(name);
        result.put("items", requested);
        result.put("maxUpdates", MAX_UPDATES);
        result.put("maxTicks", MAX_TICKS);
        result.put("members", members);
        result.put("baseline", baseline == null ? Jval.NULL : baseline);
        result.put("countUnit", "items");
        result.put("rateUnit", "items/60_game_ticks");
        result.put("basis", "单核心同池净增与原生 coreItemCount 逐更新核对；加生产端、普通带和交叉器四向在途变化。并入核心的仓储只计一次。");
        result.put("rateBasis", "额定按实际 tick 间隔加权；效率估算累加各帧速率×Time.delta，再除以窗口 tick。");
        result.put("deliveryBasis", "按终点实体与物料逐更新核对出货、在途变化和收货。合流后不分摊终点件数，采集完整不代表达标。");
        Jval points = JsonUtil.arr(), results = JsonUtil.arr();
        for (Jval point : boundaries) points.add(point);
        for (Jval window : windows) results.add(window);
        result.put("boundaries", points);
        result.put("windows", results);
        return result;
    }

    private void checkWorld(BridgeDispatcher dispatcher) {
        require(Vars.state != null && !Vars.state.isMenu() && !Vars.state.gameOver && Vars.world != null
            && Vars.state.rules != null && Vars.state.rules.defaultTeam == team && Vars.state.stats != null
            && Vars.net != null && !Vars.net.client() && !dispatcher.isGodMode() && !Vars.state.isEditor()
            && !Vars.state.rules.isInfiniteResources(team) && !team.rules().fillItems, "WORLD_NOT_AUTHORITATIVE");
        Teams.TeamData data = team.data();
        require(data.cores.size == 1 && data.cores.first() == core && core.enabled && core.storageCapacity == capacity
            && core.items != null && core.isValid(), "CORE_POOL_CHANGED");
        require(data.buildings.size <= MAX_BUILDINGS && Groups.unit != null && Groups.unit.size() <= MAX_UNITS,
            "SCAN_LIMIT");
    }

    private record Member(Building build, int id, int x, int y, Block block, int rotation, float health,
                          ItemModule inventory, boolean selected, Watch watch) {
        Member(Building b, boolean selected) {
            this(b, b.id, b.tileX(), b.tileY(), b.block, b.rotation, b.health, b.items, selected, new Watch());
        }

        void verify(Team team) {
            if (build.team != team || build.block != block || build.id != id || build.rotation != rotation
                || build.items != inventory || !build.isValid() || build.tileX() != x || build.tileY() != y
                || Vars.world.build(x, y) != build) {
                throw new Unavailable("LAYOUT_CHANGED", build);
            }
            if (!Float.isFinite(build.health) || build.health < health) throw new Unavailable("BATTLE_DAMAGE", build);
        }

        Jval json() {
            Jval row = JsonUtil.obj();
            row.put("id", id);
            row.put("x", x);
            row.put("y", y);
            row.put("block", block.name);
            row.put("team", build.team.name);
            row.put("footprint", BlueprintPreflight.computeFootprint(x, y, block.size).toJson());
            row.put("rotation", rotation);
            row.put("health", number(health));
            return row;
        }
    }

    /** 每个实体只保留最后一次已接受的原始读数。失败时才生成前后两个 JSON 对象。 */
    private static final class EntityReading {
        int id, rotation, total, coal, sand, oreTiles, beltLength, copper, lead, graphite, silicon, teamId;
        String block, ore;
        boolean enabled;
        float health, efficiency, power, progress, fuelTime, generation;
        final int[] junction = new int[4];
        FactoryStatusReader.Operation operation;

        void capture(Building b, FactoryStatusReader.Operation status) {
            id = b.id;
            rotation = b.rotation;
            teamId = b.team == null ? -1 : b.team.id;
            block = b.block == null ? null : b.block.name;
            enabled = b.enabled;
            health = b.health;
            efficiency = b.efficiency;
            power = b.power == null ? Float.NaN : b.power.status;
            total = b.items == null ? -1 : b.items.total();
            coal = b.items == null ? -1 : b.items.get(Items.coal);
            sand = b.items == null ? -1 : b.items.get(Items.sand);
            if (b.items != null) {
                copper = b.items.get(Items.copper);
                lead = b.items.get(Items.lead);
                graphite = b.items.get(Items.graphite);
                silicon = b.items.get(Items.silicon);
            }
            oreTiles = b instanceof DrillBuild drill ? drill.dominantItems : -1;
            ore = b instanceof DrillBuild drill && drill.dominantItem != null ? drill.dominantItem.name : null;
            progress = b instanceof DrillBuild drill ? drill.progress
                : b instanceof GenericCrafterBuild crafter ? crafter.progress : Float.NaN;
            if (b instanceof PowerGenerator.GeneratorBuild gen) {
                fuelTime = gen.generateTime;
                generation = gen.getPowerProduction();
            }
            beltLength = b instanceof ConveyorBuild belt ? belt.len : -1;
            if (b instanceof JunctionBuild crossing) {
                for (int i = 0; i < 4; i++) junction[i] = crossing.buffer == null || crossing.buffer.indexes == null
                    || crossing.buffer.indexes.length <= i ? -1 : crossing.buffer.indexes[i];
            }
            operation = status;
        }

        Jval json() {
            Jval value = JsonUtil.obj();
            value.put("buildingId", id);
            value.put("block", block == null ? Jval.NULL : Jval.valueOf(block));
            value.put("teamId", teamId);
            value.put("rotation", rotation);
            value.put("enabled", enabled);
            value.put("health", number(health));
            value.put("efficiency", number(efficiency));
            value.put("powerStatus", number(power));
            if (Float.isFinite(power)) value.put("powerStatusBits", floatBits(power));
            if (total >= 0) {
                value.put("total", total);
                value.put("coal", coal);
                value.put("sand", sand);
                value.put("copper", copper);
                value.put("lead", lead);
                value.put("graphite", graphite);
                value.put("silicon", silicon);
            }
            if (oreTiles >= 0) value.put("dominantItems", oreTiles);
            if (ore != null) value.put("dominantItem", ore);
            if (beltLength >= 0) value.put("beltLength", beltLength);
            if ("junction".equals(block)) {
                Jval sizes = JsonUtil.arr();
                for (int count : junction) sizes.add(count);
                value.put("queueLengths", sizes);
            }
            value.put("progress", number(progress));
            if ("combustion-generator".equals(block)) {
                value.put("generateTime", number(fuelTime));
                value.put("generation", number(generation));
            }
            if (operation != null) {
                value.put("state", operation.state());
                value.put("inputsKnown", operation.inputsKnown());
                value.put("inputsSatisfied", operation.inputsSatisfied());
                value.put("powerRequired", operation.powerRequired());
                value.put("powerKnown", operation.powerKnown());
                value.put("powerSatisfied", operation.powerSatisfied());
            }
            return value;
        }
    }

    /** 通过全部逐帧检查后才累加。B0 准入与之后三个左开右闭区间各自清零。 */
    private static final class Watch {
        final EntityReading last = new EntityReading();
        FactoryStatusReader.Operation current;
        long checkedAt = -1;
        int rosterUpdate = -1;
        boolean onGrid;
        int checked, running, inputs, supplied;
        float minimum = Float.POSITIVE_INFINITY;

        void accept(Building b) {
            checked++;
            if (current != null) {
                if (b.block == Blocks.combustionGenerator ? b.getPowerProduction() > 0f
                    : "RUNNING".equals(current.state())) running++;
                if (current.inputsKnown() && current.inputsSatisfied()) inputs++;
                if (current.powerKnown() && current.powerSatisfied()) supplied++;
                if (current.powerRequired()) minimum = Math.min(minimum, b.power.status);
            }
        }

        Jval json(Member member, long expected) {
            boolean active = member.build instanceof DrillBuild || member.build instanceof GenericCrafterBuild
                || member.block == Blocks.combustionGenerator;
            if (expected != checked || active && (current == null || running != checked || inputs != checked
                || supplied != checked || current.powerRequired() && !Float.isFinite(minimum))) {
                throw new Unavailable("MEMBER_CHECK_GAP", member.build);
            }
            Jval value = JsonUtil.obj();
            value.put("buildingId", member.id);
            value.put("expectedUpdates", expected);
            value.put("checkedUpdates", checked);
            value.put("completeCoverage", checked == expected);
            value.put("gapCount", expected - checked);
            value.put("pollutionFreeUpdates", checked);
            value.put("pollutionCount", 0);
            value.put("runningRequired", active);
            if (active) {
                value.put("runningUpdates", running);
                value.put("continuousRunning", running == expected);
            }
            if (current != null) {
                value.put("inputsSatisfiedUpdates", inputs);
                value.put("powerRequired", current.powerRequired());
                value.put("powerSatisfiedUpdates", supplied);
            }
            if (Float.isFinite(minimum)) {
                value.put("minPowerStatus", number(minimum));
                value.put("minPowerStatusBits", floatBits(minimum));
            }
            return value;
        }

        void reset() {
            checked = running = inputs = supplied = 0;
            minimum = Float.POSITIVE_INFINITY;
        }
    }

    private void rememberFrame() {
        for (Member member : all) member.watch.last.capture(member.build, member.watch.current);
        previousUnits.clear();
        for (Unit unit : Groups.unit) if (unit.team == team) previousUnits.add(unit.id);
        if (silicon) grid.remember();
        lastCoverage = coverage;
        havePrevious = true;
    }

    private void recordChecks() {
        verifiedFrames++;
        if (silicon && coverage != null && coverage.complete()) coverageFrames++;
        if (silicon && grid.graph != null) gridFrames++;
        for (Member member : all) if (member.selected) member.watch.accept(member.build);
    }

    private Jval checks(long expected) {
        require(verifiedFrames == expected && (!silicon || coverageFrames == expected && gridFrames == expected),
            "EVIDENCE_GAP");
        Jval result = JsonUtil.obj(), rows = JsonUtil.arr();
        for (Member member : all) if (member.selected) rows.add(member.watch.json(member, expected));
        result.put("members", rows);
        result.put("expectedUpdates", expected);
        result.put("checkedUpdates", verifiedFrames);
        result.put("inventoryReconciliations", verifiedFrames);
        result.put("continuous", verifiedFrames == expected);
        result.put("gapCount", expected - verifiedFrames);
        // 任一污染都会先锁存首错、撤销全部窗口。仅成功通过整帧检查的次数能进入此处。
        result.put("pollutionFreeUpdates", verifiedFrames);
        result.put("pollutionCount", 0);
        if (silicon) {
            result.put("fullCoverageUpdates", coverageFrames);
            result.put("powerCheckedUpdates", gridFrames);
        }
        return result;
    }

    private void resetChecks() {
        verifiedFrames = coverageFrames = gridFrames = 0;
        for (Member member : all) if (member.selected) member.watch.reset();
    }

    private void bindMembers() {
        Set<Integer> seen = new HashSet<>();
        Set<ItemModule> pools = Collections.newSetFromMap(new IdentityHashMap<>());
        Set<Integer> samePool = new TreeSet<>();
        for (Building b : team.data().buildings) {
            require(b != null && b.team == team && b.block != null && b.tile != null && seen.add(b.id),
                "BUILDING_IDENTITY_UNKNOWN");
            boolean selected = scope.ids.contains(b.id);
            Member member = new Member(b, selected);
            all.add(member);
            roster.put(b, member);
            if (b.items != null && !pools.add(b.items) && b.items != core.items) {
                throw new Unavailable("DUPLICATE_INVENTORY", b);
            }
            if (b != core && b.items == core.items) {
                require(b instanceof StorageBuild storage && storage.linkedCore == core, "CORE_POOL_UNKNOWN");
            }
            if (b.items == core.items) samePool.add(b.id);
            if (b instanceof CoreBuild && b != core) throw new Unavailable("MULTIPLE_CORES", b);
            if (b instanceof ConstructBuild) {
                throw new Unavailable("BUILD_IN_PROGRESS", b);
            }
            if (!selected) continue;
            members.add(member.json().put("facilityId", facilityId(b)));
            if (b.block == Blocks.mechanicalDrill || b.block == Blocks.pneumaticDrill
                || b.block == Blocks.graphitePress || b.block == Blocks.siliconSmelter) {
                Source source = new Source(b);
                sources.add(source);
                if (lines.containsKey(source.item)) lines.get(source.item).producerCount++;
                else require(source.item == Items.coal || source.item == Items.sand, "UNREQUESTED_PRODUCT");
            } else if (b.block != Blocks.conveyor && b.block != Blocks.junction && !(b.block instanceof PowerNode)
                && b.block != Blocks.combustionGenerator) {
                throw new Unavailable("UNSUPPORTED_MEMBER", b);
            }
        }
        require(seen.contains(core.id) && members.asArray().size == scope.ids.size(), "MISSING_MEMBER");
        poolMembers.add(core.id);
        for (int member : samePool) if (member != core.id) poolMembers.add(member);
        OutletPlan plan = scope.outletPlan;
        if (plan != null) {
            require(plan.team.equals(teamName) && plan.coreId == coreId && plan.poolId.equals(poolId)
                && plan.poolMembers.equals(samePool), "CORE_POOL_MISMATCH");
        }
        for (Line line : lines.values()) require(line.producerCount > 0, "NO_ATTRIBUTED_SOURCE");
    }

    private String facilityId(Building b) {
        if (b == core) return "core";
        return scope.outletPlan == null ? "building-" + b.id : scope.outletPlan.placements.get(b.id).id;
    }

    /** 固定足迹和一圈实际邻格。逐更新校验，避免逐帧重建相同的出料图或漏掉未进邻接表的旁带。 */
    private record Cell(Tile tile, Block block, Building building, Block floor, Block overlay, int rotation, Team team) {
        Cell(Tile tile) {
            this(tile, tile.block(), tile.build, tile.floor(), tile.overlay(),
                tile.build == null ? -1 : tile.build.rotation, tile.build == null ? null : tile.build.team);
        }

        void verify() {
            if (Vars.world.tile(tile.x, tile.y) != tile || tile.block() != block || tile.build != building
                || tile.floor() != floor || tile.overlay() != overlay
                || building != null && (building.rotation != rotation || building.team != team)) {
                throw new Unavailable("LAYOUT_CHANGED", building);
            }
        }
    }

    private Bounds layoutBounds(List<Facility> layout) {
        int left = Vars.world.width(), bottom = Vars.world.height(), right = -1, top = -1;
        for (Facility f : layout) {
            var fp = f.footprint();
            left = Math.min(left, fp.minX() - 1);
            bottom = Math.min(bottom, fp.minY() - 1);
            right = Math.max(right, fp.maxX() + 1);
            top = Math.max(top, fp.maxY() + 1);
        }
        left = Math.max(0, left);
        bottom = Math.max(0, bottom);
        int width = Math.min(Vars.world.width(), right + 1) - left;
        int height = Math.min(Vars.world.height(), top + 1) - bottom;
        return new Bounds(left, bottom, width, height, left, bottom, width, height, false);
    }

    private void watchFootprint(Building b) {
        var fp = BlueprintPreflight.computeFootprint(b.tileX(), b.tileY(), b.block.size);
        for (int x = fp.minX() - 1; x <= fp.maxX() + 1; x++) {
            for (int y = fp.minY() - 1; y <= fp.maxY() + 1; y++) {
                boolean own = fp.contains(x, y);
                int direction = fp.inboundRotation(x, y);
                if (!own && direction < 0) continue;
                Tile tile = Vars.world.tile(x, y);
                if (tile == null && !Vars.world.tiles.in(x, y)) continue;
                if (tile == null || own && (tile.build != b || tile.block() != b.block)) {
                    throw new Unavailable("SPATIAL_CONFLICT", b);
                }
                watched.computeIfAbsent(tile.pos(), ignored -> new Cell(tile));
                Building other = tile.build;
                if (own || other == null || other.team != team) continue;
                Member neighbor = roster.get(other);
                if (neighbor == null) throw new Unavailable("BUILDING_IDENTITY_UNKNOWN", other);
                if (neighbor.selected || other.items == core.items) continue;
                // 包括暂时为空的入库带和未列入方案的交叉器另一轴，均不能混进封闭观测。
                boolean accepts = b.items == core.items || b instanceof ConveyorBuild || b instanceof JunctionBuild
                    || b instanceof GenericCrafterBuild || b.block == Blocks.combustionGenerator;
                boolean feeds = other instanceof ConveyorBuild ? other.rotation == direction : accepts && other.block.outputsItems();
                if (feeds) throw new Unavailable("EXTERNAL_INPUT", other);
            }
        }
    }

    /** BRG 是唯一的出料拓扑判定者。只用其返回的实体终点、接触全集和实际边划分计量范围。 */
    private void bindRoutes() {
        OutletPlan plan = scope.outletPlan;
        List<Facility> layout = new ArrayList<>();
        Map<String, Building> built = new LinkedHashMap<>();
        Map<Building, Source> producers = new IdentityHashMap<>();
        for (Source source : sources) producers.put(source.build, source);
        for (Member member : all) {
            Building b = member.build;
            if (!member.selected && b != core) continue;
            String id = facilityId(b);
            String ore = b instanceof DrillBuild d ? "item:" + d.dominantItem.name : null;
            if (plan != null && b != core) {
                Placement expected = plan.placements.get(b.id);
                if (!expected.block.equals(b.block.name) || expected.x != member.x || expected.y != member.y
                    || expected.rotation != member.rotation) throw new Unavailable("REUSED_PLACEMENT_MISMATCH", b);
                if (!java.util.Objects.equals(expected.ore, ore)) throw new Unavailable("ORE_MISMATCH", b);
            }
            layout.add(new Facility(id, b.block, member.x, member.y, member.rotation, ore, member.id));
            built.put(id, b);
        }
        IndustrialOutletTrace.Result trace;
        try {
            trace = IndustrialOutletTrace.traceBuilt(team, layoutBounds(layout), layout);
        } catch (BridgeDispatcher.BridgeException ex) {
            // BRG 对未申报边给出“源 -> 目的”，其余错误通常直接给出设施标识。
            String ref = ex.getMessage();
            String code = ex.code;
            if ("UNDECLARED_OUTLET".equals(code) && ref.contains(" -> ")) ref = ref.substring(0, ref.lastIndexOf(" -> "));
            if ("EXTERNAL_INPUT".equals(code) && ref.contains(" -> ")) ref = ref.substring(ref.indexOf(" -> ") + 4);
            Building b = built.get(ref);
            if ("UNDECLARED_OUTLET".equals(code)) code = "UNMETERED_BRANCH";
            if ("OPEN_OUTPUT_PATH".equals(code) && b instanceof ConveyorBuild belt && belt.front() != null
                && belt.front().team == team && !scope.ids.contains(belt.front().id)) code = "UNMETERED_BRANCH";
            if ("AMBIGUOUS_DRILL_USE".equals(code) && b instanceof DrillBuild d && d.dominantItem == Items.coal) {
                code = "SHARED_COAL_SOURCE";
            }
            throw new Unavailable(code, b, ex);
        }
        outlets = trace.toJson();
        if (plan != null && !trace.edges().equals(plan.links)) {
            Set<Edge> missing = new HashSet<>(trace.edges());
            missing.removeAll(plan.links);
            boolean undeclared = !missing.isEmpty();
            if (!undeclared) {
                missing.addAll(plan.links);
                missing.removeAll(trace.edges());
            }
            Edge edge = missing.stream().min(Comparator.comparing(Edge::from).thenComparing(Edge::to)
                .thenComparing(Edge::resourceId)).orElseThrow();
            Unavailable error = new Unavailable("OUTLET_LINK_MISMATCH", built.get(edge.from()));
            error.detail = JsonUtil.obj().put("fromFacilityId", edge.from()).put("toFacilityId", edge.to())
                .put("resourceId", edge.resourceId()).put("declared", !undeclared).put("observed", undeclared);
            throw error;
        }
        Map<Port, Delivery> groups = new LinkedHashMap<>();
        for (Outlet outlet : trace.outlets()) {
            Source source = producers.get(built.get(outlet.sourceId()));
            Building terminal = built.get(outlet.terminalId());
            require(source != null && terminal != null && outlet.terminalBuildingId() == terminal.id
                && outlet.resourceId().equals("item:" + source.item.name), "OUTLET_IDENTITY_UNKNOWN");
            if (lines.containsKey(source.item) != (terminal == core)) throw new Unavailable("OUTPUT_BYPASS", terminal);
            source.bind(outlet, built);
            Port port = new Port(terminal, source.item);
            Delivery delivery = groups.computeIfAbsent(port,
                key -> new Delivery(terminal, source.item, producers.get(terminal)));
            delivery.producers.add(source);
            if (terminal != core) inputs.computeIfAbsent(terminal, key -> new HashSet<>()).add(source.item);
            if (source.item == Items.coal) {
                coalFeeds.add(JsonUtil.obj().put("drillId", source.build.id).put("destinationId", terminal.id));
            }
        }
        require(trace.outlets().size() == sources.size(), "MISSING_MEMBER");
        deliveries.addAll(groups.values());
        bindBuffers(trace.edges(), built, producers);
        for (Member member : all) {
            Building b = member.build;
            if (member.selected || b.items == core.items) watchFootprint(b);
            if (!member.selected) continue;
            if (b instanceof ConveyorBuild && !belts.containsKey(b)
                || b instanceof JunctionBuild && !junctions.containsKey(b)) {
                throw new Unavailable("UNATTRIBUTED_TRANSPORT", b);
            }
            Set<Item> supplied = inputs.getOrDefault(b, Set.of());
            if (b instanceof GenericCrafterBuild) {
                for (Consume consumer : b.block.nonOptionalConsumers) {
                    if (consumer instanceof ConsumeItems recipe) {
                        for (ItemStack stack : recipe.items) {
                            if (!supplied.contains(stack.item)) throw new Unavailable("MISSING_FEED", b);
                        }
                    }
                }
            }
            if (b.block == Blocks.combustionGenerator && !supplied.contains(Items.coal)) {
                throw new Unavailable("MISSING_GENERATOR_FEED", b);
            }
        }
    }

    private record Port(Building terminal, Item item) {}
    private record Channel(Building build, int direction) {
        static Channel of(Building build, int direction) {
            return new Channel(build, build instanceof JunctionBuild ? direction : -1);
        }
    }

    /** 在已验证的边表上由终点回填缓存归属。合流段只计一次，交叉器的另一轴归其自己的接收端。 */
    private void bindBuffers(Set<Edge> edges, Map<String, Building> built, Map<Building, Source> producers) {
        record Input(Channel lane, String resource) {}
        Map<Channel, List<Input>> incoming = new HashMap<>();
        for (Edge edge : edges) {
            Building from = built.get(edge.from()), to = built.get(edge.to());
            int direction = to instanceof JunctionBuild ? from.relativeTo(to.tile)
                : from instanceof JunctionBuild ? BlueprintPreflight.computeFootprint(to.tileX(), to.tileY(), to.block.size)
                    .inboundRotation(from.tileX(), from.tileY()) : 0;
            require(direction >= 0, "JUNCTION_DIRECTION_UNKNOWN");
            incoming.computeIfAbsent(Channel.of(to, direction), key -> new ArrayList<>())
                .add(new Input(Channel.of(from, direction), edge.resourceId()));
        }
        for (Delivery delivery : deliveries) {
            String resource = "item:" + delivery.item.name;
            ArrayDeque<Channel> pending = new ArrayDeque<>();
            Channel end = Channel.of(delivery.terminal, -1);
            for (Input port : incoming.getOrDefault(end, List.of())) {
                if (!port.resource.equals(resource)) continue;
                Inlet inlet = new Inlet(port.lane.build, delivery.item);
                delivery.inlets.add(inlet);
                pending.add(port.lane);
                while (!pending.isEmpty()) {
                    Channel lane = pending.removeFirst();
                    Source source = producers.get(lane.build);
                    if (source != null) {
                        require(source.item == delivery.item && (source.inlet == null || source.inlet == inlet),
                            "OUTLET_IDENTITY_UNKNOWN");
                        source.inlet = inlet;
                        continue;
                    }
                    if (lane.build instanceof ConveyorBuild belt) {
                        if (belts.putIfAbsent(belt, inlet) != null) throw new Unavailable("MIXED_PATH", belt);
                    } else {
                        JunctionBuild crossing = (JunctionBuild) lane.build;
                        Inlet[] lanes = junctions.computeIfAbsent(crossing, key -> new Inlet[4]);
                        if (lanes[lane.direction] != null) throw new Unavailable("JUNCTION_CONFLICT", crossing);
                        lanes[lane.direction] = inlet;
                    }
                    for (Input input : incoming.getOrDefault(lane, List.of())) {
                        if (input.resource.equals(resource)) pending.addLast(input.lane);
                    }
                }
            }
            delivery.inlets.sort(Comparator.comparingInt(inlet -> inlet.from.id));
            for (Source source : delivery.producers) require(source.inlet != null, "OUTLET_IDENTITY_UNKNOWN");
        }
    }

    /** 按唯一生产端、同池同料计算整期的保守入库件数。各源可能已有不同相位，按完整周期向上取整。 */
    private Jval checkInventory() {
        boolean restart = !inventoryWindows.asArray().isEmpty();
        Jval rows = restart ? JsonUtil.arr() : inventoryWindows;
        int horizon = (restart ? 0 : WARMUP) + WINDOWS * WINDOW + (frame ? (WINDOWS + 1) * 6 : 0);
        for (Line line : lines.values()) {
            Reading now = line.previous;
            long remaining = (long) capacity - now.core;
            long backlog = now.producer + now.belt + now.junction;
            long nativeBound = 0;
            for (Source source : sources) {
                if (source.item == line.item) nativeBound += source.upperBound(horizon);
            }
            Reservation reservation = scope.outletPlan == null ? null : scope.outletPlan.inventory.get(line.item.name);
            Jval evidence = JsonUtil.obj().put("poolId", poolId).put("resourceId", "item:" + line.item.name)
                .put("inventory", now.core).put("remaining", remaining).put("requiredTicks", horizon)
                .put("initialBuffer", backlog).put("nativeUpperBound", nativeBound)
                .put("consumptionCredit", 0).put("longTermProven", false);
            rows.add(evidence);
            long planned = nativeBound, existing = backlog;
            if (reservation != null) {
                Forecast fresh = reservation.planned, old = reservation.existing;
                if (fresh == null || old == null || fresh.coveredTicks < horizon || old.coveredTicks < horizon
                    || restart && rawSpan(started, tick).add(BigDecimal.valueOf(horizon))
                        .compareTo(BigDecimal.valueOf(Math.min(fresh.coveredTicks, old.coveredTicks))) > 0) {
                    throw new Unavailable("INVENTORY_WINDOW_UNKNOWN", core);
                }
                // 重采仍以 S 为凭据原点。已产出的部分从新产量中扣除，尚未到核的缓存转入当前在途。
                long produced = restart ? now.total() - line.initialTotal : 0;
                planned = fresh.upperBound - produced;
                existing = old.upperBound + (restart ? backlog - line.initialBuffer : 0);
                evidence.put("plannedEvidence", fresh.evidenceRef).put("existingEvidence", old.evidenceRef)
                    .put("coveredTicks", Math.min(fresh.coveredTicks, old.coveredTicks));
            }
            long total = planned + existing;
            evidence.put("plannedUpperBound", planned).put("existingUpperBound", existing)
                .put("inboundUpperBound", total > 9007199254740991L ? Jval.NULL : Jval.valueOf(total));
            if (planned < nativeBound || existing < backlog) throw new Unavailable("INBOUND_BOUND_INCONSISTENT", core);
            if (total >= remaining) throw new Unavailable("INVENTORY_MARGIN_INSUFFICIENT", core);
            if (!restart || reservation == null) {
                line.initialTotal = now.total();
                line.initialBuffer = backlog;
                line.plannedUpperBound = planned;
            }
        }
        return rows;
    }

    private void readFrame(boolean measuring) {
        require(team.data().buildings.size == all.size(), "LAYOUT_CHANGED");
        for (Cell cell : watched.values()) cell.verify();
        for (Delivery delivery : deliveries) {
            for (Inlet inlet : delivery.inlets) inlet.inTransit = inlet.sent = 0;
        }
        if (silicon && measuring) {
            coverage = FactoryStatusReader.coverage(MAX_BUILDINGS);
            require(coverage != null && coverage.complete(), "GLOBAL_RATE_COVERAGE_INCOMPLETE");
        }
        for (Unit unit : Groups.unit) {
            if (unit.team != team) continue;
            boolean building = unit.plans == null || unit.plans.size != 0;
            if (building || unit.mineTile != null || unit.stack == null || unit.stack.amount != 0) {
                failedUnit = unit;
                throw new Unavailable(building ? "BUILD_IN_PROGRESS" : "UNIT_TRANSFER", null);
            }
        }
        for (Line line : lines.values()) line.begin(core, capacity);
        // 名册重排无害。同数量的实体替换、重复或漏项都会破坏逐帧的库存与来源归属。
        for (Building b : team.data().buildings) {
            Member member = roster.get(b);
            if (member == null || member.watch.rosterUpdate == updates) throw new Unavailable("LAYOUT_CHANGED", b);
            member.watch.rosterUpdate = updates;
            member.verify(team);
            if (b instanceof StorageBuild storage && (storage.linkedCore == core) != (storage.items == core.items)) {
                throw new Unavailable("CORE_POOL_UNKNOWN", b);
            }
            if (member.selected && !b.enabled) throw new Unavailable("MEMBER_DISABLED", b);
            if (member.selected && b.block == Blocks.combustionGenerator
                && (b.items == null || b.items.get(Items.coal) != b.items.total())) {
                throw new Unavailable("MIXED_GENERATOR_FUEL", b);
            }
            if (b instanceof ConveyorBuild belt) readBelt(belt);
            else if (b instanceof JunctionBuild junction) readJunction(junction);
            else if (!member.selected && b != core && b.items != core.items) checkOther(b);
            if (measuring && (member.selected || silicon)) checkRunning(member);
        }
        for (Source source : sources) {
            source.read(inputs.getOrDefault(source.build, Set.of()));
            Line line = lines.get(source.item);
            if (line != null) {
                line.producer += source.build.items.get(source.item);
                line.wrapCheck += source.wrapped;
            }
        }
        if (silicon) grid.read(all, measuring, frame);
    }

    private void checkOther(Building b) {
        if (b instanceof DrillBuild drill && lines.containsKey(drill.dominantItem)) {
            throw new Unavailable("OTHER_SOURCE", b);
        }
        if (b.block instanceof GenericCrafter crafter && crafter.outputItems != null) {
            for (ItemStack output : crafter.outputItems) {
                if (lines.containsKey(output.item)) throw new Unavailable("OTHER_SOURCE", b);
            }
        }
        if (b.items != null) {
            for (Item item : lines.keySet()) {
                if (b.items.get(item) != 0) throw new Unavailable("UNATTRIBUTED_STOCK", b);
            }
        }
        if (b.block instanceof Unloader || b.block instanceof DirectionalUnloader || b.block instanceof ItemSource
            || b.block instanceof Separator || b.block instanceof ItemBridge || b.block instanceof LogicBlock) {
            throw new Unavailable("UNTRACKED_TRANSFER", b);
        }
    }

    private void checkRunning(Member member) {
        Building b = member.build;
        if (b instanceof ConveyorBuild belt && (!Float.isFinite(belt.clogHeat) || belt.clogHeat > 0.5f)) {
            throw new Unavailable("BELT_BLOCKED", b);
        }
        boolean generator = frame && member.selected && b.block == Blocks.combustionGenerator;
        if (b instanceof DrillBuild || b instanceof GenericCrafterBuild || generator) {
            if (frame) {
                FactoryStatusReader.Operation op = FactoryStatusReader.operation(b);
                member.watch.current = op;
                member.watch.checkedAt = updateId;
                if (!op.inputsKnown()) throw new Unavailable("REQUIRED_INPUT_UNKNOWN", b);
                if (!op.inputsSatisfied()) throw new Unavailable("MISSING_INPUT", b);
                if (!op.powerKnown()) throw new Unavailable("POWER_STATUS_UNKNOWN", b);
                if (!op.powerSatisfied()) throw new Unavailable("POWER_STARVED", b);
                if (!generator && !"RUNNING".equals(op.state())) throw new Unavailable("FACTORY_NOT_RUNNING", b);
            }
            if (!b.enabled || !Float.isFinite(b.efficiency) || b.efficiency <= 0f || !b.shouldConsume()) {
                throw new Unavailable("FACTORY_NOT_RUNNING", b);
            }
        }
        if (silicon && b.block.hasConsumers && b.status() == BlockStatus.noInput && b.efficiency <= 0f) {
            throw new Unavailable("GLOBAL_LOGISTICS_FAULT", b);
        }
    }

    private void readBelt(ConveyorBuild belt) {
        if (belt.items == null || belt.ids == null || belt.len < 0 || belt.len > belt.ids.length
            || belt.items.total() != belt.len) throw new Unavailable("BELT_CACHE_UNKNOWN", belt);
        Inlet inlet = belts.get(belt);
        if (inlet != null && (belt.next == null || belt.next != belt.front()
            || belt.nextc != (belt.next instanceof ConveyorBuild c ? c : null)
            || belt.aligned != (belt.nextc != null && belt.rotation == belt.nextc.rotation))) {
            throw new Unavailable("NEIGHBOR_MISMATCH", belt);
        }
        Item expected = inlet == null ? null : inlet.item;
        for (int i = 0; i < belt.len; i++) {
            Item item = belt.ids[i];
            if (item == null || expected != null && item != expected || silicon && item != belt.ids[0]) {
                throw new Unavailable("MIXED_BELT", belt);
            }
            if (expected == null && lines.containsKey(item)) throw new Unavailable("UNATTRIBUTED_STOCK", belt);
        }
        if (expected != null) {
            if (belt.items.get(expected) != belt.len) throw new Unavailable("BELT_CACHE_UNKNOWN", belt);
            inlet.inTransit += belt.len;
            Line line = lines.get(expected);
            if (line != null) line.belt += belt.len;
        }
    }

    /** Junction 不使用普通物品库存；只读每个方向的有效前缀，尾部残值不能重复入账。 */
    private void readJunction(JunctionBuild junction) {
        DirectionalItemBuffer buffer = junction.buffer;
        // v160.9 为 indexes 分配了 5 项，原生 JunctionBuild 只读写 0..3 的四个队列。
        if (buffer == null || buffer.indexes.length < 4 || buffer.buffers.length != 4) {
            throw new Unavailable("JUNCTION_CACHE_UNKNOWN", junction);
        }
        Inlet[] lanes = junctions.get(junction);
        for (int dir = 0; dir < 4; dir++) {
            int count = buffer.indexes[dir];
            long[] entries = buffer.buffers[dir];
            if (entries == null || count < 0 || count > entries.length) {
                throw new Unavailable("JUNCTION_CACHE_UNKNOWN", junction);
            }
            for (int i = 0; i < count; i++) {
                Item item = Vars.content.item(BufferItem.item(entries[i]));
                if (item == null || lanes != null && (lanes[dir] == null || item != lanes[dir].item)) {
                    throw new Unavailable("JUNCTION_ITEM_UNKNOWN", junction);
                }
                if (lanes != null) lanes[dir].inTransit++;
                Line line = lines.get(item);
                if (line != null) {
                    if (lanes == null) throw new Unavailable("UNATTRIBUTED_STOCK", junction);
                    line.junction++;
                }
            }
        }
    }

    private record Reading(int core, int received, long producer, long belt, long junction) {
        long total() { return core + producer + belt + junction; }

        Jval json(Item item) {
            Jval row = JsonUtil.obj();
            row.put("item", item.name);
            row.put("core", core);
            row.put("coreItemCount", received);
            row.put("producerBuffer", producer);
            row.put("conveyor", belt);
            row.put("junction", junction);
            return row;
        }
    }

    /** 同一接收端的独立入口分开核算，不能让畅通的一线抵消另一线的滞留。 */
    private static final class Inlet {
        final Building from;
        final Item item;
        long inTransit, lastTransit, startTransit, sent, shipped;

        Inlet(Building from, Item item) {
            this.from = from;
            this.item = item;
        }

        Jval result() {
            long delivered = shipped + startTransit - lastTransit;
            if (delivered <= 0) throw new Unavailable("NO_TERMINAL_DELIVERY", from);
            return JsonUtil.obj().put("fromBuildingId", from.id).put("shipped", shipped)
                .put("inTransitStart", startTransit).put("inTransitEnd", lastTransit).put("delivered", delivered);
        }
    }

    /** 每个接收实体的每种物料只有一个收货账，避免共享段和共池库存重复入账。 */
    private static final class Delivery {
        final Building terminal;
        final Item item;
        final Source consumer;
        final List<Source> producers = new ArrayList<>();
        final List<Inlet> inlets = new ArrayList<>();
        long lastTransit, startTransit, consumed, shipped;
        int lastStock, startStock;
        float lastFuel;

        Delivery(Building terminal, Item item, Source consumer) {
            this.terminal = terminal;
            this.item = item;
            this.consumer = consumer;
        }

        void remember() {
            lastStock = terminal.items.get(item);
            lastTransit = 0;
            for (Inlet inlet : inlets) {
                inlet.lastTransit = inlet.inTransit;
                lastTransit += inlet.inTransit;
            }
            if (terminal instanceof PowerGenerator.GeneratorBuild g) {
                if (!Float.isFinite(g.generateTime) || g.generateTime > 1f) {
                    throw new Unavailable("GENERATOR_CYCLE_UNKNOWN", g);
                }
                lastFuel = g.generateTime;
            }
            for (Source source : producers) source.lastStock = source.stock();
        }

        private int consumption() {
            if (terminal instanceof CoreBuild) return 0;
            if (terminal instanceof ConsumeGenerator.ConsumeGeneratorBuild gen) {
                // 原版燃烧机仅在上帧燃料耗尽后触发一次按件消费，且在同帧扣掉本步燃烧时间。
                ConsumeGenerator block = (ConsumeGenerator) gen.block;
                float period = block.itemDuration * gen.itemDurationMultiplier;
                if (item != Items.coal || block != Blocks.combustionGenerator || block.filterItem == null
                    || !block.filterItem.filter.get(item) || !Float.isFinite(period) || period <= gen.delta()
                    || !Float.isFinite(gen.generateTime) || gen.generateTime > 1f
                    || lastFuel > 0f && gen.generateTime > lastFuel) {
                    throw new Unavailable("GENERATOR_CYCLE_UNKNOWN", gen);
                }
                return lastFuel <= 0f && gen.generateTime > 0f ? 1 : 0;
            }
            if (consumer == null || terminal.block.nonOptionalConsumers == null) {
                throw new Unavailable("RECIPE_UNKNOWN", terminal);
            }
            int amount = 0;
            for (Consume c : terminal.block.nonOptionalConsumers) {
                if (!(c instanceof ConsumeItems recipe)) continue;
                for (ItemStack stack : recipe.items) {
                    if (stack.item != item) continue;
                    if (amount != 0 || stack.amount <= 0 || recipe.multiplier.get(terminal) != 1f) {
                        throw new Unavailable("RECIPE_UNKNOWN", terminal);
                    }
                    amount = stack.amount;
                }
            }
            if (amount == 0) throw new Unavailable("RECIPE_UNKNOWN", terminal);
            return consumer.wrapped == 0 ? 0 : amount;
        }

        void reconcile() {
            int used = consumption();
            int stock = terminal.items.get(item);
            long received = (long) stock - lastStock + used;
            long possible = 0, inTransit = 0;
            for (Source source : producers) {
                long pieces = source.outboundLimit();
                if (pieces < 0 || pieces > source.wrapped + source.amount) {
                    throw new Unavailable("OUTLET_BALANCE_MISMATCH", source.build);
                }
                possible += pieces;
                source.inlet.sent += pieces;
            }
            for (Inlet inlet : inlets) {
                if (inlet.inTransit > inlet.lastTransit + inlet.sent) {
                    throw new Unavailable("OUTLET_BALANCE_MISMATCH", inlet.from);
                }
                inTransit += inlet.inTransit;
            }
            // 仅在收货与实物缓存的独立守恒式闭合时归属。不能按估算比例切分合流后的收货。
            if (stock < 0 || received < 0 || received + inTransit - lastTransit != possible) {
                Unavailable error = new Unavailable("OUTLET_BALANCE_MISMATCH", terminal);
                error.detail = JsonUtil.obj().put("item", item.name).put("previousStock", lastStock)
                    .put("currentStock", stock).put("previousTransit", lastTransit).put("currentTransit", inTransit)
                    .put("consumed", used).put("received", received).put("sourceLimit", possible);
                throw error;
            }
            for (Source source : producers) source.shipped += source.outboundLimit();
            for (Inlet inlet : inlets) inlet.shipped += inlet.sent;
            shipped += possible;
            consumed += used;
            remember();
        }

        void reset() {
            startTransit = lastTransit;
            startStock = lastStock;
            shipped = consumed = 0;
            for (Inlet inlet : inlets) {
                inlet.startTransit = inlet.lastTransit;
                inlet.shipped = 0;
            }
        }

        Jval result() {
            long delivered = (long) lastStock - startStock + consumed;
            if (delivered <= 0) throw new Unavailable("NO_TERMINAL_DELIVERY", terminal);
            Jval ports = JsonUtil.arr();
            for (Inlet inlet : inlets) ports.add(inlet.result());
            return JsonUtil.obj().put("terminalBuildingId", terminal.id).put("terminalBlock", terminal.block.name)
                .put("purpose", terminal instanceof CoreBuild ? "core" : consumer == null ? "generator" : "factory")
                .put("resourceId", "item:" + item.name).put("sourceCount", producers.size()).put("shipped", shipped)
                .put("inTransitStart", startTransit).put("inTransitEnd", lastTransit)
                .put("stockStart", startStock).put("stockEnd", lastStock).put("consumed", consumed)
                .put("delivered", delivered).put("inlets", ports);
        }
    }

    private static final class Line {
        final Item item;
        int producerCount, inventory, received;
        long producer, belt, junction, wrapCheck;
        long initialTotal, initialBuffer, plannedUpperBound;
        Reading previous, start;

        Line(Item item) { this.item = item; }

        void begin(CoreBuild core, int capacity) {
            inventory = core.items.get(item);
            received = Vars.state.stats.coreItemCount.get(item, 0);
            require(inventory >= 0 && received >= 0, "INVALID_COUNTER");
            require(inventory < capacity, "CORE_FULL");
            producer = belt = junction = wrapCheck = 0;
        }

        Reading reading() { return new Reading(inventory, received, producer, belt, junction); }

        String reconcile() {
            Reading current = reading();
            long net = (long) inventory - previous.core;
            if (net < 0 || net != (long) received - previous.received) return "CORE_RECEIPT_MISMATCH";
            // 周期回绕只作独立反证，不能用进度、计时器、速率或配方代填任何一件毛产出。
            if (current.total() - previous.total() != wrapCheck) return "MASS_BALANCE_MISMATCH";
            return null;
        }

        Jval result(List<Source> sources, double duration) {
            long net = (long) previous.core - start.core;
            long gross = previous.total() - start.total();
            double theory = 0, estimate = 0;
            for (Source source : sources) {
                if (source.item != item) continue;
                theory += source.theoryTicks;
                estimate += source.estimatedTicks;
            }
            Jval row = JsonUtil.obj();
            row.put("item", item.name);
            row.put("producerCount", producerCount);
            row.put("inventoryNetDelta", net);
            row.put("producerBufferDelta", previous.producer - start.producer);
            row.put("conveyorDelta", previous.belt - start.belt);
            row.put("junctionDelta", previous.junction - start.junction);
            row.put("measuredOutput", gross);
            row.put("method", "closed_chain_conservation");
            row.put("theoreticalRateTimesTicks", number(theory));
            row.put("estimatedRateTimesDelta", number(estimate));
            row.put("theoreticalRate", number(theory / duration));
            row.put("efficiencyEstimatedRate", number(estimate / duration));
            return row;
        }
    }

    private static final class Source {
        final Building build;
        final Item item;
        final ItemStack output;
        final int oreTiles, amount;
        final float cycle;
        final float speedLimit;
        Outlet outlet;
        Inlet inlet;
        Building[] neighbors;
        int lastStock, startStock;
        long shipped;
        float previousProgress = -1;
        int wrapped;
        FactoryStatusReader.ItemRate rate;
        double theoryTicks, estimatedTicks, efficiencyTicks;

        Source(Building b) {
            build = b;
            speedLimit = Math.max(1f, b.timeScale());
            require(b.items != null, "PRODUCER_CACHE_UNKNOWN");
            if (b instanceof DrillBuild drill && b.block instanceof Drill block) {
                item = drill.dominantItem;
                require(item != null, "ORE_UNKNOWN");
                oreTiles = drill.dominantItems;
                var fp = BlueprintPreflight.computeFootprint(b.tileX(), b.tileY(), block.size);
                int effective = 0;
                for (int x = fp.minX(); x <= fp.maxX(); x++) {
                    for (int y = fp.minY(); y <= fp.maxY(); y++) {
                        Tile tile = Vars.world.tile(x, y);
                        if (block.canMine(tile) && block.getDrop(tile) == item) effective++;
                    }
                }
                if (effective == 0 || effective != oreTiles) throw new Unavailable("ORE_MISMATCH", drill);
                cycle = block.getDrillTime(item);
                output = null;
            } else if (b instanceof GenericCrafterBuild crafter && b.block instanceof GenericCrafter block) {
                require(block.outputItems != null && block.outputItems.length == 1, "RECIPE_UNKNOWN");
                output = block.outputItems[0];
                require(output != null && output.item != null && output.amount > 0
                    && crafter.scaleOutput(output.amount) == output.amount, "OUTPUT_MULTIPLIER_UNKNOWN");
                item = output.item;
                cycle = block.craftTime;
                oreTiles = 0;
            } else throw new Unavailable("PRODUCER_UNKNOWN", b);
            amount = output == null ? 1 : output.amount;
            require(Float.isFinite(cycle) && cycle > 0f, "PRODUCTION_RATE_UNKNOWN");
        }

        long upperBound(int ticks) {
            BigDecimal cycles = BigDecimal.valueOf((long) ticks * Math.max(1, oreTiles)).multiply(new BigDecimal(speedLimit))
                .divide(new BigDecimal(cycle), 0, RoundingMode.CEILING);
            return cycles.multiply(BigDecimal.valueOf(amount)).min(BigDecimal.valueOf(Integer.MAX_VALUE)).longValueExact();
        }

        void bind(Outlet outlet, Map<String, Building> built) {
            this.outlet = outlet;
            var own = BlueprintPreflight.computeFootprint(build.tileX(), build.tileY(), build.block.size);
            neighbors = build.proximity.toArray(Building.class);
            for (Building next : build.proximity) {
                var fp = BlueprintPreflight.computeFootprint(next.tileX(), next.tileY(), next.block.size);
                int dx = Math.max(0, Math.max(own.minX() - fp.maxX(), fp.minX() - own.maxX()));
                int dy = Math.max(0, Math.max(own.minY() - fp.maxY(), fp.minY() - own.maxY()));
                if (dx + dy != 1 || Vars.world.build(next.tileX(), next.tileY()) != next) {
                    throw new Unavailable(item == Items.coal ? "SHARED_COAL_SOURCE" : "NEIGHBOR_MISMATCH", build);
                }
            }
            for (String id : outlet.contactIds()) {
                Building contact = built.get(id);
                if (contact instanceof JunctionBuild && build.relativeTo(contact.tile)
                    != ((own.inboundRotation(contact.tileX(), contact.tileY()) + 2) & 3)) {
                    throw new Unavailable("JUNCTION_DIRECTION_UNKNOWN", contact);
                }
                if (!build.proximity.contains(contact, true)) throw new Unavailable("NEIGHBOR_MISMATCH", build);
            }
        }

        void read(Set<Item> inputs) {
            if (build.proximity.size != neighbors.length) throw new Unavailable("NEIGHBOR_MISMATCH", build);
            for (Building neighbor : neighbors) {
                if (!build.proximity.contains(neighbor, true)) throw new Unavailable("NEIGHBOR_MISMATCH", build);
            }
            float progress;
            if (build instanceof DrillBuild drill) {
                if (drill.dominantItem != item || drill.dominantItems != oreTiles || drill.optionalEfficiency > 0f
                    || drill.liquids == null || drill.liquids.get(Liquids.water) != 0f
                    || ((Drill) drill.block).getDrillTime(item) != cycle) {
                    throw new Unavailable("DRILL_CONDITIONS_CHANGED", drill);
                }
                rate = FactoryStatusReader.drillRate(drill);
                progress = drill.progress;
            } else {
                GenericCrafterBuild crafter = (GenericCrafterBuild) build;
                GenericCrafter block = (GenericCrafter) build.block;
                require(block.outputItems != null && block.outputItems.length == 1 && block.outputItems[0] == output
                    && output.item == item && output.amount == amount && crafter.scaleOutput(amount) == amount
                    && block.craftTime == cycle, "RECIPE_CHANGED");
                if (crafter.outputAccumulator != null && (crafter.outputAccumulator.length != 1
                    || crafter.outputAccumulator[0] != 0f)) throw new Unavailable("PRODUCER_CACHE_UNKNOWN", build);
                rate = FactoryStatusReader.crafterRate(crafter, output);
                progress = crafter.progress;
            }
            if (rate == null) throw new Unavailable("PRODUCTION_RATE_UNKNOWN", build);
            if (build.timeScale() > speedLimit || build.efficiency > 1f || build instanceof DrillBuild d && d.warmup > 1f) {
                throw new Unavailable("INVENTORY_WINDOW_UNKNOWN", build);
            }
            if (!Float.isFinite(progress) || progress < 0 || progress >= (output == null ? cycle : 1f)
                || build.items.get(item) < 0) throw new Unavailable("PRODUCER_CACHE_UNKNOWN", build);
            long accounted = build.items.get(item);
            for (Item feed : inputs) accounted += build.items.get(feed);
            if (accounted != build.items.total()) throw new Unavailable("MIXED_PRODUCER", build);
            // 普通样板一个更新最多跨一个周期。多次回绕无法由两次进度快照排除，拒绝这种工况。
            require(previousProgress < 0 || rate.estimated() * Time.delta < 60d * amount, "MULTIPLE_CYCLES_POSSIBLE");
            wrapped = progress < previousProgress ? amount : 0;
            previousProgress = progress;
        }

        int stock() { return build.items.get(item); }

        // 原版单步至多一个周期。本帧至多发出原有缓存加一次已回绕的批量，减去帧末仍在本机的件数。
        long outboundLimit() { return (long) lastStock + wrapped - stock(); }

        void reset() {
            theoryTicks = estimatedTicks = efficiencyTicks = 0;
            startStock = lastStock;
            shipped = 0;
        }

        void accumulate(double elapsed) {
            theoryTicks += rate.theoretical() * elapsed;
            estimatedTicks += rate.estimated() * Time.delta;
            efficiencyTicks += build.efficiency * (double) Time.delta;
        }

        Jval result(double duration) {
            if (shipped <= 0 || shipped + lastStock - startStock <= 0) {
                throw new Unavailable("NO_SOURCE_SHIPMENT", build);
            }
            Jval row = JsonUtil.obj();
            row.put("buildingId", build.id);
            row.put("sourceId", outlet.sourceId());
            row.put("inletBuildingId", inlet.from.id);
            row.put("terminalBuildingId", outlet.terminalBuildingId().intValue());
            row.put("bufferStart", startStock);
            row.put("bufferEnd", lastStock);
            row.put("shipped", shipped);
            row.put("item", item.name);
            row.put("cycleTicks", number(cycle));
            row.put("dominantItems", oreTiles);
            row.put("amountPerCycle", amount);
            row.put("efficiencyTicks", number(efficiencyTicks));
            row.put("estimatedRateTimesDelta", number(estimatedTicks));
            row.put("theoreticalRateTimesTicks", number(theoryTicks));
            row.put("theoreticalRate", number(theoryTicks / duration));
            row.put("efficiencyEstimatedRate", number(estimatedTicks / duration));
            return row;
        }
    }

    /** 同一电网只累加一次。PowerGraph 的原始发用电量已含帧 delta。 */
    private static final class Grid {
        PowerGraph graph;
        final IntSet connected = new IntSet(), producers = new IntSet(), consumers = new IntSet();
        boolean bound;
        long readUpdate = -1;
        float priorProduced, priorNeeded, priorStatus, priorSatisfaction;
        float produced, needed, satisfaction, status;
        double generated, requested, ratedGeneration, ratedDemand;
        float minStatus, minSatisfaction;

        // 逐更新核实组件完整性，尤其是原有负荷。电池的双向缓冲不算作额定持续发电或普通负荷。
        private void checkRoster(List<Member> members) {
            connected.clear();
            producers.clear();
            consumers.clear();
            require(graph.producers.size <= MAX_BUILDINGS && graph.consumers.size <= MAX_BUILDINGS, "SCAN_LIMIT");
            for (Building b : graph.all) {
                if (b == null || !connected.add(b.id) || b.power == null || b.power.graph != graph) {
                    throw new Unavailable("GRID_MEMBERSHIP_UNKNOWN", b);
                }
            }
            for (Building b : graph.producers) {
                if (b == null || !producers.add(b.id) || !connected.contains(b.id)) {
                    throw new Unavailable("GRID_GENERATION_UNKNOWN", b);
                }
            }
            for (Building b : graph.consumers) {
                if (b == null || !consumers.add(b.id) || !connected.contains(b.id)) {
                    throw new Unavailable("GRID_DEMAND_UNKNOWN", b);
                }
            }
            int count = 0;
            for (Member member : members) {
                Building b = member.build;
                boolean attached = b.power != null && b.power.graph == graph;
                if (bound && attached != member.watch.onGrid || member.selected && b.block instanceof PowerNode && !attached) {
                    throw new Unavailable("GRID_SPLIT", b);
                }
                member.watch.onGrid = attached;
                if (!attached) continue;
                count++;
                boolean battery = b.block.outputsPower && b.block.consumesPower && b.block.consPower != null
                    && b.block.consPower.buffered;
                if (!connected.contains(b.id) || producers.contains(b.id) != (b.block.outputsPower && !battery)
                    || consumers.contains(b.id) != (b.block.consumesPower && !battery)) {
                    throw new Unavailable("GRID_MEMBERSHIP_UNKNOWN", b);
                }
            }
            require(connected.size == count, "GRID_MEMBERSHIP_UNKNOWN");
            bound = true;
        }

        void read(List<Member> members, boolean measuring, boolean frame) {
            int generators = 0;
            Building smelter = null;
            status = 1f;
            for (Member member : members) {
                if (!member.selected) continue;
                Building b = member.build;
                if (b.block != Blocks.siliconSmelter && b.block != Blocks.combustionGenerator) continue;
                if (b.power == null || b.power.graph == null) throw new Unavailable("GRID_UNKNOWN", b);
                if (graph == null) graph = b.power.graph;
                if (graph != b.power.graph) throw new Unavailable("GRID_SPLIT", b);
                if (b.block == Blocks.siliconSmelter) {
                    if (!graph.consumers.contains(b, true) || !validFraction(b.power.status)) {
                        throw new Unavailable("POWER_STATUS_UNKNOWN", b);
                    }
                    if (smelter == null || b.power.status < status) smelter = b;
                    status = Math.min(status, b.power.status);
                } else {
                    require(graph.producers.contains(b, true), "GENERATOR_DISCONNECTED");
                    if (measuring && !(b.getPowerProduction() > 0f)) throw new Unavailable("GENERATOR_IDLE", b);
                    generators++;
                }
            }
            require(graph != null && generators == 2 && graph.all.size <= MAX_BUILDINGS, "INCOMPLETE_GRID");
            if (frame) checkRoster(members);
            ratedGeneration = ratedDemand = 0;
            for (Building producer : graph.producers) {
                require(producer.block instanceof PowerGenerator, "GENERATION_RATING_UNKNOWN");
                ratedGeneration += ((PowerGenerator) producer.block).powerProduction * 60d;
            }
            for (Building consumer : graph.consumers) {
                require(consumer.block.consPower != null, "DEMAND_RATING_UNKNOWN");
                ratedDemand += consumer.block.consPower.usage * 60d;
            }
            produced = graph.getPowerProduced();
            needed = graph.getPowerNeeded();
            satisfaction = graph.getSatisfaction();
            readUpdate = Vars.state.updateId;
            require(Float.isFinite(produced) && produced >= 0f && Float.isFinite(needed) && needed >= 0f
                && validFraction(satisfaction) && Double.isFinite(ratedGeneration) && Double.isFinite(ratedDemand),
                "POWER_UNKNOWN");
            if (measuring && (!adequatePower(status) || !adequatePower(satisfaction)
                || needed <= 0f || produced < needed)) throw new Unavailable("POWER_STARVED", smelter);
        }

        void remember() {
            priorProduced = produced;
            priorNeeded = needed;
            priorStatus = status;
            priorSatisfaction = satisfaction;
        }

        Jval previousPoint() {
            Jval value = JsonUtil.obj();
            value.put("producedThisFrame", number(priorProduced));
            value.put("neededThisFrame", number(priorNeeded));
            value.put("powerStatus", number(priorStatus));
            value.put("satisfaction", number(priorSatisfaction));
            return value;
        }

        void reset() {
            minStatus = minSatisfaction = 1f;
            generated = requested = 0;
        }

        void accumulate() {
            minStatus = Math.min(minStatus, status);
            minSatisfaction = Math.min(minSatisfaction, satisfaction);
            generated += produced;
            requested += needed;
        }

        Jval point() {
            Jval value = JsonUtil.obj();
            value.put("graphId", graph.getID());
            value.put("producers", graph.producers.size);
            value.put("consumers", graph.consumers.size);
            value.put("ratedGenerationPerSecond", number(ratedGeneration));
            value.put("ratedDemandPerSecond", number(ratedDemand));
            value.put("producedThisFrame", number(produced));
            value.put("neededThisFrame", number(needed));
            value.put("deltaTicks", number(Time.delta));
            value.put("powerStatus", number(status));
            value.put("powerStatusBits", floatBits(status));
            value.put("satisfaction", number(satisfaction));
            value.put("satisfactionBits", floatBits(satisfaction));
            return value;
        }

        Jval result(double delta, double duration) {
            Jval value = JsonUtil.obj();
            value.put("graphId", graph.getID());
            value.put("basis", "发电与需求分别累加。PerSecond 按累计 Time.delta 折算，PerGameSecond 按窗口原始时长折算。");
            value.put("amountUnit", "power");
            value.put("simulationRateUnit", "power/60_simulation_ticks");
            value.put("gameRateUnit", "power/60_game_ticks");
            value.put("ratedGenerationPerSecond", number(ratedGeneration));
            value.put("ratedDemandPerSecond", number(ratedDemand));
            value.put("simulationDeltaTicks", number(delta));
            value.put("produced", number(generated));
            value.put("needed", number(requested));
            value.put("producedPerSecond", number(generated * 60d / delta));
            value.put("neededPerSecond", number(requested * 60d / delta));
            value.put("producedPerGameSecond", number(generated * 60d / duration));
            value.put("neededPerGameSecond", number(requested * 60d / duration));
            value.put("minPowerStatus", number(minStatus));
            value.put("minPowerStatusBits", floatBits(minStatus));
            value.put("minSatisfaction", number(minSatisfaction));
            value.put("minSatisfactionBits", floatBits(minSatisfaction));
            return value;
        }

        private static boolean validFraction(float value) {
            return Float.isFinite(value) && value >= 0f && value <= 1f;
        }
    }

    /** 基线和每个整数边界保留全图定位与覆盖；逐更新污染检查独立执行。 */
    private Jval logistics(BridgeDispatcher dispatcher) {
        if (!silicon || baseline == null) coverage = FactoryStatusReader.coverage(MAX_BUILDINGS);
        require(coverage != null, "SCAN_LIMIT");
        Jval snapshot = LogisticsInspector.inspect(team, LogisticsInspector.MAX_LIMIT, dispatcher.getSessionSnapshot());
        require(snapshot.getBool("scanComplete", false) && !snapshot.getBool("truncated", true), "LOGISTICS_TRUNCATED");
        Jval summary = snapshot.get("summary");
        Jval value = JsonUtil.obj();
        value.put("summary", summary);
        value.put("wave", wave);
        value.put("coreHealth", number(core.health));
        value.put("buildingCount", all.size());
        Jval issues = JsonUtil.arr();
        for (Jval diagnostic : snapshot.get("diagnostics").asArray()) {
            Jval issue = JsonUtil.obj();
            issue.put("code", diagnostic.get("code"));
            issue.put("x", diagnostic.get("x"));
            issue.put("y", diagnostic.get("y"));
            issues.add(issue);
        }
        value.put("issues", issues);
        coverage.writeTo(value);
        if (silicon && baseline != null) {
            for (String key : List.of("mixedItemFlowCount", "missingInputCount", "blockedOutputCount",
                "drillNoOutputCount", "deadEndBeltCount")) {
                require(summary.getInt(key, -1) == 0, "GLOBAL_LOGISTICS_FAULT");
            }
        }
        return value;
    }

    /** binary32 转 double 后乘整数 10 仍精确，避免 0.9f 自身略低于 9/10 却被放行。 */
    static boolean adequatePower(float value) {
        return Float.isFinite(value) && value <= 1f && (double) value * 10 >= 9;
    }

    private static String floatBits(float value) {
        return HexFormat.of().toHexDigits(Float.floatToRawIntBits(value));
    }

    private static boolean validTick(double tick) {
        return Double.isFinite(tick) && tick >= 0d && tick < 0x1p53 - MAX_TICKS;
    }

    private static Jval number(double value) {
        return Double.isFinite(value) ? Jval.valueOf(value) : Jval.NULL;
    }

    private static void require(boolean ok, String reason) {
        if (!ok) throw new Unavailable(reason, null);
    }

    private static final class Unavailable extends RuntimeException {
        final Building building;
        Jval detail;

        Unavailable(String reason, Building building) {
            this(reason, building, null);
        }

        Unavailable(String reason, Building building, Throwable cause) {
            super(reason, cause);
            this.building = building;
        }
    }
}

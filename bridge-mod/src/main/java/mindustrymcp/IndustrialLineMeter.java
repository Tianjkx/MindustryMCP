package mindustrymcp;

import arc.Core;
import arc.util.Time;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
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
import mindustry.world.blocks.ConstructBlock.ConstructBuild;
import mindustry.world.blocks.distribution.Conveyor.ConveyorBuild;
import mindustry.world.blocks.distribution.DirectionalUnloader;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.distribution.Junction.JunctionBuild;
import mindustry.world.blocks.logic.LogicBlock;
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

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * 四项工业样板的只读观测。仅在 Arc 主线程持有本会话的实体引用，向网络层只交付已封存的读数。
 * start 需要 worldSessionId、planDigest、core:{x,y}、items 和完整 buildingIds（含原料与输送段，不含核心）。
 * get/stop 使用 worldSessionId 与返回的 meterId。调用方不能传入任何计数、时间或闭合结论。
 */
final class IndustrialLineMeter {
    static final int WARMUP = 1200, WINDOW = 1800, WINDOWS = 3;
    private static final int MAX_MEMBERS = 2048, MAX_BUILDINGS = 8192, MAX_UNITS = 4096;
    private static final int MAX_UPDATES = 120_000, MAX_TICKS = 72_000;
    private static final Set<String> PRODUCTS = Set.of("copper", "lead", "graphite", "silicon");

    record Scope(String session, String plan, int x, int y, Set<String> items, Set<Integer> ids) {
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
                integer(core.get("y")), Collections.unmodifiableSet(names), Collections.unmodifiableSet(members));
        }

        private static int integer(Jval value) {
            if (value == null || !value.isNumber() || value.asDouble() < 0 || value.asDouble() != value.asInt()) {
                throw invalidScope();
            }
            return value.asInt();
        }

        private static BridgeDispatcher.BridgeException invalidScope() {
            return new BridgeDispatcher.BridgeException("INVALID_PARAMS",
                "需提供方案摘要、核心坐标、无重复的样板物料和完整建筑 ID 列表");
        }
    }

    private final Scope scope;
    private final String id;
    private final Map<Item, Line> lines = new LinkedHashMap<>();
    private final List<Member> all = new ArrayList<>();
    private final List<Source> sources = new ArrayList<>();
    private final Map<ConveyorBuild, Item> belts = new IdentityHashMap<>();
    private final Map<JunctionBuild, Item[]> junctions = new IdentityHashMap<>();
    private final Map<Building, Set<Item>> inputs = new IdentityHashMap<>();
    private final List<Jval> boundaries = new ArrayList<>(), windows = new ArrayList<>();
    private final Jval members = JsonUtil.arr();
    private final Grid grid = new Grid();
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
        try {
            require(Vars.state != null && !Vars.state.isMenu() && Vars.world != null && Vars.state.rules != null
                && Vars.state.teams != null && Vars.state.stats != null && Vars.content != null, "NO_WORLD");
            team = Vars.state.rules.defaultTeam;
            require(team != null && Vars.world.build(scope.x, scope.y) instanceof CoreBuild, "CORE_UNKNOWN");
            core = (CoreBuild) Vars.world.build(scope.x, scope.y);
            coreId = core.id;
            teamName = team.name;
            require(core.team == team && core.tileX() == scope.x && core.tileY() == scope.y
                && core.items != null && core.storageCapacity > 0, "CORE_POOL_UNKNOWN");
            capacity = core.storageCapacity;
            started = tick = Vars.state.tick;
            updateId = Vars.state.updateId;
            startWave = wave = Vars.state.wave;
            require(validTick(tick), "INVALID_TICK");
            for (String name : scope.items) {
                Item item = Vars.content.item(name);
                require(item != null && item.buildable, "ITEM_UNKNOWN");
                lines.put(item, new Line(item));
            }
            silicon = lines.containsKey(Items.silicon);
            checkWorld(dispatcher);
            bindMembers();
            baseline = logistics(dispatcher);
            bindRoutes();
            readFrame(false);
            for (Line line : lines.values()) line.previous = line.reading();
        } catch (Unavailable ex) {
            invalidate(ex.getMessage(), ex.building, null);
        } catch (RuntimeException ex) {
            invalidate("OBSERVATION_FAILED", null, null);
            failure.put("exceptionType", ex.getClass().getSimpleName());
        }
    }

    Scope scope() { return scope; }
    String id() { return id; }

    private boolean finished() { return reason != null || windows.size() == WINDOWS; }

    void onEvent(String code, Building building, Item item) {
        if (finished()) return;
        if (building != null && building.team != team && building.id != coreId && !scope.ids.contains(building.id)) return;
        invalidate(code, building, item);
    }

    private void invalidate(String code, Building building, Item item) {
        if (finished()) return;
        reason = code;
        failure = JsonUtil.obj();
        if (Vars.state != null) {
            failure.put("rawGameTick", number(Vars.state.tick));
            failure.put("updateId", Vars.state.updateId);
            failure.put("wave", Vars.state.wave);
        }
        if (building != null) failure.put("buildingId", building.id);
        if (item != null) failure.put("item", item.name);
        if (core != null) failure.put("coreHealth", number(core.health));
        if ("GLOBAL_RATE_COVERAGE_INCOMPLETE".equals(code) && coverage != null) coverage.writeTo(failure);
        discarded += windows.size();
        windows.clear();
        boundary = -1;
        releaseWorld();
    }

    private void releaseWorld() {
        core = null;
        team = null;
        grid.graph = null;
        all.clear();
        sources.clear();
        inputs.clear();
        junctions.clear();
        belts.clear();
        lines.clear();
    }

    /** 每个 afterGameUpdate 恰好一次。只承认引擎确实到达的整数时刻，绝不从信封的 long tick 推断边界。 */
    void sample(BridgeDispatcher dispatcher) {
        if (finished()) return;
        try {
            checkWorld(dispatcher);
            double now = Vars.state.tick;
            require(validTick(now) && now > tick && Vars.state.updateId == updateId + 1, "UPDATE_GAP");
            // Logic.update 以单精度的 getDeltaTime() × 60 增加双精度 tick。两者不相符时不能把跳时当成低帧率。
            require(Core.graphics != null && now == tick + Core.graphics.getDeltaTime() * 60f, "TICK_DISCONTINUITY");
            require(Float.isFinite(Time.delta) && Time.delta > 0f, "INVALID_FRAME_DELTA");
            require(++updates <= MAX_UPDATES && now - started <= MAX_TICKS, "BOUNDARY_TIMEOUT");
            double elapsed = now - tick;
            tick = now;
            updateId = Vars.state.updateId;
            wave = Vars.state.wave;
            if (boundary >= 0 && tick > boundary + WINDOW) {
                lastMiss = JsonUtil.obj();
                lastMiss.put("expected", (long) boundary + WINDOW);
                lastMiss.put("observed", number(tick));
                lastMiss.put("updateId", updateId);
                misses++;
                discarded += windows.size();
                windows.clear();
                boundaries.clear();
                boundary = -1;
            }
            boolean start = boundary < 0 && tick - started >= WARMUP && tick % 1d == 0d;
            readFrame(start || boundary >= 0);
            for (Line line : lines.values()) {
                String mismatch = line.reconcile();
                if (mismatch != null) {
                    invalidate(mismatch, null, line.item);
                    failure.put("previous", line.previous.json(line.item));
                    failure.put("current", line.reading().json(line.item));
                    return;
                }
            }
            if (start) {
                saveBoundary(dispatcher);
            } else if (boundary >= 0) {
                deltaSum += Time.delta;
                maxFrameTicks = Math.max(maxFrameTicks, elapsed);
                for (Source source : sources) source.accumulate(elapsed);
                if (silicon) grid.accumulate();
                if (tick == boundary + WINDOW) finishWindow(dispatcher);
            }
        } catch (Unavailable ex) {
            invalidate(ex.getMessage(), ex.building, null);
        } catch (RuntimeException ex) {
            invalidate("OBSERVATION_FAILED", null, null);
            failure.put("exceptionType", ex.getClass().getSimpleName());
        }
    }

    private void finishWindow(BridgeDispatcher dispatcher) {
        Jval window = JsonUtil.obj();
        window.put("startGameTick", (long) boundary);
        window.put("endGameTick", (long) tick);
        window.put("updates", updateId - boundaryUpdate);
        window.put("simulationDeltaTicks", number(deltaSum));
        window.put("maxFrameTicks", number(maxFrameTicks));
        Jval products = JsonUtil.arr(), rates = JsonUtil.arr();
        for (Line line : lines.values()) products.add(line.result(sources));
        for (Source source : sources) rates.add(source.result());
        window.put("items", products);
        window.put("sourceRates", rates);
        if (silicon) window.put("power", grid.result(deltaSum));
        // 先确认末端全图证据齐全，再发布本窗。下一窗直接复用这个边界。
        saveBoundary(dispatcher);
        windows.add(window);
        if (finished()) releaseWorld();
    }

    private void saveBoundary(BridgeDispatcher dispatcher) {
        Jval point = JsonUtil.obj();
        point.put("gameTick", (long) tick);
        point.put("rawGameTick", number(tick));
        point.put("updateId", updateId);
        point.put("wave", wave);
        point.put("coreHealth", number(core.health));
        point.put("logistics", logistics(dispatcher));
        Jval counts = JsonUtil.arr();
        for (Line line : lines.values()) {
            line.start = line.previous;
            counts.add(line.previous.json(line.item));
        }
        point.put("items", counts);
        if (silicon) point.put("power", grid.point());
        boundaries.add(point);
        boundary = tick;
        boundaryUpdate = updateId;
        deltaSum = maxFrameTicks = 0;
        for (Source source : sources) source.reset();
        grid.reset();
    }

    Jval report() {
        Jval result = JsonUtil.obj();
        result.put("worldSessionId", scope.session);
        result.put("planDigest", scope.plan);
        result.put("meterId", id);
        result.put("modifiesWorld", false);
        result.put("available", windows.size() == WINDOWS);
        result.put("status", reason != null ? "UNAVAILABLE" : finished() ? "COMPLETE" :
            boundary >= 0 ? "MEASURING" : tick - started < WARMUP ? "WARMING_UP" : "WAITING_BOUNDARY");
        result.put("reason", reason == null ? Jval.NULL : Jval.valueOf(reason));
        result.put("failure", failure == null ? Jval.NULL : failure);
        result.put("startRawGameTick", number(started));
        result.put("lastRawGameTick", number(tick));
        result.put("lastUpdateId", updateId);
        result.put("updates", updates);
        result.put("waveAtStart", startWave);
        result.put("wave", wave);
        result.put("warmupTicks", WARMUP);
        result.put("windowTicks", WINDOW);
        result.put("expectedNextTick", finished() || boundary < 0 ? Jval.NULL : Jval.valueOf((long) boundary + WINDOW));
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
        require(data.cores.size == 1 && data.cores.first() == core && core.storageCapacity == capacity
            && core.items != null && core.isValid(), "CORE_POOL_CHANGED");
        require(data.buildings.size <= MAX_BUILDINGS && Groups.unit != null && Groups.unit.size() <= MAX_UNITS,
            "SCAN_LIMIT");
    }

    private record Member(Building build, int id, int x, int y, Block block, int rotation, float health,
                          ItemModule inventory, boolean selected) {
        Member(Building b, boolean selected) {
            this(b, b.id, b.tileX(), b.tileY(), b.block, b.rotation, b.health, b.items, selected);
        }

        void verify(Team team) {
            if (build.team != team || build.block != block || build.id != id || build.rotation != rotation
                || build.items != inventory || !build.isValid() || Vars.world.build(x, y) != build) {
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
            row.put("rotation", rotation);
            row.put("health", number(health));
            return row;
        }
    }

    private void bindMembers() {
        Set<Integer> seen = new HashSet<>();
        Set<ItemModule> pools = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Building b : team.data().buildings) {
            require(b != null && b.team == team && b.block != null && b.tile != null && seen.add(b.id),
                "BUILDING_IDENTITY_UNKNOWN");
            boolean selected = scope.ids.contains(b.id);
            Member member = new Member(b, selected);
            all.add(member);
            if (b.items != null && !pools.add(b.items) && b.items != core.items) {
                throw new Unavailable("DUPLICATE_INVENTORY", b);
            }
            if (b != core && b.items == core.items) {
                require(b instanceof StorageBuild storage && storage.linkedCore == core, "CORE_POOL_UNKNOWN");
            }
            if (b instanceof CoreBuild && b != core) throw new Unavailable("MULTIPLE_CORES", b);
            if (b instanceof ConstructBuild) {
                throw new Unavailable("BUILD_IN_PROGRESS", b);
            }
            if (!selected) continue;
            members.add(member.json());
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
        for (Line line : lines.values()) require(line.producerCount > 0, "NO_ATTRIBUTED_SOURCE");
    }

    /** 从每个生产端枚举可能的出料面。只允许完整的普通带/交叉器路径，不猜测未知缓存。 */
    private void bindRoutes() {
        for (Source source : sources) {
            boolean connected = false;
            for (Building next : source.build.proximity) {
                if (next.team != team || next instanceof DrillBuild) continue;
                if (next instanceof ConveyorBuild && next.front() == source.build) continue;
                if (next instanceof JunctionBuild && source.build.relativeTo(next.tile) < 0) continue;
                if (next instanceof GenericCrafterBuild && !next.block.consumesItem(source.item)) continue;
                if (next.block == Blocks.combustionGenerator && !next.block.consumesItem(source.item)) continue;
                if (!(next instanceof JunctionBuild) && !(next instanceof ConveyorBuild)
                    && !(next instanceof CoreBuild) && !(next instanceof StorageBuild)
                    && !next.block.acceptsItems && !(next.block instanceof Unloader)) continue;
                trace(source.build, next, source.item);
                connected = true;
            }
            if (!connected) throw new Unavailable("NO_OUTPUT_PATH", source.build);
        }
        for (Member member : all) {
            Building b = member.build;
            if (!member.selected) {
                if (b instanceof ConveyorBuild && b.front() != null && scope.ids.contains(b.front().id)) {
                    throw new Unavailable("EXTERNAL_INPUT", b);
                }
                if (b != core && b.block.outputsItems() && !(b instanceof ConveyorBuild)) {
                    for (Building next : b.proximity) {
                        if (belts.containsKey(next) || junctions.containsKey(next)) {
                            throw new Unavailable("EXTERNAL_INPUT", b);
                        }
                    }
                }
                continue;
            }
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

    private void trace(Building from, Building to, Item item) {
        // 只有已经完整核对过的同料同向后缀才能复用；当前路径重入就是环。
        Set<Building> path = Collections.newSetFromMap(new IdentityHashMap<>());
        while (true) {
            require(to != null && to.team == team, "OPEN_OUTPUT_PATH");
            if (to == core || to instanceof StorageBuild storage && storage.linkedCore == core && to.items == core.items) {
                require(lines.containsKey(item), "RAW_MATERIAL_BYPASS");
                return;
            }
            if (!scope.ids.contains(to.id)) throw new Unavailable("UNMETERED_BRANCH", to);
            if (!path.add(to)) throw new Unavailable("ROUTE_LOOP", to);
            Building next;
            if (to instanceof ConveyorBuild belt && to.block == Blocks.conveyor) {
                next = belt.front();
                if (next == from) throw new Unavailable("BELT_HEAD_ON", to);
                Item previous = belts.putIfAbsent(belt, item);
                if (previous != null) {
                    if (previous != item) throw new Unavailable("MIXED_PATH", to);
                    return;
                }
            } else if (to instanceof JunctionBuild junction && to.block == Blocks.junction) {
                int direction = from.relativeTo(to.tile);
                require(direction >= 0 && direction < 4, "JUNCTION_DIRECTION_UNKNOWN");
                Item[] lanes = junctions.computeIfAbsent(junction, key -> new Item[4]);
                if (lanes[(direction + 2) % 4] != null || lanes[direction] != null && lanes[direction] != item) {
                    throw new Unavailable("JUNCTION_CONFLICT", to);
                }
                if (lanes[direction] == item) return;
                lanes[direction] = item;
                next = to.nearby(direction);
            } else {
                if (lines.containsKey(item) || !(to instanceof GenericCrafterBuild || to.block == Blocks.combustionGenerator)
                    || !to.block.consumesItem(item)) throw new Unavailable("OUTPUT_BYPASS", to);
                inputs.computeIfAbsent(to, key -> new HashSet<>()).add(item);
                return;
            }
            from = to;
            to = next;
        }
    }

    private void readFrame(boolean measuring) {
        require(team.data().buildings.size == all.size(), "LAYOUT_CHANGED");
        if (silicon && measuring) {
            coverage = FactoryStatusReader.coverage(MAX_BUILDINGS);
            require(coverage != null && coverage.complete(), "GLOBAL_RATE_COVERAGE_INCOMPLETE");
        }
        for (Unit unit : Groups.unit) {
            if (unit.team != team) continue;
            require(unit.plans != null && unit.plans.size == 0, "BUILD_IN_PROGRESS");
            require(unit.mineTile == null && unit.stack != null && unit.stack.amount == 0, "UNIT_TRANSFER");
        }
        for (Line line : lines.values()) line.begin(core, capacity);
        for (Member member : all) {
            member.verify(team);
            Building b = member.build;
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
            if (measuring && (member.selected || silicon)) checkRunning(b);
        }
        for (Source source : sources) {
            source.read(inputs.getOrDefault(source.build, Set.of()));
            Line line = lines.get(source.item);
            if (line != null) {
                line.producer += source.build.items.get(source.item);
                line.wrapCheck += source.wrapped;
            }
        }
        if (silicon) grid.read(all, measuring);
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

    private void checkRunning(Building b) {
        if (b instanceof ConveyorBuild belt && (!Float.isFinite(belt.clogHeat) || belt.clogHeat > 0.5f)) {
            throw new Unavailable("BELT_BLOCKED", b);
        }
        if (b instanceof DrillBuild || b instanceof GenericCrafterBuild) {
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
        Item expected = belts.get(belt);
        for (int i = 0; i < belt.len; i++) {
            Item item = belt.ids[i];
            if (item == null || expected != null && item != expected || silicon && item != belt.ids[0]) {
                throw new Unavailable("MIXED_BELT", belt);
            }
            if (expected == null && lines.containsKey(item)) throw new Unavailable("UNATTRIBUTED_STOCK", belt);
        }
        if (expected != null) {
            if (belt.items.get(expected) != belt.len) throw new Unavailable("BELT_CACHE_UNKNOWN", belt);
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
        Item[] lanes = junctions.get(junction);
        for (int dir = 0; dir < 4; dir++) {
            int count = buffer.indexes[dir];
            long[] entries = buffer.buffers[dir];
            if (entries == null || count < 0 || count > entries.length) {
                throw new Unavailable("JUNCTION_CACHE_UNKNOWN", junction);
            }
            for (int i = 0; i < count; i++) {
                Item item = Vars.content.item(BufferItem.item(entries[i]));
                if (item == null || lanes != null && item != lanes[dir]) {
                    throw new Unavailable("JUNCTION_ITEM_UNKNOWN", junction);
                }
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

    private static final class Line {
        final Item item;
        int producerCount, inventory, received;
        long producer, belt, junction, wrapCheck;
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
            previous = current;
            return null;
        }

        Jval result(List<Source> sources) {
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
            row.put("theoreticalRate", number(theory / WINDOW));
            row.put("efficiencyEstimatedRate", number(estimate / WINDOW));
            return row;
        }
    }

    private static final class Source {
        final Building build;
        final Item item;
        final ItemStack output;
        final int oreTiles, amount;
        final float cycle;
        float previousProgress = -1;
        int wrapped;
        FactoryStatusReader.ItemRate rate;
        double theoryTicks, estimatedTicks, efficiencyTicks;

        Source(Building b) {
            build = b;
            require(b.items != null, "PRODUCER_CACHE_UNKNOWN");
            if (b instanceof DrillBuild drill && b.block instanceof Drill block) {
                item = drill.dominantItem;
                require(item != null, "ORE_UNKNOWN");
                oreTiles = drill.dominantItems;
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

        void read(Set<Item> inputs) {
            float progress;
            if (build instanceof DrillBuild drill) {
                if (drill.dominantItem != item || drill.dominantItems != oreTiles || drill.optionalEfficiency > 0f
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

        void reset() { theoryTicks = estimatedTicks = efficiencyTicks = 0; }

        void accumulate(double elapsed) {
            theoryTicks += rate.theoretical() * elapsed;
            estimatedTicks += rate.estimated() * Time.delta;
            efficiencyTicks += build.efficiency * (double) Time.delta;
        }

        Jval result() {
            Jval row = JsonUtil.obj();
            row.put("buildingId", build.id);
            row.put("item", item.name);
            row.put("cycleTicks", number(cycle));
            row.put("dominantItems", oreTiles);
            row.put("amountPerCycle", amount);
            row.put("efficiencyTicks", number(efficiencyTicks));
            row.put("estimatedRateTimesDelta", number(estimatedTicks));
            row.put("theoreticalRate", number(theoryTicks / WINDOW));
            row.put("efficiencyEstimatedRate", number(estimatedTicks / WINDOW));
            return row;
        }
    }

    /** 同一电网只累加一次。PowerGraph 的原始发用电量已含帧 delta。 */
    private static final class Grid {
        PowerGraph graph;
        float produced, needed, satisfaction, status;
        double generated, requested, ratedGeneration, ratedDemand;
        float minStatus, minSatisfaction;

        void read(List<Member> members, boolean measuring) {
            int generators = 0;
            status = 1f;
            for (Member member : members) {
                if (!member.selected) continue;
                Building b = member.build;
                if (b.block != Blocks.siliconSmelter && b.block != Blocks.combustionGenerator) continue;
                if (b.power == null || b.power.graph == null) throw new Unavailable("GRID_UNKNOWN", b);
                if (graph == null) graph = b.power.graph;
                if (graph != b.power.graph) throw new Unavailable("GRID_SPLIT", b);
                if (b.block == Blocks.siliconSmelter) {
                    require(graph.consumers.contains(b, true) && validFraction(b.power.status), "POWER_STATUS_UNKNOWN");
                    status = Math.min(status, b.power.status);
                } else {
                    require(graph.producers.contains(b, true), "GENERATOR_DISCONNECTED");
                    if (measuring && !(b.getPowerProduction() > 0f)) throw new Unavailable("GENERATOR_IDLE", b);
                    generators++;
                }
            }
            require(graph != null && generators == 2 && graph.all.size <= MAX_BUILDINGS, "INCOMPLETE_GRID");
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
            require(Float.isFinite(produced) && produced >= 0f && Float.isFinite(needed) && needed >= 0f
                && validFraction(satisfaction) && Double.isFinite(ratedGeneration) && Double.isFinite(ratedDemand),
                "POWER_UNKNOWN");
            if (measuring) require(status >= 0.9f && satisfaction >= 0.9f && needed > 0f && produced >= needed,
                "POWER_STARVED");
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
            value.put("satisfaction", number(satisfaction));
            return value;
        }

        Jval result(double delta) {
            Jval value = JsonUtil.obj();
            value.put("graphId", graph.getID());
            value.put("basis", "同一组件每帧发电与需求原值分别求和，乘 60 再除以累计 Time.delta。");
            value.put("produced", number(generated));
            value.put("needed", number(requested));
            value.put("producedPerSecond", number(generated * 60d / delta));
            value.put("neededPerSecond", number(requested * 60d / delta));
            value.put("minPowerStatus", number(minStatus));
            value.put("minSatisfaction", number(minSatisfaction));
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

        Unavailable(String reason, Building building) {
            super(reason);
            this.building = building;
        }
    }
}

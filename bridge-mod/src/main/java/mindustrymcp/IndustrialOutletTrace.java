package mindustrymcp;

import arc.math.geom.Geometry;
import arc.math.geom.Point2;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.BufferItem;
import mindustry.type.Item;
import mindustry.world.Block;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.Junction;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.blocks.storage.CoreBlock;
import mindustry.world.blocks.storage.StorageBlock;
import mindustry.world.blocks.storage.Unloader;
import mindustrymcp.BlueprintPreflight.Footprint;
import mindustrymcp.PlanningHandlers.Bounds;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static mindustrymcp.JsonUtil.arr;
import static mindustrymcp.JsonUtil.obj;

/** 仅供 Arc 主线程调用。用完整占地和实物重建出料图，规划和计量共用同一套端点与接触规则。 */
final class IndustrialOutletTrace {
    /** 新建时 buildingId 为空。计量时所有设施（包括核心）均须传方案对应的实际编号。 */
    record Facility(String id, Block block, int x, int y, int rotation, String ore, Integer buildingId) {
        Footprint footprint() { return BlueprintPreflight.computeFootprint(x, y, block.size); }
        Building existing() { return buildingId == null ? null : Vars.world.build(x, y); }
        boolean belt() { return block == Blocks.conveyor; }
        boolean junction() { return block == Blocks.junction; }
        boolean bridge() { return block == Blocks.itemBridge; }
        boolean transport() { return belt() || junction() || bridge(); }
        String output() {
            return switch (block.name) {
                case "graphite-press" -> "item:graphite";
                case "silicon-smelter" -> "item:silicon";
                default -> ore;
            };
        }
    }

    record Edge(String from, String to, String resourceId) {}
    record Outlet(String sourceId, String resourceId, List<String> contactIds, String terminalId, Integer terminalBuildingId) {}
    record Result(Set<Edge> edges, List<Outlet> outlets) {
        // 只给新增钻头分配矿格。复用设施和共享路径不产生额外覆盖。
        Jval withMiningClaims(Map<String, Jval> claims, int coreId, int count, Set<String> reasons) {
            Jval rows = toJson();
            Set<Integer> covered = new HashSet<>();
            for (Jval row : rows.asArray()) {
                Jval cells = claims.get(row.getString("sourceId"));
                if (cells == null) continue;
                row.put("oreClaims", cells);
                if (!"core".equals(row.getString("terminalId")) || row.getInt("terminalBuildingId", -1) != coreId) {
                    reasons.add("CORE_INPUT_MISSING");
                    continue;
                }
                for (Jval cell : cells.asArray()) covered.add(cell.getInt("clusterId", -1));
            }
            for (int i = 0; i < count; i++) if (!covered.contains(i)) reasons.add("CLUSTER_INPUT_MISSING");
            return rows;
        }

        Jval toJson() {
            Jval rows = arr();
            for (Outlet o : outlets) {
                rows.add(obj().put("sourceId", o.sourceId()).put("resourceId", o.resourceId())
                    .put("contactIds", PlanningHandlers.stringArray(o.contactIds())).put("terminalId", o.terminalId())
                    .put("terminalBuildingId", o.terminalBuildingId() == null ? Jval.NULL : Jval.valueOf(o.terminalBuildingId())));
            }
            return rows;
        }
    }

    private record Lane(String id, int axis) {}
    private record Suffix(int direction, String item, Facility terminal) {}
    private final Map<Facility, Facility> sends = new HashMap<>();
    private final Map<Facility, Set<Integer>> arrivals = new HashMap<>();
    private boolean joint;
    private final Team team;
    private final Bounds bounds;
    private final Map<Integer, Facility> cells = new HashMap<>();
    private final Map<Lane, Suffix> suffixes = new HashMap<>();
    private final Set<Edge> edges = new HashSet<>();

    private IndustrialOutletTrace(Team team, Bounds bounds) {
        this.team = team;
        this.bounds = bounds;
    }

    /** 实测入口不能把漏建项当作虚拟设施。返回值只含稳定标识、实体编号和实际边，不保留世界对象。 */
    static Result traceBuilt(Team team, Bounds bounds, Collection<Facility> layout) {
        for (Facility f : layout) require(f.buildingId() != null, "MISSING_MEMBER", f);
        return trace(team, bounds, layout);
    }

    static Result trace(Team team, Bounds bounds, Collection<Facility> layout) {
        return traceJoint(team, bounds, layout, null);
    }

    static Result traceJoint(Team team, Bounds bounds, Collection<Facility> layout, Map<String, String> targets) {
        if (layout.isEmpty() || layout.size() > IndustrialMiningSnapshot.MAX_PLACEMENTS + 1
            || bounds.area() <= 0 || bounds.area() > IndustrialMiningSnapshot.MAX_TILES) {
            throw new BridgeDispatcher.BridgeException("LAYOUT_LIMIT_EXCEEDED", "出料追踪规模超界");
        }
        IndustrialOutletTrace graph = new IndustrialOutletTrace(team, bounds);
        graph.joint = targets != null;
        Set<String> ids = new HashSet<>();
        Set<Integer> existing = new HashSet<>();
        for (Facility f : layout) {
            require(ids.add(f.id()) && (f.buildingId() == null || existing.add(f.buildingId())), "DUPLICATE_FACILITY", f);
            graph.index(f);
        }
        if (graph.joint) graph.bindBridges(layout, targets);
        List<Outlet> outlets = new ArrayList<>();
        for (Facility f : layout) if (f.output() != null) outlets.add(graph.outlet(f));
        for (Facility f : layout) {
            if (f.transport()) require(graph.suffixes.containsKey(new Lane(f.id(), 0))
                || graph.suffixes.containsKey(new Lane(f.id(), 1)), "UNBOUND_ROUTE", f);
        }
        return new Result(Set.copyOf(graph.edges), List.copyOf(outlets));
    }

    private static int direction(Facility from, Facility to) {
        return from.x() == to.x() ? (to.y() > from.y() ? 1 : 3) : (to.x() > from.x() ? 0 : 2);
    }

    // 未建桥不得改写真实 Tile 试连。使用原生 positionsValid，并按接收端汇总所有禁落方向。
    private void bindBridges(Collection<Facility> layout, Map<String, String> targets) {
        Map<String, Facility> byId = new HashMap<>();
        for (Facility f : layout) byId.put(f.id(), f);
        for (var entry : targets.entrySet()) {
            Facility from = byId.get(entry.getKey()), to = byId.get(entry.getValue());
            if (from == null || !from.bridge() || to == null || !to.bridge() || from == to
                || targets.containsKey(to.id()) || !((ItemBridge)from.block()).positionsValid(from.x(), from.y(), to.x(), to.y())) {
                throw new BridgeDispatcher.BridgeException("INVALID_BRIDGE", entry.getKey());
            }
            sends.put(from, to);
            arrivals.computeIfAbsent(to, ignored -> new HashSet<>()).add(direction(to, from));
        }
        for (Facility f : layout) if (f.bridge()) {
            require(sends.containsKey(f) || arrivals.containsKey(f), "INVALID_BRIDGE", f);
            int range = ((ItemBridge)f.block()).range;
            for (int side = 0; side < 4; side++) for (int n = 1; n <= range; n++) {
                int x = f.x() + n * Geometry.d4x(side), y = f.y() + n * Geometry.d4y(side);
                if (Vars.world.tile(x, y) == null) continue;
                require(bounds.contains(x, y), "NEIGHBORHOOD_INCOMPLETE", f);
                Building old = Vars.world.build(x, y);
                require(!(old instanceof ItemBridge.ItemBridgeBuild b && b.team == team
                    && b.link == Point2.pack(f.x(), f.y())), "EXTERNAL_INPUT", f);
            }
        }
    }

    private Facility landing(Facility receiver, Item item) {
        Facility exit = null;
        for (int side = 0; side < 4; side++) {
            if (arrivals.get(receiver).contains(side)) continue;
            int x = receiver.x() + Geometry.d4x(side), y = receiver.y() + Geometry.d4y(side);
            Facility neighbor = cells.get(Point2.pack(x, y));
            if (neighbor == null) {
                Building old = Vars.world.build(x, y);
                require(old == null || old.team != team || !mayReceive(old.block, old.rotation, item, (side + 2) & 3),
                    "UNDECLARED_OUTLET", receiver);
            } else if (mayReceive(neighbor.block(), neighbor.rotation(), item, (side + 2) & 3)) {
                require(exit == null && neighbor.belt() && neighbor.rotation() == side, "AMBIGUOUS_OUTLET", receiver);
                exit = neighbor;
            }
        }
        require(exit != null, "OPEN_OUTPUT_PATH", receiver);
        return exit;
    }

    private void index(Facility f) {
        require(!f.bridge() || joint && f.buildingId() == null, "INVALID_PLACEMENT", f);
        require(f.id() != null && !f.id().isBlank() && f.rotation() >= 0 && f.rotation() <= 3, "INVALID_PLACEMENT", f);
        require(f.block() instanceof CoreBlock || f.block() == Blocks.mechanicalDrill || f.block() == Blocks.pneumaticDrill
            || f.transport() || f.block() == Blocks.graphitePress || f.block() == Blocks.siliconSmelter
            || f.block() == Blocks.combustionGenerator || f.block() == Blocks.powerNode, "INVALID_PLACEMENT", f);
        require((f.block() instanceof CoreBlock) == "core".equals(f.id()), "CORE_OWNERSHIP_UNKNOWN", f);
        require((f.block() instanceof Drill) == (f.ore() != null), "ORE_MISMATCH", f);
        Footprint fp = f.footprint();
        BlueprintPreflight.indexMiningFootprint(cells, f, fp, bounds);
        if (f.transport() || f.output() != null || f.block() instanceof CoreBlock) {
            require(bounds.coversNeighbors(fp.minX(), fp.minY(), fp.maxX(), fp.maxY(), Vars.world.width(), Vars.world.height()),
                "NEIGHBORHOOD_INCOMPLETE", f);
        }
        Building b = f.existing();
        if (f.buildingId() != null) {
            require(b != null && b.id == f.buildingId() && b.team == team && b.enabled && b.block == f.block()
                && b.rotation == f.rotation() && b.tileX() == f.x() && b.tileY() == f.y(), "REUSED_PLACEMENT_MISMATCH", f);
            if (b instanceof Drill.DrillBuild drill) {
                require(drill.dominantItem != null && ("item:" + drill.dominantItem.name).equals(f.ore()), "ORE_MISMATCH", f);
            }
        }
        for (int x = fp.minX(); x <= fp.maxX(); x++) {
            for (int y = fp.minY(); y <= fp.maxY(); y++) {
                var cell = Vars.world.tile(x, y);
                require(cell != null && cell.build == b && cell.block() == (b == null ? Blocks.air : f.block()), "SPATIAL_CONFLICT", f);
            }
        }
    }

    private Outlet outlet(Facility source) {
        String resource = source.output();
        require(resource.startsWith("item:") && resource.length() > 5, "OUTPUT_MISMATCH", source);
        Item item = Vars.content.item(resource.substring(5));
        require(item != null, "OUTPUT_MISMATCH", source);
        Footprint fp = source.footprint();
        Map<Facility, Integer> contacts = new LinkedHashMap<>();
        for (int x = fp.minX() - 1; x <= fp.maxX() + 1; x++) {
            for (int y = fp.minY() - 1; y <= fp.maxY() + 1; y++) {
                int inbound = fp.inboundRotation(x, y);
                if (inbound < 0 || !bounds.contains(x, y)) continue;
                Facility next = cells.get(Point2.pack(x, y));
                if (next == null) {
                    Building old = Vars.world.build(x, y);
                    if (old != null && old.team == team && mayReceive(old.block, old.rotation, item, inbound)) {
                        throw new BridgeDispatcher.BridgeException("UNDECLARED_OUTLET", source.id() + " -> " + old.id);
                    }
                } else if (mayReceive(next.block(), next.rotation(), item, inbound)) {
                    contacts.put(next, (inbound + 2) & 3);
                }
            }
        }
        require(!contacts.isEmpty(), "NO_OUTPUT_PATH", source);
        Facility terminal = null;
        for (var entry : contacts.entrySet()) {
            Facility receiver = walk(source, entry.getKey(), entry.getValue(), item);
            require(terminal == null || terminal == receiver, "AMBIGUOUS_DRILL_USE", source);
            terminal = receiver;
        }
        List<Facility> ordered = new ArrayList<>(contacts.keySet());
        if (!joint && ordered.size() > 1) {
            int direction = ordered.get(0).rotation();
            int dx = Geometry.d4x(direction), dy = Geometry.d4y(direction);
            require(source.block() instanceof Drill && ordered.stream().allMatch(f -> f.belt() && f.rotation() == direction),
                "AMBIGUOUS_OUTLET", source);
            ordered.sort(Comparator.comparingInt(f -> f.x() * dx + f.y() * dy));
            for (int i = 1; i < ordered.size(); i++) {
                Facility a = ordered.get(i - 1), b = ordered.get(i);
                require(a.x() + dx == b.x() && a.y() + dy == b.y(), "NONCONTIGUOUS_OUTLET", source);
            }
        }
        return new Outlet(source.id(), resource, ordered.stream().map(Facility::id).toList(), terminal.id(), terminal.buildingId());
    }

    /** 不以此刻 acceptItem=false 排除暂满的邻居。只排除方向、物料过滤或类型上确定不能接收的情况。 */
    private static boolean mayReceive(Block block, int rotation, Item item, int inbound) {
        if (block instanceof Drill) return false;
        if (block instanceof ItemBridge) return true;
        if (block instanceof Conveyor) return rotation != inbound;
        if (block instanceof Junction || block instanceof StorageBlock || block instanceof Unloader) return true;
        if (block instanceof GenericCrafter || block == Blocks.combustionGenerator) return block.consumesItem(item);
        return block.acceptsItems && (!"whitelist".equals(PlanningHandlers.filterMode(true, block.itemFilter))
            || block.consumesItem(item));
    }

    private Facility walk(Facility source, Facility next, int direction, Item item) {
        String resource = source.output();
        Map<Lane, Integer> path = new LinkedHashMap<>();
        edges.add(new Edge(source.id(), next.id(), resource));
        Facility previous = source;
        while (next.transport()) {
            Facility remote = null;
            if (next.bridge()) {
                Facility target = sends.get(next);
                if (target != null) {
                    require(direction(next, target) != ((direction + 2) & 3), "BRIDGE_DIRECTION_MISMATCH", next);
                    remote = target;
                } else {
                    require(!path.isEmpty() && sends.get(previous) == next, "BRIDGE_DIRECTION_MISMATCH", next);
                    remote = landing(next, item);
                }
                direction = direction(next, remote);
            }
            if (next.belt()) {
                require(next.rotation() != ((direction + 2) & 3), "BELT_DIRECTION_MISMATCH", next);
                direction = next.rotation();
            }
            Lane lane = new Lane(next.id(), next.junction() ? direction & 1 : 0);
            Suffix suffix = suffixes.get(lane);
            if (suffix != null) {
                require(suffix.direction() == direction && suffix.item().equals(resource), "MIXED_PATH", next);
                // 合流后继续返回精确终点，不能用“已访问”替代归属。
                next = suffix.terminal();
                break;
            }
            require(path.putIfAbsent(lane, direction) == null, "ROUTE_LOOP", next);
            checkCargo(next, direction, item);
            checkExternalInput(next, direction);
            Facility from = next;
            previous = from;
            next = remote != null ? remote : cells.get(Point2.pack(from.x() + Geometry.d4x(direction), from.y() + Geometry.d4y(direction)));
            require(next != null, "OPEN_OUTPUT_PATH", from);
            edges.add(new Edge(from.id(), next.id(), resource));
        }
        require(next.block() instanceof CoreBlock
            ? item.name.equals("copper") || item.name.equals("lead") || item.name.equals("graphite") || item.name.equals("silicon")
            : (next.block() == Blocks.graphitePress || next.block() == Blocks.siliconSmelter
                || next.block() == Blocks.combustionGenerator) && next.block().consumesItem(item), "PORT_REJECTED", next);
        for (var entry : path.entrySet()) suffixes.put(entry.getKey(), new Suffix(entry.getValue(), resource, next));
        return next;
    }

    /** 实测允许本方向携带同种货物。另一轴独立，同一轴上的反向旧流不能忽略。 */
    private static void checkCargo(Facility f, int direction, Item item) {
        Building b = f.existing();
        if (b == null) return;
        if (b instanceof Conveyor.ConveyorBuild belt) {
            require(belt.ids != null && belt.len >= 0 && belt.len <= belt.ids.length, "EXISTING_FLOW_UNKNOWN", f);
            for (int i = 0; i < belt.len; i++) require(belt.ids[i] == item, "BELT_MATERIAL_MISMATCH", f);
        } else if (b instanceof Junction.JunctionBuild crossing) {
            var buffer = crossing.buffer;
            require(buffer != null && buffer.indexes.length >= 4 && buffer.buffers.length == 4
                && buffer.indexes[(direction + 2) & 3] == 0, "EXISTING_FLOW_UNKNOWN", f);
            int count = buffer.indexes[direction];
            long[] lane = buffer.buffers[direction];
            require(lane != null && count >= 0 && count <= lane.length, "EXISTING_FLOW_UNKNOWN", f);
            for (int i = 0; i < count; i++) {
                require(BufferItem.item(lane[i]) == item.id, "BELT_MATERIAL_MISMATCH", f);
            }
        } else {
            throw new BridgeDispatcher.BridgeException("EXISTING_FLOW_UNKNOWN", f.id());
        }
    }

    private void checkExternalInput(Facility receiver, int direction) {
        for (int side = 0; side < 4; side++) {
            if (!receiver.bridge() && side == direction || receiver.junction() && (direction & 1) != (side & 1)) continue;
            int x = receiver.x() + Geometry.d4x(side), y = receiver.y() + Geometry.d4y(side);
            if (!bounds.contains(x, y) || cells.containsKey(Point2.pack(x, y))) continue;
            Building old = Vars.world.build(x, y);
            if (old == null || old.team != team || old.block instanceof CoreBlock) continue;
            if (old.block instanceof Conveyor ? old.rotation == ((side + 2) & 3) : old.block.outputsItems()) {
                throw new BridgeDispatcher.BridgeException("EXTERNAL_INPUT", old.id + " -> " + receiver.id());
            }
        }
    }

    private static void require(boolean ok, String code, Facility f) {
        if (!ok) throw new BridgeDispatcher.BridgeException(code, f.id());
    }
}

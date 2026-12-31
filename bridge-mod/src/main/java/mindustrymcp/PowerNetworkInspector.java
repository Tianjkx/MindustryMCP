package mindustrymcp;

import arc.struct.Seq;
import arc.util.Time;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.world.Block;
import mindustry.world.blocks.power.ConsumeGenerator;
import mindustry.world.blocks.power.PowerGenerator.GeneratorBuild;
import mindustry.world.blocks.power.PowerGraph;
import mindustry.world.blocks.power.PowerNode;
import mindustry.world.consumers.ConsumeItemFlammable;
import mindustry.world.consumers.ConsumePower;
import mindustry.world.consumers.ConsumePowerCondition;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/** 只读汇总指定阵营的电网、未连网电力建筑与疑似拓扑分裂。 */
public final class PowerNetworkInspector {
    public static final int DEFAULT_MEMBER_LIMIT = 100;
    public static final int MAX_MEMBER_LIMIT = 200;

    private static final Comparator<Building> BUILDING_ORDER = Comparator
        .comparingInt(Building::tileX)
        .thenComparingInt(Building::tileY)
        .thenComparing(PowerNetworkInspector::blockName);

    private PowerNetworkInspector() {}

    /** 使用默认坐标上限检查阵营电网。 */
    public static Jval inspect(Team team) {
        return inspect(team, DEFAULT_MEMBER_LIMIT);
    }

    /** 返回指定阵营的电网只读数据，成员坐标最多返回两百个。 */
    public static Jval inspect(Team team, int memberLimit) {
        if (team == null) throw new IllegalArgumentException("team 不能为空。");

        int coordinateLimit = Math.max(0, Math.min(memberLimit, MAX_MEMBER_LIMIT));
        Teams.TeamData teamData = Vars.state == null || Vars.state.teams == null
            ? null
            : Vars.state.teams.get(team);
        Seq<Building> buildings = teamData == null ? new Seq<>() : teamData.buildings;

        TreeMap<Integer, PowerGraph> graphs = new TreeMap<>();
        Map<PowerGraph, Integer> registered = new HashMap<>();
        boolean scanComplete = teamData != null && Vars.world != null;
        List<Building> unconnected = new ArrayList<>();
        for (Building building : buildings) {
            if (building == null || building.team != team || building.block == null || !building.block.hasPower) {
                continue;
            }

            if (building.power == null || building.power.graph == null) {
                unconnected.add(building);
            } else {
                PowerGraph graph = building.power.graph;
                PowerGraph existing = graphs.putIfAbsent(graph.getID(), graph);
                if (existing != null && existing != graph) scanComplete = false;
                registered.merge(graph, 1, Integer::sum);
            }
        }

        // 在同一次主线程读取中核对实际邻接和原生图，沿用旧的分网诊断及成员上限。
        Map<Building, Set<Building>> connections = new HashMap<>();
        Jval splits = splitValues(buildings, team, connections, coordinateLimit);
        unconnected.sort(BUILDING_ORDER);
        Jval networks = JsonUtil.arr();
        for (PowerGraph graph : graphs.values()) {
            boolean covered = registered.get(graph) == graph.all.size;
            if (!covered) scanComplete = false;
            networks.add(networkValue(graph, coordinateLimit, connections, covered));
        }

        Jval unconnectedValues = JsonUtil.arr();
        for (Building building : unconnected) {
            unconnectedValues.add(buildingValue(building));
        }

        Jval result = JsonUtil.obj();
        result.put("team", team.name);
        result.put("scanComplete", scanComplete);
        result.put("sampledTick", Vars.state == null ? Jval.NULL : Jval.valueOf((long) Vars.state.tick));
        Jval powerBlocks = JsonUtil.arr();
        for (Block block : new Block[]{Blocks.combustionGenerator, Blocks.siliconSmelter, Blocks.powerNode, Blocks.powerNodeLarge}) {
            if (block != null) powerBlocks.add(profile(block, 0));
        }
        result.put("powerBlocks", powerBlocks);
        result.put("graphCount", graphs.size());
        result.put("powerNetworks", networks);
        result.put("unconnectedPowerBuildings", unconnectedValues);
        result.put("suspectedSplits", splits);
        return result;
    }

    private static Jval networkValue(PowerGraph graph, int coordinateLimit,
                                     Map<Building, Set<Building>> connections, boolean covered) {
        List<Building> members = new ArrayList<>();
        for (Building building : graph.all) {
            if (building != null && building.block != null && building.tile != null) members.add(building);
        }
        members.sort(BUILDING_ORDER);

        Jval coordinates = JsonUtil.arr();
        int returnedCount = Math.min(members.size(), coordinateLimit);
        // 正在重组的图中，阵营名册、all 和分类名册可能暂时不同步。
        Set<Building> producers = new HashSet<>();
        Set<Building> batteries = new HashSet<>();
        Map<Building, Integer> consumers = new HashMap<>();
        for (Building producer : graph.producers) producers.add(producer);
        for (Building battery : graph.batteries) batteries.add(battery);
        boolean validRequests = true;
        for (Building consumer : graph.consumers) {
            consumers.put(consumer, consumers.size());
            if (consumer == null || consumer.block == null || consumer.block.consPower == null) validRequests = false;
        }
        covered &= producers.size() == graph.producers.size && batteries.size() == graph.batteries.size
            && consumers.size() == graph.consumers.size;
        covered &= members.size() == graph.all.size && new HashSet<>(members).size() == members.size();
        double peak = 0;
        for (int i = 0; i < members.size(); i++) {
            Building member = members.get(i);
            // 按 PowerGraph.add 的分类逐一对账，移除后不应有缺项、重复项或额外项。
            Block block = member.block;
            boolean battery = block.outputsPower && block.consumesPower && block.consPower != null && block.consPower.buffered;
            Integer consumerIndex = consumers.remove(member);
            covered &= batteries.remove(member) == battery;
            covered &= producers.remove(member) == (block.outputsPower && !battery);
            covered &= (consumerIndex != null) == (block.consumesPower && block.consPower != null && !battery);
            double load = peakLoad(member, consumerIndex != null);
            peak += load;
            if (i < returnedCount) coordinates.add(memberValue(member, load, consumerIndex));
        }
        covered &= producers.isEmpty() && batteries.isEmpty() && consumers.isEmpty();

        // PowerGraph 已逐台乘 Building.delta() = Time.delta × timeScale。
        // 仅消去模拟帧步长，保留各台倍率。getLastPowerProduced 可能包含蓄电池放电。
        float delta = Time.delta;
        float produced = producers.isEmpty() ? graph.getPowerProduced() : Float.NaN;
        float needed = validRequests ? graph.getPowerNeeded() : Float.NaN;
        double producedPerSecond = perSecond(produced, delta);
        double neededPerSecond = perSecond(needed, delta);
        Jval frame = JsonUtil.obj();
        frame.put("unit", "power/frame");
        frame.put("deltaTicks", finite(delta));
        frame.put("produced", finite(produced));
        frame.put("needed", finite(needed));
        Jval value = JsonUtil.obj();
        value.put("graphId", graph.getID());
        value.put("powerFrame", frame);
        value.put("powerUnit", "power/s");
        value.put("powerProducedPerSec", finite(producedPerSecond));
        value.put("powerNeededPerSec", finite(neededPerSecond));
        value.put("powerNetPerSec", finite(producedPerSecond - neededPerSecond));
        value.put("peakPowerNeededPerSec", covered ? finite(peak) : Jval.NULL);
        value.put("topologyVerified", covered && returnedCount == members.size() && connected(graph, members, connections));
        value.put("batteryStored", batteries.isEmpty() ? finite(graph.getBatteryStored()) : Jval.NULL);
        value.put("batteryCapacity", batteries.isEmpty() ? finite(graph.getTotalBatteryCapacity()) : Jval.NULL);
        value.put("satisfaction", finite(graph.getSatisfaction()));
        value.put("allCount", graph.all.size);
        value.put("producerCount", graph.producers.size);
        value.put("consumerCount", graph.consumers.size);
        value.put("batteryCount", graph.batteries.size);
        value.put("coordinateCount", graph.all.size);
        value.put("coordinatesTruncated", graph.all.size > coordinateLimit);
        value.put("coordinates", coordinates);
        return value;
    }

    private static Jval finite(double value) {
        return Double.isFinite(value) ? Jval.valueOf(value) : Jval.NULL;
    }

    private static double perSecond(float amount, float delta) {
        return amount >= 0 && delta > 0 && Float.isFinite(delta) ? amount * 60d / delta : Double.NaN;
    }

    /** 停机或缺料时仍预留峰值。动态负荷和未知消费类型不以当前请求或零值代填。 */
    private static double peakLoad(Building building, boolean consumer) {
        Block block = building.block;
        ConsumePower power = block.consPower;
        if (!consumer) {
            if (!block.consumesPower || (block.outputsPower && power != null && power.buffered)) return 0;
            return Double.NaN;
        }
        if (!fixedUsage(power) || !(power.usage >= 0) || !(building.timeScale() > 0)) return Double.NaN;
        return power.usage * 60d * building.timeScale();
    }

    private static boolean fixedUsage(ConsumePower power) {
        return power != null && !power.buffered
            && (power.getClass() == ConsumePower.class || power.getClass() == ConsumePowerCondition.class);
    }

    private static Jval profile(Block block, int linksUsed) {
        Jval value = JsonUtil.obj();
        value.put("block", block.name);
        value.put("size", block.size);
        value.put("connectedPower", block.connectedPower);
        value.put("insulated", block.insulated);
        value.put("consumesPower", block.consumesPower);
        value.put("outputsPower", block.outputsPower);
        value.put("conductivePower", block.conductivePower);
        if (block instanceof PowerNode node) {
            Jval limits = JsonUtil.obj();
            limits.put("laserRange", finite(node.laserRange));
            limits.put("maxNodes", node.maxNodes);
            limits.put("linksUsed", linksUsed);
            limits.put("sameBlockConnection", node.sameBlockConnection);
            limits.put("autolink", node.autolink);
            value.put("node", limits);
        } else {
            value.put("node", Jval.NULL);
        }
        if (block == Blocks.combustionGenerator && block instanceof ConsumeGenerator generator
            && generator.filterItem instanceof ConsumeItemFlammable fuel && fuel.filter.get(Items.coal)) {
            value.put("coalEfficiency", finite(fuel.itemEfficiencyMultiplier(Items.coal)));
        }
        if (fixedUsage(block.consPower)) {
            value.put("powerUsagePerTick", finite(block.consPower.usage));
        }
        return value;
    }

    private static Jval memberValue(Building building, double load, Integer consumerIndex) {
        Jval value = profile(building.block, building.power == null ? 0 : building.power.links.size);
        value.put("x", building.tileX());
        value.put("y", building.tileY());
        value.put("buildingId", building.id);
        value.put("insulated", building.isInsulated());
        value.put("enabled", building.enabled);
        value.put("buildingDelta", finite(building.delta()));
        value.put("timeScale", finite(building.timeScale()));
        // 坐标仍按原接口稳定排序；另存引擎真正的单精度累加顺序。
        value.put("consumerIndex", consumerIndex == null ? Jval.NULL : Jval.valueOf(consumerIndex));
        value.put("powerStatus", building.power == null ? Jval.NULL : finite(building.power.status));
        value.put("peakPowerNeededPerSec", finite(load));
        if (building instanceof GeneratorBuild generator) {
            value.put("productionEfficiency", finite(generator.productionEfficiency));
            value.put("powerProducedPerSec", finite(perSecond(generator.getPowerProduction() * generator.delta(), Time.delta)));
            if (building.block == Blocks.combustionGenerator) {
                value.put("generateTime", finite(generator.generateTime));
                if (building.items != null) {
                    int coal = building.items.get(Items.coal);
                    value.put("coalStored", coal);
                    value.put("otherFuelStored", building.items.total() - coal);
                }
            }
        }
        return value;
    }

    /** 图 ID 不能替代连通性。检查双向邻接、丢失的链接和节点的实际激光限制。 */
    private static boolean connected(PowerGraph graph, List<Building> members, Map<Building, Set<Building>> adjacency) {
        if (members.isEmpty() || Vars.world == null) return false;
        Set<Building> remaining = new HashSet<>(members);
        if (remaining.size() != members.size()) return false;
        ArrayDeque<Building> queue = new ArrayDeque<>();
        queue.add(members.get(0));
        remaining.remove(members.get(0));
        int visited = 0;
        while (!queue.isEmpty()) {
            Building building = queue.remove();
            visited++;
            Set<Building> neighbors = adjacency.get(building);
            if (graphOf(building) != graph || neighbors == null
                || Vars.world.build(building.tileX(), building.tileY()) != building) return false;
            int links = building.power.links.size;
            if (building.block instanceof PowerNode node && links > node.maxNodes) return false;
            for (Building neighbor : neighbors) {
                if (graphOf(neighbor) != graph || !adjacency.getOrDefault(neighbor, Set.of()).contains(building)) return false;
                if (building.power.links.contains(neighbor.pos())) {
                    links--;
                    if (!neighbor.power.links.contains(building.pos())) return false;
                    if (building.block instanceof PowerNode node) {
                        if (!node.linkValid(building, neighbor) || PowerNode.insulated(building, neighbor)) return false;
                    } else if (!(neighbor.block instanceof PowerNode)) {
                        return false;
                    }
                }
                if (remaining.remove(neighbor)) queue.add(neighbor);
            }
            if (links != 0) return false;
        }
        return remaining.isEmpty() && visited == members.size();
    }

    private static Jval splitValues(Seq<Building> buildings, Team team, Map<Building, Set<Building>> adjacency,
                                    int coordinateLimit) {
        List<Split> splits = new ArrayList<>();
        Set<String> seenPairs = new HashSet<>();
        Seq<Building> connections = new Seq<>();

        for (Building building : buildings) {
            if (building == null || building.team != team || graphOf(building) == null) continue;

            connections.clear();
            Seq<Building> connectedBuildings = building.getPowerConnections(connections);
            if (connectedBuildings == null) continue;
            // 旧的摘要调用方传 0，不为不返回的拓扑保留全图邻接表。
            Set<Building> neighbors = graphOf(building).all.size <= coordinateLimit ? new HashSet<>() : null;
            if (neighbors != null) adjacency.put(building, neighbors);

            for (Building connected : connectedBuildings) {
                if (connected == null || connected == building || connected.team != team) continue;
                if (neighbors != null) neighbors.add(connected);
                PowerGraph firstGraph = graphOf(building);
                PowerGraph secondGraph = graphOf(connected);
                if (secondGraph == null || firstGraph.getID() == secondGraph.getID()) continue;

                Building first = building;
                Building second = connected;
                if (BUILDING_ORDER.compare(first, second) > 0) {
                    first = connected;
                    second = building;
                }

                String pairKey = coordinateKey(first) + "|" + coordinateKey(second);
                if (seenPairs.add(pairKey)) {
                    splits.add(new Split(first, second, graphOf(first).getID(), graphOf(second).getID()));
                }
            }
        }

        splits.sort(Comparator
            .comparing((Split split) -> split.first(), BUILDING_ORDER)
            .thenComparing(Split::second, BUILDING_ORDER));

        Jval values = JsonUtil.arr();
        for (Split split : splits) {
            Jval value = JsonUtil.obj();
            value.put("endpointA", endpointValue(split.first(), split.firstGraphId()));
            value.put("endpointB", endpointValue(split.second(), split.secondGraphId()));
            values.add(value);
        }
        return values;
    }

    private static Jval buildingValue(Building building) {
        Jval value = JsonUtil.obj();
        value.put("x", building.tileX());
        value.put("y", building.tileY());
        value.put("block", blockName(building));
        return value;
    }

    private static Jval endpointValue(Building building, int graphId) {
        Jval value = buildingValue(building);
        value.put("graphId", graphId);
        return value;
    }

    private static PowerGraph graphOf(Building building) {
        return building == null || building.power == null ? null : building.power.graph;
    }

    private static String blockName(Building building) {
        return building.block == null ? "" : building.block.name;
    }

    private static String coordinateKey(Building building) {
        return building.tileX() + ":" + building.tileY();
    }

    private record Split(Building first, Building second, int firstGraphId, int secondGraphId) {}
}

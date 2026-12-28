package mindustrymcp;

import arc.struct.Seq;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.world.blocks.power.PowerGraph;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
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
        List<Building> unconnected = new ArrayList<>();
        for (Building building : buildings) {
            if (building == null || building.team != team || building.block == null || !building.block.hasPower) {
                continue;
            }

            if (building.power == null || building.power.graph == null) {
                unconnected.add(building);
            } else {
                PowerGraph graph = building.power.graph;
                graphs.putIfAbsent(graph.getID(), graph);
            }
        }

        unconnected.sort(BUILDING_ORDER);
        Jval networks = JsonUtil.arr();
        for (PowerGraph graph : graphs.values()) {
            networks.add(networkValue(graph, coordinateLimit));
        }

        Jval unconnectedValues = JsonUtil.arr();
        for (Building building : unconnected) {
            unconnectedValues.add(buildingValue(building));
        }

        Jval splits = splitValues(buildings, team);
        Jval result = JsonUtil.obj();
        result.put("team", team.name);
        result.put("graphCount", graphs.size());
        result.put("powerNetworks", networks);
        result.put("unconnectedPowerBuildings", unconnectedValues);
        result.put("suspectedSplits", splits);
        return result;
    }

    private static Jval networkValue(PowerGraph graph, int coordinateLimit) {
        List<Building> members = new ArrayList<>();
        for (Building building : graph.all) {
            if (building != null) members.add(building);
        }
        members.sort(BUILDING_ORDER);

        Jval coordinates = JsonUtil.arr();
        int returnedCount = Math.min(members.size(), coordinateLimit);
        for (int i = 0; i < returnedCount; i++) {
            coordinates.add(buildingValue(members.get(i)));
        }

        float producedPerSecond = graph.getPowerProduced() * 60f;
        float neededPerSecond = graph.getPowerNeeded() * 60f;
        Jval value = JsonUtil.obj();
        value.put("graphId", graph.getID());
        value.put("powerProducedPerSec", producedPerSecond);
        value.put("powerNeededPerSec", neededPerSecond);
        value.put("powerNetPerSec", producedPerSecond - neededPerSecond);
        value.put("batteryStored", graph.getBatteryStored());
        value.put("batteryCapacity", graph.getTotalBatteryCapacity());
        value.put("satisfaction", graph.getSatisfaction());
        value.put("allCount", graph.all.size);
        value.put("producerCount", graph.producers.size);
        value.put("consumerCount", graph.consumers.size);
        value.put("batteryCount", graph.batteries.size);
        value.put("coordinateCount", graph.all.size);
        value.put("coordinatesTruncated", graph.all.size > coordinateLimit);
        value.put("coordinates", coordinates);
        return value;
    }

    private static Jval splitValues(Seq<Building> buildings, Team team) {
        List<Split> splits = new ArrayList<>();
        Set<String> seenPairs = new HashSet<>();
        Seq<Building> connections = new Seq<>();

        for (Building building : buildings) {
            if (building == null || building.team != team || graphOf(building) == null) continue;

            connections.clear();
            Seq<Building> connectedBuildings = building.getPowerConnections(connections);
            if (connectedBuildings == null) continue;

            for (Building connected : connectedBuildings) {
                if (connected == null || connected == building || connected.team != team) continue;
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

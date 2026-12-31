package mindustrymcp;

import arc.Core;
import arc.mock.MockApplication;
import arc.mock.MockFiles;
import arc.mock.MockGraphics;
import arc.mock.MockSettings;
import arc.util.Time;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.core.ContentLoader;
import mindustry.core.GameState;
import mindustry.core.World;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.world.Block;
import mindustry.world.Tile;
import mindustry.world.Tiles;
import mindustry.world.blocks.power.PowerGenerator.GeneratorBuild;
import mindustry.world.blocks.power.PowerGraph;
import mindustry.world.blocks.power.PowerNode;
import mindustry.world.consumers.ConsumePowerDynamic;

/** 独立 JVM 的官方内容和内存电网，不装载地图、设置、存档或游戏循环。 */
public final class IndustrialPowerSelfCheck {
    private static final Team team = Team.sharded;
    private static int checks;

    public static void main(String[] args) {
        Core.app = new MockApplication();
        Core.files = new MockFiles();
        Core.settings = new MockSettings();
        Core.graphics = new MockGraphics();
        Vars.headless = true;
        Vars.content = new ContentLoader();
        Vars.state = new GameState();
        Vars.content.createBaseContent();
        Vars.content.init();
        Vars.world = new World();
        if (args.length == 1 && (args[0].equals("--sample") || args[0].equals("--fractional-sample"))) {
            if (args[0].equals("--sample")) linkedFactory();
            else fractionalFactory();
            System.out.println(JsonUtil.stringifyCompact(PowerNetworkInspector.inspect(team)));
            return;
        }
        checkUnits();
        checkFactory();
        checkIsolation();
        checkCapacityAndCoverage();
        checkFractionalFrame();
        System.out.println("INDUSTRIAL_POWER_SELF_CHECK_OK assertions=" + checks);
    }

    private static PowerGraph freshGraph() {
        team.data().buildings.clear();
        Vars.world.tiles = new Tiles(40, 24);
        Vars.world.tiles.fill();
        Vars.state.tick = 20;
        Time.delta = 1;
        return new PowerGraph(false);
    }

    private static void checkUnits() {
        PowerGraph graph = freshGraph();
        GeneratorBuild generator = (GeneratorBuild) add(graph, Blocks.combustionGenerator, 4, 5);
        generator.productionEfficiency = 1f;
        Building smelter = add(graph, Blocks.siliconSmelter, 5, 5);
        smelter.shouldConsumePower = true;
        generator.proximity.add(smelter);
        smelter.proximity.add(generator);

        for (int fps : new int[]{60, 30, 20, 120, 47}) {
            Time.delta = 60f / fps;
            graph.update();
            Jval net = network(graph);
            System.out.printf("fps=%d delta=%s buildingDelta=%s raw=%s/%s power/s=%s/%s%n", fps,
                Time.delta, smelter.delta(), graph.getPowerProduced(), graph.getPowerNeeded(),
                net.get("powerProducedPerSec"), net.get("powerNeededPerSec"));
            equal(smelter.delta(), Time.delta, "原生建筑帧步长");
            equal(graph.getPowerProduced(), Time.delta, "帧发电");
            equal(graph.getPowerNeeded(), Time.delta * 0.5, "帧需求");
            equal(net.get("powerProducedPerSec").asDouble(), 60, "每游戏秒发电");
            equal(net.get("powerNeededPerSec").asDouble(), 30, "每游戏秒需求");
            equal(net.get("powerNetPerSec").asDouble(), 30, "每游戏秒净功率");
            check(net.get("topologyVerified").asBool(), "相邻的机组和硅炉实际连通");
            check(net.get("powerUnit").asString().equals("power/s"), "功率单位");
            Jval frame = net.get("powerFrame");
            check(frame.get("unit").asString().equals("power/frame"), "原始电量单位");
            equal(frame.get("deltaTicks").asDouble(), Time.delta, "保留模拟帧步长");
            equal(frame.get("produced").asDouble(), graph.getPowerProduced(), "保留帧发电");
            equal(frame.get("needed").asDouble(), graph.getPowerNeeded(), "保留帧需求");
            equal(net.get("peakPowerNeededPerSec").asDouble(), 30, "峰值不受帧步长影响");
        }
        Time.delta = 3;
        smelter.applyBoost(1.5f, 30);
        generator.applyBoost(2, 30);
        generator.productionEfficiency = 0.5f;
        graph.update();
        equal(smelter.delta(), 4.5, "硅炉独立倍率");
        equal(generator.delta(), 6, "发电机独立倍率");
        equal(network(graph).get("powerProducedPerSec").asDouble(), 60, "只应用一次发电倍率与效率");
        equal(network(graph).get("powerNeededPerSec").asDouble(), 45, "保留耗电倍率");
        smelter.shouldConsumePower = false;
        equal(network(graph).get("powerNeededPerSec").asDouble(), 0, "停机时无即时请求");
        equal(network(graph).get("peakPowerNeededPerSec").asDouble(), 45, "停机仍预留满载");
        for (float invalid : new float[]{0, -1, Float.NaN, Float.POSITIVE_INFINITY}) {
            Time.delta = invalid;
            Jval value = network(graph);
            check(value.get("powerProducedPerSec").isNull() && value.get("powerNeededPerSec").isNull()
                && value.get("powerNetPerSec").isNull(), "无效帧不得换算为已知功率");
            String wire = JsonUtil.stringifyCompact(value);
            check(!wire.contains("NaN") && !wire.contains("Infinity"), "非有限值不进入 JSON");
        }
        Time.delta = 1;
        Block dynamic = new Block("industrial-test-dynamic");
        dynamic.hasPower = dynamic.consumesPower = true;
        dynamic.consPower = new ConsumePowerDynamic(ignored -> 0.25f);
        smelter.block = dynamic;
        smelter.shouldConsumePower = true;
        equal(network(graph).get("powerNeededPerSec").asDouble(), 22.5, "动态用电当前值");
        check(network(graph).get("peakPowerNeededPerSec").isNull(), "动态用电无可证峰值");
    }

    private static void link(Building first, Building second) {
        first.power.links.add(second.pos());
        second.power.links.add(first.pos());
    }

    /** 两个独立的原生发电实例、一个硅炉及一个当前停机的旧负荷。 */
    private static PowerGraph linkedFactory() {
        PowerGraph graph = freshGraph();
        Time.delta = 3;
        Building node = add(graph, Blocks.powerNode, 10, 10);
        for (int x : new int[]{4, 15}) {
            GeneratorBuild engine = (GeneratorBuild) add(graph, Blocks.combustionGenerator, x, 10);
            engine.productionEfficiency = 1;
            engine.generateTime = 0.5f;
            link(node, engine);
        }
        Building furnace = add(graph, Blocks.siliconSmelter, 10, 15);
        furnace.shouldConsumePower = true;
        link(node, furnace);
        Building old = add(graph, Blocks.siliconSmelter, 10, 5);
        old.shouldConsumePower = false;
        link(node, old);
        graph.update();
        return graph;
    }

    private static void checkFactory() {
        PowerGraph graph = linkedFactory();
        Jval value = network(graph);
        check(value.get("topologyVerified").asBool(), "双机与新旧负载应连通");
        equal(value.get("powerProducedPerSec").asDouble(), 120, "双机供电");
        equal(value.get("powerNeededPerSec").asDouble(), 30, "旧负载待机");
        equal(value.get("peakPowerNeededPerSec").asDouble(), 60, "新旧峰值合计");
        equal(value.get("satisfaction").asDouble(), 1, "同网满足率");
        Building node = Vars.world.build(10, 10);
        Building furnace = Vars.world.build(10, 15);
        check(((PowerNode) node.block).linkValid(node, furnace), "原生节点距离合法");
        equal(value.get("coordinates").asArray().size, 5, "全部成员");
        equal(member(value, node).get("node").get("linksUsed").asInt(), 4, "节点已有连接数");
        Jval partial = PowerNetworkInspector.inspect(team, 1).get("powerNetworks").asArray().first();
        check(partial.get("coordinatesTruncated").asBool() && partial.get("coordinates").asArray().size == 1,
            "保留旧成员截断语义");
        equal(partial.get("peakPowerNeededPerSec").asDouble(), 60, "截断不漏算峰值");
        furnace.power.status = 0.9f;
        Jval wire = JsonUtil.parse(JsonUtil.stringifyCompact(network(graph)));
        equal(member(wire, furnace).get("powerStatus").asDouble(), (double) 0.9f, "原生欠压临界值无损回读");
        GeneratorBuild engine = (GeneratorBuild) Vars.world.build(4, 10);
        engine.productionEfficiency = 0;
        engine.generateTime = 0;
        equal(network(graph).get("powerProducedPerSec").asDouble(), 60, "停转机组不按额定计");
        Building wall = add(new PowerGraph(false), Blocks.plastaniumWall, 10, 13);
        check(PowerNode.insulated(node, furnace), "官方绝缘墙遮挡激光");
        check(!network(graph).get("topologyVerified").asBool(), "遇遮挡不可只信图 ID");
        wall.tile.build = null;
        check(network(graph).get("topologyVerified").asBool(), "移除夹具遮挡后连通");
        furnace.power.links.clear();
        check(!network(graph).get("topologyVerified").asBool(), "非双向连接");
        node.power.links.removeValue(furnace.pos());
        check(!network(graph).get("topologyVerified").asBool(), "同一图 ID 内的实际孤点");
    }

    private static void checkIsolation() {
        PowerGraph graph = freshGraph();
        Building node = add(graph, Blocks.powerNode, 4, 4);
        Building remote = add(graph, Blocks.siliconSmelter, 16, 4);
        link(node, remote);
        check(!((PowerNode) node.block).linkValid(node, remote), "原生超距");
        check(!network(graph).get("topologyVerified").asBool(), "超距边无效");
        graph = freshGraph();
        Building generator = add(graph, Blocks.combustionGenerator, 4, 5);
        PowerGraph isolated = new PowerGraph(false);
        Building furnace = add(isolated, Blocks.siliconSmelter, 5, 5);
        furnace.shouldConsumePower = true;
        isolated.update();
        equal(network(isolated).get("satisfaction").asDouble(), 0, "独立负载网缺电");
        generator.proximity.add(furnace);
        furnace.proximity.add(generator);
        Jval split = PowerNetworkInspector.inspect(team);
        equal(split.get("graphCount").asInt(), 2, "分网不混算");
        equal(split.get("suspectedSplits").asArray().size, 1, "双向分裂只报一次");
        check(!network(graph).get("topologyVerified").asBool(), "分裂不放行");
        furnace.power.graph = null;
        equal(PowerNetworkInspector.inspect(team).get("unconnectedPowerBuildings").asArray().size, 1, "保留孤立建筑");
    }

    private static void checkCapacityAndCoverage() {
        PowerGraph graph = freshGraph();
        Building center = add(graph, Blocks.powerNode, 10, 10);
        int slots = ((PowerNode) center.block).maxNodes;
        for (int i = 0; i < slots; i++) {
            Building leaf = add(graph, Blocks.powerNode, 6 + 2 * (i % 5), i < 5 ? 8 : 12);
            link(center, leaf);
        }
        check(network(graph).get("topologyVerified").asBool(), "原生恰好满连接的已有网络仍有效");
        Building extra = add(graph, Blocks.powerNode, 10, 14);
        check(!((PowerNode) extra.block).linkValid(extra, center), "原生拒绝对满节点新增连接");
        link(center, extra);
        check(!network(graph).get("topologyVerified").asBool(), "伪造超出槽位的边不放行");

        graph = freshGraph();
        Building furnace = add(graph, Blocks.siliconSmelter, 10, 10);
        furnace.shouldConsumePower = true;
        Building battery = add(graph, Blocks.battery, 9, 10);
        battery.power.status = 0.5f;
        furnace.proximity.add(battery);
        battery.proximity.add(furnace);
        graph.update();
        Jval net = network(graph);
        equal(net.get("satisfaction").asDouble(), 1, "原生满足率保留电池放电");
        equal(net.get("powerProducedPerSec").asDouble(), 0, "放电不算稳定发电");
        equal(net.get("peakPowerNeededPerSec").asDouble(), 30, "电池不作为固定负载");
        check(graph.getLastPowerProduced() > graph.getPowerProduced(), "原生末帧读数包含电池");

        // 模拟正在重组的图。即使旧炉停机且暂时不在 all 中，也不能证明零旧负荷。
        Building old = add(graph, Blocks.siliconSmelter, 16, 10);
        old.shouldConsumePower = false;
        graph.all.remove(old, true);
        Jval incomplete = network(graph);
        check(!incomplete.get("topologyVerified").asBool(), "漏掉同图待机成员不能证实拓扑");
        check(incomplete.get("peakPowerNeededPerSec").isNull(), "旧负载名册不一致时峰值未知");
        graph = linkedFactory();
        graph.producers.pop();
        check(!network(graph).get("topologyVerified").asBool(), "机组在图内但未参与原生发电");
    }

    private static PowerGraph fractionalFactory() {
        PowerGraph graph = linkedFactory();
        Time.delta = 60f / 47;
        Vars.world.build(10, 5).shouldConsumePower = true;
        Building third = add(graph, Blocks.siliconSmelter, 6, 14);
        third.shouldConsumePower = true;
        link(Vars.world.build(10, 10), third);
        graph.update();
        return graph;
    }

    private static void checkFractionalFrame() {
        PowerGraph graph = fractionalFactory();
        Jval wire = JsonUtil.parse(JsonUtil.stringifyCompact(network(graph)));
        double raw = wire.get("powerFrame").get("needed").asDouble();
        equal(raw, graph.getPowerNeeded(), "三炉原始帧电量透传");
        equal(wire.get("peakPowerNeededPerSec").asDouble(), 90, "三炉静态峰值");
        check(wire.get("powerNeededPerSec").asDouble() > 90, "原生单精度逐项累加存在上舍入");
        float total = 0;
        for (int i = 0; i < graph.consumers.size; i++) {
            Jval value = member(wire, graph.consumers.get(i));
            equal(value.get("consumerIndex").asInt(), i, "消费顺序不随坐标排序改变");
            total += value.get("powerUsagePerTick").asFloat() * value.get("buildingDelta").asFloat();
        }
        equal(total, raw, "按原生顺序复算无偏差");
    }

    private static Jval member(Jval net, Building target) {
        for (Jval value : net.get("coordinates").asArray()) {
            if (value.get("buildingId").asInt() == target.id) return value;
        }
        throw new AssertionError("没有找到成员 " + target.id);
    }

    private static Building add(PowerGraph graph, Block block, int x, int y) {
        Building building = block.newBuilding().create(block, team);
        Tile tile = Vars.world.tile(x, y);
        tile.updateBlockReference(block);
        tile.build = building;
        building.tile = tile;
        building.set(tile.drawx(), tile.drawy());
        graph.add(building);
        team.data().buildings.add(building);
        return building;
    }

    private static Jval network(PowerGraph graph) {
        for (Jval value : PowerNetworkInspector.inspect(team).get("powerNetworks").asArray()) {
            if (value.get("graphId").asInt() == graph.getID()) return value;
        }
        throw new AssertionError("没有找到电网 " + graph.getID());
    }

    private static void equal(double actual, double expected, String label) {
        check(actual == expected, label + " expected=" + expected + " actual=" + actual);
    }

    private static void check(boolean valid, String label) {
        if (!valid) throw new AssertionError(label);
        checks++;
    }
}

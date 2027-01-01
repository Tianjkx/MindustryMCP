package mindustrymcp;

import arc.Core;
import arc.mock.MockApplication;
import arc.mock.MockAudio;
import arc.mock.MockFiles;
import arc.mock.MockGraphics;
import arc.mock.MockSettings;
import arc.util.I18NBundle;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.core.ContentLoader;
import mindustry.core.GameState;
import mindustry.core.Platform;
import mindustry.core.World;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.Groups;
import mindustry.world.Block;
import mindustry.world.Tile;
import mindustry.world.Tiles;
import mindustry.world.blocks.storage.CoreBlock;
import mindustry.world.modules.ItemModule;

/** 仅在内存中装载官方内容和合成格子。无游戏循环、服务器、存档或网络连接。 */
public final class IndustrialSnapshotSelfCheck {
    private static final String GET = "l2_planning.get_industrial_snapshot";
    private static final String CHECK = "l2_planning.check_industrial_placements";
    static final BridgeDispatcher bridge = new BridgeDispatcher(false, 5000);
    private static final Team team = Team.sharded;
    static CoreBlock.CoreBuild core;
    private static int checks;

    private IndustrialSnapshotSelfCheck() {}

    static void initialize(int width, int height, int cx, int cy) {
        initialize(width, height, cx, cy, false);
    }

    static void initialize(int width, int height, int cx, int cy, boolean foundation) {
        Core.app = new MockApplication();
        Core.files = new MockFiles();
        Core.settings = new MockSettings();
        Core.graphics = new MockGraphics();
        Core.audio = new MockAudio();
        Core.bundle = I18NBundle.createEmptyBundle();
        mindustry.core.Version.init();
        Vars.headless = true;
        Vars.platform = new Platform() {};
        // 原生 Block.isStatic 以 CacheLayer.walls 身份判断。未初始化时 null == null 会把空气当成墙。
        mindustry.graphics.CacheLayer.init();
        Vars.content = new ContentLoader();
        Vars.state = new GameState();
        Vars.content.createBaseContent();
        Vars.content.init();
        Groups.init();
        Groups.resize(0, 0, width * Vars.tilesize, height * Vars.tilesize);
        Vars.world = new World();
        Vars.world.tiles = new Tiles(width, height);
        for (int x = 0; x < width; x++) {
            for (int y = 0; y < height; y++) Vars.world.tiles.set(x, y, new Cell(x, y));
        }
        Vars.state.rules.defaultTeam = team;
        Vars.state.set(GameState.State.playing);
        Vars.state.tick = 80;
        core = (CoreBlock.CoreBuild) building(foundation ? Blocks.coreFoundation : Blocks.coreShard, cx, cy);
        core.health = core.maxHealth = core.block.health;
        core.storageCapacity = 4000;
        for (var item : Vars.content.items()) core.items.set(item, 900);
        team.data().cores.add(core);
        KnowledgeHandlers.registerAll(bridge);
        PlanningHandlers.registerAll(bridge);
        bridge.updateSessionSnapshot();
    }

    public static void main(String[] args) {
        initialize(16, 12, 12, 5);
        for (int x = 2; x <= 3; x++) {
            for (int y = 5; y <= 6; y++) Vars.world.tile(x, y).setOverlayQuiet(x == 2 ? Blocks.oreCopper : Blocks.oreLead);
        }
        Jval snapshot = call(GET, request());
        check(!snapshot.get("drillSites").asArray().isEmpty(), "原生可采的混矿区没有钻位");
        if (args.length == 1 && args[0].equals("--wire")) {
            Jval replies = JsonUtil.arr();
            for (String name : new String[]{"item:graphite", "item:silicon", "power:electricity"}) {
                Jval query = JsonUtil.obj().put("name", name).put("planet", "serpulo").put("maxDepth", 0);
                replies.add(bridge.dispatch(Jval.valueOf(1), "get_production_chain", query));
            }
            replies.add(bridge.dispatch(Jval.valueOf(1), GET, request()));
            Jval lead = bridge.dispatch(Jval.valueOf(2), GET, only("lead"));
            Jval params = line(lead.get("result"), false);
            Jval preflight = bridge.dispatch(Jval.valueOf(3), CHECK, params);
            siliconTerrain();
            Jval silicon = bridge.dispatch(Jval.valueOf(4), GET, siliconRequest());
            Jval feed = siliconLine(silicon.get("result"), 2, false);
            System.out.println(JsonUtil.stringifyCompact(JsonUtil.obj().put("request", request()).put("replies", replies)
                .put("lead", lead).put("layout", layout(params)).put("preflight", preflight)
                .put("siliconRequest", siliconRequest()).put("silicon", silicon).put("siliconLayout", layout(feed))
                .put("siliconPreflight", bridge.dispatch(Jval.valueOf(5), CHECK, feed))
                .put("mining", IndustrialMiningSnapshotSelfCheck.smallWire(siliconRequest(), layout(feed)))));
            return;
        }
        check(snapshot.getString("status").equals("CURRENT"), "原生快照未完成");
        check(snapshot.get("readOnly").asBool() && !snapshot.get("modifiesWorld").asBool(), "快照必须只读");
        check(bridge.listMethods().contains(CHECK), "未注册原生预检");
        checkJointBounds();
        System.out.println("PASS BRG06-BOUNDS");
        checkReadOnly(snapshot);
        checkPreflight();
        checkSilicon();
        System.out.println("PASS BRG06-INDUSTRIAL");
        System.out.println("IndustrialSnapshotSelfCheck OK assertions=" + checks);
    }

    private static void checkJointBounds() {
        String method = "l2_planning.freeze_joint_mining_snapshot";
        Jval params = request().put("products", JsonUtil.arr().add("item:copper").add("item:lead"))
            .put("seeds", JsonUtil.arr().add(PlanningHandlers.coordinate(2, 5).put("resourceId", "item:copper"))
                .add(PlanningHandlers.coordinate(3, 5).put("resourceId", "item:lead")));
        Jval duplicate = only("copper").put("mode", "multi_cluster_v1").put("seeds", JsonUtil.arr()
            .add(PlanningHandlers.coordinate(2, 5).put("resourceId", "item:copper"))
            .add(PlanningHandlers.coordinate(2, 6).put("resourceId", "item:copper")));
        rejected(method, duplicate, "DUPLICATE_CLUSTER");
        duplicate.get("seeds").asArray().get(1).put("x", 3);
        rejected(method, duplicate, "ORE_MISMATCH");
        rejected(method, params.put("mode", "multi_cluster_v1"), "INVALID_PARAMS");
        params.remove("mode");
        duplicate.get("seeds").asArray().remove(1);
        duplicate.get("bounds").put("x", 2).put("width", 14);
        rejected(method, duplicate, "SCAN_TRUNCATED");
        for (int i = 0; i < 5; i++) duplicate.get("seeds").add(PlanningHandlers.coordinate(i, 5).put("resourceId", "item:copper"));
        rejected(method, duplicate, "INVALID_PARAMS");
        System.out.println("PASS BRG07-SEEDS");
        Jval start = call(method, params);
        Jval header = call("l2_planning.get_joint_mining_manifest", JsonUtil.obj().put("freezeId", start.get("freezeId")));
        Jval facts = JsonUtil.parse(header.getString("manifest")).get("facts");
        check(facts.get("scan").get("scannedCount").asInt() == 4
            && find(facts.get("blockFacts"), "blockId", "bridge-conveyor").get("range").asInt() > 0, "双簇与桥事实");
        params.get("seeds").asArray().get(1).put("x", 2);
        rejected(method, params, "ORE_MISMATCH");
        params.get("seeds").asArray().get(1).put("x", 3);
        params.get("bounds").put("x", 2).put("width", 14);
        rejected(method, params, "SCAN_TRUNCATED");
    }

    private static Jval only(String name) {
        return request().put("products", JsonUtil.arr().add("item:" + name));
    }

    private static Jval layout(Jval params) {
        return JsonUtil.obj().put("placements", params.get("placements")).put("links", params.get("links"));
    }

    static Jval placement(String id, String block, int x, int y) {
        return JsonUtil.obj().put("facilityId", id).put("blockId", block)
            .put("position", PlanningHandlers.coordinate(x, y)).put("rotation", 0);
    }

    static Jval link(String from, String to, String item) {
        return JsonUtil.obj().put("fromFacilityId", from).put("toFacilityId", to).put("resourceId", "item:" + item);
    }

    private static Jval line(Jval snapshot, boolean press) {
        String source = press ? "coal" : "lead", product = press ? "graphite" : "lead";
        Jval placements = JsonUtil.arr().add(placement("drill", "mechanical-drill", 2, 5).put("resourceId", "item:" + source));
        Jval links = JsonUtil.arr();
        String previous = "drill";
        for (int x = 4; x <= 10; x++) {
            if (press && x == 7) continue;
            String id = "slot" + x;
            placements.add(placement(id, press && x == 6 ? "graphite-press" : "conveyor", x, 5));
            links.add(link(previous, id, x <= 6 ? source : product));
            previous = id;
        }
        links.add(link(previous, "core", product));
        return only(product).put("snapshotRef", JsonUtil.parse(JsonUtil.stringifyCompact(snapshot.get("snapshotRef"))))
            .put("sectorId", snapshot.get("sectorId")).put("placements", placements).put("links", links);
    }

    private static Jval find(Jval rows, String key, String value) {
        for (Jval row : rows.asArray()) if (value.equals(row.getString(key))) return row;
        throw new AssertionError("缺少 " + key + "=" + value);
    }

    private static Jval drill(Jval snapshot, int x, int y) {
        for (Jval site : snapshot.get("drillSites").asArray()) {
            if (site.get("x").asInt() == x && site.get("y").asInt() == y && site.getString("drillBlockId").equals("mechanical-drill")) {
                return site;
            }
        }
        throw new AssertionError("缺少机械钻位 " + x + "," + y);
    }

    private static void rejected(String method, Jval params, String reason) {
        Jval reply = bridge.dispatch(Jval.valueOf(2), method, params);
        if (!reply.get("ok").asBool()) {
            check(reason.equals(reply.get("error").getString("code")), "预期 " + reason + " " + reply.get("error"));
            return;
        }
        Jval r = reply.get("result");
        check(!r.getBool("canPlace", true) && r.get("queuedCount").asInt() == 0 && r.get("reasonCodes").asArray()
            .contains(code -> code.asString().equals(reason)), "拒绝原因不符 " + reason + " " + r.get("reasonCodes"));
    }

    private static void accepted(Jval params) {
        Jval result = call(CHECK, params);
        check(result.get("canPlace").asBool() && result.get("reasonCodes").asArray().isEmpty(),
            "原生预检应通过 " + result.get("reasonCodes") + " " + result.get("preflight").get("failureCodes"));
        check(result.get("readOnly").asBool() && !result.get("modifiesWorld").asBool()
            && result.get("queuedCount").asInt() == 0 && result.get("preflight").get("dryRun").asBool(), "预检零写入");
        check(result.get("preflight").get("allValid").asBool() && !result.get("preflight").get("ignoreUnits").asBool()
            && result.get("preflight").get("costCheckSkipped").isNull(), "必须检查原生占位与建材");
    }

    private static void checkReadOnly(Jval snapshot) {
        Jval site = drill(snapshot, 2, 5);
        check(site.getString("resourceId").equals("item:lead"), "同优先级同格数由原生 ID 破同分");
        check(site.get("effectiveOreTiles").asArray().size == 2 && site.get("effectiveOreTiles").asArray()
            .allMatch(p -> p.get("x").asInt() == 3), "混矿不得将铜格记为铅");
        check(site.get("outletTiles").asArray().size == 8, "偶数占地仅含四边相邻出口");
        var generator = (mindustry.world.blocks.power.ConsumeGenerator)Blocks.combustionGenerator;
        check(snapshot.get("fuelEvidence").get("checks").asArray().size == 2, "原版动态检查必须保留两项");
        Jval flame = find(snapshot.get("fuelEvidence").get("checks"), "consumer", "ConsumeItemFlammable");
        Jval explosion = find(snapshot.get("fuelEvidence").get("checks"), "consumer", "ConsumeItemExplode");
        check(flame.get("filterItem").asBool() && flame.get("matchesCoal").asBool() && flame.get("consumed").asInt() == 1,
            "原生煤触发扣料");
        check(!explosion.get("filterItem").asBool() && !explosion.get("matchesCoal").asBool()
            && explosion.get("consumed").asInt() == 0, "爆炸检查不能按第二份耗煤核算");
        check(snapshot.get("coalFuel").get("value").asInt() == 1 && snapshot.get("fuelEvidence")
            .get("itemDurationTicks").asFloat() == generator.itemDuration, "煤耗与燃烧周期");
        check(snapshot.get("generatorPower").get("value").asFloat() == generator.powerProduction
            && snapshot.get("generatorPower").getString("unit").equals("power/tick"), "原生额定值不乘帧或秒系数");
        check(snapshot.get("recipeEvidence").asArray().size == 3, "四项样板需要三份原生配方");
        for (Jval fact : snapshot.get("recipeEvidence").asArray()) {
            Jval nativeRecipe = fact.get("producer");
            Jval query = JsonUtil.obj().put("name", nativeRecipe.get("outputs").asArray().first().getString("resourceId"))
                .put("planet", "serpulo").put("maxDepth", 0);
            Jval chain = call("get_production_chain", query);
            check(chain.get("capabilities").getString("source").equals("vanilla-v8")
                && find(chain.get("producers"), "id", nativeRecipe.getString("id")).toString().equals(nativeRecipe.toString()),
                "必须与实际原版生产链逐项一致");
            check(fact.get("timeScale").asFloat() == 1f && fact.getString("evidenceRef")
                .startsWith(snapshot.get("snapshotRef").getString("snapshotId") + "#"), "倍率与快照来源");
        }
        check(find(snapshot.get("blockFacts"), "blockId", "silicon-smelter").get("receivePorts").asArray()
            .allMatch(p -> p.get("resourceIds").asArray().size == 2), "硅炉接收煤与沙");
        check(snapshot.get("core").get("receivePorts").asArray().size == 12, "核心接收面只取足迹外一圈的四边");
        check(JsonUtil.stringifyCompact(snapshot).equals(JsonUtil.stringifyCompact(call(GET, request()))), "同帧重复读取必须一致");
        check(core.items.get(Items.coal) == 900 && team.data().buildings.size == 1 && team.data().plans.isEmpty(),
            "采样不得消耗核心物品、增加实体或入队");
        Building backward = building(Blocks.conveyor, 10, 5);
        backward.rotation = 2;
        check(call(GET, only("lead")).get("core").get("receivePorts").asArray().size == 11,
            "背向核心的旧带不能充当可用接收面");
        backward.rotation = 0;
        check(call(GET, only("lead")).get("core").get("receivePorts").asArray().size == 12,
            "原位朝向正确的旧带应保留");
        clear(backward);
        Cell outlet = (Cell)Vars.world.tile(4, 5);
        outlet.ground(Blocks.deepwater);
        check(drill(call(GET, only("lead")), 2, 5).get("outletTiles").asArray().size == 7, "深水不可作为普通带出口");
        outlet.ground(Blocks.stone);
        Cell sand = (Cell)Vars.world.tile(1, 4);
        sand.ground(Blocks.sand);
        ((Cell)Vars.world.tile(1, 5)).ground(Blocks.sand);
        ((Cell)Vars.world.tile(2, 4)).ground(Blocks.sand);
        Jval priority = drill(call(GET, only("copper")), 1, 4);
        check(priority.getString("resourceId").equals("item:copper") && priority.get("effectiveOreTiles").asArray().size == 1,
            "原生低优先级沙不能按格数覆盖一格铜");
        sand.ground(Blocks.stone);
        ((Cell)Vars.world.tile(1, 5)).ground(Blocks.stone);
        ((Cell)Vars.world.tile(2, 4)).ground(Blocks.stone);

        var filter = generator.filterItem;
        generator.filterItem = (mindustry.world.consumers.ConsumeItemFilter)generator.consumers[1];
        Jval wrongFilter = call(GET, only("silicon"));
        check(wrongFilter.get("coalFuel").isNull() && !wrongFilter.get("generatorPower").isNull(), "错绑检查仅撤销煤证据");
        generator.filterItem = filter;
        var explosionFilter = ((mindustry.world.consumers.ConsumeItemFilter)generator.consumers[1]).filter;
        ((mindustry.world.consumers.ConsumeItemFilter)generator.consumers[1]).filter = item -> item == Items.coal;
        check(call(GET, only("silicon")).get("coalFuel").isNull(), "第二项意外匹配煤必须撤销证据");
        ((mindustry.world.consumers.ConsumeItemFilter)generator.consumers[1]).filter = explosionFilter;
        generator.itemDurationMultipliers.put(Items.coal, 2f);
        check(call(GET, only("silicon")).get("coalFuel").isNull(), "无法表达的煤周期倍率必须未知");
        generator.itemDurationMultipliers.remove(Items.coal, 1f);
        float rating = generator.powerProduction;
        generator.powerProduction = Float.NaN;
        Jval noPower = call(GET, only("silicon"));
        check(noPower.get("generatorPower").isNull() && !noPower.get("coalFuel").isNull(), "无额定证据不能抹掉已证实煤耗");
        generator.powerProduction = rating;
    }

    private static void checkPreflight() {
        Jval snapshot = call(GET, only("lead"));
        rejected(GET, only("lead").put("bounds", Jval.read("{x:0,y:0,width:4097,height:1}")), "SCAN_TRUNCATED");
        Jval oversized = line(snapshot, false);
        for (String field : new String[]{"placements", "links"}) {
            Jval values = oversized.get(field);
            while (values.asArray().size <= (field.equals("links") ? 1024 : 256)) values.add(values.asArray().first());
            rejected(CHECK, oversized, "INVALID_PARAMS");
            oversized = line(snapshot, false);
        }
        Building crossing = building(Blocks.junction, 6, 5);
        Jval oldCrossing = call(GET, only("lead"));
        check(find(oldCrossing.get("buildings"), "block", "junction").get("bufferedByDirection").asArray().size == 4,
            "原版缓冲区只有前四个方向参与运输");
        clear(crossing);
        check(snapshot.get("coalFuel").isNull() && snapshot.get("generatorPower").isNull()
            && snapshot.get("recipeEvidence").asArray().isEmpty(), "矿线不得捎带无关证据");
        accepted(line(snapshot, false));
        Vars.state.tick++;
        accepted(line(snapshot, false));
        check(call(GET, only("lead")).get("sampledTick").asLong() == (long)Vars.state.tick, "采样须取主线程当前帧");
        Jval rotated = line(snapshot, false);
        rotated.get("placements").asArray().peek().put("rotation", 1);
        rejected(CHECK, rotated, "BELT_DIRECTION_MISMATCH");
        Jval mixed = line(snapshot, false);
        mixed.get("placements").asArray().first().put("resourceId", "item:copper");
        rejected(CHECK, mixed, "ORE_MISMATCH");
        Jval overlap = line(snapshot, false);
        overlap.get("placements").add(placement("extra", "power-node", 3, 5));
        rejected(CHECK, overlap, "INTRA_BLUEPRINT_OVERLAP");
        Jval missing = line(snapshot, false);
        missing.get("links").asArray().remove(0);
        rejected(CHECK, missing, "OUTPUT_MISSING");
        Jval loop = line(snapshot, false);
        for (int i = 0; i < 4; i++) {
            loop.get("placements").add(placement("loop" + i, "conveyor", i == 1 || i == 2 ? 7 : 6, i >= 2 ? 9 : 8)
                .put("rotation", i));
            loop.get("links").add(link("loop" + i, "loop" + ((i + 1) % 4), "lead"));
        }
        rejected(CHECK, loop, "UNBOUND_ROUTE");
        Jval junction = line(snapshot, false);
        junction.get("placements").asArray().get(3).put("blockId", "junction");
        accepted(junction);
        Jval turn = line(snapshot, false);
        turn.get("placements").asArray().get(3).put("blockId", "junction");
        turn.get("placements").asArray().get(4).put("position", PlanningHandlers.coordinate(6, 6));
        rejected(CHECK, turn, "JUNCTION_AXIS_MISMATCH");
        Vars.state.rules.blockLimits.put(Blocks.conveyor, 7);
        accepted(line(call(GET, only("lead")), false));
        team.data().plans.addLast(new mindustry.game.Teams.BlockPlan(7, 8, (short)0, Blocks.conveyor, null));
        rejected(CHECK, line(call(GET, only("lead")), false), "BLOCK_LIMIT_EXCEEDED");
        team.data().plans.removeFirst();
        Vars.state.rules.blockLimits.remove(Blocks.conveyor, 0);
        Jval old = line(snapshot, false);
        old.get("snapshotRef").put("status", "STALE");
        rejected(CHECK, old, "SNAPSHOT_EXPIRED");
        Jval forged = line(snapshot, false);
        forged.get("snapshotRef").put("snapshotId", "unbound");
        rejected(CHECK, forged, "SNAPSHOT_EXPIRED");
        rejected(CHECK, line(snapshot, false).put("sectorId", 5), "SNAPSHOT_EXPIRED");
        rejected(CHECK, line(snapshot, false).put("ignoreUnits", true), "INVALID_PARAMS");
        var plan = new mindustry.game.Teams.BlockPlan(4, 5, (short)0, Blocks.conveyor, null);
        team.data().plans.addLast(plan);
        rejected(CHECK, line(snapshot, false), "STALE");
        rejected(CHECK, line(call(GET, only("lead")), false), "BUILD_QUEUE_CONFLICT");
        check(team.data().plans.size == 1 && team.data().plans.first() == plan, "已排队项必须原样保留");
        team.data().plans.removeFirst();
        Jval invalid = line(snapshot, false);
        invalid.get("placements").asArray().first().get("position").put("x", 2.5);
        rejected(CHECK, invalid, "INVALID_PARAMS");
        rejected(GET, only("lead").put("core", PlanningHandlers.coordinate(13, 5)), "CORE_OWNERSHIP_UNKNOWN");
        rejected(GET, only("lead").put("bounds", Jval.read("{x:0,y:0,width:17,height:12}")), "SCAN_TRUNCATED");
        rejected(GET, only("lead").put("seed", PlanningHandlers.coordinate(2, 5).put("resourceId", "item:lead")), "ORE_MISMATCH");
        rejected(GET, only("lead").put("seed", PlanningHandlers.coordinate(3, 5).put("resourceId", "item:lead"))
            .put("maxScanTiles", 1), "SCAN_TRUNCATED");
        core.items.set(Items.lead, core.storageCapacity);
        Vars.state.rules.coreIncinerates = true;
        rejected(GET, only("lead"), "CORE_REJECTED");
        Vars.state.rules.coreIncinerates = false;
        core.items.set(Items.lead, 900);
        core.items.set(Items.copper, 0);
        rejected(CHECK, line(snapshot, false), "STALE");
        rejected(CHECK, line(call(GET, only("lead")), false), "INSUFFICIENT_RESOURCES");
        core.items.set(Items.copper, 900);
        Vars.state.rules.buildCostMultiplier = 1.5f;
        rejected(CHECK, line(snapshot, false), "STALE");
        Vars.state.rules.buildCostMultiplier = 1f;
        Vars.state.rules.bannedBlocks.add(Blocks.conveyor);
        rejected(CHECK, line(call(GET, only("lead")), false), "BANNED_BLOCK");
        Vars.state.rules.bannedBlocks.remove(Blocks.conveyor);
        team.data().cores.add(core);
        rejected(GET, only("lead"), "CORE_OWNERSHIP_UNKNOWN");
        team.data().cores.pop();

        Building obstacle = building(Blocks.conveyor, 8, 5);
        rejected(CHECK, line(snapshot, false), "STALE");
        rejected(CHECK, line(call(GET, only("lead")), false), "SPATIAL_CONFLICT");
        var belt = (mindustry.world.blocks.distribution.Conveyor.ConveyorBuild)obstacle;
        belt.minitem = 1f;
        Jval reused = line(call(GET, only("lead")), false);
        find(reused.get("placements"), "facilityId", "slot8").put("reusedExisting", true);
        accepted(reused);
        belt.minitem = 0f;
        Jval blocked = line(call(GET, only("lead")), false);
        find(blocked.get("placements"), "facilityId", "slot8").put("reusedExisting", true);
        rejected(CHECK, blocked, "PORT_REJECTED");
        belt.minitem = 1f;
        belt.len = 1;
        belt.ids[0] = Items.copper;
        Jval mixedBelt = line(call(GET, only("lead")), false);
        find(mixedBelt.get("placements"), "facilityId", "slot8").put("reusedExisting", true);
        rejected(CHECK, mixedBelt, "BELT_MATERIAL_MISMATCH");
        check(belt.len == 1 && belt.ids[0] == Items.copper, "检查旧带不得搬运或清空物料");
        clear(obstacle);
        check(core.items.get(Items.copper) == 900 && team.data().plans.isEmpty(), "预检不得消耗库存或修改队列");
        patch(2, 5, Blocks.oreCopper);
        Jval copper = line(call(GET, only("copper")), false).put("products", JsonUtil.arr().add("item:copper"));
        copper.get("placements").asArray().first().put("resourceId", "item:copper");
        for (Jval row : copper.get("links").asArray()) row.put("resourceId", "item:copper");
        accepted(copper);
        patch(2, 5, Blocks.oreThorium);
        check(call(GET, only("lead")).get("drillSites").asArray().isEmpty(), "两种初级钻头均不能越级采钍");
        patch(2, 5, Blocks.oreCoal);
        rejected(CHECK, line(snapshot, false), "STALE");
        Jval graphite = call(GET, only("graphite"));
        accepted(line(graphite, true));
        Building press = building(Blocks.graphitePress, 6, 5);
        Jval reuse = line(call(GET, only("graphite")), true);
        reuse.get("placements").asArray().get(3).put("reusedExisting", true);
        accepted(reuse);
        press.items.set(Items.coal, press.getMaximumAccepted(Items.coal));
        rejected(CHECK, reuse, "STALE");
        Jval full = line(call(GET, only("graphite")), true);
        full.get("placements").asArray().get(3).put("reusedExisting", true);
        rejected(CHECK, full, "PORT_REJECTED");
        check(press.items.get(Items.coal) == press.getMaximumAccepted(Items.coal), "探测接收面不得动厂内库存");
        clear(press);
        Jval wrongItem = line(graphite, true);
        wrongItem.get("links").asArray().get(2).put("resourceId", "item:sand");
        rejected(CHECK, wrongItem, "PORT_REJECTED");
        Jval wrongSide = line(graphite, true);
        wrongSide.get("placements").asArray().get(2).put("rotation", 2);
        rejected(CHECK, wrongSide, "BELT_DIRECTION_MISMATCH");
        boolean[] filter = Blocks.graphitePress.itemFilter;
        filter[Items.coal.id] = false;
        rejected(CHECK, line(graphite, true), "STALE");
        rejected(CHECK, line(call(GET, only("graphite")), true), "PORT_REJECTED");
        filter[Items.coal.id] = true;
        bridge.invalidateWorldSession();
        bridge.updateSessionSnapshot();
        rejected(CHECK, line(graphite, true), "WORLD_SESSION_CHANGED");
    }

    private static void patch(int x, int y, Block overlay) {
        for (int i = x; i <= x + 1; i++) {
            for (int j = y; j <= y + 1; j++) Vars.world.tile(i, j).setOverlayQuiet(overlay);
        }
    }

    private static void siliconTerrain() {
        patch(2, 5, Blocks.oreCoal);
        patch(2, 9, Blocks.oreCoal);
        patch(8, 9, Blocks.oreCoal);
        for (int x = 6; x <= 7; x++) {
            for (int y = 1; y <= 2; y++) ((Cell)Vars.world.tile(x, y)).ground(Blocks.sand);
        }
    }

    private static Jval siliconRequest() {
        return only("silicon").put("seed", PlanningHandlers.coordinate(2, 5).put("resourceId", "item:coal"));
    }

    /** 煤与沙分两面进炉。两台发电机各有煤钻，这里只验证物料及施工条件。 */
    private static Jval siliconLine(Jval snapshot, int generators, boolean shared) {
        Jval params = line(snapshot, true).put("products", siliconRequest().get("products")).put("seed", siliconRequest().get("seed"));
        Jval places = params.get("placements"), links = params.get("links");
        find(places, "facilityId", "slot6").put("blockId", "silicon-smelter");
        for (Jval edge : links.asArray()) {
            if ("item:graphite".equals(edge.getString("resourceId"))) edge.put("resourceId", "item:silicon");
        }
        places.add(placement("sand", "pneumatic-drill", 6, 1).put("resourceId", "item:sand"));
        places.add(placement("south", "conveyor", 6, 3).put("rotation", 1));
        places.add(placement("north", "conveyor", 6, 4).put("rotation", 1));
        links.add(link("sand", "south", "sand")).add(link("south", "north", "sand")).add(link("north", "slot6", "sand"));
        for (int i = 0; i < generators; i++) {
            places.add(placement("generator" + i, "combustion-generator", 6, 9 + i));
            if (i == 0 || shared) {
                if (i == 0) places.add(placement("fuel0", "mechanical-drill", 2, 9).put("resourceId", "item:coal"));
                places.add(placement("left" + i, "conveyor", 4, 9 + i)).add(placement("right" + i, "conveyor", 5, 9 + i));
                links.add(link("fuel0", "left" + i, "coal")).add(link("left" + i, "right" + i, "coal"))
                    .add(link("right" + i, "generator" + i, "coal"));
            } else {
                places.add(placement("fuel1", "mechanical-drill", 8, 9).put("resourceId", "item:coal"));
                places.add(placement("west", "conveyor", 7, 10).put("rotation", 2));
                links.add(link("fuel1", "west", "coal")).add(link("west", "generator1", "coal"));
            }
        }
        return params;
    }

    private static void checkSilicon() {
        siliconTerrain();
        Jval snapshot = call(GET, siliconRequest());
        check(snapshot.get("scan").get("oreTiles").asArray().size == 4, "完整矿簇不能跨到两处发电用煤");
        accepted(siliconLine(snapshot, 2, false));
        rejected(CHECK, siliconLine(snapshot, 1, false), "GENERATOR_INPUT_MISSING");
        rejected(CHECK, siliconLine(snapshot, 2, true), "AMBIGUOUS_DRILL_USE");
        var generator = (mindustry.world.blocks.power.ConsumeGenerator)Blocks.combustionGenerator;
        generator.itemDurationMultipliers.put(Items.coal, 2f);
        rejected(CHECK, siliconLine(call(GET, siliconRequest()), 2, false), "COAL_FUEL_UNKNOWN");
        generator.itemDurationMultipliers.remove(Items.coal, 1f);
        float rating = generator.powerProduction;
        generator.powerProduction = 0f;
        rejected(CHECK, siliconLine(call(GET, siliconRequest()), 2, false), "GENERATOR_POWER_UNKNOWN");
        generator.powerProduction = rating;
        check(core.items.get(Items.coal) == 900 && team.data().buildings.size == 1 && team.data().plans.isEmpty(),
            "完整硅线预检不得消耗核心物品、增加实体或入队");
    }

    private static Jval request() {
        return Jval.read("""
            {"bounds":{"x":0,"y":0,"width":16,"height":12},"core":{"x":12,"y":5},
             "products":["item:copper","item:lead","item:graphite","item:silicon"]}
            """);
    }

    static final class Cell extends Tile {
        Cell(int x, int y) {
            super(x, y);
            floor = Blocks.stone.asFloor();
            overlay = Blocks.air.asFloor();
            block = Blocks.air;
        }

        void occupy(Building building) {
            build = building;
            block = building == null ? Blocks.air : building.block;
        }

        void ground(Block ground) { floor = ground.asFloor(); }
    }

    static void clear(Building b) {
        var fp = BlueprintPreflight.computeFootprint(b.tileX(), b.tileY(), b.block.size);
        for (int x = fp.minX(); x <= fp.maxX(); x++) {
            for (int y = fp.minY(); y <= fp.maxY(); y++) ((Cell)Vars.world.tile(x, y)).occupy(null);
        }
        team.data().buildings.remove(b);
    }

    static Building building(Block block, int x, int y) {
        Building b = block.newBuilding();
        b.tile = Vars.world.tile(x, y);
        b.block = block;
        b.team = team;
        b.items = new ItemModule();
        var footprint = BlueprintPreflight.computeFootprint(x, y, block.size);
        for (int i = footprint.minX(); i <= footprint.maxX(); i++) {
            for (int j = footprint.minY(); j <= footprint.maxY(); j++) ((Cell)Vars.world.tile(i, j)).occupy(b);
        }
        team.data().buildings.add(b);
        return b;
    }

    private static Jval call(String method, Jval params) {
        Jval reply = bridge.dispatch(Jval.valueOf(1), method, params);
        check(reply.get("ok").asBool(), method + " " + reply.get("error"));
        return reply.get("result");
    }

    private static void check(boolean condition, String label) {
        if (!condition) throw new AssertionError(label);
        checks++;
    }
}

package mindustrymcp;

import arc.math.geom.Point2;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.entities.Units;
import mindustry.entities.units.BuildPlan;
import mindustry.game.Rules;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.BufferItem;
import mindustry.gen.Groups;
import mindustry.gen.Unit;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.world.Block;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.Junction;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.power.ConsumeGenerator;
import mindustry.world.blocks.power.PowerGenerator;
import mindustry.world.blocks.power.PowerNode;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.blocks.storage.CoreBlock;
import mindustry.world.blocks.storage.StorageBlock;
import mindustry.world.consumers.Consume;
import mindustry.world.consumers.ConsumeItemExplode;
import mindustry.world.consumers.ConsumeItemFilter;
import mindustry.world.consumers.ConsumeItemFlammable;
import mindustry.world.modules.ItemModule;
import mindustrymcp.BlueprintPreflight.Footprint;
import mindustrymcp.BlueprintPreflight.PlacementInput;
import mindustrymcp.IndustrialMiningSnapshot.Capture;
import mindustrymcp.IndustrialOutletTrace.Facility;
import mindustrymcp.PlanningHandlers.Bounds;
import mindustrymcp.knowledge.Recipe;
import mindustrymcp.knowledge.TmiKnowledgeProvider;
import mindustrymcp.knowledge.VanillaKnowledgeProvider;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

import static mindustrymcp.BlueprintPreflight.computeFootprint;
import static mindustrymcp.JsonUtil.arr;
import static mindustrymcp.JsonUtil.obj;
import static mindustrymcp.JsonUtil.stringifyCompact;
import static mindustrymcp.PlanningHandlers.coordinate;
import static mindustrymcp.PlanningHandlers.sha256;
import static mindustrymcp.PlanningHandlers.stringArray;

/** 仅由 Arc 主线程调用。读取矩形区域全部格子，预检时重新采集，无跨请求世界对象缓存。 */
final class IndustrialPlanningSnapshot {
    private static final List<String> JOINT = List.of("mechanical-drill", "pneumatic-drill", "conveyor", "junction", "bridge-conveyor");
    private static final String PRESS = "graphite-press", SMELTER = "silicon-smelter", GENERATOR = "combustion-generator";
    private static final String FUEL_RECIPE = "block:combustion-generator/generate-power";
    private static final List<String> PRODUCTS = List.of("item:copper", "item:lead", "item:graphite", "item:silicon");
    private static final List<String> ORES = List.of("item:copper", "item:lead", "item:coal", "item:sand");
    private static final List<String> DRILLS = List.of("mechanical-drill", "pneumatic-drill");
    private static final List<String> BLOCKS = List.of("mechanical-drill", "pneumatic-drill", "conveyor", "junction",
        PRESS, SMELTER, GENERATOR, "power-node");
    static final int MAX_PLACEMENTS = 256;
    static final int MAX_LINKS = 1024;

    // 在插件注册时一次性创建未入组的空建筑。采样时既不分配实体 ID，也不借用世界建筑的任何物品模块。
    private final Map<String, Building> probes = new HashMap<>();

    IndustrialPlanningSnapshot() {
        var names = new ArrayList<>(BLOCKS);
        names.add("bridge-conveyor");
        for (String name : names) {
            if ("power-node".equals(name)) continue;
            Block block = Vars.content == null ? null : Vars.content.block(name);
            if (block == null || block.buildType == null) continue;
            Building probe = block.newBuilding();
            probe.block = block;
            probe.items = new ItemModule();
            probes.put(name, probe);
        }
    }

    private Building probe(Block block, Team team) {
        Building probe = probes.get(block.name);
        require(probe != null && probe.block == block && !probe.isAdded(), "CONTENT_UNKNOWN", block.name);
        probe.team = team;
        return probe;
    }

    private static boolean isPlant(String name) {
        return PRESS.equals(name) || SMELTER.equals(name) || GENERATOR.equals(name);
    }

    private static List<String> inputs(String block) {
        return SMELTER.equals(block) ? List.of("item:coal", "item:sand") : List.of("item:coal");
    }

    private record Frame(Jval json, Team team, Bounds bounds, CoreBlock.CoreBuild core,
                         Reservations reserved, Map<Site, Jval> sites) {}
    private record Site(String name, int x, int y) {}
    private record Reservations(Jval rows, Set<Integer> cells, Map<Block, Integer> counts) {
        boolean intersects(Footprint fp) {
            for (int x = fp.minX(); x <= fp.maxX(); x++) {
                for (int y = fp.minY(); y <= fp.maxY(); y++) if (cells.contains(Point2.pack(x, y))) return true;
            }
            return false;
        }
    }

    Jval capture(BridgeDispatcher dispatcher, Jval params) {
        return sample(dispatcher, params, null).json();
    }

    Jval captureMining(BridgeDispatcher dispatcher, Jval params, Capture mining) {
        return sample(dispatcher, params, mining).json();
    }

    // 四邻遍历共用冻结投影。互不相交的簇按最小绝对坐标排序，编号与种子顺序无关。
    private static void jointScan(Jval json, Bounds bounds, Jval params, List<String> products, Capture capture) {
        boolean multi = params.has("mode");
        Jval seeds = array(params, "seeds", 1, multi ? 5 : 2);
        List<PlanningHandlers.OreScan> scans = new ArrayList<>();
        Set<PlanningHandlers.TilePos> visited = new HashSet<>();
        if (multi) require(products.size() == 1 && Set.of("item:copper", "item:lead").contains(products.get(0)),
            "INVALID_PARAMS", "多片模式只允许一种铜或铅");
        else require(products.size() == seeds.asArray().size && List.of(List.of("item:copper"), List.of("item:lead"),
            List.of("item:copper", "item:lead")).contains(products), "INVALID_PARAMS", "按铜、铅顺序逐矿指定种子");
        Jval clusters = arr(), rows = arr();
        int w = Vars.world.width(), h = Vars.world.height();
        for (Jval seed : seeds.asArray()) {
            String resource = products.get(multi ? 0 : scans.size());
            int x = integer(seed, "x"), y = integer(seed, "y");
            require(bounds.contains(x, y) && resource.equals(text(seed, "resourceId")), "ORE_MISMATCH", resource);
            require(!multi || !visited.contains(new PlanningHandlers.TilePos(x, y)), "DUPLICATE_CLUSTER", resource);
            var scan = PlanningHandlers.scanOreCluster(bounds, new PlanningHandlers.TilePos(x, y), Math.toIntExact(bounds.area()), w, h,
                (tx, ty) -> {
                    if (!bounds.contains(tx, ty)) return null;
                    Jval tile = json.get("tiles").asArray().get((tx - bounds.x()) * bounds.height() + ty - bounds.y());
                    return tile.get("oreName").isNull() ? null
                        : new PlanningHandlers.OreCell(tile.getString("oreName"), tile.get("oreHardness").asInt());
                });
            require(resource.equals("item:" + scan.oreName()), "ORE_MISMATCH", resource);
            require(!scan.truncated() && !scan.tiles().isEmpty(), "SCAN_TRUNCATED", resource);
            for (var pos : scan.tiles()) {
                require(bounds.coversNeighbors(pos.x(), pos.y(), pos.x(), pos.y(), w, h), "SCAN_TRUNCATED", resource);
                require(visited.add(pos), "DUPLICATE_CLUSTER", resource);
            }
            require(scan.scannedCount() == scan.tiles().size(), "SCAN_TRUNCATED", resource);
            scans.add(scan);
            capture.budget().check();
        }
        if (multi) scans.sort(java.util.Comparator.comparing(s -> s.tiles().get(0)));
        int total = 0;
        for (var scan : scans) {
            String resource = "item:" + scan.oreName();
            int id = clusters.asArray().size;
            Jval cluster = obj().put("seed", coordinate(scan.seedX(), scan.seedY()).put("resourceId", resource))
                .put("scannedCount", scan.scannedCount());
            if (multi) cluster.put("clusterId", id);
            clusters.add(cluster);
            total += scan.scannedCount();
            for (var pos : scan.tiles()) {
                Jval row = coordinate(pos.x(), pos.y()).put("resourceId", resource);
                if (multi) row.put("clusterId", id);
                rows.add(row);
            }
        }
        json.put("scan", obj().put("clusters", clusters).put("oreTiles", rows).put("scannedCount", total)
            .put("scanComplete", true).put("truncated", false).put("status", "COMPLETE"));
    }

    private static void addScope(Jval scan, Footprint fp, Bounds bounds) {
        int left = fp.minX(), right = fp.maxX(), bottom = fp.minY(), top = fp.maxY();
        for (Jval tile : scan.get("oreTiles").asArray()) {
            int x = integer(tile, "x"), y = integer(tile, "y");
            left = Math.min(left, x);
            right = Math.max(right, x);
            bottom = Math.min(bottom, y);
            top = Math.max(top, y);
        }
        left = Math.max(0, left - 1);
        bottom = Math.max(0, bottom - 1);
        int width = Math.min(Vars.world.width(), right + 2) - left;
        int height = Math.min(Vars.world.height(), top + 2) - bottom;
        scan.put("minimumBounds", coordinate(left, bottom).put("width", width).put("height", height));
        Jval reasons = arr();
        if (width * height > PlanningHandlers.MAX_SCOPE_TILES) reasons.add("MINIMUM_SCOPE_LIMIT");
        else if (bounds.area() > PlanningHandlers.MAX_SCOPE_TILES) reasons.add("ORIGINAL_SCOPE_LIMIT");
        if (integer(scan, "scannedCount") > PlanningHandlers.MAX_CLUSTER_TILES) reasons.add("TOTAL_SCAN_LIMIT");
        scan.put("previewReasons", reasons);
    }

    private Frame sample(BridgeDispatcher dispatcher, Jval params, Capture mining) {
        require(params.isObject() && !params.has("ignoreUnits") && !params.has("team"),
            "INVALID_PARAMS", "工业采样绑定本队并保留单位占位检查");
        Jval area = object(params, "bounds");
        int x = integer(area, "x"), y = integer(area, "y");
        int width = integer(area, "width"), height = integer(area, "height");
        int limit = mining == null ? PlanningHandlers.MAX_SCOPE_TILES : IndustrialMiningSnapshot.MAX_TILES;
        require(x >= 0 && y >= 0 && width > 0 && height > 0 && (long)width * height <= limit
            && (long)x + width <= Integer.MAX_VALUE && (long)y + height <= Integer.MAX_VALUE,
            "SCAN_TRUNCATED", "区域必须为 1.." + limit + " 格");
        Bounds bounds = new Bounds(x, y, width, height, x, y, width, height, false);
        Jval center = object(params, "core");
        int cx = integer(center, "x"), cy = integer(center, "y");
        List<String> products = new ArrayList<>();
        for (Jval p : array(params, "products", 1, PRODUCTS.size()).asArray()) {
            require(p.isString() && PRODUCTS.contains(p.asString()) && !products.contains(p.asString()),
                "INVALID_PARAMS", "产物必须是互不重复的工业目标");
            products.add(p.asString());
        }
        if (params.has("maxScanTiles")) {
            int scanLimit = integer(params, "maxScanTiles");
            require(scanLimit > 0 && scanLimit <= PlanningHandlers.MAX_CLUSTER_TILES, "INVALID_PARAMS", "maxScanTiles");
        }
        if (params.has("seed")) {
            Jval seed = object(params, "seed");
            require(bounds.contains(integer(seed, "x"), integer(seed, "y")), "SCAN_TRUNCATED", "矿种种子超出区域");
        }
        // 同一主线程帧内刷新已就绪的会话，加载期间不替调度器解除失效标记。
        if (dispatcher.getSessionSnapshot().tick() != null) dispatcher.updateSessionSnapshot();
        Jval json = PlanningHandlers.getSnapshot(dispatcher, params, mining == null ? null : mining.budget());
        require(!"NO_WORLD".equals(json.getString("status")), "NO_WORLD", "没有可采样的世界");
        require("CURRENT".equals(json.getString("status")) && json.get("tiles").asArray().size == bounds.area(),
            "SCAN_TRUNCATED", "范围被裁剪、存在缺格或矿簇不完整");
        boolean joint = mining != null && params.has("seeds");
        if (joint) jointScan(json, bounds, params, products, mining);
        if (params.has("seed")) {
            String ore = text(params.get("seed"), "resourceId");
            require(neededOre(products, ore) && ore.equals("item:" + json.get("scan").getString("oreName", "")),
                "ORE_MISMATCH", "种子矿物不匹配");
        }
        if (mining != null) mining.budget().check();
        Rules rules = Vars.state.rules;
        Team team = Vars.player == null ? rules.defaultTeam : Vars.player.team();
        require(team != null && Vars.state.teams.getOrNull(team) != null, "TEAM_UNKNOWN", "缺少本队资料");
        require(!dispatcher.isGodMode() && !rules.editor && !rules.isInfiniteResources(team)
            && positive(rules.buildSpeed(team)) && Float.isFinite(rules.buildCostMultiplier)
            && rules.buildCostMultiplier >= 0, "RULES_UNSUPPORTED", "需要拟真建造规则");
        var data = team.data();
        require(data.cores.size == 1 && data.core() != null, "CORE_OWNERSHIP_UNKNOWN", "必须能唯一确定本队库存池");
        CoreBlock.CoreBuild core = data.core();
        require(core.team == team && data.buildings.contains(core, true) && core.items != null && core.tile != null
            && core.tileX() == cx && core.tileY() == cy
            && Vars.world.build(cx, cy) == core && core.storageCapacity > 0 && core.enabled,
            "CORE_OWNERSHIP_UNKNOWN", "指定位置不是本队可用核心中心");
        Footprint fp = computeFootprint(cx, cy, core.block.size);
        require(fp.inside(bounds), "SCAN_TRUNCATED", "核心足迹不完整");
        if (mining != null) require(complete(bounds, fp), "NEIGHBORHOOD_INCOMPLETE", "核心缺少相邻格");
        if (joint && params.has("mode")) addScope(json.get("scan"), fp, bounds);
        Jval inventory = obj();
        for (Item item : Vars.content.items()) {
            int amount = core.items.get(item);
            require(amount >= 0, "INVENTORY_UNKNOWN", item.name);
            inventory.put("item:" + item.name, amount);
        }
        Jval pool = arr().add(core.id);
        Set<Integer> linked = new TreeSet<>();
        for (Building b : data.buildings) {
            if (mining != null) mining.budget().check();
            if (b == core) continue;
            boolean shared = b.items == core.items;
            boolean linkedToCore = b instanceof StorageBlock.StorageBuild storage && storage.linkedCore == core;
            if (!shared && !linkedToCore) continue;
            require(shared && linkedToCore && b.team == team && b.id != core.id
                && b.tile != null && Vars.world.build(b.pos()) == b && linked.add(b.id),
                "CORE_OWNERSHIP_UNKNOWN", "共享库存实体无法归属");
            if (mining != null) require(computeFootprint(b.tileX(), b.tileY(), b.block.size).inside(bounds),
                "SCAN_TRUNCATED", "共享库存成员足迹不完整");
        }
        linked.forEach(pool::add);
        Reservations reserved = reservations(team, bounds, mining);
        require(!reserved.intersects(fp), "BUILD_QUEUE_CONFLICT", "核心存在待建或拆除任务");
        Jval coreFact = coordinate(cx, cy).put("facilityId", "core").put("blockId", core.block.name)
            .put("id", core.id).put("team", team.name).put("poolMembers", pool).put("inventory", inventory)
            .put("inventoryItemCount", Vars.content.items().size)
            .put("storageCapacity", core.storageCapacity).put("footprint", fp.toJson())
            .put("receivePorts", ports(core, fp, products, bounds, reserved));
        for (String product : products) {
            require(inventory.get(product).asInt() < core.storageCapacity
                && receives(coreFact.get("receivePorts"), product), "CORE_REJECTED", product);
        }
        Jval ruleFacts = ruleFacts(rules, team);
        Jval queue = reserved.rows();
        Jval blocks = blockFacts(team, reserved, joint);
        Jval siteRows = arr();
        Map<Site, Jval> sites = drillSites(team, bounds, reserved, siteRows, mining);
        augmentBuildings(json.get("buildings"), team, bounds, reserved, mining);
        if (joint) {
            Jval buildings = json.get("buildings");
            require(buildings.asArray().size <= IndustrialMiningSnapshot.MAX_PLACEMENTS, "LAYOUT_LIMIT_EXCEEDED", "已有设施超限");
            int edges = 0;
            for (Jval row : buildings.asArray()) {
                Building b = Vars.world.build(integer(row, "x"), integer(row, "y"));
                if (b == core) require(!b.damaged(), "CORE_REJECTED", "核心受损");
                row.put("health", b.health).put("maxHealth", b.maxHealth);
                if (b instanceof ItemBridge.ItemBridgeBuild bridge) {
                    Jval incoming = arr();
                    int[] positions = bridge.incoming.toArray();
                    java.util.Arrays.sort(positions);
                    for (int pos : positions) incoming.add(pos);
                    row.put("incoming", incoming).put("link", bridge.link);
                    edges += positions.length;
                }
                edges += row.get("neighborIds").asArray().size;
                require(edges <= IndustrialMiningSnapshot.MAX_LINKS, "LAYOUT_LIMIT_EXCEEDED", "已有连接超限");
            }
        }
        Jval recipes = recipeEvidence(team, products);
        Jval fuel = Jval.NULL;
        Jval power = Jval.NULL;
        if (products.contains("item:silicon")) {
            Block block = Vars.content.block(GENERATOR);
            if (block instanceof ConsumeGenerator generator) fuel = fuelEvidence(generator, team);
            if (block instanceof PowerGenerator generator && positive(generator.powerProduction)) {
                power = Jval.valueOf(generator.powerProduction);
            }
        }
        json.put("products", stringArray(products)).put("core", coreFact).put("rules", ruleFacts)
            .put("buildCostMultiplier", rules.buildCostMultiplier).put("blockFacts", blocks).put("reservations", queue)
            .put("drillSites", siteRows).put("drillSiteCount", sites.size()).put("recipeEvidence", recipes).put("fuelEvidence", fuel)
            .put("powerProduction", power).put("queuedCount", 0);
        Jval ref = json.get("snapshotRef");
        // 指纹不含采样时间。证据引用在计算身份之后再附加，避免递归或每帧都失效。
        bind(json, ref, "rulesFingerprint", ruleFacts);
        bind(json, ref, "contentDataDigest", arr().add(blocks).add(recipes).add(fuel).add(power));
        if (joint) {
            // 未选矿簇和非目标物品也可能参与混矿竞争，不能只投影铜铅。
            Jval items = obj();
            for (Item item : Vars.content.items()) {
                items.put(item.name, obj().put("id", (int)item.id).put("hardness", item.hardness)
                    .put("lowPriority", item.lowPriority));
            }
            json.put("miningItems", items);
            bind(json, ref, "contentDataDigest", items);
        }
        bind(json, ref, "mapFingerprint", arr().add(coreFact).add(queue).add(siteRows).add(json.get("buildings"))
            .add(json.get("products")).add(json.get("scan")).add(params.has("seed") ? params.get("seed").get("resourceId") : Jval.NULL));
        if (mining != null) {
            json.put("schemaVersion", joint ? 3 : 2);
            Jval profiles = transportProfiles();
            if (joint) profiles.add(obj().put("block", "bridge-conveyor").put("basis", "UNVERIFIED").put("itemsPerSec", Jval.NULL));
            json.put("transportProfiles", profiles);
            bind(json, ref, "contentDataDigest", profiles);
            Jval occupied = arr();
            // 原生 checkNoUnitOverlap 对实体方块使用同一地面单位碰撞查询。最终合法性仍逐项走 Build.validPlace。
            for (Jval tile : json.get("tiles").asArray()) {
                int tx = tile.get("x").asInt(), ty = tile.get("y").asInt();
                if (((ty - y) & 63) == 0) mining.budget().check();
                boolean overlap = Units.anyEntities((tx - .5f) * Vars.tilesize, (ty - .5f) * Vars.tilesize,
                    Vars.tilesize, Vars.tilesize);
                tile.put("unitOccupied", overlap);
                if (overlap) occupied.add(coordinate(tx, ty));
            }
            Jval spare = obj();
            for (String product : products) spare.put(product, core.storageCapacity - inventory.get(product).asInt());
            Jval storage = obj().put("poolId", ref.get("source").getString("worldSessionId") + "/core/" + core.id)
                .put("freeByProduct", spare);
            json.put("storage", storage);
            bind(json, ref, "mapFingerprint", arr().add(occupied).add(storage));
            mining.budget().check();
        }
        String id = mining == null ? identity(ref, json.get("sectorId"), ref.get("sampledTick").asLong())
            : mining.identity(ref, json.get("sectorId"), joint);
        ref.put("snapshotId", id);
        for (Jval recipe : recipes.asArray()) recipe.put("evidenceRef", id + "#recipe/" + recipe.getString("blockId"));
        if (mining != null) {
            for (Jval profile : json.get("transportProfiles").asArray()) {
                profile.put("evidenceRef", id + "#transport/" + profile.getString("block"));
            }
            // 将本次原版提取结果投影为 CMP 的配方输入，避免跨请求再取一份有缓存的生产链。
            Jval facts = arr();
            for (Jval recipe : recipes.asArray()) {
                Jval producer = recipe.get("producer");
                Jval response = obj().put("capabilities", obj().put("source", TmiKnowledgeProvider.VANILLA_SOURCE))
                    .put("planetScope", "all").put("resource", obj().put("id", producer.get("outputs").asArray().first().get("resourceId")))
                    .put("producers", arr().add(producer));
                facts.add(obj().put("blockId", recipe.get("blockId")).put("timeScale", recipe.get("timeScale"))
                    .put("evidenceRef", recipe.get("evidenceRef")).put("response", response));
            }
            json.put("recipeFacts", facts);
        }
        json.put("coalFuel", fuel.isNull() ? Jval.NULL : obj().put("recipeId", FUEL_RECIPE).put("resourceId", "item:coal")
            .put("value", fuel.get("consumed")).put("unit", "item").put("basis", "perFuelCycle")
            .put("conditionsVerified", true).put("evidenceRef", id + "#fuelEvidence"));
        json.put("generatorPower", power.isNull() ? Jval.NULL : obj().put("recipeId", FUEL_RECIPE)
            .put("snapshotId", id).put("source", "PowerGenerator.powerProduction")
            .put("value", power).put("unit", "power/tick").put("evidenceRef", id + "#powerProduction"));
        return new Frame(json, team, bounds, core, reserved, sites);
    }

    /** 只读原生显示运量，不能将内部运动参数或空缓存解释为可分配的实际速率。 */
    private static Jval transportProfiles() {
        Jval profiles = arr();
        for (Block block : List.of(Blocks.conveyor, Blocks.junction)) {
            var estimate = LogisticsRouteAnalyzer.estimateThroughput(block);
            Jval row = obj().put("block", block.name).put("basis", estimate.basis())
                .put("itemsPerSec", estimate.isKnown() ? Jval.valueOf(estimate.itemsPerSec()) : Jval.NULL);
            if (block == Blocks.junction) row.put("independentAxes", block instanceof Junction);
            profiles.add(row);
        }
        return profiles;
    }

    private static boolean neededOre(List<String> products, String ore) {
        return switch (ore) {
            case "item:copper", "item:lead" -> products.contains(ore);
            case "item:coal" -> products.contains("item:graphite") || products.contains("item:silicon");
            case "item:sand" -> products.contains("item:silicon");
            default -> false;
        };
    }

    private static void bind(Jval json, Jval ref, String key, Jval facts) {
        String digest = sha256(ref.getString(key) + "|" + stringifyCompact(facts));
        json.put(key, digest);
        ref.put(key, digest);
    }

    private static String identity(Jval ref, Jval sector, long tick) {
        Jval source = ref.get("source");
        return sha256(String.join("|", "industrial-v1", source.getString("bridgeInstanceId"),
            source.getString("worldSessionId"), stringifyCompact(sector), Long.toString(tick), ref.getString("gameVersion"),
            ref.getString("rulesFingerprint"), ref.getString("contentDataDigest"), ref.getString("mapFingerprint")));
    }

    private static Jval ruleFacts(Rules rules, Team team) {
        return obj().put("team", team.name).put("teamId", team.id).put("env", rules.env)
            .put("buildCostMultiplier", rules.buildCostMultiplier).put("buildSpeed", rules.buildSpeed(team))
            .put("infiniteResources", rules.isInfiniteResources(team)).put("coreIncinerates", rules.coreIncinerates)
            .put("blockWhitelist", rules.blockWhitelist).put("enemyCoreBuildRadius", rules.enemyCoreBuildRadius)
            .put("placeRangeCheck", rules.placeRangeCheck).put("borderDarkness", rules.borderDarkness)
            .put("waves", rules.waves).put("derelictRepair", rules.derelictRepair)
            .put("allowEnvironmentDeconstruct", rules.allowEnvironmentDeconstruct).put("instantBuild", rules.instantBuild)
            .put("polygonCoreProtection", rules.polygonCoreProtection).put("fog", rules.fog).put("staticFog", rules.staticFog)
            .put("limitMapArea", rules.limitMapArea).put("limitX", rules.limitX).put("limitY", rules.limitY)
            .put("limitWidth", rules.limitWidth).put("limitHeight", rules.limitHeight);
    }

    private static Reservations reservations(Team team, Bounds bounds, Capture mining) {
        require(Groups.unit != null && team.data().plans != null, "BUILD_QUEUE_UNKNOWN", "缺少施工队列");
        Reservations result = new Reservations(arr(), new HashSet<>(), new HashMap<>());
        List<Jval> rows = new ArrayList<>();
        for (var plan : team.data().plans) {
            if (mining != null) mining.budget().check();
            if (!plan.removed) reserve(rows, result, bounds, "team", plan.block, plan.x, plan.y, plan.rotation, false);
        }
        Set<Unit> builders = new HashSet<>();
        for (Unit unit : Groups.unit) {
            if (mining != null) mining.budget().check();
            if (unit.team == team) builders.add(unit);
        }
        if (Vars.player != null && Vars.player.unit() != null) builders.add(Vars.player.unit());
        for (Unit unit : builders) {
            require(unit.plans != null, "BUILD_QUEUE_UNKNOWN", "单位施工队列不明");
            for (BuildPlan plan : unit.plans) {
                if (mining != null) mining.budget().check();
                Tile tile = plan.breaking ? plan.tile() : null;
                Building target = tile == null ? null : tile.build;
                reserve(rows, result, bounds, "unit:" + unit.id, tile == null ? plan.block : tile.block(),
                    target == null ? plan.x : target.tileX(), target == null ? plan.y : target.tileY(), plan.rotation, plan.breaking);
            }
        }
        rows.sort(java.util.Comparator.comparing(JsonUtil::stringifyCompact));
        rows.forEach(result.rows()::add);
        return result;
    }

    private static void reserve(List<Jval> rows, Reservations result, Bounds bounds, String owner, Block block, int x, int y,
                                int rotation, boolean breaking) {
        require(block != null && block != Blocks.air && block.size > 0, "BUILD_QUEUE_UNKNOWN", owner);
        // 建筑上限按全队计算，区域外的待建项同样占用限额。
        if (!breaking && Vars.state.rules.blockLimits.get(block, 0) > 0) result.counts().merge(block, 1, Integer::sum);
        Footprint fp = computeFootprint(x, y, block.size);
        if (fp.maxX() < bounds.x() || fp.maxY() < bounds.y()
            || fp.minX() >= bounds.x() + bounds.width() || fp.minY() >= bounds.y() + bounds.height()) return;
        require(rows.size() < 4096, "SCAN_TRUNCATED", "施工队列超限");
        for (int i = fp.minX(); i <= fp.maxX(); i++) {
            for (int j = fp.minY(); j <= fp.maxY(); j++) if (bounds.contains(i, j)) result.cells().add(Point2.pack(i, j));
        }
        rows.add(coordinate(x, y).put("owner", owner).put("blockId", block.name)
            .put("size", block.size).put("rotation", rotation).put("breaking", breaking));
    }

    private static boolean allowed(Block block) {
        return !Vars.state.rules.isBanned(block) && (!Vars.state.isCampaign() || block.unlockedNow())
            && block.environmentBuildable() && block.isPlaceable();
    }

    private Jval blockFacts(Team team, Reservations reserved, boolean joint) {
        Jval blocks = arr();
        for (String name : joint ? JOINT : BLOCKS) {
            Block block = Vars.content.block(name);
            require(block != null && block.size > 0 && block.requirements != null, "CONTENT_UNKNOWN", name);
            Jval costs = obj();
            for (ItemStack cost : block.requirements) {
                require(cost != null && cost.item != null && cost.amount > 0 && !costs.has("item:" + cost.item.name),
                    "COST_UNKNOWN", name);
                costs.put("item:" + cost.item.name, cost.amount);
            }
            int limit = Vars.state.rules.blockLimits.get(block, 0);
            Jval row = obj().put("blockId", name).put("size", block.size).put("allowed", allowed(block))
                .put("limit", limit).put("built", team.data().getCount(block))
                .put("reservedForLimit", reserved.counts().getOrDefault(block, 0))
                .put("baseCost", costs).put("hasPower", block.hasPower).put("connectedPower", block.connectedPower)
                .put("insulated", block.insulated).put("itemCapacity", block.itemCapacity);
            if (joint && block instanceof Drill drill) {
                Set<String> blocked = new TreeSet<>();
                if (drill.blockedItems != null) for (Item item : drill.blockedItems) blocked.add(item.name);
                row.put("tier", drill.tier).put("blockedItems", stringArray(List.copyOf(blocked)));
            }
            if (block instanceof ItemBridge bridge) row.put("range", bridge.range);
            if (block instanceof Conveyor belt) row.put("speed", belt.speed);
            if (block instanceof Junction junction) row.put("speed", junction.speed).put("capacity", junction.capacity);
            if (block instanceof PowerNode node) row.put("laserRange", node.laserRange).put("maxNodes", node.maxNodes);
            if (block.consPower != null) row.put("usagePerTick", block.consPower.usage);
            if (isPlant(name)) {
                Building building = probe(block, team);
                require(building instanceof GenericCrafter.GenericCrafterBuild || building instanceof ConsumeGenerator.ConsumeGeneratorBuild,
                    "CONTENT_UNKNOWN", name);
                row.put("receivePorts", ports(building, computeFootprint(0, 0, block.size), inputs(name), null, null));
                row.put("timeScale", building.timeScale());
            }
            blocks.add(row);
        }
        return blocks;
    }

    /** 只检查外邻格的物理可达性。物料轴、完整路径及整组限额另在预检中验证。 */
    private static Block availableTransport(Tile cell, Team team, int direction, Reservations reserved) {
        if (cell == null || reserved.cells().contains(cell.pos())) return null;
        Building b = cell.build;
        if (b != null) {
            if (!b.enabled || b.team != team) return null;
            return b.block == Blocks.junction || b.block == Blocks.conveyor && b.rotation == direction ? b.block : null;
        }
        if (cell.block() != Blocks.air) return null;
        if (allowed(Blocks.conveyor) && Build.validPlace(Blocks.conveyor, team, cell.x, cell.y, direction)) return Blocks.conveyor;
        return allowed(Blocks.junction) && Build.validPlace(Blocks.junction, team, cell.x, cell.y, 0) ? Blocks.junction : null;
    }

    /** 新设施用相对中心的外邻格，在建前可平移。已建设施用世界格，保留原生过滤和实际余量。 */
    private Jval ports(Building receiver, Footprint fp, List<String> resources, Bounds bounds, Reservations reserved) {
        Jval ports = arr();
        for (int x = fp.minX() - 1; x <= fp.maxX() + 1; x++) {
            for (int y = fp.minY() - 1; y <= fp.maxY() + 1; y++) {
                int rotation = fp.inboundRotation(x, y);
                if (rotation < 0 || bounds != null && !bounds.contains(x, y)) continue;
                Tile tile = bounds == null ? null : Vars.world.tile(x, y);
                Block source = bounds == null ? Blocks.conveyor : availableTransport(tile, receiver.team, rotation, reserved);
                if (source == null) continue;
                Jval accepted = arr();
                for (String resource : resources) {
                    if (nativeAccepts(receiver, source, tile, rotation, resource)) accepted.add(resource);
                }
                if (!accepted.asArray().isEmpty()) {
                    ports.add(coordinate(x, y).put("rotation", rotation).put("resourceIds", accepted));
                }
            }
        }
        return ports;
    }

    private boolean nativeAccepts(Building receiver, Block source, Tile tile, int rotation, String resource) {
        Item item = Vars.content.item(resource.substring(5));
        if (!receiver.enabled || item == null || receiver.items == null
            || receiver.items.get(item) >= receiver.getMaximumAccepted(item)) return false;
        if (tile != null && tile.build != null) {
            Building b = tile.build;
            return b.block == source && b.team == receiver.team && b.enabled && (source == Blocks.junction || b.rotation == rotation)
                && receiver.acceptItem(b, item);
        }
        Building sender = probe(source, receiver.team);
        try {
            sender.tile = tile;
            sender.rotation = source.rotate ? rotation : 0;
            return receiver.acceptItem(sender, item);
        } finally {
            sender.tile = null;
        }
    }

    private static boolean receives(Jval ports, String resource) {
        for (Jval port : ports.asArray()) if (contains(port.get("resourceIds"), resource)) return true;
        return false;
    }

    private static boolean contains(Jval values, String text) {
        for (Jval value : values.asArray()) if (text.equals(value.asString())) return true;
        return false;
    }

    private static boolean complete(Bounds bounds, Footprint fp) {
        return bounds.coversNeighbors(fp.minX(), fp.minY(), fp.maxX(), fp.maxY(), Vars.world.width(), Vars.world.height());
    }

    private void augmentBuildings(Jval buildings, Team team, Bounds bounds, Reservations reserved, Capture mining) {
        for (Jval row : buildings.asArray()) {
            Building b = Vars.world.build(row.get("x").asInt(), row.get("y").asInt());
            require(b != null && b.team != null && b.block != null && b.tile != null && positive(b.timeScale()),
                "BUILDING_UNKNOWN", stringifyCompact(row));
            Footprint fp = computeFootprint(b.tileX(), b.tileY(), b.block.size);
            require(fp.inside(bounds), "SCAN_TRUNCATED", "建筑跨出采样区 " + b.tileX() + "," + b.tileY());
            for (int x = fp.minX(); x <= fp.maxX(); x++) {
                for (int y = fp.minY(); y <= fp.maxY(); y++) {
                    require(Vars.world.build(x, y) == b, "BUILDING_UNKNOWN", "建筑足迹不一致 " + x + "," + y);
                }
            }
            row.put("id", b.id).put("enabled", b.enabled).put("timeScale", b.timeScale())
                .put("footprint", fp.toJson()).put("insulated", b.block.insulated);
            if (mining != null) {
                mining.budget().check();
                Set<Integer> neighbors = new TreeSet<>();
                for (int x = fp.minX() - 1; x <= fp.maxX() + 1; x++) {
                    for (int y = fp.minY() - 1; y <= fp.maxY() + 1; y++) {
                        if (!bounds.contains(x, y) || fp.inboundRotation(x, y) < 0) continue;
                        Building neighbor = Vars.world.build(x, y);
                        if (neighbor != null) neighbors.add(neighbor.id);
                    }
                }
                Jval ids = arr();
                neighbors.forEach(ids::add);
                row.put("neighborIds", ids).put("neighborhoodComplete", complete(bounds, fp))
                    .put("inCorePool", b.items == team.data().core().items);
                if (b.team == team && (isPlant(b.block.name) || b.block instanceof Drill)) {
                    require(b.items != null, "INVENTORY_UNKNOWN", b.block.name);
                    Jval inventory = obj();
                    for (Item item : Vars.content.items()) {
                        int amount = b.items.get(item);
                        require(amount >= 0, "INVENTORY_UNKNOWN", item.name);
                        if (amount > 0) inventory.put("item:" + item.name, amount);
                    }
                    row.put("storedItems", inventory);
                }
            }
            if (b.team == team && isPlant(b.block.name)) {
                row.put("receivePorts", ports(b, fp, inputs(b.block.name), bounds, reserved));
            }
            if (b.team == team && b instanceof Drill.DrillBuild drill && DRILLS.contains(b.block.name)) {
                row.put("dryOre", existingDryOre(drill));
            }
            if (b.team == team && b.block == Blocks.conveyor && b instanceof Conveyor.ConveyorBuild belt) {
                require(belt.ids != null && belt.len >= 0 && belt.len <= belt.ids.length && Float.isFinite(belt.minitem),
                    "EXISTING_FLOW_UNKNOWN", b.block.name);
                Jval cargo = arr();
                for (int i = 0; i < belt.len; i++) {
                    require(belt.ids[i] != null, "EXISTING_FLOW_UNKNOWN", b.block.name);
                    cargo.add("item:" + belt.ids[i].name);
                }
                row.put("cargo", cargo).put("minItemPosition", belt.minitem);
            }
            if (b.team == team && b.block == Blocks.junction && b instanceof Junction.JunctionBuild crossing) {
                // 官方 160.9 的 indexes 有五槽，但只有四条方向队列。尾部残值不计入在途库存。
                require(crossing.buffer != null && crossing.buffer.indexes.length >= 4 && crossing.buffer.buffers.length == 4,
                    "EXISTING_FLOW_UNKNOWN", b.block.name);
                Jval buffered = arr(), cargo = arr();
                for (int d = 0; d < 4; d++) {
                    int count = crossing.buffer.indexes[d];
                    long[] entries = crossing.buffer.buffers[d];
                    require(entries != null && count >= 0 && count <= entries.length, "EXISTING_FLOW_UNKNOWN", b.block.name);
                    buffered.add(count);
                    if (mining == null) continue;
                    Jval lane = arr();
                    for (int i = 0; i < count; i++) {
                        Item item = Vars.content.item(BufferItem.item(entries[i]));
                        require(item != null, "EXISTING_FLOW_UNKNOWN", b.block.name);
                        lane.add("item:" + item.name);
                    }
                    cargo.add(lane);
                }
                row.put("bufferedByDirection", buffered);
                if (mining != null) row.put("cargoByDirection", cargo);
            }
            // 只给出电网成员、原生连线和额定字段。实际负荷、拓扑闭合及供电余量由电力核验判定。
            row.put("hasPower", b.block.hasPower);
            if (b.block.hasPower) {
                row.put("connectedPower", b.block.connectedPower);
                if (b.block instanceof PowerNode node) row.put("laserRange", node.laserRange).put("maxNodes", node.maxNodes);
                if (b.block.consPower != null) row.put("usagePerTick", b.block.consPower.usage);
                if (b.power == null || b.power.graph == null) {
                    row.put("graphId", Jval.NULL).put("powerLinks", Jval.NULL);
                } else {
                    Jval links = arr();
                    for (int pos : b.power.links.toArray()) links.add(coordinate(Point2.x(pos), Point2.y(pos)));
                    row.put("graphId", b.power.graph.getID()).put("graphMemberCount", b.power.graph.all.size)
                        .put("powerLinks", links);
                }
            }
        }
    }

    private Jval existingDryOre(Drill.DrillBuild existing) {
        if (existing.dominantItem == null || existing.dominantItems <= 0 || existing.timeScale() != 1f
            || existing.liquids == null || existing.liquids.get(mindustry.content.Liquids.water) != 0f) return Jval.NULL;
        Drill.DrillBuild sample = (Drill.DrillBuild)probe(existing.block, existing.team);
        try {
            sample.tile = existing.tile;
            sample.onProximityUpdate();
            if (sample.dominantItem != existing.dominantItem || sample.dominantItems != existing.dominantItems) return Jval.NULL;
            return obj().put("resourceId", "item:" + sample.dominantItem.name).put("effectiveOreCount", sample.dominantItems);
        } finally {
            sample.tile = null;
        }
    }

    private Map<Site, Jval> drillSites(Team team, Bounds bounds, Reservations reserved, Jval rows, Capture mining) {
        Map<Site, Jval> sites = new LinkedHashMap<>();
        for (String name : DRILLS) {
            Block block = Vars.content.block(name);
            if (!(block instanceof Drill drill) || !allowed(drill)) continue;
            require(probe(drill, team) instanceof Drill.DrillBuild, "CONTENT_UNKNOWN", name);
            Drill.DrillBuild sample = (Drill.DrillBuild)probe(drill, team);
            try {
                for (int x = bounds.x(); x < bounds.x() + bounds.width(); x++) {
                    for (int y = bounds.y(); y < bounds.y() + bounds.height(); y++) {
                        if (mining != null && ((y - bounds.y()) & 63) == 0) mining.budget().check();
                        Footprint fp = computeFootprint(x, y, drill.size);
                        if (!fp.inside(bounds) || reserved.intersects(fp)) continue;
                        if (mining != null && !complete(bounds, fp)) continue;
                        boolean free = true;
                        for (int i = fp.minX(); i <= fp.maxX(); i++) {
                            for (int j = fp.minY(); j <= fp.maxY(); j++) {
                                Tile cell = Vars.world.tile(i, j);
                                if (cell.build != null || cell.block() != Blocks.air) free = false;
                            }
                        }
                        if (!free) continue;
                        // 让原生 Drill.countOre 决定低优先级矿、同数并列和不可采矿的归属。
                        sample.tile = Vars.world.tile(x, y);
                        sample.onProximityUpdate();
                        Item ore = sample.dominantItem;
                        if (ore == null || !ORES.contains("item:" + ore.name) || !Build.validPlace(drill, team, x, y, 0)) continue;
                        Jval effective = arr(), outlets = arr();
                        for (int i = fp.minX() - 1; i <= fp.maxX() + 1; i++) {
                            for (int j = fp.minY() - 1; j <= fp.maxY() + 1; j++) {
                                if (!bounds.contains(i, j)) continue;
                                Tile cell = Vars.world.tile(i, j);
                                if (fp.contains(i, j)) {
                                    if (drill.canMine(cell) && drill.getDrop(cell) == ore) effective.add(coordinate(i, j));
                                } else if (fp.inboundRotation(i, j) >= 0 && cell.build == null
                                    && availableTransport(cell, team, (fp.inboundRotation(i, j) + 2) & 3, reserved) != null) {
                                    outlets.add(coordinate(i, j));
                                }
                            }
                        }
                        float multiplier = drill.drillMultipliers.get(ore, 1f);
                        require(effective.asArray().size == sample.dominantItems && sample.dominantItems > 0
                            && positive(drill.drillTime) && positive(multiplier) && positive(drill.getDrillTime(ore))
                            && Float.isFinite(drill.hardnessDrillMultiplier) && drill.hardnessDrillMultiplier >= 0 && ore.hardness >= 0,
                            "MINING_RATE_UNKNOWN", name + " " + x + "," + y);
                        Jval row = coordinate(x, y).put("drillBlockId", name).put("resourceId", "item:" + ore.name)
                            .put("footprint", fp.toJson()).put("outletTiles", outlets).put("effectiveOreTiles", effective)
                            .put("effectiveOreCount", sample.dominantItems)
                            .put("nativeMultiplier", multiplier).put("baseTicks", drill.drillTime)
                            .put("hardnessTicksPerHardness", drill.hardnessDrillMultiplier).put("hardness", ore.hardness)
                            .put("nativeDrillTicks", drill.getDrillTime(ore));
                        sites.put(new Site(name, x, y), row);
                        rows.add(row);
                    }
                }
            } finally {
                sample.tile = null;
            }
        }
        return sites;
    }

    /** 与 get_production_chain 共用原版提取器，但在本帧重读，不信任早先缓存的配方。 */
    private Jval recipeEvidence(Team team, List<String> products) {
        Jval result = arr();
        List<String> blocks = new ArrayList<>();
        if (products.contains("item:graphite")) blocks.add(PRESS);
        if (products.contains("item:silicon")) blocks.addAll(List.of(SMELTER, GENERATOR));
        if (blocks.isEmpty()) return result;
        VanillaKnowledgeProvider nativeContent = new VanillaKnowledgeProvider();
        for (String name : blocks) {
            String id = GENERATOR.equals(name) ? FUEL_RECIPE : "block:" + name + "/craft";
            List<Recipe> matches = nativeContent.allRecipes().stream().filter(r -> r.id().equals(id)).toList();
            float scale = probe(Vars.content.block(name), team).timeScale();
            require(matches.size() == 1 && positive(scale), "RECIPE_UNKNOWN", id);
            result.add(obj().put("blockId", name).put("producer", matches.get(0).toJson()).put("timeScale", scale));
        }
        return result;
    }

    /** 只在独占的未入组探针上逐一触发已知原版检查。每次补足独立样本，防止前一项把煤扣光掩盖后一项。 */
    private Jval fuelEvidence(ConsumeGenerator generator, Team team) {
        Item coal = Items.coal;
        if (coal == null || generator != Blocks.combustionGenerator || !generator.hasItems || !generator.consumesItem(coal)
            || generator.filterLiquid != null || !(generator.filterItem instanceof ConsumeItemFlammable)
            || !positive(generator.itemDuration) || generator.itemDurationMultipliers == null
            || generator.consumers == null || generator.consumers.length < 1 || generator.consumers.length > 2) return Jval.NULL;
        float durationMultiplier = generator.itemDurationMultipliers.get(coal, 1f);
        // CMP 以原生配方周期和新机 timeScale 分账。额外燃料时长或效率倍率不能伪装成时间倍率。
        if (durationMultiplier != 1f) return Jval.NULL;
        Building sample = probe(generator, team);
        Jval checks = arr();
        int total = 0, selectors = 0;
        try {
            for (Consume check : generator.consumers) {
                boolean selector = check == generator.filterItem;
                if (!(check instanceof ConsumeItemFilter filter) || check.optional || check.booster
                    || check.getClass() != (selector ? ConsumeItemFlammable.class : ConsumeItemExplode.class)
                    || filter.filter == null || filter.filter.get(coal) != selector) return Jval.NULL;
                sample.items.set(coal, 3);
                if (filter.getConsumed(sample) != (selector ? coal : null) || filter.efficiency(sample) != 1f) return Jval.NULL;
                if (selector) {
                    selectors++;
                    if (filter.itemEfficiencyMultiplier(coal) != 1f || filter.efficiencyMultiplier(sample) != 1f) return Jval.NULL;
                }
                int before = sample.items.get(coal);
                filter.trigger(sample);
                int consumed = before - sample.items.get(coal);
                if (consumed != (selector ? 1 : 0)) return Jval.NULL;
                total += consumed;
                checks.add(obj().put("consumer", check.getClass().getSimpleName()).put("filterItem", selector)
                    .put("matchesCoal", selector).put("consumed", consumed));
            }
            if (selectors != 1 || total <= 0) return Jval.NULL;
            sample.items.set(coal, 3);
            sample.consume();
            if (3 - sample.items.get(coal) != total) return Jval.NULL;
            return obj().put("checks", checks).put("consumed", total).put("itemDurationTicks", generator.itemDuration)
                .put("durationMultiplier", durationMultiplier).put("efficiencyMultiplier", generator.filterItem.itemEfficiencyMultiplier(coal));
        } finally {
            sample.items.clear();
        }
    }

    private static void checkFreshness(Jval current, Jval params) {
        Jval previous = object(params, "snapshotRef"), ref = current.get("snapshotRef");
        Jval origin = object(previous, "source"), source = ref.get("source");
        require("bridge".equals(text(origin, "kind")) && source.getString("bridgeInstanceId").equals(text(origin, "bridgeInstanceId"))
            && source.getString("worldSessionId").equals(text(origin, "worldSessionId")),
            "WORLD_SESSION_CHANGED", "实例或世界会话已变化");
        require(integer(previous, "schemaVersion") == 1 && "CURRENT".equals(text(previous, "status"))
            && array(previous, "reasonCodes", 0, 0).asArray().isEmpty(), "SNAPSHOT_EXPIRED", "无效的快照状态");
        Jval sampled = previous.get("sampledTick");
        require(sampled != null && sampled.isNumber() && sampled.asDouble() == sampled.asLong() && sampled.asLong() >= 0
            && sampled.asLong() <= current.get("sampledTick").asLong() && params.has("sectorId")
            && stringifyCompact(current.get("sectorId")).equals(stringifyCompact(params.get("sectorId"))),
            "SNAPSHOT_EXPIRED", "采样时间或区块不一致");
        for (String field : List.of("gameVersion", "rulesFingerprint", "contentDataDigest", "mapFingerprint")) {
            require(ref.getString(field).equals(text(previous, field)), "STALE", field);
        }
        require(identity(ref, current.get("sectorId"), sampled.asLong()).equals(text(previous, "snapshotId")),
            "SNAPSHOT_EXPIRED", "快照身份不符");
    }

    Jval check(BridgeDispatcher dispatcher, Jval params) {
        Frame frame = sample(dispatcher, params, null);
        checkFreshness(frame.json(), params);
        Set<String> reasons = new TreeSet<>();
        List<PlacementInput> inputs = new ArrayList<>();
        validateLayout(frame, params, inputs, reasons, false);
        require(!inputs.isEmpty(), "INVALID_PARAMS", "缺少新建项");
        var preflight = BlueprintPreflight.checkIndustrialPlacements(inputs, frame.team(), frame.bounds(),
            frame.reserved().cells(), frame.reserved().counts(), reasons);
        Jval result = obj();
        for (String field : List.of("schemaVersion", "snapshotRef", "source", "sectorId", "sampledTick")) {
            result.put(field, frame.json().get(field));
        }
        return result.put("status", reasons.isEmpty() ? "CURRENT" : "UNKNOWN")
            .put("checkedSnapshotId", params.get("snapshotRef").get("snapshotId"))
            .put("checkedLayout", obj().put("placements", params.get("placements")).put("links", params.get("links")))
            .put("reasonCodes", stringArray(List.copyOf(reasons))).put("readOnly", true)
            .put("modifiesWorld", false).put("queuedCount", 0).put("canPlace", reasons.isEmpty() && preflight.allValid())
            .put("proofScope", "industrial_placement_ore_ports_cost_only").put("preflight", preflight.toJson());
    }

    Jval checkMining(BridgeDispatcher dispatcher, Jval request, Capture capture, String expectedId, Jval layout, Jval result) {
        Frame frame = sample(dispatcher, request, capture);
        require(expectedId.equals(frame.json().get("snapshotRef").getString("snapshotId")),
            "STALE", "同一冻结依据下的库存、队列、占位、规则、内容或空间事实已变化");
        Set<String> reasons = new TreeSet<>();
        List<PlacementInput> inputs = new ArrayList<>();
        Jval outlets = validateLayout(frame, layout, inputs, reasons, true);
        require(!inputs.isEmpty(), "INVALID_PARAMS", "缺少新建项");
        capture.budget().check();
        var preflight = BlueprintPreflight.checkIndustrialPlacements(inputs, frame.team(), frame.bounds(),
            frame.reserved().cells(), frame.reserved().counts(), reasons);
        return result.put("status", reasons.isEmpty() ? "CURRENT" : "UNKNOWN")
            .put("checkedLayout", obj().put("placements", layout.get("placements")).put("links", layout.get("links")))
            .put("reasonCodes", stringArray(List.copyOf(reasons))).put("canPlace", reasons.isEmpty() && preflight.allValid())
            .put("outlets", outlets).put("preflight", preflight.toJson());
    }

    private record Link(Facility from, Facility to, String item, int direction) {}

    /** 全部端点以 facilityId 绑定到本帧实体或本组待建项，禁止另传“可接收”布尔值。 */
    private Jval validateLayout(Frame frame, Jval params, List<PlacementInput> inputs, Set<String> reasons, boolean mining) {
        Jval products = frame.json().get("products");
        if (contains(products, "item:silicon")) {
            if (frame.json().get("coalFuel").isNull()) reasons.add("COAL_FUEL_UNKNOWN");
            if (frame.json().get("generatorPower").isNull()) reasons.add("GENERATOR_POWER_UNKNOWN");
        }
        boolean joint = mining && frame.json().get("schemaVersion").asInt() == 3;
        Map<String, String> targets = new HashMap<>();
        boolean multi = joint && frame.json().get("scan").has("minimumBounds");
        Map<Integer, Integer> selected = new HashMap<>();
        Map<String, Jval> claims = new LinkedHashMap<>();
        Set<Integer> claimed = new HashSet<>();
        if (joint) for (Jval tile : frame.json().get("scan").get("oreTiles").asArray()) {
            selected.put(Point2.pack(integer(tile, "x"), integer(tile, "y")), tile.getInt("clusterId", -1));
        }
        Map<String, Facility> facilities = new LinkedHashMap<>();
        CoreBlock.CoreBuild core = frame.core();
        facilities.put("core", new Facility("core", core.block, core.tileX(), core.tileY(), core.rotation, null, core.id));
        Set<Integer> reused = new HashSet<>();
        for (Jval raw : array(params, "placements", 1, mining ? IndustrialMiningSnapshot.MAX_PLACEMENTS : MAX_PLACEMENTS).asArray()) {
            onlyKeys(raw, joint ? Set.of("facilityId", "blockId", "position", "rotation", "reusedExisting", "resourceId", "buildingId", "bridgeTargetId")
                : mining ? Set.of("facilityId", "blockId", "position", "rotation", "reusedExisting", "resourceId", "buildingId")
                : Set.of("facilityId", "blockId", "position", "rotation", "reusedExisting", "resourceId"));
            String id = text(raw, "facilityId"), name = text(raw, "blockId");
            if (mining) require(id.length() <= 128, "INVALID_PLACEMENT", "设施标识超长");
            Jval position = object(raw, "position");
            onlyKeys(position, Set.of("x", "y"));
            int x = integer(position, "x"), y = integer(position, "y"), rotation = integer(raw, "rotation");
            if (joint && raw.has("bridgeTargetId")) {
                require(name.equals("bridge-conveyor"), "INVALID_BRIDGE", id);
                targets.put(id, text(raw, "bridgeTargetId"));
            }
            require((joint ? JOINT : BLOCKS).contains(name) && !facilities.containsKey(id) && frame.bounds().contains(x, y)
                && rotation >= 0 && rotation <= 3, "INVALID_PLACEMENT", id);
            Block block = Vars.content.block(name);
            require(block.rotate || rotation == 0, "INVALID_ROTATION", id);
            require(!raw.has("resourceId") || block instanceof Drill, "INVALID_PARAMS", "只有钻头指定开采矿种");
            if (PRESS.equals(name) && !contains(products, "item:graphite")
                || (SMELTER.equals(name) || GENERATOR.equals(name)) && !contains(products, "item:silicon")) {
                reasons.add("PRODUCT_MISMATCH");
            }
            Footprint fp = computeFootprint(x, y, block.size);
            require(fp.inside(frame.bounds()), "OUTSIDE_SNAPSHOT", id);
            require(!raw.has("reusedExisting") || raw.get("reusedExisting").isBoolean(), "INVALID_PARAMS", id);
            boolean reuse = raw.getBool("reusedExisting", false);
            if (mining) require(reuse == raw.has("buildingId"), "REUSED_PLACEMENT_MISMATCH", id);
            Building existing = reuse ? Vars.world.build(x, y) : null;
            if (reuse) {
                if (joint) require(existing != null && !existing.damaged() && !(block instanceof ItemBridge),
                    "REUSED_PLACEMENT_MISMATCH", id);
                require(existing != null && existing.team == frame.team() && existing.block == block && existing.enabled
                    && existing.tileX() == x && existing.tileY() == y && existing.rotation == rotation
                    && (!mining || integer(raw, "buildingId") == existing.id)
                    && reused.add(existing.id), "REUSED_PLACEMENT_MISMATCH", id);
                if (frame.reserved().intersects(fp)) reasons.add("BUILD_QUEUE_CONFLICT");
                if (isPlant(name) && existing.timeScale() != probe(block, frame.team()).timeScale()) reasons.add("RECIPE_TIME_MISMATCH");
            } else {
                inputs.add(new PlacementInput(name, x, y, rotation));
            }
            String ore = null;
            if (block instanceof Drill) {
                ore = text(raw, "resourceId");
                if (mining) require(ORES.contains(ore), "ORE_MISMATCH", id);
                Jval site = existing instanceof Drill.DrillBuild d ? existingDryOre(d) : frame.sites().get(new Site(name, x, y));
                if (joint) {
                    require(contains(products, ore), "ORE_MISMATCH", id);
                    Jval cells = arr();
                    Drill drill = (Drill)block;
                    for (int tx = fp.minX(); tx <= fp.maxX(); tx++) for (int ty = fp.minY(); ty <= fp.maxY(); ty++) {
                        Tile tile = Vars.world.tile(tx, ty);
                        if (drill.canMine(tile) && drill.getDrop(tile) != null && ore.equals("item:" + drill.getDrop(tile).name)) {
                            require(selected.containsKey(tile.pos()), "ORE_MISMATCH", id);
                            if (multi && !reuse) {
                                require(claimed.add(tile.pos()), "DUPLICATE_ORE_TILE", id);
                                cells.add(coordinate(tx, ty).put("clusterId", selected.get(tile.pos()).intValue()));
                            }
                        }
                    }
                    if (multi && !reuse) {
                        require(site != null && ore.equals(site.getString("resourceId")) && cells.asArray().size > 0
                            && cells.asArray().size == integer(site, "effectiveOreCount"), "ORE_MISMATCH", id);
                        claims.put(id, cells);
                    }
                }
                if (site == null || site.isNull() || !ore.equals(site.getString("resourceId")) || !ORES.contains(ore)) {
                    reasons.add("ORE_MISMATCH");
                }
            }
            facilities.put(id, new Facility(id, block, x, y, rotation, ore, existing == null ? null : existing.id));
        }
        if (joint) {
            var trace = IndustrialOutletTrace.traceJoint(frame.team(), frame.bounds(), facilities.values(), targets);
            Set<IndustrialOutletTrace.Edge> declared = new HashSet<>();
            for (Jval raw : array(params, "links", 1, IndustrialMiningSnapshot.MAX_LINKS).asArray()) {
                onlyKeys(raw, Set.of("fromFacilityId", "toFacilityId", "resourceId"));
                if (!declared.add(new IndustrialOutletTrace.Edge(text(raw, "fromFacilityId"), text(raw, "toFacilityId"),
                    text(raw, "resourceId")))) reasons.add("DUPLICATE_LINK");
            }
            if (!declared.equals(trace.edges())) reasons.add("OUTLET_LINK_MISMATCH");
            for (Jval product : products.asArray()) {
                if (trace.outlets().stream().noneMatch(o -> o.resourceId().equals(product.asString()))) reasons.add("CORE_INPUT_MISSING");
            }
            for (var edge : trace.edges()) {
                Facility from = facilities.get(edge.from()), to = facilities.get(edge.to());
                int direction = to.footprint().inboundRotation(from.x(), from.y());
                if (to.existing() == core && !accepts(frame, from, to, edge.resourceId(), direction)) reasons.add("PORT_REJECTED");
                if (to.transport() && to.existing() != null) {
                    if (!from.transport()) direction = (from.footprint().inboundRotation(to.x(), to.y()) + 2) & 3;
                    checkExistingTransport(frame, from, to, edge.resourceId(), direction, reasons);
                }
            }
            if (multi) return trace.withMiningClaims(claims, core.id,
                frame.json().get("scan").get("clusters").asArray().size, reasons);
            return trace.toJson();
        }
        // CMP 硅线固定保留两个独立燃料接收端。供电、负荷和电网连通仍由电力核验负责。
        if (contains(products, "item:silicon")
            && facilities.values().stream().filter(f -> GENERATOR.equals(f.block().name)).count() != 2) {
            reasons.add("GENERATOR_INPUT_MISSING");
        }

        Map<Facility, List<Link>> incoming = new HashMap<>(), outgoing = new HashMap<>();
        Set<Link> distinct = new HashSet<>();
        for (Jval raw : array(params, "links", 1, mining ? IndustrialMiningSnapshot.MAX_LINKS : MAX_LINKS).asArray()) {
            onlyKeys(raw, Set.of("fromFacilityId", "toFacilityId", "resourceId"));
            Facility from = facilities.get(text(raw, "fromFacilityId")), to = facilities.get(text(raw, "toFacilityId"));
            String item = text(raw, "resourceId");
            require(from != null && to != null && from != to && (ORES.contains(item) || PRODUCTS.contains(item)),
                "INVALID_LINK", item);
            int direction = from.transport() ? to.footprint().inboundRotation(from.x(), from.y())
                : from.footprint().inboundRotation(to.x(), to.y());
            if (direction >= 0 && !from.transport()) direction = (direction + 2) & 3;
            if (direction < 0 || !from.transport() && !to.transport()
                || from.belt() && from.rotation() != direction || to.belt() && to.rotation() == ((direction + 2) & 3)) {
                reasons.add("BELT_DIRECTION_MISMATCH");
            }
            if (!from.transport() && !item.equals(from.output())) reasons.add("OUTPUT_MISMATCH");
            if (!to.transport() && !accepts(frame, from, to, item, direction)) reasons.add("PORT_REJECTED");
            if (direction >= 0 && to.transport() && to.existing() != null) {
                checkExistingTransport(frame, from, to, item, direction, reasons);
            }
            Link link = new Link(from, to, item, direction);
            if (!distinct.add(link)) reasons.add("DUPLICATE_LINK");
            incoming.computeIfAbsent(to, ignored -> new ArrayList<>()).add(link);
            outgoing.computeIfAbsent(from, ignored -> new ArrayList<>()).add(link);
        }

        for (Facility f : facilities.values()) {
            List<Link> in = incoming.getOrDefault(f, List.of()), out = outgoing.getOrDefault(f, List.of());
            Set<String> received = new HashSet<>();
            for (Link link : in) received.add(link.item());
            if (f.block() == core.block) {
                for (Jval product : products.asArray()) if (!received.contains(product.asString())) reasons.add("CORE_INPUT_MISSING");
            } else if (f.belt()) {
                if (received.size() != 1 || out.size() != 1 || !received.contains(out.get(0).item())) reasons.add("BELT_MATERIAL_MISMATCH");
            } else if (f.junction()) {
                Set<Integer> axes = new HashSet<>();
                if (in.isEmpty() || in.size() != out.size()) reasons.add("JUNCTION_AXIS_MISMATCH");
                for (Link link : in) {
                    if (!axes.add(link.direction() & 1) || out.stream().noneMatch(next ->
                        next.direction() == link.direction() && next.item().equals(link.item()))) reasons.add("JUNCTION_AXIS_MISMATCH");
                }
            } else {
                if (isPlant(f.block().name) && !received.equals(Set.copyOf(inputs(f.block().name)))) reasons.add("INPUT_MISSING");
                if (f.output() != null && out.isEmpty()) reasons.add("OUTPUT_MISSING");
            }
        }
        // 从真实接收端按物料逆向走。交叉器只能沿原轴穿越，不给无出口环路或跨用途共钻提供凭据。
        Set<Link> bound = new HashSet<>();
        Map<Facility, String> uses = new HashMap<>();
        for (Facility sink : facilities.values()) {
            if (sink.transport()) continue;
            String purpose = mining ? sink.id() : GENERATOR.equals(sink.block().name) ? GENERATOR + "/" + sink.id() : sink.block().name;
            ArrayDeque<Link> pending = new ArrayDeque<>(incoming.getOrDefault(sink, List.of()));
            while (!pending.isEmpty()) {
                Link link = pending.removeFirst();
                if (!bound.add(link)) continue;
                Facility source = link.from();
                if (source.block() instanceof Drill) {
                    String previous = uses.putIfAbsent(source, purpose);
                    if (previous != null && !previous.equals(purpose)) reasons.add("AMBIGUOUS_DRILL_USE");
                }
                if (!source.transport()) continue;
                for (Link before : incoming.getOrDefault(source, List.of())) {
                    if (before.item().equals(link.item()) && (!source.junction() || before.direction() == link.direction())) {
                        pending.addLast(before);
                    }
                }
            }
        }
        if (bound.size() != distinct.size()) reasons.add("UNBOUND_ROUTE");
        if (!mining) return Jval.NULL;
        // 独立从最终占地重建，不把调用方的边表当作邻接真相。
        var trace = IndustrialOutletTrace.trace(frame.team(), frame.bounds(), facilities.values());
        Set<IndustrialOutletTrace.Edge> declared = new HashSet<>();
        for (Link link : distinct) declared.add(new IndustrialOutletTrace.Edge(link.from().id(), link.to().id(), link.item()));
        if (!trace.edges().equals(declared)) reasons.add("OUTLET_LINK_MISMATCH");
        return trace.toJson();
    }

    private void checkExistingTransport(Frame frame, Facility from, Facility to, String resource, int direction,
                                        Set<String> reasons) {
        if (to.existing() instanceof Junction.JunctionBuild junction) {
            // 旧交叉器只复用可证明空闲的对应方向。对面邻接由整组的直通边核验，不能虚构已建邻居。
            if (junction.buffer.indexes[direction] != 0 || !junction.buffer.accepts(direction)) {
                reasons.add("EXISTING_FLOW_UNKNOWN");
            }
            return;
        }
        if (!(to.existing() instanceof Conveyor.ConveyorBuild belt)) {
            reasons.add("PORT_REJECTED");
            return;
        }
        Item item = Vars.content.item(resource.substring(5));
        for (int i = 0; i < belt.len; i++) if (belt.ids[i] != item) reasons.add("BELT_MATERIAL_MISMATCH");
        if (from.existing() != null) {
            if (!belt.acceptItem(from.existing(), item)) reasons.add("PORT_REJECTED");
            return;
        }
        if (!from.transport() && from.output() == null) {
            reasons.add("OUTPUT_MISMATCH");
            return;
        }
        // 待建多格建筑的中心仍是空气，原生接收判断需要实际相邻的那一格作为来料边。
        Building sender = probe(from.block(), frame.team());
        try {
            sender.tile = belt.tile.nearby((direction + 2) & 3);
            sender.rotation = from.rotation();
            if (sender.tile == null || !belt.acceptItem(sender, item)) reasons.add("PORT_REJECTED");
        } finally {
            sender.tile = null;
        }
    }

    private boolean accepts(Frame frame, Facility from, Facility to, String resource, int direction) {
        if (!from.transport() || direction < 0) return false;
        if (to.existing() == frame.core()) {
            if (!contains(frame.json().get("products"), resource)) return false;
        } else if (!isPlant(to.block().name) || !inputs(to.block().name).contains(resource)) return false;
        Building receiver = to.existing() == null ? probe(to.block(), frame.team()) : to.existing();
        return nativeAccepts(receiver, from.block(), Vars.world.tile(from.x(), from.y()), direction, resource);
    }

    private static void onlyKeys(Jval row, Set<String> allowed) {
        require(row != null && row.isObject(), "INVALID_PARAMS", "布局条目必须是对象");
        for (String key : row.asObject().keys()) {
            require(allowed.contains(key), "INVALID_PARAMS", "布局含未定义字段");
        }
    }

    private static Jval object(Jval parent, String key) {
        Jval value = parent != null && parent.isObject() ? parent.get(key) : null;
        require(value != null && value.isObject(), "INVALID_PARAMS", key);
        return value;
    }

    private static Jval array(Jval parent, String key, int min, int max) {
        Jval value = parent != null && parent.isObject() ? parent.get(key) : null;
        require(value != null && value.isArray() && value.asArray().size >= min && value.asArray().size <= max,
            "INVALID_PARAMS", key);
        return value;
    }

    private static String text(Jval parent, String key) {
        Jval value = parent != null && parent.isObject() ? parent.get(key) : null;
        require(value != null && value.isString() && !value.asString().isBlank()
            && value.asString().equals(value.asString().trim()), "INVALID_PARAMS", key);
        return value.asString();
    }

    private static int integer(Jval parent, String key) {
        Jval value = parent != null && parent.isObject() ? parent.get(key) : null;
        require(value != null && value.isNumber() && value.asInt() == value.asDouble(), "INVALID_PARAMS", key);
        return value.asInt();
    }

    private static boolean positive(float value) {
        return Float.isFinite(value) && value > 0;
    }

    private static void require(boolean condition, String code, String detail) {
        if (!condition) throw new BridgeDispatcher.BridgeException(code, detail);
    }
}

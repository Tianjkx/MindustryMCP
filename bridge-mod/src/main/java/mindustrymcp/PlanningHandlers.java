package mindustrymcp;

import arc.math.geom.Point2;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.core.Version;
import mindustry.game.Rules;
import mindustry.game.Team;
import mindustry.type.Item;
import mindustry.world.Block;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.distribution.Junction;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.storage.CoreBlock;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;

/** L2 规划内部只读 Bridge 入口；所有世界采样均由 dispatcher.register 调度到 Arc 主线程。 */
public final class PlanningHandlers {
    private static final int SCHEMA_VERSION = 1;
    static final int MAX_SCOPE_TILES = 4096;
    static final int MAX_CLUSTER_TILES = 2048;
    private static final String BRIDGE_INSTANCE_ID = UUID.randomUUID().toString();
    private static final int[] DX4 = {0, 1, 0, -1};
    private static final int[] DY4 = {-1, 0, 1, 0};

    private PlanningHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("l2_planning.get_snapshot", params -> getSnapshot(dispatcher, params));
        dispatcher.register("l2_planning.evaluate_drill_grid", params -> evaluateDrillGrid(dispatcher, params));
        dispatcher.register("l2_planning.analyze_route_grid", params -> analyzeRouteGrid(dispatcher, params));
        dispatcher.register("l2_planning.check_placements", params -> checkPlacements(dispatcher, params));
        // 工业快照与预检共用同一套只读探针。不得在主线程嵌套 dispatch 等待自身。
        IndustrialPlanningSnapshot industrial = new IndustrialPlanningSnapshot();
        dispatcher.register("l2_planning.get_industrial_snapshot", params -> industrial.capture(dispatcher, params));
        dispatcher.register("l2_planning.check_industrial_placements", params -> industrial.check(dispatcher, params));
        dispatcher.miningSnapshots.register(dispatcher, industrial);
    }

    record TilePos(int x, int y) implements Comparable<TilePos> {
        @Override
        public int compareTo(TilePos other) {
            int byX = Integer.compare(x, other.x);
            return byX != 0 ? byX : Integer.compare(y, other.y);
        }
    }

    record Bounds(int x, int y, int width, int height, int requestedX, int requestedY,
                  int requestedWidth, int requestedHeight, boolean clipped) {
        boolean contains(int px, int py) {
            return px >= x && py >= y && px < x + width && py < y + height;
        }
        long area() {
            return (long) width * height;
        }
        /** 真实地图边界外没有邻格，采样边界外仍可能有矿或建筑。 */
        boolean coversNeighbors(int left, int bottom, int right, int top, int worldWidth, int worldHeight) {
            return (left > x || x == 0) && (bottom > y || y == 0)
                && (right + 1 < x + width || x + width == worldWidth)
                && (top + 1 < y + height || y + height == worldHeight);
        }
    }

    private record BridgeLink(Integer position, Integer x, Integer y, boolean linkValid, String reasonCode) {}

    /** 快照格只保存 primitive 与字符串，不保存 Tile、Building、Block 或 Team。 */
    private record TileFact(int x, int y, String floor, String overlay, String oreName, int oreHardness,
                            String terrainBlock, boolean deepFloor, boolean solid, boolean staticObstacle,
                            String buildingBlock, String buildingTeam, int buildingX, int buildingY,
                            int buildingSize, int rotation, boolean acceptsItems, String filterMode,
                            List<String> acceptedItems, boolean conveyor, boolean junction,
                            boolean itemBridge, boolean core, Integer bridgePosition, Integer bridgeX,
                            Integer bridgeY, boolean bridgeLinkValid, String bridgeReason) {
        String canonical() {
            return x + "," + y + "|" + floor + "|" + overlay + "|" + oreName + "|" + oreHardness
                + "|" + terrainBlock + "|" + deepFloor + "|" + solid + "|" + staticObstacle
                + "|" + buildingBlock + "|" + buildingTeam + "|" + buildingX + "," + buildingY
                + "|" + buildingSize + "|" + rotation + "|" + acceptsItems + "|" + filterMode
                + "|" + String.join(",", acceptedItems) + "|" + bridgePosition + "|" + bridgeX
                + "|" + bridgeY + "|" + bridgeLinkValid + "|" + bridgeReason;
        }
    }

    private record BuildingFact(String block, String team, int x, int y, int size, int rotation,
                                boolean acceptsItems, String filterMode, List<String> acceptedItems,
                                boolean protectedExisting, boolean core, boolean itemBridge,
                                Integer bridgePosition, Integer bridgeX, Integer bridgeY,
                                boolean bridgeLinkValid, String bridgeReason) {
        String canonical() {
            return block + "|" + team + "|" + x + "," + y + "|" + size + "|" + rotation
                + "|" + acceptsItems + "|" + filterMode + "|" + String.join(",", acceptedItems)
                + "|" + protectedExisting + "|" + core + "|" + itemBridge + "|" + bridgePosition
                + "|" + bridgeX + "|" + bridgeY + "|" + bridgeLinkValid + "|" + bridgeReason;
        }
    }

    record OreCell(String oreName, int hardness) {}

    @FunctionalInterface
    interface OreReader {
        OreCell read(int x, int y);
    }

    record OreScan(int seedX, int seedY, String oreName, int hardness, List<TilePos> tiles,
                   int scannedCount, boolean truncated, boolean scanComplete, boolean scopeBoundary) {}

    private record Capture(BridgeDispatcher.SessionSnapshot session, Bounds bounds, List<TileFact> tiles,
                           List<BuildingFact> buildings, OreScan oreScan, int maxScanTiles, int regionScannedCount,
                           boolean regionTruncated, String rulesFingerprint, String contentDataDigest,
                           String mapFingerprint, String snapshotId, String gameVersion) {
        Jval snapshotRef() {
            Jval ref = JsonUtil.obj();
            ref.put("schemaVersion", SCHEMA_VERSION);
            ref.put("snapshotId", snapshotId);
            Jval source = JsonUtil.obj();
            source.put("kind", "bridge");
            source.put("bridgeInstanceId", BRIDGE_INSTANCE_ID);
            source.put("worldSessionId", session.worldSessionId());
            ref.put("source", source);
            ref.put("status", "CURRENT");
            ref.put("sampledTick", session.tick());
            ref.put("rulesFingerprint", rulesFingerprint);
            ref.put("mapFingerprint", mapFingerprint);
            ref.put("contentDataDigest", contentDataDigest);
            ref.put("gameVersion", gameVersion);
            ref.put("reasonCodes", JsonUtil.arr());
            return ref;
        }

        boolean scanComplete() {
            return !regionTruncated && (oreScan == null || oreScan.scanComplete());
        }
    }

    private record FreshResult(Capture current, List<String> staleReasons) {
        boolean stale() {
            return !staleReasons.isEmpty();
        }
    }

    static Jval getSnapshot(BridgeDispatcher dispatcher, Jval params) {
        return getSnapshot(dispatcher, params, null);
    }

    static Jval getSnapshot(BridgeDispatcher dispatcher, Jval params, IndustrialMiningSnapshot.Budget budget) {
        BridgeDispatcher.SessionSnapshot session = currentSession(dispatcher);
        if (!hasWorld(session)) return noWorldResponse(session);
        Capture capture = capture(params, session, budget);
        Jval result = responseBase(capture, capture.scanComplete() ? "CURRENT" : "UNKNOWN",
            capture.scanComplete() ? List.of() : List.of("SCAN_TRUNCATED"));
        result.put("readOnly", true);
        result.put("modifiesWorld", false);
        result.put("worldWidth", Vars.world.width());
        result.put("worldHeight", Vars.world.height());
        result.put("bounds", boundsJson(capture.bounds()));
        result.put("regionScannedCount", capture.regionScannedCount());
        result.put("regionTruncated", capture.regionTruncated());
        result.put("scan", oreScanJson(capture));
        if (budget != null) {
            result.get("bounds").put("maxTiles", IndustrialMiningSnapshot.MAX_TILES);
            result.get("scan").get("bounds").put("maxTiles", IndustrialMiningSnapshot.MAX_TILES);
        }
        result.put("rulesFingerprint", capture.rulesFingerprint());
        result.put("contentDataDigest", capture.contentDataDigest());
        result.put("mapFingerprint", capture.mapFingerprint());
        result.put("tiles", tilesJson(capture.tiles()));
        result.put("buildings", buildingsJson(capture.buildings()));
        result.put("existingFlowE", unknownMeasurement("EXTERNAL_CAPACITY_UNKNOWN"));
        result.put("sharedCapacity", unknownMeasurement("UNSUPPORTED_FLOW_TOPOLOGY"));
        result.put("coreReceiveCapacity", unknownMeasurement("CORE_RECEIVE_UNKNOWN"));
        return result;
    }

    private static Jval evaluateDrillGrid(BridgeDispatcher dispatcher, Jval params) {
        BridgeDispatcher.SessionSnapshot session = currentSession(dispatcher);
        if (!hasWorld(session)) return noWorldResponse(session);
        FreshResult freshness = verifyFresh(params, session);
        if (freshness.stale()) return staleResponse(params, freshness);
        Capture capture = freshness.current();
        Jval result = responseBase(capture, "CURRENT", List.of());
        result.put("readOnly", true);
        result.put("modifiesWorld", false);
        result.put("coordinateOrigin", coordinate(capture.bounds().x(), capture.bounds().y()));
        if (!capture.scanComplete() || capture.oreScan() == null || capture.oreScan().tiles().isEmpty()) {
            result.put("status", "UNKNOWN");
            result.put("reasonCodes", stringArray(capture.regionTruncated()
                || capture.oreScan() != null && capture.oreScan().truncated()
                ? List.of("SCAN_TRUNCATED") : List.of("UNKNOWN_REASON")));
            result.put("evaluation", Jval.NULL);
            result.put("coverageRatio", Jval.NULL);
            return result;
        }

        String drillName = string(params, "drillBlock", "");
        Block selected = Vars.content.block(drillName);
        if (!(selected instanceof Drill drill)) {
            throw new BridgeDispatcher.BridgeException("INVALID_DRILL", "drillBlock 必须是已加载的原生 Drill 方块。");
        }
        Item ore = Vars.content.item(capture.oreScan().oreName());
        if (ore == null) {
            result.put("status", "UNKNOWN");
            result.put("reasonCodes", stringArray(List.of("UNKNOWN_REASON")));
            result.put("evaluation", Jval.NULL);
            result.put("coverageRatio", Jval.NULL);
            return result;
        }

        Set<DrillLayoutEvaluator.TilePos> oreTiles = new TreeSet<>();
        for (TilePos tile : capture.oreScan().tiles()) {
            oreTiles.add(new DrillLayoutEvaluator.TilePos(tile.x() - capture.bounds().x(), tile.y() - capture.bounds().y()));
        }
        Set<DrillLayoutEvaluator.TilePos> blocked = new TreeSet<>();
        Map<DrillLayoutEvaluator.TilePos, String> blockedReasons = new TreeMap<>();
        for (TileFact tile : capture.tiles()) {
            String reason = null;
            if (tile.deepFloor()) reason = "DEEP_LIQUID";
            else if (!tile.buildingBlock().isEmpty()) reason = "EXISTING_BUILDING";
            else if (tile.solid() || tile.staticObstacle()) reason = "BLOCKED_OR_OBSTACLE";
            else if (tile.oreName().equals(capture.oreScan().oreName()) && capture.oreScan().hardness() > drill.tier) {
                reason = "HARDNESS_TOO_HIGH";
            }
            if (reason != null) {
                DrillLayoutEvaluator.TilePos pos = new DrillLayoutEvaluator.TilePos(
                    tile.x() - capture.bounds().x(), tile.y() - capture.bounds().y());
                blocked.add(pos);
                blockedReasons.put(pos, reason);
            }
        }
        DrillLayoutEvaluator.OreGrid grid = new DrillLayoutEvaluator.OreGrid(
            capture.bounds().width(), capture.bounds().height(), ore.name, ore.hardness,
            oreTiles, blocked, blockedReasons);
        DrillLayoutEvaluator.DrillSpec spec = new DrillLayoutEvaluator.DrillSpec(
            drill.name, drill.size, drill.tier, drill.drillTime, drill.hardnessDrillMultiplier,
            drill.drillMultipliers.get(ore, 1f));
        Jval optionsJson = object(params, "options", false);
        DrillLayoutEvaluator.EvaluationOptions options = optionsJson == null
            ? DrillLayoutEvaluator.EvaluationOptions.defaults()
            : new DrillLayoutEvaluator.EvaluationOptions(
                intValue(optionsJson, "minOrePerDrill", 1),
                intValue(optionsJson, "maxDrills", 12),
                intValue(optionsJson, "maxCandidates", 8),
                intValue(optionsJson, "maxSearchTries", 5000),
                intValue(optionsJson, "uncoveredDetailLimit", 100));
        result.put("evaluation", DrillLayoutEvaluator.toJson(DrillLayoutEvaluator.evaluateGrid(grid, spec, options)));
        result.put("cluster", oreScanJson(capture));
        result.put("evaluationScopeComplete", true);
        return result;
    }

    private static Jval analyzeRouteGrid(BridgeDispatcher dispatcher, Jval params) {
        BridgeDispatcher.SessionSnapshot session = currentSession(dispatcher);
        if (!hasWorld(session)) return noWorldResponse(session);
        FreshResult freshness = verifyFresh(params, session);
        if (freshness.stale()) return staleResponse(params, freshness);
        Capture capture = freshness.current();
        Jval result = responseBase(capture, "CURRENT", List.of());
        result.put("readOnly", true);
        result.put("modifiesWorld", false);
        result.put("coordinateOrigin", coordinate(capture.bounds().x(), capture.bounds().y()));
        if (capture.regionTruncated()) {
            result.put("status", "UNKNOWN");
            result.put("reasonCodes", stringArray(List.of("SCAN_TRUNCATED")));
            result.put("analysis", Jval.NULL);
            result.put("scopeComplete", false);
            result.put("existingFlowE", unknownMeasurement("EXTERNAL_CAPACITY_UNKNOWN"));
            result.put("sharedCapacity", unknownMeasurement("UNSUPPORTED_FLOW_TOPOLOGY"));
            result.put("coreReceiveCapacity", unknownMeasurement("CORE_RECEIVE_UNKNOWN"));
            return result;
        }
        Jval start = object(params, "start", true);
        Jval goal = object(params, "goal", true);
        int startWorldX = intValue(start, "x", -1);
        int startWorldY = intValue(start, "y", -1);
        int goalWorldX = intValue(goal, "x", -1);
        int goalWorldY = intValue(goal, "y", -1);
        if (!capture.bounds().contains(startWorldX, startWorldY) || !capture.bounds().contains(goalWorldX, goalWorldY)) {
            throw new BridgeDispatcher.BridgeException("INVALID_ENDPOINT", "start/goal 必须位于请求的 bounds 内。");
        }
        int startX = startWorldX - capture.bounds().x();
        int startY = startWorldY - capture.bounds().y();
        int goalX = goalWorldX - capture.bounds().x();
        int goalY = goalWorldY - capture.bounds().y();

        LogisticsRouteAnalyzer.RouteGrid.Builder grid = LogisticsRouteAnalyzer.RouteGrid.builder(
            capture.bounds().width(), capture.bounds().height());
        boolean hasExistingBridge = false;
        for (TileFact tile : capture.tiles()) {
            int x = tile.x() - capture.bounds().x();
            int y = tile.y() - capture.bounds().y();
            if (tile.itemBridge()) {
                hasExistingBridge = true;
                grid.block(x, y);
            } else if (tile.conveyor()) {
                Block belt = Vars.content.block(tile.buildingBlock());
                grid.existingBelt(x, y, tile.rotation() & 3, tile.buildingBlock(), LogisticsRouteAnalyzer.estimateThroughput(belt));
            } else if (tile.junction()) {
                Block junction = Vars.content.block(tile.buildingBlock());
                grid.existingJunction(x, y, tile.buildingBlock(), LogisticsRouteAnalyzer.estimateThroughput(junction));
            } else if (!tile.buildingBlock().isEmpty() || tile.solid() || tile.staticObstacle()) {
                grid.block(x, y);
            }
            if (tile.core()) grid.goalPassable(x, y);
        }
        Block conveyor = Vars.content.block("conveyor");
        Block junction = Vars.content.block("junction");
        Block bridge = Vars.content.block("item-bridge");
        int bridgeRange = bridge instanceof ItemBridge itemBridge ? itemBridge.range : 0;
        Jval optionsJson = object(params, "options", false);
        boolean allowJunction = boolValue(optionsJson, "allowJunction", true);
        boolean allowBridge = boolValue(optionsJson, "allowBridge", false) && bridgeRange >= 2;
        LogisticsRouteAnalyzer.RouteOptions defaults = LogisticsRouteAnalyzer.RouteOptions.defaults(startX, startY, goalX, goalY);
        LogisticsRouteAnalyzer.RouteOptions options = new LogisticsRouteAnalyzer.RouteOptions(
            startX, startY, goalX, goalY, allowJunction, allowBridge, bridgeRange,
            intValue(optionsJson, "maxExpandedNodes", 12000),
            floatValue(optionsJson, "turnPenalty", 0.12f),
            LogisticsRouteAnalyzer.estimateThroughput(conveyor),
            LogisticsRouteAnalyzer.estimateThroughput(junction),
            LogisticsRouteAnalyzer.estimateThroughput(bridge),
            boolValue(optionsJson, "mergeGoal", false));
        LogisticsRouteAnalyzer.RouteAnalysisResult analysis = LogisticsRouteAnalyzer.analyzeGrid(grid.build(), options);
        result.put("analysis", LogisticsRouteAnalyzer.toJson(analysis));
        result.put("physicalReachability", analysis.reachable() ? "reachable_in_scope" : "unreachable_in_scope");
        result.put("scopeComplete", true);
        result.put("status", analysis.reachable() ? "PARTIAL" : "UNKNOWN");
        List<String> reasons = new ArrayList<>();
        reasons.add("EXTERNAL_CAPACITY_UNKNOWN");
        reasons.add("CORE_RECEIVE_UNKNOWN");
        if (hasExistingBridge) reasons.add("UNSUPPORTED_FLOW_TOPOLOGY");
        result.put("reasonCodes", stringArray(reasons));
        result.put("existingFlowE", unknownMeasurement("EXTERNAL_CAPACITY_UNKNOWN"));
        result.put("usableCapacityU", unknownMeasurement("EXTERNAL_CAPACITY_UNKNOWN"));
        result.put("sharedCapacity", unknownMeasurement("UNSUPPORTED_FLOW_TOPOLOGY"));
        result.put("coreReceiveCapacity", unknownMeasurement("CORE_RECEIVE_UNKNOWN"));
        result.put("existingBridgeTopology", hasExistingBridge ? "UNSUPPORTED" : "NOT_OBSERVED_IN_SCOPE");
        return result;
    }

    private static Jval checkPlacements(BridgeDispatcher dispatcher, Jval params) {
        BridgeDispatcher.SessionSnapshot session = currentSession(dispatcher);
        if (!hasWorld(session)) return noWorldResponse(session);
        FreshResult freshness = verifyFresh(params, session);
        if (freshness.stale()) return staleResponse(params, freshness);
        Capture capture = freshness.current();
        Jval result = responseBase(capture, "CURRENT", List.of());
        result.put("readOnly", true);
        result.put("modifiesWorld", false);
        result.put("proofScope", "current_world_placement_group_overlap_and_cost_only");
        result.put("scopeComplete", !capture.regionTruncated());

        Jval placementsJson = object(params, "placements", true);
        if (!placementsJson.isArray() || placementsJson.asArray().size == 0 || placementsJson.asArray().size > 256) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "placements 必须是 1..256 项的数组。");
        }
        List<BlueprintPreflight.PlacementInput> placements = new ArrayList<>();
        for (Jval placement : placementsJson.asArray()) {
            if (placement == null || !placement.isObject()) {
                throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "每个 placement 必须是 JSON 对象。");
            }
            placements.add(new BlueprintPreflight.PlacementInput(
                string(placement, "blockName", ""), intValue(placement, "x", 0),
                intValue(placement, "y", 0), intValue(placement, "rotation", 0)));
        }
        Team team = resolveTeam(string(params, "team", ""));
        boolean ignoreUnits = boolValue(params, "ignoreUnits", false);
        BlueprintPreflight.PreflightResult preflight = BlueprintPreflight.checkPlacements(placements, team, ignoreUnits);
        result.put("preflight", preflight.toJson());
        return result;
    }

    private static Capture capture(Jval params, BridgeDispatcher.SessionSnapshot session) {
        return capture(params, session, null);
    }

    private static Capture capture(Jval params, BridgeDispatcher.SessionSnapshot session, IndustrialMiningSnapshot.Budget budget) {
        Bounds bounds = readBounds(params, Vars.world.width(), Vars.world.height());
        int scopeLimit = budget == null ? MAX_SCOPE_TILES : IndustrialMiningSnapshot.MAX_TILES;
        int scanLimit = budget == null
            ? Math.max(1, Math.min(MAX_CLUSTER_TILES, intValue(params, "maxScanTiles", MAX_CLUSTER_TILES))) : scopeLimit;
        List<TileFact> tiles = new ArrayList<>();
        Map<String, BuildingFact> buildings = new TreeMap<>();
        int regionScanned = 0;
        boolean regionTruncated = bounds.clipped() || bounds.area() > scopeLimit;
        int scanCount = (int) Math.min(bounds.area(), scopeLimit);
        for (int y = bounds.y(); y < bounds.y() + bounds.height() && regionScanned < scanCount; y++) {
            for (int x = bounds.x(); x < bounds.x() + bounds.width() && regionScanned < scanCount; x++) {
                if (budget != null && (regionScanned & 255) == 0) budget.check();
                Tile tile = Vars.world.tile(x, y);
                regionScanned++;
                if (tile == null) {
                    regionTruncated = true;
                    continue;
                }
                TileFact fact = tileFact(tile);
                tiles.add(fact);
                if (!fact.buildingBlock().isEmpty()) {
                    BuildingFact building = buildingFact(tile);
                    buildings.put(building.x() + "," + building.y() + "|" + building.block(), building);
                }
            }
        }
        if (regionScanned < bounds.area()) regionTruncated = true;
        tiles.sort(Comparator.comparingInt(TileFact::x).thenComparingInt(TileFact::y));
        List<BuildingFact> sortedBuildings = new ArrayList<>(buildings.values());
        sortedBuildings.sort(Comparator.comparingInt(BuildingFact::x).thenComparingInt(BuildingFact::y)
            .thenComparing(BuildingFact::block));

        TilePos seed = readSeed(params);
        OreReader reader = PlanningHandlers::readOreCell;
        if (budget != null) {
            if (regionTruncated) throw new BridgeDispatcher.BridgeException("SCAN_TRUNCATED", "冻结区域必须完整");
            // 整个矩形已按全局 x、y 排序。四邻遍历只读本次投影，禁止越界补采。
            reader = (x, y) -> {
                if (!bounds.contains(x, y)) return null;
                TileFact t = tiles.get((x - bounds.x()) * bounds.height() + y - bounds.y());
                return t.oreName().isEmpty() ? null : new OreCell(t.oreName(), t.oreHardness());
            };
        }
        OreScan oreScan = seed == null ? null : scanOreCluster(
            bounds, seed, scanLimit, Vars.world.width(), Vars.world.height(), reader);
        if (budget != null && oreScan != null) {
            for (TilePos p : oreScan.tiles()) {
                if (!bounds.coversNeighbors(p.x(), p.y(), p.x(), p.y(), Vars.world.width(), Vars.world.height())) {
                    throw new BridgeDispatcher.BridgeException("SCAN_TRUNCATED", "矿簇触及未观察边界");
                }
            }
            budget.check();
        }
        String rulesFingerprint = rulesFingerprint();
        String contentDigest = contentDataDigest();
        String mapFingerprint = mapFingerprint(bounds, tiles, regionScanned, regionTruncated,
            Vars.world.width(), Vars.world.height());
        String version = Version.combined();
        String seedText = seed == null ? "none" : seed.x() + "," + seed.y();
        String snapshotId = sha256(BRIDGE_INSTANCE_ID + "|" + session.worldSessionId() + "|" + session.sectorId()
            + "|" + session.tick() + "|" + seedText + "|" + rulesFingerprint + "|" + contentDigest + "|" + mapFingerprint);
        return new Capture(session, bounds, List.copyOf(tiles), List.copyOf(sortedBuildings), oreScan,
            scanLimit, regionScanned, regionTruncated, rulesFingerprint, contentDigest, mapFingerprint, snapshotId, version);
    }

    /** 有界四邻 BFS；越出声明范围或达到上限都会明确保留为截断未知。 */
    static OreScan scanOreCluster(Bounds bounds, TilePos seed, int maxTiles, int worldWidth, int worldHeight,
                                  OreReader reader) {
        if (bounds == null || seed == null || reader == null || !bounds.contains(seed.x(), seed.y())) {
            return new OreScan(seed == null ? -1 : seed.x(), seed == null ? -1 : seed.y(), "", 0,
                List.of(), 0, false, true, false);
        }
        OreCell seedCell = reader.read(seed.x(), seed.y());
        if (seedCell == null || seedCell.oreName() == null || seedCell.oreName().isBlank()) {
            return new OreScan(seed.x(), seed.y(), "", 0, List.of(), 0, false, true, false);
        }
        Set<TilePos> visited = new HashSet<>();
        ArrayDeque<TilePos> pending = new ArrayDeque<>();
        visited.add(seed);
        pending.add(seed);
        int scanned = 0;
        boolean truncated = false;
        boolean boundary = false;
        while (!pending.isEmpty()) {
            TilePos current = pending.removeFirst();
            scanned++;
            for (int index = 0; index < DX4.length; index++) {
                int x = current.x() + DX4[index];
                int y = current.y() + DY4[index];
                if (x < 0 || y < 0 || x >= worldWidth || y >= worldHeight) continue;
                OreCell next = reader.read(x, y);
                if (next == null || !seedCell.oreName().equals(next.oreName())) continue;
                if (!bounds.contains(x, y)) {
                    boundary = true;
                    truncated = true;
                    continue;
                }
                TilePos position = new TilePos(x, y);
                if (visited.contains(position)) continue;
                if (visited.size() >= Math.max(1, maxTiles)) {
                    truncated = true;
                    continue;
                }
                visited.add(position);
                pending.addLast(position);
            }
            if (scanned >= Math.max(1, maxTiles) && !pending.isEmpty()) {
                truncated = true;
                break;
            }
        }
        List<TilePos> sorted = new ArrayList<>(visited);
        sorted.sort(Comparator.naturalOrder());
        return new OreScan(seed.x(), seed.y(), seedCell.oreName(), seedCell.hardness(),
            List.copyOf(sorted), scanned, truncated, !truncated, boundary);
    }

    private static OreCell readOreCell(int x, int y) {
        Tile tile = Vars.world.tile(x, y);
        Item item = tile == null ? null : tile.drop();
        return item == null ? null : new OreCell(item.name, item.hardness);
    }

    private static TileFact tileFact(Tile tile) {
        Block terrain = tile.block();
        Block overlay = tile.overlay();
        Item drop = tile.drop();
        var build = tile.build;
        Block buildingBlock = build == null ? null : build.block;
        Team team = build == null ? null : build.team;
        boolean acceptsItems = buildingBlock != null && buildingBlock.acceptsItems;
        String filterMode = buildingBlock == null ? "not_applicable" : filterMode(acceptsItems, buildingBlock.itemFilter);
        List<String> accepted = buildingBlock == null ? List.of() : acceptedItems(buildingBlock.itemFilter);
        BridgeLink link = bridgeLink(tile);
        return new TileFact(tile.x, tile.y,
            tile.floor() == null ? "" : tile.floor().name,
            overlay == null ? "" : overlay.name,
            drop == null ? "" : drop.name,
            drop == null ? 0 : drop.hardness,
            terrain == null ? "" : terrain.name,
            tile.floor() != null && tile.floor().isDeep(), tile.solid(), terrain != null && terrain.isStatic(),
            buildingBlock == null ? "" : buildingBlock.name,
            team == null ? "" : team.name,
            build == null ? -1 : build.tileX(), build == null ? -1 : build.tileY(),
            buildingBlock == null ? 0 : buildingBlock.size,
            build == null ? 0 : build.rotation & 3,
            acceptsItems, filterMode, accepted,
            buildingBlock instanceof Conveyor,
            buildingBlock instanceof Junction,
            build instanceof ItemBridge.ItemBridgeBuild,
            buildingBlock instanceof CoreBlock,
            link.position(), link.x(), link.y(), link.linkValid(), link.reasonCode());
    }

    private static BuildingFact buildingFact(Tile tile) {
        var build = tile.build;
        Block block = build.block;
        boolean accepts = block.acceptsItems;
        String mode = filterMode(accepts, block.itemFilter);
        BridgeLink link = bridgeLink(tile);
        return new BuildingFact(block.name, build.team == null ? "" : build.team.name,
            build.tileX(), build.tileY(), block.size, build.rotation & 3, accepts, mode,
            acceptedItems(block.itemFilter), true, block instanceof CoreBlock,
            build instanceof ItemBridge.ItemBridgeBuild, link.position(), link.x(), link.y(),
            link.linkValid(), link.reasonCode());
    }

    /** 直接读取 ItemBridgeBuild.link；不调用 config()，避免 -1 被解包成伪坐标。 */
    private static BridgeLink bridgeLink(Tile tile) {
        if (tile == null || !(tile.build instanceof ItemBridge.ItemBridgeBuild bridgeBuild)
            || !(tile.build.block instanceof ItemBridge itemBridge)) {
            return new BridgeLink(null, null, null, false, "NOT_AN_ITEM_BRIDGE");
        }
        if (bridgeBuild.link == -1) return new BridgeLink(null, null, null, false, "UNLINKED");
        int x = Point2.x(bridgeBuild.link);
        int y = Point2.y(bridgeBuild.link);
        Tile linked = Vars.world.tile(x, y);
        Tile bridgeTile = tile.build.tile;
        boolean valid = linked != null && linked.build instanceof ItemBridge.ItemBridgeBuild
            && linked.build.team == tile.build.team && itemBridge.linkValid(bridgeTile, linked);
        return new BridgeLink(bridgeBuild.link, x, y, valid, valid ? "LINK_VALID" : "LINK_INVALID");
    }

    static String filterMode(boolean acceptsItems, boolean[] itemFilter) {
        if (!acceptsItems) return "reject";
        if (itemFilter == null) return "unrestricted";
        for (boolean allowed : itemFilter) if (allowed) return "whitelist";
        return "unrestricted";
    }

    private static List<String> acceptedItems(boolean[] itemFilter) {
        if (itemFilter == null) return List.of();
        List<String> accepted = new ArrayList<>();
        for (Item item : Vars.content.items()) {
            if (item.id >= 0 && item.id < itemFilter.length && itemFilter[item.id]) accepted.add(item.name);
        }
        accepted.sort(String::compareTo);
        return List.copyOf(accepted);
    }

    private static FreshResult verifyFresh(Jval params, BridgeDispatcher.SessionSnapshot session) {
        Capture current = capture(params, session);
        Jval ref = object(params, "snapshotRef", true);
        Jval source = object(ref, "source", true);
        List<String> reasons = new ArrayList<>();
        if (intValue(ref, "schemaVersion", -1) != SCHEMA_VERSION) reasons.add("SNAPSHOT_SESSION_MISMATCH");
        if (!"bridge".equals(string(source, "kind", ""))) reasons.add("SNAPSHOT_SESSION_MISMATCH");
        if (!session.worldSessionId().equals(string(source, "worldSessionId", ""))) reasons.add("SNAPSHOT_SESSION_MISMATCH");
        if (!BRIDGE_INSTANCE_ID.equals(string(source, "bridgeInstanceId", ""))) reasons.add("SNAPSHOT_SESSION_MISMATCH");
        if (!"CURRENT".equals(string(ref, "status", ""))) reasons.add("SNAPSHOT_EXPIRED");
        Integer requestedSector = nullableIntValue(params, "sectorId");
        if (!java.util.Objects.equals(requestedSector, session.sectorId())) reasons.add("MAP_FACT_CHANGED");
        if (!current.rulesFingerprint().equals(string(ref, "rulesFingerprint", ""))
            || !current.contentDataDigest().equals(string(ref, "contentDataDigest", ""))
            || !current.mapFingerprint().equals(string(ref, "mapFingerprint", ""))) {
            reasons.add("MAP_FACT_CHANGED");
        }
        return new FreshResult(current, List.copyOf(new TreeSet<>(reasons)));
    }

    /** 供内部施工 RPC 复用同一份快照新鲜度校验；返回 null 表示当前快照可继续使用。 */
    static Jval executionFreshnessFailure(BridgeDispatcher dispatcher, Jval params) {
        BridgeDispatcher.SessionSnapshot session = currentSession(dispatcher);
        if (!hasWorld(session)) return noWorldResponse(session);
        FreshResult freshness = verifyFresh(params, session);
        return freshness.stale() ? staleResponse(params, freshness) : null;
    }

    private static Jval staleResponse(Jval params, FreshResult freshness) {
        Jval result = responseBase(freshness.current(), "STALE", freshness.staleReasons());
        result.put("requestedSnapshotRef", params.get("snapshotRef"));
        result.put("readOnly", true);
        result.put("modifiesWorld", false);
        return result;
    }

    private static Jval responseBase(Capture capture, String status, List<String> reasonCodes) {
        Jval result = JsonUtil.obj();
        result.put("schemaVersion", SCHEMA_VERSION);
        result.put("status", status);
        result.put("snapshotRef", capture.snapshotRef());
        result.put("source", sourceJson(capture.session()));
        result.put("sectorId", nullableInt(capture.session().sectorId()));
        result.put("sampledTick", nullableLong(capture.session().tick()));
        result.put("reasonCodes", stringArray(reasonCodes));
        return result;
    }

    private static Jval noWorldResponse(BridgeDispatcher.SessionSnapshot session) {
        Jval result = JsonUtil.obj();
        result.put("schemaVersion", SCHEMA_VERSION);
        result.put("status", "NO_WORLD");
        result.put("snapshotRef", Jval.NULL);
        result.put("source", sourceJson(session));
        result.put("sectorId", nullableInt(session == null ? null : session.sectorId()));
        result.put("sampledTick", nullableLong(session == null ? null : session.tick()));
        result.put("reasonCodes", stringArray(List.of("NO_WORLD", "UNKNOWN_REASON")));
        result.put("readOnly", true);
        result.put("modifiesWorld", false);
        return result;
    }

    private static boolean hasWorld(BridgeDispatcher.SessionSnapshot session) {
        return session != null && session.tick() != null && Vars.state != null && !Vars.state.isMenu()
            && Vars.world != null && Vars.world.width() > 0 && Vars.world.height() > 0;
    }

    private static BridgeDispatcher.SessionSnapshot currentSession(BridgeDispatcher dispatcher) {
        return dispatcher == null ? null : dispatcher.getSessionSnapshot();
    }

    private static Bounds readBounds(Jval params, int worldWidth, int worldHeight) {
        Jval raw = object(params, "bounds", true);
        int x = intValue(raw, "x", 0);
        int y = intValue(raw, "y", 0);
        int width = intValue(raw, "width", 0);
        int height = intValue(raw, "height", 0);
        if (width <= 0 || height <= 0 || (long) width * height > 1_000_000L) {
            throw new BridgeDispatcher.BridgeException("INVALID_BOUNDS", "bounds.width/height 必须为正数且面积不超过 1000000。");
        }
        long right = (long) x + width;
        long bottom = (long) y + height;
        int minX = Math.max(0, Math.min(worldWidth, x));
        int minY = Math.max(0, Math.min(worldHeight, y));
        int maxX = (int) Math.max(minX, Math.min((long) worldWidth, right));
        int maxY = (int) Math.max(minY, Math.min((long) worldHeight, bottom));
        boolean clipped = x < 0 || y < 0 || right > worldWidth || bottom > worldHeight
            || minX != x || minY != y;
        return new Bounds(minX, minY, maxX - minX, maxY - minY, x, y, width, height, clipped);
    }

    private static TilePos readSeed(Jval params) {
        Jval seed = object(params, "seed", false);
        if (seed == null || seed.isNull()) return null;
        return new TilePos(intValue(seed, "x", Integer.MIN_VALUE), intValue(seed, "y", Integer.MIN_VALUE));
    }

    private static String rulesFingerprint() {
        Rules rules = Vars.state.rules;
        List<String> values = new ArrayList<>();
        values.add("buildCostMultiplier=" + rules.buildCostMultiplier);
        values.add("buildSpeedMultiplier=" + rules.buildSpeedMultiplier);
        values.add("deconstructRefundMultiplier=" + rules.deconstructRefundMultiplier);
        values.add("defaultTeam=" + (rules.defaultTeam == null ? "" : rules.defaultTeam.name));
        values.add("waveTeam=" + (rules.waveTeam == null ? "" : rules.waveTeam.name));
        values.add("infiniteResources=" + rules.infiniteResources);
        values.add("campaign=" + Vars.state.isCampaign());
        values.add("pvp=" + rules.pvp);
        values.add("attackMode=" + rules.attackMode);
        values.add("env=" + rules.env);
        values.add("instantBuild=" + rules.instantBuild);
        values.add("placeRangeCheck=" + rules.placeRangeCheck);
        values.add("onlyDepositCore=" + rules.onlyDepositCore);
        values.add("coreCapture=" + rules.coreCapture);
        values.add("sector=" + (rules.sector == null ? "" : rules.sector.id));
        List<String> banned = new ArrayList<>();
        for (Block block : rules.bannedBlocks) banned.add(block.name);
        banned.sort(String::compareTo);
        values.add("banned=" + String.join(",", banned));
        List<String> researched = new ArrayList<>();
        for (var content : rules.researched) researched.add(content.name);
        researched.sort(String::compareTo);
        values.add("researched=" + String.join(",", researched));
        values.sort(String::compareTo);
        return sha256(String.join("\n", values));
    }

    private static String sortedDrillMultipliers(Drill drill) {
        Map<String, Float> multipliers = new TreeMap<>();
        for (Item item : Vars.content.items()) {
            float multiplier = drill.drillMultipliers.get(item, 1f);
            if (Float.compare(multiplier, 1f) != 0) multipliers.put(item.name, multiplier);
        }
        List<String> values = new ArrayList<>();
        multipliers.forEach((name, multiplier) -> values.add(name + "=" + multiplier));
        return String.join(",", values);
    }

    private static String contentDataDigest() {
        List<String> values = new ArrayList<>();
        for (Item item : Vars.content.items()) {
            values.add("item|" + item.id + "|" + item.name + "|" + item.hardness + "|" + item.buildable);
        }
        for (Block block : Vars.content.blocks()) {
            List<String> filters = acceptedItems(block.itemFilter);
            String kind = block instanceof Drill ? "drill" : block instanceof Conveyor ? "conveyor"
                : block instanceof Junction ? "junction" : block instanceof ItemBridge ? "item-bridge"
                : block instanceof CoreBlock ? "core" : "block";
            String extra = "";
            if (block instanceof Drill drill) extra = drill.tier + "|" + drill.drillTime + "|"
                + drill.hardnessDrillMultiplier + "|" + sortedDrillMultipliers(drill);
            else if (block instanceof Conveyor conveyor) extra = String.valueOf(conveyor.speed);
            else if (block instanceof Junction junction) extra = junction.speed + "|" + junction.capacity;
            else if (block instanceof ItemBridge bridge) extra = bridge.range + "|" + bridge.transportTime;
            values.add("block|" + block.id + "|" + block.name + "|" + block.getClass().getName()
                + "|" + block.size + "|" + block.solid + "|" + block.isStatic() + "|" + block.acceptsItems
                + "|" + filterMode(block.acceptsItems, block.itemFilter) + "|" + String.join(",", filters)
                + "|" + block.itemCapacity + "|" + kind + "|" + extra);
        }
        values.sort(String::compareTo);
        return sha256(String.join("\n", values));
    }

    private static String mapFingerprint(Bounds bounds, List<TileFact> tiles, int scanned, boolean truncated,
                                         int worldWidth, int worldHeight) {
        List<String> values = new ArrayList<>();
        values.add("world=" + worldWidth + "x" + worldHeight);
        values.add("bounds=" + bounds.requestedX() + "," + bounds.requestedY() + ","
            + bounds.requestedWidth() + "," + bounds.requestedHeight());
        values.add("actual=" + bounds.x() + "," + bounds.y() + "," + bounds.width() + "," + bounds.height());
        values.add("scanned=" + scanned + "|truncated=" + truncated);
        for (TileFact tile : tiles) values.add(tile.canonical());
        values.sort(String::compareTo);
        return sha256(String.join("\n", values));
    }

    static String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) hex.append(String.format(Locale.ROOT, "%02x", b & 0xff));
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Java 环境缺少 SHA-256", e);
        }
    }

    private static Jval oreScanJson(Capture capture) {
        Jval scan = JsonUtil.obj();
        OreScan ore = capture.oreScan();
        scan.put("bounds", boundsJson(capture.bounds()));
        scan.put("scannedCount", ore == null ? 0 : ore.scannedCount());
        scan.put("maxTiles", capture.maxScanTiles());
        scan.put("truncated", capture.regionTruncated() || (ore != null && ore.truncated()));
        boolean complete = capture.scanComplete();
        scan.put("scanComplete", complete);
        scan.put("status", complete ? (ore == null ? "NOT_REQUESTED" : ore.oreName().isEmpty() ? "UNKNOWN" : "COMPLETE") : "UNKNOWN");
        scan.put("reasonCodes", stringArray(complete ? List.of() : List.of("SCAN_TRUNCATED")));
        if (ore == null) {
            scan.put("seed", Jval.NULL);
            scan.put("oreName", Jval.NULL);
            scan.put("oreHardness", Jval.NULL);
            scan.put("oreTiles", JsonUtil.arr());
            scan.put("coverageRatio", Jval.NULL);
            return scan;
        }
        scan.put("seed", coordinate(ore.seedX(), ore.seedY()));
        scan.put("oreName", ore.oreName().isEmpty() ? Jval.NULL : Jval.valueOf(ore.oreName()));
        scan.put("oreHardness", ore.oreName().isEmpty() ? Jval.NULL : Jval.valueOf(ore.hardness()));
        Jval positions = JsonUtil.arr();
        for (TilePos pos : ore.tiles()) positions.add(coordinate(pos.x(), pos.y()));
        scan.put("oreTiles", positions);
        scan.put("scopeBoundary", ore.scopeBoundary());
        // 扫描完整只证明簇成员集合，不证明任意布局的钻头覆盖率。
        scan.put("coverageRatio", Jval.NULL);
        return scan;
    }

    private static Jval tilesJson(List<TileFact> tiles) {
        Jval array = JsonUtil.arr();
        for (TileFact tile : tiles) {
            Jval row = coordinate(tile.x(), tile.y());
            row.put("floor", tile.floor());
            row.put("overlay", tile.overlay());
            row.put("oreName", tile.oreName().isEmpty() ? Jval.NULL : Jval.valueOf(tile.oreName()));
            row.put("oreHardness", tile.oreName().isEmpty() ? Jval.NULL : Jval.valueOf(tile.oreHardness()));
            row.put("terrainBlock", tile.terrainBlock().isEmpty() ? Jval.NULL : Jval.valueOf(tile.terrainBlock()));
            row.put("solid", tile.solid());
            row.put("staticObstacle", tile.staticObstacle());
            row.put("deepFloor", tile.deepFloor());
            if (tile.buildingBlock().isEmpty()) {
                row.put("building", Jval.NULL);
            } else {
                Jval building = JsonUtil.obj();
                building.put("block", tile.buildingBlock());
                building.put("team", tile.buildingTeam());
                building.put("x", tile.buildingX());
                building.put("y", tile.buildingY());
                building.put("size", tile.buildingSize());
                building.put("rotation", tile.rotation());
                building.put("protectedExisting", true);
                building.put("acceptsItems", tile.acceptsItems());
                building.put("filterMode", tile.filterMode());
                building.put("acceptedItems", stringArray(tile.acceptedItems()));
                building.put("bridgeLink", bridgeLinkJson(tile.bridgePosition(), tile.bridgeX(), tile.bridgeY(),
                    tile.bridgeLinkValid(), tile.bridgeReason()));
                if (tile.core()) building.put("coreReceiveCapacity", unknownMeasurement("CORE_RECEIVE_UNKNOWN"));
                row.put("building", building);
            }
            array.add(row);
        }
        return array;
    }

    private static Jval buildingsJson(List<BuildingFact> buildings) {
        Jval array = JsonUtil.arr();
        for (BuildingFact building : buildings) {
            Jval row = JsonUtil.obj();
            row.put("block", building.block());
            row.put("team", building.team());
            row.put("x", building.x());
            row.put("y", building.y());
            row.put("size", building.size());
            row.put("rotation", building.rotation());
            row.put("protectedExisting", building.protectedExisting());
            row.put("core", building.core());
            row.put("itemBridge", building.itemBridge());
            row.put("acceptsItems", building.acceptsItems());
            row.put("filterMode", building.filterMode());
            row.put("acceptedItems", stringArray(building.acceptedItems()));
            row.put("bridgeLink", bridgeLinkJson(building.bridgePosition(), building.bridgeX(), building.bridgeY(),
                building.bridgeLinkValid(), building.bridgeReason()));
            if (building.core()) row.put("coreReceiveCapacity", unknownMeasurement("CORE_RECEIVE_UNKNOWN"));
            if (building.itemBridge()) row.put("existingFlowE", unknownMeasurement("EXTERNAL_CAPACITY_UNKNOWN"));
            array.add(row);
        }
        return array;
    }

    static Jval bridgeLinkJson(Integer position, Integer x, Integer y, boolean valid, String reason) {
        if (position == null) return Jval.NULL;
        Jval link = JsonUtil.obj();
        link.put("position", position);
        link.put("x", x == null ? Jval.NULL : Jval.valueOf(x));
        link.put("y", y == null ? Jval.NULL : Jval.valueOf(y));
        link.put("linkValid", valid);
        link.put("reasonCode", reason == null ? "LINK_INVALID" : reason);
        return link;
    }

    private static Jval boundsJson(Bounds bounds) {
        Jval result = JsonUtil.obj();
        result.put("x", bounds.x());
        result.put("y", bounds.y());
        result.put("width", bounds.width());
        result.put("height", bounds.height());
        result.put("requested", coordinateBounds(bounds.requestedX(), bounds.requestedY(),
            bounds.requestedWidth(), bounds.requestedHeight()));
        result.put("clipped", bounds.clipped());
        result.put("maxTiles", MAX_SCOPE_TILES);
        return result;
    }

    private static Jval coordinateBounds(int x, int y, int width, int height) {
        Jval result = JsonUtil.obj();
        result.put("x", x);
        result.put("y", y);
        result.put("width", width);
        result.put("height", height);
        return result;
    }

    static Jval coordinate(int x, int y) {
        Jval result = JsonUtil.obj();
        result.put("x", x);
        result.put("y", y);
        return result;
    }

    private static Jval sourceJson(BridgeDispatcher.SessionSnapshot session) {
        Jval source = JsonUtil.obj();
        source.put("bridgeInstanceId", BRIDGE_INSTANCE_ID);
        source.put("worldSessionId", session == null ? "" : session.worldSessionId());
        return source;
    }

    private static Jval unknownMeasurement(String reasonCode) {
        Jval unknown = JsonUtil.obj();
        unknown.put("value", Jval.NULL);
        unknown.put("unit", "item/s");
        unknown.put("reasonCode", reasonCode);
        unknown.put("state", "unknown");
        return unknown;
    }

    private static Team resolveTeam(String name) {
        if (name == null || name.isBlank()) return Vars.state.rules.defaultTeam;
        for (Team team : Team.all) {
            if (team.name.equalsIgnoreCase(name.trim())) return team;
        }
        throw new BridgeDispatcher.BridgeException("INVALID_TEAM", "未知队伍: " + name);
    }

    private static Jval object(Jval value, String key, boolean required) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) {
            if (required) throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少对象参数: " + key);
            return null;
        }
        Jval result = value.get(key);
        if (!result.isObject() && !result.isArray()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是 JSON 对象或数组。");
        }
        return result;
    }

    private static String string(Jval value, String key, String fallback) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key).isNull()) return fallback;
        try {
            return value.get(key).asString();
        } catch (RuntimeException exception) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是字符串。");
        }
    }

    private static int intValue(Jval value, String key, int fallback) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key).isNull()) return fallback;
        try {
            return value.get(key).asInt();
        } catch (RuntimeException exception) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是整数。");
        }
    }

    private static boolean boolValue(Jval value, String key, boolean fallback) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key).isNull()) return fallback;
        try {
            return value.get(key).asBool();
        } catch (RuntimeException exception) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是布尔值。");
        }
    }

    private static float floatValue(Jval value, String key, float fallback) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key).isNull()) return fallback;
        try {
            float result = (float) value.get(key).asFloat();
            if (!Float.isFinite(result)) throw new NumberFormatException();
            return result;
        } catch (RuntimeException exception) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是有限数值。");
        }
    }

    private static Jval nullableInt(Integer value) {
        return value == null ? Jval.NULL : Jval.valueOf(value);
    }

    private static Jval nullableLong(Long value) {
        return value == null ? Jval.NULL : Jval.valueOf(value);
    }

    private static Integer nullableIntValue(Jval value, String key) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) return null;
        try {
            return value.get(key).asInt();
        } catch (RuntimeException exception) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是整数或 null。");
        }
    }

    static Jval stringArray(List<String> values) {
        Jval array = JsonUtil.arr();
        for (String value : values) array.add(value);
        return array;
    }
}

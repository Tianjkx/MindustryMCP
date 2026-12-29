package mindustrymcp;

import arc.struct.ObjectIntMap;
import arc.math.geom.Point2;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.entities.units.BuildPlan;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.gen.Call;
import mindustry.gen.Groups;
import mindustry.gen.Unit;
import mindustry.type.Item;
import mindustry.world.Block;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.distribution.Junction;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.storage.CoreBlock;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * 智能产线规划与物流自检处理器：
 * - route_conveyor: A* 寻路自动绕障布线（直行权重优先、穿越横向传送带自动插 junction 交叉器）
 * - auto_mine_vein: 自动识别矿脉、挑选 4/4 满矿覆盖率最高的不重叠钻头位，并 A* 拉线直通目标/核心
 * - inspect_logistics: 扫描钻头出口悬空、传送带断头/顶墙、炮台长期缺弹与工厂缺电/断料
 */
public final class SmartPlannerHandlers {
    private static final int[] DX = {1, 0, -1, 0}; // 0=东, 1=北, 2=西, 3=南
    private static final int[] DY = {0, 1, 0, -1};
    private static final int MAX_ASTAR_NODES = 18_000;
    private static final int MAX_CLUSTER_SCAN = 400;
    private static final int MAX_BRIDGE_ROUTE_CANDIDATES = 96;
    private static final int MAX_BRIDGE_ROUTE_SEEDS = 16;
    private static final int MAX_BRIDGE_CHAIN_HOPS = 8;

    enum SearchStatus {
        FOUND,
        UNREACHABLE,
        BUDGET_EXHAUSTED,
        INVALID_ENDPOINT
    }

    enum QueueDisposition {
        EMPTY,
        PREEXISTING,
        UNKNOWN
    }

    private record SearchResult(SearchStatus status, List<Node> path, int expanded) {}
    private record QueueCheck(QueueDisposition disposition, int count) {}
    private record ClusterScan(Set<Long> tiles, boolean truncated, int scannedLimit) {}
    static record BridgePair(
        int x1,
        int y1,
        int x2,
        int y2,
        int dir1,
        int dir2,
        int sourceInputDir,
        int endOutputDir
    ) {}
    private record BridgeChainState(List<BridgePair> pairs, Set<Long> endpointCells) {}
    private record BridgeChainKey(
        int firstX,
        int firstY,
        int firstEndX,
        int firstEndY,
        int firstDirection,
        int x,
        int y,
        int linkDirection,
        int hopCount
    ) {}
    private record BridgeRoute(List<Node> path, List<BridgePair> bridges, boolean merging) {}
    private record PlannedDrill(
        int x,
        int y,
        int coverage,
        List<Node> path,
        boolean merging,
        List<BridgePair> bridges
    ) {}

    static record BoundedScan<T>(Set<T> nodes, boolean truncated, int scannedLimit) {}

    static <T> BoundedScan<T> boundedBfs(
        T seed,
        int scanLimit,
        Predicate<T> matches,
        Function<T, Iterable<T>> neighbors
    ) {
        if (scanLimit < 1) throw new IllegalArgumentException("扫描上限必须大于零");
        Set<T> visited = new HashSet<>();
        java.util.ArrayDeque<T> queue = new java.util.ArrayDeque<>();
        if (seed == null || !matches.test(seed)) return new BoundedScan<>(visited, false, scanLimit);
        visited.add(seed);
        queue.add(seed);
        boolean truncated = false;
        while (!queue.isEmpty()) {
            T current = queue.removeFirst();
            for (T next : neighbors.apply(current)) {
                if (visited.contains(next) || !matches.test(next)) continue;
                if (visited.size() >= scanLimit) {
                    truncated = true;
                    queue.clear();
                    break;
                }
                visited.add(next);
                queue.addLast(next);
            }
        }
        return new BoundedScan<>(visited, truncated, scanLimit);
    }

    static void mergeClusterCoverage(Set<Long> target, Set<Long> cluster, Set<Long> candidateCoverage) {
        if (target == null || cluster == null || candidateCoverage == null) return;
        for (long key : candidateCoverage) {
            if (cluster.contains(key)) target.add(key);
        }
    }

    static String bridgePreflightReason(
        int x1,
        int y1,
        int x2,
        int y2,
        int range,
        boolean firstAvailable,
        boolean secondAvailable,
        boolean affordable,
        boolean worldUnchanged
    ) {
        if (x1 == x2 && y1 == y2) return "BRIDGE_ENDPOINTS_IDENTICAL";
        if (x1 != x2 && y1 != y2) return "BRIDGE_NOT_ALIGNED";
        int distance = Math.abs(x2 - x1) + Math.abs(y2 - y1);
        if (distance < 2 || range < 2 || distance > range) return "BRIDGE_OUT_OF_RANGE";
        if (!firstAvailable || !secondAvailable) return "BRIDGE_ENDPOINT_BLOCKED";
        if (!affordable) return "INSUFFICIENT_BUDGET";
        if (!worldUnchanged) return "WORLD_CHANGED";
        return "";
    }

    static boolean bridgeDirectionsValid(int x1, int y1, int x2, int y2, int dir1, int dir2) {
        if (x1 != x2 && y1 != y2) return false;
        int direction = dirBetween(x1, y1, x2, y2);
        return direction >= 0 && (dir1 & 3) == direction && (dir2 & 3) == ((direction + 2) & 3);
    }

    static boolean bridgeNeighborDirectionValid(int linkDirection, int neighborDirection) {
        return linkDirection >= 0 && neighborDirection >= 0 && (linkDirection & 3) != (neighborDirection & 3);
    }

    static boolean bridgeChainValid(List<BridgePair> pairs, int range, Set<Long> blockedEndpoints) {
        if (pairs == null || pairs.isEmpty() || range < 2) return false;
        Set<Long> endpoints = new HashSet<>();
        for (int i = 0; i < pairs.size(); i++) {
            BridgePair pair = pairs.get(i);
            int distance = Math.abs(pair.x2() - pair.x1()) + Math.abs(pair.y2() - pair.y1());
            long source = packPos(pair.x1(), pair.y1());
            long destination = packPos(pair.x2(), pair.y2());
            if (distance < 2 || distance > range
                || !bridgeDirectionsValid(pair.x1(), pair.y1(), pair.x2(), pair.y2(), pair.dir1(), pair.dir2())
                || !bridgeNeighborDirectionValid(pair.dir1(), pair.sourceInputDir())
                || (pair.endOutputDir() >= 0 && !bridgeNeighborDirectionValid(pair.dir2(), pair.endOutputDir()))
                || (blockedEndpoints != null
                    && (blockedEndpoints.contains(source) || blockedEndpoints.contains(destination)))
                || !endpoints.add(source) || !endpoints.add(destination)) return false;

            if (i == 0) continue;
            BridgePair previous = pairs.get(i - 1);
            int chainDirection = dirBetween(previous.x2(), previous.y2(), pair.x1(), pair.y1());
            int chainDistance = Math.abs(previous.x2() - pair.x1()) + Math.abs(previous.y2() - pair.y1());
            if (chainDistance != 1 || previous.endOutputDir() != chainDirection
                || !bridgeNeighborDirectionValid(previous.dir2(), chainDirection)
                || pair.sourceInputDir() != ((chainDirection + 2) & 3)) return false;
        }
        return true;
    }

    private static BridgePair withBridgeEndOutput(BridgePair pair, int direction) {
        return new BridgePair(
            pair.x1(), pair.y1(), pair.x2(), pair.y2(), pair.dir1(), pair.dir2(),
            pair.sourceInputDir(), direction
        );
    }

    static boolean bridgeLinkVerified(int expectedLink, int actualLink, boolean linkValid) {
        return expectedLink >= 0 && actualLink == expectedLink && linkValid;
    }

    static Integer normalizedBridgeCfg(int link) {
        return link < 0 ? null : link;
    }

    private static QueueCheck inspectBuildQueue(boolean remoteClient) {
        if (!remoteClient) return new QueueCheck(QueueDisposition.EMPTY, 0);
        if (Vars.player == null) return new QueueCheck(QueueDisposition.UNKNOWN, 0);
        Unit unit = Vars.player.unit();
        if (unit == null || unit.dead() || unit.plans == null) {
            return new QueueCheck(QueueDisposition.UNKNOWN, 0);
        }
        int count = unit.plans.size;
        return new QueueCheck(classifyQueueDisposition(true, count), count);
    }

    static QueueDisposition classifyQueueDisposition(boolean readable, int count) {
        if (!readable || count < 0) return QueueDisposition.UNKNOWN;
        return count == 0 ? QueueDisposition.EMPTY : QueueDisposition.PREEXISTING;
    }

    static SearchStatus classifySearchExit(boolean searchSpaceExhausted, int expanded, int nodeBudget) {
        if (expanded < 0 || nodeBudget < 0 || expanded > nodeBudget) {
            throw new IllegalArgumentException("非法 A* 搜索节点计数");
        }
        if (searchSpaceExhausted) return SearchStatus.UNREACHABLE;
        if (expanded == nodeBudget) return SearchStatus.BUDGET_EXHAUSTED;
        throw new IllegalStateException("搜索仍有待处理节点但未达到预算上限");
    }

    static boolean legacySuccessStatus(String status) {
        return "PREVIEW".equals(status) || "QUEUED".equals(status) || "COMPLETED".equals(status);
    }

    static boolean targetConnectedClaim(boolean plannedConnectionProven, String status) {
        return plannedConnectionProven && "COMPLETED".equals(status);
    }

    static boolean partialFailureStatus(String status, boolean sideEffectOccurred, int enqueuedCount, int verifiedCount) {
        if ("QUEUED".equals(status) || "COMPLETED".equals(status)) return false;
        return sideEffectOccurred || enqueuedCount > 0 || verifiedCount > 0;
    }

    static boolean stableConveyorInput(int incomingDir, int receiverDir) {
        return (incomingDir & 3) == (receiverDir & 3);
    }

    private static Jval queueGuardResult(QueueCheck queue, String legacyField) {
        boolean unknown = queue.disposition() == QueueDisposition.UNKNOWN;
        Jval result = plannerFailure(
            unknown ? "BUILD_QUEUE_UNKNOWN" : "PREEXISTING_BUILD_QUEUE",
            unknown ? "无法可靠读取前台 BuildPlan 队列；未提交任何新增计划。"
                : "前台已有建造或拆除 BuildPlan；队列保持原样，未提交任何新增计划。",
            legacyField
        );
        result.put("status", unknown ? "UNKNOWN" : "FAILED");
        result.put("partial", false);
        result.put("preexistingBuildPlanCount", queue.count());
        return result;
    }

    private static Jval applyBridgePair(
        BridgePair pair,
        ItemBridge bridge,
        Team team,
        boolean godMode,
        boolean remoteClient,
        ObjectIntMap<Item> budget,
        Jval endpointRows
    ) {
        Jval result = JsonUtil.obj();
        result.put("status", "FAILED");
        result.put("reason", "BRIDGE_ENDPOINT_BLOCKED");
        result.put("partial", false);
        result.put("plannedBridges", 2);
        result.put("enqueuedBridges", 0);
        result.put("verifiedBridges", 0);

        int firstCfg = Point2.pack(pair.x2(), pair.y2());
        Tile firstTile = Vars.world.tile(pair.x1(), pair.y1());
        Tile secondTile = Vars.world.tile(pair.x2(), pair.y2());
        boolean firstAvailable = bridgeEndpointAvailable(
            bridge, team, firstTile, pair.x1(), pair.y1(), pair.dir1(), null, null, null
        );
        boolean secondAvailable = bridgeEndpointAvailable(
            bridge, team, secondTile, pair.x2(), pair.y2(), pair.dir2(), null, null, null
        );
        boolean affordable = true;
        if (!remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team)) {
            CoreBlock.CoreBuild core = requireCore(team);
            ObjectIntMap<Item> liveBudget = new ObjectIntMap<>();
            core.items.each((item, amount) -> liveBudget.put(item, amount));
            ObjectIntMap<Item> need = new ObjectIntMap<>();
            addBridgeRequirements(need, bridge, List.of(pair));
            affordable = hasBudget(liveBudget, need);
        }
        boolean worldUnchanged = bridge.positionsValid(pair.x1(), pair.y1(), pair.x2(), pair.y2())
            && bridgeDirectionsValid(pair.x1(), pair.y1(), pair.x2(), pair.y2(), pair.dir1(), pair.dir2())
            && bridgeNeighborDirectionValid(pair.dir1(), pair.sourceInputDir())
            && bridgeNeighborDirectionValid(pair.dir2(), pair.endOutputDir());
        String preflightReason = bridgePreflightReason(
            pair.x1(), pair.y1(), pair.x2(), pair.y2(), bridge.range,
            firstAvailable, secondAvailable, affordable, worldUnchanged
        );
        if (!preflightReason.isEmpty()) {
            result.put("reason", preflightReason);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
            return result;
        }

        if (remoteClient) {
            Unit playerUnit = Vars.player == null ? null : Vars.player.unit();
            if (playerUnit == null || playerUnit.dead() || playerUnit.plans == null) {
                result.put("status", "UNKNOWN");
                result.put("reason", "BUILD_QUEUE_UNAVAILABLE");
                appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
                appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
                return result;
            }
            int enqueued = 0;
            boolean uncertain = false;
            try {
                playerUnit.addBuild(new BuildPlan(
                    pair.x2(), pair.y2(), pair.dir2(), bridge
                ));
                if (containsBuildPlan(playerUnit, pair.x2(), pair.y2(), pair.dir2(), bridge)) enqueued++;
                playerUnit.addBuild(new BuildPlan(
                    pair.x1(), pair.y1(), pair.dir1(), bridge, Integer.valueOf(firstCfg)
                ));
                if (containsConfiguredBuildPlan(playerUnit, pair.x1(), pair.y1(), pair.dir1(), bridge, firstCfg)) enqueued++;
            } catch (Throwable failure) {
                uncertain = true;
            }
            if (budget != null) {
                deductRequirements(budget, bridge.requirements);
                deductRequirements(budget, bridge.requirements);
            }
            result.put("enqueuedBridges", enqueued);
            result.put("status", enqueued == 2 ? "QUEUED" : uncertain ? "UNKNOWN" : "FAILED");
            result.put("reason", enqueued == 2 ? "" : uncertain ? "BRIDGE_QUEUE_RESULT_UNKNOWN" : "BRIDGE_PLAN_NOT_ACCEPTED");
            result.put("partial", enqueued > 0 && enqueued < 2);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), firstCfg, true);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, true);
            return result;
        }

        boolean consume = !godMode && !Vars.state.rules.isInfiniteResources(team);
        CoreBlock.CoreBuild core = consume ? requireCore(team) : null;
        boolean sideEffectOccurred = false;
        boolean uncertain = false;
        try {
            if (consume) {
                core.items.remove(bridge.requirements);
                core.items.remove(bridge.requirements);
                sideEffectOccurred = true;
            }
            Call.constructFinish(firstTile, bridge, null, (byte) pair.dir1(), team, null);
            sideEffectOccurred = true;
            Call.constructFinish(secondTile, bridge, null, (byte) pair.dir2(), team, null);
            sideEffectOccurred = true;
        } catch (Throwable failure) {
            uncertain = true;
        }

        boolean firstPlaced = matchesPlacedBlock(firstTile, bridge, team, pair.dir1());
        boolean secondPlaced = matchesPlacedBlock(secondTile, bridge, team, pair.dir2());
        if (!firstPlaced || !secondPlaced) {
            result.put("status", uncertain ? "UNKNOWN" : "FAILED");
            result.put("reason", uncertain ? "BRIDGE_PLACEMENT_RESULT_UNKNOWN" : "BRIDGE_ENDPOINT_NOT_VERIFIED");
            result.put("partial", sideEffectOccurred || firstPlaced || secondPlaced);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
            return result;
        }

        try {
            firstTile.build.configureAny(Integer.valueOf(firstCfg));
            sideEffectOccurred = true;
        } catch (Throwable failure) {
            uncertain = true;
        }
        boolean firstValid = firstTile.build instanceof ItemBridge.ItemBridgeBuild firstBuild
            && firstBuild.link == firstCfg && bridge.linkValid(firstTile, secondTile);
        boolean secondValid = secondTile.build instanceof ItemBridge.ItemBridgeBuild secondBuild
            && secondBuild.link == -1;
        boolean linked = bridgePairComplete(firstPlaced, secondPlaced, firstCfg,
            firstTile.build instanceof ItemBridge.ItemBridgeBuild firstBuild ? firstBuild.link : -1,
            firstValid, -1,
            secondTile.build instanceof ItemBridge.ItemBridgeBuild secondBuild ? secondBuild.link : -1,
            secondValid);
        result.put("status", linked ? "COMPLETED" : uncertain ? "UNKNOWN" : "FAILED");
        result.put("reason", linked ? "" : uncertain ? "BRIDGE_LINK_RESULT_UNKNOWN" : "BRIDGE_LINK_NOT_VERIFIED");
        result.put("partial", !linked && sideEffectOccurred);
        result.put("verifiedBridges", (firstValid ? 1 : 0) + (secondValid ? 1 : 0));
        appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
        appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
        return result;
    }

    static boolean bridgePairComplete(
        boolean firstPlaced,
        boolean secondPlaced,
        int firstExpected,
        int firstActual,
        boolean firstValid,
        int secondExpected,
        int secondActual,
        boolean secondValid
    ) {
        return firstPlaced && secondPlaced
            && bridgeLinkVerified(firstExpected, firstActual, firstValid)
            && secondExpected == -1 && secondActual == -1 && secondValid;
    }

    private static boolean bridgeEndpointAvailable(
        Block bridge,
        Team team,
        Tile tile,
        int x,
        int y,
        int direction,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBelts,
        Set<Long> reservedBridges
    ) {
        if (tile == null || tile.build != null || (tile.solid() && tile.build == null)
            || (tile.floor() != null && tile.floor().isDeep())) return false;
        long key = packPos(x, y);
        if (reservedDrills != null && isInsideRects(x, y, reservedDrills)) return false;
        if (virtualBelts != null && virtualBelts.containsKey(key)) return false;
        if (reservedBridges != null && reservedBridges.contains(key)) return false;
        return Build.validPlace(bridge, team, x, y, direction);
    }

    private static void addBridgeRequirements(ObjectIntMap<Item> target, Block bridge, List<BridgePair> bridges) {
        if (target == null || bridge == null || bridges == null) return;
        for (int i = 0; i < bridges.size() * 2; i++) addReqs(target, bridge.requirements);
    }

    private static boolean containsConfiguredBuildPlan(
        Unit unit,
        int x,
        int y,
        int rotation,
        Block block,
        int config
    ) {
        for (BuildPlan plan : unit.plans) {
            if (!plan.breaking && plan.x == x && plan.y == y && plan.block == block
                && (plan.rotation & 3) == (block.planRotation(rotation) & 3)
                && java.util.Objects.equals(plan.config, Integer.valueOf(config))) return true;
        }
        return false;
    }

    private static void appendBridgeEndpointRow(
        Jval rows,
        ItemBridge bridge,
        int x,
        int y,
        int peerX,
        int peerY,
        Integer queuedConfig,
        boolean queued
    ) {
        Tile tile = Vars.world.tile(x, y);
        int actualLink = tile != null && tile.build instanceof ItemBridge.ItemBridgeBuild bridgeBuild
            ? bridgeBuild.link : -1;
        Integer cfg = queued ? null : normalizedBridgeCfg(actualLink);
        boolean linkValid = false;
        if (!queued && actualLink >= 0 && tile != null && tile.build instanceof ItemBridge.ItemBridgeBuild
            && tile.build.block instanceof ItemBridge itemBridge) {
            Tile peer = Vars.world.tile(Point2.x(actualLink), Point2.y(actualLink));
            linkValid = peer != null && peer.build instanceof ItemBridge.ItemBridgeBuild
                && itemBridge.linkValid(tile, peer);
        }
        Jval row = JsonUtil.obj();
        row.put("x", x);
        row.put("y", y);
        row.put("peerX", peerX);
        row.put("peerY", peerY);
        row.put("cfg", cfg == null ? Jval.NULL : Jval.valueOf(cfg));
        row.put("plannedCfg", queuedConfig == null ? Jval.NULL : Jval.valueOf(queuedConfig));
        row.put("link", actualLink < 0 ? Jval.NULL : Jval.valueOf(actualLink));
        row.put("linkValid", queued ? Jval.NULL : Jval.valueOf(linkValid));
        row.put("verified", !queued && bridgeLinkVerified(Point2.pack(peerX, peerY), actualLink, linkValid));
        row.put("queued", queued);
        rows.add(row);
    }

    private static Jval plannerFailure(String reason, String message, String legacyField) {
        Jval result = JsonUtil.obj();
        result.put("status", "FAILED");
        result.put("reason", reason);
        result.put("message", message);
        result.put("partial", false);
        result.put("plannedDrills", 0);
        result.put("plannedBelts", 0);
        result.put("plannedJunctions", 0);
        result.put("enqueuedDrills", 0);
        result.put("enqueuedBelts", 0);
        result.put("enqueuedJunctions", 0);
        result.put("verifiedDrills", 0);
        result.put("verifiedBelts", 0);
        result.put("verifiedJunctions", 0);
        result.put("placedDrills", 0);
        result.put("placedBelts", 0);
        result.put("placedJunctions", 0);
        result.put("skippedCount", 0);
        result.put("ok", false);
        result.put("routed", false);
        result.put(legacyField, false);
        return result;
    }

    private static Jval searchFailure(SearchResult search, String legacyField, int sx, int sy, int gx, int gy) {
        String reason = switch (search.status()) {
            case BUDGET_EXHAUSTED -> "BUDGET_EXHAUSTED";
            case UNREACHABLE -> "UNREACHABLE";
            case INVALID_ENDPOINT -> "INVALID_ENDPOINT";
            case FOUND -> "UNKNOWN";
        };
        String message = switch (search.status()) {
            case BUDGET_EXHAUSTED -> "A* 搜索达到节点预算上限，不能据此断言目标不可达。";
            case UNREACHABLE -> "A* 已耗尽可搜索空间，未找到静态有向连通路径。";
            case INVALID_ENDPOINT -> "起点或目标不在当前地图可验证范围内。";
            case FOUND -> "搜索结果状态异常。";
        };
        Jval result = plannerFailure(reason, message + " 坐标 (" + sx + "," + sy + ") → (" + gx + "," + gy + ")。", legacyField);
        result.put("expandedNodes", search.expanded());
        return result;
    }

    private SmartPlannerHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("route_conveyor", params -> routeConveyor(dispatcher, params));
        dispatcher.register("auto_mine_vein", params -> autoMineVein(dispatcher, params));
        dispatcher.register("inspect_logistics", params -> inspectLogistics(dispatcher, params));
    }

    private record Node(int x, int y, int dir, float g, float f, boolean isJunction, Node parent) {}

    private static Jval routeConveyor(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String beltName = JsonUtil.getString(params, "block", "conveyor").trim();
        int x1 = JsonUtil.getInt(params, "x1", -1);
        int y1 = JsonUtil.getInt(params, "y1", -1);
        int x2 = JsonUtil.getInt(params, "x2", -1);
        int y2 = JsonUtil.getInt(params, "y2", -1);
        boolean allowJunction = JsonUtil.getBool(params, "allowJunction", true);
        boolean dryRun = JsonUtil.getBool(params, "dryRun", false);

        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Team team = remoteClient ? Vars.player.team() : resolveTeam(JsonUtil.getString(params, "team", ""));
        boolean godMode = !remoteClient && dispatcher.isGodMode();

        QueueCheck queue = inspectBuildQueue(remoteClient);
        if (queue.disposition() != QueueDisposition.EMPTY) {
            return queueGuardResult(queue, "routed");
        }

        Block belt = requireBlock(beltName);
        if (!(belt instanceof Conveyor)) {
            return plannerFailure("UNSUPPORTED_ROUTE_BLOCK", "静态物品连通验证仅支持 Conveyor 方块。", "routed");
        }
        if (Vars.state.rules.isBanned(belt)) {
            return plannerFailure("BLOCK_BANNED", "布线方块 '" + belt.name + "' 当前被规则禁用。", "routed");
        }
        if (!godMode && Vars.state.isCampaign() && !belt.unlockedNow()) {
            return plannerFailure("BLOCK_LOCKED", "方块 '" + belt.name + "' 尚未解锁，请先研究科技树。", "routed");
        }

        Block junction = allowJunction ? Vars.content.block("junction") : null;
        boolean canUseJunction = junction != null
            && (godMode || !Vars.state.isCampaign() || junction.unlockedNow())
            && !Vars.state.rules.isBanned(junction);

        Tile target = Vars.world.tile(x2, y2);
        Item targetItem = target != null && target.build != null ? firstStaticallyAcceptedItem(target.build) : null;
        if (target != null && target.build != null && targetItem == null) {
            return plannerFailure("TARGET_NOT_RECEIVER", "目标建筑没有可证明的传送带静态接收关系。", "routed");
        }

        SearchResult search = findAStarPath(
            x1, y1, x2, y2, team, belt, canUseJunction ? junction : null, false, targetItem, null, null
        );
        if (search.status() != SearchStatus.FOUND) {
            return searchFailure(search, "routed", x1, y1, x2, y2);
        }
        List<Node> path = search.path();
        if (!isStaticallyDirectedPath(path, team, targetItem)
            || !pathReachesTarget(path, x2, y2, false, team, targetItem, null)) {
            return plannerFailure("UNKNOWN_RECEIVER_RELATION", "当前快照无法证明路径每一段均可按方向静态接收。", "routed");
        }
        if (!godMode && !Vars.state.rules.isInfiniteResources(team)) {
            ObjectIntMap<Item> budget = new ObjectIntMap<>();
            CoreBlock.CoreBuild core = requireCore(team);
            core.items.each((item, amount) -> budget.put(item, amount));
            ObjectIntMap<Item> need = new ObjectIntMap<>();
            addPathRequirements(need, path, belt, junction, null);
            if (!hasBudget(budget, need)) {
                return plannerFailure("INSUFFICIENT_BUDGET", "核心库存不足以支付本次完整布线路径。", "routed");
            }
        }

        if (dryRun) {
            int[] planned = countPathBuilds(path, belt, junction, team, null, false);
            return summarizePath(path, belt.name, "PREVIEW", planned[0], planned[1],
                0, 0, 0, 0, remoteClient, 0, false);
        }

        return applyPath(path, belt, junction, team, godMode, remoteClient, false);
    }

    private static Jval autoMineVein(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String oreName = JsonUtil.getString(params, "ore", "copper").trim().toLowerCase(Locale.ROOT);
        String drillName = JsonUtil.getString(params, "drill", "mechanical-drill").trim();
        String beltName = JsonUtil.getString(params, "belt", "conveyor").trim();
        int maxDrills = Math.max(1, Math.min(32, JsonUtil.getInt(params, "maxDrills", 16)));
        int minCoverage = Math.max(1, Math.min(9, JsonUtil.getInt(params, "minCoverage", 2)));
        boolean fillCluster = JsonUtil.getBool(params, "fillCluster", true);
        boolean mergeToBelt = JsonUtil.getBool(params, "mergeToBelt", true);
        boolean connectToCore = JsonUtil.getBool(params, "connectToCore", true);
        boolean allowJunction = JsonUtil.getBool(params, "allowJunction", true);
        String requestedLayout = JsonUtil.getString(params, "layout", "auto").trim().toLowerCase(Locale.ROOT);
        String layoutMode = normalizeMineLayout(requestedLayout);
        if (layoutMode == null) {
            throw new BridgeDispatcher.BridgeException(
                "INVALID_PARAMS",
                "layout 只支持 auto、comb-v-sandwich、comb-h-sandwich 或 bridge-lattice-2x2。"
            );
        }

        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Team team = remoteClient ? Vars.player.team() : resolveTeam(JsonUtil.getString(params, "team", ""));
        boolean godMode = !remoteClient && dispatcher.isGodMode();

        QueueCheck queue = inspectBuildQueue(remoteClient);
        if (queue.disposition() == QueueDisposition.UNKNOWN
            || (connectToCore && queue.disposition() == QueueDisposition.PREEXISTING)) {
            return queueGuardResult(queue, "ok");
        }

        Item ore = Vars.content.item(oreName);
        if (ore == null) {
            throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知矿物: " + oreName);
        }
        Block drillBlock = requireBlock(drillName);
        if (!(drillBlock instanceof Drill drill)) {
            throw new BridgeDispatcher.BridgeException("INVALID_BLOCK", "指定方块不是钻头: " + drillName);
        }
        if (ore.hardness > drill.tier) {
            throw new BridgeDispatcher.BridgeException(
                "DRILL_TIER_TOO_LOW",
                drill.name + " 等级(" + drill.tier + ") 无法采集 " + ore.name + " (硬度 " + ore.hardness + ")"
            );
        }
        if (Vars.state.rules.isBanned(drillBlock)) {
            return plannerFailure("BLOCK_BANNED", "钻头方块 '" + drillBlock.name + "' 当前被规则禁用。", "ok");
        }
        if (!godMode && Vars.state.isCampaign() && !drillBlock.unlockedNow()) {
            return plannerFailure("BLOCK_LOCKED", "钻头 '" + drillBlock.name + "' 尚未解锁，请先研究科技树。", "ok");
        }

        Block belt = requireBlock(beltName);
        if (!(belt instanceof Conveyor)) {
            return plannerFailure("UNSUPPORTED_ROUTE_BLOCK", "自动采矿出矿路径仅支持 Conveyor 方块。", "ok");
        }
        boolean beltAvailable = godMode || !Vars.state.isCampaign() || belt.unlockedNow();
        if (Vars.state.rules.isBanned(belt)) {
            return plannerFailure("BLOCK_BANNED", "传送带方块 '" + belt.name + "' 当前被规则禁用。", "ok");
        }
        if (connectToCore && !beltAvailable) {
            return plannerFailure("BLOCK_LOCKED", "连接目标所需的传送带方块尚未解锁。", "ok");
        }
        Block junction = allowJunction ? Vars.content.block("junction") : null;
        boolean canUseJunction = junction != null
            && (godMode || !Vars.state.isCampaign() || junction.unlockedNow())
            && !Vars.state.rules.isBanned(junction);

        Teams.TeamData td = Vars.state.teams.get(team);
        CoreBlock.CoreBuild core = (td != null && td.hasCore()) ? td.core() : null;
        if (core == null) {
            throw new BridgeDispatcher.BridgeException("NO_CORE", "当前阵营没有核心。");
        }

        int targetX = params.has("targetX") ? JsonUtil.getInt(params, "targetX", core.tileX()) : core.tileX();
        int targetY = params.has("targetY") ? JsonUtil.getInt(params, "targetY", core.tileY()) : core.tileY();
        if (connectToCore) {
            Tile targetTile = Vars.world.tile(targetX, targetY);
            if (targetTile == null || targetTile.build == null || targetTile.build.team != team
                || firstStaticallyAcceptedItem(targetTile.build, ore) == null) {
                return plannerFailure(
                    "TARGET_NOT_RECEIVER",
                    "指定目标不是当前阵营中可静态接收 " + ore.name + " 的建筑。",
                    "ok"
                );
            }
        }

        Block bridgeBlock = null;
        if ("bridge-lattice-2x2".equals(layoutMode)) {
            if (!connectToCore) {
                return plannerFailure(
                    "BRIDGE_LAYOUT_REQUIRES_TARGET",
                    "bridge-lattice-2x2 需要 connectToCore=true 才能为桥阵规划并验证有向出矿路径。",
                    "ok"
                );
            }
            bridgeBlock = Vars.content.block("bridge-conveyor");
            if (!(bridgeBlock instanceof ItemBridge)) {
                return plannerFailure("BRIDGE_BLOCK_UNAVAILABLE", "当前 Mindustry 内容中没有 bridge-conveyor。", "ok");
            }
            if (Vars.state.rules.isBanned(bridgeBlock)) {
                return plannerFailure("BLOCK_BANNED", "桥式传送带当前被规则禁用。", "ok");
            }
            if (!godMode && Vars.state.isCampaign() && !bridgeBlock.unlockedNow()) {
                return plannerFailure("BLOCK_LOCKED", "bridge-conveyor 尚未解锁，不能执行桥阵布局。", "ok");
            }
        }

        int searchCX = params.has("centerX") ? JsonUtil.getInt(params, "centerX", core.tileX()) : core.tileX();
        int searchCY = params.has("centerY") ? JsonUtil.getInt(params, "centerY", core.tileY()) : core.tileY();
        int searchRadius = Math.max(12, Math.min(80, JsonUtil.getInt(params, "searchRadius", 55)));

        // 1. 先锁定目标连通天然矿簇（BFS 穿过已建钻头，避免分母错位）
        ClusterScan clusterScan = findNearestOreCluster(ore, searchCX, searchCY, core.tileX(), core.tileY(), searchRadius);
        Set<Long> cluster = clusterScan.tiles();
        int clusterSize = cluster.size();

        // 统计本轮之前已覆盖该矿簇的矿格
        Set<Long> coveredOreTiles = new HashSet<>();
        for (long key : cluster) {
            Tile ct = Vars.world.tile(unpackX(key), unpackY(key));
            if (ct != null && ct.build != null && ct.build.team == team && ct.build.block instanceof Drill) {
                coveredOreTiles.add(key);
            }
        }

        // 每个候选的覆盖分数只看本次 BFS 锁定的目标矿簇。
        List<int[]> planSites;
        if (fillCluster && clusterSize >= drill.size * drill.size) {
            planSites = planAlignedClusterArray(
                drill, ore, team, cluster, minCoverage, core.tileX(), core.tileY(), layoutMode
            );
        } else {
            planSites = scoreDrillSites(
                drill, ore, team, cluster, searchCX, searchCY, core.tileX(), core.tileY(), searchRadius
            );
        }
        Jval result = planAndBuildLegacySites(
            ore, drill, belt, junction, canUseJunction, team, core, cluster,
            coveredOreTiles, planSites, targetX, targetY, minCoverage, maxDrills,
            mergeToBelt, connectToCore, remoteClient, godMode, fillCluster, layoutMode, bridgeBlock
        );
        if (!result.has("clusterOreTiles")) {
            int existingCoverage = coveredOreTiles.size();
            result.put("clusterOreTiles", clusterSize);
            result.put("preexistingCoveredOreTiles", existingCoverage);
            result.put("plannedCoveredOreTiles", existingCoverage);
            result.put("confirmedCoveredOreTiles", existingCoverage);
            result.put("coveredOreTiles", existingCoverage);
            result.put(
                "coveredOreTilesSemantics",
                "deprecated alias of plannedCoveredOreTiles within the scanned target connected ore cluster; deduplicated"
            );
            result.put(
                "utilizationPercent",
                clusterSize == 0 ? 0f : round2((existingCoverage * 100f) / clusterSize)
            );
            result.put("plannedBridges", 0);
            result.put("plannedBridgePairs", 0);
            result.put("enqueuedBridges", 0);
            result.put("verifiedBridges", 0);
            result.put("placedBridges", 0);
            result.put("bridgeEndpoints", JsonUtil.arr());
        }
        result.put("clusterTruncated", clusterScan.truncated());
        result.put("clusterScannedLimit", clusterScan.scannedLimit());
        result.put(
            "coverageScope",
            clusterScan.truncated() ? "scanned-connected-ore-subset" : "complete-connected-ore-cluster"
        );
        return result;
    }

    static String normalizeMineLayout(String layout) {
        if (layout == null || layout.isBlank() || "auto".equals(layout) || "comb".equals(layout)) return "auto";
        if ("comb-v-sandwich".equals(layout)
            || "comb-h-sandwich".equals(layout)
            || "bridge-lattice-2x2".equals(layout)) return layout;
        return null;
    }

    /** 先为整组候选建立虚拟占位、方向和材料预算，再开始任何前台排队或世界写入。 */
    private static Jval planAndBuildLegacySites(
        Item ore,
        Drill drill,
        Block belt,
        Block junction,
        boolean canUseJunction,
        Team team,
        CoreBlock.CoreBuild core,
        Set<Long> cluster,
        Set<Long> alreadyCovered,
        List<int[]> planSites,
        int targetX,
        int targetY,
        int minCoverage,
        int maxDrills,
        boolean mergeToBelt,
        boolean connectToCore,
        boolean remoteClient,
        boolean godMode,
        boolean fillCluster,
        String requestedLayout,
        Block bridgeBlock
    ) {
        if (planSites.isEmpty()) {
            return plannerFailure("NO_VALID_DRILL_SITE", "当前快照中没有合法钻头位置。", "ok");
        }

        boolean consume = !remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team);
        boolean trackBudget = !godMode && !Vars.state.rules.isInfiniteResources(team);
        ObjectIntMap<Item> budget = new ObjectIntMap<>();
        if (trackBudget) core.items.each((item, amount) -> budget.put(item, amount));

        Set<Long> connectedBelts = connectToCore
            ? collectTargetConnectedBelts(team, ore, targetX, targetY)
            : new HashSet<>();
        Map<Long, Integer> preflightBelts = new HashMap<>();
        for (long key : connectedBelts) {
            Tile tile = Vars.world.tile(unpackX(key), unpackY(key));
            if (tile != null && tile.build != null) {
                preflightBelts.put(key, tile.build.block instanceof Junction ? -1 : (tile.build.rotation & 3));
            }
        }

        List<int[]> reservedDrills = new ArrayList<>();
        List<PlannedDrill> plans = new ArrayList<>();
        Set<Long> plannedBeltCells = new HashSet<>();
        Set<Long> plannedJunctionCells = new HashSet<>();
        Set<Long> plannedBridgeCells = new HashSet<>();
        Set<Long> plannedCoverage = new HashSet<>(alreadyCovered);
        int drillSize = drill.size;
        int offset = -(drillSize - 1) / 2;
        int skippedCandidates = 0;
        String routeFailureReason = "NO_VALID_DRILL_SITE";
        boolean sawRouteFailure = false;

        for (int[] candidate : planSites) {
            if (plans.size() >= maxDrills) break;
            int x = candidate[0];
            int y = candidate[1];
            int coverage = candidate[2];
            int minX = x + offset;
            int minY = y + offset;
            if (coverage < minCoverage) {
                skippedCandidates++;
                continue;
            }
            Set<Long> candidateCoverage = new HashSet<>();
            addDrillCoverage(candidateCoverage, cluster, x, y, drillSize, offset, ore);
            candidateCoverage.removeAll(plannedCoverage);
            if (candidateCoverage.isEmpty()) {
                skippedCandidates++;
                continue;
            }
            if (overlapsAny(minX, minY, drillSize, reservedDrills) || !Build.validPlace(drill, team, x, y, 0)) {
                skippedCandidates++;
                continue;
            }
            boolean overlapsBridge = false;
            for (int dy = 0; dy < drillSize && !overlapsBridge; dy++) {
                for (int dx = 0; dx < drillSize; dx++) {
                    if (plannedBridgeCells.contains(packPos(minX + dx, minY + dy))) {
                        overlapsBridge = true;
                        break;
                    }
                }
            }
            if (overlapsBridge) {
                skippedCandidates++;
                continue;
            }

            List<Node> path = null;
            List<BridgePair> bridges = List.of();
            boolean merging = false;
            if (connectToCore && !isDrillAdjacentToConnectedNetwork(
                minX, minY, drillSize, team, ore, targetX, targetY, connectedBelts, preflightBelts
            )) {
                int routeX = targetX;
                int routeY = targetY;
                if (mergeToBelt && !connectedBelts.isEmpty()) {
                    int[] nearest = findNearestBeltTarget(x, y, connectedBelts, 12, targetX, targetY);
                    if (nearest != null) {
                        routeX = nearest[0];
                        routeY = nearest[1];
                        merging = true;
                    }
                }
                List<int[]> routeReservedDrills = new ArrayList<>(reservedDrills);
                routeReservedDrills.add(new int[]{minX, minY, drillSize});
                BridgeRoute bridgeRoute = bridgeBlock instanceof ItemBridge bridge
                    ? findBestDrillBridgeRoute(
                        minX, minY, drillSize, routeX, routeY, merging, team, ore, belt,
                        canUseJunction ? junction : null, bridge, routeReservedDrills, preflightBelts,
                        plannedBridgeCells
                    )
                    : null;
                if (bridgeRoute != null) {
                    path = bridgeRoute.path();
                    bridges = bridgeRoute.bridges();
                    merging = bridgeRoute.merging();
                } else if (bridgeBlock instanceof ItemBridge) {
                    routeFailureReason = "BRIDGE_ROUTE_UNAVAILABLE";
                    sawRouteFailure = true;
                    skippedCandidates++;
                    continue;
                } else {
                    SearchResult route = findBestDrillRoute(
                        minX, minY, drillSize, routeX, routeY, merging, team, ore, belt,
                        canUseJunction ? junction : null, reservedDrills, preflightBelts
                    );
                    if (route.status() != SearchStatus.FOUND) {
                        routeFailureReason = route.status() == SearchStatus.BUDGET_EXHAUSTED
                            ? "BUDGET_EXHAUSTED" : route.status() == SearchStatus.INVALID_ENDPOINT
                                ? "INVALID_ENDPOINT" : "UNREACHABLE";
                        sawRouteFailure = true;
                        skippedCandidates++;
                        continue;
                    }
                    path = route.path();
                }
            }

            if (trackBudget && !canAffordDrillAndPath(
                budget, drill, path, belt, junction, merging, preflightBelts, bridgeBlock, bridges
            )) {
                routeFailureReason = "INSUFFICIENT_BUDGET";
                sawRouteFailure = true;
                skippedCandidates++;
                break;
            }

            plans.add(new PlannedDrill(x, y, coverage, path, merging, bridges));
            reservedDrills.add(new int[]{minX, minY, drillSize});
            if (trackBudget) {
                deductRequirements(budget, drill.requirements);
                ObjectIntMap<Item> routeRequirements = new ObjectIntMap<>();
                addPathRequirements(routeRequirements, path, belt, junction, preflightBelts);
                addBridgeRequirements(routeRequirements, bridgeBlock, bridges);
                deductMap(budget, routeRequirements);
            }

            for (BridgePair bridgePair : bridges) {
                plannedBridgeCells.add(packPos(bridgePair.x1(), bridgePair.y1()));
                plannedBridgeCells.add(packPos(bridgePair.x2(), bridgePair.y2()));
            }

            if (path != null) {
                for (int i = 0; i < path.size(); i++) {
                    Node node = path.get(i);
                    if (merging && i == path.size() - 1) continue;
                    long key = packPos(node.x, node.y);
                    if (!preflightBelts.containsKey(key)) {
                        if (node.isJunction && junction != null) plannedJunctionCells.add(key);
                        else plannedBeltCells.add(key);
                        preflightBelts.put(key, node.isJunction && junction != null ? -1 : (node.dir & 3));
                    }
                    connectedBelts.add(key);
                }
            }
            addDrillCoverage(plannedCoverage, cluster, x, y, drillSize, offset, ore);
        }

        if (plans.isEmpty()) {
            return plannerFailure(sawRouteFailure ? routeFailureReason : "NO_VALID_DRILL_SITE",
                "没有候选钻头能通过完整的方向、连通与预算预检。", "ok");
        }

        Unit playerUnit = remoteClient ? Vars.player.unit() : null;
        int enqueuedDrills = 0;
        int verifiedDrills = 0;
        int enqueuedBridges = 0;
        int verifiedBridges = 0;
        int enqueuedBelts = 0;
        int enqueuedJunctions = 0;
        int verifiedBelts = 0;
        int verifiedJunctions = 0;
        int failedWrites = 0;
        boolean uncertain = false;
        boolean sideEffectOccurred = false;
        Set<Long> confirmedCoverage = new HashSet<>(alreadyCovered);
        Map<Long, Integer> executionBelts = new HashMap<>();
        for (long key : connectedBelts) {
            Tile tile = Vars.world.tile(unpackX(key), unpackY(key));
            if (tile != null && tile.build != null && tile.build.team == team) {
                executionBelts.put(key, tile.build.block instanceof Junction ? -1 : (tile.build.rotation & 3));
            }
        }
        Jval drillsArray = JsonUtil.arr();
        Jval routesArray = JsonUtil.arr();
        Jval bridgeResultsArray = JsonUtil.arr();
        Jval bridgeEndpointsArray = JsonUtil.arr();
        int planIndex = 0;
        for (PlannedDrill plan : plans) {
            Tile tile = Vars.world.tile(plan.x(), plan.y());
            if (tile == null) {
                failedWrites++;
                break;
            }
            try {
                if (remoteClient) {
                    playerUnit.addBuild(new BuildPlan(plan.x(), plan.y(), 0, drill));
                    if (!containsBuildPlan(playerUnit, plan.x(), plan.y(), 0, drill)) {
                        failedWrites++;
                        break;
                    }
                    enqueuedDrills++;
                } else {
                    if (consume) {
                        if (!core.items.has(drill.requirements)) {
                            failedWrites++;
                            break;
                        }
                        core.items.remove(drill.requirements);
                        sideEffectOccurred = true;
                    }
                    Call.constructFinish(tile, drill, null, (byte) 0, team, null);
                    sideEffectOccurred = true;
                    if (!matchesPlacedBlock(tile, drill, team, 0)) {
                        failedWrites++;
                        continue;
                    }
                    verifiedDrills++;
                    addDrillCoverage(confirmedCoverage, cluster, plan.x(), plan.y(), drillSize, offset, ore);
                }
            } catch (Throwable failure) {
                failedWrites++;
                uncertain = true;
                break;
            }

            Jval drillRow = JsonUtil.obj();
            drillRow.put("x", plan.x());
            drillRow.put("y", plan.y());
            drillRow.put("oreCoverage", plan.coverage());
            drillRow.put("maxCoverage", drillSize * drillSize);
            drillsArray.add(drillRow);

            for (BridgePair pair : plan.bridges()) {
                Jval bridgeApplied = applyBridgePair(
                    pair, (ItemBridge) bridgeBlock, team, godMode, remoteClient,
                    trackBudget ? budget : null, bridgeEndpointsArray
                );
                bridgeResultsArray.add(bridgeApplied);
                enqueuedBridges += bridgeApplied.getInt("enqueuedBridges", 0);
                verifiedBridges += bridgeApplied.getInt("verifiedBridges", 0);
                sideEffectOccurred |= bridgeApplied.getBool("partial", false);
                String bridgeStatus = bridgeApplied.getString("status", "UNKNOWN");
                if ("FAILED".equals(bridgeStatus) || "UNKNOWN".equals(bridgeStatus)) {
                    if ("UNKNOWN".equals(bridgeStatus)) uncertain = true;
                    failedWrites++;
                    break;
                }
            }
            if (failedWrites > 0) break;

            if (plan.path() != null) {
                Jval applied = applyPath(
                    plan.path(), belt, junction, team, godMode, remoteClient,
                    plan.merging(), executionBelts, trackBudget ? budget : null
                );
                applied.put("mergedToBelt", plan.merging());
                routesArray.add(applied);
                enqueuedBelts += applied.getInt("enqueuedBelts", 0);
                enqueuedJunctions += applied.getInt("enqueuedJunctions", 0);
                verifiedBelts += applied.getInt("verifiedBelts", 0);
                verifiedJunctions += applied.getInt("verifiedJunctions", 0);
                sideEffectOccurred |= applied.getBool("partial", false);
                String routeStatus = applied.getString("status", "UNKNOWN");
                if ("FAILED".equals(routeStatus) || "UNKNOWN".equals(routeStatus)) {
                    if ("UNKNOWN".equals(routeStatus)) uncertain = true;
                    failedWrites++;
                    break;
                }
            }
            planIndex++;
        }

        if (remoteClient && (enqueuedDrills + enqueuedBelts + enqueuedJunctions) > 0) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }
        int plannedBridges = plannedBridgeCells.size();
        int plannedBridgePairs = 0;
        for (PlannedDrill plan : plans) plannedBridgePairs += plan.bridges().size();
        boolean allDrillsAccepted = remoteClient && enqueuedDrills == plans.size()
            && enqueuedBridges == plannedBridges && enqueuedBelts == plannedBeltCells.size()
            && enqueuedJunctions == plannedJunctionCells.size() && failedWrites == 0;
        boolean allServerEntitiesVerified = !remoteClient && verifiedDrills == plans.size()
            && verifiedBridges == plannedBridges && verifiedBelts == plannedBeltCells.size()
            && verifiedJunctions == plannedJunctionCells.size() && failedWrites == 0;
        String status = allDrillsAccepted ? "QUEUED" : allServerEntitiesVerified ? "COMPLETED"
            : uncertain ? "UNKNOWN" : "FAILED";
        int plannedBelts = plannedBeltCells.size();
        int plannedJunctions = plannedJunctionCells.size();
        boolean partial = partialFailureStatus(status, sideEffectOccurred,
            enqueuedDrills + enqueuedBridges + enqueuedBelts + enqueuedJunctions,
            verifiedDrills + verifiedBridges + verifiedBelts + verifiedJunctions);
        float utilization = cluster.size() > 0 ? round2((plannedCoverage.size() * 100f) / cluster.size()) : 0f;
        Jval result = JsonUtil.obj();
        result.put("status", status);
        result.put("ok", "QUEUED".equals(status) || "COMPLETED".equals(status));
        result.put("reason", failedWrites > 0 ? (uncertain ? "WRITE_RESULT_UNKNOWN" : "EXECUTION_PARTIAL") : "");
        result.put("partial", partial);
        result.put("ore", ore.name);
        result.put("drill", drill.name);
        result.put("fillCluster", fillCluster);
        result.put("requestedLayout", requestedLayout);
        result.put("plannerLayout", requestedLayout);
        result.put("clusterOreTiles", cluster.size());
        result.put("preexistingCoveredOreTiles", alreadyCovered.size());
        result.put("plannedCoveredOreTiles", plannedCoverage.size());
        result.put("confirmedCoveredOreTiles", confirmedCoverage.size());
        result.put("coveredOreTiles", plannedCoverage.size());
        result.put(
            "coveredOreTilesSemantics",
            "deprecated alias of plannedCoveredOreTiles within the scanned target connected ore cluster; deduplicated"
        );
        result.put("utilizationPercent", Math.min(100f, utilization));
        result.put("plannedDrills", plans.size());
        result.put("enqueuedDrills", enqueuedDrills);
        result.put("verifiedDrills", verifiedDrills);
        result.put("placedDrills", verifiedDrills);
        result.put("plannedBridges", plannedBridges);
        result.put("plannedBridgePairs", plannedBridgePairs);
        result.put("enqueuedBridges", enqueuedBridges);
        result.put("verifiedBridges", verifiedBridges);
        result.put("placedBridges", verifiedBridges);
        result.put("plannedBelts", plannedBelts);
        result.put("enqueuedBelts", enqueuedBelts);
        result.put("verifiedBelts", verifiedBelts);
        result.put("placedBelts", verifiedBelts);
        result.put("plannedJunctions", plannedJunctions);
        result.put("enqueuedJunctions", enqueuedJunctions);
        result.put("verifiedJunctions", verifiedJunctions);
        result.put("placedJunctions", verifiedJunctions);
        result.put("skippedCount", skippedCandidates + failedWrites);
        result.put("stoppedByBeltBudget", "INSUFFICIENT_BUDGET".equals(routeFailureReason));
        result.put("drills", drillsArray);
        result.put("routes", routesArray);
        result.put("bridgeResults", bridgeResultsArray);
        result.put("bridgeEndpoints", bridgeEndpointsArray);
        result.put("clientMode", remoteClient);
        result.put("connectToCore", connectToCore);
        boolean plannedTargetConnectionProven = connectToCore && !plans.isEmpty();
        result.put("plannedTargetConnectionProven", plannedTargetConnectionProven);
        result.put("targetConnectedClaim", targetConnectedClaim(plannedTargetConnectionProven, status));
        result.put("continuousFlowProven", false);
        return result;
    }

    private static void addDrillCoverage(
        Set<Long> covered,
        Set<Long> cluster,
        int x,
        int y,
        int size,
        int offset,
        Item ore
    ) {
        int minX = x + offset;
        int minY = y + offset;
        Set<Long> candidateCoverage = new HashSet<>();
        for (int oy = 0; oy < size; oy++) {
            for (int ox = 0; ox < size; ox++) {
                Tile tile = Vars.world.tile(minX + ox, minY + oy);
                if (tile != null && tile.drop() == ore) candidateCoverage.add(packPos(tile.x, tile.y));
            }
        }
        mergeClusterCoverage(covered, cluster, candidateCoverage);
    }

    private static Set<Long> collectTargetConnectedBelts(Team team, Item item, int targetX, int targetY) {
        Map<Long, Integer> directions = new HashMap<>();
        for (int y = 0; y < Vars.world.height(); y++) {
            for (int x = 0; x < Vars.world.width(); x++) {
                Tile tile = Vars.world.tile(x, y);
                if (tile != null && tile.build != null && tile.build.team == team && tile.build.block instanceof Conveyor) {
                    directions.put(packPos(x, y), tile.build.rotation & 3);
                }
            }
        }
        Set<Long> connected = new HashSet<>();
        boolean changed;
        do {
            changed = false;
            for (Map.Entry<Long, Integer> entry : directions.entrySet()) {
                long key = entry.getKey();
                if (connected.contains(key)) continue;
                int x = unpackX(key), y = unpackY(key), dir = entry.getValue();
                int nx = x + DX[dir], ny = y + DY[dir];
                Tile next = Vars.world.tile(nx, ny);
                if (next == null) continue;
                Tile requestedTarget = Vars.world.tile(targetX, targetY);
                if (requestedTarget != null && requestedTarget.build != null && next.build == requestedTarget.build
                    && staticBeltAccepts(next.build, item, dir)) {
                    connected.add(key);
                    changed = true;
                    continue;
                }
                long nextKey = packPos(nx, ny);
                if (connected.contains(nextKey) && next.build != null && next.build.team == team
                    && staticBeltAccepts(next.build, item, dir)) {
                    connected.add(key);
                    changed = true;
                }
            }
        } while (changed);
        return connected;
    }

    private static boolean isDrillAdjacentToConnectedNetwork(
        int minX,
        int minY,
        int size,
        Team team,
        Item item,
        int targetX,
        int targetY,
        Set<Long> connectedBelts,
        Map<Long, Integer> virtualBelts
    ) {
        Tile targetTile = Vars.world.tile(targetX, targetY);
        for (int y = minY; y < minY + size; y++) {
            for (int x = minX; x < minX + size; x++) {
                for (int dir = 0; dir < 4; dir++) {
                    int nx = x + DX[dir], ny = y + DY[dir];
                    long key = packPos(nx, ny);
                    if (connectedBelts.contains(key) || virtualBelts.containsKey(key)) {
                        Tile beltTile = Vars.world.tile(nx, ny);
                        Integer plannedDir = virtualBelts.get(key);
                        int sourceDir = dir;
                        if (plannedDir != null && (plannedDir == -1 || plannedDir == sourceDir)) return true;
                        if (beltTile != null && beltTile.build != null && beltTile.build.team == team
                            && staticBeltAccepts(beltTile.build, item, sourceDir)) return true;
                    }
                    if (targetTile != null && targetTile.build != null && targetTile.build.team == team
                        && targetTile.build == (Vars.world.tile(nx, ny) == null ? null : Vars.world.tile(nx, ny).build)
                        && staticBeltAccepts(targetTile.build, item, dir)) return true;
                }
            }
        }
        return false;
    }

    private static SearchResult findBestDrillRoute(
        int minX,
        int minY,
        int size,
        int targetX,
        int targetY,
        boolean mergeGoal,
        Team team,
        Item item,
        Block belt,
        Block junction,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBelts
    ) {
        SearchResult best = null;
        for (int x = minX; x < minX + size; x++) {
            int[][] edges = {{x, minY - 1}, {x, minY + size}};
            for (int[] edge : edges) {
                best = considerDrillExit(best, edge[0], edge[1], minX, minY, size,
                    targetX, targetY, mergeGoal, team, item, belt, junction, reservedDrills, virtualBelts);
            }
        }
        for (int y = minY; y < minY + size; y++) {
            int[][] edges = {{minX - 1, y}, {minX + size, y}};
            for (int[] edge : edges) {
                best = considerDrillExit(best, edge[0], edge[1], minX, minY, size,
                    targetX, targetY, mergeGoal, team, item, belt, junction, reservedDrills, virtualBelts);
            }
        }
        return best == null ? new SearchResult(SearchStatus.UNREACHABLE, List.of(), 0) : best;
    }

    private static BridgeRoute findBestDrillBridgeRoute(
        int minX,
        int minY,
        int size,
        int targetX,
        int targetY,
        boolean mergeGoal,
        Team team,
        Item item,
        Block belt,
        Block junction,
        ItemBridge bridge,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBelts,
        Set<Long> reservedBridges
    ) {
        if (bridge == null || bridge.range < 2) return null;
        List<int[]> exits = new ArrayList<>();
        for (int x = minX; x < minX + size; x++) {
            exits.add(new int[]{x, minY - 1});
            exits.add(new int[]{x, minY + size});
        }
        for (int y = minY; y < minY + size; y++) {
            exits.add(new int[]{minX - 1, y});
            exits.add(new int[]{minX + size, y});
        }

        List<BridgePair> candidates = new ArrayList<>();
        for (int[] start : exits) {
            int sourceInputDir = drillDirectionFromBridgeEndpoint(minX, minY, size, start[0], start[1]);
            if (sourceInputDir < 0) continue;
            for (int direction = 0; direction < 4; direction++) {
                for (int distance = 2; distance <= bridge.range; distance++) {
                    int endX = start[0] + DX[direction] * distance;
                    int endY = start[1] + DY[direction] * distance;
                    Tile firstTile = Vars.world.tile(start[0], start[1]);
                    Tile secondTile = Vars.world.tile(endX, endY);
                    int reverseDirection = (direction + 2) & 3;
                    boolean firstAvailable = bridgeEndpointAvailable(
                        bridge, team, firstTile, start[0], start[1], direction,
                        reservedDrills, virtualBelts, reservedBridges
                    );
                    boolean secondAvailable = bridgeEndpointAvailable(
                        bridge, team, secondTile, endX, endY, reverseDirection,
                        reservedDrills, virtualBelts, reservedBridges
                    );
                    boolean validGeometry = bridge.positionsValid(start[0], start[1], endX, endY)
                        && bridgeDirectionsValid(start[0], start[1], endX, endY, direction, reverseDirection);
                    String reason = bridgePreflightReason(
                        start[0], start[1], endX, endY, bridge.range,
                        firstAvailable, secondAvailable, true, validGeometry
                    );
                    if (!reason.isEmpty() || !bridgeNeighborDirectionValid(direction, sourceInputDir)) continue;
                    candidates.add(new BridgePair(
                        start[0], start[1], endX, endY, direction, reverseDirection, sourceInputDir, -1
                    ));
                }
            }
        }
        candidates.sort((first, second) -> {
            int firstTargetDistance = Math.abs(first.x2() - targetX) + Math.abs(first.y2() - targetY);
            int secondTargetDistance = Math.abs(second.x2() - targetX) + Math.abs(second.y2() - targetY);
            if (firstTargetDistance != secondTargetDistance) {
                return Integer.compare(firstTargetDistance, secondTargetDistance);
            }
            int firstBridgeDistance = Math.abs(first.x2() - first.x1()) + Math.abs(first.y2() - first.y1());
            int secondBridgeDistance = Math.abs(second.x2() - second.x1()) + Math.abs(second.y2() - second.y1());
            return Integer.compare(firstBridgeDistance, secondBridgeDistance);
        });

        return findBridgeChainRoute(
            candidates, targetX, targetY, mergeGoal, team, item, belt, junction, bridge,
            reservedDrills, virtualBelts, reservedBridges
        );
    }

    private static BridgeRoute findBridgeChainRoute(
        List<BridgePair> candidates,
        int targetX,
        int targetY,
        boolean mergeGoal,
        Team team,
        Item item,
        Block belt,
        Block junction,
        ItemBridge bridge,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBelts,
        Set<Long> reservedBridges
    ) {
        PriorityQueue<BridgeChainState> open = new PriorityQueue<>((first, second) -> {
            BridgePair firstEnd = first.pairs().get(first.pairs().size() - 1);
            BridgePair secondEnd = second.pairs().get(second.pairs().size() - 1);
            int firstDistance = Math.abs(firstEnd.x2() - targetX) + Math.abs(firstEnd.y2() - targetY);
            int secondDistance = Math.abs(secondEnd.x2() - targetX) + Math.abs(secondEnd.y2() - targetY);
            if (firstDistance != secondDistance) return Integer.compare(firstDistance, secondDistance);
            return Integer.compare(first.pairs().size(), second.pairs().size());
        });
        Set<BridgeChainKey> seen = new HashSet<>();
        int seeds = 0;
        for (BridgePair candidate : candidates) {
            if (seeds >= MAX_BRIDGE_ROUTE_SEEDS) break;
            Set<Long> endpoints = Set.of(
                packPos(candidate.x1(), candidate.y1()), packPos(candidate.x2(), candidate.y2())
            );
            BridgeChainState state = new BridgeChainState(List.of(candidate), endpoints);
            if (seen.add(bridgeChainKey(state.pairs()))) {
                open.add(state);
                seeds++;
            }
        }

        int expanded = 0;
        while (!open.isEmpty() && expanded < MAX_BRIDGE_ROUTE_CANDIDATES) {
            BridgeChainState state = open.poll();
            expanded++;
            BridgePair lastPair = state.pairs().get(state.pairs().size() - 1);
            SearchResult route = findAStarPath(
                lastPair.x2(), lastPair.y2(), targetX, targetY, team, belt, junction,
                mergeGoal, item, reservedDrills, virtualBelts
            );
            if (route.status() == SearchStatus.FOUND && !route.path().isEmpty()
                && isStaticallyDirectedPath(route.path(), team, item)
                && pathReachesTarget(route.path(), targetX, targetY, mergeGoal, team, item, virtualBelts)) {
                Node bridgeEnd = route.path().get(0);
                boolean pathConflict = false;
                for (int i = 1; i < route.path().size(); i++) {
                    long key = packPos(route.path().get(i).x(), route.path().get(i).y());
                    if (state.endpointCells().contains(key)
                        || (reservedBridges != null && reservedBridges.contains(key))) {
                        pathConflict = true;
                        break;
                    }
                }
                if (bridgeEnd.x() == lastPair.x2() && bridgeEnd.y() == lastPair.y2()
                    && bridgeNeighborDirectionValid(lastPair.dir2(), bridgeEnd.dir()) && !pathConflict) {
                    List<BridgePair> completeChain = new ArrayList<>(state.pairs());
                    completeChain.set(
                        completeChain.size() - 1,
                        withBridgeEndOutput(lastPair, bridgeEnd.dir())
                    );
                    if (bridgeChainValid(completeChain, bridge.range, reservedBridges)) {
                        return new BridgeRoute(
                            new ArrayList<>(route.path().subList(1, route.path().size())),
                            completeChain,
                            mergeGoal
                        );
                    }
                }
            }

            if (state.pairs().size() >= MAX_BRIDGE_CHAIN_HOPS) continue;
            for (BridgeChainState next : expandBridgeChainState(
                state, targetX, targetY, team, bridge, reservedDrills, virtualBelts, reservedBridges
            )) {
                BridgeChainKey key = bridgeChainKey(next.pairs());
                if (seen.add(key)) open.add(next);
            }
        }
        return null;
    }

    private static List<BridgeChainState> expandBridgeChainState(
        BridgeChainState state,
        int targetX,
        int targetY,
        Team team,
        ItemBridge bridge,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBelts,
        Set<Long> reservedBridges
    ) {
        List<BridgeChainState> nextStates = new ArrayList<>();
        BridgePair previous = state.pairs().get(state.pairs().size() - 1);
        int currentDistance = Math.abs(previous.x2() - targetX) + Math.abs(previous.y2() - targetY);
        Set<Long> unavailable = new HashSet<>(state.endpointCells());
        if (reservedBridges != null) unavailable.addAll(reservedBridges);

        for (int sourceDirection = 0; sourceDirection < 4; sourceDirection++) {
            int sourceX = previous.x2() + DX[sourceDirection];
            int sourceY = previous.y2() + DY[sourceDirection];
            int sourceDistance = Math.abs(sourceX - targetX) + Math.abs(sourceY - targetY);
            if (sourceDistance >= currentDistance
                || !bridgeNeighborDirectionValid(previous.dir2(), sourceDirection)) continue;
            Tile sourceTile = Vars.world.tile(sourceX, sourceY);

            int sourceInputDirection = (sourceDirection + 2) & 3;
            for (int linkDirection = 0; linkDirection < 4; linkDirection++) {
                if (!bridgeNeighborDirectionValid(linkDirection, sourceInputDirection)) continue;
                boolean sourceAvailable = bridgeEndpointAvailable(
                    bridge, team, sourceTile, sourceX, sourceY, linkDirection,
                    reservedDrills, virtualBelts, unavailable
                );
                if (!sourceAvailable) continue;
                for (int distance = bridge.range; distance >= 2; distance--) {
                    int endX = sourceX + DX[linkDirection] * distance;
                    int endY = sourceY + DY[linkDirection] * distance;
                    int endDistance = Math.abs(endX - targetX) + Math.abs(endY - targetY);
                    if (endDistance >= sourceDistance) continue;
                    Tile endTile = Vars.world.tile(endX, endY);
                    int reverseDirection = (linkDirection + 2) & 3;
                    boolean endAvailable = bridgeEndpointAvailable(
                        bridge, team, endTile, endX, endY, reverseDirection,
                        reservedDrills, virtualBelts, unavailable
                    );
                    boolean validGeometry = bridge.positionsValid(sourceX, sourceY, endX, endY)
                        && bridgeDirectionsValid(
                            sourceX, sourceY, endX, endY, linkDirection, reverseDirection
                        );
                    String reason = bridgePreflightReason(
                        sourceX, sourceY, endX, endY, bridge.range,
                        sourceAvailable, endAvailable, true, validGeometry
                    );
                    if (!reason.isEmpty()) continue;

                    BridgePair nextPair = new BridgePair(
                        sourceX, sourceY, endX, endY,
                        linkDirection, reverseDirection, sourceInputDirection, -1
                    );
                    List<BridgePair> pairs = new ArrayList<>(state.pairs());
                    pairs.set(pairs.size() - 1, withBridgeEndOutput(previous, sourceDirection));
                    pairs.add(nextPair);
                    if (!bridgeChainValid(pairs, bridge.range, reservedBridges)) continue;
                    Set<Long> endpoints = new HashSet<>(state.endpointCells());
                    endpoints.add(packPos(sourceX, sourceY));
                    endpoints.add(packPos(endX, endY));
                    nextStates.add(new BridgeChainState(pairs, endpoints));
                }
            }
        }
        return nextStates;
    }

    private static BridgeChainKey bridgeChainKey(List<BridgePair> pairs) {
        BridgePair first = pairs.get(0);
        BridgePair last = pairs.get(pairs.size() - 1);
        return new BridgeChainKey(
            first.x1(), first.y1(), first.x2(), first.y2(), first.dir1(),
            last.x2(), last.y2(), last.dir2(), pairs.size()
        );
    }

    private static int drillDirectionFromBridgeEndpoint(int minX, int minY, int size, int x, int y) {
        if (x >= minX && x < minX + size && y == minY - 1) return 1;
        if (x >= minX && x < minX + size && y == minY + size) return 3;
        if (x == minX - 1 && y >= minY && y < minY + size) return 0;
        if (x == minX + size && y >= minY && y < minY + size) return 2;
        return -1;
    }

    private static SearchResult considerDrillExit(
        SearchResult best,
        int sx,
        int sy,
        int minX,
        int minY,
        int size,
        int targetX,
        int targetY,
        boolean mergeGoal,
        Team team,
        Item item,
        Block belt,
        Block junction,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBelts
    ) {
        if (!isWalkableStart(sx, sy, team, reservedDrills, virtualBelts)) return best;
        SearchResult candidate = findAStarPath(
            sx, sy, targetX, targetY, team, belt, junction, mergeGoal, item, reservedDrills, virtualBelts
        );
        if (candidate.status() == SearchStatus.FOUND
            && isStaticallyDirectedPath(candidate.path(), team, item)
            && pathReachesTarget(candidate.path(), targetX, targetY, mergeGoal, team, item, virtualBelts)
            && drillCanFeedFirstBelt(candidate.path(), minX, minY, size)) {
            return best == null || best.status() != SearchStatus.FOUND
                || candidate.path().size() < best.path().size() ? candidate : best;
        }
        if (best == null || (best.status() != SearchStatus.FOUND
            && candidate.status() == SearchStatus.BUDGET_EXHAUSTED)) return candidate;
        return best;
    }

    private static boolean drillCanFeedFirstBelt(List<Node> path, int minX, int minY, int size) {
        if (path == null || path.isEmpty()) return false;
        Node first = path.get(0);
        int drillMinX = minX;
        int drillMinY = minY;
        for (int y = drillMinY; y < drillMinY + size; y++) {
            for (int x = drillMinX; x < drillMinX + size; x++) {
                int dx = first.x - x;
                int dy = first.y - y;
                if (Math.abs(dx) + Math.abs(dy) == 1) {
                    int outputDir = dx > 0 ? 0 : dx < 0 ? 2 : dy > 0 ? 1 : 3;
                    return (first.dir & 3) == outputDir;
                }
            }
        }
        return false;
    }

    private static Jval inspectLogistics(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String teamName = JsonUtil.getString(params, "team", "");
        Team team = resolveTeam(teamName);
        int limit = JsonUtil.getInt(params, "limit", LogisticsInspector.DEFAULT_LIMIT);
        return LogisticsInspector.inspect(team, limit, dispatcher.getSessionSnapshot());
    }

    /** 使用静态方向接收关系搜索；满载只影响瞬时接收，不作为永久断路。 */
    private static SearchResult findAStarPath(
        int sx,
        int sy,
        int gx,
        int gy,
        Team team,
        Block belt,
        Block junction,
        boolean mergeGoal,
        Item item,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBeltDirs
    ) {
        int w = Vars.world.width();
        int h = Vars.world.height();
        if (sx < 0 || sy < 0 || gx < 0 || gy < 0 || sx >= w || sy >= h || gx >= w || gy >= h) {
            return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        }
        if (reservedDrills != null && isInsideRects(sx, sy, reservedDrills)) {
            return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        }
        // 起点若已被本批传送带占用且不是汇流目标，直接拒绝避免覆盖朝向
        if (virtualBeltDirs != null && virtualBeltDirs.containsKey(packPos(sx, sy)) && !(mergeGoal && sx == gx && sy == gy)) {
            return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        }

        Tile start = Vars.world.tile(sx, sy);
        if (start == null || (start.solid() && start.build == null)
            || (start.floor() != null && start.floor().isDeep())) {
            return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        }
        if (start.build != null && start.build.team != team) {
            return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        }
        if (start.build != null && !(start.build.block instanceof Conveyor || start.build.block instanceof Junction)) {
            return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        }

        Tile goalTile = Vars.world.tile(gx, gy);
        if (goalTile == null) return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        Integer virtualGoalDir = virtualBeltDirs == null ? null : virtualBeltDirs.get(packPos(gx, gy));
        if (mergeGoal && virtualGoalDir == null && (goalTile.build == null || goalTile.build.team != team
            || !(goalTile.build.block instanceof Conveyor || goalTile.build.block instanceof Junction))) {
            return new SearchResult(SearchStatus.INVALID_ENDPOINT, List.of(), 0);
        }

        PriorityQueue<Node> open = new PriorityQueue<>(Comparator.comparingDouble(Node::f));
        Map<Long, Float> bestG = new HashMap<>();

        // 已有传送带只能沿真实朝向延伸；空格才尝试四个起始朝向。
        int firstDirection = start.build != null && start.build.block instanceof Conveyor
            ? (start.build.rotation & 3) : -1;
        boolean startJunction = start.build != null && start.build.block instanceof Junction;
        for (int d = 0; d < 4; d++) {
            if (firstDirection >= 0 && d != firstDirection) continue;
            float hCost = Math.abs(gx - sx) + Math.abs(gy - sy);
            Node n = new Node(sx, sy, d, 0f, hCost, startJunction, null);
            long key = packKey(sx, sy, d);
            bestG.put(key, 0f);
            open.add(n);
        }

        int expanded = 0;
        while (!open.isEmpty() && expanded < MAX_ASTAR_NODES) {
            Node cur = open.poll();
            expanded++;

            boolean reachedMerge = mergeGoal && cur.x == gx && cur.y == gy
                && mergeGoalAccepts(goalTile.build, virtualGoalDir, item, cur.dir);
            int receiverDirection = mergeGoal ? -1 : receiverDirectionToTarget(cur.x, cur.y, gx, gy, team, item);
            boolean reachedReceiver = receiverDirection >= 0;
            boolean reachedEmptyGoal = !mergeGoal && goalTile.build == null && cur.x == gx && cur.y == gy;
            if (reachedMerge || reachedReceiver || reachedEmptyGoal) {
                List<Node> raw = new ArrayList<>();
                Node p = cur;
                while (p != null) {
                    raw.add(p);
                    p = p.parent;
                }
                Collections.reverse(raw);
                // 修正每个格子的出口朝向指向下一格
                List<Node> oriented = new ArrayList<>(raw.size());
                for (int i = 0; i < raw.size(); i++) {
                    Node curr = raw.get(i);
                    int outDir = curr.dir;
                    if (i + 1 < raw.size()) {
                        Node nxt = raw.get(i + 1);
                        outDir = dirBetween(curr.x, curr.y, nxt.x, nxt.y);
                    } else if (receiverDirection >= 0) {
                        outDir = receiverDirection;
                    } else if (curr.x != gx || curr.y != gy) {
                        outDir = dirBetween(curr.x, curr.y, gx, gy);
                    }
                    oriented.add(new Node(curr.x, curr.y, outDir, curr.g, curr.f, curr.isJunction, null));
                }
                return new SearchResult(SearchStatus.FOUND, oriented, expanded);
            }

            long curKey = packKey(cur.x, cur.y, cur.dir);
            if (cur.g > bestG.getOrDefault(curKey, Float.POSITIVE_INFINITY) + 0.001f) continue;

            for (int nd = 0; nd < 4; nd++) {
                // 弯道需靠侧向接收，满载时才可能临时接纳，不能作为稳定静态连通。
                if (cur.parent != null && nd != cur.dir) continue;
                if (cur.parent == null && start.build != null && start.build.block instanceof Conveyor && nd != cur.dir) continue;
                int nx = cur.x + DX[nd];
                int ny = cur.y + DY[nd];
                if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;

                Tile nt = Vars.world.tile(nx, ny);
                if (nt == null) continue;

                boolean isGoalTile = (nx == gx && ny == gy);
                boolean stepJunction = false;
                float stepCost = (nd == cur.dir) ? 1.0f : 1.35f;

                // 避开同批次已规划进 BuildPlan 的钻头矩形
                if (reservedDrills != null && isInsideRects(nx, ny, reservedDrills)) continue;

                // 检查同批次虚拟传送带占位（避免覆盖、避免对顶）
                Integer vDir = virtualBeltDirs != null ? virtualBeltDirs.get(packPos(nx, ny)) : null;
                if (isGoalTile && !mergeGoal && nt.build != null) continue;
                if (isGoalTile && mergeGoal) {
                    if (!mergeGoalAccepts(nt.build, vDir, item, nd)) continue;
                } else if (vDir != null) {
                    if (isGoalTile && mergeGoal) {
                        if (!mergeGoalAccepts(nt.build, vDir, item, nd)) continue;
                    } else if (vDir == -1) {
                        stepJunction = true;
                    } else if (vDir != nd) {
                        continue;
                    } else {
                        // 新带道沿同一方向连续接入。
                    }
                } else if (!isGoalTile) {
                    if (nt.solid() && nt.build == null) continue;
                    if (nt.floor() != null && nt.floor().isDeep()) continue;
                    if (nt.build != null) {
                        if (nt.build.team != team) continue;
                        if (nt.build.block instanceof Conveyor && junction != null
                            && (nt.build.rotation & 3) != nd) {
                            // 垂直穿越已有传送带时可自动替换为 junction 交叉器
                            if ((nt.build.rotation & 1) == (nd & 1)) continue;
                            stepJunction = true;
                        } else if (nt.build.block instanceof Junction) {
                            stepJunction = true;
                        } else if (nt.build.block instanceof Conveyor) {
                            if ((nt.build.rotation & 3) != nd) continue;
                        } else {
                            continue;
                        }
                    } else if (!Build.validPlace(belt, team, nx, ny, nd)) {
                        // 尊重战役教学空气墙（limitMapArea 等）！
                        continue;
                    }
                } else {
                    if (nt.solid() && nt.build == null) continue;
                    if (mergeGoal && nt.build != null && nt.build.block instanceof Conveyor) {
                        int existingDir = nt.build.rotation & 3;
                        if (existingDir == ((nd + 2) & 3)) continue;
                    }
                }

                float ng = cur.g + stepCost;
                long nKey = packKey(nx, ny, nd);
                if (ng < bestG.getOrDefault(nKey, Float.POSITIVE_INFINITY)) {
                    bestG.put(nKey, ng);
                    float hCost = Math.abs(gx - nx) + Math.abs(gy - ny);
                    open.add(new Node(nx, ny, nd, ng, ng + hCost, stepJunction, cur));
                }
            }
        }
        return new SearchResult(classifySearchExit(open.isEmpty(), expanded, MAX_ASTAR_NODES), List.of(), expanded);
    }

    private static Jval applyPath(
        List<Node> path,
        Block belt,
        Block junction,
        Team team,
        boolean godMode,
        boolean remoteClient,
        boolean mergeGoal
    ) {
        return applyPath(path, belt, junction, team, godMode, remoteClient, mergeGoal, null, null);
    }

    private static Jval applyPath(
        List<Node> path,
        Block belt,
        Block junction,
        Team team,
        boolean godMode,
        boolean remoteClient,
        boolean mergeGoal,
        Map<Long, Integer> virtualBeltDirs,
        ObjectIntMap<Item> budget
    ) {
        boolean consume = !remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team);
        CoreBlock.CoreBuild core = consume ? requireCore(team) : null;
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;

        int[] planned = countPathBuilds(path, belt, junction, team, virtualBeltDirs, mergeGoal);
        int plannedBelts = planned[0];
        int plannedJunctions = planned[1];
        int enqueuedBelts = 0;
        int enqueuedJunctions = 0;
        int verifiedBelts = 0;
        int verifiedJunctions = 0;
        int skipped = 0;
        boolean uncertain = false;
        boolean sideEffectOccurred = false;

        for (int i = 0; i < path.size(); i++) {
            Node n = path.get(i);
            Tile tile = Vars.world.tile(n.x, n.y);
            if (tile == null) {
                skipped++;
                continue;
            }
            // 目标格如果已经是核心/接收建筑，则不要覆盖它
            if (tile.build != null && tile.build.block instanceof CoreBlock) {
                continue;
            }
            long pk = packPos(n.x, n.y);
            Integer vDir = virtualBeltDirs != null ? virtualBeltDirs.get(pk) : null;
            // 汇流模式下最后一格若是已有或已规划传送带/交叉器，直接保留主干不覆盖！
            if (mergeGoal && i == path.size() - 1) {
                if (vDir != null || (tile.build != null
                    && (tile.build.block instanceof Conveyor || tile.build.block instanceof Junction))) {
                    continue;
                }
            }
            Block placeBlock = (n.isJunction && junction != null) ? junction : belt;

            if (tile.build != null && tile.build.team == team && tile.build.block == placeBlock
                && (placeBlock instanceof Junction || (tile.build.rotation & 3) == (n.dir & 3))) {
                continue;
            }
            if (vDir != null && placeBlock instanceof Junction && vDir == -1) {
                continue;
            }
            // 若已在同批规划为普通传送带且非交叉器升级，避免重复覆盖导致朝向错乱
            if (vDir != null && !(placeBlock instanceof Junction)) {
                continue;
            }

            if (remoteClient) {
                if (playerUnit == null || playerUnit.dead() || playerUnit.plans == null) {
                    uncertain = true;
                    skipped++;
                    break;
                }
                try {
                    if (budget != null) deductRequirements(budget, placeBlock.requirements);
                    playerUnit.addBuild(new BuildPlan(n.x, n.y, n.dir, placeBlock));
                    if (containsBuildPlan(playerUnit, n.x, n.y, n.dir, placeBlock)) {
                        if (placeBlock instanceof Junction) enqueuedJunctions++;
                        else enqueuedBelts++;
                    } else {
                        skipped++;
                    }
                    if (virtualBeltDirs != null) {
                        virtualBeltDirs.put(pk, placeBlock instanceof Junction ? -1 : (n.dir & 3));
                    }
                } catch (Throwable failure) {
                    skipped++;
                    uncertain = true;
                    break;
                }
                continue;
            }

            // 交叉器覆盖已有垂直传送带时允许直接替换
            boolean allowReplace = placeBlock instanceof Junction && tile.build != null && tile.build.block instanceof Conveyor;
            if (!allowReplace && !Build.validPlace(placeBlock, team, n.x, n.y, n.dir)) {
                skipped++;
                continue;
            }
            if (consume && !core.items.has(placeBlock.requirements)) {
                skipped++;
                break;
            }
            if (consume) {
                core.items.remove(placeBlock.requirements);
                sideEffectOccurred = true;
            }
            if (budget != null) {
                deductRequirements(budget, placeBlock.requirements);
            }
            try {
                Call.constructFinish(tile, placeBlock, null, (byte) n.dir, team, null);
                sideEffectOccurred = true;
            } catch (Throwable failure) {
                skipped++;
                uncertain = true;
                break;
            }
            if (!matchesPlacedBlock(tile, placeBlock, team, n.dir)) {
                skipped++;
                continue;
            }
            if (virtualBeltDirs != null) {
                virtualBeltDirs.put(pk, placeBlock instanceof Junction ? -1 : (n.dir & 3));
            }
            if (placeBlock instanceof Junction) verifiedJunctions++;
            else verifiedBelts++;
        }

        if (remoteClient && (enqueuedBelts + enqueuedJunctions) > 0) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }
        String status;
        if (remoteClient && skipped == 0 && enqueuedBelts == plannedBelts && enqueuedJunctions == plannedJunctions) {
            status = "QUEUED";
        } else if (!remoteClient && skipped == 0 && verifiedBelts == plannedBelts && verifiedJunctions == plannedJunctions) {
            status = "COMPLETED";
        } else {
            status = uncertain ? "UNKNOWN" : "FAILED";
        }
        return summarizePath(path, belt.name, status, plannedBelts, plannedJunctions,
            enqueuedBelts, enqueuedJunctions, verifiedBelts, verifiedJunctions,
            remoteClient, skipped,
            partialFailureStatus(status, sideEffectOccurred,
                enqueuedBelts + enqueuedJunctions, verifiedBelts + verifiedJunctions));
    }

    private static Jval summarizePath(
        List<Node> path,
        String beltName,
        String status,
        int plannedBelts,
        int plannedJunctions,
        int enqueuedBelts,
        int enqueuedJunctions,
        int verifiedBelts,
        int verifiedJunctions,
        boolean remoteClient,
        int skipped,
        boolean partial
    ) {
        Jval res = JsonUtil.obj();
        boolean accepted = legacySuccessStatus(status);
        res.put("status", status);
        res.put("ok", accepted);
        res.put("routed", accepted);
        res.put("dryRun", "PREVIEW".equals(status));
        res.put("partial", partial);
        res.put("block", beltName);
        res.put("pathLength", path.size());
        res.put("plannedBelts", plannedBelts);
        res.put("plannedJunctions", plannedJunctions);
        res.put("enqueuedBelts", enqueuedBelts);
        res.put("enqueuedJunctions", enqueuedJunctions);
        res.put("verifiedBelts", verifiedBelts);
        res.put("verifiedJunctions", verifiedJunctions);
        res.put("placedBelts", verifiedBelts);
        res.put("placedJunctions", verifiedJunctions);
        res.put("skippedCount", skipped);
        res.put("clientMode", remoteClient);
        res.put("continuousFlowProven", false);
        if (!path.isEmpty()) {
            res.put("start", path.get(0).x + "," + path.get(0).y);
            Node last = path.get(path.size() - 1);
            res.put("end", last.x + "," + last.y);
        }
        return res;
    }

    private static int[] countPathBuilds(
        List<Node> path,
        Block belt,
        Block junction,
        Team team,
        Map<Long, Integer> virtualBeltDirs,
        boolean mergeGoal
    ) {
        int belts = 0;
        int junctions = 0;
        for (int i = 0; i < path.size(); i++) {
            Node node = path.get(i);
            Tile tile = Vars.world.tile(node.x, node.y);
            if (tile == null || (mergeGoal && i == path.size() - 1)) continue;
            Integer plannedDir = virtualBeltDirs == null ? null : virtualBeltDirs.get(packPos(node.x, node.y));
            Block plannedBlock = node.isJunction && junction != null ? junction : belt;
            if (plannedDir != null) continue;
            if (tile.build != null && tile.build.team == team
                && (tile.build.block instanceof Junction
                    || (tile.build.block instanceof Conveyor && (tile.build.rotation & 3) == (node.dir & 3)))) continue;
            if (plannedBlock instanceof Junction) junctions++;
            else belts++;
        }
        return new int[]{belts, junctions};
    }

    private static boolean containsBuildPlan(Unit unit, int x, int y, int rotation, Block block) {
        for (BuildPlan plan : unit.plans) {
            if (!plan.breaking && plan.x == x && plan.y == y && plan.block == block && (plan.rotation & 3) == (block.planRotation(rotation) & 3)) {
                return true;
            }
        }
        return false;
    }

    private static boolean matchesPlacedBlock(Tile tile, Block block, Team team, int rotation) {
        return tile != null && tile.build != null && tile.build.team == team
            && tile.build.block == block && (!block.rotate || block.size > 1 || (tile.build.rotation & 3) == (rotation & 3));
    }

    private static List<int[]> scoreDrillSites(
        Drill drill,
        Item ore,
        Team team,
        Set<Long> cluster,
        int cx,
        int cy,
        int coreX,
        int coreY,
        int radius
    ) {
        List<int[]> sites = new ArrayList<>();
        int size = drill.size;
        int offset = -(size - 1) / 2;
        int w = Vars.world.width();
        int h = Vars.world.height();

        for (int y = Math.max(1, cy - radius); y <= Math.min(h - 2, cy + radius); y++) {
            for (int x = Math.max(1, cx - radius); x <= Math.min(w - 2, cx + radius); x++) {
                if (!Build.validPlace(drill, team, x, y, 0)) continue;
                int coverage = 0;
                for (int oy = 0; oy < size; oy++) {
                    for (int ox = 0; ox < size; ox++) {
                        Tile t = Vars.world.tile(x + offset + ox, y + offset + oy);
                        if (t != null && t.drop() == ore && cluster.contains(packPos(t.x, t.y))) coverage++;
                    }
                }
                if (coverage <= 0) continue;
                int distSq = (x - coreX) * (x - coreX) + (y - coreY) * (y - coreY);
                sites.add(new int[]{x, y, coverage, distSq});
            }
        }

        // 优先覆盖纯度最高（例如 4/4），其次距核心最近
        sites.sort((a, b) -> {
            if (b[2] != a[2]) return Integer.compare(b[2], a[2]);
            return Integer.compare(a[3], b[3]);
        });
        return sites;
    }

    private static int[] findBestDrillExit(
        int minX,
        int minY,
        int size,
        int targetX,
        int targetY,
        Team team,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBeltDirs
    ) {
        int[] best = null;
        float bestDist = Float.POSITIVE_INFINITY;
        for (int x = minX; x < minX + size; x++) {
            int[][] edges = {{x, minY - 1}, {x, minY + size}};
            for (int[] e : edges) {
                float d = dist(e[0], e[1], targetX, targetY);
                if (isWalkableStart(e[0], e[1], team, reservedDrills, virtualBeltDirs) && d < bestDist) {
                    bestDist = d;
                    best = e;
                }
            }
        }
        for (int y = minY; y < minY + size; y++) {
            int[][] edges = {{minX - 1, y}, {minX + size, y}};
            for (int[] e : edges) {
                float d = dist(e[0], e[1], targetX, targetY);
                if (isWalkableStart(e[0], e[1], team, reservedDrills, virtualBeltDirs) && d < bestDist) {
                    bestDist = d;
                    best = e;
                }
            }
        }
        return best;
    }

    private static int[] findAdjacentEdgeToTarget(
        int tx,
        int ty,
        int fromX,
        int fromY,
        Team team,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBeltDirs
    ) {
        Tile targetTile = Vars.world.tile(tx, ty);
        if (targetTile == null || targetTile.build == null) return new int[]{tx, ty};
        Building b = targetTile.build;
        int size = b.block.size;
        int offset = -(size - 1) / 2;
        int minX = b.tileX() + offset;
        int minY = b.tileY() + offset;
        return findBestDrillExit(minX, minY, size, fromX, fromY, team, reservedDrills, virtualBeltDirs);
    }

    private static boolean isWalkableStart(
        int x,
        int y,
        Team team,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBeltDirs
    ) {
        if (reservedDrills != null && isInsideRects(x, y, reservedDrills)) return false;
        if (virtualBeltDirs != null && virtualBeltDirs.containsKey(packPos(x, y))) return false;
        Tile t = Vars.world.tile(x, y);
        if (t == null) return false;
        if (t.solid() && t.build == null) return false;
        if (t.floor() != null && t.floor().isDeep()) return false;
        if (t.build != null && t.build.team != team) return false;
        return t.build == null || t.build.block instanceof CoreBlock || t.build.block instanceof Conveyor;
    }

    private static int receiverDirectionToTarget(int x, int y, int gx, int gy, Team team, Item item) {
        Tile goalTile = Vars.world.tile(gx, gy);
        if (goalTile == null || goalTile.build == null || goalTile.build.team != team) return -1;
        Building goal = goalTile.build;
        int offset = -(goal.block.size - 1) / 2;
        int minX = goal.tileX() + offset;
        int minY = goal.tileY() + offset;
        for (int ty = minY; ty < minY + goal.block.size; ty++) {
            for (int tx = minX; tx < minX + goal.block.size; tx++) {
                int dx = tx - x;
                int dy = ty - y;
                if (Math.abs(dx) + Math.abs(dy) != 1) continue;
                int incomingDir = dx > 0 ? 0 : dx < 0 ? 2 : dy > 0 ? 1 : 3;
                if (staticBeltAccepts(goal, item, incomingDir)) return incomingDir;
            }
        }
        return -1;
    }

    /** 只检查静态接收关系，不把临时满载当成永久拒收。 */
    private static boolean staticBeltAccepts(Building target, Item item, int incomingDir) {
        if (target == null || target.block == null) return false;
        if (target.block instanceof CoreBlock || target.block instanceof Junction) return true;
        if (target.block instanceof Conveyor) return stableConveyorInput(incomingDir, target.rotation);
        return item != null && target.block.hasItems && target.block.consumesItem(item);
    }

    private static Item firstStaticallyAcceptedItem(Building target) {
        return firstStaticallyAcceptedItem(target, null);
    }

    private static Item firstStaticallyAcceptedItem(Building target, Item preferred) {
        if (target == null || target.block == null) return null;
        if (target.block instanceof CoreBlock || target.block instanceof Conveyor || target.block instanceof Junction) {
            if (preferred != null) return preferred;
            return Vars.content.items().size > 0 ? Vars.content.items().first() : null;
        }
        if (preferred != null) return staticBeltAccepts(target, preferred, 0) ? preferred : null;
        for (Item item : Vars.content.items()) {
            if (staticBeltAccepts(target, item, 0)) return item;
        }
        return null;
    }

    private static boolean mergeGoalAccepts(Building target, Integer virtualDir, Item item, int incomingDir) {
        if (virtualDir != null) return virtualDir == -1 || (virtualDir & 3) == (incomingDir & 3);
        return staticBeltAccepts(target, item, incomingDir);
    }

    private static boolean isStaticallyDirectedPath(List<Node> path, Team team, Item item) {
        if (path == null || path.isEmpty()) return false;
        for (int i = 0; i < path.size(); i++) {
            Node node = path.get(i);
            Tile tile = Vars.world.tile(node.x, node.y);
            if (tile == null || (tile.solid() && tile.build == null)
                || (tile.floor() != null && tile.floor().isDeep())) return false;
            if (tile.build != null) {
                if (tile.build.team != team) return false;
                if (node.isJunction) {
                    if (!(tile.build.block instanceof Junction || tile.build.block instanceof Conveyor)) return false;
                } else if (tile.build.block instanceof Conveyor) {
                    if (!stableConveyorInput(node.dir, tile.build.rotation)) return false;
                } else if (!(tile.build.block instanceof Junction)) {
                    return false;
                }
            }
        }
        for (int i = 0; i + 1 < path.size(); i++) {
            Node from = path.get(i);
            Node to = path.get(i + 1);
            int incomingDir = dirBetween(from.x, from.y, to.x, to.y);
            if ((from.dir & 3) != incomingDir) return false;
            if (to.isJunction) continue;
            if ((to.dir & 3) != incomingDir) return false;
            Tile tile = Vars.world.tile(to.x, to.y);
            if (tile != null && tile.build != null && tile.build.team != team) return false;
        }
        return true;
    }

    private static boolean pathReachesTarget(
        List<Node> path,
        int targetX,
        int targetY,
        boolean mergeGoal,
        Team team,
        Item item,
        Map<Long, Integer> virtualBelts
    ) {
        if (path == null || path.isEmpty()) return false;
        Node last = path.get(path.size() - 1);
        if (mergeGoal) {
            if (last.x != targetX || last.y != targetY) return false;
            Tile target = Vars.world.tile(targetX, targetY);
            Integer virtualDir = virtualBelts == null ? null : virtualBelts.get(packPos(targetX, targetY));
            if (virtualDir != null) return virtualDir == -1 || (virtualDir & 3) == (last.dir & 3);
            return target != null && target.build != null && target.build.team == team
                && (target.build.block instanceof Conveyor || target.build.block instanceof Junction)
                && staticBeltAccepts(target.build, item, last.dir);
        }

        Tile target = Vars.world.tile(targetX, targetY);
        if (target == null) return false;
        if (target.build == null) return last.x == targetX && last.y == targetY;
        int receiverDir = receiverDirectionToTarget(last.x, last.y, targetX, targetY, team, item);
        return receiverDir >= 0 && (last.dir & 3) == receiverDir;
    }

    private static void addReqs(ObjectIntMap<Item> target, mindustry.type.ItemStack[] reqs) {
        if (reqs == null) return;
        for (mindustry.type.ItemStack s : reqs) {
            target.increment(s.item, 0, s.amount);
        }
    }

    private static void addPathRequirements(
        ObjectIntMap<Item> target,
        List<Node> path,
        Block belt,
        Block junction,
        Map<Long, Integer> reserved
    ) {
        if (path == null) return;
        for (Node n : path) {
            Tile t = Vars.world.tile(n.x, n.y);
            if (t == null || (t.build != null && t.build.block instanceof CoreBlock)) continue;
            Block pb = (n.isJunction && junction != null) ? junction : belt;
            if (t.build != null && t.build.block == pb) continue;
            if (reserved != null && reserved.containsKey(packPos(n.x, n.y)) && !(pb instanceof Junction)) continue;
            addReqs(target, pb.requirements);
        }
    }

    private static boolean hasBudget(ObjectIntMap<Item> budget, ObjectIntMap<Item> need) {
        for (ObjectIntMap.Entry<Item> e : need.entries()) {
            if (budget.get(e.key, 0) < e.value) return false;
        }
        return true;
    }

    private static void deductMap(ObjectIntMap<Item> budget, ObjectIntMap<Item> need) {
        for (ObjectIntMap.Entry<Item> e : need.entries()) {
            budget.put(e.key, Math.max(0, budget.get(e.key, 0) - e.value));
        }
    }

    private static boolean isInsideRects(int x, int y, List<int[]> rects) {
        for (int[] r : rects) {
            int rx = r[0], ry = r[1], rs = r[2];
            if (x >= rx && x < rx + rs && y >= ry && y < ry + rs) {
                return true;
            }
        }
        return false;
    }

    private static boolean overlapsAny(int x, int y, int size, List<int[]> rects) {
        for (int[] r : rects) {
            int rx = r[0], ry = r[1], rs = r[2];
            if (x < rx + rs && x + size > rx && y < ry + rs && y + size > ry) {
                return true;
            }
        }
        return false;
    }

    /** BFS 找出距离搜索中心最近的目标连通矿簇，并明确 400 格扫描是否截断。 */
    private static ClusterScan findNearestOreCluster(
        Item ore,
        int searchCX,
        int searchCY,
        int coreX,
        int coreY,
        int radius
    ) {
        int w = Vars.world.width();
        int h = Vars.world.height();
        int seedX = -1;
        int seedY = -1;
        int bestDistSq = Integer.MAX_VALUE;

        for (int y = Math.max(0, searchCY - radius); y <= Math.min(h - 1, searchCY + radius); y++) {
            for (int x = Math.max(0, searchCX - radius); x <= Math.min(w - 1, searchCX + radius); x++) {
                Tile t = Vars.world.tile(x, y);
                if (t == null || (t.solid() && t.build == null) || t.drop() != ore) continue;
                int dSq = (x - searchCX) * (x - searchCX) + (y - searchCY) * (y - searchCY);
                if (dSq < bestDistSq) {
                    bestDistSq = dSq;
                    seedX = x;
                    seedY = y;
                }
            }
        }
        if (seedX < 0) return new ClusterScan(Collections.emptySet(), false, MAX_CLUSTER_SCAN);

        long seedKey = packPos(seedX, seedY);
        BoundedScan<Long> scanned = boundedBfs(
            seedKey,
            MAX_CLUSTER_SCAN,
            key -> {
                Tile tile = Vars.world.tile(unpackX(key), unpackY(key));
                return tile != null && (!(tile.solid() && tile.build == null)) && tile.drop() == ore;
            },
            key -> {
                List<Long> adjacent = new ArrayList<>(4);
                int x = unpackX(key);
                int y = unpackY(key);
                for (int direction = 0; direction < 4; direction++) {
                    int nx = x + DX[direction];
                    int ny = y + DY[direction];
                    if (nx >= 0 && ny >= 0 && nx < w && ny < h) adjacent.add(packPos(nx, ny));
                }
                return adjacent;
            }
        );
        return new ClusterScan(scanned.nodes(), scanned.truncated(), scanned.scannedLimit());
    }

    /**
     * 在整片矿簇包围盒上枚举对齐相位与经典排布模式（纯密铺 vs 每2排留1格传送带走廊），
     * 自动选择有效矿格覆盖总和最大的“人类老玩家式工业阵列”。
     */
    private static List<int[]> planAlignedClusterArray(
        Drill drill,
        Item ore,
        Team team,
        Set<Long> cluster,
        int minCoverage,
        int coreX,
        int coreY,
        String requestedLayout
    ) {
        int size = drill.size;
        int offset = -(size - 1) / 2;
        int minX = Integer.MAX_VALUE, minY = Integer.MAX_VALUE;
        int maxX = Integer.MIN_VALUE, maxY = Integer.MIN_VALUE;

        for (long key : cluster) {
            int x = unpackX(key);
            int y = unpackY(key);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }

        List<int[]> bestPlan = new ArrayList<>();
        int bestScore = -1;

        int startLayout;
        int endLayout;
        if ("comb-v-sandwich".equals(requestedLayout)) {
            startLayout = 1;
            endLayout = 2;
        } else if ("comb-h-sandwich".equals(requestedLayout)) {
            startLayout = 2;
            endLayout = 3;
        } else if ("bridge-lattice-2x2".equals(requestedLayout)) {
            startLayout = 3;
            endLayout = 4;
        } else {
            // 自动模式保留旧逻辑：大矿簇留走廊，小矿簇在密铺与两种梳状布局间评分。
            startLayout = cluster.size() > 12 ? 1 : 0;
            endLayout = 3;
        }
        for (int layout = startLayout; layout < endLayout; layout++) {
            for (int py = 0; py < size; py++) {
                for (int px = 0; px < size; px++) {
                    List<int[]> candidate = new ArrayList<>();
                    int score = 0;

                    int startX = minX - px;
                    int startY = minY - py;
                    int colIdx = 0;
                    for (int bx = startX; bx <= maxX + 1; bx += size) {
                        // 纵向双排留走廊：每 2 列钻头后空 1 格给传送带主干
                        if ((layout == 1 || layout == 3) && colIdx > 0 && colIdx % 2 == 0) {
                            bx += 1;
                        }
                        int rowIdx = 0;
                        for (int by = startY; by <= maxY + 1; by += size) {
                            if ((layout == 2 || layout == 3) && rowIdx > 0 && rowIdx % 2 == 0) {
                                by += 1;
                            }
                            int cx = bx - offset;
                            int cy = by - offset;
                            if (Build.validPlace(drill, team, cx, cy, 0)) {
                                int cov = 0;
                                for (int oy = 0; oy < size; oy++) {
                                    for (int ox = 0; ox < size; ox++) {
                                        Tile t = Vars.world.tile(cx + offset + ox, cy + offset + oy);
                                        if (t != null && t.drop() == ore && cluster.contains(packPos(t.x, t.y))) cov++;
                                    }
                                }
                                if (cov >= minCoverage) {
                                    int dSq = (cx - coreX) * (cx - coreX) + (cy - coreY) * (cy - coreY);
                                    candidate.add(new int[]{cx, cy, cov, dSq});
                                    // 满矿奖励权重略高，且走廊布局天然易出矿加少量整洁分
                                    score += cov * 10 + (cov == size * size ? 4 : 0);
                                }
                            }
                            rowIdx++;
                        }
                        colIdx++;
                    }
                    if (layout > 0 && !candidate.isEmpty()) {
                        score += 6; // 同等覆盖下略微偏好带走廊的老玩家式工整阵型
                    }
                    if (score > bestScore) {
                        bestScore = score;
                        bestPlan = candidate;
                    }
                }
            }
        }

        // 先放满矿纯度最高、再按离核心近到远排序（资源紧张时也先把黄金位占满）
        bestPlan.sort((a, b) -> {
            if (b[2] != a[2]) return Integer.compare(b[2], a[2]);
            return Integer.compare(a[3], b[3]);
        });
        return bestPlan;
    }

    /** 校验虚拟预算是否足够支付「钻头 + 整条规划传送带」总费用，杜绝只放钻头没钱铺带。 */
    private static boolean canAffordDrillAndPath(
        ObjectIntMap<Item> budget,
        Block drill,
        List<Node> path,
        Block belt,
        Block junction,
        boolean mergeGoal,
        Map<Long, Integer> virtualBeltDirs,
        Block bridge,
        List<BridgePair> bridges
    ) {
        ObjectIntMap<Item> need = new ObjectIntMap<>();
        if (drill.requirements != null) {
            for (mindustry.type.ItemStack s : drill.requirements) {
                need.increment(s.item, 0, s.amount);
            }
        }
        if (path != null) {
            for (int i = 0; i < path.size(); i++) {
                Node n = path.get(i);
                Tile t = Vars.world.tile(n.x, n.y);
                if (t == null) continue;
                if (t.build != null && t.build.block instanceof CoreBlock) continue;
                long pk = packPos(n.x, n.y);
                Integer vDir = virtualBeltDirs != null ? virtualBeltDirs.get(pk) : null;
                if (mergeGoal && i == path.size() - 1 && (vDir != null || (t.build != null
                    && (t.build.block instanceof Conveyor || t.build.block instanceof Junction)))) {
                    continue;
                }
                Block pb = (n.isJunction && junction != null) ? junction : belt;
                if (t.build != null && t.build.block == pb) continue;
                if (vDir != null && (!(pb instanceof Junction) || vDir == -1)) continue;
                if (pb.requirements != null) {
                    for (mindustry.type.ItemStack s : pb.requirements) {
                        need.increment(s.item, 0, s.amount);
                    }
                }
            }
        }
        addBridgeRequirements(need, bridge, bridges);
        for (ObjectIntMap.Entry<Item> e : need.entries()) {
            if (budget.get(e.key, 0) < e.value) return false;
        }
        return true;
    }

    private static void deductRequirements(ObjectIntMap<Item> budget, mindustry.type.ItemStack[] reqs) {
        if (reqs == null) return;
        for (mindustry.type.ItemStack s : reqs) {
            int rem = Math.max(0, budget.get(s.item, 0) - s.amount);
            budget.put(s.item, rem);
        }
    }

    private static boolean isDrillAlreadyConnected(
        int minX,
        int minY,
        int size,
        Team team,
        Set<Long> existingBelts,
        Map<Long, Integer> virtualBeltDirs
    ) {
        for (int x = minX; x < minX + size; x++) {
            int[][] edges = {{x, minY - 1}, {x, minY + size}};
            for (int[] e : edges) {
                long pk = packPos(e[0], e[1]);
                if (existingBelts.contains(pk) && (virtualBeltDirs == null || virtualBeltDirs.containsKey(pk))) return true;
                Tile t = Vars.world.tile(e[0], e[1]);
                if (t != null && t.build != null && t.build.team == team && t.build.block instanceof CoreBlock) {
                    return true;
                }
            }
        }
        for (int y = minY; y < minY + size; y++) {
            int[][] edges = {{minX - 1, y}, {minX + size, y}};
            for (int[] e : edges) {
                long pk = packPos(e[0], e[1]);
                if (existingBelts.contains(pk) && (virtualBeltDirs == null || virtualBeltDirs.containsKey(pk))) return true;
                Tile t = Vars.world.tile(e[0], e[1]);
                if (t != null && t.build != null && t.build.team == team && t.build.block instanceof CoreBlock) {
                    return true;
                }
            }
        }
        return false;
    }

    private static int[] findNearestBeltTarget(
        int dx,
        int dy,
        Set<Long> existingBelts,
        int maxDist,
        int coreX,
        int coreY
    ) {
        int[] best = null;
        float bestDist = maxDist + 0.01f;
        float drillToCore = dist(dx, dy, coreX, coreY);
        for (long key : existingBelts) {
            int bx = unpackX(key);
            int by = unpackY(key);
            float d = dist(dx, dy, bx, by);
            if (d < bestDist && d >= 1.5f) {
                // 优先汇入离核心更近（或距离相近）的传送带，避免逆流绕远
                if (dist(bx, by, coreX, coreY) <= drillToCore + 3f) {
                    bestDist = d;
                    best = new int[]{bx, by};
                }
            }
        }
        return best;
    }

    static long packPos(int x, int y) {
        return (((long) y) << 32) | (x & 0xFFFFFFFFL);
    }

    private static int unpackX(long key) {
        return (int) (key & 0xFFFFFFFFL);
    }

    private static int unpackY(long key) {
        return (int) (key >>> 32);
    }

    private static long packKey(int x, int y, int dir) {
        return (((long) y) << 20) | (((long) x) << 4) | (dir & 3);
    }

    private static int dirBetween(int x1, int y1, int x2, int y2) {
        int dx = x2 - x1;
        int dy = y2 - y1;
        if (Math.abs(dx) >= Math.abs(dy)) {
            return dx >= 0 ? 0 : 2;
        }
        return dy >= 0 ? 1 : 3;
    }

    private static float dist(int x1, int y1, int x2, int y2) {
        int dx = x2 - x1;
        int dy = y2 - y1;
        return (float) Math.sqrt(dx * dx + dy * dy);
    }

    private static Block requireBlock(String name) {
        Block b = Vars.content.block(name);
        if (b == null) {
            throw new BridgeDispatcher.BridgeException("BLOCK_NOT_FOUND", "未知方块: " + name);
        }
        return b;
    }

    private static CoreBlock.CoreBuild requireCore(Team team) {
        Teams.TeamData td = Vars.state.teams.get(team);
        if (td == null || !td.hasCore()) {
            throw new BridgeDispatcher.BridgeException("NO_CORE", "阵营 " + team.name + " 没有核心。");
        }
        return td.core();
    }

    private static Team resolveTeam(String name) {
        if (name == null || name.isBlank()) {
            return Vars.state.rules.defaultTeam;
        }
        String lower = name.trim().toLowerCase(Locale.ROOT);
        for (Team t : Team.all) {
            if (t.name.equalsIgnoreCase(lower) || String.valueOf(t.id).equals(lower)) {
                return t;
            }
        }
        throw new BridgeDispatcher.BridgeException("INVALID_TEAM", "未知阵营: " + name);
    }

    private static void ensureInGame() {
        if (Vars.state.isMenu()) {
            throw new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中，请先 load_map / play_sector / join_server。");
        }
    }

    private static float round2(float v) {
        return Math.round(v * 100f) / 100f;
    }
}

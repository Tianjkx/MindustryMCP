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
import java.util.BitSet;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.PriorityQueue;
import java.util.Set;
import java.util.TreeSet;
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
    // 桥阵每条钻头支路最多一跳；批次总量仍由唯一桥对预算限制为八对。
    private static final int MAX_BRIDGE_CHAIN_HOPS = 1;
    private static final int MAX_MERGE_TARGETS = 16;
    private static final int MAX_BRIDGE_MERGE_TARGETS = 4;
    private static final int MAX_LATTICE_BRIDGE_PAIRS = 8;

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
        int endOutputDir,
        String purpose
    ) {
        BridgePair(
            int x1, int y1, int x2, int y2, int dir1, int dir2,
            int sourceInputDir, int endOutputDir
        ) {
            this(x1, y1, x2, y2, dir1, dir2, sourceInputDir, endOutputDir, "");
        }
    }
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

    private record NetworkScan(
        DirectedLogisticsGraph graph,
        Set<Long> targetReachable,
        Set<Long> mergeTargets,
        Map<Long, Set<Integer>> reachableInputs
    ) {}

    static record RouteCost(
        int newOreCoverage,
        int damagedOreCoverage,
        int bridgeEndpoints,
        int newLogisticsBlocks,
        String coordinateOrder
    ) {}

    private record RouteChoice(
        List<Node> path,
        List<BridgePair> bridges,
        boolean merging,
        RouteCost cost
    ) {}

    enum PortKind {
        GROUND,
        LOGISTICS,
        JUNCTION,
        BRIDGE_SENDER,
        BRIDGE_RECEIVER,
        TARGET
    }

    enum BridgePurpose {
        CROSS_OBSTACLE,
        CROSS_EXISTING_LOGISTICS,
        PROTECT_ORE,
        LATTICE_SHORT_HOP
    }

    record Port(int pos, int inDir, PortKind kind) {
        Port {
            inDir &= 3;
            Objects.requireNonNull(kind, "kind");
        }
    }

    private record PortOrder(int y, int x, int direction, int kind) implements Comparable<PortOrder> {
        @Override
        public int compareTo(PortOrder other) {
            int compared = Integer.compare(y, other.y);
            if (compared != 0) return compared;
            compared = Integer.compare(x, other.x);
            if (compared != 0) return compared;
            compared = Integer.compare(direction, other.direction);
            return compared != 0 ? compared : Integer.compare(kind, other.kind);
        }
    }

    private static PortOrder portOrder(Port port) {
        return new PortOrder(Point2.y(port.pos()), Point2.x(port.pos()), port.inDir(), port.kind().ordinal());
    }

    record StateKey(
        Port port,
        boolean prevWasBridge,
        int bridgesUsedInPath,
        int pathLatticeHops,
        int batchBridgesUsed
    ) {}

    sealed interface RouteSegment permits BeltStep, JunctionStep, BridgeHop {}
    record BeltStep(int pos, int rotation) implements RouteSegment {}
    record JunctionStep(int pos, int travelDir, boolean upgrade) implements RouteSegment {}
    record BridgeHop(
        int sender,
        int receiver,
        int linkDir,
        int senderInputDir,
        int receiverOutputDir,
        BridgePurpose purpose
    ) implements RouteSegment {}

    record DirectedEdge(Port from, Port to, RouteSegment segment) {}
    record CellRect(int minX, int minY, int maxX, int maxY) {
        boolean contains(int x, int y) {
            return x >= minX && x < maxX && y >= minY && y < maxY;
        }

        boolean contains(int pos) {
            return contains(Point2.x(pos), Point2.y(pos));
        }

        int width() { return Math.max(0, maxX - minX); }
        int height() { return Math.max(0, maxY - minY); }
    }

    record DrillSite(int anchor, CellRect footprint, BitSet oreMask, int coverage, int outputCount) {
        DrillSite {
            oreMask = (BitSet) oreMask.clone();
        }

        @Override
        public BitSet oreMask() {
            return (BitSet) oreMask.clone();
        }
    }

    record MaterialCost(Map<String, Integer> amounts) {
        MaterialCost {
            amounts = Map.copyOf(amounts);
        }
    }

    record DrillGroup(List<DrillSite> sites, Set<Integer> reservedTiles, BitSet coveredOre, MaterialCost drillCost) {
        DrillGroup {
            sites = List.copyOf(sites);
            reservedTiles = Set.copyOf(reservedTiles);
            coveredOre = (BitSet) coveredOre.clone();
        }

        @Override
        public BitSet coveredOre() {
            return (BitSet) coveredOre.clone();
        }
    }

    static final class FlowGraph {
        private final Map<Port, Map<Port, DirectedEdge>> outgoing = new HashMap<>();
        private final Map<Port, Map<Port, DirectedEdge>> incoming = new HashMap<>();

        boolean add(DirectedEdge edge) {
            if (edge == null || edge.from() == null || edge.to() == null) return false;
            if (outgoing.getOrDefault(edge.from(), Map.of()).containsKey(edge.to())) return true;
            if (edge.from().equals(edge.to()) || canReach(edge.to(), edge.from())) return false;
            return addExisting(edge);
        }

        boolean addExisting(DirectedEdge edge) {
            if (edge == null || edge.from() == null || edge.to() == null || edge.from().equals(edge.to())) return false;
            if (outgoing.getOrDefault(edge.from(), Map.of()).containsKey(edge.to())) return true;
            outgoing.computeIfAbsent(edge.from(), ignored -> new HashMap<>()).put(edge.to(), edge);
            outgoing.computeIfAbsent(edge.to(), ignored -> new HashMap<>());
            incoming.computeIfAbsent(edge.to(), ignored -> new HashMap<>()).put(edge.from(), edge);
            incoming.computeIfAbsent(edge.from(), ignored -> new HashMap<>());
            return true;
        }

        boolean canReach(Port from, Port to) {
            if (from.equals(to)) return true;
            Set<Port> visited = new HashSet<>();
            Deque<Port> queue = new java.util.ArrayDeque<>();
            visited.add(from);
            queue.add(from);
            while (!queue.isEmpty()) {
                Port current = queue.removeFirst();
                for (Port next : outgoing.getOrDefault(current, Map.of()).keySet()) {
                    if (next.equals(to)) return true;
                    if (visited.add(next)) queue.addLast(next);
                }
            }
            return false;
        }

        Set<Port> reverseReachable(Collection<Port> targets) {
            Set<Port> reached = new HashSet<>();
            Deque<Port> queue = new java.util.ArrayDeque<>();
            for (Port target : targets) {
                if (target != null && reached.add(target)) queue.addLast(target);
            }
            while (!queue.isEmpty()) {
                Port current = queue.removeFirst();
                for (Port previous : incoming.getOrDefault(current, Map.of()).keySet()) {
                    if (reached.add(previous)) queue.addLast(previous);
                }
            }
            return reached;
        }

        Set<Port> portsAt(int pos) {
            Set<Port> result = new HashSet<>();
            for (Port port : outgoing.keySet()) if (port.pos() == pos) result.add(port);
            for (Port port : incoming.keySet()) if (port.pos() == pos) result.add(port);
            return result;
        }

        List<DirectedEdge> edges() {
            List<DirectedEdge> result = new ArrayList<>();
            for (Map<Port, DirectedEdge> edges : outgoing.values()) result.addAll(edges.values());
            result.sort(Comparator.comparing((DirectedEdge edge) -> portOrder(edge.from()))
                .thenComparing(edge -> portOrder(edge.to())));
            return result;
        }

        List<Port> reverseTopologicalOrder(Set<Port> sinks) {
            Map<Port, Integer> remainingOut = new HashMap<>();
            Set<Port> nodes = new HashSet<>();
            for (DirectedEdge edge : edges()) {
                nodes.add(edge.from());
                nodes.add(edge.to());
                remainingOut.merge(edge.from(), 1, Integer::sum);
                remainingOut.putIfAbsent(edge.to(), 0);
            }
            for (Port sink : sinks) nodes.add(sink);
            TreeSet<Port> ready = new TreeSet<>(Comparator.comparing(SmartPlannerHandlers::portOrder));
            for (Port node : nodes) if (remainingOut.getOrDefault(node, 0) == 0) ready.add(node);
            List<Port> result = new ArrayList<>(nodes.size());
            while (!ready.isEmpty()) {
                Port current = ready.pollFirst();
                result.add(current);
                for (Port previous : incoming.getOrDefault(current, Map.of()).keySet()) {
                    int nextCount = remainingOut.merge(previous, -1, Integer::sum);
                    if (nextCount == 0) ready.add(previous);
                }
            }
            if (result.size() != nodes.size()) return List.of();
            return result;
        }
    }

    static int junctionExitDirection(int incomingDirection) {
        return incomingDirection & 3;
    }

    static boolean canRouteTurn(boolean existingConveyor, int establishedDirection, int outgoingDirection) {
        return !existingConveyor || (establishedDirection & 3) == (outgoingDirection & 3);
    }

    static boolean bridgeHopBudgetAllows(boolean prevWasBridge, int batchUsed, int requested, int maximum) {
        return !prevWasBridge && batchUsed >= 0 && requested > 0 && maximum >= 0
            && batchUsed + requested <= maximum;
    }

    static boolean latticeShortHopAllowed(
        boolean collectionStage,
        boolean wholeSpanInZone,
        boolean crossesReservedFootprintOrChannel,
        int span,
        int bridgeRange,
        int latticeHopsAlreadyUsed
    ) {
        return collectionStage && wholeSpanInZone && crossesReservedFootprintOrChannel
            && span >= 2 && span <= Math.min(3, bridgeRange) && latticeHopsAlreadyUsed == 0;
    }

    static BridgePurpose bridgePurposeForEvidence(
        boolean crossesObstacle,
        boolean crossesUnupgradableLogistics,
        boolean protectsOre,
        boolean validLatticeShortHop
    ) {
        if (crossesObstacle) return BridgePurpose.CROSS_OBSTACLE;
        if (crossesUnupgradableLogistics) return BridgePurpose.CROSS_EXISTING_LOGISTICS;
        if (protectsOre) return BridgePurpose.PROTECT_ORE;
        if (validLatticeShortHop) return BridgePurpose.LATTICE_SHORT_HOP;
        return null;
    }

    /** 全局有向物流图。边方向始终表示物品实际流向。 */
    static final class DirectedLogisticsGraph {
        private final Map<Long, Set<Long>> outgoing = new HashMap<>();

        void addEdge(long from, long to) {
            outgoing.computeIfAbsent(from, ignored -> new HashSet<>()).add(to);
            outgoing.computeIfAbsent(to, ignored -> new HashSet<>());
        }

        boolean addEdgeWithoutCycle(long from, long to) {
            if (outgoing.getOrDefault(from, Set.of()).contains(to)) return true;
            if (from == to || canReach(outgoing, to, from)) return false;
            addEdge(from, to);
            return true;
        }

        DirectedLogisticsGraph copy() {
            DirectedLogisticsGraph copy = new DirectedLogisticsGraph();
            for (Map.Entry<Long, Set<Long>> entry : outgoing.entrySet()) {
                copy.outgoing.put(entry.getKey(), new HashSet<>(entry.getValue()));
            }
            return copy;
        }

        Set<Long> nodesReaching(long target) {
            Map<Long, Set<Long>> incoming = new HashMap<>();
            for (Map.Entry<Long, Set<Long>> entry : outgoing.entrySet()) {
                for (long next : entry.getValue()) {
                    incoming.computeIfAbsent(next, ignored -> new HashSet<>()).add(entry.getKey());
                }
            }
            Set<Long> reached = new HashSet<>();
            java.util.ArrayDeque<Long> queue = new java.util.ArrayDeque<>();
            reached.add(target);
            queue.add(target);
            while (!queue.isEmpty()) {
                long current = queue.removeFirst();
                for (long previous : incoming.getOrDefault(current, Set.of())) {
                    if (reached.add(previous)) queue.addLast(previous);
                }
            }
            reached.remove(target);
            return reached;
        }
    }

    /** 兼容 skippedCount，同时保留每种规划跳过和施工失败的数量。 */
    static final class SkipDiagnostics {
        private int belowCoverageThreshold;
        private int noNewCoverage;
        private int occupancyConflict;
        private int noFeasibleRoute;
        private int insufficientBudget;

        void belowCoverageThreshold() { belowCoverageThreshold++; }
        void noNewCoverage() { noNewCoverage++; }
        void occupancyConflict() { occupancyConflict++; }
        void noFeasibleRoute() { noFeasibleRoute++; }
        void insufficientBudget() { insufficientBudget++; }

        int planningSkippedCount() {
            return belowCoverageThreshold + noNewCoverage + occupancyConflict + noFeasibleRoute + insufficientBudget;
        }

        int skippedCount(int executionFailures) {
            return planningSkippedCount() + executionFailures;
        }

        Jval toJson(int executionFailures) {
            Jval result = JsonUtil.obj();
            result.put("belowCoverageThreshold", belowCoverageThreshold);
            result.put("noNewCoverage", noNewCoverage);
            result.put("occupancyConflict", occupancyConflict);
            result.put("noFeasibleRoute", noFeasibleRoute);
            result.put("insufficientBudget", insufficientBudget);
            result.put("planningSkippedCount", planningSkippedCount());
            result.put("executionFailedCount", executionFailures);
            result.put("skippedCount", skippedCount(executionFailures));
            return result;
        }
    }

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

    static int bridgeConfig(int x, int y) {
        return Point2.pack(x, y);
    }

    static int compareRouteCosts(RouteCost first, RouteCost second) {
        int compared = Integer.compare(second.newOreCoverage(), first.newOreCoverage());
        if (compared != 0) return compared;
        compared = Integer.compare(first.damagedOreCoverage(), second.damagedOreCoverage());
        if (compared != 0) return compared;
        compared = Integer.compare(first.bridgeEndpoints(), second.bridgeEndpoints());
        if (compared != 0) return compared;
        compared = Integer.compare(first.newLogisticsBlocks(), second.newLogisticsBlocks());
        if (compared != 0) return compared;
        return first.coordinateOrder().compareTo(second.coordinateOrder());
    }

    static boolean wouldCreateDirectedCycle(Map<Long, Set<Long>> graph, long from, long to) {
        return from == to || canReach(graph, to, from);
    }

    private static boolean canReach(Map<Long, Set<Long>> graph, long start, long goal) {
        if (start == goal) return true;
        Set<Long> visited = new HashSet<>();
        java.util.ArrayDeque<Long> queue = new java.util.ArrayDeque<>();
        visited.add(start);
        queue.add(start);
        while (!queue.isEmpty()) {
            long current = queue.removeFirst();
            for (long next : graph.getOrDefault(current, Set.of())) {
                if (next == goal) return true;
                if (visited.add(next)) queue.addLast(next);
            }
        }
        return false;
    }

    static int uniqueBridgeEndpointCount(List<BridgePair> pairs) {
        Set<Long> endpoints = new HashSet<>();
        if (pairs == null) return 0;
        for (BridgePair pair : pairs) {
            endpoints.add(packPos(pair.x1(), pair.y1()));
            endpoints.add(packPos(pair.x2(), pair.y2()));
        }
        return endpoints.size();
    }

    static <T> T firstFeasibleCandidate(Iterable<T> candidates, Predicate<T> feasible) {
        for (T candidate : candidates) if (feasible.test(candidate)) return candidate;
        return null;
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
            if (chainDistance != 2 || previous.endOutputDir() != chainDirection
                || !bridgeNeighborDirectionValid(previous.dir2(), chainDirection)
                || pair.sourceInputDir() != ((chainDirection + 2) & 3)) return false;
        }
        return true;
    }

    private static BridgePair withBridgeEndOutput(BridgePair pair, int direction) {
        return new BridgePair(
            pair.x1(), pair.y1(), pair.x2(), pair.y2(), pair.dir1(), pair.dir2(),
            pair.sourceInputDir(), direction, pair.purpose()
        );
    }

    private static BridgePair withBridgePurpose(BridgePair pair, String purpose) {
        return new BridgePair(
            pair.x1(), pair.y1(), pair.x2(), pair.y2(), pair.dir1(), pair.dir2(),
            pair.sourceInputDir(), pair.endOutputDir(), purpose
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

    static boolean targetConnectedClaim(boolean plannedConnectionProven, String status, int executionFailedCount) {
        return executionFailedCount == 0 && targetConnectedClaim(plannedConnectionProven, status);
    }

    static boolean partialFailureStatus(String status, boolean sideEffectOccurred, int enqueuedCount, int verifiedCount) {
        if ("QUEUED".equals(status) || "COMPLETED".equals(status)) return false;
        return sideEffectOccurred || enqueuedCount > 0 || verifiedCount > 0;
    }

    static final class ExecutionFailures {
        private final List<Jval> rows = new ArrayList<>();

        void add(
            String phase,
            String facility,
            String block,
            int x,
            int y,
            String expected,
            String actual,
            String code,
            boolean unknown,
            String unknownReason,
            Long retryAfterMs
        ) {
            Jval row = JsonUtil.obj();
            row.put("phase", phase);
            if (facility != null && !facility.isEmpty()) row.put("facility", facility);
            if (block != null && !block.isEmpty()) row.put("block", block);
            row.put("x", x);
            row.put("y", y);
            row.put("expected", expected);
            row.put("actual", actual);
            row.put("code", code);
            row.put("unknown", unknown);
            if (unknown) row.put("unknownReason", unknownReason == null ? "施工结果无法确认。" : unknownReason);
            if (retryAfterMs != null) row.put("retryAfterMs", retryAfterMs);
            rows.add(row);
        }

        int count() {
            return rows.size();
        }

        boolean countMatches(int executionFailedCount) {
            return executionFailedCount == rows.size();
        }

        Jval rowAt(int index) {
            return rows.get(index);
        }

        Jval toJson() {
            Jval result = JsonUtil.arr();
            for (Jval row : rows) result.add(row);
            return result;
        }
    }

    private static String expectedBlockState(Block block, int rotation) {
        return block.name + "@" + (rotation & 3);
    }

    private static String actualBlockState(Tile tile) {
        if (tile == null) return "tile_missing";
        if (tile.build == null) return "empty";
        return tile.build.block.name + "@" + (tile.build.rotation & 3);
    }

    private static String actualBridgeLinkState(Tile tile) {
        if (tile == null) return "tile_missing";
        if (!(tile.build instanceof ItemBridge.ItemBridgeBuild bridgeBuild)) return actualBlockState(tile);
        return "link=" + bridgeBuild.link;
    }

    private static void recordExecutionFailure(
        ExecutionFailures failures,
        String phase,
        String facility,
        String block,
        int x,
        int y,
        String expected,
        String actual,
        String code,
        boolean unknown,
        String unknownReason,
        Long retryAfterMs
    ) {
        if (failures != null) {
            failures.add(phase, facility, block, x, y, expected, actual, code,
                unknown, unknownReason, retryAfterMs);
        }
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
        Jval endpointRows,
        ExecutionFailures executionFailures
    ) {
        int failureCountBefore = executionFailures.count();
        Jval result = JsonUtil.obj();
        result.put("status", "FAILED");
        result.put("reason", "BRIDGE_ENDPOINT_BLOCKED");
        result.put("partial", false);
        result.put("plannedBridges", 2);
        result.put("enqueuedBridges", 0);
        result.put("verifiedBridges", 0);

        int firstCfg = bridgeConfig(pair.x2(), pair.y2());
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
            if (!firstAvailable) {
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-send", bridge.name,
                    pair.x1(), pair.y1(), expectedBlockState(bridge, pair.dir1()), actualBlockState(firstTile),
                    preflightReason, false, null, null);
            }
            if (!secondAvailable) {
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-receive", bridge.name,
                    pair.x2(), pair.y2(), expectedBlockState(bridge, pair.dir2()), actualBlockState(secondTile),
                    preflightReason, false, null, null);
            }
            if (executionFailures.count() == failureCountBefore) {
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-pair", bridge.name,
                    pair.x1(), pair.y1(), "valid paired bridge endpoints", preflightReason,
                    preflightReason, false, null, null);
            }
            appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
            return result;
        }

        if (remoteClient) {
            Unit playerUnit = Vars.player == null ? null : Vars.player.unit();
            if (playerUnit == null || playerUnit.dead() || playerUnit.plans == null) {
                result.put("status", "UNKNOWN");
                result.put("reason", "BUILD_QUEUE_UNAVAILABLE");
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-receive", bridge.name,
                    pair.x2(), pair.y2(), expectedBlockState(bridge, pair.dir2()),
                    "build_queue_unavailable", "BUILD_QUEUE_UNAVAILABLE", true,
                    "无法读取前台 BuildPlan 队列。", null);
                appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
                appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
                return result;
            }
            int enqueued = 0;
            boolean uncertain = false;
            try {
                ActionThrottle.Reservation secondReservation = ActionThrottle.global().reserve();
                if (!secondReservation.allowed()) {
                    addThrottleRejection(result, secondReservation, 0);
                    String code = JsonUtil.getString(ActionThrottle.rejection(secondReservation), "errorCode", "THROTTLED");
                    recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-receive", bridge.name,
                        pair.x2(), pair.y2(), "throttle reservation allowed", code, code, false, null,
                        secondReservation.retryAfterMs());
                    return result;
                }
                playerUnit.addBuild(new BuildPlan(
                    pair.x2(), pair.y2(), pair.dir2(), bridge
                ));
                if (containsBuildPlan(playerUnit, pair.x2(), pair.y2(), pair.dir2(), bridge)) {
                    enqueued++;
                } else {
                    recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-receive", bridge.name,
                        pair.x2(), pair.y2(), expectedBlockState(bridge, pair.dir2()),
                        "build_plan_not_found", "BUILD_PLAN_NOT_ACCEPTED", false, null, null);
                }
                ActionThrottle.Reservation firstReservation = ActionThrottle.global().reserve();
                if (!firstReservation.allowed()) {
                    result.put("enqueuedBridges", enqueued);
                    result.put("status", "FAILED");
                    result.put("reason", "THROTTLED");
                    result.put("partial", enqueued > 0);
                    addThrottleRejection(result, firstReservation, enqueued);
                    String code = JsonUtil.getString(ActionThrottle.rejection(firstReservation), "errorCode", "THROTTLED");
                    recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-send", bridge.name,
                        pair.x1(), pair.y1(), "throttle reservation allowed", code, code, false, null,
                        firstReservation.retryAfterMs());
                    return result;
                }
                ActionThrottle.Reservation configReservation = ActionThrottle.global().reserve();
                if (!configReservation.allowed()) {
                    result.put("enqueuedBridges", enqueued);
                    result.put("status", "FAILED");
                    result.put("reason", "THROTTLED");
                    result.put("partial", enqueued > 0);
                    addThrottleRejection(result, configReservation, enqueued);
                    String code = JsonUtil.getString(ActionThrottle.rejection(configReservation), "errorCode", "THROTTLED");
                    recordExecutionFailure(executionFailures, "link_config", "bridge-send", bridge.name,
                        pair.x1(), pair.y1(), Integer.toString(firstCfg), "not_submitted", code, false, null,
                        configReservation.retryAfterMs());
                    return result;
                }
                playerUnit.addBuild(new BuildPlan(
                    pair.x1(), pair.y1(), pair.dir1(), bridge, Integer.valueOf(firstCfg)
                ));
                if (containsConfiguredBuildPlan(playerUnit, pair.x1(), pair.y1(), pair.dir1(), bridge, firstCfg)) {
                    enqueued++;
                } else {
                    recordExecutionFailure(executionFailures, "link_config", "bridge-send", bridge.name,
                        pair.x1(), pair.y1(), Integer.toString(firstCfg), "configured_build_plan_not_found",
                        "BRIDGE_CONFIG_NOT_ACCEPTED", false, null, null);
                }
            } catch (Throwable failure) {
                uncertain = true;
                boolean senderAttempted = enqueued > 0;
                recordExecutionFailure(executionFailures, senderAttempted ? "link_config" : "bridge_endpoint",
                    senderAttempted ? "bridge-send" : "bridge-receive", bridge.name,
                    senderAttempted ? pair.x1() : pair.x2(), senderAttempted ? pair.y1() : pair.y2(),
                    senderAttempted ? Integer.toString(firstCfg) : expectedBlockState(bridge, pair.dir2()),
                    "write_result_unknown", "BRIDGE_QUEUE_RESULT_UNKNOWN", true,
                    "桥端或桥链接 BuildPlan 入队抛出异常：" + failure.getClass().getSimpleName(), null);
            }
            if (budget != null) {
                deductRequirements(budget, bridge.requirements);
                deductRequirements(budget, bridge.requirements);
            }
            result.put("enqueuedBridges", enqueued);
            result.put("status", enqueued == 2 ? "QUEUED" : uncertain ? "UNKNOWN" : "FAILED");
            result.put("reason", enqueued == 2 ? "" : uncertain ? "BRIDGE_QUEUE_RESULT_UNKNOWN" : "BRIDGE_PLAN_NOT_ACCEPTED");
            result.put("partial", enqueued > 0 && enqueued < 2);
            if (enqueued < 2 && executionFailures.count() == failureCountBefore) {
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-pair", bridge.name,
                    pair.x1(), pair.y1(), "both endpoints and sender link queued", "queue readback incomplete",
                    "BRIDGE_PLAN_NOT_ACCEPTED", uncertain, uncertain ? "无法确认桥端队列写入结果。" : null, null);
            }
            appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), firstCfg, true);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, true);
            return result;
        }

        boolean consume = !godMode && !Vars.state.rules.isInfiniteResources(team);
        CoreBlock.CoreBuild core = consume ? requireCore(team) : null;
        boolean sideEffectOccurred = false;
        boolean uncertain = false;
        try {
            ActionThrottle.Reservation secondReservation = ActionThrottle.global().reserve();
            if (!secondReservation.allowed()) {
                addThrottleRejection(result, secondReservation, 0);
                String code = JsonUtil.getString(ActionThrottle.rejection(secondReservation), "errorCode", "THROTTLED");
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-receive", bridge.name,
                    pair.x2(), pair.y2(), "throttle reservation allowed", code, code, false, null,
                    secondReservation.retryAfterMs());
                return result;
            }
            if (consume) {
                core.items.remove(bridge.requirements);
                sideEffectOccurred = true;
            }
            Call.constructFinish(secondTile, bridge, null, (byte) pair.dir2(), team, null);
            sideEffectOccurred = true;
            ActionThrottle.Reservation firstReservation = ActionThrottle.global().reserve();
            if (!firstReservation.allowed()) {
                result.put("status", "FAILED");
                result.put("reason", "THROTTLED");
                result.put("partial", true);
                result.put("verifiedBridges", matchesPlacedBlock(secondTile, bridge, team, pair.dir2()) ? 1 : 0);
                addThrottleRejection(result, firstReservation, 1);
                String code = JsonUtil.getString(ActionThrottle.rejection(firstReservation), "errorCode", "THROTTLED");
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-send", bridge.name,
                    pair.x1(), pair.y1(), expectedBlockState(bridge, pair.dir1()), code, code, false, null,
                    firstReservation.retryAfterMs());
                appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
                appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, true);
                return result;
            }
            if (consume) core.items.remove(bridge.requirements);
            Call.constructFinish(firstTile, bridge, null, (byte) pair.dir1(), team, null);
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
            if (!firstPlaced) {
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-send", bridge.name,
                    pair.x1(), pair.y1(), expectedBlockState(bridge, pair.dir1()), actualBlockState(firstTile),
                    uncertain ? "BRIDGE_PLACEMENT_RESULT_UNKNOWN" : "BRIDGE_ENDPOINT_NOT_VERIFIED",
                    uncertain, uncertain ? "constructFinish 抛出异常，无法确认桥发送端读回。" : null, null);
            }
            if (!secondPlaced) {
                recordExecutionFailure(executionFailures, "bridge_endpoint", "bridge-receive", bridge.name,
                    pair.x2(), pair.y2(), expectedBlockState(bridge, pair.dir2()), actualBlockState(secondTile),
                    uncertain ? "BRIDGE_PLACEMENT_RESULT_UNKNOWN" : "BRIDGE_ENDPOINT_NOT_VERIFIED",
                    uncertain, uncertain ? "constructFinish 抛出异常，无法确认桥接收端读回。" : null, null);
            }
            appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
            appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
            return result;
        }

        ActionThrottle.Reservation configReservation = ActionThrottle.global().reserve();
        if (!configReservation.allowed()) {
            result.put("status", "FAILED");
            result.put("reason", "THROTTLED");
            result.put("partial", true);
            result.put("verifiedBridges", 0);
            addThrottleRejection(result, configReservation, 2);
            String code = JsonUtil.getString(ActionThrottle.rejection(configReservation), "errorCode", "THROTTLED");
            recordExecutionFailure(executionFailures, "link_config", "bridge-send", bridge.name,
                pair.x1(), pair.y1(), Integer.toString(firstCfg), code, code, false, null,
                configReservation.retryAfterMs());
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
        if (!linked) {
            recordExecutionFailure(executionFailures, "link_config", "bridge-send", bridge.name,
                pair.x1(), pair.y1(), Integer.toString(firstCfg), actualBridgeLinkState(firstTile)
                    + ",linkValid=" + firstValid,
                uncertain ? "BRIDGE_LINK_RESULT_UNKNOWN" : "BRIDGE_LINK_NOT_VERIFIED",
                uncertain, uncertain ? "桥发送端配置写入后无法确认最终链接。" : null, null);
        }
        appendBridgeEndpointRow(endpointRows, bridge, pair.x1(), pair.y1(), pair.x2(), pair.y2(), null, false);
        appendBridgeEndpointRow(endpointRows, bridge, pair.x2(), pair.y2(), pair.x1(), pair.y1(), null, false);
        return result;
    }

    private static void addThrottleRejection(Jval target, ActionThrottle.Reservation reservation, int accepted) {
        Jval rejection = ActionThrottle.rejection(reservation);
        String code = JsonUtil.getString(rejection, "errorCode", "THROTTLED");
        target.put("reason", code);
        target.put("errorCode", rejection.get("errorCode"));
        target.put("errorMessage", rejection.get("errorMessage"));
        if (rejection.has("retryAfterMs")) target.put("retryAfterMs", rejection.get("retryAfterMs"));
        target.put("acceptedCount", accepted);
        target.put("executed", accepted > 0);
        target.put("partial", accepted > 0);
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
        result.put("maxExpandedNodes", MAX_ASTAR_NODES);
        result.put("searchSpaceExhausted", search.status() == SearchStatus.UNREACHABLE);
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
        if (!result.has("plannedDrills")) result.put("plannedDrills", 0);
        if (!result.has("planningSkippedCount")) result.put("planningSkippedCount", 0);
        if (!result.has("executionFailedCount")) result.put("executionFailedCount", 0);
        if (!result.has("executionFailures")) result.put("executionFailures", JsonUtil.arr());
        if (!result.has("skippedCount")) result.put("skippedCount", 0);
        if (!result.has("skipDiagnostics")) result.put("skipDiagnostics", new SkipDiagnostics().toJson(0));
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
            Jval failure = plannerFailure("NO_VALID_DRILL_SITE", "当前快照中没有合法钻头位置。", "ok");
            SkipDiagnostics emptyDiagnostics = new SkipDiagnostics();
            failure.put("plannedDrills", 0);
            failure.put("skippedCount", 0);
            failure.put("planningSkippedCount", 0);
            failure.put("executionFailedCount", 0);
            failure.put("skipDiagnostics", emptyDiagnostics.toJson(0));
            return failure;
        }

        boolean consume = !remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team);
        boolean trackBudget = !godMode && !Vars.state.rules.isInfiniteResources(team);
        ObjectIntMap<Item> budget = new ObjectIntMap<>();
        if (trackBudget) core.items.each((item, amount) -> budget.put(item, amount));

        NetworkScan network = connectToCore
            ? collectTargetConnectedNetwork(team, ore, targetX, targetY)
            : new NetworkScan(new DirectedLogisticsGraph(), new HashSet<>(), new HashSet<>(), Map.of());
        DirectedLogisticsGraph directedNetwork = network.graph();
        Set<Long> connectedBelts = new HashSet<>(network.targetReachable());
        Set<Long> mergeTargets = new HashSet<>(network.mergeTargets());
        Map<Long, Set<Integer>> reachableInputs = new HashMap<>(network.reachableInputs());
        Map<Long, Integer> preflightBelts = new HashMap<>();
        for (long key : connectedBelts) {
            Tile tile = Vars.world.tile(unpackX(key), unpackY(key));
            if (tile != null && tile.build != null) {
                int direction = tile.build.block instanceof Junction ? -1
                    : tile.build.block instanceof ItemBridge
                        ? mergeTargets.contains(key) ? virtualBridgeAxis(tile.build.rotation)
                            : virtualBridgeReceiverAxis(tile.build.rotation)
                    : (tile.build.rotation & 3);
                preflightBelts.put(key, direction);
            }
        }

        List<int[]> reservedDrills = new ArrayList<>();
        List<PlannedDrill> plans = new ArrayList<>();
        Set<Long> plannedBeltCells = new HashSet<>();
        Set<Long> plannedJunctionCells = new HashSet<>();
        Set<Long> plannedBridgeCells = new HashSet<>();
        Set<String> plannedBridgeKeys = new HashSet<>();
        List<BridgePair> plannedBridgePairsForValidation = new ArrayList<>();
        Set<Long> plannedCoverage = new HashSet<>(alreadyCovered);
        int drillSize = drill.size;
        int offset = -(drillSize - 1) / 2;
        SkipDiagnostics skipDiagnostics = new SkipDiagnostics();
        String routeFailureReason = "NO_VALID_DRILL_SITE";
        boolean sawRouteFailure = false;
        List<int[]> orderedSites = new ArrayList<>(planSites);
        List<int[]> reservedGroupDrills = List.of();
        if ("bridge-lattice-2x2".equals(requestedLayout)) {
            orderedSites = selectLatticeDrillGroup(
                planSites, maxDrills, minCoverage, cluster, alreadyCovered, drill, ore, team
            );
            DrillGroup selectedGroup = snapshotDrillGroup(orderedSites, cluster, alreadyCovered, drill, ore);
            List<int[]> groupRects = new ArrayList<>(selectedGroup.sites().size());
            for (DrillSite site : selectedGroup.sites()) {
                groupRects.add(new int[]{site.footprint().minX(), site.footprint().minY(), drillSize});
            }
            reservedGroupDrills = List.copyOf(groupRects);
        }

        while (plans.size() < maxDrills && !orderedSites.isEmpty()) {
            if ("bridge-lattice-2x2".equals(requestedLayout)) {
                orderedSites.sort((first, second) -> {
                    int firstDistance = Math.abs(first[0] - targetX) + Math.abs(first[1] - targetY);
                    int secondDistance = Math.abs(second[0] - targetX) + Math.abs(second[1] - targetY);
                    int compared = Integer.compare(secondDistance, firstDistance);
                    if (compared != 0) return compared;
                    compared = Integer.compare(
                        candidateNewCoverage(second, plannedCoverage, cluster, drill, ore),
                        candidateNewCoverage(first, plannedCoverage, cluster, drill, ore)
                    );
                    if (compared != 0) return compared;
                    compared = Integer.compare(first[1], second[1]);
                    return compared != 0 ? compared : Integer.compare(first[0], second[0]);
                });
            } else {
                orderedSites.sort((first, second) -> {
                    boolean firstEligible = first[2] >= minCoverage;
                    boolean secondEligible = second[2] >= minCoverage;
                    if (firstEligible != secondEligible) return firstEligible ? -1 : 1;
                    if (firstEligible) {
                        int compared = Integer.compare(
                            candidateNewCoverage(second, plannedCoverage, cluster, drill, ore),
                            candidateNewCoverage(first, plannedCoverage, cluster, drill, ore)
                        );
                        if (compared != 0) return compared;
                    }
                    int compared = Integer.compare(first[1], second[1]);
                    return compared != 0 ? compared : Integer.compare(first[0], second[0]);
                });
            }
            int[] candidate = orderedSites.remove(0);
            int x = candidate[0];
            int y = candidate[1];
            int coverage = candidate[2];
            int minX = x + offset;
            int minY = y + offset;
            if (coverage < minCoverage) {
                skipDiagnostics.belowCoverageThreshold();
                continue;
            }
            Set<Long> candidateCoverage = new HashSet<>();
            addDrillCoverage(candidateCoverage, cluster, x, y, drillSize, offset, ore);
            candidateCoverage.removeAll(plannedCoverage);
            if (candidateCoverage.isEmpty()) {
                skipDiagnostics.noNewCoverage();
                continue;
            }
            if (overlapsAny(minX, minY, drillSize, reservedDrills) || !Build.validPlace(drill, team, x, y, 0)) {
                skipDiagnostics.occupancyConflict();
                continue;
            }
            boolean overlapsPlannedLogistics = false;
            for (int dy = 0; dy < drillSize && !overlapsPlannedLogistics; dy++) {
                for (int dx = 0; dx < drillSize; dx++) {
                    long key = packPos(minX + dx, minY + dy);
                    if (plannedBridgeCells.contains(key) || plannedBeltCells.contains(key)
                        || plannedJunctionCells.contains(key)) {
                        overlapsPlannedLogistics = true;
                        break;
                    }
                }
            }
            if (overlapsPlannedLogistics) {
                skipDiagnostics.occupancyConflict();
                continue;
            }

            List<Node> path = null;
            List<BridgePair> bridges = List.of();
            boolean merging = false;
            if (connectToCore && !isDrillAdjacentToConnectedNetwork(
                minX, minY, drillSize, team, ore, targetX, targetY, connectedBelts,
                preflightBelts, reachableInputs
            )) {
                List<int[]> routeReservedDrills;
                if ("bridge-lattice-2x2".equals(requestedLayout)) {
                    // 先锁定整组钻头矩形，任何路径都不能把尚未处理的钻位占掉。
                    routeReservedDrills = new ArrayList<>(reservedGroupDrills);
                } else {
                    routeReservedDrills = new ArrayList<>(reservedDrills);
                    routeReservedDrills.add(new int[]{minX, minY, drillSize});
                }
                List<int[]> mergeSites = mergeToBelt
                    ? enumerateMergeTargets(x, y, mergeTargets)
                    : List.of();
                List<RouteChoice> ordinaryChoices = new ArrayList<>();
                SearchStatus lastRouteStatus = SearchStatus.UNREACHABLE;
                for (int[] mergeSite : mergeSites) {
                    SearchResult route = findBestDrillRoute(
                        minX, minY, drillSize, mergeSite[0], mergeSite[1], true, team, ore, belt,
                        canUseJunction ? junction : null, routeReservedDrills, preflightBelts, cluster, connectedBelts
                    );
                    lastRouteStatus = route.status();
                    if (route.status() == SearchStatus.FOUND
                        && routeAvoidsConnectedNodes(route.path(), connectedBelts, true, mergeSite[0], mergeSite[1])
                        && routeCanBeAdded(directedNetwork, route.path(), List.of(), true, mergeSite[0], mergeSite[1], targetX, targetY)) {
                        ordinaryChoices.add(makeRouteChoice(
                            route.path(), List.of(), true, candidateCoverage.size(), planSites, cluster, drill,
                            preflightBelts, connectedBelts
                        ));
                    }
                }
                if (!"bridge-lattice-2x2".equals(requestedLayout) || plans.isEmpty()) {
                    SearchResult directRoute = findBestDrillRoute(
                        minX, minY, drillSize, targetX, targetY, false, team, ore, belt,
                        canUseJunction ? junction : null, routeReservedDrills, preflightBelts, cluster, connectedBelts
                    );
                    lastRouteStatus = directRoute.status();
                    if (directRoute.status() == SearchStatus.FOUND
                        && routeAvoidsConnectedNodes(directRoute.path(), connectedBelts, false, targetX, targetY)
                        && routeCanBeAdded(directedNetwork, directRoute.path(), List.of(), false, targetX, targetY, targetX, targetY)) {
                        ordinaryChoices.add(makeRouteChoice(
                            directRoute.path(), List.of(), false, candidateCoverage.size(), planSites, cluster, drill,
                            preflightBelts, connectedBelts
                        ));
                    }
                }

                List<RouteChoice> allChoices = new ArrayList<>(ordinaryChoices);
                boolean bridgeCanImprove = ordinaryChoices.isEmpty();
                for (RouteChoice ordinary : ordinaryChoices) {
                    if (ordinary.cost().damagedOreCoverage() > 0
                        || routeUsesExistingLogistics(ordinary.path(), ordinary.merging(), connectedBelts)) {
                        bridgeCanImprove = true;
                    }
                }
                if (bridgeCanImprove && bridgeBlock instanceof ItemBridge bridge) {
                    for (int mergeIndex = 0; mergeIndex < Math.min(MAX_BRIDGE_MERGE_TARGETS, mergeSites.size()); mergeIndex++) {
                        int[] mergeSite = mergeSites.get(mergeIndex);
                        BridgeRoute route = findBestDrillBridgeRoute(
                            minX, minY, drillSize, mergeSite[0], mergeSite[1], true, team, ore, belt,
                            canUseJunction ? junction : null, bridge, routeReservedDrills, preflightBelts,
                            plannedBridgeCells, cluster, connectedBelts
                        );
                        if (route == null || !routeAvoidsConnectedNodes(
                            route.path(), connectedBelts, true, mergeSite[0], mergeSite[1]
                        ) || !routeCanBeAdded(
                            directedNetwork, route.path(), route.bridges(), true, mergeSite[0], mergeSite[1], targetX, targetY
                        )) continue;
                        if (!bridgeBudgetAllows(plannedBridgeKeys, route.bridges())
                            || !bridgeBatchAllows(plannedBridgePairsForValidation, route.bridges(), MAX_LATTICE_BRIDGE_PAIRS)) continue;
                        List<BridgePair> tagged = tagBridgePurposes(route.bridges(), cluster);
                        allChoices.add(makeRouteChoice(
                            route.path(), tagged, true, candidateCoverage.size(), planSites, cluster, drill,
                            preflightBelts, connectedBelts
                        ));
                    }
                    if (!"bridge-lattice-2x2".equals(requestedLayout) || plans.isEmpty()) {
                        BridgeRoute directBridgeRoute = findBestDrillBridgeRoute(
                            minX, minY, drillSize, targetX, targetY, false, team, ore, belt,
                            canUseJunction ? junction : null, bridge, routeReservedDrills, preflightBelts,
                            plannedBridgeCells, cluster, connectedBelts
                        );
                        if (directBridgeRoute != null
                            && routeAvoidsConnectedNodes(directBridgeRoute.path(), connectedBelts, false, targetX, targetY)
                            && routeCanBeAdded(
                                directedNetwork, directBridgeRoute.path(), directBridgeRoute.bridges(), false,
                                targetX, targetY, targetX, targetY
                            ) && bridgeBudgetAllows(plannedBridgeKeys, directBridgeRoute.bridges())
                            && bridgeBatchAllows(plannedBridgePairsForValidation, directBridgeRoute.bridges(), MAX_LATTICE_BRIDGE_PAIRS)) {
                            List<BridgePair> tagged = tagBridgePurposes(directBridgeRoute.bridges(), cluster);
                            allChoices.add(makeRouteChoice(
                                directBridgeRoute.path(), tagged, false, candidateCoverage.size(), planSites, cluster,
                                drill, preflightBelts, connectedBelts
                            ));
                        }
                    }
                }

                List<RouteChoice> affordableChoices = new ArrayList<>();
                boolean foundUnaffordable = false;
                for (RouteChoice choice : allChoices) {
                    if (trackBudget && !canAffordDrillAndPath(
                        budget, drill, choice.path(), belt, junction, choice.merging(),
                        preflightBelts, bridgeBlock, choice.bridges()
                    )) {
                        foundUnaffordable = true;
                        continue;
                    }
                    affordableChoices.add(choice);
                }
                RouteChoice selected = firstFeasibleCandidate(affordableChoices, ignored -> true);
                for (RouteChoice choice : affordableChoices) {
                    if (selected == null || compareRouteCosts(choice.cost(), selected.cost()) < 0) selected = choice;
                }
                if (selected == null) {
                    sawRouteFailure = true;
                    if (foundUnaffordable) {
                        routeFailureReason = "INSUFFICIENT_BUDGET";
                        skipDiagnostics.insufficientBudget();
                    } else {
                        routeFailureReason = bridgeBlock instanceof ItemBridge
                            ? "BRIDGE_ROUTE_UNAVAILABLE"
                            : lastRouteStatus == SearchStatus.BUDGET_EXHAUSTED ? "BUDGET_EXHAUSTED"
                                : lastRouteStatus == SearchStatus.INVALID_ENDPOINT ? "INVALID_ENDPOINT" : "UNREACHABLE";
                        skipDiagnostics.noFeasibleRoute();
                    }
                    continue;
                }
                path = selected.path();
                bridges = selected.bridges();
                merging = selected.merging();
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
                plannedBridgeKeys.add(bridgePairKey(bridgePair));
                if (plannedBridgePairsForValidation.stream().noneMatch(existing ->
                    bridgePairKey(existing).equals(bridgePairKey(bridgePair)))) {
                    plannedBridgePairsForValidation.add(bridgePair);
                }
                plannedBridgeCells.add(packPos(bridgePair.x1(), bridgePair.y1()));
                plannedBridgeCells.add(packPos(bridgePair.x2(), bridgePair.y2()));
                preflightBelts.put(packPos(bridgePair.x1(), bridgePair.y1()), virtualBridgeAxis(bridgePair.dir1()));
                preflightBelts.put(packPos(bridgePair.x2(), bridgePair.y2()), virtualBridgeReceiverAxis(bridgePair.dir2()));
                connectedBelts.add(packPos(bridgePair.x1(), bridgePair.y1()));
                connectedBelts.add(packPos(bridgePair.x2(), bridgePair.y2()));
                mergeTargets.add(packPos(bridgePair.x1(), bridgePair.y1()));
                Set<Integer> senderInputs = reachableInputs.computeIfAbsent(
                    packPos(bridgePair.x1(), bridgePair.y1()), ignored -> new HashSet<>()
                );
                for (int direction = 0; direction < 4; direction++) {
                    if (bridgeNeighborDirectionValid(bridgePair.dir1(), direction)) senderInputs.add(direction);
                }
            }

            int mergeX = targetX;
            int mergeY = targetY;
            if (merging && path != null && !path.isEmpty()) {
                Node last = path.get(path.size() - 1);
                mergeX = last.x();
                mergeY = last.y();
            } else if (merging && !bridges.isEmpty()) {
                BridgePair last = bridges.get(bridges.size() - 1);
                mergeX = last.x2();
                mergeY = last.y2();
            }
            if (connectToCore && !addRouteEdges(
                directedNetwork, path, bridges, merging, mergeX, mergeY, targetX, targetY
            )) {
                throw new IllegalStateException("已预检路由在加入共享有向图时产生环");
            }

            if (path != null) {
                for (int i = 0; i < path.size(); i++) {
                    Node node = path.get(i);
                    if (merging && i == path.size() - 1) continue;
                    long key = packPos(node.x, node.y);
                    if (!preflightBelts.containsKey(key)) {
                        Tile existing = Vars.world.tile(node.x, node.y);
                        boolean matchingBelt = existing != null && existing.build != null
                            && (node.isJunction ? existing.build.block instanceof Junction
                                : existing.build.block == belt);
                        if (!matchingBelt) {
                            if (node.isJunction && junction != null) plannedJunctionCells.add(key);
                            else plannedBeltCells.add(key);
                        }
                        preflightBelts.put(key, node.isJunction && junction != null ? -1 : (node.dir & 3));
                    }
                    connectedBelts.add(key);
                    mergeTargets.add(key);
                    reachableInputs.computeIfAbsent(key, ignored -> new HashSet<>()).add(node.dir() & 3);
                }
            }
            addDrillCoverage(plannedCoverage, cluster, x, y, drillSize, offset, ore);
        }

        if (plans.isEmpty()) {
            Jval failure = plannerFailure(sawRouteFailure ? routeFailureReason : "NO_VALID_DRILL_SITE",
                "没有候选钻头能通过完整的方向、连通与预算预检。", "ok");
            failure.put("plannedDrills", 0);
            failure.put("skippedCount", skipDiagnostics.skippedCount(0));
            failure.put("planningSkippedCount", skipDiagnostics.planningSkippedCount());
            failure.put("executionFailedCount", 0);
            failure.put("skipDiagnostics", skipDiagnostics.toJson(0));
            return failure;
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
        ExecutionFailures executionFailures = new ExecutionFailures();
        boolean uncertain = false;
        boolean sideEffectOccurred = false;
        String throttleErrorCode = null;
        long throttleRetryAfterMs = 0;
        Set<Long> confirmedCoverage = new HashSet<>(alreadyCovered);
        Map<Long, Integer> executionBelts = new HashMap<>();
        for (long key : connectedBelts) {
            Tile tile = Vars.world.tile(unpackX(key), unpackY(key));
            if (tile != null && tile.build != null && tile.build.team == team) {
                executionBelts.put(key, tile.build.block instanceof Junction ? -1
                    : tile.build.block instanceof ItemBridge
                        ? mergeTargets.contains(key) ? virtualBridgeAxis(tile.build.rotation)
                            : virtualBridgeReceiverAxis(tile.build.rotation)
                    : (tile.build.rotation & 3));
            }
        }
        Jval drillsArray = JsonUtil.arr();
        Jval routesArray = JsonUtil.arr();
        Jval bridgeResultsArray = JsonUtil.arr();
        Jval bridgeEndpointsArray = JsonUtil.arr();
        Set<String> appliedBridgePairs = new HashSet<>();
        int planIndex = 0;
        for (PlannedDrill plan : plans) {
            Tile tile = Vars.world.tile(plan.x(), plan.y());
            if (tile == null) {
                recordExecutionFailure(executionFailures, "drill", "drill", drill.name,
                    plan.x(), plan.y(), expectedBlockState(drill, 0), "tile_missing",
                    "WORLD_TILE_MISSING", false, null, null);
                break;
            }
            // 先从目标侧回建普通主干，再建桥收端/发端，最后才连接钻头。
            if (plan.path() != null) {
                Jval applied = applyPath(
                    plan.path(), belt, junction, team, godMode, remoteClient,
                    plan.merging(), executionBelts, trackBudget ? budget : null, executionFailures
                );
                applied.put("mergedToBelt", plan.merging());
                routesArray.add(applied);
                if (applied.has("errorCode")) {
                    String code = JsonUtil.getString(applied, "errorCode", "");
                    if ("THROTTLED".equals(code) || "THROTTLE_CONFIG_INVALID".equals(code)) {
                        throttleErrorCode = code;
                        throttleRetryAfterMs = JsonUtil.getInt(applied, "retryAfterMs", 0);
                    }
                }
                enqueuedBelts += applied.getInt("enqueuedBelts", 0);
                enqueuedJunctions += applied.getInt("enqueuedJunctions", 0);
                verifiedBelts += applied.getInt("verifiedBelts", 0);
                verifiedJunctions += applied.getInt("verifiedJunctions", 0);
                sideEffectOccurred |= applied.getBool("partial", false);
                String routeStatus = applied.getString("status", "UNKNOWN");
                if ("FAILED".equals(routeStatus) || "UNKNOWN".equals(routeStatus)) {
                    if ("UNKNOWN".equals(routeStatus)) uncertain = true;
                    break;
                }
            }

            for (int bridgeIndex = plan.bridges().size() - 1; bridgeIndex >= 0; bridgeIndex--) {
                BridgePair pair = plan.bridges().get(bridgeIndex);
                String pairKey = bridgePairKey(pair);
                if (!appliedBridgePairs.add(pairKey)) {
                    executionBelts.put(packPos(pair.x1(), pair.y1()), virtualBridgeAxis(pair.dir1()));
                    executionBelts.put(packPos(pair.x2(), pair.y2()), virtualBridgeReceiverAxis(pair.dir2()));
                    continue;
                }
                Jval bridgeApplied = applyBridgePair(
                    pair, (ItemBridge) bridgeBlock, team, godMode, remoteClient,
                    trackBudget ? budget : null, bridgeEndpointsArray, executionFailures
                );
                bridgeApplied.put("x1", pair.x1());
                bridgeApplied.put("y1", pair.y1());
                bridgeApplied.put("x2", pair.x2());
                bridgeApplied.put("y2", pair.y2());
                bridgeApplied.put("purpose", pair.purpose());
                bridgeResultsArray.add(bridgeApplied);
                if (bridgeApplied.has("errorCode")) {
                    String code = JsonUtil.getString(bridgeApplied, "errorCode", "");
                    if ("THROTTLED".equals(code) || "THROTTLE_CONFIG_INVALID".equals(code)) {
                        throttleErrorCode = code;
                        throttleRetryAfterMs = JsonUtil.getInt(bridgeApplied, "retryAfterMs", 0);
                    }
                }
                enqueuedBridges += bridgeApplied.getInt("enqueuedBridges", 0);
                verifiedBridges += bridgeApplied.getInt("verifiedBridges", 0);
                if ("QUEUED".equals(bridgeApplied.getString("status", ""))
                    || "COMPLETED".equals(bridgeApplied.getString("status", ""))) {
                    executionBelts.put(packPos(pair.x1(), pair.y1()), virtualBridgeAxis(pair.dir1()));
                    executionBelts.put(packPos(pair.x2(), pair.y2()), virtualBridgeReceiverAxis(pair.dir2()));
                }
                sideEffectOccurred |= bridgeApplied.getBool("partial", false);
                String bridgeStatus = bridgeApplied.getString("status", "UNKNOWN");
                if ("FAILED".equals(bridgeStatus) || "UNKNOWN".equals(bridgeStatus)) {
                    if ("UNKNOWN".equals(bridgeStatus)) uncertain = true;
                    break;
                }
            }
            if (executionFailures.count() > 0) break;

            try {
                if (!remoteClient && consume && !core.items.has(drill.requirements)) {
                    recordExecutionFailure(executionFailures, "drill", "drill", drill.name,
                        plan.x(), plan.y(), expectedBlockState(drill, 0), "insufficient_items",
                        "INSUFFICIENT_BUDGET", false, null, null);
                    break;
                }
                ActionThrottle.Reservation drillReservation = ActionThrottle.global().reserve();
                if (!drillReservation.allowed()) {
                    throttleErrorCode = JsonUtil.getString(ActionThrottle.rejection(drillReservation), "errorCode", "THROTTLED");
                    throttleRetryAfterMs = drillReservation.retryAfterMs();
                    recordExecutionFailure(executionFailures, "drill", "drill", drill.name,
                        plan.x(), plan.y(), "throttle reservation allowed", throttleErrorCode,
                        throttleErrorCode, false, null, throttleRetryAfterMs);
                    break;
                }
                if (remoteClient) {
                    playerUnit.addBuild(new BuildPlan(plan.x(), plan.y(), 0, drill));
                    if (!containsBuildPlan(playerUnit, plan.x(), plan.y(), 0, drill)) {
                        recordExecutionFailure(executionFailures, "drill", "drill", drill.name,
                            plan.x(), plan.y(), expectedBlockState(drill, 0), "build_plan_not_found",
                            "BUILD_PLAN_NOT_ACCEPTED", false, null, null);
                        break;
                    }
                    enqueuedDrills++;
                } else {
                    if (consume) {
                        core.items.remove(drill.requirements);
                        sideEffectOccurred = true;
                    }
                    Call.constructFinish(tile, drill, null, (byte) 0, team, null);
                    sideEffectOccurred = true;
                    if (!matchesPlacedBlock(tile, drill, team, 0)) {
                        recordExecutionFailure(executionFailures, "drill", "drill", drill.name,
                            plan.x(), plan.y(), expectedBlockState(drill, 0), actualBlockState(tile),
                            "READBACK_MISMATCH", false, null, null);
                        break;
                    }
                    verifiedDrills++;
                    addDrillCoverage(confirmedCoverage, cluster, plan.x(), plan.y(), drillSize, offset, ore);
                }
            } catch (Throwable failure) {
                recordExecutionFailure(executionFailures, "drill", "drill", drill.name,
                    plan.x(), plan.y(), expectedBlockState(drill, 0), "write_result_unknown",
                    "DRILL_WRITE_UNKNOWN", true,
                    "钻头入队或 constructFinish 抛出异常：" + failure.getClass().getSimpleName(), null);
                uncertain = true;
                break;
            }

            Jval drillRow = JsonUtil.obj();
            drillRow.put("x", plan.x());
            drillRow.put("y", plan.y());
            drillRow.put("oreCoverage", plan.coverage());
            drillRow.put("maxCoverage", drillSize * drillSize);
            drillsArray.add(drillRow);
            planIndex++;
        }

        int failedWrites = executionFailures.count();
        if (remoteClient && (enqueuedDrills + enqueuedBelts + enqueuedJunctions) > 0) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }
        int plannedBridges = plannedBridgeCells.size();
        int plannedBridgePairs = uniqueBridgePairCount(plans);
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
        result.put("skippedCount", skipDiagnostics.skippedCount(failedWrites));
        result.put("planningSkippedCount", skipDiagnostics.planningSkippedCount());
        result.put("executionFailedCount", failedWrites);
        result.put("executionFailures", executionFailures.toJson());
        result.put("skipDiagnostics", skipDiagnostics.toJson(failedWrites));
        result.put("stoppedByBeltBudget", plans.isEmpty() && "INSUFFICIENT_BUDGET".equals(routeFailureReason));
        result.put("drills", drillsArray);
        result.put("routes", routesArray);
        result.put("bridgeResults", bridgeResultsArray);
        result.put("bridgeEndpoints", bridgeEndpointsArray);
        result.put("clientMode", remoteClient);
        result.put("connectToCore", connectToCore);
        boolean plannedTargetConnectionProven = connectToCore && !plans.isEmpty();
        result.put("plannedTargetConnectionProven", plannedTargetConnectionProven);
        result.put("targetConnectedClaim",
            targetConnectedClaim(plannedTargetConnectionProven, status, failedWrites));
        result.put("continuousFlowProven", false);
        if (throttleErrorCode != null) {
            int accepted = enqueuedDrills + enqueuedBridges + enqueuedBelts + enqueuedJunctions
                + verifiedDrills + verifiedBridges + verifiedBelts + verifiedJunctions;
            result.put("errorCode", throttleErrorCode);
            result.put("errorMessage", "操作节流已停止 auto_mine_vein，后续写入未提交。");
            if ("THROTTLED".equals(throttleErrorCode)) result.put("retryAfterMs", throttleRetryAfterMs);
            result.put("acceptedCount", accepted);
            result.put("executed", accepted > 0);
            result.put("partial", accepted > 0);
        }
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

    private static NetworkScan collectTargetConnectedNetwork(Team team, Item item, int targetX, int targetY) {
        DirectedLogisticsGraph graph = new DirectedLogisticsGraph();
        Map<Long, Building> logistics = new HashMap<>();
        Set<Long> bridgeSources = new HashSet<>();
        Set<Long> bridgeReceivers = new HashSet<>();
        Tile requestedTarget = Vars.world.tile(targetX, targetY);
        Building targetBuild = requestedTarget == null ? null : requestedTarget.build;
        long targetKey = packPos(targetX, targetY);
        graph.outgoing.putIfAbsent(targetKey, new HashSet<>());

        for (int y = 0; y < Vars.world.height(); y++) {
            for (int x = 0; x < Vars.world.width(); x++) {
                Tile tile = Vars.world.tile(x, y);
                if (tile == null || tile.build == null || tile.build.team != team) continue;
                Building build = tile.build;
                if (!(build.block instanceof Conveyor || build.block instanceof Junction || build.block instanceof ItemBridge)) continue;
                long key = packPos(x, y);
                logistics.put(key, build);
                graph.outgoing.putIfAbsent(key, new HashSet<>());
                if (build instanceof ItemBridge.ItemBridgeBuild bridgeBuild && bridgeBuild.link >= 0
                    && build.block instanceof ItemBridge bridge) {
                    Tile peer = Vars.world.tile(Point2.x(bridgeBuild.link), Point2.y(bridgeBuild.link));
                    if (peer != null && peer.build instanceof ItemBridge.ItemBridgeBuild
                        && bridge.linkValid(tile, peer)) {
                        long peerKey = packPos(peer.x, peer.y);
                        graph.addEdge(key, peerKey);
                        bridgeSources.add(key);
                        bridgeReceivers.add(peerKey);
                    }
                }
            }
        }

        for (Map.Entry<Long, Building> entry : logistics.entrySet()) {
            long from = entry.getKey();
            Building build = entry.getValue();
            if (build.block instanceof Conveyor) {
                int direction = build.rotation & 3;
                addExistingLogisticsEdge(graph, from, direction, team, item, targetBuild, targetKey);
            } else if (build.block instanceof Junction) {
                for (int direction = 0; direction < 4; direction++) {
                    addExistingLogisticsEdge(graph, from, direction, team, item, targetBuild, targetKey);
                }
            } else if (bridgeReceivers.contains(from)) {
                int bridgeAxis = build.rotation & 3;
                for (int direction = 0; direction < 4; direction++) {
                    if (direction != bridgeAxis) {
                        addExistingLogisticsEdge(graph, from, direction, team, item, targetBuild, targetKey);
                    }
                }
            }
        }

        FlowGraph portGraph = new FlowGraph();
        for (Map.Entry<Long, Building> entry : logistics.entrySet()) {
            long from = entry.getKey();
            Building build = entry.getValue();
            if (build.block instanceof Conveyor) {
                int direction = build.rotation & 3;
                Port port = new Port(Point2.pack(unpackX(from), unpackY(from)), direction, PortKind.LOGISTICS);
                addPortOutputEdges(portGraph, port, direction, team, item, targetBuild, targetKey,
                    logistics, bridgeSources);
            } else if (build.block instanceof Junction) {
                for (int direction = 0; direction < 4; direction++) {
                    Port port = new Port(Point2.pack(unpackX(from), unpackY(from)), direction, PortKind.JUNCTION);
                    addPortOutputEdges(portGraph, port, direction, team, item, targetBuild, targetKey,
                        logistics, bridgeSources);
                }
            } else if (build instanceof ItemBridge.ItemBridgeBuild sender && bridgeSources.contains(from)
                && build.block instanceof ItemBridge bridge && sender.link >= 0) {
                Tile peer = Vars.world.tile(Point2.x(sender.link), Point2.y(sender.link));
                if (peer == null || !(peer.build instanceof ItemBridge.ItemBridgeBuild receiver)
                    || !bridge.linkValid(Vars.world.tile(unpackX(from), unpackY(from)), peer)) continue;
                long receiverKey = packPos(peer.x, peer.y);
                for (int inputDirection = 0; inputDirection < 4; inputDirection++) {
                    if (!bridgeNeighborDirectionValid(build.rotation & 3, inputDirection)) continue;
                    Port sourcePort = new Port(Point2.pack(unpackX(from), unpackY(from)), inputDirection,
                        PortKind.BRIDGE_SENDER);
                    for (int outputDirection = 0; outputDirection < 4; outputDirection++) {
                        if (!bridgeNeighborDirectionValid(peer.build.rotation & 3, outputDirection)) continue;
                        Port receiverPort = new Port(Point2.pack(peer.x, peer.y), outputDirection,
                            PortKind.BRIDGE_RECEIVER);
                        portGraph.addExisting(new DirectedEdge(sourcePort, receiverPort, new BridgeHop(
                            sourcePort.pos(), receiverPort.pos(), build.rotation & 3,
                            inputDirection, outputDirection, BridgePurpose.CROSS_EXISTING_LOGISTICS
                        )));
                    }
                }
            } else if (build.block instanceof ItemBridge && bridgeReceivers.contains(from)) {
                for (int direction = 0; direction < 4; direction++) {
                    if (direction == (build.rotation & 3)) continue;
                    Port port = new Port(Point2.pack(unpackX(from), unpackY(from)), direction,
                        PortKind.BRIDGE_RECEIVER);
                    addPortOutputEdges(portGraph, port, direction, team, item, targetBuild, targetKey,
                        logistics, bridgeSources);
                }
            }
        }

        Set<Port> targetPorts = new HashSet<>();
        for (int direction = 0; direction < 4; direction++) {
            if (targetBuild != null && staticBeltAccepts(targetBuild, item, direction)) {
                targetPorts.add(new Port(Point2.pack(targetX, targetY), direction, PortKind.TARGET));
            }
        }
        Set<Port> reachablePorts = portGraph.reverseReachable(targetPorts);
        Set<Long> targetReachable = new HashSet<>();
        Map<Long, Set<Integer>> reachableInputs = new HashMap<>();
        for (Port port : reachablePorts) {
            long key = packPos(Point2.x(port.pos()), Point2.y(port.pos()));
            targetReachable.add(key);
            reachableInputs.computeIfAbsent(key, ignored -> new HashSet<>()).add(port.inDir());
        }
        Set<Long> mergeTargets = new HashSet<>();
        for (long key : targetReachable) {
            Building build = logistics.get(key);
            if (build != null && build.block instanceof Conveyor || bridgeSources.contains(key)) mergeTargets.add(key);
        }
        return new NetworkScan(graph, targetReachable, mergeTargets, reachableInputs);
    }

    private static void addPortOutputEdges(
        FlowGraph graph,
        Port source,
        int direction,
        Team team,
        Item item,
        Building targetBuild,
        long targetKey,
        Map<Long, Building> logistics,
        Set<Long> bridgeSources
    ) {
        int x = Point2.x(source.pos()) + DX[direction];
        int y = Point2.y(source.pos()) + DY[direction];
        Tile next = Vars.world.tile(x, y);
        if (next == null || next.build == null || next.build.team != team
            || !staticBeltAccepts(next.build, item, direction)) return;
        if (targetBuild != null && next.build == targetBuild) {
            Port target = new Port(Point2.pack(unpackX(targetKey), unpackY(targetKey)), direction, PortKind.TARGET);
            graph.addExisting(new DirectedEdge(source, target, new BeltStep(target.pos(), direction)));
            return;
        }
        long nextKey = packPos(x, y);
        if (!logistics.containsKey(nextKey)) return;
        PortKind kind;
        if (next.build.block instanceof Conveyor) kind = PortKind.LOGISTICS;
        else if (next.build.block instanceof Junction) kind = PortKind.JUNCTION;
        else if (next.build.block instanceof ItemBridge && bridgeSources.contains(nextKey)) kind = PortKind.BRIDGE_SENDER;
        else return;
        Port destination = new Port(Point2.pack(x, y), direction, kind);
        graph.addExisting(new DirectedEdge(source, destination, new BeltStep(destination.pos(), direction)));
    }

    private static void addExistingLogisticsEdge(
        DirectedLogisticsGraph graph,
        long from,
        int direction,
        Team team,
        Item item,
        Building targetBuild,
        long targetKey
    ) {
        int x = unpackX(from) + DX[direction];
        int y = unpackY(from) + DY[direction];
        Tile next = Vars.world.tile(x, y);
        if (next == null || next.build == null || next.build.team != team
            || !staticBeltAccepts(next.build, item, direction)) return;
        if (targetBuild != null && next.build == targetBuild) graph.addEdge(from, targetKey);
        else graph.addEdge(from, packPos(x, y));
    }

    private static List<int[]> enumerateMergeTargets(int fromX, int fromY, Set<Long> mergeTargets) {
        List<Long> ordered = new ArrayList<>(mergeTargets);
        ordered.sort((first, second) -> {
            int firstX = unpackX(first), firstY = unpackY(first);
            int secondX = unpackX(second), secondY = unpackY(second);
            int compared = Integer.compare(
                Math.abs(firstX - fromX) + Math.abs(firstY - fromY),
                Math.abs(secondX - fromX) + Math.abs(secondY - fromY)
            );
            if (compared != 0) return compared;
            compared = Integer.compare(firstY, secondY);
            return compared != 0 ? compared : Integer.compare(firstX, secondX);
        });
        List<int[]> targets = new ArrayList<>();
        for (int i = 0; i < Math.min(MAX_MERGE_TARGETS, ordered.size()); i++) {
            long key = ordered.get(i);
            targets.add(new int[]{unpackX(key), unpackY(key)});
        }
        return targets;
    }

    private static int candidateNewCoverage(
        int[] site,
        Set<Long> plannedCoverage,
        Set<Long> cluster,
        Drill drill,
        Item ore
    ) {
        Set<Long> coverage = new HashSet<>();
        addDrillCoverage(coverage, cluster, site[0], site[1], drill.size, -(drill.size - 1) / 2, ore);
        coverage.removeAll(plannedCoverage);
        return coverage.size();
    }

    private static boolean routeAvoidsConnectedNodes(
        List<Node> path,
        Set<Long> connectedNetwork,
        boolean mergeGoal,
        int targetX,
        int targetY
    ) {
        if (path == null) return true;
        for (int i = 0; i < path.size(); i++) {
            Node node = path.get(i);
            boolean selectedGoal = mergeGoal && i == path.size() - 1
                && node.x() == targetX && node.y() == targetY;
            if (!selectedGoal && connectedNetwork.contains(packPos(node.x(), node.y()))) return false;
        }
        return true;
    }

    private static RouteChoice makeRouteChoice(
        List<Node> path,
        List<BridgePair> bridges,
        boolean merging,
        int newOreCoverage,
        List<int[]> planSites,
        Set<Long> cluster,
        Drill drill,
        Map<Long, Integer> preflightBelts,
        Set<Long> connectedNetwork
    ) {
        Set<Long> routeCells = new HashSet<>();
        int newLogisticsBlocks = 0;
        StringBuilder coordinateOrder = new StringBuilder();
        if (bridges != null) {
            for (BridgePair pair : bridges) {
                routeCells.add(packPos(pair.x1(), pair.y1()));
                routeCells.add(packPos(pair.x2(), pair.y2()));
                coordinateOrder.append(pair.x1()).append(',').append(pair.y1()).append(';')
                    .append(pair.x2()).append(',').append(pair.y2()).append(';');
            }
        }
        if (path != null) {
            for (int i = 0; i < path.size(); i++) {
                Node node = path.get(i);
                if (merging && i == path.size() - 1) continue;
                long key = packPos(node.x(), node.y());
                Tile tile = Vars.world.tile(node.x(), node.y());
                boolean matchingExisting = tile != null && tile.build != null
                    && (node.isJunction() ? tile.build.block instanceof Junction
                        : tile.build.block instanceof Conveyor && (tile.build.rotation & 3) == (node.dir() & 3));
                if (!matchingExisting && (tile == null || tile.build == null
                    || node.isJunction() && tile.build.block instanceof Conveyor)) {
                    routeCells.add(key);
                }
                if (!matchingExisting && !preflightBelts.containsKey(key)
                    && (tile == null || tile.build == null || node.isJunction())) newLogisticsBlocks++;
                coordinateOrder.append(node.x()).append(',').append(node.y()).append(';');
            }
        }
        int damagedCoverage = damagedPotentialOreCoverage(routeCells, planSites, cluster, drill.size);
        int bridgeEndpoints = uniqueBridgeEndpointCount(bridges);
        newLogisticsBlocks += bridgeEndpoints;
        return new RouteChoice(
            path,
            bridges == null ? List.of() : bridges,
            merging,
            new RouteCost(newOreCoverage, damagedCoverage, bridgeEndpoints, newLogisticsBlocks, coordinateOrder.toString())
        );
    }

    private static int damagedPotentialOreCoverage(
        Set<Long> routeCells,
        List<int[]> planSites,
        Set<Long> cluster,
        int drillSize
    ) {
        if (routeCells.isEmpty()) return 0;
        Set<Long> damaged = new HashSet<>();
        int offset = -(drillSize - 1) / 2;
        for (int[] site : planSites) {
            int minX = site[0] + offset;
            int minY = site[1] + offset;
            boolean intersects = false;
            for (int dy = 0; dy < drillSize && !intersects; dy++) {
                for (int dx = 0; dx < drillSize; dx++) {
                    if (routeCells.contains(packPos(minX + dx, minY + dy))) {
                        intersects = true;
                        break;
                    }
                }
            }
            if (!intersects) continue;
            for (int dy = 0; dy < drillSize; dy++) {
                for (int dx = 0; dx < drillSize; dx++) {
                    long key = packPos(minX + dx, minY + dy);
                    if (cluster.contains(key)) damaged.add(key);
                }
            }
        }
        return damaged.size();
    }

    private static boolean routeUsesExistingLogistics(List<Node> path, boolean merging, Set<Long> connectedNetwork) {
        if (path == null) return false;
        for (int i = 0; i < path.size(); i++) {
            if (merging && i == path.size() - 1) continue;
            Node node = path.get(i);
            Tile tile = Vars.world.tile(node.x(), node.y());
            if (connectedNetwork.contains(packPos(node.x(), node.y()))
                || tile != null && tile.build != null
                    && (tile.build.block instanceof Conveyor || tile.build.block instanceof Junction)) return true;
        }
        return false;
    }

    private static List<BridgePair> tagBridgePurposes(
        List<BridgePair> bridges,
        Set<Long> cluster
    ) {
        List<BridgePair> tagged = new ArrayList<>(bridges.size());
        for (BridgePair pair : bridges) {
            String purpose = pair.purpose().isBlank() ? bridgePurpose(pair, cluster) : pair.purpose();
            tagged.add(withBridgePurpose(pair, purpose));
        }
        return tagged;
    }

    static boolean bridgeBudgetAllows(Set<String> existingPairs, List<BridgePair> proposed) {
        Set<String> combined = new HashSet<>(existingPairs);
        for (BridgePair pair : proposed) combined.add(bridgePairKey(pair));
        int proposedUnique = combined.size() - existingPairs.size();
        return bridgeHopBudgetAllows(false, existingPairs.size(), proposedUnique, MAX_LATTICE_BRIDGE_PAIRS);
    }

    static boolean bridgeBatchAllows(
        List<BridgePair> existing,
        List<BridgePair> proposed,
        int maxPairs
    ) {
        List<BridgePair> combined = new ArrayList<>();
        Set<String> unique = new HashSet<>();
        for (BridgePair pair : existing) {
            if (unique.add(bridgePairKey(pair))) combined.add(pair);
        }
        for (BridgePair pair : proposed) {
            if (unique.add(bridgePairKey(pair))) combined.add(pair);
        }
        if (unique.size() > maxPairs) return false;
        Set<Long> endpointPositions = new HashSet<>();
        for (int first = 0; first < combined.size(); first++) {
            BridgePair pair = combined.get(first);
            long source = packPos(pair.x1(), pair.y1());
            long receiver = packPos(pair.x2(), pair.y2());
            if (!endpointPositions.add(source) || !endpointPositions.add(receiver)) return false;
            for (int second = first + 1; second < combined.size(); second++) {
                BridgePair other = combined.get(second);
                if (bridgeEndpointDistance(pair.x1(), pair.y1(), other.x1(), other.y1()) < 2
                    || bridgeEndpointDistance(pair.x1(), pair.y1(), other.x2(), other.y2()) < 2
                    || bridgeEndpointDistance(pair.x2(), pair.y2(), other.x1(), other.y1()) < 2
                    || bridgeEndpointDistance(pair.x2(), pair.y2(), other.x2(), other.y2()) < 2) return false;
            }
        }
        return true;
    }

    private static int bridgeEndpointDistance(int x1, int y1, int x2, int y2) {
        return Math.abs(x1 - x2) + Math.abs(y1 - y2);
    }

    private static String bridgePairKey(BridgePair pair) {
        return packPos(pair.x1(), pair.y1()) + "->" + packPos(pair.x2(), pair.y2());
    }

    private static List<int[]> selectLatticeDrillGroup(
        List<int[]> candidates,
        int maxDrills,
        int minCoverage,
        Set<Long> cluster,
        Set<Long> initialCoverage,
        Drill drill,
        Item ore,
        Team team
    ) {
        int size = drill.size;
        int offset = -(size - 1) / 2;
        Set<Long> coverage = new HashSet<>(initialCoverage);
        List<int[]> ordered = new ArrayList<>(candidates);
        ordered.sort((first, second) -> {
            int firstNew = newDrillCoverage(first, coverage, cluster, drill, ore);
            int secondNew = newDrillCoverage(second, coverage, cluster, drill, ore);
            int compared = Integer.compare(secondNew, firstNew);
            if (compared != 0) return compared;
            compared = Integer.compare(second[2], first[2]);
            if (compared != 0) return compared;
            compared = Integer.compare(first[1], second[1]);
            return compared != 0 ? compared : Integer.compare(first[0], second[0]);
        });

        List<int[]> selected = new ArrayList<>();
        List<int[]> reserved = new ArrayList<>();
        for (int[] candidate : ordered) {
            if (selected.size() >= maxDrills || candidate[2] < minCoverage) continue;
            int minX = candidate[0] + offset;
            int minY = candidate[1] + offset;
            if (!Build.validPlace(drill, team, candidate[0], candidate[1], 0)) continue;
            if (overlapsAny(minX, minY, size, reserved)) continue;
            int added = newDrillCoverage(candidate, coverage, cluster, drill, ore);
            if (added <= 0) continue;
            selected.add(candidate);
            reserved.add(new int[]{minX, minY, size});
            addDrillCoverage(coverage, cluster, candidate[0], candidate[1], size, offset, ore);
        }
        return selected;
    }

    private static int newDrillCoverage(
        int[] candidate,
        Set<Long> covered,
        Set<Long> cluster,
        Drill drill,
        Item ore
    ) {
        Set<Long> next = new HashSet<>();
        addDrillCoverage(
            next, cluster, candidate[0], candidate[1], drill.size, -(drill.size - 1) / 2, ore
        );
        next.removeAll(covered);
        return next.size();
    }

    private static DrillGroup snapshotDrillGroup(
        List<int[]> selected,
        Set<Long> cluster,
        Set<Long> initialCoverage,
        Drill drill,
        Item ore
    ) {
        List<Long> oreOrder = new ArrayList<>(cluster);
        oreOrder.sort(Comparator.comparingInt((Long key) -> unpackY(key)).thenComparingInt(SmartPlannerHandlers::unpackX));
        Map<Long, Integer> oreIndex = new HashMap<>();
        for (int index = 0; index < oreOrder.size(); index++) oreIndex.put(oreOrder.get(index), index);

        int offset = -(drill.size - 1) / 2;
        List<DrillSite> sites = new ArrayList<>(selected.size());
        Set<Integer> reservedTiles = new HashSet<>();
        BitSet coveredOre = new BitSet(oreOrder.size());
        Map<String, Integer> materials = new HashMap<>();
        for (int[] candidate : selected) {
            int minX = candidate[0] + offset;
            int minY = candidate[1] + offset;
            BitSet oreMask = new BitSet(oreOrder.size());
            for (int y = minY; y < minY + drill.size; y++) {
                for (int x = minX; x < minX + drill.size; x++) {
                    long key = packPos(x, y);
                    Integer index = oreIndex.get(key);
                    Tile tile = Vars.world.tile(x, y);
                    if (index != null && tile != null && tile.drop() == ore) oreMask.set(index);
                    reservedTiles.add(Point2.pack(x, y));
                }
            }
            int outputCount = countDrillOutputPorts(minX, minY, drill.size);
            sites.add(new DrillSite(
                Point2.pack(candidate[0], candidate[1]),
                new CellRect(minX, minY, minX + drill.size, minY + drill.size),
                oreMask, oreMask.cardinality(), outputCount
            ));
            coveredOre.or(oreMask);
            if (drill.requirements != null) {
                for (mindustry.type.ItemStack requirement : drill.requirements) {
                    materials.merge(requirement.item.name, requirement.amount, Integer::sum);
                }
            }
        }
        for (long key : initialCoverage) {
            Integer index = oreIndex.get(key);
            if (index != null) coveredOre.set(index);
        }
        return new DrillGroup(sites, reservedTiles, coveredOre, new MaterialCost(materials));
    }

    private static int countDrillOutputPorts(int minX, int minY, int size) {
        int outputs = 0;
        for (int direction = 0; direction < 4; direction++) {
            boolean available = false;
            for (int offset = 0; offset < size && !available; offset++) {
                int x = direction == 0 ? minX + size : direction == 2 ? minX - 1 : minX + offset;
                int y = direction == 1 ? minY + size : direction == 3 ? minY - 1 : minY + offset;
                Tile tile = Vars.world.tile(x, y);
                available = tile != null && !(tile.solid() && tile.build == null)
                    && (tile.floor() == null || !tile.floor().isDeep());
            }
            if (available) outputs++;
        }
        return outputs;
    }

    private static String bridgePurpose(
        BridgePair pair,
        Set<Long> cluster
    ) {
        int direction = dirBetween(pair.x1(), pair.y1(), pair.x2(), pair.y2());
        int distance = Math.abs(pair.x2() - pair.x1()) + Math.abs(pair.y2() - pair.y1());
        boolean crossedObstacle = false;
        boolean crossedOre = false;
        boolean crossedLogistics = false;
        for (int step = 1; step < distance; step++) {
            int x = pair.x1() + DX[direction] * step;
            int y = pair.y1() + DY[direction] * step;
            Tile tile = Vars.world.tile(x, y);
            if (tile == null || tile.solid() && tile.build == null || tile.floor() != null && tile.floor().isDeep()) {
                crossedObstacle = true;
            } else if (tile.build != null && (tile.build.block instanceof Conveyor
                || tile.build.block instanceof Junction || tile.build.block instanceof ItemBridge)) {
                crossedLogistics = true;
            }
            if (cluster.contains(packPos(x, y))) crossedOre = true;
        }
        if (crossedObstacle) return "跨障";
        if (crossedOre) return "保护矿格";
        if (crossedLogistics) return "跨既有带";
        return "";
    }

    private static BridgePurpose bridgePurposeEvidence(
        BridgePair pair,
        ItemBridge bridge,
        Block junction,
        Team team,
        Set<Long> cluster
    ) {
        int direction = dirBetween(pair.x1(), pair.y1(), pair.x2(), pair.y2());
        int distance = Math.abs(pair.x2() - pair.x1()) + Math.abs(pair.y2() - pair.y1());
        boolean obstacle = false;
        boolean unupgradableLogistics = false;
        boolean protectedOre = false;
        for (int step = 1; step < distance; step++) {
            int x = pair.x1() + DX[direction] * step;
            int y = pair.y1() + DY[direction] * step;
            Tile tile = Vars.world.tile(x, y);
            if (tile == null || tile.solid() && tile.build == null
                || tile.floor() != null && tile.floor().isDeep()) {
                obstacle = true;
                continue;
            }
            if (tile.build != null) {
                if (tile.build.block instanceof Conveyor) {
                    int oldAxis = tile.build.rotation & 1;
                    boolean perpendicular = oldAxis != (direction & 1);
                    boolean upgradeable = perpendicular && junction != null
                        && Build.validPlace(junction, team, x, y, direction);
                    if (!upgradeable) unupgradableLogistics = true;
                } else if (tile.build.block instanceof Junction || tile.build.block instanceof ItemBridge) {
                    unupgradableLogistics = true;
                } else {
                    obstacle = true;
                }
            }
            if (cluster != null && cluster.contains(packPos(x, y))) protectedOre = true;
        }
        // 主干规划只允许有可验证跨越依据的桥。晶格短跳留给簇内收集阶段。
        BridgePurpose purpose = bridgePurposeForEvidence(obstacle, unupgradableLogistics, protectedOre, false);
        if (purpose == BridgePurpose.LATTICE_SHORT_HOP && distance > Math.min(3, bridge.range)) return null;
        return purpose;
    }

    private static boolean routeCanBeAdded(
        DirectedLogisticsGraph graph,
        List<Node> path,
        List<BridgePair> bridges,
        boolean merging,
        int mergeX,
        int mergeY,
        int targetX,
        int targetY
    ) {
        return addRouteEdges(graph.copy(), path, bridges, merging, mergeX, mergeY, targetX, targetY);
    }

    private static boolean addRouteEdges(
        DirectedLogisticsGraph graph,
        List<Node> path,
        List<BridgePair> bridges,
        boolean merging,
        int mergeX,
        int mergeY,
        int targetX,
        int targetY
    ) {
        List<BridgePair> actualBridges = bridges == null ? List.of() : bridges;
        for (int i = 0; i < actualBridges.size(); i++) {
            BridgePair pair = actualBridges.get(i);
            if (!graph.addEdgeWithoutCycle(packPos(pair.x1(), pair.y1()), packPos(pair.x2(), pair.y2()))) return false;
            if (i > 0) {
                BridgePair previous = actualBridges.get(i - 1);
                if (!graph.addEdgeWithoutCycle(
                    packPos(previous.x2(), previous.y2()), packPos(pair.x1(), pair.y1())
                )) return false;
            }
        }

        long lastBridgeReceiver = actualBridges.isEmpty() ? -1L
            : packPos(actualBridges.get(actualBridges.size() - 1).x2(), actualBridges.get(actualBridges.size() - 1).y2());
        if (path != null && !path.isEmpty()) {
            if (lastBridgeReceiver >= 0 && lastBridgeReceiver != packPos(path.get(0).x(), path.get(0).y())
                && !graph.addEdgeWithoutCycle(lastBridgeReceiver, packPos(path.get(0).x(), path.get(0).y()))) return false;
            for (int i = 0; i + 1 < path.size(); i++) {
                Node from = path.get(i);
                Node to = path.get(i + 1);
                if (!graph.addEdgeWithoutCycle(packPos(from.x(), from.y()), packPos(to.x(), to.y()))) return false;
            }
            Node last = path.get(path.size() - 1);
            if (merging) return last.x() == mergeX && last.y() == mergeY;
            return graph.addEdgeWithoutCycle(packPos(last.x(), last.y()), packPos(targetX, targetY));
        }
        if (lastBridgeReceiver < 0) return true;
        if (merging) return unpackX(lastBridgeReceiver) == mergeX && unpackY(lastBridgeReceiver) == mergeY;
        return graph.addEdgeWithoutCycle(lastBridgeReceiver, packPos(targetX, targetY));
    }

    private static int uniqueBridgePairCount(List<PlannedDrill> plans) {
        Set<String> pairs = new HashSet<>();
        for (PlannedDrill plan : plans) {
            for (BridgePair pair : plan.bridges()) pairs.add(
                packPos(pair.x1(), pair.y1()) + "->" + packPos(pair.x2(), pair.y2())
            );
        }
        return pairs.size();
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
        Map<Long, Integer> virtualBelts,
        Map<Long, Set<Integer>> reachableInputs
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
                        Set<Integer> reachable = reachableInputs.get(key);
                        if (plannedDir != null && plannedDir == -1) {
                            if (reachable != null && reachable.contains(sourceDir)) return true;
                        } else if (plannedDir != null && virtualEndpointAccepts(plannedDir, sourceDir)) {
                            return true;
                        }
                        if (beltTile != null && beltTile.build != null && beltTile.build.block instanceof Junction
                            && reachable != null && !reachable.contains(sourceDir)) continue;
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
        Map<Long, Integer> virtualBelts,
        Set<Long> protectedOre,
        Set<Long> connectedNetwork
    ) {
        SearchResult best = null;
        for (int x = minX; x < minX + size; x++) {
            int[][] edges = {{x, minY - 1}, {x, minY + size}};
            for (int[] edge : edges) {
                best = considerDrillExit(best, edge[0], edge[1], minX, minY, size,
                    targetX, targetY, mergeGoal, team, item, belt, junction, reservedDrills, virtualBelts,
                    protectedOre, connectedNetwork);
            }
        }
        for (int y = minY; y < minY + size; y++) {
            int[][] edges = {{minX - 1, y}, {minX + size, y}};
            for (int[] edge : edges) {
                best = considerDrillExit(best, edge[0], edge[1], minX, minY, size,
                    targetX, targetY, mergeGoal, team, item, belt, junction, reservedDrills, virtualBelts,
                    protectedOre, connectedNetwork);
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
        Set<Long> reservedBridges,
        Set<Long> protectedOre,
        Set<Long> connectedNetwork
    ) {
        int reservedPairCount = reservedBridges == null ? 0 : reservedBridges.size() / 2;
        if (bridge == null || bridge.range < 2
            || !bridgeHopBudgetAllows(false, reservedPairCount, 1, MAX_LATTICE_BRIDGE_PAIRS)) return null;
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
                for (int distance = 2; distance <= Math.min(4, bridge.range); distance++) {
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
                    BridgePair candidate = new BridgePair(
                        start[0], start[1], endX, endY, direction, reverseDirection, sourceInputDir, -1
                    );
                    BridgePurpose purpose = bridgePurposeEvidence(candidate, bridge, junction, team, protectedOre);
                    if (purpose == null) continue;
                    candidates.add(withBridgePurpose(candidate, switch (purpose) {
                        case CROSS_OBSTACLE -> "跨障";
                        case CROSS_EXISTING_LOGISTICS -> "跨既有带";
                        case PROTECT_ORE -> "保护矿格";
                        case LATTICE_SHORT_HOP -> "晶格短跳";
                    }));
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
            if (firstBridgeDistance != secondBridgeDistance) {
                return Integer.compare(firstBridgeDistance, secondBridgeDistance);
            }
            int compared = Integer.compare(first.y1(), second.y1());
            if (compared != 0) return compared;
            compared = Integer.compare(first.x1(), second.x1());
            if (compared != 0) return compared;
            compared = Integer.compare(first.y2(), second.y2());
            return compared != 0 ? compared : Integer.compare(first.x2(), second.x2());
        });

        return findBridgeChainRoute(
            candidates, targetX, targetY, mergeGoal, team, item, belt, junction, bridge,
            reservedDrills, virtualBelts, reservedBridges, protectedOre, connectedNetwork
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
        Set<Long> reservedBridges,
        Set<Long> protectedOre,
        Set<Long> connectedNetwork
    ) {
        PriorityQueue<BridgeChainState> open = new PriorityQueue<>((first, second) -> {
            BridgePair firstEnd = first.pairs().get(first.pairs().size() - 1);
            BridgePair secondEnd = second.pairs().get(second.pairs().size() - 1);
            int firstDistance = Math.abs(firstEnd.x2() - targetX) + Math.abs(firstEnd.y2() - targetY);
            int secondDistance = Math.abs(secondEnd.x2() - targetX) + Math.abs(secondEnd.y2() - targetY);
            if (firstDistance != secondDistance) return Integer.compare(firstDistance, secondDistance);
            int compared = Integer.compare(first.pairs().size(), second.pairs().size());
            if (compared != 0) return compared;
            compared = Integer.compare(firstEnd.y2(), secondEnd.y2());
            if (compared != 0) return compared;
            compared = Integer.compare(firstEnd.x2(), secondEnd.x2());
            if (compared != 0) return compared;
            compared = Integer.compare(firstEnd.dir2(), secondEnd.dir2());
            if (compared != 0) return compared;
            return Integer.compare(firstEnd.y1(), secondEnd.y1());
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
                mergeGoal, item, reservedDrills, virtualBelts, protectedOre, connectedNetwork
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
        Map<Long, Integer> virtualBelts,
        Set<Long> protectedOre,
        Set<Long> connectedNetwork
    ) {
        if (!isWalkableStart(sx, sy, team, reservedDrills, virtualBelts)) return best;
        SearchResult candidate = findAStarPath(
            sx, sy, targetX, targetY, team, belt, junction, mergeGoal, item, reservedDrills,
            virtualBelts, protectedOre, connectedNetwork
        );
        if (candidate.status() == SearchStatus.FOUND
            && isStaticallyDirectedPath(candidate.path(), team, item)
            && pathReachesTarget(candidate.path(), targetX, targetY, mergeGoal, team, item, virtualBelts)
            && drillCanFeedFirstBelt(candidate.path(), minX, minY, size)) {
            if (best == null || best.status() != SearchStatus.FOUND) return candidate;
            float candidateCost = candidate.path().get(candidate.path().size() - 1).g();
            float bestCost = best.path().get(best.path().size() - 1).g();
            if (candidateCost < bestCost - 0.001f
                || Math.abs(candidateCost - bestCost) <= 0.001f
                    && comparePathCoordinates(candidate.path(), best.path()) < 0) return candidate;
            return best;
        }
        if (best == null || (best.status() != SearchStatus.FOUND
            && candidate.status() == SearchStatus.BUDGET_EXHAUSTED)) return candidate;
        return best;
    }

    private static int comparePathCoordinates(List<Node> first, List<Node> second) {
        int count = Math.min(first.size(), second.size());
        for (int index = 0; index < count; index++) {
            Node firstNode = first.get(index);
            Node secondNode = second.get(index);
            int compared = Integer.compare(firstNode.y(), secondNode.y());
            if (compared != 0) return compared;
            compared = Integer.compare(firstNode.x(), secondNode.x());
            if (compared != 0) return compared;
            compared = Integer.compare(firstNode.dir(), secondNode.dir());
            if (compared != 0) return compared;
        }
        return Integer.compare(first.size(), second.size());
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
        return findAStarPath(
            sx, sy, gx, gy, team, belt, junction, mergeGoal, item, reservedDrills,
            virtualBeltDirs, Set.of(), Set.of()
        );
    }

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
        Map<Long, Integer> virtualBeltDirs,
        Set<Long> protectedOre,
        Set<Long> connectedNetwork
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
            || !(goalTile.build.block instanceof Conveyor || goalTile.build.block instanceof Junction
                || goalTile.build.block instanceof ItemBridge))) {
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
            float hCost = (Math.abs(gx - sx) + Math.abs(gy - sy)) * 10f;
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
                if (cur.parent == null && !canRouteTurn(
                    start.build != null && start.build.block instanceof Conveyor, cur.dir, nd
                )) continue;
                if (cur.isJunction && nd != junctionExitDirection(cur.dir)) continue;
                int nx = cur.x + DX[nd];
                int ny = cur.y + DY[nd];
                if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;

                Tile nt = Vars.world.tile(nx, ny);
                if (nt == null) continue;

                boolean isGoalTile = (nx == gx && ny == gy);
                boolean stepJunction = false;
                // 普通带允许在合法接收关系下转弯；代价按签核权重计算。
                float stepCost = 10f + (cur.parent != null && nd != cur.dir ? 4f : 0f);
                long nextKey = packPos(nx, ny);
                if (protectedOre != null && protectedOre.contains(nextKey)) stepCost += 6f;
                if (connectedNetwork != null && connectedNetwork.contains(nextKey)
                    && !(mergeGoal && isGoalTile)) stepCost += 12f;

                // 避开同批次已规划进 BuildPlan 的钻头矩形
                if (reservedDrills != null && isInsideRects(nx, ny, reservedDrills)) continue;
                // 共享主干只能作为汇流终点，禁止穿过后再接入其它节点形成回路。
                if (connectedNetwork != null && connectedNetwork.contains(nextKey)
                    && !(mergeGoal && isGoalTile)) continue;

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
                            if ((nt.build.rotation & 1) == (nd & 1)
                                || !junctionUpgradeSafe(nt, team, junction, nd)) continue;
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
                    float hCost = (Math.abs(gx - nx) + Math.abs(gy - ny)) * 10f;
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
        return applyPath(path, belt, junction, team, godMode, remoteClient, mergeGoal,
            virtualBeltDirs, budget, null);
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
        ObjectIntMap<Item> budget,
        ExecutionFailures executionFailures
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
        String throttleErrorCode = null;
        long throttleRetryAfterMs = 0;

        // 路径按物物流向保存，施工按逆拓扑顺序从接收端回到钻头。
        for (int i = path.size() - 1; i >= 0; i--) {
            Node n = path.get(i);
            Tile tile = Vars.world.tile(n.x, n.y);
            if (tile == null) {
                Block missingBlock = n.isJunction && junction != null ? junction : belt;
                recordExecutionFailure(executionFailures,
                    missingBlock instanceof Junction ? "junction" : "belt",
                    missingBlock instanceof Junction ? "junction" : "conveyor",
                    missingBlock.name, n.x, n.y, expectedBlockState(missingBlock, n.dir),
                    "tile_missing", "WORLD_TILE_MISSING", false, null, null);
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
                    recordExecutionFailure(executionFailures,
                        placeBlock instanceof Junction ? "junction" : "belt",
                        placeBlock instanceof Junction ? "junction" : "conveyor",
                        placeBlock.name, n.x, n.y, expectedBlockState(placeBlock, n.dir),
                        "build_queue_unavailable", "BUILD_QUEUE_UNAVAILABLE", false, null, null);
                    uncertain = true;
                    skipped++;
                    break;
                }
                try {
                    ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
                    if (!reservation.allowed()) {
                        throttleErrorCode = JsonUtil.getString(ActionThrottle.rejection(reservation), "errorCode", "THROTTLED");
                        throttleRetryAfterMs = reservation.retryAfterMs();
                        recordExecutionFailure(executionFailures,
                            placeBlock instanceof Junction ? "junction" : "belt",
                            placeBlock instanceof Junction ? "junction" : "conveyor",
                            placeBlock.name, n.x, n.y, "throttle reservation allowed",
                            throttleErrorCode, throttleErrorCode, false, null, throttleRetryAfterMs);
                        skipped++;
                        break;
                    }
                    if (budget != null) deductRequirements(budget, placeBlock.requirements);
                    playerUnit.addBuild(new BuildPlan(n.x, n.y, n.dir, placeBlock));
                    if (containsBuildPlan(playerUnit, n.x, n.y, n.dir, placeBlock)) {
                        if (placeBlock instanceof Junction) enqueuedJunctions++;
                        else enqueuedBelts++;
                    } else {
                        recordExecutionFailure(executionFailures,
                            placeBlock instanceof Junction ? "junction" : "belt",
                            placeBlock instanceof Junction ? "junction" : "conveyor",
                            placeBlock.name, n.x, n.y, expectedBlockState(placeBlock, n.dir),
                            "build_plan_not_found", "BUILD_PLAN_NOT_ACCEPTED", false, null, null);
                        skipped++;
                    }
                    if (virtualBeltDirs != null) {
                        virtualBeltDirs.put(pk, placeBlock instanceof Junction ? -1 : (n.dir & 3));
                    }
                } catch (Throwable failure) {
                    recordExecutionFailure(executionFailures,
                        placeBlock instanceof Junction ? "junction" : "belt",
                        placeBlock instanceof Junction ? "junction" : "conveyor",
                        placeBlock.name, n.x, n.y, expectedBlockState(placeBlock, n.dir),
                        "write_result_unknown", "BUILD_PLAN_WRITE_UNKNOWN", true,
                        "BuildPlan 入队抛出异常：" + failure.getClass().getSimpleName(), null);
                    skipped++;
                    uncertain = true;
                    break;
                }
                continue;
            }

            // 交叉器覆盖已有垂直传送带时允许直接替换
            boolean allowReplace = placeBlock instanceof Junction && tile.build != null && tile.build.block instanceof Conveyor;
            if (allowReplace && !junctionUpgradeSafe(tile, team, placeBlock, n.dir)) {
                recordExecutionFailure(executionFailures, "junction", "junction", placeBlock.name,
                    n.x, n.y, expectedBlockState(placeBlock, n.dir), actualBlockState(tile),
                    "JUNCTION_UPGRADE_UNSAFE", false, null, null);
                skipped++;
                continue;
            }
            if (!allowReplace && !Build.validPlace(placeBlock, team, n.x, n.y, n.dir)) {
                recordExecutionFailure(executionFailures,
                    placeBlock instanceof Junction ? "junction" : "belt",
                    placeBlock instanceof Junction ? "junction" : "conveyor",
                    placeBlock.name, n.x, n.y, expectedBlockState(placeBlock, n.dir), actualBlockState(tile),
                    "INVALID_PLACE", false, null, null);
                skipped++;
                continue;
            }
            if (consume && !core.items.has(placeBlock.requirements)) {
                recordExecutionFailure(executionFailures,
                    placeBlock instanceof Junction ? "junction" : "belt",
                    placeBlock instanceof Junction ? "junction" : "conveyor",
                    placeBlock.name, n.x, n.y, expectedBlockState(placeBlock, n.dir),
                    "insufficient_items", "INSUFFICIENT_BUDGET", false, null, null);
                skipped++;
                break;
            }
            ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
            if (!reservation.allowed()) {
                throttleErrorCode = JsonUtil.getString(ActionThrottle.rejection(reservation), "errorCode", "THROTTLED");
                throttleRetryAfterMs = reservation.retryAfterMs();
                recordExecutionFailure(executionFailures,
                    placeBlock instanceof Junction ? "junction" : "belt",
                    placeBlock instanceof Junction ? "junction" : "conveyor",
                    placeBlock.name, n.x, n.y, "throttle reservation allowed",
                    throttleErrorCode, throttleErrorCode, false, null, throttleRetryAfterMs);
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
                recordExecutionFailure(executionFailures,
                    placeBlock instanceof Junction ? "junction" : "belt",
                    placeBlock instanceof Junction ? "junction" : "conveyor",
                    placeBlock.name, n.x, n.y, expectedBlockState(placeBlock, n.dir),
                    "write_result_unknown", "CONSTRUCT_RESULT_UNKNOWN", true,
                    "constructFinish 抛出异常：" + failure.getClass().getSimpleName(), null);
                skipped++;
                uncertain = true;
                break;
            }
            if (!matchesPlacedBlock(tile, placeBlock, team, n.dir)) {
                recordExecutionFailure(executionFailures,
                    placeBlock instanceof Junction ? "junction" : "belt",
                    placeBlock instanceof Junction ? "junction" : "conveyor",
                    placeBlock.name, n.x, n.y, expectedBlockState(placeBlock, n.dir),
                    actualBlockState(tile), "READBACK_MISMATCH", false, null, null);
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
        Jval result = summarizePath(path, belt.name, status, plannedBelts, plannedJunctions,
            enqueuedBelts, enqueuedJunctions, verifiedBelts, verifiedJunctions,
            remoteClient, skipped,
            partialFailureStatus(status, sideEffectOccurred,
                enqueuedBelts + enqueuedJunctions, verifiedBelts + verifiedJunctions));
        if (throttleErrorCode != null) {
            int accepted = enqueuedBelts + enqueuedJunctions + verifiedBelts + verifiedJunctions;
            result.put("errorCode", throttleErrorCode);
            result.put("errorMessage", "操作节流已停止本次路径写入，后续路径点未提交。");
            if ("THROTTLED".equals(throttleErrorCode)) result.put("retryAfterMs", throttleRetryAfterMs);
            result.put("acceptedCount", accepted);
            result.put("executed", accepted > 0);
            result.put("partial", accepted > 0);
        }
        return result;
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

    private static boolean junctionUpgradeSafe(Tile tile, Team team, Block junction, int travelDirection) {
        if (tile == null || tile.build == null || !(tile.build.block instanceof Conveyor)
            || junction == null || Build.validPlace(junction, team, tile.x, tile.y, travelDirection) == false) return false;
        int oldDirection = tile.build.rotation & 3;
        if ((oldDirection & 1) == (travelDirection & 1)) return false;
        for (int direction = 0; direction < 4; direction++) {
            Tile neighbor = Vars.world.tile(tile.x + DX[direction], tile.y + DY[direction]);
            if (neighbor == null || neighbor.build == null || neighbor.build.team != team) continue;
            if (direction == ((oldDirection + 2) & 3)) continue; // 保留原带尾侧进料。
            if (neighbor.build.block instanceof Conveyor
                && (neighbor.build.rotation & 3) == ((direction + 2) & 3)) return false;
            if (neighbor.build.block instanceof Junction) {
                // 既有交叉器相邻支路需要独立复核，首版保守拒绝可能混道的升级。
                return false;
            }
        }
        return true;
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
        if (target.block instanceof ItemBridge && target instanceof ItemBridge.ItemBridgeBuild bridgeBuild) {
            Tile source = Vars.world.tile(target.tileX(), target.tileY());
            if (bridgeBuild.link < 0 || !bridgeNeighborDirectionValid(target.rotation & 3, incomingDir)) return false;
            Tile linked = Vars.world.tile(Point2.x(bridgeBuild.link), Point2.y(bridgeBuild.link));
            return source != null && linked != null && target.block instanceof ItemBridge bridge
                && bridge.linkValid(source, linked);
        }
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
        if (virtualDir != null) return virtualEndpointAccepts(virtualDir, incomingDir);
        return staticBeltAccepts(target, item, incomingDir);
    }

    private static int virtualBridgeAxis(int axis) {
        return -2 - (axis & 3);
    }

    private static int virtualBridgeReceiverAxis(int axis) {
        return -6 - (axis & 3);
    }

    private static boolean virtualEndpointAccepts(int direction, int incomingDir) {
        if (direction == -1) return true;
        if (direction <= -6) return false;
        if (direction <= -2) return bridgeNeighborDirectionValid(-direction - 2, incomingDir);
        return (direction & 3) == (incomingDir & 3);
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
                } else if (tile.build.block instanceof ItemBridge) {
                    if (i == 0) return false;
                    Node previous = path.get(i - 1);
                    int incoming = dirBetween(previous.x(), previous.y(), node.x(), node.y());
                    if (!staticBeltAccepts(tile.build, item, incoming)) return false;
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
            if (virtualDir != null) return virtualEndpointAccepts(virtualDir, last.dir);
            return target != null && target.build != null && target.build.team == team
                && (target.build.block instanceof Conveyor || target.build.block instanceof Junction
                    || target.build.block instanceof ItemBridge)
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

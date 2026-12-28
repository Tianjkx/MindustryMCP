package mindustrymcp;

import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.Team;
import mindustry.world.Block;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.BufferedItemBridge;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.distribution.Junction;
import mindustry.world.blocks.distribution.StackConveyor;
import mindustry.world.blocks.storage.CoreBlock;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.Set;

/**
 * 可选物流寻路与桥道容量分析器（纯只读预览工具，严禁修改世界或入队任何 BuildPlan）。
 * <p>
 * 提供两套入口：
 * <ul>
 *   <li>纯网格离线入口 {@link #analyzeGrid(RouteGrid, RouteOptions)}：零 {@code Vars.world} 依赖，便于无头确定性单测；</li>
 *   <li>真实世界只读入口 {@link #analyzeFromWorld} / {@link #analyzeFromWorldAsJson}：仅采样地形、已有建筑与方块数值参数后委托给离线入口。</li>
 * </ul>
 * 吞吐量公式均已对照 Mindustry {@code server-release.jar} 字节码（{@code setStats()}）复核：
 * <ul>
 *   <li>{@link Conveyor}（含 {@code ArmoredConveyor}）：读取 {@code displayedSpeed}，严禁将内部 {@code speed} 当作 {@code items/sec}；</li>
 *   <li>{@link StackConveyor}：按 {@code itemCapacity * speed * 60} 计算每秒理论批容量；</li>
 *   <li>{@link ItemBridge}：按 {@code 60f / transportTime}（{@code transportTime <= 0} 时保留 {@code null}）；</li>
 *   <li>{@link BufferedItemBridge}：若显式设置了正有限 {@code transportTime} 则按 {@code 60f / transportTime}，否则读取其 {@code setStats()} 实际展示的 {@code displayedSpeed}；</li>
 *   <li>{@link Junction}：读取 {@code displayedSpeed}；</li>
 *   <li>其余未知/特殊方块：保留 JSON {@code null} 并标记 {@code basis: "unknown"}。</li>
 * </ul>
 */
public final class LogisticsRouteAnalyzer {
    public static final int SCHEMA_VERSION = 1;
    public static final int DEFAULT_MAX_EXPANDED_NODES = 18_000;
    public static final int MAX_EXPANDED_NODES_LIMIT = 200_000;
    public static final float DEFAULT_TURN_PENALTY = 0.35f;
    public static final float DEFAULT_JUNCTION_COST = 2.6f;
    public static final float DEFAULT_EXISTING_JUNCTION_COST = 1.6f;
    public static final float DEFAULT_BRIDGE_BASE_COST = 2.2f;
    public static final float DEFAULT_BRIDGE_PER_TILE_COST = 1.15f;
    public static final double TICKS_PER_SECOND = 60.0;

    // 吞吐量计算依据常量
    public static final String BASIS_CONVEYOR_DISPLAYED_SPEED = "conveyor-displayedSpeed";
    public static final String BASIS_STACK_CONVEYOR_FORMULA = "stack-conveyor-formula";
    public static final String BASIS_ITEM_BRIDGE_TRANSPORT_TIME = "item-bridge-transportTime";
    public static final String BASIS_BUFFERED_ITEM_BRIDGE_DISPLAYED_SPEED = "buffered-item-bridge-displayedSpeed";
    public static final String BASIS_JUNCTION_DISPLAYED_SPEED = "junction-displayedSpeed";
    public static final String BASIS_EXPLICIT = "explicit";
    public static final String BASIS_UNKNOWN = "unknown";

    // 结果原因编码
    public static final String REASON_OK = "OK";
    public static final String REASON_OUT_OF_BOUNDS = "OUT_OF_BOUNDS";
    public static final String REASON_BLOCKED_START = "BLOCKED_START";
    public static final String REASON_BLOCKED_GOAL = "BLOCKED_GOAL";
    public static final String REASON_NO_PATH_FOUND = "NO_PATH_FOUND";
    public static final String REASON_MAX_NODES_EXCEEDED = "MAX_NODES_EXCEEDED";

    // 四向增量：0=东, 1=北, 2=西, 3=南（与 Mindustry/SmartPlannerHandlers 一致）
    private static final int[] DX = {1, 0, -1, 0};
    private static final int[] DY = {0, 1, 0, -1};

    private static final float COST_EPS = 1e-4f;

    // 节点角色编码（用于 A* 状态去重键）
    private static final int ROLE_BELT = 0;
    private static final int ROLE_JUNCTION = 1;
    private static final int ROLE_BRIDGE_END = 2;

    private LogisticsRouteAnalyzer() {}

    /**
     * 吞吐量估算结果。{@code itemsPerSec} 为 {@code null} 时表示无法确定真实速率（对应 JSON {@code null} 与 {@code basis: "unknown"}）。
     */
    public record ThroughputEstimate(
        Double itemsPerSec,
        String basis,
        String blockName,
        String blockKind
    ) {
        public ThroughputEstimate {
            if (itemsPerSec != null && (!Double.isFinite(itemsPerSec) || itemsPerSec <= 0.0)) {
                itemsPerSec = null;
            }
            if (basis == null || basis.isBlank()) {
                basis = itemsPerSec == null ? BASIS_UNKNOWN : BASIS_EXPLICIT;
            }
            if (itemsPerSec == null) {
                basis = BASIS_UNKNOWN;
            }
            if (blockName == null || blockName.isBlank()) {
                blockName = "unknown";
            }
            if (blockKind == null || blockKind.isBlank()) {
                blockKind = "unknown";
            }
        }

        /** 是否为已知的正有限吞吐量。 */
        public boolean isKnown() {
            return itemsPerSec != null && Double.isFinite(itemsPerSec) && itemsPerSec > 0.0;
        }

        /** 构造已知吞吐量估算。 */
        public static ThroughputEstimate known(double itemsPerSec, String basis, String blockName, String blockKind) {
            if (!Double.isFinite(itemsPerSec) || itemsPerSec <= 0.0) {
                return unknown(blockName, blockKind);
            }
            return new ThroughputEstimate(itemsPerSec, basis, blockName, blockKind);
        }

        /** 构造未知吞吐量估算（保留 null 与 basis="unknown"）。 */
        public static ThroughputEstimate unknown(String blockName, String blockKind) {
            return new ThroughputEstimate(null, BASIS_UNKNOWN, blockName, blockKind);
        }
    }

    /**
     * 已有同阵营物流方块快照。{@code dir} 为 {@code 0..3} 表示传送带方向，{@code -1} 表示交叉器（双向直行）。
     */
    public record ExistingBelt(
        int dir,
        String blockName,
        ThroughputEstimate throughput
    ) {
        public ExistingBelt {
            if (dir < -1 || dir > 3) {
                throw new IllegalArgumentException("dir 必须在 [-1, 3] 范围内，当前: " + dir);
            }
            if (blockName == null || blockName.isBlank()) {
                blockName = dir == -1 ? "junction" : "conveyor";
            }
            if (throughput == null) {
                throughput = ThroughputEstimate.unknown(blockName, dir == -1 ? "junction" : "unknown");
            }
        }

        public boolean isJunction() {
            return dir == -1;
        }
    }

    /**
     * 不可变离线网格快照（无 {@code Vars.world} 依赖）。
     */
    public record RouteGrid(
        int width,
        int height,
        Set<Long> blockedTiles,
        Map<Long, ExistingBelt> existingBelts,
        Set<Long> goalPassableTiles
    ) {
        public RouteGrid {
            if (width <= 0 || height <= 0) {
                throw new IllegalArgumentException("网格宽高必须为正整数");
            }
            blockedTiles = blockedTiles == null ? Collections.emptySet() : Collections.unmodifiableSet(new HashSet<>(blockedTiles));
            existingBelts = existingBelts == null ? Collections.emptyMap() : Collections.unmodifiableMap(new HashMap<>(existingBelts));
            goalPassableTiles = goalPassableTiles == null ? Collections.emptySet() : Collections.unmodifiableSet(new HashSet<>(goalPassableTiles));
        }

        /** 判断坐标是否位于网格边界内。 */
        public boolean inBounds(int x, int y) {
            return x >= 0 && y >= 0 && x < width && y < height;
        }

        /** 判断坐标是否被障碍占用。 */
        public boolean isBlocked(int x, int y) {
            return blockedTiles.contains(packPos(x, y));
        }

        /** 获取坐标上的已有物流方块（不存在则返回 {@code null}）。 */
        public ExistingBelt existingBeltAt(int x, int y) {
            return existingBelts.get(packPos(x, y));
        }

        /** 判断坐标是否被显式标记为可抵达的终点建筑格。 */
        public boolean isGoalPassable(int x, int y) {
            return goalPassableTiles.contains(packPos(x, y));
        }

        /** 创建网格构建器。 */
        public static Builder builder(int width, int height) {
            return new Builder(width, height);
        }

        /** 便捷离线网格构建器。 */
        public static final class Builder {
            private final int width;
            private final int height;
            private final Set<Long> blocked = new HashSet<>();
            private final Map<Long, ExistingBelt> belts = new HashMap<>();
            private final Set<Long> goalPassable = new HashSet<>();

            public Builder(int width, int height) {
                if (width <= 0 || height <= 0) {
                    throw new IllegalArgumentException("网格宽高必须为正整数");
                }
                this.width = width;
                this.height = height;
            }

            public Builder block(int x, int y) {
                if (x >= 0 && y >= 0 && x < width && y < height) {
                    blocked.add(packPos(x, y));
                }
                return this;
            }

            public Builder existingBelt(int x, int y, int dir, String blockName, ThroughputEstimate throughput) {
                if (x >= 0 && y >= 0 && x < width && y < height) {
                    belts.put(packPos(x, y), new ExistingBelt(dir, blockName, throughput));
                }
                return this;
            }

            public Builder existingJunction(int x, int y, String blockName, ThroughputEstimate throughput) {
                return existingBelt(x, y, -1, blockName, throughput);
            }

            public Builder goalPassable(int x, int y) {
                if (x >= 0 && y >= 0 && x < width && y < height) {
                    goalPassable.add(packPos(x, y));
                }
                return this;
            }

            public RouteGrid build() {
                return new RouteGrid(width, height, blocked, belts, goalPassable);
            }
        }
    }

    /**
     * 寻路与容量分析参数选项。
     */
    public record RouteOptions(
        int startX,
        int startY,
        int goalX,
        int goalY,
        boolean allowJunction,
        boolean allowBridge,
        int bridgeRange,
        int maxExpandedNodes,
        float turnPenalty,
        ThroughputEstimate beltThroughput,
        ThroughputEstimate junctionThroughput,
        ThroughputEstimate bridgeThroughput,
        boolean mergeGoal
    ) {
        public RouteOptions {
            bridgeRange = Math.max(0, Math.min(64, bridgeRange));
            maxExpandedNodes = Math.max(1, Math.min(MAX_EXPANDED_NODES_LIMIT, maxExpandedNodes));
            if (!Float.isFinite(turnPenalty) || turnPenalty < 0f) {
                turnPenalty = DEFAULT_TURN_PENALTY;
            }
            if (beltThroughput == null) {
                beltThroughput = ThroughputEstimate.unknown("conveyor", "conveyor");
            }
            if (junctionThroughput == null) {
                junctionThroughput = ThroughputEstimate.unknown("junction", "junction");
            }
            if (bridgeThroughput == null) {
                bridgeThroughput = ThroughputEstimate.unknown("item-bridge", "item-bridge");
            }
        }

        /** 构造默认预览选项。 */
        public static RouteOptions defaults(int startX, int startY, int goalX, int goalY) {
            return new RouteOptions(
                startX, startY, goalX, goalY,
                true, false, 0,
                DEFAULT_MAX_EXPANDED_NODES,
                DEFAULT_TURN_PENALTY,
                ThroughputEstimate.unknown("conveyor", "conveyor"),
                ThroughputEstimate.unknown("junction", "junction"),
                ThroughputEstimate.unknown("item-bridge", "item-bridge"),
                false
            );
        }
    }

    /**
     * 预览路径中的单个占位步。桥道跨度不展开为普通传送带占位格，仅保留 {@code bridgeRole="start"} 与 {@code bridgeRole="end"}。
     */
    public record RouteStep(
        int x,
        int y,
        int dir,
        String kind,
        String blockName,
        boolean isBridge,
        boolean isJunction,
        String bridgeRole,
        Double itemsPerSec,
        String throughputBasis
    ) {}

    /**
     * 桥道跨度摘要记录（起终点严格同轴且 {@code distance <= bridgeRange}）。
     */
    public record BridgeSpan(
        int startX,
        int startY,
        int endX,
        int endY,
        int dir,
        int distance,
        int skippedTiles,
        boolean axisAligned,
        String blockName,
        Double itemsPerSec,
        String throughputBasis
    ) {}

    /**
     * 整线已知吞吐量瓶颈节点摘要。
     */
    public record BottleneckSummary(
        int stepIndex,
        int x,
        int y,
        String kind,
        String blockName,
        Double itemsPerSec,
        String basis
    ) {}

    /**
     * 物流寻路与容量分析完整结果（显式只读预览标记）。
     */
    public record RouteAnalysisResult(
        boolean reachable,
        boolean truncated,
        String reason,
        int expandedNodes,
        int maxExpandedNodes,
        int startX,
        int startY,
        int goalX,
        int goalY,
        List<RouteStep> steps,
        List<BridgeSpan> bridgeSpans,
        int pathLength,
        int turnCount,
        int bridgeCount,
        int junctionCount,
        int skippedBridgeTiles,
        BottleneckSummary bottleneck,
        boolean hasUnknownSegment,
        int unknownSegmentCount,
        boolean dryRun,
        boolean modifiesWorld
    ) {}

    /** 内部 A* 搜索节点。 */
    private record SearchNode(
        int x,
        int y,
        int dir,
        float g,
        float f,
        boolean isJunction,
        boolean isBridgeEnd,
        boolean jumpedFromParent,
        SearchNode parent
    ) {
        int roleCode() {
            if (isBridgeEnd) return ROLE_BRIDGE_END;
            if (isJunction) return ROLE_JUNCTION;
            return ROLE_BELT;
        }
    }

    /**
     * 桥道同轴合法性判定，严格对齐 Mindustry {@code ItemBridge.positionsValid(int, int, int, int, int)} 字节码。
     * 仅允许同一行或同一列且端点曼哈顿距离 {@code <= range}。
     */
    public static boolean positionsValid(int x1, int y1, int x2, int y2, int range) {
        if (range < 0) return false;
        if (x1 == x2) {
            return Math.abs(y1 - y2) <= range;
        }
        if (y1 == y2) {
            return Math.abs(x1 - x2) <= range;
        }
        return false;
    }

    /**
     * 按 Mindustry {@link Conveyor} 口径计算吞吐量：读取 {@code displayedSpeed}，严禁把原始 {@code speed} 当作 {@code items/sec}。
     */
    public static ThroughputEstimate estimateConveyorThroughput(String blockName, float displayedSpeed) {
        if (Float.isFinite(displayedSpeed) && displayedSpeed > 0f) {
            return ThroughputEstimate.known(displayedSpeed, BASIS_CONVEYOR_DISPLAYED_SPEED, blockName, "conveyor");
        }
        return ThroughputEstimate.unknown(blockName, "conveyor");
    }

    /**
     * 按 Mindustry {@link StackConveyor} {@code setStats()} 口径计算吞吐量：{@code itemCapacity * speed * 60}。
     */
    public static ThroughputEstimate estimateStackConveyorThroughput(String blockName, int itemCapacity, float speed) {
        if (itemCapacity > 0 && Float.isFinite(speed) && speed > 0f) {
            double rate = (double) itemCapacity * (double) speed * TICKS_PER_SECOND;
            return ThroughputEstimate.known(rate, BASIS_STACK_CONVEYOR_FORMULA, blockName, "stack-conveyor");
        }
        return ThroughputEstimate.unknown(blockName, "stack-conveyor");
    }

    /**
     * 按 Mindustry {@link ItemBridge} {@code setStats()} 口径计算吞吐量：{@code 60f / transportTime}。
     * {@code transportTime <= 0} 或非有限数时严格保留 {@code null} 与 {@code basis: "unknown"}。
     */
    public static ThroughputEstimate estimateItemBridgeThroughput(String blockName, float transportTime) {
        if (Float.isFinite(transportTime) && transportTime > 0f) {
            double rate = TICKS_PER_SECOND / (double) transportTime;
            return ThroughputEstimate.known(rate, BASIS_ITEM_BRIDGE_TRANSPORT_TIME, blockName, "item-bridge");
        }
        return ThroughputEstimate.unknown(blockName, "item-bridge");
    }

    /**
     * 按 Mindustry {@link BufferedItemBridge} {@code setStats()} 口径计算吞吐量：
     * 优先使用正有限 {@code transportTime}（{@code 60f / transportTime}），否则回退读取其展示值 {@code displayedSpeed}。
     */
    public static ThroughputEstimate estimateBufferedItemBridgeThroughput(
        String blockName,
        float transportTime,
        float displayedSpeed
    ) {
        if (Float.isFinite(transportTime) && transportTime > 0f) {
            double rate = TICKS_PER_SECOND / (double) transportTime;
            return ThroughputEstimate.known(rate, BASIS_ITEM_BRIDGE_TRANSPORT_TIME, blockName, "item-bridge");
        }
        if (Float.isFinite(displayedSpeed) && displayedSpeed > 0f) {
            return ThroughputEstimate.known(
                displayedSpeed,
                BASIS_BUFFERED_ITEM_BRIDGE_DISPLAYED_SPEED,
                blockName,
                "item-bridge"
            );
        }
        return ThroughputEstimate.unknown(blockName, "item-bridge");
    }

    /**
     * 按 Mindustry {@link Junction} {@code setStats()} 口径计算吞吐量：读取 {@code displayedSpeed}。
     */
    public static ThroughputEstimate estimateJunctionThroughput(String blockName, float displayedSpeed) {
        if (Float.isFinite(displayedSpeed) && displayedSpeed > 0f) {
            return ThroughputEstimate.known(displayedSpeed, BASIS_JUNCTION_DISPLAYED_SPEED, blockName, "junction");
        }
        return ThroughputEstimate.unknown(blockName, "junction");
    }

    /**
     * 根据真实 Mindustry {@link Block} 实例分流计算理论吞吐量（纯只读）。
     * 未知或无法确认的方块保留 JSON {@code null} 并标记 {@code basis: "unknown"}。
     */
    public static ThroughputEstimate estimateThroughput(Block block) {
        if (block == null) {
            return ThroughputEstimate.unknown("null", "unknown");
        }
        if (block instanceof Conveyor conveyor) {
            return estimateConveyorThroughput(block.name, conveyor.displayedSpeed);
        }
        if (block instanceof StackConveyor stackConveyor) {
            return estimateStackConveyorThroughput(block.name, stackConveyor.itemCapacity, stackConveyor.speed);
        }
        if (block instanceof BufferedItemBridge bufferedBridge) {
            return estimateBufferedItemBridgeThroughput(block.name, bufferedBridge.transportTime, bufferedBridge.displayedSpeed);
        }
        if (block instanceof ItemBridge itemBridge) {
            return estimateItemBridgeThroughput(block.name, itemBridge.transportTime);
        }
        if (block instanceof Junction junction) {
            return estimateJunctionThroughput(block.name, junction.displayedSpeed);
        }
        return ThroughputEstimate.unknown(block.name, "unknown");
    }

    /**
     * 真实世界只读入口：从 {@code Vars.world} 采样地形、同阵营已有建筑与方块参数，然后委托给纯离线寻路引擎。
     * 绝不修改世界或入队任何 {@code BuildPlan}。
     */
    public static RouteAnalysisResult analyzeFromWorld(
        int startX,
        int startY,
        int goalX,
        int goalY,
        Team team,
        Block beltBlock,
        Block junctionBlock,
        Block bridgeBlock,
        boolean allowJunction,
        boolean allowBridge,
        boolean mergeGoal,
        int maxExpandedNodes
    ) {
        if (Vars.world == null) {
            throw new IllegalStateException("Vars.world 尚未初始化");
        }
        if (team == null) {
            throw new IllegalArgumentException("team 不能为空");
        }
        if (beltBlock == null) {
            throw new IllegalArgumentException("beltBlock 不能为空");
        }

        int width = Vars.world.width();
        int height = Vars.world.height();
        int effectiveNodes = maxExpandedNodes <= 0 ? DEFAULT_MAX_EXPANDED_NODES : maxExpandedNodes;
        int bridgeRange = 0;
        boolean canBridge = false;
        if (allowBridge && bridgeBlock instanceof ItemBridge itemBridge && itemBridge.range >= 2) {
            bridgeRange = itemBridge.range;
            canBridge = true;
        }
        boolean canJunction = allowJunction && junctionBlock instanceof Junction;

        ThroughputEstimate beltThroughput = estimateThroughput(beltBlock);
        ThroughputEstimate junctionThroughput = canJunction
            ? estimateThroughput(junctionBlock)
            : ThroughputEstimate.unknown("junction", "junction");
        ThroughputEstimate bridgeThroughput = canBridge
            ? estimateThroughput(bridgeBlock)
            : ThroughputEstimate.unknown("item-bridge", "item-bridge");

        RouteOptions options = new RouteOptions(
            startX, startY, goalX, goalY,
            canJunction, canBridge, bridgeRange,
            effectiveNodes, DEFAULT_TURN_PENALTY,
            beltThroughput, junctionThroughput, bridgeThroughput,
            mergeGoal
        );

        // 若起终点越界，快速返回无需扫描地图
        if (startX < 0 || startY < 0 || goalX < 0 || goalY < 0
            || startX >= width || startY >= height || goalX >= width || goalY >= height) {
            return emptyResult(options, false, false, REASON_OUT_OF_BOUNDS, 0);
        }

        RouteGrid grid = sampleWorldGrid(width, height, startX, startY, goalX, goalY, team, beltBlock, mergeGoal);
        return analyzeGrid(grid, options);
    }

    /**
     * 真实世界只读入口并直接序列化为 Arc {@link Jval} JSON（显式标记 {@code dryRun: true, modifiesWorld: false}）。
     */
    public static Jval analyzeFromWorldAsJson(
        int startX,
        int startY,
        int goalX,
        int goalY,
        Team team,
        Block beltBlock,
        Block junctionBlock,
        Block bridgeBlock,
        boolean allowJunction,
        boolean allowBridge,
        boolean mergeGoal,
        int maxExpandedNodes
    ) {
        return toJson(analyzeFromWorld(
            startX, startY, goalX, goalY,
            team, beltBlock, junctionBlock, bridgeBlock,
            allowJunction, allowBridge, mergeGoal, maxExpandedNodes
        ));
    }

    /**
     * 纯网格离线入口：执行带转向惩罚、防迎面对顶、障碍绕行、同轴桥道跳跃与节点上限保护的 A* 寻路，
     * 并完成整线吞吐量与瓶颈分析。
     */
    public static RouteAnalysisResult analyzeGrid(RouteGrid grid, RouteOptions options) {
        if (grid == null) throw new IllegalArgumentException("grid 不能为空");
        if (options == null) throw new IllegalArgumentException("options 不能为空");

        int sx = options.startX();
        int sy = options.startY();
        int gx = options.goalX();
        int gy = options.goalY();

        if (!grid.inBounds(sx, sy) || !grid.inBounds(gx, gy)) {
            return emptyResult(options, false, false, REASON_OUT_OF_BOUNDS, 0);
        }

        ExistingBelt startExisting = grid.existingBeltAt(sx, sy);
        if (grid.isBlocked(sx, sy) && !grid.isGoalPassable(sx, sy)) {
            return emptyResult(options, false, false, REASON_BLOCKED_START, 0);
        }
        if (startExisting != null && !(options.mergeGoal() && sx == gx && sy == gy)) {
            return emptyResult(options, false, false, REASON_BLOCKED_START, 0);
        }

        boolean goalAllowed = grid.isGoalPassable(gx, gy);
        if (grid.isBlocked(gx, gy) && !goalAllowed) {
            return emptyResult(options, false, false, REASON_BLOCKED_GOAL, 0);
        }

        // 起终点重合快速返回单步预览
        if (sx == gx && sy == gy) {
            ThroughputEstimate te = options.beltThroughput();
            RouteStep onlyStep = new RouteStep(
                sx, sy, 0, "belt", te.blockName(),
                false, false, null, te.itemsPerSec(), te.basis()
            );
            return buildResultFromSteps(options, List.of(onlyStep), List.of(), 0);
        }

        PriorityQueue<SearchNode> open = new PriorityQueue<>(
            Comparator.comparingDouble(SearchNode::f).thenComparingDouble(SearchNode::g)
        );
        Map<Long, Float> bestG = new HashMap<>();

        float initH = manhattan(sx, sy, gx, gy);
        for (int d = 0; d < 4; d++) {
            SearchNode startNode = new SearchNode(sx, sy, d, 0f, initH, false, false, false, null);
            long key = packStateKey(sx, sy, d, ROLE_BELT);
            bestG.put(key, 0f);
            open.add(startNode);
        }

        boolean canUseBridge = options.allowBridge() && options.bridgeRange() >= 2;
        int expanded = 0;
        SearchNode goalNode = null;

        while (!open.isEmpty()) {
            if (expanded >= options.maxExpandedNodes()) {
                return emptyResult(options, false, true, REASON_MAX_NODES_EXCEEDED, expanded);
            }

            SearchNode cur = open.poll();
            long curKey = packStateKey(cur.x, cur.y, cur.dir, cur.roleCode());
            if (cur.g > bestG.getOrDefault(curKey, Float.POSITIVE_INFINITY) + COST_EPS) {
                continue;
            }
            expanded++;

            if (cur.x == gx && cur.y == gy) {
                goalNode = cur;
                break;
            }

            // 1. 常规相邻 4 方向推进（普通传送带 / 穿越已有垂直传送带升级交叉器）
            for (int nd = 0; nd < 4; nd++) {
                // 禁止原地掉头（防止迎面对顶）
                if (cur.parent != null && nd == oppositeDir(cur.dir)) continue;
                // 刚穿过交叉器必须保持同轴直行（禁止在交叉器内拐弯）
                if (cur.isJunction && nd != cur.dir) continue;

                int nx = cur.x + DX[nd];
                int ny = cur.y + DY[nd];
                if (!grid.inBounds(nx, ny)) continue;

                boolean isGoalTile = (nx == gx && ny == gy);
                if (grid.isBlocked(nx, ny) && !(isGoalTile && grid.isGoalPassable(nx, ny))) {
                    continue;
                }

                boolean stepJunction = false;
                float stepCost = (nd == cur.dir) ? 1.0f : (1.0f + options.turnPenalty());

                ExistingBelt existing = grid.existingBeltAt(nx, ny);
                if (existing != null) {
                    if (isGoalTile && options.mergeGoal()) {
                        // 汇流至目标传送带时严禁迎面对顶
                        if (!existing.isJunction() && existing.dir() == oppositeDir(nd)) {
                            continue;
                        }
                    } else if (existing.isJunction()) {
                        if (!options.allowJunction()) continue;
                        stepJunction = true;
                        stepCost = DEFAULT_EXISTING_JUNCTION_COST;
                    } else if (options.allowJunction() && (existing.dir() & 1) != (nd & 1)) {
                        // 垂直穿越已有传送带时自动插交叉器
                        stepJunction = true;
                        stepCost = DEFAULT_JUNCTION_COST;
                    } else {
                        // 同向覆盖或迎面对顶均拒绝
                        continue;
                    }
                }

                float ng = cur.g + stepCost;
                int nextRole = stepJunction ? ROLE_JUNCTION : ROLE_BELT;
                long nKey = packStateKey(nx, ny, nd, nextRole);
                if (ng < bestG.getOrDefault(nKey, Float.POSITIVE_INFINITY) - COST_EPS) {
                    bestG.put(nKey, ng);
                    float f = ng + manhattan(nx, ny, gx, gy);
                    open.add(new SearchNode(nx, ny, nd, ng, f, stepJunction, false, false, cur));
                }
            }

            // 2. 可选同轴桥道跳跃（对齐 ItemBridge.positionsValid：同行/同列且 distance <= bridgeRange）
            // 为保证预览步骤中每个桥端角色（start/end）唯一无歧义，禁止从 junction 或另一座桥的终点直接起跳。
            if (canUseBridge && !cur.isJunction && !cur.isBridgeEnd) {
                for (int nd = 0; nd < 4; nd++) {
                    if (cur.parent != null && nd == oppositeDir(cur.dir)) continue;

                    for (int dist = 2; dist <= options.bridgeRange(); dist++) {
                        int bx = cur.x + DX[nd] * dist;
                        int by = cur.y + DY[nd] * dist;
                        if (!grid.inBounds(bx, by)) break;
                        if (!positionsValid(cur.x, cur.y, bx, by, options.bridgeRange())) continue;

                        boolean isGoalTile = (bx == gx && by == gy);
                        if (grid.isBlocked(bx, by) && !(isGoalTile && grid.isGoalPassable(bx, by))) {
                            continue;
                        }

                        ExistingBelt destExisting = grid.existingBeltAt(bx, by);
                        if (destExisting != null) {
                            if (isGoalTile && options.mergeGoal()) {
                                if (!destExisting.isJunction() && destExisting.dir() == oppositeDir(nd)) {
                                    continue;
                                }
                            } else {
                                // 非汇流终点不允许将桥尾落入已有传送带/交叉器
                                continue;
                            }
                        }

                        float turnExtra = (cur.parent != null && nd != cur.dir) ? options.turnPenalty() : 0f;
                        float jumpCost = DEFAULT_BRIDGE_BASE_COST + DEFAULT_BRIDGE_PER_TILE_COST * dist + turnExtra;
                        float ng = cur.g + jumpCost;
                        long bKey = packStateKey(bx, by, nd, ROLE_BRIDGE_END);
                        if (ng < bestG.getOrDefault(bKey, Float.POSITIVE_INFINITY) - COST_EPS) {
                            bestG.put(bKey, ng);
                            float f = ng + manhattan(bx, by, gx, gy);
                            open.add(new SearchNode(bx, by, nd, ng, f, false, true, true, cur));
                        }
                    }
                }
            }
        }

        if (goalNode == null) {
            return emptyResult(options, false, false, REASON_NO_PATH_FOUND, expanded);
        }

        return reconstructResult(goalNode, options, expanded);
    }

    /**
     * 将分析结果序列化为 Arc {@link Jval} JSON（未知吞吐量显式输出 {@code null}）。
     */
    public static Jval toJson(RouteAnalysisResult result) {
        if (result == null) throw new IllegalArgumentException("result 不能为空");

        Jval obj = JsonUtil.obj();
        obj.put("schemaVersion", SCHEMA_VERSION);
        obj.put("dryRun", true);
        obj.put("modifiesWorld", false);
        obj.put("reachable", result.reachable());
        obj.put("truncated", result.truncated());
        obj.put("reason", result.reason() == null ? Jval.NULL : Jval.valueOf(result.reason()));
        obj.put("expandedNodes", result.expandedNodes());
        obj.put("maxExpandedNodes", result.maxExpandedNodes());

        Jval start = JsonUtil.obj();
        start.put("x", result.startX());
        start.put("y", result.startY());
        obj.put("start", start);

        Jval goal = JsonUtil.obj();
        goal.put("x", result.goalX());
        goal.put("y", result.goalY());
        obj.put("goal", goal);

        obj.put("pathLength", result.pathLength());
        obj.put("turnCount", result.turnCount());
        obj.put("bridgeCount", result.bridgeCount());
        obj.put("junctionCount", result.junctionCount());
        obj.put("skippedBridgeTiles", result.skippedBridgeTiles());
        obj.put("hasUnknownSegment", result.hasUnknownSegment());
        obj.put("unknownSegmentCount", result.unknownSegmentCount());

        if (result.bottleneck() == null) {
            obj.put("bottleneck", Jval.NULL);
        } else {
            BottleneckSummary b = result.bottleneck();
            Jval bObj = JsonUtil.obj();
            bObj.put("stepIndex", b.stepIndex());
            bObj.put("x", b.x());
            bObj.put("y", b.y());
            bObj.put("kind", b.kind());
            bObj.put("block", b.blockName());
            putNullableDouble(bObj, "itemsPerSec", b.itemsPerSec());
            bObj.put("basis", b.basis());
            obj.put("bottleneck", bObj);
        }

        Jval stepsArr = JsonUtil.arr();
        for (RouteStep step : result.steps()) {
            Jval s = JsonUtil.obj();
            s.put("x", step.x());
            s.put("y", step.y());
            s.put("dir", step.dir());
            s.put("kind", step.kind());
            s.put("block", step.blockName());
            s.put("isBridge", step.isBridge());
            s.put("isJunction", step.isJunction());
            s.put("bridgeRole", step.bridgeRole() == null ? Jval.NULL : Jval.valueOf(step.bridgeRole()));
            putNullableDouble(s, "itemsPerSec", step.itemsPerSec());
            s.put("basis", step.throughputBasis());
            stepsArr.add(s);
        }
        obj.put("steps", stepsArr);

        Jval spansArr = JsonUtil.arr();
        for (BridgeSpan span : result.bridgeSpans()) {
            Jval sp = JsonUtil.obj();
            sp.put("startX", span.startX());
            sp.put("startY", span.startY());
            sp.put("endX", span.endX());
            sp.put("endY", span.endY());
            sp.put("dir", span.dir());
            sp.put("distance", span.distance());
            sp.put("skippedTiles", span.skippedTiles());
            sp.put("axisAligned", span.axisAligned());
            sp.put("block", span.blockName());
            putNullableDouble(sp, "itemsPerSec", span.itemsPerSec());
            sp.put("basis", span.throughputBasis());
            spansArr.add(sp);
        }
        obj.put("bridgeSpans", spansArr);

        return obj;
    }

    /** 采样真实世界为离线 {@link RouteGrid}（严格只读，不产生任何世界副作用）。 */
    private static RouteGrid sampleWorldGrid(
        int width,
        int height,
        int startX,
        int startY,
        int goalX,
        int goalY,
        Team team,
        Block beltBlock,
        boolean mergeGoal
    ) {
        RouteGrid.Builder builder = RouteGrid.builder(width, height);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                Tile tile = Vars.world.tile(x, y);
                if (tile == null) {
                    builder.block(x, y);
                    continue;
                }
                boolean isGoal = (x == goalX && y == goalY);
                if (tile.solid() && tile.build == null) {
                    builder.block(x, y);
                    continue;
                }
                if (tile.floor() != null && tile.floor().isDeep()) {
                    builder.block(x, y);
                    continue;
                }
                if (tile.build != null) {
                    if (tile.build.team != team) {
                        builder.block(x, y);
                        continue;
                    }
                    Block existingBlock = tile.build.block;
                    boolean goalAllowedHere = isGoal
                        && (existingBlock instanceof CoreBlock || (mergeGoal && existingBlock.hasItems));
                    if (goalAllowedHere) {
                        builder.goalPassable(x, y);
                    }
                    if (existingBlock instanceof Conveyor || existingBlock instanceof StackConveyor) {
                        builder.existingBelt(
                            x, y,
                            tile.build.rotation & 3,
                            existingBlock.name,
                            estimateThroughput(existingBlock)
                        );
                    } else if (existingBlock instanceof Junction) {
                        builder.existingJunction(
                            x, y,
                            existingBlock.name,
                            estimateThroughput(existingBlock)
                        );
                    } else if (!goalAllowedHere) {
                        builder.block(x, y);
                    }
                    continue;
                }
                // 空地尊重只读放置校验（如教学空气墙/限制区域）
                if (!(x == startX && y == startY) && !isGoal && !Build.validPlace(beltBlock, team, x, y, 0)) {
                    builder.block(x, y);
                }
            }
        }
        return builder.build();
    }

    /** 回溯 A* 目标节点，生成不展开桥间跨度的 {@link RouteStep} 列表与 {@link BridgeSpan} 列表。 */
    private static RouteAnalysisResult reconstructResult(SearchNode goalNode, RouteOptions options, int expanded) {
        List<SearchNode> chain = new ArrayList<>();
        SearchNode cursor = goalNode;
        while (cursor != null) {
            chain.add(cursor);
            cursor = cursor.parent;
        }
        Collections.reverse(chain);

        boolean[] isBridgeStart = new boolean[chain.size()];
        boolean[] isBridgeEnd = new boolean[chain.size()];
        for (int i = 1; i < chain.size(); i++) {
            if (chain.get(i).jumpedFromParent) {
                isBridgeStart[i - 1] = true;
                isBridgeEnd[i] = true;
            }
        }

        List<RouteStep> steps = new ArrayList<>(chain.size());
        List<BridgeSpan> bridgeSpans = new ArrayList<>();

        for (int i = 0; i < chain.size(); i++) {
            SearchNode node = chain.get(i);
            int outDir = node.dir;
            if (i + 1 < chain.size()) {
                SearchNode next = chain.get(i + 1);
                outDir = dirBetween(node.x, node.y, next.x, next.y);
            }

            boolean bridge = isBridgeStart[i] || isBridgeEnd[i];
            String bridgeRole = isBridgeStart[i] ? "start" : (isBridgeEnd[i] ? "end" : null);
            boolean junction = !bridge && node.isJunction;

            ThroughputEstimate te;
            String kind;
            if (bridge) {
                kind = "bridge";
                te = options.bridgeThroughput();
            } else if (junction) {
                kind = "junction";
                te = options.junctionThroughput();
            } else {
                kind = "belt";
                te = options.beltThroughput();
            }

            steps.add(new RouteStep(
                node.x, node.y, outDir,
                kind, te.blockName(),
                bridge, junction, bridgeRole,
                te.itemsPerSec(), te.basis()
            ));

            if (i + 1 < chain.size() && chain.get(i + 1).jumpedFromParent) {
                SearchNode endNode = chain.get(i + 1);
                int dir = dirBetween(node.x, node.y, endNode.x, endNode.y);
                int dist = manhattan(node.x, node.y, endNode.x, endNode.y);
                boolean axisAligned = (node.x == endNode.x) || (node.y == endNode.y);
                ThroughputEstimate bt = options.bridgeThroughput();
                bridgeSpans.add(new BridgeSpan(
                    node.x, node.y,
                    endNode.x, endNode.y,
                    dir,
                    dist,
                    Math.max(0, dist - 1),
                    axisAligned,
                    bt.blockName(),
                    bt.itemsPerSec(),
                    bt.basis()
                ));
            }
        }

        return buildResultFromSteps(options, steps, bridgeSpans, expanded);
    }

    /** 统一汇总转向数、桥/交叉计数、跳过格数与整线吞吐瓶颈。 */
    private static RouteAnalysisResult buildResultFromSteps(
        RouteOptions options,
        List<RouteStep> steps,
        List<BridgeSpan> bridgeSpans,
        int expanded
    ) {
        int turnCount = 0;
        int junctionCount = 0;
        int unknownSegmentCount = 0;
        BottleneckSummary bottleneck = null;

        for (int i = 0; i < steps.size(); i++) {
            RouteStep step = steps.get(i);
            if (i > 0 && step.dir() != steps.get(i - 1).dir()) {
                turnCount++;
            }
            if (step.isJunction()) {
                junctionCount++;
            }
            Double rate = step.itemsPerSec();
            if (rate == null || !Double.isFinite(rate) || rate <= 0.0) {
                unknownSegmentCount++;
            } else if (bottleneck == null || rate < bottleneck.itemsPerSec()) {
                bottleneck = new BottleneckSummary(
                    i, step.x(), step.y(),
                    step.kind(), step.blockName(),
                    rate, step.throughputBasis()
                );
            }
        }

        int skippedBridgeTiles = 0;
        for (BridgeSpan span : bridgeSpans) {
            skippedBridgeTiles += span.skippedTiles();
        }

        return new RouteAnalysisResult(
            true,
            false,
            REASON_OK,
            expanded,
            options.maxExpandedNodes(),
            options.startX(),
            options.startY(),
            options.goalX(),
            options.goalY(),
            Collections.unmodifiableList(steps),
            Collections.unmodifiableList(bridgeSpans),
            steps.size(),
            turnCount,
            bridgeSpans.size(),
            junctionCount,
            skippedBridgeTiles,
            bottleneck,
            unknownSegmentCount > 0,
            unknownSegmentCount,
            true,
            false
        );
    }

    private static RouteAnalysisResult emptyResult(
        RouteOptions options,
        boolean reachable,
        boolean truncated,
        String reason,
        int expanded
    ) {
        return new RouteAnalysisResult(
            reachable,
            truncated,
            reason,
            expanded,
            options.maxExpandedNodes(),
            options.startX(),
            options.startY(),
            options.goalX(),
            options.goalY(),
            List.of(),
            List.of(),
            0,
            0,
            0,
            0,
            0,
            null,
            false,
            0,
            true,
            false
        );
    }

    private static void putNullableDouble(Jval obj, String key, Double value) {
        if (value == null || !Double.isFinite(value)) {
            obj.put(key, Jval.NULL);
        } else {
            obj.put(key, value);
        }
    }

    private static int manhattan(int x1, int y1, int x2, int y2) {
        return Math.abs(x2 - x1) + Math.abs(y2 - y1);
    }

    private static int oppositeDir(int dir) {
        return (dir + 2) & 3;
    }

    private static int dirBetween(int x1, int y1, int x2, int y2) {
        int dx = x2 - x1;
        int dy = y2 - y1;
        if (Math.abs(dx) >= Math.abs(dy)) {
            return dx >= 0 ? 0 : 2;
        }
        return dy >= 0 ? 1 : 3;
    }

    /** 将二维坐标压缩为 long 键。 */
    public static long packPos(int x, int y) {
        return (((long) x) << 32) | (y & 0xFFFFFFFFL);
    }

    private static long packStateKey(int x, int y, int dir, int roleCode) {
        // 16 位 x、16 位 y、2 位 dir、2 位 roleCode（兼容 0..65535 坐标范围）
        return (((long) (x & 0xFFFF)) << 20)
            | (((long) (y & 0xFFFF)) << 4)
            | (((long) (dir & 0x3)) << 2)
            | (roleCode & 0x3L);
    }
}

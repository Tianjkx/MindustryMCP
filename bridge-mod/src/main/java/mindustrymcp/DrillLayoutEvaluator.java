/*
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * 本文件包含改写自 AutoDrill Reworked 的无 UI 几何与搜索算法段：
 * - 原始版权：Copyright (c) Pointifix, Daniil15DDD
 * - 来源仓库：https://github.com/Daniil15DDD/AutoDrill-Reworked-
 * - 固定提交：a01950b4140d22b5ea5f4e4baf68502e62191e00
 * - 许可协议：GPL-3.0-only（上游仓库 LICENSE 为 GNU General Public License v3.0）
 * - 复用模块：
 *   1. src/autodrill/filler/OptimizationDrill.java — recursiveMaxSearch（按层衰减预算的递归回溯最大矿格覆盖搜索）
 *   2. src/autodrill/filler/Util.java — getConnectedTiles / expandArea / getBlockRect / countOre（连通矿簇 BFS、候选区扩展、占格矩形与主导矿统计）
 *   3. src/autodrill/filler/BridgeDrill.java — isDrillTile / isBridgeTile（2x2 钻头与物品桥 6x6 周期晶格判定）
 * - 本项目修改说明：
 *   1. 彻底剥离所有 UI、HUD、Core.settings、bundle、Vars.player、BuildPlan 入队及自动放置/水泵电线逻辑；
 *   2. 改造成纯只读多方案覆盖率评估器，支持无 Vars.world 依赖的纯几何 OreGrid 入参与真实世界采集双入口；
 *   3. 将递归搜索改为带起始索引的组合式回溯并加入乐观上界剪枝，将 BridgeDrill 取模改为 Math.floorMod 以兼容任意坐标；
 *   4. 新增梳状走廊方案、紧凑贪心方案、理论速率与紧凑度指标、未覆盖矿格原因分析、固定确定性排序及 Arc Jval 序列化 helper。
 */
package mindustrymcp;

import arc.struct.ObjectIntMap;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.Team;
import mindustry.type.Item;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.production.Drill;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * 矿簇多方案覆盖率评估器（纯只读工具类，不修改游戏世界，不入队任何 BuildPlan）。
 * <p>
 * 支持两种调用入口：
 * <ul>
 *   <li>纯几何入口 {@link #evaluateGrid(OreGrid, DrillSpec, EvaluationOptions)}：零 {@code Vars.world} 依赖，可直接做离线或单元测试；</li>
 *   <li>真实世界入口 {@link #evaluateFromWorld} / {@link #evaluateFromCluster}：仅通过只读 API 读取地形、矿格与 {@link Drill} 属性后委托给纯几何入口。</li>
 * </ul>
 */
public final class DrillLayoutEvaluator {
    public static final int SCHEMA_VERSION = 1;
    public static final int DEFAULT_MAX_CLUSTER_TILES = 400;
    public static final int DEFAULT_MAX_DRILLS = 24;
    public static final int DEFAULT_MAX_CANDIDATES = 6;
    public static final int DEFAULT_MAX_SEARCH_TRIES = 4000;
    public static final int DEFAULT_UNCOVERED_DETAIL_LIMIT = 200;
    public static final double TICKS_PER_SECOND = 60.0;

    // 常见未覆盖原因编码
    public static final String REASON_HARDNESS_TOO_HIGH = "hardness_too_high";
    public static final String REASON_BLOCKED_OR_OBSTACLE = "blocked_or_obstacle";
    public static final String REASON_EXISTING_BUILDING = "existing_building";
    public static final String REASON_DEEP_LIQUID = "deep_liquid";
    public static final String REASON_EDGE_OUT_OF_BOUNDS = "edge_or_out_of_bounds";
    public static final String REASON_CORRIDOR_RESERVED = "corridor_or_output_reserved";
    public static final String REASON_MAX_DRILLS_LIMIT = "max_drills_limit";
    public static final String REASON_NOT_SELECTED = "not_selected_by_layout";

    private static final int[] DX4 = {1, 0, -1, 0};
    private static final int[] DY4 = {0, 1, 0, -1};
    private static final double EPS = 1e-9;

    /** 坐标排序比较器：按 x 升序，再按 y 升序。 */
    public static final Comparator<TilePos> POS_ORDER = Comparator
        .comparingInt(TilePos::x)
        .thenComparingInt(TilePos::y);

    /**
     * 候选方案固定确定性排序比较器：
     * 1. 矿簇覆盖率降序（同矿簇下以精确 coveredOreTiles 优先，再辅以 coverageRatio）；
     * 2. 总理论速率降序；
     * 3. 钻头数量升序（紧凑/省料）；
     * 4. 首钻头 (x, y) 字典序升序；
     * 5. 方案 id 字典序升序（保证全序）。
     */
    public static final Comparator<LayoutCandidate> CANDIDATE_ORDER = (a, b) -> {
        int covCmp = Double.compare(b.coverageRatio(), a.coverageRatio());
        if (Math.abs(b.coverageRatio() - a.coverageRatio()) > EPS && covCmp != 0) {
            return covCmp;
        }
        int tileCmp = Integer.compare(b.coveredOreTiles(), a.coveredOreTiles());
        if (tileCmp != 0) {
            return tileCmp;
        }
        if (Math.abs(b.totalPerSecond() - a.totalPerSecond()) > EPS) {
            return Double.compare(b.totalPerSecond(), a.totalPerSecond());
        }
        int countCmp = Integer.compare(a.drills().size(), b.drills().size());
        if (countCmp != 0) {
            return countCmp;
        }
        int firstCmp = compareFirstDrill(a.drills(), b.drills());
        if (firstCmp != 0) {
            return firstCmp;
        }
        return a.id().compareTo(b.id());
    };

    private DrillLayoutEvaluator() {}

    /** 不可变格点坐标。 */
    public record TilePos(int x, int y) implements Comparable<TilePos> {
        @Override
        public int compareTo(TilePos other) {
            return POS_ORDER.compare(this, other);
        }
    }

    /** 不可变钻头规格（与 Mindustry {@link Drill} 核心数值字段对齐，可在无世界环境下构造）。 */
    public record DrillSpec(
        String name,
        int size,
        int tier,
        double drillTimeTicks,
        double hardnessDrillMultiplier,
        double oreDrillMultiplier
    ) {
        public DrillSpec {
            if (name == null || name.isBlank()) {
                throw new IllegalArgumentException("drill.name 不能为空");
            }
            if (size < 1 || size > 16) {
                throw new IllegalArgumentException("drill.size 必须在 [1, 16] 范围内");
            }
            if (tier < 0) {
                throw new IllegalArgumentException("drill.tier 不能为负数");
            }
            if (drillTimeTicks <= 0.0 || !Double.isFinite(drillTimeTicks)) {
                throw new IllegalArgumentException("drill.drillTimeTicks 必须为正有限数");
            }
            if (hardnessDrillMultiplier < 0.0 || !Double.isFinite(hardnessDrillMultiplier)) {
                throw new IllegalArgumentException("drill.hardnessDrillMultiplier 必须为非负有限数");
            }
            if (oreDrillMultiplier <= 0.0 || !Double.isFinite(oreDrillMultiplier)) {
                throw new IllegalArgumentException("drill.oreDrillMultiplier 必须为正有限数");
            }
        }

        /** 对齐 Mindustry {@code Block.sizeOffset = -((size - 1) / 2)}。 */
        public int sizeOffset() {
            return -((size - 1) / 2);
        }

        /** 判断当前钻头等级是否可采集指定硬度矿物。 */
        public boolean canMineHardness(int oreHardness) {
            return oreHardness <= tier;
        }

        /**
         * 对齐 Mindustry {@code Drill.getDrillTime(Item)} 计算单件产出耗时（tick/item）：
         * {@code (drillTime + hardnessDrillMultiplier * hardness) / oreDrillMultiplier}。
         */
        public double effectiveDrillTimeTicks(int oreHardness) {
            return (drillTimeTicks + hardnessDrillMultiplier * oreHardness) / oreDrillMultiplier;
        }

        /**
         * 计算单台钻头在覆盖 {@code coveredOreTiles} 格有效目标矿石时的无液体加速理论基础速率（items/s）。
         */
        public double baseRatePerSecond(int coveredOreTiles, int oreHardness) {
            if (coveredOreTiles <= 0 || !canMineHardness(oreHardness)) {
                return 0.0;
            }
            double ticks = effectiveDrillTimeTicks(oreHardness);
            if (ticks <= 0.0) {
                return 0.0;
            }
            return coveredOreTiles * (TICKS_PER_SECOND / ticks);
        }
    }

    /** 不可变矿簇与地形障碍快照（纯几何模型，不持有任何 Tile 或 Building 引用）。 */
    public record OreGrid(
        int width,
        int height,
        String oreName,
        int oreHardness,
        Set<TilePos> oreTiles,
        Set<TilePos> blockedTiles,
        Map<TilePos, String> blockedReasons
    ) {
        public OreGrid {
            if (width <= 0 || height <= 0) {
                throw new IllegalArgumentException("grid 宽高必须为正数");
            }
            if (oreName == null || oreName.isBlank()) {
                throw new IllegalArgumentException("oreName 不能为空");
            }
            if (oreHardness < 0) {
                throw new IllegalArgumentException("oreHardness 不能为负数");
            }
            Set<TilePos> sortedOres = new TreeSet<>(POS_ORDER);
            if (oreTiles != null) {
                for (TilePos p : oreTiles) {
                    if (p != null && p.x >= 0 && p.y >= 0 && p.x < width && p.y < height) {
                        sortedOres.add(p);
                    }
                }
            }
            Set<TilePos> sortedBlocked = new TreeSet<>(POS_ORDER);
            if (blockedTiles != null) {
                for (TilePos p : blockedTiles) {
                    if (p != null && p.x >= 0 && p.y >= 0 && p.x < width && p.y < height) {
                        sortedBlocked.add(p);
                    }
                }
            }
            Map<TilePos, String> sortedReasons = new TreeMap<>(POS_ORDER);
            if (blockedReasons != null) {
                for (Map.Entry<TilePos, String> e : blockedReasons.entrySet()) {
                    TilePos p = e.getKey();
                    if (p != null && e.getValue() != null && !e.getValue().isBlank()) {
                        sortedReasons.put(p, e.getValue());
                    }
                }
            }
            oreTiles = Collections.unmodifiableSet(sortedOres);
            blockedTiles = Collections.unmodifiableSet(sortedBlocked);
            blockedReasons = Collections.unmodifiableMap(sortedReasons);
        }

        public boolean inBounds(int x, int y) {
            return x >= 0 && y >= 0 && x < width && y < height;
        }
    }

    /** 评估参数选项。 */
    public record EvaluationOptions(
        int minOrePerDrill,
        int maxDrills,
        int maxCandidates,
        int maxSearchTries,
        int uncoveredDetailLimit
    ) {
        public EvaluationOptions {
            minOrePerDrill = Math.max(1, minOrePerDrill);
            maxDrills = Math.max(1, Math.min(64, maxDrills));
            maxCandidates = Math.max(1, Math.min(16, maxCandidates));
            maxSearchTries = Math.max(64, Math.min(20_000, maxSearchTries));
            uncoveredDetailLimit = Math.max(0, Math.min(1000, uncoveredDetailLimit));
        }

        public static EvaluationOptions defaults() {
            return new EvaluationOptions(
                1,
                DEFAULT_MAX_DRILLS,
                DEFAULT_MAX_CANDIDATES,
                DEFAULT_MAX_SEARCH_TRIES,
                DEFAULT_UNCOVERED_DETAIL_LIMIT
            );
        }
    }

    /** 单台候选钻头排布项。 */
    public record DrillPlacement(
        int x,
        int y,
        String block,
        int size,
        int coveredOreTiles,
        int newlyCoveredOreTiles,
        double perSecond,
        boolean hardnessLimited,
        TilePos reservedOutput
    ) {}

    /** 单个未覆盖矿格及其归因。 */
    public record UncoveredReason(int x, int y, String reason) {}

    /** 一套完整的候选钻头排布方案。 */
    public record LayoutCandidate(
        String id,
        String strategy,
        String description,
        List<DrillPlacement> drills,
        List<TilePos> reservedOutputTiles,
        int totalOreTiles,
        int coveredOreTiles,
        double coverageRatio,
        double totalPerSecond,
        double compactness,
        int boundingArea,
        int footprintTiles,
        List<UncoveredReason> uncoveredReasons,
        int uncoveredReasonsTotal,
        Map<String, Integer> uncoveredReasonCounts
    ) {}

    /** 矿簇多方案评估总结果。 */
    public record EvaluationResult(
        String ore,
        String drill,
        int drillSize,
        int drillTier,
        int oreHardness,
        boolean hardnessBlocked,
        int totalOreTiles,
        List<LayoutCandidate> candidates,
        Map<String, Integer> topLevelReasonCounts,
        String note
    ) {}

    /** 内部整型矩形（改写自 Util.getBlockRect 的无 Arc 对象版本）。 */
    private record IntRect(int minX, int minY, int size) {
        boolean overlaps(IntRect other) {
            return minX < other.minX + other.size
                && minX + size > other.minX
                && minY < other.minY + other.size
                && minY + size > other.minY;
        }

        boolean contains(int x, int y) {
            return x >= minX && x < minX + size && y >= minY && y < minY + size;
        }
    }

    /** 内部候选钻头放置点元数据。 */
    private record SiteCandidate(
        int x,
        int y,
        IntRect rect,
        int oreCount,
        List<TilePos> coveredOres
    ) {}

    /**
     * 将 Mindustry 原生 {@link Drill} 与目标 {@link Item} 转换为纯数值 {@link DrillSpec}。
     */
    public static DrillSpec toDrillSpec(Drill drill, Item ore) {
        if (drill == null) throw new IllegalArgumentException("drill 不能为空");
        if (ore == null) throw new IllegalArgumentException("ore 不能为空");
        double multiplier = drill.drillMultipliers != null ? drill.drillMultipliers.get(ore, 1f) : 1.0;
        if (multiplier <= 0.0 || !Double.isFinite(multiplier)) {
            multiplier = 1.0;
        }
        return new DrillSpec(
            drill.name,
            drill.size,
            drill.tier,
            drill.drillTime,
            drill.hardnessDrillMultiplier,
            multiplier
        );
    }

    /**
     * 真实世界入口：从搜索中心与半径出发定位最近连通矿簇，再评估多套候选钻头方案（严格只读）。
     */
    public static EvaluationResult evaluateFromWorld(
        int centerX,
        int centerY,
        int searchRadius,
        Item ore,
        Drill drill,
        Team team,
        EvaluationOptions options
    ) {
        if (Vars.world == null) {
            throw new IllegalStateException("Vars.world 尚未初始化");
        }
        if (ore == null) throw new IllegalArgumentException("ore 不能为空");
        if (drill == null) throw new IllegalArgumentException("drill 不能为空");
        if (team == null) throw new IllegalArgumentException("team 不能为空");

        int clampedRadius = Math.max(1, Math.min(120, searchRadius));
        Tile seed = findNearestOreSeed(centerX, centerY, clampedRadius, ore);
        if (seed == null) {
            DrillSpec spec = toDrillSpec(drill, ore);
            return new EvaluationResult(
                ore.name,
                spec.name(),
                spec.size(),
                spec.tier(),
                ore.hardness,
                !spec.canMineHardness(ore.hardness),
                0,
                List.of(),
                Map.of(),
                "半径 " + clampedRadius + " 格内未发现矿物 " + ore.name
            );
        }
        return evaluateFromCluster(seed, DEFAULT_MAX_CLUSTER_TILES, drill, team, options);
    }

    /**
     * 真实世界入口：从指定种子矿格做 8 邻接连通矿簇采集（改写自 AutoDrill-Reworked- Util.getConnectedTiles），
     * 并执行纯只读多方案覆盖率评估。
     */
    public static EvaluationResult evaluateFromCluster(
        Tile seedTile,
        int maxClusterTiles,
        Drill drill,
        Team team,
        EvaluationOptions options
    ) {
        if (Vars.world == null) {
            throw new IllegalStateException("Vars.world 尚未初始化");
        }
        if (seedTile == null) throw new IllegalArgumentException("seedTile 不能为空");
        if (drill == null) throw new IllegalArgumentException("drill 不能为空");
        if (team == null) throw new IllegalArgumentException("team 不能为空");

        Item ore = seedTile.drop();
        if (ore == null) {
            throw new IllegalArgumentException("种子格 (" + seedTile.x + "," + seedTile.y + ") 没有可采集矿物");
        }

        EvaluationOptions opts = options == null ? EvaluationOptions.defaults() : options;
        DrillSpec spec = toDrillSpec(drill, ore);
        int limit = Math.max(1, Math.min(2000, maxClusterTiles));
        int w = Vars.world.width();
        int h = Vars.world.height();

        // 8 邻接 BFS 收集连通矿簇（改写自 AutoDrill-Reworked- Util.getConnectedTiles，剥离 player/BuildPlan 副作用）
        Set<TilePos> clusterOres = collectConnectedOreClusterFromWorld(seedTile, ore, limit, w, h);
        Set<TilePos> blocked = new TreeSet<>(POS_ORDER);
        Map<TilePos, String> blockedReasons = new TreeMap<>(POS_ORDER);

        // 只收集矿簇包围盒外扩 (drill.size + 1) 的局部地形状态，避免全图扫描
        int[] bounds = computeBounds(clusterOres);
        int pad = drill.size + 1;
        int scanMinX = Math.max(0, bounds[0] - pad);
        int scanMinY = Math.max(0, bounds[1] - pad);
        int scanMaxX = Math.min(w - 1, bounds[2] + pad);
        int scanMaxY = Math.min(h - 1, bounds[3] + pad);

        for (int y = scanMinY; y <= scanMaxY; y++) {
            for (int x = scanMinX; x <= scanMaxX; x++) {
                Tile t = Vars.world.tile(x, y);
                TilePos pos = new TilePos(x, y);
                if (t == null) {
                    blocked.add(pos);
                    blockedReasons.put(pos, REASON_EDGE_OUT_OF_BOUNDS);
                } else if (t.floor() != null && t.floor().isDeep()) {
                    blocked.add(pos);
                    blockedReasons.put(pos, REASON_DEEP_LIQUID);
                } else if (t.build != null) {
                    blocked.add(pos);
                    blockedReasons.put(pos, REASON_EXISTING_BUILDING);
                } else if (t.solid() || (t.block() != null && t.block().isStatic())) {
                    blocked.add(pos);
                    blockedReasons.put(pos, REASON_BLOCKED_OR_OBSTACLE);
                } else if (t.drop() == ore && !drill.canMine(t)) {
                    blocked.add(pos);
                    blockedReasons.put(pos, REASON_HARDNESS_TOO_HIGH);
                }
            }
        }

        // 同时核验候选中心的真实 Build.validPlace 合法性（只读调用，不修改世界）
        OreGrid grid = new OreGrid(w, h, ore.name, ore.hardness, clusterOres, blocked, blockedReasons);
        if (!spec.canMineHardness(ore.hardness)) {
            return evaluateGrid(grid, spec, opts);
        }
        Set<TilePos> invalidCenters = new HashSet<>();
        int expandRadius = drill.size / 2 + 1;
        Set<TilePos> expanded = expandArea(clusterOres, expandRadius, w, h);
        for (TilePos center : expanded) {
            if (!Build.validPlace(drill, team, center.x(), center.y(), 0)) {
                invalidCenters.add(center);
            }
        }
        return evaluateGridInternal(grid, spec, opts, invalidCenters);
    }

    /**
     * 纯几何入口：给定矿格集合与钻头规格，评估并返回按固定规则排序的多套候选钻头排布方案。
     * 不依赖 {@code Vars.world}，保证相同输入永远产生完全相同的输出顺序与数值。
     */
    public static EvaluationResult evaluateGrid(OreGrid grid, DrillSpec drill, EvaluationOptions options) {
        if (grid == null) throw new IllegalArgumentException("grid 不能为空");
        if (drill == null) throw new IllegalArgumentException("drill 不能为空");
        EvaluationOptions opts = options == null ? EvaluationOptions.defaults() : options;
        return evaluateGridInternal(grid, drill, opts, Collections.emptySet());
    }

    /**
     * 统计指定锚点处某钻头可采集的主导矿物及格数（改写自 AutoDrill-Reworked- Util.countOre，纯只读）。
     */
    public static Map.Entry<Item, Integer> countDominantOre(Tile tile, Drill drill) {
        if (tile == null || drill == null) return null;
        ObjectIntMap<Item> oreCount = new ObjectIntMap<>();
        int size = drill.size;
        int offset = -((size - 1) / 2);
        for (int oy = 0; oy < size; oy++) {
            for (int ox = 0; ox < size; ox++) {
                Tile other = Vars.world != null ? Vars.world.tile(tile.x + offset + ox, tile.y + offset + oy) : null;
                if (other != null && drill.canMine(other)) {
                    Item drop = drill.getDrop(other);
                    if (drop != null) {
                        oreCount.increment(drop, 0, 1);
                    }
                }
            }
        }
        List<Item> items = new ArrayList<>();
        for (Item item : oreCount.keys()) {
            items.add(item);
        }
        if (items.isEmpty()) return null;
        items.sort((a, b) -> {
            int prio = Boolean.compare(!a.lowPriority, !b.lowPriority);
            if (prio != 0) return prio;
            int amount = Integer.compare(oreCount.get(a, 0), oreCount.get(b, 0));
            if (amount != 0) return amount;
            return Integer.compare(a.id, b.id);
        });
        Item dominant = items.get(items.size() - 1);
        return Map.entry(dominant, oreCount.get(dominant, 0));
    }

    private static EvaluationResult evaluateGridInternal(
        OreGrid grid,
        DrillSpec drill,
        EvaluationOptions opts,
        Set<TilePos> invalidCenters
    ) {
        int totalOreTiles = grid.oreTiles().size();
        if (totalOreTiles == 0) {
            return new EvaluationResult(
                grid.oreName(),
                drill.name(),
                drill.size(),
                drill.tier(),
                grid.oreHardness(),
                !drill.canMineHardness(grid.oreHardness()),
                0,
                List.of(),
                Map.of(),
                "矿簇为空，无可供评估的目标矿格。"
            );
        }

        if (!drill.canMineHardness(grid.oreHardness())) {
            Map<String, Integer> reasons = new TreeMap<>();
            reasons.put(REASON_HARDNESS_TOO_HIGH, totalOreTiles);
            return new EvaluationResult(
                grid.oreName(),
                drill.name(),
                drill.size(),
                drill.tier(),
                grid.oreHardness(),
                true,
                totalOreTiles,
                List.of(),
                Collections.unmodifiableMap(reasons),
                drill.name() + " 等级(" + drill.tier() + ") 低于矿物 " + grid.oreName()
                    + " 硬度(" + grid.oreHardness() + ")，无法采集。"
            );
        }

        int size = drill.size();
        int offset = drill.sizeOffset();
        // 扩展候选中心点集合（改写自 AutoDrill-Reworked- Util.expandArea）
        Set<TilePos> candidateCenters = expandArea(grid.oreTiles(), Math.max(1, size), grid.width(), grid.height());
        List<SiteCandidate> validSites = new ArrayList<>();
        Map<TilePos, SiteCandidate> siteByPos = new HashMap<>();

        for (TilePos center : candidateCenters) {
            if (invalidCenters.contains(center)) continue;
            IntRect rect = blockRect(center.x(), center.y(), size, offset);
            if (!isRectPlaceable(rect, grid)) continue;

            List<TilePos> covered = new ArrayList<>();
            for (int oy = 0; oy < size; oy++) {
                for (int ox = 0; ox < size; ox++) {
                    TilePos cell = new TilePos(rect.minX() + ox, rect.minY() + oy);
                    if (grid.oreTiles().contains(cell) && !grid.blockedTiles().contains(cell)) {
                        covered.add(cell);
                    }
                }
            }
            if (covered.isEmpty()) continue;
            SiteCandidate site = new SiteCandidate(center.x(), center.y(), rect, covered.size(), List.copyOf(covered));
            siteByPos.put(center, site);
            if (covered.size() >= opts.minOrePerDrill()) {
                validSites.add(site);
            }
        }

        if (validSites.isEmpty()) {
            Map<String, Integer> reasonCounts = new TreeMap<>();
            for (TilePos ore : grid.oreTiles()) {
                String r = classifyImpossibleOreTile(ore, grid, size, offset);
                reasonCounts.merge(r, 1, Integer::sum);
            }
            return new EvaluationResult(
                grid.oreName(),
                drill.name(),
                drill.size(),
                drill.tier(),
                grid.oreHardness(),
                false,
                totalOreTiles,
                List.of(),
                Collections.unmodifiableMap(reasonCounts),
                "未找到满足 minOrePerDrill=" + opts.minOrePerDrill() + " 且无障碍的合法钻头放置位。"
            );
        }

        // 按覆盖矿格数降序、再按坐标字典序稳定排序
        validSites.sort((a, b) -> {
            int c = Integer.compare(b.oreCount(), a.oreCount());
            if (c != 0) return c;
            int xc = Integer.compare(a.x(), b.x());
            if (xc != 0) return xc;
            return Integer.compare(a.y(), b.y());
        });

        int[] clusterBounds = computeBounds(grid.oreTiles());
        double centroidX = (clusterBounds[0] + clusterBounds[2]) * 0.5;
        double centroidY = (clusterBounds[1] + clusterBounds[3]) * 0.5;

        List<LayoutCandidate> rawCandidates = new ArrayList<>();

        // 策略 1：纯密铺最大矿格覆盖回溯搜索（改写自 AutoDrill-Reworked- OptimizationDrill.recursiveMaxSearch）
        List<SiteCandidate> backtrackingPick = runBacktrackingMaxCoverage(validSites, opts.maxDrills(), opts.maxSearchTries());
        if (!backtrackingPick.isEmpty()) {
            rawCandidates.add(buildCandidate(
                "max-coverage-backtracking",
                "max-coverage-backtracking",
                "纯密铺递归回溯最大矿格覆盖方案（优先最大化总有效覆盖矿格，无输出通道预留）。",
                backtrackingPick,
                Collections.emptyMap(),
                Collections.emptySet(),
                validSites,
                grid,
                drill,
                opts
            ));
        }

        // 策略 2：2x2 物品桥周期晶格方案（改写自 AutoDrill-Reworked- BridgeDrill 6x6 晶格，平衡覆盖与出矿）
        if (size == 2) {
            LayoutCandidate bridgeCandidate = buildBestBridgeLatticeCandidate(
                validSites, siteByPos, clusterBounds, grid, drill, opts
            );
            if (bridgeCandidate != null) {
                rawCandidates.add(bridgeCandidate);
            }
        }

        // 策略 3：双排夹心梳状走廊方案（水平 / 竖直最优各一套）
        LayoutCandidate combSandwichH = buildBestCombCandidate(
            true, false, siteByPos, clusterBounds, grid, drill, opts
        );
        if (combSandwichH != null) rawCandidates.add(combSandwichH);
        LayoutCandidate combSandwichV = buildBestCombCandidate(
            false, false, siteByPos, clusterBounds, grid, drill, opts
        );
        if (combSandwichV != null) rawCandidates.add(combSandwichV);

        // 策略 4：单排夹带梳状走廊方案（取水平/竖直中更优者，强调出矿可达性）
        LayoutCandidate combSingleH = buildBestCombCandidate(
            true, true, siteByPos, clusterBounds, grid, drill, opts
        );
        LayoutCandidate combSingleV = buildBestCombCandidate(
            false, true, siteByPos, clusterBounds, grid, drill, opts
        );
        LayoutCandidate bestCombSingle = pickBetter(combSingleH, combSingleV);
        if (bestCombSingle != null) rawCandidates.add(bestCombSingle);

        // 策略 5：紧凑贪心高覆盖方案（通用基线，兼顾任意尺寸钻头）
        List<SiteCandidate> greedyPick = runGreedyDense(validSites, opts.maxDrills(), centroidX, centroidY);
        if (!greedyPick.isEmpty()) {
            rawCandidates.add(buildCandidate(
                "greedy-dense",
                "greedy-dense",
                "紧凑贪心高覆盖方案（每步选择增量矿格最多且贴近矿簇质心的合法位置）。",
                greedyPick,
                Collections.emptyMap(),
                Collections.emptySet(),
                validSites,
                grid,
                drill,
                opts
            ));
        }

        // 去重：相同钻头位置集合且相同预留格集合只保留一份（优先保留信息量更丰富的方案）
        List<LayoutCandidate> deduped = deduplicateCandidates(rawCandidates);
        // 严格按固定确定性顺序排序并截取上限
        deduped.sort(CANDIDATE_ORDER);
        if (deduped.size() > opts.maxCandidates()) {
            deduped = new ArrayList<>(deduped.subList(0, opts.maxCandidates()));
        }

        Map<String, Integer> topReasons = deduped.isEmpty()
            ? Map.of()
            : deduped.get(0).uncoveredReasonCounts();
        String note = "纯只读多方案评估完成（不修改世界）；排序规则：覆盖率降序 → 总理论速率降序 → 钻头数升序 → 首钻头(x,y)字典序。";
        return new EvaluationResult(
            grid.oreName(),
            drill.name(),
            drill.size(),
            drill.tier(),
            grid.oreHardness(),
            false,
            totalOreTiles,
            Collections.unmodifiableList(deduped),
            topReasons,
            note
        );
    }

    /**
     * 改写自 AutoDrill-Reworked- {@code OptimizationDrill.recursiveMaxSearch}：
     * 保留按层衰减搜索预算机制，并改为带起始索引 {@code startIdx} 的组合式回溯加乐观上界剪枝，避免重复排列。
     */
    private static List<SiteCandidate> runBacktrackingMaxCoverage(
        List<SiteCandidate> sortedSites,
        int maxDrills,
        int maxTries
    ) {
        if (sortedSites.isEmpty()) return List.of();
        // 对超大矿簇做确定性候选窗口上限控制，确保评估耗时可控且结果完全确定
        int searchLimit = Math.min(sortedSites.size(), 96);
        List<SiteCandidate> pool = sortedSites.subList(0, searchLimit);
        int[] suffixMaxSum = new int[pool.size() + 1];
        for (int i = pool.size() - 1; i >= 0; i--) {
            suffixMaxSum[i] = suffixMaxSum[i + 1] + pool.get(i).oreCount();
        }

        SearchState state = new SearchState(maxDrills, maxTries);
        List<SiteCandidate> current = new ArrayList<>();
        List<IntRect> rects = new ArrayList<>();
        recursiveMaxSearch(pool, suffixMaxSum, 0, 0, current, rects, state);
        return state.bestSelection;
    }

    private static final class SearchState {
        final int maxDrills;
        final int maxTries;
        final Map<Integer, Integer> triesPerLevel = new HashMap<>();
        int bestSum = -1;
        List<SiteCandidate> bestSelection = new ArrayList<>();

        SearchState(int maxDrills, int maxTries) {
            this.maxDrills = maxDrills;
            this.maxTries = maxTries;
        }
    }

    private static void recursiveMaxSearch(
        List<SiteCandidate> pool,
        int[] suffixMaxSum,
        int startIdx,
        int currentSum,
        List<SiteCandidate> current,
        List<IntRect> rects,
        SearchState state
    ) {
        if (currentSum > state.bestSum
            || (currentSum == state.bestSum && isBetterTieBreak(current, state.bestSelection))) {
            state.bestSum = currentSum;
            state.bestSelection = new ArrayList<>(current);
        }
        if (current.size() >= state.maxDrills || startIdx >= pool.size()) {
            return;
        }
        int remainingSlots = state.maxDrills - current.size();
        // 乐观上界剪枝：利用按 oreCount 降序排列的性质估算最大可能增量
        int upperBound = pool.get(startIdx).oreCount() * remainingSlots;
        int suffixBound = suffixMaxSum[startIdx];
        if (currentSum + Math.min(upperBound, suffixBound) < state.bestSum) {
            return;
        }

        int level = current.size();
        int levelLimit = Math.max(4, (int) (state.maxTries / Math.pow(2.0, Math.min(level + 1, 14))));

        for (int i = startIdx; i < pool.size(); i++) {
            SiteCandidate cand = pool.get(i);
            if (overlapsAny(cand.rect(), rects)) continue;

            current.add(cand);
            rects.add(cand.rect());
            recursiveMaxSearch(pool, suffixMaxSum, i + 1, currentSum + cand.oreCount(), current, rects, state);
            rects.remove(rects.size() - 1);
            current.remove(current.size() - 1);

            int tries = state.triesPerLevel.getOrDefault(level, 0) + 1;
            state.triesPerLevel.put(level, tries);
            if (tries >= levelLimit) {
                break;
            }
        }
    }

    private static boolean isBetterTieBreak(List<SiteCandidate> a, List<SiteCandidate> b) {
        if (b.isEmpty()) return !a.isEmpty();
        if (a.size() != b.size()) return a.size() < b.size();
        List<SiteCandidate> sa = new ArrayList<>(a);
        List<SiteCandidate> sb = new ArrayList<>(b);
        Comparator<SiteCandidate> cmp = Comparator.comparingInt(SiteCandidate::x).thenComparingInt(SiteCandidate::y);
        sa.sort(cmp);
        sb.sort(cmp);
        int c = cmp.compare(sa.get(0), sb.get(0));
        return c < 0;
    }

    /**
     * 紧凑贪心策略：每步挑选不重叠且新增覆盖最多、自身矿量高、距矿簇质心近的合法位。
     */
    private static List<SiteCandidate> runGreedyDense(
        List<SiteCandidate> validSites,
        int maxDrills,
        double centroidX,
        double centroidY
    ) {
        List<SiteCandidate> chosen = new ArrayList<>();
        List<IntRect> rects = new ArrayList<>();
        Set<TilePos> covered = new HashSet<>();

        while (chosen.size() < maxDrills) {
            SiteCandidate best = null;
            int bestGain = 0;
            double bestDistSq = Double.POSITIVE_INFINITY;

            for (SiteCandidate cand : validSites) {
                if (overlapsAny(cand.rect(), rects)) continue;
                int gain = 0;
                for (TilePos p : cand.coveredOres()) {
                    if (!covered.contains(p)) gain++;
                }
                if (gain <= 0) continue;

                double dx = cand.x() - centroidX;
                double dy = cand.y() - centroidY;
                double dSq = dx * dx + dy * dy;

                if (best == null
                    || gain > bestGain
                    || (gain == bestGain && cand.oreCount() > best.oreCount())
                    || (gain == bestGain && cand.oreCount() == best.oreCount() && dSq + EPS < bestDistSq)
                    || (gain == bestGain && cand.oreCount() == best.oreCount()
                        && Math.abs(dSq - bestDistSq) <= EPS && compareSitePos(cand, best) < 0)) {
                    best = cand;
                    bestGain = gain;
                    bestDistSq = dSq;
                }
            }
            if (best == null) break;
            chosen.add(best);
            rects.add(best.rect());
            covered.addAll(best.coveredOres());
        }
        return chosen;
    }

    /**
     * 改写自 AutoDrill-Reworked- {@code BridgeDrill} 的 2x2 钻头与物品桥 6x6 周期晶格方案：
     * 枚举全部 (phaseX, phaseY) ∈ [0, 6)×[0, 6) 相位，选出覆盖最优且保留相邻桥位输出格的平衡方案。
     */
    private static LayoutCandidate buildBestBridgeLatticeCandidate(
        List<SiteCandidate> validSites,
        Map<TilePos, SiteCandidate> siteByPos,
        int[] clusterBounds,
        OreGrid grid,
        DrillSpec drill,
        EvaluationOptions opts
    ) {
        LayoutCandidate best = null;
        for (int phaseY = 0; phaseY < 6; phaseY++) {
            for (int phaseX = 0; phaseX < 6; phaseX++) {
                List<SiteCandidate> picks = new ArrayList<>();
                Map<TilePos, TilePos> outputByDrill = new HashMap<>();
                Set<TilePos> reservedBridges = new TreeSet<>(POS_ORDER);

                for (SiteCandidate site : validSites) {
                    int sx = site.x() + phaseX;
                    int sy = site.y() + phaseY;
                    if (!isBridgeLatticeDrillTile(sx, sy)) continue;

                    TilePos bridge = findAdjacentBridgeTile(site.x(), site.y(), phaseX, phaseY, grid);
                    if (bridge == null) continue;
                    picks.add(site);
                    outputByDrill.put(new TilePos(site.x(), site.y()), bridge);
                    reservedBridges.add(bridge);
                }

                if (picks.isEmpty()) continue;
                picks = trimAndEnsureNonOverlapping(picks, opts.maxDrills());
                // 只保留被选中钻头实际关联的预留桥位
                Set<TilePos> usedBridges = new TreeSet<>(POS_ORDER);
                Map<TilePos, TilePos> usedMap = new HashMap<>();
                for (SiteCandidate p : picks) {
                    TilePos key = new TilePos(p.x(), p.y());
                    TilePos b = outputByDrill.get(key);
                    if (b != null) {
                        usedBridges.add(b);
                        usedMap.put(key, b);
                    }
                }
                // 按包围盒外扩确保稳定性
                if (picks.isEmpty() || picks.size() < 1) continue;

                LayoutCandidate cand = buildCandidate(
                    "bridge-lattice-2x2",
                    "bridge-lattice-2x2",
                    "2x2 桥阵周期晶格方案（改写自 AutoDrill-Reworked- BridgeDrill，每台钻头紧邻预留 1 个物品桥输出格，兼顾高覆盖与出矿）。",
                    picks,
                    usedMap,
                    usedBridges,
                    validSites,
                    grid,
                    drill,
                    opts
                );
                best = pickBetter(best, cand);
            }
        }
        return best;
    }

    /** 改写自 AutoDrill-Reworked- BridgeDrill.isDrillTile，使用 Math.floorMod 安全支持任意整数坐标。 */
    private static boolean isBridgeLatticeDrillTile(int x, int y) {
        int xm = Math.floorMod(x, 6);
        switch (xm) {
            case 0:
            case 2:
                return Math.floorMod(y - 1, 6) == 0;
            case 1:
                return Math.floorMod(y - 3, 6) == 0 || Math.floorMod(y - 3, 6) == 2;
            case 3:
            case 5:
                return Math.floorMod(y - 4, 6) == 0;
            case 4:
                return Math.floorMod(y, 6) == 0 || Math.floorMod(y, 6) == 2;
            default:
                return false;
        }
    }

    /** 改写自 AutoDrill-Reworked- BridgeDrill.isBridgeTile，使用 Math.floorMod 安全支持任意整数坐标。 */
    private static boolean isBridgeLatticeNode(int x, int y) {
        return Math.floorMod(x, 3) == 0 && Math.floorMod(y, 3) == 0;
    }

    private static TilePos findAdjacentBridgeTile(int dx, int dy, int phaseX, int phaseY, OreGrid grid) {
        // 2x2 钻头（sizeOffset=0）占据 [dx, dx+1] x [dy, dy+1]，按固定顺序扫描 8 个边邻格
        int[][] edgeOffsets = {
            {0, -1}, {1, -1},
            {2, 0}, {2, 1},
            {1, 2}, {0, 2},
            {-1, 1}, {-1, 0}
        };
        for (int[] off : edgeOffsets) {
            int nx = dx + off[0];
            int ny = dy + off[1];
            if (!grid.inBounds(nx, ny)) continue;
            if (!isBridgeLatticeNode(nx + phaseX, ny + phaseY)) continue;
            TilePos pos = new TilePos(nx, ny);
            if (!grid.blockedTiles().contains(pos)) {
                return pos;
            }
        }
        return null;
    }

    /**
     * 梳状走廊方案（纯只读）：
     * <ul>
     *   <li>{@code singleRow=false}：双排夹心 {@code D|B|DD|B|DD}（更高密度与覆盖率）；</li>
     *   <li>{@code singleRow=true}：单排夹带 {@code D|B|D|B}（更高出矿通道余量）。</li>
     * </ul>
     */
    private static LayoutCandidate buildBestCombCandidate(
        boolean horizontal,
        boolean singleRow,
        Map<TilePos, SiteCandidate> siteByPos,
        int[] bounds,
        OreGrid grid,
        DrillSpec drill,
        EvaluationOptions opts
    ) {
        int size = drill.size();
        int offset = drill.sizeOffset();
        int cMin = horizontal ? bounds[1] : bounds[0];
        int cMax = horizontal ? bounds[3] : bounds[2];
        int aMin = horizontal ? bounds[0] : bounds[1];
        int aMax = horizontal ? bounds[2] : bounds[3];

        List<SiteCandidate> validSitesList = new ArrayList<>(siteByPos.values());
        LayoutCandidate best = null;
        String id = (horizontal ? "comb-h-" : "comb-v-") + (singleRow ? "single" : "sandwich");
        String desc = (horizontal ? "水平" : "竖直")
            + (singleRow ? "单排夹带梳状走廊方案（每排钻头旁预留 1 格笔直输出通道）。"
                : "双排夹心梳状走廊方案（每两排钻头共用 1 格笔直输出通道，兼顾高覆盖与出矿）。");

        for (int phaseCross = 0; phaseCross < size + (singleRow ? 1 : 0); phaseCross++) {
            for (int phaseAlong = 0; phaseAlong < size; phaseAlong++) {
                List<int[]> bands = buildCombBands(cMin - phaseCross, cMax + 1, size, singleRow);
                List<SiteCandidate> picks = new ArrayList<>();
                Map<TilePos, TilePos> outputByDrill = new HashMap<>();
                Set<TilePos> reservedCorridors = new TreeSet<>(POS_ORDER);
                List<IntRect> rects = new ArrayList<>();

                for (int[] band : bands) {
                    int crossStart = band[0];
                    int corridorCoord = band[1];
                    int minUsedAlong = Integer.MAX_VALUE;
                    int maxUsedAlong = Integer.MIN_VALUE;
                    List<SiteCandidate> bandPicks = new ArrayList<>();

                    for (int aStart = aMin - phaseAlong; aStart <= aMax + 1; aStart += size) {
                        int cx = horizontal ? (aStart - offset) : (crossStart - offset);
                        int cy = horizontal ? (crossStart - offset) : (aStart - offset);
                        SiteCandidate site = siteByPos.get(new TilePos(cx, cy));
                        if (site == null || site.oreCount() < opts.minOrePerDrill()) continue;
                        if (overlapsAny(site.rect(), rects)) continue;
                        // 确保至少有 1 格对应走廊可通行（不在障碍上）
                        int outAlong = aStart + size / 2;
                        TilePos outPos = horizontal
                            ? new TilePos(outAlong, corridorCoord)
                            : new TilePos(corridorCoord, outAlong);
                        if (!grid.inBounds(outPos.x(), outPos.y()) || grid.blockedTiles().contains(outPos)) {
                            outPos = findBestCorridorCell(aStart, size, corridorCoord, horizontal, grid);
                            if (outPos == null) continue;
                        }
                        bandPicks.add(site);
                        outputByDrill.put(new TilePos(site.x(), site.y()), outPos);
                        minUsedAlong = Math.min(minUsedAlong, aStart);
                        maxUsedAlong = Math.max(maxUsedAlong, aStart + size - 1);
                    }

                    if (bandPicks.isEmpty()) continue;
                    // 检查该排钻头对应的笔直走廊段是否畅通
                    boolean corridorOk = true;
                    List<TilePos> corridorCells = new ArrayList<>();
                    for (int a = minUsedAlong; a <= maxUsedAlong; a++) {
                        TilePos cell = horizontal ? new TilePos(a, corridorCoord) : new TilePos(corridorCoord, a);
                        if (!grid.inBounds(cell.x(), cell.y()) || grid.blockedTiles().contains(cell)) {
                            corridorOk = false;
                            break;
                        }
                        corridorCells.add(cell);
                    }
                    if (!corridorOk) continue;

                    for (SiteCandidate bp : bandPicks) {
                        picks.add(bp);
                        rects.add(bp.rect());
                    }
                    reservedCorridors.addAll(corridorCells);
                }

                if (picks.isEmpty()) continue;
                picks = trimAndEnsureNonOverlapping(picks, opts.maxDrills());
                // 若发生截断，仅保留仍然有效且被选中钻头使用的输出格及走廊格
                Set<TilePos> finalReserved = new TreeSet<>(POS_ORDER);
                Map<TilePos, TilePos> finalMap = new HashMap<>();
                for (SiteCandidate p : picks) {
                    TilePos key = new TilePos(p.x(), p.y());
                    TilePos out = outputByDrill.get(key);
                    if (out != null) {
                        finalMap.put(key, out);
                        finalReserved.add(out);
                    }
                }
                for (TilePos c : reservedCorridors) {
                    if (!isCoveredByAnyRect(c, picks)) {
                        finalReserved.add(c);
                    }
                }

                LayoutCandidate cand = buildCandidate(
                    id,
                    singleRow ? "comb-single" : "comb-sandwich",
                    desc,
                    picks,
                    finalMap,
                    finalReserved,
                    validSitesList,
                    grid,
                    drill,
                    opts
                );
                best = pickBetter(best, cand);
            }
        }
        return best;
    }

    private static List<int[]> buildCombBands(int start, int maxCoord, int size, boolean singleRow) {
        List<int[]> bands = new ArrayList<>();
        int pos = start;
        if (singleRow) {
            while (pos <= maxCoord) {
                bands.add(new int[]{pos, pos + size});
                pos += size + 1;
            }
        } else {
            int idx = 0;
            while (pos <= maxCoord) {
                if (idx == 0) {
                    bands.add(new int[]{pos, pos + size});
                    pos += size + 1;
                } else if (idx % 2 == 1) {
                    bands.add(new int[]{pos, pos - 1});
                    pos += size;
                } else {
                    bands.add(new int[]{pos, pos + size});
                    pos += size + 1;
                }
                idx++;
            }
        }
        return bands;
    }

    private static TilePos findBestCorridorCell(int aStart, int size, int corridorCoord, boolean horizontal, OreGrid grid) {
        for (int i = 0; i < size; i++) {
            int a = aStart + i;
            TilePos cell = horizontal ? new TilePos(a, corridorCoord) : new TilePos(corridorCoord, a);
            if (grid.inBounds(cell.x(), cell.y()) && !grid.blockedTiles().contains(cell)) {
                return cell;
            }
        }
        return null;
    }

    private static List<SiteCandidate> trimAndEnsureNonOverlapping(List<SiteCandidate> raw, int maxDrills) {
        List<SiteCandidate> sorted = new ArrayList<>(raw);
        sorted.sort((a, b) -> {
            int c = Integer.compare(b.oreCount(), a.oreCount());
            if (c != 0) return c;
            return compareSitePos(a, b);
        });
        List<SiteCandidate> out = new ArrayList<>();
        List<IntRect> rects = new ArrayList<>();
        for (SiteCandidate s : sorted) {
            if (out.size() >= maxDrills) break;
            if (overlapsAny(s.rect(), rects)) continue;
            out.add(s);
            rects.add(s.rect());
        }
        return out;
    }

    private static LayoutCandidate buildCandidate(
        String id,
        String strategy,
        String description,
        List<SiteCandidate> selectedSites,
        Map<TilePos, TilePos> outputByDrill,
        Set<TilePos> reservedOutputTiles,
        List<SiteCandidate> allValidSites,
        OreGrid grid,
        DrillSpec drill,
        EvaluationOptions opts
    ) {
        // 方案内部钻头列表固定按 (x, y) 字典序排列，确保首钻头比较确定
        List<SiteCandidate> ordered = new ArrayList<>(selectedSites);
        ordered.sort(DrillLayoutEvaluator::compareSitePos);

        Set<TilePos> coveredOreSet = new TreeSet<>(POS_ORDER);
        List<DrillPlacement> placements = new ArrayList<>(ordered.size());
        List<IntRect> placedRects = new ArrayList<>(ordered.size());
        double totalPerSecond = 0.0;

        int minX = Integer.MAX_VALUE;
        int minY = Integer.MAX_VALUE;
        int maxX = Integer.MIN_VALUE;
        int maxY = Integer.MIN_VALUE;

        for (SiteCandidate site : ordered) {
            int newlyCovered = 0;
            for (TilePos ore : site.coveredOres()) {
                if (coveredOreSet.add(ore)) {
                    newlyCovered++;
                }
            }
            boolean hardnessLimited = !drill.canMineHardness(grid.oreHardness());
            double rate = drill.baseRatePerSecond(site.oreCount(), grid.oreHardness());
            totalPerSecond += rate;
            TilePos reservedOut = outputByDrill.get(new TilePos(site.x(), site.y()));
            placements.add(new DrillPlacement(
                site.x(),
                site.y(),
                drill.name(),
                drill.size(),
                site.oreCount(),
                newlyCovered,
                rate,
                hardnessLimited,
                reservedOut
            ));
            placedRects.add(site.rect());

            minX = Math.min(minX, site.rect().minX());
            minY = Math.min(minY, site.rect().minY());
            maxX = Math.max(maxX, site.rect().minX() + site.rect().size() - 1);
            maxY = Math.max(maxY, site.rect().minY() + site.rect().size() - 1);
        }

        int totalOre = grid.oreTiles().size();
        int coveredCount = coveredOreSet.size();
        double coverageRatio = totalOre > 0 ? ((double) coveredCount) / totalOre : 0.0;

        // 紧凑度：总钻头占格面积 / 钻头联合外接矩形面积（包含 0 防护）
        int footprintTiles = ordered.size() * drill.size() * drill.size();
        int boundingArea = ordered.isEmpty() ? 0 : (maxX - minX + 1) * (maxY - minY + 1);
        double compactness = boundingArea > 0 ? ((double) footprintTiles) / boundingArea : 0.0;

        // 未覆盖矿格原因分类与计数（按 (x, y) 字典序）
        Map<String, Integer> reasonCounts = new TreeMap<>();
        List<UncoveredReason> details = new ArrayList<>();
        int uncoveredTotal = 0;
        boolean hitMaxDrills = ordered.size() >= opts.maxDrills();

        for (TilePos ore : grid.oreTiles()) {
            if (coveredOreSet.contains(ore)) continue;
            uncoveredTotal++;
            String reason = classifyUncoveredOre(
                ore, reservedOutputTiles, placedRects, allValidSites, hitMaxDrills, grid, drill
            );
            reasonCounts.merge(reason, 1, Integer::sum);
            if (details.size() < opts.uncoveredDetailLimit()) {
                details.add(new UncoveredReason(ore.x(), ore.y(), reason));
            }
        }

        List<TilePos> sortedReserved = new ArrayList<>(reservedOutputTiles);
        sortedReserved.sort(POS_ORDER);

        return new LayoutCandidate(
            id,
            strategy,
            description,
            Collections.unmodifiableList(placements),
            Collections.unmodifiableList(sortedReserved),
            totalOre,
            coveredCount,
            coverageRatio,
            totalPerSecond,
            compactness,
            boundingArea,
            footprintTiles,
            Collections.unmodifiableList(details),
            uncoveredTotal,
            Collections.unmodifiableMap(reasonCounts)
        );
    }

    private static String classifyUncoveredOre(
        TilePos ore,
        Set<TilePos> reservedOutputTiles,
        List<IntRect> placedRects,
        List<SiteCandidate> allValidSites,
        boolean hitMaxDrills,
        OreGrid grid,
        DrillSpec drill
    ) {
        if (grid.blockedTiles().contains(ore)) {
            return grid.blockedReasons().getOrDefault(ore, REASON_BLOCKED_OR_OBSTACLE);
        }
        if (reservedOutputTiles.contains(ore)) {
            return REASON_CORRIDOR_RESERVED;
        }
        // 判断是否存在至少一个合法钻头位置能覆盖该矿格
        boolean anyCoveringSite = false;
        boolean anyNonOverlappingSite = false;
        for (SiteCandidate site : allValidSites) {
            if (!site.rect().contains(ore.x(), ore.y())) continue;
            anyCoveringSite = true;
            if (!overlapsAny(site.rect(), placedRects)) {
                anyNonOverlappingSite = true;
                break;
            }
        }
        if (!anyCoveringSite) {
            return classifyImpossibleOreTile(ore, grid, drill.size(), drill.sizeOffset());
        }
        if (hitMaxDrills && anyNonOverlappingSite) {
            return REASON_MAX_DRILLS_LIMIT;
        }
        return REASON_NOT_SELECTED;
    }

    private static String classifyImpossibleOreTile(TilePos ore, OreGrid grid, int size, int offset) {
        boolean nearEdge = ore.x() < size - 1 || ore.y() < size - 1
            || ore.x() > grid.width() - size || ore.y() > grid.height() - size;
        boolean foundInBoundsRect = false;
        for (int dy = 0; dy < size; dy++) {
            for (int dx = 0; dx < size; dx++) {
                int minX = ore.x() - dx;
                int minY = ore.y() - dy;
                IntRect rect = new IntRect(minX, minY, size);
                if (minX >= 0 && minY >= 0 && minX + size <= grid.width() && minY + size <= grid.height()) {
                    foundInBoundsRect = true;
                    if (isRectPlaceable(rect, grid)) {
                        return REASON_NOT_SELECTED;
                    }
                }
            }
        }
        return (!foundInBoundsRect || nearEdge) ? REASON_EDGE_OUT_OF_BOUNDS : REASON_BLOCKED_OR_OBSTACLE;
    }

    private static List<LayoutCandidate> deduplicateCandidates(List<LayoutCandidate> raw) {
        Map<String, LayoutCandidate> unique = new LinkedHashMap<>();
        for (LayoutCandidate cand : raw) {
            StringBuilder key = new StringBuilder();
            for (DrillPlacement d : cand.drills()) {
                key.append(d.x()).append(',').append(d.y()).append(';');
            }
            key.append('|');
            for (TilePos r : cand.reservedOutputTiles()) {
                key.append(r.x()).append(',').append(r.y()).append(';');
            }
            String sig = key.toString();
            LayoutCandidate existing = unique.get(sig);
            if (existing == null || cand.reservedOutputTiles().size() > existing.reservedOutputTiles().size()) {
                unique.put(sig, cand);
            }
        }
        return new ArrayList<>(unique.values());
    }

    private static LayoutCandidate pickBetter(LayoutCandidate a, LayoutCandidate b) {
        if (a == null) return b;
        if (b == null) return a;
        return CANDIDATE_ORDER.compare(a, b) <= 0 ? a : b;
    }

    /** 改写自 AutoDrill-Reworked- {@code Util.getBlockRect}。 */
    private static IntRect blockRect(int centerX, int centerY, int size, int sizeOffset) {
        return new IntRect(centerX + sizeOffset, centerY + sizeOffset, size);
    }

    private static boolean isRectPlaceable(IntRect rect, OreGrid grid) {
        if (rect.minX() < 0 || rect.minY() < 0
            || rect.minX() + rect.size() > grid.width()
            || rect.minY() + rect.size() > grid.height()) {
            return false;
        }
        for (int oy = 0; oy < rect.size(); oy++) {
            for (int ox = 0; ox < rect.size(); ox++) {
                TilePos p = new TilePos(rect.minX() + ox, rect.minY() + oy);
                if (grid.blockedTiles().contains(p)) {
                    return false;
                }
            }
        }
        return true;
    }

    private static boolean overlapsAny(IntRect rect, List<IntRect> rects) {
        for (IntRect other : rects) {
            if (rect.overlaps(other)) return true;
        }
        return false;
    }

    private static boolean isCoveredByAnyRect(TilePos pos, List<SiteCandidate> sites) {
        for (SiteCandidate s : sites) {
            if (s.rect().contains(pos.x(), pos.y())) return true;
        }
        return false;
    }

    /** 改写自 AutoDrill-Reworked- {@code Util.expandArea}，返回有序坐标集合。 */
    private static Set<TilePos> expandArea(Set<TilePos> seeds, int radius, int width, int height) {
        Set<TilePos> expanded = new TreeSet<>(POS_ORDER);
        for (TilePos seed : seeds) {
            for (int dy = -radius; dy <= radius; dy++) {
                for (int dx = -radius; dx <= radius; dx++) {
                    int nx = seed.x() + dx;
                    int ny = seed.y() + dy;
                    if (nx >= 0 && ny >= 0 && nx < width && ny < height) {
                        expanded.add(new TilePos(nx, ny));
                    }
                }
            }
        }
        return expanded;
    }

    private static Tile findNearestOreSeed(int centerX, int centerY, int radius, Item ore) {
        int w = Vars.world.width();
        int h = Vars.world.height();
        Tile best = null;
        int bestDistSq = Integer.MAX_VALUE;
        for (int y = Math.max(0, centerY - radius); y <= Math.min(h - 1, centerY + radius); y++) {
            for (int x = Math.max(0, centerX - radius); x <= Math.min(w - 1, centerX + radius); x++) {
                Tile t = Vars.world.tile(x, y);
                if (t == null || t.drop() != ore) continue;
                int dx = x - centerX;
                int dy = y - centerY;
                int dSq = dx * dx + dy * dy;
                if (dSq < bestDistSq) {
                    bestDistSq = dSq;
                    best = t;
                }
            }
        }
        return best;
    }

    /**
     * 8 邻接连通矿簇 BFS 收集（改写自 AutoDrill-Reworked- {@code Util.getConnectedTiles}，仅只读访问 Tile）。
     */
    private static Set<TilePos> collectConnectedOreClusterFromWorld(
        Tile seedTile,
        Item ore,
        int maxTiles,
        int width,
        int height
    ) {
        Set<TilePos> result = new TreeSet<>(POS_ORDER);
        Set<TilePos> visited = new HashSet<>();
        Deque<TilePos> queue = new ArrayDeque<>();

        TilePos start = new TilePos(seedTile.x, seedTile.y);
        visited.add(start);
        queue.addLast(start);

        while (!queue.isEmpty() && result.size() < maxTiles) {
            TilePos cur = queue.removeFirst();
            Tile t = Vars.world.tile(cur.x(), cur.y());
            if (t == null || t.drop() != ore) continue;
            if (t.block() != null && t.block().isStatic()) continue;

            result.add(cur);
            for (int dy = -1; dy <= 1; dy++) {
                for (int dx = -1; dx <= 1; dx++) {
                    if (dx == 0 && dy == 0) continue;
                    int nx = cur.x() + dx;
                    int ny = cur.y() + dy;
                    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                    TilePos next = new TilePos(nx, ny);
                    if (visited.add(next)) {
                        queue.addLast(next);
                    }
                }
            }
        }
        // 若种子被静态墙拦截导致空集，退回四邻接扫描检查避免异常
        if (result.isEmpty()) {
            for (int d = 0; d < 4; d++) {
                int nx = seedTile.x + DX4[d];
                int ny = seedTile.y + DY4[d];
                Tile nt = Vars.world.tile(nx, ny);
                if (nt != null && nt.drop() == ore && (nt.block() == null || !nt.block().isStatic())) {
                    result.add(new TilePos(nx, ny));
                }
            }
        }
        return result;
    }

    private static int[] computeBounds(Set<TilePos> tiles) {
        int minX = Integer.MAX_VALUE;
        int minY = Integer.MAX_VALUE;
        int maxX = Integer.MIN_VALUE;
        int maxY = Integer.MIN_VALUE;
        for (TilePos p : tiles) {
            minX = Math.min(minX, p.x());
            minY = Math.min(minY, p.y());
            maxX = Math.max(maxX, p.x());
            maxY = Math.max(maxY, p.y());
        }
        return new int[]{minX, minY, maxX, maxY};
    }

    private static int compareSitePos(SiteCandidate a, SiteCandidate b) {
        int c = Integer.compare(a.x(), b.x());
        return c != 0 ? c : Integer.compare(a.y(), b.y());
    }

    private static int compareFirstDrill(List<DrillPlacement> a, List<DrillPlacement> b) {
        if (a.isEmpty() && b.isEmpty()) return 0;
        if (a.isEmpty()) return 1;
        if (b.isEmpty()) return -1;
        DrillPlacement fa = a.get(0);
        DrillPlacement fb = b.get(0);
        int c = Integer.compare(fa.x(), fb.x());
        return c != 0 ? c : Integer.compare(fa.y(), fb.y());
    }

    // ==================== Arc Jval 序列化 Helper ====================

    /** 将完整评估结果序列化为 Arc {@link Jval} JSON 对象（无副作用，不包含 raw config）。 */
    public static Jval toJson(EvaluationResult result) {
        if (result == null) return Jval.NULL;
        Jval json = JsonUtil.obj();
        json.put("schemaVersion", SCHEMA_VERSION);
        json.put("readOnly", true);
        json.put("ore", result.ore());
        json.put("drill", result.drill());
        json.put("drillSize", result.drillSize());
        json.put("drillTier", result.drillTier());
        json.put("oreHardness", result.oreHardness());
        json.put("hardnessBlocked", result.hardnessBlocked());
        json.put("totalOreTiles", result.totalOreTiles());
        json.put("candidateCount", result.candidates().size());

        Jval candidates = JsonUtil.arr();
        for (LayoutCandidate candidate : result.candidates()) {
            candidates.add(toJson(candidate));
        }
        json.put("candidates", candidates);
        json.put("uncoveredReasonCounts", toReasonCountsJson(result.topLevelReasonCounts()));
        json.put("note", result.note() == null ? "" : result.note());
        return json;
    }

    /** 将单套候选方案序列化为 Arc {@link Jval} JSON 对象。 */
    public static Jval toJson(LayoutCandidate candidate) {
        if (candidate == null) return Jval.NULL;
        Jval json = JsonUtil.obj();
        json.put("id", candidate.id());
        json.put("strategy", candidate.strategy());
        json.put("description", candidate.description());
        json.put("drillCount", candidate.drills().size());
        json.put("coveredOreTiles", candidate.coveredOreTiles());
        json.put("totalOreTiles", candidate.totalOreTiles());
        json.put("coverageRatio", roundScale(candidate.coverageRatio(), 4));
        json.put("coveragePercent", roundScale(candidate.coverageRatio() * 100.0, 2));
        json.put("totalPerSecond", roundScale(candidate.totalPerSecond(), 4));
        json.put("compactness", roundScale(candidate.compactness(), 4));
        json.put("footprintTiles", candidate.footprintTiles());
        json.put("boundingArea", candidate.boundingArea());

        Jval drills = JsonUtil.arr();
        for (DrillPlacement d : candidate.drills()) {
            Jval item = JsonUtil.obj();
            item.put("x", d.x());
            item.put("y", d.y());
            item.put("block", d.block());
            item.put("size", d.size());
            item.put("coveredOreTiles", d.coveredOreTiles());
            item.put("newlyCoveredOreTiles", d.newlyCoveredOreTiles());
            item.put("perSecond", roundScale(d.perSecond(), 4));
            item.put("hardnessLimited", d.hardnessLimited());
            item.put("reservedOutput", d.reservedOutput() == null ? Jval.NULL : toPosJson(d.reservedOutput()));
            drills.add(item);
        }
        json.put("drills", drills);

        Jval reserved = JsonUtil.arr();
        for (TilePos pos : candidate.reservedOutputTiles()) {
            reserved.add(toPosJson(pos));
        }
        json.put("reservedOutputTiles", reserved);

        json.put("uncoveredReasonCounts", toReasonCountsJson(candidate.uncoveredReasonCounts()));
        json.put("uncoveredReasonsTotal", candidate.uncoveredReasonsTotal());
        json.put("uncoveredReasonsTruncated", candidate.uncoveredReasons().size() < candidate.uncoveredReasonsTotal());

        Jval reasons = JsonUtil.arr();
        for (UncoveredReason r : candidate.uncoveredReasons()) {
            Jval entry = JsonUtil.obj();
            entry.put("x", r.x());
            entry.put("y", r.y());
            entry.put("reason", r.reason());
            reasons.add(entry);
        }
        json.put("uncoveredReasons", reasons);
        return json;
    }

    private static Jval toPosJson(TilePos pos) {
        Jval obj = JsonUtil.obj();
        obj.put("x", pos.x());
        obj.put("y", pos.y());
        return obj;
    }

    private static Jval toReasonCountsJson(Map<String, Integer> counts) {
        Jval obj = JsonUtil.obj();
        if (counts != null) {
            Map<String, Integer> sorted = new TreeMap<>(counts);
            for (Map.Entry<String, Integer> e : sorted.entrySet()) {
                obj.put(e.getKey(), e.getValue());
            }
        }
        return obj;
    }

    private static double roundScale(double value, int scale) {
        if (!Double.isFinite(value)) return 0.0;
        double factor = Math.pow(10.0, scale);
        return Math.round(value * factor) / factor;
    }

    /** 将字符串安全规整为小写标识符（保留供外部构造方案筛选使用）。 */
    public static String normalizeStrategy(String raw) {
        if (raw == null) return "";
        return raw.trim().toLowerCase(Locale.ROOT);
    }
}

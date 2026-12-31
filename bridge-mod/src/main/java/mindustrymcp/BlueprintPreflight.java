package mindustrymcp;

import arc.math.geom.Point2;
import arc.struct.Seq;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.game.Rules;
import mindustry.game.Schematic;
import mindustry.game.Schematics;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.world.Block;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.storage.CoreBlock;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * 建筑与蓝图全项合法性预检器（纯只读，只算不建）。
 * <p>
 * 严格约束：
 * <ul>
 *   <li>严禁修改游戏世界状态、严禁消耗库存、严禁入队任何 {@code BuildPlan}；</li>
 *   <li>严禁读取、解析或输出蓝图 {@code raw config}；</li>
 *   <li>同时提供零 {@code Vars} 依赖的纯几何/重叠/倍率成本汇总静态方法与真实世界只读预检入口。</li>
 * </ul>
 * <p>
 * 与 {@code server-release.jar} 字节码对齐的引擎约定：
 * <ul>
 *   <li>占格偏移（对齐 {@code Build.validPlaceIgnoreUnits}）：{@code int offset = -(block.size - 1) / 2;}，
 *       闭区间足迹为 {@code [x + offset, x + offset + block.size - 1] × [y + offset, y + offset + block.size - 1]}；</li>
 *   <li>方块中心偏移（对齐 {@code Block} 构造）：{@code offset = ((size + 1) % 2) * tilesize / 2f}；</li>
 *   <li>材料倍率取整（对齐 {@code ConstructBuild.checkRequired} 与 {@code setConstruct}）：
 *       {@code checkRequired} 使用 {@code Math.round(rules.buildCostMultiplier * stack.amount)}，
 *       {@code setConstruct} 使用 {@code Mathf.round(stack.amount * rules.buildCostMultiplier)}，
 *       在常规非负建造成本范围内两者一致。</li>
 * </ul>
 */
public final class BlueprintPreflight {
    public static final int SCHEMA_VERSION = 1;
    public static final int DEFAULT_TILESIZE = 8;

    public static final String INPUT_MODE_EXPLICIT = "explicit";
    public static final String INPUT_MODE_SCHEMATIC = "schematic_base64";

    // 硬失败编码（会阻断 placementValid 与 allPlacementsValid）
    public static final String CODE_NOT_IN_GAME = "NOT_IN_GAME";
    public static final String CODE_INVALID_PARAMS = "INVALID_PARAMS";
    public static final String CODE_INVALID_TEAM = "INVALID_TEAM";
    public static final String CODE_INVALID_SCHEMATIC = "INVALID_SCHEMATIC";
    public static final String CODE_INVALID_ROTATION = "INVALID_ROTATION";
    public static final String CODE_UNKNOWN_BLOCK = "UNKNOWN_BLOCK";
    public static final String CODE_OUT_OF_BOUNDS = "OUT_OF_BOUNDS";
    public static final String CODE_BANNED_BLOCK = "BANNED_BLOCK";
    public static final String CODE_LOCKED_TECH = "LOCKED_TECH";
    public static final String CODE_INVALID_PLACE = "INVALID_PLACE";
    public static final String CODE_INTRA_BLUEPRINT_OVERLAP = "INTRA_BLUEPRINT_OVERLAP";

    // 风险提示编码（仅写入 warnings[]，绝不阻断 placementValid / allPlacementsValid）
    public static final String WARN_DROP_ZONE_RISK = "DROP_ZONE_RISK";

    // 成本校验跳过原因
    public static final String SKIP_INFINITE_RESOURCES = "infinite_resources";

    private BlueprintPreflight() {}

    /**
     * 不可变闭区间足迹矩形（单位：格）。
     */
    public record Footprint(int minX, int minY, int maxX, int maxY, int size, int offset) {
        /** 闭区间相交判定。 */
        public boolean intersects(Footprint other) {
            if (other == null) return false;
            return this.minX <= other.maxX
                && this.maxX >= other.minX
                && this.minY <= other.maxY
                && this.maxY >= other.minY;
        }

        boolean contains(int x, int y) {
            return x >= minX && x <= maxX && y >= minY && y <= maxY;
        }

        boolean inside(PlanningHandlers.Bounds bounds) {
            return bounds.contains(minX, minY) && bounds.contains(maxX, maxY);
        }

        /** 从足迹外某一相邻格送入的原生朝向，排除角接触、重叠和隔格。 */
        int inboundRotation(int x, int y) {
            if (y >= minY && y <= maxY) {
                if (x == minX - 1) return 0;
                if (x == maxX + 1) return 2;
            }
            if (x >= minX && x <= maxX) {
                if (y == minY - 1) return 1;
                if (y == maxY + 1) return 3;
            }
            return -1;
        }

        /** 判定整个闭区间足迹是否完全落在地图边界 [0, width-1] × [0, height-1] 内。 */
        public boolean isWithinBounds(int worldWidth, int worldHeight) {
            return worldWidth > 0
                && worldHeight > 0
                && minX >= 0
                && minY >= 0
                && maxX < worldWidth
                && maxY < worldHeight;
        }

        /** 计算足迹闭区间矩形到指定格点 (tx, ty) 的最短欧氏距离（单位：格）。 */
        public double distanceToTile(int tx, int ty) {
            int dx = 0;
            if (tx < minX) dx = minX - tx;
            else if (tx > maxX) dx = tx - maxX;

            int dy = 0;
            if (ty < minY) dy = minY - ty;
            else if (ty > maxY) dy = ty - maxY;

            return Math.hypot(dx, dy);
        }

        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("minX", minX);
            obj.put("minY", minY);
            obj.put("maxX", maxX);
            obj.put("maxY", maxY);
            obj.put("size", size);
            obj.put("offset", offset);
            return obj;
        }
    }

    /** 显式待建项输入（不包含 raw config）。 */
    public record PlacementInput(String blockName, int x, int y, int rotation) {}

    /** 组内占位重叠记录。 */
    public record OverlapPair(
        int firstIndex,
        int secondIndex,
        String firstBlock,
        String secondBlock,
        int overlapMinX,
        int overlapMinY,
        int overlapMaxX,
        int overlapMaxY
    ) {
        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("firstIndex", firstIndex);
            obj.put("secondIndex", secondIndex);
            obj.put("firstBlock", firstBlock == null ? "" : firstBlock);
            obj.put("secondBlock", secondBlock == null ? "" : secondBlock);
            obj.put("overlapMinX", overlapMinX);
            obj.put("overlapMinY", overlapMinY);
            obj.put("overlapMaxX", overlapMaxX);
            obj.put("overlapMaxY", overlapMaxY);
            return obj;
        }
    }

    /** 风险警告条目（仅用于建议，不作为硬失败门禁）。 */
    public record WarningEntry(
        String code,
        int itemIndex,
        String blockName,
        int x,
        int y,
        String message,
        Integer nearestSpawnX,
        Integer nearestSpawnY,
        Double nearestSpawnDistanceTiles,
        Double dropZoneRadiusTiles
    ) {
        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("code", code);
            obj.put("itemIndex", itemIndex);
            obj.put("blockName", blockName == null ? "" : blockName);
            obj.put("x", x);
            obj.put("y", y);
            obj.put("message", message == null ? "" : message);
            obj.put("nearestSpawnX", nearestSpawnX == null ? Jval.NULL : Jval.valueOf(nearestSpawnX));
            obj.put("nearestSpawnY", nearestSpawnY == null ? Jval.NULL : Jval.valueOf(nearestSpawnY));
            obj.put("nearestSpawnDistanceTiles", nearestSpawnDistanceTiles == null ? Jval.NULL : Jval.valueOf(nearestSpawnDistanceTiles));
            obj.put("dropZoneRadiusTiles", dropZoneRadiusTiles == null ? Jval.NULL : Jval.valueOf(dropZoneRadiusTiles));
            return obj;
        }
    }

    /** 单项材料数量。 */
    public record ItemCost(String item, int amount) {
        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("item", item);
            obj.put("amount", amount);
            return obj;
        }
    }

    /** 汇总材料与库存比对条目。 */
    public record CostEntry(String item, int required, int available, int deficit, boolean sufficient) {
        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("item", item);
            obj.put("required", required);
            obj.put("available", available);
            obj.put("deficit", deficit);
            obj.put("sufficient", sufficient);
            return obj;
        }
    }

    /** 汇总材料校验结果。 */
    public record CostSummary(
        float buildCostMultiplier,
        boolean infiniteResources,
        String costCheckSkipped,
        boolean materialsSufficient,
        Map<String, Integer> totalCost,
        Map<String, Integer> totalCostIncludingInvalid,
        List<CostEntry> items,
        List<CostEntry> missingItems,
        List<CostEntry> itemsIncludingInvalid
    ) {
        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("buildCostMultiplier", buildCostMultiplier);
            obj.put("infiniteResources", infiniteResources);
            obj.put("costCheckSkipped", costCheckSkipped == null ? Jval.NULL : Jval.valueOf(costCheckSkipped));
            obj.put("materialsSufficient", materialsSufficient);
            obj.put("totalCost", mapToJson(totalCost));
            obj.put("totalCostIncludingInvalid", mapToJson(totalCostIncludingInvalid));
            obj.put("items", costEntriesToJson(items));
            obj.put("missingItems", costEntriesToJson(missingItems));
            obj.put("itemsIncludingInvalid", costEntriesToJson(itemsIncludingInvalid));
            return obj;
        }
    }

    /** 单个待建项的预检结果。 */
    public record ItemResult(
        int index,
        String blockName,
        Integer blockSize,
        int sourceX,
        int sourceY,
        int sourceRotation,
        int x,
        int y,
        int rotation,
        Footprint footprint,
        boolean placementValid,
        boolean banned,
        boolean techUnlocked,
        boolean placeValidVanilla,
        boolean intraBlueprintOverlap,
        List<Integer> overlappingIndices,
        List<String> failureCodes,
        List<WarningEntry> warnings,
        List<ItemCost> cost,
        List<String> messages
    ) {
        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("index", index);
            obj.put("blockName", blockName == null ? "" : blockName);
            obj.put("blockSize", blockSize == null ? Jval.NULL : Jval.valueOf(blockSize));
            obj.put("sourceX", sourceX);
            obj.put("sourceY", sourceY);
            obj.put("sourceRotation", sourceRotation);
            obj.put("x", x);
            obj.put("y", y);
            obj.put("rotation", rotation);
            obj.put("footprint", footprint == null ? Jval.NULL : footprint.toJson());
            obj.put("placementValid", placementValid);
            obj.put("banned", banned);
            obj.put("techUnlocked", techUnlocked);
            obj.put("placeValidVanilla", placeValidVanilla);
            obj.put("intraBlueprintOverlap", intraBlueprintOverlap);
            obj.put("overlappingIndices", intListToJson(overlappingIndices));
            obj.put("failureCodes", stringListToJson(failureCodes));
            obj.put("warnings", warningsToJson(warnings));
            Jval costArr = JsonUtil.arr();
            for (ItemCost c : cost) costArr.add(c.toJson());
            obj.put("cost", costArr);
            obj.put("messages", stringListToJson(messages));
            return obj;
        }
    }

    /** 完整预检结果信封。 */
    public record PreflightResult(
        boolean ok,
        String inputMode,
        String schematicName,
        Integer anchorX,
        Integer anchorY,
        Integer schematicRotation,
        String team,
        boolean ignoreUnits,
        String unitCheckNote,
        int worldWidth,
        int worldHeight,
        int itemCount,
        int validPlacementCount,
        int invalidPlacementCount,
        boolean allPlacementsValid,
        boolean materialsSufficient,
        boolean allValid,
        boolean hasOverlap,
        List<OverlapPair> overlaps,
        List<WarningEntry> warnings,
        List<String> failureCodes,
        CostSummary costSummary,
        List<ItemResult> items,
        String errorCode,
        String errorMessage
    ) {
        public Jval toJson() {
            Jval obj = JsonUtil.obj();
            obj.put("schemaVersion", SCHEMA_VERSION);
            obj.put("dryRun", true);
            obj.put("modifiesWorld", false);
            obj.put("ok", ok);
            obj.put("inputMode", inputMode == null ? "" : inputMode);
            obj.put("schematicName", schematicName == null ? Jval.NULL : Jval.valueOf(schematicName));
            obj.put("anchorX", anchorX == null ? Jval.NULL : Jval.valueOf(anchorX));
            obj.put("anchorY", anchorY == null ? Jval.NULL : Jval.valueOf(anchorY));
            obj.put("schematicRotation", schematicRotation == null ? Jval.NULL : Jval.valueOf(schematicRotation));
            obj.put("team", team == null ? Jval.NULL : Jval.valueOf(team));
            obj.put("ignoreUnits", ignoreUnits);
            obj.put("unitCheckNote", unitCheckNote == null ? "" : unitCheckNote);
            obj.put("worldWidth", worldWidth);
            obj.put("worldHeight", worldHeight);
            obj.put("itemCount", itemCount);
            obj.put("validPlacementCount", validPlacementCount);
            obj.put("invalidPlacementCount", invalidPlacementCount);
            obj.put("allPlacementsValid", allPlacementsValid);
            obj.put("materialsSufficient", materialsSufficient);
            obj.put("allValid", allValid);
            obj.put("hasOverlap", hasOverlap);
            obj.put("overlaps", overlapsToJson(overlaps));
            obj.put("warnings", warningsToJson(warnings));
            obj.put("failureCodes", stringListToJson(failureCodes));
            obj.put("costCheckSkipped", costSummary != null && costSummary.costCheckSkipped() != null
                ? Jval.valueOf(costSummary.costCheckSkipped())
                : Jval.NULL);
            obj.put("totalCost", costSummary == null ? JsonUtil.obj() : mapToJson(costSummary.totalCost()));
            obj.put("totalCostIncludingInvalid", costSummary == null ? JsonUtil.obj() : mapToJson(costSummary.totalCostIncludingInvalid()));
            obj.put("cost", costSummary == null ? Jval.NULL : costSummary.toJson());
            Jval itemsArr = JsonUtil.arr();
            for (ItemResult item : items) itemsArr.add(item.toJson());
            obj.put("items", itemsArr);
            if (errorCode != null) {
                Jval err = JsonUtil.obj();
                err.put("code", errorCode);
                err.put("message", errorMessage == null ? "" : errorMessage);
                obj.put("error", err);
            } else {
                obj.put("error", Jval.NULL);
            }
            return obj;
        }
    }

    // =========================================================================
    // 纯静态几何 / 重叠 / 旋转 / 材料倍率方法（零 Vars 依赖，可离线单测）
    // =========================================================================

    /**
     * 计算方块中心到足迹左下角的偏移量（对齐 {@code Build.validPlaceIgnoreUnits} 字节码）：
     * {@code -(blockSize - 1) / 2}（Java 整数截断）。
     */
    public static int footprintOffset(int blockSize) {
        if (blockSize <= 0) {
            throw new IllegalArgumentException("blockSize 必须大于 0，实际: " + blockSize);
        }
        return -(blockSize - 1) / 2;
    }

    /** 计算指定方块中心格 (x, y) 与尺寸的闭区间足迹矩形。 */
    public static Footprint computeFootprint(int x, int y, int blockSize) {
        int offset = footprintOffset(blockSize);
        int minX = x + offset;
        int minY = y + offset;
        int maxX = minX + blockSize - 1;
        int maxY = minY + blockSize - 1;
        return new Footprint(minX, minY, maxX, maxY, blockSize, offset);
    }

    /** 判定两个闭区间足迹是否相交。 */
    public static boolean footprintsOverlap(Footprint a, Footprint b) {
        return a != null && b != null && a.intersects(b);
    }

    /** 全量扫描组内所有已知足迹的闭区间重叠对（不遇错提前停止）。 */
    public static List<OverlapPair> findOverlaps(List<String> blockNames, List<Footprint> footprints) {
        if (footprints == null || footprints.size() < 2) {
            return List.of();
        }
        List<OverlapPair> pairs = new ArrayList<>();
        int n = footprints.size();
        for (int i = 0; i < n; i++) {
            Footprint a = footprints.get(i);
            if (a == null) continue;
            for (int j = i + 1; j < n; j++) {
                Footprint b = footprints.get(j);
                if (b == null) continue;
                if (!a.intersects(b)) continue;
                int overlapMinX = Math.max(a.minX(), b.minX());
                int overlapMinY = Math.max(a.minY(), b.minY());
                int overlapMaxX = Math.min(a.maxX(), b.maxX());
                int overlapMaxY = Math.min(a.maxY(), b.maxY());
                String firstBlock = (blockNames != null && i < blockNames.size()) ? blockNames.get(i) : "";
                String secondBlock = (blockNames != null && j < blockNames.size()) ? blockNames.get(j) : "";
                pairs.add(new OverlapPair(i, j, firstBlock, secondBlock, overlapMinX, overlapMinY, overlapMaxX, overlapMaxY));
            }
        }
        return List.copyOf(pairs);
    }

    /** 将世界单位的 {@code Rules.dropZoneRadius} 换算为格单位半径。 */
    public static double dropZoneRadiusTiles(float dropZoneRadiusWorld, int tilesize) {
        if (dropZoneRadiusWorld <= 0f || Float.isNaN(dropZoneRadiusWorld) || Float.isInfinite(dropZoneRadiusWorld)) {
            return 0.0;
        }
        return dropZoneRadiusWorld / (double) Math.max(1, tilesize);
    }

    /**
     * 按 {@code ConstructBuild.checkRequired} 倍率公式计算单项材料缩放后整数成本。
     * 注：{@code ConstructBuild.checkRequired} 使用 {@code Math.round(buildCostMultiplier * amount)}。
     */
    public static int scaledAmount(int baseAmount, float buildCostMultiplier) {
        if (baseAmount <= 0 || buildCostMultiplier <= 0f || Float.isNaN(buildCostMultiplier)) {
            return 0;
        }
        if (!Float.isFinite(buildCostMultiplier)) {
            throw new IllegalArgumentException("buildCostMultiplier 必须为有限值，实际: " + buildCostMultiplier);
        }
        return Math.max(0, Math.round((float) baseAmount * buildCostMultiplier));
    }

    /**
     * 汇总缩放后的材料成本。
     * 逐项先按倍率四舍五入再累加，与 Mindustry 引擎逐个 {@code ConstructBuild} 扣料行为一致。
     *
     * @param includeInvalid {@code false} 时仅汇总 {@code validFlags.get(i) == true} 的合法项；{@code true} 时汇总全部项
     */
    public static Map<String, Integer> aggregateScaledCosts(
        List<Map<String, Integer>> perItemBaseCosts,
        List<Boolean> validFlags,
        float buildCostMultiplier,
        boolean includeInvalid
    ) {
        Map<String, Integer> totals = new TreeMap<>();
        if (perItemBaseCosts == null || perItemBaseCosts.isEmpty()) {
            return totals;
        }
        for (int i = 0; i < perItemBaseCosts.size(); i++) {
            boolean isValid = validFlags != null && i < validFlags.size() && Boolean.TRUE.equals(validFlags.get(i));
            if (!includeInvalid && !isValid) continue;
            Map<String, Integer> itemCost = perItemBaseCosts.get(i);
            if (itemCost == null || itemCost.isEmpty()) continue;
            for (Map.Entry<String, Integer> e : itemCost.entrySet()) {
                String item = e.getKey();
                Integer raw = e.getValue();
                if (item == null || item.isEmpty() || raw == null || raw <= 0) continue;
                int scaled = scaledAmount(raw, buildCostMultiplier);
                if (scaled <= 0) continue;
                totals.merge(item, scaled, Integer::sum);
            }
        }
        return totals;
    }

    /**
     * 纯静态汇总材料校验。
     * 当 {@code infiniteResources == true} 时，标记 {@code costCheckSkipped="infinite_resources"} 且 {@code materialsSufficient=true}。
     */
    public static CostSummary evaluateCosts(
        List<Map<String, Integer>> perItemBaseCosts,
        List<Boolean> validFlags,
        Map<String, Integer> availableItems,
        float buildCostMultiplier,
        boolean infiniteResources
    ) {
        Map<String, Integer> totalValid = aggregateScaledCosts(perItemBaseCosts, validFlags, buildCostMultiplier, false);
        Map<String, Integer> totalAll = aggregateScaledCosts(perItemBaseCosts, validFlags, buildCostMultiplier, true);

        Map<String, Integer> safeAvailable = availableItems == null ? Map.of() : availableItems;
        List<CostEntry> items = new ArrayList<>();
        List<CostEntry> missing = new ArrayList<>();
        boolean sufficient = true;

        for (Map.Entry<String, Integer> e : totalValid.entrySet()) {
            String item = e.getKey();
            int required = e.getValue();
            int available = Math.max(0, safeAvailable.getOrDefault(item, 0));
            if (infiniteResources) {
                items.add(new CostEntry(item, required, available, 0, true));
            } else {
                int deficit = Math.max(0, required - available);
                boolean ok = deficit == 0;
                CostEntry entry = new CostEntry(item, required, available, deficit, ok);
                items.add(entry);
                if (!ok) {
                    missing.add(entry);
                    sufficient = false;
                }
            }
        }

        List<CostEntry> itemsAll = new ArrayList<>();
        for (Map.Entry<String, Integer> e : totalAll.entrySet()) {
            String item = e.getKey();
            int required = e.getValue();
            int available = Math.max(0, safeAvailable.getOrDefault(item, 0));
            if (infiniteResources) {
                itemsAll.add(new CostEntry(item, required, available, 0, true));
            } else {
                int deficit = Math.max(0, required - available);
                itemsAll.add(new CostEntry(item, required, available, deficit, deficit == 0));
            }
        }

        return new CostSummary(
            buildCostMultiplier,
            infiniteResources,
            infiniteResources ? SKIP_INFINITE_RESOURCES : null,
            infiniteResources || sufficient,
            Map.copyOf(new TreeMap<>(totalValid)),
            Map.copyOf(new TreeMap<>(totalAll)),
            List.copyOf(items),
            List.copyOf(missing),
            List.copyOf(itemsAll)
        );
    }

    /**
     * 按原版 {@code Schematics.rotate(Schematic, int)} 逆时针规则做无副作用单格坐标与朝向旋转。
     * <p>
     * 严禁依赖 {@code Schematics.tmpSchem} 共享可变状态；每步围绕 {@code (width / 2, height / 2)}
     * 并结合 {@code block.offset = ((blockSize + 1) % 2) * tilesize / 2f} 逆时针旋转 90° 后交换宽高。
     *
     * @return {@code int[]{transformedRelX, transformedRelY, transformedRotation}}
     */
    public static int[] rotateSchematicTile(
        int relX,
        int relY,
        int schemWidth,
        int schemHeight,
        int blockSize,
        int stileRotation,
        int overallRotation
    ) {
        if (overallRotation < 0 || overallRotation > 3) {
            throw new IllegalArgumentException("蓝图整体旋转 overallRotation 必须为 0..3，实际: " + overallRotation);
        }
        int curX = relX;
        int curY = relY;
        int curRot = Math.floorMod(stileRotation, 4);
        int curW = schemWidth;
        int curH = schemHeight;
        float blockOffset = ((Math.max(1, blockSize) + 1) % 2) * (DEFAULT_TILESIZE / 2f);

        for (int step = 0; step < overallRotation; step++) {
            int cx = curW / 2;
            int cy = curH / 2;
            float dx = (curX - cx) * DEFAULT_TILESIZE + blockOffset;
            float dy = (curY - cy) * DEFAULT_TILESIZE + blockOffset;
            // 逆时针 90°：(dx, dy) -> (-dy, dx)
            float rdx = -dy;
            float rdy = dx;
            curX = Math.round((rdx - blockOffset) / DEFAULT_TILESIZE) + cx;
            curY = Math.round((rdy - blockOffset) / DEFAULT_TILESIZE) + cy;
            curRot = Math.floorMod(curRot + 1, 4);
            int nextW = curH;
            curH = curW;
            curW = nextW;
        }
        return new int[]{curX, curY, curRot};
    }

    // =========================================================================
    // 真实世界只读预检入口（严禁修改世界或入队 BuildPlan）
    // =========================================================================

    /**
     * JSON 参数统一入口（供后续 MCP/Bridge 接线波次复用，本身不修改世界）。
     * <ul>
     *   <li>若传入非空 {@code base64}：走 Base64 蓝图预检入口（锚点优先读 {@code anchorX/anchorY}，兼容 {@code x/y}；可选 {@code rotation} 默认 0）；</li>
     *   <li>否则读取 {@code placements} 数组（每项 {@code blockName} 或 {@code block}、{@code x}、{@code y}、可选 {@code rotation} 默认 0）。</li>
     * </ul>
     */
    public static Jval checkFromParams(Jval params) {
        if (params == null || !params.isObject()) {
            return errorResult(INPUT_MODE_EXPLICIT, CODE_INVALID_PARAMS, "缺少有效的 JSON 参数对象。", null, false, null, null, null).toJson();
        }
        boolean ignoreUnits = JsonUtil.getBool(params, "ignoreUnits", false);
        String teamName = JsonUtil.getString(params, "team", "");
        String base64 = JsonUtil.getString(params, "base64", "");

        if (Vars.state == null || Vars.state.isMenu() || Vars.world == null) {
            String mode = base64.isBlank() ? INPUT_MODE_EXPLICIT : INPUT_MODE_SCHEMATIC;
            return errorResult(mode, CODE_NOT_IN_GAME, "当前未处于对局中，无法执行预检。", null, ignoreUnits, null, null, null).toJson();
        }

        Team team;
        try {
            team = resolveTeam(teamName);
        } catch (IllegalArgumentException e) {
            String mode = base64.isBlank() ? INPUT_MODE_EXPLICIT : INPUT_MODE_SCHEMATIC;
            return errorResult(mode, CODE_INVALID_TEAM, e.getMessage(), null, ignoreUnits, null, null, null).toJson();
        }

        if (!base64.isBlank()) {
            int anchorX = params.has("anchorX") ? JsonUtil.getInt(params, "anchorX", 0) : JsonUtil.getInt(params, "x", 0);
            int anchorY = params.has("anchorY") ? JsonUtil.getInt(params, "anchorY", 0) : JsonUtil.getInt(params, "y", 0);
            int rotation = JsonUtil.getInt(params, "rotation", 0);
            return checkSchematicBase64(base64, anchorX, anchorY, rotation, team, ignoreUnits).toJson();
        }

        if (!params.has("placements") || !params.get("placements").isArray()) {
            return errorResult(
                INPUT_MODE_EXPLICIT,
                CODE_INVALID_PARAMS,
                "请提供 base64 蓝图字符串或 placements 待建项数组。",
                team.name,
                ignoreUnits,
                null,
                null,
                null
            ).toJson();
        }

        List<PlacementInput> inputs = new ArrayList<>();
        for (Jval elem : params.get("placements").asArray()) {
            if (elem == null || !elem.isObject()) {
                inputs.add(new PlacementInput("", 0, 0, 0));
                continue;
            }
            String blockName = elem.has("blockName")
                ? JsonUtil.getString(elem, "blockName", "")
                : JsonUtil.getString(elem, "block", "");
            int x = JsonUtil.getInt(elem, "x", 0);
            int y = JsonUtil.getInt(elem, "y", 0);
            int rot = JsonUtil.getInt(elem, "rotation", 0);
            inputs.add(new PlacementInput(blockName, x, y, rot));
        }
        return checkPlacements(inputs, team, ignoreUnits).toJson();
    }

    /** 入口 1：对显式待建项列表执行全项合法性预检（只算不建）。 */
    public static PreflightResult checkPlacements(List<PlacementInput> inputs, Team team, boolean ignoreUnits) {
        if (Vars.state == null || Vars.state.isMenu() || Vars.world == null) {
            return errorResult(INPUT_MODE_EXPLICIT, CODE_NOT_IN_GAME, "当前未处于对局中，无法执行预检。", null, ignoreUnits, null, null, null);
        }
        Team effectiveTeam = team == null ? Vars.state.rules.defaultTeam : team;
        if (inputs == null || inputs.isEmpty()) {
            return errorResult(
                INPUT_MODE_EXPLICIT,
                CODE_INVALID_PARAMS,
                "待建项列表 placements 不能为空。",
                effectiveTeam.name,
                ignoreUnits,
                null,
                null,
                null
            );
        }

        List<ResolvedCandidate> candidates = new ArrayList<>(inputs.size());
        for (int i = 0; i < inputs.size(); i++) {
            PlacementInput in = inputs.get(i);
            if (in == null) {
                candidates.add(new ResolvedCandidate(i, "", null, 0, 0, 0, 0, 0, 0));
                continue;
            }
            String name = in.blockName() == null ? "" : in.blockName().trim();
            Block block = lookupBlock(name);
            candidates.add(new ResolvedCandidate(i, name, block, in.x(), in.y(), in.rotation(), in.x(), in.y(), in.rotation()));
        }
        return evaluateCandidates(INPUT_MODE_EXPLICIT, null, null, null, null, candidates, effectiveTeam, ignoreUnits);
    }

    /** 以世界格索引整组最终占地（含复用及核心）。重复格在展开成两两冲突列表前即整组拒绝。 */
    static <T> void indexMiningFootprint(Map<Integer, T> occupancy, T owner, Footprint fp, PlanningHandlers.Bounds bounds) {
        if (!fp.inside(bounds)) throw new BridgeDispatcher.BridgeException("OUTSIDE_SNAPSHOT", "设施足迹越界");
        for (int x = fp.minX(); x <= fp.maxX(); x++) {
            for (int y = fp.minY(); y <= fp.maxY(); y++) {
                if (occupancy.putIfAbsent(Point2.pack(x, y), owner) != null) {
                    throw new BridgeDispatcher.BridgeException(CODE_INTRA_BLUEPRINT_OVERLAP, "整组重复占地 " + x + "," + y);
                }
            }
        }
    }

    /** 原生可替换不代表允许拆改。工业新建还须保护既有实体、待建队列及整组的建造上限。 */
    static PreflightResult checkIndustrialPlacements(List<PlacementInput> inputs, Team team,
                                                      PlanningHandlers.Bounds bounds, Set<Integer> reserved, Map<Block, Integer> queued,
                                                      Set<String> reasons) {
        Map<Block, Integer> counts = new LinkedHashMap<>();
        Map<String, Long> totals = new TreeMap<>();
        for (PlacementInput in : inputs) {
            Block block = lookupBlock(in.blockName());
            if (block == null) {
                reasons.add(CODE_UNKNOWN_BLOCK);
                continue;
            }
            Footprint fp = computeFootprint(in.x(), in.y(), block.size);
            if (!fp.inside(bounds)) {
                reasons.add("OUTSIDE_SNAPSHOT");
                continue;
            }
            for (int x = fp.minX(); x <= fp.maxX(); x++) {
                for (int y = fp.minY(); y <= fp.maxY(); y++) {
                    Tile tile = Vars.world.tile(x, y);
                    if (reserved.contains(Point2.pack(x, y))) reasons.add("BUILD_QUEUE_CONFLICT");
                    if (tile == null || tile.build != null || tile.block() != Blocks.air) reasons.add("SPATIAL_CONFLICT");
                }
            }
            int limit = Vars.state.rules.blockLimits.get(block, 0);
            if (limit > 0 && (long)team.data().getCount(block) + queued.getOrDefault(block, 0)
                + counts.merge(block, 1, Integer::sum) > limit) {
                reasons.add("BLOCK_LIMIT_EXCEEDED");
            }
            // 原有通用接口按 int 汇总。超大倍率必须在工业门禁前显式拦截，不能让溢出变成零成本。
            for (ItemStack cost : block.requirements) {
                long amount = scaledAmount(cost.amount, Vars.state.rules.buildCostMultiplier);
                if (totals.merge(cost.item.name, amount, Long::sum) >= Integer.MAX_VALUE) reasons.add("COST_OVERFLOW");
            }
        }
        PreflightResult result = checkPlacements(inputs, team, false);
        if (!result.ok() || !result.allPlacementsValid()) reasons.add("INVALID_PLACEMENT");
        if (!result.materialsSufficient()) reasons.add("INSUFFICIENT_RESOURCES");
        if (result.costSummary() == null || result.costSummary().costCheckSkipped() != null) reasons.add("COST_UNKNOWN");
        reasons.addAll(result.failureCodes());
        return result;
    }

    /**
     * 入口 2：对 Base64 蓝图 + 锚点 (anchorX, anchorY) + 整体旋转 0..3 执行全项合法性预检（只算不建）。
     * 严禁读取或输出任何 {@code Schematic.Stile.config}。
     */
    public static PreflightResult checkSchematicBase64(
        String base64,
        int anchorX,
        int anchorY,
        int rotation,
        Team team,
        boolean ignoreUnits
    ) {
        if (Vars.state == null || Vars.state.isMenu() || Vars.world == null) {
            return errorResult(INPUT_MODE_SCHEMATIC, CODE_NOT_IN_GAME, "当前未处于对局中，无法执行预检。", null, ignoreUnits, anchorX, anchorY, rotation);
        }
        Team effectiveTeam = team == null ? Vars.state.rules.defaultTeam : team;
        if (rotation < 0 || rotation > 3) {
            return errorResult(
                INPUT_MODE_SCHEMATIC,
                CODE_INVALID_ROTATION,
                "蓝图整体旋转 rotation 必须为 0..3，实际: " + rotation,
                effectiveTeam.name,
                ignoreUnits,
                anchorX,
                anchorY,
                rotation
            );
        }
        if (base64 == null || base64.isBlank()) {
            return errorResult(
                INPUT_MODE_SCHEMATIC,
                CODE_INVALID_SCHEMATIC,
                "Base64 蓝图字符串为空。",
                effectiveTeam.name,
                ignoreUnits,
                anchorX,
                anchorY,
                rotation
            );
        }

        Schematic schem;
        try {
            schem = Schematics.readBase64(base64.trim());
        } catch (Throwable t) {
            String msg = t.getMessage() == null || t.getMessage().isBlank() ? t.getClass().getSimpleName() : t.getMessage();
            return errorResult(
                INPUT_MODE_SCHEMATIC,
                CODE_INVALID_SCHEMATIC,
                "解析 Base64 蓝图失败: " + msg,
                effectiveTeam.name,
                ignoreUnits,
                anchorX,
                anchorY,
                rotation
            );
        }
        if (schem == null || schem.tiles == null) {
            return errorResult(
                INPUT_MODE_SCHEMATIC,
                CODE_INVALID_SCHEMATIC,
                "解析结果不包含有效蓝图瓦片数据。",
                effectiveTeam.name,
                ignoreUnits,
                anchorX,
                anchorY,
                rotation
            );
        }

        List<ResolvedCandidate> candidates = new ArrayList<>(schem.tiles.size);
        for (int i = 0; i < schem.tiles.size; i++) {
            Schematic.Stile st = schem.tiles.get(i);
            // 严禁接触或序列化 st.config（禁止 raw config）
            if (st == null || st.block == null) {
                int sx = st == null ? 0 : st.x;
                int sy = st == null ? 0 : st.y;
                int srot = st == null ? 0 : st.rotation;
                candidates.add(new ResolvedCandidate(i, "", null, sx, sy, srot, anchorX + sx, anchorY + sy, srot));
                continue;
            }
            int[] transformed = rotateSchematicTile(
                st.x,
                st.y,
                schem.width,
                schem.height,
                st.block.size,
                st.rotation,
                rotation
            );
            int tx = anchorX + transformed[0];
            int ty = anchorY + transformed[1];
            int trot = transformed[2];
            candidates.add(new ResolvedCandidate(i, st.block.name, st.block, st.x, st.y, st.rotation, tx, ty, trot));
        }

        return evaluateCandidates(
            INPUT_MODE_SCHEMATIC,
            schem.name(),
            anchorX,
            anchorY,
            rotation,
            candidates,
            effectiveTeam,
            ignoreUnits
        );
    }

    // =========================================================================
    // 内部全量评估流程
    // =========================================================================

    private record ResolvedCandidate(
        int index,
        String blockName,
        Block block,
        int sourceX,
        int sourceY,
        int sourceRotation,
        int x,
        int y,
        int rotation
    ) {}

    private static PreflightResult evaluateCandidates(
        String inputMode,
        String schematicName,
        Integer anchorX,
        Integer anchorY,
        Integer schematicRotation,
        List<ResolvedCandidate> candidates,
        Team team,
        boolean ignoreUnits
    ) {
        Rules rules = Vars.state.rules;
        int worldWidth = Vars.world.width();
        int worldHeight = Vars.world.height();
        int tilesize = Math.max(1, Vars.tilesize);
        float buildCostMultiplier = rules == null ? 1f : rules.buildCostMultiplier;
        boolean infiniteResources = rules != null && rules.isInfiniteResources(team);
        double dropZoneRadius = dropZoneRadiusTiles(rules == null ? 0f : rules.dropZoneRadius, tilesize);
        Seq<Tile> spawns = (Vars.spawner != null) ? Vars.spawner.getSpawns() : null;
        boolean isCampaign = Vars.state.isCampaign();

        String unitCheckNote = ignoreUnits
            ? "已启用 ignoreUnits=true，调用 Build.validPlaceIgnoreUnits，跳过动态单位占位校验。"
            : "默认 ignoreUnits=false，调用 Build.validPlace，结果受当前动态单位占位影响。";

        // 第一遍：计算足迹并执行全部组内占位重叠扫描
        int n = candidates.size();
        List<String> blockNames = new ArrayList<>(n);
        List<Footprint> footprints = new ArrayList<>(n);
        for (ResolvedCandidate c : candidates) {
            blockNames.add(c.block() != null ? c.block().name : c.blockName());
            if (c.block() != null && c.block() != Blocks.air && c.block().size > 0) {
                footprints.add(computeFootprint(c.x(), c.y(), c.block().size));
            } else {
                footprints.add(null);
            }
        }

        List<OverlapPair> overlaps = findOverlaps(blockNames, footprints);
        List<Set<Integer>> overlapMap = new ArrayList<>(n);
        for (int i = 0; i < n; i++) overlapMap.add(new LinkedHashSet<>());
        for (OverlapPair pair : overlaps) {
            overlapMap.get(pair.firstIndex()).add(pair.secondIndex());
            overlapMap.get(pair.secondIndex()).add(pair.firstIndex());
        }

        // 第二遍：逐项全量检查（绝不遇错跳过剩余项）
        List<ItemResult> itemResults = new ArrayList<>(n);
        List<WarningEntry> allWarnings = new ArrayList<>();
        Set<String> allFailureCodes = new LinkedHashSet<>();
        List<Map<String, Integer>> perItemBaseCosts = new ArrayList<>(n);
        List<Boolean> validFlags = new ArrayList<>(n);
        int validCount = 0;
        int invalidCount = 0;

        for (int i = 0; i < n; i++) {
            ResolvedCandidate c = candidates.get(i);
            Block block = c.block();
            Footprint fp = footprints.get(i);
            List<String> itemFailures = new ArrayList<>();
            List<WarningEntry> itemWarnings = new ArrayList<>();
            List<String> messages = new ArrayList<>();
            Map<String, Integer> baseCost = new TreeMap<>();
            List<ItemCost> scaledCostList = new ArrayList<>();

            boolean blockKnown = block != null && block != Blocks.air;
            boolean rotationValid = c.rotation() >= 0 && c.rotation() <= 3;
            boolean inBounds = false;
            boolean banned = false;
            boolean techUnlocked = true;
            boolean placeValidVanilla = false;

            if (!blockKnown) {
                itemFailures.add(CODE_UNKNOWN_BLOCK);
                messages.add(block == Blocks.air
                    ? "方块 air 不可作为待建建筑。"
                    : "未找到方块: " + c.blockName());
            } else {
                // 提取单件材料（同时保留基础值用于汇总与倍率后值用于单项展示）
                if (block.requirements != null) {
                    for (ItemStack st : block.requirements) {
                        if (st == null || st.item == null || st.amount <= 0) continue;
                        baseCost.merge(st.item.name, st.amount, Integer::sum);
                    }
                }
                for (Map.Entry<String, Integer> e : baseCost.entrySet()) {
                    int scaled = scaledAmount(e.getValue(), buildCostMultiplier);
                    if (scaled > 0) {
                        scaledCostList.add(new ItemCost(e.getKey(), scaled));
                    }
                }

                // 边界校验（同时校验中心格与完整闭区间足迹）
                Tile centerTile = Vars.world.tile(c.x(), c.y());
                inBounds = centerTile != null && fp != null && fp.isWithinBounds(worldWidth, worldHeight);
                if (!inBounds) {
                    itemFailures.add(CODE_OUT_OF_BOUNDS);
                    messages.add("足迹越出地图边界 (" + worldWidth + "x" + worldHeight + ")。");
                }

                // 旋转合法性
                if (!rotationValid) {
                    itemFailures.add(CODE_INVALID_ROTATION);
                    messages.add("方块旋转值必须为 0..3，实际: " + c.rotation());
                }

                // 规则禁建校验
                banned = rules != null && rules.isBanned(block);
                if (banned) {
                    itemFailures.add(CODE_BANNED_BLOCK);
                    messages.add("当前地图规则禁用方块: " + block.name);
                }

                // 科技树解锁校验（对齐 CommandAndSaveHandlers.java）
                techUnlocked = !isCampaign || block.unlockedNow();
                if (!techUnlocked) {
                    itemFailures.add(CODE_LOCKED_TECH);
                    messages.add("战役模式下科技尚未解锁: " + block.name);
                }

                // 原版 Build.validPlace / Build.validPlaceIgnoreUnits 硬校验
                if (inBounds && rotationValid) {
                    placeValidVanilla = ignoreUnits
                        ? Build.validPlaceIgnoreUnits(block, team, c.x(), c.y(), c.rotation(), true, true)
                        : Build.validPlace(block, team, c.x(), c.y(), c.rotation());
                    if (!placeValidVanilla) {
                        itemFailures.add(CODE_INVALID_PLACE);
                        messages.add(ignoreUnits
                            ? "Build.validPlaceIgnoreUnits 返回不可放置。"
                            : "Build.validPlace 返回不可放置（可能受地形、既有建筑、核心保护或当前动态单位占位影响）。");
                    }
                }

                // 刷怪点邻近风险提示（仅写入 warnings[]，绝不阻断 placementValid / allPlacementsValid）
                if (dropZoneRadius > 0.0 && spawns != null && spawns.size > 0 && fp != null) {
                    Tile nearestSpawn = null;
                    double minDist = Double.POSITIVE_INFINITY;
                    for (Tile sp : spawns) {
                        if (sp == null) continue;
                        double d = fp.distanceToTile(sp.x, sp.y);
                        if (d < minDist) {
                            minDist = d;
                            nearestSpawn = sp;
                        }
                    }
                    if (nearestSpawn != null && minDist <= dropZoneRadius) {
                        String warnMsg = String.format(
                            Locale.ROOT,
                            "建筑位于刷怪点 (%d, %d) 风险半径 %.2f 格内（最近距离 %.2f 格），仅作风险提示。",
                            (int) nearestSpawn.x,
                            (int) nearestSpawn.y,
                            dropZoneRadius,
                            minDist
                        );
                        WarningEntry warn = new WarningEntry(
                            WARN_DROP_ZONE_RISK,
                            i,
                            block.name,
                            c.x(),
                            c.y(),
                            warnMsg,
                            (int) nearestSpawn.x,
                            (int) nearestSpawn.y,
                            round2(minDist),
                            round2(dropZoneRadius)
                        );
                        itemWarnings.add(warn);
                        allWarnings.add(warn);
                    }
                }
            }

            // 组内占位重叠检查
            List<Integer> overlappingIndices = List.copyOf(overlapMap.get(i));
            boolean hasItemOverlap = !overlappingIndices.isEmpty();
            if (hasItemOverlap) {
                itemFailures.add(CODE_INTRA_BLUEPRINT_OVERLAP);
                messages.add("与组内其他待建项足迹重叠，索引: " + overlappingIndices);
            }

            boolean placementValid = itemFailures.isEmpty();
            if (placementValid) {
                validCount++;
            } else {
                invalidCount++;
                allFailureCodes.addAll(itemFailures);
            }

            perItemBaseCosts.add(baseCost);
            validFlags.add(placementValid);
            itemResults.add(new ItemResult(
                i,
                blockKnown ? block.name : c.blockName(),
                blockKnown ? block.size : null,
                c.sourceX(),
                c.sourceY(),
                c.sourceRotation(),
                c.x(),
                c.y(),
                c.rotation(),
                fp,
                placementValid,
                banned,
                techUnlocked,
                placeValidVanilla,
                hasItemOverlap,
                overlappingIndices,
                List.copyOf(itemFailures),
                List.copyOf(itemWarnings),
                List.copyOf(scaledCostList),
                List.copyOf(messages)
            ));
        }

        // 只读读取核心库存
        Map<String, Integer> availableItems = readCoreInventory(team);
        CostSummary costSummary = evaluateCosts(
            perItemBaseCosts,
            validFlags,
            availableItems,
            buildCostMultiplier,
            infiniteResources
        );

        boolean allPlacementsValid = invalidCount == 0 && overlaps.isEmpty();
        boolean materialsSufficient = costSummary.materialsSufficient();
        boolean allValid = allPlacementsValid && materialsSufficient;

        return new PreflightResult(
            true,
            inputMode,
            schematicName,
            anchorX,
            anchorY,
            schematicRotation,
            team.name,
            ignoreUnits,
            unitCheckNote,
            worldWidth,
            worldHeight,
            n,
            validCount,
            invalidCount,
            allPlacementsValid,
            materialsSufficient,
            allValid,
            !overlaps.isEmpty(),
            overlaps,
            List.copyOf(allWarnings),
            List.copyOf(allFailureCodes),
            costSummary,
            List.copyOf(itemResults),
            null,
            null
        );
    }

    private static Block lookupBlock(String name) {
        if (name == null || name.isBlank() || Vars.content == null) {
            return null;
        }
        return Vars.content.block(name.trim());
    }

    private static Map<String, Integer> readCoreInventory(Team team) {
        Map<String, Integer> inventory = new LinkedHashMap<>();
        if (Vars.state == null || Vars.state.teams == null || Vars.content == null) {
            return inventory;
        }
        Teams.TeamData td = Vars.state.teams.get(team);
        if (td == null || !td.hasCore()) {
            return inventory;
        }
        CoreBlock.CoreBuild core = td.core();
        if (core == null || core.items == null) {
            return inventory;
        }
        for (Item item : Vars.content.items()) {
            int count = core.items.get(item);
            if (count > 0) {
                inventory.put(item.name, count);
            }
        }
        return inventory;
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
        throw new IllegalArgumentException("未知阵营: " + name);
    }

    private static PreflightResult errorResult(
        String inputMode,
        String errorCode,
        String errorMessage,
        String team,
        boolean ignoreUnits,
        Integer anchorX,
        Integer anchorY,
        Integer schematicRotation
    ) {
        int w = (Vars.world == null) ? 0 : Vars.world.width();
        int h = (Vars.world == null) ? 0 : Vars.world.height();
        String note = ignoreUnits
            ? "已启用 ignoreUnits=true，跳过动态单位占位校验。"
            : "默认 ignoreUnits=false，若执行放置校验结果受当前动态单位占位影响。";
        return new PreflightResult(
            false,
            inputMode,
            null,
            anchorX,
            anchorY,
            schematicRotation,
            team,
            ignoreUnits,
            note,
            w,
            h,
            0,
            0,
            0,
            false,
            false,
            false,
            false,
            List.of(),
            List.of(),
            List.of(errorCode),
            null,
            List.of(),
            errorCode,
            errorMessage
        );
    }

    private static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    private static Jval mapToJson(Map<String, Integer> map) {
        Jval obj = JsonUtil.obj();
        if (map == null) return obj;
        for (Map.Entry<String, Integer> e : map.entrySet()) {
            obj.put(e.getKey(), e.getValue());
        }
        return obj;
    }

    private static Jval costEntriesToJson(List<CostEntry> list) {
        Jval arr = JsonUtil.arr();
        if (list == null) return arr;
        for (CostEntry entry : list) arr.add(entry.toJson());
        return arr;
    }

    private static Jval overlapsToJson(List<OverlapPair> list) {
        Jval arr = JsonUtil.arr();
        if (list == null) return arr;
        for (OverlapPair pair : list) arr.add(pair.toJson());
        return arr;
    }

    private static Jval warningsToJson(List<WarningEntry> list) {
        Jval arr = JsonUtil.arr();
        if (list == null) return arr;
        for (WarningEntry w : list) arr.add(w.toJson());
        return arr;
    }

    private static Jval intListToJson(List<Integer> list) {
        Jval arr = JsonUtil.arr();
        if (list == null) return arr;
        for (Integer v : list) arr.add(v);
        return arr;
    }

    private static Jval stringListToJson(List<String> list) {
        Jval arr = JsonUtil.arr();
        if (list == null) return arr;
        for (String s : list) arr.add(s);
        return arr;
    }
}

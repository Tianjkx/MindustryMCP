package mindustrymcp;

import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.Team;
import mindustry.type.Item;
import mindustry.world.Block;
import mindustry.world.Tile;
import mindustry.world.blocks.production.Drill;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 统一注册 4 个只读 computed Bridge 方法（全部经标准 register 调度至 Arc 主线程）。
 * <p>
 * 严格保持只读语义：严禁修改世界状态、严禁扣除库存、严禁入队任何 BuildPlan。
 */
public final class ComputedHandlers {
    private static final Set<String> VALID_DRILL_STRATEGIES = Set.of(
        "max-coverage-backtracking",
        "bridge-lattice-2x2",
        "comb-sandwich",
        "comb-single",
        "greedy-dense"
    );

    private ComputedHandlers() {}

    /** 将全部只读计算/预检方法注册到 Bridge 主线程调度器。 */
    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("evaluate_drill_layouts", ComputedHandlers::evaluateDrillLayouts);
        dispatcher.register("preflight_blueprint", BlueprintPreflight::checkFromParams);
        dispatcher.register("analyze_logistics_route", ComputedHandlers::analyzeLogisticsRoute);
        dispatcher.register("predict_defense_wave", ComputedHandlers::predictDefenseWave);
    }

    /** 只读评估矿簇多方案钻头覆盖率与理论速率。 */
    private static Jval evaluateDrillLayouts(Jval params) {
        ensureInGame();
        int x = requireInt(params, "x");
        int y = requireInt(params, "y");
        int maxRadius = clamp(JsonUtil.getInt(params, "maxRadius", 8), 1, 24);
        String drillName = requireString(params, "drill").trim();
        String itemName = JsonUtil.getString(params, "item", "").trim();
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));

        int maxDrills = clamp(
            JsonUtil.getInt(params, "maxDrills", DrillLayoutEvaluator.DEFAULT_MAX_DRILLS),
            1,
            64
        );
        int maxCandidates = clamp(
            JsonUtil.getInt(params, "maxCandidates", DrillLayoutEvaluator.DEFAULT_MAX_CANDIDATES),
            1,
            16
        );
        String strategy = DrillLayoutEvaluator.normalizeStrategy(JsonUtil.getString(params, "strategy", ""));
        boolean filterByStrategy = !strategy.isEmpty() && !"all".equals(strategy);
        if (filterByStrategy && !VALID_DRILL_STRATEGIES.contains(strategy)) {
            throw new BridgeDispatcher.BridgeException(
                "INVALID_PARAMS",
                "不支持的 strategy: " + strategy + "；可选值为 all 或 " + VALID_DRILL_STRATEGIES
            );
        }

        Block rawDrill = Vars.content.block(drillName);
        if (rawDrill == null) {
            throw new BridgeDispatcher.BridgeException("BLOCK_NOT_FOUND", "未知方块: " + drillName);
        }
        if (!(rawDrill instanceof Drill drill)) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "方块 '" + drillName + "' 不是钻头（Drill）。");
        }

        // 若按策略过滤，先放宽评估器候选上限为 16，避免目标策略在过滤前被截断。
        int evalMaxCandidates = filterByStrategy ? 16 : maxCandidates;
        DrillLayoutEvaluator.EvaluationOptions options = new DrillLayoutEvaluator.EvaluationOptions(
            1,
            maxDrills,
            evalMaxCandidates,
            DrillLayoutEvaluator.DEFAULT_MAX_SEARCH_TRIES,
            DrillLayoutEvaluator.DEFAULT_UNCOVERED_DETAIL_LIMIT
        );

        DrillLayoutEvaluator.EvaluationResult result;
        if (!itemName.isEmpty()) {
            Item ore = Vars.content.item(itemName);
            if (ore == null) {
                throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知矿物: " + itemName);
            }
            result = DrillLayoutEvaluator.evaluateFromWorld(x, y, maxRadius, ore, drill, team, options);
        } else {
            Tile tile = Vars.world.tile(x, y);
            if (tile == null) {
                throw new BridgeDispatcher.BridgeException(
                    "OUT_OF_BOUNDS",
                    "坐标 (" + x + ", " + y + ") 超出地图边界。"
                );
            }
            if (tile.drop() == null) {
                throw new BridgeDispatcher.BridgeException(
                    "INVALID_PARAMS",
                    "坐标 (" + x + ", " + y + ") 处没有可采集矿物，请指定矿格坐标或传入 item 参数。"
                );
            }
            // evaluateFromCluster 的第二参数为连通矿簇格数上限，使用模块默认上限避免误把半径当成面积。
            result = DrillLayoutEvaluator.evaluateFromCluster(
                tile,
                DrillLayoutEvaluator.DEFAULT_MAX_CLUSTER_TILES,
                drill,
                team,
                options
            );
        }

        if (filterByStrategy) {
            List<DrillLayoutEvaluator.LayoutCandidate> matched = new ArrayList<>();
            for (DrillLayoutEvaluator.LayoutCandidate candidate : result.candidates()) {
                if (strategy.equals(candidate.strategy())) {
                    matched.add(candidate);
                    if (matched.size() >= maxCandidates) break;
                }
            }
            Map<String, Integer> topReasons = matched.isEmpty()
                ? Map.of()
                : matched.get(0).uncoveredReasonCounts();
            String note = matched.isEmpty()
                ? "未生成匹配策略 '" + strategy + "' 的合法候选方案。"
                : result.note();
            result = new DrillLayoutEvaluator.EvaluationResult(
                result.ore(),
                result.drill(),
                result.drillSize(),
                result.drillTier(),
                result.oreHardness(),
                result.hardnessBlocked(),
                result.totalOreTiles(),
                Collections.unmodifiableList(matched),
                topReasons,
                note
            );
        }

        return DrillLayoutEvaluator.toJson(result);
    }

    /** 只读物流 A* 寻路与桥道容量分析（dryRun=true, modifiesWorld=false）。 */
    private static Jval analyzeLogisticsRoute(Jval params) {
        ensureInGame();
        int x1 = requireInt(params, "x1");
        int y1 = requireInt(params, "y1");
        int x2 = requireInt(params, "x2");
        int y2 = requireInt(params, "y2");
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));

        String beltName = JsonUtil.getString(params, "belt", "conveyor").trim();
        if (beltName.isEmpty()) beltName = "conveyor";
        Block beltBlock = requireBlock(beltName);

        String junctionName = JsonUtil.getString(params, "junction", "junction").trim();
        Block junctionBlock = junctionName.isEmpty() ? null : requireBlock(junctionName);

        String bridgeName = JsonUtil.getString(params, "bridge", "").trim();
        boolean allowJunctions = JsonUtil.getBool(params, "allowJunctions", true);
        boolean allowBridges = JsonUtil.getBool(params, "allowBridges", !bridgeName.isEmpty());
        Block bridgeBlock;
        if (!bridgeName.isEmpty()) {
            bridgeBlock = requireBlock(bridgeName);
        } else if (allowBridges) {
            bridgeBlock = Vars.content.block("item-bridge");
        } else {
            bridgeBlock = null;
        }

        boolean mergeGoal = JsonUtil.getBool(params, "mergeGoal", false);
        int maxNodes = clamp(
            JsonUtil.getInt(params, "maxNodes", 2000),
            1,
            LogisticsRouteAnalyzer.MAX_EXPANDED_NODES_LIMIT
        );

        return LogisticsRouteAnalyzer.analyzeFromWorldAsJson(
            x1,
            y1,
            x2,
            y2,
            team,
            beltBlock,
            junctionBlock,
            bridgeBlock,
            allowJunctions,
            allowBridges,
            mergeGoal,
            maxNodes
        );
    }

    /** 只读敌军流场路径预测与波次预报。 */
    private static Jval predictDefenseWave(Jval params) {
        int upcomingWaves = JsonUtil.getInt(params, "upcomingWaves", 5);
        int maxSteps = JsonUtil.getInt(params, "maxSteps", 512);
        String waveTeamName = JsonUtil.getString(params, "waveTeam", "").trim();
        String defenderTeamName = JsonUtil.getString(params, "defenderTeam", "").trim();

        Team waveTeam = null;
        Team defenderTeam = null;
        if (Vars.state != null && !Vars.state.isMenu()) {
            if (!waveTeamName.isEmpty()) {
                waveTeam = resolveExplicitTeam(waveTeamName);
            }
            if (!defenderTeamName.isEmpty()) {
                defenderTeam = resolveExplicitTeam(defenderTeamName);
            }
        }

        return DefenseWavePredictor.predict(waveTeam, defenderTeam, upcomingWaves, maxSteps);
    }

    private static int requireInt(Jval params, String key) {
        if (params == null || !params.isObject() || !params.has(key)) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少必填整数参数 " + key);
        }
        Jval value = params.get(key);
        if (value == null || value.isNull() || !value.isNumber()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "参数 " + key + " 必须是整数");
        }
        double raw = value.asDouble();
        if (!Double.isFinite(raw) || Math.rint(raw) != raw || raw < Integer.MIN_VALUE || raw > Integer.MAX_VALUE) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "参数 " + key + " 必须是有效的 32 位整数");
        }
        return (int) raw;
    }

    private static String requireString(Jval params, String key) {
        String value = JsonUtil.getString(params, key, "");
        if (value == null || value.isBlank()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少必填字符串参数 " + key);
        }
        return value;
    }

    private static Block requireBlock(String name) {
        Block block = Vars.content.block(name);
        if (block == null) {
            throw new BridgeDispatcher.BridgeException("BLOCK_NOT_FOUND", "未知方块: " + name);
        }
        return block;
    }

    private static Team resolveTeam(String name) {
        if (name == null || name.isBlank()) {
            return Vars.state.rules.defaultTeam;
        }
        return resolveExplicitTeam(name);
    }

    private static Team resolveExplicitTeam(String name) {
        String lower = name.trim().toLowerCase(Locale.ROOT);
        for (Team t : Team.all) {
            if (t.name.equalsIgnoreCase(lower) || String.valueOf(t.id).equals(lower)) {
                return t;
            }
        }
        throw new BridgeDispatcher.BridgeException("INVALID_TEAM", "未知阵营: " + name);
    }

    private static void ensureInGame() {
        if (Vars.state == null || Vars.state.isMenu() || Vars.world == null) {
            throw new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中，请先调用 load_map 加载地图。");
        }
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }
}

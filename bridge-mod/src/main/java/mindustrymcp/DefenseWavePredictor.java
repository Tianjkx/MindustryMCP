package mindustrymcp;

import arc.struct.IntSet;
import arc.struct.Seq;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.ai.Pathfinder;
import mindustry.game.Rules;
import mindustry.game.SpawnGroup;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.type.UnitType;
import mindustry.world.Tile;
import mindustry.world.blocks.defense.turrets.ContinuousTurret;
import mindustry.world.blocks.defense.turrets.ItemTurret;
import mindustry.world.blocks.defense.turrets.LaserTurret;
import mindustry.world.blocks.defense.turrets.LiquidTurret;
import mindustry.world.blocks.defense.turrets.PowerTurret;
import mindustry.world.blocks.defense.turrets.Turret;
import mindustry.world.blocks.storage.CoreBlock;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * 复用原版寻路的敌人路径预测、炮塔覆盖率分析与只读开波前检查器。
 * 严格保持只读语义：不修改世界、不下发建造或控制指令、严格区分“实测快照”与“规则/寻路预测”。
 */
public final class DefenseWavePredictor {
    public static final int DEFAULT_UPCOMING_WAVES = 3;
    public static final int MAX_UPCOMING_WAVES = 10;
    public static final int DEFAULT_MAX_PATH_STEPS = 512;
    public static final int MAX_PATH_STEPS = 2048;

    /** 电力型炮塔判定可开火的最低 power.status 阈值（0..1）。 */
    public static final float POWER_READY_THRESHOLD = 0.01f;
    /** 电力型炮塔判定满额供电的 power.status 阈值。 */
    public static final float POWER_FULL_THRESHOLD = 0.99f;

    public static final String BASIS_SNAPSHOT = "snapshot-observation";
    public static final String BASIS_RULES_PROJECTION = "rules-spawns-projection";
    public static final String BASIS_FLOWFIELD = "vanilla-pathfinder-flowfield";
    public static final String BASIS_AIR_STRAIGHT = "straight-line-air";

    public static final String STATUS_REACHED_CORE = "reached_core";
    public static final String STATUS_FIELD_NOT_READY = "field_not_ready";
    public static final String STATUS_LOOP_DETECTED = "loop_detected";
    public static final String STATUS_MAX_STEPS = "max_steps_reached";
    public static final String STATUS_BLOCKED = "blocked_or_no_next";
    public static final String STATUS_NO_TARGET_CORE = "no_target_core";
    public static final String STATUS_NO_WORLD = "no_world";

    private static final float TICKS_PER_SECOND = 60f;

    private static final Comparator<Building> BUILDING_ORDER = Comparator
        .comparingInt(Building::tileX)
        .thenComparingInt(Building::tileY)
        .thenComparing(building -> building.block == null ? "" : building.block.name);

    private static final Comparator<Tile> TILE_ORDER = Comparator
        .comparingInt((Tile tile) -> tile.x)
        .thenComparingInt(tile -> tile.y);

    private DefenseWavePredictor() {}

    /** 纯几何格点坐标。 */
    public record GridPoint(int x, int y) {}

    /** 纯几何炮塔覆盖圆描述（坐标与半径须使用同一单位，如格单位）。 */
    public record TurretCoverageCircle(
        String id,
        float centerX,
        float centerY,
        float minRange,
        float maxRange,
        boolean targetGround,
        boolean targetAir,
        boolean ready
    ) {}

    /** 路径上连续未被有效火力覆盖的路段。 */
    public record UncoveredSegment(
        int startIndex,
        int endIndex,
        int startX,
        int startY,
        int endX,
        int endY,
        int length
    ) {}

    /** 单个路径格上的重叠火力统计（区分就绪与理论潜在火力、对地与对空）。 */
    public record TileFirepower(
        int x,
        int y,
        int groundReadyCount,
        int airReadyCount,
        int groundPotentialCount,
        int airPotentialCount
    ) {}

    /** 路径覆盖率纯计算结果。 */
    public record CoverageReport(
        int totalSteps,
        int coveredSteps,
        double coverageRatio,
        int potentialCoveredSteps,
        double potentialCoverageRatio,
        List<UncoveredSegment> uncoveredSegments,
        List<TileFirepower> tileFirepower
    ) {}

    /** 内部炮塔实例只读评估结果。 */
    private record TurretSnapshot(
        int x,
        int y,
        String blockName,
        String turretKind,
        float baseRangeWorld,
        float rangeWorld,
        float rangeTiles,
        float minRangeWorld,
        float minRangeTiles,
        boolean targetGround,
        boolean targetAir,
        boolean targetBlocks,
        boolean enabled,
        int totalAmmo,
        boolean hasAmmo,
        boolean vanillaHasAmmo,
        boolean requiresPower,
        boolean powerConnected,
        Float powerStatus,
        Integer powerGraphId,
        boolean powerSufficient,
        boolean lowPower,
        boolean canConsume,
        boolean canFire,
        String statusReason,
        float estimatedDps
    ) {
        TurretCoverageCircle toCoverageCircle() {
            return new TurretCoverageCircle(
                blockName + "@" + x + "," + y,
                x,
                y,
                Math.max(0f, minRangeTiles),
                Math.max(0f, rangeTiles),
                targetGround,
                targetAir,
                canFire
            );
        }
    }

    /** 内部寻路成本类型映射。 */
    private record FlowfieldSpec(String movementType, int costType) {}

    /** 使用默认阵营（waveTeam / defaultTeam）与默认参数执行敌人路径与覆盖预测。 */
    public static Jval predict() {
        return predict(null, null, DEFAULT_UPCOMING_WAVES, DEFAULT_MAX_PATH_STEPS);
    }

    /**
     * 执行敌人路径预测与炮塔覆盖率分析（只读）。
     *
     * @param waveTeamOverride 攻击方队伍显式覆盖；传 null 时默认绑定 {@code Vars.state.rules.waveTeam}
     * @param defenderTeamOverride 防守方队伍显式覆盖；传 null 时默认绑定 {@code Vars.state.rules.defaultTeam}
     * @param upcomingWaves 未来预测波次数（1..10）
     * @param maxSteps 单条路径最大步数上限（1..2048）
     */
    public static Jval predict(Team waveTeamOverride, Team defenderTeamOverride, int upcomingWaves, int maxSteps) {
        return buildReport(waveTeamOverride, defenderTeamOverride, upcomingWaves, maxSteps, false);
    }

    /** 使用默认参数执行只读开波前检查清单。 */
    public static Jval preWaveCheck() {
        return preWaveCheck(DEFAULT_UPCOMING_WAVES);
    }

    /** 使用默认阵营与指定预测波次数执行只读开波前检查清单。 */
    public static Jval preWaveCheck(int upcomingWaves) {
        return preWaveCheck(null, null, upcomingWaves, DEFAULT_MAX_PATH_STEPS);
    }

    /**
     * 执行只读开波前检查清单（整合电网检查、刷怪点、波次规则推演、炮塔实例状态与路径覆盖）。
     */
    public static Jval preWaveCheck(Team waveTeamOverride, Team defenderTeamOverride, int upcomingWaves, int maxSteps) {
        return buildReport(waveTeamOverride, defenderTeamOverride, upcomingWaves, maxSteps, true);
    }

    /**
     * 无世界依赖的纯几何路径覆盖率、未覆盖路段与每格重叠火力计算。
     * 主覆盖率 {@code coverageRatio} 仅统计 {@code ready == true} 的有效火力；
     * {@code potentialCoverageRatio} 统计全部满足目标类型与射程的炮塔（含空弹/无电）。
     */
    public static CoverageReport analyzePathCoverage(
        List<GridPoint> path,
        List<TurretCoverageCircle> turrets,
        boolean airPath
    ) {
        if (path == null || path.isEmpty()) {
            return new CoverageReport(0, 0, 0.0, 0, 0.0, List.of(), List.of());
        }

        List<TurretCoverageCircle> safeTurrets = turrets == null ? List.of() : turrets;
        int totalSteps = path.size();
        int coveredSteps = 0;
        int potentialCoveredSteps = 0;
        List<TileFirepower> tileFirepower = new ArrayList<>(totalSteps);
        List<UncoveredSegment> uncoveredSegments = new ArrayList<>();

        int segStart = -1;
        for (int i = 0; i < totalSteps; i++) {
            GridPoint point = path.get(i);
            if (point == null) {
                tileFirepower.add(new TileFirepower(0, 0, 0, 0, 0, 0));
                if (segStart < 0) segStart = i;
                continue;
            }

            int groundReady = 0;
            int airReady = 0;
            int groundPotential = 0;
            int airPotential = 0;

            for (TurretCoverageCircle turret : safeTurrets) {
                if (turret == null || turret.maxRange() < 0f) continue;
                if (!turret.targetGround() && !turret.targetAir()) continue;
                if (!isPointInAnnulus(point.x(), point.y(), turret.centerX(), turret.centerY(), turret.minRange(), turret.maxRange())) {
                    continue;
                }
                if (turret.targetGround()) {
                    groundPotential++;
                    if (turret.ready()) groundReady++;
                }
                if (turret.targetAir()) {
                    airPotential++;
                    if (turret.ready()) airReady++;
                }
            }

            tileFirepower.add(new TileFirepower(point.x(), point.y(), groundReady, airReady, groundPotential, airPotential));

            boolean covered = airPath ? airReady > 0 : groundReady > 0;
            boolean potentialCovered = airPath ? airPotential > 0 : groundPotential > 0;
            if (covered) {
                coveredSteps++;
                if (segStart >= 0) {
                    GridPoint startPt = path.get(segStart);
                    GridPoint endPt = path.get(i - 1);
                    uncoveredSegments.add(new UncoveredSegment(
                        segStart,
                        i - 1,
                        startPt == null ? 0 : startPt.x(),
                        startPt == null ? 0 : startPt.y(),
                        endPt == null ? 0 : endPt.x(),
                        endPt == null ? 0 : endPt.y(),
                        i - segStart
                    ));
                    segStart = -1;
                }
            } else if (segStart < 0) {
                segStart = i;
            }

            if (potentialCovered) {
                potentialCoveredSteps++;
            }
        }

        if (segStart >= 0) {
            int lastIdx = totalSteps - 1;
            GridPoint startPt = path.get(segStart);
            GridPoint endPt = path.get(lastIdx);
            uncoveredSegments.add(new UncoveredSegment(
                segStart,
                lastIdx,
                startPt == null ? 0 : startPt.x(),
                startPt == null ? 0 : startPt.y(),
                endPt == null ? 0 : endPt.x(),
                endPt == null ? 0 : endPt.y(),
                totalSteps - segStart
            ));
        }

        double coverageRatio = (double)coveredSteps / totalSteps;
        double potentialCoverageRatio = (double)potentialCoveredSteps / totalSteps;
        return new CoverageReport(
            totalSteps,
            coveredSteps,
            coverageRatio,
            potentialCoveredSteps,
            potentialCoverageRatio,
            uncoveredSegments,
            tileFirepower
        );
    }

    /**
     * 无世界依赖的 Bresenham 格点直线采样（供空军直线路径预测与离线测试复用）。
     */
    public static List<GridPoint> traceLine(int x0, int y0, int x1, int y1, int maxSteps) {
        int limit = Math.max(1, maxSteps);
        List<GridPoint> points = new ArrayList<>();
        int cx = x0;
        int cy = y0;
        int dx = Math.abs(x1 - x0);
        int dy = Math.abs(y1 - y0);
        int sx = x0 < x1 ? 1 : -1;
        int sy = y0 < y1 ? 1 : -1;
        int err = dx - dy;

        while (points.size() < limit) {
            points.add(new GridPoint(cx, cy));
            if (cx == x1 && cy == y1) break;
            int e2 = 2 * err;
            if (e2 > -dy) {
                err -= dy;
                cx += sx;
            }
            if (e2 < dx) {
                err += dx;
                cy += sy;
            }
        }
        return points;
    }

    /**
     * 纯只读计算单个 {@link SpawnGroup} 在指定 0-based 波次索引下的刷怪数量。
     * 与 {@code SpawnGroup.getSpawned(int)} 字节码公式保持一致，但不修改原对象 {@code spacing} 字段。
     */
    public static int computeSpawnCount(
        int waveIndex,
        int begin,
        int end,
        int spacing,
        int unitAmount,
        float unitScaling,
        int max
    ) {
        int effectiveSpacing = spacing == 0 ? 1 : spacing;
        if (waveIndex < begin || waveIndex > end || (waveIndex - begin) % effectiveSpacing != 0) {
            return 0;
        }
        int scaled = (int)(((float)((waveIndex - begin) / effectiveSpacing)) / unitScaling);
        long total = (long)unitAmount + (long)scaled;
        if (total > max) return Math.max(0, max);
        return (int)Math.max(0L, total);
    }

    /**
     * 纯只读计算单个 {@link SpawnGroup} 在指定 0-based 波次索引下的护盾值。
     * 对齐 {@code SpawnGroup.getShield(int)}。
     */
    public static float computeSpawnShield(int waveIndex, int begin, float shields, float shieldScaling) {
        return Math.max(shields + shieldScaling * (waveIndex - begin), 0f);
    }

    /** 按单位移动特性分类寻路类型：air / naval / legs / ground。 */
    public static String classifyMovement(boolean flying, boolean allowLegStep, boolean naval) {
        if (flying) return "air";
        if (naval) return "naval";
        if (allowLegStep) return "legs";
        return "ground";
    }

    private static boolean isPointInAnnulus(float px, float py, float cx, float cy, float minRange, float maxRange) {
        float dx = px - cx;
        float dy = py - cy;
        float distSq = dx * dx + dy * dy;
        float maxSq = maxRange * maxRange;
        if (distSq > maxSq) return false;
        if (minRange > 0f) {
            float minSq = minRange * minRange;
            return distSq >= minSq;
        }
        return true;
    }

    private static Jval buildReport(
        Team waveTeamOverride,
        Team defenderTeamOverride,
        int requestedUpcomingWaves,
        int requestedMaxSteps,
        boolean includePreWaveChecklist
    ) {
        Jval root = JsonUtil.obj();
        root.put("readOnly", true);
        root.put("modifiesWorld", false);

        if (Vars.state == null || Vars.state.isMenu() || Vars.world == null || Vars.state.rules == null) {
            root.put("available", false);
            root.put("reason", STATUS_NO_WORLD);
            root.put("predictionBasis", BASIS_SNAPSHOT);
            return root;
        }

        Rules rules = Vars.state.rules;
        int upcomingWaves = Math.max(1, Math.min(requestedUpcomingWaves, MAX_UPCOMING_WAVES));
        int maxSteps = Math.max(1, Math.min(requestedMaxSteps, MAX_PATH_STEPS));

        Team waveTeam;
        String waveTeamSource;
        if (waveTeamOverride != null) {
            waveTeam = waveTeamOverride;
            waveTeamSource = "override";
        } else if (rules.waveTeam != null) {
            waveTeam = rules.waveTeam;
            waveTeamSource = "rules.waveTeam";
        } else {
            waveTeam = Team.crux;
            waveTeamSource = "fallback";
        }

        Team defenderTeam;
        String defenderTeamSource;
        if (defenderTeamOverride != null) {
            defenderTeam = defenderTeamOverride;
            defenderTeamSource = "override";
        } else if (rules.defaultTeam != null) {
            defenderTeam = rules.defaultTeam;
            defenderTeamSource = "rules.defaultTeam";
        } else {
            defenderTeam = Team.sharded;
            defenderTeamSource = "fallback";
        }

        List<Tile> spawns = collectSpawns();
        List<CoreBlock.CoreBuild> defenderCores = collectCores(defenderTeam);
        List<TurretSnapshot> turrets = collectTurrets(defenderTeam);
        List<TurretCoverageCircle> coverageCircles = new ArrayList<>(turrets.size());
        for (TurretSnapshot turret : turrets) {
            coverageCircles.add(turret.toCoverageCircle());
        }

        // 1) 实测快照区（snapshot-observation）
        Jval observation = buildObservation(
            rules,
            waveTeam,
            waveTeamSource,
            defenderTeam,
            defenderTeamSource,
            spawns,
            defenderCores,
            turrets,
            includePreWaveChecklist
        );

        // 2) 规则推演与路径预测区（严格与实测分离）
        Jval waveProjection = buildWaveProjection(rules, upcomingWaves);
        List<FlowfieldSpec> specs = List.of(
            new FlowfieldSpec("ground", Pathfinder.costGround),
            new FlowfieldSpec("legs", Pathfinder.costLegs),
            new FlowfieldSpec("naval", Pathfinder.costNaval)
        );

        Jval groundPaths = JsonUtil.arr();
        Jval legsPaths = JsonUtil.arr();
        Jval navalPaths = JsonUtil.arr();
        int totalFlowPaths = 0;
        int fieldNotReadyCount = 0;
        int reachedCoreCount = 0;
        Double minGroundCoverage = null;

        for (FlowfieldSpec spec : specs) {
            Jval targetArr = switch (spec.movementType()) {
                case "legs" -> legsPaths;
                case "naval" -> navalPaths;
                default -> groundPaths;
            };
            for (Tile spawn : spawns) {
                Jval pathObj = predictFlowfieldPath(spawn, waveTeam, defenderCores, spec, coverageCircles, maxSteps);
                targetArr.add(pathObj);
                totalFlowPaths++;
                String pathStatus = JsonUtil.getString(pathObj, "pathStatus", "");
                if (STATUS_FIELD_NOT_READY.equals(pathStatus)) fieldNotReadyCount++;
                if (STATUS_REACHED_CORE.equals(pathStatus)) reachedCoreCount++;
                if ("ground".equals(spec.movementType()) && pathObj.has("coverageRatio")) {
                    double ratio = pathObj.get("coverageRatio").asDouble();
                    if (minGroundCoverage == null || ratio < minGroundCoverage) {
                        minGroundCoverage = ratio;
                    }
                }
            }
        }

        Jval airStraightLine = JsonUtil.arr();
        Double minAirCoverage = null;
        for (Tile spawn : spawns) {
            Jval airObj = predictAirStraightLine(spawn, defenderCores, coverageCircles, maxSteps);
            airStraightLine.add(airObj);
            if (airObj.has("coverageRatio")) {
                double ratio = airObj.get("coverageRatio").asDouble();
                if (minAirCoverage == null || ratio < minAirCoverage) {
                    minAirCoverage = ratio;
                }
            }
        }

        Jval pathReadiness = JsonUtil.obj();
        pathReadiness.put("totalFlowfieldPaths", totalFlowPaths);
        pathReadiness.put("allFieldsReady", totalFlowPaths > 0 && fieldNotReadyCount == 0);
        pathReadiness.put("fieldNotReadyCount", fieldNotReadyCount);
        pathReadiness.put("reachedCoreCount", reachedCoreCount);
        pathReadiness.put("minGroundCoverageRatio", minGroundCoverage == null ? Jval.NULL : Jval.valueOf(minGroundCoverage));
        pathReadiness.put("minAirCoverageRatio", minAirCoverage == null ? Jval.NULL : Jval.valueOf(minAirCoverage));

        Jval projection = JsonUtil.obj();
        projection.put("predictionBasis", BASIS_RULES_PROJECTION);
        projection.put("pathBasis", BASIS_FLOWFIELD);
        projection.put("airPathBasis", BASIS_AIR_STRAIGHT);
        projection.put("waveTeam", waveTeam.name);
        projection.put("defenderTeam", defenderTeam.name);
        projection.put("airUseSpawns", rules.airUseSpawns);
        projection.put("wavesSpawnAtCores", rules.wavesSpawnAtCores);
        projection.put("randomWaveAI", rules.randomWaveAI);
        projection.put("waveSchedule", waveProjection);
        projection.put("pathReadiness", pathReadiness);
        projection.put("groundPaths", groundPaths);
        projection.put("legsPaths", legsPaths);
        projection.put("navalPaths", navalPaths);
        projection.put("airStraightLine", airStraightLine);

        root.put("available", true);
        root.put("waveTeam", waveTeam.name);
        root.put("defenderTeam", defenderTeam.name);
        root.put("observation", observation);
        root.put("projection", projection);

        if (includePreWaveChecklist) {
            root.put("checklist", buildChecklist(rules, observation, waveProjection, pathReadiness, turrets));
        }

        return root;
    }

    private static Jval buildObservation(
        Rules rules,
        Team waveTeam,
        String waveTeamSource,
        Team defenderTeam,
        String defenderTeamSource,
        List<Tile> spawns,
        List<CoreBlock.CoreBuild> defenderCores,
        List<TurretSnapshot> turrets,
        boolean includePowerNetwork
    ) {
        Jval obs = JsonUtil.obj();
        obs.put("predictionBasis", BASIS_SNAPSHOT);
        obs.put("waveTeam", waveTeam.name);
        obs.put("waveTeamSource", waveTeamSource);
        obs.put("defenderTeam", defenderTeam.name);
        obs.put("defenderTeamSource", defenderTeamSource);
        obs.put("wave", Vars.state.wave);
        obs.put("wavetimeTicks", Vars.state.wavetime);
        obs.put("wavetimeSeconds", Vars.state.wavetime / TICKS_PER_SECOND);
        obs.put("waveTimerEnabled", rules.waveTimer);
        obs.put("wavesEnabled", rules.waves);
        obs.put("waveSpacingSeconds", rules.waveSpacing / TICKS_PER_SECOND);
        obs.put("initialWaveSpacingSeconds", rules.initialWaveSpacing / TICKS_PER_SECOND);
        obs.put("winWave", rules.winWave);
        obs.put("enemiesAlive", Vars.state.enemies);
        obs.put("isSpawning", Vars.spawner != null && Vars.spawner.isSpawning());
        obs.put("isPaused", Vars.state.isPaused());

        Jval spawnArr = JsonUtil.arr();
        for (Tile tile : spawns) {
            Jval point = JsonUtil.obj();
            point.put("x", tile.x);
            point.put("y", tile.y);
            spawnArr.add(point);
        }
        obs.put("spawnCount", spawns.size());
        obs.put("groundSpawnCount", Vars.spawner == null ? 0 : Vars.spawner.countGroundSpawns());
        obs.put("flyerSpawnCount", Vars.spawner == null ? 0 : Vars.spawner.countFlyerSpawns());
        obs.put("spawns", spawnArr);

        Jval coreArr = JsonUtil.arr();
        for (CoreBlock.CoreBuild core : defenderCores) {
            Jval coreObj = JsonUtil.obj();
            coreObj.put("x", core.tileX());
            coreObj.put("y", core.tileY());
            coreObj.put("block", core.block == null ? "" : core.block.name);
            coreArr.add(coreObj);
        }
        obs.put("defenderCoreCount", defenderCores.size());
        obs.put("defenderCores", coreArr);

        if (includePowerNetwork) {
            // 复用已有电网只读检查器，避免重复遍历 PowerGraph 拓扑。
            obs.put("power", PowerNetworkInspector.inspect(defenderTeam, 0));
        }

        int readyCount = 0;
        int emptyAmmoCount = 0;
        int noPowerCount = 0;
        int lowPowerCount = 0;
        int unconnectedPowerCount = 0;
        int disabledCount = 0;
        int groundReadyCount = 0;
        int airReadyCount = 0;
        float totalEstimatedDps = 0f;

        Jval turretArr = JsonUtil.arr();
        for (TurretSnapshot turret : turrets) {
            if (turret.canFire()) {
                readyCount++;
                if (turret.targetGround()) groundReadyCount++;
                if (turret.targetAir()) airReadyCount++;
                totalEstimatedDps += turret.estimatedDps();
            }
            if (!turret.enabled()) disabledCount++;
            if ("no_ammo".equals(turret.statusReason())) emptyAmmoCount++;
            if ("no_power".equals(turret.statusReason())) noPowerCount++;
            if ("unconnected_power".equals(turret.statusReason())) unconnectedPowerCount++;
            if (turret.lowPower()) lowPowerCount++;

            Jval item = JsonUtil.obj();
            item.put("x", turret.x());
            item.put("y", turret.y());
            item.put("block", turret.blockName());
            item.put("turretKind", turret.turretKind());
            item.put("baseRangeWorld", turret.baseRangeWorld());
            item.put("rangeWorld", turret.rangeWorld());
            item.put("rangeTiles", turret.rangeTiles());
            item.put("minRangeWorld", turret.minRangeWorld());
            item.put("minRangeTiles", turret.minRangeTiles());
            item.put("targetGround", turret.targetGround());
            item.put("targetAir", turret.targetAir());
            item.put("targetBlocks", turret.targetBlocks());
            item.put("enabled", turret.enabled());
            item.put("totalAmmo", turret.totalAmmo());
            item.put("hasAmmo", turret.hasAmmo());
            item.put("vanillaHasAmmo", turret.vanillaHasAmmo());
            item.put("requiresPower", turret.requiresPower());
            item.put("powerConnected", turret.powerConnected());
            item.put("powerStatus", turret.powerStatus() == null ? Jval.NULL : Jval.valueOf(turret.powerStatus()));
            item.put("powerGraphId", turret.powerGraphId() == null ? Jval.NULL : Jval.valueOf(turret.powerGraphId()));
            item.put("powerSufficient", turret.powerSufficient());
            item.put("lowPower", turret.lowPower());
            item.put("canConsume", turret.canConsume());
            item.put("canFire", turret.canFire());
            item.put("statusReason", turret.statusReason());
            item.put("estimatedDps", turret.estimatedDps());
            turretArr.add(item);
        }

        Jval summary = JsonUtil.obj();
        summary.put("totalCount", turrets.size());
        summary.put("readyCount", readyCount);
        summary.put("emptyAmmoCount", emptyAmmoCount);
        summary.put("noPowerCount", noPowerCount);
        summary.put("lowPowerCount", lowPowerCount);
        summary.put("unconnectedPowerCount", unconnectedPowerCount);
        summary.put("disabledCount", disabledCount);
        summary.put("groundReadyCount", groundReadyCount);
        summary.put("airReadyCount", airReadyCount);
        summary.put("totalEstimatedDps", totalEstimatedDps);

        obs.put("turretSummary", summary);
        obs.put("turrets", turretArr);
        return obs;
    }

    private static Jval buildWaveProjection(Rules rules, int upcomingWaves) {
        Jval schedule = JsonUtil.obj();
        schedule.put("predictionBasis", BASIS_RULES_PROJECTION);
        schedule.put("nextWave", Vars.state.wave);
        schedule.put("waveTimerEnabled", rules.waveTimer);
        schedule.put("wavesEnabled", rules.waves);

        float waveTimeMultiplier = resolveWaveTimeMultiplier();
        float effectiveSpacingTicks = rules.waveSpacing * waveTimeMultiplier;
        schedule.put("waveTimeMultiplier", waveTimeMultiplier);
        schedule.put("effectiveSpacingSeconds", effectiveSpacingTicks / TICKS_PER_SECOND);
        if (rules.waveTimer) {
            schedule.put("countdownTicks", Vars.state.wavetime);
            schedule.put("countdownSeconds", Vars.state.wavetime / TICKS_PER_SECOND);
            schedule.put("countdownStatus", "active");
        } else {
            schedule.put("countdownTicks", Jval.NULL);
            schedule.put("countdownSeconds", Jval.NULL);
            schedule.put("countdownStatus", "timer_disabled");
        }

        Seq<SpawnGroup> spawnGroups = rules.spawns == null ? new Seq<>() : rules.spawns;
        Jval waveArr = JsonUtil.arr();
        boolean anyAirUpcoming = false;
        boolean anyGroundUpcoming = false;
        boolean anyLegsUpcoming = false;
        boolean anyNavalUpcoming = false;

        for (int offset = 0; offset < upcomingWaves; offset++) {
            int waveNumber = Vars.state.wave + offset;
            // 原版 WaveSpawner.spawnEnemies() 使用 state.wave - 1 作为 SpawnGroup 0-based 波次索引。
            int waveIndex = waveNumber - 1;
            int totalUnits = 0;
            boolean hasAir = false;
            boolean hasGround = false;
            boolean hasLegs = false;
            boolean hasNaval = false;
            Jval groupsArr = JsonUtil.arr();

            for (SpawnGroup group : spawnGroups) {
                if (group == null || group.type == null) continue;
                int count = computeSpawnCount(
                    waveIndex,
                    group.begin,
                    group.end,
                    group.spacing,
                    group.unitAmount,
                    group.unitScaling,
                    group.max
                );
                if (count <= 0) continue;

                UnitType unitType = group.type;
                String movementClass = classifyMovement(unitType.flying, unitType.allowLegStep, unitType.naval);
                float shield = computeSpawnShield(waveIndex, group.begin, group.shields, group.shieldScaling);

                totalUnits += count;
                switch (movementClass) {
                    case "air" -> hasAir = true;
                    case "naval" -> hasNaval = true;
                    case "legs" -> hasLegs = true;
                    default -> hasGround = true;
                }

                Jval gObj = JsonUtil.obj();
                gObj.put("unitType", unitType.name);
                gObj.put("movementClass", movementClass);
                gObj.put("count", count);
                gObj.put("shield", shield);
                gObj.put("spawnIndex", group.spawn);
                gObj.put("effect", group.effect == null ? Jval.NULL : Jval.valueOf(group.effect.name));
                gObj.put("team", group.team == null ? Jval.NULL : Jval.valueOf(group.team.name));
                groupsArr.add(gObj);
            }

            if (hasAir) anyAirUpcoming = true;
            if (hasGround) anyGroundUpcoming = true;
            if (hasLegs) anyLegsUpcoming = true;
            if (hasNaval) anyNavalUpcoming = true;

            Jval wObj = JsonUtil.obj();
            wObj.put("waveNumber", waveNumber);
            wObj.put("waveIndex", waveIndex);
            wObj.put("predictionBasis", BASIS_RULES_PROJECTION);
            if (rules.waveTimer) {
                float delayTicks = Vars.state.wavetime + offset * effectiveSpacingTicks;
                wObj.put("estimatedDelaySeconds", Math.max(0f, delayTicks) / TICKS_PER_SECOND);
            } else {
                wObj.put("estimatedDelaySeconds", Jval.NULL);
            }
            wObj.put("totalUnits", totalUnits);
            wObj.put("hasGround", hasGround);
            wObj.put("hasLegs", hasLegs);
            wObj.put("hasNaval", hasNaval);
            wObj.put("hasAir", hasAir);
            wObj.put("groups", groupsArr);
            waveArr.add(wObj);
        }

        schedule.put("anyGroundUpcoming", anyGroundUpcoming);
        schedule.put("anyLegsUpcoming", anyLegsUpcoming);
        schedule.put("anyNavalUpcoming", anyNavalUpcoming);
        schedule.put("anyAirUpcoming", anyAirUpcoming);
        schedule.put("upcomingWaves", waveArr);
        return schedule;
    }

    private static Jval predictFlowfieldPath(
        Tile spawn,
        Team waveTeam,
        List<CoreBlock.CoreBuild> defenderCores,
        FlowfieldSpec spec,
        List<TurretCoverageCircle> coverageCircles,
        int maxSteps
    ) {
        Jval out = JsonUtil.obj();
        out.put("predictionBasis", BASIS_FLOWFIELD);
        out.put("movementType", spec.movementType());
        out.put("costType", spec.costType());
        out.put("waveTeam", waveTeam.name);
        out.put("spawn", pointJson(spawn.x, spawn.y));

        if (Vars.pathfinder == null) {
            fillEmptyPath(out, STATUS_FIELD_NOT_READY, false, false, List.of(), coverageCircles, false);
            return out;
        }

        Pathfinder.Flowfield field = Vars.pathfinder.getField(waveTeam, spec.costType(), Pathfinder.fieldCore);
        if (field == null || !field.hasCompleteWeights() || !field.hasTargets()) {
            // 异步流场尚未就绪或没有目标，立即返回 field_not_ready 而非伪造抵达结果。
            fillEmptyPath(out, STATUS_FIELD_NOT_READY, false, false, List.of(new GridPoint(spawn.x, spawn.y)), coverageCircles, false);
            return out;
        }

        List<GridPoint> points = new ArrayList<>();
        IntSet visited = new IntSet();
        Tile cur = spawn;
        points.add(new GridPoint(cur.x, cur.y));
        visited.add(cur.pos());

        String status;
        boolean reachedCore = false;
        boolean fieldReady = true;

        if (isDefenderCoreTile(cur, defenderCores)) {
            status = STATUS_REACHED_CORE;
            reachedCore = true;
        } else {
            status = STATUS_MAX_STEPS;
            for (int step = 1; step < maxSteps; step++) {
                Tile next = Vars.pathfinder.getTargetTile(cur, field);
                if (next == null) {
                    status = STATUS_BLOCKED;
                    break;
                }
                if (next == cur || next.pos() == cur.pos()) {
                    if (isDefenderCoreTile(cur, defenderCores)) {
                        status = STATUS_REACHED_CORE;
                        reachedCore = true;
                    } else {
                        // 原版 getTargetTile 在流场未完成或不可达时可能原样返回当前格，必须早停并诚实标注未就绪。
                        status = STATUS_FIELD_NOT_READY;
                        fieldReady = false;
                    }
                    break;
                }
                if (!visited.add(next.pos())) {
                    status = STATUS_LOOP_DETECTED;
                    break;
                }
                points.add(new GridPoint(next.x, next.y));
                cur = next;
                if (isDefenderCoreTile(cur, defenderCores)) {
                    status = STATUS_REACHED_CORE;
                    reachedCore = true;
                    break;
                }
            }
        }

        fillEmptyPath(out, status, reachedCore, fieldReady, points, coverageCircles, false);
        return out;
    }

    private static Jval predictAirStraightLine(
        Tile spawn,
        List<CoreBlock.CoreBuild> defenderCores,
        List<TurretCoverageCircle> coverageCircles,
        int maxSteps
    ) {
        Jval out = JsonUtil.obj();
        out.put("predictionBasis", BASIS_AIR_STRAIGHT);
        out.put("movementType", "air");
        out.put("spawn", pointJson(spawn.x, spawn.y));

        CoreBlock.CoreBuild nearest = findNearestCore(spawn, defenderCores);
        if (nearest == null) {
            out.put("targetCore", Jval.NULL);
            out.put("distanceTiles", Jval.NULL);
            fillEmptyPath(out, STATUS_NO_TARGET_CORE, false, true, List.of(new GridPoint(spawn.x, spawn.y)), coverageCircles, true);
            return out;
        }

        int tx = nearest.tileX();
        int ty = nearest.tileY();
        Jval coreJson = JsonUtil.obj();
        coreJson.put("x", tx);
        coreJson.put("y", ty);
        coreJson.put("block", nearest.block == null ? "" : nearest.block.name);
        out.put("targetCore", coreJson);

        double dist = Math.hypot(tx - spawn.x, ty - spawn.y);
        out.put("distanceTiles", dist);

        List<GridPoint> points = traceLine(spawn.x, spawn.y, tx, ty, maxSteps);
        GridPoint last = points.isEmpty() ? null : points.get(points.size() - 1);
        boolean reached = last != null && last.x() == tx && last.y() == ty;
        String status = reached ? STATUS_REACHED_CORE : STATUS_MAX_STEPS;

        fillEmptyPath(out, status, reached, true, points, coverageCircles, true);
        return out;
    }

    private static void fillEmptyPath(
        Jval out,
        String pathStatus,
        boolean reachedCore,
        boolean fieldReady,
        List<GridPoint> points,
        List<TurretCoverageCircle> coverageCircles,
        boolean airPath
    ) {
        CoverageReport report = analyzePathCoverage(points, coverageCircles, airPath);
        out.put("pathStatus", pathStatus);
        out.put("reachedCore", reachedCore);
        out.put("fieldReady", fieldReady);
        out.put("stepCount", points.size());

        Jval stepsArr = JsonUtil.arr();
        for (GridPoint p : points) {
            stepsArr.add(pointJson(p.x(), p.y()));
        }
        out.put("steps", stepsArr);
        out.put("coveredSteps", report.coveredSteps());
        out.put("coverageRatio", report.coverageRatio());
        out.put("potentialCoveredSteps", report.potentialCoveredSteps());
        out.put("potentialCoverageRatio", report.potentialCoverageRatio());

        Jval uncoveredArr = JsonUtil.arr();
        for (UncoveredSegment seg : report.uncoveredSegments()) {
            Jval sObj = JsonUtil.obj();
            sObj.put("startIndex", seg.startIndex());
            sObj.put("endIndex", seg.endIndex());
            sObj.put("startX", seg.startX());
            sObj.put("startY", seg.startY());
            sObj.put("endX", seg.endX());
            sObj.put("endY", seg.endY());
            sObj.put("length", seg.length());
            uncoveredArr.add(sObj);
        }
        out.put("uncoveredSegments", uncoveredArr);

        Jval firepowerArr = JsonUtil.arr();
        for (TileFirepower fp : report.tileFirepower()) {
            Jval fObj = JsonUtil.obj();
            fObj.put("x", fp.x());
            fObj.put("y", fp.y());
            fObj.put("groundReadyCount", fp.groundReadyCount());
            fObj.put("airReadyCount", fp.airReadyCount());
            fObj.put("groundPotentialCount", fp.groundPotentialCount());
            fObj.put("airPotentialCount", fp.airPotentialCount());
            firepowerArr.add(fObj);
        }
        out.put("tileFirepower", firepowerArr);
    }

    private static Jval buildChecklist(
        Rules rules,
        Jval observation,
        Jval waveProjection,
        Jval pathReadiness,
        List<TurretSnapshot> turrets
    ) {
        Jval list = JsonUtil.arr();

        // 1. 电网检查（复用 PowerNetworkInspector.inspect 输出）
        Jval power = observation.get("power");
        int unconnectedCount = power != null && power.has("unconnectedPowerBuildings")
            ? power.get("unconnectedPowerBuildings").asArray().size
            : 0;
        int splitCount = power != null && power.has("suspectedSplits")
            ? power.get("suspectedSplits").asArray().size
            : 0;
        boolean lowSatisfaction = false;
        if (power != null && power.has("powerNetworks")) {
            for (Jval net : power.get("powerNetworks").asArray()) {
                if (net.has("satisfaction") && net.get("satisfaction").asFloat() < POWER_FULL_THRESHOLD) {
                    lowSatisfaction = true;
                    break;
                }
            }
        }
        String powerCheckStatus = (lowSatisfaction || unconnectedCount > 0 || splitCount > 0) ? "warn" : "pass";
        list.add(checklistItem(
            "power_network",
            powerCheckStatus,
            BASIS_SNAPSHOT,
            powerCheckStatus.equals("pass") ? "电网运行正常" : "电网存在欠压、未连网建筑或疑似拓扑分裂",
            "unconnected=" + unconnectedCount + ", suspectedSplits=" + splitCount + ", lowSatisfaction=" + lowSatisfaction
        ));

        // 2. 物品炮塔弹药状态
        int emptyAmmo = 0;
        int noPowerTurrets = 0;
        int lowPowerTurrets = 0;
        int unconnectedTurrets = 0;
        for (TurretSnapshot turret : turrets) {
            if ("no_ammo".equals(turret.statusReason())) emptyAmmo++;
            if ("no_power".equals(turret.statusReason())) noPowerTurrets++;
            if ("unconnected_power".equals(turret.statusReason())) unconnectedTurrets++;
            if (turret.lowPower()) lowPowerTurrets++;
        }
        list.add(checklistItem(
            "turret_ammo",
            emptyAmmo > 0 ? "warn" : "pass",
            BASIS_SNAPSHOT,
            emptyAmmo > 0 ? "存在空弹炮塔" : "全部已检炮塔均未出现空弹",
            "emptyAmmoTurrets=" + emptyAmmo
        ));

        // 3. 电力炮塔（含激光炮）供电状态
        String turretPowerStatus = (noPowerTurrets > 0 || unconnectedTurrets > 0)
            ? "fail"
            : (lowPowerTurrets > 0 ? "warn" : "pass");
        list.add(checklistItem(
            "turret_power",
            turretPowerStatus,
            BASIS_SNAPSHOT,
            turretPowerStatus.equals("pass") ? "电力炮塔供电就绪" : "存在无电、未连网或欠压电力炮塔",
            "noPower=" + noPowerTurrets + ", unconnected=" + unconnectedTurrets + ", lowPower=" + lowPowerTurrets
        ));

        // 4. 地面路径场就绪与覆盖率
        int notReady = pathReadiness.get("fieldNotReadyCount").asInt();
        int totalFlow = pathReadiness.get("totalFlowfieldPaths").asInt();
        Jval minGroundVal = pathReadiness.get("minGroundCoverageRatio");
        String groundStatus;
        String groundDetail;
        if (totalFlow == 0) {
            groundStatus = "unknown";
            groundDetail = "无刷怪点或未生成寻路任务";
        } else if (notReady > 0) {
            groundStatus = "warn";
            groundDetail = "fieldNotReadyCount=" + notReady + "/" + totalFlow;
        } else if (minGroundVal != null && !minGroundVal.isNull() && minGroundVal.asDouble() <= 0.0) {
            groundStatus = "fail";
            groundDetail = "minGroundCoverageRatio=0.0";
        } else if (minGroundVal != null && !minGroundVal.isNull() && minGroundVal.asDouble() < 0.5) {
            groundStatus = "warn";
            groundDetail = "minGroundCoverageRatio=" + minGroundVal.asDouble();
        } else {
            groundStatus = "pass";
            groundDetail = "minGroundCoverageRatio=" + (minGroundVal == null || minGroundVal.isNull() ? "null" : minGroundVal.asDouble());
        }
        list.add(checklistItem(
            "ground_path_coverage",
            groundStatus,
            BASIS_FLOWFIELD,
            "pass".equals(groundStatus) ? "地面路径已就绪且有有效火力覆盖" : "地面寻路未就绪或覆盖率偏低",
            groundDetail
        ));

        // 5. 对空覆盖检查（结合未来波次预测）
        boolean anyAirUpcoming = waveProjection.get("anyAirUpcoming").asBool();
        int airReadyCount = observation.get("turretSummary").get("airReadyCount").asInt();
        Jval minAirVal = pathReadiness.get("minAirCoverageRatio");
        String airStatus = "pass";
        String airSummary = "未来预测波次暂无空军或已具备对空火力";
        if (anyAirUpcoming && airReadyCount <= 0) {
            airStatus = "fail";
            airSummary = "未来预测波次包含空军，但当前无就绪对空炮塔";
        } else if (anyAirUpcoming && minAirVal != null && !minAirVal.isNull() && minAirVal.asDouble() <= 0.0) {
            airStatus = "warn";
            airSummary = "未来预测波次包含空军，但直线航路未被对空火力覆盖";
        }
        list.add(checklistItem(
            "anti_air_coverage",
            airStatus,
            BASIS_AIR_STRAIGHT,
            airSummary,
            "anyAirUpcoming=" + anyAirUpcoming + ", airReadyTurrets=" + airReadyCount
                + ", minAirCoverageRatio=" + (minAirVal == null || minAirVal.isNull() ? "null" : minAirVal.asDouble())
        ));

        // 6. 波次倒计时状态
        boolean timerEnabled = rules.waveTimer;
        list.add(checklistItem(
            "wave_countdown",
            timerEnabled ? "pass" : "unknown",
            BASIS_RULES_PROJECTION,
            timerEnabled ? "自动波次计时器已启用" : "自动波次计时器未启用，倒计时不可投影",
            "nextWave=" + waveProjection.get("nextWave").asInt()
                + ", countdownSeconds=" + (timerEnabled ? waveProjection.get("countdownSeconds").asFloat() : "null")
        ));

        // 7. randomWaveAI 不确定性提示
        if (rules.randomWaveAI) {
            list.add(checklistItem(
                "random_wave_ai",
                "warn",
                BASIS_FLOWFIELD,
                "已启用 randomWaveAI，原版寻路可能随机选择非核心目标",
                "pathPredictionUncertainty=high"
            ));
        }

        return list;
    }

    private static Jval checklistItem(String id, String status, String basis, String summary, String detail) {
        Jval obj = JsonUtil.obj();
        obj.put("id", id);
        obj.put("status", status);
        obj.put("basis", basis);
        obj.put("summary", summary);
        obj.put("detail", detail);
        return obj;
    }

    private static List<Tile> collectSpawns() {
        List<Tile> list = new ArrayList<>();
        if (Vars.spawner != null && Vars.spawner.getSpawns() != null) {
            for (Tile tile : Vars.spawner.getSpawns()) {
                if (tile != null) list.add(tile);
            }
        }
        list.sort(TILE_ORDER);
        return list;
    }

    private static List<CoreBlock.CoreBuild> collectCores(Team team) {
        List<CoreBlock.CoreBuild> list = new ArrayList<>();
        if (team == null || Vars.state == null || Vars.state.teams == null) return list;
        Teams.TeamData data = Vars.state.teams.get(team);
        if (data != null && data.cores != null) {
            for (CoreBlock.CoreBuild core : data.cores) {
                if (core != null && core.team == team) list.add(core);
            }
        }
        list.sort(BUILDING_ORDER);
        return list;
    }

    private static List<TurretSnapshot> collectTurrets(Team team) {
        List<Building> buildings = new ArrayList<>();
        if (team != null && Vars.state != null && Vars.state.teams != null) {
            Teams.TeamData data = Vars.state.teams.get(team);
            if (data != null && data.buildings != null) {
                for (Building building : data.buildings) {
                    if (building != null && building.team == team && building.block instanceof Turret && building instanceof Turret.TurretBuild) {
                        buildings.add(building);
                    }
                }
            }
        }
        buildings.sort(BUILDING_ORDER);

        List<TurretSnapshot> snapshots = new ArrayList<>(buildings.size());
        for (Building building : buildings) {
            snapshots.add(inspectTurret((Turret.TurretBuild)building, (Turret)building.block));
        }
        return snapshots;
    }

    private static TurretSnapshot inspectTurret(Turret.TurretBuild build, Turret block) {
        // 优先调用 TurretBuild.range()，以计入当前弹药带来的射程加成。
        float rangeWorld = build.range();
        float minRangeWorld = build.minRange();
        float rangeTiles = rangeWorld / Vars.tilesize;
        float minRangeTiles = minRangeWorld / Vars.tilesize;

        String turretKind = classifyTurretKind(build);
        boolean enabled = build.enabled;
        boolean canConsume = build.canConsume();
        boolean requiresPower = block.consumesPower || block.consPower != null;
        boolean powerConnected = build.power != null && build.power.graph != null;
        Float powerStatus = build.power == null ? null : build.power.status;
        Integer powerGraphId = powerConnected ? build.power.graph.getID() : null;
        boolean powerSufficient = !requiresPower || (powerConnected && powerStatus != null && powerStatus > POWER_READY_THRESHOLD);
        boolean lowPower = requiresPower && powerConnected && powerStatus != null
            && powerStatus > POWER_READY_THRESHOLD && powerStatus < POWER_FULL_THRESHOLD;

        int totalAmmo = build.totalAmmo;
        boolean vanillaHasAmmo;
        boolean hasAmmo;
        boolean canFire;
        String statusReason;

        if (build instanceof ItemTurret.ItemTurretBuild itemBuild) {
            boolean readOnlyAmmo = totalAmmo > 0 && readOnlyItemHasAmmo(itemBuild, block);
            vanillaHasAmmo = readOnlyAmmo;
            hasAmmo = totalAmmo > 0 && readOnlyAmmo;
            canFire = enabled && hasAmmo && powerSufficient && canConsume;
            if (!enabled) {
                statusReason = "disabled";
            } else if (totalAmmo <= 0 || !hasAmmo) {
                statusReason = "no_ammo";
            } else if (requiresPower && !powerConnected) {
                statusReason = "unconnected_power";
            } else if (!powerSufficient) {
                statusReason = "no_power";
            } else if (!canConsume) {
                statusReason = "missing_consumable";
            } else if (lowPower) {
                statusReason = "low_power_degraded";
            } else {
                statusReason = "ready";
            }
        } else if (build instanceof PowerTurret.PowerTurretBuild powerBuild) {
            // 原版 PowerTurretBuild.hasAmmo() 恒返回 true，必须结合电力连接与 power.status 判定是否可开火。
            vanillaHasAmmo = powerBuild.hasAmmo();
            boolean powerReady = powerConnected && powerStatus != null && powerStatus > POWER_READY_THRESHOLD;
            hasAmmo = vanillaHasAmmo && powerReady;
            canFire = enabled && powerReady && canConsume;
            if (!enabled) {
                statusReason = "disabled";
            } else if (!powerConnected) {
                statusReason = "unconnected_power";
            } else if (!powerReady) {
                statusReason = "no_power";
            } else if (!canConsume) {
                statusReason = "missing_consumable";
            } else if (lowPower) {
                statusReason = "low_power_degraded";
            } else {
                statusReason = "ready";
            }
        } else {
            vanillaHasAmmo = build.hasAmmo();
            hasAmmo = vanillaHasAmmo;
            canFire = enabled && hasAmmo && powerSufficient && canConsume;
            if (!enabled) {
                statusReason = "disabled";
            } else if (requiresPower && !powerConnected) {
                statusReason = "unconnected_power";
            } else if (!powerSufficient) {
                statusReason = "no_power";
            } else if (!hasAmmo) {
                statusReason = "no_ammo";
            } else if (!canConsume) {
                statusReason = "missing_consumable";
            } else if (lowPower) {
                statusReason = "low_power_degraded";
            } else {
                statusReason = "ready";
            }
        }

        float estimatedDps = canFire ? build.estimateDps() : 0f;
        return new TurretSnapshot(
            build.tileX(),
            build.tileY(),
            block.name == null ? "" : block.name,
            turretKind,
            block.range,
            rangeWorld,
            rangeTiles,
            minRangeWorld,
            minRangeTiles,
            block.targetGround,
            block.targetAir,
            block.targetBlocks,
            enabled,
            totalAmmo,
            hasAmmo,
            vanillaHasAmmo,
            requiresPower,
            powerConnected,
            powerStatus,
            powerGraphId,
            powerSufficient,
            lowPower,
            canConsume,
            canFire,
            statusReason,
            estimatedDps
        );
    }

    /**
     * 对 ItemTurretBuild 做无副作用弹药就绪检查：
     * 原版 TurretBuild.hasAmmo() 在 ammo.size >= 2 且栈顶不足一发时会执行 Seq.swap 重排列表；
     * 此处仅在无 swap 分支时调用原版 hasAmmo()，否则按等价只读逻辑扫描 ammo。
     */
    private static boolean readOnlyItemHasAmmo(ItemTurret.ItemTurretBuild build, Turret block) {
        if (build.ammo == null || build.ammo.size == 0) {
            return build.canConsume() && build.cheating();
        }
        Turret.AmmoEntry top = build.ammo.peek();
        if (build.ammo.size < 2 || (top != null && top.amount >= block.ammoPerShot)) {
            return build.hasAmmo();
        }
        if (!build.canConsume()) return false;
        if (build.cheating()) return true;
        for (int i = 0; i < build.ammo.size; i++) {
            Turret.AmmoEntry entry = build.ammo.get(i);
            if (entry != null && entry.amount >= block.ammoPerShot) {
                return true;
            }
        }
        return false;
    }

    private static String classifyTurretKind(Turret.TurretBuild build) {
        if (build instanceof ItemTurret.ItemTurretBuild) return "item";
        if (build instanceof LaserTurret.LaserTurretBuild) return "laser";
        if (build instanceof PowerTurret.PowerTurretBuild) return "power";
        if (build instanceof LiquidTurret.LiquidTurretBuild) return "liquid";
        if (build instanceof ContinuousTurret.ContinuousTurretBuild) return "continuous";
        return "other";
    }

    private static boolean isDefenderCoreTile(Tile tile, List<CoreBlock.CoreBuild> defenderCores) {
        if (tile == null || defenderCores.isEmpty()) return false;
        if (tile.build instanceof CoreBlock.CoreBuild core) {
            for (CoreBlock.CoreBuild target : defenderCores) {
                if (core == target) return true;
            }
        }
        return false;
    }

    private static CoreBlock.CoreBuild findNearestCore(Tile spawn, List<CoreBlock.CoreBuild> cores) {
        CoreBlock.CoreBuild best = null;
        int bestDistSq = Integer.MAX_VALUE;
        for (CoreBlock.CoreBuild core : cores) {
            int dx = core.tileX() - spawn.x;
            int dy = core.tileY() - spawn.y;
            int distSq = dx * dx + dy * dy;
            if (distSq < bestDistSq) {
                bestDistSq = distSq;
                best = core;
            }
        }
        return best;
    }

    private static float resolveWaveTimeMultiplier() {
        if (Vars.state == null || !Vars.state.isCampaign()) return 1f;
        try {
            if (Vars.state.getPlanet() != null
                && Vars.state.getPlanet().campaignRules != null
                && Vars.state.getPlanet().campaignRules.difficulty != null) {
                return Vars.state.getPlanet().campaignRules.difficulty.waveTimeMultiplier;
            }
        } catch (RuntimeException ignored) {
            // 战役元数据缺失时回退为 1 倍率，避免只读检查抛出异常。
        }
        return 1f;
    }

    private static Jval pointJson(int x, int y) {
        Jval obj = JsonUtil.obj();
        obj.put("x", x);
        obj.put("y", y);
        return obj;
    }
}

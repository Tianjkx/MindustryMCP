package mindustrymcp;

import arc.struct.IntSet;
import arc.struct.ObjectIntMap;
import arc.struct.ObjectMap;
import arc.struct.Seq;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.SpawnGroup;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.gen.Groups;
import mindustry.gen.Unit;
import mindustry.type.Item;
import mindustry.type.Liquid;
import mindustry.world.Tile;
import mindustry.world.blocks.defense.Wall;
import mindustry.world.blocks.defense.turrets.BaseTurret;
import mindustry.world.blocks.defense.turrets.Turret;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.power.PowerGraph;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.storage.CoreBlock;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Phase 2 面向 LLM 的空间感知处理器：
 * 地图总览（含矿脉 BFS 聚类与 ASCII 地图）、区域切片查询、建筑/单位聚合查询、塔防威胁分析。
 */
public final class SpatialHandlers {
    private static final int MAX_QUERY_AREA = 1600; // 单次 query_area 最大 40x40 格，防止爆上下文
    private static final int MAX_OVERVIEW_DIM = 64;
    private static final int[] DX = {1, -1, 0, 0};
    private static final int[] DY = {0, 0, 1, -1};

    private SpatialHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("get_map_overview", SpatialHandlers::getMapOverview);
        dispatcher.register("query_area", SpatialHandlers::queryArea);
        dispatcher.register("get_buildings", SpatialHandlers::getBuildings);
        dispatcher.register("get_units", SpatialHandlers::getUnits);
        dispatcher.register("get_threats", SpatialHandlers::getThreats);
        dispatcher.register("inspect_power_network", SpatialHandlers::inspectPowerNetwork);
        dispatcher.register("get_factories", SpatialHandlers::getFactories);
        dispatcher.register("get_defense_status", SpatialHandlers::getDefenseStatus);
    }

    private record OreCluster(
        String item,
        int tileCount,
        int centerX,
        int centerY,
        int minX,
        int minY,
        int maxX,
        int maxY,
        float distanceToCore
    ) {}

    private static Jval getMapOverview(Jval params) {
        ensureInGame();
        int width = Vars.world.width();
        int height = Vars.world.height();
        int maxAsciiDim = clamp(JsonUtil.getInt(params, "maxAsciiSize", 48), 16, MAX_OVERVIEW_DIM);
        int minClusterSize = clamp(JsonUtil.getInt(params, "minClusterSize", 4), 1, 50);
        int maxClustersPerOre = clamp(JsonUtil.getInt(params, "maxClustersPerOre", 5), 1, 20);

        Team defaultTeam = Vars.state.rules.defaultTeam;
        Teams.TeamData teamData = Vars.state.teams.get(defaultTeam);
        CoreBlock.CoreBuild primaryCore = (teamData != null && teamData.hasCore()) ? teamData.core() : null;
        int refX = primaryCore != null ? primaryCore.tileX() : width / 2;
        int refY = primaryCore != null ? primaryCore.tileY() : height / 2;

        // 核心位置列表
        Jval coresArr = JsonUtil.arr();
        for (Teams.TeamData td : Vars.state.teams.getActive()) {
            for (CoreBlock.CoreBuild c : td.cores) {
                Jval cObj = JsonUtil.obj();
                cObj.put("team", td.team.name);
                cObj.put("x", c.tileX());
                cObj.put("y", c.tileY());
                cObj.put("block", c.block.name);
                cObj.put("health", round2(c.health));
                cObj.put("maxHealth", round2(c.maxHealth));
                coresArr.add(cObj);
            }
        }

        // 敌军刷怪点列表
        Jval spawnsArr = JsonUtil.arr();
        Seq<Tile> spawns = Vars.spawner.getSpawns();
        for (Tile sp : spawns) {
            Jval sObj = JsonUtil.obj();
            sObj.put("x", sp.x);
            sObj.put("y", sp.y);
            sObj.put("distanceToCore", round2(dist(sp.x, sp.y, refX, refY)));
            sObj.put("directionFromCore", compassDirection(refX, refY, sp.x, sp.y));
            spawnsArr.add(sObj);
        }

        // 矿脉 BFS 连通聚类（按距主核心距离排序）
        Jval oreClustersObj = buildOreClusters(width, height, refX, refY, minClusterSize, maxClustersPerOre);

        // 生成降采样 ASCII 概览图（y 轴从上到下，即高 y 在前，符合地图坐标习惯）
        int step = Math.max(1, (int) Math.ceil(Math.max(width, height) / (double) maxAsciiDim));
        int cols = (int) Math.ceil(width / (double) step);
        int rows = (int) Math.ceil(height / (double) step);

        Jval asciiLines = JsonUtil.arr();
        for (int ry = rows - 1; ry >= 0; ry--) {
            StringBuilder line = new StringBuilder(cols);
            int y0 = ry * step;
            int y1 = Math.min(height, y0 + step);
            for (int rx = 0; rx < cols; rx++) {
                int x0 = rx * step;
                int x1 = Math.min(width, x0 + step);
                line.append(sampleCellChar(x0, y0, x1, y1, defaultTeam, spawns));
            }
            asciiLines.add(line.toString());
        }

        Jval res = JsonUtil.obj();
        res.put("mapName", Vars.state.map == null ? "" : Vars.state.map.plainName());
        res.put("width", width);
        res.put("height", height);
        res.put("coordinateNote", "原点(0,0)在左下角；x 向右递增，y 向上递增。ASCII 行顺序为从顶(高 y)到底(低 y)。");
        res.put("asciiStep", step);
        res.put("asciiCols", cols);
        res.put("asciiRows", rows);
        res.put("legend", "C=己方核心, E=敌方核心/建筑, S=刷怪点, B=己方建筑, ?=归属未知的非空气方块, #=不可通行墙体, ~=深水/液体, c=铜, l=铅, k=煤, t=钛, h=钍, r=废料, s=沙, .=空地");
        res.put("asciiMap", asciiLines);
        res.put("cores", coresArr);
        res.put("spawns", spawnsArr);
        res.put("oreClusters", oreClustersObj);
        return res;
    }

    private static Jval queryArea(Jval params) {
        ensureInGame();
        int mapW = Vars.world.width();
        int mapH = Vars.world.height();
        int x = JsonUtil.getInt(params, "x", 0);
        int y = JsonUtil.getInt(params, "y", 0);
        int width = clamp(JsonUtil.getInt(params, "width", 16), 1, 40);
        int height = clamp(JsonUtil.getInt(params, "height", 16), 1, 40);
        String detailLevel = JsonUtil.getString(params, "detailLevel", "summary").toLowerCase(Locale.ROOT);

        if (width * height > MAX_QUERY_AREA) {
            throw new BridgeDispatcher.BridgeException(
                "AREA_TOO_LARGE",
                "查询面积超出上限 (" + MAX_QUERY_AREA + " 格)，请缩小 width/height。"
            );
        }

        int x0 = clamp(x, 0, mapW - 1);
        int y0 = clamp(y, 0, mapH - 1);
        int x1 = clamp(x0 + width, x0 + 1, mapW);
        int y1 = clamp(y0 + height, y0 + 1, mapH);

        Team defaultTeam = Vars.state.rules.defaultTeam;
        ObjectIntMap<String> oreCounts = new ObjectIntMap<>();
        ObjectIntMap<String> wallCounts = new ObjectIntMap<>();
        ObjectIntMap<String> floorCounts = new ObjectIntMap<>();
        IntSet seenBuilds = new IntSet();
        Jval buildingsArr = JsonUtil.arr();
        Jval asciiLines = JsonUtil.arr();
        Jval fullTiles = "full".equals(detailLevel) ? JsonUtil.arr() : null;

        int solidTiles = 0;
        int buildableEmptyTiles = 0;

        for (int ty = y1 - 1; ty >= y0; ty--) {
            StringBuilder row = new StringBuilder(x1 - x0);
            for (int tx = x0; tx < x1; tx++) {
                Tile tile = Vars.world.tile(tx, ty);
                if (tile == null) {
                    row.append(' ');
                    continue;
                }

                Item drop = tile.drop();
                if (drop != null) {
                    oreCounts.increment(drop.name, 0, 1);
                }
                if (tile.floor() != null) {
                    floorCounts.increment(tile.floor().name, 0, 1);
                }
                if (tile.solid() && tile.build == null && tile.block() != null) {
                    wallCounts.increment(tile.block().name, 0, 1);
                    solidTiles++;
                } else if (tile.build == null && !tile.solid() && !(tile.floor() != null && tile.floor().isDeep())) {
                    buildableEmptyTiles++;
                }

                if (tile.build != null && seenBuilds.add(tile.build.id)) {
                    buildingsArr.add(serializeBuilding(tile.build, false));
                }

                row.append(tileChar(tile, defaultTeam));

                if (fullTiles != null) {
                    Jval tObj = JsonUtil.obj();
                    tObj.put("x", tx);
                    tObj.put("y", ty);
                    tObj.put("floor", tile.floor() == null ? "" : tile.floor().name);
                    if (drop != null) tObj.put("ore", drop.name);
                    if (tile.block() != null && !"air".equals(tile.block().name) && tile.build == null) {
                        tObj.put("wall", tile.block().name);
                    }
                    if (tile.build != null) {
                        tObj.put("building", tile.build.block.name);
                        tObj.put("team", tile.build.team.name);
                    }
                    fullTiles.add(tObj);
                }
            }
            asciiLines.add(row.toString());
        }

        Jval res = JsonUtil.obj();
        res.put("x", x0);
        res.put("y", y0);
        res.put("width", x1 - x0);
        res.put("height", y1 - y0);
        res.put("solidWallTiles", solidTiles);
        res.put("buildableEmptyTiles", buildableEmptyTiles);
        res.put("legend", "C=核心, E=敌方建筑, S=刷怪点, B=己方建筑, ?=归属未知的非空气方块, #=墙体, ~=深水, c=铜, l=铅, k=煤, t=钛, h=钍, r=废料, s=沙, .=空地");
        res.put("asciiGrid", asciiLines);
        res.put("oreCounts", toIntMapObj(oreCounts));
        res.put("wallCounts", toIntMapObj(wallCounts));
        res.put("floorCounts", toIntMapObj(floorCounts));
        res.put("buildings", buildingsArr);
        if (fullTiles != null) {
            res.put("tiles", fullTiles);
        }
        return res;
    }

    private static Jval getBuildings(Jval params) {
        ensureInGame();
        String teamFilter = JsonUtil.getString(params, "team", "").trim().toLowerCase(Locale.ROOT);
        String blockFilter = JsonUtil.getString(params, "blockName", "").trim().toLowerCase(Locale.ROOT);
        String categoryFilter = JsonUtil.getString(params, "category", "").trim().toLowerCase(Locale.ROOT);
        boolean includeItems = JsonUtil.getBool(params, "includeItems", false);
        int limit = clamp(JsonUtil.getInt(params, "limit", 80), 1, 300);

        boolean hasBounds = params.has("x") && params.has("y") && params.has("width") && params.has("height");
        int bx0 = hasBounds ? JsonUtil.getInt(params, "x", 0) : 0;
        int by0 = hasBounds ? JsonUtil.getInt(params, "y", 0) : 0;
        int bx1 = hasBounds ? bx0 + JsonUtil.getInt(params, "width", 0) : Integer.MAX_VALUE;
        int by1 = hasBounds ? by0 + JsonUtil.getInt(params, "height", 0) : Integer.MAX_VALUE;

        Team targetTeam = null;
        if ("all".equals(teamFilter)) {
            targetTeam = null;
        } else if (teamFilter.isEmpty()) {
            targetTeam = Vars.state.rules.defaultTeam;
        } else {
            targetTeam = resolveTeam(teamFilter);
        }

        ObjectIntMap<String> byType = new ObjectIntMap<>();
        Jval itemsArr = JsonUtil.arr();
        int totalMatched = 0;

        // 使用 TeamData.buildings 而非 Groups.build：Mindustry 会将空闲休眠的传送带等建筑移出 Groups.build。
        Seq<Building> sourceBuildings = new Seq<>();
        if (targetTeam != null) {
            Teams.TeamData teamData = Vars.state.teams.get(targetTeam);
            if (teamData != null && teamData.buildings != null) {
                sourceBuildings.addAll(teamData.buildings);
            }
        } else {
            for (Team team : Team.all) {
                Teams.TeamData teamData = Vars.state.teams.get(team);
                if (teamData != null && teamData.buildings != null) {
                    sourceBuildings.addAll(teamData.buildings);
                }
            }
        }

        IntSet seenIds = new IntSet();
        for (Building b : sourceBuildings) {
            if (b == null || b.block == null || !seenIds.add(b.id)) continue;
            if (targetTeam != null && b.team != targetTeam) continue;
            if (!blockFilter.isEmpty() && !b.block.name.toLowerCase(Locale.ROOT).contains(blockFilter)) continue;
            if (!categoryFilter.isEmpty() && !b.block.category.name().equalsIgnoreCase(categoryFilter)) continue;
            if (hasBounds) {
                int tx = b.tileX();
                int ty = b.tileY();
                if (tx < bx0 || tx >= bx1 || ty < by0 || ty >= by1) continue;
            }
            totalMatched++;
            byType.increment(b.block.name, 0, 1);
            if (itemsArr.asArray().size < limit) {
                itemsArr.add(serializeBuilding(b, includeItems));
            }
        }

        Jval res = JsonUtil.obj();
        res.put("teamFilter", targetTeam == null ? "all" : targetTeam.name);
        res.put("totalCount", totalMatched);
        res.put("returnedCount", itemsArr.asArray().size);
        res.put("truncated", totalMatched > itemsArr.asArray().size);
        res.put("byType", toIntMapObj(byType));
        res.put("buildings", itemsArr);
        return res;
    }

    private static Jval getUnits(Jval params) {
        ensureInGame();
        String teamFilter = JsonUtil.getString(params, "team", "all").trim().toLowerCase(Locale.ROOT);
        String typeFilter = JsonUtil.getString(params, "unitType", "").trim().toLowerCase(Locale.ROOT);
        int limit = clamp(JsonUtil.getInt(params, "limit", 80), 1, 300);

        Team defaultTeam = Vars.state.rules.defaultTeam;
        ObjectIntMap<String> byType = new ObjectIntMap<>();
        ObjectIntMap<String> byTeam = new ObjectIntMap<>();
        Jval unitsArr = JsonUtil.arr();
        int totalMatched = 0;

        for (Unit u : Groups.unit) {
            if ("ally".equals(teamFilter) && u.team != defaultTeam) continue;
            if ("enemy".equals(teamFilter) && u.team == defaultTeam) continue;
            if (!"all".equals(teamFilter) && !"ally".equals(teamFilter) && !"enemy".equals(teamFilter)) {
                Team t = resolveTeam(teamFilter);
                if (u.team != t) continue;
            }
            if (!typeFilter.isEmpty() && !u.type.name.toLowerCase(Locale.ROOT).contains(typeFilter)) continue;

            totalMatched++;
            byTeam.increment(u.team.name, 0, 1);
            byType.increment(u.team.name + ":" + u.type.name, 0, 1);
            if (unitsArr.asArray().size < limit) {
                unitsArr.add(serializeUnit(u));
            }
        }

        Jval res = JsonUtil.obj();
        res.put("teamFilter", teamFilter);
        res.put("totalCount", totalMatched);
        res.put("returnedCount", unitsArr.asArray().size);
        res.put("truncated", totalMatched > unitsArr.asArray().size);
        res.put("byTeam", toIntMapObj(byTeam));
        res.put("byType", toIntMapObj(byType));
        res.put("units", unitsArr);
        return res;
    }

    private static Jval inspectPowerNetwork(Jval params) {
        ensureInGame();
        String teamName = JsonUtil.getString(params, "team", "").trim();
        Team team = teamName.isEmpty() ? Vars.state.rules.defaultTeam : resolveTeam(teamName);
        int memberLimit = JsonUtil.getInt(params, "memberLimit", PowerNetworkInspector.DEFAULT_MEMBER_LIMIT);
        return PowerNetworkInspector.inspect(team, memberLimit);
    }

    private static Jval getFactories(Jval params) {
        ensureInGame();
        Jval pending = FactoryStatusReader.readPendingPlans();
        Jval result = JsonUtil.obj();
        result.put("factories", FactoryStatusReader.readFactories());
        result.put("pendingPlans", pending.get("pendingPlans"));
        result.put("pendingPlansAvailable", pending.get("available"));
        result.put("pendingPlansReason", pending.get("reason"));
        result.put("pendingPlanCount", pending.get("pendingPlanCount"));
        if (pending.has("unitId")) result.put("unitId", pending.get("unitId"));
        return result;
    }

    private static Jval getDefenseStatus(Jval params) {
        ensureInGame();
        String teamName = JsonUtil.getString(params, "team", "").trim();
        Team team = teamName.isEmpty() ? Vars.state.rules.defaultTeam : resolveTeam(teamName);
        int memberLimit = JsonUtil.getInt(params, "memberLimit", PowerNetworkInspector.DEFAULT_MEMBER_LIMIT);
        Teams.TeamData teamData = Vars.state.teams.get(team);

        int turretCount = 0;
        int turretsWithAmmo = 0;
        int turretsWithoutAmmo = 0;
        int turretsAmmoStatusUnknown = 0;
        int wallCount = 0;
        List<Building> emptyAmmoTurrets = new ArrayList<>();
        if (teamData != null) {
            for (Building building : teamData.buildings) {
                if (building.block instanceof BaseTurret) {
                    turretCount++;
                    if (building instanceof Turret.TurretBuild turret) {
                        if (turret.hasAmmo()) {
                            turretsWithAmmo++;
                        } else {
                            turretsWithoutAmmo++;
                            emptyAmmoTurrets.add(building);
                        }
                    } else {
                        turretsAmmoStatusUnknown++;
                    }
                }
                if (building.block instanceof Wall) wallCount++;
            }
        }

        emptyAmmoTurrets.sort(Comparator
            .comparingInt((Building building) -> building.tileY())
            .thenComparingInt(building -> building.tileX())
            .thenComparing(building -> building.block.name));
        Jval emptyAmmoTurretsJson = JsonUtil.arr();
        for (Building building : emptyAmmoTurrets) {
            Jval row = JsonUtil.obj();
            row.put("block", building.block.name);
            row.put("x", building.tileX());
            row.put("y", building.tileY());
            row.put("totalAmmo", ((Turret.TurretBuild) building).totalAmmo);
            emptyAmmoTurretsJson.add(row);
        }

        Jval result = JsonUtil.obj();
        result.put("team", team.name);
        result.put("turrets", turretCount);
        result.put("turretsWithAmmo", turretsWithAmmo);
        result.put("turretsWithoutAmmo", turretsWithoutAmmo);
        result.put("turretsAmmoStatusUnknown", turretsAmmoStatusUnknown);
        result.put("emptyAmmoTurrets", emptyAmmoTurretsJson);
        result.put("walls", wallCount);
        result.put("powerNetworkSummary", PowerNetworkInspector.inspect(team, memberLimit));
        return result;
    }

    private static Jval getThreats(Jval params) {
        ensureInGame();
        int futureWaves = clamp(JsonUtil.getInt(params, "futureWaves", 5), 1, 15);
        Team defaultTeam = Vars.state.rules.defaultTeam;
        Teams.TeamData allyData = Vars.state.teams.get(defaultTeam);
        CoreBlock.CoreBuild core = (allyData != null && allyData.hasCore()) ? allyData.core() : null;
        float coreX = core != null ? core.tileX() : Vars.world.width() / 2f;
        float coreY = core != null ? core.tileY() : Vars.world.height() / 2f;

        // 统计存活敌军及距离主核心最近的 8 个敌军
        ObjectIntMap<String> activeEnemyTypes = new ObjectIntMap<>();
        List<Unit> enemies = new ArrayList<>();
        int flyingEnemies = 0;
        for (Unit u : Groups.unit) {
            if (u.team == defaultTeam) continue;
            enemies.add(u);
            activeEnemyTypes.increment(u.type.name, 0, 1);
            if (u.type.flying) flyingEnemies++;
        }
        enemies.sort(Comparator.comparingDouble(u -> dist(u.tileX(), u.tileY(), coreX, coreY)));

        Jval nearestArr = JsonUtil.arr();
        for (int i = 0; i < Math.min(8, enemies.size()); i++) {
            Unit u = enemies.get(i);
            Jval uObj = serializeUnit(u);
            uObj.put("distanceToCore", round2(dist(u.tileX(), u.tileY(), coreX, coreY)));
            uObj.put("directionFromCore", compassDirection(coreX, coreY, u.tileX(), u.tileY()));
            nearestArr.add(uObj);
        }

        // 刷怪点概要
        Jval spawnsArr = JsonUtil.arr();
        for (Tile sp : Vars.spawner.getSpawns()) {
            Jval sObj = JsonUtil.obj();
            sObj.put("x", sp.x);
            sObj.put("y", sp.y);
            sObj.put("distanceToCore", round2(dist(sp.x, sp.y, coreX, coreY)));
            sObj.put("directionFromCore", compassDirection(coreX, coreY, sp.x, sp.y));
            spawnsArr.add(sObj);
        }

        // 未来 N 波刷怪预测
        Jval upcoming = JsonUtil.arr();
        boolean upcomingHasFlying = false;
        if (Vars.state.rules.spawns != null && Vars.state.rules.spawns.size > 0) {
            int current = Math.max(1, Vars.state.wave);
            for (int w = current; w < current + futureWaves; w++) {
                Jval wObj = JsonUtil.obj();
                wObj.put("wave", w);
                boolean hasFlying = false;
                int waveTotal = 0;
                Jval groups = JsonUtil.arr();
                for (SpawnGroup g : Vars.state.rules.spawns) {
                    if (g.type == null) continue;
                    int spawned = g.getSpawned(w - 1);
                    if (spawned > 0) {
                        waveTotal += spawned;
                        if (g.type.flying) {
                            hasFlying = true;
                            upcomingHasFlying = true;
                        }
                        Jval gObj = JsonUtil.obj();
                        gObj.put("unit", g.type.name);
                        gObj.put("count", spawned);
                        gObj.put("flying", g.type.flying);
                        gObj.put("unitHealth", g.type.health);
                        groups.add(gObj);
                    }
                }
                wObj.put("totalUnits", waveTotal);
                wObj.put("hasFlying", hasFlying);
                wObj.put("groups", groups);
                upcoming.add(wObj);
            }
        }

        // 己方防线与电力网络概要
        int turrets = 0;
        int walls = 0;
        int drills = 0;
        IntSet seenGraphs = new IntSet();
        float powerProduced = 0f;
        float powerNeeded = 0f;
        float batteryStored = 0f;
        float batteryCap = 0f;

        if (allyData != null) {
            for (Building b : allyData.buildings) {
                if (b.block instanceof BaseTurret) turrets++;
                if (b.block instanceof Wall) walls++;
                if (b.block instanceof Drill) drills++;
                if (b.power != null && b.power.graph != null) {
                    PowerGraph g = b.power.graph;
                    if (seenGraphs.add(g.getID())) {
                        powerProduced += g.getPowerProduced() * 60f;
                        powerNeeded += g.getPowerNeeded() * 60f;
                        batteryStored += g.getBatteryStored();
                        batteryCap += g.getTotalBatteryCapacity();
                    }
                }
            }
        }

        Jval defense = JsonUtil.obj();
        defense.put("turrets", turrets);
        defense.put("walls", walls);
        defense.put("drills", drills);
        defense.put("powerNetworks", seenGraphs.size);
        defense.put("powerProducedPerSec", round2(powerProduced));
        defense.put("powerNeededPerSec", round2(powerNeeded));
        defense.put("powerNetPerSec", round2(powerProduced - powerNeeded));
        defense.put("batteryStored", round2(batteryStored));
        defense.put("batteryCapacity", round2(batteryCap));

        Jval res = JsonUtil.obj();
        res.put("wave", Vars.state.wave);
        res.put("waveTimeSeconds", round2(Vars.state.wavetime / 60f));
        res.put("activeEnemyCount", enemies.size());
        res.put("activeFlyingEnemies", flyingEnemies);
        res.put("activeEnemyTypes", toIntMapObj(activeEnemyTypes));
        res.put("nearestEnemies", nearestArr);
        res.put("spawns", spawnsArr);
        res.put("upcomingHasFlying", upcomingHasFlying);
        res.put("upcomingWaves", upcoming);
        res.put("allyDefenseSummary", defense);
        return res;
    }

    private static Jval buildOreClusters(
        int width,
        int height,
        int refX,
        int refY,
        int minClusterSize,
        int maxClustersPerOre
    ) {
        boolean[] visited = new boolean[width * height];
        ObjectMap<String, List<OreCluster>> byOre = new ObjectMap<>();
        ArrayDeque<Integer> queue = new ArrayDeque<>();

        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                int idx = y * width + x;
                if (visited[idx]) continue;

                Tile start = Vars.world.tile(x, y);
                if (start == null || start.build != null || start.solid()) {
                    visited[idx] = true;
                    continue;
                }
                Item drop = start.drop();
                if (drop == null) {
                    visited[idx] = true;
                    continue;
                }

                // BFS 聚合同种相邻矿脉
                visited[idx] = true;
                queue.clear();
                queue.add(idx);

                int count = 0;
                long sumX = 0;
                long sumY = 0;
                int minX = x, maxX = x, minY = y, maxY = y;

                while (!queue.isEmpty()) {
                    int cur = queue.poll();
                    int cx = cur % width;
                    int cy = cur / width;
                    count++;
                    sumX += cx;
                    sumY += cy;
                    if (cx < minX) minX = cx;
                    if (cx > maxX) maxX = cx;
                    if (cy < minY) minY = cy;
                    if (cy > maxY) maxY = cy;

                    for (int d = 0; d < 4; d++) {
                        int nx = cx + DX[d];
                        int ny = cy + DY[d];
                        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                        int nIdx = ny * width + nx;
                        if (visited[nIdx]) continue;
                        Tile nt = Vars.world.tile(nx, ny);
                        if (nt == null || nt.solid() || nt.drop() != drop) continue;
                        visited[nIdx] = true;
                        queue.add(nIdx);
                    }
                }

                if (count < minClusterSize) continue;
                int centerX = (int) Math.round(sumX / (double) count);
                int centerY = (int) Math.round(sumY / (double) count);
                OreCluster cluster = new OreCluster(
                    drop.name,
                    count,
                    centerX,
                    centerY,
                    minX,
                    minY,
                    maxX,
                    maxY,
                    dist(centerX, centerY, refX, refY)
                );
                byOre.get(drop.name, ArrayList::new).add(cluster);
            }
        }

        Jval out = JsonUtil.obj();
        for (ObjectMap.Entry<String, List<OreCluster>> entry : byOre.entries()) {
            entry.value.sort(Comparator.comparingDouble(OreCluster::distanceToCore));
            Jval arr = JsonUtil.arr();
            int limit = Math.min(maxClustersPerOre, entry.value.size());
            for (int i = 0; i < limit; i++) {
                OreCluster c = entry.value.get(i);
                Jval cObj = JsonUtil.obj();
                cObj.put("centerX", c.centerX());
                cObj.put("centerY", c.centerY());
                cObj.put("tiles", c.tileCount());
                cObj.put("distanceToCore", round2(c.distanceToCore()));
                cObj.put("directionFromCore", compassDirection(refX, refY, c.centerX(), c.centerY()));
                cObj.put("bounds", c.minX() + "," + c.minY() + ".." + c.maxX() + "," + c.maxY());
                arr.add(cObj);
            }
            out.put(entry.key, arr);
        }
        return out;
    }

    private static char sampleCellChar(int x0, int y0, int x1, int y1, Team defaultTeam, Seq<Tile> spawns) {
        boolean hasCore = false;
        boolean hasEnemyCore = false;
        boolean hasEnemyBuild = false;
        boolean hasSpawn = false;
        boolean hasAllyBuild = false;
        boolean hasUnknownBlock = false;
        int solidCount = 0;
        int deepCount = 0;
        int total = 0;
        Item oreSample = null;

        for (int y = y0; y < y1; y++) {
            for (int x = x0; x < x1; x++) {
                Tile t = Vars.world.tile(x, y);
                if (t == null) continue;
                total++;
                if (t.build != null) {
                    if (t.build instanceof CoreBlock.CoreBuild) {
                        if (t.build.team == defaultTeam) hasCore = true;
                        else hasEnemyCore = true;
                    } else if (t.build.team == defaultTeam) {
                        hasAllyBuild = true;
                    } else {
                        hasEnemyBuild = true;
                    }
                } else {
                    boolean nonAirBlock = hasNonAirBlock(t);
                    boolean deep = t.floor() != null && t.floor().isDeep();
                    if (t.solid()) solidCount++;
                    if (deep) deepCount++;
                    if (nonAirBlock) {
                        if (!t.solid() && !deep) hasUnknownBlock = true;
                    } else if (oreSample == null && t.drop() != null) {
                        oreSample = t.drop();
                    }
                }
            }
        }

        for (Tile sp : spawns) {
            if (sp.x >= x0 && sp.x < x1 && sp.y >= y0 && sp.y < y1) {
                hasSpawn = true;
                break;
            }
        }

        if (hasCore) return 'C';
        if (hasSpawn) return 'S';
        if (hasEnemyCore || hasEnemyBuild) return 'E';
        if (hasAllyBuild) return 'B';
        if (total > 0 && solidCount * 2 >= total) return '#';
        if (total > 0 && deepCount * 2 >= total) return '~';
        if (hasUnknownBlock) return '?';
        if (oreSample != null) return oreChar(oreSample);
        return '.';
    }

    private static char tileChar(Tile t, Team defaultTeam) {
        if (t.build != null) {
            if (t.build instanceof CoreBlock.CoreBuild) {
                return t.build.team == defaultTeam ? 'C' : 'E';
            }
            return t.build.team == defaultTeam ? 'B' : 'E';
        }
        if (t.solid()) return '#';
        if (t.floor() != null && t.floor().isDeep()) return '~';
        if (hasNonAirBlock(t)) return '?';
        Item drop = t.drop();
        if (drop != null) return oreChar(drop);
        return '.';
    }

    private static boolean hasNonAirBlock(Tile t) {
        return t.block() != null && !"air".equals(t.block().name);
    }

    private static char oreChar(Item item) {
        return switch (item.name) {
            case "copper" -> 'c';
            case "lead" -> 'l';
            case "coal" -> 'k';
            case "titanium" -> 't';
            case "thorium" -> 'h';
            case "scrap" -> 'r';
            case "sand" -> 's';
            default -> 'o';
        };
    }

    private static Jval serializeBuilding(Building b, boolean includeItems) {
        Jval obj = JsonUtil.obj();
        obj.put("id", b.id);
        obj.put("block", b.block.name);
        obj.put("team", b.team.name);
        obj.put("x", b.tileX());
        obj.put("y", b.tileY());
        obj.put("size", b.block.size);
        obj.put("rotation", b.rotation);
        obj.put("health", round2(b.health));
        obj.put("maxHealth", round2(b.maxHealth));
        obj.put("enabled", b.enabled);
        if (b.power != null) {
            obj.put("powerStatus", round2(b.power.status));
        }
        if (b instanceof Turret.TurretBuild tb) {
            obj.put("totalAmmo", tb.totalAmmo);
            obj.put("hasAmmo", tb.hasAmmo());
        }
        if (b instanceof ItemBridge.ItemBridgeBuild bridge && bridge.link == -1) {
            // 未链接的物品桥/液体桥（LiquidBridgeBuild 继承自 ItemBridgeBuild）默认 config() 会解包 -1 产生无效相对坐标，显式序列化为 null。
            obj.put("config", Jval.NULL);
        } else {
            Object cfg = b.config();
            if (cfg != null) {
                obj.put("config", String.valueOf(cfg));
            }
        }
        if (includeItems && b.items != null && b.items.total() > 0) {
            Jval items = JsonUtil.obj();
            b.items.each((item, amount) -> items.put(item.name, amount));
            obj.put("items", items);
        }
        if (includeItems && b.liquids != null && b.liquids.currentAmount() > 0.01f) {
            Liquid cur = b.liquids.current();
            if (cur != null) {
                obj.put("liquid", cur.name);
                obj.put("liquidAmount", round2(b.liquids.currentAmount()));
            }
        }
        return obj;
    }

    private static Jval serializeUnit(Unit u) {
        Jval obj = JsonUtil.obj();
        obj.put("id", u.id);
        obj.put("type", u.type.name);
        obj.put("team", u.team.name);
        obj.put("x", round2(u.x() / Vars.tilesize));
        obj.put("y", round2(u.y() / Vars.tilesize));
        obj.put("health", round2(u.health()));
        obj.put("maxHealth", round2(u.maxHealth()));
        obj.put("shield", round2(u.shield()));
        obj.put("flying", u.type.flying);
        obj.put("speed", round2(u.type.speed));
        return obj;
    }

    private static Jval toIntMapObj(ObjectIntMap<String> map) {
        Jval obj = JsonUtil.obj();
        for (ObjectIntMap.Entry<String> e : map.entries()) {
            obj.put(e.key, e.value);
        }
        return obj;
    }

    private static Team resolveTeam(String name) {
        String lower = name.trim().toLowerCase(Locale.ROOT);
        for (Team t : Team.all) {
            if (t.name.equalsIgnoreCase(lower) || String.valueOf(t.id).equals(lower)) {
                return t;
            }
        }
        throw new BridgeDispatcher.BridgeException("INVALID_TEAM", "未知阵营: " + name);
    }

    private static void ensureInGame() {
        if (Vars.state == null || Vars.state.isMenu()) {
            throw new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中，请先调用 load_map 加载地图。");
        }
    }

    private static float dist(float x1, float y1, float x2, float y2) {
        float dx = x2 - x1;
        float dy = y2 - y1;
        return (float) Math.sqrt(dx * dx + dy * dy);
    }

    private static String compassDirection(float fromX, float fromY, float toX, float toY) {
        float dx = toX - fromX;
        float dy = toY - fromY;
        if (Math.abs(dx) <= 3f && Math.abs(dy) <= 3f) return "center";
        String ns = dy > 3f ? "N" : (dy < -3f ? "S" : "");
        String ew = dx > 3f ? "E" : (dx < -3f ? "W" : "");
        if (ns.isEmpty() && ew.isEmpty()) {
            return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "E" : "W") : (dy >= 0 ? "N" : "S");
        }
        return ns + ew;
    }

    private static int clamp(int v, int min, int max) {
        return Math.max(min, Math.min(max, v));
    }

    private static float round2(float v) {
        return Math.round(v * 100f) / 100f;
    }
}

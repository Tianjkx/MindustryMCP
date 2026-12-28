package mindustrymcp;

import arc.struct.IntSet;
import arc.struct.ObjectIntMap;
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
import mindustry.world.blocks.defense.turrets.ItemTurret;
import mindustry.world.blocks.defense.turrets.Turret;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.Junction;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.GenericCrafter;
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

    private SmartPlannerHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("route_conveyor", params -> routeConveyor(dispatcher, params));
        dispatcher.register("auto_mine_vein", params -> autoMineVein(dispatcher, params));
        dispatcher.register("inspect_logistics", SmartPlannerHandlers::inspectLogistics);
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

        Block belt = requireBlock(beltName);
        if (!godMode && Vars.state.isCampaign() && !belt.unlockedNow()) {
            Jval locked = JsonUtil.obj();
            locked.put("routed", false);
            locked.put("reason", "BLOCK_LOCKED");
            locked.put("message", "方块 '" + belt.name + "' 尚未解锁，请先研究科技树。");
            return locked;
        }

        Block junction = allowJunction ? Vars.content.block("junction") : null;
        boolean canUseJunction = junction != null
            && (godMode || !Vars.state.isCampaign() || junction.unlockedNow())
            && !Vars.state.rules.isBanned(junction);

        List<Node> path = findAStarPath(x1, y1, x2, y2, team, belt, canUseJunction ? junction : null, false, null, null);
        if (path == null) {
            Jval fail = JsonUtil.obj();
            fail.put("routed", false);
            fail.put("reason", "NO_PATH_FOUND");
            fail.put("message", "未能找到从 (" + x1 + "," + y1 + ") 到 (" + x2 + "," + y2 + ") 的有效布线路径。");
            return fail;
        }

        if (dryRun) {
            return summarizePath(path, belt.name, true, 0, 0, remoteClient);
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
        String layoutMode = JsonUtil.getString(params, "layout", "comb").trim().toLowerCase(Locale.ROOT);

        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Team team = remoteClient ? Vars.player.team() : resolveTeam(JsonUtil.getString(params, "team", ""));
        boolean godMode = !remoteClient && dispatcher.isGodMode();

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
        if (!godMode && Vars.state.isCampaign() && !drillBlock.unlockedNow()) {
            Jval locked = JsonUtil.obj();
            locked.put("ok", false);
            locked.put("reason", "BLOCK_LOCKED");
            locked.put("message", "钻头 '" + drillBlock.name + "' 尚未解锁，请先研究科技树。");
            return locked;
        }

        Block belt = requireBlock(beltName);
        boolean beltAvailable = godMode || !Vars.state.isCampaign() || belt.unlockedNow();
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

        int searchCX = params.has("centerX") ? JsonUtil.getInt(params, "centerX", core.tileX()) : core.tileX();
        int searchCY = params.has("centerY") ? JsonUtil.getInt(params, "centerY", core.tileY()) : core.tileY();
        int searchRadius = Math.max(12, Math.min(80, JsonUtil.getInt(params, "searchRadius", 55)));

        // 1. 先锁定目标连通天然矿簇（BFS 穿过已建钻头，避免分母错位）
        Set<Long> cluster = findNearestOreCluster(ore, searchCX, searchCY, core.tileX(), core.tileY(), searchRadius);
        int clusterSize = cluster.size();

        // 统计本轮之前已覆盖该矿簇的矿格
        Set<Long> coveredOreTiles = new HashSet<>();
        for (long key : cluster) {
            Tile ct = Vars.world.tile(unpackX(key), unpackY(key));
            if (ct != null && ct.build != null && ct.build.team == team && ct.build.block instanceof Drill) {
                coveredOreTiles.add(key);
            }
        }

        // 默认使用「夹心梳状走廊钻头阵」：最大化 coveredOreTiles（钻头效率与覆盖矿格面积严格成正比）、
        // 笔直支线 + 单根主干总线，天然零死钻头、零回环、零对顶！
        if (!"legacy".equals(layoutMode) && fillCluster && clusterSize >= drill.size * drill.size) {
            Jval combRes = planAndBuildCombCluster(
                ore, drill, belt, junction, canUseJunction, beltAvailable,
                team, core, cluster, coveredOreTiles,
                targetX, targetY, minCoverage, maxDrills,
                connectToCore, remoteClient, godMode
            );
            if (combRes != null) {
                return combRes;
            }
        }

        // 2. 回退：原对齐候选阵列（适用于小矿簇或显式 layout="legacy"）
        List<int[]> planSites;
        if (fillCluster && clusterSize >= drill.size * drill.size) {
            planSites = planAlignedClusterArray(drill, ore, team, cluster, minCoverage, maxDrills, core.tileX(), core.tileY());
        } else {
            planSites = scoreDrillSites(drill, ore, team, searchCX, searchCY, core.tileX(), core.tileY(), searchRadius);
        }

        if (planSites.isEmpty()) {
            Jval none = JsonUtil.obj();
            none.put("ok", false);
            none.put("reason", "NO_VALID_DRILL_SITE");
            none.put("message", "半径 " + searchRadius + " 格内未找到可放置 " + drill.name + " 开采 " + ore.name + " 的合法位置。");
            return none;
        }

        // 3. 逐台「放钻头 + 立刻连通传送带」并维护虚拟预算与虚拟占位网格：
        //    即使在前台 BuildPlan 排队模式下，也严格预扣材料预算、避开已计划钻头/传送带，杜绝断头带与迎面对顶！
        boolean consume = !remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team);
        boolean trackBudget = !godMode && !Vars.state.rules.isInfiniteResources(team);
        ObjectIntMap<Item> budget = new ObjectIntMap<>();
        if (trackBudget) {
            core.items.each((item, amount) -> budget.put(item, amount));
        }
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient && (playerUnit == null || playerUnit.dead())) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }

        List<int[]> placedDrillRects = new ArrayList<>();
        Map<Long, Integer> virtualBeltDirs = new HashMap<>(); // pos -> dir (0..3), -1 表示 junction
        // 预加载当前世界中已有的本阵营传送带方向（仅作避撞与防对顶，不随意混矿汇流）
        Jval drillsArr = JsonUtil.arr();
        Jval routesArr = JsonUtil.arr();
        int drillSize = drill.size;
        int offset = -(drillSize - 1) / 2;

        // 本矿簇可汇流的传送带主干集合（避免铜铅混线）
        Set<Long> existingBelts = new HashSet<>();
        int skippedForBeltBudget = 0;
        int totalPlacedBelts = 0;
        int totalPlacedJunctions = 0;

        // 优先把离核心近的黄金位先放下并立刻铺好主干，后续远端钻头直接就近汇入！
        planSites.sort((a, b) -> {
            int da = a[3], db = b[3];
            if (da != db) return Integer.compare(da, db);
            return Integer.compare(b[2], a[2]);
        });

        for (int[] cand : planSites) {
            if (drillsArr.asArray().size >= maxDrills) break;
            int dx = cand[0];
            int dy = cand[1];
            int coverage = cand[2];
            if (coverage < minCoverage && drillsArr.asArray().size > 0) continue;

            int minX = dx + offset;
            int minY = dy + offset;
            if (overlapsAny(minX, minY, drillSize, placedDrillRects)) continue;
            if (!Build.validPlace(drill, team, dx, dy, 0)) continue;

            // 先检查预算：放完这台钻头之后必须还能付得起把它连回总线/核心的传送带！
            int routeGoalX = targetX;
            int routeGoalY = targetY;
            boolean merging = false;
            if (mergeToBelt && !existingBelts.isEmpty()) {
                int[] nearestBelt = findNearestBeltTarget(dx, dy, existingBelts, 12, targetX, targetY);
                if (nearestBelt != null) {
                    routeGoalX = nearestBelt[0];
                    routeGoalY = nearestBelt[1];
                    merging = true;
                }
            }

            List<Node> plannedPath = null;
            boolean alreadyConnected = isDrillAlreadyConnected(minX, minY, drillSize, team, existingBelts, virtualBeltDirs);
            if (connectToCore && beltAvailable && !alreadyConnected) {
                int[] bestExit = findBestDrillExit(minX, minY, drillSize, routeGoalX, routeGoalY, team, placedDrillRects, virtualBeltDirs);
                if (bestExit != null) {
                    int[] goalEdge = merging
                        ? new int[]{routeGoalX, routeGoalY}
                        : findAdjacentEdgeToTarget(routeGoalX, routeGoalY, bestExit[0], bestExit[1], team, placedDrillRects, virtualBeltDirs);
                    int gx = goalEdge != null ? goalEdge[0] : routeGoalX;
                    int gy = goalEdge != null ? goalEdge[1] : routeGoalY;
                    plannedPath = findAStarPath(
                        bestExit[0], bestExit[1], gx, gy,
                        team, belt, canUseJunction ? junction : null, merging,
                        placedDrillRects, virtualBeltDirs
                    );
                }
                // 如果这台钻头根本找不出任何出矿通道，跳过绝不堵死！
                if (plannedPath == null) {
                    continue;
                }
            }

            if (trackBudget) {
                // 计算 drill + plannedPath 的总铜/材料需求（含 remoteClient 虚拟预扣），不够就停止扩张！
                if (!canAffordDrillAndPath(budget, drill, plannedPath, belt, junction, merging, virtualBeltDirs)) {
                    skippedForBeltBudget++;
                    break;
                }
            }

            // 正式放置钻头
            Tile tile = Vars.world.tile(dx, dy);
            if (tile == null) continue;
            if (trackBudget) {
                deductRequirements(budget, drill.requirements);
            }
            if (remoteClient) {
                playerUnit.addBuild(new BuildPlan(dx, dy, 0, drill));
            } else {
                if (consume) core.items.remove(drill.requirements);
                Call.constructFinish(tile, drill, null, (byte) 0, team, null);
            }
            placedDrillRects.add(new int[]{minX, minY, drillSize});

            for (int oy = 0; oy < drillSize; oy++) {
                for (int ox = 0; ox < drillSize; ox++) {
                    Tile ot = Vars.world.tile(minX + ox, minY + oy);
                    if (ot != null && ot.drop() == ore) {
                        coveredOreTiles.add(packPos(ot.x, ot.y));
                    }
                }
            }

            Jval dObj = JsonUtil.obj();
            dObj.put("x", dx);
            dObj.put("y", dy);
            dObj.put("oreCoverage", coverage);
            dObj.put("maxCoverage", drillSize * drillSize);
            drillsArr.add(dObj);

            // 立刻把这台钻头的传送带铺下去，同步写入虚拟占位网格与虚拟预算！
            if (plannedPath != null) {
                Jval applied = applyPath(plannedPath, belt, junction, team, godMode, remoteClient, merging, virtualBeltDirs, trackBudget ? budget : null);
                applied.put("mergedToBelt", merging);
                routesArr.add(applied);
                totalPlacedBelts += applied.getInt("placedBelts", 0);
                totalPlacedJunctions += applied.getInt("placedJunctions", 0);
                for (Node n : plannedPath) {
                    long pk = packPos(n.x, n.y);
                    Tile pt = Vars.world.tile(n.x, n.y);
                    if (pt != null && pt.build != null && pt.build.block instanceof CoreBlock) continue;
                    if (pt != null && pt.build != null && (pt.build.block instanceof Conveyor || pt.build.block instanceof Junction)) {
                        existingBelts.add(pk);
                        virtualBeltDirs.putIfAbsent(pk, pt.build.block instanceof Junction ? -1 : (pt.build.rotation & 3));
                    } else if (remoteClient) {
                        existingBelts.add(pk);
                        virtualBeltDirs.putIfAbsent(pk, n.isJunction ? -1 : (n.dir & 3));
                    }
                }
            }
        }

        if (remoteClient && drillsArr.asArray().size > 0) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }

        float utilization = clusterSize > 0 ? round2((coveredOreTiles.size() * 100f) / clusterSize) : 0f;
        Jval res = JsonUtil.obj();
        res.put("ok", drillsArr.asArray().size > 0);
        res.put("ore", ore.name);
        res.put("drill", drill.name);
        res.put("fillCluster", fillCluster);
        res.put("clusterOreTiles", clusterSize);
        res.put("coveredOreTiles", coveredOreTiles.size());
        res.put("utilizationPercent", Math.min(100f, utilization));
        res.put("placedDrills", drillsArr.asArray().size);
        res.put("placedBelts", totalPlacedBelts);
        res.put("placedJunctions", totalPlacedJunctions);
        res.put("stoppedByBeltBudget", skippedForBeltBudget > 0);
        res.put("drills", drillsArr);
        res.put("routes", routesArr);
        res.put("clientMode", remoteClient);
        return res;
    }

    private static Jval inspectLogistics(Jval params) {
        ensureInGame();
        String teamName = JsonUtil.getString(params, "team", "");
        Team team = resolveTeam(teamName);
        int limit = Math.max(10, Math.min(200, JsonUtil.getInt(params, "limit", 60)));

        Jval drillNoOutput = JsonUtil.arr();
        Jval deadEndBelts = JsonUtil.arr();
        Jval unfedTurrets = JsonUtil.arr();
        Jval powerStarved = JsonUtil.arr();

        int totalDrills = 0;
        int totalBelts = 0;
        int totalTurrets = 0;
        int totalCrafters = 0;

        IntSet seen = new IntSet();
        for (Building b : Groups.build) {
            if (b.team != team || !seen.add(b.id)) continue;

            if (b.block instanceof Drill) {
                totalDrills++;
                boolean hasReceiver = false;
                for (Building prox : b.proximity) {
                    if (prox != null && prox.team == team && isValidBeltReceiver(prox)) {
                        hasReceiver = true;
                        break;
                    }
                }
                if (!hasReceiver && drillNoOutput.asArray().size < limit) {
                    addIssue(drillNoOutput, b, "DRILL_NO_OUTPUT", "钻头四周没有传送带/核心/容器接收产出");
                }
            } else if (b.block instanceof Conveyor) {
                totalBelts++;
                int nx = b.tileX() + DX[b.rotation & 3];
                int ny = b.tileY() + DY[b.rotation & 3];
                Tile next = Vars.world.tile(nx, ny);
                boolean ok = next != null && next.build != null && next.build.team == team && isValidBeltReceiver(next.build);
                // 检查对顶传送带
                boolean headOn = ok
                    && next.build.block instanceof Conveyor
                    && ((next.build.rotation & 3) == ((b.rotation + 2) & 3));
                if ((!ok || headOn) && deadEndBelts.asArray().size < limit) {
                    addIssue(
                        deadEndBelts,
                        b,
                        headOn ? "BELT_HEAD_ON" : "BELT_DEAD_END",
                        headOn ? "传送带与前方传送带迎面对顶" : "传送带前方悬空或撞墙（目标坐标 " + nx + "," + ny + "）"
                    );
                }
            } else if (b.block instanceof ItemTurret) {
                totalTurrets++;
                boolean empty = (b instanceof Turret.TurretBuild tb)
                    ? (tb.totalAmmo <= 0 && !tb.hasAmmo())
                    : (b.items == null || b.items.total() == 0);
                if (empty && unfedTurrets.asArray().size < limit) {
                    addIssue(unfedTurrets, b, "TURRET_NO_AMMO", "炮台当前 0 弹药，需接入弹药线或手动装弹");
                }
            } else if (b.block instanceof GenericCrafter) {
                totalCrafters++;
                if (b.block.hasPower && b.power != null && b.power.status < 0.25f && powerStarved.asArray().size < limit) {
                    addIssue(powerStarved, b, "LOW_POWER", "工厂供电严重不足 (status=" + round2(b.power.status) + ")");
                }
            }
        }

        Jval summary = JsonUtil.obj();
        summary.put("drills", totalDrills);
        summary.put("belts", totalBelts);
        summary.put("turrets", totalTurrets);
        summary.put("crafters", totalCrafters);
        summary.put("drillNoOutputCount", drillNoOutput.asArray().size);
        summary.put("deadEndBeltCount", deadEndBelts.asArray().size);
        summary.put("unfedTurretCount", unfedTurrets.asArray().size);
        summary.put("powerStarvedCount", powerStarved.asArray().size);

        Jval res = JsonUtil.obj();
        res.put("team", team.name);
        res.put("healthy",
            drillNoOutput.asArray().size == 0
                && deadEndBelts.asArray().size == 0
                && unfedTurrets.asArray().size == 0
                && powerStarved.asArray().size == 0
        );
        res.put("summary", summary);
        res.put("drillNoOutput", drillNoOutput);
        res.put("deadEndBelts", deadEndBelts);
        res.put("unfedTurrets", unfedTurrets);
        res.put("powerStarvedBuildings", powerStarved);
        return res;
    }

    /** 带转向惩罚、虚拟占位避撞、防迎面对顶与交叉器识别的 A* 布线搜索。 */
    private static List<Node> findAStarPath(
        int sx,
        int sy,
        int gx,
        int gy,
        Team team,
        Block belt,
        Block junction,
        boolean mergeGoal,
        List<int[]> reservedDrills,
        Map<Long, Integer> virtualBeltDirs
    ) {
        int w = Vars.world.width();
        int h = Vars.world.height();
        if (sx < 0 || sy < 0 || gx < 0 || gy < 0 || sx >= w || sy >= h || gx >= w || gy >= h) {
            return null;
        }
        if (reservedDrills != null && isInsideRects(sx, sy, reservedDrills)) {
            return null;
        }
        // 起点若已被本批传送带占用且不是汇流目标，直接拒绝避免覆盖朝向
        if (virtualBeltDirs != null && virtualBeltDirs.containsKey(packPos(sx, sy)) && !(mergeGoal && sx == gx && sy == gy)) {
            return null;
        }

        PriorityQueue<Node> open = new PriorityQueue<>(Comparator.comparingDouble(Node::f));
        Map<Long, Float> bestG = new HashMap<>();

        // 起点尝试四个初始朝向
        for (int d = 0; d < 4; d++) {
            float hCost = Math.abs(gx - sx) + Math.abs(gy - sy);
            Node n = new Node(sx, sy, d, 0f, hCost, false, null);
            long key = packKey(sx, sy, d);
            bestG.put(key, 0f);
            open.add(n);
        }

        int expanded = 0;
        while (!open.isEmpty() && expanded < MAX_ASTAR_NODES) {
            Node cur = open.poll();
            expanded++;

            // 抵达目标格本身，或已紧贴目标核心/接收建筑
            if ((cur.x == gx && cur.y == gy) || (!mergeGoal && isGoalAdjacentBuilding(cur.x, cur.y, gx, gy, team))) {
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
                    } else if (curr.x != gx || curr.y != gy) {
                        outDir = dirBetween(curr.x, curr.y, gx, gy);
                    }
                    oriented.add(new Node(curr.x, curr.y, outDir, curr.g, curr.f, curr.isJunction, null));
                }
                return oriented;
            }

            long curKey = packKey(cur.x, cur.y, cur.dir);
            if (cur.g > bestG.getOrDefault(curKey, Float.POSITIVE_INFINITY) + 0.001f) continue;

            for (int nd = 0; nd < 4; nd++) {
                // 不原地掉头
                if (nd == ((cur.dir + 2) & 3) && cur.parent != null) continue;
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
                if (vDir != null) {
                    if (isGoalTile && mergeGoal) {
                        // 汇流进入已有/已规划主干时，严禁迎面对顶！
                        if (vDir >= 0 && vDir == ((nd + 2) & 3)) continue;
                        // 允许侧面或顺向汇入
                    } else if (vDir == -1) {
                        stepJunction = true;
                        stepCost = 1.6f;
                    } else if (junction != null && (vDir & 1) != (nd & 1)) {
                        stepJunction = true;
                        stepCost = 2.6f;
                    } else {
                        continue;
                    }
                } else if (!isGoalTile) {
                    if (nt.solid() && nt.build == null) continue;
                    if (nt.floor() != null && nt.floor().isDeep()) continue;
                    if (nt.build != null) {
                        if (nt.build.team != team) continue;
                        if (nt.build.block instanceof CoreBlock) {
                            // 碰到核心直接视为抵达（目标若是核心）
                            if (Math.abs(nx - gx) <= 2 && Math.abs(ny - gy) <= 2) {
                                // 允许作为终点进入
                            } else {
                                continue;
                            }
                        } else if (nt.build.block instanceof Conveyor && junction != null) {
                            // 垂直穿越已有传送带时可自动替换为 junction 交叉器
                            int existingDir = nt.build.rotation & 3;
                            if ((existingDir & 1) != (nd & 1)) {
                                stepJunction = true;
                                stepCost = 2.6f;
                            } else {
                                continue;
                            }
                        } else if (nt.build.block instanceof Junction) {
                            stepJunction = true;
                            stepCost = 1.6f;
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

                // 尽量不要把起点放进刚穿过交叉器的同轴以外（防止拐弯交叉）
                if (cur.isJunction && nd != cur.dir) continue;

                float ng = cur.g + stepCost;
                long nKey = packKey(nx, ny, nd);
                if (ng < bestG.getOrDefault(nKey, Float.POSITIVE_INFINITY)) {
                    bestG.put(nKey, ng);
                    float hCost = Math.abs(gx - nx) + Math.abs(gy - ny);
                    open.add(new Node(nx, ny, nd, ng, ng + hCost, stepJunction, cur));
                }
            }
        }
        return null;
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

        int placedBelts = 0;
        int placedJunctions = 0;
        int skipped = 0;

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

            // 如果已经是同款交叉器或已规划同款交叉器，直接跳过
            if (tile.build != null && tile.build.block == placeBlock && placeBlock instanceof Junction) {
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
                if (playerUnit != null && !playerUnit.dead()) {
                    if (budget != null) deductRequirements(budget, placeBlock.requirements);
                    playerUnit.addBuild(new BuildPlan(n.x, n.y, n.dir, placeBlock));
                    if (virtualBeltDirs != null) {
                        virtualBeltDirs.put(pk, placeBlock == junction ? -1 : (n.dir & 3));
                    }
                    if (placeBlock == junction) placedJunctions++;
                    else placedBelts++;
                }
                continue;
            }

            // 交叉器覆盖已有垂直传送带时允许直接替换
            boolean allowReplace = n.isJunction && tile.build != null && tile.build.block instanceof Conveyor;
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
            }
            if (budget != null) {
                deductRequirements(budget, placeBlock.requirements);
            }
            Call.constructFinish(tile, placeBlock, null, (byte) n.dir, team, null);
            if (virtualBeltDirs != null) {
                virtualBeltDirs.put(pk, placeBlock == junction ? -1 : (n.dir & 3));
            }
            if (placeBlock == junction) placedJunctions++;
            else placedBelts++;
        }

        if (remoteClient && (placedBelts + placedJunctions) > 0) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }
        return summarizePath(path, belt.name, false, placedBelts, placedJunctions, remoteClient, skipped);
    }

    private static Jval summarizePath(
        List<Node> path,
        String beltName,
        boolean dryRun,
        int placedBelts,
        int placedJunctions,
        boolean remoteClient
    ) {
        return summarizePath(path, beltName, dryRun, placedBelts, placedJunctions, remoteClient, 0);
    }

    private static Jval summarizePath(
        List<Node> path,
        String beltName,
        boolean dryRun,
        int placedBelts,
        int placedJunctions,
        boolean remoteClient,
        int skipped
    ) {
        Jval res = JsonUtil.obj();
        res.put("routed", true);
        res.put("dryRun", dryRun);
        res.put("block", beltName);
        res.put("pathLength", path.size());
        res.put("placedBelts", placedBelts);
        res.put("placedJunctions", placedJunctions);
        res.put("skippedCount", skipped);
        res.put("clientMode", remoteClient);
        if (!path.isEmpty()) {
            res.put("start", path.get(0).x + "," + path.get(0).y);
            Node last = path.get(path.size() - 1);
            res.put("end", last.x + "," + last.y);
        }
        return res;
    }

    private static List<int[]> scoreDrillSites(
        Drill drill,
        Item ore,
        Team team,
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
                        if (t != null && t.drop() == ore) coverage++;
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

    private static boolean isGoalAdjacentBuilding(int x, int y, int gx, int gy, Team team) {
        Tile gt = Vars.world.tile(gx, gy);
        if (gt == null || gt.build == null || gt.build.team != team) return false;
        return Math.abs(x - gx) + Math.abs(y - gy) == 1 && isValidBeltReceiver(gt.build);
    }

    private static boolean isValidBeltReceiver(Building b) {
        if (b == null || b.block == null) return false;
        if (b.block instanceof CoreBlock) return true;
        if (b.block instanceof Conveyor) return true;
        if (b.block instanceof Junction) return true;
        if (b.block.hasItems && !(b.block instanceof Drill)) return true;
        String name = b.block.name;
        return name.contains("router") || name.contains("distributor") || name.contains("overflow") || name.contains("underflow") || name.contains("bridge");
    }

    private record CombPlan(
        boolean horizontal,
        int trunkCoord,
        int trunkFlowDir,
        int branchFlowDir,
        List<int[]> drills,          // [cx, cy, coverage, distSqToExit]
        Map<Long, Integer> belts,    // pos -> dir (支线 + 主干总线)
        int exitX,
        int exitY,
        int coveredOreTiles,
        int beltOnOreCount,
        String patternName
    ) {}

    /**
     * 夹心梳状走廊钻头阵（Sandwich Comb-Corridor Array）：
     * 枚举水平/竖直方向、相位偏移与排布模式（双排夹 1 格收集带 / 单排紧贴收集带），
     * 严格最大化 coveredOreTiles（钻头效率与覆盖矿格面积成线性正比），
     * 并输出笔直单向支线 + 1 根主干总线，最后仅调用 1 次 A* 连回核心/目标。
     */
    private static Jval planAndBuildCombCluster(
        Item ore,
        Drill drill,
        Block belt,
        Block junction,
        boolean canUseJunction,
        boolean beltAvailable,
        Team team,
        CoreBlock.CoreBuild core,
        Set<Long> cluster,
        Set<Long> alreadyCovered,
        int targetX,
        int targetY,
        int minCoverage,
        int maxDrills,
        boolean connectToCore,
        boolean remoteClient,
        boolean godMode
    ) {
        int size = drill.size;
        int offset = -(size - 1) / 2;
        int minX = Integer.MAX_VALUE, minY = Integer.MAX_VALUE;
        int maxX = Integer.MIN_VALUE, maxY = Integer.MIN_VALUE;
        for (long key : cluster) {
            int x = unpackX(key), y = unpackY(key);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
        int cxMid = (minX + maxX) / 2;
        int cyMid = (minY + maxY) / 2;

        CombPlan best = null;
        int bestScore = Integer.MIN_VALUE;

        // 枚举水平 (horizontal=true) 与竖直 (horizontal=false) 两个主方向
        for (boolean horizontal : new boolean[]{true, false}) {
            // 模式：0=双排夹心(D|B|DD|B|DD), 1=单排夹带(D|B|D|B), 2=双排夹心偏置(DD|B|DD|B)
            for (int mode = 0; mode < 3; mode++) {
                for (int phaseCross = 0; phaseCross < size; phaseCross++) {
                    for (int phaseAlong = 0; phaseAlong < size; phaseAlong++) {
                        CombPlan cand = evaluateCombCandidate(
                            horizontal, mode, phaseCross, phaseAlong,
                            ore, drill, belt, team, cluster, alreadyCovered,
                            minX, minY, maxX, maxY, cxMid, cyMid,
                            targetX, targetY, minCoverage, maxDrills
                        );
                        if (cand == null || cand.drills.isEmpty()) continue;
                        // 评分：绝对优先最大化覆盖矿格总数，其次减少占用矿格的传送带与总带长
                        int score = cand.coveredOreTiles * 100
                            - cand.beltOnOreCount * 6
                            - cand.belts.size()
                            + (mode != 1 ? 8 : 0); // 同分偏好更紧凑的双排夹心
                        if (score > bestScore) {
                            bestScore = score;
                            best = cand;
                        }
                    }
                }
            }
        }

        if (best == null) return null;

        boolean consume = !remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team);
        boolean trackBudget = !godMode && !Vars.state.rules.isInfiniteResources(team);
        ObjectIntMap<Item> budget = new ObjectIntMap<>();
        if (trackBudget) {
            core.items.each((item, amount) -> budget.put(item, amount));
        }
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient && (playerUnit == null || playerUnit.dead())) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }

        List<int[]> reservedDrills = new ArrayList<>();
        for (int[] d : best.drills) {
            reservedDrills.add(new int[]{d[0] + offset, d[1] + offset, size});
        }

        // 先计算唯一 1 条从主干出口 (exitX, exitY) 连回核心/目标的干线！
        Map<Long, Integer> reservedAllBelts = new HashMap<>(best.belts);
        List<Node> trunkToGoal = null;
        if (connectToCore && beltAvailable) {
            int[] goalEdge = findAdjacentEdgeToTarget(targetX, targetY, best.exitX, best.exitY, team, reservedDrills, reservedAllBelts);
            int gx = goalEdge != null ? goalEdge[0] : targetX;
            int gy = goalEdge != null ? goalEdge[1] : targetY;
            // 从出口紧邻下一格开始寻路，避免重复占住 exit 格本身
            int sx = best.exitX + DX[best.trunkFlowDir];
            int sy = best.exitY + DY[best.trunkFlowDir];
            Tile st = Vars.world.tile(sx, sy);
            boolean goalIsCoreOrDirect = (sx == gx && sy == gy)
                || (st != null && st.build != null && st.build.team == team && st.build.block instanceof CoreBlock);
            if (!goalIsCoreOrDirect) {
                trunkToGoal = findAStarPath(
                    sx, sy, gx, gy,
                    team, belt, canUseJunction ? junction : null, false,
                    reservedDrills, reservedAllBelts
                );
                if (trunkToGoal == null) {
                    // 尝试从出口本身寻路（允许朝任意方向拐离）
                    Map<Long, Integer> withoutExit = new HashMap<>(reservedAllBelts);
                    withoutExit.remove(packPos(best.exitX, best.exitY));
                    trunkToGoal = findAStarPath(
                        best.exitX, best.exitY, gx, gy,
                        team, belt, canUseJunction ? junction : null, false,
                        reservedDrills, withoutExit
                    );
                }
            }
        }

        // 预算校验：优先确保「能付得起全部主干 + 回核心干线 + 尽量多台钻头」；若钱不够，按距离出口由近到远裁剪钻头
        Jval drillsArr = JsonUtil.arr();
        int placedBelts = 0;
        int placedJunctions = 0;
        boolean stoppedByBudget = false;
        Set<Long> finalCovered = new HashSet<>(alreadyCovered);

        // 先放内部收集带与主干（仅当至少能放 1 台钻头时）
        if (trackBudget) {
            ObjectIntMap<Item> needTrunk = new ObjectIntMap<>();
            addPathRequirements(needTrunk, trunkToGoal, belt, junction, reservedAllBelts);
            for (long pk : best.belts.keySet()) {
                Tile bt = Vars.world.tile(unpackX(pk), unpackY(pk));
                if (bt != null && bt.build != null && bt.build.team == team
                    && (bt.build.block == belt || bt.build.block instanceof Junction)) continue;
                addReqs(needTrunk, belt.requirements);
            }
            // 若全量预算够则全放；不够则只放前 k 台钻头，并保证至少放得下 1 台
            if (!hasBudget(budget, needTrunk)) {
                // 连主干都付不起，直接返回 null 交给 legacy 或提示缺铜
                return null;
            }
            // 预扣主干 + 支线 + 回核心干线费用
            deductMap(budget, needTrunk);
        }

        // 按离出口由近到远尝试放入钻头
        List<int[]> sortedDrills = new ArrayList<>(best.drills);
        sortedDrills.sort((a, b) -> {
            if (b[2] != a[2]) return Integer.compare(b[2], a[2]);
            return Integer.compare(a[3], b[3]);
        });

        List<int[]> placedDrillsList = new ArrayList<>();
        for (int[] d : sortedDrills) {
            if (placedDrillsList.size() >= maxDrills) break;
            if (trackBudget) {
                ObjectIntMap<Item> dNeed = new ObjectIntMap<>();
                addReqs(dNeed, drill.requirements);
                if (!hasBudget(budget, dNeed)) {
                    stoppedByBudget = true;
                    break;
                }
                deductMap(budget, dNeed);
            }
            int dx = d[0], dy = d[1], cov = d[2];
            Tile tile = Vars.world.tile(dx, dy);
            if (tile == null) continue;
            if (remoteClient) {
                playerUnit.addBuild(new BuildPlan(dx, dy, 0, drill));
            } else {
                if (consume) core.items.remove(drill.requirements);
                Call.constructFinish(tile, drill, null, (byte) 0, team, null);
            }
            placedDrillsList.add(d);
            for (int oy = 0; oy < size; oy++) {
                for (int ox = 0; ox < size; ox++) {
                    Tile ot = Vars.world.tile(dx + offset + ox, dy + offset + oy);
                    if (ot != null && ot.drop() == ore) finalCovered.add(packPos(ot.x, ot.y));
                }
            }
            Jval dObj = JsonUtil.obj();
            dObj.put("x", dx);
            dObj.put("y", dy);
            dObj.put("oreCoverage", cov);
            dObj.put("maxCoverage", size * size);
            drillsArr.add(dObj);
        }

        if (placedDrillsList.isEmpty()) return null;

        // 铺设梳状收集支线与主干总线
        for (Map.Entry<Long, Integer> entry : best.belts.entrySet()) {
            int bx = unpackX(entry.getKey());
            int by = unpackY(entry.getKey());
            int dir = entry.getValue();
            Tile bt = Vars.world.tile(bx, by);
            if (bt == null) continue;
            if (bt.build != null && bt.build.team == team && bt.build.block instanceof CoreBlock) continue;
            if (bt.build != null && bt.build.team == team && bt.build.block == belt && (bt.build.rotation & 3) == dir) continue;
            if (remoteClient) {
                playerUnit.addBuild(new BuildPlan(bx, by, dir, belt));
                placedBelts++;
            } else {
                if (!Build.validPlace(belt, team, bx, by, dir)) continue;
                if (consume && !core.items.has(belt.requirements)) break;
                if (consume) core.items.remove(belt.requirements);
                Call.constructFinish(bt, belt, null, (byte) dir, team, null);
                placedBelts++;
            }
        }

        // 铺设唯一 1 条出口 -> 核心/目标 的干线
        Jval routesArr = JsonUtil.arr();
        if (trunkToGoal != null && !trunkToGoal.isEmpty()) {
            Jval applied = applyPath(trunkToGoal, belt, junction, team, godMode, remoteClient, false, null, null);
            routesArr.add(applied);
            placedBelts += applied.getInt("placedBelts", 0);
            placedJunctions += applied.getInt("placedJunctions", 0);
        }

        if (remoteClient) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }

        int clusterSize = cluster.size();
        float util = clusterSize > 0 ? round2((finalCovered.size() * 100f) / clusterSize) : 0f;
        Jval res = JsonUtil.obj();
        res.put("ok", true);
        res.put("layout", best.patternName);
        res.put("ore", ore.name);
        res.put("drill", drill.name);
        res.put("fillCluster", true);
        res.put("clusterOreTiles", clusterSize);
        res.put("coveredOreTiles", finalCovered.size());
        res.put("utilizationPercent", Math.min(100f, util));
        res.put("placedDrills", drillsArr.asArray().size);
        res.put("placedBelts", placedBelts);
        res.put("placedJunctions", placedJunctions);
        res.put("stoppedByBeltBudget", stoppedByBudget);
        res.put("drills", drillsArr);
        res.put("routes", routesArr);
        res.put("clientMode", remoteClient);
        return res;
    }

    private static CombPlan evaluateCombCandidate(
        boolean horizontal,
        int mode,
        int phaseCross,
        int phaseAlong,
        Item ore,
        Drill drill,
        Block belt,
        Team team,
        Set<Long> cluster,
        Set<Long> alreadyCovered,
        int minX, int minY, int maxX, int maxY,
        int cxMid, int cyMid,
        int targetX, int targetY,
        int minCoverage,
        int maxDrills
    ) {
        int size = drill.size;
        int offset = -(size - 1) / 2;
        int cMin = horizontal ? minY : minX;
        int cMax = horizontal ? maxY : maxX;
        int aMin = horizontal ? minX : minY;
        int aMax = horizontal ? maxX : maxY;

        // 决定主干总线放在哪一侧（靠近目标那一侧）
        boolean positiveSide = horizontal ? (targetX >= cxMid) : (targetY >= cyMid);
        int trunkCoord = positiveSide ? (aMax + 2) : (aMin - 2);
        int branchDir = horizontal ? (positiveSide ? 0 : 2) : (positiveSide ? 1 : 3);
        int trunkDir = horizontal ? (targetY >= cyMid ? 1 : 3) : (targetX >= cxMid ? 0 : 2);

        // 生成交叉轴上的钻头带 (drillBandStart) 与紧邻收集走廊 (corridorCoord)
        List<int[]> bands = new ArrayList<>(); // [drillStart, corridorCoord]
        int pos = cMin - phaseCross;
        int idx = 0;
        while (pos <= cMax + 1) {
            if (mode == 1) {
                // 单排夹单带: D | B | D | B
                bands.add(new int[]{pos, pos + size});
                pos += size + 1;
            } else if (mode == 0) {
                // 双排夹心: D | B | D D | B | D D
                if (idx == 0) {
                    bands.add(new int[]{pos, pos + size});
                    pos += size + 1;
                } else if (idx % 2 == 1) {
                    bands.add(new int[]{pos, pos - 1}); // 向上/左排吐进刚建的走廊
                    pos += size;
                } else {
                    bands.add(new int[]{pos, pos + size}); // 向下/右排吐进新走廊
                    pos += size + 1;
                }
            } else {
                // 双排夹心偏置: D D | B | D D | B
                if (idx % 2 == 0) {
                    bands.add(new int[]{pos, pos + size});
                    pos += size;
                } else {
                    bands.add(new int[]{pos + 1, pos}); // 等一下，留 1 格走廊在 pos+size 处，简化如下
                    pos += size + 1;
                }
            }
            idx++;
        }

        // 修正 mode == 2 避免交叠：直接用清晰的 (D, D, B) 步进
        if (mode == 2) {
            bands.clear();
            pos = cMin - phaseCross;
            while (pos <= cMax + 1) {
                bands.add(new int[]{pos, pos + size});
                bands.add(new int[]{pos + size + 1, pos + size});
                pos += size * 2 + 1;
            }
        }

        List<int[]> drills = new ArrayList<>();
        Set<Long> covered = new HashSet<>(alreadyCovered);
        Map<Long, Integer> belts = new HashMap<>();
        int beltOnOre = 0;

        int trunkMinAlong = Integer.MAX_VALUE;
        int trunkMaxAlong = Integer.MIN_VALUE;

        for (int[] b : bands) {
            int crossStart = b[0];
            int corr = b[1];
            int farAlong = positiveSide ? Integer.MAX_VALUE : Integer.MIN_VALUE;
            List<int[]> bandDrills = new ArrayList<>();

            for (int aStart = aMin - phaseAlong; aStart <= aMax + 1; aStart += size) {
                // 严禁任何钻头压到主干总线所在列/行
                if (positiveSide && aStart + size - 1 >= trunkCoord) continue;
                if (!positiveSide && aStart <= trunkCoord) continue;
                int cx = horizontal ? (aStart - offset) : (crossStart - offset);
                int cy = horizontal ? (crossStart - offset) : (aStart - offset);
                if (!Build.validPlace(drill, team, cx, cy, 0)) continue;
                int cov = 0;
                for (int oy = 0; oy < size; oy++) {
                    for (int ox = 0; ox < size; ox++) {
                        Tile t = Vars.world.tile(cx + offset + ox, cy + offset + oy);
                        if (t != null && t.drop() == ore) cov++;
                    }
                }
                if (cov < minCoverage) continue;
                bandDrills.add(new int[]{cx, cy, cov, 0});
                if (positiveSide) farAlong = Math.min(farAlong, aStart);
                else farAlong = Math.max(farAlong, aStart + size - 1);
            }

            if (bandDrills.isEmpty()) continue;

            // 校验这条笔直收集支线到 trunkCoord 是否全程无障碍（非墙/非深水/不穿钻头）
            int fromA = Math.min(farAlong, trunkCoord);
            int toA = Math.max(farAlong, trunkCoord);
            boolean branchOk = true;
            List<long[]> branchCells = new ArrayList<>();
            for (int a = fromA; a <= toA; a++) {
                int bx = horizontal ? a : corr;
                int by = horizontal ? corr : a;
                Tile bt = Vars.world.tile(bx, by);
                if (bt == null || (bt.solid() && bt.build == null) || (bt.floor() != null && bt.floor().isDeep())) {
                    branchOk = false;
                    break;
                }
                if (bt.build != null && (bt.build.team != team
                    || !(bt.build.block instanceof Conveyor || bt.build.block instanceof Junction || bt.build.block instanceof CoreBlock))) {
                    branchOk = false;
                    break;
                }
                branchCells.add(new long[]{bx, by});
            }
            if (!branchOk) continue;

            // 写入支线传送带（除 trunk 格交点留给主干方向）
            for (long[] cell : branchCells) {
                int bx = (int) cell[0], by = (int) cell[1];
                boolean isTrunk = horizontal ? (bx == trunkCoord) : (by == trunkCoord);
                long pk = packPos(bx, by);
                if (!isTrunk) {
                    if (!belts.containsKey(pk)) {
                        Tile bt = Vars.world.tile(bx, by);
                        if (bt != null && bt.drop() == ore) beltOnOre++;
                        belts.put(pk, branchDir);
                    }
                }
            }
            trunkMinAlong = Math.min(trunkMinAlong, corr);
            trunkMaxAlong = Math.max(trunkMaxAlong, corr);

            for (int[] d : bandDrills) {
                drills.add(d);
                for (int oy = 0; oy < size; oy++) {
                    for (int ox = 0; ox < size; ox++) {
                        Tile t = Vars.world.tile(d[0] + offset + ox, d[1] + offset + oy);
                        if (t != null && t.drop() == ore) covered.add(packPos(t.x, t.y));
                    }
                }
            }
        }

        if (drills.isEmpty() || trunkMinAlong > trunkMaxAlong) return null;

        // 生成唯一 1 根笔直主干总线，并检查是否可通行
        for (int c = trunkMinAlong; c <= trunkMaxAlong; c++) {
            int tx = horizontal ? trunkCoord : c;
            int ty = horizontal ? c : trunkCoord;
            Tile tt = Vars.world.tile(tx, ty);
            if (tt == null || (tt.solid() && tt.build == null) || (tt.floor() != null && tt.floor().isDeep())) {
                return null;
            }
            if (tt.build != null && (tt.build.team != team
                || !(tt.build.block instanceof Conveyor || tt.build.block instanceof Junction || tt.build.block instanceof CoreBlock))) {
                return null;
            }
            long pk = packPos(tx, ty);
            if (!belts.containsKey(pk) && tt.drop() == ore) beltOnOre++;
            belts.put(pk, trunkDir);
        }

        int exitCross = (trunkDir == 1 || trunkDir == 0) ? trunkMaxAlong : trunkMinAlong;
        int exitX = horizontal ? trunkCoord : exitCross;
        int exitY = horizontal ? exitCross : trunkCoord;

        // 记录每台钻头到出口的曼哈顿距离（预算裁剪时优先留离出口近的）
        for (int[] d : drills) {
            d[3] = Math.abs(d[0] - exitX) + Math.abs(d[1] - exitY);
        }

        String pName = (horizontal ? "comb-h-" : "comb-v-") + (mode == 1 ? "single" : "sandwich");
        return new CombPlan(
            horizontal, trunkCoord, trunkDir, branchDir,
            drills, belts, exitX, exitY, covered.size(), beltOnOre, pName
        );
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

    private static void addIssue(Jval arr, Building b, String code, String message) {
        Jval row = JsonUtil.obj();
        row.put("code", code);
        row.put("block", b.block.name);
        row.put("x", b.tileX());
        row.put("y", b.tileY());
        row.put("message", message);
        arr.add(row);
    }

    /** BFS 找出距离搜索中心最近的一整片连通矿簇（至少 3 格）。 */
    private static Set<Long> findNearestOreCluster(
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
        if (seedX < 0) return Collections.emptySet();

        Set<Long> cluster = new HashSet<>();
        java.util.ArrayDeque<int[]> q = new java.util.ArrayDeque<>();
        long seedKey = packPos(seedX, seedY);
        cluster.add(seedKey);
        q.add(new int[]{seedX, seedY});

        while (!q.isEmpty() && cluster.size() < 400) {
            int[] cur = q.poll();
            for (int d = 0; d < 4; d++) {
                int nx = cur[0] + DX[d];
                int ny = cur[1] + DY[d];
                if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                long k = packPos(nx, ny);
                if (cluster.contains(k)) continue;
                Tile nt = Vars.world.tile(nx, ny);
                if (nt == null || (nt.solid() && nt.build == null) || nt.drop() != ore) continue;
                cluster.add(k);
                q.add(new int[]{nx, ny});
            }
        }
        return cluster;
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
        int maxDrills,
        int coreX,
        int coreY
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

        // 大矿簇（>12格）强制使用留走廊布局（layout 1/2），确保每台钻头都天然紧贴笔直传送带主干，100%不堵死！
        int startLayout = cluster.size() > 12 ? 1 : 0;
        for (int layout = startLayout; layout < 3; layout++) {
            for (int py = 0; py < size; py++) {
                for (int px = 0; px < size; px++) {
                    List<int[]> candidate = new ArrayList<>();
                    int score = 0;

                    int startX = minX - px;
                    int startY = minY - py;
                    int colIdx = 0;
                    for (int bx = startX; bx <= maxX + 1; bx += size) {
                        // 纵向双排留走廊：每 2 列钻头后空 1 格给传送带主干
                        if (layout == 1 && colIdx > 0 && colIdx % 2 == 0) {
                            bx += 1;
                        }
                        int rowIdx = 0;
                        for (int by = startY; by <= maxY + 1; by += size) {
                            if (layout == 2 && rowIdx > 0 && rowIdx % 2 == 0) {
                                by += 1;
                            }
                            int cx = bx - offset;
                            int cy = by - offset;
                            if (Build.validPlace(drill, team, cx, cy, 0)) {
                                int cov = 0;
                                for (int oy = 0; oy < size; oy++) {
                                    for (int ox = 0; ox < size; ox++) {
                                        Tile t = Vars.world.tile(cx + offset + ox, cy + offset + oy);
                                        if (t != null && t.drop() == ore) cov++;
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
        // 若超过 maxDrills 截断
        if (bestPlan.size() > maxDrills) {
            return new ArrayList<>(bestPlan.subList(0, maxDrills));
        }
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
        Map<Long, Integer> virtualBeltDirs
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

    private static long packPos(int x, int y) {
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

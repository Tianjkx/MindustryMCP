package mindustrymcp;

import arc.util.Time;
import arc.util.Interval;
import arc.mock.MockGraphics;
import arc.Core;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.content.UnitTypes;
import mindustry.entities.units.BuildPlan;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.Player;
import mindustry.gen.Unit;
import mindustry.gen.UnitEntity;
import mindustry.net.Net;
import mindustry.world.blocks.distribution.Conveyor.ConveyorBuild;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.Drill.DrillBuild;
import mindustry.world.modules.LiquidModule;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.Random;
import java.util.Set;
import mindustrymcp.IndustrialOutletTrace.Facility;

import static mindustrymcp.IndustrialSnapshotSelfCheck.bridge;
import static mindustrymcp.IndustrialSnapshotSelfCheck.core;
import static mindustrymcp.JsonUtil.arr;
import static mindustrymcp.JsonUtil.obj;

/** 只使用官方内容、内存格子和同步 MockApplication，走真实主线程分发，不启动游戏。 */
public final class IndustrialExecutionSelfCheck {
    private static int assertions;
    private static Unit unit;
    private static float frameSeconds = 1f / 60f;
    private static final String SNAPSHOT = "get_industrial_execution_snapshot";
    private static final String PREVIEW = "preview_industrial";
    private static final String CONFIRM = "confirm_industrial";
    private static final String EXECUTE = "execute_industrial_segment";
    private static final String STATUS = "get_industrial_status";

    private IndustrialExecutionSelfCheck() {}

    public static void main(String[] args) throws Exception {
        initialize();
        if (args.length == 1 && args[0].equals("--wire")) {
            // 第二片同矿种的天然矿格使求解器可选出达到固定铜目标的两台气动钻。
            for (int x = 2; x <= 3; x++) for (int y = 8; y <= 9; y++) {
                Vars.world.tile(x, y).setOverlayQuiet(Blocks.oreCopper);
            }
            wire();
            return;
        }
        Jval snapshot = call(SNAPSHOT, request());
        check(snapshot.getInt("schemaVersion", 0) == 1 && snapshot.has("executionFacts"), "缺原生 V1 施工证据");
        check(snapshot.getBool("readOnly", false) && unit.plans.isEmpty(), "采样不得入队");
        if (args.length == 1 && args[0].equals("--throttle")) {
            throttle();
            System.out.println("INDUSTRIAL_THROTTLE_OK assertions=" + assertions);
            return;
        }
        authorization(snapshot);
        admission();
        superseded();
        interrupted();
        replanAfterDamage();
        powerAdmission();
        construction();
        failures();
        var child = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
            "-cp", System.getProperty("java.class.path"), IndustrialExecutionSelfCheck.class.getName(), "--throttle");
        child.environment().put(ActionThrottle.RATE_ENV, "1");
        child.environment().put(ActionThrottle.BURST_ENV, "3");
        check(child.inheritIO().start().waitFor() == 0, "真实节流子进程失败");
        System.out.println("INDUSTRIAL_EXECUTION_SELF_CHECK_OK assertions=" + assertions);
    }

    private static void initialize() {
        IndustrialSnapshotSelfCheck.initialize(16, 12, 12, 5);
        for (int x = 2; x <= 3; x++) for (int y = 5; y <= 6; y++) {
            Vars.world.tile(x, y).setOverlayQuiet(Blocks.oreCopper);
        }
        core.health = core.maxHealth = core.block.health;
        Core.graphics = new MockGraphics() {
            @Override public float getDeltaTime() { return frameSeconds; }
        };
        Vars.net = new Net(null);
        Vars.headless = false;
        unit = UnitEntity.create();
        unit.type = UnitTypes.alpha;
        unit.team = Team.sharded;
        Player local = Player.create();
        local.team(Team.sharded);
        local.unit(unit);
        Vars.player = local;
        Time.delta = 1f;
        PlanningExecutionHandlers.registerAll(bridge);
        ProductionStatsHandlers.registerAll(bridge);
        bridge.updateSessionSnapshot();
    }

    private static Jval request() {
        return obj().put("bounds", obj().put("x", 0).put("y", 0).put("width", 16).put("height", 12))
            .put("core", PlanningHandlers.coordinate(12, 5)).put("products", arr().add("item:copper"));
    }

    private static void reset() {
        bridge.invalidateWorldSession();
        unit.plans.clear();
        for (Building b : Team.sharded.data().buildings.copy()) if (b != core) IndustrialSnapshotSelfCheck.clear(b);
        for (var item : Vars.content.items()) core.items.set(item, 900);
        Vars.state.rules.buildCostMultiplier = 1;
        Vars.state.tick += 1;
        bridge.updateSessionSnapshot();
    }

    private static Jval manifest(Jval snapshot) {
        Jval facts = snapshot.get("executionFacts");
        String digest = facts.getString("evidenceId");
        Jval layout = obj().put("placements", arr()).put("links", arr());
        var drill = (Drill)Blocks.pneumaticDrill;
        double cycle = drill.getDrillTime(Items.copper);
        layout.get("placements").add(IndustrialSnapshotSelfCheck.placement("mine", drill.name, 2, 5)
            .put("resourceId", "item:copper"));
        String previous = "mine";
        Jval belts = arr(), rates = arr();
        for (int x = 4; x <= 10; x++) {
            String id = "belt" + x;
            layout.get("placements").add(IndustrialSnapshotSelfCheck.placement(id, "conveyor", x, 5));
            layout.get("links").add(IndustrialSnapshotSelfCheck.link(previous, id, "copper"));
            belts.add(id);
            previous = id;
            rates.add(240d / cycle);
        }
        layout.get("links").add(IndustrialSnapshotSelfCheck.link(previous, "core", "copper"));
        rates.add(240d / cycle);
        Jval budget = JsonUtil.parse("""
            {"materialBudgets":[{"materialId":"item:copper","limit":{"kind":"bounded","value":100}},
              {"materialId":"item:graphite","limit":{"kind":"bounded","value":10}}],
             "maxAdditionalFootprintTiles":{"kind":"bounded","value":80},
             "rankingProfile":{"profileId":"meet_target_balanced_v2","profileVersion":"2"},
             "search":{"mode":"fair_benchmark","budget":300,"usedBudget":300,"beamWidth":4,
             "siteLimit":8,"maxEvaluations":32,"segmentSize":32}}
            """);
        Jval target = JsonUtil.parse("""
            {"id":"copper","resourceId":"item:copper","coreFacilityId":"core",
             "exactTargetRate":{"numerator":1,"denominator":2,"unit":"item/s"},"allowedDrillBlockIds":["pneumatic-drill"]}
            """);
        Jval segments = arr().add(obj().put("index", 0).put("stage", "transport").put("facilityIds", belts))
            .add(obj().put("index", 1).put("stage", "mining").put("facilityIds", arr().add("mine")));
        Jval source = obj().put("facilityId", "mine").put("item", "copper").put("cycleTicks", cycle)
            .put("dominantItems", 4).put("amountPerCycle", 1);
        return obj().put("schemaVersion", 1).put("projectId", "native-test").put("planVersion", 1)
            .put("instanceDigest", digest).put("snapshotRef", snapshot.get("snapshotRef")).put("sectorId", snapshot.get("sectorId"))
            .put("request", request()).put("team", "sharded").put("core", facts.get("core"))
            .put("replayDigest", digest).put("candidateId", "industrial-" + digest).put("evaluationId", "factory-" + digest)
            .put("evidenceId", digest).put("targets", arr().add(target)).put("budget", budget)
            .put("layout", layout).put("segments", segments).put("flowRates", rates).put("sources", arr().add(source))
            .put("power", Jval.NULL);
    }

    private static Jval proposal(Jval plan) {
        String raw = JsonUtil.stringifyCompact(plan);
        return obj().put("planJson", raw).put("planDigest", PlanningHandlers.sha256(raw));
    }

    private static Jval key(Jval receipt) {
        return obj().put("projectId", receipt.get("projectId")).put("planVersion", receipt.get("planVersion"))
            .put("worldSessionId", receipt.get("worldSessionId")).put("planDigest", receipt.get("planDigest"));
    }

    private static Jval signed(Jval receipt) {
        return key(receipt).put("confirmationDigest", receipt.get("planDigest"));
    }

    private static Jval execute(Jval preview, int index) {
        return call(EXECUTE, signed(preview).put("segment", index));
    }

    private static Jval confirmed() {
        reset();
        Jval preview = call(PREVIEW, proposal(manifest(call(SNAPSHOT, request()))));
        expect(preview, "PREVIEW", 0, 0, 0);
        expect(call(CONFIRM, signed(preview)), "CONFIRMED", 0, 0, 0);
        return preview;
    }

    private static void denied(String method, Jval params) {
        int size = unit.plans.size;
        Jval result = bridge.dispatch(Jval.valueOf(2), "l2_planning." + method, params);
        check(!result.getBool("ok", false) && !"INTERNAL_ERROR".equals(result.get("error").getString("code"))
            && size == unit.plans.size, "拒绝前后队列必须不变 " + result);
    }

    private static void expect(Jval r, String status, int accepted, int queued, int completed) {
        check(status.equals(r.getString("status")) && r.getInt("acceptedCount", -1) == accepted
            && r.getInt("queuedCount", -1) == queued && r.getInt("completedCount", -1) == completed
            && r.getBool("verified", false) == status.equals("COMPLETED"), "预期 " + status + "，实际 " + r);
        check(r.get("items").asArray().size == 8 && r.get("segments").asArray().size == 2, "必须保留全部工序和子项");
    }

    private static void authorization(Jval snapshot) {
        denied(PREVIEW, obj().put("previewOnly", true).put("canPlace", true).put("schemaVersion", 2));
        denied(PREVIEW, proposal(manifest(snapshot).put("reservedDrills", arr().add("mine"))));
        denied(PREVIEW, proposal(manifest(snapshot).put("schemaVersion", 2)));
        Jval impossible = manifest(snapshot);
        impossible.get("targets").asArray().first().get("exactTargetRate").put("numerator", 99);
        denied(PREVIEW, proposal(impossible));
        Jval tampered = proposal(manifest(snapshot));
        denied(PREVIEW, tampered.put("planDigest", "0".repeat(64)));
        Jval broken = manifest(snapshot);
        broken.get("layout").get("placements").asArray().get(2).put("rotation", 2);
        denied(PREVIEW, proposal(broken));
        Jval skipped = manifest(snapshot);
        skipped.get("segments").asArray().get(1).put("facilityIds", arr().add("belt4"));
        denied(PREVIEW, proposal(skipped));
        Jval r = call(PREVIEW, proposal(manifest(snapshot)));
        denied(EXECUTE, signed(r).put("segment", 0));
        denied(CONFIRM, key(r));
        denied(CONFIRM, signed(r).put("confirmationDigest", "0".repeat(64)));
        denied(CONFIRM, signed(r).put("planVersion", 2));
        expect(call(CONFIRM, signed(r)), "CONFIRMED", 0, 0, 0);
        denied(EXECUTE, key(r).put("segment", 0));
        denied(EXECUTE, signed(r).put("segment", 1));
        denied(EXECUTE, signed(r).put("planDigest", "f".repeat(64)).put("segment", 0));
        check(unit.plans.isEmpty(), "未授权零入队");
    }

    private static void admission() {
        reset();
        Jval s = call(SNAPSHOT, request());
        Jval underfunded = manifest(s);
        underfunded.get("budget").get("materialBudgets").asArray().first().get("limit").put("value", 1);
        denied(PREVIEW, proposal(underfunded));
        Jval tooBig = manifest(s);
        tooBig.get("budget").get("maxAdditionalFootprintTiles").put("value", 10);
        denied(PREVIEW, proposal(tooBig));
        Jval stale = manifest(s);
        stale.get("snapshotRef").put("rulesFingerprint", "old");
        denied(PREVIEW, proposal(stale));
        s = call(SNAPSHOT, request());
        Jval unverified = manifest(s);
        unverified.get("sources").asArray().first().put("dominantItems", 5);
        denied(PREVIEW, proposal(unverified));
        Jval changed = manifest(s);
        changed.get("budget").get("rankingProfile").put("profileVersion", "other");
        denied(PREVIEW, proposal(changed));
        Jval withReserve = manifest(s);
        withReserve.get("segments").asArray().first().put("reservedDrills", arr().add("mine"));
        denied(PREVIEW, proposal(withReserve));
        Jval low = manifest(s);
        low.get("targets").asArray().first().get("exactTargetRate").put("numerator", 533333334).put("denominator", 1000000000);
        denied(PREVIEW, proposal(low));
        Jval same = call(PREVIEW, proposal(manifest(s)));
        expect(call(CONFIRM, signed(same)), "CONFIRMED", 0, 0, 0);
        expect(call(CONFIRM, signed(same)), "CONFIRMED", 0, 0, 0);
        Jval next = call(PREVIEW, proposal(manifest(s).put("planVersion", 2)));
        denied(EXECUTE, signed(same).put("segment", 0));
        denied(CONFIRM, signed(same));
        denied(EXECUTE, signed(next).put("segment", 0));
        check(unit.plans.isEmpty(), "新版本不能继承旧授权");

        // 不能把工业或 V2 回包丢给旧入口绕过确认。
        for (Jval candidate : List.of(manifest(s), obj().put("freezeRef", obj()).put("schemaVersion", 2),
            obj().put("schemaVersion", 2), obj().put("conditional", true), obj().put("executable", Jval.NULL),
            obj().put("previewOnly", true).put("executable", false), obj().put("reservedDrills", arr()))) {
            Jval reply = bridge.dispatch(Jval.valueOf(3), "l2_planning.queue_candidate", obj().put("candidate", candidate));
            check(!reply.getBool("ok", false) && reply.get("error").getString("code").equals("INDUSTRIAL_CONFIRMATION_REQUIRED")
                && unit.plans.isEmpty(), "旧入口不可接受工业施工或预留钻位");
        }
    }

    private static void superseded() {
        Jval old = confirmed();
        Jval s = call(SNAPSHOT, request());
        call(PREVIEW, proposal(manifest(s).put("planVersion", 2)));
        // 利用其他未确认预览挤出第二版。仍持有第一版回包不应让旧确认复活。
        for (int i = 0; i < 31; i++) call(PREVIEW, proposal(manifest(s).put("projectId", "other-" + i)));
        denied(CONFIRM, signed(old));
        denied(EXECUTE, signed(old).put("segment", 0));
        check(unit.plans.isEmpty(), "淘汰预览后仍须拒绝过期确认");
    }

    private static void interrupted() {
        Unit previous = unit;
        Player oldPlayer = Vars.player;
        unit = new UnitEntity() {
            @Override public void addBuild(BuildPlan plan) {
                super.addBuild(plan);
                if (plans.size == 2) id++; // 原生已收第二项，读回时建造者消失。
            }
        };
        unit.type = previous.type;
        unit.team = previous.team;
        Player temporary = Player.create();
        temporary.team(unit.team);
        temporary.unit(unit);
        Vars.player = temporary;
        try {
            Jval r = confirmed();
            Jval partial = execute(r, 0);
            expect(partial, "UNKNOWN", 1, 2, 0);
            check(partial.getInt("queueSize", -1) == 2 && partial.getInt("remainingCount", -1) == 6
                && partial.get("segments").asArray().first().get("operationIds").asArray().size == 2,
                "已受理、回读不明与未尝试三者必须分别保留");
            unit.id--;
            expect(execute(r, 0), "UNKNOWN", 1, 2, 0);
            check(unit.plans.size == 2, "读回失败不得补发");
        } finally {
            unit.plans.clear();
            unit = previous;
            Vars.player = oldPlayer;
        }
    }

    private static void replanAfterDamage() {
        Jval r = confirmed();
        execute(r, 0);
        finish();
        expect(call(STATUS, key(r)), "RUNNING", 7, 0, 7);
        // 夹具模拟已核验建筑全部被毁。已知战损停掉旧单，重新采样和重新确认仍可进行。
        for (int i = 4; i <= 10; i++) IndustrialSnapshotSelfCheck.clear(Vars.world.build(i, 5));
        expect(execute(r, 1), "FAILED", 7, 0, 0);
        expect(call(STATUS, key(r)), "FAILED", 7, 0, 0);
        Jval replacement = call(PREVIEW, proposal(manifest(call(SNAPSHOT, request())).put("planVersion", 2)));
        expect(call(CONFIRM, signed(replacement)), "CONFIRMED", 0, 0, 0);
        check(unit.plans.isEmpty(), "换版不得自动重建");
    }

    private static void construction() {
        Jval r = confirmed();
        execute(r, 0); // 模拟丢回执
        Jval queued = call(STATUS, key(r));
        expect(queued, "QUEUED", 7, 7, 0);
        expect(execute(r, 0), "QUEUED", 7, 7, 0);
        check(unit.plans.size == 7, "在途不可重放");
        unit.plans.first().initialized = true;
        expect(call(STATUS, key(r)), "RUNNING", 7, 7, 0);
        unit.plans.first().initialized = false;
        expect(call(STATUS, key(r)), "RUNNING", 7, 7, 0);
        finish();
        expect(execute(r, 0), "RUNNING", 7, 0, 7);
        check(unit.plans.isEmpty(), "丢回执后跳过已完成段");
        expect(execute(r, 1), "RUNNING", 8, 1, 7);
        finish();
        expect(call(STATUS, key(r)), "COMPLETED", 8, 0, 8);
        expect(execute(r, 1), "COMPLETED", 8, 0, 8);
        check(unit.plans.isEmpty(), "完成后不可重放");
        Vars.world.build(4, 5).health -= 1;
        expect(call(STATUS, key(r)), "FAILED", 8, 0, 7);
    }

    private static void powerAdmission() {
        reset();
        List<Facility> planned = List.of(
            new Facility("smelter", Blocks.siliconSmelter, 8, 5, 0, null, null),
            new Facility("node", Blocks.powerNode, 5, 5, 0, null, null),
            new Facility("first", Blocks.combustionGenerator, 2, 2, 0, null, null),
            new Facility("second", Blocks.combustionGenerator, 2, 8, 0, null, null));
        Jval links = arr();
        Jval grid = PowerNetworkInspector.inspect(Team.sharded, PowerNetworkInspector.MAX_MEMBER_LIMIT);
        for (String endpoint : List.of("smelter", "first", "second")) {
            try {
                IndustrialExecutionLedger.checkPlannedGrid(planned, links, grid, Set.of());
                throw new AssertionError("分网不得通过");
            } catch (BridgeDispatcher.BridgeException ex) {
                check("GRID_SPLIT".equals(ex.code), "缺边必须在入队前拦截");
            }
            links.add(obj().put("from", "node").put("to", endpoint));
        }
        IndustrialExecutionLedger.checkPlannedGrid(planned, links, grid, Set.of());
        check(unit.plans.isEmpty(), "接线验证不得入队");
        try {
            IndustrialExecutionLedger.checkPlannedGrid(planned, links, grid, Set.of(1));
            throw new AssertionError("已有电网成员不得伪造");
        } catch (BridgeDispatcher.BridgeException ex) {
            check("GRID_MEMBER_MISMATCH".equals(ex.code), "原有负荷必须有交集实证");
        }
        Building wall = IndustrialSnapshotSelfCheck.building(Blocks.plastaniumWall, 6, 5);
        try {
            IndustrialExecutionLedger.checkPlannedGrid(planned, links, grid, Set.of());
            throw new AssertionError("绝缘墙遮挡不得通过");
        } catch (BridgeDispatcher.BridgeException ex) {
            check("INVALID_POWER_LINK".equals(ex.code), "遮挡真实激光路径");
        } finally {
            IndustrialSnapshotSelfCheck.clear(wall);
        }
    }

    private static void failures() {
        Jval r = confirmed();
        core.items.remove(Items.copper, 1);
        expect(execute(r, 0), "FAILED", 0, 0, 0);
        r = confirmed();
        Vars.state.rules.buildCostMultiplier = 2;
        expect(execute(r, 0), "FAILED", 0, 0, 0);
        r = confirmed();
        Building old = IndustrialSnapshotSelfCheck.building(Blocks.conveyor, 7, 5);
        expect(execute(r, 0), "FAILED", 0, 0, 0);
        check(Vars.world.build(7, 5) == old, "不得拆改同型旧建筑");
        r = confirmed();
        execute(r, 0);
        unit.plans.clear();
        expect(execute(r, 0), "UNKNOWN", 7, 0, 0);
        expect(execute(r, 0), "UNKNOWN", 7, 0, 0);
        check(unit.plans.isEmpty(), "失去证据不新建");
        Jval retry = call(PREVIEW, proposal(manifest(call(SNAPSHOT, request())).put("projectId", "retry")));
        denied(CONFIRM, signed(retry));
        r = confirmed();
        execute(r, 0);
        finish();
        Vars.world.build(6, 5).health--;
        expect(execute(r, 1), "FAILED", 7, 0, 6);
        check(unit.plans.isEmpty(), "首次读回前的战损也必须阻断下一段");
        r = confirmed();
        execute(r, 0);
        unit.id++;
        expect(call(STATUS, key(r)), "UNKNOWN", 7, 7, 0);
        unit.id--;
        expect(execute(r, 0), "UNKNOWN", 7, 7, 0);
        r = confirmed();
        execute(r, 0);
        finish();
        Vars.world.tile(2, 5).setOverlayQuiet(Blocks.oreLead);
        expect(execute(r, 1), "FAILED", 7, 0, 7);
        Vars.world.tile(2, 5).setOverlayQuiet(Blocks.oreCopper);
        r = confirmed();
        execute(r, 0);
        unit.plans.first().rotation = 1;
        check(!call(STATUS, key(r)).getBool("verified", false) && unit.plans.size == 7, "队列错向不能完工或重放");
        r = confirmed();
        execute(r, 0);
        BuildPlan first = unit.plans.removeFirst();
        unit.plans.addFirst(new BuildPlan(first.x, first.y, first.rotation, first.block, first.config));
        expect(execute(r, 0), "UNKNOWN", 7, 6, 0);
        check(unit.plans.size == 7, "同位同向的替代计划也不是原建造凭据");
        r = confirmed();
        execute(r, 0);
        finish();
        Vars.state.rules.buildCostMultiplier = 2;
        expect(execute(r, 1), "FAILED", 7, 0, 7);
        check(unit.plans.isEmpty(), "分段复检规则变化");
        r = confirmed();
        execute(r, 0);
        Vars.state.tick += OperationTracker.BATCH_TIMEOUT_TICKS;
        expect(call(STATUS, key(r)), "UNKNOWN", 7, 7, 0);
        r = confirmed();
        execute(r, 0);
        finish();
        expect(call(STATUS, key(r)), "RUNNING", 7, 0, 7);
        Vars.world.build(7, 5).rotation = 2;
        expect(execute(r, 1), "FAILED", 7, 0, 6);
        check(unit.plans.isEmpty(), "错向停发");
        r = confirmed();
        execute(r, 0);
        finish();
        IndustrialSnapshotSelfCheck.clear(Vars.world.build(4, 5));
        check(!execute(r, 1).getBool("verified", false) && unit.plans.isEmpty(), "战损停发");
        reset();
        denied(EXECUTE, signed(r).put("segment", 0));
        denied(STATUS, key(r));
    }

    private static void throttle() {
        Jval r = confirmed();
        Jval stopped = execute(r, 0);
        expect(stopped, "THROTTLED", 3, 3, 0);
        check(stopped.getInt("retryAfterMs", 0) > 0 && unit.plans.size == 3, "节流保留三项且停发");
        expect(execute(r, 0), "THROTTLED", 3, 3, 0);
        finish();
        expect(call(STATUS, key(r)), "THROTTLED", 3, 0, 3);
    }

    private static void finish() {
        while (!unit.plans.isEmpty()) {
            BuildPlan plan = unit.plans.removeFirst();
            check(!plan.breaking && Vars.world.build(plan.x, plan.y) == null, "只能在空位新建一次");
            Building b = IndustrialSnapshotSelfCheck.building(plan.block, plan.x, plan.y);
            b.rotation = plan.rotation;
            b.health = b.maxHealth = b.block.health;
            b.efficiency = 1;
            b.timer = new Interval(b.block.timers);
            if (b instanceof DrillBuild drill) {
                b.liquids = new LiquidModule();
                drill.onProximityUpdate();
                drill.warmup = 1f;
                var area = BlueprintPreflight.computeFootprint(b.tileX(), b.tileY(), b.block.size);
                for (Building neighbor : b.team.data().buildings) {
                    if (neighbor instanceof ConveyorBuild && area.inboundRotation(neighbor.tileX(), neighbor.tileY()) >= 0) {
                        b.proximity.add(neighbor);
                    }
                }
            }
            for (var cost : b.block.requirements) core.items.remove(cost.item,
                BlueprintPreflight.scaledAmount(cost.amount, Vars.state.rules.buildCostMultiplier));
        }
        // 夹具直接落下整段建筑，等所有邻格就位再由原生逻辑刷新 next、nextc 和 aligned。
        for (Building b : Team.sharded.data().buildings) if (b instanceof ConveyorBuild belt) belt.onProximityUpdate();
        Vars.state.tick += 1;
        bridge.updateSessionSnapshot();
    }

    private static void advance(boolean frame, boolean lateWarmup) {
        // 只推进内存夹具。官方钻头、带与核心自己处理出货和计数，OBS 按真实回调顺序采样。
        Random jitter = new Random(4201L);
        double start = Vars.state.tick;
        // 浮动轨迹给四次过界各留完整一帧，边界由 OBS 自己选取，末帧不裁切。
        while (Vars.state.tick - start < (frame ? 6624 : lateWarmup ? 6601 : 6600)) {
            long ns = Math.round(1e9 / 30) + jitter.nextInt(1_000_001) - 500_000;
            // 以一次真实的两 tick 更新跨过预热门槛，触发 exact 在新 B0 的剩余库存复核。
            boolean cross = lateWarmup && Vars.state.tick - start == 1199;
            frameSeconds = frame ? ns / 1e9f : (cross ? 2f : 1f) / 60f;
            float step = frameSeconds * 60f;
            Time.delta = Math.min(step, 3f);
            Time.time += Time.delta;
            Vars.state.tick += step;
            Vars.state.updateId++;
            // 夹具没有图形渲染器，原生生产期间关闭特效，观测、调度、施工均保持原环境。
            boolean headless = Vars.headless;
            try {
                Vars.headless = true;
                for (Building b : Team.sharded.data().buildings) {
                    if (b instanceof DrillBuild || b instanceof ConveyorBuild) b.updateTile();
                }
            } finally {
                Vars.headless = headless;
            }
            ProductionStatsHandlers.afterGameUpdate(bridge);
        }
        bridge.updateSessionSnapshot();
    }

    // 离线联调只收发标准流。建造结果由夹具逐项兑现，没有套接字或真实游戏进程。
    private static void wire() throws Exception {
        var input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = input.readLine()) != null;) {
            Jval message = JsonUtil.parse(line);
            String method = message.getString("method");
            if (method.equals("fixture.finish")) finish();
            if (method.equals("fixture.advance")) {
                Jval params = message.get("params");
                advance("frame".equals(params.getString("windowMode")), params.getBool("lateWarmup", false));
            }
            if (method.equals("fixture.graphite")) {
                reset();
                for (int x = 2; x <= 3; x++) for (int y = 2; y <= 9; y++) {
                    Vars.world.tile(x, y).setOverlayQuiet(y % 3 == 1 ? Blocks.air : Blocks.oreCoal);
                }
            }
            Jval response = method.startsWith("fixture.")
                ? JsonUtil.okResponse(Jval.valueOf(1), obj(), bridge.getSessionSnapshot())
                : bridge.dispatch(Jval.valueOf(1), method, message.get("params"));
            System.out.println(JsonUtil.stringifyCompact(response));
        }
    }

    private static Jval call(String method, Jval params) {
        Jval response = bridge.dispatch(Jval.valueOf(1), "l2_planning." + method, params);
        check(response.getBool("ok", false), method + " " + response.get("error"));
        return response.get("result");
    }

    private static void check(boolean condition, String message) {
        assertions++;
        if (!condition) throw new AssertionError(message);
    }
}

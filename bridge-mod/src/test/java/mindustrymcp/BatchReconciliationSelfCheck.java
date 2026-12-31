package mindustrymcp;

import arc.Core;
import arc.mock.MockApplication;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.core.ContentLoader;
import mindustry.core.GameState;
import mindustry.core.World;
import mindustry.entities.units.BuildPlan;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.Player;
import mindustry.gen.Unit;
import mindustry.gen.UnitEntity;
import mindustry.net.Net;
import mindustry.type.UnitType;
import mindustry.world.Block;
import mindustry.world.Tile;
import mindustry.world.Tiles;
import mindustry.world.blocks.distribution.BufferedItemBridge;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.ItemBridge.ItemBridgeBuild;
import mindustry.world.blocks.environment.AirBlock;
import mindustry.world.blocks.storage.CoreBlock;
import mindustry.world.meta.BuildVisibility;
import mindustrymcp.OperationTracker.BatchEvidence;
import mindustrymcp.OperationTracker.BatchItem;
import mindustrymcp.OperationTracker.Status;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/** 只在内存中模拟完工与队列变化。提交、预检、查询均走实际 Bridge 路由。 */
public final class BatchReconciliationSelfCheck {
    private final BridgeDispatcher dispatcher = new BridgeDispatcher(false, 2000);
    private Block belt;
    private Unit builder;
    private int checks;

    public static void main(String[] args) throws Exception {
        new BatchReconciliationSelfCheck().run(args);
    }

    private void run(String[] args) throws Exception {
        var app = Core.app;
        var content = Vars.content;
        var state = Vars.state;
        var world = Vars.world;
        var net = Vars.net;
        var player = Vars.player;
        var air = Blocks.air;
        boolean headless = Vars.headless;
        try {
            Core.app = new MockApplication();
            Vars.content = new ContentLoader();
            Vars.state = new GameState();
            Vars.state.set(GameState.State.playing);
            Vars.world = new World();
            Blocks.air = new AirBlock("air");
            Vars.world.tiles = new Tiles(32, 32);
            Vars.world.tiles.fill();
            Vars.net = new Net(null);
            Vars.headless = false;
            belt = new Conveyor("selfcheck-belt");
            belt.buildVisibility = BuildVisibility.shown;
            // 空成本夹具仍走原生放置校验和核心预算，不启用无限资源。
            CoreBlock core = new CoreBlock("selfcheck-core");
            Vars.state.teams.get(Team.sharded).cores.add((CoreBlock.CoreBuild)core.newBuilding());
            builder = UnitEntity.create();
            builder.type = new UnitType("selfcheck-builder");
            builder.type.buildSpeed = 1f;
            Player local = Player.create();
            local.team(Team.sharded);
            local.unit(builder);
            Vars.player = local;
            dispatcher.updateSessionSnapshot();
            ActionHandlers.registerAll(dispatcher);
            ClientPlayerHandlers.registerAll(dispatcher);
            if (args.length != 0) {
                checkThrottling(args[0]);
                System.out.println("BATCH_THROTTLE_SELF_CHECK_OK mode=" + args[0] + " cases=" + checks);
                return;
            }
            checkReproduction();
            checkBuilderAdmission();
            checkParentOnly();
            checkPhysicalReadback();
            checkListAndLimits();
            checkFailureDetails();
            checkDemolition();
            checkBridgeConfig();
            checkTimeout();
            checkSessionChange();
            checkSessionChangeDuringBatch();
            checkConcurrentQueries();
            checkTrackerBoundaries();
            checkEviction();
            checkThrottleProcess("partial");
            checkThrottleProcess("invalid");
            if (checks == 0) throw new AssertionError("未运行任何断言");
            System.out.println("BATCH_RECONCILIATION_SELF_CHECK_OK cases=" + checks);
        } finally {
            Core.app = app;
            Vars.content = content;
            Vars.state = state;
            Vars.world = world;
            Vars.net = net;
            Vars.player = player;
            Blocks.air = air;
            Vars.headless = headless;
        }
    }

    private void checkReproduction() {
        Jval receipt = batch(true, place(8), place(9));
        check("QUEUED".equals(status(receipt)) && plans() == 2, "两项应进入原生队列 " + receipt);
        Jval initial = operation(receipt);
        while (builder.plans.size > 0) finish(builder.plans.removeFirst());
        for (Jval item : receipt.get("actions").asArray()) {
            Jval child = operation(item);
            check("COMPLETED".equals(status(child)) && child.getBool("verified", false), "子项未核验 " + child);
        }
        Jval parent = operation(receipt);
        System.out.println("batch_actions=" + status(receipt) + " initial=" + status(initial)
            + " children=COMPLETED,COMPLETED plans=" + plans() + " parent=" + status(parent));
        check(plans() == 0 && "COMPLETED".equals(status(parent)) && parent.getBool("verified", false),
            "全部子项已完工且队列已清空，父项未核验 " + parent);
        check("QUEUED".equals(status(initial)), "初始记录必须与排队回执相符");
        counts(parent, 2, 0, 2, 0);
        check(parent.toString().equals(operation(receipt).toString()), "终态轮询必须幂等");
    }

    private void checkParentOnly() {
        nextWorld();
        Jval receipt = batch(true, place(8), place(9));
        counts(receipt, 2, 2, 0, 0);
        BuildPlan first = builder.plans.first();
        first.progress = 0.4f;
        Jval active = operation(receipt);
        expect(active, "RUNNING");
        counts(active, 2, 2, 0, 0);
        first.progress = 0;
        expect(operation(receipt), "RUNNING");
        Building built = finish(builder.plans.removeFirst());
        Jval halfway = operation(receipt);
        expect(halfway, "RUNNING");
        counts(halfway, 2, 1, 1, 0);
        check("COMPLETED".equals(status(item(halfway, 0))) && "QUEUED".equals(status(item(halfway, 1))),
            "只查父项也要逐项更新，不能用全批计数替换子项状态");
        built.rotation = 3;
        finish(builder.plans.removeFirst());
        Jval changed = operation(receipt);
        expect(changed, "RUNNING");
        counts(changed, 2, 0, 1, 0);
        built.rotation = 1;
        builder.addBuild(new BuildPlan(20, 10, 0, belt));
        Jval done = operation(receipt);
        expect(done, "COMPLETED");
        counts(done, 2, 0, 2, 0);
        check(plans() == 1 && builder.plans.first().x == 20, "无关计划不能阻挡或被查询清除");
    }

    private void checkBuilderAdmission() {
        nextWorld();
        finish(new BuildPlan(9, 10, 1, belt));
        Jval remove = place(9);
        remove.put("type", "deconstruct");
        builder.type.buildSpeed = 0;
        try {
            Jval rejected = batch(false, place(8), remove);
            check("FAILED".equals(status(rejected)) && plans() == 0,
                "不能建造的机体会静默忽略 addBuild，不得虚报受理 " + rejected);
            counts(rejected, 0, 0, 0, 2);
            for (Jval row : rejected.get("actions").asArray()) {
                check("BUILD_QUEUE_UNAVAILABLE".equals(code(row)), "不可施工的机体应在提交前被识别");
                counts(operation(row), 0, 0, 0, 1);
            }
        } finally {
            builder.type.buildSpeed = 1f;
        }
    }

    private void checkPhysicalReadback() {
        nextWorld();
        Jval receipt = batch(true, place(8));
        Jval child = item(receipt, 0);
        Building b = finish(builder.plans.first());
        expect(operation(receipt), "QUEUED");
        builder.plans.clear();
        builder.addBuild(new BuildPlan(8, 10));
        expect(operation(child), "QUEUED");
        builder.plans.clear();
        Block wide = new Block("selfcheck-wide");
        wide.size = 3;
        builder.addBuild(new BuildPlan(9, 10, 0, wide));
        expect(operation(receipt), "QUEUED");
        builder.plans.clear();
        Tile tile = b.tile;
        b.tile = Vars.world.tile(9, 10);
        expect(operation(child), "RUNNING");
        b.tile = tile;
        b.block = Blocks.air;
        expect(operation(receipt), "RUNNING");
        b.block = belt;
        tile.updateBlockReference(Blocks.air);
        expect(operation(receipt), "RUNNING");
        tile.updateBlockReference(belt);
        b.team = Team.crux;
        expect(operation(child), "RUNNING");
        b.team = Team.sharded;
        b.rotation = 2;
        expect(operation(child), "RUNNING");
        b.rotation = 1;
        tile.build = null;
        expect(operation(receipt), "RUNNING");
        tile.build = b;
        expect(operation(child), "COMPLETED");
        expect(operation(receipt), "COMPLETED");

        Jval missing = batch(true, place(10));
        finish(builder.plans.removeFirst());
        var queue = builder.plans;
        try {
            builder.plans = null;
            expect(operation(missing), "UNKNOWN");
        } finally {
            builder.plans = queue;
        }
        expect(operation(missing), "UNKNOWN");
    }

    private void checkListAndLimits() {
        nextWorld();
        Jval receipt = batch(true, place(8), place(9));
        while (builder.plans.size > 0) finish(builder.plans.removeFirst());
        Jval filter = JsonUtil.obj();
        filter.put("status", "COMPLETED");
        filter.put("worldSessionId", dispatcher.getSessionSnapshot().worldSessionId());
        filter.put("limit", 3);
        Jval listed = dispatch("list_operations", filter);
        check(listed.getInt("returnedCount", -1) == 3, "列表应在过滤和截断前核验父子 " + listed);
        for (Jval row : listed.get("operations").asArray()) expect(row, "COMPLETED");
        filter.put("status", "QUEUED");
        check(dispatch("list_operations", filter).getInt("returnedCount", -1) == 0, "排队筛选不应残留已完成项");
        expect(operation(receipt), "COMPLETED");

        Jval array = JsonUtil.arr();
        Jval params = JsonUtil.obj();
        params.put("actions", array);
        for (int i = 0; i < 101; i++) array.add(place(12));
        Jval rejected = dispatcher.dispatch(Jval.valueOf(1), "batch_actions", params);
        check("BATCH_LIMIT_EXCEEDED".equals(rejected.get("error").getString("code", "")) && plans() == 0,
            "超出上限须整批拒绝且零入队");
        array.asArray().pop();
        params.put("stopOnError", false);
        Jval full = dispatch("batch_actions", params);
        counts(full, 1, 1, 0, 99);
        check(full.get("actions").asArray().size == 100 && "ALREADY_PLANNED".equals(code(item(full, 99)))
            && plans() == 1, "上限内必须完整保留拒绝项且不得重复入队");

        nextWorld();
        Jval[] hundred = new Jval[100];
        for (int i = 0; i < hundred.length; i++) {
            hundred[i] = place(8 + i % 10);
            hundred[i].put("y", 8 + i / 10);
            hundred[i].put("rotation", i % 4);
        }
        Jval accepted = batch(true, hundred);
        counts(accepted, 100, 100, 0, 0);
        while (builder.plans.size > 0) finish(builder.plans.removeLast());
        Jval done = operation(accepted);
        expect(done, "COMPLETED");
        counts(done, 100, 0, 100, 0);
        check(item(done, 99).getInt("index", -1) == 99, "子项逆序完工不能改变回执顺序");
    }

    private void checkFailureDetails() {
        nextWorld();
        Jval stopped = batch(true, place(-1), place(8));
        expect(stopped, "FAILED");
        counts(stopped, 0, 0, 0, 2);
        Jval failure = operation(stopped);
        counts(failure, 0, 0, 0, 2);
        check("BATCH_PARTIAL_FAILURE".equals(code(failure)) && "OUT_OF_BOUNDS".equals(code(item(failure, 0)))
            && "BATCH_STOPPED".equals(code(item(failure, 1))) && !item(failure, 1).getBool("executed", true)
            && item(failure, 1).getString("errorMessage", "").contains("stopOnError=true") && plans() == 0,
            "拒绝、停发、未执行原因和旧错误码必须保留 " + failure);
        Jval partial = batch(false, place(8), place(-1), place(9));
        expect(partial, "FAILED");
        counts(partial, 2, 2, 0, 1);
        check(plans() == 2 && "OUT_OF_BOUNDS".equals(code(item(partial, 1))), "普通失败后应继续");
        while (builder.plans.size > 0) finish(builder.plans.removeFirst());
        Jval finished = operation(partial);
        expect(finished, "FAILED");
        counts(finished, 2, 0, 2, 1);
        check("OUT_OF_BOUNDS".equals(code(item(finished, 1))) && "COMPLETED".equals(status(item(finished, 2))),
            "已受理项可完成，不能洗掉失败项");
        Jval single = dispatch("place_block", place(11));
        expect(single, "QUEUED");
        finish(builder.plans.removeFirst());
        Jval done = operation(single);
        expect(done, "COMPLETED");
        check(!done.has("actions"), "独立操作不得带上批次结构");
    }

    private void checkDemolition() {
        nextWorld();
        Building original = finish(new BuildPlan(8, 10, 1, belt));
        Jval removal = place(8);
        removal.put("type", "deconstruct");
        Jval receipt = batch(true, removal, place(9));
        check(builder.plans.first().breaking && plans() == 2, "拆除必须走真实拆除计划");
        builder.plans.removeFirst();
        finish(builder.plans.removeFirst());
        expect(operation(receipt), "RUNNING");
        original.tile.build = null;
        original.tile.updateBlockReference(Blocks.air);
        Jval complete = operation(receipt);
        expect(complete, "COMPLETED");
        counts(complete, 2, 0, 2, 0);
        expect(operation(item(receipt, 0)), "COMPLETED");
    }

    private void checkBridgeConfig() {
        nextWorld();
        BufferedItemBridge bridge = new BufferedItemBridge("selfcheck-bridge");
        bridge.range = 4;
        var from = (ItemBridgeBuild)finish(new BuildPlan(8, 10, 0, bridge));
        var to = (ItemBridgeBuild)finish(new BuildPlan(11, 10, 0, bridge));
        Jval config = configure(from, to.pos());
        Jval mixed = batch(true, config, place(15));
        check(from.link == to.pos() && "COMPLETED".equals(status(item(mixed, 0))), "绝对坐标单向桥应通过核验");
        expect(batch(true, configure(to, from.pos())), "FAILED");
        finish(builder.plans.removeFirst());
        expect(operation(mixed), "RUNNING");
        expect(batch(true, configure(to, -1)), "COMPLETED");
        expect(operation(mixed), "COMPLETED");
        expect(batch(true, configure(from, -1)), "COMPLETED");
        var net = Vars.net;
        try {
            Vars.net = new Net(null) {
                @Override public boolean client() { return true; }
                @Override public void send(Object packet, boolean reliable) {}
            };
            Jval remote = batch(true, config);
            check(from.link == to.pos(), "夹具必须真的产生本地配置预测");
            expect(operation(remote), "RUNNING");
            advance(OperationTracker.BATCH_TIMEOUT_TICKS);
            expect(operation(remote), "UNKNOWN");
            expect(operation(item(remote, 0)), "UNKNOWN");
        } finally {
            Vars.net = net;
        }
    }

    private Jval configure(Building building, int link) {
        Jval config = JsonUtil.obj();
        config.put("type", "configure_block");
        config.put("x", building.tileX());
        config.put("y", building.tileY());
        config.put("value", "int:" + link);
        return config;
    }

    private void checkTimeout() {
        nextWorld();
        Jval dropped = batch(true, place(8));
        BuildPlan plan = builder.plans.removeFirst();
        Jval unfinished = batch(true, place(9));
        Jval late = batch(true, place(10));
        advance(OperationTracker.BATCH_TIMEOUT_TICKS - 1);
        expect(operation(dropped), "RUNNING");
        expect(operation(unfinished), "QUEUED");
        advance(1);
        finish(builder.plans.removeLast());
        expect(operation(late), "COMPLETED");
        for (Jval receipt : List.of(dropped, unfinished)) {
            Jval result = operation(receipt);
            expect(result, "UNKNOWN");
            check("BATCH_VERIFICATION_TIMEOUT".equals(code(result)), "未核实的在途项到期应明确报告超时");
            expect(operation(item(receipt, 0)), "UNKNOWN");
        }
        finish(plan);
        expect(operation(dropped), "UNKNOWN");
        check(plans() == 1 && builder.plans.first().x == 9, "超时核验不能取消、重放或重排施工");
    }

    private void checkSessionChange() {
        nextWorld();
        Jval queued = batch(true, place(8));
        Jval running = batch(true, place(9));
        Jval single = dispatch("place_block", place(10));
        builder.plans.get(1).initialized = true;
        expect(operation(running), "RUNNING");
        String old = dispatcher.getSessionSnapshot().worldSessionId();
        nextWorld();
        finish(new BuildPlan(8, 10, 1, belt));
        finish(new BuildPlan(9, 10, 1, belt));
        for (Jval receipt : List.of(queued, running)) {
            Jval result = operation(receipt);
            expect(result, "UNKNOWN");
            check(result.getInt("queuedCount", -1) == 0, "换局后没有旧队列");
            check("WORLD_SESSION_CHANGED".equals(code(result)) && old.equals(result.getString("worldSessionId", "")),
                "新局同坐标同实体不得证明旧批次完工");
        }
        Jval cancelled = operation(single);
        check("FAILED".equals(status(cancelled)) && "WORLD_SESSION_CHANGED".equals(code(cancelled)),
            "独立排队操作保留原换局失败语义");
        check(plans() == 0, "重载查询不能重放旧计划");
        Jval fresh = batch(true, place(11));
        finish(builder.plans.removeFirst());
        expect(operation(fresh), "COMPLETED");
    }

    private void checkSessionChangeDuringBatch() {
        nextWorld();
        String old = dispatcher.getSessionSnapshot().worldSessionId();
        BufferedItemBridge bridge = new BufferedItemBridge("selfcheck-session-change");
        bridge.config(Integer.class, (ItemBridgeBuild b, Integer link) -> {
            b.link = link;
            dispatcher.invalidateWorldSession();
        });
        Building source = finish(new BuildPlan(8, 10, 0, bridge));
        Jval receipt = batch(false, configure(source, -1), place(9), place(10));
        check(!old.equals(dispatcher.getSessionSnapshot().worldSessionId()), "配置回调应在批次中途切换会话");
        check(plans() == 0 && receipt.getInt("acceptedCount", -1) == 1,
            "不得把批次剩余指令发到新会话 " + receipt);
        expect(receipt, "UNKNOWN");
        check("WORLD_SESSION_CHANGED".equals(code(receipt)), "首包必须明确告知中途换局");
        Jval result = operation(receipt);
        check("WORLD_SESSION_CHANGED".equals(code(result)) && old.equals(result.getString("worldSessionId", "")),
            "父项须保留旧会话身份和失效原因");
        for (int i = 1; i < 3; i++) {
            Jval skipped = item(result, i);
            check(!skipped.getBool("executed", true) && "BATCH_STOPPED".equals(code(skipped))
                && old.equals(operation(skipped).getString("worldSessionId", "")), "未执行项必须归属旧会话");
        }
    }

    /** 多个调用者同时发请求，测试线程扮演唯一的 Arc 主线程，避免在线程池直接读写世界。 */
    private void checkConcurrentQueries() throws Exception {
        nextWorld();
        Jval receipt = batch(true, place(8), place(9));
        Jval query = JsonUtil.obj();
        query.put("operationId", receipt.getString("operationId", ""));
        var application = Core.app;
        var posted = new LinkedBlockingQueue<Runnable>();
        var workers = Executors.newFixedThreadPool(8);
        try {
            Core.app = new MockApplication() {
                @Override public void post(Runnable runnable) { posted.add(runnable); }
            };
            List<Future<Jval>> results = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                results.add(workers.submit(() -> dispatch("get_operation", query).get("operation")));
            }
            List<Runnable> pending = new ArrayList<>();
            for (int i = 0; i < results.size(); i++) pending.add(awaitPost(posted));
            while (builder.plans.size > 0) finish(builder.plans.removeFirst());
            pending.forEach(Runnable::run);
            String first = results.get(0).get().toString();
            for (Future<Jval> result : results) {
                Jval snapshot = result.get(2, TimeUnit.SECONDS);
                expect(snapshot, "COMPLETED");
                check(first.equals(snapshot.toString()), "重复核验不能累加计数或改写时间戳");
            }

            Jval params = JsonUtil.obj();
            Jval actions = JsonUtil.arr();
            actions.add(place(12));
            params.put("actions", actions);
            Future<Jval> stale = workers.submit(() -> dispatcher.dispatch(Jval.valueOf(2), "batch_actions", params));
            Runnable oldRequest = awaitPost(posted);
            nextWorld();
            oldRequest.run();
            check("WORLD_SESSION_CHANGED".equals(stale.get(2, TimeUnit.SECONDS).get("error").getString("code", ""))
                && builder.plans.size == 0, "换局前排队的旧请求不得执行");
        } finally {
            Core.app = application;
            workers.shutdownNow();
        }
        expect(operation(receipt), "COMPLETED");
    }

    private static Runnable awaitPost(LinkedBlockingQueue<Runnable> posted) throws InterruptedException {
        Runnable task = posted.poll(2, TimeUnit.SECONDS);
        if (task == null) throw new AssertionError("未通过主线程调度");
        return task;
    }

    /** 注入单调时钟，并显式模拟读取世界与提交核验结果之间发生的失效。 */
    private void checkTrackerBoundaries() {
        AtomicLong clock = new AtomicLong();
        OperationTracker tracker = new OperationTracker(32, clock::get);
        var timed = pendingBatch(tracker);
        String id = timed.operationId();
        check(!tracker.markCompleted(id, true), "不能绕过全量核验直接标记父项完成");
        clock.set(OperationTracker.BATCH_TIMEOUT_NANOS - 1);
        tracker.reconcile(timed, List.of(BatchEvidence.WAITING), null);
        check(tracker.getOperation(id).orElseThrow().status() == Status.RUNNING, "单调时限前应等待");
        clock.incrementAndGet();
        tracker.reconcile(timed, List.of(BatchEvidence.WAITING), null);
        var timeout = tracker.getOperation(id).orElseThrow();
        check(timeout.status() == Status.UNKNOWN && "BATCH_VERIFICATION_TIMEOUT".equals(timeout.errorCode()),
            "没有 tick 时也不能无限等待");
        tracker.reconcile(timed, List.of(BatchEvidence.VERIFIED), null);
        check(tracker.getOperation(id).orElseThrow().equals(timeout), "迟到的读回不能复活已超时批次");

        var failed = pendingBatch(tracker);
        String child = failed.items().get(0).operationId();
        tracker.markFailed(child, "BUILD_FAILED", "测试施工失败");
        tracker.reconcile(failed, List.of(BatchEvidence.VERIFIED), null);
        check(tracker.getOperation(failed.operationId()).orElseThrow().status() == Status.FAILED
            && "BUILD_FAILED".equals(code(tracker.batchActions(failed.operationId()).asArray().first())),
            "迟到的成功证据不能覆盖子失败");
        var incomplete = pendingBatch(tracker);
        tracker.reconcile(incomplete, List.of(), null);
        check(tracker.getOperation(incomplete.operationId()).orElseThrow().status() == Status.UNKNOWN,
            "证据集不完整不能核验通过");

        var stale = pendingBatch(tracker);
        tracker.onWorldSessionInvalidated(stale.worldSessionId());
        tracker.reconcile(stale, List.of(BatchEvidence.VERIFIED), null);
        check(tracker.getOperation(stale.operationId()).orElseThrow().status() == Status.UNKNOWN
            && tracker.pendingBatches(null).isEmpty(), "换局后拒收旧读回且不再扫描失效记录");
    }

    private static OperationTracker.Batch pendingBatch(OperationTracker tracker) {
        String child = tracker.recordAccepted("place_block", "test-world");
        tracker.markQueued(child);
        var target = new OperationTracker.BatchTarget(8, 10, "selfcheck-belt", Team.sharded.id, 1, 1, null);
        var row = new BatchItem(child, "place_block", Status.QUEUED, 1, true, false, null, null, target);
        return tracker.recordBatch("test-world", null, List.of(row));
    }

    private void checkEviction() {
        nextWorld();
        Jval failed = batch(true, place(-1));
        for (int i = 0; i < OperationTracker.DEFAULT_CAPACITY - 1; i++) dispatch("place_block", place(-1));
        check(operation(item(failed, 0)).isNull(), "子记录应已淘汰");
        check("OUT_OF_BOUNDS".equals(code(item(operation(failed), 0))), "已知失败不能在子记录淘汰时丢失");
        Jval receipt = batch(true, place(8), place(9));
        while (builder.plans.size > 0) finish(builder.plans.removeFirst());
        // 两子一父；用真实单项拒绝挤掉最早的子项，不能只对幸存记录取全称。
        for (int i = 0; i < OperationTracker.DEFAULT_CAPACITY - 2; i++) dispatch("place_block", place(-1));
        check(operation(item(receipt, 0)).isNull(), "必须实际淘汰首条子记录");
        Jval missing = operation(receipt);
        expect(missing, "UNKNOWN");
        check("BATCH_CHILD_MISSING".equals(code(missing)) && "BATCH_CHILD_MISSING".equals(code(item(missing, 0)))
            && "COMPLETED".equals(status(item(missing, 1))) && plans() == 0, "缺少任一记录都不得据实物补签");
        dispatch("place_block", place(-1));
        dispatch("place_block", place(-1));
        check(operation(receipt).isNull(), "父记录必须随有界历史淘汰");
    }

    /** 全局令牌桶只在类加载时初始化，在新 JVM 中隔离配置，不修改持久环境。 */
    private void checkThrottleProcess(String mode) throws Exception {
        String java = ProcessHandle.current().info().command().orElseThrow();
        ProcessBuilder child = new ProcessBuilder(java, "-cp", System.getProperty("java.class.path"),
            getClass().getName(), mode).inheritIO();
        child.environment().put(ActionThrottle.RATE_ENV, "partial".equals(mode) ? "1" : "0");
        child.environment().put(ActionThrottle.BURST_ENV, "3");
        Process process = child.start();
        try {
            check(process.waitFor(30, TimeUnit.SECONDS) && process.exitValue() == 0, "节流自检失败 " + mode);
        } finally {
            if (process.isAlive()) process.destroyForcibly();
        }
    }

    private void checkThrottling(String mode) {
        boolean partial = "partial".equals(mode);
        int accepted = partial ? 3 : 0;
        Jval receipt = batch(false, place(8), place(9), place(10), place(11), place(12));
        expect(receipt, "FAILED");
        counts(receipt, accepted, accepted, 0, 5 - accepted);
        check(receipt.getBool("executed", !partial) == partial && receipt.getBool("partial", !partial) == partial
            && plans() == accepted, "节流后的已执行/部分执行标记必须与队列一致");
        String expected = partial ? "THROTTLED" : "THROTTLE_CONFIG_INVALID";
        check(expected.equals(code(receipt)) && expected.equals(code(item(receipt, accepted)))
            && (!partial || receipt.getInt("retryAfterMs", 0) > 0), "节流失败和重试信息丢失");
        for (int i = accepted + 1; i < 5; i++) {
            Jval stopped = item(receipt, i);
            check("BATCH_STOPPED".equals(code(stopped)) && !stopped.getBool("executed", true)
                && stopped.getString("errorMessage", "").contains("节流"), "即便 stopOnError=false 也须准确停发");
        }
        while (builder.plans.size > 0) finish(builder.plans.removeFirst());
        Jval result = operation(receipt);
        expect(result, "FAILED");
        counts(result, accepted, 0, accepted, 5 - accepted);
        check(expected.equals(code(item(result, accepted))) && plans() == 0, "查询不得重试节流项");
    }

    private void nextWorld() {
        dispatcher.invalidateWorldSession();
        Vars.world.tiles = new Tiles(32, 32);
        Vars.world.tiles.fill();
        Vars.state.tick = 0;
        dispatcher.updateSessionSnapshot();
    }

    private void advance(long ticks) {
        Vars.state.tick += ticks;
        dispatcher.updateSessionSnapshot();
    }

    private static Jval item(Jval receipt, int index) {
        return receipt.get("actions").asArray().get(index);
    }

    private static String code(Jval value) {
        return JsonUtil.getString(value, "errorCode", "");
    }

    private void expect(Jval result, String expected) {
        check(expected.equals(status(result)) && result.getBool("verified", false) == "COMPLETED".equals(expected),
            "预期 " + expected + "，实际 " + result);
    }

    private void counts(Jval value, int accepted, int queued, int completed, int failed) {
        check(value.getInt("acceptedCount", -1) == accepted && value.getInt("queuedCount", -1) == queued
            && value.getInt("completedCount", -1) == completed && value.getInt("failedCount", -1) == failed,
            "批次计数与实际子项不符 " + value);
    }

    private Jval place(int x) {
        Jval action = JsonUtil.obj();
        action.put("type", "place_block");
        action.put("block", belt.name);
        action.put("x", x);
        action.put("y", 10);
        action.put("rotation", 1);
        return action;
    }

    private Jval batch(boolean stop, Jval... actions) {
        Jval params = JsonUtil.obj();
        Jval array = JsonUtil.arr();
        for (Jval action : actions) array.add(action);
        params.put("actions", array);
        params.put("stopOnError", stop);
        return dispatch("batch_actions", params);
    }

    private Building finish(BuildPlan plan) {
        Tile tile = Vars.world.tile(plan.x, plan.y);
        tile.updateBlockReference(plan.block);
        Building building = plan.block.newBuilding();
        building.block = plan.block;
        building.tile = tile;
        building.team = builder.team;
        building.rotation = plan.rotation;
        tile.build = building;
        return building;
    }

    private Jval operation(Jval receipt) {
        Jval params = JsonUtil.obj();
        params.put("operationId", receipt.getString("operationId", ""));
        return dispatch("get_operation", params).get("operation");
    }

    private int plans() {
        return dispatch("get_build_plans", JsonUtil.obj()).getInt("count", -1);
    }

    private static String status(Jval value) {
        return value.getString("status", "");
    }

    private Jval dispatch(String method, Jval params) {
        Jval response = dispatcher.dispatch(Jval.valueOf(1), method, params);
        if (!response.getBool("ok", false)) throw new AssertionError(method + " 分发失败 " + response.get("error"));
        return response.get("result");
    }

    private void check(boolean condition, String message) {
        checks++;
        if (!condition) throw new AssertionError(message);
    }
}

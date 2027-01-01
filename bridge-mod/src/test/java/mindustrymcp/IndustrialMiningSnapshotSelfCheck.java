package mindustrymcp;

import arc.Core;
import arc.mock.MockApplication;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.content.UnitTypes;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.Groups;
import mindustry.gen.UnitEntity;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.production.Drill;
import mindustrymcp.IndustrialOutletTrace.Facility;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import static mindustrymcp.IndustrialSnapshotSelfCheck.*;
import static mindustrymcp.JsonUtil.*;
import static mindustrymcp.PlanningHandlers.coordinate;
import static mindustrymcp.PlanningHandlers.sha256;

/** 通过生产调度入口读取官方内容和内存格子，不启动游戏、服务器或存档。 */
public final class IndustrialMiningSnapshotSelfCheck {
    private static final String FREEZE = "l2_planning.freeze_mining_snapshot";
    private static final String PAGE = "l2_planning.get_mining_snapshot_page";
    private static final String CHECK = "l2_planning.check_mining_placements";
    private static int checks;

    private IndustrialMiningSnapshotSelfCheck() {}

    public static void main(String[] args) {
        boolean foundation = args.length == 1 && args[0].equals("--foundation-wire");
        initialize(256, 64, 196, 24, foundation);
        check(mindustry.core.Version.build == 160 && mindustry.core.Version.revision == 9
            && "official".equals(mindustry.core.Version.type), "只接受官方 160.9 依赖");
        core.storageCapacity = 30000;
        for (var item : Vars.content.items()) core.items.set(item, 20000);
        Vars.state.tick = 80.25;
        boolean wireMode = args.length == 1 && args[0].equals("--wire");
        Vars.state.updateId = wireMode ? 9007199254740993L : 19;
        for (int x = 56; x < 71; x++) {
            for (int y = 20; y < 30; y++) Vars.world.tile(x, y).setOverlayQuiet(Blocks.oreCopper);
        }
        boolean multi = foundation || args.length == 1 && args[0].equals("--multi-wire");
        if (multi || args.length == 0) {
            Jval result = multiWire();
            if (multi) {
                System.out.println(stringifyCompact(result));
                return;
            }
            System.out.println("PASS BRG07-FIVE");
            verifyLeadOrder();
            System.out.println("PASS BRG07-LEAD");
        }
        boolean mixed = args.length == 1 && args[0].equals("--joint-mixed-wire");
        if (mixed) {
            for (int x = 178; x <= 183; x++) {
                for (int y = 19; y <= 26; y++) Vars.world.tile(x, y).setOverlayQuiet(y < 25 ? Blocks.oreCopper : Blocks.oreLead);
            }
        }
        boolean jointWire = mixed || args.length == 1 && args[0].equals("--joint-wire");
        if (jointWire) Vars.state.updateId = 9007199254740993L;
        if (!wireMode) {
            Jval wire = jointWire();
            if (jointWire) {
                System.out.println(stringifyCompact(wire));
                return;
            }
            System.out.println("PASS BRG06-JOINT");
        }
        Building press = building(Blocks.graphitePress, 127, 35);
        Jval frozen = reply(FREEZE, request());
        Jval ref = frozen.get("result").get("freezeRef");
        Jval pages = pages(frozen.get("result"));
        Jval layout = lines();
        Jval checked = reply(CHECK, withRef(ref, layout));
        accepted(checked, 262);
        check(checked.get("result").getBool("sameFrame", false), "同一次更新");
        check(checked.get("result").get("preflight").get("totalCost").get("copper").asInt() == 284, "合计 284 铜");
        verifyPages(pages, press.id);
        if (wireMode) {
            Jval overlap = conflict();
            Jval rejected = bridge.dispatch(Jval.valueOf(1), CHECK, withRef(ref, overlap));
            Jval missing = lines();
            missing.get("links").asArray().remove(12);
            Jval incomplete = reply(CHECK, withRef(ref, missing));
            Vars.state.updateId++;
            Vars.state.tick = 80.5;
            Jval later = reply(CHECK, withRef(ref, layout));
            Jval plant = plantWire();
            System.out.println(stringifyCompact(obj().put("request", request()).put("frozen", frozen)
                .put("pages", pages).put("layout", layout).put("checked", checked).put("later", later)
                .put("overlap", overlap).put("rejected", rejected).put("incomplete", incomplete)
                .put("plant", plant).put("dense", denseWire(2049))));
            return;
        }
        verifyGroup(ref);
        verifyFreshness(ref, pages);
        verifyBounds();
        verifyLifecycle();
        verifyPlant();
        verifyBuilt();
        for (int count : new int[]{2048, 2049}) {
            Jval dense = denseWire(count);
            check(dense.get("checked").get("result").get("previewOnly").asBool() == (count > 2048),
                "小区域也须核对旧矿簇扫描上限 " + count);
        }
        check(core.items.get(Items.copper) == 20000 && Team.sharded.data().plans.isEmpty()
            && Team.sharded.data().buildings.size == 2, "冻结、读页、预检不得写入");
        System.out.println("PASS BRG06-V2");
        verifyMultiLimit();
        System.out.println("PASS BRG07-LIMIT");
        System.out.println("IndustrialMiningSnapshotSelfCheck OK assertions=" + checks
            + " request=" + sha256(stringifyCompact(request())) + " layout=" + sha256(stringifyCompact(layout)));
    }

    private static final String START = "l2_planning.freeze_joint_mining_snapshot";
    private static final String MANIFEST = "l2_planning.get_joint_mining_manifest";
    private static final String READ = "l2_planning.get_joint_mining_page";
    private static final String VERIFY = "l2_planning.check_joint_mining_placements";

    private static void verifyLeadOrder() {
        int[][] cells = {{1,1}, {1,2}, {2,1}, {2,3}, {60,50}, {100,50}, {200,50}};
        for (int[] p : cells) Vars.world.tile(p[0], p[1]).setOverlayQuiet(Blocks.oreLead);
        try {
            Jval request = request().put("mode", "multi_cluster_v1").put("products", arr().add("item:lead"));
            request.remove("seed");
            String first = null;
            for (int[] order : new int[][]{{2,3,4,5,6}, {6,5,4,3,1}}) {
                Jval seeds = arr();
                for (int i : order) seeds.add(coordinate(cells[i][0], cells[i][1]).put("resourceId", "item:lead"));
                Jval ticket = reply(START, request.put("seeds", seeds)).get("result");
                Jval header = reply(MANIFEST, obj().put("freezeId", ticket.get("freezeId"))).get("result");
                Jval scan = parse(header.getString("manifest")).get("facts").get("scan");
                check(scan.getInt("scannedCount", -1) == 7 && scan.get("clusters").asArray().first().getInt("scannedCount", -1) == 3
                    && "MINIMUM_SCOPE_LIMIT".equals(scan.get("previewReasons").asArray().first().asString()), "五片铅联合下界");
                Jval rows = arr();
                for (int i = 0; i < 4; i++) {
                    String payload = reply(READ, page(header.get("freezeRef"), i)).get("result").getString("payload");
                    for (Jval row : parse(payload).get("oreTiles").asArray()) rows.add(row);
                }
                if (first == null) first = stringifyCompact(rows);
                else check(first.equals(stringifyCompact(rows)), "换序和同片换种子不能改变逐格编号");
            }
        } finally {
            for (int[] p : cells) Vars.world.tile(p[0], p[1]).setOverlayQuiet(Blocks.air);
        }
    }

    private static Jval multiWire() {
        Jval request = request().put("mode", "multi_cluster_v1"), seeds = arr(), places = arr(), links = arr();
        request.remove("seed");
        request.put("seeds", seeds);
        int[][] cells = {{196,20}, {187,26}, {182,23}, {186,25}, {183,24}};
        for (int[] cell : cells) {
            Vars.world.tile(cell[0], cell[1]).setOverlayQuiet(Blocks.oreCopper);
            seeds.add(coordinate(cell[0], cell[1]).put("resourceId", "item:copper"));
        }
        Vars.world.tile(183, 23).setOverlayQuiet(Blocks.oreLead);
        var app = Core.app;
        AtomicLong posts = new AtomicLong();
        try {
            Core.app = new MockApplication() {
                @Override public void post(Runnable task) { posts.incrementAndGet(); task.run(); }
            };
            for (int y : new int[]{23, 25}) {
                int x = y == 23 ? 182 : 186;
                String last = "drill" + y;
                places.add(placement(last, y == 23 ? "mechanical-drill" : "pneumatic-drill", x, y)
                    .put("resourceId", "item:copper"));
                for (int i = x + 2; i < 195; i++) {
                    String next = "belt" + i + "-" + y;
                    places.add(placement(next, "conveyor", i, y));
                    links.add(link(last, next, "copper"));
                    last = next;
                }
                links.add(link(last, "core", "copper"));
            }
            Jval partial = parse(stringifyCompact(obj().put("placements", places).put("links", links)));
            places.add(placement("third", "mechanical-drill", 196, 20).put("resourceId", "item:copper"));
            places.add(placement("north", "conveyor", 196, 22).put("rotation", 1));
            links.add(link("third", "north", "copper")).add(link("north", "core", "copper"));
            Jval layout = obj().put("placements", places).put("links", links);
            Jval start = reply(START, request);
            Jval frozen = reply(MANIFEST, obj().put("freezeId", start.get("result").get("freezeId")));
            Jval ref = frozen.get("result").get("freezeRef"), pages = arr();
            for (int i = 0; i < 4; i++) pages.add(reply(READ, page(ref, i)));
            check(posts.get() == 1, "同料五片一次主线程采集");
            Jval checked = reply(VERIFY, withRef(ref, layout));
            accepted(checked, places.asArray().size);
            check(posts.get() == 2, "一次整案预检");
            Set<Integer> owners = new HashSet<>();
            for (Jval row : checked.get("result").get("outlets").asArray()) {
                for (Jval cell : row.get("oreClaims").asArray()) check(owners.add(cell.getInt("clusterId", -1)), "重复归属");
            }
            check(owners.equals(Set.of(0, 1, 2, 3, 4)), "五片全部归属");
            reject(VERIFY, withRef(ref, partial), "CLUSTER_INPUT_MISSING");
            Jval bad = parse(stringifyCompact(layout));
            bad.get("placements").asArray().first().put("oreClaims", arr());
            reject(VERIFY, withRef(ref, bad), "INVALID_PARAMS");
            Jval small = parse(stringifyCompact(request)).put("bounds", Jval.read("{x:175,y:16,width:29,height:18}"));
            Jval ticket = reply(START, small).get("result");
            Jval fresh = reply(MANIFEST, obj().put("freezeId", ticket.get("freezeId"))).get("result").get("freezeRef");
            reject(VERIFY, withRef(ref, layout), "FREEZE_MISMATCH");
            Jval ok = reply(VERIFY, withRef(fresh, layout)).get("result");
            check(ok.getBool("canPlace", false) && !ok.getBool("previewOnly", true)
                && !ok.getBool("executable", true) && ok.getInt("queuedCount", -1) == 0, "范围内仍只读");
            verifyJointLifecycle(small, layout);
            Jval overlap = parse(stringifyCompact(layout));
            overlap.get("placements").add(placement("double", "mechanical-drill", 182, 23).put("resourceId", "item:copper"));
            reject(VERIFY, withRef(fresh, overlap), "DUPLICATE_ORE_TILE");
            small.get("seeds").asArray().remove(4);
            ticket = reply(START, small).get("result");
            fresh = reply(MANIFEST, obj().put("freezeId", ticket.get("freezeId"))).get("result").get("freezeRef");
            reject(VERIFY, withRef(fresh, layout), "ORE_MISMATCH");
            check(Team.sharded.data().plans.isEmpty() && core.items.get(Items.copper) == 20000, "零入队零扣料");
            return obj().put("start", start).put("request", request).put("frozen", frozen)
                .put("pages", pages).put("layout", layout).put("checked", checked);
        } finally {
            Core.app = app;
            for (int[] cell : cells) Vars.world.tile(cell[0], cell[1]).setOverlayQuiet(Blocks.air);
            Vars.world.tile(183, 23).setOverlayQuiet(Blocks.air);
        }
    }

    private static Jval jointWire() {
        Jval request = request();
        request.remove("seed");
        Jval seeds = arr(), placements = arr(), links = arr();
        request.put("seeds", seeds).put("products", arr().add("item:copper").add("item:lead"));
        for (int y : new int[]{23, 25}) {
            String item = y == 23 ? "copper" : "lead";
            Vars.world.tile(182, y).setOverlayQuiet(y == 23 ? Blocks.oreCopper : Blocks.oreLead);
            seeds.add(coordinate(182, y).put("resourceId", "item:" + item));
            placements.add(placement(item, "mechanical-drill", 182, y).put("resourceId", "item:" + item));
            String last = item;
            for (int x : new int[]{184, 185, 188, 189, 190, 191, 192, 193, 194}) {
                String id = item + x;
                Jval row = placement(id, x == 185 || x == 188 ? "bridge-conveyor" : "conveyor", x, y);
                if (x == 185) row.put("bridgeTargetId", item + 188);
                placements.add(row);
                links.add(link(last, id, item));
                last = id;
            }
            links.add(link(last, "core", item));
        }
        Jval layout = obj().put("placements", placements).put("links", links);
        var app = Core.app;
        AtomicLong calls = new AtomicLong();
        try {
            Core.app = new MockApplication() {
                @Override public void post(Runnable task) { calls.incrementAndGet(); task.run(); }
            };
            Jval start = reply(START, request);
            Jval ticket = obj().put("freezeId", start.get("result").get("freezeId"));
            Jval frozen = reply(MANIFEST, ticket), ref = frozen.get("result").get("freezeRef");
            Jval pages = arr();
            for (int i = 0; i < 4; i++) pages.add(reply(READ, page(ref, i)));
            check(calls.get() == 1, "双矿采集只调度一次");
            Jval checked = reply(VERIFY, withRef(ref, layout));
            accepted(checked, 20);
            check(calls.get() == 2 && checked.get("result").get("outlets").asArray().size == 2, "整组一次");
            reject(CHECK, withRef(ref, layout), "FREEZE_MISMATCH");
            Jval bad = parse(stringifyCompact(layout));
            bad.get("placements").asArray().get(2).put("bridgeTargetId", "lead188");
            reject(VERIFY, withRef(ref, bad), "INVALID_BRIDGE");
            bad = parse(stringifyCompact(layout));
            bad.get("links").asArray().remove(0);
            reject(VERIFY, withRef(ref, bad), "OUTLET_LINK_MISMATCH");
            core.items.remove(Items.lead, 1);
            reject(VERIFY, withRef(ref, layout), "STALE");
            core.items.add(Items.lead, 1);
            reply(START, request);
            reject(READ, page(ref, 0), "SNAPSHOT_EXPIRED");
            reject(MANIFEST, ticket, "SNAPSHOT_EXPIRED");
            Jval small = parse(stringifyCompact(request)).put("bounds", Jval.read("{x:175,y:16,width:29,height:18}"));
            core.items.set(Items.lead, 23);
            Jval fresh = reply(START, small).get("result");
            Jval smallRef = reply(MANIFEST, obj().put("freezeId", fresh.get("freezeId"))).get("result").get("freezeRef");
            reject(VERIFY, withRef(smallRef, layout), "INSUFFICIENT_RESOURCES");
            core.items.set(Items.lead, 20000);
            var queue = new mindustry.game.Teams.BlockPlan(185, 23, (short)0, Blocks.itemBridge, null);
            Team.sharded.data().plans.addLast(queue);
            fresh = reply(START, small).get("result");
            smallRef = reply(MANIFEST, obj().put("freezeId", fresh.get("freezeId"))).get("result").get("freezeRef");
            reject(VERIFY, withRef(smallRef, layout), "BUILD_QUEUE_CONFLICT");
            check(Team.sharded.data().plans.removeFirst() == queue, "只读联合预检");
            verifyJointLifecycle(small, layout);
            return obj().put("start", start).put("request", request).put("frozen", frozen)
                .put("pages", pages).put("layout", layout).put("checked", checked);
        } finally {
            Core.app = app;
            for (int y : new int[]{23, 25}) Vars.world.tile(182, y).setOverlayQuiet(Blocks.air);
        }
    }

    private static void verifyJointLifecycle(Jval request, Jval layout) {
        AtomicLong nanos = new AtomicLong();
        BridgeDispatcher d = new BridgeDispatcher(false, 5000, nanos::get);
        PlanningHandlers.registerAll(d);
        d.updateSessionSnapshot();
        Jval id = Jval.valueOf(1);
        Jval ticket = d.dispatch(id, START, request).get("result");
        Jval ref = d.dispatch(id, MANIFEST, obj().put("freezeId", ticket.get("freezeId"))).get("result").get("freezeRef");
        Jval checked = d.dispatch(id, VERIFY, withRef(ref, layout)).get("result");
        check(checked.get("canPlace").asBool() && !checked.get("previewOnly").asBool() && !checked.get("executable").asBool(),
            "小范围也不能用预检执行");
        nanos.set(TimeUnit.SECONDS.toNanos(60));
        check("SNAPSHOT_EXPIRED".equals(d.dispatch(id, READ, page(ref, 0)).get("error").getString("code")), "联合冻结过期");
        d.invalidateWorldSession();
        check("WORLD_SESSION_CHANGED".equals(d.dispatch(id, READ, page(ref, 0)).get("error").getString("code")), "换局失效");
    }

    private static Jval request() {
        return Jval.read("""
            {"bounds":{"x":0,"y":0,"width":256,"height":64},"core":{"x":196,"y":24},
             "products":["item:copper"],"seed":{"x":63,"y":23,"resourceId":"item:copper"}}
            """);
    }

    /** 两座钻头横跨首块边界，末端各有一条独立的 130 格带。 */
    private static Jval lines() {
        return lines(23, 25);
    }

    private static Jval lines(int... rows) {
        Jval placements = arr(), links = arr();
        for (int y : rows) {
            String previous = "drill-" + y;
            placements.add(placement(previous, "mechanical-drill", 63, y == 23 ? 22 : 25).put("resourceId", "item:copper"));
            for (int x = 65; x <= 194; x++) {
                String id = "belt-" + x + "-" + y;
                placements.add(placement(id, "conveyor", x, y));
                links.add(link(previous, id, "copper"));
                previous = id;
            }
            links.add(link(previous, "core", "copper"));
        }
        return obj().put("placements", placements).put("links", links);
    }

    /** 区域和设施均在旧上限内，仅矿簇从旧阈值增至阈值加一。 */
    private static Jval denseWire(int count) {
        for (int i = 0; i < count; i++) Vars.world.tile(55 + i / 16, 16 + i % 16).setOverlayQuiet(Blocks.oreCopper);
        Jval request = request().put("bounds", Jval.read("{x:50,y:13,width:153,height:22}"));
        Jval wire = smallWire(request, lines(23));
        String manifest = wire.get("frozen").get("result").getString("manifest");
        check(parse(manifest).get("facts").get("scan").get("scannedCount").asInt() == count, "密集矿簇格数");
        return wire;
    }

    // 接续 2049 格旧案，第一片保留 2047 格，第二片从一格增至两格。
    private static void verifyMultiLimit() {
        Vars.world.tile(183, 16).setOverlayQuiet(Blocks.air);
        Vars.world.tile(182, 31).setOverlayQuiet(Blocks.air);
        Jval request = request().put("mode", "multi_cluster_v1").put("bounds", Jval.read("{x:50,y:13,width:153,height:22}"));
        request.put("seeds", arr().add(request.get("seed")).add(coordinate(190, 25).put("resourceId", "item:copper")));
        request.remove("seed");
        Jval layout = lines(23);
        layout.get("placements").add(placement("extra", "mechanical-drill", 190, 25).put("resourceId", "item:copper"));
        String last = "extra";
        for (int x = 192; x <= 194; x++) {
            String next = "extra" + x;
            layout.get("placements").add(placement(next, "conveyor", x, 25));
            layout.get("links").add(link(last, next, "copper"));
            last = next;
        }
        layout.get("links").add(link(last, "core", "copper"));
        for (int i = 0; i <= 1; i++) {
            Vars.world.tile(190 + i, 25).setOverlayQuiet(Blocks.oreCopper);
            Jval ticket = reply(START, request).get("result");
            Jval header = reply(MANIFEST, obj().put("freezeId", ticket.get("freezeId"))).get("result");
            Jval scan = parse(header.getString("manifest")).get("facts").get("scan");
            check(scan.getInt("scannedCount", -1) == 2048 + i && scan.get("previewReasons").asArray().size == i,
                "逐片累计不得按钻位缩数");
            Jval result = reply(VERIFY, withRef(header.get("freezeRef"), layout)).get("result");
            check(result.getBool("canPlace", false) && result.getBool("previewOnly", false) == (i == 1)
                && !result.getBool("executable", true) && result.getInt("queuedCount", -1) == 0, "联合扫描上限");
        }
    }

    private static Jval withRef(Jval ref, Jval layout) {
        return obj().put("freezeRef", ref).put("placements", layout.get("placements")).put("links", layout.get("links"));
    }

    private static Jval conflict() {
        Jval candidate = lines();
        candidate.get("placements").add(placement("overlap", "power-node", 64, 22));
        return candidate;
    }

    private static void verifyGroup(Jval ref) {
        reject(CHECK, withRef(ref, conflict()), "INTRA_BLUEPRINT_OVERLAP");
        reject(CHECK, withRef(ref, lines()).put("ignoreUnits", true), "INVALID_PARAMS");
        Jval full = lines();
        Jval places = full.get("placements");
        for (int i = 0; places.asArray().size < 1024; i++) {
            places.add(placement("node" + i, "power-node", 4 + i % 200, 42 + i / 200));
        }
        accepted(reply(CHECK, withRef(ref, full)), 1024);
        places.add(placement("one-more", "power-node", 3, 42));
        reject(CHECK, withRef(ref, full), "LAYOUT_LIMIT_EXCEEDED");
        Jval edges = lines();
        Jval links = edges.get("links");
        while (links.asArray().size < 4096) links.add(links.asArray().first());
        // 4096 条能进入整组拓扑校验，不能把重复边当作另一条合法线路。
        reject(CHECK, withRef(ref, edges), "DUPLICATE_LINK");
        links.add(links.asArray().first());
        reject(CHECK, withRef(ref, edges), "LAYOUT_LIMIT_EXCEEDED");
        Jval missing = lines();
        missing.get("links").asArray().remove(12);
        reject(CHECK, withRef(ref, missing), "OUTLET_LINK_MISMATCH");
    }

    private static void verifyFreshness(Jval ref, Jval pages) {
        Jval layout = lines();
        reject(PAGE, page(ref, -1), "INVALID_PAGE");
        reject(PAGE, page(ref, 4), "INVALID_PAGE");
        Vars.state.tick = 79;
        bridge.updateSessionSnapshot();
        reject(PAGE, page(ref, 0), "STALE");
        Vars.state.tick = 80.25;
        bridge.updateSessionSnapshot();
        for (String field : List.of("bridgeInstanceId", "freezeId", "globalDigest", "updateId", "tickBits")) {
            Jval bad = parse(stringifyCompact(ref)).put(field, "other");
            reject(PAGE, page(bad, 0), "FREEZE_MISMATCH");
            reject(CHECK, withRef(bad, layout), "FREEZE_MISMATCH");
        }
        core.items.set(Items.copper, 19999);
        reject(CHECK, withRef(ref, layout), "STALE");
        core.items.set(Items.copper, 20000);
        Vars.state.rules.buildCostMultiplier = 2f;
        reject(CHECK, withRef(ref, layout), "STALE");
        Vars.state.rules.buildCostMultiplier = 1f;
        var conveyor = (Conveyor)Blocks.conveyor;
        float displayed = conveyor.displayedSpeed;
        conveyor.displayedSpeed = displayed + 1;
        reject(CHECK, withRef(ref, layout), "STALE");
        conveyor.displayedSpeed = displayed;
        var plan = new mindustry.game.Teams.BlockPlan(100, 23, (short)0, Blocks.conveyor, null);
        Team.sharded.data().plans.addLast(plan);
        reject(CHECK, withRef(ref, layout), "STALE");
        check(Team.sharded.data().plans.removeFirst() == plan, "不得移除原队列");
        UnitEntity unit = UnitEntity.create();
        unit.team = Team.crux;
        unit.type = UnitTypes.dagger;
        unit.hitSize = unit.type.hitSize;
        unit.set(165 * Vars.tilesize, 28 * Vars.tilesize);
        Groups.unit.add(unit);
        var collisions = new mindustry.entities.EntityCollisions();
        collisions.updatePhysics(Groups.unit);
        check(mindustry.entities.Units.anyEntities(unit.x - 4, unit.y - 4, 8, 8), "对照地面单位确实占格");
        reject(CHECK, withRef(ref, layout), "STALE");
        Groups.unit.remove(unit);
        collisions.updatePhysics(Groups.unit);
        Vars.state.updateId++;
        Jval newer = reply(CHECK, withRef(ref, layout)).get("result");
        check(!newer.get("sameFrame").asBool() && newer.get("checkedFrame").getString("updateId").equals("20")
            && newer.get("checkedFrame").getString("tickBits").equals(ref.getString("tickBits")), "相同 tick 不同更新");
        Vars.state.tick = 80.75;
        Jval fractional = reply(CHECK, withRef(ref, layout)).get("result");
        check(!fractional.get("sameFrame").asBool() && fractional.get("checkedFrame").get("sampledTick").asInt() == 80
            && !fractional.get("checkedFrame").getString("tickBits").equals(ref.getString("tickBits")), "同整数 tick 的原始位不同");
        Vars.world.tile(64, 23).setOverlayQuiet(Blocks.oreLead);
        reject(CHECK, withRef(ref, layout), "STALE");
        // 取页不允许回到世界取格子，已发布的快照在世界引用不可用时仍能按原文读出。
        var world = Vars.world;
        try {
            Vars.world = null;
            check(reply(PAGE, page(ref, 1)).get("result").getString("payload")
                .equals(pages.asArray().get(1).get("result").getString("payload")), "分页重新采样");
        } finally {
            Vars.world = world;
            Vars.world.tile(64, 23).setOverlayQuiet(Blocks.oreCopper);
        }
        Jval replacement = reply(FREEZE, request()).get("result").get("freezeRef");
        check(!replacement.getString("freezeId").equals(ref.getString("freezeId")), "重新冻结未换号");
        reject(PAGE, page(ref, 1), "FREEZE_MISMATCH");
        reject(CHECK, withRef(ref, layout), "FREEZE_MISMATCH");
        bridge.invalidateWorldSession();
        bridge.updateSessionSnapshot();
        reject(PAGE, page(replacement, 2), "WORLD_SESSION_CHANGED");
        reject(CHECK, withRef(replacement, layout), "WORLD_SESSION_CHANGED");
    }

    private static void verifyBounds() {
        reject(FREEZE, request().put("bounds", Jval.read("{x:0,y:0,width:16385,height:1}")), "SCAN_TRUNCATED");
        reject(FREEZE, request().put("bounds", Jval.read("{x:57,y:18,width:145,height:16}")), "SCAN_TRUNCATED");
        reject(FREEZE, request().put("bounds", Jval.read("{x:56,y:18,width:145,height:16}")), "SCAN_TRUNCATED");
        reject(FREEZE, request().put("bounds", Jval.read("{x:55,y:18,width:143,height:16}")), "NEIGHBORHOOD_INCOMPLETE");
        reject(FREEZE, request().put("team", "crux"), "INVALID_PARAMS");
        Vars.world.tile(0, 28).setOverlayQuiet(Blocks.oreCopper);
        Jval edge = request().put("seed", coordinate(0, 28).put("resourceId", "item:copper"));
        Jval view = reply(FREEZE, edge).get("result");
        check(parse(view.getString("manifest")).get("facts").get("scan").get("scannedCount").asInt() == 1,
            "世界真实边界可证明完整");
        Vars.world.tile(0, 28).setOverlayQuiet(Blocks.air);
        core.items.set(Items.copper, 200);
        Jval ref = reply(FREEZE, request()).get("result").get("freezeRef");
        reject(CHECK, withRef(ref, lines()), "INSUFFICIENT_RESOURCES");
        check(core.items.get(Items.copper) == 200, "分线各够但两线合计不够，不能扣料");
        core.items.set(Items.copper, 20000);
        var plan = new mindustry.game.Teams.BlockPlan(130, 25, (short)0, Blocks.conveyor, null);
        Team.sharded.data().plans.addLast(plan);
        ref = reply(FREEZE, request()).get("result").get("freezeRef");
        reject(CHECK, withRef(ref, lines()), "BUILD_QUEUE_CONFLICT");
        check(Team.sharded.data().plans.removeFirst() == plan, "不得重写队列");
    }

    private static void verifyLifecycle() {
        int total = IndustrialMiningSnapshot.MAX_BYTES;
        for (int limit : new int[]{IndustrialMiningSnapshot.MAX_PAGE_BYTES, IndustrialMiningSnapshot.MAX_MANIFEST_BYTES}) {
            check(IndustrialMiningSnapshot.checkedSize(total - limit, limit, limit) == total, "字节上限应包含等号");
            for (int[] parts : new int[][]{{0, limit + 1}, {total - limit + 1, limit}}) {
                try {
                    IndustrialMiningSnapshot.checkedSize(parts[0], parts[1], limit);
                    throw new AssertionError("字节超限未拒绝");
                } catch (BridgeDispatcher.BridgeException ex) {
                    check("FREEZE_BYTE_LIMIT".equals(ex.code), "字节超限拒因");
                }
            }
        }
        AtomicLong clock = new AtomicLong();
        BridgeDispatcher test = new BridgeDispatcher(false, 5000, clock::get);
        PlanningHandlers.registerAll(test);
        test.updateSessionSnapshot();
        var app = Core.app;
        var calls = new AtomicLong();
        Jval ref;
        try {
            // 生产分派器仍走 Core.app.post。只替换离线应用，统计提交给主线程的任务数。
            Core.app = new MockApplication() {
                @Override public void post(Runnable task) {
                    calls.incrementAndGet();
                    task.run();
                }
            };
            Jval view = test.dispatch(Jval.valueOf(1), FREEZE, request()).get("result");
            ref = view.get("freezeRef");
            check(calls.get() == 1, "冻结必须恰好提交一次主线程任务");
            for (int i = 0; i < 4; i++) {
                Jval row = test.dispatch(Jval.valueOf(1), PAGE, page(ref, i));
                check(row.getBool("ok", false) && calls.get() == 1, "读取冻结分页不得再次调度主线程");
            }
            accepted(test.dispatch(Jval.valueOf(1), CHECK, withRef(ref, lines())), 262);
            check(calls.get() == 2, "整组预检必须恰好提交一次主线程任务");
        } finally {
            Core.app = app;
        }
        clock.set(TimeUnit.MILLISECONDS.toNanos(IndustrialMiningSnapshot.TTL_MS) - 1);
        check(test.dispatch(Jval.valueOf(1), PAGE, page(ref, 0)).get("ok").asBool(), "有效期内误拒");
        clock.incrementAndGet();
        test.miningSnapshots.expire();
        for (String method : List.of(PAGE, CHECK)) {
            Jval result = test.dispatch(Jval.valueOf(1), method, method.equals(PAGE) ? page(ref, 0) : withRef(ref, lines()));
            check("SNAPSHOT_EXPIRED".equals(result.get("error").getString("code")), "过期缓存仍能读取或预检");
        }
        BridgeDispatcher slow = new BridgeDispatcher(false, 5000,
            () -> clock.getAndAdd(TimeUnit.MILLISECONDS.toNanos(IndustrialMiningSnapshot.MAX_WORK_MS)));
        PlanningHandlers.registerAll(slow);
        slow.updateSessionSnapshot();
        Jval result = slow.dispatch(Jval.valueOf(1), FREEZE, request());
        check("FREEZE_TIMEOUT".equals(result.get("error").getString("code")), "超时必须拒绝");
    }

    private static Jval page(Jval ref, int index) {
        return obj().put("freezeRef", ref).put("pageIndex", index);
    }

    private static Jval pages(Jval frozen) {
        Jval ref = frozen.get("freezeRef"), rows = arr();
        String manifest = frozen.getString("manifest");
        check(sha256(manifest).equals(ref.getString("globalDigest")), "全局摘要");
        Jval descriptors = parse(manifest).get("pages");
        check(descriptors.asArray().size == 4, "最大范围不能截断成旧版单块");
        int offset = 0;
        for (Jval descriptor : descriptors.asArray()) {
            int index = rows.asArray().size;
            Jval response = reply(PAGE, page(ref, index));
            String payload = response.get("result").getString("payload");
            check(sha256(payload).equals(descriptor.getString("digest"))
                && descriptor.get("bytes").asInt() == payload.getBytes(StandardCharsets.UTF_8).length, "分页摘要与字节数");
            check(descriptor.get("offset").asInt() == offset && descriptor.get("count").asInt() == 4096
                && descriptor.get("pageIndex").asInt() == index, "分页覆盖");
            offset += descriptor.get("count").asInt();
            rows.add(response);
        }
        return rows;
    }

    private static void verifyPages(Jval pages, int pressId) {
        Set<Integer> cells = new HashSet<>();
        int cluster = 0, sites = 0, pressCells = 0, centers = 0;
        for (Jval row : pages.asArray()) {
            Jval payload = parse(row.get("result").getString("payload"));
            for (Jval tile : payload.get("tiles").asArray()) {
                int x = tile.get("x").asInt(), y = tile.get("y").asInt();
                if (!cells.add(x * 64 + y)) throw new AssertionError("重复格");
                if (x >= 127 && x <= 128 && y >= 35 && y <= 36
                    && tile.get("building").get("x").asInt() == 127) pressCells++;
            }
            cluster += payload.get("oreTiles").asArray().size;
            for (Jval b : payload.get("buildings").asArray()) if (b.get("id").asInt() == pressId) centers++;
            for (Jval site : payload.get("drillSites").asArray()) {
                if (site.get("x").asInt() == 63 && site.get("y").asInt() == 22
                    && site.get("effectiveOreCount").asInt() == 4) sites++;
            }
        }
        check(cells.size() == 16384 && cluster == 150 && sites == 2 && pressCells == 4 && centers == 1,
            "必须跨块保留整簇、两种钻位与单一建筑实体");
    }

    /** 计划中的三钻五格几何平移到内存图。这里手填布局只验证端口与追踪，不证明求解器会生成它。 */
    private static Jval plantWire() {
        Jval layout = obj().put("placements", arr()).put("links", arr());
        Jval places = layout.get("placements"), links = layout.get("links");
        for (int x = 187; x <= 191; x++) {
            for (int y = 28; y <= 31; y++) Vars.world.tile(x, y).setOverlayQuiet(Blocks.oreCoal);
        }
        for (int x : new int[]{187, 190, 189}) {
            String id = "coal" + x;
            places.add(placement(id, "pneumatic-drill", x, x == 189 ? 30 : 28).put("resourceId", "item:coal"));
            links.add(link(id, "feed29", "coal"));
            if (x != 189) links.add(link(id, "feed28", "coal"));
        }
        for (int y = 29; y >= 25; y--) {
            places.add(placement("feed" + y, "conveyor", 189, y).put("rotation", 3));
            links.add(link("feed" + y, y == 25 ? "press" : "feed" + (y - 1), "coal"));
        }
        places.add(placement("press", "graphite-press", 189, 23));
        String previous = "press";
        for (int x = 191; x <= 194; x++) {
            places.add(placement("out" + x, "conveyor", x, 23));
            links.add(link(previous, "out" + x, "graphite"));
            previous = "out" + x;
        }
        links.add(link(previous, "core", "graphite"));
        Jval request = request().put("products", arr().add("item:graphite"))
            .put("bounds", Jval.read("{x:180,y:18,width:24,height:18}"))
            .put("seed", coordinate(187, 28).put("resourceId", "item:coal"));
        return smallWire(request, layout);
    }

    /** 同一张小图供两代工业客户端对照，原生分派、原文页与预检回执都保留。 */
    static Jval smallWire(Jval request, Jval layout) {
        Jval frozen = reply(FREEZE, request), ref = frozen.get("result").get("freezeRef");
        Jval pages = arr().add(reply(PAGE, page(ref, 0)));
        Jval result = reply(CHECK, withRef(ref, layout));
        check(result.get("result").get("canPlace").asBool(), "完整小图 " + result.get("result").get("reasonCodes"));
        return obj().put("request", request).put("layout", layout).put("frozen", frozen).put("pages", pages).put("checked", result);
    }

    private static void verifyPlant() {
        Jval wire = plantWire(), layout = wire.get("layout"), request = wire.get("request");
        Jval ref = wire.get("frozen").get("result").get("freezeRef");
        Jval result = wire.get("checked").get("result");
        check(!result.get("previewOnly").asBool() && !result.get("executable").asBool(), "小布局也不能凭预检直接施工");
        Jval outlets = result.get("outlets");
        check(outlets.asArray().size == 4, "每个源只计一次");
        for (int i = 0; i < 3; i++) {
            Jval route = outlets.asArray().get(i);
            check(route.get("contactIds").asArray().size == (i == 2 ? 1 : 2)
                && route.get("contactIds").asArray().first().asString().equals("feed29")
                && route.getString("terminalId").equals("press") && route.get("terminalBuildingId").isNull(),
                "多接触和合流后缀均须返回同一真实终点");
        }
        Jval missing = parse(stringifyCompact(layout));
        missing.get("links").asArray().remove(1);
        reject(CHECK, withRef(ref, missing), "OUTLET_LINK_MISMATCH");
        Jval second = parse(stringifyCompact(layout));
        second.get("placements").add(placement("side", "conveyor", 186, 28).put("rotation", 2))
            .add(placement("other", "graphite-press", 184, 28));
        second.get("links").add(link("coal187", "side", "coal")).add(link("side", "other", "coal"));
        reject(CHECK, withRef(ref, second), "AMBIGUOUS_DRILL_USE");
        var side = (Conveyor.ConveyorBuild)building(Blocks.conveyor, 186, 28);
        side.rotation = 2;
        side.len = 3;
        for (int i = 0; i < side.len; i++) side.ids[i] = Items.coal;
        reject(CHECK, withRef(ref, layout), "STALE");
        ref = reply(FREEZE, request).get("result").get("freezeRef");
        reject(CHECK, withRef(ref, layout), "UNDECLARED_OUTLET");
        check(side.len == 3, "暂满旁带不能被清空或忽略");
        clear(side);
        Building press = building(Blocks.graphitePress, 189, 23);
        ref = reply(FREEZE, request).get("result").get("freezeRef");
        Jval p = layout.get("placements").asArray().get(8).put("reusedExisting", true);
        reject(CHECK, withRef(ref, layout), "REUSED_PLACEMENT_MISMATCH");
        p.put("buildingId", press.id + 1);
        reject(CHECK, withRef(ref, layout), "REUSED_PLACEMENT_MISMATCH");
        p.put("buildingId", press.id);
        Jval reuse = reply(CHECK, withRef(ref, layout)).get("result");
        check(reuse.get("canPlace").asBool() && reuse.get("preflight").get("itemCount").asInt() == 12
            && reuse.get("outlets").asArray().first().get("terminalBuildingId").asInt() == press.id, "复用按实际编号核对且不计新增材料");
        press.items.set(Items.coal, 1);
        reject(CHECK, withRef(ref, layout), "STALE");
        press.items.set(Items.coal, 0);
        clear(press);
        Building replacement = building(Blocks.graphitePress, 189, 23);
        reject(CHECK, withRef(ref, layout), "STALE");
        clear(replacement);
        ((Cell)Vars.world.tile(193, 23)).ground(Blocks.tar);
        ref = reply(FREEZE, request).get("result").get("freezeRef");
        reject(CHECK, withRef(ref, plantLayoutWithoutReuse(layout)), "INVALID_PLACEMENT");
        ((Cell)Vars.world.tile(193, 23)).ground(Blocks.stone);
    }

    private static Jval plantLayoutWithoutReuse(Jval layout) {
        Jval press = layout.get("placements").asArray().get(8);
        press.remove("reusedExisting");
        press.remove("buildingId");
        return layout;
    }

    /** 压机贴着入料带时石墨也可能倒灌。原料两轴分开仍不能放过成品串料。 */
    private static void verifyBuilt() {
        var bounds = new PlanningHandlers.Bounds(0, 0, 256, 64, 0, 0, 256, 64, false);
        var left = (Drill.DrillBuild)building(Blocks.mechanicalDrill, 9, 10);
        var bottom = (Drill.DrillBuild)building(Blocks.mechanicalDrill, 13, 6);
        left.dominantItem = bottom.dominantItem = Items.coal;
        Building east = building(Blocks.conveyor, 11, 10);
        Building east2 = building(Blocks.conveyor, 12, 10);
        Building north = building(Blocks.conveyor, 13, 8);
        Building north2 = building(Blocks.conveyor, 13, 9);
        north.rotation = north2.rotation = 1;
        Building crossing = building(Blocks.junction, 13, 10);
        Building rightPress = building(Blocks.graphitePress, 14, 10);
        Building topPress = building(Blocks.graphitePress, 12, 11);
        List<Building> physical = List.of(left, bottom, east, east2, north, north2, crossing, rightPress, topPress);
        List<Facility> actual = physical.stream().map(b -> new Facility("actual-" + b.id, b.block, b.tileX(), b.tileY(),
            b.rotation, b instanceof Drill.DrillBuild ? "item:coal" : null, b.id)).toList();
        try {
            IndustrialOutletTrace.traceBuilt(Team.sharded, bounds, actual);
            throw new AssertionError("石墨倒灌煤带应拒绝");
        } catch (BridgeDispatcher.BridgeException ex) {
            check("MIXED_PATH".equals(ex.code), "成品串料 " + ex.code);
        }
        int id = rightPress.id;
        rightPress.id++;
        try {
            IndustrialOutletTrace.traceBuilt(Team.sharded, bounds, actual);
            throw new AssertionError("实物编号漂移");
        } catch (BridgeDispatcher.BridgeException ex) {
            check("REUSED_PLACEMENT_MISMATCH".equals(ex.code), "同型替换 " + ex.code);
        }
        rightPress.id = id;
        for (Building b : physical) clear(b);

        // 铜、铅分别穿过同一交叉器的两条轴，终点均为实物核心。
        List<Building> built = new ArrayList<>();
        var copper = (Drill.DrillBuild)building(Blocks.mechanicalDrill, 187, 20);
        var lead = (Drill.DrillBuild)building(Blocks.mechanicalDrill, 191, 16);
        copper.dominantItem = Items.copper;
        lead.dominantItem = Items.lead;
        built.add(copper);
        built.add(lead);
        built.add(building(Blocks.junction, 191, 20));
        for (int x = 189; x <= 196; x++) if (x != 191) belt(built, x, 20, x == 196 ? 1 : 0);
        for (int y = 21; y <= 22; y++) belt(built, 196, y, 1);
        for (int y = 18; y <= 24; y++) if (y != 20) belt(built, 191, y, y == 24 ? 0 : 1);
        for (int x = 192; x <= 194; x++) belt(built, x, 24, 0);
        List<Facility> lines = new ArrayList<>();
        lines.add(new Facility("core", core.block, core.tileX(), core.tileY(), core.rotation, null, core.id));
        for (Building b : built) {
            lines.add(new Facility("actual-" + b.id, b.block, b.tileX(), b.tileY(), b.rotation,
                b instanceof Drill.DrillBuild d ? "item:" + d.dominantItem.name : null, b.id));
        }
        var traced = IndustrialOutletTrace.traceBuilt(Team.sharded, bounds, lines);
        check(traced.outlets().size() == 2 && traced.outlets().stream().allMatch(o -> o.terminalBuildingId() == core.id)
            && traced.edges().size() == built.size() + 1, "双轴交叉应追到核心实物");
        var belt = (Conveyor.ConveyorBuild)built.get(3);
        belt.len = 1;
        belt.ids[0] = Items.lead;
        try {
            IndustrialOutletTrace.traceBuilt(Team.sharded, bounds, lines);
            throw new AssertionError("铜带混入铅未拒绝");
        } catch (BridgeDispatcher.BridgeException ex) {
            check("BELT_MATERIAL_MISMATCH".equals(ex.code), "旧带串料 " + ex.code);
        }
        belt.len = 0;
        var junction = (mindustry.world.blocks.distribution.Junction.JunctionBuild)built.get(2);
        junction.buffer.accept(0, Items.copper);
        junction.buffer.accept(1, Items.lead);
        check(IndustrialOutletTrace.traceBuilt(Team.sharded, bounds, lines).equals(traced), "两条轴同向在途不应串料");
        junction.buffer.indexes[2] = 1;
        try {
            IndustrialOutletTrace.traceBuilt(Team.sharded, bounds, lines);
            throw new AssertionError("交叉器反向旧料未拒绝");
        } catch (BridgeDispatcher.BridgeException ex) {
            check("EXISTING_FLOW_UNKNOWN".equals(ex.code), "反向旧料 " + ex.code);
        }
        junction.buffer.indexes[2] = 0;
        clear(built.remove(built.size() - 1));
        lines.remove(lines.size() - 1);
        try {
            IndustrialOutletTrace.traceBuilt(Team.sharded, bounds, lines);
            throw new AssertionError("实际断线未拒绝");
        } catch (BridgeDispatcher.BridgeException ex) {
            check("OPEN_OUTPUT_PATH".equals(ex.code), "断线 " + ex.code);
        }
        for (Building b : built) clear(b);
    }

    private static void belt(List<Building> built, int x, int y, int rotation) {
        Building b = building(Blocks.conveyor, x, y);
        b.rotation = rotation;
        built.add(b);
    }

    private static void accepted(Jval response, int count) {
        Jval result = response.get("result");
        check(result.getBool("canPlace", false) && result.get("preflight").get("itemCount").asInt() == count,
            "整组必须一次原生通过 " + result.get("reasonCodes"));
        check(result.getBool("previewOnly", false) && !result.getBool("executable", true)
            && !result.getBool("modifiesWorld", true) && result.get("queuedCount").asInt() == 0, "只读预览");
    }

    private static Jval reply(String method, Jval params) {
        Jval row = bridge.dispatch(Jval.valueOf(1), method, params);
        check(row.getBool("ok", false), method + " " + row.get("error"));
        return row;
    }

    private static void reject(String method, Jval params, String reason) {
        Jval row = bridge.dispatch(Jval.valueOf(1), method, params);
        if (!row.getBool("ok", false)) {
            check(reason.equals(row.get("error").getString("code")), "预期 " + reason + "，实际 " + row.get("error"));
        } else {
            Jval result = row.get("result");
            check(!result.getBool("canPlace", true) && result.get("queuedCount").asInt() == 0
                && result.get("reasonCodes").asArray().contains(r -> reason.equals(r.asString())),
                "预期 " + reason + "，实际 " + result.get("reasonCodes"));
        }
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
        checks++;
    }
}

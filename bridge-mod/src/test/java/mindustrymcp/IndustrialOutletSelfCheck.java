package mindustrymcp;

import arc.Events;
import arc.util.Interval;
import arc.util.Time;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.game.EventType;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.UnitEntity;
import mindustry.world.blocks.distribution.Conveyor.ConveyorBuild;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.Drill.DrillBuild;
import mindustry.world.blocks.production.GenericCrafter.GenericCrafterBuild;
import mindustry.world.modules.LiquidModule;
import mindustrymcp.IndustrialMeterSelfCheck.Fixture;
import mindustrymcp.IndustrialMeterSelfCheck.Products;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import mindustrymcp.IndustrialOutletTrace.Facility;
import java.util.function.Consumer;

import static mindustrymcp.IndustrialMeterSelfCheck.building;
import static mindustrymcp.IndustrialMeterSelfCheck.drill;
import static mindustrymcp.JsonUtil.arr;
import static mindustrymcp.JsonUtil.obj;

/** 只走内部 Bridge 入口。在内存地图上交叉核对真实占地、逐实体归属和库存边界。 */
public final class IndustrialOutletSelfCheck {
    private static int assertions;

    private IndustrialOutletSelfCheck() {}

    public static void main(String[] args) {
        IndustrialMeterSelfCheck.initialize();
        checkJointBridges();
        System.out.println("PASS BRG06-BRIDGES");
        List<String> missed = new ArrayList<>();
        for (boolean frame : new boolean[]{false, true}) {
            checkRejections(frame, missed);
            checkInventoryAndPlan(frame);
            checkShipmentRejections(frame, missed);
            checkWorldChanges(frame);
            checkTarget(frame, 1L, 1, frame ? "31" : "30");
            checkTarget(frame, 16L, 30, frame ? "17" : "16");
            checkTarget(frame, 300239975158033L, 1, frame ? "9017207253912925" : "9007199254740990");
            checkNativeComb(frame, true, 0);
            checkNativeComb(frame, true, 400);
            checkNativeComb(frame, false, 400);
            checkCrossing(frame, false);
            checkCrossing(frame, true);
        }
        check(missed.isEmpty(), "计量器误收或拒因不符 " + missed);
        checkDelayedAdmission();
        System.out.println("PASS BRG06-OUTLETS");
        System.out.println("INDUSTRIAL_OUTLET_SELF_CHECK_OK assertions=" + assertions);
    }

    private static void checkJointBridges() {
        Fixture f = new Fixture(40, 40, 10, 15);
        var bounds = new PlanningHandlers.Bounds(0, 0, 40, 40, 0, 0, 40, 40, false);
        Map<String, String> targets = Map.of("east", "recv", "south", "recv");
        List<Facility> layout = new ArrayList<>(List.of(
            new Facility("core", f.core.block, 10, 15, f.core.rotation, null, f.core.id),
            new Facility("a", Blocks.mechanicalDrill, 20, 15, 0, "item:copper", null),
            new Facility("b", Blocks.mechanicalDrill, 15, 9, 0, "item:copper", null),
            new Facility("east", Blocks.itemBridge, 19, 15, 0, null, null),
            new Facility("south", Blocks.itemBridge, 16, 12, 0, null, null),
            new Facility("recv", Blocks.itemBridge, 16, 15, 0, null, null),
            new Facility("in", Blocks.conveyor, 16, 11, 1, null, null)));
        for (int x = 12; x <= 15; x++) layout.add(new Facility("belt" + x, Blocks.conveyor, x, 15, 2, null, null));
        var result = IndustrialOutletTrace.traceJoint(Team.sharded, bounds, layout, targets);
        check(result.outlets().size() == 2 && result.edges().size() == 10
            && result.outlets().stream().allMatch(o -> o.terminalBuildingId() == f.core.id), "两发端共用同一落带和真实核心");
        var reasons = new java.util.TreeSet<String>();
        var claims = Map.of("a", JsonUtil.arr().add(JsonUtil.obj().put("clusterId", 0)).add(JsonUtil.obj().put("clusterId", 1)));
        result.withMiningClaims(claims, f.core.id, 2, reasons);
        check(reasons.isEmpty(), "同钻跨两片可共用一条真实路径");
        result.withMiningClaims(claims, f.core.id, 3, reasons);
        check(reasons.equals(java.util.Set.of("CLUSTER_INPUT_MISSING")), "第二出路不得冒领缺片");
        System.out.println("PASS BRG07-SHARED");
        for (String reason : List.of("MIXED_PATH", "INVALID_BRIDGE", "AMBIGUOUS_OUTLET", "BRIDGE_DIRECTION_MISMATCH")) {
            var bad = new ArrayList<>(layout);
            switch (reason) {
                case "MIXED_PATH" -> bad.set(2, new Facility("b", Blocks.mechanicalDrill, 15, 9, 0, "item:lead", null));
                case "INVALID_BRIDGE" -> bad.set(3, new Facility("east", Blocks.itemBridge, 19, 16, 0, null, null));
                case "AMBIGUOUS_OUTLET" -> bad.add(new Facility("extra", Blocks.conveyor, 16, 16, 1, null, null));
                default -> bad.set(1, new Facility("a", Blocks.mechanicalDrill, 17, 15, 0, "item:copper", null));
            }
            try {
                IndustrialOutletTrace.traceJoint(Team.sharded, bounds, bad, targets);
                throw new AssertionError("误收 " + reason);
            } catch (BridgeDispatcher.BridgeException e) {
                check(reason.equals(e.code), reason + " 实际 " + e.code);
            }
        }
    }

    private static Fixture fixture(boolean frame) {
        Fixture f = new Fixture();
        if (frame) f.frameMode();
        return f;
    }

    private static ConveyorBuild belt(Fixture f, int x, int y, int direction) {
        ConveyorBuild b = (ConveyorBuild) building(Blocks.conveyor, x, y);
        b.rotation = direction;
        f.include(b);
        return b;
    }

    /** 两座同型压机各有独立回核带。反例是一台钻从上下两侧同时供煤，对照为两台独立煤钻。 */
    private static Fixture twoPresses(boolean frame, boolean shared) {
        Fixture f = fixture(frame);
        Building a = building(Blocks.graphitePress, 12, 6);
        Building b = building(Blocks.graphitePress, 12, 2);
        DrillBuild coal = shared ? drill(15, 4, Items.coal) : drill(16, 6, Items.coal);
        DrillBuild second = shared ? coal : drill(16, 2, Items.coal);
        f.include(a, b, coal);
        if (!shared) f.include(second);
        f.params.get("items").add("graphite");
        coal.proximity.add(belt(f, 15, 6, 2));
        second.proximity.add(belt(f, 15, 3, 2));
        belt(f, 14, 6, 2);
        belt(f, 14, 3, 2);
        a.proximity.add(belt(f, 11, 6, 3));
        belt(f, 11, 5, 2);
        belt(f, 10, 5, 2);
        b.proximity.add(belt(f, 11, 3, 2));
        belt(f, 10, 3, 2);
        return f;
    }

    private static Jval forecast(int bound, int ticks) {
        return obj().put("upperBound", bound).put("coveredTicks", ticks).put("evidenceRef", "offline/reservation");
    }

    private static Jval placement(String name, Building b) {
        Jval place = obj().put("facilityId", name).put("buildingId", b.id).put("blockId", b.block.name)
            .put("position", obj().put("x", b.tileX()).put("y", b.tileY())).put("rotation", b.rotation);
        if (b instanceof DrillBuild drill) place.put("resourceId", "item:" + drill.dominantItem.name);
        return place;
    }

    private static Jval link(String from, String to, String resource) {
        return obj().put("fromFacilityId", from).put("toFacilityId", to).put("resourceId", "item:" + resource);
    }

    private static Jval copperPlan(Fixture f, Jval planned, Jval existing) {
        Jval places = arr(), links = arr();
        String previous = null;
        for (Building b : List.of(f.drill, f.belt, f.junction, f.outlet, f.core)) {
            String id = b == f.core ? "core" : "part-" + b.id;
            if (b != f.core) places.add(placement(id, b));
            if (previous != null) links.add(link(previous, id, "copper"));
            previous = id;
        }
        Jval plan = obj().put("team", f.core.team.name).put("coreId", f.core.id)
            .put("poolId", f.params.getString("worldSessionId") + "/core/" + f.core.id)
            .put("poolMembers", arr().add(f.core.id)).put("placements", places).put("links", links)
            .put("inventory", arr().add(obj().put("resourceId", "item:copper")
                .put("plannedInbound", planned).put("existingInbound", existing)));
        f.params.put("outletPlan", plan);
        return plan;
    }

    private static void checkRejections(boolean frame, List<String> missed) {
        expectRejected(twoPresses(frame, true), "SHARED_COAL_SOURCE", "同型双压机", missed);
        Products shared = new Products();
        if (frame) shared.f.frameMode();
        Vars.world.build(6, 12).proximity.add(belt(shared.f, 7, 14, 0));
        belt(shared.f, 8, 14, 1);
        belt(shared.f, 8, 15, 1);
        expectRejected(shared.f, "SHARED_COAL_SOURCE", "同钻双机组", missed);

        Products crossed = new Products();
        if (frame) crossed.f.frameMode();
        Building feed = Vars.world.build(14, 4);
        feed.proximity.add(belt(crossed.f, 16, 4, 1));
        feed.proximity.add(belt(crossed.f, 16, 5, 1));
        for (int y = 6; y < 11; y++) belt(crossed.f, 16, y, 1);
        for (int x = 16; x > 8; x--) belt(crossed.f, x, 11, 2);
        belt(crossed.f, 8, 11, 1);
        // 机组先绑定，其供煤带成为已访问后缀。随后压机煤源仍须追出另一个真实接收端。
        var buildings = crossed.f.core.team.data().buildings;
        buildings.swap(buildings.indexOf(feed, true), buildings.indexOf(Vars.world.build(6, 12), true));
        expectRejected(crossed.f, "SHARED_COAL_SOURCE", "压机与机组跨用途复用末段", missed);

        Fixture old = fixture(frame);
        ConveyorBuild hidden = (ConveyorBuild) building(Blocks.conveyor, 2, 6);
        hidden.len = hidden.ids.length;
        hidden.items.set(Items.coal, hidden.len);
        java.util.Arrays.fill(hidden.ids, Items.coal);
        expectRejected(old, "UNMETERED_BRANCH", "未列入邻接表的塞满旁带", missed);
        check(old.get().get("failure").getInt("buildingId", -1) == old.drill.id, "漏报旁带定位到出矿钻头");

        Fixture replaced = fixture(frame);
        replaced.start();
        var roster = replaced.core.team.data().buildings;
        roster.set(roster.indexOf(replaced.outlet, true), replaced.belt);
        replaced.advance(1, 1);
        rejected(replaced.get(), "LAYOUT_CHANGED");

        Fixture split = fixture(frame);
        split.drill.proximity.add(belt(split, 2, 6, 0));
        for (int x = 3; x <= 5; x++) belt(split, x, 6, 0);
        belt(split, 6, 6, 3);
        belt(split, 6, 5, 0);
        expectRejected(split, "NONCONTIGUOUS_OUTLET", "同核不连续双出口", missed);

        Products branch = new Products();
        if (frame) branch.f.frameMode();
        for (int y : new int[]{6, 2}) {
            DrillBuild extra = drill(2, y, Items.copper);
            branch.f.include(extra);
            branch.connect(extra, 4, y, y == 6 ? 3 : 1);
            branch.connect(null, 4, (y + 4) / 2, y == 6 ? 3 : 1);
        }
        expectRejected(branch.f, "AMBIGUOUS_OUTLET", "异向侧接原钻出口", missed);

        int horizon = frame ? 6624 : 6600;
        for (int total : new int[]{100, 101}) {
            Fixture margin = fixture(frame);
            margin.core.storageCapacity = 200;
            copperPlan(margin, forecast(80, horizon), forecast(total - 80, horizon));
            expectRejected(margin, "INVENTORY_MARGIN_INSUFFICIENT", "剩100预计" + total, missed);
        }
        Fixture unknown = fixture(frame);
        copperPlan(unknown, forecast(80, horizon), Jval.NULL);
        expectRejected(unknown, "INVENTORY_WINDOW_UNKNOWN", "旧入库上界未知", missed);
        Fixture swapped = fixture(frame);
        copperPlan(swapped, forecast(80, horizon), forecast(0, horizon))
            .get("placements").asArray().first().put("rotation", 1);
        expectRejected(swapped, "REUSED_PLACEMENT_MISMATCH", "方案朝向不符", missed);
    }

    private static void checkInventoryAndPlan(boolean frame) {
        int horizon = frame ? 6624 : 6600;
        Fixture f = fixture(frame);
        f.core.storageCapacity = 200;
        Jval plan = copperPlan(f, forecast(80, horizon), forecast(19, horizon));
        Jval start = f.start();
        check("WARMING_UP".equals(start.getString("status")) && !start.getBool("available", true)
            && start.getBool("outletPlanMatched", false), "剩100预计99只通过准入 " + start.get("failure"));
        Jval stock = start.get("inventoryWindows").asArray().first();
        check(stock.getInt("requiredTicks", 0) == horizon && stock.getInt("remaining", 0) == 100
            && stock.getInt("inboundUpperBound", 0) == 99 && !stock.getBool("longTermProven", true), "整期库存凭据");
        int nativeBound = (int) Math.ceil(horizon * (double) f.drill.dominantItems / f.cycle);
        check(stock.getInt("nativeUpperBound", -1) == nativeBound, "原生上界必须覆盖四段 " + stock + " cycle=" + f.cycle);
        check(start.get("outlets").asArray().size == 1 && start.get("outlets").asArray().first()
            .getInt("terminalBuildingId", -1) == f.core.id, "逐源真实核心");
        check(start.getString("meterId").equals(f.start().getString("meterId")), "相同方案幂等");
        plan.get("inventory").asArray().first().put("existingInbound", forecast(20, horizon));
        check("METER_BUSY".equals(f.error("start", f.params)), "更换上界不得复用");
        f.core.items.set(Items.copper, 200);
        f.advance(1, 1);
        rejected(f.get(), "CORE_FULL");

        for (boolean existing : new boolean[]{false, true}) {
            Fixture missing = fixture(frame);
            copperPlan(missing, existing ? forecast(80, horizon) : Jval.NULL, existing ? Jval.NULL : forecast(0, horizon));
            rejected(missing.start(), "INVENTORY_WINDOW_UNKNOWN");
            Fixture shortWindow = fixture(frame);
            copperPlan(shortWindow, forecast(80, horizon - (existing ? 0 : 1)), forecast(0, horizon - (existing ? 1 : 0)));
            rejected(shortWindow.start(), "INVENTORY_WINDOW_UNKNOWN");
        }
        Fixture understated = fixture(frame);
        copperPlan(understated, forecast(nativeBound - 1, horizon), forecast(80, horizon));
        rejected(understated.start(), "INBOUND_BOUND_INCONSISTENT");
        Fixture stocked = fixture(frame);
        stocked.drill.items.add(Items.copper, 1);
        copperPlan(stocked, forecast(80, horizon), forecast(0, horizon));
        rejected(stocked.start(), "INBOUND_BOUND_INCONSISTENT");
        Fixture legacy = fixture(frame);
        legacy.core.storageCapacity = 100 + nativeBound;
        rejected(legacy.start(), "INVENTORY_MARGIN_INSUFFICIENT");
        Fixture full = fixture(frame);
        full.core.items.set(Items.copper, full.core.storageCapacity);
        rejected(full.start(), "CORE_FULL");
        Fixture pool = fixture(frame);
        copperPlan(pool, forecast(80, horizon), forecast(0, horizon)).put("poolId", "wrong");
        rejected(pool.start(), "CORE_POOL_MISMATCH");
        for (boolean declare : new boolean[]{false, true}) {
            Fixture linked = fixture(frame);
            linked.core.storageCapacity = 200;
            var container = (mindustry.world.blocks.storage.StorageBlock.StorageBuild) building(Blocks.container, 10, 4);
            container.linkedCore = linked.core;
            container.items = linked.core.items;
            linked.drill.items.add(Items.copper, 1);
            Jval precise = copperPlan(linked, forecast(98, horizon), forecast(1, horizon));
            precise.get("placements").asArray().first().put("reusedExisting", true);
            if (declare) precise.get("poolMembers").add(container.id);
            Jval opening = linked.start();
            if (!declare) {
                rejected(opening, "CORE_POOL_MISMATCH");
                continue;
            }
            Jval bounds = opening.get("inventoryWindows").asArray().first();
            check(opening.getBool("outletPlanMatched", false) && opening.get("poolMembers").asArray().size == 2
                && bounds.getInt("inventory", -1) == 100 && bounds.getInt("initialBuffer", -1) == 1
                && bounds.getInt("inboundUpperBound", -1) == 99, "共池与旧入库各计一次");
        }
        Fixture wrongTeam = fixture(frame);
        copperPlan(wrongTeam, forecast(80, horizon), forecast(0, horizon)).put("team", Team.crux.name);
        rejected(wrongTeam.start(), "CORE_POOL_MISMATCH");
        Fixture wrongBuilding = fixture(frame);
        Jval beltPlaces = copperPlan(wrongBuilding, forecast(80, horizon), forecast(0, horizon)).get("placements");
        beltPlaces.asArray().get(1).put("buildingId", wrongBuilding.outlet.id);
        beltPlaces.asArray().get(3).put("buildingId", wrongBuilding.belt.id);
        rejected(wrongBuilding.start(), "REUSED_PLACEMENT_MISMATCH");
        Fixture wrongItem = fixture(frame);
        copperPlan(wrongItem, forecast(80, horizon), forecast(0, horizon))
            .get("placements").asArray().first().put("resourceId", "item:lead");
        rejected(wrongItem.start(), "ORE_MISMATCH");
        Fixture omitted = fixture(frame);
        copperPlan(omitted, forecast(80, horizon), forecast(0, horizon)).get("links").asArray().remove(1);
        Jval mismatch = omitted.start();
        rejected(mismatch, "OUTLET_LINK_MISMATCH");
        check(mismatch.get("failure").getInt("buildingId", -1) == omitted.belt.id
            && ("part-" + omitted.junction.id).equals(
                mismatch.get("failure").get("outlet").getString("toFacilityId")), "漏边定位到具体两个设施");
        Fixture duplicate = fixture(frame);
        Jval placements = copperPlan(duplicate, forecast(80, horizon), forecast(0, horizon)).get("placements");
        placements.asArray().get(1).put("buildingId", duplicate.drill.id);
        check("INVALID_PARAMS".equals(duplicate.error("start", duplicate.params)), "同一建筑不能冒充两个设施");
        for (long invalid : new long[]{0L, -1L, 9007199254740992L}) {
            Fixture unsafe = fixture(frame);
            copperPlan(unsafe, forecast(80, horizon), forecast(0, horizon)).get("inventory").asArray().first()
                .put("exactTargetRate", obj().put("unit", "item/s").put("numerator", invalid).put("denominator", 1));
            check("INVALID_PARAMS".equals(unsafe.error("start", unsafe.params)), "拒绝非正或不安全整数门槛");
        }
    }

    private static void checkShipmentRejections(boolean frame, List<String> missed) {
        Fixture pair = twoPresses(frame, false);
        DrillBuild first = (DrillBuild) Vars.world.build(16, 6);
        first.progress = ((Drill) first.block).getDrillTime(Items.coal) - 1;
        Jval independent = pair.start();
        check("WARMING_UP".equals(independent.getString("status")), "独立同型压机可同时观测 " + independent.get("failure"));
        first.progress = 3;
        Vars.world.build(12, 2).items.add(Items.coal, 1);
        pair.advance(1, 1);
        rejected(pair.get(), "OUTLET_BALANCE_MISMATCH");
        check(pair.get().get("failure").getInt("buildingId", -1) == Vars.world.build(12, 6).id,
            "总煤量守恒时仍应定位收错货的压机");

        Products polluted = new Products();
        if (frame) polluted.f.frameMode();
        polluted.f.start();
        polluted.press.items.add(Items.coal, 1);
        polluted.f.advance(1, 1);
        expectRejected(polluted.f.get(), "OUTLET_BALANCE_MISMATCH", "旧煤混入压机", missed);
        Fixture stopped = fixture(frame);
        stopped.start();
        stopped.runTo(1200, 3);
        for (int i = 0; i < 600; i++) stopped.advance(3, 3);
        expectRejected(stopped.get(), "NO_SOURCE_SHIPMENT", "效率正但整窗未出货", missed);

        Fixture masked = fixture(frame);
        DrillBuild silent = drill(4, 1, Items.copper);
        masked.include(silent);
        silent.proximity.add(belt(masked, 4, 3, 1));
        masked.start();
        masked.runTo(3000, 3);
        rejected(masked.get(), "NO_SOURCE_SHIPMENT");
        check(masked.get().get("failure").getInt("buildingId", -1) == silent.id, "不能让合流处的另一钻冒领出货");

        Fixture stalled = fixture(frame);
        stalled.drill.progress = stalled.cycle - 1;
        stalled.start();
        for (int i = 0; i < 400; i++) stalled.advance(3, 3);
        stalled.drill.progress = 3;
        stalled.belt.ids[0] = Items.copper;
        stalled.belt.len = 1;
        stalled.belt.items.add(Items.copper, 1);
        for (int i = 0; i < 600; i++) stalled.advance(3, 3);
        rejected(stalled.get(), "NO_TERMINAL_DELIVERY");

        // 两条独立入核带合计仍有送达。第二条只发出一件且滞留在途，不能被第一条的收货掩盖。
        Fixture twoPorts = fixture(frame);
        DrillBuild blocked = drill(7, 8, Items.copper);
        twoPorts.include(blocked);
        ConveyorBuild firstBelt = belt(twoPorts, 7, 7, 3);
        ConveyorBuild lastBelt = belt(twoPorts, 7, 6, 3);
        blocked.proximity.add(firstBelt);
        blocked.progress = twoPorts.cycle - 1;
        twoPorts.start();
        twoPorts.runTo(1200, 3);
        blocked.progress = 3;
        firstBelt.ids[0] = Items.copper;
        firstBelt.len = 1;
        firstBelt.items.set(Items.copper, 1);
        twoPorts.runTo(3000, 3);
        rejected(twoPorts.get(), "NO_TERMINAL_DELIVERY");
        check(twoPorts.get().get("failure").getInt("buildingId", -1) == lastBelt.id, "应定位独立入核口");
    }

    private static void checkWorldChanges(boolean frame) {
        changed(frame, "NEIGHBOR_MISMATCH", f -> f.belt.next = f.core);
        changed(frame, "NEIGHBOR_MISMATCH", f -> f.outlet.nextc = f.belt);
        changed(frame, "NEIGHBOR_MISMATCH", f -> f.drill.proximity.clear());
        changed(frame, "LAYOUT_CHANGED", f -> f.outlet.team = Team.crux);
        changed(frame, "LAYOUT_CHANGED", f -> f.outlet.id++);
        changed(frame, "LAYOUT_CHANGED", f -> Vars.world.tile(3, 5).build = null);
        changed(frame, "LAYOUT_CHANGED", f -> Vars.world.tile(3, 5).setOverlayQuiet(Blocks.oreLead));
        changed(frame, "LAYOUT_CHANGED", f -> {
            var tile = Vars.world.tile(2, 6);
            Events.fire(new EventType.TileChangeEvent().set(tile));
        });
        changed(frame, "LAYOUT_CHANGED", f -> Events.fire(new EventType.TileOverlayChangeEvent()
            .set(f.drill.tile, Blocks.oreCopper.asFloor(), Blocks.oreLead.asFloor())));
        changed(frame, "PAYLOAD_PICKUP", f -> Events.fire(new EventType.PickupEvent(UnitEntity.create(), f.belt)));
        changed(frame, "PAYLOAD_DROP", f -> Events.fire(new EventType.PayloadDropEvent(UnitEntity.create(), f.outlet)));
        changed(frame, "JUNCTION_ITEM_UNKNOWN", f -> f.junction.buffer.accept(2, Items.copper));
        changed(frame, "JUNCTION_ITEM_UNKNOWN", f -> f.junction.buffer.accept(1, Items.lead));
        changed(frame, "UPDATE_GAP", f -> Vars.state.updateId++);
        changed(frame, "PLAYER_WITHDRAW", f -> {
            Events.fire(new EventType.WithdrawEvent(f.core, null, Items.copper, 1));
            Events.fire(new EventType.DepositEvent(f.core, null, Items.copper, 1));
        });
        Fixture stale = fixture(frame);
        stale.start();
        stale.core.team.data().buildings.swap(0, 1);
        stale.advance(1, 1);
        Events.fire(new EventType.TileChangeEvent().set(Vars.world.tile(30, 30)));
        check("WARMING_UP".equals(stale.get().getString("status")), "名册换序及观测外地块事件不误伤");
        ProductionStatsHandlers.resetForWorldSession(stale.dispatcher.getSessionSnapshot().worldSessionId());
        check("METER_NOT_FOUND".equals(stale.error("get", stale.query)), "重载同会话清除所有出料证据");
        Fixture oldInput = fixture(frame);
        building(Blocks.conveyor, 8, 6).rotation = 3;
        rejected(oldInput.start(), "EXTERNAL_INPUT");
        Fixture otherAxis = fixture(frame);
        building(Blocks.conveyor, 5, 3).rotation = 1;
        rejected(otherAxis.start(), "EXTERNAL_INPUT");
        Fixture phantom = fixture(frame);
        Vars.world.tile(3, 5).setOverlayQuiet(Blocks.oreLead);
        rejected(phantom.start(), "ORE_MISMATCH");
    }

    private static void changed(boolean frame, String reason, Consumer<Fixture> change) {
        Fixture f = fixture(frame);
        check("WARMING_UP".equals(f.start().getString("status")), "反例先有有效启动");
        f.advance(1, 1);
        change.accept(f);
        f.advance(1, 1);
        rejected(f.get(), reason);
    }

    /** 计划中的三钻五格。原生更新在独立内存中推进，原料、成品与铜线各自清点。 */
    private static void checkNativeComb(boolean frame, boolean fullOre, int prime) {
        Fixture f = new Fixture(60, 166, 44, 149);
        if (frame) f.frameMode();
        for (int x = 42; x <= 51; x++) {
            for (int y = 154; y <= 161; y++) Vars.world.tile(x, y).setOverlayQuiet(Blocks.oreCoal);
        }
        if (!fullOre) Vars.world.tile(48, 157).setOverlayQuiet(Blocks.air);
        f.params.get("items").add("graphite");
        GenericCrafterBuild press = (GenericCrafterBuild) building(Blocks.graphitePress, 47, 149);
        f.include(press);
        ConveyorBuild product = belt(f, 46, 149, 2);
        press.proximity.add(product);
        press.timer = new Interval(press.block.timers);
        f.drill.timer = new Interval(f.drill.block.timers);
        List<ConveyorBuild> feeds = new ArrayList<>();
        for (int y = 155; y >= 151; y--) feeds.add(belt(f, 47, y, 3));
        List<DrillBuild> drills = new ArrayList<>();
        for (int[] position : new int[][]{{45, 154}, {48, 154}, {47, 156}}) {
            DrillBuild d = (DrillBuild) building(Blocks.pneumaticDrill, position[0], position[1]);
            d.timer = new Interval(d.block.timers);
            d.liquids = new LiquidModule();
            d.onProximityUpdate();
            int expected = !fullOre && position[1] == 156 ? 3 : 4;
            check(d.dominantItem == Items.coal && d.dominantItems == expected, "气动钻实际覆盖 " + expected);
            d.proximity.add(feeds.get(0));
            if (position[1] == 154) d.proximity.add(feeds.get(1));
            drills.add(d);
            f.include(d);
        }
        Time.time = 0f;
        f.linkBelts();
        // 对照组从空库存先采 400 tick 再开压机，全部煤由原生钻头送达，不修改库存。
        for (int tick = 1; tick <= prime; tick++) {
            Time.time = tick;
            advanceCoal(drills, feeds);
            f.advance(1, 1);
        }
        int initialCoal = press.items.get(Items.coal);
        Jval plan = copperPlan(f, forecast(80, 6624), forecast(0, 6624));
        Jval places = plan.get("placements"), links = plan.get("links");
        places.add(placement("press", press)).add(placement("return", product));
        links.add(link("press", "return", "graphite")).add(link("return", "core", "graphite"));
        plan.get("inventory").add(obj().put("resourceId", "item:graphite")
            .put("plannedInbound", forecast(74, 6624)).put("existingInbound", forecast(0, 6624))
            .put("exactTargetRate", obj().put("unit", "item/s").put("numerator", 16).put("denominator", 30)));
        for (int i = 0; i < feeds.size(); i++) {
            places.add(placement("feed-" + i, feeds.get(i)));
            links.add(link("feed-" + i, i == 4 ? "press" : "feed-" + (i + 1), "coal"));
        }
        for (int i = 0; i < drills.size(); i++) {
            places.add(placement("coal-" + i, drills.get(i)));
            links.add(link("coal-" + i, "feed-0", "coal"));
        }
        links.add(link("coal-0", "feed-1", "coal"));
        rejected(f.start(), "OUTLET_LINK_MISMATCH");
        f.ok("stop", f.query);
        links.add(link("coal-1", "feed-1", "coal"));
        Jval initial = f.start();
        check("WARMING_UP".equals(initial.getString("status")) && initial.getBool("outletPlanMatched", false),
            "三钻实物准入 " + initial.get("failure"));
        int sources = 0, contacts = 0;
        for (Jval outlet : initial.get("outlets").asArray()) {
            if (!"item:coal".equals(outlet.getString("resourceId"))) continue;
            sources++;
            contacts += outlet.get("contactIds").asArray().size;
            check(outlet.getInt("terminalBuildingId", -1) == press.id, "重用后缀必须返回压机实物编号");
            check("press".equals(outlet.getString("terminalId"))
                && "feed-0".equals(outlet.get("contactIds").asArray().first().asString()), "上游接触在前");
        }
        check(sources == 3 && contacts == 5, "五个出口只能记三个源");
        for (int tick = 1; tick <= 6600; tick++) {
            Time.time = prime + tick;
            Time.delta = 1;
            f.drill.updateTile();
            f.belt.updateTile();
            f.junction.updateTile();
            f.outlet.updateTile();
            advanceCoal(drills, feeds);
            press.updateConsumption();
            press.updateTile();
            product.updateTile();
            f.advance(1, 1);
            if (feeds.get(4).clogHeat > 0.5f && "UNAVAILABLE".equals(f.get().getString("status"))) break;
        }
        Jval report = f.get();
        System.out.println("COMB_SAMPLES mode=" + report.getString("windowMode") + " fullOre=" + fullOre + " prime=" + prime
            + " initialCoal=" + initialCoal + " status=" + report.get("status")
            + " cycle=" + ((mindustry.world.blocks.production.Drill) drills.get(0).block).getDrillTime(Items.coal)
            + " pressCycle=" + ((mindustry.world.blocks.production.GenericCrafter) press.block).craftTime
            + " pressCoal=" + press.items.get(Items.coal) + " coreGraphiteAtStop=" + f.core.items.get(Items.graphite)
            + " reason=" + report.get("reason") + " lastTick=" + report.get("lastRawGameTick"));
        if (fullOre) {
            rejected(report, "BELT_BLOCKED");
            check(report.get("lastRawGameTick").asDouble() == Vars.state.tick, "首个拥堵帧停止取样");
            check(report.get("failure").getInt("buildingId", -1) == feeds.get(4).id, "满供压机入口堵塞必须定位");
            if (prime == 0) check(report.getInt("discardedWindows", -1) == 2, "第三窗堵带，前两窗全部作废");
            return;
        }
        check(report.getBool("available", false), "三钻逐窗读数 " + report.get("failure"));
        int graphite = 0;
        for (Jval window : report.get("windows").asArray()) {
            int sent = 0, count = 0;
            for (Jval row : window.get("sourceRates").asArray()) {
                if (!"coal".equals(row.getString("item"))) continue;
                check(row.getInt("terminalBuildingId", -1) == press.id && row.getInt("shipped", 0) > 0
                    && row.getInt("inletBuildingId", -1) == feeds.get(4).id, "逐钻有货到同一压机线");
                sent += row.getInt("shipped", 0);
                count++;
            }
            check(count == 3, "合流不得丢钻或复计");
            for (Jval delivery : window.get("terminalDeliveries").asArray()) {
                if (delivery.getInt("terminalBuildingId", -1) == press.id) {
                    check(delivery.getInt("shipped", -1) == sent && delivery.getInt("sourceCount", 0) == 3
                        && delivery.get("inlets").asArray().size == 1,
                        "合流发出总数逐钻可复算");
                    check(sent == delivery.getInt("delivered", 0) + delivery.getInt("inTransitEnd", 0)
                        - delivery.getInt("inTransitStart", 0), "在途只计一次");
                    check(delivery.getInt("delivered", -1) == delivery.getInt("stockEnd", 0)
                        - delivery.getInt("stockStart", 0) + delivery.getInt("consumed", 0), "压机收货与消耗独立对账");
                } else if ("item:graphite".equals(delivery.getString("resourceId"))) {
                    graphite += delivery.getInt("delivered", 0);
                }
            }
        }
        int warm = report.get("boundaries").asArray().first().get("items").asArray().get(1).getInt("core", -1);
        check(graphite > 0 && graphite + warm == Vars.state.stats.coreItemCount.get(Items.graphite, -1)
            && graphite + warm == f.core.items.get(Items.graphite), "原生入核计数、库存与三窗独立相符");
        System.out.println("NATIVE_COMB mode=" + report.getString("windowMode") + " sources=" + sources
            + " contacts=" + contacts + " measuredGraphite=" + graphite + " warmupGraphite=" + warm);
    }

    private static void advanceCoal(List<DrillBuild> drills, List<ConveyorBuild> feeds) {
        for (DrillBuild d : drills) {
            d.updateConsumption();
            d.updateTile();
        }
        for (ConveyorBuild b : feeds) b.updateTile();
    }

    private static void checkDelayedAdmission() {
        for (int horizon : new int[]{6600, 6601}) {
            Fixture f = fixture(false);
            f.core.storageCapacity = 143;
            copperPlan(f, forecast(42, horizon), forecast(0, horizon));
            check("WARMING_UP".equals(f.start().getString("status")), "初始余量 43 可容纳 42");
            f.runTo(1199, 1);
            f.advance(1.5f, 1.5f);
            f.advance(0.5f, 0.5f);
            if (horizon == 6600) {
                rejected(f.get(), "INVENTORY_WINDOW_UNKNOWN");
                continue;
            }
            Jval admitted = f.get();
            check("MEASURING".equals(admitted.getString("status")), "首个整数边界迟一拍且仍在覆盖期 " + admitted.get("failure"));
            Jval budget = admitted.get("boundaries").asArray().first().get("inventoryWindows").asArray().first();
            check(budget.getInt("remaining", -1) == 39 && budget.getInt("inboundUpperBound", -1) == 38
                && budget.getInt("initialBuffer", -1) == 3, "预热已入核4件，余下在途3件只计一次 " + budget);
            f.runTo(6601, 3);
            check(f.get().getBool("available", false), "迟一拍的完整链 " + f.get().get("failure"));
        }
    }

    private static void checkTarget(boolean frame, long numerator, int denominator, String expected) {
        Fixture f = fixture(frame);
        Jval plan = copperPlan(f, forecast(80, 6624), forecast(0, 6624));
        plan.get("inventory").asArray().first().put("exactTargetRate",
            obj().put("unit", "item/s").put("numerator", numerator).put("denominator", denominator));
        check(f.start().getBool("outletPlanMatched", false), "目标随同方案锁定");
        f.runTo(1200, 3);
        for (int i = 0; i < 3; i++) {
            if (frame) {
                for (int j = 0; j < 299; j++) f.produce(6, 3, 1f);
                f.produce(4, 3, 1f);
                f.produce(4, 3, 1f);
            } else {
                for (int j = 0; j < 600; j++) f.produce(3, 3, 1f);
            }
        }
        Jval report = Jval.read(JsonUtil.stringifyCompact(f.get()));
        check("COMPLETE".equals(report.getString("status")) && report.getBool("available", false)
            && !report.has("passed"), "仅表明观测完整 " + report.get("failure"));
        for (Jval window : report.get("windows").asArray()) {
            Jval copper = window.get("items").asArray().first();
            check(expected.equals(copper.getString("minimumDeliveryItems")), "按原始时长向上取整 " + copper);
            check(copper.getInt("inventoryNetDelta", -1) < Long.parseLong(expected), "正产出仍可能不达标");
        }
        System.out.println("TARGET mode=" + report.getString("windowMode") + " rate=" + numerator + "/" + denominator
            + " minimum=" + expected);
    }

    /** 铜沿东西轴，铅或另一台铜钻的货沿南北轴穿过同一交叉器，最后从两个入口进核。 */
    private static void checkCrossing(boolean frame, boolean sameItem) {
        Fixture f = fixture(frame);
        if (!sameItem) f.params.get("items").add("lead");
        DrillBuild vertical = drill(5, 0, sameItem ? Items.copper : Items.lead);
        f.include(vertical);
        f.drill.timer = new Interval(f.drill.block.timers);
        vertical.timer = new Interval(vertical.block.timers);
        List<ConveyorBuild> south = List.of(belt(f, 5, 2, 1), belt(f, 5, 3, 1));
        vertical.proximity.add(south.get(0));
        List<ConveyorBuild> north = List.of(belt(f, 5, 5, 1), belt(f, 5, 6, 0), belt(f, 6, 6, 0), belt(f, 7, 6, 3));
        Time.time = 0f;
        Jval start = f.start();
        check(start.get("outlets").asArray().size == 2 && !start.getBool("outletPlanMatched", true),
            "旧入口如实标识未比对方案 " + start.get("failure"));
        int bound = (int) Math.ceil((frame ? 6624 : 6600) * 4d / f.cycle);
        check(start.get("inventoryWindows").asArray().first().getInt("nativeUpperBound", -1)
            == (sameItem ? bound * 2 : bound), "共池按同物料唯一源合计上界");
        int axes = 0;
        for (int tick = 1; tick <= 6600; tick++) {
            Time.time = tick;
            Time.delta = 1;
            f.drill.updateTile();
            vertical.updateTile();
            f.belt.updateTile();
            for (ConveyorBuild b : south) b.updateTile();
            f.junction.updateTile();
            for (int i = 0; i < 2; i++) if (f.junction.buffer.indexes[i] > 0) axes |= 1 << i;
            f.outlet.updateTile();
            for (ConveyorBuild b : north) b.updateTile();
            f.advance(1, 1);
        }
        Jval report = f.get();
        check(axes == 3 && report.getBool("available", false), "双轴各有货且三窗闭合 " + report.get("failure"));
        for (Jval window : report.get("windows").asArray()) {
            check(window.get("terminalDeliveries").asArray().size == (sameItem ? 1 : 2), "同核按物料合并");
            for (Jval row : window.get("terminalDeliveries").asArray()) {
                int total = 0;
                check(row.get("inlets").asArray().size == (sameItem ? 2 : 1), "交叉后按真实入口拆账");
                for (Jval port : row.get("inlets").asArray()) {
                    check(port.getInt("delivered", -1) > 0, "独立进货口必须分别有送达");
                    total += port.getInt("delivered", -1);
                }
                check(total == row.getInt("delivered", -1), "各入口之和等于唯一核心收货量");
                String name = row.getString("resourceId").substring(5);
                Jval item = window.get("items").asArray().get(name.equals("copper") ? 0 : 1);
                check(item.getString("item").equals(name) && row.getInt("terminalBuildingId", -1) == f.core.id,
                    "终点按实体和物料匹配");
                check(row.getInt("delivered", 0) > 0 && row.getInt("delivered", -1) == item.getInt("inventoryNetDelta", 0),
                    "交叉器入核不串账");
            }
        }
        System.out.println("NATIVE_CROSSING mode=" + report.getString("windowMode") + " copper="
            + (f.core.items.get(Items.copper) - 100) + " lead=" + f.core.items.get(Items.lead));
    }

    private static void rejected(Jval result, String reason) {
        check("UNAVAILABLE".equals(result.getString("status")) && reason.equals(result.getString("reason", ""))
            && !result.getBool("available", true) && result.get("windows").asArray().isEmpty(),
            "应拒收 " + reason + "，实际 " + result.get("status") + " " + result.get("failure"));
    }

    private static void expectRejected(Fixture f, String reason, String label, List<String> missed) {
        expectRejected(f.start(), reason, label, missed);
    }

    private static void expectRejected(Jval report, String reason, String label, List<String> missed) {
        assertions++;
        if (!reason.equals(report.getString("reason", "")) || !"UNAVAILABLE".equals(report.getString("status"))
            || report.getBool("available", true) || !report.get("windows").asArray().isEmpty()) {
            missed.add(report.getString("windowMode") + "/" + label + "=" + report.getString("status")
                + "/" + report.get("reason"));
        }
    }

    private static void check(boolean ok, String message) {
        assertions++;
        if (!ok) throw new AssertionError(message);
    }
}

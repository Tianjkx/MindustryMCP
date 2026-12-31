package mindustrymcp;

import arc.Core;
import arc.Events;
import arc.Settings;
import arc.mock.MockApplication;
import arc.mock.MockFiles;
import arc.mock.MockGraphics;
import arc.util.I18NBundle;
import arc.util.Interval;
import arc.util.Time;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.core.ContentLoader;
import mindustry.core.GameState;
import mindustry.core.World;
import mindustry.game.EventType;
import mindustry.game.Team;
import mindustry.gen.BufferItem;
import mindustry.gen.Building;
import mindustry.gen.Groups;
import mindustry.gen.UnitEntity;
import mindustry.net.Net;
import mindustry.type.Item;
import mindustry.world.Block;
import mindustry.world.Tiles;
import mindustry.world.blocks.distribution.Conveyor.ConveyorBuild;
import mindustry.world.blocks.distribution.Junction.JunctionBuild;
import mindustry.world.blocks.power.PowerGenerator;
import mindustry.world.blocks.power.PowerGraph;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.Drill.DrillBuild;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.blocks.production.GenericCrafter.GenericCrafterBuild;
import mindustry.world.blocks.storage.CoreBlock.CoreBuild;
import mindustry.world.modules.ItemModule;
import mindustry.world.modules.PowerModule;

import java.util.function.Consumer;

/** 仅在内存内组装官方类型与 Arc 模拟应用，不启动游戏、网络或存档。 */
public final class IndustrialMeterSelfCheck {
    private static int assertions;
    private static float frameSeconds;

    private IndustrialMeterSelfCheck() {}

    public static void main(String[] args) {
        Core.app = new MockApplication();
        Core.files = new MockFiles();
        Core.graphics = new MockGraphics() {
            @Override public float getDeltaTime() { return frameSeconds; }
        };
        Core.settings = new Settings();
        Core.bundle = I18NBundle.createEmptyBundle();
        Vars.headless = true;
        Vars.content = new ContentLoader();
        Vars.state = new GameState();
        Vars.content.createBaseContent();
        Vars.content.init();
        Vars.net = new Net(null);
        Vars.world = new World();
        checkRatesAndLegacyRoute();
        checkConservation();
        checkNativeFlow(1);
        checkNativeFlow(3);
        checkTime();
        checkSharedBoundaries();
        checkContamination();
        checkLifecycle();
        checkBoundsAndPool();
        System.out.println("INDUSTRIAL_METER_SELF_CHECK_OK assertions=" + assertions);
    }

    private static void checkRatesAndLegacyRoute() {
        Fixture f = new Fixture();
        Jval row = FactoryStatusReader.readFactories().asArray().get(0).get("outputRates").asArray().get(0);
        require(!row.get("efficiencyEstimatedPerSecond").isNull(), "有效干采钻头缺少效率速率");
        double nominal = 240d / ((Drill) f.drill.block).getDrillTime(Items.copper);
        close(row.get("theoreticalPerSecond").asDouble(), nominal, "原生矿格、硬度与倍率");
        close(row.get("efficiencyEstimatedPerSecond").asDouble(), nominal, "满效钻头估算");
        f.drill.warmup = 0.5f;
        f.drill.efficiency = 0.75f;
        close(FactoryStatusReader.drillRate(f.drill).estimated(), nominal * 0.375, "效率与预热独立计入");
        f.drill.dominantItems = 0;
        require(FactoryStatusReader.drillRate(f.drill) == null, "缺矿格时不能补零");
        ProductionStatsHandlers.recordSample(f.dispatcher);
        Vars.state.tick = 61.75;
        f.dispatcher.updateSessionSnapshot();
        ProductionStatsHandlers.recordSample(f.dispatcher);
        Jval legacy = f.ok("get_production_stats", JsonUtil.obj());
        require(!legacy.get("measuredOutput").getBool("available", true), "全图抽样不能伪造逐件计量");
        require(!legacy.get("efficiencyEstimatedRate").getBool("completeCoverage", true), "漏钻不算全覆盖");
        require(!legacy.get("window").getBool("exactBoundaries", true), "常规窗口不可冒作精确三窗");
        close(legacy.get("window").get("rawEndGameTick").asDouble(), 61.75, "保留常规窗口的原始时刻");
        require("WORLD_SESSION_CHANGED".equals(f.error("start", JsonUtil.obj())), "必须核对当前会话");
    }

    private static void checkConservation() {
        Fixture f = new Fixture();
        Jval start = f.start();
        require("WARMING_UP".equals(start.getString("status")), "应进入预热 " + start);
        f.runTo(1199, 1);
        require(f.get().get("boundaries").asArray().size == 0, "不满 1200 不能取首个边界");
        f.runTo(1200, 1);
        require(f.get().get("boundaries").asArray().size == 1, "1200 tick 首次取样 " + f.get());
        f.runTo(6600, 3);
        Jval result = f.get();
        require(result.getBool("available", false), "三窗完整 " + result);
        require(result.get("boundaries").asArray().size == 4, "只留四个边界");
        require(result.get("windows").asArray().size == 3, "只留三窗");
        int[] net = {8, 16, 9};
        int[] buffers = {3, -5, 2};
        for (int i = 0; i < 3; i++) {
            Jval window = result.get("windows").asArray().get(i);
            require(window.getInt("startGameTick", -1) == 1200 + i * 1800, "无缝起点 " + i);
            require(window.getInt("endGameTick", -1) == 3000 + i * 1800, "无缝终点 " + i);
            require(window.getInt("updates", -1) == 600, "低帧率逐更新计数 " + i);
            Jval row = window.get("items").asArray().get(0);
            require(row.getInt("inventoryNetDelta", -1) == net[i], "核心逐窗净增 " + row);
            require(row.getInt("producerBufferDelta", 0) + row.getInt("conveyorDelta", 0)
                + row.getInt("junctionDelta", 0) == buffers[i], "厂内与在途增减 " + row);
            require(row.getInt("measuredOutput", -1) == 11, "毛产出必须按件守恒 " + row);
            close(row.get("efficiencyEstimatedRate").asDouble(), 240d / f.cycle, "按 tick 加权的效率估算");
        }
        System.out.println("CONSERVATION_OK net=[8,16,9] buffer=[3,-5,2] gross=[11,11,11] updates=600/window");
    }

    /** 让官方更新方法自行推进、卸货、过交叉器、入核。测试驱动只给出帧时钟，不填计数。 */
    private static void checkNativeFlow(int step) {
        Fixture f = new Fixture();
        f.drill.timer = new Interval(f.drill.block.timers);
        f.belt.next = f.junction;
        f.outlet.next = f.core;
        f.start();
        for (int t = step; t <= 6600; t += step) {
            Time.time = t;
            Time.delta = step;
            f.drill.updateTile();
            f.belt.updateTile();
            f.junction.updateTile();
            f.outlet.updateTile();
            f.advance(step, step);
        }
        Jval result = f.get();
        require(result.getBool("available", false), "原生输送 " + result.get("reason") + " " + result.get("failure"));
        int delivered = f.core.items.get(Items.copper) - 100;
        int generated = (int) (6600 * 4 / f.cycle);
        require(delivered > 0 && delivered == Vars.state.stats.coreItemCount.get(Items.copper, -1),
            "原生入核计数与库存对账");
        require(delivered + f.drill.items.total() + f.belt.len + f.outlet.len + f.junction.buffer.indexes[0]
            == generated, "独立清点所有缓存");
        for (Jval w : result.get("windows").asArray()) {
            Jval row = w.get("items").asArray().get(0);
            int start = w.getInt("startGameTick", -1), end = w.getInt("endGameTick", -1);
            require(row.getInt("measuredOutput", -1) == (int) (end * 4 / f.cycle) - (int) (start * 4 / f.cycle),
                "官方逐帧产出与守恒结果相符");
        }
        System.out.println("NATIVE_FLOW_OK delta=" + step + " produced=" + generated + " delivered=" + delivered);
    }

    private static void checkTime() {
        Fixture f = new Fixture();
        f.start();
        f.runTo(1199, 1);
        f.advance(1.5f, 1.5f);
        Jval waiting = f.get();
        require("WAITING_BOUNDARY".equals(waiting.getString("status")), "不截断小数帧");
        close(waiting.get("lastRawGameTick").asDouble(), 1200.5, "保留小数帧");
        f.advance(0.5f, 0.5f);
        f.runTo(4800, 3);
        require(f.get().get("windows").asArray().size == 1, "跳过第二窗边界前已存在一窗");
        f.advance(2, 2);
        Jval retry = f.get();
        require(retry.getInt("missedBoundaries", 0) == 1 && retry.getInt("discardedWindows", 0) == 1,
            "丢失第二窗边界须丢弃首窗");
        require(retry.get("lastMiss").getInt("expected", 0) == 4801
            && retry.get("lastMiss").getInt("observed", 0) == 4802, "保留真实跨界证据");
        require(retry.get("windows").asArray().size == 0 && !retry.getBool("available", true), "重采前不可用");
        f.runTo(10202, 3);
        Jval fresh = f.get();
        require(fresh.getBool("available", false), "整条链重采成功 " + fresh.get("reason"));
        require(fresh.get("windows").asArray().get(0).getInt("startGameTick", -1) == 4802,
            "缺失边界不能插值");
        require(fresh.get("boundaries").asArray().get(3).getInt("gameTick", -1) == 10202,
            "不得与先前窗口拼接");
        String complete = JsonUtil.stringifyCompact(fresh);
        f.core.id++;
        Events.fire(new EventType.DepositEvent(f.core, null, Items.copper, 1));
        f.advance(1, 1);
        require(complete.equals(JsonUtil.stringifyCompact(f.get())), "封存结果不可再引用可变建筑 ID");

        Fixture variable = new Fixture();
        variable.start();
        variable.runTo(1200, 3);
        // 每段 900 个实际 tick，900 帧半效与 300 帧满效。按帧数均摊会错误得到 0.625。
        for (int i = 0; i < 900; i++) variable.produce(1, 1, 0.5f);
        for (int i = 0; i < 300; i++) variable.produce(3, 3, 1f);
        for (int i = 0; i < 360; i++) variable.produce(5, 3, 1f);
        for (int i = 0; i < 600; i++) variable.produce(3, 3, 1f);
        Jval weighted = variable.get();
        require(weighted.getBool("available", false), "变帧率样例应完成 " + weighted.get("failure"));
        double nominal = 240d / variable.cycle;
        double[] factors = {0.75, 0.6, 1};
        for (int i = 0; i < 3; i++) {
            Jval w = weighted.get("windows").asArray().get(i);
            Jval row = w.get("items").asArray().get(0);
            close(row.get("theoreticalRate").asDouble(), nominal, "额定值与帧率无关");
            close(row.get("efficiencyEstimatedRate").asDouble(), nominal * factors[i], "真实模拟步长加权");
            close(w.get("simulationDeltaTicks").asDouble(), i == 1 ? 1080 : 1800, "累计步长可复算");
        }
        System.out.println("TIMING_OK missed=4801 restart=4802 end=10202 efficiencyFactors=[0.75,0.60,1.0]");
    }

    /** 仅向内存对象喂入合成计数，不施工、不评判实际供料或样板是否达标。 */
    private static void checkSharedBoundaries() {
        Products p = new Products();
        Fixture f = p.f;
        Jval initial = f.start();
        require("WARMING_UP".equals(initial.getString("status")), "四物料启动 " + initial.get("reason"));
        for (int tick = 3; tick <= 6600; tick += 3) {
            p.advance(tick, 3);
        }
        Jval result = f.get();
        require(result.getBool("available", false), "同帧四物料 " + result.get("reason") + " " + result.get("failure"));
        for (Jval point : result.get("boundaries").asArray()) {
            require(point.get("items").asArray().size == 4, "四项必须在同一边界");
            require(point.get("logistics").getBool("completeCoverage", false), "硅线全图覆盖");
            require(point.get("logistics").getInt("worldDrillCount", -1) == 7, "原料和成品钻头均计入全图");
        }
        for (Jval w : result.get("windows").asArray()) {
            int start = w.getInt("startGameTick", -1), end = w.getInt("endGameTick", -1);
            require(w.get("items").asArray().size == 4, "四种成品不能合计抵扣");
            for (Jval row : w.get("items").asArray()) {
                Item item = Vars.content.item(row.getString("item"));
                double ticksPerItem = p.period(item);
                int count = (int) (end / ticksPerItem) - (int) (start / ticksPerItem);
                require(count > 0 && row.getInt("measuredOutput", -1) == count, "按实际配方核对 " + item.name);
                require(row.getInt("inventoryNetDelta", -1) == count, "单独核对入核 " + item.name);
                close(row.get("efficiencyEstimatedRate").asDouble(), 60d / ticksPerItem, "额定满效 " + item.name);
            }
            Jval power = w.get("power");
            close(power.get("producedPerSecond").asDouble(),
                ((PowerGenerator) Blocks.combustionGenerator).powerProduction * 120d, "发电已扣帧系数");
            close(power.get("neededPerSecond").asDouble(), Blocks.siliconSmelter.consPower.usage * 60d, "用电已扣帧系数");
            close(power.get("minPowerStatus").asDouble(), 1d, "炉内供电状态");
        }
        Products low = new Products();
        low.f.start();
        for (int tick = 3; tick <= 1200; tick += 3) low.advance(tick, 3);
        low.silicon.power.status = 0.8f;
        low.f.advance(1, 1);
        unavailable(low.f.get(), "POWER_STARVED");
        Products split = new Products();
        split.silicon.power.graph = new PowerGraph(false);
        unavailable(split.f.start(), "POWER_STATUS_UNKNOWN");
        Products missing = new Products();
        DrillBuild unknown = drill(21, 22, Items.coal);
        unknown.dominantItems = 0;
        missing.f.start();
        for (int tick = 3; tick <= 1200; tick += 3) missing.advance(tick, 3);
        unavailable(missing.f.get(), "GLOBAL_RATE_COVERAGE_INCOMPLETE");
        Products transientGap = new Products();
        DrillBuild extra = drill(21, 22, Items.coal);
        transientGap.f.start();
        for (int tick = 3; tick <= 1200; tick += 3) transientGap.advance(tick, 3);
        extra.dominantItems = 0;
        transientGap.advance(1203, 3);
        extra.dominantItems = 4;
        unavailable(transientGap.f.get(), "GLOBAL_RATE_COVERAGE_INCOMPLETE");
        Jval gap = transientGap.f.get().get("failure");
        require(gap.getInt("worldDrillCount", -1) == 8 && gap.getInt("resolvedDrillCount", -1) == 7,
            "失效时保留当帧漏钻证据");
        Products hidden = new Products();
        hidden.press.outputAccumulator = new float[]{0.5f};
        unavailable(hidden.f.start(), "PRODUCER_CACHE_UNKNOWN");
        Products wrongInput = new Products();
        wrongInput.silicon.items.add(Items.copper, 1);
        unavailable(wrongInput.f.start(), "MIXED_PRODUCER");
        System.out.println("FOUR_ITEM_FIXTURE_OK boundaries=4 windowCount=3 graphDelta=3");
    }

    private static final class Products {
        final Fixture f = new Fixture();
        final DrillBuild lead = drill(8, 8, Items.lead);
        final GenericCrafterBuild press = (GenericCrafterBuild) building(Blocks.graphitePress, 11, 4);
        final GenericCrafterBuild silicon = (GenericCrafterBuild) building(Blocks.siliconSmelter, 7, 0);
        final PowerGraph graph = new PowerGraph(false);

        Products() {
            f.params.get("items").add("lead").add("graphite").add("silicon");
            f.include(lead, press, silicon);
            connect(lead, 8, 7, 3);
            connect(null, 8, 6, 3);
            connect(press, 10, 4, 2);
            connect(silicon, 8, 2, 1);
            supply(14, 4, Items.coal, 13, 2);
            supply(4, 0, Items.coal, 6, 0);
            supply(10, 0, Items.sand, 9, 2);
            press.items.set(Items.coal, 4);
            silicon.items.set(Items.coal, 4);
            silicon.items.set(Items.sand, 4);
            silicon.power = new PowerModule();
            silicon.power.graph = graph;
            silicon.shouldConsumePower = true;
            graph.consumers.add(silicon);
            graph.all.add(silicon);
            for (int y : new int[]{12, 16}) {
                PowerGenerator.GeneratorBuild gen = (PowerGenerator.GeneratorBuild) building(Blocks.combustionGenerator, 9, y);
                gen.items.set(Items.coal, 1);
                gen.power = new PowerModule();
                gen.power.graph = graph;
                gen.productionEfficiency = 1f;
                gen.generateTime = 1f;
                graph.producers.add(gen);
                graph.all.add(gen);
                f.include(gen);
                supply(6, y, Items.coal, 8, 0);
            }
            graph.update();
        }

        void supply(int x, int y, Item ore, int beltX, int rotation) {
            DrillBuild feeder = drill(x, y, ore);
            f.include(feeder);
            connect(feeder, beltX, y, rotation);
        }

        void connect(Building source, int x, int y, int direction) {
            Building conveyor = building(Blocks.conveyor, x, y);
            conveyor.rotation = direction;
            if (source != null) source.proximity.add(conveyor);
            f.include(conveyor);
        }

        double period(Item item) {
            if (item == Items.copper || item == Items.lead) return ((Drill) Blocks.mechanicalDrill).getDrillTime(item) / 4d;
            return ((GenericCrafter) (item == Items.graphite ? press.block : silicon.block)).craftTime;
        }

        void advance(int tick, int step) {
            for (Item item : new Item[]{Items.copper, Items.lead, Items.graphite, Items.silicon}) {
                double period = period(item);
                int count = (int) (tick / period);
                float progress = (float) (tick % period / period);
                if (item == Items.copper) f.drill.progress = progress * f.cycle;
                if (item == Items.lead) lead.progress = (float) (progress * period * 4);
                if (item == Items.graphite) press.progress = progress;
                if (item == Items.silicon) silicon.progress = progress;
                f.core.items.set(item, count + (item == Items.copper ? 100 : 0));
                Vars.state.stats.coreItemCount.put(item, count);
            }
            Time.delta = step;
            graph.update();
            f.advance(step, step);
        }
    }

    private static void checkContamination() {
        rejected("PLAYER_DEPOSIT", f -> Events.fire(new EventType.DepositEvent(f.core, null, Items.copper, 1)));
        rejected("PLAYER_WITHDRAW", f -> Events.fire(new EventType.WithdrawEvent(f.core, null, Items.copper, 1)));
        rejected("ITEM_LAUNCHED", f -> Events.fire(new EventType.LaunchItemEvent(null)));
        rejected("BUILD_STARTED", f -> Events.fire(new EventType.BlockBuildBeginEvent(f.belt.tile, f.belt.team, null, false)));
        rejected("BATTLE_DAMAGE", f -> f.belt.health--);
        rejected("MEMBER_DISABLED", f -> f.outlet.enabled = false);
        rejected("LAYOUT_CHANGED", f -> f.outlet.rotation = 2);
        rejected("LAYOUT_CHANGED", f -> f.belt.items = new ItemModule());
        rejected("DRILL_CONDITIONS_CHANGED", f -> f.drill.dominantItem = Items.lead);
        rejected("DRILL_CONDITIONS_CHANGED", f -> f.drill.optionalEfficiency = 1f);
        rejected("PRODUCTION_RATE_UNKNOWN", f -> f.drill.warmup = Float.NaN);
        rejected("BELT_CACHE_UNKNOWN", f -> f.belt.len = 0);
        rejected("MIXED_BELT", f -> f.belt.ids[0] = Items.lead);
        rejected("JUNCTION_CACHE_UNKNOWN", f -> f.junction.buffer = null);
        rejected("JUNCTION_CACHE_UNKNOWN", f -> f.junction.buffer.indexes[0] = Integer.MAX_VALUE);
        rejected("JUNCTION_ITEM_UNKNOWN", f -> f.junction.buffer.buffers[0][0] = BufferItem.get(Items.lead.id, 0f));
        rejected("MASS_BALANCE_MISMATCH", f -> f.junction.buffer.indexes[0] = 0);
        rejected("MASS_BALANCE_MISMATCH", f -> {
            f.core.items.add(Items.copper, 1);
            Vars.state.stats.coreItemCount.increment(Items.copper);
        });
        rejected("CORE_RECEIPT_MISMATCH", f -> f.core.items.remove(Items.copper, 1));
        rejected("CORE_RECEIPT_MISMATCH", f -> Vars.state.stats.coreItemCount.increment(Items.copper));
        rejected("CORE_FULL", f -> f.core.items.set(Items.copper, f.core.storageCapacity));
        rejected("CORE_POOL_CHANGED", f -> f.core.team.data().cores.add(f.core));
        rejected("UPDATE_GAP", f -> Vars.state.updateId++);
        rejected("TICK_DISCONTINUITY", f -> Vars.state.tick += 7);
        rejected("WORLD_NOT_AUTHORITATIVE", f -> Vars.state.rules.infiniteResources = true);
        rejected("UNIT_TRANSFER", f -> {
            UnitEntity unit = UnitEntity.create();
            unit.team = f.core.team;
            unit.stack.set(Items.copper, 1);
            Groups.unit.add(unit);
        });
        Fixture old = new Fixture();
        drill(18, 20, Items.copper);
        unavailable(old.start(), "OTHER_SOURCE");
        Fixture hidden = new Fixture();
        hidden.params.get("buildingIds").asArray().remove(2);
        unavailable(hidden.start(), "UNMETERED_BRANCH");
        Fixture bypass = new Fixture();
        bypass.drill.proximity.add(building(Blocks.router, 2, 6));
        unavailable(bypass.start(), "UNMETERED_BRANCH");
        Fixture dead = new Fixture();
        dead.outlet.rotation = 1;
        unavailable(dead.start(), "OPEN_OUTPUT_PATH");
        Fixture duplicate = new Fixture();
        duplicate.include(duplicate.drill);
        require("INVALID_PARAMS".equals(duplicate.error("start", duplicate.params)), "重复建筑不得重复核算");
        Fixture noSource = new Fixture();
        noSource.params.get("items").add("graphite");
        unavailable(noSource.start(), "NO_ATTRIBUTED_SOURCE");
        Fixture external = new Fixture();
        building(Blocks.conveyor, 4, 3).rotation = 1;
        unavailable(external.start(), "EXTERNAL_INPUT");
        Fixture source = new Fixture();
        building(Blocks.itemSource, 17, 17);
        unavailable(source.start(), "UNTRACKED_TRANSFER");
        Fixture alias = new Fixture();
        alias.outlet.items = alias.belt.items;
        unavailable(alias.start(), "DUPLICATE_INVENTORY");
        Fixture balance = new Fixture();
        balance.start();
        balance.runTo(1200, 3);
        balance.junction.buffer.indexes[0] = 0;
        balance.advance(1, 1);
        Jval failure = balance.get().get("failure");
        require("copper".equals(failure.getString("item")) && failure.get("previous").getInt("junction", -1) == 1
            && failure.get("current").getInt("junction", -1) == 0, "保留守恒失败的前后原始读数");
    }

    private static void rejected(String reason, Consumer<Fixture> change) {
        Fixture f = new Fixture();
        f.start();
        f.runTo(1200, 3);
        change.accept(f);
        f.advance(1, 1);
        unavailable(f.get(), reason);
    }

    private static void unavailable(Jval result, String code) {
        require("UNAVAILABLE".equals(result.getString("status")) && code.equals(result.getString("reason")),
            code + " 未拒收，实际 " + result.get("reason"));
        require(!result.getBool("available", true) && result.get("windows").asArray().size == 0,
            code + " 不能发布可验收窗口");
    }

    private static void checkLifecycle() {
        Fixture f = new Fixture();
        String firstId = f.start().getString("meterId");
        f.runTo(3000, 3);
        require(firstId.equals(f.start().getString("meterId")) && f.get().get("windows").asArray().size == 1,
            "幂等重试不得丢失已有窗口");
        f.params.put("planDigest", "another");
        require("METER_BUSY".equals(f.error("start", f.params)), "不同方案不能挤掉现有观测");
        Jval invalid = JsonUtil.obj();
        invalid.put("worldSessionId", f.query.get("worldSessionId"));
        invalid.put("meterId", JsonUtil.arr());
        require("METER_NOT_FOUND".equals(f.error("stop", invalid)), "畸形标识不能终止活动窗口");
        Events.fire(new EventType.WithdrawEvent(f.core, null, Items.copper, 1));
        Events.fire(new EventType.DepositEvent(f.core, null, Items.copper, 1));
        unavailable(f.get(), "PLAYER_WITHDRAW");
        require(f.get().getInt("discardedWindows", 0) == 1, "先取后存净零也使前窗链失效");
        require(f.ok("stop", f.query).getBool("stopped", false), "显式释放成功");
        require("METER_NOT_FOUND".equals(f.error("get", f.query)), "释放后不可复用");
        require(!firstId.equals(f.start().getString("meterId")), "再次启动必须分配新代际");
        ProductionStatsHandlers.resetForWorldSession(f.dispatcher.getSessionSnapshot().worldSessionId());
        require("METER_NOT_FOUND".equals(f.error("get", f.query)), "去抖后同 ID 重载也须清空");
        f.start();
        f.dispatcher.invalidateWorldSession();
        f.dispatcher.updateSessionSnapshot();
        require("WORLD_SESSION_CHANGED".equals(f.error("get", f.query)), "拒绝跨会话读取");
        f.query.put("worldSessionId", f.dispatcher.getSessionSnapshot().worldSessionId());
        require("METER_NOT_FOUND".equals(f.error("get", f.query)), "换局不能携带旧监测");
    }

    private static void checkBoundsAndPool() {
        Fixture fractional = new Fixture();
        Vars.state.tick = 0.25;
        fractional.start();
        for (int i = 0; i <= 12_000; i++) fractional.advance(6, 3);
        unavailable(fractional.get(), "BOUNDARY_TIMEOUT");
        require(fractional.get().get("boundaries").asArray().size == 0, "一直错开整数时刻不能截断");
        Fixture badCoordinate = new Fixture();
        badCoordinate.params.get("core").put("x", Jval.valueOf(8.5));
        require("INVALID_PARAMS".equals(badCoordinate.error("start", badCoordinate.params)), "核心坐标禁止截断");
        Fixture falseData = new Fixture();
        falseData.params.put("measuredOutput", 9999);
        falseData.params.put("windowTicks", 1);
        falseData.params.put("closed", true);
        Jval untrusted = falseData.start();
        require(!untrusted.getBool("available", true) && untrusted.getInt("windowTicks", 0) == 1800
            && untrusted.get("windows").asArray().size == 0, "调用方不能传入观测值或改变窗口");
        Fixture large = new Fixture();
        for (int i = 0; i < 2048; i++) large.params.get("buildingIds").add(i);
        require("INVALID_PARAMS".equals(large.error("start", large.params)), "限制监测实体规模");
        Fixture shared = new Fixture();
        CoreBuild copy = (CoreBuild) building(Blocks.coreShard, 18, 18);
        copy.items = shared.core.items;
        shared.core.team.data().cores.add(copy);
        ProductionStatsHandlers.recordSample(shared.dispatcher);
        Vars.state.tick = 60;
        shared.core.items.add(Items.copper, 7);
        ProductionStatsHandlers.recordSample(shared.dispatcher);
        Jval resources = shared.ok("get_production_stats", JsonUtil.obj()).get("inventoryNetDelta");
        require(resources.get("items").asArray().get(0).getInt("delta", 0) == 7, "同池双核不能重复累加");
        unavailable(shared.start(), "CORE_POOL_CHANGED");
        Fixture store = new Fixture();
        var container = (mindustry.world.blocks.storage.StorageBlock.StorageBuild) building(Blocks.container, 10, 4);
        container.linkedCore = store.core;
        container.items = store.core.items;
        store.start();
        store.runTo(6600, 3);
        require(store.get().getBool("available", false) && store.get().get("windows").asArray().get(0)
            .get("items").asArray().get(0).getInt("measuredOutput", -1) == 11, "共池容器不重复计入毛产出");
        System.out.println("BOUND_AND_POOL_OK timeout=true samePoolCountedOnce=true");
    }

    private static final class Fixture {
        final BridgeDispatcher dispatcher = new BridgeDispatcher(false, 3000);
        final CoreBuild core;
        final DrillBuild drill;
        final ConveyorBuild belt, outlet;
        final JunctionBuild junction;
        final float cycle;
        final Jval params = JsonUtil.obj(), query = JsonUtil.obj();

        Fixture() {
            Vars.state = new GameState();
            Groups.init();
            Vars.world.tiles = new Tiles(40, 40);
            Vars.world.tiles.fill();
            Vars.state.set(GameState.State.playing);
            Time.delta = 1f;
            core = (CoreBuild) building(Blocks.coreShard, 8, 4);
            core.storageCapacity = 4000;
            core.items.set(Items.copper, 100);
            Team.sharded.data().cores.add(core);
            drill = drill(2, 4, Items.copper);
            cycle = ((Drill) drill.block).getDrillTime(Items.copper);
            belt = (ConveyorBuild) building(Blocks.conveyor, 4, 4);
            junction = (JunctionBuild) building(Blocks.junction, 5, 4);
            outlet = (ConveyorBuild) building(Blocks.conveyor, 6, 4);
            drill.proximity.add(belt);
            dispatcher.updateSessionSnapshot();
            ProductionStatsHandlers.registerAll(dispatcher);
            String session = dispatcher.getSessionSnapshot().worldSessionId();
            params.put("worldSessionId", session);
            query.put("worldSessionId", session);
            params.put("planDigest", "offline-fixture");
            Jval coords = JsonUtil.obj();
            coords.put("x", 8);
            coords.put("y", 4);
            params.put("core", coords);
            Jval products = JsonUtil.arr();
            products.add("copper");
            params.put("items", products);
            params.put("buildingIds", JsonUtil.arr());
            include(drill, belt, junction, outlet);
        }

        void include(Building... buildings) {
            for (Building b : buildings) params.get("buildingIds").add(b.id);
        }

        Jval start() {
            Jval result = ok("start", params);
            query.put("meterId", result.getString("meterId"));
            return result;
        }

        Jval get() { return ok("get", query); }

        Jval dispatch(String method, Jval arguments) {
            String name = method.startsWith("get_production") ? method : "l2_planning." + method + "_line_meter";
            return dispatcher.dispatch(Jval.valueOf(1), name, arguments);
        }

        Jval ok(String method, Jval arguments) {
            Jval response = dispatch(method, arguments);
            if (!response.getBool("ok", false)) throw new AssertionError(method + " " + response);
            return response.get("result");
        }

        String error(String action, Jval arguments) {
            return dispatch(action, arguments).get("error").getString("code");
        }

        void runTo(int end, int step) {
            while (Vars.state.tick < end) {
                int dt = Math.min(step, end - (int) Vars.state.tick);
                double next = Vars.state.tick + dt;
                // 人工构造原始帧读数，累计产出 7、18、29、40；四点总缓存分别为 3、6、1、3。
                int generated = (int) (next * 4 / cycle);
                int held = generated <= 7 ? Math.max(0, generated - 4)
                    : generated <= 18 ? Math.max(3, generated - 12)
                    : generated <= 38 ? Math.max(1, 24 - generated) : Math.min(3, generated - 37);
                int stored = held / 3;
                int moving = (held + 2) / 3;
                int crossing = held - stored - moving;
                drill.progress = (float) (next * 4 % cycle);
                drill.items.set(Items.copper, stored);
                belt.len = moving;
                belt.items.set(Items.copper, moving);
                belt.ids[0] = belt.ids[1] = Items.copper;
                junction.buffer.indexes[0] = crossing;
                junction.buffer.buffers[0][0] = junction.buffer.buffers[0][1] = BufferItem.get(Items.copper.id, 0f);
                int delivered = generated - held;
                core.items.set(Items.copper, delivered + 100);
                Vars.state.stats.coreItemCount.put(Items.copper, delivered);
                advance(dt, dt);
            }
        }

        void produce(int elapsed, int simulated, float efficiency) {
            drill.efficiency = efficiency;
            drill.progress += simulated * drill.dominantItems * efficiency;
            if (drill.progress >= cycle) {
                drill.progress %= cycle;
                core.items.add(Items.copper, 1);
                Vars.state.stats.coreItemCount.increment(Items.copper);
            }
            advance(elapsed, simulated);
        }
        void advance(float dt, float simulationDelta) {
            frameSeconds = dt / 60f;
            Vars.state.tick += dt;
            Vars.state.updateId++;
            Time.delta = simulationDelta;
            ProductionStatsHandlers.afterGameUpdate(dispatcher);
        }
    }

    private static DrillBuild drill(int x, int y, Item ore) {
        DrillBuild drill = (DrillBuild) building(Blocks.mechanicalDrill, x, y);
        drill.dominantItem = ore;
        drill.dominantItems = 4;
        drill.warmup = 1f;
        return drill;
    }

    private static Building building(Block block, int x, int y) {
        Building b = block.newBuilding();
        b.block = block;
        b.team = Team.sharded;
        b.tile = Vars.world.tile(x, y);
        int offset = (block.size - 1) / 2;
        for (int ix = 0; ix < block.size; ix++) {
            for (int iy = 0; iy < block.size; iy++) {
                Vars.world.tile(x + ix - offset, y + iy - offset).build = b;
            }
        }
        b.id = b.pos();
        b.health = b.maxHealth = block.health;
        b.enabled = true;
        b.efficiency = 1f;
        if (block.hasItems) b.items = new ItemModule();
        b.team.data().buildings.add(b);
        return b;
    }

    private static void close(double actual, double expected, String message) {
        require(Math.abs(actual - expected) < 1e-8, message + " actual=" + actual + " expected=" + expected);
    }

    private static void require(boolean condition, String message) {
        assertions++;
        if (!condition) throw new AssertionError(message);
    }
}

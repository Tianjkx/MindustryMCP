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
import mindustry.world.modules.LiquidModule;
import mindustry.world.modules.PowerModule;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.function.Consumer;

/** 仅在内存内组装官方类型与 Arc 模拟应用，不启动游戏、网络或存档。 */
public final class IndustrialMeterSelfCheck {
    private static int assertions;
    private static float frameSeconds;

    private IndustrialMeterSelfCheck() {}

    public static void main(String[] args) {
        initialize();
        checkRatesAndLegacyRoute();
        checkConservation();
        checkNativeFlow(1);
        checkNativeFlow(3);
        checkTime();
        checkSharedBoundaries();
        checkContamination();
        checkLifecycle();
        checkBoundsAndPool();
        checkClockReplays();
        checkNumericalLimits();
        checkModeIdentity();
        checkFrameLimits();
        checkFrameProducts();
        checkTransientFaults();
        System.out.println("INDUSTRIAL_METER_SELF_CHECK_OK assertions=" + assertions);
    }

    static void initialize() {
        Core.app = new MockApplication();
        Core.files = new MockFiles();
        Core.graphics = new MockGraphics() {
            @Override public float getDeltaTime() { return frameSeconds; }
        };
        Core.settings = new Settings();
        Core.bundle = I18NBundle.createEmptyBundle();
        Vars.headless = true;
        // 原生 Drill.canMine 会查 Block.isStatic，先建立图层常量，避免 null 和 null 被当成同一墙层。
        mindustry.graphics.CacheLayer.init();
        Vars.content = new ContentLoader();
        Vars.state = new GameState();
        Vars.content.createBaseContent();
        Vars.content.init();
        Vars.net = new Net(null);
        Vars.world = new World();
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

    /** 两种观测逐帧重放完全相同的图形时钟。保留每条轨迹的终态，禁止切短最后一帧。 */
    private static void checkClockReplays() {
        List<Jval> results = new ArrayList<>();
        for (int fps : new int[]{60, 30, 20}) {
            for (boolean jitter : new boolean[]{false, true}) {
                for (boolean frame : new boolean[]{false, true}) {
                    Jval result = replayCopper(fps, jitter, frame);
                    results.add(result);
                    StringBuilder points = new StringBuilder();
                    for (Jval point : result.get("boundaries").asArray()) {
                        if (!points.isEmpty()) points.append(',');
                        points.append(point.get("rawGameTick").asDouble());
                    }
                    System.out.println("COPPER_REPLAY fps=" + fps + " jitter=" + jitter
                        + " request=" + (frame ? "frame" : "exact") + " status=" + result.getString("status")
                        + " reason=" + result.get("reason") + " updates=" + result.getInt("updates", -1)
                        + " B=[" + points + "]");
                }
            }
        }
        int index = 0;
        for (int fps : new int[]{60, 30, 20}) {
            for (boolean jitter : new boolean[]{false, true}) {
                Jval exact = wire(results.get(index++)), frame = wire(results.get(index++));
                require("exact".equals(exact.getString("windowMode")), "旧调用默认 exact");
                if (jitter || fps == 30) unavailable(exact, "BOUNDARY_TIMEOUT");
                else require(exact.getBool("available", false), "固定整数步长的精确观测必须保留");
                require(frame.getBool("available", false), "实机模式未完成 " + fps + "/" + jitter);
                require("frame".equals(frame.getString("windowMode", "")), "实机观测必须明确回报模式");
                verifyReplay(frame, fps, jitter);
            }
        }
    }

    private static Jval replayCopper(int fps, boolean jitter, boolean frame) {
        Fixture f = new Fixture();
        Random random = new Random(4201L);
        Time.time = 0f;
        f.drill.timer = new Interval(f.drill.block.timers);
        f.belt.next = f.junction;
        f.outlet.next = f.core;
        if (frame) f.frameMode();
        Jval result = f.start();
        for (int i = 0; i <= 120_000 && active(result); i++) {
            long ns = Math.round(1e9 / fps) + (jitter ? random.nextInt(1000001) - 500000 : 0);
            frameSeconds = ns / 1e9f;
            float rawStep = frameSeconds * 60f;
            Time.delta = Math.min(rawStep, 3f);
            Time.time += Time.delta;
            Vars.state.tick += rawStep;
            Vars.state.updateId++;
            f.drill.updateTile();
            f.belt.updateTile();
            f.junction.updateTile();
            f.outlet.updateTile();
            ProductionStatsHandlers.afterGameUpdate(f.dispatcher);
            result = f.get();
        }
        return result;
    }

    private static boolean active(Jval report) {
        return switch (report.getString("status")) {
            case "WARMING_UP", "WAITING_BOUNDARY", "MEASURING" -> true;
            default -> false;
        };
    }

    private static Jval wire(Jval report) {
        return Jval.read(JsonUtil.stringifyCompact(report));
    }

    /** 从真实 Bridge 序列化结果取证，按位解码后才比较，不信任显示小数或预填成功字段。 */
    private static double verifyStamp(Jval point, long expectedId) {
        String bits = point.getString("rawGameTickBits");
        require(bits.matches("[0-9a-f]{16}"), "原始时刻位串格式");
        double raw = Double.longBitsToDouble(Long.parseUnsignedLong(bits, 16));
        require(Double.isFinite(raw) && raw >= 0 && raw < 0x1p53 - 72_000, "时刻范围");
        require(Double.doubleToRawLongBits(point.get("rawGameTick").asDouble()) == Double.doubleToRawLongBits(raw)
            && Double.toString(raw).equals(point.getString("rawGameTickText")), "JSON 时刻必须无损往返");
        require(point.get("updateId").isString() && Long.toString(expectedId).equals(point.getString("updateId")),
            "更新号必须是无损字符串 " + expectedId);
        return raw;
    }

    private static void verifyChecks(Jval checks, int expected, Jval members) {
        require(checks.getInt("expectedUpdates", -1) == expected && checks.getInt("checkedUpdates", -1) == expected
            && checks.getInt("inventoryReconciliations", -1) == expected && checks.getBool("continuous", false),
            "观测次数、库存核验与时序证据齐全");
        require(checks.getInt("gapCount", -1) == 0 && checks.getInt("pollutionCount", -1) == 0
            && checks.getInt("pollutionFreeUpdates", -1) == expected,
            "有效观测不得断采或污染");
        Set<Integer> ids = new HashSet<>();
        for (Jval member : members.asArray()) ids.add(member.getInt("id", -1));
        for (Jval row : checks.get("members").asArray()) {
            require(ids.remove(row.getInt("buildingId", -1)), "拒绝多余或重复的实体证据");
            require(row.getInt("expectedUpdates", -1) == expected && row.getInt("checkedUpdates", -1) == expected
                && row.getBool("completeCoverage", false) && row.getInt("gapCount", -1) == 0
                && row.getInt("pollutionCount", -1) == 0
                && row.getInt("pollutionFreeUpdates", -1) == expected, "每个实体逐帧无污染");
            if (row.getBool("runningRequired", false)) {
                require(row.getBool("continuousRunning", false) && row.getInt("runningUpdates", -1) == expected,
                    "生产端逐帧 RUNNING");
            }
            if (row.has("powerRequired")) {
                require(row.getInt("inputsSatisfiedUpdates", -1) == expected
                    && row.getInt("powerSatisfiedUpdates", -1) == expected, "必需输入和电力覆盖");
                if (row.getBool("powerRequired", false)) {
                    require(row.get("minPowerStatus").asDouble() == 1d
                        && "3f800000".equals(row.getString("minPowerStatusBits")), "逐炉最低电力证据");
                }
            }
        }
        require(ids.isEmpty(), "成员证据不能缺失");
    }

    private static void verifyReplay(Jval result, int fps, boolean jitter) {
        require(result.getInt("reportVersion", -1) == 1 && "frame".equals(result.getString("windowMode")),
            "显式实机报告版本");
        require(result.get("boundaries").asArray().size == 4 && result.get("windows").asArray().size == 3,
            "四点三窗");
        Random random = new Random(4201L);
        int update = 0;
        double from = verifyStamp(result.get("start"), 0);
        require(from == 0, "离线原生轨迹从零开始");
        for (int i = 0; i < 4; i++) {
            int limit = i == 0 ? 1200 : 1800;
            int origin = update, maxAt = -1;
            double before, now = from, maxFrom = -1, maxTo = -1, simulation = 0;
            BigDecimal elapsed, maximum = BigDecimal.ZERO;
            // 独立生成同一纳秒序列，逐段寻找第一个真实过界帧，并重算最大跨度和两端。
            do {
                long ns = Math.round(1e9 / fps) + (jitter ? random.nextInt(1000001) - 500000 : 0);
                float step = (ns / 1e9f) * 60f;
                simulation += Math.min(step, 3f);
                before = now;
                now += step;
                update++;
                BigDecimal span = new BigDecimal(now).subtract(new BigDecimal(before));
                if (span.compareTo(maximum) > 0) {
                    maximum = span;
                    maxFrom = before;
                    maxTo = now;
                    maxAt = update;
                }
                elapsed = new BigDecimal(now).subtract(new BigDecimal(from));
            } while (elapsed.compareTo(BigDecimal.valueOf(limit)) < 0);
            Jval point = result.get("boundaries").asArray().get(i);
            Jval segment = point.get("segment");
            require(verifyStamp(point.get("previousFrame"), update - 1) == before && verifyStamp(point, update) == now,
                "相邻首过界帧 " + i);
            require(new BigDecimal(before).subtract(new BigDecimal(from)).compareTo(BigDecimal.valueOf(limit)) < 0
                && elapsed.compareTo(BigDecimal.valueOf(limit + 6)) < 0, "真实首过界证明 " + i);
            require(segment.getInt("minimumTicks", -1) == limit && segment.getBool("continuous", false)
                && segment.getInt("checkedUpdates", -1) == update - origin, "段长与实查更新数");
            require(verifyStamp(segment.get("maxFrameStart"), maxAt - 1) == maxFrom
                && verifyStamp(segment.get("maxFrameEnd"), maxAt) == maxTo, "最长帧两端可还原");
            require(maximum.toPlainString().equals(segment.getString("maxFrameExactTicks"))
                && maximum.compareTo(BigDecimal.valueOf(6)) <= 0, "最慢单帧跨度");
            require(elapsed.toPlainString().equals(segment.getString("durationExactTicks"))
                && simulation == segment.get("simulationDeltaTicks").asDouble(), "每段实际时长与模拟时长");
            if (i == 0) {
                verifyChecks(point.get("admission"), 1, result.get("members"));
            } else {
                Jval w = result.get("windows").asArray().get(i - 1);
                require(w.getInt("startBoundary", -1) == i - 1 && w.getInt("endBoundary", -1) == i
                    && !w.has("startGameTick") && !w.has("endGameTick"), "只引用共享边界下标");
                require(w.getInt("updates", -1) == update - origin && simulation == w.get("simulationDeltaTicks").asDouble()
                    && elapsed.toPlainString().equals(w.getString("durationExactTicks")), "不能用固定分母代替实际窗口");
                verifyChecks(w.get("checks"), update - origin, result.get("members"));
                Jval a = result.get("boundaries").asArray().get(i - 1).get("items").asArray().get(0);
                Jval b = point.get("items").asArray().get(0);
                Jval item = w.get("items").asArray().get(0);
                int net = b.getInt("core", -1) - a.getInt("core", -1);
                int gross = net;
                for (String field : List.of("producerBuffer", "conveyor", "junction")) {
                    gross += b.getInt(field, -1) - a.getInt(field, -1);
                }
                require(net > 0 && gross > 0 && net == item.getInt("inventoryNetDelta", -1)
                    && gross == item.getInt("measuredOutput", -1), "原生铜线库存与毛产出独立对账");
                double rate = 240d / ((Drill) Blocks.mechanicalDrill).getDrillTime(Items.copper);
                close(item.get("theoreticalRate").asDouble(), rate, "真实时长归一化额定值");
                close(item.get("efficiencyEstimatedRate").asDouble(), rate * simulation / elapsed.doubleValue(),
                    "模拟时长与实际时长分别入账");
            }
            from = now;
        }
        require(update == result.getInt("updates", -1), "不能多采或少采一帧");
    }

    /** 直接检验比较器。表中的十进制输入先舍入为 binary64，不把它们伪装成可达的引擎轨迹。 */
    private static void checkNumericalLimits() {
        double[][] vectors = {
            {0.1, 1200.1, 1200, -1}, {1200.2, 3000.2, 1800, -1},
            {1200.3, 3000.3, 1800, 1}, {1200.25, 3000.25, 1800, 0}
        };
        for (double[] row : vectors) {
            BigDecimal actual = IndustrialLineMeter.rawSpan(row[0], row[1]);
            require(actual.compareTo(BigDecimal.valueOf((long) row[2])) == (int) row[3], "原始位临界差 " + actual);
        }
        require(!IndustrialLineMeter.adequatePower(0.9f), "0.9f 低于精确的十分之九");
        require(IndustrialLineMeter.adequatePower(Math.nextUp(0.9f)), "后一 binary32 仅通过附加电力项");
        require(!IndustrialLineMeter.adequatePower(Float.NaN) && !IndustrialLineMeter.adequatePower(1.1f),
            "异常供电不可用");
        System.out.println("NUMERIC_OK binary64=[below,below,above,equal] power=[0.9f:reject,nextUp:pass_single_gate]");
    }

    private static void checkModeIdentity() {
        Fixture f = new Fixture();
        for (Jval bad : List.of(Jval.NULL, Jval.valueOf(""), Jval.valueOf("FRAME"), Jval.valueOf(" frame"),
            Jval.valueOf(1), Jval.valueOf(false), JsonUtil.arr())) {
            f.params.put("windowMode", bad);
            require("INVALID_PARAMS".equals(f.error("start", f.params)), "非法模式必须拒绝 " + bad);
        }
        f.params.remove("windowMode");
        String exact = f.start().getString("meterId");
        f.params.put("windowMode", "exact");
        require(exact.equals(f.start().getString("meterId")), "默认与显式 exact 等价");
        f.params.put("windowMode", "frame");
        require("METER_BUSY".equals(f.error("start", f.params)), "实机模式不得接管精确观测");
        f.query.put("windowMode", "frame");
        require("METER_NOT_FOUND".equals(f.error("stop", f.query)), "跨模式不能停止精确观测");
        f.query.remove("windowMode");
        require(f.ok("stop", f.query).getBool("stopped", false), "旧协议仍能停止精确观测");
        f.frameMode();
        String id = f.start().getString("meterId");
        f.runTo(1200, 3);
        require(!exact.equals(id) && id.equals(f.start().getString("meterId"))
            && f.get().get("boundaries").asArray().size == 1, "同实机范围重试幂等");
        f.params.remove("windowMode");
        require("METER_BUSY".equals(f.error("start", f.params)), "旧请求不得接管实机观测");
        for (String action : List.of("get", "stop")) {
            f.query.remove("windowMode");
            require("METER_NOT_FOUND".equals(f.error(action, f.query)), "缺少 frame 模式标记");
            f.query.put("windowMode", "exact");
            require("METER_NOT_FOUND".equals(f.error(action, f.query)), "跨模式 " + action);
            f.query.put("windowMode", Jval.NULL);
            require("INVALID_PARAMS".equals(f.error(action, f.query)), "显式无效模式不能回退 " + action);
        }
        f.frameMode();
        f.query.remove("meterId");
        require("METER_NOT_FOUND".equals(f.error("get", f.query)), "缺少计量标识");
        f.query.put("meterId", id);
        require(f.get().getInt("updates", -1) == 400, "非法请求不能中断当前观测");
        Jval stopped = f.ok("stop", f.query);
        require(stopped.getBool("stopped", false) && "frame".equals(stopped.getString("windowMode")), "原身份释放");
        f.start();
        f.dispatcher.invalidateWorldSession();
        f.dispatcher.updateSessionSnapshot();
        require("WORLD_SESSION_CHANGED".equals(f.error("stop", f.query)), "旧会话不能停止新观测");
        f.query.put("worldSessionId", f.dispatcher.getSessionSnapshot().worldSessionId());
        require("METER_NOT_FOUND".equals(f.error("get", f.query)), "换局清空实机模式");
        Fixture missing = new Fixture();
        missing.frameMode();
        missing.params.remove("planDigest");
        require("INVALID_PARAMS".equals(missing.error("start", missing.params)), "缺失摘要");
        Fixture wrong = new Fixture();
        wrong.frameMode();
        wrong.params.get("core").put("x", 2);
        unavailable(wrong.start(), "CORE_UNKNOWN");
        Fixture other = new Fixture();
        other.frameMode();
        other.params.get("items").asArray().set(0, Jval.valueOf("lead"));
        unavailable(other.start(), "UNREQUESTED_PRODUCT");
        System.out.println("MODE_OK default=exact explicit=frame crossMode=denied staleSession=denied");
    }

    private static void checkFrameLimits() {
        Fixture f = new Fixture();
        long startId = 9_007_199_254_740_993L;
        Vars.state.updateId = startId;
        Vars.state.tick = 0.25;
        f.frameMode();
        f.start();
        for (int i = 0; i < 1100; i++) f.produce(6, 3, 1f);
        Jval result = wire(f.get());
        require(result.getBool("available", false), "6 tick 可取且不截断分数起点 " + result.get("reason"));
        require(verifyStamp(result.get("start"), startId) == 0.25, "超出安全整数的启动更新号");
        for (int i = 0; i < 4; i++) {
            Jval point = result.get("boundaries").asArray().get(i);
            require(verifyStamp(point, startId + 200 + 300L * i) == 1200.25 + 1800 * i, "分数边界无损");
            require(point.get("segment").get("maxFrameTicks").asDouble() == 6, "6 tick 可取");
        }
        Fixture over = new Fixture();
        over.frameMode();
        over.start();
        over.runTo(3000, 3);
        float tooLong = Math.nextUp(0.1f) * 60f;
        over.advance(tooLong, 3);
        Jval rejected = wire(over.get());
        unavailable(rejected, "FRAME_STEP_EXCEEDED");
        Jval fault = rejected.get("failure");
        require(verifyStamp(fault.get("previousFrame"), 1000) == 3000
            && verifyStamp(fault.get("currentFrame"), 1001) == 3000d + tooLong
            && rejected.getInt("discardedWindows", -1) == 1, "超长帧完整拒收且保留前后原始位");
        String frozen = JsonUtil.stringifyCompact(over.get());
        over.advance(3, 3);
        Events.fire(new EventType.DepositEvent(over.core, null, Items.copper, 1));
        require(frozen.equals(JsonUtil.stringifyCompact(over.get())), "首错冻结，不得重启或覆盖");
        Fixture hidden = new Fixture();
        Vars.state.tick = 0.2;
        hidden.frameMode();
        hidden.start();
        hidden.advance(6, 3);
        require(Vars.state.tick - 0.2 == 6d, "该反例普通减法会误判为 6");
        unavailable(hidden.get(), "FRAME_STEP_EXCEEDED");
        Fixture gap = new Fixture();
        gap.frameMode();
        gap.start();
        gap.advance(3, 3);
        Vars.state.updateId++;
        gap.advance(3, 3);
        unavailable(gap.get(), "UPDATE_GAP");
        Jval gapFailure = wire(gap.get()).get("failure");
        require(verifyStamp(gapFailure.get("previousFrame"), 1) == 3
            && verifyStamp(gapFailure.get("currentFrame"), 3) == 6, "断采更新号留证");
        Fixture jumped = new Fixture();
        jumped.frameMode();
        jumped.start();
        Vars.state.tick += 0.5;
        jumped.advance(1, 1);
        unavailable(jumped.get(), "TICK_DISCONTINUITY");
        Fixture delta = new Fixture();
        delta.frameMode();
        delta.start();
        delta.advance(3, Float.NaN);
        unavailable(wire(delta.get()), "INVALID_FRAME_DELTA");
        Fixture events = new Fixture();
        events.frameMode();
        events.start();
        events.runTo(3000, 3);
        Events.fire(new EventType.WithdrawEvent(events.core, null, Items.copper, 3));
        Events.fire(new EventType.DepositEvent(events.core, null, Items.copper, 3));
        Jval first = wire(events.get());
        unavailable(first, "PLAYER_WITHDRAW");
        require(first.get("failure").getInt("eventAmount", -1) == 3
            && first.get("failure").getInt("buildingId", -1) == events.core.id, "保留净零搬运首个事件");
        Fixture cargo = new Fixture();
        UnitEntity unit = UnitEntity.create();
        unit.team = cargo.core.team;
        unit.id = 23;
        Groups.unit.add(unit);
        cargo.frameMode();
        cargo.start();
        cargo.runTo(1200, 3);
        unit.stack.set(Items.copper, 2);
        cargo.advance(3, 3);
        unit.stack.amount = 0;
        Jval moved = wire(cargo.get());
        unavailable(moved, "UNIT_TRANSFER");
        require(moved.get("failure").getInt("unitId", -1) == 23
            && moved.get("failure").get("previousFrame").getInt("carried", -1) == 0
            && moved.get("failure").get("currentFrame").getInt("carried", -1) == 2, "单位恢复后仍能看到首帧搬运");
        Fixture bounded = new Fixture();
        bounded.frameMode();
        bounded.start();
        for (int i = 0; i < 120_000; i++) bounded.advance(1f / 128, 1f / 128);
        require("WARMING_UP".equals(bounded.get().getString("status")), "120000 次更新上限包含本身");
        bounded.advance(1f / 128, 1f / 128);
        unavailable(bounded.get(), "BOUNDARY_TIMEOUT");
        require(bounded.get().getInt("updates", -1) == 120_000, "不能继续扩大观测计数");
        System.out.println("FRAME_LIMITS_OK step=6 over=reject roundedOver=reject fractionalStart=0.25 largeUpdateId=true");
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

    static final class Products {
        final Fixture f = new Fixture();
        final DrillBuild lead = drill(8, 8, Items.lead);
        final GenericCrafterBuild press = (GenericCrafterBuild) building(Blocks.graphitePress, 11, 4);
        final GenericCrafterBuild silicon = (GenericCrafterBuild) building(Blocks.siliconSmelter, 7, 0);
        final PowerGraph graph = new PowerGraph(false);
        final List<DrillBuild> additionalCopper = new ArrayList<>();
        final List<Feed> feeds = new ArrayList<>();

        /** 合成轨迹需同时提供原料端的逐件凭据。每周期内均匀送入，整批生产时扣除实际配方量。 */
        private static final class Feed {
            final DrillBuild source;
            final Building sink;
            final int amount, period;
            int lastSent, lastUsed;

            Feed(DrillBuild source, Building sink) {
                this.source = source;
                this.sink = sink;
                if (sink instanceof PowerGenerator.GeneratorBuild) {
                    amount = 1;
                    period = 120;
                } else {
                    var recipe = sink.block.findConsumer(c -> c instanceof mindustry.world.consumers.ConsumeItems);
                    var stacks = ((mindustry.world.consumers.ConsumeItems) recipe).items;
                    amount = java.util.Arrays.stream(stacks).filter(s -> s.item == source.dominantItem).findFirst().orElseThrow().amount;
                    period = (int) ((GenericCrafter) sink.block).craftTime;
                }
            }

            void advance(int tick) {
                int progress = tick * amount;
                int used = tick / period * amount;
                if (sink instanceof PowerGenerator.GeneratorBuild gen) {
                    // 初始已有燃料和一件库存。耗尽后的第一帧取一件煤，下一周期中段由各自的钻头补回。
                    gen.generateTime = tick % period == 0 ? 0f : 1f;
                    progress = Math.max(0, tick - period / 2);
                    used = (tick - 1) / period;
                }
                int sent = progress / period;
                source.progress = ((Drill) source.block).getDrillTime(source.dominantItem) * (progress % period) / period;
                sink.items.add(source.dominantItem, (sent - lastSent) - (used - lastUsed));
                lastSent = sent;
                lastUsed = used;
            }
        }

        void addCopperLines() {
            // 两台侧钻共用直带，循交叉器南北轴入核。避开原钻的东向出矿面。
            for (int y : new int[]{7, 9}) {
                DrillBuild extra = drill(2, y, Items.copper);
                f.include(extra);
                additionalCopper.add(extra);
                connect(extra, 4, y, 3);
                connect(extra, 4, y + 1, 3);
            }
            connect(null, 4, 6, 0);
            connect(null, 5, 6, 3);
            connect(null, 5, 5, 3);
            connect(null, 5, 3, 0);
            connect(null, 6, 3, 0);
        }

        Building existingLoad() {
            Building load = building(Blocks.illuminator, 18, 18);
            load.power = new PowerModule();
            load.power.graph = graph;
            load.shouldConsumePower = true;
            graph.consumers.add(load);
            graph.all.add(load);
            graph.update();
            return load;
        }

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
            feeds.add(new Feed(feeder, Vars.world.build(beltX, y).front()));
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
            advance(tick, step, step);
        }

        void advance(int tick, int step, int simulated) {
            for (Feed feed : feeds) feed.advance(tick);
            for (Item item : new Item[]{Items.copper, Items.lead, Items.graphite, Items.silicon}) {
                double period = period(item);
                int count = (int) (tick / period);
                float progress = (float) (tick % period / period);
                if (item == Items.copper) {
                    f.drill.progress = progress * f.cycle;
                    for (DrillBuild extra : additionalCopper) extra.progress = f.drill.progress;
                    count *= 1 + additionalCopper.size();
                }
                if (item == Items.lead) lead.progress = (float) (progress * period * 4);
                if (item == Items.graphite) press.progress = progress;
                if (item == Items.silicon) silicon.progress = progress;
                f.core.items.set(item, count + (item == Items.copper ? 100 : 0));
                Vars.state.stats.coreItemCount.put(item, count);
            }
            Time.delta = simulated;
            graph.update();
            f.advance(step, simulated);
        }
    }

    /** 四物料合成读数验证证据和量纲。是否达到确认方案的目标由执行卡另行判定。 */
    private static void checkFrameProducts() {
        Products p = new Products();
        Building load = p.existingLoad();
        Building node = building(Blocks.powerNode, 12, 12);
        node.power = new PowerModule();
        p.graph.add(node);
        p.f.include(node);
        p.f.frameMode();
        Jval initial = p.f.start();
        require(active(initial), "合成四线准入 " + initial.get("reason") + " " + initial.get("failure"));
        int simulated = 0;
        for (int i = 0; i < 400; i++) p.advance(simulated += 3, 3);
        for (int w = 0; w < 3; w++) {
            // 每窗 1794 + 4 + 4 = 1802 个实际 tick，模拟只推进 903 tick。
            for (int i = 0; i < 299; i++) p.advance(simulated += 3, 6, 3);
            p.advance(simulated += 3, 4, 3);
            p.advance(simulated += 3, 4, 3);
        }
        Jval result = wire(p.f.get());
        require(result.getBool("available", false), "四线实机模式 " + result.get("failure"));
        require(result.get("coalFeeds").asArray().size == 4, "压机、炉和两台机组独立煤源");
        for (int i = 0; i < 4; i++) {
            Jval point = result.get("boundaries").asArray().get(i);
            require(verifyStamp(point, 400 + i * 301L) == 1200 + i * 1802, "从实际终点重新起算");
            require(point.get("items").asArray().size == 4, "四种物料共用同一组边界");
            if (i == 0) verifyChecks(point.get("admission"), 1, result.get("members"));
            else require(!point.has("admission"), "准入只在 B0 发生一次");
        }
        for (Jval w : result.get("windows").asArray()) {
            verifyChecks(w.get("checks"), 301, result.get("members"));
            require(w.get("checks").getInt("fullCoverageUpdates", -1) == 301
                && w.get("checks").getInt("powerCheckedUpdates", -1) == 301, "全图覆盖和电力不能漏帧");
            require(w.get("simulationDeltaTicks").asDouble() == 903 && "1802".equals(w.getString("durationExactTicks")),
                "两种时长独立入账");
            for (Jval item : w.get("items").asArray()) {
                double rate = 60d / p.period(Vars.content.item(item.getString("item")));
                close(item.get("theoreticalRate").asDouble(), rate, "逐物料理论率");
                close(item.get("efficiencyEstimatedRate").asDouble(), rate * 903 / 1802, "每窗真实时长分母");
            }
            Jval grid = w.get("power");
            double rating = ((PowerGenerator) Blocks.combustionGenerator).powerProduction * 120d;
            double demand = (Blocks.siliconSmelter.consPower.usage + (double) load.block.consPower.usage) * 60d;
            close(grid.get("ratedGenerationPerSecond").asDouble(), rating, "额定发电");
            close(grid.get("ratedDemandPerSecond").asDouble(), demand, "额定需求包含旧负荷");
            close(grid.get("producedPerSecond").asDouble(), grid.get("produced").asDouble() * 60 / 903, "模拟供给");
            close(grid.get("neededPerSecond").asDouble(), grid.get("needed").asDouble() * 60 / 903, "模拟需求");
            close(grid.get("producedPerGameSecond").asDouble(), grid.get("produced").asDouble() * 60 / 1802, "实际供给");
            close(grid.get("neededPerGameSecond").asDouble(), grid.get("needed").asDouble() * 60 / 1802, "实际需求");
            require(grid.get("neededPerSecond").asDouble() > Blocks.siliconSmelter.consPower.usage * 60d
                && "3f800000".equals(grid.getString("minPowerStatusBits")), "实际旧负荷和炉供电原始位");
        }

        Products shortLead = new Products();
        shortLead.addCopperLines();
        shortLead.f.frameMode();
        shortLead.f.start();
        for (int tick = 3; tick <= 6600; tick += 3) shortLead.advance(tick, 3);
        Jval shortResult = wire(shortLead.f.get());
        require(shortResult.getBool("available", false), "只有铅不足，仍须如实出具完整观测 " + shortResult.get("failure"));
        for (Jval w : shortResult.get("windows").asArray()) {
            int shortItems = 0;
            for (Jval item : w.get("items").asArray()) {
                String name = item.getString("item");
                int expected = switch (name) {
                    case "copper", "lead" -> 30;
                    case "graphite" -> 16;
                    case "silicon" -> 36;
                    default -> throw new AssertionError("额外物料");
                };
                if (item.getInt("inventoryNetDelta", -1) < expected) {
                    require(name.equals("lead"), "仅合成铅线不足");
                    shortItems++;
                }
            }
            require(shortItems == 1, "不得合并物料或让其他三项抵扣铅");
        }
        System.out.println("FRAME_PRODUCTS_OK duration=1802 simulated=903 checks=301 existingLoad=true shortItem=lead");
    }

    private static Products measuringProducts() {
        Products p = new Products();
        p.f.frameMode();
        p.f.start();
        for (int t = 3; t <= 1200; t += 3) p.advance(t, 3);
        require("MEASURING".equals(p.f.get().getString("status")), "四线准入失败 " + p.f.get().get("failure"));
        return p;
    }

    private static Jval firstFault(Fixture f, String code, Building b) {
        Jval result = wire(f.get());
        unavailable(result, code);
        Jval failure = result.get("failure");
        require(code.equals(failure.getString("reason")) && failure.getInt("buildingId", -1) == b.id,
            "首错原因与实体 " + code);
        require(verifyStamp(failure.get("previousFrame"), 400) == 1200
            && verifyStamp(failure.get("currentFrame"), 401) == 1203, "首错时间 " + code);
        require(failure.get("previousFrame").get("entity").getInt("buildingId", -1) == b.id
            && failure.get("currentFrame").get("entity").getInt("buildingId", -1) == b.id,
            "首错前后读数来自同一实体");
        return failure;
    }

    private static void checkTransientFaults() {
        Products admission = new Products();
        admission.f.frameMode();
        admission.f.start();
        for (int t = 3; t < 1200; t += 3) admission.advance(t, 3);
        admission.press.items.set(Items.coal, 0);
        admission.advance(1200, 3);
        unavailable(admission.f.get(), "MISSING_INPUT");
        require(admission.f.get().get("boundaries").asArray().isEmpty(), "B0 已缺料不能进入首窗");

        Products missing = measuringProducts();
        missing.press.items.set(Items.coal, 0);
        missing.advance(1203, 3);
        missing.press.items.set(Items.coal, 4);
        missing.advance(1206, 3);
        Jval fault = firstFault(missing.f, "MISSING_INPUT", missing.press);
        Jval before = fault.get("previousFrame").get("entity"), after = fault.get("currentFrame").get("entity");
        require(before.getInt("coal", -1) == 4 && "RUNNING".equals(before.getString("state"))
            && after.getInt("coal", -1) == 0 && "MISSING_INPUT".equals(after.getString("state"))
            && after.get("efficiency").asDouble() > 0, "正效率不得掩盖一帧缺料，恢复不能抹掉证据");

        Products unknown = measuringProducts();
        var original = unknown.press.block.consumers;
        try {
            unknown.press.block.consumers = null;
            unknown.f.advance(3, 3);
        } finally {
            unknown.press.block.consumers = original;
        }
        Jval unknownInput = firstFault(unknown.f, "REQUIRED_INPUT_UNKNOWN", unknown.press);
        require(!unknownInput.get("currentFrame").get("entity").getBool("inputsKnown", true), "未知消费不能视为满足");

        Products once = measuringProducts();
        int[] reads = {0};
        var consumers = once.press.block.consumers;
        try {
            var probes = java.util.Arrays.copyOf(consumers, consumers.length + 1);
            probes[consumers.length] = new mindustry.world.consumers.Consume() {
                @Override public float efficiency(Building b) { return ++reads[0] == 1 ? Float.NaN : 1f; }
            };
            once.press.block.consumers = probes;
            once.f.advance(3, 3);
        } finally {
            once.press.block.consumers = consumers;
        }
        Jval firstRead = firstFault(once.f, "REQUIRED_INPUT_UNKNOWN", once.press);
        require(reads[0] == 1 && !firstRead.get("currentFrame").get("entity").getBool("inputsKnown", true),
            "瞬时不可用的消费器只读一次，诊断不得重读覆盖");

        Products missingPower = measuringProducts();
        PowerModule originalPower = missingPower.silicon.power;
        missingPower.silicon.power = null;
        missingPower.f.advance(3, 3);
        missingPower.silicon.power = originalPower;
        Jval unknownPower = firstFault(missingPower.f, "POWER_STATUS_UNKNOWN", missingPower.silicon);
        require(!unknownPower.get("currentFrame").get("entity").getBool("powerKnown", true), "缺电力读数不得放行");

        for (float voltage : new float[]{0.9f, Math.nextUp(0.9f), 0.95f}) {
            Products low = measuringProducts();
            low.silicon.power.status = voltage;
            low.f.advance(3, 3);
            low.silicon.power.status = 1f;
            Jval entity = firstFault(low.f, "POWER_STARVED", low.silicon).get("currentFrame").get("entity");
            require(entity.get("powerStatus").asDouble() == voltage
                && Float.floatToRawIntBits(voltage) == Integer.parseUnsignedInt(entity.getString("powerStatusBits"), 16),
                "额外电力项不能放宽 RUNNING，原始电力位必须可复算");
        }
        Products slow = measuringProducts();
        slow.press.efficiency = 0.0001f;
        slow.f.advance(3, 3);
        firstFault(slow.f, "FACTORY_NOT_RUNNING", slow.press);

        Products transientGap = new Products();
        DrillBuild extra = drill(21, 22, Items.coal);
        transientGap.f.frameMode();
        transientGap.f.start();
        for (int tick = 3; tick <= 1200; tick += 3) transientGap.advance(tick, 3);
        extra.dominantItems = 0;
        transientGap.advance(1203, 3);
        extra.dominantItems = 4;
        transientGap.advance(1206, 3);
        Jval gap = firstFault(transientGap.f, "GLOBAL_RATE_COVERAGE_INCOMPLETE", extra);
        require(gap.get("previousFrame").getInt("resolvedDrillCount", -1) == 8
            && gap.get("currentFrame").getInt("resolvedDrillCount", -1) == 7
            && gap.get("currentFrame").get("entity").getInt("dominantItems", -1) == 0, "保留漏钻首帧原值");

        Products shared = new Products();
        Vars.world.build(6, 12).proximity.add(Vars.world.build(8, 16));
        shared.f.frameMode();
        unavailable(shared.f.start(), "SHARED_COAL_SOURCE");
        Products fuel = measuringProducts();
        PowerGenerator.GeneratorBuild generator = (PowerGenerator.GeneratorBuild) fuel.graph.producers.first();
        require(generator.items.get(Items.coal) == 1 && generator.generateTime == 0f, "燃料耗完，准备取最后一件煤");
        fuel.advance(1203, 3);
        require(generator.items.get(Items.coal) == 0 && active(fuel.f.get()), "库存零但仍有燃料在燃烧时不能误报停机");
        generator.generateTime = 0f;
        fuel.f.advance(3, 3);
        generator.generateTime = 1f;
        Jval starved = wire(fuel.f.get());
        unavailable(starved, "MISSING_INPUT");
        Jval evidence = starved.get("failure");
        require(evidence.getInt("buildingId", -1) == generator.id
            && evidence.get("previousFrame").get("entity").get("generateTime").asDouble() == 1d
            && evidence.get("currentFrame").get("entity").get("generateTime").asDouble() == 0d,
            "正发电量不能掩盖燃料耗尽");
        Products lostLoad = new Products();
        Building load = lostLoad.existingLoad();
        lostLoad.f.frameMode();
        lostLoad.f.start();
        for (int t = 3; t <= 1200; t += 3) lostLoad.advance(t, 3);
        lostLoad.graph.consumers.remove(load, true);
        lostLoad.f.advance(3, 3);
        firstFault(lostLoad.f, "GRID_MEMBERSHIP_UNKNOWN", load);
        Products shortPower = measuringProducts();
        for (Building gen : shortPower.graph.producers) ((PowerGenerator.GeneratorBuild) gen).productionEfficiency = 0.01f;
        shortPower.f.advance(3, 3);
        Jval supply = firstFault(shortPower.f, "POWER_STARVED", shortPower.silicon);
        require(supply.get("previousFrame").get("power").get("producedThisFrame").asDouble()
            > supply.get("currentFrame").get("power").get("producedThisFrame").asDouble(), "保留电网首帧供给差");

        Fixture stock = new Fixture();
        stock.frameMode();
        stock.start();
        stock.runTo(1200, 3);
        stock.junction.buffer.indexes[0] = 0;
        stock.advance(3, 3);
        Jval mismatch = firstFault(stock, "MASS_BALANCE_MISMATCH", stock.core);
        require(mismatch.get("previous").getInt("junction", -1) == 1
            && mismatch.get("current").getInt("junction", -1) == 0, "成品漏读仍须逐件拒收");
        System.out.println("FIRST_FAULT_OK admission=true missingInput=true unknownInput=true unknownPower=true"
            + " transientCoverage=true oldLoad=true sharedCoal=true conservation=true");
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

    static final class Fixture {
        final BridgeDispatcher dispatcher = new BridgeDispatcher(false, 3000);
        final CoreBuild core;
        final DrillBuild drill;
        final ConveyorBuild belt, outlet;
        final JunctionBuild junction;
        final float cycle;
        final Jval params = JsonUtil.obj(), query = JsonUtil.obj();

        Fixture() {
            this(40, 40, 8, 4);
        }

        Fixture(int width, int height, int cx, int cy) {
            Vars.state = new GameState();
            Groups.init();
            Vars.world.tiles = new Tiles(width, height);
            for (int x = 0; x < width; x++) {
                for (int y = 0; y < height; y++) Vars.world.tiles.set(x, y, new IndustrialSnapshotSelfCheck.Cell(x, y));
            }
            Vars.state.set(GameState.State.playing);
            Time.delta = 1f;
            core = (CoreBuild) building(Blocks.coreShard, cx, cy);
            core.storageCapacity = 4000;
            core.items.set(Items.copper, 100);
            Team.sharded.data().cores.add(core);
            drill = drill(cx - 6, cy, Items.copper);
            cycle = ((Drill) drill.block).getDrillTime(Items.copper);
            belt = (ConveyorBuild) building(Blocks.conveyor, cx - 4, cy);
            junction = (JunctionBuild) building(Blocks.junction, cx - 3, cy);
            outlet = (ConveyorBuild) building(Blocks.conveyor, cx - 2, cy);
            drill.proximity.add(belt);
            dispatcher.updateSessionSnapshot();
            ProductionStatsHandlers.registerAll(dispatcher);
            String session = dispatcher.getSessionSnapshot().worldSessionId();
            params.put("worldSessionId", session);
            query.put("worldSessionId", session);
            params.put("planDigest", "offline-fixture");
            Jval coords = JsonUtil.obj();
            coords.put("x", cx);
            coords.put("y", cy);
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

        void frameMode() {
            params.put("windowMode", "frame");
            query.put("windowMode", "frame");
        }

        void linkBelts() {
            for (Building b : core.team.data().buildings) {
                if (!(b instanceof ConveyorBuild c) || c.next != null) continue;
                c.next = c.front();
                c.nextc = c.next instanceof ConveyorBuild next ? next : null;
                c.aligned = c.nextc != null && c.rotation == c.nextc.rotation;
            }
        }

        Jval start() {
            if (!query.has("meterId")) linkBelts();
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

    static DrillBuild drill(int x, int y, Item ore) {
        DrillBuild drill = (DrillBuild) building(Blocks.mechanicalDrill, x, y);
        for (int i = x; i <= x + 1; i++) {
            for (int j = y; j <= y + 1; j++) {
                var cell = (IndustrialSnapshotSelfCheck.Cell) Vars.world.tile(i, j);
                if (ore == Items.sand) cell.ground(Blocks.sand);
                else cell.setOverlayQuiet(ore == Items.copper ? Blocks.oreCopper : ore == Items.lead ? Blocks.oreLead : Blocks.oreCoal);
            }
        }
        drill.liquids = new LiquidModule();
        drill.onProximityUpdate();
        if (drill.dominantItem != ore || drill.dominantItems != 4) throw new AssertionError("矿格夹具不符 " + ore);
        drill.warmup = 1f;
        return drill;
    }

    static Building building(Block block, int x, int y) {
        Building b = block.newBuilding();
        b.block = block;
        b.team = Team.sharded;
        b.tile = Vars.world.tile(x, y);
        int offset = (block.size - 1) / 2;
        for (int ix = 0; ix < block.size; ix++) {
            for (int iy = 0; iy < block.size; iy++) {
                ((IndustrialSnapshotSelfCheck.Cell) Vars.world.tile(x + ix - offset, y + iy - offset)).occupy(b);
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

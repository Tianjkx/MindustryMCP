package mindustrymcp;

import arc.struct.IntSet;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.type.Item;
import mindustry.world.blocks.storage.CoreBlock;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/** 按世界会话保存有界生产速率与核心物品库存采样。 */
public final class ProductionStatsTracker {
    public static final int SAMPLE_INTERVAL_TICKS = 60;
    public static final int DEFAULT_WINDOW_TICKS = 3600;
    public static final int MAX_WINDOW_TICKS = 72000;
    public static final int SNAPSHOT_CAPACITY = MAX_WINDOW_TICKS / SAMPLE_INTERVAL_TICKS + 1;

    private static final String MEASURED_OUTPUT_REASON =
        "当前桥接层没有可用的逐次精确产出计数；建筑进度、库存差值与配方速率都不能替代实测产出。";

    private final Snapshot[] entries = new Snapshot[SNAPSHOT_CAPACITY];
    private int nextIndex;
    private int size;
    private String currentWorldSessionId = "";
    private Long lastSampleTick;

    /** 切换世界会话时清空所有旧窗口数据。 */
    public synchronized void onWorldSessionChanged(String newSessionId) {
        String normalized = newSessionId == null ? "" : newSessionId;
        if (currentWorldSessionId.equals(normalized)) return;
        clearSamples();
        currentWorldSessionId = normalized;
    }

    /** 在 Arc 主线程按游戏模拟 tick 采样；暂停或未达到间隔时不推进窗口。 */
    public synchronized boolean sample(BridgeDispatcher dispatcher) {
        if (dispatcher == null) throw new IllegalArgumentException("dispatcher 不能为空");

        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        if (session == null) return false;
        onWorldSessionChanged(session.worldSessionId());
        if (Vars.state == null || Vars.state.isMenu() || Vars.world == null) {
            return false;
        }

        long tick = (long) Vars.state.tick;
        if (tick < 0L) return false;
        if (lastSampleTick != null && tick < lastSampleTick) clearSamples();
        if (lastSampleTick != null && tick - lastSampleTick < SAMPLE_INTERVAL_TICKS) return false;

        append(capture(tick));
        lastSampleTick = tick;
        return true;
    }

    /** 将当前会话的窗口统计转换为不含游戏对象引用的 JSON。 */
    public synchronized Jval readWindow(BridgeDispatcher.SessionSnapshot session, int requestedWindowTicks) {
        String sessionId = session == null ? "" : session.worldSessionId();
        onWorldSessionChanged(sessionId);

        int windowTicks = Math.max(SAMPLE_INTERVAL_TICKS,
            Math.min(MAX_WINDOW_TICKS, requestedWindowTicks <= 0 ? DEFAULT_WINDOW_TICKS : requestedWindowTicks));
        Jval result = JsonUtil.obj();
        result.put("worldSessionId", sessionId);
        result.put("sampleIntervalTicks", SAMPLE_INTERVAL_TICKS);
        result.put("snapshotCapacity", SNAPSHOT_CAPACITY);

        List<Snapshot> ordered = orderedSnapshots();
        Long currentTick = session == null ? null : session.tick();
        if (currentTick != null && !ordered.isEmpty() && currentTick < ordered.get(ordered.size() - 1).tick()) {
            clearSamples();
            ordered = orderedSnapshots();
        }

        Jval window = JsonUtil.obj();
        window.put("requestedTicks", windowTicks);
        window.put("currentTick", currentTick == null ? Jval.NULL : Jval.valueOf(currentTick));
        window.put("sampleCount", ordered.size());

        if (ordered.isEmpty()) {
            window.put("startTick", Jval.NULL);
            window.put("endTick", Jval.NULL);
            window.put("elapsedTicks", 0);
            result.put("available", false);
            result.put("reason", "当前世界会话尚无可用的游戏 tick 采样。");
            result.put("window", window);
            result.put("theoreticalRate", unavailableRate("理论速率需要两个不同模拟 tick 的采样点。"));
            result.put("efficiencyEstimatedRate", unavailableRate("效率估算速率需要两个不同模拟 tick 的采样点。"));
            result.put("measuredOutput", unavailableMeasuredOutput());
            result.put("inventoryNetDelta", unavailableInventory("库存净变化需要两个不同模拟 tick 的采样点。"));
            return result;
        }

        long latestTick = ordered.get(ordered.size() - 1).tick();
        long cutoffTick = latestTick - windowTicks;
        int startIndex = 0;
        for (int i = 1; i < ordered.size(); i++) {
            if (ordered.get(i).tick() <= cutoffTick) startIndex = i;
            else break;
        }
        List<Snapshot> selected = new ArrayList<>(ordered.subList(startIndex, ordered.size()));
        Snapshot first = selected.get(0);
        Snapshot last = selected.get(selected.size() - 1);
        long elapsedTicks = Math.max(0L, last.tick() - first.tick());
        window.put("startTick", first.tick());
        window.put("endTick", last.tick());
        window.put("elapsedTicks", elapsedTicks);
        window.put("sampleCount", selected.size());
        result.put("window", window);

        if (selected.size() < 2 || elapsedTicks <= 0L) {
            result.put("available", false);
            result.put("reason", "当前窗口尚未积累两个不同模拟 tick 的采样点。");
            result.put("theoreticalRate", unavailableRate("理论速率窗口尚未积累两个不同模拟 tick 的采样点。"));
            result.put("efficiencyEstimatedRate", unavailableRate("效率估算速率窗口尚未积累两个不同模拟 tick 的采样点。"));
            result.put("measuredOutput", unavailableMeasuredOutput());
            result.put("inventoryNetDelta", unavailableInventory("库存净变化窗口尚未积累两个不同模拟 tick 的采样点。"));
            return result;
        }

        result.put("available", true);
        result.put("reason", Jval.NULL);
        RateWindow theoretical = averageRates(selected, true, elapsedTicks);
        RateWindow estimated = averageRates(selected, false, elapsedTicks);
        result.put("theoreticalRate", rateJson(
            theoretical,
            "每种已核实配方的产出量 × 60 / craftTimeTicks，并按采样窗口内模拟 tick 加权平均。"
        ));
        result.put("efficiencyEstimatedRate", rateJson(
            estimated,
            "理论配方速率 × 对应采样时刻的引擎 efficiency，并按模拟 tick 加权平均。"
        ));
        result.put("measuredOutput", unavailableMeasuredOutput());
        result.put("inventoryNetDelta", inventoryDelta(first, last));
        return result;
    }

    private Snapshot capture(long tick) {
        Map<String, Long> coreItems = new TreeMap<>();
        int coreCount = 0;
        if (Vars.state != null && Vars.state.teams != null) {
            // 使用 TeamData.buildings 而非 Groups.build，并保持全阵营核心汇总语义不变。
            IntSet seenIds = new IntSet();
            for (Team team : Team.all) {
                Teams.TeamData teamData = Vars.state.teams.get(team);
                if (teamData == null || teamData.buildings == null) continue;
                for (Building building : teamData.buildings) {
                    if (building == null || !seenIds.add(building.id)) continue;
                    if (!(building instanceof CoreBlock.CoreBuild core) || core.items == null) continue;
                    coreCount++;
                    core.items.each((Item item, int amount) -> {
                        if (item != null && amount != 0) coreItems.merge(item.name, (long) amount, Long::sum);
                    });
                }
            }
        }

        Map<ResourceKey, Double> theoretical = new TreeMap<>();
        Map<ResourceKey, Double> estimated = new TreeMap<>();
        Set<ResourceKey> theoreticalUnknown = new TreeSet<>();
        Set<ResourceKey> estimatedUnknown = new TreeSet<>();
        int unresolvedFactoryCount = 0;
        Jval factories = FactoryStatusReader.readFactories();
        for (Jval factory : factories.asArray()) {
            Jval rates = factory.get("outputRates");
            if (rates == null || rates.isNull()) {
                unresolvedFactoryCount++;
                continue;
            }
            if (!rates.isArray()) continue;
            if (rates.asArray().size == 0 && "drill".equals(JsonUtil.getString(factory, "factoryKind", ""))) {
                unresolvedFactoryCount++;
                continue;
            }
            boolean unresolvedFactory = false;
            for (Jval rate : rates.asArray()) {
                String resourceType = JsonUtil.getString(rate, "resourceType", "");
                String resource = JsonUtil.getString(rate, "resource", "");
                if (resourceType.isBlank() || resource.isBlank()) {
                    unresolvedFactory = true;
                    continue;
                }
                ResourceKey key = new ResourceKey(resourceType, resource);
                Double theoreticalValue = readRate(rate, "theoreticalPerSecond");
                Double estimatedValue = readRate(rate, "efficiencyEstimatedPerSecond");
                if (theoreticalValue == null) theoreticalUnknown.add(key);
                else theoretical.merge(key, theoreticalValue, Double::sum);
                if (estimatedValue == null) estimatedUnknown.add(key);
                else estimated.merge(key, estimatedValue, Double::sum);
                if (theoreticalValue == null || estimatedValue == null) unresolvedFactory = true;
            }
            if (unresolvedFactory) unresolvedFactoryCount++;
        }

        return new Snapshot(
            tick,
            coreItems,
            coreCount,
            theoretical,
            estimated,
            theoreticalUnknown,
            estimatedUnknown,
            unresolvedFactoryCount
        );
    }

    private RateWindow averageRates(List<Snapshot> samples, boolean theoretical, long elapsedTicks) {
        Map<ResourceKey, Double> weightedTotals = new TreeMap<>();
        Set<ResourceKey> unknown = new TreeSet<>();
        int unresolvedFactoryCount = 0;

        for (Snapshot snapshot : samples) {
            unresolvedFactoryCount = Math.max(unresolvedFactoryCount, snapshot.unresolvedFactoryCount());
        }
        for (int i = 1; i < samples.size(); i++) {
            Snapshot previous = samples.get(i - 1);
            Snapshot current = samples.get(i);
            long segmentTicks = current.tick() - previous.tick();
            if (segmentTicks <= 0L) continue;

            Map<ResourceKey, Double> previousRates = theoretical
                ? previous.theoreticalRates() : previous.efficiencyEstimatedRates();
            Map<ResourceKey, Double> currentRates = theoretical
                ? current.theoreticalRates() : current.efficiencyEstimatedRates();
            Set<ResourceKey> previousUnknown = theoretical
                ? previous.theoreticalUnknown() : previous.efficiencyEstimatedUnknown();
            Set<ResourceKey> currentUnknown = theoretical
                ? current.theoreticalUnknown() : current.efficiencyEstimatedUnknown();
            Set<ResourceKey> keys = new TreeSet<>();
            keys.addAll(previousRates.keySet());
            keys.addAll(currentRates.keySet());
            keys.addAll(previousUnknown);
            keys.addAll(currentUnknown);

            for (ResourceKey key : keys) {
                if (previousUnknown.contains(key) || currentUnknown.contains(key)) {
                    unknown.add(key);
                    continue;
                }
                double before = previousRates.getOrDefault(key, 0d);
                double after = currentRates.getOrDefault(key, 0d);
                weightedTotals.merge(key, ((before + after) * 0.5d) * segmentTicks, Double::sum);
            }
        }

        Map<ResourceKey, Double> average = new TreeMap<>();
        for (Map.Entry<ResourceKey, Double> entry : weightedTotals.entrySet()) {
            if (!unknown.contains(entry.getKey())) {
                average.put(entry.getKey(), entry.getValue() / elapsedTicks);
            }
        }
        return new RateWindow(average, unknown, unresolvedFactoryCount);
    }

    private Jval rateJson(RateWindow rates, String basis) {
        Jval result = JsonUtil.obj();
        Jval values = JsonUtil.arr();
        Set<ResourceKey> keys = new TreeSet<>();
        keys.addAll(rates.values().keySet());
        keys.addAll(rates.unknown());
        for (ResourceKey key : keys) {
            boolean available = !rates.unknown().contains(key) && rates.values().containsKey(key);
            Jval row = JsonUtil.obj();
            row.put("resourceType", key.resourceType());
            row.put("resource", key.resource());
            row.put("perSecond", available ? Jval.valueOf(rates.values().get(key)) : Jval.NULL);
            row.put("available", available);
            row.put("reason", available ? Jval.NULL : Jval.valueOf("该资源在窗口内存在无法可靠推导速率的建筑。"));
            values.add(row);
        }
        result.put("available", true);
        result.put("unit", "资源单位/秒");
        result.put("basis", basis);
        result.put("rates", values);
        result.put("completeCoverage", rates.unresolvedFactoryCount() == 0 && rates.unknown().isEmpty());
        result.put("unresolvedFactoryCount", rates.unresolvedFactoryCount());
        result.put("coverageReason", rates.unresolvedFactoryCount() == 0 && rates.unknown().isEmpty()
            ? Jval.NULL : Jval.valueOf("部分生产建筑没有可靠的速率基数；已知建筑速率仅表示可核实部分。"));
        return result;
    }

    private Jval inventoryDelta(Snapshot first, Snapshot last) {
        Jval result = JsonUtil.obj();
        Jval items = JsonUtil.arr();
        Set<String> names = new TreeSet<>();
        names.addAll(first.coreItems().keySet());
        names.addAll(last.coreItems().keySet());
        for (String name : names) {
            long start = first.coreItems().getOrDefault(name, 0L);
            long end = last.coreItems().getOrDefault(name, 0L);
            long delta = end - start;
            if (delta == 0L) continue;
            Jval row = JsonUtil.obj();
            row.put("item", name);
            row.put("startAmount", start);
            row.put("endAmount", end);
            row.put("delta", delta);
            items.add(row);
        }
        result.put("available", true);
        result.put("scope", "all_cores_in_current_world");
        result.put("unit", "items");
        result.put("startTick", first.tick());
        result.put("endTick", last.tick());
        result.put("startCoreCount", first.coreCount());
        result.put("endCoreCount", last.coreCount());
        result.put("items", items);
        result.put("changedItemCount", items.asArray().size);
        result.put("meaning", "所有已建成核心的物品首尾净变化；包含生产、消耗、运输、转移与核心变化，不等于生产量。");
        return result;
    }

    private Jval unavailableMeasuredOutput() {
        Jval result = JsonUtil.obj();
        result.put("available", false);
        result.put("values", Jval.NULL);
        result.put("reason", MEASURED_OUTPUT_REASON);
        return result;
    }

    private Jval unavailableRate(String reason) {
        Jval result = JsonUtil.obj();
        result.put("available", false);
        result.put("unit", "资源单位/秒");
        result.put("rates", JsonUtil.arr());
        result.put("completeCoverage", false);
        result.put("reason", reason);
        return result;
    }

    private Jval unavailableInventory(String reason) {
        Jval result = JsonUtil.obj();
        result.put("available", false);
        result.put("scope", "all_cores_in_current_world");
        result.put("unit", "items");
        result.put("items", Jval.NULL);
        result.put("reason", reason);
        return result;
    }

    private static Double readRate(Jval rate, String field) {
        if (rate == null || !rate.isObject() || !rate.has(field)) return null;
        Jval value = rate.get(field);
        if (value == null || value.isNull()) return null;
        try {
            double number = value.asDouble();
            return Double.isFinite(number) ? number : null;
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private void append(Snapshot snapshot) {
        entries[nextIndex] = snapshot;
        nextIndex = (nextIndex + 1) % entries.length;
        if (size < entries.length) size++;
    }

    private List<Snapshot> orderedSnapshots() {
        List<Snapshot> result = new ArrayList<>(size);
        int firstIndex = (nextIndex - size + entries.length) % entries.length;
        for (int i = 0; i < size; i++) {
            Snapshot snapshot = entries[(firstIndex + i) % entries.length];
            if (snapshot != null) result.add(snapshot);
        }
        return result;
    }

    private void clearSamples() {
        Arrays.fill(entries, null);
        nextIndex = 0;
        size = 0;
        lastSampleTick = null;
    }

    private record ResourceKey(String resourceType, String resource) implements Comparable<ResourceKey> {
        @Override
        public int compareTo(ResourceKey other) {
            int typeOrder = resourceType.compareTo(other.resourceType);
            return typeOrder != 0 ? typeOrder : resource.compareTo(other.resource);
        }
    }

    private record Snapshot(
        long tick,
        Map<String, Long> coreItems,
        int coreCount,
        Map<ResourceKey, Double> theoreticalRates,
        Map<ResourceKey, Double> efficiencyEstimatedRates,
        Set<ResourceKey> theoreticalUnknown,
        Set<ResourceKey> efficiencyEstimatedUnknown,
        int unresolvedFactoryCount
    ) {
        private Snapshot {
            coreItems = Collections.unmodifiableMap(new TreeMap<>(coreItems));
            theoreticalRates = Collections.unmodifiableMap(new TreeMap<>(theoreticalRates));
            efficiencyEstimatedRates = Collections.unmodifiableMap(new TreeMap<>(efficiencyEstimatedRates));
            theoreticalUnknown = Collections.unmodifiableSet(new TreeSet<>(theoreticalUnknown));
            efficiencyEstimatedUnknown = Collections.unmodifiableSet(new TreeSet<>(efficiencyEstimatedUnknown));
        }
    }

    private record RateWindow(
        Map<ResourceKey, Double> values,
        Set<ResourceKey> unknown,
        int unresolvedFactoryCount
    ) {}
}

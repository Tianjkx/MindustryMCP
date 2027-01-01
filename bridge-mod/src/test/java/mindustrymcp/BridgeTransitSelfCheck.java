package mindustrymcp;

import arc.util.Interval;
import arc.util.Time;
import arc.util.io.Writes;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.core.Version;
import mindustry.gen.TimeItem;
import mindustry.type.Item;
import mindustry.world.blocks.distribution.BufferedItemBridge;
import mindustry.world.blocks.distribution.BufferedItemBridge.BufferedItemBridgeBuild;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;

import static mindustrymcp.BridgeTransitReader.capture;

/** 仅用官方内存对象推进运输。对照组不调用探针，独立使用原生写出记录逐帧状态。 */
public final class BridgeTransitSelfCheck {
    private static final List<String> IDS = List.of(
        "empty-half-full", "stale-tail", "same-frame-merge", "trajectory",
        "broken-link", "wrong-item", "foreign-class-content", "version-capacity", "invalid-layout");
    private static final List<String> passed = new ArrayList<>();

    public static void main(String[] args) {
        IndustrialSnapshotSelfCheck.initialize(24, 20, 20, 16);
        run("empty-half-full", BridgeTransitSelfCheck::fill);
        run("stale-tail", BridgeTransitSelfCheck::tail);
        run("same-frame-merge", BridgeTransitSelfCheck::merge);
        run("trajectory", () -> check(trace(false).equals(trace(true)), "有无探针的逐帧轨迹不同"));
        run("broken-link", BridgeTransitSelfCheck::broken);
        run("wrong-item", BridgeTransitSelfCheck::wrongItem);
        run("foreign-class-content", BridgeTransitSelfCheck::foreign);
        run("version-capacity", BridgeTransitSelfCheck::version);
        run("invalid-layout", BridgeTransitSelfCheck::layout);
        check(!passed.isEmpty() && passed.equals(IDS) && new LinkedHashSet<>(passed).size() == IDS.size(), "用例清单");
        System.out.println("PASS total=" + passed.size());
    }

    private static void run(String id, Runnable test) {
        test.run();
        passed.add(id);
        System.out.println("PASS " + id);
    }

    private static void check(boolean valid, String reason) {
        if (!valid) throw new AssertionError(reason);
    }

    private static void reject(String reason, Runnable task) {
        try {
            task.run();
        } catch (IllegalStateException e) {
            check(e.getMessage().endsWith("：" + reason), e.toString());
            return;
        }
        throw new AssertionError("未拒收：" + reason);
    }

    private static BufferedItemBridgeBuild bridge(int x, int y) {
        var b = (BufferedItemBridgeBuild) IndustrialSnapshotSelfCheck.building(Blocks.itemBridge, x, y);
        b.timer = new Interval(b.block.timers);
        b.warmup = 0.75f;
        return b;
    }

    private static BufferedItemBridgeBuild source(int x, int y, BufferedItemBridgeBuild target) {
        var b = bridge(x, y);
        b.link = target.pos();
        target.incoming.add(b.pos());
        return b;
    }

    private static byte[] nativeBytes(BufferedItemBridgeBuild b) {
        var out = new ByteArrayOutputStream();
        b.write(new Writes(new DataOutputStream(out)));
        return out.toByteArray();
    }

    private static void feed(BufferedItemBridgeBuild b, BufferedItemBridgeBuild target, Item item, int tick) {
        Time.time = tick;
        b.items.add(item, 1);
        b.updateTransport(target);
    }

    private static void fill() {
        var end = bridge(6, 6);
        var b = source(3, 6, end);
        for (int n = 0; n <= 14; n++) {
            if (n > 0) feed(b, end, Items.lead, 100 + n);
            var snapshot = capture(b, end.pos(), Items.lead);
            check(snapshot.slots().size() == n && b.items.total() == 0, "有效长度 " + n);
            var expected = ByteBuffer.allocate(124);
            expected.putInt(end.pos()).putFloat(0.75f).putShort((short) 0).put((byte) n).put((byte) 14);
            for (int i = 0; i < n; i++) {
                expected.putLong(TimeItem.get((short) -1, Items.lead.id, 101 + i));
                check(snapshot.slots().get(i).equals(new BridgeTransitReader.Slot(
                    Items.lead.id, Float.floatToRawIntBits(101 + i))), "顺序 " + i);
            }
            check(Arrays.equals(nativeBytes(b), expected.array()), "官方写出布局 " + n);
        }
    }

    private static void tail() {
        var end = bridge(6, 6);
        var b = source(3, 6, end);
        feed(b, end, Items.lead, 100);
        Time.time = 180;
        b.updateTransport(end);
        var bytes = ByteBuffer.wrap(nativeBytes(b));
        check(end.items.get(Items.lead) == 1 && bytes.get(10) == 0
            && TimeItem.item(bytes.getLong(12)) == Items.lead.id, "未产生真实尾部残留");
        check(capture(b, end.pos(), Items.copper).slots().isEmpty(), "尾部误计");
    }

    private static void merge() {
        var end = bridge(6, 6);
        var a = source(3, 6, end);
        var b = source(6, 3, end);
        feed(a, end, Items.copper, 100);
        feed(b, end, Items.copper, 100);
        feed(a, end, Items.copper, 180);
        b.updateTransport(end);
        var queue = capture(a, end.pos(), Items.copper).slots();
        check(queue.size() == 1 && queue.get(0).timeBits() == Float.floatToRawIntBits(180)
            && capture(b, end.pos(), Items.copper).slots().isEmpty(), "同帧入队和交接");
        var receiver = capture(end, -1, Items.copper);
        check(receiver.incoming().equals(List.of(a.pos(), b.pos())) && receiver.slots().isEmpty()
            && end.items.get(Items.copper) == 2, "双路汇入或桥端重复计量");
        a.wasMoved = true;
        a.moved = false;
        check(capture(a, end.pos(), Items.copper).slots().equals(queue), "历史移动标志误计");

        // 中继同一帧先收到上游的新货，再将旧货交给下游。
        var relay = source(6, 9, end);
        var upstream = source(3, 9, relay);
        feed(relay, end, Items.copper, 200);
        feed(upstream, relay, Items.copper, 200);
        Time.time = 280;
        upstream.updateTransport(relay);
        check(relay.items.total() == 1, "中继未收到货物");
        relay.updateTransport(end);
        check(relay.items.total() == 0 && end.items.total() == 3
            && capture(relay, end.pos(), Items.copper).slots().equals(List.of(
                new BridgeTransitReader.Slot(Items.copper.id, Float.floatToRawIntBits(280)))), "中继接发同帧");
    }

    private static List<String> trace(boolean probe) {
        var end = bridge(6, 6);
        var b = source(3, 6, end);
        var frames = new ArrayList<String>();
        var departures = new ArrayList<Integer>();
        for (int tick = 100; tick <= 189; tick++) {
            Time.time = tick;
            if (tick < 114 || tick == 180) b.items.add(Items.copper, 1);
            int before = end.items.total();
            b.updateTransport(end);
            if (end.items.total() > before) departures.add(tick);
            String frame = state(b, end);
            if (probe) {
                var first = capture(b, end.pos(), Items.copper);
                check(first.equals(capture(b, end.pos(), Items.copper)), "同帧双读 " + tick);
                check(first.slots().size() + b.items.total() + end.items.total()
                    == Math.min(14, tick - 99) + (tick >= 180 ? 1 : 0), "逐帧守恒 " + tick);
                check(frame.equals(state(b, end)), "读后状态变化 " + tick);
            }
            frames.add(frame);
        }
        check(departures.equals(List.of(176, 180, 184, 188)), "原生交接时刻 " + departures);
        return frames;
    }

    private static String state(BufferedItemBridgeBuild b, BufferedItemBridgeBuild end) {
        return Time.time + "/" + b.items.get(Items.copper) + "/" + end.items.get(Items.copper)
            + "/" + HexFormat.of().formatHex(nativeBytes(b)) + "/" + HexFormat.of().formatHex(nativeBytes(end));
    }

    private static void broken() {
        var end = bridge(6, 6);
        var b = source(3, 6, end);
        feed(b, end, Items.copper, 100);
        b.link = -1;
        reject("来源断链", () -> capture(end, -1, Items.copper));
        reject("断链或目标变化", () -> capture(b, end.pos(), Items.copper));
        reject("断链残留", () -> capture(b, -1, Items.copper));
        b.link = bridge(12, 6).pos();
        reject("断链或目标变化", () -> capture(b, b.link, Items.copper));
        bridge(3, 6);
        reject("桥实体变化", () -> capture(b, b.link, Items.copper));
    }

    private static void wrongItem() {
        var end = bridge(6, 6);
        var b = source(3, 6, end);
        feed(b, end, Items.copper, 100);
        feed(b, end, Items.lead, 101);
        reject("未知或错误物料", () -> capture(b, end.pos(), Items.copper));
        reject("目标物料", () -> capture(b, end.pos(), Items.coal));
    }

    private static void foreign() {
        var block = (BufferedItemBridge) Blocks.itemBridge;
        var other = block.new BufferedItemBridgeBuild() {
            @Override public void write(Writes out) { throw new AssertionError("陌生类被执行"); }
        };
        other.block = block;
        reject("建筑类", () -> capture(other, -1, Items.copper));
        var b = bridge(6, 6);
        b.block = Blocks.phaseConveyor;
        reject("桥内容", () -> capture(b, -1, Items.copper));
    }

    private static void version() {
        var b = bridge(6, 6);
        var block = (BufferedItemBridge) b.block;
        int revision = Version.revision;
        int capacity = block.bufferCapacity;
        try {
            Version.revision++;
            reject("版本", () -> capture(b, -1, Items.copper));
            Version.revision = revision;
            block.bufferCapacity++;
            reject("桥容量", () -> capture(b, -1, Items.copper));
        } finally {
            Version.revision = revision;
            block.bufferCapacity = capacity;
        }
    }

    private static void layout() {
        var end = bridge(6, 6);
        var b = source(3, 6, end);
        source(3, 3, b);
        feed(b, end, Items.copper, 100);
        var raw = nativeBytes(b);
        check(raw.length == 128, "单来源长度");
        for (int size : new int[]{127, 129}) {
            reject("长度", () -> decode(b, Arrays.copyOf(raw, size)));
        }
        corrupt(b, 0, 1, "链接");
        corrupt(b, 4, 0, "预热");
        corrupt(b, 8, 0, "来源数量");
        corrupt(b, 9, 1, "来源位置");
        corrupt(b, 13, 2, "移动标志");
        corrupt(b, 14, -1, "队列边界");
        corrupt(b, 14, 15, "队列边界");
        corrupt(b, 15, 13, "队列边界");
        ByteBuffer.wrap(raw).putLong(16, TimeItem.get((short) -1, Short.MAX_VALUE, 100));
        reject("未知或错误物料", () -> decode(b, raw));
        ByteBuffer.wrap(raw).putLong(16, TimeItem.get((short) -1, Items.copper.id, Float.NaN));
        reject("入队时间", () -> decode(b, raw));
        while (b.incoming.size < 128) b.incoming.add(0);
        reject("来源数量", () -> capture(b, end.pos(), Items.copper));
    }

    private static void corrupt(BufferedItemBridgeBuild b, int offset, int value, String reason) {
        byte[] bytes = nativeBytes(b);
        bytes[offset] = (byte) value;
        reject(reason, () -> decode(b, bytes));
    }

    private static void decode(BufferedItemBridgeBuild b, byte[] bytes) {
        BridgeTransitReader.decode(b, Items.copper, ByteBuffer.wrap(bytes));
    }
}

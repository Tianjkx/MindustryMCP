package mindustrymcp;

import arc.util.io.ByteBufferOutput;
import arc.util.io.Writes;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.core.Version;
import mindustry.gen.Building;
import mindustry.gen.TimeItem;
import mindustry.type.Item;
import mindustry.world.blocks.distribution.BufferedItemBridge;
import mindustry.world.blocks.distribution.BufferedItemBridge.BufferedItemBridgeBuild;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/** 仅在 Arc 主线程的同一更新内采集。拒收时调用方必须废弃样本，不能以零补值。 */
final class BridgeTransitReader {
    private static final int CAPACITY = 14;
    // link、warmup、来源数、移动标志、有效数、容量，另加来源坐标和全部槽位。
    private static final int FIXED_BYTES = 12 + CAPACITY * Long.BYTES;

    private BridgeTransitReader() {}

    record Slot(short itemId, int timeBits) {}

    /** 保留队列先后和原始入队时间。普通库存及交接量由调用方另行核算。 */
    record Snapshot(int link, List<Integer> incoming, List<Slot> slots) {
        Snapshot {
            incoming = List.copyOf(incoming);
            slots = List.copyOf(slots);
        }
    }

    /** expectedLink 取自已核实的拓扑，纯接收端传 -1。 */
    static Snapshot capture(Building building, int expectedLink, Item expectedItem) {
        require(Version.build == 160 && Version.revision == 9 && "official".equals(Version.type), "版本");
        require(building != null && building.getClass() == BufferedItemBridgeBuild.class, "建筑类");
        var bridge = (BufferedItemBridgeBuild) building;
        require(bridge.block instanceof BufferedItemBridge && bridge.block == Blocks.itemBridge
            && bridge.block == Vars.content.block("bridge-conveyor")
            && bridge.block.isVanilla(), "桥内容");
        var block = (BufferedItemBridge) bridge.block;
        require(block.bufferCapacity == CAPACITY, "桥容量");
        require(expectedItem != null && (expectedItem == Items.copper || expectedItem == Items.lead)
            && expectedItem.isVanilla() && Vars.content.item(expectedItem.id) == expectedItem, "目标物料");
        require(bridge.tile != null && Vars.world.build(bridge.pos()) == bridge, "桥实体变化");
        require(bridge.link == expectedLink && (expectedLink == -1
            || linked(block, bridge, Vars.world.build(expectedLink))), "断链或目标变化");

        ByteBuffer bytes = ByteBuffer.allocate(length(bridge));
        for (int i = 0; i < bridge.incoming.size; i++) {
            Building from = Vars.world.build(bridge.incoming.get(i));
            require(from != null && from.getClass() == BufferedItemBridgeBuild.class
                && ((BufferedItemBridgeBuild) from).link == bridge.pos()
                && linked(block, from, bridge), "来源断链");
        }
        bridge.write(new Writes(new ByteBufferOutput(bytes)));
        return decode(bridge, expectedItem, bytes.flip());
    }

    private static boolean linked(BufferedItemBridge block, Building from, Building to) {
        return to != null && to.getClass() == BufferedItemBridgeBuild.class
            && from.block == block && to.block == block && block.linkValid(from.tile, to.tile);
    }

    private static int length(BufferedItemBridgeBuild bridge) {
        int count = bridge.incoming.size;
        // 原生读端使用有符号字节，禁止截断或回绕。
        require(count >= 0 && count <= Byte.MAX_VALUE && count <= bridge.incoming.items.length, "来源数量");
        return FIXED_BYTES + Integer.BYTES * count;
    }

    // 与原生写出交叉核验，独立保留解码入口供离线损坏样本测试。
    static Snapshot decode(BufferedItemBridgeBuild bridge, Item expectedItem, ByteBuffer bytes) {
        require(bytes.remaining() == length(bridge), "长度");
        int link = bytes.getInt();
        require(link == bridge.link, "链接");
        float warmup = bytes.getFloat();
        require(Float.isFinite(warmup) && warmup == bridge.warmup, "预热");
        int count = bytes.get();
        require(count == bridge.incoming.size, "来源数量");
        var incoming = new ArrayList<Integer>(count);
        for (int i = 0; i < count; i++) {
            int pos = bytes.getInt();
            require(pos == bridge.incoming.get(i), "来源位置");
            incoming.add(pos);
        }
        // 原生标志可能跨帧保留，不能据此推算交接量。
        require(bytes.get() == ((bridge.wasMoved || bridge.moved) ? 1 : 0), "移动标志");
        int index = bytes.get();
        require(bytes.get() == CAPACITY && index >= 0 && index <= CAPACITY, "队列边界");
        require(link != -1 || index == 0, "断链残留");
        var slots = new ArrayList<Slot>(index);
        for (int i = 0; i < CAPACITY; i++) {
            long raw = bytes.getLong();
            if (i >= index) continue;
            short id = TimeItem.item(raw);
            require(id == expectedItem.id && Vars.content.item(id) == expectedItem, "未知或错误物料");
            float time = TimeItem.time(raw);
            require(Float.isFinite(time), "入队时间");
            slots.add(new Slot(id, Float.floatToRawIntBits(time)));
        }
        return new Snapshot(link, incoming, slots);
    }

    private static void require(boolean valid, String field) {
        if (!valid) throw new IllegalStateException("桥内在途采样拒收：" + field);
    }
}

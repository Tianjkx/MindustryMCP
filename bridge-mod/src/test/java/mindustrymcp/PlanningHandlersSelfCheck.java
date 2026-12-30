package mindustrymcp;

import arc.util.serialization.Jval;

import java.util.Set;

/** L2 规划内部桥接纯 Java 自检，不启动游戏、不触碰存档。 */
public final class PlanningHandlersSelfCheck {
    private PlanningHandlersSelfCheck() {}

    public static void main(String[] args) {
        checkFourNeighborCluster();
        checkTruncationIsUnknown();
        checkScopeBoundaryIsUnknown();
        checkItemFilterSemantics();
        checkUnlinkedBridgeIsNull();
        checkFingerprintOrdering();
        System.out.println("PlanningHandlersSelfCheck OK");
    }

    private static void checkFourNeighborCluster() {
        Set<String> ore = Set.of("2,2", "2,1", "1,1", "3,3");
        PlanningHandlers.Bounds bounds = new PlanningHandlers.Bounds(0, 0, 8, 8, 0, 0, 8, 8, false);
        PlanningHandlers.OreScan scan = PlanningHandlers.scanOreCluster(bounds,
            new PlanningHandlers.TilePos(2, 2), 32, 8, 8,
            (x, y) -> ore.contains(x + "," + y) ? new PlanningHandlers.OreCell("copper", 0) : null);
        require(scan.tiles().size() == 3, "矿簇必须按四邻连通，不能把仅对角相邻格并入");
        require(scan.tiles().stream().noneMatch(tile -> tile.x() == 3 && tile.y() == 3), "对角矿格不能并入矿簇");
        require(scan.scanComplete() && !scan.truncated(), "未达边界且未超限的矿簇必须完整");
    }

    private static void checkTruncationIsUnknown() {
        Set<String> ore = Set.of("1,1", "1,2", "1,3");
        PlanningHandlers.Bounds bounds = new PlanningHandlers.Bounds(0, 0, 4, 4, 0, 0, 4, 4, false);
        PlanningHandlers.OreScan scan = PlanningHandlers.scanOreCluster(bounds,
            new PlanningHandlers.TilePos(1, 1), 2, 4, 4,
            (x, y) -> ore.contains(x + "," + y) ? new PlanningHandlers.OreCell("copper", 0) : null);
        require(scan.truncated() && !scan.scanComplete(), "达到 BFS 上限必须保留截断状态");
        require(scan.scannedCount() == 2, "扫描计数必须反映实际处理的矿格");
    }

    private static void checkScopeBoundaryIsUnknown() {
        Set<String> ore = Set.of("1,1", "2,1");
        PlanningHandlers.Bounds bounds = new PlanningHandlers.Bounds(0, 0, 2, 3, 0, 0, 2, 3, false);
        PlanningHandlers.OreScan scan = PlanningHandlers.scanOreCluster(bounds,
            new PlanningHandlers.TilePos(1, 1), 8, 5, 5,
            (x, y) -> ore.contains(x + "," + y) ? new PlanningHandlers.OreCell("copper", 0) : null);
        require(scan.scopeBoundary() && scan.truncated() && !scan.scanComplete(), "超出范围仍连通的矿格必须标记 UNKNOWN");
    }

    private static void checkItemFilterSemantics() {
        require("reject".equals(PlanningHandlers.filterMode(false, null)), "acceptsItems=false 必须拒收");
        require("unrestricted".equals(PlanningHandlers.filterMode(true, null)), "空 filter 必须按通用接收处理");
        require("unrestricted".equals(PlanningHandlers.filterMode(true, new boolean[0])), "空数组不能伪装白名单");
        require("unrestricted".equals(PlanningHandlers.filterMode(true, new boolean[]{false, false})), "全 false 不能伪装拒收列表");
        require("whitelist".equals(PlanningHandlers.filterMode(true, new boolean[]{false, true})), "至少一位 true 才是白名单");
    }

    private static void checkUnlinkedBridgeIsNull() {
        require(PlanningHandlers.bridgeLinkJson(null, null, null, false, "UNLINKED") == Jval.NULL,
            "未连接桥 link=-1 必须序列化为 JSON null");
    }

    private static void checkFingerprintOrdering() {
        String first = PlanningHandlers.sha256("a\nb\nc");
        String second = PlanningHandlers.sha256(String.join("\n", java.util.List.of("c", "a", "b").stream().sorted().toList()));
        require(first.equals(second), "稳定排序后的指纹必须与输入枚举顺序无关");
        require(first.length() == 64, "SHA-256 指纹长度必须为 64 位十六进制");
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }
}

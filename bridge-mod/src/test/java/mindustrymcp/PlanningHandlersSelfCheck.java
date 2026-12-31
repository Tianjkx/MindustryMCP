package mindustrymcp;

import arc.math.geom.Point2;
import arc.util.serialization.Jval;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/** L2 规划内部桥接纯 Java 自检，不启动游戏、不触碰存档。 */
public final class PlanningHandlersSelfCheck {
    private PlanningHandlersSelfCheck() {}

    public static void main(String[] args) {
        checkFourNeighborCluster();
        checkTruncationIsUnknown();
        checkScopeBoundaryIsUnknown();
        checkItemFilterSemantics();
        checkUnlinkedBridgeIsNull();
        checkBuildPlanConfigReadback();
        checkFingerprintOrdering();
        checkExecutionAdmissionGuards();
        checkExecutionTypedLinksAndOrdering();
        checkExecutionCapacityGate();
        checkExecutionThrottleAndQueueReadback();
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

    private static void checkBuildPlanConfigReadback() {
        Jval unlinked = JsonUtil.obj();
        ClientPlayerHandlers.putBuildPlanConfig(unlinked, -1, true);
        require(unlinked.has("config") && unlinked.get("config").isNull(),
            "未连接 ItemBridge 的 config=-1 必须序列化为 JSON null");
        require(!unlinked.has("configPos"), "未连接桥不得解包 -1 为 configPos");

        int packed = Point2.pack(108, 80);
        Jval linked = JsonUtil.obj();
        ClientPlayerHandlers.putBuildPlanConfig(linked, packed, true);
        Jval configPos = linked.get("configPos");
        require(linked.get("config").isNumber() && linked.get("config").asInt() == packed,
            "已连接 ItemBridge 必须读回原始打包整数");
        require(configPos != null && configPos.isObject()
                && configPos.get("x").asInt() == 108 && configPos.get("y").asInt() == 80,
            "已连接 ItemBridge 必须解包为 configPos {x:108,y:80}");

        Jval pointConfig = JsonUtil.obj();
        ClientPlayerHandlers.putBuildPlanConfig(pointConfig, new Point2(7, 9), true);
        require(pointConfig.get("config").isObject()
                && pointConfig.get("config").get("x").asInt() == 7
                && pointConfig.get("config").get("y").asInt() == 9,
            "Point2 配置必须复制坐标值，不能暴露 live 对象");

        Jval ordinary = JsonUtil.obj();
        ClientPlayerHandlers.putBuildPlanConfig(ordinary, null, false);
        require(ordinary.has("config") && ordinary.get("config").isNull(),
            "非桥空配置必须显式序列化为 JSON null");
    }

    private static void checkFingerprintOrdering() {
        String first = PlanningHandlers.sha256("a\nb\nc");
        String second = PlanningHandlers.sha256(String.join("\n", java.util.List.of("c", "a", "b").stream().sorted().toList()));
        require(first.equals(second), "稳定排序后的指纹必须与输入枚举顺序无关");
        require(first.length() == 64, "SHA-256 指纹长度必须为 64 位十六进制");
    }

    private static void checkExecutionAdmissionGuards() {
        require("INVALID_PLACEMENT".equals(PlanningExecutionHandlers.preflightFailure(false, true)),
            "任一新建 placement 无效时必须整组拒绝");
        require("INSUFFICIENT_RESOURCES".equals(PlanningExecutionHandlers.preflightFailure(true, false)),
            "全组材料不足时必须整组拒绝");
        require(PlanningExecutionHandlers.preflightFailure(true, true) == null,
            "原生 placement 与材料均通过时可进入队列门禁");

        PlanningExecutionHandlers.PlannedBuild plan = planned("belt-1", 1, 2, null, 1);
        for (String failure : List.of("SNAPSHOT_EXPIRED", "INVALID_PLACEMENT", "INSUFFICIENT_RESOURCES",
            "INVALID_BRIDGE_LINK", "CAPACITY_UNKNOWN")) {
            FakePlanQueue queue = new FakePlanQueue();
            PlanningExecutionHandlers.QueueOutcome outcome = PlanningExecutionHandlers.enqueuePlans(
                List.of(plan), failure, queue, allowedReservations());
            require(outcome.acceptedCount() == 0 && queue.addCount.get() == 0,
                failure + " 必须在任何 BuildPlan 入队前阻断");
            require(failure.equals(outcome.errorCode()), failure + " 必须保留明确拒绝原因");
        }
    }

    private static void checkExecutionTypedLinksAndOrdering() {
        PlanningExecutionHandlers.CandidatePlacement sender = placement("sender", "bridge-conveyor", 10, 5, true, "receiver");
        PlanningExecutionHandlers.CandidatePlacement receiver = placement("receiver", "bridge-conveyor", 3, 5, true, null);
        List<PlanningExecutionHandlers.CandidatePlacement> placements = List.of(sender, receiver);
        List<PlanningExecutionHandlers.CandidateEdge> edge = List.of(
            new PlanningExecutionHandlers.CandidateEdge("sender", "receiver"));
        require(PlanningExecutionHandlers.typedLinkFailure(placements, edge) == null,
            "有类型且方向匹配的桥链接应通过结构校验");
        require("INVALID_BRIDGE_LINK".equals(PlanningExecutionHandlers.typedLinkFailure(placements, List.of())),
            "缺少 sender 到 receiver 有向边时必须拒绝桥链接");
        require("INVALID_BRIDGE_LINK".equals(PlanningExecutionHandlers.typedLinkFailure(
            List.of(sender, placement("receiver", "conveyor", 3, 5, false, null)), edge)),
            "桥 sender 不得链接到非 ItemBridge 接收端");
        List<PlanningExecutionHandlers.CandidatePlacement> ordered = PlanningExecutionHandlers.downstreamFirst(placements, edge);
        require("receiver".equals(ordered.get(0).facilityId()) && "sender".equals(ordered.get(1).facilityId()),
            "接收端必须先于 sender BuildPlan.config 入队");
        List<PlanningExecutionHandlers.PlannedBuild> plans = PlanningExecutionHandlers.toBuildPlans(ordered);
        require(plans.size() == 2 && plans.get(0).config() == null
                && plans.get(1).config() != null && plans.get(1).config() == Point2.pack(3, 5),
            "发送端配置必须是接收端坐标的 Point2.pack 值，并排在接收端之后");
        boolean cycleRejected = false;
        try {
            PlanningExecutionHandlers.downstreamFirst(placements, List.of(
                new PlanningExecutionHandlers.CandidateEdge("sender", "receiver"),
                new PlanningExecutionHandlers.CandidateEdge("receiver", "sender")));
        } catch (IllegalArgumentException expected) {
            cycleRejected = true;
        }
        require(cycleRejected, "有向施工环必须拒绝，不能产生不确定队列顺序");
    }

    private static void checkExecutionCapacityGate() {
        Jval params = JsonUtil.obj();
        params.put("snapshotRef", snapshotRef());
        Jval evaluation = JsonUtil.obj();
        evaluation.put("candidateId", "candidate-1");
        evaluation.put("snapshotRef", snapshotRef());
        Jval feasibility = JsonUtil.obj();
        feasibility.put("status", "valid");
        evaluation.put("feasibility", feasibility);
        Jval support = JsonUtil.obj();
        support.put("status", "unknown");
        support.put("reasonCode", "CAPACITY_UNKNOWN");
        Jval topology = JsonUtil.obj();
        topology.put("support", support);
        evaluation.put("flowTopology", topology);
        Jval target = JsonUtil.obj();
        target.put("status", "met");
        evaluation.put("target", target);
        require("CAPACITY_UNKNOWN".equals(PlanningExecutionHandlers.evaluationFailure(
            "candidate-1", params, evaluation, true, true)),
            "solver-driven 候选在 flowTopology.support=unknown 时必须硬阻断");
        require(PlanningExecutionHandlers.evaluationFailure("candidate-1", params, evaluation, false, false) == null,
            "显式手工校准模式不套用 solver-driven 容量门禁");
        require("EVALUATION_REQUIRED".equals(PlanningExecutionHandlers.evaluationFailure(
            "candidate-1", params, null, true, false)),
            "solver-driven 入队缺少 evaluation 时必须 fail-closed");

        Jval staleParams = JsonUtil.obj();
        Jval staleSnapshot = snapshotRef();
        staleSnapshot.put("status", "STALE");
        staleParams.put("snapshotRef", staleSnapshot);
        Jval staleEvaluation = JsonUtil.parse(evaluation.toString(Jval.Jformat.plain));
        staleEvaluation.put("snapshotRef", staleSnapshot);
        require("SNAPSHOT_EXPIRED".equals(PlanningExecutionHandlers.evaluationFailure(
            "candidate-1", staleParams, staleEvaluation, true, false)),
            "过期 snapshotRef 必须 fail-closed，即使候选 evaluation 也引用同一过期快照");

        Jval supported = JsonUtil.parse(evaluation.toString(Jval.Jformat.plain));
        Jval supportedFlow = JsonUtil.obj();
        supportedFlow.put("status", "supported");
        supported.get("flowTopology").put("support", supportedFlow);
        require(PlanningExecutionHandlers.evaluationFailure("candidate-1", params, supported, true, true) == null,
            "新鲜且容量已知的有效候选可通过 solver-driven 容量门禁");
    }

    private static void checkExecutionThrottleAndQueueReadback() {
        FakePlanQueue blockedQueue = new FakePlanQueue();
        PlanningExecutionHandlers.QueueOutcome blocked = PlanningExecutionHandlers.enqueuePlans(
            List.of(planned("belt-1", 1, 2, null, 1)), null, blockedQueue,
            () -> new ActionThrottle.Reservation(ActionThrottle.Decision.THROTTLED, 275));
        require("FAILED".equals(blocked.status()) && blocked.acceptedCount() == 0
                && blocked.retryAfterMs() == 275L && blockedQueue.addCount.get() == 0,
            "首个令牌被拒时必须零入队并回传精确 retryAfterMs");

        FakePlanQueue partialQueue = new FakePlanQueue();
        AtomicInteger reservationIndex = new AtomicInteger();
        PlanningExecutionHandlers.QueueOutcome partial = PlanningExecutionHandlers.enqueuePlans(List.of(
            planned("receiver", 3, 5, null, 1), planned("sender", 10, 5, Point2.pack(3, 5), 2)), null,
            partialQueue, () -> reservationIndex.getAndIncrement() < 2
                ? new ActionThrottle.Reservation(ActionThrottle.Decision.ALLOWED, 0)
                : new ActionThrottle.Reservation(ActionThrottle.Decision.THROTTLED, 410));
        require("PARTIAL".equals(partial.status()) && partial.partial() && partial.acceptedCount() == 1
                && partial.verifiedQueueCount() == 1 && partial.retryAfterMs() == 410L
                && partialQueue.addCount.get() == 1,
            "桥 sender 或 config 节流时必须精确回报已读回的 receiver 数量与 retryAfterMs");

        FakePlanQueue successQueue = new FakePlanQueue();
        PlanningExecutionHandlers.QueueOutcome queued = PlanningExecutionHandlers.enqueuePlans(List.of(
            planned("receiver", 3, 5, null, 1), planned("sender", 10, 5, Point2.pack(3, 5), 2)), null,
            successQueue, allowedReservations());
        require("QUEUED".equals(queued.status()) && queued.acceptedCount() == 2
                && queued.verifiedQueueCount() == 2 && successQueue.size() == 2,
            "完整队列读回必须报告 QUEUED 且逐项 verified");
        require(!"COMPLETED".equals(queued.status()), "BuildPlan 入队不得伪报 COMPLETED");
    }

    private static PlanningExecutionHandlers.CandidatePlacement placement(
        String id, String block, int x, int y, boolean bridge, String linkTarget) {
        return new PlanningExecutionHandlers.CandidatePlacement(id, block, x, y, 0, false,
            linkTarget, bridge, null);
    }

    private static PlanningExecutionHandlers.PlannedBuild planned(
        String id, int x, int y, Integer config, int reservations) {
        return new PlanningExecutionHandlers.PlannedBuild(id, "selfcheck-block", null,
            x, y, 0, config, reservations);
    }

    private static PlanningExecutionHandlers.ReservationSource allowedReservations() {
        return () -> new ActionThrottle.Reservation(ActionThrottle.Decision.ALLOWED, 0);
    }

    private static Jval snapshotRef() {
        Jval ref = JsonUtil.obj();
        ref.put("schemaVersion", 1);
        ref.put("snapshotId", "snapshot-1");
        ref.put("status", "CURRENT");
        ref.put("sampledTick", 50);
        ref.put("rulesFingerprint", "rules-digest");
        ref.put("mapFingerprint", "map-digest");
        ref.put("contentDataDigest", "content-digest");
        ref.put("gameVersion", "v160.9");
        Jval source = JsonUtil.obj();
        source.put("kind", "bridge");
        source.put("bridgeInstanceId", "bridge-1");
        source.put("worldSessionId", "world-1");
        ref.put("source", source);
        return ref;
    }

    private static final class FakePlanQueue implements PlanningExecutionHandlers.PlanQueue {
        private final List<PlanningExecutionHandlers.PlannedBuild> plans = new ArrayList<>();
        private final AtomicInteger addCount = new AtomicInteger();

        @Override
        public int size() {
            return plans.size();
        }

        @Override
        public void add(PlanningExecutionHandlers.PlannedBuild plan) {
            plans.add(plan);
            addCount.incrementAndGet();
        }

        @Override
        public boolean contains(PlanningExecutionHandlers.PlannedBuild plan) {
            return plans.contains(plan);
        }
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }
}

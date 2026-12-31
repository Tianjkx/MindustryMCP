package mindustrymcp;

import arc.Core;
import arc.math.geom.Point2;
import arc.mock.MockApplication;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.core.GameState;
import mindustry.game.Team;
import mindustry.net.Net;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.BufferedItemBridge;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.distribution.ItemBridge.ItemBridgeBuild;
import mindustry.content.Blocks;
import mindustry.core.ContentLoader;
import mindustry.core.World;
import mindustry.world.Block;
import mindustry.world.Tiles;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.environment.AirBlock;
import mindustry.world.blocks.environment.Floor;
import mindustry.world.blocks.environment.StaticWall;
import mindustry.world.meta.BuildVisibility;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 覆盖采矿路由与桥接诊断合同，不启动游戏或读取用户存档。 */
public final class SmartPlannerHandlersSelfCheck {
    private int checks;

    public static void main(String[] args) {
        new SmartPlannerHandlersSelfCheck().run();
    }

    private void run() {
        check(SmartPlannerHandlers.classifyQueueDisposition(true, 0) == SmartPlannerHandlers.QueueDisposition.EMPTY,
            "空 BuildPlan 队列应允许规划");
        check(SmartPlannerHandlers.classifyQueueDisposition(true, 1) == SmartPlannerHandlers.QueueDisposition.PREEXISTING,
            "一个已有计划应阻止自动布线");
        check(SmartPlannerHandlers.classifyQueueDisposition(true, 7) == SmartPlannerHandlers.QueueDisposition.PREEXISTING,
            "多个已有计划应阻止自动布线");
        check(SmartPlannerHandlers.classifyQueueDisposition(false, 0) == SmartPlannerHandlers.QueueDisposition.UNKNOWN,
            "不能读取队列时必须返回 UNKNOWN");
        check(SmartPlannerHandlers.classifyQueueDisposition(true, -1) == SmartPlannerHandlers.QueueDisposition.UNKNOWN,
            "非法队列计数必须返回 UNKNOWN");

        check(SmartPlannerHandlers.classifySearchExit(true, 12, 18_000) == SmartPlannerHandlers.SearchStatus.UNREACHABLE,
            "搜索空间耗尽应为 UNREACHABLE");
        check(SmartPlannerHandlers.classifySearchExit(true, 18_000, 18_000) == SmartPlannerHandlers.SearchStatus.UNREACHABLE,
            "预算边界上已耗尽搜索空间仍是 UNREACHABLE");
        check(SmartPlannerHandlers.classifySearchExit(false, 18_000, 18_000) == SmartPlannerHandlers.SearchStatus.BUDGET_EXHAUSTED,
            "预算到顶且仍有节点时应为 BUDGET_EXHAUSTED");
        checkThrows(() -> SmartPlannerHandlers.classifySearchExit(false, 17_999, 18_000),
            "仍有待处理节点且未达到预算时不能误报 UNREACHABLE");
        checkRouteSearchFailureReceipts();

        check(SmartPlannerHandlers.legacySuccessStatus("PREVIEW"), "PREVIEW 应兼容返回 true");
        check(SmartPlannerHandlers.legacySuccessStatus("QUEUED"), "QUEUED 应兼容返回 true");
        check(SmartPlannerHandlers.legacySuccessStatus("COMPLETED"), "COMPLETED 应兼容返回 true");
        check(!SmartPlannerHandlers.legacySuccessStatus("FAILED"), "FAILED 必须兼容返回 false");
        check(!SmartPlannerHandlers.legacySuccessStatus("UNKNOWN"), "UNKNOWN 必须兼容返回 false");
        check(!SmartPlannerHandlers.legacySuccessStatus(null), "空状态必须兼容返回 false");
        check(!SmartPlannerHandlers.targetConnectedClaim(true, "QUEUED"), "QUEUED 不能声明目标已连接");
        check(SmartPlannerHandlers.targetConnectedClaim(true, "COMPLETED"), "完成且规划连接已证明时应声明结构连接");
        check(!SmartPlannerHandlers.targetConnectedClaim(false, "COMPLETED"), "未证明目标路径时不能声明目标已连接");
        check(!SmartPlannerHandlers.targetConnectedClaim(true, "COMPLETED", 1),
            "存在施工失败明细时不能声明目标已连接");
        check(!SmartPlannerHandlers.partialFailureStatus("FAILED", false, 0, 0), "无可确认副作用的失败不能报告 partial");
        check(SmartPlannerHandlers.partialFailureStatus("FAILED", true, 0, 0), "失败前已扣材料时必须报告 partial");
        check(SmartPlannerHandlers.partialFailureStatus("UNKNOWN", false, 0, 1), "未知状态中已读回部分实体时必须报告 partial");
        check(!SmartPlannerHandlers.partialFailureStatus("QUEUED", true, 1, 0), "完整受理的队列不能报告失败 partial");
        check(!SmartPlannerHandlers.partialFailureStatus("COMPLETED", true, 0, 1), "完整完成不能报告失败 partial");

        SmartPlannerHandlers.ExecutionFailures executionFailures = new SmartPlannerHandlers.ExecutionFailures();
        executionFailures.add("drill", "drill", "mechanical-drill", 4, 7,
            "mechanical-drill@0", "write_result_unknown", "DRILL_WRITE_UNKNOWN", true,
            "施工调用抛出异常，无法确认读回。", null);
        executionFailures.add("belt", "conveyor", "conveyor", 5, 7,
            "conveyor@0", "empty", "READBACK_MISMATCH", false, null, null);
        executionFailures.add("junction", "junction", "junction", 6, 7,
            "junction@1", "conveyor@1", "JUNCTION_UPGRADE_UNSAFE", false, null, null);
        executionFailures.add("bridge_endpoint", "bridge-receive", "bridge-conveyor", 8, 7,
            "bridge-conveyor@2", "empty", "BRIDGE_ENDPOINT_NOT_VERIFIED", false, null, null);
        executionFailures.add("link_config", "bridge-send", "bridge-conveyor", 4, 7,
            "Point2.pack(8,7)", "not_submitted", "THROTTLED", false, null, 325L);
        check(executionFailures.count() == 5 && executionFailures.countMatches(5),
            "executionFailedCount 必须与 drill/belt/junction/bridge/link 失败明细逐行一致");
        check("drill".equals(executionFailures.rowAt(0).getString("phase", ""))
                && "belt".equals(executionFailures.rowAt(1).getString("phase", ""))
                && "junction".equals(executionFailures.rowAt(2).getString("phase", ""))
                && "bridge_endpoint".equals(executionFailures.rowAt(3).getString("phase", ""))
                && "link_config".equals(executionFailures.rowAt(4).getString("phase", "")),
            "施工失败明细必须区分五种根因阶段");
        for (int i = 0; i < executionFailures.count(); i++) {
            Jval row = executionFailures.rowAt(i);
            check(row.has("facility") && row.has("block") && row.has("x") && row.has("y")
                    && row.has("expected") && row.has("actual") && row.has("code") && row.has("unknown"),
                "每条施工失败明细必须带设施、方块、坐标、期望、实际、原因码和未知标志");
        }
        check(executionFailures.rowAt(0).getBool("unknown", false)
                && executionFailures.rowAt(0).has("unknownReason"),
            "结果不明时必须提供未知原因");
        check(executionFailures.rowAt(4).getInt("retryAfterMs", 0) == 325,
            "节流失败明细必须保留 retryAfterMs");
        check(executionFailures.toJson().toString().startsWith("[")
                && !SmartPlannerHandlers.targetConnectedClaim(true, "COMPLETED", executionFailures.count()),
            "失败明细数组必须序列化且任意失败时目标连接声明保持 false");

        check(SmartPlannerHandlers.stableConveyorInput(0, 0), "东向稳定接收方向应匹配");
        check(SmartPlannerHandlers.stableConveyorInput(5, 1), "方向比较应按四向旋转归一化");
        check(!SmartPlannerHandlers.stableConveyorInput(0, 2), "反向传送带不能作为静态接收边");
        check(!SmartPlannerHandlers.stableConveyorInput(1, 0), "侧向传入不能作为稳定静态接收边");

        Set<Long> targetCluster = Set.of(
            SmartPlannerHandlers.packPos(4, 7),
            SmartPlannerHandlers.packPos(5, 7),
            SmartPlannerHandlers.packPos(6, 7)
        );
        Set<Long> plannedCoverage = new HashSet<>();
        SmartPlannerHandlers.mergeClusterCoverage(plannedCoverage, targetCluster, Set.of(
            SmartPlannerHandlers.packPos(5, 7),
            SmartPlannerHandlers.packPos(7, 8)
        ));
        check(plannedCoverage.equals(Set.of(SmartPlannerHandlers.packPos(5, 7))),
            "斜向相邻但不连通的异簇矿格不能进入覆盖分子");
        SmartPlannerHandlers.mergeClusterCoverage(plannedCoverage, targetCluster, Set.of(
            SmartPlannerHandlers.packPos(5, 7), SmartPlannerHandlers.packPos(6, 7)
        ));
        SmartPlannerHandlers.mergeClusterCoverage(plannedCoverage, targetCluster, Set.of(
            SmartPlannerHandlers.packPos(4, 7), SmartPlannerHandlers.packPos(5, 7)
        ));
        check(plannedCoverage.size() == 3, "重叠钻头覆盖必须按目标矿格去重且不超过矿簇分母");

        Map<Integer, List<Integer>> exactly400 = lineGraph(400);
        SmartPlannerHandlers.BoundedScan<Integer> exactScan = SmartPlannerHandlers.boundedBfs(
            0, 400, exactly400::containsKey, exactly400::get
        );
        check(exactScan.nodes().size() == 400, "恰好 400 格矿簇必须完整扫描");
        check(!exactScan.truncated() && exactScan.scannedLimit() == 400,
            "恰好 400 格矿簇不能误报截断且必须报告扫描上限");
        Map<Integer, List<Integer>> moreThan400 = lineGraph(401);
        SmartPlannerHandlers.BoundedScan<Integer> truncatedScan = SmartPlannerHandlers.boundedBfs(
            0, 400, moreThan400::containsKey, moreThan400::get
        );
        check(truncatedScan.nodes().size() == 400 && truncatedScan.truncated(),
            "超过 400 格的矿簇必须在 400 格处标记截断");

        check("".equals(SmartPlannerHandlers.bridgePreflightReason(
            4, 7, 8, 7, 12, true, true, true, true
        )), "合法同轴桥端应通过静态预检");
        check("BRIDGE_NOT_ALIGNED".equals(SmartPlannerHandlers.bridgePreflightReason(
            4, 7, 8, 8, 12, true, true, true, true
        )), "错轴桥端必须拒绝");
        check("BRIDGE_OUT_OF_RANGE".equals(SmartPlannerHandlers.bridgePreflightReason(
            4, 7, 18, 7, 12, true, true, true, true
        )), "超距桥端必须拒绝");
        check("BRIDGE_ENDPOINT_BLOCKED".equals(SmartPlannerHandlers.bridgePreflightReason(
            4, 7, 8, 7, 12, true, false, true, true
        )), "被障碍或占位挡住的桥端必须拒绝");
        check("INSUFFICIENT_BUDGET".equals(SmartPlannerHandlers.bridgePreflightReason(
            4, 7, 8, 7, 12, true, true, false, true
        )), "桥端资源不足时必须拒绝");
        check("WORLD_CHANGED".equals(SmartPlannerHandlers.bridgePreflightReason(
            4, 7, 8, 7, 12, true, true, true, false
        )), "预检与施工间世界状态变化时必须拒绝");
        check(SmartPlannerHandlers.bridgeDirectionsValid(4, 7, 8, 7, 0, 2),
            "桥端旋转必须分别朝向配对端点");
        check(!SmartPlannerHandlers.bridgeDirectionsValid(4, 7, 8, 7, 2, 0),
            "桥端方向错误时必须拒绝配置");
        check(SmartPlannerHandlers.bridgeConfig(8, 7) == Point2.pack(8, 7),
            "桥发送端配置必须使用 Point2.pack 接收端坐标");
        check(SmartPlannerHandlers.bridgeConfig(8, 7) != (int) SmartPlannerHandlers.packPos(8, 7),
            "桥配置值不能复用内部 64 位 packPos 编码");
        check(SmartPlannerHandlers.bridgeNeighborDirectionValid(0, 1),
            "桥轴与进出料方向相异时应允许连接相邻设备");
        check(!SmartPlannerHandlers.bridgeNeighborDirectionValid(0, 0),
            "桥轴与进出料方向重合时必须拒绝以免原版接收校验失败");
        SmartPlannerHandlers.BridgePair firstHop = new SmartPlannerHandlers.BridgePair(
            0, 0, 10, 0, 0, 2, 2, 0
        );
        SmartPlannerHandlers.BridgePair secondHop = new SmartPlannerHandlers.BridgePair(
            12, 0, 22, 0, 0, 2, 2, 0
        );
        List<SmartPlannerHandlers.BridgePair> twoHopChain = List.of(firstHop, secondHop);
        check(SmartPlannerHandlers.bridgeChainValid(twoHopChain, 12, Set.of()),
            "两跳桥链应通过跨度、方向与相邻端口连续性验证");
        check(SmartPlannerHandlers.uniqueBridgeEndpointCount(List.of(firstHop, firstHop)) == 2,
            "共享桥主干重复引用时桥实体只计一次");
        SmartPlannerHandlers.DirectedLogisticsGraph sharedGraph = new SmartPlannerHandlers.DirectedLogisticsGraph();
        long bridgeSender = SmartPlannerHandlers.packPos(0, 0);
        long bridgeReceiver = SmartPlannerHandlers.packPos(10, 0);
        long sharedTrunk = SmartPlannerHandlers.packPos(11, 0);
        long sharedTarget = SmartPlannerHandlers.packPos(12, 0);
        long laterDrill = SmartPlannerHandlers.packPos(-1, 0);
        sharedGraph.addEdge(bridgeSender, bridgeReceiver);
        sharedGraph.addEdge(bridgeReceiver, sharedTrunk);
        sharedGraph.addEdge(sharedTrunk, sharedTarget);
        check(sharedGraph.addEdgeWithoutCycle(laterDrill, bridgeSender)
                && sharedGraph.nodesReaching(sharedTarget).contains(laterDrill),
            "后续钻头应能复用已连通桥主干且保持目标有向可达");
        check(!sharedGraph.addEdgeWithoutCycle(sharedTarget, laterDrill),
            "共享桥主干汇入后再反向接回钻头必须拒绝成环");
        Map<Long, Set<Long>> cycleGraph = new HashMap<>();
        long cycleA = SmartPlannerHandlers.packPos(1, 1);
        long cycleB = SmartPlannerHandlers.packPos(2, 1);
        long cycleC = SmartPlannerHandlers.packPos(3, 1);
        cycleGraph.put(cycleA, Set.of(cycleB));
        cycleGraph.put(cycleB, Set.of(cycleC));
        check(SmartPlannerHandlers.wouldCreateDirectedCycle(cycleGraph, cycleC, cycleA),
            "反向汇流边形成环时必须拒绝");
        check(!SmartPlannerHandlers.wouldCreateDirectedCycle(cycleGraph, cycleA, cycleC),
            "顺物流方向接入目标主干不应误判成环");
        check(SmartPlannerHandlers.canRouteTurn(false, 0, 1),
            "新建普通带允许从横向路径拐入纵向主干");
        check(!SmartPlannerHandlers.canRouteTurn(true, 0, 1)
                && SmartPlannerHandlers.canRouteTurn(true, 1, 1),
            "复用既有普通带必须保持其原有出料方向");
        check(SmartPlannerHandlers.junctionExitDirection(3) == 3,
            "交叉器必须沿对应进料方向直通，不能把横竖通道混接");

        check(LogisticsInspector.classifyConveyorOutput(true, true, true, true, false, false) == null,
            "满载串联带的动态拒收不能被诊断为断头");
        check(LogisticsInspector.classifyConveyorOutput(true, true, true, true, false, false) == null,
            "合法弯向或侧向汇入的静态接收路径不能被诊断为断头");
        check(LogisticsInspector.classifyConveyorOutput(true, true, true, true, false, false) == null,
            "传送带输出到满核时不能被诊断为断头");
        check(LogisticsInspector.classifyConveyorOutput(true, true, true, true, false, false) == null,
            "传送带输出到交叉器时不能被诊断为断头");
        check("BELT_HEAD_ON".equals(LogisticsInspector.classifyConveyorOutput(
                true, true, true, true, true, false)), "反向对顶仍必须报告 BELT_HEAD_ON");
        check("BELT_DEAD_END".equals(LogisticsInspector.classifyConveyorOutput(
                true, false, false, false, false, false)), "朝空地仍必须报告真断头");
        check("BELT_DEAD_END".equals(LogisticsInspector.classifyConveyorOutput(
                true, true, false, false, false, false)), "朝敌方建筑仍必须报告真断头");
        check("BELT_DEAD_END".equals(LogisticsInspector.classifyConveyorOutput(
                true, true, true, false, false, false)), "不接收该物品的建筑仍必须报告真断头");
        check("BELT_DEAD_END".equals(LogisticsInspector.classifyConveyorOutput(
                true, true, true, true, false, true)), "自环仍必须报告真断头");
        check(LogisticsInspector.classifyConveyorOutput(false, true, true, false, false, false) == null,
            "空带且未知输出物品时必须保留不诊断保护");
        // 验证诊断信封构造会真实通过 DiagnosticEnvelope.validateReferences（防 sourceRefs 错配回归）。
        mindustry.core.ContentLoader previousContent = mindustry.Vars.content;
        try {
            mindustry.Vars.content = new mindustry.core.ContentLoader();
            mindustry.world.blocks.distribution.Conveyor testConveyor =
                new mindustry.world.blocks.distribution.Conveyor("selfcheck-conveyor");
            mindustry.gen.Building deadEndBelt = testConveyor.newBuilding();
            deadEndBelt.tile = new mindustry.world.Tile(10, 10);
            deadEndBelt.block = testConveyor;
            deadEndBelt.team = mindustry.game.Team.sharded;
            deadEndBelt.rotation = 0;
            DiagnosticEnvelope deadEndEnvelope = LogisticsInspector.buildOrientationDiagnostic(
                "BELT_DEAD_END", "朝空地", deadEndBelt, null,
                mindustry.game.Team.sharded, "selfcheck-session", 1L, false, List.of(), false
            );
            check("BELT_DEAD_END".equals(deadEndEnvelope.code())
                && deadEndEnvelope.confirmedFacts().stream()
                    .anyMatch(f -> "frontAcceptsOutput".equals(f.id())
                        && f.sourceRefs().contains("itemFilter")),
                "BELT_DEAD_END 信封必须通过引用校验并引用已注册的 itemFilter 证据源");
            mindustry.gen.Building frontBelt = testConveyor.newBuilding();
            frontBelt.tile = new mindustry.world.Tile(11, 10);
            frontBelt.block = testConveyor;
            frontBelt.team = mindustry.game.Team.sharded;
            frontBelt.rotation = 2;
            DiagnosticEnvelope headOnEnvelope = LogisticsInspector.buildOrientationDiagnostic(
                "BELT_HEAD_ON", "对头", deadEndBelt, frontBelt,
                mindustry.game.Team.sharded, "selfcheck-session", 1L, false, List.of(), true
            );
            check("BELT_HEAD_ON".equals(headOnEnvelope.code())
                && headOnEnvelope.confirmedFacts().stream()
                    .anyMatch(f -> "frontRotation".equals(f.id())),
                "BELT_HEAD_ON 信封必须通过引用校验并包含 frontRotation 事实");

            // 验证 Mindustry 160.9 全 false itemFilter 数组（核心/交叉器/路由器/桥/容器）不会被误判为拒收。
            mindustry.type.Item copper = new mindustry.type.Item("selfcheck-copper");
            mindustry.type.Item lead = new mindustry.type.Item("selfcheck-lead");
            boolean[] allFalseFilter = new boolean[Math.max(copper.id, lead.id) + 1];
            boolean[] copperOnlyFilter = new boolean[allFalseFilter.length];
            copperOnlyFilter[copper.id] = true;
            check(LogisticsInspector.staticFilterAcceptsAny(true, allFalseFilter, List.of(copper)),
                "acceptsItems=true 且 itemFilter 全 false 的通用物流/核心方块必须视为静态可接收");
            check(LogisticsInspector.staticFilterAcceptsAny(true, null, List.of(lead)),
                "acceptsItems=true 且 itemFilter=null 的方块必须视为静态可接收");
            check(LogisticsInspector.staticFilterAcceptsAny(true, copperOnlyFilter, List.of(copper)),
                "带静态白名单的方块遇到匹配物品必须判定为可接收");
            check(!LogisticsInspector.staticFilterAcceptsAny(true, copperOnlyFilter, List.of(lead)),
                "带静态白名单的方块遇到不匹配物品必须判定为拒收");
            check(!LogisticsInspector.staticFilterAcceptsAny(false, allFalseFilter, List.of(copper)),
                "acceptsItems=false 的墙体等方块必须判定为拒收");
        } finally {
            mindustry.Vars.content = previousContent;
        }

        SmartPlannerHandlers.FlowGraph twoRowGraph = new SmartPlannerHandlers.FlowGraph();
        SmartPlannerHandlers.Port upperDrill = new SmartPlannerHandlers.Port(
            Point2.pack(2, 1), 0, SmartPlannerHandlers.PortKind.GROUND
        );
        SmartPlannerHandlers.Port lowerDrill = new SmartPlannerHandlers.Port(
            Point2.pack(2, 4), 0, SmartPlannerHandlers.PortKind.GROUND
        );
        SmartPlannerHandlers.Port collectionRoot = new SmartPlannerHandlers.Port(
            Point2.pack(5, 2), 0, SmartPlannerHandlers.PortKind.LOGISTICS
        );
        SmartPlannerHandlers.Port trunk = new SmartPlannerHandlers.Port(
            Point2.pack(6, 2), 0, SmartPlannerHandlers.PortKind.LOGISTICS
        );
        SmartPlannerHandlers.Port logisticsTarget = new SmartPlannerHandlers.Port(
            Point2.pack(7, 2), 0, SmartPlannerHandlers.PortKind.TARGET
        );
        check(twoRowGraph.add(new SmartPlannerHandlers.DirectedEdge(upperDrill, collectionRoot,
                new SmartPlannerHandlers.BeltStep(collectionRoot.pos(), 0)))
                && twoRowGraph.add(new SmartPlannerHandlers.DirectedEdge(lowerDrill, collectionRoot,
                    new SmartPlannerHandlers.BeltStep(collectionRoot.pos(), 0)))
                && twoRowGraph.add(new SmartPlannerHandlers.DirectedEdge(collectionRoot, trunk,
                    new SmartPlannerHandlers.BeltStep(trunk.pos(), 0)))
                && twoRowGraph.add(new SmartPlannerHandlers.DirectedEdge(trunk, logisticsTarget,
                    new SmartPlannerHandlers.BeltStep(logisticsTarget.pos(), 0))),
            "空地双排可用两条普通支路合入同一根主干且不需要桥端");
        Set<SmartPlannerHandlers.Port> twoRowReachable = twoRowGraph.reverseReachable(Set.of(logisticsTarget));
        check(twoRowReachable.contains(upperDrill) && twoRowReachable.contains(lowerDrill),
            "共享汇流根应同时保留双排钻头到目标的有向可达性");
        check(twoRowGraph.reverseTopologicalOrder(Set.of(logisticsTarget)).get(0).equals(logisticsTarget),
            "逆拓扑施工序列必须从目标侧开始");

        int junctionPos = Point2.pack(10, 10);
        SmartPlannerHandlers.Port eastChannel = new SmartPlannerHandlers.Port(
            junctionPos, 0, SmartPlannerHandlers.PortKind.JUNCTION
        );
        SmartPlannerHandlers.Port westChannel = new SmartPlannerHandlers.Port(
            junctionPos, 2, SmartPlannerHandlers.PortKind.JUNCTION
        );
        SmartPlannerHandlers.Port eastExit = new SmartPlannerHandlers.Port(
            Point2.pack(11, 10), 0, SmartPlannerHandlers.PortKind.LOGISTICS
        );
        SmartPlannerHandlers.Port westExit = new SmartPlannerHandlers.Port(
            Point2.pack(9, 10), 2, SmartPlannerHandlers.PortKind.LOGISTICS
        );
        SmartPlannerHandlers.FlowGraph junctionChannels = new SmartPlannerHandlers.FlowGraph();
        check(junctionChannels.add(new SmartPlannerHandlers.DirectedEdge(eastChannel, eastExit,
                new SmartPlannerHandlers.JunctionStep(junctionPos, 0, false)))
                && junctionChannels.add(new SmartPlannerHandlers.DirectedEdge(westChannel, westExit,
                    new SmartPlannerHandlers.JunctionStep(junctionPos, 2, false))),
            "交叉器必须分别记录东西两条独立通道");
        check(junctionChannels.reverseReachable(Set.of(eastExit)).contains(eastChannel)
                && !junctionChannels.reverseReachable(Set.of(eastExit)).contains(westChannel),
            "只连通交叉器另一通道的入口不能冒充可达入口");
        check(!junctionChannels.add(new SmartPlannerHandlers.DirectedEdge(eastExit, eastChannel,
                new SmartPlannerHandlers.BeltStep(eastExit.pos(), 2))),
            "共享路径新增回边时必须拒绝有向环");

        check(SmartPlannerHandlers.bridgeHopBudgetAllows(false, 7, 1, 8),
            "第八对新桥仍在批次预算内");
        check(!SmartPlannerHandlers.bridgeHopBudgetAllows(false, 8, 1, 8)
                && !SmartPlannerHandlers.bridgeHopBudgetAllows(true, 0, 1, 8),
            "第九对桥和桥尾贴邻续跳必须拒绝");
        check(SmartPlannerHandlers.latticeShortHopAllowed(true, true, true, 3, 12, 0),
            "收集区内穿过预留钻位的单次短跳可以通过");
        check(!SmartPlannerHandlers.latticeShortHopAllowed(false, true, true, 3, 12, 0)
                && !SmartPlannerHandlers.latticeShortHopAllowed(true, false, true, 3, 12, 0)
                && !SmartPlannerHandlers.latticeShortHopAllowed(true, true, false, 3, 12, 0)
                && !SmartPlannerHandlers.latticeShortHopAllowed(true, true, true, 4, 12, 0)
                && !SmartPlannerHandlers.latticeShortHopAllowed(true, true, true, 3, 12, 1),
            "主干空地、簇外跨度、无预留通道、超长跨度和第二次短跳都必须拒绝");
        check(SmartPlannerHandlers.bridgePurposeForEvidence(true, false, false, false)
                == SmartPlannerHandlers.BridgePurpose.CROSS_OBSTACLE
                && SmartPlannerHandlers.bridgePurposeForEvidence(false, true, false, false)
                    == SmartPlannerHandlers.BridgePurpose.CROSS_EXISTING_LOGISTICS
                && SmartPlannerHandlers.bridgePurposeForEvidence(false, false, true, false)
                    == SmartPlannerHandlers.BridgePurpose.PROTECT_ORE
                && SmartPlannerHandlers.bridgePurposeForEvidence(false, false, false, false) == null,
            "桥必须在搜索入队前具备障碍、既有物流或保护矿格用途证据");
        Set<String> eightPairs = new HashSet<>();
        for (int i = 0; i < 8; i++) eightPairs.add(i + ":pair");
        check(!SmartPlannerHandlers.bridgeBudgetAllows(eightPairs, List.of(
                new SmartPlannerHandlers.BridgePair(0, 0, 2, 0, 0, 2, 1, 3)
            )), "第九对唯一桥对不能进入整批候选");
        SmartPlannerHandlers.BridgePair separatedBridge = new SmartPlannerHandlers.BridgePair(
            0, 4, 10, 4, 0, 2, 1, 3
        );
        SmartPlannerHandlers.BridgePair adjacentBridge = new SmartPlannerHandlers.BridgePair(
            1, 0, 11, 0, 0, 2, 1, 3
        );
        check(SmartPlannerHandlers.bridgeBatchAllows(List.of(firstHop), List.of(separatedBridge), 8),
            "彼此隔开普通带格的桥对可同时加入共享主干");
        check(!SmartPlannerHandlers.bridgeBatchAllows(List.of(firstHop), List.of(adjacentBridge), 8),
            "相邻桥对之间没有普通带隔离时必须拒绝");
        check("fallback".equals(SmartPlannerHandlers.firstFeasibleCandidate(
                List.of("nearest", "fallback", "last"), "fallback"::equals
            )), "最近汇流点不可行时必须继续尝试后续候选");
        SmartPlannerHandlers.RouteCost openGround = new SmartPlannerHandlers.RouteCost(2, 0, 0, 9, "1,1;2,1;");
        SmartPlannerHandlers.RouteCost bridgeJump = new SmartPlannerHandlers.RouteCost(2, 0, 2, 2, "1,1;8,1;");
        check(SmartPlannerHandlers.compareRouteCosts(openGround, bridgeJump) < 0,
            "空地可施工时普通带优先于桥跳，即使路径方块更多");
        SmartPlannerHandlers.RouteCost protectedOreBridge = new SmartPlannerHandlers.RouteCost(2, 0, 2, 2, "1,1;8,1;");
        SmartPlannerHandlers.RouteCost oreDamagingBelt = new SmartPlannerHandlers.RouteCost(2, 3, 0, 4, "1,1;2,1;");
        check(SmartPlannerHandlers.compareRouteCosts(protectedOreBridge, oreDamagingBelt) < 0,
            "普通路径损坏潜在矿格覆盖时应优先保护矿格的桥跳");
        SmartPlannerHandlers.RouteCost greaterCoverage = new SmartPlannerHandlers.RouteCost(3, 8, 8, 20, "9,9;");
        check(SmartPlannerHandlers.compareRouteCosts(greaterCoverage, openGround) < 0,
            "排序元组首先最大化唯一新增矿格覆盖量");
        check(!SmartPlannerHandlers.bridgeChainValid(List.of(
            firstHop,
            new SmartPlannerHandlers.BridgePair(13, 0, 23, 0, 0, 2, 2, 0)
        ), 12, Set.of()), "桥链中间普通带间隔超过一格时必须判为断链");
        check(!SmartPlannerHandlers.bridgeChainValid(List.of(
            firstHop,
            new SmartPlannerHandlers.BridgePair(12, 0, 22, 1, 0, 2, 2, 0)
        ), 12, Set.of()), "桥链中错轴的桥对必须拒绝");
        check(!SmartPlannerHandlers.bridgeChainValid(List.of(
            firstHop,
            new SmartPlannerHandlers.BridgePair(12, 0, 25, 0, 0, 2, 2, 0)
        ), 12, Set.of()), "桥链中超距的桥对必须拒绝");
        check(!SmartPlannerHandlers.bridgeChainValid(twoHopChain, 12,
            Set.of(SmartPlannerHandlers.packPos(12, 0))), "桥链中间桥端被占位时必须拒绝");
        check(SmartPlannerHandlers.normalizedBridgeCfg(-1) == null,
            "孤立未链接桥的 cfg 必须规范化为 null");
        check(SmartPlannerHandlers.bridgePairComplete(false, true, 11, 11, true, 22, 22, true) == false,
            "只有一端建成的孤立桥不能报告完成");
        check(SmartPlannerHandlers.bridgePairComplete(true, true, 11, 11, true, -1, -1, true),
            "发送端单向链接有效且接收端无出链时应确认桥对完成");
        check(!SmartPlannerHandlers.bridgePairComplete(true, true, 11, 11, true, -1, 22, false),
            "接收端存在反向链接时不能报告桥对完成");
        check(!SmartPlannerHandlers.bridgeLinkVerified(11, 12, true),
            "桥配置回读目标错误时不能报告链接完成");
        check(!SmartPlannerHandlers.bridgeLinkVerified(11, 11, false),
            "linkValid=false 时不能报告链接完成");
        checkBridgeDirection();
        check("INSUFFICIENT_BUDGET".equals(SmartPlannerHandlers.bridgePreflightReason(
            11, 0, 21, 0, 12, true, true, false, true
        )), "多跳桥链的任一桥对资源不足时必须拒绝整条链");
        SmartPlannerHandlers.SkipDiagnostics skips = new SmartPlannerHandlers.SkipDiagnostics();
        skips.belowCoverageThreshold();
        skips.noNewCoverage();
        skips.occupancyConflict();
        skips.noFeasibleRoute();
        skips.insufficientBudget();
        check(skips.planningSkippedCount() == 5 && skips.skippedCount(2) == 7,
            "分原因规划跳过与施工失败之和必须兼容 skippedCount");
        check("auto".equals(SmartPlannerHandlers.normalizeMineLayout("comb")),
            "既有 comb 布局别名必须兼容映射到 auto");
        check("auto".equals(SmartPlannerHandlers.normalizeMineLayout("auto")),
            "auto 默认布局必须保持可用");
        check("comb-v-sandwich".equals(SmartPlannerHandlers.normalizeMineLayout("comb-v-sandwich")),
            "显式纵向梳状布局必须保留");
        check("comb-h-sandwich".equals(SmartPlannerHandlers.normalizeMineLayout("comb-h-sandwich")),
            "显式横向梳状布局必须保留");
        check("bridge-lattice-2x2".equals(SmartPlannerHandlers.normalizeMineLayout("bridge-lattice-2x2")),
            "显式 2x2 桥阵布局必须保留");
        check(SmartPlannerHandlers.normalizeMineLayout("unsupported") == null,
            "未知 layout 必须拒绝而不能静默回退");

        if (checks == 0) throw new IllegalStateException("自检没有执行任何断言");
        System.out.println("MINE_ROUTING_SELF_CHECK_OK cases=" + checks);
    }

    /** 使用引擎的配置处理器和真实分发入口，内存世界不推进帧，也不连接服务器。 */
    private void checkBridgeDirection() {
        var app = arc.Core.app;
        var content = Vars.content;
        var state = Vars.state;
        var world = Vars.world;
        var net = Vars.net;
        boolean headless = Vars.headless;
        try {
            arc.Core.app = new arc.mock.MockApplication();
            Vars.content = new mindustry.core.ContentLoader();
            Vars.state = new GameState();
            Vars.state.set(GameState.State.playing);
            Vars.world = new mindustry.core.World();
            Vars.world.tiles = new mindustry.world.Tiles(20, 20);
            Vars.net = new Net(null);
            Vars.headless = false;
            BridgeDispatcher dispatcher = new BridgeDispatcher(false, 1000);
            ActionHandlers.registerAll(dispatcher);
            SmartPlannerHandlers.registerAll(dispatcher);
            ItemBridge block = new BufferedItemBridge("selfcheck-bridge");
            block.range = 4;
            ItemBridgeBuild sender = bridgeAt(block, 9, 7, Team.sharded);
            ItemBridgeBuild receiver = bridgeAt(block, 6, 7, Team.sharded);
            Set<Integer> both = Set.of(sender.pos(), receiver.pos());
            receiver.incoming.add(sender.pos());
            check(invalidBridges(dispatcher).equals(both), "相邻候选与陈旧 incoming 不能消除孤桥告警");
            receiver.incoming.clear();
            Jval linked = configureBridge(dispatcher, sender, receiver.pos());
            check(sender.link == receiver.pos() && sender.config().equals(new Point2(-3, 0)),
                "引擎应保存绝对坐标并返回相对偏移");
            check(invalidBridges(dispatcher).isEmpty(), "尚未更新 incoming 时也应认出有效单向桥的接收端");
            check(linked.getBool("configured", false) && linked.getBool("verified", false)
                    && sender.config().toString().equals(linked.getString("currentConfig", ""))
                    && "COMPLETED".equals(linked.getString("status", "")) && linked.getInt("completedCount", 0) == 1,
                "单向桥写入正确却未核验，读回 " + linked.getString("currentConfig", "") + "，状态 " + linked.getString("status", ""));
            Jval reverse = configureBridge(dispatcher, receiver, sender.pos());
            check(receiver.link == sender.pos() && !reverse.getBool("verified", true)
                    && "CONFIGURE_NOT_VERIFIED".equals(reverse.getString("errorCode", ""))
                    && reverse.getInt("failedCount", 0) == 1 && invalidBridges(dispatcher).equals(both),
                "两端互指时即使坐标写入也不能核验成功，两端均须告警");
            Jval unlinked = configureBridge(dispatcher, receiver, -1);
            check(unlinked.getBool("verified", false) && "-1".equals(unlinked.getString("currentConfig", ""))
                    && receiver.link == -1 && invalidBridges(dispatcher).isEmpty(),
                "显式解绑接收端应恢复单向桥，不能把 -1 解包成伪坐标 " + unlinked.getString("currentConfig", ""));
            for (int invalid : new int[]{Point2.pack(6, 8), receiver.pos(), -2}) {
                check(!configureBridge(dispatcher, receiver, invalid).getBool("verified", true)
                        && invalidBridges(dispatcher).equals(Set.of(receiver.pos())),
                    "有效入链不能掩盖空目标、自环或非法负数出链 " + invalid);
            }
            receiver.link = -1;
            check(configureBridge(dispatcher, sender, -1).getBool("verified", false)
                    && invalidBridges(dispatcher).equals(both), "解绑成功不代表孤桥可用");

            ItemBridgeBuild other = bridgeAt(block, 9, 10, Team.sharded);
            sender.link = other.pos();
            // 模拟配置被忽略，原有链接仍合法时也必须比对本次请求的绝对坐标。
            var handler = block.configurations.remove(Integer.class);
            Jval ignored = configureBridge(dispatcher, sender, receiver.pos());
            Jval ignoredUnlink = configureBridge(dispatcher, sender, -1);
            block.configurations.put(Integer.class, handler);
            check(sender.link == other.pos() && !ignored.getBool("verified", true)
                    && !ignoredUnlink.getBool("verified", true) && "FAILED".equals(ignored.getString("status", ""))
                    && !reverse.getString("errorMessage", "").equals(ignored.getString("errorMessage", "")),
                "写入未生效须与已写入但互指的失败区分，不能按旧链核验成功");
            receiver.link = sender.pos();
            check(invalidBridges(dispatcher).isEmpty(), "合法的多跳单向桥应同时识别中继与末端");
            receiver.link = -1;
            receiver.incoming.add(sender.pos());
            check(invalidBridges(dispatcher).equals(Set.of(receiver.pos())), "发送端改指他处后不能沿用旧入链");
            other.link = receiver.pos();
            check(invalidBridges(dispatcher).equals(Set.of(other.pos(), receiver.pos())), "斜向入链无效");
            ItemBridgeBuild far = bridgeAt(block, 1, 7, Team.sharded);
            far.link = receiver.pos();
            ItemBridgeBuild enemy = bridgeAt(block, 7, 7, Team.crux);
            enemy.link = receiver.pos();
            Jval wrongTeam = configureBridge(dispatcher, sender, enemy.pos());
            check(!wrongTeam.getBool("verified", true) && "FAILED".equals(wrongTeam.getString("status", ""))
                    && invalidBridges(dispatcher).equals(Set.of(sender.pos(), receiver.pos(), other.pos(), far.pos())),
                "敌方、越距与斜向均不得构成有效入链或出链");

            Vars.net = new Net(null) {
                @Override public boolean client() { return true; }
                @Override public void send(Object packet, boolean reliable) {}
            };
            Jval pending = configureBridge(dispatcher, sender, receiver.pos());
            check(sender.link == receiver.pos() && pending.getBool("accepted", false)
                    && !pending.getBool("configured", true) && !pending.getBool("verified", true)
                    && "RUNNING".equals(pending.getString("status", "")), "远端本地预测不能冒充权威确认");
            Jval pendingUnlink = configureBridge(dispatcher, sender, -1);
            check("-1".equals(pendingUnlink.getString("currentConfig", ""))
                    && "RUNNING".equals(pendingUnlink.getString("status", ""))
                    && !pendingUnlink.getBool("verified", true), "远端解绑也须保留待确认状态和未链接标记");
        } finally {
            arc.Core.app = app;
            Vars.content = content;
            Vars.state = state;
            Vars.world = world;
            Vars.net = net;
            Vars.headless = headless;
        }
    }

    private static ItemBridgeBuild bridgeAt(ItemBridge block, int x, int y, Team team) {
        Tile tile = new Tile(x, y);
        tile.updateBlockReference(block);
        ItemBridgeBuild bridge = (ItemBridgeBuild)block.newBuilding();
        bridge.block = block;
        bridge.tile = tile;
        bridge.team = team;
        tile.build = bridge;
        Vars.world.tiles.set(x, y, tile);
        Vars.state.teams.get(team).buildings.add(bridge);
        return bridge;
    }

    private Jval configureBridge(BridgeDispatcher dispatcher, ItemBridgeBuild source, int link) {
        Jval params = JsonUtil.obj();
        params.put("x", source.tileX());
        params.put("y", source.tileY());
        params.put("value", "int:" + link);
        Jval result = dispatch(dispatcher, "configure_block", params);
        Jval query = JsonUtil.obj();
        query.put("operationId", result.getString("operationId", ""));
        Jval operation = dispatch(dispatcher, "get_operation", query).get("operation");
        check(operation.getString("status", "").equals(result.getString("status", ""))
                && operation.getBool("verified", false) == result.getBool("verified", true),
            "操作记录应与配置回执一致");
        return result;
    }

    private static Set<Integer> invalidBridges(BridgeDispatcher dispatcher) {
        Set<Integer> invalid = new HashSet<>();
        Jval scan = dispatch(dispatcher, "inspect_logistics", JsonUtil.obj());
        for (Jval row : scan.get("diagnostics").asArray()) {
            if ("BRIDGE_LINK_INVALID".equals(row.getString("code", ""))) {
                invalid.add(Point2.pack(row.getInt("x", -1), row.getInt("y", -1)));
            }
        }
        return invalid;
    }

    private static Jval dispatch(BridgeDispatcher dispatcher, String method, Jval params) {
        Jval response = dispatcher.dispatch(Jval.valueOf(1), method, params);
        if (!response.getBool("ok", false)) throw new IllegalStateException(method + " 调用失败 " + response.get("error"));
        return response.get("result");
    }

    private void checkRouteSearchFailureReceipts() {
        var previousApp = Core.app;
        var previousContent = Vars.content;
        var previousState = Vars.state;
        var previousWorld = Vars.world;
        boolean previousHeadless = Vars.headless;
        var previousAir = Blocks.air;
        try {
            Core.app = new MockApplication() {
                @Override
                public void post(Runnable task) {
                    task.run();
                }
            };
            Vars.content = new ContentLoader();
            Vars.state = new GameState();
            Vars.state.rules.borderDarkness = false;
            Vars.state.set(GameState.State.playing);
            Vars.world = new World();
            Vars.headless = true;
            Blocks.air = new AirBlock("air");
            Floor ground = new Floor("selfcheck-ground");
            Block wall = new StaticWall("selfcheck-wall");
            Conveyor belt = new Conveyor("conveyor");
            belt.buildVisibility = BuildVisibility.shown;
            BridgeDispatcher dispatcher = new BridgeDispatcher(false, 1_000);
            SmartPlannerHandlers.registerAll(dispatcher);

            int goalX = populateRouteSearchCorridor(6, ground, wall);
            checkRouteSearchFailure(dispatcher, 1, goalX, "UNREACHABLE", 12, true);
            checkRouteSearchFailure(dispatcher, -1, goalX, "INVALID_ENDPOINT", 0, false);

            goalX = populateRouteSearchCorridor(9_000, ground, wall);
            checkRouteSearchFailure(dispatcher, 1, goalX, "UNREACHABLE", 18_000, true);

            goalX = populateRouteSearchCorridor(9_001, ground, wall);
            checkRouteSearchFailure(dispatcher, 1, goalX, "BUDGET_EXHAUSTED", 18_000, false);
        } finally {
            Blocks.air = previousAir;
            Vars.headless = previousHeadless;
            Vars.world = previousWorld;
            Vars.state = previousState;
            Vars.content = previousContent;
            Core.app = previousApp;
        }
    }

    private static int populateRouteSearchCorridor(int reachableTiles, Floor ground, Block wall) {
        // 单格宽走廊逐排折返，相邻排只在末端相接。起点在走廊内部，N 个可达格产生 2N 个搜索节点。
        int rowLength = 120;
        int stepsPerRow = rowLength + 1;
        int rows = (reachableTiles + stepsPerRow - 1) / stepsPerRow;
        int goalX = rowLength + 1;
        Tiles tiles = Vars.world.resize(goalX + 1, 2 * rows);
        for (int y = 0; y < tiles.height; y++) {
            for (int x = 0; x < tiles.width; x++) {
                tiles.set(x, y, new Tile(x, y, ground, Blocks.air, wall));
            }
        }
        for (int step = 0; step < reachableTiles; step++) {
            int row = step / stepsPerRow;
            int offset = step % stepsPerRow;
            int column = Math.min(offset, rowLength - 1);
            int x = row % 2 == 0 ? column : rowLength - 1 - column;
            int y = 2 * row + (offset == rowLength ? 1 : 0);
            tiles.set(x, y, new Tile(x, y, ground, Blocks.air, Blocks.air));
        }
        // 目标留在隔墙另一侧，坐标有效。
        tiles.set(goalX, 0, new Tile(goalX, 0, ground, Blocks.air, Blocks.air));
        return goalX;
    }

    private void checkRouteSearchFailure(
        BridgeDispatcher dispatcher, int startX, int goalX, String reason, int expanded, boolean exhausted
    ) {
        Jval params = JsonUtil.obj();
        params.put("x1", startX);
        params.put("y1", 0);
        params.put("x2", goalX);
        params.put("y2", 0);
        params.put("allowJunction", false);
        params.put("dryRun", true);

        Jval response = dispatcher.dispatch(Jval.valueOf(1), "route_conveyor", params);
        Jval envelope = JsonUtil.parse(JsonUtil.stringifyCompact(response));
        check(envelope.getBool("ok", false), "route_conveyor 调用失败：" + envelope);
        Jval result = envelope.get("result");
        String scenario = reason + " / expandedNodes=" + expanded;
        check("FAILED".equals(result.getString("status")) && reason.equals(result.getString("reason"))
                && !result.getBool("routed", true) && !result.getBool("ok", true),
            scenario + " 必须保留原有失败状态和兼容字段：" + result);
        check(result.has("expandedNodes") && result.get("expandedNodes").isNumber()
                && result.get("expandedNodes").asDouble() == expanded,
            scenario + " 必须返回实际扩展节点数：" + result);
        check(result.has("maxExpandedNodes") && result.get("maxExpandedNodes").isNumber()
                && result.get("maxExpandedNodes").asDouble() == 18_000,
            scenario + " 必须返回数值 maxExpandedNodes=18000：" + result);
        check(result.has("searchSpaceExhausted") && result.get("searchSpaceExhausted").isBoolean()
                && result.get("searchSpaceExhausted").asBool() == exhausted,
            scenario + " 必须返回布尔 searchSpaceExhausted=" + exhausted + "：" + result);
    }

    private Map<Integer, List<Integer>> lineGraph(int size) {
        Map<Integer, List<Integer>> graph = new HashMap<>();
        for (int node = 0; node < size; node++) {
            List<Integer> neighbors = new ArrayList<>(2);
            if (node > 0) neighbors.add(node - 1);
            if (node + 1 < size) neighbors.add(node + 1);
            graph.put(node, neighbors);
        }
        return graph;
    }

    private void check(boolean condition, String message) {
        checks++;
        if (!condition) throw new IllegalStateException(message);
    }

    private void checkThrows(Runnable operation, String message) {
        checks++;
        try {
            operation.run();
        } catch (IllegalStateException expected) {
            return;
        }
        throw new IllegalStateException(message);
    }
}

package mindustrymcp;

/** 覆盖采矿路由的纯逻辑合同，不启动游戏或读取用户存档。 */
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

        check(SmartPlannerHandlers.legacySuccessStatus("PREVIEW"), "PREVIEW 应兼容返回 true");
        check(SmartPlannerHandlers.legacySuccessStatus("QUEUED"), "QUEUED 应兼容返回 true");
        check(SmartPlannerHandlers.legacySuccessStatus("COMPLETED"), "COMPLETED 应兼容返回 true");
        check(!SmartPlannerHandlers.legacySuccessStatus("FAILED"), "FAILED 必须兼容返回 false");
        check(!SmartPlannerHandlers.legacySuccessStatus("UNKNOWN"), "UNKNOWN 必须兼容返回 false");
        check(!SmartPlannerHandlers.legacySuccessStatus(null), "空状态必须兼容返回 false");
        check(!SmartPlannerHandlers.targetConnectedClaim(true, "QUEUED"), "QUEUED 不能声明目标已连接");
        check(SmartPlannerHandlers.targetConnectedClaim(true, "COMPLETED"), "完成且规划连接已证明时应声明结构连接");
        check(!SmartPlannerHandlers.targetConnectedClaim(false, "COMPLETED"), "未证明目标路径时不能声明目标已连接");
        check(!SmartPlannerHandlers.partialFailureStatus("FAILED", false, 0, 0), "无可确认副作用的失败不能报告 partial");
        check(SmartPlannerHandlers.partialFailureStatus("FAILED", true, 0, 0), "失败前已扣材料时必须报告 partial");
        check(SmartPlannerHandlers.partialFailureStatus("UNKNOWN", false, 0, 1), "未知状态中已读回部分实体时必须报告 partial");
        check(!SmartPlannerHandlers.partialFailureStatus("QUEUED", true, 1, 0), "完整受理的队列不能报告失败 partial");
        check(!SmartPlannerHandlers.partialFailureStatus("COMPLETED", true, 0, 1), "完整完成不能报告失败 partial");

        check(SmartPlannerHandlers.stableConveyorInput(0, 0), "东向稳定接收方向应匹配");
        check(SmartPlannerHandlers.stableConveyorInput(5, 1), "方向比较应按四向旋转归一化");
        check(!SmartPlannerHandlers.stableConveyorInput(0, 2), "反向传送带不能作为静态接收边");
        check(!SmartPlannerHandlers.stableConveyorInput(1, 0), "侧向传入不能作为稳定静态接收边");

        if (checks == 0) throw new IllegalStateException("自检没有执行任何断言");
        System.out.println("MINE_ROUTING_SELF_CHECK_OK cases=" + checks);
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

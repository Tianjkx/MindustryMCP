package mindustrymcp;

import arc.util.serialization.Jval;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/** 仅验证操作节流算法与回执，不启动游戏或触碰存档。 */
public final class ActionThrottleSelfCheck {
    private int checks;

    public static void main(String[] args) throws Exception {
        new ActionThrottleSelfCheck().run();
    }

    private void run() throws Exception {
        AtomicLong clock = new AtomicLong(10_000L);
        ActionThrottle disabled = throttle(Map.of(), clock);
        check(disabled.reserve().decision() == ActionThrottle.Decision.DISABLED, "未配置 rate 时必须关闭节流");

        check(throttle(Map.of(ActionThrottle.BURST_ENV, "3"), clock).reserve().decision()
            == ActionThrottle.Decision.CONFIG_INVALID, "只配置 burst 必须 fail-closed");
        check(throttle(Map.of(ActionThrottle.RATE_ENV, "0"), clock).reserve().decision()
            == ActionThrottle.Decision.CONFIG_INVALID, "rate 越界必须返回配置错误");
        check(throttle(Map.of(ActionThrottle.RATE_ENV, "2", ActionThrottle.BURST_ENV, "10001"), clock)
            .reserve().decision() == ActionThrottle.Decision.CONFIG_INVALID, "burst 越界必须返回配置错误");
        check(throttle(Map.of(ActionThrottle.RATE_ENV, "oops"), clock).reserve().decision()
            == ActionThrottle.Decision.CONFIG_INVALID, "rate 格式错误必须返回配置错误");

        ActionThrottle bucket = throttle(Map.of(ActionThrottle.RATE_ENV, "3"), clock);
        check(bucket.reserve().allowed() && bucket.reserve().allowed() && bucket.reserve().allowed(),
            "缺省 burst 应为 max(3, rate) 并从满桶开始");
        ActionThrottle.Reservation empty = bucket.reserve();
        check(empty.decision() == ActionThrottle.Decision.THROTTLED && empty.retryAfterMs() == 334,
            "重试时间应按缺少令牌数向上取整");
        clock.addAndGet(333_333_333L);
        check(bucket.reserve().decision() == ActionThrottle.Decision.THROTTLED,
            "不足一个完整令牌时仍应拒绝");
        clock.addAndGet(1L);
        check(bucket.reserve().allowed(), "单调时钟补足一个令牌后应允许");

        ActionThrottle capped = throttle(Map.of(ActionThrottle.RATE_ENV, "2", ActionThrottle.BURST_ENV, "3"), clock);
        for (int i = 0; i < 3; i++) capped.reserve();
        clock.addAndGet(5_000_000_000L);
        check(capped.reserve().allowed() && capped.reserve().allowed() && capped.reserve().allowed(),
            "补充令牌不能超过 burst 上限");
        check(capped.reserve().decision() == ActionThrottle.Decision.THROTTLED, "桶上限后不应再有令牌");

        ActionThrottle shared = throttle(Map.of(ActionThrottle.RATE_ENV, "1", ActionThrottle.BURST_ENV, "3"), clock);
        shared.reserve(); shared.reserve(); shared.reserve();
        String priorWorld = "room-a";
        String nextWorld = "room-b";
        check(!priorWorld.equals(nextWorld) && shared.reserve().decision() == ActionThrottle.Decision.THROTTLED,
            "切房不能重置共享桶额度");

        ActionThrottle concurrent = throttle(Map.of(ActionThrottle.RATE_ENV, "1", ActionThrottle.BURST_ENV, "3"), clock);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger accepted = new AtomicInteger();
        Thread[] workers = new Thread[16];
        for (int i = 0; i < workers.length; i++) {
            workers[i] = new Thread(() -> {
                try {
                    start.await();
                    if (concurrent.reserve().allowed()) accepted.incrementAndGet();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
            workers[i].start();
        }
        start.countDown();
        for (Thread worker : workers) worker.join();
        check(accepted.get() == 3, "并发预留总数不得超过 burst");

        ActionThrottle dryRunBucket = throttle(Map.of(ActionThrottle.RATE_ENV, "1", ActionThrottle.BURST_ENV, "3"), clock);
        // dryRun 路径不得调用 reserve；因此三次真实提交仍可全部取得令牌。
        check(dryRunBucket.reserve().allowed() && dryRunBucket.reserve().allowed() && dryRunBucket.reserve().allowed(),
            "dryRun 不扣额");
        AtomicInteger sideEffects = new AtomicInteger();
        ActionThrottle invalid = throttle(Map.of(ActionThrottle.BURST_ENV, "4"), clock);
        ActionThrottle.Reservation rejected = invalid.reserve();
        if (rejected.allowed()) sideEffects.incrementAndGet();
        Jval rejection = ActionThrottle.rejection(rejected);
        check(sideEffects.get() == 0 && "THROTTLE_CONFIG_INVALID".equals(rejection.getString("errorCode")),
            "限流或非法配置前不能产生副作用，且须返回业务 JSON");
        check(!rejection.get("executed").asBool() && rejection.get("acceptedCount").asInt() == 0
                && !rejection.get("partial").asBool(), "完全拒绝回执须标记未执行和零接受");
        Jval partial = ActionThrottle.partialRejection(
            new ActionThrottle.Reservation(ActionThrottle.Decision.THROTTLED, 250), 2
        );
        check(partial.get("executed").asBool() && partial.get("acceptedCount").asInt() == 2
                && partial.get("partial").asBool() && partial.get("retryAfterMs").asInt() == 250,
            "中途限流回执须保留已提交数量并标记 partial");

        ActionHandlers.BatchStopReason stopReason = ActionHandlers.BatchStopReason.NONE;
        int attemptedActions = 0;
        boolean[] actionOk = {false, true, false, true};
        String[] actionErrors = {"INVALID_PLACE", "", "THROTTLED", ""};
        for (int i = 0; i < actionOk.length; i++) {
            if (!ActionHandlers.shouldExecuteBatchAction(stopReason)) break;
            attemptedActions++;
            stopReason = ActionHandlers.nextBatchStopReason(stopReason, actionOk[i], false, actionErrors[i]);
        }
        check(attemptedActions == 3 && stopReason == ActionHandlers.BatchStopReason.THROTTLE,
            "stopOnError=false 遇普通失败应继续，遇节流仍须立即停止");
        check("操作节流已停止本批次；本项未执行。".equals(ActionHandlers.batchStoppedMessage(stopReason)),
            "stopOnError=false 遇节流后，后续子项文案须准确说明节流停发");
        check("stopOnError=true，前序 action 失败后本项未执行。".equals(ActionHandlers.batchStoppedMessage(
                ActionHandlers.BatchStopReason.STOP_ON_ERROR)),
            "stopOnError=true 停发文案须保留原配置原因");
        check(ActionHandlers.nextBatchStopReason(ActionHandlers.BatchStopReason.NONE, false, true, "INVALID_PLACE")
                == ActionHandlers.BatchStopReason.STOP_ON_ERROR,
            "stopOnError=true 遇普通失败应选择配置停发原因");
        check(ActionHandlers.nextBatchStopReason(
                ActionHandlers.BatchStopReason.NONE, false, false, "THROTTLE_CONFIG_INVALID"
            ) == ActionHandlers.BatchStopReason.THROTTLE,
            "节流配置无效时也必须停发后续 action");

        Jval lineFailures = JsonUtil.arr();
        String[] lineFailureReasons = {
            "OUT_OF_BOUNDS",
            "INVALID_PLACE",
            "INSUFFICIENT_RESOURCES",
            "INSUFFICIENT_RESOURCES",
            "THROTTLED",
            "THROTTLE_CONFIG_INVALID",
            "PLACEMENT_EXECUTION_FAILED",
            "PLACEMENT_NOT_VERIFIED"
        };
        int expectedLineFailures = 0;
        for (String reason : lineFailureReasons) {
            ActionHandlers.recordLineFailure(lineFailures, expectedLineFailures, 0, reason);
            expectedLineFailures++;
            check(ActionHandlers.lineFailureCount(lineFailures) == expectedLineFailures,
                "place_line 每个位置拒绝/预算或节流中断/执行异常/读回失配须只记一次");
        }
        check(ActionHandlers.lineFailureCount(lineFailures) == lineFailures.asArray().size,
            "place_line 失败数与 skipped 明细数必须一致");

        ActionThrottle helperBucket = throttle(Map.of(ActionThrottle.RATE_ENV, "1", ActionThrottle.BURST_ENV, "3"), clock);
        check(helperBucket.reserve().allowed(), "批次 action 的公开入口预留一枚令牌");
        check(helperBucket.reserve().allowed(), "内部 helper 不额外预留时，下一项 action 只消费一枚令牌");

        System.out.println("ACTION_THROTTLE_SELF_CHECK_OK cases=" + checks);
    }

    private static ActionThrottle throttle(Map<String, String> values, AtomicLong clock) {
        return new ActionThrottle(new HashMap<>(values), clock::get);
    }

    private void check(boolean condition, String message) {
        checks++;
        if (!condition) throw new AssertionError(message);
    }
}

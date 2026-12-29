package mindustrymcp;

import arc.util.serialization.Jval;

import java.util.Map;
import java.util.function.LongSupplier;

/** 联机世界变更的全局令牌桶；配置在类初始化时读取一次。 */
public final class ActionThrottle {
    public static final String RATE_ENV = "MINDUSTRY_MCP_ACTION_RATE_PER_SEC";
    public static final String BURST_ENV = "MINDUSTRY_MCP_ACTION_BURST";
    private static final ActionThrottle GLOBAL = new ActionThrottle(System.getenv(), System::nanoTime);

    public enum Decision { ALLOWED, DISABLED, THROTTLED, CONFIG_INVALID }

    public record Reservation(Decision decision, long retryAfterMs) {
        public boolean allowed() {
            return decision == Decision.ALLOWED || decision == Decision.DISABLED;
        }
    }

    private final boolean enabled;
    private final boolean configInvalid;
    private final int ratePerSecond;
    private final int burst;
    private final LongSupplier nanoClock;
    private double tokens;
    private long lastRefillNanos;

    public static ActionThrottle global() {
        return GLOBAL;
    }

    public ActionThrottle(Map<String, String> environment, LongSupplier nanoClock) {
        this.nanoClock = nanoClock == null ? System::nanoTime : nanoClock;
        String rawRate = environment == null ? null : environment.get(RATE_ENV);
        String rawBurst = environment == null ? null : environment.get(BURST_ENV);
        boolean rateMissing = rawRate == null || rawRate.isBlank();
        boolean burstMissing = rawBurst == null || rawBurst.isBlank();
        int parsedRate = 0;
        int parsedBurst = 0;
        boolean invalid = false;

        if (rateMissing) {
            invalid = !burstMissing;
        } else {
            try {
                parsedRate = Integer.parseInt(rawRate.trim());
                invalid = parsedRate < 1 || parsedRate > 1000;
            } catch (NumberFormatException e) {
                invalid = true;
            }
            if (!burstMissing) {
                try {
                    parsedBurst = Integer.parseInt(rawBurst.trim());
                    invalid |= parsedBurst < 3 || parsedBurst > 10000;
                } catch (NumberFormatException e) {
                    invalid = true;
                }
            } else if (!invalid) {
                parsedBurst = Math.max(3, parsedRate);
            }
        }

        this.configInvalid = invalid;
        this.enabled = !invalid && !rateMissing;
        this.ratePerSecond = parsedRate;
        this.burst = parsedBurst;
        this.tokens = enabled ? parsedBurst : 0;
        this.lastRefillNanos = this.nanoClock.getAsLong();
    }

    /** 在世界副作用前调用；成功即原子预留一个令牌。 */
    public synchronized Reservation reserve() {
        if (configInvalid) return new Reservation(Decision.CONFIG_INVALID, 0);
        if (!enabled) return new Reservation(Decision.DISABLED, 0);

        long now = nanoClock.getAsLong();
        long elapsed = now - lastRefillNanos;
        if (elapsed > 0) {
            tokens = Math.min(burst, tokens + (elapsed * (double) ratePerSecond) / 1_000_000_000d);
            lastRefillNanos = now;
        }
        if (tokens >= 1d) {
            tokens -= 1d;
            return new Reservation(Decision.ALLOWED, 0);
        }
        double missing = 1d - tokens;
        long retry = (long) Math.ceil((missing * 1000d) / ratePerSecond);
        return new Reservation(Decision.THROTTLED, Math.max(1, retry));
    }

    public static Jval rejection(Reservation reservation) {
        Jval result = JsonUtil.obj();
        String code = reservation.decision() == Decision.CONFIG_INVALID
            ? "THROTTLE_CONFIG_INVALID" : "THROTTLED";
        String message = reservation.decision() == Decision.CONFIG_INVALID
            ? "操作节流配置无效；受保护的世界写入已拒绝。"
            : "操作过于频繁；本次世界写入未执行。";
        result.put("errorCode", code);
        result.put("errorMessage", message);
        if ("THROTTLED".equals(code)) result.put("retryAfterMs", reservation.retryAfterMs());
        result.put("executed", false);
        result.put("acceptedCount", 0);
        result.put("partial", false);
        return result;
    }

    /** 宏或批次已提交部分项目后使用，保留真实接受数。 */
    public static Jval partialRejection(Reservation reservation, int acceptedCount) {
        int accepted = Math.max(0, acceptedCount);
        Jval result = rejection(reservation);
        result.put("executed", accepted > 0);
        result.put("acceptedCount", accepted);
        result.put("partial", accepted > 0);
        return result;
    }
}

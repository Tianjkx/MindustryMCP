package mindustrymcp;

import arc.Core;
import arc.util.Log;
import arc.util.serialization.Jval;

import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Bridge 方法路由与 Arc 主线程安全调度器。
 * 统一处理：Token 之后的双模式权限门禁（默认拟真，显式开启 godMode 才允许调试指令）、
 * 主线程调度与超时异常转换。
 */
public final class BridgeDispatcher {

    /** 单个 Bridge 方法处理器接口。 */
    @FunctionalInterface
    public interface Handler {
        Jval handle(Jval params) throws Exception;
    }

    /** 带有明确错误码的业务异常。 */
    public static final class BridgeException extends RuntimeException {
        public final String code;

        public BridgeException(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    private record Route(Handler handler, boolean requiresGodMode, boolean mainThread) {}

    private final Map<String, Route> routes = new ConcurrentHashMap<>();
    private final AtomicBoolean godMode = new AtomicBoolean(false);
    private final long defaultTimeoutMs;

    public BridgeDispatcher(boolean initialGodMode, long defaultTimeoutMs) {
        this.godMode.set(initialGodMode);
        this.defaultTimeoutMs = Math.max(500L, defaultTimeoutMs);
    }

    /** 注册必须在 Arc 主线程执行的标准（拟真模式可用）方法。 */
    public void register(String method, Handler handler) {
        routes.put(method, new Route(handler, false, true));
    }

    /** 注册可在工作线程直接执行的方法（如 ping / 模式查询）。 */
    public void registerAsync(String method, Handler handler) {
        routes.put(method, new Route(handler, false, false));
    }

    /** 注册仅 godMode 开启后才允许执行的调试/上帝模式方法。 */
    public void registerGod(String method, Handler handler) {
        routes.put(method, new Route(handler, true, true));
    }

    public boolean isGodMode() {
        return godMode.get();
    }

    public boolean setGodMode(boolean enabled) {
        boolean prev = godMode.getAndSet(enabled);
        if (prev != enabled) {
            Log.info("[MindustryMCP] godMode 已切换: @ -> @", prev, enabled);
        }
        return enabled;
    }

    public Set<String> listMethods() {
        return new TreeSet<>(routes.keySet());
    }

    /**
     * 调度一次请求并返回 JSON 响应对象。
     */
    public Jval dispatch(Jval id, String method, Jval params) {
        if (method == null || method.isBlank()) {
            return JsonUtil.errResponse(id, "INVALID_REQUEST", "缺少 method 字段");
        }

        Route route = routes.get(method);
        if (route == null) {
            return JsonUtil.errResponse(id, "METHOD_NOT_FOUND", "未知方法: " + method);
        }

        if (route.requiresGodMode() && !godMode.get()) {
            return JsonUtil.errResponse(
                id,
                "GOD_MODE_REQUIRED",
                "方法 '" + method + "' 仅在 godMode 开启后可用。当前为拟真模式，请先显式调用 set_god_mode(enabled=true)。"
            );
        }

        Jval safeParams = (params == null || params.isNull()) ? JsonUtil.obj() : params;
        try {
            Jval result = route.mainThread()
                ? runOnMainThread(() -> route.handler().handle(safeParams), defaultTimeoutMs)
                : route.handler().handle(safeParams);
            return JsonUtil.okResponse(id, result);
        } catch (BridgeException be) {
            return JsonUtil.errResponse(id, be.code, be.getMessage());
        } catch (TimeoutException te) {
            return JsonUtil.errResponse(id, "TIMEOUT", "主线程执行方法 '" + method + "' 超时");
        } catch (Throwable t) {
            Log.err("[MindustryMCP] 执行方法 " + method + " 异常", t);
            String msg = t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage();
            return JsonUtil.errResponse(id, "INTERNAL_ERROR", msg);
        }
    }

    private static Jval runOnMainThread(Callable<Jval> task, long timeoutMs) throws Exception {
        CompletableFuture<Jval> future = new CompletableFuture<>();
        Core.app.post(() -> {
            try {
                future.complete(task.call());
            } catch (Throwable t) {
                future.completeExceptionally(t);
            }
        });

        try {
            return future.get(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (java.util.concurrent.ExecutionException ee) {
            Throwable cause = ee.getCause();
            if (cause instanceof Exception ex) {
                throw ex;
            }
            throw new RuntimeException(cause);
        }
    }
}

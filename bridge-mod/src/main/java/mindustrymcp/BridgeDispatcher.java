package mindustrymcp;

import arc.Core;
import arc.util.Log;
import arc.util.serialization.Jval;
import mindustry.Vars;

import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.LongSupplier;

/**
 * Bridge 方法路由与 Arc 主线程安全调度器。
 * 统一处理权限门禁、主线程调度、世界会话快照与陈旧任务失效。
 */
public final class BridgeDispatcher {

    /** 单个 Bridge 方法处理器接口。 */
    @FunctionalInterface
    public interface Handler {
        Jval handle(Jval params) throws Exception;
    }

    /** 可读取请求开始时会话身份的处理器接口。 */
    @FunctionalInterface
    public interface SessionHandler {
        Jval handle(Jval params, SessionContext session) throws Exception;
    }

    /** 带有明确错误码的业务异常。 */
    public static final class BridgeException extends RuntimeException {
        public final String code;

        public BridgeException(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    /** 不可变世界状态快照，供网络工作线程只读序列化。 */
    public record SessionSnapshot(String worldSessionId, Long tick, Integer sectorId, String timestamp) {}

    /** 请求开始时捕获的会话代际与世界标识。 */
    public record SessionContext(long sessionGeneration, String worldSessionId, boolean sessionLoading) {}

    private record Route(SessionHandler handler, boolean requiresGodMode, boolean mainThread) {}

    private enum TaskState {
        PENDING,
        RUNNING,
        TIMED_OUT,
        CANCELLED_STALE
    }

    private static final class MainThreadTask {
        final SessionContext session;
        final CompletableFuture<Jval> future = new CompletableFuture<>();
        final AtomicReference<TaskState> state = new AtomicReference<>(TaskState.PENDING);
        final AtomicBoolean cancelled = new AtomicBoolean(false);

        MainThreadTask(SessionContext session) {
            this.session = session;
        }
    }

    private final Map<String, Route> routes = new ConcurrentHashMap<>();
    private final Set<MainThreadTask> pendingMainThreadTasks = ConcurrentHashMap.newKeySet();
    private final AtomicBoolean godMode = new AtomicBoolean(false);
    private final long defaultTimeoutMs;
    // 每个调度器独占一份冻结缓存，不跨实例、会话或重载复用。
    final IndustrialMiningSnapshot miningSnapshots;
    private volatile long sessionGeneration;
    private volatile SessionSnapshot sessionSnapshot;
    private volatile SessionContext currentSession;

    public BridgeDispatcher(boolean initialGodMode, long defaultTimeoutMs) {
        this(initialGodMode, defaultTimeoutMs, System::nanoTime);
    }

    BridgeDispatcher(boolean initialGodMode, long defaultTimeoutMs, LongSupplier nanos) {
        this.godMode.set(initialGodMode);
        this.defaultTimeoutMs = Math.max(500L, defaultTimeoutMs);
        this.miningSnapshots = new IndustrialMiningSnapshot(nanos, this.defaultTimeoutMs);
        String worldSessionId = UUID.randomUUID().toString();
        this.sessionSnapshot = new SessionSnapshot(worldSessionId, null, null, Instant.now().toString());
        this.currentSession = new SessionContext(sessionGeneration, worldSessionId, false);
    }

    /** 注册必须在 Arc 主线程执行的标准（拟真模式可用）方法。 */
    public void register(String method, Handler handler) {
        routes.put(method, new Route((params, session) -> handler.handle(params), false, true));
    }

    /** 注册可在工作线程直接执行的方法（如 ping / 模式查询）。 */
    public void registerAsync(String method, Handler handler) {
        routes.put(method, new Route((params, session) -> handler.handle(params), false, false));
    }

    /** 注册需要逐次轮询校验世界会话的异步方法。 */
    public void registerAsyncWithSession(String method, SessionHandler handler) {
        routes.put(method, new Route(handler, false, false));
    }

    /** 注册仅 godMode 开启后才允许执行的调试/上帝模式方法。 */
    public void registerGod(String method, Handler handler) {
        routes.put(method, new Route((params, session) -> handler.handle(params), true, true));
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

    /** 返回最近一次由 Arc 主线程发布的不可变快照。 */
    public SessionSnapshot getSessionSnapshot() {
        return sessionSnapshot;
    }

    /** 捕获当前请求需要固定的会话代际与世界标识。 */
    public SessionContext captureSessionContext() {
        return currentSession;
    }

    /** 检查捕获的代际与世界标识是否仍然有效。 */
    public boolean isSessionCurrent(SessionContext session) {
        if (session == null) return false;
        SessionSnapshot snapshot = sessionSnapshot;
        SessionContext active = currentSession;
        return session.sessionGeneration() == sessionGeneration
            && !session.sessionLoading()
            && !active.sessionLoading()
            && snapshot != null
            && session.worldSessionId().equals(snapshot.worldSessionId());
    }

    /** 由 Arc 主线程每帧调用；工作线程不得直接读取 Vars.state。 */
    public void updateSessionSnapshot() {
        Long tick = null;
        Integer sectorId = null;
        if (Vars.state != null && !Vars.state.isMenu()) {
            tick = (long) Vars.state.tick;
            if (Vars.state.rules != null && Vars.state.rules.sector != null) {
                sectorId = Vars.state.rules.sector.id;
            }
        }
        SessionSnapshot previous = sessionSnapshot;
        publishSessionSnapshot(previous.worldSessionId(), tick, sectorId);
        SessionContext active = currentSession;
        if (active.sessionLoading()) {
            currentSession = new SessionContext(active.sessionGeneration(), active.worldSessionId(), false);
        }
    }

    /** 在 Arc 主线程用同一会话标识发布新的不可变状态快照。 */
    private void publishSessionSnapshot(String worldSessionId, Long tick, Integer sectorId) {
        sessionSnapshot = new SessionSnapshot(worldSessionId, tick, sectorId, Instant.now().toString());
    }

    /** 在 Arc 主线程加载开始时立即更换世界标识并取消尚未执行的旧请求。 */
    public void invalidateWorldSession() {
        String oldWorldSessionId = currentSession.worldSessionId();
        long generation = sessionGeneration + 1L;
        String worldSessionId = UUID.randomUUID().toString();
        sessionGeneration = generation;
        sessionSnapshot = new SessionSnapshot(worldSessionId, null, null, Instant.now().toString());
        currentSession = new SessionContext(generation, worldSessionId, true);
        miningSnapshots.clear();
        cancelStaleMainThreadTasks();
        // 先结束待执行任务并释放各任务锁，再更新旧会话操作，避免跨锁顺序形成死锁。
        ActionHandlers.onWorldSessionInvalidated(oldWorldSessionId);
        ClientPlayerHandlers.onWorldSessionInvalidated();
    }

    /** 调度一次请求并返回带统一世界会话信封的 JSON 响应对象。 */
    public Jval dispatch(Jval id, String method, Jval params) {
        SessionContext requestSession = captureSessionContext();
        if (method == null || method.isBlank()) {
            return JsonUtil.errResponse(id, "INVALID_REQUEST", "缺少 method 字段", getSessionSnapshot());
        }

        Route route = routes.get(method);
        if (route == null) {
            return JsonUtil.errResponse(id, "METHOD_NOT_FOUND", "未知方法: " + method, getSessionSnapshot());
        }

        if (route.requiresGodMode() && !godMode.get()) {
            return JsonUtil.errResponse(
                id,
                "GOD_MODE_REQUIRED",
                "方法 '" + method + "' 仅在 godMode 开启后可用。当前为拟真模式，请先显式调用 set_god_mode(enabled=true)。",
                getSessionSnapshot()
            );
        }

        Jval safeParams = (params == null || params.isNull()) ? JsonUtil.obj() : params;
        try {
            Jval result = route.mainThread()
                ? runOnMainThread(() -> route.handler().handle(safeParams, requestSession), defaultTimeoutMs, requestSession, method)
                : route.handler().handle(safeParams, requestSession);
            // load_map / load_save 在处理器内触发换会话，响应因此使用完成时的新快照。
            return JsonUtil.okResponse(id, result, getSessionSnapshot());
        } catch (BridgeException be) {
            return JsonUtil.errResponse(id, be.code, be.getMessage(), getSessionSnapshot());
        } catch (TimeoutException te) {
            return JsonUtil.errResponse(id, "TIMEOUT", te.getMessage(), getSessionSnapshot());
        } catch (Throwable t) {
            Log.err("[MindustryMCP] 执行方法 " + method + " 异常", t);
            String msg = t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage();
            return JsonUtil.errResponse(id, "INTERNAL_ERROR", msg, getSessionSnapshot());
        }
    }

    private Jval runOnMainThread(Callable<Jval> task, long timeoutMs, SessionContext session, String method) throws Exception {
        MainThreadTask dispatchTask = new MainThreadTask(session);
        pendingMainThreadTasks.add(dispatchTask);
        Core.app.post(() -> {
            synchronized (dispatchTask) {
                // 在执行前同时核对取消标志、代际和世界标识，避免旧请求落到新世界。
                if (dispatchTask.cancelled.get() || !isSessionCurrent(dispatchTask.session)) {
                    if (dispatchTask.state.compareAndSet(TaskState.PENDING, TaskState.CANCELLED_STALE)) {
                        dispatchTask.future.completeExceptionally(new BridgeException(
                            "WORLD_SESSION_CHANGED",
                            "方法 '" + method + "' 尚未执行时世界会话已切换"
                        ));
                    }
                    pendingMainThreadTasks.remove(dispatchTask);
                    return;
                }
                if (!dispatchTask.state.compareAndSet(TaskState.PENDING, TaskState.RUNNING)) {
                    pendingMainThreadTasks.remove(dispatchTask);
                    return;
                }
                // RUNNING 的线性化点在主线程；此处再次核对后才调用业务处理器。
                if (dispatchTask.cancelled.get() || !isSessionCurrent(dispatchTask.session)) {
                    dispatchTask.state.set(TaskState.CANCELLED_STALE);
                    dispatchTask.future.completeExceptionally(new BridgeException(
                        "WORLD_SESSION_CHANGED",
                        "方法 '" + method + "' 开始前世界会话已切换"
                    ));
                    pendingMainThreadTasks.remove(dispatchTask);
                    return;
                }
            }

            try {
                Jval value = task.call();
                // 主线程处理器（如 load_map / load_save）可能在 WorldLoadEvent 之后才切换 Vars.state，
                // 结束前立即刷新一次快照，确保响应信封携带真实的 tick 与 sectorId。
                updateSessionSnapshot();
                dispatchTask.future.complete(value);
            } catch (Throwable t) {
                dispatchTask.future.completeExceptionally(t);
            } finally {
                pendingMainThreadTasks.remove(dispatchTask);
            }
        });

        try {
            return dispatchTask.future.get(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (java.util.concurrent.ExecutionException ee) {
            Throwable cause = ee.getCause();
            if (cause instanceof Exception ex) {
                throw ex;
            }
            throw new RuntimeException(cause);
        } catch (TimeoutException timeout) {
            if (dispatchTask.state.compareAndSet(TaskState.PENDING, TaskState.TIMED_OUT)) {
                dispatchTask.cancelled.set(true);
                pendingMainThreadTasks.remove(dispatchTask);
                throw new TimeoutException("主线程方法 '" + method + "' 在开始执行前超时，任务已取消");
            }
            if (dispatchTask.state.get() == TaskState.CANCELLED_STALE) {
                throw new BridgeException("WORLD_SESSION_CHANGED", "方法 '" + method + "' 等待执行时世界会话已切换");
            }
            throw new TimeoutException("主线程方法 '" + method + "' 已开始执行，等待超时，执行结果不确定");
        }
    }

    private void cancelStaleMainThreadTasks() {
        for (MainThreadTask dispatchTask : pendingMainThreadTasks) {
            synchronized (dispatchTask) {
                if (dispatchTask.state.get() == TaskState.PENDING && !isSessionCurrent(dispatchTask.session)) {
                    dispatchTask.cancelled.set(true);
                    if (dispatchTask.state.compareAndSet(TaskState.PENDING, TaskState.CANCELLED_STALE)) {
                        dispatchTask.future.completeExceptionally(new BridgeException(
                            "WORLD_SESSION_CHANGED",
                            "世界会话已切换，等待中的旧请求已取消"
                        ));
                    }
                    pendingMainThreadTasks.remove(dispatchTask);
                }
            }
        }
    }
}

package mindustrymcp;

import arc.util.serialization.Jval;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.ListIterator;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

/** 线程安全的有界操作记录与生命周期状态机。 */
public final class OperationTracker {
    public static final int DEFAULT_CAPACITY = 500;
    // 从受理起计时，反复查询不续期。暂停或快照缺少 tick 时仍有单调时钟兜底。
    private static final long BATCH_TIMEOUT_SECONDS = 10 * 60L;
    static final long BATCH_TIMEOUT_TICKS = BATCH_TIMEOUT_SECONDS * 60;
    static final long BATCH_TIMEOUT_NANOS = TimeUnit.SECONDS.toNanos(BATCH_TIMEOUT_SECONDS);

    /** 操作唯一允许使用的状态。 */
    public enum Status {
        ACCEPTED,
        QUEUED,
        RUNNING,
        COMPLETED,
        FAILED,
        UNKNOWN
    }

    /** 可选的目标坐标、方块名与简短描述。 */
    public record Target(Integer x, Integer y, String block, String summary) {
        public Target {
            if ((x == null) != (y == null)) {
                throw new IllegalArgumentException("目标坐标 x 与 y 必须同时提供或同时省略");
            }
        }

        public Map<String, Object> toMap() {
            Map<String, Object> value = new LinkedHashMap<>();
            value.put("x", x);
            value.put("y", y);
            value.put("block", block);
            value.put("summary", summary);
            return Collections.unmodifiableMap(value);
        }

        public Jval toJson() {
            Jval value = Jval.newObject();
            value.put("x", nullableInteger(x));
            value.put("y", nullableInteger(y));
            value.put("block", nullableString(block));
            value.put("summary", nullableString(summary));
            return value;
        }
    }

    /** 对外公开的不可变操作快照。 */
    public record Operation(
        String operationId,
        String actionType,
        String worldSessionId,
        Long createdTick,
        Instant createdAt,
        Instant updatedAt,
        Target target,
        Status status,
        String errorCode,
        String errorMessage,
        boolean verified,
        Integer acceptedCount,
        Integer queuedCount,
        Integer completedCount,
        Integer failedCount
    ) {
        public Operation {
            Objects.requireNonNull(operationId, "operationId");
            Objects.requireNonNull(actionType, "actionType");
            Objects.requireNonNull(worldSessionId, "worldSessionId");
            Objects.requireNonNull(createdAt, "createdAt");
            Objects.requireNonNull(updatedAt, "updatedAt");
            Objects.requireNonNull(status, "status");
            if (verified && status != Status.COMPLETED) {
                throw new IllegalArgumentException("仅 COMPLETED 操作可以 verified=true");
            }
            validateCount(acceptedCount, "acceptedCount");
            validateCount(queuedCount, "queuedCount");
            validateCount(completedCount, "completedCount");
            validateCount(failedCount, "failedCount");
        }

        /** 返回适合通用 JSON 编码器处理的只读 Map。 */
        public Map<String, Object> toMap() {
            Map<String, Object> value = new LinkedHashMap<>();
            value.put("operationId", operationId);
            value.put("actionType", actionType);
            value.put("worldSessionId", worldSessionId);
            value.put("createdTick", createdTick);
            value.put("createdAt", createdAt.toString());
            value.put("updatedAt", updatedAt.toString());
            value.put("target", target == null ? null : target.toMap());
            value.put("status", status.name());
            value.put("errorCode", errorCode);
            value.put("errorMessage", errorMessage);
            value.put("verified", verified);
            value.put("acceptedCount", acceptedCount);
            value.put("queuedCount", queuedCount);
            value.put("completedCount", completedCount);
            value.put("failedCount", failedCount);
            return Collections.unmodifiableMap(value);
        }

        /** 返回可直接交给 Bridge JSON 响应的 Arc JSON 对象。 */
        public Jval toJson() {
            Jval value = Jval.newObject();
            value.put("operationId", operationId);
            value.put("actionType", actionType);
            value.put("worldSessionId", worldSessionId);
            value.put("createdTick", createdTick == null ? Jval.NULL : Jval.valueOf(createdTick));
            value.put("createdAt", createdAt.toString());
            value.put("updatedAt", updatedAt.toString());
            value.put("target", target == null ? Jval.NULL : target.toJson());
            value.put("status", status.name());
            value.put("errorCode", nullableString(errorCode));
            value.put("errorMessage", nullableString(errorMessage));
            value.put("verified", verified);
            value.put("acceptedCount", nullableInteger(acceptedCount));
            value.put("queuedCount", nullableInteger(queuedCount));
            value.put("completedCount", nullableInteger(completedCount));
            value.put("failedCount", nullableInteger(failedCount));
            return value;
        }
    }

    /** 只保存提交时的值，不跨帧持有世界、队列、建筑或可变请求对象。 */
    record BatchTarget(int x, int y, String block, int teamId, int rotation, Integer builderId, String config) {}

    record BatchItem(String operationId, String type, Status submitted, int acceptedCount, boolean executed, boolean partial,
                     String errorCode, String errorMessage, BatchTarget target) {}

    record Batch(String operationId, String worldSessionId, List<BatchItem> items, long startedNanos) {}

    /** 现场观测和操作终态分开：正在施工的计划仍在队列中，等待读回时则可能已经出队。 */
    enum BatchEvidence { QUEUED, BUILDING, WAITING, VERIFIED, UNAVAILABLE }

    private static final class MutableOperation {
        final String operationId;
        final String actionType;
        final String worldSessionId;
        final Long createdTick;
        final Instant createdAt;
        final Target target;
        int acceptedCount;
        Instant updatedAt;
        Status status;
        String errorCode;
        String errorMessage;
        boolean verified;
        int queuedCount;
        int completedCount;
        int failedCount;
        String parentId;
        Batch batch;
        boolean pending;

        MutableOperation(
            String operationId,
            String actionType,
            String worldSessionId,
            Long createdTick,
            Instant createdAt,
            Target target,
            int acceptedCount
        ) {
            this.operationId = operationId;
            this.actionType = actionType;
            this.worldSessionId = worldSessionId;
            this.createdTick = createdTick;
            this.createdAt = createdAt;
            this.updatedAt = createdAt;
            this.target = target;
            this.acceptedCount = acceptedCount;
            this.status = Status.ACCEPTED;
        }

        Operation snapshot() {
            return new Operation(
                operationId,
                actionType,
                worldSessionId,
                createdTick,
                createdAt,
                updatedAt,
                target,
                status,
                errorCode,
                errorMessage,
                verified,
                acceptedCount,
                queuedCount,
                completedCount,
                failedCount
            );
        }
    }

    private final int capacity;
    private final LongSupplier nanoClock;
    private final Map<String, MutableOperation> operations = new LinkedHashMap<>();

    public OperationTracker() {
        this(DEFAULT_CAPACITY);
    }

    public OperationTracker(int capacity) {
        this(capacity, System::nanoTime);
    }

    OperationTracker(int capacity, LongSupplier nanoClock) {
        if (capacity < 1) {
            throw new IllegalArgumentException("操作记录容量必须至少为 1");
        }
        this.capacity = capacity;
        this.nanoClock = Objects.requireNonNull(nanoClock);
    }

    public int capacity() {
        return capacity;
    }

    /** 记录一个已接收操作并返回新生成的 UUID。 */
    public synchronized String recordAccepted(String actionType, String worldSessionId) {
        return recordAccepted(actionType, worldSessionId, null, null, 1);
    }

    /** 记录一个已接收操作并返回新生成的 UUID。 */
    public synchronized String recordAccepted(
        String actionType,
        String worldSessionId,
        Long createdTick,
        Target target
    ) {
        return recordAccepted(actionType, worldSessionId, createdTick, target, 1);
    }

    /** 记录已接收的单项或批量操作并返回新生成的 UUID。 */
    public synchronized String recordAccepted(
        String actionType,
        String worldSessionId,
        Long createdTick,
        Target target,
        int acceptedCount
    ) {
        if (actionType == null || actionType.isBlank()) {
            throw new IllegalArgumentException("actionType 不能为空");
        }
        if (worldSessionId == null || worldSessionId.isBlank()) {
            throw new IllegalArgumentException("worldSessionId 不能为空");
        }
        if (createdTick != null && createdTick < 0L) {
            throw new IllegalArgumentException("createdTick 不能小于 0");
        }
        if (acceptedCount < 1) {
            throw new IllegalArgumentException("acceptedCount 必须至少为 1");
        }
        return createOperation(actionType, worldSessionId, createdTick, target, acceptedCount).operationId;
    }

    private MutableOperation createOperation(String actionType, String worldSessionId, Long createdTick,
                                             Target target, int acceptedCount) {
        String operationId;
        do {
            operationId = UUID.randomUUID().toString();
        } while (operations.containsKey(operationId));

        evictOldestIfFull();
        Instant now = Instant.now();
        MutableOperation operation = new MutableOperation(operationId, actionType, worldSessionId, createdTick,
            now, target, acceptedCount);
        operations.put(operationId, operation);
        return operation;
    }

    /** 子项全部登记后再建父记录，失败和停发项也占一个位置，实际受理数可以为零。 */
    synchronized Batch recordBatch(String worldSessionId, Long tick, List<BatchItem> items) {
        List<BatchItem> ordered = List.copyOf(items);
        if (ordered.isEmpty()) throw new IllegalArgumentException("批次不能为空");
        int accepted = ordered.stream().mapToInt(BatchItem::acceptedCount).sum();
        MutableOperation parent = createOperation("batch_actions", worldSessionId, tick,
            new Target(null, null, null, "actions=" + ordered.size()), accepted);
        parent.batch = new Batch(parent.operationId, worldSessionId, ordered, nanoClock.getAsLong());
        parent.pending = true;
        for (BatchItem item : ordered) {
            MutableOperation child = operations.get(item.operationId());
            if (child != null && child.parentId == null && child.batch == null
                && worldSessionId.equals(child.worldSessionId)) {
                child.parentId = parent.operationId;
                child.acceptedCount = item.acceptedCount();
            } else if (!isTerminal(parent.status)) {
                applyTransition(parent, Status.UNKNOWN, "BATCH_CHILD_MISSING", "子操作缺失、重复或不属于本会话。", false);
            }
        }
        return parent.batch;
    }

    /** 查询父项、任一子项或整个列表时均核对完整批次，不能先按旧状态截断。 */
    synchronized List<Batch> pendingBatches(String operationId) {
        if (operationId == null) {
            return operations.values().stream().filter(op -> op.pending).map(op -> op.batch).toList();
        }
        MutableOperation op = operations.get(operationId);
        if (op != null && op.parentId != null) op = operations.get(op.parentId);
        return op != null && op.pending ? List.of(op.batch) : List.of();
    }

    /** 主线程先在锁外读取同一帧的证据，再在锁内核对子记录并一次发布父子状态。 */
    synchronized void reconcile(Batch batch, List<BatchEvidence> evidence, Long tick) {
        MutableOperation parent = operations.get(batch.operationId());
        if (parent == null || parent.batch != batch || !parent.pending) return;
        boolean expired = (tick != null && parent.createdTick != null && tick - parent.createdTick >= BATCH_TIMEOUT_TICKS)
            || nanoClock.getAsLong() - batch.startedNanos() >= BATCH_TIMEOUT_NANOS;
        int queued = 0;
        int completed = 0;
        int failed = 0;
        boolean pending = false;
        boolean running = parent.status == Status.RUNNING;
        String unknown = null;
        for (int i = 0; i < batch.items().size(); i++) {
            BatchItem item = batch.items().get(i);
            MutableOperation child = operations.get(item.operationId());
            if (child == null || !parent.operationId.equals(child.parentId)) {
                if (item.submitted() == Status.FAILED) failed++;
                else unknown = "BATCH_CHILD_MISSING";
                continue;
            }
            if (child.status == Status.FAILED) {
                failed++;
                continue;
            }
            if (child.status == Status.UNKNOWN) {
                if (unknown == null) unknown = "BATCH_CHILD_UNKNOWN";
                continue;
            }

            BatchEvidence observed = evidence.size() == batch.items().size()
                ? evidence.get(i) : BatchEvidence.UNAVAILABLE;
            if (child.status == Status.COMPLETED && !child.verified) observed = BatchEvidence.UNAVAILABLE;
            boolean inQueue = observed == BatchEvidence.QUEUED || observed == BatchEvidence.BUILDING;
            if (inQueue) queued++;
            if (!isTerminal(child.status)) child.queuedCount = inQueue ? 1 : 0;
            // 先核实，再判断超时。不能只相信之前某一帧子项的 COMPLETED。
            if (observed == BatchEvidence.VERIFIED) {
                if (child.status != Status.COMPLETED) {
                    applyTransition(child, Status.COMPLETED, null, null, true);
                }
                completed++;
            } else if (expired || observed == BatchEvidence.UNAVAILABLE) {
                String reason = expired ? "BATCH_VERIFICATION_TIMEOUT" : "BATCH_VERIFICATION_UNAVAILABLE";
                if (!isTerminal(child.status)) {
                    applyTransition(child, Status.UNKNOWN, reason, "无法确认该项已完成。", false);
                }
                if (unknown == null) unknown = reason;
            } else {
                pending = true;
                boolean started = observed != BatchEvidence.QUEUED;
                if (started && isAllowed(child.status, Status.RUNNING)) {
                    applyTransition(child, Status.RUNNING, null, null, false);
                }
                running |= started || child.status == Status.RUNNING;
            }
        }

        // 已知失败绝不被后续成功覆盖，但继续核对停发前已受理的在途项。
        if (!isTerminal(parent.status)) {
            if (failed > 0) {
                applyTransition(parent, Status.FAILED, "BATCH_PARTIAL_FAILURE", "批次中至少一个 action 失败或未执行。", false);
            } else if (unknown != null) {
                applyTransition(parent, Status.UNKNOWN, unknown, "批次子项或完工证据不完整，禁止自动重放。", false);
            } else if (completed == batch.items().size()) {
                applyTransition(parent, Status.COMPLETED, null, null, true);
            } else {
                Status next = running || completed > 0 ? Status.RUNNING : Status.QUEUED;
                if (isAllowed(parent.status, next)) applyTransition(parent, next, null, null, false);
            }
        }
        if (parent.queuedCount != queued || parent.completedCount != completed || parent.failedCount != failed) {
            parent.updatedAt = Instant.now();
        }
        parent.pending = pending;
        parent.queuedCount = queued;
        parent.completedCount = completed;
        parent.failedCount = failed;
    }

    /** 保留首包中的顺序、受理与停发原因，查询时只从当前子记录更新状态。 */
    synchronized Jval batchActions(String operationId) {
        MutableOperation parent = operations.get(operationId);
        if (parent == null || parent.batch == null) return null;
        Jval actions = Jval.newArray();
        for (BatchItem item : parent.batch.items()) {
            MutableOperation child = operations.get(item.operationId());
            Status status = item.submitted();
            String code = item.errorCode();
            String message = item.errorMessage();
            if (child != null && operationId.equals(child.parentId)) {
                status = child.status;
                if (code == null) {
                    code = child.errorCode;
                    message = child.errorMessage;
                }
            } else if (parent.status == Status.COMPLETED) {
                // 已终结的整批核验证据是历史事实，不因随后淘汰子项而改写。
                status = Status.COMPLETED;
            } else if (status != Status.FAILED && status != Status.UNKNOWN) {
                status = Status.UNKNOWN;
                code = "BATCH_CHILD_MISSING";
                message = "子操作记录已遗失。";
            }
            Jval row = Jval.newObject();
            row.put("index", actions.asArray().size);
            row.put("type", item.type());
            row.put("status", status.name());
            row.put("ok", status == Status.COMPLETED || status == Status.QUEUED || status == Status.RUNNING);
            row.put("executed", item.executed());
            row.put("acceptedCount", item.acceptedCount());
            row.put("partial", item.partial());
            row.put("errorCode", nullableString(code));
            row.put("errorMessage", nullableString(message));
            row.put("operationId", nullableString(item.operationId()));
            actions.add(row);
        }
        return actions;
    }

    /** 将已接收操作标为排队；返回值表示状态是否实际改变。 */
    public synchronized boolean markQueued(String operationId) {
        return transition(operationId, Status.QUEUED, null, null, false);
    }

    /** 将已接收或排队操作标为运行中；返回值表示状态是否实际改变。 */
    public synchronized boolean markRunning(String operationId) {
        return transition(operationId, Status.RUNNING, null, null, false);
    }

    /** 标记操作已完成，但只有调用方明确提供验证结果时才设置 verified。 */
    public synchronized boolean markCompleted(String operationId) {
        return markCompleted(operationId, false);
    }

    /** 标记操作已完成；verified 只会在状态成功转为 COMPLETED 时生效。 */
    public synchronized boolean markCompleted(String operationId, boolean verified) {
        return transition(operationId, Status.COMPLETED, null, null, verified);
    }

    /** 标记操作失败并保存业务错误码与说明。 */
    public synchronized boolean markFailed(String operationId, String errorCode, String message) {
        return transition(operationId, Status.FAILED, errorCode, message, false);
    }

    /** 标记结果无法确定，并使用通用结果不明错误码。 */
    public synchronized boolean markUnknown(String operationId, String reason) {
        return markUnknown(operationId, "OPERATION_OUTCOME_UNKNOWN", reason);
    }

    /** 标记结果无法确定并保存指定错误码与原因。 */
    public synchronized boolean markUnknown(String operationId, String errorCode, String reason) {
        return transition(operationId, Status.UNKNOWN, errorCode, reason, false);
    }

    /** 获取不可变操作快照；操作不存在或已被淘汰时返回空。 */
    public synchronized Optional<Operation> getOperation(String operationId) {
        MutableOperation operation = operationId == null ? null : operations.get(operationId);
        return operation == null ? Optional.empty() : Optional.of(operation.snapshot());
    }

    /** 按创建时间倒序列出记录，最多返回 limit 条。 */
    public synchronized List<Operation> listOperations(int limit) {
        return listOperations(limit, null, null);
    }

    /** 按创建时间倒序列出记录，可选按世界会话与状态过滤。 */
    public synchronized List<Operation> listOperations(int limit, String worldSessionId, Status status) {
        if (limit < 0) {
            throw new IllegalArgumentException("limit 不能小于 0");
        }
        int boundedLimit = Math.min(limit, capacity);
        if (boundedLimit == 0) {
            return List.of();
        }

        List<Operation> result = new ArrayList<>(Math.min(boundedLimit, operations.size()));
        List<MutableOperation> ordered = new ArrayList<>(operations.values());
        ListIterator<MutableOperation> iterator = ordered.listIterator(ordered.size());
        while (iterator.hasPrevious() && result.size() < boundedLimit) {
            MutableOperation operation = iterator.previous();
            if (worldSessionId != null && !worldSessionId.equals(operation.worldSessionId)) continue;
            if (status != null && status != operation.status) continue;
            result.add(operation.snapshot());
        }
        return List.copyOf(result);
    }

    /** 失效指定旧世界会话中所有非终态操作，并返回实际改变的记录数。 */
    public synchronized int onWorldSessionInvalidated(String oldSessionId) {
        if (oldSessionId == null || oldSessionId.isBlank()) {
            return 0;
        }
        int changed = 0;
        for (MutableOperation operation : operations.values()) {
            if (!oldSessionId.equals(operation.worldSessionId)) continue;
            if (operation.pending) {
                // LinkedHashMap 中子项先于父项登记，此时其旧队列已全部失效。
                operation.pending = false;
                operation.queuedCount = 0;
                operation.failedCount = 0;
                for (BatchItem item : operation.batch.items()) {
                    MutableOperation child = operations.get(item.operationId());
                    if (item.submitted() == Status.FAILED || (child != null && child.status == Status.FAILED)) {
                        operation.failedCount++;
                    }
                }
            }
            if (isTerminal(operation.status)) continue;
            if (operation.parentId != null) operation.queuedCount = 0;
            if (operation.status == Status.RUNNING || operation.batch != null) {
                applyTransition(operation, Status.UNKNOWN, "WORLD_SESSION_CHANGED", "运行中的旧世界操作结果无法确认", false);
            } else {
                applyTransition(operation, Status.FAILED, "WORLD_SESSION_CHANGED", "操作尚未完成时世界会话已切换", false);
            }
            changed++;
        }
        return changed;
    }

    private boolean transition(
        String operationId,
        Status nextStatus,
        String errorCode,
        String errorMessage,
        boolean verified
    ) {
        MutableOperation operation = operationId == null ? null : operations.get(operationId);
        // 批次父项只能由完整汇总或会话失效更新，禁止按单项接口直接签发完成。
        if (operation == null || operation.batch != null || !isAllowed(operation.status, nextStatus)) {
            return false;
        }
        applyTransition(operation, nextStatus, errorCode, errorMessage, verified);
        return true;
    }

    private static void applyTransition(
        MutableOperation operation,
        Status nextStatus,
        String errorCode,
        String errorMessage,
        boolean verified
    ) {
        operation.status = nextStatus;
        operation.updatedAt = Instant.now();
        operation.errorCode = errorCode;
        operation.errorMessage = errorMessage;
        operation.verified = nextStatus == Status.COMPLETED && verified;
        if (nextStatus == Status.QUEUED) {
            operation.queuedCount = operation.acceptedCount;
        } else if (nextStatus == Status.COMPLETED) {
            operation.completedCount = operation.acceptedCount;
        } else if (nextStatus == Status.FAILED) {
            operation.failedCount = operation.acceptedCount;
        }
    }

    private void evictOldestIfFull() {
        if (operations.size() < capacity) {
            return;
        }
        Iterator<String> iterator = operations.keySet().iterator();
        if (iterator.hasNext()) {
            iterator.next();
            iterator.remove();
        }
    }

    private static boolean isAllowed(Status current, Status next) {
        if (isTerminal(current)) {
            return false;
        }
        return switch (current) {
            case ACCEPTED -> next == Status.QUEUED || next == Status.RUNNING
                || next == Status.COMPLETED || next == Status.FAILED || next == Status.UNKNOWN;
            case QUEUED -> next == Status.RUNNING || next == Status.COMPLETED
                || next == Status.FAILED || next == Status.UNKNOWN;
            case RUNNING -> next == Status.COMPLETED || next == Status.FAILED || next == Status.UNKNOWN;
            case COMPLETED, FAILED, UNKNOWN -> false;
        };
    }

    private static boolean isTerminal(Status status) {
        return status == Status.COMPLETED || status == Status.FAILED || status == Status.UNKNOWN;
    }

    private static Jval nullableString(String value) {
        return value == null ? Jval.NULL : Jval.valueOf(value);
    }

    private static Jval nullableInteger(Integer value) {
        return value == null ? Jval.NULL : Jval.valueOf(value);
    }

    private static void validateCount(Integer count, String field) {
        if (count != null && count < 0) {
            throw new IllegalArgumentException(field + " 不能小于 0");
        }
    }
}

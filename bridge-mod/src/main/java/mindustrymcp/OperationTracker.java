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

/** 线程安全的有界操作记录与生命周期状态机。 */
public final class OperationTracker {
    public static final int DEFAULT_CAPACITY = 500;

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

    private static final class MutableOperation {
        final String operationId;
        final String actionType;
        final String worldSessionId;
        final Long createdTick;
        final Instant createdAt;
        final Target target;
        final int acceptedCount;
        Instant updatedAt;
        Status status;
        String errorCode;
        String errorMessage;
        boolean verified;
        int queuedCount;
        int completedCount;
        int failedCount;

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
    private final Map<String, MutableOperation> operations = new LinkedHashMap<>();

    public OperationTracker() {
        this(DEFAULT_CAPACITY);
    }

    public OperationTracker(int capacity) {
        if (capacity < 1) {
            throw new IllegalArgumentException("操作记录容量必须至少为 1");
        }
        this.capacity = capacity;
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

        String operationId;
        do {
            operationId = UUID.randomUUID().toString();
        } while (operations.containsKey(operationId));

        evictOldestIfFull();
        Instant now = Instant.now();
        operations.put(operationId, new MutableOperation(
            operationId,
            actionType,
            worldSessionId,
            createdTick,
            now,
            target,
            acceptedCount
        ));
        return operationId;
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
            if (!oldSessionId.equals(operation.worldSessionId) || isTerminal(operation.status)) continue;
            if (operation.status == Status.RUNNING) {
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
        if (operation == null || !isAllowed(operation.status, nextStatus)) {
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

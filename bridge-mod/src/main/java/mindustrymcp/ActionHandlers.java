package mindustrymcp;

import arc.Core;
import arc.Events;
import arc.math.geom.Rect;
import arc.struct.IntSet;
import arc.struct.Seq;
import arc.util.Strings;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.entities.units.BuildPlan;
import mindustry.game.EventType;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.gen.Call;
import mindustry.gen.Unit;
import mindustry.logic.LAssembler;
import mindustry.logic.LExecutor;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.type.Liquid;
import mindustry.type.UnitType;
import mindustry.world.Block;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.logic.LogicBlock;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.storage.CoreBlock;
import mindustrymcp.OperationTracker.Batch;
import mindustrymcp.OperationTracker.BatchEvidence;
import mindustrymcp.OperationTracker.BatchItem;
import mindustrymcp.OperationTracker.BatchTarget;
import mindustrymcp.OperationTracker.Status;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/**
 * Phase 3 游玩操作原语处理器：
 * 拟真建造/拆建/自动布线（联机 Call 同步给所有人类客户端）、方块配置、
 * mlog 逻辑读写与链接、联机聊天协作、等待推进，以及 godMode 调试原语。
 */
public final class ActionHandlers {
    private static final int MAX_CHAT_HISTORY = 100;
    private static final int MAX_LINE_LENGTH = 80;
    private static final int MAX_DECONSTRUCT_AREA = 400;
    private static final int MAX_BATCH_ACTIONS = 100;
    private static final int MAX_WAIT_TICKS = 1800; // 最长等待 30 秒游戏时间
    private static final int DEFAULT_OPERATION_LIMIT = 100;

    private static final OperationTracker OPERATION_TRACKER = new OperationTracker();

    private record ChatEntry(String worldSessionId, long seq, String timestamp, String sender, String type, String message, Boolean isSelf, boolean identityVerified, String senderUuid) {}

    /** 为一个批次维护各阵营对各物品的顺序预算。 */
    private static final class ResourceBudget {
        private final Map<Team, Map<Item, Integer>> remaining = new HashMap<>();
        private final Set<Long> plannedPlacementAnchors = new HashSet<>();

        int remaining(Team team, Item item) {
            Map<Item, Integer> teamBudget = remaining.computeIfAbsent(team, ignored -> new HashMap<>());
            return teamBudget.computeIfAbsent(item, ignored -> {
                Teams.TeamData data = Vars.state.teams.get(team);
                return data == null || !data.hasCore() ? 0 : data.core().items.get(item);
            });
        }

        void consume(Team team, Block block) {
            Map<Item, Integer> teamBudget = remaining.computeIfAbsent(team, ignored -> new HashMap<>());
            Map<Item, Integer> costs = new HashMap<>();
            for (ItemStack requirement : block.requirements) {
                costs.merge(requirement.item, requirement.amount, Integer::sum);
            }
            for (Map.Entry<Item, Integer> cost : costs.entrySet()) {
                int available = remaining(team, cost.getKey());
                teamBudget.put(cost.getKey(), Math.max(0, available - cost.getValue()));
            }
        }

        boolean hasPlannedPlacement(int x, int y) {
            return plannedPlacementAnchors.contains(anchorKey(x, y));
        }

        void reservePlacement(int x, int y) {
            plannedPlacementAnchors.add(anchorKey(x, y));
        }

        private static long anchorKey(int x, int y) {
            return ((long) x << 32) ^ (y & 0xffffffffL);
        }
    }

    private static final Deque<ChatEntry> CHAT_HISTORY = new ArrayDeque<>();
    private static long chatSeq = 0;
    private static long evictedChatSeq = 0;
    private static volatile BridgeDispatcher chatDispatcher;
    private static boolean listenersAttached = false;

    private ActionHandlers() {}

    /** 注册联机聊天与玩家进出事件监听。 */
    public static synchronized void attachEventListeners() {
        if (listenersAttached) return;
        listenersAttached = true;

        Events.on(EventType.PlayerChatEvent.class, e -> {
            String sender = e.player == null ? "unknown" : e.player.plainName();
            boolean verified = !Vars.headless && Vars.player != null && e.player != null;
            String uuid = e.player == null ? null : e.player.uuid();
            recordChat(sender, "chat", e.message, verified ? e.player == Vars.player : null, verified, uuid);
        });
        Events.on(EventType.PlayerJoin.class, e -> {
            String sender = e.player == null ? "unknown" : e.player.plainName();
            recordChat(sender, "join", sender + " 加入了游戏。", null, false, null);
        });
        Events.on(EventType.PlayerLeave.class, e -> {
            String sender = e.player == null ? "unknown" : e.player.plainName();
            recordChat(sender, "leave", sender + " 离开了游戏。", null, false, null);
        });
    }

    public static void registerAll(BridgeDispatcher dispatcher) {
        chatDispatcher = dispatcher;
        dispatcher.register("can_place", params -> canPlace(dispatcher, params));
        dispatcher.register("place_block", params -> placeBlock(dispatcher, params));
        dispatcher.register("place_line", params -> placeLine(dispatcher, params));
        dispatcher.register("deconstruct_area", params -> deconstructArea(dispatcher, params));
        dispatcher.register("configure_block", params -> configureBlock(dispatcher, params));
        dispatcher.register("get_operation", params -> getOperation(dispatcher, params));
        dispatcher.register("list_operations", params -> listOperations(dispatcher, params));
        dispatcher.register("batch_actions", params -> batchActions(dispatcher, params));
        dispatcher.register("write_logic", ActionHandlers::writeLogic);
        dispatcher.register("read_logic", ActionHandlers::readLogic);
        dispatcher.register("link_logic", ActionHandlers::linkLogic);
        dispatcher.register("send_chat", ActionHandlers::sendChat);
        dispatcher.registerAsyncWithSession(
            "get_chat_history",
            (params, session) -> getChatHistory(dispatcher, params, session)
        );
        dispatcher.registerAsyncWithSession("wait_ticks", (params, session) -> waitTicks(dispatcher, params, session));

        // godMode 专属调试工具
        dispatcher.registerGod("god_spawn_unit", ActionHandlers::godSpawnUnit);
        dispatcher.registerGod("god_set_items", ActionHandlers::godSetItems);
    }

    /** 使指定世界会话中的未终结操作按状态机进入失败或结果不明。 */
    public static void onWorldSessionInvalidated(String oldSessionId) {
        OPERATION_TRACKER.onWorldSessionInvalidated(oldSessionId);
        if (oldSessionId == null) return;
        synchronized (CHAT_HISTORY) {
            CHAT_HISTORY.removeIf(entry -> oldSessionId.equals(entry.worldSessionId()));
            evictedChatSeq = 0;
        }
    }

    private static Jval getOperation(BridgeDispatcher dispatcher, Jval params) {
        String operationId = JsonUtil.getString(params, "operationId", "").trim();
        if (operationId.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少 operationId 参数。");
        }
        List<Batch> batches = OPERATION_TRACKER.pendingBatches(operationId);
        for (Batch batch : batches) reconcileBatch(dispatcher, batch);
        Optional<OperationTracker.Operation> found = OPERATION_TRACKER.getOperation(operationId);
        if (found.isPresent()) {
            OperationTracker.Operation operation = batches.isEmpty()
                ? verifyQueuedSingleBuildPlan(dispatcher, found.get()) : found.get();
            Jval snapshot = operation.toJson();
            Jval actions = OPERATION_TRACKER.batchActions(operationId);
            if (actions != null) snapshot.put("actions", actions);
            Jval result = JsonUtil.obj();
            result.put("found", true);
            result.put("operation", snapshot);
            return result;
        }
        Jval result = JsonUtil.obj();
        result.put("found", false);
        result.put("operation", Jval.NULL);
        return result;
    }

    private static Jval listOperations(BridgeDispatcher dispatcher, Jval params) {
        int limit = params.has("limit") ? JsonUtil.getInt(params, "limit", DEFAULT_OPERATION_LIMIT) : DEFAULT_OPERATION_LIMIT;
        if (limit < 0) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "limit 不能小于 0。");
        }
        String worldSessionId = JsonUtil.getString(params, "worldSessionId", "").trim();
        if (worldSessionId.isEmpty()) worldSessionId = null;

        OperationTracker.Status status = null;
        String statusName = JsonUtil.getString(params, "status", "").trim();
        if (!statusName.isEmpty()) {
            try {
                status = OperationTracker.Status.valueOf(statusName.toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException e) {
                throw new BridgeDispatcher.BridgeException("INVALID_STATUS", "未知操作状态: " + statusName);
            }
        }

        if (limit > 0) {
            for (Batch batch : OPERATION_TRACKER.pendingBatches(null)) {
                if (worldSessionId == null || worldSessionId.equals(batch.worldSessionId())) {
                    reconcileBatch(dispatcher, batch);
                }
            }
        }
        List<OperationTracker.Operation> operations = OPERATION_TRACKER.listOperations(limit, worldSessionId, status);
        Jval entries = JsonUtil.arr();
        for (OperationTracker.Operation operation : operations) entries.add(operation.toJson());
        Jval result = JsonUtil.obj();
        result.put("operations", entries);
        result.put("returnedCount", entries.asArray().size);
        result.put("limit", Math.min(limit, OPERATION_TRACKER.capacity()));
        if (worldSessionId != null) result.put("worldSessionId", worldSessionId);
        if (status != null) result.put("status", status.name());
        return result;
    }

    private static OperationTracker.Operation verifyQueuedSingleBuildPlan(
        BridgeDispatcher dispatcher,
        OperationTracker.Operation operation
    ) {
        if (operation.status() != OperationTracker.Status.QUEUED
            || !"place_block".equals(operation.actionType())
            || operation.target() == null
            || operation.target().x() == null
            || operation.target().y() == null) {
            return operation;
        }
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        if (session == null || !operation.worldSessionId().equals(session.worldSessionId()) || Vars.world == null) {
            return operation;
        }
        Unit playerUnit = Vars.player == null ? null : Vars.player.unit();
        if (playerUnit == null || playerUnit.dead() || playerUnit.plans == null) return operation;

        Block expectedBlock = Vars.content.block(operation.target().block());
        Team expectedTeam = teamFromSummary(operation.target().summary());
        if (expectedBlock == null || expectedTeam == null) return operation;
        int x = operation.target().x();
        int y = operation.target().y();
        for (BuildPlan plan : playerUnit.plans) {
            if (plan.x == x && plan.y == y && plan.block == expectedBlock) return operation;
        }

        Tile tile = Vars.world.tile(x, y);
        if (tile != null && tile.build != null
            && tile.build.block == expectedBlock && tile.build.team == expectedTeam) {
            OPERATION_TRACKER.markCompleted(operation.operationId(), true);
            return OPERATION_TRACKER.getOperation(operation.operationId()).orElse(operation);
        }
        return operation;
    }

    enum BatchStopReason {
        NONE,
        STOP_ON_ERROR,
        THROTTLE
    }

    static boolean shouldExecuteBatchAction(BatchStopReason reason) {
        return reason == BatchStopReason.NONE;
    }

    static BatchStopReason nextBatchStopReason(
        BatchStopReason current,
        boolean ok,
        boolean stopOnError,
        String errorCode
    ) {
        if (current != BatchStopReason.NONE) return current;
        if (isThrottleErrorCode(errorCode)) return BatchStopReason.THROTTLE;
        if (!ok && stopOnError) return BatchStopReason.STOP_ON_ERROR;
        return BatchStopReason.NONE;
    }

    static String batchStoppedMessage(BatchStopReason reason) {
        if (reason == BatchStopReason.THROTTLE) {
            return "操作节流已停止本批次；本项未执行。";
        }
        return "stopOnError=true，前序 action 失败后本项未执行。";
    }

    private static boolean isThrottleErrorCode(String errorCode) {
        return "THROTTLED".equals(errorCode) || "THROTTLE_CONFIG_INVALID".equals(errorCode);
    }

    private static Jval batchActions(BridgeDispatcher dispatcher, Jval params) {
        if (params == null || !params.isObject() || !params.has("actions") || !params.get("actions").isArray()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "batch_actions 需要 actions 数组。");
        }
        Jval actions = params.get("actions");
        int actionCount = actions.asArray().size;
        if (actionCount > MAX_BATCH_ACTIONS) {
            throw new BridgeDispatcher.BridgeException(
                "BATCH_LIMIT_EXCEEDED",
                "单批最多允许 " + MAX_BATCH_ACTIONS + " 项，当前为 " + actionCount + " 项；整批未执行。"
            );
        }
        if (actionCount < 1) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "batch_actions 至少需要 1 项 action。");
        }

        boolean stopOnError = JsonUtil.getBool(params, "stopOnError", true);
        BridgeDispatcher.SessionContext context = dispatcher.captureSessionContext();
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        ResourceBudget budget = new ResourceBudget();
        List<BatchItem> items = new ArrayList<>(actionCount);
        int placedCount = 0;
        int removedCount = 0;
        BatchStopReason stopReason = BatchStopReason.NONE;
        String throttleErrorCode = null;
        long throttleRetryAfterMs = 0;

        for (Jval action : actions.asArray()) {
            String type = actionType(action);
            Jval actionResult;
            // 配置回调可能在本次主线程调用内触发重载，后续指令不能转入新局。
            boolean stale = !dispatcher.isSessionCurrent(context);
            if (stale || !shouldExecuteBatchAction(stopReason)) {
                actionResult = failedOperationResult(
                    session,
                    type,
                    action,
                    "BATCH_STOPPED",
                    stale ? "世界会话已切换，本项未执行。" : batchStoppedMessage(stopReason)
                );
                actionResult.put("executed", false);
                actionResult.put("acceptedCount", 0);
                actionResult.put("partial", false);
            } else {
                try {
                    actionResult = executeBatchAction(dispatcher, action, type, budget);
                } catch (BridgeDispatcher.BridgeException e) {
                    actionResult = failedOperationResult(session, type, action, e.code, e.getMessage());
                } catch (RuntimeException e) {
                    actionResult = failedOperationResult(
                        session,
                        type,
                        action,
                        "ACTION_EXECUTION_ERROR",
                        e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()
                    );
                }
            }

            Status itemStatus = Status.valueOf(JsonUtil.getString(actionResult, "status", Status.FAILED.name()));
            boolean ok = JsonUtil.getBool(actionResult, "ok", itemStatus != Status.FAILED && itemStatus != Status.UNKNOWN);
            String itemErrorCode = JsonUtil.getString(actionResult, "errorCode", "");
            if (isThrottleErrorCode(itemErrorCode)) {
                throttleErrorCode = itemErrorCode;
                throttleRetryAfterMs = JsonUtil.getInt(actionResult, "retryAfterMs", 0);
            }
            stopReason = nextBatchStopReason(stopReason, ok, stopOnError, itemErrorCode);
            placedCount += JsonUtil.getInt(actionResult, "placedCount", JsonUtil.getBool(actionResult, "placed", false) ? 1 : 0);
            removedCount += JsonUtil.getInt(actionResult, "removedCount", 0);
            int accepted = JsonUtil.getInt(actionResult, "acceptedCount", 0);
            items.add(new BatchItem(JsonUtil.getString(actionResult, "operationId", null), type, itemStatus, accepted,
                JsonUtil.getBool(actionResult, "executed", accepted > 0), JsonUtil.getBool(actionResult, "partial", false),
                JsonUtil.getString(actionResult, "errorCode", null), JsonUtil.getString(actionResult, "errorMessage", null),
                ok && accepted > 0 && dispatcher.isSessionCurrent(context) ? batchTarget(type, actionResult) : null));
        }

        Batch batch = OPERATION_TRACKER.recordBatch(session.worldSessionId(), session.tick(), items);
        reconcileBatch(dispatcher, batch);
        OperationTracker.Operation parent = OPERATION_TRACKER.getOperation(batch.operationId()).orElseThrow();
        Jval result = JsonUtil.obj();
        result.put("actions", OPERATION_TRACKER.batchActions(batch.operationId()));
        result.put("acceptedCount", parent.acceptedCount());
        result.put("queuedCount", parent.queuedCount());
        result.put("completedCount", parent.completedCount());
        result.put("failedCount", parent.failedCount());
        result.put("placedCount", placedCount);
        result.put("removedCount", removedCount);
        result.put("operationId", parent.operationId());
        result.put("status", parent.status().name());
        result.put("verified", parent.verified());
        if (throttleErrorCode != null) {
            result.put("errorCode", throttleErrorCode);
            result.put("errorMessage", "操作节流已停止本批次；后续 action 均未执行。");
            if ("THROTTLED".equals(throttleErrorCode)) result.put("retryAfterMs", throttleRetryAfterMs);
            result.put("executed", parent.acceptedCount() > 0);
            result.put("partial", parent.acceptedCount() > 0);
        } else if (parent.status() == Status.UNKNOWN) {
            result.put("errorCode", parent.errorCode());
            result.put("errorMessage", parent.errorMessage());
        }
        return result;
    }

    /** 以实际提交的阵营、原生计划方向和多格建筑中心为准，不保留调用方可变的参数。 */
    private static BatchTarget batchTarget(String type, Jval result) {
        boolean queued = result.getInt("queuedCount", 0) > 0;
        Unit unit = Vars.headless || Vars.player == null ? null : Vars.player.unit();
        if (queued && unit == null) return null;
        Integer builderId = unit == null ? null : unit.id;
        if ("deconstruct".equals(type)) {
            Jval row = result.get(queued ? "queued" : "removed").asArray().first();
            return new BatchTarget(row.getInt("x", -1), row.getInt("y", -1), row.getString("block", ""),
                -1, 0, builderId, null);
        }
        int x = result.getInt("x", -1);
        int y = result.getInt("y", -1);
        String block = result.getString("block", "");
        if ("configure_block".equals(type)) {
            Building b = Vars.world.build(x, y);
            if (b == null) return null;
            // 联机配置只有本地预测，不能由同一预测给自身签发完成凭据。
            String config = result.getBool("verified", false) ? result.getString("valueApplied", "") : null;
            return new BatchTarget(x, y, block, b.team.id, b.rotation, builderId, config);
        }
        int rotation = result.getInt("rotation", 0);
        if (queued) rotation = Vars.content.block(block).planRotation(rotation);
        Team team = queued ? unit.team : resolveTeam(result.getString("team", ""));
        return new BatchTarget(x, y, block, team.id, rotation, builderId, null);
    }

    private static void reconcileBatch(BridgeDispatcher dispatcher, Batch batch) {
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        if (!batch.worldSessionId().equals(session.worldSessionId())) {
            OPERATION_TRACKER.onWorldSessionInvalidated(batch.worldSessionId());
            return;
        }
        List<BatchEvidence> evidence = new ArrayList<>(batch.items().size());
        for (BatchItem item : batch.items()) {
            try {
                evidence.add(observeBatchItem(item));
            } catch (RuntimeException unavailable) {
                // 模组的配置读取也可能抛错；不能让某一格的异常中断整批和其他批次的状态查询。
                evidence.add(BatchEvidence.UNAVAILABLE);
            }
        }
        OPERATION_TRACKER.reconcile(batch, evidence, session.tick());
    }

    /** 只读核验。施工队列与全部实物必须在同次主线程查询中同时成立。 */
    private static BatchEvidence observeBatchItem(BatchItem item) {
        BatchTarget target = item.target();
        if (target == null || Vars.world == null || Vars.state.isMenu()) return BatchEvidence.UNAVAILABLE;
        Block expected = Vars.content.block(target.block());
        if (expected == null) return BatchEvidence.UNAVAILABLE;
        if (target.builderId() != null) {
            Unit unit = Vars.player == null ? null : Vars.player.unit();
            if (unit == null || unit.dead() || unit.id != target.builderId() || unit.plans == null) {
                return BatchEvidence.UNAVAILABLE;
            }
            Rect area = expected.bounds(target.x(), target.y(), new Rect());
            Rect other = new Rect();
            for (BuildPlan plan : unit.plans) {
                // 同一位置的改向、替换、拆除和跨格覆盖都会改变验收对象。
                if ((plan.x == target.x() && plan.y == target.y())
                    || (plan.block != null && area.overlaps(plan.block.bounds(plan.x, plan.y, other)))) {
                    return plan.initialized || plan.progress > 0 ? BatchEvidence.BUILDING : BatchEvidence.QUEUED;
                }
            }
        }
        Tile tile = Vars.world.tile(target.x(), target.y());
        if (tile == null || tile.x != target.x() || tile.y != target.y()) return BatchEvidence.UNAVAILABLE;
        if ("deconstruct".equals(item.type())) {
            return tile.build == null && tile.block() == Blocks.air ? BatchEvidence.VERIFIED : BatchEvidence.WAITING;
        }
        Building b = tile.build;
        if (b == null || b.tile != tile || tile.block() != expected || b.block != expected
            || b.team == null || b.team.id != target.teamId() || b.rotation != target.rotation()) {
            return BatchEvidence.WAITING;
        }
        if ("configure_block".equals(item.type())) {
            if (target.config() == null) return BatchEvidence.WAITING;
            Object config = parseConfigValue(target.config());
            if (configurationFailure(b, config, readBlockConfig(b)) != null) return BatchEvidence.WAITING;
        }
        return BatchEvidence.VERIFIED;
    }

    private static Jval throttleFailure(String operationId, ActionThrottle.Reservation reservation) {
        Jval result = ActionThrottle.rejection(reservation);
        OPERATION_TRACKER.markFailed(
            operationId,
            JsonUtil.getString(result, "errorCode", "THROTTLED"),
            JsonUtil.getString(result, "errorMessage", "本次写入未执行。")
        );
        addOperationFields(result, operationId, OperationTracker.Status.FAILED, 0, 0, 0, 1, false);
        result.put("executed", false);
        result.put("partial", false);
        return result;
    }

    private static Jval executeBatchAction(BridgeDispatcher dispatcher, Jval action, String type, ResourceBudget budget) {
        if (action == null || !action.isObject()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "每项 action 必须是对象。");
        }
        return switch (type) {
            case "place_block" -> {
                BatchPlacement placement = validateBatchPlacement(dispatcher, action, budget);
                Jval response = placeBlock(dispatcher, action);
                if (JsonUtil.getInt(response, "acceptedCount", 0) > 0) {
                    if (placement.usesResources()) budget.consume(placement.team(), placement.block());
                    budget.reservePlacement(placement.x(), placement.y());
                }
                yield response;
            }
            case "deconstruct" -> {
                Jval deconstruct = singleTileDeconstruction(action);
                ensureInGame();
                int x = JsonUtil.getInt(deconstruct, "x", 0);
                int y = JsonUtil.getInt(deconstruct, "y", 0);
                Tile tile = Vars.world.tile(x, y);
                if (tile == null) {
                    throw new BridgeDispatcher.BridgeException("OUT_OF_BOUNDS", "坐标超出地图范围: (" + x + ", " + y + ")");
                }
                if (tile.build == null) {
                    throw new BridgeDispatcher.BridgeException("NO_BUILDING", "坐标 (" + x + ", " + y + ") 处没有建筑可拆除。");
                }
                if (ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode())) {
                    requireBatchBuilder(Vars.player.unit());
                }
                yield deconstructArea(dispatcher, deconstruct);
            }
            case "configure_block" -> configureBlock(dispatcher, action);
            default -> throw new BridgeDispatcher.BridgeException("UNKNOWN_ACTION_TYPE", "不支持的 batch action type: " + type);
        };
    }

    private record BatchPlacement(Block block, Team team, boolean usesResources, int x, int y) {}

    private static void requireBatchBuilder(Unit unit) {
        if (unit == null || unit.dead()) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }
        // 原生 addBuild 在 canBuild() 为假时会直接返回，不能据此登记 QUEUED。
        if (unit.plans == null || !unit.canBuild()) {
            throw new BridgeDispatcher.BridgeException("BUILD_QUEUE_UNAVAILABLE", "当前机体无法受理建造或拆除计划。");
        }
    }

    private static BatchPlacement validateBatchPlacement(BridgeDispatcher dispatcher, Jval params, ResourceBudget budget) {
        ensureInGame();
        String blockName = JsonUtil.getString(params, "block", "").trim();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int rotation = normalizeRotation(JsonUtil.getInt(params, "rotation", 0));
        boolean skipValidation = JsonUtil.getBool(params, "skipValidation", false);
        boolean godMode = dispatcher.isGodMode();
        if (skipValidation && !godMode) {
            throw new BridgeDispatcher.BridgeException("GOD_MODE_REQUIRED", "skipValidation 仅在 godMode 开启后可用。");
        }
        Block block = requireBlock(blockName);
        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(godMode);
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient) requireBatchBuilder(playerUnit);
        Team team = remoteClient ? playerUnit.team() : resolveTeam(JsonUtil.getString(params, "team", ""));
        if (remoteClient) {
            if (budget.hasPlannedPlacement(x, y)) {
                throw new BridgeDispatcher.BridgeException("ALREADY_PLANNED", "本批次已有方块计划占用该坐标。");
            }
            for (BuildPlan plan : playerUnit.plans) {
                if (plan.x == x && plan.y == y && plan.block != null) {
                    throw new BridgeDispatcher.BridgeException("ALREADY_PLANNED", "前台建造队列已有计划占用该坐标。");
                }
            }
        }
        if (!skipValidation) {
            Jval check = evaluatePlacement(block, team, x, y, rotation, godMode);
            if (!check.get("canPlace").asBool()) {
                String code = JsonUtil.getString(check, "reason", "INVALID_PLACE");
                throw new BridgeDispatcher.BridgeException(code, JsonUtil.getString(check, "message", "建造预检未通过: " + code));
            }
        } else if (Vars.world.tile(x, y) == null) {
            throw new BridgeDispatcher.BridgeException("OUT_OF_BOUNDS", "坐标超出地图范围: (" + x + ", " + y + ")");
        }

        boolean usesResources = !godMode && !Vars.state.rules.isInfiniteResources(team);
        if (usesResources && !hasBudgetFor(budget, team, block)) {
            throw new BridgeDispatcher.BridgeException(
                "INSUFFICIENT_RESOURCES",
                "按批次顺序扣减后，核心库存不足以接受方块 '" + block.name + "'。"
            );
        }
        return new BatchPlacement(block, team, usesResources, x, y);
    }

    private static Jval singleTileDeconstruction(Jval action) {
        if (!action.has("x") || !action.has("y") || action.get("x").isNull() || action.get("y").isNull()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "deconstruct action 需要 x 与 y 坐标。");
        }
        Jval params = JsonUtil.obj();
        params.put("x", JsonUtil.getInt(action, "x", 0));
        params.put("y", JsonUtil.getInt(action, "y", 0));
        params.put("width", 1);
        params.put("height", 1);
        String team = JsonUtil.getString(action, "team", "");
        if (!team.isBlank()) params.put("team", team);
        return params;
    }

    private static Jval failedOperationResult(
        BridgeDispatcher.SessionSnapshot session,
        String actionType,
        Jval params,
        String errorCode,
        String errorMessage
    ) {
        String type = actionType == null || actionType.isBlank() ? "batch_action" : actionType;
        Integer x = optionalInteger(params, "x");
        Integer y = optionalInteger(params, "y");
        if (x == null || y == null) {
            x = null;
            y = null;
        }
        String block = optionalString(params, "block");
        String operationId = OPERATION_TRACKER.recordAccepted(type, session.worldSessionId(), session.tick(),
            new OperationTracker.Target(x, y, block == null || block.isBlank() ? null : block, null));
        OPERATION_TRACKER.markFailed(operationId, errorCode, errorMessage);
        Jval result = JsonUtil.obj();
        result.put("ok", false);
        result.put("errorCode", errorCode);
        result.put("errorMessage", errorMessage);
        addOperationFields(result, operationId, OperationTracker.Status.FAILED, 0, 0, 0, 1, false);
        return result;
    }

    private static String actionType(Jval action) {
        if (action == null || !action.isObject()) return "";
        try {
            return JsonUtil.getString(action, "type", "").trim().toLowerCase(Locale.ROOT);
        } catch (RuntimeException e) {
            return "";
        }
    }

    private static Integer optionalInteger(Jval params, String key) {
        if (params == null || !params.isObject() || !params.has(key)) return null;
        try {
            return JsonUtil.getInt(params, key, 0);
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static String optionalString(Jval params, String key) {
        if (params == null || !params.isObject() || !params.has(key)) return null;
        try {
            return JsonUtil.getString(params, key, "");
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static Jval failedActionResult(String operationId, String errorCode, String errorMessage, int acceptedCount) {
        Jval result = trackedFailureResponse(operationId, errorCode, errorMessage, acceptedCount);
        result.put("placed", false);
        result.put("queued", false);
        return result;
    }

    private static Jval trackedFailureResponse(String operationId, String errorCode, String errorMessage, int acceptedCount) {
        OPERATION_TRACKER.markFailed(operationId, errorCode, errorMessage);
        Jval result = JsonUtil.obj();
        result.put("verified", false);
        result.put("errorCode", errorCode);
        result.put("errorMessage", errorMessage);
        addOperationFields(result, operationId, OperationTracker.Status.FAILED, acceptedCount, 0, 0, 1, false);
        return result;
    }

    private static String recordOperation(
        BridgeDispatcher dispatcher,
        String actionType,
        OperationTracker.Target target,
        int acceptedCount
    ) {
        BridgeDispatcher.SessionSnapshot session = dispatcher.getSessionSnapshot();
        String worldSessionId = session == null ? "unknown-session" : session.worldSessionId();
        Long tick = session == null ? null : session.tick();
        return OPERATION_TRACKER.recordAccepted(actionType, worldSessionId, tick, target, Math.max(1, acceptedCount));
    }

    private static void addOperationFields(
        Jval result,
        String operationId,
        OperationTracker.Status status,
        int acceptedCount,
        int queuedCount,
        int completedCount,
        int failedCount,
        boolean verified
    ) {
        result.put("operationId", operationId);
        result.put("status", status.name());
        result.put("acceptedCount", acceptedCount);
        result.put("queuedCount", queuedCount);
        result.put("completedCount", completedCount);
        result.put("failedCount", failedCount);
        result.put("verified", verified);
        result.put(
            "ok",
            status == OperationTracker.Status.COMPLETED
                || status == OperationTracker.Status.QUEUED
                || status == OperationTracker.Status.RUNNING
        );
    }

    private static Jval unknownOperationResponse(String operationId, String errorCode, String errorMessage, int acceptedCount) {
        OPERATION_TRACKER.markUnknown(operationId, errorCode, errorMessage);
        Jval result = JsonUtil.obj();
        result.put("errorCode", errorCode);
        result.put("errorMessage", errorMessage);
        addOperationFields(result, operationId, OperationTracker.Status.UNKNOWN, acceptedCount, 0, 0, 1, false);
        return result;
    }

    private static boolean hasBudgetFor(ResourceBudget budget, Team team, Block block) {
        Map<Item, Integer> costs = new HashMap<>();
        for (ItemStack requirement : block.requirements) {
            costs.merge(requirement.item, requirement.amount, Integer::sum);
        }
        for (Map.Entry<Item, Integer> cost : costs.entrySet()) {
            if (budget.remaining(team, cost.getKey()) < cost.getValue()) return false;
        }
        return true;
    }

    private static String placementSummary(Team team, int rotation) {
        return "team=" + team.name + ";rotation=" + rotation;
    }

    private static Team teamFromSummary(String summary) {
        if (summary == null) return null;
        for (String part : summary.split(";")) {
            String value = part.trim();
            if (!value.startsWith("team=")) continue;
            String name = value.substring("team=".length()).trim();
            for (Team team : Team.all) {
                if (team.name.equalsIgnoreCase(name)) return team;
            }
            return null;
        }
        return null;
    }

    private static Jval canPlace(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String blockName = JsonUtil.getString(params, "block", "").trim();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int rotation = normalizeRotation(JsonUtil.getInt(params, "rotation", 0));
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Block block = requireBlock(blockName);

        return evaluatePlacement(block, team, x, y, rotation, dispatcher.isGodMode());
    }

    private static Jval placeBlock(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String blockName = JsonUtil.getString(params, "block", "").trim();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int rotation = normalizeRotation(JsonUtil.getInt(params, "rotation", 0));
        boolean skipValidation = JsonUtil.getBool(params, "skipValidation", false);
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Block block = requireBlock(blockName);
        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Team effectiveTeam = remoteClient && Vars.player != null ? Vars.player.team() : team;
        String operationId = recordOperation(
            dispatcher,
            "place_block",
            new OperationTracker.Target(x, y, block.name, placementSummary(effectiveTeam, rotation)),
            1
        );

        if (skipValidation && !dispatcher.isGodMode()) {
            return failedActionResult(
                operationId,
                "GOD_MODE_REQUIRED",
                "skipValidation 仅在 godMode 开启后可用。",
                0
            );
        }

        // 前台拟真模式（无论是单机战役还是联机房间）统一走本体机甲 BuildPlan 建造队列，飞过去真实激光施工！
        if (remoteClient) {
            Unit playerUnit = Vars.player == null ? null : Vars.player.unit();
            if (playerUnit == null || playerUnit.dead()) {
                return failedActionResult(operationId, "NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。", 0);
            }
            Tile t = Vars.world.tile(x, y);
            if (t == null) {
                return failedActionResult(operationId, "OUT_OF_BOUNDS", "坐标超出地图范围: (" + x + ", " + y + ")", 0);
            }
            Jval check = evaluatePlacement(block, playerUnit.team(), x, y, rotation, false);
            if (!check.get("canPlace").asBool()) {
                String code = JsonUtil.getString(check, "reason", "INVALID_PLACE");
                String message = JsonUtil.getString(check, "message", "建造预检未通过: " + code);
                OPERATION_TRACKER.markFailed(operationId, code, message);
                check.put("errorCode", code);
                check.put("errorMessage", message);
                check.put("placed", false);
                check.put("queued", false);
                check.put("verified", false);
                addOperationFields(check, operationId, OperationTracker.Status.FAILED, 0, 0, 0, 1, false);
                return check;
            }
            ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
            if (!reservation.allowed()) return throttleFailure(operationId, reservation);
            playerUnit.addBuild(new BuildPlan(x, y, rotation, block));
            ClientPlayerHandlers.enableBuildAutopilot();
            OPERATION_TRACKER.markQueued(operationId);

            Jval queued = JsonUtil.obj();
            queued.put("placed", false);
            queued.put("queued", true);
            queued.put("verified", false);
            queued.put("clientMode", true);
            queued.put("block", block.name);
            queued.put("x", x);
            queued.put("y", y);
            queued.put("rotation", rotation);
            queued.put("team", playerUnit.team().name);
            queued.put("planQueueSize", playerUnit.plans == null ? 0 : playerUnit.plans.size);
            addOperationFields(queued, operationId, OperationTracker.Status.QUEUED, 1, 1, 0, 0, false);
            return queued;
        }

        boolean godMode = dispatcher.isGodMode();
        Tile tile = Vars.world.tile(x, y);
        if (tile == null) {
            return failedActionResult(operationId, "OUT_OF_BOUNDS", "坐标超出地图范围: (" + x + ", " + y + ")", 0);
        }

        if (!skipValidation) {
            Jval check = evaluatePlacement(block, team, x, y, rotation, godMode);
            if (!check.get("canPlace").asBool()) {
                String code = JsonUtil.getString(check, "reason", "INVALID_PLACE");
                String message = JsonUtil.getString(check, "message", "建造预检未通过: " + code);
                OPERATION_TRACKER.markFailed(operationId, code, message);
                check.put("errorCode", code);
                check.put("errorMessage", message);
                check.put("placed", false);
                check.put("queued", false);
                check.put("verified", false);
                addOperationFields(check, operationId, OperationTracker.Status.FAILED, 0, 0, 0, 1, false);
                return check;
            }
        }

        // 拟真模式下扣除核心资源
        boolean paid = false;
        if (!godMode && !Vars.state.rules.isInfiniteResources(team)) {
            CoreBlock.CoreBuild core = requireCore(team);
            if (!core.items.has(block.requirements)) {
                Jval check = evaluatePlacement(block, team, x, y, rotation, false);
                String code = JsonUtil.getString(check, "reason", "INSUFFICIENT_RESOURCES");
                String message = JsonUtil.getString(check, "message", "核心库存不足，未接受建造。");
                OPERATION_TRACKER.markFailed(operationId, code, message);
                check.put("errorCode", code);
                check.put("errorMessage", message);
                check.put("placed", false);
                check.put("queued", false);
                check.put("verified", false);
                addOperationFields(check, operationId, OperationTracker.Status.FAILED, 0, 0, 0, 1, false);
                return check;
            }
            ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
            if (!reservation.allowed()) return throttleFailure(operationId, reservation);
            core.items.remove(block.requirements);
            paid = true;
        } else {
            ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
            if (!reservation.allowed()) return throttleFailure(operationId, reservation);
        }

        // 使用 Call.constructFinish 进行联机同步建造，确保所有人类玩家客户端实时看到
        try {
            Call.constructFinish(tile, block, null, (byte) rotation, team, null);
        } catch (RuntimeException e) {
            Jval unknown = unknownOperationResponse(
                operationId,
                "PLACEMENT_OUTCOME_UNKNOWN",
                e.getMessage() == null ? "建造调用异常结束，无法确认地图是否已变化。" : e.getMessage(),
                1
            );
            unknown.put("placed", false);
            unknown.put("queued", false);
            return unknown;
        }
        boolean verified = tile.build != null && tile.build.block == block && tile.build.team == team;
        if (verified) {
            OPERATION_TRACKER.markCompleted(operationId, true);
        } else {
            OPERATION_TRACKER.markFailed(operationId, "PLACEMENT_NOT_VERIFIED", "建造调用返回后，目标 Tile 未读回匹配方块与阵营。");
        }

        Jval res = JsonUtil.obj();
        res.put("placed", verified);
        res.put("queued", false);
        res.put("verified", verified);
        res.put("block", block.name);
        res.put("x", x);
        res.put("y", y);
        res.put("rotation", rotation);
        res.put("team", team.name);
        res.put("paidFromCore", paid);
        res.put("godMode", godMode);
        if (block instanceof Drill d && tile.drop() != null) {
            res.put("expectedOre", tile.drop().name);
            res.put("canMineOre", d.canMine(tile));
        }
        addOperationFields(
            res,
            operationId,
            verified ? OperationTracker.Status.COMPLETED : OperationTracker.Status.FAILED,
            1,
            0,
            verified ? 1 : 0,
            verified ? 0 : 1,
            verified
        );
        if (!verified) {
            res.put("errorCode", "PLACEMENT_NOT_VERIFIED");
            res.put("errorMessage", "建造调用返回后，目标 Tile 未读回匹配方块与阵营。");
        }
        return res;
    }

    private static Jval placeLine(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String blockName = JsonUtil.getString(params, "block", "").trim();
        int x1 = JsonUtil.getInt(params, "x1", -1);
        int y1 = JsonUtil.getInt(params, "y1", -1);
        int x2 = JsonUtil.getInt(params, "x2", -1);
        int y2 = JsonUtil.getInt(params, "y2", -1);
        String order = JsonUtil.getString(params, "order", "xy").toLowerCase(Locale.ROOT);
        int explicitRot = params.has("rotation") ? normalizeRotation(JsonUtil.getInt(params, "rotation", 0)) : -1;
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Block block = requireBlock(blockName);

        List<int[]> points = buildManhattanPath(x1, y1, x2, y2, order);
        if (points.size() > MAX_LINE_LENGTH) {
            throw new BridgeDispatcher.BridgeException(
                "LINE_TOO_LONG",
                "单次 place_line 最多 " + MAX_LINE_LENGTH + " 格，当前路径长度: " + points.size()
            );
        }

        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient && (playerUnit == null || playerUnit.dead())) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }
        if (remoteClient) team = playerUnit.team();
        boolean godMode = dispatcher.isGodMode();
        boolean enforceBudget = !godMode && !Vars.state.rules.isInfiniteResources(team);
        boolean consume = !remoteClient && enforceBudget;
        CoreBlock.CoreBuild core = consume ? requireCore(team) : null;
        String operationId = recordOperation(
            dispatcher,
            "place_line",
            new OperationTracker.Target(x1, y1, block.name, "team=" + team.name + ";order=" + order),
            1
        );

        int placedCount = 0;
        int acceptedCount = 0;
        int queuedCount = 0;
        boolean outcomeUnknown = false;
        String throttleErrorCode = null;
        long throttleRetryAfterMs = 0;
        Jval skipped = JsonUtil.arr();
        Jval queued = JsonUtil.arr();
        int lastAutoRot = 0;
        ResourceBudget budget = new ResourceBudget();

        for (int i = 0; i < points.size(); i++) {
            int cx = points.get(i)[0];
            int cy = points.get(i)[1];
            int rot = explicitRot;
            if (rot < 0) {
                if (i + 1 < points.size()) {
                    lastAutoRot = directionBetween(cx, cy, points.get(i + 1)[0], points.get(i + 1)[1]);
                }
                rot = lastAutoRot;
            }

            Tile tile = Vars.world.tile(cx, cy);
            if (tile == null) {
                recordLineFailure(skipped, cx, cy, "OUT_OF_BOUNDS");
                continue;
            }
            Jval check = evaluatePlacement(block, team, cx, cy, rot, godMode);
            if (!check.get("canPlace").asBool()) {
                String reason = JsonUtil.getString(check, "reason", "INVALID_PLACE");
                recordLineFailure(skipped, cx, cy, reason);
                if ("INSUFFICIENT_RESOURCES".equals(reason)) break;
                continue;
            }
            if (enforceBudget && !hasBudgetFor(budget, team, block)) {
                recordLineFailure(skipped, cx, cy, "INSUFFICIENT_RESOURCES");
                break;
            }
            ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
            if (!reservation.allowed()) {
                Jval rejection = ActionThrottle.rejection(reservation);
                throttleErrorCode = JsonUtil.getString(rejection, "errorCode", "THROTTLED");
                throttleRetryAfterMs = reservation.retryAfterMs();
                recordLineFailure(skipped, cx, cy, throttleErrorCode);
                break;
            }
            if (remoteClient) {
                playerUnit.addBuild(new BuildPlan(cx, cy, rot, block));
                acceptedCount++;
                queuedCount++;
                budget.consume(team, block);
                Jval row = JsonUtil.obj();
                row.put("block", block.name);
                row.put("x", cx);
                row.put("y", cy);
                row.put("rotation", rot);
                row.put("queued", true);
                queued.add(row);
                continue;
            }
            if (consume) {
                core.items.remove(block.requirements);
            }
            acceptedCount++;
            budget.consume(team, block);
            try {
                Call.constructFinish(tile, block, null, (byte) rot, team, null);
            } catch (RuntimeException e) {
                recordLineFailure(skipped, cx, cy, "PLACEMENT_EXECUTION_FAILED");
                outcomeUnknown = true;
                break;
            }
            Tile completedTile = Vars.world.tile(cx, cy);
            if (completedTile != null && completedTile.build != null
                && completedTile.build.block == block && completedTile.build.team == team) {
                placedCount++;
            } else {
                recordLineFailure(skipped, cx, cy, "PLACEMENT_NOT_VERIFIED");
            }
        }

        int failedCount = lineFailureCount(skipped);
        int skippedCount = failedCount;

        if (remoteClient && queuedCount > 0) ClientPlayerHandlers.enableBuildAutopilot();

        OperationTracker.Status status;
        boolean verified = !remoteClient && failedCount == 0;
        if (queuedCount > 0) {
            OPERATION_TRACKER.markQueued(operationId);
            status = OperationTracker.Status.QUEUED;
        } else if (outcomeUnknown) {
            OPERATION_TRACKER.markUnknown(operationId, "PLACEMENT_OUTCOME_UNKNOWN", "建造调用异常结束，无法确认全部地图结果。");
            status = OperationTracker.Status.UNKNOWN;
        } else if (acceptedCount == 0 || failedCount > 0) {
            OPERATION_TRACKER.markFailed(operationId, "LINE_PARTIALLY_FAILED", "部分或全部路径点未能通过建造校验或读回确认。");
            status = OperationTracker.Status.FAILED;
        } else {
            OPERATION_TRACKER.markCompleted(operationId, verified);
            status = OperationTracker.Status.COMPLETED;
        }

        Jval res = JsonUtil.obj();
        res.put("block", block.name);
        res.put("totalPoints", points.size());
        res.put("placedCount", placedCount);
        res.put("acceptedCount", acceptedCount);
        res.put("queuedCount", queuedCount);
        res.put("completedCount", placedCount);
        res.put("failedCount", failedCount);
        res.put("operationId", operationId);
        res.put("status", status.name());
        res.put("verified", verified);
        res.put("ok", failedCount == 0);
        res.put("skippedCount", skippedCount);
        res.put("clientMode", remoteClient);
        res.put("order", order);
        res.put("skipped", skipped);
        res.put("queued", queued);
        if (outcomeUnknown) {
            res.put("errorCode", "PLACEMENT_OUTCOME_UNKNOWN");
            res.put("errorMessage", "建造调用异常结束，无法确认全部地图结果。");
        } else if (failedCount > 0) {
            res.put("errorCode", "LINE_PARTIALLY_FAILED");
            res.put("errorMessage", "部分路径点未通过建造校验或读回确认；详见 skipped。");
        }
        if (throttleErrorCode != null) {
            res.put("errorCode", throttleErrorCode);
            res.put("errorMessage", "操作节流已停止本次 place_line，后续路径点未提交。");
            if ("THROTTLED".equals(throttleErrorCode)) res.put("retryAfterMs", throttleRetryAfterMs);
            res.put("executed", acceptedCount > 0);
            res.put("partial", acceptedCount > 0);
        }
        return res;
    }

    private static Jval deconstructArea(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", 0);
        int y = JsonUtil.getInt(params, "y", 0);
        int width = Math.max(1, JsonUtil.getInt(params, "width", 1));
        int height = Math.max(1, JsonUtil.getInt(params, "height", 1));
        if (width * height > MAX_DECONSTRUCT_AREA) {
            throw new BridgeDispatcher.BridgeException(
                "AREA_TOO_LARGE",
                "单次拆除面积超出上限 (" + MAX_DECONSTRUCT_AREA + " 格)"
            );
        }

        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient && (playerUnit == null || playerUnit.dead())) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }
        Team team = remoteClient ? Vars.player.team() : resolveTeam(JsonUtil.getString(params, "team", ""));
        boolean godMode = !remoteClient && dispatcher.isGodMode();
        Teams.TeamData td = Vars.state.teams.get(team);
        CoreBlock.CoreBuild core = (td != null && td.hasCore()) ? td.core() : null;
        String operationId = recordOperation(
            dispatcher,
            "deconstruct_area",
            new OperationTracker.Target(x, y, null, "team=" + team.name + ";width=" + width + ";height=" + height),
            1
        );

        IntSet seenBuilds = new IntSet();
        int removedCount = 0;
        int acceptedCount = 0;
        int queuedCount = 0;
        int failedCount = 0;
        boolean outcomeUnknown = false;
        String throttleErrorCode = null;
        long throttleRetryAfterMs = 0;
        Jval removed = JsonUtil.arr();
        Jval queued = JsonUtil.arr();

        outer: for (int ty = y; ty < y + height; ty++) {
            for (int tx = x; tx < x + width; tx++) {
                Tile tile = Vars.world.tile(tx, ty);
                if (tile == null || tile.build == null) continue;
                Building b = tile.build;
                if (!seenBuilds.add(b.id)) continue;
                if (b.team != team && !godMode) {
                    failedCount++;
                    continue;
                }
                if (!godMode && !Build.validBreak(team, b.tileX(), b.tileY())) {
                    failedCount++;
                    continue;
                }

                Block oldBlock = b.block;
                int bx = b.tileX();
                int by = b.tileY();

                ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
                if (!reservation.allowed()) {
                    Jval rejection = ActionThrottle.rejection(reservation);
                    throttleErrorCode = JsonUtil.getString(rejection, "errorCode", "THROTTLED");
                    throttleRetryAfterMs = reservation.retryAfterMs();
                    failedCount++;
                    break outer;
                }

                if (remoteClient) {
                    playerUnit.addBuild(new BuildPlan(bx, by));
                    acceptedCount++;
                    queuedCount++;
                    Jval row = JsonUtil.obj();
                    row.put("block", oldBlock.name);
                    row.put("x", bx);
                    row.put("y", by);
                    row.put("queued", true);
                    queued.add(row);
                    continue;
                }

                try {
                    Call.deconstructFinish(b.tile, oldBlock, null);
                    acceptedCount++;
                } catch (RuntimeException e) {
                    failedCount++;
                    outcomeUnknown = true;
                    continue;
                }
                Tile after = Vars.world.tile(bx, by);
                if (after == null || after.build != b || after.build.block != oldBlock) {
                    removedCount++;
                    // 仅在权威端确认拆除后按原版规则返还一半建造成本。
                    if (!godMode && core != null && !Vars.state.rules.isInfiniteResources(team)) {
                        for (ItemStack req : oldBlock.requirements) {
                            int refund = Math.max(0, Math.round(req.amount * 0.5f));
                            if (refund > 0) {
                                int space = Math.max(0, core.storageCapacity - core.items.get(req.item));
                                if (space > 0) {
                                    core.items.add(req.item, Math.min(refund, space));
                                }
                            }
                        }
                    }
                    Jval row = JsonUtil.obj();
                    row.put("block", oldBlock.name);
                    row.put("x", bx);
                    row.put("y", by);
                    removed.add(row);
                } else {
                    failedCount++;
                }
            }
        }

        if (remoteClient && queuedCount > 0) ClientPlayerHandlers.enableBuildAutopilot();
        OperationTracker.Status status;
        boolean verified = !remoteClient && failedCount == 0;
        if (queuedCount > 0) {
            OPERATION_TRACKER.markQueued(operationId);
            status = OperationTracker.Status.QUEUED;
        } else if (outcomeUnknown) {
            OPERATION_TRACKER.markUnknown(operationId, "DECONSTRUCT_OUTCOME_UNKNOWN", "拆除调用异常结束，无法确认全部地图结果。");
            status = OperationTracker.Status.UNKNOWN;
        } else if (failedCount > 0) {
            OPERATION_TRACKER.markFailed(operationId, "DECONSTRUCT_PARTIALLY_FAILED", "部分拆除目标未能通过阵营/可拆除校验或读回确认。");
            status = OperationTracker.Status.FAILED;
        } else {
            OPERATION_TRACKER.markCompleted(operationId, verified);
            status = OperationTracker.Status.COMPLETED;
        }

        Jval res = JsonUtil.obj();
        res.put("removedCount", removedCount);
        res.put("acceptedCount", acceptedCount);
        res.put("queuedCount", queuedCount);
        res.put("completedCount", removedCount);
        res.put("failedCount", failedCount);
        res.put("operationId", operationId);
        res.put("status", status.name());
        res.put("verified", verified);
        res.put("ok", failedCount == 0);
        res.put("removed", removed);
        res.put("queued", queued);
        if (outcomeUnknown) {
            res.put("errorCode", "DECONSTRUCT_OUTCOME_UNKNOWN");
            res.put("errorMessage", "拆除调用异常结束，无法确认全部地图结果。");
        } else if (failedCount > 0) {
            res.put("errorCode", "DECONSTRUCT_PARTIALLY_FAILED");
            res.put("errorMessage", "部分拆除目标未能通过阵营/可拆除校验或读回确认。");
        }
        if (throttleErrorCode != null) {
            res.put("errorCode", throttleErrorCode);
            res.put("errorMessage", "操作节流已停止本次 deconstruct_area，后续目标未提交。");
            if ("THROTTLED".equals(throttleErrorCode)) res.put("retryAfterMs", throttleRetryAfterMs);
            res.put("executed", acceptedCount > 0);
            res.put("partial", acceptedCount > 0);
        }
        return res;
    }

    private static Object readBlockConfig(Building building) {
        // 未链接时不能让 config() 把 -1 解包成随建筑位置变化的伪偏移。
        if (building instanceof ItemBridge.ItemBridgeBuild bridge && bridge.link == -1) return -1;
        return building.config();
    }

    private static String configurationFailure(Building b, Object cfg, Object currentConfig) {
        if (b instanceof ItemBridge.ItemBridgeBuild bridge && cfg instanceof Integer expected) {
            // int 配置写入绝对坐标，config() 返回相对偏移。-1 只核验解绑，不声明链路可用。
            if (bridge.link == expected) {
                return expected != -1 && LogisticsInspector.validBridgeTarget(bridge) == null
                    ? "桥接坐标已写入，但未形成有效的同阵营单向链接。" : null;
            }
        } else if (java.util.Objects.equals(currentConfig, cfg)) {
            return null;
        }
        return "配置调用返回后，建筑未读回目标配置值。";
    }

    private static Jval configureBlock(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        String valueSpec = JsonUtil.getString(params, "value", "").trim();

        Tile tile = Vars.world.tile(x, y);
        if (tile == null || tile.build == null) {
            throw new BridgeDispatcher.BridgeException("NO_BUILDING", "坐标 (" + x + ", " + y + ") 处没有建筑。");
        }

        Building b = tile.build;
        Object cfg = parseConfigValue(valueSpec);
        String operationId = recordOperation(
            dispatcher,
            "configure_block",
            new OperationTracker.Target(x, y, b.block.name, "team=" + b.team.name),
            1
        );
        ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
        if (!reservation.allowed()) return throttleFailure(operationId, reservation);
        try {
            if (ClientPlayerHandlers.isRemoteClientMode()) {
                try {
                    Call.tileConfig(Vars.player, b, cfg);
                } catch (RuntimeException e) {
                    Jval unknown = unknownOperationResponse(
                        operationId,
                        "CONFIGURE_OUTCOME_UNKNOWN",
                        e.getMessage() == null ? "配置网络包异常结束，无法确认权威状态。" : e.getMessage(),
                        1
                    );
                    unknown.put("configured", false);
                    return unknown;
                }
                OPERATION_TRACKER.markRunning(operationId);
                Jval res = JsonUtil.obj();
                res.put("configured", false);
                res.put("accepted", true);
                res.put("verified", false);
                res.put("block", b.block.name);
                res.put("x", b.tileX());
                res.put("y", b.tileY());
                res.put("valueApplied", valueSpec);
                res.put("currentConfig", String.valueOf(readBlockConfig(b)));
                res.put("message", "配置网络包已发送，等待权威端读回确认。");
                addOperationFields(res, operationId, OperationTracker.Status.RUNNING, 1, 0, 0, 0, false);
                return res;
            }
            b.configureAny(cfg);
        } catch (RuntimeException e) {
            Jval unknown = unknownOperationResponse(
                operationId,
                "CONFIGURE_OUTCOME_UNKNOWN",
                e.getMessage() == null ? "配置调用异常结束，无法确认权威状态。" : e.getMessage(),
                1
            );
            unknown.put("configured", false);
            return unknown;
        }

        Object currentConfig = readBlockConfig(b);
        String failureMessage = configurationFailure(b, cfg, currentConfig);
        boolean verified = failureMessage == null;
        if (verified) {
            OPERATION_TRACKER.markCompleted(operationId, true);
        } else {
            OPERATION_TRACKER.markFailed(operationId, "CONFIGURE_NOT_VERIFIED", failureMessage);
        }
        Jval res = JsonUtil.obj();
        res.put("configured", verified);
        res.put("verified", verified);
        res.put("block", b.block.name);
        res.put("x", b.tileX());
        res.put("y", b.tileY());
        res.put("valueApplied", valueSpec);
        res.put("currentConfig", currentConfig == null ? "" : String.valueOf(currentConfig));
        addOperationFields(
            res,
            operationId,
            verified ? OperationTracker.Status.COMPLETED : OperationTracker.Status.FAILED,
            1,
            0,
            verified ? 1 : 0,
            verified ? 0 : 1,
            verified
        );
        if (!verified) {
            res.put("errorCode", "CONFIGURE_NOT_VERIFIED");
            res.put("errorMessage", failureMessage);
        }
        return res;
    }

    private static Jval writeLogic(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        String code = JsonUtil.getString(params, "code", "");

        LogicBlock.LogicBuild logicBuild = requireLogicBuild(x, y);

        // 先汇编校验指令数量与语法异常
        LAssembler asm = LAssembler.assemble(code, false);
        int instructionCount = asm.instructions == null ? 0 : asm.instructions.length;
        if (instructionCount > LExecutor.maxInstructions) {
            throw new BridgeDispatcher.BridgeException(
                "LOGIC_TOO_LONG",
                "指令数超出上限: " + instructionCount + " > " + LExecutor.maxInstructions
            );
        }

        ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
        if (!reservation.allowed()) return ActionThrottle.rejection(reservation);
        logicBuild.updateCode(code);
        logicBuild.configureAny(logicBuild.config());

        Jval res = JsonUtil.obj();
        res.put("updated", true);
        res.put("x", logicBuild.tileX());
        res.put("y", logicBuild.tileY());
        res.put("instructionCount", instructionCount);
        res.put("linkCount", logicBuild.links == null ? 0 : logicBuild.links.size);
        return res;
    }

    private static Jval readLogic(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        LogicBlock.LogicBuild logicBuild = requireLogicBuild(x, y);

        Jval linksArr = JsonUtil.arr();
        if (logicBuild.links != null) {
            for (LogicBlock.LogicLink link : logicBuild.links) {
                Jval lObj = JsonUtil.obj();
                lObj.put("name", link.name);
                lObj.put("x", link.x);
                lObj.put("y", link.y);
                lObj.put("valid", link.valid);
                linksArr.add(lObj);
            }
        }

        Jval res = JsonUtil.obj();
        res.put("x", logicBuild.tileX());
        res.put("y", logicBuild.tileY());
        res.put("block", logicBuild.block.name);
        res.put("code", logicBuild.code == null ? "" : logicBuild.code);
        res.put("links", linksArr);
        return res;
    }

    private static Jval linkLogic(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int targetX = JsonUtil.getInt(params, "targetX", -1);
        int targetY = JsonUtil.getInt(params, "targetY", -1);
        String customName = JsonUtil.getString(params, "linkName", "").trim();

        LogicBlock.LogicBuild logicBuild = requireLogicBuild(x, y);
        Tile targetTile = Vars.world.tile(targetX, targetY);
        if (targetTile == null || targetTile.build == null) {
            throw new BridgeDispatcher.BridgeException("NO_BUILDING", "目标坐标 (" + targetX + ", " + targetY + ") 处没有建筑。");
        }
        Building target = targetTile.build;
        if (!logicBuild.validLink(target)) {
            float rangeTiles = ((LogicBlock) logicBuild.block).range / Vars.tilesize;
            throw new BridgeDispatcher.BridgeException(
                "INVALID_LINK",
                "目标建筑无法链接（可能不同阵营或超出逻辑处理器范围 " + round2(rangeTiles) + " 格）。"
            );
        }

        // 避免重复链接同一建筑
        for (LogicBlock.LogicLink existing : logicBuild.links) {
            if (existing.x == target.tileX() && existing.y == target.tileY()) {
                Jval dup = JsonUtil.obj();
                dup.put("linked", true);
                dup.put("alreadyLinked", true);
                dup.put("linkName", existing.name);
                return dup;
            }
        }

        ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
        if (!reservation.allowed()) return ActionThrottle.rejection(reservation);
        String name = customName.isEmpty() ? logicBuild.findLinkName(target.block) : customName;
        logicBuild.links.add(new LogicBlock.LogicLink(target.tileX(), target.tileY(), name, true));
        logicBuild.updateLinks();
        logicBuild.configureAny(logicBuild.config());

        Jval res = JsonUtil.obj();
        res.put("linked", true);
        res.put("alreadyLinked", false);
        res.put("linkName", name);
        res.put("targetBlock", target.block.name);
        res.put("targetX", target.tileX());
        res.put("targetY", target.tileY());
        return res;
    }

    private static Jval sendChat(Jval params) {
        String message = JsonUtil.getString(params, "message", "").trim();
        if (message.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "消息内容不能为空。");
        }
        if (ClientPlayerHandlers.isRemoteClientMode()) {
            Call.sendChatMessage(message);
            String playerName = Vars.player == null ? "AI" : Vars.player.plainName();
            // 不重复写入本地记录，服务器会回显并触发 PlayerChatEvent/ChatFragment；若需要即时可见返回发送回执
            Jval res = JsonUtil.obj();
            res.put("sent", true);
            res.put("clientMode", true);
            res.put("sender", playerName);
            res.put("message", message);
            return res;
        }
        String sender = JsonUtil.getString(params, "sender", "AI").trim();
        String formatted = "[accent][" + sender + "][] " + message;
        Call.sendMessage(formatted);
        recordChat(sender, "ai", message, true, true, null);

        Jval res = JsonUtil.obj();
        res.put("sent", true);
        res.put("sender", sender);
        res.put("message", message);
        return res;
    }

    private static Jval getChatHistory(
        BridgeDispatcher dispatcher,
        Jval params,
        BridgeDispatcher.SessionContext session
    ) {
        int limit = Math.max(1, Math.min(MAX_CHAT_HISTORY, JsonUtil.getInt(params, "limit", 30)));
        boolean includeSystem = JsonUtil.getBool(params, "includeSystem", true);
        Long afterSeq = null;
        if (params != null && params.has("afterSeq")) {
            Jval value = params.get("afterSeq");
            if (!value.isNumber() || value.asDouble() < 0 || value.asDouble() > 9007199254740991d
                || value.asDouble() != Math.floor(value.asDouble())) {
                throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "afterSeq 必须是非负安全整数。");
            }
            afterSeq = value.asLong();
        }
        String capturedSession = session == null ? "" : session.worldSessionId();
        String requestedSession = JsonUtil.getString(params, "worldSessionId", capturedSession);
        List<ChatEntry> snapshot = new ArrayList<>();
        long latest;
        long oldest;
        long evicted;
        synchronized (CHAT_HISTORY) {
            if (isCurrentChatSession(dispatcher, capturedSession)) {
                for (ChatEntry entry : CHAT_HISTORY) {
                    if (capturedSession.equals(entry.worldSessionId())) snapshot.add(entry);
                }
            }
            latest = snapshot.isEmpty() ? chatSeq : snapshot.get(snapshot.size() - 1).seq();
            oldest = snapshot.isEmpty() ? latest : snapshot.get(0).seq();
            evicted = evictedChatSeq;
        }
        boolean changed = !requestedSession.equals(capturedSession) || !isCurrentChatSession(dispatcher, capturedSession);
        boolean expired = !changed && afterSeq != null && afterSeq < evicted;
        Jval arr = JsonUtil.arr();
        long next = afterSeq == null ? latest : afterSeq;
        if (!changed && !expired) {
            int start = afterSeq == null ? Math.max(0, snapshot.size() - limit) : 0;
            for (int i = start; i < snapshot.size(); i++) {
                ChatEntry e = snapshot.get(i);
                if (afterSeq != null && e.seq() <= afterSeq) continue;
                if (!includeSystem && "system".equals(e.type())) { next = e.seq(); continue; }
                if (arr.asArray().size >= limit) break;
                Jval row = JsonUtil.obj();
                row.put("timestamp", e.timestamp());
                row.put("sender", e.sender());
                row.put("type", e.type());
                row.put("message", e.message());
                row.put("seq", e.seq());
                row.put("isSelf", e.isSelf() == null ? Jval.NULL : Jval.valueOf(e.isSelf()));
                row.put("identityVerified", e.identityVerified());
                row.put("senderUuid", e.senderUuid() == null || e.senderUuid().isEmpty() ? Jval.NULL : Jval.valueOf(e.senderUuid()));
                arr.add(row);
                next = e.seq();
            }
        }
        Jval clientFeed = JsonUtil.arr();
        if (!changed && !Vars.headless && includeSystem && isCurrentChatSession(dispatcher, capturedSession)) {
            try {
                for (String line : ClientPlayerHandlers.readRecentChatFragmentLines(limit)) clientFeed.add(line);
            } catch (Throwable ignored) {}
        }
        if (!isCurrentChatSession(dispatcher, capturedSession)) {
            changed = true;
            arr = JsonUtil.arr();
            clientFeed = JsonUtil.arr();
        }
        String currentSession = dispatcher.getSessionSnapshot().worldSessionId();
        if (changed) {
            synchronized (CHAT_HISTORY) { latest = chatSeq; oldest = chatSeq; }
            next = latest;
            expired = false;
        } else if (expired) next = latest;
        Jval res = JsonUtil.obj();
        res.put("count", arr.asArray().size);
        res.put("messages", arr);
        res.put("worldSessionId", currentSession);
        res.put("nextSeq", next);
        res.put("oldestSeq", oldest);
        res.put("sessionChanged", changed);
        res.put("cursorExpired", expired);
        if (clientFeed.asArray().size > 0) res.put("chatLogLines", clientFeed);
        return res;
    }

    private static boolean isCurrentChatSession(BridgeDispatcher dispatcher, String worldSessionId) {
        return dispatcher != null
            && worldSessionId != null
            && !worldSessionId.isEmpty()
            && worldSessionId.equals(dispatcher.getSessionSnapshot().worldSessionId());
    }

    /** 按请求开始时捕获的会话身份等待 tick，切图后立即结束旧等待。 */
    private static Jval waitTicks(
        BridgeDispatcher dispatcher,
        Jval params,
        BridgeDispatcher.SessionContext session
    ) throws Exception {
        int ticks = Math.max(1, Math.min(MAX_WAIT_TICKS, JsonUtil.getInt(params, "ticks", 60)));

        // 在主线程读取起始状态并检查是否暂停
        CompletableFuture<double[]> startFut = new CompletableFuture<>();
        Core.app.post(() -> {
            if (!dispatcher.isSessionCurrent(session)) {
                startFut.completeExceptionally(new BridgeDispatcher.BridgeException(
                    "WORLD_SESSION_CHANGED",
                    "wait_ticks 开始前世界会话已切换"
                ));
                return;
            }
            if (Vars.state == null || Vars.state.isMenu()) {
                startFut.completeExceptionally(new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中。"));
                return;
            }
            if (Vars.state.isPaused()) {
                startFut.completeExceptionally(new BridgeDispatcher.BridgeException("GAME_PAUSED", "游戏当前处于暂停状态，无法推进 ticks。"));
                return;
            }
            startFut.complete(new double[]{Vars.state.tick});
        });
        double startTick = awaitWaitSnapshot(startFut)[0];
        double targetTick = startTick + ticks;
        long deadlineMs = System.currentTimeMillis() + (long) (ticks * 25.0) + 5000L;

        while (System.currentTimeMillis() < deadlineMs) {
            if (!dispatcher.isSessionCurrent(session)) {
                throw new BridgeDispatcher.BridgeException("WORLD_SESSION_CHANGED", "wait_ticks 等待期间世界会话已切换");
            }
            Thread.sleep(100);
            CompletableFuture<double[]> pollFut = new CompletableFuture<>();
            Core.app.post(() -> {
                if (!dispatcher.isSessionCurrent(session)) {
                    pollFut.completeExceptionally(new BridgeDispatcher.BridgeException(
                        "WORLD_SESSION_CHANGED",
                        "wait_ticks 轮询期间世界会话已切换"
                    ));
                    return;
                }
                if (Vars.state == null) {
                    pollFut.complete(new double[]{-1, 0, 0, 0, 0});
                } else if (Vars.state.isMenu() || Vars.state.isPaused()) {
                    pollFut.complete(new double[]{-1, Vars.state.tick, Vars.state.wave, Vars.state.wavetime, Vars.state.enemies});
                } else {
                    pollFut.complete(new double[]{1, Vars.state.tick, Vars.state.wave, Vars.state.wavetime, Vars.state.enemies});
                }
            });
            double[] snap = awaitWaitSnapshot(pollFut);
            if (!dispatcher.isSessionCurrent(session)) {
                throw new BridgeDispatcher.BridgeException("WORLD_SESSION_CHANGED", "wait_ticks 读取状态后世界会话已切换");
            }
            if (snap[0] < 0 || snap[1] >= targetTick) {
                Jval res = JsonUtil.obj();
                res.put("waitedTicks", round2((float) (snap[1] - startTick)));
                res.put("targetTicks", ticks);
                res.put("interrupted", snap[0] < 0);
                res.put("wave", (int) snap[2]);
                res.put("waveTimeSeconds", round2((float) (snap[3] / 60.0)));
                res.put("enemies", (int) snap[4]);
                return res;
            }
        }
        throw new BridgeDispatcher.BridgeException("WAIT_TIMEOUT", "等待 ticks 超时");
    }

    /** 解包主线程轮询异常，保留 WORLD_SESSION_CHANGED 等明确业务错误码。 */
    private static double[] awaitWaitSnapshot(CompletableFuture<double[]> future) throws Exception {
        try {
            return future.get(5, TimeUnit.SECONDS);
        } catch (java.util.concurrent.ExecutionException ee) {
            Throwable cause = ee.getCause();
            if (cause instanceof Exception ex) {
                throw ex;
            }
            throw new RuntimeException(cause);
        }
    }

    private static Jval godSpawnUnit(Jval params) {
        ensureInGame();
        String unitName = JsonUtil.getString(params, "unitType", "").trim();
        int count = Math.max(1, Math.min(30, JsonUtil.getInt(params, "count", 1)));
        int x = JsonUtil.getInt(params, "x", Vars.world.width() / 2);
        int y = JsonUtil.getInt(params, "y", Vars.world.height() / 2);
        Team team = resolveTeam(JsonUtil.getString(params, "team", Vars.state.rules.defaultTeam.name));

        UnitType type = Vars.content.unit(unitName);
        if (type == null) {
            throw new BridgeDispatcher.BridgeException("UNIT_NOT_FOUND", "未知单位类型: " + unitName);
        }

        Jval ids = JsonUtil.arr();
        for (int i = 0; i < count; i++) {
            float wx = (x + (i % 5) * 0.5f) * Vars.tilesize;
            float wy = (y + (i / 5) * 0.5f) * Vars.tilesize;
            Unit u = type.spawn(team, wx, wy);
            ids.add(u.id);
        }

        Jval res = JsonUtil.obj();
        res.put("spawned", count);
        res.put("unitType", type.name);
        res.put("team", team.name);
        res.put("x", x);
        res.put("y", y);
        res.put("ids", ids);
        return res;
    }

    private static Jval godSetItems(Jval params) {
        ensureInGame();
        String itemName = JsonUtil.getString(params, "item", "").trim();
        int amount = Math.max(0, JsonUtil.getInt(params, "amount", 0));
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Item item = Vars.content.item(itemName);
        if (item == null) {
            throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知物品: " + itemName);
        }
        CoreBlock.CoreBuild core = requireCore(team);
        core.items.set(item, Math.min(amount, core.storageCapacity));

        Jval res = JsonUtil.obj();
        res.put("team", team.name);
        res.put("item", item.name);
        res.put("amount", core.items.get(item));
        res.put("storageCapacity", core.storageCapacity);
        return res;
    }

    private static Jval evaluatePlacement(Block block, Team team, int x, int y, int rotation, boolean godMode) {
        Jval res = JsonUtil.obj();
        res.put("block", block.name);
        res.put("x", x);
        res.put("y", y);
        res.put("rotation", rotation);
        res.put("team", team.name);

        Tile tile = Vars.world.tile(x, y);
        if (tile == null) {
            res.put("canPlace", false);
            res.put("reason", "OUT_OF_BOUNDS");
            return res;
        }
        if (Vars.state.rules.isBanned(block) && !godMode) {
            res.put("canPlace", false);
            res.put("reason", "BLOCK_BANNED");
            return res;
        }
        // 战役拟真模式下严格检查科技树解锁状态，防止 AI 偷跑建造未解锁方块
        if (Vars.state.isCampaign() && !godMode && !block.unlockedNow()) {
            res.put("canPlace", false);
            res.put("reason", "BLOCK_LOCKED");
            res.put("message", "方块 '" + block.name + "' 尚未在科技树中研究解锁，请先调用 research_tech。");
            return res;
        }
        if (!Build.validPlace(block, team, x, y, rotation)) {
            res.put("canPlace", false);
            res.put("reason", diagnoseInvalidPlace(tile, block, team, rotation));
            return res;
        }

        // 检查拟真模式核心库存
        Jval missing = JsonUtil.arr();
        boolean hasResources = true;
        if (!godMode && !Vars.state.rules.isInfiniteResources(team)) {
            Teams.TeamData td = Vars.state.teams.get(team);
            if (td == null || !td.hasCore()) {
                res.put("canPlace", false);
                res.put("reason", "NO_CORE");
                return res;
            }
            CoreBlock.CoreBuild core = td.core();
            for (ItemStack req : block.requirements) {
                int have = core.items.get(req.item);
                if (have < req.amount) {
                    hasResources = false;
                    Jval m = JsonUtil.obj();
                    m.put("item", req.item.name);
                    m.put("required", req.amount);
                    m.put("have", have);
                    m.put("missing", req.amount - have);
                    missing.add(m);
                }
            }
        }

        res.put("canPlace", hasResources);
        res.put("hasResources", hasResources);
        if (!hasResources) {
            res.put("reason", "INSUFFICIENT_RESOURCES");
            res.put("missingItems", missing);
        } else {
            res.put("reason", "OK");
        }
        if (block instanceof Drill d && tile.drop() != null) {
            res.put("expectedOre", tile.drop().name);
            res.put("canMineOre", d.canMine(tile));
        }
        return res;
    }

    private static String diagnoseInvalidPlace(Tile tile, Block block, Team team, int rotation) {
        if (tile.solid() && tile.build == null) return "BLOCKED_BY_WALL";
        if (tile.build != null && tile.build.team != team) return "OCCUPIED_BY_ENEMY";
        if (tile.build != null && tile.build.block == block) return "ALREADY_SAME_BLOCK";
        if (tile.build != null) return "OCCUPIED_BY_BUILDING";
        if (!block.canPlaceOn(tile, team, rotation)) return "CANNOT_PLACE_ON_TERRAIN";
        return "INVALID_PLACE";
    }

    private static Object parseConfigValue(String spec) {
        if (spec.isEmpty() || "clear".equalsIgnoreCase(spec) || "null".equalsIgnoreCase(spec)) {
            return null;
        }
        if (spec.startsWith("item:")) {
            String name = spec.substring(5).trim();
            Item item = Vars.content.item(name);
            if (item == null) throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知物品: " + name);
            return item;
        }
        if (spec.startsWith("liquid:")) {
            String name = spec.substring(7).trim();
            Liquid liquid = Vars.content.liquid(name);
            if (liquid == null) throw new BridgeDispatcher.BridgeException("LIQUID_NOT_FOUND", "未知液体: " + name);
            return liquid;
        }
        if (spec.startsWith("int:")) {
            try {
                return Integer.parseInt(spec.substring(4).trim());
            } catch (NumberFormatException e) {
                throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "无法解析整数: " + spec);
            }
        }
        if (spec.startsWith("bool:")) {
            return Boolean.parseBoolean(spec.substring(5).trim());
        }
        if (spec.startsWith("str:")) {
            return spec.substring(4);
        }
        // 自动推断常见物品/液体名
        Item item = Vars.content.item(spec);
        if (item != null) return item;
        Liquid liquid = Vars.content.liquid(spec);
        if (liquid != null) return liquid;
        return spec;
    }

    private static List<int[]> buildManhattanPath(int x1, int y1, int x2, int y2, String order) {
        List<int[]> pts = new ArrayList<>();
        int cx = x1;
        int cy = y1;
        pts.add(new int[]{cx, cy});

        if ("yx".equals(order)) {
            while (cy != y2) {
                cy += Integer.compare(y2, cy);
                pts.add(new int[]{cx, cy});
            }
            while (cx != x2) {
                cx += Integer.compare(x2, cx);
                pts.add(new int[]{cx, cy});
            }
        } else {
            while (cx != x2) {
                cx += Integer.compare(x2, cx);
                pts.add(new int[]{cx, cy});
            }
            while (cy != y2) {
                cy += Integer.compare(y2, cy);
                pts.add(new int[]{cx, cy});
            }
        }
        return pts;
    }

    private static int directionBetween(int x1, int y1, int x2, int y2) {
        int dx = x2 - x1;
        int dy = y2 - y1;
        if (Math.abs(dx) >= Math.abs(dy)) {
            return dx >= 0 ? 0 : 2;
        }
        return dy >= 0 ? 1 : 3;
    }

    private static int normalizeRotation(int rot) {
        int r = rot % 4;
        return r < 0 ? r + 4 : r;
    }

    static void recordLineFailure(Jval arr, int x, int y, String reason) {
        addSkipped(arr, x, y, reason);
    }

    static int lineFailureCount(Jval skipped) {
        return skipped.asArray().size;
    }

    private static void addSkipped(Jval arr, int x, int y, String reason) {
        Jval o = JsonUtil.obj();
        o.put("x", x);
        o.put("y", y);
        o.put("reason", reason);
        arr.add(o);
    }

    private static void recordChat(String sender, String type, String message, Boolean isSelf, boolean identityVerified, String senderUuid) {
        String clean = message == null ? "" : Strings.stripColors(message);
        synchronized (CHAT_HISTORY) {
            BridgeDispatcher dispatcher = chatDispatcher;
            BridgeDispatcher.SessionSnapshot session = dispatcher == null ? null : dispatcher.getSessionSnapshot();
            String worldSessionId = session == null ? "" : session.worldSessionId();
            if (CHAT_HISTORY.size() >= MAX_CHAT_HISTORY) {
                ChatEntry removed = CHAT_HISTORY.pollFirst();
                if (removed != null && worldSessionId.equals(removed.worldSessionId())) evictedChatSeq = removed.seq();
            }
            CHAT_HISTORY.addLast(new ChatEntry(worldSessionId, ++chatSeq, Instant.now().toString(), sender, type, clean, isSelf, identityVerified, senderUuid));
        }
    }

    private static Block requireBlock(String name) {
        if (name.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少 block 参数");
        }
        Block block = Vars.content.block(name);
        if (block == null) {
            throw new BridgeDispatcher.BridgeException("BLOCK_NOT_FOUND", "未知方块: " + name);
        }
        return block;
    }

    private static LogicBlock.LogicBuild requireLogicBuild(int x, int y) {
        Tile tile = Vars.world.tile(x, y);
        if (tile == null || !(tile.build instanceof LogicBlock.LogicBuild lb)) {
            throw new BridgeDispatcher.BridgeException("NOT_LOGIC_BLOCK", "坐标 (" + x + ", " + y + ") 处不是逻辑处理器。");
        }
        return lb;
    }

    private static CoreBlock.CoreBuild requireCore(Team team) {
        Teams.TeamData td = Vars.state.teams.get(team);
        if (td == null || !td.hasCore()) {
            throw new BridgeDispatcher.BridgeException("NO_CORE", "阵营 " + team.name + " 没有核心。");
        }
        return td.core();
    }

    private static Team resolveTeam(String name) {
        if (name == null || name.isBlank()) {
            return Vars.state.rules.defaultTeam;
        }
        String lower = name.trim().toLowerCase(Locale.ROOT);
        for (Team t : Team.all) {
            if (t.name.equalsIgnoreCase(lower) || String.valueOf(t.id).equals(lower)) {
                return t;
            }
        }
        throw new BridgeDispatcher.BridgeException("INVALID_TEAM", "未知阵营: " + name);
    }

    private static void ensureInGame() {
        if (Vars.state.isMenu()) {
            throw new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中，请先调用 load_map 加载地图。");
        }
    }

    private static float round2(float v) {
        return Math.round(v * 100f) / 100f;
    }
}

package mindustrymcp;

import arc.math.geom.Point2;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.entities.units.BuildPlan;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.Unit;
import mindustry.world.Block;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.ItemBridge;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.PriorityQueue;
import java.util.Set;

/** L2 候选的内部 mutating Bridge 入口；只能从 Arc 主线程注册路径调用。 */
public final class PlanningExecutionHandlers {
    private static final int MAX_PLACEMENTS = 256;
    private static final int MAX_EDGES = 1024;

    private PlanningExecutionHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("l2_planning.queue_candidate", params -> queueCandidate(dispatcher, params));
        // 工业计划有独立的会话账本。所有观测、确认与单次下单都在同一 Arc 主线程入口串行处理。
        IndustrialExecutionLedger industrial = new IndustrialExecutionLedger(dispatcher);
        dispatcher.register("l2_planning.get_industrial_execution_snapshot", industrial::snapshot);
        dispatcher.register("l2_planning.preview_industrial", industrial::preview);
        dispatcher.register("l2_planning.confirm_industrial", p -> industrial.request(p, "confirm"));
        dispatcher.register("l2_planning.execute_industrial_segment", p -> industrial.request(p, "execute"));
        dispatcher.register("l2_planning.get_industrial_status", p -> industrial.request(p, "status"));
    }

    record CandidatePlacement(String facilityId, String blockName, int x, int y, int rotation,
                              boolean reusedExisting, String linkTargetFacilityId,
                              boolean bridgeBlock, Block block) {}

    record CandidateEdge(String fromFacilityId, String toFacilityId) {}

    record PlannedBuild(String facilityId, String blockName, Block block, int x, int y, int rotation,
                        Integer config, int throttleReservations) {}

    record QueueOutcome(String status, int plannedCount, int acceptedCount, int verifiedQueueCount,
                        boolean partial, String errorCode, Long retryAfterMs, boolean outcomeUnknown) {}

    interface PlanQueue {
        int size();
        void add(PlannedBuild plan);
        boolean contains(PlannedBuild plan);
    }

    @FunctionalInterface
    interface ReservationSource {
        ActionThrottle.Reservation reserve();
    }

    private static Jval queueCandidate(BridgeDispatcher dispatcher, Jval params) {
        // 旧 M1 的手动标定入口不能拿来提交工业预览或 V2 冻结、预留钻位。
        if (industrialPayload(params) || industrialPayload(params.get("candidate"))
            || industrialPayload(params.get("evaluation"))) {
            throw new BridgeDispatcher.BridgeException("INDUSTRIAL_CONFIRMATION_REQUIRED",
                "工业方案须经过独立预检和明确确认，预览回包不能施工。");
        }
        Jval freshnessFailure = PlanningHandlers.executionFreshnessFailure(dispatcher, params);
        if (freshnessFailure != null) {
            freshnessFailure.put("readOnly", false);
            freshnessFailure.put("modifiesWorld", false);
            freshnessFailure.put("acceptedCount", 0);
            freshnessFailure.put("queuedCount", 0);
            freshnessFailure.put("completedCount", 0);
            freshnessFailure.put("partial", false);
            return freshnessFailure;
        }

        Jval candidateJson = object(params, "candidate", true);
        Jval evaluationJson = object(params, "evaluation", false);
        String executionMode = string(params, "executionMode", "solver-driven");
        boolean solverDriven = "solver-driven".equals(executionMode);
        if (!solverDriven && !"manual-calibration".equals(executionMode)) {
            throw new BridgeDispatcher.BridgeException("INVALID_EXECUTION_MODE",
                "executionMode 必须是 solver-driven 或 manual-calibration。");
        }
        String candidateId = string(candidateJson, "candidateId", "").trim();
        if (candidateId.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "candidate.candidateId 不能为空。");
        }

        List<CandidatePlacement> placements = readPlacements(candidateJson);
        List<CandidateEdge> edges = readEdges(candidateJson);
        String admissionFailure = evaluationFailure(candidateId, params, evaluationJson, solverDriven,
            bool(params, "requireTarget", false));
        if (admissionFailure == null) admissionFailure = typedLinkFailure(placements, edges);

        Jval result = baseResult(params, executionMode);
        result.put("candidateId", candidateId);
        result.put("plannedCount", newCount(placements));
        if (admissionFailure != null) return rejected(result, admissionFailure, null);

        Unit playerUnit = Vars.player == null ? null : Vars.player.unit();
        if (playerUnit == null || playerUnit.dead()) return rejected(result, "NO_PLAYER_UNIT", null);
        if (playerUnit.plans == null) return rejected(result, "BUILD_QUEUE_UNKNOWN", null);
        Team team = playerUnit.team();

        Jval reusedFailure = validateReusedPlacements(placements, team);
        if (reusedFailure != null) {
            result.put("reusedPlacementFailure", reusedFailure);
            return rejected(result, "REUSED_PLACEMENT_MISMATCH", null);
        }
        Jval linkFailure = validateLiveBridgeLinks(placements, team);
        if (linkFailure != null) {
            result.put("bridgeLinkFailure", linkFailure);
            return rejected(result, "INVALID_BRIDGE_LINK", null);
        }

        List<BlueprintPreflight.PlacementInput> newPlacements = new ArrayList<>();
        for (CandidatePlacement placement : placements) {
            if (!placement.reusedExisting()) {
                newPlacements.add(new BlueprintPreflight.PlacementInput(
                    placement.blockName(), placement.x(), placement.y(), placement.rotation()));
            }
        }
        if (newPlacements.isEmpty()) return rejected(result, "NO_NEW_PLACEMENTS", null);
        BlueprintPreflight.PreflightResult preflight = BlueprintPreflight.checkPlacements(newPlacements, team, false);
        result.put("preflight", preflight.toJson());
        String preflightFailure = preflightFailure(preflight.allPlacementsValid(), preflight.materialsSufficient());
        if (preflightFailure != null) return rejected(result, preflightFailure, preflight.failureCodes());

        List<CandidatePlacement> ordered;
        try {
            ordered = downstreamFirst(placements, edges);
        } catch (IllegalArgumentException invalidGraph) {
            result.put("graphError", invalidGraph.getMessage());
            return rejected(result, "INVALID_CANDIDATE_GRAPH", null);
        }
        List<PlannedBuild> planned = toBuildPlans(ordered);
        if (planned.isEmpty()) return rejected(result, "NO_NEW_PLACEMENTS", null);
        PlanQueue queue = unitQueue(playerUnit);
        QueueOutcome outcome = enqueuePlans(planned, null, queue, ActionThrottle.global()::reserve);
        addQueueOutcome(result, outcome);
        if (outcome.acceptedCount() > 0) ClientPlayerHandlers.enableBuildAutopilot();
        return result;
    }

    private static boolean industrialPayload(Jval value) {
        if (value == null || !value.isObject()) return false;
        Jval version = value.get("schemaVersion"), id = value.get("candidateId"), ready = value.get("executable");
        return version != null && version.isNumber() && version.asDouble() == 2
            || value.has("freezeRef") || value.has("previewOnly") || value.has("reservedDrills") || value.has("conditional")
            || value.has("reservedDrillSites") || value.has("executionFacts") || value.has("confirmationDigest")
            || value.has("planJson") || ready != null && (!ready.isBoolean() || !ready.asBool())
            || id != null && id.isString() && id.asString().strip().startsWith("industrial-");
    }

    private static List<CandidatePlacement> readPlacements(Jval candidate) {
        Jval raw = array(candidate, "placements", true);
        if (raw.asArray().size == 0 || raw.asArray().size > MAX_PLACEMENTS) {
            throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "candidate.placements 必须是 1..256 项。");
        }
        List<CandidatePlacement> placements = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (Jval row : raw.asArray()) {
            if (row == null || !row.isObject()) {
                throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "candidate.placements 每项必须是对象。");
            }
            String facilityId = string(row, "facilityId", "").trim();
            String blockName = string(row, "blockId", "").trim();
            Jval position = object(row, "position", true);
            if (facilityId.isEmpty() || blockName.isEmpty() || !ids.add(facilityId)) {
                throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "facilityId 与 blockId 必须有效且 facilityId 不可重复。");
            }
            int x = integer(position, "x");
            int y = integer(position, "y");
            int rotation = integer(row, "rotation");
            if (rotation < 0 || rotation > 3) {
                throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "placement.rotation 必须为 0..3。");
            }
            boolean reusedExisting = bool(row, "reusedExisting", false);
            String linkTarget = optionalString(row, "linkTargetFacilityId");
            Block block = Vars.content.block(blockName);
            placements.add(new CandidatePlacement(facilityId, blockName, x, y, rotation,
                reusedExisting, linkTarget, block instanceof ItemBridge, block));
        }
        return List.copyOf(placements);
    }

    private static List<CandidateEdge> readEdges(Jval candidate) {
        Jval raw = array(candidate, "edges", true);
        if (raw.asArray().size > MAX_EDGES) {
            throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "candidate.edges 不得超过 1024 项。");
        }
        List<CandidateEdge> edges = new ArrayList<>();
        for (Jval row : raw.asArray()) {
            if (row == null || !row.isObject()) {
                throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "candidate.edges 每项必须是对象。");
            }
            String from = string(row, "fromFacilityId", "").trim();
            String to = string(row, "toFacilityId", "").trim();
            if (from.isEmpty() || to.isEmpty() || from.equals(to)) {
                throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE_GRAPH", "每条 edge 必须包含不同的 fromFacilityId 与 toFacilityId。");
            }
            edges.add(new CandidateEdge(from, to));
        }
        return List.copyOf(edges);
    }

    static String evaluationFailure(String candidateId, Jval params, Jval evaluation,
                                    boolean solverDriven, boolean requireTarget) {
        if (!solverDriven) return null;
        if (evaluation == null || evaluation.isNull()) return "EVALUATION_REQUIRED";
        String evaluatedId = string(evaluation, "candidateId", "");
        if (!candidateId.equals(evaluatedId)) return "EVALUATION_CANDIDATE_MISMATCH";
        Jval evaluatedSnapshot = object(evaluation, "snapshotRef", false);
        Jval requestedSnapshot = object(params, "snapshotRef", true);
        if (!"CURRENT".equals(string(requestedSnapshot, "status", ""))) return "SNAPSHOT_EXPIRED";
        if (evaluatedSnapshot == null || !sameSnapshotRef(requestedSnapshot, evaluatedSnapshot)) {
            return "EVALUATION_SNAPSHOT_MISMATCH";
        }
        Jval feasibility = object(evaluation, "feasibility", false);
        if (feasibility == null || !"valid".equals(string(feasibility, "status", ""))) {
            return "CANDIDATE_NOT_FEASIBLE";
        }
        Jval topology = object(evaluation, "flowTopology", false);
        Jval support = topology == null ? null : object(topology, "support", false);
        String supportStatus = support == null ? "" : string(support, "status", "");
        if (hasReasonCode(evaluation, "CAPACITY_UNKNOWN")
            || support != null && "CAPACITY_UNKNOWN".equals(string(support, "reasonCode", ""))) return "CAPACITY_UNKNOWN";
        if ("unknown".equals(supportStatus) || supportStatus.isEmpty()) return "CAPACITY_UNKNOWN";
        if (!"supported".equals(supportStatus)) return "UNSUPPORTED_FLOW_TOPOLOGY";
        if (requireTarget) {
            Jval target = object(evaluation, "target", false);
            if (target == null || !"met".equals(string(target, "status", ""))) return "TARGET_NOT_MET";
        }
        return null;
    }

    private static boolean hasReasonCode(Jval evaluation, String code) {
        Jval reasons = array(evaluation, "unknownReasons", false);
        if (reasons == null) return false;
        for (Jval reason : reasons.asArray()) {
            if (reason != null && reason.isObject() && code.equals(string(reason, "code", ""))) return true;
        }
        return false;
    }

    static String preflightFailure(boolean allPlacementsValid, boolean materialsSufficient) {
        if (!allPlacementsValid) return "INVALID_PLACEMENT";
        if (!materialsSufficient) return "INSUFFICIENT_RESOURCES";
        return null;
    }

    private static boolean sameSnapshotRef(Jval requested, Jval evaluated) {
        String[] fields = {"schemaVersion", "snapshotId", "status", "sampledTick", "rulesFingerprint",
            "mapFingerprint", "contentDataDigest", "gameVersion"};
        for (String field : fields) {
            if (!Objects.equals(scalar(requested, field), scalar(evaluated, field))) return false;
        }
        Jval requestedSource = object(requested, "source", false);
        Jval evaluatedSource = object(evaluated, "source", false);
        if (requestedSource == null || evaluatedSource == null) return false;
        return Objects.equals(string(requestedSource, "kind", ""), string(evaluatedSource, "kind", ""))
            && Objects.equals(string(requestedSource, "bridgeInstanceId", ""), string(evaluatedSource, "bridgeInstanceId", ""))
            && Objects.equals(string(requestedSource, "worldSessionId", ""), string(evaluatedSource, "worldSessionId", ""));
    }

    static String typedLinkFailure(List<CandidatePlacement> placements, List<CandidateEdge> edges) {
        Map<String, CandidatePlacement> byId = new HashMap<>();
        for (CandidatePlacement placement : placements) byId.put(placement.facilityId(), placement);
        Set<String> directedEdges = new HashSet<>();
        for (CandidateEdge edge : edges) directedEdges.add(edge.fromFacilityId() + "\u0000" + edge.toFacilityId());
        Set<String> linkedReceivers = new HashSet<>();
        for (CandidatePlacement source : placements) {
            String targetId = source.linkTargetFacilityId();
            if (targetId == null) continue;
            CandidatePlacement receiver = byId.get(targetId);
            if (receiver == null || source.facilityId().equals(targetId)
                || !source.bridgeBlock() || !receiver.bridgeBlock()
                || !source.blockName().equals(receiver.blockName())
                || !directedEdges.contains(source.facilityId() + "\u0000" + targetId)
                || !linkedReceivers.add(targetId)) {
                return "INVALID_BRIDGE_LINK";
            }
        }
        return null;
    }

    private static Jval validateReusedPlacements(List<CandidatePlacement> placements, Team team) {
        for (CandidatePlacement placement : placements) {
            if (!placement.reusedExisting()) continue;
            Tile tile = Vars.world.tile(placement.x(), placement.y());
            Building building = tile == null ? null : tile.build;
            if (building == null || building.block != placement.block() || building.team != team
                || building.tileX() != placement.x() || building.tileY() != placement.y()
                || (building.rotation & 3) != (placement.rotation() & 3)) {
                Jval failure = JsonUtil.obj();
                failure.put("facilityId", placement.facilityId());
                failure.put("blockId", placement.blockName());
                failure.put("x", placement.x());
                failure.put("y", placement.y());
                failure.put("reasonCode", "REUSED_PLACEMENT_MISMATCH");
                return failure;
            }
        }
        return null;
    }

    private static Jval validateLiveBridgeLinks(List<CandidatePlacement> placements, Team team) {
        Map<String, CandidatePlacement> byId = new HashMap<>();
        for (CandidatePlacement placement : placements) byId.put(placement.facilityId(), placement);
        for (CandidatePlacement source : placements) {
            if (source.linkTargetFacilityId() == null) continue;
            CandidatePlacement receiver = byId.get(source.linkTargetFacilityId());
            ItemBridge bridge = source.block() instanceof ItemBridge itemBridge ? itemBridge : null;
            if (receiver == null || bridge == null || receiver.block() != bridge
                || !bridge.positionsValid(source.x(), source.y(), receiver.x(), receiver.y())) {
                return linkFailure(source, receiver, "BRIDGE_GEOMETRY_INVALID");
            }
            if (source.reusedExisting()) {
                Tile sourceTile = Vars.world.tile(source.x(), source.y());
                Tile receiverTile = Vars.world.tile(receiver.x(), receiver.y());
                int expected = Point2.pack(receiver.x(), receiver.y());
                if (sourceTile == null || receiverTile == null
                    || !(sourceTile.build instanceof ItemBridge.ItemBridgeBuild bridgeBuild)
                    || bridgeBuild.link != expected || receiverTile.build == null
                    || receiverTile.build.block != bridge || receiverTile.build.team != team
                    || !bridge.linkValid(sourceTile, receiverTile)) {
                    return linkFailure(source, receiver, "EXISTING_BRIDGE_LINK_MISMATCH");
                }
            }
        }
        return null;
    }

    private static Jval linkFailure(CandidatePlacement source, CandidatePlacement receiver, String reason) {
        Jval failure = JsonUtil.obj();
        failure.put("sourceFacilityId", source == null ? Jval.NULL : Jval.valueOf(source.facilityId()));
        failure.put("receiverFacilityId", receiver == null ? Jval.NULL : Jval.valueOf(receiver.facilityId()));
        failure.put("reasonCode", reason);
        return failure;
    }

    static List<CandidatePlacement> downstreamFirst(List<CandidatePlacement> placements, List<CandidateEdge> edges) {
        Map<String, CandidatePlacement> byId = new LinkedHashMap<>();
        Map<String, Set<String>> predecessors = new HashMap<>();
        Map<String, Integer> outgoing = new HashMap<>();
        for (CandidatePlacement placement : placements) {
            if (byId.put(placement.facilityId(), placement) != null) {
                throw new IllegalArgumentException("duplicate facilityId: " + placement.facilityId());
            }
            predecessors.put(placement.facilityId(), new LinkedHashSet<>());
            outgoing.put(placement.facilityId(), 0);
        }
        for (CandidateEdge edge : edges) {
            if (!byId.containsKey(edge.fromFacilityId()) || !byId.containsKey(edge.toFacilityId())) continue;
            if (predecessors.get(edge.toFacilityId()).add(edge.fromFacilityId())) {
                outgoing.put(edge.fromFacilityId(), outgoing.get(edge.fromFacilityId()) + 1);
            }
        }
        PriorityQueue<String> ready = new PriorityQueue<>();
        outgoing.forEach((id, count) -> { if (count == 0) ready.add(id); });
        List<CandidatePlacement> ordered = new ArrayList<>(placements.size());
        while (!ready.isEmpty()) {
            String id = ready.remove();
            ordered.add(byId.get(id));
            for (String predecessor : predecessors.get(id)) {
                int remaining = outgoing.get(predecessor) - 1;
                outgoing.put(predecessor, remaining);
                if (remaining == 0) ready.add(predecessor);
            }
        }
        if (ordered.size() != placements.size()) throw new IllegalArgumentException("candidate edge cycle");
        return List.copyOf(ordered);
    }

    static List<PlannedBuild> toBuildPlans(List<CandidatePlacement> ordered) {
        List<PlannedBuild> planned = new ArrayList<>();
        Map<String, CandidatePlacement> byId = new HashMap<>();
        for (CandidatePlacement placement : ordered) byId.put(placement.facilityId(), placement);
        for (CandidatePlacement placement : ordered) {
            if (placement.reusedExisting()) continue;
            Integer config = null;
            int reservations = 1;
            if (placement.linkTargetFacilityId() != null) {
                CandidatePlacement receiver = byId.get(placement.linkTargetFacilityId());
                config = Point2.pack(receiver.x(), receiver.y());
                // 发送端 BuildPlan 同时携带 typed link 配置，按端点与配置三令牌口径预留。
                reservations = 2;
            }
            planned.add(new PlannedBuild(placement.facilityId(), placement.blockName(), placement.block(),
                placement.x(), placement.y(), placement.rotation(), config, reservations));
        }
        return List.copyOf(planned);
    }

    static QueueOutcome enqueuePlans(List<PlannedBuild> plans, String admissionFailure,
                                     PlanQueue queue, ReservationSource reservations) {
        int plannedCount = plans == null ? 0 : plans.size();
        if (admissionFailure != null) return new QueueOutcome("FAILED", plannedCount, 0, 0,
            false, admissionFailure, null, false);
        if (plans == null || plans.isEmpty()) return new QueueOutcome("FAILED", 0, 0, 0,
            false, "NO_NEW_PLACEMENTS", null, false);
        if (queue == null || reservations == null) return new QueueOutcome("UNKNOWN", plannedCount, 0, 0,
            false, "BUILD_QUEUE_UNKNOWN", null, true);
        int initialSize;
        try {
            initialSize = queue.size();
        } catch (RuntimeException failure) {
            return new QueueOutcome("UNKNOWN", plannedCount, 0, 0, false,
                "BUILD_QUEUE_UNKNOWN", null, true);
        }
        if (initialSize < 0) return new QueueOutcome("UNKNOWN", plannedCount, 0, 0,
            false, "BUILD_QUEUE_UNKNOWN", null, true);
        if (initialSize != 0) return new QueueOutcome("FAILED", plannedCount, 0, 0,
            false, "PREEXISTING_BUILD_QUEUE", null, false);

        int acceptedCount = 0;
        for (PlannedBuild plan : plans) {
            for (int i = 0; i < plan.throttleReservations(); i++) {
                ActionThrottle.Reservation reservation;
                try {
                    reservation = reservations.reserve();
                } catch (RuntimeException failure) {
                    return unknownQueueOutcome(plans, queue, "THROTTLE_RESERVATION_FAILED");
                }
                if (reservation == null) return unknownQueueOutcome(plans, queue, "THROTTLE_RESERVATION_UNKNOWN");
                if (!reservation.allowed()) {
                    boolean partial = acceptedCount > 0;
                    Long retry = reservation.decision() == ActionThrottle.Decision.THROTTLED
                        ? reservation.retryAfterMs() : null;
                    String code = reservation.decision() == ActionThrottle.Decision.CONFIG_INVALID
                        ? "THROTTLE_CONFIG_INVALID" : "THROTTLED";
                    return new QueueOutcome(partial ? "PARTIAL" : "FAILED", plans.size(), acceptedCount, acceptedCount,
                        partial, code, retry, false);
                }
            }
            try {
                queue.add(plan);
            } catch (RuntimeException failure) {
                return unknownQueueOutcome(plans, queue, "BUILD_QUEUE_WRITE_UNKNOWN");
            }
            try {
                if (!queue.contains(plan)) return unknownQueueOutcome(plans, queue, "BUILD_QUEUE_READBACK_MISMATCH");
            } catch (RuntimeException failure) {
                return unknownQueueOutcome(plans, queue, "BUILD_QUEUE_READBACK_UNKNOWN");
            }
            acceptedCount++;
        }
        int verified = countQueued(plans, queue);
        int finalSize;
        try {
            finalSize = queue.size();
        } catch (RuntimeException failure) {
            return new QueueOutcome("UNKNOWN", plans.size(), verified, verified,
                verified > 0 && verified < plans.size(), "BUILD_QUEUE_READBACK_UNKNOWN", null, true);
        }
        if (verified != plans.size() || finalSize != plans.size()) {
            return new QueueOutcome("UNKNOWN", plans.size(), verified, verified,
                verified > 0 && verified < plans.size(), "BUILD_QUEUE_READBACK_MISMATCH", null, true);
        }
        return new QueueOutcome("QUEUED", plans.size(), verified, verified, false, null, null, false);
    }

    private static QueueOutcome unknownQueueOutcome(List<PlannedBuild> plans, PlanQueue queue, String code) {
        int accepted = countQueued(plans, queue);
        return new QueueOutcome("UNKNOWN", plans.size(), accepted, accepted,
            accepted > 0 && accepted < plans.size(), code, null, true);
    }

    private static int countQueued(List<PlannedBuild> plans, PlanQueue queue) {
        if (queue == null) return 0;
        int count = 0;
        try {
            for (PlannedBuild plan : plans) if (queue.contains(plan)) count++;
        } catch (RuntimeException ignored) {
            return count;
        }
        return count;
    }

    private static PlanQueue unitQueue(Unit unit) {
        if (unit == null || unit.plans == null) return null;
        return new PlanQueue() {
            @Override
            public int size() {
                return unit.plans == null ? -1 : unit.plans.size;
            }

            @Override
            public void add(PlannedBuild planned) {
                unit.addBuild(new BuildPlan(planned.x(), planned.y(), planned.rotation(),
                    planned.block(), planned.config()));
            }

            @Override
            public boolean contains(PlannedBuild planned) {
                if (unit.plans == null) return false;
                for (BuildPlan plan : unit.plans) {
                    if (!plan.breaking && plan.x == planned.x() && plan.y == planned.y()
                        && plan.block == planned.block()
                        && (plan.rotation & 3) == (plan.block.planRotation(planned.rotation()) & 3)
                        && Objects.equals(plan.config, planned.config())) return true;
                }
                return false;
            }
        };
    }

    private static void addQueueOutcome(Jval result, QueueOutcome outcome) {
        result.put("status", outcome.status());
        result.put("plannedCount", outcome.plannedCount());
        result.put("acceptedCount", outcome.acceptedCount());
        result.put("queuedCount", outcome.acceptedCount());
        result.put("completedCount", 0);
        result.put("verifiedQueueCount", outcome.verifiedQueueCount());
        result.put("verified", "QUEUED".equals(outcome.status())
            && outcome.verifiedQueueCount() == outcome.plannedCount());
        result.put("partial", outcome.partial());
        result.put("outcomeUnknown", outcome.outcomeUnknown());
        result.put("modifiesWorld", outcome.acceptedCount() > 0);
        result.put("readOnly", false);
        if (outcome.errorCode() != null) {
            result.put("errorCode", outcome.errorCode());
            result.put("reasonCodes", strings(List.of(outcome.errorCode())));
        } else {
            result.put("reasonCodes", JsonUtil.arr());
        }
        if (outcome.retryAfterMs() != null) result.put("retryAfterMs", outcome.retryAfterMs());
    }

    private static Jval baseResult(Jval params, String executionMode) {
        Jval result = JsonUtil.obj();
        result.put("schemaVersion", 1);
        result.put("status", "FAILED");
        result.put("snapshotRef", params.get("snapshotRef"));
        result.put("executionMode", executionMode);
        result.put("readOnly", false);
        result.put("modifiesWorld", false);
        result.put("acceptedCount", 0);
        result.put("queuedCount", 0);
        result.put("completedCount", 0);
        result.put("partial", false);
        result.put("outcomeUnknown", false);
        result.put("reasonCodes", JsonUtil.arr());
        return result;
    }

    private static Jval rejected(Jval result, String code, List<String> additionalReasons) {
        result.put("status", "FAILED");
        result.put("errorCode", code);
        List<String> reasons = new ArrayList<>();
        reasons.add(code);
        if (additionalReasons != null) {
            for (String reason : additionalReasons) {
                if (reason != null && !reason.isBlank() && !reasons.contains(reason)) reasons.add(reason);
            }
        }
        result.put("reasonCodes", strings(reasons));
        result.put("acceptedCount", 0);
        result.put("queuedCount", 0);
        result.put("completedCount", 0);
        result.put("verifiedQueueCount", 0);
        result.put("verified", false);
        result.put("partial", false);
        result.put("outcomeUnknown", false);
        result.put("modifiesWorld", false);
        result.put("readOnly", false);
        return result;
    }

    private static Jval strings(List<String> values) {
        Jval array = JsonUtil.arr();
        for (String value : values) array.add(value);
        return array;
    }

    private static Jval object(Jval value, String key, boolean required) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) {
            if (required) throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少对象参数: " + key);
            return null;
        }
        Jval result = value.get(key);
        if (!result.isObject()) throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是 JSON 对象。");
        return result;
    }

    private static Jval array(Jval value, String key, boolean required) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) {
            if (required) throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少数组参数: " + key);
            return null;
        }
        Jval result = value.get(key);
        if (!result.isArray()) throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是 JSON 数组。");
        return result;
    }

    private static String string(Jval value, String key, String fallback) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) return fallback;
        Jval result = value.get(key);
        if (!result.isString()) throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是字符串。");
        return result.asString();
    }

    private static String optionalString(Jval value, String key) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) return null;
        return string(value, key, "");
    }

    private static Object scalar(Jval value, String key) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) return null;
        return value.get(key).toString(Jval.Jformat.plain);
    }

    private static int integer(Jval value, String key) {
        if (value == null || !value.isObject() || !value.has(key)) {
            throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", "缺少整数参数: " + key);
        }
        Jval raw = value.get(key);
        if (raw == null || !raw.isNumber() || !Double.isFinite(raw.asDouble()) || raw.asDouble() != Math.rint(raw.asDouble())
            || raw.asDouble() < Integer.MIN_VALUE || raw.asDouble() > Integer.MAX_VALUE) {
            throw new BridgeDispatcher.BridgeException("INVALID_CANDIDATE", key + " 必须是 32 位整数。");
        }
        return raw.asInt();
    }

    private static boolean bool(Jval value, String key, boolean fallback) {
        if (value == null || !value.isObject() || !value.has(key) || value.get(key) == null || value.get(key).isNull()) return fallback;
        Jval raw = value.get(key);
        if (!raw.isBoolean()) throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", key + " 必须是布尔值。");
        return raw.asBool();
    }

    private static int newCount(List<CandidatePlacement> placements) {
        int count = 0;
        for (CandidatePlacement placement : placements) if (!placement.reusedExisting()) count++;
        return count;
    }
}

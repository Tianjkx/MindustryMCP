package mindustrymcp;

import arc.math.geom.Point2;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.content.Items;
import mindustry.entities.units.BuildPlan;
import mindustry.game.Team;
import mindustry.gen.Building;
import mindustry.gen.Unit;
import mindustry.type.Item;
import mindustry.world.Block;
import mindustry.world.Tile;
import mindustry.world.blocks.ConstructBlock.ConstructBuild;
import mindustry.world.blocks.power.ConsumeGenerator;
import mindustry.world.blocks.power.PowerGenerator;
import mindustry.world.blocks.power.PowerNode;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.consumers.ConsumeItems;
import mindustrymcp.BridgeDispatcher.BridgeException;
import mindustrymcp.IndustrialOutletTrace.Edge;
import mindustrymcp.IndustrialOutletTrace.Facility;
import mindustrymcp.OperationTracker.BatchEvidence;
import mindustrymcp.OperationTracker.Status;
import mindustrymcp.PlanningHandlers.Bounds;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

import static mindustrymcp.JsonUtil.arr;
import static mindustrymcp.JsonUtil.obj;
import static mindustrymcp.JsonUtil.stringifyCompact;
import static mindustrymcp.PlanningHandlers.sha256;

/** 每个调度器独享。只保存不可重放的计划值和受理凭据，不跨帧持有实体、队列或可变请求。 */
final class IndustrialExecutionLedger {
    private static final List<String> STAGES = List.of("transport", "production", "power", "mining");
    private static final int LIMIT = IndustrialPlanningSnapshot.MAX_PLACEMENTS;
    private final BridgeDispatcher dispatcher;
    private final IndustrialPlanningSnapshot sampler = new IndustrialPlanningSnapshot();
    private final Map<String, Anchor> anchors = new LinkedHashMap<>();
    private final Map<String, Project> projects = new LinkedHashMap<>();
    private String session;

    IndustrialExecutionLedger(BridgeDispatcher dispatcher) { this.dispatcher = dispatcher; }

    private record Anchor(String snapshotId, int builder, String guard,
                          Map<String, Integer> inventory, Map<String, Integer> received) {}

    private String currentSession() {
        var context = dispatcher.captureSessionContext();
        require(dispatcher.isSessionCurrent(context) && dispatcher.getSessionSnapshot().tick() != null
            && Vars.state != null && !Vars.state.isMenu() && !Vars.state.gameOver, "NO_WORLD");
        if (!context.worldSessionId().equals(session)) {
            projects.clear();
            anchors.clear();
            session = context.worldSessionId();
        }
        return session;
    }

    private Unit builder() {
        require(ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode())
            && Vars.net != null && !Vars.net.client() && !Vars.state.isEditor()
            && !Vars.state.rules.instantBuild && !Vars.state.rules.isInfiniteResources(Vars.player.team())
            && !Vars.player.team().rules().fillItems && Vars.player.team() == Vars.state.rules.defaultTeam,
            "WORLD_NOT_AUTHORITATIVE");
        Unit unit = Vars.player.unit();
        require(unit != null && !unit.dead() && unit.team == Vars.player.team() && unit.plans != null
            && unit.canBuild(), "BUILD_QUEUE_UNAVAILABLE");
        return unit;
    }

    private static Jval coreIdentity(Jval snapshot) {
        Jval core = snapshot.get("core"), result = obj();
        for (String name : List.of("x", "y", "blockId", "id", "storageCapacity", "poolMembers")) result.put(name, core.get(name));
        return result.put("rotation", Vars.world.build(core.getInt("x", -1), core.getInt("y", -1)).rotation);
    }

    /** 与 V1 同帧补齐原生显示运量和完整电网。V2 冻结、预留钻位和外部估算没有本入口签发的采样依据。 */
    Jval snapshot(Jval params) {
        currentSession();
        keys(params, "bounds", "core", "products", "seed", "maxScanTiles");
        Unit unit = builder();
        Jval s = sampler.capture(dispatcher, params);
        require(unit.plans.isEmpty() && s.get("reservations").asArray().isEmpty(), "PREEXISTING_BUILD_QUEUE");
        String snapshotId = s.get("snapshotRef").getString("snapshotId");
        Jval profiles = arr();
        for (Block block : List.of(Blocks.conveyor, Blocks.junction)) {
            var rate = LogisticsRouteAnalyzer.estimateThroughput(block);
            if (!rate.isKnown()) continue;
            Jval row = obj().put("block", block.name).put("itemsPerSec", rate.itemsPerSec()).put("basis", rate.basis())
                .put("evidenceRef", snapshotId + "#transport/" + block.name);
            if (block == Blocks.junction) row.put("independentAxes", true);
            profiles.add(row);
        }
        boolean silicon = s.get("products").asArray().contains(p -> "item:silicon".equals(p.asString()));
        checkCorePerimeter(unit.team, Set.of());
        Jval facts = obj().put("scope", "industrial_execution_v1").put("core", coreIdentity(s)).put("profiles", profiles)
            .put("isolatedPool", true)
            .put("grid", silicon ? grid(unit.team) : Jval.NULL);
        String guard = guard(s, params, Set.of());
        String id = sha256(snapshotId + "|" + unit.id + "|" + guard + "|" + stringifyCompact(facts));
        var stock = new HashMap<String, Integer>();
        var received = new HashMap<String, Integer>();
        for (Item item : Vars.content.items()) {
            stock.put(item.name, unit.team.core().items.get(item));
            received.put(item.name, Vars.state.stats.coreItemCount.get(item, 0));
        }
        if (anchors.size() >= 16) anchors.remove(anchors.keySet().iterator().next());
        anchors.put(id, new Anchor(snapshotId, unit.id, guard, stock, received));
        return s.put("executionFacts", facts.put("evidenceId", id));
    }

    Jval preview(Jval params) {
        currentSession();
        keys(params, "planJson", "planDigest");
        String raw = text(params, "planJson"), digest = text(params, "planDigest");
        require(raw.length() <= 1_000_000 && sha256(raw).equals(digest), "PLAN_DIGEST_MISMATCH");
        Project existing = projects.get(digest);
        if (existing != null) {
            require(existing.version == existing.latestVersion, "STALE_PLAN_VERSION");
            return existing.read(false, -1);
        }
        Jval plan;
        try {
            plan = JsonUtil.parse(raw);
        } catch (RuntimeException invalid) {
            throw error("INVALID_INDUSTRIAL_PLAN");
        }
        keys(plan, "schemaVersion", "projectId", "planVersion", "instanceDigest", "snapshotRef", "sectorId",
            "request", "team", "core", "replayDigest", "candidateId", "evaluationId", "evidenceId",
            "targets", "budget", "layout", "segments", "flowRates", "sources", "power");
        Anchor anchor = anchors.get(text(plan, "evidenceId"));
        require(anchor != null && anchor.snapshotId.equals(text(object(plan, "snapshotRef"), "snapshotId")), "SNAPSHOT_EXPIRED");
        Project project = new Project(plan, digest, anchor);
        project.preflight();
        for (Project other : projects.values()) if (other.id.equals(project.id)) {
            require(other.latestVersion < project.version, "STALE_PLAN_VERSION");
        }
        // 仅淘汰未确认的旧预览。不能为新单腾位置而忘记进行中、失联或已完工的操作。
        if (projects.size() >= 32) {
            Project unused = projects.values().stream().filter(p -> !p.confirmed).findFirst().orElse(null);
            require(unused != null, "LEDGER_FULL");
            projects.remove(unused.digest);
        }
        // 新预览日后即使被淘汰，已签发的旧确认也不能复活。旧单保留逐项查账能力。
        for (Project other : projects.values()) if (other.id.equals(project.id)) {
            other.latestVersion = project.version;
            other.stop("STALE_PLAN_VERSION", false);
        }
        projects.put(digest, project);
        return project.report(0, true);
    }

    Jval request(Jval params, String action) {
        boolean execute = action.equals("execute"), confirm = action.equals("confirm");
        if (execute) keys(params, "projectId", "planVersion", "worldSessionId", "planDigest", "confirmationDigest", "segment");
        else if (confirm) keys(params, "projectId", "planVersion", "worldSessionId", "planDigest", "confirmationDigest");
        else keys(params, "projectId", "planVersion", "worldSessionId", "planDigest");
        require(currentSession().equals(text(params, "worldSessionId")), "WORLD_SESSION_CHANGED");
        Project p = projects.get(text(params, "planDigest"));
        require(p != null && p.id.equals(text(params, "projectId")) && p.version == integer(params, "planVersion"),
            "PLAN_NOT_FOUND");
        if (confirm || execute) {
            require(p.digest.equals(text(params, "confirmationDigest")), "CONFIRMATION_MISMATCH");
            require(p.version == p.latestVersion, "STALE_PLAN_VERSION");
            for (Project other : projects.values()) {
                if (other != p && other.confirmed && !other.complete()) {
                    require(!other.hasPending() && !other.uncertain, "OTHER_PROJECT_IN_FLIGHT");
                }
            }
        }
        if (confirm && !p.confirmed && p.failure == null) {
            p.preflight();
            p.confirmed = true;
            return p.report(0, true);
        }
        if (execute) require(p.confirmed, "CONFIRMATION_REQUIRED");
        return p.read(execute, execute ? integer(params, "segment") : -1);
    }

    private static final class Entry {
        final String id, name, ore;
        final int x, y, rotation;
        final boolean reused;
        int segment = -1;
        String operation, failure;
        WeakReference<BuildPlan> queuedPlan;
        Integer buildingId;
        float health;
        boolean accepted, inQueue, verified;

        Entry(Jval p) {
            id = text(p, "facilityId");
            name = text(p, "blockId");
            x = integer(object(p, "position"), "x");
            y = integer(p.get("position"), "y");
            rotation = integer(p, "rotation");
            ore = p.has("resourceId") ? text(p, "resourceId") : null;
            reused = p.getBool("reusedExisting", false);
            if (reused) {
                Building b = Vars.world.build(x, y);
                require(b != null, "REUSED_PLACEMENT_MISMATCH");
                buildingId = b.id;
                health = b.health;
            }
        }

        String stage() {
            return switch (name) {
                case "conveyor", "junction" -> "transport";
                case "power-node" -> "power";
                case "mechanical-drill", "pneumatic-drill" -> "mining";
                case "combustion-generator", "graphite-press", "silicon-smelter" -> "production";
                default -> throw error("TRANSPORT_NOT_ALLOWED");
            };
        }

        Block block() { return Vars.content.block(name); }
        boolean matches(Building b, Team team) {
            return b != null && b.isValid() && b.tileX() == x && b.tileY() == y && b.block == block() && b.team == team
                && b.rotation == rotation && b.enabled && (buildingId == null || buildingId == b.id)
                && Float.isFinite(b.health) && b.health > 0 && b.health >= health && b.timeScale() == 1f
                && (reused || buildingId != null || b.maxHealth > 0 && b.health >= b.maxHealth);
        }

        Facility facility() { return new Facility(id, block(), x, y, rotation, ore, buildingId); }
    }

    private final class Project {
        final Jval plan, request, ref, core;
        final String id, digest, world, team;
        final int version;
        int latestVersion;
        final Anchor anchor;
        final Bounds bounds;
        final Map<String, Entry> entries = new LinkedHashMap<>();
        final List<List<Entry>> segments = new ArrayList<>();
        final Map<Edge, Double> flows = new LinkedHashMap<>();
        final Map<String, Jval> targets = new HashMap<>(), sources = new HashMap<>();
        final Map<String, List<Entry>> powerLinks = new HashMap<>();
        final OperationTracker ops = new OperationTracker(LIMIT * 2);
        final List<OperationTracker.Batch> batches = new ArrayList<>();
        boolean confirmed, uncertain;
        String failure;
        Long retry;
        Jval observedPower = Jval.NULL;
        int queueSize;

        Project(Jval plan, String digest, Anchor anchor) {
            this.plan = plan;
            this.digest = digest;
            this.anchor = anchor;
            id = text(plan, "projectId");
            latestVersion = version = integer(plan, "planVersion");
            team = text(plan, "team");
            ref = object(plan, "snapshotRef");
            keys(ref, "schemaVersion", "snapshotId", "source", "status", "sampledTick", "rulesFingerprint",
                "mapFingerprint", "contentDataDigest", "gameVersion", "reasonCodes");
            keys(object(ref, "source"), "kind", "worldSessionId", "bridgeInstanceId");
            world = text(object(ref, "source"), "worldSessionId");
            core = object(plan, "core");
            request = object(plan, "request");
            keys(request, "bounds", "core", "products", "seed", "maxScanTiles");
            keys(object(request, "bounds"), "x", "y", "width", "height");
            keys(object(request, "core"), "x", "y");
            if (request.has("seed")) keys(object(request, "seed"), "x", "y", "resourceId");
            require(integer(plan, "schemaVersion") == 1 && version > 0 && id.length() <= 128
                && world.equals(session) && plan.has("sectorId") && plan.has("power")
                && text(plan, "replayDigest").matches("[0-9a-f]{64}")
                && text(plan, "instanceDigest").matches("[0-9a-f]{64}")
                && text(plan, "candidateId").matches("industrial-[0-9a-f]{64}")
                && text(plan, "evaluationId").matches("factory-[0-9a-f]{64}"), "INVALID_INDUSTRIAL_PLAN");
            Jval area = object(request, "bounds");
            int x = integer(area, "x"), y = integer(area, "y"), w = integer(area, "width"), h = integer(area, "height");
            bounds = new Bounds(x, y, w, h, x, y, w, h, false);
            Jval layout = object(plan, "layout");
            keys(layout, "placements", "links");
            for (Jval p : rows(layout, "placements", 1, LIMIT)) {
                Entry e = new Entry(p);
                require(entries.put(e.id, e) == null && !e.id.equals("core") && e.block() != null, "INVALID_PLACEMENT");
            }
            Jval.JsonArray links = rows(layout, "links", 1, IndustrialPlanningSnapshot.MAX_LINKS);
            Jval.JsonArray rates = rows(plan, "flowRates", links.size, links.size);
            for (int i = 0; i < links.size; i++) {
                Jval l = links.get(i);
                Edge edge = new Edge(text(l, "fromFacilityId"), text(l, "toFacilityId"), text(l, "resourceId"));
                double rate = number(rates.get(i));
                require(rate > 0 && flows.put(edge, rate) == null, "INVALID_FLOW");
            }
            for (Jval row : rows(plan, "targets", 1, 4)) {
                keys(row, "id", "resourceId", "coreFacilityId", "allowedDrillBlockIds", "exactTargetRate", "costLimits");
                keys(object(row, "exactTargetRate"), "unit", "numerator", "denominator");
                Set<String> allowed = new HashSet<>();
                for (Jval drill : rows(row, "allowedDrillBlockIds", 1, 2)) require(drill.isString()
                    && (drill.asString().equals("mechanical-drill") || drill.asString().equals("pneumatic-drill"))
                    && allowed.add(drill.asString()), "DRILL_NOT_ALLOWED");
                String item = text(row, "resourceId");
                require(targets.put(item, row) == null && text(row, "coreFacilityId").equals("core"), "INVALID_TARGET");
                text(row, "id");
            }
            for (Jval source : rows(plan, "sources", 1, LIMIT)) {
                keys(source, "facilityId", "item", "cycleTicks", "dominantItems", "amountPerCycle");
                require(sources.put(text(source, "facilityId"), source) == null, "DUPLICATE_SOURCE");
            }
            Jval budget = object(plan, "budget"), search = object(budget, "search");
            keys(budget, "materialBudgets", "maxAdditionalFootprintTiles", "rankingProfile", "search");
            keys(search, "mode", "budget", "usedBudget", "beamWidth", "siteLimit", "maxEvaluations", "segmentSize");
            Jval profile = object(budget, "rankingProfile");
            keys(profile, "profileId", "profileVersion");
            int size = integer(search, "segmentSize");
            require(size > 0 && size <= 32 && integer(search, "usedBudget") > 0
                && integer(search, "usedBudget") <= integer(search, "budget")
                && integer(search, "beamWidth") > 0 && integer(search, "siteLimit") > 0 && integer(search, "maxEvaluations") > 0
                && List.of("fair_benchmark", "dynamic_best_of").contains(text(search, "mode"))
                && text(profile, "profileId").equals("meet_target_balanced_v2")
                && text(profile, "profileVersion").equals("2"), "INVALID_BUDGET");
            int lastStage = -1;
            for (Jval stage : rows(plan, "segments", 1, LIMIT)) {
                keys(stage, "index", "stage", "facilityIds");
                int index = segments.size();
                int order = STAGES.indexOf(text(stage, "stage"));
                require(integer(stage, "index") == index && order >= 0 && order >= lastStage, "INVALID_SEGMENT");
                lastStage = order;
                List<Entry> members = new ArrayList<>();
                for (Jval member : rows(stage, "facilityIds", 1, size)) {
                    require(member.isString(), "INVALID_SEGMENT");
                    Entry e = entries.get(member.asString());
                    require(e != null && !e.reused && e.segment == -1 && e.stage().equals(STAGES.get(order)), "INVALID_SEGMENT");
                    e.segment = index;
                    members.add(e);
                }
                segments.add(members);
            }
            for (Entry e : entries.values()) require(e.reused || e.segment >= 0, "MISSING_SEGMENT");
            if (!plan.get("power").isNull()) {
                keys(object(plan, "power"), "links", "existingMembers", "ratedPower", "existingPeak", "newPeak");
                for (Jval link : rows(object(plan, "power"), "links", 0, 1024)) {
                    keys(link, "from", "to");
                    Entry a = entries.get(text(link, "from")), b = entries.get(text(link, "to"));
                    require(a != null && b != null && a != b && a.block() instanceof PowerNode && b.block().hasPower
                        && !a.reused && !b.reused, "INVALID_POWER_LINK");
                    connect(a, b);
                    connect(b, a);
                }
            }
        }

        private void connect(Entry a, Entry b) {
            var linked = powerLinks.computeIfAbsent(a.id, ignored -> new ArrayList<>());
            require(!linked.contains(b), "DUPLICATE_POWER_LINK");
            linked.add(b);
        }

        private Unit currentBuilder() {
            require(currentSession().equals(world), "WORLD_SESSION_CHANGED");
            Unit unit = builder();
            require(unit.id == anchor.builder && team.equals(unit.team.name), "BUILDER_CHANGED");
            return unit;
        }

        /** 首次检查用原始 V1 指纹。后续仅扣除有操作和实物双重凭据的新增项，重验其余全部新建项。 */
        void preflight() {
            Unit unit = currentBuilder();
            require(unit.plans.isEmpty(), "PREEXISTING_BUILD_QUEUE");
            boolean first = entries.values().stream().noneMatch(e -> e.operation != null);
            if (first) {
                Jval params = JsonUtil.parse(stringifyCompact(request)).put("snapshotRef", ref).put("sectorId", plan.get("sectorId"))
                    .put("placements", plan.get("layout").get("placements")).put("links", plan.get("layout").get("links"));
                Jval check = sampler.check(dispatcher, params);
                require(check.getBool("canPlace", false) && check.get("reasonCodes").asArray().isEmpty(), "PREFLIGHT_REJECTED");
            }
            Jval s = sampler.capture(dispatcher, request);
            require(s.get("reservations").asArray().isEmpty(), "BUILD_QUEUE_CONFLICT");
            require(s.get("rulesFingerprint").asString().equals(text(ref, "rulesFingerprint"))
                && same(coreIdentity(s), core) && same(s.get("sectorId"), plan.get("sectorId")), "WORLD_FACTS_CHANGED");
            Set<Integer> additions = new HashSet<>();
            var remaining = new ArrayList<BlueprintPreflight.PlacementInput>();
            List<Facility> facilities = new ArrayList<>();
            Building actualCore = unit.team.core();
            facilities.add(new Facility("core", actualCore.block, actualCore.tileX(), actualCore.tileY(),
                actualCore.rotation, null, actualCore.id));
            for (Entry e : entries.values()) {
                if (e.reused || e.operation != null) {
                    require(e.buildingId != null && e.matches(Vars.world.build(e.x, e.y), unit.team), "ENTITY_CHANGED");
                    if (!e.reused) additions.add(e.buildingId);
                    e.verified = true;
                } else {
                    remaining.add(new BlueprintPreflight.PlacementInput(e.name, e.x, e.y, e.rotation));
                }
                facilities.add(e.facility());
            }
            checkCorePerimeter(unit.team, additions);
            require(anchor.guard.equals(guard(s, request, additions)), "UNEXPECTED_WORLD_CHANGE");
            if (!remaining.isEmpty() && !first) {
                Set<String> reasons = new TreeSet<>();
                BlueprintPreflight.checkIndustrialPlacements(remaining, unit.team, bounds, Set.of(), Map.of(), reasons);
                if (!reasons.isEmpty()) throw error(reasons.iterator().next());
            }
            var trace = remaining.isEmpty() ? IndustrialOutletTrace.traceBuilt(unit.team, bounds, facilities)
                : IndustrialOutletTrace.trace(unit.team, bounds, facilities);
            require(trace.edges().equals(flows.keySet()), "OUTLET_LINK_MISMATCH");
            checkSupply(s, trace);
            checkInventory(unit.team);
            observedPower = checkPower(unit.team);
        }

        private void checkInventory(Team owner) {
            Map<String, Long> debit = new HashMap<>();
            Set<String> producing = new HashSet<>();
            for (Entry e : entries.values()) {
                if (!e.verified || e.reused) continue;
                for (var cost : e.block().requirements) {
                    debit.merge(cost.item.name, (long)BlueprintPreflight.scaledAmount(cost.amount, Vars.state.rules.buildCostMultiplier), Long::sum);
                }
                if (e.ore != null) {
                    producing.add(e.ore);
                    if (e.ore.equals("item:coal")) producing.add("item:graphite");
                    if (e.ore.equals("item:sand")) producing.add("item:silicon");
                }
            }
            for (Item item : Vars.content.items()) {
                String name = item.name, resource = "item:" + name;
                long received = (long)Vars.state.stats.coreItemCount.get(item, 0) - anchor.received.get(name);
                require(received >= 0 && (received == 0 || targets.containsKey(resource) && producing.contains(resource))
                    && owner.core().items.get(item) == anchor.inventory.get(name) - debit.getOrDefault(name, 0L) + received,
                    "INVENTORY_CHANGED");
            }
        }

        private void checkCost(Jval budget, Set<String> used) {
            boolean joint = budget == plan.get("budget");
            if (!joint) keys(budget, "materialBudgets", "maxAdditionalFootprintTiles");
            Map<String, Double> limits = new HashMap<>();
            for (Jval row : rows(budget, "materialBudgets", 0, 1024)) {
                keys(row, "materialId", "limit");
                require(limits.put(text(row, "materialId"), limit(object(row, "limit"))) == null, "DUPLICATE_BUDGET");
            }
            Map<String, Long> amounts = new HashMap<>();
            long area = 0;
            for (Entry e : entries.values()) if (!e.reused && used.contains(e.id)) {
                area += (long)e.block().size * e.block().size;
                for (var cost : e.block().requirements) {
                    long amount = BlueprintPreflight.scaledAmount(cost.amount, Vars.state.rules.buildCostMultiplier);
                    amounts.merge("item:" + cost.item.name, amount, Long::sum);
                }
            }
            require(area <= limit(object(budget, "maxAdditionalFootprintTiles")), "AREA_LIMIT");
            // 逐线预算仅收紧列出的材料，整组依然必须有覆盖全部建材的可评分预算。
            amounts.forEach((name, value) -> {
                double max = limits.getOrDefault(name, Double.POSITIVE_INFINITY);
                require(value <= max && (!joint || max > 0 && Double.isFinite(max)), "MATERIAL_LIMIT");
            });
        }

        private double limit(Jval limit) {
            String kind = text(limit, "kind");
            if ("unbounded".equals(kind)) {
                keys(limit, "kind");
                return Double.POSITIVE_INFINITY;
            }
            keys(limit, "kind", "value");
            require(kind.equals("bounded"), "INVALID_BUDGET");
            return number(limit.get("value"));
        }

        /** 不能用 canPlace 或一张自报达标表替代逐矿、逐带、原生配方与核心交付的闭合核对。 */
        private void checkSupply(Jval s, IndustrialOutletTrace.Result trace) {
            var products = new HashSet<String>();
            for (Jval item : s.get("products").asArray()) products.add(item.asString());
            require(products.equals(targets.keySet()), "TARGET_MISMATCH");
            Map<String, Set<String>> usage = new HashMap<>();
            for (var outlet : trace.outlets()) {
                Entry source = entries.get(outlet.sourceId()), sink = entries.get(outlet.terminalId());
                String product = sink == null ? outlet.resourceId()
                    : sink.block() == Blocks.graphitePress ? "item:graphite" : "item:silicon";
                require(products.contains(product), "UNREQUESTED_SOURCE");
                Set<String> used = usage.computeIfAbsent(product, ignored -> new HashSet<>());
                if (source.ore != null) {
                    require(!source.reused && rows(targets.get(product), "allowedDrillBlockIds", 1, 2)
                        .contains(b -> source.name.equals(b.asString())), "DRILL_NOT_ALLOWED");
                }
                collectRoute(used, source.id, outlet.resourceId());
            }
            checkCost(object(plan, "budget"), entries.keySet());
            int sourceCount = 0;
            Map<String, Double> nominal = new HashMap<>();
            for (Entry e : entries.values()) {
                if (e.block() instanceof Drill drill) {
                    Item ore = Vars.content.item(e.ore.substring(5));
                    int count = 0;
                    var fp = e.facility().footprint();
                    for (int x = fp.minX(); x <= fp.maxX(); x++) for (int y = fp.minY(); y <= fp.maxY(); y++) {
                        Tile cell = Vars.world.tile(x, y);
                        if (drill.canMine(cell) && drill.getDrop(cell) == ore) count++;
                    }
                    if (e.verified) {
                        var actual = (Drill.DrillBuild)Vars.world.build(e.x, e.y);
                        require(actual.dominantItem == ore && actual.dominantItems == count
                            && actual.liquids != null && actual.liquids.get(mindustry.content.Liquids.water) == 0, "ORE_MISMATCH");
                    }
                    require(count > 0 && outflow(e.id) <= 60d * count / drill.getDrillTime(ore) + 1e-9, "MINING_RATE_UNKNOWN");
                    source(e, ore, drill.getDrillTime(ore), count, 1);
                    sourceCount++;
                } else if (e.block() instanceof GenericCrafter plant) {
                    require(plant.outputItems != null && plant.outputItems.length == 1, "RECIPE_UNKNOWN");
                    var output = plant.outputItems[0];
                    for (var consumer : plant.nonOptionalConsumers) if (consumer instanceof ConsumeItems needs) {
                        for (var item : needs.items) require(inflow(e.id, "item:" + item.item.name) + 1e-9
                            >= item.amount * 60d / plant.craftTime, "INPUT_RATE_UNMET");
                    }
                    double rate = 60d * output.amount / plant.craftTime;
                    nominal.merge("item:" + output.item.name, rate, Double::sum);
                    require(outflow(e.id) <= rate + 1e-9, "OUTPUT_RATE_UNPROVEN");
                    source(e, output.item, plant.craftTime, 0, output.amount);
                    sourceCount++;
                } else if (e.block() instanceof ConsumeGenerator gen) {
                    require(inflow(e.id, "item:coal") + 1e-9 >= 60d / gen.itemDuration, "GENERATOR_FEED_UNMET");
                } else if (e.block() == Blocks.powerNode) {
                    usage.computeIfAbsent("item:silicon", ignored -> new HashSet<>()).add(e.id);
                } else {
                    var profile = LogisticsRouteAnalyzer.estimateThroughput(e.block());
                    require(profile.isKnown(), "NO_CAPACITY_PROFILE");
                    for (var row : flows.entrySet()) if (row.getKey().from().equals(e.id)) {
                        Edge edge = row.getKey();
                        double outgoing = row.getValue();
                        double incoming = 0;
                        for (var upstream : flows.entrySet()) {
                            Edge before = upstream.getKey();
                            if (before.to().equals(e.id) && before.resourceId().equals(edge.resourceId())
                                && (e.block() != Blocks.junction || axis(before) == axis(edge))) incoming += upstream.getValue();
                        }
                        require(Math.abs(incoming - outgoing) <= 1e-9 && outgoing <= profile.itemsPerSec() + 1e-9,
                            "TRANSPORT_CAPACITY_UNPROVEN");
                    }
                }
            }
            require(sourceCount == sources.size(), "UNBOUND_SOURCE");
            Set<String> ids = new HashSet<>();
            for (String resource : products) {
                Jval target = targets.get(resource), rate = object(target, "exactTargetRate");
                require(ids.add(text(target, "id")) && text(rate, "unit").equals("item/s"), "INVALID_TARGET");
                double required = (double)positiveInteger(rate, "numerator") / positiveInteger(rate, "denominator");
                double operating = switch (resource) {
                    case "item:graphite" -> 0.60;
                    case "item:silicon" -> 0.90 * nominal.getOrDefault(resource, 0d);
                    default -> 0;
                };
                double delivered = inflow("core", resource);
                require(delivered > 0 && delivered >= Math.max(operating, required), "TARGET_NOT_MET");
                Jval stock = s.get("core");
                long room = (long)stock.getInt("storageCapacity", 0) - stock.get("inventory").getInt(resource, 0);
                require(room > 0 && (complete() || room > Math.ceil(delivered * (1206 + 3 * 1806) / 60d)), "CORE_HEADROOM_UNKNOWN");
                if (target.has("costLimits")) checkCost(object(target, "costLimits"), usage.get(resource));
            }
        }

        private int axis(Edge edge) {
            Entry from = entries.get(edge.from()), to = entries.get(edge.to());
            if (from.block() != Blocks.junction) {
                return from.facility().footprint().inboundRotation(to.x, to.y) & 1;
            }
            var target = to == null ? Vars.player.team().core() : null;
            var fp = to == null ? BlueprintPreflight.computeFootprint(target.tileX(), target.tileY(), target.block.size)
                : to.facility().footprint();
            return fp.inboundRotation(from.x, from.y) & 1;
        }

        private void collectRoute(Set<String> used, String id, String item) {
            // 交叉器只沿本物料、本轴向前走，不能把另一条线的材料预算并进来。
            used.add(id);
            List<Edge> pending = new ArrayList<>();
            for (Edge e : flows.keySet()) if (e.from().equals(id)) pending.add(e);
            Set<Edge> seen = new HashSet<>();
            for (int i = 0; i < pending.size(); i++) {
                Edge edge = pending.get(i);
                if (!seen.add(edge)) continue;
                Entry next = entries.get(edge.to());
                if (next == null) continue;
                used.add(next.id);
                if (!next.facility().transport()) continue;
                for (Edge after : flows.keySet()) if (after.from().equals(next.id) && after.resourceId().equals(item)
                    && (next.block() != Blocks.junction || axis(edge) == axis(after))) pending.add(after);
            }
        }

        private void source(Entry e, Item item, float cycle, int count, int amount) {
            Jval row = sources.get(e.id);
            require(row != null && text(row, "item").equals(item.name) && number(row.get("cycleTicks")) == cycle
                && integer(row, "dominantItems") == count && integer(row, "amountPerCycle") == amount, "SOURCE_MISMATCH");
        }

        private double inflow(String id, String item) {
            return flows.entrySet().stream().filter(r -> r.getKey().to().equals(id) && r.getKey().resourceId().equals(item))
                .mapToDouble(Map.Entry::getValue).sum();
        }

        private double outflow(String id) {
            return flows.entrySet().stream().filter(r -> r.getKey().from().equals(id)).mapToDouble(Map.Entry::getValue).sum();
        }

        private Jval checkPower(Team owner) {
            boolean silicon = targets.containsKey("item:silicon");
            require(silicon != plan.get("power").isNull(), "POWER_EVIDENCE_MISMATCH");
            if (!silicon) {
                require(entries.values().stream().noneMatch(e -> e.block().hasPower), "UNACCOUNTED_POWER");
                return Jval.NULL;
            }
            Jval power = object(plan, "power"), grid = grid(owner);
            Set<Integer> expected = new TreeSet<>();
            for (Jval member : rows(power, "existingMembers", 0, PowerNetworkInspector.MAX_MEMBER_LIMIT)) {
                require(member.isNumber() && member.asDouble() == member.asInt() && expected.add(member.asInt()), "INVALID_GRID_MEMBER");
            }
            var powered = entries.values().stream().filter(e -> e.block().hasPower).toList();
            require(powered.stream().noneMatch(e -> e.reused), "UNVERIFIED_POWER_REUSE");
            if (powered.stream().noneMatch(e -> e.verified)) {
                checkPlannedGrid(powered.stream().map(Entry::facility).toList(), power.get("links"), grid, expected);
            }
            Set<Integer> old = new HashSet<>(expected);
            double rated = 0, peak = 0, existing = 0;
            int generators = 0;
            boolean built = true;
            for (Entry e : entries.values()) if (e.block().hasPower) {
                if (e.block() instanceof PowerGenerator gen) {
                    rated += gen.powerProduction * 60d;
                    generators++;
                } else if (e.block() == Blocks.siliconSmelter) {
                    peak += e.block().consPower.usage * 60d;
                } else {
                    require(e.block() instanceof PowerNode, "UNACCOUNTED_POWER");
                    for (Entry to : powerLinks.getOrDefault(e.id, List.of())) {
                        require(!PowerNode.insulated(e.x, e.y, to.x, to.y), "INVALID_POWER_LINK");
                    }
                }
                if (!e.verified) { built = false; continue; }
                Building b = Vars.world.build(e.x, e.y);
                require(expected.add(b.id) && b.power != null && b.power.graph != null, "GRID_MEMBER_MISMATCH");
                Set<Integer> wanted = new TreeSet<>();
                for (Entry other : powerLinks.getOrDefault(e.id, List.of())) {
                    if (other.verified) wanted.add(Point2.pack(other.x, other.y));
                }
                require(b.power.links.size == wanted.size() && wanted.stream().allMatch(pos -> b.power.links.contains(pos)),
                    "POWER_LINK_CHANGED");
            }
            Jval component = null;
            Set<Integer> actual = new TreeSet<>();
            for (Jval graph : grid.get("powerNetworks").asArray()) {
                Set<Integer> members = new TreeSet<>();
                boolean selected = false;
                for (Jval row : graph.get("coordinates").asArray()) {
                    int id = row.getInt("buildingId", -1);
                    require(members.add(id), "DUPLICATE_GRID_MEMBER");
                    if (old.remove(id)) existing += number(row.get("peakPowerNeededPerSec"));
                    if (expected.contains(id)) selected = true;
                }
                if (selected) {
                    require(expected.containsAll(members) && (!built || component == null), "GRID_SPLIT");
                    actual.addAll(members);
                    component = graph;
                }
            }
            require(old.isEmpty() && actual.equals(expected) && generators == 2 && peak > 0
                && number(power.get("ratedPower")) == rated && number(power.get("newPeak")) == peak
                && number(power.get("existingPeak")) == existing && rated >= peak + existing, "POWER_BUDGET_EXCEEDED");
            if (!built) return Jval.NULL;
            require(component != null && number(component.get("peakPowerNeededPerSec")) == peak + existing, "GRID_LOAD_CHANGED");
            Jval result = obj().put("memberIds", arr()).put("graphId", component.get("graphId"))
                .put("producers", component.get("producerCount")).put("consumers", component.get("consumerCount"))
                .put("existingPeak", existing).put("newPeak", peak).put("ratedPower", rated);
            for (int id : actual) result.get("memberIds").add(id);
            double generation = 0, demand = 0;
            var graph = entries.values().stream().filter(e -> e.block().hasPower)
                .findFirst().orElseThrow().facility().existing().power.graph;
            for (Building b : graph.producers) {
                require(b.block instanceof PowerGenerator, "GENERATION_RATING_UNKNOWN");
                generation += ((PowerGenerator)b.block).powerProduction * 60d;
            }
            for (Building b : graph.consumers) demand += b.block.consPower.usage * 60d;
            return result.put("ratedGenerationPerSecond", generation).put("ratedDemandPerSecond", demand);
        }

        private boolean hasPending() {
            // 有确证的战损是已知失败。只拦在途或未决项，未知结果另由 uncertain 锁存。
            return entries.values().stream().anyMatch(e -> e.inQueue || e.operation != null && !e.verified && e.failure == null);
        }

        private boolean complete() {
            return !uncertain && failure == null && entries.values().stream().allMatch(e -> e.verified);
        }

        private int nextSegment() {
            for (int i = 0; i < segments.size(); i++) if (segments.get(i).stream().anyMatch(e -> !e.verified)) return i;
            return segments.size();
        }

        private Object config(Entry e) {
            if (e.block() != Blocks.powerNode) return null;
            // 配置只引用本方案已落地或同段内的电力实体，不向旧建筑另发配置命令。
            return powerLinks.getOrDefault(e.id, List.of()).stream().filter(to -> to.segment <= e.segment)
                .map(to -> new Point2(to.x - e.x, to.y - e.y)).toArray(Point2[]::new);
        }

        private boolean queued(BuildPlan plan, Entry e) {
            return !plan.breaking && plan.x == e.x && plan.y == e.y && plan.block == e.block()
                && plan.rotation == e.rotation && Objects.deepEquals(plan.config, config(e))
                && e.queuedPlan != null && e.queuedPlan.refersTo(plan);
        }

        private void stop(String cause, boolean unknown) {
            if (failure == null) failure = cause;
            uncertain |= unknown;
        }

        private void reconcile(Unit unit) {
            queueSize = unit.plans.size;
            Map<String, BuildPlan> queued = new HashMap<>();
            for (BuildPlan plan : unit.plans) {
                Entry e = entries.values().stream().filter(row -> row.operation != null && queued(plan, row)).findFirst().orElse(null);
                if (e == null || queued.put(e.id, plan) != null) stop("BUILD_QUEUE_CONFLICT", false);
            }
            Map<String, BatchEvidence> evidence = new HashMap<>();
            for (Entry e : entries.values()) {
                if (e.operation == null && !e.reused) continue;
                boolean wasVerified = e.verified;
                e.verified = false;
                BuildPlan pending = queued.get(e.id);
                e.inQueue = pending != null;
                Building b = Vars.world.build(e.x, e.y);
                var operation = e.reused ? null : ops.getOperation(e.operation).orElse(null);
                BatchEvidence observation = BatchEvidence.UNAVAILABLE;
                if (!e.reused && (operation == null || !world.equals(operation.worldSessionId()))) {
                    e.failure = "OPERATION_MISSING";
                } else if (b != null && !(b instanceof ConstructBuild) && !e.matches(b, unit.team)) {
                    e.failure = "ENTITY_CHANGED";
                } else if (e.inQueue) {
                    if (b instanceof ConstructBuild build && (build.current != e.block() || build.team != unit.team
                        || build.tileX() != e.x || build.tileY() != e.y || build.activeDeconstruct)) {
                        e.failure = "CONSTRUCTION_CHANGED";
                    } else if (wasVerified) e.failure = "COMPLETED_PLAN_REQUEUED";
                    else observation = pending.initialized || pending.progress > 0 || b != null
                        ? BatchEvidence.BUILDING : BatchEvidence.QUEUED;
                } else if (e.matches(b, unit.team)) {
                    e.buildingId = b.id;
                    e.health = b.health;
                    observation = BatchEvidence.VERIFIED;
                } else if (e.failure == null) {
                    e.failure = wasVerified ? "ENTITY_LOST" : "NO_BUILD_EVIDENCE";
                }
                if (e.failure != null) stop(e.failure, e.failure.equals("NO_BUILD_EVIDENCE") || e.failure.equals("OPERATION_MISSING"));
                if (e.reused) e.verified = observation == BatchEvidence.VERIFIED;
                else evidence.put(e.operation, observation);
            }
            for (var batch : batches) {
                ops.reconcile(batch, batch.items().stream().map(item -> evidence.getOrDefault(item.operationId(),
                    BatchEvidence.UNAVAILABLE)).toList(), (long)Vars.state.tick);
            }
            for (Entry e : entries.values()) if (e.operation != null) {
                var op = ops.getOperation(e.operation).orElse(null);
                if (op == null || op.status() == Status.UNKNOWN || op.status() == Status.FAILED) {
                    if (e.failure == null) {
                        e.failure = op == null ? "OPERATION_MISSING" : op.errorCode();
                        stop(e.failure, op == null || op.status() == Status.UNKNOWN);
                    }
                } else {
                    e.verified = op.status() == Status.COMPLETED && op.verified() && e.failure == null
                        && evidence.get(e.operation) == BatchEvidence.VERIFIED;
                }
            }
        }

        private void submit(Unit unit, int index) {
            retry = null;
            List<OperationTracker.BatchItem> children = new ArrayList<>();
            Long tick = (long)Vars.state.tick;
            try {
                enqueue(unit, index, tick, children);
            } finally {
                // 后续项即使抛错，先前受理的项仍须归入批次，供下一次只读查账。
                if (!children.isEmpty()) batches.add(ops.recordBatch(world, tick, children));
            }
            if (!children.isEmpty() && failure == null && currentBuilder() == unit) {
                ClientPlayerHandlers.enableBuildAutopilot();
            }
        }

        private void enqueue(Unit unit, int index, Long tick, List<OperationTracker.BatchItem> children) {
            for (Entry e : segments.get(index)) {
                if (e.verified) continue;
                require(e.operation == null && currentBuilder() == unit && unit.plans.size == children.size(), "QUEUE_CHANGED");
                var reservation = ActionThrottle.global().reserve();
                if (!reservation.allowed()) {
                    if (reservation.decision() == ActionThrottle.Decision.THROTTLED) retry = reservation.retryAfterMs();
                    else stop("THROTTLE_CONFIG_INVALID", false);
                    break;
                }
                BuildPlan plan = new BuildPlan(e.x, e.y, e.rotation, e.block(), config(e));
                // 先登记尝试再调用 addBuild。抛错、取消或读回缺失都不能将本项当成未执行而补发。
                e.operation = ops.recordAccepted("place_block", world, tick,
                    new OperationTracker.Target(e.x, e.y, e.name, e.id));
                // 使用对象本身的同一性。队列移除后账本不延长可变计划的生命周期。
                e.queuedPlan = new WeakReference<>(plan);
                var queue = unit.plans;
                try {
                    unit.addBuild(plan);
                    require(currentBuilder() == unit && unit.plans == queue && queue.size == children.size() + 1
                        && queue.contains(plan, true) && queued(plan, e), "QUEUE_READBACK_MISMATCH");
                } catch (RuntimeException lost) {
                    e.failure = "QUEUE_WRITE_UNKNOWN";
                    ops.markUnknown(e.operation, e.failure, "入队结果无法证实");
                    stop(e.failure, true);
                    break;
                } finally {
                    // 建造者可能已切换，仍保留本次尝试对应的原队列末次可见事实。
                    queueSize = queue.size;
                    e.inQueue = queue.contains(plan, true) && queued(plan, e);
                }
                e.accepted = true;
                ops.markQueued(e.operation);
                var target = new OperationTracker.BatchTarget(e.x, e.y, e.name, unit.team.id, e.rotation, unit.id, null);
                children.add(new OperationTracker.BatchItem(e.operation, "place_block", Status.QUEUED, 1, true, false,
                    null, null, target));
            }
        }

        Jval read(boolean execute, int index) {
            if (execute) require(index >= 0 && index < segments.size(), "INVALID_SEGMENT");
            int before = acceptedCount();
            try {
                Unit unit = currentBuilder();
                reconcile(unit);
                if (failure == null && !hasPending()) preflight();
                if (execute && failure == null) {
                    int next = nextSegment();
                    require(index <= next, "SEGMENT_OUT_OF_ORDER");
                    if (next == index && !hasPending()) {
                        submit(unit, index);
                        reconcile(currentBuilder());
                    }
                }
            } catch (BridgeException invalid) {
                if (invalid.code.equals("SEGMENT_OUT_OF_ORDER")) throw invalid;
                stop(invalid.code, hasPending() || invalid.code.equals("BUILDER_CHANGED")
                    || invalid.code.equals("BUILD_QUEUE_UNAVAILABLE") || invalid.code.equals("WORLD_SESSION_CHANGED"));
            } catch (RuntimeException unknown) {
                stop("OBSERVATION_FAILED", true);
            }
            return report(acceptedCount() - before, !execute);
        }

        private int acceptedCount() {
            return (int)entries.values().stream().filter(e -> e.accepted).count();
        }

        private String status(List<Entry> group) {
            if (group.stream().allMatch(e -> e.verified)) return "COMPLETED";
            if (group.stream().anyMatch(e -> e.failure != null)) return uncertain ? "UNKNOWN" : "FAILED";
            if (group.stream().anyMatch(e -> e.verified || e.operation != null && ops.getOperation(e.operation)
                .map(op -> op.status() == Status.RUNNING).orElse(false))) return "RUNNING";
            if (group.stream().anyMatch(e -> e.inQueue)) return "QUEUED";
            return "NOT_EXECUTED";
        }

        Jval report(int added, boolean readOnly) {
            Jval items = arr(), steps = arr();
            int queued = 0, completed = 0, remaining = 0;
            for (Entry e : entries.values()) {
                boolean accepted = e.accepted;
                if (e.inQueue) queued++;
                if (e.verified && !e.reused) completed++;
                if (e.operation == null && !e.reused) remaining++;
                Jval row = obj().put("facilityId", e.id).put("blockId", e.name).put("x", e.x).put("y", e.y)
                    .put("size", e.block().size)
                    .put("team", team).put("rotation", e.rotation).put("segment", e.segment).put("reusedExisting", e.reused)
                    .put("status", status(List.of(e))).put("operationId", nullable(e.operation))
                    .put("accepted", accepted).put("inQueue", e.inQueue).put("verified", e.verified)
                    .put("buildingId", e.buildingId == null ? Jval.NULL : Jval.valueOf(e.buildingId))
                    .put("health", e.verified ? Jval.valueOf(e.health) : Jval.NULL).put("errorCode", nullable(e.failure));
                items.add(row);
            }
            int next = nextSegment();
            for (int i = 0; i < segments.size(); i++) {
                List<Entry> members = segments.get(i);
                String state = i == next && retry != null && failure == null ? "THROTTLED" : status(members);
                steps.add(obj().put("index", i).put("status", state)
                    .put("key", world + "/" + digest + "/" + i)
                    .put("operationIds", PlanningHandlers.stringArray(members.stream().map(e -> e.operation)
                        .filter(Objects::nonNull).toList())));
            }
            int accepted = acceptedCount();
            String state = uncertain ? "UNKNOWN" : failure != null ? "FAILED" : !confirmed ? "PREVIEW"
                : complete() ? "COMPLETED" : retry != null ? "THROTTLED" : accepted == 0 ? "CONFIRMED"
                : completed > 0 ? "RUNNING" : status(segments.get(next));
            return obj().put("schemaVersion", 1).put("projectId", id).put("planVersion", version)
                .put("worldSessionId", world).put("planDigest", digest).put("confirmationDigest", confirmed ? Jval.valueOf(digest) : Jval.NULL)
                .put("snapshotRef", ref).put("sectorId", plan.get("sectorId")).put("team", team).put("core", core)
                .put("status", state).put("errorCode", nullable(failure == null && retry != null ? "THROTTLED" : failure))
                .put("readOnly", readOnly).put("modifiesWorld", added > 0).put("outcomeUnknown", uncertain)
                .put("verified", complete() && queueSize == 0).put("partial", !complete() && accepted > 0)
                .put("acceptedCount", accepted).put("newAcceptedCount", added).put("completedCount", completed)
                .put("queuedCount", queued).put("queueSize", queueSize).put("remainingCount", remaining)
                .put("nextSegment", next == segments.size() ? Jval.NULL : Jval.valueOf(next))
                .put("retryAfterMs", retry == null ? Jval.NULL : Jval.valueOf(retry))
                .put("items", items).put("segments", steps).put("power", observedPower);
        }
    }

    /** 入队前独立核验整网。原有组件沿用原生拓扑，新增设备只允许原生四邻或计划明确指定的激光连接。 */
    static void checkPlannedGrid(List<Facility> planned, Jval links, Jval grid, Set<Integer> existing) {
        Map<String, Facility> byId = new HashMap<>();
        Map<Facility, Set<Facility>> neighbours = new HashMap<>();
        require(!planned.isEmpty(), "GRID_SPLIT");
        for (Facility f : planned) {
            require(f.block().connectedPower && !f.block().insulated && byId.put(f.id(), f) == null, "INVALID_GRID_MEMBER");
            neighbours.put(f, new HashSet<>());
        }
        for (Jval link : links.asArray()) {
            Facility a = byId.get(text(link, "from")), b = byId.get(text(link, "to"));
            require(a != null && b != null && a != b && a.block() instanceof PowerNode node
                && (!node.sameBlockConnection || a.block() == b.block()) && (reaches(a, b) || reaches(b, a))
                && !PowerNode.insulated(a.x(), a.y(), b.x(), b.y()) && neighbours.get(a).add(b), "INVALID_POWER_LINK");
            neighbours.get(b).add(a);
        }
        for (Facility a : planned) if (a.block() instanceof PowerNode node) {
            require(neighbours.get(a).size() <= node.maxNodes, "NODE_FULL");
        }
        for (Facility a : planned) for (Facility b : planned) {
            if (a != b && contact(a, b)) neighbours.get(a).add(b);
        }
        Set<Integer> attached = new HashSet<>();
        for (Jval graph : grid.get("powerNetworks").asArray()) {
            Set<Integer> ids = new HashSet<>();
            Set<Facility> touches = new HashSet<>();
            for (Jval row : graph.get("coordinates").asArray()) {
                int id = integer(row, "buildingId");
                Building b = Vars.world.build(integer(row, "x"), integer(row, "y"));
                require(b != null && b.id == id && b.power != null && ids.add(id), "GRID_MEMBER_MISMATCH");
                if (b.isInsulated() || !b.block.connectedPower) continue;
                Facility old = new Facility("existing:" + id, b.block, b.tileX(), b.tileY(), b.rotation, null, id);
                for (Facility f : planned) {
                    if (contact(f, old)) touches.add(f);
                    // 不发旧建筑配置，不能依赖不受控的自动连线。风险旧网留给求解器换址。
                    if ((autoLink(f, old, 0) || autoLink(old, f, b.power.links.size))
                        && !PowerNode.insulated(f.x(), f.y(), old.x(), old.y())) throw error("AUTO_LINK_UNCERTAIN");
                }
            }
            if (touches.isEmpty()) continue;
            attached.addAll(ids);
            for (Facility f : touches) neighbours.get(f).addAll(touches);
        }
        require(attached.equals(existing), "GRID_MEMBER_MISMATCH");
        Set<Facility> connected = new HashSet<>();
        List<Facility> pending = new ArrayList<>(List.of(planned.get(0)));
        for (int i = 0; i < pending.size(); i++) {
            Facility f = pending.get(i);
            if (connected.add(f)) pending.addAll(neighbours.get(f));
        }
        require(connected.size() == planned.size(), "GRID_SPLIT");
    }

    private static boolean contact(Facility a, Facility b) {
        var f = a.footprint();
        var g = b.footprint();
        int dx = Math.max(g.minX() - f.maxX(), f.minX() - g.maxX());
        int dy = Math.max(g.minY() - f.maxY(), f.minY() - g.maxY());
        if (!(dx == 1 && dy <= 0 || dx <= 0 && dy == 1)) return false;
        return conductive(a.block()) || conductive(b.block());
    }

    private static boolean conductive(Block b) {
        return !b.consumesPower || b.outputsPower || b.conductivePower;
    }

    private static boolean autoLink(Facility a, Facility b, int used) {
        return a.block() instanceof PowerNode node && node.autolink && used < node.maxNodes
            && (!node.sameBlockConnection || a.block() == b.block()) && reaches(a, b);
    }

    private static boolean reaches(Facility a, Facility b) {
        if (!(a.block() instanceof PowerNode node)) return false;
        float offset = (a.block().size % 2 == 0 ? .5f : 0) - (b.block().size % 2 == 0 ? .5f : 0);
        float dx = Math.max(0f, Math.abs(a.x() - b.x() + offset) - b.block().size * .5f);
        float dy = Math.max(0f, Math.abs(a.y() - b.y() + offset) - b.block().size * .5f);
        return dx * dx + dy * dy < node.laserRange * node.laserRange;
    }

    // 库存池可能延伸到采样框外。逐格读整个池的四邻，旧线此刻空带也不能证明没有竞争流。
    private static void checkCorePerimeter(Team owner, Set<Integer> additions) {
        var pool = owner.core().items;
        for (Building b : owner.data().buildings) if (b.items == pool) {
            int x = b.tileX() - (b.block.size - 1) / 2, y = b.tileY() - (b.block.size - 1) / 2;
            for (int i = 0; i < b.block.size; i++) for (int side = 0; side < 4; side++) {
                int dx = switch (side) { case 0 -> -1; case 1 -> b.block.size; default -> i; };
                int dy = switch (side) { case 2 -> -1; case 3 -> b.block.size; default -> i; };
                Building near = Vars.world.build(x + dx, y + dy);
                require(near == null || near.items == pool || additions.contains(near.id)
                    || !near.block.hasItems && !near.block.outputsItems(), "CORE_EXTERNAL_FLOW_UNKNOWN");
            }
        }
    }

    /** V1 的地图摘要含库存、钻位和实体，内容摘要含已建数。只对有凭据的增量做投影，库存另按原生扣费核账。 */
    private String guard(Jval s, Jval request, Set<Integer> additions) {
        Jval base = PlanningHandlers.getSnapshot(dispatcher, request);
        Jval facts = arr().add(base.get("contentDataDigest")).add(s.get("rulesFingerprint")).add(s.get("worldWidth"))
            .add(s.get("worldHeight")).add(s.get("snapshotRef").get("gameVersion")).add(s.get("fuelEvidence"))
            .add(s.get("powerProduction")).add(s.get("products")).add(coreIdentity(s));
        for (Jval row : s.get("blockFacts").asArray()) {
            Jval block = JsonUtil.parse(stringifyCompact(row));
            block.remove("built");
            facts.add(block);
        }
        for (Jval recipe : s.get("recipeEvidence").asArray()) facts.add(recipe.get("producer"));
        for (Jval tile : s.get("tiles").asArray()) {
            int x = tile.getInt("x", -1), y = tile.getInt("y", -1);
            Building b = Vars.world.build(x, y);
            // 原生预检证明新增占地原本是空气，矿层与地面无论是否建成均不可改变。
            facts.add(arr().add(x).add(y).add(tile.get("floor")).add(tile.get("overlay"))
                .add(b != null && additions.contains(b.id) ? "air" : tile.getString("terrainBlock"))
                .add(b != null && additions.contains(b.id) ? Jval.NULL : tile.get("building")));
        }
        for (Jval row : s.get("buildings").asArray()) {
            if (additions.contains(row.getInt("id", -1))) continue;
            Building b = Vars.world.build(row.getInt("x", -1), row.getInt("y", -1));
            facts.add(arr().add(b.id).add(b.health).add(b.enabled).add(b.timeScale()));
        }
        if (s.get("products").asArray().contains(p -> "item:silicon".equals(p.asString()))) {
            TreeSet<String> old = new TreeSet<>();
            for (Building b : Vars.player.team().data().buildings) if (b.block.hasPower && !additions.contains(b.id)) {
                require(b.power != null && b.power.graph != null, "UNCONNECTED_POWER");
                old.add(b.id + "/" + b.pos() + "/" + b.block.name + "/" + b.rotation + "/" + b.enabled
                    + "/" + b.timeScale() + "/" + b.health + "/" + Arrays.toString(b.power.links.toArray())
                    + "/" + (b.block.consPower == null ? 0 : b.block.consPower.usage));
            }
            old.forEach(facts::add);
        }
        return sha256(stringifyCompact(facts));
    }

    private static Jval grid(Team team) {
        Jval grid = PowerNetworkInspector.inspect(team, PowerNetworkInspector.MAX_MEMBER_LIMIT);
        require(grid.getBool("scanComplete", false) && grid.get("unconnectedPowerBuildings").asArray().isEmpty()
            && grid.get("suspectedSplits").asArray().isEmpty(), "GRID_UNKNOWN");
        for (Jval graph : grid.get("powerNetworks").asArray()) require(graph.getBool("topologyVerified", false)
            && !graph.getBool("coordinatesTruncated", true), "GRID_UNKNOWN");
        return grid;
    }

    private static BridgeException error(String code) { return new BridgeException(code, "工业计划缺证或已失效，禁止重放。"); }
    private static void require(boolean condition, String code) { if (!condition) throw error(code); }
    private static Jval nullable(String text) { return text == null ? Jval.NULL : Jval.valueOf(text); }

    private static boolean same(Jval a, Jval b) {
        if (a == null || b == null || a.getType() != b.getType()) return false;
        if (a.isObject()) {
            if (a.asObject().size != b.asObject().size) return false;
            for (String key : a.asObject().keys()) if (!same(a.get(key), b.get(key))) return false;
            return true;
        }
        if (a.isArray()) {
            if (a.asArray().size != b.asArray().size) return false;
            for (int i = 0; i < a.asArray().size; i++) if (!same(a.asArray().get(i), b.asArray().get(i))) return false;
            return true;
        }
        return a.isNumber() ? a.asDouble() == b.asDouble() : stringifyCompact(a).equals(stringifyCompact(b));
    }

    private static void keys(Jval value, String... fields) {
        require(value != null && value.isObject(), "INVALID_PARAMS");
        var valid = Set.of(fields);
        for (String key : value.asObject().keys()) require(valid.contains(key), "INVALID_PARAMS");
    }

    private static String text(Jval parent, String name) {
        Jval value = parent.get(name);
        require(value != null && value.isString() && !value.asString().isBlank()
            && value.asString().equals(value.asString().strip()), "INVALID_PARAMS");
        return value.asString();
    }

    private static Jval object(Jval parent, String name) {
        Jval value = parent.get(name);
        require(value != null && value.isObject(), "INVALID_PARAMS");
        return value;
    }

    private static Jval.JsonArray rows(Jval value, String name, int min, int max) {
        Jval list = value.get(name);
        require(list != null && list.isArray() && list.asArray().size >= min && list.asArray().size <= max, "INVALID_PARAMS");
        return list.asArray();
    }

    private static double number(Jval raw) {
        require(raw != null && raw.isNumber() && Double.isFinite(raw.asDouble()) && raw.asDouble() >= 0, "INVALID_NUMBER");
        return raw.asDouble();
    }

    private static int integer(Jval value, String name) {
        double n = number(value.get(name));
        require((int)n == n, "INVALID_INTEGER");
        return (int)n;
    }

    private static long positiveInteger(Jval value, String name) {
        double n = number(value.get(name));
        require(n > 0 && n < 0x1p53 && (long)n == n, "INVALID_INTEGER");
        return (long)n;
    }
}

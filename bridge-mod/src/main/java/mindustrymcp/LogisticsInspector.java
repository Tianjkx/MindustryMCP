package mindustrymcp;

import arc.func.Boolf;
import arc.struct.Seq;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.type.Liquid;
import mindustry.type.LiquidStack;
import mindustry.world.blocks.defense.turrets.ItemTurret;
import mindustry.world.blocks.defense.turrets.Turret;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.distribution.ItemBridge.ItemBridgeBuild;
import mindustry.world.blocks.distribution.Router;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.blocks.storage.CoreBlock;
import mindustry.world.consumers.Consume;
import mindustry.world.consumers.ConsumeItemFilter;
import mindustry.world.consumers.ConsumeItems;
import mindustry.world.consumers.ConsumeLiquid;
import mindustry.world.consumers.ConsumeLiquidFilter;
import mindustry.world.consumers.ConsumeLiquids;
import mindustry.world.meta.BlockStatus;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** 只读扫描指定阵营的物流异常，并为每项结果附带可追溯证据。 */
public final class LogisticsInspector {
    public static final int DEFAULT_LIMIT = 60;
    public static final int MAX_LIMIT = 200;

    private static final String ORIENTATION = "orientation";
    private static final String MISSING_INPUT = "missing-input";
    private static final String BLOCKED_OUTPUT = "blocked-output";
    private static final String MIXED_ITEMS = "mixed-items";
    private static final String WRONG_LIQUID = "wrong-liquid";
    private static final String DROP_ZONE = "drop-zone";
    private static final String POWER = "power";

    private static final Comparator<Building> BUILDING_ORDER = Comparator
        .comparingInt(Building::tileX)
        .thenComparingInt(Building::tileY)
        .thenComparing(building -> building.block == null ? "" : building.block.name);

    private static final Comparator<DiagnosticEnvelope> DIAGNOSTIC_ORDER = Comparator
        .comparing((DiagnosticEnvelope diagnostic) -> diagnostic.x() == null ? Integer.MIN_VALUE : diagnostic.x())
        .thenComparing(diagnostic -> diagnostic.y() == null ? Integer.MIN_VALUE : diagnostic.y())
        .thenComparing(DiagnosticEnvelope::category)
        .thenComparing(DiagnosticEnvelope::code);

    private LogisticsInspector() {}

    /** 扫描一个阵营，返回至多两百条按坐标稳定排序的诊断。 */
    public static Jval inspect(Team team, int requestedLimit, BridgeDispatcher.SessionSnapshot sessionSnapshot) {
        if (team == null) throw new IllegalArgumentException("team 不能为空。");

        int limit = Math.max(10, Math.min(requestedLimit, MAX_LIMIT));
        String worldSessionId = sessionSnapshot == null ? null : sessionSnapshot.worldSessionId();
        Long tick = sessionSnapshot == null ? null : sessionSnapshot.tick();
        if (tick == null && Vars.state != null && !Vars.state.isMenu()) {
            tick = (long)Vars.state.tick;
        }

        Teams.TeamData teamData = Vars.state == null || Vars.state.teams == null
            ? null
            : Vars.state.teams.get(team);
        boolean scanComplete = Vars.state != null && !Vars.state.isMenu() && Vars.state.teams != null;
        Seq<Building> teamBuildings = teamData == null ? new Seq<>() : teamData.buildings;
        List<Building> buildings = new ArrayList<>();
        Set<ItemBridgeBuild> linkedBridges = new HashSet<>();
        for (Building building : teamBuildings) {
            if (building == null || building.team != team || building.block == null) continue;
            buildings.add(building);
            if (building instanceof ItemBridgeBuild sender) {
                // 按当前出链反查接收端，避免依赖延迟更新的 incoming 或建筑扫描顺序。
                ItemBridgeBuild receiver = validBridgeTarget(sender);
                if (receiver == null) continue;
                linkedBridges.add(sender);
                if (receiver.link == -1) linkedBridges.add(receiver);
            }
        }
        buildings.sort(BUILDING_ORDER);

        // 复用已有电网检查结果，不在物流扫描器内重建 PowerGraph 拓扑。
        Jval powerSnapshot = PowerNetworkInspector.inspect(team, 0);
        Seq<mindustry.world.Tile> spawnTiles = Vars.spawner == null ? new Seq<>() : Vars.spawner.getSpawns();
        float dropZoneRadius = Vars.state == null || Vars.state.rules == null
            ? 0f
            : Vars.state.rules.dropZoneRadius;

        List<DiagnosticEnvelope> diagnostics = new ArrayList<>();
        int drillCount = 0;
        int beltCount = 0;
        int turretCount = 0;
        int crafterCount = 0;

        for (Building building : buildings) {
            if (building.block instanceof Drill) drillCount++;
            if (building.block instanceof Conveyor) beltCount++;
            if (building.block instanceof ItemTurret) turretCount++;
            if (building.block instanceof GenericCrafter) crafterCount++;

            if (building instanceof ItemBridgeBuild bridge) {
                if (!linkedBridges.contains(bridge)) reportInvalidBridge(bridge, team, worldSessionId, tick, diagnostics);
            } else {
                detectOrientation(building, team, worldSessionId, tick, diagnostics);
            }
            detectMissingInputs(building, team, worldSessionId, tick, diagnostics);
            detectBlockedOutput(building, team, worldSessionId, tick, diagnostics);
            detectMixedItems(building, team, worldSessionId, tick, diagnostics);
            detectWrongLiquids(building, team, worldSessionId, tick, diagnostics);
            detectDropZone(building, team, worldSessionId, tick, dropZoneRadius, spawnTiles, diagnostics);
            detectPower(building, team, worldSessionId, tick, powerSnapshot, diagnostics);
        }

        diagnostics.sort(DIAGNOSTIC_ORDER);
        int detectedCount = diagnostics.size();
        int returnedCount = Math.min(detectedCount, limit);
        boolean truncated = returnedCount < detectedCount;
        Jval allDiagnostics = JsonUtil.arr();
        Jval orientationIssues = JsonUtil.arr();
        Jval missingInputs = JsonUtil.arr();
        Jval blockedOutputs = JsonUtil.arr();
        Jval mixedItemFlows = JsonUtil.arr();
        Jval wrongLiquidTypes = JsonUtil.arr();
        Jval dropZoneViolations = JsonUtil.arr();
        Jval drillNoOutput = JsonUtil.arr();
        Jval deadEndBelts = JsonUtil.arr();
        Jval unfedTurrets = JsonUtil.arr();
        Jval powerStarvedBuildings = JsonUtil.arr();

        for (int index = 0; index < returnedCount; index++) {
            DiagnosticEnvelope diagnostic = diagnostics.get(index);
            Jval row = diagnostic.toJson();
            allDiagnostics.add(row);
            if (ORIENTATION.equals(diagnostic.category())) orientationIssues.add(copy(row));
            if (MISSING_INPUT.equals(diagnostic.category())) missingInputs.add(copy(row));
            if (BLOCKED_OUTPUT.equals(diagnostic.category())) blockedOutputs.add(copy(row));
            if (MIXED_ITEMS.equals(diagnostic.category())) mixedItemFlows.add(copy(row));
            if (WRONG_LIQUID.equals(diagnostic.category())) wrongLiquidTypes.add(copy(row));
            if (DROP_ZONE.equals(diagnostic.category())) dropZoneViolations.add(copy(row));
            if ("DRILL_NO_OUTPUT".equals(diagnostic.code())) drillNoOutput.add(copy(row));
            if ("BELT_DEAD_END".equals(diagnostic.code()) || "BELT_HEAD_ON".equals(diagnostic.code())) {
                deadEndBelts.add(copy(row));
            }
            if ("TURRET_NO_AMMO".equals(diagnostic.code())) unfedTurrets.add(copy(row));
            if ("LOW_POWER".equals(diagnostic.code())) powerStarvedBuildings.add(copy(row));
        }

        Jval summary = JsonUtil.obj();
        summary.put("drills", drillCount);
        summary.put("belts", beltCount);
        summary.put("turrets", turretCount);
        summary.put("crafters", crafterCount);
        summary.put("orientationIssueCount", countCategory(diagnostics, ORIENTATION));
        summary.put("missingInputCount", countCategory(diagnostics, MISSING_INPUT));
        summary.put("blockedOutputCount", countCategory(diagnostics, BLOCKED_OUTPUT));
        summary.put("mixedItemFlowCount", countCategory(diagnostics, MIXED_ITEMS));
        summary.put("wrongLiquidTypeCount", countCategory(diagnostics, WRONG_LIQUID));
        summary.put("dropZoneViolationCount", countCategory(diagnostics, DROP_ZONE));
        summary.put("drillNoOutputCount", countCode(diagnostics, "DRILL_NO_OUTPUT"));
        summary.put("deadEndBeltCount", countCode(diagnostics, "BELT_DEAD_END") + countCode(diagnostics, "BELT_HEAD_ON"));
        summary.put("unfedTurretCount", countCode(diagnostics, "TURRET_NO_AMMO"));
        summary.put("powerStarvedCount", countCode(diagnostics, "LOW_POWER"));

        Jval result = JsonUtil.obj();
        result.put("team", team.name);
        result.put("healthy", scanComplete && detectedCount == 0 && !truncated);
        result.put("scanComplete", scanComplete);
        result.put("returnedCount", returnedCount);
        result.put("detectedCount", detectedCount);
        result.put("truncated", truncated);
        result.put("limit", limit);
        result.put("summary", summary);
        result.put("diagnostics", allDiagnostics);
        result.put("orientationIssues", orientationIssues);
        result.put("missingInputs", missingInputs);
        result.put("blockedOutputs", blockedOutputs);
        result.put("mixedItemFlows", mixedItemFlows);
        result.put("wrongLiquidTypes", wrongLiquidTypes);
        result.put("dropZoneViolations", dropZoneViolations);
        result.put("drillNoOutput", drillNoOutput);
        result.put("deadEndBelts", deadEndBelts);
        result.put("unfedTurrets", unfedTurrets);
        result.put("powerStarvedBuildings", powerStarvedBuildings);
        result.put("powerNetworkSnapshot", powerSnapshot);
        return result;
    }

    private static void detectOrientation(
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        List<DiagnosticEnvelope> diagnostics
    ) {
        if (building.block instanceof Drill || building.block instanceof Router || isUnloader(building)) return;

        boolean conveyor = building.block instanceof Conveyor;
        if (!conveyor && (!building.block.rotate || !building.block.outputFacing || !building.block.outputsItems())) return;

        Building front = building.front();
        List<Item> expectedItems = expectedOutputItems(building);
        boolean knownOutputItems = !expectedItems.isEmpty();
        boolean headOn = conveyor
            && front != null
            && front.block instanceof Conveyor
            && ((front.rotation & 3) == ((building.rotation + 2) & 3));
        boolean acceptsOutput = knownOutputItems && front != null && front.team == team
            && staticallyAcceptsOutput(front, building, expectedItems)
            && (front != building);
        String conveyorDiagnostic = conveyor
            ? classifyConveyorOutput(knownOutputItems, front != null, front != null && front.team == team,
                acceptsOutput, headOn, front == building)
            : null;
        if (conveyor && conveyorDiagnostic == null) return;
        if (!conveyor && acceptsOutput) return;

        String code = conveyor ? conveyorDiagnostic : "OUTPUT_DIRECTION_MISMATCH";
        String message = headOn
            ? "传送带前方传送带朝向相反，当前出口无法形成连续物流。"
            : front == null
                ? "当前输出朝向前方没有接收建筑。"
                : front.team != team
                    ? "当前输出朝向指向其他阵营建筑。"
                    : "当前输出朝向前方不接受该建筑可输出的物品。";

        DiagnosticEnvelope envelope = buildOrientationDiagnostic(
            code,
            message,
            building,
            front,
            team,
            worldSessionId,
            tick,
            acceptsOutput,
            expectedItems,
            headOn
        );
        diagnostics.add(envelope);
    }

    /** 构造朝向/断头/对头诊断信封并触发证据引用校验（独立成包级方法便于无头自检）。 */
    static DiagnosticEnvelope buildOrientationDiagnostic(
        String code,
        String message,
        Building building,
        Building front,
        Team team,
        String worldSessionId,
        Long tick,
        boolean acceptsOutput,
        List<Item> expectedItems,
        boolean headOn
    ) {
        DiagnosticEnvelope.Builder issue = issue(
            code,
            DiagnosticEnvelope.Severity.WARNING,
            ORIENTATION,
            building,
            team,
            worldSessionId,
            tick,
            message
        );
        addSource(issue, "rotation", "engine-state", "mindustry.gen.Building", "rotation");
        addSource(issue, "front", "engine-topology", "mindustry.gen.Building", "front");
        addSource(issue, "itemFilter", "engine-contract", "mindustry.world.Block", "acceptsItems/itemFilter");
        List<String> outputSources = addExpectedOutputSources(issue, building);
        fact(issue, "rotationValue", "rotation", Jval.valueOf(building.rotation & 3), "rotation");
        fact(issue, "frontTarget", "frontTarget", buildingValue(front), "front");
        fact(issue, "frontAcceptsOutput", "frontAcceptsOutput", Jval.valueOf(acceptsOutput), "front", "itemFilter");
        fact(issue, "knownOutputItemTypes", "knownOutputItemTypes", itemNames(expectedItems), outputSources.toArray(new String[0]));
        if (headOn) {
            fact(issue, "frontRotation", "frontRotation", Jval.valueOf(front.rotation & 3), "rotation", "front");
        }
        cause(
            issue,
            "OUTPUT_DIRECTION_UNUSABLE",
            DiagnosticEnvelope.Confidence.MEDIUM,
            "当前旋转方向指向无有效接收路径，可能需要调整朝向或接收端配置。",
            "rotationValue",
            "frontTarget",
            "frontAcceptsOutput"
        );
        return issue.build();
    }

    /** 只承认世界中仍存在的同队单向链接，距离、方位、类型及反向互指由引擎判定。 */
    static ItemBridgeBuild validBridgeTarget(ItemBridgeBuild sender) {
        if (sender.link < 0 || Vars.world == null || sender.tile == null || Vars.world.build(sender.pos()) != sender
            || !(sender.block instanceof ItemBridge bridge)) return null;
        if (!(Vars.world.build(sender.link) instanceof ItemBridgeBuild receiver)
            || receiver.team != sender.team || receiver.tile == null || receiver.pos() != sender.link) return null;
        return bridge.linkValid(sender.tile, receiver.tile) ? receiver : null;
    }

    private static void reportInvalidBridge(
        ItemBridgeBuild building,
        Team team,
        String worldSessionId,
        Long tick,
        List<DiagnosticEnvelope> diagnostics
    ) {
        int link = building.link;
        Building target = link < 0 || Vars.world == null ? null : Vars.world.build(link);

        DiagnosticEnvelope.Builder issue = issue(
            "BRIDGE_LINK_INVALID",
            DiagnosticEnvelope.Severity.WARNING,
            ORIENTATION,
            building,
            team,
            worldSessionId,
            tick,
            "桥道没有有效的同阵营桥接目标，当前链路无法确认可用。"
        );
        addSource(issue, "bridgeLink", "engine-state", "mindustry.world.blocks.distribution.ItemBridge.ItemBridgeBuild", "link");
        addSource(issue, "bridgeValidation", "engine-contract", "mindustry.world.blocks.distribution.ItemBridge", "linkValid");
        fact(issue, "bridgeLinkValue", "link", Jval.valueOf(link), "bridgeLink");
        fact(issue, "bridgeTarget", "bridgeTarget", buildingValue(target), "bridgeLink");
        fact(issue, "bridgeLinkValid", "linkValid", Jval.valueOf(false), "bridgeValidation");
        cause(
            issue,
            "BRIDGE_LINK_UNAVAILABLE",
            DiagnosticEnvelope.Confidence.MEDIUM,
            "桥道目标缺失、类型不匹配或超出有效连接条件。",
            "bridgeLinkValue",
            "bridgeTarget",
            "bridgeLinkValid"
        );
        diagnostics.add(issue.build());
    }

    private static void detectMissingInputs(
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        List<DiagnosticEnvelope> diagnostics
    ) {
        if (building.status() != BlockStatus.noInput) return;

        List<String> missing = new ArrayList<>();
        List<String> zeroInventory = new ArrayList<>();
        if (building.block.nonOptionalConsumers != null) {
            for (Consume consumer : building.block.nonOptionalConsumers) {
                if (consumer instanceof ConsumeItems itemConsumer) {
                    for (ItemStack stack : itemConsumer.items) {
                        int amount = building.items == null ? 0 : building.items.get(stack.item);
                        if (amount == 0) {
                            missing.add(stack.item.name);
                            zeroInventory.add("item:" + stack.item.name + "=0");
                        }
                    }
                } else if (consumer instanceof ConsumeItemFilter itemFilter) {
                    List<Item> accepted = acceptedItems(itemFilter.filter);
                    boolean hasAccepted = false;
                    for (Item item : accepted) {
                        if (building.items != null && building.items.get(item) > 0) {
                            hasAccepted = true;
                            break;
                        }
                    }
                    if (!accepted.isEmpty() && !hasAccepted) {
                        missing.add("item-filter:" + itemNamesText(accepted));
                        zeroInventory.add("item-filter:accepted-count=0");
                    }
                } else if (consumer instanceof ConsumeLiquid liquidConsumer) {
                    float amount = building.liquids == null ? 0f : building.liquids.get(liquidConsumer.liquid);
                    if (amount <= 0f) {
                        missing.add(liquidConsumer.liquid.name);
                        zeroInventory.add("liquid:" + liquidConsumer.liquid.name + "=0");
                    }
                } else if (consumer instanceof ConsumeLiquids liquidsConsumer) {
                    for (LiquidStack stack : liquidsConsumer.liquids) {
                        float amount = building.liquids == null ? 0f : building.liquids.get(stack.liquid);
                        if (amount <= 0f) {
                            missing.add(stack.liquid.name);
                            zeroInventory.add("liquid:" + stack.liquid.name + "=0");
                        }
                    }
                } else if (consumer instanceof ConsumeLiquidFilter liquidFilter) {
                    List<Liquid> accepted = acceptedLiquids(liquidFilter.filter);
                    boolean hasAccepted = false;
                    for (Liquid liquid : accepted) {
                        if (building.liquids != null && building.liquids.get(liquid) > 0f) {
                            hasAccepted = true;
                            break;
                        }
                    }
                    if (!accepted.isEmpty() && !hasAccepted) {
                        missing.add("liquid-filter:" + liquidNamesText(accepted));
                        zeroInventory.add("liquid-filter:accepted-amount=0");
                    }
                }
            }
        }

        boolean emptyTurret = false;
        if (building.block instanceof ItemTurret && building instanceof Turret.TurretBuild turretBuild) {
            emptyTurret = turretBuild.totalAmmo <= 0 && !turretBuild.hasAmmo();
            if (emptyTurret) {
                missing.add("ammo");
                zeroInventory.add("ammo:total=0");
            }
        }
        if (missing.isEmpty()) return;

        DiagnosticEnvelope.Builder issue = issue(
            emptyTurret ? "TURRET_NO_AMMO" : "REQUIRED_INPUT_EMPTY",
            DiagnosticEnvelope.Severity.WARNING,
            MISSING_INPUT,
            building,
            team,
            worldSessionId,
            tick,
            emptyTurret
                ? "炮台当前没有可用弹药，且引擎状态为 noInput。"
                : "引擎状态为 noInput，至少一种必需输入当前库存为零。"
        );
        addSource(issue, "engineStatus", "engine-state", "mindustry.gen.Building", "status");
        addSource(issue, "itemInventory", "engine-state", "mindustry.world.modules.ItemModule", "get");
        addSource(issue, "liquidInventory", "engine-state", "mindustry.world.modules.LiquidModule", "get");
        if (emptyTurret) {
            addSource(issue, "turretAmmo", "engine-state", "mindustry.world.blocks.defense.turrets.Turret.TurretBuild", "totalAmmo/hasAmmo");
        }
        fact(issue, "engineStatusValue", "status", Jval.valueOf(building.status().name()), "engineStatus");
        String[] inventoryRefs = emptyTurret
            ? new String[]{"itemInventory", "liquidInventory", "turretAmmo"}
            : new String[]{"itemInventory", "liquidInventory"};
        fact(issue, "missingRequiredInputs", "missingInputs", stringArray(missing), inventoryRefs);
        fact(issue, "zeroInventoryValues", "zeroInventory", stringArray(zeroInventory), inventoryRefs);
        cause(
            issue,
            "UPSTREAM_INPUT_ABSENT",
            DiagnosticEnvelope.Confidence.LOW,
            "当前快照显示必需输入为零且引擎报告 noInput；可能是上游暂时未供给，单次快照不能证明持续断供。",
            "engineStatusValue",
            "missingRequiredInputs",
            "zeroInventoryValues"
        );
        diagnostics.add(issue.build());
    }

    private static void detectBlockedOutput(
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        List<DiagnosticEnvelope> diagnostics
    ) {
        if (building.status() != BlockStatus.noOutput) return;

        List<Item> pendingItems = pendingOutputItems(building);
        if (pendingItems.isEmpty()) return;
        List<Building> receivers = outputReceivers(building);
        boolean anyReceiverAccepts = false;
        for (Building receiver : receivers) {
            if (receiver == null) continue;
            if (acceptsAny(receiver, building, pendingItems)) {
                anyReceiverAccepts = true;
                break;
            }
        }
        if (anyReceiverAccepts) return;

        String code = building.block instanceof Drill
            ? "DRILL_NO_OUTPUT"
            : "OUTPUT_BLOCKED";
        DiagnosticEnvelope.Builder issue = issue(
            code,
            DiagnosticEnvelope.Severity.WARNING,
            BLOCKED_OUTPUT,
            building,
            team,
            worldSessionId,
            tick,
            "引擎报告 noOutput，输出已有积压，且当前可达下游没有接收这些物品。"
        );
        addSource(issue, "engineStatus", "engine-state", "mindustry.gen.Building", "status");
        addSource(issue, "downstream", "engine-topology", "mindustry.gen.Building", "proximity/front/acceptItem");
        List<String> outputSources = addPendingOutputSources(issue, building);
        fact(issue, "engineStatusValue", "status", Jval.valueOf(building.status().name()), "engineStatus");
        fact(issue, "pendingOutputItems", "pendingOutputItems", itemNames(pendingItems), outputSources.toArray(new String[0]));
        fact(issue, "downstreamReceivers", "downstreamReceivers", buildingsValue(receivers), "downstream");
        fact(issue, "downstreamAcceptedOutput", "downstreamAcceptedOutput", Jval.valueOf(false), "downstream");
        cause(
            issue,
            "OUTPUT_PATH_REJECTED",
            DiagnosticEnvelope.Confidence.MEDIUM,
            "现有下游都无法接收积压物品，可能是接收端满载、类型限制或物流路径中断。",
            "engineStatusValue",
            "pendingOutputItems",
            "downstreamReceivers",
            "downstreamAcceptedOutput"
        );
        diagnostics.add(issue.build());
    }

    private static void detectMixedItems(
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        List<DiagnosticEnvelope> diagnostics
    ) {
        if (building.items == null || building.items.total() == 0 || building.block instanceof Router
            || building.block instanceof Drill || building.block instanceof CoreBlock || isUnloader(building)) return;

        List<Item> exactInputs = new ArrayList<>();
        List<Boolf<Item>> filters = new ArrayList<>();
        Set<String> expectationSources = new LinkedHashSet<>();
        boolean hasExplicitExpectation = false;
        if (building.block.nonOptionalConsumers != null) {
            for (Consume consumer : building.block.nonOptionalConsumers) {
                if (consumer instanceof ConsumeItems itemConsumer) {
                    hasExplicitExpectation = true;
                    expectationSources.add("itemRecipe");
                    for (ItemStack stack : itemConsumer.items) exactInputs.add(stack.item);
                } else if (consumer instanceof ConsumeItemFilter itemFilter) {
                    hasExplicitExpectation = true;
                    expectationSources.add("itemFilter");
                    filters.add(itemFilter.filter);
                }
            }
        }

        if (building instanceof ItemTurret.ItemTurretBuild && building.block instanceof ItemTurret itemTurret) {
            hasExplicitExpectation = true;
            expectationSources.add("turretAmmoTypes");
            for (Item item : Vars.content.items()) {
                if (itemTurret.ammoTypes.containsKey(item)) exactInputs.add(item);
            }
        }
        if (building instanceof mindustry.world.blocks.distribution.Sorter.SorterBuild sorterBuild
            && sorterBuild.sortItem != null) {
            hasExplicitExpectation = true;
            expectationSources.add("sorterFilter");
            exactInputs.add(sorterBuild.sortItem);
        }
        if (!hasExplicitExpectation) return;

        Set<Item> allowed = new LinkedHashSet<>(exactInputs);
        List<Item> outputs = crafterOutputs(building);
        allowed.addAll(outputs);
        if (!outputs.isEmpty()) expectationSources.add("crafterOutput");
        List<String> unexpected = new ArrayList<>();
        List<String> observed = new ArrayList<>();
        building.items.each((item, amount) -> {
            if (amount <= 0) return;
            observed.add(item.name + "=" + amount);
            boolean accepted = allowed.contains(item);
            if (!accepted) {
                for (Boolf<Item> filter : filters) {
                    if (filter != null && filter.get(item)) {
                        accepted = true;
                        break;
                    }
                }
            }
            if (!accepted) unexpected.add(item.name + "=" + amount);
        });
        if (unexpected.isEmpty()) return;

        DiagnosticEnvelope.Builder issue = issue(
            "ITEM_TYPE_MISMATCH",
            DiagnosticEnvelope.Severity.WARNING,
            MIXED_ITEMS,
            building,
            team,
            worldSessionId,
            tick,
            "当前库存含有不属于该建筑明确输入配方或筛选器的物品。"
        );
        addSource(issue, "itemInventory", "engine-state", "mindustry.world.modules.ItemModule", "each/get");
        addExpectationSources(issue, expectationSources);
        fact(issue, "observedItems", "observedItems", stringArray(observed), "itemInventory");
        String[] expectedRefs = expectationSources.toArray(new String[0]);
        fact(issue, "unexpectedItems", "unexpectedItems", stringArray(unexpected), mergeRefs("itemInventory", expectedRefs));
        fact(issue, "expectedItems", "expectedItems", itemNames(new ArrayList<>(allowed)), expectedRefs);
        diagnostics.add(issue.build());
    }

    private static void detectWrongLiquids(
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        List<DiagnosticEnvelope> diagnostics
    ) {
        if (building.liquids == null || building.liquids.currentAmount() <= 0f) return;

        Set<Liquid> expected = new LinkedHashSet<>();
        if (building.block.nonOptionalConsumers != null) {
            for (Consume consumer : building.block.nonOptionalConsumers) {
                if (consumer instanceof ConsumeLiquid liquidConsumer) {
                    expected.add(liquidConsumer.liquid);
                } else if (consumer instanceof ConsumeLiquids liquidsConsumer) {
                    for (LiquidStack stack : liquidsConsumer.liquids) expected.add(stack.liquid);
                } else if (consumer instanceof ConsumeLiquidFilter liquidFilter) {
                    expected.addAll(acceptedLiquids(liquidFilter.filter));
                }
            }
        }
        if (expected.isEmpty()) return;

        Set<Liquid> legitimateOutputs = new LinkedHashSet<>();
        if (building.block instanceof GenericCrafter crafter) {
            if (crafter.outputLiquid != null) legitimateOutputs.add(crafter.outputLiquid.liquid);
            if (crafter.outputLiquids != null) {
                for (LiquidStack stack : crafter.outputLiquids) legitimateOutputs.add(stack.liquid);
            }
        }

        List<String> observed = new ArrayList<>();
        List<String> unexpected = new ArrayList<>();
        building.liquids.each((liquid, ignoredAmount) -> {
            float amount = building.liquids.get(liquid);
            if (amount <= 0f) return;
            observed.add(liquid.name + "=" + round2(amount));
            if (!expected.contains(liquid) && !legitimateOutputs.contains(liquid)) {
                unexpected.add(liquid.name + "=" + round2(amount));
            }
        });
        for (Liquid liquid : expected) {
            building.liquids.get(liquid);
        }
        if (unexpected.isEmpty()) return;

        DiagnosticEnvelope.Builder issue = issue(
            "LIQUID_TYPE_MISMATCH",
            DiagnosticEnvelope.Severity.WARNING,
            WRONG_LIQUID,
            building,
            team,
            worldSessionId,
            tick,
            "液体模块中存在不属于该建筑明确输入类型或已声明输出类型的库存。"
        );
        addSource(issue, "liquidInventory", "engine-state", "mindustry.world.modules.LiquidModule", "each/get");
        addSource(issue, "liquidExpectation", "engine-content", "mindustry.world.Block", "nonOptionalConsumers");
        fact(issue, "observedLiquids", "observedLiquids", stringArray(observed), "liquidInventory");
        fact(issue, "unexpectedLiquids", "unexpectedLiquids", stringArray(unexpected), "liquidInventory", "liquidExpectation");
        fact(issue, "expectedLiquids", "expectedLiquids", liquidNames(new ArrayList<>(expected)), "liquidExpectation");
        diagnostics.add(issue.build());
    }

    private static void detectDropZone(
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        float radius,
        Seq<mindustry.world.Tile> spawns,
        List<DiagnosticEnvelope> diagnostics
    ) {
        if (radius <= 0f || spawns == null || spawns.isEmpty()) return;

        // Rules.dropZoneRadius 的单位是世界像素（1 tile = Vars.tilesize），必须与格坐标统一单位。
        float radiusTiles = radius / Vars.tilesize;
        mindustry.world.Tile intersectingSpawn = null;
        float closestDistance = Float.POSITIVE_INFINITY;
        float halfSize = building.block.size / 2f;
        for (mindustry.world.Tile spawn : spawns) {
            if (spawn == null) continue;
            float dx = Math.max(0f, Math.abs(building.tileX() - spawn.x) - halfSize);
            float dy = Math.max(0f, Math.abs(building.tileY() - spawn.y) - halfSize);
            float distanceSquared = dx * dx + dy * dy;
            if (distanceSquared <= radiusTiles * radiusTiles && distanceSquared < closestDistance) {
                closestDistance = distanceSquared;
                intersectingSpawn = spawn;
            }
        }
        if (intersectingSpawn == null) return;

        DiagnosticEnvelope.Builder issue = issue(
            "BUILDING_INTERSECTS_DROP_ZONE",
            DiagnosticEnvelope.Severity.WARNING,
            DROP_ZONE,
            building,
            team,
            worldSessionId,
            tick,
            "建筑占地与 Rules.dropZoneRadius 定义的刷怪禁建圆相交。"
        );
        addSource(issue, "dropZoneRule", "engine-rule", "mindustry.game.Rules", "dropZoneRadius");
        addSource(issue, "spawnTiles", "engine-state", "mindustry.ai.WaveSpawner", "getSpawns");
        addSource(issue, "buildingFootprint", "engine-state", "mindustry.world.Block", "size");
        fact(issue, "dropZoneRadius", "dropZoneRadius", Jval.valueOf(radius), "dropZoneRule");
        fact(issue, "dropZoneRadiusTiles", "dropZoneRadiusTiles", Jval.valueOf(radiusTiles), "dropZoneRule");
        fact(issue, "spawnCoordinate", "spawn", tileValue(intersectingSpawn), "spawnTiles");
        fact(issue, "buildingFootprintSize", "buildingSize", Jval.valueOf(building.block.size), "buildingFootprint");
        fact(
            issue,
            "footprintDistanceToSpawn",
            "footprintDistanceToSpawn",
            Jval.valueOf((float)Math.sqrt(closestDistance)),
            "spawnTiles",
            "buildingFootprint"
        );
        diagnostics.add(issue.build());
    }

    private static void detectPower(
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        Jval powerSnapshot,
        List<DiagnosticEnvelope> diagnostics
    ) {
        if (!(building.block instanceof GenericCrafter) || !building.block.hasPower
            || building.power == null || building.power.status >= 0.25f) return;

        int graphId = building.power.graph == null ? -1 : building.power.graph.getID();
        DiagnosticEnvelope.Builder issue = issue(
            "LOW_POWER",
            DiagnosticEnvelope.Severity.WARNING,
            POWER,
            building,
            team,
            worldSessionId,
            tick,
            "工厂当前供电效率低于 0.25；这是单次快照，不代表持续断电。"
        );
        addSource(issue, "buildingPower", "engine-state", "mindustry.world.modules.PowerModule", "status/graph");
        addSource(issue, "powerInspector", "computed-engine-snapshot", "mindustrymcp.PowerNetworkInspector", "inspect");
        fact(issue, "powerStatus", "powerStatus", Jval.valueOf(building.power.status), "buildingPower");
        fact(issue, "powerGraphId", "powerGraphId", Jval.valueOf(graphId), "buildingPower");
        fact(issue, "powerNetworkSnapshot", "powerNetworkSnapshot", powerNetworkFor(powerSnapshot, graphId), "powerInspector");
        cause(
            issue,
            "POWER_SUPPLY_LOW_AT_SNAPSHOT",
            DiagnosticEnvelope.Confidence.LOW,
            "当前工厂效率偏低，可能与所在电网供需不足有关；需结合连续采样确认是否持续。",
            "powerStatus",
            "powerGraphId",
            "powerNetworkSnapshot"
        );
        diagnostics.add(issue.build());
    }

    private static List<Item> expectedOutputItems(Building building) {
        Set<Item> items = new LinkedHashSet<>();
        if (building instanceof Conveyor.ConveyorBuild conveyorBuild && conveyorBuild.ids != null) {
            int length = Math.max(0, Math.min(conveyorBuild.len, conveyorBuild.ids.length));
            for (int index = 0; index < length; index++) {
                Item item = conveyorBuild.ids[index];
                if (item != null) items.add(item);
            }
        }
        items.addAll(crafterOutputs(building));
        if (items.isEmpty() && building.items != null) {
            building.items.each((item, amount) -> {
                if (amount > 0) items.add(item);
            });
        }
        return new ArrayList<>(items);
    }

    private static List<Item> crafterOutputs(Building building) {
        Set<Item> items = new LinkedHashSet<>();
        if (building.block instanceof GenericCrafter crafter) {
            if (crafter.outputItem != null) items.add(crafter.outputItem.item);
            if (crafter.outputItems != null) {
                for (ItemStack stack : crafter.outputItems) {
                    if (stack != null && stack.item != null) items.add(stack.item);
                }
            }
        }
        return new ArrayList<>(items);
    }

    private static List<Item> pendingOutputItems(Building building) {
        Set<Item> pending = new LinkedHashSet<>();
        if (building instanceof Conveyor.ConveyorBuild conveyorBuild && conveyorBuild.ids != null) {
            int length = Math.max(0, Math.min(conveyorBuild.len, conveyorBuild.ids.length));
            for (int index = 0; index < length; index++) {
                Item item = conveyorBuild.ids[index];
                if (item != null) pending.add(item);
            }
        }
        List<Item> crafterProducts = crafterOutputs(building);
        if (building.items != null) {
            building.items.each((item, amount) -> {
                if (amount > 0 && (crafterProducts.isEmpty() || crafterProducts.contains(item))) pending.add(item);
            });
        }
        if (building instanceof GenericCrafter.GenericCrafterBuild crafterBuild
            && crafterBuild.outputAccumulator != null) {
            for (int index = 0; index < crafterBuild.outputAccumulator.length && index < crafterProducts.size(); index++) {
                if (crafterBuild.outputAccumulator[index] > 0f) pending.add(crafterProducts.get(index));
            }
        }
        return new ArrayList<>(pending);
    }

    private static List<Building> outputReceivers(Building building) {
        List<Building> receivers = new ArrayList<>();
        boolean directionalOutput = !(building.block instanceof Drill)
            && !(building.block instanceof Router)
            && !isUnloader(building)
            && (building.block.outputFacing || building.block instanceof Conveyor);
        if (directionalOutput) {
            if (building.front() != null) receivers.add(building.front());
            return receivers;
        }
        if (building.proximity != null) {
            for (Building nearby : building.proximity) {
                if (nearby != null && nearby != building) receivers.add(nearby);
            }
        }
        receivers.sort(BUILDING_ORDER);
        return receivers;
    }

    private static boolean acceptsAny(Building receiver, Building source, List<Item> items) {
        if (receiver == null || receiver.team != source.team || items.isEmpty()) return false;
        for (Item item : items) {
            if (receiver.acceptItem(source, item)) return true;
        }
        return false;
    }

    /** 只读取接收端静态物品契约；运行时库存容量不属于拓扑判定。 */
    private static boolean staticallyAcceptsOutput(Building receiver, Building source, List<Item> items) {
        if (receiver == null || source == null || receiver == source || receiver.team != source.team
            || items.isEmpty() || !receiver.block.acceptsItems) return false;
        if (receiver.block instanceof Conveyor) {
            // 同向串联和合法转弯/侧向汇入均可达；仅反向对顶由调用方单独诊断。
            return true;
        }
        return staticFilterAcceptsAny(receiver.block.acceptsItems, receiver.block.itemFilter, items);
    }

    /**
     * 判定接收端静态物品契约：在 Mindustry 160.9 中，核心、交叉器、路由器、桥梁与容器等
     * 通用物流/存储方块的 itemFilter 为全 false 数组（并非 null），仅带消费配方的方块才会置 true；
     * 因此仅当 itemFilter 至少存在一个 true 项时才视为静态物品白名单过滤。
     */
    static boolean staticFilterAcceptsAny(boolean acceptsItems, boolean[] itemFilter, List<Item> items) {
        if (!acceptsItems || items.isEmpty()) return false;
        if (itemFilter == null) return true;
        boolean hasWhitelist = false;
        for (boolean allowed : itemFilter) {
            if (allowed) {
                hasWhitelist = true;
                break;
            }
        }
        if (!hasWhitelist) return true;
        for (Item item : items) {
            if (item != null && item.id >= 0 && item.id < itemFilter.length && itemFilter[item.id]) {
                return true;
            }
        }
        return false;
    }

    static String classifyConveyorOutput(
        boolean knownItems,
        boolean frontExists,
        boolean sameTeam,
        boolean staticReceiverAccepts,
        boolean headOn,
        boolean selfLoop
    ) {
        if (headOn) return "BELT_HEAD_ON";
        if (!knownItems && frontExists && sameTeam && !selfLoop) return null;
        if (frontExists && sameTeam && staticReceiverAccepts && !selfLoop) return null;
        return "BELT_DEAD_END";
    }

    private static List<Item> acceptedItems(Boolf<Item> filter) {
        List<Item> accepted = new ArrayList<>();
        if (filter == null || Vars.content == null) return accepted;
        for (Item item : Vars.content.items()) {
            if (filter.get(item)) accepted.add(item);
        }
        return accepted;
    }

    private static List<Liquid> acceptedLiquids(Boolf<Liquid> filter) {
        List<Liquid> accepted = new ArrayList<>();
        if (filter == null || Vars.content == null) return accepted;
        for (Liquid liquid : Vars.content.liquids()) {
            if (filter.get(liquid)) accepted.add(liquid);
        }
        return accepted;
    }

    private static boolean isUnloader(Building building) {
        String name = building.block == null ? "" : building.block.name.toLowerCase(Locale.ROOT);
        String type = building.block == null ? "" : building.block.getClass().getSimpleName().toLowerCase(Locale.ROOT);
        return name.contains("unloader") || type.contains("unloader");
    }

    private static Jval powerNetworkFor(Jval powerSnapshot, int graphId) {
        Jval networks = powerSnapshot == null ? null : powerSnapshot.get("powerNetworks");
        if (networks == null || !networks.isArray()) return Jval.NULL;
        for (int index = 0; index < networks.asArray().size; index++) {
            Jval network = networks.asArray().get(index);
            if (network != null && network.getInt("graphId", -1) == graphId) {
                return copy(network);
            }
        }
        return Jval.NULL;
    }

    private static List<String> addExpectedOutputSources(DiagnosticEnvelope.Builder issue, Building building) {
        List<String> refs = new ArrayList<>();
        if (building.block instanceof GenericCrafter) {
            addSource(issue, "crafterOutput", "engine-content", "mindustry.world.blocks.production.GenericCrafter", "outputItem/outputItems");
            refs.add("crafterOutput");
        }
        if (building instanceof Conveyor.ConveyorBuild) {
            addSource(issue, "conveyorOutput", "engine-state", "mindustry.world.blocks.distribution.Conveyor.ConveyorBuild", "ids/len");
            refs.add("conveyorOutput");
        }
        if (building.items != null && (building.block instanceof Drill || refs.isEmpty())) {
            addSource(issue, "itemInventory", "engine-state", "mindustry.world.modules.ItemModule", "each/get");
            refs.add("itemInventory");
        }
        if (refs.isEmpty()) {
            addSource(issue, "blockOutput", "engine-content", "mindustry.world.Block", "outputsItems");
            refs.add("blockOutput");
        }
        return refs;
    }

    private static List<String> addPendingOutputSources(DiagnosticEnvelope.Builder issue, Building building) {
        List<String> refs = new ArrayList<>();
        if (building.items != null) {
            addSource(issue, "itemInventory", "engine-state", "mindustry.world.modules.ItemModule", "each/get");
            refs.add("itemInventory");
        }
        if (building instanceof Conveyor.ConveyorBuild) {
            addSource(issue, "conveyorInventory", "engine-state", "mindustry.world.blocks.distribution.Conveyor.ConveyorBuild", "ids/len");
            refs.add("conveyorInventory");
        }
        if (building instanceof GenericCrafter.GenericCrafterBuild) {
            addSource(issue, "crafterAccumulator", "engine-state", "mindustry.world.blocks.production.GenericCrafter.GenericCrafterBuild", "outputAccumulator");
            refs.add("crafterAccumulator");
            addSource(issue, "crafterOutput", "engine-content", "mindustry.world.blocks.production.GenericCrafter", "outputItem/outputItems");
            refs.add("crafterOutput");
        }
        if (refs.isEmpty()) {
            addSource(issue, "blockOutput", "engine-content", "mindustry.world.Block", "outputsItems");
            refs.add("blockOutput");
        }
        return refs;
    }

    private static void addExpectationSources(DiagnosticEnvelope.Builder issue, Set<String> sourceIds) {
        if (sourceIds.contains("itemRecipe")) {
            addSource(issue, "itemRecipe", "engine-content", "mindustry.world.consumers.ConsumeItems", "items");
        }
        if (sourceIds.contains("itemFilter")) {
            addSource(issue, "itemFilter", "engine-content", "mindustry.world.consumers.ConsumeItemFilter", "filter");
        }
        if (sourceIds.contains("turretAmmoTypes")) {
            addSource(issue, "turretAmmoTypes", "engine-content", "mindustry.world.blocks.defense.turrets.ItemTurret", "ammoTypes");
        }
        if (sourceIds.contains("sorterFilter")) {
            addSource(issue, "sorterFilter", "engine-state", "mindustry.world.blocks.distribution.Sorter.SorterBuild", "sortItem");
        }
        if (sourceIds.contains("crafterOutput")) {
            addSource(issue, "crafterOutput", "engine-content", "mindustry.world.blocks.production.GenericCrafter", "outputItem/outputItems");
        }
    }

    private static String[] mergeRefs(String leading, String[] remaining) {
        String[] refs = new String[remaining.length + 1];
        refs[0] = leading;
        System.arraycopy(remaining, 0, refs, 1, remaining.length);
        return refs;
    }

    private static DiagnosticEnvelope.Builder issue(
        String code,
        DiagnosticEnvelope.Severity severity,
        String category,
        Building building,
        Team team,
        String worldSessionId,
        Long tick,
        String message
    ) {
        return DiagnosticEnvelope.builder()
            .code(code)
            .severity(severity)
            .category(category)
            .x(building.tileX())
            .y(building.tileY())
            .block(building.block.name)
            .team(team.name)
            .worldSessionId(worldSessionId)
            .tick(tick)
            .message(message);
    }

    private static void addSource(
        DiagnosticEnvelope.Builder issue,
        String id,
        String kind,
        String owner,
        String member
    ) {
        issue.evidenceSource(new DiagnosticEnvelope.EvidenceSource(id, kind, owner, member));
    }

    private static void fact(
        DiagnosticEnvelope.Builder issue,
        String id,
        String name,
        Jval value,
        String... sourceRefs
    ) {
        issue.confirmedFact(new DiagnosticEnvelope.ConfirmedFact(id, name, value, List.of(sourceRefs)));
    }

    private static void cause(
        DiagnosticEnvelope.Builder issue,
        String code,
        DiagnosticEnvelope.Confidence confidence,
        String claim,
        String... factRefs
    ) {
        issue.suspectedCause(new DiagnosticEnvelope.SuspectedCause(code, confidence, claim, List.of(factRefs)));
    }

    private static Jval buildingValue(Building building) {
        if (building == null) return Jval.NULL;
        Jval value = JsonUtil.obj();
        value.put("x", building.tileX());
        value.put("y", building.tileY());
        value.put("block", building.block == null ? "" : building.block.name);
        value.put("team", building.team == null ? "" : building.team.name);
        return value;
    }

    private static Jval buildingsValue(List<Building> buildings) {
        Jval values = JsonUtil.arr();
        for (Building building : buildings) values.add(buildingValue(building));
        return values;
    }

    private static Jval tileValue(mindustry.world.Tile tile) {
        if (tile == null) return Jval.NULL;
        Jval value = JsonUtil.obj();
        value.put("x", tile.x);
        value.put("y", tile.y);
        return value;
    }

    private static Jval itemNames(List<Item> items) {
        Jval values = JsonUtil.arr();
        for (Item item : items) {
            if (item != null) values.add(item.name);
        }
        return values;
    }

    private static Jval liquidNames(List<Liquid> liquids) {
        Jval values = JsonUtil.arr();
        for (Liquid liquid : liquids) {
            if (liquid != null) values.add(liquid.name);
        }
        return values;
    }

    private static String itemNamesText(List<Item> items) {
        List<String> names = new ArrayList<>();
        for (Item item : items) names.add(item.name);
        return String.join(",", names);
    }

    private static String liquidNamesText(List<Liquid> liquids) {
        List<String> names = new ArrayList<>();
        for (Liquid liquid : liquids) names.add(liquid.name);
        return String.join(",", names);
    }

    private static Jval stringArray(List<String> values) {
        Jval array = JsonUtil.arr();
        for (String value : values) array.add(value);
        return array;
    }

    private static Jval copy(Jval value) {
        return Jval.read(value.toString(Jval.Jformat.plain));
    }

    private static int countCategory(List<DiagnosticEnvelope> diagnostics, String category) {
        int count = 0;
        for (DiagnosticEnvelope diagnostic : diagnostics) {
            if (category.equals(diagnostic.category())) count++;
        }
        return count;
    }

    private static int countCode(List<DiagnosticEnvelope> diagnostics, String code) {
        int count = 0;
        for (DiagnosticEnvelope diagnostic : diagnostics) {
            if (code.equals(diagnostic.code())) count++;
        }
        return count;
    }

    private static float round2(float value) {
        return Math.round(value * 100f) / 100f;
    }
}

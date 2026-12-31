package mindustrymcp;

import arc.struct.IntSet;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.entities.units.BuildPlan;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.gen.Player;
import mindustry.gen.Unit;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.type.Liquid;
import mindustry.type.LiquidStack;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.consumers.Consume;
import mindustry.world.consumers.ConsumePower;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** 只读读取已建成生产建筑的运行态，并单独读取本地玩家单位的未完工建造队列。 */
public final class FactoryStatusReader {
    private static final float EPSILON = 0.0001f;

    private FactoryStatusReader() {}

    /** 按地图坐标稳定排序并返回已建成生产建筑的实时状态。 */
    public static Jval readFactories() {
        Jval result = JsonUtil.arr();
        if (Vars.world == null) return result;

        List<Building> factories = new ArrayList<>();
        if (Vars.state != null && Vars.state.teams != null) {
            // 使用 TeamData.buildings 而非 Groups.build：避免空闲休眠建筑从 Groups.build 移除导致漏计。
            IntSet seenIds = new IntSet();
            for (Team team : Team.all) {
                Teams.TeamData teamData = Vars.state.teams.getOrNull(team);
                if (teamData == null || teamData.buildings == null) continue;
                for (Building building : teamData.buildings) {
                    if (building == null || !seenIds.add(building.id)) continue;
                    if (isFactory(building)) factories.add(building);
                }
            }
        }
        factories.sort(
            Comparator.comparingInt((Building building) -> building.tileY())
                .thenComparingInt(building -> building.tileX())
                .thenComparing(building -> building.block.name)
        );

        for (Building building : factories) {
            result.add(readFactory(building));
        }
        return result;
    }

    /** 只读返回本地玩家单位队列中尚未完成的建造计划。 */
    public static Jval readPendingPlans() {
        Jval result = JsonUtil.obj();
        Jval plansResult = JsonUtil.arr();
        result.put("available", false);
        result.put("pendingPlans", plansResult);

        Player player = Vars.player;
        Unit unit = player == null ? null : player.unit();
        if (unit == null) {
            result.put("reason", "no_local_player_unit");
            result.put("pendingPlanCount", 0);
            return result;
        }

        result.put("available", true);
        result.put("reason", Jval.NULL);
        result.put("unitId", unit.id());
        int pendingCount = 0;
        if (unit.plans != null) {
            for (BuildPlan plan : unit.plans) {
                if (plan == null || plan.isDone()) continue;

                Jval row = JsonUtil.obj();
                row.put("x", plan.x);
                row.put("y", plan.y);
                row.put("rotation", plan.rotation);
                row.put("kind", plan.breaking ? "break" : "place");
                row.put("breaking", plan.breaking);
                row.put("block", plan.block == null ? Jval.NULL : Jval.valueOf(plan.block.name));
                putNullableFloat(row, "progress", plan.progress);
                plansResult.add(row);
                pendingCount++;
            }
        }
        result.put("pendingPlanCount", pendingCount);
        return result;
    }

    private static boolean isFactory(Building building) {
        if (building == null || building.block == null) return false;
        if (building instanceof GenericCrafter.GenericCrafterBuild || building instanceof Drill.DrillBuild) {
            return true;
        }
        if (building.block.category == null) return false;
        String category = building.block.category.name();
        return "production".equals(category) || "crafting".equals(category);
    }

    private static Jval readFactory(Building building) {
        Jval result = JsonUtil.obj();
        result.put("block", building.block.name);
        result.put("displayName", building.block.localizedName);
        result.put("team", building.team == null ? Jval.NULL : Jval.valueOf(building.team.name));
        result.put("x", building.tileX());
        result.put("y", building.tileY());
        result.put("factoryKind", factoryKind(building));

        StateResult state = classify(building, null, null);
        result.put("state", state.state);
        result.put("stateReason", state.reason);
        result.put("enabled", building.enabled);
        putNullableFloat(result, "efficiency", building.efficiency);
        putNullableFloat(result, "optionalEfficiency", building.optionalEfficiency);
        putNullableFloat(result, "potentialEfficiency", building.potentialEfficiency);
        putNullableFloat(result, "powerStatus", building.power == null ? null : building.power.status);

        Float progress = null;
        Float totalProgress = null;
        Float warmup = null;
        if (building instanceof GenericCrafter.GenericCrafterBuild crafter) {
            progress = crafter.progress;
            totalProgress = crafter.totalProgress;
            warmup = crafter.warmup;
        } else if (building instanceof Drill.DrillBuild drill) {
            progress = drill.progress;
            warmup = drill.warmup;
        }
        putNullableFloat(result, "progress", progress);
        putNullableFloat(result, "totalProgress", totalProgress);
        putNullableFloat(result, "warmup", warmup);

        result.put("itemCapacity", building.items == null || !building.block.hasItems
            ? Jval.NULL : Jval.valueOf(building.block.itemCapacity));
        result.put("liquidCapacity", building.liquids == null || !building.block.hasLiquids
            ? Jval.NULL : Jval.valueOf(building.block.liquidCapacity));
        result.put("items", readItems(building));
        result.put("liquids", readLiquids(building));

        RateResult rates = readOutputRates(building);
        result.put("outputRates", rates.rates == null ? Jval.NULL : rates.rates);
        result.put("outputRateBasis", rates.basis == null ? Jval.NULL : Jval.valueOf(rates.basis));
        return result;
    }

    /** 产线要求运行判定和必需消费证据同时成立。全图状态仍沿用原有分类顺序。 */
    record Operation(String state, boolean inputsKnown, boolean inputsSatisfied,
                     boolean powerRequired, boolean powerKnown, boolean powerSatisfied) {}

    static Operation operation(Building building) {
        InputResult input = checkRequiredInputs(building);
        PowerResult power = checkRequiredPower(building);
        StateResult state = classify(building, input, power);
        Consume[] consumers = building.block.consumers;
        Consume[] required = building.block.nonOptionalConsumers;
        boolean known = consumers != null && required != null;
        if (known) {
            for (Consume consumer : consumers) if (consumer == null) known = false;
            for (Consume need : required) {
                boolean found = false;
                for (Consume consumer : consumers) if (consumer == need) found = true;
                if (!found || need == null || need.optional) known = false;
            }
        }
        boolean needsPower = building.block.consPower != null || power != PowerResult.NONE
            || building.block.hasPower && building.block.consumesPower;
        boolean inputsKnown = known && input.known;
        boolean powerKnown = known && power != PowerResult.UNKNOWN && (!needsPower || power != PowerResult.NONE);
        return new Operation(state.state, inputsKnown, inputsKnown && !input.missing, needsPower, powerKnown,
            powerKnown && power != PowerResult.STARVED);
    }

    private static StateResult classify(Building building, InputResult input, PowerResult power) {
        if (!building.enabled) return new StateResult("DISABLED", "建筑已禁用");

        boolean crafter = building instanceof GenericCrafter.GenericCrafterBuild
            && building.block instanceof GenericCrafter;
        boolean drill = building instanceof Drill.DrillBuild && building.block instanceof Drill;
        if (!crafter && !drill) return new StateResult("UNKNOWN", "该生产建筑类型没有已核实的运行判定规则");

        if (crafter && !((GenericCrafter.GenericCrafterBuild) building).shouldConsume()) {
            return new StateResult("OUTPUT_FULL", "配方产出缓冲已满，建筑暂停消耗");
        }
        if (drill) {
            Drill.DrillBuild drillBuild = (Drill.DrillBuild) building;
            if (building.items != null && building.block.itemCapacity > 0
                && building.items.total() >= building.block.itemCapacity) {
                return new StateResult("OUTPUT_FULL", "钻头物品缓冲已满");
            }
            if (drillBuild.dominantItem == null) return new StateResult("IDLE", "钻头当前没有可开采矿物");
        }

        if (input == null) input = checkRequiredInputs(building);
        if (input.missing) return new StateResult("MISSING_INPUT", "至少一种必需输入消费当前未满足");

        if (power == null) power = checkRequiredPower(building);
        if (power == PowerResult.STARVED) return new StateResult("POWER_STARVED", "必需电力消费的满足率低于 1");

        if (Float.isFinite(building.efficiency) && building.efficiency > EPSILON) {
            return new StateResult("RUNNING", "当前引擎效率大于 0");
        }
        if (!input.known || power == PowerResult.UNKNOWN) {
            return new StateResult("UNKNOWN", "引擎效率为 0，且无法确认停产原因");
        }
        return new StateResult("IDLE", "已核实类型当前没有有效生产推进");
    }

    private static InputResult checkRequiredInputs(Building building) {
        Consume[] consumers = building.block.consumers;
        if (consumers == null) return new InputResult(false, true);
        for (Consume consumer : consumers) {
            if (consumer == null || consumer.optional || consumer instanceof ConsumePower) continue;
            try {
                float efficiency = consumer.efficiency(building);
                if (!Float.isFinite(efficiency)) return new InputResult(false, false);
                if (efficiency < 1f - EPSILON) return new InputResult(true, true);
            } catch (RuntimeException ignored) {
                return new InputResult(false, false);
            }
        }
        return new InputResult(false, true);
    }

    private static PowerResult checkRequiredPower(Building building) {
        Consume[] consumers = building.block.consumers;
        if (consumers == null) return PowerResult.NONE;
        boolean requiredPower = false;
        for (Consume consumer : consumers) {
            if (consumer instanceof ConsumePower && !consumer.optional) {
                requiredPower = true;
                break;
            }
        }
        if (!requiredPower) return PowerResult.NONE;
        if (building.power == null || !Float.isFinite(building.power.status)) return PowerResult.UNKNOWN;
        return building.power.status < 1f - EPSILON ? PowerResult.STARVED : PowerResult.SATISFIED;
    }

    private static Jval readItems(Building building) {
        Jval result = JsonUtil.arr();
        if (building.items == null) return result;
        Map<String, Integer> amounts = new TreeMap<>();
        building.items.each((Item item, int amount) -> {
            if (item != null && amount > 0) amounts.put(item.name, amount);
        });
        for (Map.Entry<String, Integer> entry : amounts.entrySet()) {
            Jval row = JsonUtil.obj();
            row.put("item", entry.getKey());
            row.put("amount", entry.getValue());
            result.add(row);
        }
        return result;
    }

    private static Jval readLiquids(Building building) {
        Jval result = JsonUtil.arr();
        if (building.liquids == null) return result;
        Map<String, Float> amounts = new TreeMap<>();
        building.liquids.each((Liquid liquid, float amount) -> {
            if (liquid != null && amount > EPSILON) amounts.put(liquid.name, amount);
        });
        for (Map.Entry<String, Float> entry : amounts.entrySet()) {
            Jval row = JsonUtil.obj();
            row.put("liquid", entry.getKey());
            putNullableFloat(row, "amount", entry.getValue());
            result.add(row);
        }
        return result;
    }

    private static RateResult readOutputRates(Building building) {
        if (building instanceof GenericCrafter.GenericCrafterBuild
            && building.block instanceof GenericCrafter crafter) {
            Jval rates = JsonUtil.arr();
            ItemStack[] itemOutputs = crafter.outputItems;
            if (itemOutputs != null && itemOutputs.length > 0) {
                for (ItemStack stack : itemOutputs) {
                    if (stack != null && stack.item != null) {
                        addOutputRate(rates, "item", stack.item.name, stack.amount, crafter.craftTime,
                            building.efficiency, RateBasis.PER_CRAFT);
                    }
                }
            } else if (crafter.outputItem != null && crafter.outputItem.item != null) {
                addOutputRate(rates, "item", crafter.outputItem.item.name, crafter.outputItem.amount,
                    crafter.craftTime, building.efficiency, RateBasis.PER_CRAFT);
            }

            LiquidStack[] liquidOutputs = crafter.outputLiquids;
            if (liquidOutputs != null && liquidOutputs.length > 0) {
                for (LiquidStack stack : liquidOutputs) {
                    if (stack != null && stack.liquid != null) {
                        addOutputRate(rates, "liquid", stack.liquid.name, stack.amount,
                            crafter.craftTime, building.efficiency, RateBasis.PER_TICK);
                    }
                }
            } else if (crafter.outputLiquid != null && crafter.outputLiquid.liquid != null) {
                addOutputRate(rates, "liquid", crafter.outputLiquid.liquid.name, crafter.outputLiquid.amount,
                    crafter.craftTime, building.efficiency, RateBasis.PER_TICK);
            }
            return new RateResult(rates,
                "item 使用 per-craft：每次产出量×60/craftTimeTicks；liquid 使用 per-tick：每 tick 产出量×60；效率估计再乘当前引擎 efficiency，不代表实测产出。");
        }

        if (building instanceof Drill.DrillBuild drill && building.block instanceof Drill block) {
            Jval rates = JsonUtil.arr();
            if (drill.dominantItem != null) {
                ItemRate rate = drillRate(drill);
                Jval row = JsonUtil.obj();
                row.put("resourceType", "item");
                row.put("resource", drill.dominantItem.name);
                row.put("outputRateBasis", "dominant_ore");
                row.put("dominantItems", drill.dominantItems);
                putNullableFloat(row, "drillTimeTicks", block.getDrillTime(drill.dominantItem));
                putNullableFloat(row, "timeScale", drill.timeScale());
                row.put("theoreticalPerSecond", rate == null ? Jval.NULL : Jval.valueOf(rate.theoretical()));
                row.put("efficiencyEstimatedPerSecond", rate == null ? Jval.NULL : Jval.valueOf(rate.estimated()));
                rates.add(row);
            }
            return new RateResult(rates, "普通钻头干采额定值为主导矿格数×60/getDrillTime；估算再乘实际效率、液体倍率、预热与时间倍率。非标准钻头或缺失依据时不可用。");
        }

        return new RateResult(null, null);
    }

    /** 每 60 个模拟 tick 的速率。缺矿、非标准更新逻辑或无效字段均不能用零补齐。 */
    record ItemRate(double theoretical, double estimated) {}

    record Coverage(int factories, int resolved, int drills, int resolvedDrills, int firstUnresolvedId) {
        boolean complete() { return factories == resolved; }

        void writeTo(Jval value) {
            value.put("worldFactoryCount", factories);
            value.put("resolvedFactoryCount", resolved);
            value.put("worldDrillCount", drills);
            value.put("resolvedDrillCount", resolvedDrills);
            value.put("completeCoverage", complete());
            if (!complete()) value.put("firstUnresolvedId", firstUnresolvedId);
        }
    }

    /** 逐帧检查硅线所需的全图覆盖，不构建整张地图的工厂明细 JSON；超限即拒绝截断。 */
    static Coverage coverage(int limit) {
        int remaining = limit, factories = 0, resolved = 0, drills = 0, resolvedDrills = 0;
        int firstUnresolved = -1;
        for (Team team : Team.all) {
            Teams.TeamData data = Vars.state.teams.getOrNull(team);
            if (data == null) continue;
            remaining -= data.buildings.size;
            if (remaining < 0) return null;
            for (Building building : data.buildings) {
                if (building == null || building.block == null || building.team != team) return null;
                if (!isFactory(building)) continue;
                factories++;
                boolean known;
                if (building instanceof Drill.DrillBuild drill) {
                    drills++;
                    known = drillRate(drill) != null;
                    if (known) resolvedDrills++;
                } else if (building instanceof GenericCrafter.GenericCrafterBuild build
                    && building.block instanceof GenericCrafter block && block.outputItems != null
                    && block.outputItems.length == 1 && block.outputLiquids == null) {
                    known = crafterRate(build, block.outputItems[0]) != null;
                } else known = hasKnownRates(building);
                if (known) resolved++;
                else if (firstUnresolved == -1) firstUnresolved = building.id;
            }
        }
        return new Coverage(factories, resolved, drills, resolvedDrills, firstUnresolved);
    }

    private static boolean hasKnownRates(Building building) {
        Jval rates = readOutputRates(building).rates;
        if (rates == null || !rates.isArray() || rates.asArray().size == 0) return false;
        for (Jval rate : rates.asArray()) {
            if (!rate.get("theoreticalPerSecond").isNumber() || !rate.get("efficiencyEstimatedPerSecond").isNumber()) {
                return false;
            }
        }
        return true;
    }

    static ItemRate drillRate(Drill.DrillBuild drill) {
        if (drill.getClass() != Drill.DrillBuild.class || !(drill.block instanceof Drill block)
            || drill.dominantItem == null || drill.dominantItems <= 0
            || drill.dominantItems > block.size * block.size || drill.items == null
            || !validFactor(drill.efficiency) || !validFactor(drill.optionalEfficiency)
            || !validFactor(drill.warmup) || !validFactor(drill.timeScale())
            || !validFactor(block.liquidBoostIntensity)) return null;
        float ticks = block.getDrillTime(drill.dominantItem);
        if (!Float.isFinite(ticks) || ticks <= 0f) return null;
        double theoretical = 60d * drill.dominantItems / ticks;
        // v160.9 的 lastDrillSpeed 使用更新前的 warmup；进度增量使用本帧更新后的值。
        double boost = 1d + (block.liquidBoostIntensity - 1d) * drill.optionalEfficiency;
        double estimated = drill.shouldConsume()
            ? theoretical * drill.efficiency * boost * drill.warmup * drill.timeScale() : 0d;
        return Double.isFinite(estimated) && estimated >= 0d ? new ItemRate(theoretical, estimated) : null;
    }

    static ItemRate crafterRate(GenericCrafter.GenericCrafterBuild build, ItemStack output) {
        if (!(build.block instanceof GenericCrafter block) || output == null || output.item == null
            || output.amount <= 0 || !Float.isFinite(block.craftTime) || block.craftTime <= 0f
            || !validFactor(build.efficiency) || !validFactor(build.timeScale())) return null;
        float amount = build.scaleOutput(output.amount);
        if (!Float.isFinite(amount) || amount <= 0f) return null;
        double theoretical = 60d * amount / block.craftTime;
        double estimated = build.enabled ? theoretical * build.efficiency * build.timeScale() : 0d;
        return new ItemRate(theoretical, estimated);
    }

    private static boolean validFactor(float value) {
        return Float.isFinite(value) && value >= 0f;
    }

    private static void addOutputRate(
        Jval rates,
        String resourceType,
        String resource,
        float outputAmount,
        float craftTime,
        float efficiency,
        RateBasis basis
    ) {
        Jval row = JsonUtil.obj();
        row.put("resourceType", resourceType);
        row.put("resource", resource);
        row.put("outputRateBasis", basis.label);
        putNullableFloat(row, basis == RateBasis.PER_CRAFT ? "amountPerCraft" : "amountPerTick", outputAmount);
        boolean validAmount = Float.isFinite(outputAmount) && outputAmount > 0f;
        boolean validCraftTime = basis == RateBasis.PER_TICK || (Float.isFinite(craftTime) && craftTime > 0f);
        if (!validCraftTime || !validAmount) {
            row.put("theoreticalPerSecond", Jval.NULL);
            row.put("efficiencyEstimatedPerSecond", Jval.NULL);
        } else {
            float theoretical = basis == RateBasis.PER_CRAFT
                ? outputAmount * 60f / craftTime
                : outputAmount * 60f;
            putNullableFloat(row, "theoreticalPerSecond", theoretical);
            putNullableFloat(row, "efficiencyEstimatedPerSecond",
                Float.isFinite(efficiency) && efficiency >= 0f ? theoretical * efficiency : null);
        }
        rates.add(row);
    }

    private static String factoryKind(Building building) {
        if (building instanceof GenericCrafter.GenericCrafterBuild) return "crafter";
        if (building instanceof Drill.DrillBuild) return "drill";
        return "production";
    }

    private static void putNullableFloat(Jval target, String key, Float value) {
        target.put(key, value == null || !Float.isFinite(value) ? Jval.NULL : Jval.valueOf(value));
    }

    private record StateResult(String state, String reason) {}

    private record InputResult(boolean missing, boolean known) {}

    private enum PowerResult {
        NONE,
        SATISFIED,
        STARVED,
        UNKNOWN
    }

    private enum RateBasis {
        PER_CRAFT("per_craft"),
        PER_TICK("per_tick");

        private final String label;

        RateBasis(String label) {
            this.label = label;
        }
    }

    private record RateResult(Jval rates, String basis) {}
}

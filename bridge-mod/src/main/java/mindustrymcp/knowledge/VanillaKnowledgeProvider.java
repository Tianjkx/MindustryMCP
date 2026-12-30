package mindustrymcp.knowledge;

import mindustry.Vars;
import mindustry.content.TechTree;
import mindustry.ctype.UnlockableContent;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.type.Liquid;
import mindustry.type.LiquidStack;
import mindustry.type.Planet;
import mindustry.type.UnitType;
import mindustry.world.Block;
import mindustry.world.blocks.environment.Floor;
import mindustry.world.blocks.heat.HeatProducer;
import mindustry.world.blocks.power.ConsumeGenerator;
import mindustry.world.blocks.power.HeaterGenerator;
import mindustry.world.blocks.power.ImpactReactor;
import mindustry.world.blocks.power.PowerGenerator;
import mindustry.world.blocks.production.AttributeCrafter;
import mindustry.world.blocks.production.BeamDrill;
import mindustry.world.blocks.production.BurstDrill;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.Fracker;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.blocks.production.HeatCrafter;
import mindustry.world.blocks.production.Pump;
import mindustry.world.blocks.production.Separator;
import mindustry.world.blocks.production.SingleBlockProducer;
import mindustry.world.blocks.production.SolidPump;
import mindustry.world.blocks.production.WallCrafter;
import mindustry.world.blocks.units.Reconstructor;
import mindustry.world.blocks.units.UnitAssembler;
import mindustry.world.blocks.units.UnitFactory;
import mindustry.world.consumers.Consume;
import mindustry.world.consumers.ConsumeItemDynamic;
import mindustry.world.consumers.ConsumeItemFilter;
import mindustry.world.consumers.ConsumeItems;
import mindustry.world.consumers.ConsumeLiquid;
import mindustry.world.consumers.ConsumeLiquidBase;
import mindustry.world.consumers.ConsumeLiquidFilter;
import mindustry.world.consumers.ConsumeLiquids;
import mindustry.world.consumers.ConsumePower;
import mindustry.world.consumers.ConsumePowerCondition;
import mindustry.world.meta.Env;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/** 从官方 v160.9 内容注册表提取原版资源、生产路径、建造成本和条件。 */
public final class VanillaKnowledgeProvider implements KnowledgeProvider {
    private final Map<String, ResourceInfo> resources = new LinkedHashMap<>();
    private List<Recipe> recipes;

    /** 构造时仅登记当前已加载的资源；配方在首次访问时生成。 */
    public VanillaKnowledgeProvider() {
        if (Vars.content == null) {
            throw new IllegalStateException("Vars.content 尚未完成无头初始化");
        }
        registerResources();
    }

    /** 统一生成带类型前缀的资源标识，避免物品、液体和单位名称碰撞。 */
    public static String resourceId(Recipe.ResourceType type, String name) {
        String prefix = type.name().toLowerCase(Locale.ROOT);
        return prefix + ":" + name;
    }

    @Override
    public Optional<ResourceInfo> resourceDetails(String resourceId) {
        String normalized = normalizeResourceId(resourceId);
        return Optional.ofNullable(resources.get(normalized));
    }

    @Override
    public List<Recipe> recipesByOutput(String resourceId) {
        String normalized = normalizeResourceId(resourceId);
        List<Recipe> result = new ArrayList<>();
        for (Recipe recipe : allRecipes()) {
            for (Recipe.Quantity output : recipe.outputs()) {
                if (normalized.equals(output.resourceId())) {
                    result.add(recipe);
                    break;
                }
            }
        }
        return List.copyOf(result);
    }

    @Override
    public List<ResourceUse> usesByInput(String resourceId) {
        String normalized = normalizeResourceId(resourceId);
        List<ResourceUse> result = new ArrayList<>();
        for (Recipe recipe : allRecipes()) {
            for (Recipe.Quantity input : recipe.inputs()) {
                if (normalized.equals(input.resourceId())) {
                    result.add(new ResourceUse(normalized, recipe.id(), recipe.producer(),
                        input.role() == null ? Recipe.UseRole.RECIPE_INPUT : input.role(),
                        input.value(), input.unit(), input.basis(), recipe.status().name().toLowerCase(Locale.ROOT),
                        recipe.conditions()));
                }
            }
            for (Recipe.Quantity cost : recipe.buildCost()) {
                if (normalized.equals(cost.resourceId())) {
                    result.add(new ResourceUse(normalized, recipe.id(), recipe.producer(),
                        Recipe.UseRole.BUILD_COST, cost.value(), cost.unit(), cost.basis(),
                        recipe.status().name().toLowerCase(Locale.ROOT), recipe.conditions()));
                }
            }
        }
        return List.copyOf(result);
    }

    @Override
    public List<Recipe> allRecipes() {
        if (recipes == null) {
            recipes = buildRecipes();
        }
        return recipes;
    }

    @Override
    public Map<String, String> capabilities() {
        Map<String, String> result = new LinkedHashMap<>();
        result.put("source", "Mindustry v160.9 Vars.content 原版注册表");
        result.put("resources", "原版物品、液体和单位类型；电力与热量作为派生资源");
        result.put("producerFamilies", "钻头、泵、通用/属性/热加工、分离器、单位工厂/重构/组装、发电机、墙面采集器和单方块生产器");
        result.put("buildCosts", "与运行输入分开记录 Block.requirements");
        result.put("unknowns", "动态过滤、位置相关产物和未能静态枚举的消费者保留空值并附条件");
        result.put("rates", "配方物品按每次生产，液体和电力按每秒；钻采速率按 60 ticks/second 估算");
        return Collections.unmodifiableMap(result);
    }

    private void registerResources() {
        for (Item item : Vars.content.items()) {
            resources.put(resourceId(Recipe.ResourceType.ITEM, item.name),
                new ResourceInfo(resourceId(Recipe.ResourceType.ITEM, item.name), displayName(item),
                    Recipe.ResourceType.ITEM, item.hardness, "verified", List.of()));
        }
        for (Liquid liquid : Vars.content.liquids()) {
            resources.put(resourceId(Recipe.ResourceType.LIQUID, liquid.name),
                new ResourceInfo(resourceId(Recipe.ResourceType.LIQUID, liquid.name), displayName(liquid),
                    Recipe.ResourceType.LIQUID, null, "verified", List.of()));
        }
        for (UnitType unit : Vars.content.units()) {
            resources.put(resourceId(Recipe.ResourceType.UNIT, unit.name),
                new ResourceInfo(resourceId(Recipe.ResourceType.UNIT, unit.name), displayName(unit),
                    Recipe.ResourceType.UNIT, null, "verified", List.of()));
        }
        resources.put("power:electricity", new ResourceInfo("power:electricity", "电力",
            Recipe.ResourceType.POWER, null, "verified", List.of("功率数值按每秒表达")));
        resources.put("heat:heat", new ResourceInfo("heat:heat", "热量",
            Recipe.ResourceType.HEAT, null, "verified", List.of("热量数值使用方块公开字段原单位")));
    }

    private List<Recipe> buildRecipes() {
        List<Recipe> result = new ArrayList<>();
        for (Block block : Vars.content.blocks()) {
            if (block instanceof Fracker fracker) {
                addSolidPump(result, fracker, fracker, "fracker");
            } else if (block instanceof SolidPump solidPump) {
                addSolidPump(result, solidPump, solidPump, "solidPump");
            } else if (block instanceof BeamDrill beamDrill) {
                addBeamDrill(result, beamDrill);
            } else if (block instanceof Drill drill) {
                addDrill(result, drill);
            } else if (block instanceof Pump pump) {
                addGenericPump(result, pump);
            } else if (block instanceof Separator separator) {
                addSeparator(result, separator);
            } else if (block instanceof UnitFactory factory) {
                addUnitFactory(result, factory);
            } else if (block instanceof Reconstructor reconstructor) {
                addReconstructor(result, reconstructor);
            } else if (block instanceof UnitAssembler assembler) {
                addUnitAssembler(result, assembler);
            } else if (block instanceof HeaterGenerator heaterGenerator) {
                addConsumeGenerator(result, heaterGenerator);
            } else if (block instanceof ConsumeGenerator generator) {
                addConsumeGenerator(result, generator);
            } else if (block instanceof ImpactReactor impactReactor) {
                addImpactReactor(result, impactReactor);
            } else if (block instanceof HeatProducer heatProducer) {
                addGenericCrafter(result, heatProducer);
            } else if (block instanceof GenericCrafter crafter) {
                addGenericCrafter(result, crafter);
            } else if (block instanceof WallCrafter wallCrafter) {
                addWallCrafter(result, wallCrafter);
            } else if (block instanceof SingleBlockProducer producer) {
                addSingleBlockProducer(result, producer);
            }
        }
        result.sort(Comparator.comparing(Recipe::id));
        return List.copyOf(result);
    }

    /** 地面 Drill 仅连接同星球非墙面 Floor 中真实登记的 itemDrop。 */
    private void addDrill(List<Recipe> target, Drill drill) {
        Map<Item, Set<String>> floorDrops = floorDropPlanets(false);
        Set<String> drillPlanets = planetScopeSet(drill);
        for (Map.Entry<Item, Set<String>> entry : floorDrops.entrySet()) {
            Item item = entry.getKey();
            if (item.hardness > drill.tier) continue;
            Set<String> matchedPlanets = new LinkedHashSet<>(entry.getValue());
            matchedPlanets.retainAll(drillPlanets);
            if (matchedPlanets.isEmpty()) continue;
            Recipe.Builder builder = baseBuilder(drill, "mine-" + item.name)
                .metadata("source", "drill")
                .metadata("drillTier", Integer.toString(drill.tier))
                .metadata("planetScope", formatPlanetScope(matchedPlanets))
                .condition("仅匹配同一行星环境中的非墙面 Floor.itemDrop；速率按单个匹配矿格计算（60 / drillTimeTicks），未乘钻头覆盖矿格数、液体加速或暖机");
            float drillTimeTicks = drill.getDrillTime(item);
            builder.metadata("drillTimeTicks", positiveString(drillTimeTicks));
            builder.metadata("drillTimeUnit", "ticks").metadata("drillTimeBasis", "perItem")
                .craftTime(finiteValueOrNull(drillTimeTicks), "ticks", "perItem", secondsFromTicks(drillTimeTicks));
            Float rate = perSecondFromDurationTicks(drillTimeTicks);
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.ITEM, item.name),
                Recipe.ResourceType.ITEM, rate == null ? null : rate.doubleValue(), "item/second",
                "perSecond", Recipe.OutputMode.CO_PRODUCT));
            if (rate == null) builder.condition("Drill.getDrillTime 未提供正数，采集速率未知");
            Recipe.Status status = appendConsumers(builder, drill, Recipe.UseRole.RECIPE_INPUT);
            target.add(builder.status(combine(status, rate == null ? Recipe.Status.UNKNOWN : Recipe.Status.CONDITIONAL)).build());
        }
    }

    /** BeamDrill 仅连接同星球标记为 wallOre 的 Floor.itemDrop。 */
    private void addBeamDrill(List<Recipe> target, BeamDrill drill) {
        Map<Item, Set<String>> wallDrops = floorDropPlanets(true);
        Set<String> drillPlanets = planetScopeSet(drill);
        for (Map.Entry<Item, Set<String>> entry : wallDrops.entrySet()) {
            Item item = entry.getKey();
            if (item.hardness > drill.tier) continue;
            Set<String> matchedPlanets = new LinkedHashSet<>(entry.getValue());
            matchedPlanets.retainAll(drillPlanets);
            if (matchedPlanets.isEmpty()) continue;
            Recipe.Builder builder = baseBuilder(drill, "mine-" + item.name)
                .metadata("source", "beamDrill")
                .metadata("drillTier", Integer.toString(drill.tier))
                .metadata("planetScope", formatPlanetScope(matchedPlanets))
                .condition("仅匹配同一行星环境中的墙面 Floor.itemDrop；速率按正面一个匹配矿格计算（60 / drillTimeTicks），未乘正面匹配矿格数、增益或效率");
            float drillTimeTicks = drill.getDrillTime(item);
            builder.metadata("drillTimeTicks", positiveString(drillTimeTicks));
            builder.metadata("drillTimeUnit", "ticks").metadata("drillTimeBasis", "perItem")
                .craftTime(finiteValueOrNull(drillTimeTicks), "ticks", "perItem", secondsFromTicks(drillTimeTicks));
            Float rate = perSecondFromDurationTicks(drillTimeTicks);
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.ITEM, item.name),
                Recipe.ResourceType.ITEM, rate == null ? null : rate.doubleValue(), "item/second",
                "perSecond", Recipe.OutputMode.CO_PRODUCT));
            if (rate == null) builder.condition("BeamDrill.getDrillTime 未提供正数，采集速率未知");
            Recipe.Status status = appendConsumers(builder, drill, Recipe.UseRole.RECIPE_INPUT);
            target.add(builder.status(combine(status, rate == null ? Recipe.Status.UNKNOWN : Recipe.Status.CONDITIONAL)).build());
        }
    }

    private void addSolidPump(List<Recipe> target, SolidPump pump, Block block, String source) {
        Recipe.Builder builder = baseBuilder(block, "liquid-" + (pump.result == null ? "unknown" : pump.result.name))
            .metadata("source", source)
            .metadata("pumpAmount", finiteString(pump.pumpAmount))
            .metadata("pumpAmountUnit", "liquid/tick")
            .metadata("pumpAmountBasis", "perStructure")
            .condition("所在区域需满足方块的地表属性和放置条件");
        Recipe.Status status;
        if (pump.result == null) {
            builder.output(Recipe.Quantity.output(null, Recipe.ResourceType.LIQUID, null,
                "liquid/second", "perSecond", Recipe.OutputMode.CO_PRODUCT));
            builder.status(Recipe.Status.UNKNOWN).condition("方块没有固定 result 液体，输出资源未知");
            status = Recipe.Status.UNKNOWN;
        } else {
            Float rate = perSecondFromTicks(pump.pumpAmount);
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.LIQUID, pump.result.name),
                Recipe.ResourceType.LIQUID, rate == null ? null : rate.doubleValue(), "liquid/second",
                "perSecond", Recipe.OutputMode.CO_PRODUCT));
            if (rate == null) builder.condition("pumpAmount 未提供正数，抽取速率未知");
            status = combine(Recipe.Status.CONDITIONAL, rate == null ? Recipe.Status.UNKNOWN : Recipe.Status.VERIFIED);
        }
        status = combine(status, appendConsumers(builder, block, Recipe.UseRole.RECIPE_INPUT));
        target.add(builder.status(status).build());
    }

    private void addGenericPump(List<Recipe> target, Pump pump) {
        Recipe.Builder builder = baseBuilder(pump, "environment-liquid")
            .metadata("source", "pump")
            .metadata("pumpAmount", finiteString(pump.pumpAmount))
            .metadata("pumpAmountUnit", "liquid/tick")
            .metadata("pumpAmountBasis", "perTile")
            .condition("输出液体由所在格地面决定，方块定义中没有固定液体名称");
        Float rate = perSecondFromTicks(pump.pumpAmount);
        builder.output(Recipe.Quantity.output(null, Recipe.ResourceType.LIQUID,
            rate == null ? null : rate.doubleValue(), "liquid/second", "perSecond", Recipe.OutputMode.CO_PRODUCT));
        if (rate == null) builder.condition("pumpAmount 未提供正数，抽取速率未知");
        Recipe.Status status = appendConsumers(builder, pump, Recipe.UseRole.RECIPE_INPUT);
        target.add(builder.status(combine(Recipe.Status.CONDITIONAL,
            rate == null ? Recipe.Status.UNKNOWN : status)).build());
    }

    private void addGenericCrafter(List<Recipe> target, GenericCrafter crafter) {
        Recipe.Builder builder = baseBuilder(crafter, "craft")
            .metadata("source", "recipe")
            .metadata("craftTimeTicks", positiveString(crafter.craftTime))
            .metadata("craftTimeUnit", "ticks")
            .metadata("craftTimeBasis", "perCraft")
            .craftTime(finiteValueOrNull(crafter.craftTime), "ticks", "perCraft",
                secondsFromTicks(crafter.craftTime));
        boolean hasOutput = appendGenericOutputs(builder, crafter) || crafter instanceof HeatProducer;
        Recipe.Status status = hasOutput ? Recipe.Status.VERIFIED : Recipe.Status.UNKNOWN;
        if (!hasOutput) builder.condition("该方块没有静态可识别的产出字段");
        if (positiveString(crafter.craftTime) == null) {
            status = combine(status, Recipe.Status.UNKNOWN);
            builder.condition("craftTime 未提供正数，生产时长未知");
        }
        if (hasUnknownGenericLiquidRate(crafter)) {
            status = combine(status, Recipe.Status.UNKNOWN);
            builder.condition("液体输入或产出速率未提供正数，数值保持未知");
        }
        if (crafter instanceof AttributeCrafter attributeCrafter) {
            status = combine(status, Recipe.Status.CONDITIONAL);
            builder.condition("产出受地表属性影响：" + String.valueOf(attributeCrafter.attribute));
            String outputScale = finiteString(attributeCrafter.outputScale);
            builder.metadata("attributeOutputScale", outputScale);
            if (outputScale == null) {
                status = combine(status, Recipe.Status.UNKNOWN);
                builder.condition("AttributeCrafter.outputScale 未提供有限值");
            }
        }
        if (crafter instanceof HeatCrafter heatCrafter) {
            status = combine(status, Recipe.Status.CONDITIONAL);
            Double requiredHeat = finitePositiveOrNull(heatCrafter.heatRequirement);
            builder.input(Recipe.Quantity.input("heat:heat", Recipe.ResourceType.HEAT, requiredHeat,
                "heat", "continuous", Recipe.UseRole.RECIPE_INPUT, false));
            builder.condition(requiredHeat == null ? "所需热量字段未提供正数" : "必须达到公开字段 heatRequirement 才能生产");
            if (requiredHeat == null) status = combine(status, Recipe.Status.UNKNOWN);
        }
        if (crafter instanceof HeatProducer heatProducer) {
            Double heatOutput = finitePositiveOrNull(heatProducer.heatOutput);
            builder.output(Recipe.Quantity.output("heat:heat", Recipe.ResourceType.HEAT,
                heatOutput, "heat", "steadyState", Recipe.OutputMode.CO_PRODUCT));
            if (heatOutput == null) {
                status = combine(status, Recipe.Status.UNKNOWN);
                builder.condition("heatOutput 未提供正数，热量产出保持未知");
            }
        }
        status = combine(status, appendConsumers(builder, crafter, Recipe.UseRole.RECIPE_INPUT));
        target.add(builder.status(status).build());
    }

    private boolean appendGenericOutputs(Recipe.Builder builder, GenericCrafter crafter) {
        boolean found = false;
        if (crafter.outputItems != null && crafter.outputItems.length > 0) {
            for (ItemStack stack : crafter.outputItems) {
                if (stack == null || stack.item == null) continue;
                builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.ITEM, stack.item.name),
                    Recipe.ResourceType.ITEM, (double) stack.amount, "item", "perCraft", Recipe.OutputMode.CO_PRODUCT));
                found = true;
            }
        } else if (crafter.outputItem != null && crafter.outputItem.item != null) {
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.ITEM, crafter.outputItem.item.name),
                Recipe.ResourceType.ITEM, (double) crafter.outputItem.amount, "item", "perCraft", Recipe.OutputMode.CO_PRODUCT));
            found = true;
        }
        if (crafter.outputLiquids != null && crafter.outputLiquids.length > 0) {
            for (LiquidStack stack : crafter.outputLiquids) {
                if (stack == null || stack.liquid == null) continue;
                Float rate = perSecondFromTicks(stack.amount);
                builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.LIQUID, stack.liquid.name),
                    Recipe.ResourceType.LIQUID, rate == null ? null : rate.doubleValue(), "liquid/second",
                    "perSecond", Recipe.OutputMode.CO_PRODUCT));
                found = true;
            }
        } else if (crafter.outputLiquid != null && crafter.outputLiquid.liquid != null) {
            Float rate = perSecondFromTicks(crafter.outputLiquid.amount);
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.LIQUID, crafter.outputLiquid.liquid.name),
                Recipe.ResourceType.LIQUID, rate == null ? null : rate.doubleValue(), "liquid/second",
                "perSecond", Recipe.OutputMode.CO_PRODUCT));
            found = true;
        }
        return found;
    }

    private boolean hasUnknownGenericLiquidRate(GenericCrafter crafter) {
        if (crafter.outputLiquids != null && crafter.outputLiquids.length > 0) {
            for (LiquidStack stack : crafter.outputLiquids) {
                if (stack != null && stack.liquid != null && perSecondFromTicks(stack.amount) == null) return true;
            }
        } else if (crafter.outputLiquid != null && crafter.outputLiquid.liquid != null
            && perSecondFromTicks(crafter.outputLiquid.amount) == null) {
            return true;
        }
        if (crafter.consumers != null) {
            for (Consume consume : crafter.consumers) {
                if (consume instanceof ConsumeLiquid liquid && perSecondFromTicks(liquid.amount) == null) return true;
                if (consume instanceof ConsumeLiquids liquids && hasUnknownLiquidStack(liquids.liquids)) return true;
            }
        }
        return false;
    }

    private boolean hasUnknownLiquidStack(LiquidStack[] stacks) {
        if (stacks == null) return false;
        for (LiquidStack stack : stacks) {
            if (stack != null && stack.liquid != null && perSecondFromTicks(stack.amount) == null) return true;
        }
        return false;
    }

    private void addSeparator(List<Recipe> target, Separator separator) {
        Recipe.Builder builder = baseBuilder(separator, "separate")
            .metadata("source", "recipe")
            .metadata("producerFamily", "Separator");
        float totalWeight = 0f;
        if (separator.results != null) {
            for (ItemStack stack : separator.results) {
                if (stack != null && stack.item != null && Float.isFinite(stack.amount) && stack.amount > 0f) {
                    totalWeight += stack.amount;
                }
            }
        }
        boolean validWeight = Float.isFinite(totalWeight) && totalWeight > 0f;
        if (separator.results != null) {
            for (ItemStack stack : separator.results) {
                if (stack == null || stack.item == null) continue;
                Double weight = Float.isFinite(stack.amount) ? (double) stack.amount : null;
                Double probability = validWeight && weight != null ? weight / totalWeight : null;
                builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.ITEM, stack.item.name),
                    Recipe.ResourceType.ITEM, 1d, "item", "perSuccessfulCraft", Recipe.OutputMode.PROBABILISTIC)
                    .withWeight(weight, probability, "exclusive:separator-results"));
            }
        }
        builder.metadata("totalWeight", validWeight ? Float.toString(totalWeight) : null);
        builder.metadata("resultsGroupMode", "exclusive");
        builder.metadata("craftTimeTicks", positiveString(separator.craftTime));
        Recipe.Status status = validWeight ? Recipe.Status.VERIFIED : Recipe.Status.UNKNOWN;
        if (!validWeight) builder.condition("Separator.results 的总权重不可用，概率保持未知");
        if (positiveString(separator.craftTime) == null) {
            status = combine(status, Recipe.Status.UNKNOWN);
            builder.condition("Separator.craftTime 未提供正数，生产时长未知");
        }
        status = combine(status, appendConsumers(builder, separator, Recipe.UseRole.RECIPE_INPUT));
        target.add(builder.status(status).build());
    }

    private void addUnitFactory(List<Recipe> target, UnitFactory factory) {
        if (factory.plans == null || factory.plans.isEmpty()) {
            Recipe.Builder builder = baseBuilder(factory, "unit-plan-unknown").metadata("source", "unitFactory")
                .status(Recipe.Status.UNKNOWN).condition("UnitFactory 没有已注册的生产计划");
            appendConsumers(builder, factory, Recipe.UseRole.UNIT_INPUT);
            target.add(builder.build());
            return;
        }
        int index = 0;
        for (UnitFactory.UnitPlan plan : factory.plans) {
            if (plan == null) continue;
            Recipe.Builder builder = baseBuilder(factory, "unit-plan-" + index++)
                .metadata("source", "unitFactory")
                .metadata("buildTimeTicks", positiveString(plan.time));
            if (plan.unit == null) {
                builder.output(Recipe.Quantity.output(null, Recipe.ResourceType.UNIT, null,
                    "unit", "perCraft", Recipe.OutputMode.EXCLUSIVE));
                builder.status(Recipe.Status.UNKNOWN).condition("单位计划没有目标 UnitType");
            } else {
                builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.UNIT, plan.unit.name),
                    Recipe.ResourceType.UNIT, 1d, "unit", "perCraft", Recipe.OutputMode.EXCLUSIVE));
            }
            addItemStacks(builder, plan.requirements, "item", "perUnit", Recipe.UseRole.UNIT_INPUT, false);
            Recipe.Status status = appendConsumers(builder, factory, Recipe.UseRole.UNIT_INPUT);
            if (positiveString(plan.time) == null) builder.condition("UnitFactory 计划时长未提供正数");
            target.add(builder.status(combine(status, plan.unit == null || positiveString(plan.time) == null
                ? Recipe.Status.UNKNOWN : Recipe.Status.VERIFIED)).build());
        }
    }

    private void addReconstructor(List<Recipe> target, Reconstructor reconstructor) {
        int index = 0;
        if (reconstructor.upgrades != null) {
            for (UnitType[] pair : reconstructor.upgrades) {
                if (pair == null || pair.length < 2) continue;
                UnitType from = pair[0];
                UnitType to = pair[1];
                Recipe.Builder builder = baseBuilder(reconstructor, "unit-upgrade-" + index++)
                    .metadata("source", "reconstructor")
                    .metadata("constructTimeTicks", positiveString(reconstructor.constructTime));
                builder.input(Recipe.Quantity.input(from == null ? null : resourceId(Recipe.ResourceType.UNIT, from.name),
                    Recipe.ResourceType.UNIT, from == null ? null : 1d, "unit", "perUpgrade",
                    Recipe.UseRole.UNIT_INPUT, false));
                builder.output(Recipe.Quantity.output(to == null ? null : resourceId(Recipe.ResourceType.UNIT, to.name),
                    Recipe.ResourceType.UNIT, to == null ? null : 1d, "unit", "perUpgrade", Recipe.OutputMode.EXCLUSIVE));
                Recipe.Status status = appendConsumers(builder, reconstructor, Recipe.UseRole.UNIT_INPUT);
                if (from == null || to == null) builder.condition("升级链的源或目标单位未定义");
                if (positiveString(reconstructor.constructTime) == null) builder.condition("Reconstructor.constructTime 未提供正数");
                target.add(builder.status(combine(status,
                    from == null || to == null || positiveString(reconstructor.constructTime) == null
                        ? Recipe.Status.UNKNOWN : Recipe.Status.VERIFIED)).build());
            }
        }
    }

    private void addUnitAssembler(List<Recipe> target, UnitAssembler assembler) {
        int index = 0;
        if (assembler.plans != null) {
            for (UnitAssembler.AssemblerUnitPlan plan : assembler.plans) {
                if (plan == null) continue;
                Recipe.Builder builder = baseBuilder(assembler, "assembler-unit-plan-" + index++)
                    .metadata("source", "unitAssembler")
                    .metadata("buildTimeTicks", positiveString(plan.time));
                builder.output(Recipe.Quantity.output(plan.unit == null ? null : resourceId(Recipe.ResourceType.UNIT, plan.unit.name),
                    Recipe.ResourceType.UNIT, plan.unit == null ? null : 1d, "unit", "perCraft", Recipe.OutputMode.EXCLUSIVE));
                addItemStacks(builder, plan.itemReq, "item", "perUnit", Recipe.UseRole.UNIT_INPUT, false);
                addLiquidStacks(builder, plan.liquidReq, Recipe.UseRole.UNIT_INPUT);
                if (plan.requirements != null && plan.requirements.size > 0) {
                    builder.status(Recipe.Status.CONDITIONAL)
                        .condition("AssemblerUnitPlan 还需要 payload 材料；payload 明细由计划类型决定");
                }
                if (hasUnknownLiquidStack(plan.liquidReq)) builder.condition("UnitAssembler 液体输入速率未知");
                if (positiveString(plan.time) == null) builder.condition("UnitAssembler 计划时长未提供正数");
                Recipe.Status status = appendConsumers(builder, assembler, Recipe.UseRole.UNIT_INPUT);
                target.add(builder.status(combine(status,
                    plan.unit == null || positiveString(plan.time) == null || hasUnknownLiquidStack(plan.liquidReq)
                        ? Recipe.Status.UNKNOWN : Recipe.Status.VERIFIED)).build());
            }
        }
        if (index == 0) {
            Recipe.Builder builder = baseBuilder(assembler, "assembler-plan-unknown").metadata("source", "unitAssembler")
                .status(Recipe.Status.UNKNOWN).condition("UnitAssembler 没有已注册的生产计划");
            appendConsumers(builder, assembler, Recipe.UseRole.UNIT_INPUT);
            target.add(builder.build());
        }
    }

    private void addConsumeGenerator(List<Recipe> target, ConsumeGenerator generator) {
        Recipe.Builder builder = baseBuilder(generator, "generate-power")
            .metadata("source", "consumeGenerator")
            .metadata("itemDurationTicks", positiveString(generator.itemDuration))
            .condition("发电依赖可用燃料和设备效率；itemDuration 不代表未指定燃料的固定材料数量");
        if (positiveString(generator.itemDuration) == null) {
            builder.condition("ConsumeGenerator.itemDuration 未提供正数，燃料时长未知");
        }
        addPowerOutput(builder, generator);
        if (generator.outputLiquid != null && generator.outputLiquid.liquid != null) {
            Float rate = perSecondFromTicks(generator.outputLiquid.amount);
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.LIQUID, generator.outputLiquid.liquid.name),
                Recipe.ResourceType.LIQUID, rate == null ? null : rate.doubleValue(), "liquid/second",
                "perSecond", Recipe.OutputMode.CO_PRODUCT));
            if (rate == null) builder.condition("发电机液体副产量未提供正数，速率保持未知");
        }
        Recipe.Status status = appendConsumers(builder, generator, Recipe.UseRole.FUEL_OR_AMMO);
        if (generator.filterItem != null || generator.filterLiquid != null) {
            builder.status(Recipe.Status.CONDITIONAL)
                .condition("发电燃料由 ConsumeGenerator 动态过滤器决定；未伪造固定输入数量");
            status = combine(status, Recipe.Status.CONDITIONAL);
        }
        if (generator instanceof HeaterGenerator heater) {
            Double heat = finitePositiveOrNull(heater.heatOutput);
            builder.output(Recipe.Quantity.output("heat:heat", Recipe.ResourceType.HEAT,
                heat, "heat", "steadyState", Recipe.OutputMode.CO_PRODUCT));
            if (heat == null) {
                status = combine(status, Recipe.Status.UNKNOWN);
                builder.condition("heater heatOutput 未提供正数");
            }
        }
        target.add(builder.status(combine(status, Recipe.Status.CONDITIONAL)).build());
    }

    private void addImpactReactor(List<Recipe> target, ImpactReactor reactor) {
        Recipe.Builder builder = baseBuilder(reactor, "impact-power")
            .metadata("source", "impactReactor")
            .metadata("fuelDurationTicks", positiveString(reactor.itemDuration))
            .condition("实际输出受燃料、热量、暖机和外部启动功率影响");
        if (positiveString(reactor.itemDuration) == null) {
            builder.condition("ImpactReactor.itemDuration 未提供正数，燃料时长未知");
        }
        addPowerOutput(builder, reactor);
        Recipe.Status status = appendConsumers(builder, reactor, Recipe.UseRole.FUEL_OR_AMMO);
        target.add(builder.status(combine(status, Recipe.Status.CONDITIONAL)).build());
    }

    private void addWallCrafter(List<Recipe> target, WallCrafter crafter) {
        Recipe.Builder builder = baseBuilder(crafter, "wall-harvest")
            .metadata("source", "recipe")
            .metadata("drillTimeTicks", positiveString(crafter.drillTime))
            .condition("必须有符合方块地表属性的墙体；可用墙体分布未建模");
        Recipe.Status status = Recipe.Status.CONDITIONAL;
        if (crafter.output == null) {
            builder.output(Recipe.Quantity.output(null, Recipe.ResourceType.ITEM, null,
                "item/second", "perSecond", Recipe.OutputMode.CO_PRODUCT));
            builder.condition("WallCrafter.output 未指定，产物未知");
            status = Recipe.Status.UNKNOWN;
        } else {
            Float rate = perSecondFromDurationTicks(crafter.drillTime);
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.ITEM, crafter.output.name),
                Recipe.ResourceType.ITEM, rate == null ? null : rate.doubleValue(), "item/second",
                "perSecond", Recipe.OutputMode.CO_PRODUCT));
            builder.condition("速率按墙面属性效率总和与设备效率均为 1 计算（60 / drillTimeTicks），未乘实际墙面属性总和、液体/物品加速");
            if (rate == null) {
                status = Recipe.Status.UNKNOWN;
                builder.condition("WallCrafter.drillTime 未提供正数，采集速率未知");
            }
        }
        status = combine(status, appendConsumers(builder, crafter, Recipe.UseRole.RECIPE_INPUT));
        target.add(builder.status(status).build());
    }

    private void addSingleBlockProducer(List<Recipe> target, SingleBlockProducer producer) {
        Recipe.Builder builder = baseBuilder(producer, "block-payload")
            .metadata("source", "singleBlockProducer");
        Recipe.Status status = Recipe.Status.VERIFIED;
        if (producer.result == null) {
            builder.output(Recipe.Quantity.output(null, Recipe.ResourceType.BLOCK, null,
                "block", "perCraft", Recipe.OutputMode.EXCLUSIVE));
            builder.condition("SingleBlockProducer.result 未指定，产物方块未知");
            status = Recipe.Status.UNKNOWN;
        } else {
            builder.output(Recipe.Quantity.output(resourceId(Recipe.ResourceType.BLOCK, producer.result.name),
                Recipe.ResourceType.BLOCK, 1d, "block", "perCraft", Recipe.OutputMode.EXCLUSIVE));
            addItemStacks(builder, producer.result.requirements, "item", "perPayload",
                Recipe.UseRole.RECIPE_INPUT, false);
            builder.condition("目标方块成本作为 payload 材料记录，实际 payload 输入状态依赖方块组装流程");
            status = Recipe.Status.CONDITIONAL;
        }
        status = combine(status, appendConsumers(builder, producer, Recipe.UseRole.RECIPE_INPUT));
        target.add(builder.status(status).build());
    }

    /** 为普通生产配方附加官方环境判断出的星球适用范围。 */
    private Recipe.Builder baseBuilder(Block block, String suffix) {
        Recipe.Builder builder = Recipe.builder("block:" + block.name + "/" + suffix)
            .producer(block.name, block.getClass().getSimpleName())
            .metadata("block", block.name)
            .metadata("blockClass", block.getClass().getSimpleName())
            .metadata("planetScope", formatPlanetScope(planetScopeSet(block)));
        if (block.requirements != null) {
            for (ItemStack stack : block.requirements) {
                if (stack == null || stack.item == null) continue;
                builder.buildCost(Recipe.Quantity.input(resourceId(Recipe.ResourceType.ITEM, stack.item.name),
                    Recipe.ResourceType.ITEM, (double) stack.amount, "item", "perStructure",
                    Recipe.UseRole.BUILD_COST, false));
            }
        }
        return builder;
    }

    private Recipe.Status appendConsumers(Recipe.Builder builder, Block block, Recipe.UseRole defaultRole) {
        Recipe.Status status = Recipe.Status.VERIFIED;
        Set<Consume> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        List<Consume> consumers = new ArrayList<>();
        if (block.consumers != null) Collections.addAll(consumers, block.consumers);
        if (block.optionalConsumers != null) Collections.addAll(consumers, block.optionalConsumers);
        for (Consume consumer : consumers) {
            if (consumer == null || !seen.add(consumer)) continue;
            boolean optional = consumer.optional;
            Recipe.UseRole role = defaultRole;
            if (consumer instanceof ConsumeItems items) {
                addItemStacks(builder, items.items, "item", "perCraft", role, optional);
                if (optional) builder.condition("存在可选物品输入/增益");
            } else if (consumer instanceof ConsumeLiquid liquid) {
                addLiquidInput(builder, liquid.liquid, liquid.amount, role, optional);
                if (perSecondFromTicks(liquid.amount) == null) {
                    builder.condition("ConsumeLiquid.amount 未提供正数，液体速率未知");
                    status = combine(status, Recipe.Status.UNKNOWN);
                }
                if (optional) builder.condition("存在可选液体输入/增益");
            } else if (consumer instanceof ConsumeLiquids liquids) {
                addLiquidStacks(builder, liquids.liquids, role, optional);
                if (hasUnknownLiquidStack(liquids.liquids)) {
                    builder.condition("ConsumeLiquids 中的 amount 未提供正数，液体速率未知");
                    status = combine(status, Recipe.Status.UNKNOWN);
                }
                if (optional) builder.condition("存在可选液体输入/增益");
            } else if (consumer instanceof ConsumeLiquidFilter) {
                builder.input(Recipe.Quantity.input(null, Recipe.ResourceType.LIQUID, null,
                    "liquid/second", "perSecond", role, optional));
                builder.condition("ConsumeLiquidFilter 的动态液体集合与精确材料量未静态给出");
                status = combine(status, Recipe.Status.CONDITIONAL);
            } else if (consumer instanceof ConsumeItemFilter) {
                builder.input(Recipe.Quantity.input(null, Recipe.ResourceType.ITEM, null,
                    "item", "perFuelCycle", role, optional));
                builder.condition("ConsumeItemFilter 的动态物品集合与精确材料量未静态给出");
                status = combine(status, Recipe.Status.CONDITIONAL);
            } else if (consumer instanceof ConsumeItemDynamic) {
                builder.input(Recipe.Quantity.input(null, Recipe.ResourceType.ITEM, null,
                    "item", "perCraft", role, optional));
                builder.condition("ConsumeItemDynamic 仅能在运行时确定物品和数量");
                status = combine(status, Recipe.Status.UNKNOWN);
            } else if (consumer instanceof ConsumePowerCondition powerCondition) {
                addPowerInput(builder, powerCondition, role, optional);
                builder.condition("电力消耗受运行条件控制");
                status = combine(status, finitePositiveOrNull(powerCondition.usage * 60f) == null
                    ? Recipe.Status.UNKNOWN : Recipe.Status.CONDITIONAL);
            } else if (consumer instanceof ConsumePower power) {
                addPowerInput(builder, power, role, optional);
                if (finitePositiveOrNull(power.usage * 60f) == null) status = combine(status, Recipe.Status.UNKNOWN);
            } else if (consumer instanceof ConsumeLiquidBase) {
                builder.input(Recipe.Quantity.input(null, Recipe.ResourceType.LIQUID, null,
                    "liquid/second", "perSecond", role, optional));
                builder.condition("液体消费者类型未提供固定液体名称或数量");
                status = combine(status, Recipe.Status.UNKNOWN);
            } else {
                builder.input(Recipe.Quantity.input(null, Recipe.ResourceType.UNKNOWN, null,
                    null, null, role, optional));
                builder.condition("消费者类型 " + consumer.getClass().getSimpleName()
                    + " 的静态输入内容或数量未解析");
                status = combine(status, Recipe.Status.UNKNOWN);
            }
        }
        return status;
    }

    private void addItemStacks(Recipe.Builder builder, ItemStack[] stacks, String unit, String basis,
                               Recipe.UseRole role, boolean optional) {
        if (stacks == null) return;
        for (ItemStack stack : stacks) {
            if (stack == null || stack.item == null) continue;
            builder.input(Recipe.Quantity.input(resourceId(Recipe.ResourceType.ITEM, stack.item.name),
                Recipe.ResourceType.ITEM, (double) stack.amount, unit, basis, role, optional));
        }
    }

    private void addLiquidStacks(Recipe.Builder builder, LiquidStack[] stacks, Recipe.UseRole role) {
        addLiquidStacks(builder, stacks, role, false);
    }

    private void addLiquidStacks(Recipe.Builder builder, LiquidStack[] stacks, Recipe.UseRole role, boolean optional) {
        if (stacks == null) return;
        for (LiquidStack stack : stacks) {
            if (stack == null || stack.liquid == null) continue;
            Float rate = perSecondFromTicks(stack.amount);
            builder.input(Recipe.Quantity.input(resourceId(Recipe.ResourceType.LIQUID, stack.liquid.name),
                Recipe.ResourceType.LIQUID, rate == null ? null : rate.doubleValue(), "liquid/second",
                "perSecond", role, optional));
        }
    }

    private void addLiquidInput(Recipe.Builder builder, Liquid liquid, float amount,
                                Recipe.UseRole role, boolean optional) {
        Float rate = perSecondFromTicks(amount);
        builder.input(Recipe.Quantity.input(liquid == null ? null : resourceId(Recipe.ResourceType.LIQUID, liquid.name),
            Recipe.ResourceType.LIQUID, rate == null ? null : rate.doubleValue(), "liquid/second",
            "perSecond", role, optional));
    }

    private void addPowerInput(Recipe.Builder builder, ConsumePower power,
                               Recipe.UseRole role, boolean optional) {
        Double amount = finitePositiveOrNull(power.usage * 60f);
        builder.input(Recipe.Quantity.input("power:electricity", Recipe.ResourceType.POWER,
            amount, "power/second", "perSecond", role, optional));
        if (amount == null) builder.condition("电力消费者未提供正的 usage 值");
    }

    private void addPowerOutput(Recipe.Builder builder, PowerGenerator generator) {
        Double amount = finitePositiveOrNull(generator.getDisplayedPowerProduction());
        builder.output(Recipe.Quantity.output("power:electricity", Recipe.ResourceType.POWER,
            amount, "power/second", "perSecond", Recipe.OutputMode.CO_PRODUCT));
        if (amount == null) builder.condition("powerProduction 未提供正数，电力产出保持未知");
    }

    /** 汇总原版 Floor 的实际物品掉落，并保留墙矿标记和可用行星。 */
    private Map<Item, Set<String>> floorDropPlanets(boolean wallOre) {
        Map<Item, Set<String>> result = new LinkedHashMap<>();
        for (Block block : Vars.content.blocks()) {
            if (!(block instanceof Floor floor) || floor.itemDrop == null || floor.wallOre != wallOre) continue;
            for (String planet : planetScopeSet(floor)) {
                result.computeIfAbsent(floor.itemDrop, ignored -> new LinkedHashSet<>()).add(planet);
            }
        }
        return result;
    }

    /** 优先读取 TechNode 行星归属，再用官方环境与 UnlockableContent 行星限制补足。 */
    private Set<String> planetScopeSet(Block block) {
        Set<String> result = new LinkedHashSet<>();
        if (block.techNodes != null) {
            for (TechTree.TechNode node : block.techNodes) {
                if (node.planet == null) continue;
                String name = node.planet.name.toLowerCase(Locale.ROOT);
                if ("serpulo".equals(name) || "erekir".equals(name)) result.add(name);
            }
        }
        if (!result.isEmpty()) return result;
        for (Planet planet : Vars.content.planets()) {
            String name = planet.name.toLowerCase(Locale.ROOT);
            if (!"serpulo".equals(name) && !"erekir".equals(name)) continue;
            int environment = planet.defaultEnv;
            if ("serpulo".equals(name)) {
                environment |= Env.terrestrial | Env.spores | Env.groundOil | Env.groundWater;
            } else {
                environment |= Env.terrestrial | Env.scorching | Env.oxygen;
            }
            if (block.supportsEnv(environment) && block.isOnPlanet(planet)) result.add(name);
        }
        return result;
    }

    /** 供 TMI 提供器复用同一套官方行星归属判断；无法证明时返回 null。 */
    String planetScopeFor(Block block) {
        if (block == null) return null;
        Set<String> planets = planetScopeSet(block);
        return planets.isEmpty() ? null : formatPlanetScope(planets);
    }

    /** 将行星集合写成稳定的逗号分隔配方元数据。 */
    private static String formatPlanetScope(Set<String> planets) {
        if (planets.isEmpty()) return "other";
        return String.join(",", planets);
    }

    private String normalizeResourceId(String input) {
        if (input == null) return null;
        if (resources.containsKey(input)) return input;
        for (Recipe.ResourceType type : List.of(Recipe.ResourceType.ITEM, Recipe.ResourceType.LIQUID,
                Recipe.ResourceType.UNIT, Recipe.ResourceType.BLOCK)) {
            String candidate = resourceId(type, input);
            if (resources.containsKey(candidate)) return candidate;
        }
        if ("power".equalsIgnoreCase(input)) return "power:electricity";
        if ("heat".equalsIgnoreCase(input)) return "heat:heat";
        return input;
    }

    private static String displayName(UnlockableContent content) {
        return content.localizedName == null || content.localizedName.isBlank() ? content.name : content.localizedName;
    }

    private static Float perSecondFromTicks(float amountPerTick) {
        if (!Float.isFinite(amountPerTick) || amountPerTick <= 0f) return null;
        float result = amountPerTick * 60f;
        return Float.isFinite(result) ? result : null;
    }

    /** 将每件产物所需 tick 转为单件每秒速率。 */
    private static Float perSecondFromDurationTicks(float ticksPerItem) {
        if (!Float.isFinite(ticksPerItem) || ticksPerItem <= 0f) return null;
        float result = 60f / ticksPerItem;
        return Float.isFinite(result) && result > 0f ? result : null;
    }

    private static Double secondsFromTicks(float ticks) {
        if (!Float.isFinite(ticks) || ticks <= 0f) return null;
        double seconds = ticks / 60d;
        return Double.isFinite(seconds) ? seconds : null;
    }

    private static Double finiteValueOrNull(float value) {
        return Float.isFinite(value) ? (double) value : null;
    }

    private static Double finitePositiveOrNull(float value) {
        return Float.isFinite(value) && value > 0f ? (double) value : null;
    }

    private static String finiteString(float value) {
        return Float.isFinite(value) ? Float.toString(value) : null;
    }

    private static String positiveString(float value) {
        return Float.isFinite(value) && value > 0f ? Float.toString(value) : null;
    }

    private static Recipe.Status combine(Recipe.Status left, Recipe.Status right) {
        if (left == Recipe.Status.UNKNOWN || right == Recipe.Status.UNKNOWN) return Recipe.Status.UNKNOWN;
        if (left == Recipe.Status.CONDITIONAL || right == Recipe.Status.CONDITIONAL) return Recipe.Status.CONDITIONAL;
        return Recipe.Status.VERIFIED;
    }
}

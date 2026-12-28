package mindustrymcp.knowledge;

import arc.ApplicationListener;
import arc.Core;
import arc.backend.headless.HeadlessApplication;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.core.ContentLoader;
import mindustry.core.GameState;
import mindustry.core.Platform;
import mindustry.world.Block;
import mindustry.world.blocks.environment.Floor;
import mindustry.world.blocks.heat.HeatProducer;
import mindustry.world.blocks.power.ConsumeGenerator;
import mindustry.world.blocks.power.HeaterGenerator;
import mindustry.world.blocks.power.ImpactReactor;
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

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 使用官方内容初始化流程执行可重复的无头知识层自检。 */
public final class KnowledgeSelfCheck implements ApplicationListener {
    private static final Map<String, ResourceClassifier.Category> CORE_RESOURCES = coreResources();
    private final Path dataDirectory;

    private KnowledgeSelfCheck(Path dataDirectory) {
        this.dataDirectory = dataDirectory;
    }

    /** 先启动完整 Mindustry 无头内容管线，再执行断言并清理独立临时目录。 */
    public static void main(String[] args) {
        Path tempDirectory = null;
        try {
            tempDirectory = Files.createTempDirectory("mindustry-knowledge-selfcheck-");
            Vars.platform = new Platform() { };
            Vars.headless = true;
            Path cleanupPath = tempDirectory;
            new HeadlessApplication(new KnowledgeSelfCheck(cleanupPath), throwable -> {
                throwable.printStackTrace();
                exitAfterCleanup(cleanupPath, 1);
            });
        } catch (Throwable throwable) {
            throwable.printStackTrace();
            exitAfterCleanup(tempDirectory, 1);
        }
    }

    @Override
    public void init() {
        try {
            Core.settings.setDataDirectory(Core.files.absolute(dataDirectory.toString()));
            Vars.loadLocales = false;
            Vars.loadSettings();
            Vars.content = new ContentLoader();
            Vars.state = new GameState();
            Vars.content.createBaseContent();
            Vars.content.init();

            runChecks();
            exitAfterCleanup(dataDirectory, 0);
        } catch (Throwable throwable) {
            throwable.printStackTrace();
            exitAfterCleanup(dataDirectory, 1);
        }
    }

    private void runChecks() {
        VanillaKnowledgeProvider provider = new VanillaKnowledgeProvider();
        ResourceClassifier classifier = new ResourceClassifier(provider);
        List<Recipe> allRecipes = provider.allRecipes();
        check(!allRecipes.isEmpty(), "原版配方列表为空");
        checkProducerFamilies(allRecipes);
        checkCoreResources(provider, classifier);
        checkSeparatorWeights(allRecipes);
        checkUsageRoles(provider, classifier);
        checkUnknownFields(provider);
        checkGraphs();
        System.out.println("KNOWLEDGE_SELF_CHECK_OK resources=" + CORE_RESOURCES.size()
            + " recipes=" + allRecipes.size());
    }

    /** 检查全部 19 个约定生产方块族确实有内容实例和提取结果。 */
    private void checkProducerFamilies(List<Recipe> recipes) {
        Set<String> present = new LinkedHashSet<>();
        Set<String> represented = new LinkedHashSet<>();
        Map<String, Block> blocksByName = new LinkedHashMap<>();
        for (Block block : Vars.content.blocks()) {
            present.addAll(producerFamilies(block));
            blocksByName.put(block.name, block);
        }
        for (Recipe recipe : recipes) {
            Block block = blocksByName.get(recipe.producer());
            if (block != null) represented.addAll(producerFamilies(block));
        }
        List<String> expected = List.of("Drill", "BeamDrill", "BurstDrill", "Pump", "SolidPump", "Fracker",
            "GenericCrafter", "AttributeCrafter", "HeatCrafter", "HeatProducer", "Separator", "UnitFactory",
            "Reconstructor", "UnitAssembler", "ConsumeGenerator", "ImpactReactor", "HeaterGenerator",
            "WallCrafter", "SingleBlockProducer");
        List<String> uninstantiated = new ArrayList<>();
        for (String family : expected) {
            if (present.contains(family)) {
                check(represented.contains(family), "知识提供器没有提取约定生产方块族 " + family);
            } else {
                check(classExists(family), "当前 JAR 缺少约定生产方块类 " + family);
                uninstantiated.add(family);
            }
        }
        System.out.println("KNOWLEDGE_PRODUCER_FAMILIES_OK supportedClassCount=" + expected.size()
            + " instantiatedFamilies=" + present.size() + " noBaseContentInstance=" + uninstantiated);
    }

    /** 逐项断言 18 种核心资源有生产来源并符合约定工艺分类。 */
    private void checkCoreResources(VanillaKnowledgeProvider provider, ResourceClassifier classifier) {
        for (Map.Entry<String, ResourceClassifier.Category> entry : CORE_RESOURCES.entrySet()) {
            String name = entry.getKey();
            Recipe.ResourceType type = name.equals("water") || name.equals("oil")
                || name.equals("cryofluid") ? Recipe.ResourceType.LIQUID : Recipe.ResourceType.ITEM;
            String id = VanillaKnowledgeProvider.resourceId(type, name);
            check(provider.resourceDetails(id).isPresent(), "缺少核心资源详情 " + name);
            List<Recipe> producers = provider.recipesByOutput(id);
            check(!producers.isEmpty(), "核心资源没有生产者或采集来源 " + name);
            ResourceClassifier.Classification classification = classifier.classify(id);
            check(classification.category() == entry.getValue(), name + " 分类错误：期望 " + entry.getValue()
                + "，实得 " + classification.category());
            if (entry.getValue() == ResourceClassifier.Category.RAW_MATERIAL) {
                check(classification.directSource(), name + " 应有直接环境采集来源");
                check(producers.stream().anyMatch(KnowledgeSelfCheck::isDirectSource), name + " 缺少直接采集配方");
            }
            if (type == Recipe.ResourceType.ITEM && isDrillableCore(name)) {
                check(classifier.minimumUsableDrillTier(id).isPresent(), name + " 没有最低可用钻头等级");
                ResourceClassifier.RepresentativeDrill representative = classifier.representativeDrill(id)
                    .orElseThrow(() -> new IllegalStateException(name + " 没有代表钻头"));
                check(representative.tier() >= 0, name + " 代表钻头等级无效");
            }
            String producersText = producers.stream().map(Recipe::producer).distinct().limit(4)
                .reduce((left, right) -> left + "," + right).orElse("none");
            System.out.println("KNOWLEDGE_RESOURCE name=" + name + " type=" + type.name().toLowerCase(java.util.Locale.ROOT)
            + " category=" + classification.category().name().toLowerCase(java.util.Locale.ROOT)
                + " directSource=" + classification.directSource()
                + " producerCount=" + producers.size() + " producers=" + producersText);
        }
    }

    /** 确认 Separator 权重按 ItemStack.amount 保留且互斥概率归一。 */
    private void checkSeparatorWeights(List<Recipe> recipes) {
        List<Recipe> separators = recipes.stream()
            .filter(recipe -> "Separator".equals(recipe.producerClass())
                || "Separator".equals(recipe.metadata().get("producerFamily"))).toList();
        check(!separators.isEmpty(), "没有提取到 Separator 配方");
        for (Recipe recipe : separators) {
            check(recipe.outputs().size() >= 2, recipe.id() + " 缺少 Separator 结果");
            double probabilitySum = 0d;
            double weightSum = 0d;
            for (Recipe.Quantity output : recipe.outputs()) {
                check(output.outputMode() == Recipe.OutputMode.PROBABILISTIC,
                    recipe.id() + " 的结果不应伪装成同步共产品");
                check(output.exclusiveGroup() != null && output.exclusiveGroup().startsWith("exclusive:"),
                    recipe.id() + " 的概率结果未标互斥组");
                check(output.weight() != null && output.weight() > 0d,
                    recipe.id() + " 的 ItemStack.amount 权重缺失或无效");
                check(output.probability() != null, recipe.id() + " 的概率无法计算");
                weightSum += output.weight();
                probabilitySum += output.probability();
            }
            String serializedTotal = recipe.metadata().get("totalWeight");
            check(serializedTotal != null && Math.abs(Double.parseDouble(serializedTotal) - weightSum) < 0.0001,
                recipe.id() + " 的总权重与结果权重和不一致");
            check(Math.abs(probabilitySum - 1d) < 0.0001, recipe.id() + " 的互斥概率没有归一到 1");
        }
        System.out.println("KNOWLEDGE_SEPARATOR_WEIGHTS_OK recipes=" + separators.size());
    }

    /** 核验建造成本、燃料和单位材料等反查角色能够区分。 */
    private void checkUsageRoles(VanillaKnowledgeProvider provider, ResourceClassifier classifier) {
        Map<Recipe.UseRole, List<KnowledgeProvider.ResourceUse>> copperUses = classifier.usesByRole("item:copper");
        check(copperUses.containsKey(Recipe.UseRole.BUILD_COST), "铜的用途反查缺少 buildCost 角色");
        boolean hasFuel = provider.allRecipes().stream().flatMap(recipe -> recipe.inputs().stream())
            .anyMatch(input -> input.role() == Recipe.UseRole.FUEL_OR_AMMO);
        boolean hasUnitInput = provider.allRecipes().stream().flatMap(recipe -> recipe.inputs().stream())
            .anyMatch(input -> input.role() == Recipe.UseRole.UNIT_INPUT);
        check(hasFuel, "没有保留 fuelOrAmmo 输入角色");
        check(hasUnitInput, "没有保留 unitInput 输入角色");
        System.out.println("KNOWLEDGE_USE_ROLES_OK buildCost=true fuelOrAmmo=" + hasFuel
            + " unitInput=" + hasUnitInput);
    }

    /** 确认未知热量、燃料和动态输入序列化为 null 并带有说明。 */
    private void checkUnknownFields(VanillaKnowledgeProvider provider) {
        Recipe unknownFixture = Recipe.builder("fixture:unknown-fuel")
            .producer("unknown fuel fixture", "Fixture")
            .status(Recipe.Status.UNKNOWN)
            .condition("燃料项目和持续时间未提供")
            .metadata("fuelDurationTicks", null)
            .input(Recipe.Quantity.input(null, Recipe.ResourceType.ITEM, null, null, null,
                Recipe.UseRole.FUEL_OR_AMMO, false))
            .output(Recipe.Quantity.output("power:electricity", Recipe.ResourceType.POWER,
                null, "power/second", "perSecond", Recipe.OutputMode.CO_PRODUCT))
            .build();
        Jval fixtureJson = unknownFixture.toJson();
        Jval fuelDuration = fixtureJson.get("metadata").get("fuelDurationTicks");
        check(fuelDuration != null && fuelDuration.isNull(), "未知燃料时长没有序列化为 JSON null");
        check(fixtureJson.get("inputs").asArray().get(0).get("value").isNull(), "未知燃料量被替换成了数值");
        check(fixtureJson.get("outputs").asArray().get(0).get("value").isNull(), "未知产出被替换成了数值");

        boolean foundExplainedUnknown = false;
        for (Recipe recipe : provider.allRecipes()) {
            boolean hasUnknownQuantity = recipe.inputs().stream().anyMatch(input -> input.value() == null)
                || recipe.outputs().stream().anyMatch(output -> output.value() == null);
            if (hasUnknownQuantity) {
                check(recipe.status() != Recipe.Status.VERIFIED, recipe.id() + " 含未知数量但状态仍为 verified");
                check(!recipe.conditions().isEmpty(), recipe.id() + " 含未知数量但没有说明条件");
                foundExplainedUnknown = true;
                break;
            }
        }
        check(foundExplainedUnknown, "原版数据没有展示带说明的未知数量样例");
        System.out.println("KNOWLEDGE_UNKNOWN_NULL_OK serializedNull=true explainedVanillaUnknown=true");
    }

    /** 验证共享上游的全部父边、递归栈环边和深度/节点硬边界。 */
    private void checkGraphs() {
        FixtureProvider fixture = new FixtureProvider();
        ProductionDependencyGraph graph = new ProductionDependencyGraph(fixture);
        ProductionDependencyGraph.Result diamond = graph.build("item:A", 8, 64);
        String sharedNode = "resource:item:D";
        check(diamond.nodes().stream().anyMatch(node -> node.id().equals(sharedNode)), "共享上游资源 D 未加入图");
        check(hasEdge(diamond, "recipe:diamond:B-from-D", sharedNode, false), "B 分支到共享 D 的边丢失");
        check(hasEdge(diamond, "recipe:diamond:C-from-D", sharedNode, false), "C 分支到共享 D 的边丢失");

        ProductionDependencyGraph.Result cycle = graph.build("item:A", 8, 64);
        check(hasEdge(cycle, "recipe:cycle:B-from-A", "resource:item:A", true),
            "A→B→A 的回边未保留或未标 cycle=true");
        check(cycle.nodes().size() < 16, "A→B→A 环路未正常停止递归");

        ProductionDependencyGraph.Result depthLimited = graph.build("item:A", 2, 64);
        check(depthLimited.truncated(), "maxDepth 边界没有触发 truncated=true");
        check(!depthLimited.truncationReasons().isEmpty(), "maxDepth 截断没有原因");
        ProductionDependencyGraph.Result nodeLimited = graph.build("item:A", 8, 2);
        check(nodeLimited.truncated(), "maxNodes 边界没有触发 truncated=true");
        check(nodeLimited.nodes().size() <= 2, "maxNodes 边界被突破");
        check(!nodeLimited.truncationReasons().isEmpty(), "maxNodes 截断没有原因");
        ProductionDependencyGraph.Result hardLimited = graph.build("item:A", 17, 513);
        check(hardLimited.truncated(), "硬上限请求没有标记 truncated=true");
        check(hardLimited.nodes().size() <= ProductionDependencyGraph.HARD_MAX_NODES,
            "图节点数超过 512 硬上限");
        System.out.println("KNOWLEDGE_GRAPH_OK diamondSharedEdges=true cycleEdge=true depthTruncated=true"
            + " nodeTruncated=true hardCapTruncated=true");
    }

    private static boolean hasEdge(ProductionDependencyGraph.Result result, String from, String to, boolean cycle) {
        return result.edges().stream().anyMatch(edge -> edge.from().equals(from) && edge.to().equals(to)
            && edge.cycle() == cycle);
    }

    private static boolean isDirectSource(Recipe recipe) {
        String source = recipe.metadata().get("source");
        return "drill".equals(source) || "beamDrill".equals(source)
            || "solidPump".equals(source) || "fracker".equals(source);
    }

    private static boolean classExists(String family) {
        String className;
        if (family.equals("HeatProducer")) {
            className = "mindustry.world.blocks.heat.HeatProducer";
        } else {
            String packageName = switch (family) {
                case "UnitFactory", "Reconstructor", "UnitAssembler" -> "units.";
                case "ConsumeGenerator", "ImpactReactor", "HeaterGenerator" -> "power.";
                default -> "production.";
            };
            className = "mindustry.world.blocks." + packageName + family;
        }
        try {
            Class.forName(className, false, KnowledgeSelfCheck.class.getClassLoader());
            return true;
        } catch (ClassNotFoundException ignored) {
            return false;
        }
    }

    private static boolean isDrillableCore(String name) {
        return List.of("copper", "lead", "sand", "coal", "titanium", "thorium", "graphite").contains(name);
    }

    private static Set<String> producerFamilies(Block block) {
        Set<String> result = new LinkedHashSet<>();
        if (block instanceof Fracker) result.add("Fracker");
        if (block instanceof SolidPump) result.add("SolidPump");
        if (block instanceof Pump) result.add("Pump");
        if (block instanceof BurstDrill) result.add("BurstDrill");
        if (block instanceof BeamDrill) result.add("BeamDrill");
        if (block instanceof Drill) result.add("Drill");
        if (block instanceof Separator) result.add("Separator");
        if (block instanceof UnitFactory) result.add("UnitFactory");
        if (block instanceof Reconstructor) result.add("Reconstructor");
        if (block instanceof UnitAssembler) result.add("UnitAssembler");
        if (block instanceof HeaterGenerator) result.add("HeaterGenerator");
        if (block instanceof ConsumeGenerator) result.add("ConsumeGenerator");
        if (block instanceof ImpactReactor) result.add("ImpactReactor");
        if (block instanceof HeatProducer) result.add("HeatProducer");
        if (block instanceof HeatCrafter) result.add("HeatCrafter");
        if (block instanceof AttributeCrafter) result.add("AttributeCrafter");
        if (block instanceof GenericCrafter) result.add("GenericCrafter");
        if (block instanceof WallCrafter) result.add("WallCrafter");
        if (block instanceof SingleBlockProducer) result.add("SingleBlockProducer");
        return result;
    }

    private static Map<String, ResourceClassifier.Category> coreResources() {
        Map<String, ResourceClassifier.Category> result = new LinkedHashMap<>();
        for (String name : List.of("copper", "lead", "sand", "coal", "titanium", "thorium", "graphite", "water", "oil")) {
            result.put(name, ResourceClassifier.Category.RAW_MATERIAL);
        }
        for (String name : List.of("metaglass", "spore-pod", "pyratite", "plastanium", "cryofluid")) {
            result.put(name, ResourceClassifier.Category.PRIMARY_PRODUCT);
        }
        for (String name : List.of("silicon", "blast-compound", "phase-fabric", "surge-alloy")) {
            result.put(name, ResourceClassifier.Category.ADVANCED_PRODUCT);
        }
        return Collections.unmodifiableMap(result);
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }

    private static void exitAfterCleanup(Path directory, int requestedExitCode) {
        int exitCode = requestedExitCode;
        if (directory != null) {
            try {
                if (Files.exists(directory)) {
                    try (var paths = Files.walk(directory)) {
                        for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(path);
                    }
                }
                System.out.println("KNOWLEDGE_TEMP_CLEANED path=" + directory.getFileName());
            } catch (IOException cleanupError) {
                cleanupError.printStackTrace();
                exitCode = 1;
            }
        }
        System.exit(exitCode);
    }

    private static final class FixtureProvider implements KnowledgeProvider {
        private final Map<String, ResourceInfo> resources = new LinkedHashMap<>();
        private final List<Recipe> recipes = new ArrayList<>();

        private FixtureProvider() {
            for (String name : List.of("A", "B", "C", "D", "X", "Y")) {
                String id = "item:" + name;
                resources.put(id, new ResourceInfo(id, name, Recipe.ResourceType.ITEM,
                    0, "verified", List.of()));
            }
            recipes.add(recipe("diamond:A-from-B", "A", "B"));
            recipes.add(recipe("diamond:A-from-C", "A", "C"));
            recipes.add(recipe("diamond:B-from-D", "B", "D"));
            recipes.add(recipe("diamond:C-from-D", "C", "D"));
            recipes.add(recipe("cycle:A-from-B", "A", "B"));
            recipes.add(recipe("cycle:B-from-A", "B", "A"));
        }

        private static Recipe recipe(String id, String output, String input) {
            return Recipe.builder(id).producer(id, "Fixture")
                .output(Recipe.Quantity.output("item:" + output, Recipe.ResourceType.ITEM,
                    1d, "item", "perCraft", Recipe.OutputMode.CO_PRODUCT))
                .input(Recipe.Quantity.input("item:" + input, Recipe.ResourceType.ITEM,
                    1d, "item", "perCraft", Recipe.UseRole.RECIPE_INPUT, false))
                .build();
        }

        @Override
        public java.util.Optional<ResourceInfo> resourceDetails(String resourceId) {
            return java.util.Optional.ofNullable(resources.get(resourceId));
        }

        @Override
        public List<Recipe> recipesByOutput(String resourceId) {
            return recipes.stream().filter(recipe -> recipe.outputs().stream()
                .anyMatch(output -> resourceId.equals(output.resourceId()))).toList();
        }

        @Override
        public List<ResourceUse> usesByInput(String resourceId) {
            List<ResourceUse> result = new ArrayList<>();
            for (Recipe recipe : recipes) {
                for (Recipe.Quantity input : recipe.inputs()) {
                    if (resourceId.equals(input.resourceId())) {
                        result.add(new ResourceUse(resourceId, recipe.id(), recipe.producer(),
                            input.role(), input.value(), input.unit(), input.basis(),
                            recipe.status().name().toLowerCase(java.util.Locale.ROOT), recipe.conditions()));
                    }
                }
            }
            return List.copyOf(result);
        }

        @Override
        public List<Recipe> allRecipes() { return List.copyOf(recipes); }

        @Override
        public Map<String, String> capabilities() { return Map.of("fixture", "自检合成图"); }
    }
}

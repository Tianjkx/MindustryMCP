package mindustrymcp.knowledge;

import arc.ApplicationListener;
import arc.Core;
import arc.backend.headless.HeadlessApplication;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.core.ContentLoader;
import mindustry.core.GameState;
import mindustry.core.Platform;
import mindustrymcp.KnowledgeHandlers;

import javax.tools.DiagnosticCollector;
import javax.tools.FileObject;
import javax.tools.ForwardingJavaFileManager;
import javax.tools.JavaFileObject;
import javax.tools.JavaFileObject.Kind;
import javax.tools.SimpleJavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.lang.reflect.Method;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 使用隔离的 Mindustry 无头内容与内存 TMI 桩执行兼容性回归自检。 */
public final class TmiKnowledgeProviderSelfCheck implements ApplicationListener {
    private static final String SECRET_EXCEPTION_TEXT = "TMI_FIXTURE_PRIVATE_STACK_TRACE_TEXT";

    private final Path dataDirectory;
    private VanillaKnowledgeProvider vanilla;
    private List<Recipe> vanillaRecipes;
    private String referenceOutputId;
    private String referenceInputId;

    private TmiKnowledgeProviderSelfCheck(Path dataDirectory) {
        this.dataDirectory = dataDirectory;
    }

    /** 先初始化官方无头内容，再运行断言并清理独立临时目录。 */
    public static void main(String[] args) {
        Path tempDirectory = null;
        try {
            tempDirectory = Files.createTempDirectory("mindustry-tmi-selfcheck-");
            Vars.platform = new Platform() { };
            Vars.headless = true;
            Path cleanupPath = tempDirectory;
            new HeadlessApplication(new TmiKnowledgeProviderSelfCheck(cleanupPath), throwable -> {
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
        vanilla = new VanillaKnowledgeProvider();
        vanillaRecipes = vanilla.allRecipes();
        check(!vanillaRecipes.isEmpty(), "原版配方夹具为空");
        referenceOutputId = firstOutputId(vanillaRecipes);
        referenceInputId = firstInputId(vanillaRecipes);
        check(referenceOutputId != null, "原版配方没有可用于回退比对的产出资源");
        check(referenceInputId != null, "原版配方没有可用于回退比对的输入资源");

        checkMissingTmi();
        checkHeadlessShortCircuit();
        checkVersionAndApiShape();
        checkReflectionFailure();
        checkIncompleteAndExpansionFallback();
        checkEmptySnapshotFallback();
        checkLocalizedTypeTags();
        checkNormalFixture();
        System.out.println("TMI_SELF_CHECK_OK compatibilityCases=6 localizedTypeTags=true normalFixture=true"
            + " vanillaRecipes=" + vanillaRecipes.size());
    }

    /** TMI 未安装时不抛异常，并完整委派原版知识。 */
    private void checkMissingTmi() {
        CountingProbe probe = new CountingProbe(false, null);
        TmiKnowledgeProvider provider = new TmiKnowledgeProvider(vanilla, probe);
        assertFallback(provider, "TMI_MISSING", "TMI 缺失");
        check(probe.findLoadedModCalls == 1, "TMI 缺失分支没有执行一次装载器查询");
        System.out.println("TMI_MISSING_OK source=vanilla-v8 degradedReason=TMI_MISSING exceptions=0");
    }

    /** 无头分支必须在任何已加载 Mod 查询或反射调用之前返回。 */
    private void checkHeadlessShortCircuit() {
        CountingManager manager = new CountingManager(List.of(validRecipe("headless-unused")));
        CountingProbe probe = new CountingProbe(true, loadedMod("3.3", manager));
        TmiKnowledgeProvider provider = new TmiKnowledgeProvider(vanilla, probe);
        assertFallback(provider, "HEADLESS", "无头短路");
        check(probe.findLoadedModCalls == 0, "无头分支调用了已加载 Mod 查询");
        check(manager.calls == 0, "无头分支调用了 TMI 配方反射 getter");
        System.out.println("TMI_HEADLESS_OK source=vanilla-v8 degradedReason=HEADLESS reflectionProbes=0");
    }

    /** 版本不匹配与必需 API 缺失都必须整体回退，protected getter 由正常路径覆盖。 */
    private void checkVersionAndApiShape() {
        CountingManager unusedManager = new CountingManager(List.of(validRecipe("wrong-version-unused")));
        TmiKnowledgeProvider wrongVersion = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.2", unusedManager)));
        assertFallback(wrongVersion, "UNSUPPORTED_VERSION", "TMI 版本不匹配");
        check(unusedManager.calls == 0, "版本不匹配时仍探测了配方管理器");

        TmiKnowledgeProvider missingManagerGetter = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3", new NoGetterManager())));
        assertFallback(missingManagerGetter, "REFLECTION_FAILURE", "缺少 getRecipes");

        TmiKnowledgeProvider missingRecipeGetter = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3",
                new CountingManager(List.of(new MissingProductionsRecipe("missing-productions"))))));
        assertFallback(missingRecipeGetter, "API_SHAPE_MISMATCH", "缺少 getProductions");
        System.out.println("TMI_COMPATIBILITY_OK version=UNSUPPORTED_VERSION missingGetRecipes=REFLECTION_FAILURE"
            + " missingRecipeGetter=API_SHAPE_MISMATCH protectedGetRecipes=normal-path");
    }

    /** Getter 抛出带敏感文本的异常时不得外溢堆栈或保留此前已读出的 TMI 配方。 */
    private void checkReflectionFailure() {
        FakeRecipe earlierValidRecipe = validRecipe("partial-before-reflection-failure");
        FakeRecipe throwingRecipe = new ExplodingCraftTimeRecipe("throws-private-detail");
        TmiKnowledgeProvider provider = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3",
                new CountingManager(List.of(earlierValidRecipe, throwingRecipe)))));
        assertFallback(provider, "REFLECTION_FAILURE", "反射 getter 异常");
        check(!provider.capabilities().toString().contains(SECRET_EXCEPTION_TEXT),
            "能力信息泄漏了反射异常原文");
        check(provider.allRecipes().stream().noneMatch(recipe -> recipe.id().startsWith("partial-before-")),
            "反射失败后泄漏了半份 TMI 配方");
        System.out.println("TMI_REFLECTION_FAILURE_OK source=vanilla-v8 degradedReason=REFLECTION_FAILURE"
            + " exceptionTextLeaked=false partialTmiData=false");
    }

    /** 不完整字段、空数值和分组展开超限都必须拒绝整批 TMI 快照。 */
    private void checkIncompleteAndExpansionFallback() {
        TmiKnowledgeProvider incomplete = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3",
                new CountingManager(List.of(new NullProductionsRecipe("incomplete-null-productions"))))));
        assertFallback(incomplete, "INCOMPLETE_RECIPE", "配方字段不完整");

        TmiKnowledgeProvider nullAmount = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3",
                new CountingManager(List.of(recipe("null-amount", List.of(
                    new FakeStack(new FakeItem("lead", "item"), null)), List.of(), 30d))))));
        assertFallback(nullAmount, "INCOMPLETE_RECIPE", "空数值不得补零");
        check(nullAmount.allRecipes().stream().noneMatch(recipe -> "null-amount".equals(recipe.id())),
            "空数值配方没有被整批回退丢弃");

        List<FakeStack> firstGroup = List.of(stack("group-a", 0.1d), stack("group-b", 0.2d),
            stack("group-c", 0.3d), stack("group-d", 0.4d), stack("group-e", 0.5d));
        List<FakeStack> secondGroup = List.of(stack("group-f", 0.1d), stack("group-g", 0.2d),
            stack("group-h", 0.3d), stack("group-i", 0.4d));
        FakeRecipe tooManyBranches = recipe("too-many-groups", List.of(stack("copper", 0.1d)),
            List.of(firstGroup, secondGroup), 40d);
        TmiKnowledgeProvider expansionLimit = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3", new CountingManager(List.of(tooManyBranches)))));
        assertFallback(expansionLimit, "EXPANSION_LIMIT_EXCEEDED", "分组展开超限");
        System.out.println("TMI_INCOMPLETE_AND_EXPANSION_OK incomplete=INCOMPLETE_RECIPE"
            + " nullAmount=INCOMPLETE_RECIPE nullFilledWithZero=false expansion=EXPANSION_LIMIT_EXCEEDED");
    }

    /** 空 TMI 快照必须提供明确降级原因并把全部查询委派给 vanilla。 */
    private void checkEmptySnapshotFallback() {
        CountingManager manager = new CountingManager(List.of());
        TmiKnowledgeProvider provider = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3", manager)));
        assertFallback(provider, "EMPTY_SNAPSHOT", "TMI 空快照");
        check(manager.calls == 1, "空快照分支没有恰好读取一次 TMI 配方列表");
        check(!serializedCapabilities(provider).has("tmiRecipeCount"), "空快照回退仍暴露 TMI 配方计数");
        System.out.println("TMI_EMPTY_SNAPSHOT_OK source=vanilla-v8 degradedReason=EMPTY_SNAPSHOT fallbackQueries=true");
    }

    /** 本地化分类 tag 不影响按真实 Mindustry 内容类型生成稳定资源 ID。 */
    private void checkLocalizedTypeTags() {
        List<FakeRecipe> recipes = List.of(
            localizedRecipe("localized-items-en", "graphite", "Items", Vars.content.item("graphite")),
            localizedRecipe("localized-items-zh", "graphite", "物品", Vars.content.item("graphite")),
            localizedRecipe("localized-fluids-en", "water", "Fluids", Vars.content.liquid("water")),
            localizedRecipe("localized-fluids-zh", "water", "流体", Vars.content.liquid("water")),
            localizedRecipe("localized-block", "mechanical-drill", "Blocks",
                Vars.content.block("mechanical-drill")),
            localizedRecipe("localized-unit", "dagger", "Units", Vars.content.unit("dagger")));
        TmiKnowledgeProvider provider = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3", new CountingManager(recipes))));

        check("tmi-3.3".equals(provider.capabilities().get("source")),
            "本地化资源夹具没有选择 TMI 3.3");
        check(provider.recipesByOutput("item:graphite").size() == 2,
            "Items/物品 tag 没有命中标准 item:graphite ID");
        check(provider.recipesByOutput("liquid:water").size() == 2,
            "Fluids/流体 tag 没有命中标准 liquid:water ID");
        check(provider.recipesByOutput("block:mechanical-drill").size() == 1,
            "Mindustry Block 内容没有命中标准 block ID");
        check(provider.recipesByOutput("unit:dagger").size() == 1,
            "Mindustry UnitType 内容没有命中标准 unit ID");
        check(provider.allRecipes().stream().noneMatch(recipe -> recipe.outputs().stream()
            .anyMatch(output -> output.resourceId().startsWith("unknown:"))),
            "本地化分类 tag 被保留成未知资源 ID");

        Jval capabilitiesJson = serializedCapabilities(provider);
        check(capabilitiesJson.has("tmiRecipeCount"), "capabilities JSON 丢失 TMI 配方计数");
        check(capabilitiesJson.get("tmiRecipeCount").asInt() == provider.allRecipes().size(),
            "capabilities JSON 中的 TMI 配方计数与快照不符");
        System.out.println("TMI_LOCALIZED_TYPE_TAGS_OK item=graphite recipes=2 liquid=water recipes=2"
            + " capabilitiesRecipeCount=" + capabilitiesJson.get("tmiRecipeCount").asInt());
    }

    /** 纯内存 TMI 桩覆盖多配方 ID、单位换算、分组分支与 protected 管理器 getter。 */
    private void checkNormalFixture() {
        List<FakeRecipe> recipes = new ArrayList<>();
        recipes.add(recipe("same-output-a", List.of(stack("copper", 0.5d)), List.of(), 40d));
        recipes.add(recipe("same-output-b", List.of(stack("copper", 0.25d)), List.of(), 40d));
        recipes.add(recipe("liquid-rate", List.of(stack("water", 0.25d)), List.of(), 40d));
        recipes.add(recipe("power-rate", List.of(stack("power", 0.5d)), List.of(), 40d));
        recipes.add(recipe("heat-rate", List.of(new FakeStack(new FakeItem("heat", "heat"), 0.5d)),
            List.of(), 40d));
        recipes.add(recipe("grouped-recipe", List.of(stack("lead", 0.1d)), List.of(
            List.of(stack("group-a", 0.1d), stack("group-b", 0.2d)),
            List.of(stack("group-c", 0.3d), stack("group-d", 0.4d))), 20d));

        CountingManager manager = new CountingManager(recipes);
        TmiKnowledgeProvider provider = new TmiKnowledgeProvider(vanilla,
            new CountingProbe(false, loadedMod("3.3", manager)));
        Map<String, String> capabilities = provider.capabilities();
        check("tmi-3.3".equals(capabilities.get("source")), "正常路径没有选择 TMI 3.3");
        check("true".equals(capabilities.get("tmiAvailable")), "正常路径没有标记 TMI 可用");
        check(capabilities.get("degradedReason") == null, "正常路径意外降级");
        check(manager.calls == 1, "protected getRecipes() 没有恰好调用一次");

        List<Recipe> copperRecipes = provider.recipesByOutput("item:copper");
        Set<String> copperIds = new HashSet<>();
        for (Recipe recipe : copperRecipes) copperIds.add(recipe.id());
        check(copperIds.containsAll(Set.of("same-output-a", "same-output-b")),
            "同一产物的多个配方 ID 没有同时保留");

        Recipe itemRecipe = findRecipe(provider.allRecipes(), "same-output-a");
        assertQuantity(itemRecipe.outputs().get(0), "item:copper", 20d, "items", "perCraft",
            "每 tick 到每 craft 换算");
        assertQuantity(findRecipe(provider.allRecipes(), "liquid-rate").outputs().get(0),
            "liquid:water", 15d, "liquid/s", "perSecond", "液体每秒换算");
        assertQuantity(findRecipe(provider.allRecipes(), "power-rate").outputs().get(0),
            "power:electricity", 30d, "power/s", "perSecond", "电力每秒换算");
        assertQuantity(findRecipe(provider.allRecipes(), "heat-rate").outputs().get(0),
            "heat:heat", 0.5d, "heat/tick", "perTick", "热量标准资源 ID");
        check(vanilla.capabilities().get("source").equals(capabilities.get("vanillaSource")),
            "正常能力没有保留原版提供器的 source 说明");

        List<Recipe> grouped = new ArrayList<>();
        for (Recipe recipe : provider.allRecipes()) {
            if (recipe.id().startsWith("grouped-recipe#branch-")) grouped.add(recipe);
        }
        check(grouped.size() == 4, "两个二选一材料组没有展开为四个独立分支");
        Set<String> combinations = new LinkedHashSet<>();
        for (Recipe branch : grouped) {
            check(branch.inputs().size() == 2, branch.id() + " 没有每组恰好一个输入");
            Set<String> ids = new HashSet<>();
            for (Recipe.Quantity input : branch.inputs()) ids.add(input.resourceId());
            long firstGroupChoices = ids.stream().filter(id -> Set.of("item:group-a", "item:group-b").contains(id)).count();
            long secondGroupChoices = ids.stream().filter(id -> Set.of("item:group-c", "item:group-d").contains(id)).count();
            check(firstGroupChoices == 1 && secondGroupChoices == 1,
                branch.id() + " 混淆了不同材料组的选项");
            combinations.add(String.join("+", ids.stream().sorted().toList()));
        }
        check(combinations.size() == 4, "材料组分支存在重复组合");
        System.out.println("TMI_NORMAL_FIXTURE_OK recipes=" + provider.allRecipes().size()
            + " sameOutputIds=2 perCraft=true liquidPerSecond=true powerPerSecond=true"
            + " independentBranches=" + grouped.size() + " protectedGetRecipes=true");
    }

    /** 比对全部原版配方及代表查询，防止失败时返回部分 TMI 快照。 */
    private void assertFallback(TmiKnowledgeProvider provider, String reason, String scenario) {
        Map<String, String> capabilities = provider.capabilities();
        check("vanilla-v8".equals(capabilities.get("source")), scenario + " 没有回退到 vanilla-v8");
        check(reason.equals(capabilities.get("degradedReason")),
            scenario + " 降级原因不符，实际为 " + capabilities.get("degradedReason"));
        check("false".equals(capabilities.get("tmiAvailable")), scenario + " 仍标记 TMI 可用");
        check(!capabilities.containsKey("tmiRecipeCount"), scenario + " 保留了 TMI 配方计数");
        check(provider.allRecipes().equals(vanillaRecipes), scenario + " 没有完整回退原版配方列表");
        check(provider.recipesByOutput(referenceOutputId).equals(vanilla.recipesByOutput(referenceOutputId)),
            scenario + " 的按产物查询没有完整回退");
        check(provider.usesByInput(referenceInputId).equals(vanilla.usesByInput(referenceInputId)),
            scenario + " 的按输入查询没有完整回退");
        check(provider.resourceDetails("item:copper").equals(vanilla.resourceDetails("item:copper")),
            scenario + " 的资源详情没有委派原版提供器");
    }

    private static String firstOutputId(List<Recipe> recipes) {
        for (Recipe recipe : recipes) {
            for (Recipe.Quantity output : recipe.outputs()) {
                if (output.resourceId() != null) return output.resourceId();
            }
        }
        return null;
    }

    private static String firstInputId(List<Recipe> recipes) {
        for (Recipe recipe : recipes) {
            for (Recipe.Quantity input : recipe.inputs()) {
                if (input.resourceId() != null) return input.resourceId();
            }
            for (Recipe.Quantity cost : recipe.buildCost()) {
                if (cost.resourceId() != null) return cost.resourceId();
            }
        }
        return null;
    }

    private static Recipe findRecipe(List<Recipe> recipes, String id) {
        for (Recipe recipe : recipes) {
            if (id.equals(recipe.id())) return recipe;
        }
        throw new IllegalStateException("没有找到配方夹具 " + id);
    }

    private static Jval serializedCapabilities(KnowledgeProvider provider) {
        try {
            Method method = KnowledgeHandlers.class.getDeclaredMethod("capabilitiesJson", KnowledgeProvider.class);
            method.setAccessible(true);
            return (Jval) method.invoke(null, provider);
        } catch (ReflectiveOperationException failure) {
            throw new IllegalStateException("无法检查 capabilities JSON", failure);
        }
    }

    private static void assertQuantity(Recipe.Quantity quantity, String resourceId, double value,
                                       String unit, String basis, String scenario) {
        check(resourceId.equals(quantity.resourceId()), scenario + " 资源标识不符");
        check(quantity.value() != null && Math.abs(quantity.value() - value) < 0.000001d,
            scenario + " 数量不符或被错误置空");
        check(unit.equals(quantity.unit()), scenario + " 单位不符");
        check(basis.equals(quantity.basis()), scenario + " 计量基准不符");
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }

    private static FakeRecipe validRecipe(String id) {
        return recipe(id, List.of(stack("copper", 0.5d)), List.of(), 40d);
    }

    private static FakeRecipe recipe(String id, List<FakeStack> outputs,
                                     List<List<FakeStack>> groups, double craftTime) {
        return new FakeRecipe(id, new FakeItem("mechanical-drill", "block"), craftTime,
            outputs, groups, "crafting");
    }

    private static FakeRecipe localizedRecipe(String id, String outputName, String typeTag, Object content) {
        FakeItem owner = new FakeItem("mechanical-drill", "Buildings", Vars.content.block("mechanical-drill"));
        FakeItem output = new FakeItem(outputName, typeTag, content);
        return new FakeRecipe(id, owner, 60d, List.of(new FakeStack(output, 1d)), List.of(), "crafting");
    }

    private static FakeStack stack(String name, double amount) {
        return new FakeStack(new FakeItem(name, resourceType(name)), amount);
    }

    private static String resourceType(String name) {
        if ("water".equals(name)) return "liquid";
        if ("power".equals(name)) return "power";
        return "item";
    }

    private static FakeMod loadedMod(String version, Object manager) {
        return new FakeMod(new FakeMeta(version), newFakeTmiMain(manager));
    }

    private static Object newFakeTmiMain(Object manager) {
        try {
            Class<?> mainType = FakeTmiMainClass.type();
            mainType.getField("recipesManager").set(null, manager);
            return mainType.getDeclaredConstructor().newInstance();
        } catch (ReflectiveOperationException failure) {
            throw new IllegalStateException("无法建立内存 TMI 主类桩", failure);
        }
    }

    private static void exitAfterCleanup(Path directory, int exitCode) {
        if (directory != null) {
            try {
                if (Files.exists(directory)) {
                    try (var paths = Files.walk(directory)) {
                        for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) {
                            Files.deleteIfExists(path);
                        }
                    }
                }
            } catch (IOException failure) {
                failure.printStackTrace();
                exitCode = 1;
            }
        }
        System.exit(exitCode);
    }

    private static final class CountingProbe implements TmiKnowledgeProvider.RuntimeProbe {
        private final boolean headless;
        private final Object loadedMod;
        private int findLoadedModCalls;

        private CountingProbe(boolean headless, Object loadedMod) {
            this.headless = headless;
            this.loadedMod = loadedMod;
        }

        @Override
        public boolean isHeadless() {
            return headless;
        }

        @Override
        public Object findLoadedMod(String name) {
            findLoadedModCalls++;
            check("tmi".equals(name), "探测了非 TMI Mod 名称");
            return loadedMod;
        }
    }

    private static final class CountingManager {
        private final Object recipes;
        private int calls;

        private CountingManager(Object recipes) {
            this.recipes = recipes;
        }

        protected Object getRecipes() {
            calls++;
            return recipes;
        }
    }

    private static final class NoGetterManager { }

    private static class FakeRecipe {
        private final String id;
        private final FakeItem owner;
        private final double craftTime;
        private final List<FakeStack> outputs;
        private final List<List<FakeStack>> groups;
        private final String recipeType;

        private FakeRecipe(String id, FakeItem owner, double craftTime, List<FakeStack> outputs,
                           List<List<FakeStack>> groups, String recipeType) {
            this.id = id;
            this.owner = owner;
            this.craftTime = craftTime;
            this.outputs = outputs;
            this.groups = groups;
            this.recipeType = recipeType;
        }

        public String getFlattenID() { return id; }
        public Object getOwnerBlock() { return owner; }
        public Double getCraftTime() { return craftTime; }
        public List<FakeStack> getProductions() { return outputs; }
        public List<List<FakeStack>> getMaterialGroups() { return groups; }
        public FakeRecipeType getRecipeType() { return new FakeRecipeType(recipeType); }
    }

    private static final class NullProductionsRecipe extends FakeRecipe {
        private NullProductionsRecipe(String id) {
            super(id, new FakeItem("mechanical-drill", "block"), 40d, List.of(), List.of(), "crafting");
        }

        @Override
        public List<FakeStack> getProductions() { return null; }
    }

    private static final class ExplodingCraftTimeRecipe extends FakeRecipe {
        private ExplodingCraftTimeRecipe(String id) {
            super(id, new FakeItem("mechanical-drill", "block"), 40d,
                List.of(stack("lead", 0.5d)), List.of(), "crafting");
        }

        @Override
        public Double getCraftTime() {
            throw new IllegalStateException(SECRET_EXCEPTION_TEXT);
        }
    }

    private static final class MissingProductionsRecipe {
        private final String id;

        private MissingProductionsRecipe(String id) {
            this.id = id;
        }

        public String getFlattenID() { return id; }
        public Object getOwnerBlock() { return new FakeItem("mechanical-drill", "block"); }
        public Double getCraftTime() { return 40d; }
        public List<List<FakeStack>> getMaterialGroups() { return List.of(); }
    }

    private static final class FakeItem {
        private final String name;
        private final String typeTag;
        private final String localizedName;
        private final Object item;

        private FakeItem(String name, String typeTag) {
            this(name, typeTag, null);
        }

        private FakeItem(String name, String typeTag, Object item) {
            this.name = name;
            this.typeTag = typeTag;
            this.localizedName = name;
            this.item = item;
        }

        public String getName() { return name; }
        public String getTypeTag() { return typeTag; }
        public String getLocalizedName() { return localizedName; }
    }

    private static final class FakeStack {
        private final FakeItem item;
        private final Double amount;

        private FakeStack(FakeItem item, Number amount) {
            this.item = item;
            this.amount = amount == null ? null : amount.doubleValue();
        }

        public Object getItem() { return item; }
        public Double getAmount() { return amount; }
    }

    private static final class FakeRecipeType {
        private final String name;

        private FakeRecipeType(String name) {
            this.name = name;
        }

        public String getName() { return name; }
    }

    private static final class FakeMeta {
        private final String version;

        private FakeMeta(String version) {
            this.version = version;
        }
    }

    private static final class FakeMod {
        private final FakeMeta meta;
        private final Object main;

        private FakeMod(FakeMeta meta, Object main) {
            this.meta = meta;
            this.main = main;
        }
    }

    private static final class FakeTmiMainClass {
        private static Class<?> cachedType;

        private static Class<?> type() {
            if (cachedType != null) return cachedType;
            var compiler = ToolProvider.getSystemJavaCompiler();
            check(compiler != null, "自检需要 JDK JavaCompiler 建立内存 TMI 主类桩");
            String className = "tmi.TooManyItems";
            String source = "package tmi; public final class TooManyItems {"
                + " public static Object recipesManager; public TooManyItems() {} }";
            DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
            try (StandardJavaFileManager standard = compiler.getStandardFileManager(diagnostics, null, null)) {
                MemoryFileManager memory = new MemoryFileManager(standard);
                JavaFileObject sourceObject = new SourceObject(className, source);
                boolean compiled = Boolean.TRUE.equals(compiler.getTask(null, memory, diagnostics,
                    List.of("--release", "17", "-proc:none"), null, List.of(sourceObject)).call());
                if (!compiled) {
                    StringBuilder message = new StringBuilder("内存 TMI 主类桩编译失败");
                    diagnostics.getDiagnostics().forEach(diagnostic -> message.append("; ")
                        .append(diagnostic.getMessage(null)));
                    throw new IllegalStateException(message.toString());
                }
                cachedType = new MemoryClassLoader(memory.bytecode(),
                    TmiKnowledgeProviderSelfCheck.class.getClassLoader()).loadClass(className);
                return cachedType;
            } catch (IOException | ClassNotFoundException failure) {
                throw new IllegalStateException("无法加载内存 TMI 主类桩", failure);
            }
        }
    }

    private static final class SourceObject extends SimpleJavaFileObject {
        private final String source;

        private SourceObject(String className, String source) {
            super(URI.create("string:///" + className.replace('.', '/') + Kind.SOURCE.extension), Kind.SOURCE);
            this.source = source;
        }

        @Override
        public CharSequence getCharContent(boolean ignoreEncodingErrors) {
            return source;
        }
    }

    private static final class BytecodeObject extends SimpleJavaFileObject {
        private final ByteArrayOutputStream output = new ByteArrayOutputStream();

        private BytecodeObject(String className, Kind kind) {
            super(URI.create("bytes:///" + className.replace('.', '/') + kind.extension), kind);
        }

        @Override
        public ByteArrayOutputStream openOutputStream() {
            return output;
        }
    }

    private static final class MemoryFileManager extends ForwardingJavaFileManager<StandardJavaFileManager> {
        private final Map<String, BytecodeObject> output = new LinkedHashMap<>();

        private MemoryFileManager(StandardJavaFileManager delegate) {
            super(delegate);
        }

        @Override
        public JavaFileObject getJavaFileForOutput(Location location, String className, Kind kind,
                                                   FileObject sibling) {
            BytecodeObject bytecode = new BytecodeObject(className, kind);
            output.put(className, bytecode);
            return bytecode;
        }

        private Map<String, byte[]> bytecode() {
            Map<String, byte[]> result = new LinkedHashMap<>();
            output.forEach((name, file) -> result.put(name, file.output.toByteArray()));
            return result;
        }
    }

    private static final class MemoryClassLoader extends ClassLoader {
        private final Map<String, byte[]> bytecode;

        private MemoryClassLoader(Map<String, byte[]> bytecode, ClassLoader parent) {
            super(parent);
            this.bytecode = bytecode;
        }

        @Override
        protected Class<?> findClass(String name) throws ClassNotFoundException {
            byte[] bytes = bytecode.get(name);
            if (bytes == null) return super.findClass(name);
            return defineClass(name, bytes, 0, bytes.length);
        }
    }
}

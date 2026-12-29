package mindustrymcp.knowledge;

import mindustry.Vars;
import mindustry.ctype.UnlockableContent;

import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/** 通过客户端运行时反射读取 TMI 3.3 配方；无头或 API 不兼容时整体委派原版数据。 */
public final class TmiKnowledgeProvider implements KnowledgeProvider {
    public static final String TMI_SOURCE = "tmi-3.3";
    public static final String VANILLA_SOURCE = "vanilla-v8";
    public static final int MAX_BRANCHES_PER_RECIPE = 16;

    private final VanillaKnowledgeProvider vanilla;
    private final List<Recipe> tmiRecipes;
    private final String degradedReason;
    private final String vanillaSource;

    /** 使用 Mindustry 当前运行时探测客户端与已装载的 TMI。 */
    public TmiKnowledgeProvider(VanillaKnowledgeProvider vanilla) {
        this(vanilla, new VarsRuntimeProbe());
    }

    /** 包级注入点供后续隔离自检验证无头分支与反射失败路径。 */
    TmiKnowledgeProvider(VanillaKnowledgeProvider vanilla, RuntimeProbe runtime) {
        this.vanilla = Objects.requireNonNull(vanilla, "vanilla");
        Objects.requireNonNull(runtime, "runtime");

        Initialization initialization = initialize(runtime);
        this.tmiRecipes = initialization.recipes();
        this.degradedReason = initialization.degradedReason();
        this.vanillaSource = vanilla.capabilities().getOrDefault("source", VANILLA_SOURCE);
    }

    @Override
    public Optional<ResourceInfo> resourceDetails(String resourceId) {
        return vanilla.resourceDetails(resourceId);
    }

    @Override
    public List<Recipe> recipesByOutput(String resourceId) {
        if (!tmiAvailable()) return vanilla.recipesByOutput(resourceId);
        List<Recipe> result = new ArrayList<>();
        for (Recipe recipe : tmiRecipes) {
            for (Recipe.Quantity output : recipe.outputs()) {
                if (Objects.equals(resourceId, output.resourceId())) {
                    result.add(recipe);
                    break;
                }
            }
        }
        return List.copyOf(result);
    }

    @Override
    public List<ResourceUse> usesByInput(String resourceId) {
        if (!tmiAvailable()) return vanilla.usesByInput(resourceId);
        List<ResourceUse> result = new ArrayList<>();
        for (Recipe recipe : tmiRecipes) {
            for (Recipe.Quantity input : recipe.inputs()) {
                if (Objects.equals(resourceId, input.resourceId())) {
                    result.add(toResourceUse(resourceId, recipe, input,
                        input.role() == null ? Recipe.UseRole.RECIPE_INPUT : input.role()));
                }
            }
            for (Recipe.Quantity cost : recipe.buildCost()) {
                if (Objects.equals(resourceId, cost.resourceId())) {
                    result.add(toResourceUse(resourceId, recipe, cost, Recipe.UseRole.BUILD_COST));
                }
            }
        }
        return List.copyOf(result);
    }

    @Override
    public List<Recipe> allRecipes() {
        return tmiAvailable() ? tmiRecipes : vanilla.allRecipes();
    }

    @Override
    public Map<String, String> capabilities() {
        Map<String, String> result = new LinkedHashMap<>(vanilla.capabilities());
        result.put("vanillaSource", vanillaSource);
        result.put("source", tmiAvailable() ? TMI_SOURCE : VANILLA_SOURCE);
        result.put("tmiAvailable", Boolean.toString(tmiAvailable()));
        result.put("degradedReason", degradedReason);
        if (tmiAvailable()) result.put("tmiRecipeCount", Integer.toString(tmiRecipes.size()));
        return Collections.unmodifiableMap(result);
    }

    private Initialization initialize(RuntimeProbe runtime) {
        // 此判定必须位于任何 Mods 访问和 TMI 反射之前。
        if (runtime.isHeadless()) return new Initialization(List.of(), "HEADLESS");

        try {
            Object loadedMod = runtime.findLoadedMod("tmi");
            if (loadedMod == null) return new Initialization(List.of(), "TMI_MISSING");

            Object meta = requiredMember(loadedMod, "meta");
            Object version = requiredMember(meta, "version");
            if (!(version instanceof String versionString)) {
                throw ProviderFailure.apiShape();
            }
            if (!"3.3".equals(versionString)) {
                return new Initialization(List.of(), "UNSUPPORTED_VERSION");
            }

            Object main = requiredMember(loadedMod, "main");
            if (main == null || !"tmi.TooManyItems".equals(main.getClass().getName())) {
                throw ProviderFailure.apiShape();
            }

            // 只从 Mindustry 已加载的 Mod 实例类型读取字段，不使用系统类加载器。
            Field managerField = findField(main.getClass(), "recipesManager");
            if (managerField == null || !Modifier.isStatic(managerField.getModifiers())) {
                throw ProviderFailure.apiShape();
            }
            makeAccessible(managerField, null);
            Object recipesManager = managerField.get(null);
            if (recipesManager == null) throw ProviderFailure.apiShape();

            Method getRecipes = recipesManager.getClass().getDeclaredMethod("getRecipes");
            if (getRecipes.getParameterCount() != 0) throw ProviderFailure.apiShape();
            makeAccessible(getRecipes, recipesManager);
            Object rawRecipes = getRecipes.invoke(recipesManager);
            if (rawRecipes == null) throw ProviderFailure.apiShape();

            List<Recipe> snapshot = readSnapshot(rawRecipes);
            if (snapshot.isEmpty()) return new Initialization(List.of(), "EMPTY_SNAPSHOT");
            return new Initialization(List.copyOf(snapshot), null);
        } catch (ProviderFailure failure) {
            return new Initialization(List.of(), failure.reason());
        } catch (ReflectiveOperationException | RuntimeException | LinkageError failure) {
            return new Initialization(List.of(), "REFLECTION_FAILURE");
        }
    }

    private List<Recipe> readSnapshot(Object rawRecipes) {
        List<Object> recipes = asList(rawRecipes, "API_SHAPE_MISMATCH");
        List<Recipe> result = new ArrayList<>();
        for (Object tmiRecipe : recipes) {
            if (tmiRecipe == null) throw ProviderFailure.incompleteRecipe();
            result.addAll(readRecipeBranches(tmiRecipe));
        }
        return result;
    }

    private List<Recipe> readRecipeBranches(Object tmiRecipe) {
        String recipeId = requiredText(invokeRequired(tmiRecipe, "getFlattenID"));
        Object rawOwner = invokeRequired(tmiRecipe, "getOwnerBlock");
        if (rawOwner == null) throw ProviderFailure.incompleteRecipe();
        ItemDescriptor owner = describeItem(rawOwner);
        if (owner == null) throw ProviderFailure.incompleteRecipe();

        Object craftTimeValue = invokeRequired(tmiRecipe, "getCraftTime");
        if (!(craftTimeValue instanceof Number craftTimeNumber)) throw ProviderFailure.incompleteRecipe();
        double craftTime = craftTimeNumber.doubleValue();

        Object rawProductions = invokeRequired(tmiRecipe, "getProductions");
        List<StackSnapshot> outputs = readStackList(rawProductions, craftTime);

        Object rawGroups = invokeRequired(tmiRecipe, "getMaterialGroups");
        List<List<StackSnapshot>> groups = readMaterialGroups(rawGroups, craftTime);
        int branchCount = branchCount(groups);
        if (branchCount > MAX_BRANCHES_PER_RECIPE) {
            throw new ProviderFailure("EXPANSION_LIMIT_EXCEEDED");
        }

        String recipeType = optionalRecipeType(tmiRecipe);
        boolean buildingRecipe = "building".equalsIgnoreCase(recipeType);
        List<List<StackSnapshot>> branches = expandGroups(groups, branchCount);
        List<Recipe> result = new ArrayList<>(branches.size());
        for (int branchIndex = 0; branchIndex < branches.size(); branchIndex++) {
            String branchId = branches.size() == 1 ? recipeId : recipeId + "#branch-" + (branchIndex + 1);
            Recipe.Builder builder = Recipe.builder(branchId)
                .producer(owner.displayName(), owner.className())
                .metadata("source", TMI_SOURCE);

            for (StackSnapshot output : outputs) {
                builder.output(Recipe.Quantity.output(output.resourceId(), output.type(), output.value(),
                    output.unit(), output.basis(), Recipe.OutputMode.CO_PRODUCT));
            }
            for (StackSnapshot input : branches.get(branchIndex)) {
                Recipe.Quantity quantity = Recipe.Quantity.input(input.resourceId(), input.type(), input.value(),
                    input.unit(), input.basis(), buildingRecipe
                        ? Recipe.UseRole.BUILD_COST : Recipe.UseRole.RECIPE_INPUT, false);
                if (buildingRecipe) builder.buildCost(quantity);
                else builder.input(quantity);
            }
            result.add(builder.build());
        }
        return result;
    }

    private List<StackSnapshot> readStackList(Object rawStacks, double craftTime) {
        if (rawStacks == null) throw ProviderFailure.incompleteRecipe();
        List<Object> values = asList(rawStacks, "INCOMPLETE_RECIPE");
        List<StackSnapshot> result = new ArrayList<>(values.size());
        for (Object stack : values) {
            if (stack == null) throw ProviderFailure.incompleteRecipe();
            Object rawItem = invokeRequired(stack, "getItem");
            ItemDescriptor item = describeItem(rawItem);
            if (item == null) throw ProviderFailure.incompleteRecipe();
            double perTick = numericAmount(stack);
            if (!Double.isFinite(perTick)) throw ProviderFailure.incompleteRecipe();
            result.add(convertAmount(item, perTick, craftTime));
        }
        return List.copyOf(result);
    }

    private List<List<StackSnapshot>> readMaterialGroups(Object rawGroups, double craftTime) {
        if (rawGroups == null) throw ProviderFailure.incompleteRecipe();
        List<Object> rawGroupList = asList(rawGroups, "INCOMPLETE_RECIPE");
        List<List<StackSnapshot>> groups = new ArrayList<>(rawGroupList.size());
        for (Object rawGroup : rawGroupList) {
            List<StackSnapshot> group = readStackList(rawGroup, craftTime);
            if (group.isEmpty()) throw ProviderFailure.incompleteRecipe();
            groups.add(group);
        }
        return List.copyOf(groups);
    }

    private static int branchCount(List<List<StackSnapshot>> groups) {
        int result = 1;
        for (List<StackSnapshot> group : groups) {
            if (group.isEmpty()) throw ProviderFailure.incompleteRecipe();
            if (result > MAX_BRANCHES_PER_RECIPE / group.size()) return MAX_BRANCHES_PER_RECIPE + 1;
            result *= group.size();
        }
        return result;
    }

    private static List<List<StackSnapshot>> expandGroups(List<List<StackSnapshot>> groups, int branchCount) {
        List<List<StackSnapshot>> branches = new ArrayList<>(branchCount);
        branches.add(new ArrayList<>());
        for (List<StackSnapshot> group : groups) {
            List<List<StackSnapshot>> expanded = new ArrayList<>(branches.size() * group.size());
            for (List<StackSnapshot> branch : branches) {
                for (StackSnapshot option : group) {
                    List<StackSnapshot> next = new ArrayList<>(branch);
                    next.add(option);
                    expanded.add(next);
                }
            }
            branches = expanded;
        }
        List<List<StackSnapshot>> immutable = new ArrayList<>(branches.size());
        for (List<StackSnapshot> branch : branches) immutable.add(List.copyOf(branch));
        return List.copyOf(immutable);
    }

    private static StackSnapshot convertAmount(ItemDescriptor item, double perTick, double craftTime) {
        if (item.type() == Recipe.ResourceType.LIQUID || item.type() == Recipe.ResourceType.POWER) {
            double perSecond = perTick * 60d;
            if (Double.isFinite(perSecond)) {
                return new StackSnapshot(item.resourceId(), item.type(), perSecond,
                    item.type() == Recipe.ResourceType.POWER ? "power/s" : "liquid/s", "perSecond");
            }
            return perTickSnapshot(item, perTick);
        }
        if ((item.type() == Recipe.ResourceType.ITEM || item.type() == Recipe.ResourceType.UNIT)
            && Double.isFinite(craftTime) && craftTime > 0d) {
            double perCraft = perTick * craftTime;
            if (Double.isFinite(perCraft)) {
                return new StackSnapshot(item.resourceId(), item.type(), perCraft,
                    item.type() == Recipe.ResourceType.UNIT ? "units" : "items", "perCraft");
            }
        }
        return perTickSnapshot(item, perTick);
    }

    private static StackSnapshot perTickSnapshot(ItemDescriptor item, double perTick) {
        String unit = switch (item.type()) {
            case LIQUID -> "liquid/tick";
            case POWER -> "power/tick";
            case UNIT -> "units/tick";
            case ITEM -> "items/tick";
            case BLOCK -> "blocks/tick";
            case HEAT -> "heat/tick";
            case UNKNOWN -> "unknown/tick";
        };
        return new StackSnapshot(item.resourceId(), item.type(), perTick, unit, "perTick");
    }

    private static double numericAmount(Object stack) {
        Method numericGetter = findNumericNoArgMethod(stack.getClass(), "getAmount");
        if (numericGetter != null) {
            return numberResult(invoke(stack, numericGetter));
        }
        // Kotlin 版本可能同时暴露格式化用 getAmount() 与数值属性；最后回退到属性字段。
        Object value = readOptionalMember(stack, "amount");
        if (value instanceof Number number) return number.doubleValue();
        throw ProviderFailure.apiShape();
    }

    private static ItemDescriptor describeItem(Object recipeItem) {
        if (recipeItem == null) return null;
        Object rawName = invokeRequired(recipeItem, "getName");
        String name = requiredText(rawName);
        Object rawType = invokeRequired(recipeItem, "getTypeTag");
        String typeTag = requiredText(rawType).toLowerCase(Locale.ROOT);
        Object rawLocalizedName = invokeOptional(recipeItem, "getLocalizedName");
        String displayName = rawLocalizedName instanceof String localized && !localized.isBlank()
            ? localized : name;
        Object rawContent = readOptionalMember(recipeItem, "item");
        if (rawContent == Missing.VALUE) rawContent = null;
        String className = rawContent == null ? null : rawContent.getClass().getSimpleName();

        Recipe.ResourceType type = contentResourceType(rawContent);
        if (type == Recipe.ResourceType.UNKNOWN) {
            String recipeItemClass = recipeItem.getClass().getName();
            if ("tmi.recipe.types.PowerMark".equals(recipeItemClass)) type = Recipe.ResourceType.POWER;
            else if ("tmi.recipe.types.HeatMark".equals(recipeItemClass)) type = Recipe.ResourceType.HEAT;
        }
        if (type == Recipe.ResourceType.UNKNOWN) type = switch (typeTag) {
            case "item" -> Recipe.ResourceType.ITEM;
            case "liquid" -> Recipe.ResourceType.LIQUID;
            case "unit" -> Recipe.ResourceType.UNIT;
            case "block" -> Recipe.ResourceType.BLOCK;
            case "power" -> Recipe.ResourceType.POWER;
            case "heat" -> Recipe.ResourceType.HEAT;
            default -> Recipe.ResourceType.UNKNOWN;
        };
        String resourceId = switch (type) {
            case POWER -> "power:electricity";
            case HEAT -> "heat:heat";
            case ITEM -> "item:" + name;
            case LIQUID -> "liquid:" + name;
            case UNIT -> "unit:" + name;
            case BLOCK -> "block:" + name;
            case UNKNOWN -> "unknown:" + typeTag + ":" + name;
        };
        return new ItemDescriptor(resourceId, type, displayName, className);
    }

    private static Recipe.ResourceType contentResourceType(Object rawContent) {
        if (!(rawContent instanceof UnlockableContent content)) return Recipe.ResourceType.UNKNOWN;
        return switch (content.getContentType()) {
            case item -> Recipe.ResourceType.ITEM;
            case liquid -> Recipe.ResourceType.LIQUID;
            case unit -> Recipe.ResourceType.UNIT;
            case block -> Recipe.ResourceType.BLOCK;
            default -> Recipe.ResourceType.UNKNOWN;
        };
    }

    private static String optionalRecipeType(Object recipe) {
        Object rawType = invokeOptional(recipe, "getRecipeType");
        if (rawType == null) return "";
        Object rawName = invokeOptional(rawType, "getName");
        return rawName instanceof String name ? name : "";
    }

    private static ResourceUse toResourceUse(String resourceId, Recipe recipe, Recipe.Quantity quantity,
                                             Recipe.UseRole role) {
        return new ResourceUse(resourceId, recipe.id(), recipe.producer(), role, quantity.value(), quantity.unit(),
            quantity.basis(), recipe.status().name().toLowerCase(Locale.ROOT), recipe.conditions());
    }

    private boolean tmiAvailable() {
        return degradedReason == null;
    }

    private static List<Object> asList(Object value, String failureReason) {
        if (value instanceof Iterable<?> iterable) {
            List<Object> result = new ArrayList<>();
            for (Object item : iterable) result.add(item);
            return result;
        }
        if (value.getClass().isArray()) {
            int length = java.lang.reflect.Array.getLength(value);
            List<Object> result = new ArrayList<>(length);
            for (int index = 0; index < length; index++) {
                result.add(java.lang.reflect.Array.get(value, index));
            }
            return result;
        }
        throw new ProviderFailure(failureReason);
    }

    private static double numberResult(Object value) {
        if (!(value instanceof Number number)) throw ProviderFailure.incompleteRecipe();
        return number.doubleValue();
    }

    private static String requiredText(Object value) {
        if (!(value instanceof String text) || text.isBlank()) throw ProviderFailure.incompleteRecipe();
        return text;
    }

    private static Object requiredMember(Object target, String name) {
        if (target == null) throw ProviderFailure.apiShape();
        Object value = readOptionalMember(target, name);
        if (value == Missing.VALUE) throw ProviderFailure.apiShape();
        return value;
    }

    private static Object readOptionalMember(Object target, String name) {
        if (target == null) return null;
        Field field = findField(target.getClass(), name);
        if (field != null) {
            try {
                makeAccessible(field, target);
                return field.get(target);
            } catch (ReflectiveOperationException | RuntimeException failure) {
                throw ProviderFailure.reflectionFailure();
            }
        }
        String getterName = "get" + Character.toUpperCase(name.charAt(0)) + name.substring(1);
        Method getter = findNoArgMethod(target.getClass(), getterName);
        if (getter == null) return Missing.VALUE;
        return invoke(target, getter);
    }

    private static Object invokeRequired(Object target, String methodName) {
        if (target == null) throw ProviderFailure.incompleteRecipe();
        Method method = findNoArgMethod(target.getClass(), methodName);
        if (method == null) throw ProviderFailure.apiShape();
        return invoke(target, method);
    }

    private static Object invokeOptional(Object target, String methodName) {
        if (target == null) return null;
        Method method = findNoArgMethod(target.getClass(), methodName);
        return method == null ? null : invoke(target, method);
    }

    private static Object invoke(Object target, Method method) {
        try {
            makeAccessible(method, target);
            return method.invoke(target);
        } catch (IllegalAccessException | InvocationTargetException | RuntimeException failure) {
            throw ProviderFailure.reflectionFailure();
        }
    }

    private static Method findNoArgMethod(Class<?> type, String name) {
        for (Class<?> current = type; current != null; current = current.getSuperclass()) {
            try {
                Method method = current.getDeclaredMethod(name);
                if (method.getParameterCount() == 0) return method;
            } catch (NoSuchMethodException ignored) {
                // 继续检查父类；不记录异常内容。
            }
        }
        try {
            Method method = type.getMethod(name);
            return method.getParameterCount() == 0 ? method : null;
        } catch (NoSuchMethodException ignored) {
            return null;
        }
    }

    private static Method findNumericNoArgMethod(Class<?> type, String name) {
        for (Class<?> current = type; current != null; current = current.getSuperclass()) {
            for (Method method : current.getDeclaredMethods()) {
                if (method.getName().equals(name) && method.getParameterCount() == 0
                    && isNumericType(method.getReturnType())) {
                    return method;
                }
            }
        }
        for (Method method : type.getMethods()) {
            if (method.getName().equals(name) && method.getParameterCount() == 0
                && isNumericType(method.getReturnType())) {
                return method;
            }
        }
        return null;
    }

    private static boolean isNumericType(Class<?> type) {
        return Number.class.isAssignableFrom(type) || type == byte.class || type == short.class
            || type == int.class || type == long.class || type == float.class || type == double.class;
    }

    private static Field findField(Class<?> type, String name) {
        for (Class<?> current = type; current != null; current = current.getSuperclass()) {
            try {
                return current.getDeclaredField(name);
            } catch (NoSuchFieldException ignored) {
                // 继续检查父类；不记录异常内容。
            }
        }
        return null;
    }

    private static void makeAccessible(Field field, Object target) {
        try {
            if (!field.canAccess(target)) field.setAccessible(true);
        } catch (RuntimeException failure) {
            throw ProviderFailure.reflectionFailure();
        }
    }

    private static void makeAccessible(Method method, Object target) {
        try {
            if (!method.canAccess(target)) method.setAccessible(true);
        } catch (RuntimeException failure) {
            throw ProviderFailure.reflectionFailure();
        }
    }

    private static final class VarsRuntimeProbe implements RuntimeProbe {
        @Override
        public boolean isHeadless() {
            return Vars.headless;
        }

        @Override
        public Object findLoadedMod(String name) {
            return Vars.mods == null ? null : Vars.mods.getMod(name);
        }
    }

    /** 运行时入口抽象；无头检查先于任何加载器访问。 */
    interface RuntimeProbe {
        boolean isHeadless();
        Object findLoadedMod(String name);
    }

    private record Initialization(List<Recipe> recipes, String degradedReason) {}
    private record ItemDescriptor(String resourceId, Recipe.ResourceType type, String displayName, String className) {}
    private record StackSnapshot(String resourceId, Recipe.ResourceType type, Double value, String unit, String basis) {}

    private static final class ProviderFailure extends RuntimeException {
        private final String reason;

        private ProviderFailure(String reason) {
            super(reason, null, false, false);
            this.reason = reason;
        }

        private String reason() { return reason; }
        private static ProviderFailure apiShape() { return new ProviderFailure("API_SHAPE_MISMATCH"); }
        private static ProviderFailure incompleteRecipe() { return new ProviderFailure("INCOMPLETE_RECIPE"); }
        private static ProviderFailure reflectionFailure() { return new ProviderFailure("REFLECTION_FAILURE"); }
    }

    private enum Missing { VALUE }
}

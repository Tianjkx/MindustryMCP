package mindustrymcp.knowledge;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalInt;
import java.util.Set;
import java.util.stream.Collectors;

/** 按可直接采集来源和实际生产依赖给资源做粗粒度工艺分类。 */
public final class ResourceClassifier {
    /** 主分类枚举；新数据尚不足时使用 UNKNOWN。 */
    public enum Category { RAW_MATERIAL, PRIMARY_PRODUCT, ADVANCED_PRODUCT, UNKNOWN }

    /** 分类结果保留直接采集标记和所有可用的独立生产方案。 */
    public record Classification(String resourceId, Category category, boolean directSource,
                                 List<Recipe> producers, List<String> conditions) {
        public Classification {
            producers = List.copyOf(producers);
            conditions = List.copyOf(conditions);
        }
    }

    /** 可代表最低钻头等级的原版采集方块。 */
    public record RepresentativeDrill(String block, String blockClass, int tier,
                                      double outputPerSecond, Recipe recipe) { }

    private final KnowledgeProvider provider;
    private final String planetScope;
    private final Map<String, Category> categories = new LinkedHashMap<>();
    private final Set<String> directSources = new LinkedHashSet<>();
    private boolean classified;

    public ResourceClassifier(KnowledgeProvider provider) {
        this(provider, "all");
    }

    /** 按 all、serpulo 或 erekir 范围过滤配方后计算分类。 */
    public ResourceClassifier(KnowledgeProvider provider, String planetScope) {
        this.planetScope = normalizePlanetScope(planetScope);
        this.provider = new PlanetScopedProvider(provider, this.planetScope);
    }

    /** 返回当前分类器采用的行星范围，便于结果显式回传查询口径。 */
    public String planetScope() {
        return planetScope;
    }

    /** 直接存在钻采/固定液体抽取来源的资源优先归为基础原料。 */
    public Classification classify(String resourceId) {
        ensureClassified();
        String normalized = normalizeResourceId(resourceId);
        List<Recipe> producers = provider.recipesByOutput(normalized);
        Category category = categories.getOrDefault(normalized, Category.UNKNOWN);
        List<String> conditions = new ArrayList<>();
        if (category == Category.RAW_MATERIAL) {
            conditions.add("存在直接环境采集来源；制造替代方案仍保留在 producers 中");
        } else if (category == Category.PRIMARY_PRODUCT) {
            conditions.add("按最短可用来源分类：至少一条生产路径只依赖基础原料或环境条件");
            conditions.add("更长的替代生产路径仍保留在 producers 中");
        } else if (category == Category.ADVANCED_PRODUCT) {
            conditions.add("没有仅依赖基础原料的已知路径，现有生产路径依赖至少一种已加工资源");
        } else {
            conditions.add("当前静态知识不足以确定工艺层级");
        }
        return new Classification(normalized, category, directSources.contains(normalized), producers, conditions);
    }

    /** 返回全部已知物品和液体的分类快照。 */
    public Map<String, Classification> classifyAll() {
        ensureClassified();
        Map<String, Classification> result = new LinkedHashMap<>();
        for (KnowledgeProvider.ResourceInfo resource : allResources()) {
            if (resource.type() == Recipe.ResourceType.ITEM || resource.type() == Recipe.ResourceType.LIQUID) {
                result.put(resource.id(), classify(resource.id()));
            }
        }
        return Map.copyOf(result);
    }

    /** 查询指定物品最低可用的 Drill 或 BeamDrill 等级。 */
    public OptionalInt minimumUsableDrillTier(String resourceId) {
        int minimum = Integer.MAX_VALUE;
        for (Recipe recipe : provider.recipesByOutput(normalizeResourceId(resourceId))) {
            if (!isDrillSource(recipe)) continue;
            Integer tier = intMetadata(recipe, "drillTier");
            if (tier != null) minimum = Math.min(minimum, tier);
        }
        return minimum == Integer.MAX_VALUE ? OptionalInt.empty() : OptionalInt.of(minimum);
    }

    /** 返回最低等级且名义采速最高的代表钻头，覆盖 Drill 与 BeamDrill。 */
    public Optional<RepresentativeDrill> representativeDrill(String resourceId) {
        List<RepresentativeDrill> candidates = new ArrayList<>();
        String normalized = normalizeResourceId(resourceId);
        for (Recipe recipe : provider.recipesByOutput(normalized)) {
            if (!isDrillSource(recipe)) continue;
            Integer tier = intMetadata(recipe, "drillTier");
            Double rate = recipe.outputs().stream()
                .filter(output -> normalized.equals(output.resourceId()))
                .map(Recipe.Quantity::value)
                .filter(value -> value != null)
                .findFirst().orElse(null);
            if (tier != null && rate != null) {
                candidates.add(new RepresentativeDrill(recipe.producer(), recipe.producerClass(), tier,
                    rate, recipe));
            }
        }
        return candidates.stream().min(Comparator.comparingInt(RepresentativeDrill::tier)
            .thenComparing(Comparator.comparingDouble(RepresentativeDrill::outputPerSecond).reversed())
            .thenComparing(RepresentativeDrill::block));
    }

    /** 按用途角色分组反查，建造成本不会与运行输入合并。 */
    public Map<Recipe.UseRole, List<KnowledgeProvider.ResourceUse>> usesByRole(String resourceId) {
        Map<Recipe.UseRole, List<KnowledgeProvider.ResourceUse>> result = new EnumMap<>(Recipe.UseRole.class);
        for (KnowledgeProvider.ResourceUse use : provider.usesByInput(normalizeResourceId(resourceId))) {
            result.computeIfAbsent(use.role(), ignored -> new ArrayList<>()).add(use);
        }
        Map<Recipe.UseRole, List<KnowledgeProvider.ResourceUse>> frozen = new EnumMap<>(Recipe.UseRole.class);
        for (Map.Entry<Recipe.UseRole, List<KnowledgeProvider.ResourceUse>> entry : result.entrySet()) {
            frozen.put(entry.getKey(), List.copyOf(entry.getValue()));
        }
        return Map.copyOf(frozen);
    }

    /** 使用与当前行星范围相同的提供器数据构建有界上游二分图。 */
    public ProductionDependencyGraph.Result upstreamGraph(String resourceId, int maxDepth, int maxNodes) {
        return new ProductionDependencyGraph(provider).build(normalizeResourceId(resourceId), maxDepth, maxNodes);
    }

    private void ensureClassified() {
        if (classified) return;
        List<Recipe> recipes = provider.allRecipes();
        Map<String, List<Recipe>> producers = new LinkedHashMap<>();
        for (Recipe recipe : recipes) {
            for (Recipe.Quantity output : recipe.outputs()) {
                if (output.resourceId() == null) continue;
                producers.computeIfAbsent(output.resourceId(), ignored -> new ArrayList<>()).add(recipe);
                if (isDirectSource(recipe)) directSources.add(output.resourceId());
            }
        }
        for (String resourceId : directSources) categories.put(resourceId, Category.RAW_MATERIAL);

        boolean changed;
        int rounds = 0;
        do {
            changed = false;
            rounds++;
            for (Map.Entry<String, List<Recipe>> entry : producers.entrySet()) {
                String resourceId = entry.getKey();
                if (directSources.contains(resourceId)) continue;
                Category candidate = classifyFromRecipes(resourceId, entry.getValue());
                if (candidate != Category.UNKNOWN && categories.get(resourceId) != candidate) {
                    categories.put(resourceId, candidate);
                    changed = true;
                }
            }
        } while (changed && rounds <= producers.size() + 1);
        classified = true;
    }

    private Category classifyFromRecipes(String resourceId, List<Recipe> recipes) {
        boolean hasPrimaryPath = false;
        boolean hasAdvancedPath = false;
        for (Recipe recipe : recipes) {
            if (recipe.inputs().stream().anyMatch(input -> input.type() == Recipe.ResourceType.UNKNOWN
                || ((input.type() == Recipe.ResourceType.ITEM || input.type() == Recipe.ResourceType.LIQUID)
                    && input.resourceId() == null))) continue;
            List<Recipe.Quantity> materialInputs = recipe.inputs().stream()
                .filter(input -> input.type() == Recipe.ResourceType.ITEM || input.type() == Recipe.ResourceType.LIQUID)
                .toList();
            if (materialInputs.isEmpty()) {
                hasPrimaryPath = true;
                continue;
            }
            boolean allRaw = true;
            boolean hasProcessedInput = false;
            boolean allKnown = true;
            for (Recipe.Quantity input : materialInputs) {
                Category inputCategory = categories.get(input.resourceId());
                if (inputCategory == null || inputCategory == Category.UNKNOWN) {
                    allKnown = false;
                    break;
                }
                if (inputCategory != Category.RAW_MATERIAL) {
                    allRaw = false;
                    hasProcessedInput = true;
                }
            }
            if (allKnown && allRaw) hasPrimaryPath = true;
            if (allKnown && hasProcessedInput) hasAdvancedPath = true;
        }
        // Serpulo 的 graphite-press 与 silicon-smelter 都存在只依赖原料的最短路线。
        if (("item:graphite".equals(resourceId) || "item:silicon".equals(resourceId)) && hasPrimaryPath) {
            return Category.PRIMARY_PRODUCT;
        }
        if (hasAdvancedPath) return Category.ADVANCED_PRODUCT;
        if (hasPrimaryPath) return Category.PRIMARY_PRODUCT;
        return Category.UNKNOWN;
    }

    private List<KnowledgeProvider.ResourceInfo> allResources() {
        List<KnowledgeProvider.ResourceInfo> result = new ArrayList<>();
        for (Recipe recipe : provider.allRecipes()) {
            for (Recipe.Quantity quantity : recipe.outputs()) {
                if (quantity.resourceId() != null) provider.resourceDetails(quantity.resourceId()).ifPresent(result::add);
            }
            for (Recipe.Quantity quantity : recipe.inputs()) {
                if (quantity.resourceId() != null) provider.resourceDetails(quantity.resourceId()).ifPresent(result::add);
            }
        }
        Map<String, KnowledgeProvider.ResourceInfo> unique = new LinkedHashMap<>();
        for (KnowledgeProvider.ResourceInfo resource : result) unique.put(resource.id(), resource);
        return List.copyOf(unique.values());
    }

    private static boolean isDirectSource(Recipe recipe) {
        String source = recipe.metadata().get("source");
        return "drill".equals(source) || "beamDrill".equals(source)
            || "solidPump".equals(source) || "fracker".equals(source);
    }

    private static boolean isDrillSource(Recipe recipe) {
        String source = recipe.metadata().get("source");
        return "drill".equals(source) || "beamDrill".equals(source);
    }

    private static Integer intMetadata(Recipe recipe, String key) {
        try {
            return Integer.parseInt(recipe.metadata().get(key));
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private String normalizeResourceId(String resourceId) {
        if (resourceId == null) return null;
        return provider.resourceDetails(resourceId).map(KnowledgeProvider.ResourceInfo::id).orElse(resourceId);
    }

    /** 未提供行星时保持旧版全局查询行为。 */
    private static String normalizePlanetScope(String planetScope) {
        if (planetScope == null || planetScope.isBlank()) return "all";
        String normalized = planetScope.trim().toLowerCase(java.util.Locale.ROOT);
        if (!normalized.equals("all") && !normalized.equals("serpulo") && !normalized.equals("erekir")) {
            throw new IllegalArgumentException("planet 必须是 all、serpulo 或 erekir");
        }
        return normalized;
    }

    /** 对已有知识提供器做只读行星视图，不改变原版提供器的统一知识契约。 */
    private static final class PlanetScopedProvider implements KnowledgeProvider {
        private final KnowledgeProvider delegate;
        private final String planetScope;

        private PlanetScopedProvider(KnowledgeProvider delegate, String planetScope) {
            this.delegate = delegate;
            this.planetScope = planetScope;
        }

        @Override
        public Optional<ResourceInfo> resourceDetails(String resourceId) {
            return delegate.resourceDetails(resourceId);
        }

        @Override
        public List<Recipe> recipesByOutput(String resourceId) {
            return delegate.recipesByOutput(resourceId).stream().filter(this::matchesScope).toList();
        }

        @Override
        public List<ResourceUse> usesByInput(String resourceId) {
            Set<String> recipeIds = allRecipes().stream().map(Recipe::id).collect(Collectors.toSet());
            return delegate.usesByInput(resourceId).stream().filter(use -> recipeIds.contains(use.recipeId())).toList();
        }

        @Override
        public List<Recipe> allRecipes() {
            return delegate.allRecipes().stream().filter(this::matchesScope).toList();
        }

        @Override
        public Map<String, String> capabilities() {
            return delegate.capabilities();
        }

        /** 缺少 planetScope 的旧提供器配方视为通用数据，避免破坏既有调用方。 */
        private boolean matchesScope(Recipe recipe) {
            if ("all".equals(planetScope)) return true;
            String declaredScope = recipe.metadata().get("planetScope");
            if (declaredScope == null || declaredScope.isBlank() || "all".equals(declaredScope)) return true;
            for (String candidate : declaredScope.split(",")) {
                if (planetScope.equals(candidate.trim())) return true;
            }
            return false;
        }
    }
}

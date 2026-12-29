package mindustrymcp;

import arc.util.serialization.Jval;
import mindustrymcp.knowledge.KnowledgeProvider;
import mindustrymcp.knowledge.ProductionDependencyGraph;
import mindustrymcp.knowledge.Recipe;
import mindustrymcp.knowledge.ResourceClassifier;
import mindustrymcp.knowledge.TmiKnowledgeProvider;
import mindustrymcp.knowledge.VanillaKnowledgeProvider;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalInt;

/** 注册原版只读知识查询 Bridge 方法。 */
public final class KnowledgeHandlers {
    private static final Map<String, ResourceClassifier> CLASSIFIERS = new LinkedHashMap<>();
    private static KnowledgeProvider provider;

    private KnowledgeHandlers() {}

    /** 将知识查询方法注册到 Bridge 主线程调度器。 */
    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("get_production_chain", KnowledgeHandlers::getProductionChain);
    }

    /** 返回资源详情、分类、全部生产者、用途和有界上游二分图。 */
    private static Jval getProductionChain(Jval params) {
        String name = requiredString(params, "name").trim().toLowerCase(Locale.ROOT);
        if (name.isEmpty()) throw invalid("name 不能为空");

        String kind = optionalString(params, "kind", "").trim().toLowerCase(Locale.ROOT);
        String planetScope = optionalString(params, "planet", "all").trim().toLowerCase(Locale.ROOT);
        if (planetScope.isEmpty()) planetScope = "all";
        if (!planetScope.equals("all") && !planetScope.equals("serpulo") && !planetScope.equals("erekir")) {
            throw invalid("planet 必须是 all、serpulo 或 erekir");
        }

        int requestedDepth = optionalInt(params, "maxDepth", ProductionDependencyGraph.DEFAULT_MAX_DEPTH);
        int requestedNodes = optionalInt(params, "maxNodes", ProductionDependencyGraph.DEFAULT_MAX_NODES);
        if (requestedDepth < 0) throw invalid("maxDepth 不能小于 0");
        if (requestedNodes < 1) throw invalid("maxNodes 必须至少为 1");
        int maxDepth = Math.min(requestedDepth, ProductionDependencyGraph.HARD_MAX_DEPTH);
        int maxNodes = Math.min(requestedNodes, ProductionDependencyGraph.HARD_MAX_NODES);

        KnowledgeProvider knowledgeProvider = provider();
        String resourceId = resolveResourceId(knowledgeProvider, name, kind);
        KnowledgeProvider.ResourceInfo resource = knowledgeProvider.resourceDetails(resourceId)
            .orElseThrow(() -> new BridgeDispatcher.BridgeException(
                "RESOURCE_NOT_FOUND", "未找到资源: " + name + (kind.isEmpty() ? "" : " (" + kind + ")")));
        String resolvedKind = resource.type().name().toLowerCase(Locale.ROOT);
        ResourceClassifier classifier = classifier(planetScope);
        ResourceClassifier.Classification classification = classifier.classify(resource.id());

        Jval result = JsonUtil.obj();
        result.put("kind", resolvedKind);
        result.put("planetScope", planetScope);
        result.put("resource", resourceJson(resource));
        result.put("classification", classificationJson(classification, planetScope));
        result.put("minimumDrillTier", optionalIntJson(classifier.minimumUsableDrillTier(resource.id())));
        result.put("representativeDrill", representativeDrillJson(classifier.representativeDrill(resource.id())));

        Jval producers = JsonUtil.arr();
        for (Recipe recipe : classification.producers()) producers.add(recipe.toJson());
        result.put("producers", producers);

        result.put("uses", usesJson(classifier.usesByRole(resource.id())));
        ProductionDependencyGraph.Result graph = classifier.upstreamGraph(resource.id(), requestedDepth, requestedNodes);
        result.put("upstreamGraph", graphJson(graph));
        result.put("limits", limitsJson(requestedDepth, maxDepth, requestedNodes, maxNodes));
        result.put("capabilities", capabilitiesJson(knowledgeProvider));
        return result;
    }

    /** 延迟创建提供器，保证内容表已由 Mindustry 完成初始化。 */
    private static KnowledgeProvider provider() {
        if (provider == null) {
            VanillaKnowledgeProvider vanilla = new VanillaKnowledgeProvider();
            provider = new TmiKnowledgeProvider(vanilla);
        }
        return provider;
    }

    /** 每个星球范围单独缓存分类快照，避免不同视角相互污染。 */
    private static ResourceClassifier classifier(String planetScope) {
        return CLASSIFIERS.computeIfAbsent(planetScope, scope -> new ResourceClassifier(provider(), scope));
    }

    /** 按明确 kind 或 item/liquid/unit 顺序解析资源内部名。 */
    private static String resolveResourceId(KnowledgeProvider knowledgeProvider, String name, String kind) {
        if (name.contains(":")) {
            Optional<KnowledgeProvider.ResourceInfo> exact = knowledgeProvider.resourceDetails(name);
            if (exact.isPresent() && (kind.isEmpty() || exact.get().type().name().equalsIgnoreCase(kind))) {
                return exact.get().id();
            }
            if (exact.isPresent()) throw invalid("name 的资源类型与 kind 不一致");
        }
        if (!kind.isEmpty()) {
            if (!kind.equals("item") && !kind.equals("liquid") && !kind.equals("unit")) {
                throw invalid("kind 必须是 item、liquid 或 unit");
            }
            String resourceId = kind + ":" + name;
            if (knowledgeProvider.resourceDetails(resourceId).isPresent()) return resourceId;
            return resourceId;
        }
        for (String candidateKind : List.of("item", "liquid", "unit")) {
            String resourceId = candidateKind + ":" + name;
            if (knowledgeProvider.resourceDetails(resourceId).isPresent()) return resourceId;
        }
        return name;
    }

    /** 序列化资源元数据，并将未知 hardness 保留为 JSON null。 */
    private static Jval resourceJson(KnowledgeProvider.ResourceInfo resource) {
        Jval json = JsonUtil.obj();
        json.put("id", resource.id());
        json.put("name", resource.name());
        json.put("type", resource.type().name().toLowerCase(Locale.ROOT));
        putNullable(json, "hardness", resource.hardness());
        json.put("status", resource.status());
        json.put("conditions", stringsJson(resource.conditions()));
        return json;
    }

    /** 明确回传分类规则与查询行星，避免跨星球分类被误读为全局结论。 */
    private static Jval classificationJson(ResourceClassifier.Classification classification, String planetScope) {
        Jval json = JsonUtil.obj();
        json.put("category", classification.category().name().toLowerCase(Locale.ROOT));
        json.put("directSource", classification.directSource());
        json.put("planetScope", planetScope);
        json.put("decisionBasis", stringsJson(classification.conditions()));
        return json;
    }

    /** 序列化最低等级代表钻头；无已知钻头时返回 null。 */
    private static Jval representativeDrillJson(Optional<ResourceClassifier.RepresentativeDrill> representative) {
        if (representative.isEmpty()) return Jval.NULL;
        ResourceClassifier.RepresentativeDrill drill = representative.get();
        Jval json = JsonUtil.obj();
        json.put("block", drill.block());
        json.put("blockClass", drill.blockClass());
        json.put("tier", drill.tier());
        json.put("outputPerSecond", drill.outputPerSecond());
        json.put("recipe", drill.recipe().toJson());
        return json;
    }

    /** 按四种用途角色分别序列化反查结果，未知数量不写成 0。 */
    private static Jval usesJson(Map<Recipe.UseRole, List<KnowledgeProvider.ResourceUse>> uses) {
        Jval json = JsonUtil.obj();
        json.put("recipeInput", resourceUsesJson(uses.get(Recipe.UseRole.RECIPE_INPUT)));
        json.put("buildCost", resourceUsesJson(uses.get(Recipe.UseRole.BUILD_COST)));
        json.put("fuelOrAmmo", resourceUsesJson(uses.get(Recipe.UseRole.FUEL_OR_AMMO)));
        json.put("unitInput", resourceUsesJson(uses.get(Recipe.UseRole.UNIT_INPUT)));
        return json;
    }

    /** 将用途条目完整保留其配方、角色、单位和数据状态。 */
    private static Jval resourceUsesJson(List<KnowledgeProvider.ResourceUse> uses) {
        Jval array = JsonUtil.arr();
        if (uses == null) return array;
        for (KnowledgeProvider.ResourceUse use : uses) {
            Jval json = JsonUtil.obj();
            json.put("resourceId", use.resourceId());
            json.put("recipeId", use.recipeId());
            putNullable(json, "producer", use.producer());
            json.put("role", use.role().name().toLowerCase(Locale.ROOT));
            putNullable(json, "value", use.value());
            putNullable(json, "unit", use.unit());
            putNullable(json, "basis", use.basis());
            json.put("status", use.status());
            json.put("conditions", stringsJson(use.conditions()));
            array.add(json);
        }
        return array;
    }

    /** 保留逐边 cycle 标记，并提供图级 cycle 与单字段截断说明。 */
    private static Jval graphJson(ProductionDependencyGraph.Result graph) {
        Jval json = graph.toJson();
        boolean cycle = graph.edges().stream().anyMatch(ProductionDependencyGraph.Edge::cycle);
        json.put("cycle", cycle);
        json.put("truncationReason", graph.truncationReasons().isEmpty()
            ? Jval.NULL : Jval.valueOf(String.join("; ", graph.truncationReasons())));
        return json;
    }

    /** 说明请求值是否被硬上限截断以及实际使用值。 */
    private static Jval limitsJson(int requestedDepth, int maxDepth, int requestedNodes, int maxNodes) {
        Jval json = JsonUtil.obj();
        json.put("requestedMaxDepth", requestedDepth);
        json.put("maxDepth", maxDepth);
        json.put("requestedMaxNodes", requestedNodes);
        json.put("maxNodes", maxNodes);
        return json;
    }

    /** 标出当前知识来源与 TMI 降级状态。 */
    private static Jval capabilitiesJson(KnowledgeProvider knowledgeProvider) {
        Map<String, String> capabilities = knowledgeProvider.capabilities();
        String source = capabilities.getOrDefault("source", TmiKnowledgeProvider.VANILLA_SOURCE);
        String vanillaSource = capabilities.getOrDefault("vanillaSource", "Mindustry v160.9 Vars.content 原版注册表");
        String degradedReason = capabilities.get("degradedReason");
        Jval json = JsonUtil.obj();
        json.put("provider", source);
        json.put("source", source);
        json.put("tmiAvailable", TmiKnowledgeProvider.TMI_SOURCE.equals(source));
        String tmiRecipeCount = capabilities.get("tmiRecipeCount");
        if (TmiKnowledgeProvider.TMI_SOURCE.equals(source) && tmiRecipeCount != null) {
            json.put("tmiRecipeCount", Integer.parseInt(tmiRecipeCount));
        }
        putNullable(json, "degradedReason", degradedReason);
        putNullable(json, "tmiReason", degradedReason);
        Jval vanilla = JsonUtil.obj();
        vanilla.put("source", vanillaSource);
        for (Map.Entry<String, String> entry : capabilities.entrySet()) {
            if (entry.getKey().equals("source") || entry.getKey().equals("vanillaSource")
                || entry.getKey().equals("tmiAvailable") || entry.getKey().equals("degradedReason")
                || entry.getKey().equals("tmiRecipeCount")) continue;
            vanilla.put(entry.getKey(), entry.getValue());
        }
        json.put("vanilla", vanilla);
        return json;
    }

    /** 对应调用范围序列化钻头等级；无钻采来源时显式返回 null。 */
    private static Jval optionalIntJson(OptionalInt value) {
        return value.isPresent() ? Jval.valueOf(value.getAsInt()) : Jval.NULL;
    }

    /** 统一把文本列表转换为 JSON 数组。 */
    private static Jval stringsJson(List<String> values) {
        Jval array = JsonUtil.arr();
        for (String value : values) array.add(value);
        return array;
    }

    /** 为可能缺失的字符串或数字写入 JSON null。 */
    private static void putNullable(Jval json, String key, Object value) {
        if (value == null) {
            json.put(key, Jval.NULL);
        } else if (value instanceof String string) {
            json.put(key, string);
        } else if (value instanceof Integer integer) {
            json.put(key, integer);
        } else if (value instanceof Double number) {
            json.put(key, number);
        } else {
            throw new IllegalArgumentException("不支持的可空 JSON 类型: " + value.getClass().getName());
        }
    }

    /** 校验必填文本参数并提供稳定的业务错误码。 */
    private static String requiredString(Jval params, String key) {
        if (params == null || !params.isObject() || !params.has(key)
            || params.get(key) == null || !params.get(key).isString()) {
            throw invalid(key + " 必须是字符串");
        }
        return params.get(key).asString();
    }

    /** 读取可选文本参数并拒绝非字符串值。 */
    private static String optionalString(Jval params, String key, String fallback) {
        if (params == null || !params.isObject() || !params.has(key) || params.get(key).isNull()) return fallback;
        if (!params.get(key).isString()) throw invalid(key + " 必须是字符串");
        return params.get(key).asString();
    }

    /** 读取整数参数，拒绝小数和非数值，供 MCP/Bridge 共享同一契约。 */
    private static int optionalInt(Jval params, String key, int fallback) {
        if (params == null || !params.isObject() || !params.has(key) || params.get(key).isNull()) return fallback;
        Jval value = params.get(key);
        if (!value.isNumber() || !Double.isFinite(value.asDouble()) || value.asDouble() != Math.rint(value.asDouble())) {
            throw invalid(key + " 必须是整数");
        }
        if (value.asDouble() < Integer.MIN_VALUE || value.asDouble() > Integer.MAX_VALUE) {
            throw invalid(key + " 超出整数范围");
        }
        return value.asInt();
    }

    /** 构造带有明确错误码的参数异常。 */
    private static BridgeDispatcher.BridgeException invalid(String message) {
        return new BridgeDispatcher.BridgeException("INVALID_PARAMS", message);
    }
}

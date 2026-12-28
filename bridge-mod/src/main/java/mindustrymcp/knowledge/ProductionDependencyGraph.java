package mindustrymcp.knowledge;

import arc.util.serialization.Jval;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** 以资源和配方为二分节点，沿目标资源的生产依赖向上展开。 */
public final class ProductionDependencyGraph {
    public static final int DEFAULT_MAX_DEPTH = 8;
    public static final int DEFAULT_MAX_NODES = 256;
    public static final int HARD_MAX_DEPTH = 16;
    public static final int HARD_MAX_NODES = 512;

    /** 图节点只含前端展示所需的稳定字段。 */
    public record Node(String id, String type, String label, String resourceType, String producerClass) { }

    /** cycle 标记只用于递归栈回边；普通共享上游边保持 cycle=false。 */
    public record Edge(String from, String to, String kind, boolean cycle) { }

    /** 有界展开结果以及触发截断的具体原因。 */
    public record Result(String root, List<Node> nodes, List<Edge> edges,
                         boolean truncated, List<String> truncationReasons) {
        public Result {
            nodes = List.copyOf(nodes);
            edges = List.copyOf(edges);
            truncationReasons = List.copyOf(truncationReasons);
        }

    /** 将图节点、边、环路标记和截断原因序列化为 JSON。 */
        public Jval toJson() {
            Jval json = Jval.newObject();
            json.put("root", root);
            json.put("truncated", truncated);
            Jval nodeArray = Jval.newArray();
            for (Node node : nodes) {
                Jval value = Jval.newObject();
                value.put("id", node.id());
                value.put("type", node.type());
                value.put("label", node.label());
                value.put("resourceType", node.resourceType() == null
                    ? Jval.NULL : Jval.valueOf(node.resourceType()));
                value.put("producerClass", node.producerClass() == null
                    ? Jval.NULL : Jval.valueOf(node.producerClass()));
                nodeArray.add(value);
            }
            json.put("nodes", nodeArray);
            Jval edgeArray = Jval.newArray();
            for (Edge edge : edges) {
                Jval value = Jval.newObject();
                value.put("from", edge.from());
                value.put("to", edge.to());
                value.put("kind", edge.kind());
                value.put("cycle", edge.cycle());
                edgeArray.add(value);
            }
            json.put("edges", edgeArray);
            Jval reasons = Jval.newArray();
            for (String reason : truncationReasons) reasons.add(reason);
            json.put("truncationReasons", reasons);
            return json;
        }
    }

    private final KnowledgeProvider provider;

    public ProductionDependencyGraph(KnowledgeProvider provider) {
        this.provider = provider;
    }

    /** 使用默认深度 8 和节点上限 256 生成依赖图。 */
    public Result build(String rootResourceId) {
        return build(rootResourceId, DEFAULT_MAX_DEPTH, DEFAULT_MAX_NODES);
    }

    /** 使用调用方边界生成依赖图，并对硬上限外的请求明确记录截断。 */
    public Result build(String rootResourceId, int requestedMaxDepth, int requestedMaxNodes) {
        if (rootResourceId == null || rootResourceId.isBlank()) {
            throw new IllegalArgumentException("rootResourceId 不能为空");
        }
        if (requestedMaxDepth < 0 || requestedMaxNodes < 1) {
            throw new IllegalArgumentException("maxDepth 必须非负且 maxNodes 必须至少为 1");
        }
        Builder builder = new Builder(provider, requestedMaxDepth, requestedMaxNodes);
        return builder.build(canonicalId(rootResourceId));
    }

    private String canonicalId(String resourceId) {
        return provider.resourceDetails(resourceId).map(KnowledgeProvider.ResourceInfo::id).orElse(resourceId);
    }

    private static final class Builder {
        private final KnowledgeProvider provider;
        private final int maxDepth;
        private final int maxNodes;
        private final Map<String, Node> nodes = new LinkedHashMap<>();
        private final List<Edge> edges = new ArrayList<>();
        private final Set<String> visitedResources = new LinkedHashSet<>();
        private final Set<String> visitedRecipes = new LinkedHashSet<>();
        private final Set<String> recursionStack = new LinkedHashSet<>();
        private final Set<String> reasons = new LinkedHashSet<>();

        private Builder(KnowledgeProvider provider, int requestedDepth, int requestedNodes) {
            this.provider = provider;
            maxDepth = Math.min(requestedDepth, HARD_MAX_DEPTH);
            maxNodes = Math.min(requestedNodes, HARD_MAX_NODES);
            if (requestedDepth > HARD_MAX_DEPTH) reasons.add("请求深度超过硬上限 16，已限制到 16");
            if (requestedNodes > HARD_MAX_NODES) reasons.add("请求节点数超过硬上限 512，已限制到 512");
        }

        private Result build(String rootResourceId) {
            addResourceNode(rootResourceId, null, null, false);
            expandResource(rootResourceId, 0, null, null);
            return new Result(rootResourceId, new ArrayList<>(nodes.values()), edges,
                !reasons.isEmpty(), new ArrayList<>(reasons));
        }

        /** 每次都先保留父边，再依据递归栈或全局访问集决定是否继续展开。 */
        private void expandResource(String resourceId, int depth, String parentNode, String edgeKind) {
            String nodeId = resourceNodeId(resourceId);
            if (!addResourceNode(resourceId, parentNode, edgeKind, recursionStack.contains(nodeId))) return;
            if (parentNode != null && recursionStack.contains(nodeId)) return;
            if (!visitedResources.add(resourceId)) return;

            List<Recipe> producers = provider.recipesByOutput(resourceId);
            if (producers.isEmpty()) return;
            if (depth >= maxDepth) {
                reasons.add("达到 maxDepth=" + maxDepth + "，资源 " + resourceId + " 的生产分支未展开");
                return;
            }

            recursionStack.add(nodeId);
            for (Recipe recipe : producers) {
                String recipeId = recipeNodeId(recipe.id());
                if (!nodes.containsKey(recipeId) && nodes.size() >= maxNodes) {
                    reasons.add("达到 maxNodes=" + maxNodes + "，配方节点 " + recipe.id() + " 未加入");
                    break;
                }
                nodes.putIfAbsent(recipeId, new Node(recipeId, "recipe", recipe.producer(), null, recipe.producerClass()));
                addEdge(nodeId, recipeId, "producedBy", false);
                if (!visitedRecipes.add(recipe.id())) continue;

                int childDepth = depth + 2;
                int unknownIndex = 0;
                for (Recipe.Quantity input : recipe.inputs()) {
                    String childResourceId = input.resourceId();
                    if (childResourceId == null) {
                        childResourceId = "unknown:" + recipe.id() + ":input:" + unknownIndex++;
                        if (childDepth > maxDepth) {
                            reasons.add("达到 maxDepth=" + maxDepth + "，未知输入 " + recipe.id() + " 未加入");
                            continue;
                        }
                        String unknownNodeId = resourceNodeId(childResourceId);
                        if (!nodes.containsKey(unknownNodeId) && nodes.size() >= maxNodes) {
                            reasons.add("达到 maxNodes=" + maxNodes + "，未知输入节点 " + recipe.id() + " 未加入");
                            continue;
                        }
                        nodes.putIfAbsent(unknownNodeId, new Node(unknownNodeId, "resource",
                            "未知资源输入：" + recipe.producer(), Recipe.ResourceType.UNKNOWN.name().toLowerCase(Locale.ROOT), null));
                        addEdge(recipeId, unknownNodeId, "requires", false);
                        continue;
                    }
                    if (childDepth > maxDepth) {
                        reasons.add("达到 maxDepth=" + maxDepth + "，资源依赖 " + childResourceId + " 未加入");
                        continue;
                    }
                    expandResource(childResourceId, childDepth, recipeId, "requires");
                }
            }
            recursionStack.remove(nodeId);
        }

        private boolean addResourceNode(String resourceId, String parentNode, String edgeKind, boolean cycle) {
            String nodeId = resourceNodeId(resourceId);
            if (!nodes.containsKey(nodeId) && nodes.size() >= maxNodes) {
                reasons.add("达到 maxNodes=" + maxNodes + "，资源节点 " + resourceId + " 未加入");
                return false;
            }
            KnowledgeProvider.ResourceInfo info = provider.resourceDetails(resourceId).orElse(null);
            String label = info == null ? resourceId : info.name();
            String resourceType = info == null ? "unknown" : info.type().name().toLowerCase(Locale.ROOT);
            nodes.putIfAbsent(nodeId, new Node(nodeId, "resource", label, resourceType, null));
            if (parentNode != null) addEdge(parentNode, nodeId, edgeKind, cycle);
            return true;
        }

        private void addEdge(String from, String to, String kind, boolean cycle) {
            for (int index = 0; index < edges.size(); index++) {
                Edge edge = edges.get(index);
                if (edge.from().equals(from) && edge.to().equals(to) && edge.kind().equals(kind)) {
                    if (cycle && !edge.cycle()) {
                        edges.set(index, new Edge(from, to, kind, true));
                    }
                    return;
                }
            }
            edges.add(new Edge(from, to, kind, cycle));
        }

        private static String resourceNodeId(String resourceId) { return "resource:" + resourceId; }
        private static String recipeNodeId(String recipeId) { return "recipe:" + recipeId; }
    }
}

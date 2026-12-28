package mindustrymcp.knowledge;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/** 知识来源的统一只读接口，供原版数据与后续客户端适配器共同实现。 */
public interface KnowledgeProvider {
    /** 返回一个资源的稳定标识、名称和类型；未找到时返回空值。 */
    Optional<ResourceInfo> resourceDetails(String resourceId);

    /** 按产出资源查询所有可生产它的配方分支。 */
    List<Recipe> recipesByOutput(String resourceId);

    /** 按被消耗资源查询用途，并保留运行输入、建造成本等角色。 */
    List<ResourceUse> usesByInput(String resourceId);

    /** 枚举当前知识来源能够描述的全部配方。 */
    List<Recipe> allRecipes();

    /** 说明当前提供器覆盖的数据和仍然存在的限制。 */
    Map<String, String> capabilities();

    /** 资源详情记录；数值为空时表示来源没有给出确切数值。 */
    record ResourceInfo(String id, String name, Recipe.ResourceType type,
                        Integer hardness, String status, List<String> conditions) {
        public ResourceInfo {
            conditions = conditions == null ? List.of() : List.copyOf(conditions);
        }
    }

    /** 资源用途记录；role 用于区分配方输入、建造成本、燃料/弹药和单位材料。 */
    record ResourceUse(String resourceId, String recipeId, String producer,
                       Recipe.UseRole role, Double value, String unit, String basis,
                       String status, List<String> conditions) {
        public ResourceUse {
            conditions = conditions == null ? List.of() : List.copyOf(conditions);
        }
    }
}

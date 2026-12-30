package mindustrymcp.knowledge;

import arc.util.serialization.Jval;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/** 一条可独立选择的生产或采集路径；建造成本不会混入运行输入。 */
public final class Recipe {
    /** 知识层当前识别的资源种类。 */
    public enum ResourceType { ITEM, LIQUID, POWER, HEAT, UNIT, BLOCK, UNKNOWN }

    /** 单项输出的共产品、互斥产物或概率产物语义。 */
    public enum OutputMode { CO_PRODUCT, EXCLUSIVE, PROBABILISTIC, UNKNOWN }

    /** 反查用途时使用的角色。 */
    public enum UseRole { RECIPE_INPUT, BUILD_COST, FUEL_OR_AMMO, UNIT_INPUT }

    /** 数据完整度；条件、未知和已核实数据不会被混成数值零。 */
    public enum Status { VERIFIED, CONDITIONAL, UNKNOWN }

    /** 一个资源数量或未知数量；weight/probability 仅用于概率产物。 */
    public static final class Quantity {
        private final String resourceId;
        private final ResourceType type;
        private final Double value;
        private final String unit;
        private final String basis;
        private final UseRole role;
        private final OutputMode outputMode;
        private final Double weight;
        private final Double probability;
        private final String exclusiveGroup;
        private final Boolean optional;

        public Quantity(String resourceId, ResourceType type, Double value, String unit, String basis,
                        UseRole role, OutputMode outputMode, Double weight, Double probability,
                        String exclusiveGroup, boolean optional) {
            this(resourceId, type, value, unit, basis, role, outputMode, weight, probability,
                exclusiveGroup, Boolean.valueOf(optional));
        }

        private Quantity(String resourceId, ResourceType type, Double value, String unit, String basis,
                         UseRole role, OutputMode outputMode, Double weight, Double probability,
                         String exclusiveGroup, Boolean optional) {
            this.resourceId = resourceId;
            this.type = Objects.requireNonNull(type, "type");
            this.value = value;
            this.unit = unit;
            this.basis = basis;
            this.role = role;
            this.outputMode = outputMode;
            this.weight = weight;
            this.probability = probability;
            this.exclusiveGroup = exclusiveGroup;
            this.optional = optional;
        }

        public static Quantity input(String id, ResourceType type, Double value, String unit,
                                     String basis, UseRole role, boolean optional) {
            return new Quantity(id, type, value, unit, basis, role, null, null, null, null, optional);
        }

        public static Quantity output(String id, ResourceType type, Double value, String unit,
                                      String basis, OutputMode mode) {
            return new Quantity(id, type, value, unit, basis, null, mode, null, null, null, false);
        }

        public Quantity withWeight(Double outputWeight, Double outputProbability, String group) {
            return new Quantity(resourceId, type, value, unit, basis, role, outputMode,
                outputWeight, outputProbability, group, optional);
        }

        /** 保留接口直接提供的可选性；null 表示来源没有证明该语义。 */
        public Quantity withOptional(Boolean value) {
            return new Quantity(resourceId, type, this.value, unit, basis, role, outputMode,
                weight, probability, exclusiveGroup, value);
        }

        public String resourceId() { return resourceId; }
        public ResourceType type() { return type; }
        public Double value() { return value; }
        public String unit() { return unit; }
        public String basis() { return basis; }
        public UseRole role() { return role; }
        public OutputMode outputMode() { return outputMode; }
        public Double weight() { return weight; }
        public Double probability() { return probability; }
        public String exclusiveGroup() { return exclusiveGroup; }
        /** 兼容既有调用方；未知按 false 返回，序列化与 optionalValue() 会保留未知状态。 */
        public boolean optional() { return Boolean.TRUE.equals(optional); }
        public Boolean optionalValue() { return optional; }

        /** 将数量全部写出；未知字段显式写 JSON null，避免被误读为零。 */
        public Jval toJson() {
            Jval json = Jval.newObject();
            put(json, "resourceId", resourceId);
            put(json, "type", type.name().toLowerCase(Locale.ROOT));
            put(json, "value", value);
            put(json, "unit", unit);
            put(json, "basis", basis);
            put(json, "role", role == null ? null : role.name().toLowerCase(Locale.ROOT));
            put(json, "outputMode", outputMode == null ? null : outputMode.name().toLowerCase(Locale.ROOT));
            put(json, "weight", weight);
            put(json, "probability", probability);
            put(json, "exclusiveGroup", exclusiveGroup);
            json.put("optional", optional == null ? Jval.NULL : Jval.valueOf(optional.booleanValue()));
            return json;
        }
    }

    /** 配方的原始生产周期；单位或计量基准未知时仍显式保留对应标记。 */
    public static final class CraftTime {
        private final Double value;
        private final String unit;
        private final String basis;

        private CraftTime(Double value, String unit, String basis) {
            this.value = value;
            this.unit = Objects.requireNonNull(unit, "unit");
            this.basis = Objects.requireNonNull(basis, "basis");
        }

        public Double value() { return value; }
        public String unit() { return unit; }
        public String basis() { return basis; }

        private Jval toJson() {
            Jval json = Jval.newObject();
            put(json, "value", value);
            json.put("unit", unit);
            json.put("basis", basis);
            return json;
        }
    }

    private final String id;
    private final String producer;
    private final String producerClass;
    private final List<Quantity> outputs;
    private final List<Quantity> inputs;
    private final List<Quantity> buildCost;
    private final Status status;
    private final List<String> conditions;
    private final Map<String, String> metadata;
    private final CraftTime craftTime;
    private final Double craftTimeSeconds;

    private Recipe(Builder builder) {
        id = Objects.requireNonNull(builder.id, "id");
        producer = builder.producer;
        producerClass = builder.producerClass;
        outputs = List.copyOf(builder.outputs);
        inputs = List.copyOf(builder.inputs);
        buildCost = List.copyOf(builder.buildCost);
        status = builder.status;
        conditions = List.copyOf(builder.conditions);
        metadata = Collections.unmodifiableMap(new LinkedHashMap<>(builder.metadata));
        craftTime = builder.craftTime;
        craftTimeSeconds = builder.craftTimeSeconds;
    }

    public static Builder builder(String id) { return new Builder(id); }
    public String id() { return id; }
    public String producer() { return producer; }
    public String producerClass() { return producerClass; }
    public List<Quantity> outputs() { return outputs; }
    public List<Quantity> inputs() { return inputs; }
    public List<Quantity> buildCost() { return buildCost; }
    public Status status() { return status; }
    public List<String> conditions() { return conditions; }
    public Map<String, String> metadata() { return metadata; }
    public CraftTime craftTime() { return craftTime; }
    public Double craftTimeSeconds() { return craftTimeSeconds; }

    /** 生成稳定的 JSON 对象，保留条件、空值、权重和输出模式。 */
    public Jval toJson() {
        Jval json = Jval.newObject();
        json.put("id", id);
        put(json, "producer", producer);
        put(json, "producerClass", producerClass);
        json.put("status", status.name().toLowerCase(Locale.ROOT));
        json.put("outputs", quantitiesJson(outputs));
        json.put("inputs", quantitiesJson(inputs));
        json.put("buildCost", quantitiesJson(buildCost));
        Jval conditionArray = Jval.newArray();
        for (String condition : conditions) conditionArray.add(condition);
        json.put("conditions", conditionArray);
        Jval metadataObject = Jval.newObject();
        for (Map.Entry<String, String> entry : metadata.entrySet()) {
            metadataObject.put(entry.getKey(), entry.getValue() == null
                ? Jval.NULL : Jval.valueOf(entry.getValue()));
        }
        json.put("metadata", metadataObject);
        json.put("craftTime", craftTime == null ? Jval.NULL : craftTime.toJson());
        put(json, "craftTimeSeconds", craftTimeSeconds);
        return json;
    }

    private static Jval quantitiesJson(List<Quantity> quantities) {
        Jval array = Jval.newArray();
        for (Quantity quantity : quantities) array.add(quantity.toJson());
        return array;
    }

    private static void put(Jval json, String key, String value) {
        json.put(key, value == null ? Jval.NULL : Jval.valueOf(value));
    }

    private static void put(Jval json, String key, Double value) {
        json.put(key, value == null ? Jval.NULL : Jval.valueOf(value));
    }

    /** 配方构造器确保替代配方各自独立，且每类数量放入明确字段。 */
    public static final class Builder {
        private final String id;
        private String producer;
        private String producerClass;
        private final List<Quantity> outputs = new ArrayList<>();
        private final List<Quantity> inputs = new ArrayList<>();
        private final List<Quantity> buildCost = new ArrayList<>();
        private Status status = Status.VERIFIED;
        private final List<String> conditions = new ArrayList<>();
        private final Map<String, String> metadata = new LinkedHashMap<>();
        private CraftTime craftTime;
        private Double craftTimeSeconds;

        private Builder(String id) { this.id = id; }
        public Builder producer(String name, String className) {
            producer = name;
            producerClass = className;
            return this;
        }
        public Builder output(Quantity quantity) { outputs.add(quantity); return this; }
        public Builder input(Quantity quantity) { inputs.add(quantity); return this; }
        public Builder buildCost(Quantity quantity) { buildCost.add(quantity); return this; }
        public Builder status(Status value) { status = Objects.requireNonNull(value); return this; }
        public Builder condition(String value) { if (value != null && !value.isBlank()) conditions.add(value); return this; }
        public Builder metadata(String key, String value) {
            if (key != null) metadata.put(key, value);
            return this;
        }
        public Builder craftTime(Double value, String unit, String basis, Double seconds) {
            craftTime = new CraftTime(value, unit, basis);
            craftTimeSeconds = seconds;
            return this;
        }
        public Recipe build() { return new Recipe(this); }
    }
}

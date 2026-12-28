package mindustrymcp;

import arc.util.serialization.Jval;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** 不可变的标准异常诊断信封，区分可核实事实与推测原因。 */
public final class DiagnosticEnvelope {
    public static final int SCHEMA_VERSION = 1;

    /** 诊断严重级别。 */
    public enum Severity {
        INFO,
        WARNING,
        ERROR,
        CRITICAL
    }

    /** 推测原因的置信度。 */
    public enum Confidence {
        LOW,
        MEDIUM,
        HIGH
    }

    /** 可供诊断事实引用的证据来源。 */
    public record EvidenceSource(String id, String kind, String owner, String member) {
        public EvidenceSource {
            id = requireText("evidenceSource.id", id);
            kind = requireText("evidenceSource.kind", kind);
            owner = requireText("evidenceSource.owner", owner);
            member = requireText("evidenceSource.member", member);
        }
    }

    /** 由证据来源支持的已确认事实。 */
    public record ConfirmedFact(String id, String name, Jval value, List<String> sourceRefs) {
        public ConfirmedFact {
            id = requireText("confirmedFact.id", id);
            name = requireText("confirmedFact.name", name);
            value = copyJson(value);
            sourceRefs = requireReferences("confirmedFact.sourceRefs", sourceRefs);
        }

        /** 返回 JSON 值副本，避免调用方通过 Jval 修改信封内容。 */
        @Override
        public Jval value() {
            return copyJson(value);
        }
    }

    /** 基于已确认事实提出的推测原因。 */
    public record SuspectedCause(String code, Confidence confidence, String claim, List<String> basedOn) {
        public SuspectedCause {
            code = requireText("suspectedCause.code", code);
            if (confidence == null) throw new IllegalArgumentException("suspectedCause.confidence 不能为空");
            claim = requireText("suspectedCause.claim", claim);
            basedOn = requireReferences("suspectedCause.basedOn", basedOn);
        }
    }

    private final String code;
    private final Severity severity;
    private final String category;
    private final Integer x;
    private final Integer y;
    private final String block;
    private final String team;
    private final String worldSessionId;
    private final Long tick;
    private final String message;
    private final List<EvidenceSource> evidenceSources;
    private final List<ConfirmedFact> confirmedFacts;
    private final List<SuspectedCause> suspectedCauses;

    private DiagnosticEnvelope(Builder builder) {
        code = requireText("code", builder.code);
        if (builder.severity == null) throw new IllegalArgumentException("severity 不能为空");
        severity = builder.severity;
        category = requireText("category", builder.category);
        x = builder.x;
        y = builder.y;
        block = builder.block;
        team = builder.team;
        worldSessionId = builder.worldSessionId;
        tick = builder.tick;
        message = requireText("message", builder.message);
        evidenceSources = List.copyOf(builder.evidenceSources);
        confirmedFacts = List.copyOf(builder.confirmedFacts);
        suspectedCauses = List.copyOf(builder.suspectedCauses);
        validateReferences();
    }

    /** 创建信封构建器。 */
    public static Builder builder() {
        return new Builder();
    }

    public int schemaVersion() {
        return SCHEMA_VERSION;
    }

    public String code() {
        return code;
    }

    public Severity severity() {
        return severity;
    }

    public String category() {
        return category;
    }

    public Integer x() {
        return x;
    }

    public Integer y() {
        return y;
    }

    public String block() {
        return block;
    }

    public String team() {
        return team;
    }

    public String worldSessionId() {
        return worldSessionId;
    }

    public Long tick() {
        return tick;
    }

    public String message() {
        return message;
    }

    public List<EvidenceSource> evidenceSources() {
        return evidenceSources;
    }

    public List<ConfirmedFact> confirmedFacts() {
        return confirmedFacts;
    }

    public List<SuspectedCause> suspectedCauses() {
        return suspectedCauses;
    }

    /** 序列化标准字段，并保留旧诊断对象使用的五个顶层字段。 */
    public Jval toJson() {
        Jval json = Jval.newObject();
        json.put("schemaVersion", SCHEMA_VERSION);
        json.put("code", code);
        json.put("severity", severity.name().toLowerCase(Locale.ROOT));
        json.put("category", category);
        json.put("x", x == null ? Jval.NULL : Jval.valueOf(x.intValue()));
        json.put("y", y == null ? Jval.NULL : Jval.valueOf(y.intValue()));
        putNullableString(json, "block", block);
        putNullableString(json, "team", team);
        putNullableString(json, "worldSessionId", worldSessionId);
        json.put("tick", tick == null ? Jval.NULL : Jval.valueOf(tick.longValue()));
        json.put("message", message);

        Jval evidence = Jval.newArray();
        for (EvidenceSource source : evidenceSources) {
            Jval value = Jval.newObject();
            value.put("id", source.id());
            value.put("kind", source.kind());
            value.put("owner", source.owner());
            value.put("member", source.member());
            evidence.add(value);
        }
        json.put("evidenceSources", evidence);

        Jval facts = Jval.newArray();
        for (ConfirmedFact fact : confirmedFacts) {
            Jval value = Jval.newObject();
            value.put("id", fact.id());
            value.put("name", fact.name());
            value.put("value", fact.value());
            value.put("sourceRefs", stringArray(fact.sourceRefs()));
            facts.add(value);
        }
        json.put("confirmedFacts", facts);

        Jval causes = Jval.newArray();
        for (SuspectedCause cause : suspectedCauses) {
            Jval value = Jval.newObject();
            value.put("code", cause.code());
            value.put("confidence", cause.confidence().name().toLowerCase(Locale.ROOT));
            value.put("claim", cause.claim());
            value.put("basedOn", stringArray(cause.basedOn()));
            causes.add(value);
        }
        json.put("suspectedCauses", causes);
        return json;
    }

    private void validateReferences() {
        Set<String> sourceIds = new HashSet<>();
        for (EvidenceSource source : evidenceSources) {
            if (!sourceIds.add(source.id())) {
                throw new IllegalArgumentException("evidenceSources 中的 id 必须唯一: " + source.id());
            }
        }

        Set<String> factIds = new HashSet<>();
        for (ConfirmedFact fact : confirmedFacts) {
            if (!factIds.add(fact.id())) {
                throw new IllegalArgumentException("confirmedFacts 中的 id 必须唯一: " + fact.id());
            }
            for (String sourceRef : fact.sourceRefs()) {
                if (!sourceIds.contains(sourceRef)) {
                    throw new IllegalArgumentException(
                        "confirmedFact.sourceRefs 引用了不存在的 evidenceSource: " + sourceRef
                    );
                }
            }
        }

        for (SuspectedCause cause : suspectedCauses) {
            for (String factId : cause.basedOn()) {
                if (!factIds.contains(factId)) {
                    throw new IllegalArgumentException(
                        "suspectedCause.basedOn 引用了不存在的 confirmedFact: " + factId
                    );
                }
            }
        }
    }

    private static Jval stringArray(List<String> values) {
        Jval array = Jval.newArray();
        for (String value : values) array.add(value);
        return array;
    }

    private static void putNullableString(Jval json, String key, String value) {
        json.put(key, value == null ? Jval.NULL : Jval.valueOf(value));
    }

    private static Jval copyJson(Jval value) {
        if (value == null || value.isNull()) return Jval.NULL;
        return Jval.read(value.toString(Jval.Jformat.plain));
    }

    private static List<String> requireReferences(String field, List<String> references) {
        if (references == null || references.isEmpty()) {
            throw new IllegalArgumentException(field + " 至少需要一个引用");
        }
        List<String> copy = new ArrayList<>(references.size());
        for (String reference : references) copy.add(requireText(field, reference));
        return List.copyOf(copy);
    }

    private static String requireText(String field, String value) {
        if (value == null || value.isBlank()) throw new IllegalArgumentException(field + " 不能为空");
        return value;
    }

    /** 诊断信封的流式构建器。 */
    public static final class Builder {
        private String code;
        private Severity severity;
        private String category;
        private Integer x;
        private Integer y;
        private String block;
        private String team;
        private String worldSessionId;
        private Long tick;
        private String message;
        private final List<EvidenceSource> evidenceSources = new ArrayList<>();
        private final List<ConfirmedFact> confirmedFacts = new ArrayList<>();
        private final List<SuspectedCause> suspectedCauses = new ArrayList<>();

        private Builder() {}

        public Builder code(String code) {
            this.code = code;
            return this;
        }

        public Builder severity(Severity severity) {
            this.severity = severity;
            return this;
        }

        public Builder category(String category) {
            this.category = category;
            return this;
        }

        public Builder x(Integer x) {
            this.x = x;
            return this;
        }

        public Builder y(Integer y) {
            this.y = y;
            return this;
        }

        public Builder block(String block) {
            this.block = block;
            return this;
        }

        public Builder team(String team) {
            this.team = team;
            return this;
        }

        public Builder worldSessionId(String worldSessionId) {
            this.worldSessionId = worldSessionId;
            return this;
        }

        public Builder tick(Long tick) {
            this.tick = tick;
            return this;
        }

        public Builder message(String message) {
            this.message = message;
            return this;
        }

        public Builder evidenceSource(EvidenceSource evidenceSource) {
            if (evidenceSource == null) throw new IllegalArgumentException("evidenceSource 不能为空");
            evidenceSources.add(evidenceSource);
            return this;
        }

        public Builder confirmedFact(ConfirmedFact confirmedFact) {
            if (confirmedFact == null) throw new IllegalArgumentException("confirmedFact 不能为空");
            confirmedFacts.add(confirmedFact);
            return this;
        }

        public Builder suspectedCause(SuspectedCause suspectedCause) {
            if (suspectedCause == null) throw new IllegalArgumentException("suspectedCause 不能为空");
            suspectedCauses.add(suspectedCause);
            return this;
        }

        public DiagnosticEnvelope build() {
            return new DiagnosticEnvelope(this);
        }
    }
}

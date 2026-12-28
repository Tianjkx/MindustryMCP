package mindustrymcp;

import arc.util.serialization.Jval;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 按世界会话保存最近游戏事件的线程安全环形缓冲。 */
public final class EventHistoryTracker {
    public static final int DEFAULT_CAPACITY = 500;
    public static final int MAX_QUERY_LIMIT = 200;

    public static final String TYPE_BLOCK_DESTROY = "block_destroy";
    public static final String TYPE_BLOCK_BUILD_END = "block_build_end";
    public static final String TYPE_UNIT_DESTROY = "unit_destroy";
    public static final String TYPE_WAVE = "wave";
    public static final String TYPE_RESEARCH = "research";

    /** 仅保存已脱离游戏对象的标量数据，避免查询时访问可变对象。 */
    public record EventRecord(
        long seq,
        String worldSessionId,
        String eventType,
        Long tick,
        String timestamp,
        Map<String, Object> payload
    ) {
        public EventRecord {
            payload = Collections.unmodifiableMap(new LinkedHashMap<>(payload));
        }

        /** 将不可变事件记录转换为 MCP 可返回的 JSON 对象。 */
        public Jval toJson() {
            Jval value = JsonUtil.obj();
            value.put("seq", seq);
            value.put("worldSessionId", worldSessionId);
            value.put("eventType", eventType);
            value.put("tick", tick == null ? Jval.NULL : Jval.valueOf(tick));
            value.put("timestamp", timestamp);

            Jval payloadJson = JsonUtil.obj();
            for (Map.Entry<String, Object> entry : payload.entrySet()) {
                Object field = entry.getValue();
                if (field instanceof String stringValue) {
                    payloadJson.put(entry.getKey(), stringValue);
                } else if (field instanceof Number numberValue) {
                    payloadJson.put(entry.getKey(), numberValue);
                } else if (field instanceof Boolean booleanValue) {
                    payloadJson.put(entry.getKey(), booleanValue);
                }
            }
            value.put("payload", payloadJson);
            return value;
        }
    }

    private final EventRecord[] entries;
    private int nextIndex;
    private int size;
    private long nextSequence = 1L;
    private String currentWorldSessionId = "";

    public EventHistoryTracker() {
        this(DEFAULT_CAPACITY);
    }

    public EventHistoryTracker(int capacity) {
        if (capacity < 1) {
            throw new IllegalArgumentException("capacity 必须大于 0");
        }
        entries = new EventRecord[capacity];
    }

    /** 切换世界会话时清空旧记录，但保留全局递增序号。 */
    public synchronized void onWorldSessionChanged(String newSessionId) {
        String normalizedSessionId = normalizeSessionId(newSessionId);
        if (currentWorldSessionId.equals(normalizedSessionId)) {
            return;
        }
        Arrays.fill(entries, null);
        nextIndex = 0;
        size = 0;
        currentWorldSessionId = normalizedSessionId;
    }

    public synchronized EventRecord recordBlockDestroy(
        String sessionId,
        Long tick,
        int x,
        int y,
        String blockName,
        String teamName
    ) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("x", x);
        payload.put("y", y);
        putIfPresent(payload, "blockName", blockName);
        putIfPresent(payload, "team", teamName);
        return append(sessionId, TYPE_BLOCK_DESTROY, tick, payload);
    }

    public synchronized EventRecord recordBlockBuildEnd(
        String sessionId,
        Long tick,
        int x,
        int y,
        String blockName,
        String teamName,
        String unitType,
        boolean breaking
    ) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("x", x);
        payload.put("y", y);
        putIfPresent(payload, "blockName", blockName);
        putIfPresent(payload, "team", teamName);
        putIfPresent(payload, "unitType", unitType);
        payload.put("breaking", breaking);
        return append(sessionId, TYPE_BLOCK_BUILD_END, tick, payload);
    }

    public synchronized EventRecord recordUnitDestroy(
        String sessionId,
        Long tick,
        int tileX,
        int tileY,
        float worldX,
        float worldY,
        String unitType,
        String teamName
    ) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("x", tileX);
        payload.put("y", tileY);
        payload.put("worldX", worldX);
        payload.put("worldY", worldY);
        putIfPresent(payload, "unitType", unitType);
        putIfPresent(payload, "team", teamName);
        return append(sessionId, TYPE_UNIT_DESTROY, tick, payload);
    }

    public synchronized EventRecord recordWave(String sessionId, Long tick, Integer wave) {
        Map<String, Object> payload = new LinkedHashMap<>();
        if (wave != null) {
            payload.put("wave", wave);
        }
        return append(sessionId, TYPE_WAVE, tick, payload);
    }

    public synchronized EventRecord recordResearch(
        String sessionId,
        Long tick,
        String techName,
        String localizedName
    ) {
        Map<String, Object> payload = new LinkedHashMap<>();
        putIfPresent(payload, "techName", techName);
        putIfPresent(payload, "localizedName", localizedName);
        return append(sessionId, TYPE_RESEARCH, tick, payload);
    }

    /** 查询指定会话记录；未提供序号时返回匹配类型的最近记录。 */
    public synchronized List<EventRecord> query(
        String sessionId,
        Long sinceSeq,
        String eventType,
        int limit
    ) {
        String normalizedSessionId = normalizeSessionId(sessionId);
        onWorldSessionChanged(normalizedSessionId);

        int boundedLimit = Math.max(1, Math.min(MAX_QUERY_LIMIT, limit));
        String normalizedType = normalizeEventType(eventType);
        List<EventRecord> matches = new ArrayList<>();
        long minimumSeq = sinceSeq == null ? Long.MIN_VALUE : Math.max(0L, sinceSeq);

        for (int offset = 0; offset < size; offset++) {
            int index = (nextIndex - size + offset + entries.length) % entries.length;
            EventRecord entry = entries[index];
            if (entry == null || !normalizedSessionId.equals(entry.worldSessionId())) {
                continue;
            }
            if (sinceSeq != null && entry.seq() <= minimumSeq) {
                continue;
            }
            if (!normalizedType.isEmpty() && !normalizedType.equals(normalizeEventType(entry.eventType()))) {
                continue;
            }
            matches.add(entry);
        }

        if (sinceSeq == null && matches.size() > boundedLimit) {
            matches = new ArrayList<>(matches.subList(matches.size() - boundedLimit, matches.size()));
        } else if (sinceSeq != null && matches.size() > boundedLimit) {
            matches = new ArrayList<>(matches.subList(0, boundedLimit));
        }
        return List.copyOf(matches);
    }

    public synchronized long latestSequence(String sessionId) {
        String normalizedSessionId = normalizeSessionId(sessionId);
        onWorldSessionChanged(normalizedSessionId);
        if (size == 0) {
            return 0L;
        }
        int lastIndex = (nextIndex - 1 + entries.length) % entries.length;
        EventRecord latest = entries[lastIndex];
        return latest == null ? 0L : latest.seq();
    }

    private EventRecord append(String sessionId, String eventType, Long tick, Map<String, Object> payload) {
        String normalizedSessionId = normalizeSessionId(sessionId);
        onWorldSessionChanged(normalizedSessionId);
        if (normalizedSessionId.isEmpty()) {
            return null;
        }

        EventRecord entry = new EventRecord(
            nextSequence++,
            normalizedSessionId,
            eventType,
            tick,
            Instant.now().toString(),
            payload
        );
        entries[nextIndex] = entry;
        nextIndex = (nextIndex + 1) % entries.length;
        if (size < entries.length) {
            size++;
        }
        return entry;
    }

    private static String normalizeSessionId(String sessionId) {
        return sessionId == null ? "" : sessionId;
    }

    private static String normalizeEventType(String eventType) {
        return eventType == null ? "" : eventType.trim().toLowerCase(Locale.ROOT);
    }

    private static void putIfPresent(Map<String, Object> payload, String key, String value) {
        if (value != null && !value.isBlank()) {
            payload.put(key, value);
        }
    }
}

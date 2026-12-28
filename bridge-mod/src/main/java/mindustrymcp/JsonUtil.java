package mindustrymcp;

import arc.util.serialization.Jval;

/**
 * 基于 Arc 自带 Jval 的轻量 JSON 工具类，避免引入第三方 JSON 依赖引发 Mod 类加载冲突。
 */
public final class JsonUtil {
    private JsonUtil() {}

    /** 创建空 JSON 对象。 */
    public static Jval obj() {
        return Jval.newObject();
    }

    /** 创建空 JSON 数组。 */
    public static Jval arr() {
        return Jval.newArray();
    }

    /** 解析 JSON 字符串，失败时抛出非法参数异常。 */
    public static Jval parse(String raw) {
        return Jval.read(raw);
    }

    /** 安全序列化为紧凑单行 JSON（供行分隔 TCP 协议使用）。 */
    public static String stringifyCompact(Jval value) {
        return value.toString(Jval.Jformat.plain).replace("\r", "\\r").replace("\n", "\\n");
    }

    /** 获取字符串字段，缺失或非字符串时返回默认值。 */
    public static String getString(Jval obj, String key, String fallback) {
        if (obj == null || !obj.isObject() || !obj.has(key)) return fallback;
        Jval v = obj.get(key);
        return (v == null || v.isNull()) ? fallback : v.asString();
    }

    /** 获取整数字段，缺失或为 null 时返回默认值。 */
    public static int getInt(Jval obj, String key, int fallback) {
        if (obj == null || !obj.isObject() || !obj.has(key)) return fallback;
        Jval v = obj.get(key);
        return (v == null || v.isNull()) ? fallback : v.asInt();
    }

    /** 获取布尔字段，缺失或为 null 时返回默认值。 */
    public static boolean getBool(Jval obj, String key, boolean fallback) {
        if (obj == null || !obj.isObject() || !obj.has(key)) return fallback;
        Jval v = obj.get(key);
        return (v == null || v.isNull()) ? fallback : v.asBool();
    }

    /** 构造带世界会话信封的成功响应对象。 */
    public static Jval okResponse(Jval id, Jval result, BridgeDispatcher.SessionSnapshot session) {
        Jval resp = obj();
        resp.put("id", id == null ? Jval.NULL : id);
        resp.put("ok", true);
        resp.put("result", result == null ? Jval.NULL : result);
        resp.put("session", sessionValue(session));
        return resp;
    }

    /** 构造带世界会话信封的错误响应对象。 */
    public static Jval errResponse(Jval id, String code, String message, BridgeDispatcher.SessionSnapshot session) {
        Jval err = obj();
        err.put("code", code);
        err.put("message", message == null ? "" : message);

        Jval resp = obj();
        resp.put("id", id == null ? Jval.NULL : id);
        resp.put("ok", false);
        resp.put("error", err);
        resp.put("session", sessionValue(session));
        return resp;
    }

    /** 序列化不可变会话快照；无对局时 tick 与 sectorId 显式返回 null。 */
    public static Jval sessionValue(BridgeDispatcher.SessionSnapshot session) {
        Jval value = obj();
        value.put("worldSessionId", session.worldSessionId());
        value.put("tick", session.tick() == null ? Jval.NULL : Jval.valueOf(session.tick()));
        value.put("sectorId", session.sectorId() == null ? Jval.NULL : Jval.valueOf(session.sectorId()));
        value.put("timestamp", session.timestamp());
        return value;
    }
}

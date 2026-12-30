package mindustrymcp;

import arc.Core;
import arc.Events;
import arc.math.geom.Point2;
import arc.math.geom.Vec2;
import arc.scene.Element;
import arc.scene.ui.Dialog;
import arc.scene.ui.Label;
import arc.struct.Seq;
import arc.util.Strings;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.entities.units.BuildPlan;
import mindustry.game.EventType;
import mindustry.gen.Building;
import mindustry.gen.Call;
import mindustry.gen.Unit;
import mindustry.net.Packets;
import mindustry.type.Item;
import mindustry.world.Tile;
import mindustry.world.blocks.distribution.ItemBridge;
import mindustry.world.blocks.storage.CoreBlock;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Locale;

/**
 * Phase 6 客户端真实玩家账号控制器：
 * 让隔离的 Mindustry.jar 客户端作为独立玩家账号（独立名字/UUID），
 * 直接加入任意零 Mod 的多人游戏服务器/局域网房间，
 * 通过 Vars.player + BuildPlan + Call.* 等原版客户端发包进行移动、采矿、建造、倒矿、开火与聊天。
 */
public final class ClientPlayerHandlers {
    private static String autopilotMode = "idle"; // idle | move | mine | build
    private static int targetTileX = -1;
    private static int targetTileY = -1;
    private static String targetOreName = "";
    private static boolean autoMoveToBuild = true;
    private static boolean shootEnabled = false;
    private static float shootWorldX = 0f;
    private static float shootWorldY = 0f;
    private static boolean listenersAttached = false;

    private ClientPlayerHandlers() {}

    /** 注册每帧自动驾驶驱动；世界切换清理由插件的会话失效钩子集中执行。 */
    public static synchronized void attachEventListeners() {
        if (listenersAttached) return;
        listenersAttached = true;

        Events.run(EventType.Trigger.update, ClientPlayerHandlers::tickAutopilot);
    }

    /** 世界会话失效时停止自动驾驶并清空本机玩家的全部建造计划。 */
    public static synchronized void onWorldSessionInvalidated() {
        clearAutopilotState();
        if (Vars.player == null) return;
        try {
            Vars.player.shooting(false);
            Unit unit = Vars.player.unit();
            if (unit == null) return;
            unit.mineTile(null);
            unit.clearBuilding();
            if (unit.plans != null) {
                unit.plans.clear();
            }
        } catch (Throwable ignored) {
            // 世界卸载期间玩家机体可能短暂不可用，状态已先行重置。
        }
    }

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("set_player_name", ClientPlayerHandlers::setPlayerName);
        dispatcher.register("join_server", ClientPlayerHandlers::joinServer);
        dispatcher.register("leave_server", params -> leaveServer());
        dispatcher.register("player_status", params -> getPlayerStatus());
        dispatcher.register("player_move", ClientPlayerHandlers::playerMove);
        dispatcher.register("player_mine", ClientPlayerHandlers::playerMine);
        dispatcher.register("player_stop", params -> playerStop());
        dispatcher.register("get_build_plans", params -> getBuildPlans());
        dispatcher.register("clear_build_plans", params -> clearBuildPlans());
        dispatcher.register("player_transfer_items", ClientPlayerHandlers::playerTransferItems);
        dispatcher.register("player_shoot_at", ClientPlayerHandlers::playerShootAt);
    }

    /** 供 ActionHandlers 判断：是否处于加入远程/局域网服务器的真实客户端玩家模式。 */
    public static boolean isRemoteClientMode() {
        return !Vars.headless && Vars.net != null && Vars.net.client();
    }

    /**
     * 供建造处理器统一判断：是否应走本体玩家机甲的 BuildPlan 建造队列（飞过去发射蓝色激光真实施工）。
     * 在任何可视化前台窗口且非 godMode 时（无论单机战役还是联机房间），都应使用真实机甲建造。
     */
    public static boolean shouldUsePlayerBuildQueue(boolean godMode) {
        return !Vars.headless && !godMode && Vars.player != null;
    }

    /** 供 ActionHandlers 调用：在客户端模式下确保开启自动飞向建造队列。 */
    public static void enableBuildAutopilot() {
        autoMoveToBuild = true;
        Unit u = getPlayerUnit();
        if (u != null) {
            u.updateBuilding(true);
        }
    }

    /**
     * 供 ActionHandlers 调用：反射读取客户端 ChatFragment.messages（涵盖玩家聊天、服主 say 与插件广播）。
     * 注意 ChatFragment.messages 是最新消息在前（index 0），返回时反转为时间正序并剥离颜色标签。
     */
    @SuppressWarnings("unchecked")
    public static java.util.List<String> readRecentChatFragmentLines(int limit) {
        java.util.List<String> out = new java.util.ArrayList<>();
        if (Vars.headless || Vars.ui == null) return out;
        try {
            Field chatFragField = Vars.ui.getClass().getField("chatfrag");
            Object chatFrag = chatFragField.get(Vars.ui);
            if (chatFrag == null) return out;
            Field msgsField = chatFrag.getClass().getDeclaredField("messages");
            msgsField.setAccessible(true);
            Object raw = msgsField.get(chatFrag);
            if (raw instanceof Seq<?> seq) {
                int take = Math.min(Math.max(1, limit), seq.size);
                for (int i = take - 1; i >= 0; i--) {
                    Object item = seq.get(i);
                    if (item != null) {
                        out.add(Strings.stripColors(String.valueOf(item)));
                    }
                }
            }
        } catch (Throwable ignored) {}
        return out;
    }

    /** 每帧驱动真实玩家飞船（移动 / 自动靠近施工 / 采矿与自动回核倒矿 / 瞄准开火）。 */
    private static void tickAutopilot() {
        if (Vars.headless || Vars.state.isMenu() || Vars.player == null) return;
        Unit u = Vars.player.unit();
        if (u == null || u.dead()) return;

        // 瞄准射击控制
        if (shootEnabled) {
            Vars.player.mouseX(shootWorldX);
            Vars.player.mouseY(shootWorldY);
            Vars.player.shooting(true);
            u.aimLook(shootWorldX, shootWorldY);
            u.controlWeapons(true, true);
        }

        // 优先级 1：显式建造队列自动靠过去发射激光建造（确保在 buildRange 内）
        if (autoMoveToBuild && u.plans != null && u.plans.size > 0) {
            u.updateBuilding(true);
            BuildPlan plan = u.plans.first();
            if (plan != null) {
                float px = plan.drawx();
                float py = plan.drawy();
                float dist = u.dst(px, py);
                float desired = Math.max(24f, u.type.buildRange - 24f);
                if (dist > desired) {
                    driveToward(u, px, py);
                } else {
                    u.mineTile(null);
                }
                return;
            }
        }

        // 优先级 2：显式移动
        if ("move".equals(autopilotMode) && targetTileX >= 0 && targetTileY >= 0) {
            float wx = targetTileX * Vars.tilesize + Vars.tilesize / 2f;
            float wy = targetTileY * Vars.tilesize + Vars.tilesize / 2f;
            if (u.dst(wx, wy) <= Vars.tilesize * 0.9f) {
                autopilotMode = "idle";
            } else {
                driveToward(u, wx, wy);
            }
            return;
        }

        // 优先级 3：采矿与自动回核心倒矿
        if ("mine".equals(autopilotMode)) {
            CoreBlock.CoreBuild core = u.core();
            if (core != null && u.stack().amount >= u.type.itemCapacity) {
                u.mineTile(null);
                if (u.dst(core.x, core.y) > Vars.itemTransferRange - 12f) {
                    driveToward(u, core.x, core.y);
                } else {
                    Call.transferInventory(Vars.player, core);
                }
                return;
            }

            Tile oreTile = resolveMineTile(u);
            if (oreTile != null) {
                float ox = oreTile.worldx();
                float oy = oreTile.worldy();
                float mineRange = Math.max(20f, u.type.mineRange - 16f);
                if (u.dst(ox, oy) > mineRange) {
                    u.mineTile(null);
                    driveToward(u, ox, oy);
                } else {
                    u.mineTile(oreTile);
                }
            }
        }
    }

    private static void driveToward(Unit u, float wx, float wy) {
        Vec2 delta = new Vec2(wx - u.x(), wy - u.y());
        float speed = u.speed();
        if (delta.len() > speed) {
            delta.setLength(speed);
        }
        u.moveAt(delta);
        u.lookAt(wx, wy);
        if (Core.camera != null && !Vars.headless) {
            Core.camera.position.lerp(u.x(), u.y(), 0.08f);
        }
    }

    private static Tile resolveMineTile(Unit u) {
        if (targetTileX >= 0 && targetTileY >= 0) {
            Tile explicit = Vars.world.tile(targetTileX, targetTileY);
            if (explicit != null && explicit.drop() != null) {
                return explicit;
            }
        }
        if (!targetOreName.isEmpty() && Vars.indexer != null) {
            Item item = Vars.content.item(targetOreName);
            if (item != null) {
                return Vars.indexer.findClosestOre(u, item);
            }
        }
        return null;
    }

    private static Jval setPlayerName(Jval params) {
        if (Vars.headless) {
            throw new BridgeDispatcher.BridgeException("CLIENT_ONLY", "set_player_name 仅在客户端窗口模式下可用。");
        }
        String name = JsonUtil.getString(params, "name", "").trim();
        if (name.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少参数 name");
        }
        Core.settings.put("name", name);
        if (Vars.player != null) {
            Vars.player.name(name);
        }
        Jval res = JsonUtil.obj();
        res.put("updated", true);
        res.put("name", name);
        return res;
    }

    private static Jval joinServer(Jval params) throws Exception {
        if (Vars.headless) {
            throw new BridgeDispatcher.BridgeException("CLIENT_ONLY", "join_server 仅在客户端窗口模式下可用。");
        }
        String host = JsonUtil.getString(params, "host", "").trim();
        int port = JsonUtil.getInt(params, "port", Vars.port);
        if (host.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少参数 host");
        }
        String optionalName = JsonUtil.getString(params, "name", "").trim();
        if (!optionalName.isEmpty()) {
            Core.settings.put("name", optionalName);
            if (Vars.player != null) {
                Vars.player.name(optionalName);
            }
        }

        // 若已在联机中先安静断开旧连接
        if (Vars.net != null && Vars.net.client()) {
            invokeDisconnectQuietly();
        }
        dismissStaleConnectionDialogs();

        // 通过反射调用 Vars.ui.join.connect(host, port)
        Field joinField = Vars.ui.getClass().getField("join");
        Object joinDialog = joinField.get(Vars.ui);
        Method connect = joinDialog.getClass().getMethod("connect", String.class, int.class);
        connect.invoke(joinDialog, host, port);

        Jval res = JsonUtil.obj();
        res.put("connecting", true);
        res.put("host", host);
        res.put("port", port);
        res.put("playerName", Core.settings.getString("name", "Player"));
        return res;
    }

    /** 只关闭由原版网络断开/连接失败路径创建、且特征已核实的旧弹窗。 */
    private static void dismissStaleConnectionDialogs() {
        if (Core.scene == null || Core.scene.root == null) {
            return;
        }

        Seq<Element> children = Core.scene.root.getChildren();
        for (int i = children.size - 1; i >= 0; i--) {
            Element child = children.get(i);
            if (child instanceof Dialog) {
                Dialog dialog = (Dialog)child;
                if (isStaleConnectionDialog(dialog)) {
                    dialog.hide();
                }
            }
        }
    }

    private static boolean isStaleConnectionDialog(Dialog dialog) {
        String className = dialog.getClass().getName();
        String title = dialog.title.getText().toString().trim();

        // UI.showText 创建 UI$9：断线标题或已知 KickReason 标题都只认原版这类 Dialog。
        if ("mindustry.core.UI$9".equals(className)) {
            if (matchesBundleText(title, "disconnect") || isKickReasonTitle(title)) {
                return true;
            }
            return title.isEmpty() && containsConnectFailureText(dialog);
        }

        // NetClient 的 Disconnect 事件以 UI.showSmall 创建 UI$11。
        if ("mindustry.core.UI$11".equals(className)) {
            boolean knownTitle = matchesBundleText(title, "disconnect.closed")
                || matchesBundleText(title, "disconnect.timeout")
                || matchesBundleText(title, "disconnect.error");
            return knownTitle && hasBodyText(dialog, "disconnect.closed");
        }

        // NetClient 的断线原因、快照超时和数据接收超时由 UI.showErrorMessage 创建 UI$7。
        if ("mindustry.core.UI$7".equals(className)) {
            return title.isEmpty()
                && hasBodyText(dialog, "error.title")
                && (hasBodyText(dialog, "disconnect")
                    || hasBodyText(dialog, "disconnect.snapshottimeout")
                    || hasBodyText(dialog, "disconnect.data"));
        }

        // NetClient 的资源接收失败通过 UI.showException("@receiving.assets.fail", ...) 创建 UI$8。
        return "mindustry.core.UI$8".equals(className)
            && title.isEmpty()
            && hasBodyTextPrefix(dialog, "receiving.assets.fail");
    }

    private static boolean isKickReasonTitle(String title) {
        if (Core.bundle == null) {
            return false;
        }
        for (Packets.KickReason reason : Packets.KickReason.values()) {
            if (title.equals(reason.toString())) {
                return true;
            }
        }
        return false;
    }

    private static boolean containsConnectFailureText(Dialog dialog) {
        if (Core.bundle == null) {
            return false;
        }

        String marker = "__mindustry_mcp_connect_failure__";
        String formatted = Core.bundle.format("connectfail", marker);
        int markerIndex = formatted.indexOf(marker);
        if (markerIndex < 0) {
            return false;
        }

        String prefix = formatted.substring(0, markerIndex);
        String suffix = formatted.substring(markerIndex + marker.length());
        Seq<Element> children = dialog.cont.getChildren();
        for (int i = 0; i < children.size; i++) {
            Element child = children.get(i);
            if (child instanceof Label) {
                String text = ((Label)child).getText().toString().trim();
                if (text.length() >= prefix.length() + suffix.length()
                    && text.startsWith(prefix) && text.endsWith(suffix)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean hasBodyText(Dialog dialog, String bundleKey) {
        Seq<Element> children = dialog.cont.getChildren();
        for (int i = 0; i < children.size; i++) {
            Element child = children.get(i);
            if (child instanceof Label
                && matchesBundleText(((Label)child).getText().toString(), bundleKey)) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasBodyTextPrefix(Dialog dialog, String bundleKey) {
        if (Core.bundle == null) {
            return false;
        }

        String localizedPrefix = Core.bundle.get(bundleKey);
        String rawPrefix = "@" + bundleKey;
        Seq<Element> children = dialog.cont.getChildren();
        for (int i = 0; i < children.size; i++) {
            Element child = children.get(i);
            if (child instanceof Label) {
                String text = ((Label)child).getText().toString().trim();
                if (text.startsWith(localizedPrefix) || text.startsWith(rawPrefix)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean matchesBundleText(String text, String bundleKey) {
        String normalized = text.trim();
        if (normalized.equals("@" + bundleKey)) {
            return true;
        }
        return Core.bundle != null && normalized.equals(Core.bundle.get(bundleKey));
    }

    private static Jval leaveServer() {
        if (Vars.headless) {
            throw new BridgeDispatcher.BridgeException("CLIENT_ONLY", "leave_server 仅在客户端窗口模式下可用。");
        }
        clearAutopilotState();
        invokeDisconnectQuietly();
        Jval res = JsonUtil.obj();
        res.put("disconnected", true);
        return res;
    }

    private static Jval getPlayerStatus() {
        if (Vars.headless) {
            throw new BridgeDispatcher.BridgeException("CLIENT_ONLY", "player_status 仅在客户端窗口模式下可用。");
        }
        Jval res = JsonUtil.obj();
        res.put("isRemoteClient", isRemoteClientMode());
        res.put("inGame", !Vars.state.isMenu());
        res.put("name", Core.settings.getString("name", Vars.player == null ? "" : Vars.player.plainName()));
        res.put("autopilotMode", autopilotMode);
        res.put("autoMoveToBuild", autoMoveToBuild);
        res.put("shootEnabled", shootEnabled);

        if (Vars.player != null && !Vars.state.isMenu()) {
            res.put("team", Vars.player.team().name);
            res.put("playerId", Vars.player.id);
            Unit u = Vars.player.unit();
            if (u != null && !u.dead()) {
                res.put("hasUnit", true);
                res.put("unitType", u.type.name);
                res.put("x", round2(u.x() / Vars.tilesize));
                res.put("y", round2(u.y() / Vars.tilesize));
                res.put("tileX", u.tileX());
                res.put("tileY", u.tileY());
                res.put("health", round2(u.health()));
                res.put("maxHealth", round2(u.maxHealth()));
                res.put("planQueueSize", u.plans == null ? 0 : u.plans.size);
                res.put("activelyBuilding", u.activelyBuilding());
                if (u.stack() != null && u.stack().item != null && u.stack().amount > 0) {
                    res.put("carryingItem", u.stack().item.name);
                    res.put("carryingAmount", u.stack().amount);
                } else {
                    res.put("carryingItem", "");
                    res.put("carryingAmount", 0);
                }
                if (u.mineTile != null) {
                    res.put("miningX", u.mineTile.x);
                    res.put("miningY", u.mineTile.y);
                    if (u.mineTile.drop() != null) {
                        res.put("miningOre", u.mineTile.drop().name);
                    }
                }
            } else {
                res.put("hasUnit", false);
            }
        }
        return res;
    }

    private static Jval playerMove(Jval params) {
        requirePlayerUnit();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        if (Vars.world.tile(x, y) == null) {
            throw new BridgeDispatcher.BridgeException("OUT_OF_BOUNDS", "坐标超出地图范围: (" + x + ", " + y + ")");
        }
        autopilotMode = "move";
        targetTileX = x;
        targetTileY = y;
        targetOreName = "";
        return getPlayerStatus();
    }

    private static Jval playerMine(Jval params) {
        Unit u = requirePlayerUnit();
        String itemName = JsonUtil.getString(params, "item", "").trim().toLowerCase(Locale.ROOT);
        if (params.has("x") && params.has("y")) {
            int tx = JsonUtil.getInt(params, "x", -1);
            int ty = JsonUtil.getInt(params, "y", -1);
            Tile tile = Vars.world.tile(tx, ty);
            if (tile == null || tile.drop() == null) {
                throw new BridgeDispatcher.BridgeException("NO_ORE", "坐标 (" + tx + ", " + ty + ") 处没有矿脉。");
            }
            if (tile.drop().hardness > u.type.mineTier) {
                throw new BridgeDispatcher.BridgeException("MINE_TIER_TOO_LOW", "当前机体无法开采 " + tile.drop().name);
            }
            targetTileX = tx;
            targetTileY = ty;
            targetOreName = tile.drop().name;
        } else if (!itemName.isEmpty()) {
            Item item = Vars.content.item(itemName);
            if (item == null) {
                throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知矿物: " + itemName);
            }
            if (item.hardness > u.type.mineTier) {
                throw new BridgeDispatcher.BridgeException("MINE_TIER_TOO_LOW", "当前机体无法开采 " + item.name);
            }
            targetTileX = -1;
            targetTileY = -1;
            targetOreName = item.name;
        } else {
            targetTileX = -1;
            targetTileY = -1;
            targetOreName = "copper";
        }
        autopilotMode = "mine";
        return getPlayerStatus();
    }

    private static Jval playerStop() {
        clearAutopilotState();
        Unit u = getPlayerUnit();
        if (u != null) {
            u.mineTile(null);
            if (Vars.player != null) {
                Vars.player.shooting(false);
            }
        }
        return getPlayerStatus();
    }

    private static Jval getBuildPlans() {
        Unit u = requirePlayerUnit();
        Jval arr = JsonUtil.arr();
        if (u.plans != null) {
            for (BuildPlan p : u.plans) {
                Jval row = JsonUtil.obj();
                row.put("x", p.x);
                row.put("y", p.y);
                row.put("rotation", p.rotation);
                row.put("breaking", p.breaking);
                row.put("block", p.block == null ? "" : p.block.name);
                row.put("progress", round2(p.progress));
                putBuildPlanConfig(row, p.config, p.block instanceof ItemBridge);
                arr.add(row);
            }
        }
        Jval res = JsonUtil.obj();
        res.put("count", arr.asArray().size);
        res.put("plans", arr);
        return res;
    }

    /** 只序列化安全的建造配置值；桥接整数坐标另提供可读的 configPos。 */
    static void putBuildPlanConfig(Jval row, Object config, boolean itemBridge) {
        if (config == null || (config instanceof Integer && ((Integer) config) < 0)) {
            row.put("config", Jval.NULL);
            return;
        }

        if (config instanceof Integer) {
            if (!itemBridge) {
                row.put("config", Jval.NULL);
                return;
            }
            int packed = (Integer) config;
            row.put("config", Jval.valueOf(packed));
            Jval configPos = JsonUtil.obj();
            configPos.put("x", Point2.x(packed));
            configPos.put("y", Point2.y(packed));
            row.put("configPos", configPos);
            return;
        }

        if (config instanceof Point2) {
            Point2 point = (Point2) config;
            Jval value = JsonUtil.obj();
            value.put("x", point.x);
            value.put("y", point.y);
            row.put("config", value);
        } else if (config instanceof String) {
            row.put("config", (String) config);
        } else if (config instanceof Boolean) {
            row.put("config", (Boolean) config);
        } else if (config instanceof Byte || config instanceof Short || config instanceof Long) {
            row.put("config", (Number) config);
        } else if (config instanceof Float && Float.isFinite((Float) config)) {
            row.put("config", (Float) config);
        } else if (config instanceof Double && Double.isFinite((Double) config)) {
            row.put("config", (Double) config);
        } else {
            // 未知配置类型可能携带 live 游戏对象，不能直接交给 JSON 序列化。
            row.put("config", Jval.NULL);
        }
    }

    private static Jval clearBuildPlans() {
        Unit u = requirePlayerUnit();
        int cleared = u.plans == null ? 0 : u.plans.size;
        u.clearBuilding();
        Jval res = JsonUtil.obj();
        res.put("clearedCount", cleared);
        return res;
    }

    private static Jval playerTransferItems(Jval params) {
        Unit u = requirePlayerUnit();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        String mode = JsonUtil.getString(params, "mode", "deposit").toLowerCase(Locale.ROOT);
        Tile tile = Vars.world.tile(x, y);
        if (tile == null || tile.build == null) {
            throw new BridgeDispatcher.BridgeException("NO_BUILDING", "坐标 (" + x + ", " + y + ") 处没有建筑。");
        }
        Building b = tile.build;
        if ("withdraw".equals(mode)) {
            String itemName = JsonUtil.getString(params, "item", "").trim();
            Item item = Vars.content.item(itemName);
            if (item == null) {
                throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知物品: " + itemName);
            }
            int amount = Math.max(1, JsonUtil.getInt(params, "amount", u.type.itemCapacity));
            Call.requestItem(Vars.player, b, item, amount);
        } else {
            Call.transferInventory(Vars.player, b);
        }
        Jval res = JsonUtil.obj();
        res.put("ok", true);
        res.put("mode", mode);
        res.put("targetBlock", b.block.name);
        res.put("x", b.tileX());
        res.put("y", b.tileY());
        return res;
    }

    private static Jval playerShootAt(Jval params) {
        requirePlayerUnit();
        boolean enabled = JsonUtil.getBool(params, "enabled", true);
        shootEnabled = enabled;
        if (enabled) {
            int x = JsonUtil.getInt(params, "x", Vars.world.width() / 2);
            int y = JsonUtil.getInt(params, "y", Vars.world.height() / 2);
            shootWorldX = x * Vars.tilesize + Vars.tilesize / 2f;
            shootWorldY = y * Vars.tilesize + Vars.tilesize / 2f;
        } else if (Vars.player != null) {
            Vars.player.shooting(false);
        }
        return getPlayerStatus();
    }

    private static void invokeDisconnectQuietly() {
        try {
            if (Vars.netClient != null) {
                Method m = Vars.netClient.getClass().getMethod("disconnectQuietly");
                m.invoke(Vars.netClient);
            } else if (Vars.net != null) {
                Vars.net.disconnect();
            }
        } catch (Throwable ignored) {}
    }

    private static Unit getPlayerUnit() {
        if (Vars.player == null) return null;
        Unit u = Vars.player.unit();
        return (u == null || u.dead()) ? null : u;
    }

    private static Unit requirePlayerUnit() {
        if (Vars.headless) {
            throw new BridgeDispatcher.BridgeException("CLIENT_ONLY", "该工具仅在客户端窗口模式下可用。");
        }
        if (Vars.state.isMenu()) {
            throw new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中，请先 load_map 或 join_server。");
        }
        Unit u = getPlayerUnit();
        if (u == null) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }
        return u;
    }

    private static void clearAutopilotState() {
        autopilotMode = "idle";
        targetTileX = -1;
        targetTileY = -1;
        targetOreName = "";
        shootEnabled = false;
    }

    private static float round2(float v) {
        return Math.round(v * 100f) / 100f;
    }
}

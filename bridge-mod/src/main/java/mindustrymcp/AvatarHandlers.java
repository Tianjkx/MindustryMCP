package mindustrymcp;

import arc.Events;
import arc.math.geom.Vec2;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.ai.UnitCommand;
import mindustry.ai.types.CommandAI;
import mindustry.ai.types.MinerAI;
import mindustry.game.EventType;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Unit;
import mindustry.type.Item;
import mindustry.type.UnitType;
import mindustry.world.Tile;
import mindustry.world.blocks.storage.CoreBlock;

import java.util.Locale;

/**
 * Phase 4 AI 虚拟化身处理器：
 * 在联机服务端或测试客户端上维护一架真正受控的友方飞船（如 alpha/beta/gamma），
 * 人类玩家连入后可以直接在画面里看到 AI 的飞船移动、采矿、维修、协助建造。
 */
public final class AvatarHandlers {
    private static int avatarUnitId = -1;
    private static String avatarMode = "none";
    private static int targetTileX = -1;
    private static int targetTileY = -1;
    private static String targetOre = "";
    private static boolean listenersAttached = false;

    private AvatarHandlers() {}

    public static synchronized void attachEventListeners() {
        if (listenersAttached) return;
        listenersAttached = true;

        Events.on(EventType.WorldLoadEvent.class, e -> resetState());
        Events.on(EventType.ResetEvent.class, e -> resetState());
    }

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("avatar_spawn", params -> spawnAvatar(dispatcher, params));
        dispatcher.register("avatar_status", params -> getAvatarStatus());
        dispatcher.register("avatar_move", AvatarHandlers::moveAvatar);
        dispatcher.register("avatar_mine", AvatarHandlers::mineAvatar);
        dispatcher.register("avatar_command", AvatarHandlers::commandAvatar);
        dispatcher.register("avatar_despawn", params -> despawnAvatar());
    }

    private static Jval spawnAvatar(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        Unit existing = getAliveAvatar();
        if (existing != null) {
            Jval res = serializeAvatar(existing);
            res.put("alreadyExists", true);
            return res;
        }

        Team team = Vars.state.rules.defaultTeam;
        Teams.TeamData td = Vars.state.teams.get(team);
        CoreBlock.CoreBuild core = (td != null && td.hasCore()) ? td.core() : null;
        if (core == null) {
            throw new BridgeDispatcher.BridgeException("NO_CORE", "当前阵营没有核心，无法生成 AI 化身。");
        }

        String requestedType = JsonUtil.getString(params, "unitType", "").trim();
        UnitType type;
        if (requestedType.isEmpty()) {
            // 默认使用核心自带机体（Serpulo Core Shard 对应 alpha）
            type = ((CoreBlock) core.block).unitType;
        } else if (dispatcher.isGodMode()) {
            type = Vars.content.unit(requestedType);
            if (type == null) {
                throw new BridgeDispatcher.BridgeException("UNIT_NOT_FOUND", "未知单位类型: " + requestedType);
            }
        } else {
            UnitType coreUnit = ((CoreBlock) core.block).unitType;
            if (!coreUnit.name.equalsIgnoreCase(requestedType)) {
                throw new BridgeDispatcher.BridgeException(
                    "GOD_MODE_REQUIRED",
                    "拟真模式下仅允许生成当前核心匹配的机体 (" + coreUnit.name + ")；指定其他机体请开启 godMode。"
                );
            }
            type = coreUnit;
        }

        float spawnX = core.x;
        float spawnY = core.y;
        Unit unit = type.spawn(team, spawnX, spawnY);
        // 关键：不可标记 spawnedByCore(true)，否则原版 CoreUnitAI 会在没有真实 Player 附着时自动回收该飞船
        unit.spawnedByCore(false);
        // 挂载 CommandAI，便于接收 move/mine/repair/rebuild/assist 指令并同步给所有联机玩家
        CommandAI cmd = ensureCommandAI(unit);
        cmd.command(UnitCommand.moveCommand);

        avatarUnitId = unit.id;
        avatarMode = "idle";
        targetTileX = unit.tileX();
        targetTileY = unit.tileY();
        targetOre = "";

        Jval res = serializeAvatar(unit);
        res.put("alreadyExists", false);
        return res;
    }

    private static Jval getAvatarStatus() {
        ensureInGame();
        Unit unit = getAliveAvatar();
        if (unit == null) {
            Jval res = JsonUtil.obj();
            res.put("active", false);
            res.put("mode", "none");
            return res;
        }
        return serializeAvatar(unit);
    }

    private static Jval moveAvatar(Jval params) {
        ensureInGame();
        Unit unit = requireAvatar();
        int x = JsonUtil.getInt(params, "x", unit.tileX());
        int y = JsonUtil.getInt(params, "y", unit.tileY());

        if (Vars.world.tile(x, y) == null) {
            throw new BridgeDispatcher.BridgeException("OUT_OF_BOUNDS", "目标坐标超出地图范围: (" + x + ", " + y + ")");
        }

        Vec2 targetWorld = new Vec2(x * Vars.tilesize + Vars.tilesize / 2f, y * Vars.tilesize + Vars.tilesize / 2f);
        CommandAI cmd = ensureCommandAI(unit);
        cmd.command(UnitCommand.moveCommand);
        cmd.commandPosition(targetWorld);

        avatarMode = "move";
        targetTileX = x;
        targetTileY = y;
        targetOre = "";

        Jval res = serializeAvatar(unit);
        res.put("ordered", true);
        return res;
    }

    private static Jval mineAvatar(Jval params) {
        ensureInGame();
        Unit unit = requireAvatar();
        String itemName = JsonUtil.getString(params, "item", "").trim().toLowerCase(Locale.ROOT);
        boolean hasCoords = params.has("x") && params.has("y");

        if (hasCoords) {
            int tx = JsonUtil.getInt(params, "x", -1);
            int ty = JsonUtil.getInt(params, "y", -1);
            Tile tile = Vars.world.tile(tx, ty);
            if (tile == null || tile.drop() == null) {
                throw new BridgeDispatcher.BridgeException("NO_ORE", "坐标 (" + tx + ", " + ty + ") 处没有可采集矿脉。");
            }
            Item ore = tile.drop();
            if (ore.hardness > unit.type.mineTier) {
                throw new BridgeDispatcher.BridgeException(
                    "MINE_TIER_TOO_LOW",
                    "当前化身挖掘等级 (" + unit.type.mineTier + ") 无法开采 " + ore.name + " (硬度 " + ore.hardness + ")。"
                );
            }
            MinerAI miner = new MinerAI();
            miner.targetItem = ore;
            miner.ore = tile;
            miner.mining = true;
            unit.controller(miner);
            unit.mineTile(tile);
            avatarMode = "mine";
            targetTileX = tx;
            targetTileY = ty;
            targetOre = ore.name;
        } else if (!itemName.isEmpty()) {
            Item ore = Vars.content.item(itemName);
            if (ore == null) {
                throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知矿物: " + itemName);
            }
            if (ore.hardness > unit.type.mineTier) {
                throw new BridgeDispatcher.BridgeException(
                    "MINE_TIER_TOO_LOW",
                    "当前化身挖掘等级 (" + unit.type.mineTier + ") 无法开采 " + ore.name + " (硬度 " + ore.hardness + ")。"
                );
            }
            MinerAI miner = new MinerAI();
            miner.targetItem = ore;
            unit.controller(miner);
            avatarMode = "mine";
            targetTileX = -1;
            targetTileY = -1;
            targetOre = ore.name;
        } else {
            // 使用原版默认自动采矿逻辑
            CommandAI cmd = ensureCommandAI(unit);
            cmd.command(UnitCommand.mineCommand);
            avatarMode = "mine";
            targetTileX = -1;
            targetTileY = -1;
            targetOre = "auto";
        }

        Jval res = serializeAvatar(unit);
        res.put("ordered", true);
        return res;
    }

    private static Jval commandAvatar(Jval params) {
        ensureInGame();
        Unit unit = requireAvatar();
        String cmdName = JsonUtil.getString(params, "command", "move").trim().toLowerCase(Locale.ROOT);
        UnitCommand cmdType = CommandAndSaveHandlers.resolveUnitCommand(cmdName);

        CommandAI cmd = ensureCommandAI(unit);
        cmd.command(cmdType);
        avatarMode = cmdName;
        targetOre = "";

        if (params.has("x") && params.has("y")) {
            int x = JsonUtil.getInt(params, "x", unit.tileX());
            int y = JsonUtil.getInt(params, "y", unit.tileY());
            Vec2 targetWorld = new Vec2(x * Vars.tilesize + Vars.tilesize / 2f, y * Vars.tilesize + Vars.tilesize / 2f);
            cmd.commandPosition(targetWorld);
            targetTileX = x;
            targetTileY = y;
        }

        Jval res = serializeAvatar(unit);
        res.put("ordered", true);
        return res;
    }

    private static Jval despawnAvatar() {
        ensureInGame();
        Unit unit = getAliveAvatar();
        if (unit == null) {
            resetState();
            Jval res = JsonUtil.obj();
            res.put("despawned", false);
            res.put("reason", "NO_AVATAR");
            return res;
        }
        int id = unit.id;
        unit.remove();
        resetState();

        Jval res = JsonUtil.obj();
        res.put("despawned", true);
        res.put("removedId", id);
        return res;
    }

    private static CommandAI ensureCommandAI(Unit unit) {
        if (unit.controller() instanceof CommandAI existing) {
            return existing;
        }
        CommandAI fresh = new CommandAI();
        unit.controller(fresh);
        return fresh;
    }

    private static Unit getAliveAvatar() {
        if (avatarUnitId < 0) return null;
        Unit u = mindustry.gen.Groups.unit.getByID(avatarUnitId);
        if (u == null || u.dead()) {
            avatarUnitId = -1;
            return null;
        }
        return u;
    }

    private static Unit requireAvatar() {
        Unit u = getAliveAvatar();
        if (u == null) {
            throw new BridgeDispatcher.BridgeException(
                "NO_AVATAR",
                "当前没有活跃的 AI 化身，请先调用 avatar_spawn。"
            );
        }
        return u;
    }

    private static Jval serializeAvatar(Unit u) {
        Jval res = JsonUtil.obj();
        res.put("active", true);
        res.put("id", u.id);
        res.put("type", u.type.name);
        res.put("team", u.team.name);
        res.put("mode", avatarMode);
        res.put("x", round2(u.x() / Vars.tilesize));
        res.put("y", round2(u.y() / Vars.tilesize));
        res.put("tileX", u.tileX());
        res.put("tileY", u.tileY());
        res.put("health", round2(u.health()));
        res.put("maxHealth", round2(u.maxHealth()));
        res.put("shield", round2(u.shield()));
        res.put("mineTier", u.type.mineTier);
        res.put("buildSpeed", round2(u.type.buildSpeed));
        res.put("planQueueSize", u.plans == null ? 0 : u.plans.size);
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
        if (targetTileX >= 0 && targetTileY >= 0) {
            res.put("targetX", targetTileX);
            res.put("targetY", targetTileY);
        }
        if (!targetOre.isEmpty()) {
            res.put("targetOre", targetOre);
        }
        return res;
    }

    private static void resetState() {
        avatarUnitId = -1;
        avatarMode = "none";
        targetTileX = -1;
        targetTileY = -1;
        targetOre = "";
    }

    private static void ensureInGame() {
        if (Vars.state.isMenu()) {
            throw new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中，请先调用 load_map 加载地图。");
        }
    }

    private static float round2(float v) {
        return Math.round(v * 100f) / 100f;
    }
}

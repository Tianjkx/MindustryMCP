package mindustrymcp;

import arc.Core;
import arc.Events;
import arc.struct.IntSet;
import arc.struct.Seq;
import arc.util.Strings;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.entities.units.BuildPlan;
import mindustry.game.EventType;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.gen.Call;
import mindustry.gen.Unit;
import mindustry.logic.LAssembler;
import mindustry.logic.LExecutor;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.type.Liquid;
import mindustry.type.UnitType;
import mindustry.world.Block;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.logic.LogicBlock;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.storage.CoreBlock;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/**
 * Phase 3 游玩操作原语处理器：
 * 拟真建造/拆建/自动布线（联机 Call 同步给所有人类客户端）、方块配置、
 * mlog 逻辑读写与链接、联机聊天协作、等待推进，以及 godMode 调试原语。
 */
public final class ActionHandlers {
    private static final int MAX_CHAT_HISTORY = 100;
    private static final int MAX_LINE_LENGTH = 80;
    private static final int MAX_DECONSTRUCT_AREA = 400;
    private static final int MAX_WAIT_TICKS = 1800; // 最长等待 30 秒游戏时间

    private record ChatEntry(String timestamp, String sender, String type, String message) {}

    private static final Deque<ChatEntry> CHAT_HISTORY = new ArrayDeque<>();
    private static boolean listenersAttached = false;

    private ActionHandlers() {}

    /** 注册联机聊天与玩家进出事件监听。 */
    public static synchronized void attachEventListeners() {
        if (listenersAttached) return;
        listenersAttached = true;

        Events.on(EventType.PlayerChatEvent.class, e -> {
            String sender = e.player == null ? "unknown" : e.player.plainName();
            recordChat(sender, "chat", e.message);
        });
        Events.on(EventType.PlayerJoin.class, e -> {
            String sender = e.player == null ? "unknown" : e.player.plainName();
            recordChat(sender, "join", sender + " 加入了游戏。");
        });
        Events.on(EventType.PlayerLeave.class, e -> {
            String sender = e.player == null ? "unknown" : e.player.plainName();
            recordChat(sender, "leave", sender + " 离开了游戏。");
        });
    }

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("can_place", params -> canPlace(dispatcher, params));
        dispatcher.register("place_block", params -> placeBlock(dispatcher, params));
        dispatcher.register("place_line", params -> placeLine(dispatcher, params));
        dispatcher.register("deconstruct_area", params -> deconstructArea(dispatcher, params));
        dispatcher.register("configure_block", ActionHandlers::configureBlock);
        dispatcher.register("write_logic", ActionHandlers::writeLogic);
        dispatcher.register("read_logic", ActionHandlers::readLogic);
        dispatcher.register("link_logic", ActionHandlers::linkLogic);
        dispatcher.register("send_chat", ActionHandlers::sendChat);
        dispatcher.registerAsync("get_chat_history", ActionHandlers::getChatHistory);
        dispatcher.registerAsyncWithSession("wait_ticks", (params, session) -> waitTicks(dispatcher, params, session));

        // godMode 专属调试工具
        dispatcher.registerGod("god_spawn_unit", ActionHandlers::godSpawnUnit);
        dispatcher.registerGod("god_set_items", ActionHandlers::godSetItems);
    }

    private static Jval canPlace(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String blockName = JsonUtil.getString(params, "block", "").trim();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int rotation = normalizeRotation(JsonUtil.getInt(params, "rotation", 0));
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Block block = requireBlock(blockName);

        return evaluatePlacement(block, team, x, y, rotation, dispatcher.isGodMode());
    }

    private static Jval placeBlock(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String blockName = JsonUtil.getString(params, "block", "").trim();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int rotation = normalizeRotation(JsonUtil.getInt(params, "rotation", 0));
        boolean skipValidation = JsonUtil.getBool(params, "skipValidation", false);
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Block block = requireBlock(blockName);

        if (skipValidation && !dispatcher.isGodMode()) {
            throw new BridgeDispatcher.BridgeException(
                "GOD_MODE_REQUIRED",
                "skipValidation 仅在 godMode 开启后可用。"
            );
        }

        // 前台拟真模式（无论是单机战役还是联机房间）统一走本体机甲 BuildPlan 建造队列，飞过去真实激光施工！
        if (ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode())) {
            Unit playerUnit = Vars.player == null ? null : Vars.player.unit();
            if (playerUnit == null || playerUnit.dead()) {
                throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
            }
            Tile t = Vars.world.tile(x, y);
            if (t == null) {
                throw new BridgeDispatcher.BridgeException("OUT_OF_BOUNDS", "坐标超出地图范围: (" + x + ", " + y + ")");
            }
            if (Vars.state.isCampaign() && !block.unlockedNow()) {
                return evaluatePlacement(block, Vars.player.team(), x, y, rotation, false);
            }
            if (!Build.validPlace(block, Vars.player.team(), x, y, rotation)) {
                return evaluatePlacement(block, Vars.player.team(), x, y, rotation, false);
            }
            playerUnit.addBuild(new BuildPlan(x, y, rotation, block));
            ClientPlayerHandlers.enableBuildAutopilot();

            Jval queued = JsonUtil.obj();
            queued.put("placed", true);
            queued.put("queued", true);
            queued.put("clientMode", true);
            queued.put("block", block.name);
            queued.put("x", x);
            queued.put("y", y);
            queued.put("rotation", rotation);
            queued.put("team", Vars.player.team().name);
            queued.put("planQueueSize", playerUnit.plans == null ? 0 : playerUnit.plans.size);
            return queued;
        }

        boolean godMode = dispatcher.isGodMode();
        Tile tile = Vars.world.tile(x, y);
        if (tile == null) {
            throw new BridgeDispatcher.BridgeException("OUT_OF_BOUNDS", "坐标超出地图范围: (" + x + ", " + y + ")");
        }

        if (!skipValidation) {
            Jval check = evaluatePlacement(block, team, x, y, rotation, godMode);
            if (!check.get("canPlace").asBool()) {
                return check;
            }
        }

        // 拟真模式下扣除核心资源
        boolean paid = false;
        if (!godMode && !Vars.state.rules.isInfiniteResources(team)) {
            CoreBlock.CoreBuild core = requireCore(team);
            if (!core.items.has(block.requirements)) {
                Jval check = evaluatePlacement(block, team, x, y, rotation, false);
                return check;
            }
            core.items.remove(block.requirements);
            paid = true;
        }

        // 使用 Call.constructFinish 进行联机同步建造，确保所有人类玩家客户端实时看到
        Call.constructFinish(tile, block, null, (byte) rotation, team, null);

        Jval res = JsonUtil.obj();
        res.put("placed", true);
        res.put("block", block.name);
        res.put("x", x);
        res.put("y", y);
        res.put("rotation", rotation);
        res.put("team", team.name);
        res.put("paidFromCore", paid);
        res.put("godMode", godMode);
        if (block instanceof Drill d && tile.drop() != null) {
            res.put("expectedOre", tile.drop().name);
            res.put("canMineOre", d.canMine(tile));
        }
        return res;
    }

    private static Jval placeLine(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String blockName = JsonUtil.getString(params, "block", "").trim();
        int x1 = JsonUtil.getInt(params, "x1", -1);
        int y1 = JsonUtil.getInt(params, "y1", -1);
        int x2 = JsonUtil.getInt(params, "x2", -1);
        int y2 = JsonUtil.getInt(params, "y2", -1);
        String order = JsonUtil.getString(params, "order", "xy").toLowerCase(Locale.ROOT);
        int explicitRot = params.has("rotation") ? normalizeRotation(JsonUtil.getInt(params, "rotation", 0)) : -1;
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Block block = requireBlock(blockName);

        List<int[]> points = buildManhattanPath(x1, y1, x2, y2, order);
        if (points.size() > MAX_LINE_LENGTH) {
            throw new BridgeDispatcher.BridgeException(
                "LINE_TOO_LONG",
                "单次 place_line 最多 " + MAX_LINE_LENGTH + " 格，当前路径长度: " + points.size()
            );
        }

        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient && (playerUnit == null || playerUnit.dead())) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }
        boolean godMode = !remoteClient && dispatcher.isGodMode();
        boolean consume = !remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team);
        CoreBlock.CoreBuild core = consume ? requireCore(team) : null;

        if (Vars.state.isCampaign() && !godMode && !block.unlockedNow()) {
            Jval locked = JsonUtil.obj();
            locked.put("block", block.name);
            locked.put("placedCount", 0);
            locked.put("skippedCount", points.size());
            locked.put("reason", "BLOCK_LOCKED");
            locked.put("message", "方块 '" + block.name + "' 尚未在科技树中研究解锁，请先调用 research_tech。");
            return locked;
        }

        int placedCount = 0;
        int skippedCount = 0;
        Jval skipped = JsonUtil.arr();
        int lastAutoRot = 0;

        for (int i = 0; i < points.size(); i++) {
            int cx = points.get(i)[0];
            int cy = points.get(i)[1];
            int rot = explicitRot;
            if (rot < 0) {
                if (i + 1 < points.size()) {
                    lastAutoRot = directionBetween(cx, cy, points.get(i + 1)[0], points.get(i + 1)[1]);
                }
                rot = lastAutoRot;
            }

            Tile tile = Vars.world.tile(cx, cy);
            if (tile == null) {
                skippedCount++;
                addSkipped(skipped, cx, cy, "OUT_OF_BOUNDS");
                continue;
            }
            if (!Build.validPlace(block, team, cx, cy, rot)) {
                // 若该格已经是同款同朝向方块，直接视为已铺好（幂等）
                if (tile.build != null && tile.build.team == team && tile.build.block == block) {
                    skippedCount++;
                    addSkipped(skipped, cx, cy, "ALREADY_SAME_BLOCK");
                } else {
                    skippedCount++;
                    addSkipped(skipped, cx, cy, "INVALID_PLACE");
                }
                continue;
            }
            if (remoteClient) {
                playerUnit.addBuild(new BuildPlan(cx, cy, rot, block));
                placedCount++;
                continue;
            }
            if (consume && !core.items.has(block.requirements)) {
                skippedCount++;
                addSkipped(skipped, cx, cy, "INSUFFICIENT_RESOURCES");
                break;
            }
            if (consume) {
                core.items.remove(block.requirements);
            }
            Call.constructFinish(tile, block, null, (byte) rot, team, null);
            placedCount++;
        }

        if (remoteClient && placedCount > 0) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }

        Jval res = JsonUtil.obj();
        res.put("block", block.name);
        res.put("totalPoints", points.size());
        res.put("placedCount", placedCount);
        res.put("skippedCount", skippedCount);
        res.put("clientMode", remoteClient);
        res.put("order", order);
        res.put("skipped", skipped);
        return res;
    }

    private static Jval deconstructArea(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", 0);
        int y = JsonUtil.getInt(params, "y", 0);
        int width = Math.max(1, JsonUtil.getInt(params, "width", 1));
        int height = Math.max(1, JsonUtil.getInt(params, "height", 1));
        if (width * height > MAX_DECONSTRUCT_AREA) {
            throw new BridgeDispatcher.BridgeException(
                "AREA_TOO_LARGE",
                "单次拆除面积超出上限 (" + MAX_DECONSTRUCT_AREA + " 格)"
            );
        }

        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(dispatcher.isGodMode());
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient && (playerUnit == null || playerUnit.dead())) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }
        Team team = remoteClient ? Vars.player.team() : resolveTeam(JsonUtil.getString(params, "team", ""));
        boolean godMode = !remoteClient && dispatcher.isGodMode();
        Teams.TeamData td = Vars.state.teams.get(team);
        CoreBlock.CoreBuild core = (td != null && td.hasCore()) ? td.core() : null;

        IntSet seenBuilds = new IntSet();
        int removedCount = 0;
        Jval removed = JsonUtil.arr();

        for (int ty = y; ty < y + height; ty++) {
            for (int tx = x; tx < x + width; tx++) {
                Tile tile = Vars.world.tile(tx, ty);
                if (tile == null || tile.build == null) continue;
                Building b = tile.build;
                if (!seenBuilds.add(b.id)) continue;
                if (b.team != team && !godMode) continue;
                if (!godMode && !Build.validBreak(team, b.tileX(), b.tileY())) continue;

                Block oldBlock = b.block;
                int bx = b.tileX();
                int by = b.tileY();

                if (remoteClient) {
                    playerUnit.addBuild(new BuildPlan(bx, by));
                    ClientPlayerHandlers.enableBuildAutopilot();
                    removedCount++;
                    Jval row = JsonUtil.obj();
                    row.put("block", oldBlock.name);
                    row.put("x", bx);
                    row.put("y", by);
                    row.put("queuedBreak", true);
                    removed.add(row);
                    continue;
                }

                // 拟真模式下按原版 50% 返还建造成本到核心
                if (!godMode && core != null && !Vars.state.rules.isInfiniteResources(team)) {
                    for (ItemStack req : oldBlock.requirements) {
                        int refund = Math.max(0, Math.round(req.amount * 0.5f));
                        if (refund > 0) {
                            int space = Math.max(0, core.storageCapacity - core.items.get(req.item));
                            if (space > 0) {
                                core.items.add(req.item, Math.min(refund, space));
                            }
                        }
                    }
                }

                Call.deconstructFinish(b.tile, oldBlock, null);
                removedCount++;
                Jval row = JsonUtil.obj();
                row.put("block", oldBlock.name);
                row.put("x", bx);
                row.put("y", by);
                removed.add(row);
            }
        }

        Jval res = JsonUtil.obj();
        res.put("removedCount", removedCount);
        res.put("removed", removed);
        return res;
    }

    private static Jval configureBlock(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        String valueSpec = JsonUtil.getString(params, "value", "").trim();

        Tile tile = Vars.world.tile(x, y);
        if (tile == null || tile.build == null) {
            throw new BridgeDispatcher.BridgeException("NO_BUILDING", "坐标 (" + x + ", " + y + ") 处没有建筑。");
        }

        Building b = tile.build;
        Object cfg = parseConfigValue(valueSpec);
        if (ClientPlayerHandlers.isRemoteClientMode()) {
            Call.tileConfig(Vars.player, b, cfg);
        } else {
            b.configureAny(cfg);
        }

        Jval res = JsonUtil.obj();
        res.put("configured", true);
        res.put("block", b.block.name);
        res.put("x", b.tileX());
        res.put("y", b.tileY());
        res.put("valueApplied", valueSpec);
        Object curCfg = b.config();
        res.put("currentConfig", curCfg == null ? "" : String.valueOf(curCfg));
        return res;
    }

    private static Jval writeLogic(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        String code = JsonUtil.getString(params, "code", "");

        LogicBlock.LogicBuild logicBuild = requireLogicBuild(x, y);

        // 先汇编校验指令数量与语法异常
        LAssembler asm = LAssembler.assemble(code, false);
        int instructionCount = asm.instructions == null ? 0 : asm.instructions.length;
        if (instructionCount > LExecutor.maxInstructions) {
            throw new BridgeDispatcher.BridgeException(
                "LOGIC_TOO_LONG",
                "指令数超出上限: " + instructionCount + " > " + LExecutor.maxInstructions
            );
        }

        logicBuild.updateCode(code);
        logicBuild.configureAny(logicBuild.config());

        Jval res = JsonUtil.obj();
        res.put("updated", true);
        res.put("x", logicBuild.tileX());
        res.put("y", logicBuild.tileY());
        res.put("instructionCount", instructionCount);
        res.put("linkCount", logicBuild.links == null ? 0 : logicBuild.links.size);
        return res;
    }

    private static Jval readLogic(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        LogicBlock.LogicBuild logicBuild = requireLogicBuild(x, y);

        Jval linksArr = JsonUtil.arr();
        if (logicBuild.links != null) {
            for (LogicBlock.LogicLink link : logicBuild.links) {
                Jval lObj = JsonUtil.obj();
                lObj.put("name", link.name);
                lObj.put("x", link.x);
                lObj.put("y", link.y);
                lObj.put("valid", link.valid);
                linksArr.add(lObj);
            }
        }

        Jval res = JsonUtil.obj();
        res.put("x", logicBuild.tileX());
        res.put("y", logicBuild.tileY());
        res.put("block", logicBuild.block.name);
        res.put("code", logicBuild.code == null ? "" : logicBuild.code);
        res.put("links", linksArr);
        return res;
    }

    private static Jval linkLogic(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int targetX = JsonUtil.getInt(params, "targetX", -1);
        int targetY = JsonUtil.getInt(params, "targetY", -1);
        String customName = JsonUtil.getString(params, "linkName", "").trim();

        LogicBlock.LogicBuild logicBuild = requireLogicBuild(x, y);
        Tile targetTile = Vars.world.tile(targetX, targetY);
        if (targetTile == null || targetTile.build == null) {
            throw new BridgeDispatcher.BridgeException("NO_BUILDING", "目标坐标 (" + targetX + ", " + targetY + ") 处没有建筑。");
        }
        Building target = targetTile.build;
        if (!logicBuild.validLink(target)) {
            float rangeTiles = ((LogicBlock) logicBuild.block).range / Vars.tilesize;
            throw new BridgeDispatcher.BridgeException(
                "INVALID_LINK",
                "目标建筑无法链接（可能不同阵营或超出逻辑处理器范围 " + round2(rangeTiles) + " 格）。"
            );
        }

        // 避免重复链接同一建筑
        for (LogicBlock.LogicLink existing : logicBuild.links) {
            if (existing.x == target.tileX() && existing.y == target.tileY()) {
                Jval dup = JsonUtil.obj();
                dup.put("linked", true);
                dup.put("alreadyLinked", true);
                dup.put("linkName", existing.name);
                return dup;
            }
        }

        String name = customName.isEmpty() ? logicBuild.findLinkName(target.block) : customName;
        logicBuild.links.add(new LogicBlock.LogicLink(target.tileX(), target.tileY(), name, true));
        logicBuild.updateLinks();
        logicBuild.configureAny(logicBuild.config());

        Jval res = JsonUtil.obj();
        res.put("linked", true);
        res.put("alreadyLinked", false);
        res.put("linkName", name);
        res.put("targetBlock", target.block.name);
        res.put("targetX", target.tileX());
        res.put("targetY", target.tileY());
        return res;
    }

    private static Jval sendChat(Jval params) {
        String message = JsonUtil.getString(params, "message", "").trim();
        if (message.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "消息内容不能为空。");
        }
        if (ClientPlayerHandlers.isRemoteClientMode()) {
            Call.sendChatMessage(message);
            String playerName = Vars.player == null ? "AI" : Vars.player.plainName();
            // 不重复写入本地记录，服务器会回显并触发 PlayerChatEvent/ChatFragment；若需要即时可见返回发送回执
            Jval res = JsonUtil.obj();
            res.put("sent", true);
            res.put("clientMode", true);
            res.put("sender", playerName);
            res.put("message", message);
            return res;
        }
        String sender = JsonUtil.getString(params, "sender", "AI").trim();
        String formatted = "[accent][" + sender + "][] " + message;
        Call.sendMessage(formatted);
        recordChat(sender, "ai", message);

        Jval res = JsonUtil.obj();
        res.put("sent", true);
        res.put("sender", sender);
        res.put("message", message);
        return res;
    }

    private static Jval getChatHistory(Jval params) {
        int limit = Math.max(1, Math.min(MAX_CHAT_HISTORY, JsonUtil.getInt(params, "limit", 30)));
        boolean includeSystem = JsonUtil.getBool(params, "includeSystem", true);
        Jval arr = JsonUtil.arr();
        synchronized (CHAT_HISTORY) {
            List<ChatEntry> snapshot = new ArrayList<>(CHAT_HISTORY);
            int start = Math.max(0, snapshot.size() - limit);
            for (int i = start; i < snapshot.size(); i++) {
                ChatEntry e = snapshot.get(i);
                if (!includeSystem && "system".equals(e.type())) continue;
                Jval row = JsonUtil.obj();
                row.put("timestamp", e.timestamp());
                row.put("sender", e.sender());
                row.put("type", e.type());
                row.put("message", e.message());
                arr.add(row);
            }
        }
        // 在客户端模式下顺手拉取 ChatFragment 中的系统/插件广播消息（剥离颜色码，仅作补充）
        Jval clientFeed = JsonUtil.arr();
        if (!Vars.headless && includeSystem) {
            try {
                java.util.List<String> lines = ClientPlayerHandlers.readRecentChatFragmentLines(limit);
                for (String line : lines) {
                    clientFeed.add(line);
                }
            } catch (Throwable ignored) {}
        }
        Jval res = JsonUtil.obj();
        res.put("count", arr.asArray().size);
        res.put("messages", arr);
        if (clientFeed.asArray().size > 0) {
            res.put("chatLogLines", clientFeed);
        }
        return res;
    }

    /** 按请求开始时捕获的会话身份等待 tick，切图后立即结束旧等待。 */
    private static Jval waitTicks(
        BridgeDispatcher dispatcher,
        Jval params,
        BridgeDispatcher.SessionContext session
    ) throws Exception {
        int ticks = Math.max(1, Math.min(MAX_WAIT_TICKS, JsonUtil.getInt(params, "ticks", 60)));

        // 在主线程读取起始状态并检查是否暂停
        CompletableFuture<double[]> startFut = new CompletableFuture<>();
        Core.app.post(() -> {
            if (!dispatcher.isSessionCurrent(session)) {
                startFut.completeExceptionally(new BridgeDispatcher.BridgeException(
                    "WORLD_SESSION_CHANGED",
                    "wait_ticks 开始前世界会话已切换"
                ));
                return;
            }
            if (Vars.state == null || Vars.state.isMenu()) {
                startFut.completeExceptionally(new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中。"));
                return;
            }
            if (Vars.state.isPaused()) {
                startFut.completeExceptionally(new BridgeDispatcher.BridgeException("GAME_PAUSED", "游戏当前处于暂停状态，无法推进 ticks。"));
                return;
            }
            startFut.complete(new double[]{Vars.state.tick});
        });
        double startTick = awaitWaitSnapshot(startFut)[0];
        double targetTick = startTick + ticks;
        long deadlineMs = System.currentTimeMillis() + (long) (ticks * 25.0) + 5000L;

        while (System.currentTimeMillis() < deadlineMs) {
            if (!dispatcher.isSessionCurrent(session)) {
                throw new BridgeDispatcher.BridgeException("WORLD_SESSION_CHANGED", "wait_ticks 等待期间世界会话已切换");
            }
            Thread.sleep(100);
            CompletableFuture<double[]> pollFut = new CompletableFuture<>();
            Core.app.post(() -> {
                if (!dispatcher.isSessionCurrent(session)) {
                    pollFut.completeExceptionally(new BridgeDispatcher.BridgeException(
                        "WORLD_SESSION_CHANGED",
                        "wait_ticks 轮询期间世界会话已切换"
                    ));
                    return;
                }
                if (Vars.state == null) {
                    pollFut.complete(new double[]{-1, 0, 0, 0, 0});
                } else if (Vars.state.isMenu() || Vars.state.isPaused()) {
                    pollFut.complete(new double[]{-1, Vars.state.tick, Vars.state.wave, Vars.state.wavetime, Vars.state.enemies});
                } else {
                    pollFut.complete(new double[]{1, Vars.state.tick, Vars.state.wave, Vars.state.wavetime, Vars.state.enemies});
                }
            });
            double[] snap = awaitWaitSnapshot(pollFut);
            if (!dispatcher.isSessionCurrent(session)) {
                throw new BridgeDispatcher.BridgeException("WORLD_SESSION_CHANGED", "wait_ticks 读取状态后世界会话已切换");
            }
            if (snap[0] < 0 || snap[1] >= targetTick) {
                Jval res = JsonUtil.obj();
                res.put("waitedTicks", round2((float) (snap[1] - startTick)));
                res.put("targetTicks", ticks);
                res.put("interrupted", snap[0] < 0);
                res.put("wave", (int) snap[2]);
                res.put("waveTimeSeconds", round2((float) (snap[3] / 60.0)));
                res.put("enemies", (int) snap[4]);
                return res;
            }
        }
        throw new BridgeDispatcher.BridgeException("WAIT_TIMEOUT", "等待 ticks 超时");
    }

    /** 解包主线程轮询异常，保留 WORLD_SESSION_CHANGED 等明确业务错误码。 */
    private static double[] awaitWaitSnapshot(CompletableFuture<double[]> future) throws Exception {
        try {
            return future.get(5, TimeUnit.SECONDS);
        } catch (java.util.concurrent.ExecutionException ee) {
            Throwable cause = ee.getCause();
            if (cause instanceof Exception ex) {
                throw ex;
            }
            throw new RuntimeException(cause);
        }
    }

    private static Jval godSpawnUnit(Jval params) {
        ensureInGame();
        String unitName = JsonUtil.getString(params, "unitType", "").trim();
        int count = Math.max(1, Math.min(30, JsonUtil.getInt(params, "count", 1)));
        int x = JsonUtil.getInt(params, "x", Vars.world.width() / 2);
        int y = JsonUtil.getInt(params, "y", Vars.world.height() / 2);
        Team team = resolveTeam(JsonUtil.getString(params, "team", Vars.state.rules.defaultTeam.name));

        UnitType type = Vars.content.unit(unitName);
        if (type == null) {
            throw new BridgeDispatcher.BridgeException("UNIT_NOT_FOUND", "未知单位类型: " + unitName);
        }

        Jval ids = JsonUtil.arr();
        for (int i = 0; i < count; i++) {
            float wx = (x + (i % 5) * 0.5f) * Vars.tilesize;
            float wy = (y + (i / 5) * 0.5f) * Vars.tilesize;
            Unit u = type.spawn(team, wx, wy);
            ids.add(u.id);
        }

        Jval res = JsonUtil.obj();
        res.put("spawned", count);
        res.put("unitType", type.name);
        res.put("team", team.name);
        res.put("x", x);
        res.put("y", y);
        res.put("ids", ids);
        return res;
    }

    private static Jval godSetItems(Jval params) {
        ensureInGame();
        String itemName = JsonUtil.getString(params, "item", "").trim();
        int amount = Math.max(0, JsonUtil.getInt(params, "amount", 0));
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));
        Item item = Vars.content.item(itemName);
        if (item == null) {
            throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知物品: " + itemName);
        }
        CoreBlock.CoreBuild core = requireCore(team);
        core.items.set(item, Math.min(amount, core.storageCapacity));

        Jval res = JsonUtil.obj();
        res.put("team", team.name);
        res.put("item", item.name);
        res.put("amount", core.items.get(item));
        res.put("storageCapacity", core.storageCapacity);
        return res;
    }

    private static Jval evaluatePlacement(Block block, Team team, int x, int y, int rotation, boolean godMode) {
        Jval res = JsonUtil.obj();
        res.put("block", block.name);
        res.put("x", x);
        res.put("y", y);
        res.put("rotation", rotation);
        res.put("team", team.name);

        Tile tile = Vars.world.tile(x, y);
        if (tile == null) {
            res.put("canPlace", false);
            res.put("reason", "OUT_OF_BOUNDS");
            return res;
        }
        if (Vars.state.rules.isBanned(block) && !godMode) {
            res.put("canPlace", false);
            res.put("reason", "BLOCK_BANNED");
            return res;
        }
        // 战役拟真模式下严格检查科技树解锁状态，防止 AI 偷跑建造未解锁方块
        if (Vars.state.isCampaign() && !godMode && !block.unlockedNow()) {
            res.put("canPlace", false);
            res.put("reason", "BLOCK_LOCKED");
            res.put("message", "方块 '" + block.name + "' 尚未在科技树中研究解锁，请先调用 research_tech。");
            return res;
        }
        if (!Build.validPlace(block, team, x, y, rotation)) {
            res.put("canPlace", false);
            res.put("reason", diagnoseInvalidPlace(tile, block, team, rotation));
            return res;
        }

        // 检查拟真模式核心库存
        Jval missing = JsonUtil.arr();
        boolean hasResources = true;
        if (!godMode && !Vars.state.rules.isInfiniteResources(team)) {
            Teams.TeamData td = Vars.state.teams.get(team);
            if (td == null || !td.hasCore()) {
                res.put("canPlace", false);
                res.put("reason", "NO_CORE");
                return res;
            }
            CoreBlock.CoreBuild core = td.core();
            for (ItemStack req : block.requirements) {
                int have = core.items.get(req.item);
                if (have < req.amount) {
                    hasResources = false;
                    Jval m = JsonUtil.obj();
                    m.put("item", req.item.name);
                    m.put("required", req.amount);
                    m.put("have", have);
                    m.put("missing", req.amount - have);
                    missing.add(m);
                }
            }
        }

        res.put("canPlace", hasResources);
        res.put("hasResources", hasResources);
        if (!hasResources) {
            res.put("reason", "INSUFFICIENT_RESOURCES");
            res.put("missingItems", missing);
        } else {
            res.put("reason", "OK");
        }
        if (block instanceof Drill d && tile.drop() != null) {
            res.put("expectedOre", tile.drop().name);
            res.put("canMineOre", d.canMine(tile));
        }
        return res;
    }

    private static String diagnoseInvalidPlace(Tile tile, Block block, Team team, int rotation) {
        if (tile.solid() && tile.build == null) return "BLOCKED_BY_WALL";
        if (tile.build != null && tile.build.team != team) return "OCCUPIED_BY_ENEMY";
        if (tile.build != null && tile.build.block == block) return "ALREADY_SAME_BLOCK";
        if (tile.build != null) return "OCCUPIED_BY_BUILDING";
        if (!block.canPlaceOn(tile, team, rotation)) return "CANNOT_PLACE_ON_TERRAIN";
        return "INVALID_PLACE";
    }

    private static Object parseConfigValue(String spec) {
        if (spec.isEmpty() || "clear".equalsIgnoreCase(spec) || "null".equalsIgnoreCase(spec)) {
            return null;
        }
        if (spec.startsWith("item:")) {
            String name = spec.substring(5).trim();
            Item item = Vars.content.item(name);
            if (item == null) throw new BridgeDispatcher.BridgeException("ITEM_NOT_FOUND", "未知物品: " + name);
            return item;
        }
        if (spec.startsWith("liquid:")) {
            String name = spec.substring(7).trim();
            Liquid liquid = Vars.content.liquid(name);
            if (liquid == null) throw new BridgeDispatcher.BridgeException("LIQUID_NOT_FOUND", "未知液体: " + name);
            return liquid;
        }
        if (spec.startsWith("int:")) {
            try {
                return Integer.parseInt(spec.substring(4).trim());
            } catch (NumberFormatException e) {
                throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "无法解析整数: " + spec);
            }
        }
        if (spec.startsWith("bool:")) {
            return Boolean.parseBoolean(spec.substring(5).trim());
        }
        if (spec.startsWith("str:")) {
            return spec.substring(4);
        }
        // 自动推断常见物品/液体名
        Item item = Vars.content.item(spec);
        if (item != null) return item;
        Liquid liquid = Vars.content.liquid(spec);
        if (liquid != null) return liquid;
        return spec;
    }

    private static List<int[]> buildManhattanPath(int x1, int y1, int x2, int y2, String order) {
        List<int[]> pts = new ArrayList<>();
        int cx = x1;
        int cy = y1;
        pts.add(new int[]{cx, cy});

        if ("yx".equals(order)) {
            while (cy != y2) {
                cy += Integer.compare(y2, cy);
                pts.add(new int[]{cx, cy});
            }
            while (cx != x2) {
                cx += Integer.compare(x2, cx);
                pts.add(new int[]{cx, cy});
            }
        } else {
            while (cx != x2) {
                cx += Integer.compare(x2, cx);
                pts.add(new int[]{cx, cy});
            }
            while (cy != y2) {
                cy += Integer.compare(y2, cy);
                pts.add(new int[]{cx, cy});
            }
        }
        return pts;
    }

    private static int directionBetween(int x1, int y1, int x2, int y2) {
        int dx = x2 - x1;
        int dy = y2 - y1;
        if (Math.abs(dx) >= Math.abs(dy)) {
            return dx >= 0 ? 0 : 2;
        }
        return dy >= 0 ? 1 : 3;
    }

    private static int normalizeRotation(int rot) {
        int r = rot % 4;
        return r < 0 ? r + 4 : r;
    }

    private static void addSkipped(Jval arr, int x, int y, String reason) {
        Jval o = JsonUtil.obj();
        o.put("x", x);
        o.put("y", y);
        o.put("reason", reason);
        arr.add(o);
    }

    private static void recordChat(String sender, String type, String message) {
        String clean = message == null ? "" : Strings.stripColors(message);
        synchronized (CHAT_HISTORY) {
            if (CHAT_HISTORY.size() >= MAX_CHAT_HISTORY) {
                CHAT_HISTORY.pollFirst();
            }
            CHAT_HISTORY.addLast(new ChatEntry(Instant.now().toString(), sender, type, clean));
        }
    }

    private static Block requireBlock(String name) {
        if (name.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少 block 参数");
        }
        Block block = Vars.content.block(name);
        if (block == null) {
            throw new BridgeDispatcher.BridgeException("BLOCK_NOT_FOUND", "未知方块: " + name);
        }
        return block;
    }

    private static LogicBlock.LogicBuild requireLogicBuild(int x, int y) {
        Tile tile = Vars.world.tile(x, y);
        if (tile == null || !(tile.build instanceof LogicBlock.LogicBuild lb)) {
            throw new BridgeDispatcher.BridgeException("NOT_LOGIC_BLOCK", "坐标 (" + x + ", " + y + ") 处不是逻辑处理器。");
        }
        return lb;
    }

    private static CoreBlock.CoreBuild requireCore(Team team) {
        Teams.TeamData td = Vars.state.teams.get(team);
        if (td == null || !td.hasCore()) {
            throw new BridgeDispatcher.BridgeException("NO_CORE", "阵营 " + team.name + " 没有核心。");
        }
        return td.core();
    }

    private static Team resolveTeam(String name) {
        if (name == null || name.isBlank()) {
            return Vars.state.rules.defaultTeam;
        }
        String lower = name.trim().toLowerCase(Locale.ROOT);
        for (Team t : Team.all) {
            if (t.name.equalsIgnoreCase(lower) || String.valueOf(t.id).equals(lower)) {
                return t;
            }
        }
        throw new BridgeDispatcher.BridgeException("INVALID_TEAM", "未知阵营: " + name);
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

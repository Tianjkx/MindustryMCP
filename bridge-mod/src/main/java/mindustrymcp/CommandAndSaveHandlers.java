package mindustrymcp;

import arc.files.Fi;
import arc.math.geom.Vec2;
import arc.struct.Seq;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.ai.UnitCommand;
import mindustry.ai.types.CommandAI;
import mindustry.core.GameState;
import mindustry.game.Schematic;
import mindustry.game.Schematics;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Building;
import mindustry.gen.Call;
import mindustry.gen.Groups;
import mindustry.gen.Unit;
import mindustry.io.SaveIO;
import mindustry.io.SaveMeta;
import mindustry.type.Sector;
import mindustry.type.ItemStack;
import mindustry.world.Build;
import mindustry.world.Tile;
import mindustry.world.blocks.storage.CoreBlock;
import mindustry.world.blocks.units.UnitBlock;
import mindustry.world.blocks.units.UnitFactory;

import java.util.Locale;

/**
 * Phase 4 蓝图、RTS 单位指挥、工厂集结点与存档/回档处理器。
 */
public final class CommandAndSaveHandlers {
    private CommandAndSaveHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("list_schematics", CommandAndSaveHandlers::listSchematics);
        dispatcher.register("place_schematic", params -> placeSchematic(dispatcher, params));
        dispatcher.register("command_units", CommandAndSaveHandlers::commandUnits);
        dispatcher.register("command_factory", CommandAndSaveHandlers::commandFactory);
        dispatcher.register("save_game", CommandAndSaveHandlers::saveGame);
        dispatcher.register("load_save", CommandAndSaveHandlers::loadSave);
        dispatcher.register("list_saves", params -> listSaves());
    }

    /** 将字符串命令名解析为 Mindustry v8 UnitCommand。 */
    public static UnitCommand resolveUnitCommand(String name) {
        String key = name == null ? "move" : name.trim().toLowerCase(Locale.ROOT);
        return switch (key) {
            case "move" -> UnitCommand.moveCommand;
            case "repair" -> UnitCommand.repairCommand;
            case "rebuild" -> UnitCommand.rebuildCommand;
            case "assist" -> UnitCommand.assistCommand;
            case "mine" -> UnitCommand.mineCommand;
            case "enterpayload", "enter-payload" -> UnitCommand.enterPayloadCommand;
            case "loadunits", "load-units" -> UnitCommand.loadUnitsCommand;
            case "loadblocks", "load-blocks" -> UnitCommand.loadBlocksCommand;
            case "unloadpayload", "unload-payload" -> UnitCommand.unloadPayloadCommand;
            case "looppayload", "loop-payload" -> UnitCommand.loopPayloadCommand;
            default -> throw new BridgeDispatcher.BridgeException(
                "INVALID_COMMAND",
                "未知单位指令: " + name + "（可选: move, repair, rebuild, assist, mine）"
            );
        };
    }

    private static Jval listSchematics(Jval params) {
        String query = JsonUtil.getString(params, "query", "").trim().toLowerCase(Locale.ROOT);
        Seq<Schematic> all = loadAllSchematics();
        Jval arr = JsonUtil.arr();
        for (Schematic s : all) {
            String name = s.name();
            if (!query.isEmpty() && !name.toLowerCase(Locale.ROOT).contains(query)) continue;
            Jval obj = JsonUtil.obj();
            obj.put("name", name);
            obj.put("width", s.width);
            obj.put("height", s.height);
            obj.put("tileCount", s.tiles == null ? 0 : s.tiles.size);
            Jval reqs = JsonUtil.arr();
            if (s.requirements() != null) {
                for (ItemStack st : s.requirements().toArray()) {
                    Jval r = JsonUtil.obj();
                    r.put("item", st.item.name);
                    r.put("amount", st.amount);
                    reqs.add(r);
                }
            }
            obj.put("requirements", reqs);
            arr.add(obj);
        }

        Jval res = JsonUtil.obj();
        res.put("count", arr.asArray().size);
        res.put("schematics", arr);
        return res;
    }

    /** 兼容无头服务端（Vars.schematics 可能为 null）与桌面客户端读取全部本地蓝图。 */
    private static Seq<Schematic> loadAllSchematics() {
        if (Vars.schematics != null) {
            return Vars.schematics.all();
        }
        Seq<Schematic> list = new Seq<>();
        Fi dir = Vars.schematicDirectory != null
            ? Vars.schematicDirectory
            : (Vars.dataDirectory != null ? Vars.dataDirectory.child("schematics") : null);
        if (dir != null && dir.exists()) {
            for (Fi f : dir.list()) {
                if (!"msch".equalsIgnoreCase(f.extension())) continue;
                try {
                    list.add(Schematics.read(f));
                } catch (Throwable ignored) {}
            }
        }
        return list;
    }

    private static Jval placeSchematic(BridgeDispatcher dispatcher, Jval params) {
        ensureInGame();
        String name = JsonUtil.getString(params, "name", "").trim();
        String base64 = JsonUtil.getString(params, "base64", "").trim();
        int originX = JsonUtil.getInt(params, "x", -1);
        int originY = JsonUtil.getInt(params, "y", -1);
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));

        Schematic schem;
        if (!base64.isEmpty()) {
            try {
                schem = Schematics.readBase64(base64);
            } catch (Throwable t) {
                throw new BridgeDispatcher.BridgeException("INVALID_SCHEMATIC", "解析 Base64 蓝图失败: " + t.getMessage());
            }
        } else if (!name.isEmpty()) {
            schem = findSchematic(name);
            if (schem == null) {
                throw new BridgeDispatcher.BridgeException("SCHEMATIC_NOT_FOUND", "未找到蓝图: " + name);
            }
        } else {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "请提供 name 或 base64 参数。");
        }

        boolean godMode = dispatcher.isGodMode();
        boolean remoteClient = ClientPlayerHandlers.shouldUsePlayerBuildQueue(godMode);
        Unit playerUnit = remoteClient && Vars.player != null ? Vars.player.unit() : null;
        if (remoteClient && (playerUnit == null || playerUnit.dead())) {
            throw new BridgeDispatcher.BridgeException("NO_PLAYER_UNIT", "当前玩家尚未附着存活机体。");
        }
        boolean consume = !remoteClient && !godMode && !Vars.state.rules.isInfiniteResources(team);
        CoreBlock.CoreBuild core = consume ? requireCore(team) : null;

        int placed = 0;
        int skipped = 0;
        String throttleErrorCode = null;
        long throttleRetryAfterMs = 0;
        Jval skippedArr = JsonUtil.arr();

        for (Schematic.Stile st : schem.tiles) {
            if (st.block == null) continue;
            int tx = originX + st.x;
            int ty = originY + st.y;
            Tile tile = Vars.world.tile(tx, ty);
            if (tile == null) {
                skipped++;
                continue;
            }
            if (!godMode && Vars.state.rules.isBanned(st.block)) {
                skipped++;
                continue;
            }
            if (!godMode && Vars.state.isCampaign() && !st.block.unlockedNow()) {
                skipped++;
                continue;
            }
            if (!Build.validPlace(st.block, team, tx, ty, st.rotation)) {
                skipped++;
                if (skippedArr.asArray().size < 20) {
                    Jval sObj = JsonUtil.obj();
                    sObj.put("block", st.block.name);
                    sObj.put("x", tx);
                    sObj.put("y", ty);
                    sObj.put("reason", "INVALID_PLACE");
                    skippedArr.add(sObj);
                }
                continue;
            }
            if (remoteClient) {
                ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
                if (!reservation.allowed()) {
                    throttleErrorCode = JsonUtil.getString(ActionThrottle.rejection(reservation), "errorCode", "THROTTLED");
                    throttleRetryAfterMs = reservation.retryAfterMs();
                    skipped++;
                    break;
                }
                playerUnit.addBuild(new mindustry.entities.units.BuildPlan(tx, ty, st.rotation, st.block, st.config));
                placed++;
                continue;
            }
            if (consume && !core.items.has(st.block.requirements)) {
                skipped++;
                if (skippedArr.asArray().size < 20) {
                    Jval sObj = JsonUtil.obj();
                    sObj.put("block", st.block.name);
                    sObj.put("x", tx);
                    sObj.put("y", ty);
                    sObj.put("reason", "INSUFFICIENT_RESOURCES");
                    skippedArr.add(sObj);
                }
                continue;
            }
            ActionThrottle.Reservation reservation = ActionThrottle.global().reserve();
            if (!reservation.allowed()) {
                throttleErrorCode = JsonUtil.getString(ActionThrottle.rejection(reservation), "errorCode", "THROTTLED");
                throttleRetryAfterMs = reservation.retryAfterMs();
                skipped++;
                break;
            }
            if (consume) {
                core.items.remove(st.block.requirements);
            }
            Call.constructFinish(tile, st.block, null, st.rotation, team, st.config);
            placed++;
        }
        if (remoteClient && placed > 0) {
            ClientPlayerHandlers.enableBuildAutopilot();
        }

        Jval res = JsonUtil.obj();
        res.put("name", schem.name());
        res.put("originX", originX);
        res.put("originY", originY);
        res.put("totalTiles", schem.tiles.size);
        res.put("placedCount", placed);
        res.put("skippedCount", skipped);
        res.put("skippedSample", skippedArr);
        if (throttleErrorCode != null) {
            res.put("errorCode", throttleErrorCode);
            res.put("errorMessage", "操作节流已停止本次 place_schematic，后续蓝图项未提交。");
            if ("THROTTLED".equals(throttleErrorCode)) res.put("retryAfterMs", throttleRetryAfterMs);
            res.put("executed", placed > 0);
            res.put("acceptedCount", placed);
            res.put("partial", placed > 0);
        }
        return res;
    }

    private static Jval commandUnits(Jval params) {
        ensureInGame();
        String cmdName = JsonUtil.getString(params, "command", "move").trim();
        UnitCommand cmdType = resolveUnitCommand(cmdName);
        String typeFilter = JsonUtil.getString(params, "unitType", "").trim().toLowerCase(Locale.ROOT);
        Team team = resolveTeam(JsonUtil.getString(params, "team", ""));

        boolean hasTarget = params.has("x") && params.has("y");
        Vec2 targetWorld = hasTarget
            ? new Vec2(
                JsonUtil.getInt(params, "x", 0) * Vars.tilesize + Vars.tilesize / 2f,
                JsonUtil.getInt(params, "y", 0) * Vars.tilesize + Vars.tilesize / 2f
            )
            : null;

        // 可选按 unitIds 精确指挥
        java.util.Set<Integer> idSet = null;
        if (params.has("unitIds") && params.get("unitIds").isArray()) {
            idSet = new java.util.HashSet<>();
            for (Jval v : params.get("unitIds").asArray()) {
                idSet.add(v.asInt());
            }
        }

        int commanded = 0;
        int skipped = 0;
        for (Unit u : Groups.unit) {
            if (u.team != team) continue;
            if (idSet != null && !idSet.contains(u.id)) continue;
            if (!typeFilter.isEmpty() && !u.type.name.toLowerCase(Locale.ROOT).contains(typeFilter)) continue;
            if (!u.isCommandable()) {
                skipped++;
                continue;
            }
            CommandAI ai = u.command();
            ai.command(cmdType);
            if (targetWorld != null) {
                ai.commandPosition(targetWorld);
            }
            commanded++;
        }

        Jval res = JsonUtil.obj();
        res.put("command", cmdName);
        res.put("team", team.name);
        res.put("commandedCount", commanded);
        res.put("skippedCount", skipped);
        if (hasTarget) {
            res.put("targetX", JsonUtil.getInt(params, "x", 0));
            res.put("targetY", JsonUtil.getInt(params, "y", 0));
        }
        return res;
    }

    private static Jval commandFactory(Jval params) {
        ensureInGame();
        int x = JsonUtil.getInt(params, "x", -1);
        int y = JsonUtil.getInt(params, "y", -1);
        int targetX = JsonUtil.getInt(params, "targetX", -1);
        int targetY = JsonUtil.getInt(params, "targetY", -1);

        Tile tile = Vars.world.tile(x, y);
        if (tile == null || tile.build == null) {
            throw new BridgeDispatcher.BridgeException("NO_BUILDING", "坐标 (" + x + ", " + y + ") 处没有建筑。");
        }
        Building b = tile.build;
        Vec2 rally = new Vec2(targetX * Vars.tilesize + Vars.tilesize / 2f, targetY * Vars.tilesize + Vars.tilesize / 2f);
        String appliedCommand = "";

        if (b instanceof UnitFactory.UnitFactoryBuild fb) {
            if (!fb.canSetCommand()) {
                throw new BridgeDispatcher.BridgeException("NOT_COMMANDABLE_FACTORY", "该工厂当前配方不支持设置集结点: " + b.block.name);
            }
            fb.onCommand(rally);
            if (params.has("command")) {
                fb.command = resolveUnitCommand(JsonUtil.getString(params, "command", "move"));
            }
            appliedCommand = fb.command == null ? "" : fb.command.name;
        } else if (b instanceof UnitBlock.UnitBuild ub) {
            ub.onCommand(rally);
        } else {
            throw new BridgeDispatcher.BridgeException("NOT_COMMANDABLE_FACTORY", "该建筑不支持设置单位集结点: " + b.block.name);
        }

        Jval res = JsonUtil.obj();
        res.put("updated", true);
        res.put("block", b.block.name);
        res.put("x", b.tileX());
        res.put("y", b.tileY());
        res.put("targetX", targetX);
        res.put("targetY", targetY);
        res.put("command", appliedCommand);
        return res;
    }

    private static Jval saveGame(Jval params) {
        ensureInGame();
        String slot = sanitizeSlot(JsonUtil.getString(params, "slot", "mcp-checkpoint"));
        Fi file = Vars.saveDirectory.child(slot + "." + Vars.saveExtension);
        SaveIO.save(file);

        Jval res = JsonUtil.obj();
        res.put("saved", true);
        res.put("slot", slot);
        res.put("path", file.absolutePath());
        res.put("sizeBytes", file.length());
        res.put("wave", Vars.state.wave);
        return res;
    }

    private static Jval loadSave(Jval params) {
        String slot = sanitizeSlot(JsonUtil.getString(params, "slot", ""));
        if (slot.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少存档槽位名 slot");
        }
        Fi file = Vars.saveDirectory.child(slot + "." + Vars.saveExtension);
        Fi backup = SaveIO.backupFileFor(file);
        SaveMeta primaryMeta = readSaveMetaExact(file);
        SaveMeta backupMeta = readSaveMetaExact(backup);
        if (primaryMeta == null && backupMeta == null) {
            throw new BridgeDispatcher.BridgeException("SAVE_NOT_FOUND", "未找到有效存档: " + slot);
        }

        boolean force = JsonUtil.getBool(params, "force", false);
        Sector currentSector = Vars.state.rules == null ? null : Vars.state.rules.sector;
        int currentWave = Vars.state.wave;
        SaveMeta selectedMeta = primaryMeta == null ? backupMeta : primaryMeta;
        String sourceFile = primaryMeta == null ? "backup" : "primary";
        assertNoSectorConflict(slot, selectedMeta, currentSector, currentWave, force);

        boolean fallbackUsed = "backup".equals(sourceFile);
        String fallbackReason = fallbackUsed ? "主存档元数据无效或不存在" : "";
        try {
            if (primaryMeta != null) {
                try {
                    loadExactSave(file);
                } catch (Throwable primaryError) {
                    if (backupMeta == null) {
                        throw new BridgeDispatcher.BridgeException("LOAD_SAVE_FAILED", "读档失败（主文件）: " + errorText(primaryError));
                    }
                    assertNoSectorConflict(slot, backupMeta, currentSector, currentWave, force);
                    try {
                        loadExactSave(backup);
                        sourceFile = "backup";
                        fallbackUsed = true;
                        fallbackReason = "主文件读取失败: " + errorText(primaryError);
                    } catch (BridgeDispatcher.BridgeException conflict) {
                        throw conflict;
                    } catch (Throwable backupError) {
                        throw new BridgeDispatcher.BridgeException("LOAD_SAVE_FAILED", "主文件读取失败: " + errorText(primaryError)
                            + "；备份读取失败: " + errorText(backupError));
                    }
                }
            } else {
                loadExactSave(backup);
            }

            // 只切换运行状态，避免 Logic.play() 覆盖读回的计时、统计与核心库存。
            Vars.state.set(GameState.State.playing);
            if (Vars.headless && Vars.net != null && !Vars.net.server()) {
                Vars.netServer.openServer();
            }
        } catch (BridgeDispatcher.BridgeException e) {
            throw e;
        } catch (Throwable t) {
            throw new BridgeDispatcher.BridgeException("LOAD_SAVE_FAILED", "读档失败: " + errorText(t));
        }

        Jval res = JsonUtil.obj();
        res.put("loaded", true);
        res.put("slot", slot);
        res.put("sourceFile", sourceFile);
        res.put("backupExists", backup.exists());
        res.put("backupValid", backupMeta != null);
        res.put("fallbackUsed", fallbackUsed);
        if (fallbackUsed) res.put("fallbackReason", fallbackReason);
        res.put("wave", Vars.state.wave);
        res.put("mapName", Vars.state.map == null ? "" : Vars.state.map.plainName());
        SaveMeta loadedMeta = "backup".equals(sourceFile) ? backupMeta : primaryMeta;
        String loadedSector = describeSector(sectorFor(loadedMeta));
        if (!loadedSector.isEmpty()) res.put("sector", loadedSector);
        return res;
    }

    private static Jval listSaves() {
        Jval arr = JsonUtil.arr();
        if (Vars.saveDirectory != null && Vars.saveDirectory.exists()) {
            for (Fi f : Vars.saveDirectory.list()) {
                if (!Vars.saveExtension.equalsIgnoreCase(f.extension())) continue;
                Fi primary = f;
                if (isBackupFile(f)) {
                    primary = primaryFileForBackup(f);
                    if (primary.exists()) continue;
                }
                Fi backup = SaveIO.backupFileFor(primary);
                SaveMeta primaryMeta = readSaveMetaExact(primary);
                SaveMeta backupMeta = readSaveMetaExact(backup);
                SaveMeta visibleMeta = primaryMeta == null ? backupMeta : primaryMeta;
                Jval row = JsonUtil.obj();
                row.put("slot", primary.nameWithoutExtension());
                row.put("sizeBytes", primary.exists() ? primary.length() : backup.length());
                row.put("valid", visibleMeta != null);
                row.put("sourceFile", primaryMeta != null ? "primary" : backupMeta != null ? "backup" : "unknown");
                row.put("backupExists", backup.exists());
                row.put("backupValid", backupMeta != null);
                row.put("lastModifiedMs", primary.exists() ? primary.lastModified() : backup.lastModified());
                if (visibleMeta != null) {
                    row.put("wave", visibleMeta.wave);
                    String sector = describeSector(sectorFor(visibleMeta));
                    if (!sector.isEmpty()) row.put("sector", sector);
                }
                arr.add(row);
            }
        }
        Jval res = JsonUtil.obj();
        res.put("count", arr.asArray().size);
        res.put("saves", arr);
        return res;
    }

    private static SaveMeta readSaveMetaExact(Fi file) {
        if (file == null || !file.exists()) return null;
        try {
            // 直接读取指定文件，避免 SaveIO.getMeta(Fi) 在内部静默改读备份。
            return SaveIO.getMeta(SaveIO.getStream(file));
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static void loadExactSave(Fi file) {
        // 使用 SaveIO 的流式加载入口，让调用方能准确识别主文件或备份文件。
        SaveIO.load(SaveIO.getStream(file), Vars.world.context);
    }

    private static Sector sectorFor(SaveMeta meta) {
        return meta == null || meta.rules == null ? null : meta.rules.sector;
    }

    private static void assertNoSectorConflict(String slot, SaveMeta meta, Sector currentSector, int currentWave, boolean force) {
        if (force || meta == null) return;
        Sector saveSector = sectorFor(meta);
        if (saveSector == null) return;

        boolean sameAsCurrent = sameSector(saveSector, currentSector);
        if (currentSector != null && !sameAsCurrent) {
            throw new BridgeDispatcher.BridgeException("SAVE_SECTOR_CONFLICT",
                "存档槽「" + slot + "」属于扇区「" + describeSector(saveSector) + "」（第 " + meta.wave + " 波），"
                    + "当前槽「" + currentSlot(currentSector) + "」正在进行扇区「" + describeSector(currentSector) + "」（第 " + currentWave
                    + " 波）；未显式传入 force=true，已阻止跨扇区覆盖。");
        }

        int recordedWave = saveSector.info == null ? 0 : saveSector.info.wave;
        int progressedWave = Math.max(recordedWave, sameAsCurrent ? currentWave : 0);
        boolean captured = (saveSector.info != null && saveSector.info.wasCaptured) || saveSector.isCaptured();
        if (progressedWave > meta.wave || captured) {
            String progress = captured ? "已占领" : "扇区进度已到第 " + progressedWave + " 波";
            throw new BridgeDispatcher.BridgeException("SAVE_SECTOR_CONFLICT",
                "存档槽「" + slot + "」属于扇区「" + describeSector(saveSector) + "」（存档第 " + meta.wave + " 波），"
                    + "当前进度槽「" + currentSlot(sameAsCurrent ? currentSector : saveSector) + "」的该扇区「" + describeSector(saveSector)
                    + "」" + progress + "（第 " + progressedWave + " 波）；未显式传入 force=true，已阻止回退。");
        }
    }

    private static boolean sameSector(Sector left, Sector right) {
        return left != null && right != null && left.planet == right.planet && left.id == right.id;
    }

    private static String currentSlot(Sector sector) {
        if (sector == null || sector.save == null || sector.save.file == null) return "当前运行态";
        return sector.save.file.nameWithoutExtension();
    }

    private static String describeSector(Sector sector) {
        if (sector == null) return "";
        String planet = sector.planet == null ? "未知星球" : sector.planet.localizedName;
        return planet + " / " + sector.name() + " (#" + sector.id + ")";
    }

    private static boolean isBackupFile(Fi file) {
        String suffix = "." + Vars.saveExtension;
        String name = file.name().toLowerCase(Locale.ROOT);
        String backupSuffix = (suffix + suffix).toLowerCase(Locale.ROOT);
        return name.endsWith(backupSuffix);
    }

    private static Fi primaryFileForBackup(Fi backup) {
        String suffix = "." + Vars.saveExtension;
        String name = backup.name();
        return backup.sibling(name.substring(0, name.length() - suffix.length()));
    }

    private static String errorText(Throwable error) {
        String message = error.getMessage();
        return message == null || message.isBlank() ? error.getClass().getSimpleName() : message;
    }

    private static Schematic findSchematic(String query) {
        String lower = query.toLowerCase(Locale.ROOT);
        Seq<Schematic> all = loadAllSchematics();
        for (Schematic s : all) {
            if (s.name().equalsIgnoreCase(query)) return s;
        }
        for (Schematic s : all) {
            if (s.name().toLowerCase(Locale.ROOT).contains(lower)) return s;
        }
        return null;
    }

    private static String sanitizeSlot(String raw) {
        if (raw == null) return "";
        return raw.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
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
}

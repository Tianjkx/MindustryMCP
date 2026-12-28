package mindustrymcp;

import arc.Core;
import arc.Events;
import arc.struct.Seq;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.core.GameState;
import mindustry.core.Version;
import mindustry.game.EventType;
import mindustry.game.Gamemode;
import mindustry.game.Rules;
import mindustry.game.SpawnGroup;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.gen.Groups;
import mindustry.gen.Player;
import mindustry.maps.Map;
import mindustry.mod.Mods;
import mindustry.type.Item;
import mindustry.type.SectorPreset;
import mindustry.world.blocks.storage.CoreBlock;
import mindustry.world.modules.ItemModule;

import java.lang.reflect.Method;
import java.util.Locale;

/**
 * Phase 1 基础状态、资源、地图加载与双模式控制处理器。
 * 保持仅直接引用 server-release.jar 与客户端共有的核心 API，客户端专属入口使用反射隔离。
 */
public final class GameStateHandlers {
    private GameStateHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.registerAsync("ping", params -> {
            Jval res = JsonUtil.obj();
            res.put("pong", true);
            res.put("version", Version.combined());
            res.put("number", Version.number);
            res.put("build", Version.build);
            res.put("headless", Vars.headless);
            res.put("godMode", dispatcher.isGodMode());
            res.put("methods", toStringArray(dispatcher.listMethods()));
            return res;
        });

        dispatcher.register("get_status", params -> buildStatus(dispatcher));
        dispatcher.register("get_game_state", params -> buildGameState(dispatcher));
        dispatcher.register("get_resources", GameStateHandlers::getResources);
        dispatcher.register("list_maps", GameStateHandlers::listMaps);
        dispatcher.register("load_map", GameStateHandlers::loadMap);
        dispatcher.register("list_sectors", GameStateHandlers::listSectors);
        dispatcher.register("play_sector", GameStateHandlers::playSector);
        dispatcher.register("set_paused", GameStateHandlers::setPaused);
        dispatcher.register("get_server_info", params -> buildServerInfo(dispatcher));

        dispatcher.register("set_god_mode", params -> {
            if (!params.has("enabled")) {
                throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少布尔参数 enabled");
            }
            boolean enabled = JsonUtil.getBool(params, "enabled", false);
            dispatcher.setGodMode(enabled);
            Jval res = JsonUtil.obj();
            res.put("godMode", dispatcher.isGodMode());
            res.put("modeLabel", enabled ? "god" : "realistic");
            return res;
        });

        // 调试/上帝模式示例原语，用于验证双模式门禁真正生效
        dispatcher.registerGod("god_skip_wave", params -> {
            ensureInGame();
            Vars.logic.skipWave();
            Jval res = JsonUtil.obj();
            res.put("wave", Vars.state.wave);
            res.put("waveTimeSeconds", round2(Vars.state.wavetime / 60f));
            return res;
        });
    }

    private static Jval buildStatus(BridgeDispatcher dispatcher) {
        GameState state = Vars.state;
        Jval res = JsonUtil.obj();
        res.put("state", state.getState().name());
        res.put("inGame", !state.isMenu());
        res.put("playing", state.isPlaying());
        res.put("paused", state.isPaused());
        res.put("gameOver", state.gameOver);
        res.put("headless", Vars.headless);
        res.put("godMode", dispatcher.isGodMode());
        res.put("modeLabel", dispatcher.isGodMode() ? "god" : "realistic");
        res.put("fps", Core.graphics == null ? 0 : Core.graphics.getFramesPerSecond());
        res.put("players", Groups.player.size());
        res.put("netServerActive", Vars.net != null && Vars.net.server());

        if (!state.isMenu()) {
            res.put("gamemode", state.rules.mode().name());
            res.put("planet", state.rules.planet == null ? "" : state.rules.planet.name);
            res.put("wave", state.wave);
            res.put("waveTimeSeconds", round2(state.wavetime / 60f));
            res.put("enemies", state.enemies);
            res.put("tick", round2((float) state.tick));
            res.put("mapName", state.map == null ? "" : state.map.plainName());
            res.put("mapWidth", Vars.world.width());
            res.put("mapHeight", Vars.world.height());
            res.put("defaultTeam", state.rules.defaultTeam.name);
            Teams.TeamData teamData = Vars.state.teams.get(state.rules.defaultTeam);
            if (teamData != null && teamData.hasCore()) {
                CoreBlock.CoreBuild core = teamData.core();
                Jval coreObj = JsonUtil.obj();
                coreObj.put("x", core.tileX());
                coreObj.put("y", core.tileY());
                coreObj.put("block", core.block.name);
                coreObj.put("health", round2(core.health));
                coreObj.put("maxHealth", round2(core.maxHealth));
                coreObj.put("coreCount", teamData.cores.size);
                res.put("primaryCore", coreObj);
            } else {
                res.put("primaryCore", Jval.NULL);
            }
        }
        return res;
    }

    private static Jval buildGameState(BridgeDispatcher dispatcher) {
        Jval res = buildStatus(dispatcher);
        GameState state = Vars.state;
        if (state.isMenu()) {
            return res;
        }

        Rules rules = state.rules;
        Jval rulesObj = JsonUtil.obj();
        rulesObj.put("mode", rules.mode().name());
        rulesObj.put("waves", rules.waves);
        rulesObj.put("waveTimer", rules.waveTimer);
        rulesObj.put("waveSpacingSeconds", round2(rules.waveSpacing / 60f));
        rulesObj.put("infiniteResources", rules.infiniteResources);
        rulesObj.put("attackMode", rules.attackMode);
        rulesObj.put("pvp", rules.pvp);
        rulesObj.put("coreDestroyClear", rules.coreDestroyClear);
        rulesObj.put("defaultTeam", rules.defaultTeam.name);
        rulesObj.put("waveTeam", rules.waveTeam.name);
        rulesObj.put("dropZoneRadiusTiles", round2(rules.dropZoneRadius / Vars.tilesize));
        rulesObj.put("planet", rules.planet == null ? "" : rules.planet.name);
        rulesObj.put("limitMapArea", rules.limitMapArea);
        if (rules.limitMapArea) {
            Jval lim = JsonUtil.obj();
            lim.put("x", rules.limitX);
            lim.put("y", rules.limitY);
            lim.put("width", rules.limitWidth);
            lim.put("height", rules.limitHeight);
            rulesObj.put("limitBounds", lim);
        }
        res.put("rules", rulesObj);

        Jval teamsArr = JsonUtil.arr();
        for (Teams.TeamData data : state.teams.getActive()) {
            Jval tObj = JsonUtil.obj();
            tObj.put("team", data.team.name);
            tObj.put("teamId", data.team.id);
            tObj.put("coreCount", data.cores.size);
            tObj.put("buildingCount", data.buildings.size);
            tObj.put("unitCount", data.units.size);

            Jval coresArr = JsonUtil.arr();
            for (CoreBlock.CoreBuild c : data.cores) {
                Jval cObj = JsonUtil.obj();
                cObj.put("x", c.tileX());
                cObj.put("y", c.tileY());
                cObj.put("block", c.block.name);
                cObj.put("health", round2(c.health));
                cObj.put("maxHealth", round2(c.maxHealth));
                cObj.put("storageCapacity", c.storageCapacity);
                coresArr.add(cObj);
            }
            tObj.put("cores", coresArr);
            teamsArr.add(tObj);
        }
        res.put("teams", teamsArr);

        // 汇总当前及接下来 3 波的刷怪预告，辅助 Serpulo 塔防决策
        Jval upcoming = JsonUtil.arr();
        if (rules.spawns != null && rules.spawns.size > 0) {
            int current = Math.max(1, state.wave);
            for (int w = current; w <= current + 3; w++) {
                Jval waveObj = JsonUtil.obj();
                waveObj.put("wave", w);
                Jval groups = JsonUtil.arr();
                for (SpawnGroup g : rules.spawns) {
                    if (g.type == null) continue;
                    int spawned = g.getSpawned(w - 1);
                    if (spawned > 0) {
                        Jval gObj = JsonUtil.obj();
                        gObj.put("unit", g.type.name);
                        gObj.put("count", spawned);
                        gObj.put("flying", g.type.flying);
                        groups.add(gObj);
                    }
                }
                waveObj.put("groups", groups);
                upcoming.add(waveObj);
            }
        }
        res.put("upcomingWaves", upcoming);
        return res;
    }

    private static Jval getResources(Jval params) {
        ensureInGame();
        String teamName = JsonUtil.getString(params, "team", "");
        Team team = resolveTeam(teamName);
        Teams.TeamData teamData = Vars.state.teams.get(team);

        Jval res = JsonUtil.obj();
        res.put("team", team.name);
        res.put("infiniteResources", Vars.state.rules.isInfiniteResources(team));

        if (teamData == null || !teamData.hasCore()) {
            res.put("hasCore", false);
            res.put("storageCapacity", 0);
            res.put("totalItems", 0);
            res.put("items", JsonUtil.obj());
            return res;
        }

        CoreBlock.CoreBuild core = teamData.core();
        ItemModule items = core.items;
        int capacity = core.storageCapacity;

        res.put("hasCore", true);
        res.put("coreCount", teamData.cores.size);
        res.put("storageCapacity", capacity);
        res.put("totalItems", items.total());

        Jval itemsObj = JsonUtil.obj();
        Jval nonZero = JsonUtil.arr();
        for (Item item : Vars.content.items()) {
            int count = items.get(item);
            itemsObj.put(item.name, count);
            if (count > 0) {
                Jval row = JsonUtil.obj();
                row.put("item", item.name);
                row.put("amount", count);
                if (capacity > 0) {
                    row.put("ratio", round2((float) count / capacity));
                }
                nonZero.add(row);
            }
        }
        res.put("items", itemsObj);
        res.put("nonZeroItems", nonZero);
        return res;
    }

    private static Jval listMaps(Jval params) {
        String filter = JsonUtil.getString(params, "filter", "all").toLowerCase(Locale.ROOT);
        Seq<Map> maps = switch (filter) {
            case "default" -> Vars.maps.defaultMaps();
            case "custom" -> Vars.maps.customMaps();
            default -> Vars.maps.all();
        };

        Jval arr = JsonUtil.arr();
        for (Map m : maps) {
            Jval obj = JsonUtil.obj();
            obj.put("name", m.plainName());
            obj.put("internalName", m.file == null ? m.plainName() : m.file.nameWithoutExtension());
            obj.put("author", m.plainAuthor());
            obj.put("description", m.plainDescription());
            obj.put("width", m.width);
            obj.put("height", m.height);
            obj.put("custom", m.custom);
            // v160.9 无头服务端默认内置地图可能未预解析 spawns/teams（为 0/空），补充原始计数便于判断
            int spawnCount = m.spawns;
            int teamCount = m.teams == null ? 0 : m.teams.size;
            boolean metaParsed = spawnCount > 0 || teamCount > 0;
            obj.put("spawns", spawnCount);
            obj.put("teamCount", teamCount);
            obj.put("supportsSurvival", metaParsed ? Gamemode.survival.valid(m) : !m.custom);
            obj.put("supportsAttack", metaParsed ? Gamemode.attack.valid(m) : false);
            obj.put("supportsSandbox", true);
            obj.put("metadataParsed", metaParsed);
            obj.put("mod", m.mod == null ? "" : m.mod.name);
            arr.add(obj);
        }

        Jval res = JsonUtil.obj();
        res.put("filter", filter);
        res.put("count", maps.size);
        res.put("maps", arr);
        return res;
    }

    private static Jval loadMap(Jval params) {
        String mapName = JsonUtil.getString(params, "mapName", "").trim();
        if (mapName.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少参数 mapName");
        }
        String modeName = JsonUtil.getString(params, "mode", "survival").toLowerCase(Locale.ROOT);
        Gamemode mode = parseGamemode(modeName);

        Map target = findMap(mapName);
        if (target == null) {
            throw new BridgeDispatcher.BridgeException("MAP_NOT_FOUND", "未找到地图: " + mapName);
        }

        if (Vars.headless) {
            // 如果当前已在托管，先安全复位状态再加载新地图
            if (Vars.net != null && Vars.net.server()) {
                Vars.logic.reset();
            }
            Rules rules = target.applyRules(mode);
            Vars.world.loadMap(target, rules);
            Vars.state.rules = rules;
            Events.fire(new EventType.RulesLoadEvent(Vars.state.rules));
            Vars.logic.play();
            if (Vars.net != null && !Vars.net.server()) {
                Vars.netServer.openServer();
            }
        } else {
            // 客户端模式使用反射调用 Control.playMap(Map, Rules)，避免 Bridge 直接引用客户端类
            invokeClientPlayMap(target, target.applyRules(mode));
        }

        Jval res = JsonUtil.obj();
        res.put("loaded", true);
        res.put("mapName", target.plainName());
        res.put("mode", mode.name());
        res.put("width", target.width);
        res.put("height", target.height);
        res.put("headless", Vars.headless);
        res.put("netServerActive", Vars.net != null && Vars.net.server());
        return res;
    }

    private static Jval listSectors(Jval params) {
        String planetFilter = JsonUtil.getString(params, "planet", "").trim().toLowerCase(Locale.ROOT);
        Jval arr = JsonUtil.arr();
        for (SectorPreset sp : Vars.content.sectors()) {
            String planetName = (sp.sector != null && sp.sector.planet != null) ? sp.sector.planet.name : "";
            if (!planetFilter.isEmpty() && !planetName.equalsIgnoreCase(planetFilter)) continue;
            Jval obj = JsonUtil.obj();
            obj.put("name", sp.name);
            obj.put("planet", planetName);
            obj.put("difficulty", round2(sp.difficulty));
            obj.put("captureWave", sp.captureWave);
            if (sp.sector != null) {
                obj.put("sectorId", sp.sector.id);
                obj.put("hasSave", sp.sector.hasSave());
                obj.put("isCaptured", sp.sector.isCaptured());
                obj.put("isAttacked", sp.sector.isAttacked());
            }
            arr.add(obj);
        }
        Jval res = JsonUtil.obj();
        res.put("count", arr.asArray().size);
        res.put("sectors", arr);
        return res;
    }

    private static Jval playSector(Jval params) {
        if (Vars.headless) {
            throw new BridgeDispatcher.BridgeException("CLIENT_ONLY", "play_sector 仅在可视化客户端模式下可用。");
        }
        String query = JsonUtil.getString(params, "name", "groundZero").trim();
        String normQuery = query.toLowerCase(Locale.ROOT).replace("-", "").replace("_", "").replace(" ", "");

        SectorPreset target = null;
        for (SectorPreset sp : Vars.content.sectors()) {
            String normName = sp.name.toLowerCase(Locale.ROOT).replace("-", "").replace("_", "").replace(" ", "");
            if (normName.equals(normQuery)) {
                target = sp;
                break;
            }
        }
        if (target == null) {
            for (SectorPreset sp : Vars.content.sectors()) {
                String normName = sp.name.toLowerCase(Locale.ROOT).replace("-", "").replace("_", "").replace(" ", "");
                if (normName.contains(normQuery)) {
                    target = sp;
                    break;
                }
            }
        }
        if (target == null || target.sector == null) {
            throw new BridgeDispatcher.BridgeException("SECTOR_NOT_FOUND", "未找到战役扇区: " + query);
        }

        // 若需要重新开档，可传 resetSave=true
        if (JsonUtil.getBool(params, "resetSave", false) && target.sector.save != null) {
            try {
                target.sector.save.delete();
                target.sector.save = null;
            } catch (Throwable ignored) {}
        }

        try {
            Object control = Vars.control;
            Method playSectorMethod = control.getClass().getMethod("playSector", mindustry.type.Sector.class);
            playSectorMethod.invoke(control, target.sector);
        } catch (Throwable t) {
            throw new BridgeDispatcher.BridgeException("PLAY_SECTOR_FAILED", "启动战役扇区失败: " + t.getMessage());
        }

        Jval res = JsonUtil.obj();
        res.put("loading", true);
        res.put("name", target.name);
        res.put("sectorId", target.sector.id);
        res.put("planet", target.sector.planet == null ? "" : target.sector.planet.name);
        res.put("captureWave", target.captureWave);
        return res;
    }

    private static Jval setPaused(Jval params) {
        ensureInGame();
        if (!params.has("paused")) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少布尔参数 paused");
        }
        boolean paused = JsonUtil.getBool(params, "paused", false);
        Vars.state.set(paused ? GameState.State.paused : GameState.State.playing);
        Jval res = JsonUtil.obj();
        res.put("paused", Vars.state.isPaused());
        res.put("state", Vars.state.getState().name());
        return res;
    }

    private static Jval buildServerInfo(BridgeDispatcher dispatcher) {
        Jval res = JsonUtil.obj();
        res.put("headless", Vars.headless);
        res.put("godMode", dispatcher.isGodMode());
        res.put("version", Version.combined());
        res.put("dataDir", Vars.dataDirectory == null ? "" : Vars.dataDirectory.absolutePath());
        res.put("modDir", Vars.modDirectory == null ? "" : Vars.modDirectory.absolutePath());
        res.put("gamePort", Core.settings.getInt("port", Vars.port));
        res.put("netServerActive", Vars.net != null && Vars.net.server());

        Jval players = JsonUtil.arr();
        for (Player p : Groups.player) {
            Jval pObj = JsonUtil.obj();
            pObj.put("id", p.id);
            pObj.put("name", p.plainName());
            pObj.put("team", p.team().name);
            pObj.put("admin", p.admin);
            pObj.put("x", round2(p.x / Vars.tilesize));
            pObj.put("y", round2(p.y / Vars.tilesize));
            players.add(pObj);
        }
        res.put("players", players);

        Jval modsArr = JsonUtil.arr();
        for (Mods.LoadedMod m : Vars.mods.list()) {
            Jval mObj = JsonUtil.obj();
            mObj.put("name", m.name);
            mObj.put("displayName", m.meta.displayName);
            mObj.put("version", m.meta.version);
            mObj.put("enabled", m.enabled());
            mObj.put("hidden", m.meta.hidden);
            modsArr.add(mObj);
        }
        res.put("mods", modsArr);
        return res;
    }

    private static void invokeClientPlayMap(Map map, Rules rules) {
        try {
            Object control = Vars.control;
            Method playMap = control.getClass().getMethod("playMap", Map.class, Rules.class);
            playMap.invoke(control, map, rules);
        } catch (Throwable t) {
            throw new BridgeDispatcher.BridgeException("CLIENT_PLAY_MAP_FAILED", "客户端加载地图失败: " + t.getMessage());
        }
    }

    private static void ensureInGame() {
        if (Vars.state.isMenu()) {
            throw new BridgeDispatcher.BridgeException("NOT_IN_GAME", "当前未处于对局中，请先调用 load_map 加载地图。");
        }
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

    private static Gamemode parseGamemode(String name) {
        try {
            return Gamemode.valueOf(name);
        } catch (IllegalArgumentException e) {
            throw new BridgeDispatcher.BridgeException(
                "INVALID_MODE",
                "不支持的游戏模式: " + name + "（可选: survival, attack, sandbox, pvp, editor）"
            );
        }
    }

    private static Map findMap(String query) {
        String lower = query.toLowerCase(Locale.ROOT);
        // 优先精确匹配显示名或文件名
        for (Map m : Vars.maps.all()) {
            if (m.plainName().equalsIgnoreCase(query)
                || (m.file != null && m.file.nameWithoutExtension().equalsIgnoreCase(query))) {
                return m;
            }
        }
        // 回退模糊包含匹配
        for (Map m : Vars.maps.all()) {
            if (m.plainName().toLowerCase(Locale.ROOT).contains(lower)
                || (m.file != null && m.file.nameWithoutExtension().toLowerCase(Locale.ROOT).contains(lower))) {
                return m;
            }
        }
        return null;
    }

    private static Jval toStringArray(Iterable<String> values) {
        Jval arr = JsonUtil.arr();
        for (String v : values) {
            arr.add(v);
        }
        return arr;
    }

    private static float round2(float v) {
        return Math.round(v * 100f) / 100f;
    }
}

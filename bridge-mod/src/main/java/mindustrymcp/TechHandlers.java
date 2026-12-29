package mindustrymcp;

import arc.Core;
import arc.Events;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.TechTree;
import mindustry.ctype.UnlockableContent;
import mindustry.game.EventType;
import mindustry.game.Objectives;
import mindustry.game.Team;
import mindustry.game.Teams;
import mindustry.type.ItemStack;
import mindustry.world.blocks.storage.CoreBlock;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Locale;

/**
 * 战役科技树查询、拟真研究解锁与客户端教学提示控制处理器。
 */
public final class TechHandlers {
    private TechHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("get_tech_tree", TechHandlers::getTechTree);
        dispatcher.register("research_tech", params -> researchTech(dispatcher, params));
        dispatcher.register("dismiss_hints", params -> dismissHints());
    }

    private static Jval getTechTree(Jval params) {
        String planetFilter = JsonUtil.getString(params, "planet", "").trim().toLowerCase(Locale.ROOT);
        if (planetFilter.isEmpty() && !Vars.state.isMenu() && Vars.state.rules.planet != null) {
            planetFilter = Vars.state.rules.planet.name.toLowerCase(Locale.ROOT);
        }
        String statusFilter = JsonUtil.getString(params, "status", "all").trim().toLowerCase(Locale.ROOT);
        String query = JsonUtil.getString(params, "query", "").trim().toLowerCase(Locale.ROOT);
        int limit = Math.max(1, Math.min(200, JsonUtil.getInt(params, "limit", 60)));

        CoreBlock.CoreBuild core = getDefaultCoreOrNull();
        Jval arr = JsonUtil.arr();
        int total = 0;

        for (TechTree.TechNode node : TechTree.all) {
            if (node == null || node.content == null) continue;
            String nodePlanet = node.planet == null ? "" : node.planet.name.toLowerCase(Locale.ROOT);
            if (!planetFilter.isEmpty() && !nodePlanet.isEmpty() && !nodePlanet.equals(planetFilter)) continue;

            String name = node.content.name;
            if (!query.isEmpty() && !name.toLowerCase(Locale.ROOT).contains(query)) continue;

            boolean unlocked = node.content.unlocked();
            boolean parentUnlocked = node.parent == null || node.parent.content == null || node.parent.content.unlocked();
            boolean objectivesDone = areObjectivesComplete(node);
            boolean available = !unlocked && parentUnlocked && objectivesDone;

            if ("unlocked".equals(statusFilter) && !unlocked) continue;
            if ("available".equals(statusFilter) && !available) continue;
            if ("locked".equals(statusFilter) && unlocked) continue;

            total++;
            if (arr.asArray().size < limit) {
                arr.add(serializeNode(node, unlocked, parentUnlocked, objectivesDone, core));
            }
        }

        Jval res = JsonUtil.obj();
        res.put("planet", planetFilter);
        res.put("statusFilter", statusFilter);
        res.put("totalCount", total);
        res.put("returnedCount", arr.asArray().size);
        res.put("truncated", total > arr.asArray().size);
        res.put("nodes", arr);
        return res;
    }

    private static Jval researchTech(BridgeDispatcher dispatcher, Jval params) {
        String query = JsonUtil.getString(params, "name", "").trim();
        if (query.isEmpty()) {
            throw new BridgeDispatcher.BridgeException("INVALID_PARAMS", "缺少参数 name");
        }

        TechTree.TechNode node = findNode(query);
        if (node == null || node.content == null) {
            throw new BridgeDispatcher.BridgeException("TECH_NOT_FOUND", "未找到科技树节点: " + query);
        }

        if (node.content.unlocked()) {
            Jval already = JsonUtil.obj();
            already.put("unlocked", true);
            already.put("alreadyUnlocked", true);
            already.put("name", node.content.name);
            return already;
        }

        boolean godMode = dispatcher.isGodMode();
        if (!godMode) {
            if (node.parent != null && node.parent.content != null && !node.parent.content.unlocked()) {
                throw new BridgeDispatcher.BridgeException(
                    "PARENT_LOCKED",
                    "前置科技 '" + node.parent.content.name + "' 尚未解锁，无法研究 '" + node.content.name + "'。"
                );
            }
            if (!areObjectivesComplete(node)) {
                throw new BridgeDispatcher.BridgeException(
                    "OBJECTIVES_INCOMPLETE",
                    "科技 '" + node.content.name + "' 的前置条件尚未完成。"
                );
            }

            CoreBlock.CoreBuild core = getDefaultCoreOrNull();
            if (core == null) {
                throw new BridgeDispatcher.BridgeException("NO_CORE", "当前无核心库存，无法消耗研究资源。");
            }

            // 计算剩余需支付的研究材料
            ensureFinishedRequirements(node);
            Jval missing = JsonUtil.arr();
            boolean affordable = true;
            for (int i = 0; i < node.requirements.length; i++) {
                ItemStack req = node.requirements[i];
                int paid = i < node.finishedRequirements.length ? node.finishedRequirements[i].amount : 0;
                int remain = Math.max(0, req.amount - paid);
                if (remain > 0) {
                    int have = core.items.get(req.item);
                    if (have < remain) {
                        affordable = false;
                        Jval m = JsonUtil.obj();
                        m.put("item", req.item.name);
                        m.put("required", remain);
                        m.put("have", have);
                        m.put("missing", remain - have);
                        missing.add(m);
                    }
                }
            }
            if (!affordable) {
                Jval deny = JsonUtil.obj();
                deny.put("unlocked", false);
                deny.put("name", node.content.name);
                deny.put("reason", "INSUFFICIENT_RESOURCES");
                deny.put("missingItems", missing);
                return deny;
            }

            // 扣除研究材料并记录 finishedRequirements
            for (int i = 0; i < node.requirements.length; i++) {
                ItemStack req = node.requirements[i];
                int paid = i < node.finishedRequirements.length ? node.finishedRequirements[i].amount : 0;
                int remain = Math.max(0, req.amount - paid);
                if (remain > 0) {
                    core.items.remove(req.item, remain);
                    node.finishedRequirements[i].amount = req.amount;
                }
            }
            node.save();
        }

        // 解锁并触发原生事件（刷新右下角建造栏 HUD 与游戏存档）
        node.content.unlock();
        try {
            Events.fire(new EventType.ResearchEvent(node.content));
        } catch (Throwable ignored) {}

        Jval res = JsonUtil.obj();
        res.put("unlocked", true);
        res.put("alreadyUnlocked", false);
        res.put("name", node.content.name);
        res.put("godMode", godMode);
        res.put("contentType", node.content.getContentType().name());
        return res;
    }

    private static Jval dismissHints() {
        if (Vars.headless || Vars.ui == null) {
            throw new BridgeDispatcher.BridgeException("CLIENT_ONLY", "dismiss_hints 仅在可视化客户端模式下可用。");
        }
        int cleared = 0;
        try {
            Field hintsField = Vars.ui.getClass().getField("hints");
            Object hintsFrag = hintsField.get(Vars.ui);
            if (hintsFrag != null) {
                Field listField = hintsFrag.getClass().getField("hints");
                Object listObj = listField.get(hintsFrag);
                if (listObj instanceof arc.struct.Seq<?> seq) {
                    cleared = seq.size;
                    seq.clear();
                }
                Method hideMethod = hintsFrag.getClass().getDeclaredMethod("hide");
                hideMethod.setAccessible(true);
                hideMethod.invoke(hintsFrag);
            }
        } catch (Throwable t) {
            throw new BridgeDispatcher.BridgeException("DISMISS_HINTS_FAILED", "关闭教学提示失败: " + t.getMessage());
        }
        Jval res = JsonUtil.obj();
        res.put("dismissed", true);
        res.put("clearedCount", cleared);
        return res;
    }

    private static Jval serializeNode(
        TechTree.TechNode node,
        boolean unlocked,
        boolean parentUnlocked,
        boolean objectivesDone,
        CoreBlock.CoreBuild core
    ) {
        UnlockableContent content = node.content;
        Jval obj = JsonUtil.obj();
        obj.put("name", content.name);
        obj.put("contentType", content.getContentType().name());
        obj.put("parent", (node.parent == null || node.parent.content == null) ? "" : node.parent.content.name);
        obj.put("unlocked", unlocked);
        obj.put("parentUnlocked", parentUnlocked);
        obj.put("objectivesComplete", objectivesDone);
        boolean canResearch = !unlocked && parentUnlocked && objectivesDone;
        obj.put("canResearch", canResearch);

        Jval remArr = JsonUtil.arr();
        boolean affordable = true;
        if (node.requirements != null) {
            ensureFinishedRequirements(node);
            for (int i = 0; i < node.requirements.length; i++) {
                ItemStack req = node.requirements[i];
                int paid = i < node.finishedRequirements.length ? node.finishedRequirements[i].amount : 0;
                int remain = Math.max(0, req.amount - paid);
                if (remain > 0) {
                    Jval r = JsonUtil.obj();
                    r.put("item", req.item.name);
                    r.put("amount", remain);
                    remArr.add(r);
                    if (core == null || core.items.get(req.item) < remain) {
                        affordable = false;
                    }
                }
            }
        }
        obj.put("remainingRequirements", remArr);
        obj.put("affordable", unlocked || affordable);

        Jval objArr = JsonUtil.arr();
        if (node.objectives != null) {
            for (Objectives.Objective o : node.objectives) {
                Jval oo = JsonUtil.obj();
                oo.put("complete", o.complete());
                oo.put("description", formatObjectiveDescription(o));
                objArr.add(oo);
            }
        }
        if (objArr.asArray().size > 0) {
            obj.put("objectives", objArr);
        }
        return obj;
    }

    private static String formatObjectiveDescription(Objectives.Objective objective) {
        if (objective == null) {
            return "未知目标（未翻译）";
        }

        String display = null;
        if (Core.bundle != null) {
            try {
                display = objective.display();
            } catch (RuntimeException ignored) {
                // 无头 bundle 尚未完成初始化时，继续尝试读取目标对象字段。
            }
        }
        if (display != null && !display.isBlank() && !display.contains("???")) {
            return display;
        }

        if (objective instanceof Objectives.Research research
            && research.content != null
            && research.content.name != null
            && !research.content.name.isBlank()) {
            return "研究 " + research.content.name;
        }
        if (objective instanceof Objectives.Produce produce
            && produce.content != null
            && produce.content.name != null
            && !produce.content.name.isBlank()) {
            return "生产 " + produce.content.name;
        }
        if (objective instanceof Objectives.SectorComplete sectorComplete
            && sectorComplete.preset != null
            && sectorComplete.preset.name != null
            && !sectorComplete.preset.name.isBlank()) {
            return "占领区块 " + sectorComplete.preset.name;
        }
        if (objective instanceof Objectives.OnSector onSector
            && onSector.preset != null
            && onSector.preset.name != null
            && !onSector.preset.name.isBlank()) {
            return "在区块 " + onSector.preset.name + " 建立基地";
        }
        if (objective instanceof Objectives.OnPlanet onPlanet
            && onPlanet.planet != null
            && onPlanet.planet.name != null
            && !onPlanet.planet.name.isBlank()) {
            return "在星球 " + onPlanet.planet.name + " 建立基地";
        }

        String original = display;
        if (original == null || original.isBlank()) {
            try {
                original = String.valueOf(objective);
            } catch (RuntimeException ignored) {
                original = objective.getClass().getName();
            }
        }
        if (original == null || original.isBlank()) original = objective.getClass().getName();
        return original + "（未翻译）";
    }

    private static TechTree.TechNode findNode(String query) {
        String norm = query.toLowerCase(Locale.ROOT).replace("_", "").replace("-", "").replace(" ", "");
        for (TechTree.TechNode n : TechTree.all) {
            if (n != null && n.content != null && n.content.name.equalsIgnoreCase(query)) {
                return n;
            }
        }
        for (TechTree.TechNode n : TechTree.all) {
            if (n == null || n.content == null) continue;
            String nn = n.content.name.toLowerCase(Locale.ROOT).replace("_", "").replace("-", "").replace(" ", "");
            if (nn.equals(norm)) return n;
        }
        for (TechTree.TechNode n : TechTree.all) {
            if (n == null || n.content == null) continue;
            String nn = n.content.name.toLowerCase(Locale.ROOT).replace("_", "").replace("-", "").replace(" ", "");
            if (nn.contains(norm)) return n;
        }
        return null;
    }

    private static void ensureFinishedRequirements(TechTree.TechNode node) {
        if (node.requirements == null) {
            node.requirements = new ItemStack[0];
        }
        if (node.finishedRequirements == null || node.finishedRequirements.length != node.requirements.length) {
            ItemStack[] fixed = new ItemStack[node.requirements.length];
            for (int i = 0; i < node.requirements.length; i++) {
                int old = (node.finishedRequirements != null && i < node.finishedRequirements.length)
                    ? node.finishedRequirements[i].amount
                    : 0;
                fixed[i] = new ItemStack(node.requirements[i].item, old);
            }
            node.finishedRequirements = fixed;
        }
    }

    private static boolean areObjectivesComplete(TechTree.TechNode node) {
        if (node.objectives == null) return true;
        for (Objectives.Objective o : node.objectives) {
            if (!o.complete()) return false;
        }
        return true;
    }

    private static CoreBlock.CoreBuild getDefaultCoreOrNull() {
        if (Vars.state.isMenu()) return null;
        Team team = Vars.state.rules.defaultTeam;
        Teams.TeamData td = Vars.state.teams.get(team);
        return (td != null && td.hasCore()) ? td.core() : null;
    }
}

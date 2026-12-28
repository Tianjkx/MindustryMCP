package mindustrymcp;

import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.type.Category;
import mindustry.type.Item;
import mindustry.type.ItemStack;
import mindustry.type.Liquid;
import mindustry.type.LiquidStack;
import mindustry.type.UnitType;
import mindustry.world.Block;
import mindustry.world.blocks.defense.turrets.BaseTurret;
import mindustry.world.blocks.defense.turrets.ItemTurret;
import mindustry.world.blocks.defense.turrets.ReloadTurret;
import mindustry.world.blocks.defense.turrets.Turret;
import mindustry.world.blocks.distribution.Conveyor;
import mindustry.world.blocks.power.PowerGenerator;
import mindustry.world.blocks.production.Drill;
import mindustry.world.blocks.production.GenericCrafter;
import mindustry.world.consumers.Consume;
import mindustry.world.consumers.ConsumeItems;
import mindustry.world.consumers.ConsumeLiquid;

import java.util.Locale;

/**
 * Phase 2 内容百科处理器：
 * 为 AI 提供精确的方块配方、尺寸、耗电/产能、钻头采集速率、炮台射程与弹药、单位属性与物品属性。
 */
public final class ContentHandlers {
    private ContentHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("get_content_info", ContentHandlers::getContentInfo);
    }

    private static Jval getContentInfo(Jval params) {
        String kind = JsonUtil.getString(params, "kind", "block").trim().toLowerCase(Locale.ROOT);
        String name = JsonUtil.getString(params, "name", "").trim().toLowerCase(Locale.ROOT);
        String categoryFilter = JsonUtil.getString(params, "category", "").trim().toLowerCase(Locale.ROOT);
        boolean includeAll = JsonUtil.getBool(params, "includeAll", false);
        int limit = Math.max(1, Math.min(200, JsonUtil.getInt(params, "limit", 60)));

        return switch (kind) {
            case "block", "blocks" -> queryBlocks(name, categoryFilter, includeAll, limit);
            case "unit", "units" -> queryUnits(name, limit);
            case "item", "items" -> queryItems(name, limit);
            case "liquid", "liquids" -> queryLiquids(name, limit);
            default -> throw new BridgeDispatcher.BridgeException(
                "INVALID_PARAMS",
                "不支持的 kind: " + kind + "（可选: block, unit, item, liquid）"
            );
        };
    }

    private static Jval queryBlocks(String name, String categoryFilter, boolean includeAll, int limit) {
        Jval arr = JsonUtil.arr();
        boolean inGame = !Vars.state.isMenu();
        int total = 0;

        for (Block b : Vars.content.blocks()) {
            // 在 Mindustry 中 synthetic() 表示动态/可破坏的功能方块（炮台、钻头、墙等），而非地形地板
            if (!b.synthetic()) continue;
            if (!includeAll && !b.isPlaceable()) continue;
            if (!includeAll && inGame && (Vars.state.rules.isBanned(b) || !Vars.state.rules.hasEnv(b.envEnabled))) {
                continue;
            }
            if (!categoryFilter.isEmpty() && !b.category.name().equalsIgnoreCase(categoryFilter)) continue;
            if (!name.isEmpty()
                && !b.name.toLowerCase(Locale.ROOT).equals(name)
                && !b.name.toLowerCase(Locale.ROOT).contains(name)) {
                continue;
            }
            // 若要求精确匹配且命中，直接返回单条
            total++;
            if (arr.asArray().size < limit) {
                arr.add(serializeBlock(b, inGame));
            }
        }

        Jval res = JsonUtil.obj();
        res.put("kind", "block");
        res.put("totalCount", total);
        res.put("returnedCount", arr.asArray().size);
        res.put("truncated", total > arr.asArray().size);
        res.put("entries", arr);
        return res;
    }

    private static Jval serializeBlock(Block b, boolean inGame) {
        Jval obj = JsonUtil.obj();
        obj.put("name", b.name);
        obj.put("category", b.category.name());
        obj.put("size", b.size);
        obj.put("health", b.health);
        obj.put("solid", b.solid);
        obj.put("hasItems", b.hasItems);
        obj.put("hasLiquids", b.hasLiquids);
        obj.put("hasPower", b.hasPower);
        if (b.hasItems) obj.put("itemCapacity", b.itemCapacity);
        if (b.hasLiquids) obj.put("liquidCapacity", round2(b.liquidCapacity));
        if (inGame) obj.put("banned", Vars.state.rules.isBanned(b));

        // 建造配方
        obj.put("requirements", serializeItemStacks(b.requirements));

        // 电力消耗（每秒）
        if (b.consPower != null) {
            if (b.consPower.buffered) {
                obj.put("powerBufferCapacity", round2(b.consPower.capacity));
            } else {
                obj.put("powerConsumePerSec", round2(b.consPower.usage * 60f));
            }
        }

        // 消费者输入摘要
        Jval inputItems = JsonUtil.arr();
        Jval inputLiquids = JsonUtil.arr();
        if (b.consumers != null) {
            for (Consume c : b.consumers) {
                if (c instanceof ConsumeItems ci && ci.items != null) {
                    for (ItemStack s : ci.items) {
                        Jval sObj = JsonUtil.obj();
                        sObj.put("item", s.item.name);
                        sObj.put("amount", s.amount);
                        inputItems.add(sObj);
                    }
                } else if (c instanceof ConsumeLiquid cl && cl.liquid != null) {
                    Jval lObj = JsonUtil.obj();
                    lObj.put("liquid", cl.liquid.name);
                    lObj.put("amountPerSec", round2(cl.amount * 60f));
                    inputLiquids.add(lObj);
                }
            }
        }
        if (inputItems.asArray().size > 0) obj.put("inputItems", inputItems);
        if (inputLiquids.asArray().size > 0) obj.put("inputLiquids", inputLiquids);

        // 按常见方块类型补充关键数值
        if (b instanceof Drill d) {
            obj.put("drillTier", d.tier);
            obj.put("drillTimeSeconds", round2(d.drillTime / 60f));
            obj.put("liquidBoostIntensity", round2(d.liquidBoostIntensity));
        }
        if (b instanceof Conveyor cv) {
            obj.put("conveyorDisplayedSpeed", round2(cv.displayedSpeed));
        }
        if (b instanceof PowerGenerator pg) {
            obj.put("powerProductionPerSec", round2(pg.powerProduction * 60f));
        }
        if (b instanceof GenericCrafter gc) {
            obj.put("craftTimeSeconds", round2(gc.craftTime / 60f));
            if (gc.outputItem != null) {
                obj.put("outputItems", serializeItemStacks(new ItemStack[]{gc.outputItem}));
            } else if (gc.outputItems != null && gc.outputItems.length > 0) {
                obj.put("outputItems", serializeItemStacks(gc.outputItems));
            }
            if (gc.outputLiquid != null) {
                obj.put("outputLiquids", serializeLiquidStacks(new LiquidStack[]{gc.outputLiquid}));
            } else if (gc.outputLiquids != null && gc.outputLiquids.length > 0) {
                obj.put("outputLiquids", serializeLiquidStacks(gc.outputLiquids));
            }
        }
        if (b instanceof BaseTurret bt) {
            obj.put("rangeTiles", round2(bt.range / Vars.tilesize));
        }
        if (b instanceof ReloadTurret rt) {
            obj.put("reloadSeconds", round2(rt.reload / 60f));
        }
        if (b instanceof Turret t) {
            obj.put("targetAir", t.targetAir);
            obj.put("targetGround", t.targetGround);
        }
        if (b instanceof ItemTurret it && it.ammoTypes != null) {
            Jval ammo = JsonUtil.arr();
            for (Item key : it.ammoTypes.keys()) {
                ammo.add(key.name);
            }
            obj.put("ammoTypes", ammo);
        }
        return obj;
    }

    private static Jval queryUnits(String name, int limit) {
        Jval arr = JsonUtil.arr();
        int total = 0;
        for (UnitType u : Vars.content.units()) {
            if (!name.isEmpty() && !u.name.toLowerCase(Locale.ROOT).contains(name)) continue;
            total++;
            if (arr.asArray().size < limit) {
                Jval obj = JsonUtil.obj();
                obj.put("name", u.name);
                obj.put("health", u.health);
                obj.put("armor", u.armor);
                obj.put("speed", round2(u.speed));
                obj.put("flying", u.flying);
                obj.put("rangeTiles", round2(u.range / Vars.tilesize));
                obj.put("buildSpeed", round2(u.buildSpeed));
                obj.put("mineTier", u.mineTier);
                obj.put("mineSpeed", round2(u.mineSpeed));
                obj.put("itemCapacity", u.itemCapacity);
                arr.add(obj);
            }
        }
        Jval res = JsonUtil.obj();
        res.put("kind", "unit");
        res.put("totalCount", total);
        res.put("returnedCount", arr.asArray().size);
        res.put("entries", arr);
        return res;
    }

    private static Jval queryItems(String name, int limit) {
        Jval arr = JsonUtil.arr();
        int total = 0;
        for (Item item : Vars.content.items()) {
            if (!name.isEmpty() && !item.name.toLowerCase(Locale.ROOT).contains(name)) continue;
            total++;
            if (arr.asArray().size < limit) {
                Jval obj = JsonUtil.obj();
                obj.put("name", item.name);
                obj.put("hardness", item.hardness);
                obj.put("buildable", item.buildable);
                obj.put("flammability", round2(item.flammability));
                obj.put("explosiveness", round2(item.explosiveness));
                obj.put("radioactivity", round2(item.radioactivity));
                obj.put("charge", round2(item.charge));
                arr.add(obj);
            }
        }
        Jval res = JsonUtil.obj();
        res.put("kind", "item");
        res.put("totalCount", total);
        res.put("returnedCount", arr.asArray().size);
        res.put("entries", arr);
        return res;
    }

    private static Jval queryLiquids(String name, int limit) {
        Jval arr = JsonUtil.arr();
        int total = 0;
        for (Liquid l : Vars.content.liquids()) {
            if (!name.isEmpty() && !l.name.toLowerCase(Locale.ROOT).contains(name)) continue;
            total++;
            if (arr.asArray().size < limit) {
                Jval obj = JsonUtil.obj();
                obj.put("name", l.name);
                obj.put("gas", l.gas);
                obj.put("flammability", round2(l.flammability));
                obj.put("explosiveness", round2(l.explosiveness));
                obj.put("temperature", round2(l.temperature));
                obj.put("heatCapacity", round2(l.heatCapacity));
                obj.put("viscosity", round2(l.viscosity));
                arr.add(obj);
            }
        }
        Jval res = JsonUtil.obj();
        res.put("kind", "liquid");
        res.put("totalCount", total);
        res.put("returnedCount", arr.asArray().size);
        res.put("entries", arr);
        return res;
    }

    private static Jval serializeItemStacks(ItemStack[] stacks) {
        Jval arr = JsonUtil.arr();
        if (stacks == null) return arr;
        for (ItemStack s : stacks) {
            Jval o = JsonUtil.obj();
            o.put("item", s.item.name);
            o.put("amount", s.amount);
            arr.add(o);
        }
        return arr;
    }

    private static Jval serializeLiquidStacks(LiquidStack[] stacks) {
        Jval arr = JsonUtil.arr();
        if (stacks == null) return arr;
        for (LiquidStack s : stacks) {
            Jval o = JsonUtil.obj();
            o.put("liquid", s.liquid.name);
            o.put("amountPerSec", round2(s.amount * 60f));
            arr.add(o);
        }
        return arr;
    }

    private static float round2(float v) {
        return Math.round(v * 100f) / 100f;
    }
}

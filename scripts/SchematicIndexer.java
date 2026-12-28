import arc.Core;
import arc.backend.headless.HeadlessApplication;
import arc.ApplicationListener;
import arc.files.Fi;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.content.Blocks;
import mindustry.core.ContentLoader;
import mindustry.core.GameState;
import mindustry.core.Platform;
import mindustry.game.Schematic;
import mindustry.game.Schematics;
import mindustry.type.ItemStack;
import mindustry.world.Block;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Stream;

/**
 * 使用官方 Mindustry v160.9 解析器批量校验 .msch 蓝图文件，
 * 自动剔除损坏/含 Mod 未知方块/重复的蓝图，按真实方块成分分类并输出 catalog.json。
 */
public final class SchematicIndexer implements ApplicationListener {
    private static Path sourcesRoot;
    private static Path outputRoot;

    public static void main(String[] args) {
        sourcesRoot = Path.of(args[0]);
        outputRoot = Path.of(args[1]);
        Vars.platform = new Platform() {};
        Vars.headless = true;
        new HeadlessApplication(new SchematicIndexer(), t -> {
            t.printStackTrace();
            System.exit(1);
        });
    }

    @Override
    public void init() {
        try {
            Core.settings.setDataDirectory(Core.files.local("tmp-indexer-config"));
            Vars.loadLocales = false;
            Vars.loadSettings();
            Vars.content = new ContentLoader();
            Vars.state = new GameState();
            Vars.content.createBaseContent();
            Vars.content.init();

            runIndex();
            System.exit(0);
        } catch (Throwable t) {
            t.printStackTrace();
            System.exit(1);
        }
    }

    private void runIndex() throws Exception {
        Path mschOutRoot = outputRoot.resolve("msch");
        Files.createDirectories(mschOutRoot);

        List<Path> files = new ArrayList<>();
        try (Stream<Path> walk = Files.walk(sourcesRoot)) {
            walk.filter(p -> Files.isRegularFile(p) && p.toString().toLowerCase(Locale.ROOT).endsWith(".msch"))
                .sorted()
                .forEach(files::add);
        }

        Set<String> seenHashes = new HashSet<>();
        Map<String, Integer> categoryCounts = new TreeMap<>();
        Map<String, Integer> sourceCounts = new TreeMap<>();
        Jval itemsArr = Jval.newArray();

        int validCount = 0;
        int failedCount = 0;
        int moddedSkipped = 0;
        int dupSkipped = 0;
        int idx = 0;

        for (Path file : files) {
            byte[] bytes = Files.readAllBytes(file);
            String hash = sha256Short(bytes);
            if (!seenHashes.add(hash)) {
                dupSkipped++;
                continue;
            }

            Schematic schem;
            try {
                schem = Schematics.read(new Fi(file.toAbsolutePath().toString()));
            } catch (Throwable t) {
                failedCount++;
                continue;
            }

            if (schem == null || schem.tiles == null || schem.tiles.size == 0 || schem.width <= 0 || schem.height <= 0) {
                failedCount++;
                continue;
            }
            if (schem.width > 48 || schem.height > 48) {
                failedCount++;
                continue;
            }

            // 校验所有方块均为原版已知方块
            boolean hasInvalid = false;
            Set<String> keyBlocks = new LinkedHashSet<>();
            Map<String, Integer> blockCounts = new HashMap<>();
            for (Schematic.Stile st : schem.tiles) {
                if (st.block == null || st.block == Blocks.air) {
                    hasInvalid = true;
                    break;
                }
                String bn = st.block.name;
                blockCounts.merge(bn, 1, Integer::sum);
                keyBlocks.add(bn);
            }
            if (hasInvalid) {
                moddedSkipped++;
                continue;
            }

            String rel = sourcesRoot.relativize(file).toString().replace('\\', '/');
            String source = rel.contains("/") ? rel.substring(0, rel.indexOf('/')) : "unknown";
            String name = schem.name() == null || schem.name().isBlank()
                ? file.getFileName().toString().replaceFirst("(?i)\\.msch$", "")
                : stripColorsSimple(schem.name()).trim();
            if (name.isEmpty()) {
                name = file.getFileName().toString().replaceFirst("(?i)\\.msch$", "");
            }

            String category = classify(blockCounts, name);
            idx++;
            String id = String.format(Locale.ROOT, "%s-%04d-%s", category, idx, hash.substring(0, 6));
            Path catDir = mschOutRoot.resolve(category);
            Files.createDirectories(catDir);
            Path dstFile = catDir.resolve(id + ".msch");
            Files.copy(file, dstFile, StandardCopyOption.REPLACE_EXISTING);

            Jval reqObj = Jval.newObject();
            if (schem.requirements() != null) {
                for (ItemStack st : schem.requirements().toArray()) {
                    reqObj.put(st.item.name, st.amount);
                }
            }

            Jval keyArr = Jval.newArray();
            for (String b : keyBlocks) keyArr.add(b);

            Jval entry = Jval.newObject();
            entry.put("id", id);
            entry.put("name", name);
            entry.put("source", source);
            entry.put("category", category);
            entry.put("width", schem.width);
            entry.put("height", schem.height);
            entry.put("tileCount", schem.tiles.size);
            entry.put("file", "msch/" + category + "/" + id + ".msch");
            entry.put("keyBlocks", keyArr);
            entry.put("requirements", reqObj);
            itemsArr.add(entry);

            validCount++;
            categoryCounts.merge(category, 1, Integer::sum);
            sourceCounts.merge(source, 1, Integer::sum);
        }

        Jval catObj = Jval.newObject();
        for (Map.Entry<String, Integer> e : categoryCounts.entrySet()) {
            catObj.put(e.getKey(), e.getValue());
        }
        Jval srcObj = Jval.newObject();
        for (Map.Entry<String, Integer> e : sourceCounts.entrySet()) {
            srcObj.put(e.getKey(), e.getValue());
        }

        Jval catalog = Jval.newObject();
        catalog.put("generatedAt", Instant.now().toString());
        catalog.put("mindustryBuild", "v160.9");
        catalog.put("totalScanned", files.size());
        catalog.put("totalValid", validCount);
        catalog.put("failedOrOversize", failedCount);
        catalog.put("moddedSkipped", moddedSkipped);
        catalog.put("duplicateSkipped", dupSkipped);
        catalog.put("byCategory", catObj);
        catalog.put("bySource", srcObj);
        catalog.put("items", itemsArr);

        Files.writeString(outputRoot.resolve("catalog.json"), catalog.toString(Jval.Jformat.formatted));
        System.out.println("INDEX_DONE valid=" + validCount + " scanned=" + files.size()
            + " failed=" + failedCount + " moddedSkipped=" + moddedSkipped + " dup=" + dupSkipped);
        System.out.println("BY_CATEGORY=" + categoryCounts);
        System.out.println("BY_SOURCE=" + sourceCounts);
    }

    private static String classify(Map<String, Integer> blocks, String name) {
        if (hasAny(blocks, "graphite-press", "multi-press")) return "graphite";
        if (hasAny(blocks, "silicon-smelter", "silicon-crucible")) return "silicon";
        if (hasAny(blocks, "kiln")) return "glass";
        if (hasAny(blocks, "plastanium-compressor")) return "plastanium";
        if (hasAny(blocks, "surge-smelter")) return "surge";
        if (hasAny(blocks, "phase-weaver")) return "phase";
        if (hasAny(blocks, "cryofluid-mixer")) return "cryofluid";
        if (hasAny(blocks, "coal-centrifuge")) return "coal";
        if (hasAny(blocks, "blast-mixer", "pyratite-mixer", "spore-press")) return "crafting";
        if (hasAny(blocks, "impact-reactor", "thorium-reactor", "rtg-generator", "differential-generator", "steam-generator", "combustion-generator", "thermal-generator", "solar-panel", "solar-panel-large", "battery", "battery-large")) {
            return "power";
        }
        if (hasAny(blocks, "ground-factory", "air-factory", "naval-factory", "additive-reconstructor", "multiplicative-reconstructor", "exponential-reconstructor", "tetrative-reconstructor", "tank-fabricator", "mech-fabricator", "ship-fabricator")) {
            return "unit";
        }
        if (hasAny(blocks, "duo", "scatter", "scorch", "hail", "wave", "lancer", "arc", "parallax", "swarmer", "salvo", "fuse", "ripple", "cyclone", "foreshadow", "meltdown", "spectre", "segment", "tsunami", "breach", "diffuse", "sublimate", "titan", "disperse", "afflict", "lustre", "scathe", "smite", "malign")) {
            return "turret";
        }
        if (hasAny(blocks, "mechanical-drill", "pneumatic-drill", "laser-drill", "blast-drill", "water-extractor", "oil-extractor", "cultivator")) {
            return "drill";
        }
        if (hasAny(blocks, "hyper-processor", "logic-processor", "micro-processor", "logic-display", "large-logic-display")) {
            return "logic";
        }
        if (hasAny(blocks, "vault", "container", "core-shard", "core-foundation", "core-nucleus")) {
            return "storage";
        }
        if (hasAny(blocks, "conveyor", "titanium-conveyor", "plastanium-conveyor", "junction", "router", "distributor", "bridge-conveyor", "phase-conveyor", "sorter", "inverted-sorter", "overflow-gate", "underflow-gate", "unloader")) {
            return "logistics";
        }
        return "other";
    }

    private static boolean hasAny(Map<String, Integer> blocks, String... names) {
        for (String n : names) {
            if (blocks.containsKey(n)) return true;
        }
        return false;
    }

    private static String stripColorsSimple(String raw) {
        return raw.replaceAll("\\[[^\\]]*\\]", "");
    }

    private static String sha256Short(byte[] bytes) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(bytes);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 8; i++) {
            sb.append(Character.forDigit((digest[i] >> 4) & 0xF, 16));
            sb.append(Character.forDigit(digest[i] & 0xF, 16));
        }
        return sb.toString();
    }
}

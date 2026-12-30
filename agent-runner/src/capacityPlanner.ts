import fs from "node:fs/promises";
import path from "node:path";
import { calculateDryMiningRate } from "@mindustrymcp/planning-core";

/** Mindustry 导出方块参数子集（来源于 MindustryAgent/knowledge/game-params/blocks.json）。 */
export interface BlockParam {
  name: string;
  category: string;
  size: number;
  health: number;
  requirements: Array<{ item: string; amount: number }>;
  inputItems?: Array<{ item: string; amount: number }>;
  outputItems?: Array<{ item: string; amount: number }>;
  powerConsumePerSec?: number;
  powerProductionPerSec?: number;
  drillTier?: number;
  drillTimeSeconds?: number;
  liquidBoostIntensity?: number;
  conveyorDisplayedSpeed?: number;
  craftTimeSeconds?: number;
  /** 可选：发电机单件燃料燃烧秒数（Phase 2 可从 Bridge 导出后直接读取）。 */
  itemDurationSeconds?: number;
}

/** Mindustry 导出物品参数子集（来源于 MindustryAgent/knowledge/game-params/items.json）。 */
export interface ItemParam {
  name: string;
  hardness: number;
  buildable: boolean;
  flammability: number;
  explosiveness: number;
  radioactivity: number;
  charge: number;
}

export interface GameParams {
  version: string;
  blocks: Map<string, BlockParam>;
  items: Map<string, ItemParam>;
}

export interface DrillRateResult {
  drill: string;
  item: string;
  coveredTiles: number;
  maxTiles: number;
  coverageRatio: number;
  effectiveDrillTimeSec: number;
  itemsPerSec: number;
  boosted: boolean;
}

export interface FactoryChainPlan {
  factory: string;
  factoryCount: number;
  supplierDrill: string;
  belt: string;
  beltCapacityPerSec: number;
  marginRatio: number;
  inputs: Array<{
    item: string;
    requiredPerSec: number;
    requiredWithMarginPerSec: number;
    perDrillRate: number;
    drillsNeeded: number;
    beltsNeeded: number;
  }>;
  outputs: Array<{
    item: string;
    producedPerSec: number;
  }>;
  powerConsumeTotalPerSec: number;
}

export interface PowerFuelPlan {
  generator: string;
  generatorCount: number;
  fuelItem: string;
  fuelDurationSec: number;
  fuelDurationSource: "exported" | "vanilla-v8-fallback";
  supplierDrill: string;
  belt: string;
  fuelRequiredPerSec: number;
  fuelRequiredWithMarginPerSec: number;
  perDrillRate: number;
  drillsNeeded: number;
  beltsNeeded: number;
  powerProducedTotalPerSec: number;
}

/**
 * 在 ContentHandlers 尚未导出发电机 itemDuration 前的 v8 (160.9) 原版回退值（单位：秒/件）。
 * Phase 2 扩展导出后会自动优先采用 BlockParam.itemDurationSeconds。
 */
const VANILLA_GENERATOR_ITEM_DURATION_SEC: Record<string, number> = {
  "combustion-generator": 2.0,
};

/** 从本地导出的 MindustryAgent/knowledge/game-params/ 加载唯一事实参数库。 */
export async function loadGameParams(paramsDir: string): Promise<GameParams> {
  const versionRaw = JSON.parse(await fs.readFile(path.join(paramsDir, "version.json"), "utf8")) as {
    version: string;
  };
  const blocksArr = JSON.parse(await fs.readFile(path.join(paramsDir, "blocks.json"), "utf8")) as BlockParam[];
  const itemsArr = JSON.parse(await fs.readFile(path.join(paramsDir, "items.json"), "utf8")) as ItemParam[];

  const blocks = new Map<string, BlockParam>();
  for (const b of blocksArr) blocks.set(b.name, b);

  const items = new Map<string, ItemParam>();
  for (const it of itemsArr) items.set(it.name, it);

  return { version: versionRaw.version, blocks, items };
}

function requireBlock(params: GameParams, name: string): BlockParam {
  const found = params.blocks.get(name);
  if (!found) {
    throw new Error(`未在参数库中找到方块: ${name}`);
  }
  return found;
}

function requireItem(params: GameParams, name: string): ItemParam {
  const found = params.items.get(name);
  if (!found) {
    throw new Error(`未在参数库中找到物品: ${name}`);
  }
  return found;
}

/** 计算单台钻头在指定矿格覆盖数与可选液体加速下的实际采矿速率（个/秒）。 */
export function calculateDrillRate(
  params: GameParams,
  options: {
    drillName: string;
    itemName: string;
    coveredTiles?: number;
    liquidBoosted?: boolean;
  },
): DrillRateResult {
  const drill = requireBlock(params, options.drillName);
  const item = requireItem(params, options.itemName);
  if (drill.drillTimeSeconds == null || drill.drillTier == null) {
    throw new Error(`方块 ${drill.name} 不是有效钻头（缺少 drillTimeSeconds 或 drillTier）`);
  }
  if (item.hardness > drill.drillTier) {
    throw new Error(
      `钻头等级不足: ${drill.name} (tier=${drill.drillTier}) 无法采集 ${item.name} (hardness=${item.hardness})`,
    );
  }

  const maxTiles = drill.size * drill.size;
  const coveredTiles = options.coveredTiles ?? maxTiles;
  if (coveredTiles <= 0 || coveredTiles > maxTiles) {
    throw new Error(`无效覆盖矿格数 ${coveredTiles}，合法范围 1..${maxTiles}`);
  }

  const baseTicks = drill.drillTimeSeconds * 60;
  const effectiveDrillTimeSec = (baseTicks + 50 * item.hardness) / 60;
  // Mindustry 原版液体加速速度倍率为 liquidBoostIntensity^2
  const boostFactor =
    options.liquidBoosted && drill.liquidBoostIntensity ? drill.liquidBoostIntensity ** 2 : 1;
  const dryRate = calculateDryMiningRate(coveredTiles, 1, baseTicks, 50, item.hardness);
  if (dryRate === null) throw new Error(`方块 ${drill.name} 的干采速率参数无效`);
  const itemsPerSec = dryRate * boostFactor;

  return {
    drill: drill.name,
    item: item.name,
    coveredTiles,
    maxTiles,
    coverageRatio: coveredTiles / maxTiles,
    effectiveDrillTimeSec: round4(effectiveDrillTimeSec),
    itemsPerSec: round4(itemsPerSec),
    boosted: Boolean(options.liquidBoosted && drill.liquidBoostIntensity),
  };
}

/** 规划工厂生产线所需的上游钻头数量、干线数量、理论产出与总耗电。 */
export function planFactorySupply(
  params: GameParams,
  options: {
    factoryName: string;
    factoryCount: number;
    supplierDrillName?: string;
    beltName?: string;
    coveredTilesPerDrill?: number;
    liquidBoosted?: boolean;
    marginRatio?: number;
  },
): FactoryChainPlan {
  if (options.factoryCount <= 0) {
    throw new Error(`factoryCount 必须大于 0，当前为 ${options.factoryCount}`);
  }
  const factory = requireBlock(params, options.factoryName);
  if (!factory.craftTimeSeconds || factory.craftTimeSeconds <= 0) {
    throw new Error(`方块 ${factory.name} 缺少有效的 craftTimeSeconds`);
  }
  const supplierDrillName = options.supplierDrillName ?? "mechanical-drill";
  const beltName = options.beltName ?? "conveyor";
  const belt = requireBlock(params, beltName);
  const beltCap = belt.conveyorDisplayedSpeed;
  if (!beltCap || beltCap <= 0) {
    throw new Error(`方块 ${belt.name} 缺少有效的 conveyorDisplayedSpeed`);
  }

  const marginRatio = options.marginRatio ?? 0;
  if (marginRatio < 0) {
    throw new Error(`marginRatio 不能为负数，当前为 ${marginRatio}`);
  }

  const inputs = (factory.inputItems ?? []).map((inp) => {
    const drillRate = calculateDrillRate(params, {
      drillName: supplierDrillName,
      itemName: inp.item,
      coveredTiles: options.coveredTilesPerDrill,
      liquidBoosted: options.liquidBoosted,
    });
    const requiredPerSec = (options.factoryCount * inp.amount) / factory.craftTimeSeconds!;
    const requiredWithMarginPerSec = requiredPerSec * (1 + marginRatio);
    const drillsNeeded = Math.ceil(requiredWithMarginPerSec / drillRate.itemsPerSec - 1e-9);
    const beltsNeeded = Math.ceil(requiredWithMarginPerSec / beltCap - 1e-9);
    return {
      item: inp.item,
      requiredPerSec: round4(requiredPerSec),
      requiredWithMarginPerSec: round4(requiredWithMarginPerSec),
      perDrillRate: drillRate.itemsPerSec,
      drillsNeeded,
      beltsNeeded,
    };
  });

  const outputs = (factory.outputItems ?? []).map((out) => ({
    item: out.item,
    producedPerSec: round4((options.factoryCount * out.amount) / factory.craftTimeSeconds!),
  }));

  return {
    factory: factory.name,
    factoryCount: options.factoryCount,
    supplierDrill: supplierDrillName,
    belt: belt.name,
    beltCapacityPerSec: beltCap,
    marginRatio,
    inputs,
    outputs,
    powerConsumeTotalPerSec: round4((factory.powerConsumePerSec ?? 0) * options.factoryCount),
  };
}

/** 规划燃料发电设施所需的上游钻头数、带道数与理论总发电量。 */
export function planPowerFuelSupply(
  params: GameParams,
  options: {
    generatorName: string;
    generatorCount: number;
    fuelItemName: string;
    supplierDrillName?: string;
    beltName?: string;
    coveredTilesPerDrill?: number;
    liquidBoosted?: boolean;
    marginRatio?: number;
    overrideItemDurationSec?: number;
  },
): PowerFuelPlan {
  if (options.generatorCount <= 0) {
    throw new Error(`generatorCount 必须大于 0，当前为 ${options.generatorCount}`);
  }
  const gen = requireBlock(params, options.generatorName);
  if (!gen.powerProductionPerSec || gen.powerProductionPerSec <= 0) {
    throw new Error(`方块 ${gen.name} 缺少有效的 powerProductionPerSec`);
  }

  let fuelDurationSec: number;
  let fuelDurationSource: "exported" | "vanilla-v8-fallback";
  if (options.overrideItemDurationSec && options.overrideItemDurationSec > 0) {
    fuelDurationSec = options.overrideItemDurationSec;
    fuelDurationSource = "exported";
  } else if (gen.itemDurationSeconds && gen.itemDurationSeconds > 0) {
    fuelDurationSec = gen.itemDurationSeconds;
    fuelDurationSource = "exported";
  } else if (VANILLA_GENERATOR_ITEM_DURATION_SEC[gen.name]) {
    fuelDurationSec = VANILLA_GENERATOR_ITEM_DURATION_SEC[gen.name];
    fuelDurationSource = "vanilla-v8-fallback";
  } else {
    throw new Error(`发电机 ${gen.name} 缺少燃料燃烧时长参数 itemDurationSeconds`);
  }

  const supplierDrillName = options.supplierDrillName ?? "mechanical-drill";
  const beltName = options.beltName ?? "conveyor";
  const belt = requireBlock(params, beltName);
  const beltCap = belt.conveyorDisplayedSpeed;
  if (!beltCap || beltCap <= 0) {
    throw new Error(`方块 ${belt.name} 缺少有效的 conveyorDisplayedSpeed`);
  }

  const marginRatio = options.marginRatio ?? 0;
  const drillRate = calculateDrillRate(params, {
    drillName: supplierDrillName,
    itemName: options.fuelItemName,
    coveredTiles: options.coveredTilesPerDrill,
    liquidBoosted: options.liquidBoosted,
  });

  const fuelRequiredPerSec = options.generatorCount / fuelDurationSec;
  const fuelRequiredWithMarginPerSec = fuelRequiredPerSec * (1 + marginRatio);

  return {
    generator: gen.name,
    generatorCount: options.generatorCount,
    fuelItem: options.fuelItemName,
    fuelDurationSec,
    fuelDurationSource,
    supplierDrill: supplierDrillName,
    belt: belt.name,
    fuelRequiredPerSec: round4(fuelRequiredPerSec),
    fuelRequiredWithMarginPerSec: round4(fuelRequiredWithMarginPerSec),
    perDrillRate: drillRate.itemsPerSec,
    drillsNeeded: Math.ceil(fuelRequiredWithMarginPerSec / drillRate.itemsPerSec - 1e-9),
    beltsNeeded: Math.ceil(fuelRequiredWithMarginPerSec / beltCap - 1e-9),
    powerProducedTotalPerSec: round4(gen.powerProductionPerSec * options.generatorCount),
  };
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

const TICKS_PER_SECOND = 60;

/** 将 Mindustry tick 数换算为秒；无效或负数输入返回 null。 */
export function ticksToSeconds(ticks) {
  if (!Number.isFinite(ticks) || ticks < 0) return null;
  const seconds = ticks / TICKS_PER_SECOND;
  return Number.isFinite(seconds) ? seconds : null;
}

/** 归一化知识配方的工艺时长，优先采用来源同时给出的秒值。 */
export function normalizeCraftTimeSeconds(craftTime, craftTimeSeconds = null) {
  if (Number.isFinite(craftTimeSeconds) && craftTimeSeconds > 0) return craftTimeSeconds;
  if (craftTime === null || typeof craftTime !== "object") return null;
  const { value, unit } = craftTime;
  if (!Number.isFinite(value) || value <= 0 || typeof unit !== "string") return null;
  const normalizedUnit = unit.trim().toLowerCase();
  if (["s", "sec", "second", "seconds"].includes(normalizedUnit)) return value;
  if (["tick", "ticks"].includes(normalizedUnit)) return ticksToSeconds(value);
  return null;
}

/** 将配方数量从每次或每秒表示换算到目标基准。 */
export function convertRateSpec(spec, targetBasis, craftTimeSeconds = null) {
  if (spec === null || typeof spec !== "object") {
    return { value: null, unit: null, basis: targetBasis };
  }
  const unit = typeof spec.unit === "string" ? spec.unit : null;
  if (!Number.isFinite(spec.value) || spec.value < 0) {
    return { value: null, unit, basis: targetBasis };
  }
  if (spec.basis !== "perCraft" && spec.basis !== "perSecond") {
    return { value: null, unit, basis: targetBasis };
  }
  if (targetBasis !== "perCraft" && targetBasis !== "perSecond") {
    return { value: null, unit, basis: null };
  }
  if (spec.basis === targetBasis) return { value: spec.value, unit, basis: targetBasis };
  if (!Number.isFinite(craftTimeSeconds) || craftTimeSeconds <= 0) {
    return { value: null, unit, basis: targetBasis };
  }
  const value = targetBasis === "perSecond"
    ? spec.value / craftTimeSeconds
    : spec.value * craftTimeSeconds;
  return { value: Number.isFinite(value) ? value : null, unit, basis: targetBasis };
}

/** 将已知计量归一为每秒速率，未知时长仍保留为 null。 */
export function normalizeRateSpec(spec, craftTimeSeconds = null) {
  return convertRateSpec(spec, "perSecond", craftTimeSeconds);
}

/** 干采速率：60 × 有效矿格 × 原生倍率 / (基础 tick + 每硬度附加 tick × 硬度)。 */
export function calculateDryMiningRate(oreTiles, nativeMultiplier, baseTicks, hardnessTicksPerHardness, hardness) {
  if (!Number.isFinite(oreTiles) || oreTiles < 0
    || !Number.isFinite(nativeMultiplier) || nativeMultiplier < 0
    || !Number.isFinite(baseTicks) || baseTicks <= 0
    || !Number.isFinite(hardnessTicksPerHardness) || hardnessTicksPerHardness < 0
    || !Number.isFinite(hardness) || hardness < 0) return null;
  const denominator = baseTicks + hardnessTicksPerHardness * hardness;
  if (!Number.isFinite(denominator) || denominator <= 0) return null;
  const rate = (TICKS_PER_SECOND * oreTiles * nativeMultiplier) / denominator;
  return Number.isFinite(rate) ? rate : null;
}

export type RateBasis = "perCraft" | "perSecond";

export interface RateSpec {
  value: number | null;
  unit: string | null;
  basis: RateBasis | null;
}

export interface CraftTimeSpec {
  value: number | null;
  unit: string | null;
  basis?: string | null;
}

export function ticksToSeconds(ticks: number): number | null;
export function normalizeCraftTimeSeconds(
  craftTime: CraftTimeSpec | null,
  craftTimeSeconds?: number | null,
): number | null;
export function convertRateSpec(
  spec: RateSpec,
  targetBasis: RateBasis,
  craftTimeSeconds?: number | null,
): RateSpec;
export function normalizeRateSpec(spec: RateSpec, craftTimeSeconds?: number | null): RateSpec;
export function calculateDryMiningRate(
  oreTiles: number,
  nativeMultiplier: number,
  baseTicks: number,
  hardnessTicksPerHardness: number,
  hardness: number,
): number | null;

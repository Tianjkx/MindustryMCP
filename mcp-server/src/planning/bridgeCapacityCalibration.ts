/** 桌面桥容量标定的固定采样口径；本模块只计算输入证据，不生成实测值。 */
export const BRIDGE_CALIBRATION_WARMUP_TICKS = 600;
export const BRIDGE_CALIBRATION_WINDOWS_PER_REPEAT = 5;
export const BRIDGE_CALIBRATION_WINDOW_TICKS = 600;
export const BRIDGE_CALIBRATION_REPEAT_COUNT = 3;
export const BRIDGE_CALIBRATION_MAX_INTRA_REPEAT_SPREAD = 0.05;
export const BRIDGE_CALIBRATION_MAX_INTER_REPEAT_SPREAD = 0.10;

export const BRIDGE_CALIBRATION_REASON_CODES = [
  "INCOMPLETE_SAMPLING",
  "TICK_WINDOW_MISMATCH",
  "NEGATIVE_INVENTORY_DELTA",
  "SOURCE_STARVATION",
  "SINK_SATURATED",
  "OTHER_INPUT_PRESENT",
  "BRIDGE_LINK_UNVERIFIED",
  "EVIDENCE_MISSING",
  "GAME_VERSION_MISMATCH",
  "CONTENT_DIGEST_MISMATCH",
  "RULES_FINGERPRINT_MISMATCH",
  "MAP_FINGERPRINT_MISMATCH",
  "INVALID_RUNTIME_MODE",
  "INVALID_INPUT",
  "NON_POSITIVE_THROUGHPUT",
  "INTRA_REPEAT_VARIANCE_EXCEEDED",
  "INTER_REPEAT_VARIANCE_EXCEEDED",
] as const;

export type BridgeCalibrationReasonCode = (typeof BRIDGE_CALIBRATION_REASON_CODES)[number];

export interface CalibrationFingerprint {
  gameVersion: string;
  contentDataDigest: string;
  rulesFingerprint: string;
  mapFingerprint: string;
}

export interface ObservedCalibrationEnvironment extends CalibrationFingerprint {
  headless: boolean;
  godMode: boolean;
  infiniteResources: boolean;
}

export interface CalibrationPosition {
  x: number;
  y: number;
}

export type CalibrationTopology =
  | "single_bridge_direct"
  | "two_inputs_one_bridge"
  | "bridge_to_core";

export type CalibrationMeasurementTarget =
  | {
      kind: "bridge_pair";
      sourcePosition: CalibrationPosition;
      destinationPosition: CalibrationPosition;
    }
  | {
      kind: "core_receive";
      coreBlockId: string;
      coreFacilityId: string;
      receivePortId: string;
      corePosition: CalibrationPosition;
    };

export interface CalibrationWindowSample {
  windowIndex: number;
  startGameTick: number;
  endGameTick: number;
  sinkItemsStart: number;
  sinkItemsEnd: number;
  sourceStarved: boolean;
  sinkSaturated: boolean;
  otherInputsPresent: boolean;
  bridgeLinkVerified: boolean;
  observedEnvironment: ObservedCalibrationEnvironment;
  evidenceRefs: string[];
}

export interface CalibrationRepeat {
  repeatIndex: number;
  windows: CalibrationWindowSample[];
}

export interface BridgeCapacityStratumInput {
  stratumId: string;
  topology: CalibrationTopology;
  itemId: string;
  bridgeBlockId: string;
  direction: "east_to_west" | "west_to_east" | "north_to_south" | "south_to_north";
  spanTiles: number;
  measurementTarget: CalibrationMeasurementTarget;
  warmup: {
    startGameTick: number;
    endGameTick: number;
  };
  evidenceRefs: string[];
  repeats: CalibrationRepeat[];
}

export interface BridgeCapacityCalibrationInput {
  schemaVersion: 1;
  calibrationId: string;
  expectedEnvironment: CalibrationFingerprint;
  strata: BridgeCapacityStratumInput[];
}

export interface CalibrationWindowResult {
  sample: CalibrationWindowSample;
  deltaSinkItems: number | null;
  deltaGameTicks: number | null;
  rateItemsPerSecond: number | null;
  reasonCodes: BridgeCalibrationReasonCode[];
}

export interface CalibrationRepeatResult {
  repeatIndex: number;
  windows: CalibrationWindowResult[];
  medianRateItemsPerSecond: number | null;
  spreadRatio: number | null;
  accepted: boolean;
  reasonCodes: BridgeCalibrationReasonCode[];
}

export interface BridgeCapacityStratumResult {
  stratum: BridgeCapacityStratumInput;
  evidenceRefs: string[];
  repeats: CalibrationRepeatResult[];
  interRepeatSpreadRatio: number | null;
  conservativeKItemsPerSecond: number | null;
  accepted: boolean;
  reasonCodes: BridgeCalibrationReasonCode[];
}

export interface BridgeCapacityCalibrationResult {
  schemaVersion: 1;
  calibrationId: string;
  accepted: boolean;
  strata: BridgeCapacityStratumResult[];
  evidenceRefs: string[];
  reasonCodes: BridgeCalibrationReasonCode[];
}

function unique<T extends string>(values: T[]): T[] {
  return [...new Set(values)];
}

function isSafeNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? null;
  const left = sorted[middle - 1];
  const right = sorted[middle];
  return left === undefined || right === undefined ? null : (left + right) / 2;
}

function spreadRatio(values: number[], center: number | null): number | null {
  if (values.length === 0 || center === null || center <= 0) return null;
  return (Math.max(...values) - Math.min(...values)) / center;
}

function addFingerprintReasons(
  expected: CalibrationFingerprint,
  observed: ObservedCalibrationEnvironment,
  codes: BridgeCalibrationReasonCode[],
): void {
  if (!hasText(observed.gameVersion) || observed.gameVersion !== expected.gameVersion) {
    codes.push("GAME_VERSION_MISMATCH");
  }
  if (!hasText(observed.contentDataDigest) || observed.contentDataDigest !== expected.contentDataDigest) {
    codes.push("CONTENT_DIGEST_MISMATCH");
  }
  if (!hasText(observed.rulesFingerprint) || observed.rulesFingerprint !== expected.rulesFingerprint) {
    codes.push("RULES_FINGERPRINT_MISMATCH");
  }
  if (!hasText(observed.mapFingerprint) || observed.mapFingerprint !== expected.mapFingerprint) {
    codes.push("MAP_FINGERPRINT_MISMATCH");
  }
  if (observed.headless !== false || observed.godMode !== false || observed.infiniteResources !== false) {
    codes.push("INVALID_RUNTIME_MODE");
  }
}

function validateStratumTarget(stratum: BridgeCapacityStratumInput): BridgeCalibrationReasonCode[] {
  const codes: BridgeCalibrationReasonCode[] = [];
  const directions = ["east_to_west", "west_to_east", "north_to_south", "south_to_north"];
  if (!hasText(stratum.stratumId) || !hasText(stratum.itemId) || !hasText(stratum.bridgeBlockId)) {
    codes.push("INVALID_INPUT");
  }
  if (!isSafeNonNegativeInteger(stratum.spanTiles) || stratum.spanTiles === 0) {
    codes.push("INVALID_INPUT");
  }
  if (!directions.includes(stratum.direction) || !stratum.measurementTarget) {
    codes.push("INVALID_INPUT");
    return codes;
  }
  if (stratum.topology !== "single_bridge_direct"
    && stratum.topology !== "two_inputs_one_bridge"
    && stratum.topology !== "bridge_to_core") {
    codes.push("INVALID_INPUT");
  }
  if (stratum.measurementTarget.kind === "bridge_pair") {
    const { sourcePosition, destinationPosition } = stratum.measurementTarget;
    if (!sourcePosition || !destinationPosition
      || !isSafeInteger(sourcePosition.x)
      || !isSafeInteger(sourcePosition.y)
      || !isSafeInteger(destinationPosition.x)
      || !isSafeInteger(destinationPosition.y)) {
      codes.push("INVALID_INPUT");
    }
  } else if (stratum.measurementTarget.kind === "core_receive") {
    const target = stratum.measurementTarget;
    if (stratum.topology !== "bridge_to_core"
      || !hasText(target.coreBlockId)
      || !hasText(target.coreFacilityId)
      || !hasText(target.receivePortId)
      || !target.corePosition
      || !isSafeInteger(target.corePosition.x)
      || !isSafeInteger(target.corePosition.y)) {
      codes.push("INVALID_INPUT");
    }
  } else {
    codes.push("INVALID_INPUT");
  }
  return codes;
}

function evaluateStratum(
  input: BridgeCapacityCalibrationInput,
  stratum: BridgeCapacityStratumInput,
): BridgeCapacityStratumResult {
  const stratumCodes = validateStratumTarget(stratum);
  const evidenceRefs: string[] = [];
  const repeatResults: CalibrationRepeatResult[] = [];

  if (Array.isArray(stratum.evidenceRefs)) {
    evidenceRefs.push(...stratum.evidenceRefs.filter(hasText));
    if (stratum.evidenceRefs.filter(hasText).length === 0) stratumCodes.push("EVIDENCE_MISSING");
  } else {
    stratumCodes.push("EVIDENCE_MISSING");
  }

  const warmupStart = stratum.warmup?.startGameTick;
  const warmupEnd = stratum.warmup?.endGameTick;
  if (!isSafeNonNegativeInteger(warmupStart) || !isSafeNonNegativeInteger(warmupEnd)
    || warmupEnd - warmupStart !== BRIDGE_CALIBRATION_WARMUP_TICKS) {
    stratumCodes.push("TICK_WINDOW_MISMATCH");
  }
  let previousEndTick = isSafeNonNegativeInteger(warmupEnd) ? warmupEnd : null;

  if (!Array.isArray(stratum.repeats) || stratum.repeats.length !== BRIDGE_CALIBRATION_REPEAT_COUNT) {
    stratumCodes.push("INCOMPLETE_SAMPLING");
  }
  const repeats = Array.isArray(stratum.repeats) ? stratum.repeats : [];

  for (let repeatOffset = 0; repeatOffset < repeats.length; repeatOffset += 1) {
    const repeat = repeats[repeatOffset];
    const repeatCodes: BridgeCalibrationReasonCode[] = [];
    const windowResults: CalibrationWindowResult[] = [];
    if (!repeat || repeat.repeatIndex !== repeatOffset + 1) repeatCodes.push("INCOMPLETE_SAMPLING");
    if (!repeat || !Array.isArray(repeat.windows)
      || repeat.windows.length !== BRIDGE_CALIBRATION_WINDOWS_PER_REPEAT) {
      repeatCodes.push("INCOMPLETE_SAMPLING");
    }
    const windows = repeat && Array.isArray(repeat.windows) ? repeat.windows : [];

    for (let windowOffset = 0; windowOffset < windows.length; windowOffset += 1) {
      const sample = windows[windowOffset];
      const windowCodes: BridgeCalibrationReasonCode[] = [];
      if (!sample || sample.windowIndex !== windowOffset + 1) windowCodes.push("INCOMPLETE_SAMPLING");

      const startTick = sample?.startGameTick;
      const endTick = sample?.endGameTick;
      const ticksAreValid = isSafeNonNegativeInteger(startTick) && isSafeNonNegativeInteger(endTick);
      const deltaGameTicks = ticksAreValid ? endTick - startTick : null;
      if (!ticksAreValid || deltaGameTicks !== BRIDGE_CALIBRATION_WINDOW_TICKS
        || (previousEndTick !== null && startTick !== previousEndTick)) {
        windowCodes.push("TICK_WINDOW_MISMATCH");
      }
      if (ticksAreValid) previousEndTick = endTick;

      const inventoryIsValid = isSafeNonNegativeInteger(sample?.sinkItemsStart)
        && isSafeNonNegativeInteger(sample?.sinkItemsEnd);
      const deltaSinkItems = inventoryIsValid ? sample.sinkItemsEnd - sample.sinkItemsStart : null;
      if (!inventoryIsValid) windowCodes.push("INVALID_INPUT");
      if (deltaSinkItems !== null && deltaSinkItems < 0) windowCodes.push("NEGATIVE_INVENTORY_DELTA");
      if (sample?.sourceStarved !== false) windowCodes.push("SOURCE_STARVATION");
      if (sample?.sinkSaturated !== false) windowCodes.push("SINK_SATURATED");
      if (sample?.otherInputsPresent !== false) windowCodes.push("OTHER_INPUT_PRESENT");
      if (sample?.bridgeLinkVerified !== true) windowCodes.push("BRIDGE_LINK_UNVERIFIED");

      const sampleEvidence = Array.isArray(sample?.evidenceRefs)
        ? sample.evidenceRefs.filter(hasText)
        : [];
      if (sampleEvidence.length === 0) windowCodes.push("EVIDENCE_MISSING");
      evidenceRefs.push(...sampleEvidence);
      if (sample?.observedEnvironment) {
        addFingerprintReasons(input.expectedEnvironment ?? {
          gameVersion: "",
          contentDataDigest: "",
          rulesFingerprint: "",
          mapFingerprint: "",
        }, sample.observedEnvironment, windowCodes);
      } else {
        windowCodes.push("INVALID_INPUT");
      }

      let rateItemsPerSecond: number | null = null;
      if (deltaSinkItems !== null && deltaSinkItems >= 0
        && deltaGameTicks !== null && deltaGameTicks > 0) {
        rateItemsPerSecond = calculateBridgeWindowRate(deltaSinkItems, deltaGameTicks);
        if (rateItemsPerSecond === null || !Number.isFinite(rateItemsPerSecond)) {
          windowCodes.push("INVALID_INPUT");
        } else if (rateItemsPerSecond <= 0) {
          windowCodes.push("NON_POSITIVE_THROUGHPUT");
        }
      }
      windowResults.push({
        sample,
        deltaSinkItems,
        deltaGameTicks,
        rateItemsPerSecond,
        reasonCodes: unique(windowCodes),
      });
      repeatCodes.push(...windowCodes);
    }

    const rates = windowResults
      .map((window) => window.rateItemsPerSecond)
      .filter((rate): rate is number => rate !== null && Number.isFinite(rate) && rate > 0);
    const runMedian = rates.length === BRIDGE_CALIBRATION_WINDOWS_PER_REPEAT ? median(rates) : null;
    const runSpread = spreadRatio(rates, runMedian);
    if (runMedian === null) repeatCodes.push("INCOMPLETE_SAMPLING");
    if (runSpread !== null && runSpread > BRIDGE_CALIBRATION_MAX_INTRA_REPEAT_SPREAD) {
      repeatCodes.push("INTRA_REPEAT_VARIANCE_EXCEEDED");
    }
    const normalizedRepeatCodes = unique(repeatCodes);
    repeatResults.push({
      repeatIndex: repeat?.repeatIndex ?? repeatOffset + 1,
      windows: windowResults,
      medianRateItemsPerSecond: runMedian,
      spreadRatio: runSpread,
      accepted: normalizedRepeatCodes.length === 0,
      reasonCodes: normalizedRepeatCodes,
    });
    stratumCodes.push(...normalizedRepeatCodes);
  }

  const runMedians = repeatResults
    .map((repeat) => repeat.medianRateItemsPerSecond)
    .filter((rate): rate is number => rate !== null);
  const interRepeatMedian = median(runMedians);
  const interRepeatSpreadRatio = spreadRatio(runMedians, interRepeatMedian);
  if (runMedians.length !== BRIDGE_CALIBRATION_REPEAT_COUNT) stratumCodes.push("INCOMPLETE_SAMPLING");
  if (interRepeatSpreadRatio !== null
    && interRepeatSpreadRatio > BRIDGE_CALIBRATION_MAX_INTER_REPEAT_SPREAD) {
    stratumCodes.push("INTER_REPEAT_VARIANCE_EXCEEDED");
  }

  const normalizedStratumCodes = unique(stratumCodes);
  const accepted = normalizedStratumCodes.length === 0;
  const windowRates = repeatResults.flatMap((repeat) => repeat.windows)
    .map((window) => window.rateItemsPerSecond)
    .filter((rate): rate is number => rate !== null && Number.isFinite(rate) && rate > 0);

  return {
    stratum,
    evidenceRefs: unique(evidenceRefs),
    repeats: repeatResults,
    interRepeatSpreadRatio,
    conservativeKItemsPerSecond: accepted && windowRates.length > 0 ? Math.min(...windowRates) : null,
    accepted,
    reasonCodes: normalizedStratumCodes,
  };
}

/** 使用原始库存差与游戏 tick 计算窗口速率，单位为 item/s。 */
export function calculateBridgeWindowRate(
  deltaSinkItems: number,
  deltaGameTicks: number,
): number | null {
  if (!Number.isSafeInteger(deltaSinkItems) || deltaSinkItems < 0
    || !Number.isSafeInteger(deltaGameTicks) || deltaGameTicks <= 0) {
    return null;
  }
  return (deltaSinkItems * 60) / deltaGameTicks;
}

/** 判定完整采样集。任一窗口不合格时保留所有原始 strata，但该 stratum 不输出 K。 */
export function evaluateBridgeCapacityCalibration(
  input: BridgeCapacityCalibrationInput,
): BridgeCapacityCalibrationResult {
  const globalCodes: BridgeCalibrationReasonCode[] = [];
  if (input.schemaVersion !== 1 || !hasText(input.calibrationId)) globalCodes.push("INVALID_INPUT");
  const expected = input.expectedEnvironment;
  if (!expected || !hasText(expected.gameVersion) || !hasText(expected.contentDataDigest)
    || !hasText(expected.rulesFingerprint) || !hasText(expected.mapFingerprint)) {
    globalCodes.push("INVALID_INPUT");
  }
  if (!Array.isArray(input.strata) || input.strata.length === 0) globalCodes.push("INCOMPLETE_SAMPLING");

  let strata = Array.isArray(input.strata)
    ? input.strata.map((stratum) => evaluateStratum(input, stratum))
    : [];
  if (globalCodes.length > 0) {
    strata = strata.map((stratum) => ({
      ...stratum,
      conservativeKItemsPerSecond: null,
      accepted: false,
      reasonCodes: unique([...globalCodes, ...stratum.reasonCodes]),
    }));
  }
  const evidenceRefs = unique(strata.flatMap((stratum) => stratum.evidenceRefs));
  const reasonCodes = unique([...globalCodes, ...strata.flatMap((stratum) => stratum.reasonCodes)]);

  return {
    schemaVersion: 1,
    calibrationId: input.calibrationId,
    accepted: reasonCodes.length === 0 && strata.length > 0,
    strata,
    evidenceRefs,
    reasonCodes,
  };
}

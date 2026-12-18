import type { InputStrokePoint } from "./schema";

export type StrokePointerSample = {
  x: number;
  y: number;
  timeStamp: number;
  pressure?: number;
};

/** Reject coalesced batches whose coordinates or timestamps cannot be trusted. */
export function isValidCoalescedStrokeSamples(
  samples: readonly StrokePointerSample[],
  startedAt: number,
  previousTime: number,
): boolean {
  if (samples.length === 0 || !Number.isFinite(startedAt)
    || !Number.isFinite(previousTime) || previousTime < 0) return false;

  let previousTimestamp = startedAt + previousTime;
  for (const sample of samples) {
    if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)
      || !Number.isFinite(sample.timeStamp) || sample.timeStamp <= 0
      || sample.timeStamp < previousTimestamp) return false;
    previousTimestamp = sample.timeStamp;
  }
  return true;
}

/**
 * Converts one pointer sample to schema-safe canvas data.
 * Invalid coordinates are discarded; elapsed time never moves backwards;
 * optional pressure is clamped to the schema's [0, 1] range.
 */
export function createSafeStrokePoint(
  sample: StrokePointerSample,
  startedAt: number,
  previousTime: number,
): InputStrokePoint | null {
  if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)
    || !Number.isFinite(startedAt) || !Number.isFinite(previousTime) || previousTime < 0) {
    return null;
  }

  const elapsed = sample.timeStamp - startedAt;
  const rawTime = Number.isFinite(elapsed)
    ? Math.max(previousTime, Math.max(0, elapsed))
    : previousTime;
  // Canvas interaction already filters sub-unit movement; hundredth-unit
  // coordinates preserve more precision than the input canvas can use while
  // keeping long freehand documents materially smaller.
  const x = Math.round(sample.x * 100) / 100;
  const y = Math.round(sample.y * 100) / 100;
  const t = Math.max(previousTime, Math.round(rawTime * 10) / 10);
  const pressure = sample.pressure;
  const normalizedPressure = typeof pressure === "number" && Number.isFinite(pressure) && pressure > 0
    ? Math.round(Math.max(0, Math.min(1, pressure)) * 100) / 100
    : 0;
  return {
    x,
    y,
    t,
    ...(normalizedPressure > 0 ? { pressure: normalizedPressure } : {}),
  };
}

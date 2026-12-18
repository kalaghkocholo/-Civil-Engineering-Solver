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
  const t = Number.isFinite(elapsed)
    ? Math.max(previousTime, Math.max(0, elapsed))
    : previousTime;
  const pressure = sample.pressure;
  return {
    x: sample.x,
    y: sample.y,
    t,
    ...(typeof pressure === "number" && Number.isFinite(pressure) && pressure > 0
      ? { pressure: Math.max(0, Math.min(1, pressure)) }
      : {}),
  };
}

import { describe, expect, it } from "vitest";
import { createSafeStrokePoint, isValidCoalescedStrokeSamples } from "./stroke-points";

describe("freehand stroke sample safety", () => {
  it("uses a consistent event timestamp origin and creates non-negative elapsed time", () => {
    expect(createSafeStrokePoint({ x: 10, y: 20, timeStamp: 105, pressure: 0.4 }, 100, 0))
      .toEqual({ x: 10, y: 20, t: 5, pressure: 0.4 });
  });

  it("keeps elapsed time monotonic when a parent event timestamp moves backwards", () => {
    expect(createSafeStrokePoint({ x: 12, y: 22, timeStamp: 98 }, 100, 7))
      .toEqual({ x: 12, y: 22, t: 7 });
  });

  it("rejects non-finite canvas coordinates", () => {
    expect(createSafeStrokePoint({ x: Number.NaN, y: 1, timeStamp: 110 }, 100, 0)).toBeNull();
    expect(createSafeStrokePoint({ x: 1, y: Number.POSITIVE_INFINITY, timeStamp: 110 }, 100, 0)).toBeNull();
  });

  it("clamps finite pressure to the schema range and omits invalid pressure", () => {
    expect(createSafeStrokePoint({ x: 1, y: 2, timeStamp: 110, pressure: 1.4 }, 100, 0)?.pressure).toBe(1);
    expect(createSafeStrokePoint({ x: 1, y: 2, timeStamp: 110, pressure: -0.2 }, 100, 0)?.pressure).toBeUndefined();
    expect(createSafeStrokePoint({ x: 1, y: 2, timeStamp: 110, pressure: Number.NaN }, 100, 0)?.pressure).toBeUndefined();
  });

  it("accepts finite coalesced samples in timestamp order", () => {
    expect(isValidCoalescedStrokeSamples([
      { x: 1, y: 2, timeStamp: 105 },
      { x: 2, y: 3, timeStamp: 108 },
    ], 100, 4)).toBe(true);
  });

  it("rejects zero, backwards, out-of-order and non-finite coalesced samples", () => {
    expect(isValidCoalescedStrokeSamples([{ x: 1, y: 2, timeStamp: 0 }], 100, 0)).toBe(false);
    expect(isValidCoalescedStrokeSamples([{ x: 1, y: 2, timeStamp: 99 }], 100, 0)).toBe(false);
    expect(isValidCoalescedStrokeSamples([
      { x: 1, y: 2, timeStamp: 108 },
      { x: 2, y: 3, timeStamp: 106 },
    ], 100, 0)).toBe(false);
    expect(isValidCoalescedStrokeSamples([{ x: Number.NaN, y: 2, timeStamp: 105 }], 100, 0)).toBe(false);
  });
});

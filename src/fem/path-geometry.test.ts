import { describe, expect, it } from "vitest";
import { samplePolylinePath } from "./path-geometry";

describe("polyline path sampling", () => {
  it("samples uniformly by cumulative arc length across unequal segments", () => {
    const samples = samplePolylinePath([
      { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }
    ], 5);
    expect(samples.map(sample => sample.distance)).toEqual([0, 1, 2, 3, 4]);
    expect(samples.map(({ x, y }) => [x, y])).toEqual([
      [0, 0], [1, 0], [2, 0], [3, 0], [3, 1]
    ]);
  });

  it("retains vertices and handles zero-length intermediate segments", () => {
    const samples = samplePolylinePath([
      { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 2 }
    ], 3);
    expect(samples.map(({ x, y }) => [x, y])).toEqual([[0, 0], [0, 1], [0, 2]]);
  });

  it("supports a zero-length path without producing non-finite samples", () => {
    const samples = samplePolylinePath([{ x: 2, y: 3 }, { x: 2, y: 3 }], 4);
    expect(samples).toHaveLength(4);
    expect(samples.every(sample => sample.distance === 0 && sample.x === 2 && sample.y === 3)).toBe(true);
  });

  it("rejects invalid vertices and sample counts", () => {
    expect(() => samplePolylinePath([{ x: 0, y: 0 }], 2)).toThrow(/2 and 100 vertices/);
    expect(() => samplePolylinePath([{ x: 0, y: 0 }, { x: Number.NaN, y: 1 }], 2)).toThrow(/finite coordinates/);
    expect(() => samplePolylinePath([{ x: 0, y: 0 }, { x: 1, y: 0 }], 1002)).toThrow(/2 and 1001 samples/);
  });
});

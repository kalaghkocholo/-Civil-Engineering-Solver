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
    expect(() => samplePolylinePath([{ x: 0, y: 0 }], 2)).toThrow(/2 and 1001 vertices/);
    expect(() => samplePolylinePath([{ x: 0, y: 0 }, { x: Number.NaN, y: 1 }], 2)).toThrow(/finite coordinates/);
    expect(() => samplePolylinePath([{ x: 0, y: 0 }, { x: 1, y: 0 }], 1002)).toThrow(/2 and 1001 samples/);
  });
});


describe("curved path arc-length sampling", () => {
  it("approximates a quarter-circle length and retains exact arc endpoints", async () => {
    const { sampleCircularArcPath } = await import("./path-geometry");
    const samples = sampleCircularArcPath({
      center: { x: 0, y: 0 }, radius: 2,
      startAngle: 0, endAngle: Math.PI / 2
    }, 101, 1e-5);
    expect(samples[0].x).toBeCloseTo(2, 10);
    expect(samples[0].y).toBeCloseTo(0, 10);
    expect(samples.at(-1)!.x).toBeCloseTo(0, 10);
    expect(samples.at(-1)!.y).toBeCloseTo(2, 10);
    expect(samples.at(-1)!.distance).toBeCloseTo(Math.PI, 4);
    expect(samples.every((sample, index) => index === 0
      || sample.distance > samples[index - 1].distance)).toBe(true);
  });

  it("supports clockwise and half-circle sweeps", async () => {
    const { sampleCircularArcPath } = await import("./path-geometry");
    const clockwise = sampleCircularArcPath({
      center: { x: 0, y: 0 }, radius: 1,
      startAngle: 0, endAngle: -Math.PI / 2, clockwise: true
    }, 3);
    expect(clockwise.at(-1)!.x).toBeCloseTo(0, 10);
    expect(clockwise.at(-1)!.y).toBeCloseTo(-1, 10);
    const half = sampleCircularArcPath({
      center: { x: 1, y: 2 }, radius: 3,
      startAngle: 0, endAngle: Math.PI
    }, 5);
    expect(half.at(-1)!.distance).toBeCloseTo(3 * Math.PI, 3);
    expect(half.at(-1)!.x).toBeCloseTo(-2, 10);
    expect(half.at(-1)!.y).toBeCloseTo(2, 10);
  });

  it("samples a straight cubic Bézier exactly by physical distance", async () => {
    const { sampleCubicBezierPath } = await import("./path-geometry");
    const samples = sampleCubicBezierPath({
      points: [
        { x: 0, y: 0 }, { x: 1, y: 0 },
        { x: 2, y: 0 }, { x: 3, y: 0 }
      ]
    }, 4);
    expect(samples.map(sample => sample.x)).toEqual([0, 1, 2, 3]);
    expect(samples.map(sample => sample.distance)).toEqual([0, 1, 2, 3]);
  });

  it("adaptively approximates a curved cubic and spaces samples by arc length", async () => {
    const { sampleCubicBezierPath } = await import("./path-geometry");
    const samples = sampleCubicBezierPath({
      points: [
        { x: 0, y: 0 }, { x: 0, y: 2 },
        { x: 2, y: 2 }, { x: 2, y: 0 }
      ]
    }, 9, 1e-5);
    expect(samples[0]).toMatchObject({ x: 0, y: 0, distance: 0 });
    expect(samples.at(-1)!.x).toBeCloseTo(2, 10);
    expect(samples.at(-1)!.y).toBeCloseTo(0, 10);
    const increments = samples.slice(1).map((sample, index) => sample.distance - samples[index].distance);
    expect(Math.max(...increments) - Math.min(...increments)).toBeLessThan(1e-10);
    expect(samples.some(sample => sample.y > 1.4)).toBe(true);
    expect(samples.at(-1)!.distance).toBeGreaterThan(3);
  });

  it("rejects invalid radii, angles, control points, tolerances and sample counts", async () => {
    const { sampleCircularArcPath, sampleCubicBezierPath } = await import("./path-geometry");
    expect(() => sampleCircularArcPath({
      center: { x: 0, y: 0 }, radius: 0, startAngle: 0, endAngle: 1
    }, 10)).toThrow(/radius must be finite and positive/);
    expect(() => sampleCircularArcPath({
      center: { x: 0, y: 0 }, radius: 1, startAngle: Number.NaN, endAngle: 1
    }, 10)).toThrow(/angles must be finite/);
    expect(() => sampleCircularArcPath({
      center: { x: 0, y: 0 }, radius: 1, startAngle: 0, endAngle: 1
    }, 10, 0)).toThrow(/tolerance/);
    expect(() => sampleCubicBezierPath({
      points: [
        { x: 0, y: 0 }, { x: 1, y: Number.POSITIVE_INFINITY },
        { x: 2, y: 0 }, { x: 3, y: 0 }
      ]
    }, 10)).toThrow(/finite coordinates/);
    expect(() => sampleCubicBezierPath({
      points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }]
    }, 1)).toThrow(/2 and 1001 samples/);
  });
});


  it("preserves collinear Bezier backtracking instead of collapsing to its chord", async () => {
    const { sampleCubicBezierPath } = await import("./path-geometry");
    const samples = sampleCubicBezierPath({
      points: [
        { x: 0, y: 0 }, { x: 2, y: 0 },
        { x: -2, y: 0 }, { x: 1, y: 0 }
      ]
    }, 21, 1e-5);
    expect(samples.at(-1)!.distance).toBeGreaterThan(1);
    expect(samples.some(sample => sample.x < 0)).toBe(true);
  });

  it("handles a fully degenerate cubic and reports unattainable tolerances", async () => {
    const { sampleCubicBezierPath } = await import("./path-geometry");
    const point = { x: 4, y: -2 };
    const degenerate = sampleCubicBezierPath({ points: [point, point, point, point] }, 5);
    expect(degenerate.every(sample => sample.x === 4 && sample.y === -2 && sample.distance === 0)).toBe(true);
    expect(() => sampleCubicBezierPath({
      points: [
        { x: 0, y: 0 }, { x: 0, y: 1 },
        { x: 1, y: 1 }, { x: 1, y: 0 }
      ]
    }, 10, 1e-30)).toThrow(/could not meet the requested tolerance/);
  });

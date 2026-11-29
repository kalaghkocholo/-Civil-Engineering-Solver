import { describe, expect, it } from "vitest";
import { computeObservedOrder } from "./observed-order";

describe("observed order of convergence", () => {
  it("recovers a second-order rate from a clean three-level sequence", () => {
    const result = computeObservedOrder([0.5, 0.25, 0.125], [0.04, 0.01, 0.0025]);
    expect(result.order).toBeCloseTo(2, 12);
    expect(result.rSquared).toBeCloseTo(1, 12);
    expect(result.levels).toBe(3);
    expect(result.fittedErrors).toHaveLength(3);
  });

  it("fits more than three levels and reports fit quality without asserting monotonic error", () => {
    const result = computeObservedOrder([1, 0.5, 0.25, 0.125], [0.2, 0.061, 0.015, 0.004]);
    expect(result.order).toBeGreaterThan(1);
    expect(result.order).toBeLessThan(3);
    expect(result.rSquared).toBeGreaterThan(0.98);
  });

  it("requires at least three paired levels", () => {
    expect(() => computeObservedOrder([1, 0.5], [0.2, 0.1])).toThrow(/at least three/);
    expect(() => computeObservedOrder([1, 0.5, 0.25], [0.2, 0.1])).toThrow(/at least three/);
  });

  it("rejects non-positive, non-finite or non-refining inputs", () => {
    expect(() => computeObservedOrder([1, 0.5, 0.25], [0.2, 0, 0.01])).toThrow(/strictly positive/);
    expect(() => computeObservedOrder([1, 0.5, 0.25], [0.2, Number.NaN, 0.01])).toThrow(/strictly positive/);
    expect(() => computeObservedOrder([1, 0.5, 0.5], [0.2, 0.1, 0.05])).toThrow(/strictly decrease/);
    expect(() => computeObservedOrder([1, 0.5, 0.25], [0.2, 0.1, Infinity])).toThrow(/strictly positive/);
  });

  it("does not report a non-finite fit for very narrow but representable refinement ranges", () => {
    const result = computeObservedOrder([1, 0.999, 0.998], [0.1, 0.0998, 0.0996]);
    expect(Number.isFinite(result.order)).toBe(true);
    expect(Number.isFinite(result.rSquared)).toBe(true);
  });
});

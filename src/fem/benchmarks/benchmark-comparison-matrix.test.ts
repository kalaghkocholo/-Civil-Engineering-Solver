import { describe, expect, it } from "vitest";
import { BENCHMARK_COMPARISON_MATRIX, getBenchmarkComparisonDefinition } from "./benchmark-comparison-matrix";

describe("problem-specific benchmark comparison matrix", () => {
  it("registers the four benchmark families exactly once", () => {
    const ids = BENCHMARK_COMPARISON_MATRIX.map(item => item.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "kirsch-circular-hole", "inglis-elliptical-hole",
      "l-shape-reentrant-corner", "two-material-interface-patch"
    ]);
  });
  it("does not claim adaptive evidence where no paired study exists", () => {
    expect(getBenchmarkComparisonDefinition("kirsch-circular-hole").adaptiveComparison)
      .toBe("multi-cycle-global-vs-critical-zone");
    expect(getBenchmarkComparisonDefinition("inglis-elliptical-hole").adaptiveComparison)
      .toBe("multi-cycle-global-vs-critical-zone");
    expect(getBenchmarkComparisonDefinition("l-shape-reentrant-corner").adaptiveComparison)
      .toBe("not-yet-implemented");
    expect(getBenchmarkComparisonDefinition("two-material-interface-patch").adaptiveComparison)
      .toBe("not-applicable-to-patch-test");
  });
  it("keeps each family QoI, reference, fair-comparison requirements and limitations explicit", () => {
    for (const item of BENCHMARK_COMPARISON_MATRIX) {
      expect(item.quantityOfInterest.length).toBeGreaterThan(20);
      expect(item.independentReference.length).toBeGreaterThan(20);
      expect(item.fairComparisonRequirements.length).toBeGreaterThan(0);
      expect(item.exclusions.length).toBeGreaterThan(0);
    }
    expect(getBenchmarkComparisonDefinition("inglis-elliptical-hole").quantityOfInterest)
      .toMatch(/exact fixed physical/);
    expect(getBenchmarkComparisonDefinition("inglis-elliptical-hole").exclusions.join(" "))
      .toMatch(/nearest-Gauss location bias/);
    expect(getBenchmarkComparisonDefinition("l-shape-reentrant-corner").quantityOfInterest)
      .toMatch(/nonzero radii/);
    expect(getBenchmarkComparisonDefinition("two-material-interface-patch").exclusions.join(" "))
      .toMatch(/excludes material interfaces/);
  });
  it("does not create a misleading universal scalar ranking", () => {
    expect(BENCHMARK_COMPARISON_MATRIX.some(x => x.validationClass === "asymptotic-diagnostic")).toBe(true);
    expect(BENCHMARK_COMPARISON_MATRIX.some(x => x.validationClass === "manufactured-patch-verification")).toBe(true);
  });
});

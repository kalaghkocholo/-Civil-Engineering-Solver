import { describe, expect, it } from "vitest";
import { runQ8MmsStudy } from "./q8-mms";

describe("Q8 manufactured-solution stress verification", () => {
  it("compares the computed stress field with an exact plane-stress solution on multiple meshes", () => {
    const study = runQ8MmsStudy([
      { divisionsX: 4, divisionsY: 4 },
      { divisionsX: 8, divisionsY: 8 },
      { divisionsX: 12, divisionsY: 12 }
    ]);
    expect(study.assumptions.formulation).toBe("plane-stress");
    expect(study.assumptions.bodyForce).toContain("zero");
    expect(study.rows).toHaveLength(3);
    expect(study.stressErrorLogLogFit.sampleCount).toBe(3);
    for (const row of study.rows) {
      expect(row.nodes).toBeGreaterThan(0);
      expect(row.elements).toBe(row.divisionsX * row.divisionsY);
      expect(row.nodalDofs).toBe(row.nodes * 2);
      expect(row.solverDofs).toBeGreaterThan(0);
      expect(row.stressRelativeL2Error3x3).toBeGreaterThanOrEqual(0);
      expect(row.stressRelativeL2Error5x5).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.stressRelativeL2Error3x3)).toBe(true);
      expect(Number.isFinite(row.stressRelativeL2Error5x5)).toBe(true);
      expect(Number.isFinite(row.quadratureRelativeDifference)).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(row.freeDofResidual).toBeLessThan(1e-5);
      expect(row.maximumInverseMappingResidual).toBeLessThan(1e-8);
      expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
    }
    for (const row of study.rows.slice(1)) {
      expect(row.refinementRatio).toBeGreaterThan(1);
      if (row.stressObservedOrder !== null) expect(Number.isFinite(row.stressObservedOrder)).toBe(true);
    }
  });

  it("rejects invalid and non-increasing mesh sequences", () => {
    expect(() => runQ8MmsStudy([{ divisionsX: 2, divisionsY: 2 }, { divisionsX: 4, divisionsY: 4 }]))
      .toThrow(/at least three/);
    expect(() => runQ8MmsStudy([
      { divisionsX: 4, divisionsY: 4 },
      { divisionsX: 4, divisionsY: 8 },
      { divisionsX: 8, divisionsY: 8 }
    ])).toThrow(/strictly increasing/);
    expect(() => runQ8MmsStudy([
      { divisionsX: 4, divisionsY: 4 },
      { divisionsX: 0, divisionsY: 8 },
      { divisionsX: 8, divisionsY: 8 }
    ])).toThrow(/positive integers/);
  });
});

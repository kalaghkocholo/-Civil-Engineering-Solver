import { describe, expect, it } from "vitest";
import { runQ4CantileverStudy } from "./q4-cantilever";

describe("Q4 cantilever bending benchmark", () => {
  it("runs dense and sparse mesh resolutions with force-balance and resource diagnostics", () => {
    const study = runQ4CantileverStudy([
      { divisionsX: 12, divisionsY: 4 },
      { divisionsX: 24, divisionsY: 8 },
      { divisionsX: 36, divisionsY: 12 }
    ]);
    expect(study.assumptions.reference).toBe("Timoshenko beam approximation");
    expect(study.rows).toHaveLength(2);
    expect(study.rows[0].solver).toBe("dense-direct");
    expect(study.rows[1].solver).toBe("sparse-ic0-pcg");
    for (const row of study.rows) {
      expect(row.maximumElementEdgeLength).toBeGreaterThan(0);
      expect(row.tipDeflection).toBeGreaterThan(0);
      expect(row.analyticalTimoshenkoDeflection).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeDeflectionError)).toBe(true);
      expect(row.forceBalance).toBeLessThan(1e-5);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(row.meshQuality.minScaledJacobian).toBeGreaterThan(0);
      expect(row.meshQuality.maxAspectRatio).toBeGreaterThanOrEqual(1);
      expect(row.meshQuality.maxSkewness).toBeGreaterThanOrEqual(0);
      expect(row.meshQuality.warningCount).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.elapsedMs)).toBe(true);
      expect(row.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(row.structuralStiffnessNnzUpperBound).toBeGreaterThan(0);
      expect(row.numericPayloadBytesLowerBound).toBe(row.structuralStiffnessNnzUpperBound * 12);
    }
    expect(study.rows[1].maximumElementEdgeLength).toBeLessThan(study.rows[0].maximumElementEdgeLength);
    expect(study.rows[2].maximumElementEdgeLength).toBeLessThan(study.rows[1].maximumElementEdgeLength);
    expect(study.rows[0].tipDeflectionRelativeChangeFromPrevious).toBeNull();
    expect(Number.isFinite(study.rows[1].tipDeflectionRelativeChangeFromPrevious)).toBe(true);
    expect(Number.isFinite(study.rows[2].tipDeflectionRelativeChangeFromPrevious)).toBe(true);
    expect(study.rows[1].relativeResidual).toBeLessThanOrEqual(1e-8);
    // No monotonic-convergence assertion: locking and end effects must be studied, not assumed away.
  });

  it("rejects odd through-thickness subdivisions and invalid beam data", () => {
    expect(() => runQ4CantileverStudy([
      { divisionsX: 4, divisionsY: 3 },
      { divisionsX: 8, divisionsY: 4 }
    ])).toThrow(/even Y division/);
    expect(() => runQ4CantileverStudy([
      { divisionsX: 4, divisionsY: 4 },
      { divisionsX: 8, divisionsY: 8 }
    ], { youngsModulus: 0 })).toThrow(/positive dimensions/);
  });
});

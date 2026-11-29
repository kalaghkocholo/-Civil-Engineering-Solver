import { describe, expect, it } from "vitest";
import { runQ4SparseSolverComparison } from "./q4-sparse-solver-comparison";

describe("Q4 sparse PCG versus direct Cholesky benchmark", () => {
  it("compares IC(0)-PCG and sparse Cholesky on matching SPD fixtures", () => {
    const rows = runQ4SparseSolverComparison([8, 10], { repetitions: 1 });
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.totalDofs).toBe(row.nodes * 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.pcg.preconditioner).toBe("incomplete-cholesky-zero-fill-pcg");
      expect(row.sparseDirect.preconditioner).toBe("sparse-direct-cholesky");
      expect(row.pcg.iterations).toBeGreaterThan(0);
      expect(row.sparseDirect.iterations).toBe(0);
      expect(row.pcg.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.sparseDirect.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.pcg.freeDofResidual).toBeLessThan(1e-3);
      expect(row.sparseDirect.freeDofResidual).toBeLessThan(1e-3);
      expect(row.pcg.forceBalance).toBeLessThan(1e-3);
      expect(row.sparseDirect.forceBalance).toBeLessThan(1e-3);
      expect(row.pcg.normalizedForceBalance).toBeLessThanOrEqual(1e-8);
      expect(row.sparseDirect.normalizedForceBalance).toBeLessThanOrEqual(1e-8);
      expect(row.pcg.momentBalance).toBeLessThan(1e-3);
      expect(row.sparseDirect.momentBalance).toBeLessThan(1e-3);
      expect(row.pcg.normalizedMomentBalance).toBeLessThanOrEqual(1e-8);
      expect(row.sparseDirect.normalizedMomentBalance).toBeLessThanOrEqual(1e-8);
      expect(row.pcg.factorNonzeros).toBeNull();
      expect(row.sparseDirect.factorNonzeros).toBeGreaterThan(0);
      expect(row.sparseDirect.fillInNonzeros).toBeGreaterThanOrEqual(0);
      expect(row.qoiRelativeDifference).toBeLessThanOrEqual(1e-6);
      expect(row.maximumDisplacementDifference).toBeLessThan(1e-8);
      expect(row.maximumReactionDifference).toBeLessThan(1e-3);
      expect(row.pcg.timingSamples).toBe(1);
      expect(row.sparseDirect.timingSamples).toBe(1);
    }
  }, 90_000);

  it("rejects invalid benchmark configurations", () => {
    expect(() => runQ4SparseSolverComparison([])).toThrow(/unique even integer/);
    expect(() => runQ4SparseSolverComparison([8, 8])).toThrow(/unique even integer/);
    expect(() => runQ4SparseSolverComparison([7])).toThrow(/unique even integer/);
    expect(() => runQ4SparseSolverComparison([8], { repetitions: 0 })).toThrow(/repetitions must be an integer/);
  });
});

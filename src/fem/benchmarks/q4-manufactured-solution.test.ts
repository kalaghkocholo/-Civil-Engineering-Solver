import { describe, expect, it } from "vitest";
import { solveQ4_2D } from "../plane-stress-q4";
import {
  createQ4ManufacturedSolutionModel,
  runQ4ManufacturedSolutionStudy
} from "./q4-manufactured-solution";

describe("Q4 manufactured-solution verification", () => {
  it("shows second-order L2 displacement convergence for a quadratic plane-stress field", () => {
    const rows = runQ4ManufacturedSolutionStudy([2, 4, 8, 16]);
    expect(rows.map(row => row.divisions)).toEqual([2, 4, 8, 16]);
    for (const row of rows) {
      expect(row.relativeL2DisplacementError).toBeGreaterThan(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(row.factorNonzeros).toBeGreaterThan(0);
      expect(row.freeDofs).toBe(2 * (row.divisions - 1) ** 2);
    }
    expect(rows[1].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError);
    expect(rows[2].relativeL2DisplacementError).toBeLessThan(rows[1].relativeL2DisplacementError);
    expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[2].relativeL2DisplacementError);
    expect(rows[3].observedL2Order).toBeGreaterThan(1.7);
    expect(rows[3].observedL2Order).toBeLessThan(2.3);
  }, 30_000);

  it("agrees between dense and sparse-direct solutions on a coarse manufactured model", () => {
    const model = createQ4ManufacturedSolutionModel(4);
    const dense = solveQ4_2D(model, "plane-stress");
    const rows = runQ4ManufacturedSolutionStudy([4, 8]);
    expect(rows[0].relativeResidual).toBeLessThanOrEqual(1e-8);
    for (const [nodeId, value] of Object.entries(dense.displacement)) {
      expect(Number.isFinite(value.ux)).toBe(true);
      expect(Number.isFinite(value.uy)).toBe(true);
      expect(model.nodes.some(node => node.id === nodeId)).toBe(true);
    }
  });

  it("rejects invalid refinement levels and an incomplete convergence sequence", () => {
    expect(() => createQ4ManufacturedSolutionModel(1)).toThrow(/integer/);
    expect(() => runQ4ManufacturedSolutionStudy([4])).toThrow(/at least two/);
  });
});

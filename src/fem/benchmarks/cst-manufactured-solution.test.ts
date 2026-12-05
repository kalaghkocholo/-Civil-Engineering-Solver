import { describe, expect, it } from "vitest";
import { solveCST2D } from "../plane-stress-cst";
import { solveCST2DSparse } from "../plane-stress-cst-sparse";
import {
  createCSTManufacturedSolutionModel,
  runCSTManufacturedSolutionStudy
} from "./cst-manufactured-solution";

describe("CST manufactured-solution verification", () => {
  it("shows second-order L2 displacement convergence for a quadratic plane-stress field", () => {
    const rows = runCSTManufacturedSolutionStudy([2, 4, 8, 16]);
    expect(rows.map(row => row.divisions)).toEqual([2, 4, 8, 16]);
    for (const row of rows) {
      expect(row.relativeL2DisplacementError).toBeGreaterThan(0);
      expect(row.relativeStrainEnergyError).toBeGreaterThan(0);
      expect(row.relativeTensorStrainL2Error).toBeGreaterThan(0);
      expect(row.relativeTensorStressL2Error).toBeGreaterThan(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(row.forceBalanceReference).toBeGreaterThan(0);
      expect(row.relativeForceBalance).not.toBeNull();
      expect(Number.isFinite(row.relativeForceBalance)).toBe(true);
      expect(row.relativeForceBalance!).toBeLessThanOrEqual(1e-10);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
      expect(row.iterations).toBeGreaterThan(0);
      expect(row.freeDofs).toBe(2 * (row.divisions - 1) ** 2);
    }
    expect(rows[1].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError);
    expect(rows[2].relativeL2DisplacementError).toBeLessThan(rows[1].relativeL2DisplacementError);
    expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[2].relativeL2DisplacementError);
    expect(rows[3].observedL2Order).toBeGreaterThan(1.7);
    expect(rows[3].observedL2Order).toBeLessThan(2.3);
  }, 30_000);

  it("shows second-order L2 convergence in plane strain", () => {
    const rows = runCSTManufacturedSolutionStudy([2, 4, 8, 16], "plane-strain");
    expect(rows[3].observedL2Order).toBeGreaterThan(1.7);
    expect(rows[3].observedL2Order).toBeLessThan(2.3);
    expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError / 50);
    expect(rows.every(row => row.relativeResidual <= 1e-8 && row.forceBalance < 1e-8
      && row.relativeForceBalance !== null && row.relativeForceBalance <= 1e-10)).toBe(true);
  }, 30_000);

  it("reports four-level distorted-mesh MMS norms for CST in plane stress and plane strain", () => {
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
      const rows = runCSTManufacturedSolutionStudy([4, 8, 16, 32], formulation, 0.1);
      expect(rows.map(row => row.divisions)).toEqual([4, 8, 16, 32]);
      for (const row of rows) {
        expect(row.relativeL2DisplacementError).toBeGreaterThan(0);
        expect(row.relativeStrainEnergyError).toBeGreaterThan(0);
        expect(row.relativeTensorStrainL2Error).toBeGreaterThan(0);
        expect(row.relativeTensorStressL2Error).toBeGreaterThan(0);
        expect(Number.isFinite(row.relativeL2DisplacementError)).toBe(true);
        expect(Number.isFinite(row.relativeStrainEnergyError)).toBe(true);
        expect(Number.isFinite(row.relativeTensorStrainL2Error)).toBe(true);
        expect(Number.isFinite(row.relativeTensorStressL2Error)).toBe(true);
        expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
        expect(row.relativeForceBalance!).toBeLessThanOrEqual(1e-10);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
      }
      expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError);
      expect(rows[3].relativeStrainEnergyError).toBeLessThan(rows[0].relativeStrainEnergyError);
      expect(rows[3].relativeTensorStressL2Error).toBeLessThan(rows[0].relativeTensorStressL2Error);
      console.info("CST_MMS_DISTORTED_" + formulation + "=" + JSON.stringify(rows));
    }
  }, 30_000);

  it("cross-checks dense and sparse CST displacements and reactions in both formulations", () => {
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
    const model = createCSTManufacturedSolutionModel(4, formulation);
    const dense = solveCST2D(model, formulation);
    const sparse = solveCST2DSparse(model, formulation, { tolerance: 1e-10 });
    for (const [nodeId, value] of Object.entries(dense.displacement)) {
      expect(Math.abs(value.ux - sparse.displacement[nodeId].ux)).toBeLessThan(1e-8);
      expect(Math.abs(value.uy - sparse.displacement[nodeId].uy)).toBeLessThan(1e-8);
      expect(Math.abs(dense.reactions[nodeId].rx - sparse.reactions[nodeId].rx)).toBeLessThan(1e-8);
      expect(Math.abs(dense.reactions[nodeId].ry - sparse.reactions[nodeId].ry)).toBeLessThan(1e-8);
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-8);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(dense.momentBalance.residual)).toBeLessThan(1e-8);
    expect(Math.abs(sparse.momentBalance.residual)).toBeLessThan(1e-8);
    }
  });

  it("rejects invalid refinement levels and an incomplete convergence sequence", () => {
    expect(() => createCSTManufacturedSolutionModel(1)).toThrow(/integer/);
    expect(() => runCSTManufacturedSolutionStudy([4])).toThrow(/strictly increasing/);
    expect(() => runCSTManufacturedSolutionStudy([4, 2])).toThrow(/strictly increasing/);
    expect(() => runCSTManufacturedSolutionStudy([4, 4])).toThrow(/strictly increasing/);
  });
});

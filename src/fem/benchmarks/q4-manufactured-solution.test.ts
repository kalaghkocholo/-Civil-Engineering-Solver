import { describe, expect, it } from "vitest";
import { solveQ4_2D } from "../plane-stress-q4";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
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
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
      expect(row.factorNonzeros).toBeGreaterThan(0);
      expect(row.freeDofs).toBe(2 * (row.divisions - 1) ** 2);
      expect(row.exactStressErrorEnergy).toBeGreaterThan(0);
      expect(row.estimatorEnergy).toBeGreaterThan(0);
      expect(Number.isFinite(row.estimatorEffectivityIndex)).toBe(true);
      expect(row.estimatorEffectivityIndex).toBeGreaterThan(0);
      expect(row.elementEquilibriumResidualEnergy).toBeGreaterThan(0);
      expect(row.interiorTractionJumpResidualEnergy).toBeGreaterThan(0);
      expect(row.materialInterfaceTractionJumpResidualEnergy).toBe(0);
      expect(row.boundaryTractionResidualEnergy).toBe(0);
    }
    expect(rows[1].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError);
    expect(rows[2].relativeL2DisplacementError).toBeLessThan(rows[1].relativeL2DisplacementError);
    expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[2].relativeL2DisplacementError);
    expect(rows[3].observedL2Order).toBeGreaterThan(1.7);
    expect(rows[3].observedL2Order).toBeLessThan(2.3);
    console.info("Q4_MMS_RESIDUAL_EFFECTIVITY=" + JSON.stringify(rows.map(row => ({
      divisions: row.divisions,
      exactStressErrorEnergy: row.exactStressErrorEnergy,
      estimatorEnergy: row.estimatorEnergy,
      estimatorEffectivityIndex: row.estimatorEffectivityIndex,
      elementEquilibriumResidualEnergy: row.elementEquilibriumResidualEnergy,
      interiorTractionJumpResidualEnergy: row.interiorTractionJumpResidualEnergy
    }))));
  }, 30_000);

  it("measures residual-estimator effectivity on a four-level fixed-amplitude distorted Q4 mesh family", () => {
    // Four levels expose whether the observed trend has entered an asymptotic
    // regime instead of inferring convergence from only three mesh sizes.
    const rows = runQ4ManufacturedSolutionStudy([4, 8, 16, 32], "plane-stress", 0.1);
    expect(rows.map(row => row.divisions)).toEqual([4, 8, 16, 32]);
    for (const row of rows) {
      expect(row.relativeL2DisplacementError).toBeGreaterThan(0);
      expect(Number.isFinite(row.exactStressErrorEnergy)).toBe(true);
      expect(row.exactStressErrorEnergy).toBeGreaterThan(0);
      expect(Number.isFinite(row.estimatorEnergy)).toBe(true);
      expect(row.estimatorEnergy).toBeGreaterThan(0);
      expect(Number.isFinite(row.estimatorEffectivityIndex)).toBe(true);
      expect(row.estimatorEffectivityIndex).toBeGreaterThan(0);
      expect(row.elementEquilibriumResidualEnergy).toBeGreaterThan(0);
      expect(row.interiorTractionJumpResidualEnergy).toBeGreaterThan(0);
      expect(row.materialInterfaceTractionJumpResidualEnergy).toBe(0);
      expect(row.boundaryTractionResidualEnergy).toBe(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
    }
    expect(rows[2].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError);
    expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[2].relativeL2DisplacementError);
    expect(rows[3].exactStressErrorEnergy).toBeLessThan(rows[0].exactStressErrorEnergy);
    console.info("Q4_MMS_DISTORTED_RESIDUAL_EFFECTIVITY=" + JSON.stringify(rows.map(row => ({
      divisions: row.divisions,
      relativeL2DisplacementError: row.relativeL2DisplacementError,
      exactStressErrorEnergy: row.exactStressErrorEnergy,
      estimatorEnergy: row.estimatorEnergy,
      estimatorEffectivityIndex: row.estimatorEffectivityIndex,
      elementEquilibriumResidualEnergy: row.elementEquilibriumResidualEnergy,
      interiorTractionJumpResidualEnergy: row.interiorTractionJumpResidualEnergy
    }))));
  }, 30_000);

  it("shows second-order L2 convergence for plane strain with the Q4 B-bar formulation", () => {
    const rows = runQ4ManufacturedSolutionStudy([2, 4, 8, 16], "plane-strain");
    expect(rows[3].observedL2Order).toBeGreaterThan(1.7);
    expect(rows[3].observedL2Order).toBeLessThan(2.3);
    expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError / 50);
    expect(rows.every(row => row.relativeResidual <= 1e-8 && row.forceBalance < 1e-8)).toBe(true);
  }, 30_000);

  it("checks four-level distorted Q4 plane-strain MMS with B-bar", () => {
    const rows = runQ4ManufacturedSolutionStudy([4, 8, 16, 32], "plane-strain", 0.1);
    expect(rows.map(row => row.divisions)).toEqual([4, 8, 16, 32]);
    for (const row of rows) {
      expect(row.relativeL2DisplacementError).toBeGreaterThan(0);
      expect(row.exactStressErrorEnergy).toBeGreaterThan(0);
      expect(Number.isFinite(row.exactStressErrorEnergy)).toBe(true);
      expect(Number.isFinite(row.estimatorEffectivityIndex)).toBe(true);
      expect(row.estimatorEffectivityIndex).toBeGreaterThan(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
    }
    expect(rows[3].relativeL2DisplacementError).toBeLessThan(rows[0].relativeL2DisplacementError);
    expect(rows[3].exactStressErrorEnergy).toBeLessThan(rows[0].exactStressErrorEnergy);
    console.info("Q4_MMS_DISTORTED_PLANE_STRAIN_BBAR=" + JSON.stringify(rows));
  }, 30_000);

  it("agrees between dense and sparse-direct solutions in both plane formulations", () => {
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
    const model = createQ4ManufacturedSolutionModel(4, formulation);
    const dense = solveQ4_2D(model, formulation);
    const sparse = solveQ4_2DSparse(model, formulation, {
      linearSolver: "sparse-direct", ordering: "rcm"
    });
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
    expect(() => createQ4ManufacturedSolutionModel(1)).toThrow(/integer/);
    expect(() => runQ4ManufacturedSolutionStudy([4])).toThrow(/strictly increasing/);
    expect(() => runQ4ManufacturedSolutionStudy([4, 2])).toThrow(/strictly increasing/);
    expect(() => runQ4ManufacturedSolutionStudy([4, 4])).toThrow(/strictly increasing/);
    expect(() => createQ4ManufacturedSolutionModel(4, "plane-stress", -0.01)).toThrow(/distortion amplitude/);
    expect(() => runQ4ManufacturedSolutionStudy([4, 8], "plane-stress", 0.21)).toThrow(/distortion amplitude/);
  });
});

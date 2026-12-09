import { describe, expect, it } from "vitest";
import { runQ4LockingStudy } from "./q4-locking-study";

describe("Q4 locking evidence matrix", () => {
  it("compares standard, Pian-Sumihara and EAS5 Q4 on Cook, cantilever and cylinder matrices", () => {
    const report = runQ4LockingStudy();
    expect(report.schemaVersion).toBe(2);
    for (const formulation of [report.cookMembrane.standard, report.cookMembrane.pianSumihara, report.cookMembrane.eas5]) {
      expect(formulation.map(row => row.divisions)).toEqual([2, 4, 8, 16, 24, 30]);
      for (const row of formulation) {
        expect(row.tipUy).toBeGreaterThan(0);
        expect(Number.isFinite(row.upperRightUy)).toBe(true);
        expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
        expect(row.forceBalance).toBeLessThan(1e-8);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
        expect(row.factorNonzeros).toBeGreaterThan(0);
      }
    }
    expect(report.cantilevers.map(row => row.slendernessRatio)).toEqual([5, 10, 20, 50]);
    for (const study of report.cantilevers) {
      expect(study.reference).toBe("Timoshenko beam approximation");
      expect(study.standard).toHaveLength(3);
      expect(study.pianSumihara).toHaveLength(3);
      expect(study.eas5).toHaveLength(3);
      for (const [expectedFormulation, rows] of [["standard", study.standard], ["pian-sumihara", study.pianSumihara], ["eas5", study.eas5]] as const) for (const row of rows) {
        expect(row.elementFormulation).toBe(expectedFormulation);
        expect(row.tipDeflection).toBeGreaterThan(0);
        expect(Number.isFinite(row.relativeDeflectionError)).toBe(true);
        expect(row.forceBalance).toBeLessThan(1e-5);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
        expect(Number.isFinite(row.freeDofResidual)).toBe(true);
        expect(row.meshQuality.minScaledJacobian).toBeGreaterThan(0);
        expect(Number.isFinite(row.elapsedMs)).toBe(true);
        if (row.relativeResidual !== null) expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      }
    }
    for (const rows of [report.nearIncompressibleCylinder.standard, report.nearIncompressibleCylinder.pianSumihara, report.nearIncompressibleCylinder.eas5]) {
      expect(rows.map(row => row.radialDivisions)).toEqual([4, 8, 16, 24]);
      for (const row of rows) {
        expect(row.innerRadialDisplacement).toBeGreaterThan(0);
        expect(row.outerRadialDisplacement).toBeGreaterThan(0);
        expect(Number.isFinite(row.innerRelativeError)).toBe(true);
        expect(Number.isFinite(row.outerRelativeError)).toBe(true);
        expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
        expect(row.forceBalance).toBeLessThan(1e-5);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
        expect(row.solverIterations).toBeGreaterThan(0);
        expect(row.requestedPreconditioner).toBe("auto");
        expect(["incomplete-cholesky-zero-fill-pcg", "jacobi-preconditioned-conjugate-gradient"]).toContain(row.solverMethod);
      }
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i].innerRelativeError).toBeLessThan(rows[i - 1].innerRelativeError);
        expect(rows[i].outerRelativeError).toBeLessThan(rows[i - 1].outerRelativeError);
      }
      expect(rows[rows.length - 1].innerRelativeError).toBeLessThan(1e-3);
      expect(rows[rows.length - 1].outerRelativeError).toBeLessThan(1e-3);
      expect(rows.some(row => row.solverMethod === "incomplete-cholesky-zero-fill-pcg")).toBe(true);
      expect(rows.some(row => row.solverMethod === "jacobi-preconditioned-conjugate-gradient")).toBe(true);
      expect(rows.some(row => row.fallbackReason !== null)).toBe(true);
    }
    expect(report.nearIncompressibleCylinderPoissonSweep.map(row => row.poissonRatio)).toEqual([0.45, 0.49, 0.499]);
    for (const sweep of report.nearIncompressibleCylinderPoissonSweep) {
      for (const rows of [sweep.standard, sweep.pianSumihara, sweep.eas5]) {
        expect(rows).toHaveLength(2);
        for (const row of rows) {
          expect(row.poissonRatio).toBe(sweep.poissonRatio);
          expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
          expect(row.forceBalance).toBeLessThan(1e-5);
          expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
        }
      }
    }
    expect(report.limitations.some(value => value.includes("five-parameter enhanced-assumed-strain"))).toBe(true);
    expect(report.limitations.some(value => value.includes("EAS3 is not implemented"))).toBe(true);
  }, 180_000);
});

// Dedicated evidence workflow: intentionally excluded from the default CI test pass.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ4LockingStudy } from "./q4-locking-study";

const enabled = process.env.RUN_Q4_LOCKING_STUDY === "1";

describe("production Q4 locking evidence", () => {
  it.skipIf(!enabled)("records Cook membrane and slender cantilever convergence evidence", () => {
    const report = runQ4LockingStudy();
    const evidence = {
      schemaVersion: 2,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      report,
      interpretation: [
        "Cook membrane uses the canonical midpoint of the loaded edge; standard Q4, Pian-Sumihara Q1/PS and Simo-Rifai Q4E5 are compared on identical meshes.",
        "Cantilever studies compare to the 1D Timoshenko approximation and are diagnostic, not exact 2D elasticity solutions.",
        "Pian-Sumihara is a hybrid assumed-stress element; Q4E5 is a separate enhanced-assumed-strain formulation.",
        "Q4E5 stresses are constitutive values evaluated from the enhanced strain at the reporting Gauss points; no nodal extrapolation or stress smoothing is applied.",
        "Q4E5 enhanced strains use the element-center inverse-transpose Jacobian mapping and 3x3 quadrature for the quadratic fifth mode.",
        "Mesh quality, equilibrium and solver residuals are reported. No hourglass-control claim is made."
      ]
    };
    // Emit raw numerical evidence before assertions so failed gates remain diagnosable.
    console.log("Q4_LOCKING_EVIDENCE_JSON", JSON.stringify(evidence));
    for (const formulation of [report.cookMembrane.standard, report.cookMembrane.pianSumihara, report.cookMembrane.eas5]) {
      expect(formulation).toHaveLength(6);
      for (const row of formulation) {
        expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
        expect(row.forceBalance).toBeLessThan(1e-8);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
        expect(row.factorNonzeros).toBeGreaterThan(0);
      }
    }
    expect(report.cantilevers.map(study => study.slendernessRatio)).toEqual([5, 10, 20, 50]);
    for (const study of report.cantilevers) {
      expect(study.standard).toHaveLength(3);
      expect(study.pianSumihara).toHaveLength(3);
      expect(study.eas5).toHaveLength(3);
      for (const [expectedFormulation, rows] of [["standard", study.standard], ["pian-sumihara", study.pianSumihara], ["eas5", study.eas5]] as const) for (const row of rows) {
        expect(row.elementFormulation).toBe(expectedFormulation);
        expect(row.tipDeflection).toBeGreaterThan(0);
        expect(row.forceBalance).toBeLessThan(1e-5);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
        expect(row.freeDofResidual).toBeLessThan(1e-3);
        expect(row.meshQuality.minScaledJacobian).toBeGreaterThan(0);
        if (row.relativeResidual !== null) expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      }
    }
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
    for (const rows of [report.nearIncompressibleCylinder.standard, report.nearIncompressibleCylinder.pianSumihara, report.nearIncompressibleCylinder.eas5]) {
      expect(rows).toHaveLength(4);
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
        expect(row.solverMethod).toMatch(/conjugate-gradient|pcg/);
      }
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i].innerRelativeError).toBeLessThan(rows[i - 1].innerRelativeError);
        expect(rows[i].outerRelativeError).toBeLessThan(rows[i - 1].outerRelativeError);
      }
      expect(rows[3].innerRelativeError).toBeLessThan(1e-3);
      expect(rows[3].outerRelativeError).toBeLessThan(1e-3);
      expect(rows.some(row => row.solverMethod === "incomplete-cholesky-zero-fill-pcg")).toBe(true);
      expect(rows.some(row => row.solverMethod === "jacobi-preconditioned-conjugate-gradient")).toBe(true);
      expect(rows.some(row => row.fallbackReason !== null)).toBe(true);
    }
  }, 180_000);
});

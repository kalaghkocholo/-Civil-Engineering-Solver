declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ4LockingStudy } from "./q4-locking-study";

const enabled = process.env.RUN_Q4_LOCKING_STUDY === "1";

describe("production Q4 locking evidence", () => {
  it.skipIf(!enabled)("records Cook membrane and slender cantilever convergence evidence", () => {
    const report = runQ4LockingStudy();
    console.log("Q4_LOCKING_EVIDENCE_JSON", JSON.stringify({ schemaVersion: 1, gitCommit: process.env.GITHUB_SHA ?? "local", report }));
    expect(report.cookMembrane).toHaveLength(6);
    expect(report.cookMembrane[5].relativeErrorToReference).toBeLessThanOrEqual(0.02);
    for (const row of report.cookMembrane) {
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
      expect(row.factorNonzeros).toBeGreaterThan(0);
    }
    expect(report.cantilevers).toHaveLength(4);
    for (const study of report.cantilevers) {
      expect(study.rows).toHaveLength(3);
      for (const row of study.rows) {
        expect(row.tipDeflection).toBeGreaterThan(0);
        expect(row.forceBalance).toBeLessThan(1e-5);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
        expect(row.freeDofResidual).toBeLessThan(1e-3);
        expect(row.meshQuality.minScaledJacobian).toBeGreaterThan(0);
        if (row.relativeResidual !== null) expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      }
    }
    const evidence = {
      schemaVersion: 1,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      report,
      interpretation: [
        "Cook membrane uses the standard fully integrated plane-stress Q4 and a canonical reference tip displacement.",
        "Cantilever studies compare to the 1D Timoshenko approximation and are diagnostic, not exact 2D elasticity solutions.",
        "These studies characterize the existing formulation only; they do not validate an EAS, incompatible-mode or reduced-integration alternative.",
        "Mesh quality, equilibrium and solver residuals are reported. No hourglass-control claim is made."
      ]
    };
    console.log("Q4_LOCKING_EVIDENCE_JSON", JSON.stringify(evidence));
  }, 180_000);
});

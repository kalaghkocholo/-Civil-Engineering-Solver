import { describe, expect, it } from "vitest";
import { runMatchedDofQ4Q8CantileverStudy } from "./q4-q8-matched-dof-cantilever";

declare const process: { env: Record<string, string | undefined> };

describe("matched-DOF Q4 versus Q8 cantilever evidence", () => {
  it("compares displacement and Gauss-point stress errors under common physical conditions", () => {
    const study = runMatchedDofQ4Q8CantileverStudy();
    if (process.env.RUN_Q4_Q8_MATCHED_DOF === "1") {
      const evidence = {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        commit: process.env.GITHUB_SHA ?? "local",
        study
      };
      console.log("Q4_Q8_MATCHED_DOF_JSON " + JSON.stringify(evidence));
    }
    expect(study.reference).toBe("Timoshenko beam approximation");
    expect(study.stressReference).toBe("Euler-Bernoulli bending stress distribution");
    expect(study.rows).toHaveLength(3);
    for (const row of study.rows) {
      expect(row.q8.family).toBe("Q8");
      expect(row.q8.formulation).toBe("q8-isoparametric");
      expect(row.q8.nodalDofs).toBeGreaterThan(0);
      expect(row.q8.solverDofs).toBeGreaterThan(0);
      expect(row.formulationComparisons).toHaveLength(3);
      const q4Results = [row.q4Standard, row.q4PianSumihara, row.q4Eas5];
      expect(q4Results.map(result => result.formulation)).toEqual(["standard", "pian-sumihara", "eas5"]);
      for (const q4 of q4Results) {
        expect(q4.family).toBe("Q4");
        expect(q4.nodalDofs).toBe(row.q4Standard.nodalDofs);
        expect(q4.solverDofs).toBe(row.q4Standard.solverDofs);
      }
      for (const comparison of row.formulationComparisons) expect(comparison.dofGap).toBeLessThanOrEqual(0.04);
      for (const family of [...q4Results, row.q8]) {
        expect(family.tipDeflection).toBeGreaterThan(0);
        expect(family.relativeDeflectionError).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(family.stressRmsNormalizedError)).toBe(true);
        expect(Number.isFinite(family.stressMaximumNormalizedError)).toBe(true);
        expect(family.forceBalanceRelative).toBeLessThan(1e-8);
        expect(family.momentBalanceRelative).toBeLessThan(1e-8);
        expect(Number.isFinite(family.freeDofResidualRelative)).toBe(true);
        if (family.family === "Q8") {
          expect(family.solverMethod).toBe("q8-sparse-cholesky");
          expect(family.linearSolverRelativeResidual).toBeGreaterThanOrEqual(0);
        } else if (family.nodalDofs <= 300) {
          expect(family.solverMethod).toBe("dense-direct");
          expect(family.linearSolverRelativeResidual).toBeNull();
        } else {
          expect(family.solverMethod).toBe("sparse-direct");
          expect(family.linearSolverRelativeResidual).toBeGreaterThanOrEqual(0);
        }
      }
    }
    expect(study.assumptions.length).toBeGreaterThanOrEqual(3);
  });

  it("rejects invalid mesh pairs and empty studies", () => {
    expect(() => runMatchedDofQ4Q8CantileverStudy([])).toThrow(/at least one/);
    expect(() => runMatchedDofQ4Q8CantileverStudy([
      { q4: { divisionsX: 4, divisionsY: 3 }, q8: { divisionsX: 2, divisionsY: 2 } }
    ])).toThrow(/even Y/);
  });
});

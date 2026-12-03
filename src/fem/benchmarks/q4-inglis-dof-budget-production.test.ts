// Dedicated evidence workflow: intentionally excluded from the default CI test pass.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ4InglisDofBudgetStudy } from "./q4-inglis-dof-budget-study";

const enabled = process.env.RUN_INGLIS_DOF_BUDGET_PRODUCTION === "1";

describe("production Inglis achieved-DOF budget sweep", () => {
  it.skipIf(!enabled)("records a two-strategy achieved-DOF sweep as JSON", () => {
    const maxCycles = Number(process.env.INGLIS_MAX_CYCLES ?? "2");
    const maxDof = Number(process.env.INGLIS_MAX_DOF ?? "3500");
    if (!Number.isSafeInteger(maxCycles) || maxCycles < 1 || maxCycles > 5) throw new Error("INGLIS_MAX_CYCLES must be an integer from 1 to 5.");
    if (![3500, 5000, 8000].includes(maxDof)) throw new Error("INGLIS_MAX_DOF must be 3500, 5000 or 8000.");
    const budgetCaps = [1500, 2000, 2500, 3000, 3500, 4000, 5000, 6000, 7000, 8000].filter(cap => cap <= maxDof);
    const study = runQ4InglisDofBudgetStudy({
      budgetCaps, halfWidth: 6, circumferentialDivisions: 32, radialDivisions: 8,
      sampleOffsets: [0.1, 0.25, 0.5], maxCycles, maxBudgetGapFraction: 0.03
    });
    expect(study.globalCandidates.length).toBeGreaterThan(0);
    expect(study.criticalZoneCandidates.length).toBeGreaterThan(0);
    for (const row of [...study.globalCandidates, ...study.criticalZoneCandidates]) {
      expect(Number.isFinite(row.rmsNormalizedError)).toBe(true);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(row.forceBalanceRelative).toBeLessThan(1e-7);
      expect(row.iterations).toBeGreaterThan(0);
      expect(row.samples).toHaveLength(5);
      expect(row.samples.some(sample => sample.targetX === 1)).toBe(true);
      expect(Number.isFinite(row.apexStressConcentration)).toBe(true);
      expect(Number.isFinite(row.apexNormalizedError)).toBe(true);
      expect(Number.isFinite(row.nearApexGradient.normalizedAbsoluteError)).toBe(true);
      expect(row.samples.every(sample => sample.mappingResidual <= 1e-9 && Number.isFinite(sample.normalizedAbsoluteError))).toBe(true);
    }
    for (const pair of study.matchedPairs) expect(pair.dofGapFraction).toBeLessThanOrEqual(0.03);
    const report = {
      schemaVersion: 3, gitCommit: process.env.GITHUB_SHA ?? "local", study,
      limitations: [
        "Budget ceilings are applied to nominal nodal DOFs (2 × nodes); matched pairs are formed using actual final free reduced-system dimensions.",
        "The report separately records nodal DOFs, independent DOFs after MPC elimination, MPC-dependent DOFs, prescribed independent DOFs, and solver matrix dimension.",
        "The matching algorithm pairs only actually solved meshes and does not interpolate between them.",
        "The study uses one finite domain and one mesh family; domain and mesh sensitivity remain separate.",
        "The Inglis apex and near-apex secant gradient are included in each candidate QoI report; the gradient is not an exact point derivative.",
        "A 3% DOF gap tolerance is an operational matching rule, not mathematical equivalence of discretizations.",
        "The heuristic adaptive estimator is not a certified error bound; no independent-software validation or safety certification is claimed."
      ]
    };
    console.log("INGLIS_DOF_BUDGET_JSON", JSON.stringify(report));
  }, 120_000);
});

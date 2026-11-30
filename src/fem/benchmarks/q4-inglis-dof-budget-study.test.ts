import { describe, expect, it } from "vitest";
import {
  matchQ4InglisCandidatesByDof,
  runQ4InglisDofBudgetStudy,
  type Q4InglisDofBudgetCandidate
} from "./q4-inglis-dof-budget-study";

function candidate(strategy: Q4InglisDofBudgetCandidate["strategy"], dofs: number, budgetCap = dofs): Q4InglisDofBudgetCandidate {
  return {
    budgetCap, strategy, dofs, nodalDofs: dofs + 20, independentDofs: dofs + 10,
    mpcDependentDofs: 10, dirichletConstrainedDofs: 10,
    cyclesCompleted: 2, stopReason: "max-cycles",
    relativeResidual: 1e-10, forceBalanceRelative: 1e-10, iterations: 1,
    samples: [], rmsNormalizedError: 0.01, maximumNormalizedError: 0.02,
    apexStressConcentration: 5, apexNormalizedError: 0.01,
    nearApexGradient: { interval: 0.02, finiteElement: -1, analytical: -1.01, normalizedAbsoluteError: 0.01 }
  };
}

describe("Inglis achieved-DOF budget matching", () => {
  it("maximizes one-to-one matches within tolerance and minimizes total gap", () => {
    const result = matchQ4InglisCandidatesByDof(
      [1000, 2000, 3000].map(value => candidate("global-dorfler", value)),
      [1010, 1980, 3200].map(value => candidate("critical-zone-weighted", value)),
      0.02
    );
    expect(result.matchedPairs).toHaveLength(2);
    expect(result.matchedPairs[0].dofGapFraction).toBeCloseTo(10 / 1010);
    expect(result.matchedPairs[1].dofGapFraction).toBeCloseTo(20 / 2000);
    expect(result.unmatchedGlobal.map(row => row.dofs)).toEqual([3000]);
    expect(result.unmatchedCriticalZone.map(row => row.dofs)).toEqual([3200]);
  });

  it("deduplicates repeated achieved meshes and preserves the smallest ceiling", () => {
    const result = matchQ4InglisCandidatesByDof(
      [candidate("global-dorfler", 1800, 2200), candidate("global-dorfler", 1800, 2600)],
      [candidate("critical-zone-weighted", 1810, 2400)],
      0.02
    );
    expect(result.matchedPairs).toHaveLength(1);
    expect(result.matchedPairs[0].globalDorfler.budgetCap).toBe(2200);
  });

  it("rejects invalid matching tolerance and under-sized study configuration", () => {
    expect(() => matchQ4InglisCandidatesByDof([], [], 0.3)).toThrow(/gap fraction/);
    expect(() => runQ4InglisDofBudgetStudy({ budgetCaps: [1000] })).toThrow(/at least two/);
  });

  it("runs a small paired budget sweep and preserves exact-point sample diagnostics", () => {
    const study = runQ4InglisDofBudgetStudy({
      budgetCaps: [1500, 2000],
      halfWidth: 4,
      circumferentialDivisions: 16,
      radialDivisions: 4,
      sampleOffsets: [0.1, 0.25],
      maxCycles: 1,
      maxBudgetGapFraction: 0.1
    });
    expect(study.configuration.budgetCaps).toEqual([1500, 2000]);
    expect(study.globalCandidates.length).toBeGreaterThan(0);
    expect(study.criticalZoneCandidates.length).toBeGreaterThan(0);
    for (const row of [...study.globalCandidates, ...study.criticalZoneCandidates]) {
      expect(row.dofs).toBeGreaterThan(0);
      expect(row.independentDofs + row.mpcDependentDofs).toBe(row.nodalDofs);
      expect(row.dofs + row.dirichletConstrainedDofs).toBe(row.independentDofs);
      expect(row.samples).toHaveLength(4);
      expect(Number.isFinite(row.apexStressConcentration)).toBe(true);
      expect(Number.isFinite(row.apexNormalizedError)).toBe(true);
      expect(Number.isFinite(row.nearApexGradient.normalizedAbsoluteError)).toBe(true);
      expect(row.samples.every(sample =>
        Number.isFinite(sample.normalizedAbsoluteError) && sample.mappingResidual <= 1e-9
      )).toBe(true);
    }
    expect(study.matchedPairs.every(pair => pair.dofGapFraction <= 0.1)).toBe(true);
  });

});

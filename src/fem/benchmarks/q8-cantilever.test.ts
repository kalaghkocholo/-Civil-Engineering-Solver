import { describe, expect, it } from "vitest";
import { runQ8CantileverStudy } from "./q8-cantilever";

describe("Q8 cantilever analytical benchmark", () => {
  it("solves multiple conforming meshes and reports displacement and equilibrium evidence", () => {
    const study = runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 },
      { divisionsX: 4, divisionsY: 2 },
      { divisionsX: 8, divisionsY: 4 }
    ]);
    expect(study.assumptions.reference).toBe("Timoshenko beam approximation");
    expect(study.rows).toHaveLength(3);
    for (const row of study.rows) {
      expect(row.nodes).toBeGreaterThan(0);
      expect(row.elements).toBe(row.divisionsX * row.divisionsY);
      expect(row.nodalDofs).toBe(row.nodes * 2);
      expect(row.solverDofs).toBeGreaterThan(0);
      expect(row.tipDeflection).toBeGreaterThan(0);
      expect(row.analyticalTimoshenkoDeflection).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeDeflectionError)).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(row.freeDofResidual).toBeLessThan(1e-4);
    }
    expect(study.rows[2].relativeDeflectionError).toBeLessThan(study.rows[0].relativeDeflectionError);
    expect(study.rows[0].refinementRatioFromPrevious).toBeNull();
    expect(study.rows[0].observedOrderFromPrevious).toBeNull();
    for (const row of study.rows.slice(1)) {
      expect(row.refinementRatioFromPrevious).toBeGreaterThan(1);
      if (row.observedOrderFromPrevious !== null) expect(Number.isFinite(row.observedOrderFromPrevious)).toBe(true);
    }
  });

  it("rejects invalid resolutions and invalid material or load parameters", () => {
    expect(() => runQ8CantileverStudy([{ divisionsX: 2, divisionsY: 1 }])).toThrow(/at least two/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 }, { divisionsX: 0, divisionsY: 2 }
    ])).toThrow(/positive integer/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 }, { divisionsX: 4, divisionsY: 2 }
    ], { youngsModulus: 0 })).toThrow(/positive dimensions/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 4, divisionsY: 2 }, { divisionsX: 2, divisionsY: 1 }
    ])).toThrow(/ordered from coarse to fine/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 4, divisionsY: 2 }, { divisionsX: 4, divisionsY: 2 }
    ])).toThrow(/ordered from coarse to fine/);
  });
});

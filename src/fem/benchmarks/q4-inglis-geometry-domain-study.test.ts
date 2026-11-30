import { describe, expect, it } from "vitest";
import { runQ4InglisGeometryDomainStudy } from "./q4-inglis-geometry-domain-study";

describe("Inglis geometry/domain/discretization sensitivity", () => {
  it("builds three controlled families and reports solver evidence", () => {
    const study = runQ4InglisGeometryDomainStudy({
      circumferentialDivisions: 16,
      radialDivisions: 3,
      geometrySegmentLevels: [8],
      domainHalfWidths: [4],
      discretizationLevels: [{ circumferentialDivisions: 16, radialDivisions: 3 }],
      maxCycles: 1,
      maxDegreesOfFreedom: 1200
    });
    expect(study.schemaVersion).toBe(1);
    expect(study.cases).toHaveLength(3);
    expect(study.cases.map(item => item.family)).toEqual([
      "geometry-approximation", "finite-domain", "discretization"
    ]);
    for (const item of study.cases) {
      expect(item.solverDofs).toBeGreaterThan(0);
      expect(item.nodalDofs).toBeGreaterThanOrEqual(item.solverDofs);
      expect(item.cyclesCompleted).toBe(1);
      expect(item.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(item.forceBalanceRelative).toBeLessThan(1e-7);
      expect(Number.isFinite(item.apexNormalizedError)).toBe(true);
      expect(Number.isFinite(item.nearApexGradientNormalizedError)).toBe(true);
      expect(Number.isFinite(item.rmsNormalizedError)).toBe(true);
    }
    expect(study.controlledFactors.geometryApproximation).toMatch(/Fixed Q4 node\/element topology/);
    expect(study.controlledFactors.finiteDomain).toMatch(/vary only the square half-width/);
    expect(study.controlledFactors.discretization).toMatch(/vary circumferential and radial/);
  });

  it("rejects geometry segment counts that do not divide the fixed angular topology", () => {
    expect(() => runQ4InglisGeometryDomainStudy({
      circumferentialDivisions: 32, geometrySegmentLevels: [12],
      domainHalfWidths: [6], discretizationLevels: [{ circumferentialDivisions: 32, radialDivisions: 6 }]
    })).toThrow(/must divide/);
  });
});

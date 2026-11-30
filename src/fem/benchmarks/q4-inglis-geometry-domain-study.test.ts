import { describe, expect, it } from "vitest";
import { runQ4InglisGeometryDomainStudy } from "./q4-inglis-geometry-domain-study";

describe("Inglis geometry/domain/discretization sensitivity", () => {
  it("builds four controlled families and reports solver evidence", () => {
    const study = runQ4InglisGeometryDomainStudy({
      circumferentialDivisions: 16,
      radialDivisions: 6,
      geometrySegmentLevels: [8],
      domainHalfWidths: [4],
      circumferentialLevels: [16],
      radialLevels: [6],
      maxDegreesOfFreedom: 1200
    });
    expect(study.schemaVersion).toBe(5);
    expect(study.cases).toHaveLength(4);
    expect(study.cases.map(item => item.family)).toEqual([
      "geometry-approximation", "finite-domain", "circumferential-discretization", "radial-discretization"
    ]);
    for (const item of study.cases) {
      expect(item.solverDofs).toBeGreaterThan(0);
      expect(item.nodalDofs).toBeGreaterThanOrEqual(item.solverDofs);
      expect(item.cyclesCompleted).toBe(0);
      expect(item.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(item.forceBalanceRelative).toBeLessThan(1e-7);
      expect(Number.isFinite(item.apexNormalizedError)).toBe(true);
      expect(Number.isFinite(item.nearApexGradientNormalizedError)).toBe(true);
      expect(item.offApexSampleCount).toBe(3);
      expect(Number.isFinite(item.offApexRmsNormalizedError)).toBe(true);
      expect(Number.isFinite(item.offApexMaximumNormalizedError)).toBe(true);
      expect(Number.isFinite(item.rmsNormalizedError)).toBe(true);
    }
    const geometry = study.cases.filter(item => item.family === "geometry-approximation");
    expect(new Set(geometry.map(item => item.nodes)).size).toBe(1);
    expect(new Set(geometry.map(item => item.elements)).size).toBe(1);
    expect(new Set(geometry.map(item => item.solverDofs)).size).toBe(1);
    const domain = study.cases.filter(item => item.family === "finite-domain");
    expect(new Set(domain.map(item => item.nodes)).size).toBe(1);
    expect(new Set(domain.map(item => item.elements)).size).toBe(1);
    const circumferential = study.cases.filter(item => item.family === "circumferential-discretization");
    expect(circumferential.every(item => item.geometrySegments === 8)).toBe(true);
    expect(new Set(circumferential.map(item => item.radialDivisions)).size).toBe(1);
    const radial = study.cases.filter(item => item.family === "radial-discretization");
    expect(radial.every(item => item.geometrySegments === 8)).toBe(true);
    expect(new Set(radial.map(item => item.circumferentialDivisions)).size).toBe(1);
    expect(study.controlledFactors.geometryApproximation).toMatch(/no adaptive refinement/);
    expect(study.controlledFactors.finiteDomain).toMatch(/Vary only the square half-width/);
    expect(study.controlledFactors.circumferentialDiscretization).toMatch(/Vary only circumferential/);
    expect(study.controlledFactors.radialDiscretization).toMatch(/Vary only radial/);
  });

  it("rejects adaptive cycles because they would confound controlled factors", () => {
    expect(() => runQ4InglisGeometryDomainStudy({ maxCycles: 1 })).toThrow(/requires maxCycles=0/);
  });

  it("rejects geometry segment counts that do not divide the fixed angular topology", () => {
    expect(() => runQ4InglisGeometryDomainStudy({
      circumferentialDivisions: 32, geometrySegmentLevels: [12],
      domainHalfWidths: [6], circumferentialLevels: [32], radialLevels: [6]
    })).toThrow(/must divide/);
  });
});

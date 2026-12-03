// Dedicated evidence workflow: intentionally excluded from the default CI test pass.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ4InglisAdaptiveBudgetStudy } from "./q4-inglis-adaptive-study";
import { runQ4InglisGeometryDomainStudy } from "./q4-inglis-geometry-domain-study";

const enabled = process.env.RUN_INGLIS_PRODUCTION === "1";

describe("production Inglis adaptive evidence run", () => {
  it.skipIf(!enabled)("records the complete paired mesh/domain matrix as a JSON artifact", async () => {
    const maxCycles = Number(process.env.INGLIS_MAX_CYCLES ?? "1");
    const maxDegreesOfFreedom = Number(process.env.INGLIS_MAX_DOF ?? "3500");
    if (!Number.isSafeInteger(maxCycles) || maxCycles < 1 || maxCycles > 2) {
      throw new Error("INGLIS_MAX_CYCLES must be 1 or 2.");
    }
    if (!Number.isSafeInteger(maxDegreesOfFreedom) || maxDegreesOfFreedom < 1500 || maxDegreesOfFreedom > 8000) {
      throw new Error("INGLIS_MAX_DOF must be between 1500 and 8000.");
    }
    const study = runQ4InglisAdaptiveBudgetStudy({
      meshLevels: [
        { circumferentialDivisions: 16, radialDivisions: 4 },
        { circumferentialDivisions: 24, radialDivisions: 6 },
        { circumferentialDivisions: 32, radialDivisions: 8 }
      ],
      halfWidths: [4, 6],
      sampleOffsets: [0.1, 0.25, 0.5],
      maxCycles,
      maxDegreesOfFreedom
    });
    expect(study.cases).toHaveLength(6);
    for (const item of study.cases) {
      for (const row of item.comparison.rows) {
        expect(Number.isFinite(row.rmsNormalizedError)).toBe(true);
        expect(Number.isFinite(row.relativeResidual)).toBe(true);
        expect(row.relativeResidual).toBeLessThanOrEqual(1e-9);
        expect(row.forceBalanceRelative).toBeLessThan(1e-7);
        expect(row.samples).toHaveLength(5);
        expect(row.samples.some(sample => sample.targetX === item.comparison.definition.semiMajorAxis)).toBe(true);
        expect(Number.isFinite(row.apexStressConcentration)).toBe(true);
        expect(Number.isFinite(row.apexNormalizedError)).toBe(true);
        expect(Number.isFinite(row.nearApexGradient.normalizedAbsoluteError)).toBe(true);
        expect(row.samples.every(sample => sample.mappingResidual <= 1e-9)).toBe(true);
      }
    }
    const geometryDomainStudy = runQ4InglisGeometryDomainStudy({
      maxDegreesOfFreedom: Math.min(maxDegreesOfFreedom, 3500)
    });
    expect(geometryDomainStudy.cases).toHaveLength(12);
    expect(geometryDomainStudy.schemaVersion).toBe(5);
    expect(geometryDomainStudy.fixedPhysics.maxCycles).toBe(0);
    expect(geometryDomainStudy.fixedPhysics.nearHoleLayerOffsets).toEqual([0.02, 0.05, 0.1, 0.25, 0.5]);
    const geometryCases = geometryDomainStudy.cases.filter(item => item.family === "geometry-approximation");
    expect(new Set(geometryCases.map(item => item.nodes)).size).toBe(1);
    expect(new Set(geometryCases.map(item => item.elements)).size).toBe(1);
    expect(new Set(geometryCases.map(item => item.solverDofs)).size).toBe(1);
    const domainCases = geometryDomainStudy.cases.filter(item => item.family === "finite-domain");
    expect(new Set(domainCases.map(item => item.nodes)).size).toBe(1);
    expect(new Set(domainCases.map(item => item.elements)).size).toBe(1);
    const circumferentialCases = geometryDomainStudy.cases.filter(item => item.family === "circumferential-discretization");
    expect(circumferentialCases.every(item => item.geometrySegments === 8)).toBe(true);
    expect(new Set(circumferentialCases.map(item => item.radialDivisions)).size).toBe(1);
    const radialCases = geometryDomainStudy.cases.filter(item => item.family === "radial-discretization");
    expect(radialCases.every(item => item.geometrySegments === 8)).toBe(true);
    expect(new Set(radialCases.map(item => item.circumferentialDivisions)).size).toBe(1);
    for (const item of geometryDomainStudy.cases) {
      expect(Number.isFinite(item.rmsNormalizedError)).toBe(true);
      expect(Number.isFinite(item.apexNormalizedError)).toBe(true);
      expect(Number.isFinite(item.nearApexGradientNormalizedError)).toBe(true);
      expect(item.cyclesCompleted).toBe(0);
      expect(item.offApexSampleCount).toBe(3);
      expect(Number.isFinite(item.offApexRmsNormalizedError)).toBe(true);
      expect(Number.isFinite(item.offApexMaximumNormalizedError)).toBe(true);
      expect(item.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(item.forceBalanceRelative).toBeLessThan(1e-7);
    }
    const report = {
      schemaVersion: 8,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      configuration: {
        meshLevels: study.cases.slice(0, 3).map(item => item.meshLevel),
        halfWidths: [4, 6],
        sampleOffsets: [0.1, 0.25, 0.5],
        maxCycles,
        maxDegreesOfFreedom,
        solver: "sparse-IC0-PCG",
        quantityOfInterest: "sigma_yy at the exact ellipse apex and fixed major-axis points x=a+offset, y=0; includes apex stress concentration and one-sided near-apex secant gradient",
        analyticalReference: "Oore & Oore (2024), Eq. 37, infinite-plate elliptical-hole field"
      },
      domainBaselineHalfWidth: study.domainBaselineHalfWidth,
      cases: study.cases,
      geometryDomainStudy,
      interpretation: study.interpretation,
      limitations: [
        "Finite square domain is not the infinite-plate analytical domain; all five near-hole radial layers, including the three off-apex QoI locations, are held at fixed physical offsets across domain widths.",
        "Ellipse boundary is represented by straight-sided Q4 elements.",
        "Exact-point recovery removes nearest-Gauss location bias, not FE interpolation or geometry error.",
        "The near-apex gradient is a one-sided secant over [a,a+delta], not the exact point derivative.",
        "Geometry approximation, finite-domain sensitivity, circumferential resolution and radial resolution are assessed in separate controlled mesh families; off-apex field errors are the primary comparison metrics because polygon corners can make apex stress singular.",
        "Global Dörfler and critical-zone weighting are not constrained to equal DOF or runtime.",
        "Adaptive estimator is heuristic; no certified error bound or universal winner is claimed."
      ]
    };
    const rows = study.cases.flatMap(item => item.comparison.rows.map(row => ({
      halfWidth: item.halfWidth,
      mesh: `${item.meshLevel.circumferentialDivisions}x${item.meshLevel.radialDivisions}`,
      strategy: row.strategy,
      dofs: row.dofs,
      cycles: row.cyclesCompleted,
      rms: row.rmsNormalizedError,
      residual: row.relativeResidual,
      forceBalance: row.forceBalanceRelative
    })));
    console.log("INGLIS_PRODUCTION_JSON", JSON.stringify(report));
    console.log("INGLIS_PRODUCTION_RESULTS", JSON.stringify(rows));
  }, 120_000);
});

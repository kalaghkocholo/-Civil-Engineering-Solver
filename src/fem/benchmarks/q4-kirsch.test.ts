import { describe, expect, it } from "vitest";
import { generateQ4PlateWithCircularHole, runQ4KirschBenchmark, runQ4KirschConvergenceStudy } from "./q4-kirsch";

describe("Q4 circular-hole Kirsch benchmark", () => {
  it("builds a valid annular Q4 mesh and compares Gauss-point hoop stress with Kirsch", () => {
    const generated = generateQ4PlateWithCircularHole({
      halfWidth: 6, circumferentialDivisions: 16, radialDivisions: 5,
      sampleRadius: 1.5, sampleCount: 12
    });
    expect(generated.model.nodes).toHaveLength(16 * 6);
    expect(generated.model.elements).toHaveLength(16 * 5);
    const study = runQ4KirschBenchmark({
      halfWidth: 6, circumferentialDivisions: 16, radialDivisions: 5,
      sampleRadius: 1.5, sampleCount: 12
    });
    expect(study.samples).toHaveLength(12);
    expect(study.dofs).toBe(study.nodes * 2);
    expect(study.iterations).toBeGreaterThan(0);
    expect(study.relativeResidual).toBeLessThanOrEqual(1e-8);
    expect(study.forceBalanceRelative).toBeLessThan(1e-8);
    expect(Number.isFinite(study.rmsRelativeError)).toBe(true);
    expect(Number.isFinite(study.maximumRelativeError)).toBe(true);
    for (const sample of study.samples) {
      expect(sample.radius).toBeGreaterThan(1);
      expect(Number.isFinite(sample.finiteElementHoopStress)).toBe(true);
      expect(Number.isFinite(sample.kirschHoopStress)).toBe(true);
      expect(Number.isFinite(sample.relativeError)).toBe(true);
      expect(sample.gaussPoint).toBeGreaterThanOrEqual(1);
      expect(sample.gaussPoint).toBeLessThanOrEqual(4);
    }
    expect(study.limitations.length).toBeGreaterThanOrEqual(3);
  });

  it("runs the documented multi-resolution Q4 Kirsch convergence sequence", () => {
    const study = runQ4KirschConvergenceStudy();
    expect(study.rows).toHaveLength(3);
    expect(study.rows[0].definition.sampleRadius).toBe(study.rows[1].definition.sampleRadius);
    expect(study.rows[1].definition.sampleRadius).toBe(study.rows[2].definition.sampleRadius);
    expect(study.rows[0].dofs).toBeLessThan(study.rows[1].dofs);
    expect(study.rows[1].dofs).toBeLessThan(study.rows[2].dofs);
    for (const row of study.rows) {
      expect(Number.isFinite(row.rmsRelativeError)).toBe(true);
      expect(Number.isFinite(row.maximumRelativeError)).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-7);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
    }
    expect(study.note).toMatch(/not required to decrease monotonically/);
  });

  it("rejects invalid divisions, sampling radii and excessive mesh sizes", () => {
    expect(() => generateQ4PlateWithCircularHole({ circumferentialDivisions: 10 }))
      .toThrow(/multiple of 8/);
    expect(() => generateQ4PlateWithCircularHole({ sampleRadius: 0.9 }))
      .toThrow(/sampling parameters/);
    expect(() => generateQ4PlateWithCircularHole({ circumferentialDivisions: 256, radialDivisions: 20 }))
      .toThrow(/5,000-node/);
  });
});

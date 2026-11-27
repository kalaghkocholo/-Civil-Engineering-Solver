import { describe, expect, it } from "vitest";
import { generateQ4PlateWithCircularHole, runQ4KirschBenchmark } from "./q4-kirsch";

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
    }
    expect(study.limitations.length).toBeGreaterThanOrEqual(3);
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

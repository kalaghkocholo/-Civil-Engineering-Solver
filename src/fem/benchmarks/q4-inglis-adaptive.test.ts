import { describe, expect, it } from "vitest";
import { runQ4InglisAdaptiveComparison } from "./q4-inglis-adaptive";

describe("adaptive Q4 Inglis comparison", () => {
  it("compares global and tip-prioritized refinement at exact physical QoIs", () => {
    const result = runQ4InglisAdaptiveComparison({
      semiMajorAxis: 1, semiMinorAxis: 0.5, halfWidth: 4,
      circumferentialDivisions: 16, radialDivisions: 4,
      sampleOffsets: [0.1, 0.25, 0.5], maxCycles: 2,
      maxDegreesOfFreedom: 8000, nearApexOffset: 0.02
    });
    expect(result.rows.map(row => row.strategy)).toEqual([
      "global-dorfler", "critical-zone-weighted"
    ]);
    for (const row of result.rows) {
      expect(row.cyclesCompleted).toBe(2);
      expect(row.nodalDofs).toBe(row.nodes * 2);
      expect(row.independentDofs + row.mpcDependentDofs).toBe(row.nodalDofs);
      expect(row.dofs + row.dirichletConstrainedDofs).toBe(row.independentDofs);
      expect(row.dofs).toBeGreaterThan(0);
      expect(row.dofs).toBeLessThanOrEqual(row.independentDofs);
      expect(row.iterations).toBeGreaterThan(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(row.forceBalanceRelative).toBeLessThan(1e-7);
      expect(row.samples.some(sample => sample.targetX === 1)).toBe(true);
      expect(row.samples.some(sample => Math.abs(sample.targetX - 1.02) < 1e-12)).toBe(true);
      expect(row.apexStressConcentration).toBeGreaterThan(0);
      expect(Number.isFinite(row.apexNormalizedError)).toBe(true);
      expect(row.nearApexGradient.interval).toBeCloseTo(0.02, 12);
      expect(Number.isFinite(row.nearApexGradient.finiteElement)).toBe(true);
      expect(Number.isFinite(row.nearApexGradient.analytical)).toBe(true);
      expect(Number.isFinite(row.nearApexGradient.normalizedAbsoluteError)).toBe(true);
      expect(row.samples).toHaveLength(5);
      expect(row.samples.every(sample =>
        Number.isFinite(sample.normalizedAbsoluteError)
        && Number.isFinite(sample.mappingResidual)
        && sample.mappingResidual <= 1e-9
        && sample.naturalXi >= -1 && sample.naturalXi <= 1
        && sample.naturalEta >= -1 && sample.naturalEta <= 1
        && sample.elementId.length > 0
      )).toBe(true);
    }
    expect(result.definition.maxCycles).toBe(2);
    expect(result.rows[0].nodes).toBeGreaterThan(16 * 5);
    expect(result.interpretation.join(" ")).toMatch(/exact physical target/);
  });

  it("supports a zero-cycle baseline solve without refining the initial mesh", () => {
    const result = runQ4InglisAdaptiveComparison({
      maxCycles: 0, circumferentialDivisions: 8, radialDivisions: 2, maxDegreesOfFreedom: 200
    });
    expect(result.rows.every(row => row.cyclesCompleted === 0 && row.stopReason === "max-cycles")).toBe(true);
    expect(result.rows[0].nodes).toBe(result.rows[1].nodes);
    expect(result.rows[0].elements).toBe(result.rows[1].elements);
  });

  it("rejects invalid adaptive comparison controls", () => {
    expect(() => runQ4InglisAdaptiveComparison({ maxCycles: -1 })).toThrow(/maxCycles/);
    expect(() => runQ4InglisAdaptiveComparison({ criticalZoneRadiusFactor: 0 })).toThrow(/radius factor/);
    expect(() => runQ4InglisAdaptiveComparison({ nearApexOffset: 0 })).toThrow(/near-apex offset/);
    expect(() => runQ4InglisAdaptiveComparison({ nearApexOffset: 0.3 })).toThrow(/near-apex offset/);
  });
});

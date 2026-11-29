import { describe, expect, it } from "vitest";
import { runQ4InglisAdaptiveBudgetStudy } from "./q4-inglis-adaptive-study";

describe("adaptive Inglis multi-level budget and domain study", () => {
  it("pairs strategies across three mesh levels and two finite domains", () => {
    const study = runQ4InglisAdaptiveBudgetStudy({
      meshLevels: [
        { circumferentialDivisions: 8, radialDivisions: 2 },
        { circumferentialDivisions: 16, radialDivisions: 3 },
        { circumferentialDivisions: 24, radialDivisions: 4 }
      ],
      halfWidths: [3, 4],
      sampleOffsets: [0.1, 0.25],
      maxCycles: 1,
      maxDegreesOfFreedom: 1800
    });
    expect(study.cases).toHaveLength(6);
    expect(study.domainBaselineHalfWidth).toBe(4);
    for (const item of study.cases) {
      expect(item.firstLayerMaximumEdgeLength).toBeGreaterThan(0);
      expect(item.pairedDofGapFraction).toBeGreaterThanOrEqual(0);
      expect(item.pairedDofGapFraction).toBeLessThan(1);
      expect(item.comparison.rows).toHaveLength(2);
      expect(item.domainSensitivityDeltaRms.globalDorfler).toBeGreaterThanOrEqual(0);
      expect(item.domainSensitivityDeltaRms.criticalZoneWeighted).toBeGreaterThanOrEqual(0);
    }
    for (const level of study.cases.filter(item => item.halfWidth === 3)) {
      const sameMeshLargerDomain = study.cases.find(item =>
        item.halfWidth === 4
        && item.meshLevel.circumferentialDivisions === level.meshLevel.circumferentialDivisions
        && item.meshLevel.radialDivisions === level.meshLevel.radialDivisions
      )!;
      expect(level.firstLayerMaximumEdgeLength).not.toBe(sameMeshLargerDomain.firstLayerMaximumEdgeLength);
    }
    expect(study.cases.filter(item => item.halfWidth === 4)
      .every(item => item.domainSensitivityDeltaRms.globalDorfler === 0
        && item.domainSensitivityDeltaRms.criticalZoneWeighted === 0)).toBe(true);
    expect(study.interpretation.join(" ")).toMatch(/not forced to equal DOFs/);
  });

  it("rejects fewer than three mesh levels and unordered domains", () => {
    expect(() => runQ4InglisAdaptiveBudgetStudy({
      meshLevels: [{ circumferentialDivisions: 16, radialDivisions: 4 }],
      halfWidths: [3, 4]
    })).toThrow(/three strictly increasing/);
    expect(() => runQ4InglisAdaptiveBudgetStudy({
      meshLevels: [
        { circumferentialDivisions: 8, radialDivisions: 2 },
        { circumferentialDivisions: 16, radialDivisions: 3 },
        { circumferentialDivisions: 24, radialDivisions: 4 }
      ],
      halfWidths: [4, 3]
    })).toThrow(/strictly increasing half-widths/);
  });
});

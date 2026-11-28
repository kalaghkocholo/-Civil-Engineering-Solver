import { describe, expect, it } from "vitest";
import { runQ4AdaptiveVsUniformStudy } from "./q4-adaptive-vs-uniform";

describe("Q4 adaptive versus uniform refinement study", () => {
  it("compares three strategies on the same Kirsch geometry and physical stress targets", () => {
    const study = runQ4AdaptiveVsUniformStudy({
      halfWidth: 6,
      sampleRadius: 1.5,
      sampleCount: 8,
      baseCircumferentialDivisions: 8,
      baseRadialDivisions: 2,
      targetFraction: 0.5
    });
    const higherMarkingStudy = runQ4AdaptiveVsUniformStudy({
      halfWidth: 6, sampleRadius: 1.5, sampleCount: 8,
      baseCircumferentialDivisions: 8, baseRadialDivisions: 2, targetFraction: 0.8
    });
    const threeRadialLayerStudy = runQ4AdaptiveVsUniformStudy({
      halfWidth: 6, sampleRadius: 1.5, sampleCount: 8,
      baseCircumferentialDivisions: 8, baseRadialDivisions: 3, targetFraction: 0.5
    });
    expect(higherMarkingStudy.adaptiveMarking.selectedElementCount)
      .toBeGreaterThan(study.adaptiveMarking.selectedElementCount);
    // More aggressive Dörfler marking is not guaranteed to improve an
    // independent pointwise stress metric after one local-refinement cycle.
    expect(higherMarkingStudy.rows[1].rmsKirschHoopRelativeError)
      .toBeGreaterThan(study.rows[1].rmsKirschHoopRelativeError);
    expect(higherMarkingStudy.rows[1].rmsKirschHoopRelativeError)
      .toBeGreaterThan(higherMarkingStudy.rows[2].rmsKirschHoopRelativeError);

    console.info("HYBRID_Q4_METRICS", JSON.stringify({coarse:study.rows, higherMarking:higherMarkingStudy.rows, threeRadial:threeRadialLayerStudy.rows, coarseMarking:study.adaptiveMarking, higherMarkingPlan:higherMarkingStudy.adaptiveMarking, threeRadialMarking:threeRadialLayerStudy.adaptiveMarking}));
    const [threeBase, threeAdaptive, threeUniform] = threeRadialLayerStudy.rows;
    expect(threeRadialLayerStudy.adaptiveMarking.selectedElementCount).toBe(7);
    expect(threeAdaptive.dofs).toBeLessThan(threeUniform.dofs);
    // Regression fixture: the heuristic indicator decreases, while the
    // independent Kirsch error gets worse on this mesh and one-cycle strategy.
    expect(threeAdaptive.globalRecoveryErrorIndicator).toBeLessThan(threeBase.globalRecoveryErrorIndicator);
    expect(threeAdaptive.rmsKirschHoopRelativeError).toBeGreaterThan(threeBase.rmsKirschHoopRelativeError);
    expect(threeAdaptive.rmsKirschHoopRelativeError).toBeGreaterThan(threeUniform.rmsKirschHoopRelativeError);
    expect(study.rows.map(row => row.strategy)).toEqual([
      "base", "adaptive-one-cycle", "uniform-2x"
    ]);
    expect(study.definition.uniformCircumferentialDivisions).toBe(16);
    expect(study.definition.uniformRadialDivisions).toBe(4);
    expect(study.rows[0].nodes).toBe(24);
    expect(study.rows[0].elements).toBe(16);
    expect(study.rows[1].elements).toBeGreaterThan(study.rows[0].elements);
    expect(study.rows[2].elements).toBe(64);
    expect(study.adaptiveMarking.selectedElementCount).toBeGreaterThan(0);
    for (const row of study.rows) {
      expect(row.dofs).toBe(row.nodes * 2);
      expect(row.maxDisplacement).toBeGreaterThan(0);
      expect(Number.isFinite(row.rmsKirschHoopRelativeError)).toBe(true);
      expect(Number.isFinite(row.maximumKirschHoopRelativeError)).toBe(true);
      expect(Number.isFinite(row.meanGaussSamplingOffset)).toBe(true);
      expect(Number.isFinite(row.maximumGaussSamplingOffset)).toBe(true);
      expect(Number.isFinite(row.globalRecoveryErrorIndicator)).toBe(true);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(row.meanGaussSamplingOffset).toBe(0);
      expect(row.maximumGaussSamplingOffset).toBe(0);
      expect(row.forceBalanceRelative).toBeLessThan(1e-7);
      expect(Number.isFinite(row.elapsedMs)).toBe(true);
      expect(row.elapsedMs).toBeGreaterThanOrEqual(0);
    }
    expect(study.rows[0].solver).toBe("sparse-IC0-PCG");
    expect(study.rows[1].solver).toBe("dense-direct");
    expect(study.rows[2].solver).toBe("sparse-IC0-PCG");
    expect(study.note.join(" ")).toMatch(/not establish general superiority/);
  });

  it("rejects invalid mesh and marking inputs", () => {
    expect(() => runQ4AdaptiveVsUniformStudy({ baseCircumferentialDivisions: 10 }))
      .toThrow(/valid base mesh/);
    expect(() => runQ4AdaptiveVsUniformStudy({ targetFraction: 0 }))
      .toThrow(/valid base mesh/);
  });
});

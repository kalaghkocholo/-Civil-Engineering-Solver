import { describe, expect, it } from "vitest";
import { generateQ4PlateWithCircularHole, runQ4KirschBenchmark, runQ4KirschConvergenceStudy, runQ4KirschDomainSizeStudy, runQ4KirschStressRecoveryStudy, runQ4SparsePreconditionerStudy } from "./q4-kirsch";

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
      expect(Number.isFinite(sample.targetX) && Number.isFinite(sample.targetY)).toBe(true);
      expect(Number.isFinite(sample.samplingDistance)).toBe(true);
      expect(sample.samplingDistance).toBeGreaterThanOrEqual(0);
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
    expect(study.changes).toHaveLength(2);
    expect(study.resolutionProxy).toHaveLength(3);
    expect(study.resolutionProxy[0]).toBeGreaterThan(study.resolutionProxy[1]);
    expect(study.resolutionProxy[1]).toBeGreaterThan(study.resolutionProxy[2]);
    expect(study.nearHoleCharacteristicSize).toHaveLength(3);
    expect(study.nearHoleCharacteristicSize[0]).toBeGreaterThan(study.nearHoleCharacteristicSize[1]);
    expect(study.nearHoleCharacteristicSize[1]).toBeGreaterThan(study.nearHoleCharacteristicSize[2]);
    expect(study.observedOrder).not.toBeNull();
    expect(Number.isFinite(study.observedOrder!.order)).toBe(true);
    expect(Number.isFinite(study.observedOrder!.rSquared)).toBe(true);
    expect(study.observedOrder!.levels).toBe(3);
    expect(study.observedOrderNote).toMatch(/measured maximum edge length/);
    for (const change of study.changes) {
      expect(change.fromMesh).not.toBe(change.toMesh);
      expect(Number.isFinite(change.sampledHoopStressRelativeChange)).toBe(true);
      expect(change.sampledHoopStressRelativeChange).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(change.maximumDisplacementRelativeChange)).toBe(true);
      expect(Number.isFinite(change.supportReactionRelativeChange)).toBe(true);
    }
    expect(study.rows.every(row => Number.isFinite(row.maxDisplacement)
      && Number.isFinite(row.reactionResultant))).toBe(true);
    expect(study.note).toMatch(/not proof of convergence/);
  });

  it("rejects non-refining or invalid Q4 convergence sequences", () => {
    expect(() => runQ4KirschConvergenceStudy([
      { circumferentialDivisions: 16, radialDivisions: 5 },
      { circumferentialDivisions: 16, radialDivisions: 4 }
    ])).toThrow(/without coarsening/);
    expect(runQ4KirschConvergenceStudy([
      { circumferentialDivisions: 8, radialDivisions: 2 },
      { circumferentialDivisions: 16, radialDivisions: 4 }
    ]).observedOrder).toBeNull();
    expect(() => runQ4KirschConvergenceStudy([
      { circumferentialDivisions: 10, radialDivisions: 3 },
      { circumferentialDivisions: 16, radialDivisions: 4 }
    ])).toThrow(/valid circumferential/);
  });

  it("isolates finite-domain effects at fixed Q4 resolution and reports Gauss-point offsets", () => {
    const study = runQ4KirschDomainSizeStudy(
      [4, 6, 8],
      { circumferentialDivisions: 16, radialDivisions: 5 },
      { sampleRadius: 1.5, sampleCount: 12 }
    );
    expect(study.rows.map(row => row.halfWidth)).toEqual([4, 6, 8]);
    expect(study.rows.map(row => row.nodes)).toEqual([96, 96, 96]);
    expect(study.rows.map(row => row.elements)).toEqual([80, 80, 80]);
    expect(study.rows.every(row => row.sampleRadius === 1.5 && row.sampleCount === 12)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.rmsRelativeError)
      && Number.isFinite(row.maximumRelativeError))).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.maximumGaussSamplingOffset)
      && row.maximumGaussSamplingOffset >= row.meanGaussSamplingOffset)).toBe(true);
    expect(study.rows.every(row => row.relativeResidual <= 1e-8
      && row.forceBalanceRelative < 1e-7)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.rmsSampledStressChangeFromLargestDomain))).toBe(true);
    expect(study.rows[2].rmsSampledStressChangeFromLargestDomain).toBeCloseTo(0, 14);
    expect(study.note).toMatch(/not an infinite-domain error/);
  });

  it("compares raw, extrapolated and averaged Q4 stresses at identical nearest Gauss points", () => {
    const rows = runQ4KirschStressRecoveryStudy([
      { circumferentialDivisions: 8, radialDivisions: 3 },
      { circumferentialDivisions: 8, radialDivisions: 4 }
    ], { sampleRadius: 1.5, sampleCount: 8 });
    expect(rows).toHaveLength(2);
    expect(rows.every(row => row.sampleRadius === 1.5 && row.sampleCount === 8)).toBe(true);
    expect(rows.every(row => row.dofs <= 300)).toBe(true);
    expect(rows.every(row => Number.isFinite(row.rawGaussRmsRelativeError)
      && Number.isFinite(row.extrapolatedNodalRmsRelativeError)
      && Number.isFinite(row.averagedNodalRmsRelativeError)
      && Number.isFinite(row.rawGaussMaximumNormalizedError)
      && Number.isFinite(row.extrapolatedNodalMaximumNormalizedError)
      && Number.isFinite(row.averagedNodalMaximumNormalizedError)
      && Number.isFinite(row.maxSmoothingDeltaPa)
      && Number.isFinite(row.maximumGaussSamplingOffset))).toBe(true);
    // The benchmark compares observed errors; it does not assume extrapolation or averaging is superior.
  });

  it("compares Jacobi and IC(0) on identical Q4 meshes with convergence diagnostics", () => {
    const rows = runQ4SparsePreconditionerStudy([
      { circumferentialDivisions: 8, radialDivisions: 2 },
      { circumferentialDivisions: 16, radialDivisions: 3 }
    ], { sampleRadius: 1.5, sampleCount: 8 });
    expect(rows).toHaveLength(4);
    for (const resolution of [[8, 2], [16, 3]]) {
      const pair = rows.filter(row => row.circumferentialDivisions === resolution[0]
        && row.radialDivisions === resolution[1]);
      expect(pair.map(row => row.preconditioner)).toEqual(["jacobi", "ichol0"]);
      expect(pair[0].nodes).toBe(pair[1].nodes);
      expect(pair[0].elements).toBe(pair[1].elements);
      expect(pair[0].dofs).toBe(pair[1].dofs);
    }
    for (const row of rows) {
      expect(row.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(row.iterations).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeResidual)).toBe(true);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(Number.isFinite(row.forceBalance)).toBe(true);
      expect(Number.isFinite(row.forceBalanceRelative)).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(Number.isFinite(row.preconditionerShift)).toBe(true);
      if (row.preconditioner === "jacobi") expect(row.preconditionerShift).toBe(0);
    }
    // No universal speed or iteration winner is assumed.
  });

  it("rejects a Q4 preconditioner study with fewer than two resolutions", () => {
    expect(() => runQ4SparsePreconditionerStudy([
      { circumferentialDivisions: 8, radialDivisions: 2 }
    ])).toThrow(/at least two mesh resolutions/);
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

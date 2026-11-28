import { describe, expect, it } from "vitest";
import { solvePlaneStressCST } from "../plane-stress-cst";
import { solvePlaneStressCSTSparse } from "../plane-stress-cst-sparse";
import { runCSTSparseScalingStudy } from "./plate-hole";
import {
  evaluateKirschBenchmark, generatePlateWithCircularHole, kirschHoleBoundaryHoopStress, kirschPolarStress, runKirschConvergenceStudy, runKirschDomainSizeStudy, runKirschStressRecoveryStudy
} from "./plate-hole";

describe("Kirsch circular-hole benchmark", () => {
  it("recovers the exact infinite-plate hole-boundary hoop stress extrema", () => {
    const sigma = 2.5e6;
    const atX = kirschHoleBoundaryHoopStress(0, sigma);
    const atY = kirschHoleBoundaryHoopStress(Math.PI / 2, sigma);
    expect(atX).toBeCloseTo(-sigma, 7);
    expect(atY).toBeCloseTo(3 * sigma, 7);
    const polar = kirschPolarStress(1, Math.PI / 2, 1, sigma);
    expect(polar.sigmaRR).toBeCloseTo(0, 7);
    expect(polar.sigmaThetaTheta).toBeCloseTo(3 * sigma, 7);
    expect(polar.tauRTheta).toBeCloseTo(0, 7);
  });

  it("generates a conforming triangular annular mesh and far-field displacement boundary", () => {
    const { model, definition } = generatePlateWithCircularHole({
      radius: 1, halfWidth: 4, circumferentialDivisions: 8, radialDivisions: 2,
      farFieldStress: 1e6, E: 200e9, nu: 0.25, thickness: 0.02
    });
    expect(model.nodes).toHaveLength(24);
    expect(model.elements).toHaveLength(32);
    expect(model.supports).toHaveLength(8);
    for (const support of model.supports) {
      const node = model.nodes.find(item => item.id === support.node)!;
      expect(support.ux).toBeCloseTo(definition.farFieldStress * node.x / definition.E, 14);
      expect(support.uy).toBeCloseTo(-definition.nu * definition.farFieldStress * node.y / definition.E, 14);
    }
    for (const element of model.elements) {
      const [a, b, c] = element.nodes.map(id => model.nodes.find(node => node.id === id)!);
      const signedDoubleArea = a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y);
      expect(signedDoubleArea).toBeGreaterThan(0);
    }
  });

  it("solves a coarse benchmark model and returns a finite Kirsch comparison", () => {
    const { model, definition } = generatePlateWithCircularHole({
      halfWidth: 5, circumferentialDivisions: 8, radialDivisions: 3
    });
    const result = solvePlaneStressCST(model);
    expect(result.freeDofResidual).toBeLessThan(1e-4);
    expect(result.forceBalance.resultant).toBeLessThan(1e-4);
    const comparison = evaluateKirschBenchmark(model, result, definition);
    expect(comparison.elementId).toMatch(/^T/);
    expect(comparison.radiusAtSample).toBeGreaterThan(definition.radius);
    expect(Number.isFinite(comparison.finiteElementHoopStress)).toBe(true);
    expect(Number.isFinite(comparison.kirschHoopStress)).toBe(true);
    expect(comparison.absoluteError).toBeGreaterThanOrEqual(0);
  });

  it("solves a refined plate-hole model with sparse PCG above the dense DOF limit", () => {
    const { model, definition } = generatePlateWithCircularHole({
      circumferentialDivisions: 32, radialDivisions: 6
    });
    expect(model.nodes.length * 2).toBe(448);
    const result = solvePlaneStressCSTSparse(model, { tolerance: 1e-10, maxIterations: 5000 });
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(result.freeDofResidual).toBeLessThan(1e-3);
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
    const comparison = evaluateKirschBenchmark(model, result, definition);
    expect(Number.isFinite(comparison.relativeError)).toBe(true);
  });

  it("runs a reproducible multi-resolution comparison without claiming monotonic convergence", () => {
    const rows = runKirschConvergenceStudy([
      { circumferentialDivisions: 8, radialDivisions: 2 },
      { circumferentialDivisions: 8, radialDivisions: 3 }
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[1].nodes).toBeGreaterThan(rows[0].nodes);
    expect(rows.every(row => Number.isFinite(row.rmsRelativeError) && Number.isFinite(row.maximumRelativeError))).toBe(true);
    expect(rows.every(row => row.sampleCount === 16 && row.sampleRadius === 1.25)).toBe(true);
    expect(rows.every(row => row.dofs <= 300)).toBe(true);
  });

  it("executes the full default three-resolution Kirsch study in the dense verification range", () => {
    const rows = runKirschConvergenceStudy();
    expect(rows).toHaveLength(3);
    expect(rows.map(row => [row.circumferentialDivisions, row.radialDivisions])).toEqual([
      [8, 3], [16, 4], [24, 5]
    ]);
    expect(rows.map(row => row.dofs)).toEqual([64, 160, 288]);
    expect(rows.every(row => row.sampleRadius === 1.25 && row.sampleCount === 16)).toBe(true);
    expect(rows.every(row => Number.isFinite(row.rmsRelativeError)
      && Number.isFinite(row.maximumRelativeError))).toBe(true);
    expect(rows.every(row => row.rmsRelativeError >= 0
      && row.maximumRelativeError >= row.rmsRelativeError)).toBe(true);
  });

  it("isolates finite-domain effects at fixed CST mesh resolution and identical physical sample points", () => {
    const rows = runKirschDomainSizeStudy(
      [4, 6, 8], { circumferentialDivisions: 8, radialDivisions: 3 }, 1.25, 12
    );
    expect(rows.map(row => row.halfWidth)).toEqual([4, 6, 8]);
    expect(rows.map(row => row.nodes)).toEqual([32, 32, 32]);
    expect(rows.map(row => row.elements)).toEqual([48, 48, 48]);
    expect(rows.every(row => row.sampleRadius === 1.25 && row.sampleCount === 12)).toBe(true);
    expect(rows.every(row => row.dofs === 64)).toBe(true);
    expect(rows.every(row => Number.isFinite(row.rmsRelativeError)
      && Number.isFinite(row.maximumNormalizedError))).toBe(true);
    expect(rows.every(row => row.freeDofResidual < 1e-3 && row.forceBalance < 1e-3)).toBe(true);
    expect(rows.every(row => Number.isFinite(row.rmsSampledStressChangeFromLargestDomain))).toBe(true);
    expect(rows[2].rmsSampledStressChangeFromLargestDomain).toBeCloseTo(0, 14);
  });

  it("compares CST element and region-aware nodal recovery on identical Kirsch sample points", () => {
    const rows = runKirschStressRecoveryStudy([
      { circumferentialDivisions: 8, radialDivisions: 3 },
      { circumferentialDivisions: 8, radialDivisions: 4 }
    ], 1.25, 12);
    expect(rows).toHaveLength(2);
    expect(rows.every(row => row.sampleRadius === 1.25 && row.sampleCount === 12)).toBe(true);
    expect(rows.every(row => row.dofs <= 300)).toBe(true);
    expect(rows.every(row => Number.isFinite(row.rawElementRmsRelativeError)
      && Number.isFinite(row.averagedNodalRmsRelativeError)
      && Number.isFinite(row.rawElementMaximumNormalizedError)
      && Number.isFinite(row.averagedNodalMaximumNormalizedError)
      && Number.isFinite(row.maxSmoothingDeltaPa))).toBe(true);
    // No monotonic-convergence assertion: recovery is compared empirically, not presumed superior.
  });

  it("rejects invalid angular resolution and meshes beyond the sparse safety limit", () => {
    expect(() => generatePlateWithCircularHole({ circumferentialDivisions: 10 }))
      .toThrow(/multiple of 8/);
    expect(() => generatePlateWithCircularHole({ circumferentialDivisions: 32, radialDivisions: 156 }))
      .toThrow(/5,000 nodes/);
  });

  it("reports sparse CST scaling together with residual and equilibrium diagnostics", () => {
    const rows = runCSTSparseScalingStudy([
      { circumferentialDivisions: 8, radialDivisions: 2 },
      { circumferentialDivisions: 16, radialDivisions: 3 }
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[1].dofs).toBeGreaterThan(rows[0].dofs);
    for (const row of rows) {
      expect(row.nodes).toBeGreaterThan(0);
      expect(row.elements).toBeGreaterThan(0);
      expect(row.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(row.iterations).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeResidual)).toBe(true);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(Number.isFinite(row.forceBalanceRelative)).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
    }
  });

  it("rejects a scaling study with fewer than two resolutions", () => {
    expect(() => runCSTSparseScalingStudy([{ circumferentialDivisions: 8, radialDivisions: 2 }]))
      .toThrow(/at least two mesh resolutions/);
  });
});

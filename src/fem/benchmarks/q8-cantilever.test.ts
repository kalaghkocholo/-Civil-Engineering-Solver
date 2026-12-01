declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ8CantileverStudy } from "./q8-cantilever";
import { generateStructuredQ8Rectangle } from "../mesh-generator";

describe("Q8 cantilever analytical benchmark", () => {
  it("solves multiple conforming meshes and reports displacement and equilibrium evidence", () => {
    const study = runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 },
      { divisionsX: 4, divisionsY: 2 },
      { divisionsX: 8, divisionsY: 4 },
      { divisionsX: 12, divisionsY: 6 }
    ]);
    expect(study.assumptions.reference).toBe("Timoshenko beam approximation");
    expect(study.convergenceDiagnostics.stressErrorLogLogFit.sampleCount).toBe(4);
    expect(study.convergenceDiagnostics.displacementErrorLogLogFit.sampleCount).toBe(4);
    expect(study.gridConvergence.tipDeflection.refinementRatio).toBe(2);
    expect(study.gridConvergence.tipDeflection.safetyFactor).toBe(1.25);
    expect(study.gridConvergence.tipDeflection.gridSequence).toEqual([
      { divisionsX: 6, divisionsY: 2 },
      { divisionsX: 12, divisionsY: 4 },
      { divisionsX: 24, divisionsY: 8 }
    ]);
    expect(study.gridConvergence.tipDeflection.diagnostic.length).toBeGreaterThan(0);
    expect(study.gridConvergence.interiorSigmaXX.diagnostic.length).toBeGreaterThan(0);
    if (study.convergenceDiagnostics.stressErrorLogLogFit.observedOrder !== null) {
      expect(Number.isFinite(study.convergenceDiagnostics.stressErrorLogLogFit.observedOrder)).toBe(true);
    }
    if (study.convergenceDiagnostics.stressErrorLogLogFit.rSquared !== null) {
      expect(Number.isFinite(study.convergenceDiagnostics.stressErrorLogLogFit.rSquared)).toBe(true);
    }
    expect(study.rows).toHaveLength(4);
    for (const row of study.rows) {
      expect(row.nodes).toBeGreaterThan(0);
      expect(row.elements).toBe(row.divisionsX * row.divisionsY);
      expect(row.nodalDofs).toBe(row.nodes * 2);
      expect(row.solverDofs).toBeGreaterThan(0);
      expect(row.tipDeflection).toBeGreaterThan(0);
      expect(row.analyticalTimoshenkoDeflection).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeDeflectionError)).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(row.freeDofResidual).toBeLessThan(1e-4);
      expect(row.stressSampleCount).toBe(12);
      expect(row.stressOverlayQuadraturePointCount).toBe(800);
      expect(row.stressOverlaySensitivityQuadraturePointCount).toBe(288);
      expect(row.stressOverlayPartitionSensitivityQuadraturePointCount).toBe(875);
      expect(Number.isFinite(row.pointStressRelativeL2Error)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error3x3)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition7x5)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition4x2)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition16x8)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition32x16)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error9x9)).toBe(true);
      expect(row.stressOverlayPartition4x2QuadraturePointCount).toBe(200);
      expect(row.stressOverlayPartition16x8QuadraturePointCount).toBe(3200);
      expect(row.stressOverlayPartition32x16QuadraturePointCount).toBe(12800);
      expect(row.stressOverlayQuadrature7x7PointCount).toBe(1568);
      expect(row.stressOverlayQuadrature9x9PointCount).toBe(2592);
      expect(Number.isFinite(row.stressOverlayPartitionDensityRelativeDifference)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5PhaseShifted)).toBe(true);
      expect(Number.isFinite(row.stressOverlayPhaseShiftRelativeDifference)).toBe(true);
      expect(row.stressOverlayPhaseShiftQuadraturePointCount).toBe(1125);
      expect(Number.isFinite(row.stressOverlayQuadrature7x7RelativeDifference)).toBe(true);
      expect(Number.isFinite(row.stressOverlayQuadrature9x9RelativeDifference)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5CoreRegion)).toBe(true);
      expect(Number.isFinite(row.stressOverlayCoreRegionRelativeDifference)).toBe(true);
      expect(row.stressOverlayPartitionRelativeDifference).toBeCloseTo(
        Math.abs(row.integratedStressRelativeL2Error5x5 - row.integratedStressRelativeL2Error5x5Partition7x5)
          / Math.max(row.integratedStressRelativeL2Error5x5, 1e-14), 12
      );
      expect(row.integratedStressRelativeL2Error).toBe(row.integratedStressRelativeL2Error5x5);
      expect(Number.isFinite(row.integratedSigmaXXRelativeL2Error)).toBe(true);
      expect(Number.isFinite(row.integratedSigmaYYNormalizedL2Error)).toBe(true);
      expect(Number.isFinite(row.integratedTauXYRelativeL2Error)).toBe(true);
      expect(Number.isFinite(row.stressOverlayQuadratureRelativeDifference)).toBe(true);
      expect(row.stressOverlayQuadratureRelativeDifference).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.stressOverlayPartitionRelativeDifference)).toBe(true);
      expect(row.stressOverlayPartitionRelativeDifference).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.stressOverlayEndStripRelativeDifference)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5CentralRegion)).toBe(true);
      expect(row.stressOverlayEndStripRelativeDifference).toBeCloseTo(
        Math.abs(row.integratedStressRelativeL2Error5x5 - row.integratedStressRelativeL2Error5x5CentralRegion)
          / Math.max(row.integratedStressRelativeL2Error5x5, 1e-14), 12
      );
      expect(row.stressOverlayEndStripRelativeDifference).toBeGreaterThanOrEqual(0);
      expect(row.physicalStressSamples).toHaveLength(12);
      expect(row.maximumInverseMappingResidual).toBeLessThan(1e-8);
      expect(row.minimumStressSampleDeterminantJ).toBeGreaterThan(0);
      for (const sample of row.physicalStressSamples) {
        expect(sample.elementId.length).toBeGreaterThan(0);
        expect(Number.isFinite(sample.naturalCoordinates.xi)).toBe(true);
        expect(Number.isFinite(sample.naturalCoordinates.eta)).toBe(true);
        expect(Number.isFinite(sample.mappingResidual)).toBe(true);
        expect(sample.determinantJ).toBeGreaterThan(0);
        expect(Number.isFinite(sample.stress.sx)).toBe(true);
        expect(Number.isFinite(sample.stress.sy)).toBe(true);
        expect(Number.isFinite(sample.stress.txy)).toBe(true);
      }
    }
    expect(study.rows[2].relativeDeflectionError).toBeLessThan(study.rows[0].relativeDeflectionError);
    expect(study.rows[0].refinementRatioFromPrevious).toBeNull();
    expect(study.rows[0].observedOrderFromPrevious).toBeNull();
    expect(study.rows[0].interMeshStressRelativeL2Difference).toBeNull();
    expect(study.rows[0].stressObservedOrderFromPrevious).toBeNull();
    for (const row of study.rows.slice(1)) {
      expect(row.refinementRatioFromPrevious).toBeGreaterThan(1);
      expect(row.interMeshStressRelativeL2Difference).toBeGreaterThanOrEqual(0);
      if (row.observedOrderFromPrevious !== null) expect(Number.isFinite(row.observedOrderFromPrevious)).toBe(true);
      if (row.stressObservedOrderFromPrevious !== null) expect(Number.isFinite(row.stressObservedOrderFromPrevious)).toBe(true);
    }
  });




  it("emits the full six-level physical stress convergence evidence when requested", () => {
    if (process.env.RUN_Q8_CANTILEVER_STRESS_EVIDENCE !== "1") return;
    const study = runQ8CantileverStudy();
    // The user's 2x6, 4x12, 8x20, 8x24 and 12x30 notation is interpreted as
    // (divisionsY x divisionsX); this directional series is kept separate
    // from the proportional six-level sequence used for scalar order fitting.
    const directionalStudy = runQ8CantileverStudy([
      { divisionsX: 6, divisionsY: 2 },
      { divisionsX: 12, divisionsY: 4 },
      { divisionsX: 20, divisionsY: 8 },
      { divisionsX: 24, divisionsY: 8 },
      { divisionsX: 30, divisionsY: 12 }
    ]);
    const evidence = {
      schemaVersion: 7,
      generatedAt: new Date().toISOString(),
      commit: process.env.GITHUB_SHA ?? "local",
      assumptions: study.assumptions,
      convergenceDiagnostics: study.convergenceDiagnostics,
      gridConvergence: study.gridConvergence,
      rows: study.rows,
      directionalMeshStudy: {
        interpretation: "user notation is divisionsY x divisionsX",
        convergenceDiagnostics: directionalStudy.convergenceDiagnostics,
        rows: directionalStudy.rows
      }
    };
    console.log("Q8_CANTILEVER_STRESS_JSON " + JSON.stringify(evidence));
    expect(study.rows).toHaveLength(6);
    expect(study.convergenceDiagnostics.stressErrorLogLogFit.sampleCount).toBe(6);
    expect(study.convergenceDiagnostics.displacementErrorLogLogFit.sampleCount).toBe(6);
    for (const diagnostic of [
      study.gridConvergence.tipDeflection,
      study.gridConvergence.interiorSigmaXX
    ]) {
      expect(diagnostic.gridSequence).toEqual([
        { divisionsX: 6, divisionsY: 2 },
        { divisionsX: 12, divisionsY: 4 },
        { divisionsX: 24, divisionsY: 8 }
      ]);
      if (diagnostic.observedOrder === null) {
        expect(diagnostic.extrapolatedValue).toBeNull();
        expect(diagnostic.fineGridGciPercent).toBeNull();
        expect(diagnostic.mediumGridGciPercent).toBeNull();
        expect(diagnostic.asymptoticRatio).toBeNull();
      } else {
        expect(diagnostic.observedOrder).toBeGreaterThan(0);
        expect(Number.isFinite(diagnostic.extrapolatedValue)).toBe(true);
        expect(Number.isFinite(diagnostic.fineGridGciPercent)).toBe(true);
        expect(Number.isFinite(diagnostic.mediumGridGciPercent)).toBe(true);
        expect(Number.isFinite(diagnostic.asymptoticRatio)).toBe(true);
      }
    }
    expect(study.rows.map(row => [row.divisionsX, row.divisionsY])).toEqual([
      [6, 2], [9, 3], [12, 4], [18, 6], [24, 8], [36, 12]
    ]);
    expect(directionalStudy.rows.map(row => [row.divisionsX, row.divisionsY])).toEqual([
      [6, 2], [12, 4], [20, 8], [24, 8], [30, 12]
    ]);
    expect(directionalStudy.rows[2].observedOrderFromPrevious).toBeNull();
    expect(directionalStudy.rows[2].stressObservedOrderFromPrevious).toBeNull();
    for (const [index, row] of directionalStudy.rows.entries()) {
      expect(row.nodalDofs).toBeLessThanOrEqual(4000);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(row.stressSampleCount).toBe(12);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5)).toBe(true);
      expect(Number.isFinite(row.stressOverlayPartitionDensityRelativeDifference)).toBe(true);
      expect(Number.isFinite(row.stressOverlayPhaseShiftRelativeDifference)).toBe(true);
      expect(row.stressOverlayPhaseShiftQuadraturePointCount).toBe(1125);
      if (index > 0) {
        expect(row.refinementRatioFromPrevious).toBeGreaterThan(1);
        // Unequal X/Y refinement ratios do not support a scalar observed order.
        const previous = directionalStudy.rows[index - 1];
        const ratioX = row.divisionsX / previous.divisionsX;
        const ratioY = row.divisionsY / previous.divisionsY;
        if (Math.abs(Math.log(ratioX / ratioY)) > 1e-8) {
          expect(row.observedOrderFromPrevious).toBeNull();
          expect(row.stressObservedOrderFromPrevious).toBeNull();
        }
      }
    }
    for (const row of study.rows) {
      expect(row.nodalDofs).toBeLessThanOrEqual(4000);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(Number.isFinite(row.integratedStressRelativeL2Error3x3)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition7x5)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition4x2)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition16x8)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5Partition32x16)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error9x9)).toBe(true);
      expect(Number.isFinite(row.stressOverlayPartitionDensityRelativeDifference)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5PhaseShifted)).toBe(true);
      expect(Number.isFinite(row.stressOverlayPhaseShiftRelativeDifference)).toBe(true);
      expect(row.stressOverlayPhaseShiftQuadraturePointCount).toBe(1125);
      expect(Number.isFinite(row.stressOverlayQuadrature7x7RelativeDifference)).toBe(true);
      expect(Number.isFinite(row.stressOverlayQuadrature9x9RelativeDifference)).toBe(true);
      expect(Number.isFinite(row.integratedStressRelativeL2Error5x5CoreRegion)).toBe(true);
      expect(Number.isFinite(row.stressOverlayCoreRegionRelativeDifference)).toBe(true);
      expect(row.stressOverlayPartition4x2QuadraturePointCount).toBe(200);
      expect(row.stressOverlayPartition16x8QuadraturePointCount).toBe(3200);
      expect(row.stressOverlayPartition32x16QuadraturePointCount).toBe(12800);
      expect(row.stressOverlayQuadrature7x7PointCount).toBe(1568);
      expect(row.stressOverlayQuadrature9x9PointCount).toBe(2592);
      expect(Number.isFinite(row.stressOverlayQuadratureRelativeDifference)).toBe(true);
      expect(row.stressOverlayQuadraturePointCount).toBe(800);
      expect(row.stressOverlaySensitivityQuadraturePointCount).toBe(288);
      expect(row.stressOverlayPartitionSensitivityQuadraturePointCount).toBe(875);
      expect(Number.isFinite(row.stressOverlayPartitionRelativeDifference)).toBe(true);
      expect(row.maximumInverseMappingResidual).toBeLessThan(1e-8);
      expect(row.minimumStressSampleDeterminantJ).toBeGreaterThan(0);
    }
  }, 600_000);

  it("keeps the default finest Q8 cantilever mesh below the nodal DOF cap", () => {
    const mesh = generateStructuredQ8Rectangle({
      width: 4, height: 0.2, divisionsX: 36, divisionsY: 12, materialId: "steel"
    });
    expect(mesh.elements).toHaveLength(432);
    expect(mesh.nodes).toHaveLength(1393);
    expect(mesh.nodes.length * 2).toBe(2786);
    expect(mesh.nodes.length * 2).toBeLessThanOrEqual(4000);
  });

  it("suppresses scalar observed order for non-proportional directional refinement", () => {
    const study = runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 },
      { divisionsX: 3, divisionsY: 2 }
    ]);
    const refined = study.rows[1];
    expect(refined.refinementRatioXFromPrevious).toBeCloseTo(1.5, 12);
    expect(refined.refinementRatioYFromPrevious).toBeCloseTo(2, 12);
    expect(refined.observedOrderFromPrevious).toBeNull();
    expect(refined.stressObservedOrderFromPrevious).toBeNull();
    expect(refined.interMeshStressRelativeL2Difference).not.toBeNull();
  });

  it("withholds GCI when the required nested three-grid sequence is absent", () => {
    const study = runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 },
      { divisionsX: 4, divisionsY: 2 },
      { divisionsX: 8, divisionsY: 4 }
    ]);
    expect(study.gridConvergence.tipDeflection.observedOrder).toBeNull();
    expect(study.gridConvergence.tipDeflection.fineGridGciPercent).toBeNull();
    expect(study.gridConvergence.tipDeflection.asymptoticCandidate).toBe(false);
    expect(study.gridConvergence.tipDeflection.diagnostic).toMatch(/requires the nested/);
  });

  it("rejects invalid resolutions and invalid material or load parameters", () => {
    expect(() => runQ8CantileverStudy([{ divisionsX: 2, divisionsY: 1 }])).toThrow(/at least two/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 }, { divisionsX: 0, divisionsY: 2 }
    ])).toThrow(/positive integer/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 2, divisionsY: 1 }, { divisionsX: 4, divisionsY: 2 }
    ], { youngsModulus: 0 })).toThrow(/positive dimensions/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 4, divisionsY: 2 }, { divisionsX: 2, divisionsY: 1 }
    ])).toThrow(/ordered from coarse to fine/);
    expect(() => runQ8CantileverStudy([
      { divisionsX: 4, divisionsY: 2 }, { divisionsX: 4, divisionsY: 2 }
    ])).toThrow(/ordered from coarse to fine/);
  });
});

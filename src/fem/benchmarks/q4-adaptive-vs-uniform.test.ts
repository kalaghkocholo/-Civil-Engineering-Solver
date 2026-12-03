import { describe, expect, it } from "vitest";
import { runQ4AdaptiveConvergenceStudy, runQ4AdaptiveCriticalZoneStudy, runQ4AdaptiveFiniteReferenceStudy, runQ4AdaptiveMultiCycleStudy, runQ4AdaptiveMultiCycleComparison, runQ4AdaptiveVsUniformStudy } from "./q4-adaptive-vs-uniform";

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

    const [threeBase, threeAdaptive, threeUniform] = threeRadialLayerStudy.rows;
    // Residual-v2 changes the Dörfler ranking; preserve the observed selected count
    // and independently assert the physical Kirsch error below.
    expect(threeRadialLayerStudy.adaptiveMarking.selectedElementCount).toBe(6);
    expect(threeAdaptive.dofs).toBeLessThan(threeUniform.dofs);
    // Residual-v2 can increase the combined indicator after refinement because
    // equilibrium and edge residuals are now included. Do not assert monotone
    // indicator decay; compare it with the independent physical QoI instead.
    expect(Number.isFinite(threeAdaptive.globalRecoveryErrorIndicator)).toBe(true);
    console.info("Q4_RESIDUAL_V2_ADAPTIVE_VS_UNIFORM=" + JSON.stringify({
      selectedElements: threeRadialLayerStudy.adaptiveMarking.selectedElementCount,
      base: { indicator: threeBase.globalRecoveryErrorIndicator, kirschError: threeBase.rmsKirschHoopRelativeError, dofs: threeBase.dofs },
      adaptive: { indicator: threeAdaptive.globalRecoveryErrorIndicator, kirschError: threeAdaptive.rmsKirschHoopRelativeError, dofs: threeAdaptive.dofs },
      uniform: { indicator: threeUniform.globalRecoveryErrorIndicator, kirschError: threeUniform.rmsKirschHoopRelativeError, dofs: threeUniform.dofs }
    }));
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
    expect(study.rows.every(row => Number.isFinite(row.kirschReferenceEnergyError)
      && row.kirschReferenceEnergyError > 0)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.sprRecoveryEffectivityIndex)
      && row.sprRecoveryEffectivityIndex > 0)).toBe(true);
    expect(study.rows.every(row => row.integratedGaussPointCount > 0 && row.integratedGaussPointCount <= row.elements * 4)).toBe(true);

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

  it("measures explicit critical-zone marking against global Dörfler at the same physical QoI", () => {
    const common = {
      halfWidth: 6, sampleRadius: 1.5, sampleCount: 8,
      baseCircumferentialDivisions: 8, baseRadialDivisions: 2,
      targetFraction: 0.5, adaptiveSolverBackend: "sparse" as const
    };
    const global = runQ4AdaptiveVsUniformStudy(common);
    const criticalZone = runQ4AdaptiveVsUniformStudy({
      ...common,
      criticalZones: [{
        center: { x: 0, y: 0 }, innerRadius: 1, outerRadius: 1.6, multiplier: 8
      }]
    });
    expect(global.adaptiveMarking.markingStrategy).toBe("global-dorfler");
    expect(criticalZone.adaptiveMarking.markingStrategy).toBe("critical-zone-weighted");
    expect(criticalZone.rows[1].strategy).toBe("adaptive-critical-zone-one-cycle");
    expect(criticalZone.adaptiveMarking.criticalZoneSelectedCount).toBeGreaterThan(0);
    expect(Number.isFinite(criticalZone.adaptiveMarking.selectedRawIndicatorFraction)).toBe(true);
    expect(global.rows.every(row => row.solver === "sparse-IC0-PCG")).toBe(true);
    expect(criticalZone.rows.every(row => row.solver === "sparse-IC0-PCG")).toBe(true);
    expect(global.rows.every(row => row.forceBalanceRelative < 1e-7)).toBe(true);
    expect(criticalZone.rows.every(row => row.forceBalanceRelative < 1e-7)).toBe(true);
    console.info("Q4_CRITICAL_ZONE_QOI_COMPARISON=" + JSON.stringify({
      global: {
        selected: global.adaptiveMarking.selectedElementCount,
        qoiError: global.rows[1].rmsKirschHoopRelativeError,
        dofs: global.rows[1].dofs
      },
      criticalZone: {
        selected: criticalZone.adaptiveMarking.selectedElementCount,
        selectedInsideZone: criticalZone.adaptiveMarking.criticalZoneSelectedCount,
        rawIndicatorFraction: criticalZone.adaptiveMarking.selectedRawIndicatorFraction,
        qoiError: criticalZone.rows[1].rmsKirschHoopRelativeError,
        dofs: criticalZone.rows[1].dofs
      },
      uniformQoiError: global.rows[2].rmsKirschHoopRelativeError,
      interpretation: "diagnostic only; no universal adaptive-superiority assertion"
    }));
  });

  it("supports a like-for-like sparse PCG comparison for all three mesh strategies", () => {
    const study = runQ4AdaptiveVsUniformStudy({
      halfWidth: 6, sampleRadius: 1.5, sampleCount: 8,
      baseCircumferentialDivisions: 8, baseRadialDivisions: 2,
      targetFraction: 0.5, adaptiveSolverBackend: "sparse"
    });
    expect(study.definition.adaptiveSolverBackend).toBe("sparse");
    expect(study.rows.every(row => row.solver === "sparse-IC0-PCG")).toBe(true);
    expect(study.rows.every(row => row.forceBalanceRelative < 1e-7)).toBe(true);
    expect(study.note.join(" ")).toMatch(/same requested tolerance/);
  });


  it("compares global and critical-zone marking over multiple cycles at approximately matched DOF budgets", () => {
    const study = runQ4AdaptiveMultiCycleComparison({
      halfWidth: 6, sampleRadius: 1.5, sampleCount: 8,
      baseCircumferentialDivisions: 8, baseRadialDivisions: 2,
      targetFraction: 0.5, maxCycles: 2, adaptiveSolverBackend: "sparse",
      criticalZones: [{ center: { x: 0, y: 0 }, innerRadius: 1, outerRadius: 2, multiplier: 2.5 }]
    });
    expect(study.globalDorfler.definition.markingStrategy).toBe("global-dorfler");
    expect(study.criticalZoneWeighted.definition.markingStrategy).toBe("critical-zone-weighted");
    expect(study.globalDorfler.rows.length).toBeGreaterThanOrEqual(2);
    expect(study.criticalZoneWeighted.rows.length).toBeGreaterThanOrEqual(2);
    expect(study.matchedDofPairs.length).toBeGreaterThanOrEqual(2);
    for (const pair of study.matchedDofPairs) {
      expect(pair.globalDofs).toBeGreaterThan(0);
      expect(pair.criticalZoneDofs).toBeGreaterThan(0);
      expect(pair.dofGapFraction).toBeGreaterThanOrEqual(0);
      expect(pair.dofGapFraction).toBeLessThanOrEqual(1);
      expect(Number.isFinite(pair.globalRmsKirschError)).toBe(true);
      expect(Number.isFinite(pair.criticalZoneRmsKirschError)).toBe(true);
      expect(Number.isFinite(pair.relativeErrorChangeFromGlobal)).toBe(true);
      expect(["global-dorfler", "critical-zone-weighted", "tie"]).toContain(pair.lowerErrorStrategy);
    }
    expect(study.interpretation.join(" ")).toMatch(/not a wall-clock or memory-cost match/);
  }, 180_000);

  it("rejects invalid mesh and marking inputs", () => {
    expect(() => runQ4AdaptiveVsUniformStudy({ baseCircumferentialDivisions: 10 }))
      .toThrow(/valid base mesh/);
    expect(() => runQ4AdaptiveVsUniformStudy({ targetFraction: 0 }))
      .toThrow(/valid base mesh/);
  });
});


describe("multi-cycle adaptive Q4 Kirsch study", () => {
  it("tracks independent stress error and equilibrium over completed cycles", () => {
    const study = runQ4AdaptiveMultiCycleStudy({
      halfWidth: 6,
      sampleRadius: 1.5,
      sampleCount: 8,
      baseCircumferentialDivisions: 8,
      baseRadialDivisions: 2,
      targetFraction: 0.5,
      maxCycles: 2
    });
    expect(study.rows).toHaveLength(3);
    expect(study.rows[0].cycle).toBe(0);
    expect(study.rows[study.rows.length - 1].cycle).toBe(study.rows.length - 1);
    for (const row of study.rows) {
      expect(row.dofs).toBe(row.nodes * 2);
      expect(Number.isFinite(row.globalRecoveryErrorIndicator)).toBe(true);
      expect(Number.isFinite(row.rmsKirschHoopRelativeError)).toBe(true);
      expect(Number.isFinite(row.maximumKirschHoopRelativeError)).toBe(true);
      expect(Number.isFinite(row.kirschReferenceEnergyError)).toBe(true);
      expect(Number.isFinite(row.sprRecoveryEffectivityIndex)).toBe(true);
      expect(row.integratedGaussPointCount).toBe(row.elements * 4);
      expect(row.forceBalanceRelative).toBeLessThan(1e-7);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(row.dofs).toBeLessThanOrEqual(300);
    }
    expect(study.rows[1].dofs).toBeGreaterThan(study.rows[0].dofs);
    expect(study.rows[2].dofs).toBeGreaterThan(study.rows[1].dofs);
    expect(study.note.join(" ")).toMatch(/not a proof of convergence/);
  });

  it("runs independent Kirsch checks for multiple sparse adaptive cycles", () => {
    const study = runQ4AdaptiveMultiCycleStudy({
      halfWidth: 6, sampleRadius: 1.5, sampleCount: 8,
      baseCircumferentialDivisions: 8, baseRadialDivisions: 2,
      targetFraction: 0.5, maxCycles: 2, adaptiveSolverBackend: "sparse"
    });
    expect(study.definition.adaptiveSolverBackend).toBe("sparse");
    expect(study.rows).toHaveLength(3);
    expect(study.rows.map(row => row.cycle)).toEqual([0, 1, 2]);
    expect(study.rows.every(row => row.dofs <= 10_000)).toBe(true);
    expect(study.rows.every(row => row.forceBalanceRelative < 1e-7)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.kirschReferenceEnergyError)
      && row.kirschReferenceEnergyError > 0)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.sprRecoveryEffectivityIndex)
      && row.sprRecoveryEffectivityIndex > 0)).toBe(true);
    expect(study.rows.every(row => row.integratedGaussPointCount > 0 && row.integratedGaussPointCount <= row.elements * 4)).toBe(true);
    expect(study.rows.every(row => row.solverMethod === "incomplete-cholesky-zero-fill-pcg")).toBe(true);
    expect(study.rows.every(row => (row.solverIterations ?? 0) > 0)).toBe(true);
    expect(study.rows.every(row => (row.solverRelativeResidual ?? 1) <= 1e-9)).toBe(true);
    expect(study.note.join(" ")).toMatch(/All adaptive cycles use sparse IC\(0\)-PCG/);
  });

  it("rejects a requested cycle count outside the bounded study range", () => {
    expect(() => runQ4AdaptiveMultiCycleStudy({ maxCycles: 0 })).toThrow(/one to three/);
    expect(() => runQ4AdaptiveMultiCycleStudy({ maxCycles: 4 })).toThrow(/one to three/);
  });
});



describe("finite-domain numerical reference for adaptive Q4", () => {
  it("compares all default meshes against a finer same-boundary-value Q4 reference", () => {
    const study = runQ4AdaptiveFiniteReferenceStudy();
    expect(study.rows).toHaveLength(18);
    expect(study.definition.solver).toBe("sparse-IC0-PCG");
    expect(study.definition.referenceCircumferentialDivisions).toBe(64);
    expect(study.definition.referenceRadialDivisions).toBe(16);
    expect(study.definition.verificationReferenceCircumferentialDivisions).toBe(96);
    expect(study.definition.verificationReferenceRadialDivisions).toBe(24);
    for (const row of study.rows) {
      expect(row.referenceDofs).toBeGreaterThan(row.dofs);
      expect(Number.isFinite(row.referenceStressRms) && row.referenceStressRms > 0).toBe(true);
      expect(Number.isFinite(row.rmsStressErrorRelativeToFiniteReference)
        && row.rmsStressErrorRelativeToFiniteReference >= 0).toBe(true);
      expect(Number.isFinite(row.maximumStressErrorNormalizedByReferenceRms)
        && row.maximumStressErrorNormalizedByReferenceRms >= 0).toBe(true);
      expect(Number.isFinite(row.referenceKirschRmsRelativeError)).toBe(true);
      expect(Number.isFinite(row.referenceMeshRelativeChange)
        && row.referenceMeshRelativeChange >= 0).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-7);
      expect(row.referenceForceBalanceRelative).toBeLessThan(1e-7);
      expect(Number.isFinite(row.freeDofResidual) && row.freeDofResidual >= 0).toBe(true);
    }
    console.info("Q4_FINITE_REFERENCE_DATA=" + JSON.stringify({
      definition: study.definition,
      rows: study.rows
    }));
    expect(study.note.join(" ")).toMatch(/not exact solutions or independent formulations/);
  }, 120_000);

  it("rejects a reference mesh that is not finer than uniform candidates", () => {
    expect(() => runQ4AdaptiveFiniteReferenceStudy({
      geometries: [{ id: "compact", radius: 1, halfWidth: 4 }],
      resolutions: [{ circumferentialDivisions: 8, radialDivisions: 2 }],
      referenceCircumferentialDivisions: 16,
      referenceRadialDivisions: 4
    })).toThrow(/must be finer/);
  });
});

describe("cross-geometry adaptive Q4 convergence study", () => {
  it("records the complete default cross-geometry convergence dataset", () => {
    const study = runQ4AdaptiveConvergenceStudy();
    expect(study.rows).toHaveLength(18);
    expect(study.definition.geometries.map(item => item.id)).toEqual([
      "compact-domain", "wide-domain"
    ]);
    expect(study.definition.resolutions).toHaveLength(3);
    expect(study.rows.every(row => Number.isFinite(row.rmsKirschHoopRelativeError)
      && row.rmsKirschHoopRelativeError > 0)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.observedStressErrorOrder)
      || row.observedStressErrorOrder === null)).toBe(true);
    expect(study.rows.every(row => row.forceBalanceRelative < 1e-7)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.freeDofResidual)
      && row.freeDofResidual >= 0)).toBe(true);
    // Keep the complete numerical record in the CI log so the measured
    // convergence trends can be reviewed without asserting monotonicity.
    console.info("Q4_DEFAULT_CONVERGENCE_DATA=" + JSON.stringify({
      definition: study.definition,
      rows: study.rows.map(row => ({
        geometryId: row.geometryId,
        circumferentialDivisions: row.circumferentialDivisions,
        radialDivisions: row.radialDivisions,
        strategy: row.strategy,
        nodes: row.nodes,
        elements: row.elements,
        dofs: row.dofs,
        refinedElementCount: row.refinedElementCount,
        hProxy: row.hProxy,
        rmsKirschHoopRelativeError: row.rmsKirschHoopRelativeError,
        maximumKirschHoopRelativeError: row.maximumKirschHoopRelativeError,
        globalRecoveryErrorIndicator: row.globalRecoveryErrorIndicator,
        kirschReferenceEnergyError: row.kirschReferenceEnergyError,
        sprRecoveryEffectivityIndex: row.sprRecoveryEffectivityIndex,
        forceBalanceRelative: row.forceBalanceRelative,
        freeDofResidual: row.freeDofResidual,
        observedStressErrorOrder: row.observedStressErrorOrder
      }))
    }));
  }, 120_000);

  it("compares all refinement strategies across multiple geometries and mesh resolutions", () => {
    const study = runQ4AdaptiveConvergenceStudy({
      geometries: [
        { id: "compact", radius: 1, halfWidth: 4 },
        { id: "wide", radius: 1, halfWidth: 8 }
      ],
      resolutions: [
        { circumferentialDivisions: 8, radialDivisions: 2 },
        { circumferentialDivisions: 16, radialDivisions: 4 }
      ],
      sampleCount: 8,
      adaptiveSolverBackend: "sparse"
    });
    expect(study.rows).toHaveLength(12);
    for (const geometryId of ["compact", "wide"]) {
      const geometryRows = study.rows.filter(row => row.geometryId === geometryId);
      expect(geometryRows).toHaveLength(6);
      for (const strategy of ["base", "adaptive-one-cycle", "uniform-2x"] as const) {
        const strategyRows = geometryRows.filter(row => row.strategy === strategy);
        expect(strategyRows).toHaveLength(2);
        expect(strategyRows[0].observedStressErrorOrder).toBeNull();
        expect(strategyRows[1].observedStressErrorOrder === null
          || Number.isFinite(strategyRows[1].observedStressErrorOrder)).toBe(true);
        expect(strategyRows[1].dofs).toBeGreaterThan(strategyRows[0].dofs);
      }
    }
    expect(study.rows.every(row => Number.isFinite(row.hProxy) && row.hProxy > 0)).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.rmsKirschHoopRelativeError))).toBe(true);
    expect(study.rows.every(row => Number.isFinite(row.sprRecoveryEffectivityIndex)
      && row.sprRecoveryEffectivityIndex > 0)).toBe(true);
    expect(study.rows.every(row => row.forceBalanceRelative < 1e-7)).toBe(true);
    expect(study.note.join(" ")).toMatch(/not proof of convergence/);
  });

  it("rejects invalid geometry and non-refining resolution definitions", () => {
    expect(() => runQ4AdaptiveConvergenceStudy({
      geometries: [{ id: "same", radius: 1, halfWidth: 4 }, { id: "same", radius: 1, halfWidth: 8 }]
    })).toThrow(/valid geometries/);
    expect(() => runQ4AdaptiveConvergenceStudy({
      resolutions: [
        { circumferentialDivisions: 8, radialDivisions: 2 },
        { circumferentialDivisions: 16, radialDivisions: 2 }
      ]
    })).toThrow(/strictly refine/);
  });
});


describe("three-level Q4 critical-zone, stress-recovery and marking diagnostics", () => {
  it("checks the 128x32 finite reference and local adaptive marking at multiple radii", () => {
    const study = runQ4AdaptiveCriticalZoneStudy();
    expect(study.definition.referenceMeshes).toEqual([
      { circumferentialDivisions: 64, radialDivisions: 16 },
      { circumferentialDivisions: 96, radialDivisions: 24 },
      { circumferentialDivisions: 128, radialDivisions: 32 }
    ]);
    expect(study.definition.maximumReferenceDofs).toBeLessThanOrEqual(10_000);
    expect(study.recoveryRows).toHaveLength(90);
    expect(study.referenceConvergenceRows).toHaveLength(12);
    expect(study.candidateReferenceErrorRows).toHaveLength(144);
    expect(study.markingRows).toHaveLength(6);
    expect(study.criticalZoneMarkingRows).toHaveLength(6);
    expect(study.budgetMatchedRows).toHaveLength(6);
    for (const row of study.budgetMatchedRows) {
      expect(row.targetDofs).toBeGreaterThan(0);
      expect(row.globalDofs).toBeGreaterThan(0);
      expect(row.criticalZoneDofs).toBeGreaterThan(0);
      expect(Number.isFinite(row.globalBudgetDeltaFraction)).toBe(true);
      expect(Number.isFinite(row.criticalZoneBudgetDeltaFraction)).toBe(true);
      expect(Number.isFinite(row.globalNearHoleRmsError) && row.globalNearHoleRmsError >= 0).toBe(true);
      expect(Number.isFinite(row.criticalZoneNearHoleRmsError) && row.criticalZoneNearHoleRmsError >= 0).toBe(true);
    }
    for (const row of study.recoveryRows) {
      expect(Number.isFinite(row.sprHoopRms) && row.sprHoopRms > 0).toBe(true);
      expect(Number.isFinite(row.extrapolatedHoopRms) && row.extrapolatedHoopRms > 0).toBe(true);
      expect(Number.isFinite(row.recoveryDifferenceRmsNormalized)
        && row.recoveryDifferenceRmsNormalized >= 0).toBe(true);
      expect(Number.isFinite(row.recoveryDifferenceMaximumNormalized)
        && row.recoveryDifferenceMaximumNormalized >= 0).toBe(true);
      expect(Number.isFinite(row.sprPeakHoop)).toBe(true);
      expect(Number.isFinite(row.sprPeakAngleDegrees)).toBe(true);
      expect(Number.isFinite(row.extrapolatedPeakHoop)).toBe(true);
      expect(Number.isFinite(row.extrapolatedPeakAngleDegrees)).toBe(true);
    }
    for (const row of study.referenceConvergenceRows) {
      expect(Number.isFinite(row.relativeSprFieldChange) && row.relativeSprFieldChange >= 0).toBe(true);
      expect(Number.isFinite(row.maximumDifferenceNormalizedByFineRms)
        && row.maximumDifferenceNormalizedByFineRms >= 0).toBe(true);
    }
    for (const row of study.candidateReferenceErrorRows) {
      expect(Number.isFinite(row.rmsDifferenceNormalizedByReference)
        && row.rmsDifferenceNormalizedByReference >= 0).toBe(true);
      expect(Number.isFinite(row.maximumDifferenceNormalizedByReference)
        && row.maximumDifferenceNormalizedByReference >= 0).toBe(true);
    }
    for (const row of [...study.markingRows, ...study.criticalZoneMarkingRows]) {
      expect(row.selectedElementCount).toBeGreaterThan(0);
      expect(row.selectedElementCount).toBeLessThanOrEqual(row.baseElementCount);
      expect(row.selectedIndicatorFraction).toBeGreaterThanOrEqual(0);
      expect(row.selectedIndicatorFraction).toBeLessThanOrEqual(1 + 1e-8);
      expect(row.selectedReferenceErrorFraction).toBeGreaterThanOrEqual(0);
      expect(row.selectedReferenceErrorFraction).toBeLessThanOrEqual(1 + 1e-8);
      expect(row.spearmanIndicatorVsReferenceError).toBeGreaterThanOrEqual(-1);
      expect(row.spearmanIndicatorVsReferenceError).toBeLessThanOrEqual(1);
      expect(row.selectedElementsNearHoleFraction).toBeGreaterThanOrEqual(0);
      expect(row.selectedElementsNearHoleFraction).toBeLessThanOrEqual(1);
      expect(row.criticalRingCoverageAt1_05R).toBeGreaterThanOrEqual(0);
      expect(row.criticalRingCoverageAt1_05R).toBeLessThanOrEqual(1);
    }
    console.info("Q4_CRITICAL_ZONE_DATA=" + JSON.stringify(study));
    expect(study.notes.join(" ")).toMatch(/not certified estimator efficiency/);
  }, 180_000);

  it("rejects invalid critical-zone sampling and mesh options", () => {
    expect(() => runQ4AdaptiveCriticalZoneStudy({ radiusFactors: [1.05] }))
      .toThrow(/valid geometries, radii/);
    expect(() => runQ4AdaptiveCriticalZoneStudy({
      resolutions: [{ circumferentialDivisions: 10, radialDivisions: 2 }]
    })).toThrow(/strictly refine/);
  });
});

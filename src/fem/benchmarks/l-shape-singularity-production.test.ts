declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import {
  runLShapeSingularityStudy,
  L_SHAPE_WILLIAMS_STRESS_SLOPE_270
} from "./l-shape-singularity";

const enabled = process.env.RUN_L_SHAPE_EVIDENCE === "1";

describe("production L-shape Q4 formulation evidence", () => {
  it.skipIf(!enabled)("records near-corner three-formulation radial stress and mesh-convergence data", () => {
    const input = {
      halfWidth: 1,
      E: 70e9,
      nu: 0.3,
      thickness: 0.005,
      imposedStrain: 1e-4
    };
    // Refine the meshes and move the fixed physical sampling radii toward the singular corner.
    const resolutions = [32, 48, 64];
    const radii = [0.24, 0.19, 0.14, 0.09, 0.05];
    const formulations = ["standard", "pian-sumihara", "eas5"] as const;
    const studies = Object.fromEntries(formulations.map(formulation => [
      formulation,
      runLShapeSingularityStudy(input, resolutions, radii, formulation)
    ]));
    // Isolate radial sample-count sensitivity while keeping the physical interval and mesh levels fixed.
    // The sample locations are uniformly distributed between r=0.24 and r=0.05.
    const radialSampleCounts = [5, 6, 7];
    const radialSamplingSensitivity = Object.fromEntries(formulations.map(formulation => {
      const samples = radialSampleCounts.map(sampleCount => {
        const sampleRadii = Array.from({ length: sampleCount }, (_, index) =>
          0.24 - (0.19 * index) / (sampleCount - 1)
        );
        const sampleStudy = runLShapeSingularityStudy(input, resolutions, sampleRadii, formulation);
        const fit = sampleStudy.radialStressPowerLawFit;
        const finest = sampleStudy.levels[sampleStudy.levels.length - 1];
        const uniqueGaussPoints = new Set(finest.pathSamples.map(sample =>
          `${sample.gaussX.toFixed(10)},${sample.gaussY.toFixed(10)}`
        )).size;
        expect(fit).not.toBeNull();
        expect(Number.isFinite(fit!.order)).toBe(true);
        expect(Number.isFinite(fit!.amplitude)).toBe(true);
        expect(Number.isFinite(fit!.background)).toBe(true);
        expect(Number.isFinite(fit!.rSquared)).toBe(true);
        expect(Number.isFinite(fit!.rootMeanSquareError)).toBe(true);
        return {
          sampleCount,
          radii: sampleRadii,
          stressSamples: finest.pathSamples.map(sample => ({
            radius: sample.radius,
            maximumPrincipalStress: sample.maximumPrincipalStress,
            gaussX: sample.gaussX,
            gaussY: sample.gaussY,
            samplingDistance: sample.samplingDistance
          })),
          uniqueGaussPoints,
          maximumSamplingDistance: Math.max(...finest.pathSamples.map(sample => sample.samplingDistance)),
          maximumSamplingDistanceOverH: Math.max(...finest.pathSamples.map(sample => sample.samplingDistance)) / finest.h,
          fit
        };
      });
      const baseline = samples[0].fit!;
      const changesFromFiveSamples = samples.slice(1).map(sample => {
        const fit = sample.fit!;
        return {
          sampleCount: sample.sampleCount,
          order: { absolute: fit.order - baseline.order },
          amplitude: { absolute: fit.amplitude - baseline.amplitude, relative: (fit.amplitude - baseline.amplitude) / Math.abs(baseline.amplitude) },
          background: { absolute: fit.background - baseline.background, relative: (fit.background - baseline.background) / Math.max(Math.abs(baseline.background), Number.MIN_VALUE) },
          rSquared: { absolute: fit.rSquared - baseline.rSquared },
          rootMeanSquareError: { absolute: fit.rootMeanSquareError - baseline.rootMeanSquareError, relative: (fit.rootMeanSquareError - baseline.rootMeanSquareError) / Math.max(baseline.rootMeanSquareError, Number.MIN_VALUE) }
        };
      });
      return [formulation, { samples, changesFromFiveSamples }];
    }));
    // Mesh-size sensitivity: retain fixed physical radii and compare the prior 64 mesh
    // against two finer meshes. Solver cost is recorded as observed wall time, not a portable benchmark.
    const meshSensitivityResolutions = [64, 72, 80];
    const meshSensitivity = Object.fromEntries(formulations.map(formulation => {
      const meshStudy = runLShapeSingularityStudy(input, meshSensitivityResolutions, radii, formulation);
      expect(meshStudy.levels).toHaveLength(meshSensitivityResolutions.length);
      expect(meshStudy.levels.every(level =>
        level.relativeResidual <= 1e-9
        && Number.isFinite(level.forceBalanceRelative)
        && Number.isFinite(level.solveTimeMs)
        && level.solveTimeMs > 0
      )).toBe(true);
      expect(meshStudy.meshConvergence).toHaveLength(radii.length);
      expect(meshStudy.meshConvergence.every(item =>
        item.relativeDifferenceFromFinest.length === meshSensitivityResolutions.length
        && item.relativeDifferenceFromFinest.every(Number.isFinite)
      )).toBe(true);
      return [formulation, {
        resolutions: meshSensitivityResolutions,
        levels: meshStudy.levels.map(level => ({
          divisionsPerSide: level.divisionsPerSide,
          h: level.h,
          nodes: level.nodes,
          elements: level.elements,
          dofs: level.dofs,
          iterations: level.iterations,
          relativeResidual: level.relativeResidual,
          forceBalanceRelative: level.forceBalanceRelative,
          solveTimeMs: level.solveTimeMs,
          maximumSamplingDistance: Math.max(...level.pathSamples.map(sample => sample.samplingDistance)),
          maximumSamplingDistanceOverH: Math.max(...level.pathSamples.map(sample => sample.samplingDistance)) / level.h
        })),
        meshConvergence: meshStudy.meshConvergence,
        radialStressPowerLawFit: meshStudy.radialStressPowerLawFit,
        stressComponentFits: meshStudy.stressComponentFits
      }];
    }));
    const evidence = {
      schemaVersion: 5,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      benchmark: "270-degree traction-free re-entrant corner",
      input,
      resolutions,
      radii,
      radialSamplingSensitivity,
      meshSensitivity,
      theoreticalStressSlope: L_SHAPE_WILLIAMS_STRESS_SLOPE_270,
      studies,
      interpretation: [
        "Williams' leading symmetric 270-degree wedge eigenvalue gives a theoretical stress exponent of approximately -0.4555163.",
        "The radial fit uses five fixed physical radii closer to the corner than the initial study; it remains diagnostic because boundary loading may mix eigenmodes and nearest-Gauss-point sampling can bias the slope.",
        "The coarsest meshes may not resolve the smallest radius; convergence is reported against the finest supplied mesh and sampling offsets are retained in the artifact.",
        "The singular corner peak is not used as a convergence quantity.",
        "Radial sample-count sensitivity compares 5, 6, and 7 uniformly spaced physical radii over the same interval and mesh levels for each Q4 formulation; fit-parameter changes and nearest-Gauss-point sampling offsets are recorded.",
        "Unique Gauss-point counts and maximum sampling offsets must be inspected alongside fit changes because denser target radii do not guarantee denser independent FE stress samples.",
        "Mesh-size sensitivity compares 64, 72, and 80 divisions per side at fixed physical radii; node, element, DOF, iteration, residual, force-balance, sampling-offset, and observed solve-time data are recorded.",
        "Observed solve times are environment-dependent cost indicators and are not portable performance guarantees.",
        "The signed sigma_x, sigma_y, and tau_xy values are retained separately; their magnitude-based power-law fits are reported alongside maximum principal stress.",
        "This is numerical Q4 evidence with a Williams asymptotic reference, not a full-field exact solution or experimental validation."
      ]
    };
    console.log("L_SHAPE_EVIDENCE_JSON", JSON.stringify(evidence));

    for (const formulation of formulations) {
      const study = studies[formulation];
      expect(study.elementFormulation).toBe(formulation);
      expect(study.levels).toHaveLength(resolutions.length);
      expect(study.levels.every(level => level.elementFormulation === formulation)).toBe(true);
      expect(study.levels.every(level => level.relativeResidual <= 1e-9)).toBe(true);
      expect(study.levels.every(level => Number.isFinite(level.forceBalanceRelative))).toBe(true);
      expect(study.levels.every(level => level.pathSamples.every(sample =>
        Number.isFinite(sample.maximumPrincipalStress) && sample.maximumPrincipalStress > 0
        && Number.isFinite(sample.stressX) && Number.isFinite(sample.stressY) && Number.isFinite(sample.shearXY)
      ))).toBe(true);
      for (const componentFit of Object.values(study.stressComponentFits)) {
        expect(componentFit === null || (
          Number.isFinite(componentFit.order)
          && Number.isFinite(componentFit.amplitude)
          && Number.isFinite(componentFit.background)
          && Number.isFinite(componentFit.rSquared)
          && Number.isFinite(componentFit.rootMeanSquareError)
        )).toBe(true);
      }
      const finest = study.levels[study.levels.length - 1];
      expect(finest.pathSamples.every(sample => sample.samplingDistance <= 0.35 * finest.h)).toBe(true);
      expect(new Set(finest.pathSamples.map(sample => `${sample.gaussX.toFixed(10)},${sample.gaussY.toFixed(10)}`)).size)
        .toBe(radii.length);
      expect(study.radialStressFit).not.toBeNull();
      expect(Number.isFinite(study.radialStressFit!.order)).toBe(true);
      expect(Number.isFinite(study.radialStressFit!.rSquared)).toBe(true);
      expect(study.radialStressPowerLawFit).not.toBeNull();
      expect(Number.isFinite(study.radialStressPowerLawFit!.order)).toBe(true);
      expect(study.radialStressPowerLawFit!.amplitude).toBeGreaterThan(0);
      expect(Number.isFinite(study.radialStressPowerLawFit!.background)).toBe(true);
      expect(Number.isFinite(study.radialStressPowerLawFit!.rSquared)).toBe(true);
      expect(Number.isFinite(study.radialStressPowerLawFit!.rootMeanSquareError)).toBe(true);
      expect(study.meshConvergence).toHaveLength(radii.length);
      expect(study.meshConvergence.every(item =>
        item.relativeDifferenceFromFinest.length === resolutions.length
        && item.relativeDifferenceFromFinest.every(Number.isFinite)
      )).toBe(true);
    }
  }, 240_000);
});

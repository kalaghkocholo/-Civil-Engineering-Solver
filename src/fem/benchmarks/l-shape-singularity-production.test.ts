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
    const evidence = {
      schemaVersion: 3,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      benchmark: "270-degree traction-free re-entrant corner",
      input,
      resolutions,
      radii,
      theoreticalStressSlope: L_SHAPE_WILLIAMS_STRESS_SLOPE_270,
      studies,
      interpretation: [
        "Williams' leading symmetric 270-degree wedge eigenvalue gives a theoretical stress exponent of approximately -0.4555163.",
        "The radial fit uses five fixed physical radii closer to the corner than the initial study; it remains diagnostic because boundary loading may mix eigenmodes and nearest-Gauss-point sampling can bias the slope.",
        "The coarsest meshes may not resolve the smallest radius; convergence is reported against the finest supplied mesh and sampling offsets are retained in the artifact.",
        "The singular corner peak is not used as a convergence quantity.",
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
      ))).toBe(true);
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

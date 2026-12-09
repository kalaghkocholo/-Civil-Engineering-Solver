declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import {
  runLShapeSingularityStudy,
  L_SHAPE_WILLIAMS_STRESS_SLOPE_270
} from "./l-shape-singularity";

const enabled = process.env.RUN_L_SHAPE_EVIDENCE === "1";

describe("production L-shape Q4 formulation evidence", () => {
  it.skipIf(!enabled)("records three-formulation radial stress and mesh-convergence data", () => {
    const input = {
      halfWidth: 1,
      E: 70e9,
      nu: 0.3,
      thickness: 0.005,
      imposedStrain: 1e-4
    };
    const resolutions = [16, 24, 32];
    const radii = [0.55, 0.45, 0.35];
    const formulations = ["standard", "pian-sumihara", "eas5"] as const;
    const studies = Object.fromEntries(formulations.map(formulation => [
      formulation,
      runLShapeSingularityStudy(input, resolutions, radii, formulation)
    ]));
    const evidence = {
      schemaVersion: 1,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      benchmark: "270-degree traction-free re-entrant corner",
      input,
      resolutions,
      radii,
      theoreticalStressSlope: L_SHAPE_WILLIAMS_STRESS_SLOPE_270,
      studies,
      interpretation: [
        "Williams' leading symmetric 270-degree wedge eigenvalue gives a theoretical stress exponent of approximately -0.4555163.",
        "The fitted radial slope is diagnostic only: boundary loading can mix eigenmodes, while finite-domain effects and nearest-Gauss-point offsets can bias it.",
        "Mesh convergence is reported at fixed nonzero physical radii; the singular corner peak is not used as a convergence quantity.",
        "This is numerical Q4 evidence, not a full-field exact solution or experimental validation."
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
      expect(study.radialStressFit).not.toBeNull();
      expect(Number.isFinite(study.radialStressFit!.order)).toBe(true);
      expect(Number.isFinite(study.radialStressFit!.rSquared)).toBe(true);
      expect(study.meshConvergence).toHaveLength(radii.length);
      expect(study.meshConvergence.every(item =>
        item.relativeDifferenceFromFinest.length === resolutions.length
        && item.relativeDifferenceFromFinest.every(Number.isFinite)
      )).toBe(true);
    }
  }, 240_000);
});

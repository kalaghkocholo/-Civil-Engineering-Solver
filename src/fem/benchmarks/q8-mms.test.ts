declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ8MmsStudy, runQ8Q9MmsComparison, runQ9QuadratureSensitivity } from "./q8-mms";

const formulations = ["plane-stress", "plane-strain"] as const;
const resolutions = [
  { divisionsX: 4, divisionsY: 4 },
  { divisionsX: 8, divisionsY: 8 },
  { divisionsX: 12, divisionsY: 12 }
];
const quadratureSensitivityResolutions = [
  { divisionsX: 8, divisionsY: 8 },
  { divisionsX: 16, divisionsY: 16 },
  { divisionsX: 24, divisionsY: 24 }
];
const randomDistortionEvidenceResolutions = [
  { divisionsX: 4, divisionsY: 4 },
  { divisionsX: 8, divisionsY: 8 },
  { divisionsX: 12, divisionsY: 12 },
  { divisionsX: 16, divisionsY: 16 },
  { divisionsX: 24, divisionsY: 24 }
];
const affineSkewEvidenceResolutions = [
  { divisionsX: 4, divisionsY: 4 },
  { divisionsX: 8, divisionsY: 8 },
  { divisionsX: 12, divisionsY: 12 },
  { divisionsX: 16, divisionsY: 16 },
  { divisionsX: 24, divisionsY: 24 }
];
const curvedSideEvidenceResolutions = [
  { divisionsX: 4, divisionsY: 4 },
  { divisionsX: 8, divisionsY: 8 },
  { divisionsX: 12, divisionsY: 12 },
  { divisionsX: 16, divisionsY: 16 },
  { divisionsX: 24, divisionsY: 24 }
];
const q8Q9ComparisonResolutions = [
  { divisionsX: 4, divisionsY: 4 },
  { divisionsX: 8, divisionsY: 8 },
  { divisionsX: 12, divisionsY: 12 },
  { divisionsX: 16, divisionsY: 16 },
  { divisionsX: 24, divisionsY: 24 }
];
const distortedEvidenceResolutions = [
  { divisionsX: 4, divisionsY: 4 },
  { divisionsX: 8, divisionsY: 8 },
  { divisionsX: 12, divisionsY: 12 },
  { divisionsX: 16, divisionsY: 16 },
  { divisionsX: 24, divisionsY: 24 },
  { divisionsX: 32, divisionsY: 32 }
];

describe("Q8 manufactured-solution verification", () => {
  it.each(formulations)("checks displacement, strain-energy and stress convergence for %s", formulation => {
    const study = runQ8MmsStudy(resolutions, formulation);
    expect(study.assumptions.formulation).toBe(formulation);
    expect(study.assumptions.bodyForce).toContain("nonzero");
    expect(study.assumptions.normQuadrature).toContain("7x7");
    expect(study.rows).toHaveLength(3);
    expect(study.displacementErrorLogLogFit.sampleCount).toBe(3);
    expect(study.strainEnergyErrorLogLogFit.sampleCount).toBe(3);
    expect(study.stressErrorLogLogFit.sampleCount).toBe(3);
    expect(study.nodalInterpolationDisplacementErrorLogLogFit.sampleCount).toBe(3);
    expect(study.nodalInterpolationStrainEnergyErrorLogLogFit.sampleCount).toBe(3);
    expect(study.nodalInterpolationStressErrorLogLogFit.sampleCount).toBe(3);
    expect(study.nodalInterpolationDisplacementErrorLogLogFit.sampleCount).toBe(3);
    expect(study.nodalInterpolationStrainEnergyErrorLogLogFit.sampleCount).toBe(3);
    expect(study.nodalInterpolationStressErrorLogLogFit.sampleCount).toBe(3);
    for (const row of study.rows) {
      expect(row.formulation).toBe(formulation);
      expect(row.stiffnessIntegrationOrder).toBe(3);
      expect(row.nodes).toBeGreaterThan(0);
      expect(row.elements).toBe(row.divisionsX * row.divisionsY);
      expect(row.nodalDofs).toBe(row.nodes * 2);
      expect(row.solverDofs).toBeGreaterThan(0);
      for (const key of [
        "displacementRelativeL2Error3x3", "displacementRelativeL2Error7x7",
        "strainEnergyRelativeL2Error3x3", "strainEnergyRelativeL2Error7x7",
        "stressRelativeL2Error3x3", "stressRelativeL2Error7x7",
        "nodalInterpolationDisplacementRelativeL2Error7x7",
        "nodalInterpolationStrainEnergyRelativeL2Error7x7",
        "nodalInterpolationStressRelativeL2Error7x7",
        "femToNodalInterpolationDisplacementRatio",
        "femToNodalInterpolationStrainEnergyRatio",
        "femToNodalInterpolationStressRatio",
        "quadratureRelativeDifference"
      ] as const) {
        expect(row[key]).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(row[key])).toBe(true);
      }
      expect(row.forceBalanceReference).toBeGreaterThan(0);
      expect(Number.isFinite(row.forceBalanceRelative)).toBe(true);
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(row.freeDofResidual).toBeLessThan(1e-4);
      expect(Number.isFinite(row.bodyForceX) && row.bodyForceX !== 0).toBe(true);
      expect(Number.isFinite(row.bodyForceY) && row.bodyForceY !== 0).toBe(true);
      expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
      expect(row.jacobianStatus).toBe("valid");
    }
    for (const row of study.rows.slice(1)) {
      expect(row.refinementRatio).toBeGreaterThan(1);
      expect(row.displacementObservedOrder).not.toBeNull();
      expect(row.strainEnergyObservedOrder).not.toBeNull();
      expect(row.stressObservedOrder).not.toBeNull();
      expect(Number.isFinite(row.displacementObservedOrder!)).toBe(true);
      expect(Number.isFinite(row.strainEnergyObservedOrder!)).toBe(true);
      expect(Number.isFinite(row.stressObservedOrder!)).toBe(true);
    }
    expect(study.displacementErrorLogLogFit.monotonicallyDecreasing).toBe(true);
    expect(study.strainEnergyErrorLogLogFit.monotonicallyDecreasing).toBe(true);
    expect(study.stressErrorLogLogFit.monotonicallyDecreasing).toBe(true);
  });

  it.each(formulations)("checks 3x3 versus 5x5 stiffness quadrature sensitivity for %s", formulation => {
    const full = runQ8MmsStudy(resolutions, formulation, "bilinear-angular-checkerboard", 3);
    const over = runQ8MmsStudy(resolutions, formulation, "bilinear-angular-checkerboard", 5);
    expect(full.assumptions.stiffnessIntegrationOrder).toBe(3);
    expect(over.assumptions.stiffnessIntegrationOrder).toBe(5);
    expect(full.rows.map(row => [row.divisionsX, row.divisionsY]))
      .toEqual(over.rows.map(row => [row.divisionsX, row.divisionsY]));
    for (let i = 0; i < full.rows.length; i++) {
      const a = full.rows[i], b = over.rows[i];
      expect(a.stiffnessIntegrationOrder).toBe(3);
      expect(b.stiffnessIntegrationOrder).toBe(5);
      expect(a.bodyForceX).toBe(b.bodyForceX);
      expect(a.bodyForceY).toBe(b.bodyForceY);
      expect(a.jacobianStatus).toBe("valid");
      expect(b.jacobianStatus).toBe("valid");
      expect(Number.isFinite(a.strainEnergyRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(b.strainEnergyRelativeL2Error7x7)).toBe(true);
      expect(a.forceBalanceReference).toBeGreaterThan(0);
      expect(Number.isFinite(a.forceBalanceRelative)).toBe(true);
      expect(a.forceBalanceRelative).toBeLessThan(1e-8);
      expect(b.forceBalanceReference).toBeGreaterThan(0);
      expect(Number.isFinite(b.forceBalanceRelative)).toBe(true);
      expect(b.forceBalanceRelative).toBeLessThan(1e-8);
    }
  });

  it.each(formulations)("checks the affine-skew control family for %s", formulation => {
    const study = runQ8MmsStudy(resolutions, formulation, "affine-skew");
    expect(study.assumptions.meshFamily).toBe("affine-skew");
    expect(study.assumptions.meshShearParameter).toBe(0.25);
    expect(study.assumptions.meshGeometry).toContain("affine parallelograms");
    expect(study.rows).toHaveLength(3);
    for (const row of study.rows) {
      expect(row.meshShearParameter).toBe(0.25);
      expect(row.stiffnessIntegrationOrder).toBe(3);
      expect(row.meshDistortionAmplitude).toBe(0);
      expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
      expect(row.minimumScaledJacobian).toBeGreaterThan(0);
      expect(row.jacobianStatus).toBe("valid");
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(Number.isFinite(row.displacementRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.strainEnergyRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.stressRelativeL2Error7x7)).toBe(true);
    }
  });

  it.each(formulations)("checks seeded random corner distortion reproducibility and mesh quality for %s", formulation => {
    const study = runQ8MmsStudy(resolutions, formulation, "seeded-random-corner");
    const repeated = runQ8MmsStudy(resolutions, formulation, "seeded-random-corner");
    expect(study.assumptions.meshFamily).toBe("seeded-random-corner");
    expect(study.assumptions.meshRandomSeed).toBe(20261202);
    expect(study.assumptions.meshDistortionAmplitude).toBe(0.06);
    expect(study.assumptions.meshGeometry).toContain("normalized rational coordinates");
    expect(study.rows).toHaveLength(3);
    for (let i = 0; i < study.rows.length; i++) {
      const row = study.rows[i], repeatRow = repeated.rows[i];
      expect(row.meshFamily).toBe("seeded-random-corner");
      expect(row.meshRandomSeed).toBe(20261202);
      expect(row.meshDistortionAmplitude).toBe(0.06);
      expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
      expect(row.minimumScaledJacobian).toBeGreaterThan(0);
      expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
      expect(row.jacobianStatus).toBe("valid");
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(row.displacementRelativeL2Error7x7).toBe(repeatRow.displacementRelativeL2Error7x7);
      expect(row.strainEnergyRelativeL2Error7x7).toBe(repeatRow.strainEnergyRelativeL2Error7x7);
      expect(row.stressRelativeL2Error7x7).toBe(repeatRow.stressRelativeL2Error7x7);
      expect(row.minimumScaledJacobian).toBe(repeatRow.minimumScaledJacobian);
    }
  });

  it.each(formulations)("checks the fixed-amplitude bilinear-angular checkerboard family for %s", formulation => {
    const study = runQ8MmsStudy(resolutions, formulation, "bilinear-angular-checkerboard");
    expect(study.assumptions.meshFamily).toBe("bilinear-angular-checkerboard");
    expect(study.assumptions.meshDistortionAmplitude).toBeGreaterThan(0);
    expect(study.assumptions.meshGeometry).toContain("straight midsides");
    expect(study.rows).toHaveLength(3);
    for (const row of study.rows) {
      expect(row.meshFamily).toBe("bilinear-angular-checkerboard");
      expect(row.meshDistortionAmplitude).toBe(0.1);
      expect(row.effectiveMeshSize).toBeGreaterThan(0);
      expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
      expect(row.minimumScaledJacobian).toBeGreaterThan(0);
      expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
      expect(row.jacobianStatus).toBe("valid");
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      for (const value of [
        row.displacementRelativeL2Error7x7,
        row.strainEnergyRelativeL2Error7x7,
        row.stressRelativeL2Error7x7
      ]) expect(Number.isFinite(value) && value >= 0).toBe(true);
    }
  });

  it("emits five-level seeded-random distortion evidence for both formulations when explicitly requested", () => {
    if (process.env.RUN_Q8_MMS_RANDOM_DISTORTION_EVIDENCE !== "1") return;
    for (const formulation of formulations) {
      const study = runQ8MmsStudy(randomDistortionEvidenceResolutions, formulation, "seeded-random-corner");
      const evidence = {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        commit: process.env.GITHUB_SHA ?? "local",
        assumptions: study.assumptions,
        displacementErrorLogLogFit: study.displacementErrorLogLogFit,
        strainEnergyErrorLogLogFit: study.strainEnergyErrorLogLogFit,
        stressErrorLogLogFit: study.stressErrorLogLogFit,
        nodalInterpolationDisplacementErrorLogLogFit: study.nodalInterpolationDisplacementErrorLogLogFit,
        nodalInterpolationStrainEnergyErrorLogLogFit: study.nodalInterpolationStrainEnergyErrorLogLogFit,
        nodalInterpolationStressErrorLogLogFit: study.nodalInterpolationStressErrorLogLogFit,
        rows: study.rows
      };
      console.log("Q8_MMS_RANDOM_DISTORTION_JSON " + JSON.stringify(evidence));
      expect(study.rows).toHaveLength(5);
      for (const row of study.rows) {
        expect(row.nodalDofs).toBeLessThanOrEqual(8000);
        expect(row.meshRandomSeed).toBe(20261202);
        expect(row.meshDistortionAmplitude).toBe(0.06);
        expect(row.jacobianStatus).toBe("valid");
        expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
        expect(row.minimumScaledJacobian).toBeGreaterThan(0);
        expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
        expect(row.forceBalanceRelative).toBeLessThan(1e-8);
        expect(row.momentBalanceRelative).toBeLessThan(1e-8);
        expect(row.solverRelativeResidual).toBeLessThan(1e-8);
        for (const value of [
          row.displacementRelativeL2Error7x7,
          row.strainEnergyRelativeL2Error7x7,
          row.stressRelativeL2Error7x7,
          row.nodalInterpolationDisplacementRelativeL2Error7x7,
          row.nodalInterpolationStrainEnergyRelativeL2Error7x7,
          row.nodalInterpolationStressRelativeL2Error7x7
        ]) expect(Number.isFinite(value) && value >= 0).toBe(true);
      }
    }
  }, 480_000);

  it.each(formulations)("checks geometry-consistent physical curved-top geometry for %s", formulation => {
    const study = runQ8MmsStudy(resolutions, formulation, "physical-curved-top");
    expect(study.assumptions.meshFamily).toBe("physical-curved-top");
    expect(study.assumptions.meshGeometry).toContain("y'=y*(1+0.12*sin(pi*x))");
    expect(study.assumptions.meshDistortionAmplitude).toBe(0.12);
    for (const row of study.rows) {
      expect(row.meshFamily).toBe("physical-curved-top");
      expect(row.meshDistortionAmplitude).toBe(0.12);
      expect(row.effectiveMeshSize).toBeGreaterThan(0);
      expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
      expect(row.minimumScaledJacobian).toBeGreaterThan(0);
      expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
      expect(row.jacobianStatus).toBe("valid");
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(Number.isFinite(row.displacementRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.strainEnergyRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.stressRelativeL2Error7x7)).toBe(true);
    }
  });

  it.each(formulations)("checks parasitic internal curved-side geometry for %s", formulation => {
    const study = runQ8MmsStudy(resolutions, formulation, "parasitic-interior-curved-sides");
    expect(study.assumptions.meshFamily).toBe("parasitic-interior-curved-sides");
    expect(study.assumptions.meshGeometry).toContain("shared interior Q8 midside nodes");
    expect(study.assumptions.meshDistortionAmplitude).toBe(0.06);
    for (const row of study.rows) {
      expect(row.meshFamily).toBe("parasitic-interior-curved-sides");
      expect(row.meshDistortionAmplitude).toBe(0.06);
      expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
      expect(row.minimumScaledJacobian).toBeGreaterThan(0);
      expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
      expect(row.jacobianStatus).toBe("valid");
      expect(row.forceBalanceRelative).toBeLessThan(1e-8);
      expect(row.momentBalanceRelative).toBeLessThan(1e-8);
      expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      expect(Number.isFinite(row.displacementRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.strainEnergyRelativeL2Error7x7)).toBe(true);
      expect(Number.isFinite(row.stressRelativeL2Error7x7)).toBe(true);
    }
  });

  it("emits a multi-seed, multi-amplitude random-distortion ensemble when explicitly requested", () => {
    if (process.env.RUN_Q8_MMS_RANDOM_ENSEMBLE_EVIDENCE !== "1") return;
    const seeds = [20261202, 20261203, 20261204];
    const amplitudes = [0.03, 0.06, 0.10];
    const studies = [];
    for (const formulation of formulations) {
      for (const seed of seeds) for (const amplitude of amplitudes) {
        const study = runQ8MmsStudy(
          randomDistortionEvidenceResolutions, formulation, "seeded-random-corner", 3,
          { randomSeed: seed, randomDistortionAmplitude: amplitude }
        );
        expect(study.rows).toHaveLength(5);
        expect(study.assumptions.meshRandomSeed).toBe(seed);
        expect(study.assumptions.meshDistortionAmplitude).toBe(amplitude);
        expect(study.displacementErrorLogLogFit.monotonicallyDecreasing).toBe(true);
        expect(study.strainEnergyErrorLogLogFit.monotonicallyDecreasing).toBe(true);
        expect(study.stressErrorLogLogFit.monotonicallyDecreasing).toBe(true);
        for (const row of study.rows) {
          expect(row.nodalDofs).toBeLessThanOrEqual(8000);
          expect(row.meshRandomSeed).toBe(seed);
          expect(row.meshDistortionAmplitude).toBe(amplitude);
          expect(row.jacobianStatus).toBe("valid");
          expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
          expect(row.minimumScaledJacobian).toBeGreaterThan(0);
          expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
          expect(row.forceBalanceRelative).toBeLessThan(1e-8);
          expect(row.momentBalanceRelative).toBeLessThan(1e-8);
          expect(row.solverRelativeResidual).toBeLessThan(1e-8);
          for (const value of [
            row.displacementRelativeL2Error7x7,
            row.strainEnergyRelativeL2Error7x7,
            row.stressRelativeL2Error7x7
          ]) expect(Number.isFinite(value) && value >= 0).toBe(true);
        }
        studies.push({
          formulation, seed, amplitude,
          displacementFit: study.displacementErrorLogLogFit,
          energyFit: study.strainEnergyErrorLogLogFit,
          stressFit: study.stressErrorLogLogFit,
          rows: study.rows
        });
      }
    }
    const allRows = studies.flatMap(study => study.rows);
    console.log("Q8_MMS_RANDOM_ENSEMBLE_JSON " + JSON.stringify({
      schemaVersion: 1, generatedAt: new Date().toISOString(),
      commit: process.env.GITHUB_SHA ?? "local",
      seeds, amplitudes, meshLevels: randomDistortionEvidenceResolutions,
      studyCount: studies.length, rowCount: allRows.length,
      minimumScaledJacobian: Math.min(...allRows.map(row => row.minimumScaledJacobian)),
      maximumJacobianCondition: Math.max(...allRows.map(row => row.maximumJacobianCondition)),
      maximumSolverRelativeResidual: Math.max(...allRows.map(row => row.solverRelativeResidual)),
      maximumForceBalanceRelative: Math.max(...allRows.map(row => row.forceBalanceRelative)),
      maximumMomentBalanceRelative: Math.max(...allRows.map(row => row.momentBalanceRelative)),
      invalidJacobianCount: allRows.filter(row => row.jacobianStatus !== "valid").length,
      studies
    }));
    expect(studies).toHaveLength(18);
    expect(allRows).toHaveLength(90);
  }, 1_200_000);

  it("emits five-level physical and parasitic curved-side evidence for both formulations when explicitly requested", () => {
    if (process.env.RUN_Q8_MMS_CURVED_SIDE_EVIDENCE !== "1") return;
    const studies = [];
    for (const formulation of formulations) {
      for (const meshFamily of ["physical-curved-top", "parasitic-interior-curved-sides"] as const) {
        const study = runQ8MmsStudy(curvedSideEvidenceResolutions, formulation, meshFamily);
        studies.push({
          formulation,
          meshFamily,
          assumptions: study.assumptions,
          displacementErrorLogLogFit: study.displacementErrorLogLogFit,
          strainEnergyErrorLogLogFit: study.strainEnergyErrorLogLogFit,
          stressErrorLogLogFit: study.stressErrorLogLogFit,
          nodalInterpolationDisplacementErrorLogLogFit: study.nodalInterpolationDisplacementErrorLogLogFit,
          nodalInterpolationStrainEnergyErrorLogLogFit: study.nodalInterpolationStrainEnergyErrorLogLogFit,
          nodalInterpolationStressErrorLogLogFit: study.nodalInterpolationStressErrorLogLogFit,
          rows: study.rows
        });
        expect(study.rows).toHaveLength(5);
        for (const row of study.rows) {
          expect(row.nodalDofs).toBeLessThanOrEqual(8000);
          expect(row.meshFamily).toBe(meshFamily);
          expect(row.jacobianStatus).toBe("valid");
          expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
          expect(row.minimumScaledJacobian).toBeGreaterThan(0);
          expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
          expect(row.forceBalanceRelative).toBeLessThan(1e-8);
          expect(row.momentBalanceRelative).toBeLessThan(1e-8);
          expect(row.solverRelativeResidual).toBeLessThan(1e-8);
          for (const value of [
            row.displacementRelativeL2Error7x7,
            row.strainEnergyRelativeL2Error7x7,
            row.stressRelativeL2Error7x7,
            row.nodalInterpolationDisplacementRelativeL2Error7x7,
            row.nodalInterpolationStrainEnergyRelativeL2Error7x7,
            row.nodalInterpolationStressRelativeL2Error7x7
          ]) expect(Number.isFinite(value) && value >= 0).toBe(true);
        }
      }
    }
    console.log("Q8_MMS_CURVED_SIDE_JSON " + JSON.stringify({
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      commit: process.env.GITHUB_SHA ?? "local",
      studies
    }));
  }, 720_000);

  it.each(formulations)("checks tangential midside placement families for %s", formulation => {
    for (const meshFamily of ["tangential-interior-midsides", "tangential-boundary-midsides"] as const) {
      const study = runQ8MmsStudy(resolutions, formulation, meshFamily);
      expect(study.assumptions.meshFamily).toBe(meshFamily);
      expect(study.assumptions.meshDistortionAmplitude).toBe(0.06);
      for (const row of study.rows) {
        expect(row.meshFamily).toBe(meshFamily);
        expect(row.meshDistortionAmplitude).toBe(0.06);
        expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
        expect(row.minimumScaledJacobian).toBeGreaterThan(0);
        expect(Number.isFinite(row.maximumJacobianCondition)).toBe(true);
        expect(row.jacobianStatus).toBe("valid");
        expect(row.forceBalanceRelative).toBeLessThan(1e-8);
        expect(row.momentBalanceRelative).toBeLessThan(1e-8);
        expect(row.solverRelativeResidual).toBeLessThan(1e-8);
      }
    }
  });

  it.each(formulations)("compares Q8 and Q9 on the same tangential geometry for %s", formulation => {
    for (const meshFamily of ["tangential-interior-midsides", "tangential-boundary-midsides"] as const) {
      const comparison = runQ8Q9MmsComparison(resolutions, formulation, meshFamily);
      expect(comparison.meshFamily).toBe(meshFamily);
      expect(comparison.geometryMatchingMaximumAbsoluteDifference).toBeLessThan(1e-12);
      expect(comparison.rows).toHaveLength(3);
      for (const row of comparison.rows) {
        expect(row.q9Nodes).toBeGreaterThan(row.q8Nodes);
        expect(row.q8SolverResidual).toBeLessThan(1e-8);
        expect(row.q9SolverResidual).toBeLessThan(1e-8);
        expect(row.q8ForceBalanceRelative).toBeLessThan(1e-8);
        expect(row.q9ForceBalanceRelative).toBeLessThan(1e-8);
        expect(row.q8MomentBalanceRelative).toBeLessThan(1e-8);
        expect(row.q9MomentBalanceRelative).toBeLessThan(1e-8);
        expect(row.q8MinimumScaledJacobian).toBeGreaterThan(0);
        expect(row.q9MinimumScaledJacobian).toBeGreaterThan(0);
        for (const value of [
          row.q8DisplacementError, row.q8EnergyError, row.q8StressError,
          row.q9DisplacementError, row.q9EnergyError, row.q9StressError
        ]) expect(Number.isFinite(value) && value >= 0).toBe(true);
      }
    }
  });

  it.each(formulations)("checks Q9 stiffness quadrature sensitivity on matched tangential geometries for %s", formulation => {
    for (const meshFamily of ["tangential-interior-midsides", "tangential-boundary-midsides"] as const) {
      const study = runQ9QuadratureSensitivity(resolutions, formulation, meshFamily);
      expect(study.meshFamily).toBe(meshFamily);
      expect(study.rows).toHaveLength(3);
      for (const row of study.rows) {
        expect(row.q9Nodes).toBeGreaterThan(0);
        expect(row.solverResidual3x3).toBeLessThan(1e-8);
        expect(row.solverResidual5x5).toBeLessThan(1e-8);
        expect(row.forceBalanceRelative3x3).toBeLessThan(1e-8);
        expect(row.forceBalanceRelative5x5).toBeLessThan(1e-8);
        expect(row.momentBalanceRelative3x3).toBeLessThan(1e-8);
        expect(row.momentBalanceRelative5x5).toBeLessThan(1e-8);
        expect(row.minimumScaledJacobian).toBeGreaterThan(0);
        for (const value of [
          row.displacementError3x3, row.displacementError5x5,
          row.energyError3x3, row.energyError5x5,
          row.stressError3x3, row.stressError5x5,
          row.nodalSolutionRelativeDifference3x3Vs5x5,
          row.displacementErrorRelativeDifference,
          row.energyErrorRelativeDifference,
          row.stressErrorRelativeDifference
        ]) expect(Number.isFinite(value) && value >= 0).toBe(true);
      }
    }
  });

  it("emits five-level Q9 3x3 versus 5x5 stiffness sensitivity evidence when explicitly requested", () => {
    if (process.env.RUN_Q9_QUADRATURE_SENSITIVITY_EVIDENCE !== "1") return;
    const studies = [];
    for (const formulation of formulations) {
      for (const meshFamily of ["tangential-interior-midsides", "tangential-boundary-midsides"] as const) {
        const study = runQ9QuadratureSensitivity(q8Q9ComparisonResolutions, formulation, meshFamily);
        studies.push(study);
        expect(study.rows).toHaveLength(5);
        for (const row of study.rows) {
          expect(row.q9SolverDofs).toBeLessThanOrEqual(8000);
          expect(row.solverResidual3x3).toBeLessThan(1e-8);
          expect(row.solverResidual5x5).toBeLessThan(1e-8);
          expect(row.forceBalanceRelative3x3).toBeLessThan(1e-8);
          expect(row.forceBalanceRelative5x5).toBeLessThan(1e-8);
          expect(row.momentBalanceRelative3x3).toBeLessThan(1e-8);
          expect(row.momentBalanceRelative5x5).toBeLessThan(1e-8);
          expect(row.minimumScaledJacobian).toBeGreaterThan(0);
        }
      }
    }
    console.log("Q9_QUADRATURE_SENSITIVITY_JSON " + JSON.stringify({
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      commit: process.env.GITHUB_SHA ?? "local",
      geometryPolicy: "Matched Q9 geometry is unchanged; only stiffness quadrature changes. Body-force integration is fixed at 3x3 and independent error norms at 7x7.",
      studies
    }));
  }, 1_200_000);

  it("emits matched five-level Q8/Q9 tangential geometry evidence when explicitly requested", () => {
    if (process.env.RUN_Q8_Q9_TANGENTIAL_EVIDENCE !== "1") return;
    const studies = [];
    for (const formulation of formulations) {
      for (const meshFamily of ["tangential-interior-midsides", "tangential-boundary-midsides"] as const) {
        const comparison = runQ8Q9MmsComparison(q8Q9ComparisonResolutions, formulation, meshFamily);
        studies.push(comparison);
        expect(comparison.rows).toHaveLength(5);
        expect(comparison.geometryMatchingMaximumAbsoluteDifference).toBeLessThan(1e-12);
        for (const row of comparison.rows) {
          expect(row.q9Nodes).toBeGreaterThan(row.q8Nodes);
          expect(row.q9SolverDofs).toBeLessThanOrEqual(8000);
          expect(row.q8SolverResidual).toBeLessThan(1e-8);
          expect(row.q9SolverResidual).toBeLessThan(1e-8);
          expect(row.q8ForceBalanceRelative).toBeLessThan(1e-8);
          expect(row.q9ForceBalanceRelative).toBeLessThan(1e-8);
          expect(row.q8MomentBalanceRelative).toBeLessThan(1e-8);
          expect(row.q9MomentBalanceRelative).toBeLessThan(1e-8);
          expect(row.q8MinimumScaledJacobian).toBeGreaterThan(0);
          expect(row.q9MinimumScaledJacobian).toBeGreaterThan(0);
        }
      }
    }
    console.log("Q8_Q9_TANGENTIAL_JSON " + JSON.stringify({
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      commit: process.env.GITHUB_SHA ?? "local",
      geometryPolicy: "Q9 center node is the Q8 isoparametric image at (0,0), making both geometry maps identical; only the displacement approximation space differs.",
      studies
    }));
  }, 900_000);

  it("emits full five-level MMS evidence for both formulations when explicitly requested", () => {
    if (process.env.RUN_Q8_MMS_STRESS_EVIDENCE !== "1") return;
    for (const formulation of formulations) {
      const study = runQ8MmsStudy(undefined, formulation);
      const evidence = {
        schemaVersion: 2,
        generatedAt: new Date().toISOString(),
        commit: process.env.GITHUB_SHA ?? "local",
        assumptions: study.assumptions,
        displacementErrorLogLogFit: study.displacementErrorLogLogFit,
        strainEnergyErrorLogLogFit: study.strainEnergyErrorLogLogFit,
        stressErrorLogLogFit: study.stressErrorLogLogFit,
        nodalInterpolationDisplacementErrorLogLogFit: study.nodalInterpolationDisplacementErrorLogLogFit,
        nodalInterpolationStrainEnergyErrorLogLogFit: study.nodalInterpolationStrainEnergyErrorLogLogFit,
        nodalInterpolationStressErrorLogLogFit: study.nodalInterpolationStressErrorLogLogFit,
        rows: study.rows
      };
      console.log("Q8_MMS_STRESS_JSON " + JSON.stringify(evidence));
      expect(study.rows).toHaveLength(5);
      expect(study.rows.map(row => [row.divisionsX, row.divisionsY])).toEqual([
        [4, 4], [8, 8], [12, 12], [16, 16], [24, 24]
      ]);
      for (const row of study.rows) {
        expect(row.nodalDofs).toBeLessThanOrEqual(8000);
        expect(row.forceBalanceRelative).toBeLessThan(1e-8);
        expect(row.momentBalanceRelative).toBeLessThan(1e-8);
        expect(row.solverRelativeResidual).toBeLessThan(1e-8);
        expect(Number.isFinite(row.displacementRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.strainEnergyRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.stressRelativeL2Error7x7)).toBe(true);
        expect(row.minimumSampledDeterminantJ).toBeGreaterThan(0);
      }
    }
  }, 480_000);

  it("emits 3x3 versus 5x5 stiffness quadrature sensitivity evidence when explicitly requested", () => {
    if (process.env.RUN_Q8_MMS_QUADRATURE_SENSITIVITY_EVIDENCE !== "1") return;
    for (const formulation of formulations) {
      const full = runQ8MmsStudy(quadratureSensitivityResolutions, formulation, "bilinear-angular-checkerboard", 3);
      const over = runQ8MmsStudy(quadratureSensitivityResolutions, formulation, "bilinear-angular-checkerboard", 5);
      const evidence = {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        commit: process.env.GITHUB_SHA ?? "local",
        formulation,
        meshFamily: "bilinear-angular-checkerboard",
        fullIntegration3x3: full,
        overIntegration5x5: over
      };
      console.log("Q8_MMS_QUADRATURE_SENSITIVITY_JSON " + JSON.stringify(evidence));
      expect(full.rows).toHaveLength(3);
      expect(over.rows).toHaveLength(3);
      for (let i = 0; i < full.rows.length; i++) {
        expect(full.rows[i].stiffnessIntegrationOrder).toBe(3);
        expect(over.rows[i].stiffnessIntegrationOrder).toBe(5);
        expect(full.rows[i].nodalDofs).toBe(over.rows[i].nodalDofs);
        expect(full.rows[i].jacobianStatus).toBe("valid");
        expect(over.rows[i].jacobianStatus).toBe("valid");
        expect(full.rows[i].forceBalanceRelative).toBeLessThan(1e-8);
        expect(over.rows[i].forceBalanceRelative).toBeLessThan(1e-8);
        expect(Number.isFinite(full.rows[i].strainEnergyRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(over.rows[i].strainEnergyRelativeL2Error7x7)).toBe(true);
      }
    }
  }, 480_000);

  it("emits full five-level affine-skew evidence for both formulations when explicitly requested", () => {
    if (process.env.RUN_Q8_MMS_AFFINE_SKEW_EVIDENCE !== "1") return;
    for (const formulation of formulations) {
      const study = runQ8MmsStudy(affineSkewEvidenceResolutions, formulation, "affine-skew");
      const evidence = {
        schemaVersion: 2,
        generatedAt: new Date().toISOString(),
        commit: process.env.GITHUB_SHA ?? "local",
        assumptions: study.assumptions,
        displacementErrorLogLogFit: study.displacementErrorLogLogFit,
        strainEnergyErrorLogLogFit: study.strainEnergyErrorLogLogFit,
        stressErrorLogLogFit: study.stressErrorLogLogFit,
        nodalInterpolationDisplacementErrorLogLogFit: study.nodalInterpolationDisplacementErrorLogLogFit,
        nodalInterpolationStrainEnergyErrorLogLogFit: study.nodalInterpolationStrainEnergyErrorLogLogFit,
        nodalInterpolationStressErrorLogLogFit: study.nodalInterpolationStressErrorLogLogFit,
        rows: study.rows
      };
      console.log("Q8_MMS_AFFINE_SKEW_JSON " + JSON.stringify(evidence));
      expect(study.rows).toHaveLength(5);
      for (const row of study.rows) {
        expect(row.nodalDofs).toBeLessThanOrEqual(8000);
        expect(row.meshShearParameter).toBe(0.25);
        expect(row.jacobianStatus).toBe("valid");
        expect(row.minimumScaledJacobian).toBeGreaterThan(0);
        expect(row.forceBalanceRelative).toBeLessThan(1e-8);
        expect(row.momentBalanceRelative).toBeLessThan(1e-8);
        expect(row.solverRelativeResidual).toBeLessThan(1e-8);
        expect(Number.isFinite(row.displacementRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.nodalInterpolationStrainEnergyRelativeL2Error7x7)).toBe(true);
      }
    }
  }, 480_000);

  it("emits full six-level distorted-mesh evidence for both formulations when explicitly requested", () => {
    if (process.env.RUN_Q8_MMS_DISTORTED_EVIDENCE !== "1") return;
    for (const formulation of formulations) {
      const study = runQ8MmsStudy(distortedEvidenceResolutions, formulation, "bilinear-angular-checkerboard");
      const evidence = {
        schemaVersion: 2,
        generatedAt: new Date().toISOString(),
        commit: process.env.GITHUB_SHA ?? "local",
        assumptions: study.assumptions,
        displacementErrorLogLogFit: study.displacementErrorLogLogFit,
        strainEnergyErrorLogLogFit: study.strainEnergyErrorLogLogFit,
        stressErrorLogLogFit: study.stressErrorLogLogFit,
        nodalInterpolationDisplacementErrorLogLogFit: study.nodalInterpolationDisplacementErrorLogLogFit,
        nodalInterpolationStrainEnergyErrorLogLogFit: study.nodalInterpolationStrainEnergyErrorLogLogFit,
        nodalInterpolationStressErrorLogLogFit: study.nodalInterpolationStressErrorLogLogFit,
        rows: study.rows
      };
      console.log("Q8_MMS_DISTORTED_JSON " + JSON.stringify(evidence));
      expect(study.rows).toHaveLength(6);
      expect(study.rows.map(row => [row.divisionsX, row.divisionsY])).toEqual([
        [4, 4], [8, 8], [12, 12], [16, 16], [24, 24], [32, 32]
      ]);
      for (const row of study.rows) {
        expect(row.nodalDofs).toBeLessThanOrEqual(8000);
        expect(row.jacobianStatus).toBe("valid");
        expect(row.minimumScaledJacobian).toBeGreaterThan(0);
        expect(row.forceBalanceRelative).toBeLessThan(1e-8);
        expect(row.momentBalanceRelative).toBeLessThan(1e-8);
        expect(row.solverRelativeResidual).toBeLessThan(1e-8);
        expect(Number.isFinite(row.displacementRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.strainEnergyRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.stressRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.nodalInterpolationDisplacementRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.nodalInterpolationStrainEnergyRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.nodalInterpolationStressRelativeL2Error7x7)).toBe(true);
        expect(Number.isFinite(row.femToNodalInterpolationStrainEnergyRatio)).toBe(true);
      }
    }
  }, 480_000);

  it("rejects invalid and non-increasing mesh sequences", () => {
    expect(() => runQ8MmsStudy([
      { divisionsX: 2, divisionsY: 2 }, { divisionsX: 4, divisionsY: 4 }
    ])).toThrow(/at least three/);
    expect(() => runQ8MmsStudy([
      { divisionsX: 4, divisionsY: 4 },
      { divisionsX: 4, divisionsY: 8 },
      { divisionsX: 8, divisionsY: 8 }
    ])).toThrow(/strictly increasing/);
    expect(() => runQ8MmsStudy([
      { divisionsX: 4, divisionsY: 4 },
      { divisionsX: 0, divisionsY: 8 },
      { divisionsX: 8, divisionsY: 8 }
    ])).toThrow(/positive integers/);
  });
});

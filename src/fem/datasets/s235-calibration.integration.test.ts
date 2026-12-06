// @ts-ignore Node built-ins are used only by the Vitest runner, not the browser app.
import { readFileSync, writeFileSync } from "node:fs";
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { importS235DICDataset } from "./s235-dic";
import { calibrateS235SpatialHoldout } from "./s235-calibration";

const dataDir = process.env.S235_DATA_DIR;
const reportPath = process.env.S235_CALIBRATION_REPORT_PATH ?? "s235-calibration-report.json";

describe.skipIf(!dataDir)("S235 spatially separated training/hold-out calibration", () => {
  it("fits material parameters on training only and scores the frozen model on the spatial hold-out", () => {
    const read = (name: string) => readFileSync(`${dataDir}/${name}`, "utf8");
    const data = importS235DICDataset({
      nodeCoordinatesCsv: read("20231116_fem_node_coordinate.csv"),
      elementIncidencesCsv: read("20231116_fem_element_incidences.csv"),
      interpolatedDisplacementsCsv: read("20231116_displacements_interpolated.csv"),
      rawDisplacementsCsv: read("20231116_displacements_raw.csv")
    });

    const result = calibrateS235SpatialHoldout(data);
    writeFileSync(reportPath, JSON.stringify({
      benchmark: "S235 Q8 spatial training/hold-out calibration",
      status: "executed",
      dataset: "Tröger et al. (2024), Zenodo 10.5281/zenodo.11257192",
      result
    }, null, 2) + "\n");
    console.log("S235_SPATIAL_CALIBRATION_REPORT=" + JSON.stringify(result));

    expect(result.split.trainingPoints).toBeGreaterThan(0);
    expect(result.split.holdoutPoints).toBeGreaterThan(0);
    expect(result.split.embargoPoints).toBeGreaterThan(0);
    expect(result.split.trainingEvaluated).toBeGreaterThan(0);
    expect(result.split.holdoutEvaluated).toBeGreaterThan(0);
    expect(result.split.trainingMappingCoverage).toBeGreaterThan(0.99);
    expect(result.split.holdoutMappingCoverage).toBeGreaterThan(0.99);
    expect(result.assessment.status).toBe("insufficient_evidence");
    expect(result.calibration.E_Pa).toBeGreaterThanOrEqual(result.calibration.E_bounds_Pa.min);
    expect(result.calibration.E_Pa).toBeLessThanOrEqual(result.calibration.E_bounds_Pa.max);
    expect(result.calibration.K_Pa).toBeGreaterThanOrEqual(result.calibration.K_bounds_Pa.min);
    expect(result.calibration.K_Pa).toBeLessThanOrEqual(result.calibration.K_bounds_Pa.max);
    expect(result.calibration.G_Pa).toBeGreaterThanOrEqual(result.calibration.G_bounds_Pa.min);
    expect(result.calibration.G_Pa).toBeLessThanOrEqual(result.calibration.G_bounds_Pa.max);
    expect(result.calibration.weightingScalesMm.ux).toBe(0.0401);
    expect(result.calibration.weightingScalesMm.uy).toBe(0.0017);
    expect(Number.isFinite(result.diagnostics.sensitivity.weightedColumnCorrelation)).toBe(true);
    expect(result.diagnostics.trainingSpatialBands.length).toBeGreaterThan(0);
    expect(result.diagnostics.holdoutSpatialBands.length).toBeGreaterThan(0);
    expect(Number.isFinite(result.diagnostics.rigidBodyResidual.rotationRad)).toBe(true);
    expect(Number.isFinite(result.diagnostics.robustFitSensitivity.E_Pa)).toBe(true);
    expect(Number.isFinite(result.diagnostics.robustFitSensitivity.K_Pa)).toBe(true);
    expect(Number.isFinite(result.diagnostics.robustFitSensitivity.G_Pa)).toBe(true);
    const loadSensitivity = result.diagnostics.boundaryLoadSensitivity;
    expect(loadSensitivity.fittedOn).toBe("Training only");
    expect(loadSensitivity.cases).toHaveLength(7);
    expect(loadSensitivity.cases.map(item => item.loadGradient)).toEqual([-0.25, -0.1, -0.05, 0, 0.05, 0.1, 0.25]);
    for (const item of loadSensitivity.cases) {
      expect(item.appliedResultantN).toBeCloseTo(106.26e6 * 0.00305 * 0.02, 6);
      expect(Number.isFinite(item.trainingUxRmseMm)).toBe(true);
      expect(Number.isFinite(item.trainingUyRmseMm)).toBe(true);
      expect(Number.isFinite(item.trainingWeightedRmsSigma)).toBe(true);
    }
    expect(loadSensitivity.cases[3].trainingWeightedRmsSigma)
      .toBeCloseTo(result.trainingMetrics.weightedRmsSigma, 10);
    const joint = result.diagnostics.jointLoadMaterialCalibration;
    expect(joint.fittedOn).toBe("Training only");
    expect(joint.alphaGrid).toEqual([-0.25, -0.1, -0.05, -0.025, -0.01, 0, 0.01, 0.025, 0.05, 0.1, 0.25]);
    expect(joint.profileByGradient).toHaveLength(11);
    expect(joint.profileByGradient.map(item => item.alpha)).toEqual(joint.alphaGrid);
    expect(joint.alphaGrid).toContain(joint.selectedAlpha);
    expect(joint.selectedAlpha).toBe(0);
    expect(joint.profileByGradient.find(item => item.alpha === 0)?.atMaterialBound).toBe(false);
    expect(joint.profileByGradient.filter(item => Math.abs(item.alpha) >= 0.05).every(item => item.atMaterialBound)).toBe(true);
    expect(Number.isFinite(joint.E_Pa)).toBe(true);
    expect(Number.isFinite(joint.nu)).toBe(true);
    expect(Number.isFinite(joint.K_Pa)).toBe(true);
    expect(Number.isFinite(joint.G_Pa)).toBe(true);
    expect(Number.isFinite(joint.objectiveWeightedRmsSigma)).toBe(true);
    const jointSensitivity = result.diagnostics.jointLoadMaterialSensitivity;
    expect(jointSensitivity.fittedOn).toBe("Training only");
    expect(jointSensitivity.parameterization).toEqual(["alpha/0.1", "log(K)", "log(G)"]);
    expect(jointSensitivity.singularValues).toHaveLength(3);
    expect(jointSensitivity.singularValues.every((value: number) => Number.isFinite(value))).toBe(true);
    expect((jointSensitivity.conditionNumber === null || Number.isFinite(jointSensitivity.conditionNumber))).toBe(true);
    expect(result.diagnostics.rigidBodyResidual.training.afterRigidCorrectionRmsMm)
      .toBeLessThan(result.diagnostics.rigidBodyResidual.training.beforeRmsMm);
    expect(result.diagnostics.rigidBodyResidual.holdout.afterRigidCorrectionRmsMm)
      .toBeGreaterThan(result.diagnostics.rigidBodyResidual.holdout.beforeRmsMm);
    expect(result.calibration.nu).toBeGreaterThanOrEqual(result.calibration.nu_bounds.min);
    expect(result.calibration.nu).toBeLessThanOrEqual(result.calibration.nu_bounds.max);
    expect(result.calibration.profileEvaluations).toBeGreaterThanOrEqual(5);
    expect(result.trainingMetrics.count).toBe(result.split.trainingEvaluated);
    expect(result.holdoutMetrics.count).toBe(result.split.holdoutEvaluated);
    expect(Number.isFinite(result.holdoutMetrics.ux.rmseMm)).toBe(true);
    expect(Number.isFinite(result.holdoutMetrics.uy.rmseMm)).toBe(true);
    expect(result.solver.relativeResidual).toBeLessThan(1e-8);
  }, 300000);
});

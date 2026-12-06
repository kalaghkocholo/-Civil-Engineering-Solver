// @ts-ignore Node built-ins are used only by the Vitest runner, not the browser app.
import { readFileSync, writeFileSync } from "node:fs";
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { importS235DICDataset } from "./s235-dic";
import { runS235Q8Pilot } from "./s235-pilot";
import { compareS235RawDIC } from "./s235-raw-validation";

const dataDir = process.env.S235_DATA_DIR;
const reportPath = process.env.S235_REPORT_PATH ?? "s235-validation-report.json";

describe.skipIf(!dataDir)("S235 published-data Q8 reproducibility benchmark", () => {
  it("solves the archived specimen and records numerical/DIC comparison metrics", () => {
    const read = (name: string) => readFileSync(`${dataDir}/${name}`, "utf8");
    const data = importS235DICDataset({
      nodeCoordinatesCsv: read("20231116_fem_node_coordinate.csv"),
      elementIncidencesCsv: read("20231116_fem_element_incidences.csv"),
      interpolatedDisplacementsCsv: read("20231116_displacements_interpolated.csv"),
      rawDisplacementsCsv: read("20231116_displacements_raw.csv")
    });

    expect(data.sourceCounts).toEqual({
      meshNodes: 1332,
      q8Elements: 400,
      interpolatedPoints: 1124,
      rawPoints: 5475,
      rawPointsInMeasuredRegion: 5244,
      interpolatedPointsMatchedToMesh: 1124
    });

    // Posterior-mean calibration values from the dataset's MCMC file.
    // They are reproducibility inputs, not independently certified properties.
    const material = { E: 185.8636149e9, nu: 0.26097727, thickness: 0.00305 };
    const result = runS235Q8Pilot(data, material, "plane-stress");
    const rawDICComparison = compareS235RawDIC({
      nodes: data.nodes,
      elements: data.elements,
      material: { id: "s235-mcmc-material", ...material },
      displacement: result.solution.displacement,
      points: data.rawMeasuredRegion,
      formulation: "plane-stress"
    });

    const expectedResultantN = 106.26e6 * 0.02 * material.thickness;
    const report = {
      benchmark: "S235 Q8 static linear-elastic reproducibility benchmark",
      status: "executed",
      provenance: {
        dataset: "Tröger et al. (2024), Zenodo 10.5281/zenodo.11257192",
        materialValues: "MCMC posterior means; calibration-derived, not independently certified",
        formulation: "plane-stress (explicit modeling assumption)",
        comparisonReference: "1124 published interpolated mesh-aligned DIC points"
      },
      input: { ...material, tractionPa: 106.26e6 },
      sourceCounts: data.sourceCounts,
      boundary: {
        minX_m: result.boundaryAudit.minX,
        maxX_m: result.boundaryAudit.maxX,
        leftEdges: result.boundaryAudit.leftEdges,
        rightEdges: result.boundaryAudit.rightEdges,
        leftNodeCount: result.boundaryAudit.leftNodeIds.length,
        rightNodeCount: result.boundaryAudit.rightNodeIds.length
      },
      load: {
        expectedResultantN,
        assembledResultantN: result.solution.forceBalance.x - Object.values(result.solution.reactions).reduce((sum, reaction) => sum + reaction.rx, 0),
        externalResultantX_N: expectedResultantN
      },
      dofAccounting: result.solution.dofAccounting,
      solver: result.solution.solver,
      equilibrium: {
        forceBalance: result.solution.forceBalance,
        relativeForceBalance: result.solution.relativeForceBalance,
        freeDofResidual: result.solution.freeDofResidual,
        momentBalance: result.solution.momentBalance
      },
      meshQuality: {
        jacobianStatus: result.solution.meshQuality.jacobianStatus,
        minimumSampledDeterminant: result.solution.meshQuality.minimumSampledDeterminant,
        minimumScaledJacobian: result.solution.meshQuality.minimumScaledJacobian,
        maximumJacobianCondition: result.solution.meshQuality.maximumJacobianCondition,
        poorElementCount: result.solution.meshQuality.poorElementCount,
        uncertainElementCount: result.solution.meshQuality.uncertainElementCount,
        invalidElementCount: result.solution.meshQuality.invalidElementCount
      },
      dicComparison: {
        pointCount: result.comparison.pointCount,
        ux: {
          mae_m: result.comparison.ux.mae,
          mae_mm: result.comparison.ux.mae * 1000,
          rmse_m: result.comparison.ux.rmse,
          rmse_mm: result.comparison.ux.rmse * 1000,
          normalizedL2: result.comparison.ux.normalizedL2
        },
        uy: {
          mae_m: result.comparison.uy.mae,
          mae_mm: result.comparison.uy.mae * 1000,
          rmse_m: result.comparison.uy.rmse,
          rmse_mm: result.comparison.uy.rmse * 1000,
          normalizedL2: result.comparison.uy.normalizedL2
        },
        combinedNormalizedL2: result.comparison.combinedNormalizedL2
      },
      rawDICComparison: {
        evaluatedPoints: rawDICComparison.count,
        skippedPoints: rawDICComparison.skipped,
        totalMeasuredRegionPoints: data.rawMeasuredRegion.length,
        ux: rawDICComparison.ux,
        uy: rawDICComparison.uy,
        combinedNormalizedL2: rawDICComparison.combinedNormalizedL2,
        spatialBands8mm: rawDICComparison.spatialBands,
        rightmostSpatialBlock: rawDICComparison.spatialBlock,
        interpretation: "MCMC posterior-mean material reproduction on raw DIC coordinates; spatial bins are diagnostics, not independent hold-out validation."
      },
      limitations: [
        "This is a reproducibility comparison against interpolated DIC, not an independent hold-out validation.",
        "The dataset does not provide an independently measured stress field.",
        "Plane stress and posterior-mean material properties are explicit modeling/calibration assumptions."
      ]
    };

    writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
    console.log("S235_VALIDATION_REPORT=" + JSON.stringify(report));

    expect(result.solution.meshQuality.jacobianStatus).toBe("valid");
    expect(result.solution.solver.relativeResidual).toBeLessThan(1e-8);
    expect(result.solution.relativeForceBalance ?? Number.POSITIVE_INFINITY).toBeLessThan(1e-8);
    expect(result.solution.dofAccounting).toEqual({
      nodalDofs: 2664,
      dirichletConstrainedDofs: 34,
      solverDofs: 2630
    });
    expect(result.comparison.pointCount).toBe(1124);
    expect(rawDICComparison.count + rawDICComparison.skipped).toBe(data.rawMeasuredRegion.length);
    expect(rawDICComparison.count).toBeGreaterThan(0);
    expect(rawDICComparison.spatialBands.reduce((sum, band) => sum + band.count, 0)).toBe(rawDICComparison.count);
    expect(result.solution.forceBalance.resultant).toBeLessThan(expectedResultantN * 1e-8);
  });
});

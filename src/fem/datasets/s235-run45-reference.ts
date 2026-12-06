/**
 * Immutable reference snapshot imported from the successful GitHub Actions
 * S235 Run #45 artifact. These are execution results, not a new computation.
 */
export const s235Run45Reference = {
  schemaVersion: 1,
  label: "S235 Run #45 · MCMC raw-DIC reference",
  workflow: {
    runId: 47598879670,
    runUrl: "https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47598879670",
    ciRunId: 47598879667,
    ciRunUrl: "https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47598879667",
    commitSha: "d8a56060337b594b92d63352e835ec720a08cfa6",
    artifactId: 15965229777,
    artifactName: "s235-validation-report",
    artifactSha256: "7ae7fc09b5823a7ef8ecdaf6e162c59318458779ed76e4b5bd9860f6c7d038a6",
    executedAt: "2026-12-06T02:36:55Z",
    workflowStatus: "success",
    ciStatus: "success"
  },
  provenance: {
    dataset: "Tröger et al. (2024), Zenodo 10.5281/zenodo.11257192",
    materialValues: "MCMC posterior means; calibration-derived, not independently certified",
    formulation: "plane-stress (explicit modeling assumption)",
    assessment: "insufficient_evidence",
    assessmentLabel: "شواهد برای اعتبارسنجی مستقل ناکافی است",
    interpretation: "MCMC posterior-mean material reproduction on raw DIC coordinates; spatial bins are diagnostics, not independent hold-out validation."
  },
  model: {
    E_GPa: 185.8636149,
    nu: 0.26097727,
    thicknessMm: 3.05,
    tractionMPa: 106.26,
    meshNodes: 1332,
    q8Elements: 400,
    interpolatedDICPoints: 1124,
    rawDICPoints: 5475,
    rawPointsInMeasuredRegion: 5244,
    rawEvaluatedPoints: 5224,
    rawSkippedPoints: 20,
    solver: "sparse-cholesky",
    solverRelativeResidual: 5.635163609674942e-13,
    relativeForceBalance: 4.3624958102615334e-14,
    forceBalanceN: 2.8277087092701826e-10,
    momentBalanceResidualNm: -4.490630090003833e-12
  },
  interpolatedDIC: {
    pointCount: 1124,
    ux: { maeMm: 0.004669877351697815, rmseMm: 0.00545433375730348, normalizedL2: 0.12972183930899758 },
    uy: { maeMm: 0.0011433200413081368, rmseMm: 0.0021941196831363895, normalizedL2: 0.8378740080524306 },
    combinedNormalizedL2: 0.139553975549775
  },
  rawDIC: {
    evaluatedPoints: 5224,
    skippedPoints: 20,
    totalMeasuredRegionPoints: 5244,
    ux: { maeMm: 0.004481668707594903, rmseMm: 0.005181123660947339, normalizedL2: 0.12212516376082401 },
    uy: { maeMm: 0.0008863472069979407, rmseMm: 0.0011471607992037205, normalizedL2: 0.6874399486820242 },
    combinedNormalizedL2: 0.1249861746258926,
    spatialBands8mm: [
      { xMinMm: 0, xMaxMm: 8, count: 535, uxRmseMm: 0.007835130669091212, uyRmseMm: 0.002104596420123931, uxMeanErrorMm: -0.0076712665994129355, uyMeanErrorMm: -0.0015100500817474734 },
      { xMinMm: 8, xMaxMm: 16, count: 537, uxRmseMm: 0.007300995155508255, uyRmseMm: 0.0011334976792350179, uxMeanErrorMm: -0.007279387942269854, uyMeanErrorMm: -0.0010870426646707244 },
      { xMinMm: 16, xMaxMm: 24, count: 543, uxRmseMm: 0.00680650827252883, uyRmseMm: 0.0007944635718613837, uxMeanErrorMm: -0.006777173350279469, uyMeanErrorMm: -0.0007132929993692923 },
      { xMinMm: 24, xMaxMm: 32, count: 544, uxRmseMm: 0.006161834917477884, uyRmseMm: 0.000552712933714885, uxMeanErrorMm: -0.006129413343208239, uyMeanErrorMm: -0.0004099185879959679 },
      { xMinMm: 32, xMaxMm: 40, count: 453, uxRmseMm: 0.005427872159676288, uyRmseMm: 0.0005432103157610868, uxMeanErrorMm: -0.005328187728278092, uyMeanErrorMm: -0.00007414009768919788 },
      { xMinMm: 40, xMaxMm: 48, count: 455, uxRmseMm: 0.0042662165076317315, uyRmseMm: 0.0009851671197486037, uxMeanErrorMm: -0.00418655600481762, uyMeanErrorMm: 0.0001976440055150916 },
      { xMinMm: 48, xMaxMm: 56, count: 540, uxRmseMm: 0.0032297924979060957, uyRmseMm: 0.0006860529936607486, uxMeanErrorMm: -0.003151656616114462, uyMeanErrorMm: 0.0005406550085595497 },
      { xMinMm: 56, xMaxMm: 64, count: 540, uxRmseMm: 0.002305162009629172, uyRmseMm: 0.0009134599479536969, uxMeanErrorMm: -0.0021988446549343664, uyMeanErrorMm: 0.0008180110327494217 },
      { xMinMm: 64, xMaxMm: 72, count: 538, uxRmseMm: 0.0014641833984655019, uyRmseMm: 0.0011590984861817105, uxMeanErrorMm: -0.0013898366712660328, uyMeanErrorMm: 0.0010872882125848827 },
      { xMinMm: 72, xMaxMm: 80, count: 539, uxRmseMm: 0.0017607571522313403, uyRmseMm: 0.001554988422191973, uxMeanErrorMm: -0.00033781247034360645, uyMeanErrorMm: 0.0014485524229942719 }
    ],
    rightmostSpatialBlock: {
      xMinMm: 63.94656024000002,
      xMaxMm: 79.93064661000001,
      pointCount: 1077,
      uxRmseMm: 0.0016194114403302617,
      uyRmseMm: 0.0013715859349128314
    }
  },
  limitations: [
    "This is a reproducibility comparison against interpolated DIC, not an independent hold-out validation.",
    "The dataset does not provide an independently measured stress field.",
    "Plane stress and posterior-mean material properties are explicit modeling/calibration assumptions.",
    "Raw DIC contains 20 measured-region points that could not be mapped to the Q8 mesh.",
    "Spatial bins are diagnostics from the same specimen and DIC acquisition, not an independent experiment."
  ]
} as const;

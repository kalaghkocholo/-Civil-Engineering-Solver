import type { Node2D, PlaneStressMaterial2D, Q8Element2D } from "../../domain/model";
import { evaluateQ8ElementStateAtPhysicalPoint, q8ShapeFunctions } from "../q8-element";
import { solveQ8_2D } from "../q8-global";
import { createS235PilotBoundary } from "./s235-pilot";
import { createS235Q8Model, type S235DICImport, type S235DisplacementPoint } from "./s235-dic";

export const S235_SPATIAL_SPLIT = {
  trainingXMaxMm: 56,
  holdoutXMinMm: 64,
  bufferWidthMm: 8
} as const;

// These are the rectangular parameter bounds used in the S235 reference study.
// E and nu are derived quantities; their admissible interval is coupled, not rectangular.
export const S235_CALIBRATION_BOUNDS = {
  KMinPa: 100e9,
  KMaxPa: 200e9,
  GMinPa: 60e9,
  GMaxPa: 100e9,
  EMinPa: 150e9,
  EMaxPa: 257.14285714285714e9,
  nuMin: 0.125,
  nuMax: 0.36363636363636365
} as const;

// Effective component scales reported for the experimental S235 FEMU weighting.
// The source paper explicitly cautions that these are weighting-derived scales,
// not independently measured instrument-noise standard deviations.
export const S235_DIC_WEIGHTING_SCALES = {
  uxSigmaMm: 0.0401,
  uySigmaMm: 0.0017,
  source: "Anton et al. (2025), Section 6.3; covariance derived from NLS-FEM weights"
} as const;

const REFERENCE_E_PA = 200e9;
const HUBER_DELTA = 1.345;
const FIXED_THICKNESS_M = 0.00305;
const SIGMA_UX_M = S235_DIC_WEIGHTING_SCALES.uxSigmaMm / 1000;
const SIGMA_UY_M = S235_DIC_WEIGHTING_SCALES.uySigmaMm / 1000;
const MAPPING_MATERIAL: PlaneStressMaterial2D = {
  id: "s235-geometric-map-only", E: REFERENCE_E_PA, nu: 0.3, thickness: FIXED_THICKNESS_M
};
const ZERO_Q8 = Array(16).fill(0) as [
  number, number, number, number, number, number, number, number,
  number, number, number, number, number, number, number, number
];

export type S235SpatialSplitBounds = { trainingXMaxMm: number; holdoutXMinMm: number; bufferWidthMm: number };

export type S235SpatialPartition = {
  training: S235DisplacementPoint[];
  embargo: S235DisplacementPoint[];
  holdout: S235DisplacementPoint[];
  boundariesMm: { trainingXMaxExclusive: number; holdoutXMinInclusive: number };
};

export function splitS235RawDICSpatially(
  points: S235DisplacementPoint[],
  boundaries: S235SpatialSplitBounds = S235_SPATIAL_SPLIT
): S235SpatialPartition {
  if (!(boundaries.trainingXMaxMm < boundaries.holdoutXMinMm)
    || Math.abs((boundaries.holdoutXMinMm - boundaries.trainingXMaxMm) - boundaries.bufferWidthMm) > 1e-9) {
    throw new Error("S235 spatial split requires a positive embargo gap between training and hold-out.");
  }
  const training: S235DisplacementPoint[] = [];
  const embargo: S235DisplacementPoint[] = [];
  const holdout: S235DisplacementPoint[] = [];
  for (const point of points) {
    if (![point.x, point.y].every(Number.isFinite)) {
      throw new Error("S235 raw DIC split received non-finite spatial coordinates.");
    }
    const xMm = point.x * 1000;
    if (xMm < boundaries.trainingXMaxMm) training.push(point);
    else if (xMm >= boundaries.holdoutXMinMm) holdout.push(point);
    else embargo.push(point);
  }
  if (!training.length || !holdout.length) {
    throw new Error("S235 spatial split must produce non-empty training and hold-out sets.");
  }
  return {
    training, embargo, holdout,
    boundariesMm: {
      trainingXMaxExclusive: boundaries.trainingXMaxMm,
      holdoutXMinInclusive: boundaries.holdoutXMinMm
    }
  };
}

type PreparedObservation = {
  nodeIds: Q8Element2D["nodes"];
  shape: number[];
  xMm: number;
  yMm: number;
  ux: number;
  uy: number;
};

type PreparedSet = { observations: PreparedObservation[]; skipped: number };

function prepareObservations(
  nodes: Node2D[],
  elements: Q8Element2D[],
  points: S235DisplacementPoint[]
): PreparedSet {
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const candidates = elements.map(element => {
    const elementNodes = element.nodes.map(id => nodeById.get(id));
    if (elementNodes.some(node => !node)) {
      throw new Error(`S235 Q8 element ${element.id} references an absent node.`);
    }
    const validNodes = elementNodes as Node2D[];
    return {
      nodeIds: element.nodes,
      nodes: validNodes as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D],
      minX: Math.min(...validNodes.map(node => node.x)),
      maxX: Math.max(...validNodes.map(node => node.x)),
      minY: Math.min(...validNodes.map(node => node.y)),
      maxY: Math.max(...validNodes.map(node => node.y))
    };
  });

  const observations: PreparedObservation[] = [];
  let skipped = 0;
  for (const point of points) {
    let mapped: PreparedObservation | null = null;
    for (const element of candidates) {
      if (point.x < element.minX - 1e-10 || point.x > element.maxX + 1e-10
        || point.y < element.minY - 1e-10 || point.y > element.maxY + 1e-10) continue;
      try {
        const state = evaluateQ8ElementStateAtPhysicalPoint(
          element.nodes, MAPPING_MATERIAL, ZERO_Q8, point.x, point.y, "plane-stress"
        );
        mapped = {
          nodeIds: element.nodeIds,
          shape: q8ShapeFunctions(state.naturalCoordinates.xi, state.naturalCoordinates.eta),
          xMm: point.x * 1000,
          yMm: point.y * 1000,
          ux: point.ux,
          uy: point.uy
        };
        break;
      } catch {
        // A bounding-box match is only a candidate; try the next element.
      }
    }
    if (mapped) observations.push(mapped);
    else skipped++;
  }
  return { observations, skipped };
}

type PredictedObservation = {
  predictedUx: number;
  predictedUy: number;
  observedUx: number;
  observedUy: number;
  xMm: number;
  yMm: number;
};

function predict(
  observations: PreparedObservation[],
  displacement: Record<string, { ux: number; uy: number }>
): PredictedObservation[] {
  return observations.map(observation => {
    let predictedUx = 0, predictedUy = 0;
    for (let i = 0; i < 8; i++) {
      const value = displacement[observation.nodeIds[i]];
      if (!value) throw new Error(`S235 solved displacement is missing node ${observation.nodeIds[i]}.`);
      predictedUx += observation.shape[i] * value.ux;
      predictedUy += observation.shape[i] * value.uy;
    }
    return {
      predictedUx, predictedUy,
      observedUx: observation.ux, observedUy: observation.uy,
      xMm: observation.xMm, yMm: observation.yMm
    };
  });
}

function metrics(values: PredictedObservation[]) {
  if (!values.length) throw new Error("S235 metric calculation requires at least one evaluated point.");
  const uxErrors = values.map(value => value.predictedUx - value.observedUx);
  const uyErrors = values.map(value => value.predictedUy - value.observedUy);
  const component = (errors: number[], observed: number[]) => {
    const sumSquares = errors.reduce((sum, value) => sum + value * value, 0);
    const referenceNorm = Math.sqrt(observed.reduce((sum, value) => sum + value * value, 0));
    return {
      maeMm: errors.reduce((sum, value) => sum + Math.abs(value), 0) / errors.length * 1000,
      rmseMm: Math.sqrt(sumSquares / errors.length) * 1000,
      meanErrorMm: errors.reduce((sum, value) => sum + value, 0) / errors.length * 1000,
      normalizedL2: referenceNorm > 0 ? Math.sqrt(sumSquares) / referenceNorm : null
    };
  };
  const ux = component(uxErrors, values.map(value => value.observedUx));
  const uy = component(uyErrors, values.map(value => value.observedUy));
  const combinedError = Math.sqrt(uxErrors.reduce((sum, value) => sum + value * value, 0)
    + uyErrors.reduce((sum, value) => sum + value * value, 0));
  const combinedReference = Math.sqrt(values.reduce((sum, value) =>
    sum + value.observedUx * value.observedUx + value.observedUy * value.observedUy, 0));
  const weightedRmsSigma = Math.sqrt(values.reduce((sum, value) =>
    sum + ((value.predictedUx - value.observedUx) / SIGMA_UX_M) ** 2
      + ((value.predictedUy - value.observedUy) / SIGMA_UY_M) ** 2, 0) / (2 * values.length));
  return {
    count: values.length,
    ux, uy,
    combinedNormalizedL2: combinedReference > 0 ? combinedError / combinedReference : null,
    weightedRmsSigma
  };
}

function spatialBandMetrics(values: PredictedObservation[], widthMm = 8) {
  const bands = new Map<number, PredictedObservation[]>();
  for (const value of values) {
    const lower = Math.floor(value.xMm / widthMm) * widthMm;
    const bucket = bands.get(lower) ?? [];
    bucket.push(value);
    bands.set(lower, bucket);
  }
  return [...bands.entries()].sort((a, b) => a[0] - b[0]).map(([xMinMm, band]) => {
    const ux = band.map(value => value.predictedUx - value.observedUx);
    const uy = band.map(value => value.predictedUy - value.observedUy);
    const rmse = (errors: number[]) =>
      Math.sqrt(errors.reduce((sum, error) => sum + error * error, 0) / errors.length) * 1000;
    const bias = (errors: number[]) =>
      errors.reduce((sum, error) => sum + error, 0) / errors.length * 1000;
    return {
      xMinMm,
      xMaxMm: xMinMm + widthMm,
      count: band.length,
      uxRmseMm: rmse(ux),
      uyRmseMm: rmse(uy),
      uxMeanErrorMm: bias(ux),
      uyMeanErrorMm: bias(uy)
    };
  });
}


function rigidBodyResidualDiagnostic(training: PredictedObservation[], holdout: PredictedObservation[]) {
  // Fit only a two-dimensional rigid translation + infinitesimal rotation to
  // Training residuals. This is diagnostic only: it does not alter E, nu, or
  // the primary raw-error scores. The fitted correction is carried unchanged
  // to Hold-out solely to test whether a global frame/clamping motion explains
  // part of the spatial residual pattern.
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const xCenterMm = mean(training.map(value => value.xMm));
  const yCenterMm = mean(training.map(value => value.yMm));
  const rxTraining = training.map(value => (value.predictedUx - value.observedUx) * 1000);
  const ryTraining = training.map(value => (value.predictedUy - value.observedUy) * 1000);
  const translationUxMm = mean(rxTraining);
  const translationUyMm = mean(ryTraining);
  let numerator = 0, denominator = 0;
  for (let i = 0; i < training.length; i++) {
    const dx = training[i].xMm - xCenterMm;
    const dy = training[i].yMm - yCenterMm;
    numerator += -dy * (rxTraining[i] - translationUxMm)
      + dx * (ryTraining[i] - translationUyMm);
    denominator += dx * dx + dy * dy;
  }
  const rotationRad = denominator > 0 ? numerator / denominator : 0;
  const score = (values: PredictedObservation[]) => {
    const beforeSquares: number[] = [];
    const afterSquares: number[] = [];
    for (const value of values) {
      const rx = (value.predictedUx - value.observedUx) * 1000;
      const ry = (value.predictedUy - value.observedUy) * 1000;
      const dx = value.xMm - xCenterMm;
      const dy = value.yMm - yCenterMm;
      const rigidX = translationUxMm - rotationRad * dy;
      const rigidY = translationUyMm + rotationRad * dx;
      beforeSquares.push(rx * rx, ry * ry);
      afterSquares.push((rx - rigidX) ** 2, (ry - rigidY) ** 2);
    }
    const rms = (squares: number[]) => Math.sqrt(squares.reduce((sum, value) => sum + value, 0) / squares.length);
    return { beforeRmsMm: rms(beforeSquares), afterRigidCorrectionRmsMm: rms(afterSquares) };
  };
  return {
    fittedOn: "Training only" as const,
    model: "constant ux/uy translation + infinitesimal in-plane rotation",
    translationUxMm,
    translationUyMm,
    rotationRad,
    rotationMilliRad: rotationRad * 1000,
    training: score(training),
    holdout: score(holdout),
    interpretation: "Diagnostic only; the correction is not applied to the primary calibration or reported primary prediction metrics."
  };
}

function trainingOnlyLoadProfileSensitivity(
  data: S235DICImport,
  observations: PreparedObservation[],
  E: number,
  nu: number,
  baselinePredictions: PredictedObservation[]
) {
  // A bounded linear traction gradient is a deliberately small model-form
  // perturbation. The edge tractions are renormalized so the total axial
  // resultant remains exactly equal to the measured nominal force.
  // Material parameters are held fixed: this is a sensitivity experiment,
  // not a refit or a model-selection step.
  const gradients = [-0.25, -0.1, -0.05, 0, 0.05, 0.1, 0.25] as const;
  const cases = gradients.map(loadGradient => {
    const boundary = createS235PilotBoundary(data, loadGradient);
    const predictions = loadGradient === 0
      ? baselinePredictions
      : predict(observations, solveAtMaterial(data, boundary, E, nu).displacement);
    const score = metrics(predictions);
    return {
      loadGradient,
      appliedResultantN: boundary.appliedResultantN,
      trainingUxRmseMm: score.ux.rmseMm,
      trainingUyRmseMm: score.uy.rmseMm,
      trainingWeightedRmsSigma: score.weightedRmsSigma
    };
  });
  return {
    fittedOn: "Training only" as const,
    materialParameters: "Held fixed at the primary Training-only weighted-least-squares estimate",
    profile: "tx(y) proportional to 1 + alpha * (y - yCenter) / halfHeight; normalized to preserve total axial resultant",
    testedGradients: [...gradients],
    cases,
    interpretation: "Diagnostic only. No gradient is fitted or selected, no material parameter is re-estimated, and Hold-out is not accessed."
  };
}

function trainingOnlyJointLoadMaterialCalibration(
  data: S235DICImport,
  observations: PreparedObservation[]
) {
  const alphaGrid = [-0.25, -0.1, -0.05, -0.025, -0.01, 0, 0.01, 0.025, 0.05, 0.1, 0.25] as const;
  const nuGrid = Array.from({ length: 9 }, (_, index) =>
    S235_CALIBRATION_BOUNDS.nuMin
      + (S235_CALIBRATION_BOUNDS.nuMax - S235_CALIBRATION_BOUNDS.nuMin) * index / 8
  );
  const cache = new Map<string, ProfileResult>();
  const evaluate = (alpha: number, nu: number): ProfileResult => {
    const key = alpha.toFixed(8) + ":" + nu.toFixed(8);
    const cached = cache.get(key);
    if (cached) return cached;
    const eBounds = admissibleEBounds(nu);
    const boundary = createS235PilotBoundary(data, alpha);
    const solution = solveAtMaterial(data, boundary, REFERENCE_E_PA, nu);
    const values = predict(observations, solution.displacement);
    const dotPredObs = values.reduce((sum, value) =>
      sum + value.predictedUx * value.observedUx / (SIGMA_UX_M * SIGMA_UX_M)
        + value.predictedUy * value.observedUy / (SIGMA_UY_M * SIGMA_UY_M), 0);
    const dotPredPred = values.reduce((sum, value) =>
      sum + value.predictedUx * value.predictedUx / (SIGMA_UX_M * SIGMA_UX_M)
        + value.predictedUy * value.predictedUy / (SIGMA_UY_M * SIGMA_UY_M), 0);
    if (!(dotPredObs > 0) || !(dotPredPred > 0)) {
      throw new Error("S235 joint Training calibration produced a non-positive displacement scale.");
    }
    const unconstrainedScale = dotPredObs / dotPredPred;
    const scale = Math.max(REFERENCE_E_PA / eBounds.max,
      Math.min(REFERENCE_E_PA / eBounds.min, unconstrainedScale));
    const E = REFERENCE_E_PA / scale;
    const { K, G } = elasticModuliFromEnu(E, nu);
    const objectiveWeighted = values.reduce((sum, value) =>
      sum + ((scale * value.predictedUx - value.observedUx) / SIGMA_UX_M) ** 2
        + ((scale * value.predictedUy - value.observedUy) / SIGMA_UY_M) ** 2, 0)
      / (2 * values.length);
    const objectiveUnweightedM2 = values.reduce((sum, value) =>
      sum + (scale * value.predictedUx - value.observedUx) ** 2
        + (scale * value.predictedUy - value.observedUy) ** 2, 0)
      / (2 * values.length);
    const result: ProfileResult = {
      nu, E, K, G, referenceScale: scale, objectiveWeighted,
      objectiveUnweightedM2, referencePredictions: values
    };
    cache.set(key, result);
    return result;
  };

  const profileByGradient = alphaGrid.map(alpha => {
    const coarse = nuGrid.map(nu => evaluate(alpha, nu));
    let bestIndex = 0;
    for (let index = 1; index < coarse.length; index++) {
      if (coarse[index].objectiveWeighted < coarse[bestIndex].objectiveWeighted) bestIndex = index;
    }
    let left = coarse[Math.max(0, bestIndex - 1)].nu;
    let right = coarse[Math.min(coarse.length - 1, bestIndex + 1)].nu;
    if (right > left) {
      const ratio = (Math.sqrt(5) - 1) / 2;
      let c = right - ratio * (right - left);
      let d = left + ratio * (right - left);
      let fc = evaluate(alpha, c), fd = evaluate(alpha, d);
      for (let iteration = 0; iteration < 12; iteration++) {
        if (fc.objectiveWeighted <= fd.objectiveWeighted) {
          right = d; d = c; fd = fc;
          c = right - ratio * (right - left); fc = evaluate(alpha, c);
        } else {
          left = c; c = d; fc = fd;
          d = left + ratio * (right - left); fd = evaluate(alpha, d);
        }
      }
    }
    const candidates = [...coarse];
    const prefix = alpha.toFixed(8) + ":";
    for (const [key, value] of cache.entries()) {
      if (key.startsWith(prefix)) candidates.push(value);
    }
    const best = candidates.reduce((current, value) =>
      value.objectiveWeighted < current.objectiveWeighted ? value : current
    );
    const eBounds = admissibleEBounds(best.nu);
    const boundTolerance = 1e-7;
    const atKLowerBound = Math.abs(best.K - S235_CALIBRATION_BOUNDS.KMinPa) <= S235_CALIBRATION_BOUNDS.KMinPa * boundTolerance;
    const atKUpperBound = Math.abs(best.K - S235_CALIBRATION_BOUNDS.KMaxPa) <= S235_CALIBRATION_BOUNDS.KMaxPa * boundTolerance;
    const atGLowerBound = Math.abs(best.G - S235_CALIBRATION_BOUNDS.GMinPa) <= S235_CALIBRATION_BOUNDS.GMinPa * boundTolerance;
    const atGUpperBound = Math.abs(best.G - S235_CALIBRATION_BOUNDS.GMaxPa) <= S235_CALIBRATION_BOUNDS.GMaxPa * boundTolerance;
    const atEBound = Math.abs(best.E - eBounds.min) <= Math.max(1, eBounds.min) * boundTolerance
      || Math.abs(best.E - eBounds.max) <= Math.max(1, eBounds.max) * boundTolerance;
    return {
      alpha,
      nu: best.nu,
      E_Pa: best.E,
      K_Pa: best.K,
      G_Pa: best.G,
      atMaterialBound: atKLowerBound || atKUpperBound || atGLowerBound || atGUpperBound || atEBound,
      atKLowerBound,
      atKUpperBound,
      atGLowerBound,
      atGUpperBound,
      trainingWeightedRmsSigma: Math.sqrt(best.objectiveWeighted),
      trainingRmseMm: Math.sqrt(best.objectiveUnweightedM2) * 1000
    };
  });
  const selected = profileByGradient.reduce((best, value) =>
    value.trainingWeightedRmsSigma < best.trainingWeightedRmsSigma ? value : best
  );
  return {
    fittedOn: "Training only" as const,
    method: "Coarse profile grid over alpha with analytical weighted scale profiling and golden-section refinement over nu; original K/G bounds retained",
    alphaGrid: [...alphaGrid],
    selectedAlpha: selected.alpha,
    E_Pa: selected.E_Pa,
    nu: selected.nu,
    K_Pa: selected.K_Pa,
    G_Pa: selected.G_Pa,
    objectiveWeightedRmsSigma: selected.trainingWeightedRmsSigma,
    profileByGradient,
    evaluations: cache.size,
    interpretation: "Exploratory grid-profile estimate only. Alpha is selected from the predeclared finite grid, not continuously optimized. Hold-out is not accessed."
  };
}

function computeJointLoadMaterialSensitivity(
  data: S235DICImport,
  observations: PreparedObservation[],
  optimum: { alpha: number; E_Pa: number; nu: number; K_Pa: number; G_Pa: number }
) {
  const predictFor = (alpha: number, K: number, G: number) => {
    const { E, nu } = elasticParametersFromKG(K, G);
    const boundary = createS235PilotBoundary(data, alpha);
    return predict(observations, solveAtMaterial(data, boundary, E, nu).displacement);
  };
  const alphaStep = 0.005;
  const relativeStep = 0.01;
  const pAlphaMinus = predictFor(optimum.alpha - alphaStep, optimum.K_Pa, optimum.G_Pa);
  const pAlphaPlus = predictFor(optimum.alpha + alphaStep, optimum.K_Pa, optimum.G_Pa);
  const kMinus = Math.max(S235_CALIBRATION_BOUNDS.KMinPa, optimum.K_Pa * (1 - relativeStep));
  const kPlus = Math.min(S235_CALIBRATION_BOUNDS.KMaxPa, optimum.K_Pa * (1 + relativeStep));
  const gMinus = Math.max(S235_CALIBRATION_BOUNDS.GMinPa, optimum.G_Pa * (1 - relativeStep));
  const gPlus = Math.min(S235_CALIBRATION_BOUNDS.GMaxPa, optimum.G_Pa * (1 + relativeStep));
  const pKMinus = predictFor(optimum.alpha, kMinus, optimum.G_Pa);
  const pKPlus = predictFor(optimum.alpha, kPlus, optimum.G_Pa);
  const pGMinus = predictFor(optimum.alpha, optimum.K_Pa, gMinus);
  const pGPlus = predictFor(optimum.alpha, optimum.K_Pa, gPlus);
  const deltaLogK = Math.log(kPlus / kMinus);
  const deltaLogG = Math.log(gPlus / gMinus);
  const columns = [[], [], []] as [number[], number[], number[]];
  for (let index = 0; index < observations.length; index++) {
    columns[0].push(0.1 * (pAlphaPlus[index].predictedUx - pAlphaMinus[index].predictedUx) / (2 * alphaStep) / SIGMA_UX_M);
    columns[0].push(0.1 * (pAlphaPlus[index].predictedUy - pAlphaMinus[index].predictedUy) / (2 * alphaStep) / SIGMA_UY_M);
    columns[1].push((pKPlus[index].predictedUx - pKMinus[index].predictedUx) / deltaLogK / SIGMA_UX_M);
    columns[1].push((pKPlus[index].predictedUy - pKMinus[index].predictedUy) / deltaLogK / SIGMA_UY_M);
    columns[2].push((pGPlus[index].predictedUx - pGMinus[index].predictedUx) / deltaLogG / SIGMA_UX_M);
    columns[2].push((pGPlus[index].predictedUy - pGMinus[index].predictedUy) / deltaLogG / SIGMA_UY_M);
  }
  const dot = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + value * b[index], 0);
  const norms = columns.map(column => Math.sqrt(dot(column, column)));
  const correlations = Array.from({ length: 3 }, (_, i) =>
    Array.from({ length: 3 }, (_, j) =>
      norms[i] > 0 && norms[j] > 0 ? dot(columns[i], columns[j]) / (norms[i] * norms[j]) : null
    )
  );
  const gram = Array.from({ length: 3 }, (_, i) =>
    Array.from({ length: 3 }, (_, j) => dot(columns[i], columns[j]))
  );
  for (let iteration = 0; iteration < 40; iteration++) {
    let p = 0, q = 1;
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]] as const) {
      if (Math.abs(gram[i][j]) > Math.abs(gram[p][q])) { p = i; q = j; }
    }
    if (Math.abs(gram[p][q]) <= 1e-12 * Math.max(1, ...gram.map(row => Math.max(...row.map(Math.abs))))) break;
    const angle = 0.5 * Math.atan2(2 * gram[p][q], gram[q][q] - gram[p][p]);
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    const app = gram[p][p], aqq = gram[q][q], apq = gram[p][q];
    for (let k = 0; k < 3; k++) if (k !== p && k !== q) {
      const gkp = gram[k][p], gkq = gram[k][q];
      gram[k][p] = gram[p][k] = cosine * gkp - sine * gkq;
      gram[k][q] = gram[q][k] = sine * gkp + cosine * gkq;
    }
    gram[p][p] = cosine * cosine * app - 2 * sine * cosine * apq + sine * sine * aqq;
    gram[q][q] = sine * sine * app + 2 * sine * cosine * apq + cosine * cosine * aqq;
    gram[p][q] = gram[q][p] = 0;
  }
  const eigenvalues = gram.map((row, index) => Math.max(0, row[index])).sort((a, b) => b - a);
  const singularValues = eigenvalues.map(value => Math.sqrt(value));
  return {
    fittedOn: "Training only" as const,
    parameterization: ["alpha/0.1", "log(K)", "log(G)"] as const,
    method: "Central finite-difference prediction Jacobian in scaled coordinates (alpha/0.1, logK, logG); residual components standardized by published effective DIC weighting scales; 3x3 Gram matrix diagonalized by Jacobi rotations",
    columnNorms: { alpha: norms[0], logK: norms[1], logG: norms[2] },
    columnCorrelations: correlations,
    singularValues,
    conditionNumber: singularValues[2] > 0 ? singularValues[0] / singularValues[2] : null,
    interpretation: "Local Training-only identifiability diagnostic at the selected grid point. A well-conditioned local Jacobian does not establish global identifiability or independent validation."
  };
}

function admissibleEBounds(nu: number) {
  const eMin = Math.max(
    3 * (1 - 2 * nu) * S235_CALIBRATION_BOUNDS.KMinPa,
    2 * (1 + nu) * S235_CALIBRATION_BOUNDS.GMinPa
  );
  const eMax = Math.min(
    3 * (1 - 2 * nu) * S235_CALIBRATION_BOUNDS.KMaxPa,
    2 * (1 + nu) * S235_CALIBRATION_BOUNDS.GMaxPa
  );
  const tolerance = Math.max(Math.abs(eMin), Math.abs(eMax)) * 1e-12;
  if (eMin > eMax + tolerance) {
    throw new Error(`S235 nu=${nu} has no admissible E within the reference K/G bounds.`);
  }
  // At the K/G rectangle's corner points, floating-point roundoff can reverse
  // two mathematically equal E bounds by a few ulps. Collapse that interval.
  if (eMin > eMax) {
    const cornerValue = (eMin + eMax) / 2;
    return { min: cornerValue, max: cornerValue };
  }
  return { min: eMin, max: eMax };
}

function elasticModuliFromEnu(E: number, nu: number) {
  return {
    K: E / (3 * (1 - 2 * nu)),
    G: E / (2 * (1 + nu))
  };
}

function elasticParametersFromKG(K: number, G: number) {
  return {
    E: 9 * K * G / (3 * K + G),
    nu: (3 * K - 2 * G) / (2 * (3 * K + G))
  };
}

type ProfileResult = {
  nu: number;
  E: number;
  K: number;
  G: number;
  objectiveWeighted: number;
  objectiveUnweightedM2: number;
  referenceScale: number;
  referencePredictions: PredictedObservation[];
};

type HuberProfileResult = {
  nu: number;
  E: number;
  K: number;
  G: number;
  objective: number;
};

export type S235SpatialCalibrationResult = {
  method: string;
  formulation: "plane-stress";
  split: {
    trainingPoints: number;
    embargoPoints: number;
    holdoutPoints: number;
    trainingEvaluated: number;
    holdoutEvaluated: number;
    trainingSkipped: number;
    holdoutSkipped: number;
    trainingMappingCoverage: number;
    holdoutMappingCoverage: number;
    boundariesMm: S235SpatialPartition["boundariesMm"];
  };
  calibration: {
    E_Pa: number;
    nu: number;
    K_Pa: number;
    G_Pa: number;
    E_bounds_Pa: { min: number; max: number };
    E_bounds_at_optimum_Pa: { min: number; max: number };
    K_bounds_Pa: { min: number; max: number };
    G_bounds_Pa: { min: number; max: number };
    nu_bounds: { min: number; max: number };
    objectiveWeightedRmsSigma: number;
    objectiveUnweightedRmseMm: number;
    weightingScalesMm: { ux: number; uy: number; interpretation: string };
    profileEvaluations: number;
    KAtLowerBound: boolean;
    KAtUpperBound: boolean;
    GAtLowerBound: boolean;
    GAtUpperBound: boolean;
    profile: Array<{
      nu: number; E_Pa: number; K_Pa: number; G_Pa: number;
      E_min_Pa: number; E_max_Pa: number;
      trainingWeightedRmsSigma: number; trainingRmseMm: number;
    }>;
  };
  diagnostics: {
    robustFitSensitivity: {
      fittedOn: "Training only";
      loss: "Huber";
      delta: number;
      E_Pa: number;
      nu: number;
      K_Pa: number;
      G_Pa: number;
      objective: number;
      parameterShiftFromWeightedLeastSquares: {
        EPercent: number;
        nuAbsolute: number;
        KPercent: number;
        GPercent: number;
      };
      interpretation: string;
    };
    sensitivity: {
      parameterization: "log(K), log(G)";
      method: string;
      weightedColumnNorms: { logK: number; logG: number };
      weightedColumnCorrelation: number | null;
      collinearityIndex: number | null;
      singularValues: [number, number];
      conditionNumber: number | null;
    };
    trainingSpatialBands: ReturnType<typeof spatialBandMetrics>;
    holdoutSpatialBands: ReturnType<typeof spatialBandMetrics>;
    rigidBodyResidual: ReturnType<typeof rigidBodyResidualDiagnostic>;
    boundaryLoadSensitivity: ReturnType<typeof trainingOnlyLoadProfileSensitivity>;
    jointLoadMaterialCalibration: ReturnType<typeof trainingOnlyJointLoadMaterialCalibration>;
    jointLoadMaterialSensitivity: ReturnType<typeof computeJointLoadMaterialSensitivity>;
  };
  trainingMetrics: ReturnType<typeof metrics>;
  holdoutMetrics: ReturnType<typeof metrics>;
  assessment: {
    status: "insufficient_evidence" | "spatial_holdout_evaluated";
    reasons: string[];
  };
  solver: {
    method: string;
    relativeResidual: number;
    relativeForceBalance: number | null;
    solverDofs: number;
  };
  limitations: string[];
};

function solveAtMaterial(
  data: S235DICImport,
  boundary: ReturnType<typeof createS235PilotBoundary>,
  E: number,
  nu: number
) {
  const model = createS235Q8Model(data, {
    E, nu, thickness: FIXED_THICKNESS_M
  }, { supports: boundary.supports, edgeTractions: boundary.edgeTractions });
  return solveQ8_2D(model, "plane-stress", {
    maxDof: 3000, ordering: "rcm", integrationOrder: 3, boundaryIntegrationOrder: 3
  });
}


function huberLoss(standardizedResidual: number): number {
  const magnitude = Math.abs(standardizedResidual);
  return magnitude <= HUBER_DELTA
    ? 0.5 * magnitude * magnitude
    : HUBER_DELTA * (magnitude - 0.5 * HUBER_DELTA);
}

function weightedSensitivity(
  data: S235DICImport,
  boundary: ReturnType<typeof createS235PilotBoundary>,
  observations: PreparedObservation[],
  optimum: ProfileResult
) {
  const relativeStep = 0.01;
  const predictFor = (K: number, G: number) => {
    const { E, nu } = elasticParametersFromKG(K, G);
    const solution = solveAtMaterial(data, boundary, E, nu);
    return predict(observations, solution.displacement);
  };
  const kMinus = Math.max(S235_CALIBRATION_BOUNDS.KMinPa, optimum.K * (1 - relativeStep));
  const kPlus = Math.min(S235_CALIBRATION_BOUNDS.KMaxPa, optimum.K * (1 + relativeStep));
  const gMinus = Math.max(S235_CALIBRATION_BOUNDS.GMinPa, optimum.G * (1 - relativeStep));
  const gPlus = Math.min(S235_CALIBRATION_BOUNDS.GMaxPa, optimum.G * (1 + relativeStep));
  const pKm = predictFor(kMinus, optimum.G);
  const pKp = predictFor(kPlus, optimum.G);
  const pGm = predictFor(optimum.K, gMinus);
  const pGp = predictFor(optimum.K, gPlus);
  const deltaK = Math.log(kPlus / kMinus);
  const deltaG = Math.log(gPlus / gMinus);
  const jK: number[] = [];
  const jG: number[] = [];
  for (let i = 0; i < observations.length; i++) {
    jK.push((pKp[i].predictedUx - pKm[i].predictedUx) / deltaK / SIGMA_UX_M);
    jK.push((pKp[i].predictedUy - pKm[i].predictedUy) / deltaK / SIGMA_UY_M);
    jG.push((pGp[i].predictedUx - pGm[i].predictedUx) / deltaG / SIGMA_UX_M);
    jG.push((pGp[i].predictedUy - pGm[i].predictedUy) / deltaG / SIGMA_UY_M);
  }
  const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const normK2 = dot(jK, jK), normG2 = dot(jG, jG), cross = dot(jK, jG);
  const normK = Math.sqrt(normK2), normG = Math.sqrt(normG2);
  const correlation = normK > 0 && normG > 0 ? cross / (normK * normG) : null;
  const trace = normK2 + normG2;
  const discriminant = Math.sqrt(Math.max(0, (normK2 - normG2) ** 2 + 4 * cross * cross));
  const lambdaMax = Math.max(0, (trace + discriminant) / 2);
  const lambdaMin = Math.max(0, (trace - discriminant) / 2);
  const singularMax = Math.sqrt(lambdaMax);
  const singularMin = Math.sqrt(lambdaMin);
  return {
    parameterization: "log(K), log(G)" as const,
    method: "Finite-difference Training-only prediction Jacobian, standardized by the published component weighting scales.",
    weightedColumnNorms: { logK: normK, logG: normG },
    weightedColumnCorrelation: correlation,
    collinearityIndex: correlation === null || Math.abs(correlation) >= 1
      ? null : 1 / Math.sqrt(1 - correlation * correlation),
    singularValues: [singularMax, singularMin] as [number, number],
    conditionNumber: singularMin > 0 ? singularMax / singularMin : null
  };
}

/**
 * Calibrate only on the pre-registered left Training region.
 * The search respects the original rectangular K/G parameter domain and uses
 * paper-reported component-specific weighting scales. Hold-out data are not
 * mapped or inspected until the fitted material parameters are frozen.
 */
export function calibrateS235SpatialHoldout(data: S235DICImport): S235SpatialCalibrationResult {
  const partition = splitS235RawDICSpatially(data.rawMeasuredRegion);
  const training = prepareObservations(data.nodes, data.elements, partition.training);
  if (!training.observations.length) {
    throw new Error("S235 spatial calibration has no mappable training points.");
  }

  const boundary = createS235PilotBoundary(data);
  const profileCache = new Map<number, ProfileResult>();
  const evaluateNu = (nu: number): ProfileResult => {
    const cached = profileCache.get(nu);
    if (cached) return cached;
    const eBounds = admissibleEBounds(nu);
    const solution = solveAtMaterial(data, boundary, REFERENCE_E_PA, nu);
    const values = predict(training.observations, solution.displacement);
    const dotPredObs =
      values.reduce((sum, value) =>
        sum + value.predictedUx * value.observedUx / (SIGMA_UX_M * SIGMA_UX_M)
          + value.predictedUy * value.observedUy / (SIGMA_UY_M * SIGMA_UY_M), 0);
    const dotPredPred =
      values.reduce((sum, value) =>
        sum + value.predictedUx * value.predictedUx / (SIGMA_UX_M * SIGMA_UX_M)
          + value.predictedUy * value.predictedUy / (SIGMA_UY_M * SIGMA_UY_M), 0);
    if (!(dotPredObs > 0) || !(dotPredPred > 0)) {
      throw new Error("S235 weighted Training calibration produced a non-positive displacement scale.");
    }
    const unconstrainedScale = dotPredObs / dotPredPred;
    const minScale = REFERENCE_E_PA / eBounds.max;
    const maxScale = REFERENCE_E_PA / eBounds.min;
    const scale = Math.max(minScale, Math.min(maxScale, unconstrainedScale));
    const E = REFERENCE_E_PA / scale;
    const { K, G } = elasticModuliFromEnu(E, nu);
    const weightedSumSquares = values.reduce((sum, value) =>
      sum + ((scale * value.predictedUx - value.observedUx) / SIGMA_UX_M) ** 2
        + ((scale * value.predictedUy - value.observedUy) / SIGMA_UY_M) ** 2, 0);
    const unweightedSumSquares = values.reduce((sum, value) =>
      sum + (scale * value.predictedUx - value.observedUx) ** 2
        + (scale * value.predictedUy - value.observedUy) ** 2, 0);
    const result = {
      nu, E, K, G, referenceScale: scale,
      objectiveWeighted: weightedSumSquares / (2 * values.length),
      objectiveUnweightedM2: unweightedSumSquares / (2 * values.length),
      referencePredictions: values
    };
    profileCache.set(nu, result);
    return result;
  };

  const coarse = Array.from({ length: 9 }, (_, index) =>
    S235_CALIBRATION_BOUNDS.nuMin
      + (S235_CALIBRATION_BOUNDS.nuMax - S235_CALIBRATION_BOUNDS.nuMin) * index / 8
  ).map(evaluateNu);
  let bestIndex = 0;
  for (let i = 1; i < coarse.length; i++) {
    if (coarse[i].objectiveWeighted < coarse[bestIndex].objectiveWeighted) bestIndex = i;
  }
  let left = coarse[Math.max(0, bestIndex - 1)].nu;
  let right = coarse[Math.min(coarse.length - 1, bestIndex + 1)].nu;
  if (right > left) {
    const ratio = (Math.sqrt(5) - 1) / 2;
    let c = right - ratio * (right - left);
    let d = left + ratio * (right - left);
    let fc = evaluateNu(c), fd = evaluateNu(d);
    for (let iteration = 0; iteration < 12; iteration++) {
      if (fc.objectiveWeighted <= fd.objectiveWeighted) {
        right = d; d = c; fd = fc;
        c = right - ratio * (right - left); fc = evaluateNu(c);
      } else {
        left = c; c = d; fc = fd;
        d = left + ratio * (right - left); fd = evaluateNu(d);
      }
    }
  }
  const candidates = [...coarse, ...profileCache.values()];
  const optimum = candidates.reduce((best, value) =>
    value.objectiveWeighted < best.objectiveWeighted ? value : best
  );
  const tolerance = 1e-7;
  const KAtLowerBound = Math.abs(optimum.K - S235_CALIBRATION_BOUNDS.KMinPa) <= S235_CALIBRATION_BOUNDS.KMinPa * tolerance;
  const KAtUpperBound = Math.abs(optimum.K - S235_CALIBRATION_BOUNDS.KMaxPa) <= S235_CALIBRATION_BOUNDS.KMaxPa * tolerance;
  const GAtLowerBound = Math.abs(optimum.G - S235_CALIBRATION_BOUNDS.GMinPa) <= S235_CALIBRATION_BOUNDS.GMinPa * tolerance;
  const GAtUpperBound = Math.abs(optimum.G - S235_CALIBRATION_BOUNDS.GMaxPa) <= S235_CALIBRATION_BOUNDS.GMaxPa * tolerance;
  const parameterAtBound = KAtLowerBound || KAtUpperBound || GAtLowerBound || GAtUpperBound;
  const profile = [...profileCache.values()]
    .sort((a, b) => a.nu - b.nu)
    .map(value => {
      const bounds = admissibleEBounds(value.nu);
      return {
        nu: value.nu,
        E_Pa: value.E,
        K_Pa: value.K,
        G_Pa: value.G,
        E_min_Pa: bounds.min,
        E_max_Pa: bounds.max,
        trainingWeightedRmsSigma: Math.sqrt(value.objectiveWeighted),
        trainingRmseMm: Math.sqrt(value.objectiveUnweightedM2) * 1000
      };
    });

  // Freeze the Training-only estimate and solve once before opening Hold-out observations.

  // Training-only robustness sensitivity: compare the primary weighted least-squares
  // estimate with a fixed Huber M-estimator. This does not select the primary model
  // and never uses Hold-out values.
  const huberCache = new Map<number, HuberProfileResult>();
  const evaluateHuberNu = (nu: number): HuberProfileResult => {
    const cached = huberCache.get(nu);
    if (cached) return cached;
    const profile = evaluateNu(nu);
    const eBounds = admissibleEBounds(nu);
    const minScale = REFERENCE_E_PA / eBounds.max;
    const maxScale = REFERENCE_E_PA / eBounds.min;
    const objective = (scale: number) => profile.referencePredictions.reduce((sum, value) =>
      sum + huberLoss((scale * value.predictedUx - value.observedUx) / SIGMA_UX_M)
        + huberLoss((scale * value.predictedUy - value.observedUy) / SIGMA_UY_M), 0)
      / (2 * profile.referencePredictions.length);
    let leftScale = minScale, rightScale = maxScale;
    if (rightScale - leftScale > Math.max(1, Math.abs(rightScale)) * 1e-14) {
      const ratio = (Math.sqrt(5) - 1) / 2;
      let c = rightScale - ratio * (rightScale - leftScale);
      let d = leftScale + ratio * (rightScale - leftScale);
      let fc = objective(c), fd = objective(d);
      for (let iteration = 0; iteration < 32; iteration++) {
        if (fc <= fd) {
          rightScale = d; d = c; fd = fc;
          c = rightScale - ratio * (rightScale - leftScale); fc = objective(c);
        } else {
          leftScale = c; c = d; fc = fd;
          d = leftScale + ratio * (rightScale - leftScale); fd = objective(d);
        }
      }
    }
    const scale = (leftScale + rightScale) / 2;
    const E = REFERENCE_E_PA / scale;
    const { K, G } = elasticModuliFromEnu(E, nu);
    const result = { nu, E, K, G, objective: objective(scale) };
    huberCache.set(nu, result);
    return result;
  };
  const huberCoarse = Array.from({ length: 9 }, (_, index) =>
    S235_CALIBRATION_BOUNDS.nuMin
      + (S235_CALIBRATION_BOUNDS.nuMax - S235_CALIBRATION_BOUNDS.nuMin) * index / 8
  ).map(evaluateHuberNu);
  let huberBestIndex = 0;
  for (let i = 1; i < huberCoarse.length; i++) {
    if (huberCoarse[i].objective < huberCoarse[huberBestIndex].objective) huberBestIndex = i;
  }
  let huberLeft = huberCoarse[Math.max(0, huberBestIndex - 1)].nu;
  let huberRight = huberCoarse[Math.min(huberCoarse.length - 1, huberBestIndex + 1)].nu;
  if (huberRight > huberLeft) {
    const ratio = (Math.sqrt(5) - 1) / 2;
    let c = huberRight - ratio * (huberRight - huberLeft);
    let d = huberLeft + ratio * (huberRight - huberLeft);
    let fc = evaluateHuberNu(c), fd = evaluateHuberNu(d);
    for (let iteration = 0; iteration < 12; iteration++) {
      if (fc.objective <= fd.objective) {
        huberRight = d; d = c; fd = fc;
        c = huberRight - ratio * (huberRight - huberLeft); fc = evaluateHuberNu(c);
      } else {
        huberLeft = c; c = d; fc = fd;
        d = huberLeft + ratio * (huberRight - huberLeft); fd = evaluateHuberNu(d);
      }
    }
  }
  const huberOptimum = [...huberCoarse, ...huberCache.values()].reduce((best, value) =>
    value.objective < best.objective ? value : best
  );
  const robustFitSensitivity = {
    fittedOn: "Training only" as const,
    loss: "Huber" as const,
    delta: HUBER_DELTA,
    E_Pa: huberOptimum.E,
    nu: huberOptimum.nu,
    K_Pa: huberOptimum.K,
    G_Pa: huberOptimum.G,
    objective: huberOptimum.objective,
    parameterShiftFromWeightedLeastSquares: {
      EPercent: (huberOptimum.E / optimum.E - 1) * 100,
      nuAbsolute: huberOptimum.nu - optimum.nu,
      KPercent: (huberOptimum.K / optimum.K - 1) * 100,
      GPercent: (huberOptimum.G / optimum.G - 1) * 100
    },
    interpretation: "Training-only robustness sensitivity; it is not used to select the primary weighted least-squares estimate or to tune Hold-out."
  };

  const finalSolution = solveAtMaterial(data, boundary, optimum.E, optimum.nu);
  const trainingPredictions = predict(training.observations, finalSolution.displacement);
  const trainingMetrics = metrics(trainingPredictions);
  const sensitivity = weightedSensitivity(data, boundary, training.observations, optimum);
  const boundaryLoadSensitivity = trainingOnlyLoadProfileSensitivity(
    data, training.observations, optimum.E, optimum.nu, trainingPredictions
  );
  const jointLoadMaterialCalibration = trainingOnlyJointLoadMaterialCalibration(
    data, training.observations
  );
  const jointLoadMaterialSensitivity = computeJointLoadMaterialSensitivity(
    data, training.observations, {
      alpha: jointLoadMaterialCalibration.selectedAlpha,
      E_Pa: jointLoadMaterialCalibration.E_Pa,
      nu: jointLoadMaterialCalibration.nu,
      K_Pa: jointLoadMaterialCalibration.K_Pa,
      G_Pa: jointLoadMaterialCalibration.G_Pa
    }
  );

  // The Hold-out block is first mapped and scored only after the fit and diagnostics are frozen.
  const holdout = prepareObservations(data.nodes, data.elements, partition.holdout);
  if (!holdout.observations.length) {
    throw new Error("S235 spatial calibration has no mappable hold-out points.");
  }
  const holdoutPredictions = predict(holdout.observations, finalSolution.displacement);
  const holdoutMetrics = metrics(holdoutPredictions);
  const rigidBodyResidual = rigidBodyResidualDiagnostic(trainingPredictions, holdoutPredictions);
  const sensitivityWeak = sensitivity.conditionNumber === null
    || !Number.isFinite(sensitivity.conditionNumber)
    || sensitivity.conditionNumber > 1e6
    || (sensitivity.weightedColumnCorrelation !== null
      && Math.abs(sensitivity.weightedColumnCorrelation) > 0.995);
  const assessmentReasons: string[] = [];
  if (parameterAtBound) {
    assessmentReasons.push("At least one calibrated K/G parameter reached a pre-registered bound; interior parameter identification is not demonstrated.");
  }
  if (sensitivityWeak) {
    assessmentReasons.push("The Training-only weighted sensitivity Jacobian is singular or poorly conditioned; K and G are not separately identified with adequate local stability.");
  }
  if (training.skipped > 0) {
    assessmentReasons.push(`${training.skipped} Training raw DIC points could not be mapped to the Q8 mesh and were excluded from fitting.`);
  }
  if (rigidBodyResidual.holdout.afterRigidCorrectionRmsMm > rigidBodyResidual.holdout.beforeRmsMm) {
    assessmentReasons.push("A rigid translation/rotation correction fitted only on Training lowers its Training residual RMS but worsens the untouched Hold-out RMS; it therefore does not transfer spatially and is not applied to the primary results.");
  }
  assessmentReasons.push("The source paper documents raw-DIC outliers and a lateral displacement component potentially caused by eccentric clamping. A rigid-body residual diagnostic is reported, but no extra boundary/nuisance parameters or robust loss are yet included in the primary fit.");
  assessmentReasons.push("The hold-out is a spatial block from the same specimen and DIC acquisition, not an independent experiment or specimen.");
  assessmentReasons.push("No quantitative acceptance thresholds for prediction errors were pre-registered; the metrics are reported without a pass/fail accuracy claim.");

  return {
    method: "Training-only component-weighted profiled nonlinear least squares; original rectangular K/G bounds; coarse nu grid + golden-section refinement; analytical scale profiling",
    formulation: "plane-stress",
    split: {
      trainingPoints: partition.training.length,
      embargoPoints: partition.embargo.length,
      holdoutPoints: partition.holdout.length,
      trainingEvaluated: training.observations.length,
      holdoutEvaluated: holdout.observations.length,
      trainingSkipped: training.skipped,
      holdoutSkipped: holdout.skipped,
      trainingMappingCoverage: training.observations.length / partition.training.length,
      holdoutMappingCoverage: holdout.observations.length / partition.holdout.length,
      boundariesMm: partition.boundariesMm
    },
    calibration: {
      E_Pa: optimum.E,
      nu: optimum.nu,
      K_Pa: optimum.K,
      G_Pa: optimum.G,
      E_bounds_Pa: { min: S235_CALIBRATION_BOUNDS.EMinPa, max: S235_CALIBRATION_BOUNDS.EMaxPa },
      E_bounds_at_optimum_Pa: admissibleEBounds(optimum.nu),
      K_bounds_Pa: { min: S235_CALIBRATION_BOUNDS.KMinPa, max: S235_CALIBRATION_BOUNDS.KMaxPa },
      G_bounds_Pa: { min: S235_CALIBRATION_BOUNDS.GMinPa, max: S235_CALIBRATION_BOUNDS.GMaxPa },
      nu_bounds: { min: S235_CALIBRATION_BOUNDS.nuMin, max: S235_CALIBRATION_BOUNDS.nuMax },
      objectiveWeightedRmsSigma: Math.sqrt(optimum.objectiveWeighted),
      objectiveUnweightedRmseMm: Math.sqrt(optimum.objectiveUnweightedM2) * 1000,
      weightingScalesMm: {
        ux: S235_DIC_WEIGHTING_SCALES.uxSigmaMm,
        uy: S235_DIC_WEIGHTING_SCALES.uySigmaMm,
        interpretation: "Paper-reported effective NLS-FEM weighting scales; not independently measured DIC sensor noise."
      },
      profileEvaluations: profileCache.size,
      KAtLowerBound,
      KAtUpperBound,
      GAtLowerBound,
      GAtUpperBound,
      profile
    },
    diagnostics: {
      robustFitSensitivity,
      sensitivity,
      trainingSpatialBands: spatialBandMetrics(trainingPredictions),
      holdoutSpatialBands: spatialBandMetrics(holdoutPredictions),
      rigidBodyResidual,
      boundaryLoadSensitivity,
      jointLoadMaterialCalibration,
      jointLoadMaterialSensitivity
    },
    trainingMetrics,
    holdoutMetrics,
    assessment: {
      status: "insufficient_evidence",
      reasons: assessmentReasons
    },
    solver: {
      method: finalSolution.solver.method,
      relativeResidual: finalSolution.solver.relativeResidual,
      relativeForceBalance: finalSolution.relativeForceBalance ?? null,
      solverDofs: finalSolution.dofAccounting.solverDofs
    },
    limitations: [
      "Hold-out observations were not used for parameter fitting, sensitivity analysis, or selection.",
      "The hold-out is spatially separated within the same specimen and DIC acquisition; it is not an independent experiment or independent specimen.",
      "The 8 mm embargo band is excluded from both fitting and final hold-out scoring.",
      "The paper-reported component weighting scales are effective calibration scales, not measured sensor-noise standard deviations.",
      "A Training-only Huber fit is reported as a robustness sensitivity; the primary result remains weighted least squares and the Huber fit is not evaluated on Hold-out or used for model selection.",
      "The source paper documents raw-DIC outliers and possible eccentric-clamping lateral displacement; a Training-fitted rigid-body residual diagnostic is reported, but it is not applied to the material fit or primary scores.",
      "The plane-stress model, thickness, traction, support mapping and K/G parameter bounds are fixed assumptions.",
      "This deterministic fit does not provide Bayesian parameter uncertainty or validate an independent stress field."
    ]
  };
}

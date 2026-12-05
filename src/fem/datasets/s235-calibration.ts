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

export const S235_CALIBRATION_BOUNDS = {
  EMinPa: 150e9,
  EMaxPa: 257.143e9,
  nuMin: 0.125,
  nuMax: 0.3636
} as const;

const REFERENCE_E_PA = 200e9;
const FIXED_THICKNESS_M = 0.00305;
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

function predict(
  observations: PreparedObservation[],
  displacement: Record<string, { ux: number; uy: number }>
): Array<{ predictedUx: number; predictedUy: number; observedUx: number; observedUy: number }> {
  return observations.map(observation => {
    let predictedUx = 0, predictedUy = 0;
    for (let i = 0; i < 8; i++) {
      const value = displacement[observation.nodeIds[i]];
      if (!value) throw new Error(`S235 solved displacement is missing node ${observation.nodeIds[i]}.`);
      predictedUx += observation.shape[i] * value.ux;
      predictedUy += observation.shape[i] * value.uy;
    }
    return { predictedUx, predictedUy, observedUx: observation.ux, observedUy: observation.uy };
  });
}

function metrics(values: ReturnType<typeof predict>) {
  if (!values.length) throw new Error("S235 metric calculation requires at least one evaluated point.");
  const uxErrors = values.map(value => value.predictedUx - value.observedUx);
  const uyErrors = values.map(value => value.predictedUy - value.observedUy);
  const component = (errors: number[], observed: number[]) => {
    const sumSquares = errors.reduce((sum, value) => sum + value * value, 0);
    const referenceNorm = Math.sqrt(observed.reduce((sum, value) => sum + value * value, 0));
    return {
      maeMm: errors.reduce((sum, value) => sum + Math.abs(value), 0) / errors.length * 1000,
      rmseMm: Math.sqrt(sumSquares / errors.length) * 1000,
      normalizedL2: referenceNorm > 0 ? Math.sqrt(sumSquares) / referenceNorm : null
    };
  };
  const ux = component(uxErrors, values.map(value => value.observedUx));
  const uy = component(uyErrors, values.map(value => value.observedUy));
  const combinedError = Math.sqrt(uxErrors.reduce((sum, value) => sum + value * value, 0)
    + uyErrors.reduce((sum, value) => sum + value * value, 0));
  const combinedReference = Math.sqrt(values.reduce((sum, value) =>
    sum + value.observedUx * value.observedUx + value.observedUy * value.observedUy, 0));
  return {
    count: values.length,
    ux, uy,
    combinedNormalizedL2: combinedReference > 0 ? combinedError / combinedReference : null
  };
}

type ProfileResult = {
  nu: number;
  E: number;
  objectiveM2: number;
  referenceScale: number;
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
    E_bounds_Pa: { min: number; max: number };
    nu_bounds: { min: number; max: number };
    objectiveRmseMm: number;
    profileEvaluations: number;
    nuAtLowerBound: boolean;
    nuAtUpperBound: boolean;
    EAtLowerBound: boolean;
    EAtUpperBound: boolean;
    profile: Array<{ nu: number; E_Pa: number; trainingRmseMm: number }>;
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

/**
 * Calibrate E and nu using only the pre-registered left training region.
 * For each nu, E is profiled analytically because the linear-elastic displacement
 * field scales as 1/E under fixed traction. The right spatial block is evaluated
 * only after the parameters have been frozen.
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
    const model = createS235Q8Model(data, {
      E: REFERENCE_E_PA, nu, thickness: FIXED_THICKNESS_M
    }, { supports: boundary.supports, edgeTractions: boundary.edgeTractions });
    const solution = solveQ8_2D(model, "plane-stress", {
      maxDof: 3000, ordering: "rcm", integrationOrder: 3, boundaryIntegrationOrder: 3
    });
    const values = predict(training.observations, solution.displacement);
    const dotPredObs = values.reduce((sum, value) =>
      sum + value.predictedUx * value.observedUx + value.predictedUy * value.observedUy, 0);
    const dotPredPred = values.reduce((sum, value) =>
      sum + value.predictedUx * value.predictedUx + value.predictedUy * value.predictedUy, 0);
    if (!(dotPredObs > 0) || !(dotPredPred > 0)) {
      throw new Error("S235 training calibration produced a non-positive displacement scale.");
    }
    const minScale = REFERENCE_E_PA / S235_CALIBRATION_BOUNDS.EMaxPa;
    const maxScale = REFERENCE_E_PA / S235_CALIBRATION_BOUNDS.EMinPa;
    const scale = Math.max(minScale, Math.min(maxScale, dotPredObs / dotPredPred));
    const sumSquares = values.reduce((sum, value) =>
      sum + (scale * value.predictedUx - value.observedUx) ** 2
        + (scale * value.predictedUy - value.observedUy) ** 2, 0);
    const result = {
      nu,
      E: REFERENCE_E_PA / scale,
      referenceScale: scale,
      objectiveM2: sumSquares / (2 * values.length)
    };
    profileCache.set(nu, result);
    return result;
  };

  const coarse = Array.from({ length: 5 }, (_, index) =>
    S235_CALIBRATION_BOUNDS.nuMin
      + (S235_CALIBRATION_BOUNDS.nuMax - S235_CALIBRATION_BOUNDS.nuMin) * index / 4
  ).map(evaluateNu);
  let bestIndex = 0;
  for (let i = 1; i < coarse.length; i++) {
    if (coarse[i].objectiveM2 < coarse[bestIndex].objectiveM2) bestIndex = i;
  }
  let left = coarse[Math.max(0, bestIndex - 1)].nu;
  let right = coarse[Math.min(coarse.length - 1, bestIndex + 1)].nu;
  if (right > left) {
    const ratio = (Math.sqrt(5) - 1) / 2;
    let c = right - ratio * (right - left);
    let d = left + ratio * (right - left);
    let fc = evaluateNu(c), fd = evaluateNu(d);
    for (let iteration = 0; iteration < 10; iteration++) {
      if (fc.objectiveM2 <= fd.objectiveM2) {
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
    value.objectiveM2 < best.objectiveM2 ? value : best
  );
  const nuAtLowerBound = Math.abs(optimum.nu - S235_CALIBRATION_BOUNDS.nuMin) < 1e-8;
  const nuAtUpperBound = Math.abs(optimum.nu - S235_CALIBRATION_BOUNDS.nuMax) < 1e-8;
  const EAtLowerBound = Math.abs(optimum.E - S235_CALIBRATION_BOUNDS.EMinPa) < 1;
  const EAtUpperBound = Math.abs(optimum.E - S235_CALIBRATION_BOUNDS.EMaxPa) < 1;
  const parameterAtBound = nuAtLowerBound || nuAtUpperBound || EAtLowerBound || EAtUpperBound;
  const profile = [...profileCache.values()]
    .sort((a, b) => a.nu - b.nu)
    .map(value => ({
      nu: value.nu,
      E_Pa: value.E,
      trainingRmseMm: Math.sqrt(value.objectiveM2) * 1000
    }));

  // Re-solve at the frozen training-only parameter estimate before touching hold-out observations.
  const finalModel = createS235Q8Model(data, {
    E: optimum.E, nu: optimum.nu, thickness: FIXED_THICKNESS_M
  }, { supports: boundary.supports, edgeTractions: boundary.edgeTractions });
  const finalSolution = solveQ8_2D(finalModel, "plane-stress", {
    maxDof: 3000, ordering: "rcm", integrationOrder: 3, boundaryIntegrationOrder: 3
  });
  const trainingMetrics = metrics(predict(training.observations, finalSolution.displacement));

  // Do not map or inspect hold-out displacement values until the training-only
  // parameters have been selected and the final Q8 solution has been frozen.
  const holdout = prepareObservations(data.nodes, data.elements, partition.holdout);
  if (!holdout.observations.length) {
    throw new Error("S235 spatial calibration has no mappable hold-out points.");
  }
  const holdoutMetrics = metrics(predict(holdout.observations, finalSolution.displacement));
  const assessmentReasons: string[] = [];
  if (parameterAtBound) {
    assessmentReasons.push("At least one calibrated material parameter reached a pre-set search bound; parameter identification is not demonstrated to be interior/stable.");
  }
  if (training.skipped > 0) {
    assessmentReasons.push(`${training.skipped} Training raw DIC points could not be mapped to the Q8 mesh and were excluded from fitting.`);
  }
  assessmentReasons.push("The hold-out is a spatial block from the same specimen and DIC acquisition, not an independent experiment or specimen.");
  assessmentReasons.push("No quantitative acceptance thresholds for prediction errors were pre-registered; the metrics are reported without a pass/fail accuracy claim.");

  return {
    method: "training-only profiled nonlinear least squares: coarse nu grid + golden-section refinement; analytical E profiling",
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
      E_bounds_Pa: { min: S235_CALIBRATION_BOUNDS.EMinPa, max: S235_CALIBRATION_BOUNDS.EMaxPa },
      nu_bounds: { min: S235_CALIBRATION_BOUNDS.nuMin, max: S235_CALIBRATION_BOUNDS.nuMax },
      objectiveRmseMm: Math.sqrt(optimum.objectiveM2) * 1000,
      profileEvaluations: profileCache.size,
      nuAtLowerBound,
      nuAtUpperBound,
      EAtLowerBound,
      EAtUpperBound,
      profile
    },
    trainingMetrics,
    holdoutMetrics,
    assessment: {
      status: parameterAtBound ? "insufficient_evidence" : "spatial_holdout_evaluated",
      reasons: assessmentReasons
    },
    solver: {
      method: finalSolution.solver.method,
      relativeResidual: finalSolution.solver.relativeResidual,
      relativeForceBalance: finalSolution.relativeForceBalance ?? null,
      solverDofs: finalSolution.dofAccounting.solverDofs
    },
    limitations: [
      "Hold-out observations were not used for parameter fitting or selection.",
      "The hold-out is spatially separated within the same specimen and DIC acquisition; it is not an independent experiment or independent specimen.",
      "The 8 mm embargo band is excluded from both fitting and final hold-out scoring.",
      "The plane-stress model, thickness, traction, support mapping and parameter bounds are fixed assumptions.",
      "This deterministic fit does not provide Bayesian parameter uncertainty or validate an independent stress field."
    ]
  };
}

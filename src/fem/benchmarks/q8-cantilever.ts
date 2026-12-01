import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import { solveQ8_2D } from "../q8-global";
import { evaluateQ8ElementStateAtPhysicalPoint } from "../q8-element";

export type Q8CantileverOptions = {
  length?: number;
  height?: number;
  thickness?: number;
  youngsModulus?: number;
  poissonRatio?: number;
  tipLoad?: number;
  shearCorrection?: number;
};

export type Q8CantileverResolution = {
  divisionsX: number;
  divisionsY: number;
};

export type Q8CantileverStudyRow = {
  divisionsX: number;
  divisionsY: number;
  nodes: number;
  elements: number;
  nodalDofs: number;
  solverDofs: number;
  tipDeflection: number;
  analyticalTimoshenkoDeflection: number;
  relativeDeflectionError: number;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  freeDofResidual: number;
  solverRelativeResidual: number;
  elapsedMs: number;
  refinementRatioFromPrevious: number | null;
  refinementRatioXFromPrevious: number | null;
  refinementRatioYFromPrevious: number | null;
  observedOrderFromPrevious: number | null;
  pointStressRelativeL2Error: number;
  integratedStressRelativeL2Error: number;
  integratedStressRelativeL2Error3x3: number;
  integratedStressRelativeL2Error5x5: number;
  integratedStressRelativeL2Error5x5Partition7x5: number;
  integratedStressRelativeL2Error5x5Partition4x2: number;
  integratedStressRelativeL2Error5x5Partition16x8: number;
  integratedStressRelativeL2Error5x5Partition32x16: number;
  integratedStressRelativeL2Error5x5PhaseShifted: number;
  integratedStressRelativeL2Error7x7: number;
  integratedStressRelativeL2Error9x9: number;
  integratedStressRelativeL2Error5x5CentralRegion: number;
  integratedStressRelativeL2Error5x5CoreRegion: number;
  integratedSigmaXXRelativeL2Error: number;
  integratedSigmaYYNormalizedL2Error: number;
  integratedTauXYRelativeL2Error: number;
  stressOverlayQuadratureRelativeDifference: number;
  stressOverlayPartitionRelativeDifference: number;
  stressOverlayPartitionDensityRelativeDifference: number;
  stressOverlayPhaseShiftRelativeDifference: number;
  stressOverlayQuadrature7x7RelativeDifference: number;
  stressOverlayQuadrature9x9RelativeDifference: number;
  stressOverlayEndStripRelativeDifference: number;
  stressOverlayCoreRegionRelativeDifference: number;
  interMeshStressRelativeL2Difference: number | null;
  stressObservedOrderFromPrevious: number | null;
  stressSampleCount: number;
  stressOverlayQuadraturePointCount: number;
  stressOverlaySensitivityQuadraturePointCount: number;
  stressOverlayPartitionSensitivityQuadraturePointCount: number;
  stressOverlayPartition4x2QuadraturePointCount: number;
  stressOverlayPartition16x8QuadraturePointCount: number;
  stressOverlayPartition32x16QuadraturePointCount: number;
  stressOverlayPhaseShiftQuadraturePointCount: number;
  stressOverlayQuadrature7x7PointCount: number;
  stressOverlayQuadrature9x9PointCount: number;
  maximumInverseMappingResidual: number;
  minimumStressSampleDeterminantJ: number;
  physicalStressSamples: Q8CantileverStressSample[];
};

export type Q8CantileverStressSample = {
  x: number;
  y: number;
  elementId: string;
  naturalCoordinates: { xi: number; eta: number };
  mappingResidual: number;
  determinantJ: number;
  stress: { sx: number; sy: number; txy: number };
  referenceStress: { sx: number; sy: number; txy: number };
};

export type Q8CantileverLogLogFit = {
  sampleCount: number;
  observedOrder: number | null;
  coefficient: number | null;
  rSquared: number | null;
  monotonicallyDecreasing: boolean;
  asymptoticCandidate: boolean;
  diagnostic: string;
};

export type Q8CantileverGciDiagnostic = {
  gridSequence: [{ divisionsX: number; divisionsY: number }, { divisionsX: number; divisionsY: number }, { divisionsX: number; divisionsY: number }];
  refinementRatio: number;
  safetyFactor: number;
  observedOrder: number | null;
  extrapolatedValue: number | null;
  fineGridGciPercent: number | null;
  mediumGridGciPercent: number | null;
  asymptoticRatio: number | null;
  asymptoticCandidate: boolean;
  diagnostic: string;
};

export type Q8CantileverStudy = {
  convergenceDiagnostics: {
    stressErrorLogLogFit: Q8CantileverLogLogFit;
    displacementErrorLogLogFit: Q8CantileverLogLogFit;
  };
  gridConvergence: {
    tipDeflection: Q8CantileverGciDiagnostic;
    interiorSigmaXX: Q8CantileverGciDiagnostic;
    interpretation: string;
  };
  assumptions: {
    reference: "Timoshenko beam approximation";
    stressReference: "Airy/Saint-Venant far-field approximation";
    shearCorrection: number;
    note: string;
  };
  rows: Q8CantileverStudyRow[];
};

function computeUniformGridGci(
  rows: Q8CantileverStudyRow[],
  valueAt: (row: Q8CantileverStudyRow) => number,
  safetyFactor = 1.25
): Q8CantileverGciDiagnostic {
  const gridSequence = [
    { divisionsX: 6, divisionsY: 2 },
    { divisionsX: 12, divisionsY: 4 },
    { divisionsX: 24, divisionsY: 8 }
  ] as const;
  const selected = gridSequence.map(grid => rows.find(row =>
    row.divisionsX === grid.divisionsX && row.divisionsY === grid.divisionsY
  ));
  const unavailable = (diagnostic: string): Q8CantileverGciDiagnostic => ({
    gridSequence: [...gridSequence], refinementRatio: 2, safetyFactor,
    observedOrder: null, extrapolatedValue: null, fineGridGciPercent: null,
    mediumGridGciPercent: null, asymptoticRatio: null, asymptoticCandidate: false, diagnostic
  });
  if (selected.some(row => row === undefined)) {
    return unavailable("GCI requires the nested 6x2, 12x4 and 24x8 mesh triplet; this study does not contain all three levels.");
  }
  const values = selected.map(row => valueAt(row!));
  if (!values.every(Number.isFinite) || values.some(value => value === 0)) {
    return unavailable("GCI is unavailable because at least one selected quantity is zero or non-finite.");
  }
  const fine = values[2], medium = values[1], coarse = values[0];
  const differenceFine = medium - fine;
  const differenceCoarse = coarse - medium;
  if (differenceFine === 0 || differenceCoarse === 0 || Math.sign(differenceFine) !== Math.sign(differenceCoarse)) {
    return unavailable("GCI is withheld because the three-grid sequence is not strictly monotone.");
  }
  const observedOrder = Math.log(Math.abs(differenceCoarse / differenceFine)) / Math.log(2);
  if (!(observedOrder > 0) || !Number.isFinite(observedOrder)) {
    return unavailable("GCI is withheld because the three-grid apparent order is not positive and finite.");
  }
  const denominator = 2 ** observedOrder - 1;
  const extrapolatedValue = fine + (fine - medium) / denominator;
  const fineGridGciPercent = safetyFactor * Math.abs((fine - medium) / fine) / denominator * 100;
  const mediumGridGciPercent = safetyFactor * Math.abs((medium - coarse) / medium) / denominator * 100;
  const asymptoticRatio = mediumGridGciPercent / (2 ** observedOrder * fineGridGciPercent);
  const asymptoticCandidate = Number.isFinite(asymptoticRatio) && Math.abs(asymptoticRatio - 1) <= 0.1;
  return {
    gridSequence: [...gridSequence], refinementRatio: 2, safetyFactor,
    observedOrder, extrapolatedValue, fineGridGciPercent, mediumGridGciPercent,
    asymptoticRatio, asymptoticCandidate,
    diagnostic: asymptoticCandidate
      ? "The three-grid GCI ratio is within 10% of the asymptotic value; this is a diagnostic candidate, not independent validation."
      : "A three-grid GCI estimate is available, but the asymptotic-range consistency check is not satisfied."
  };
}

function fitLogLogError(
  resolutions: Q8CantileverResolution[],
  errors: number[],
  options: Required<Q8CantileverOptions>
): Q8CantileverLogLogFit {
  const points = resolutions.map((resolution, index) => ({
    x: Math.log(Math.sqrt(options.length * options.height
      / (resolution.divisionsX * resolution.divisionsY))),
    y: Math.log(errors[index])
  })).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
  const monotonicallyDecreasing = errors.length >= 2
    && errors.every((value, index) => index === 0 || value <= errors[index - 1] * (1 + 1e-10));
  if (points.length < 3 || errors.some(value => !(value > 0) || !Number.isFinite(value))) {
    return {
      sampleCount: points.length, observedOrder: null, coefficient: null, rSquared: null,
      monotonicallyDecreasing, asymptoticCandidate: false,
      diagnostic: "At least three positive finite error samples are required for a log-log fit."
    };
  }
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const sxx = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  const sxy = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0);
  if (!(sxx > 0)) {
    return {
      sampleCount: points.length, observedOrder: null, coefficient: null, rSquared: null,
      monotonicallyDecreasing, asymptoticCandidate: false,
      diagnostic: "The mesh-size samples do not span a usable logarithmic range."
    };
  }
  const observedOrder = sxy / sxx;
  const intercept = meanY - observedOrder * meanX;
  const residualSquared = points.reduce((sum, point) =>
    sum + (point.y - (intercept + observedOrder * point.x)) ** 2, 0);
  const totalSquared = points.reduce((sum, point) => sum + (point.y - meanY) ** 2, 0);
  const rSquared = totalSquared > 0 ? 1 - residualSquared / totalSquared : 1;
  const coefficient = Math.exp(intercept);
  const asymptoticCandidate = monotonicallyDecreasing && observedOrder > 0 && rSquared >= 0.98;
  return {
    sampleCount: points.length,
    observedOrder: Number.isFinite(observedOrder) ? observedOrder : null,
    coefficient: Number.isFinite(coefficient) ? coefficient : null,
    rSquared: Number.isFinite(rSquared) ? rSquared : null,
    monotonicallyDecreasing,
    asymptoticCandidate,
    diagnostic: asymptoticCandidate
      ? "The log-log trend is monotone and has a high least-squares fit; this is only a candidate, not proof of an asymptotic regime or a GCI acceptance."
      : "The fit is descriptive only; monotonicity and/or fit quality do not support an asymptotic-regime candidate."
  };
}

function validateOptions(options: Required<Q8CantileverOptions>): void {
  const values = [options.length, options.height, options.thickness, options.youngsModulus,
    options.poissonRatio, options.tipLoad, options.shearCorrection];
  if (!values.every(Number.isFinite) || options.length <= 0 || options.height <= 0
    || options.thickness <= 0 || options.youngsModulus <= 0 || options.tipLoad <= 0
    || options.poissonRatio <= -1 || options.poissonRatio >= 0.5
    || options.shearCorrection <= 0 || options.shearCorrection > 1) {
    throw new Error("Q8 cantilever benchmark requires positive dimensions, E and load, -1 < nu < 0.5, and 0 < shear correction <= 1.");
  }
}

function createCantileverModel(
  divisionsX: number, divisionsY: number, options: Required<Q8CantileverOptions>
): Q8Model2D {
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 1
    || !Number.isSafeInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Q8 cantilever mesh requires positive integer X and Y divisions.");
  }
  const material = {
    id: "Q8 cantilever benchmark material",
    E: options.youngsModulus,
    nu: options.poissonRatio,
    thickness: options.thickness
  };
  const mesh = generateStructuredQ8Rectangle({
    width: options.length, height: options.height,
    divisionsX, divisionsY, materialId: material.id
  });
  const supports = mesh.nodes
    .filter(node => Math.abs(node.x) <= 1e-12 * options.length)
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const edgeTractions = Array.from({ length: divisionsY }, (_, j) => ({
    id: `q8-tip-traction-${j + 1}`,
    element: `Q8_${j * divisionsX + divisionsX}`,
    edge: 1 as const,
    tx: 0,
    ty: -options.tipLoad / (options.height * options.thickness)
  }));
  return {
    ...mesh, materials: [material], loads: [], supports,
    edgeTractions, edgePressures: [], bodyForces: []
  };
}


type RecoveredQ8Element = {
  nodes: [Node2D, Node2D, Node2D,
    Node2D, Node2D, Node2D,
    Node2D, Node2D];
  material: Q8Model2D["materials"][number];
  displacement: [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  elementId: string;
  minX: number; maxX: number; minY: number; maxY: number;
};

function buildStressRecovery(model: Q8Model2D, result: ReturnType<typeof solveQ8_2D>): RecoveredQ8Element[] {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  return model.elements.map(element => {
    const nodes = element.nodes.map(id => {
      const node = nodeById.get(id);
      if (!node) throw new Error(`Q8 stress recovery found missing node ${id}.`);
      return node;
    }) as RecoveredQ8Element["nodes"];
    const material = materialById.get(element.material);
    if (!material) throw new Error(`Q8 stress recovery found missing material ${element.material}.`);
    const displacement = element.nodes.flatMap(id => {
      const value = result.displacement[id];
      if (!value) throw new Error(`Q8 stress recovery found missing displacement for node ${id}.`);
      return [value.ux, value.uy];
    }) as RecoveredQ8Element["displacement"];
    return {
      nodes, material, displacement, elementId: element.id,
      minX: Math.min(...nodes.map(node => node.x)), maxX: Math.max(...nodes.map(node => node.x)),
      minY: Math.min(...nodes.map(node => node.y)), maxY: Math.max(...nodes.map(node => node.y))
    };
  });
}

function stressAtPhysicalPoint(elements: RecoveredQ8Element[], x: number, y: number, tolerance: number) {
  let candidateCount = 0;
  let lastMappingError: unknown;
  for (const element of elements) {
    if (x < element.minX - tolerance || x > element.maxX + tolerance
      || y < element.minY - tolerance || y > element.maxY + tolerance) continue;
    candidateCount++;
    try {
      const state = evaluateQ8ElementStateAtPhysicalPoint(
        element.nodes, element.material, element.displacement, x, y, "plane-stress"
      );
      return {
        elementId: element.elementId,
        stress: state.stress,
        naturalCoordinates: state.naturalCoordinates,
        mappingResidual: state.mappingResidual,
        determinantJ: state.determinantJ
      };
    } catch (error) {
      // A point inside an element's axis-aligned bounds may still lie outside
      // a curved element; retain the diagnostic if no candidate contains it.
      lastMappingError = error;
    }
  }
  if (candidateCount > 0) {
    const detail = lastMappingError instanceof Error ? lastMappingError.message : String(lastMappingError);
    throw new Error(`Q8 inverse mapping failed for physical stress sample (${x}, ${y}): ${detail}`);
  }
  throw new Error(`No Q8 element bounds contain physical stress sample (${x}, ${y}).`);
}

function saintVenantStress(x: number, yFromCentre: number, options: Required<Q8CantileverOptions>) {
  const { length, height, thickness, tipLoad } = options;
  return {
    sx: 12 * tipLoad * (length - x) * yFromCentre / (thickness * height ** 3),
    sy: 0,
    txy: -3 * tipLoad / (2 * thickness * height) * (1 - 4 * yFromCentre ** 2 / height ** 2)
  };
}

function tensorNormSquared(stress: { sx: number; sy: number; txy: number }): number {
  return stress.sx ** 2 + stress.sy ** 2 + 2 * stress.txy ** 2;
}

type StressFieldSample = { sx: number; sy: number; txy: number; weight: number };
type CantileverStressMetrics = {
  pointStressRelativeL2Error: number;
  integratedStressRelativeL2Error: number;
  integratedStressRelativeL2Error3x3: number;
  integratedStressRelativeL2Error5x5: number;
  integratedStressRelativeL2Error5x5Partition7x5: number;
  integratedStressRelativeL2Error5x5Partition4x2: number;
  integratedStressRelativeL2Error5x5Partition16x8: number;
  integratedStressRelativeL2Error5x5Partition32x16: number;
  integratedStressRelativeL2Error5x5PhaseShifted: number;
  integratedStressRelativeL2Error7x7: number;
  integratedStressRelativeL2Error9x9: number;
  integratedStressRelativeL2Error5x5CentralRegion: number;
  integratedStressRelativeL2Error5x5CoreRegion: number;
  integratedSigmaXXRelativeL2Error: number;
  integratedSigmaYYNormalizedL2Error: number;
  integratedTauXYRelativeL2Error: number;
  stressOverlayQuadratureRelativeDifference: number;
  stressOverlayPartitionRelativeDifference: number;
  stressOverlayPartitionDensityRelativeDifference: number;
  stressOverlayPhaseShiftRelativeDifference: number;
  stressOverlayQuadrature7x7RelativeDifference: number;
  stressOverlayQuadrature9x9RelativeDifference: number;
  stressOverlayEndStripRelativeDifference: number;
  stressOverlayCoreRegionRelativeDifference: number;
  samples: StressFieldSample[];
  stressSampleCount: number;
  stressOverlaySensitivityQuadraturePointCount: number;
  stressOverlayPartitionSensitivityQuadraturePointCount: number;
  stressOverlayPartition4x2QuadraturePointCount: number;
  stressOverlayPartition16x8QuadraturePointCount: number;
  stressOverlayPartition32x16QuadraturePointCount: number;
  stressOverlayPhaseShiftQuadraturePointCount: number;
  stressOverlayQuadrature7x7PointCount: number;
  stressOverlayQuadrature9x9PointCount: number;
  maximumInverseMappingResidual: number;
  minimumStressSampleDeterminantJ: number;
  physicalStressSamples: Q8CantileverStressSample[];
};

function evaluateCantileverStressMetrics(
  model: Q8Model2D,
  result: ReturnType<typeof solveQ8_2D>,
  options: Required<Q8CantileverOptions>
): CantileverStressMetrics {
  const recovery = buildStressRecovery(model, result);
  const tolerance = Math.max(options.length, options.height) * 1e-9;
  const pointXs = [0.23, 0.47, 0.73];
  const pointYs = [-0.37, -0.13, 0.13, 0.37];
  let pointErrorSquared = 0, pointReferenceSquared = 0;
  let stressSampleCount = 0;
  let maximumInverseMappingResidual = 0;
  let minimumStressSampleDeterminantJ = Number.POSITIVE_INFINITY;
  const physicalStressSamples: Q8CantileverStressSample[] = [];
  for (const xRatio of pointXs) for (const yRatio of pointYs) {
    const x = xRatio * options.length;
    const y = options.height / 2 + yRatio * options.height;
    const actual = stressAtPhysicalPoint(recovery, x, y, tolerance);
    const reference = saintVenantStress(x, yRatio * options.height, options);
    pointErrorSquared += (actual.stress.sx - reference.sx) ** 2
      + (actual.stress.sy - reference.sy) ** 2 + 2 * (actual.stress.txy - reference.txy) ** 2;
    maximumInverseMappingResidual = Math.max(maximumInverseMappingResidual, actual.mappingResidual);
    minimumStressSampleDeterminantJ = Math.min(minimumStressSampleDeterminantJ, actual.determinantJ);
    physicalStressSamples.push({
      x, y, elementId: actual.elementId, naturalCoordinates: actual.naturalCoordinates,
      mappingResidual: actual.mappingResidual, determinantJ: actual.determinantJ,
      stress: actual.stress, referenceStress: reference
    });
    pointReferenceSquared += tensorNormSquared(reference);
    stressSampleCount++;
  }

  // Fixed physical overlay; 3x3 and 5x5 rules are both evaluated to expose
  // quadrature sensitivity. The 5x5 result is primary, not claimed exact.
  const xMin = 0.2 * options.length, xMax = 0.8 * options.length;
  const yMin = -0.4 * options.height, yMax = 0.4 * options.height;
  const cellsX = 8, cellsY = 4;

  const integrateOverlay = (
    order: 3 | 5 | 7 | 9,
    overlayCellsX = cellsX,
    overlayCellsY = cellsY,
    regionXMin = xMin,
    regionXMax = xMax,
    regionYMin = yMin,
    regionYMax = yMax,
    phaseX = 0,
    phaseY = 0
  ) => {
    if (!Number.isSafeInteger(overlayCellsX) || overlayCellsX < 1
      || !Number.isSafeInteger(overlayCellsY) || overlayCellsY < 1) {
      throw new Error("Q8 stress overlay requires positive integer partition counts.");
    }
    if (![regionXMin, regionXMax, regionYMin, regionYMax, phaseX, phaseY].every(Number.isFinite)
      || !(regionXMax > regionXMin) || !(regionYMax > regionYMin)
      || phaseX < 0 || phaseX >= 1 || phaseY < 0 || phaseY >= 1) {
      throw new Error("Q8 stress overlay requires finite increasing bounds and phases in [0,1).");
    }
    const buildEdges = (minimum: number, maximum: number, divisions: number, phase: number) => {
      const width = (maximum - minimum) / divisions;
      const edges = [minimum, maximum];
      for (let index = 0; index < divisions; index++) {
        const edge = minimum + (index + phase) * width;
        if (edge > minimum && edge < maximum) edges.push(edge);
      }
      return edges.sort((a, b) => a - b);
    };
    const xEdges = buildEdges(regionXMin, regionXMax, overlayCellsX, phaseX);
    const yEdges = buildEdges(regionYMin, regionYMax, overlayCellsY, phaseY);
    const rules: Record<3 | 5 | 7 | 9, { x: number[]; w: number[] }> = {
      3: { x: [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)], w: [5 / 9, 8 / 9, 5 / 9] },
      5: {
        x: [-Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3, -Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3, 0,
          Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3, Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3],
        w: [(322 - 13 * Math.sqrt(70)) / 900, (322 + 13 * Math.sqrt(70)) / 900, 128 / 225,
          (322 + 13 * Math.sqrt(70)) / 900, (322 - 13 * Math.sqrt(70)) / 900]
      },
      7: {
        x: [-0.9491079123427585, -0.7415311855993945, -0.4058451513773972, 0, 0.4058451513773972, 0.7415311855993945, 0.9491079123427585],
        w: [0.1294849661688697, 0.2797053914892766, 0.3818300505051189, 0.4179591836734694, 0.3818300505051189, 0.2797053914892766, 0.1294849661688697]
      },
      9: {
        x: [-0.9681602395076261, -0.8360311073266358, -0.6133714327005904, -0.3242534234038089, 0, 0.3242534234038089, 0.6133714327005904, 0.8360311073266358, 0.9681602395076261],
        w: [0.0812743883615744, 0.1806481606948574, 0.2606106964029354, 0.3123470770400029, 0.3302393550012598, 0.3123470770400029, 0.2606106964029354, 0.1806481606948574, 0.0812743883615744]
      }
    };
    const { x: coordinates, w: weights } = rules[order];
    const samples: StressFieldSample[] = [];
    let errorSquared = 0, referenceSquared = 0;
    let sxErrorSquared = 0, sxReferenceSquared = 0;
    let syErrorSquared = 0, txyErrorSquared = 0, txyReferenceSquared = 0;
    let maxResidual = 0, minDeterminant = Number.POSITIVE_INFINITY;
    for (let ix = 0; ix < xEdges.length - 1; ix++) for (let iy = 0; iy < yEdges.length - 1; iy++) {
      const cellMinX = xEdges[ix], cellMaxX = xEdges[ix + 1];
      const cellMinY = yEdges[iy], cellMaxY = yEdges[iy + 1];
      const overlayDx = cellMaxX - cellMinX, overlayDy = cellMaxY - cellMinY;
      const centreX = 0.5 * (cellMinX + cellMaxX);
      const centreY = 0.5 * (cellMinY + cellMaxY);
      for (let gx = 0; gx < coordinates.length; gx++) for (let gy = 0; gy < coordinates.length; gy++) {
        const x = centreX + 0.5 * overlayDx * coordinates[gx];
        const yFromCentre = centreY + 0.5 * overlayDy * coordinates[gy];
        const actual = stressAtPhysicalPoint(recovery, x, options.height / 2 + yFromCentre, tolerance);
        const reference = saintVenantStress(x, yFromCentre, options);
        const weight = overlayDx * overlayDy / 4 * weights[gx] * weights[gy];
        errorSquared += weight * ((actual.stress.sx - reference.sx) ** 2
          + (actual.stress.sy - reference.sy) ** 2 + 2 * (actual.stress.txy - reference.txy) ** 2);
        referenceSquared += weight * tensorNormSquared(reference);
        sxErrorSquared += weight * (actual.stress.sx - reference.sx) ** 2;
        sxReferenceSquared += weight * reference.sx ** 2;
        syErrorSquared += weight * actual.stress.sy ** 2;
        txyErrorSquared += weight * (actual.stress.txy - reference.txy) ** 2;
        txyReferenceSquared += weight * reference.txy ** 2;
        maxResidual = Math.max(maxResidual, actual.mappingResidual);
        minDeterminant = Math.min(minDeterminant, actual.determinantJ);
        samples.push({ ...actual.stress, weight });
      }
    }
    if (!(referenceSquared > 0) || !(sxReferenceSquared > 0) || !(txyReferenceSquared > 0)) {
      throw new Error("Q8 cantilever stress reference has zero norm in the selected interior region.");
    }
    return {
      relativeError: Math.sqrt(errorSquared / referenceSquared),
      sxRelativeError: Math.sqrt(sxErrorSquared / sxReferenceSquared),
      syNormalizedError: Math.sqrt(syErrorSquared / referenceSquared),
      txyRelativeError: Math.sqrt(txyErrorSquared / txyReferenceSquared),
      samples, maxResidual, minDeterminant
    };
  };

  const coarseQuadrature = integrateOverlay(3);
  const primaryQuadrature = integrateOverlay(5);
  const quadrature7x7 = integrateOverlay(7);
  const quadrature9x9 = integrateOverlay(9);
  const partition4x2 = integrateOverlay(5, 4, 2);
  const partitionSensitivityQuadrature = integrateOverlay(5, 7, 5);
  const partition16x8 = integrateOverlay(5, 16, 8);
  const partition32x16 = integrateOverlay(5, 32, 16);
  const phaseShiftedQuadrature = integrateOverlay(5, 8, 4, xMin, xMax, yMin, yMax, 0.5, 0.5);
  const endStripSensitivityQuadrature = integrateOverlay(
    5, 8, 4, 0.25 * options.length, 0.75 * options.length, yMin, yMax
  );
  const coreRegionSensitivityQuadrature = integrateOverlay(
    5, 8, 4, 0.3 * options.length, 0.7 * options.length, yMin, yMax
  );
  if (!(pointReferenceSquared > 0)) throw new Error("Q8 cantilever point stress reference has zero norm.");
  maximumInverseMappingResidual = Math.max(maximumInverseMappingResidual,
    primaryQuadrature.maxResidual, quadrature7x7.maxResidual, quadrature9x9.maxResidual,
    partition4x2.maxResidual, partitionSensitivityQuadrature.maxResidual,
    partition16x8.maxResidual, partition32x16.maxResidual, phaseShiftedQuadrature.maxResidual,
    endStripSensitivityQuadrature.maxResidual, coreRegionSensitivityQuadrature.maxResidual);
  minimumStressSampleDeterminantJ = Math.min(minimumStressSampleDeterminantJ,
    primaryQuadrature.minDeterminant, quadrature7x7.minDeterminant, quadrature9x9.minDeterminant,
    partition4x2.minDeterminant, partitionSensitivityQuadrature.minDeterminant,
    partition16x8.minDeterminant, partition32x16.minDeterminant, phaseShiftedQuadrature.minDeterminant,
    endStripSensitivityQuadrature.minDeterminant, coreRegionSensitivityQuadrature.minDeterminant);
  return {
    pointStressRelativeL2Error: Math.sqrt(pointErrorSquared / pointReferenceSquared),
    integratedStressRelativeL2Error: primaryQuadrature.relativeError,
    integratedStressRelativeL2Error3x3: coarseQuadrature.relativeError,
    integratedStressRelativeL2Error5x5: primaryQuadrature.relativeError,
    integratedStressRelativeL2Error5x5Partition7x5: partitionSensitivityQuadrature.relativeError,
    integratedStressRelativeL2Error5x5Partition4x2: partition4x2.relativeError,
    integratedStressRelativeL2Error5x5Partition16x8: partition16x8.relativeError,
    integratedStressRelativeL2Error5x5Partition32x16: partition32x16.relativeError,
    integratedStressRelativeL2Error5x5PhaseShifted: phaseShiftedQuadrature.relativeError,
    integratedStressRelativeL2Error7x7: quadrature7x7.relativeError,
    integratedStressRelativeL2Error9x9: quadrature9x9.relativeError,
    integratedStressRelativeL2Error5x5CentralRegion: endStripSensitivityQuadrature.relativeError,
    integratedStressRelativeL2Error5x5CoreRegion: coreRegionSensitivityQuadrature.relativeError,
    integratedSigmaXXRelativeL2Error: primaryQuadrature.sxRelativeError,
    integratedSigmaYYNormalizedL2Error: primaryQuadrature.syNormalizedError,
    integratedTauXYRelativeL2Error: primaryQuadrature.txyRelativeError,
    stressOverlayQuadratureRelativeDifference: Math.abs(
      primaryQuadrature.relativeError - coarseQuadrature.relativeError
    ) / Math.max(primaryQuadrature.relativeError, 1e-14),
    stressOverlayPartitionRelativeDifference: Math.abs(
      primaryQuadrature.relativeError - partitionSensitivityQuadrature.relativeError
    ) / Math.max(primaryQuadrature.relativeError, 1e-14),
    stressOverlayPartitionDensityRelativeDifference: Math.abs(
      partition4x2.relativeError - partition32x16.relativeError
    ) / Math.max(partition32x16.relativeError, 1e-14),
    stressOverlayPhaseShiftRelativeDifference: Math.abs(
      primaryQuadrature.relativeError - phaseShiftedQuadrature.relativeError
    ) / Math.max(primaryQuadrature.relativeError, 1e-14),
    stressOverlayQuadrature7x7RelativeDifference: Math.abs(
      primaryQuadrature.relativeError - quadrature7x7.relativeError
    ) / Math.max(quadrature7x7.relativeError, 1e-14),
    stressOverlayQuadrature9x9RelativeDifference: Math.abs(
      primaryQuadrature.relativeError - quadrature9x9.relativeError
    ) / Math.max(quadrature9x9.relativeError, 1e-14),
    stressOverlayEndStripRelativeDifference: Math.abs(
      primaryQuadrature.relativeError - endStripSensitivityQuadrature.relativeError
    ) / Math.max(primaryQuadrature.relativeError, 1e-14),
    stressOverlayCoreRegionRelativeDifference: Math.abs(
      primaryQuadrature.relativeError - coreRegionSensitivityQuadrature.relativeError
    ) / Math.max(primaryQuadrature.relativeError, 1e-14),
    samples: primaryQuadrature.samples,
    stressSampleCount,
    stressOverlaySensitivityQuadraturePointCount: coarseQuadrature.samples.length,
    stressOverlayPartitionSensitivityQuadraturePointCount: partitionSensitivityQuadrature.samples.length,
    stressOverlayPartition4x2QuadraturePointCount: partition4x2.samples.length,
    stressOverlayPartition16x8QuadraturePointCount: partition16x8.samples.length,
    stressOverlayPartition32x16QuadraturePointCount: partition32x16.samples.length,
    stressOverlayPhaseShiftQuadraturePointCount: phaseShiftedQuadrature.samples.length,
    stressOverlayQuadrature7x7PointCount: quadrature7x7.samples.length,
    stressOverlayQuadrature9x9PointCount: quadrature9x9.samples.length,
    maximumInverseMappingResidual,
    minimumStressSampleDeterminantJ,
    physicalStressSamples
  };
}

function interMeshStressDifference(previous: StressFieldSample[], current: StressFieldSample[]): number {
  if (previous.length !== current.length || current.length === 0) {
    throw new Error("Q8 cantilever inter-mesh stress fields must share the same physical quadrature overlay.");
  }
  let differenceSquared = 0, currentSquared = 0;
  for (let i = 0; i < current.length; i++) {
    const a = previous[i], b = current[i];
    differenceSquared += b.weight * ((a.sx - b.sx) ** 2 + (a.sy - b.sy) ** 2 + 2 * (a.txy - b.txy) ** 2);
    currentSquared += b.weight * tensorNormSquared(b);
  }
  if (!(currentSquared > 0)) throw new Error("Q8 cantilever fine-mesh stress field has zero norm.");
  return Math.sqrt(differenceSquared / currentSquared);
}

/**
 * Q8 diagnostic cantilever study. The reference is the 1D Timoshenko beam
 * approximation; it is not an exact 2D elasticity solution or design validation.
 */
export function runQ8CantileverStudy(
  resolutions: Q8CantileverResolution[] = [
    { divisionsX: 6, divisionsY: 2 },
    { divisionsX: 9, divisionsY: 3 },
    { divisionsX: 12, divisionsY: 4 },
    { divisionsX: 18, divisionsY: 6 },
    { divisionsX: 24, divisionsY: 8 },
    { divisionsX: 36, divisionsY: 12 }
  ],
  suppliedOptions: Q8CantileverOptions = {}
): Q8CantileverStudy {
  if (resolutions.length < 2) throw new Error("Q8 cantilever study requires at least two mesh resolutions.");
  for (const resolution of resolutions) {
    if (!Number.isSafeInteger(resolution.divisionsX) || resolution.divisionsX < 1
      || !Number.isSafeInteger(resolution.divisionsY) || resolution.divisionsY < 1) {
      throw new Error("Q8 cantilever mesh requires positive integer X and Y divisions.");
    }
  }
  for (let index = 1; index < resolutions.length; index += 1) {
    const previous = resolutions[index - 1];
    const current = resolutions[index];
    if (current.divisionsX < previous.divisionsX || current.divisionsY < previous.divisionsY
      || (current.divisionsX === previous.divisionsX && current.divisionsY === previous.divisionsY)) {
      throw new Error("Q8 cantilever resolutions must be ordered from coarse to fine without reducing either axis.");
    }
  }
  const options: Required<Q8CantileverOptions> = {
    length: suppliedOptions.length ?? 4,
    height: suppliedOptions.height ?? 0.2,
    thickness: suppliedOptions.thickness ?? 0.1,
    youngsModulus: suppliedOptions.youngsModulus ?? 200e9,
    poissonRatio: suppliedOptions.poissonRatio ?? 0.3,
    tipLoad: suppliedOptions.tipLoad ?? 1_000,
    shearCorrection: suppliedOptions.shearCorrection ?? 5 / 6
  };
  validateOptions(options);

  const area = options.height * options.thickness;
  const secondMoment = options.thickness * options.height ** 3 / 12;
  const shearModulus = options.youngsModulus / (2 * (1 + options.poissonRatio));
  const analyticalDeflection = options.tipLoad * options.length ** 3
    / (3 * options.youngsModulus * secondMoment)
    + options.tipLoad * options.length / (options.shearCorrection * shearModulus * area);
  if (!Number.isFinite(analyticalDeflection) || analyticalDeflection <= 0) {
    throw new Error("Q8 cantilever analytical reference is outside the finite numeric range.");
  }

  const rawRows = resolutions.map(resolution => {
    const model = createCantileverModel(resolution.divisionsX, resolution.divisionsY, options);
    const centerTip = model.nodes.find(node =>
      Math.abs(node.x - options.length) <= 1e-12 * options.length
      && Math.abs(node.y - options.height / 2) <= 1e-12 * options.height
    );
    if (!centerTip) throw new Error("Q8 cantilever mesh does not contain the centreline tip node.");
    const started = performance.now();
    const result = solveQ8_2D(model, "plane-stress", { maxDof: 4000 });
    const elapsedMs = performance.now() - started;
    const tipDeflection = Math.abs(result.displacement[centerTip.id].uy);
    const relativeDeflectionError = Math.abs(tipDeflection - analyticalDeflection) / analyticalDeflection;
    const stressMetrics = evaluateCantileverStressMetrics(model, result, options);
    return {
      divisionsX: resolution.divisionsX,
      divisionsY: resolution.divisionsY,
      nodes: model.nodes.length,
      elements: model.elements.length,
      nodalDofs: result.dofAccounting.nodalDofs,
      solverDofs: result.dofAccounting.solverDofs,
      tipDeflection,
      analyticalTimoshenkoDeflection: analyticalDeflection,
      relativeDeflectionError,
      forceBalanceRelative: result.forceBalance.resultant / options.tipLoad,
      momentBalanceRelative: Math.abs(result.momentBalance.residual) / (options.tipLoad * options.length),
      freeDofResidual: result.freeDofResidual,
      solverRelativeResidual: result.solver.relativeResidual,
      elapsedMs,
      ...stressMetrics
    };
  });

  const rows: Q8CantileverStudyRow[] = rawRows.map((row, index) => {
    if (index === 0) {
      const { samples, ...publicRow } = row;
      return { ...publicRow, refinementRatioFromPrevious: null, refinementRatioXFromPrevious: null, refinementRatioYFromPrevious: null, observedOrderFromPrevious: null, interMeshStressRelativeL2Difference: null, stressObservedOrderFromPrevious: null, stressOverlayQuadraturePointCount: samples.length, stressOverlaySensitivityQuadraturePointCount: row.stressOverlaySensitivityQuadraturePointCount };
    }
    const previous = rawRows[index - 1];
    const refinementRatioX = row.divisionsX / previous.divisionsX;
    const refinementRatioY = row.divisionsY / previous.divisionsY;
    const refinementRatio = Math.sqrt(refinementRatioX * refinementRatioY);
    // A scalar observed order is meaningful only when both mesh axes are refined proportionally.
    const proportionalRefinement = Math.abs(Math.log(refinementRatioX / refinementRatioY)) <= 1e-8;
    const observedOrder = proportionalRefinement && previous.relativeDeflectionError > 0 && row.relativeDeflectionError > 0
      ? Math.log(previous.relativeDeflectionError / row.relativeDeflectionError) / Math.log(refinementRatio)
      : null;
    const stressObservedOrder = proportionalRefinement && previous.integratedStressRelativeL2Error > 0 && row.integratedStressRelativeL2Error > 0
      ? Math.log(previous.integratedStressRelativeL2Error / row.integratedStressRelativeL2Error) / Math.log(refinementRatio)
      : null;
    const stressDifference = interMeshStressDifference(previous.samples, row.samples);
    const { samples, ...publicRow } = row;
    return {
      ...publicRow,
      refinementRatioFromPrevious: refinementRatio,
      refinementRatioXFromPrevious: refinementRatioX,
      refinementRatioYFromPrevious: refinementRatioY,
      observedOrderFromPrevious: observedOrder !== null && Number.isFinite(observedOrder) ? observedOrder : null,
      interMeshStressRelativeL2Difference: stressDifference,
      stressObservedOrderFromPrevious: stressObservedOrder !== null && Number.isFinite(stressObservedOrder) ? stressObservedOrder : null,
      stressOverlayQuadraturePointCount: samples.length,
      stressOverlaySensitivityQuadraturePointCount: row.stressOverlaySensitivityQuadraturePointCount
    };
  });

  return {
    convergenceDiagnostics: {
      stressErrorLogLogFit: fitLogLogError(
        resolutions, rows.map(row => row.integratedStressRelativeL2Error), options
      ),
      displacementErrorLogLogFit: fitLogLogError(
        resolutions, rows.map(row => row.relativeDeflectionError), options
      )
    },
    gridConvergence: {
      tipDeflection: computeUniformGridGci(rows, row => row.tipDeflection),
      interiorSigmaXX: computeUniformGridGci(rows, row => {
        const sample = row.physicalStressSamples.find(point =>
          Math.abs(point.x - 0.47 * options.length) <= options.length * 1e-10
          && Math.abs(point.y - (options.height / 2 + 0.13 * options.height)) <= options.height * 1e-10
        );
        return sample?.stress.sx ?? Number.NaN;
      }),
      interpretation: "GCI is computed only on the geometrically similar 6x2, 12x4, 24x8 triplet with constant refinement ratio 2. It applies to the numerical QoI, not to the approximate Timoshenko/Airy reference error. Values are withheld when monotone three-grid convergence or a positive apparent order is absent. The asymptotic ratio is reported as a diagnostic, not a pass certificate."
    },
    assumptions: {
      reference: "Timoshenko beam approximation",
      stressReference: "Airy/Saint-Venant far-field approximation",
      shearCorrection: options.shearCorrection,
      note: "A uniform traction resultant on the end face is compared with a 1D Timoshenko point-load estimate. Stress is additionally compared with the Airy/Saint-Venant far-field approximation sigma_xx=12P(L-x)y/(tH^3), sigma_yy=0, tau_xy=-3P(1-4y^2/H^2)/(2tH), where y is measured from the section centre. Stress metrics use 12 fixed interior physical points and a mesh-independent 8x4-cell, 5x5-Gauss primary overlay on x/L=0.2..0.8 and |y|/H<=0.4. Sensitivity diagnostics vary Gauss order (3x3, 5x5, 7x7, 9x9), partition density (4x2, 7x5, 8x4, 16x8, 32x16), half-cell phase shift, and longitudinal regions (x/L=0.25..0.75 and 0.30..0.70). Clamp and load-end boundary layers are excluded. The Airy field is a semi-analytical far-field reference, not an exact solution of the complete clamped 2D boundary-value problem. Inter-mesh differences compare both meshes at identical physical quadrature points. Six-level log-log fits and pairwise observed orders are descriptive diagnostics only; no asymptotic convergence, GCI, or design-validation claim is made."
    },
    rows
  };
}

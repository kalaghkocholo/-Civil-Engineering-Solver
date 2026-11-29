import type { PlaneStressQ4Model } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { solveQ4Adaptive } from "../q4-adaptive-solve";
import type { Q4CriticalZone } from "../q4-adaptive-refinement";
import { inglIsSigmaYAlongMajorAxis, generateQ4PlateWithEllipticalHole, type Q4InglisOptions } from "./q4-inglis-ellipse";

export type Q4InglisAdaptiveComparisonOptions = Q4InglisOptions & {
  maxCycles?: number;
  maxDegreesOfFreedom?: number;
  markingFraction?: number;
  criticalZoneMultiplier?: number;
  criticalZoneRadiusFactor?: number;
};

export type Q4InglisAdaptiveRow = {
  strategy: "global-dorfler" | "critical-zone-weighted";
  nodes: number;
  elements: number;
  dofs: number;
  cyclesCompleted: number;
  stopReason: string;
  relativeResidual: number;
  forceBalanceRelative: number;
  iterations: number;
  rmsNormalizedError: number;
  maximumNormalizedError: number;
  samples: {
    targetX: number;
    targetY: 0;
    gaussX: number;
    gaussY: number;
    samplingDistance: number;
    finiteElementSigmaY: number;
    analyticalSigmaY: number;
    normalizedAbsoluteError: number;
  }[];
  criticalZoneElementCount: number;
};

export type Q4InglisAdaptiveComparison = {
  definition: {
    semiMajorAxis: number;
    semiMinorAxis: number;
    halfWidth: number;
    sampleOffsets: number[];
    maxCycles: number;
    markingFraction: number;
    criticalZones: Q4CriticalZone[];
    solver: "sparse-IC0-PCG";
  };
  rows: [Q4InglisAdaptiveRow, Q4InglisAdaptiveRow];
  interpretation: string[];
};

function evaluateFixedMajorAxisTargets(
  model: PlaneStressQ4Model,
  solve: ReturnType<typeof solveQ4Adaptive>["solve"],
  definition: ReturnType<typeof generateQ4PlateWithEllipticalHole>["definition"]
): Pick<Q4InglisAdaptiveRow, "samples" | "rmsNormalizedError" | "maximumNormalizedError"> {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const gaussPoints: { x: number; y: number; sigmaY: number }[] = [];
  for (const element of model.elements) {
    const corners = element.nodes.map(id => nodeById.get(id));
    if (corners.length !== 4 || corners.some(node => !node)) {
      throw new Error("Adaptive Inglis QoI evaluation found an invalid Q4 element.");
    }
    for (const point of solve.elements[element.id].integrationPoints) {
      const shape = q4ShapeFunctions(point.xi, point.eta);
      gaussPoints.push({
        x: shape.reduce((sum, value, index) => sum + value * corners[index]!.x, 0),
        y: shape.reduce((sum, value, index) => sum + value * corners[index]!.y, 0),
        sigmaY: point.stress.sy
      });
    }
  }
  if (gaussPoints.length === 0) throw new Error("Adaptive Inglis QoI evaluation has no Gauss points.");
  const samples = definition.sampleOffsets.map(offset => {
    const targetX = definition.semiMajorAxis + offset;
    let nearest = gaussPoints[0];
    let distance = Number.POSITIVE_INFINITY;
    for (const point of gaussPoints) {
      const candidateDistance = Math.hypot(point.x - targetX, point.y);
      if (candidateDistance < distance) {
        nearest = point;
        distance = candidateDistance;
      }
    }
    const analyticalSigmaY = inglIsSigmaYAlongMajorAxis(
      targetX, definition.semiMajorAxis, definition.semiMinorAxis, definition.farFieldStress
    );
    return {
      targetX, targetY: 0 as const, gaussX: nearest.x, gaussY: nearest.y,
      samplingDistance: distance, finiteElementSigmaY: nearest.sigmaY, analyticalSigmaY,
      normalizedAbsoluteError: Math.abs(nearest.sigmaY - analyticalSigmaY) / definition.farFieldStress
    };
  });
  const errors = samples.map(sample => sample.normalizedAbsoluteError);
  return {
    samples,
    rmsNormalizedError: Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0) / errors.length),
    maximumNormalizedError: Math.max(...errors)
  };
}

/**
 * Paired multi-cycle adaptive study for the Inglis ellipse. Both strategies
 * start from the exact same generated mesh and use the same physical QoI
 * coordinates and infinite-plate analytical reference.
 */
export function runQ4InglisAdaptiveComparison(
  options: Q4InglisAdaptiveComparisonOptions = {}
): Q4InglisAdaptiveComparison {
  const { model: baseModel, definition } = generateQ4PlateWithEllipticalHole(options);
  const maxCycles = options.maxCycles ?? 2;
  const markingFraction = options.markingFraction ?? 0.5;
  const radius = options.criticalZoneRadiusFactor ?? 0.75;
  const multiplier = options.criticalZoneMultiplier ?? 3;
  if (!Number.isSafeInteger(maxCycles) || maxCycles < 1 || maxCycles > 5) {
    throw new Error("Adaptive Inglis comparison maxCycles must be an integer from 1 to 5.");
  }
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(multiplier) || multiplier < 1) {
    throw new Error("Adaptive Inglis critical-zone radius factor must be positive and multiplier >= 1.");
  }
  const criticalZones: Q4CriticalZone[] = [
    { center: { x: definition.semiMajorAxis, y: 0 }, innerRadius: 0,
      outerRadius: radius * definition.semiMinorAxis, multiplier },
    { center: { x: -definition.semiMajorAxis, y: 0 }, innerRadius: 0,
      outerRadius: radius * definition.semiMinorAxis, multiplier }
  ];
  const common = {
    maxCycles,
    markingFraction,
    maxDegreesOfFreedom: options.maxDegreesOfFreedom ?? 8000,
    solverBackend: "sparse" as const,
    sparseSolverOptions: { tolerance: 1e-9, preconditioner: "ichol0" as const }
  };
  const global = solveQ4Adaptive(baseModel, common);
  const weighted = solveQ4Adaptive(baseModel, { ...common, criticalZones });
  const toRow = (
    strategy: Q4InglisAdaptiveRow["strategy"],
    result: ReturnType<typeof solveQ4Adaptive>
  ): Q4InglisAdaptiveRow => {
    const qoi = evaluateFixedMajorAxisTargets(result.model, result.solve, definition);
    return {
      strategy, nodes: result.model.nodes.length, elements: result.model.elements.length,
      dofs: 2 * result.model.nodes.length, cyclesCompleted: result.cyclesCompleted,
      stopReason: result.stopReason, relativeResidual: result.solve.solver?.relativeResidual ?? Number.NaN,
      forceBalanceRelative: result.solve.forceBalance.resultant
        / (2 * definition.halfWidth * definition.thickness * definition.farFieldStress),
      iterations: result.solve.solver?.iterations ?? 0,
      ...qoi,
      criticalZoneElementCount: result.errorEstimate.elements.filter(element => {
        const elementModel = result.model.elements.find(candidate => candidate.id === element.elementId);
        if (!elementModel) return false;
        const points = elementModel.nodes.map(id => result.model.nodes.find(node => node.id === id)!);
        const cx = points.reduce((sum, node) => sum + node.x, 0) / 4;
        const cy = points.reduce((sum, node) => sum + node.y, 0) / 4;
        return criticalZones.some(zone => Math.hypot(cx - zone.center.x, cy - zone.center.y) <= zone.outerRadius);
      }).length
    };
  };
  const rows: [Q4InglisAdaptiveRow, Q4InglisAdaptiveRow] = [
    toRow("global-dorfler", global),
    toRow("critical-zone-weighted", weighted)
  ];
  return {
    definition: {
      semiMajorAxis: definition.semiMajorAxis, semiMinorAxis: definition.semiMinorAxis,
      halfWidth: definition.halfWidth, sampleOffsets: [...definition.sampleOffsets],
      maxCycles, markingFraction, criticalZones, solver: "sparse-IC0-PCG"
    },
    rows,
    interpretation: [
      "Both strategies start from the same mesh and compare sigma_yy at identical fixed physical major-axis targets against the Oore & Oore infinite-plate analytical field.",
      "The finite square boundary, straight-sided Q4 ellipse approximation and nearest-Gauss-point sampling remain sources of discrepancy; each sample reports its actual sampling distance.",
      "The circular critical zones centered at the two ellipse tips are spatial-priority heuristics, not goal-oriented error estimators.",
      "Report actual DOFs, force balance and PCG residual; discrete refinement may produce different DOF counts, so this is not an equal-budget or equal-runtime comparison.",
      "The SPR plus interior traction-jump estimator is heuristic and excludes material interfaces; no certified error bound or universal strategy superiority is implied."
    ]
  };
}

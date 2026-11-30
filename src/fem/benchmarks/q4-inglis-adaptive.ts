import type { PlaneStressQ4Model, Node2D } from "../../domain/model";
import { evaluateQ4ElementStateAtNaturalPoint, q4ShapeFunctionDerivatives, q4ShapeFunctions } from "../q4-element";
import { solveQ4Adaptive } from "../q4-adaptive-solve";
import type { Q4CriticalZone } from "../q4-adaptive-refinement";
import { inglIsSigmaYAlongMajorAxis, generateQ4PlateWithEllipticalHole, type Q4InglisOptions } from "./q4-inglis-ellipse";

export type Q4InglisAdaptiveComparisonOptions = Q4InglisOptions & {
  maxCycles?: number;
  maxDegreesOfFreedom?: number;
  markingFraction?: number;
  criticalZoneMultiplier?: number;
  criticalZoneRadiusFactor?: number;
  /** One-sided secant interval used to assess the near-apex sigma_yy gradient; defaults to 0.02a. */
  nearApexOffset?: number;
};

export type Q4InglisAdaptiveRow = {
  strategy: "global-dorfler" | "critical-zone-weighted";
  nodes: number;
  elements: number;
  /** Final free reduced-system dimension actually solved. */
  dofs: number;
  nodalDofs: number;
  independentDofs: number;
  mpcDependentDofs: number;
  dirichletConstrainedDofs: number;
  cyclesCompleted: number;
  stopReason: string;
  relativeResidual: number;
  forceBalanceRelative: number;
  iterations: number;
  rmsNormalizedError: number;
  maximumNormalizedError: number;
  apexStressConcentration: number;
  apexNormalizedError: number;
  nearApexGradient: {
    interval: number;
    finiteElement: number;
    analytical: number;
    normalizedAbsoluteError: number;
  };
  samples: {
    targetX: number;
    targetY: 0;
    elementId: string;
    naturalXi: number;
    naturalEta: number;
    mappingResidual: number;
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
    geometrySegments: number;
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

function inverseMapQ4(
  corners: [Node2D, Node2D, Node2D, Node2D],
  targetX: number,
  targetY: number
): { xi: number; eta: number; residual: number } | null {
  const scale = Math.max(1, ...corners.map(node => Math.hypot(node.x, node.y)), Math.hypot(targetX, targetY));
  const tolerance = 1e-11 * scale;
  let xi = 0;
  let eta = 0;
  for (let iteration = 0; iteration < 25; iteration++) {
    const shape = q4ShapeFunctions(xi, eta);
    const x = shape.reduce((sum, value, index) => sum + value * corners[index].x, 0);
    const y = shape.reduce((sum, value, index) => sum + value * corners[index].y, 0);
    const rx = x - targetX;
    const ry = y - targetY;
    const residual = Math.hypot(rx, ry);
    if (residual <= tolerance) {
      if (xi >= -1 - 1e-9 && xi <= 1 + 1e-9 && eta >= -1 - 1e-9 && eta <= 1 + 1e-9) {
        return { xi: Math.max(-1, Math.min(1, xi)), eta: Math.max(-1, Math.min(1, eta)), residual };
      }
      return null;
    }
    const derivatives = q4ShapeFunctionDerivatives(xi, eta);
    let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
    for (let index = 0; index < 4; index++) {
      j00 += derivatives.dXi[index] * corners[index].x;
      j01 += derivatives.dEta[index] * corners[index].x;
      j10 += derivatives.dXi[index] * corners[index].y;
      j11 += derivatives.dEta[index] * corners[index].y;
    }
    const determinant = j00 * j11 - j01 * j10;
    if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-15 * scale * scale) return null;
    const deltaXi = (j11 * rx - j01 * ry) / determinant;
    const deltaEta = (-j10 * rx + j00 * ry) / determinant;
    xi -= deltaXi;
    eta -= deltaEta;
    if (!Number.isFinite(xi) || !Number.isFinite(eta) || Math.abs(xi) > 4 || Math.abs(eta) > 4) return null;
  }
  return null;
}

function evaluateFixedMajorAxisTargets(
  model: PlaneStressQ4Model,
  solve: ReturnType<typeof solveQ4Adaptive>["solve"],
  definition: ReturnType<typeof generateQ4PlateWithEllipticalHole>["definition"],
  nearApexOffset: number
): Pick<Q4InglisAdaptiveRow, "samples" | "rmsNormalizedError" | "maximumNormalizedError" | "apexStressConcentration" | "apexNormalizedError" | "nearApexGradient"> {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  const targetOffsets = [...new Set([0, nearApexOffset, ...definition.sampleOffsets])].sort((a, b) => a - b);
  const samples = targetOffsets.map(offset => {
    const targetX = definition.semiMajorAxis + offset;
    const targetY = 0 as const;
    for (const element of model.elements) {
      const corners = element.nodes.map(id => nodeById.get(id));
      if (corners.length !== 4 || corners.some(node => !node)) {
        throw new Error("Adaptive Inglis QoI evaluation found an invalid Q4 element.");
      }
      const typedCorners = corners as [Node2D, Node2D, Node2D, Node2D];
      const minX = Math.min(...typedCorners.map(node => node.x));
      const maxX = Math.max(...typedCorners.map(node => node.x));
      const minY = Math.min(...typedCorners.map(node => node.y));
      const maxY = Math.max(...typedCorners.map(node => node.y));
      if (targetX < minX - 1e-10 || targetX > maxX + 1e-10 || targetY < minY - 1e-10 || targetY > maxY + 1e-10) continue;
      const mapped = inverseMapQ4(typedCorners, targetX, targetY);
      if (!mapped) continue;
      const material = materialById.get(element.material);
      if (!material) throw new Error(`Adaptive Inglis QoI evaluation cannot find material ${element.material}.`);
      const displacement = element.nodes.flatMap(id => {
        const value = solve.displacement[id];
        if (!value) throw new Error(`Adaptive Inglis QoI evaluation cannot find displacement for node ${id}.`);
        return [value.ux, value.uy];
      }) as [number, number, number, number, number, number, number, number];
      const state = evaluateQ4ElementStateAtNaturalPoint(
        typedCorners, material, displacement, mapped.xi, mapped.eta, "plane-stress"
      );
      const analyticalSigmaY = inglIsSigmaYAlongMajorAxis(
        targetX, definition.semiMajorAxis, definition.semiMinorAxis, definition.farFieldStress
      );
      return {
        targetX, targetY, elementId: element.id,
        naturalXi: mapped.xi, naturalEta: mapped.eta, mappingResidual: mapped.residual,
        finiteElementSigmaY: state.stress.sy, analyticalSigmaY,
        normalizedAbsoluteError: Math.abs(state.stress.sy - analyticalSigmaY) / definition.farFieldStress
      };
    }
    throw new Error(`Adaptive Inglis QoI target (x=${targetX}, y=0) is not contained in the Q4 mesh.`);
  });
  const errors = samples.map(sample => sample.normalizedAbsoluteError);
  const apex = samples.find(sample => sample.targetX === definition.semiMajorAxis);
  const nearApex = samples.find(sample => Math.abs(sample.targetX - (definition.semiMajorAxis + nearApexOffset)) <= 1e-12 * definition.semiMajorAxis);
  if (!apex || !nearApex) throw new Error("Adaptive Inglis study failed to evaluate the apex and near-apex QoI targets.");
  const finiteElementGradient = (nearApex.finiteElementSigmaY - apex.finiteElementSigmaY) / nearApexOffset;
  const analyticalGradient = (nearApex.analyticalSigmaY - apex.analyticalSigmaY) / nearApexOffset;
  return {
    samples,
    apexStressConcentration: apex.finiteElementSigmaY / definition.farFieldStress,
    apexNormalizedError: apex.normalizedAbsoluteError,
    nearApexGradient: {
      interval: nearApexOffset,
      finiteElement: finiteElementGradient,
      analytical: analyticalGradient,
      normalizedAbsoluteError: Math.abs(finiteElementGradient - analyticalGradient)
        / (definition.farFieldStress / definition.semiMajorAxis)
    },
    rmsNormalizedError: Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0) / errors.length),
    maximumNormalizedError: Math.max(...errors)
  };
}

/**
 * Paired multi-cycle adaptive study for the Inglis ellipse. Both strategies
 * start from the exact same generated mesh and use the same physical QoI
 * coordinates and infinite-plate analytical reference. Stress is recovered
 * from the Q4 displacement field at the exact target, not a nearby Gauss point.
 */
export function runQ4InglisAdaptiveComparison(
  options: Q4InglisAdaptiveComparisonOptions = {}
): Q4InglisAdaptiveComparison {
  const { model: baseModel, definition } = generateQ4PlateWithEllipticalHole(options);
  const maxCycles = options.maxCycles ?? 2;
  const markingFraction = options.markingFraction ?? 0.5;
  const radius = options.criticalZoneRadiusFactor ?? 0.75;
  const nearApexOffset = options.nearApexOffset ?? 0.02 * definition.semiMajorAxis;
  const multiplier = options.criticalZoneMultiplier ?? 3;
  if (!Number.isSafeInteger(maxCycles) || maxCycles < 1 || maxCycles > 5) {
    throw new Error("Adaptive Inglis comparison maxCycles must be an integer from 1 to 5.");
  }
  if (!Number.isFinite(nearApexOffset) || nearApexOffset <= 0 || nearApexOffset > 0.25 * definition.semiMajorAxis) {
    throw new Error("Adaptive Inglis near-apex offset must be positive and no greater than 0.25a.");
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
    const qoi = evaluateFixedMajorAxisTargets(result.model, result.solve, definition, nearApexOffset);
    return {
      strategy, nodes: result.model.nodes.length, elements: result.model.elements.length,
      dofs: result.solve.dofAccounting.solverDofs,
      nodalDofs: result.solve.dofAccounting.nodalDofs,
      independentDofs: result.solve.dofAccounting.independentDofs,
      mpcDependentDofs: result.solve.dofAccounting.mpcDependentDofs,
      dirichletConstrainedDofs: result.solve.dofAccounting.dirichletConstrainedDofs,
      cyclesCompleted: result.cyclesCompleted,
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
      geometrySegments: definition.geometrySegments, halfWidth: definition.halfWidth, sampleOffsets: [...definition.sampleOffsets],
      maxCycles, markingFraction, criticalZones, solver: "sparse-IC0-PCG"
    },
    rows,
    interpretation: [
      "Both strategies start from the same mesh and compare sigma_yy at identical fixed physical major-axis targets against the Oore & Oore infinite-plate analytical field; the ellipse apex (x=a,y=0) is always included.",
      "The apex stress concentration is compared with the analytical Inglis value 1+2a/b. A one-sided secant gradient over [a,a+delta] is reported separately; it is not presented as the exact point derivative.",
      "Stress is evaluated at the exact physical target by inverse isoparametric mapping and Q4 displacement-based recovery; the mapping residual is reported for audit.",
      "The finite square boundary and straight-sided Q4 ellipse approximation remain sources of discrepancy; exact-point recovery does not remove discretization or geometry error.",
      "The circular critical zones centered at the two ellipse tips are spatial-priority heuristics, not goal-oriented error estimators.",
      "Report actual DOFs, force balance and PCG residual; discrete refinement may produce different DOF counts, so this is not an equal-budget or equal-runtime comparison.",
      "The SPR plus interior traction-jump estimator is heuristic and excludes material interfaces; no certified error bound or universal strategy superiority is implied."
    ]
  };
}

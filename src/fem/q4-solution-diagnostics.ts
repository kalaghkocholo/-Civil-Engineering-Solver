import type { PlaneStressQ4Model } from "../domain/model";

type Q4ResultForDiagnostics = {
  displacement: Record<string, { ux: number; uy: number }>;
  reactions: Record<string, { rx: number; ry: number }>;
  freeDofResidual: number;
  forceBalance: { x: number; y: number; resultant: number };
  momentBalance: { appliedMoment: number; nodalResidualMoment: number; residual: number };
  meshQuality: { warningCount: number; warningElementIds: string[] };
};

export type Q4EquilibriumDiagnostics = {
  status: "pass" | "warning" | "fail";
  externalForceScale: number;
  characteristicLength: number;
  relativeFreeDofResidual: number;
  relativeForceImbalance: number;
  relativeMomentImbalance: number;
  meshWarningCount: number;
  failedChecks: string[];
  warnings: string[];
  notes: string[];
};

export type Q4EquilibriumDiagnosticOptions = {
  passTolerance?: number;
  failTolerance?: number;
};

function assertTolerance(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Q4 diagnostic ${name} must be finite and positive.`);
  }
}

function externalForceScale(model: PlaneStressQ4Model, result: Q4ResultForDiagnostics): number {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  let scale = model.loads.reduce((sum, load) => sum + Math.abs(load.fx) + Math.abs(load.fy), 0)
    + Object.values(result.reactions).reduce((sum, reaction) => sum + Math.abs(reaction.rx) + Math.abs(reaction.ry), 0);

  for (const traction of model.edgeTractions ?? []) {
    const element = elementById.get(traction.element);
    if (!element) throw new Error(`Q4 diagnostic cannot find traction element ${traction.element}.`);
    const material = materialById.get(element.material);
    const a = nodeById.get(element.nodes[traction.edge]);
    const b = nodeById.get(element.nodes[(traction.edge + 1) % 4]);
    if (!material || !a || !b) throw new Error(`Q4 diagnostic found invalid references for traction ${traction.id}.`);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    scale += length * material.thickness * (Math.abs(traction.tx) + Math.abs(traction.ty));
  }

  for (const body of model.bodyForces ?? []) {
    const element = elementById.get(body.element);
    if (!element) throw new Error(`Q4 diagnostic cannot find body-force element ${body.element}.`);
    const material = materialById.get(element.material);
    const coordinates = element.nodes.map(id => nodeById.get(id));
    if (!material || coordinates.some(node => !node)) {
      throw new Error(`Q4 diagnostic found invalid references for body force ${body.id}.`);
    }
    const [a, b, c, d] = coordinates as [NonNullable<typeof coordinates[number]>, NonNullable<typeof coordinates[number]>, NonNullable<typeof coordinates[number]>, NonNullable<typeof coordinates[number]>];
    const twiceArea = Math.abs(
      a.x * b.y - a.y * b.x + b.x * c.y - b.y * c.x
      + c.x * d.y - c.y * d.x + d.x * a.y - d.y * a.x
    );
    scale += 0.5 * twiceArea * material.thickness * (Math.abs(body.bx) + Math.abs(body.by));
  }
  if (!Number.isFinite(scale)) throw new Error("Q4 diagnostic external-force scale is non-finite.");
  return scale;
}

/**
 * Audits equilibrium and solver residuals after a Q4 solve.
 * Thresholds are screening tolerances, not substitutes for verification of the model and boundary conditions.
 */
export function assessQ4SolutionEquilibrium(
  model: PlaneStressQ4Model,
  result: Q4ResultForDiagnostics,
  options: Q4EquilibriumDiagnosticOptions = {}
): Q4EquilibriumDiagnostics {
  const passTolerance = options.passTolerance ?? 1e-8;
  const failTolerance = options.failTolerance ?? 1e-5;
  assertTolerance("passTolerance", passTolerance);
  assertTolerance("failTolerance", failTolerance);
  if (failTolerance <= passTolerance) {
    throw new Error("Q4 diagnostic failTolerance must be greater than passTolerance.");
  }
  if (!model.nodes.length || !model.elements.length || !result.meshQuality) {
    throw new Error("Q4 equilibrium diagnostics require a non-empty model and solve result.");
  }
  if (![result.freeDofResidual, result.forceBalance.x, result.forceBalance.y,
    result.forceBalance.resultant, result.momentBalance.residual].every(Number.isFinite)
    || result.freeDofResidual < 0 || result.forceBalance.resultant < 0) {
    throw new Error("Q4 equilibrium diagnostics received invalid solver residuals.");
  }
  const minX = Math.min(...model.nodes.map(node => node.x));
  const maxX = Math.max(...model.nodes.map(node => node.x));
  const minY = Math.min(...model.nodes.map(node => node.y));
  const maxY = Math.max(...model.nodes.map(node => node.y));
  const characteristicLength = Math.hypot(maxX - minX, maxY - minY);
  if (!(characteristicLength > 0) || !Number.isFinite(characteristicLength)) {
    throw new Error("Q4 equilibrium diagnostics require a finite, non-zero model extent.");
  }

  const forceScale = externalForceScale(model, result);
  const safeForceScale = Math.max(forceScale, Number.MIN_VALUE);
  const relativeFreeDofResidual = result.freeDofResidual / safeForceScale;
  const relativeForceImbalance = result.forceBalance.resultant / safeForceScale;
  const momentScale = Math.max(forceScale * characteristicLength, Number.MIN_VALUE);
  const relativeMomentImbalance = Math.abs(result.momentBalance.residual) / momentScale;
  const failedChecks: string[] = [];
  const warnings: string[] = [];
  const checks = [
    ["free-dof-residual", relativeFreeDofResidual],
    ["global-force-balance", relativeForceImbalance],
    ["global-moment-balance", relativeMomentImbalance]
  ] as const;
  for (const [name, value] of checks) {
    if (!Number.isFinite(value) || value > failTolerance) failedChecks.push(name);
    else if (value > passTolerance) warnings.push(`${name} exceeds the pass tolerance.`);
  }
  if (result.meshQuality.warningCount > 0) {
    warnings.push(`Mesh quality screening flagged ${result.meshQuality.warningCount} element(s): ${result.meshQuality.warningElementIds.join(", ")}.`);
  }
  const status = failedChecks.length > 0 ? "fail" : warnings.length > 0 ? "warning" : "pass";
  return {
    status, externalForceScale: forceScale, characteristicLength,
    relativeFreeDofResidual, relativeForceImbalance, relativeMomentImbalance,
    meshWarningCount: result.meshQuality.warningCount, failedChecks, warnings,
    notes: [
      "Equilibrium checks are global checks; they do not establish local stress accuracy or mesh convergence.",
      "The force scale is an absolute-component load scale assembled from nodal, edge-traction and body-force inputs.",
      "Thresholds are configurable screening values and should be interpreted relative to the problem's units and accuracy requirements."
    ]
  };
}

export type Q4DisplacementComparison = {
  status: "good-agreement" | "review" | "poor-agreement";
  commonNodeCount: number;
  coarseNodeCount: number;
  fineNodeCount: number;
  coarseNodesContainedInFine: boolean;
  problemDefinitionVerified: false;
  relativeL2Difference: number;
  maximumNodalDifference: number;
  tolerance: number;
  isMeshConvergenceProof: false;
  warnings: string[];
};

/**
 * Compares displacement solutions at geometrically matching node IDs.
 * For nested meshes this is a useful refinement indicator, but not a convergence proof.
 */
export function compareQ4DisplacementsAcrossMeshes(
  coarseModel: PlaneStressQ4Model,
  coarseDisplacement: Q4ResultForDiagnostics["displacement"],
  fineModel: PlaneStressQ4Model,
  fineDisplacement: Q4ResultForDiagnostics["displacement"],
  options: { tolerance?: number; coordinateTolerance?: number } = {}
): Q4DisplacementComparison {
  const tolerance = options.tolerance ?? 0.02;
  const coordinateTolerance = options.coordinateTolerance ?? 1e-9;
  assertTolerance("comparison tolerance", tolerance);
  assertTolerance("coordinateTolerance", coordinateTolerance);
  const coarseNodes = new Map(coarseModel.nodes.map(node => [node.id, node]));
  const fineNodes = new Map(fineModel.nodes.map(node => [node.id, node]));
  const commonIds = coarseModel.nodes.map(node => node.id).filter(id => fineNodes.has(id));
  if (commonIds.length === 0) {
    throw new Error("Q4 mesh comparison requires at least one shared node ID.");
  }
  for (const id of commonIds) {
    const a = coarseNodes.get(id)!, b = fineNodes.get(id)!;
    const scale = Math.max(1, Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
    if (Math.hypot(a.x - b.x, a.y - b.y) > coordinateTolerance * scale) {
      throw new Error(`Q4 shared node ${id} has inconsistent coordinates between meshes.`);
    }
    const uA = coarseDisplacement[id], uB = fineDisplacement[id];
    if (!uA || !uB || ![uA.ux, uA.uy, uB.ux, uB.uy].every(Number.isFinite)) {
      throw new Error(`Q4 displacement comparison is missing finite values for shared node ${id}.`);
    }
  }
  let differenceSquared = 0, fineSquared = 0, maximumNodalDifference = 0;
  for (const id of commonIds) {
    const a = coarseDisplacement[id], b = fineDisplacement[id];
    const difference = Math.hypot(a.ux - b.ux, a.uy - b.uy);
    differenceSquared += difference * difference;
    fineSquared += b.ux * b.ux + b.uy * b.uy;
    maximumNodalDifference = Math.max(maximumNodalDifference, difference);
  }
  const absoluteFloor = Number.EPSILON * Math.sqrt(commonIds.length);
  const relativeL2Difference = Math.sqrt(differenceSquared) /
    Math.max(Math.sqrt(fineSquared), absoluteFloor);
  const coarseNodesContainedInFine = commonIds.length === coarseModel.nodes.length;
  const status = relativeL2Difference <= tolerance ? "good-agreement"
    : relativeL2Difference <= 2.5 * tolerance ? "review" : "poor-agreement";
  const warnings: string[] = [];
  if (!coarseNodesContainedInFine) {
    warnings.push("The meshes are not nested by node ID; the comparison covers only shared nodes.");
  }
  warnings.push("Node containment does not verify element-level mesh nesting; identical material, loading, support and analysis definitions must be confirmed by the caller.");
  warnings.push("Agreement at shared nodes is a refinement indicator only; stress convergence, energy norms and additional refinement levels are still required.");
  return {
    status, commonNodeCount: commonIds.length, coarseNodeCount: coarseModel.nodes.length,
    fineNodeCount: fineModel.nodes.length, coarseNodesContainedInFine,
    problemDefinitionVerified: false, relativeL2Difference, maximumNodalDifference, tolerance,
    isMeshConvergenceProof: false, warnings
  };
}

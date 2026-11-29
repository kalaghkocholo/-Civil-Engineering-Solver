import type { PlaneStressQ4Model } from "../../domain/model";
import { createStructuredQ4Model } from "../mesh-generator";
import { q4ShapeFunctions } from "../q4-element";
import type { CSTFormulation } from "../plane-stress-cst";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

export type Q4ManufacturedSolutionRow = {
  divisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  relativeL2DisplacementError: number;
  observedL2Order: number | null;
  relativeResidual: number;
  forceBalance: number;
  momentBalanceResidual: number;
  factorNonzeros: number;
};

type ManufacturedParameters = {
  a: number;
  b: number;
  c: number;
  d: number;
};

const PARAMETERS: ManufacturedParameters = {
  a: 0.02,
  b: -0.01,
  c: 0.015,
  d: 0.025
};

function exactDisplacement(x: number, y: number, p = PARAMETERS): { ux: number; uy: number } {
  return { ux: p.a * x * x + p.b * y * y, uy: p.c * x * x + p.d * y * y };
}

/**
 * Quadratic manufactured displacement field:
 *   ux = a*x^2 + b*y^2, uy = c*x^2 + d*y^2.
 * Its constant body force is -div(sigma), derived from the selected
 * plane-stress or plane-strain constitutive parameters. Exact displacement
 * is prescribed on the full boundary.
 */
export function createQ4ManufacturedSolutionModel(divisions: number, formulation: CSTFormulation = "plane-stress"): PlaneStressQ4Model {
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 32) {
    throw new Error("Manufactured Q4 divisions must be an integer from 2 through 32.");
  }
  const material = { id: "mms-material", E: 1, nu: 0.3, thickness: 1 };
  const model = createStructuredQ4Model({
    width: 1, height: 1, divisionsX: divisions, divisionsY: divisions,
    materialId: material.id
  }, [material]);
  const lambda = formulation === "plane-stress"
    ? material.E * material.nu / (1 - material.nu * material.nu)
    : material.E * material.nu / ((1 + material.nu) * (1 - 2 * material.nu));
  const mu = material.E / (2 * (1 + material.nu));
  const bx = -2 * (PARAMETERS.a * (lambda + 2 * mu) + mu * PARAMETERS.b);
  const by = -2 * (mu * PARAMETERS.c + PARAMETERS.d * (lambda + 2 * mu));
  return {
    ...model,
    supports: model.nodes
      .filter(node => node.x === 0 || node.x === 1 || node.y === 0 || node.y === 1)
      .map(node => ({ node: node.id, ...exactDisplacement(node.x, node.y) })),
    loads: [],
    bodyForces: model.elements.map(element => ({
      id: "mms-" + element.id, element: element.id, bx, by
    }))
  };
}

const ERROR_GAUSS = [
  { point: -Math.sqrt(3 / 5), weight: 5 / 9 },
  { point: 0, weight: 8 / 9 },
  { point: Math.sqrt(3 / 5), weight: 5 / 9 }
] as const;

function q4JacobianDeterminant(
  nodes: Array<{ x: number; y: number }>, xi: number, eta: number
): number {
  const dXi = [
    -(1 - eta) / 4, (1 - eta) / 4, (1 + eta) / 4, -(1 + eta) / 4
  ];
  const dEta = [
    -(1 - xi) / 4, -(1 + xi) / 4, (1 + xi) / 4, (1 - xi) / 4
  ];
  const dxDxi = nodes.reduce((sum, node, i) => sum + dXi[i] * node.x, 0);
  const dyDxi = nodes.reduce((sum, node, i) => sum + dXi[i] * node.y, 0);
  const dxDeta = nodes.reduce((sum, node, i) => sum + dEta[i] * node.x, 0);
  const dyDeta = nodes.reduce((sum, node, i) => sum + dEta[i] * node.y, 0);
  return dxDxi * dyDeta - dxDeta * dyDxi;
}

function computeRelativeL2DisplacementError(
  model: PlaneStressQ4Model,
  displacement: Record<string, { ux: number; uy: number }>
): number {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  let errorSquared = 0;
  let exactSquared = 0;
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => nodeById.get(id)!);
    for (const xi of ERROR_GAUSS) for (const eta of ERROR_GAUSS) {
      const shape = q4ShapeFunctions(xi.point, eta.point);
      const position = nodes.reduce((sum, node, index) => ({
        x: sum.x + shape[index] * node.x,
        y: sum.y + shape[index] * node.y
      }), { x: 0, y: 0 });
      const numerical = nodes.reduce((sum, node, index) => ({
        ux: sum.ux + shape[index] * displacement[node.id].ux,
        uy: sum.uy + shape[index] * displacement[node.id].uy
      }), { ux: 0, uy: 0 });
      const exact = exactDisplacement(position.x, position.y);
      const determinantJ = q4JacobianDeterminant(nodes, xi.point, eta.point);
      if (!(determinantJ > 0) || !Number.isFinite(determinantJ)) {
        throw new Error(`Manufactured Q4 element ${element.id} has an invalid Jacobian during L2 error integration.`);
      }
      const weight = xi.weight * eta.weight * determinantJ * model.materials[0].thickness;
      errorSquared += ((numerical.ux - exact.ux) ** 2 + (numerical.uy - exact.uy) ** 2) * weight;
      exactSquared += (exact.ux ** 2 + exact.uy ** 2) * weight;
    }
  }
  if (!(exactSquared > 0) || !Number.isFinite(errorSquared)) {
    throw new Error("Manufactured Q4 L2 error integration produced an invalid norm.");
  }
  return Math.sqrt(errorSquared / exactSquared);
}

export function runQ4ManufacturedSolutionStudy(
  meshDivisions: number[] = [2, 4, 8, 16],
  formulation: CSTFormulation = "plane-stress"
): Q4ManufacturedSolutionRow[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value) || value < 2 || value > 32
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("Manufactured Q4 convergence study requires strictly increasing integer mesh levels from 2 through 32.");
  }
  const rows: Q4ManufacturedSolutionRow[] = [];
  for (const divisions of meshDivisions) {
    const model = createQ4ManufacturedSolutionModel(divisions, formulation);
    const result = solveQ4_2DSparse(model, formulation, {
      linearSolver: "sparse-direct",
      ordering: "rcm"
    });
    const relativeL2DisplacementError = computeRelativeL2DisplacementError(
      model, result.displacement
    );
    const previous = rows[rows.length - 1];
    const observedL2Order = previous
      ? Math.log(previous.relativeL2DisplacementError / relativeL2DisplacementError)
        / Math.log(divisions / previous.divisions)
      : null;
    rows.push({
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: 2 * (divisions - 1) * (divisions - 1),
      relativeL2DisplacementError,
      observedL2Order,
      relativeResidual: result.solver.relativeResidual,
      forceBalance: result.forceBalance.resultant,
      momentBalanceResidual: result.momentBalance.residual,
      factorNonzeros: result.solver.factorNonzeros ?? 0
    });
  }
  return rows;
}

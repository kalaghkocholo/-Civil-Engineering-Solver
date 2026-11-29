import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import type { Q4ElementFormulation } from "../plane-stress-q4";

export const COOK_MEMBRANE_REFERENCE_TIP_UY = 23.9642;

export type CookMembraneResult = {
  divisions: number;
  elementFormulation: Q4ElementFormulation;
  nodes: number;
  elements: number;
  totalDofs: number;
  freeDofs: number;
  tipUy: number;
  upperRightUy: number;
  probeNodeId: string;
  relativeErrorToReference: number;
  relativeResidual: number;
  forceBalance: number;
  momentBalanceResidual: number;
  factorNonzeros: number;
};

export function createCookMembraneModel(divisions: number): {
  model: PlaneStressQ4Model;
  tipNodeId: string;
  midEdgeNodeId: string;
} {
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 30 || divisions % 2 !== 0) {
    throw new Error("Cook membrane divisions must be an even integer from 2 to 30 so the loaded-edge midpoint is a mesh node.");
  }
  const length = 48;
  const leftHeight = 44;
  const rightHeight = 16;
  const thickness = 1;
  const totalTipLoad = 1;
  const id = (i: number, j: number) => `N${i}_${j}`;
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) {
      const xi = i / divisions;
      const eta = j / divisions;
      nodes.push({
        id: id(i, j),
        x: length * xi,
        y: leftHeight * xi + leftHeight * eta - (leftHeight - rightHeight) * xi * eta
      });
    }
  }
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisions; j++) {
    for (let i = 0; i < divisions; i++) {
      elements.push({
        id: `Q${elements.length + 1}`,
        nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
        material: "cook-material"
      });
    }
  }
  const rightBoundaryElements = elements.filter(element =>
    element.nodes[1].startsWith(`N${divisions}_`)
    && element.nodes[2].startsWith(`N${divisions}_`)
  );
  const model: PlaneStressQ4Model = {
    nodes,
    elements,
    materials: [{ id: "cook-material", E: 1, nu: 1 / 3, thickness }],
    loads: [],
    supports: nodes.filter(node => node.id.startsWith("N0_"))
      .map(node => ({ node: node.id, ux: 0, uy: 0 })),
    edgeTractions: rightBoundaryElements.map(element => ({
      id: `cook-right-${element.id}`,
      element: element.id,
      edge: 1,
      tx: 0,
      ty: totalTipLoad / (rightHeight * thickness)
    }))
  };
  // The canonical Cook benchmark QoI is vertical displacement at the midpoint of the loaded edge.
  // Retain the upper-right corner ID separately for diagnostics and backend cross-checks.
  return { model, tipNodeId: id(divisions, divisions), midEdgeNodeId: id(divisions, divisions / 2) };
}

export function runQ4CookMembraneStudy(
  meshDivisions: number[] = [2, 4, 8, 16],
  options: { elementFormulation?: Q4ElementFormulation } = {}
): CookMembraneResult[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length === 0) {
    throw new Error("Cook membrane study requires at least one mesh level.");
  }
  return meshDivisions.map(divisions => {
    const { model, tipNodeId, midEdgeNodeId } = createCookMembraneModel(divisions);
    const result = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct",
      ordering: "rcm",
      elementFormulation: options.elementFormulation ?? "standard"
    });
    const tipUy = result.displacement[midEdgeNodeId].uy;
    const upperRightUy = result.displacement[tipNodeId].uy;
    return {
      divisions,
      elementFormulation: options.elementFormulation ?? "standard",
      nodes: model.nodes.length,
      elements: model.elements.length,
      totalDofs: model.nodes.length * 2,
      freeDofs: model.nodes.length * 2 - model.supports.length * 2,
      tipUy, upperRightUy, probeNodeId: midEdgeNodeId,
      relativeErrorToReference: Math.abs(tipUy - COOK_MEMBRANE_REFERENCE_TIP_UY) / COOK_MEMBRANE_REFERENCE_TIP_UY,
      relativeResidual: result.solver.relativeResidual,
      forceBalance: result.forceBalance.resultant,
      momentBalanceResidual: result.momentBalance.residual,
      factorNonzeros: result.solver.factorNonzeros ?? 0
    };
  });
}

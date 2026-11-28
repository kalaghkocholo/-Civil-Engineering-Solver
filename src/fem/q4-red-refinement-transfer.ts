import type { PlaneStressQ4Model, PlaneStressSupport2D, PlaneStressQ4EdgeTraction2D, PlaneStressQ4BodyForce2D } from "../domain/model";
import { analyzeQ4AdaptiveTopology } from "./q4-adaptive-topology";
import type { Q4RedRefinementPlan } from "./q4-red-refinement";
import { createQ4EdgeMidpointNodeId } from "./q4-edge-node-id";
import { auditQ4RefinementTransfer, type Q4RefinementTransferAudit } from "./q4-refinement-transfer";

export type Q4RedRefinementTransferResult = {
  model: PlaneStressQ4Model;
  audit: Q4RefinementTransferAudit;
  requiresHangingNodeMpc: boolean;
  note: string;
};

const edgeChildren = [
  [[0, 0], [1, 0]],
  [[1, 1], [2, 1]],
  [[2, 2], [3, 2]],
  [[3, 3], [0, 3]]
] as const;
const edgeCorners = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;

function interpolateSupportValue(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : (a + b) / 2;
}

/**
 * Materializes a red-refinement plan and transfers supported load/BC data.
 * It audits global force/moment conservation but does not enforce hanging-node MPCs.
 */
export function materializeQ4RedRefinement(
  model: PlaneStressQ4Model,
  plan: Q4RedRefinementPlan,
  relativeTolerance = 1e-9
): Q4RedRefinementTransferResult {
  if (!model || !plan || !Array.isArray(plan.selectedElementIds) || !Array.isArray(plan.addedNodes)
    || !Array.isArray(plan.addedElements) || !Array.isArray(plan.parentChildren)) {
    throw new Error("Q4 red-refinement transfer requires a valid model and refinement plan.");
  }
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  if (nodeById.size !== model.nodes.length || elementById.size !== model.elements.length) {
    throw new Error("Q4 red-refinement transfer requires unique source node and element identifiers.");
  }
  const selected = new Set(plan.selectedElementIds);
  if (selected.size !== plan.selectedElementIds.length || plan.parentChildren.length !== selected.size
    || plan.parentChildren.some(item => !selected.has(item.parentElementId) || !elementById.has(item.parentElementId))) {
    throw new Error("Q4 red-refinement transfer parent lineage does not match the selected elements.");
  }
  const additions = new Map(plan.addedNodes.map(node => [node.id, node]));
  if (additions.size !== plan.addedNodes.length || plan.addedNodes.some(node => nodeById.has(node.id))) {
    throw new Error("Q4 red-refinement transfer contains duplicate or colliding node identifiers.");
  }
  const childById = new Map(plan.addedElements.map(element => [element.id, element]));
  if (childById.size !== plan.addedElements.length || plan.addedElements.some(element => elementById.has(element.id))) {
    throw new Error("Q4 red-refinement transfer contains duplicate or colliding child identifiers.");
  }
  for (const lineage of plan.parentChildren) {
    if (lineage.childElementIds.length !== 4 || lineage.childElementIds.some(id => !childById.has(id))) {
      throw new Error("Q4 red-refinement transfer has incomplete parent-child lineage.");
    }
  }

  const supportsByNode = new Map<string, PlaneStressSupport2D>();
  for (const support of model.supports) {
    if (!nodeById.has(support.node) || supportsByNode.has(support.node)) {
      throw new Error("Q4 red-refinement transfer found an invalid or duplicate original support.");
    }
    supportsByNode.set(support.node, { ...support });
  }
  const mergeSupport = (node: string, ux: number | null, uy: number | null) => {
    if (ux === null && uy === null) return;
    const current = supportsByNode.get(node) ?? { node, ux: null, uy: null };
    for (const dof of ["ux", "uy"] as const) {
      const incoming = dof === "ux" ? ux : uy;
      const previous = current[dof];
      if (incoming === null) continue;
      if (previous !== null) {
        const scale = Math.max(1, Math.abs(previous), Math.abs(incoming));
        if (Math.abs(previous - incoming) > 1e-12 * scale) {
          throw new Error("Conflicting interpolated Q4 prescribed " + dof + " values at node " + node + ".");
        }
      } else {
        current[dof] = incoming;
      }
    }
    supportsByNode.set(node, current);
  };

  for (const lineage of plan.parentChildren) {
    const parent = elementById.get(lineage.parentElementId)!;
    const parentSupports = parent.nodes.map(id => supportsByNode.get(id) ?? { node: id, ux: null, uy: null });
    const midpointIds = edgeCorners.map(([a, b]) => createQ4EdgeMidpointNodeId(parent.nodes[a], parent.nodes[b]));
    for (let edge = 0; edge < 4; edge++) {
      const [a, b] = edgeCorners[edge];
      const sa = parentSupports[a], sb = parentSupports[b];
      mergeSupport(midpointIds[edge], interpolateSupportValue(sa.ux, sb.ux), interpolateSupportValue(sa.uy, sb.uy));
    }
    const centerId = "__q4_center__" + encodeURIComponent(parent.id);
    const allUx = parentSupports.every(support => support.ux !== null);
    const allUy = parentSupports.every(support => support.uy !== null);
    const centerUx = allUx ? parentSupports.reduce((sum, support) => sum + support.ux!, 0) / 4 : null;
    const centerUy = allUy ? parentSupports.reduce((sum, support) => sum + support.uy!, 0) / 4 : null;
    mergeSupport(centerId, centerUx, centerUy);
  }

  const existingTractionIds = new Set((model.edgeTractions ?? []).map(load => load.id));
  if (existingTractionIds.size !== (model.edgeTractions ?? []).length) throw new Error("Original Q4 edge-traction IDs must be unique.");
  const edgeTractions: PlaneStressQ4EdgeTraction2D[] = [];
  for (const load of model.edgeTractions ?? []) {
    if (!elementById.has(load.element)) throw new Error("Q4 edge traction references a missing parent element.");
    if (!selected.has(load.element)) {
      edgeTractions.push({ ...load });
      continue;
    }
    const lineage = plan.parentChildren.find(item => item.parentElementId === load.element)!;
    for (const [childIndex, childEdge] of edgeChildren[load.edge]) {
      const id = load.id + "/r" + childIndex;
      if (existingTractionIds.has(id)) throw new Error("Generated Q4 edge-traction identifier collides: " + id + ".");
      existingTractionIds.add(id);
      edgeTractions.push({ ...load, id, element: lineage.childElementIds[childIndex], edge: childEdge });
    }
  }

  const existingBodyIds = new Set((model.bodyForces ?? []).map(load => load.id));
  if (existingBodyIds.size !== (model.bodyForces ?? []).length) throw new Error("Original Q4 body-force IDs must be unique.");
  const bodyForces: PlaneStressQ4BodyForce2D[] = [];
  for (const load of model.bodyForces ?? []) {
    if (!elementById.has(load.element)) throw new Error("Q4 body force references a missing parent element.");
    if (!selected.has(load.element)) {
      bodyForces.push({ ...load });
      continue;
    }
    const lineage = plan.parentChildren.find(item => item.parentElementId === load.element)!;
    lineage.childElementIds.forEach((childId, childIndex) => {
      const id = load.id + "/r" + childIndex;
      if (existingBodyIds.has(id)) throw new Error("Generated Q4 body-force identifier collides: " + id + ".");
      existingBodyIds.add(id);
      bodyForces.push({ ...load, id, element: childId });
    });
  }

  const refined: PlaneStressQ4Model = {
    nodes: [...model.nodes.map(node => ({ ...node })), ...plan.addedNodes.map(node => ({ ...node }))],
    materials: model.materials.map(material => ({ ...material })),
    elements: [
      ...model.elements.filter(element => !selected.has(element.id)).map(element => ({ ...element, nodes: [...element.nodes] as [string,string,string,string] })),
      ...plan.addedElements.map(element => ({ ...element, nodes: [...element.nodes] as [string,string,string,string] }))
    ],
    loads: model.loads.map(load => ({ ...load })),
    supports: [...supportsByNode.values()],
    edgeTractions,
    bodyForces
  };
  const audit = auditQ4RefinementTransfer(model, refined, relativeTolerance);
  const topology = analyzeQ4AdaptiveTopology(model);
  const requiresHangingNodeMpc = topology.interiorEdges.some(edge => {
    const owners = edge.elementIds.filter(id => selected.has(id));
    return owners.length === 1;
  });
  return {
    model: refined,
    audit,
    requiresHangingNodeMpc,
    note: "Local Q4 red refinement has been materialized with original nodal loads retained, edge tractions split over the two corresponding child edges, body forces copied to all four children, and midpoint/center prescribed displacements interpolated only where all parent interpolation support DOFs are available. Global applied force and moment and all original supports passed the transfer audit. If requiresHangingNodeMpc is true, this mesh is nonconforming and must not be solved by the current solver until MPC enforcement is implemented."
  };
}

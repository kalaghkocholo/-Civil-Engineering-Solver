import type { PlaneStressQ4Model } from "../domain/model";
import type { Q4AdaptiveTopology } from "./q4-adaptive-topology";
import { createQ4EdgeMidpointNodeId } from "./q4-edge-node-id";

export type Q4HangingNodeConstraint = {
  slaveNodeId: string;
  x: number;
  y: number;
  masterNodeIds: [string, string];
  weights: [number, number];
  /** Affine displacement offset [ux, uy] in metres; omitted means homogeneous MPC. */
  offsets?: [number, number];
  dofs: ["ux", "uy"];
  refinedElementId: string;
  coarseElementId: string;
  edgeKey: string;
};

export type Q4HangingNodeConstraintPlan = {
  constraints: Q4HangingNodeConstraint[];
  selectedElementIds: string[];
  note: string;
};


/**
 * Plans linear edge MPCs for both newly-created refinement interfaces and
 * hanging nodes already present from earlier adaptive cycles. Existing
 * constraints are retained until their coarse-side element is refined.
 */
export function createQ4HangingNodeConstraintPlan(
  model: PlaneStressQ4Model,
  topology: Q4AdaptiveTopology,
  selectedElementIds: string[]
): Q4HangingNodeConstraintPlan {
  if (!model || !Array.isArray(model.nodes) || !Array.isArray(model.elements)) {
    throw new Error("Q4 hanging-node planning requires a valid mesh.");
  }
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  if (nodeById.size !== model.nodes.length) throw new Error("Q4 hanging-node planning requires unique node identifiers.");
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  const elementIds = new Set(elementById.keys());
  const selected = new Set(selectedElementIds);
  if (selected.size !== selectedElementIds.length) throw new Error("Q4 hanging-node planning requires unique selected element identifiers.");
  if (selectedElementIds.some(id => !elementIds.has(id))) throw new Error("Q4 hanging-node planning references an unknown selected element.");

  const constraintsBySlave = new Map<string, Q4HangingNodeConstraint>();
  const addConstraint = (constraint: Q4HangingNodeConstraint) => {
    const previous = constraintsBySlave.get(constraint.slaveNodeId);
    if (previous && (previous.masterNodeIds[0] !== constraint.masterNodeIds[0]
      || previous.masterNodeIds[1] !== constraint.masterNodeIds[1])) {
      throw new Error("Q4 hanging-node planning found conflicting master edges for slave " + constraint.slaveNodeId + ".");
    }
    constraintsBySlave.set(constraint.slaveNodeId, constraint);
  };

  // Existing nonconforming interfaces: a fine-side corner lies strictly inside
  // an unsplit edge of a coarse element. Re-emit its MPC on every later cycle.
  const vertexOwners = new Map<string, string[]>();
  for (const element of model.elements) {
    for (const nodeId of element.nodes) {
      const owners = vertexOwners.get(nodeId) ?? [];
      owners.push(element.id);
      vertexOwners.set(nodeId, owners);
    }
  }
  for (const edge of topology.edges) {
    const coarseId = edge.elementIds.length === 1
      ? edge.elementIds[0]
      : undefined;
    if (!coarseId || selected.has(coarseId)) continue;
    const [aId, bId] = edge.nodeIds;
    const a = nodeById.get(aId), b = nodeById.get(bId);
    if (!a || !b) throw new Error("Q4 hanging-node edge references a missing endpoint.");
    const dx = b.x - a.x, dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const length = Math.sqrt(lengthSquared);
    const tolerance = Math.max(1, length) * 1e-9;
    for (const node of model.nodes) {
      if (node.id === aId || node.id === bId) continue;
      const t = ((node.x - a.x) * dx + (node.y - a.y) * dy) / lengthSquared;
      if (!(t > 1e-9 && t < 1 - 1e-9)) continue;
      const distance = Math.abs((node.x - a.x) * dy - (node.y - a.y) * dx) / length;
      if (distance > tolerance) continue;
      const fineOwners = (vertexOwners.get(node.id) ?? []).filter(id => id !== coarseId);
      if (fineOwners.length === 0) continue;
      addConstraint({
        slaveNodeId: node.id,
        x: node.x,
        y: node.y,
        masterNodeIds: [aId, bId],
        weights: [1 - t, t],
        dofs: ["ux", "uy"],
        refinedElementId: [...fineOwners].sort()[0],
        coarseElementId: coarseId,
        edgeKey: edge.key
      });
    }
  }

  // Newly planned nonconforming interfaces created by this refinement step.
  for (const edge of topology.interiorEdges) {
    const refinedOwners = edge.elementIds.filter(id => selected.has(id));
    if (refinedOwners.length !== 1) continue;
    const coarseOwners = edge.elementIds.filter(id => !selected.has(id));
    if (coarseOwners.length !== 1) throw new Error("Q4 hanging-node planning found an invalid interior edge adjacency.");
    const [aId, bId] = edge.nodeIds;
    const a = nodeById.get(aId), b = nodeById.get(bId);
    if (!a || !b) throw new Error("Q4 hanging-node edge references a missing endpoint.");
    const slaveNodeId = createQ4EdgeMidpointNodeId(aId, bId);
    if (nodeById.has(slaveNodeId) || constraintsBySlave.has(slaveNodeId)) {
      throw new Error("Q4 hanging-node identifier collides with an existing or generated node.");
    }
    addConstraint({
      slaveNodeId, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
      masterNodeIds: [aId, bId], weights: [0.5, 0.5], dofs: ["ux", "uy"],
      refinedElementId: refinedOwners[0], coarseElementId: coarseOwners[0], edgeKey: edge.key
    });
  }

  const constraints = [...constraintsBySlave.values()].sort((a, b) =>
    a.edgeKey.localeCompare(b.edgeKey) || a.slaveNodeId.localeCompare(b.slaveNodeId));
  return {
    constraints,
    selectedElementIds: [...selected].sort(),
    note: "Linear edge hanging-node MPC plan. Existing nonconforming interfaces are carried across adaptive cycles until their coarse-side element is refined; new interfaces receive midpoint constraints. The solver enforces ux/uy interpolation through its reduced system."
  };
}

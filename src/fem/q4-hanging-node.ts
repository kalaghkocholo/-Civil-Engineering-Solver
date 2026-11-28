import type { PlaneStressQ4Model } from "../domain/model";
import type { Q4AdaptiveTopology } from "./q4-adaptive-topology";

export type Q4HangingNodeConstraint = {
  slaveNodeId: string;
  x: number;
  y: number;
  masterNodeIds: [string, string];
  weights: [0.5, 0.5];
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
 * Plans linear edge constraints at the midpoint of every interior edge whose
 * refined side is split while its neighboring coarse Q4 element is not.
 * No mesh nodes are inserted and the solver does not yet enforce these MPCs.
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
  const elementIds = new Set(model.elements.map(element => element.id));
  const selected = new Set(selectedElementIds);
  if (selected.size !== selectedElementIds.length) throw new Error("Q4 hanging-node planning requires unique selected element identifiers.");
  if (selectedElementIds.some(id => !elementIds.has(id))) throw new Error("Q4 hanging-node planning references an unknown selected element.");
  const constraints: Q4HangingNodeConstraint[] = [];
  const generatedIds = new Set<string>();

  for (const edge of topology.interiorEdges) {
    const refinedOwners = edge.elementIds.filter(id => selected.has(id));
    if (refinedOwners.length !== 1) continue;
    const coarseOwners = edge.elementIds.filter(id => !selected.has(id));
    if (coarseOwners.length !== 1) throw new Error("Q4 hanging-node planning found an invalid interior edge adjacency.");
    const [aId, bId] = edge.nodeIds;
    const a = nodeById.get(aId), b = nodeById.get(bId);
    if (!a || !b) throw new Error("Q4 hanging-node edge references a missing endpoint.");
    const slaveNodeId = "__q4_hanging__" + encodeURIComponent(aId) + "__" + encodeURIComponent(bId);
    if (nodeById.has(slaveNodeId) || generatedIds.has(slaveNodeId)) {
      throw new Error("Q4 hanging-node identifier collides with an existing or generated node.");
    }
    generatedIds.add(slaveNodeId);
    constraints.push({
      slaveNodeId,
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      masterNodeIds: [aId, bId],
      weights: [0.5, 0.5],
      dofs: ["ux", "uy"],
      refinedElementId: refinedOwners[0],
      coarseElementId: coarseOwners[0],
      edgeKey: edge.key
    });
  }
  constraints.sort((a, b) => a.edgeKey.localeCompare(b.edgeKey));
  return {
    constraints,
    selectedElementIds: [...selected].sort(),
    note: "Linear midpoint hanging-node MPC plan for Q4 edge compatibility. The slave displacement is the 0.5/0.5 interpolation of its coarse-edge masters in ux and uy. This is planning metadata only: no slave nodes are inserted, no equations are assembled, and the current Q4 solver does not enforce these constraints."
  };
}

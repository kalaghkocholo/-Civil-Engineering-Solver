import type { Node2D, PlaneStressQ4Model, Q4Element2D } from "../domain/model";
import { evaluateQ4ElementQuality } from "./q4-mesh-quality";
import { createQ4EdgeMidpointNodeId } from "./q4-edge-node-id";

export type Q4RefinementParentChildren = { parentElementId: string; childElementIds: [string, string, string, string] };
export type Q4RedRefinementPlan = {
  selectedElementIds: string[];
  removedElementIds: string[];
  addedNodes: Node2D[];
  addedElements: Q4Element2D[];
  parentChildren: Q4RefinementParentChildren[];
  note: string;
};

function interpolateQ4(nodes: [Node2D, Node2D, Node2D, Node2D], xi: number, eta: number) {
  const shape = [
    (1 - xi) * (1 - eta) / 4, (1 + xi) * (1 - eta) / 4,
    (1 + xi) * (1 + eta) / 4, (1 - xi) * (1 + eta) / 4
  ];
  return {
    x: shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0),
    y: shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0)
  };
}

/**
 * Plans a four-child red split for selected Q4 parents. It is deliberately
 * non-mutating; loads, supports and solver MPC enforcement are not transferred.
 */
export function createQ4RedRefinementPlan(
  model: PlaneStressQ4Model,
  selectedElementIds: string[]
): Q4RedRefinementPlan {
  if (!model || !Array.isArray(model.nodes) || !Array.isArray(model.elements) || !model.elements.length) {
    throw new Error("Q4 red refinement requires a non-empty mesh.");
  }
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  if (nodeById.size !== model.nodes.length || model.nodes.some(node => !node.id || !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
    throw new Error("Q4 red refinement requires unique node IDs and finite coordinates.");
  }
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  if (elementById.size !== model.elements.length) throw new Error("Q4 red refinement requires unique element IDs.");
  const selected = [...new Set(selectedElementIds)].sort();
  if (selected.length !== selectedElementIds.length) throw new Error("Q4 red refinement requires unique selected element IDs.");
  if (selected.some(id => !elementById.has(id))) throw new Error("Q4 red refinement references an unknown parent element.");
  const existingElementIds = new Set(elementById.keys());
  const existingNodeIds = new Set(nodeById.keys());
  const addedNodes = new Map<string, Node2D>();
  const addedElements: Q4Element2D[] = [];
  const parentChildren: Q4RefinementParentChildren[] = [];
  const edgeParams = [
    { pair: [0, 1] as const, xi: 0, eta: -1 },
    { pair: [1, 2] as const, xi: 1, eta: 0 },
    { pair: [2, 3] as const, xi: 0, eta: 1 },
    { pair: [3, 0] as const, xi: -1, eta: 0 }
  ] as const;

  const addNode = (node: Node2D, allowExistingMidpoint = false) => {
    const existing = nodeById.get(node.id);
    if (existing) {
      if (!allowExistingMidpoint) {
        throw new Error("Q4 red-refinement node identifier collides with an existing node: " + node.id + ".");
      }
      const scale = Math.max(1, Math.abs(existing.x), Math.abs(existing.y), Math.abs(node.x), Math.abs(node.y));
      if (Math.hypot(existing.x - node.x, existing.y - node.y) > 1e-10 * scale) {
        throw new Error("Existing Q4 hanging-node midpoint has coordinates inconsistent with the refined edge: " + node.id + ".");
      }
      // A previous-cycle hanging node is exactly the midpoint needed when
      // its coarse-side parent is refined. Reuse it so the interface becomes
      // conforming instead of creating a duplicate node.
      return;
    }
    const previous = addedNodes.get(node.id);
    if (previous) {
      const scale = Math.max(1, Math.abs(previous.x), Math.abs(previous.y), Math.abs(node.x), Math.abs(node.y));
      if (Math.hypot(previous.x - node.x, previous.y - node.y) > 1e-10 * scale) {
        throw new Error("Adjacent Q4 parents disagree on a shared edge midpoint coordinate.");
      }
      return;
    }
    addedNodes.set(node.id, node);
  };

  for (const parentId of selected) {
    const parent = elementById.get(parentId)!;
    if (!Array.isArray(parent.nodes) || parent.nodes.length !== 4 || new Set(parent.nodes).size !== 4) {
      throw new Error("Q4 parent " + parentId + " must have four distinct corner nodes.");
    }
    const parentNodes = parent.nodes.map(id => {
      const node = nodeById.get(id);
      if (!node) throw new Error("Q4 parent " + parentId + " references missing node " + id + ".");
      return node;
    }) as [Node2D, Node2D, Node2D, Node2D];
    evaluateQ4ElementQuality(parentId, parentNodes);
    const midpointIds: string[] = [];
    for (const edge of edgeParams) {
      const [aIndex, bIndex] = edge.pair;
      const a = parent.nodes[aIndex], b = parent.nodes[bIndex];
      const id = createQ4EdgeMidpointNodeId(a, b);
      const point = interpolateQ4(parentNodes, edge.xi, edge.eta);
      addNode({ id, ...point }, true);
      midpointIds.push(id);
    }
    const centerId = "__q4_center__" + encodeURIComponent(parentId);
    addNode({ id: centerId, ...interpolateQ4(parentNodes, 0, 0) });
    const [m0, m1, m2, m3] = midpointIds;
    const [n0, n1, n2, n3] = parent.nodes;
    const childNodes: [string,string,string,string][] = [
      [n0, m0, centerId, m3],
      [m0, n1, m1, centerId],
      [centerId, m1, n2, m2],
      [m3, centerId, m2, n3]
    ];
    const childIds = [0, 1, 2, 3].map(index => parentId + "/r" + index) as [string,string,string,string];
    for (let index = 0; index < 4; index++) {
      const id = childIds[index];
      if (existingElementIds.has(id) || addedElements.some(element => element.id === id)) {
        throw new Error("Q4 red-refinement child element identifier collides: " + id + ".");
      }
      const child: Q4Element2D = { id, nodes: childNodes[index], material: parent.material };
      const childCoordinates = child.nodes.map(nodeId => {
        const node = addedNodes.get(nodeId) ?? nodeById.get(nodeId);
        if (!node) throw new Error("Q4 red-refinement child references an unplanned node.");
        return node;
      }) as [Node2D, Node2D, Node2D, Node2D];
      evaluateQ4ElementQuality(id, childCoordinates);
      addedElements.push(child);
    }
    parentChildren.push({ parentElementId: parentId, childElementIds: childIds });
  }
  return {
    selectedElementIds: selected,
    removedElementIds: selected,
    addedNodes: [...addedNodes.values()].sort((a, b) => a.id.localeCompare(b.id)),
    addedElements,
    parentChildren,
    note: "Non-mutating Q4 red-refinement template: each selected parent maps to four positively oriented bilinear children; edge midpoint IDs are shared across neighboring refined parents and match hanging-node MPC planning. Materials are inherited. This plan does not transfer nodal/edge/body loads or supports, assemble/enforce MPCs, or replace parents in the model."
  };
}

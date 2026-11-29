import type { PlaneStressQ4Model } from "../domain/model";
import { createQ4AdaptiveRefinementPlan, type Q4AdaptiveRefinementPlan } from "./q4-adaptive-refinement";
import type { Q4StressErrorEstimate } from "./q4-stress-error";
import type { Q4CriticalZone } from "./q4-adaptive-refinement";
import { createQ4HangingNodeConstraintPlan, type Q4HangingNodeConstraintPlan } from "./q4-hanging-node";
import { createQ4RedRefinementPlan, type Q4RedRefinementPlan } from "./q4-red-refinement";

export type Q4EdgeAdjacency = {
  key: string;
  nodeIds: [string, string];
  elementIds: string[];
  boundary: boolean;
};

export type Q4AdaptiveTopology = {
  edges: Q4EdgeAdjacency[];
  boundaryEdges: Q4EdgeAdjacency[];
  interiorEdges: Q4EdgeAdjacency[];
  elementNeighbors: Record<string, string[]>;
};

export type Q4RefinementClosurePlan = {
  requestedElementIds: string[];
  closureElementIds: string[];
  selectedElementIds: string[];
  refinementLevels: Record<string, number>;
  resultingLevels: Record<string, number>;
  maximumLevelAfterRefinement: number;
  note: string;
};

const edgeKey = (a: string, b: string) => a < b ? a + "\\u0000" + b : b + "\\u0000" + a;

/** Builds edge adjacency from Q4 connectivity and rejects invalid/non-manifold topology. */
export function analyzeQ4AdaptiveTopology(model: PlaneStressQ4Model): Q4AdaptiveTopology {
  if (!model || !Array.isArray(model.nodes) || !Array.isArray(model.elements) || model.elements.length === 0) {
    throw new Error("Q4 topology analysis requires a non-empty mesh.");
  }
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  if (nodes.size !== model.nodes.length || model.nodes.some(node => !node.id || !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
    throw new Error("Q4 topology requires unique node IDs and finite coordinates.");
  }
  const elementIds = new Set<string>();
  const canonicalElements = new Set<string>();
  const edgeMap = new Map<string, { nodeIds: [string, string]; elementIds: string[] }>();
  const geometricEdges: { elementId: string; a: { x: number; y: number }; b: { x: number; y: number }; centroid: { x: number; y: number } }[] = [];
  const elementNeighbors = new Map<string, Set<string>>();
  for (const element of model.elements) {
    if (!element.id || elementIds.has(element.id)) throw new Error("Q4 topology requires unique, non-empty element IDs.");
    elementIds.add(element.id);
    if (!Array.isArray(element.nodes) || element.nodes.length !== 4 || new Set(element.nodes).size !== 4) {
      throw new Error("Q4 element " + element.id + " must contain four distinct corner nodes.");
    }
    const points = element.nodes.map(id => {
      const node = nodes.get(id);
      if (!node) throw new Error("Q4 element " + element.id + " references missing node " + id + ".");
      return node;
    });
    const canonical = [...element.nodes].sort().join("\\u0000");
    if (canonicalElements.has(canonical)) throw new Error("Q4 mesh contains duplicate element connectivity.");
    canonicalElements.add(canonical);
    let twiceArea = 0;
    for (let i = 0; i < 4; i++) {
      const a = points[i], b = points[(i + 1) % 4];
      if (a.id === b.id || Math.hypot(b.x - a.x, b.y - a.y) <= Number.EPSILON) {
        throw new Error("Q4 element " + element.id + " contains a zero-length edge.");
      }
      twiceArea += a.x * b.y - b.x * a.y;
      const key = edgeKey(a.id, b.id);
      geometricEdges.push({ elementId: element.id, a, b, centroid: {
        x: points.reduce((sum, point) => sum + point.x, 0) / 4,
        y: points.reduce((sum, point) => sum + point.y, 0) / 4
      } });
      const entry = edgeMap.get(key) ?? { nodeIds: a.id < b.id ? [a.id, b.id] as [string, string] : [b.id, a.id] as [string, string], elementIds: [] };
      entry.elementIds.push(element.id);
      edgeMap.set(key, entry);
    }
    if (!Number.isFinite(twiceArea) || Math.abs(twiceArea) <= Number.EPSILON) {
      throw new Error("Q4 element " + element.id + " has zero or invalid signed area.");
    }
    elementNeighbors.set(element.id, new Set());
  }
  const edges: Q4EdgeAdjacency[] = [];
  for (const [key, entry] of edgeMap) {
    if (entry.elementIds.length > 2) {
      throw new Error("Non-manifold Q4 edge shared by more than two elements: " + entry.nodeIds.join("–") + ".");
    }
    if (entry.elementIds.length === 2) {
      const [a, b] = entry.elementIds;
      elementNeighbors.get(a)!.add(b);
      elementNeighbors.get(b)!.add(a);
    }
    edges.push({ key, nodeIds: entry.nodeIds, elementIds: [...entry.elementIds], boundary: entry.elementIds.length === 1 });
  }
  // Recover adjacency across nonconforming interfaces whose endpoint IDs differ.
  // Positive-length collinear overlap plus opposite-side centroids identifies
  // a true shared interface, including a coarse edge adjacent to multiple fine edges.
  const xCoordinates = model.nodes.map(node => node.x), yCoordinates = model.nodes.map(node => node.y);
  const coordinateScale = Math.max(1, Math.max(...xCoordinates) - Math.min(...xCoordinates),
    Math.max(...yCoordinates) - Math.min(...yCoordinates));
  const geometricTolerance = coordinateScale * 1e-9;
  for (let i = 0; i < geometricEdges.length; i++) {
    const first = geometricEdges[i];
    const dx = first.b.x - first.a.x, dy = first.b.y - first.a.y;
    const length = Math.hypot(dx, dy);
    const ux = dx / length, uy = dy / length;
    for (let j = i + 1; j < geometricEdges.length; j++) {
      const second = geometricEdges[j];
      if (first.elementId === second.elementId || elementNeighbors.get(first.elementId)!.has(second.elementId)) continue;
      const cross = (x: number, y: number) => (x - first.a.x) * uy - (y - first.a.y) * ux;
      if (Math.abs(cross(second.a.x, second.a.y)) / length > geometricTolerance
        || Math.abs(cross(second.b.x, second.b.y)) / length > geometricTolerance) continue;
      const project = (x: number, y: number) => (x - first.a.x) * ux + (y - first.a.y) * uy;
      const projections = [project(second.a.x, second.a.y), project(second.b.x, second.b.y)];
      const overlap = Math.min(length, Math.max(...projections)) - Math.max(0, Math.min(...projections));
      if (overlap <= geometricTolerance) continue;
      const firstSide = cross(first.centroid.x, first.centroid.y) / length;
      const secondSide = cross(second.centroid.x, second.centroid.y) / length;
      if (firstSide * secondSide >= -geometricTolerance * geometricTolerance) continue;
      elementNeighbors.get(first.elementId)!.add(second.elementId);
      elementNeighbors.get(second.elementId)!.add(first.elementId);
    }
  }
  edges.sort((a, b) => a.key.localeCompare(b.key));
  const boundaryEdges = edges.filter(edge => edge.boundary);
  const interiorEdges = edges.filter(edge => !edge.boundary);
  return {
    edges,
    boundaryEdges,
    interiorEdges,
    elementNeighbors: Object.fromEntries([...elementNeighbors].map(([id, neighbors]) => [id, [...neighbors].sort()]))
  };
}

/**
 * Plans one-level refinement of marked Q4 cells and adds the minimum neighboring
 * closure required to retain a 2:1 level difference. This does not split elements.
 */
export function createQ4RefinementClosurePlan(
  model: PlaneStressQ4Model,
  markedElementIds: string[],
  refinementLevels: Record<string, number> = {}
): Q4RefinementClosurePlan {
  const topology = analyzeQ4AdaptiveTopology(model);
  const ids = new Set(model.elements.map(element => element.id));
  for (const id of Object.keys(refinementLevels)) {
    if (!ids.has(id)) throw new Error("Refinement level supplied for unknown Q4 element " + id + ".");
  }
  const levels: Record<string, number> = {};
  for (const id of ids) {
    const level = refinementLevels[id] ?? 0;
    if (!Number.isSafeInteger(level) || level < 0) throw new Error("Q4 refinement levels must be non-negative integers.");
    levels[id] = level;
  }
  for (const [id, neighbors] of Object.entries(topology.elementNeighbors)) {
    for (const neighbor of neighbors) {
      if (Math.abs(levels[id] - levels[neighbor]) > 1) {
        throw new Error("Input Q4 refinement levels are not 2:1 balanced at " + id + " / " + neighbor + ".");
      }
    }
  }
  const requested = [...new Set(markedElementIds)];
  if (requested.some(id => !ids.has(id))) throw new Error("Adaptive refinement marks an unknown Q4 element.");
  const selected = new Set(requested);
  const resulting = { ...levels };
  const queue = [...requested];
  for (const id of requested) resulting[id] = levels[id] + 1;
  while (queue.length) {
    const current = queue.shift()!;
    const currentLevel = resulting[current];
    for (const neighbor of topology.elementNeighbors[current]) {
      if (resulting[neighbor] < currentLevel - 1) {
        if (!selected.has(neighbor)) {
          selected.add(neighbor);
          resulting[neighbor] = levels[neighbor] + 1;
          queue.push(neighbor);
        }
      }
    }
  }
  const selectedElementIds = [...selected].sort();
  const closureElementIds = selectedElementIds.filter(id => !requested.includes(id));
  const maximumLevelAfterRefinement = Math.max(0, ...Object.values(resulting));
  return {
    requestedElementIds: requested.sort(),
    closureElementIds,
    selectedElementIds,
    refinementLevels: levels,
    resultingLevels: resulting,
    maximumLevelAfterRefinement,
    note: "One-level 2:1 closure plan only. No Q4 elements or nodes are split, no hanging-node constraints are generated, and loads/supports are not transferred. A conforming refinement template or validated hanging-node formulation is still required before mesh mutation."
  };
}


export type Q4AdaptiveMeshRefinementPlan = {
  marking: Q4AdaptiveRefinementPlan;
  topology: Q4AdaptiveTopology;
  closure: Q4RefinementClosurePlan;
  hangingNodes: Q4HangingNodeConstraintPlan;
  redRefinement: Q4RedRefinementPlan;
  note: string;
};

/** Connects recovery-based Dörfler marking to topology-aware 2:1 closure planning. */
export function createQ4AdaptiveMeshRefinementPlan(
  model: PlaneStressQ4Model,
  estimate: Q4StressErrorEstimate,
  targetFraction = 0.5,
  refinementLevels: Record<string, number> = {},
  criticalZones: Q4CriticalZone[] = []
): Q4AdaptiveMeshRefinementPlan {
  const marking = createQ4AdaptiveRefinementPlan(estimate, targetFraction, criticalZones);
  const topology = analyzeQ4AdaptiveTopology(model);
  const closure = createQ4RefinementClosurePlan(model, marking.selectedElementIds, refinementLevels);
  const hangingNodes = createQ4HangingNodeConstraintPlan(model, topology, closure.selectedElementIds);
  const redRefinement = createQ4RedRefinementPlan(model, closure.selectedElementIds);
  return {
    marking,
    topology,
    closure,
    hangingNodes,
    redRefinement,
    note: "Combined recovery-indicator marking, 2:1 closure, hanging-node MPC metadata, and four-child Q4 red-refinement templates. This remains planning only: the mesh is not mutated, MPC equations are not enforced, and loads/supports are not transferred."
  };
}

import type { Node2D, Q8Element2D, Q8EdgeTraction2D, Q8Model2D, Q8Support2D } from "../../domain/model";
import type { S235DICImport } from "./s235-dic";
import { createS235Q8Model } from "./s235-dic";
import { solveQ8_2D, type Q8GlobalSolveResult } from "../q8-global";

const FIXED_THICKNESS_M = 0.00305;
const EDGE_NODE_POSITIONS = [[0, 1, 4], [1, 2, 5], [2, 3, 6], [3, 0, 7]] as const;

export type Q8VerticalBoundaryAudit = {
  minX: number; maxX: number; leftNodeIds: string[]; rightNodeIds: string[];
  leftEdges: Array<{ element: string; edge: 0 | 1 | 2 | 3 }>;
  rightEdges: Array<{ element: string; edge: 0 | 1 | 2 | 3 }>;
};

export function identifyVerticalQ8BoundaryEdges(nodes: Node2D[], elements: Q8Element2D[], tolerance = 1e-10): Q8VerticalBoundaryAudit {
  if (!nodes.length || !elements.length || !(tolerance > 0) || !Number.isFinite(tolerance)) throw new Error("Vertical Q8 boundary audit requires a non-empty mesh and positive finite tolerance.");
  const xs = nodes.map(node => node.x);
  if (xs.some(x => !Number.isFinite(x))) throw new Error("Q8 boundary audit found non-finite x coordinates.");
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  if (!(maxX > minX)) throw new Error("Q8 mesh has no positive horizontal extent.");
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const leftNodeIds = nodes.filter(node => Math.abs(node.x - minX) <= tolerance).map(node => node.id).sort();
  const rightNodeIds = nodes.filter(node => Math.abs(node.x - maxX) <= tolerance).map(node => node.id).sort();
  const leftEdges: Q8VerticalBoundaryAudit["leftEdges"] = [], rightEdges: Q8VerticalBoundaryAudit["rightEdges"] = [];
  for (const element of elements) for (let edge = 0; edge < 4; edge++) {
    const edgeNodes = EDGE_NODE_POSITIONS[edge].map(position => nodeById.get(element.nodes[position]));
    if (edgeNodes.some(node => !node)) throw new Error(`Q8 element ${element.id} references a missing node during boundary audit.`);
    const edgeXs = edgeNodes.map(node => node!.x);
    if (edgeXs.every(x => Math.abs(x - minX) <= tolerance)) leftEdges.push({ element: element.id, edge: edge as 0 | 1 | 2 | 3 });
    if (edgeXs.every(x => Math.abs(x - maxX) <= tolerance)) rightEdges.push({ element: element.id, edge: edge as 0 | 1 | 2 | 3 });
  }
  return { minX, maxX, leftNodeIds, rightNodeIds, leftEdges, rightEdges };
}

const EXPECTED_LEFT = ["6:0", "12:0", "18:0", "24:0", "45:1", "46:1", "47:1", "48:1"];
const EXPECTED_RIGHT = ["285:1", "286:1", "287:1", "288:1", "317:1", "318:1", "319:1", "320:1"];
function edgeKeys(edges: Q8VerticalBoundaryAudit["leftEdges"]): string[] {
  return edges.map(edge => `${edge.element}:${edge.edge}`).sort((a, b) => {
    const [ae, ai] = a.split(":").map(Number), [be, bi] = b.split(":").map(Number);
    return ae - be || ai - bi;
  });
}
function sameKeys(actual: string[], expected: string[]): boolean {
  return JSON.stringify(actual) === JSON.stringify([...expected].sort((a, b) => {
    const [ae, ai] = a.split(":").map(Number), [be, bi] = b.split(":").map(Number);
    return ae - be || ai - bi;
  }));
}

/** Dataset-specific BC mapping verified against the article's simplified geometry and archived Q8 mesh. */
export function createS235PilotBoundary(data: S235DICImport, loadGradient = 0): {
  audit: Q8VerticalBoundaryAudit; supports: Q8Support2D[]; edgeTractions: Q8EdgeTraction2D[];
  appliedResultantN: number; loadGradient: number;
} {
  if (!Number.isFinite(loadGradient) || Math.abs(loadGradient) > 0.5) {
    throw new Error("S235 load-gradient parameter must be finite and within [-0.5, 0.5].");
  }
  const audit = identifyVerticalQ8BoundaryEdges(data.nodes, data.elements);
  if (Math.abs(audit.minX + 0.02) > 1e-10 || Math.abs(audit.maxX - 0.08) > 1e-10) throw new Error("S235 mesh horizontal extent differs from the audited simplified model [-20, 80] mm.");
  if (audit.leftEdges.length !== 8 || audit.rightEdges.length !== 8 || audit.leftNodeIds.length !== 17 || audit.rightNodeIds.length !== 17
    || !sameKeys(edgeKeys(audit.leftEdges), EXPECTED_LEFT) || !sameKeys(edgeKeys(audit.rightEdges), EXPECTED_RIGHT)) {
    throw new Error("S235 Q8 end-boundary topology differs from the audited 8-edge left/right boundary map.");
  }
  const nodeById = new Map(data.nodes.map(node => [node.id, node]));
  const leftY = audit.leftNodeIds.map(id => nodeById.get(id)!.y), rightY = audit.rightNodeIds.map(id => nodeById.get(id)!.y);
  const close = (a: number, b: number) => Math.abs(a - b) <= 1e-10;
  if (!close(Math.min(...leftY), -0.005) || !close(Math.max(...leftY), 0.025) || !close(Math.min(...rightY), 0) || !close(Math.max(...rightY), 0.02)) {
    throw new Error("S235 end-boundary vertical extents differ from the audited 30 mm clamp and 20 mm traction sections.");
  }
  const edgeLoadGeometry = audit.rightEdges.map(({ element, edge }) => {
    const elementRecord = data.elements.find(value => value.id === element);
    if (!elementRecord) throw new Error(`S235 right boundary references missing element ${element}.`);
    const edgeNodeIds = EDGE_NODE_POSITIONS[edge].map(position => elementRecord.nodes[position]);
    const edgeNodes = edgeNodeIds.map(id => nodeById.get(id));
    if (edgeNodes.some(node => !node)) throw new Error(`S235 right boundary edge ${element}:${edge} references a missing node.`);
    const ys = (edgeNodes as Node2D[]).map(node => node.y);
    const length = Math.max(...ys) - Math.min(...ys);
    const midpointY = nodeById.get(elementRecord.nodes[EDGE_NODE_POSITIONS[edge][2]])!.y;
    const centerY = (Math.min(...rightY) + Math.max(...rightY)) / 2;
    const halfHeight = (Math.max(...rightY) - Math.min(...rightY)) / 2;
    if (!(length > 0) || !(halfHeight > 0)) throw new Error("S235 right traction edge has invalid vertical geometry.");
    const normalizedPosition = (midpointY - centerY) / halfHeight;
    return { element, edge, length, normalizedPosition, rawFactor: 1 + loadGradient * normalizedPosition };
  });
  const totalLength = edgeLoadGeometry.reduce((sum, item) => sum + item.length, 0);
  const weightedFactor = edgeLoadGeometry.reduce((sum, item) => sum + item.length * item.rawFactor, 0) / totalLength;
  if (!(weightedFactor > 0)) throw new Error("S235 load-gradient profile has a non-positive resultant normalization.");
  const edgeTractions = edgeLoadGeometry.map(({ element, edge, rawFactor }) => ({
    id: `s235-right-traction-${element}-${edge}`, element, edge,
    tx: 106.26e6 * rawFactor / weightedFactor, ty: 0
  }));
  const appliedResultantN = edgeTractions.reduce((sum, traction, index) =>
    sum + traction.tx * edgeLoadGeometry[index].length * FIXED_THICKNESS_M, 0);
  return {
    audit,
    supports: audit.leftNodeIds.map(node => ({ node, ux: 0, uy: 0 })),
    edgeTractions,
    appliedResultantN,
    loadGradient
  };
}

export type S235DisplacementMetrics = { mae: number; rmse: number; normalizedL2: number | null };
function metrics(errors: number[], observed: number[]): S235DisplacementMetrics {
  const mae = errors.reduce((sum, value) => sum + Math.abs(value), 0) / errors.length;
  const rmse = Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0) / errors.length);
  const denominator = Math.sqrt(observed.reduce((sum, value) => sum + value * value, 0));
  const numerator = Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0));
  return { mae, rmse, normalizedL2: denominator > 0 ? numerator / denominator : null };
}
export type S235PilotResult = {
  boundaryAudit: Q8VerticalBoundaryAudit; solution: Q8GlobalSolveResult;
  comparison: { pointCount: number; ux: S235DisplacementMetrics; uy: S235DisplacementMetrics; combinedNormalizedL2: number | null };
};

/** Run the linear-static Q8 pilot against mesh-aligned interpolated DIC points. Plane stress is an explicit assumption. */
export function runS235Q8Pilot(data: S235DICImport, material: { E: number; nu: number; thickness: number }, formulation: "plane-stress" | "plane-strain" = "plane-stress"): S235PilotResult {
  const boundary = createS235PilotBoundary(data);
  const model: Q8Model2D = createS235Q8Model(data, material, { supports: boundary.supports, edgeTractions: boundary.edgeTractions });
  const solution = solveQ8_2D(model, formulation, { maxDof: 3000, ordering: "rcm", integrationOrder: 3, boundaryIntegrationOrder: 3 });
  const uxErrors: number[] = [], uxObserved: number[] = [], uyErrors: number[] = [], uyObserved: number[] = [];
  for (const point of data.interpolated) {
    if (!point.nodeId) throw new Error("S235 interpolated DIC point is missing its matched Q8 node ID.");
    const predicted = solution.displacement[point.nodeId];
    if (!predicted) throw new Error(`S235 solution is missing displacement for node ${point.nodeId}.`);
    uxErrors.push(predicted.ux - point.ux); uxObserved.push(point.ux);
    uyErrors.push(predicted.uy - point.uy); uyObserved.push(point.uy);
  }
  const combinedErrors = [...uxErrors, ...uyErrors], combinedObserved = [...uxObserved, ...uyObserved];
  const denominator = Math.sqrt(combinedObserved.reduce((sum, value) => sum + value * value, 0));
  const numerator = Math.sqrt(combinedErrors.reduce((sum, value) => sum + value * value, 0));
  return { boundaryAudit: boundary.audit, solution, comparison: {
    pointCount: data.interpolated.length, ux: metrics(uxErrors, uxObserved), uy: metrics(uyErrors, uyObserved),
    combinedNormalizedL2: denominator > 0 ? numerator / denominator : null
  }};
}

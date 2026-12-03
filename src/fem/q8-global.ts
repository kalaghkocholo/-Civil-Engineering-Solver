/**
 * Independent Q8 global model and sparse assembly path.
 *
 * SI units: coordinates m, E Pa, thickness m, nodal forces N,
 * edge traction/pressure Pa, and body-force density N/m^3.
 * Q8 connectivity: CCW corner nodes [1,2,3,4], then midsides [12,23,34,41].
 */
import type {
  Node2D, PlaneStressMaterial2D, Q8Element2D, Q8Model2D
} from "../domain/model";
import { computeQ8ElementMatrices, q8ShapeFunctions, q8ShapeFunctionDerivatives } from "./q8-element";
import { solveSparseCholesky } from "./sparse-cholesky";
import { computePlanarMomentBalance } from "./equilibrium";
import type { CSTFormulation } from "./plane-stress-cst";
import { assessQ8MeshQuality, type Q8MeshQualityReport } from "./q8-mesh-quality";

// Preserve the original solver-module type exports while keeping their
// canonical definitions in the engineering domain layer.
export type {
  Q8Model2D, Q8Element2D, Q8EdgeTraction2D as Q8TractionLoad2D,
  Q8EdgePressure2D as Q8PressureLoad2D, Q8BodyForce2D,
  Q8Support2D as Q8DirichletCondition2D
} from "../domain/model";

export type Q8GlobalAssembly = {
  stiffness: Map<number, number>[];
  force: number[];
  dofCount: number;
  nodeIndex: Map<string, number>;
  elementData: Map<string, {
    dofs: number[];
    nodes: [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
    material: PlaneStressMaterial2D;
    area: number;
  }>;
  externalResultant: { x: number; y: number };
  externalLoadMagnitude: number;
};
export type Q8GlobalSolveResult = {
  displacement: Record<string, { ux: number; uy: number }>;
  reactions: Record<string, { rx: number; ry: number }>;
  solver: { method: "sparse-cholesky"; relativeResidual: number; dimension: number; factorNonzeros: number };
  forceBalance: { x: number; y: number; resultant: number };
  forceBalanceReference: number;
  relativeForceBalance: number | null;
  momentBalance: ReturnType<typeof computePlanarMomentBalance>;
  freeDofResidual: number;
  dofAccounting: { nodalDofs: number; dirichletConstrainedDofs: number; solverDofs: number };
  meshQuality: Q8MeshQualityReport;
};

const GAUSS = [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)] as const;
const WEIGHTS = [5 / 9, 8 / 9, 5 / 9] as const;
const GAUSS_5 = [
  -Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3,
  -Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3,
  0,
  Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3,
  Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3
] as const;
const WEIGHTS_5 = [
  (322 - 13 * Math.sqrt(70)) / 900,
  (322 + 13 * Math.sqrt(70)) / 900,
  128 / 225,
  (322 + 13 * Math.sqrt(70)) / 900,
  (322 - 13 * Math.sqrt(70)) / 900
] as const;
const EDGE_NODES = [[0, 1, 4], [1, 2, 5], [2, 3, 6], [3, 0, 7]] as const;

function add(rows: Map<number, number>[], row: number, col: number, value: number): void {
  if (!Number.isFinite(value)) throw new Error("Q8 assembly produced a non-finite coefficient.");
  if (value === 0) return;
  const next = (rows[row].get(col) ?? 0) + value;
  if (!Number.isFinite(next)) throw new Error("Q8 assembled stiffness overflowed.");
  if (next === 0) rows[row].delete(col); else rows[row].set(col, next);
}
function norm(values: number[]): number { return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)); }
function rank3(rows: number[][]): number {
  const a = rows.map(row => [...row]); let rank = 0;
  const scale = Math.max(1, ...a.flat().map(Math.abs));
  for (let col = 0; col < 3 && rank < a.length; col++) {
    let pivot = rank;
    for (let row = rank + 1; row < a.length; row++) if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    if (Math.abs(a[pivot][col]) <= 1e-10 * scale) continue;
    [a[rank], a[pivot]] = [a[pivot], a[rank]];
    const d = a[rank][col];
    for (let j = col; j < 3; j++) a[rank][j] /= d;
    for (let row = 0; row < a.length; row++) if (row !== rank) {
      const factor = a[row][col];
      for (let j = col; j < 3; j++) a[row][j] -= factor * a[rank][j];
    }
    rank++;
  }
  return rank;
}
function validateAndIndex(model: Q8Model2D) {
  if (!model.nodes.length || !model.elements.length) throw new Error("Q8 model requires nodes and elements.");
  const nodeIndex = new Map<string, number>();
  model.nodes.forEach((node, index) => {
    if (!node.id.trim() || nodeIndex.has(node.id)) throw new Error("Q8 node IDs must be non-empty and unique.");
    if (![node.x, node.y].every(Number.isFinite)) throw new Error(`Q8 node ${node.id} has non-finite coordinates.`);
    nodeIndex.set(node.id, index);
  });
  const materials = new Map<string, PlaneStressMaterial2D>();
  for (const material of model.materials) {
    if (!material.id.trim() || materials.has(material.id)) throw new Error("Q8 material IDs must be non-empty and unique.");
    if (![material.E, material.nu, material.thickness].every(Number.isFinite)
      || material.E <= 0 || material.nu <= -1 || material.nu >= 0.5 || material.thickness <= 0) {
      throw new Error(`Q8 material ${material.id} has invalid properties.`);
    }
    materials.set(material.id, material);
  }
  const elementById = new Map<string, Q8Element2D>();
  const edgeUse = new Map<string, { count: number; midside: string; directions: string[] }>();
  const attached = new Set<string>();
  for (const element of model.elements) {
    if (!element.id.trim() || elementById.has(element.id) || new Set(element.nodes).size !== 8) {
      throw new Error("Q8 element IDs must be unique and each element must reference eight distinct nodes.");
    }
    if (!materials.has(element.material)) throw new Error(`Q8 element ${element.id} references missing material ${element.material}.`);
    for (const id of element.nodes) {
      if (!nodeIndex.has(id)) throw new Error(`Q8 element ${element.id} references missing node ${id}.`);
      attached.add(id);
    }
    for (const [a, b, mid] of EDGE_NODES) {
      const first = element.nodes[a], second = element.nodes[b], middle = element.nodes[mid];
      const key = [first, second].sort().join("|");
      const existing = edgeUse.get(key);
      if (existing) {
        if (existing.midside !== middle) {
          throw new Error(`Q8 adjacent elements do not share the same midside node on edge ${key}.`);
        }
        if (existing.directions.includes(`${first}->${second}`)) {
          throw new Error(`Q8 adjacent elements have inconsistent orientation on shared edge ${key}.`);
        }
        existing.count++;
        existing.directions.push(`${first}->${second}`);
      } else {
        edgeUse.set(key, { count: 1, midside: middle, directions: [`${first}->${second}`] });
      }
    }
    elementById.set(element.id, element);
  }
  if (attached.size !== model.nodes.length) throw new Error("Q8 model contains isolated nodes not attached to an element.");
  if ([...edgeUse.values()].some(edge => edge.count > 2)) throw new Error("Q8 topology is non-manifold: an edge belongs to more than two elements.");
  return { nodeIndex, materials, elementById, edgeUse };
}
function edgeKey(element: Q8Element2D, edge: number): string {
  const [a, b] = EDGE_NODES[edge];
  return [element.nodes[a], element.nodes[b]].sort().join("|");
}
function validateBoundaryAction(
  id: string, elementId: string, edge: number, elementById: Map<string, Q8Element2D>, edgeUse: Map<string, { count: number; midside: string; directions: string[] }>
): Q8Element2D {
  if (!id.trim() || !Number.isInteger(edge) || edge < 0 || edge > 3) throw new Error("Q8 edge action has an invalid ID or edge index.");
  const element = elementById.get(elementId);
  if (!element) throw new Error(`Q8 edge action ${id} references missing element ${elementId}.`);
  if (edgeUse.get(edgeKey(element, edge))?.count !== 1) throw new Error(`Q8 edge action ${id} must be applied to an exterior boundary edge.`);
  return element;
}
function edgeNatural(edge: number, s: number): [number, number] {
  if (edge === 0) return [s, -1];
  if (edge === 1) return [1, s];
  if (edge === 2) return [-s, 1];
  return [-1, -s];
}
function edgeTangent(nodes: readonly Node2D[], edge: number, s: number): { x: number; y: number } {
  const [xi, eta] = edgeNatural(edge, s);
  const derivatives = q8ShapeFunctionDerivatives(xi, eta);
  let dxDxi = 0, dxDeta = 0, dyDxi = 0, dyDeta = 0;
  for (let i = 0; i < 8; i++) {
    dxDxi += derivatives.dXi[i] * nodes[i].x;
    dxDeta += derivatives.dEta[i] * nodes[i].x;
    dyDxi += derivatives.dXi[i] * nodes[i].y;
    dyDeta += derivatives.dEta[i] * nodes[i].y;
  }
  if (edge === 0) return { x: dxDxi, y: dyDxi };
  if (edge === 1) return { x: dxDeta, y: dyDeta };
  if (edge === 2) return { x: -dxDxi, y: -dyDxi };
  return { x: -dxDeta, y: -dyDeta };
}
function addEdgeLoad(
  force: number[], dofs: number[], nodes: readonly Node2D[], edge: number,
  material: PlaneStressMaterial2D, tx: number, ty: number, pressure: number | undefined, integrationOrder: 3 | 5
 ): { x: number; y: number; loadMagnitude: number } {
  let resultantX = 0, resultantY = 0, loadMagnitude = 0;
  const [a, b, mid] = EDGE_NODES[edge];
  const points = integrationOrder === 3 ? GAUSS : GAUSS_5;
  const weights = integrationOrder === 3 ? WEIGHTS : WEIGHTS_5;
  for (let point = 0; point < points.length; point++) {
    const s = points[point];
    const tangent = edgeTangent(nodes, edge, s);
    const jacobian = Math.hypot(tangent.x, tangent.y);
    if (!(jacobian > 0) || !Number.isFinite(jacobian)) throw new Error("Q8 boundary edge has zero or invalid Jacobian.");
    let loadX = tx, loadY = ty;
    if (pressure !== undefined) {
      // Positive pressure is compressive: it acts opposite the outward normal.
      const normalX = tangent.y / jacobian, normalY = -tangent.x / jacobian;
      loadX = -pressure * normalX; loadY = -pressure * normalY;
    }
    const shape = [0.5 * s * (s - 1), 0.5 * s * (s + 1), 1 - s * s];
    const scale = jacobian * weights[point] * material.thickness;
    const fx = loadX * scale, fy = loadY * scale;
    for (const [local, node] of [[0, a], [1, b], [2, mid]] as const) {
      force[dofs[2 * node]] += shape[local] * fx;
      force[dofs[2 * node] + 1] += shape[local] * fy;
    }
    resultantX += fx; resultantY += fy;
    loadMagnitude += Math.hypot(loadX, loadY) * scale;
  }
  return { x: resultantX, y: resultantY, loadMagnitude };
}

export function assembleQ8GlobalSystem(
  model: Q8Model2D,
  formulation: CSTFormulation = "plane-stress",
  integrationOrder: 3 | 5 = 3,
  boundaryIntegrationOrder: 3 | 5 = 3,
  options: { allowUncertainJacobian?: boolean } = {}
): Q8GlobalAssembly {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q8 continuum formulation.");
  if ((integrationOrder !== 3 && integrationOrder !== 5) || (boundaryIntegrationOrder !== 3 && boundaryIntegrationOrder !== 5)) throw new Error("Q8 volume and boundary integration orders must be 3 or 5.");
  const { nodeIndex, materials, elementById, edgeUse } = validateAndIndex(model);
  const dofCount = 2 * model.nodes.length;
  const stiffness = Array.from({ length: dofCount }, () => new Map<number, number>());
  const force = Array(dofCount).fill(0) as number[];
  const elementData = new Map<string, Q8GlobalAssembly["elementData"] extends Map<string, infer V> ? V : never>();
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => model.nodes[nodeIndex.get(id)!]) as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
    const material = materials.get(element.material)!;
    const matrices = computeQ8ElementMatrices(nodes, material, formulation, integrationOrder, options);
    const dofs = element.nodes.flatMap(id => { const i = nodeIndex.get(id)!; return [2 * i, 2 * i + 1]; });
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) add(stiffness, dofs[i], dofs[j], matrices.stiffness[i][j]);
    elementData.set(element.id, { dofs, nodes, material, area: matrices.area });
  }
  const externalResultant = { x: 0, y: 0 };
  let externalLoadMagnitude = 0;
  const tractionIds = new Set<string>();
  for (const action of model.edgeTractions ?? []) {
    if (tractionIds.has(action.id) || ![action.tx, action.ty].every(Number.isFinite)) throw new Error("Q8 traction IDs must be unique and components finite.");
    tractionIds.add(action.id);
    const element = validateBoundaryAction(action.id, action.element, action.edge, elementById, edgeUse);
    const data = elementData.get(element.id)!;
    const result = addEdgeLoad(force, data.dofs, data.nodes, action.edge, data.material, action.tx, action.ty, undefined, boundaryIntegrationOrder);
    externalResultant.x += result.x; externalResultant.y += result.y;
    externalLoadMagnitude += result.loadMagnitude;
  }
  const pressureIds = new Set<string>();
  for (const action of model.edgePressures ?? []) {
    if (pressureIds.has(action.id) || !Number.isFinite(action.pressure)) throw new Error("Q8 pressure IDs must be unique and pressure finite.");
    pressureIds.add(action.id);
    const element = validateBoundaryAction(action.id, action.element, action.edge, elementById, edgeUse);
    const data = elementData.get(element.id)!;
    const result = addEdgeLoad(force, data.dofs, data.nodes, action.edge, data.material, 0, 0, action.pressure, boundaryIntegrationOrder);
    externalResultant.x += result.x; externalResultant.y += result.y;
    externalLoadMagnitude += result.loadMagnitude;
  }
  const bodyIds = new Set<string>();
  for (const action of model.bodyForces ?? []) {
    if (!action.id.trim() || bodyIds.has(action.id) || ![action.bx, action.by].every(Number.isFinite)) {
      throw new Error("Q8 body-force IDs must be unique and density components finite.");
    }
    bodyIds.add(action.id);
    const data = elementData.get(action.element);
    if (!data) throw new Error(`Q8 body force ${action.id} references missing element ${action.element}.`);
    // The element kernel stores its selected quadrature points; for this load
    // vector use the same tensor Gauss rule and isoparametric Jacobian.
    const points = integrationOrder === 3
      ? GAUSS.map((xi, i) => GAUSS.map((eta, j) => ({ xi, eta, weight: WEIGHTS[i] * WEIGHTS[j] }))).flat()
      : gauss5Points();
    for (const point of points) {
      const shape = q8ShapeFunctions(point.xi, point.eta);
      const { determinantJ } = q8Jacobian(data.nodes, point.xi, point.eta);
      const scale = determinantJ * point.weight * data.material.thickness;
      for (let i = 0; i < 8; i++) {
        const dof = data.dofs[2 * i];
        force[dof] += shape[i] * action.bx * scale;
        force[dof + 1] += shape[i] * action.by * scale;
      }
    }
    externalResultant.x += data.area * data.material.thickness * action.bx;
    externalResultant.y += data.area * data.material.thickness * action.by;
    externalLoadMagnitude += Math.hypot(action.bx, action.by) * data.area * data.material.thickness;
  }
  for (const load of model.loads) {
    const dof = nodeIndex.get(load.node);
    if (dof === undefined || ![load.fx, load.fy].every(Number.isFinite)) throw new Error("Q8 nodal load references a missing node or has non-finite force.");
    force[2 * dof] += load.fx; force[2 * dof + 1] += load.fy;
    externalResultant.x += load.fx; externalResultant.y += load.fy;
    externalLoadMagnitude += Math.hypot(load.fx, load.fy);
  }
  if (force.some(value => !Number.isFinite(value))) throw new Error("Q8 global force vector contains non-finite values.");
  if (!Number.isFinite(externalLoadMagnitude)) throw new Error("Q8 external load magnitude overflowed to a non-finite value.");
  return { stiffness, force, dofCount, nodeIndex, elementData, externalResultant, externalLoadMagnitude };
}

function gauss5Points(): { xi: number; eta: number; weight: number }[] {
  const outer = Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3;
  const inner = Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3;
  const x = [-outer, -inner, 0, inner, outer];
  const wo = (322 - 13 * Math.sqrt(70)) / 900, wi = (322 + 13 * Math.sqrt(70)) / 900;
  const w = [wo, wi, 128 / 225, wi, wo];
  return x.flatMap((xi, i) => x.map((eta, j) => ({ xi, eta, weight: w[i] * w[j] })));
}
function q8Jacobian(nodes: readonly Node2D[], xi: number, eta: number): { determinantJ: number } {
  const derivatives = q8ShapeFunctionDerivatives(xi, eta);
  let dxDxi = 0, dxDeta = 0, dyDxi = 0, dyDeta = 0;
  for (let i = 0; i < 8; i++) {
    dxDxi += derivatives.dXi[i] * nodes[i].x;
    dxDeta += derivatives.dEta[i] * nodes[i].x;
    dyDxi += derivatives.dXi[i] * nodes[i].y;
    dyDeta += derivatives.dEta[i] * nodes[i].y;
  }
  const determinantJ = dxDxi * dyDeta - dxDeta * dyDxi;
  if (!(determinantJ > 0) || !Number.isFinite(determinantJ)) throw new Error("Q8 body-force mapping has a non-positive Jacobian.");
  return { determinantJ };
}
function checkRigidRestraints(model: Q8Model2D, assembly: Q8GlobalAssembly, prescribed: Map<number, number>): void {
  const parent = model.nodes.map((_, i) => i);
  const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
  for (const element of model.elements) {
    const ids = element.nodes.map(id => assembly.nodeIndex.get(id)!);
    for (let i = 1; i < ids.length; i++) { const a = find(ids[0]), b = find(ids[i]); if (a !== b) parent[b] = a; }
  }
  const components = new Map<number, number[]>();
  model.nodes.forEach((_, i) => { const root = find(i); components.set(root, [...(components.get(root) ?? []), i]); });
  for (const indices of components.values()) {
    const set = new Set(indices);
    const cx = indices.reduce((sum, i) => sum + model.nodes[i].x, 0) / indices.length;
    const cy = indices.reduce((sum, i) => sum + model.nodes[i].y, 0) / indices.length;
    const length = Math.max(Math.hypot(
      Math.max(...indices.map(i => model.nodes[i].x)) - Math.min(...indices.map(i => model.nodes[i].x)),
      Math.max(...indices.map(i => model.nodes[i].y)) - Math.min(...indices.map(i => model.nodes[i].y))
    ), Number.MIN_VALUE);
    const rows: number[][] = [];
    for (const support of model.supports) {
      const index = assembly.nodeIndex.get(support.node)!;
      if (!set.has(index)) continue;
      if (prescribed.has(2 * index)) rows.push([1, 0, -(model.nodes[index].y - cy) / length]);
      if (prescribed.has(2 * index + 1)) rows.push([0, 1, (model.nodes[index].x - cx) / length]);
    }
    if (rank3(rows) < 3) throw new Error("Insufficient prescribed displacements to suppress all three rigid-body modes in a Q8 connected component.");
  }
}
function multiply(rows: Map<number, number>[], vector: number[]): number[] {
  return rows.map(row => { let sum = 0; for (const [col, value] of row) sum += value * vector[col]; return sum; });
}

export function solveQ8_2D(
  model: Q8Model2D,
  formulation: CSTFormulation = "plane-stress",
  options: { integrationOrder?: 3 | 5; boundaryIntegrationOrder?: 3 | 5; ordering?: "natural" | "rcm" | "minimum-degree"; maxDof?: number; allowUncertainJacobian?: boolean } = {}
): Q8GlobalSolveResult {
  const maxDof = options.maxDof ?? 4000;
  if (!Number.isInteger(maxDof) || maxDof < 1) throw new Error("Q8 maxDof must be a positive integer.");
  if (2 * model.nodes.length > maxDof) throw new Error("Q8 global DOF limit exceeded before assembly.");
  const meshQuality = assessQ8MeshQuality(model);
  if (meshQuality.jacobianStatus === "invalid") throw new Error("Q8 mesh contains an element with a non-positive Jacobian; solve was blocked.");
  if (meshQuality.jacobianStatus === "uncertain" && !options.allowUncertainJacobian) throw new Error("Q8 mesh Jacobian positivity could not be certified; refine the geometry or explicitly allow uncertain Jacobians.");
  const assembly = assembleQ8GlobalSystem(
    model, formulation, options.integrationOrder ?? 3, options.boundaryIntegrationOrder ?? 3,
    { allowUncertainJacobian: options.allowUncertainJacobian }
  );
  const prescribed = new Map<number, number>();
  const supportNodes = new Set<string>();
  for (const support of model.supports) {
    const index = assembly.nodeIndex.get(support.node);
    if (index === undefined || supportNodes.has(support.node)) throw new Error("Q8 supports must reference existing nodes and be unique per node.");
    supportNodes.add(support.node);
    for (const [offset, value] of [[0, support.ux], [1, support.uy]] as const) if (value !== null) {
      if (!Number.isFinite(value)) throw new Error("Q8 prescribed displacements must be finite or null.");
      prescribed.set(2 * index + offset, value);
    }
  }
  checkRigidRestraints(model, assembly, prescribed);
  const fixed = new Map(prescribed);
  const free = Array.from({ length: assembly.dofCount }, (_, i) => i).filter(i => !fixed.has(i));
  const rhs = free.map(row => assembly.force[row] - [...fixed].reduce((sum, [col, value]) =>
    sum + (assembly.stiffness[row].get(col) ?? 0) * value, 0));
  const reduced: Map<number, number>[] = Array.from({ length: free.length }, () => new Map<number, number>());
  const freeIndex = new Map(free.map((dof, index) => [dof, index]));
  for (let i = 0; i < free.length; i++) {
    const globalRow = free[i];
    for (const [globalCol, value] of assembly.stiffness[globalRow]) {
      const j = freeIndex.get(globalCol);
      if (j !== undefined && j <= i) reduced[i].set(j, value);
    }
  }
  const solved = free.length === 0
    ? { solution: [] as number[], relativeResidual: 0, dimension: 0, factorNonzeros: 0 }
    : solveSparseCholesky(reduced, rhs, {
      maxDimension: options.maxDof ?? 4000,
      ordering: options.ordering ?? "rcm"
    });
  const u = Array(assembly.dofCount).fill(0) as number[];
  fixed.forEach((value, dof) => { u[dof] = value; });
  free.forEach((dof, index) => { u[dof] = solved.solution[index]; });
  const internal = multiply(assembly.stiffness, u);
  const residual = internal.map((value, i) => value - assembly.force[i]);
  const freeDofResidual = norm(free.map(dof => residual[dof]));
  const displacement: Q8GlobalSolveResult["displacement"] = {};
  const reactions: Q8GlobalSolveResult["reactions"] = {};
  model.nodes.forEach((node, index) => {
    const x = 2 * index, y = x + 1;
    displacement[node.id] = { ux: u[x], uy: u[y] };
    reactions[node.id] = { rx: fixed.has(x) ? residual[x] : 0, ry: fixed.has(y) ? residual[y] : 0 };
  });
  const reactionX = Object.values(reactions).reduce((sum, r) => sum + r.rx, 0);
  const reactionY = Object.values(reactions).reduce((sum, r) => sum + r.ry, 0);
  const forceBalance = {
    x: reactionX + assembly.externalResultant.x,
    y: reactionY + assembly.externalResultant.y,
    resultant: Math.hypot(reactionX + assembly.externalResultant.x, reactionY + assembly.externalResultant.y)
  };
  const reactionMagnitude = Object.values(reactions).reduce(
    (sum, reaction) => sum + Math.hypot(reaction.rx, reaction.ry), 0
  );
  const forceBalanceReference = assembly.externalLoadMagnitude > 0
    ? assembly.externalLoadMagnitude
    : reactionMagnitude;
  const relativeForceBalance = forceBalanceReference > 0
    ? forceBalance.resultant / forceBalanceReference
    : (forceBalance.resultant === 0 ? 0 : Number.MAX_SAFE_INTEGER);
  const momentBalance = computePlanarMomentBalance(model.nodes, assembly.force, residual);
  return {
    displacement, reactions,
    solver: { method: "sparse-cholesky", relativeResidual: solved.relativeResidual, dimension: solved.dimension, factorNonzeros: solved.factorNonzeros },
    forceBalance, forceBalanceReference, relativeForceBalance,
    momentBalance, freeDofResidual,
    dofAccounting: { nodalDofs: assembly.dofCount, dirichletConstrainedDofs: fixed.size, solverDofs: free.length },
    meshQuality
  };
}

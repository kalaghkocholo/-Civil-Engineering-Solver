/**
 * Sparse Jacobi-preconditioned conjugate-gradient solver for 2D plane-stress CST.
 *
 * The global stiffness is stored as row maps; no dense global matrix is allocated.
 * This is an SPD iterative backend for verified linear-elastic models, not a
 * general indefinite-system solver. A rigid-body restraint rank check is applied
 * per connected component before iteration.
 */
import type { Node2D, PlaneStressCSTModel, PlaneStressMaterial2D } from "../domain/model";
import { computePlanarMomentBalance } from "./equilibrium";
import { computeCSTElementMatrices, type CSTFormulation, type PlaneStressCSTResult } from "./plane-stress-cst";
import { assessCSTResourceBudget, CST_DEFAULT_WORKING_SET_BUDGET_BYTES, CSTResourceLimitError } from "./cst-resource-budget";

export const MAX_SPARSE_CST_DOF = 10_000;

export type SparseCSTOptions = {
  tolerance?: number;
  maxIterations?: number;
  /** Per-solve admission budget; defaults to the TypeScript CST engine policy ceiling. */
  maxMemoryBytes?: number;
};

export type SparsePlaneStressCSTResult = PlaneStressCSTResult & {
  solver: {
    method: "jacobi-preconditioned-conjugate-gradient";
    iterations: number;
    relativeResidual: number;
  };
};

type SparseRows = Map<number, number>[];

function addEntry(rows: SparseRows, row: number, column: number, value: number): void {
  if (value === 0) return;
  const current = rows[row].get(column) ?? 0;
  const next = current + value;
  if (!Number.isFinite(next)) throw new Error("Sparse stiffness assembly produced a non-finite coefficient.");
  if (next === 0) rows[row].delete(column);
  else rows[row].set(column, next);
}

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function vectorNorm(vector: number[]): number {
  return Math.sqrt(dot(vector, vector));
}

function rank3(rows: number[][]): number {
  const matrix = rows.map(row => [...row]);
  const scale = Math.max(1, ...matrix.flat().map(Math.abs));
  let rank = 0;
  for (let column = 0; column < 3 && rank < matrix.length; column++) {
    let pivot = rank;
    for (let row = rank + 1; row < matrix.length; row++) {
      if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row;
    }
    if (Math.abs(matrix[pivot][column]) <= 1e-10 * scale) continue;
    [matrix[rank], matrix[pivot]] = [matrix[pivot], matrix[rank]];
    const diagonal = matrix[rank][column];
    for (let j = column; j < 3; j++) matrix[rank][j] /= diagonal;
    for (let row = 0; row < matrix.length; row++) {
      if (row === rank) continue;
      const factor = matrix[row][column];
      for (let j = column; j < 3; j++) matrix[row][j] -= factor * matrix[rank][j];
    }
    rank++;
  }
  return rank;
}

function validateRigidBodyRestraints(
  model: PlaneStressCSTModel,
  nodeIndex: Map<string, number>,
  prescribed: Map<number, number>
): void {
  const parent = model.nodes.map((_, index) => index);
  const find = (value: number): number => {
    while (parent[value] !== value) {
      parent[value] = parent[parent[value]];
      value = parent[value];
    }
    return value;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a), rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };
  const attached = new Set<string>();
  for (const element of model.elements) {
    const first = nodeIndex.get(element.nodes[0])!;
    for (const id of element.nodes) {
      const index = nodeIndex.get(id)!;
      attached.add(id);
      union(first, index);
    }
  }
  if (attached.size !== model.nodes.length) {
    throw new Error("Sparse CST model contains isolated nodes that are not connected to an element.");
  }

  const components = new Map<number, number[]>();
  model.nodes.forEach((_, index) => {
    const root = find(index);
    components.set(root, [...(components.get(root) ?? []), index]);
  });
  for (const indices of components.values()) {
    const indexSet = new Set(indices);
    // Scale and origin must be local to each connected body. A global mesh
    // extent or absolute coordinate origin can make a small, distant body
    // appear rank-deficient even when its supports remove all rigid modes.
    const centerX = indices.reduce((sum, index) => sum + model.nodes[index].x, 0) / indices.length;
    const centerY = indices.reduce((sum, index) => sum + model.nodes[index].y, 0) / indices.length;
    const spanX = Math.max(...indices.map(index => model.nodes[index].x)) - Math.min(...indices.map(index => model.nodes[index].x));
    const spanY = Math.max(...indices.map(index => model.nodes[index].y)) - Math.min(...indices.map(index => model.nodes[index].y));
    const characteristicLength = Math.max(Math.hypot(spanX, spanY), Number.MIN_VALUE);
    const rigidRows: number[][] = [];
    for (const support of model.supports) {
      const index = nodeIndex.get(support.node)!;
      if (!indexSet.has(index)) continue;
      const node = model.nodes[index];
      const ux = 2 * index, uy = ux + 1;
      if (prescribed.has(ux)) rigidRows.push([1, 0, -(node.y - centerY) / characteristicLength]);
      if (prescribed.has(uy)) rigidRows.push([0, 1, (node.x - centerX) / characteristicLength]);
    }
    if (rank3(rigidRows) < 3) {
      throw new Error("Insufficient prescribed displacements to suppress all rigid-body modes in a connected component.");
    }
  }
}

function pcg(
  multiply: (vector: number[]) => number[],
  rhs: number[],
  diagonal: number[],
  tolerance: number,
  maxIterations: number
): { solution: number[]; iterations: number; relativeResidual: number } {
  const n = rhs.length;
  if (n === 0) return { solution: [], iterations: 0, relativeResidual: 0 };
  if (diagonal.length !== n || diagonal.some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error("Sparse reduced stiffness has a non-positive or non-finite diagonal; the model may contain a mechanism.");
  }
  const rhsNorm = vectorNorm(rhs);
  if (rhsNorm === 0) return { solution: Array(n).fill(0), iterations: 0, relativeResidual: 0 };

  const solution = Array(n).fill(0) as number[];
  let residual = [...rhs];
  let z = residual.map((value, index) => value / diagonal[index]);
  let direction = [...z];
  let rho = dot(residual, z);
  if (!(rho > 0) || !Number.isFinite(rho)) throw new Error("Sparse PCG preconditioner breakdown.");

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const product = multiply(direction);
    const curvature = dot(direction, product);
    if (!(curvature > 0) || !Number.isFinite(curvature)) {
      throw new Error("Sparse PCG detected a non-positive stiffness direction; check mechanisms, constraints and element quality.");
    }
    const alpha = rho / curvature;
    for (let i = 0; i < n; i++) {
      solution[i] += alpha * direction[i];
      residual[i] -= alpha * product[i];
    }
    const relativeResidual = vectorNorm(residual) / rhsNorm;
    if (!Number.isFinite(relativeResidual)) throw new Error("Sparse PCG residual became non-finite.");
    if (relativeResidual <= tolerance) {
      const productAtSolution = multiply(solution);
      const trueResidual = rhs.map((value, index) => value - productAtSolution[index]);
      const trueRelativeResidual = vectorNorm(trueResidual) / rhsNorm;
      if (trueRelativeResidual <= tolerance) {
        return { solution, iterations: iteration, relativeResidual: trueRelativeResidual };
      }
      // Residual replacement prevents recursive-residual drift from being
      // mistaken for convergence on ill-conditioned finite-element systems.
      residual = trueResidual;
      z = residual.map((value, index) => value / diagonal[index]);
      direction = [...z];
      rho = dot(residual, z);
      if (!(rho > 0) || !Number.isFinite(rho)) {
        throw new Error("Sparse PCG residual-replacement breakdown.");
      }
      continue;
    }

    z = residual.map((value, index) => value / diagonal[index]);
    const nextRho = dot(residual, z);
    if (!(nextRho > 0) || !Number.isFinite(nextRho)) {
      throw new Error("Sparse PCG lost positive definiteness during iteration.");
    }
    const beta = nextRho / rho;
    direction = z.map((value, index) => value + beta * direction[index]);
    rho = nextRho;
  }
  const finalProduct = multiply(solution);
  const finalTrueResidual = rhs.map((value, index) => value - finalProduct[index]);
  const finalRelative = vectorNorm(finalTrueResidual) / rhsNorm;
  throw new Error(`Sparse PCG did not converge in ${maxIterations} iterations (relative residual ${finalRelative.toExponential(3)}; tolerance ${tolerance}).`);
}

export function solveCST2DSparse(
  model: PlaneStressCSTModel,
  formulation: CSTFormulation = "plane-stress",
  options: SparseCSTOptions = {}
): SparsePlaneStressCSTResult {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported CST formulation.");
  if (model.nodes.length === 0 || model.elements.length === 0) {
    throw new Error("Sparse plane-stress model requires nodes and CST elements.");
  }
  const dofCount = 2 * model.nodes.length;
  if (dofCount > MAX_SPARSE_CST_DOF) {
    throw new Error(`Sparse CST solver limit exceeded: ${dofCount} DOFs supplied; maximum is ${MAX_SPARSE_CST_DOF}.`);
  }
  const resourceBudget = assessCSTResourceBudget(model, {
    maxDof: MAX_SPARSE_CST_DOF,
    maxMemoryBytes: options.maxMemoryBytes ?? CST_DEFAULT_WORKING_SET_BUDGET_BYTES
  });
  if (resourceBudget.status !== "within-budget") throw new CSTResourceLimitError(resourceBudget);
  const tolerance = options.tolerance ?? 1e-10;
  const maxIterations = options.maxIterations ?? Math.min(20_000, Math.max(500, dofCount * 10));
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance >= 1
    || !Number.isInteger(maxIterations) || maxIterations < 1) {
    throw new Error("Sparse solver tolerance must be in (0,1) and maxIterations must be a positive integer.");
  }

  const nodeIndex = new Map<string, number>();
  model.nodes.forEach((node, index) => {
    if (!node.id.trim() || nodeIndex.has(node.id)) throw new Error("Sparse CST node IDs must be non-empty and unique.");
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) throw new Error(`Node ${node.id} has non-finite coordinates.`);
    nodeIndex.set(node.id, index);
  });
  const materials = new Map<string, PlaneStressMaterial2D>();
  for (const material of model.materials) {
    if (!material.id.trim() || materials.has(material.id)) throw new Error("Sparse CST material IDs must be non-empty and unique.");
    if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
      || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
      throw new Error(`Material ${material.id} has invalid plane-stress properties.`);
    }
    materials.set(material.id, material);
  }

  const stiffness: SparseRows = Array.from({ length: dofCount }, () => new Map<number, number>());
  const force = Array(dofCount).fill(0) as number[];
  const elementMatrices = new Map<string, { dofs: number[]; B: number[][]; D: number[][]; area: number }>();
  const elementIds = new Set<string>();
  for (const element of model.elements) {
    if (!element.id.trim() || elementIds.has(element.id)) throw new Error("Sparse CST element IDs must be non-empty and unique.");
    elementIds.add(element.id);
    if (new Set(element.nodes).size !== 3) throw new Error(`CST element ${element.id} must reference three distinct nodes.`);
    const material = materials.get(element.material);
    if (!material) throw new Error(`CST element ${element.id} references missing material ${element.material}.`);
    const indices = element.nodes.map(id => {
      const index = nodeIndex.get(id);
      if (index === undefined) throw new Error(`CST element ${element.id} references missing node ${id}.`);
      return index;
    });
    const elementNodes = indices.map(index => model.nodes[index]) as [Node2D, Node2D, Node2D];
    const matrices = computeCSTElementMatrices(elementNodes, material, formulation);
    const dofs = indices.flatMap(index => [2 * index, 2 * index + 1]);
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) addEntry(stiffness, dofs[i], dofs[j], matrices.stiffness[i][j]);
    }
    elementMatrices.set(element.id, { dofs, B: matrices.B, D: matrices.D, area: matrices.area });
  }

  const elementById = new Map(model.elements.map(element => [element.id, element]));
  const tractionIds = new Set<string>();
  let edgeTractionResultantX = 0;
  let edgeTractionResultantY = 0;
  let bodyForceResultantX = 0;
  let bodyForceResultantY = 0;
  const edgeNodePairs = [[0, 1], [1, 2], [2, 0]] as const;
  for (const traction of model.edgeTractions ?? []) {
    if (!traction.id.trim() || tractionIds.has(traction.id)) {
      throw new Error("Sparse CST edge-traction IDs must be non-empty and unique.");
    }
    tractionIds.add(traction.id);
    if (!Number.isInteger(traction.edge) || traction.edge < 0 || traction.edge > 2
      || !Number.isFinite(traction.tx) || !Number.isFinite(traction.ty)) {
      throw new Error(`Edge traction ${traction.id} has invalid edge index or non-finite components.`);
    }
    const element = elementById.get(traction.element);
    if (!element) throw new Error(`Edge traction ${traction.id} references missing element ${traction.element}.`);
    const [localA, localB] = edgeNodePairs[traction.edge];
    const indexA = nodeIndex.get(element.nodes[localA])!;
    const indexB = nodeIndex.get(element.nodes[localB])!;
    const nodeA = model.nodes[indexA], nodeB = model.nodes[indexB];
    const edgeLength = Math.hypot(nodeB.x - nodeA.x, nodeB.y - nodeA.y);
    if (!(edgeLength > 0) || !Number.isFinite(edgeLength)) {
      throw new Error(`Edge traction ${traction.id} is applied to a zero-length edge.`);
    }
    const thickness = materials.get(element.material)!.thickness;
    const scale = edgeLength * thickness / 2;
    force[2 * indexA] += scale * traction.tx;
    force[2 * indexA + 1] += scale * traction.ty;
    force[2 * indexB] += scale * traction.tx;
    force[2 * indexB + 1] += scale * traction.ty;
    edgeTractionResultantX += edgeLength * thickness * traction.tx;
    edgeTractionResultantY += edgeLength * thickness * traction.ty;
  }

  const bodyForceIds = new Set<string>();
  for (const bodyForce of model.bodyForces ?? []) {
    if (!bodyForce.id.trim() || bodyForceIds.has(bodyForce.id)) {
      throw new Error("Sparse CST body-force IDs must be non-empty and unique.");
    }
    bodyForceIds.add(bodyForce.id);
    if (!Number.isFinite(bodyForce.bx) || !Number.isFinite(bodyForce.by)) {
      throw new Error(`Body force ${bodyForce.id} has non-finite density components.`);
    }
    const element = elementById.get(bodyForce.element);
    if (!element) throw new Error(`Body force ${bodyForce.id} references missing element ${bodyForce.element}.`);
    const data = elementMatrices.get(element.id)!;
    const thickness = materials.get(element.material)!.thickness;
    const totalScale = thickness * data.area;
    const nodalScale = totalScale / 3;
    for (const nodeId of element.nodes) {
      const index = nodeIndex.get(nodeId)!;
      force[2 * index] += nodalScale * bodyForce.bx;
      force[2 * index + 1] += nodalScale * bodyForce.by;
    }
    bodyForceResultantX += totalScale * bodyForce.bx;
    bodyForceResultantY += totalScale * bodyForce.by;
  }

  for (const load of model.loads) {
    const index = nodeIndex.get(load.node);
    if (index === undefined) throw new Error(`Load references missing node ${load.node}.`);
    if (!Number.isFinite(load.fx) || !Number.isFinite(load.fy)) throw new Error("Sparse CST nodal loads must be finite.");
    force[2 * index] += load.fx;
    force[2 * index + 1] += load.fy;
  }

  const prescribed = new Map<number, number>();
  const supportNodes = new Set<string>();
  for (const support of model.supports) {
    const index = nodeIndex.get(support.node);
    if (index === undefined) throw new Error(`Support references missing node ${support.node}.`);
    if (supportNodes.has(support.node)) throw new Error(`Duplicate support definition for node ${support.node}.`);
    supportNodes.add(support.node);
    for (const [offset, value] of [[0, support.ux], [1, support.uy]] as const) {
      if (value !== null) {
        if (!Number.isFinite(value)) throw new Error("Sparse CST prescribed displacements must be finite or null.");
        prescribed.set(2 * index + offset, value);
      }
    }
  }
  validateRigidBodyRestraints(model, nodeIndex, prescribed);

  const free = Array.from({ length: dofCount }, (_, index) => index).filter(index => !prescribed.has(index));
  const freeIndex = new Map(free.map((dof, index) => [dof, index]));
  const rhs = free.map(row => {
    let value = force[row];
    for (const [column, displacement] of prescribed) value -= (stiffness[row].get(column) ?? 0) * displacement;
    return value;
  });
  const diagonal = free.map(dof => stiffness[dof].get(dof) ?? 0);
  const multiply = (vector: number[]) => free.map(dof => {
    let value = 0;
    for (const [column, coefficient] of stiffness[dof]) {
      const index = freeIndex.get(column);
      if (index !== undefined) value += coefficient * vector[index];
    }
    return value;
  });
  const solved = pcg(multiply, rhs, diagonal, tolerance, maxIterations);
  const displacement = Array(dofCount).fill(0) as number[];
  prescribed.forEach((value, dof) => { displacement[dof] = value; });
  free.forEach((dof, index) => { displacement[dof] = solved.solution[index]; });

  const internal = stiffness.map(row => {
    let value = 0;
    for (const [column, coefficient] of row) value += coefficient * displacement[column];
    return value;
  });
  const residual = internal.map((value, index) => value - force[index]);
  const displacementByNode: PlaneStressCSTResult["displacement"] = {};
  const reactions: PlaneStressCSTResult["reactions"] = {};
  model.nodes.forEach((node, index) => {
    const ux = 2 * index, uy = ux + 1;
    displacementByNode[node.id] = { ux: displacement[ux], uy: displacement[uy] };
    reactions[node.id] = {
      rx: prescribed.has(ux) ? residual[ux] : 0,
      ry: prescribed.has(uy) ? residual[uy] : 0
    };
  });

  const elements: PlaneStressCSTResult["elements"] = {};
  for (const element of model.elements) {
    const data = elementMatrices.get(element.id)!;
    const ue = data.dofs.map(dof => displacement[dof]);
    const strain = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 6; j++) strain[i] += data.B[i][j] * ue[j];
    }
    const stress = data.D.map(row => row.reduce((sum, value, index) => sum + value * strain[index], 0));
    const [sx, sy, txy] = stress;
    const sz = formulation === "plane-strain" ? materials.get(element.material)!.nu * (sx + sy) : 0;
    const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
    elements[element.id] = {
      area: data.area,
      strain: { ex: strain[0], ey: strain[1], gammaXY: strain[2] },
      stress: { sx, sy, txy, sz },
      vonMises
    };
  }

  const appliedX = model.loads.reduce((sum, load) => sum + load.fx, 0) + edgeTractionResultantX + bodyForceResultantX;
  const appliedY = model.loads.reduce((sum, load) => sum + load.fy, 0) + edgeTractionResultantY + bodyForceResultantY;
  const reactionX = Object.values(reactions).reduce((sum, value) => sum + value.rx, 0);
  const reactionY = Object.values(reactions).reduce((sum, value) => sum + value.ry, 0);
  const balanceX = reactionX + appliedX;
  const balanceY = reactionY + appliedY;
  const momentBalance = computePlanarMomentBalance(model.nodes, force, residual);
  return {
    displacement: displacementByNode,
    reactions,
    elements,
    maxDisplacement: Math.max(0, ...Object.values(displacementByNode).map(value => Math.hypot(value.ux, value.uy))),
    freeDofResidual: vectorNorm(free.map(dof => residual[dof])),
    forceBalance: { x: balanceX, y: balanceY, resultant: Math.hypot(balanceX, balanceY) },
    momentBalance,
    solver: { method: "jacobi-preconditioned-conjugate-gradient", iterations: solved.iterations, relativeResidual: solved.relativeResidual }
  };
}


export function solvePlaneStressCSTSparse(
  model: PlaneStressCSTModel, options: SparseCSTOptions = {}
): SparsePlaneStressCSTResult {
  return solveCST2DSparse(model, "plane-stress", options);
}

export function solvePlaneStrainCSTSparse(
  model: PlaneStressCSTModel, options: SparseCSTOptions = {}
): SparsePlaneStressCSTResult {
  return solveCST2DSparse(model, "plane-strain", options);
}

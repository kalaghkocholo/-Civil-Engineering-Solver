/**
 * Small-model 2D plane-stress CST finite-element kernel.
 *
 * SI units: coordinates [m], E [Pa], thickness [m], loads [N],
 * displacements [m], strains [-], stresses [Pa].
 *
 * Three-node linear triangles have constant in-element strain/stress.
 * Dense assembly is limited to 300 global DOFs and is a verification kernel,
 * not a production-scale general-purpose FEM solver.
 */
import type {
  Node2D,
  PlaneStressCSTModel,
  PlaneStressMaterial2D
} from "../domain/model";
import { computePlanarMomentBalance } from "./equilibrium";
import { computePlanarMomentBalance } from "./equilibrium";

export const MAX_CST_DENSE_DOF = 300;
type Matrix = number[][];
export type CSTFormulation = "plane-stress" | "plane-strain";

export type CSTElementMatrices = {
  area: number;
  B: Matrix;
  D: Matrix;
  stiffness: Matrix;
};

export type PlaneStressCSTResult = {
  displacement: Record<string, { ux: number; uy: number }>;
  reactions: Record<string, { rx: number; ry: number }>;
  elements: Record<string, {
    area: number;
    strain: { ex: number; ey: number; gammaXY: number };
    stress: { sx: number; sy: number; txy: number; sz?: number };
    vonMises: number;
  }>;
  maxDisplacement: number;
  freeDofResidual: number;
  forceBalance: { x: number; y: number; resultant: number };
  momentBalance: { appliedMoment: number; nodalResidualMoment: number; residual: number };
};

const finite = (value: number) => Number.isFinite(value);

export function getCSTConstitutiveMatrix(material: PlaneStressMaterial2D, formulation: CSTFormulation = "plane-stress"): Matrix {
  const { E, nu } = material;
  if (formulation === "plane-strain") {
    const factor = E / ((1 + nu) * (1 - 2 * nu));
    return [
      [factor * (1 - nu), factor * nu, 0],
      [factor * nu, factor * (1 - nu), 0],
      [0, 0, factor * (1 - 2 * nu) / 2]
    ];
  }
  const factor = E / (1 - nu * nu);
  return [
    [factor, factor * nu, 0],
    [factor * nu, factor, 0],
    [0, 0, factor * (1 - nu) / 2]
  ];
}

export function computeCSTElementMatrices(
  nodes: [Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress"
): CSTElementMatrices {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") {
    throw new Error("Unsupported CST formulation.");
  }
  if (!finite(material.E) || material.E <= 0
    || !finite(material.nu) || material.nu <= -1 || material.nu >= 0.5
    || !finite(material.thickness) || material.thickness <= 0) {
    throw new Error("CST material requires E > 0, thickness > 0 and -1 < nu < 0.5.");
  }
  for (const node of nodes) {
    if (!finite(node.x) || !finite(node.y)) {
      throw new Error("CST element coordinates must be finite.");
    }
  }

  const [n1, n2, n3] = nodes;
  // Use a local-origin cross product to avoid cancellation from large global coordinates.
  const twiceSignedArea =
    (n2.x - n1.x) * (n3.y - n1.y) -
    (n2.y - n1.y) * (n3.x - n1.x);
  const area = Math.abs(twiceSignedArea) / 2;
  if (!(area > 0) || !finite(area)) {
    throw new Error("CST element has zero or invalid area; check node coordinates.");
  }

  const b = [n2.y - n3.y, n3.y - n1.y, n1.y - n2.y];
  const c = [n3.x - n2.x, n1.x - n3.x, n2.x - n1.x];
  const denominator = twiceSignedArea;
  const B: Matrix = [
    [b[0] / denominator, 0, b[1] / denominator, 0, b[2] / denominator, 0],
    [0, c[0] / denominator, 0, c[1] / denominator, 0, c[2] / denominator],
    [c[0] / denominator, b[0] / denominator, c[1] / denominator, b[1] / denominator, c[2] / denominator, b[2] / denominator]
  ];
  const D = getCSTConstitutiveMatrix(material, formulation);
  const stiffness = Array.from({ length: 6 }, () => Array(6).fill(0) as number[]);
  const scale = material.thickness * area;

  // k_e = t A B^T D B
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      let value = 0;
      for (let p = 0; p < 3; p++) {
        for (let q = 0; q < 3; q++) {
          value += B[p][i] * D[p][q] * B[q][j];
        }
      }
      stiffness[i][j] = scale * value;
      if (!finite(stiffness[i][j])) {
        throw new Error("CST element stiffness contains non-finite values; check units and material magnitudes.");
      }
    }
  }
  return { area, B, D, stiffness };
}

function solveDense(matrix: Matrix, rhs: number[]): number[] {
  const n = rhs.length;
  if (n === 0) return [];
  if (matrix.length !== n || matrix.some(row => row.length !== n)) {
    throw new Error("Reduced FEM stiffness matrix must be square.");
  }
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  const scales = a.map(row => Math.max(...row.slice(0, n).map(Math.abs)));
  if (scales.some(value => !finite(value) || value === 0)) {
    throw new Error("Singular FEM stiffness matrix: a free DOF has no stiffness.");
  }

  for (let col = 0; col < n; col++) {
    let pivot = col;
    let best = Math.abs(a[col][col]) / scales[col];
    for (let row = col + 1; row < n; row++) {
      const ratio = Math.abs(a[row][col]) / scales[row];
      if (ratio > best) {
        best = ratio;
        pivot = row;
      }
    }
    if (best <= 1e-12) {
      throw new Error("Singular or ill-conditioned FEM stiffness matrix; check supports, connectivity and mesh stability.");
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [scales[col], scales[pivot]] = [scales[pivot], scales[col]];

    const diagonal = a[col][col];
    for (let j = col; j <= n; j++) a[col][j] /= diagonal;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) a[row][j] -= factor * a[col][j];
    }
  }

  const solution = a.map(row => row[n]);
  if (solution.some(value => !finite(value))) {
    throw new Error("FEM linear system produced a non-finite solution.");
  }
  return solution;
}

export function solveCST2D(model: PlaneStressCSTModel, formulation: CSTFormulation = "plane-stress"): PlaneStressCSTResult {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported CST formulation.");
  if (model.nodes.length === 0) throw new Error("Plane-stress model must contain at least one node.");
  if (model.elements.length === 0) throw new Error("Plane-stress model must contain at least one CST element.");

  const dofCount = 2 * model.nodes.length;
  if (dofCount > MAX_CST_DENSE_DOF) {
    throw new Error(`Dense CST solver limit exceeded: ${dofCount} DOFs supplied; maximum is ${MAX_CST_DENSE_DOF}. A sparse solver is required for larger models.`);
  }

  const nodeDof = new Map<string, number>();
  model.nodes.forEach((node, index) => {
    if (!node.id.trim() || nodeDof.has(node.id)) throw new Error("CST node IDs must be non-empty and unique.");
    if (!finite(node.x) || !finite(node.y)) throw new Error(`Node ${node.id} has non-finite coordinates.`);
    nodeDof.set(node.id, 2 * index);
  });

  const materials = new Map<string, PlaneStressMaterial2D>();
  for (const material of model.materials) {
    if (!material.id.trim() || materials.has(material.id)) throw new Error("CST material IDs must be non-empty and unique.");
    // Constitutive range and positive finite properties are checked here.
    getCSTConstitutiveMatrix(material, formulation);
    if (!finite(material.thickness) || material.thickness <= 0) {
      throw new Error(`Material ${material.id} must have positive finite thickness.`);
    }
    materials.set(material.id, material);
  }

  const K = Array.from({ length: dofCount }, () => Array(dofCount).fill(0) as number[]);
  const F = Array(dofCount).fill(0) as number[];
  const elementData = new Map<string, { dofs: number[]; matrices: CSTElementMatrices }>();
  const elementIds = new Set<string>();

  for (const element of model.elements) {
    if (!element.id.trim() || elementIds.has(element.id)) throw new Error("CST element IDs must be non-empty and unique.");
    elementIds.add(element.id);
    if (new Set(element.nodes).size !== 3) throw new Error(`CST element ${element.id} must reference three distinct nodes.`);
    const material = materials.get(element.material);
    if (!material) throw new Error(`CST element ${element.id} references missing material ${element.material}.`);
    const dofs = element.nodes.flatMap(id => {
      const start = nodeDof.get(id);
      if (start === undefined) throw new Error(`CST element ${element.id} references missing node ${id}.`);
      return [start, start + 1];
    });
    const elementNodes = element.nodes.map(id => model.nodes[nodeDof.get(id)! / 2]) as [Node2D, Node2D, Node2D];
    const matrices = computeCSTElementMatrices(elementNodes, material, formulation);
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) K[dofs[i]][dofs[j]] += matrices.stiffness[i][j];
    }
    elementData.set(element.id, { dofs, matrices });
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
      throw new Error("CST edge-traction IDs must be non-empty and unique.");
    }
    tractionIds.add(traction.id);
    if (!Number.isInteger(traction.edge) || traction.edge < 0 || traction.edge > 2
      || !finite(traction.tx) || !finite(traction.ty)) {
      throw new Error(`Edge traction ${traction.id} has invalid edge index or non-finite traction components.`);
    }
    const element = elementById.get(traction.element);
    if (!element) throw new Error(`Edge traction ${traction.id} references missing element ${traction.element}.`);
    const [localA, localB] = edgeNodePairs[traction.edge];
    const nodeA = model.nodes[nodeDof.get(element.nodes[localA])! / 2];
    const nodeB = model.nodes[nodeDof.get(element.nodes[localB])! / 2];
    const edgeLength = Math.hypot(nodeB.x - nodeA.x, nodeB.y - nodeA.y);
    if (!(edgeLength > 0) || !finite(edgeLength)) {
      throw new Error(`Edge traction ${traction.id} is applied to a zero-length edge.`);
    }
    const thickness = materials.get(element.material)!.thickness;
    // Consistent nodal load for constant traction: f_i = t * L * thickness / 2.
    const scale = edgeLength * thickness / 2;
    const dofA = nodeDof.get(nodeA.id)!;
    const dofB = nodeDof.get(nodeB.id)!;
    F[dofA] += scale * traction.tx;
    F[dofA + 1] += scale * traction.ty;
    F[dofB] += scale * traction.tx;
    F[dofB + 1] += scale * traction.ty;
    edgeTractionResultantX += edgeLength * thickness * traction.tx;
    edgeTractionResultantY += edgeLength * thickness * traction.ty;
  }

  const bodyForceIds = new Set<string>();
  for (const bodyForce of model.bodyForces ?? []) {
    if (!bodyForce.id.trim() || bodyForceIds.has(bodyForce.id)) {
      throw new Error("CST body-force IDs must be non-empty and unique.");
    }
    bodyForceIds.add(bodyForce.id);
    if (!finite(bodyForce.bx) || !finite(bodyForce.by)) {
      throw new Error(`Body force ${bodyForce.id} has non-finite density components.`);
    }
    const element = elementById.get(bodyForce.element);
    if (!element) throw new Error(`Body force ${bodyForce.id} references missing element ${bodyForce.element}.`);
    const data = elementData.get(element.id)!;
    const thickness = materials.get(element.material)!.thickness;
    const totalScale = thickness * data.matrices.area;
    const nodalScale = totalScale / 3;
    for (const nodeId of element.nodes) {
      const start = nodeDof.get(nodeId)!;
      F[start] += nodalScale * bodyForce.bx;
      F[start + 1] += nodalScale * bodyForce.by;
    }
    bodyForceResultantX += totalScale * bodyForce.bx;
    bodyForceResultantY += totalScale * bodyForce.by;
  }

  for (const load of model.loads) {
    const start = nodeDof.get(load.node);
    if (start === undefined) throw new Error(`Load references missing node ${load.node}.`);
    if (!finite(load.fx) || !finite(load.fy)) throw new Error("Nodal loads must be finite.");
    F[start] += load.fx;
    F[start + 1] += load.fy;
  }

  const prescribed = new Map<number, number>();
  const supportNodes = new Set<string>();
  for (const support of model.supports) {
    const start = nodeDof.get(support.node);
    if (start === undefined) throw new Error(`Support references missing node ${support.node}.`);
    if (supportNodes.has(support.node)) throw new Error(`Duplicate support definition for node ${support.node}.`);
    supportNodes.add(support.node);
    for (const [offset, value] of [[0, support.ux], [1, support.uy]] as const) {
      if (value !== null) {
        if (!finite(value)) throw new Error("Prescribed support displacements must be finite or null.");
        prescribed.set(start + offset, value);
      }
    }
  }

  const free = Array.from({ length: dofCount }, (_, i) => i).filter(i => !prescribed.has(i));
  const constrained = [...prescribed.keys()];
  const rhs = free.map(row => F[row] - constrained.reduce((sum, col) => sum + K[row][col] * prescribed.get(col)!, 0));
  const reduced = free.map(row => free.map(col => K[row][col]));
  const freeU = solveDense(reduced, rhs);
  const displacement = Array(dofCount).fill(0) as number[];
  prescribed.forEach((value, dof) => { displacement[dof] = value; });
  free.forEach((dof, index) => { displacement[dof] = freeU[index]; });

  const internal = K.map(row => row.reduce((sum, value, col) => sum + value * displacement[col], 0));
  const residual = internal.map((value, index) => value - F[index]);
  const displacementByNode: PlaneStressCSTResult["displacement"] = {};
  const reactions: PlaneStressCSTResult["reactions"] = {};
  model.nodes.forEach((node, index) => {
    const start = 2 * index;
    displacementByNode[node.id] = { ux: displacement[start], uy: displacement[start + 1] };
    reactions[node.id] = {
      rx: prescribed.has(start) ? residual[start] : 0,
      ry: prescribed.has(start + 1) ? residual[start + 1] : 0
    };
  });

  const elements: PlaneStressCSTResult["elements"] = {};
  for (const element of model.elements) {
    const data = elementData.get(element.id)!;
    const ue = data.dofs.map(dof => displacement[dof]);
    const strain = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 6; j++) strain[i] += data.matrices.B[i][j] * ue[j];
    }
    const stress = data.matrices.D.map(row => row.reduce((sum, value, index) => sum + value * strain[index], 0));
    const [sx, sy, txy] = stress;
    const sz = formulation === "plane-strain" ? materials.get(element.material)!.nu * (sx + sy) : 0;
    const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
    elements[element.id] = {
      area: data.matrices.area,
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
  const momentBalance = computePlanarMomentBalance(model.nodes, F, residual);

  return {
    displacement: displacementByNode,
    reactions,
    elements,
    maxDisplacement: Math.max(0, ...Object.values(displacementByNode).map(value => Math.hypot(value.ux, value.uy))),
    freeDofResidual: Math.hypot(...free.map(dof => residual[dof])),
    forceBalance: { x: balanceX, y: balanceY, resultant: Math.hypot(balanceX, balanceY) },
    momentBalance
  };
}


export function solvePlaneStressCST(model: PlaneStressCSTModel): PlaneStressCSTResult {
  return solveCST2D(model, "plane-stress");
}

export function solvePlaneStrainCST(model: PlaneStressCSTModel): PlaneStressCSTResult {
  return solveCST2D(model, "plane-strain");
}

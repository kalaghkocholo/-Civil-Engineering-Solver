/**
 * Small-model 2D pin-jointed truss solver.
 * SI convention: coordinates [m], E [Pa], area [m²], loads [N].
 * Dense direct solver is intentionally limited to verification/small models.
 */
import type { Model } from "./domain/model";
export type { Model } from "./domain/model";

export const MAX_DENSE_DOF = 300;

export type Result = {
  u: Record<string, { ux: number; uy: number }>;
  axialForce: Record<string, number>;
  stress: Record<string, number>;
  reactions: Record<string, { rx: number; ry: number }>;
  maxDisplacement: number;
  freeDofResidual: number;
  forceBalance: { x: number; y: number; resultant: number };
};

const finite = (value: number) => Number.isFinite(value);

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  if (matrix.length !== n || matrix.some(row => row.length !== n)) {
    throw new Error("Reduced stiffness matrix must be square.");
  }
  if (n === 0) throw new Error("The model has no free degrees of freedom.");

  const a = matrix.map((row, i) => [...row, rhs[i]]);
  const rowScales = a.map(row => Math.max(...row.slice(0, n).map(Math.abs)));
  if (rowScales.some(scale => !finite(scale) || scale === 0)) {
    throw new Error("Singular stiffness matrix: at least one free DOF has no stiffness.");
  }

  // Scaled partial pivoting is more reliable than an absolute pivot threshold.
  for (let col = 0; col < n; col++) {
    let pivot = col;
    let bestRatio = Math.abs(a[col][col]) / rowScales[col];
    for (let row = col + 1; row < n; row++) {
      const ratio = Math.abs(a[row][col]) / rowScales[row];
      if (ratio > bestRatio) {
        bestRatio = ratio;
        pivot = row;
      }
    }
    if (bestRatio <= 1e-12) {
      throw new Error("Singular or ill-conditioned stiffness matrix: check supports, connectivity and structural stability.");
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [rowScales[col], rowScales[pivot]] = [rowScales[pivot], rowScales[col]];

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
    throw new Error("The linear system produced a non-finite solution.");
  }
  return solution;
}

export function solveTruss2D(model: Model): Result {
  if (!model.nodes.length) throw new Error("The model must contain at least one node.");

  const nodeIndex = new Map<string, number>();
  model.nodes.forEach((node, index) => {
    if (!node.id.trim() || nodeIndex.has(node.id)) throw new Error("Node IDs must be non-empty and unique.");
    if (!finite(node.x) || !finite(node.y)) throw new Error(`Node ${node.id} has non-finite coordinates.`);
    nodeIndex.set(node.id, 2 * index);
  });

  const dofCount = 2 * model.nodes.length;
  if (dofCount > MAX_DENSE_DOF) {
    throw new Error(`Dense truss solver limit exceeded: ${dofCount} DOFs supplied; maximum is ${MAX_DENSE_DOF}. Use a sparse solver for larger models.`);
  }
  const stiffness = Array.from({ length: dofCount }, () => Array(dofCount).fill(0) as number[]);
  const force = Array(dofCount).fill(0) as number[];
  const geometry = new Map<string, { c: number; s: number; length: number; EA: number; area: number }>();
  const memberIds = new Set<string>();

  for (const load of model.loads) {
    const index = nodeIndex.get(load.node);
    if (index === undefined) throw new Error(`Load references missing node ${load.node}.`);
    if (!finite(load.fx) || !finite(load.fy)) throw new Error("Nodal loads must be finite.");
    force[index] += load.fx;
    force[index + 1] += load.fy;
  }

  for (const member of model.members) {
    if (!member.id.trim() || memberIds.has(member.id)) throw new Error("Member IDs must be non-empty and unique.");
    memberIds.add(member.id);
    const ia = nodeIndex.get(member.a);
    const ib = nodeIndex.get(member.b);
    if (ia === undefined || ib === undefined) throw new Error(`Member ${member.id} references a missing node.`);
    if (!finite(member.E) || !finite(member.A) || member.E <= 0 || member.A <= 0) {
      throw new Error(`Member ${member.id} must have positive finite E and area.`);
    }

    const nodeA = model.nodes[ia / 2];
    const nodeB = model.nodes[ib / 2];
    const dx = nodeB.x - nodeA.x;
    const dy = nodeB.y - nodeA.y;
    const length = Math.hypot(dx, dy);
    if (!(length > 0) || !finite(length)) throw new Error(`Member ${member.id} has zero or invalid length.`);

    const c = dx / length;
    const s = dy / length;
    const EA = member.E * member.A;
    const k = EA / length;
    if (!finite(EA) || !finite(k)) throw new Error(`Member ${member.id} produces non-finite stiffness; check units and material/section magnitudes.`);
    const local = [
      c*c, c*s, -c*c, -c*s,
      c*s, s*s, -c*s, -s*s,
      -c*c, -c*s, c*c, c*s,
      -c*s, -s*s, c*s, s*s
    ];
    const dofs = [ia, ia + 1, ib, ib + 1];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        stiffness[dofs[row]][dofs[col]] += k * local[4 * row + col];
      }
    }
    geometry.set(member.id, { c, s, length, EA, area: member.A });
  }

  const constrained = new Set<number>();
  for (const support of model.supports) {
    const index = nodeIndex.get(support.node);
    if (index === undefined) throw new Error(`Support references missing node ${support.node}.`);
    if (support.ux) constrained.add(index);
    if (support.uy) constrained.add(index + 1);
  }

  const freeDofs = Array.from({ length: dofCount }, (_, index) => index)
    .filter(index => !constrained.has(index));
  if (!freeDofs.length) throw new Error("The model has no free degrees of freedom.");

  const reducedStiffness = freeDofs.map(row => freeDofs.map(col => stiffness[row][col]));
  const reducedForce = freeDofs.map(index => force[index]);
  const freeDisplacements = solveLinearSystem(reducedStiffness, reducedForce);
  const displacement = Array(dofCount).fill(0) as number[];
  freeDofs.forEach((index, i) => { displacement[index] = freeDisplacements[i]; });

  const internalForce = stiffness.map(row =>
    row.reduce((sum, value, col) => sum + value * displacement[col], 0)
  );
  const residual = internalForce.map((value, index) => value - force[index]);
  const u: Result["u"] = {};
  const reactions: Result["reactions"] = {};

  model.nodes.forEach((node, index) => {
    const dof = 2 * index;
    u[node.id] = { ux: displacement[dof], uy: displacement[dof + 1] };
    reactions[node.id] = {
      rx: constrained.has(dof) ? residual[dof] : 0,
      ry: constrained.has(dof + 1) ? residual[dof + 1] : 0
    };
  });

  const axialForce: Result["axialForce"] = {};
  const stress: Result["stress"] = {};
  for (const member of model.members) {
    const g = geometry.get(member.id)!;
    const ia = nodeIndex.get(member.a)!;
    const ib = nodeIndex.get(member.b)!;
    const extension = g.c * (displacement[ib] - displacement[ia])
      + g.s * (displacement[ib + 1] - displacement[ia + 1]);
    const normalForce = (g.EA / g.length) * extension;
    axialForce[member.id] = normalForce;
    stress[member.id] = normalForce / g.area;
  }

  const reactionX = Object.values(reactions).reduce((sum, value) => sum + value.rx, 0);
  const reactionY = Object.values(reactions).reduce((sum, value) => sum + value.ry, 0);
  const appliedX = model.loads.reduce((sum, load) => sum + load.fx, 0);
  const appliedY = model.loads.reduce((sum, load) => sum + load.fy, 0);
  const balanceX = reactionX + appliedX;
  const balanceY = reactionY + appliedY;

  return {
    u,
    axialForce,
    stress,
    reactions,
    maxDisplacement: Math.max(0, ...Object.values(u).map(value => Math.hypot(value.ux, value.uy))),
    freeDofResidual: Math.hypot(...freeDofs.map(index => residual[index])),
    forceBalance: { x: balanceX, y: balanceY, resultant: Math.hypot(balanceX, balanceY) }
  };
}

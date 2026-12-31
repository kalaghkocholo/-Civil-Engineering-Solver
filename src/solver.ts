/**
 * Small-model 2D pin-jointed truss solver.
 * SI convention: coordinates [m], E [Pa], area [m²], loads [N].
 * Dense direct solver is intentionally limited to verification/small models.
 */
import type { Model } from "./domain/model";
import { assertSupportedTrussModel, TrussUnsupportedInputError } from "./domain/truss-scope";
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
  numericalDiagnostics?: {
    factorization: "cholesky-success";
    conditionEstimate1Raw: number;
    conditionEstimate1Scaled: number;
    maxMemberDisplacementRatio: number;
    maxDisplacementOverShortestMember: number;
    criticalMemberId?: string;
  };
};

export const TRUSS_CONDITION_WARN = 1e8;
export const TRUSS_CONDITION_FAIL = 1e12;
/**
 * Raw (unscaled) stiffness contrast above which a warning is attached.
 * The Jacobi-scaled estimate measures solve accuracy but is blind to a nearly free degree of
 * freedom (diagonal scaling hides it: cond_scaled ≈ 6 against cond_raw ≈ 4e14 for two members
 * 1e-7 rad apart). This is a warning only; physical failure is decided by the displacement ratio.
 */
export const TRUSS_CONDITION_RAW_WARN = 1e12;
export const TRUSS_DISPLACEMENT_RATIO_WARN = 1e-2;
export const TRUSS_DISPLACEMENT_RATIO_FAIL = 1e-1;

export class TrussSolveError extends Error {
  constructor(readonly code: "truss-singular-stiffness" | "truss-mechanism" | "truss-factorization-failed" | "truss-unsupported-input", message: string) {
    super(message);
    this.name = "TrussSolveError";
  }
}

const finite = (value: number) => Number.isFinite(value);

export function factorTrussStiffnessCholesky(matrix: number[][]): number[][] {
  const n = matrix.length;
  if (matrix.length !== n || matrix.some(row => row.length !== n)) {
    throw new Error("Reduced stiffness matrix must be square.");
  }
  if (n === 0) throw new TrussSolveError("truss-singular-stiffness", "The model has no free degrees of freedom.");
  // Plain loop: Math.max(...n*n values) exceeds the argument limit of some engines (about 65 536 in
  // JavaScriptCore/Safari) for n > 256 free DOFs, and iPhones are a target platform.
  let scale = 0;
  for (const row of matrix) for (const value of row) scale = Math.max(scale, Math.abs(value));
  const symmetryTolerance = 64 * Number.EPSILON * Math.max(1, scale) * Math.max(1, n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.abs(matrix[i][j] - matrix[j][i]) > symmetryTolerance) {
      throw new TrussSolveError("truss-factorization-failed", "Reduced stiffness matrix is not symmetric within the scale-aware tolerance.");
    }
  }
  const lower = Array.from({ length: n }, () => Array(n).fill(0) as number[]);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let value = matrix[i][j];
    for (let k = 0; k < j; k++) value -= lower[i][k] * lower[j][k];
    if (i === j) {
      if (!finite(value) || value <= 0) throw new TrussSolveError("truss-mechanism", "Singular mechanism: Cholesky factorization found a non-positive pivot, so the restrained stiffness is not positive definite.");
      if (value <= 2 * Number.EPSILON * Math.max(1, n)) throw new TrussSolveError("truss-singular-stiffness", "Cholesky factorization found a near-zero relative pivot; the stiffness is singular or numerically unresolved.");
      lower[i][j] = Math.sqrt(value);
    } else lower[i][j] = value / lower[j][j];
  }
  return lower;
}

export function solveCholesky(lower: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const y = Array(n).fill(0) as number[];
  for (let i = 0; i < n; i++) {
    let value = rhs[i];
    for (let j = 0; j < i; j++) value -= lower[i][j] * y[j];
    y[i] = value / lower[i][i];
  }
  const x = Array(n).fill(0) as number[];
  for (let i = n - 1; i >= 0; i--) {
    let value = y[i];
    for (let j = i + 1; j < n; j++) value -= lower[j][i] * x[j];
    x[i] = value / lower[i][i];
  }
  if (x.some(value => !finite(value))) throw new TrussSolveError("truss-factorization-failed", "Cholesky solve produced a non-finite value.");
  return x;
}

/**
 * Deterministic Hager/Higham estimate of ||A^-1||_1; with unit-norm start vectors it is a lower bound.
 * Exported for verification tests.
 */
export function estimateInverseOneNorm(n: number, solve: (b: number[]) => number[]): number {
  const seeds = [
    Array(n).fill(1 / n) as number[],
    // Hager starting vectors must have unit 1-norm; otherwise the estimate scales with seed magnitude.
    Array.from({ length: n }, (_, i) => (i % 2 ? -1 : 1) / n),
    ...Array.from({ length: Math.min(n, 2) }, (_, index) => Array.from({ length: n }, (_, i) => i === (index ? n - 1 : 0) ? 1 : 0))
  ];
  let estimate = 0;
  for (const seed of seeds) {
    let x = seed;
    let previousIndex = -1;
    for (let iteration = 0; iteration < Math.min(8, n + 2); iteration++) {
      const y = solve(x);
      estimate = Math.max(estimate, y.reduce((sum, value) => sum + Math.abs(value), 0));
      const z = solve(y.map(value => value >= 0 ? 1 : -1));
      let index = 0;
      for (let i = 1; i < n; i++) if (Math.abs(z[i]) > Math.abs(z[index])) index = i;
      const dot = z.reduce((sum, value, i) => sum + value * x[i], 0);
      if (index === previousIndex || Math.abs(z[index]) <= dot) break;
      previousIndex = index;
      x = Array(n).fill(0) as number[];
      x[index] = 1;
    }
  }
  const alternating = Array.from({ length: n }, (_, i) => (i % 2 ? -1 : 1) * (1 + i / Math.max(1, n - 1)));
  return Math.max(estimate, 2 / (3 * n) * solve(alternating).reduce((sum, value) => sum + Math.abs(value), 0));
}

export function solveTruss2D(model: Model): Result {
  try { assertSupportedTrussModel(model); }
  catch (error) {
    if (error instanceof TrussUnsupportedInputError) throw error;
    throw error;
  }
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
  if (!freeDofs.length) throw new TrussSolveError("truss-singular-stiffness", "The model has no free degrees of freedom.");

  const reducedStiffness = freeDofs.map(row => freeDofs.map(col => stiffness[row][col]));
  const reducedForce = freeDofs.map(index => force[index]);
  const jacobi = reducedStiffness.map((row, i) => {
    if (!(row[i] > 0) || !finite(row[i])) {
      throw new TrussSolveError("truss-mechanism", "Singular mechanism: a free degree of freedom has non-positive diagonal stiffness.");
    }
    return Math.sqrt(row[i]);
  });
  const scaled = reducedStiffness.map((row, i) => row.map((value, j) => value / (jacobi[i] * jacobi[j])));
  const factor = factorTrussStiffnessCholesky(scaled);
  const scaledSolution = solveCholesky(factor, reducedForce.map((value, i) => value / jacobi[i]));
  const freeDisplacements = scaledSolution.map((value, i) => value / jacobi[i]);
  const normScaled = Math.max(...Array.from({ length: scaled.length }, (_, j) =>
    scaled.reduce((sum, row) => sum + Math.abs(row[j]), 0)));
  // A condition number is never below 1; rounding in a perfectly conditioned matrix (e.g. K = c*I) can yield
  // 0.9999999999999998, which downstream validation would reject. Clamping to the known lower bound 1 is exact.
  const condScaled = Math.max(1, normScaled * estimateInverseOneNorm(scaled.length, rhs => solveCholesky(factor, rhs)));
  const normRaw = Math.max(...Array.from({ length: reducedStiffness.length }, (_, j) =>
    reducedStiffness.reduce((sum, row) => sum + Math.abs(row[j]), 0)));
  const solveRaw = (rhs: number[]) => solveCholesky(factor,
    rhs.map((value, i) => value / jacobi[i])).map((value, i) => value / jacobi[i]);
  const condRaw = Math.max(1, normRaw * estimateInverseOneNorm(reducedStiffness.length, solveRaw));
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

  let shortestMember = Infinity;
  let maxMemberDisplacementRatio = 0;
  let criticalMemberId: string | undefined;
  for (const member of model.members) {
    const g = geometry.get(member.id)!;
    shortestMember = Math.min(shortestMember, g.length);
    const a = u[member.a];
    const b = u[member.b];
    const ratio = Math.hypot(b.ux - a.ux, b.uy - a.uy) / g.length;
    if (ratio > maxMemberDisplacementRatio) {
      maxMemberDisplacementRatio = ratio;
      criticalMemberId = member.id;
    }
  }

  return {
    u,
    axialForce,
    stress,
    reactions,
    maxDisplacement: Math.max(0, ...Object.values(u).map(value => Math.hypot(value.ux, value.uy))),
    freeDofResidual: Math.hypot(...freeDofs.map(index => residual[index])),
    forceBalance: { x: balanceX, y: balanceY, resultant: Math.hypot(balanceX, balanceY) },
    numericalDiagnostics: {
      factorization: "cholesky-success",
      conditionEstimate1Raw: condRaw,
      conditionEstimate1Scaled: condScaled,
      maxMemberDisplacementRatio,
      maxDisplacementOverShortestMember: shortestMember < Infinity ? Math.max(0, ...Object.values(u).map(value => Math.hypot(value.ux, value.uy))) / shortestMember : 0,
      criticalMemberId
    }
  };
}

/**
 * Sparse Jacobi-preconditioned conjugate-gradient backend for Q4 continuum meshes.
 * Supports linear-elastic plane stress/plane strain with consistent edge/body loads.
 * This SPD iterative method is experimental and is not a general indefinite solver.
 */
import type { Node2D, PlaneStressQ4Model, PlaneStressMaterial2D } from "../domain/model";
import { computePlanarMomentBalance } from "./equilibrium";
import { computeQ4ElementMatrices, q4ShapeFunctions, recoverQ4ElementState, type Q4ElementMatrices } from "./q4-element";
import { computeQ4PianSumiharaElementMatrices, recoverQ4PianSumiharaElementState, type Q4PianSumiharaElementMatrices } from "./q4-pian-sumihara";
import { computeQ4EAS5ElementMatrices, recoverQ4EAS5ElementState, type Q4EAS5ElementMatrices } from "./q4-eas5";
import { evaluateQ4ElementQuality, summarizeQ4MeshQuality, type Q4ElementQuality } from "./q4-mesh-quality";
import type { CSTFormulation } from "./plane-stress-cst";
import type { PlaneStressQ4Result, Q4ElementFormulation } from "./plane-stress-q4";
import type { Q4HangingNodeConstraint } from "./q4-hanging-node";
import { solveSparseCholesky } from "./sparse-cholesky";
import { solveSparseCholeskyWithAmdPermutation } from "./suitesparse-amd-solver";
import { orderSparseMatrixWithSuiteSparseAmd } from "./suitesparse-amd-wasm";
import { createSuiteSparseAmdAdapter, type SuiteSparseAmdNativeModule, type SuiteSparseAmdOrderingResult } from "./suitesparse-amd-adapter";
import { assessQ4Formulation, type Q4FormulationBehavior } from "./q4-formulation-advisor";
import { assessQ4SolutionEquilibrium } from "./q4-solution-diagnostics";
import type { Q4FormulationSelection } from "./q4-formulation-advisor";

export const MAX_SPARSE_Q4_DOF = 10_000;
export const MAX_SPARSE_Q4_DIRECT_SOLVER_DOF = 2_000;
/** Conservative automatic-fallback ceiling for the TypeScript Map-based Cholesky workspace. */
export const MAX_SPARSE_Q4_AUTOMATIC_DIRECT_FALLBACK_DOF = 512;
export type SparseQ4Options = { tolerance?: number; maxIterations?: number; preconditioner?: "auto" | "jacobi" | "ichol0"; linearSolver?: "pcg" | "sparse-direct"; ordering?: "natural" | "rcm" | "minimum-degree" | "amd"; elementFormulation?: Q4ElementFormulation | "auto"; formulationBehavior?: Q4FormulationBehavior };
export type SparseQ4AmdTimings = {
  assemblyMs: number;
  orderingMs: number;
  permutationFactorAndSolveMs: number;
  resultRecoveryMs: number;
  totalMs: number;
};
export type SparsePlaneStressQ4Result = PlaneStressQ4Result & {
  formulationSelection?: Q4FormulationSelection;
  amdOrdering?: SuiteSparseAmdOrderingResult;
  amdTimings?: SparseQ4AmdTimings;
  solver: {
    method: "jacobi-preconditioned-conjugate-gradient" | "incomplete-cholesky-zero-fill-pcg" | "sparse-direct-cholesky";
    iterations: number; relativeResidual: number; preconditionerShift: number;
    factorNonzeros?: number; fillInNonzeros?: number; ordering?: "natural" | "rcm" | "minimum-degree" | "amd";
    requestedPreconditioner: "auto" | "jacobi" | "ichol0"; fallbackReason: string | null;
  };
};
type SparseRows = Map<number, number>[];

/**
 * Compile the reduced sparse matrix once into compact row storage for PCG.
 * Reiterating thousands of Map entries through allocating callbacks on every
 * Krylov step dominated the 50:1 study's largest cantilever solves.
 */
function createSparseMatrixVectorProduct(rows: SparseRows): (vector: number[]) => number[] {
  const rowOffsets = new Uint32Array(rows.length + 1);
  let nonzeroCount = 0;
  for (let row = 0; row < rows.length; row++) {
    nonzeroCount += rows[row].size;
    rowOffsets[row + 1] = nonzeroCount;
  }
  const columns = new Uint32Array(nonzeroCount);
  const values = new Float64Array(nonzeroCount);
  let offset = 0;
  for (const row of rows) {
    for (const [column, value] of row) {
      columns[offset] = column;
      values[offset] = value;
      offset++;
    }
  }
  return vector => {
    const product = Array(rows.length).fill(0) as number[];
    for (let row = 0; row < rows.length; row++) {
      let value = 0;
      for (let entry = rowOffsets[row]; entry < rowOffsets[row + 1]; entry++) {
        value += values[entry] * vector[columns[entry]];
      }
      product[row] = value;
    }
    return product;
  };
}

type Q4TransformTerm = { index: number; weight: number };
type Q4MpcTransformation = {
  independentDofs: number[];
  transformation: Q4TransformTerm[][];
  affineOffset: number[];
  fixedIndependent: Map<number, number>;
};

type Q4ElementData = {
  dofs: number[];
  matrices: Q4ElementMatrices | Q4PianSumiharaElementMatrices | Q4EAS5ElementMatrices;
  nodes: [Node2D, Node2D, Node2D, Node2D];
  material: PlaneStressMaterial2D;
};

type PreparedSparseQ4System = {
  model: PlaneStressQ4Model;
  formulation: CSTFormulation;
  elementFormulation: Q4ElementFormulation;
  formulationSelection?: Q4FormulationSelection;
  dofCount: number;
  stiffness: SparseRows;
  force: number[];
  prescribed: Map<number, number>;
  tractionX: number;
  tractionY: number;
  bodyX: number;
  bodyY: number;
  elementData: Map<string, Q4ElementData>;
  qualityRecords: Q4ElementQuality[];
  mpc: Q4MpcTransformation;
  reducedSize: number;
  freeIndependent: number[];
  rhs: number[];
  reducedRows: SparseRows;
  diagonal: number[];
  multiply: (vector: number[]) => number[];
  requestedPreconditioner: "auto" | "jacobi" | "ichol0";
  tolerance: number;
  maxIterations: number;
};

type SparseQ4DirectDiagnostics = {
  factorNonzeros: number;
  fillInNonzeros: number;
  ordering: "natural" | "rcm" | "minimum-degree" | "amd";
};

function buildQ4MpcTransformation(
  dofCount: number,
  nodeIndex: Map<string, number>,
  nodes: Node2D[],
  constraints: Q4HangingNodeConstraint[],
  prescribed: Map<number, number>
): Q4MpcTransformation {
  const slaveExpressions = new Map<number, { masterDofs: [number, number]; weights: [number, number]; offset: number }>();
  for (const constraint of constraints) {
    if (constraint.offsets !== undefined && (!Array.isArray(constraint.offsets) || constraint.offsets.length !== 2
      || constraint.offsets.some(value => !Number.isFinite(value)))) {
      throw new Error("Sparse Q4 hanging-node MPC offsets must be a finite [ux, uy] pair.");
    }
    if (!constraint.slaveNodeId || !Array.isArray(constraint.masterNodeIds) || constraint.masterNodeIds.length !== 2
      || constraint.masterNodeIds[0] === constraint.masterNodeIds[1]
      || !Array.isArray(constraint.weights) || constraint.weights.length !== 2
      || constraint.weights.some(weight => !Number.isFinite(weight) || weight <= 0 || weight >= 1)
      || !Number.isFinite(constraint.x) || !Number.isFinite(constraint.y)
      || (constraint.offsets !== undefined && (!Array.isArray(constraint.offsets) || constraint.offsets.length !== 2))
      || Math.abs(constraint.weights[0] + constraint.weights[1] - 1) > 1e-12
      || !Array.isArray(constraint.dofs) || constraint.dofs.length !== 2
      || constraint.dofs[0] !== "ux" || constraint.dofs[1] !== "uy") {
      throw new Error("Sparse Q4 hanging-node MPC contains invalid interpolation data.");
    }
    const slaveIndex = nodeIndex.get(constraint.slaveNodeId);
    const masterA = nodeIndex.get(constraint.masterNodeIds[0]);
    const masterB = nodeIndex.get(constraint.masterNodeIds[1]);
    if (slaveIndex === undefined || masterA === undefined || masterB === undefined) {
      throw new Error("Sparse Q4 hanging-node MPC references a missing slave or master node.");
    }
    if (constraint.masterNodeIds.includes(constraint.slaveNodeId)) {
      throw new Error("Sparse Q4 hanging-node MPC contains a self-reference.");
    }
    const slaveNode = nodes[slaveIndex];
    const masterNodeA = nodes[masterA];
    const masterNodeB = nodes[masterB];
    const [weightA, weightB] = constraint.weights;
    const expectedX = weightA * masterNodeA.x + weightB * masterNodeB.x;
    const expectedY = weightA * masterNodeA.y + weightB * masterNodeB.y;
    const edgeLength = Math.hypot(masterNodeB.x - masterNodeA.x, masterNodeB.y - masterNodeA.y);
    const geometryTolerance = Math.max(1, edgeLength) * 1e-9;
    if (!(edgeLength > 0) || !Number.isFinite(edgeLength)
      || Math.hypot(slaveNode.x - constraint.x, slaveNode.y - constraint.y) > geometryTolerance
      || Math.hypot(slaveNode.x - expectedX, slaveNode.y - expectedY) > geometryTolerance) {
      throw new Error("Sparse Q4 hanging-node MPC interpolation does not match the slave and master node geometry.");
    }
    for (let offsetIndex = 0; offsetIndex < 2; offsetIndex++) {
      const slaveDof = 2 * slaveIndex + offsetIndex;
      const masterDofs: [number, number] = [2 * masterA + offsetIndex, 2 * masterB + offsetIndex];
      if (masterDofs.includes(slaveDof) || slaveExpressions.has(slaveDof)) {
        throw new Error("Sparse Q4 hanging-node MPC contains a self-reference or duplicate slave DOF.");
      }
      const offset = constraint.offsets?.[offsetIndex];
      if (offset !== undefined && !Number.isFinite(offset)) throw new Error("Sparse Q4 hanging-node MPC offsets must be finite.");
      slaveExpressions.set(slaveDof, { masterDofs, weights: [...constraint.weights], offset: offset ?? 0 });
    }
  }

  const independentDofs = Array.from({ length: dofCount }, (_, index) => index)
    .filter(index => !slaveExpressions.has(index));
  const independentIndex = new Map(independentDofs.map((dof, index) => [dof, index]));
  const cache = new Map<number, { terms: Q4TransformTerm[]; offset: number }>();
  const resolving = new Set<number>();
  const expand = (dof: number): { terms: Q4TransformTerm[]; offset: number } => {
    const cached = cache.get(dof);
    if (cached) return cached;
    const expression = slaveExpressions.get(dof);
    if (!expression) {
      const index = independentIndex.get(dof);
      if (index === undefined) throw new Error("Sparse Q4 MPC expansion could not map a master to an independent DOF.");
      const result = { terms: [{ index, weight: 1 }], offset: 0 };
      cache.set(dof, result);
      return result;
    }
    if (resolving.has(dof)) throw new Error("Cyclic sparse Q4 hanging-node MPC constraints are invalid.");
    resolving.add(dof);
    const combined = new Map<number, number>();
    let affineOffset = expression.offset;
    for (let master = 0; master < 2; master++) {
      const expandedMaster = expand(expression.masterDofs[master]);
      affineOffset += expression.weights[master] * expandedMaster.offset;
      for (const term of expandedMaster.terms) {
        combined.set(term.index, (combined.get(term.index) ?? 0) + expression.weights[master] * term.weight);
      }
    }
    resolving.delete(dof);
    const result = [...combined]
      .filter(([, weight]) => Math.abs(weight) > 1e-15)
      .map(([index, weight]) => ({ index, weight }));
    if (!result.length || result.some(term => !Number.isFinite(term.weight)) || !Number.isFinite(affineOffset)) {
      throw new Error("Sparse Q4 MPC expansion produced invalid independent weights.");
    }
    const expanded = { terms: result, offset: affineOffset };
    cache.set(dof, expanded);
    return expanded;
  };
  const expandedTransformation = Array.from({ length: dofCount }, (_, dof) => expand(dof));
  const transformation = expandedTransformation.map(entry => entry.terms);
  const affineOffset = expandedTransformation.map(entry => entry.offset);

  for (const [slaveDof, actual] of [...prescribed]) {
    if (!slaveExpressions.has(slaveDof)) continue;
    const terms = transformation[slaveDof];
    const masterValues = terms.map(term => prescribed.get(independentDofs[term.index]));
    if (masterValues.some(value => value === undefined)) {
      throw new Error("A prescribed sparse Q4 slave displacement requires all independent master DOFs to be prescribed consistently.");
    }
    const expected = affineOffset[slaveDof] + terms.reduce((sum, term, index) => sum + term.weight * masterValues[index]!, 0);
    if (Math.abs(actual - expected) > 1e-10 * Math.max(1, Math.abs(actual), Math.abs(expected))) {
      throw new Error("Prescribed sparse Q4 slave displacement conflicts with its MPC interpolation.");
    }
    prescribed.delete(slaveDof);
  }

  const fixedIndependent = new Map<number, number>();
  for (const [dof, value] of prescribed) {
    const index = independentIndex.get(dof);
    if (index === undefined) throw new Error("Sparse Q4 prescribed DOF could not be mapped to an independent DOF.");
    fixedIndependent.set(index, value);
  }
  return { independentDofs, transformation, affineOffset, fixedIndependent };
}

function addEntry(rows: SparseRows, row: number, column: number, value: number): void {
  if (value === 0) return;
  const next = (rows[row].get(column) ?? 0) + value;
  if (!Number.isFinite(next)) throw new Error("Sparse Q4 stiffness assembly produced a non-finite coefficient.");
  if (next === 0) rows[row].delete(column);
  else rows[row].set(column, next);
}
function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
function norm(vector: number[]): number { return Math.sqrt(dot(vector, vector)); }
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
function validateRigidModes(
  model: PlaneStressQ4Model, nodeIndex: Map<string, number>, prescribed: Map<number, number>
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
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  const attached = new Set<string>();
  for (const element of model.elements) {
    const indices = element.nodes.map(id => nodeIndex.get(id)!);
    indices.forEach(index => attached.add(model.nodes[index].id));
    for (let i = 1; i < indices.length; i++) union(indices[0], indices[i]);
  }
  if (attached.size !== model.nodes.length) {
    throw new Error("Sparse Q4 model contains isolated nodes that are not connected to an element.");
  }
  const components = new Map<number, number[]>();
  model.nodes.forEach((_, index) => {
    const root = find(index);
    components.set(root, [...(components.get(root) ?? []), index]);
  });
  for (const indices of components.values()) {
    const members = new Set(indices);
    // Use a local origin and length for every disconnected body so rigid-mode
    // rank is independent of remote components and global coordinate offsets.
    const centerX = indices.reduce((sum, index) => sum + model.nodes[index].x, 0) / indices.length;
    const centerY = indices.reduce((sum, index) => sum + model.nodes[index].y, 0) / indices.length;
    const spanX = Math.max(...indices.map(index => model.nodes[index].x)) - Math.min(...indices.map(index => model.nodes[index].x));
    const spanY = Math.max(...indices.map(index => model.nodes[index].y)) - Math.min(...indices.map(index => model.nodes[index].y));
    const length = Math.max(Math.hypot(spanX, spanY), Number.MIN_VALUE);
    const rows: number[][] = [];
    for (const support of model.supports) {
      const index = nodeIndex.get(support.node)!;
      if (!members.has(index)) continue;
      const node = model.nodes[index], ux = 2 * index, uy = ux + 1;
      if (prescribed.has(ux)) rows.push([1, 0, -(node.y - centerY) / length]);
      if (prescribed.has(uy)) rows.push([0, 1, (node.x - centerX) / length]);
    }
    if (rank3(rows) < 3) {
      throw new Error("Insufficient prescribed displacements to suppress all rigid-body modes in a Q4 connected component.");
    }
  }
}
type Preconditioner = {
  apply: (residual: number[]) => number[];
  method: "jacobi-preconditioned-conjugate-gradient" | "incomplete-cholesky-zero-fill-pcg" | "sparse-direct-cholesky";
  diagonalShift: number;
};

function incompleteCholesky0(rows: SparseRows, relativeShift: number): Preconditioner {
  const n = rows.length;
  const lower: Map<number, number>[] = Array.from({ length: n }, () => new Map<number, number>());
  const diagonalScale = rows.map((row, i) => row.get(i) ?? 0);
  for (let i = 0; i < n; i++) {
    const entries = [...rows[i].entries()].filter(([j]) => j < i).sort((a, b) => a[0] - b[0]);
    for (const [j, coefficient] of entries) {
      let value = coefficient;
      for (const [k, lik] of lower[i]) {
        if (k >= j) break;
        value -= lik * (lower[j].get(k) ?? 0);
      }
      const pivot = lower[j].get(j);
      if (!(pivot && pivot > 0) || !Number.isFinite(pivot)) throw new Error("IC(0) encountered an invalid factor pivot.");
      const factor = value / pivot;
      if (!Number.isFinite(factor)) throw new Error("IC(0) produced a non-finite factor coefficient.");
      lower[i].set(j, factor);
    }
    const originalDiagonal = diagonalScale[i];
    if (!(originalDiagonal > 0) || !Number.isFinite(originalDiagonal)) throw new Error("IC(0) requires a positive finite stiffness diagonal.");
    let pivot = originalDiagonal * (1 + relativeShift);
    for (const value of lower[i].values()) pivot -= value * value;
    if (!(pivot > 1e-14 * originalDiagonal) || !Number.isFinite(pivot)) {
      throw new Error("IC(0) factorization is not sufficiently positive definite.");
    }
    lower[i].set(i, Math.sqrt(pivot));
  }
  const columns: { row: number; value: number }[][] = Array.from({ length: n }, () => []);
  for (let row = 0; row < n; row++) for (const [column, value] of lower[row]) {
    if (column < row) columns[column].push({ row, value });
  }
  const apply = (residual: number[]): number[] => {
    const forward = Array(n).fill(0) as number[];
    for (let i = 0; i < n; i++) {
      let value = residual[i];
      for (const [column, coefficient] of lower[i]) {
        if (column >= i) break;
        value -= coefficient * forward[column];
      }
      forward[i] = value / lower[i].get(i)!;
    }
    const result = Array(n).fill(0) as number[];
    for (let i = n - 1; i >= 0; i--) {
      let value = forward[i];
      for (const entry of columns[i]) value -= entry.value * result[entry.row];
      result[i] = value / lower[i].get(i)!;
    }
    return result;
  };
  return { apply, method: "incomplete-cholesky-zero-fill-pcg", diagonalShift: relativeShift };
}

function buildPreconditioner(rows: SparseRows, diagonal: number[], requested: "jacobi" | "ichol0"): Preconditioner {
  if (diagonal.some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error("Sparse Q4 reduced stiffness has a non-positive or non-finite diagonal; the model may contain a mechanism.");
  }
  if (requested === "jacobi") return {
    apply: residual => residual.map((value, i) => value / diagonal[i]),
    method: "jacobi-preconditioned-conjugate-gradient",
    diagonalShift: 0
  };
  const shifts = [0, 1e-10, 1e-8, 1e-6, 1e-4, 1e-2];
  let lastError: unknown;
  for (const shift of shifts) {
    try { return incompleteCholesky0(rows, shift); } catch (error) { lastError = error; }
  }
  const detail = lastError instanceof Error ? lastError.message : "unknown factorization error";
  throw new Error("Sparse Q4 IC(0) preconditioner failed after diagonal-shift retries: " + detail
    + ". Select Jacobi preconditioning or review mesh quality and restraints.");
}

function pcg(
  multiply: (vector: number[]) => number[], rhs: number[], applyPreconditioner: (residual: number[]) => number[],
  tolerance: number, maxIterations: number
): { solution: number[]; iterations: number; relativeResidual: number } {
  const n = rhs.length;
  if (!n) return { solution: [], iterations: 0, relativeResidual: 0 };
  const rhsNorm = norm(rhs);
  if (rhsNorm === 0) return { solution: Array(n).fill(0), iterations: 0, relativeResidual: 0 };
  const solution = Array(n).fill(0) as number[];
  let residual = [...rhs];
  let z = applyPreconditioner(residual);
  let direction = [...z];
  let rho = dot(residual, z);
  if (!(rho > 0) || !Number.isFinite(rho)) throw new Error("Sparse Q4 PCG preconditioner breakdown.");
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const product = multiply(direction);
    const curvature = dot(direction, product);
    if (!(curvature > 0) || !Number.isFinite(curvature)) {
      throw new Error("Sparse Q4 PCG detected a non-positive stiffness direction; check mechanisms, constraints and element quality.");
    }
    const alpha = rho / curvature;
    for (let i = 0; i < n; i++) {
      solution[i] += alpha * direction[i];
      residual[i] -= alpha * product[i];
    }
    const relative = norm(residual) / rhsNorm;
    if (!Number.isFinite(relative)) throw new Error("Sparse Q4 PCG residual became non-finite.");
    if (relative <= tolerance) {
      const productAtSolution = multiply(solution);
      const trueResidual = rhs.map((value, i) => value - productAtSolution[i]);
      const trueRelative = norm(trueResidual) / rhsNorm;
      if (trueRelative <= tolerance) return { solution, iterations: iteration, relativeResidual: trueRelative };
      residual = trueResidual;
      z = applyPreconditioner(residual);
      direction = [...z];
      rho = dot(residual, z);
      if (!(rho > 0) || !Number.isFinite(rho)) throw new Error("Sparse Q4 PCG residual-replacement breakdown.");
      continue;
    }
    z = applyPreconditioner(residual);
    const nextRho = dot(residual, z);
    if (!(nextRho > 0) || !Number.isFinite(nextRho)) throw new Error("Sparse Q4 PCG lost positive definiteness.");
    const beta = nextRho / rho;
    direction = z.map((value, i) => value + beta * direction[i]);
    rho = nextRho;
  }
  const finalProduct = multiply(solution);
  const relative = norm(rhs.map((value, i) => value - finalProduct[i])) / rhsNorm;
  throw new Error(`Sparse Q4 PCG did not converge in ${maxIterations} iterations (relative residual ${relative.toExponential(3)}; tolerance ${tolerance}).`);
}

function prepareSparseQ4System(
  model: PlaneStressQ4Model,
  formulation: CSTFormulation,
  options: SparseQ4Options,
  hangingNodeConstraints: Q4HangingNodeConstraint[]
): PreparedSparseQ4System {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 formulation.");
  const requestedFormulation = options.elementFormulation ?? "standard";
  if (requestedFormulation !== "standard" && requestedFormulation !== "pian-sumihara"
    && requestedFormulation !== "eas5" && requestedFormulation !== "auto") {
    throw new Error("Unsupported Q4 element formulation.");
  }
  const formulationSelection = requestedFormulation === "auto"
    ? assessQ4Formulation(model, formulation, { behavior: options.formulationBehavior })
    : undefined;
  const elementFormulation = formulationSelection?.selectedFormulation ?? requestedFormulation as Q4ElementFormulation;
  if (!model.nodes.length || !model.elements.length) throw new Error("Sparse Q4 model requires nodes and elements.");
  const dofCount = 2 * model.nodes.length;
  if (dofCount > MAX_SPARSE_Q4_DOF) throw new Error(`Sparse Q4 solver limit exceeded: ${dofCount} DOFs supplied; maximum is ${MAX_SPARSE_Q4_DOF}.`);
  const tolerance = options.tolerance ?? 1e-10;
  const maxIterations = options.maxIterations ?? Math.min(20_000, Math.max(500, dofCount * 10));
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance >= 1
    || !Number.isInteger(maxIterations) || maxIterations < 1) {
    throw new Error("Sparse Q4 tolerance must be in (0,1) and maxIterations must be a positive integer.");
  }
  const nodeIndex = new Map<string, number>();
  model.nodes.forEach((node, index) => {
    if (!node.id.trim() || nodeIndex.has(node.id)) throw new Error("Sparse Q4 node IDs must be non-empty and unique.");
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) throw new Error(`Node ${node.id} has non-finite coordinates.`);
    nodeIndex.set(node.id, index);
  });
  const materials = new Map<string, PlaneStressMaterial2D>();
  for (const material of model.materials) {
    if (!material.id.trim() || materials.has(material.id)) throw new Error("Sparse Q4 material IDs must be non-empty and unique.");
    if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
      || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
      throw new Error(`Material ${material.id} has invalid Q4 elastic properties.`);
    }
    materials.set(material.id, material);
  }
  const stiffness: SparseRows = Array.from({ length: dofCount }, () => new Map<number, number>());
  const force = Array(dofCount).fill(0) as number[];
  const elementData = new Map<string, Q4ElementData>();
  const elementById = new Map<string, PlaneStressQ4Model["elements"][number]>();
  const qualityRecords: Q4ElementQuality[] = [];
  for (const element of model.elements) {
    if (!element.id.trim() || elementById.has(element.id)) throw new Error("Sparse Q4 element IDs must be non-empty and unique.");
    if (new Set(element.nodes).size !== 4) throw new Error(`Q4 element ${element.id} must reference four distinct nodes.`);
    const material = materials.get(element.material);
    if (!material) throw new Error(`Q4 element ${element.id} references missing material ${element.material}.`);
    const indices = element.nodes.map(id => {
      const index = nodeIndex.get(id);
      if (index === undefined) throw new Error(`Q4 element ${element.id} references missing node ${id}.`);
      return index;
    });
    const nodes = indices.map(index => model.nodes[index]) as [Node2D, Node2D, Node2D, Node2D];
    qualityRecords.push(evaluateQ4ElementQuality(element.id, nodes));
    const matrices = elementFormulation === "pian-sumihara"
      ? computeQ4PianSumiharaElementMatrices(nodes, material, formulation)
      : elementFormulation === "eas5"
        ? computeQ4EAS5ElementMatrices(nodes, material, formulation)
        : computeQ4ElementMatrices(nodes, material, formulation);
    const dofs = indices.flatMap(index => [2 * index, 2 * index + 1]);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) addEntry(stiffness, dofs[i], dofs[j], matrices.stiffness[i][j]);
    elementData.set(element.id, { dofs, matrices, nodes, material });
    elementById.set(element.id, element);
  }
  let tractionX = 0, tractionY = 0, bodyX = 0, bodyY = 0;
  const tractionIds = new Set<string>();
  const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;
  for (const traction of model.edgeTractions ?? []) {
    if (!traction.id.trim() || tractionIds.has(traction.id)) throw new Error("Sparse Q4 edge-traction IDs must be non-empty and unique.");
    tractionIds.add(traction.id);
    if (!Number.isInteger(traction.edge) || traction.edge < 0 || traction.edge > 3
      || !Number.isFinite(traction.tx) || !Number.isFinite(traction.ty)) throw new Error(`Q4 edge traction ${traction.id} has invalid data.`);
    const element = elementById.get(traction.element);
    if (!element) throw new Error(`Q4 edge traction ${traction.id} references missing element ${traction.element}.`);
    const [aLocal, bLocal] = edgePairs[traction.edge];
    const aIndex = nodeIndex.get(element.nodes[aLocal])!, bIndex = nodeIndex.get(element.nodes[bLocal])!;
    const a = model.nodes[aIndex], b = model.nodes[bIndex];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const thickness = materials.get(element.material)!.thickness;
    if (!(length > 0) || !Number.isFinite(length)) throw new Error(`Q4 edge traction ${traction.id} is applied to a zero-length edge.`);
    const scale = length * thickness / 2;
    for (const index of [aIndex, bIndex]) {
      force[2 * index] += scale * traction.tx;
      force[2 * index + 1] += scale * traction.ty;
    }
    tractionX += length * thickness * traction.tx;
    tractionY += length * thickness * traction.ty;
  }
  const bodyIds = new Set<string>();
  const gauss = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  for (const body of model.bodyForces ?? []) {
    if (!body.id.trim() || bodyIds.has(body.id)) throw new Error("Sparse Q4 body-force IDs must be non-empty and unique.");
    bodyIds.add(body.id);
    if (!Number.isFinite(body.bx) || !Number.isFinite(body.by)) throw new Error(`Q4 body force ${body.id} has non-finite components.`);
    const element = elementById.get(body.element);
    if (!element) throw new Error(`Q4 body force ${body.id} references missing element ${body.element}.`);
    const data = elementData.get(element.id)!;
    for (const xi of gauss) for (const eta of gauss) {
      const point = data.matrices.integrationPoints.find(p => p.xi === xi && p.eta === eta)!;
      const shape = q4ShapeFunctions(xi, eta), scale = point.determinantJ * data.material.thickness;
      for (let i = 0; i < 4; i++) {
        const index = nodeIndex.get(element.nodes[i])!;
        force[2 * index] += shape[i] * body.bx * scale;
        force[2 * index + 1] += shape[i] * body.by * scale;
      }
    }
    bodyX += data.matrices.area * data.material.thickness * body.bx;
    bodyY += data.matrices.area * data.material.thickness * body.by;
  }
  for (const load of model.loads) {
    const index = nodeIndex.get(load.node);
    if (index === undefined) throw new Error(`Sparse Q4 load references missing node ${load.node}.`);
    if (!Number.isFinite(load.fx) || !Number.isFinite(load.fy)) throw new Error("Sparse Q4 nodal loads must be finite.");
    force[2 * index] += load.fx;
    force[2 * index + 1] += load.fy;
  }
  if (force.some(value => !Number.isFinite(value))) throw new Error("Sparse Q4 load assembly produced non-finite values.");
  const prescribed = new Map<number, number>(), supportNodes = new Set<string>();
  for (const support of model.supports) {
    const index = nodeIndex.get(support.node);
    if (index === undefined) throw new Error(`Q4 support references missing node ${support.node}.`);
    if (supportNodes.has(support.node)) throw new Error(`Duplicate Q4 support definition for node ${support.node}.`);
    supportNodes.add(support.node);
    for (const [offset, value] of [[0, support.ux], [1, support.uy]] as const) {
      if (value !== null) {
        if (!Number.isFinite(value)) throw new Error("Sparse Q4 prescribed displacements must be finite or null.");
        prescribed.set(2 * index + offset, value);
      }
    }
  }
  // Resolve the MPC graph before global stability checks so cyclic constraints
  // are reported as constraint errors rather than secondary topology failures.
  const mpc = buildQ4MpcTransformation(dofCount, nodeIndex, model.nodes, hangingNodeConstraints, prescribed);
  validateRigidModes(model, nodeIndex, prescribed);
  const reducedSize = mpc.independentDofs.length;
  const transformedStiffness: SparseRows = Array.from({ length: reducedSize }, () => new Map<number, number>());
  const transformedForce = Array(reducedSize).fill(0) as number[];
  const effectiveForce = force.map((value, row) => {
    let offsetForce = 0;
    for (const [column, coefficient] of stiffness[row]) offsetForce += coefficient * mpc.affineOffset[column];
    return value - offsetForce;
  });
  for (let row = 0; row < dofCount; row++) {
    for (const rowTerm of mpc.transformation[row]) {
      transformedForce[rowTerm.index] += rowTerm.weight * effectiveForce[row];
      for (const [column, coefficient] of stiffness[row]) {
        if (coefficient === 0) continue;
        for (const columnTerm of mpc.transformation[column]) {
          addEntry(transformedStiffness, rowTerm.index, columnTerm.index,
            rowTerm.weight * coefficient * columnTerm.weight);
        }
      }
    }
  }
  const freeIndependent = Array.from({ length: reducedSize }, (_, index) => index)
    .filter(index => !mpc.fixedIndependent.has(index));
  const freeIndex = new Map(freeIndependent.map((index, position) => [index, position]));
  const rhs = freeIndependent.map(row => {
    let value = transformedForce[row];
    for (const [column, displacement] of mpc.fixedIndependent) {
      value -= (transformedStiffness[row].get(column) ?? 0) * displacement;
    }
    return value;
  });
  const reducedRows: SparseRows = freeIndependent.map(independent => {
    const row = new Map<number, number>();
    for (const [column, coefficient] of transformedStiffness[independent]) {
      const index = freeIndex.get(column);
      if (index !== undefined && coefficient !== 0) row.set(index, coefficient);
    }
    return row;
  });

  const diagonal = reducedRows.map((row, index) => row.get(index) ?? 0);
  const multiply = createSparseMatrixVectorProduct(reducedRows);
  const requestedPreconditioner = options.preconditioner ?? "auto";
  if (requestedPreconditioner !== "auto" && requestedPreconditioner !== "jacobi"
    && requestedPreconditioner !== "ichol0") {
    throw new Error("Sparse Q4 preconditioner must be auto, jacobi or ichol0.");
  }
  if (options.linearSolver !== undefined && options.linearSolver !== "pcg" && options.linearSolver !== "sparse-direct") {
    throw new Error("Sparse Q4 linearSolver must be pcg or sparse-direct.");
  }
  if (options.ordering !== undefined && options.ordering !== "natural" && options.ordering !== "rcm"
    && options.ordering !== "minimum-degree" && options.ordering !== "amd") {
    throw new Error("Sparse Q4 ordering must be natural, rcm, minimum-degree or amd.");
  }
  return {
    model, formulation, elementFormulation, formulationSelection, dofCount,
    stiffness, force, prescribed, tractionX, tractionY, bodyX, bodyY, elementData, qualityRecords, mpc, reducedSize, freeIndependent,
    rhs, reducedRows, diagonal, multiply, requestedPreconditioner, tolerance, maxIterations
  };
}

function finalizeSparseQ4System(
  prepared: PreparedSparseQ4System,
  solved: { solution: number[]; iterations: number; relativeResidual: number },
  preconditioner: Preconditioner,
  requestedPreconditioner: "auto" | "jacobi" | "ichol0",
  fallbackReason: string | null,
  directDiagnostics: SparseQ4DirectDiagnostics | null
): SparsePlaneStressQ4Result {
  const {
    model, formulation, elementFormulation, formulationSelection, dofCount,
    stiffness, force, prescribed, tractionX, tractionY, bodyX, bodyY, elementData, qualityRecords, mpc, reducedSize, freeIndependent
  } = prepared;
  const independentU = Array(reducedSize).fill(0) as number[];
  mpc.fixedIndependent.forEach((value, index) => { independentU[index] = value; });
  freeIndependent.forEach((index, position) => { independentU[index] = solved.solution[position]; });
  const displacement = mpc.transformation.map((terms, dof) =>
    mpc.affineOffset[dof] + terms.reduce((sum, term) => sum + term.weight * independentU[term.index], 0)
  );
  const internal = stiffness.map(row => {
    let value = 0;
    for (const [column, coefficient] of row) value += coefficient * displacement[column];
    return value;
  });
  const residual = internal.map((value, index) => value - force[index]);
  if (residual.some(value => !Number.isFinite(value))) throw new Error("Sparse Q4 equilibrium residual contains non-finite values.");
  const projectedResidual = Array(reducedSize).fill(0) as number[];
  for (let dof = 0; dof < dofCount; dof++) {
    for (const term of mpc.transformation[dof]) projectedResidual[term.index] += term.weight * residual[dof];
  }
  const displacementByNode: PlaneStressQ4Result["displacement"] = {};
  const reactions: PlaneStressQ4Result["reactions"] = {};
  model.nodes.forEach((node, index) => {
    const ux = 2 * index, uy = ux + 1;
    displacementByNode[node.id] = { ux: displacement[ux], uy: displacement[uy] };
    const xIndependent = prescribed.has(ux) ? mpc.transformation[ux][0]?.index : undefined;
    const yIndependent = prescribed.has(uy) ? mpc.transformation[uy][0]?.index : undefined;
    reactions[node.id] = {
      rx: xIndependent === undefined ? 0 : projectedResidual[xIndependent],
      ry: yIndependent === undefined ? 0 : projectedResidual[yIndependent]
    };
  });
  const elements: PlaneStressQ4Result["elements"] = {};
  for (const element of model.elements) {
    const data = elementData.get(element.id)!;
    const ue = data.dofs.map(dof => displacement[dof]) as [number, number, number, number, number, number, number, number];
    elements[element.id] = "assumedStress" in data.matrices
      ? { area: data.matrices.area, integrationPoints: recoverQ4PianSumiharaElementState(data.matrices, ue, data.material, formulation) }
      : "internalH" in data.matrices
        ? recoverQ4EAS5ElementState(data.matrices, ue, data.material, formulation)
        : recoverQ4ElementState(data.matrices, ue, data.material, formulation);
  }
  const appliedX = model.loads.reduce((sum, load) => sum + load.fx, 0) + tractionX + bodyX;
  const appliedY = model.loads.reduce((sum, load) => sum + load.fy, 0) + tractionY + bodyY;
  const reactionX = Object.values(reactions).reduce((sum, value) => sum + value.rx, 0);
  const reactionY = Object.values(reactions).reduce((sum, value) => sum + value.ry, 0);
  const balanceX = reactionX + appliedX, balanceY = reactionY + appliedY;
  const momentBalance = computePlanarMomentBalance(model.nodes, force, residual);
  const result = {
    elementFormulation,
    dofAccounting: {
      nodalDofs: dofCount,
      mpcDependentDofs: dofCount - mpc.independentDofs.length,
      independentDofs: mpc.independentDofs.length,
      dirichletConstrainedDofs: mpc.fixedIndependent.size,
      solverDofs: freeIndependent.length
    },
    displacement: displacementByNode, reactions, elements,
    maxDisplacement: Math.max(0, ...Object.values(displacementByNode).map(value => Math.hypot(value.ux, value.uy))),
    freeDofResidual: norm(freeIndependent.map(index => projectedResidual[index])),
    forceBalance: { x: balanceX, y: balanceY, resultant: Math.hypot(balanceX, balanceY) },
    momentBalance,
    meshQuality: summarizeQ4MeshQuality(qualityRecords),
    ...(formulationSelection ? { formulationSelection } : {}),
    solver: {
      method: preconditioner.method, iterations: solved.iterations,
      relativeResidual: solved.relativeResidual, preconditionerShift: preconditioner.diagonalShift,
      ...(directDiagnostics ?? {}), requestedPreconditioner, fallbackReason
    }
  };
  return { ...result, solutionDiagnostics: assessQ4SolutionEquilibrium(model, result) };
}

export function solveQ4_2DSparse(
  model: PlaneStressQ4Model, formulation: CSTFormulation = "plane-stress", options: SparseQ4Options = {},
  hangingNodeConstraints: Q4HangingNodeConstraint[] = []
): SparsePlaneStressQ4Result {
  if (options.ordering === "amd") {
    throw new Error("SuiteSparse AMD ordering is asynchronous; use solveQ4_2DSparseWithSuiteSparseAmd.");
  }
  const prepared = prepareSparseQ4System(model, formulation, options, hangingNodeConstraints);
  const { reducedRows, rhs, diagonal, multiply, requestedPreconditioner, tolerance, maxIterations } = prepared;
  let preconditioner: Preconditioner;
  let solved: ReturnType<typeof pcg>;
  let fallbackReason: string | null = null;
  let directDiagnostics: SparseQ4DirectDiagnostics | null = null;
  if (options.linearSolver === "sparse-direct") {
    // Cholesky consumes one lower-triangular copy of the free, MPC-reduced SPD matrix.
    const lowerRows = reducedRows.map((row, index) => new Map(
      [...row].filter(([column, coefficient]) => column <= index && coefficient !== 0)
    ));
    const direct = solveSparseCholesky(lowerRows, rhs, { maxDimension: MAX_SPARSE_Q4_DIRECT_SOLVER_DOF, ordering: (options.ordering ?? "rcm") as "natural" | "rcm" | "minimum-degree" });
    solved = { solution: direct.solution, iterations: 0, relativeResidual: direct.relativeResidual };
    preconditioner = { apply: residual => residual, method: "sparse-direct-cholesky", diagonalShift: 0 };
    directDiagnostics = { factorNonzeros: direct.factorNonzeros, fillInNonzeros: direct.fillInNonzeros, ordering: direct.ordering };
  } else if (requestedPreconditioner === "auto") {
    try {
      preconditioner = buildPreconditioner(reducedRows, diagonal, "ichol0");
      solved = pcg(multiply, rhs, preconditioner.apply, tolerance, maxIterations);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown IC(0) failure";
      fallbackReason = detail;
      preconditioner = buildPreconditioner(reducedRows, diagonal, "jacobi");
      try {
        solved = pcg(multiply, rhs, preconditioner.apply, tolerance, maxIterations);
      } catch (fallbackError) {
        const fallbackDetail = fallbackError instanceof Error ? fallbackError.message : "unknown Jacobi failure";
        const pcgFailure = "IC(0): " + detail + "; Jacobi PCG: " + fallbackDetail;
        if (options.linearSolver === "pcg") {
          throw new Error("Sparse Q4 explicitly requested PCG failed: " + pcgFailure);
        }
        if (rhs.length > MAX_SPARSE_Q4_AUTOMATIC_DIRECT_FALLBACK_DOF) {
          throw new Error("Sparse Q4 automatic PCG failed and direct fallback is above its conservative "
            + MAX_SPARSE_Q4_AUTOMATIC_DIRECT_FALLBACK_DOF + "-free-DOF memory-safety ceiling (the explicit "
            + "sparse-direct ceiling remains " + MAX_SPARSE_Q4_DIRECT_SOLVER_DOF + "): " + pcgFailure);
        }
        try {
          const lowerRows = reducedRows.map((row, index) => new Map(
            [...row].filter(([column, coefficient]) => column <= index && coefficient !== 0)
          ));
          const direct = solveSparseCholesky(lowerRows, rhs, {
            maxDimension: MAX_SPARSE_Q4_DIRECT_SOLVER_DOF,
            ordering: "rcm"
          });
          solved = { solution: direct.solution, iterations: 0, relativeResidual: direct.relativeResidual };
          preconditioner = { apply: residual => residual, method: "sparse-direct-cholesky", diagonalShift: 0 };
          directDiagnostics = {
            factorNonzeros: direct.factorNonzeros,
            fillInNonzeros: direct.fillInNonzeros,
            ordering: direct.ordering
          };
          fallbackReason = pcgFailure + "; automatic sparse-direct Cholesky fallback selected after PCG failure.";
        } catch (directError) {
          const directDetail = directError instanceof Error ? directError.message : "unknown sparse-direct failure";
          throw new Error("Sparse Q4 automatic PCG and sparse-direct fallback both failed: "
            + pcgFailure + "; sparse-direct: " + directDetail);
        }
      }
    }
  } else {
    preconditioner = buildPreconditioner(reducedRows, diagonal, requestedPreconditioner);
    solved = pcg(multiply, rhs, preconditioner.apply, tolerance, maxIterations);
  }
  return finalizeSparseQ4System(prepared, solved, preconditioner, requestedPreconditioner, fallbackReason, directDiagnostics);
}

function q4MonotonicNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now() : Date.now();
}

function q4LowerRows(prepared: PreparedSparseQ4System): SparseRows {
  return prepared.reducedRows.map((row, index) => new Map(
    [...row].filter(([column, coefficient]) => column <= index && coefficient !== 0)
  ));
}

function solvePreparedQ4WithAmdOrdering(
  prepared: PreparedSparseQ4System,
  lowerRows: SparseRows,
  amdOrdering: SuiteSparseAmdOrderingResult,
  timingContext?: { startedAt: number; assemblyMs: number; orderingMs: number }
): SparsePlaneStressQ4Result {
  const factorStartedAt = q4MonotonicNow();
  const direct = solveSparseCholeskyWithAmdPermutation(
    lowerRows, prepared.rhs, amdOrdering, { maxDimension: MAX_SPARSE_Q4_DIRECT_SOLVER_DOF }
  );
  const permutationFactorAndSolveMs = q4MonotonicNow() - factorStartedAt;
  const preconditioner: Preconditioner = {
    apply: residual => residual,
    method: "sparse-direct-cholesky",
    diagonalShift: 0
  };
  const recoveryStartedAt = q4MonotonicNow();
  const result = finalizeSparseQ4System(
    prepared,
    { solution: direct.solution, iterations: 0, relativeResidual: direct.relativeResidual },
    preconditioner,
    prepared.requestedPreconditioner,
    null,
    { factorNonzeros: direct.factorNonzeros, fillInNonzeros: direct.fillInNonzeros, ordering: "amd" }
  );
  const resultRecoveryMs = q4MonotonicNow() - recoveryStartedAt;
  const amdTimings = timingContext ? {
    assemblyMs: timingContext.assemblyMs,
    orderingMs: timingContext.orderingMs,
    permutationFactorAndSolveMs,
    resultRecoveryMs,
    totalMs: q4MonotonicNow() - timingContext.startedAt
  } : undefined;
  return { ...result, amdOrdering, ...(amdTimings ? { amdTimings } : {}) };
}

/** Solve the actual MPC/Dirichlet-reduced Q4 stiffness matrix with a supplied, validated AMD result. */
export function solveQ4_2DSparseWithAmdOrderingResult(
  model: PlaneStressQ4Model,
  amdOrdering: SuiteSparseAmdOrderingResult,
  formulation: CSTFormulation = "plane-stress",
  options: Omit<SparseQ4Options, "ordering" | "linearSolver"> = {},
  hangingNodeConstraints: Q4HangingNodeConstraint[] = []
): SparsePlaneStressQ4Result {
  const prepared = prepareSparseQ4System(model, formulation, {
    ...options, linearSolver: "sparse-direct", ordering: "amd"
  }, hangingNodeConstraints);
  return solvePreparedQ4WithAmdOrdering(prepared, q4LowerRows(prepared), amdOrdering);
}

/** Asynchronous Q4 entry point: assembles once, orders the exact reduced system in WASM Worker, then factors it. */
export async function solveQ4_2DSparseWithSuiteSparseAmd(
  model: PlaneStressQ4Model,
  formulation: CSTFormulation = "plane-stress",
  options: Omit<SparseQ4Options, "ordering" | "linearSolver"> & { amdTimeoutMs?: number } = {},
  hangingNodeConstraints: Q4HangingNodeConstraint[] = []
): Promise<SparsePlaneStressQ4Result> {
  const startedAt = q4MonotonicNow();
  const assemblyStartedAt = q4MonotonicNow();
  const { amdTimeoutMs, ...solverOptions } = options;
  const prepared = prepareSparseQ4System(model, formulation, {
    ...solverOptions, linearSolver: "sparse-direct", ordering: "amd"
  }, hangingNodeConstraints);
  const assemblyMs = q4MonotonicNow() - assemblyStartedAt;
  const orderingStartedAt = q4MonotonicNow();
  if (prepared.rhs.length > MAX_SPARSE_Q4_DIRECT_SOLVER_DOF) {
    throw new Error(`Q4 sparse-direct solver limit exceeded: maximum ${MAX_SPARSE_Q4_DIRECT_SOLVER_DOF} free DOFs, reduced system requires ${prepared.rhs.length}.`);
  }
  const lowerRows = q4LowerRows(prepared);
  const amdOrdering = await orderSparseMatrixWithSuiteSparseAmd(lowerRows, { timeoutMs: amdTimeoutMs });
  const orderingMs = q4MonotonicNow() - orderingStartedAt;
  return solvePreparedQ4WithAmdOrdering(prepared, lowerRows, amdOrdering, {
    startedAt, assemblyMs, orderingMs
  });
}

/**
 * Synchronous integration hook for native/WASM verification and benchmarks.
 * Browser application code must use solveQ4_2DSparseWithSuiteSparseAmd so AMD
 * runs in the dedicated Worker rather than on the UI thread.
 */
export function solveQ4_2DSparseWithAmdNativeModule(
  model: PlaneStressQ4Model,
  nativeModule: SuiteSparseAmdNativeModule,
  formulation: CSTFormulation = "plane-stress",
  options: Omit<SparseQ4Options, "ordering" | "linearSolver"> = {},
  hangingNodeConstraints: Q4HangingNodeConstraint[] = []
): SparsePlaneStressQ4Result {
  const startedAt = q4MonotonicNow();
  const assemblyStartedAt = q4MonotonicNow();
  const prepared = prepareSparseQ4System(model, formulation, {
    ...options, linearSolver: "sparse-direct", ordering: "amd"
  }, hangingNodeConstraints);
  const assemblyMs = q4MonotonicNow() - assemblyStartedAt;
  const orderingStartedAt = q4MonotonicNow();
  if (prepared.rhs.length > MAX_SPARSE_Q4_DIRECT_SOLVER_DOF) {
    throw new Error(`Q4 sparse-direct solver limit exceeded: maximum ${MAX_SPARSE_Q4_DIRECT_SOLVER_DOF} free DOFs, reduced system requires ${prepared.rhs.length}.`);
  }
  const lowerRows = q4LowerRows(prepared);
  const amdOrdering = createSuiteSparseAmdAdapter(nativeModule).order(lowerRows);
  const orderingMs = q4MonotonicNow() - orderingStartedAt;
  return solvePreparedQ4WithAmdOrdering(prepared, lowerRows, amdOrdering, {
    startedAt, assemblyMs, orderingMs
  });
}

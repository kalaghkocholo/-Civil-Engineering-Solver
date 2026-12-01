/**
 * Sparse Cholesky factorization for symmetric positive-definite systems.
 *
 * Input is a lower-triangular sparse matrix represented by row maps:
 * rows[i].get(j) stores A(i,j), for j <= i. Missing entries are zero.
 * Natural, RCM, exact minimum-degree and validated precomputed AMD orderings are supported.
 * The routine performs no pivoting; it is intended for SPD systems, not as a universal solver.
 */
export type SparseSymmetricRows = Map<number, number>[];

export type SparseCholeskyOptions = {
  pivotTolerance?: number;
  maxDimension?: number;
  ordering?: "natural" | "rcm" | "minimum-degree" | "amd";
  /** Original DOF at each new position; required only for the precomputed AMD path. */
  orderingPermutation?: readonly number[];
};

export type SparseCholeskyResult = {
  solution: number[];
  dimension: number;
  factorNonzeros: number;
  fillInNonzeros: number;
  relativeResidual: number;
  ordering: "natural" | "rcm" | "minimum-degree" | "amd";
};

function vectorNorm(values: number[]): number {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
}

function multiplyLowerSymmetric(rows: SparseSymmetricRows, vector: number[]): number[] {
  const result = Array(vector.length).fill(0) as number[];
  const compensation = Array(vector.length).fill(0) as number[];
  const addCompensated = (index: number, term: number) => {
    const corrected = term - compensation[index];
    const next = result[index] + corrected;
    compensation[index] = (next - result[index]) - corrected;
    result[index] = next;
  };
  for (let i = 0; i < rows.length; i++) {
    for (const [j, value] of rows[i]) {
      if (j > i) throw new Error("Sparse Cholesky input must contain lower-triangular entries only.");
      addCompensated(i, value * vector[j]);
      if (j !== i) addCompensated(j, value * vector[i]);
    }
  }
  return result;
}

function reverseCuthillMcKee(matrix: SparseSymmetricRows): number[] {
  const n = matrix.length;
  const adjacency: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let row = 0; row < n; row++) for (const [column, value] of matrix[row]) {
    if (value !== 0 && column !== row) { adjacency[row].add(column); adjacency[column].add(row); }
  }
  const degree = adjacency.map(neighbors => neighbors.size);
  const visited = new Set<number>(), order: number[] = [];
  while (visited.size < n) {
    let start = -1;
    for (let node = 0; node < n; node++) if (!visited.has(node)
      && (start === -1 || degree[node] < degree[start] || (degree[node] === degree[start] && node < start))) start = node;
    const component: number[] = [], queue = [start];
    visited.add(start);
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const node = queue[cursor]; component.push(node);
      const neighbors = [...adjacency[node]].filter(next => !visited.has(next))
        .sort((a, b) => degree[a] - degree[b] || a - b);
      for (const next of neighbors) { visited.add(next); queue.push(next); }
    }
    order.push(...component.reverse());
  }
  return order;
}


/**
 * Deterministic exact minimum-degree ordering for small/medium sparse graphs.
 * This is a transparent reference heuristic, not the production AMD algorithm.
 * Elimination explicitly adds clique fill, so ordering cost can be cubic; keep
 * the Cholesky dimension cap in force and benchmark before enabling by default.
 */
function minimumDegreeOrdering(matrix: SparseSymmetricRows): number[] {
  const n = matrix.length;
  const adjacency: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let row = 0; row < n; row++) for (const [column, value] of matrix[row]) {
    if (value !== 0 && column !== row) {
      adjacency[row].add(column);
      adjacency[column].add(row);
    }
  }
  const active = new Set(Array.from({ length: n }, (_, index) => index));
  const order: number[] = [];
  while (active.size > 0) {
    let pivot = -1;
    let minDegree = Number.POSITIVE_INFINITY;
    for (const node of active) {
      let degree = 0;
      for (const neighbor of adjacency[node]) if (active.has(neighbor)) degree++;
      if (degree < minDegree || (degree === minDegree && node < pivot)) {
        pivot = node;
        minDegree = degree;
      }
    }
    const neighbors = [...adjacency[pivot]].filter(node => active.has(node) && node !== pivot);
    for (let i = 0; i < neighbors.length; i++) {
      for (let j = i + 1; j < neighbors.length; j++) {
        adjacency[neighbors[i]].add(neighbors[j]);
        adjacency[neighbors[j]].add(neighbors[i]);
      }
    }
    active.delete(pivot);
    order.push(pivot);
  }
  return order;
}

function permuteLowerMatrix(matrix: SparseSymmetricRows, rhs: number[], ordering: "natural" | "rcm" | "minimum-degree" | "amd", suppliedOrder?: readonly number[]) {
  const n = matrix.length;
  const order = suppliedOrder ? [...suppliedOrder]
    : ordering === "rcm" ? reverseCuthillMcKee(matrix)
    : ordering === "minimum-degree" ? minimumDegreeOrdering(matrix)
    : ordering === "amd" ? []
    : Array.from({ length: n }, (_, i) => i);
  const inverse = Array(n).fill(0) as number[];
  order.forEach((original, permuted) => { inverse[original] = permuted; });
  const rows: SparseSymmetricRows = Array.from({ length: n }, () => new Map<number, number>());
  for (let row = 0; row < n; row++) for (const [column, value] of matrix[row]) {
    const a = inverse[row], b = inverse[column];
    if (a >= b) rows[a].set(b, value); else rows[b].set(a, value);
  }
  return { matrix: rows, rhs: order.map(original => rhs[original]), order };
}

function solveSparseCholeskyInternal(
  matrix: SparseSymmetricRows,
  rhs: number[],
  options: SparseCholeskyOptions = {},
  suppliedOrder?: readonly number[]
): SparseCholeskyResult {
  if (!Array.isArray(matrix)) throw new Error("Sparse Cholesky matrix must be an array of sparse rows.");
  const n = matrix.length;
  const maxDimension = options.maxDimension ?? 2_000;
  const pivotTolerance = options.pivotTolerance ?? 1e-12;
  if (!Number.isInteger(maxDimension) || maxDimension < 1
    || !Number.isInteger(n) || n < 1 || n > maxDimension) {
    throw new Error(`Sparse Cholesky dimension must be from 1 through ${maxDimension}.`);
  }
  if (rhs.length !== n || rhs.some(value => !Number.isFinite(value))) {
    throw new Error("Sparse Cholesky right-hand side must match the matrix dimension and be finite.");
  }
  if (!Number.isFinite(pivotTolerance) || pivotTolerance <= 0 || pivotTolerance >= 1) {
    throw new Error("Sparse Cholesky pivotTolerance must be in (0,1).");
  }

  const ordering = options.ordering ?? "natural";
  if (ordering !== "natural" && ordering !== "rcm" && ordering !== "minimum-degree" && ordering !== "amd") {
    throw new Error("Sparse Cholesky ordering must be natural, rcm, minimum-degree or amd.");
  }
  const effectivePermutation = suppliedOrder ?? options.orderingPermutation;
  if (suppliedOrder && options.orderingPermutation !== undefined) {
    throw new Error("Sparse Cholesky received two competing precomputed permutations.");
  }
  if (ordering === "amd" && (!effectivePermutation || effectivePermutation.length !== n)) {
    throw new Error("Sparse Cholesky AMD ordering requires a precomputed permutation matching the matrix dimension.");
  }
  if (effectivePermutation !== undefined) {
    if (effectivePermutation.length !== n) throw new Error("Sparse Cholesky ordering permutation must match the matrix dimension.");
    const seen = new Uint8Array(n);
    for (const original of effectivePermutation) {
      if (!Number.isInteger(original) || original < 0 || original >= n || seen[original]) {
        throw new Error("Sparse Cholesky ordering permutation must be a bijection.");
      }
      seen[original] = 1;
    }
  }
  if (ordering !== "amd" && options.orderingPermutation !== undefined) {
    throw new Error("Sparse Cholesky orderingPermutation is valid only with ordering=amd.");
  }

  for (let i = 0; i < n; i++) {
    if (!(matrix[i] instanceof Map)) throw new Error("Sparse Cholesky matrix rows must be sparse maps.");
    for (const [j, value] of matrix[i]) {
      if (!Number.isInteger(j) || j < 0 || j > i || !Number.isFinite(value)) {
        throw new Error("Sparse Cholesky matrix entries must be finite lower-triangular coefficients with valid indices.");
      }
    }
  }
  const permuted = permuteLowerMatrix(matrix, rhs, ordering, effectivePermutation);
  const factorInput = permuted.matrix, factorRhs = permuted.rhs;
  const work: Map<number, number>[] = Array.from({ length: n }, () => new Map<number, number>());
  let inputNonzeros = 0;
  let diagonalScale = 0;
  for (let i = 0; i < n; i++) {
    for (const [j, value] of factorInput[i]) {
      if (!Number.isInteger(j) || j < 0 || j > i || !Number.isFinite(value)) {
        throw new Error("Sparse Cholesky matrix entries must be finite lower-triangular coefficients with valid indices.");
      }
      if (value !== 0) {
        work[i].set(j, value);
        inputNonzeros++;
        if (i === j) diagonalScale = Math.max(diagonalScale, Math.abs(value));
      }
    }
    if (!(work[i].get(i)! > 0)) {
      throw new Error(`Sparse Cholesky requires a positive diagonal at row ${i}.`);
    }
  }
  if (!(diagonalScale > 0) || !Number.isFinite(diagonalScale)) {
    throw new Error("Sparse Cholesky matrix has no positive finite diagonal scale.");
  }

  const lower: Map<number, number>[] = Array.from({ length: n }, () => new Map<number, number>());
  for (let k = 0; k < n; k++) {
    const pivot = work[k].get(k);
    if (pivot === undefined || !Number.isFinite(pivot)
      || pivot <= pivotTolerance * diagonalScale) {
      throw new Error(`Sparse Cholesky encountered a non-positive or numerically singular pivot at row ${k}.`);
    }
    const root = Math.sqrt(pivot);
    lower[k].set(k, root);

    const neighbors: number[] = [];
    for (let i = k + 1; i < n; i++) {
      const coefficient = work[i].get(k);
      if (coefficient !== undefined && coefficient !== 0) {
        lower[i].set(k, coefficient / root);
        neighbors.push(i);
      }
    }

    // Rank-one Schur-complement update. This creates fill entries as required
    // by the natural elimination ordering.
    for (let a = 0; a < neighbors.length; a++) {
      const i = neighbors[a];
      const li = lower[i].get(k)!;
      for (let b = 0; b <= a; b++) {
        const j = neighbors[b];
        const row = i;
        const column = j;
        const updated = (work[row].get(column) ?? 0) - li * lower[j].get(k)!;
        if (!Number.isFinite(updated)) throw new Error("Sparse Cholesky factorization produced a non-finite Schur complement.");
        if (updated === 0) work[row].delete(column);
        else work[row].set(column, updated);
      }
    }
    for (const i of neighbors) work[i].delete(k);
    work[k].clear();
  }

  const solveWithFactor = (permutedRhs: number[]): number[] => {
    const forward = Array(n).fill(0) as number[];
    for (let i = 0; i < n; i++) {
      let dot = 0, compensation = 0;
      for (const [j, coefficient] of lower[i]) {
        if (j >= i) break;
        const corrected = coefficient * forward[j] - compensation;
        const next = dot + corrected;
        compensation = (next - dot) - corrected;
        dot = next;
      }
      forward[i] = (permutedRhs[i] - dot) / lower[i].get(i)!;
    }
    const result = Array(n).fill(0) as number[];
    for (let i = n - 1; i >= 0; i--) {
      let dot = 0, compensation = 0;
      for (let row = i + 1; row < n; row++) {
        const coefficient = lower[row].get(i);
        if (coefficient !== undefined) {
          const corrected = coefficient * result[row] - compensation;
          const next = dot + corrected;
          compensation = (next - dot) - corrected;
          dot = next;
        }
      }
      result[i] = (forward[i] - dot) / lower[i].get(i)!;
    }
    return result;
  };
  const unpermute = (values: number[]): number[] => {
    const result = Array(n).fill(0) as number[];
    permuted.order.forEach((original, index) => { result[original] = values[index]; });
    return result;
  };
  let solution = unpermute(solveWithFactor(factorRhs));
  const rhsNorm = vectorNorm(rhs);
  let product = multiplyLowerSymmetric(matrix, solution);
  let residual = rhs.map((value, index) => value - product[index]);
  let relativeResidual = rhsNorm === 0 ? vectorNorm(residual) : vectorNorm(residual) / rhsNorm;

  // Iterative refinement reuses the computed Cholesky factor. It improves
  // backward accuracy without changing the matrix, pivot policy or ordering.
  for (let iteration = 0; iteration < 3 && relativeResidual > 1e-12; iteration++) {
    const correctionPermuted = solveWithFactor(permuted.order.map(original => residual[original]));
    const correction = unpermute(correctionPermuted);
    const candidate = solution.map((value, index) => value + correction[index]);
    const candidateProduct = multiplyLowerSymmetric(matrix, candidate);
    const candidateResidual = rhs.map((value, index) => value - candidateProduct[index]);
    const candidateResidualNorm = vectorNorm(candidateResidual);
    const candidateRelativeResidual = rhsNorm === 0
      ? candidateResidualNorm
      : candidateResidualNorm / rhsNorm;
    if (!(candidateRelativeResidual < relativeResidual)) break;
    solution = candidate;
    residual = candidateResidual;
    relativeResidual = candidateRelativeResidual;
  }
  if (!Number.isFinite(relativeResidual)) throw new Error("Sparse Cholesky produced a non-finite residual.");
  const factorNonzeros = lower.reduce((sum, row) => sum + row.size, 0);
  return {
    solution,
    dimension: n,
    factorNonzeros,
    fillInNonzeros: Math.max(0, factorNonzeros - inputNonzeros),
    relativeResidual,
    ordering
  };
}


/** Compute a deterministic non-AMD ordering without factoring the matrix. */
export function computeSparseCholeskyOrdering(
  matrix: SparseSymmetricRows,
  ordering: "natural" | "rcm" | "minimum-degree"
): number[] {
  if (!Array.isArray(matrix) || matrix.length < 1) {
    throw new Error("Sparse Cholesky ordering requires a non-empty sparse matrix.");
  }
  for (let i = 0; i < matrix.length; i++) {
    if (!(matrix[i] instanceof Map)) throw new Error("Sparse Cholesky ordering rows must be sparse maps.");
    for (const [j, value] of matrix[i]) {
      if (!Number.isInteger(j) || j < 0 || j > i || !Number.isFinite(value)) {
        throw new Error("Sparse Cholesky ordering requires finite lower-triangular entries.");
      }
    }
  }
  if (ordering === "natural") return Array.from({ length: matrix.length }, (_, i) => i);
  if (ordering === "rcm") return reverseCuthillMcKee(matrix);
  if (ordering === "minimum-degree") return minimumDegreeOrdering(matrix);
  throw new Error("Unsupported sparse Cholesky ordering.");
}

/** Factor and solve with an explicitly computed permutation, separating ordering cost. */
export function solveSparseCholeskyWithPermutation(
  matrix: SparseSymmetricRows,
  rhs: number[],
  ordering: "natural" | "rcm" | "minimum-degree" | "amd",
  permutation: readonly number[],
  options: Omit<SparseCholeskyOptions, "ordering" | "orderingPermutation"> = {}
): SparseCholeskyResult {
  return solveSparseCholeskyInternal(matrix, rhs, { ...options, ordering }, permutation);
}

/** Synchronous sparse Cholesky API; AMD requires a verified precomputed permutation. */
export function solveSparseCholesky(
  matrix: SparseSymmetricRows,
  rhs: number[],
  options: SparseCholeskyOptions = {}
): SparseCholeskyResult {
  return solveSparseCholeskyInternal(matrix, rhs, options);
}

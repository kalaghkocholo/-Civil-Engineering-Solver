/**
 * Natural-order sparse Cholesky factorization for symmetric positive-definite systems.
 *
 * Input is a lower-triangular sparse matrix represented by row maps:
 * rows[i].get(j) stores A(i,j), for j <= i. Missing entries are zero.
 * The routine performs no pivoting or reordering; it is intended as a verified
 * kernel for SPD stiffness systems, not as a universal sparse direct solver.
 */
export type SparseSymmetricRows = Map<number, number>[];

export type SparseCholeskyOptions = {
  pivotTolerance?: number;
  maxDimension?: number;
};

export type SparseCholeskyResult = {
  solution: number[];
  dimension: number;
  factorNonzeros: number;
  fillInNonzeros: number;
  relativeResidual: number;
};

function vectorNorm(values: number[]): number {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
}

function multiplyLowerSymmetric(rows: SparseSymmetricRows, vector: number[]): number[] {
  const result = Array(vector.length).fill(0) as number[];
  for (let i = 0; i < rows.length; i++) {
    for (const [j, value] of rows[i]) {
      if (j > i) throw new Error("Sparse Cholesky input must contain lower-triangular entries only.");
      result[i] += value * vector[j];
      if (j !== i) result[j] += value * vector[i];
    }
  }
  return result;
}

export function solveSparseCholesky(
  matrix: SparseSymmetricRows,
  rhs: number[],
  options: SparseCholeskyOptions = {}
): SparseCholeskyResult {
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

  const work: Map<number, number>[] = Array.from({ length: n }, () => new Map<number, number>());
  let inputNonzeros = 0;
  let diagonalScale = 0;
  for (let i = 0; i < n; i++) {
    for (const [j, value] of matrix[i]) {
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

  const forward = Array(n).fill(0) as number[];
  for (let i = 0; i < n; i++) {
    let value = rhs[i];
    for (const [j, coefficient] of lower[i]) {
      if (j >= i) break;
      value -= coefficient * forward[j];
    }
    forward[i] = value / lower[i].get(i)!;
  }
  const solution = Array(n).fill(0) as number[];
  for (let i = n - 1; i >= 0; i--) {
    let value = forward[i];
    for (let row = i + 1; row < n; row++) {
      const coefficient = lower[row].get(i);
      if (coefficient !== undefined) value -= coefficient * solution[row];
    }
    solution[i] = value / lower[i].get(i)!;
  }

  const product = multiplyLowerSymmetric(matrix, solution);
  const residual = rhs.map((value, index) => value - product[index]);
  const rhsNorm = vectorNorm(rhs);
  const relativeResidual = rhsNorm === 0 ? vectorNorm(residual) : vectorNorm(residual) / rhsNorm;
  if (!Number.isFinite(relativeResidual)) throw new Error("Sparse Cholesky produced a non-finite residual.");
  const factorNonzeros = lower.reduce((sum, row) => sum + row.size, 0);
  return {
    solution,
    dimension: n,
    factorNonzeros,
    fillInNonzeros: Math.max(0, factorNonzeros - inputNonzeros),
    relativeResidual
  };
}

import { solveSparseCholesky, type SparseCholeskyOptions, type SparseCholeskyResult, type SparseSymmetricRows } from "./sparse-cholesky";
import { orderSparseMatrixWithSuiteSparseAmd } from "./suitesparse-amd-wasm";
import type { SuiteSparseAmdOrderingResult } from "./suitesparse-amd-adapter";

export type SuiteSparseAmdCholeskyOptions =
  Omit<SparseCholeskyOptions, "ordering" | "orderingPermutation"> & {
    /** Worker startup + AMD ordering timeout. Defaults to 60 seconds. */
    amdTimeoutMs?: number;
  };

export type SuiteSparseAmdCholeskyResult = SparseCholeskyResult & {
  amdOrdering: SuiteSparseAmdOrderingResult;
};

/** Solve with an already validated AMD permutation (also used by independent tests). */
export function solveSparseCholeskyWithAmdPermutation(
  matrix: SparseSymmetricRows,
  rhs: number[],
  amdOrdering: SuiteSparseAmdOrderingResult,
  options: Omit<SparseCholeskyOptions, "ordering" | "orderingPermutation"> = {}
): SuiteSparseAmdCholeskyResult {
  if (amdOrdering.version !== "3.3.4" || amdOrdering.status !== "ok") {
    throw new Error("Sparse Cholesky requires a successful, pinned SuiteSparse AMD 3.3.4 ordering result.");
  }
  const result = solveSparseCholesky(matrix, rhs, {
    ...options,
    ordering: "amd",
    orderingPermutation: amdOrdering.permutation
  });
  return { ...result, amdOrdering };
}

/**
 * Asynchronous entry point. AMD runs in a dedicated Worker; the TypeScript
 * Cholesky kernel consumes the verified permutation. There is deliberately no
 * silent fallback: callers must explicitly select RCM if WASM is unavailable.
 */
export async function solveSparseCholeskyWithSuiteSparseAmd(
  matrix: SparseSymmetricRows,
  rhs: number[],
  options: SuiteSparseAmdCholeskyOptions = {}
): Promise<SuiteSparseAmdCholeskyResult> {
  const { amdTimeoutMs, ...solverOptions } = options;
  const dimension = matrix.length;
  const maxDimension = solverOptions.maxDimension ?? 2_000;
  const pivotTolerance = solverOptions.pivotTolerance ?? 1e-12;
  if (!Number.isInteger(maxDimension) || maxDimension < 1
    || !Number.isInteger(dimension) || dimension < 1 || dimension > maxDimension) {
    throw new Error(`Sparse Cholesky dimension must be from 1 through ${maxDimension}.`);
  }
  if (rhs.length !== dimension || rhs.some(value => !Number.isFinite(value))) {
    throw new Error("Sparse Cholesky right-hand side must match the matrix dimension and be finite.");
  }
  if (!Number.isFinite(pivotTolerance) || pivotTolerance <= 0 || pivotTolerance >= 1) {
    throw new Error("Sparse Cholesky pivotTolerance must be in (0,1).");
  }
  const amdOrdering = await orderSparseMatrixWithSuiteSparseAmd(matrix, {
    timeoutMs: amdTimeoutMs
  });
  return solveSparseCholeskyWithAmdPermutation(matrix, rhs, amdOrdering, solverOptions);
}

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
  const amdOrdering = await orderSparseMatrixWithSuiteSparseAmd(matrix, {
    timeoutMs: amdTimeoutMs
  });
  return solveSparseCholeskyWithAmdPermutation(matrix, rhs, amdOrdering, solverOptions);
}

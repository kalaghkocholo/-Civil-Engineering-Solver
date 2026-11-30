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

/**
 * Asynchronous production entry point for the optional AMD ordering path.
 * AMD runs in a dedicated Worker; the existing TypeScript Cholesky kernel then
 * consumes the verified permutation. There is deliberately no silent fallback:
 * callers must explicitly choose RCM if WASM is unavailable or fails.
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
  const result = solveSparseCholesky(matrix, rhs, {
    ...solverOptions,
    ordering: "amd",
    orderingPermutation: amdOrdering.permutation
  });
  return { ...result, amdOrdering };
}

import { describe, expect, it } from "vitest";
import { solveSparseCholesky } from "./sparse-cholesky";
import { solveSparseCholeskyWithAmdPermutation } from "./suitesparse-amd-solver";
import type { SuiteSparseAmdOrderingResult } from "./suitesparse-amd-adapter";

function starSystem(leaves: number) {
  const matrix = Array.from({ length: leaves + 1 }, () => new Map<number, number>());
  matrix[0].set(0, leaves + 1);
  for (let leaf = 1; leaf <= leaves; leaf++) {
    matrix[leaf].set(0, -1);
    matrix[leaf].set(leaf, 2);
  }
  const rhs = Array.from({ length: leaves + 1 }, (_, index) => index + 1);
  return { matrix, rhs };
}

describe("SuiteSparse AMD to sparse Cholesky integration boundary", () => {
  it("recovers the original DOF solution and preserves residuals with an AMD permutation", () => {
    const { matrix, rhs } = starSystem(8);
    const baseline = solveSparseCholesky(matrix, rhs);
    const permutation = [1, 2, 3, 4, 5, 6, 7, 8, 0];
    const amdOrdering: SuiteSparseAmdOrderingResult = {
      version: "3.3.4",
      status: "ok",
      permutation,
      inversePermutation: [8, 0, 1, 2, 3, 4, 5, 6, 7],
      inputNonzeros: 16,
      info: {
        symmetry: 1,
        approximateFactorOffDiagonalNonzeros: 0,
        memoryBytes: 0,
        denseRowsOrColumns: 0,
        maximumFactorColumnNonzeros: 0
      }
    };
    const result = solveSparseCholeskyWithAmdPermutation(matrix, rhs, amdOrdering);
    expect(result.ordering).toBe("amd");
    expect(result.amdOrdering.permutation).toEqual(permutation);
    expect(result.relativeResidual).toBeLessThan(1e-12);
    for (let i = 0; i < rhs.length; i++) expect(result.solution[i]).toBeCloseTo(baseline.solution[i], 12);
  });

  it("rejects unsuccessful or unpinned ordering metadata before factorization", () => {
    const { matrix, rhs } = starSystem(2);
    const invalid = {
      version: "3.3.3",
      status: "ok",
      permutation: [0, 1, 2],
      inversePermutation: [0, 1, 2],
      inputNonzeros: 4,
      info: {
        symmetry: null, approximateFactorOffDiagonalNonzeros: null, memoryBytes: null,
        denseRowsOrColumns: null, maximumFactorColumnNonzeros: null
      }
    } as unknown as SuiteSparseAmdOrderingResult;
    expect(() => solveSparseCholeskyWithAmdPermutation(matrix, rhs, invalid))
      .toThrow(/pinned SuiteSparse AMD 3.3.4/);
  });
});

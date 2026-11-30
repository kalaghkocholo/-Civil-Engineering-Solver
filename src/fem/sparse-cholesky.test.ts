import { describe, expect, it } from "vitest";
import { computeSparseCholeskyOrdering, solveSparseCholesky, solveSparseCholeskyWithPermutation, type SparseSymmetricRows } from "./sparse-cholesky";

function matrix(entries: [number, number, number][], dimension: number): SparseSymmetricRows {
  const rows = Array.from({ length: dimension }, () => new Map<number, number>());
  for (const [i, j, value] of entries) rows[i].set(j, value);
  return rows;
}

describe("natural-order sparse Cholesky kernel", () => {
  it("solves a tridiagonal SPD system and reports its residual", () => {
    const A = matrix([[0,0,4],[1,0,-1],[1,1,4],[2,1,-1],[2,2,3]], 3);
    const expected = [1, 2, -1];
    const rhs = [2, 8, -5];
    const result = solveSparseCholesky(A, rhs);
    expect(result.solution[0]).toBeCloseTo(expected[0], 12);
    expect(result.solution[1]).toBeCloseTo(expected[1], 12);
    expect(result.solution[2]).toBeCloseTo(expected[2], 12);
    expect(result.relativeResidual).toBeLessThan(1e-12);
    expect(result.factorNonzeros).toBe(5);
    expect(result.fillInNonzeros).toBe(0);
    expect(result.ordering).toBe("natural");
  });

  it("creates fill-in for a sparse SPD matrix under natural ordering", () => {
    const A = matrix([[0,0,4],[1,0,-1],[1,1,4],[2,0,-1],[2,2,4]], 3);
    const result = solveSparseCholesky(A, [2, 6, 3]);
    expect(result.solution.every(Number.isFinite)).toBe(true);
    expect(result.fillInNonzeros).toBeGreaterThan(0);
    expect(result.relativeResidual).toBeLessThan(1e-12);
  });

  it("uses RCM to reduce fill-in on a star-connected SPD system without changing the solution", () => {
    const leaves = 8;
    const entries: [number, number, number][] = [[0, 0, leaves + 1]];
    for (let leaf = 1; leaf <= leaves; leaf++) entries.push([leaf, 0, -1], [leaf, leaf, 2]);
    const A = matrix(entries, leaves + 1);
    const rhs = Array.from({ length: leaves + 1 }, (_, index) => index + 1);
    const natural = solveSparseCholesky(A, rhs);
    const rcm = solveSparseCholesky(A, rhs, { ordering: "rcm" });
    expect(rcm.ordering).toBe("rcm");
    expect(rcm.fillInNonzeros).toBeLessThan(natural.fillInNonzeros);
    expect(rcm.relativeResidual).toBeLessThan(1e-12);
    for (let i = 0; i < rhs.length; i++) {
      expect(rcm.solution[i]).toBeCloseTo(natural.solution[i], 12);
    }
  });


  it("minimum-degree ordering reduces star-graph fill and preserves the solution", () => {
    const leaves = 8;
    const entries: [number, number, number][] = [[0, 0, leaves + 1]];
    for (let leaf = 1; leaf <= leaves; leaf++) entries.push([leaf, 0, -1], [leaf, leaf, 2]);
    const A = matrix(entries, leaves + 1);
    const rhs = Array.from({ length: leaves + 1 }, (_, index) => index + 1);
    const natural = solveSparseCholesky(A, rhs);
    const minimumDegree = solveSparseCholesky(A, rhs, { ordering: "minimum-degree" });
    expect(minimumDegree.ordering).toBe("minimum-degree");
    expect(minimumDegree.fillInNonzeros).toBeLessThan(natural.fillInNonzeros);
    expect(minimumDegree.relativeResidual).toBeLessThan(1e-12);
    for (let i = 0; i < rhs.length; i++) {
      expect(minimumDegree.solution[i]).toBeCloseTo(natural.solution[i], 12);
    }
  });

  it("uses a precomputed AMD permutation without changing the physical solution", () => {
    const leaves = 8;
    const entries: [number, number, number][] = [[0, 0, leaves + 1]];
    for (let leaf = 1; leaf <= leaves; leaf++) entries.push([leaf, 0, -1], [leaf, leaf, 2]);
    const A = matrix(entries, leaves + 1);
    const rhs = Array.from({ length: leaves + 1 }, (_, index) => index + 1);
    const natural = solveSparseCholesky(A, rhs);
    const permutation = [1, 2, 3, 4, 5, 6, 7, 8, 0];
    const amd = solveSparseCholesky(A, rhs, { ordering: "amd", orderingPermutation: permutation });
    expect(amd.ordering).toBe("amd");
    expect(amd.relativeResidual).toBeLessThan(1e-12);
    for (let i = 0; i < rhs.length; i++) expect(amd.solution[i]).toBeCloseTo(natural.solution[i], 12);
  });

  it("requires a bijective precomputed permutation for AMD and rejects it for other orderings", () => {
    const A = matrix([[0, 0, 2], [1, 0, -1], [1, 1, 2]], 2);
    expect(() => solveSparseCholesky(A, [1, 1], { ordering: "amd" })).toThrow(/precomputed permutation/);
    expect(() => solveSparseCholesky(A, [1, 1], { ordering: "amd", orderingPermutation: [0, 0] })).toThrow(/bijection/);
    expect(() => solveSparseCholesky(A, [1, 1], { ordering: "natural", orderingPermutation: [0, 1] })).toThrow(/only with ordering=amd/);
  });

  it("separates deterministic ordering from the factor-and-solve stage", () => {
    const leaves = 8;
    const entries: [number, number, number][] = [[0, 0, leaves + 1]];
    for (let leaf = 1; leaf <= leaves; leaf++) entries.push([leaf, 0, -1], [leaf, leaf, 2]);
    const A = matrix(entries, leaves + 1);
    const rhs = Array.from({ length: leaves + 1 }, (_, index) => index + 1);
    const baseline = solveSparseCholesky(A, rhs);
    for (const ordering of ["natural", "rcm", "minimum-degree"] as const) {
      const permutation = computeSparseCholeskyOrdering(A, ordering);
      const result = solveSparseCholeskyWithPermutation(A, rhs, ordering, permutation);
      expect(permutation).toHaveLength(A.length);
      expect(new Set(permutation).size).toBe(A.length);
      expect(result.relativeResidual).toBeLessThan(1e-12);
      for (let i = 0; i < rhs.length; i++) expect(result.solution[i]).toBeCloseTo(baseline.solution[i], 12);
    }
  });

  it("rejects invalid ordering and malformed upper-triangular input", () => {
    expect(() => solveSparseCholesky(matrix([[0,0,1]], 1), [1], { ordering: "bad" as "natural" })).toThrow(/ordering/);
    expect(() => solveSparseCholesky([new Map([[0, 1]])], [1], { ordering: "rcm" })).not.toThrow();
    expect(() => solveSparseCholesky([new Map([[0, 1], [1, 0.2]]), new Map([[1, 1]])], [1, 1], { ordering: "rcm" })).toThrow(/lower-triangular/);
  });

  it("rejects non-positive pivots instead of silently regularizing the system", () => {
    const indefinite = matrix([[0,0,1],[1,0,2],[1,1,1]], 2);
    expect(() => solveSparseCholesky(indefinite, [1, 1])).toThrow(/non-positive|singular pivot/);
  });

  it("validates matrix dimensions, triangular storage and finite values", () => {
    expect(() => solveSparseCholesky(matrix([[0,0,1]], 1), [])).toThrow(/right-hand side/);
    expect(() => solveSparseCholesky(matrix([[0,0,1]], 1), [1], { maxDimension: 0 })).toThrow(/dimension/);
    expect(() => solveSparseCholesky([new Map([[1, 1]])], [1])).toThrow(/lower-triangular/);
    expect(() => solveSparseCholesky([new Map([[0, Number.NaN]])], [1])).toThrow(/finite lower-triangular/);
  });

  it("rejects a numerically singular positive diagonal pivot", () => {
    const nearSingular = matrix([[0,0,1],[1,0,0.5],[1,1,0.25 + 1e-15]], 2);
    expect(() => solveSparseCholesky(nearSingular, [1, 1])).toThrow(/singular pivot/);
  });
});

import { describe, expect, it } from "vitest";
import type { SparseSymmetricRows } from "./sparse-cholesky";
import {
  buildSuiteSparseAmdCsc,
  createSuiteSparseAmdAdapter,
  SUITESPARSE_AMD_VERSION,
  type SuiteSparseAmdNativeModule
} from "./suitesparse-amd-adapter";

function rows(dimension: number, entries: [number, number, number][]): SparseSymmetricRows {
  const result = Array.from({ length: dimension }, () => new Map<number, number>());
  for (const [row, column, value] of entries) result[row].set(column, value);
  return result;
}

describe("SuiteSparse AMD adapter boundary", () => {
  it("builds sorted, duplicate-free symmetric CSC from lower-triangular storage", () => {
    const csc = buildSuiteSparseAmdCsc(rows(4, [
      [0, 0, 5], [1, 0, -1], [1, 1, 5], [2, 0, 0],
      [2, 1, -2], [2, 2, 5], [3, 3, 5]
    ]));
    expect(csc.dimension).toBe(4);
    expect([...csc.columnPointers]).toEqual([0, 1, 3, 4, 4]);
    expect([...csc.rowIndices]).toEqual([1, 0, 2, 1]);
    for (let column = 0; column < csc.dimension; column++) {
      const values = [...csc.rowIndices.slice(csc.columnPointers[column], csc.columnPointers[column + 1])];
      expect(values).toEqual([...values].sort((a, b) => a - b));
      expect(new Set(values).size).toBe(values.length);
    }
  });

  it("omits numerical zeros and diagonal entries from the graph pattern", () => {
    const csc = buildSuiteSparseAmdCsc(rows(2, [[0, 0, 10], [1, 0, 0], [1, 1, 10]]));
    expect([...csc.columnPointers]).toEqual([0, 0, 0]);
    expect(csc.rowIndices).toHaveLength(0);
  });

  it("rejects malformed lower-triangular input before crossing the native boundary", () => {
    expect(() => buildSuiteSparseAmdCsc([])).toThrow(/non-empty/);
    expect(() => buildSuiteSparseAmdCsc([new Map([[1, 1]])])).toThrow(/lower-triangular/);
    expect(() => buildSuiteSparseAmdCsc([new Map([[0, Number.NaN]])])).toThrow(/finite/);
  });

  it("accepts only the pinned AMD version", () => {
    const wrongVersion: SuiteSparseAmdNativeModule = {
      version: "3.3.3",
      orderCsc: () => ({ status: 0, permutation: new Int32Array([0]) })
    };
    expect(() => createSuiteSparseAmdAdapter(wrongVersion)).toThrow(/pinned 3.3.4/);
  });

  it("validates the native permutation and returns its inverse and AMD statistics", () => {
    const native: SuiteSparseAmdNativeModule = {
      version: SUITESPARSE_AMD_VERSION,
      orderCsc: input => ({
        status: 0,
        permutation: new Int32Array([2, 0, 1]),
        info: new Float64Array([
          0, input.dimension, input.rowIndices.length, 1, 0, 6, 0, 256, 0, 9,
          0, 0, 0, 4, 0, 0, 0, 0, 0, 0
        ])
      })
    };
    const result = createSuiteSparseAmdAdapter(native).order(rows(3, [
      [0, 0, 4], [1, 0, -1], [1, 1, 4], [2, 1, -1], [2, 2, 4]
    ]));
    expect(result.version).toBe("3.3.4");
    expect(result.status).toBe("ok");
    expect(result.permutation).toEqual([2, 0, 1]);
    expect(result.inversePermutation).toEqual([1, 2, 0]);
    expect(result.inputNonzeros).toBe(4);
    expect(result.info).toEqual({
      symmetry: 1,
      approximateFactorOffDiagonalNonzeros: 9,
      memoryBytes: 256,
      denseRowsOrColumns: 0,
      maximumFactorColumnNonzeros: 4
    });
  });

  it("rejects duplicate, out-of-range and malformed native permutations", () => {
    const duplicate: SuiteSparseAmdNativeModule = {
      version: SUITESPARSE_AMD_VERSION,
      orderCsc: () => ({ status: 0, permutation: new Int32Array([0, 0]) })
    };
    expect(() => createSuiteSparseAmdAdapter(duplicate).order(rows(2, [[0, 0, 2], [1, 1, 2]])))
      .toThrow(/not a bijection/);
    const outOfRange: SuiteSparseAmdNativeModule = {
      version: SUITESPARSE_AMD_VERSION,
      orderCsc: () => ({ status: 0, permutation: new Int32Array([0, 2]) })
    };
    expect(() => createSuiteSparseAmdAdapter(outOfRange).order(rows(2, [[0, 0, 2], [1, 1, 2]])))
      .toThrow(/not a bijection/);
    const malformed: SuiteSparseAmdNativeModule = {
      version: SUITESPARSE_AMD_VERSION,
      orderCsc: () => ({ status: 0, permutation: new Int32Array([0]) })
    };
    expect(() => createSuiteSparseAmdAdapter(malformed).order(rows(2, [[0, 0, 2], [1, 1, 2]])))
      .toThrow(/wrong type or dimension/);
  });

  it("surfaces SuiteSparse AMD's jumbled-input status rather than hiding it", () => {
    const native: SuiteSparseAmdNativeModule = {
      version: SUITESPARSE_AMD_VERSION,
      orderCsc: () => ({ status: 1, permutation: new Int32Array([1, 0]) })
    };
    const result = createSuiteSparseAmdAdapter(native).order(rows(2, [[0, 0, 2], [1, 0, -1], [1, 1, 2]]));
    expect(result.status).toBe("ok-but-jumbled");
  });

  it("rejects native errors and malformed AMD_INFO arrays", () => {
    const failed: SuiteSparseAmdNativeModule = {
      version: SUITESPARSE_AMD_VERSION,
      orderCsc: () => ({ status: -1, permutation: new Int32Array([0]) })
    };
    expect(() => createSuiteSparseAmdAdapter(failed).order(rows(1, [[0, 0, 1]]))).toThrow(/invalid status/);
    const badInfo: SuiteSparseAmdNativeModule = {
      version: SUITESPARSE_AMD_VERSION,
      orderCsc: () => ({ status: 0, permutation: new Int32Array([0]), info: new Float64Array(4) })
    };
    expect(() => createSuiteSparseAmdAdapter(badInfo).order(rows(1, [[0, 0, 1]]))).toThrow(/AMD_INFO/);
  });
});

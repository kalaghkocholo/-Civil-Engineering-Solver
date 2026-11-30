import type { SparseSymmetricRows } from "./sparse-cholesky";

/**
 * Version-pinned boundary for a small SuiteSparse AMD 3.3.4 C/WASM shim.
 *
 * The shim is deliberately injected: this TypeScript package does not pretend
 * that its exact minimum-degree heuristic is SuiteSparse AMD. The native/WASM
 * artifact must implement this narrow CSC-in / permutation-out contract.
 */
export const SUITESPARSE_AMD_VERSION = "3.3.4" as const;

export type SuiteSparseAmdCscInput = {
  dimension: number;
  /** CSC column pointers; Ap[0] = 0 and Ap[n] = rowIndices.length. */
  columnPointers: Int32Array;
  /** Sorted, unique, zero-based row indices in each CSC column. */
  rowIndices: Int32Array;
};

export type SuiteSparseAmdNativeResult = {
  /** SuiteSparse AMD status: 0 = AMD_OK, 1 = AMD_OK_BUT_JUMBLED. */
  status: number;
  /** AMD convention: permutation[k] is the original index at new position k. */
  permutation: Int32Array;
  /** Optional AMD_INFO array (20 doubles in AMD 3.3.4). */
  info?: Float64Array;
};

export type SuiteSparseAmdNativeModule = {
  readonly version: string;
  orderCsc(input: SuiteSparseAmdCscInput): SuiteSparseAmdNativeResult;
};

export type SuiteSparseAmdOrderingResult = {
  version: typeof SUITESPARSE_AMD_VERSION;
  status: "ok" | "ok-but-jumbled";
  permutation: number[];
  inversePermutation: number[];
  inputNonzeros: number;
  info: {
    symmetry: number | null;
    approximateFactorOffDiagonalNonzeros: number | null;
    memoryBytes: number | null;
    denseRowsOrColumns: number | null;
    maximumFactorColumnNonzeros: number | null;
  };
};

const INT32_MAX = 0x7fffffff;
const AMD_INFO_SIZE = 20;

/**
 * Convert the lower-triangular symmetric row-map representation to the
 * structurally symmetric CSC pattern expected by amd_order/amd_l_order.
 * Numeric values and diagonal entries are intentionally omitted: AMD orders
 * the graph pattern of A + A^T, not the numerical matrix.
 */
export function buildSuiteSparseAmdCsc(matrix: SparseSymmetricRows): SuiteSparseAmdCscInput {
  if (!Array.isArray(matrix) || matrix.length < 1 || matrix.length > INT32_MAX) {
    throw new Error("SuiteSparse AMD requires a non-empty matrix within the signed 32-bit dimension limit.");
  }
  const n = matrix.length;
  const columns: number[][] = Array.from({ length: n }, () => []);
  for (let row = 0; row < n; row++) {
    const entries = matrix[row];
    if (!(entries instanceof Map)) throw new Error("SuiteSparse AMD input rows must be sparse maps.");
    for (const [column, value] of entries) {
      if (!Number.isSafeInteger(column) || column < 0 || column > row || !Number.isFinite(value)) {
        throw new Error("SuiteSparse AMD input must contain finite lower-triangular entries with valid indices.");
      }
      if (value !== 0 && column !== row) {
        columns[column].push(row);
        columns[row].push(column);
      }
    }
  }

  let nonzeros = 0;
  const columnPointers = new Int32Array(n + 1);
  const normalizedColumns = columns.map(column => [...new Set(column)].sort((a, b) => a - b));
  for (let column = 0; column < n; column++) {
    nonzeros += normalizedColumns[column].length;
    if (nonzeros > INT32_MAX) throw new Error("SuiteSparse AMD CSC pattern exceeds the signed 32-bit nonzero limit.");
    columnPointers[column + 1] = nonzeros;
  }
  const rowIndices = new Int32Array(nonzeros);
  let cursor = 0;
  for (const column of normalizedColumns) {
    for (const row of column) rowIndices[cursor++] = row;
  }
  return { dimension: n, columnPointers, rowIndices };
}

function infoValue(info: Float64Array | undefined, index: number): number | null {
  if (!info || info.length !== AMD_INFO_SIZE) return null;
  const value = info[index];
  return Number.isFinite(value) ? value : null;
}

/** Validate and decode a native AMD result against the exact CSC input. */
export function validateSuiteSparseAmdNativeResult(
  dimension: number,
  inputNonzeros: number,
  native: SuiteSparseAmdNativeResult
): SuiteSparseAmdOrderingResult {
  if (!Number.isInteger(dimension) || dimension < 1 || !Number.isInteger(inputNonzeros) || inputNonzeros < 0) {
    throw new Error("SuiteSparse AMD result validation received invalid input dimensions.");
  }
  if (!native || (native.status !== 0 && native.status !== 1)) {
    throw new Error("SuiteSparse AMD ordering failed with an invalid status.");
  }
  if (!(native.permutation instanceof Int32Array) || native.permutation.length !== dimension) {
    throw new Error("SuiteSparse AMD returned a permutation with the wrong type or dimension.");
  }
  const permutation = Array.from(native.permutation);
  const seen = new Uint8Array(dimension);
  const inversePermutation = Array(csc.dimension).fill(-1) as number[];
  for (let position = 0; position < permutation.length; position++) {
    const original = permutation[position];
    if (!Number.isInteger(original) || original < 0 || original >= dimension || seen[original]) {
      throw new Error("SuiteSparse AMD returned a permutation that is not a bijection.");
    }
    seen[original] = 1;
    inversePermutation[original] = position;
  }
  const info = native.info;
  if (info !== undefined && (!(info instanceof Float64Array) || info.length !== AMD_INFO_SIZE)) {
    throw new Error("SuiteSparse AMD returned a malformed AMD_INFO statistics array.");
  }
  return {
    version: SUITESPARSE_AMD_VERSION,
    status: native.status === 0 ? "ok" : "ok-but-jumbled",
    permutation,
    inversePermutation,
    inputNonzeros,
    info: {
      symmetry: infoValue(info, 3),
      approximateFactorOffDiagonalNonzeros: infoValue(info, 9),
      memoryBytes: infoValue(info, 7),
      denseRowsOrColumns: infoValue(info, 6),
      maximumFactorColumnNonzeros: infoValue(info, 13)
    }
  };
}

export function createSuiteSparseAmdAdapter(module: SuiteSparseAmdNativeModule) {
  if (!module || module.version !== SUITESPARSE_AMD_VERSION || typeof module.orderCsc !== "function") {
    throw new Error(`SuiteSparse AMD adapter requires the pinned ${SUITESPARSE_AMD_VERSION} module.`);
  }
  return {
    version: SUITESPARSE_AMD_VERSION,
    order(matrix: SparseSymmetricRows): SuiteSparseAmdOrderingResult {
      const csc = buildSuiteSparseAmdCsc(matrix);
      return validateSuiteSparseAmdNativeResult(csc.dimension, csc.rowIndices.length, module.orderCsc(csc));
    }
  };
}

import type {
  SuiteSparseAmdCscInput,
  SuiteSparseAmdNativeModule,
  SuiteSparseAmdNativeResult
} from "./suitesparse-amd-adapter";

export type EmscriptenSuiteSparseAmdModule = {
  readonly HEAP32: Int32Array;
  readonly HEAPF64: Float64Array;
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  _civil_amd_order(
    dimension: number,
    columnPointers: number,
    rowIndices: number,
    permutation: number,
    info: number
  ): number;
  _civil_amd_version(): number;
};

const PINNED_VERSION_CODE = 30304;
const AMD_INFO_SIZE = 20;
const INT32_MAX = 0x7fffffff;

function allocate(module: EmscriptenSuiteSparseAmdModule, bytes: number): number {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > INT32_MAX) {
    throw new Error("SuiteSparse AMD WASM allocation size is invalid.");
  }
  const pointer = module._malloc(Math.max(bytes, Int32Array.BYTES_PER_ELEMENT));
  if (!Number.isInteger(pointer) || pointer <= 0) {
    throw new Error("SuiteSparse AMD WASM could not allocate its input/output buffers.");
  }
  return pointer;
}

/**
 * Adapts the narrow C ABI to the TypeScript native-module contract.
 * All WASM allocations are scoped to one call and freed in a finally block.
 */
export function createEmscriptenSuiteSparseAmdModule(
  module: EmscriptenSuiteSparseAmdModule
): SuiteSparseAmdNativeModule {
  if (!module || typeof module._civil_amd_version !== "function"
    || module._civil_amd_version() !== PINNED_VERSION_CODE) {
    throw new Error("Loaded WebAssembly binary is not the pinned SuiteSparse AMD 3.3.4 build.");
  }

  return {
    version: "3.3.4",
    orderCsc(input: SuiteSparseAmdCscInput): SuiteSparseAmdNativeResult {
      if (!input || !(input.columnPointers instanceof Int32Array)
        || !(input.rowIndices instanceof Int32Array)) {
        throw new Error("SuiteSparse AMD WASM received malformed CSC arrays.");
      }
      const n = input.dimension;
      const nz = input.rowIndices.length;
      if (!Number.isInteger(n) || n < 1 || n > INT32_MAX
        || !Number.isInteger(nz) || nz < 0
        || input.columnPointers.length !== n + 1
        || input.columnPointers[0] !== 0
        || input.columnPointers[n] !== nz
        || input.columnPointers.byteLength > INT32_MAX
        || input.rowIndices.byteLength > INT32_MAX) {
        throw new Error("SuiteSparse AMD WASM received malformed CSC dimensions or pointers.");
      }
      let previousPointer = 0;
      for (let column = 0; column < n; column++) {
        const start = input.columnPointers[column];
        const end = input.columnPointers[column + 1];
        if (start !== previousPointer || end < start || end > nz) {
          throw new Error("SuiteSparse AMD WASM received non-monotone or out-of-range CSC column pointers.");
        }
        let previousRow = -1;
        for (let index = start; index < end; index++) {
          const row = input.rowIndices[index];
          if (row < 0 || row >= n || row <= previousRow) {
            throw new Error("SuiteSparse AMD WASM requires in-range, strictly increasing row indices in every CSC column.");
          }
          previousRow = row;
        }
        previousPointer = end;
      }
      for (let column = 0; column < n; column++) {
        for (let index = input.columnPointers[column]; index < input.columnPointers[column + 1]; index++) {
          const row = input.rowIndices[index];
          if (row === column) continue;
          let low = input.columnPointers[row];
          let high = input.columnPointers[row + 1] - 1;
          let found = false;
          while (low <= high) {
            const middle = (low + high) >>> 1;
            const candidate = input.rowIndices[middle];
            if (candidate === column) { found = true; break; }
            if (candidate < column) low = middle + 1;
            else high = middle - 1;
          }
          if (!found) throw new Error("SuiteSparse AMD WASM requires a structurally symmetric CSC pattern.");
        }
      }

      let apPointer = 0;
      let aiPointer = 0;
      let permutationPointer = 0;
      let infoPointer = 0;
      try {
        apPointer = allocate(module, input.columnPointers.byteLength);
        aiPointer = allocate(module, input.rowIndices.byteLength);
        permutationPointer = allocate(module, n * Int32Array.BYTES_PER_ELEMENT);
        infoPointer = allocate(module, AMD_INFO_SIZE * Float64Array.BYTES_PER_ELEMENT);

        module.HEAP32.set(input.columnPointers, apPointer / Int32Array.BYTES_PER_ELEMENT);
        if (nz > 0) module.HEAP32.set(input.rowIndices, aiPointer / Int32Array.BYTES_PER_ELEMENT);

        const status = module._civil_amd_order(
          n, apPointer, aiPointer, permutationPointer, infoPointer
        );
        // Re-read heap views after the call: malloc inside WASM may grow memory.
        const permutation = module.HEAP32.slice(
          permutationPointer / Int32Array.BYTES_PER_ELEMENT,
          permutationPointer / Int32Array.BYTES_PER_ELEMENT + n
        );
        const info = module.HEAPF64.slice(
          infoPointer / Float64Array.BYTES_PER_ELEMENT,
          infoPointer / Float64Array.BYTES_PER_ELEMENT + AMD_INFO_SIZE
        );
        return { status, permutation, info };
      } finally {
        if (infoPointer) module._free(infoPointer);
        if (permutationPointer) module._free(permutationPointer);
        if (aiPointer) module._free(aiPointer);
        if (apPointer) module._free(apPointer);
      }
    }
  };
}

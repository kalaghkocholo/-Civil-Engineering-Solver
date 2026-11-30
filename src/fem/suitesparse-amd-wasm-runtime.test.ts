import { describe, expect, it, vi } from "vitest";
import { createEmscriptenSuiteSparseAmdModule, type EmscriptenSuiteSparseAmdModule } from "./suitesparse-amd-wasm-runtime";

let nextPointer = 8;
function fakeWasm(version = 30304) {
  const memory = new ArrayBuffer(64 * 1024);
  const module: EmscriptenSuiteSparseAmdModule = {
    HEAP32: new Int32Array(memory),
    HEAPF64: new Float64Array(memory),
    _malloc: vi.fn((bytes: number) => {
      const pointer = Math.ceil(nextPointer / 8) * 8;
      nextPointer = pointer + Math.max(bytes, 8);
      return pointer;
    }),
    _free: vi.fn(),
    _civil_amd_version: () => version,
    _civil_amd_order: vi.fn((n: number, ap: number, ai: number, p: number, info: number): number => {
      expect(module.HEAP32[ap / 4]).toBe(0);
      expect(module.HEAP32[ap / 4 + n]).toBe(4);
      expect(module.HEAP32[ai / 4]).toBe(1);
      module.HEAP32.set([2, 0, 1], p / 4);
      module.HEAPF64[info / 8 + 1] = n;
      module.HEAPF64[info / 8 + 2] = 4;
      module.HEAPF64[info / 8 + 3] = 1;
      module.HEAPF64[info / 8 + 9] = 7;
      module.HEAPF64[info / 8 + 13] = 3;
      return 0;
    })
  };
  return module;
}


describe("SuiteSparse AMD Emscripten memory bridge", () => {
  it("copies CSC buffers into WASM, returns owned copies and frees every allocation", () => {
    nextPointer = 8;
    const wasm = fakeWasm();
    const native = createEmscriptenSuiteSparseAmdModule(wasm);
    const result = native.orderCsc({
      dimension: 3,
      columnPointers: new Int32Array([0, 1, 3, 4]),
      rowIndices: new Int32Array([1, 0, 2, 1])
    });
    expect(native.version).toBe("3.3.4");
    expect(result.status).toBe(0);
    expect([...result.permutation]).toEqual([2, 0, 1]);
    expect(result.info?.[9]).toBe(7);
    expect(wasm._civil_amd_order).toHaveBeenCalledOnce();
    expect(wasm._free).toHaveBeenCalledTimes(4);
  });

  it.each([
    {
      name: "non-monotone column pointers",
      columnPointers: new Int32Array([0, 2, 1, 4]),
      rowIndices: new Int32Array([0, 1, 0, 2])
    },
    {
      name: "duplicate or unsorted row indices",
      columnPointers: new Int32Array([0, 2, 3, 4]),
      rowIndices: new Int32Array([1, 1, 0, 1])
    },
    {
      name: "out-of-range row index",
      columnPointers: new Int32Array([0, 1, 3, 4]),
      rowIndices: new Int32Array([3, 0, 2, 1])
    }
  ])("rejects malformed CSC input before allocating WASM memory: $name", fixture => {
    nextPointer = 8;
    const wasm = fakeWasm();
    const native = createEmscriptenSuiteSparseAmdModule(wasm);
    expect(() => native.orderCsc({
      dimension: 3,
      columnPointers: fixture.columnPointers,
      rowIndices: fixture.rowIndices
    })).toThrow(/CSC|row indices/);
    expect(wasm._malloc).not.toHaveBeenCalled();
    expect(wasm._civil_amd_order).not.toHaveBeenCalled();
  });


  it("rejects null and structurally asymmetric CSC before allocating WASM memory", () => {
    const wasm = fakeWasm();
    const native = createEmscriptenSuiteSparseAmdModule(wasm);
    expect(() => native.orderCsc(null as unknown as {
      dimension: number;
      columnPointers: Int32Array;
      rowIndices: Int32Array;
    })).toThrow(/malformed CSC arrays/);
    expect(() => native.orderCsc({
      dimension: 2,
      columnPointers: new Int32Array([0, 1, 1]),
      rowIndices: new Int32Array([1])
    })).toThrow(/structurally symmetric/);
    expect(wasm._malloc).not.toHaveBeenCalled();
    expect(wasm._civil_amd_order).not.toHaveBeenCalled();
  });

  it("rejects a WASM binary whose embedded AMD version is not pinned", () => {
    expect(() => createEmscriptenSuiteSparseAmdModule(fakeWasm(30303)))
      .toThrow(/pinned SuiteSparse AMD 3.3.4/);
  });
});

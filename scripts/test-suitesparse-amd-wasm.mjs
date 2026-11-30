import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const modulePath = resolve(process.argv[2] ?? "artifacts/amd-wasm/suitesparse-amd.mjs");
const { default: createModule } = await import(pathToFileURL(modulePath).href);
assert.equal(typeof createModule, "function");
const wasm = await createModule();
assert.equal(wasm._civil_amd_version(), 30304);

const n = 4;
const ap = new Int32Array([0, 1, 3, 5, 6]);
const ai = new Int32Array([1, 0, 2, 1, 3, 2]);
const apPtr = wasm._malloc(ap.byteLength);
const aiPtr = wasm._malloc(Math.max(ai.byteLength, 4));
const pPtr = wasm._malloc(n * 4);
const infoPtr = wasm._malloc(20 * 8);
assert.ok(apPtr && aiPtr && pPtr && infoPtr);
try {
  wasm.HEAP32.set(ap, apPtr / 4);
  wasm.HEAP32.set(ai, aiPtr / 4);
  assert.equal(wasm._civil_amd_order(n, apPtr, aiPtr, pPtr, infoPtr), 0);
  const p = Array.from(wasm.HEAP32.slice(pPtr / 4, pPtr / 4 + n));
  assert.deepEqual([...p].sort((a, b) => a - b), [0, 1, 2, 3]);
  const info = wasm.HEAPF64.slice(infoPtr / 8, infoPtr / 8 + 20);
  assert.equal(info[1], n);
  assert.equal(info[2], ai.length);
  assert.equal(info[3], 1);
  assert.ok(Number.isFinite(info[9]));
  assert.ok(Number.isFinite(info[13]));
  // Invalid row indices must be rejected by the C ABI before entering AMD.
  module.HEAP32[aiPtr / 4] = n;
  assert.equal(module._civil_amd_order(n, apPtr, aiPtr, pPtr, infoPtr), -2);
  module.HEAP32.set([0, 1, 1], apPtr / 4);
  module.HEAP32[aiPtr / 4] = 1;
  assert.equal(module._civil_amd_order(2, apPtr, aiPtr, pPtr, infoPtr), -2, "C ABI must reject asymmetric CSC");
} finally {
  wasm._free(infoPtr); wasm._free(pPtr); wasm._free(aiPtr); wasm._free(apPtr);
}
console.log("CIVIL_SUITE_SPARSE_AMD_WASM_SMOKE_OK version=3.3.4");

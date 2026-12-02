const { parentPort } = require("node:worker_threads");
const wasm = require("./pkg/civil_rust_wasm_q4_prototype.js");

try {
  const values = wasm.faer_sparse_spd_smoke();
  parentPort.postMessage({ ok: true, values: Array.from(values) });
  parentPort.close();
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: error && error.stack ? error.stack : String(error)
  });
  parentPort.close();
}

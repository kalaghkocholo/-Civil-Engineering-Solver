const assert = require("node:assert/strict");
const path = require("node:path");
const { Worker } = require("node:worker_threads");

const worker = new Worker(path.join(__dirname, "smoke-worker.cjs"));
let receivedResult = false;
const timeout = setTimeout(() => {
  if (!receivedResult) {
    console.error("WASM Worker did not respond within 15 seconds.");
    process.exitCode = 1;
    worker.terminate();
  }
}, 15000);

worker.once("message", payload => {
  try {
    assert.equal(payload && payload.ok, true, payload && payload.error ? payload.error : "WASM worker returned an invalid response");
    assert.ok(Array.isArray(payload.values), "WASM worker did not return a numeric vector");
    assert.equal(payload.values.length, 3);
    assert.ok(Math.abs(payload.values[0] - 1 / 11) < 1e-12, "first solution component differs from reference");
    assert.ok(Math.abs(payload.values[1] - 7 / 11) < 1e-12, "second solution component differs from reference");
    assert.ok(Number.isFinite(payload.values[2]) && payload.values[2] < 1e-12, "residual is not within tolerance");
    receivedResult = true;
    clearTimeout(timeout);
    console.log("Node Worker WASM sparse-LLT ABI smoke passed.");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
    clearTimeout(timeout);
  }
});

worker.once("error", error => {
  console.error(error);
  clearTimeout(timeout);
  process.exitCode = 1;
});

worker.once("exit", code => {
  clearTimeout(timeout);
  if (!receivedResult && process.exitCode === undefined) {
    console.error("WASM Worker exited without returning a result.");
    process.exitCode = code || 1;
  } else if (code !== 0 && process.exitCode === undefined) {
    process.exitCode = code;
  }
});

const assert = require("node:assert/strict");
const path = require("node:path");
const { Worker } = require("node:worker_threads");

function displacementsChanged(candidate, baseline) {
  const reference = new Map((baseline.results && baseline.results.displacements || [])
    .map(value => [value.entityId, value]));
  return (candidate.results && candidate.results.displacements || []).some(value => {
    const original = reference.get(value.entityId);
    return !original || Math.abs(value.ux - original.ux) > 1e-14
      || Math.abs(value.uy - original.uy) > 1e-14;
  });
}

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
    assert.equal(payload.contract && payload.contract.status, "completed", "Q4 contract adapter did not complete");
    assert.equal(payload.contract.requestId, "node-worker-q4-contract-smoke");
    assert.equal(payload.contract.displacements.length, 4);
    assert.equal(payload.contract.stressCount, 4);
    assert.equal(payload.contract.gaussPointCount, 4);
    assert.equal(payload.contract.converged, true);
    assert.equal(payload.loadActions && payload.loadActions.edgeTractionChanged, true,
      "camelCase edgeTractions did not affect the compiled WASM solution");
    assert.equal(payload.loadActions && payload.loadActions.bodyForceChanged, true,
      "camelCase bodyForces did not affect the compiled WASM solution");
    const topRight = payload.contract.displacements.find(value => value.entityId === "n3");
    assert.ok(Math.abs(topRight.ux - 1.0e-4) < 1.0e-12, "WASM Q4 displacement differs from affine reference");
    assert.ok(Math.abs(topRight.uy + 3.0e-5) < 1.0e-12, "WASM Q4 transverse displacement differs from affine reference");
    assert.equal(payload.planeStrain && payload.planeStrain.status, "completed");
    assert.equal(payload.planeStrain.elementFormulation, "bbar");
    assert.ok(Number.isFinite(payload.planeStrain.stressZz) && Math.abs(payload.planeStrain.stressZz) > 1e-8);
    assert.equal(payload.planeStrain.strainZz, 0);
    receivedResult = true;
    clearTimeout(timeout);
    console.log("Node Worker WASM sparse-LLT and Q4 contract-v1 solve smoke passed.");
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

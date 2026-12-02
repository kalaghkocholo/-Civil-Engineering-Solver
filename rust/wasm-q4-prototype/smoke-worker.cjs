const { parentPort } = require("node:worker_threads");
const wasm = require("./pkg/civil_rust_wasm_q4_prototype.js");

try {
  const values = wasm.faer_sparse_spd_smoke();
  const request = {
    requestId: "node-worker-q4-contract-smoke",
    model: {
      contractVersion: 1,
      modelId: "node-worker-single-q4",
      units: "SI",
      analysis: {
        type: "linear-static",
        elementFamily: "q4-2d",
        formulation: "plane-stress",
        elementFormulation: "standard"
      },
      model: {
        nodes: [
          { id: "n1", x: 0.0, y: 0.0 },
          { id: "n2", x: 1.0, y: 0.0 },
          { id: "n3", x: 1.0, y: 1.0 },
          { id: "n4", x: 0.0, y: 1.0 }
        ],
        materials: [
          { id: "steel", E: 210000000000.0, nu: 0.3, thickness: 0.01 }
        ],
        elements: [
          { id: "e1", nodes: ["n1", "n2", "n3", "n4"], material: "steel" }
        ],
        loads: [
          { node: "n2", fx: 105000.0, fy: 0.0 },
          { node: "n3", fx: 105000.0, fy: 0.0 }
        ],
        supports: [
          { node: "n1", ux: 0.0, uy: 0.0 },
          { node: "n4", ux: 0.0, uy: -0.00003 }
        ]
      }
    },
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    tolerances: {
      relativeResidual: 1.0e-10,
      absoluteResidual: 1.0e-7,
      forceBalanceRelative: 1.0e-10
    },
    resourceLimits: { maxDof: 100 },
    solverPreferences: { algorithm: "sparse-direct" }
  };
  const envelope = JSON.parse(wasm.solve_q4_plane_stress_contract(JSON.stringify(request)));
  if (envelope.status !== "completed") {
    throw new Error("Q4 contract solve failed: " + JSON.stringify(envelope.diagnostics));
  }
  parentPort.postMessage({
    ok: true,
    values: Array.from(values),
    contract: {
      status: envelope.status,
      requestId: envelope.requestId,
      displacements: envelope.results.displacements,
      stressCount: envelope.results.stresses.length,
      gaussPointCount: envelope.results.elementResults[0].integrationPoints.length,
      converged: envelope.results.solverDiagnostics.converged
    }
  });
  parentPort.close();
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: error && error.stack ? error.stack : String(error)
  });
  parentPort.close();
}

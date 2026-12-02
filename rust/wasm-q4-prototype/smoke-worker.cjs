const { parentPort } = require("node:worker_threads");
const wasm = require("./pkg/civil_rust_wasm_q4_prototype.js");

function displacementsChanged(candidate, baseline) {
  const reference = new Map((baseline.results && baseline.results.displacements || [])
    .map(value => [value.entityId, value]));
  return (candidate.results && candidate.results.displacements || []).some(value => {
    const original = reference.get(value.entityId);
    return !original || Math.abs(value.ux - original.ux) > 1e-14
      || Math.abs(value.uy - original.uy) > 1e-14;
  });
}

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
  const envelope = JSON.parse(wasm.solve_q4_contract(JSON.stringify(request)));
  if (envelope.status !== "completed") {
    throw new Error("Q4 plane-stress contract solve failed: " + JSON.stringify(envelope.diagnostics));
  }
  const edgeTractionRequest = JSON.parse(JSON.stringify(request));
  edgeTractionRequest.requestId = "node-worker-q4-edge-traction-smoke";
  edgeTractionRequest.model.modelId = "node-worker-q4-edge-traction";
  edgeTractionRequest.model.model.edgeTractions = [{
    id: "top-traction", element: "e1", edge: 2, tx: 100.0, ty: -50.0
  }];
  const edgeTractionEnvelope = JSON.parse(wasm.solve_q4_contract(JSON.stringify(edgeTractionRequest)));
  if (edgeTractionEnvelope.status !== "completed") {
    throw new Error("Q4 edge-traction JSON contract solve failed: " + JSON.stringify(edgeTractionEnvelope.diagnostics));
  }

  const bodyForceRequest = JSON.parse(JSON.stringify(request));
  bodyForceRequest.requestId = "node-worker-q4-body-force-smoke";
  bodyForceRequest.model.modelId = "node-worker-q4-body-force";
  bodyForceRequest.model.model.bodyForces = [{
    id: "gravity", element: "e1", bx: 2.0, by: -3.0
  }];
  const bodyForceEnvelope = JSON.parse(wasm.solve_q4_contract(JSON.stringify(bodyForceRequest)));
  if (bodyForceEnvelope.status !== "completed") {
    throw new Error("Q4 body-force JSON contract solve failed: " + JSON.stringify(bodyForceEnvelope.diagnostics));
  }

  const planeStrainRequest = JSON.parse(JSON.stringify(request));
  planeStrainRequest.requestId = "node-worker-q4-plane-strain-smoke";
  planeStrainRequest.model.modelId = "node-worker-single-q4-plane-strain";
  planeStrainRequest.model.analysis.formulation = "plane-strain";
  planeStrainRequest.model.analysis.elementFormulation = "bbar";
  const planeStrainEnvelope = JSON.parse(wasm.solve_q4_contract(JSON.stringify(planeStrainRequest)));
  if (planeStrainEnvelope.status !== "completed") {
    throw new Error("Q4 plane-strain contract solve failed: " + JSON.stringify(planeStrainEnvelope.diagnostics));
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
    },
    planeStrain: {
      status: planeStrainEnvelope.status,
      elementFormulation: planeStrainEnvelope.results.elementFormulation,
      stressZz: planeStrainEnvelope.results.stresses[0].components.zz,
      strainZz: planeStrainEnvelope.results.strains[0].components.zz
    },
    loadActions: {
      edgeTractionChanged: displacementsChanged(edgeTractionEnvelope, envelope),
      bodyForceChanged: displacementsChanged(bodyForceEnvelope, envelope)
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

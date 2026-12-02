import type { SolverRequest } from "./solver-contract";
import { solveQ4WithRustWasm } from "./rust-q4-wasm";

const output = document.querySelector<HTMLPreElement>("#result");
if (!output) throw new Error("Browser smoke page is missing its result element.");

const request: SolverRequest = {
  requestId: "browser-worker-q4-smoke",
  model: {
    contractVersion: 1,
    modelId: "browser-worker-single-q4",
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

void solveQ4WithRustWasm(request, { timeoutMs: 20_000 })
  .then(envelope => {
    const results = envelope.results;
    const displacements = results?.displacements;
    const stresses = results?.stresses;
    if (envelope.status !== "completed" || !results?.solverDiagnostics?.converged
      || envelope.requestId !== request.requestId
      || !displacements || displacements.length !== 4
      || !stresses || stresses.length !== 4) {
      throw new Error("Browser Worker returned an incomplete or non-converged Q4 result: "
        + JSON.stringify(envelope));
    }
    const topRight = displacements.find(value => value.entityId === "n3");
    if (!topRight || Math.abs(topRight.ux - 1.0e-4) > 1.0e-12
      || Math.abs(topRight.uy + 3.0e-5) > 1.0e-12) {
      throw new Error("Browser Worker Q4 displacements differ from the affine reference field.");
    }
    output.textContent = JSON.stringify(envelope);
    document.body.dataset.status = "passed";
  })
  .catch(error => {
    output.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
    document.body.dataset.status = "failed";
  });

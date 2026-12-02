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

function assertCompleted(
  envelope: Awaited<ReturnType<typeof solveQ4WithRustWasm>>,
  requestId: string
): void {
  const results = envelope.results;
  if (envelope.status !== "completed" || !results?.solverDiagnostics?.converged
    || envelope.requestId !== requestId
    || results.displacements?.length !== 4
    || results.stresses?.length !== 4
    || results.elementResults?.[0]?.integrationPoints?.length !== 4) {
    throw new Error("Browser Worker returned an incomplete or non-converged Q4 result: "
      + JSON.stringify(envelope));
  }
}

void (async () => {
  const planeStress = await solveQ4WithRustWasm(request, { timeoutMs: 20_000 });
  assertCompleted(planeStress, request.requestId);
  const topRight = planeStress.results?.displacements?.find(value => value.entityId === "n3");
  if (!topRight || Math.abs(topRight.ux - 1.0e-4) > 1.0e-12
    || Math.abs(topRight.uy + 3.0e-5) > 1.0e-12) {
    throw new Error("Browser Worker Q4 displacements differ from the plane-stress affine reference.");
  }

  const planeStrainRequest: SolverRequest = structuredClone(request);
  if (planeStrainRequest.model.analysis.elementFamily !== "q4-2d") {
    throw new Error("The browser smoke request unexpectedly lost its Q4 analysis type.");
  }
  planeStrainRequest.requestId = "browser-worker-q4-plane-strain-smoke";
  planeStrainRequest.model.modelId = "browser-worker-single-q4-plane-strain";
  planeStrainRequest.model.analysis.formulation = "plane-strain";
  planeStrainRequest.model.analysis.elementFormulation = "bbar";
  const planeStrain = await solveQ4WithRustWasm(planeStrainRequest, { timeoutMs: 20_000 });
  assertCompleted(planeStrain, planeStrainRequest.requestId);
  const stressZz = planeStrain.results?.stresses?.[0]?.components.zz;
  const strainZz = planeStrain.results?.strains?.[0]?.components.zz;
  if (typeof stressZz !== "number" || !Number.isFinite(stressZz) || Math.abs(stressZz) < 1e-8
    || strainZz !== 0) {
    throw new Error("Browser Worker plane-strain B-bar did not return sigma_zz != 0 and epsilon_zz = 0.");
  }

  output.textContent = JSON.stringify({ planeStress, planeStrain });
  document.body.dataset.status = "passed";
})().catch(error => {
  output.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  document.body.dataset.status = "failed";
});

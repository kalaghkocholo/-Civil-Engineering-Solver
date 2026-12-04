import type { PlaneStressQ4Model } from "../domain/model";
import type { SolverRequest, SolverResultEnvelope } from "./solver-contract";
import { solveQ4_2D } from "./plane-stress-q4";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";
import { disposeRustQ4WasmWorker, solveQ4WithRustWasm } from "./rust-q4-wasm";

function q4Model(request: SolverRequest): PlaneStressQ4Model {
  if (request.model.analysis.elementFamily !== "q4-2d") {
    throw new Error("The browser smoke request unexpectedly lost its Q4 analysis type.");
  }
  return request.model.model as PlaneStressQ4Model;
}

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
  const wasmMemoryBytes = results?.solverDiagnostics?.peakWasmLinearMemoryBytes;
  if (envelope.status !== "completed" || !results?.solverDiagnostics?.converged
    || !Number.isSafeInteger(wasmMemoryBytes) || (wasmMemoryBytes as number) < 64 * 1024
    || (wasmMemoryBytes as number) > 512 * 1024 * 1024
    || (wasmMemoryBytes as number) % (64 * 1024) !== 0
    || envelope.requestId !== requestId
    || results.displacements?.length !== 4
    || results.stresses?.length !== 4
    || results.elementResults?.[0]?.integrationPoints?.length !== 4) {
    throw new Error("Browser Worker returned an incomplete or non-converged Q4 result: "
      + JSON.stringify(envelope));
  }
}

function assertDisplacementsChanged(
  candidate: Awaited<ReturnType<typeof solveQ4WithRustWasm>>,
  baseline: Awaited<ReturnType<typeof solveQ4WithRustWasm>>,
  actionName: string
): void {
  const reference = new Map((baseline.results?.displacements ?? []).map(value => [value.entityId, value]));
  const values = candidate.results?.displacements ?? [];
  const changed = values.some(value => {
    const original = reference.get(value.entityId);
    return !original || Math.abs(value.ux - original.ux) > 1e-14
      || Math.abs(value.uy - original.uy) > 1e-14;
  });
  if (!changed) {
    throw new Error(`Rust Q4 WASM ignored the ${actionName} supplied through the TypeScript contract.`);
  }
}

function assertCrossEngineParity(
  rustEnvelope: SolverResultEnvelope,
  request: SolverRequest,
  caseName: string,
  sparseTypescriptResult?: ReturnType<typeof solveQ4_2DSparse>
): Record<string, number | string> {
  const rust = rustEnvelope.results;
  if (rustEnvelope.status !== "completed" || !rust) {
    throw new Error(`Cross-engine ${caseName} comparison requires a completed Rust result.`);
  }
  const model = q4Model(request);
  const typescript = sparseTypescriptResult ?? solveQ4_2D(model, "plane-stress");
  const normalizedDifferences: number[] = [];
  const compare = (
    rustValue: number,
    typescriptValue: number,
    quantity: string,
    absoluteTolerance = 1e-10,
    relativeTolerance = 1e-8
  ) => {
    if (!Number.isFinite(rustValue) || !Number.isFinite(typescriptValue)) {
      throw new Error(`Cross-engine ${caseName} ${quantity} contains a non-finite value.`);
    }
    const difference = Math.abs(rustValue - typescriptValue);
    const scale = Math.max(Math.abs(rustValue), Math.abs(typescriptValue));
    const tolerance = Math.max(absoluteTolerance, relativeTolerance * scale);
    normalizedDifferences.push(difference / tolerance);
    if (difference > tolerance) {
      throw new Error(`Cross-engine ${caseName} mismatch for ${quantity}: Rust=${rustValue}, TypeScript=${typescriptValue}, difference=${difference}, tolerance=${tolerance}.`);
    }
  };

  const rustDisplacements = new Map((rust.displacements ?? []).map(value => [value.entityId, value]));
  for (const node of model.nodes) {
    const rustValue = rustDisplacements.get(node.id);
    const tsValue = typescript.displacement[node.id];
    if (!rustValue || !tsValue) throw new Error(`Cross-engine ${caseName} is missing displacement for node ${node.id}.`);
    compare(rustValue.ux, tsValue.ux, `node ${node.id} ux (m)`, 1e-12);
    compare(rustValue.uy, tsValue.uy, `node ${node.id} uy (m)`, 1e-12);
  }

  const rustReactions = new Map((rust.reactions ?? []).map(value => [value.entityId, value]));
  for (const support of model.supports) {
    const rustValue = rustReactions.get(support.node) ?? { rx: 0, ry: 0 };
    const tsValue = typescript.reactions[support.node];
    if (!tsValue) throw new Error(`Cross-engine ${caseName} is missing TypeScript reaction for node ${support.node}.`);
    compare(rustValue.rx, tsValue.rx, `support ${support.node} rx (N)`, 1e-7);
    compare(rustValue.ry, tsValue.ry, `support ${support.node} ry (N)`, 1e-7);
  }

  const rustElements = new Map((rust.elementResults ?? []).map(value => [value.entityId, value]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  let typescriptStrainEnergyJ = 0;
  for (const element of model.elements) {
    const rustElement = rustElements.get(element.id);
    const tsElement = typescript.elements[element.id];
    const material = materialById.get(element.material);
    if (!rustElement || !tsElement || !material || !rustElement.integrationPoints) {
      throw new Error(`Cross-engine ${caseName} is missing element result data for ${element.id}.`);
    }
    compare(rustElement.measure as number, tsElement.area, `element ${element.id} area (m²)`, 1e-10);
    if (rustElement.integrationPoints.length !== 4 || tsElement.integrationPoints.length !== 4) {
      throw new Error(`Cross-engine ${caseName} requires exactly four Gauss points for ${element.id}.`);
    }
    for (const rustPoint of rustElement.integrationPoints) {
      const natural = rustPoint.naturalCoordinates;
      const tsPoint = tsElement.integrationPoints.find(point =>
        Math.abs(point.xi - (natural?.xi ?? Number.NaN)) <= 1e-10
        && Math.abs(point.eta - (natural?.eta ?? Number.NaN)) <= 1e-10);
      if (!tsPoint || !rustPoint.stress || !rustPoint.strain) {
        throw new Error(`Cross-engine ${caseName} could not match Gauss state for element ${element.id}.`);
      }
      if ((rustPoint.jacobianDeterminant as number) <= 0 || tsPoint.determinantJ <= 0) {
        throw new Error(`Cross-engine ${caseName} found a non-positive Q4 Jacobian in element ${element.id}.`);
      }
      compare(rustPoint.jacobianDeterminant as number, tsPoint.determinantJ,
        `element ${element.id} detJ (m²)`, 1e-12);
      compare(rustPoint.stress.xx, tsPoint.stress.sx, `element ${element.id} sigma_xx (Pa)`, 1e-5);
      compare(rustPoint.stress.yy, tsPoint.stress.sy, `element ${element.id} sigma_yy (Pa)`, 1e-5);
      compare(rustPoint.stress.zz ?? 0, tsPoint.stress.sz, `element ${element.id} sigma_zz (Pa)`, 1e-5);
      compare(rustPoint.stress.xy, tsPoint.stress.txy, `element ${element.id} tau_xy (Pa)`, 1e-5);
      compare(rustPoint.strain.xx, tsPoint.strain.ex, `element ${element.id} epsilon_xx`, 1e-12);
      compare(rustPoint.strain.yy, tsPoint.strain.ey, `element ${element.id} epsilon_yy`, 1e-12);
      compare(rustPoint.strain.xy, tsPoint.strain.gammaXY, `element ${element.id} gamma_xy`, 1e-12);
      compare(rustPoint.equivalentStress as number, tsPoint.vonMises,
        `element ${element.id} von Mises stress (Pa)`, 1e-5);
    }
    for (const point of tsElement.integrationPoints) {
      typescriptStrainEnergyJ += 0.5 * (
        point.stress.sx * point.strain.ex
        + point.stress.sy * point.strain.ey
        + point.stress.txy * point.strain.gammaXY
      ) * point.determinantJ * material.thickness;
    }
  }

  compare(rust.strainEnergyJ as number, typescriptStrainEnergyJ,
    "global strain energy (J)", 1e-10);
  const forceResidual = rust.equilibrium?.forceResidualComponentsN;
  if (!forceResidual) throw new Error(`Cross-engine ${caseName} has no Rust force-residual components.`);
  compare(forceResidual.x, typescript.forceBalance.x, "global force balance x (N)", 1e-7);
  compare(forceResidual.y, typescript.forceBalance.y, "global force balance y (N)", 1e-7);
  compare(rust.equilibrium?.forceResidualN as number, typescript.forceBalance.resultant,
    "global force residual norm (N)", 1e-7);
  compare(rust.equilibrium?.momentResidualNm as number, typescript.momentBalance.residual,
    "global moment balance (N·m)", 1e-9);
  return {
    case: caseName,
    comparedQuantities: normalizedDifferences.length,
    maximumNormalizedDifference: Math.max(...normalizedDifferences)
  };
}

type ResourceBenchmarkPhase = "start" | "end";

declare global {
  interface Window {
    reportQ4ResourceBenchmarkPhase?: (
      phase: ResourceBenchmarkPhase,
      divisions: number
    ) => Promise<void>;
  }
}

const RESOURCE_MAX_MEMORY_BYTES = 384 * 1024 * 1024;
const RESOURCE_MAX_WASM_MEMORY_BYTES = 512 * 1024 * 1024;
const RESOURCE_MAX_DOF = 5_000;
const RESOURCE_MAX_RUNTIME_MS = 60_000;
const RESOURCE_SAMPLE_COUNT = 7;

function makeStructuredResourceRequest(divisions: number, requestId: string): SolverRequest {
  const nodeId = (i: number, j: number) => "n-" + i + "-" + j;
  const nodes: PlaneStressQ4Model["nodes"] = [];
  const elements: PlaneStressQ4Model["elements"] = [];
  const loads: PlaneStressQ4Model["loads"] = [];
  const supports: PlaneStressQ4Model["supports"] = [];

  for (let j = 0; j <= divisions; j += 1) {
    for (let i = 0; i <= divisions; i += 1) {
      nodes.push({ id: nodeId(i, j), x: i / divisions, y: j / divisions });
    }
  }

  for (let j = 0; j < divisions; j += 1) {
    for (let i = 0; i < divisions; i += 1) {
      elements.push({
        id: "e-" + i + "-" + j,
        nodes: [
          nodeId(i, j),
          nodeId(i + 1, j),
          nodeId(i + 1, j + 1),
          nodeId(i, j + 1)
        ],
        material: "benchmark-steel"
      });
    }
  }

  for (let j = 0; j <= divisions; j += 1) {
    loads.push({ node: nodeId(divisions, j), fx: 1_000 / (divisions + 1), fy: 0 });
    supports.push({ node: nodeId(0, j), ux: 0, uy: j === 0 ? 0 : null });
  }

  const model: PlaneStressQ4Model = {
    nodes,
    materials: [{ id: "benchmark-steel", E: 210_000_000_000, nu: 0.3, thickness: 0.01 }],
    elements,
    loads,
    supports
  };

  return {
    requestId,
    model: {
      contractVersion: 1,
      modelId: "rust-q4-resource-" + divisions,
      units: "SI",
      analysis: {
        type: "linear-static",
        elementFamily: "q4-2d",
        formulation: "plane-stress",
        elementFormulation: "standard"
      },
      model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    tolerances: {
      relativeResidual: 1.0e-8,
      absoluteResidual: 1.0e-6,
      forceBalanceRelative: 1.0e-7
    },
    resourceLimits: {
      maxDof: RESOURCE_MAX_DOF,
      maxRuntimeMs: RESOURCE_MAX_RUNTIME_MS,
      maxMemoryBytes: RESOURCE_MAX_MEMORY_BYTES
    },
    solverPreferences: { algorithm: "sparse-direct" }
  };
}


/**
 * A deliberately warped 2x2 Q4 patch. All nine coordinates are non-affine,
 * while the four elements retain positive Jacobians throughout their domains.
 */
function makeDistortedMultiElementRequest(): SolverRequest {
  const request = makeStructuredResourceRequest(
    2,
    "browser-worker-q4-distorted-mesh-smoke"
  );
  request.model.modelId = "rust-q4-distorted-2x2";
  const coordinates: Record<string, { x: number; y: number }> = {
    "n-0-0": { x: 0.00, y: 0.00 },
    "n-1-0": { x: 0.48, y: -0.04 },
    "n-2-0": { x: 1.03, y: 0.02 },
    "n-0-1": { x: -0.03, y: 0.47 },
    "n-1-1": { x: 0.58, y: 0.56 },
    "n-2-1": { x: 1.08, y: 0.49 },
    "n-0-2": { x: 0.02, y: 1.02 },
    "n-1-2": { x: 0.52, y: 1.09 },
    "n-2-2": { x: 1.04, y: 1.03 }
  };
  for (const node of q4Model(request).nodes) {
    const coordinate = coordinates[node.id];
    if (!coordinate) throw new Error("Distorted Q4 mesh is missing coordinates for " + node.id + ".");
    node.x = coordinate.x;
    node.y = coordinate.y;
  }
  return request;
}

/**
 * A 2x2 patch with a mesh-aligned material interface. The left and right
 * columns use distinct elastic properties; distributed traction and body
 * forces are applied in the same request to exercise mixed-material assembly.
 */
function makeTwoMaterialInterfaceRequest(): SolverRequest {
  const request = makeStructuredResourceRequest(
    2,
    "browser-worker-q4-two-material-interface-smoke"
  );
  request.requestId = "browser-worker-q4-two-material-interface-smoke";
  request.model.modelId = "rust-q4-two-material-interface-2x2";
  const model = q4Model(request);
  model.materials = [
    { id: "left-material", E: 210_000_000_000, nu: 0.3, thickness: 0.01 },
    { id: "right-material", E: 70_000_000_000, nu: 0.25, thickness: 0.012 }
  ];
  for (const element of model.elements) {
    const indices = element.id.match(/^e-(\\d+)-(\\d+)$/);
    if (!indices) throw new Error("Unexpected element identifier in material-interface patch: " + element.id);
    element.material = Number(indices[1]) === 0 ? "left-material" : "right-material";
  }
  model.bodyForces = model.elements.map(element => ({
    id: "body-" + element.id,
    element: element.id,
    bx: 2,
    by: -3
  }));
  model.edgeTractions = [
    { id: "right-edge-lower-traction", element: "e-1-0", edge: 1, tx: 120, ty: -35 },
    { id: "right-edge-upper-traction", element: "e-1-1", edge: 1, tx: 120, ty: -35 }
  ];
  return request;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function nearestRankP95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

function pageJsHeapUsedBytes(): number | null {
  const memory = (performance as Performance & {
    memory?: { usedJSHeapSize?: number };
  }).memory;
  const value = memory?.usedJSHeapSize;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function assertResourceEnvelope(
  envelope: Awaited<ReturnType<typeof solveQ4WithRustWasm>>,
  divisions: number
): {
  runtimeMs: number;
  estimatedMemoryBytes: number;
  peakWasmLinearMemoryBytes: number;
  relativeResidual: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
} {
  const nodeCount = (divisions + 1) ** 2;
  const elementCount = divisions ** 2;
  const results = envelope.results;
  const diagnostics = results?.solverDiagnostics;
  const estimatedMemoryBytes = diagnostics?.estimatedMemoryBytes;
  const peakWasmLinearMemoryBytes = diagnostics?.peakWasmLinearMemoryBytes;
  const runtimeMs = diagnostics?.runtimeMs;
  const relativeResidual = diagnostics?.relativeResidual;
  const equilibrium = results?.equilibrium;
  const relativeForceImbalance = equilibrium?.relativeForceImbalance;
  const momentResidualNm = equilibrium?.momentResidualNm;
  const elementResults = results?.elementResults ?? [];
  const failures: string[] = [];

  if (envelope.status !== "completed") failures.push("status");
  if (diagnostics?.converged !== true) failures.push("converged");
  if (results?.displacements?.length !== nodeCount) failures.push("displacement-count");
  if (results?.stresses?.length !== elementCount * 4) failures.push("stress-count");
  if (results?.strains?.length !== elementCount * 4) failures.push("strain-count");
  if (elementResults.length !== elementCount) failures.push("element-result-count");
  if (elementResults.some(element => (element.integrationPoints?.length ?? 0) !== 4)) {
    failures.push("gauss-point-count");
  }
  if (!Number.isSafeInteger(estimatedMemoryBytes)
    || (estimatedMemoryBytes as number) > RESOURCE_MAX_MEMORY_BYTES) {
    failures.push("estimated-memory-budget");
  }
  if (!Number.isSafeInteger(peakWasmLinearMemoryBytes)
    || (peakWasmLinearMemoryBytes as number) < 64 * 1024
    || (peakWasmLinearMemoryBytes as number) > RESOURCE_MAX_WASM_MEMORY_BYTES
    || (peakWasmLinearMemoryBytes as number) % (64 * 1024) !== 0) {
    failures.push("wasm-linear-memory-ceiling-or-alignment");
  }
  if (typeof runtimeMs !== "number" || !Number.isFinite(runtimeMs) || runtimeMs < 0) {
    failures.push("runtime-ms");
  }
  if (typeof relativeResidual !== "number" || !Number.isFinite(relativeResidual)) {
    failures.push("relative-residual");
  }
  if (typeof relativeForceImbalance !== "number" || !Number.isFinite(relativeForceImbalance)) {
    failures.push("relative-force-imbalance");
  }
  if (typeof momentResidualNm !== "number" || !Number.isFinite(momentResidualNm)) {
    failures.push("moment-residual");
  }

  if (failures.length > 0) {
    throw new Error("Rust Q4 resource benchmark returned an invalid result for "
      + divisions + "x" + divisions + ": " + JSON.stringify({
        failures,
        status: envelope.status,
        diagnostics: {
          converged: diagnostics?.converged,
          runtimeMs,
          estimatedMemoryBytes,
          peakWasmLinearMemoryBytes,
          relativeResidual
        },
        equilibrium: { relativeForceImbalance, momentResidualNm },
        counts: {
          displacements: results?.displacements?.length ?? null,
          stresses: results?.stresses?.length ?? null,
          strains: results?.strains?.length ?? null,
          elementResults: elementResults.length,
          firstGaussPointCounts: elementResults.slice(0, 3).map(element => element.integrationPoints?.length ?? 0)
        }
      }));
  }

  return {
    runtimeMs: runtimeMs as number,
    estimatedMemoryBytes: estimatedMemoryBytes as number,
    peakWasmLinearMemoryBytes: peakWasmLinearMemoryBytes as number,
    relativeResidual: relativeResidual as number,
    relativeForceImbalance: relativeForceImbalance as number,
    momentResidualNm: momentResidualNm as number
  };
}

function runSparseTypescriptResourceComparison(
  rustEnvelope: SolverResultEnvelope,
  request: SolverRequest,
  divisions: number,
  rustRuntimeSamplesMs: number[],
  rustWallClockSamplesMs: number[]
) {
  const model = q4Model(request);
  const solve = () => solveQ4_2DSparse(model, "plane-stress", {
    linearSolver: "sparse-direct",
    ordering: "rcm"
  });
  let result = solve(); // warm-up
  if (result.solver.method !== "sparse-direct-cholesky"
    || result.solver.relativeResidual > 1e-8) {
    throw new Error("TypeScript resource comparison warm-up did not converge with sparse Cholesky.");
  }
  const timingSamplesMs: number[] = [];
  for (let sample = 0; sample < RESOURCE_SAMPLE_COUNT; sample += 1) {
    const startedAt = performance.now();
    result = solve();
    timingSamplesMs.push(performance.now() - startedAt);
  }
  if (result.solver.method !== "sparse-direct-cholesky"
    || result.solver.relativeResidual > 1e-8
    || result.maxDisplacement <= 0) {
    throw new Error("TypeScript resource comparison did not produce a converged sparse-direct result.");
  }
  const parity = assertCrossEngineParity(
    rustEnvelope,
    request,
    "resource-scaling " + divisions + "x" + divisions + " sparse-direct",
    result
  );
  return {
    divisions,
    sameModelAndLoads: true,
    rustBackend: "faer sparse LLT",
    typescriptBackend: "TypeScript sparse Cholesky with RCM ordering",
    sampleCount: RESOURCE_SAMPLE_COUNT,
    rustSolverRuntimeMsMedian: median(rustRuntimeSamplesMs),
    rustSolverRuntimeMsP95NearestRank: nearestRankP95(rustRuntimeSamplesMs),
    rustWorkerRoundTripMsMedian: median(rustWallClockSamplesMs),
    rustWorkerRoundTripMsP95NearestRank: nearestRankP95(rustWallClockSamplesMs),
    typescriptSolveMsMedian: median(timingSamplesMs),
    typescriptSolveMsP95NearestRank: nearestRankP95(timingSamplesMs),
    typescriptRelativeResidual: result.solver.relativeResidual,
    typescriptIterations: result.solver.iterations,
    parityComparedQuantities: parity.comparedQuantities,
    maximumNormalizedParityDifference: parity.maximumNormalizedDifference,
    timingScopeNote: "Rust solver runtime excludes Worker round-trip; TypeScript timing covers synchronous assembly, factorization, solve and result recovery. Compare both Rust runtime and round-trip separately; do not infer a single speedup ratio."
  };
}

async function runResourceBenchmark() {
  const meshDivisions = [8, 16, 24, 48];
  const measurements = [];

  for (const divisions of meshDivisions) {
    disposeRustQ4WasmWorker();
    if (window.reportQ4ResourceBenchmarkPhase) {
      await window.reportQ4ResourceBenchmarkPhase("start", divisions);
    }

    let heapPeak = pageJsHeapUsedBytes();
    const heapSampler = window.setInterval(() => {
      const current = pageJsHeapUsedBytes();
      if (current !== null) heapPeak = heapPeak === null ? current : Math.max(heapPeak, current);
    }, 20);

    try {
      const warmupRequest = makeStructuredResourceRequest(divisions, "resource-" + divisions + "-warmup");
      const warmupStart = performance.now();
      const warmupEnvelope = await solveQ4WithRustWasm(warmupRequest, { timeoutMs: RESOURCE_MAX_RUNTIME_MS });
      const warmupWallClockMs = performance.now() - warmupStart;
      const warmup = assertResourceEnvelope(warmupEnvelope, divisions);

      const runtimeSamples: number[] = [];
      const wallClockSamples: number[] = [];
      const wasmMemorySamples: number[] = [];
      const estimatedMemorySamples: number[] = [];
      const residualSamples: number[] = [];
      const forceBalanceSamples: number[] = [];
      const momentResidualSamples: number[] = [];
      let lastRustEnvelope: SolverResultEnvelope | null = null;

      for (let sample = 0; sample < RESOURCE_SAMPLE_COUNT; sample += 1) {
        const sampleRequest = makeStructuredResourceRequest(
          divisions,
          "resource-" + divisions + "-sample-" + (sample + 1)
        );
        const startedAt = performance.now();
        const envelope = await solveQ4WithRustWasm(sampleRequest, {
          timeoutMs: RESOURCE_MAX_RUNTIME_MS
        });
        const wallClockMs = performance.now() - startedAt;
        const metrics = assertResourceEnvelope(envelope, divisions);
        lastRustEnvelope = envelope;

        runtimeSamples.push(metrics.runtimeMs);
        wallClockSamples.push(wallClockMs);
        wasmMemorySamples.push(metrics.peakWasmLinearMemoryBytes);
        estimatedMemorySamples.push(metrics.estimatedMemoryBytes);
        residualSamples.push(metrics.relativeResidual);
        forceBalanceSamples.push(metrics.relativeForceImbalance);
        momentResidualSamples.push(metrics.momentResidualNm);
      }

      let engineComparison = null;
      if (divisions <= 24) {
        if (!lastRustEnvelope) throw new Error("Rust resource benchmark did not retain a result for cross-engine comparison.");
        const comparisonRequest = makeStructuredResourceRequest(
          divisions,
          "resource-" + divisions + "-cross-engine-comparison"
        );
        engineComparison = runSparseTypescriptResourceComparison(
          lastRustEnvelope,
          comparisonRequest,
          divisions,
          runtimeSamples,
          wallClockSamples
        );
      }

      measurements.push({
        divisions,
        engineComparison,
        nodeCount: (divisions + 1) ** 2,
        elementCount: divisions ** 2,
        dofCount: 2 * (divisions + 1) ** 2,
        warmupRuntimeMs: warmup.runtimeMs,
        warmupWallClockMs,
        sampleCount: RESOURCE_SAMPLE_COUNT,
        runtimeMsMedian: median(runtimeSamples),
        runtimeMsP95NearestRank: nearestRankP95(runtimeSamples),
        wallClockMsMedian: median(wallClockSamples),
        wallClockMsP95NearestRank: nearestRankP95(wallClockSamples),
        estimatedMemoryBytes: Math.max(...estimatedMemorySamples),
        maxMemoryBudgetBytes: RESOURCE_MAX_MEMORY_BYTES,
        peakWasmLinearMemoryBytes: Math.max(...wasmMemorySamples),
        maxWasmLinearMemoryBytes: RESOURCE_MAX_WASM_MEMORY_BYTES,
        pageJsHeapUsedBytesPeakObserved: heapPeak,
        pageJsHeapUsedBytesAfterLastSample: pageJsHeapUsedBytes(),
        relativeResidualMax: Math.max(...residualSamples),
        relativeForceImbalanceMax: Math.max(...forceBalanceSamples),
        momentResidualNmAbsMax: Math.max(...momentResidualSamples.map(value => Math.abs(value)))
      });
    } finally {
      window.clearInterval(heapSampler);
      if (window.reportQ4ResourceBenchmarkPhase) {
        await window.reportQ4ResourceBenchmarkPhase("end", divisions);
      }
      disposeRustQ4WasmWorker();
    }
  }

  return {
    study: "Rust faer sparse-LLT and TypeScript sparse-Cholesky matched-model browser benchmark",
    formulation: "plane-stress standard Q4",
    meshDivisions,
    crossEngineComparisonMeshes: [8, 16, 24],
    warmupPerMesh: 1,
    measuredSamplesPerMesh: RESOURCE_SAMPLE_COUNT,
    limits: {
      maxDof: RESOURCE_MAX_DOF,
      maxRuntimeMs: RESOURCE_MAX_RUNTIME_MS,
      maxMemoryBytes: RESOURCE_MAX_MEMORY_BYTES,
      maxWasmLinearMemoryBytes: RESOURCE_MAX_WASM_MEMORY_BYTES
    },
    pageHeapMeasurement: "Chromium performance.memory when exposed; main-page isolate only, not Worker heap",
    measurements
  };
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

  const edgeTractionRequest: SolverRequest = structuredClone(request);
  edgeTractionRequest.requestId = "browser-worker-q4-edge-traction-smoke";
  edgeTractionRequest.model.modelId = "browser-worker-q4-edge-traction";
  q4Model(edgeTractionRequest).edgeTractions = [{
    id: "top-traction",
    element: "e1",
    edge: 2,
    tx: 100,
    ty: -50
  }];
  const edgeTraction = await solveQ4WithRustWasm(edgeTractionRequest, { timeoutMs: 20_000 });
  assertCompleted(edgeTraction, edgeTractionRequest.requestId);
  assertDisplacementsChanged(edgeTraction, planeStress, "edgeTractions");

  const bodyForceRequest: SolverRequest = structuredClone(request);
  bodyForceRequest.requestId = "browser-worker-q4-body-force-smoke";
  bodyForceRequest.model.modelId = "browser-worker-q4-body-force";
  q4Model(bodyForceRequest).bodyForces = [{
    id: "gravity",
    element: "e1",
    bx: 2,
    by: -3
  }];
  const bodyForce = await solveQ4WithRustWasm(bodyForceRequest, { timeoutMs: 20_000 });
  assertCompleted(bodyForce, bodyForceRequest.requestId);
  assertDisplacementsChanged(bodyForce, planeStress, "bodyForces");

  // Verify simultaneous distributed edge traction and body-force assembly
  // through one contract request and the same browser Worker instance.
  const combinedLoadsRequest: SolverRequest = structuredClone(request);
  combinedLoadsRequest.requestId = "browser-worker-q4-combined-loads-smoke";
  combinedLoadsRequest.model.modelId = "browser-worker-q4-combined-loads";
  q4Model(combinedLoadsRequest).edgeTractions = [{
    id: "top-traction",
    element: "e1",
    edge: 2,
    tx: 100,
    ty: -50
  }];
  q4Model(combinedLoadsRequest).bodyForces = [{
    id: "gravity",
    element: "e1",
    bx: 2,
    by: -3
  }];
  const combinedLoads = await solveQ4WithRustWasm(combinedLoadsRequest, { timeoutMs: 20_000 });
  assertCompleted(combinedLoads, combinedLoadsRequest.requestId);
  assertDisplacementsChanged(combinedLoads, planeStress, "combined edgeTractions and bodyForces");

  const multiElementRequest = makeStructuredResourceRequest(
    2,
    "browser-worker-q4-multi-element-smoke"
  );
  const multiElement = await solveQ4WithRustWasm(multiElementRequest, { timeoutMs: 20_000 });
  const multiElementResults = multiElement.results;
  if (multiElement.status !== "completed" || !multiElementResults?.solverDiagnostics.converged
    || multiElementResults.displacements?.length !== 9
    || multiElementResults.stresses?.length !== 16
    || multiElementResults.strains?.length !== 16
    || multiElementResults.elementResults?.length !== 4
    || multiElementResults.elementResults.some(element => element.integrationPoints?.length !== 4)) {
    throw new Error("Browser Worker 2x2 multi-element Q4 solve returned incomplete or unconverged results.");
  }

  const distortedMeshRequest = makeDistortedMultiElementRequest();
  const distortedMesh = await solveQ4WithRustWasm(distortedMeshRequest, { timeoutMs: 20_000 });
  const distortedResults = distortedMesh.results;
  if (distortedMesh.status !== "completed" || !distortedResults?.solverDiagnostics.converged
    || distortedResults.displacements?.length !== 9
    || distortedResults.stresses?.length !== 16
    || distortedResults.strains?.length !== 16
    || distortedResults.elementResults?.length !== 4
    || distortedResults.elementResults.some(element => element.integrationPoints?.length !== 4)) {
    throw new Error("Browser Worker distorted 2x2 Q4 solve returned incomplete or unconverged results.");
  }

  const twoMaterialInterfaceRequest = makeTwoMaterialInterfaceRequest();
  const twoMaterialInterface = await solveQ4WithRustWasm(
    twoMaterialInterfaceRequest,
    { timeoutMs: 20_000 }
  );
  const twoMaterialResults = twoMaterialInterface.results;
  if (twoMaterialInterface.status !== "completed" || !twoMaterialResults?.solverDiagnostics.converged
    || twoMaterialResults.displacements?.length !== 9
    || twoMaterialResults.stresses?.length !== 16
    || twoMaterialResults.strains?.length !== 16
    || twoMaterialResults.elementResults?.length !== 4
    || twoMaterialResults.elementResults.some(element => element.integrationPoints?.length !== 4)) {
    throw new Error("Browser Worker two-material Q4 interface solve returned incomplete or unconverged results.");
  }

  const crossEngineParity = [
    assertCrossEngineParity(planeStress, request, "single-element nodal-load baseline"),
    assertCrossEngineParity(edgeTraction, edgeTractionRequest, "single-element edge traction"),
    assertCrossEngineParity(bodyForce, bodyForceRequest, "single-element body force"),
    assertCrossEngineParity(combinedLoads, combinedLoadsRequest, "single-element combined edge traction and body force"),
    assertCrossEngineParity(multiElement, multiElementRequest, "2x2 multi-element mesh"),
    assertCrossEngineParity(distortedMesh, distortedMeshRequest, "distorted 2x2 multi-element mesh"),
    assertCrossEngineParity(twoMaterialInterface, twoMaterialInterfaceRequest,
      "2x2 mesh-aligned two-material interface with edge traction and body force")
  ];

  const skipResourceBenchmark =
    new URLSearchParams(window.location.search).get("skipResourceBenchmark") === "1";
  const resourceBenchmark = skipResourceBenchmark ? null : await runResourceBenchmark();
  output.textContent = JSON.stringify({
    planeStress, planeStrain, edgeTraction, bodyForce, combinedLoads, multiElement, distortedMesh,
    twoMaterialInterface, crossEngineParity, resourceBenchmark
  });
  document.body.dataset.status = "passed";
})().catch(error => {
  output.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  document.body.dataset.status = "failed";
});

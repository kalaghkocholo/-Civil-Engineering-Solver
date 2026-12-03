import {
  validateSolverRequest,
  type SolverRequest,
  type SolverResultEnvelope
} from "./solver-contract";

type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

type PendingRequest = {
  resolve: (result: SolverResultEnvelope) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
  requestId: string;
  modelId: string;
  expectedElementFormulation: "standard" | "bbar";
  request: SolverRequest;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const MAX_RUST_Q4_WORKING_SET_BYTES = 384 * 1024 * 1024;
const MAX_RUST_Q4_WASM_MEMORY_BYTES = 512 * 1024 * 1024;
const WASM_MEMORY_PAGE_BYTES = 64 * 1024;

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function estimateQ4WorkingSetBytes(nodeCount: number, elementCount: number, useSparseLu: boolean): number {
  const dofCount = nodeCount * 2;
  const factorEntries = useSparseLu
    ? dofCount * dofCount
    : dofCount * (dofCount + 1) / 2;
  const estimate = 1_048_576
    + factorEntries * 32
    + elementCount * 64 * 64
    + dofCount * 256
    + nodeCount * 512
    + elementCount * 1_024;
  if (!Number.isSafeInteger(estimate) || estimate < 1) {
    throw new Error("Rust Q4 WASM request is too large for safe memory-estimate verification.");
  }
  return estimate;
}

function requireFiniteFields(value: Record<string, unknown>, fields: readonly string[], label: string, minimum = -Infinity): void {
  for (const field of fields) {
    const fieldValue = value[field];
    if (!finiteNumber(fieldValue) || fieldValue < minimum) throw new Error(`Rust Q4 WASM returned an invalid ${label}.`);
  }
}

function nearlyEqual(a: number, b: number, relativeTolerance = 1e-8, absoluteTolerance = 1e-12): boolean {
  return Math.abs(a - b) <= Math.max(absoluteTolerance, relativeTolerance * Math.max(Math.abs(a), Math.abs(b)));
}

function componentSignature(value: Record<string, unknown>): string {
  return [value.xx, value.yy, value.zz, value.xy]
    .map(component => finiteNumber(component) ? component.toPrecision(12) : "invalid")
    .join("|");
}

function requireExactEntityIds(value: unknown, expectedIds: Set<string>, label: string): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length !== expectedIds.size) throw new Error(`Rust Q4 WASM returned an incomplete ${label} array.`);
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.entityId !== "string" || !expectedIds.has(entry.entityId) || seen.has(entry.entityId)) {
      throw new Error(`Rust Q4 WASM returned an invalid or duplicate entity in ${label}.`);
    }
    seen.add(entry.entityId);
  }
  return value;
}

function requireGaussValueArray(value: unknown, elementIds: Set<string>, label: string, fields: readonly string[], includePosition: boolean): void {
  if (!Array.isArray(value) || value.length !== elementIds.size * 4) throw new Error(`Rust Q4 WASM returned an incomplete ${label} Gauss-point array.`);
  const counts = new Map<string, number>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.entityId !== "string" || !elementIds.has(entry.entityId)
      || entry.location !== "gauss-point" || !isRecord(entry.components)) {
      throw new Error(`Rust Q4 WASM returned an invalid ${label} Gauss-point record.`);
    }
    requireFiniteFields(entry.components, fields, label);
    if (includePosition) {
      if (!isRecord(entry.position)) throw new Error(`Rust Q4 WASM returned an invalid ${label} position.`);
      requireFiniteFields(entry.position, ["x", "y"], label);
    }
    counts.set(entry.entityId, (counts.get(entry.entityId) ?? 0) + 1);
  }
  if ([...counts.values()].some(count => count !== 4) || counts.size !== elementIds.size) {
    throw new Error(`Rust Q4 WASM returned an invalid number of ${label} points per element.`);
  }
}

function validateQ4ResultData(result: Record<string, unknown>, expected: {
  request: SolverRequest;
  expectedElementFormulation: "standard" | "bbar";
}): void {
  const status = result.status;
  const diagnostics = result.diagnostics as unknown[];
  const hasError = diagnostics.some(item => isRecord(item) && item.severity === "error");
  if (status === "resource-limit" || status === "cancelled" || (status === "failed" && result.results === undefined)) {
    const requiresErrorDiagnostic = status === "resource-limit" || status === "failed";
    if (result.results !== undefined || diagnostics.length === 0 || (requiresErrorDiagnostic && !hasError)) {
      throw new Error("Rust Q4 WASM returned an invalid non-solution status envelope.");
    }
    return;
  }
  if (!isRecord(result.results)) throw new Error("Rust Q4 WASM returned a solve status without result data.");
  const results = result.results;
  if (results.elementFormulation !== expected.expectedElementFormulation) {
    throw new Error("Rust Q4 WASM worker reported an element formulation that does not match the request.");
  }
  const solverDiagnostics = results.solverDiagnostics;
  const solverMethodIsValid = isRecord(solverDiagnostics) && (
    (solverDiagnostics.method === "faer-sparse-llt"
      && solverDiagnostics.matrixClass === "spd"
      && solverDiagnostics.matrixClassBasis === "factorization-observed")
    || (solverDiagnostics.method === "faer-sparse-lu"
      && solverDiagnostics.matrixClass === "unknown"
      && solverDiagnostics.matrixClassBasis === "unknown")
  );
  if (!isRecord(solverDiagnostics)
    || !solverMethodIsValid
    || (expected.request.solverPreferences?.algorithm === "sparse-direct-lu"
      ? solverDiagnostics.method !== "faer-sparse-lu"
      : solverDiagnostics.method !== "faer-sparse-llt")
    || solverDiagnostics.converged !== (status === "completed")
    || !finiteNumber(solverDiagnostics.relativeResidual) || solverDiagnostics.relativeResidual < 0
    || !finiteNumber(solverDiagnostics.absoluteResidual) || solverDiagnostics.absoluteResidual < 0
    || !finiteNumber(solverDiagnostics.runtimeMs) || solverDiagnostics.runtimeMs < 0
    || !Number.isSafeInteger(solverDiagnostics.estimatedMemoryBytes)
    || (solverDiagnostics.estimatedMemoryBytes as number) < 1
    || solverDiagnostics.memoryEstimateMethod !== "conservative-q4-preflight-estimate-v2"
    || !Number.isSafeInteger(solverDiagnostics.estimatedFactorNonzeros)
    || (solverDiagnostics.estimatedFactorNonzeros as number) < 1
    || !Number.isSafeInteger(solverDiagnostics.inputMatrixNonzeros)
    || (solverDiagnostics.inputMatrixNonzeros as number) < 1
    || (solverDiagnostics.estimatedFactorNonzeros as number) < (solverDiagnostics.inputMatrixNonzeros as number)
    || !finiteNumber(solverDiagnostics.estimatedFillRatio)
    || solverDiagnostics.estimatedFillRatio < 1
    || solverDiagnostics.fillEstimateMethod !== "min-degree-symmetric-graph-simulation-v1"
    || !(solverDiagnostics.conditionEstimate1 === null
      || (finiteNumber(solverDiagnostics.conditionEstimate1) && solverDiagnostics.conditionEstimate1 >= 1))
    || solverDiagnostics.conditionEstimateMethod !== "hager-higham-1-norm-iterative-v1") {
    throw new Error("Rust Q4 WASM worker returned invalid sparse-solver diagnostics.");
  }
  if ((status === "completed" && hasError) || (status === "failed" && !hasError)) {
    throw new Error("Rust Q4 WASM result status conflicts with its diagnostic severities.");
  }

  type Q4ModelShape = {
    nodes: Array<{ id: string; x: number; y: number }>;
    elements: Array<{ id: string; nodes: [string, string, string, string] }>;
    supports: Array<{ node: string; ux: number | null; uy: number | null }>;
  };
  const model = expected.request.model.model as unknown as Q4ModelShape;
  const expectedMemoryBytes = estimateQ4WorkingSetBytes(
    model.nodes.length,
    model.elements.length,
    expected.request.solverPreferences?.algorithm === "sparse-direct-lu"
  );
  if (expectedMemoryBytes > MAX_RUST_Q4_WORKING_SET_BYTES) {
    throw new Error("Rust Q4 WASM completed a solve above the compiled engine working-set ceiling.");
  }
  const peakWasmLinearMemoryBytes = solverDiagnostics.peakWasmLinearMemoryBytes;
  if (!Number.isSafeInteger(peakWasmLinearMemoryBytes)
    || (peakWasmLinearMemoryBytes as number) < WASM_MEMORY_PAGE_BYTES
    || (peakWasmLinearMemoryBytes as number) % WASM_MEMORY_PAGE_BYTES !== 0) {
    throw new Error("Rust Q4 WASM response has a missing or invalid linear-memory high-water diagnostic.");
  }
  if ((peakWasmLinearMemoryBytes as number) > MAX_RUST_Q4_WASM_MEMORY_BYTES) {
    throw new Error("Rust Q4 WASM linear-memory report exceeds the compiled 512 MiB ceiling.");
  }
  if (solverDiagnostics.estimatedMemoryBytes !== expectedMemoryBytes) {
    throw new Error("Rust Q4 WASM memory estimate does not match the contract-v1 TypeScript estimate.");
  }
  const memoryBudget = expected.request.resourceLimits.maxMemoryBytes;
  if (memoryBudget !== undefined && expectedMemoryBytes > memoryBudget) {
    throw new Error("Rust Q4 WASM completed a solve above the requested maxMemoryBytes budget.");
  }
  if (memoryBudget !== undefined && (peakWasmLinearMemoryBytes as number) > memoryBudget) {
    throw new Error("Rust Q4 WASM actual linear-memory high-water is above the requested maxMemoryBytes budget.");
  }
  const runtimeBudget = expected.request.resourceLimits.maxRuntimeMs;
  if (runtimeBudget !== undefined && (solverDiagnostics.runtimeMs as number) > runtimeBudget) {
    throw new Error("Rust Q4 WASM completed a solve above the requested maxRuntimeMs budget.");
  }
  const nodeIds = new Set(model.nodes.map(node => node.id));
  const elementIds = new Set(model.elements.map(element => element.id));
  const reactionNodeIds = new Set(model.supports.filter(support =>
    (support.ux !== null && support.ux !== undefined)
    || (support.uy !== null && support.uy !== undefined)
  ).map(support => support.node));
  const quantities = new Set(expected.request.quantities);

  if (quantities.has("displacement")) {
    for (const value of requireExactEntityIds(results.displacements, nodeIds, "displacements")) requireFiniteFields(value, ["ux", "uy"], "displacement");
  } else if (results.displacements !== undefined) throw new Error("Rust Q4 WASM returned displacements that were not requested.");

  if (quantities.has("reaction")) {
    for (const value of requireExactEntityIds(results.reactions, reactionNodeIds, "reactions")) requireFiniteFields(value, ["rx", "ry"], "reaction");
  } else if (results.reactions !== undefined) throw new Error("Rust Q4 WASM returned reactions that were not requested.");

  if (quantities.has("stress")) requireGaussValueArray(results.stresses, elementIds, "stress", ["xx", "yy", "zz", "xy"], true);
  else if (results.stresses !== undefined) throw new Error("Rust Q4 WASM returned stresses that were not requested.");

  if (quantities.has("strain")) requireGaussValueArray(results.strains, elementIds, "strain", ["xx", "yy", "zz", "xy"], false);
  else if (results.strains !== undefined) throw new Error("Rust Q4 WASM returned strains that were not requested.");

  if (quantities.has("stress") || quantities.has("strain")) {
    const elementResults = requireExactEntityIds(results.elementResults, elementIds, "element results");
    const g = 1 / Math.sqrt(3);
    const expectedCoordinates = [[-g, -g], [-g, g], [g, -g], [g, g]];
    const nodesById = new Map(model.nodes.map(node => [node.id, node]));
    const elementsById = new Map(model.elements.map(element => [element.id, element]));
    const flattenedStress = new Map<string, Record<string, unknown>>();
    const flattenedStrainCounts = new Map<string, number>();
    for (const element of elementResults) {
      requireFiniteFields(element, ["measure"], "element measure", Number.MIN_VALUE);
      const modelElement = elementsById.get(element.entityId as string);
      const elementNodes = modelElement?.nodes.map(id => nodesById.get(id));
      if (!elementNodes || elementNodes.length !== 4 || elementNodes.some(node => !node)) {
        throw new Error("Rust Q4 WASM element result references missing model geometry.");
      }
      const coordinates = elementNodes as Array<{ id: string; x: number; y: number }>;
      let twiceArea = 0;
      for (let index = 0; index < 4; index++) {
        const current = coordinates[index];
        const next = coordinates[(index + 1) % 4];
        twiceArea += current.x * next.y - next.x * current.y;
      }
      const geometricArea = Math.abs(twiceArea) * 0.5;
      if (!nearlyEqual(element.measure as number, geometricArea, 1e-8, 1e-12)) {
        throw new Error("Rust Q4 WASM element measure is inconsistent with model geometry in square metres.");
      }
      if (!Array.isArray(element.integrationPoints) || element.integrationPoints.length !== 4) {
        throw new Error("Rust Q4 WASM must return exactly four integration points per Q4 element.");
      }
      const seen = new Set<string>();
      for (const point of element.integrationPoints) {
        if (!isRecord(point) || !isRecord(point.naturalCoordinates) || !isRecord(point.position)
          || !isRecord(point.stress) || !isRecord(point.strain)) {
          throw new Error("Rust Q4 WASM returned an incomplete Q4 integration-point record.");
        }
        const { xi, eta } = point.naturalCoordinates;
        if (!finiteNumber(xi) || !finiteNumber(eta)
          || !expectedCoordinates.some(([x, y]) => Math.abs(xi - x) <= 1e-10 && Math.abs(eta - y) <= 1e-10)) {
          throw new Error("Rust Q4 WASM returned invalid 2x2 Gauss natural coordinates.");
        }
        const key = `${xi.toFixed(10)}:${eta.toFixed(10)}`;
        if (seen.has(key)) throw new Error("Rust Q4 WASM returned duplicate Gauss coordinates for an element.");
        seen.add(key);

        const shape = [
          0.25 * (1 - xi) * (1 - eta),
          0.25 * (1 + xi) * (1 - eta),
          0.25 * (1 + xi) * (1 + eta),
          0.25 * (1 - xi) * (1 + eta)
        ];
        const mappedX = shape.reduce((sum, value, index) => sum + value * coordinates[index].x, 0);
        const mappedY = shape.reduce((sum, value, index) => sum + value * coordinates[index].y, 0);
        requireFiniteFields(point.position, ["x", "y"], "integration-point position");
        if (!nearlyEqual(point.position.x as number, mappedX, 1e-8, 1e-10)
          || !nearlyEqual(point.position.y as number, mappedY, 1e-8, 1e-10)) {
          throw new Error("Rust Q4 WASM integration-point position is inconsistent with the isoparametric geometry map.");
        }

        const dXi = [
          -0.25 * (1 - eta), 0.25 * (1 - eta),
          0.25 * (1 + eta), -0.25 * (1 + eta)
        ];
        const dEta = [
          -0.25 * (1 - xi), -0.25 * (1 + xi),
          0.25 * (1 + xi), 0.25 * (1 - xi)
        ];
        const dxDxi = dXi.reduce((sum, value, index) => sum + value * coordinates[index].x, 0);
        const dyDxi = dXi.reduce((sum, value, index) => sum + value * coordinates[index].y, 0);
        const dxDeta = dEta.reduce((sum, value, index) => sum + value * coordinates[index].x, 0);
        const dyDeta = dEta.reduce((sum, value, index) => sum + value * coordinates[index].y, 0);
        const expectedJacobian = dxDxi * dyDeta - dxDeta * dyDxi;
        requireFiniteFields(point, ["jacobianDeterminant"], "integration point", Number.MIN_VALUE);
        if (!nearlyEqual(point.jacobianDeterminant as number, expectedJacobian, 1e-8, 1e-12)) {
          throw new Error("Rust Q4 WASM Jacobian determinant is inconsistent with model geometry.");
        }

        requireFiniteFields(point.stress, ["xx", "yy", "zz", "xy"], "integration-point stress");
        requireFiniteFields(point.strain, ["xx", "yy", "zz", "xy"], "integration-point strain");
        const sx = point.stress.xx as number;
        const sy = point.stress.yy as number;
        const sz = point.stress.zz as number;
        const txy = point.stress.xy as number;
        const expectedVonMises = Math.sqrt(0.5 * (
          (sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2
        ) + 3 * txy ** 2);
        const equivalentStress = point.equivalentStress;
        if (!finiteNumber(equivalentStress) || equivalentStress < 0
          || !nearlyEqual(equivalentStress, expectedVonMises, 1e-8, 1e-8)) {
          throw new Error("Rust Q4 WASM equivalent stress is inconsistent with the returned stress tensor in pascals.");
        }
        const pointKey = `${element.entityId}|${(point.position.x as number).toPrecision(12)}|${(point.position.y as number).toPrecision(12)}`;
        flattenedStress.set(pointKey, point.stress);
        const strainKey = `${element.entityId}|${componentSignature(point.strain)}`;
        flattenedStrainCounts.set(strainKey, (flattenedStrainCounts.get(strainKey) ?? 0) + 1);
      }
      if (seen.size !== 4) throw new Error("Rust Q4 WASM did not return all four distinct Q4 Gauss points.");
    }
    if (quantities.has("stress")) {
      for (const value of results.stresses as unknown as Array<Record<string, unknown>>) {
        const position = value.position;
        const components = value.components;
        if (!isRecord(position) || !isRecord(components)) {
          throw new Error("Rust Q4 WASM returned an incomplete flattened stress value.");
        }
        const key = `${value.entityId}|${(position.x as number).toPrecision(12)}|${(position.y as number).toPrecision(12)}`;
        const gaussStress = flattenedStress.get(key);
        if (!gaussStress || !["xx", "yy", "zz", "xy"].every(field =>
          finiteNumber(components[field]) && finiteNumber(gaussStress[field])
          && nearlyEqual(components[field] as number, gaussStress[field] as number))) {
          throw new Error("Rust Q4 WASM flattened stress values are inconsistent with element Gauss-point results.");
        }
      }
    }
    if (quantities.has("strain")) {
      const actualCounts = new Map<string, number>();
      for (const value of results.strains as unknown as Array<Record<string, unknown>>) {
        const components = value.components;
        if (!isRecord(components)) throw new Error("Rust Q4 WASM returned an incomplete flattened strain value.");
        const key = `${value.entityId}|${componentSignature(components)}`;
        actualCounts.set(key, (actualCounts.get(key) ?? 0) + 1);
      }
      if (actualCounts.size !== flattenedStrainCounts.size
        || [...flattenedStrainCounts].some(([key, count]) => actualCounts.get(key) !== count)) {
        throw new Error("Rust Q4 WASM flattened strain values are inconsistent with element Gauss-point results.");
      }
    }
  } else if (results.elementResults !== undefined) throw new Error("Rust Q4 WASM returned element results that were not requested.");

  if (quantities.has("strain-energy")) {
    const energy = results.strainEnergyJ;
    if (!finiteNumber(energy) || energy < -1e-10) throw new Error("Rust Q4 WASM returned invalid strain energy.");
  } else if (results.strainEnergyJ !== undefined) throw new Error("Rust Q4 WASM returned strain energy that was not requested.");

  if (quantities.has("equilibrium")) {
    const equilibrium = results.equilibrium;
    if (!isRecord(equilibrium) || !isRecord(equilibrium.forceResidualComponentsN)) throw new Error("Rust Q4 WASM returned incomplete global equilibrium diagnostics.");
    requireFiniteFields(equilibrium, [
      "forceResidualN", "forceBalanceReferenceN", "momentResidualNm",
      "momentBalanceReferenceNm", "relativeForceImbalance", "relativeMomentImbalance"
    ], "equilibrium");
    requireFiniteFields(equilibrium.forceResidualComponentsN, ["x", "y"], "equilibrium force residual");
    if (!isRecord(equilibrium.momentBalance)) throw new Error("Rust Q4 WASM returned incomplete global moment-balance diagnostics.");
    requireFiniteFields(equilibrium.momentBalance, ["appliedMomentNm", "nodalResidualMomentNm", "residualNm"], "equilibrium moment balance");
    if ((equilibrium.forceResidualN as number) < 0
      || (equilibrium.forceBalanceReferenceN as number) <= 0
      || (equilibrium.momentBalanceReferenceNm as number) <= 0
      || (equilibrium.relativeForceImbalance as number) < 0
      || (equilibrium.relativeMomentImbalance as number) < 0) {
      throw new Error("Rust Q4 WASM returned negative equilibrium norms.");
    }
    const components = equilibrium.forceResidualComponentsN;
    const componentNorm = Math.hypot(components.x as number, components.y as number);
    if (!nearlyEqual(equilibrium.forceResidualN as number, componentNorm, 1e-8, 1e-12)) {
      throw new Error("Rust Q4 WASM global force residual norm is inconsistent with its x/y components in newtons.");
    }
    const expectedRelativeForce = (equilibrium.forceResidualN as number) / (equilibrium.forceBalanceReferenceN as number);
    if (!nearlyEqual(equilibrium.relativeForceImbalance as number, expectedRelativeForce, 1e-7, 1e-14)) {
      throw new Error("Rust Q4 WASM relative force imbalance is inconsistent with its force reference scale.");
    }
    const momentBalance = equilibrium.momentBalance;
    const momentResidual = momentBalance.residualNm as number;
    const expectedMomentResidual = (momentBalance.appliedMomentNm as number) + (momentBalance.nodalResidualMomentNm as number);
    if (!nearlyEqual(equilibrium.momentResidualNm as number, momentResidual, 1e-8, 1e-12)
      || !nearlyEqual(momentResidual, expectedMomentResidual, 1e-8, 1e-12)) {
      throw new Error("Rust Q4 WASM moment residual is inconsistent with applied and reaction moments.");
    }
    const expectedRelativeMoment = Math.abs(momentResidual) / (equilibrium.momentBalanceReferenceNm as number);
    if (!nearlyEqual(equilibrium.relativeMomentImbalance as number, expectedRelativeMoment, 1e-7, 1e-14)) {
      throw new Error("Rust Q4 WASM relative moment imbalance is inconsistent with its moment reference scale.");
    }
  } else if (results.equilibrium !== undefined) throw new Error("Rust Q4 WASM returned equilibrium data that was not requested.");
}

function parseWorkerResponse(
  value: unknown,
  expected: PendingRequest
): WorkerResponse & { ok: true } {
  if (!isRecord(value) || !Number.isSafeInteger(value.id)
    || (value.id as number) < 1 || (value.id as number) > 0x7fffffff) {
    throw new Error("Rust Q4 WASM worker returned a malformed response envelope.");
  }
  if (value.ok === false) {
    if (typeof value.error !== "string" || value.error.length === 0) {
      throw new Error("Rust Q4 WASM worker returned a malformed error response.");
    }
    throw new Error(value.error);
  }
  if (value.ok !== true || !isRecord(value.result)) {
    throw new Error("Rust Q4 WASM worker did not return a result envelope.");
  }
  const result = value.result;
  if (result.contractVersion !== 1
    || result.requestId !== expected.requestId
    || result.modelId !== expected.modelId
    || !isRecord(result.engine)
    || result.engine.engineId !== "rust-faer-q4"
    || result.engine.engineVersion !== "0.1.0"
    || !["completed", "failed", "cancelled", "resource-limit"].includes(String(result.status))
    || !Array.isArray(result.diagnostics)
    || result.diagnostics.some(item => !isRecord(item)
      || typeof item.code !== "string" || item.code.length === 0
      || !["info", "warning", "error"].includes(String(item.severity))
      || typeof item.message !== "string" || item.message.length === 0)) {
    throw new Error("Rust Q4 WASM worker returned a mismatched contract-v1 result.");
  }
  validateQ4ResultData(result, expected);
  return value as WorkerResponse & { ok: true };
}

let worker: Worker | undefined;
let workerMemoryHighWaterBytes: number | undefined;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();
let solveQueue: Promise<void> = Promise.resolve();
let workerGeneration = 0;
// One active solve plus two waiting solves bounds retained request snapshots and JSON payloads.
const MAX_OUTSTANDING_SOLVES = 3;
let outstandingSolveCount = 0;
const queuedSolveCancellations = new Set<(error: Error) => void>();

function rejectAll(error: Error): void {
  for (const [id, request] of pending) {
    clearTimeout(request.timeout);
    request.reject(error);
    pending.delete(id);
  }
}

function failWorker(instance: Worker, error: Error): void {
  if (worker !== instance) {
    instance.terminate();
    return;
  }
  worker = undefined;
  workerMemoryHighWaterBytes = undefined;
  instance.terminate();
  rejectAll(error);
}

function allocateRequestId(): number {
  for (let attempt = 0; attempt <= pending.size; attempt++) {
    const id = nextRequestId;
    nextRequestId = nextRequestId >= 0x7fffffff ? 1 : nextRequestId + 1;
    if (!pending.has(id)) return id;
  }
  throw new Error("Rust Q4 WASM request identifier space is unexpectedly exhausted.");
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL("./rust-q4-wasm.worker.ts", import.meta.url), {
    type: "module",
    name: "civil-rust-q4"
  });
  instance.addEventListener("message", (event: MessageEvent<unknown>) => {
    const envelope = event.data;
    if (!isRecord(envelope) || !Number.isSafeInteger(envelope.id)
      || (envelope.id as number) < 1 || (envelope.id as number) > 0x7fffffff) {
      failWorker(instance, new Error("Rust Q4 WASM worker returned a malformed response ID."));
      return;
    }
    const request = pending.get(envelope.id as number);
    if (!request) return;
    let response: WorkerResponse & { ok: true };
    try {
      response = parseWorkerResponse(envelope, request);
    } catch (error) {
      // A contract-invalid response quarantines the Worker; never reuse an instance
      // whose result or resource telemetry failed independent validation.
      failWorker(instance, error instanceof Error ? error : new Error(String(error)));
      return;
    }
    clearTimeout(request.timeout);
    pending.delete(response.id);
    const result = response.result as SolverResultEnvelope;
    if (result.status === "completed") {
      const reportedMemoryBytes = result.results?.solverDiagnostics?.peakWasmLinearMemoryBytes;
      if (typeof reportedMemoryBytes === "number") {
        workerMemoryHighWaterBytes = Math.max(workerMemoryHighWaterBytes ?? 0, reportedMemoryBytes);
      }
    } else {
      // A non-completed solve may have allocated before returning its diagnostic status.
      // Recycle the instance so the next request starts from a known memory baseline.
      if (worker === instance) worker = undefined;
      workerMemoryHighWaterBytes = undefined;
      instance.terminate();
    }
    request.resolve(result);
  });
  instance.addEventListener("error", event => {
    failWorker(instance, new Error(event.message || "Rust Q4 WASM worker failed."));
  });
  instance.addEventListener("messageerror", () => {
    failWorker(instance, new Error("Rust Q4 WASM worker returned an unreadable message."));
  });
  worker = instance;
  return instance;
}

/**
 * Execute an experimental Rust Q4 request in a dedicated browser module Worker.
 * This bridge is opt-in and is not registered in the production solver registry.
 */
async function executeRustQ4Request(
  request: SolverRequest,
  timeoutMs: number,
  expectedElementFormulation: "standard" | "bbar",
  requestJson: string,
  generation: number
): Promise<SolverResultEnvelope> {
  const memoryBudget = request.resourceLimits.maxMemoryBytes;
  if (memoryBudget !== undefined
    && workerMemoryHighWaterBytes !== undefined
    && workerMemoryHighWaterBytes > memoryBudget) {
    // A previous solve may have grown the persistent Worker beyond this request's budget.
    // Reinitialize before dispatch rather than rejecting a model that would fit in a fresh instance.
    worker?.terminate();
    worker = undefined;
    workerMemoryHighWaterBytes = undefined;
  }
  return new Promise((resolve, reject) => {
    let id: number;
    try {
      id = allocateRequestId();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const timeout = setTimeout(() => {
      const error = new Error(`Rust Q4 WASM solve timed out after ${timeoutMs} ms; the active Worker was terminated.`);
      const current = worker;
      if (current) failWorker(current, error);
      else {
        const request = pending.get(id);
        if (request) {
          pending.delete(id);
          request.reject(error);
        }
      }
    }, timeoutMs);
    if (generation !== workerGeneration) {
      clearTimeout(timeout);
      reject(new Error("Rust Q4 WASM request was disposed before execution."));
      return;
    }
    pending.set(id, {
      resolve,
      reject,
      timeout,
      requestId: request.requestId,
      modelId: request.model.modelId,
      expectedElementFormulation,
      request
    });
    try {
      getWorker().postMessage({ id, requestJson });
    } catch (error) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export async function solveQ4WithRustWasm(
  request: SolverRequest,
  options: { timeoutMs?: number } = {}
): Promise<SolverResultEnvelope> {
  if (outstandingSolveCount >= MAX_OUTSTANDING_SOLVES) {
    throw new Error("Rust Q4 WASM solve queue is full (maximum 1 active and 2 waiting requests).");
  }
  const requestJson = JSON.stringify(request);
  const requestSnapshot = JSON.parse(requestJson) as SolverRequest;
  validateSolverRequest(requestSnapshot);
  const analysis = requestSnapshot.model.analysis;
  if (analysis.elementFamily !== "q4-2d") {
    throw new Error("Rust Q4 WASM accepts only q4-2d solver requests.");
  }
  const expectedElementFormulation = analysis.formulation === "plane-strain" ? "bbar" : "standard";
  if (analysis.formulation === "plane-strain" && analysis.elementFormulation !== "bbar") {
    throw new Error("Rust Q4 plane-strain requires explicit elementFormulation 'bbar'.");
  }
  if (analysis.formulation === "plane-stress"
    && analysis.elementFormulation !== undefined
    && analysis.elementFormulation !== "standard" && analysis.elementFormulation !== "auto") {
    throw new Error("Rust Q4 plane-stress supports only the standard formulation.");
  }
  const requestedTimeoutMs = options.timeoutMs ?? 60_000;
  if (!Number.isFinite(requestedTimeoutMs) || requestedTimeoutMs <= 0 || requestedTimeoutMs > 2_147_483_647) {
    throw new Error("Rust Q4 WASM worker timeout must be positive and no greater than 2147483647 ms.");
  }
  const timeoutMs = Math.min(
    requestedTimeoutMs,
    requestSnapshot.resourceLimits.maxRuntimeMs ?? requestedTimeoutMs
  );
  const generation = workerGeneration;
  const submittedAt = performance.now();
  let queueState: "waiting" | "started" | "expired" | "disposed" = "waiting";
  let rejectQueueWait!: (error: Error) => void;
  const queueWait = new Promise<never>((_, reject) => {
    rejectQueueWait = reject;
  });
  let queueTimer: ReturnType<typeof setTimeout>;
  const cancelQueuedSolve = (error: Error) => {
    if (queueState !== "waiting") return;
    queueState = error.message.includes("disposed") ? "disposed" : "expired";
    clearTimeout(queueTimer);
    rejectQueueWait(error);
  };
  queueTimer = setTimeout(() => {
    cancelQueuedSolve(new Error(
      `Rust Q4 WASM solve timed out after ${timeoutMs} ms while waiting in the execution queue; no Worker was started.`
    ));
  }, timeoutMs);

  outstandingSolveCount++;
  queuedSolveCancellations.add(cancelQueuedSolve);
  const scheduled = solveQueue.then(() => {
    if (queueState !== "waiting") {
      throw new Error(queueState === "disposed"
        ? "Rust Q4 WASM request was disposed before execution."
        : "Rust Q4 WASM request expired before Worker execution.");
    }
    queueState = "started";
    queuedSolveCancellations.delete(cancelQueuedSolve);
    clearTimeout(queueTimer);
    const remainingTimeoutMs = timeoutMs - (performance.now() - submittedAt);
    if (remainingTimeoutMs <= 0) {
      throw new Error(`Rust Q4 WASM solve timed out after ${timeoutMs} ms before Worker dispatch.`);
    }
    return executeRustQ4Request(
      requestSnapshot,
      remainingTimeoutMs,
      expectedElementFormulation,
      requestJson,
      generation
    );
  }).finally(() => {
    queuedSolveCancellations.delete(cancelQueuedSolve);
    clearTimeout(queueTimer);
    outstandingSolveCount--;
  });
  solveQueue = scheduled.then(() => undefined, () => undefined);
  return Promise.race([scheduled, queueWait]);
}

/** Explicit lifecycle hook for tests, hot reload and application shutdown. */
export function disposeRustQ4WasmWorker(): void {
  workerGeneration++;
  const disposedError = new Error("Rust Q4 WASM worker was disposed.");
  const queuedDisposedError = new Error("Rust Q4 WASM request was disposed before execution.");
  for (const cancelQueued of queuedSolveCancellations) cancelQueued(queuedDisposedError);
  queuedSolveCancellations.clear();
  rejectAll(disposedError);
  worker?.terminate();
  worker = undefined;
  workerMemoryHighWaterBytes = undefined;
}

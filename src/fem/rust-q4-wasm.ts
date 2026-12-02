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

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function requireFiniteFields(value: Record<string, unknown>, fields: readonly string[], label: string, minimum = -Infinity): void {
  for (const field of fields) {
    const fieldValue = value[field];
    if (!finiteNumber(fieldValue) || fieldValue < minimum) throw new Error(`Rust Q4 WASM returned an invalid ${label}.`);
  }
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
    if (result.results !== undefined || diagnostics.length === 0 || !hasError) {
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
  if (!isRecord(solverDiagnostics)
    || solverDiagnostics.matrixClass !== "spd"
    || solverDiagnostics.matrixClassBasis !== "factorization-observed"
    || solverDiagnostics.method !== "faer-sparse-llt"
    || solverDiagnostics.converged !== (status === "completed")
    || !finiteNumber(solverDiagnostics.relativeResidual) || solverDiagnostics.relativeResidual < 0
    || !finiteNumber(solverDiagnostics.absoluteResidual) || solverDiagnostics.absoluteResidual < 0
    || !finiteNumber(solverDiagnostics.runtimeMs) || solverDiagnostics.runtimeMs < 0
    || !Number.isSafeInteger(solverDiagnostics.estimatedMemoryBytes)
    || (solverDiagnostics.estimatedMemoryBytes as number) < 1
    || solverDiagnostics.memoryEstimateMethod !== "conservative-q4-preflight-estimate-v1") {
    throw new Error("Rust Q4 WASM worker returned invalid sparse-solver diagnostics.");
  }
  if ((status === "completed" && hasError) || (status === "failed" && !hasError)) {
    throw new Error("Rust Q4 WASM result status conflicts with its diagnostic severities.");
  }

  type Q4ModelShape = { nodes: Array<{ id: string }>; elements: Array<{ id: string }>; supports: Array<{ node: string; ux: number | null; uy: number | null }> };
  const model = expected.request.model.model as unknown as Q4ModelShape;
  const nodeIds = new Set(model.nodes.map(node => node.id));
  const elementIds = new Set(model.elements.map(element => element.id));
  const reactionNodeIds = new Set(model.supports.filter(support => support.ux !== null || support.uy !== null).map(support => support.node));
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
    for (const element of elementResults) {
      requireFiniteFields(element, ["measure"], "element measure", Number.MIN_VALUE);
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
        requireFiniteFields(point, ["jacobianDeterminant"], "integration point", Number.MIN_VALUE);
        requireFiniteFields(point.position, ["x", "y"], "integration-point position");
        requireFiniteFields(point.stress, ["xx", "yy", "zz", "xy"], "integration-point stress");
        requireFiniteFields(point.strain, ["xx", "yy", "zz", "xy"], "integration-point strain");
        const equivalentStress = point.equivalentStress;
        if (!finiteNumber(equivalentStress) || equivalentStress < 0) throw new Error("Rust Q4 WASM returned an invalid equivalent stress.");
      }
      if (seen.size !== 4) throw new Error("Rust Q4 WASM did not return all four distinct Q4 Gauss points.");
    }
  } else if (results.elementResults !== undefined) throw new Error("Rust Q4 WASM returned element results that were not requested.");

  if (quantities.has("strain-energy")) {
    const energy = results.strainEnergyJ;
    if (!finiteNumber(energy) || energy < 0) throw new Error("Rust Q4 WASM returned invalid strain energy.");
  } else if (results.strainEnergyJ !== undefined) throw new Error("Rust Q4 WASM returned strain energy that was not requested.");

  if (quantities.has("equilibrium")) {
    const equilibrium = results.equilibrium;
    if (!isRecord(equilibrium) || !isRecord(equilibrium.forceResidualComponentsN)) throw new Error("Rust Q4 WASM returned incomplete global equilibrium diagnostics.");
    requireFiniteFields(equilibrium, ["forceResidualN", "momentResidualNm", "relativeForceImbalance"], "equilibrium");
    requireFiniteFields(equilibrium.forceResidualComponentsN, ["x", "y"], "equilibrium force residual");
    if ((equilibrium.forceResidualN as number) < 0 || (equilibrium.relativeForceImbalance as number) < 0) {
      throw new Error("Rust Q4 WASM returned negative equilibrium norms.");
    }
  } else if (results.equilibrium !== undefined) throw new Error("Rust Q4 WASM returned equilibrium data that was not requested.");
}

function finiteNumber(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function requireFiniteFields(value: Record<string, unknown>, fields: readonly string[], label: string, minimum = -Infinity): void {
  for (const field of fields) { const fieldValue = value[field]; if (!finiteNumber(fieldValue) || fieldValue < minimum) throw new Error(`Rust Q4 WASM returned an invalid ${label}.`); }
}
function requireExactEntityIds(value: unknown, expectedIds: Set<string>, label: string): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length !== expectedIds.size) throw new Error(`Rust Q4 WASM returned an incomplete ${label} array.`);
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.entityId !== "string" || !expectedIds.has(entry.entityId) || seen.has(entry.entityId)) throw new Error(`Rust Q4 WASM returned an invalid or duplicate entity in ${label}.`);
    seen.add(entry.entityId);
  }
  return value;
}
function requireGaussValueArray(value: unknown, elementIds: Set<string>, label: string, fields: readonly string[], includePosition: boolean): void {
  if (!Array.isArray(value) || value.length !== elementIds.size * 4) throw new Error(`Rust Q4 WASM returned an incomplete ${label} Gauss-point array.`);
  const counts = new Map<string, number>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.entityId !== "string" || !elementIds.has(entry.entityId) || entry.location !== "gauss-point" || !isRecord(entry.components)) throw new Error(`Rust Q4 WASM returned an invalid ${label} Gauss-point record.`);
    requireFiniteFields(entry.components, fields, label);
    if (includePosition) { if (!isRecord(entry.position)) throw new Error(`Rust Q4 WASM returned an invalid ${label} position.`); requireFiniteFields(entry.position, ["x", "y"], label); }
    counts.set(entry.entityId, (counts.get(entry.entityId) ?? 0) + 1);
  }
  if ([...counts.values()].some(count => count !== 4) || counts.size !== elementIds.size) throw new Error(`Rust Q4 WASM returned an invalid number of ${label} points per element.`);
}
function validateQ4ResultData(result: Record<string, unknown>, expected: { request: SolverRequest; expectedElementFormulation: "standard" | "bbar" }): void {
  const status = result.status;
  const diagnostics = result.diagnostics as unknown[];
  const hasError = diagnostics.some(item => isRecord(item) && item.severity === "error");
  if (status === "resource-limit" || status === "cancelled" || (status === "failed" && result.results === undefined)) {
    const requiresError = status === "resource-limit" || status === "failed";
    if (result.results !== undefined || diagnostics.length === 0 || (requiresError && !hasError)) throw new Error("Rust Q4 WASM returned an invalid non-solution status envelope.");
    return;
  }
  if (!isRecord(result.results)) throw new Error("Rust Q4 WASM returned a solve status without result data.");
  const results = result.results;
  if (results.elementFormulation !== expected.expectedElementFormulation) throw new Error("Rust Q4 WASM worker reported an element formulation that does not match the request.");
  const sd = results.solverDiagnostics;
  if (!isRecord(sd) || sd.matrixClass !== "spd" || sd.matrixClassBasis !== "factorization-observed" || sd.method !== "faer-sparse-llt"
    || sd.converged !== (status === "completed") || !finiteNumber(sd.relativeResidual) || sd.relativeResidual < 0
    || !finiteNumber(sd.absoluteResidual) || sd.absoluteResidual < 0 || !finiteNumber(sd.runtimeMs) || sd.runtimeMs < 0
    || !Number.isSafeInteger(sd.estimatedMemoryBytes) || (sd.estimatedMemoryBytes as number) < 1
    || sd.memoryEstimateMethod !== "conservative-q4-preflight-estimate-v1") throw new Error("Rust Q4 WASM worker returned invalid sparse-solver diagnostics.");
  if ((status === "completed" && hasError) || (status === "failed" && !hasError)) throw new Error("Rust Q4 WASM result status conflicts with its diagnostic severities.");
  type Q4ModelShape = { nodes: Array<{id:string}>; elements: Array<{id:string}>; supports: Array<{node:string;ux?:number|null;uy?:number|null}> };
  const model = expected.request.model.model as unknown as Q4ModelShape;
  const nodeIds = new Set(model.nodes.map(node => node.id));
  const elementIds = new Set(model.elements.map(element => element.id));
  const reactionNodeIds = new Set(model.supports.filter(s => (s.ux !== null && s.ux !== undefined) || (s.uy !== null && s.uy !== undefined)).map(s => s.node));
  const quantities = new Set(expected.request.quantities);
  if (quantities.has("displacement")) { for (const value of requireExactEntityIds(results.displacements,nodeIds,"displacements")) requireFiniteFields(value,["ux","uy"],"displacement"); }
  else if (results.displacements !== undefined) throw new Error("Rust Q4 WASM returned displacements that were not requested.");
  if (quantities.has("reaction")) { for (const value of requireExactEntityIds(results.reactions,reactionNodeIds,"reactions")) requireFiniteFields(value,["rx","ry"],"reaction"); }
  else if (results.reactions !== undefined) throw new Error("Rust Q4 WASM returned reactions that were not requested.");
  if (quantities.has("stress")) requireGaussValueArray(results.stresses,elementIds,"stress",["xx","yy","zz","xy"],true);
  else if (results.stresses !== undefined) throw new Error("Rust Q4 WASM returned stresses that were not requested.");
  if (quantities.has("strain")) requireGaussValueArray(results.strains,elementIds,"strain",["xx","yy","zz","xy"],false);
  else if (results.strains !== undefined) throw new Error("Rust Q4 WASM returned strains that were not requested.");
  if (quantities.has("stress") || quantities.has("strain")) {
    const elementResults = requireExactEntityIds(results.elementResults,elementIds,"element results");
    const g=1/Math.sqrt(3), expectedCoords=[[-g,-g],[-g,g],[g,-g],[g,g]];
    for (const element of elementResults) {
      requireFiniteFields(element,["measure"],"element measure",Number.MIN_VALUE);
      if (!Array.isArray(element.integrationPoints) || element.integrationPoints.length!==4) throw new Error("Rust Q4 WASM must return exactly four integration points per Q4 element.");
      const seen=new Set<string>();
      for (const point of element.integrationPoints) {
        if (!isRecord(point)||!isRecord(point.naturalCoordinates)||!isRecord(point.position)||!isRecord(point.stress)||!isRecord(point.strain)) throw new Error("Rust Q4 WASM returned an incomplete Q4 integration-point record.");
        const {xi,eta}=point.naturalCoordinates;
        if (!finiteNumber(xi)||!finiteNumber(eta)||!expectedCoords.some(([x,y])=>Math.abs(xi-x)<=1e-10&&Math.abs(eta-y)<=1e-10)) throw new Error("Rust Q4 WASM returned invalid 2x2 Gauss natural coordinates.");
        const key=`${xi.toFixed(10)}:${eta.toFixed(10)}`; if(seen.has(key)) throw new Error("Rust Q4 WASM returned duplicate Gauss coordinates for an element."); seen.add(key);
        requireFiniteFields(point,["jacobianDeterminant"],"integration point",Number.MIN_VALUE);
        requireFiniteFields(point.position,["x","y"],"integration-point position");
        requireFiniteFields(point.stress,["xx","yy","zz","xy"],"integration-point stress");
        requireFiniteFields(point.strain,["xx","yy","zz","xy"],"integration-point strain");
        const vm=point.equivalentStress; if(!finiteNumber(vm)||vm<0) throw new Error("Rust Q4 WASM returned an invalid equivalent stress.");
      }
      if(seen.size!==4) throw new Error("Rust Q4 WASM did not return all four distinct Q4 Gauss points.");
    }
  } else if(results.elementResults!==undefined) throw new Error("Rust Q4 WASM returned element results that were not requested.");
  if(quantities.has("strain-energy")) { const energy=results.strainEnergyJ; if(!finiteNumber(energy)||energy<0) throw new Error("Rust Q4 WASM returned invalid strain energy."); }
  else if(results.strainEnergyJ!==undefined) throw new Error("Rust Q4 WASM returned strain energy that was not requested.");
  if(quantities.has("equilibrium")) {
    const eq=results.equilibrium; if(!isRecord(eq)||!isRecord(eq.forceResidualComponentsN)) throw new Error("Rust Q4 WASM returned incomplete global equilibrium diagnostics.");
    requireFiniteFields(eq,["forceResidualN","momentResidualNm","relativeForceImbalance"],"equilibrium");
    requireFiniteFields(eq.forceResidualComponentsN,["x","y"],"equilibrium force residual");
    if((eq.forceResidualN as number)<0||(eq.relativeForceImbalance as number)<0) throw new Error("Rust Q4 WASM returned negative equilibrium norms.");
  } else if(results.equilibrium!==undefined) throw new Error("Rust Q4 WASM returned equilibrium data that was not requested.");
}
function parseWorkerResponse(value: unknown, expected: {requestId:string;modelId:string;request:SolverRequest;expectedElementFormulation:"standard"|"bbar"}): WorkerResponse & {ok:true} {
  if(!isRecord(value)||!Number.isSafeInteger(value.id)||(value.id as number)<1||(value.id as number)>0x7fffffff) throw new Error("Rust Q4 WASM worker returned a malformed response envelope.");
  if(value.ok===false){if(typeof value.error!=="string"||value.error.length===0)throw new Error("Rust Q4 WASM worker returned a malformed error response.");throw new Error(value.error);}
  if(value.ok!==true||!isRecord(value.result))throw new Error("Rust Q4 WASM worker did not return a result envelope.");
  const result=value.result;
  if(result.contractVersion!==1||result.requestId!==expected.requestId||result.modelId!==expected.modelId||!isRecord(result.engine)
    ||result.engine.engineId!=="rust-faer-q4"||result.engine.engineVersion!=="0.1.0"
    ||!["completed","failed","cancelled","resource-limit"].includes(String(result.status))
    ||!Array.isArray(result.diagnostics)||result.diagnostics.some(item=>!isRecord(item)||typeof item.code!=="string"||item.code.length===0
      ||!["info","warning","error"].includes(String(item.severity))||typeof item.message!=="string"||item.message.length===0))
    throw new Error("Rust Q4 WASM worker returned a mismatched contract-v1 result.");
  validateQ4ResultData(result,expected);
  return value as WorkerResponse & {ok:true};
}
let worker: Worker | undefined;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();
let solveQueue: Promise<void> = Promise.resolve();
let workerGeneration = 0;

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
      clearTimeout(request.timeout);
      pending.delete(envelope.id as number);
      request.reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    clearTimeout(request.timeout);
    pending.delete(response.id);
    request.resolve(response.result as SolverResultEnvelope);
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
  const scheduled = solveQueue.then(() =>
    executeRustQ4Request(requestSnapshot, timeoutMs, expectedElementFormulation, requestJson, generation)
  );
  solveQueue = scheduled.then(() => undefined, () => undefined);
  return scheduled;
}

/** Explicit lifecycle hook for tests, hot reload and application shutdown. */
export function disposeRustQ4WasmWorker(): void {
  workerGeneration++;
  rejectAll(new Error("Rust Q4 WASM worker was disposed."));
  worker?.terminate();
  worker = undefined;
}

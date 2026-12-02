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
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseWorkerResponse(
  value: unknown,
  expected: { requestId: string; modelId: string; expectedElementFormulation: "standard" | "bbar" }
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
    || !Array.isArray(result.diagnostics)) {
    throw new Error("Rust Q4 WASM worker returned a mismatched contract-v1 result.");
  }
  if (result.status === "completed") {
    if (!isRecord(result.results) || !isRecord(result.results.solverDiagnostics)) {
      throw new Error("Rust Q4 WASM worker marked a result completed without solver diagnostics.");
    }
    if (result.results.elementFormulation !== expected.expectedElementFormulation) {
      throw new Error("Rust Q4 WASM worker reported an element formulation that does not match the request.");
    }
    const diagnostics = result.results.solverDiagnostics;
    if (diagnostics.converged !== true
      || !Number.isFinite(diagnostics.relativeResidual)
      || !Number.isFinite(diagnostics.absoluteResidual)
      || !Number.isFinite(diagnostics.runtimeMs)) {
      throw new Error("Rust Q4 WASM worker returned invalid completed-solve diagnostics.");
    }
  }
  return value as WorkerResponse & { ok: true };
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
      expectedElementFormulation
    });
    try {
      getWorker().postMessage({ id, requestJson: JSON.stringify(request) });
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
  validateSolverRequest(request);
  const analysis = request.model.analysis;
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
    request.resourceLimits.maxRuntimeMs ?? requestedTimeoutMs
  );
  const generation = workerGeneration;
  const scheduled = solveQueue.then(() =>
    executeRustQ4Request(request, timeoutMs, expectedElementFormulation, generation)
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

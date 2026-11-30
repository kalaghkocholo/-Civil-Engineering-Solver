import {
  buildSuiteSparseAmdCsc,
  validateSuiteSparseAmdNativeResult,
  type SuiteSparseAmdOrderingResult
} from "./suitesparse-amd-adapter";
import type { SparseSymmetricRows } from "./sparse-cholesky";

type WorkerResponse = {
  id: number;
  ok: true;
  version: string;
  status: number;
  permutation: ArrayBuffer;
  info: ArrayBuffer;
} | {
  id: number;
  ok: false;
  error: string;
};

type PendingRequest = {
  resolve: (response: Extract<WorkerResponse, { ok: true }>) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
  dimension: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseWorkerResponse(value: unknown, expectedDimension: number):
  | Extract<WorkerResponse, { ok: true }>
  | Extract<WorkerResponse, { ok: false }> {
  if (!isRecord(value) || !Number.isSafeInteger(value.id)
    || (value.id as number) < 1 || (value.id as number) > 0x7fffffff) {
    throw new Error("SuiteSparse AMD worker returned a malformed response envelope.");
  }
  if (value.ok === false) {
    if (typeof value.error !== "string" || value.error.length === 0) {
      throw new Error("SuiteSparse AMD worker returned a malformed error response.");
    }
    return value as Extract<WorkerResponse, { ok: false }>;
  }
  if (value.ok !== true || value.version !== "3.3.4"
    || (value.status !== 0 && value.status !== 1)
    || !(value.permutation instanceof ArrayBuffer)
    || value.permutation.byteLength !== expectedDimension * Int32Array.BYTES_PER_ELEMENT
    || !(value.info instanceof ArrayBuffer)
    || value.info.byteLength !== 20 * Float64Array.BYTES_PER_ELEMENT) {
    throw new Error("SuiteSparse AMD worker returned a malformed or incompatible ordering response.");
  }
  return value as Extract<WorkerResponse, { ok: true }>;
}

let worker: Worker | undefined;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();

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
  throw new Error("SuiteSparse AMD request identifier space is unexpectedly exhausted.");
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL("./suitesparse-amd-wasm.worker.ts", import.meta.url), {
    type: "module",
    name: "civil-suitesparse-amd"
  });
  instance.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
    const envelope = event.data as unknown;
    if (!isRecord(envelope) || !Number.isSafeInteger(envelope.id)
      || (envelope.id as number) < 1 || (envelope.id as number) > 0x7fffffff) {
      failWorker(instance, new Error("SuiteSparse AMD worker returned a malformed response envelope."));
      return;
    }
    const request = pending.get(envelope.id as number);
    if (!request) return; // A late response from a timed-out/cancelled request.
    let response: WorkerResponse;
    try {
      response = parseWorkerResponse(envelope, request.dimension);
    } catch (error) {
      failWorker(instance, error instanceof Error ? error : new Error(String(error)));
      return;
    }
    clearTimeout(request.timeout);
    pending.delete(response.id);
    if (!response.ok) request.reject(new Error(response.error));
    else request.resolve(response);
  });
  instance.addEventListener("error", event => {
    failWorker(instance, new Error(event.message || "SuiteSparse AMD worker failed."));
  });
  instance.addEventListener("messageerror", () => {
    failWorker(instance, new Error("SuiteSparse AMD worker returned an unreadable message."));
  });
  worker = instance;
  return instance;
}

/**
 * Runs the real SuiteSparse AMD WASM module off the UI thread.
 * Failures are explicit: callers may choose RCM themselves, but no fallback
 * is silently reported as an AMD ordering.
 */
export async function orderSparseMatrixWithSuiteSparseAmd(
  matrix: SparseSymmetricRows,
  options: { timeoutMs?: number } = {}
): Promise<SuiteSparseAmdOrderingResult> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("SuiteSparse AMD worker timeout must be a positive finite duration.");
  }
  const csc = buildSuiteSparseAmdCsc(matrix);
  const dimension = csc.dimension;
  const inputNonzeros = csc.rowIndices.length;

  const response = await new Promise<Extract<WorkerResponse, { ok: true }>>((resolve, reject) => {
    let id: number;
    try {
      id = allocateRequestId();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const timeout = setTimeout(() => {
      const error = new Error("SuiteSparse AMD WebAssembly ordering timed out; the worker was terminated.");
      rejectAll(error);
      worker?.terminate();
      worker = undefined;
    }, timeoutMs);
    pending.set(id, { resolve, reject, timeout, dimension });
    try {
      getWorker().postMessage({
        id,
        dimension: csc.dimension,
        columnPointers: csc.columnPointers.buffer as ArrayBuffer,
        rowIndices: csc.rowIndices.buffer as ArrayBuffer
      }, [csc.columnPointers.buffer as ArrayBuffer, csc.rowIndices.buffer as ArrayBuffer]);
    } catch (error) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });

  if (response.version !== "3.3.4") {
    throw new Error("SuiteSparse AMD worker returned a non-pinned module version.");
  }
  return validateSuiteSparseAmdNativeResult(dimension, inputNonzeros, {
    status: response.status,
    permutation: new Int32Array(response.permutation),
    info: new Float64Array(response.info)
  });
}

/** Explicit lifecycle hook for tests, hot reload and application shutdown. */
export function disposeSuiteSparseAmdWorker(): void {
  rejectAll(new Error("SuiteSparse AMD worker was disposed."));
  worker?.terminate();
  worker = undefined;
}

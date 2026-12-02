import { createEmscriptenSuiteSparseAmdModule, type EmscriptenSuiteSparseAmdModule } from "./suitesparse-amd-wasm-runtime";

type OrderRequest = {
  id: number;
  dimension: number;
  columnPointers: ArrayBuffer;
  rowIndices: ArrayBuffer;
};

type OrderResponse = {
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

const workerScope = self as unknown as {
  location: Location;
  addEventListener(type: "message", listener: (event: MessageEvent<OrderRequest>) => void): void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

let nativeModulePromise: Promise<ReturnType<typeof createEmscriptenSuiteSparseAmdModule>> | undefined;

async function getNativeModule() {
  if (!nativeModulePromise) {
    nativeModulePromise = (async () => {
      const baseUrl = new URL(import.meta.env.BASE_URL, workerScope.location.origin);
      const moduleUrl = new URL("wasm/suitesparse-amd.mjs", baseUrl).href;
      const imported = await import(/* @vite-ignore */ moduleUrl) as {
        default: (options?: Record<string, unknown>) => Promise<EmscriptenSuiteSparseAmdModule>
      };
      if (typeof imported.default !== "function") {
        throw new Error("AMD WebAssembly ES module does not expose its factory.");
      }
      const wasm = await imported.default();
      return createEmscriptenSuiteSparseAmdModule(wasm);
    })().catch(error => {
      nativeModulePromise = undefined;
      throw error;
    });
  }
  return nativeModulePromise;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseOrderRequest(value: unknown): OrderRequest {
  if (!isRecord(value)
    || !Number.isSafeInteger(value.id)
    || (value.id as number) < 1
    || (value.id as number) > 0x7fffffff
    || !Number.isSafeInteger(value.dimension)
    || (value.dimension as number) < 1
    || (value.dimension as number) > 0x7fffffff
    || !(value.columnPointers instanceof ArrayBuffer)
    || !(value.rowIndices instanceof ArrayBuffer)) {
    throw new Error("SuiteSparse AMD worker received a malformed request envelope.");
  }
  const dimension = value.dimension as number;
  const columnPointers = value.columnPointers;
  const rowIndices = value.rowIndices;
  if (columnPointers.byteLength !== (dimension + 1) * Int32Array.BYTES_PER_ELEMENT
    || rowIndices.byteLength % Int32Array.BYTES_PER_ELEMENT !== 0) {
    throw new Error("SuiteSparse AMD worker received malformed CSC buffer lengths.");
  }
  return {
    id: value.id as number,
    dimension,
    columnPointers,
    rowIndices
  };
}

workerScope.addEventListener("message", async (event: MessageEvent<unknown>) => {
  const raw = event.data;
  const requestId = isRecord(raw) && Number.isSafeInteger(raw.id)
    && (raw.id as number) >= 1 && (raw.id as number) <= 0x7fffffff
    ? raw.id as number : 0;
  try {
    const request = parseOrderRequest(raw);
    const native = await getNativeModule();
    const result = native.orderCsc({
      dimension: request.dimension,
      columnPointers: new Int32Array(request.columnPointers),
      rowIndices: new Int32Array(request.rowIndices)
    });
    const permutation = new Int32Array(result.permutation);
    const info = result.info ? new Float64Array(result.info) : new Float64Array(20);
    const response: OrderResponse = {
      id: request.id,
      ok: true,
      version: native.version,
      status: result.status,
      permutation: permutation.buffer,
      info: info.buffer
    };
    workerScope.postMessage(response, [response.permutation, response.info]);
  } catch (error) {
    const response: OrderResponse = {
      id: requestId,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    };
    workerScope.postMessage(response);
  }
});

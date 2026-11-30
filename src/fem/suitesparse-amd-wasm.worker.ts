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

workerScope.addEventListener("message", async (event: MessageEvent<OrderRequest>) => {
  const request = event.data;
  try {
    const native = await getNativeModule();
    const result = native.orderCsc({
      dimension: request.dimension,
      columnPointers: new Int32Array(request.columnPointers),
      rowIndices: new Int32Array(request.rowIndices)
    });
    const response: OrderResponse = {
      id: request.id,
      ok: true,
      version: native.version,
      status: result.status,
      permutation: result.permutation.buffer as ArrayBuffer,
      info: result.info ? result.info.buffer as ArrayBuffer : new Float64Array(20).buffer
    };
    workerScope.postMessage(response, [response.permutation, response.info]);
  } catch (error) {
    const response: OrderResponse = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    };
    workerScope.postMessage(response);
  }
});

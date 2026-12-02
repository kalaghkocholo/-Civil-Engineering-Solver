type ContractWasmModule = {
  default: () => Promise<unknown>;
  solve_q4_plane_stress_contract: (requestJson: string) => string;
};

type WorkerRequest = { id: number; requestJson: string };
type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

const workerScope = self as unknown as {
  location: Location;
  addEventListener(type: "message", listener: (event: MessageEvent<WorkerRequest>) => void): void;
  postMessage(message: WorkerResponse): void;
};

let wasmModulePromise: Promise<ContractWasmModule> | undefined;

async function getWasmModule(): Promise<ContractWasmModule> {
  if (!wasmModulePromise) {
    wasmModulePromise = (async () => {
      const baseUrl = new URL(import.meta.env.BASE_URL, workerScope.location.origin);
      const moduleUrl = new URL("wasm/rust-q4/civil_rust_wasm_q4_prototype.js", baseUrl).href;
      const imported = await import(/* @vite-ignore */ moduleUrl) as ContractWasmModule;
      if (typeof imported.default !== "function"
        || typeof imported.solve_q4_plane_stress_contract !== "function") {
        throw new Error("Rust Q4 WebAssembly module does not expose the contract-v1 adapter.");
      }
      await imported.default();
      return imported;
    })().catch(error => {
      wasmModulePromise = undefined;
      throw error;
    });
  }
  return wasmModulePromise;
}

workerScope.addEventListener("message", async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    if (!request || !Number.isSafeInteger(request.id) || request.id < 1
      || typeof request.requestJson !== "string" || request.requestJson.length === 0) {
      throw new Error("Rust Q4 WASM worker received a malformed request.");
    }
    const wasm = await getWasmModule();
    const resultJson = wasm.solve_q4_plane_stress_contract(request.requestJson);
    const result = JSON.parse(resultJson) as unknown;
    workerScope.postMessage({ id: request.id, ok: true, result });
  } catch (error) {
    workerScope.postMessage({
      id: request?.id ?? 0,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

export {};

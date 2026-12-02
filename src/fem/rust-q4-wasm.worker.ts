type ImportedContractWasmModule = {
  default: () => Promise<unknown>;
  solve_q4_contract: (requestJson: string) => string;
};

type ContractWasmModule = {
  memory: WebAssembly.Memory;
  solve_q4_contract: (requestJson: string) => string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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
      const imported = await import(/* @vite-ignore */ moduleUrl) as ImportedContractWasmModule;
      if (typeof imported.default !== "function"
        || typeof imported.solve_q4_contract !== "function") {
        throw new Error("Rust Q4 WebAssembly module does not expose the contract-v1 adapter.");
      }
      const exports = await imported.default();
      const memory = isRecord(exports) ? exports.memory : undefined;
      if (!(memory instanceof WebAssembly.Memory)) {
        throw new Error("Rust Q4 WebAssembly module does not expose its linear memory for resource diagnostics.");
      }
      return { solve_q4_contract: imported.solve_q4_contract, memory };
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
    const resultJson = wasm.solve_q4_contract(request.requestJson);
    const result = JSON.parse(resultJson) as unknown;
    if (isRecord(result) && isRecord(result.results) && isRecord(result.results.solverDiagnostics)) {
      // WebAssembly memory only grows; this is the Worker-instance high-water capacity after the solve.
      result.results.solverDiagnostics.peakWasmLinearMemoryBytes = wasm.memory.buffer.byteLength;
    }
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

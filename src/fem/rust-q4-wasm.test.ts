import { afterEach, describe, expect, it, vi } from "vitest";
import type { SolverRequest, SolverResultEnvelope } from "./solver-contract";
import { disposeRustQ4WasmWorker, solveQ4WithRustWasm } from "./rust-q4-wasm";

class MockWorker {
  static instances: MockWorker[] = [];
  readonly listeners = new Map<string, Array<(event: any) => void>>();
  posted: unknown;
  terminated = false;

  constructor(_url: URL, _options: WorkerOptions) {
    MockWorker.instances.push(this);
  }

  addEventListener(type: string, listener: (event: any) => void) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  postMessage(message: unknown) {
    this.posted = message;
  }

  terminate() {
    this.terminated = true;
  }

  emit(type: string, event: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

function request(): SolverRequest {
  return {
    requestId: "rust-worker-test",
    model: {
      contractVersion: 1,
      modelId: "q4-worker-test",
      units: "SI",
      analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
      model: {
        nodes: [
          { id: "n1", x: 0, y: 0 }, { id: "n2", x: 1, y: 0 },
          { id: "n3", x: 1, y: 1 }, { id: "n4", x: 0, y: 1 }
        ],
        materials: [{ id: "m1", E: 2.1e11, nu: 0.3, thickness: 0.01 }],
        elements: [{ id: "e1", nodes: ["n1", "n2", "n3", "n4"], material: "m1" }],
        loads: [],
        supports: [
          { node: "n1", ux: 0, uy: 0 },
          { node: "n4", ux: 0, uy: 0 }
        ]
      }
    },
    quantities: ["displacement"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: 100 }
  };
}

function result(requestValue = request()): SolverResultEnvelope {
  return {
    contractVersion: 1,
    requestId: requestValue.requestId,
    modelId: requestValue.model.modelId,
    engine: { engineId: "rust-faer-q4", engineVersion: "0.1.0" },
    status: "completed",
    diagnostics: [],
    results: {
      elementFormulation: "standard",
      solverDiagnostics: {
        matrixClass: "spd",
        matrixClassBasis: "factorization-observed",
        method: "faer-sparse-llt",
        relativeResidual: 0,
        absoluteResidual: 0,
        runtimeMs: 1,
        converged: true
      }
    }
  };
}

afterEach(() => {
  disposeRustQ4WasmWorker();
  MockWorker.instances = [];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Rust Q4 browser Worker bridge", () => {
  it("loads requests into a module Worker and validates the contract-v1 response", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number; requestJson: string };
    expect(JSON.parse(posted.requestJson)).toEqual(input);

    const response = result(input);
    worker.emit("message", { data: { id: posted.id, ok: true, result: response } });
    await expect(promise).resolves.toEqual(response);
    expect(worker.terminated).toBe(false);
  });

  it("rejects malformed or mismatched contract responses", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const promise = solveQ4WithRustWasm(request());
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    worker.emit("message", { data: { id: posted.id, ok: true, result: { contractVersion: 9 } } });
    await expect(promise).rejects.toThrow(/mismatched contract-v1/);
    expect(worker.terminated).toBe(false);
  });

  it("terminates the Worker and rejects pending requests on timeout", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const promise = solveQ4WithRustWasm(request(), { timeoutMs: 5 });
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    await expect(promise).rejects.toThrow(/timed out/);
    expect(worker.terminated).toBe(true);
  });

  it("applies maxRuntimeMs as a worker deadline and serializes solves to isolate timeouts", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    vi.useFakeTimers();
    const firstInput = request();
    firstInput.resourceLimits.maxRuntimeMs = 5;
    const first = solveQ4WithRustWasm(firstInput, { timeoutMs: 100 });
    const secondInput = request();
    secondInput.requestId = "rust-worker-second";
    const second = solveQ4WithRustWasm(secondInput, { timeoutMs: 100 });

    await Promise.resolve();
    const firstWorker = MockWorker.instances[0];
    expect(firstWorker).toBeDefined();
    await vi.advanceTimersByTimeAsync(5);
    await expect(first).rejects.toThrow(/timed out after 5 ms/);
    expect(firstWorker.terminated).toBe(true);

    await Promise.resolve();
    await Promise.resolve();
    expect(MockWorker.instances).toHaveLength(2);
    const secondWorker = MockWorker.instances[1];
    const posted = secondWorker.posted as { id: number };
    const response = result(secondInput);
    secondWorker.emit("message", { data: { id: posted.id, ok: true, result: response } });
    await expect(second).resolves.toEqual(response);
  });

  it("rejects browser timeout values that overflow the platform timer range", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    await expect(solveQ4WithRustWasm(request(), { timeoutMs: 2_147_483_648 }))
      .rejects.toThrow(/no greater than 2147483647 ms/);
    expect(MockWorker.instances).toHaveLength(0);
  });

  it("requires explicit B-bar for plane strain and validates the returned formulation", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    if (input.model.analysis.elementFamily !== "q4-2d") throw new Error("Expected Q4 test request.");
    input.model.analysis.formulation = "plane-strain";
    input.model.analysis.elementFormulation = "bbar";
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    const response = result(input);
    if (!response.results) throw new Error("Expected test result payload.");
    response.results.elementFormulation = "bbar";
    worker.emit("message", { data: { id: posted.id, ok: true, result: response } });
    await expect(promise).resolves.toEqual(response);
  });

  it("rejects ambiguous Rust plane strain without an explicit B-bar request", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    if (input.model.analysis.elementFamily !== "q4-2d") throw new Error("Expected Q4 test request.");
    input.model.analysis.formulation = "plane-strain";
    await expect(solveQ4WithRustWasm(input)).rejects.toThrow(/explicit elementFormulation 'bbar'/);
    expect(MockWorker.instances).toHaveLength(0);
  });

  it("rejects requests for non-Q4 families before creating a Worker", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    input.model = {
      ...input.model,
      analysis: { type: "linear-static", elementFamily: "truss-2d" },
      model: {
        nodes: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 1, y: 0 }],
        members: [{ id: "m", a: "a", b: "b", E: 1, A: 1 }],
        loads: [],
        supports: [{ node: "a", ux: true, uy: true }]
      }
    } as SolverRequest["model"];
    await expect(solveQ4WithRustWasm(input)).rejects.toThrow(/only q4-2d/);
    expect(MockWorker.instances).toHaveLength(0);
  });
});

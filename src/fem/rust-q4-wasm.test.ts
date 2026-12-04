import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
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
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: 100 }
  };
}

function result(requestValue = request()): SolverResultEnvelope {
  const g=1/Math.sqrt(3), points=[
    {xi:-g,eta:-g,x:0.2113248654,y:0.2113248654},{xi:-g,eta:g,x:0.2113248654,y:0.7886751346},
    {xi:g,eta:-g,x:0.7886751346,y:0.2113248654},{xi:g,eta:g,x:0.7886751346,y:0.7886751346}
  ];
  const stresses=points.map(p=>({entityId:"e1",location:"gauss-point" as const,position:{x:p.x,y:p.y},components:{xx:0,yy:0,zz:0,xy:0}}));
  const strains=points.map(()=>({entityId:"e1",location:"gauss-point" as const,components:{xx:0,yy:0,zz:0,xy:0}}));
  return {
    contractVersion:1,requestId:requestValue.requestId,modelId:requestValue.model.modelId,
    engine:{engineId:"rust-faer-q4",engineVersion:"0.1.0"},status:"completed",diagnostics:[],
    results:{
      elementFormulation:"standard",displacements:["n1","n2","n3","n4"].map(entityId=>({entityId,ux:0,uy:0})),
      reactions:["n1","n4"].map(entityId=>({entityId,rx:0,ry:0})),stresses,strains,
      elementResults:[{entityId:"e1",measure:1,integrationPoints:points.map(p=>({
        naturalCoordinates:{xi:p.xi,eta:p.eta},jacobianDeterminant:0.25,position:{x:p.x,y:p.y},
        stress:{xx:0,yy:0,zz:0,xy:0},strain:{xx:0,yy:0,zz:0,xy:0},equivalentStress:0
      }))}],
      strainEnergyJ:0,equilibrium:{
        forceResidualN:0,forceBalanceReferenceN:1,
        forceResidualComponentsN:{x:0,y:0},
        momentResidualNm:0,momentBalanceReferenceNm:1,
        momentBalance:{appliedMomentNm:0,nodalResidualMomentNm:0,residualNm:0},
        relativeForceImbalance:0,relativeMomentImbalance:0
      },
      solverDiagnostics:{
        matrixClass:requestValue.solverPreferences?.algorithm === "sparse-direct-lu" ? "unknown" : "spd",
        matrixClassBasis:requestValue.solverPreferences?.algorithm === "sparse-direct-lu" ? "unknown" : "factorization-observed",
        method:requestValue.solverPreferences?.algorithm === "sparse-direct-lu" ? "faer-sparse-lu" : "faer-sparse-llt",
        relativeResidual:0,absoluteResidual:0,runtimeMs:1,peakWasmLinearMemoryBytes:1_179_648,estimatedMemoryBytes:requestValue.solverPreferences?.algorithm === "sparse-direct-lu" ? 1_059_840 : 1_058_944,
        memoryEstimateMethod:"conservative-q4-preflight-estimate-v2",
        estimatedFactorNonzeros:requestValue.solverPreferences?.algorithm === "sparse-direct-lu" ? 16 : 10,
        inputMatrixNonzeros:requestValue.solverPreferences?.algorithm === "sparse-direct-lu" ? 16 : 10,
        estimatedFillRatio:1,
        fillEstimateMethod:"min-degree-symmetric-graph-simulation-v1",
        conditionEstimate1:1,
        conditionEstimateMethod:"hager-higham-1-norm-iterative-v1",
        converged:true}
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
  it("preserves camelCase edgeTractions and bodyForces across the TypeScript-to-Worker JSON boundary", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const q4Model = input.model.model as unknown as PlaneStressQ4Model;
    q4Model.edgeTractions = [
      { id: "right-edge-load", element: "e1", edge: 1, tx: 1_200, ty: 0 }
    ];
    q4Model.bodyForces = [
      { id: "gravity", element: "e1", bx: 0, by: -9.81 }
    ];
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number; requestJson: string };
    const dispatched = JSON.parse(posted.requestJson);
    expect(dispatched).toEqual(input);
    expect(dispatched.model.model.edgeTractions).toEqual([
      { id: "right-edge-load", element: "e1", edge: 1, tx: 1_200, ty: 0 }
    ]);
    expect(dispatched.model.model.bodyForces).toEqual([
      { id: "gravity", element: "e1", bx: 0, by: -9.81 }
    ]);
    expect(dispatched.model.model).not.toHaveProperty("edge_tractions");
    expect(dispatched.model.model).not.toHaveProperty("body_forces");
    input.model.model.nodes[0].id = "mutated-after-submit";
    expect(dispatched.model.model.nodes[0].id).toBe("n1");

    const response = result(input);
    worker.emit("message", { data: { id: posted.id, ok: true, result: response } });
    await expect(promise).resolves.toEqual(response);
    expect(worker.terminated).toBe(false);
  });

  it("accepts explicit sparse LU while refusing to label the matrix SPD", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    input.solverPreferences = { algorithm: "sparse-direct-lu" };
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    const response = result(input);
    worker.emit("message", { data: { id: posted.id, ok: true, result: response } });
    await expect(promise).resolves.toEqual(response);
    expect(response.results?.solverDiagnostics.matrixClass).toBe("unknown");
    expect(response.results?.solverDiagnostics.matrixClassBasis).toBe("unknown");
    expect(response.results?.solverDiagnostics.method).toBe("faer-sparse-lu");
  });

  it("rejects completed results above the compiled Rust Q4 working-set ceiling", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    if (input.model.analysis.elementFamily !== "q4-2d") {
      throw new Error("Expected a Q4 model for the memory-ceiling test.");
    }
    input.resourceLimits.maxDof = 10_000;
    const elementCount = 1_000;
    const q4Model = input.model.model as unknown as {
      nodes: Array<{ id: string; x: number; y: number }>;
      elements: Array<{ id: string; nodes: [string, string, string, string]; material: string }>;
    };
    q4Model.nodes = Array.from({ length: elementCount * 4 }, (_, index) => {
      const localNode = index % 4;
      const elementOffset = Math.floor(index / 4) * 2;
      const coordinates = [
        { x: elementOffset, y: 0 },
        { x: elementOffset + 1, y: 0 },
        { x: elementOffset + 1, y: 1 },
        { x: elementOffset, y: 1 }
      ];
      return { id: `n${index + 1}`, ...coordinates[localNode] };
    });
    q4Model.elements = Array.from({ length: elementCount }, (_, index) => {
      const firstNode = index * 4 + 1;
      const nodes: [string, string, string, string] = [
        `n${firstNode}`,
        `n${firstNode + 1}`,
        `n${firstNode + 2}`,
        `n${firstNode + 3}`
      ];
      return { id: `e${index + 1}`, nodes, material: "m1" };
    });
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    worker.emit("message", { data: { id: posted.id, ok: true, result: result(input) } });
    await expect(promise).rejects.toThrow(/compiled engine working-set ceiling/);
  });

  it("rejects missing or over-limit WASM linear-memory telemetry", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const missingPromise = solveQ4WithRustWasm(input);
    const missingRejection = expect(missingPromise).rejects.toThrow(/missing or invalid linear-memory high-water/);
    await Promise.resolve();
    const missingWorker = MockWorker.instances[0];
    if (!missingWorker) {
      await missingRejection;
      throw new Error("Expected a Rust Q4 Worker for the missing-memory diagnostic test.");
    }
    const missingPosted = missingWorker.posted as { id: number };
    const missing = result(input);
    if (!missing.results) throw new Error("Expected test result payload.");
    delete missing.results.solverDiagnostics.peakWasmLinearMemoryBytes;
    missingWorker.emit("message", { data: { id: missingPosted.id, ok: true, result: missing } });
    await missingRejection;
    expect(missingWorker.terminated).toBe(true);

    const overLimitPromise = solveQ4WithRustWasm(request());
    const overLimitRejection = expect(overLimitPromise).rejects.toThrow(/compiled 512 MiB ceiling/);
    await Promise.resolve();
    await Promise.resolve();
    const overLimitWorker = MockWorker.instances[1];
    if (!overLimitWorker) {
      await overLimitRejection;
      throw new Error("Expected a fresh queue slot for the over-limit WASM memory diagnostic test.");
    }
    const overLimitPosted = overLimitWorker.posted as { id: number };
    const overLimit = result();
    if (!overLimit.results) throw new Error("Expected test result payload.");
    overLimit.results.solverDiagnostics.peakWasmLinearMemoryBytes = 512 * 1024 * 1024 + 64 * 1024;
    overLimitWorker.emit("message", { data: { id: overLimitPosted.id, ok: true, result: overLimit } });
    await overLimitRejection;
  });

  it("verifies the reported memory estimate against the shared contract formula", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    const malformed = result(input);
    if (!malformed.results) throw new Error("Expected test result payload.");
    const estimatedMemoryBytes = malformed.results.solverDiagnostics.estimatedMemoryBytes;
    if (estimatedMemoryBytes === undefined) throw new Error("Expected an estimated memory diagnostic.");
    malformed.results.solverDiagnostics.estimatedMemoryBytes = estimatedMemoryBytes + 1;
    worker.emit("message", { data: { id: posted.id, ok: true, result: malformed } });
    await expect(promise).rejects.toThrow(/does not match the contract-v1 TypeScript estimate/);
  });

  it("rejects invalid sparse fill and condition-number diagnostics", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    const malformed = result(input);
    if (!malformed.results) throw new Error("Expected test result payload.");
    malformed.results.solverDiagnostics.estimatedFillRatio = 0.5;
    worker.emit("message", { data: { id: posted.id, ok: true, result: malformed } });
    await expect(promise).rejects.toThrow(/invalid sparse-solver diagnostics/);
  });

  it("enforces the default 384 MiB budget against measured WASM linear-memory high-water", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const promise = solveQ4WithRustWasm(input);
    const rejection = expect(promise).rejects.toThrow(/actual linear-memory high-water is above the effective maxMemoryBytes admission budget/);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    if (!worker) {
      await rejection;
      throw new Error("Expected a Rust Q4 Worker for the default memory-budget response test.");
    }
    const posted = worker.posted as { id: number };
    const overBudget = result(input);
    if (!overBudget.results) throw new Error("Expected result payload.");
    overBudget.results.solverDiagnostics.peakWasmLinearMemoryBytes = 400 * 1024 * 1024;
    worker.emit("message", { data: { id: posted.id, ok: true, result: overBudget } });
    await rejection;
  });
  it("rejects completed results above the requested memory budget", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    input.resourceLimits.maxMemoryBytes = 1_100_000;
    const promise = solveQ4WithRustWasm(input);
    const rejection = expect(promise).rejects.toThrow(/actual linear-memory high-water is above the effective maxMemoryBytes admission budget/);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    if (!worker) {
      await rejection;
      throw new Error("Expected a Rust Q4 Worker for the memory-budget response test.");
    }
    const posted = worker.posted as { id: number };
    worker.emit("message", { data: { id: posted.id, ok: true, result: result(input) } });
    await rejection;
  });

  it("recycles a Worker above the default memory budget before the next default-budget solve", async () => {\n    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);\n    const firstInput = request();\n    const firstPromise = solveQ4WithRustWasm(firstInput);\n    const firstRejection = expect(firstPromise).rejects.toThrow(/actual linear-memory high-water is above the effective maxMemoryBytes admission budget/);\n    await Promise.resolve();\n    const firstWorker = MockWorker.instances[0];\n    if (!firstWorker) {\n      await firstRejection;\n      throw new Error("Expected the first Rust Q4 Worker.");\n    }\n    const firstPosted = firstWorker.posted as { id: number };\n    const overBudget = result(firstInput);\n    if (!overBudget.results) throw new Error("Expected first result payload.");\n    overBudget.results.solverDiagnostics.peakWasmLinearMemoryBytes = 400 * 1024 * 1024;\n    firstWorker.emit("message", { data: { id: firstPosted.id, ok: true, result: overBudget } });\n    await firstRejection;\n\n    const secondInput = request();\n    secondInput.requestId = "rust-worker-default-budget-second";\n    const secondPromise = solveQ4WithRustWasm(secondInput);\n    const secondResolution = expect(secondPromise).resolves.toMatchObject({ status: "completed" });\n    await Promise.resolve();\n    const secondWorker = MockWorker.instances[1];\n    if (!secondWorker) {\n      await secondResolution;\n      throw new Error("Expected a fresh Worker after exceeding the default budget.");\n    }\n    expect(firstWorker.terminated).toBe(true);\n    const secondPosted = secondWorker.posted as { id: number };\n    secondWorker.emit("message", { data: { id: secondPosted.id, ok: true, result: result(secondInput) } });\n    await secondResolution;\n  });\n  it("recycles a Worker whose prior memory high-water exceeds the next request budget", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const firstInput = request();
    const firstPromise = solveQ4WithRustWasm(firstInput);
    const firstResolution = expect(firstPromise).resolves.toMatchObject({ status: "completed" });
    await Promise.resolve();
    const firstWorker = MockWorker.instances[0];
    if (!firstWorker) {
      await firstResolution;
      throw new Error("Expected the first Rust Q4 Worker.");
    }
    const firstPosted = firstWorker.posted as { id: number };
    const firstResult = result(firstInput);
    if (!firstResult.results) throw new Error("Expected first result payload.");
    firstResult.results.solverDiagnostics.peakWasmLinearMemoryBytes = 2 * 1024 * 1024;
    firstWorker.emit("message", { data: { id: firstPosted.id, ok: true, result: firstResult } });
    await firstResolution;

    const secondInput = request();
    secondInput.resourceLimits.maxMemoryBytes = 1_500_000;
    const secondPromise = solveQ4WithRustWasm(secondInput);
    const secondResolution = expect(secondPromise).resolves.toMatchObject({ status: "completed" });
    await Promise.resolve();
    await Promise.resolve();
    const secondWorker = MockWorker.instances[1];
    if (!secondWorker) {
      await secondResolution;
      throw new Error("Expected a fresh Rust Q4 Worker for the lower memory budget.");
    }
    expect(firstWorker.terminated).toBe(true);
    const secondPosted = secondWorker.posted as { id: number };
    secondWorker.emit("message", { data: { id: secondPosted.id, ok: true, result: result(secondInput) } });
    await secondResolution;
    expect(secondWorker.terminated).toBe(false);
  });

  it("rejects completed results above the requested runtime budget", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    input.resourceLimits.maxRuntimeMs = 600_000;
    const promise = solveQ4WithRustWasm(input);
    const rejection = expect(promise).rejects.toThrow(/above the requested maxRuntimeMs/);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    if (!worker) {
      await rejection;
      throw new Error("Expected a Rust Q4 Worker for the runtime-budget response test.");
    }
    const posted = worker.posted as { id: number };
    const slowResult = result(input);
    if (!slowResult.results) throw new Error("Expected test result payload.");
    slowResult.results.solverDiagnostics.runtimeMs = 600_001;
    worker.emit("message", { data: { id: posted.id, ok: true, result: slowResult } });
    await rejection;
  });

  it("cross-checks element geometry, Gauss-point fields and global equilibrium invariants", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const invalidCases: Array<{
      mutate: (response: SolverResultEnvelope) => void;
      message: RegExp;
    }> = [
      {
        mutate: response => { response.results!.elementResults![0].measure = 2; },
        message: /element measure is inconsistent with model geometry/
      },
      {
        mutate: response => { response.results!.elementResults![0].integrationPoints![0].position!.x += 0.1; },
        message: /integration-point position is inconsistent/
      },
      {
        mutate: response => { response.results!.elementResults![0].integrationPoints![0].equivalentStress = 1; },
        message: /equivalent stress is inconsistent/
      },
      {
        mutate: response => { response.results!.stresses![0].components.xx = 1; },
        message: /flattened stress values are inconsistent/
      },
      {
        mutate: response => { response.results!.equilibrium!.forceResidualN = 1; },
        message: /force residual norm is inconsistent/
      },
      {
        mutate: response => { response.results!.equilibrium!.relativeForceImbalance = 1.1; },
        message: /relative force imbalance is inconsistent/
      },
      {
        mutate: response => { response.results!.equilibrium!.forceBalanceReferenceN = 0; },
        message: /negative equilibrium norms/
      },
      {
        mutate: response => { response.results!.equilibrium!.momentBalance!.nodalResidualMomentNm = 1; },
        message: /moment residual is inconsistent/
      },
      {
        mutate: response => { response.results!.equilibrium!.relativeMomentImbalance = 1; },
        message: /relative moment imbalance is inconsistent/
      },
      {
        mutate: response => { response.results!.strainEnergyJ = -1; },
        message: /invalid strain energy/
      }
    ];

    for (const [index, invalidCase] of invalidCases.entries()) {
      const input = request();
      const promise = solveQ4WithRustWasm(input);
      const rejection = expect(promise).rejects.toThrow(invalidCase.message);
      await Promise.resolve();
      await Promise.resolve();
      const worker = MockWorker.instances[index];
      if (!worker) {
        await rejection;
        throw new Error(`Expected Worker instance ${index} for the result-invariant test.`);
      }
      const posted = worker.posted as { id: number };
      const malformed = result(input);
      invalidCase.mutate(malformed);
      worker.emit("message", { data: { id: posted.id, ok: true, result: malformed } });
      await rejection;
      expect(worker.terminated).toBe(true);
    }
  });

  it("rejects incomplete or non-finite completed result arrays", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    const malformed = result(input);
    if (!malformed.results) throw new Error("Expected test result payload.");
    malformed.results.displacements = [{ entityId: "missing-node", ux: 0, uy: 0 }];
    worker.emit("message", { data: { id: posted.id, ok: true, result: malformed } });
    await expect(promise).rejects.toThrow(/displacements/);
  });

  it("rejects incomplete Q4 integration-point output", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const input = request();
    const promise = solveQ4WithRustWasm(input);
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    const malformed = result(input);
    if (!malformed.results?.elementResults?.[0]?.integrationPoints) throw new Error("Expected integration-point test payload.");
    malformed.results.elementResults[0].integrationPoints.pop();
    worker.emit("message", { data: { id: posted.id, ok: true, result: malformed } });
    await expect(promise).rejects.toThrow(/exactly four integration points/);
  });

  it("rejects malformed or mismatched contract responses and quarantines the Worker", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const promise = solveQ4WithRustWasm(request());
    await Promise.resolve();
    const worker = MockWorker.instances[0];
    const posted = worker.posted as { id: number };
    worker.emit("message", { data: { id: posted.id, ok: true, result: { contractVersion: 9 } } });
    await expect(promise).rejects.toThrow(/mismatched contract-v1/);
    expect(worker.terminated).toBe(true);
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
    const firstRejection = expect(first).rejects.toThrow(/timed out after 5 ms/);
    await vi.advanceTimersByTimeAsync(5);
    await firstRejection;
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

  it("charges queue wait against maxRuntimeMs and never starts an expired queued Worker", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const firstInput = request();
    firstInput.resourceLimits.maxRuntimeMs = 100;
    const secondInput = request();
    secondInput.requestId = "rust-worker-queue-deadline";
    secondInput.resourceLimits.maxRuntimeMs = 5;

    const first = solveQ4WithRustWasm(firstInput);
    await Promise.resolve();
    await Promise.resolve();
    expect(MockWorker.instances).toHaveLength(1);

    const second = solveQ4WithRustWasm(secondInput);
    const secondRejection = expect(second).rejects.toThrow(/timed out after 5 ms while waiting in the execution queue/);
    await vi.advanceTimersByTimeAsync(5);
    await secondRejection;
    expect(MockWorker.instances).toHaveLength(1);

    const firstRejection = expect(first).rejects.toThrow(/disposed/);
    disposeRustQ4WasmWorker();
    await firstRejection;
    await Promise.resolve();
    expect(MockWorker.instances).toHaveLength(1);
  });

  it("bounds active and queued solves and recovers after disposal", async () => {
    vi.stubGlobal("Worker", MockWorker as unknown as typeof Worker);
    const firstInput = request();
    const secondInput = request();
    secondInput.requestId = "rust-worker-queued-2";
    const thirdInput = request();
    thirdInput.requestId = "rust-worker-queued-3";

    const first = solveQ4WithRustWasm(firstInput);
    const second = solveQ4WithRustWasm(secondInput);
    const third = solveQ4WithRustWasm(thirdInput);
    await Promise.resolve();
    const activeWorker = MockWorker.instances[0];
    expect(activeWorker).toBeDefined();

    const overflowInput = request();
    overflowInput.requestId = "rust-worker-overflow";
    await expect(solveQ4WithRustWasm(overflowInput))
      .rejects.toThrow(/queue is full.*1 active and 2 waiting/);

    const firstRejection = expect(first).rejects.toThrow(/disposed/);
    const secondRejection = expect(second).rejects.toThrow(/disposed before execution/);
    const thirdRejection = expect(third).rejects.toThrow(/disposed before execution/);
    disposeRustQ4WasmWorker();
    await Promise.all([firstRejection, secondRejection, thirdRejection]);
    expect(activeWorker.terminated).toBe(true);

    const recoveryInput = request();
    recoveryInput.requestId = "rust-worker-after-queue-drain";
    const recovery = solveQ4WithRustWasm(recoveryInput);
    await Promise.resolve();
    await Promise.resolve();
    const recoveryWorker = MockWorker.instances[1];
    const posted = recoveryWorker.posted as { id: number };
    recoveryWorker.emit("message", { data: { id: posted.id, ok: true, result: result(recoveryInput) } });
    await expect(recovery).resolves.toEqual(result(recoveryInput));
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

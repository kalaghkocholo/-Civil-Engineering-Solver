import type { PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D } from "../domain/model";
import type { PlaneStressCSTResult, CSTFormulation } from "./plane-stress-cst";
import type { PlaneStressQ4Result, Q4ElementFormulation } from "./plane-stress-q4";
import type { SparsePlaneStressQ4Result } from "./plane-stress-q4-sparse";
import type { SparsePlaneStressCSTResult } from "./plane-stress-cst-sparse";
import type { KirschConvergenceRow, PlateHoleBenchmarkOptions, PlateHoleBenchmarkDefinition, PlateHoleBenchmarkEvaluation } from "./benchmarks/plate-hole";
import type { Q4CantileverStudy } from "./benchmarks/q4-cantilever";
import type { Q8CantileverStudy } from "./benchmarks/q8-cantilever";
import type { Q4KirschOptions, Q4KirschConvergenceStudy, Q4KirschRecoveryRow } from "./benchmarks/q4-kirsch";
import type { KirschRecoveryConvergenceRow } from "./benchmarks/plate-hole";
import type { Q4ConvergenceLevelInput, Q4ConvergenceOptions, Q4MeshConvergenceStudy } from "./q4-mesh-convergence";
import type { Q8GlobalSolveResult } from "./q8-global";
import type { SolverRequest } from "./solver-contract";
import type { SolverExecution } from "./solver-orchestrator";
import type { SolverEngineSelectionOptions } from "./solver-registry";

export type SolverMethod = "dense" | "sparse";
export type Q4SolverMethod = SolverMethod | "sparse-direct";
export type Q4SparseOrdering = "natural" | "rcm" | "minimum-degree";
export type WorkspaceQ4SolveResult = PlaneStressQ4Result & {
  solver?: SparsePlaneStressQ4Result["solver"];
};
export type WorkspaceSolveResult = PlaneStressCSTResult & {
  solver?: SparsePlaneStressCSTResult["solver"];
};
export type KirschBenchmarkWorkerResult = {
  model: PlaneStressCSTModel;
  definition: PlateHoleBenchmarkDefinition;
  result: WorkspaceSolveResult;
  evaluation: PlateHoleBenchmarkEvaluation;
};

type WorkerTask =
  | { task: "solve"; model: PlaneStressCSTModel; method: SolverMethod; formulation: CSTFormulation }
  | { task: "solve-q4"; model: PlaneStressQ4Model; method: Q4SolverMethod; formulation: CSTFormulation; ordering?: Q4SparseOrdering; elementFormulation?: Q4ElementFormulation }
  | { task: "solve-q8"; model: Q8Model2D; formulation: CSTFormulation; options?: { integrationOrder?: 3 | 5; boundaryIntegrationOrder?: 3 | 5; ordering?: "natural" | "rcm" | "minimum-degree"; maxDof?: number; allowUncertainJacobian?: boolean } }
  | { task: "solve-contract"; request: SolverRequest; options?: SolverEngineSelectionOptions }
  | { task: "kirsch-study" }
  | { task: "kirsch-benchmark"; method: SolverMethod; options?: PlateHoleBenchmarkOptions }
  | { task: "q4-cantilever-study" }
  | { task: "q8-cantilever-study" }
  | { task: "q4-kirsch-study"; options?: Omit<Q4KirschOptions, "circumferentialDivisions" | "radialDivisions"> }
  | { task: "cst-recovery-study" }
  | { task: "q4-recovery-study" }
  | { task: "q4-mesh-convergence-study"; levels: Q4ConvergenceLevelInput[]; options: Q4ConvergenceOptions };
type WorkerRequest = WorkerTask & { id: number };
type WorkerResponse = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string };

let worker: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

function rejectPending(error: Error): void {
  for (const request of pending.values()) request.reject(error);
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
  instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (!request) return;
    pending.delete(response.id);
    if (response.ok) request.resolve(response.data);
    else request.reject(new Error(response.error));
  };
  instance.onerror = () => {
    rejectPending(new Error("FEM Web Worker stopped unexpectedly. Retry the analysis."));
    instance.terminate();
    if (worker === instance) worker = null;
  };
  worker = instance;
  return instance;
}

function requestWorker<T>(task: WorkerTask): Promise<T> {
  const instance = getWorker();
  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: value => resolve(value as T), reject });
    const request = { ...task, id } as WorkerRequest;
    try {
      instance.postMessage(request);
    } catch (cause) {
      pending.delete(id);
      reject(cause instanceof Error ? cause : new Error("Unable to send the FEM model to the worker."));
    }
  });
}

export function solveCST2DInWorker(
  model: PlaneStressCSTModel, formulation: CSTFormulation, method: SolverMethod
): Promise<WorkspaceSolveResult> {
  return requestWorker<WorkspaceSolveResult>({ task: "solve", model, formulation, method });
}

export function solveQ4_2DInWorker(model: PlaneStressQ4Model, formulation: CSTFormulation, method: Q4SolverMethod = "dense", ordering: Q4SparseOrdering = "rcm", elementFormulation: Q4ElementFormulation = "standard"): Promise<WorkspaceQ4SolveResult> {
  return requestWorker<WorkspaceQ4SolveResult>({ task: "solve-q4", model, formulation, method, ordering, elementFormulation });
}


export function solveQ8_2DInWorker(
  model: Q8Model2D,
  formulation: CSTFormulation = "plane-stress",
  options: {
    integrationOrder?: 3 | 5;
    boundaryIntegrationOrder?: 3 | 5;
    ordering?: "natural" | "rcm" | "minimum-degree";
    maxDof?: number;
    allowUncertainJacobian?: boolean;
  } = {}
): Promise<Q8GlobalSolveResult> {
  return requestWorker<Q8GlobalSolveResult>({ task: "solve-q8", model, formulation, options });
}

export function runKirschBenchmarkInWorker(
  method: SolverMethod, options?: PlateHoleBenchmarkOptions
): Promise<KirschBenchmarkWorkerResult> {
  return requestWorker<KirschBenchmarkWorkerResult>({ task: "kirsch-benchmark", method, options });
}

export function runKirschStudyInWorker(): Promise<KirschConvergenceRow[]> {
  return requestWorker<KirschConvergenceRow[]>({ task: "kirsch-study" });
}

export function runQ4CantileverStudyInWorker(): Promise<Q4CantileverStudy> {
  return requestWorker<Q4CantileverStudy>({ task: "q4-cantilever-study" });
}

export function runQ4KirschConvergenceStudyInWorker(
  options?: Omit<Q4KirschOptions, "circumferentialDivisions" | "radialDivisions">
): Promise<Q4KirschConvergenceStudy> {
  return requestWorker<Q4KirschConvergenceStudy>({ task: "q4-kirsch-study", options });
}

export function runCSTKirschRecoveryStudyInWorker(): Promise<KirschRecoveryConvergenceRow[]> {
  return requestWorker<KirschRecoveryConvergenceRow[]>({ task: "cst-recovery-study" });
}

export function runQ4KirschRecoveryStudyInWorker(): Promise<Q4KirschRecoveryRow[]> {
  return requestWorker<Q4KirschRecoveryRow[]>({ task: "q4-recovery-study" });
}

export function runQ4MeshConvergenceStudyInWorker(
  levels: Q4ConvergenceLevelInput[], options: Q4ConvergenceOptions
): Promise<Q4MeshConvergenceStudy> {
  return requestWorker<Q4MeshConvergenceStudy>({ task: "q4-mesh-convergence-study", levels, options });
}


/** Execute a versioned solver-contract request off the UI thread. */
export function executeSolverRequestInWorker(
  request: SolverRequest,
  options: SolverEngineSelectionOptions = {}
): Promise<SolverExecution> {
  return requestWorker<SolverExecution>({ task: "solve-contract", request, options });
}

/** Run the experimental Q8 analytical cantilever study off the UI thread. */
export function runQ8CantileverStudyInWorker(): Promise<Q8CantileverStudy> {
  return requestWorker<Q8CantileverStudy>({ task: "q8-cantilever-study" });
}

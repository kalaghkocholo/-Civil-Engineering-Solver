import type { Model, PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D } from "../domain/model";
import type { Result as TrussResult } from "../solver";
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
import type { S235DICImport } from "./datasets/s235-dic";
import type { S235SpatialCalibrationResult } from "./datasets/s235-calibration";
import type { S235RawDICMetrics } from "./datasets/s235-raw-validation";
import type { PlaneStressMaterial2D } from "../domain/model";
import { assessQ8MeshQuality } from "./q8-mesh-quality";
import type { SolverModelEnvelope, SolverRequest, SolverResultData, SolverResultEnvelope } from "./solver-contract";
import { validateTrussResult } from "./truss-result-validator";
import { SOLVER_CONTRACT_VERSION } from "./solver-contract";
import { assessQ4SolutionEquilibrium } from "./q4-solution-diagnostics";
import { assessCSTMeshQuality } from "./mesh-quality";
import { evaluateQ4ElementQuality, summarizeQ4MeshQuality } from "./q4-mesh-quality";
import type { Q4ElementState } from "./q4-element";
import type { SolverSelection } from "./solver-manager";
import type { SolverExecution } from "./solver-orchestrator";
import type { SolverEngineSelectionOptions } from "./solver-registry";

export type SolverMethod = "dense" | "sparse";
export type Q4SolverMethod = SolverMethod | "sparse-direct";
export type Q4SparseOrdering = "natural" | "rcm" | "minimum-degree";
export type WorkspaceQ4SolveResult = PlaneStressQ4Result & {
  solver?: SparsePlaneStressQ4Result["solver"];
  solverSelection?: SolverSelection;
  /** Original normalized Solver Contract request/result retained for common post-processing and audit. */
  contractModel?: SolverModelEnvelope;
  contractEnvelope?: SolverResultEnvelope;
};
export type WorkspaceSolveResult = PlaneStressCSTResult & {
  solver?: SparsePlaneStressCSTResult["solver"];
  solverSelection?: SolverSelection;
  /** Original normalized Solver Contract request/result retained for common post-processing and audit. */
  contractModel?: SolverModelEnvelope;
  contractEnvelope?: SolverResultEnvelope;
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
  | { task: "solve-contract"; request: SolverRequest; options?: SolverEngineSelectionOptions }
  | { task: "s235-spatial-calibration"; data: S235DICImport }
  | { task: "s235-raw-dic-comparison"; data: S235DICImport; displacement: Record<string, { ux: number; uy: number }>; material: PlaneStressMaterial2D; formulation: CSTFormulation }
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

export const DEFAULT_SOLVER_WORKER_TIMEOUT_MS = 120_000;

let worker: Worker | null = null;
let nextRequestId = 1;
type PendingWorkerRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
};
const pending = new Map<number, PendingWorkerRequest>();

function rejectPending(error: Error): void {
  const requests = [...pending.values()];
  pending.clear();
  for (const request of requests) {
    clearTimeout(request.timeout);
    request.reject(error);
  }
}

function terminateWorkerAndRejectPending(error: Error): void {
  const activeWorker = worker;
  worker = null;
  activeWorker?.terminate();
  rejectPending(error);
}

/** Terminate the shared worker and reject every in-flight request. Worker termination is the only reliable way to interrupt synchronous FEM kernels. */
export function cancelActiveSolverWorkerRequests(reason = "FEM operation cancelled by user."): void {
  if (!worker && pending.size === 0) return;
  terminateWorkerAndRejectPending(new Error(reason));
}

function getWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
  instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (!request) return;
    pending.delete(response.id);
    clearTimeout(request.timeout);
    if (response.ok) request.resolve(response.data);
    else request.reject(new Error(response.error));
  };
  instance.onerror = () => {
    if (worker === instance) worker = null;
    instance.terminate();
    rejectPending(new Error("FEM Web Worker stopped unexpectedly. Retry the analysis."));
  };
  worker = instance;
  return instance;
}

function requestWorker<T>(task: WorkerTask, timeoutMs = DEFAULT_SOLVER_WORKER_TIMEOUT_MS): Promise<T> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(new Error("FEM worker timeout must be a positive safe integer."));
  }
  const instance = getWorker();
  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (!pending.has(id)) return;
      const error = new Error(
        `FEM operation timed out after ${Math.ceil(timeoutMs / 1000)} seconds. `
        + "The shared worker was terminated and all active calculations were cancelled; retry with a smaller model."
      );
      terminateWorkerAndRejectPending(error);
    }, timeoutMs);
    pending.set(id, { resolve: value => resolve(value as T), reject, timeout });
    const request = { ...task, id } as WorkerRequest;
    try {
      instance.postMessage(request);
    } catch (cause) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(cause instanceof Error ? cause : new Error("Unable to send the FEM model to the worker."));
    }
  });
}

export function calibrateS235SpatialHoldoutInWorker(data: S235DICImport): Promise<S235SpatialCalibrationResult> {
  return requestWorker<S235SpatialCalibrationResult>({ task: "s235-spatial-calibration", data });
}

export function compareS235RawDICInWorker(
  data: S235DICImport,
  displacement: Record<string, { ux: number; uy: number }>,
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation
): Promise<S235RawDICMetrics> {
  return requestWorker<S235RawDICMetrics>({
    task: "s235-raw-dic-comparison", data, displacement, material, formulation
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


export type Q8SolverOptions = {
  integrationOrder?: 3 | 5; boundaryIntegrationOrder?: 3 | 5;
  ordering?: "natural" | "rcm" | "minimum-degree"; maxDof?: number; allowUncertainJacobian?: boolean; allowExperimental?: boolean;
};
export type Q8ContractSolveResult = Q8GlobalSolveResult & { contractResults: SolverResultData; contractModel: SolverModelEnvelope; contractEnvelope: SolverResultEnvelope };

/** Backward-compatible API; Q8 execution now crosses Solver Contract v1. */
export async function solveQ8_2DInWorker(
  model: Q8Model2D, formulation: CSTFormulation = "plane-stress", options: Q8SolverOptions = {}
): Promise<Q8GlobalSolveResult> {
  const { contractResults: _contractResults, ...legacyResult } = await solveQ8WithContractInWorker(model, formulation, options);
  return legacyResult;
}

let nextQ8ContractRequestId = 1;

/** Q8 execution through Solver Contract v1, retaining every 3x3 or 5x5 Gauss-point result. */
export async function solveQ8WithContractInWorker(
  model: Q8Model2D, formulation: CSTFormulation = "plane-stress", options: Q8SolverOptions = {}
): Promise<Q8ContractSolveResult> {
  const integrationOrder = options.integrationOrder ?? 3;
  const boundaryIntegrationOrder = options.boundaryIntegrationOrder ?? 3;
  const ordering = options.ordering ?? "rcm";
  const request: SolverRequest = {
    requestId: `q8-contract-${Date.now()}-${nextQ8ContractRequestId++}`,
    model: {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-continuum-model", units: "SI",
      analysis: {
        type: "linear-static", elementFamily: "q8-2d", formulation,
        integrationOrder, boundaryIntegrationOrder, allowUncertainJacobian: options.allowUncertainJacobian ?? false
      },
      model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: options.maxDof ?? 4000 },
    solverPreferences: { algorithm: "sparse-direct", ordering }
  };
  const execution = await executeSolverRequestInWorker(request, { allowExperimental: options.allowExperimental ?? false, engineId: "typescript-fem-continuum" });
  const envelope = execution.result;
  if (envelope.status !== "completed" || !envelope.results) {
    const messages = envelope.diagnostics.filter(item => item.severity === "error").map(item => item.message);
    throw new Error(messages.join(" ") || `Q8 solver contract execution ended with status ${envelope.status}.`);
  }
  return { ...restoreQ8GlobalSolveResult(model, envelope.results, integrationOrder), contractResults: envelope.results, contractModel: request.model, contractEnvelope: envelope };
}

export function restoreQ8GlobalSolveResult(
  model: Q8Model2D, data: SolverResultData, integrationOrder: 3 | 5 = 3
): Q8GlobalSolveResult {
  const finite = (value: number | undefined, label: string): number => {
    if (value === undefined || !Number.isFinite(value)) throw new Error(`Q8 contract result is missing finite ${label}.`);
    return value;
  };
  if (!data.displacements || data.displacements.length !== model.nodes.length
    || !data.reactions || data.reactions.length !== model.nodes.length || !data.equilibrium
    || !data.solverDiagnostics || !data.solverDetails || data.solverDetails.method !== "sparse-direct-cholesky"
    || !data.elementResults || data.elementResults.length !== model.elements.length) {
    throw new Error("Q8 contract result is incomplete: nodal, equilibrium, solver or integration-point data is missing.");
  }
  const expectedPoints = integrationOrder * integrationOrder;
  for (const element of model.elements) {
    const normalized = data.elementResults.find(item => item.entityId === element.id);
    if (!normalized || normalized.integrationPoints?.length !== expectedPoints) throw new Error(`Q8 result for ${element.id} must contain ${expectedPoints} integration points.`);
    finite(normalized.measure, `area for ${element.id}`);
    for (let i = 0; i < expectedPoints; i++) {
      const point = normalized.integrationPoints[i];
      finite(point.naturalCoordinates?.xi, `xi for ${element.id} point ${i + 1}`);
      finite(point.naturalCoordinates?.eta, `eta for ${element.id} point ${i + 1}`);
      finite(point.jacobianDeterminant, `Jacobian for ${element.id} point ${i + 1}`);
      finite(point.position?.x, `x position for ${element.id} point ${i + 1}`);
      finite(point.position?.y, `y position for ${element.id} point ${i + 1}`);
      finite(point.stress?.xx, `sigma-x for ${element.id} point ${i + 1}`);
      finite(point.stress?.yy, `sigma-y for ${element.id} point ${i + 1}`);
      finite(point.stress?.zz, `sigma-z for ${element.id} point ${i + 1}`);
      finite(point.stress?.xy, `tau-xy for ${element.id} point ${i + 1}`);
      finite(point.strain?.xx, `epsilon-x for ${element.id} point ${i + 1}`);
      finite(point.strain?.yy, `epsilon-y for ${element.id} point ${i + 1}`);
      finite(point.strain?.xy, `gamma-xy for ${element.id} point ${i + 1}`);
      finite(point.equivalentStress, `von Mises for ${element.id} point ${i + 1}`);
    }
  }
  const force = data.equilibrium.forceResidualComponentsN, moment = data.equilibrium.momentBalance;
  if (!force || !moment) throw new Error("Q8 contract result is missing force/moment balance components.");
  const nodalDofs = 2 * model.nodes.length;
  const dirichletConstrainedDofs = model.supports.reduce((sum, support) => sum + Number(support.ux !== null) + Number(support.uy !== null), 0);
  const solverDofs = nodalDofs - dirichletConstrainedDofs;
  return {
    displacement: Object.fromEntries(data.displacements.map(item => [item.entityId, { ux: item.ux, uy: item.uy }])),
    reactions: Object.fromEntries(data.reactions.map(item => [item.entityId, { rx: item.rx, ry: item.ry }])),
    solver: {
      method: "sparse-cholesky", relativeResidual: finite(data.solverDiagnostics.relativeResidual, "relative residual"),
      dimension: solverDofs, factorNonzeros: finite(data.solverDetails.factorNonzeros, "factor nonzeros")
    },
    forceBalance: {
      x: finite(force.x, "force residual X"), y: finite(force.y, "force residual Y"),
      resultant: finite(data.equilibrium.forceResidualN, "resultant force residual")
    },
    forceBalanceReference: finite(data.equilibrium.forceBalanceReferenceN, "force-balance reference"),
    relativeForceBalance: finite(data.equilibrium.relativeForceImbalance, "relative force balance"),
    momentBalance: {
      appliedMoment: finite(moment.appliedMomentNm, "applied moment"),
      nodalResidualMoment: finite(moment.nodalResidualMomentNm, "nodal residual moment"),
      residual: finite(moment.residualNm, "moment residual")
    },
    freeDofResidual: finite(data.solverDiagnostics.absoluteResidual, "absolute residual"),
    dofAccounting: { nodalDofs, dirichletConstrainedDofs, solverDofs },
    meshQuality: assessQ8MeshQuality(model)
  };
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


export class TrussSolverExecutionError extends Error {
  constructor(
    readonly request: SolverRequest,
    readonly envelope: SolverResultEnvelope,
    message: string,
  ) {
    super(message);
    this.name = "TrussSolverExecutionError";
  }
}

export type WorkspaceTrussSolveResult = TrussResult & {
  contractModel: SolverModelEnvelope;
  contractRequest: SolverRequest;
  contractEnvelope: SolverResultEnvelope;
};

let nextTrussContractRequestId = 1;

/** Truss workspace entry point through the same versioned Solver Registry as continuum workspaces. */
export async function solveTrussWithContractInWorker(
  model: Model,
  allowExperimental = false
): Promise<WorkspaceTrussSolveResult> {
  const requestId = `truss-workspace-${Date.now()}-${nextTrussContractRequestId++}`;
  const request: SolverRequest = {
    requestId,
    model: {
      contractVersion: SOLVER_CONTRACT_VERSION,
      modelId: "truss-workspace-model",
      modelRevisionId: requestId,
      units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" },
      model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: Math.max(1, 2 * model.nodes.length) }
  };
  const execution = await executeSolverRequestInWorker(request, {
    allowExperimental,
    engineId: "typescript-truss-dense"
  });
  const envelope = execution.result;
  if (envelope.status !== "completed" || !envelope.results) {
    const messages = envelope.diagnostics.filter(item => item.severity === "error").map(item => item.message);
    throw new TrussSolverExecutionError(
      request,
      envelope,
      messages.join(" ") || `Truss solver contract execution ended with status ${envelope.status}.`,
    );
  }
  return {
    ...restoreTrussWorkspaceResult(model, envelope.results, {
      requestId: request.requestId, modelId: request.model.modelId,
      modelRevisionId: request.model.modelRevisionId, resultRequestId: envelope.requestId,
      resultModelId: envelope.modelId, resultModelRevisionId: envelope.modelRevisionId,
      diagnostics: envelope.diagnostics
    }),
    contractModel: request.model,
    contractRequest: request,
    contractEnvelope: envelope
  };
}

export function restoreTrussWorkspaceResult(model: Model, data: SolverResultData, identity?: {
  requestId: string; modelId: string; modelRevisionId?: string;
  resultRequestId: string; resultModelId: string; resultModelRevisionId?: string;
  diagnostics: Array<{ code: string; severity: "info" | "warning" | "error"; message: string }>;
}): TrussResult {
  if (identity && (identity.requestId !== identity.resultRequestId || identity.modelId !== identity.resultModelId
    || identity.modelRevisionId !== identity.resultModelRevisionId)) {
    throw new Error("Truss contract result identity or model revision does not match the active request.");
  }
  const finite = (value: number | undefined, label: string): number => {
    if (value === undefined || !Number.isFinite(value)) throw new Error(`Truss contract result is missing finite ${label}.`);
    return value;
  };
  if (!data.displacements || data.displacements.length !== model.nodes.length
    || !data.reactions || data.reactions.length !== model.nodes.length
    || !data.stresses || data.stresses.length !== model.members.length
    || !data.equilibrium || !data.equilibrium.forceResidualComponentsN
    || !data.solverDiagnostics) {
    throw new Error("Truss contract result is incomplete: nodal, member-stress, equilibrium or solver data is missing.");
  }
  validateTrussResult(model, data, identity ? {
    requestId: identity.resultRequestId, modelId: identity.resultModelId,
    modelRevisionId: identity.resultModelRevisionId, status: "completed", diagnostics: identity.diagnostics
  } : undefined, identity ? {
    requestId: identity.requestId, modelId: identity.modelId, modelRevisionId: identity.modelRevisionId
  } : undefined, ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"]);
  const u = Object.fromEntries(data.displacements.map(item => [item.entityId, {
    ux: finite(item.ux, `UX at ${item.entityId}`), uy: finite(item.uy, `UY at ${item.entityId}`)
  }]));
  const reactions = Object.fromEntries(data.reactions.map(item => [item.entityId, {
    rx: finite(item.rx, `RX at ${item.entityId}`), ry: finite(item.ry, `RY at ${item.entityId}`)
  }]));
  const memberStress = new Map(data.stresses.map(item => [
    item.entityId, finite(item.components.xx, `axial stress for ${item.entityId}`)
      + finite(item.components.yy, `transverse stress component for ${item.entityId}`)
  ]));
  const stress = Object.fromEntries(model.members.map(member => {
    const value = memberStress.get(member.id);
    if (value === undefined) throw new Error(`Truss contract result is missing stress for member ${member.id}.`);
    return [member.id, value];
  }));
  const axialForce = Object.fromEntries(model.members.map(member => [member.id, stress[member.id] * member.A]));
  const maxDisplacement = Math.max(0, ...Object.values(u).map(value => Math.hypot(value.ux, value.uy)));
  return {
    u,
    reactions,
    stress,
    axialForce,
    maxDisplacement,
    freeDofResidual: finite(data.solverDiagnostics.absoluteResidual, "absolute residual"),
    forceBalance: {
      x: finite(data.equilibrium.forceResidualComponentsN.x, "force residual X"),
      y: finite(data.equilibrium.forceResidualComponentsN.y, "force residual Y"),
      resultant: finite(data.equilibrium.forceResidualN, "resultant force residual")
    }
  };
}

/** Execute a versioned solver-contract request off the UI thread. */
export function executeSolverRequestInWorker(
  request: SolverRequest,
  options: SolverEngineSelectionOptions = {}
): Promise<SolverExecution> {
  return requestWorker<SolverExecution>({ task: "solve-contract", request, options });
}

let nextCSTContractRequestId = 1;
let nextQ4ContractRequestId = 1;

/**
 * CST workspace entry point through Solver Contract v1.
 * Each triangle's constant-strain state is carried as one centroid integration-point
 * record and reconstructed for existing contour, recovery, diagnostics and reports.
 */
export async function solveCSTWithContractInWorker(
  model: PlaneStressCSTModel,
  formulation: CSTFormulation,
  method: SolverMethod,
  allowExperimental = false
): Promise<WorkspaceSolveResult> {
  const requestId = `cst-workspace-${Date.now()}-${nextCSTContractRequestId++}`;
  const dofCount = 2 * model.nodes.length;
  const request: SolverRequest = {
    requestId,
    model: {
      contractVersion: SOLVER_CONTRACT_VERSION,
      modelId: "cst-workspace-model",
      units: "SI",
      analysis: { type: "linear-static", elementFamily: "cst-2d", formulation },
      model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: Math.max(1, dofCount) },
    solverPreferences: { algorithm: method === "dense" ? "dense-direct" : "sparse-pcg" }
  };
  const execution = await executeSolverRequestInWorker(request, {
    allowExperimental,
    engineId: "typescript-fem-continuum"
  });
  const envelope = execution.result;
  if (envelope.status !== "completed" || !envelope.results) {
    const messages = envelope.diagnostics.filter(item => item.severity === "error").map(item => item.message);
    throw new Error(messages.join(" ") || `CST solver contract execution ended with status ${envelope.status}.`);
  }
  return { ...restoreCSTWorkspaceResult(model, envelope.results), contractModel: request.model, contractEnvelope: envelope };
}

export function restoreCSTWorkspaceResult(
  model: PlaneStressCSTModel,
  data: SolverResultData
): WorkspaceSolveResult {
  const requireFinite = (value: number | undefined, label: string): number => {
    if (value === undefined || !Number.isFinite(value)) throw new Error(`CST contract result is missing finite ${label}.`);
    return value;
  };
  if (!data.displacements || data.displacements.length !== model.nodes.length
    || !data.reactions || data.reactions.length !== model.nodes.length
    || !data.elementResults || data.elementResults.length !== model.elements.length
    || !data.equilibrium) {
    throw new Error("CST contract result is incomplete: displacement, reaction, element-state or equilibrium data is missing.");
  }
  const displacement = Object.fromEntries(data.displacements.map(item => [item.entityId, { ux: item.ux, uy: item.uy }]));
  const reactions = Object.fromEntries(data.reactions.map(item => [item.entityId, { rx: item.rx, ry: item.ry }]));
  if (model.nodes.some(node => !displacement[node.id] || !reactions[node.id])) {
    throw new Error("CST contract result is missing a nodal displacement or reaction.");
  }
  const elements: PlaneStressCSTResult["elements"] = {};
  for (const element of model.elements) {
    const normalized = data.elementResults.find(item => item.entityId === element.id);
    const point = normalized?.integrationPoints?.[0];
    if (!normalized || normalized.integrationPoints?.length !== 1 || !point) {
      throw new Error(`CST contract result must contain one constant-strain centroid state for element ${element.id}.`);
    }
    elements[element.id] = {
      area: requireFinite(normalized.measure, `area for ${element.id}`),
      strain: {
        ex: requireFinite(point.strain?.xx, `ex for ${element.id}`),
        ey: requireFinite(point.strain?.yy, `ey for ${element.id}`),
        gammaXY: requireFinite(point.strain?.xy, `gammaXY for ${element.id}`)
      },
      stress: {
        sx: requireFinite(point.stress?.xx, `sx for ${element.id}`),
        sy: requireFinite(point.stress?.yy, `sy for ${element.id}`),
        sz: requireFinite(point.stress?.zz, `sz for ${element.id}`),
        txy: requireFinite(point.stress?.xy, `txy for ${element.id}`)
      },
      vonMises: requireFinite(point.equivalentStress, `von Mises stress for ${element.id}`)
    };
  }
  const force = data.equilibrium.forceResidualComponentsN;
  const moment = data.equilibrium.momentBalance;
  if (!force || !moment) throw new Error("CST contract result is missing force or moment balance components.");
  const forceBalance = {
    x: requireFinite(force.x, "force residual X"),
    y: requireFinite(force.y, "force residual Y"),
    resultant: requireFinite(data.equilibrium.forceResidualN, "resultant force residual")
  };
  const momentBalance = {
    appliedMoment: requireFinite(moment.appliedMomentNm, "applied moment"),
    nodalResidualMoment: requireFinite(moment.nodalResidualMomentNm, "nodal residual moment"),
    residual: requireFinite(moment.residualNm, "moment residual")
  };
  const freeDofResidual = requireFinite(data.solverDiagnostics?.absoluteResidual, "absolute solver residual");
  const base = {
    displacement, reactions, elements, freeDofResidual, forceBalance, momentBalance,
    maxDisplacement: Math.max(0, ...Object.values(displacement).map(value => Math.hypot(value.ux, value.uy)))
  };
  const sparseSolver = data.solverDiagnostics.method === "jacobi-preconditioned-conjugate-gradient"
    ? {
        method: "jacobi-preconditioned-conjugate-gradient" as const,
        iterations: data.solverDiagnostics.iterations ?? 0,
        relativeResidual: requireFinite(data.solverDiagnostics.relativeResidual, "relative solver residual")
      }
    : undefined;
  assessCSTMeshQuality(model);
  return {
    ...base,
    ...(data.solverSelection ? { solverSelection: data.solverSelection as SolverSelection } : {}),
    ...(sparseSolver ? { solver: sparseSolver } : {})
  };
}

/**

/**
 * Q4 workspace entry point through Solver Contract v1.
 * It reconstructs the legacy workspace result from normalized, language-neutral data
 * so existing contour, recovery, diagnostics and reporting code remains unchanged.
 */
export async function solveQ4WithContractInWorker(
  model: PlaneStressQ4Model,
  formulation: CSTFormulation,
  method: Q4SolverMethod,
  ordering: Q4SparseOrdering,
  elementFormulation: Q4ElementFormulation,
  engineId: "typescript-fem-continuum" | "rust-faer-q4" = "typescript-fem-continuum",
  allowExperimental = false
): Promise<WorkspaceQ4SolveResult> {
  const requestId = `q4-workspace-${Date.now()}-${nextQ4ContractRequestId++}`;
  const dofCount = 2 * model.nodes.length;
  const algorithm = engineId === "rust-faer-q4" ? "sparse-direct"
    : method === "dense" ? "dense-direct"
      : method === "sparse-direct" ? "sparse-direct" : "sparse-pcg";
  const request: SolverRequest = {
    requestId,
    model: {
      contractVersion: SOLVER_CONTRACT_VERSION,
      modelId: "q4-workspace-model",
      units: "SI",
      analysis: {
        type: "linear-static",
        elementFamily: "q4-2d",
        formulation,
        elementFormulation
      },
      model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: Math.max(1, dofCount) },
    solverPreferences: {
      algorithm,
      ...(algorithm === "sparse-direct" && engineId !== "rust-faer-q4" ? { ordering } : {})
    }
  };
  const execution = await executeSolverRequestInWorker(request, {
    allowExperimental,
    engineId
  });
  const envelope = execution.result;
  if (envelope.status !== "completed" || !envelope.results) {
    const messages = envelope.diagnostics.filter(item => item.severity === "error").map(item => item.message);
    throw new Error(messages.join(" ") || `Q4 solver contract execution ended with status ${envelope.status}.`);
  }
  return { ...restoreQ4WorkspaceResult(model, envelope.results), contractModel: request.model, contractEnvelope: envelope };
}

export function restoreQ4WorkspaceResult(
  model: PlaneStressQ4Model,
  data: SolverResultData
): WorkspaceQ4SolveResult {
  const requireFinite = (value: number | undefined, label: string): number => {
    if (value === undefined || !Number.isFinite(value)) throw new Error(`Q4 contract result is missing finite ${label}.`);
    return value;
  };
  if (!data.displacements || !data.reactions || !data.elementResults
    || data.elementResults.length !== model.elements.length || !data.equilibrium) {
    throw new Error("Q4 contract result is incomplete: displacement, reaction, element-state or equilibrium data is missing.");
  }
  if (data.elementFormulation === "bbar") {
    throw new Error("B-bar Q4 results require a B-bar-aware workspace stress-recovery projection.");
  }
  const displacement = Object.fromEntries(data.displacements.map(item => [item.entityId, { ux: item.ux, uy: item.uy }]));
  // Reaction quantities are returned for constrained nodes only. The workspace
  // presents a complete nodal table, so assign zero reactions to unconstrained nodes.
  const reactionById = new Map(data.reactions.map(item => [item.entityId, { rx: item.rx, ry: item.ry }]));
  const reactions = Object.fromEntries(model.nodes.map(node => [
    node.id,
    reactionById.get(node.id) ?? { rx: 0, ry: 0 }
  ]));
  const elements: Record<string, Q4ElementState> = {};
  for (const element of model.elements) {
    const normalized = data.elementResults.find(item => item.entityId === element.id);
    if (!normalized || normalized.measure === undefined || !normalized.integrationPoints
      || normalized.integrationPoints.length !== 4) {
      throw new Error(`Q4 contract result is missing four Gauss-point states for element ${element.id}.`);
    }
    elements[element.id] = {
      area: requireFinite(normalized.measure, `area for ${element.id}`),
      integrationPoints: normalized.integrationPoints.map((point, index) => ({
        xi: requireFinite(point.naturalCoordinates?.xi, `xi for ${element.id} Gauss point ${index + 1}`),
        eta: requireFinite(point.naturalCoordinates?.eta, `eta for ${element.id} Gauss point ${index + 1}`),
        determinantJ: requireFinite(point.jacobianDeterminant, `Jacobian for ${element.id} Gauss point ${index + 1}`),
        strain: {
          ex: requireFinite(point.strain?.xx, `ex for ${element.id}`),
          ey: requireFinite(point.strain?.yy, `ey for ${element.id}`),
          gammaXY: requireFinite(point.strain?.xy, `gammaXY for ${element.id}`)
        },
        stress: {
          sx: requireFinite(point.stress?.xx, `sx for ${element.id}`),
          sy: requireFinite(point.stress?.yy, `sy for ${element.id}`),
          sz: requireFinite(point.stress?.zz, `sz for ${element.id}`),
          txy: requireFinite(point.stress?.xy, `txy for ${element.id}`)
        },
        vonMises: requireFinite(point.equivalentStress, `von Mises stress for ${element.id}`)
      }))
    };
  }
  const force = data.equilibrium.forceResidualComponentsN;
  const moment = data.equilibrium.momentBalance;
  if (!force || !moment) throw new Error("Q4 contract result is missing force or moment balance components.");
  const forceBalance = {
    x: requireFinite(force.x, "force residual X"),
    y: requireFinite(force.y, "force residual Y"),
    resultant: requireFinite(data.equilibrium.forceResidualN, "resultant force residual")
  };
  const momentBalance = {
    appliedMoment: requireFinite(moment.appliedMomentNm, "applied moment"),
    nodalResidualMoment: requireFinite(moment.nodalResidualMomentNm, "nodal residual moment"),
    residual: requireFinite(moment.residualNm, "moment residual")
  };
  const freeDofResidual = requireFinite(data.solverDiagnostics?.absoluteResidual, "absolute solver residual");
  const meshQuality = summarizeQ4MeshQuality(model.elements.map(element => {
    const nodes = element.nodes.map(id => model.nodes.find(node => node.id === id));
    if (nodes.some(node => !node)) throw new Error(`Q4 element ${element.id} references a missing node during result reconstruction.`);
    return evaluateQ4ElementQuality(element.id, nodes as [PlaneStressQ4Model["nodes"][number], PlaneStressQ4Model["nodes"][number], PlaneStressQ4Model["nodes"][number], PlaneStressQ4Model["nodes"][number]]);
  }));
  const resultBase = { displacement, reactions, elements, freeDofResidual, forceBalance, momentBalance, meshQuality };
  const supportDofs = model.supports.reduce((sum, support) =>
    sum + Number(support.ux !== null) + Number(support.uy !== null), 0);
  const nodalDofs = 2 * model.nodes.length;
  const solver = data.solverDetails as WorkspaceQ4SolveResult["solver"];
  return {
    ...resultBase,
    elementFormulation: data.elementFormulation ?? "standard",
    dofAccounting: {
      nodalDofs,
      mpcDependentDofs: 0,
      independentDofs: nodalDofs,
      dirichletConstrainedDofs: supportDofs,
      solverDofs: nodalDofs - supportDofs
    },
    maxDisplacement: Math.max(0, ...Object.values(displacement).map(value => Math.hypot(value.ux, value.uy))),
    solutionDiagnostics: assessQ4SolutionEquilibrium(model, resultBase),
    ...(data.solverSelection ? { solverSelection: data.solverSelection as SolverSelection } : {}),
    ...(solver ? { solver } : {})
  };
}

/** Run the experimental Q8 analytical cantilever study off the UI thread. */
export function runQ8CantileverStudyInWorker(): Promise<Q8CantileverStudy> {
  return requestWorker<Q8CantileverStudy>({ task: "q8-cantilever-study" });
}

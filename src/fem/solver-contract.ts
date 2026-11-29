/**
 * Language-neutral, versioned boundary for FEM engines.
 *
 * Canonical internal units are SI. Backend-specific classes must not cross this
 * boundary; adapters translate to/from these plain-data structures.
 */
import type {
  Model, PlaneStressCSTModel, PlaneStressQ4Model
} from "../domain/model";

export const SOLVER_CONTRACT_VERSION = 1 as const;

export type SolverAnalysis =
  | { type: "linear-static"; elementFamily: "truss-2d" }
  | { type: "linear-static"; elementFamily: "cst-2d"; formulation: "plane-stress" | "plane-strain" }
  | { type: "linear-static"; elementFamily: "q4-2d"; formulation: "plane-stress" | "plane-strain" };

export type SolverModelData =
  | { analysis: Extract<SolverAnalysis, { elementFamily: "truss-2d" }>; model: Model }
  | { analysis: Extract<SolverAnalysis, { elementFamily: "cst-2d" }>; model: PlaneStressCSTModel }
  | { analysis: Extract<SolverAnalysis, { elementFamily: "q4-2d" }>; model: PlaneStressQ4Model };

export type SolverModelEnvelope = SolverModelData & {
  contractVersion: typeof SOLVER_CONTRACT_VERSION;
  modelId: string;
  units: "SI";
};

export type SolverQuantityOfInterest =
  | "displacement" | "reaction" | "stress" | "strain" | "strain-energy" | "equilibrium";

export type SolverRequest = {
  requestId: string;
  model: SolverModelEnvelope;
  quantities: SolverQuantityOfInterest[];
  tolerances: {
    relativeResidual: number;
    absoluteResidual?: number;
    forceBalanceRelative: number;
  };
  resourceLimits: {
    maxDof: number;
    maxRuntimeMs?: number;
    maxMemoryBytes?: number;
  };
};

export type SolverMatrixClass = "spd" | "symmetric-indefinite" | "nonsymmetric" | "unknown";

export type SolverCapabilities = {
  engineId: string;
  engineVersion: string;
  contractVersions: number[];
  dimensions: number[];
  elementFamilies: Array<"truss-2d" | "cst-2d" | "q4-2d">;
  formulations: Array<"plane-stress" | "plane-strain">;
  analysisTypes: Array<"linear-static">;
  matrixClasses: SolverMatrixClass[];
  maxDof: number;
  experimental?: boolean;
};

export type SolverStressLocation = "gauss-point" | "extrapolated-nodal" | "recovered-nodal";
export type SolverStressValue = {
  entityId: string;
  location: SolverStressLocation;
  position: { x: number; y: number; z?: number };
  components: { xx: number; yy: number; zz?: number; xy: number; yz?: number; xz?: number };
};

export type SolverResultData = {
  displacements?: Array<{ entityId: string; ux: number; uy: number; uz?: number }>;
  reactions?: Array<{ entityId: string; rx: number; ry: number; rz?: number }>;
  stresses?: SolverStressValue[];
  strains?: Array<{ entityId: string; location: SolverStressLocation; components: Record<string, number> }>;
  strainEnergyJ?: number;
  equilibrium?: { forceResidualN: number; momentResidualNm?: number; relativeForceImbalance: number };
  solverDiagnostics: {
    matrixClass: SolverMatrixClass;
    method: string;
    relativeResidual: number;
    iterations?: number;
    runtimeMs: number;
    peakMemoryBytes?: number;
    converged: boolean;
    stopReason?: string;
  };
};

export type SolverResultEnvelope<T = SolverResultData> = {
  contractVersion: typeof SOLVER_CONTRACT_VERSION;
  requestId: string;
  modelId: string;
  engine: { engineId: string; engineVersion: string };
  status: "completed" | "failed" | "cancelled" | "resource-limit";
  results?: T;
  diagnostics: Array<{ code: string; severity: "info" | "warning" | "error"; message: string }>;
};

export interface SolverEngineAdapter {
  readonly capabilities: SolverCapabilities;
  solve(request: SolverRequest): Promise<SolverResultEnvelope>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const finitePositive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

export function validateSolverModelEnvelope(value: unknown): asserts value is SolverModelEnvelope {
  if (!isRecord(value) || value.contractVersion !== SOLVER_CONTRACT_VERSION
    || !nonEmpty(value.modelId) || value.units !== "SI" || !isRecord(value.analysis)
    || !isRecord(value.model)) {
    throw new Error("Solver model envelope is invalid or uses an unsupported contract version.");
  }
  const analysis = value.analysis;
  if (analysis.type !== "linear-static") throw new Error("Unsupported solver analysis type.");
  if (analysis.elementFamily === "truss-2d") {
    const model = value.model;
    if (!Array.isArray(model.nodes) || !Array.isArray(model.members)
      || !Array.isArray(model.loads) || !Array.isArray(model.supports)) {
      throw new Error("Truss model payload is incomplete.");
    }
    return;
  }
  if (analysis.elementFamily === "cst-2d" || analysis.elementFamily === "q4-2d") {
    if (analysis.formulation !== "plane-stress" && analysis.formulation !== "plane-strain") {
      throw new Error("Continuum solver model requires an explicit plane-stress or plane-strain formulation.");
    }
    const model = value.model;
    if (!Array.isArray(model.nodes) || !Array.isArray(model.materials)
      || !Array.isArray(model.elements) || !Array.isArray(model.loads)
      || !Array.isArray(model.supports)) {
      throw new Error("Continuum model payload is incomplete.");
    }
    const expectedNodes = analysis.elementFamily === "cst-2d" ? 3 : 4;
    if (model.elements.some(element => !isRecord(element) || !Array.isArray(element.nodes)
      || element.nodes.length !== expectedNodes)) {
      throw new Error(`${analysis.elementFamily} payload contains an element with invalid connectivity.`);
    }
    return;
  }
  throw new Error("Unsupported element family in solver model envelope.");
}

export function validateSolverRequest(value: unknown): asserts value is SolverRequest {
  if (!isRecord(value) || !nonEmpty(value.requestId) || !isRecord(value.model)
    || !Array.isArray(value.quantities) || value.quantities.length === 0
    || !isRecord(value.tolerances) || !isRecord(value.resourceLimits)) {
    throw new Error("Solver request is incomplete.");
  }
  validateSolverModelEnvelope(value.model);
  const allowed: SolverQuantityOfInterest[] = [
    "displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"
  ];
  if (value.quantities.some(item => !allowed.includes(item as SolverQuantityOfInterest))
    || new Set(value.quantities).size !== value.quantities.length) {
    throw new Error("Solver request quantities must be unique supported quantities of interest.");
  }
  if (!finitePositive(value.tolerances.relativeResidual)
    || (value.tolerances.absoluteResidual !== undefined && !finitePositive(value.tolerances.absoluteResidual))
    || !finitePositive(value.tolerances.forceBalanceRelative)
    || !Number.isInteger(value.resourceLimits.maxDof) || (value.resourceLimits.maxDof as number) < 1) {
    throw new Error("Solver request tolerances and resource limits must be finite and positive.");
  }
  for (const key of ["maxRuntimeMs", "maxMemoryBytes"] as const) {
    const limit = value.resourceLimits[key];
    if (limit !== undefined && (!Number.isInteger(limit) || (limit as number) < 1)) {
      throw new Error(`Solver request ${key} must be a positive integer when supplied.`);
    }
  }
}

export function isSolverRequestSupported(
  request: SolverRequest, capabilities: SolverCapabilities
): { supported: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const analysis = request.model.analysis;
  if (!capabilities.contractVersions.includes(request.model.contractVersion)) reasons.push("contract-version");
  if (!capabilities.analysisTypes.includes(analysis.type)) reasons.push("analysis-type");
  if (!capabilities.elementFamilies.includes(analysis.elementFamily)) reasons.push("element-family");
  if (analysis.elementFamily !== "truss-2d"
    && !capabilities.formulations.includes(analysis.formulation)) reasons.push("formulation");
  const dimension = 2;
  if (!capabilities.dimensions.includes(dimension)) reasons.push("dimension");
  const actualDof = 2 * request.model.model.nodes.length;
  if (actualDof > request.resourceLimits.maxDof) reasons.push("request-dof-budget");
  if (actualDof > capabilities.maxDof) reasons.push("engine-dof-capability");
  return { supported: reasons.length === 0, reasons };
}

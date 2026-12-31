/**
 * Language-neutral, versioned boundary for FEM engines.
 *
 * Canonical internal units are SI. Backend-specific classes must not cross this
 * boundary; adapters translate to/from these plain-data structures.
 */
import type {
  Model, PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D
} from "../domain/model";
import { assertSupportedTrussModel } from "../domain/truss-scope";

export const SOLVER_CONTRACT_VERSION = 1 as const;

export type SolverAnalysis =
  | { type: "linear-static"; elementFamily: "truss-2d" }
  | { type: "linear-static"; elementFamily: "cst-2d"; formulation: "plane-stress" | "plane-strain" }
  | { type: "linear-static"; elementFamily: "q4-2d"; formulation: "plane-stress" | "plane-strain"; elementFormulation?: "standard" | "pian-sumihara" | "eas5" | "bbar" | "auto" }
  | {
      type: "linear-static";
      elementFamily: "q8-2d";
      formulation: "plane-stress" | "plane-strain";
      integrationOrder?: 3 | 5;
      boundaryIntegrationOrder?: 3 | 5;
      allowUncertainJacobian?: boolean;
    };

export type SolverModelData =
  | { analysis: Extract<SolverAnalysis, { elementFamily: "truss-2d" }>; model: Model }
  | { analysis: Extract<SolverAnalysis, { elementFamily: "cst-2d" }>; model: PlaneStressCSTModel }
  | { analysis: Extract<SolverAnalysis, { elementFamily: "q4-2d" }>; model: PlaneStressQ4Model }
  | { analysis: Extract<SolverAnalysis, { elementFamily: "q8-2d" }>; model: Q8Model2D };

export type SolverModelEnvelope = SolverModelData & {
  contractVersion: typeof SOLVER_CONTRACT_VERSION;
  modelId: string;
  modelRevisionId?: string;
  units: "SI";
};

export type SolverQuantityOfInterest =
  | "displacement" | "reaction" | "stress" | "strain" | "strain-energy" | "equilibrium";

/** Engine-neutral resource admission summary shared by the continuum adapters. */
export type SolverResourceBudget = {
  algorithm?: string;
  totalDofs: number;
  estimatedWorkingSetBytes: number;
  configuredMaxDof: number;
  configuredMemoryBudgetBytes: number;
  dofWithinLimit: boolean;
  memoryWithinLimit: boolean;
  status: "within-budget" | "dof-limit" | "memory-limit" | "dof-and-memory-limit";
  estimateMethod: string;
};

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
  /** Optional, portable numerical preferences; engines may report when a preference is unsupported. */
  solverPreferences?: {
    algorithm: "automatic" | "dense-direct" | "sparse-pcg" | "sparse-direct" | "sparse-direct-lu";
    ordering?: "natural" | "rcm" | "minimum-degree";
  };
};

export type SolverMatrixClass = "spd" | "symmetric-indefinite" | "nonsymmetric" | "unknown";

/**
 * Basis for the reported matrix class. Formulation assumptions are not a
 * numerical certificate; stronger bases must only be reported when the
 * corresponding independent check has actually been performed.
 */
export type SolverMatrixClassBasis =
  | "formulation-assumption"
  | "factorization-observed"
  | "structural-verification"
  | "unknown";

export type SolverElementFamily = "truss-2d" | "cst-2d" | "q4-2d" | "q8-2d";
export type SolverNumericalAlgorithm = "dense-direct" | "sparse-pcg" | "sparse-direct" | "sparse-direct-lu";

export type SolverCapabilities = {
  engineId: string;
  engineVersion: string;
  contractVersions: number[];
  dimensions: number[];
  elementFamilies: Array<"truss-2d" | "cst-2d" | "q4-2d" | "q8-2d">;
  formulations: Array<"plane-stress" | "plane-strain">;
  /** Q4-specific strain-displacement formulations the engine can actually solve. */
  elementFormulations?: Array<"standard" | "pian-sumihara" | "eas5" | "bbar">;
  /** Explicit numerical algorithms supported per element family; omitted means no explicit algorithm is guaranteed. */
  solverAlgorithms?: Partial<Record<SolverElementFamily, SolverNumericalAlgorithm[]>>;
  analysisTypes: Array<"linear-static">;
  matrixClasses: SolverMatrixClass[];
  maxDof: number;
  quantities: SolverQuantityOfInterest[];
  maxRuntimeMs?: number;
  maxMemoryBytes?: number;
  experimental?: boolean;
};

export type SolverStressLocation = "gauss-point" | "extrapolated-nodal" | "recovered-nodal";
export type SolverStressValue = {
  entityId: string;
  location: SolverStressLocation;
  position: { x: number; y: number; z?: number };
  components: { xx: number; yy: number; zz?: number; xy: number; yz?: number; xz?: number };
};

export type SolverElementResult = {
  entityId: string;
  measure?: number;
  integrationPoints?: Array<{
    naturalCoordinates?: Record<string, number>;
    jacobianDeterminant?: number;
    position?: { x: number; y: number; z?: number };
    stress?: { xx: number; yy: number; zz?: number; xy: number };
    strain?: Record<string, number>;
    equivalentStress?: number;
  }>;
};

export type SolverResultData = {
  displacements?: Array<{ entityId: string; ux: number; uy: number; uz?: number }>;
  reactions?: Array<{ entityId: string; rx: number; ry: number; rz?: number }>;
  /** Axial member force for truss-2d results, retained independently from stress. */
  memberForces?: Array<{ entityId: string; axialForceN: number }>;
  stresses?: SolverStressValue[];
  strains?: Array<{ entityId: string; location: SolverStressLocation; components: Record<string, number> }>;
  elementResults?: SolverElementResult[];
  elementFormulation?: "standard" | "pian-sumihara" | "eas5" | "bbar";
  strainEnergyJ?: number;
  solverSelection?: {
    requestedBackend: "auto" | "dense" | "sparse";
    selectedBackend: "dense" | "sparse";
    dofCount: number;
    denseThreshold: number;
    reason: string;
    resourceBudget?: SolverResourceBudget;
  };
  solverDetails?: {
    method: "jacobi-preconditioned-conjugate-gradient" | "incomplete-cholesky-zero-fill-pcg" | "sparse-direct-cholesky";
    iterations: number;
    relativeResidual: number;
    preconditionerShift: number;
    factorNonzeros?: number;
    fillInNonzeros?: number;
    ordering?: "natural" | "rcm" | "minimum-degree" | "amd";
    requestedPreconditioner: "auto" | "jacobi" | "ichol0";
    fallbackReason: string | null;
  };
  equilibrium?: {
    forceResidualN: number;
    forceBalanceReferenceN?: number;
    forceResidualComponentsN?: { x: number; y: number };
    momentResidualNm?: number;
    momentBalance?: { appliedMomentNm: number; nodalResidualMomentNm: number; residualNm: number };
    momentBalanceReferenceNm?: number;
    relativeForceImbalance: number;
    relativeMomentImbalance?: number;
  };
  solverDiagnostics: {
    matrixClass: SolverMatrixClass;
    /** Optional in contract v1 for backward compatibility; built-in engines populate it. */
    matrixClassBasis?: SolverMatrixClassBasis;
    method: string;
    relativeResidual: number;
    absoluteResidual: number;
    iterations?: number;
    runtimeMs: number;
    peakMemoryBytes?: number;
    /** WASM linear-memory capacity after solve; high-water for this Worker instance. */
    peakWasmLinearMemoryBytes?: number;
    /** Conservative preflight working-set estimate; not measured process RSS. */
    estimatedMemoryBytes?: number;
    memoryEstimateMethod?: string;
    /** Graph-based structural estimate; not faer's measured factor storage. */
    estimatedFactorNonzeros?: number;
    inputMatrixNonzeros?: number;
    estimatedFillRatio?: number;
    fillEstimateMethod?: string;
    /** Iterative 1-norm condition estimate; not a rigorous bound. */
    conditionEstimate1?: number | null;
    conditionEstimateMethod?: string;
    conditionEstimate1Raw?: number | null;
    conditionEstimate1Scaled?: number | null;
    factorizationStatus?: "success" | "failed";
    maximumMemberDisplacementRatio?: number;
    maximumDisplacementOverShortestMember?: number;
    criticalMemberId?: string;
    converged: boolean;
    stopReason?: string;
  };
};

export type SolverResultEnvelope<T = SolverResultData> = {
  contractVersion: typeof SOLVER_CONTRACT_VERSION;
  requestId: string;
  modelId: string;
  modelRevisionId?: string;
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

const finiteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const validId = (value: unknown): value is string => nonEmpty(value);

function validateNodes(nodes: unknown, family: string): Set<string> {
  if (!Array.isArray(nodes) || nodes.length === 0) throw new Error(`${family} model requires at least one node.`);
  const ids = new Set<string>();
  for (const node of nodes) {
    if (!isRecord(node) || !validId(node.id) || !finiteNumber(node.x) || !finiteNumber(node.y)) {
      throw new Error(`${family} model contains a node with invalid ID or non-finite coordinates.`);
    }
    if (ids.has(node.id)) throw new Error(`${family} model contains duplicate node ID ${node.id}.`);
    ids.add(node.id);
  }
  return ids;
}

function validateTrussPayload(model: Record<string, unknown>): void {
  assertSupportedTrussModel(model);
  const nodeIds = validateNodes(model.nodes, "Truss");
  const nodeCoordinates = new Map((model.nodes as Array<{ id: string; x: number; y: number }>).map(node => [node.id, node]));
  if (!Array.isArray(model.members) || model.members.length === 0
    || !Array.isArray(model.loads) || !Array.isArray(model.supports)) {
    throw new Error("Truss model payload is incomplete.");
  }
  const memberIds = new Set<string>();
  for (const member of model.members) {
    if (!isRecord(member) || !validId(member.id) || !validId(member.a) || !validId(member.b)
      || member.a === member.b || !finitePositive(member.E) || !finitePositive(member.A)) {
      throw new Error("Truss member contains invalid connectivity or non-positive material/section properties.");
    }
    if (memberIds.has(member.id)) throw new Error(`Truss model contains duplicate member ID ${member.id}.`);
    if (!nodeIds.has(member.a) || !nodeIds.has(member.b)) throw new Error(`Truss member ${member.id} references a missing node.`);
    const a = nodeCoordinates.get(member.a)!;
    const b = nodeCoordinates.get(member.b)!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!Number.isFinite(length) || length <= 0) throw new Error(`Truss member ${member.id} has zero or non-finite length.`);
    memberIds.add(member.id);
  }
  const supportNodes = new Set<string>();
  for (const support of model.supports) {
    if (!isRecord(support) || !validId(support.node) || !nodeIds.has(support.node)
      || typeof support.ux !== "boolean" || typeof support.uy !== "boolean") {
      throw new Error("Truss support contains an invalid node reference or restraint flag.");
    }
    if (supportNodes.has(support.node)) throw new Error(`Truss model contains duplicate support for node ${support.node}.`);
    supportNodes.add(support.node);
  }
  for (const load of model.loads) {
    if (!isRecord(load) || !validId(load.node) || !nodeIds.has(load.node)
      || !finiteNumber(load.fx) || !finiteNumber(load.fy)) {
      throw new Error("Truss load contains an invalid node reference or non-finite force.");
    }
  }
}

function validateContinuumPayload(model: Record<string, unknown>, family: "cst-2d" | "q4-2d"): void {
  const nodeIds = validateNodes(model.nodes, family);
  const nodeCoordinates = new Map((model.nodes as Array<{ id: string; x: number; y: number }>).map(node => [node.id, node]));
  if (!Array.isArray(model.materials) || model.materials.length === 0
    || !Array.isArray(model.elements) || model.elements.length === 0
    || !Array.isArray(model.loads) || !Array.isArray(model.supports)) {
    throw new Error("Continuum model payload is incomplete.");
  }
  const materialIds = new Set<string>();
  for (const material of model.materials) {
    if (!isRecord(material) || !validId(material.id) || !finitePositive(material.E)
      || !finiteNumber(material.nu) || material.nu <= -1 || material.nu >= 0.5
      || !finitePositive(material.thickness)) {
      throw new Error("Continuum material requires a unique ID, E > 0, thickness > 0 and -1 < nu < 0.5.");
    }
    if (materialIds.has(material.id)) throw new Error(`Continuum model contains duplicate material ID ${material.id}.`);
    materialIds.add(material.id);
  }
  const expectedNodes = family === "cst-2d" ? 3 : 4;
  const elementIds = new Set<string>();
  for (const element of model.elements) {
    if (!isRecord(element) || !validId(element.id) || !Array.isArray(element.nodes)
      || element.nodes.length !== expectedNodes || element.nodes.some(id => !validId(id))
      || new Set(element.nodes).size !== expectedNodes || !validId(element.material)) {
      throw new Error(`${family} payload contains an element with invalid connectivity.`);
    }
    if (elementIds.has(element.id)) throw new Error(`Continuum model contains duplicate element ID ${element.id}.`);
    if (element.nodes.some(id => !nodeIds.has(id as string))) throw new Error(`Element ${element.id} references a missing node.`);
    if (!materialIds.has(element.material)) throw new Error(`Element ${element.id} references a missing material.`);
    const coordinates = (element.nodes as string[]).map(id => nodeCoordinates.get(id)!);
    if (family === "cst-2d") {
      const [a, b, c] = coordinates;
      const twiceArea = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (!Number.isFinite(twiceArea) || twiceArea === 0) {
        throw new Error(`CST element ${element.id} has zero or invalid area.`);
      }
    } else {
      const turns = coordinates.map((point, index) => {
        const next = coordinates[(index + 1) % 4];
        const after = coordinates[(index + 2) % 4];
        return (next.x - point.x) * (after.y - next.y) - (next.y - point.y) * (after.x - next.x);
      });
      if (turns.some(turn => !Number.isFinite(turn) || turn <= 0)) {
        throw new Error(`Q4 element ${element.id} must be a non-degenerate counter-clockwise quadrilateral.`);
      }
    }
    elementIds.add(element.id);
  }

  // Keep the Q4 topology contract aligned with the Rust adapter: every node
  // must belong to an element, edges must be manifold, and edge tractions may
  // target exterior edges only (never an internal element interface).
  const q4EdgeUse = new Map<string, number>();
  if (family === "q4-2d") {
    const attachedNodes = new Set<string>();
    const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;
    for (const element of model.elements as Array<{ nodes: string[] }>) {
      element.nodes.forEach(id => attachedNodes.add(id));
      for (const [a, b] of edgePairs) {
        const first = element.nodes[a], second = element.nodes[b];
        const key = [first, second].sort().join("|");
        q4EdgeUse.set(key, (q4EdgeUse.get(key) ?? 0) + 1);
      }
    }
    if (attachedNodes.size !== nodeIds.size) {
      throw new Error("Q4 model contains isolated nodes not attached to an element.");
    }
    if ([...q4EdgeUse.values()].some(count => count > 2)) {
      throw new Error("Q4 mesh contains a non-manifold edge shared by more than two elements.");
    }
  }

  const supportNodes = new Set<string>();
  for (const support of model.supports) {
    if (!isRecord(support) || !validId(support.node) || !nodeIds.has(support.node)
      || ![support.ux, support.uy].every(component => component === null || finiteNumber(component))) {
      throw new Error("Continuum support contains an invalid node reference or prescribed displacement.");
    }
    if (supportNodes.has(support.node)) throw new Error(`Continuum model contains duplicate support for node ${support.node}.`);
    supportNodes.add(support.node);
  }
  for (const load of model.loads) {
    if (!isRecord(load) || !validId(load.node) || !nodeIds.has(load.node)
      || !finiteNumber(load.fx) || !finiteNumber(load.fy)) {
      throw new Error("Continuum load contains an invalid node reference or non-finite force.");
    }
  }
  const validateElementActions = (
    key: "edgeTractions" | "bodyForces",
    fields: readonly string[],
    edgeMaximum?: number
  ) => {
    const actions = model[key];
    if (actions === undefined) return;
    if (!Array.isArray(actions)) throw new Error(`Continuum ${key} must be an array when supplied.`);
    const ids = new Set<string>();
    for (const action of actions) {
      if (!isRecord(action) || !validId(action.id) || !validId(action.element)
        || !elementIds.has(action.element)
        || fields.some(field => !finiteNumber(action[field]))) {
        throw new Error(`Continuum ${key} contains an invalid element reference or non-finite value.`);
      }
      if (ids.has(action.id)) throw new Error(`Continuum ${key} contains duplicate ID ${action.id}.`);
      if (edgeMaximum !== undefined
        && (!Number.isInteger(action.edge) || (action.edge as number) < 0 || (action.edge as number) > edgeMaximum)) {
        throw new Error(`Continuum edge traction contains an invalid edge index.`);
      }
      if (key === "edgeTractions" && family === "q4-2d") {
        const element = (model.elements as Array<{ id: string; nodes: string[] }>).find(item => item.id === action.element)!;
        const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;
        const [a, b] = edgePairs[action.edge as 0 | 1 | 2 | 3];
        const edgeKey = [element.nodes[a], element.nodes[b]].sort().join("|");
        if (q4EdgeUse.get(edgeKey) !== 1) {
          throw new Error("Q4 edge traction must target an exterior boundary edge.");
        }
      }
      ids.add(action.id);
    }
  };
  validateElementActions("edgeTractions", ["tx", "ty"], family === "cst-2d" ? 2 : 3);
  validateElementActions("bodyForces", ["bx", "by"]);
}


function validateQ8Payload(model: Record<string, unknown>): void {
  const nodeIds = validateNodes(model.nodes, "Q8");
  if (!Array.isArray(model.materials) || model.materials.length === 0
    || !Array.isArray(model.elements) || model.elements.length === 0
    || !Array.isArray(model.loads) || !Array.isArray(model.supports)) {
    throw new Error("Q8 model payload is incomplete.");
  }
  const materialIds = new Set<string>();
  for (const material of model.materials) {
    if (!isRecord(material) || !validId(material.id) || !finitePositive(material.E)
      || !finiteNumber(material.nu) || material.nu <= -1 || material.nu >= 0.5
      || !finitePositive(material.thickness)) {
      throw new Error("Q8 material requires a unique ID, E > 0, thickness > 0 and -1 < nu < 0.5.");
    }
    if (materialIds.has(material.id)) throw new Error(`Q8 model contains duplicate material ID ${material.id}.`);
    materialIds.add(material.id);
  }
  const elementIds = new Set<string>();
  const edgeUse = new Map<string, { count: number; midside: string; directions: string[] }>();
  const attached = new Set<string>();
  const edgeNodes = [[0, 1, 4], [1, 2, 5], [2, 3, 6], [3, 0, 7]] as const;
  for (const element of model.elements) {
    if (!isRecord(element) || !validId(element.id) || !Array.isArray(element.nodes)
      || element.nodes.length !== 8 || element.nodes.some(id => !validId(id))
      || new Set(element.nodes).size !== 8 || !validId(element.material)) {
      throw new Error("Q8 payload contains an element with invalid eight-node connectivity.");
    }
    if (elementIds.has(element.id)) throw new Error(`Q8 model contains duplicate element ID ${element.id}.`);
    if (!materialIds.has(element.material)) throw new Error(`Q8 element ${element.id} references a missing material.`);
    const ids = element.nodes as string[];
    for (const id of ids) {
      if (!nodeIds.has(id)) throw new Error(`Q8 element ${element.id} references a missing node.`);
      attached.add(id);
    }
    for (const [a, b, mid] of edgeNodes) {
      const first = ids[a], second = ids[b], middle = ids[mid];
      const key = [first, second].sort().join("|");
      const direction = `${first}->${second}`;
      const previous = edgeUse.get(key);
      if (previous) {
        if (previous.midside !== middle) throw new Error(`Q8 adjacent elements must share the same midside node on edge ${key}.`);
        if (previous.directions.includes(direction)) throw new Error(`Q8 adjacent elements have inconsistent orientation on shared edge ${key}.`);
        previous.count++;
        previous.directions.push(direction);
      } else edgeUse.set(key, { count: 1, midside: middle, directions: [direction] });
    }
    elementIds.add(element.id);
  }
  if (attached.size !== nodeIds.size) throw new Error("Q8 model contains isolated nodes not attached to an element.");
  if ([...edgeUse.values()].some(edge => edge.count > 2)) throw new Error("Q8 topology is non-manifold.");
  const supportNodes = new Set<string>();
  for (const support of model.supports) {
    if (!isRecord(support) || !validId(support.node) || !nodeIds.has(support.node)
      || ![support.ux, support.uy].every(component => component === null || finiteNumber(component))) {
      throw new Error("Q8 support contains an invalid node reference or prescribed displacement.");
    }
    if (supportNodes.has(support.node)) throw new Error(`Q8 model contains duplicate support for node ${support.node}.`);
    supportNodes.add(support.node);
  }
  for (const load of model.loads) {
    if (!isRecord(load) || !validId(load.node) || !nodeIds.has(load.node)
      || !finiteNumber(load.fx) || !finiteNumber(load.fy)) {
      throw new Error("Q8 nodal load contains an invalid node reference or non-finite force.");
    }
  }
  const validateActions = (key: "edgeTractions" | "edgePressures" | "bodyForces") => {
    const actions = model[key];
    if (actions === undefined) return;
    if (!Array.isArray(actions)) throw new Error(`Q8 ${key} must be an array when supplied.`);
    const ids = new Set<string>();
    for (const action of actions) {
      if (!isRecord(action) || !validId(action.id) || !validId(action.element)
        || !elementIds.has(action.element)) throw new Error(`Q8 ${key} contains an invalid element reference or ID.`);
      if (ids.has(action.id)) throw new Error(`Q8 ${key} contains duplicate ID ${action.id}.`);
      ids.add(action.id);
      if (key === "bodyForces") {
        if (!finiteNumber(action.bx) || !finiteNumber(action.by)) throw new Error("Q8 body force components must be finite.");
      } else {
        if (!Number.isInteger(action.edge) || (action.edge as number) < 0 || (action.edge as number) > 3) {
          throw new Error(`Q8 ${key} contains an invalid edge index.`);
        }
        const [a, b] = edgeNodes[action.edge as 0 | 1 | 2 | 3];
        const idsForElement = (model.elements as Array<{ id: string; nodes: string[] }>).find(item => item.id === action.element)!.nodes;
        const edgeKey = [idsForElement[a], idsForElement[b]].sort().join("|");
        if (edgeUse.get(edgeKey)?.count !== 1) throw new Error(`Q8 ${key} must target an exterior boundary edge.`);
        if (key === "edgeTractions" && (!finiteNumber(action.tx) || !finiteNumber(action.ty))) {
          throw new Error("Q8 edge traction components must be finite.");
        }
        if (key === "edgePressures" && !finiteNumber(action.pressure)) {
          throw new Error("Q8 edge pressure must be finite.");
        }
      }
    }
  };
  validateActions("edgeTractions");
  validateActions("edgePressures");
  validateActions("bodyForces");
}

export type SolverModelScopeAssessment = {
  status: "implemented-case-bounded" | "experimental" | "unsupported" | "invalid";
  analysisType?: string;
  elementFamily?: string;
  dimension?: number;
  formulation?: string;
  reasons: string[];
  message: string;
};

/**
 * Classifies requested physics before payload validation or solver dispatch.
 * This is a scope gate, not a claim that a supported case is validated for design.
 */
export function assessSolverModelScope(value: unknown): SolverModelScopeAssessment {
  if (!isRecord(value) || !isRecord(value.analysis)) {
    return { status: "invalid", reasons: ["missing-analysis-definition"],
      message: "The model does not contain a valid analysis definition." };
  }
  const analysis = value.analysis;
  const analysisType = typeof analysis.type === "string" ? analysis.type : undefined;
  const elementFamily = typeof analysis.elementFamily === "string" ? analysis.elementFamily : undefined;
  const formulation = typeof analysis.formulation === "string" ? analysis.formulation : undefined;
  const explicitDimension = analysis.dimension ?? analysis.spatialDimension;
  const inferredDimension = elementFamily?.endsWith("-3d") ? 3 : elementFamily?.endsWith("-2d") ? 2 : undefined;
  const dimension = typeof explicitDimension === "number" ? explicitDimension : inferredDimension;
  const reasons: string[] = [];

  if (!analysisType) reasons.push("missing-analysis-type");
  else if (analysisType !== "linear-static") reasons.push(`analysis-type-not-supported:${analysisType}`);

  const supportedFamilies = new Set(["truss-2d", "cst-2d", "q4-2d", "q8-2d"]);
  if (!elementFamily) reasons.push("missing-element-family");
  else if (!supportedFamilies.has(elementFamily)) reasons.push(`element-family-not-supported:${elementFamily}`);

  if (dimension !== undefined && dimension !== 2) reasons.push(`spatial-dimension-not-supported:${dimension}d`);
  if (["cst-2d", "q4-2d", "q8-2d"].includes(elementFamily ?? "")
    && formulation !== "plane-stress" && formulation !== "plane-strain") {
    reasons.push("continuum-formulation-must-be-plane-stress-or-plane-strain");
  }
  if (elementFamily === "q4-2d" && analysis.elementFormulation === "bbar"
    && formulation !== "plane-strain") reasons.push("q4-bbar-is-plane-strain-only");

  if (reasons.length > 0) {
    return {
      status: analysisType && elementFamily ? "unsupported" : "invalid",
      ...(analysisType ? { analysisType } : {}),
      ...(elementFamily ? { elementFamily } : {}),
      ...(dimension !== undefined ? { dimension } : {}),
      ...(formulation ? { formulation } : {}),
      reasons,
      message: "The requested analysis is outside Civil's currently declared solver scope or is missing a required physical definition. No numerical solve should be started."
    };
  }

  const experimental = elementFamily === "q8-2d"
    || (elementFamily === "q4-2d" && ["eas5", "pian-sumihara", "bbar"].includes(String(analysis.elementFormulation ?? "")));
  return {
    status: experimental ? "experimental" : "implemented-case-bounded",
    analysisType, elementFamily, dimension: 2,
    ...(formulation ? { formulation } : {}),
    reasons: experimental ? ["experimental-formulation-or-element-family"] : [],
    message: experimental
      ? "The analysis family is implemented only as an experimental/research capability; it requires explicit opt-in and does not imply qualification for engineering design."
      : "The analysis family exists for bounded, documented cases. Engine eligibility, numerical diagnostics and intended-use evidence must still be checked."
  };
}

export function validateSolverModelEnvelope(value: unknown): asserts value is SolverModelEnvelope {
  if (!isRecord(value) || value.contractVersion !== SOLVER_CONTRACT_VERSION
    || !nonEmpty(value.modelId) || (value.modelRevisionId !== undefined && !nonEmpty(value.modelRevisionId))
    || value.units !== "SI" || !isRecord(value.analysis)
    || !isRecord(value.model)) {
    throw new Error("Solver model envelope is invalid or uses an unsupported contract version.");
  }
  const analysis = value.analysis;
  if (analysis.type !== "linear-static") throw new Error("Unsupported solver analysis type.");
  if (analysis.elementFamily === "q4-2d" && analysis.elementFormulation !== undefined
    && !["standard", "pian-sumihara", "eas5", "bbar", "auto"].includes(String(analysis.elementFormulation))) {
    throw new Error("Q4 element formulation must be standard, pian-sumihara, eas5, bbar or auto.");
  }
  if (analysis.elementFamily === "truss-2d") {
    validateTrussPayload(value.model);
    return;
  }
  if (analysis.elementFamily === "cst-2d" || analysis.elementFamily === "q4-2d" || analysis.elementFamily === "q8-2d") {
    if (analysis.formulation !== "plane-stress" && analysis.formulation !== "plane-strain") {
      throw new Error("Continuum solver model requires an explicit plane-stress or plane-strain formulation.");
    }
    if (analysis.elementFamily === "q4-2d" && analysis.elementFormulation === "bbar"
      && analysis.formulation !== "plane-strain") {
      throw new Error("Q4 B-bar formulation is available only for plane-strain analysis.");
    }
    if (analysis.elementFamily === "q8-2d") {
      if (analysis.integrationOrder !== undefined && analysis.integrationOrder !== 3 && analysis.integrationOrder !== 5) throw new Error("Q8 integration order must be 3 or 5.");
      if (analysis.boundaryIntegrationOrder !== undefined && analysis.boundaryIntegrationOrder !== 3 && analysis.boundaryIntegrationOrder !== 5) throw new Error("Q8 boundary integration order must be 3 or 5.");
      if (analysis.allowUncertainJacobian !== undefined && typeof analysis.allowUncertainJacobian !== "boolean") throw new Error("Q8 uncertain-Jacobian override must be boolean.");
      validateQ8Payload(value.model);
    } else validateContinuumPayload(value.model, analysis.elementFamily);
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
  if (!finitePositive(value.tolerances.relativeResidual) || value.tolerances.relativeResidual >= 1
    || (value.tolerances.absoluteResidual !== undefined && !finitePositive(value.tolerances.absoluteResidual))
    || !finitePositive(value.tolerances.forceBalanceRelative) || value.tolerances.forceBalanceRelative >= 1
    || !Number.isSafeInteger(value.resourceLimits.maxDof) || (value.resourceLimits.maxDof as number) < 1) {
    throw new Error("Solver request relative residual and force-balance tolerances must be finite and in (0, 1); absolute tolerance and resource limits must be finite and positive.");
  }
  for (const key of ["maxRuntimeMs", "maxMemoryBytes"] as const) {
    const limit = value.resourceLimits[key];
    if (limit !== undefined && (!Number.isSafeInteger(limit) || (limit as number) < 1)) {
      throw new Error(`Solver request ${key} must be a positive integer when supplied.`);
    }
  }
  if (value.solverPreferences !== undefined) {
    const preferences = value.solverPreferences;
    if (!isRecord(preferences)
      || !["automatic", "dense-direct", "sparse-pcg", "sparse-direct", "sparse-direct-lu"].includes(String(preferences.algorithm))
      || (preferences.ordering !== undefined
        && !["natural", "rcm", "minimum-degree"].includes(String(preferences.ordering)))) {
      throw new Error("Solver preferences contain an unsupported algorithm or sparse ordering.");
    }
    if (preferences.ordering !== undefined && preferences.algorithm !== "sparse-direct") {
      throw new Error("Sparse ordering preferences apply only to sparse-direct Q4 or Q8 solves.");
    }
    const family = value.model.analysis.elementFamily;
    if (family !== "q4-2d" && family !== "cst-2d" && family !== "q8-2d"
      && (preferences.algorithm !== "automatic" || preferences.ordering !== undefined)) {
      throw new Error("Explicit solver algorithm preferences are currently supported only for CST, Q4 and Q8 continuum requests.");
    }
    if (family === "cst-2d" && (preferences.algorithm === "sparse-direct" || preferences.algorithm === "sparse-direct-lu")) {
      throw new Error("CST currently supports dense-direct and sparse-pcg preferences; sparse-direct is not supported.");
    }
    if (preferences.algorithm === "sparse-direct-lu" && family !== "q4-2d") {
      throw new Error("Sparse LU is currently available only for explicit Rust Q4 evaluations.");
    }
    if (family === "q8-2d" && preferences.algorithm !== "automatic" && preferences.algorithm !== "sparse-direct") {
      throw new Error("Q8 currently supports sparse-direct Cholesky only; dense-direct, sparse-pcg and sparse LU are unsupported.");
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
  if (analysis.elementFamily === "q4-2d") {
    const requestedElementFormulation = analysis.elementFormulation ?? "standard";
    if (requestedElementFormulation !== "auto") {
      if (requestedElementFormulation === "bbar" && !capabilities.elementFormulations?.includes("bbar")) {
        reasons.push("element-formulation:bbar");
      } else if (capabilities.elementFormulations
        && !capabilities.elementFormulations.includes(requestedElementFormulation)) {
        reasons.push(`element-formulation:${requestedElementFormulation}`);
      }
    }
  }
  const requestedAlgorithm = request.solverPreferences?.algorithm;
  if (requestedAlgorithm && requestedAlgorithm !== "automatic") {
    const declaredAlgorithms = capabilities.solverAlgorithms?.[analysis.elementFamily] ?? [];
    if (!declaredAlgorithms.includes(requestedAlgorithm)) reasons.push(`solver-algorithm:${requestedAlgorithm}`);
  }
  const dimension = 2;
  if (!capabilities.dimensions.includes(dimension)) reasons.push("dimension");
  const actualDof = 2 * request.model.model.nodes.length;
  if (actualDof > request.resourceLimits.maxDof) reasons.push("request-dof-budget");
  if (actualDof > capabilities.maxDof) reasons.push("engine-dof-capability");
  for (const quantity of request.quantities) {
    if (!capabilities.quantities.includes(quantity)) reasons.push(`quantity:${quantity}`);
  }
  if (request.resourceLimits.maxRuntimeMs !== undefined
    && (capabilities.maxRuntimeMs === undefined || request.resourceLimits.maxRuntimeMs > capabilities.maxRuntimeMs)) {
    reasons.push("runtime-budget-unsupported");
  }
  if (request.resourceLimits.maxMemoryBytes !== undefined
    && (capabilities.maxMemoryBytes === undefined || request.resourceLimits.maxMemoryBytes > capabilities.maxMemoryBytes)) {
    reasons.push("memory-budget-unsupported");
  }
  return { supported: reasons.length === 0, reasons };
}

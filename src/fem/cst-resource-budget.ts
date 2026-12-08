import type { PlaneStressCSTModel } from "../domain/model";

export const CST_DEFAULT_WORKING_SET_BUDGET_BYTES = 384 * 1024 * 1024;

export type CSTResourceStatus = "within-budget" | "dof-limit" | "memory-limit" | "dof-and-memory-limit";

export type CSTResourceBudget = {
  algorithm: "sparse-pcg";
  totalDofs: number;
  estimatedNonzerosUpperBound: number;
  estimatedWorkingSetBytes: number;
  configuredMaxDof: number;
  configuredMemoryBudgetBytes: number;
  dofWithinLimit: boolean;
  memoryWithinLimit: boolean;
  status: CSTResourceStatus;
  estimateMethod: "typescript-cst-map-pcg-working-set-upper-bound-v1";
};

function safeProduct(a: number, b: number, label: string): number {
  const value = a * b;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("CST resource estimate overflow: " + label + ".");
  return value;
}

function safeSum(values: number[], label: string): number {
  const value = values.reduce((sum, item) => sum + item, 0);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("CST resource estimate overflow: " + label + ".");
  return value;
}

/**
 * Conservative admission estimate for the TypeScript CST PCG implementation.
 * It accounts for the full-DOF row Maps retained during assembly/solution,
 * element recovery records, model-index Maps, result objects and PCG vectors.
 * The 224-byte sparse-entry allowance is deliberately conservative for JS Map
 * overhead; this is not a measured V8 heap guarantee.
 */
export function estimateTypeScriptCSTPcgWorkingSetBytes(
  nodeCount: number,
  elementCount: number,
  totalDofs: number,
  loadCount = 0,
  supportCount = 0,
  edgeTractionCount = 0,
  bodyForceCount = 0
): { bytes: number; nonzerosUpperBound: number } {
  const counts = [nodeCount, elementCount, totalDofs, loadCount, supportCount, edgeTractionCount, bodyForceCount];
  if (!counts.every(Number.isSafeInteger) || nodeCount < 1 || elementCount < 1 || totalDofs !== 2 * nodeCount
    || counts.slice(3).some(value => value < 0)) {
    throw new Error("CST resource estimate requires positive consistent model counts.");
  }
  const square = safeProduct(totalDofs, totalDofs, "global stiffness capacity");
  const nonzerosUpperBound = Math.min(square, safeProduct(elementCount, 36, "element stiffness contributions"));
  const bytes = safeSum([
    24 * 1024 * 1024,
    safeProduct(nodeCount, 1024, "node maps and result objects"),
    safeProduct(elementCount, 8192, "element matrices and recovery records"),
    safeProduct(totalDofs, 256, "DOF maps and PCG vectors"),
    safeProduct(nonzerosUpperBound, 224, "Map-based sparse stiffness entries"),
    safeProduct(loadCount, 256, "nodal load records"),
    safeProduct(supportCount, 256, "support and prescribed-DOF records"),
    safeProduct(edgeTractionCount, 512, "edge traction records"),
    safeProduct(bodyForceCount, 384, "body-force records")
  ], "TypeScript CST PCG working set");
  return { bytes, nonzerosUpperBound };
}

export function assessCSTResourceBudget(
  model: Pick<PlaneStressCSTModel, "nodes" | "elements" | "loads" | "supports" | "edgeTractions" | "bodyForces">,
  options: { maxDof?: number; maxMemoryBytes?: number } = {}
): CSTResourceBudget {
  const maxDof = options.maxDof ?? 10_000;
  const maxMemoryBytes = options.maxMemoryBytes ?? CST_DEFAULT_WORKING_SET_BUDGET_BYTES;
  if (!Number.isSafeInteger(maxDof) || maxDof < 1 || !Number.isSafeInteger(maxMemoryBytes) || maxMemoryBytes < 1) {
    throw new Error("CST resource limits must be positive safe integers.");
  }
  const nodeCount = model.nodes.length;
  const elementCount = model.elements.length;
  const totalDofs = safeProduct(nodeCount, 2, "total DOFs");
  const estimate = estimateTypeScriptCSTPcgWorkingSetBytes(
    nodeCount, elementCount, totalDofs,
    model.loads.length, model.supports.length,
    model.edgeTractions?.length ?? 0, model.bodyForces?.length ?? 0
  );
  const dofWithinLimit = totalDofs <= maxDof;
  const memoryWithinLimit = estimate.bytes <= maxMemoryBytes;
  const status: CSTResourceStatus = dofWithinLimit
    ? memoryWithinLimit ? "within-budget" : "memory-limit"
    : memoryWithinLimit ? "dof-limit" : "dof-and-memory-limit";
  return {
    algorithm: "sparse-pcg",
    totalDofs,
    estimatedNonzerosUpperBound: estimate.nonzerosUpperBound,
    estimatedWorkingSetBytes: estimate.bytes,
    configuredMaxDof: maxDof,
    configuredMemoryBudgetBytes: maxMemoryBytes,
    dofWithinLimit,
    memoryWithinLimit,
    status,
    estimateMethod: "typescript-cst-map-pcg-working-set-upper-bound-v1"
  };
}

export class CSTResourceLimitError extends Error {
  readonly code = "cst-resource-limit";
  constructor(readonly budget: CSTResourceBudget) {
    const reasons = [
      !budget.dofWithinLimit
        ? "total DOFs " + budget.totalDofs + " exceed sparse CST limit " + budget.configuredMaxDof
        : undefined,
      !budget.memoryWithinLimit
        ? "estimated working set " + budget.estimatedWorkingSetBytes + " bytes exceeds memory budget " + budget.configuredMemoryBudgetBytes + " bytes"
        : undefined
    ].filter(Boolean);
    super("CST resource preflight rejected the solve before sparse matrix assembly: " + reasons.join("; ") + ".");
    this.name = "CSTResourceLimitError";
  }
}

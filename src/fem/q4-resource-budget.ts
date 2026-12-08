/**
 * Algorithm-aware Q4 preflight resource assessment.
 *
 * Estimates are conservative admission-control estimates, not measurements of
 * browser heap, native RSS, or actual factor storage. Runtime telemetry remains
 * a separate post-solve signal where the backend exposes it.
 */
export const Q4_DEFAULT_WORKING_SET_BUDGET_BYTES = 384 * 1024 * 1024;
export const Q4_DEFAULT_MAX_TOTAL_DOF = 10_000;
export const Q4_DEFAULT_MAX_DIRECT_DOF = 2_000;
export const Q4_DEFAULT_MAX_DENSE_DOF = 300;
export const Q4_WASM_LINEAR_MEMORY_CEILING_BYTES = 512 * 1024 * 1024;

export type Q4ResourceAlgorithm =
  | "dense-direct"
  | "sparse-pcg"
  | "typescript-sparse-direct-llt"
  | "sparse-direct-llt"
  | "sparse-direct-lu";

export type Q4ResourceBudget = {
  algorithm: Q4ResourceAlgorithm;
  totalDofs: number;
  freeDofUpperBound: number;
  nodeCount: number;
  elementCount: number;
  estimatedInputNonzerosUpperBound: number;
  estimatedFactorNonzerosUpperBound: number;
  estimatedWorkingSetBytes: number;
  configuredMemoryBudgetBytes: number;
  configuredMaxDof: number;
  configuredMaxFreeDof: number | null;
  dofWithinLimit: boolean;
  totalDofWithinLimit: boolean;
  freeDofWithinLimit: boolean;
  memoryWithinLimit: boolean;
  status: "within-budget" | "dof-limit" | "memory-limit" | "dof-and-memory-limit";
  estimateMethod: string;
  measurementCoverage: "preflight-only" | "preflight-plus-wasm-linear-memory-after-solve";
};

export type Q4ResourceBudgetOptions = {
  maxDof?: number;
  maxFreeDof?: number;
  maxMemoryBytes?: number;
  measurementCoverage?: Q4ResourceBudget["measurementCoverage"];
  hangingNodeConstraints?: Array<{ slaveNodeId: string; masterNodeIds: [string, string] }>;
};

function safeInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Q4 resource estimate overflowed while computing ${label}.`);
  }
  return value;
}

function safeProduct(a: number, b: number, label: string): number {
  return safeInteger(a * b, label);
}

function safeSum(values: number[], label: string): number {
  return safeInteger(values.reduce((sum, value) => sum + value, 0), label);
}

/**
 * Conservative TypeScript sparse-PCG estimate. The 320-byte per local
 * stiffness contribution allowance accounts for simultaneous sparse assembly,
 * transformed/reduced maps, IC(0) factor and column traversal structures.
 * It intentionally uses 64 local contributions per Q4 element as an upper
 * bound; shared-node duplicates make the actual unique pattern smaller.
 */
export function estimateTypeScriptQ4PcgWorkingSetBytes(
  nodeCount: number,
  elementCount: number,
  totalDofs = safeProduct(nodeCount, 2, "total DOFs"),
  freeDofUpperBound = totalDofs,
  transformedContributionUpperBound = safeProduct(elementCount, 64, "element stiffness contributions"),
  transformationTermCount = totalDofs
): { bytes: number; inputNonzerosUpperBound: number; factorNonzerosUpperBound: number } {
  if (![nodeCount, elementCount, totalDofs, freeDofUpperBound].every(Number.isSafeInteger)
    || nodeCount < 1 || elementCount < 1 || totalDofs < 1
    || freeDofUpperBound < 1 || freeDofUpperBound > totalDofs) {
    throw new Error("Q4 PCG resource estimate requires positive, consistent integer model counts.");
  }
  if (!Number.isSafeInteger(transformedContributionUpperBound) || transformedContributionUpperBound < 1
    || !Number.isSafeInteger(transformationTermCount) || transformationTermCount < totalDofs) {
    throw new Error("Q4 PCG resource estimate received invalid MPC transformation bounds.");
  }
  const square = safeProduct(freeDofUpperBound, freeDofUpperBound, "reduced matrix capacity");
  const inputNonzerosUpperBound = Math.min(square, transformedContributionUpperBound);
  const bytes = safeSum([
    8 * 1024 * 1024,
    safeProduct(nodeCount, 1024, "node storage"),
    safeProduct(elementCount, 4096, "element and recovery storage"),
    safeProduct(totalDofs, 256, "DOF vectors and maps"),
    safeProduct(transformationTermCount, 48, "MPC transformation storage"),
    safeProduct(inputNonzerosUpperBound, 320, "sparse PCG matrix/factor storage")
  ], "TypeScript sparse-PCG working set");
  return { bytes, inputNonzerosUpperBound, factorNonzerosUpperBound: inputNonzerosUpperBound };
}

/** Conservative upper bound for the TypeScript Map-based sparse Cholesky workspace.
 *
 * The factorization simultaneously retains the assembled/reduced input, a
 * permuted copy, a Schur-complement work matrix and the lower factor. Since
 * fill can approach a dense lower triangle, the estimate charges 192 bytes
 * per possible factor entry plus input-pattern, MPC, mesh and vector storage.
 * This is an admission heuristic, not a measured V8 heap guarantee.
 */
export function estimateTypeScriptQ4SparseDirectWorkingSetBytes(
  nodeCount: number,
  elementCount: number,
  totalDofs: number,
  freeDofUpperBound: number,
  transformedContributionUpperBound = safeProduct(elementCount, 64, "element stiffness contributions"),
  transformationTermCount = totalDofs
): { bytes: number; inputNonzerosUpperBound: number; factorNonzerosUpperBound: number } {
  if (![nodeCount, elementCount, totalDofs, freeDofUpperBound].every(Number.isSafeInteger)
    || nodeCount < 1 || elementCount < 1 || totalDofs < 1
    || freeDofUpperBound < 1 || freeDofUpperBound > totalDofs
    || !Number.isSafeInteger(transformedContributionUpperBound) || transformedContributionUpperBound < 1
    || !Number.isSafeInteger(transformationTermCount) || transformationTermCount < totalDofs) {
    throw new Error("TypeScript Q4 sparse-direct estimate requires positive, consistent integer model counts.");
  }
  const square = safeProduct(freeDofUpperBound, freeDofUpperBound, "reduced direct matrix capacity");
  const inputNonzerosUpperBound = Math.min(square, transformedContributionUpperBound);
  const factorNonzerosUpperBound = safeProduct(
    freeDofUpperBound, freeDofUpperBound + 1, "TypeScript sparse Cholesky factor capacity"
  ) / 2;
  const bytes = safeSum([
    24 * 1024 * 1024,
    safeProduct(nodeCount, 1024, "node storage"),
    safeProduct(elementCount, 4096, "element and recovery storage"),
    safeProduct(totalDofs, 256, "DOF vectors and maps"),
    safeProduct(transformationTermCount, 48, "MPC transformation storage"),
    safeProduct(inputNonzerosUpperBound, 96, "sparse input and permuted matrix storage"),
    safeProduct(factorNonzerosUpperBound, 192, "Map-based Cholesky fill workspace")
  ], "TypeScript sparse-direct working set");
  return { bytes, inputNonzerosUpperBound, factorNonzerosUpperBound };
}

/** Matches the Rust contract's conservative algorithm-aware v2 preflight formula. */
export function estimateRustQ4WorkingSetBytes(
  nodeCount: number,
  elementCount: number,
  algorithm: "sparse-direct-llt" | "sparse-direct-lu"
): number {
  if (![nodeCount, elementCount].every(Number.isSafeInteger)
    || nodeCount < 1 || elementCount < 1) {
    throw new Error("Rust Q4 resource estimate requires positive integer node and element counts.");
  }
  const dofs = safeProduct(nodeCount, 2, "Rust total DOFs");
  const factorEntries = algorithm === "sparse-direct-llt"
    ? safeProduct(dofs, dofs + 1, "Rust LLT triangular factor entries") / 2
    : safeProduct(dofs, dofs, "Rust LU factor entries");
  return safeSum([
    1_048_576,
    safeProduct(factorEntries, 32, "Rust factor allowance"),
    safeProduct(elementCount, 4096, "Rust local assembly allowance"),
    safeProduct(dofs, 256, "Rust DOF storage"),
    safeProduct(nodeCount, 512, "Rust node storage"),
    safeProduct(elementCount, 1024, "Rust element storage")
  ], "Rust Q4 working set");
}

function estimateQ4MpcExpansionBounds(
  model: { nodes: Array<{ id: string }>; elements: Array<{ nodes: string[] }> },
  constraints: Array<{ slaveNodeId: string; masterNodeIds: [string, string] }>
): { transformationTermCount: number; transformedContributionUpperBound: number } {
  const nodeIds = new Set(model.nodes.map(node => node.id));
  const slaveMasters = new Map<string, [string, string]>();
  for (const constraint of constraints) {
    const [masterA, masterB] = constraint.masterNodeIds;
    if (!nodeIds.has(constraint.slaveNodeId) || !nodeIds.has(masterA) || !nodeIds.has(masterB)
      || masterA === masterB || constraint.slaveNodeId === masterA || constraint.slaveNodeId === masterB
      || slaveMasters.has(constraint.slaveNodeId)) {
      throw new Error("Q4 resource preflight found an invalid or duplicate hanging-node MPC.");
    }
    slaveMasters.set(constraint.slaveNodeId, [masterA, masterB]);
  }
  const cache = new Map<string, number>();
  const resolving = new Set<string>();
  const expand = (rootNodeId: string): number => {
    const known = cache.get(rootNodeId);
    if (known !== undefined) return known;
    const stack: Array<{ nodeId: string; exit: boolean }> = [{ nodeId: rootNodeId, exit: false }];
    while (stack.length > 0) {
      const frame = stack.pop();
      if (!frame) continue;
      if (cache.has(frame.nodeId)) continue;
      const masters = slaveMasters.get(frame.nodeId);
      if (!masters) {
        cache.set(frame.nodeId, 1);
        continue;
      }
      if (frame.exit) {
        const first = cache.get(masters[0]);
        const second = cache.get(masters[1]);
        if (first === undefined || second === undefined) {
          throw new Error("Q4 resource preflight could not resolve the hanging-node MPC dependency graph.");
        }
        cache.set(frame.nodeId, safeSum([first, second], "MPC expansion terms"));
        resolving.delete(frame.nodeId);
        continue;
      }
      if (resolving.has(frame.nodeId)) {
        throw new Error("Q4 resource preflight found a cyclic hanging-node MPC graph.");
      }
      resolving.add(frame.nodeId);
      stack.push({ nodeId: frame.nodeId, exit: true });
      for (let index = masters.length - 1; index >= 0; index--) {
        const masterId = masters[index];
        if (resolving.has(masterId)) {
          throw new Error("Q4 resource preflight found a cyclic hanging-node MPC graph.");
        }
        if (!cache.has(masterId)) stack.push({ nodeId: masterId, exit: false });
      }
    }
    const result = cache.get(rootNodeId);
    if (result === undefined) throw new Error("Q4 resource preflight failed to resolve an MPC expansion count.");
    return result;
  };
  let transformationTermCount = 0;
  for (const node of model.nodes) {
    transformationTermCount = safeSum([
      transformationTermCount, safeProduct(expand(node.id), 2, "node MPC displacement terms")
    ], "global MPC transformation terms");
  }
  let transformedContributionUpperBound = 0;
  for (const element of model.elements) {
    if (!Array.isArray(element.nodes) || element.nodes.length !== 4) {
      throw new Error("Q4 resource preflight requires four-node element connectivity.");
    }
    const localTerms = element.nodes.reduce((sum, nodeId) =>
      safeSum([sum, safeProduct(expand(nodeId), 2, "element MPC displacement terms")], "element MPC terms"), 0);
    transformedContributionUpperBound = safeSum([
      transformedContributionUpperBound, safeProduct(localTerms, localTerms, "MPC-transformed element stiffness contributions")
    ], "global MPC-transformed stiffness contributions");
  }
  return { transformationTermCount, transformedContributionUpperBound };
}

export function assessQ4ResourceBudget(
  model: { nodes: Array<{ id: string }>; elements: Array<{ nodes: string[] }>; supports?: Array<{ node: string; ux?: number | null; uy?: number | null }> },
  algorithm: Q4ResourceAlgorithm,
  options: Q4ResourceBudgetOptions = {}
): Q4ResourceBudget {
  const nodeCount = model.nodes.length;
  const elementCount = model.elements.length;
  if (!Number.isSafeInteger(nodeCount) || !Number.isSafeInteger(elementCount)
    || nodeCount < 1 || elementCount < 1) {
    throw new Error("Q4 resource assessment requires a non-empty node and element collection.");
  }
  const totalDofs = safeProduct(nodeCount, 2, "total DOFs");
  const prescribedDofKeys = new Set<string>();
  for (const support of model.supports ?? []) {
    if (support.ux !== null && support.ux !== undefined) prescribedDofKeys.add(support.node + ":ux");
    if (support.uy !== null && support.uy !== undefined) prescribedDofKeys.add(support.node + ":uy");
  }
  const prescribedDofs = prescribedDofKeys.size;
  // A prescribed slave DOF does not independently reduce the MPC system
  // dimension. When MPCs are present, retain total DOFs as the safe upper bound.
  const freeDofUpperBound = (options.hangingNodeConstraints?.length ?? 0) > 0
    ? totalDofs : Math.max(1, totalDofs - prescribedDofs);
  const configuredMaxDof = options.maxDof ?? Q4_DEFAULT_MAX_TOTAL_DOF;
  const configuredMaxFreeDof = options.maxFreeDof ?? null;
  const configuredMemoryBudgetBytes = options.maxMemoryBytes ?? Q4_DEFAULT_WORKING_SET_BUDGET_BYTES;
  if (!Number.isSafeInteger(configuredMaxDof) || configuredMaxDof < 1
    || (configuredMaxFreeDof !== null && (!Number.isSafeInteger(configuredMaxFreeDof) || configuredMaxFreeDof < 1))
    || !Number.isSafeInteger(configuredMemoryBudgetBytes) || configuredMemoryBudgetBytes < 1) {
    throw new Error("Q4 resource limits must be positive safe integers.");
  }

  let estimatedWorkingSetBytes: number;
  let estimatedInputNonzerosUpperBound: number;
  let estimatedFactorNonzerosUpperBound: number;
  let estimateMethod: string;
  if (algorithm === "sparse-pcg") {
    const mpcBounds = estimateQ4MpcExpansionBounds(model, options.hangingNodeConstraints ?? []);
    const estimate = estimateTypeScriptQ4PcgWorkingSetBytes(
      nodeCount, elementCount, totalDofs, freeDofUpperBound,
      mpcBounds.transformedContributionUpperBound, mpcBounds.transformationTermCount
    );
    estimatedWorkingSetBytes = estimate.bytes;
    estimatedInputNonzerosUpperBound = estimate.inputNonzerosUpperBound;
    estimatedFactorNonzerosUpperBound = estimate.factorNonzerosUpperBound;
    estimateMethod = "typescript-q4-sparse-pcg-conservative-pattern-upper-bound-v1";
  } else if (algorithm === "typescript-sparse-direct-llt") {
    const mpcBounds = estimateQ4MpcExpansionBounds(model, options.hangingNodeConstraints ?? []);
    const estimate = estimateTypeScriptQ4SparseDirectWorkingSetBytes(
      nodeCount, elementCount, totalDofs, freeDofUpperBound,
      mpcBounds.transformedContributionUpperBound, mpcBounds.transformationTermCount
    );
    estimatedWorkingSetBytes = estimate.bytes;
    estimatedInputNonzerosUpperBound = estimate.inputNonzerosUpperBound;
    estimatedFactorNonzerosUpperBound = estimate.factorNonzerosUpperBound;
    estimateMethod = "typescript-q4-map-based-sparse-cholesky-full-fill-upper-bound-v1";
  } else if (algorithm === "sparse-direct-llt" || algorithm === "sparse-direct-lu") {
    estimatedWorkingSetBytes = estimateRustQ4WorkingSetBytes(nodeCount, elementCount, algorithm);
    const square = safeProduct(freeDofUpperBound, freeDofUpperBound, "direct matrix capacity");
    estimatedInputNonzerosUpperBound = Math.min(square, safeProduct(elementCount, 64, "element contributions"));
    estimatedFactorNonzerosUpperBound = algorithm === "sparse-direct-llt"
      ? safeProduct(freeDofUpperBound, freeDofUpperBound + 1, "LLT factor upper bound") / 2
      : square;
    estimateMethod = "conservative-q4-preflight-estimate-v2";
  } else {
    const square = safeProduct(totalDofs, totalDofs, "dense matrix capacity");
    estimatedInputNonzerosUpperBound = square;
    estimatedFactorNonzerosUpperBound = square;
    estimatedWorkingSetBytes = safeSum([
      2 * 1024 * 1024,
      safeProduct(square, 32, "dense matrix working set"),
      safeProduct(elementCount, 2048, "dense element storage"),
      safeProduct(nodeCount, 1024, "dense node storage")
    ], "dense Q4 working set");
    estimateMethod = "typescript-q4-dense-direct-working-set-upper-bound-v1";
  }

  const totalDofWithinLimit = totalDofs <= configuredMaxDof;
  const freeDofWithinLimit = configuredMaxFreeDof === null || freeDofUpperBound <= configuredMaxFreeDof;
  const dofWithinLimit = totalDofWithinLimit && freeDofWithinLimit;
  const memoryWithinLimit = estimatedWorkingSetBytes <= configuredMemoryBudgetBytes;
  const status = dofWithinLimit
    ? memoryWithinLimit ? "within-budget" : "memory-limit"
    : memoryWithinLimit ? "dof-limit" : "dof-and-memory-limit";
  return {
    algorithm, totalDofs, freeDofUpperBound, nodeCount, elementCount,
    estimatedInputNonzerosUpperBound, estimatedFactorNonzerosUpperBound,
    estimatedWorkingSetBytes, configuredMemoryBudgetBytes, configuredMaxDof, configuredMaxFreeDof,
    dofWithinLimit, totalDofWithinLimit, freeDofWithinLimit, memoryWithinLimit, status, estimateMethod,
    measurementCoverage: options.measurementCoverage ?? "preflight-only"
  };
}

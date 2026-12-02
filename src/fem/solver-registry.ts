/**
 * Deterministic registry for language-neutral FEM solver engines.
 *
 * The registry selects an engine only from declared capabilities. It does not
 * inspect or modify FEM matrices and does not choose an in-engine algorithm.
 */
import {
  isSolverRequestSupported,
  validateSolverRequest,
  type SolverCapabilities,
  type SolverEngineAdapter,
  type SolverRequest
} from "./solver-contract";

export type SolverEngineRegistrationOptions = {
  /** Lower values have higher precedence. Ties are resolved by engine ID. */
  priority?: number;
  enabled?: boolean;
};

export type SolverEngineSelectionOptions = {
  /** When set, only this engine may be selected. */
  engineId?: string;
  /** Experimental engines are excluded unless explicitly enabled. */
  allowExperimental?: boolean;
};

export type SolverEngineCandidate = {
  engineId: string;
  engineVersion: string;
  priority: number;
  experimental: boolean;
  supported: boolean;
  eligible: boolean;
  reasons: string[];
};

export type SolverEngineSelection = {
  selectedEngineId?: string;
  candidates: SolverEngineCandidate[];
  allowExperimental: boolean;
  requestedEngineId?: string;
  reason: string;
};

type RegistryEntry = {
  adapter: SolverEngineAdapter;
  capabilities: SolverCapabilities;
  priority: number;
  enabled: boolean;
};

function snapshotCapabilities(capabilities: SolverCapabilities): SolverCapabilities {
  return {
    ...capabilities,
    contractVersions: [...capabilities.contractVersions],
    dimensions: [...capabilities.dimensions],
    elementFamilies: [...capabilities.elementFamilies],
    formulations: [...capabilities.formulations],
    ...(capabilities.elementFormulations === undefined
      ? {} : { elementFormulations: [...capabilities.elementFormulations] }),
    analysisTypes: [...capabilities.analysisTypes],
    matrixClasses: [...capabilities.matrixClasses],
    quantities: [...capabilities.quantities]
  };
}

function validateCapabilities(capabilities: SolverCapabilities): void {
  if (!capabilities || typeof capabilities !== "object"
    || typeof capabilities.engineId !== "string" || !capabilities.engineId.trim()
    || typeof capabilities.engineVersion !== "string" || !capabilities.engineVersion.trim()) {
    throw new Error("Solver engine must declare a non-empty engine ID and version.");
  }
  for (const [name, values] of [
    ["contractVersions", capabilities.contractVersions],
    ["dimensions", capabilities.dimensions],
    ["elementFamilies", capabilities.elementFamilies],
    ["formulations", capabilities.formulations],
    ["analysisTypes", capabilities.analysisTypes],
    ["matrixClasses", capabilities.matrixClasses],
    ["quantities", capabilities.quantities]
  ] as const) {
    if (!Array.isArray(values)) throw new Error(`Solver engine ${name} capability must be an array.`);
  }
  if (capabilities.elementFormulations !== undefined) {
    const validElementFormulations = new Set(["standard", "pian-sumihara", "eas5", "bbar"]);
    if (!Array.isArray(capabilities.elementFormulations)
      || capabilities.elementFormulations.some(value => !validElementFormulations.has(value))) {
      throw new Error("Solver engine Q4 element-formulation capabilities contain an unsupported value.");
    }
  }
  const validMatrixClasses = new Set(["spd", "symmetric-indefinite", "nonsymmetric", "unknown"]);
  if (capabilities.matrixClasses.length === 0
    || capabilities.matrixClasses.some(value => !validMatrixClasses.has(value))) {
    throw new Error("Solver engine must declare at least one valid matrix class capability.");
  }
  if (capabilities.contractVersions.length === 0
    || capabilities.contractVersions.some(value => !Number.isInteger(value) || value < 1)
    || capabilities.dimensions.length === 0
    || capabilities.dimensions.some(value => !Number.isInteger(value) || value < 1)
    || !Number.isInteger(capabilities.maxDof) || capabilities.maxDof < 1) {
    throw new Error("Solver engine must declare positive contract versions, dimensions and a positive maxDof.");
  }
  for (const key of ["maxRuntimeMs", "maxMemoryBytes"] as const) {
    const value = capabilities[key];
    if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
      throw new Error(`Solver engine ${key} capability must be a positive integer when supplied.`);
    }
  }
}

export class SolverEngineRegistry {
  private readonly entries = new Map<string, RegistryEntry>();

  register(adapter: SolverEngineAdapter, options: SolverEngineRegistrationOptions = {}): void {
    if (!adapter || typeof adapter.solve !== "function") {
      throw new Error("A solver engine registration requires an adapter with a solve method.");
    }
    const capabilities = adapter.capabilities;
    validateCapabilities(capabilities);
    if (this.entries.has(capabilities.engineId)) {
      throw new Error(`Solver engine ${capabilities.engineId} is already registered.`);
    }
    const priority = options.priority ?? 100;
    if (!Number.isFinite(priority)) throw new Error("Solver engine priority must be finite.");
    this.entries.set(capabilities.engineId, {
      adapter,
      capabilities: snapshotCapabilities(capabilities),
      priority,
      enabled: options.enabled ?? true
    });
  }

  unregister(engineId: string): boolean {
    return this.entries.delete(engineId);
  }

  getAdapter(engineId: string): SolverEngineAdapter | undefined {
    return this.entries.get(engineId)?.adapter;
  }

  listCapabilities(): SolverCapabilities[] {
    return [...this.entries.values()]
      .sort((a, b) => a.priority - b.priority || a.capabilities.engineId.localeCompare(b.capabilities.engineId))
      .map(entry => snapshotCapabilities(entry.capabilities));
  }

  select(request: SolverRequest, options: SolverEngineSelectionOptions = {}): SolverEngineSelection {
    validateSolverRequest(request);
    const allowExperimental = options.allowExperimental ?? false;
    const entries = [...this.entries.values()].filter(entry =>
      options.engineId === undefined || entry.capabilities.engineId === options.engineId
    );
    const candidates: SolverEngineCandidate[] = entries.map(entry => {
      const compatibility = isSolverRequestSupported(request, entry.capabilities);
      const reasons = [...compatibility.reasons];
      const experimental = entry.capabilities.experimental === true;
      if (!entry.enabled) reasons.push("engine-disabled");
      if (experimental && !allowExperimental) reasons.push("experimental-engine-not-enabled");
      return {
        engineId: entry.capabilities.engineId,
        engineVersion: entry.capabilities.engineVersion,
        priority: entry.priority,
        experimental,
        supported: compatibility.supported,
        eligible: compatibility.supported && entry.enabled && (!experimental || allowExperimental),
        reasons
      };
    }).sort((a, b) =>
      a.priority - b.priority || a.engineId.localeCompare(b.engineId)
    );

    const selected = candidates.find(candidate => candidate.eligible);
    const reason = selected
      ? `Selected ${selected.engineId} by capability match and deterministic priority order.`
      : options.engineId !== undefined && entries.length === 0
        ? `Requested solver engine ${options.engineId} is not registered.`
        : "No registered solver engine satisfies all request capabilities and execution policies.";

    return {
      selectedEngineId: selected?.engineId,
      candidates,
      allowExperimental,
      requestedEngineId: options.engineId,
      reason
    };
  }
}

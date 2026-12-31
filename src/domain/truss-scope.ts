import type { Model } from "./model";

export type TrussUnsupportedInputCode =
  | "TRUSS_MULTIPLE_LOAD_CASES_UNSUPPORTED"
  | "TRUSS_MEMBER_DISTRIBUTED_LOAD_UNSUPPORTED"
  | "TRUSS_THERMAL_LOAD_UNSUPPORTED"
  | "TRUSS_SELF_WEIGHT_UNSUPPORTED"
  | "TRUSS_FRAME_BEHAVIOR_UNSUPPORTED"
  | "TRUSS_NONLINEAR_ANALYSIS_UNSUPPORTED"
  | "TRUSS_DYNAMIC_ANALYSIS_UNSUPPORTED"
  | "TRUSS_3D_UNSUPPORTED"
  | "TRUSS_NONZERO_PRESCRIBED_DISPLACEMENT_UNSUPPORTED"
  | "TRUSS_INVALID_RESTRAINT_FLAG"
  | "TRUSS_UNSUPPORTED_MODEL_PROPERTY";

export class TrussUnsupportedInputError extends Error {
  constructor(readonly code: TrussUnsupportedInputCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "TrussUnsupportedInputError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function rejectUnknownKeys(value: Record<string, unknown>, allowed: readonly string[], context: string): void {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key)) continue;
    if (["loadCases", "loadCombinations", "combinations"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_MULTIPLE_LOAD_CASES_UNSUPPORTED",
        `${context} includes multiple load cases/combinations; only one linear-static nodal-force case is supported.`);
    }
    if (["distributedLoads", "memberLoads", "lineLoads", "surfaceLoads"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_MEMBER_DISTRIBUTED_LOAD_UNSUPPORTED",
        `${context} includes member-distributed loads; supply supported nodal forces explicitly.`);
    }
    if (["thermalLoads", "temperatureLoads", "thermalExpansion", "temperatureChange"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_THERMAL_LOAD_UNSUPPORTED",
        `${context} includes thermal loading; the truss solver accepts nodal force loads only.`);
    }
    if (["selfWeight", "gravity", "gravityLoad"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_SELF_WEIGHT_UNSUPPORTED",
        `${context} includes self-weight/gravity; supply equivalent nodal forces explicitly if appropriate.`);
    }
    if (["frameElements", "moments", "rotationalDofs", "inertia", "Iy", "Iz", "I", "J", "bendingStiffness"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_FRAME_BEHAVIOR_UNSUPPORTED",
        `${context} requests frame/beam behavior; only axial-only pin-jointed members are supported.`);
    }
    if (["nonlinear", "geometricNonlinearity", "materialNonlinearity", "plasticity", "largeDisplacement"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_NONLINEAR_ANALYSIS_UNSUPPORTED",
        `${context} requests geometric/material nonlinearity; only small-displacement linear-elastic analysis is supported.`);
    }
    if (["dynamic", "dynamics", "timeHistory", "frequencyAnalysis", "massMatrix"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_DYNAMIC_ANALYSIS_UNSUPPORTED",
        `${context} requests dynamic analysis; only linear static analysis is supported.`);
    }
    if (["z", "zCoordinate", "spatialDimension", "dimension3D"].includes(key)) {
      throw new TrussUnsupportedInputError("TRUSS_3D_UNSUPPORTED",
        `${context} contains three-dimensional data; only a 2D truss is supported.`);
    }
    throw new TrussUnsupportedInputError("TRUSS_UNSUPPORTED_MODEL_PROPERTY",
      `${context} contains unsupported property "${key}". Remove it or use an explicitly supported input path.`);
  }
}

/** Runtime gate shared by the direct truss kernel and solver request contract. */
export function assertSupportedTrussModel(value: unknown): asserts value is Model {
  if (!isRecord(value)) {
    throw new TrussUnsupportedInputError("TRUSS_UNSUPPORTED_MODEL_PROPERTY",
      "Truss model must be an object containing nodes, members, loads and supports.");
  }
  rejectUnknownKeys(value, ["nodes", "members", "loads", "supports"], "Truss model");
  if (!Array.isArray(value.nodes) || !Array.isArray(value.members)
    || !Array.isArray(value.loads) || !Array.isArray(value.supports)) return;

  value.nodes.forEach((raw, index) => {
    if (isRecord(raw)) rejectUnknownKeys(raw, ["id", "x", "y"], `Truss node ${index}`);
  });
  value.members.forEach((raw, index) => {
    if (isRecord(raw)) rejectUnknownKeys(raw, ["id", "a", "b", "E", "A"], `Truss member ${index}`);
  });
  value.loads.forEach((raw, index) => {
    if (isRecord(raw)) rejectUnknownKeys(raw, ["node", "fx", "fy"], `Truss load ${index}`);
  });
  value.supports.forEach((raw, index) => {
    if (!isRecord(raw)) return;
    rejectUnknownKeys(raw, ["node", "ux", "uy"], `Truss support ${index}`);
    for (const dof of ["ux", "uy"] as const) {
      const restraint = raw[dof];
      if (typeof restraint === "number" && restraint !== 0) {
        throw new TrussUnsupportedInputError("TRUSS_NONZERO_PRESCRIBED_DISPLACEMENT_UNSUPPORTED",
          `Truss support ${index} prescribes nonzero ${dof}; only Boolean zero-displacement restraints are supported.`);
      }
      if (typeof restraint !== "boolean") {
        throw new TrussUnsupportedInputError("TRUSS_INVALID_RESTRAINT_FLAG",
          `Truss support ${index} must use Boolean ${dof} flags; true means restrained at zero and false means free.`);
      }
    }
  });
}

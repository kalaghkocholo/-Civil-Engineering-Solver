import type {
  Model, PlaneStressCSTModel, PlaneStressQ4Model, SIUnitSystem
} from "./domain/model";

export const PROJECT_FORMAT = "CESPROJ" as const;
export const PROJECT_SCHEMA_VERSION = 5 as const;
export const MAX_PROJECT_FILE_BYTES = 20 * 1024 * 1024;

type ProjectMetadata = { id: string; name: string; createdAt: string; updatedAt: string };
export type TrussProjectDocument = {
  format: typeof PROJECT_FORMAT; schemaVersion: 1; metadata: ProjectMetadata;
  units: SIUnitSystem; analysis: { type: "linear-static"; elementFamily: "truss-2d" }; model: Model;
};
export type PlaneStressProjectDocument = {
  format: typeof PROJECT_FORMAT; schemaVersion: 2; metadata: ProjectMetadata;
  units: SIUnitSystem;
  analysis: { type: "linear-static"; elementFamily: "cst-2d"; formulation: "plane-stress" };
  model: PlaneStressCSTModel;
};
export type PlaneStrainProjectDocument = {
  format: typeof PROJECT_FORMAT; schemaVersion: 3; metadata: ProjectMetadata;
  units: SIUnitSystem;
  analysis: { type: "linear-static"; elementFamily: "cst-2d"; formulation: "plane-strain" };
  model: PlaneStressCSTModel;
};
export type LegacyPlaneStressQ4ProjectDocument = {
  format: typeof PROJECT_FORMAT; schemaVersion: 4; metadata: ProjectMetadata;
  units: SIUnitSystem;
  analysis: { type: "linear-static"; elementFamily: "q4-2d"; formulation: "plane-stress" | "plane-strain" };
  model: PlaneStressQ4Model;
};
export type PlaneStressQ4ProjectDocument = {
  format: typeof PROJECT_FORMAT; schemaVersion: 5; metadata: ProjectMetadata;
  units: SIUnitSystem;
  analysis: {
    type: "linear-static"; elementFamily: "q4-2d";
    formulation: "plane-stress" | "plane-strain";
    elementFormulation: "standard" | "pian-sumihara" | "eas5";
  };
  model: PlaneStressQ4Model;
};
export type ProjectDocument = TrussProjectDocument | PlaneStressProjectDocument | PlaneStrainProjectDocument
  | LegacyPlaneStressQ4ProjectDocument | PlaneStressQ4ProjectDocument;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const isValidTimestamp = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && Number.isFinite(Date.parse(value));

function validateMetadata(value: unknown): asserts value is ProjectMetadata {
  if (!isRecord(value) || !isNonEmptyString(value.id) || !isNonEmptyString(value.name)
    || value.name.trim().length > 200 || !isValidTimestamp(value.createdAt)
    || !isValidTimestamp(value.updatedAt)) {
    throw new Error("Project metadata is missing or invalid.");
  }
}

function validateTrussModel(value: unknown): asserts value is Model {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.members)
    || !Array.isArray(value.loads) || !Array.isArray(value.supports)) {
    throw new Error("Project model data is incomplete.");
  }
  if (value.nodes.length === 0) throw new Error("Project model must contain at least one node.");
  const nodeIds = new Set<string>();
  for (const [index, raw] of value.nodes.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
      throw new Error(`Node at index ${index} has invalid ID or coordinates.`);
    }
    if (nodeIds.has(raw.id)) throw new Error(`Duplicate node ID: ${raw.id}.`);
    nodeIds.add(raw.id);
  }
  const nodeById = new Map(value.nodes.map(node => [node.id as string, node]));
  const memberIds = new Set<string>();
  for (const [index, raw] of value.members.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isNonEmptyString(raw.a) || !isNonEmptyString(raw.b)
      || !isFiniteNumber(raw.E) || !isFiniteNumber(raw.A)) throw new Error(`Member at index ${index} has invalid data.`);
    if (memberIds.has(raw.id)) throw new Error(`Duplicate member ID: ${raw.id}.`);
    memberIds.add(raw.id);
    if (!nodeIds.has(raw.a) || !nodeIds.has(raw.b)) throw new Error(`Member ${raw.id} references a missing node.`);
    if (raw.a === raw.b) throw new Error(`Member ${raw.id} cannot connect a node to itself.`);
    const a = nodeById.get(raw.a)!; const b = nodeById.get(raw.b)!;
    if (Math.hypot(b.x - a.x, b.y - a.y) === 0) throw new Error(`Member ${raw.id} has zero length.`);
    if (raw.E <= 0 || raw.A <= 0) throw new Error(`Member ${raw.id} must have positive Young's modulus and area.`);
  }
  for (const [index, raw] of value.loads.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node) || !isFiniteNumber(raw.fx) || !isFiniteNumber(raw.fy)) {
      throw new Error(`Load at index ${index} has invalid data.`);
    }
    if (!nodeIds.has(raw.node)) throw new Error(`Load references missing node ${raw.node}.`);
  }
  const supported = new Set<string>();
  for (const [index, raw] of value.supports.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node) || typeof raw.ux !== "boolean" || typeof raw.uy !== "boolean") {
      throw new Error(`Support at index ${index} has invalid data.`);
    }
    if (!nodeIds.has(raw.node)) throw new Error(`Support references missing node ${raw.node}.`);
    if (supported.has(raw.node)) throw new Error(`Duplicate support definition for node ${raw.node}.`);
    supported.add(raw.node);
  }
}

function validatePlaneStressModel(value: unknown): asserts value is PlaneStressCSTModel {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.materials)
    || !Array.isArray(value.elements) || !Array.isArray(value.loads) || !Array.isArray(value.supports)) {
    throw new Error("Plane-stress project model data is incomplete.");
  }
  if (value.nodes.length === 0 || value.elements.length === 0) {
    throw new Error("Plane-stress model requires at least one node and one CST element.");
  }
  const nodes = new Map<string, { x: number; y: number }>();
  for (const [index, raw] of value.nodes.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
      throw new Error(`Continuum node at index ${index} has invalid data.`);
    }
    if (nodes.has(raw.id)) throw new Error(`Duplicate node ID: ${raw.id}.`);
    nodes.set(raw.id, { x: raw.x, y: raw.y });
  }
  const materials = new Map<string, { E: number; nu: number; thickness: number }>();
  for (const [index, raw] of value.materials.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isFiniteNumber(raw.E)
      || !isFiniteNumber(raw.nu) || !isFiniteNumber(raw.thickness)) {
      throw new Error(`Material at index ${index} has invalid data.`);
    }
    if (materials.has(raw.id)) throw new Error(`Duplicate material ID: ${raw.id}.`);
    if (raw.E <= 0 || raw.thickness <= 0 || raw.nu <= -1 || raw.nu >= 0.5) {
      throw new Error(`Material ${raw.id} requires E > 0, thickness > 0 and -1 < nu < 0.5.`);
    }
    materials.set(raw.id, { E: raw.E, nu: raw.nu, thickness: raw.thickness });
  }
  const elementIds = new Set<string>();
  for (const [index, raw] of value.elements.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !Array.isArray(raw.nodes)
      || raw.nodes.length !== 3 || !isNonEmptyString(raw.material)) {
      throw new Error(`CST element at index ${index} has invalid data.`);
    }
    if (elementIds.has(raw.id)) throw new Error(`Duplicate element ID: ${raw.id}.`);
    elementIds.add(raw.id);
    if (new Set(raw.nodes).size !== 3) throw new Error(`CST element ${raw.id} must use three distinct nodes.`);
    const coords = raw.nodes.map((id: unknown) => {
      if (typeof id !== "string" || !nodes.has(id)) throw new Error(`CST element ${raw.id} references a missing node.`);
      return nodes.get(id)!;
    });
    if (!materials.has(raw.material)) throw new Error(`CST element ${raw.id} references a missing material.`);
    const [a, b, c] = coords;
    const twiceArea = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (!Number.isFinite(twiceArea) || twiceArea === 0) {
      throw new Error(`CST element ${raw.id} has zero or invalid area.`);
    }
  }
  if (value.edgeTractions !== undefined && !Array.isArray(value.edgeTractions)) {
    throw new Error("CST edgeTractions must be an array when present.");
  }
  const tractionIds = new Set<string>();
  for (const [index, raw] of (value.edgeTractions ?? []).entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isNonEmptyString(raw.element)
      || !Number.isInteger(raw.edge) || (raw.edge as number) < 0 || (raw.edge as number) > 2
      || !isFiniteNumber(raw.tx) || !isFiniteNumber(raw.ty)) {
      throw new Error(`Edge traction at index ${index} has invalid data.`);
    }
    if (tractionIds.has(raw.id)) throw new Error(`Duplicate edge-traction ID: ${raw.id}.`);
    tractionIds.add(raw.id);
    if (!elementIds.has(raw.element)) throw new Error(`Edge traction ${raw.id} references missing element ${raw.element}.`);
  }
  if (value.bodyForces !== undefined && !Array.isArray(value.bodyForces)) {
    throw new Error("CST bodyForces must be an array when present.");
  }
  const bodyForceIds = new Set<string>();
  for (const [index, raw] of (value.bodyForces ?? []).entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isNonEmptyString(raw.element)
      || !isFiniteNumber(raw.bx) || !isFiniteNumber(raw.by)) {
      throw new Error(`Body force at index ${index} has invalid data.`);
    }
    if (bodyForceIds.has(raw.id)) throw new Error(`Duplicate body-force ID: ${raw.id}.`);
    bodyForceIds.add(raw.id);
    if (!elementIds.has(raw.element)) throw new Error(`Body force ${raw.id} references missing element ${raw.element}.`);
  }
  for (const [index, raw] of value.loads.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node) || !isFiniteNumber(raw.fx) || !isFiniteNumber(raw.fy)) {
      throw new Error(`Nodal load at index ${index} has invalid data.`);
    }
    if (!nodes.has(raw.node)) throw new Error(`Load references missing node ${raw.node}.`);
  }
  const supported = new Set<string>();
  for (const [index, raw] of value.supports.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node)
      || !(raw.ux === null || isFiniteNumber(raw.ux)) || !(raw.uy === null || isFiniteNumber(raw.uy))) {
      throw new Error(`Prescribed-displacement support at index ${index} has invalid data.`);
    }
    if (!nodes.has(raw.node)) throw new Error(`Support references missing node ${raw.node}.`);
    if (supported.has(raw.node)) throw new Error(`Duplicate support definition for node ${raw.node}.`);
    supported.add(raw.node);
  }
}


function validatePlaneStressQ4Model(value: unknown): asserts value is PlaneStressQ4Model {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.materials)
    || !Array.isArray(value.elements) || !Array.isArray(value.loads) || !Array.isArray(value.supports)) {
    throw new Error("Q4 project model data is incomplete.");
  }
  if (!value.nodes.length || !value.elements.length) throw new Error("Q4 model requires at least one node and one Q4 element.");
  const nodes = new Map<string, { x: number; y: number }>();
  for (const [index, raw] of value.nodes.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
      throw new Error(`Q4 node at index ${index} has invalid data.`);
    }
    if (nodes.has(raw.id)) throw new Error(`Duplicate node ID: ${raw.id}.`);
    nodes.set(raw.id, { x: raw.x, y: raw.y });
  }
  const materials = new Set<string>();
  for (const [index, raw] of value.materials.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isFiniteNumber(raw.E)
      || !isFiniteNumber(raw.nu) || !isFiniteNumber(raw.thickness)) throw new Error(`Q4 material at index ${index} has invalid data.`);
    if (materials.has(raw.id)) throw new Error(`Duplicate material ID: ${raw.id}.`);
    if (raw.E <= 0 || raw.thickness <= 0 || raw.nu <= -1 || raw.nu >= 0.5) throw new Error(`Material ${raw.id} requires E > 0, thickness > 0 and -1 < nu < 0.5.`);
    materials.add(raw.id);
  }
  const elementIds = new Set<string>();
  for (const [index, raw] of value.elements.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !Array.isArray(raw.nodes)
      || raw.nodes.length !== 4 || !isNonEmptyString(raw.material)) throw new Error(`Q4 element at index ${index} has invalid data.`);
    if (elementIds.has(raw.id)) throw new Error(`Duplicate Q4 element ID: ${raw.id}.`);
    elementIds.add(raw.id);
    if (new Set(raw.nodes).size !== 4) throw new Error(`Q4 element ${raw.id} must use four distinct nodes.`);
    if (!materials.has(raw.material)) throw new Error(`Q4 element ${raw.id} references a missing material.`);
    const coords = raw.nodes.map((id: unknown) => {
      if (typeof id !== "string" || !nodes.has(id)) throw new Error(`Q4 element ${raw.id} references a missing node.`);
      return nodes.get(id)!;
    });
    const [a,b,c,d] = coords;
    // Positive signed corner turns are a conservative persisted-geometry check;
    // the solver performs the definitive Jacobian test at all parent corners.
    const turns = coords.map((p: {x:number;y:number}, i: number) => {
      const q = coords[(i + 1) % 4], r = coords[(i + 2) % 4];
      return (q.x-p.x)*(r.y-q.y) - (q.y-p.y)*(r.x-q.x);
    });
    if (turns.some((turn: number) => !Number.isFinite(turn) || turn <= 0)) {
      throw new Error(`Q4 element ${raw.id} must be a non-degenerate counter-clockwise quadrilateral.`);
    }
    if (![a,b,c,d].every(Boolean)) throw new Error(`Q4 element ${raw.id} has invalid geometry.`);
  }
  const validateElementLoads = (key: "edgeTractions" | "bodyForces") => {
    const list = value[key];
    if (list !== undefined && !Array.isArray(list)) throw new Error(`Q4 ${key} must be an array when present.`);
    const ids = new Set<string>();
    for (const [index, raw] of (list ?? []).entries()) {
      if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isNonEmptyString(raw.element)) throw new Error(`Q4 ${key} entry ${index} is invalid.`);
      if (ids.has(raw.id)) throw new Error(`Duplicate Q4 ${key} ID: ${raw.id}.`);
      ids.add(raw.id);
      if (!elementIds.has(raw.element)) throw new Error(`Q4 ${key} entry ${raw.id} references a missing element.`);
      if (key === "edgeTractions") {
        if (!Number.isInteger(raw.edge) || (raw.edge as number) < 0 || (raw.edge as number) > 3
          || !isFiniteNumber(raw.tx) || !isFiniteNumber(raw.ty)) throw new Error(`Q4 edge traction ${raw.id} has invalid data.`);
      } else if (!isFiniteNumber(raw.bx) || !isFiniteNumber(raw.by)) throw new Error(`Q4 body force ${raw.id} has invalid data.`);
    }
  };
  validateElementLoads("edgeTractions");
  validateElementLoads("bodyForces");
  for (const [index, raw] of value.loads.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node) || !isFiniteNumber(raw.fx) || !isFiniteNumber(raw.fy)) throw new Error(`Q4 nodal load ${index} has invalid data.`);
    if (!nodes.has(raw.node)) throw new Error(`Load references missing node ${raw.node}.`);
  }
  const supported = new Set<string>();
  for (const [index, raw] of value.supports.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node)
      || !(raw.ux === null || isFiniteNumber(raw.ux)) || !(raw.uy === null || isFiniteNumber(raw.uy))) throw new Error(`Q4 support ${index} has invalid data.`);
    if (!nodes.has(raw.node)) throw new Error(`Support references missing node ${raw.node}.`);
    if (supported.has(raw.node)) throw new Error(`Duplicate support definition for node ${raw.node}.`);
    supported.add(raw.node);
  }
}

function metadata(name: string): ProjectMetadata {
  if (!isNonEmptyString(name) || name.trim().length > 200) throw new Error("Project name must contain 1–200 characters.");
  const now = new Date().toISOString();
  return { id: globalThis.crypto.randomUUID(), name: name.trim(), createdAt: now, updatedAt: now };
}

export function createProject(model: Model, name = "Untitled structural model"): TrussProjectDocument {
  validateTrussModel(model);
  return {
    format: PROJECT_FORMAT, schemaVersion: 1, metadata: metadata(name), units: "SI",
    analysis: { type: "linear-static", elementFamily: "truss-2d" }, model: structuredClone(model)
  };
}

export function createPlaneStressProject(
  model: PlaneStressCSTModel, name = "Untitled plane-stress model"
): PlaneStressProjectDocument {
  validatePlaneStressModel(model);
  return {
    format: PROJECT_FORMAT, schemaVersion: 2, metadata: metadata(name), units: "SI",
    analysis: { type: "linear-static", elementFamily: "cst-2d", formulation: "plane-stress" },
    model: structuredClone(model)
  };
}

export function createPlaneStrainProject(
  model: PlaneStressCSTModel, name = "Untitled plane-strain model"
): PlaneStrainProjectDocument {
  validatePlaneStressModel(model);
  return {
    format: PROJECT_FORMAT, schemaVersion: 3, metadata: metadata(name), units: "SI",
    analysis: { type: "linear-static", elementFamily: "cst-2d", formulation: "plane-strain" },
    model: structuredClone(model)
  };
}


export function createPlaneStressQ4Project(
  model: PlaneStressQ4Model,
  formulation: "plane-stress" | "plane-strain",
  name = "Untitled Q4 continuum model",
  elementFormulation: "standard" | "pian-sumihara" | "eas5" = "standard"
): PlaneStressQ4ProjectDocument {
  validatePlaneStressQ4Model(model);
  if (elementFormulation !== "standard" && elementFormulation !== "pian-sumihara" && elementFormulation !== "eas5") {
    throw new Error("Unsupported Q4 project element formulation.");
  }
  return {
    format: PROJECT_FORMAT, schemaVersion: 5, metadata: metadata(name), units: "SI",
    analysis: { type: "linear-static", elementFamily: "q4-2d", formulation, elementFormulation },
    model: structuredClone(model)
  };
}

export function parseProjectJson(source: string): ProjectDocument {
  if (new TextEncoder().encode(source).byteLength > MAX_PROJECT_FILE_BYTES) {
    throw new Error("Project file exceeds the 20 MB import limit.");
  }
  let value: unknown;
  try { value = JSON.parse(source); } catch { throw new Error("Project file is not valid JSON."); }
  if (!isRecord(value)) throw new Error("Project document must be an object.");
  if (value.format !== PROJECT_FORMAT) throw new Error("This file is not a Civil Engineering Solver project.");
  if (value.units !== "SI") throw new Error("Only SI-unit projects are supported by this version.");
  validateMetadata(value.metadata);
  if (value.schemaVersion === 1 && isRecord(value.analysis)
    && value.analysis.type === "linear-static" && value.analysis.elementFamily === "truss-2d") {
    validateTrussModel(value.model);
    return value as unknown as TrussProjectDocument;
  }
  if (value.schemaVersion === 2 && isRecord(value.analysis)
    && value.analysis.type === "linear-static" && value.analysis.elementFamily === "cst-2d"
    && value.analysis.formulation === "plane-stress") {
    validatePlaneStressModel(value.model);
    return value as unknown as PlaneStressProjectDocument;
  }
  if (value.schemaVersion === 3 && isRecord(value.analysis)
    && value.analysis.type === "linear-static" && value.analysis.elementFamily === "cst-2d"
    && value.analysis.formulation === "plane-strain") {
    validatePlaneStressModel(value.model);
    return value as unknown as PlaneStrainProjectDocument;
  }
  if (value.schemaVersion === 4 && isRecord(value.analysis)
    && value.analysis.type === "linear-static" && value.analysis.elementFamily === "q4-2d"
    && (value.analysis.formulation === "plane-stress" || value.analysis.formulation === "plane-strain")) {
    validatePlaneStressQ4Model(value.model);
    return value as unknown as LegacyPlaneStressQ4ProjectDocument;
  }
  if (value.schemaVersion === 5 && isRecord(value.analysis)
    && value.analysis.type === "linear-static" && value.analysis.elementFamily === "q4-2d"
    && (value.analysis.formulation === "plane-stress" || value.analysis.formulation === "plane-strain")
    && (value.analysis.elementFormulation === "standard"
      || value.analysis.elementFormulation === "pian-sumihara"
      || value.analysis.elementFormulation === "eas5")) {
    validatePlaneStressQ4Model(value.model);
    return value as unknown as PlaneStressQ4ProjectDocument;
  }
  throw new Error(`Unsupported project schema version or analysis definition (version ${String(value.schemaVersion)}).`);
}

export function projectToJson(project: ProjectDocument): string {
  parseProjectJson(JSON.stringify(project));
  return JSON.stringify(project, null, 2);
}

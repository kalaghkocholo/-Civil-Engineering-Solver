import type { AnalysisDefinition, Model, SIUnitSystem } from "./domain/model";

export const PROJECT_FORMAT = "CESPROJ" as const;
export const PROJECT_SCHEMA_VERSION = 1 as const;
export const MAX_PROJECT_FILE_BYTES = 20 * 1024 * 1024;

export type ProjectDocument = {
  format: typeof PROJECT_FORMAT;
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  metadata: {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
  };
  units: SIUnitSystem;
  analysis: AnalysisDefinition;
  model: Model;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const isValidTimestamp = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && Number.isFinite(Date.parse(value));

function validateModel(value: unknown): asserts value is Model {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.members)
    || !Array.isArray(value.loads) || !Array.isArray(value.supports)) {
    throw new Error("Project model data is incomplete.");
  }
  if (value.nodes.length === 0) throw new Error("Project model must contain at least one node.");

  const nodeIds = new Set<string>();
  for (const [index, raw] of value.nodes.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id)
      || !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
      throw new Error(`Node at index ${index} has invalid ID or coordinates.`);
    }
    if (nodeIds.has(raw.id)) throw new Error(`Duplicate node ID: ${raw.id}.`);
    nodeIds.add(raw.id);
  }

  const nodeById = new Map(value.nodes.map(node => [node.id as string, node]));
  const memberIds = new Set<string>();
  for (const [index, raw] of value.members.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isNonEmptyString(raw.a)
      || !isNonEmptyString(raw.b) || !isFiniteNumber(raw.E) || !isFiniteNumber(raw.A)) {
      throw new Error(`Member at index ${index} has invalid data.`);
    }
    if (memberIds.has(raw.id)) throw new Error(`Duplicate member ID: ${raw.id}.`);
    memberIds.add(raw.id);
    if (!nodeIds.has(raw.a) || !nodeIds.has(raw.b)) {
      throw new Error(`Member ${raw.id} references a missing node.`);
    }
    if (raw.a === raw.b) throw new Error(`Member ${raw.id} cannot connect a node to itself.`);
    const nodeA = nodeById.get(raw.a)!;
    const nodeB = nodeById.get(raw.b)!;
    if (Math.hypot(nodeB.x - nodeA.x, nodeB.y - nodeA.y) === 0) {
      throw new Error(`Member ${raw.id} has zero length.`);
    }
    if (raw.E <= 0 || raw.A <= 0) {
      throw new Error(`Member ${raw.id} must have positive Young's modulus and area.`);
    }
  }

  for (const [index, raw] of value.loads.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node)
      || !isFiniteNumber(raw.fx) || !isFiniteNumber(raw.fy)) {
      throw new Error(`Load at index ${index} has invalid data.`);
    }
    if (!nodeIds.has(raw.node)) throw new Error(`Load references missing node ${raw.node}.`);
  }

  const supportedNodes = new Set<string>();
  for (const [index, raw] of value.supports.entries()) {
    if (!isRecord(raw) || !isNonEmptyString(raw.node)
      || typeof raw.ux !== "boolean" || typeof raw.uy !== "boolean") {
      throw new Error(`Support at index ${index} has invalid data.`);
    }
    if (!nodeIds.has(raw.node)) throw new Error(`Support references missing node ${raw.node}.`);
    if (supportedNodes.has(raw.node)) throw new Error(`Duplicate support definition for node ${raw.node}.`);
    supportedNodes.add(raw.node);
  }
}

export function createProject(model: Model, name = "Untitled structural model"): ProjectDocument {
  if (!isNonEmptyString(name) || name.trim().length > 200) {
    throw new Error("Project name must contain 1–200 characters.");
  }
  validateModel(model);
  const now = new Date().toISOString();
  return {
    format: PROJECT_FORMAT,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    metadata: {
      id: globalThis.crypto.randomUUID(),
      name: name.trim(),
      createdAt: now,
      updatedAt: now
    },
    units: "SI",
    analysis: { type: "linear-static", elementFamily: "truss-2d" },
    model: structuredClone(model)
  };
}

export function parseProjectJson(source: string): ProjectDocument {
  if (new TextEncoder().encode(source).byteLength > MAX_PROJECT_FILE_BYTES) {
    throw new Error("Project file exceeds the 20 MB import limit.");
  }
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("Project file is not valid JSON.");
  }
  if (!isRecord(value)) throw new Error("Project document must be an object.");
  if (value.format !== PROJECT_FORMAT) throw new Error("This file is not a Civil Engineering Solver project.");
  if (value.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(`Unsupported project schema version: ${String(value.schemaVersion)}.`);
  }
  if (value.units !== "SI") throw new Error("Only SI-unit projects are supported by this version.");
  if (!isRecord(value.metadata)
    || !isNonEmptyString(value.metadata.id)
    || !isNonEmptyString(value.metadata.name)
    || value.metadata.name.trim().length > 200
    || !isValidTimestamp(value.metadata.createdAt)
    || !isValidTimestamp(value.metadata.updatedAt)) {
    throw new Error("Project metadata is missing or invalid.");
  }
  if (!isRecord(value.analysis) || value.analysis.type !== "linear-static"
    || value.analysis.elementFamily !== "truss-2d") {
    throw new Error("Unsupported analysis definition in project file.");
  }
  validateModel(value.model);
  return value as unknown as ProjectDocument;
}

export function projectToJson(project: ProjectDocument): string {
  // Re-validate at the serialization boundary as documents may come from external callers.
  parseProjectJson(JSON.stringify(project));
  return JSON.stringify(project, null, 2);
}

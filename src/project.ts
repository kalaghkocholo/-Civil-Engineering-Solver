import type { Model } from "./solver";

export const PROJECT_FORMAT = "CESPROJ" as const;
export const PROJECT_SCHEMA_VERSION = 1 as const;

export type ProjectDocument = {
  format: typeof PROJECT_FORMAT;
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  metadata: {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
  };
  units: "SI";
  analysis: { type: "linear-static"; elementFamily: "truss-2d" };
  model: Model;
};

export function createProject(model: Model, name = "Untitled structural model"): ProjectDocument {
  const now = new Date().toISOString();
  return {
    format: PROJECT_FORMAT,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    metadata: {
      id: globalThis.crypto.randomUUID(),
      name,
      createdAt: now,
      updatedAt: now
    },
    units: "SI",
    analysis: { type: "linear-static", elementFamily: "truss-2d" },
    model: structuredClone(model)
  };
}

export function parseProjectJson(source: string): ProjectDocument {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("Project file is not valid JSON.");
  }
  if (!value || typeof value !== "object") throw new Error("Project document must be an object.");
  const doc = value as Partial<ProjectDocument>;
  if (doc.format !== PROJECT_FORMAT) throw new Error("This file is not a Civil Engineering Solver project.");
  if (doc.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(`Unsupported project schema version: ${String(doc.schemaVersion)}.`);
  }
  if (doc.units !== "SI") throw new Error("Only SI-unit projects are supported by this version.");
  if (!doc.metadata || typeof doc.metadata.id !== "string" || typeof doc.metadata.name !== "string") {
    throw new Error("Project metadata is missing or invalid.");
  }
  if (!doc.model || !Array.isArray(doc.model.nodes) || !Array.isArray(doc.model.members)
    || !Array.isArray(doc.model.loads) || !Array.isArray(doc.model.supports)) {
    throw new Error("Project model data is incomplete.");
  }
  if (doc.analysis?.type !== "linear-static" || doc.analysis.elementFamily !== "truss-2d") {
    throw new Error("Unsupported analysis definition in project file.");
  }
  return doc as ProjectDocument;
}

export function projectToJson(project: ProjectDocument): string {
  return JSON.stringify(project, null, 2);
}

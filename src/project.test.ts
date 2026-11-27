import { describe, expect, it } from "vitest";
import { createProject, parseProjectJson, projectToJson } from "./project";
import type { Model } from "./solver";

const model: Model = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
  members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
  loads: [{ node: "B", fx: 10000, fy: 0 }],
  supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
};

describe("CESPROJ project document", () => {
  it("round-trips a supported project document", () => {
    const project = createProject(model, "Axial bar benchmark");
    const parsed = parseProjectJson(projectToJson(project));
    expect(parsed.metadata.name).toBe("Axial bar benchmark");
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.model.members[0].id).toBe("AB");
  });

  it("rejects malformed JSON", () => {
    expect(() => parseProjectJson("{")).toThrow(/valid JSON/);
  });

  it("rejects unsupported schema versions", () => {
    const project = createProject(model);
    expect(() => parseProjectJson(JSON.stringify({ ...project, schemaVersion: 99 }))).toThrow(/schema version/);
  });

  it("rejects incomplete model structures", () => {
    const project = createProject(model);
    expect(() => parseProjectJson(JSON.stringify({ ...project, model: { nodes: [] } }))).toThrow(/incomplete/);
  });
});

import { describe, expect, it } from "vitest";
import { createPlaneStrainProject, createPlaneStressProject, createPlaneStressQ4Project, createProject, MAX_PROJECT_FILE_BYTES, parseProjectJson, projectToJson } from "./project";
import type { PlaneStressCSTModel, PlaneStressQ4Model } from "./domain/model";
import type { Model } from "./domain/model";

const model: Model = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
  members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
  loads: [{ node: "B", fx: 10000, fy: 0 }],
  supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
};


const continuumModel: PlaneStressCSTModel = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 1, y: 1 }],
  materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "steel" }],
  loads: [{ node: "C", fx: 100, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "B", ux: 0.00125, uy: -0.0025 }],
  edgeTractions: [{ id: "edge-load", element: "T1", edge: 0, tx: 2.5e6, ty: -1e6 }],
  bodyForces: [{ id: "gravity", element: "T1", bx: 0, by: -9810 }]
};


const q4Model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
  loads: [{ node: "C", fx: 100, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "B", ux: 0.001, uy: 0 }],
  edgeTractions: [{ id: "right-edge", element: "Q1", edge: 1, tx: 1000, ty: 0 }],
  bodyForces: [{ id: "gravity", element: "Q1", bx: 0, by: -9810 }]
};

const documentWith = (change: (project: ReturnType<typeof createProject>) => unknown) =>
  JSON.stringify(change(createProject(model)));

describe("CESPROJ project document", () => {
  it("round-trips a supported project document", () => {
    const project = createProject(model, "Axial bar benchmark");
    const parsed = parseProjectJson(projectToJson(project));
    expect(parsed.metadata.name).toBe("Axial bar benchmark");
    expect(parsed.schemaVersion).toBe(1);
    if (parsed.schemaVersion !== 1) throw new Error("Expected a truss project.");
    expect(parsed.model.members[0].id).toBe("AB");
  });

  it("round-trips a versioned plane-stress continuum project", () => {
    const project = createPlaneStressProject(continuumModel, "CST patch");
    const parsed = parseProjectJson(projectToJson(project));
    expect(parsed.schemaVersion).toBe(2);
    expect(parsed.analysis.elementFamily).toBe("cst-2d");
    if (parsed.schemaVersion !== 2) throw new Error("Expected a continuum project.");
    expect(parsed.model.elements[0].nodes).toEqual(["A", "B", "C"]);
    expect(parsed.model.supports[1].ux).toBe(0.00125);
    expect(parsed.model.supports[1].uy).toBe(-0.0025);
    expect(parsed.model.edgeTractions?.[0]).toEqual({ id: "edge-load", element: "T1", edge: 0, tx: 2.5e6, ty: -1e6 });
    expect(parsed.model.bodyForces?.[0]).toEqual({ id: "gravity", element: "T1", bx: 0, by: -9810 });
  });

  it("round-trips a versioned plane-strain continuum project", () => {
    const project = createPlaneStrainProject(continuumModel, "Plane-strain model");
    const parsed = parseProjectJson(projectToJson(project));
    expect(parsed.schemaVersion).toBe(3);
    if (parsed.schemaVersion !== 3) throw new Error("Expected a plane-strain project.");
    expect(parsed.analysis.formulation).toBe("plane-strain");
    expect(parsed.model.bodyForces?.[0].by).toBe(-9810);
  });


  it("round-trips Q4 element formulation in project schema v5", () => {
    const project = createPlaneStressQ4Project(q4Model, "plane-stress", "Q4 model", "eas5");
    const parsed = parseProjectJson(projectToJson(project));
    expect(parsed.schemaVersion).toBe(5);
    if (parsed.schemaVersion !== 5) throw new Error("Expected a Q4 schema v5 project.");
    expect(parsed.analysis.elementFamily).toBe("q4-2d");
    expect(parsed.analysis.elementFormulation).toBe("eas5");
    expect(parsed.model.elements[0].nodes).toEqual(["A", "B", "C", "D"]);
    expect(parsed.model.edgeTractions?.[0].edge).toBe(1);
    expect(parsed.model.bodyForces?.[0].by).toBe(-9810);
  });

  it("imports legacy Q4 schema v4 as standard and rejects unknown v5 formulations", () => {
    const current = createPlaneStressQ4Project(q4Model, "plane-stress", "Legacy Q4");
    const legacy = {
      ...current,
      schemaVersion: 4,
      analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" }
    };
    const parsed = parseProjectJson(JSON.stringify(legacy));
    expect(parsed.schemaVersion).toBe(4);
    const invalid = {
      ...current,
      analysis: { ...current.analysis, elementFormulation: "auto" }
    };
    expect(() => parseProjectJson(JSON.stringify(invalid))).toThrow(/Unsupported project schema version/);
  });

  it("round-trips Q4 plane-strain formulation and validates topology", () => {
    const project = createPlaneStressQ4Project(q4Model, "plane-strain");
    expect(project.analysis.formulation).toBe("plane-strain");
    expect(project.analysis.elementFormulation).toBe("standard");
    expect(() => createPlaneStressQ4Project({
      ...q4Model, elements: [{ ...q4Model.elements[0], nodes: ["A", "B", "A", "D"] }]
    }, "plane-stress")).toThrow(/four distinct nodes/);
    expect(() => createPlaneStressQ4Project({
      ...q4Model, elements: [{ ...q4Model.elements[0], nodes: ["A", "B", "C", "missing"] }]
    }, "plane-stress")).toThrow(/missing node/);
    expect(() => createPlaneStressQ4Project({
      ...q4Model, edgeTractions: [{ id: "bad", element: "Q1", edge: 4 as 0 | 1 | 2 | 3, tx: 1, ty: 0 }]
    }, "plane-stress")).toThrow(/invalid data/);
    expect(() => createPlaneStressQ4Project({
      ...q4Model, elements: [{ ...q4Model.elements[0], nodes: ["A", "D", "C", "B"] }]
    }, "plane-stress")).toThrow(/counter-clockwise/);
  });

  it("validates continuum material, element references, geometry and prescribed supports", () => {
    expect(() => createPlaneStressProject({
      ...continuumModel, materials: [{ ...continuumModel.materials[0], nu: 0.5 }]
    })).toThrow(/-1 < nu < 0.5/);
    expect(() => createPlaneStressProject({
      ...continuumModel, elements: [{ ...continuumModel.elements[0], nodes: ["A", "B", "missing"] }]
    })).toThrow(/missing node/);
    expect(() => createPlaneStressProject({
      ...continuumModel, elements: [{ ...continuumModel.elements[0], nodes: ["A", "B", "A"] }]
    })).toThrow(/three distinct nodes/);
    expect(() => createPlaneStressProject({
      ...continuumModel, supports: [{ node: "A", ux: 0, uy: 0 }, { node: "A", ux: null, uy: 0 }]
    })).toThrow(/Duplicate support/);
    expect(() => createPlaneStressProject({
      ...continuumModel, edgeTractions: [{ id: "bad", element: "missing", edge: 0, tx: 1, ty: 0 }]
    })).toThrow(/missing element/);
    expect(() => createPlaneStressProject({
      ...continuumModel, edgeTractions: [{ id: "bad", element: "T1", edge: 3 as 0 | 1 | 2, tx: 1, ty: 0 }]
    })).toThrow(/invalid data/);
    expect(() => createPlaneStressProject({
      ...continuumModel, bodyForces: [{ id: "bad", element: "missing", bx: 1, by: 0 }]
    })).toThrow(/missing element/);
    expect(() => createPlaneStressProject({
      ...continuumModel, bodyForces: [{ id: "bad", element: "missing", bx: 0, by: -1 }]
    })).toThrow(/missing element/);
  });

  it("rejects malformed JSON", () => {
    expect(() => parseProjectJson("{")).toThrow(/valid JSON/);
  });

  it("rejects unsupported schema versions", () => {
    expect(() => parseProjectJson(documentWith(project => ({ ...project, schemaVersion: 99 }))))
      .toThrow(/schema version/);
  });

  it("rejects incomplete model structures", () => {
    expect(() => parseProjectJson(documentWith(project => ({ ...project, model: { nodes: [] } }))))
      .toThrow(/incomplete/);
  });

  it("validates metadata timestamps and project names", () => {
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, metadata: { ...project.metadata, createdAt: "not-a-date" }
    })))).toThrow(/metadata/);
    expect(() => createProject(model, "   ")).toThrow(/Project name/);
    expect(() => createProject(model, "x".repeat(201))).toThrow(/Project name/);
  });

  it("rejects duplicate nodes and invalid member references", () => {
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, nodes: [...project.model.nodes, project.model.nodes[0]] }
    })))).toThrow(/Duplicate node/);
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, members: [{ ...project.model.members[0], b: "missing" }] }
    })))).toThrow(/missing node/);
  });

  it("rejects zero-length geometry even when node IDs differ", () => {
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, nodes: [project.model.nodes[0], { ...project.model.nodes[1], x: 0, y: 0 }] }
    })))).toThrow(/zero length/);
  });

  it("rejects non-finite coordinates and non-positive material properties", () => {
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, nodes: [{ ...project.model.nodes[0], x: null }, project.model.nodes[1]] }
    })))).toThrow(/coordinates/);
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, members: [{ ...project.model.members[0], E: 0 }] }
    })))).toThrow(/positive/);
  });

  it("rejects loads and supports that reference missing nodes", () => {
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, loads: [{ node: "missing", fx: 0, fy: 0 }] }
    })))).toThrow(/Load references/);
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, supports: [{ node: "missing", ux: true, uy: true }] }
    })))).toThrow(/Support references/);
  });

  it("rejects duplicate support definitions", () => {
    expect(() => parseProjectJson(documentWith(project => ({
      ...project, model: { ...project.model, supports: [...project.model.supports, project.model.supports[0]] }
    })))).toThrow(/Duplicate support/);
  });

  it("enforces the project JSON size limit", () => {
    expect(MAX_PROJECT_FILE_BYTES).toBe(20 * 1024 * 1024);
    expect(() => parseProjectJson(" ".repeat(MAX_PROJECT_FILE_BYTES + 1))).toThrow(/20 MB/);
  });
});

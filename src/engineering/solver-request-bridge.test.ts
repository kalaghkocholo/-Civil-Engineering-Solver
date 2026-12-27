import { describe, expect, it } from "vitest";
import type { AnalysisExecutionOptions, EngineeringModelDocument } from "./model";
import { buildApprovedTrussSolverRequest } from "./solver-request-bridge";

const model = (): EngineeringModelDocument => ({
  format: "CIVIL_ENGINEERING_MODEL",
  schemaVersion: 2,
  id: "engineering-model-1",
  revision: { id: "revision-2", number: 2, parentRevisionId: "revision-1" },
  status: "validated",
  coordinateFrames: [{
    id: "global", role: "global", dimension: 2, axes: "right-handed-cartesian",
    lengthUnit: "mm", origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true,
  }],
  points: [
    { id: "A", coordinates: [0, 0], frameId: "global", source: "engineering" },
    { id: "B", coordinates: [1000, 0], frameId: "global", source: "engineering" },
  ],
  geometries: [{
    id: "member-1", kind: "truss-member-2d", pointIds: ["A", "B"], frameId: "global",
    materialId: "steel", attributes: { A: { value: 0.001, dimension: "area", unit: "m2" } },
  }],
  materials: [{
    id: "steel", constitutiveModel: "isotropic-linear-elastic",
    parameters: {
      E: { value: 200, dimension: "pressure", unit: "GPa" },
      nu: { value: 0.3, dimension: "dimensionless", unit: "1" },
    },
  }],
  loads: [{
    id: "load-B", kind: "nodal-force", targetId: "B", frameId: "global",
    direction: [0, -1], signConvention: "positive along direction",
    values: { magnitude: { value: 10, dimension: "force", unit: "kN" } },
  }],
  constraints: [{
    id: "support-A", kind: "fixed", targetId: "A", frameId: "global",
    direction: [1, 0], signConvention: "positive along direction", values: {}, dofs: ["ux", "uy"],
  }],
  analysis: { capabilityId: "truss-2d", capabilityVersion: 1, formulationId: "linear-static", parameters: {} },
  extensions: [],
});

const execution: AnalysisExecutionOptions = {
  quantities: ["displacement", "reaction"],
  numericalSolver: "dense-direct",
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 1000 },
};

describe("approved engineering model to solver request bridge", () => {
  it("creates an SI truss request only for the exact approved revision", () => {
    const result = buildApprovedTrussSolverRequest({
      model: model(), approvedRevisionId: "revision-2", requestId: "run-1", execution,
    });
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.request.model.model).toEqual({
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }],
      members: [{ id: "member-1", a: "A", b: "B", E: 200e9, A: 0.001 }],
      loads: [{ node: "B", fx: 0, fy: -10000 }],
      supports: [{ node: "A", ux: true, uy: true }],
    });
    expect(result.request.model.units).toBe("SI");
    expect(result.request.model.analysis.elementFamily).toBe("truss-2d");
  });


  it("rejects algorithms that the registered truss adapter does not support", () => {
    const result = buildApprovedTrussSolverRequest({
      model: model(), approvedRevisionId: "revision-2", requestId: "run-unsupported",
      execution: { ...execution, numericalSolver: "sparse-direct" },
    });
    expect(result.status).toBe("blocked");
    if (result.status !== "blocked") return;
    expect(result.errors.some(error => error.includes("not registered"))).toBe(true);
  });

  it("blocks stale approval and unsupported distributed loads without lumping", () => {
    const input = model();
    input.loads[0] = {
      ...input.loads[0], kind: "distributed-force", targetId: "member-1",
      values: { magnitude: { value: 1, dimension: "force", unit: "kN" } },
    };
    const result = buildApprovedTrussSolverRequest({
      model: input, approvedRevisionId: "revision-1", requestId: "run-2", execution,
    });
    expect(result.status).toBe("blocked");
    if (result.status !== "blocked") return;
    expect(result.errors).toContain("approval-does-not-match-current-model-revision");
    expect(result.errors.some(error => error.includes("unsupported-load-mapping"))).toBe(true);
  });

  it("blocks uncalibrated canvas geometry and unmapped extension payloads", () => {
    const input = model();
    input.points[0] = { ...input.points[0], source: "canvas" };
    input.coordinateFrames[0] = { ...input.coordinateFrames[0], calibrated: false };
    input.extensions.push({ codecId: "unknown", codecVersion: 1, payload: {} });
    const result = buildApprovedTrussSolverRequest({
      model: input, approvedRevisionId: "revision-2", requestId: "run-3", execution,
    });
    expect(result.status).toBe("blocked");
    if (result.status !== "blocked") return;
    expect(result.errors.some(error => error.includes("uncalibrated-canvas"))).toBe(true);
    expect(result.errors).toContain("truss-bridge-does-not-accept-unmapped-extension-payloads");
  });
});

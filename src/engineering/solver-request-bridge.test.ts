import { describe, expect, it } from "vitest";
import type { AnalysisExecutionOptions, EngineeringModelDocument } from "./model";
import { buildApprovedTrussSolverRequest, buildSolverRequestFromApprovedDraft } from "./solver-request-bridge";
import { approveEngineeringModelDraft, createEngineeringModelDraft } from "./engineering-model-draft";
import type { EvidenceDocument } from "./evidence-document";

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
    expect(result.errors.some(error => error.includes("TRUSS_MEMBER_DISTRIBUTED_LOAD_UNSUPPORTED"))).toBe(true);
  });


  it("builds a solver request only from a complete, current field-level approval", () => {
    const base = model();
    base.revision = { id: "revision-1", number: 1 };
    base.points[1] = { ...base.points[1], coordinates: [900, 0] };
    const candidate = model();
    candidate.status = "draft";
    const evidenceDocument: EvidenceDocument = {
      format: "CIVIL_EVIDENCE_DOCUMENT", schemaVersion: 1,
      id: "evidence-1", workspaceId: "workspace-1", sourceRevisionId: "canvas-r4",
      recognitionResultSetId: "recognition-1", createdAt: "2026-12-28T00:00:00.000Z",
      engine: { provider: "manual", model: "review", version: "1", method: "manual" },
      records: [{
        evidenceId: "ev-point", sourceRevisionId: "canvas-r4",
        sourceRefs: [{ kind: "canvas-item", itemId: "text-1" }],
        kind: "text", rawPayloadRef: "recognition-1#hypothesis-1",
        extractedPayload: { kind: "text", text: "B = 1000 mm" },
        extractor: { provider: "manual", model: "review", version: "1", method: "manual" },
        confidence: 1, confidenceCalibration: "uncalibrated",
        observedAt: "2026-12-28T00:00:00.000Z", status: "accepted_observation",
      }],
      interpretations: [], conflicts: [],
    };
    const draft = createEngineeringModelDraft({
      draftId: "draft-1", workspaceId: "workspace-1", sourceRevisionId: "canvas-r4",
      evidenceDocument, baseModel: base, candidateModel: candidate,
      evidenceByPath: { points: ["ev-point"] },
      createdAt: "2026-12-28T00:01:00.000Z",
    });
    const approvalResult = approveEngineeringModelDraft({
      draft, currentSourceRevisionId: "canvas-r4", currentBaseModelRevisionId: "revision-1",
      approvedChangeIds: draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-28T00:02:00.000Z", reviewedBy: "user",
    });
    const result = buildSolverRequestFromApprovedDraft({
      approvalResult, currentSourceRevisionId: "canvas-r4",
      currentBaseModelRevisionId: "revision-1", requestId: "run-approved", execution,
    });
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.request.model.model.nodes[1]).toEqual({ id: "B", x: 1, y: 0 });
  });

  it("blocks partial or stale draft approvals before solver conversion", () => {
    const base = model();
    base.revision = { id: "revision-1", number: 1 };
    const candidate = model();
    candidate.status = "draft";
    candidate.points[1] = { ...candidate.points[1], coordinates: [1200, 0] };
    const evidenceDocument: EvidenceDocument = {
      format: "CIVIL_EVIDENCE_DOCUMENT", schemaVersion: 1,
      id: "evidence-2", workspaceId: "workspace-1", sourceRevisionId: "canvas-r4",
      recognitionResultSetId: "recognition-2", createdAt: "2026-12-28T00:00:00.000Z",
      engine: { provider: "manual", model: "review", version: "1", method: "manual" },
      records: [{
        evidenceId: "ev-point", sourceRevisionId: "canvas-r4",
        sourceRefs: [{ kind: "canvas-item", itemId: "text-1" }],
        kind: "text", rawPayloadRef: "recognition-2#hypothesis-1",
        extractedPayload: { kind: "text", text: "B = 1200 mm" },
        extractor: { provider: "manual", model: "review", version: "1", method: "manual" },
        confidence: 1, confidenceCalibration: "uncalibrated",
        observedAt: "2026-12-28T00:00:00.000Z", status: "accepted_observation",
      }],
      interpretations: [], conflicts: [],
    };
    const draft = createEngineeringModelDraft({
      draftId: "draft-2", workspaceId: "workspace-1", sourceRevisionId: "canvas-r4",
      evidenceDocument, baseModel: base, candidateModel: candidate,
      evidenceByPath: { points: ["ev-point"] },
      createdAt: "2026-12-28T00:01:00.000Z",
    });
    const partial = approveEngineeringModelDraft({
      draft, currentSourceRevisionId: "canvas-r4", currentBaseModelRevisionId: "revision-1",
      approvedChangeIds: [],
      reviewedAt: "2026-12-28T00:02:00.000Z", reviewedBy: "user",
    });
    const result = buildSolverRequestFromApprovedDraft({
      approvalResult: partial, currentSourceRevisionId: "canvas-r4",
      currentBaseModelRevisionId: "revision-1", requestId: "run-partial", execution,
    });
    expect(result.status).toBe("blocked");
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


describe("engineering request bridge truss scope rejection codes", () => {
  const run = (input: EngineeringModelDocument) => buildApprovedTrussSolverRequest({
    model: input, approvedRevisionId: "revision-2", requestId: "scope-run", execution,
  });

  it("rejects thermal and self-weight actions with stable actionable codes", () => {
    const thermal = model();
    thermal.loads[0] = { ...thermal.loads[0], kind: "thermal-load" };
    const thermalResult = run(thermal);
    expect(thermalResult.status).toBe("blocked");
    if (thermalResult.status === "blocked") {
      expect(thermalResult.errors.some(error => error.startsWith("TRUSS_THERMAL_LOAD_UNSUPPORTED"))).toBe(true);
    }

    const gravity = model();
    gravity.loads[0] = { ...gravity.loads[0], kind: "self-weight" };
    const gravityResult = run(gravity);
    expect(gravityResult.status).toBe("blocked");
    if (gravityResult.status === "blocked") {
      expect(gravityResult.errors.some(error => error.startsWith("TRUSS_SELF_WEIGHT_UNSUPPORTED"))).toBe(true);
    }
  });

  it("rejects frame behavior, nonzero prescribed displacement, 3D and nonlinear analysis", () => {
    const frame = model();
    frame.geometries[0] = { ...frame.geometries[0], kind: "frame-member-2d" };
    const frameResult = run(frame);
    expect(frameResult.status).toBe("blocked");
    if (frameResult.status === "blocked") {
      expect(frameResult.errors.some(error => error.startsWith("TRUSS_FRAME_BEHAVIOR_UNSUPPORTED"))).toBe(true);
    }

    const prescribed = model();
    prescribed.constraints[0] = {
      ...prescribed.constraints[0], kind: "prescribed-displacement",
      values: { ux: { value: 1, dimension: "length", unit: "mm" } }, dofs: ["ux"],
    };
    const prescribedResult = run(prescribed);
    expect(prescribedResult.status).toBe("blocked");
    if (prescribedResult.status === "blocked") {
      expect(prescribedResult.errors.some(error => error.startsWith("TRUSS_NONZERO_PRESCRIBED_DISPLACEMENT_UNSUPPORTED"))).toBe(true);
    }

    const threeD = model();
    threeD.coordinateFrames[0] = { ...threeD.coordinateFrames[0], dimension: 3, origin: [0, 0, 0],
      orientation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
    const threeDResult = run(threeD);
    expect(threeDResult.status).toBe("blocked");
    if (threeDResult.status === "blocked") {
      expect(threeDResult.errors.some(error => error.startsWith("TRUSS_3D_UNSUPPORTED"))).toBe(true);
    }

    const nonlinear = model();
    nonlinear.analysis.formulationId = "geometric-nonlinear";
    const nonlinearResult = run(nonlinear);
    expect(nonlinearResult.status).toBe("blocked");
    if (nonlinearResult.status === "blocked") {
      expect(nonlinearResult.errors.some(error => error.startsWith("TRUSS_ANALYSIS_SCOPE_UNSUPPORTED"))).toBe(true);
    }
  });

  it("rejects multiple load cases before building a solver request", () => {
    const input = model() as EngineeringModelDocument & { loadCases: unknown[] };
    input.loadCases = [{ id: "LC1" }, { id: "LC2" }];
    const result = run(input);
    expect(result.status).toBe("blocked");
    if (result.status === "blocked") {
      expect(result.errors.some(error => error.includes("truss-multiple-load-cases-unsupported"))).toBe(true);
    }
  });
});

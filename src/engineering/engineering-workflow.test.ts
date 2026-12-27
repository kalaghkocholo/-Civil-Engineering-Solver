import { describe, expect, it } from "vitest";
import { EngineeringCapabilityRegistry, type EngineeringCapability } from "./capabilities";
import type { AdapterQualificationRecord } from "./expert-decision";
import type { EngineeringModelDocument } from "./model";
import type { InputWorkspaceDocument } from "../input/schema";
import type { RecognitionResultSet } from "../input/recognition-schema";
import { approveAndPrepareSolverRequest, prepareEngineeringReview } from "./engineering-workflow";

const source = (): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE", schemaVersion: 1,
  metadata: {
    id: "workspace-1", title: "Truss", createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  },
  revision: { id: "canvas-r4", number: 4, parentRevisionId: "canvas-r3" },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: ["idealization", "dimension", "formulation", "numerical-algorithm", "execution-engine", "point"]
    .map((kind, index) => ({
      id: "source-" + kind, kind: "text" as const, sequence: index,
      createdAt: "2026-12-28T00:00:00.000Z",
      position: { x: index * 10, y: 0 }, text: kind,
    })),
  assets: [],
});

const recognition = (): RecognitionResultSet => {
  const values = [
    ["idealization", "connected-axial-members"],
    ["dimension", 2],
    ["formulation", "eas5"],
    ["numerical-algorithm", "sparse-pcg"],
    ["execution-engine", "user-picked-engine"],
    ["point-coordinate", "B=1000 mm"],
  ] as const;
  return {
    format: "CIVIL_RECOGNITION_RESULTS", schemaVersion: 1,
    id: "recognition-1", workspaceId: "workspace-1", inputRevisionId: "canvas-r4",
    createdAt: "2026-12-28T00:01:00.000Z",
    engine: { provider: "manual", model: "review", version: "1", method: "manual" },
    hypotheses: values.map(([kind, value], index) => ({
      id: "hyp-" + kind,
      kind: "text" as const,
      value: { kind: "text" as const, text: String(value) },
      confidence: 1, confidenceCalibration: "uncalibrated" as const, reviewState: "confirmed" as const,
      semanticAssessment: {
        state: "confirmed" as const, meaning: "Reviewed " + kind,
        engineeringFactKind: kind, engineeringFactValue: value,
        relatedEntityIds: [], reviewedAt: "2026-12-28T00:02:00.000Z", reviewedBy: "user" as const,
      },
      evidence: [{ kind: "canvas-item" as const, itemId: "source-" + kind }],
      createdAt: "2026-12-28T00:01:00.000Z",
    })),
  };
};

const makeModel = (
  revisionId: string,
  status: "draft" | "validated",
  x: number,
  parentRevisionId?: string,
  number = 1,
): EngineeringModelDocument => ({
  format: "CIVIL_ENGINEERING_MODEL", schemaVersion: 2, id: "model-1",
  revision: { id: revisionId, number, ...(parentRevisionId ? { parentRevisionId } : {}) },
  status,
  coordinateFrames: [{
    id: "global", role: "global", dimension: 2, axes: "right-handed-cartesian",
    lengthUnit: "mm", origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true,
  }],
  points: [
    { id: "A", coordinates: [0, 0], frameId: "global", source: "engineering" },
    { id: "B", coordinates: [x, 0], frameId: "global", source: "engineering" },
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

const capabilityRegistry = () => {
  const registry = new EngineeringCapabilityRegistry();
  const capability: EngineeringCapability = {
    id: "truss-2d", version: 1, label: "2D truss",
    idealization: "axial-network", formulations: ["linear-static"],
    requiredModelFields: ["geometry", "material", "loads", "constraints"],
    limitations: [],
    solverAdapters: [{
      id: "test-adapter", maturity: "production", formulations: ["linear-static"],
      numericalSolvers: ["dense-direct"],
    }],
    validateModel: () => [],
  };
  registry.register(capability);
  return registry;
};

const qualification: AdapterQualificationRecord = {
  recordId: "qualification-1", version: 1, adapterId: "test-adapter",
  capabilityId: "truss-2d", capabilityVersion: 1, formulation: "linear-static",
  numericalSolver: "dense-direct", status: "production-qualified",
  evidenceIds: ["test-benchmark", "test-validation"],
};

const execution = {
  quantities: ["displacement", "reaction"] as const,
  numericalSolver: "dense-direct",
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 100 },
};

describe("cross-chapter engineering workflow", () => {
  it("prepares revision-bound evidence and only produces a solver request after full approval and expert qualification", () => {
    const preparation = prepareEngineeringReview({
      evidenceDocumentId: "evidence-1", draftId: "draft-1",
      source: source(), recognitionResultSet: recognition(),
      baseModel: makeModel("model-r1", "validated", 900),
      candidateModel: makeModel("model-r2", "draft", 1000, "model-r1", 2),
      evidenceByPath: { points: ["hyp-point-coordinate"] },
      rationaleByPath: { points: "The coordinate was explicitly reviewed with its unit." },
      createdAt: "2026-12-28T00:03:00.000Z",
    });
    expect(preparation.evidenceDocument.records).toHaveLength(6);
    expect(preparation.draft.status).toBe("ready_for_review");

    const result = approveAndPrepareSolverRequest({
      preparation,
      currentSourceRevisionId: "canvas-r4",
      currentBaseModelRevisionId: "model-r1",
      approvedChangeIds: preparation.draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-28T00:04:00.000Z",
      reviewedBy: "user",
      capabilities: capabilityRegistry(),
      qualifications: [qualification],
      numericalPolicySelection: {
        policyId: "test-numerical-policy", policyVersion: "1", algorithm: "dense-direct",
        status: "selected", evidenceIds: ["policy-evidence-1"],
      },
      requestId: "run-1",
      execution,
    });
    expect(result.status).toBe("ready-for-execution");
    if (result.status !== "ready-for-execution") return;
    expect(result.expertDecision.executionPermitted).toBe(true);
    expect(result.expertDecision.elementFormulation.selected).toBe("linear-static");
    expect(result.expertDecision.numericalAlgorithm.selected).toBe("dense-direct");
    expect(result.expertDecision.executionEngine.selectedAdapterId).toBe("test-adapter");
    expect(result.bridgeResult.adapterId).toBe("test-adapter");
    expect(result.bridgeResult.request.model.model.nodes[1]).toEqual({ id: "B", x: 1, y: 0 });
  });

  it("blocks execution when the current Canvas revision has changed", () => {
    const preparation = prepareEngineeringReview({
      evidenceDocumentId: "evidence-2", draftId: "draft-2",
      source: source(), recognitionResultSet: recognition(),
      baseModel: makeModel("model-r1", "validated", 900),
      candidateModel: makeModel("model-r2", "draft", 1000, "model-r1", 2),
      evidenceByPath: { points: ["hyp-point-coordinate"] },
      createdAt: "2026-12-28T00:03:00.000Z",
    });
    const result = approveAndPrepareSolverRequest({
      preparation,
      currentSourceRevisionId: "canvas-r5",
      currentBaseModelRevisionId: "model-r1",
      approvedChangeIds: preparation.draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-28T00:04:00.000Z",
      reviewedBy: "user",
      capabilities: capabilityRegistry(),
      qualifications: [qualification],
      numericalPolicySelection: {
        policyId: "test-numerical-policy", policyVersion: "1", algorithm: "dense-direct",
        status: "selected", evidenceIds: ["policy-evidence-1"],
      },
      requestId: "run-stale",
      execution,
    });
    expect(result.status).toBe("blocked");
  });
});

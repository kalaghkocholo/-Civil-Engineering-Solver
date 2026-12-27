import { describe, expect, it } from "vitest";
import { EngineeringCapabilityRegistry, type EngineeringCapability } from "./capabilities";
import { decideCivilAnalysis, decideCivilAnalysisFromEvidenceDocument, selectQualifiedNumericalPolicy, type AdapterQualificationRecord } from "./expert-decision";
import type { EvidenceDocument } from "./evidence-document";
import type { EngineeringModelDocument } from "./model";
import { createBuiltInCivilExpertPolicyRegistry, type CivilExpertFact } from "./expert-policy";

function fixture(adapterMaturity: "experimental" | "case-bounded" | "production" = "production") {
  const capabilities = new EngineeringCapabilityRegistry();
  const capability: EngineeringCapability = {
    id: "truss-2d",
    version: 1,
    label: "2D axial member structure",
    idealization: "axial-network",
    formulations: ["linear-static"],
    requiredModelFields: [],
    limitations: [],
    solverAdapters: [{
      id: "test-adapter",
      maturity: adapterMaturity,
      formulations: ["linear-static"],
      numericalSolvers: ["sparse-direct"],
    }],
    validateModel: () => [],
  };
  capabilities.register(capability);
  const model = {
    revision: { id: "revision-7", number: 7 },
    status: "validated",
    points: [
      { id: "A", coordinates: [0, 0], frameId: "global", source: "engineering" },
      { id: "B", coordinates: [1, 0], frameId: "global", source: "engineering" },
    ],
    analysis: { capabilityId: "truss-2d", capabilityVersion: 1, formulationId: "linear-static", parameters: {} },
  } as EngineeringModelDocument;
  const facts = [
    { id: "e-idealization", kind: "idealization", value: "connected-axial-members", confirmed: true },
    { id: "e-dimension", kind: "dimension", value: 2, confirmed: true },
  ] as const;
  const qualification: AdapterQualificationRecord = {
    recordId: "qualification-2026-001",
    version: 1,
    adapterId: "test-adapter",
    capabilityId: "truss-2d",
    capabilityVersion: 1,
    formulation: "linear-static",
    numericalSolver: "sparse-direct",
    status: "production-qualified",
    evidenceIds: ["test-suite-1", "benchmark-1"],
  };
  return { capabilities, model, facts, qualification };
}

describe("Civil expert decision qualification gate", () => {
  it("fails closed when no exact production qualification record exists", () => {
    const f = fixture();
    const decision = decideCivilAnalysis({
      model: f.model, facts: f.facts, numericalSolver: "sparse-direct", capabilities: f.capabilities,
    });
    expect(decision.status).toBe("blocked");
    expect(decision.executionPermitted).toBe(false);
    expect(decision.executionEngine.qualificationStatus).toBe("unqualified");
    expect(decision.physicalModel.selected).toBe("axial-network");
  });

  it("permits only one exact production-qualified adapter/formulation/algorithm route", () => {
    const f = fixture();
    const decision = decideCivilAnalysis({
      model: f.model, facts: f.facts, numericalSolver: "sparse-direct",
      capabilities: f.capabilities, qualifications: [f.qualification],
    });
    expect(decision.status).toBe("eligible-for-execution");
    expect(decision.executionPermitted).toBe(true);
    expect(decision.executionEngine.selectedAdapterId).toBe("test-adapter");
    expect(decision.executionEngine.qualificationRecordId).toBe("qualification-2026-001");
    expect(decision.elementFormulation.selected).toBe("linear-static");
    expect(decision.numericalAlgorithm.selected).toBe("sparse-direct");
  });

  it("does not allow a qualification record to promote an experimental adapter", () => {
    const f = fixture("experimental");
    const decision = decideCivilAnalysis({
      model: f.model, facts: f.facts, numericalSolver: "sparse-direct",
      capabilities: f.capabilities, qualifications: [f.qualification],
    });
    expect(decision.status).toBe("blocked");
    expect(decision.executionPermitted).toBe(false);
  });

  it("blocks an unvalidated model and a missing numerical algorithm", () => {
    const f = fixture();
    const draft = { ...f.model, status: "draft" } as EngineeringModelDocument;
    expect(decideCivilAnalysis({
      model: draft, facts: f.facts, numericalSolver: "sparse-direct",
      capabilities: f.capabilities, qualifications: [f.qualification],
    }).reasons).toContain("engineering-model-must-pass-validation-before-execution-qualification");
    expect(decideCivilAnalysis({
      model: f.model, facts: f.facts, capabilities: f.capabilities, qualifications: [f.qualification],
    }).reasons).toContain("numerical-algorithm-must-be-selected-by-a-qualified-numerical-policy");
  });

  it("requires clarification for conflicting confirmed physical evidence", () => {
    const f = fixture();
    const decision = decideCivilAnalysis({
      model: f.model,
      facts: [...f.facts, { id: "e-conflict", kind: "idealization", value: "deformable-filled-region", confirmed: true }],
      numericalSolver: "sparse-direct",
      capabilities: f.capabilities,
      qualifications: [f.qualification],
    });
    expect(decision.status).toBe("needs-clarification");
    expect(decision.executionPermitted).toBe(false);
  });


  it("requires the four-layer deterministic policy to match the qualified route when supplied", () => {
    const f = fixture();
    const policyFacts: CivilExpertFact[] = [
      { id: "p1", kind: "idealization", value: "connected-axial-members", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "evidence-document:evidence-1" },
      { id: "p2", kind: "formulation", value: "linear-static", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "validated-model:revision-7" },
      { id: "p3", kind: "numerical-algorithm", value: "sparse-direct", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "numerical-policy:sparse-policy@1" },
      { id: "p4", kind: "execution-engine", value: "test-adapter", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "qualification:qualification-2026-001@1" },
    ];
    const decision = decideCivilAnalysis({
      model: f.model, facts: f.facts, numericalSolver: "sparse-direct",
      capabilities: f.capabilities, qualifications: [f.qualification],
      expertPolicy: {
        registry: createBuiltInCivilExpertPolicyRegistry(),
        workspaceId: "workspace-1",
        facts: policyFacts,
      },
    });
    expect(decision.status).toBe("eligible-for-execution");
    expect(decision.expertPolicyDecision?.layers["execution-engine"].selectedCandidateId).toBe("test-adapter");

    const missingAlgorithm = decideCivilAnalysis({
      model: f.model, facts: f.facts, numericalSolver: "sparse-direct",
      capabilities: f.capabilities, qualifications: [f.qualification],
      expertPolicy: {
        registry: createBuiltInCivilExpertPolicyRegistry(),
        workspaceId: "workspace-1",
        facts: policyFacts.filter(item => item.kind !== "numerical-algorithm"),
      },
    });
    expect(missingAlgorithm.status).toBe("blocked");
    expect(missingAlgorithm.executionPermitted).toBe(false);
  });


  it("runs classification and all four expert layers directly from accepted revision-bound evidence", () => {
    const f = fixture();
    const kinds = [
      ["idealization", "connected-axial-members"],
      ["dimension", 2],
      ["formulation", "linear-static"],
      ["numerical-algorithm", "sparse-direct"],
      ["execution-engine", "test-adapter"],
    ] as const;
    const evidenceDocument: EvidenceDocument = {
      format: "CIVIL_EVIDENCE_DOCUMENT",
      schemaVersion: 1,
      id: "evidence-1",
      workspaceId: "workspace-1",
      sourceRevisionId: "revision-7",
      recognitionResultSetId: "recognition-1",
      createdAt: "2026-12-28T00:00:00.000Z",
      engine: { provider: "manual", model: "review", version: "1", method: "manual" },
      records: kinds.map((_, index) => ({
        evidenceId: "evidence-" + index,
        sourceRevisionId: "revision-7",
        sourceRefs: [{ kind: "canvas-item", itemId: "source-" + index }],
        kind: "text",
        rawPayloadRef: "recognition-1#hypothesis-" + index,
        extractedPayload: { kind: "text", text: "reviewed engineering fact" },
        extractor: { provider: "manual", model: "review", version: "1", method: "manual" },
        confidence: 1,
        confidenceCalibration: "uncalibrated",
        observedAt: "2026-12-28T00:00:00.000Z",
        status: "accepted_observation",
      })),
      interpretations: kinds.map(([kind, value], index) => ({
        interpretationId: "interpretation-" + index,
        hypothesisId: "hypothesis-" + index,
        targetConcept: kind,
        candidateValue: value,
        evidenceIds: ["evidence-" + index],
        alternativeValues: [],
        status: "accepted",
        rationale: "Explicitly reviewed by user or qualified policy.",
        reviewedAt: "2026-12-28T00:00:00.000Z",
        reviewedBy: "user",
      })),
      conflicts: [],
    };
    const decision = decideCivilAnalysisFromEvidenceDocument({
      model: f.model,
      numericalPolicySelection: {
        policyId: "sparse-policy", policyVersion: "1", algorithm: "sparse-direct",
        status: "selected", evidenceIds: ["policy-evidence-1"],
      },
      capabilities: f.capabilities,
      qualifications: [f.qualification],
      evidenceDocument,
    });
    expect(decision.status).toBe("eligible-for-execution");
    expect(decision.expertPolicyDecision?.layers["physical-model"].selectedCandidateId).toBe("axial-network");
    expect(decision.expertPolicyDecision?.layers["element-formulation"].selectedCandidateId).toBe("linear-static");
    expect(decision.expertPolicyDecision?.layers["numerical-algorithm"].selectedCandidateId).toBe("sparse-direct");
    expect(decision.expertPolicyDecision?.layers["execution-engine"].selectedCandidateId).toBe("test-adapter");
  });


  it("selects a deterministic qualified sparse-direct route without user algorithm input", () => {
    const f = fixture();
    const capability = f.capabilities.get("truss-2d", 1)!;
    const updated = {
      ...capability,
      solverAdapters: [{
        ...capability.solverAdapters[0],
        numericalSolvers: ["dense-direct", "sparse-direct"],
      }],
    };
    const registry = new EngineeringCapabilityRegistry();
    registry.register(updated);
    const dense = { ...f.qualification, numericalSolver: "dense-direct" };
    const sparse = { ...f.qualification, numericalSolver: "sparse-direct" };
    const result = selectQualifiedNumericalPolicy({
      model: f.model, capabilities: registry, qualifications: [dense, sparse],
    });
    expect(result.status).toBe("selected");
    if (result.status !== "selected") return;
    expect(result.selection.algorithm).toBe("sparse-direct");
    expect(result.selection.evidenceIds).toEqual(["benchmark-1", "test-suite-1"]);
  });

  it("does not select PCG without IC(0), diagonal shift and direct fallback qualification", () => {
    const f = fixture();
    const capability = f.capabilities.get("truss-2d", 1)!;
    const registry = new EngineeringCapabilityRegistry();
    registry.register({
      ...capability,
      solverAdapters: [{
        ...capability.solverAdapters[0],
        numericalSolvers: ["sparse-pcg"],
      }],
    });
    const pcg = { ...f.qualification, numericalSolver: "sparse-pcg" };
    expect(selectQualifiedNumericalPolicy({
      model: f.model, capabilities: registry, qualifications: [pcg],
    }).status).toBe("blocked");
    const qualifiedPcg = {
      ...pcg,
      solverDetails: { preconditioner: "ic0" as const, diagonalShift: true, directFallback: true },
    };
    const selected = selectQualifiedNumericalPolicy({
      model: f.model, capabilities: registry, qualifications: [qualifiedPcg],
    });
    expect(selected.status).toBe("selected");
    if (selected.status === "selected") expect(selected.selection.algorithm).toBe("sparse-pcg");
  });

  it("does not silently choose between multiple matching qualification records", () => {
    const f = fixture();
    const second = { ...f.qualification, recordId: "qualification-2026-002" };
    const decision = decideCivilAnalysis({
      model: f.model, facts: f.facts, numericalSolver: "sparse-direct",
      capabilities: f.capabilities, qualifications: [f.qualification, second],
    });
    expect(decision.status).toBe("blocked");
    expect(decision.executionEngine.qualificationStatus).toBe("ambiguous");
  });
});

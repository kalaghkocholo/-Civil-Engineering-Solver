import { describe, expect, it } from "vitest";
import { EngineeringCapabilityRegistry, type EngineeringCapability } from "./capabilities";
import { decideCivilAnalysis, type AdapterQualificationRecord } from "./expert-decision";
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
      { id: "p1", kind: "idealization", value: "connected-axial-members", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "review:model" },
      { id: "p2", kind: "formulation", value: "linear-static", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "review:model" },
      { id: "p3", kind: "numerical-algorithm", value: "sparse-direct", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "qualification:solver-policy" },
      { id: "p4", kind: "execution-engine", value: "test-adapter", epistemicStatus: "confirmed", sourceRevisionId: "revision-7", sourceRef: "qualification:adapter" },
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

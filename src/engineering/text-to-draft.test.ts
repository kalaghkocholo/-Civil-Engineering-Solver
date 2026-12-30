import { describe, expect, it } from "vitest";
import { createTextEngineeringDraft } from "./text-to-draft";
import { approveAndPrepareSolverRequest } from "./engineering-workflow";
import { createBuiltInCapabilityRegistry } from "./capabilities";

const build = (text: string) => createTextEngineeringDraft({ text, workspaceId: "w1", sourceRevisionId: "s1", draftId: "d1", createdAt: "2026-12-30T00:00:00.000Z" });

describe("deterministic text engineering draft", () => {
  it("normalizes Persian digits and parses explicit mixed-language truss data with provenance", () => {
    const result = build("node A: (۰ m, 0 m)\nnode B: (2 m, 0 m)\nmember AB: A-B, E=200 GPa, A=100 mm2, nu=0.3\nfixed A\nload B: (0 N, -۱۰ kN)");
    expect(result.parsed).toEqual({ nodes: 2, members: 1, loads: 1, supports: 1 });
    expect(result.draft.candidateModel.points[0].coordinates).toEqual([0, 0]);
    expect(result.draft.candidateModel.loads[0].values.magnitude).toMatchObject({ value: 10, unit: "kN" });
    expect(result.draft.candidateModel.geometries[0].attributes?.A?.unit).toBe("m2");
    expect(result.draft.candidateModel.geometries[0].attributes?.A?.value).toBeCloseTo(100e-6, 15);
    expect(result.draft.candidateModel.geometries[0].attributes?.area).toBeUndefined();
    expect(result.draft.changes.find(change => change.path === "points")?.evidenceIds).toEqual(["text-line-1", "text-line-2"]);
    expect(result.draft.candidateModel.status).toBe("draft");
    expect(result.draft.validationErrors).toEqual([]);
  });

  it("asks for missing critical information and preserves unsupported text", () => {
    const result = build("The beam is probably fixed at the left and carries some load.");
    expect(result.draft.status).toBe("blocked");
    expect(result.draft.questions.map(question => question.questionId)).toContain("nodes-required");
    expect(result.unsupported).toHaveLength(1);
    expect(result.draft.candidateModel.points).toHaveLength(0);
  });

  it("rejects values without explicit compatible units", () => {
    const result = build("node A: (0, 0 m)");
    expect(result.parsed.nodes).toBe(0);
    expect(result.unsupported[0]).toContain("explicit supported length units");
  });

  it("rejects non-finite numeric quantities instead of retaining invalid engineering values", () => {
    const result = build("node A: (1e999 m, 0 m)");
    expect(result.parsed.nodes).toBe(0);
    expect(result.unsupported[0]).toContain("explicit supported length units");
  });

  it("carries supported text through revision-bound evidence and approval, then blocks without production qualification", () => {
    const result = build("node A: (0 m, 0 m)\nnode B: (2 m, 0 m)\nmember AB: A-B, E=200 GPa, A=100 mm2, nu=0.3\nfixed A\nload B: (0 N, -10 kN)");
    expect(result.preparation.evidenceDocument.sourceRevisionId).toBe(result.source.revision.id);
    expect(result.preparation.draft.evidenceDocumentId).toBe(result.preparation.evidenceDocument.id);
    expect(result.preparation.evidenceDocument.records).toHaveLength(5);
    const outcome = approveAndPrepareSolverRequest({
      preparation: result.preparation,
      currentSourceRevisionId: result.source.revision.id,
      currentBaseModelRevisionId: null,
      approvedChangeIds: result.draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-30T00:00:00.000Z", reviewedBy: "user",
      capabilities: createBuiltInCapabilityRegistry(), qualifications: [],
      requestId: "text-flow-request",
      execution: { quantities: ["displacement", "reaction"], tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 }, resourceLimits: { maxDof: 300 } },
    });
    expect(outcome.status).toBe("blocked");
    if (outcome.status === "blocked") {
      expect(outcome.approvalResult.status).toBe("approved");
      expect(outcome.reasons).toContain("no-production-qualified-numerical-route-matches-this-model-and-resource-policy");
      expect(outcome.bridgeResult).toBeUndefined();
    }
  });
});

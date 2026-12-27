import { describe, expect, it } from "vitest";
import {
  CivilExpertPolicyRegistry,
  evaluateCivilExpertPolicy,
  type CivilExpertPolicyRule,
  type CivilExpertFact,
} from "./expert-policy";

const fact = (overrides: Partial<CivilExpertFact> = {}): CivilExpertFact => ({
  id: "fact-1",
  kind: "idealization",
  value: "connected-axial-members",
  epistemicStatus: "confirmed",
  sourceRevisionId: "revision-1",
  sourceRef: "canvas:item-7",
  ...overrides,
});

const supportRule = (candidateId = "truss-2d"): CivilExpertPolicyRule => ({
  id: "rule-truss",
  version: 1,
  layer: "physical-model",
  priority: 100,
  evaluate: facts => facts.some(item => item.kind === "idealization" && item.value === "connected-axial-members")
    ? { outcome: "support", candidateId, evidenceIds: ["fact-1"], reasonCode: "confirmed-axial-network" }
    : { outcome: "abstain", evidenceIds: [], reasonCode: "required-evidence-absent" },
});

describe("Civil versioned expert policy", () => {
  it("uses only confirmed, non-negated, non-quoted facts", () => {
    const registry = new CivilExpertPolicyRegistry("policy-1");
    registry.register(supportRule());
    const decision = evaluateCivilExpertPolicy({
      registry, workspaceId: "workspace-1", documentRevisionId: "revision-1",
      facts: [fact({ epistemicStatus: "observed" })],
    });
    expect(decision.layers["physical-model"].selectedCandidateId).toBeNull();
    expect(decision.ignoredEvidenceIds).toEqual(["fact-1"]);
    expect(decision.executionPermitted).toBe(false);
  });

  it("does not use negated, quoted, or historical evidence", () => {
    const registry = new CivilExpertPolicyRegistry("policy-1");
    registry.register(supportRule());
    const decision = evaluateCivilExpertPolicy({
      registry, workspaceId: "workspace-1", documentRevisionId: "revision-1",
      facts: [fact({ negated: true }), fact({ id: "fact-2", quoted: true }), fact({ id: "fact-3", historical: true })],
    });
    expect(decision.layers["physical-model"].status).toBe("no-supported-option");
    expect(decision.ignoredEvidenceIds).toEqual(["fact-1", "fact-2", "fact-3"]);
  });

  it("blocks stale evidence instead of silently reusing it", () => {
    const registry = new CivilExpertPolicyRegistry("policy-1");
    registry.register(supportRule());
    const decision = evaluateCivilExpertPolicy({
      registry, workspaceId: "workspace-1", documentRevisionId: "revision-2",
      facts: [fact()],
    });
    expect(decision.status).toBe("blocked");
    expect(decision.staleEvidenceIds).toEqual(["fact-1"]);
    expect(decision.layers["physical-model"].selectedCandidateId).toBeNull();
  });

  it("requires clarification when independent rules support multiple candidates", () => {
    const registry = new CivilExpertPolicyRegistry("policy-1");
    registry.register(supportRule("truss-2d"));
    registry.register({ ...supportRule("frame-2d"), id: "rule-frame" });
    const decision = evaluateCivilExpertPolicy({
      registry, workspaceId: "workspace-1", documentRevisionId: "revision-1", facts: [fact()],
    });
    expect(decision.layers["physical-model"].status).toBe("needs-clarification");
    expect(decision.layers["physical-model"].supportedCandidates).toEqual(["frame-2d", "truss-2d"]);
  });

  it("is independent of evidence order and emits a revision-bound proposal", () => {
    const registry = new CivilExpertPolicyRegistry("policy-7");
    registry.register(supportRule());
    registry.register({
      id: "rule-formulation", version: 1, layer: "element-formulation", priority: 10,
      evaluate: facts => facts.some(item => item.kind === "formulation" && item.value === "linear-static")
        ? { outcome: "support", candidateId: "linear-static", evidenceIds: ["fact-2"], reasonCode: "formulation-confirmed" }
        : { outcome: "abstain", evidenceIds: [], reasonCode: "formulation-not-confirmed" },
    });
    const facts = [fact(), fact({ id: "fact-2", kind: "formulation", value: "linear-static" })];
    const a = evaluateCivilExpertPolicy({ registry, workspaceId: "workspace-1", documentRevisionId: "revision-1", facts });
    const b = evaluateCivilExpertPolicy({ registry, workspaceId: "workspace-1", documentRevisionId: "revision-1", facts: [...facts].reverse() });
    expect(a).toEqual(b);
    expect(a.status).toBe("proposed");
    expect(a.layers["physical-model"].selectedCandidateId).toBe("truss-2d");
    expect(a.layers["element-formulation"].selectedCandidateId).toBe("linear-static");
    expect(a.ruleSetVersion).toBe("policy-7");
  });

  it("blocks duplicate evidence IDs and invalid policy outputs", () => {
    const registry = new CivilExpertPolicyRegistry("policy-1");
    registry.register(supportRule());
    const duplicate = evaluateCivilExpertPolicy({
      registry, workspaceId: "workspace-1", documentRevisionId: "revision-1", facts: [fact(), fact()],
    });
    expect(duplicate.status).toBe("blocked");
    expect(duplicate.errors).toContain("duplicate-evidence-id");

    const invalid = new CivilExpertPolicyRegistry("policy-2");
    invalid.register({
      ...supportRule(),
      evaluate: () => ({ outcome: "support", candidateId: "truss-2d", evidenceIds: ["missing"], reasonCode: "bad-reference" }),
    });
    const rejected = evaluateCivilExpertPolicy({
      registry: invalid, workspaceId: "workspace-1", documentRevisionId: "revision-1", facts: [fact()],
    });
    expect(rejected.status).toBe("blocked");
    expect(rejected.errors).toContain("invalid-policy-result:rule-truss@1");
  });
});

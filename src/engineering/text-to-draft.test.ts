import { describe, expect, it } from "vitest";
import { createTextEngineeringDraft } from "./text-to-draft";

const build = (text: string) => createTextEngineeringDraft({ text, workspaceId: "w1", sourceRevisionId: "s1", draftId: "d1", createdAt: "2026-12-30T00:00:00.000Z" });

describe("deterministic text engineering draft", () => {
  it("normalizes Persian digits and parses explicit mixed-language truss data with provenance", () => {
    const result = build("node A: (۰ m, 0 m)\nnode B: (2 m, 0 m)\nmember AB: A-B, E=200 GPa, A=100 mm2, nu=0.3\nfixed A\nload B: (0 N, -۱۰ kN)");
    expect(result.parsed).toEqual({ nodes: 2, members: 1, loads: 1, supports: 1 });
    expect(result.draft.candidateModel.points[0].coordinates).toEqual([0, 0]);
    expect(result.draft.candidateModel.loads[0].values.magnitude).toMatchObject({ value: 10, unit: "kN" });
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
});

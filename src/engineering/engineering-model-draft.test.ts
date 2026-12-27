import { describe, expect, it } from "vitest";
import type { EngineeringModelDocument } from "./model";
import type { EvidenceDocument } from "./evidence-document";
import {
  approveEngineeringModelDraft,
  createEngineeringModelDraft,
} from "./engineering-model-draft";

const evidence = (): EvidenceDocument => ({
  format: "CIVIL_EVIDENCE_DOCUMENT",
  schemaVersion: 1,
  id: "evidence-1",
  workspaceId: "workspace-1",
  sourceRevisionId: "canvas-r4",
  recognitionResultSetId: "recognition-1",
  createdAt: "2026-12-28T00:01:00.000Z",
  engine: { provider: "manual", model: "review", version: "1", method: "manual" },
  records: [{
    evidenceId: "ev-point",
    sourceRevisionId: "canvas-r4",
    sourceRefs: [{ kind: "canvas-item", itemId: "text-1" }],
    kind: "text",
    rawPayloadRef: "recognition-1#hypothesis-1",
    extractedPayload: { kind: "text", text: "Point B coordinates" },
    extractor: { provider: "manual", model: "review", version: "1", method: "manual" },
    confidence: 1,
    confidenceCalibration: "uncalibrated",
    observedAt: "2026-12-28T00:01:00.000Z",
    status: "accepted_observation",
  }],
  interpretations: [],
  conflicts: [],
});

const model = (
  revisionId: string,
  status: "draft" | "validated",
  points: EngineeringModelDocument["points"],
  parentRevisionId?: string,
  revisionNumber = 1,
): EngineeringModelDocument => ({
  format: "CIVIL_ENGINEERING_MODEL",
  schemaVersion: 2,
  id: "model-1",
  revision: { id: revisionId, number: revisionNumber, ...(parentRevisionId ? { parentRevisionId } : {}) },
  status,
  coordinateFrames: [{
    id: "global", role: "global", dimension: 2, axes: "right-handed-cartesian",
    lengthUnit: "m", origin: [0, 0], orientation: [[1, 0], [0, 1]], calibrated: true,
  }],
  points,
  geometries: [],
  materials: [],
  loads: [],
  constraints: [],
  analysis: { capabilityId: "truss-2d", capabilityVersion: 1, formulationId: "linear-static", parameters: {} },
  extensions: [],
});

const base = () => model("model-r1", "validated", [
  { id: "A", coordinates: [0, 0], frameId: "global", source: "engineering" },
]);
const candidate = () => model("model-r2", "draft", [
  { id: "A", coordinates: [0, 0], frameId: "global", source: "engineering" },
  { id: "B", coordinates: [1, 0], frameId: "global", source: "engineering" },
], "model-r1", 2);

const createDraft = (overrides: Partial<Parameters<typeof createEngineeringModelDraft>[0]> = {}) =>
  createEngineeringModelDraft({
    draftId: "draft-1",
    workspaceId: "workspace-1",
    sourceRevisionId: "canvas-r4",
    evidenceDocument: evidence(),
    baseModel: base(),
    candidateModel: candidate(),
    evidenceByPath: { points: ["ev-point"] },
    rationaleByPath: { points: "Point B was explicitly identified in the source." },
    createdAt: "2026-12-28T00:03:00.000Z",
    ...overrides,
  });

describe("engineering model draft and approval", () => {
  it("creates a field-level diff without mutating the base model", () => {
    const original = base();
    const draft = createDraft({ baseModel: original });
    expect(draft.status).toBe("ready_for_review");
    expect(draft.changes).toHaveLength(1);
    expect(draft.changes[0]).toMatchObject({
      path: "points",
      evidenceIds: ["ev-point"],
      rationale: "Point B was explicitly identified in the source.",
    });
    expect(original.revision.id).toBe("model-r1");
    expect(original.points).toHaveLength(1);
  });

  it("promotes a candidate only after all changed fields are explicitly approved", () => {
    const draft = createDraft();
    const result = approveEngineeringModelDraft({
      draft,
      currentSourceRevisionId: "canvas-r4",
      currentBaseModelRevisionId: "model-r1",
      approvedChangeIds: draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-28T00:04:00.000Z",
      reviewedBy: "user",
    });
    expect(result.status).toBe("approved");
    if (result.status !== "approved") return;
    expect(result.approvedModel.status).toBe("validated");
    expect(result.approvedModel.revision.id).toBe("model-r2");
  });

  it("blocks a draft when any changed field lacks resolvable evidence provenance", () => {
    const draft = createDraft({ evidenceByPath: {} });
    expect(draft.status).toBe("blocked");
    expect(draft.validationErrors).toContain("provenance-missing-or-unresolved:points");
    const result = approveEngineeringModelDraft({
      draft, currentSourceRevisionId: "canvas-r4", currentBaseModelRevisionId: "model-r1",
      approvedChangeIds: draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-28T00:04:00.000Z", reviewedBy: "user",
    });
    expect(result.status).toBe("blocked");
  });

  it("marks the draft stale when either source or base revision changes", () => {
    const draft = createDraft();
    const result = approveEngineeringModelDraft({
      draft, currentSourceRevisionId: "canvas-r5", currentBaseModelRevisionId: "model-r1",
      approvedChangeIds: draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-28T00:04:00.000Z", reviewedBy: "user",
    });
    expect(result.status).toBe("stale");
  });

  it("does not allow approval while a physical clarification remains blocking", () => {
    const draft = createDraft({
      questions: [{
        questionId: "support-kind",
        prompt: "Is the left support pinned or fixed?",
        relatedEntityIds: ["A"],
        blocking: true,
      }],
    });
    expect(draft.status).toBe("needs_clarification");
    const result = approveEngineeringModelDraft({
      draft, currentSourceRevisionId: "canvas-r4", currentBaseModelRevisionId: "model-r1",
      approvedChangeIds: draft.changes.map(change => change.changeId),
      reviewedAt: "2026-12-28T00:04:00.000Z", reviewedBy: "user",
    });
    expect(result.status).toBe("blocked");
  });

  it("rejects candidate models that are not direct child revisions of the base", () => {
    expect(() => createDraft({
      candidateModel: model("model-r9", "draft", [], "other-revision", 9),
    })).toThrow(/next revision/);
  });
});

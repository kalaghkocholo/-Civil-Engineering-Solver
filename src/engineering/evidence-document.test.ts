import { describe, expect, it } from "vitest";
import type { InputWorkspaceDocument } from "../input/schema";
import type { RecognitionResultSet } from "../input/recognition-schema";
import {
  createCivilExpertFactsFromEvidenceDocument,
  createEngineeringEvidenceFactsFromEvidenceDocument,
  createEvidenceDocumentFromRecognition,
} from "./evidence-document";

const source = (): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-1", title: "Test", createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  },
  revision: { id: "canvas-r4", number: 4, parentRevisionId: "canvas-r3" },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [{
    id: "text-1", kind: "text", sequence: 0, createdAt: "2026-12-28T00:00:00.000Z",
    position: { x: 10, y: 10 }, text: "خرپا دوبعدی",
  }],
  assets: [],
});

const results = (assessmentState: "confirmed" | "candidate" = "confirmed"): RecognitionResultSet => ({
  format: "CIVIL_RECOGNITION_RESULTS",
  schemaVersion: 1,
  id: "recognition-1",
  workspaceId: "workspace-1",
  inputRevisionId: "canvas-r4",
  createdAt: "2026-12-28T00:01:00.000Z",
  engine: { provider: "manual", model: "review", version: "1", method: "manual" },
  hypotheses: [{
    id: "hypothesis-1",
    kind: "text",
    value: { kind: "text", text: "خرپا دوبعدی" },
    confidence: 1,
    confidenceCalibration: "uncalibrated",
    reviewState: "confirmed",
    semanticAssessment: {
      state: assessmentState,
      meaning: "Two-dimensional axial member network",
      engineeringFactKind: "idealization",
      engineeringFactValue: "connected-axial-members",
      relatedEntityIds: [],
      ...(assessmentState === "confirmed" ? {
        reviewedAt: "2026-12-28T00:02:00.000Z",
        reviewedBy: "user" as const,
      } : {}),
    },
    evidence: [{ kind: "canvas-item", itemId: "text-1" }],
    createdAt: "2026-12-28T00:01:00.000Z",
  }],
});

describe("revision-bound evidence document", () => {
  it("preserves source revision, observation, semantic review and evidence lineage", () => {
    const document = createEvidenceDocumentFromRecognition({
      id: "evidence-1", resultSet: results(), source: source(),
    });
    expect(document.sourceRevisionId).toBe("canvas-r4");
    expect(document.records[0]).toMatchObject({
      evidenceId: "hypothesis-1",
      status: "accepted_observation",
      sourceRevisionId: "canvas-r4",
      sourceRefs: [{ kind: "canvas-item", itemId: "text-1" }],
    });
    expect(document.interpretations[0]).toMatchObject({
      status: "accepted",
      targetConcept: "idealization",
      candidateValue: "connected-axial-members",
      reviewedBy: "user",
    });
    expect(createCivilExpertFactsFromEvidenceDocument(document)).toMatchObject([{
      kind: "idealization",
      value: "connected-axial-members",
      epistemicStatus: "confirmed",
      sourceRevisionId: "canvas-r4",
    }]);
    expect(createEngineeringEvidenceFactsFromEvidenceDocument(document)).toEqual([{
      id: "recognition-1:semantic:hypothesis-1",
      kind: "idealization",
      value: "connected-axial-members",
      confirmed: true,
    }]);
  });

  it("does not promote candidate semantic interpretations into expert facts", () => {
    const document = createEvidenceDocumentFromRecognition({
      id: "evidence-2", resultSet: results("candidate"), source: source(),
    });
    expect(document.interpretations[0].status).toBe("candidate");
    expect(createCivilExpertFactsFromEvidenceDocument(document)).toEqual([]);
  });

  it("rejects recognition tied to a stale source revision", () => {
    const stale = results();
    stale.inputRevisionId = "canvas-r3";
    expect(() => createEvidenceDocumentFromRecognition({
      id: "evidence-stale", resultSet: stale, source: source(),
    })).toThrow(/SOURCE_REVISION_MISMATCH/);
  });


  it("does not accept semantic confirmation when the recognition observation itself is not confirmed", () => {
    const resultSet = results();
    resultSet.hypotheses[0].reviewState = "proposed";
    const document = createEvidenceDocumentFromRecognition({
      id: "evidence-unreviewed", resultSet, source: source(),
    });
    expect(document.records[0].status).toBe("unreviewed");
    expect(document.interpretations[0].status).toBe("candidate");
    expect(createCivilExpertFactsFromEvidenceDocument(document)).toEqual([]);
  });

  it("does not promote conflicted semantic interpretations", () => {
    const resultSet = results();
    resultSet.hypotheses[0].conflictsWith = ["hypothesis-2"];
    resultSet.hypotheses.push({
      ...resultSet.hypotheses[0],
      id: "hypothesis-2",
      conflictsWith: ["hypothesis-1"],
      evidence: [{ kind: "canvas-item", itemId: "text-1" }],
    });
    const document = createEvidenceDocumentFromRecognition({
      id: "evidence-conflicted", resultSet, source: source(),
    });
    expect(document.interpretations.every(item => item.status === "needs_clarification")).toBe(true);
    expect(createCivilExpertFactsFromEvidenceDocument(document)).toEqual([]);
  });

  it("preserves declared conflicts instead of selecting a preferred hypothesis", () => {
    const resultSet = results();
    resultSet.hypotheses.push({
      ...resultSet.hypotheses[0],
      id: "hypothesis-2",
      conflictsWith: ["hypothesis-1"],
      evidence: [{ kind: "canvas-item", itemId: "text-1" }],
    });
    resultSet.hypotheses[0].conflictsWith = ["hypothesis-2"];
    const document = createEvidenceDocumentFromRecognition({
      id: "evidence-conflict", resultSet, source: source(),
    });
    expect(document.conflicts).toHaveLength(1);
    expect(document.conflicts[0].resolution).toBe("unresolved");
  });
});

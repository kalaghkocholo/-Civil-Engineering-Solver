import { describe, expect, it } from "vitest";
import { createBuiltInCapabilityRegistry } from "../engineering/capabilities";
import type { InputWorkspaceDocument } from "../input/schema";
import { migrateInputWorkspaceV1ToV2, type InputWorkspaceDocumentV2 } from "../input/schema-v2";
import { buildCivilAIContext } from "./context-builder";

const workspace = (): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-ai-context",
    title: "AI context fixture",
    createdAt: "2026-12-23T10:00:00.000Z",
    updatedAt: "2026-12-23T10:01:00.000Z",
  },
  revision: { id: "input-revision-4", number: 4 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  assets: [],
  items: [
    {
      id: "text-load",
      kind: "text",
      sequence: 0,
      createdAt: "2026-12-23T10:00:01.000Z",
      position: { x: 10, y: 20 },
      text: "P = 20 kN",
    },
    {
      id: "stroke-member",
      kind: "stroke",
      sequence: 1,
      createdAt: "2026-12-23T10:00:02.000Z",
      pointer: "pen",
      color: "#111111",
      width: 2,
      points: [{ x: 123.45, y: 678.9 }, { x: 223.45, y: 778.9 }],
    },
  ],
});

const recognition = (source = workspace()) => ({
  format: "CIVIL_RECOGNITION_RESULTS" as const,
  schemaVersion: 1 as const,
  id: "recognition-set-1",
  workspaceId: source.metadata.id,
  inputRevisionId: source.revision.id,
  createdAt: "2026-12-23T10:02:00.000Z",
  engine: { provider: "local-test", model: "vision-test", version: "1", method: "manual" as const },
  hypotheses: [
    {
      id: "hypothesis-force",
      kind: "text" as const,
      value: { kind: "text" as const, text: "20 kN downward" },
      confidence: 0.99,
      confidenceCalibration: "uncalibrated" as const,
      reviewState: "confirmed" as const,
      evidence: [{ kind: "canvas-item" as const, itemId: "text-load" }],
      createdAt: "2026-12-23T10:02:01.000Z",
    },
    {
      id: "hypothesis-support",
      kind: "symbol" as const,
      value: { kind: "symbol" as const, symbol: "pinned-support" },
      confidence: 0.65,
      confidenceCalibration: "uncalibrated" as const,
      reviewState: "needs_review" as const,
      evidence: [{ kind: "canvas-item" as const, itemId: "text-load" }],
      createdAt: "2026-12-23T10:02:02.000Z",
    },
    {
      id: "hypothesis-table",
      kind: "table" as const,
      value: { kind: "table" as const, rows: [["Node", "Fx (kN)"], ["A", "۱۲٫۵"], ["B", "20"]] },
      confidence: 0.98,
      confidenceCalibration: "uncalibrated" as const,
      reviewState: "confirmed" as const,
      evidence: [{ kind: "canvas-item" as const, itemId: "text-load" }],
      createdAt: "2026-12-23T10:02:03.000Z",
    },
  ],
});

describe("Civil AI context builder", () => {
  it("builds a revision-bound context and separates confirmed from unconfirmed recognition", () => {
    const source = workspace();
    const context = buildCivilAIContext({
      workspace: source,
      recognitionResult: recognition(source),
      capabilityRegistry: createBuiltInCapabilityRegistry(),
    });

    expect(context.workspace).toMatchObject({
      id: "workspace-ai-context",
      inputRevisionId: "input-revision-4",
      schemaVersion: 1,
      evidenceCoverage: {
        sourceImageBytesIncluded: false,
        rawStrokeCoordinatesIncluded: false,
        textItemCount: 1,
        strokeItemCount: 1,
      },
    });
    expect(context.recognition).toMatchObject({
      status: "current",
      resultSetId: "recognition-set-1",
      confirmedCount: 2,
      needsReviewCount: 1,
    });
    expect(context.evidence.find(item => item.id === "recognition:hypothesis-force")?.kind)
      .toBe("confirmed-recognition:text");
    expect(context.evidence.find(item => item.id === "recognition:hypothesis-support")?.summary)
      .toContain("NOT CONFIRMED");
    const tableEvidence = context.evidence.find(item => item.id === "recognition:hypothesis-table");
    expect(tableEvidence?.summary).toContain("Fx (kN)");
    expect(tableEvidence?.summary).toContain("۱۲٫۵");
    expect(tableEvidence?.summary).toContain("analysis: 12.5");
    expect(JSON.stringify(context)).not.toContain("123.45");
    expect(JSON.stringify(context)).not.toContain("678.9");
    expect(source.items[1].kind === "stroke" && source.items[1].points[0].x).toBe(123.45);
  });

  it("passes bounded V2 groups, order, spatial relationships and provenance to AI context", () => {
    const source = migrateInputWorkspaceV1ToV2(workspace(), {
      revisionId: "input-revision-v2",
      updatedAt: "2026-12-23T10:03:00.000Z",
    }) as InputWorkspaceDocumentV2;
    source.zOrder = ["stroke-member", "text-load"];
    source.groups = [{ id: "group-load", label: "Load annotation", createdAt: "2026-12-23T10:03:01.000Z" }];
    source.groupMemberships = [
      { id: "membership-text", groupId: "group-load", itemId: "text-load", createdAt: "2026-12-23T10:03:02.000Z" },
      { id: "membership-stroke", groupId: "group-load", itemId: "stroke-member", createdAt: "2026-12-23T10:03:03.000Z" },
    ];
    source.spatialRelationships = [{
      id: "relation-force-region",
      type: "points-to",
      from: { kind: "item", id: "text-load" },
      to: { kind: "group", id: "group-load" },
      createdAt: "2026-12-23T10:03:04.000Z",
    }];
    source.provenance = [{
      id: "origin-text",
      entity: { kind: "item", id: "text-load" },
      source: { kind: "item", id: "stroke-member" },
      activity: "transcribed",
      createdAt: "2026-12-23T10:03:05.000Z",
      agent: "user",
    }];

    const context = buildCivilAIContext({
      workspace: source,
      capabilityRegistry: createBuiltInCapabilityRegistry(),
    });

    expect(context.workspace?.schemaVersion).toBe(2);
    expect(context.workspace?.canvasTargets).toEqual([
      { kind: "item", id: "text-load" },
      { kind: "item", id: "stroke-member" },
      { kind: "group", id: "group-load" },
    ]);
    expect(context.workspace?.canvasTargetOmittedCount).toBe(0);
    expect(context.workspace?.v2Context).toMatchObject({
      zOrder: source.zOrder,
      groups: [{ id: "group-load", label: "Load annotation" }],
      groupMemberships: [
        { id: "membership-text", groupId: "group-load", itemId: "text-load" },
        { id: "membership-stroke", groupId: "group-load", itemId: "stroke-member" },
      ],
      spatialRelationships: [{
        id: "relation-force-region",
        type: "points-to",
        from: { kind: "item", id: "text-load" },
        to: { kind: "group", id: "group-load" },
      }],
      provenance: [{
        id: "origin-text",
        entity: { kind: "item", id: "text-load" },
        source: { kind: "item", id: "stroke-member" },
        activity: "transcribed",
        agent: "user",
      }],
      omittedCounts: {
        zOrder: 0, groups: 0, groupMemberships: 0,
        sourceRegions: 0, spatialRelationships: 0, provenance: 0,
      },
    });
    expect(JSON.stringify(context)).not.toContain("123.45");
    expect(JSON.stringify(context)).not.toContain("678.9");
  });

  it("does not use stale recognition results as evidence", () => {
    const source = workspace();
    const stale = {
      ...recognition(source),
      inputRevisionId: "older-input-revision",
    };
    const context = buildCivilAIContext({
      workspace: source,
      recognitionResult: stale,
      capabilityRegistry: createBuiltInCapabilityRegistry(),
    });

    expect(context.recognition?.status).toBe("stale-revision");
    expect(context.recognition?.confirmedCount).toBe(0);
    expect(context.evidence.some(item => item.id === "recognition:hypothesis-force")).toBe(false);
  });

  it("reports evidence truncation instead of silently exceeding the provider context limit", () => {
    const source = workspace();
    const context = buildCivilAIContext({
      workspace: source,
      recognitionResult: recognition(source),
      capabilityRegistry: createBuiltInCapabilityRegistry(),
      maxEvidenceItems: 1,
    });

    expect(context.evidence).toHaveLength(1);
    expect(context.workspace?.evidenceCoverage?.omittedEvidenceCount).toBe(4);
  });

  it("rejects invalid evidence limits", () => {
    expect(() => buildCivilAIContext({
      workspace: workspace(),
      capabilityRegistry: createBuiltInCapabilityRegistry(),
      maxEvidenceItems: 501,
    })).toThrow("evidence limit");
  });
});
